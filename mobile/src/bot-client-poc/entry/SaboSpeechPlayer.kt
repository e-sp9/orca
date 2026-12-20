package dev.esp9.podchat

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioTrack
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Base64
import android.util.Log
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.atomic.AtomicInteger

private const val TAG = "SaboSpeech"
// The next sentence is usually synthesized by then; keeping the focus that long keeps music ducked
// between sentences instead of swelling back for a moment.
private const val RELEASE_AFTER_MS = 1500L

class SaboSpeechPackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> =
    listOf(SaboSpeechPlayerModule(context))

  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}

/**
 * Plays Sabo's read-aloud sentences (16-bit mono PCM) one at a time with transient, duckable audio
 * focus. Losing the focus (a call, voice input, an assistant) stops at once, as does `stop`: every
 * stop moves the generation on, and a sentence of an older generation never starts or keeps playing.
 */
class SaboSpeechPlayerModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = "SaboSpeechPlayer"

  private val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
  private val playback = Executors.newSingleThreadExecutor()
  private val main = Handler(Looper.getMainLooper())
  private val generation = AtomicInteger()
  private val lock = Any()
  private var track: AudioTrack? = null
  private var focused = false
  private var focusRequest: Any? = null
  private val attributes =
    AudioAttributes.Builder()
      .setUsage(AudioAttributes.USAGE_MEDIA)
      .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
      .build()
  private val release = Runnable { abandonFocus() }
  private val focusListener =
    AudioManager.OnAudioFocusChangeListener { change ->
      when (change) {
        AudioManager.AUDIOFOCUS_LOSS, AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> {
          Log.i(TAG, "audio focus lost ($change): stopping")
          stopNow()
        }
        AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> synchronized(lock) { track?.setVolume(0.3f) }
        AudioManager.AUDIOFOCUS_GAIN -> synchronized(lock) { track?.setVolume(1f) }
      }
    }

  /** Resolves "ended" once the sentence has played, "stopped" when a stop or lost focus cut it. */
  @ReactMethod
  fun play(pcm16: String, sampleRate: Double, promise: Promise) {
    val mine = generation.get()
    main.removeCallbacks(release)
    try {
      playback.execute { playClip(mine, pcm16, sampleRate.toInt(), promise) }
    } catch (error: RejectedExecutionException) {
      promise.resolve("stopped")
    }
  }

  @ReactMethod
  fun stop() {
    stopNow()
  }

  override fun invalidate() {
    stopNow()
    playback.shutdown()
    super.invalidate()
  }

  private fun stopNow() {
    val stoppedAt = SystemClock.elapsedRealtime()
    generation.incrementAndGet()
    synchronized(lock) {
      track?.let { playing ->
        runCatching {
          playing.pause()
          playing.flush()
        }
        Log.i(TAG, "stopped in ${SystemClock.elapsedRealtime() - stoppedAt} ms")
      }
    }
    main.removeCallbacks(release)
    main.post(release)
  }

  private fun playClip(mine: Int, pcm16: String, rate: Int, promise: Promise) {
    if (mine != generation.get()) {
      promise.resolve("stopped")
      return
    }
    val samples =
      try {
        val bytes = Base64.decode(pcm16, Base64.DEFAULT)
        ShortArray(bytes.size / 2).also {
          ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer().get(it)
        }
      } catch (error: IllegalArgumentException) {
        promise.reject("sabo_speech_audio", error)
        return
      }
    if (samples.isEmpty() || !holdFocus()) {
      promise.resolve(if (samples.isEmpty()) "ended" else "stopped")
      return
    }
    val clip =
      try {
        AudioTrack.Builder()
          .setAudioAttributes(attributes)
          .setAudioFormat(
            AudioFormat.Builder()
              .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
              .setSampleRate(rate)
              .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
              .build()
          )
          .setTransferMode(AudioTrack.MODE_STATIC)
          .setBufferSizeInBytes(samples.size * 2)
          .build()
      } catch (error: Exception) {
        promise.reject("sabo_speech_track", error)
        return
      }
    try {
      clip.write(samples, 0, samples.size)
      synchronized(lock) {
        if (mine != generation.get()) {
          promise.resolve("stopped")
          return
        }
        track = clip
        clip.play()
      }
      // A device that never moves the playback head must not hold the reading forever.
      val deadline = SystemClock.elapsedRealtime() + samples.size * 1000L / rate + 2000L
      while (
        mine == generation.get() &&
        clip.playbackHeadPosition < samples.size &&
        SystemClock.elapsedRealtime() < deadline
      ) {
        Thread.sleep(10)
      }
      promise.resolve(if (mine == generation.get()) "ended" else "stopped")
    } catch (error: Exception) {
      promise.reject("sabo_speech_play", error)
    } finally {
      synchronized(lock) {
        if (track === clip) {
          track = null
        }
      }
      runCatching { clip.stop() }
      clip.release()
      main.removeCallbacks(release)
      main.postDelayed(release, RELEASE_AFTER_MS)
    }
  }

  private fun holdFocus(): Boolean =
    synchronized(lock) {
      if (focused) {
        return true
      }
      val result =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          val request =
            AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
              .setAudioAttributes(attributes)
              .setOnAudioFocusChangeListener(focusListener, main)
              .build()
          focusRequest = request
          audio.requestAudioFocus(request)
        } else {
          @Suppress("DEPRECATION")
          audio.requestAudioFocus(
            focusListener,
            AudioManager.STREAM_MUSIC,
            AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK
          )
        }
      focused = result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
      Log.i(TAG, "audio focus ${if (focused) "granted" else "refused"}")
      focused
    }

  private fun abandonFocus() {
    synchronized(lock) {
      if (!focused || track != null) {
        return
      }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        (focusRequest as? AudioFocusRequest)?.let { audio.abandonAudioFocusRequest(it) }
      } else {
        @Suppress("DEPRECATION") audio.abandonAudioFocus(focusListener)
      }
      focused = false
      Log.i(TAG, "audio focus released")
    }
  }
}

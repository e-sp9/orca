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

private const val TAG = "SaboSpeech"
// The next sentence is usually synthesized by then; keeping the focus that long keeps music ducked
// between sentences instead of swelling back for a moment.
private const val RELEASE_AFTER_MS = 1500L
/** chibi-tts speaks at 24 kHz; a sentence is a few seconds, so a minute is far past any. */
private const val SAMPLE_RATE = 24_000
private const val MAX_FRAMES = SAMPLE_RATE * 60
private const val DUCKED_VOLUME = 0.3f
/** Sent to JS with a reading's epoch when the platform took the audio away from it. */
private const val INTERRUPTED = "SaboSpeechInterrupted"

class SaboSpeechPackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> =
    listOf(SaboSpeechPlayerModule(context))

  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}

/**
 * Plays Sabo's read-aloud sentences (16-bit mono PCM at 24 kHz) one at a time with transient,
 * duckable audio focus. Each sentence comes with its reading's epoch. `stop` ends every reading
 * handed over so far; losing the focus (a call, voice input, an assistant) does the same, even
 * between two sentences, and tells JS which reading it took, so the sentences synthesized ahead
 * and the replies waiting stop too. A ducking request lowers every sentence until the focus is
 * given back.
 *
 * The focus belongs to the sentence handed over last: each hand-over takes a new token, and the
 * focus is given back only for the token that is still the latest, and only while no sentence is
 * using it (from taking it to its track's end). So a stopped sentence finishing late, or its
 * release waiting on the main thread, never gives back the focus the next sentence plays with.
 */
class SaboSpeechPlayerModule(private val context: ReactApplicationContext) :
  ReactContextBaseJavaModule(context) {
  override fun getName() = "SaboSpeechPlayer"

  private val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
  private val playback = Executors.newSingleThreadExecutor()
  private val main = Handler(Looper.getMainLooper())
  private val lock = Any()
  /** Readings below this epoch were stopped or lost the focus: none of their sentences plays. */
  @Volatile private var floor = 0L
  /** The reading whose sentence was handed over last. */
  @Volatile private var latest = -1L
  /** The reading whose playback start (its first sentence's head moving) was timed already. */
  @Volatile private var timed = -1L
  private var track: AudioTrack? = null
  private var focused = false
  private var ducked = false
  /** The sentence handed over last, by token; only a release for it may give the focus back. */
  private var focusToken = 0L
  /** The sentence using the focus (building or playing its track); 0 while none is. */
  private var activeToken = 0L
  /** An AudioFocusRequest from Android 8 on; typed loosely so older versions never load the class. */
  private var focusRequest: Any? = null
  private val attributes =
    AudioAttributes.Builder()
      .setUsage(AudioAttributes.USAGE_MEDIA)
      .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
      .build()
  private val focusListener =
    AudioManager.OnAudioFocusChangeListener { change ->
      when (change) {
        AudioManager.AUDIOFOCUS_LOSS, AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> {
          val lost = latest
          Log.i(TAG, "audio focus lost ($change): stopping reading $lost")
          // The system took it: it is not ours to keep, and a GAIN must not bring the reading back.
          dropFocus()
          stopNow()
          if (lost >= 0) {
            runCatching { context.emitDeviceEvent(INTERRUPTED, lost.toDouble()) }
          }
        }
        AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK ->
          synchronized(lock) {
            ducked = true
            track?.setVolume(DUCKED_VOLUME)
          }
        AudioManager.AUDIOFOCUS_GAIN ->
          synchronized(lock) {
            ducked = false
            track?.setVolume(1f)
          }
      }
    }

  private fun alive(epoch: Long) = epoch >= floor

  /**
   * Plays one sentence of reading `epoch`: resolves "ended" once it has played, "stopped" when a
   * stop or lost focus cut it (or the focus was refused); rejects audio that is not 24 kHz PCM of
   * `frames` samples, and a sentence the device could not play to its end.
   */
  @ReactMethod
  fun play(pcm16: String, sampleRate: Double, frames: Double, epoch: Double, promise: Promise) {
    val handed = SystemClock.elapsedRealtime()
    val count = frames.toInt()
    if (
      sampleRate != SAMPLE_RATE.toDouble() ||
      count.toDouble() != frames ||
      count <= 0 ||
      count > MAX_FRAMES ||
      epoch.toLong().toDouble() != epoch ||
      epoch < 0 ||
      pcm16.length != base64Length(count)
    ) {
      promise.reject("sabo_speech_audio", "Not 24 kHz 16-bit audio of the frames given")
      return
    }
    val mine = epoch.toLong()
    if (!alive(mine)) {
      promise.resolve("stopped")
      return
    }
    // Handed over, the sentence holds on to the focus: a release meant for the one before is void.
    val token =
      synchronized(lock) {
        if (mine > latest) {
          latest = mine
        }
        focusToken += 1
        focusToken
      }
    try {
      playback.execute { playClip(mine, token, pcm16, count, handed, promise) }
    } catch (error: RejectedExecutionException) {
      promise.resolve("stopped")
      releaseFocus(token, 0L)
    }
  }

  /** Ends every reading handed over so far. */
  @ReactMethod
  fun stop() {
    stopNow()
  }

  override fun invalidate() {
    synchronized(lock) { floor = Long.MAX_VALUE }
    stopNow()
    playback.shutdown()
    super.invalidate()
  }

  private fun base64Length(frames: Int) = (frames * 2 + 2) / 3 * 4

  private fun stopNow() {
    val stoppedAt = SystemClock.elapsedRealtime()
    val token =
      synchronized(lock) {
        if (floor <= latest) {
          floor = latest + 1
        }
        track?.let { playing ->
          runCatching {
            playing.pause()
            playing.flush()
          }
          Log.i(TAG, "stopped in ${SystemClock.elapsedRealtime() - stoppedAt} ms")
        }
        focusToken
      }
    // At once, unless a sentence still uses the focus (it gives it back as it ends) or a newer one
    // is handed over first.
    releaseFocus(token, 0L)
  }

  private fun playClip(
    mine: Long,
    token: Long,
    pcm16: String,
    frames: Int,
    handed: Long,
    promise: Promise
  ) {
    // Every way out but a sentence played to its end gives the focus back at once, unless a newer
    // sentence has been handed over (the focus is then its to give back).
    var ended = false
    var clip: AudioTrack? = null
    try {
      if (!alive(mine)) {
        promise.resolve("stopped")
        return
      }
      val samples =
        try {
          val bytes = Base64.decode(pcm16, Base64.NO_WRAP)
          if (bytes.size != frames * 2) {
            throw IllegalArgumentException("${bytes.size} bytes for $frames frames")
          }
          ShortArray(frames).also {
            ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer().get(it)
          }
        } catch (error: IllegalArgumentException) {
          promise.reject("sabo_speech_audio", error)
          return
        }
      if (!claimFocus(mine, token)) {
        promise.resolve("stopped")
        return
      }
      val built =
        AudioTrack.Builder()
          .setAudioAttributes(attributes)
          .setAudioFormat(
            AudioFormat.Builder()
              .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
              .setSampleRate(SAMPLE_RATE)
              .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
              .build()
          )
          .setTransferMode(AudioTrack.MODE_STATIC)
          .setBufferSizeInBytes(frames * 2)
          .build()
      clip = built
      val written = built.write(samples, 0, frames)
      if (written != frames) {
        throw IllegalStateException("wrote $written of $frames samples")
      }
      val started =
        synchronized(lock) {
          // Still this sentence's to play: its reading alive, the focus held and taken by it.
          if (alive(mine) && focused && activeToken == token) {
            track = built
            built.setVolume(if (ducked) DUCKED_VOLUME else 1f)
            built.play()
            true
          } else {
            false
          }
        }
      if (!started) {
        promise.resolve("stopped")
        return
      }
      // A device that never moves the playback head must not hold the reading forever.
      val deadline = SystemClock.elapsedRealtime() + frames * 1000L / SAMPLE_RATE + 2000L
      while (
        alive(mine) &&
        built.playbackHeadPosition < frames &&
        SystemClock.elapsedRealtime() < deadline
      ) {
        // When the track's playback head first moves: not when the sound is heard, as any silence
        // at the sentence's start and the device's own output delay come after it.
        if (timed != mine && built.playbackHeadPosition > 0) {
          timed = mine
          Log.i(TAG, "playback head moved ${SystemClock.elapsedRealtime() - handed} ms after play")
        }
        Thread.sleep(10)
      }
      when {
        !alive(mine) -> promise.resolve("stopped")
        built.playbackHeadPosition >= frames -> {
          ended = true
          promise.resolve("ended")
        }
        else ->
          throw IllegalStateException(
            "played ${built.playbackHeadPosition} of $frames samples before the deadline"
          )
      }
    } catch (error: Exception) {
      promise.reject("sabo_speech_play", error)
    } finally {
      synchronized(lock) {
        if (track === clip) {
          track = null
        }
        if (activeToken == token) {
          activeToken = 0L
        }
      }
      clip?.let { done ->
        runCatching { done.stop() }
        done.release()
      }
      releaseFocus(token, if (ended && alive(mine)) RELEASE_AFTER_MS else 0L)
    }
  }

  /** Takes the focus for sentence `token`, asking the system only when it isn't held already. */
  private fun claimFocus(mine: Long, token: Long): Boolean =
    synchronized(lock) {
      if (!alive(mine)) {
        return false
      }
      if (!focused && !requestFocus()) {
        return false
      }
      activeToken = token
      true
    }

  private fun requestFocus(): Boolean =
    synchronized(lock) {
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
      ducked = false
      Log.i(TAG, "audio focus ${if (focused) "granted" else "refused"}")
      focused
    }

  /** Gives the focus back after `delayMs`, if sentence `token` is the latest handed over by then
   *  and no sentence is using the focus; anything else makes it a no-op. */
  private fun releaseFocus(token: Long, delayMs: Long) {
    val release = Runnable {
      synchronized(lock) {
        if (focused && focusToken == token && activeToken == 0L) {
          dropFocus()
          Log.i(TAG, "audio focus released")
        }
      }
    }
    if (delayMs > 0L) {
      main.postDelayed(release, delayMs)
    } else {
      main.post(release)
    }
  }

  private fun dropFocus() {
    synchronized(lock) {
      if (!focused) {
        return
      }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        (focusRequest as? AudioFocusRequest)?.let { audio.abandonAudioFocusRequest(it) }
      } else {
        @Suppress("DEPRECATION") audio.abandonAudioFocus(focusListener)
      }
      focused = false
      ducked = false
    }
  }
}

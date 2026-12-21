package dev.esp9.podchat

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.facebook.react.ReactApplication
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.common.LifecycleState
import com.facebook.react.jstasks.HeadlessJsTaskConfig
import com.facebook.react.jstasks.HeadlessJsTaskContext
import com.facebook.react.uimanager.ViewManager

private const val CHANNEL = "sabo-keepalive"
private const val STOP = "dev.esp9.podchat.STOP"
private const val RUN = "run"

// Owned by the main thread. A late stop must never cancel a newer start.
private class Request(val run: String) {
  var service: SaboKeepAliveService? = null
  var status = "connecting"
}

private var requested: Request? = null
private var starting = false

class SaboKeepAlivePackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> =
    listOf(SaboKeepAliveModule(context))

  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}

class SaboKeepAliveModule(private val context: ReactApplicationContext) :
  ReactContextBaseJavaModule(context) {
  override fun getName() = "SaboKeepAlive"

  @ReactMethod
  fun start(run: String, result: Promise) {
    UiThreadUtil.runOnUiThread {
      if (context.lifecycleState != LifecycleState.RESUMED || context.currentActivity == null) {
        result.resolve("deferred")
        return@runOnUiThread
      }
      try {
        // A pending start can serve the latest run even after an off/on pair.
        if (!starting) {
          val intent = Intent(context, SaboKeepAliveService::class.java)
          checkNotNull(ContextCompat.startForegroundService(context, intent))
          starting = true
        }
        requested = Request(run)
        result.resolve("started")
      } catch (_: RuntimeException) {
        result.resolve("rejected")
      }
    }
  }

  @ReactMethod
  fun setStatus(run: String, status: String) {
    UiThreadUtil.runOnUiThread {
      val request = requested?.takeIf { it.run == run } ?: return@runOnUiThread
      request.status = status
      request.service?.updateNotification(status)
    }
  }

  @ReactMethod
  fun stop(run: String) {
    UiThreadUtil.runOnUiThread {
      val request = requested?.takeIf { it.run == run } ?: return@runOnUiThread
      requested = null
      // Until promotion, cancellation is consumed by onStartCommand.
      request.service?.shutdown()
    }
  }
}

class SaboKeepAliveService : Service() {
  private var running: Request? = null
  private val react get() = (application as ReactApplication).reactHost?.currentReactContext
  private val manager get() = getSystemService(NotificationManager::class.java)

  override fun onBind(intent: Intent?) = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val request = requested
    if (intent?.action == STOP) {
      if (request != null && request.service === this && request.run == intent.getStringExtra(RUN)) {
        requested = null
        shutdown()
      } else if (request == null && !starting) {
        stopSelf(startId)
      }
      return START_NOT_STICKY
    }

    starting = false
    running = request
    try {
      if (Build.VERSION.SDK_INT >= 26) {
        manager.createNotificationChannel(
          NotificationChannel(CHANNEL, "直接接続", NotificationManager.IMPORTANCE_LOW).apply {
            setSound(null, null)
            enableVibration(false)
            setShowBadge(false)
          }
        )
      }
      val type = if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE else 0
      ServiceCompat.startForeground(this, 584, notification(request?.status ?: "connecting"), type)
      if (request == null) {
        shutdown()
        return START_NOT_STICKY
      }
      request.service = this
      val context = checkNotNull(react)
      check(context.hasActiveReactInstance())
      val data = Arguments.createMap().apply { putString(RUN, request.run) }
      // Use the existing JS process without HeadlessJsTaskService's unbounded partial wake lock.
      HeadlessJsTaskContext.getInstance(context).startTask(
        HeadlessJsTaskConfig("SaboKeepAlive", data, 0L, true)
      )
    } catch (_: RuntimeException) {
      shutdown()
    }
    return START_NOT_STICKY
  }

  private fun notification(status: String) = NotificationCompat.Builder(this, CHANNEL)
    .setSmallIcon(R.drawable.notification_icon)
    .setContentTitle("Sabo")
    .setContentText(when (status) {
      "subscribed" -> "直接接続を保って通知を待機中"
      "retrying" -> "通知の購読を再試行中"
      "unsupported" -> "接続先が通知に未対応です"
      "error" -> "通知の購読に失敗しました"
      "off" -> "通知の購読を停止しました"
      else -> "通知の購読を開始中"
    })
    .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
    .setOngoing(true)
    .setSilent(true)
    .apply {
      running?.run?.let { run ->
        val stop = PendingIntent.getService(
          this@SaboKeepAliveService, run.hashCode(),
          Intent(this@SaboKeepAliveService, SaboKeepAliveService::class.java)
            .setAction(STOP).putExtra(RUN, run),
          PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        addAction(0, "停止", stop)
      }
    }
    .build()

  fun updateNotification(status: String) {
    try {
      manager.notify(584, notification(status))
    } catch (_: RuntimeException) {
      shutdown()
    }
  }

  fun shutdown() {
    ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
    finishRun()
    stopSelf()
  }

  private fun finishRun() {
    val request = running ?: return
    running = null
    request.service = null
    if (request === requested) requested = null
    react?.takeIf { it.hasActiveReactInstance() }?.emitDeviceEvent("SaboKeepAliveStopped", request.run)
  }

  override fun onDestroy() {
    finishRun()
    super.onDestroy()
  }
}

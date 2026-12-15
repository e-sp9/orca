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
private var requested: String? = null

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
        result.resolve(false)
        return@runOnUiThread
      }
      try {
        val intent = Intent(context, SaboKeepAliveService::class.java).putExtra(RUN, run)
        ContextCompat.startForegroundService(context, intent)
        requested = run
        result.resolve(true)
      } catch (_: RuntimeException) {
        result.resolve(false)
      }
    }
  }

  @ReactMethod
  fun stop(run: String) {
    UiThreadUtil.runOnUiThread {
      if (requested == run) {
        requested = null
        context.stopService(Intent(context, SaboKeepAliveService::class.java))
      }
    }
  }
}

class SaboKeepAliveService : Service() {
  private var running: String? = null
  private val react get() = (application as ReactApplication).reactHost?.currentReactContext

  override fun onBind(intent: Intent?) = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val run = intent?.getStringExtra(RUN)
    if (run == null || run != requested) {
      if (requested == null) stopSelf(startId)
      return START_NOT_STICKY
    }
    if (intent.action == STOP) {
      finishRun()
      stopSelf(startId)
      return START_NOT_STICKY
    }
    if (run == running) return START_NOT_STICKY
    finishRun()
    running = run
    try {
      val manager = getSystemService(NotificationManager::class.java)
      if (Build.VERSION.SDK_INT >= 26) {
        manager.createNotificationChannel(
          NotificationChannel(CHANNEL, "直接接続", NotificationManager.IMPORTANCE_LOW).apply {
            setSound(null, null)
            enableVibration(false)
            setShowBadge(false)
          }
        )
      }
      val stop = PendingIntent.getService(
        this, 0, Intent(this, SaboKeepAliveService::class.java).setAction(STOP).putExtra(RUN, run),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
      )
      val notification = NotificationCompat.Builder(this, CHANNEL)
        .setSmallIcon(R.drawable.notification_icon)
        .setContentTitle("Sabo")
        .setContentText("直接接続を保って通知を待機中")
        .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
        .setOngoing(true)
        .setSilent(true)
        .addAction(0, "停止", stop)
        .build()
      val type = if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE else 0
      ServiceCompat.startForeground(this, 584, notification, type)
      val context = checkNotNull(react)
      check(context.hasActiveReactInstance())
      val data = Arguments.createMap().apply { putString(RUN, run) }
      // Use the existing JS process without HeadlessJsTaskService's unbounded partial wake lock.
      HeadlessJsTaskContext.getInstance(context).startTask(
        HeadlessJsTaskConfig("SaboKeepAlive", data, 0L, true)
      )
    } catch (_: RuntimeException) {
      finishRun()
      stopSelf(startId)
    }
    return START_NOT_STICKY
  }

  private fun finishRun() {
    val run = running ?: return
    running = null
    if (run == requested) requested = null
    ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
    react?.takeIf { it.hasActiveReactInstance() }?.emitDeviceEvent("SaboKeepAliveStopped", run)
  }

  override fun onDestroy() {
    finishRun()
    super.onDestroy()
  }
}

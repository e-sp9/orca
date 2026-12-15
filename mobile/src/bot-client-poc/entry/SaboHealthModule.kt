package dev.esp9.podchat

import android.content.ActivityNotFoundException
import android.content.ClipboardManager
import android.content.Intent
import android.net.Uri
import androidx.activity.ComponentActivity
import androidx.activity.result.ActivityResultLauncher
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

class SaboHealthPackage : ReactPackage {
  @Deprecated("Required by ReactPackage")
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(SaboHealthModule(reactContext))

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}

private class HealthError(val code: String) : Exception()

private suspend fun HealthSession.status() = Arguments.createMap().apply {
  val granted = permissions()
  val state = store.snapshot()
  putString("availability", availability)
  putBoolean("enabled", state["enabled"] == true)
  putMap("permissions", Arguments.createMap().apply {
    putBoolean("weight", SaboHealthSync.weight in granted)
    putBoolean("bodyFat", SaboHealthSync.fat in granted)
    putBoolean("background", SaboHealthSync.background in granted)
    putBoolean("backgroundSupported", backgroundSupported)
  })
  putMap("webhook", (state["urlHost"] as? String)?.let { Arguments.createMap().apply { putString("host", it) } })
  putBoolean("blocked", state["blocked"] == true)
  putString("lastResult", state["lastResult"] as? String)
  for (field in listOf("lastRunAt", "lastSentAt")) {
    val value = state[field] as? Long
    if (value == null) putNull(field) else putDouble(field, value.toDouble())
  }
  putInt("lastSentCount", state["lastSentCount"] as? Int ?: 0)
}

class SaboHealthModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
  private class Pending(
    val launcher: ActivityResultLauncher<Set<String>>,
    val activity: ComponentActivity,
    val observer: LifecycleEventObserver,
    val promise: Promise
  )
  private var pending: Pending? = null

  private fun release(request: Pending, error: String? = null) {
    if (pending !== request) return
    pending = null
    request.activity.lifecycle.removeObserver(request.observer)
    request.launcher.unregister()
    if (error != null) request.promise.reject(error, error)
  }

  private fun availableActivity(): ComponentActivity {
    val activity = context.currentActivity as? ComponentActivity
    pending?.let {
      if (it.activity.isDestroyed || it.activity !== activity) release(it, "cancelled")
    }
    if (pending != null) throw HealthError("busy")
    return activity?.takeUnless { it.isDestroyed } ?: throw HealthError("cancelled")
  }

  override fun getName() = "SaboHealthConnect"

  override fun invalidate() {
    scope.cancel()
    context.runOnUiQueueThread { pending?.let { release(it, "cancelled") } }
    super.invalidate()
  }

  private fun runSafe(promise: Promise, block: suspend () -> Unit) {
    scope.launch {
      try {
        block()
      } catch (failure: HealthError) {
        promise.reject(failure.code, failure.code)
      } catch (_: Exception) {
        promise.reject("failed", "failed")
      }
    }
  }

  private fun update(promise: Promise, action: suspend HealthSession.() -> Unit) {
    runSafe(promise) {
      promise.resolve(SaboHealthSync.locked(context) { action(); status() })
    }
  }

  private fun finishRequest(promise: Promise, backgroundOnly: Boolean) {
    update(promise) {
      if (!backgroundOnly) {
        if (SaboHealthSync.weight in permissions()) {
          store.enable()
          sync(Trigger.NOW)
        } else {
          store.result("no_permission")
        }
      }
    }
  }

  private fun request(promise: Promise, backgroundOnly: Boolean) {
    runSafe(promise) {
      val activity = availableActivity()
      val wanted = SaboHealthSync.inspect(context) {
        val granted = permissions()
        buildSet {
          if (!backgroundOnly && SaboHealthSync.weight !in granted) {
            add(SaboHealthSync.weight)
            add(SaboHealthSync.fat)
          }
          if ((backgroundOnly || isNotEmpty()) && backgroundSupported && SaboHealthSync.background !in granted) {
            add(SaboHealthSync.background)
          }
        }
      }
      if (availableActivity() !== activity) throw HealthError("cancelled")
      if (wanted.isEmpty()) return@runSafe finishRequest(promise, backgroundOnly)
      val contract = PermissionController.createRequestPermissionResultContract()
      lateinit var request: Pending
      val observer = LifecycleEventObserver { _, event ->
        if (event == Lifecycle.Event.ON_DESTROY) release(request, "cancelled")
      }
      val launcher = activity.activityResultRegistry.register("sabo-health-${java.util.UUID.randomUUID()}", contract) {
        if (pending === request) {
          release(request)
          finishRequest(promise, backgroundOnly)
        }
      }
      request = Pending(launcher, activity, observer, promise)
      pending = request
      try {
        activity.lifecycle.addObserver(observer)
        launcher.launch(wanted)
      } catch (_: RuntimeException) {
        release(request, "launch_failed")
      }
    }
  }

  @ReactMethod fun getStatus(promise: Promise) = runSafe(promise) {
    promise.resolve(SaboHealthSync.inspect(context) { status() })
  }
  @ReactMethod fun enable(promise: Promise) = request(promise, false)
  @ReactMethod fun requestBackgroundAccess(promise: Promise) = request(promise, true)
  @ReactMethod fun disable(promise: Promise) = update(promise) { store.disable() }
  @ReactMethod fun syncIfDue(promise: Promise) = update(promise) { sync(Trigger.ACTIVE) }
  @ReactMethod fun syncNow(promise: Promise) = update(promise) { sync(Trigger.NOW) }
  @ReactMethod fun sendTest(promise: Promise) = update(promise) { sync(Trigger.TEST) }
  @ReactMethod fun clearWebhookUrl(promise: Promise) = update(promise) { store.clearUrl() }

  @ReactMethod fun saveWebhookUrl(url: String, promise: Promise) = update(promise) {
    store.save(url)?.let { throw HealthError(it) }
  }

  @ReactMethod fun pasteWebhookUrl(promise: Promise) {
    runSafe(promise) {
      val clip = context.getSystemService(ClipboardManager::class.java).primaryClip
      val text = clip?.getItemAt(0)?.coerceToText(context)?.toString() ?: throw HealthError("invalid_url")
      saveWebhookUrl(text, promise)
    }
  }

  @ReactMethod fun openHealthConnectSettings(promise: Promise) {
    runSafe(promise) {
      val activity = context.currentActivity ?: throw HealthError("busy")
      if (HealthConnectClient.getSdkStatus(context) == HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED) {
        val details = "details?id=com.google.android.apps.healthdata&url=healthconnect%3A%2F%2Fonboarding"
        try {
          activity.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("market://$details")))
        } catch (_: RuntimeException) {
          activity.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/$details")))
        }
      } else {
        try {
          activity.startActivity(Intent("android.health.connect.action.MANAGE_HEALTH_PERMISSIONS")
            .putExtra(Intent.EXTRA_PACKAGE_NAME, context.packageName))
        } catch (_: RuntimeException) {
          try {
            activity.startActivity(Intent(HealthConnectClient.ACTION_HEALTH_CONNECT_SETTINGS))
          } catch (_: ActivityNotFoundException) {
            activity.startActivity(HealthConnectClient.getHealthConnectManageDataIntent(context))
          }
        }
      }
      getStatus(promise)
    }
  }
}

package dev.esp9.podchat

import android.content.ActivityNotFoundException
import android.content.ClipboardManager
import android.content.Intent
import android.net.Uri
import androidx.activity.ComponentActivity
import androidx.activity.result.ActivityResultLauncher
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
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
  putString("availability", availability)
  putBoolean("enabled", store.enabled)
  putMap("permissions", Arguments.createMap().apply {
    putBoolean("weight", SaboHealthSync.weight in granted)
    putBoolean("bodyFat", SaboHealthSync.fat in granted)
    putBoolean("background", SaboHealthSync.background in granted)
    putBoolean("backgroundSupported", backgroundSupported)
  })
  putMap("webhook", store.host?.let { Arguments.createMap().apply { putString("host", it) } })
  putBoolean("blocked", store.blocked)
  putString("lastResult", store.lastResult)
  if (store.lastRunAt == 0L) putNull("lastRunAt") else putDouble("lastRunAt", store.lastRunAt.toDouble())
  if (store.lastSentAt == 0L) putNull("lastSentAt") else putDouble("lastSentAt", store.lastSentAt.toDouble())
  putInt("lastSentCount", store.lastSentCount)
}

class SaboHealthModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
  private var pending: ActivityResultLauncher<Set<String>>? = null

  override fun getName() = "SaboHealthConnect"

  override fun invalidate() {
    scope.cancel()
    context.runOnUiQueueThread { pending?.unregister(); pending = null }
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
      val wanted = SaboHealthSync.locked(context) {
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
      if (wanted.isEmpty()) return@runSafe finishRequest(promise, backgroundOnly)
      val activity = context.currentActivity as? ComponentActivity ?: throw HealthError("busy")
      if (pending != null) throw HealthError("busy")
      val contract = PermissionController.createRequestPermissionResultContract()
      val launcher = activity.activityResultRegistry.register("sabo-health-permissions", contract) {
        pending?.unregister()
        pending = null
        finishRequest(promise, backgroundOnly)
      }
      pending = launcher
      try {
        launcher.launch(wanted)
      } catch (_: RuntimeException) {
        launcher.unregister()
        pending = null
        throw HealthError("launch_failed")
      }
    }
  }

  @ReactMethod fun getStatus(promise: Promise) = update(promise) {}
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
      val text = clip?.getItemAt(0)?.text?.toString() ?: throw HealthError("invalid_url")
      saveWebhookUrl(text, promise)
    }
  }

  @ReactMethod fun openHealthConnectSettings(promise: Promise) {
    runSafe(promise) {
      val activity = context.currentActivity ?: throw HealthError("busy")
      if (HealthConnectClient.getSdkStatus(context) == HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED) {
        activity.startActivity(Intent(Intent.ACTION_VIEW,
          Uri.parse("https://play.google.com/store/apps/details?id=com.google.android.apps.healthdata")))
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

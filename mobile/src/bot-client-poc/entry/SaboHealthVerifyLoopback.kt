package dev.esp9.podchat

import android.content.Context
import android.content.pm.PackageManager

internal fun allowHealthHttp(context: Context, host: String): Boolean {
  if (host !in setOf("localhost", "10.0.2.2", "127.0.0.1")) return false
  val meta = context.packageManager.getApplicationInfo(context.packageName, PackageManager.GET_META_DATA).metaData
  return meta?.getBoolean("dev.esp9.podchat.health.ALLOW_LOOPBACK_HTTP") == true
}

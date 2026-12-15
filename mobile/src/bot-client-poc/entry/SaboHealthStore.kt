package dev.esp9.podchat

import android.content.Context
import android.content.pm.PackageManager
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.net.URI
import java.security.KeyStore
import java.security.SecureRandom
import java.time.LocalDate
import java.time.ZoneId
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import org.json.JSONArray

private const val ALIAS = "sabo.health.webhook.v1"
private const val CIPHER = "AES/GCM/NoPadding"

internal class SaboHealthStore(private val context: Context) {
  private val prefs = context.getSharedPreferences("sabo_health_connect", Context.MODE_PRIVATE)
  val enabled get() = prefs.getBoolean("enabled", false)
  val baseline get() = prefs.getLong("baseline", Long.MAX_VALUE)
  val host get() = prefs.getString("urlHost", null)
  val blocked get() = prefs.getBoolean("blocked", false)
  val lastRunAt get() = prefs.getLong("lastRunAt", 0)
  val lastResult get() = prefs.getString("lastResult", null)
  val lastSentAt get() = prefs.getLong("lastSentAt", 0)
  val lastSentCount get() = prefs.getInt("lastSentCount", 0)

  fun enable() {
    if (!enabled) {
      val start = LocalDate.now().atStartOfDay(ZoneId.systemDefault()).toInstant()
      prefs.edit().putBoolean("enabled", true).putLong("baseline", start.toEpochMilli()).apply()
    }
    SaboHealthWork.schedule(context)
  }

  fun disable() {
    prefs.edit().putBoolean("enabled", false).remove("lastResult").remove("lastRunAt").apply()
    SaboHealthWork.cancel(context)
  }

  private fun key(create: Boolean): SecretKey {
    val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    (store.getKey(ALIAS, null) as? SecretKey)?.let { return it }
    check(create)
    val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
    generator.init(KeyGenParameterSpec.Builder(ALIAS,
      KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
      .setKeySize(256).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
      .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
    return generator.generateKey()
  }

  private fun validate(url: String): String? {
    val meta = context.packageManager.getApplicationInfo(context.packageName, PackageManager.GET_META_DATA).metaData
    return SaboHealthPlan.urlError(url, meta?.getBoolean("dev.esp9.podchat.health.ALLOW_LOOPBACK_HTTP") == true)
  }

  fun save(raw: String): String? {
    val url = raw.trim()
    validate(url)?.let { return it }
    val cipher = Cipher.getInstance(CIPHER)
    cipher.init(Cipher.ENCRYPT_MODE, key(true))
    val encrypted = cipher.iv + cipher.doFinal(url.toByteArray())
    prefs.edit().putString("url", Base64.encodeToString(encrypted, Base64.NO_WRAP))
      .putString("urlHost", URI(url).host).remove("blocked").remove("lastResult").remove("lastRunAt").apply()
    return null
  }

  fun clearUrl() {
    prefs.edit().remove("url").remove("urlHost").remove("blocked").remove("lastResult").apply()
  }

  fun readUrl(): String? {
    val encoded = prefs.getString("url", null) ?: return null
    return try {
      val bytes = Base64.decode(encoded, Base64.NO_WRAP)
      val cipher = Cipher.getInstance(CIPHER)
      cipher.init(Cipher.DECRYPT_MODE, key(false), GCMParameterSpec(128, bytes, 0, 12))
      String(cipher.doFinal(bytes, 12, bytes.size - 12), Charsets.UTF_8).also {
        check(validate(it) == null && URI(it).host == host)
      }
    } catch (_: Exception) {
      prefs.edit().clear().apply()
      SaboHealthWork.cancel(context)
      null
    }
  }

  val salt: String get() = prefs.getString("salt", null) ?: run {
    val bytes = ByteArray(16).also { SecureRandom().nextBytes(it) }
    Base64.encodeToString(bytes, Base64.NO_WRAP).also { prefs.edit().putString("salt", it).apply() }
  }

  private fun history(): List<JSONArray> {
    val cutoff = LocalDate.now().minusDays(45).toString()
    val list = JSONArray(prefs.getString("sent", "[]"))
    return (0 until list.length()).map { list.getJSONArray(it) }.filter { it.getString(0) >= cutoff }
  }

  fun sent() = history().flatMap { listOf(it.getString(1), it.getString(2)) }.toSet()

  fun result(code: String, rows: List<HealthMeasurement> = emptyList()): String {
    val now = System.currentTimeMillis()
    val edit = prefs.edit().putLong("lastRunAt", now).putString("lastResult", code)
      .putBoolean("blocked", code == "rejected")
    if (code == "sent") {
      val added = rows.map { JSONArray(listOf(it.day, it.pairKey, it.weightKey)) }
      val list = (added + history()).distinctBy { it.getString(1) }.take(400)
      edit.putString("sent", JSONArray(list).toString()).putLong("lastSentAt", now)
        .putInt("lastSentCount", rows.size)
    }
    edit.apply()
    return code
  }
}

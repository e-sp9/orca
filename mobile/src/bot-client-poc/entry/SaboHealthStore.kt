package dev.esp9.podchat

import android.content.Context
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import android.util.Base64
import java.net.URI
import java.security.KeyStore
import java.security.SecureRandom
import java.security.UnrecoverableKeyException
import java.time.LocalDate
import java.time.ZoneId
import javax.crypto.AEADBadTagException
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import org.json.JSONArray
import org.json.JSONException

private const val ALIAS = "sabo.health.webhook.v1"
private const val CIPHER = "AES/GCM/NoPadding"
private class InvalidStoredData : Exception()

private fun Exception.permanent(): Boolean {
  val causes = generateSequence<Throwable>(this) { it.cause }.take(10).toList()
  if (Build.VERSION.SDK_INT >= 33) {
    causes.filterIsInstance<android.security.KeyStoreException>().firstOrNull()?.let {
      return !it.isTransientFailure
    }
  }
  return causes.any {
    it is InvalidStoredData || it is AEADBadTagException || it is UnrecoverableKeyException ||
      it is KeyPermanentlyInvalidatedException || it is JSONException
  }
}

internal class SaboHealthStore(private val context: Context) {
  private val prefs = context.getSharedPreferences("sabo_health_connect", Context.MODE_PRIVATE)
  val enabled get() = prefs.getBoolean("enabled", false)
  val baseline get() = prefs.getLong("baseline", Long.MAX_VALUE)
  val blocked get() = prefs.getBoolean("blocked", false)
  val lastRunAt get() = prefs.getLong("lastRunAt", 0)
  val lastResult get() = prefs.getString("lastResult", null)

  // Each editor publishes atomically. Read one snapshot even while a sync is posting.
  fun snapshot() = prefs.all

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
    check(!store.containsAlias(ALIAS))
    if (!create) throw InvalidStoredData()
    val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
    generator.init(KeyGenParameterSpec.Builder(ALIAS,
      KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
      .setKeySize(256).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
      .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
    return generator.generateKey()
  }

  private fun encrypt(value: String, create: Boolean = false): String {
    val cipher = Cipher.getInstance(CIPHER)
    cipher.init(Cipher.ENCRYPT_MODE, key(create))
    check(cipher.iv.size == 12)
    return Base64.encodeToString(cipher.iv + cipher.doFinal(value.toByteArray()), Base64.NO_WRAP)
  }

  private fun decrypt(encoded: String): String {
    val bytes = try {
      Base64.decode(encoded, Base64.NO_WRAP)
    } catch (_: IllegalArgumentException) {
      throw InvalidStoredData()
    }
    if (bytes.size <= 12 + 16 || Base64.encodeToString(bytes, Base64.NO_WRAP) != encoded) throw InvalidStoredData()
    val cipher = Cipher.getInstance(CIPHER)
    cipher.init(Cipher.DECRYPT_MODE, key(false), GCMParameterSpec(128, bytes, 0, 12))
    return String(cipher.doFinal(bytes, 12, bytes.size - 12), Charsets.UTF_8)
  }

  fun readFailure(error: Exception): String {
    if (!error.permanent()) return result("read_failed")
    prefs.edit().clear().putString("lastResult", "reset").apply()
    SaboHealthWork.cancel(context)
    return "reset"
  }

  private fun validate(url: String) = SaboHealthPlan.urlError(url) { allowHealthHttp(context, it) }

  fun save(raw: String): String? {
    val url = raw.trim()
    validate(url)?.let { return it }
    prefs.edit().putString("url", encrypt(url, create = true))
      .putString("urlHost", URI(url).host).remove("blocked").remove("lastResult").remove("lastRunAt").apply()
    return null
  }

  fun clearUrl() {
    prefs.edit().remove("url").remove("urlHost").remove("blocked").remove("lastResult").apply()
  }

  fun readUrl(): String? {
    val encoded = prefs.getString("url", null) ?: return null
    val url = decrypt(encoded)
    if (validate(url) != null || URI(url).host != prefs.getString("urlHost", null)) throw InvalidStoredData()
    return url
  }

  val salt: String get() = prefs.getString("salt", null) ?: run {
    val bytes = ByteArray(16).also { SecureRandom().nextBytes(it) }
    Base64.encodeToString(bytes, Base64.NO_WRAP).also { prefs.edit().putString("salt", it).apply() }
  }

  fun migrateHistory() {
    val old = prefs.getString("sent", null) ?: return
    if (old.startsWith("[")) prefs.edit().putString("sent", encrypt(old)).apply()
  }

  private val history by lazy {
    val cutoff = LocalDate.now().minusDays(45).toString()
    val list = JSONArray(prefs.getString("sent", null)?.let { decrypt(it) } ?: "[]")
    (0 until list.length()).map { list.getJSONArray(it) }.filter { it.getString(0) >= cutoff }
  }

  fun sent() = history.flatMap { listOf(it.getString(1), it.getString(2)) }.toSet()

  // Finish all Keystore operations before sending, then publish only on a successful POST.
  fun prepareHistory(rows: List<HealthMeasurement>): String {
    val added = rows.map { JSONArray(listOf(it.day, it.pairKey, it.weightKey)) }
    val list = (added + history).distinctBy { it.getString(1) }.take(400)
    return encrypt(JSONArray(list).toString())
  }

  fun result(code: String, historyUpdate: String? = null, count: Int = 0): String {
    val now = System.currentTimeMillis()
    val edit = prefs.edit().putLong("lastRunAt", now).putString("lastResult", code)
      .putBoolean("blocked", code == "rejected" || code == "failed")
    if (code == "sent") {
      edit.putString("sent", checkNotNull(historyUpdate)).putLong("lastSentAt", now)
        .putInt("lastSentCount", count)
    }
    edit.apply()
    return code
  }
}

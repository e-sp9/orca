package dev.esp9.podchat

import android.content.Context
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.HealthConnectFeatures
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.BodyFatRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.WeightRecord
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.time.Instant
import java.time.temporal.ChronoUnit
import kotlin.reflect.KClass
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

internal enum class Trigger { ACTIVE, WORKER, NOW, TEST }

internal object SaboHealthSync {
  private val mutex = Mutex()
  val weight = HealthPermission.getReadPermission(WeightRecord::class)
  val fat = HealthPermission.getReadPermission(BodyFatRecord::class)
  const val background = HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND

  suspend fun <T> inspect(context: Context, block: suspend HealthSession.() -> T): T =
    withContext(Dispatchers.IO) { HealthSession(context).block() }

  suspend fun <T> locked(context: Context, block: suspend HealthSession.() -> T): T =
    withContext(Dispatchers.IO) { mutex.withLock { HealthSession(context).block() } }
}

internal class HealthSession(private val context: Context) {
  val store = SaboHealthStore(context)
  val availability by lazy {
    when (HealthConnectClient.getSdkStatus(context)) {
      HealthConnectClient.SDK_AVAILABLE -> "available"
      HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> "install"
      else -> "unavailable"
    }
  }
  private val client by lazy { HealthConnectClient.getOrCreate(context) }
  val backgroundSupported get() = availability == "available" &&
    client.features.getFeatureStatus(HealthConnectFeatures.FEATURE_READ_HEALTH_DATA_IN_BACKGROUND) ==
      HealthConnectFeatures.FEATURE_STATUS_AVAILABLE

  suspend fun permissions(): Set<String> =
    if (availability == "available") client.permissionController.getGrantedPermissions() else emptySet()

  private suspend fun <T : Record> read(
    type: KClass<T>, range: TimeRangeFilter, latest: Boolean, sample: (T) -> HealthSample
  ): List<HealthSample> {
    val samples = mutableListOf<HealthSample>()
    var token: String? = null
    repeat(5) {
      val page = client.readRecords(ReadRecordsRequest(
        type, range, ascendingOrder = !latest, pageSize = 1000, pageToken = token
      ))
      samples.addAll(page.records.map(sample))
      token = page.pageToken ?: return samples
    }
    return samples
  }

  suspend fun sync(trigger: Trigger): String? {
    if (trigger == Trigger.ACTIVE && store.enabled) SaboHealthWork.schedule(context)
    try {
      store.migrateHistory()
    } catch (error: Exception) {
      return store.readFailure(error)
    }
    if (!store.enabled) return null
    val now = Instant.now()
    val worker = trigger == Trigger.WORKER
    if ((worker || trigger == Trigger.ACTIVE) && store.blocked) return null
    if (trigger == Trigger.ACTIVE && now.toEpochMilli() - store.lastRunAt in 0L until 60_000L) return null
    val url = try {
      store.readUrl() ?: return store.result("no_url")
    } catch (error: Exception) {
      return store.readFailure(error)
    }
    val test = trigger == Trigger.TEST
    val batch = try {
      if (availability != "available") return store.result("unavailable")
      val granted = permissions()
      if (SaboHealthSync.weight !in granted) return store.result("no_permission")
      if (worker && SaboHealthSync.background !in granted) return "background_denied"
      val month = now.minus(30, ChronoUnit.DAYS)
      val start = if (test) month else maxOf(Instant.ofEpochMilli(store.baseline), month)
      if (start >= now) return store.result("nothing_new")
      val range = TimeRangeFilter.between(start, now)
      val weights = read(WeightRecord::class, range, test) {
        HealthSample(it.time, it.weight.inKilograms, it.metadata.dataOrigin.packageName,
          it.metadata.lastModifiedTime, it.zoneOffset)
      }
      val fats = if (SaboHealthSync.fat in granted) read(BodyFatRecord::class, range, test) {
        HealthSample(it.time, it.percentage.value, it.metadata.dataOrigin.packageName,
          it.metadata.lastModifiedTime)
      } else emptyList()
      val sent = try {
        store.sent()
      } catch (error: Exception) {
        return store.readFailure(error)
      }
      SaboHealthPlan.plan(weights, fats, now, start, store.salt, sent, test)
    } catch (cancel: CancellationException) {
      throw cancel
    } catch (_: SecurityException) {
      return store.result(if (worker) "background_denied" else "no_permission")
    } catch (_: Exception) {
      return store.result("read_failed")
    }
    val code = if (batch.rows.isEmpty()) store.result(when {
      test -> "no_record"
      batch.waiting -> "waiting"
      else -> "nothing_new"
    }) else send(url, batch)
    if (batch.waiting && !store.blocked && store.enabled) SaboHealthWork.settle(context)
    return code
  }

  private fun send(url: String, batch: HealthBatch): String {
    val history = try {
      store.prepareHistory(batch.rows)
    } catch (error: Exception) {
      return store.readFailure(error)
    }
    val result = try {
      post(url, batch.json(Instant.now()))
    } catch (_: IOException) {
      "network"
    } catch (_: Exception) {
      "failed"
    }
    return store.result(result, history, batch.rows.size)
  }

  private fun post(url: String, json: String): String {
    val connection = URL(url).openConnection() as HttpURLConnection
    try {
      val data = json.toByteArray()
      connection.apply {
        connectTimeout = 10000
        readTimeout = 20000
        instanceFollowRedirects = false
        useCaches = false
        requestMethod = "POST"
        doOutput = true
        setFixedLengthStreamingMode(data.size)
        setRequestProperty("Content-Type", "application/json; charset=utf-8")
        setRequestProperty("User-Agent", "Sabo-HealthConnect/1")
      }
      connection.outputStream.use { it.write(data) }
      val code = connection.responseCode
      runCatching {
        val body = if (code >= 400) connection.errorStream else connection.inputStream
        body?.use { it.read(ByteArray(4096)) }
      }
      return SaboHealthPlan.response(code)
    } finally {
      connection.disconnect()
    }
  }
}

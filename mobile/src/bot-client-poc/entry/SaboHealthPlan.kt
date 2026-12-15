package dev.esp9.podchat

import java.math.BigDecimal
import java.math.RoundingMode
import java.net.URI
import java.security.MessageDigest
import java.time.Duration
import java.time.Instant
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit

internal class HealthSample(
  val time: Instant, val value: Double, val origin: String, val modified: Instant,
  val offset: ZoneOffset? = null
)

internal class HealthMeasurement(
  val time: Instant, val stamp: String, val kg: BigDecimal, val fat: BigDecimal?,
  val pairKey: String, val weightKey: String, val settling: Boolean
) {
  val day get() = stamp.take(10)
}

internal class HealthBatch(val rows: List<HealthMeasurement>, val waiting: Boolean) {
  fun json(now: Instant): String {
    val timestamp = SaboHealthPlan.stamp(now)
    val weights = rows.joinToString(",") { """{"kg":${it.kg},"time":"${it.stamp}"}""" }
    val fats = rows.filter { it.fat != null }.joinToString(",") {
      """{"percentage":${it.fat},"time":"${it.stamp}"}"""
    }
    return """{"timestamp":"$timestamp","weight":[$weights],"bodyFat":[$fats]}"""
  }
}

internal object SaboHealthPlan {
  fun urlError(url: String, loopback: Boolean): String? {
    if (url.length > 2048) return "invalid_url"
    val uri = runCatching { URI(url) }.getOrNull() ?: return "invalid_url"
    if (uri.host.isNullOrBlank() || uri.rawUserInfo != null || uri.port > 65535 ||
      uri.toURLHost() != uri.host) return "invalid_url"
    if (uri.scheme == "https") return null
    if (loopback && uri.scheme == "http" && uri.host in setOf("localhost", "10.0.2.2", "127.0.0.1")) return null
    return "https_required"
  }

  private fun URI.toURLHost() = runCatching { toURL().host }.getOrNull()

  fun stamp(time: Instant, zone: ZoneId = ZoneId.systemDefault()): String =
    time.truncatedTo(ChronoUnit.SECONDS).atZone(zone).format(DateTimeFormatter.ISO_OFFSET_DATE_TIME)

  private fun hash(value: String): String {
    val digest = MessageDigest.getInstance("SHA-256").digest(value.toByteArray())
    return digest.take(8).joinToString("") { (it.toInt() and 255).toString(16).padStart(2, '0') }
  }

  private fun Double.round(scale: Int) = BigDecimal.valueOf(this).setScale(scale, RoundingMode.HALF_UP)

  fun plan(
    weights: List<HealthSample>, fats: List<HealthSample>, now: Instant, baseline: Instant,
    salt: String, sent: Set<String>, test: Boolean
  ): HealthBatch {
    val start = now.minus(30, ChronoUnit.DAYS).let { if (test) it else maxOf(it, baseline) }
    val cutoff = now.minusSeconds(60)
    val unused = fats.filter { it.time in start..now && it.value in 0.0..100.0 }.toMutableList()
    val rows = weights.filter { it.time in start..now && it.value > 0 && it.value <= 1000 }
      .sortedBy { it.time }.map { weight ->
        fun distance(fat: HealthSample) = Duration.between(fat.time, weight.time).abs()
        val fat = unused.asSequence().filter { distance(it) <= Duration.ofSeconds(120) }
          .minWithOrNull(compareBy({ it.origin != weight.origin }, { distance(it) }))
        if (fat != null) unused.remove(fat)
        val stamp = stamp(weight.time, weight.offset ?: ZoneId.systemDefault())
        val kg = weight.value.round(2)
        val percentage = fat?.value?.round(1)
        val key = "$salt|${stamp.take(10)}|${kg.unscaledValue()}"
        HealthMeasurement(
          weight.time, stamp, kg, percentage,
          hash("$key|${percentage?.unscaledValue() ?: "-"}"), hash(key),
          weight.modified >= cutoff || (fat != null && fat.modified >= cutoff)
        )
      }
    if (test) return HealthBatch(rows.takeLast(1), false)
    val seen = sent.toMutableSet()
    var waiting = false
    val batch = rows.sortedBy { it.fat == null }.filter { row ->
      if (row.pairKey in seen || (row.fat == null && row.weightKey in seen)) return@filter false
      seen.add(row.pairKey)
      seen.add(row.weightKey)
      if (row.settling) waiting = true
      !row.settling
    }.sortedBy { it.time }.take(30)
    return HealthBatch(batch, waiting)
  }

  fun response(code: Int) = when (code) {
    in 200..299 -> "sent"
    401, 403, 404, 410 -> "rejected"
    408, 429, in 500..599 -> "server_error"
    else -> "failed"
  }
}

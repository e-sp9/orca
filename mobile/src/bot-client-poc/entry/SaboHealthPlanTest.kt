package dev.esp9.podchat

import java.time.Instant
import java.time.ZoneOffset
import org.junit.Assert.*
import org.junit.Test

class SaboHealthPlanTest {
  private val now = Instant.parse("2026-12-15T01:00:00Z")
  private val time = now.minusSeconds(3600)
  private fun sample(value: Double, seconds: Long = 0, origin: String = "a", modified: Instant = time) =
    HealthSample(time.plusSeconds(seconds), value, origin, modified, ZoneOffset.ofHours(9))
  private val weight = sample(90.805)
  private val fat = sample(24.05, 4)
  private fun plan(weights: List<HealthSample>, fats: List<HealthSample> = emptyList(),
    sent: Set<String> = emptySet(), test: Boolean = false) =
    SaboHealthPlan.plan(weights, fats, now, time, "salt", sent, test)

  @Test fun matchesOnceAndPrefersSameOrigin() {
    val batch = plan(listOf(weight, sample(91.0, 1)), listOf(sample(21.0, 0, "b"), fat))
    assertEquals(listOf("21.0","24.1"), batch.rows.map { it.fat.toString() })
    assertNull(plan(listOf(weight), listOf(sample(24.0,121))).rows.single().fat)
    assertEquals(1, plan(listOf(weight, sample(91.0, 2)),listOf(fat)).rows.count { it.fat != null })
  }

  @Test fun serializesRoundedPairsAtTheWeightTime() {
    val json = plan(listOf(weight), listOf(fat)).json(now)
    assertTrue(json.endsWith(""","weight":[{"kg":90.81,"time":"2026-12-15T09:00:00+09:00"}],"bodyFat":[{"percentage":24.1,"time":"2026-12-15T09:00:00+09:00"}]}"""))
    assertTrue(plan(listOf(weight)).json(now).endsWith(""""bodyFat":[]}"""))
  }

  @Test fun ignoresMirroredWeightsButSendsLateFat() {
    val row = plan(listOf(weight, sample(90.81, 350)), listOf(fat)).rows.single()
    val sent = setOf(row.weightKey, row.pairKey)
    assertTrue(plan(listOf(weight), sent = sent).rows.isEmpty())
    assertTrue(plan(listOf(weight), listOf(fat), sent).rows.isEmpty())
    assertEquals(1, plan(listOf(weight), listOf(fat), setOf(row.weightKey)).rows.size)
    assertEquals(1, plan(listOf(sample(91.0)), sent = sent).rows.size)
  }

  @Test fun honorsBaselineSettleAndBatchLimit() {
    val recent = sample(89.0, 10, modified = now)
    val batch = plan(listOf(sample(79.0,-1), recent, weight, sample(0.0), sample(1001.0)))
    assertTrue(batch.waiting)
    assertEquals("90.81", batch.rows.single().kg.toString())
    assertEquals(30, plan((1..35).map { sample(it.toDouble(), it.toLong()) }).rows.size)
    assertEquals("89.00",plan(listOf(weight, recent), test = true).rows.single().kg.toString())
    assertEquals(1,plan(listOf(sample(79.0,-1)), test = true).rows.size)
  }

  @Test fun neverPostsOverCleartextInProduction() {
    assertNull(SaboHealthPlan.urlError("https://example.org/hook"))
    assertNull(SaboHealthPlan.urlError("HTTPS://example.org/hook"))
    assertNull(SaboHealthPlan.urlError("http://10.0.2.2:8080/hook") { it == "10.0.2.2" })
    assertEquals("https_required", SaboHealthPlan.urlError("http://10.0.2.2:8080/hook"))
    for (url in listOf("http://localhost.example.org","https://user@example.org","https:///x",
      "https://example.org/" + "x".repeat(2048), "http://localhost@evil.org")) {
      assertNotNull(SaboHealthPlan.urlError(url) { it == "localhost" })
    }
  }

  @Test fun classifiesResponses() {
    for (code in 200..599) {
      val expected = when {
        code < 300 -> "sent"
        code in listOf(401, 403, 404, 410) -> "rejected"
        code >= 500 || code == 408 || code == 429 -> "server_error"
        else -> "failed"
      }
      assertEquals("HTTP $code", expected, SaboHealthPlan.response(code))
    }
    assertEquals("network", SaboHealthPlan.response(-1))
  }

  @Test fun pairsClosestWeightUnlessAnotherOriginMatches() {
    val second = sample(95.0, 30)
    val readings = listOf(weight, second)
    assertEquals(listOf(null, "25.0"), plan(readings, listOf(sample(25.0, 30))).rows.map { it.fat?.toString() })
    val other = sample(95.0, 30, "b")
    assertEquals(listOf("25.0", null),
      plan(listOf(other, weight), listOf(sample(25.0, 30))).rows.map { it.fat?.toString() })
    assertEquals("23.0", plan(listOf(weight), listOf(sample(23.0, 120))).rows.single().fat.toString())
  }

  @Test fun usesDeviceZoneWhenOffsetIsMissing() {
    val local = HealthSample(time, 85.0, "a", time)
    val expected = time.atZone(java.time.ZoneId.systemDefault()).format(java.time.format.DateTimeFormatter.ISO_OFFSET_DATE_TIME)
    assertEquals(expected, plan(listOf(local)).rows.single().stamp)
  }

  @Test fun deduplicatesByMeasurementDayAcrossMidnight() {
    val midnight = Instant.parse("2026-12-14T15:00:00Z")
    val samples = listOf(-60L, 60L, 120L).map {
      HealthSample(midnight.plusSeconds(it), 85.0, "a", time, ZoneOffset.ofHours(9))
    }
    val batch = SaboHealthPlan.plan(samples, emptyList(), now, midnight.minusSeconds(90), "salt", emptySet(), false)
    assertEquals(listOf("2026-12-14", "2026-12-15"), batch.rows.map { it.day })
  }

  @Test fun boundsSettlingForBothSamplesAfterClockChanges() {
    for (seconds in listOf(-60L, 0L, 60L)) {
      assertTrue(plan(listOf(weight), listOf(sample(22.0, modified = now.plusSeconds(seconds)))).waiting)
    }
    val future = now.plusSeconds(3600)
    val batch = plan(listOf(sample(90.0, modified = future)), listOf(sample(22.0, modified = future)))
    assertFalse(batch.waiting)
    assertEquals(1, batch.rows.size)
  }

  @Test fun testsReselectSentPairsAndExcludeRoundedZero() {
    val row = plan(listOf(weight), listOf(fat)).rows.single()
    val resent = plan(listOf(weight), listOf(fat), setOf(row.weightKey, row.pairKey), true)
    assertEquals(row.pairKey, resent.rows.single().pairKey)
    assertTrue(plan(listOf(sample(0.004))).rows.isEmpty())
  }
}

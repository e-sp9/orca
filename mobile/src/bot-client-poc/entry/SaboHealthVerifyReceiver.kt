package dev.esp9.podchat

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.records.BodyFatRecord
import androidx.health.connect.client.records.WeightRecord
import androidx.health.connect.client.records.metadata.Metadata
import androidx.health.connect.client.units.Mass
import androidx.health.connect.client.units.Percentage
import java.time.Instant
import java.time.ZoneId
import java.time.temporal.ChronoUnit
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

class SaboHealthVerifyReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val pending = goAsync()
    CoroutineScope(Dispatchers.IO).launch {
      try {
        val store = SaboHealthStore(context)
        pending.resultData = when (intent.action) {
          "seed", "extra" -> {
            val now = Instant.now().minusSeconds(5)
            val times = if (intent.action == "extra") listOf(now) else listOf(now.minus(1, ChronoUnit.DAYS), now)
            val records = times.flatMap { time ->
              val offset = ZoneId.systemDefault().rules.getOffset(time)
              val kg = if (intent.action == "extra") 86.73 else if (time == now) 87.65 else 89.12
              listOf<androidx.health.connect.client.records.Record>(
                WeightRecord(time, offset, Mass.kilograms(kg), Metadata.manualEntry()),
                BodyFatRecord(time, offset, Percentage(23.4), Metadata.manualEntry())
              )
            }
            HealthConnectClient.getOrCreate(context).insertRecords(records)
            "inserted"
          }
          "history" -> {
            val saved = store.snapshot()["sent"] as? String
            if (saved != null && !saved.startsWith("[") && store.sent().isNotEmpty()) "encrypted" else "empty"
          }
          else -> store.lastResult ?: "idle"
        }
      } catch (_: Exception) {
        pending.resultData = "failed"
      } finally {
        pending.finish()
      }
    }
  }
}

package dev.esp9.podchat

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit

internal object SaboHealthWork {
  private const val SYNC = "sabo-health-sync"
  private const val SETTLE = "sabo-health-settle"
  private val connected = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

  fun schedule(context: Context) {
    val request = PeriodicWorkRequestBuilder<SaboHealthSyncWorker>(15, TimeUnit.MINUTES)
      .setInitialDelay(15, TimeUnit.MINUTES)
      .setConstraints(connected)
      .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 1, TimeUnit.MINUTES).build()
    WorkManager.getInstance(context).enqueueUniquePeriodicWork(SYNC, ExistingPeriodicWorkPolicy.UPDATE, request)
  }

  fun settle(context: Context) {
    val request = OneTimeWorkRequestBuilder<SaboHealthSyncWorker>()
      .setInitialDelay(2, TimeUnit.MINUTES).setConstraints(connected)
      .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 1, TimeUnit.MINUTES).build()
    WorkManager.getInstance(context).enqueueUniqueWork(SETTLE, ExistingWorkPolicy.REPLACE, request)
  }

  fun cancel(context: Context) {
    val manager = WorkManager.getInstance(context)
    manager.cancelUniqueWork(SYNC)
    manager.cancelUniqueWork(SETTLE)
  }
}

class SaboHealthSyncWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
  override suspend fun doWork(): Result {
    val code = SaboHealthSync.locked(applicationContext) { sync(Trigger.WORKER) }
    return if (runAttemptCount < 4 && (code == "network" || code == "server_error")) Result.retry()
    else Result.success()
  }
}

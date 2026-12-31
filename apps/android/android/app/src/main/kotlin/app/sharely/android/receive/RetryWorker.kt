package app.sharely.android.receive

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import app.sharely.android.app
import app.sharely.android.engine.Outcome
import java.util.concurrent.TimeUnit

/** Finishes what could not be done right away, as soon as there is a network. */
class RetryWorker(context: Context, parameters: WorkerParameters) :
    CoroutineWorker(context, parameters) {

    override suspend fun doWork(): Result =
        if (applicationContext.app.courier.fetch() == Outcome.LATER) Result.retry()
        else Result.success()

    companion object {
        fun schedule(context: Context) {
            val network = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()
            val request = OneTimeWorkRequestBuilder<RetryWorker>()
                .setConstraints(network)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .build()
            // The one that is there already does the same.
            WorkManager.getInstance(context)
                .enqueueUniqueWork("fetch", ExistingWorkPolicy.KEEP, request)
        }
    }
}

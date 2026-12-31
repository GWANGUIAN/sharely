package app.sharely.android.receive

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.IBinder
import app.sharely.android.app
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** The system drops updates that come faster. */
private const val UPDATE_MS = 500L

/** Keeps the app alive while a file is on its way, and shows how far it is. */
class TransferService : Service() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val notice = app.notices.transfer(app.courier.moving.value)
        startForeground(TRANSFER_NOTICE, notice, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        scope.launch {
            val showing = launch {
                // Skips what happens while it waits, so the last state always shows.
                app.courier.moving.collect { item ->
                    if (item != null) app.notices.showTransfer(item)
                    delay(UPDATE_MS)
                }
            }
            app.courier.fetch()
            showing.cancel()
            stopSelf(startId)
        }
        return START_NOT_STICKY
    }

    /** Android 15 ends this kind of service after some hours. */
    override fun onTimeout(startId: Int, fgsType: Int) {
        RetryWorker.schedule(this)
        stopSelf()
    }

    override fun onDestroy() {
        scope.cancel()
        super.onDestroy()
    }

    companion object {
        /** Returns false when the system does not allow it, because the app is in the background. */
        fun start(context: Context): Boolean = try {
            context.startForegroundService(Intent(context, TransferService::class.java))
            true
        } catch (_: IllegalStateException) {
            false // `ForegroundServiceStartNotAllowedException` since Android 12.
        }
    }
}

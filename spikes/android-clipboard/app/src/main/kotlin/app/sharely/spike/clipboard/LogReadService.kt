package app.sharely.spike.clipboard

import android.app.Notification
import android.app.Service
import android.content.ClipboardManager
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.view.WindowManager
import java.io.IOException
import kotlin.concurrent.thread

/**
 * Candidate B: registers a clip listener that the system refuses in the background, watches the
 * log for that refusal, then reads with a focus window. Needs READ_LOGS, which only adb can grant.
 */
class LogReadService : Service() {
    private val main = Handler(Looper.getMainLooper())
    private val listener = ClipboardManager.OnPrimaryClipChangedListener { }
    private var logcat: Process? = null
    private lateinit var reader: FocusReader

    override fun onCreate() {
        reader = FocusReader(this, WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY)
        val notification = Notification.Builder(this, Notifications.channel(this))
            .setSmallIcon(R.drawable.ic_tile)
            .setContentTitle("로그 방식 측정 중")
            .build()
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(1, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        } else {
            startForeground(1, notification)
        }
        getSystemService(ClipboardManager::class.java).addPrimaryClipChangedListener(listener)
        thread(name = "logcat") { watch() }
    }

    private fun watch() {
        var lines = 0
        try {
            val process = ProcessBuilder("logcat", "-T", "1", "-v", "brief", "-s", "ClipboardService:E")
                .redirectErrorStream(true)
                .start()
            logcat = process
            Report.event("log-started")
            process.inputStream.bufferedReader().forEachLine { line ->
                if ("Denying clipboard access" in line && packageName in line) {
                    lines++
                    main.post {
                        Report.event("signal", "from" to "log")
                        reader.read("log")
                    }
                }
            }
            Report.event("log-ended", "lines" to lines, "exit" to process.waitFor())
        } catch (error: IOException) {
            Report.event("log-failed", "error" to error.javaClass.simpleName, "lines" to lines)
        }
    }

    override fun onDestroy() {
        logcat?.destroy()
        getSystemService(ClipboardManager::class.java).removePrimaryClipChangedListener(listener)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int) = START_STICKY

    override fun onBind(intent: Intent?): IBinder? = null
}

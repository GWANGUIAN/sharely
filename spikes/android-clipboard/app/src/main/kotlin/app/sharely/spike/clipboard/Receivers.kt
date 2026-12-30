package app.sharely.spike.clipboard

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.PersistableBundle
import android.os.SystemClock

fun writeMarker(context: Context, number: String, via: String, secret: Boolean = false) {
    val clip = ClipData.newPlainText("sharely-spike", Report.markerText(number))
    if (secret) {
        clip.description.extras = PersistableBundle().apply { putBoolean("android.content.extra.IS_SENSITIVE", true) }
    }
    context.getSystemService(ClipboardManager::class.java).setPrimaryClip(clip)
    Report.event("wrote", "via" to via, "marker" to number, "age" to Report.processAge())
}

object Notifications {
    fun channel(context: Context): String {
        val channel = NotificationChannel("spike", "실험", NotificationManager.IMPORTANCE_DEFAULT)
        context.getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
        return channel.id
    }

    /** Tapping either copies from a receiver without opening the app, or opens the app and copies. */
    fun show(context: Context, number: String, opensApp: Boolean) {
        val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        val tap = if (opensApp) {
            val open = Intent(context, OpenItemActivity::class.java).putExtra("n", number)
            PendingIntent.getActivity(context, 1, open, flags)
        } else {
            PendingIntent.getBroadcast(context, 2, Intent(context, CopyReceiver::class.java).putExtra("n", number), flags)
        }
        val notification = Notification.Builder(context, channel(context))
            .setSmallIcon(R.drawable.ic_tile)
            .setContentTitle("Sharely 실험 알림")
            .setContentText("눌러서 복사")
            .setContentIntent(tap)
            .setAutoCancel(true)
            .build()
        context.getSystemService(NotificationManager::class.java).notify(2, notification)
    }
}

class CommandReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val number = intent.getStringExtra("n") ?: "0"
        when (val command = intent.getStringExtra("do")) {
            "write" -> writeMarker(context, number, "background")
            "write-secret" -> writeMarker(context, number, "background", secret = true)
            "notify-copy" -> Notifications.show(context, number, opensApp = false)
            "notify-open" -> Notifications.show(context, number, opensApp = true)
            "keep-keyboard" -> AutoReadService.instance?.setKeepKeyboard(number.toInt() == 1)
            "start-log" -> context.startForegroundService(Intent(context, LogReadService::class.java))
            "preview" -> AutoReadService.usePreview = number.toInt() == 1
            "trace" -> AutoReadService.trace = number.toInt() == 1
            else -> Report.event("unknown-command", "do" to command)
        }
    }
}

class CopyReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        writeMarker(context, intent.getStringExtra("n") ?: "0", "notification")
    }
}

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        // Android 15 and later also send this when an app leaves the stopped state.
        if (intent.action != Intent.ACTION_BOOT_COMPLETED || SystemClock.elapsedRealtime() > 600_000) return
        Report.event("boot", "a11y" to (AutoReadService.instance != null))
        writeMarker(context, "777777", "boot")
        if (context.checkSelfPermission(Manifest.permission.READ_LOGS) == PackageManager.PERMISSION_GRANTED) {
            context.startForegroundService(Intent(context, LogReadService::class.java))
        }
    }
}

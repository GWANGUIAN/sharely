package app.sharely.spike.push

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.util.Log
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

private const val CHANNEL = "items"

/** Runs without the activity, also when the app was closed. */
class PushService : FirebaseMessagingService() {
    override fun onRegistered(installationId: String) {
        Log.i(TAG, "registered $installationId")
    }

    override fun onMessageReceived(message: RemoteMessage) {
        val at = System.currentTimeMillis()
        val isHigh = message.priority == RemoteMessage.PRIORITY_HIGH
        // Everything that came with the message, so that nobody has to trust this app.
        Log.i(TAG, "arrived $at high=$isHigh notification=${message.notification != null} data=${message.data}")
        show()
    }

    /** Google may slow an app down whose urgent messages show nothing. */
    private fun show() {
        val manager = getSystemService(NotificationManager::class.java)
        val importance = NotificationManager.IMPORTANCE_DEFAULT
        manager.createNotificationChannel(NotificationChannel(CHANNEL, "Items", importance))
        val notification = Notification.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_popup_reminder)
            .setContentTitle("Sharely push test")
            .build()
        manager.notify(1, notification)
    }
}

package app.sharely.android.receive

import android.content.Context
import android.util.Log
import app.sharely.android.app
import app.sharely.android.protocol.isId
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeoutOrNull

/** The system gives about 10 seconds for a push. */
private const val WORK_MS = 8_500L

/** Wakes up when an item arrives, also when the app was closed. The page is never loaded for it. */
class PushService : FirebaseMessagingService() {
    override fun onRegistered(installationId: String) = app.courier.newPushId(installationId)

    override fun onMessageReceived(message: RemoteMessage) {
        // `pushMessageSchema` in packages/protocol. It only says that something is there.
        if (message.data["v"] != "1" || message.data["itemId"]?.let(::isId) != true) return
        val outcome = runBlocking { withTimeoutOrNull(WORK_MS) { app.courier.fetch() } }
        if (outcome == null) RetryWorker.schedule(this)
    }

    companion object {
        /** Asks Firebase for the address of this phone. The answer comes to `onRegistered`. */
        fun register(context: Context) {
            // A build without the file of Firebase works, only without pushes.
            if (FirebaseApp.getApps(context).isEmpty()) return
            FirebaseMessaging.getInstance().register().addOnFailureListener {
                Log.w("Sharely", "no push address: ${it.javaClass.simpleName}")
            }
        }
    }
}

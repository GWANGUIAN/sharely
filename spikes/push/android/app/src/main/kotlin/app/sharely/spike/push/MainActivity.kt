package app.sharely.spike.push

import android.app.Activity
import android.os.Bundle
import android.util.Log
import android.widget.TextView
import com.google.firebase.messaging.FirebaseMessaging

const val TAG = "SharelyPush"

class MainActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(TextView(this).apply { text = "Sharely push test" })
        FirebaseMessaging.getInstance().register().addOnFailureListener { error ->
            Log.i(TAG, "failed", error)
        }
    }
}

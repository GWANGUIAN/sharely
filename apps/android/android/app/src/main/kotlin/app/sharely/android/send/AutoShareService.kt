package app.sharely.android.send

import android.accessibilityservice.AccessibilityService
import android.app.KeyguardManager
import android.content.ClipboardManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.PixelFormat
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.Log
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.view.WindowManager.LayoutParams
import android.view.accessibility.AccessibilityEvent
import app.sharely.android.app
import app.sharely.android.engine.StorageFailed
import app.sharely.android.protocol.Targets
import app.sharely.android.system.Copied
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

/** Longer texts are something else than the label of a button. */
private const val MAX_LABEL = 20
private val copyLabel = Regex("""복사|\bcop(y|ied)\b""", RegexOption.IGNORE_CASE)

/** By then the copy is there, or it was something else. */
private const val READ_MS = 800L

/**
 * An experiment: notices that "copy" was pressed in another app, and sends the text. It asks for as
 * little as possible: it does not get the content of the screen. See docs/decisions/0005.
 */
class AutoShareService : AccessibilityService() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private var reader: Reader? = null
    private var lastSeen = 0L

    override fun onServiceConnected() {
        app.notices.autoShareWorks()
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent) {
        if (reader != null || event.packageName == packageName || !isCopy(event)) return
        // Taking the focus on the lock screen gets in the way of unlocking.
        if (getSystemService(KeyguardManager::class.java).isKeyguardLocked) return
        if (app.preferences.autoShare) reader = Reader().also { it.start() }
    }

    private fun isCopy(event: AccessibilityEvent): Boolean {
        val words = event.text + event.contentDescription
        val saysCopy = { limit: Int ->
            words.any { it != null && it.length <= limit && copyLabel.containsMatchIn(it) }
        }
        return when (event.eventType) {
            AccessibilityEvent.TYPE_VIEW_CLICKED -> saysCopy(MAX_LABEL)
            AccessibilityEvent.TYPE_NOTIFICATION_STATE_CHANGED ->
                event.className?.contains("Toast") == true && saysCopy(Int.MAX_VALUE)
            else -> false
        }
    }

    /**
     * Takes the focus with a window of one pixel, because only then the clipboard can be read. The
     * copy may come just after the press, so the window stays until there is a newer one.
     */
    private inner class Reader {
        private val windows = getSystemService(WindowManager::class.java)
        private val clipboard = getSystemService(ClipboardManager::class.java)
        private val main = Handler(Looper.getMainLooper())
        private val giveUp = Runnable { end() }
        private val onChange = ClipboardManager.OnPrimaryClipChangedListener(::look)
        private val view = object : View(this@AutoShareService) {
            override fun onWindowFocusChanged(hasFocus: Boolean) {
                if (!hasFocus) return
                clipboard.addPrimaryClipChangedListener(onChange)
                look()
            }
        }

        fun start() {
            // The keyboard of the other app stays open.
            val flags = LayoutParams.FLAG_NOT_TOUCHABLE or LayoutParams.FLAG_NOT_TOUCH_MODAL or
                LayoutParams.FLAG_ALT_FOCUSABLE_IM
            val type = LayoutParams.TYPE_ACCESSIBILITY_OVERLAY
            val place = LayoutParams(1, 1, type, flags, PixelFormat.TRANSLUCENT)
            place.gravity = Gravity.TOP or Gravity.START
            try {
                windows.addView(view, place)
            } catch (_: WindowManager.BadTokenException) {
                reader = null // The service is just being turned off.
                return
            }
            main.postDelayed(giveUp, READ_MS)
        }

        private fun look() {
            if (reader !== this) return
            val description = clipboard.primaryClipDescription ?: return
            if (description.timestamp <= lastSeen) return
            lastSeen = description.timestamp
            val copied = app.clipboard.read()
            end()
            share(copied)
        }

        private fun end() {
            if (reader !== this) return
            reader = null
            main.removeCallbacks(giveUp)
            clipboard.removePrimaryClipChangedListener(onChange)
            // Removing the window while it gets the focus crashes the app.
            main.post { windows.removeViewImmediate(view) }
        }
    }

    /** The rules of `decideShare` in packages/core for something that nobody has asked for. */
    private fun share(copied: Copied) {
        val text = copied.text
        if (text.isEmpty() || copied.isProtected || app.clipboard.isLastKnown(text)) return
        app.clipboard.remember(text)
        scope.launch {
            try {
                if (app.courier.space()?.others.isNullOrEmpty()) return@launch
                app.courier.work { it.sendText(text, Targets.All) }
            } catch (_: StorageFailed) {
                Log.w("Sharely", "a copy could not be saved")
            }
        }
    }

    override fun onInterrupt() = Unit

    override fun onUnbind(intent: Intent?): Boolean {
        if (app.preferences.autoShare) app.notices.autoShareStopped()
        return super.onUnbind(intent)
    }

    override fun onDestroy() {
        scope.cancel()
        super.onDestroy()
    }

    companion object {
        /** Whether the person has allowed it in the settings of the system. */
        fun isAllowed(context: Context): Boolean {
            val names = Settings.Secure.getString(
                context.contentResolver,
                Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES,
            ) ?: return false
            val own = ComponentName(context, AutoShareService::class.java)
            return names.split(':').any { ComponentName.unflattenFromString(it) == own }
        }
    }
}

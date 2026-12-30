package app.sharely.spike.clipboard

import android.content.ClipboardManager
import android.content.Context
import android.graphics.PixelFormat
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.view.WindowManager.LayoutParams

/**
 * Reads the clipboard by taking window focus with a one pixel window.
 *
 * The copy may land just after the trigger, so the window stays until the clip is newer than the
 * last one seen. While focused, the system also delivers clip change callbacks to this app.
 */
class FocusReader(private val context: Context, private val windowType: Int) {
    private val windows = context.getSystemService(WindowManager::class.java)
    private val clipboard = context.getSystemService(ClipboardManager::class.java)
    private val main = Handler(Looper.getMainLooper())
    private var lastTimestamp = 0L
    private var active: Attempt? = null

    /** False adds a window that also becomes the keyboard's target, to compare the flicker. */
    var keepKeyboard = true

    fun read(reason: String) {
        if (active != null) return
        active = Attempt(reason).also { it.start() }
    }

    private inner class Attempt(private val reason: String) {
        private val startedAt = SystemClock.uptimeMillis()
        private var focusedAt = 0L
        private val giveUp = Runnable { finish(if (focusedAt == 0L) "no-focus" else "unchanged") }
        private val onChange = ClipboardManager.OnPrimaryClipChangedListener { tryRead() }
        private val view = object : View(context) {
            override fun onWindowFocusChanged(hasFocus: Boolean) {
                if (!hasFocus || focusedAt != 0L) return
                focusedAt = SystemClock.uptimeMillis()
                clipboard.addPrimaryClipChangedListener(onChange)
                tryRead()
            }
        }

        fun start() {
            var flags = LayoutParams.FLAG_NOT_TOUCHABLE or LayoutParams.FLAG_NOT_TOUCH_MODAL
            if (keepKeyboard) flags = flags or LayoutParams.FLAG_ALT_FOCUSABLE_IM
            val params = LayoutParams(1, 1, windowType, flags, PixelFormat.TRANSLUCENT)
            params.gravity = Gravity.TOP or Gravity.START
            params.title = "SharelySpikeReader"
            try {
                windows.addView(view, params)
            } catch (error: WindowManager.BadTokenException) {
                active = null
                Report.event("read", "why" to reason, "result" to "window-refused")
                return
            }
            main.postDelayed(giveUp, TIMEOUT_MS)
        }

        private fun tryRead() {
            if (active !== this) return
            val description = clipboard.primaryClipDescription ?: return
            if (description.timestamp <= lastTimestamp) return
            lastTimestamp = description.timestamp
            if (Report.isSensitive(description)) {
                finish("sensitive-skipped")
                return
            }
            finish(Report.describe(clipboard.primaryClip))
        }

        private fun finish(result: String) {
            if (active !== this) return
            active = null
            main.removeCallbacks(giveUp)
            clipboard.removePrimaryClipChangedListener(onChange)
            // Removing the window inside its own focus callback crashes ViewRootImpl.
            main.post { windows.removeViewImmediate(view) }
            val now = SystemClock.uptimeMillis()
            Report.event(
                "read",
                "why" to reason,
                "result" to result,
                "focus" to if (focusedAt == 0L) -1 else focusedAt - startedAt,
                "total" to now - startedAt,
            )
        }
    }

    private companion object {
        const val TIMEOUT_MS = 800L
    }
}

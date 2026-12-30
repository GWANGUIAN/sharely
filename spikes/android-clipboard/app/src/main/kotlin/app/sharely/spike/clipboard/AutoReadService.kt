package app.sharely.spike.clipboard

import android.accessibilityservice.AccessibilityService
import android.app.KeyguardManager
import android.content.Intent
import android.os.Build
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityWindowInfo

/** Candidate A: notices a copy through accessibility events, then reads with a focus window. */
class AutoReadService : AccessibilityService() {
    private lateinit var reader: FocusReader

    override fun onServiceConnected() {
        reader = FocusReader(this, WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY)
        instance = this
        Report.event("a11y-connected", "age" to Report.processAge())
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent) {
        if (event.packageName == packageName) return
        if (trace) {
            val label = (event.text + event.contentDescription).any { it != null && copyLabel.containsMatchIn(it) }
            Report.event(
                "a11y",
                "type" to AccessibilityEvent.eventTypeToString(event.eventType).removePrefix("TYPE_"),
                "app" to event.packageName,
                "class" to event.className?.toString()?.substringAfterLast('.'),
                "copyLabel" to label,
            )
        }
        val trigger = triggerOf(event) ?: return
        // Taking focus on the lock screen repeats without end and gets in the way of unlocking.
        if (getSystemService(KeyguardManager::class.java).isKeyguardLocked) return
        Report.event("signal", "from" to trigger, "app" to event.packageName)
        reader.read(trigger)
    }

    private fun triggerOf(event: AccessibilityEvent): String? {
        val words = event.text.map { it.toString() } + listOfNotNull(event.contentDescription?.toString())
        return when (event.eventType) {
            AccessibilityEvent.TYPE_VIEW_CLICKED ->
                if (words.any { it.length <= MAX_LABEL && copyLabel.containsMatchIn(it) }) "click" else null
            AccessibilityEvent.TYPE_NOTIFICATION_STATE_CHANGED ->
                if (event.className?.contains("Toast") == true && words.any(copyLabel::containsMatchIn)) "toast" else null
            AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED ->
                // On stock Android the selection toolbar belongs to System UI as well. Taking focus for
                // it would close it, so only separate system windows such as the preview count.
                if (usePreview && event.packageName == "com.android.systemui" && isSystemWindow(event.windowId)) "overlay" else null
            else -> null
        }
    }

    private fun isSystemWindow(id: Int): Boolean =
        windows.any { it.id == id && it.type == AccessibilityWindowInfo.TYPE_SYSTEM }

    fun setKeepKeyboard(keep: Boolean) {
        reader.keepKeyboard = keep
    }

    override fun onInterrupt() = Report.event("a11y-interrupt")

    override fun onUnbind(intent: Intent?): Boolean {
        instance = null
        Report.event("a11y-unbound")
        return super.onUnbind(intent)
    }

    companion object {
        private const val MAX_LABEL = 20
        private val copyLabel = Regex("""복사|\bcop(y|ied)\b""", RegexOption.IGNORE_CASE)

        /** Logs the kind of every event, to learn which signals a copy produces. */
        var trace = false

        /** Whether the clipboard preview of stock Android counts as a copy signal. Samsung has none. */
        var usePreview = !Build.MANUFACTURER.equals("samsung", ignoreCase = true)
        var instance: AutoReadService? = null
            private set
    }
}

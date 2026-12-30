package app.sharely.spike.clipboard

import android.content.ClipData
import android.content.ClipDescription
import android.os.Process
import android.os.SystemClock
import android.util.Log

/** Writes measurements to logcat. Content is never logged, only the number of a test marker. */
object Report {
    const val TAG = "SharelySpike"
    private val marker = Regex("""SPK(\d{6})Q""")

    fun event(kind: String, vararg values: Pair<String, Any?>) {
        val fields = values.joinToString("") { (key, value) -> " $key=$value" }
        Log.i(TAG, "$kind at=${SystemClock.uptimeMillis()}$fields")
    }

    fun describe(text: CharSequence?): String {
        if (text == null) return "none"
        val match = marker.matchEntire(text.trim()) ?: return "other:${text.length}"
        return "marker:${match.groupValues[1]}"
    }

    fun markerText(number: String): String = "SPK${number.padStart(6, '0')}Q"

    fun isSensitive(description: ClipDescription?): Boolean =
        description?.extras?.getBoolean("android.content.extra.IS_SENSITIVE") == true

    fun describe(clip: ClipData?): String {
        if (clip == null || clip.itemCount == 0) return "none"
        val item = clip.getItemAt(0)
        return if (item.uri != null) "uri" else describe(item.text)
    }

    /** How long this process has existed: a small number means it was started for this event. */
    fun processAge(): Long = SystemClock.elapsedRealtime() - Process.getStartElapsedRealtime()
}

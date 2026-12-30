package app.sharely.android.storage

import app.sharely.android.engine.Entries
import app.sharely.android.engine.StorageFailed
import app.sharely.android.protocol.optionalText
import app.sharely.android.protocol.parseObject
import app.sharely.android.protocol.toText
import app.sharely.android.protocol.validOrNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/** What the person chose in the app. Written by packages/features, only read here. */
class Preferences(private val value: JsonObject?) {
    /** Null follows the system. */
    val locale: String?
        get() = value?.let { validOrNull { it.optionalText("locale") } }?.takeIf { it == "ko" || it == "en" }
    val autoCopy get() = flag("autoCopy")
    val autoShare get() = flag("autoShare")
    val preview get() = flag("preview")

    private fun flag(name: String) = (value?.get(name) as? JsonPrimitive)?.content == "true"

    companion object {
        fun read(entries: Entries): Preferences {
            val bytes = try {
                entries.get("preferences")
            } catch (_: StorageFailed) {
                null // The defaults apply, as in the app.
            }
            return Preferences(bytes?.let { validOrNull { parseObject(it.toText()) } })
        }
    }
}

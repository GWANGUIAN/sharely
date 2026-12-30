package app.sharely.android.system

import android.content.Context
import android.content.res.Configuration
import app.sharely.android.R
import app.sharely.android.engine.ItemRecord
import app.sharely.android.engine.Keys
import app.sharely.android.engine.Entries
import app.sharely.android.engine.StorageFailed
import app.sharely.android.engine.isMoving
import app.sharely.android.protocol.Content
import app.sharely.android.protocol.Device
import app.sharely.android.storage.Preferences
import java.util.Locale

/** The context in the language that the person chose in the app. */
fun Context.inLanguageOf(preferences: Preferences): Context {
    val chosen = preferences.locale ?: return this
    val configuration = Configuration(resources.configuration)
    configuration.setLocale(Locale.forLanguageTag(chosen))
    return createConfigurationContext(configuration)
}

/** Name of who sent an item, as `nameOfSender` in packages/features. */
fun Context.senderName(item: ItemRecord, devices: List<Device>): String =
    devices.find { it.deviceId == item.senderId }?.name
        ?: getString(if (item.senderId == null) R.string.timeline_shortcut else R.string.timeline_gone)

fun Context.titleOf(item: ItemRecord, devices: List<Device>): String {
    val sender = senderName(item, devices)
    return when (val content = item.content) {
        is Content.Text, is Content.LongText -> getString(R.string.notice_text, sender)
        is Content.Link -> getString(R.string.notice_link, sender)
        is Content.Named ->
            getString(if (content.isImage) R.string.notice_image else R.string.notice_file, sender)
        Content.Unknown -> getString(R.string.notice_unknown, sender)
    }
}

/** A line about the item. Longer texts are cut by the system anyway. */
fun summaryOf(content: Content): String? = when (content) {
    is Content.Text -> content.text.take(200)
    is Content.LongText -> content.preview.take(200)
    is Content.Link -> content.title ?: content.url
    is Content.Named -> content.name
    Content.Unknown -> null
}

/** What a press on "copy" puts on the clipboard. Null for files, and while a part is missing. */
fun copyableText(item: ItemRecord, entries: Entries): String? = when (val content = item.content) {
    is Content.Text -> content.text
    is Content.Link -> content.url
    is Content.LongText -> try {
        if (item.isMoving) null
        else {
            val parts = (0 until content.file.chunks).map { entries.get(Keys.text(item.itemId, it)) }
            if (null in parts) null
            else String(parts.filterNotNull().fold(ByteArray(0), ByteArray::plus))
        }
    } catch (_: StorageFailed) {
        null
    }
    else -> null
}

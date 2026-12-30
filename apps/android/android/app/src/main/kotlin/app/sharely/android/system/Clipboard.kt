package app.sharely.android.system

import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Context
import android.net.Uri
import app.sharely.android.crypto.randomBytes
import app.sharely.android.crypto.sha256
import app.sharely.android.engine.Entries
import app.sharely.android.engine.StorageFailed
import app.sharely.android.engine.Write

private const val LAST = "clipboard"
private const val SALT_BYTES = 16

/** `ClipDescription.EXTRA_IS_SENSITIVE`, which password managers also set before Android 13. */
private const val SENSITIVE = "android.content.extra.IS_SENSITIVE"

/** What was copied. `files` are pictures and files that other apps offer. */
class Copied(val text: String, val files: List<Uri>, val isProtected: Boolean) {
    val isEmpty get() = text.isEmpty() && files.isEmpty()
}

/**
 * The clipboard, with what Sharely last knew to be on it. That is saved, but only as a hash, so that
 * nothing is sent back after a restart. See `decideShare` in packages/core.
 */
class Clipboard(private val context: Context, private val entries: Entries) {
    private val manager = context.getSystemService(ClipboardManager::class.java)

    /** Works only while a window of this app has the focus. */
    fun read(): Copied {
        val clip = manager.primaryClip ?: return Copied("", emptyList(), false)
        val items = (0 until clip.itemCount).map(clip::getItemAt)
        val files = items.mapNotNull { it.uri }.filter { it.scheme == "content" }
        // Text of a file would be its address.
        val text = if (files.isNotEmpty()) "" else items.firstOrNull()?.coerceToText(context)?.toString()
        return Copied(text ?: "", files, isProtected(clip.description))
    }

    fun isProtected(description: ClipDescription?) =
        description?.extras?.getBoolean(SENSITIVE) == true

    /** Returns whether it worked. */
    fun write(text: String): Boolean {
        // Before writing, because the system may report the copy before it answers.
        remember(text)
        return try {
            manager.setPrimaryClip(ClipData.newPlainText("Sharely", text))
            true
        } catch (_: RuntimeException) {
            false // Longer than what fits between two processes.
        }
    }

    fun remember(text: String) {
        val salt = randomBytes(SALT_BYTES)
        try {
            entries.write(listOf(Write.Put(LAST, salt + hash(salt, text))))
        } catch (_: StorageFailed) {
            // At worst the text is sent once more.
        }
    }

    fun isLastKnown(text: String): Boolean {
        val saved = try {
            entries.get(LAST)
        } catch (_: StorageFailed) {
            null
        }
        if (saved == null || saved.size < SALT_BYTES) return false
        val salt = saved.copyOf(SALT_BYTES)
        return hash(salt, text).contentEquals(saved.copyOfRange(SALT_BYTES, saved.size))
    }

    private fun hash(salt: ByteArray, text: String) = sha256(salt + text.toByteArray())
}

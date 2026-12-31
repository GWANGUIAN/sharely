package app.sharely.android.protocol

import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.util.Base64

private val encoder = Base64.getUrlEncoder().withoutPadding()

fun ByteArray.toBase64Url(): String = encoder.encodeToString(this)

/** Returns null unless this is exactly what `toBase64Url` would write for the result. */
fun String.fromBase64Url(): ByteArray? {
    val bytes = try {
        Base64.getUrlDecoder().decode(this)
    } catch (_: IllegalArgumentException) {
        return null
    }
    // Java also takes padding and stray bits at the end.
    return bytes.takeIf { it.toBase64Url() == this }
}

/** Returns null when the bytes are not UTF-8. */
fun ByteArray.toText(): String? = try {
    Charsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(this)).toString()
} catch (_: CharacterCodingException) {
    null
}

fun concat(vararg parts: ByteArray): ByteArray {
    val joined = ByteArray(parts.sumOf { it.size })
    var offset = 0
    for (part in parts) {
        part.copyInto(joined, offset)
        offset += part.size
    }
    return joined
}

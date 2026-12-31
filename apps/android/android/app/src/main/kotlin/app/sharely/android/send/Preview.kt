package app.sharely.android.send

import android.graphics.Bitmap
import android.graphics.ImageDecoder
import app.sharely.android.engine.FileInfo
import app.sharely.android.protocol.toBase64Url
import app.sharely.android.storage.Files
import java.io.ByteArrayOutputStream
import java.io.IOException
import kotlin.math.max

/** Larger pictures take too long to open only for a small one. */
private const val MAX_BYTES = 30_000_000
private const val EDGE = 160
private const val QUALITY = 70

/** A small picture as base64url WebP, as `previewOf` in packages/features makes it. */
fun previewOf(files: Files, file: FileInfo): String? {
    if (!file.mime.startsWith("image/") || file.size > MAX_BYTES) return null
    val source = ImageDecoder.createSource(files.resolver, files.uriOf(file.ref))
    return try {
        val picture = ImageDecoder.decodeBitmap(source) { decoder, info, _ ->
            val scale = minOf(1f, EDGE / max(info.size.width, info.size.height).toFloat())
            decoder.setTargetSize(
                max(1, (info.size.width * scale).toInt()),
                max(1, (info.size.height * scale).toInt()),
            )
            decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
        }
        val bytes = ByteArrayOutputStream()
        @Suppress("DEPRECATION") // Its replacements need Android 11.
        picture.compress(Bitmap.CompressFormat.WEBP, QUALITY, bytes)
        picture.recycle()
        bytes.toByteArray().toBase64Url()
    } catch (_: IOException) {
        null // Damaged or of an unknown format. The original is still sent.
    }
}

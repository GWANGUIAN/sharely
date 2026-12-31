package app.sharely.android.storage

import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.DocumentsContract
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.system.ErrnoException
import android.system.OsConstants
import android.webkit.MimeTypeMap
import androidx.core.content.FileProvider
import androidx.core.net.toUri
import app.sharely.android.engine.FileFailed
import app.sharely.android.engine.FileFailed.Reason
import app.sharely.android.engine.FileInfo
import app.sharely.android.engine.LocalFiles
import java.io.File
import java.io.FileInputStream
import java.io.FileNotFoundException
import java.io.FileOutputStream
import java.io.IOException
import java.nio.ByteBuffer
import java.util.UUID

private const val DOWNLOAD = "download:"
private const val PICKED = "picked:"
private const val OWN = "own:"

/** Longer than the relay keeps a file. After that nobody can ask for it again. */
private const val KEEP_COPIES_MS = 3L * 24 * 60 * 60 * 1000
private const val MAX_GRANTS = 400

/**
 * The files of this phone. A `ref` says where a file is: in the downloads folder, somewhere the
 * person has picked it, or in the storage of the app, for photos and what other apps shared.
 */
class Files(private val context: Context) : LocalFiles {
    val resolver = context.contentResolver
    private val own = File(context.filesDir, "outgoing")
    private val downloads = MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)

    private inline fun <Value> guarded(work: () -> Value): Value = try {
        work()
    } catch (error: FileNotFoundException) {
        throw FileFailed(Reason.MISSING)
    } catch (error: SecurityException) {
        throw FileFailed(Reason.DENIED)
    } catch (error: IllegalArgumentException) {
        throw FileFailed(Reason.MISSING) // What some providers say about a file that is gone.
    } catch (error: IllegalStateException) {
        throw FileFailed(Reason.MISSING)
    } catch (error: IOException) {
        val errno = (error.cause as? ErrnoException)?.errno
        val isFull = errno == OsConstants.ENOSPC || errno == OsConstants.EDQUOT
        throw FileFailed(if (isFull) Reason.FULL else Reason.DENIED)
    }

    /** What other apps can open, too. */
    fun uriOf(ref: String): Uri = when {
        ref.startsWith(DOWNLOAD) -> ContentUris.withAppendedId(downloads, idOf(ref))
        ref.startsWith(PICKED) -> ref.removePrefix(PICKED).toUri().also {
            if (it.scheme != "content") throw FileFailed(Reason.MISSING)
        }
        ref.startsWith(OWN) ->
            FileProvider.getUriForFile(context, "${context.packageName}.files", ownFile(ref))
        else -> throw FileFailed(Reason.MISSING)
    }

    private fun idOf(ref: String): Long =
        ref.removePrefix(DOWNLOAD).toLongOrNull() ?: throw FileFailed(Reason.MISSING)

    /** `own:<uuid>/<name>`. The name is one that `newOwnFile` has made. */
    private fun ownFile(ref: String): File {
        val (folder, name) = ref.removePrefix(OWN).split('/').takeIf { it.size == 2 }
            ?: throw FileFailed(Reason.MISSING)
        val isOurs = runCatching { UUID.fromString(folder) }.isSuccess && name != ".." && name != "."
        return if (isOurs) File(File(own, folder), name) else throw FileFailed(Reason.MISSING)
    }

    override fun open(ref: String): FileInfo = guarded {
        if (ref.startsWith(OWN)) {
            val file = ownFile(ref)
            if (!file.isFile) throw FileFailed(Reason.MISSING)
            return FileInfo(ref, file.name, mimeOf(file.name), file.length(), file.lastModified())
        }
        val uri = uriOf(ref)
        val found = describe(uri) ?: throw FileFailed(Reason.MISSING)
        if (ref.startsWith(DOWNLOAD) && isPending(uri) != false) throw FileFailed(Reason.MISSING)
        FileInfo(ref, found.name, found.mime, found.size, found.modifiedAt)
    }

    class Described(val name: String, val mime: String, val size: Long, val modifiedAt: Long?)

    /** What an app tells about a file that it offers. Null when there is none. */
    fun describe(uri: Uri): Described? = guarded {
        val cursor = resolver.query(uri, null, null, null, null) ?: return null
        val (name, told, modifiedAt) = cursor.use {
            if (!it.moveToFirst()) return null
            fun column(name: String) = it.getColumnIndex(name).takeIf { index -> index >= 0 && !it.isNull(index) }
            val seconds = column(MediaStore.MediaColumns.DATE_MODIFIED)?.let(it::getLong)
            Triple(
                column(OpenableColumns.DISPLAY_NAME)?.let(it::getString),
                column(OpenableColumns.SIZE)?.let(it::getLong),
                column(DocumentsContract.Document.COLUMN_LAST_MODIFIED)?.let(it::getLong)
                    ?: seconds?.times(1000),
            )
        }
        // The file itself knows best. Some apps guess the size, or do not tell it.
        val size = resolver.openFileDescriptor(uri, "r")?.use { it.statSize }?.takeIf { it >= 0 }
        val mime = resolver.getType(uri) ?: ""
        Described(name ?: nameFor(mime), mime, size ?: told ?: 0, modifiedAt)
    }

    private fun nameFor(mime: String): String {
        val extension = MimeTypeMap.getSingleton().getExtensionFromMimeType(mime)
        return if (extension == null) "file" else "file.$extension"
    }

    private fun mimeOf(name: String): String {
        val extension = name.substringAfterLast('.', "").lowercase()
        return MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension) ?: ""
    }

    override fun read(ref: String, offset: Long, length: Int): ByteArray = guarded {
        val descriptor = resolver.openFileDescriptor(uriOf(ref), "r")
            ?: throw FileFailed(Reason.MISSING)
        val buffer = ByteBuffer.allocate(length)
        FileInputStream(descriptor.fileDescriptor).use { stream ->
            descriptor.use {
                val channel = stream.channel
                while (buffer.hasRemaining()) {
                    if (channel.read(buffer, offset + buffer.position()) < 0) break
                }
            }
        }
        buffer.array().copyOf(buffer.position())
    }

    // Files from the person

    /** Remembers a file that was picked, so that it can still be read after a restart. */
    fun keep(uri: Uri): FileInfo {
        try {
            resolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
            val grants = resolver.persistedUriPermissions
            if (grants.size > MAX_GRANTS) {
                val oldest = grants.minBy { it.persistedTime }
                resolver.releasePersistableUriPermission(
                    oldest.uri,
                    Intent.FLAG_GRANT_READ_URI_PERMISSION,
                )
            }
        } catch (_: SecurityException) {
            // This app gives access only until it is closed. A copy stays.
            return copy(uri)
        }
        return open(PICKED + uri)
    }

    /** Copies what another app shares, because its permission ends with the screen that got it. */
    fun copy(uri: Uri, limit: Long = Long.MAX_VALUE): FileInfo = guarded {
        // Another app must not make this one read its own files.
        val isOurs = uri.authority?.startsWith(context.packageName) == true
        if (uri.scheme != "content" || isOurs) throw FileFailed(Reason.DENIED)
        val source = describe(uri) ?: throw FileFailed(Reason.MISSING)
        if (source.size > limit) {
            return FileInfo("", source.name, source.mime, source.size, null)
        }
        val (ref, file) = newOwnFile(source.name)
        val input = resolver.openInputStream(uri) ?: throw FileFailed(Reason.MISSING)
        try {
            input.use { from -> file.outputStream().use { from.copyTo(it, 1 shl 16) } }
        } catch (error: IOException) {
            file.parentFile?.deleteRecursively()
            throw error
        }
        FileInfo(ref, source.name, source.mime, file.length(), file.lastModified())
    }

    fun newOwnFile(name: String): Pair<String, File> {
        val folder = UUID.randomUUID().toString()
        // The name also comes from other apps, and must not lead out of the folder.
        val safe = name.map { if (it in "\\/:*?\"<>|" || it.isISOControl()) '_' else it }
            .joinToString("").trim('.', ' ').takeLast(100).ifEmpty { "file" }
        val file = File(File(own, folder).apply { mkdirs() }, safe)
        return "$OWN$folder/$safe" to file
    }

    /** Deletes copies that nobody can need any more. */
    fun prune(now: Long = System.currentTimeMillis()) {
        for (folder in own.listFiles().orEmpty()) {
            if (now - folder.lastModified() > KEEP_COPIES_MS) folder.deleteRecursively()
        }
    }

    // Received files

    override fun create(name: String, mime: String, size: Long): String = guarded {
        if (context.filesDir.usableSpace < size) throw FileFailed(Reason.FULL)
        val values = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, name)
            val known = mimeOf(name).ifEmpty { mime }
            put(MediaStore.MediaColumns.MIME_TYPE, known.ifEmpty { "application/octet-stream" })
            put(MediaStore.MediaColumns.IS_PENDING, 1)
        }
        val uri = resolver.insert(downloads, values) ?: throw FileFailed(Reason.DENIED)
        // Until something is written there is no file, and an empty one would never come to be.
        resolver.openFileDescriptor(uri, "w")?.close()
        DOWNLOAD + ContentUris.parseId(uri)
    }

    /** Null when there is no such file. */
    private fun isPending(uri: Uri): Boolean? {
        val columns = arrayOf(MediaStore.MediaColumns.IS_PENDING)
        val cursor = if (Build.VERSION.SDK_INT >= 30) {
            val all = Bundle().apply {
                putInt(MediaStore.QUERY_ARG_MATCH_PENDING, MediaStore.MATCH_INCLUDE)
            }
            resolver.query(uri, columns, all, null)
        } else {
            @Suppress("DEPRECATION")
            resolver.query(MediaStore.setIncludePending(uri), columns, null, null, null)
        }
        return cursor?.use { if (it.moveToFirst()) it.getInt(0) == 1 else null }
    }

    override fun canResume(ref: String): Boolean = try {
        ref.startsWith(DOWNLOAD) && guarded { isPending(uriOf(ref)) } == true
    } catch (_: FileFailed) {
        false
    }

    override fun write(ref: String, offset: Long, bytes: ByteArray) = guarded {
        if (!ref.startsWith(DOWNLOAD)) throw FileFailed(Reason.DENIED)
        val descriptor = resolver.openFileDescriptor(uriOf(ref), "rw")
            ?: throw FileFailed(Reason.MISSING)
        FileOutputStream(descriptor.fileDescriptor).use { stream ->
            descriptor.use {
                val buffer = ByteBuffer.wrap(bytes)
                while (buffer.hasRemaining()) stream.channel.write(buffer, offset + buffer.position())
            }
        }
    }

    override fun finish(ref: String) = guarded {
        if (!canResume(ref)) throw FileFailed(Reason.MISSING)
        val values = ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }
        if (resolver.update(uriOf(ref), values, null, null) == 0) throw FileFailed(Reason.MISSING)
    }

    override fun discard(ref: String) {
        if (!canResume(ref)) return
        try {
            guarded { resolver.delete(uriOf(ref), null, null) }
        } catch (_: FileFailed) {
            // Gone already. The system deletes unfinished files after a week in any case.
        }
    }
}

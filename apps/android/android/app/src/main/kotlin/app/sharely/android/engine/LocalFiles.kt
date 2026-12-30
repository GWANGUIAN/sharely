package app.sharely.android.engine

/** Why a file cannot be read or written. */
class FileFailed(val reason: Reason) : Exception(reason.word) {
    enum class Reason(val word: String) { MISSING("missing"), DENIED("denied"), FULL("full") }
}

/** `ref` opens the same file again after a restart. */
class FileInfo(
    val ref: String,
    val name: String,
    val mime: String,
    val size: Long,
    val modifiedAt: Long?,
)

/** The files of this phone, as `FilePort` in packages/platform. All throw `FileFailed`. */
interface LocalFiles {
    fun open(ref: String): FileInfo
    fun read(ref: String, offset: Long, length: Int): ByteArray

    /** Starts a file in the downloads folder and returns its `ref`. */
    fun create(name: String, mime: String, size: Long): String

    /** Whether the unfinished file is still there. */
    fun canResume(ref: String): Boolean
    fun write(ref: String, offset: Long, bytes: ByteArray)

    /** Makes the finished file visible. */
    fun finish(ref: String)
    fun discard(ref: String)
}

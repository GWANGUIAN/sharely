package app.sharely.android.protocol

import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonObjectBuilder
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** How to fetch and open content that is too large for the message itself. */
data class FileReference(val key: String, val size: Long, val chunks: Int) {
    fun toJson() = buildJsonObject {
        put("key", key)
        put("size", size)
        put("chunks", chunks)
    }

    companion object {
        fun read(value: JsonObject): FileReference {
            val size = value.count("size")
            // Larger ones cannot come from the relay, and their count would not fit.
            if (size > Int.MAX_VALUE.toLong() * CHUNK_BYTES) throw InvalidData("size")
            if (value.positive("chunks") != chunkCount(size).toLong()) throw InvalidData("chunks")
            return FileReference(value.binary("key", 32), size, chunkCount(size))
        }
    }
}

/** The schemas of packages/protocol/src/content.ts. */
sealed interface Content {
    val file: FileReference? get() = null

    data class Text(val text: String, val app: String? = null) : Content

    /** `preview` is the beginning, to show before the rest arrives. */
    data class LongText(
        override val file: FileReference,
        val preview: String,
        val app: String? = null,
    ) : Content

    data class Link(val url: String, val title: String? = null, val app: String? = null) : Content

    /** `preview` is a small picture as base64url. Only for images. */
    data class Named(
        val isImage: Boolean,
        val name: String,
        val mime: String,
        override val file: FileReference,
        val preview: String? = null,
        val app: String? = null,
    ) : Content

    /** Made by a newer app. */
    data object Unknown : Content

    fun toJson(): JsonObject = buildJsonObject {
        when (val content = this@Content) {
            is Text -> {
                put("kind", "text")
                put("text", content.text)
                putSource(content.app)
            }
            is LongText -> {
                put("kind", "text")
                put("file", content.file.toJson())
                put("preview", content.preview)
                putSource(content.app)
            }
            is Link -> {
                put("kind", "link")
                put("url", content.url)
                content.title?.let { put("title", it) }
                putSource(content.app)
            }
            is Named -> {
                put("kind", if (content.isImage) "image" else "file")
                put("name", content.name)
                put("mime", content.mime)
                put("file", content.file.toJson())
                putSource(content.app)
                content.preview?.let { put("preview", it) }
            }
            Unknown -> put("kind", "unknown")
        }
    }

    companion object {
        fun read(value: JsonObject): Content {
            val kind = value.text("kind")
            if (kind !in setOf("text", "link", "image", "file")) return Unknown
            val app = value["source"]?.let { value.child("source").optionalText("app") }
            return when (kind) {
                "text" -> value.optionalText("text")?.let { Text(it, app) }
                    ?: LongText(FileReference.read(value.child("file")), value.text("preview"), app)
                "link" -> Link(value.webAddress("url"), value.optionalText("title"), app)
                else -> Named(
                    isImage = kind == "image",
                    name = value.sized("name", 1..255),
                    mime = value.sized("mime", 0..255),
                    file = FileReference.read(value.child("file")),
                    preview = if (kind == "image") value.optionalText("preview") else null,
                    app = app,
                )
            }
        }

        fun decode(bytes: ByteArray): Content = read(parseObject(bytes.toText()))
    }
}

private fun JsonObjectBuilder.putSource(app: String?) {
    if (app != null) put("source", buildJsonObject { put("app", app) })
}

private fun JsonObject.sized(name: String, sizes: IntRange): String =
    text(name).also { if (it.length !in sizes) throw InvalidData(name) }

private fun JsonObject.webAddress(name: String): String =
    text(name).also { if (!isWebAddress(it)) throw InvalidData(name) }

/** Browsers take more than Java does, so only the parts that matter are checked. */
fun isWebAddress(text: String): Boolean {
    val rest = Regex("^https?://([^/?#\\s]+)\\S*$", RegexOption.IGNORE_CASE).find(text) ?: return false
    val host = rest.groupValues[1].substringAfterLast('@')
    return host.isNotEmpty() && !host.startsWith(":")
}

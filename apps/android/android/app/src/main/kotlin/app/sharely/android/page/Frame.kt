package app.sharely.android.page

import app.sharely.android.protocol.InvalidData
import app.sharely.android.protocol.child
import app.sharely.android.protocol.list
import app.sharely.android.protocol.parseObject
import app.sharely.android.protocol.toText
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject

/** What travels to and from the page: JSON with raw bytes behind it. See `src/native/frame.ts`. */
class Frame(val body: JsonObject, val blobs: List<ByteArray> = emptyList()) {
    fun encode(): ByteArray {
        val head = buildJsonObject {
            put("blobs", JsonArray(blobs.map { JsonPrimitive(it.size) }))
            put("body", body)
        }.toString().toByteArray()
        val size = Int.SIZE_BYTES + head.size + blobs.sumOf { it.size }
        val buffer = ByteBuffer.allocate(size).order(ByteOrder.LITTLE_ENDIAN)
        buffer.putInt(head.size).put(head)
        for (blob in blobs) buffer.put(blob)
        return buffer.array()
    }

    companion object {
        /** Throws `InvalidData` when it is not a whole frame. */
        fun decode(bytes: ByteArray): Frame {
            val buffer = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
            fun take(size: Int?): ByteArray {
                if (size == null || size !in 0..buffer.remaining()) throw InvalidData("length")
                return ByteArray(size).also(buffer::get)
            }
            if (bytes.size < Int.SIZE_BYTES) throw InvalidData("frame")
            val head = parseObject(take(buffer.getInt()).toText())
            val blobs = head.list("blobs").map { take((it as? JsonPrimitive)?.content?.toIntOrNull()) }
            if (buffer.hasRemaining()) throw InvalidData("frame")
            return Frame(head.child("body"), blobs)
        }
    }
}

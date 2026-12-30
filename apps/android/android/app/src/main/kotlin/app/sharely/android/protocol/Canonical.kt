package app.sharely.android.protocol

import java.nio.ByteBuffer

/** The same byte form as `canonicalBytes` in packages/protocol. Fields: text, number, bytes, list. */
fun canonicalBytes(purpose: String, vararg fields: Any): ByteArray =
    concat(encodeField("sharely/v1/$purpose"), *fields.map(::encodeField).toTypedArray())

private fun encodeField(field: Any): ByteArray = when (field) {
    is String -> withLength(field.toByteArray())
    is ByteArray -> withLength(field)
    is Int -> encodeNumber(field.toLong())
    is Long -> encodeNumber(field)
    is List<*> -> concat(
        encodeNumber(field.size.toLong()),
        *field.map { encodeField(requireNotNull(it)) }.toTypedArray(),
    )
    else -> throw IllegalArgumentException("not a field: ${field::class}")
}

private fun encodeNumber(value: Long): ByteArray {
    require(value >= 0)
    return ByteBuffer.allocate(8).putLong(value).array()
}

private fun withLength(content: ByteArray) =
    concat(ByteBuffer.allocate(4).putInt(content.size).array(), content)

fun itemBytes(spaceId: String, header: ItemHeader): ByteArray = canonicalBytes(
    "item",
    spaceId,
    header.itemId,
    header.senderId,
    when (val targets = header.targets) {
        Targets.All -> listOf("all")
        is Targets.Only -> listOf("list", targets.deviceIds)
    },
    header.epoch,
    header.createdAt,
    header.expiresAt,
    listOfNotNull(header.blobId),
)

fun inboxItemBytes(spaceId: String, item: InboxItem): ByteArray = canonicalBytes(
    "inbox-item",
    spaceId,
    item.itemId,
    item.inboxKey,
    item.createdAt,
    item.expiresAt,
    listOfNotNull(item.blobId),
)

fun chunkBytes(blobId: String, index: Int, isLast: Boolean): ByteArray =
    canonicalBytes("chunk", blobId, index, if (isLast) 1 else 0)

fun authBytes(audience: String, spaceId: String, deviceId: String, challenge: String): ByteArray =
    canonicalBytes("auth", audience, spaceId, deviceId, challenge)

/** What a roster signature covers: the exact bytes that were sent. */
fun rosterBytes(body: ByteArray): ByteArray = canonicalBytes("roster", body)

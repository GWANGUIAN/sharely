package app.sharely.android.crypto

import app.sharely.android.protocol.CHUNK_BYTES
import app.sharely.android.protocol.Content
import app.sharely.android.protocol.EncryptedItem
import app.sharely.android.protocol.FileReference
import app.sharely.android.protocol.INLINE_CIPHERTEXT_BYTES
import app.sharely.android.protocol.Inbox
import app.sharely.android.protocol.InboxItem
import app.sharely.android.protocol.ItemHeader
import app.sharely.android.protocol.KeyEnvelope
import app.sharely.android.protocol.canonicalBytes
import app.sharely.android.protocol.chunkBytes
import app.sharely.android.protocol.chunkCount
import app.sharely.android.protocol.fromBase64Url
import app.sharely.android.protocol.inboxItemBytes
import app.sharely.android.protocol.itemBytes
import app.sharely.android.protocol.toBase64Url
import app.sharely.android.protocol.validOrNull

class SpaceKey(val spaceId: String, val epoch: Long, val secret: ByteArray)

/** Value in the signed roster that shows whether a key is the one the signer made. */
fun keyCheckOf(key: SpaceKey): String =
    deriveKey(key.secret, canonicalBytes("key-check", key.spaceId, key.epoch)).toBase64Url()

/**
 * Anyone can seal a key for this device, so the result counts only if it matches `keyCheck` of the
 * verified roster for that epoch.
 */
fun openSpaceKey(
    spaceId: String,
    envelope: KeyEnvelope,
    agree: KeyPair,
    keyCheck: String,
): SpaceKey? {
    val sealed = envelope.sealed.fromBase64Url() ?: return null
    val info = canonicalBytes("space-key", spaceId, envelope.epoch, envelope.recipientId)
    val secret = hpkeOpen(agree, sealed, info)?.takeIf { it.size == KEY_BYTES } ?: return null
    return SpaceKey(spaceId, envelope.epoch, secret).takeIf { keyCheckOf(it) == keyCheck }
}

fun itemKey(key: SpaceKey, itemId: String): ByteArray =
    deriveKey(key.secret, canonicalBytes("item-key", key.spaceId, key.epoch, itemId))

/** Null when the content is too large for a message and has to travel as a file. */
fun sealItem(
    key: SpaceKey,
    header: ItemHeader,
    content: Content,
    random: RandomBytes = randomBytes,
): EncryptedItem? {
    require(header.epoch == key.epoch)
    val plaintext = content.toJson().toString().toByteArray()
    val sealed = encrypt(itemKey(key, header.itemId), plaintext, itemBytes(key.spaceId, header), random)
    if (sealed.size > INLINE_CIPHERTEXT_BYTES) return null
    return EncryptedItem(header, sealed.toBase64Url())
}

/** Null when it cannot be opened or does not hold valid content. The caller checks the expiry. */
fun openItem(key: SpaceKey, item: EncryptedItem): Content? {
    if (item.header.epoch != key.epoch) return null
    val sealed = item.ciphertext.fromBase64Url() ?: return null
    val bound = itemBytes(key.spaceId, item.header)
    val plaintext = decrypt(itemKey(key, item.itemId), sealed, bound) ?: return null
    return validOrNull { Content.decode(plaintext) }
}

/** `inbox` must come from a verified roster and `key` must be the space key of that roster. */
fun openInboxItem(key: SpaceKey, inbox: Inbox, item: InboxItem): Content? {
    if (item.inboxKey != inbox.publicKey) return null
    val wrapKey = deriveKey(key.secret, canonicalBytes("inbox-wrap", key.spaceId, key.epoch))
    val wrapped = inbox.wrappedPrivateKey.fromBase64Url() ?: return null
    val bound = canonicalBytes("inbox-private-key", inbox.publicKey)
    val privateKey = decrypt(wrapKey, wrapped, bound)?.let(::privateKeyOf) ?: return null
    val pair = KeyPair(privateKey, inbox.publicKey.fromBase64Url() ?: return null)
    val sealed = item.sealed.fromBase64Url() ?: return null
    val plaintext = hpkeOpen(pair, sealed, inboxItemBytes(key.spaceId, item)) ?: return null
    return validOrNull { Content.decode(plaintext) }
}

/** Makes the key of a new file. The result travels inside the item's ciphertext. */
fun createFile(size: Long, random: RandomBytes = randomBytes) =
    FileReference(random(KEY_BYTES).toBase64Url(), size, chunkCount(size))

fun plainLength(file: FileReference, index: Int): Int =
    if (index == file.chunks - 1) (file.size - index.toLong() * CHUNK_BYTES).toInt() else CHUNK_BYTES

/** Null when the file has changed since `createFile`. */
fun sealChunk(
    file: FileReference,
    blobId: String,
    index: Int,
    plaintext: ByteArray,
    random: RandomBytes = randomBytes,
): ByteArray? {
    val key = file.key.fromBase64Url() ?: return null
    if (index !in 0 until file.chunks || plaintext.size != plainLength(file, index)) return null
    return encrypt(key, plaintext, chunkBytes(blobId, index, index == file.chunks - 1), random)
}

fun openChunk(file: FileReference, blobId: String, index: Int, sealed: ByteArray): ByteArray? {
    val key = file.key.fromBase64Url() ?: return null
    if (index !in 0 until file.chunks) return null
    val bound = chunkBytes(blobId, index, index == file.chunks - 1)
    return decrypt(key, sealed, bound)?.takeIf { it.size == plainLength(file, index) }
}

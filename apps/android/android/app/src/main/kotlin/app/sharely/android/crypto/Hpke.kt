package app.sharely.android.crypto

import app.sharely.android.protocol.concat

// Opens HPKE (RFC 9180) messages: DHKEM(P-256, HKDF-SHA256), HKDF-SHA256, AES-256-GCM, base mode.
// The native part never seals: connecting devices and changing keys happens in the app.

private const val ENCAPSULATED_BYTES = 65
private val EMPTY = ByteArray(0)
private val ZERO_SALT = ByteArray(32)
private val VERSION = "HPKE-v1".toByteArray()
private val KEM_SUITE = "KEM".toByteArray() + byteArrayOf(0, 0x10)
private val HPKE_SUITE = "HPKE".toByteArray() + byteArrayOf(0, 0x10, 0, 1, 0, 2)

private fun labeledExtract(suite: ByteArray, salt: ByteArray, label: String, secret: ByteArray) =
    hmac(if (salt.isEmpty()) ZERO_SALT else salt, concat(VERSION, suite, label.toByteArray(), secret))

/** For at most one hash block, which is all that this suite needs. */
private fun labeledExpand(
    suite: ByteArray,
    key: ByteArray,
    label: String,
    info: ByteArray,
    length: Int,
): ByteArray {
    val size = byteArrayOf(0, length.toByte())
    val labeled = concat(size, VERSION, suite, label.toByteArray(), info, byteArrayOf(1))
    return hmac(key, labeled).copyOf(length)
}

/** Null when it was not sealed for this key and this `info`. */
fun hpkeOpen(recipient: KeyPair, sealed: ByteArray, info: ByteArray): ByteArray? {
    if (sealed.size < ENCAPSULATED_BYTES) return null
    val encapsulated = sealed.copyOf(ENCAPSULATED_BYTES)
    val sender = publicKeyOf(encapsulated) ?: return null
    val shared = labeledExtract(KEM_SUITE, EMPTY, "eae_prk", agree(recipient.privateKey, sender))
    val both = encapsulated + recipient.raw
    val secret = labeledExpand(KEM_SUITE, shared, "shared_secret", both, KEY_BYTES)
    val context = concat(
        byteArrayOf(0),
        labeledExtract(HPKE_SUITE, EMPTY, "psk_id_hash", EMPTY),
        labeledExtract(HPKE_SUITE, EMPTY, "info_hash", info),
    )
    val schedule = labeledExtract(HPKE_SUITE, secret, "secret", EMPTY)
    val key = labeledExpand(HPKE_SUITE, schedule, "key", context, KEY_BYTES)
    val nonce = labeledExpand(HPKE_SUITE, schedule, "base_nonce", context, 12)
    return aesDecrypt(key, nonce, sealed, EMPTY, ENCAPSULATED_BYTES)
}

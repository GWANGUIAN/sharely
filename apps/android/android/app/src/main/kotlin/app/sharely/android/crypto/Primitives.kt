package app.sharely.android.crypto

import app.sharely.android.protocol.concat
import java.security.GeneralSecurityException
import java.security.MessageDigest
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/** Returns that many random bytes. Tests replace it to get repeatable results. */
typealias RandomBytes = (length: Int) -> ByteArray

private val secureRandom = SecureRandom()
val randomBytes: RandomBytes = { length -> ByteArray(length).also(secureRandom::nextBytes) }

const val KEY_BYTES = 32
private const val NONCE_BYTES = 12
private const val TAG_BYTES = 16
private val NO_SALT = ByteArray(32)

fun sha256(data: ByteArray): ByteArray = MessageDigest.getInstance("SHA-256").digest(data)

fun hmac(key: ByteArray, data: ByteArray): ByteArray = Mac.getInstance("HmacSHA256").run {
    init(SecretKeySpec(key, "HmacSHA256"))
    doFinal(data)
}

/** HKDF-SHA-256 without salt, for one block. `info` names the use. */
fun deriveKey(secret: ByteArray, info: ByteArray): ByteArray =
    hmac(hmac(NO_SALT, secret), concat(info, byteArrayOf(1)))

private fun aes(mode: Int, key: ByteArray, nonce: ByteArray, bound: ByteArray): Cipher =
    Cipher.getInstance("AES/GCM/NoPadding").apply {
        init(mode, SecretKeySpec(key, "AES"), GCMParameterSpec(TAG_BYTES * 8, nonce))
        updateAAD(bound)
    }

/** Null for a wrong key and for changed or missing bytes. */
fun aesDecrypt(
    key: ByteArray,
    nonce: ByteArray,
    sealed: ByteArray,
    bound: ByteArray,
    offset: Int = 0,
): ByteArray? {
    if (sealed.size - offset < TAG_BYTES) return null
    return try {
        aes(Cipher.DECRYPT_MODE, key, nonce, bound).doFinal(sealed, offset, sealed.size - offset)
    } catch (_: GeneralSecurityException) {
        null
    }
}

/** Encrypts under a random nonce, which goes in front of the result. */
fun encrypt(key: ByteArray, plaintext: ByteArray, bound: ByteArray, random: RandomBytes): ByteArray {
    val nonce = random(NONCE_BYTES)
    val sealed = ByteArray(NONCE_BYTES + plaintext.size + TAG_BYTES)
    nonce.copyInto(sealed)
    // Straight into the result: a chunk of a file should not be in memory twice.
    aes(Cipher.ENCRYPT_MODE, key, nonce, bound)
        .doFinal(plaintext, 0, plaintext.size, sealed, NONCE_BYTES)
    return sealed
}

fun decrypt(key: ByteArray, sealed: ByteArray, bound: ByteArray): ByteArray? {
    if (sealed.size < NONCE_BYTES + TAG_BYTES) return null
    return aesDecrypt(key, sealed.copyOf(NONCE_BYTES), sealed, bound, NONCE_BYTES)
}

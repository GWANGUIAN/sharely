package app.sharely.android.crypto

import app.sharely.android.protocol.InvalidData
import app.sharely.android.protocol.fromBase64Url
import app.sharely.android.protocol.parseObject
import app.sharely.android.protocol.text
import app.sharely.android.protocol.toBase64Url
import java.math.BigInteger
import java.security.AlgorithmParameters
import java.security.GeneralSecurityException
import java.security.KeyFactory
import java.security.PrivateKey
import java.security.PublicKey
import java.security.Signature
import java.security.interfaces.ECPrivateKey
import java.security.spec.ECFieldFp
import java.security.spec.ECGenParameterSpec
import java.security.spec.ECParameterSpec
import java.security.spec.ECPoint
import java.security.spec.ECPublicKeySpec
import java.security.spec.PKCS8EncodedKeySpec
import javax.crypto.KeyAgreement

private const val PART = 32
private const val POINT_BYTES = 1 + 2 * PART
private const val UNCOMPRESSED: Byte = 4

private val curve: ECParameterSpec = AlgorithmParameters.getInstance("EC").run {
    init(ECGenParameterSpec("secp256r1"))
    getParameterSpec(ECParameterSpec::class.java)
}

/** A P-256 key pair. `raw` is the uncompressed public point. */
class KeyPair(val privateKey: PrivateKey, val raw: ByteArray)

/** The keys that make a device this device. */
class DeviceKeys(val sign: KeyPair, val agree: KeyPair) {
    companion object {
        /** Reads what `exportDeviceKeys` in packages/crypto writes. */
        fun read(json: String): DeviceKeys {
            val value = parseObject(json)
            fun pair(private: String, public: String): KeyPair {
                val raw = value.text(public).fromBase64Url()
                if (raw == null || publicKeyOf(raw) == null) throw InvalidData("key")
                val key = value.text(private).fromBase64Url()?.let(::privateKeyOf)
                return KeyPair(key ?: throw InvalidData("key"), raw)
            }
            return DeviceKeys(pair("signPrivate", "signKey"), pair("agreePrivate", "agreeKey"))
        }
    }
}

/** Null when the bytes are not a PKCS #8 private key on this curve. */
fun privateKeyOf(pkcs8: ByteArray): PrivateKey? = try {
    val key = KeyFactory.getInstance("EC").generatePrivate(PKCS8EncodedKeySpec(pkcs8))
    key.takeIf { it is ECPrivateKey && it.params.curve == curve.curve }
} catch (_: GeneralSecurityException) {
    null
}

/** Refuses anything but an uncompressed point on the curve. */
fun publicKeyOf(raw: ByteArray): PublicKey? {
    if (raw.size != POINT_BYTES || raw[0] != UNCOMPRESSED) return null
    val x = BigInteger(1, raw.copyOfRange(1, 1 + PART))
    val y = BigInteger(1, raw.copyOfRange(1 + PART, POINT_BYTES))
    // Java does not promise this check, and without it a chosen point could reveal the private key.
    val prime = (curve.curve.field as ECFieldFp).p
    if (x >= prime || y >= prime) return null
    val right = (x.pow(3) + curve.curve.a * x + curve.curve.b).mod(prime)
    if (y.pow(2).mod(prime) != right) return null
    return KeyFactory.getInstance("EC").generatePublic(ECPublicKeySpec(ECPoint(x, y), curve))
}

fun agree(privateKey: PrivateKey, publicKey: PublicKey): ByteArray =
    KeyAgreement.getInstance("ECDH").run {
        init(privateKey)
        doPhase(publicKey, true)
        generateSecret()
    }

fun sign(pair: KeyPair, data: ByteArray): String {
    val der = Signature.getInstance("SHA256withECDSA").run {
        initSign(pair.privateKey)
        update(data)
        sign()
    }
    return derToRaw(der).toBase64Url()
}

fun verifySignature(signKey: String, signature: String, data: ByteArray): Boolean {
    val key = signKey.fromBase64Url()?.let(::publicKeyOf) ?: return false
    val raw = signature.fromBase64Url()?.takeIf { it.size == 2 * PART } ?: return false
    return try {
        Signature.getInstance("SHA256withECDSA").run {
            initVerify(key)
            update(data)
            verify(rawToDer(raw))
        }
    } catch (_: GeneralSecurityException) {
        false
    }
}

// Java writes the two numbers of a signature as DER, the protocol as 32 bytes each.

private fun derToRaw(der: ByteArray): ByteArray {
    val raw = ByteArray(2 * PART)
    var offset = 2 // SEQUENCE and its length, which is below 128 for this curve.
    for (part in 0..1) {
        val length = der[offset + 1].toInt()
        val number = der.copyOfRange(offset + 2, offset + 2 + length)
        val digits = number.dropWhile { it == 0.toByte() }.toByteArray()
        digits.copyInto(raw, (part + 1) * PART - digits.size)
        offset += 2 + length
    }
    return raw
}

private fun rawToDer(raw: ByteArray): ByteArray {
    val numbers = listOf(raw.copyOf(PART), raw.copyOfRange(PART, 2 * PART)).map {
        val bytes = BigInteger(1, it).toByteArray()
        byteArrayOf(2, bytes.size.toByte()) + bytes
    }
    return byteArrayOf(0x30, numbers.sumOf { it.size }.toByte()) + numbers[0] + numbers[1]
}

package app.sharely.android.storage

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import app.sharely.android.crypto.DeviceKeys
import app.sharely.android.engine.Entries
import app.sharely.android.engine.StorageFailed
import app.sharely.android.engine.Write
import app.sharely.android.protocol.toText
import app.sharely.android.protocol.validOrNull
import java.security.GeneralSecurityException
import java.security.KeyStore
import java.security.ProviderException
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

private const val PROVIDER = "AndroidKeyStore"
private const val ALIAS = "secrets"
private const val NONCE_BYTES = 12
private const val TAG_BITS = 128

/** Under this name packages/client saves the keys of this device. */
private const val DEVICE_KEYS = "device-keys"

/**
 * Small secrets, sealed with a key that never leaves the hardware of the phone. No lock screen is
 * asked for it, because items also arrive while nobody looks.
 */
class Secrets(private val entries: Entries) {
    fun get(name: String): ByteArray? {
        val sealed = entries.get(name) ?: return null
        return guarded {
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            val nonce = GCMParameterSpec(TAG_BITS, sealed, 0, NONCE_BYTES)
            cipher.init(Cipher.DECRYPT_MODE, key(), nonce)
            cipher.updateAAD(name.toByteArray())
            cipher.doFinal(sealed, NONCE_BYTES, sealed.size - NONCE_BYTES)
        }
    }

    fun set(name: String, value: ByteArray) {
        val sealed = guarded {
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE, key())
            cipher.updateAAD(name.toByteArray())
            cipher.iv + cipher.doFinal(value)
        }
        entries.write(listOf(Write.Put(name, sealed)))
    }

    fun delete(name: String) = entries.write(listOf(Write.Delete(name)))

    fun deviceKeys(): DeviceKeys? =
        get(DEVICE_KEYS)?.toText()?.let { validOrNull { DeviceKeys.read(it) } }

    private fun key(): SecretKey {
        val store = KeyStore.getInstance(PROVIDER).apply { load(null) }
        (store.getKey(ALIAS, null) as? SecretKey)?.let { return it }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, PROVIDER)
        val purposes = KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        generator.init(
            KeyGenParameterSpec.Builder(ALIAS, purposes)
                .setKeySize(256)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .build(),
        )
        return generator.generateKey()
    }

    private inline fun <Value> guarded(work: () -> Value): Value = try {
        work()
    } catch (error: GeneralSecurityException) {
        throw StorageFailed(isFull = false)
    } catch (error: ProviderException) {
        throw StorageFailed(isFull = false) // The service behind the key store has gone away.
    } catch (error: IllegalArgumentException) {
        throw StorageFailed(isFull = false) // Too short to be ours.
    }
}

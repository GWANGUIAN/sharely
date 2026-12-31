package app.sharely.android.crypto

import app.sharely.android.protocol.Content
import app.sharely.android.protocol.FileReference
import app.sharely.android.protocol.authBytes
import app.sharely.android.protocol.canonicalBytes
import app.sharely.android.protocol.child
import app.sharely.android.protocol.chunkBytes
import app.sharely.android.protocol.count
import app.sharely.android.protocol.flag
import app.sharely.android.protocol.fromBase64Url
import app.sharely.android.protocol.inboxItemBytes
import app.sharely.android.protocol.itemBytes
import app.sharely.android.protocol.objects
import app.sharely.android.protocol.optionalText
import app.sharely.android.protocol.parseObject
import app.sharely.android.protocol.readEncryptedItem
import app.sharely.android.protocol.readInboxItem
import app.sharely.android.protocol.readKeyEnvelope
import app.sharely.android.protocol.readRoster
import app.sharely.android.protocol.readSignedRoster
import app.sharely.android.protocol.rosterBytes
import app.sharely.android.protocol.text
import app.sharely.android.protocol.toBase64Url
import java.io.File
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The checks of packages/crypto/src/vectors.test.ts that concern the native part, on the same file. */
class VectorsTest {
    private val vectors = parseObject(File(System.getProperty("vectors")!!).readText())
    private val rosters = vectors.objects("rosters")
    private val spaceKey = vectors.child("spaceKey").let {
        SpaceKey(it.text("spaceId"), it.count("epoch"), bytes(it.text("secret")))
    }

    private fun bytes(text: String) = checkNotNull(text.fromBase64Url())
    private fun keysOf(party: String): DeviceKeys =
        DeviceKeys.read(vectors.child("parties").child(party).child("keys").toString())

    @Test
    fun `canonical bytes`() {
        val written = canonicalBytes("example", "é", 258, listOf("a", listOf("b")), emptyList<Any>())
        assertEquals(vectors.child("canonicalBytes").text("bytes"), written.toBase64Url())
    }

    @Test
    fun `space key`() {
        val keyCheck = vectors.child("spaceKey").text("keyCheck")
        assertEquals(keyCheck, keyCheckOf(spaceKey))
        val envelope = readKeyEnvelope(vectors.child("keyEnvelope").child("envelope"))
        val agree = keysOf("guest").agree
        assertArrayEquals(
            spaceKey.secret,
            openSpaceKey(spaceKey.spaceId, envelope, agree, keyCheck)?.secret,
        )
        assertNull(openSpaceKey(spaceKey.spaceId, envelope, agree, "A".repeat(43)))
        assertNull(openSpaceKey(spaceKey.spaceId, envelope, keysOf("host").agree, keyCheck))
    }

    @Test
    fun items() {
        for (vector in vectors.objects("items")) {
            val item = readEncryptedItem(vector.child("item"))
            assertEquals(vector.text("itemKey"), itemKey(spaceKey, item.itemId).toBase64Url())
            assertEquals(
                vector.text("additionalData"),
                itemBytes(spaceKey.spaceId, item.header).toBase64Url(),
            )
            val content = Content.decode(vector.text("plaintext").toByteArray())
            assertEquals(content, openItem(spaceKey, item))
            if (content == Content.Unknown) continue
            assertEquals(vector.text("plaintext"), content.toJson().toString())
            val nonce = bytes(vector.text("nonce"))
            assertEquals(item, sealItem(spaceKey, item.header, content) { nonce })
        }
    }

    @Test
    fun `invalid items`() {
        for (vector in vectors.objects("invalidItems")) {
            assertNull(vector.text("name"), openItem(spaceKey, readEncryptedItem(vector.child("item"))))
        }
    }

    @Test
    fun file() {
        val vector = vectors.child("file")
        val file = FileReference.read(vector.child("reference"))
        val blobId = vector.text("blobId")
        val plaintext = vector.text("plaintext").toByteArray()
        val ciphertext = bytes(vector.text("ciphertext"))
        val nonce = bytes(vector.text("nonce"))
        assertArrayEquals(ciphertext, sealChunk(file, blobId, 0, plaintext) { nonce })
        assertArrayEquals(plaintext, openChunk(file, blobId, 0, ciphertext))
        assertNull(openChunk(file, spaceKey.spaceId, 0, ciphertext))
        for (bound in vector.objects("additionalData")) {
            val written = chunkBytes(blobId, bound.count("index").toInt(), bound.flag("isLast"))
            assertEquals(bound.text("bytes"), written.toBase64Url())
        }
    }

    @Test
    fun rosters() {
        for (vector in rosters) {
            val signedBytes = rosterBytes(bytes(vector.child("signed").text("body")))
            assertEquals(vector.text("signedBytes"), signedBytes.toBase64Url())
            assertEquals(vector.text("hash"), sha256(signedBytes).toBase64Url())
        }
        val (first, second) = rosters.map { readSignedRoster(it.child("signed")) }
        val trusted = checkNotNull(trustedRoster(first))
        val next = checkNotNull(verifyRosterChange(trusted, second))
        assertEquals(readRoster(rosters[1].child("roster")), next.roster)
        // Again, from the wrong start, and with the signature of another roster.
        assertNull(verifyRosterChange(next, second))
        assertNull(verifyRosterChange(trusted, second.copy(signature = first.signature)))
    }

    @Test
    fun inbox() {
        val inbox = checkNotNull(readRoster(rosters[1].child("roster")).inbox)
        for (vector in vectors.child("inbox").objects("items")) {
            val item = readInboxItem(vector.child("item"))
            assertEquals(vector.text("info"), inboxItemBytes(spaceKey.spaceId, item).toBase64Url())
            val expected = bytes(vector.child("content").text("bytes"))
            val opened = checkNotNull(openInboxItem(spaceKey, inbox, item))
            val chunk = vector.optionalTextOrNull("chunk")
            if (chunk == null) {
                assertEquals(Content.Text(expected.toString(Charsets.UTF_8)), opened)
            } else {
                val file = checkNotNull(opened.file)
                val blobId = checkNotNull(item.blobId)
                assertArrayEquals(expected, openChunk(file, blobId, 0, bytes(chunk)))
            }
        }
    }

    private fun JsonObject.optionalTextOrNull(name: String) =
        if (get(name) is JsonNull) null else optionalText(name)

    @Test
    fun authentication() {
        val auth = vectors.child("auth")
        val signed = authBytes(
            auth.text("audience"),
            auth.text("spaceId"),
            auth.text("deviceId"),
            auth.text("challenge"),
        )
        assertEquals(auth.text("signedBytes"), signed.toBase64Url())
        val signKey = vectors.child("parties").child("host").child("device").text("signKey")
        assertTrue(verifySignature(signKey, auth.text("signature"), signed))
        assertFalse(verifySignature(signKey, auth.text("signature"), signed + 0))
    }

    @Test
    fun `signatures have the form of the protocol`() {
        val host = keysOf("host").sign
        // Many, because the numbers of a signature are sometimes shorter than 32 bytes.
        repeat(600) { round ->
            val data = "message $round".toByteArray()
            val signature = sign(host, data)
            assertEquals(64, signature.fromBase64Url()?.size)
            assertTrue(verifySignature(host.raw.toBase64Url(), signature, data))
        }
    }

    @Test
    fun `keys that are not on the curve are refused`() {
        val raw = keysOf("host").agree.raw
        assertNotNull(publicKeyOf(raw))
        assertNull(publicKeyOf(raw.copyOf(64)))
        assertNull(publicKeyOf(raw.copyOf().also { it[64] = (it[64] + 1).toByte() }))
    }

    @Test
    fun `base64url has one spelling`() {
        assertNull("AB".fromBase64Url())
        assertNull("AA==".fromBase64Url())
        assertNull("A".fromBase64Url())
        assertArrayEquals(byteArrayOf(0), "AA".fromBase64Url())
    }
}

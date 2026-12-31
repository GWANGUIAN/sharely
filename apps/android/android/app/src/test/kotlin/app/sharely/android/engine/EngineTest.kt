package app.sharely.android.engine

import app.sharely.android.crypto.createFile
import app.sharely.android.crypto.openChunk
import app.sharely.android.crypto.openItem
import app.sharely.android.crypto.sealChunk
import app.sharely.android.crypto.sealItem
import app.sharely.android.crypto.sha256
import app.sharely.android.crypto.sign
import app.sharely.android.crypto.trustedRoster
import app.sharely.android.protocol.CHUNK_BYTES
import app.sharely.android.protocol.Content
import app.sharely.android.protocol.FileReference
import app.sharely.android.protocol.ItemHeader
import app.sharely.android.protocol.SignedRoster
import app.sharely.android.protocol.Targets
import app.sharely.android.protocol.createId
import app.sharely.android.protocol.fromBase64Url
import app.sharely.android.protocol.isId
import app.sharely.android.protocol.parseObject
import app.sharely.android.protocol.readEncryptedItem
import app.sharely.android.protocol.rosterBytes
import app.sharely.android.protocol.toBase64Url
import app.sharely.android.protocol.toText
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.async
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.launch
import kotlinx.coroutines.yield
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class EngineTest {
    private val start = 1_800_000_000_000
    private val entries = TestSpace.entries()
    private val files = FakeFiles()
    private val relay = FakeRelay()
    private val arrived = mutableListOf<ItemRecord>()
    private val sent = mutableListOf<String>()
    private var seq = 0L

    private fun open() = checkNotNull(SpaceStore.open(entries, TestSpace.keys))

    private fun TestScope.engine(store: SpaceStore = open()) = Engine(
        EngineParts(
            store,
            TestSpace.keys,
            relay,
            files,
            object : EngineListener {
                override fun onArrived(item: ItemRecord, store: SpaceStore) {
                    arrived += item
                }

                override fun onStored(itemId: String) {
                    sent += itemId
                }
            },
            now = { start + testScheduler.currentTime },
            random = { 0.0 },
            io = StandardTestDispatcher(testScheduler),
        ),
    )

    /** An item of the computer that waits at the relay. */
    private fun arrives(content: Content, blobId: String? = null, expiresAt: Long = start + 1_000_000): String {
        val itemId = createId(start + seq)
        val header =
            ItemHeader(itemId, TestSpace.hostId, Targets.All, 1, start, expiresAt, blobId)
        relay.events += relay.arrived(++seq, sealItem(TestSpace.key, header, content)!!.toJson())
        return itemId
    }

    private fun blobOf(bytes: ByteArray, file: FileReference): String {
        val blobId = createId(start)
        val blob = FakeRelay.Blob(bytes.size.toLong())
        for (index in 0 until file.chunks) {
            val from = index * CHUNK_BYTES
            val part = bytes.copyOfRange(from, minOf(from + CHUNK_BYTES, bytes.size))
            blob.chunks[index] = sealChunk(file, blobId, index, part)!!
        }
        relay.blobs[blobId] = blob
        return blobId
    }

    private fun opened(item: JsonObject) = openItem(TestSpace.key, readEncryptedItem(item))
    private fun large(size: Int) = ByteArray(size) { (it / 7).toByte() }

    @Test
    fun `receives what waits, confirms it and tells only about the newest`() = runTest {
        val ids = (1..5).map { arrives(Content.Text("text $it")) }
        assertEquals(Outcome.DONE, engine().run())
        assertEquals(ids, relay.acks)
        assertEquals(listOf(ids.last()), arrived.map { it.itemId })
        assertEquals(ids, open().items.values.sortedBy { it.position }.map { it.itemId })
        assertEquals("5", String(entries.get("cursor")!!))

        // The next time there is nothing new. The old confirmations are repeated once, then dropped.
        engine().run()
        assertEquals(1, arrived.size)
        assertEquals(emptySet<String>(), open().acks)
    }

    @Test
    fun `leaves out what it cannot open or what is too old`() = runTest {
        arrives(Content.Text("old"), expiresAt = start - 1)
        val changed = arrives(Content.Text("changed"))
        val good = arrives(Content.Text("good"))
        val event = relay.events[1]
        val item = (event["item"] as JsonObject) + ("createdAt" to JsonPrimitive(start + 5))
        relay.events[1] = JsonObject(event + ("item" to JsonObject(item)))
        engine().run()
        assertEquals(listOf(good), open().items.keys.toList())
        assertEquals(listOf(good), relay.acks)
        assertTrue(entries.get("seen/$changed") != null)
    }

    @Test
    fun `sends texts and links in their order`() = runTest {
        val engine = engine()
        engine.sendText("first", Targets.All)
        engine.sendText(" https://example.com/a?b=1 ", Targets.Only(listOf(TestSpace.hostId)))
        engine.sendText("see https://example.com", Targets.All)
        assertTrue(engine.hasWork)
        assertEquals(Outcome.DONE, engine.run())
        assertFalse(engine.hasWork)
        assertEquals(
            listOf(
                Content.Text("first"),
                Content.Link("https://example.com/a?b=1"),
                Content.Text("see https://example.com"),
            ),
            relay.stored.map(::opened),
        )
        assertEquals(3, sent.size)
        assertTrue(open().items.values.all { it.state == ItemState.Sent(emptyList()) })
    }

    @Test
    fun `sends what comes while it runs`() = runTest {
        val engine = engine()
        val file = files.add("a.bin", "", ByteArray(10))
        relay.onRequest = { request ->
            if (request.method == "PUT") engine.sendText("late", Targets.All)
            null
        }
        engine.sendFile(file, Targets.All)
        assertEquals(Outcome.DONE, engine.run())
        assertEquals(2, relay.stored.size)
        assertEquals(1, relay.connections)
    }

    @Test
    fun `sends a long text as a file`() = runTest {
        val text = "가나다😀".repeat(20_000)
        val engine = engine()
        engine.sendText(text, Targets.All)
        engine.run()
        val content = opened(relay.stored.single()) as Content.LongText
        val (blobId, blob) = relay.blobs.entries.single()
        assertEquals(text, openChunk(content.file, blobId, 0, blob.chunks[0]!!)?.toText())
        assertTrue(text.startsWith(content.preview))
        assertFalse(content.preview.last().isHighSurrogate())
    }

    @Test
    fun `sends a file and goes on where it stopped`() = runTest {
        val bytes = large(2 * CHUNK_BYTES + 5)
        val engine = engine()
        engine.sendFile(files.add("사진.png", "image/png", bytes), Targets.All, preview = "AAAA")
        relay.onRequest = { if (it.path.endsWith("/1")) "HANG" else null }
        val first = launch { engine.run() }
        while (relay.blobs.values.firstOrNull()?.chunks?.size != 2) yield()
        first.cancelAndJoin()
        relay.onRequest = { null }
        relay.requests.clear()

        assertEquals(Outcome.DONE, engine().run())
        assertEquals(listOf("POST", "PUT 1"), relay.requests)
        val content = opened(relay.stored.single()) as Content.Named
        assertEquals("AAAA", content.preview)
        assertEquals("사진.png", content.name)
        val (blobId, blob) = relay.blobs.entries.single()
        val received = blob.chunks.map { (index, sealed) -> openChunk(content.file, blobId, index, sealed)!! }
        assertArrayEquals(bytes, received.reduce(ByteArray::plus))
    }

    @Test
    fun `does not send a file that has changed`() = runTest {
        val engine = engine()
        engine.sendFile(files.add("a", "", ByteArray(3)), Targets.All)
        files.all.values.single().modifiedAt = 2
        engine.run()
        assertEquals(ItemState.Failed(Failure.FILE_CHANGED), open().items.values.single().state)
        assertTrue(relay.stored.isEmpty())
    }

    @Test
    fun `asks for another token when the relay refuses the first`() = runTest {
        val engine = engine()
        engine.sendFile(files.add("a", "", ByteArray(3)), Targets.All)
        relay.onRequest = { if (it.token == "token 1") "UNAUTHORIZED" else null }
        assertEquals(Outcome.DONE, engine.run())
        assertEquals(1, relay.stored.size)
    }

    @Test
    fun `uploads again when the relay lost the parts`() = runTest {
        val engine = engine()
        engine.sendFile(files.add("a", "", ByteArray(3)), Targets.All)
        relay.refusals += "BLOB_NOT_FOUND"
        assertEquals(Outcome.DONE, engine.run())
        assertEquals(1, relay.stored.size)
        assertEquals(2, relay.requests.count { it == "POST" })
    }

    @Test
    fun `receives a file, also after it was cut off`() = runTest {
        val bytes = large(2 * CHUNK_BYTES + 5)
        val file = createFile(bytes.size.toLong())
        val blobId = blobOf(bytes, file)
        val itemId = arrives(Content.Named(false, "a.bin", "", file), blobId)
        relay.onRequest = { if (it.path.endsWith("/2")) "HANG" else null }
        val first = async { engine().run() }
        while ((open().items[itemId]?.state as? ItemState.Downloading)?.done?.size != 2) {
            yield()
        }
        first.cancelAndJoin()
        assertTrue(relay.acks.isEmpty())
        relay.onRequest = { null }
        relay.requests.clear()

        assertEquals(Outcome.DONE, engine().run())
        assertEquals(listOf("GET 2"), relay.requests)
        val saved = files.all.values.single()
        assertTrue(saved.isFinished)
        assertArrayEquals(bytes, saved.bytes)
        assertEquals(listOf(itemId), relay.acks)
    }

    @Test
    fun `tells about a long text once all of it is here`() = runTest {
        val bytes = "long ".repeat(50_000).toByteArray()
        val file = createFile(bytes.size.toLong())
        val itemId = arrives(Content.LongText(file, "long"), blobOf(bytes, file))
        engine().run()
        assertEquals(ItemState.Received, arrived.single().state)
        assertArrayEquals(bytes, open().readText(itemId, 0))
        assertEquals(listOf(itemId), relay.acks)
    }

    @Test
    fun `offers a large file and reports a damaged one`() = runTest {
        val big = arrives(Content.Named(false, "big", "", createFile(30_000_000)), createId(start))
        val file = createFile(3)
        val blobId = blobOf(ByteArray(3), file)
        relay.blobs[blobId]!!.chunks[0]!![20] = 1
        val broken = arrives(Content.Named(false, "broken", "", file), blobId)
        engine().run()
        assertEquals(ItemState.Offered, open().items[big]?.state)
        assertEquals(ItemState.Failed(Failure.DAMAGED), open().items[broken]?.state)
        assertTrue(files.all.isEmpty())
    }

    @Test
    fun `deletes what another device deleted`() = runTest {
        val itemId = arrives(Content.Text("a"))
        engine().run()
        relay.events += parseObject("""{"type":"deleted","seq":${++seq},"itemId":"$itemId"}""")
        engine().run()
        assertTrue(open().items.isEmpty())
        // It must not come back.
        relay.events += JsonObject(relay.events[0] + ("seq" to JsonPrimitive(++seq)))
        engine().run()
        assertTrue(open().items.isEmpty())
        assertEquals(1, arrived.size)
    }

    private fun changedRoster(change: (String) -> String): SignedRoster {
        val body = TestSpace.roster.body.fromBase64Url()!!
        val previous = sha256(rosterBytes(body)).toBase64Url()
        val next = change(body.toText()!!)
            .replace("\"revision\":2", "\"revision\":3")
            .replace(Regex("\"previous\":\"[^\"]*\""), "\"previous\":\"$previous\"")
            .toByteArray()
        return SignedRoster(next.toBase64Url(), sign(TestSpace.hostKeys.sign, rosterBytes(next)))
    }

    @Test
    fun `takes a new list of devices only when it is signed`() = runTest {
        val signed = changedRoster { it.replace("\"phone\"", "\"my phone\"") }
        relay.rosters += signed
        assertEquals(Outcome.DONE, engine().run())
        assertEquals("my phone", open().roster.roster.devices[1].name)
        assertEquals(signed, trustedRoster(open().roster.signed)?.signed)
        assertTrue(open().epoch != null)
        assertEquals(1, entries.json("epoch/1")["inboxes"].toString().split("publicKey").size - 1)
    }

    @Test
    fun `stops at a list of devices that nobody signed`() = runTest {
        val signed = changedRoster { it.replace("\"phone\"", "\"my phone\"") }
        relay.rosters += signed.copy(signature = TestSpace.roster.signature)
        assertEquals(Outcome.STOPPED, engine().run())
        assertEquals(2, open().roster.roster.revision)
    }

    @Test
    fun `gives up for now without a network`() = runTest {
        relay.isReachable = false
        val engine = engine()
        engine.sendText("a", Targets.All)
        assertEquals(Outcome.LATER, engine.run())
        assertEquals(4, relay.connections)
        assertTrue(engine.hasWork)
    }

    @Test
    fun `leaves the connection to the app when that took it over`() = runTest {
        relay.closeAfterSignIn = 4001
        assertEquals(Outcome.STOPPED, engine().run())
        assertEquals(1, relay.connections)
    }

    @Test
    fun `does not try again when the space is gone`() = runTest {
        relay.isSpaceGone = true
        assertEquals(Outcome.STOPPED, engine().run())
        assertEquals(1, relay.connections)
    }

    @Test
    fun `reports nothing that could not be saved`() = runTest {
        arrives(Content.Text("a"))
        val engine = engine()
        entries.failure = StorageFailed(isFull = true)
        assertEquals(Outcome.LATER, engine.run())
        assertTrue(arrived.isEmpty())
        assertTrue(relay.acks.isEmpty())
    }

    @Test
    fun `cancels a transfer`() = runTest {
        val file = createFile(3)
        val itemId = arrives(Content.Named(false, "a", "", file), blobOf(ByteArray(3), file))
        relay.onRequest = { "HANG" }
        val engine = engine()
        val run = async { engine.run() }
        while (files.all.isEmpty() || relay.requests.isEmpty()) yield()
        engine.cancel(itemId)
        assertEquals(Outcome.DONE, run.await())
        assertEquals(ItemState.Offered, open().items[itemId]?.state)
        assertTrue(files.all.isEmpty())
    }

    @Test
    fun `has nothing to open before the relay has confirmed the space`() {
        entries.write(listOf(Write.Put("pending", "{}".toByteArray())))
        assertNull(SpaceStore.open(entries, TestSpace.keys))
        assertNull(SpaceStore.open(FakeEntries(), TestSpace.keys))
    }

    @Test
    fun `writes items exactly like the app`() {
        val itemId = createId(start)
        assertTrue(isId(itemId))
        assertEquals(start.toString(16).padStart(12, '0'), itemId.replace("-", "").take(12))
        // From `write(item)` in packages/client/src/records.ts.
        val written = """{"itemId":"$itemId","position":3,"direction":"received","senderId":null,""" +
            """"targets":"all","createdAt":1,"expiresAt":2,"savedAt":3,"isPinned":false,""" +
            """"blobId":"$itemId","local":{"ref":"a","modifiedAt":null},"state":{"step":""" +
            """"downloading","phase":"paused","transferred":0,"done":[1]},"content":{"kind":"file",""" +
            """"name":"a","mime":"","file":{"key":"${"A".repeat(43)}","size":9000000,"chunks":2},""" +
            """"source":{"app":"b"}}}"""
        assertEquals(written, ItemRecord.read(written.toByteArray()).toJson().toString())
    }
}

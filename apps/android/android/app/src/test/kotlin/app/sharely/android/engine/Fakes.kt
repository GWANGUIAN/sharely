package app.sharely.android.engine

import app.sharely.android.crypto.DeviceKeys
import app.sharely.android.crypto.SpaceKey
import app.sharely.android.protocol.SignedRoster
import app.sharely.android.protocol.binary
import app.sharely.android.protocol.child
import app.sharely.android.protocol.count
import app.sharely.android.protocol.fromBase64Url
import app.sharely.android.protocol.id
import app.sharely.android.protocol.list
import app.sharely.android.protocol.objects
import app.sharely.android.protocol.parseObject
import app.sharely.android.protocol.readKeyEnvelope
import app.sharely.android.protocol.readSignedRoster
import app.sharely.android.protocol.text
import app.sharely.android.protocol.toText
import java.io.File
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.channels.Channel
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonObjectBuilder
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** The space of the test vectors, seen from its phone. */
object TestSpace {
    private val vectors = parseObject(File(System.getProperty("vectors")!!).readText())
    private val parties = vectors.child("parties")
    val keys = DeviceKeys.read(parties.child("guest").child("keys").toString())
    val hostKeys = DeviceKeys.read(parties.child("host").child("keys").toString())
    val phoneId = parties.child("guest").child("device").text("deviceId")
    val hostId = parties.child("host").child("device").text("deviceId")
    val roster: SignedRoster = readSignedRoster(vectors.objects("rosters")[1].child("signed"))
    val key = vectors.child("spaceKey").let {
        SpaceKey(it.text("spaceId"), it.count("epoch"), it.text("secret").fromBase64Url()!!)
    }
    private val envelope = readKeyEnvelope(vectors.child("keyEnvelope").child("envelope"))

    /** What the app leaves in the database after connecting. */
    fun entries() = FakeEntries().apply {
        val space = buildJsonObject {
            put("deviceId", phoneId)
            put("roster", roster.toJson())
        }
        val epoch = buildJsonObject {
            put("envelope", envelope.toJson())
            put("keyCheck", vectors.child("spaceKey").text("keyCheck"))
            put("inboxes", JsonArray(emptyList()))
            put("replacedAt", JsonNull)
        }
        write(
            listOf(
                Write.Put("space", space.toString().toByteArray()),
                Write.Put("epoch/1", epoch.toString().toByteArray()),
            ),
        )
    }
}

class FakeEntries : Entries {
    private val values = sortedMapOf<String, ByteArray>()
    var failure: StorageFailed? = null

    override fun get(key: String) = values[key]
    override fun list(prefix: String) =
        values.filterKeys { it.startsWith(prefix) }.map { (key, value) -> key to value }

    override fun write(writes: List<Write>) {
        failure?.let { throw it }
        for (write in writes) {
            when (write) {
                is Write.Put -> values[write.key] = write.value
                is Write.Delete -> values -= write.key
            }
        }
    }

    fun json(key: String): JsonObject = parseObject(values[key]?.toText())
}

class FakeFiles : LocalFiles {
    class Stored(val name: String, val mime: String, var bytes: ByteArray, var isFinished: Boolean) {
        var modifiedAt: Long? = 1
    }

    val all = linkedMapOf<String, Stored>()

    fun add(name: String, mime: String, bytes: ByteArray): FileInfo {
        all["ref/$name"] = Stored(name, mime, bytes, isFinished = true)
        return open("ref/$name")
    }

    private fun find(ref: String, isFinished: Boolean) =
        all[ref]?.takeIf { it.isFinished == isFinished } ?: throw FileFailed(FileFailed.Reason.MISSING)

    override fun open(ref: String) = find(ref, true).let {
        FileInfo(ref, it.name, it.mime, it.bytes.size.toLong(), it.modifiedAt)
    }

    override fun read(ref: String, offset: Long, length: Int) =
        find(ref, true).bytes.copyOfRange(offset.toInt(), offset.toInt() + length)

    override fun create(name: String, mime: String, size: Long): String {
        val ref = "new/${all.size}/$name"
        all[ref] = Stored(name, mime, ByteArray(size.toInt()), isFinished = false)
        return ref
    }

    override fun canResume(ref: String) = all[ref]?.isFinished == false
    override fun write(ref: String, offset: Long, bytes: ByteArray) {
        bytes.copyInto(find(ref, false).bytes, offset.toInt())
    }

    override fun finish(ref: String) {
        find(ref, false).isFinished = true
    }

    override fun discard(ref: String) {
        if (canResume(ref)) all -= ref
    }
}

/** Speaks as much of the protocol as the engine uses, and notes what it is told. */
class FakeRelay : Relay {
    override val audience = "relay.test"

    class Blob(val size: Long) {
        val chunks = sortedMapOf<Int, ByteArray>()
    }

    /** Waiting for the phone: the seq and the event. */
    val events = mutableListOf<JsonObject>()
    val rosters = mutableListOf<SignedRoster>()
    val stored = mutableListOf<JsonObject>()
    val deleted = mutableListOf<String>()
    val acks = mutableListOf<String>()
    val blobs = linkedMapOf<String, Blob>()
    val requests = mutableListOf<String>()
    var connections = 0
    var isReachable = true

    /** Answers instead of `item.stored`, once each. */
    val refusals = ArrayDeque<String>()

    /** Runs before a request is answered. Returns the code of an error, if it should fail. */
    var onRequest: suspend (RelayRequest) -> String? = { null }
    var closeAfterSignIn: Int? = null
    var isSpaceGone = false
    private var tokens = 0
    var current: Socket? = null

    inner class Socket : RelaySocket {
        override val messages = Channel<String>(Channel.UNLIMITED)
        override var closeCode: Int? = null

        fun tell(type: String, fields: JsonObjectBuilder.() -> Unit = {}) {
            messages.trySend(clientMessage(type, fields))
        }

        fun hangUp(code: Int?) {
            closeCode = code
            messages.close()
        }

        override fun close() {
            messages.close()
        }

        override fun send(text: String) {
            if (text == "ping") {
                messages.trySend("pong")
                return
            }
            val message = parseObject(text)
            when (message.text("type")) {
                "auth" -> {
                    message.binary("signature", 64)
                    tell("auth.ok") {
                        put("seq", 0)
                        put("revision", 0)
                        put("token", "token ${++tokens}")
                        put("tokenExpiresAt", Long.MAX_VALUE shr 11)
                        put("left", JsonArray(emptyList()))
                    }
                    closeAfterSignIn?.let(::hangUp)
                }
                "token.request" -> tell("token.new") {
                    put("token", "token ${++tokens}")
                    put("tokenExpiresAt", Long.MAX_VALUE shr 11)
                }
                "sync.request" -> {
                    val after = message.count("afterSeq")
                    val waiting = events.filter { it.count("seq") > after }
                    // Two at a time, so that a sync takes several answers.
                    val batch = waiting.take(2)
                    tell("sync.batch") {
                        put("rosters", JsonArray(rosters.map { it.toJson() }))
                        put("envelopes", JsonArray(emptyList()))
                        put("events", JsonArray(batch))
                        put("hasMore", waiting.size > batch.size)
                    }
                }
                "item.ack" -> acks += message.list("itemIds").map { (it as JsonPrimitive).content }
                "item.put" -> {
                    val item = message.child("item")
                    val refusal = refusals.removeFirstOrNull()
                    if (refusal != null) {
                        return tell("error") {
                            put("code", refusal)
                            put("retryable", false)
                            put("ref", item.id("itemId"))
                        }
                    }
                    stored += item
                    tell("item.stored") {
                        put("seq", 1000 + stored.size)
                        put("itemId", item.id("itemId"))
                    }
                }
                "item.delete" -> {
                    deleted += message.id("itemId")
                    tell("item.deleted") {
                        put("seq", 1000 + deleted.size)
                        put("itemId", message.id("itemId"))
                    }
                }
            }
        }
    }

    fun arrived(seq: Long, item: JsonElement) = buildJsonObject {
        put("type", "item")
        put("seq", seq)
        put("item", item)
    }

    override suspend fun connect(spaceId: String): RelaySocket? {
        connections += 1
        if (!isReachable) return null
        return Socket().also {
            current = it
            if (isSpaceGone) {
                it.tell("error") {
                    put("code", "SPACE_NOT_FOUND")
                    put("retryable", false)
                }
                it.hangUp(4003)
                return@also
            }
            it.tell("auth.challenge") {
                put("challenge", "A".repeat(43))
                put("minimumVersion", 1)
            }
        }
    }

    override suspend fun request(request: RelayRequest): RelayAnswer? {
        val path = request.path.substringAfter("/blobs").trim('/')
        requests += "${request.method} ${path.substringAfter('/', "")}".trim()
        when (val code = onRequest(request)) {
            null -> Unit
            "HANG" -> awaitCancellation()
            else -> return error(code)
        }
        if (request.method == "POST") {
            val body = parseObject(request.body?.toText())
            val blob = blobs.getOrPut(body.id("blobId")) { Blob(body.count("size")) }
            val answer = buildJsonObject {
                put("size", blob.size)
                put("chunks", 1)
                put("received", JsonArray(blob.chunks.keys.map(::JsonPrimitive)))
            }
            return RelayAnswer(200, answer.toString().toByteArray())
        }
        val (blobId, index) = "$path/".split('/')
        val blob = blobs[blobId] ?: return error("BLOB_NOT_FOUND")
        return when (request.method) {
            "PUT" -> {
                blob.chunks[index.toInt()] = request.body!!
                RelayAnswer(204, ByteArray(0))
            }
            "GET" -> RelayAnswer(200, blob.chunks[index.toInt()] ?: return error("BLOB_NOT_FOUND"))
            else -> {
                blobs -= blobId
                RelayAnswer(204, ByteArray(0))
            }
        }
    }

    private fun error(code: String) =
        RelayAnswer(400, buildJsonObject { put("code", code) }.toString().toByteArray())
}

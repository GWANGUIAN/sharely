package app.sharely.android.engine

import app.sharely.android.crypto.SpaceKey
import app.sharely.android.protocol.Content
import app.sharely.android.protocol.Inbox
import app.sharely.android.protocol.InvalidData
import app.sharely.android.protocol.KeyEnvelope
import app.sharely.android.protocol.Targets
import app.sharely.android.protocol.child
import app.sharely.android.protocol.childOrNull
import app.sharely.android.protocol.count
import app.sharely.android.protocol.flag
import app.sharely.android.protocol.idOrNull
import app.sharely.android.protocol.id
import app.sharely.android.protocol.objects
import app.sharely.android.protocol.optionalText
import app.sharely.android.protocol.parseObject
import app.sharely.android.protocol.readKeyEnvelope
import app.sharely.android.protocol.readTargets
import app.sharely.android.protocol.text
import app.sharely.android.protocol.toText
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

// What the client of the app keeps in its database. Exactly the format of
// packages/client/src/records.ts, because both work on the same entries.

enum class Phase(val word: String) { WAITING("waiting"), RUNNING("running"), PAUSED("paused") }

enum class Failure(val word: String) {
    EXPIRED("expired"),
    FILE_CHANGED("file-changed"),
    FILE_MISSING("file-missing"),
    FILE_DENIED("file-denied"),
    DISK_FULL("disk-full"),
    TOO_LARGE("too-large"),
    RELAY_FULL("relay-full"),
    DAMAGED("damaged"),
    REFUSED("refused"),
}

sealed interface ItemState {
    data class Uploading(val phase: Phase, val transferred: Long) : ItemState
    data object Queued : ItemState
    data class Sent(val deliveredTo: List<String>) : ItemState

    /** A large file that waits for the person. */
    data object Offered : ItemState

    /** `done` are the chunks that are in the unfinished file. */
    data class Downloading(val phase: Phase, val transferred: Long, val done: List<Int>) : ItemState
    data object Received : ItemState
    data class Failed(val reason: Failure) : ItemState

    fun toJson(): JsonObject = buildJsonObject {
        when (val state = this@ItemState) {
            is Uploading -> {
                put("step", "uploading")
                put("phase", state.phase.word)
                put("transferred", state.transferred)
            }
            Queued -> put("step", "queued")
            is Sent -> {
                put("step", "sent")
                put("deliveredTo", JsonArray(state.deliveredTo.map(::JsonPrimitive)))
            }
            Offered -> put("step", "offered")
            is Downloading -> {
                put("step", "downloading")
                put("phase", state.phase.word)
                put("transferred", state.transferred)
                put("done", JsonArray(state.done.map(::JsonPrimitive)))
            }
            Received -> put("step", "received")
            is Failed -> {
                put("step", "failed")
                put("reason", state.reason.word)
            }
        }
    }

    companion object {
        fun read(value: JsonObject): ItemState = when (value.text("step")) {
            "uploading" -> Uploading(value.phase(), value.count("transferred"))
            "queued" -> Queued
            "sent" -> Sent(value.elements("deliveredTo") { it.content })
            "offered" -> Offered
            "downloading" -> Downloading(
                value.phase(),
                value.count("transferred"),
                value.elements("done") { it.content.toIntOrNull() ?: throw InvalidData("done") },
            )
            "received" -> Received
            "failed" -> {
                val word = value.text("reason")
                Failed(Failure.entries.find { it.word == word } ?: throw InvalidData("reason"))
            }
            else -> throw InvalidData("step")
        }
    }
}

/** Nothing runs right after a start, whatever was going on when the app ended. */
private fun JsonObject.phase(): Phase {
    val word = text("phase")
    val phase = Phase.entries.find { it.word == word } ?: throw InvalidData("phase")
    return if (phase == Phase.RUNNING) Phase.WAITING else phase
}

private fun <Value> JsonObject.elements(name: String, read: (JsonPrimitive) -> Value): List<Value> {
    val list = get(name) as? JsonArray ?: throw InvalidData(name)
    return list.map { read(it as? JsonPrimitive ?: throw InvalidData(name)) }
}

/** The file on this device. `ref` is null when it cannot be opened again after a restart. */
data class LocalFile(val ref: String?, val modifiedAt: Long?)

data class ItemRecord(
    val itemId: String,
    /** Order on this device. */
    val position: Long,
    val isReceived: Boolean,
    /** Null for the iPhone shortcut. */
    val senderId: String?,
    val targets: Targets,
    val createdAt: Long,
    val expiresAt: Long,
    val savedAt: Long,
    val isPinned: Boolean,
    val blobId: String?,
    val local: LocalFile?,
    val state: ItemState,
    val content: Content,
) {
    fun toJson(): JsonObject = buildJsonObject {
        put("itemId", itemId)
        put("position", position)
        put("direction", if (isReceived) "received" else "sent")
        put("senderId", senderId)
        put("targets", targets.toJson())
        put("createdAt", createdAt)
        put("expiresAt", expiresAt)
        put("savedAt", savedAt)
        put("isPinned", isPinned)
        put("blobId", blobId)
        val file = local?.let {
            buildJsonObject {
                put("ref", it.ref)
                put("modifiedAt", it.modifiedAt)
            }
        }
        put("local", file ?: JsonNull)
        put("state", state.toJson())
        put("content", content.toJson())
    }

    companion object {
        fun read(bytes: ByteArray): ItemRecord {
            val value = parseObject(bytes.toText())
            return ItemRecord(
                itemId = value.id("itemId"),
                position = value.count("position"),
                isReceived = when (value.text("direction")) {
                    "received" -> true
                    "sent" -> false
                    else -> throw InvalidData("direction")
                },
                senderId = value.idOrNull("senderId"),
                targets = readTargets(value),
                createdAt = value.count("createdAt"),
                expiresAt = value.count("expiresAt"),
                savedAt = value.count("savedAt"),
                isPinned = value.flag("isPinned"),
                blobId = value.idOrNull("blobId"),
                local = value.childOrNull("local")?.let {
                    LocalFile(it.textOrNull("ref"), it.countOrNull("modifiedAt"))
                },
                state = ItemState.read(value.child("state")),
                content = Content.read(value.child("content")),
            )
        }
    }
}

private fun JsonObject.isNull(name: String) = get(name).let { it == null || it is JsonNull }
private fun JsonObject.textOrNull(name: String) = if (isNull(name)) null else text(name)
private fun JsonObject.countOrNull(name: String) = if (isNull(name)) null else count(name)

/** One space key and everything that it opens. In the database the key is only ever sealed. */
class Epoch(
    val key: SpaceKey,
    val envelope: KeyEnvelope,
    val keyCheck: String,
    /** Keys of the iPhone shortcut from the time of this space key. */
    val inboxes: List<Inbox>,
    val replacedAt: Long?,
) {
    fun toJson() = buildJsonObject {
        put("envelope", envelope.toJson())
        put("keyCheck", keyCheck)
        val all: List<JsonElement> = inboxes.map {
            buildJsonObject {
                put("publicKey", it.publicKey)
                put("wrappedPrivateKey", it.wrappedPrivateKey)
            }
        }
        put("inboxes", JsonArray(all))
        put("replacedAt", replacedAt)
    }

    fun replaced(at: Long) = Epoch(key, envelope, keyCheck, inboxes, at)

    /** The shortcut can be turned on and off without a new space key. */
    fun with(inbox: Inbox?): Epoch {
        if (inbox == null || inboxes.any { it.publicKey == inbox.publicKey }) return this
        return Epoch(key, envelope, keyCheck, inboxes + inbox, replacedAt)
    }
}

/** An `Epoch` whose key is still sealed. */
class SealedEpoch(
    val envelope: KeyEnvelope,
    val keyCheck: String,
    val inboxes: List<Inbox>,
    val replacedAt: Long?,
) {
    companion object {
        fun read(bytes: ByteArray): SealedEpoch {
            val value = parseObject(bytes.toText())
            return SealedEpoch(
                readKeyEnvelope(value.child("envelope")),
                value.text("keyCheck"),
                value.objects("inboxes").map {
                    Inbox(it.text("publicKey"), it.text("wrappedPrivateKey"))
                },
                value.countOrNull("replacedAt"),
            )
        }
    }
}

data class OutboxEntry(val isDelete: Boolean, val itemId: String) {
    fun toJson() = buildJsonObject {
        put("type", if (isDelete) "delete" else "put")
        put("itemId", itemId)
    }

    companion object {
        fun read(bytes: ByteArray): OutboxEntry {
            val value = parseObject(bytes.toText())
            return when (value.optionalText("type")) {
                "put" -> OutboxEntry(false, value.text("itemId"))
                "delete" -> OutboxEntry(true, value.text("itemId"))
                else -> throw InvalidData("type")
            }
        }
    }
}

/** Larger files wait until the person asks for them. */
const val DEFAULT_AUTO_DOWNLOAD_BYTES = 20L * 1024 * 1024

/** Names of the entries in the database. */
object Keys {
    const val SPACE = "space"
    const val PENDING = "pending"
    const val CURSOR = "cursor"
    const val SETTINGS = "settings"
    const val ITEM = "item/"
    const val ACK = "ack/"
    const val SEEN = "seen/"
    const val EPOCH = "epoch/"
    const val OUTBOX = "outbox/"
    fun outbox(number: Long) = OUTBOX + number.toString().padStart(16, '0')
    fun text(itemId: String, index: Int) = "text/$itemId/${index.toString().padStart(4, '0')}"
}

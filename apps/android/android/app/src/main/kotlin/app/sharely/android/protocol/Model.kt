package app.sharely.android.protocol

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

// The schemas of packages/protocol/src/schema.ts, for what the native part handles.

/** Signer of a roster made with the recovery code. */
const val RECOVERY_SIGNER = "recovery"
private val DEVICE_KINDS = setOf("windows", "macos", "android", "iphone")
private const val DEVICE_NAME_LENGTH = 64
private const val PUBLIC_KEY_BYTES = 65
private const val HASH_BYTES = 32
private val SEALED_BYTES = 81..64 * 1024

data class Device(
    val deviceId: String,
    val name: String,
    val kind: String,
    val signKey: String,
    val agreeKey: String,
)

data class RecoveryKeys(val signKey: String, val agreeKey: String)

data class Inbox(val publicKey: String, val wrappedPrivateKey: String)

data class Roster(
    val spaceId: String,
    val revision: Long,
    val previous: String?,
    val epoch: Long,
    val keyCheck: String,
    val devices: List<Device>,
    val recovery: RecoveryKeys?,
    val inbox: Inbox?,
    val signerId: String,
)

/** `body` is the JSON of a roster, exactly as it was signed. */
data class SignedRoster(val body: String, val signature: String) {
    fun toJson() = buildJsonObject {
        put("body", body)
        put("signature", signature)
    }
}

data class KeyEnvelope(val epoch: Long, val recipientId: String, val sealed: String) {
    fun toJson() = buildJsonObject {
        put("epoch", epoch)
        put("recipientId", recipientId)
        put("sealed", sealed)
    }
}

sealed interface Targets {
    data object All : Targets
    data class Only(val deviceIds: List<String>) : Targets

    fun toJson(): JsonElement = when (this) {
        All -> JsonPrimitive("all")
        is Only -> JsonArray(deviceIds.map(::JsonPrimitive))
    }
}

data class ItemHeader(
    val itemId: String,
    val senderId: String,
    val targets: Targets,
    val epoch: Long,
    val createdAt: Long,
    val expiresAt: Long,
    val blobId: String?,
)

/** What the relay delivers. */
sealed interface DeliveredItem {
    val itemId: String
}

data class EncryptedItem(val header: ItemHeader, val ciphertext: String) : DeliveredItem {
    override val itemId get() = header.itemId

    fun toJson() = buildJsonObject {
        put("itemId", header.itemId)
        put("senderId", header.senderId)
        put("targets", header.targets.toJson())
        put("epoch", header.epoch)
        put("createdAt", header.createdAt)
        put("expiresAt", header.expiresAt)
        put("blobId", header.blobId)
        put("ciphertext", ciphertext)
    }
}

/** From the iPhone shortcut. It names an inbox key instead of a sender. */
data class InboxItem(
    override val itemId: String,
    val inboxKey: String,
    val createdAt: Long,
    val expiresAt: Long,
    val blobId: String?,
    val sealed: String,
) : DeliveredItem

private fun JsonObject.publicKey(name: String) = binary(name, PUBLIC_KEY_BYTES)

private fun JsonObject.signer(name: String): String =
    if (optionalText(name) == RECOVERY_SIGNER) RECOVERY_SIGNER else id(name)

private fun readDevice(value: JsonObject): Device {
    val name = value.text("name")
    val kind = value.text("kind")
    if (name.length !in 1..DEVICE_NAME_LENGTH) throw InvalidData("name")
    if (kind !in DEVICE_KINDS) throw InvalidData("kind")
    return Device(value.id("deviceId"), name, kind, value.publicKey("signKey"), value.publicKey("agreeKey"))
}

fun readRoster(value: JsonObject): Roster {
    val devices = value.objects("devices").map(::readDevice)
    if (devices.size !in 1..100) throw InvalidData("devices")
    if (!value.containsKey("previous")) throw InvalidData("previous")
    val previous = if (value["previous"] is JsonNull) null
    else value.binary("previous", HASH_BYTES)
    return Roster(
        spaceId = value.id("spaceId"),
        revision = value.positive("revision"),
        previous = previous,
        epoch = value.positive("epoch"),
        keyCheck = value.binary("keyCheck", HASH_BYTES),
        devices = devices,
        recovery = value.childOrNull("recovery")?.let {
            RecoveryKeys(it.publicKey("signKey"), it.publicKey("agreeKey"))
        },
        inbox = value.childOrNull("inbox")?.let {
            Inbox(it.publicKey("publicKey"), it.binary("wrappedPrivateKey", 60..512))
        },
        signerId = value.signer("signerId"),
    )
}

fun readSignedRoster(value: JsonObject) =
    SignedRoster(value.binary("body", 2..64 * 1024), value.binary("signature", 64))

fun readKeyEnvelope(value: JsonObject) = KeyEnvelope(
    value.positive("epoch"),
    value.signer("recipientId"),
    value.binary("sealed", SEALED_BYTES),
)

fun readTargets(value: JsonObject, name: String = "targets"): Targets {
    if (value[name] is JsonPrimitive) {
        return if (value.text(name) == "all") Targets.All else throw InvalidData(name)
    }
    val ids = value.ids(name)
    if (ids.size !in 1..100) throw InvalidData(name)
    return Targets.Only(ids)
}

fun readEncryptedItem(value: JsonObject) = EncryptedItem(
    ItemHeader(
        itemId = value.id("itemId"),
        senderId = value.id("senderId"),
        targets = readTargets(value),
        epoch = value.positive("epoch"),
        createdAt = value.count("createdAt"),
        expiresAt = value.count("expiresAt"),
        blobId = value.idOrNull("blobId"),
    ),
    value.binary("ciphertext", 28..INLINE_CIPHERTEXT_BYTES),
)

fun readInboxItem(value: JsonObject) = InboxItem(
    itemId = value.id("itemId"),
    inboxKey = value.publicKey("inboxKey"),
    createdAt = value.count("createdAt"),
    expiresAt = value.count("expiresAt"),
    blobId = value.idOrNull("blobId"),
    sealed = value.binary("sealed", SEALED_BYTES),
)

fun readDeliveredItem(value: JsonObject): DeliveredItem =
    if (value.containsKey("inboxKey")) readInboxItem(value) else readEncryptedItem(value)

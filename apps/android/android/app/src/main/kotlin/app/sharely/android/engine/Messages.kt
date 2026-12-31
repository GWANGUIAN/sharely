package app.sharely.android.engine

import app.sharely.android.protocol.DeliveredItem
import app.sharely.android.protocol.InvalidData
import app.sharely.android.protocol.KeyEnvelope
import app.sharely.android.protocol.SignedRoster
import app.sharely.android.protocol.binary
import app.sharely.android.protocol.child
import app.sharely.android.protocol.childOrNull
import app.sharely.android.protocol.count
import app.sharely.android.protocol.flag
import app.sharely.android.protocol.id
import app.sharely.android.protocol.ids
import app.sharely.android.protocol.objects
import app.sharely.android.protocol.optionalText
import app.sharely.android.protocol.parseObject
import app.sharely.android.protocol.readDeliveredItem
import app.sharely.android.protocol.readKeyEnvelope
import app.sharely.android.protocol.readSignedRoster
import app.sharely.android.protocol.text
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonObjectBuilder
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

const val PROTOCOL_VERSION = 1L

/** Something that happened in the space, with its number in the order of the relay. */
sealed interface SpaceEvent {
    val seq: Long

    class Arrived(override val seq: Long, val item: DeliveredItem) : SpaceEvent
    class Deleted(override val seq: Long, val itemId: String) : SpaceEvent

    /** Of a newer version. Its number still counts, so that syncing can move on. */
    class Unknown(override val seq: Long) : SpaceEvent
}

/** What the relay sends, as far as the native part uses it. */
sealed interface ServerMessage {
    class Challenge(val challenge: String, val minimumVersion: Long) : ServerMessage
    class Welcome(val token: String, val expiresAt: Long) : ServerMessage
    class NewToken(val token: String, val expiresAt: Long) : ServerMessage
    class Batch(
        val rosters: List<SignedRoster>,
        val envelopes: List<KeyEnvelope>,
        val events: List<SpaceEvent>,
        val hasMore: Boolean,
    ) : ServerMessage

    class Live(val event: SpaceEvent) : ServerMessage
    class Stored(val itemId: String) : ServerMessage
    class Delivered(val itemId: String, val deviceIds: List<String>) : ServerMessage
    class RosterChanged(val roster: SignedRoster, val envelope: KeyEnvelope?) : ServerMessage
    class Refused(val code: String, val retryAfterMs: Long?, val ref: String?) : ServerMessage

    /** The answer to `ping`. */
    data object Pong : ServerMessage

    /** Not needed here, or of a newer version. */
    data object Other : ServerMessage

    companion object {
        /** Throws `InvalidData`. */
        fun read(text: String): ServerMessage {
            if (text == "pong") return Pong
            val value = parseObject(text)
            if (value.count("v") < PROTOCOL_VERSION) throw InvalidData("version")
            return when (value.text("type")) {
                "auth.challenge" ->
                    Challenge(value.binary("challenge", 32), value.count("minimumVersion"))
                "auth.ok" -> Welcome(value.text("token"), value.count("tokenExpiresAt"))
                "token.new" -> NewToken(value.text("token"), value.count("tokenExpiresAt"))
                "sync.batch" -> Batch(
                    value.objects("rosters").map(::readSignedRoster),
                    value.objects("envelopes").map(::readKeyEnvelope),
                    value.objects("events").map(::readEvent),
                    value.flag("hasMore"),
                )
                "item.new" ->
                    Live(SpaceEvent.Arrived(value.count("seq"), readDeliveredItem(value.child("item"))))
                "item.deleted" -> Live(SpaceEvent.Deleted(value.count("seq"), value.id("itemId")))
                "item.stored" -> Stored(value.id("itemId"))
                "item.delivered" -> Delivered(value.id("itemId"), value.ids("deviceIds"))
                "roster.changed" -> RosterChanged(
                    readSignedRoster(value.child("roster")),
                    value.childOrNull("envelope")?.let(::readKeyEnvelope),
                )
                "error" -> Refused(
                    value.text("code"),
                    if ("retryAfterMs" in value) value.count("retryAfterMs") else null,
                    value.optionalText("ref"),
                )
                else -> Other
            }
        }

        private fun readEvent(value: JsonObject): SpaceEvent {
            val seq = value.count("seq")
            return when (value.text("type")) {
                "item" -> SpaceEvent.Arrived(seq, readDeliveredItem(value.child("item")))
                "deleted" -> SpaceEvent.Deleted(seq, value.id("itemId"))
                else -> SpaceEvent.Unknown(seq)
            }
        }
    }
}

fun clientMessage(type: String, fields: JsonObjectBuilder.() -> Unit = {}): String =
    buildJsonObject {
        put("v", PROTOCOL_VERSION)
        put("type", type)
        fields()
    }.toString()

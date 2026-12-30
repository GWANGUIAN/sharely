package app.sharely.android.engine

import app.sharely.android.crypto.DeviceKeys
import app.sharely.android.crypto.VerifiedRoster
import app.sharely.android.crypto.openSpaceKey
import app.sharely.android.crypto.trustedRoster
import app.sharely.android.protocol.Content
import app.sharely.android.protocol.child
import app.sharely.android.protocol.count
import app.sharely.android.protocol.id
import app.sharely.android.protocol.parseObject
import app.sharely.android.protocol.readSignedRoster
import app.sharely.android.protocol.toText
import app.sharely.android.protocol.validOrNull
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/**
 * What the app knows about its space, in memory for reading. Works like the store of
 * packages/client. Only the owner of the database may have one, see `Ownership`.
 */
class SpaceStore private constructor(
    private val entries: Entries,
    val deviceId: String,
    roster: VerifiedRoster,
    val autoDownloadBytes: Long,
) {
    var roster = roster
        private set
    val spaceId get() = roster.roster.spaceId

    private val savedEpochs = sortedMapOf<Long, Epoch>()
    private val savedItems = LinkedHashMap<String, ItemRecord>()
    private val savedOutbox = sortedMapOf<Long, OutboxEntry>()
    private val savedAcks = LinkedHashSet<String>()
    private val seen = HashSet<String>()
    private var lastPosition = 0L
    private var lastEntry = 0L

    val epochs: Map<Long, Epoch> get() = savedEpochs
    val items: Map<String, ItemRecord> get() = savedItems
    val outbox: Map<Long, OutboxEntry> get() = savedOutbox
    val acks: Set<String> get() = savedAcks
    var cursor = 0L
        private set

    /** The space key for new items. Null when the device that made it gave this one no copy. */
    val epoch: Epoch? get() = savedEpochs[roster.roster.epoch]

    /** Saves all changes together, then shows them. */
    fun commit(change: Transaction.() -> Unit) {
        val transaction = Transaction().apply(change)
        if (transaction.writes.isNotEmpty()) entries.write(transaction.writes)
        for (effect in transaction.effects) effect()
    }

    /** Changes an item if it is still there. `change` returns null to leave it as it is. */
    fun update(itemId: String, change: (ItemRecord) -> ItemRecord?) = commit {
        item(itemId)?.let(change)?.let(::putItem)
    }

    fun readText(itemId: String, index: Int): ByteArray? = entries.get(Keys.text(itemId, index))

    /** Collects changes that are saved together or not at all. Reads see what was changed before. */
    inner class Transaction {
        val writes = mutableListOf<Write>()
        val effects = mutableListOf<() -> Unit>()
        private val changed = HashMap<String, ItemRecord?>()
        private val newlySeen = HashSet<String>()

        private fun put(key: String, value: JsonElement, effect: () -> Unit) {
            writes += Write.Put(key, value.toString().toByteArray())
            effects += effect
        }

        private fun delete(key: String, effect: () -> Unit) {
            writes += Write.Delete(key)
            effects += effect
        }

        fun item(itemId: String): ItemRecord? =
            if (itemId in changed) changed[itemId] else savedItems[itemId]

        /** Whether this item was here before, even if it is not any more. */
        fun knows(itemId: String) = item(itemId) != null || itemId in newlySeen || itemId in seen

        fun addItem(item: ItemRecord) {
            lastPosition += 1 // A number that a failed write skips does no harm.
            putItem(item.copy(position = lastPosition))
        }

        fun putItem(item: ItemRecord) {
            writes += Write.Put(Keys.ITEM + item.itemId, item.toJson().toString().toByteArray())
            showItem(item)
        }

        /** Changes an item without saving, for progress that a restart finds out again. */
        fun showItem(item: ItemRecord) {
            changed[item.itemId] = item
            effects += { savedItems[item.itemId] = item }
        }

        /** Takes the item off this device, and remembers it until it cannot come again. */
        fun removeItem(item: ItemRecord) {
            changed[item.itemId] = null
            delete(Keys.ITEM + item.itemId) { savedItems.remove(item.itemId) }
            val content = item.content
            if (content is Content.LongText) {
                for (index in 0 until content.file.chunks) {
                    writes += Write.Delete(Keys.text(item.itemId, index))
                }
            }
            dequeue(item.itemId)
            putSeen(item.itemId, item.expiresAt)
        }

        fun putText(itemId: String, index: Int, bytes: ByteArray) {
            writes += Write.Put(Keys.text(itemId, index), bytes)
        }

        fun putSeen(itemId: String, until: Long) {
            newlySeen += itemId
            put(Keys.SEEN + itemId, JsonPrimitive(until)) { seen += itemId }
        }

        fun putAck(itemId: String) = put(Keys.ACK + itemId, JsonPrimitive(true)) { savedAcks += itemId }

        fun dropAck(itemId: String) = delete(Keys.ACK + itemId) { savedAcks -= itemId }

        fun enqueue(entry: OutboxEntry) {
            lastEntry += 1
            val number = lastEntry
            put(Keys.outbox(number), entry.toJson()) { savedOutbox[number] = entry }
        }

        /** Takes everything about this item out of the queue. */
        fun dequeue(itemId: String) {
            for ((number, entry) in savedOutbox) {
                if (entry.itemId == itemId) delete(Keys.outbox(number)) { savedOutbox -= number }
            }
        }

        fun putCursor(next: Long) {
            if (next != cursor) put(Keys.CURSOR, JsonPrimitive(next)) { cursor = next }
        }

        fun putRoster(next: VerifiedRoster) {
            val space = buildJsonObject {
                put("deviceId", deviceId)
                put("roster", next.signed.toJson())
            }
            put(Keys.SPACE, space) { roster = next }
        }

        fun putEpoch(epoch: Epoch) {
            val number = epoch.key.epoch
            put(Keys.EPOCH + number, epoch.toJson()) { savedEpochs[number] = epoch }
        }
    }

    companion object {
        /**
         * Null when this device is in no space, or when what it saved cannot be read. The app says
         * which one it is, and what to do.
         */
        fun open(entries: Entries, keys: DeviceKeys): SpaceStore? {
            // While the relay has not confirmed the new space, only the app can go on.
            if (entries.get(Keys.PENDING) != null) return null
            val space = entries.get(Keys.SPACE) ?: return null
            val settings = entries.get(Keys.SETTINGS)
            val store = validOrNull {
                val value = parseObject(space.toText())
                val roster = trustedRoster(readSignedRoster(value.child("roster"))) ?: return null
                SpaceStore(
                    entries,
                    value.id("deviceId"),
                    roster,
                    settings?.let { validOrNull { parseObject(it.toText()).count("autoDownloadBytes") } }
                        ?: DEFAULT_AUTO_DOWNLOAD_BYTES,
                )
            }
            store?.load(keys)
            return store
        }
    }

    private fun load(keys: DeviceKeys) {
        // An entry that cannot be read is left out. The app reports it when it opens.
        fun <Value> all(prefix: String, read: (ByteArray) -> Value): List<Pair<String, Value>> =
            entries.list(prefix).mapNotNull { (key, bytes) ->
                validOrNull { read(bytes) }?.let { key.removePrefix(prefix) to it }
            }
        for ((_, sealed) in all(Keys.EPOCH, SealedEpoch::read)) {
            val key = openSpaceKey(spaceId, sealed.envelope, keys.agree, sealed.keyCheck) ?: continue
            savedEpochs[key.epoch] =
                Epoch(key, sealed.envelope, sealed.keyCheck, sealed.inboxes, sealed.replacedAt)
        }
        for ((itemId, item) in all(Keys.ITEM, ItemRecord::read)) savedItems[itemId] = item
        for ((number, entry) in all(Keys.OUTBOX, OutboxEntry::read)) {
            savedOutbox[number.toLongOrNull() ?: continue] = entry
        }
        entries.list(Keys.ACK).forEach { (key) -> savedAcks += key.removePrefix(Keys.ACK) }
        entries.list(Keys.SEEN).forEach { (key) -> seen += key.removePrefix(Keys.SEEN) }
        cursor = entries.get(Keys.CURSOR)?.toText()?.toLongOrNull() ?: 0
        lastPosition = savedItems.values.maxOfOrNull { it.position } ?: 0
        lastEntry = savedOutbox.keys.maxOrNull() ?: 0
    }
}

package app.sharely.android.engine

import app.sharely.android.crypto.openInboxItem
import app.sharely.android.crypto.openItem
import app.sharely.android.crypto.openSpaceKey
import app.sharely.android.crypto.sealItem
import app.sharely.android.crypto.sign
import app.sharely.android.crypto.verifyRosterChange
import app.sharely.android.protocol.CHUNK_BYTES
import app.sharely.android.protocol.Content
import app.sharely.android.protocol.DeliveredItem
import app.sharely.android.protocol.EncryptedItem
import app.sharely.android.protocol.InboxItem
import app.sharely.android.protocol.ItemHeader
import app.sharely.android.protocol.KeyEnvelope
import app.sharely.android.protocol.SignedRoster
import app.sharely.android.protocol.TEXT_MS
import app.sharely.android.protocol.Targets
import app.sharely.android.protocol.authBytes
import app.sharely.android.protocol.count
import app.sharely.android.protocol.fromBase64Url
import app.sharely.android.protocol.parseObject
import app.sharely.android.protocol.toText
import app.sharely.android.protocol.validOrNull
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.cancelChildren
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.selects.onTimeout
import kotlinx.coroutines.selects.select
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObjectBuilder
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.put

private const val CONNECT_MS = 10_000L
private const val AUTH_MS = 10_000L
private const val SYNC_MS = 30_000L
private const val ANSWER_MS = 30_000L
private const val HEARTBEAT_MS = 30_000L
private const val PONG_MS = 10_000L
private const val CLOSE_MS = 2_000L
private const val TOKEN_MARGIN_MS = 60_000L
private const val REPLACED = 4001
private const val ACKS_PER_MESSAGE = 500

/** Trying again would not help. */
private val FINAL_ERRORS = setOf("DEVICE_REVOKED", "SPACE_NOT_FOUND", "UPGRADE_REQUIRED")

/** One connection to the relay, from signing in until nothing is left to do. */
class Session(private val parts: EngineParts, private val news: Channel<Unit>) : TokenSource {
    sealed interface End {
        data object Done : End
        class Lost(val waitMs: Long = 0) : End
        data object Stopped : End
    }

    /** Leaves the work with this session where it is. */
    private class Ended(val end: End) : Exception()

    private val store = parts.store
    private var socket: RelaySocket? = null

    /** Got something done, so the next failure is not one of a row. */
    var hasProgress = false
        private set

    private var token: ServerMessage.Welcome? = null
    private val tokenWaiters = mutableListOf<CompletableDeferred<String?>>()

    private var isReady = false

    /** The entry that waits for its answer, with the space key that sealed it. */
    private var sent: SentEntry? = null
    private var pausedUntil = 0L

    private class SentEntry(val itemId: String, val epoch: Long)

    /** Received items that the listener has not heard of. */
    private val fresh = LinkedHashSet<String>()
    private val newAcks = LinkedHashSet<String>()

    suspend fun run(): End {
        val opened = withTimeoutOrNull(CONNECT_MS) { parts.relay.connect(store.spaceId) }
        socket = opened ?: return End.Lost()
        return try {
            signIn()
            sync()
            isReady = true
            announce()
            work()
            End.Done
        } catch (ended: Ended) {
            ended.end
        } finally {
            opened.close()
            for (waiter in tokenWaiters) waiter.complete(null)
        }
    }

    private fun lost(waitMs: Long = 0): Nothing = throw Ended(End.Lost(waitMs))
    private fun stop(): Nothing = throw Ended(End.Stopped)

    private fun send(type: String, fields: JsonObjectBuilder.() -> Unit = {}) {
        socket?.send(clientMessage(type, fields))
    }

    private suspend fun receive(timeoutMs: Long): ServerMessage {
        val text = withTimeoutOrNull(timeoutMs) { checkNotNull(socket).messages.receiveCatching() }
        return read(text?.getOrNull() ?: closed())
    }

    private fun closed(): Nothing = if (socket?.closeCode == REPLACED) stop() else lost()

    private fun read(text: String): ServerMessage {
        val message = validOrNull { ServerMessage.read(text) } ?: lost()
        if (message is ServerMessage.Refused) {
            if (message.code in FINAL_ERRORS) stop()
            if (!isReady) lost(message.retryAfterMs ?: 0)
        }
        return message
    }

    private suspend fun signIn() {
        val challenge = receive(AUTH_MS) as? ServerMessage.Challenge ?: lost()
        if (challenge.minimumVersion > PROTOCOL_VERSION) stop()
        val bytes = authBytes(parts.relay.audience, store.spaceId, store.deviceId, challenge.challenge)
        send("auth") {
            put("spaceId", store.spaceId)
            put("deviceId", store.deviceId)
            put("signature", sign(parts.keys.sign, bytes))
        }
        token = receive(AUTH_MS) as? ServerMessage.Welcome ?: lost()
    }

    /** Brings this device up to date. */
    private suspend fun sync() {
        // The relay may have missed them. If it did not, it ignores them.
        val oldAcks = store.acks.toList()
        sendAcks(oldAcks)
        requestSync()
        val early = mutableListOf<ServerMessage>()
        while (true) {
            val message = receive(SYNC_MS)
            if (message !is ServerMessage.Batch) {
                early += message
                continue
            }
            val before = store.cursor
            applyRosters(message.rosters, message.envelopes)
            applyEvents(message.events)
            if (!message.hasMore) break
            // An answer that does not get any further would repeat itself for ever.
            if (store.cursor == before) lost()
            requestSync()
        }
        hasProgress = true
        if (oldAcks.isNotEmpty()) store.commit { oldAcks.forEach(::dropAck) }
        for (message in early) handle(message)
    }

    private fun requestSync() = send("sync.request") {
        put("afterSeq", store.cursor)
        put("afterRevision", store.roster.roster.revision)
    }

    /** Sends and receives until nothing is left, and the relay has read all of it. */
    @OptIn(ExperimentalCoroutinesApi::class)
    private suspend fun work() = coroutineScope {
        // With an own job for each transfer, whose end wakes the loop below.
        val transfers = Transfers(parts, this@Session, this, ::onTransfer) { news.trySend(Unit) }
        var isAsking = false
        val telling = launch { transfers.tellPushId() }
        while (true) {
            sendAcks(newAcks.toList())
            newAcks.clear()
            pump()
            transfers.start()
            val isIdle = store.outbox.isEmpty() && transfers.isIdle && !telling.isActive
            // The relay answers in order: once it does, it has read the confirmations before.
            if (isIdle && !isAsking) socket?.send("ping")
            isAsking = isAsking || isIdle
            val waitMs = when {
                isAsking -> PONG_MS
                sent != null -> ANSWER_MS
                pausedUntil > parts.now() -> pausedUntil - parts.now()
                else -> HEARTBEAT_MS
            }
            val messages = checkNotNull(socket).messages
            val message = select<ServerMessage?> {
                messages.onReceiveCatching { read(it.getOrNull() ?: closed()) }
                news.onReceive { null }
                onTimeout(waitMs) {
                    if (isAsking || sent != null) lost()
                    if (pausedUntil <= parts.now()) {
                        socket?.send("ping")
                        isAsking = true
                    }
                    null
                }
            }
            if (message == null) continue
            if (message is ServerMessage.Pong) {
                isAsking = false
                val isDone = store.outbox.isEmpty() && transfers.isIdle && newAcks.isEmpty()
                if (isIdle && isDone) break
                continue
            }
            handle(message)
        }
        coroutineContext.cancelChildren()
        leave()
    }

    /** What the relay sent before it saw the end would otherwise wait for the next connection. */
    private suspend fun leave() {
        socket?.close()
        withTimeoutOrNull(CLOSE_MS) {
            for (text in checkNotNull(socket).messages) {
                val message = validOrNull { ServerMessage.read(text) }
                if (message is ServerMessage.Live) handle(message)
            }
        }
    }

    private suspend fun handle(message: ServerMessage) {
        when (message) {
            is ServerMessage.Live -> {
                applyEvents(listOf(message.event))
                if (isReady) announce()
            }
            is ServerMessage.Stored -> stored(message.itemId)
            is ServerMessage.Delivered -> noteDelivery(message)
            is ServerMessage.RosterChanged ->
                applyRosters(listOf(message.roster), listOfNotNull(message.envelope))
            is ServerMessage.NewToken -> {
                token = ServerMessage.Welcome(message.token, message.expiresAt)
                for (waiter in tokenWaiters) waiter.complete(message.token)
                tokenWaiters.clear()
            }
            is ServerMessage.Refused -> refused(message)
            else -> Unit
        }
    }

    // Receiving

    private fun sendAcks(itemIds: List<String>) {
        for (part in itemIds.chunked(ACKS_PER_MESSAGE)) {
            send("item.ack") { put("itemIds", JsonArray(part.map(::JsonPrimitive))) }
        }
    }

    /** Saves items and deletions, and how far this device has come, in one step. */
    private fun applyEvents(events: List<SpaceEvent>) {
        if (events.isEmpty()) return
        val now = parts.now()
        val removed = mutableListOf<ItemRecord>()
        val arrived = mutableListOf<String>()
        store.commit {
            for (event in events) {
                when (event) {
                    is SpaceEvent.Deleted -> {
                        val item = item(event.itemId)
                        if (item != null) {
                            removed += item
                            removeItem(item)
                        } else {
                            dequeue(event.itemId)
                            putSeen(event.itemId, now + TEXT_MS)
                        }
                    }
                    is SpaceEvent.Arrived ->
                        if (save(event.item, now)) arrived += event.item.itemId
                    is SpaceEvent.Unknown -> Unit
                }
            }
            putCursor(maxOf(store.cursor, events.maxOf { it.seq }))
        }
        for (item in removed) {
            if (sent?.itemId == item.itemId) sent = null
            val ref = item.local?.ref
            if (item.state is ItemState.Downloading && ref != null) parts.files.discard(ref)
        }
        for (event in events) {
            val itemId = (event as? SpaceEvent.Arrived)?.item?.itemId ?: continue
            if (itemId in store.acks) newAcks += itemId
        }
        fresh += arrived
    }

    /** Returns whether the item is new here. */
    private fun SpaceStore.Transaction.save(delivered: DeliveredItem, now: Long): Boolean {
        val itemId = delivered.itemId
        if (knows(itemId)) {
            // The relay missed the confirmation. There is none yet for a file that is still missing.
            val known = item(itemId)
            if (known == null || known.state == ItemState.Received) putAck(itemId)
            return false
        }
        val expiresAt = when (delivered) {
            is EncryptedItem -> delivered.header.expiresAt
            is InboxItem -> delivered.expiresAt
        }
        val content = if (expiresAt <= now) null else open(delivered)
        if (content == null) {
            putSeen(itemId, expiresAt)
            return false
        }
        val state = firstState(content)
        val header = (delivered as? EncryptedItem)?.header
        val inbox = delivered as? InboxItem
        addItem(
            ItemRecord(
                itemId = itemId,
                position = 0, // `addItem` sets it.
                isReceived = true,
                senderId = header?.senderId,
                targets = header?.targets ?: Targets.All,
                createdAt = header?.createdAt ?: inbox?.createdAt ?: now,
                expiresAt = expiresAt,
                savedAt = now,
                isPinned = false,
                blobId = header?.blobId ?: inbox?.blobId,
                local = null,
                state = state,
                content = content,
            ),
        )
        if (state == ItemState.Received) putAck(itemId)
        return true
    }

    /** Finds the key that an item needs, also if it is an old one. */
    private fun open(item: DeliveredItem): Content? = when (item) {
        is EncryptedItem -> store.epochs[item.header.epoch]?.let { openItem(it.key, item) }
        is InboxItem -> store.epochs.values.firstNotNullOfOrNull { epoch ->
            val inbox = epoch.inboxes.find { it.publicKey == item.inboxKey }
            inbox?.let { openInboxItem(epoch.key, it, item) }
        }
    }

    /** Text always comes on its own, however long it is. Large files wait for the person. */
    private fun firstState(content: Content): ItemState {
        val file = content.file ?: return ItemState.Received
        val limit = if (content is Content.LongText) CHUNK_BYTES.toLong() else 0L
        val isSmall = file.size <= maxOf(limit, store.autoDownloadBytes)
        return if (isSmall) ItemState.Downloading(Phase.WAITING, 0, emptyList()) else ItemState.Offered
    }

    /** Only the newest counts: nobody wants ten notifications, or an old text on the clipboard. */
    private fun announce() {
        val items = fresh.mapNotNull { store.items[it] }
        val newest = items.maxByOrNull { it.position } ?: return
        // A long text is only useful once all of it is here.
        if (newest.content is Content.LongText && newest.state is ItemState.Downloading) return
        fresh.clear()
        parts.listener.onArrived(newest, store)
    }

    private fun onTransfer(item: ItemRecord) {
        hasProgress = true
        parts.listener.onItem(item)
        if (item.state == ItemState.Received) {
            newAcks += item.itemId
            announce()
        }
        news.trySend(Unit)
    }

    // Devices and keys

    private fun applyRosters(rosters: List<SignedRoster>, envelopes: List<KeyEnvelope>) {
        for (signed in rosters) {
            val current = store.roster
            val revision = validOrNull {
                parseObject(signed.body.fromBase64Url()?.toText()).count("revision")
            }
            if (revision != null && revision <= current.roster.revision) continue
            // One is missing. The next sync brings it.
            if (revision != null && revision > current.roster.revision + 1) lost()
            // A list that no device of the space has signed. The app shows that.
            val next = verifyRosterChange(current, signed) ?: stop()
            val roster = next.roster
            if (roster.devices.none { it.deviceId == store.deviceId }) stop()

            val old = store.epochs[current.roster.epoch]
            val isNewKey = roster.epoch != current.roster.epoch
            val envelope = envelopes.find { it.epoch == roster.epoch }
            store.commit {
                putRoster(next)
                if (isNewKey) {
                    val key = envelope?.let {
                        openSpaceKey(roster.spaceId, it, parts.keys.agree, roster.keyCheck)
                    }
                    if (key != null) {
                        val inboxes = listOfNotNull(roster.inbox)
                        putEpoch(Epoch(key, envelope, roster.keyCheck, inboxes, null))
                    }
                    if (old != null) putEpoch(old.replaced(parts.now()))
                } else if (old != null) {
                    val changed = old.with(roster.inbox)
                    if (changed !== old) putEpoch(changed)
                }
            }
        }
    }

    // Sending

    /** Sends the next entry of the queue. It leaves the queue only when the relay confirms it. */
    private fun pump() {
        while (sent == null && pausedUntil <= parts.now()) {
            val epoch = store.epoch ?: return
            val entry = store.outbox.values.firstOrNull() ?: return
            val itemId = entry.itemId
            if (entry.isDelete) {
                sent = SentEntry(itemId, epoch.key.epoch)
                return send("item.delete") { put("itemId", itemId) }
            }
            val item = store.items[itemId]
            if (item == null) {
                store.commit { dequeue(itemId) }
                continue
            }
            if (item.expiresAt <= parts.now()) {
                fail(itemId, Failure.EXPIRED)
                continue
            }
            val header = ItemHeader(
                itemId,
                store.deviceId,
                item.targets,
                epoch.key.epoch,
                item.createdAt,
                item.expiresAt,
                item.blobId,
            )
            val sealed = sealItem(epoch.key, header, item.content)
            if (sealed == null || item.content == Content.Unknown) {
                fail(itemId, if (sealed == null) Failure.TOO_LARGE else Failure.REFUSED)
                continue
            }
            sent = SentEntry(itemId, epoch.key.epoch)
            return send("item.put") { put("item", sealed.toJson()) }
        }
    }

    private fun fail(itemId: String, reason: Failure) {
        store.commit {
            dequeue(itemId)
            item(itemId)?.let { putItem(it.copy(state = ItemState.Failed(reason))) }
        }
        store.items[itemId]?.let(parts.listener::onItem)
    }

    /** The relay has the item. */
    private fun stored(itemId: String) {
        if (store.outbox.values.none { !it.isDelete && it.itemId == itemId }) return
        store.commit {
            dequeue(itemId)
            val item = item(itemId)
            if (item?.state == ItemState.Queued) {
                putItem(item.copy(state = ItemState.Sent(emptyList())))
            }
        }
        if (sent?.itemId == itemId) sent = null
        hasProgress = true
        parts.listener.onStored(itemId)
        store.items[itemId]?.let(parts.listener::onItem)
    }

    private fun noteDelivery(message: ServerMessage.Delivered) = store.update(message.itemId) { item ->
        val before = when (val state = item.state) {
            is ItemState.Sent -> state.deliveredTo
            ItemState.Queued -> emptyList()
            else -> return@update null
        }
        item.copy(state = ItemState.Sent((before + message.deviceIds).distinct()))
    }

    private fun refused(error: ServerMessage.Refused) {
        val entry = sent?.takeIf { it.itemId == error.ref }
        // It is not clear what failed. Starting over finds out what is missing.
            ?: lost(error.retryAfterMs ?: 0)
        sent = null
        when (error.code) {
            // The new key comes before this answer. If it did not, something got lost.
            "EPOCH_OUTDATED" -> if (store.epoch?.key?.epoch == entry.epoch) lost()
            "RATE_LIMITED", "UNAVAILABLE" ->
                pausedUntil = parts.now() + (error.retryAfterMs ?: 1_000)
            "BLOB_NOT_FOUND" -> store.commit {
                dequeue(entry.itemId)
                item(entry.itemId)?.let {
                    putItem(it.copy(state = ItemState.Uploading(Phase.WAITING, 0)))
                }
            }
            "ITEM_EXPIRED" -> fail(entry.itemId, Failure.EXPIRED)
            "ITEM_TOO_LARGE" -> fail(entry.itemId, Failure.TOO_LARGE)
            else -> fail(entry.itemId, Failure.REFUSED)
        }
    }

    override suspend fun token(isRefused: Boolean): String? {
        val current = token
        if (!isRefused && current != null && current.expiresAt - TOKEN_MARGIN_MS > parts.now()) {
            return current.token
        }
        val waiter = CompletableDeferred<String?>()
        tokenWaiters += waiter
        if (tokenWaiters.size == 1) send("token.request")
        return waiter.await()
    }
}

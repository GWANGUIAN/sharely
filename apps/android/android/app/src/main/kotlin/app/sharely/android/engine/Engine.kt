package app.sharely.android.engine

import app.sharely.android.crypto.DeviceKeys
import app.sharely.android.crypto.createFile
import app.sharely.android.protocol.CHUNK_BYTES
import app.sharely.android.protocol.Content
import app.sharely.android.protocol.FILE_BYTES
import app.sharely.android.protocol.FILE_MS
import app.sharely.android.protocol.INLINE_CIPHERTEXT_BYTES
import app.sharely.android.protocol.TEXT_MS
import app.sharely.android.protocol.Targets
import app.sharely.android.protocol.createId
import app.sharely.android.protocol.isWebAddress
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlin.math.min
import kotlin.random.Random

/** What the rest of the app hears while the engine runs. Called on the thread of the engine. */
interface EngineListener {
    /** The newest item since the last call, once all of its text is here. */
    fun onArrived(item: ItemRecord, store: SpaceStore) {}

    /** The relay has an item of this device. */
    fun onStored(itemId: String) {}

    /** The state of an item changed, also when only its progress did. */
    fun onItem(item: ItemRecord) {}

    /** The relay knows where to wake this phone. */
    fun onPushId(id: String) {}
}

class EngineParts(
    val store: SpaceStore,
    val keys: DeviceKeys,
    val relay: Relay,
    val files: LocalFiles,
    val listener: EngineListener = object : EngineListener {},
    /** Where the relay can wake this phone, if it does not know that yet. */
    val pushId: String? = null,
    val now: () -> Long = System::currentTimeMillis,
    val random: () -> Double = Random::nextDouble,
    /** For files and for sealing chunks. */
    val io: CoroutineDispatcher = Dispatchers.IO,
)

enum class Outcome {
    /** Everything is sent and received. */
    DONE,

    /** The relay could not be reached often enough. Try again when there is a network. */
    LATER,

    /** Only the app can go on: this device was removed, for example, or needs an update. */
    STOPPED,
}

sealed interface SendResult {
    class Saved(val itemId: String) : SendResult
    data object TooLarge : SendResult
}

/** Nonce and tag. */
private const val SEAL_BYTES = 28
private const val PREVIEW_LENGTH = 500
private const val MAX_FAILURES = 4

/**
 * Sends and receives while the page of the app does not run. Speaks to the relay like the client in
 * packages/client, but ends as soon as nothing is left to do.
 *
 * All of it runs on one thread, so nothing here needs a lock. Changes are saved in one step without
 * giving up the thread. That is why it may be cancelled at any time.
 */
class Engine(private val parts: EngineParts) {
    private val store = parts.store

    /** Something changed that the connection has to look at. */
    private val news = Channel<Unit>(Channel.CONFLATED)

    /** Whether something is left that a run could finish. */
    val hasWork: Boolean
        get() = store.outbox.isNotEmpty() || store.items.values.any { it.isMoving }

    /** A file that is on its way. A long text is not worth telling about. */
    val moving: ItemRecord?
        get() = store.items.values.find { it.isMoving && it.content is Content.Named }

    suspend fun run(): Outcome {
        var failures = 0
        while (true) {
            val session = Session(parts, news)
            val end = try {
                session.run()
            } catch (_: StorageFailed) {
                // Nothing was confirmed, so the relay sends all of it again.
                return Outcome.LATER
            }
            if (end is Session.End.Done) return Outcome.DONE
            if (end is Session.End.Stopped) return Outcome.STOPPED
            if (session.hasProgress) failures = 0
            failures += 1
            if (failures >= MAX_FAILURES) return Outcome.LATER
            val waitMs = (end as Session.End.Lost).waitMs
            delay(maxOf(waitMs, reconnectDelay(failures - 1, parts.random)))
        }
    }

    /** Saves a text for sending. A single web address becomes a link, as in the app. */
    fun sendText(text: String, targets: Targets, app: String? = null): SendResult {
        val address = text.trim()
        val link = Content.Link(address, app = app)
        if (address.length < INLINE_CIPHERTEXT_BYTES && isWebAddress(address) && fits(link)) {
            return save(link, targets)
        }
        if (text.length < INLINE_CIPHERTEXT_BYTES) {
            val short = Content.Text(text, app)
            if (fits(short)) return save(short, targets)
        }
        val bytes = text.toByteArray()
        if (bytes.size > FILE_BYTES) return SendResult.TooLarge
        val beginning = text.take(PREVIEW_LENGTH).let {
            if (it.last().isHighSurrogate()) it.dropLast(1) else it
        }
        return save(Content.LongText(createFile(bytes.size.toLong()), beginning, app), targets, bytes)
    }

    /** `preview` is a small picture as base64url. It is left out when it does not fit. */
    fun sendFile(file: FileInfo, targets: Targets, preview: String? = null, app: String? = null): SendResult {
        if (file.size > FILE_BYTES) return SendResult.TooLarge
        val isImage = file.mime.startsWith("image/")
        // The other devices refuse names that are longer.
        val name = file.name.take(255).ifEmpty { "file" }
        val reference = createFile(file.size)
        val plain = Content.Named(isImage, name, file.mime.take(255), reference, app = app)
        val withPreview = plain.copy(preview = preview.takeIf { isImage })
        val content = if (fits(withPreview)) withPreview else plain
        return save(content, targets, local = LocalFile(file.ref, file.modifiedAt))
    }

    private fun fits(content: Content) =
        content.toJson().toString().toByteArray().size + SEAL_BYTES <= INLINE_CIPHERTEXT_BYTES

    private fun save(
        content: Content,
        targets: Targets,
        longText: ByteArray? = null,
        local: LocalFile? = null,
    ): SendResult {
        val now = parts.now()
        val itemId = createId(now)
        val isLarge = content.file != null
        store.commit {
            addItem(
                ItemRecord(
                    itemId = itemId,
                    position = 0, // `addItem` sets it.
                    isReceived = false,
                    senderId = store.deviceId,
                    targets = targets,
                    createdAt = now,
                    expiresAt = now + if (isLarge) FILE_MS else TEXT_MS,
                    savedAt = now,
                    isPinned = false,
                    blobId = if (isLarge) createId(now) else null,
                    local = local,
                    state = if (isLarge) ItemState.Uploading(Phase.WAITING, 0) else ItemState.Queued,
                    content = content,
                ),
            )
            if (!isLarge) enqueue(OutboxEntry(isDelete = false, itemId))
            if (longText != null) {
                for (index in 0 until checkNotNull(content.file).chunks) {
                    val from = index * CHUNK_BYTES
                    putText(itemId, index, longText.copyOfRange(from, min(from + CHUNK_BYTES, longText.size)))
                }
            }
        }
        news.trySend(Unit)
        return SendResult.Saved(itemId)
    }

    /** Ends the transfer and deletes the item everywhere, as the button of the notification does. */
    fun cancel(itemId: String) {
        val item = store.items[itemId] ?: return
        val isDownload = item.state is ItemState.Downloading
        if (isDownload) {
            // Only this device gives up. The item stays, and the person can ask for it again.
            item.local?.ref?.let(parts.files::discard)
            store.commit { putItem(item.copy(state = ItemState.Offered, local = null)) }
        } else if (item.state is ItemState.Uploading) {
            store.commit { removeItem(item) }
        }
        news.trySend(Unit)
    }
}

/** Whether a transfer of it is still to do. */
val ItemRecord.isMoving: Boolean
    get() = when (val state = state) {
        is ItemState.Uploading -> state.phase != Phase.PAUSED
        is ItemState.Downloading -> state.phase != Phase.PAUSED
        else -> false
    }

private const val MIN_DELAY_MS = 1_000L
private const val MAX_DELAY_MS = 60_000L

/** A random point between 1 second and a limit that doubles each time, up to 60 seconds. */
fun reconnectDelay(attempt: Int, random: () -> Double): Long {
    val limit = min(MAX_DELAY_MS, MIN_DELAY_MS shl min(attempt + 1, 16))
    return MIN_DELAY_MS + (random() * (limit - MIN_DELAY_MS)).toLong()
}

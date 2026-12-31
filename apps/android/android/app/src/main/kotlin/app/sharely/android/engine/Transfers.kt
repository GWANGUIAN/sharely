package app.sharely.android.engine

import app.sharely.android.crypto.openChunk
import app.sharely.android.crypto.plainLength
import app.sharely.android.crypto.sealChunk
import app.sharely.android.protocol.CHUNK_BYTES
import app.sharely.android.protocol.Content
import app.sharely.android.protocol.FileReference
import app.sharely.android.protocol.count
import app.sharely.android.protocol.createId
import app.sharely.android.protocol.list
import app.sharely.android.protocol.optionalText
import app.sharely.android.protocol.parseObject
import app.sharely.android.protocol.toText
import app.sharely.android.protocol.validOrNull
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

private const val PARALLEL_CHUNKS = 3

/** Enough for 8 MiB at 0.25 Mbit/s. */
private const val CHUNK_MS = 5L * 60 * 1000
private const val REQUEST_MS = 30_000L

interface TokenSource {
    /** Null when the connection ended. `isRefused` asks for another one. */
    suspend fun token(isRefused: Boolean): String?
}

/** Uploads and downloads of one connection. Goes on where the last one stopped. */
class Transfers(
    private val parts: EngineParts,
    private val tokens: TokenSource,
    private val scope: CoroutineScope,
    /** The state of an item changed. */
    private val onChange: (ItemRecord) -> Unit,
    /** Something has ended, so that there may be nothing left to do. */
    private val onDone: () -> Unit,
) {
    private val store = parts.store
    private val io = parts.io
    private val jobs = HashMap<String, Job>()

    /** Shared by all files, so that memory does not grow with their number. */
    private val slots = Semaphore(PARALLEL_CHUNKS)

    val isIdle: Boolean get() = jobs.values.none { it.isActive }

    /** Leaves the transfer where it is. */
    private class Ended(val failure: Failure) : Exception()

    /** The relay did not answer, or not with what was asked for. */
    private class NoAnswer(val code: String, val retryAfterMs: Long = 0) : Exception(code)

    /** Not worth another attempt: the next connection does it again. */
    suspend fun tellPushId() {
        val id = parts.pushId ?: return
        val address = buildJsonObject {
            put("kind", "fcm")
            put("installationId", id)
        }
        val path = "/v1/spaces/${store.spaceId}/push"
        try {
            request("PUT", path, address.toString().toByteArray(), REQUEST_MS)
            parts.listener.onPushId(id)
        } catch (_: NoAnswer) {
            return
        } finally {
            onDone()
        }
    }

    /** Starts what is waiting, and ends what is not wanted any more. */
    fun start() {
        val wanted = store.items.values.filter { it.isMoving }.map { it.itemId }.toSet()
        for ((itemId, job) in jobs.toMap()) {
            if (itemId !in wanted) {
                job.cancel()
                jobs -= itemId
            }
        }
        for (itemId in wanted) {
            if (jobs[itemId]?.isActive == true) continue
            jobs[itemId] = scope.launch { transfer(itemId) }.also { job ->
                job.invokeOnCompletion { onDone() }
            }
        }
    }

    private suspend fun transfer(itemId: String) {
        var attempt = 0
        while (true) {
            val item = store.items[itemId]?.takeIf { it.isMoving } ?: return
            var retryAfterMs = 0L
            val before = movedBytes(itemId)
            try {
                if (item.expiresAt <= parts.now()) throw Ended(Failure.EXPIRED)
                if (item.isReceived) download(itemId) else upload(itemId)
                return
            } catch (ended: Ended) {
                return fail(itemId, ended.failure)
            } catch (failed: FileFailed) {
                return fail(itemId, failureOf(failed))
            } catch (none: NoAnswer) {
                when (none.code) {
                    "BLOB_NOT_FOUND" ->
                        if (item.isReceived) return fail(itemId, Failure.EXPIRED)
                        // The relay has thrown the parts away. Under a new ID they can be sent again.
                        else store.update(itemId) { it.copy(blobId = createId(parts.now())) }
                    "FILE_TOO_LARGE" -> return fail(itemId, Failure.TOO_LARGE)
                    "QUOTA_EXCEEDED" -> return fail(itemId, Failure.RELAY_FULL)
                    "INVALID_MESSAGE" -> if (!item.isReceived) return fail(itemId, Failure.REFUSED)
                }
                retryAfterMs = none.retryAfterMs
            }
            if (movedBytes(itemId) != before) attempt = 0
            delay(maxOf(retryAfterMs, reconnectDelay(attempt, parts.random)))
            attempt += 1
        }
    }

    private fun movedBytes(itemId: String): Long = when (val state = store.items[itemId]?.state) {
        is ItemState.Uploading -> state.transferred
        is ItemState.Downloading -> state.transferred
        else -> 0
    }

    private fun failureOf(failed: FileFailed) = when (failed.reason) {
        FileFailed.Reason.FULL -> Failure.DISK_FULL
        FileFailed.Reason.DENIED -> Failure.FILE_DENIED
        FileFailed.Reason.MISSING -> Failure.FILE_MISSING
    }

    private suspend fun fail(itemId: String, reason: Failure) {
        val item = store.items[itemId] ?: return
        val isDownload = item.state is ItemState.Downloading
        store.update(itemId) {
            it.copy(local = if (isDownload) null else it.local, state = ItemState.Failed(reason))
        }
        val ref = item.local?.ref
        if (isDownload && ref != null) withContext(io) { parts.files.discard(ref) }
        store.items[itemId]?.let(onChange)
        // Its parts would only take up space on the relay, which deletes them after a day.
        if (!isDownload && item.blobId != null) {
            request("DELETE", blobPath(item.blobId), null, REQUEST_MS, isOptional = true)
        }
    }

    private fun blobPath(blobId: String = "") =
        "/v1/spaces/${store.spaceId}/blobs" + if (blobId.isEmpty()) "" else "/$blobId"

    private suspend fun request(
        method: String,
        path: String,
        body: ByteArray?,
        timeoutMs: Long,
        isOptional: Boolean = false,
    ): ByteArray {
        var isRefused = false
        while (true) {
            val token = tokens.token(isRefused) ?: throw NoAnswer("OFFLINE")
            val answer = withTimeoutOrNull(timeoutMs) {
                parts.relay.request(RelayRequest(method, path, token, body))
            }
            if (answer != null && answer.status < 300) return answer.body
            if (isOptional) return ByteArray(0)
            if (answer == null) throw NoAnswer("OFFLINE")
            val error = validOrNull { parseObject(answer.body.toText()) }
            // Something in front of the relay answered, or the relay is starting.
            val code = error?.let { validOrNull { it.optionalText("code") } } ?: "UNAVAILABLE"
            if (code == "UNAUTHORIZED" && !isRefused) {
                isRefused = true
                continue
            }
            throw NoAnswer(code, error?.let { validOrNull { it.count("retryAfterMs") } } ?: 0)
        }
    }

    /** Works through the chunks, a few at a time. The first failure ends the others. */
    private suspend fun eachChunk(indexes: List<Int>, work: suspend (Int) -> Unit) = coroutineScope {
        val next = indexes.iterator()
        repeat(PARALLEL_CHUNKS) {
            launch {
                while (true) {
                    val more = slots.withPermit {
                        if (!next.hasNext()) false
                        else {
                            work(next.next())
                            true
                        }
                    }
                    if (!more) break
                }
            }
        }
    }

    // Uploads

    private suspend fun upload(itemId: String) {
        val item = store.items[itemId] ?: return
        val file = item.content.file ?: throw Ended(Failure.REFUSED)
        val blobId = item.blobId ?: throw Ended(Failure.REFUSED)
        checkSource(item, file)
        val start = buildJsonObject {
            put("blobId", blobId)
            put("size", file.size)
        }
        val answer = request("POST", blobPath(), start.toString().toByteArray(), REQUEST_MS)
        val done = validOrNull {
            parseObject(answer.toText()).list("received")
                .mapNotNull { (it as? JsonPrimitive)?.content?.toIntOrNull() }.toMutableSet()
        } ?: throw NoAnswer("UNAVAILABLE")
        showUpload(itemId, file, done)
        eachChunk((0 until file.chunks) - done) { index ->
            // On its own, so that the plain chunk is free while the sealed one travels.
            val sealed = withContext(io) { sealedChunk(item, file, blobId, index) }
            request("PUT", "${blobPath(blobId)}/$index", sealed, CHUNK_MS)
            done += index
            showUpload(itemId, file, done)
        }
        checkSource(item, file)
        // From here on it is an item like any other, and waits for its turn in the queue.
        store.commit {
            val current = item(itemId)
            if (current?.state is ItemState.Uploading) {
                putItem(current.copy(state = ItemState.Queued))
                enqueue(OutboxEntry(isDelete = false, itemId))
            }
        }
        store.items[itemId]?.let(onChange)
    }

    /** The file must still be the one that the person sent. */
    private suspend fun checkSource(item: ItemRecord, file: FileReference) {
        if (item.content is Content.LongText) return
        val ref = item.local?.ref ?: throw Ended(Failure.FILE_MISSING)
        val now = withContext(io) { parts.files.open(ref) }
        if (now.size != file.size || now.modifiedAt != item.local.modifiedAt) {
            throw Ended(Failure.FILE_CHANGED)
        }
    }

    private fun sealedChunk(item: ItemRecord, file: FileReference, blobId: String, index: Int): ByteArray {
        val plain = if (item.content is Content.LongText) {
            store.readText(item.itemId, index) ?: throw Ended(Failure.FILE_MISSING)
        } else {
            val ref = item.local?.ref ?: throw Ended(Failure.FILE_MISSING)
            parts.files.read(ref, index.toLong() * CHUNK_BYTES, plainLength(file, index))
        }
        return sealChunk(file, blobId, index, plain) ?: throw Ended(Failure.FILE_CHANGED)
    }

    private fun showUpload(itemId: String, file: FileReference, done: Set<Int>) {
        val moved = minOf(file.size, done.size.toLong() * CHUNK_BYTES)
        store.commit {
            val item = item(itemId)
            if (item?.state is ItemState.Uploading) {
                showItem(item.copy(state = ItemState.Uploading(Phase.RUNNING, moved)))
            }
        }
        store.items[itemId]?.let(onChange)
    }

    // Downloads

    private suspend fun download(itemId: String) {
        val item = store.items[itemId] ?: return
        val file = item.content.file ?: throw Ended(Failure.DAMAGED)
        val blobId = item.blobId ?: throw Ended(Failure.DAMAGED)
        val ref = if (item.content is Content.LongText) null else openTarget(item, file) ?: return
        val state = store.items[itemId]?.state as? ItemState.Downloading ?: return
        eachChunk((0 until file.chunks) - state.done.toSet()) { index ->
            val sealed = request("GET", "${blobPath(blobId)}/$index", null, CHUNK_MS)
            val plain = withContext(io) {
                val opened = openChunk(file, blobId, index, sealed) ?: throw Ended(Failure.DAMAGED)
                if (ref != null) parts.files.write(ref, index.toLong() * CHUNK_BYTES, opened)
                opened
            }
            noteChunk(itemId, file, index, plain.takeIf { ref == null })
        }
        if (ref != null) withContext(io) { parts.files.finish(ref) }
        finishDownload(itemId)
    }

    /** Continues the unfinished file, or starts one. Null when it is finished already. */
    private suspend fun openTarget(item: ItemRecord, file: FileReference): String? {
        val before = item.local?.ref
        if (before != null) {
            if (withContext(io) { parts.files.canResume(before) }) return before
            // The app may have ended after it finished the file and before it could note that.
            val finished = withContext(io) {
                try {
                    parts.files.open(before)
                } catch (failed: FileFailed) {
                    if (failed.reason != FileFailed.Reason.MISSING) throw failed
                    null
                }
            }
            if (finished?.size == file.size) {
                finishDownload(item.itemId)
                return null
            }
        }
        val content = item.content as? Content.Named ?: throw Ended(Failure.DAMAGED)
        val ref = withContext(io) { parts.files.create(content.name, content.mime, file.size) }
        store.update(item.itemId) {
            if (it.state !is ItemState.Downloading) null
            else it.copy(
                local = LocalFile(ref, null),
                state = ItemState.Downloading(Phase.RUNNING, 0, emptyList()),
            )
        }
        if (store.items[item.itemId]?.local?.ref == ref) return ref
        withContext(io) { parts.files.discard(ref) }
        return null
    }

    /** Saved after each chunk, so that a restart loads only the rest. */
    private fun noteChunk(itemId: String, file: FileReference, index: Int, text: ByteArray?) {
        store.commit {
            val item = item(itemId)
            val state = item?.state
            if (item == null || state !is ItemState.Downloading) return@commit
            if (text != null) putText(itemId, index, text)
            val done = state.done + index
            val moved = done.sumOf { plainLength(file, it).toLong() }
            putItem(item.copy(state = ItemState.Downloading(Phase.RUNNING, moved, done)))
        }
        store.items[itemId]?.let(onChange)
    }

    private fun finishDownload(itemId: String) {
        store.commit {
            val item = item(itemId)
            if (item?.state !is ItemState.Downloading) return@commit
            putItem(item.copy(state = ItemState.Received))
            putAck(itemId)
        }
        store.items[itemId]?.let(onChange)
    }
}

package app.sharely.android

import android.util.Log
import app.sharely.android.crypto.trustedRoster
import app.sharely.android.engine.Engine
import app.sharely.android.engine.EngineListener
import app.sharely.android.engine.EngineParts
import app.sharely.android.engine.ItemRecord
import app.sharely.android.engine.Keys
import app.sharely.android.engine.Outcome
import app.sharely.android.engine.Ownership
import app.sharely.android.engine.Page
import app.sharely.android.engine.SpaceStore
import app.sharely.android.engine.StorageFailed
import app.sharely.android.engine.Write
import app.sharely.android.protocol.Device
import app.sharely.android.protocol.child
import app.sharely.android.protocol.id
import app.sharely.android.protocol.parseObject
import app.sharely.android.protocol.readSignedRoster
import app.sharely.android.protocol.toText
import app.sharely.android.protocol.validOrNull
import app.sharely.android.receive.RetryWorker
import app.sharely.android.receive.TransferService
import java.util.concurrent.Executors
import kotlin.coroutines.coroutineContext
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.async
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

private const val PUSH_ID = "push-id"
private const val TOLD_PUSH_ID = "told-push-id"

/** The page, as far as the courier needs it. */
interface CourierPage : Page {
    /** The native part is done, so the page can go on. */
    fun mayTakeBack()

    /** Something may have arrived. */
    fun wake()
    fun onPushId(id: String)
}

/** The space of this phone, for screens that only show it. */
class SpaceView(val deviceId: String, val devices: List<Device>) {
    val others get() = devices.filter { it.deviceId != deviceId }
}

/**
 * Sends and receives while the page of the app is not there. It never opens the page for that.
 *
 * Everything that touches the entries of the client runs on one thread.
 */
class Courier(private val app: App) : EngineListener {
    val thread = Executors.newSingleThreadExecutor { Thread(it, "courier") }.asCoroutineDispatcher()
    private val scope = CoroutineScope(SupervisorJob() + thread)
    private val ownership = Ownership()

    /** Held while the owner changes. */
    private val changing = Mutex()
    private var page: CourierPage? = null
    private var isAppStarted = false
    private var engine: Engine? = null
    private var run: Deferred<Outcome>? = null

    private val storedItems = MutableSharedFlow<String>(replay = 16)

    /** IDs of items that the relay has. */
    val stored: SharedFlow<String> = storedItems

    private val movingItem = MutableStateFlow<ItemRecord?>(null)

    /** The file that is on its way, for the notification. */
    val moving: StateFlow<ItemRecord?> = movingItem

    // The page

    val isPageOwner get() = ownership.isPageOwner

    /** The page starts, or comes back. Returns once nothing here works on its entries any more. */
    suspend fun give(to: CourierPage) = withContext(thread) {
        changing.withLock {
            stopRun()
            page = to
            ownership.give(to)
        }
    }

    fun release(from: CourierPage) {
        scope.launch {
            ownership.release(from)
            showShareTargets()
            changing.withLock { if (!ownership.isPageOwner && opened()?.hasWork == true) startRun() }
        }
    }

    fun appStarted(isStarted: Boolean) {
        scope.launch {
            isAppStarted = isStarted
            showShareTargets()
            val current = page ?: return@launch
            if (isStarted) current.mayTakeBack() else current.askToHandOver()
        }
    }

    fun forget(gone: CourierPage) {
        scope.launch {
            ownership.forget(gone)
            if (page === gone) page = null
        }
    }

    // Work

    /** Reads who is in the space. Null while there is none. */
    suspend fun space(): SpaceView? = withContext(thread) { readSpace() }

    private fun readSpace(): SpaceView? {
        try {
            if (app.clientEntries.get(Keys.PENDING) != null) return null
            val saved = app.clientEntries.get(Keys.SPACE) ?: return null
            return validOrNull {
                val value = parseObject(saved.toText())
                val roster = trustedRoster(readSignedRoster(value.child("roster"))) ?: return null
                SpaceView(value.id("deviceId"), roster.roster.devices)
            }
        } catch (_: StorageFailed) {
            return null
        }
    }

    private fun showShareTargets() = app.shareTargets.show(readSpace()?.others ?: emptyList())

    /**
     * Changes the entries, for example to send something, and connects to the relay. Null when this
     * phone is in no space. Throws `StorageFailed`.
     */
    suspend fun <Value> work(change: (Engine) -> Value): Value? = withContext(thread) {
        changing.withLock {
            if (readSpace() == null) return@withLock null
            ownership.take()
            val value = change(opened() ?: return@withLock null)
            val current = page
            if (isAppStarted && current != null) {
                // The person looks at the app, whose page has a connection of its own.
                stopRun()
                current.mayTakeBack()
            } else {
                // If this process ends too early, the system starts it again for this.
                RetryWorker.schedule(app)
                startRun()
            }
            value
        }
    }

    /** Fetches and sends what is waiting. Returns when all of it is done. */
    suspend fun fetch(): Outcome = withContext(thread) {
        val running = changing.withLock {
            val current = page
            if (isAppStarted && ownership.isPageOwner && current != null) {
                current.wake()
                return@withLock null
            }
            if (readSpace() == null) return@withLock null
            ownership.take()
            startRun()
        } ?: return@withContext Outcome.DONE
        try {
            running.await()
        } catch (_: CancellationException) {
            coroutineContext.ensureActive()
            Outcome.DONE // The page has taken over.
        }
    }

    /** Gives up on a transfer. */
    fun cancel(itemId: String) {
        scope.launch {
            try {
                work { it.cancel(itemId) }
            } catch (_: StorageFailed) {
                Log.w("Sharely", "a transfer could not be cancelled")
            }
        }
    }

    private fun opened(): Engine? {
        engine?.let { return it }
        val store = try {
            app.secrets.deviceKeys()?.let { keys -> SpaceStore.open(app.clientEntries, keys)?.to(keys) }
        } catch (_: StorageFailed) {
            null
        } ?: return null
        val pushId = ownText(PUSH_ID)?.takeIf { it != ownText(TOLD_PUSH_ID) }
        val parts = EngineParts(store.first, store.second, app.relay, app.files, this, pushId)
        return Engine(parts).also { engine = it }
    }

    private fun startRun(): Deferred<Outcome>? {
        run?.takeIf { it.isActive }?.let { return it }
        val current = opened() ?: return null
        keepProcess(current)
        return scope.async {
            try {
                var outcome = current.run()
                // Something may have come in between the last look and the end.
                while (outcome == Outcome.DONE && current.hasWork) outcome = current.run()
                if (outcome == Outcome.LATER) RetryWorker.schedule(app)
                outcome
            } finally {
                engine = null
                run = null
                movingItem.value = null
                showShareTargets()
            }
        }.also { run = it }
    }

    private suspend fun stopRun() {
        run?.cancelAndJoin()
        engine = null
    }

    /** Files take longer than what the system allows an app in the background. */
    private fun keepProcess(current: Engine) {
        val item = current.moving ?: return
        if (movingItem.value == null && !TransferService.start(app)) RetryWorker.schedule(app)
        movingItem.value = item
    }

    // What the engine tells

    override fun onItem(item: ItemRecord) {
        engine?.let(::keepProcess)
        if (engine?.moving == null) movingItem.value = null
    }

    override fun onStored(itemId: String) {
        storedItems.tryEmit(itemId)
    }

    override fun onArrived(item: ItemRecord, store: SpaceStore) {
        val devices = store.roster.roster.devices
        app.notices.arrived(item, devices, showsNotice = !isAppStarted)
    }

    // The address for pushes

    private fun ownText(key: String): String? = try {
        app.ownEntries.get(key)?.toText()
    } catch (_: StorageFailed) {
        null
    }

    private fun putOwnText(key: String, value: String) = try {
        app.ownEntries.write(listOf(Write.Put(key, value.toByteArray())))
    } catch (_: StorageFailed) {
        Log.w("Sharely", "the push address could not be saved")
    }

    suspend fun pushId(): String? = withContext(thread) { ownText(PUSH_ID) }

    /** Firebase has a new address for this phone. */
    fun newPushId(id: String) {
        scope.launch {
            val isNew = ownText(PUSH_ID) != id
            putOwnText(PUSH_ID, id)
            page?.onPushId(id)
            if (isNew && !ownership.isPageOwner && readSpace() != null) fetch()
        }
    }

    override fun onPushId(id: String) {
        putOwnText(TOLD_PUSH_ID, id)
    }
}

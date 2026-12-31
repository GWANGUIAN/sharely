package app.sharely.android.send

import android.net.ConnectivityManager
import android.net.Uri
import android.widget.Toast
import app.sharely.android.App
import app.sharely.android.R
import app.sharely.android.SpaceView
import app.sharely.android.engine.FileFailed
import app.sharely.android.engine.FileInfo
import app.sharely.android.engine.SendResult
import app.sharely.android.engine.StorageFailed
import app.sharely.android.protocol.FILE_BYTES
import app.sharely.android.protocol.Targets
import app.sharely.android.storage.Files
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

/** After this it is honest to say that it takes longer. */
private const val ANSWER_MS = 3_000L

/** What another app hands over, or what is on the clipboard. */
class Shared(val text: String, val files: List<Uri>) {
    val isEmpty get() = text.isEmpty() && files.isEmpty()
}

/** Sends what comes from outside of the app. Goes on after the screen that asked is gone. */
object Sender {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)

    /** Saves and sends. `onTaken` is called once nothing is needed from the other app any more. */
    fun send(app: App, shared: Shared, space: SpaceView, to: Targets, onTaken: () -> Unit) {
        scope.launch {
            val texts = app.inOwnLanguage
            val say = { text: String -> Toast.makeText(app, text, Toast.LENGTH_SHORT).show() }
            val name = nameOf(texts.getString(R.string.phone_everywhere), space, to)
            val results = try {
                val files = withContext(Dispatchers.IO) { shared.files.map { prepare(app.files, it) } }
                app.courier.work { engine ->
                    if (shared.text.isNotEmpty()) listOf(engine.sendText(shared.text, to))
                    else files.map { (file, preview) -> engine.sendFile(file, to, preview) }
                }
            } catch (failed: StorageFailed) {
                val full = R.string.send_storage_full
                say(texts.getString(if (failed.isFull) full else R.string.send_storage_unavailable))
                return@launch
            } catch (failed: FileFailed) {
                val isFull = failed.reason == FileFailed.Reason.FULL
                val full = R.string.send_storage_full
                say(texts.getString(if (isFull) full else R.string.item_failed_denied))
                return@launch
            } finally {
                onTaken()
            }
            if (results == null) return@launch say(texts.getString(R.string.hud_alone))
            if (SendResult.TooLarge in results) say(texts.getString(R.string.item_failed_too_large))
            val saved = results.filterIsInstance<SendResult.Saved>().map { it.itemId }
            if (saved.isEmpty()) return@launch
            to.use(app)
            // The page sends it when it is in front, and shows that itself.
            if (app.courier.isPageOwner) return@launch
            // Without a network there is nothing to wait for.
            val isStored = hasNetwork(app) && withTimeoutOrNull(ANSWER_MS) {
                app.courier.stored.first { it == saved.last() }
            } != null
            say(
                when {
                    isStored -> texts.getString(R.string.hud_sent, name)
                    // A notification shows how far it is.
                    app.courier.moving.value != null ->
                        texts.getString(R.string.item_sending) + " · " + name
                    else -> texts.getString(R.string.hud_offline)
                },
            )
        }
    }

    private fun hasNetwork(app: App): Boolean =
        app.getSystemService(ConnectivityManager::class.java).activeNetwork != null

    private fun Targets.use(app: App) {
        if (this is Targets.Only) deviceIds.forEach(app.shareTargets::used)
    }

    private fun nameOf(everywhere: String, space: SpaceView, to: Targets): String {
        val chosen = space.others.filter { to is Targets.Only && it.deviceId in to.deviceIds }
        val only = chosen.singleOrNull() ?: space.others.singleOrNull()
        return only?.name ?: everywhere
    }

    private fun prepare(files: Files, uri: Uri): Pair<FileInfo, String?> {
        files.prune()
        val file = files.copy(uri, FILE_BYTES)
        return file to if (file.ref.isEmpty()) null else previewOf(files, file)
    }
}

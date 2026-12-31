package app.sharely.android.page

import android.util.Log
import android.webkit.WebView
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import app.sharely.android.App
import app.sharely.android.CourierPage
import app.sharely.android.engine.FileFailed
import app.sharely.android.engine.FileInfo
import app.sharely.android.engine.StorageFailed
import app.sharely.android.engine.Write
import app.sharely.android.protocol.InvalidData
import app.sharely.android.protocol.count
import app.sharely.android.protocol.objects
import app.sharely.android.protocol.text
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonObjectBuilder
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** Where Capacitor serves the page. Nothing else may talk to the native part. */
private const val ORIGIN = "https://localhost"
private const val NAME = "sharelyNative"

/** The answer to a request. `error` in packages/platform decides what the page makes of a word. */
class Answer(val value: JsonElement = JsonNull, val blobs: List<ByteArray> = emptyList())
class Refused(val word: String) : Exception(word)

/** Requests that need a screen. Return null for what they do not know. */
fun interface ScreenRequests {
    suspend fun answer(request: JsonObject, blobs: List<ByteArray>): Answer?
}

/** Connects the page with everything native. Lives as long as the page. */
class Bridge(private val app: App, private val screen: ScreenRequests) : CourierPage {
    private val scope = MainScope()
    private var proxy: JavaScriptReplyProxy? = null

    /** Events from before the page listened. */
    private val early = mutableListOf<JsonObject>()

    /** Returns false when the system's WebView is too old. */
    fun attach(web: WebView): Boolean {
        val isSupported = WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER) &&
            WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_ARRAY_BUFFER)
        if (!isSupported) return false
        WebViewCompat.addWebMessageListener(web, NAME, setOf(ORIGIN)) { _, message, _, isMain, reply ->
            if (isMain) receive(message, reply)
        }
        return true
    }

    fun close() {
        app.courier.forget(this)
        scope.cancel()
    }

    // Events

    override fun askToHandOver() = tell("hand-over")
    override fun mayTakeBack() = tell("take-back")
    override fun wake() = tell("wake")
    override fun onPushId(id: String) = tell("push-id") { put("id", id) }

    fun tell(type: String, fields: JsonObjectBuilder.() -> Unit = {}) {
        val event = buildJsonObject {
            put("type", type)
            fields()
        }
        scope.launch { proxy?.postMessage(event.toString()) ?: early.add(event) }
    }

    // Requests

    private fun receive(message: WebMessageCompat, reply: JavaScriptReplyProxy) {
        val frame = try {
            Frame.decode(message.arrayBuffer)
        } catch (_: InvalidData) {
            return // Not from our page.
        }
        scope.launch {
            val id = frame.body["id"] ?: return@launch
            val answer = try {
                val (value, blobs) = answer(reply, frame).let { it.value to it.blobs }
                Frame(JsonObject(mapOf("id" to id, "ok" to value)), blobs)
            } catch (error: Refused) {
                failure(id, error.word)
            } catch (error: StorageFailed) {
                failure(id, if (error.isFull) "full" else "unavailable")
            } catch (error: FileFailed) {
                failure(id, error.reason.word)
            } catch (error: InvalidData) {
                Log.e("Sharely", "bad request of the page: ${error.message}")
                failure(id, "unavailable")
            }
            reply.postMessage(answer.encode())
        }
    }

    private fun failure(id: JsonElement, word: String) =
        Frame(JsonObject(mapOf("id" to id, "error" to JsonPrimitive(word))))

    private suspend fun answer(reply: JavaScriptReplyProxy, frame: Frame): Answer {
        val request = frame.body
        val name = request.text("do")
        return when {
            name == "listen" -> {
                proxy = reply
                for (event in early) reply.postMessage(event.toString())
                early.clear()
                Answer()
            }
            name == "acquire" -> {
                app.courier.give(this)
                Answer()
            }
            name == "release" -> {
                app.courier.release(this)
                Answer()
            }
            name.startsWith("file-") -> withContext(Dispatchers.IO) { file(name, request, frame.blobs) }
            else -> screen.answer(request, frame.blobs)
                // One after the other on this thread, in the order in which the page asked.
                ?: withContext(app.courier.thread) { data(name, request, frame.blobs) }
        }
    }

    private fun data(name: String, request: JsonObject, blobs: List<ByteArray>): Answer {
        val value by lazy { blobs.firstOrNull() ?: throw InvalidData("blob") }
        return when (name) {
            "get" -> found(entries(request).get(request.text("key")))
            "list" -> {
                val found = entries(request).list(request.text("prefix"))
                Answer(JsonArray(found.map { JsonPrimitive(it.first) }), found.map { it.second })
            }
            "write" -> {
                val isTaken = request.text("store") == "client" && !app.courier.isPageOwner
                if (isTaken) throw StorageFailed(isFull = false)
                val values = blobs.iterator()
                val writes = request.objects("writes").map { write ->
                    val key = write.text("key")
                    if (write.text("type") == "delete") Write.Delete(key)
                    else if (values.hasNext()) Write.Put(key, values.next())
                    else throw InvalidData("writes")
                }
                entries(request).write(writes)
                Answer()
            }
            "secret-get" -> found(app.secrets.get(request.text("name")))
            "secret-set" -> done { app.secrets.set(request.text("name"), value) }
            "secret-delete" -> done { app.secrets.delete(request.text("name")) }
            else -> throw InvalidData("request")
        }
    }

    private fun entries(request: JsonObject) = when (request.text("store")) {
        "client" -> app.clientEntries
        "preferences" -> app.preferenceEntries
        else -> throw InvalidData("store")
    }

    private fun found(value: ByteArray?) = Answer(JsonPrimitive(value != null), listOfNotNull(value))

    private inline fun done(work: () -> Unit): Answer {
        work()
        return Answer()
    }

    private fun file(name: String, request: JsonObject, blobs: List<ByteArray>): Answer {
        val files = app.files
        if (name == "file-create") {
            val ref = files.create(request.text("name"), request.text("mime"), request.count("size"))
            return Answer(JsonPrimitive(ref))
        }
        val ref = request.text("ref")
        return when (name) {
            "file-open" -> Answer(files.open(ref).toJson())
            "file-read" -> {
                val length = request.count("length").coerceAtMost(Int.MAX_VALUE.toLong()).toInt()
                Answer(blobs = listOf(files.read(ref, request.count("offset"), length)))
            }
            "file-write" -> done {
                files.write(ref, request.count("offset"), blobs.firstOrNull() ?: throw InvalidData("blob"))
            }
            "file-finish" -> done { files.finish(ref) }
            "file-resume" -> done { if (!files.canResume(ref)) throw Refused("missing") }
            "file-discard" -> done { files.discard(ref) }
            else -> throw InvalidData("request")
        }
    }
}

fun FileInfo.toJson() = buildJsonObject {
    put("ref", ref)
    put("name", name)
    put("mime", mime)
    put("size", size)
    put("modifiedAt", modifiedAt)
}

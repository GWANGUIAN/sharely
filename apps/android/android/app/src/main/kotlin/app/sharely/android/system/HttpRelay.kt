package app.sharely.android.system

import app.sharely.android.engine.Relay
import app.sharely.android.engine.RelayAnswer
import app.sharely.android.engine.RelayRequest
import app.sharely.android.engine.RelaySocket
import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.suspendCancellableCoroutine
import okhttp3.Call
import okhttp3.Callback
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener

private const val NORMAL = 1000

class HttpRelay(private val address: String, override val audience: String) : Relay {
    // The engine has time limits of its own for each step.
    private val http = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.SECONDS)
        .writeTimeout(0, TimeUnit.SECONDS)
        .build()

    private class Socket : WebSocketListener(), RelaySocket {
        override val messages = Channel<String>(Channel.UNLIMITED)

        @Volatile
        override var closeCode: Int? = null
        var onOpen: ((Boolean) -> Unit)? = null
        lateinit var socket: WebSocket

        override fun onOpen(webSocket: WebSocket, response: Response) {
            onOpen?.invoke(true)
        }

        override fun onMessage(webSocket: WebSocket, text: String) {
            messages.trySend(text)
        }

        override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
            closeCode = code
            webSocket.close(NORMAL, null)
            messages.close()
        }

        override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
            messages.close()
            onOpen?.invoke(false)
        }

        override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
            messages.close()
        }

        override fun send(text: String) {
            socket.send(text)
        }

        override fun close() {
            socket.close(NORMAL, null)
        }
    }

    override suspend fun connect(spaceId: String): RelaySocket? =
        suspendCancellableCoroutine { waiting ->
            val request = Request.Builder().url("$address/v1/spaces/$spaceId/socket").build()
            val listener = Socket()
            listener.onOpen = { isOpen ->
                listener.onOpen = null
                if (waiting.isActive) waiting.resume(listener.takeIf { isOpen })
            }
            listener.socket = http.newWebSocket(request, listener)
            waiting.invokeOnCancellation { listener.socket.cancel() }
        }

    override suspend fun request(request: RelayRequest): RelayAnswer? =
        suspendCancellableCoroutine { waiting ->
            val isJson = request.method == "POST"
            val type = if (isJson) "application/json" else "application/octet-stream"
            val body = request.body?.toRequestBody(type.toMediaType())
            val call = http.newCall(
                Request.Builder()
                    .url(address + request.path)
                    .header("Authorization", "Bearer ${request.token}")
                    .method(request.method, body)
                    .build(),
            )
            waiting.invokeOnCancellation { call.cancel() }
            call.enqueue(
                object : Callback {
                    override fun onFailure(call: Call, e: IOException) {
                        if (waiting.isActive) waiting.resume(null)
                    }

                    override fun onResponse(call: Call, response: Response) {
                        val answer = try {
                            response.use { RelayAnswer(it.code, it.body.bytes()) }
                        } catch (_: IOException) {
                            null
                        }
                        if (waiting.isActive) waiting.resume(answer)
                    }
                },
            )
        }
}

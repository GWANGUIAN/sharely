package app.sharely.android.engine

import kotlinx.coroutines.channels.ReceiveChannel

/** The way to the relay. */
interface Relay {
    /** Host name that devices sign, so that a login works at no other relay. */
    val audience: String

    /** Null when it cannot be reached. */
    suspend fun connect(spaceId: String): RelaySocket?

    /** Null when no answer came, which does not tell whether the relay got the request. */
    suspend fun request(request: RelayRequest): RelayAnswer?
}

interface RelaySocket {
    /** Ends with the connection. */
    val messages: ReceiveChannel<String>

    /** Known once `messages` has ended, unless the connection just died. */
    val closeCode: Int?
    fun send(text: String)
    fun close()
}

class RelayRequest(
    val method: String,
    val path: String,
    val token: String,
    val body: ByteArray? = null,
)

class RelayAnswer(val status: Int, val body: ByteArray)

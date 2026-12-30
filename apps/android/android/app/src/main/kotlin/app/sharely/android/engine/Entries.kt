package app.sharely.android.engine

/** The storage did not take a change, or cannot be read. Nothing of the change happened. */
class StorageFailed(val isFull: Boolean) : Exception(if (isFull) "full" else "unavailable")

sealed interface Write {
    val key: String

    class Put(override val key: String, val value: ByteArray) : Write
    class Delete(override val key: String) : Write
}

/** One store of the database, as `DatabasePort` in packages/platform. Throws `StorageFailed`. */
interface Entries {
    fun get(key: String): ByteArray?

    /** Entries whose key starts with `prefix`, in the order of their UTF-16 units. */
    fun list(prefix: String): List<Pair<String, ByteArray>>

    /** All of them happen or none, in this order. */
    fun write(writes: List<Write>)
}

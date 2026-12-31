package app.sharely.android.storage

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteException
import android.database.sqlite.SQLiteFullException
import android.database.sqlite.SQLiteOpenHelper
import app.sharely.android.engine.Entries
import app.sharely.android.engine.StorageFailed
import app.sharely.android.engine.Write

/** A cursor cannot carry more than 2 MB at once. */
private const val PIECE_BYTES = 1024 * 1024
private const val HIGHEST = "\uDBFF\uDFFF"

/** Keys and values of the whole app in one file. Who may write `client` is up to the `Courier`. */
class Database(context: Context, name: String? = "sharely.db") :
    SQLiteOpenHelper(context, name, null, 1) {

    init {
        setWriteAheadLoggingEnabled(true)
    }

    override fun onConfigure(db: SQLiteDatabase) {
        // The relay forgets an item once it is confirmed, so it has to survive an empty battery.
        db.execSQL("PRAGMA synchronous = FULL")
    }

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            "CREATE TABLE entries (store TEXT NOT NULL, key TEXT NOT NULL, value BLOB NOT NULL, " +
                "PRIMARY KEY (store, key))",
        )
    }

    override fun onUpgrade(db: SQLiteDatabase, old: Int, new: Int) = Unit

    fun store(name: String): Entries = Store(name)

    private inline fun <Value> guarded(work: () -> Value): Value = try {
        work()
    } catch (error: SQLiteFullException) {
        throw StorageFailed(isFull = true)
    } catch (error: SQLiteException) {
        throw StorageFailed(isFull = false)
    }

    private inner class Store(private val name: String) : Entries {
        override fun get(key: String): ByteArray? = guarded { read(key) }

        private fun read(key: String): ByteArray? {
            val size = readableDatabase.rawQuery(
                "SELECT length(value) FROM entries WHERE store = ? AND key = ?",
                arrayOf(name, key),
            ).use { if (it.moveToFirst()) it.getInt(0) else return null }
            val value = ByteArray(size)
            for (from in 0 until size step PIECE_BYTES) {
                readableDatabase.rawQuery(
                    "SELECT substr(value, ${from + 1}, $PIECE_BYTES) FROM entries " +
                        "WHERE store = ? AND key = ?",
                    arrayOf(name, key),
                ).use { if (it.moveToFirst()) it.getBlob(0).copyInto(value, from) }
            }
            return value
        }

        override fun list(prefix: String): List<Pair<String, ByteArray>> = guarded {
            val found = mutableListOf<Pair<String, ByteArray?>>()
            readableDatabase.rawQuery(
                "SELECT key, CASE WHEN length(value) <= $PIECE_BYTES THEN value END FROM entries " +
                    "WHERE store = ? AND key >= ? AND key < ?",
                arrayOf(name, prefix, prefix + HIGHEST),
            ).use {
                while (it.moveToNext()) {
                    found += it.getString(0) to if (it.isNull(1)) null else it.getBlob(1)
                }
            }
            // SQLite sorts by code points, IndexedDB by UTF-16 units, as Kotlin does.
            found.sortedBy { it.first }.mapNotNull { (key, value) ->
                (value ?: read(key))?.let { key to it }
            }
        }

        override fun write(writes: List<Write>) = guarded {
            val db = writableDatabase
            db.beginTransactionNonExclusive()
            try {
                for (write in writes) {
                    when (write) {
                        is Write.Put -> db.execSQL(
                            "INSERT OR REPLACE INTO entries (store, key, value) VALUES (?, ?, ?)",
                            arrayOf(name, write.key, write.value),
                        )
                        is Write.Delete -> db.execSQL(
                            "DELETE FROM entries WHERE store = ? AND key = ?",
                            arrayOf(name, write.key),
                        )
                    }
                }
                db.setTransactionSuccessful()
            } finally {
                db.endTransaction()
            }
        }
    }
}

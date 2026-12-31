package app.sharely.android.storage

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import app.sharely.android.engine.FileFailed
import app.sharely.android.engine.FileFailed.Reason
import app.sharely.android.engine.StorageFailed
import app.sharely.android.engine.Write
import kotlin.concurrent.thread
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

private const val NAME = "test.db"

/** The same as the contracts in packages/testing, with the real storage of a phone. */
@RunWith(AndroidJUnit4::class)
class StorageTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext
    private var database = Database(context, NAME)
    private val entries get() = database.store("a")
    private val refs = mutableListOf<String>()

    private fun restart() {
        database.close()
        database = Database(context, NAME)
    }

    @After
    fun clean() {
        database.close()
        context.deleteDatabase(NAME)
        for (ref in refs) runCatching { context.contentResolver.delete(Files(context).uriOf(ref), null, null) }
    }

    private fun put(key: String, vararg bytes: Byte) = Write.Put(key, bytes)

    // Database

    @Test
    fun keepsValuesOverARestart() {
        val all = ByteArray(256) { it.toByte() }
        assertNull(entries.get("none"))
        entries.write(listOf(Write.Put("all", all), put("empty")))
        restart()
        assertArrayEquals(all, entries.get("all"))
        assertArrayEquals(byteArrayOf(), entries.get("empty"))
        assertNull(database.store("b").get("all"))
    }

    @Test
    fun listsOnlyKeysWithThePrefixInOrder() {
        val keys = listOf("item/b", "item/a", "item", "items", "item/\uFFFD", "item/😀", "%")
        entries.write(keys.map { put(it, 1) })
        val expected = listOf("item/a", "item/b", "item/😀", "item/\uFFFD")
        assertEquals(expected, entries.list("item/").map { it.first })
        assertEquals(keys.size, entries.list("").size)
    }

    @Test
    fun appliesWritesInOrder() {
        entries.write(listOf(put("a", 1), Write.Delete("a"), put("a", 2), put("b", 1), Write.Delete("b")))
        assertArrayEquals(byteArrayOf(2), entries.get("a"))
        assertNull(entries.get("b"))
    }

    @Test
    fun takesWritesFromSeveralThreadsAsAWhole() {
        val threads = (1..8).map { number ->
            thread { repeat(10) { entries.write((1..5).map { put("k$it", number.toByte()) }) } }
        }
        repeat(20) { assertTrue(entries.list("k").map { it.second[0] }.toSet().size <= 1) }
        threads.forEach(Thread::join)
        assertEquals(1, entries.list("k").map { it.second[0] }.toSet().size)
    }

    @Test
    fun holdsALargeValue() {
        val large = ByteArray(5_000_001) { (it * 31).toByte() }
        entries.write(listOf(Write.Put("large", large)))
        assertArrayEquals(large, entries.get("large"))
        assertArrayEquals(large, entries.list("l").single().second)
    }

    // Secrets

    @Test
    fun keepsSecretsSealed() {
        val secret = "device keys".toByteArray()
        Secrets(entries).set("test", secret)
        restart()
        assertArrayEquals(secret, Secrets(entries).get("test"))
        val sealed = checkNotNull(entries.get("test"))
        assertFalse(String(sealed, Charsets.ISO_8859_1).contains("device keys"))
        // Not under another name, and not changed.
        entries.write(listOf(Write.Put("other", sealed)))
        assertThrows(StorageFailed::class.java) { Secrets(entries).get("other") }
        sealed[sealed.size - 1] = (sealed.last() + 1).toByte()
        entries.write(listOf(Write.Put("test", sealed)))
        assertThrows(StorageFailed::class.java) { Secrets(entries).get("test") }
        Secrets(entries).delete("test")
        assertNull(Secrets(entries).get("test"))
    }

    // Files

    private fun create(name: String) = Files(context).create(name, "", 6).also(refs::add)

    @Test
    fun writesPartsInAnyOrderAndContinuesAfterARestart() {
        val ref = create("sharely test.bin")
        Files(context).write(ref, 3, byteArrayOf(4, 5, 6))
        assertTrue(Files(context).canResume(ref))
        assertFailed(Reason.MISSING) { Files(context).open(ref) }
        val files = Files(context)
        files.write(ref, 0, byteArrayOf(1, 2, 3))
        files.finish(ref)
        assertFalse(files.canResume(ref))
        val info = files.open(ref)
        assertEquals("sharely test.bin" to 6L, info.name to info.size)
        assertArrayEquals(byteArrayOf(2, 3, 4), files.read(ref, 1, 3))
        assertArrayEquals(byteArrayOf(6), files.read(ref, 5, 10))
    }

    @Test
    fun neverReplacesAFileOfTheSameName() {
        val files = Files(context)
        val (first, second) = List(2) { number ->
            create("sharely test.txt").also {
                files.write(it, 0, byteArrayOf(number.toByte()))
                files.finish(it)
            }
        }
        assertNotEquals(files.open(first).name, files.open(second).name)
        assertArrayEquals(byteArrayOf(0), files.read(first, 0, 1))
        assertArrayEquals(byteArrayOf(1), files.read(second, 0, 1))
    }

    @Test
    fun finishesAnEmptyFileAndDiscardsAnUnfinishedOne() {
        val files = Files(context)
        val empty = create("sharely empty.txt")
        files.finish(empty)
        assertEquals(0L, files.open(empty).size)
        val unfinished = create("sharely test.txt")
        files.discard(unfinished)
        assertFalse(files.canResume(unfinished))
        assertFailed(Reason.MISSING) { files.write(unfinished, 0, byteArrayOf(1)) }
    }

    @Test
    fun saysWhenAFileIsMissing() {
        val files = Files(context)
        val wrong = listOf(
            "download:999999999",
            "download:x",
            "own:../databases/sharely.db",
            "own:${java.util.UUID.randomUUID()}/..",
            "picked:file:///data/data/${context.packageName}/databases/sharely.db",
            "/etc/hosts",
        )
        for (ref in wrong) assertFailed(Reason.MISSING) { files.open(ref) }
        for (ref in wrong) assertFalse(files.canResume(ref))
    }

    @Test
    fun ownFilesStayInTheirFolder() {
        val (ref, file) = Files(context).newOwnFile("../../a/b\u0000.txt")
        file.writeText("x")
        assertTrue(file.canonicalPath.startsWith(context.filesDir.canonicalPath + "/outgoing/"))
        assertEquals(1L, Files(context).open(ref).size)
        file.parentFile?.deleteRecursively()
    }

    private fun assertFailed(reason: Reason, work: () -> Unit) =
        assertEquals(reason, assertThrows(FileFailed::class.java) { work() }.reason)
}

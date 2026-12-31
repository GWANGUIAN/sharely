package app.sharely.android.engine

import kotlinx.coroutines.async
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.currentTime
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

@OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
class OwnershipTest {
    private var asked = 0
    private val page = object : Page {
        override fun askToHandOver() {
            asked++
        }
    }
    private val ownership = Ownership()

    @Test
    fun `without a page there is nobody to ask`() = runTest {
        ownership.take()
        assertEquals(0, currentTime)
    }

    @Test
    fun `the native part waits until the page has saved`() = runTest {
        ownership.give(page)
        val taking = async { ownership.take() }
        runCurrent()
        assertFalse(taking.isCompleted)
        assertEquals(1, asked)
        ownership.release(page)
        taking.await()
        assertEquals(0, currentTime)
        assertFalse(ownership.isPageOwner)
    }

    @Test
    fun `a page that does not answer loses its right`() = runTest {
        ownership.give(page)
        ownership.take()
        assertEquals(3_000, currentTime)
        assertFalse(ownership.isPageOwner)
    }

    @Test
    fun `a page that is gone does not keep anyone waiting`() = runTest {
        ownership.give(page)
        val taking = launch { ownership.take() }
        runCurrent()
        ownership.forget(page)
        taking.join()
        assertEquals(0, currentTime)
    }

    @Test
    fun `an old page cannot take the right from the new one`() = runTest {
        ownership.give(page)
        val newer = object : Page {
            override fun askToHandOver() = Unit
        }
        ownership.give(newer)
        ownership.release(page)
        ownership.forget(page)
        assertTrue(ownership.isPageOwner)
    }
}

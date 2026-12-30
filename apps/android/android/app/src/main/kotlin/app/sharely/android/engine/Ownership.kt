package app.sharely.android.engine

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.withTimeoutOrNull

/** How long the page may take to save what is under way. */
private const val HAND_OVER_MS = 3_000L

/** The page of the app, which has a client of its own. */
interface Page {
    /** Asks it to save and to call `Ownership.release`. */
    fun askToHandOver()
}

/**
 * Decides who works on the entries of the client: the page or the native part, never both. Used on
 * the thread of the courier only.
 */
class Ownership {
    private var page: Page? = null
    private var released: CompletableDeferred<Unit>? = null

    var isPageOwner = false
        private set

    fun give(to: Page) {
        page = to
        isPageOwner = true
    }

    /** The page has saved everything. What it still sends after this is refused. */
    fun release(from: Page) {
        if (from === page) end()
    }

    private fun end() {
        isPageOwner = false
        released?.complete(Unit)
    }

    /** Returns once the native part may work. A page that does not answer loses its right. */
    suspend fun take() {
        val owner = page
        if (!isPageOwner || owner == null) return
        val answer = released?.takeIf { it.isActive } ?: CompletableDeferred<Unit>().also {
            released = it
            owner.askToHandOver()
        }
        withTimeoutOrNull(HAND_OVER_MS) { answer.await() }
        isPageOwner = false
    }

    /** The page is gone. */
    fun forget(gone: Page) {
        if (gone !== page) return
        end()
        page = null
    }
}

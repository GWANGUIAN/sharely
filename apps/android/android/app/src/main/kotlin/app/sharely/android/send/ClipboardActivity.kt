package app.sharely.android.send

import app.sharely.android.R
import app.sharely.android.app
import app.sharely.android.protocol.Targets
import app.sharely.android.system.Copied
import kotlinx.coroutines.launch

/**
 * Sends what is on the clipboard to all devices. Not visible, but it has to exist: only an app with
 * the focus may read the clipboard.
 */
class ClipboardActivity : SendActivity() {
    private var hasRead = false

    override fun begin() = Unit

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (!hasFocus || hasRead) return
        hasRead = true
        take(app.clipboard.read())
    }

    private fun take(copied: Copied) {
        val shared = Shared(copied.text, copied.files)
        scope.launch {
            val space = app.courier.space()
            when {
                shared.isEmpty -> stop(R.string.compose_clipboard_empty)
                space == null || space.others.isEmpty() -> offerApp()
                copied.isProtected -> {
                    val once = SheetChoice(null, texts.getString(R.string.hud_send_once)) {
                        send(shared, space, Targets.All)
                    }
                    val title = texts.getString(R.string.hud_protected)
                    SendSheet(this@ClipboardActivity).show(title, null, listOf(once))
                }
                else -> send(shared, space, Targets.All)
            }
        }
    }
}

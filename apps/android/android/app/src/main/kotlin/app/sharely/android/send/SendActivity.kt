package app.sharely.android.send

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.widget.Toast
import androidx.core.content.IntentCompat
import app.sharely.android.R
import app.sharely.android.SpaceView
import app.sharely.android.app
import app.sharely.android.page.MainActivity
import app.sharely.android.protocol.Targets
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

/**
 * Takes what other apps share, and asks only which device gets it. The app itself does not open.
 * With one other device there is nothing to ask.
 */
open class SendActivity : Activity() {
    protected val scope = MainScope()
    protected val texts by lazy { app.inOwnLanguage }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        begin()
    }

    override fun onDestroy() {
        scope.cancel()
        super.onDestroy()
    }

    protected open fun begin() {
        val shared = read(intent)
        val deviceId = intent.getStringExtra(Intent.EXTRA_SHORTCUT_ID)
        scope.launch {
            val space = app.courier.space()
            when {
                shared.isEmpty -> stop(R.string.hud_nothing)
                space == null || space.others.isEmpty() -> offerApp()
                space.others.any { it.deviceId == deviceId } -> send(shared, space, only(deviceId))
                space.others.size == 1 -> send(shared, space, Targets.All)
                else -> ask(shared, space)
            }
        }
    }

    private fun only(deviceId: String?) = Targets.Only(listOfNotNull(deviceId))

    private fun ask(shared: Shared, space: SpaceView) {
        val everywhere = SheetChoice(R.drawable.ic_devices, texts.getString(R.string.phone_everywhere)) {
            send(shared, space, Targets.All)
        }
        val devices = space.others.map { device ->
            SheetChoice(iconOf(device.kind), device.name) {
                send(shared, space, only(device.deviceId))
            }
        }
        val count = shared.files.size
        val detail = shared.text.ifEmpty { texts.getString(R.string.phone_files, count.toString()) }
        SendSheet(this).show(texts.getString(R.string.phone_send_to), detail.take(200), listOf(everywhere) + devices)
    }

    /** Nothing can be sent before the phone is connected. */
    protected fun offerApp() {
        val open = SheetChoice(R.drawable.ic_devices, texts.getString(R.string.tray_open)) {
            startActivity(Intent(this, MainActivity::class.java))
            finish()
        }
        SendSheet(this).show(texts.getString(R.string.hud_alone), null, listOf(open))
    }

    protected fun send(shared: Shared, space: SpaceView, to: Targets) {
        if (shared.files.isEmpty()) {
            Sender.send(app, shared, space, to) {}
            finish()
            return
        }
        // The permission to read the files ends with this screen, so it stays until they are copied.
        SendSheet(this).show(texts.getString(R.string.phone_preparing), null, emptyList())
        Sender.send(app, shared, space, to, ::finish)
    }

    protected fun stop(message: Int) {
        Toast.makeText(this, texts.getString(message), Toast.LENGTH_SHORT).show()
        finish()
    }

    private fun read(intent: Intent): Shared {
        val selected = intent.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT)
        val text = selected ?: intent.getCharSequenceExtra(Intent.EXTRA_TEXT)
        val stream = Intent.EXTRA_STREAM
        val files = when (intent.action) {
            Intent.ACTION_SEND ->
                listOfNotNull(IntentCompat.getParcelableExtra(intent, stream, Uri::class.java))
            Intent.ACTION_SEND_MULTIPLE ->
                IntentCompat.getParcelableArrayListExtra(intent, stream, Uri::class.java).orEmpty()
            else -> emptyList()
        }
        // Next to a file, the text only describes it.
        return Shared(if (files.isEmpty()) text?.toString() ?: "" else "", files)
    }
}

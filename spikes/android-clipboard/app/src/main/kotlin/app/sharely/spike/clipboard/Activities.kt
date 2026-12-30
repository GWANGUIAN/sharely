package app.sharely.spike.clipboard

import android.app.Activity
import android.content.ClipboardManager
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.provider.MediaStore
import android.provider.Settings
import android.view.ViewGroup
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.widget.Button
import android.widget.LinearLayout
import androidx.core.content.FileProvider
import java.io.File

private fun Activity.reportClipboard(via: String) {
    val clipboard = getSystemService(ClipboardManager::class.java)
    val sensitive = Report.isSensitive(clipboard.primaryClipDescription)
    val result = if (sensitive) "sensitive-skipped" else Report.describe(clipboard.primaryClip)
    Report.event("read", "why" to via, "result" to result)
}

class MainActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val layout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            fitsSystemWindows = true
        }
        layout.button("접근성 설정 열기") { startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)) }
        layout.button("로그 방식 시작") {
            startForegroundService(Intent(this, LogReadService::class.java))
        }
        layout.button("로그 방식 중지") { stopService(Intent(this, LogReadService::class.java)) }
        setContentView(layout)
    }

    private fun LinearLayout.button(label: String, action: () -> Unit) {
        addView(Button(context).apply { text = label; setOnClickListener { action() } })
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        if (hasFocus) reportClipboard("app-opened")
    }
}

class TileReadActivity : Activity() {
    override fun onWindowFocusChanged(hasFocus: Boolean) {
        if (!hasFocus) return
        reportClipboard("tile")
        finish()
    }
}

class OpenItemActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        writeMarker(this, intent.getStringExtra("n") ?: "0", "notification-open")
        finish()
    }
}

class ShareActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val streams = streams()
        val text = intent.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT)
            ?: intent.getCharSequenceExtra(Intent.EXTRA_TEXT)
        Report.event(
            "shared",
            "action" to intent.action?.substringAfterLast('.'),
            "text" to Report.describe(text),
            "files" to streams.size,
            "bytes" to streams.sumOf(::readableBytes),
        )
        finish()
    }

    @Suppress("DEPRECATION")
    private fun streams(): List<Uri> = when (intent.action) {
        Intent.ACTION_SEND -> listOfNotNull(intent.getParcelableExtra(Intent.EXTRA_STREAM))
        Intent.ACTION_SEND_MULTIPLE -> intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM).orEmpty()
        else -> emptyList()
    }

    /** Reads the stream to the end, because metadata alone does not prove access. */
    private fun readableBytes(uri: Uri): Long =
        contentResolver.openInputStream(uri)?.use { input ->
            val buffer = ByteArray(65536)
            generateSequence { input.read(buffer).takeIf { it >= 0 } }.sumOf { it.toLong() }
        } ?: 0L
}

/** Checks whether a file button inside a WebView can offer the camera next to the file picker. */
class FileChooserActivity : Activity() {
    private var pending: ValueCallback<Array<Uri>>? = null
    private var photo: Uri? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val web = WebView(this)
        web.settings.javaScriptEnabled = true
        web.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                view: WebView,
                callback: ValueCallback<Array<Uri>>,
                params: FileChooserParams,
            ): Boolean {
                pending = callback
                openChooser(params)
                return true
            }

            override fun onConsoleMessage(message: android.webkit.ConsoleMessage): Boolean {
                Report.event("webview", "says" to message.message())
                return true
            }
        }
        web.loadDataWithBaseURL("https://localhost/", PAGE, "text/html", "utf-8", null)
        setContentView(web, ViewGroup.LayoutParams(-1, -1))
        web.fitsSystemWindows = true
    }

    private fun openChooser(params: WebChromeClient.FileChooserParams) {
        val file = File(cacheDir, "camera").apply { mkdirs() }.resolve("photo.jpg")
        val target = FileProvider.getUriForFile(this, "$packageName.files", file)
        photo = target
        val access = Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION
        val camera = Intent(MediaStore.ACTION_IMAGE_CAPTURE)
            .putExtra(MediaStore.EXTRA_OUTPUT, target)
            .addFlags(access)
        val chooser = Intent.createChooser(params.createIntent(), null)
            .putExtra(Intent.EXTRA_INITIAL_INTENTS, arrayOf(camera))
        @Suppress("DEPRECATION")
        startActivityForResult(chooser, 1)
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        val picked = WebChromeClient.FileChooserParams.parseResult(resultCode, data)
        val result = picked ?: photo?.takeIf { resultCode == RESULT_OK }?.let { arrayOf(it) }
        pending?.onReceiveValue(result)
        pending = null
    }

    private companion object {
        const val PAGE = """<meta name=viewport content="width=device-width">
<input type=file multiple style="font-size:28px;margin:80px 20px" onchange="for (const f of this.files)
f.arrayBuffer().then(b => console.log('file:' + f.type + ':' + (b.byteLength > 0)))">"""
    }
}

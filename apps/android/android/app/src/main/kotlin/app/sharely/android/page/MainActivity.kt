package app.sharely.android.page

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.net.toUri
import app.sharely.android.BuildConfig
import app.sharely.android.R
import app.sharely.android.app
import app.sharely.android.engine.FileFailed
import app.sharely.android.engine.Write
import app.sharely.android.protocol.isId
import app.sharely.android.protocol.positive
import app.sharely.android.protocol.text
import app.sharely.android.protocol.toText
import app.sharely.android.protocol.InvalidData
import app.sharely.android.receive.EXTRA_ITEM
import app.sharely.android.receive.PushService
import app.sharely.android.send.AutoShareService
import app.sharely.android.send.ClipboardTile
import com.getcapacitor.BridgeActivity
import com.getcapacitor.Plugin
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.zxing.BinaryBitmap
import com.google.zxing.PlanarYUVLuminanceSource
import com.google.zxing.ReaderException
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.qrcode.QRCodeReader
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** The only plugin: it connects our own bridge before Capacitor loads the page. */
@CapacitorPlugin(name = "Sharely")
class SharelyPlugin : Plugin() {
    override fun load() = (activity as MainActivity).connect(bridge.webView)
}

/** Shows the page with everything that a person sees when they open the app. */
class MainActivity : BridgeActivity() {
    private val requests = ScreenRequests { request, blobs -> answer(request, blobs) }
    private val page by lazy { Bridge(app, requests) }
    private lateinit var chooser: ActivityResultLauncher<Intent>
    private lateinit var permission: ActivityResultLauncher<String>
    private var chosen: CompletableDeferred<Intent?>? = null
    private var isGranted: CompletableDeferred<Boolean>? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        chooser = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) {
            chosen?.complete((it.data ?: Intent()).takeIf { _ -> it.resultCode == Activity.RESULT_OK })
        }
        permission = registerForActivityResult(ActivityResultContracts.RequestPermission()) {
            isGranted?.complete(it)
        }
        registerPlugin(SharelyPlugin::class.java)
        super.onCreate(savedInstanceState)
        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                // The page closes what is open, or asks to leave.
                override fun handleOnBackPressed() = page.tell("back")
            },
        )
        if (savedInstanceState == null) openItem(intent)
    }

    fun connect(web: WebView) {
        if (page.attach(web)) return
        val text = app.inOwnLanguage.getString(R.string.start_update)
        AlertDialog.Builder(this).setMessage(text).setCancelable(false).show()
    }

    override fun onStart() {
        super.onStart()
        app.courier.appStarted(true)
        PushService.register(this)
    }

    override fun onStop() {
        app.courier.appStarted(false)
        super.onStop()
    }

    override fun onDestroy() {
        page.close()
        super.onDestroy()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        openItem(intent)
    }

    /** The notification of an item was pressed. */
    private fun openItem(intent: Intent) {
        val itemId = intent.getStringExtra(EXTRA_ITEM)?.takeIf(::isId) ?: return
        page.tell("notification-opened") { put("id", itemId) }
    }

    private suspend fun answer(request: JsonObject, blobs: List<ByteArray>): Answer? =
        when (request.text("do")) {
            "start" -> Answer(
                buildJsonObject {
                    put("deviceName", deviceName())
                    put("version", BuildConfig.VERSION_NAME)
                    put("canAskForTile", ClipboardTile.canAsk)
                    put("languages", JsonArray(languages()))
                },
            )
            "leave" -> done { moveTaskToBack(true) }
            "pick-files" -> Answer(pickFiles())
            "clipboard-read" -> readClipboard()
            "clipboard-write" -> {
                val text = blobs.firstOrNull()?.toText() ?: throw InvalidData("text")
                if (app.clipboard.write(text)) Answer() else throw Refused("denied")
            }
            "open-link" -> done { open(webAddress(request.text("url")), null) }
            "open-file" -> done {
                val ref = request.text("ref")
                val file = withContext(Dispatchers.IO) { app.files.open(ref) }
                open(app.files.uriOf(ref), file.mime.ifEmpty { "*/*" })
            }
            "notify-permission" -> Answer(JsonPrimitive(notifyPermission()))
            "notify-ask" -> Answer(JsonPrimitive(askToNotify()))
            "notify" -> done {
                if (!app.notices.areAllowed) throw Refused("denied")
                app.notices.show(request.text("id"), request.text("title"), request.text("body"))
            }
            "notify-dismiss" -> done { app.notices.dismiss(request.text("id")) }
            "push-id" -> Answer(app.courier.pushId()?.let(::JsonPrimitive) ?: JsonNull)
            "add-tile" -> done { ClipboardTile.ask(this) }
            "auto-share-allowed" -> Answer(JsonPrimitive(AutoShareService.isAllowed(this)))
            "open-accessibility" -> done { show(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)) }
            "open-app-info" -> done {
                val own = Uri.fromParts("package", packageName, null)
                show(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, own))
            }
            "scan" -> {
                val width = request.positive("width").toInt()
                val height = request.positive("height").toInt()
                val picture = blobs.firstOrNull() ?: throw InvalidData("picture")
                Answer(withContext(Dispatchers.Default) { readCode(picture, width, height) }
                    ?.let(::JsonPrimitive) ?: JsonNull)
            }
            else -> null
        }

    private inline fun done(work: () -> Unit): Answer {
        work()
        return Answer()
    }

    private fun deviceName(): String =
        Settings.Global.getString(contentResolver, Settings.Global.DEVICE_NAME)
            ?.takeIf { it.isNotBlank() } ?: Build.MODEL

    private fun languages(): List<JsonPrimitive> {
        val locales = resources.configuration.locales
        return (0 until locales.size()).map { JsonPrimitive(locales[it].toLanguageTag()) }
    }

    // Files

    /** The file picker of the system, with the camera next to it. */
    private suspend fun pickFiles(): JsonArray {
        val (photoRef, photo) = app.files.newOwnFile("photo-${System.currentTimeMillis()}.jpg")
        val camera = Intent(this, PhotoActivity::class.java).setData(app.files.uriOf(photoRef))
        val documents = Intent(Intent.ACTION_OPEN_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("*/*")
            .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
        val choice = Intent.createChooser(documents, null)
            .putExtra(Intent.EXTRA_INITIAL_INTENTS, arrayOf(camera))
        chosen?.complete(null)
        val waiting = CompletableDeferred<Intent?>().also { chosen = it }
        chooser.launch(choice)
        val result = waiting.await()
        return withContext(Dispatchers.IO) {
            val hasPhoto = photo.length() > 0
            if (!hasPhoto) photo.parentFile?.deleteRecursively()
            val files = when {
                result == null -> emptyList()
                hasPhoto -> listOf(app.files.open(photoRef))
                else -> urisOf(result).mapNotNull(::keep)
            }
            JsonArray(files.map { it.toJson() })
        }
    }

    private fun urisOf(result: Intent): List<Uri> {
        val clip = result.clipData ?: return listOfNotNull(result.data)
        return (0 until clip.itemCount).mapNotNull { clip.getItemAt(it).uri }
    }

    private fun keep(uri: Uri) = try {
        app.files.keep(uri)
    } catch (_: FileFailed) {
        null // It went away while the picker was open.
    }

    private suspend fun readClipboard(): Answer {
        val copied = app.clipboard.read()
        if (copied.isEmpty) throw Refused("empty")
        val files = withContext(Dispatchers.IO) { copied.files.map { app.files.copy(it).toJson() } }
        val content = buildJsonObject {
            put("kind", if (files.isEmpty()) "text" else "files")
            if (files.isNotEmpty()) put("files", JsonArray(files))
        }
        val value = buildJsonObject {
            put("content", content)
            put("isProtected", copied.isProtected)
        }
        return Answer(value, if (files.isEmpty()) listOf(copied.text.toByteArray()) else emptyList())
    }

    // Other apps

    private fun webAddress(url: String): Uri = url.toUri().also {
        if (it.scheme?.lowercase() !in setOf("http", "https")) throw Refused("unavailable")
    }

    private fun open(uri: Uri, mime: String?) {
        val view = Intent(Intent.ACTION_VIEW)
            .setDataAndType(uri, mime)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        show(view)
    }

    private fun show(intent: Intent) = try {
        startActivity(intent)
    } catch (_: ActivityNotFoundException) {
        throw Refused("unavailable")
    }

    // Notifications

    private suspend fun hasAsked(): Boolean = withContext(app.courier.thread) {
        app.ownEntries.get("asked-to-notify") != null
    }

    private suspend fun notifyPermission(): String {
        if (app.notices.areAllowed) return "granted"
        val canAsk = Build.VERSION.SDK_INT >= 33 &&
            (shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS) || !hasAsked())
        return if (canAsk) "not-asked" else "denied"
    }

    private suspend fun askToNotify(): String {
        if (Build.VERSION.SDK_INT >= 33 && !app.notices.areAllowed) {
            isGranted?.complete(false)
            val waiting = CompletableDeferred<Boolean>().also { isGranted = it }
            permission.launch(Manifest.permission.POST_NOTIFICATIONS)
            waiting.await()
            withContext(app.courier.thread) {
                app.ownEntries.write(listOf(Write.Put("asked-to-notify", byteArrayOf(1))))
            }
        }
        return notifyPermission()
    }
}

/** Text of the QR code in a picture of brightness values. Null when there is none. */
fun readCode(picture: ByteArray, width: Int, height: Int): String? {
    if (picture.size != width * height) throw InvalidData("picture")
    val source = PlanarYUVLuminanceSource(picture, width, height, 0, 0, width, height, false)
    return try {
        QRCodeReader().decode(BinaryBitmap(HybridBinarizer(source))).text
    } catch (_: ReaderException) {
        null
    }
}

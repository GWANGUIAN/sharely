package app.sharely.android.page

import android.Manifest
import android.content.ActivityNotFoundException
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts.RequestPermission
import androidx.activity.result.contract.ActivityResultContracts.TakePicture

/**
 * Opens the camera of the system. An app that also uses the camera itself, as we do for QR codes,
 * needs the permission for this too. It is asked for only when the person has chosen the camera.
 */
class PhotoActivity : ComponentActivity() {
    private val photo = registerForActivityResult(TakePicture()) { isTaken ->
        if (isTaken) setResult(RESULT_OK)
        finish()
    }
    private val permission = registerForActivityResult(RequestPermission()) { isGranted ->
        if (isGranted) take() else finish()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState != null) return // The answer is still on its way.
        val state = checkSelfPermission(Manifest.permission.CAMERA)
        if (state == PackageManager.PERMISSION_GRANTED) take()
        else permission.launch(Manifest.permission.CAMERA)
    }

    private fun take() {
        val file: Uri = intent.data ?: return finish()
        try {
            photo.launch(file)
        } catch (_: ActivityNotFoundException) {
            finish() // There is no camera app.
        }
    }
}

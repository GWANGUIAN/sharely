package app.sharely.android.send

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.createBitmap
import androidx.core.graphics.drawable.IconCompat
import app.sharely.android.R
import app.sharely.android.page.MainActivity
import app.sharely.android.protocol.Device

/** The same as in `res/xml/share_targets.xml`. */
private const val CATEGORY = "app.sharely.android.DEVICE"
private const val ICON_DP = 108

/** Puts the devices of the space right into the share sheet of the system. */
class ShareTargets(private val context: Context) {
    private var shown: List<Pair<String, String>>? = null

    fun show(devices: List<Device>) {
        val names = devices.map { it.deviceId to it.name }
        if (names == shown) return
        val shortcuts = devices
            .take(ShortcutManagerCompat.getMaxShortcutCountPerActivity(context))
            .mapIndexed { rank, device -> shortcutOf(device, rank) }
        // Those of removed devices must not stay, not even where the system has cached them.
        val gone = ShortcutManagerCompat
            .getShortcuts(context, ShortcutManagerCompat.FLAG_MATCH_CACHED or ShortcutManagerCompat.FLAG_MATCH_DYNAMIC)
            .map { it.id } - names.map { it.first }.toSet()
        if (gone.isNotEmpty()) ShortcutManagerCompat.removeLongLivedShortcuts(context, gone)
        ShortcutManagerCompat.setDynamicShortcuts(context, shortcuts)
        shown = names
    }

    /** The system shows the devices first that are used the most. */
    fun used(deviceId: String) = ShortcutManagerCompat.reportShortcutUsed(context, deviceId)

    private fun shortcutOf(device: Device, rank: Int): ShortcutInfoCompat {
        val open = Intent(context, MainActivity::class.java).setAction(Intent.ACTION_VIEW)
        return ShortcutInfoCompat.Builder(context, device.deviceId)
            .setShortLabel(device.name)
            .setIcon(IconCompat.createWithAdaptiveBitmap(pictureOf(device.kind)))
            .setIntent(open)
            .setCategories(setOf(CATEGORY))
            .setLongLived(true)
            .setRank(rank)
            .build()
    }

    private fun pictureOf(kind: String): Bitmap {
        val size = (ICON_DP * context.resources.displayMetrics.density).toInt()
        val picture = createBitmap(size, size)
        val canvas = Canvas(picture)
        canvas.drawColor(context.getColor(R.color.accent))
        val icon = checkNotNull(context.getDrawable(iconOf(kind)))
        // The system cuts everything off outside of the middle two thirds.
        icon.setBounds(size / 3, size / 3, size * 2 / 3, size * 2 / 3)
        icon.setTint(context.getColor(R.color.on_accent))
        icon.draw(canvas)
        return picture
    }
}

fun iconOf(kind: String) = when (kind) {
    "windows", "macos" -> R.drawable.ic_computer
    else -> R.drawable.ic_phone
}

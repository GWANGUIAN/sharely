package app.sharely.android.send

import android.annotation.SuppressLint
import android.app.PendingIntent
import android.app.StatusBarManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Icon
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import app.sharely.android.R
import app.sharely.android.app

/** "Send clipboard" in the quick settings. */
class ClipboardTile : TileService() {
    override fun onStartListening() {
        qsTile?.apply {
            state = Tile.STATE_INACTIVE // It does something, and is never on.
            label = app.inOwnLanguage.getString(R.string.compose_clipboard)
        }?.updateTile()
    }

    override fun onClick() = if (isLocked) unlockAndRun(::open) else open()

    @SuppressLint("StartActivityAndCollapseDeprecated")
    private fun open() {
        val open = Intent(this, ClipboardActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        if (Build.VERSION.SDK_INT >= 34) {
            val flags = PendingIntent.FLAG_IMMUTABLE
            startActivityAndCollapse(PendingIntent.getActivity(this, 0, open, flags))
        } else {
            @Suppress("DEPRECATION")
            startActivityAndCollapse(open)
        }
    }

    companion object {
        val canAsk get() = Build.VERSION.SDK_INT >= 33

        /** Lets the system ask the person whether to add the tile. */
        fun ask(context: Context) {
            if (!canAsk) return
            context.getSystemService(StatusBarManager::class.java).requestAddTileService(
                ComponentName(context, ClipboardTile::class.java),
                context.app.inOwnLanguage.getString(R.string.compose_clipboard),
                Icon.createWithResource(context, R.drawable.ic_notification),
                context.mainExecutor,
            ) {}
        }
    }
}

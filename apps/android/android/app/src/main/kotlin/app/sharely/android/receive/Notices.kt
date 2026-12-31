package app.sharely.android.receive

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Settings
import android.widget.Toast
import app.sharely.android.App
import app.sharely.android.R
import app.sharely.android.app
import app.sharely.android.engine.ItemRecord
import app.sharely.android.engine.ItemState
import app.sharely.android.engine.Keys
import app.sharely.android.engine.StorageFailed
import app.sharely.android.page.MainActivity
import app.sharely.android.protocol.Content
import app.sharely.android.protocol.Device
import app.sharely.android.protocol.isId
import app.sharely.android.protocol.validOrNull
import app.sharely.android.system.copyableText
import app.sharely.android.system.summaryOf
import app.sharely.android.system.titleOf

private const val ITEMS = "items"
private const val TRANSFERS = "transfers"
private const val PROBLEMS = "problems"

/** One place for received items: only the newest is worth telling about. */
private const val ITEM = 1
const val TRANSFER_NOTICE = 2
private const val PROBLEM = 3

const val EXTRA_ITEM = "app.sharely.android.ITEM"
private const val COPY = "app.sharely.android.COPY"
private const val CANCEL = "app.sharely.android.CANCEL"

/** Everything that Sharely shows outside of its own screens. */
class Notices(private val app: App) {
    private val manager = app.getSystemService(NotificationManager::class.java)
    val areAllowed get() = manager.areNotificationsEnabled()

    /** Copies and announces an item, as `watchArrivals` in packages/features does for the page. */
    fun arrived(item: ItemRecord, devices: List<Device>, showsNotice: Boolean) {
        val preferences = app.preferences
        val text = copyableText(item, app.clientEntries)
        val isCopied = text != null && preferences.autoCopy && app.clipboard.write(text)
        if (!showsNotice) return
        val context = app.inOwnLanguage
        val content = summaryOf(item.content).takeIf { preferences.preview }
        val hint = when {
            isCopied -> context.getString(R.string.item_copied)
            text != null -> context.getString(R.string.notice_tap_to_copy)
            else -> ""
        }
        val builder = builder(context, ITEMS)
            .setContentTitle(context.titleOf(item, devices))
            .setContentText(content ?: hint)
            .setContentIntent(openApp(item.itemId))
            .setAutoCancel(true)
            // Without the content, in case the lock screen shows less.
            .setPublicVersion(
                builder(context, ITEMS).setContentTitle(context.titleOf(item, devices)).build(),
            )
        if (content != null) builder.setStyle(Notification.BigTextStyle().bigText(content))
        if (text != null && !isCopied) {
            val copy = broadcast(COPY, item.itemId)
            builder.addAction(
                Notification.Action.Builder(null, context.getString(R.string.item_copy), copy).build(),
            )
        }
        manager.notify(item.itemId, ITEM, builder.build())
        // After the new one, so that the sound of it is not cut off.
        for (old in manager.activeNotifications) {
            if (old.id == ITEM && old.tag != item.itemId) manager.cancel(old.tag, ITEM)
        }
    }

    /** What the page wants to show. */
    fun show(itemId: String, title: String, body: String) {
        val notice = builder(app.inOwnLanguage, ITEMS)
            .setContentTitle(title)
            .setContentText(body)
            .setContentIntent(openApp(itemId))
            .setAutoCancel(true)
        manager.notify(itemId, ITEM, notice.build())
    }

    fun dismiss(itemId: String) = manager.cancel(itemId, ITEM)

    /** The progress of a file, or what is shown until there is one. */
    fun transfer(item: ItemRecord?): Notification {
        val context = app.inOwnLanguage
        val builder = builder(context, TRANSFERS)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(openApp(null))
            .setContentTitle(context.getString(R.string.phone_transferring))
        val named = item?.content as? Content.Named ?: return builder.build()
        val state = item.state
        val moved = when (state) {
            is ItemState.Uploading -> state.transferred
            is ItemState.Downloading -> state.transferred
            else -> 0
        }
        val percent = (moved * 100 / maxOf(1, named.file.size)).toInt()
        val say = if (item.isReceived) R.string.item_receiving_percent else R.string.item_sending_percent
        return builder
            .setContentTitle(named.name)
            .setContentText(context.getString(say, percent.toString()))
            .setProgress(100, percent, false)
            .addAction(
                Notification.Action.Builder(
                    null,
                    context.getString(R.string.common_cancel),
                    broadcast(CANCEL, item.itemId),
                ).build(),
            )
            .build()
    }

    fun showTransfer(item: ItemRecord?) = manager.notify(TRANSFER_NOTICE, transfer(item))

    /** Automatic sending does not work any more, although the person wants it. */
    fun autoShareStopped() {
        val context = app.inOwnLanguage
        val settings = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)
        val open = PendingIntent.getActivity(app, 0, settings, PendingIntent.FLAG_IMMUTABLE)
        val notice = builder(context, PROBLEMS)
            .setContentTitle(context.getString(R.string.phone_auto_stopped))
            .setContentText(context.getString(R.string.phone_auto_stopped_body))
            .setContentIntent(open)
            .setAutoCancel(true)
        manager.notify(PROBLEM, notice.build())
    }

    fun autoShareWorks() = manager.cancel(PROBLEM)

    private fun builder(context: Context, channel: String): Notification.Builder {
        // Repeated each time, because the language can change.
        val (name, importance) = when (channel) {
            ITEMS -> R.string.phone_channel_items to NotificationManager.IMPORTANCE_HIGH
            TRANSFERS -> R.string.phone_channel_transfers to NotificationManager.IMPORTANCE_LOW
            else -> R.string.phone_channel_problems to NotificationManager.IMPORTANCE_DEFAULT
        }
        manager.createNotificationChannel(
            NotificationChannel(channel, context.getString(name), importance),
        )
        return Notification.Builder(app, channel)
            .setSmallIcon(R.drawable.ic_notification)
            .setColor(app.getColor(R.color.accent))
    }

    private fun openApp(itemId: String?): PendingIntent {
        val open = Intent(app, MainActivity::class.java)
            .setAction(Intent.ACTION_VIEW)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            .putExtra(EXTRA_ITEM, itemId)
        val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        return PendingIntent.getActivity(app, if (itemId == null) 0 else 1, open, flags)
    }

    private fun broadcast(action: String, itemId: String): PendingIntent {
        val intent = Intent(app, NoticeReceiver::class.java)
            .setAction(action)
            .putExtra(EXTRA_ITEM, itemId)
        val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        return PendingIntent.getBroadcast(app, 0, intent, flags)
    }
}

/** The buttons of the notifications. They work without opening the app. */
class NoticeReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val app = context.app
        val itemId = intent.getStringExtra(EXTRA_ITEM)?.takeIf(::isId) ?: return
        when (intent.action) {
            CANCEL -> app.courier.cancel(itemId)
            COPY -> {
                val own = app.inOwnLanguage
                val isCopied = readText(app, itemId)?.let(app.clipboard::write) == true
                val say = if (isCopied) R.string.item_copied else R.string.item_not_copied
                Toast.makeText(app, own.getString(say), Toast.LENGTH_SHORT).show()
                if (isCopied) app.notices.dismiss(itemId)
            }
        }
    }

    private fun readText(app: App, itemId: String): String? = try {
        app.clientEntries.get(Keys.ITEM + itemId)
            ?.let { validOrNull { ItemRecord.read(it) } }
            ?.let { copyableText(it, app.clientEntries) }
    } catch (_: StorageFailed) {
        null
    }
}

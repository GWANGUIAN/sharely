package app.sharely.android

import android.app.Application
import android.content.Context
import app.sharely.android.receive.Notices
import app.sharely.android.send.ShareTargets
import app.sharely.android.storage.Database
import app.sharely.android.storage.Files
import app.sharely.android.storage.Preferences
import app.sharely.android.storage.Secrets
import app.sharely.android.system.Clipboard
import app.sharely.android.system.HttpRelay
import app.sharely.android.system.inLanguageOf

/** The parts that live as long as the process, whoever started it. */
class App : Application() {
    private val database by lazy { Database(this) }
    val clientEntries by lazy { database.store("client") }
    val preferenceEntries by lazy { database.store("preferences") }

    /** What only the native part knows. */
    val ownEntries by lazy { database.store("native") }
    val secrets by lazy { Secrets(database.store("secrets")) }
    val files by lazy { Files(this) }
    val clipboard by lazy { Clipboard(this, ownEntries) }
    val notices by lazy { Notices(this) }
    val shareTargets by lazy { ShareTargets(this) }
    val relay by lazy { HttpRelay(BuildConfig.RELAY, BuildConfig.RELAY_AUDIENCE) }
    val courier by lazy { Courier(this) }

    val preferences get() = Preferences.read(preferenceEntries)
    val inOwnLanguage get() = inLanguageOf(preferences)
}

val Context.app get() = applicationContext as App

package app.sharely.android.send

import android.app.Activity
import android.content.res.ColorStateList
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.WindowInsets
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.core.view.WindowCompat
import app.sharely.android.R
import kotlin.math.roundToInt

/** One line that can be pressed. */
class SheetChoice(val icon: Int?, val label: String, val onChoose: () -> Unit)

/**
 * A small sheet over the app that the person comes from. Made of plain views, so that it is there at
 * once: the page of the app takes much longer to load.
 */
class SendSheet(private val activity: Activity) {
    private val panel = LinearLayout(activity).apply { orientation = LinearLayout.VERTICAL }

    init {
        val scroll = ScrollView(activity).apply {
            addView(panel)
            background = GradientDrawable().apply {
                setColor(activity.getColor(R.color.surface))
                val round = dp(20).toFloat()
                cornerRadii = floatArrayOf(round, round, round, round, 0f, 0f, 0f, 0f)
            }
            clipToOutline = true
            isFocusable = false // Else it scrolls to the first line.
            isClickable = true // So that a press between two lines does not close the sheet.
        }
        val root = FrameLayout(activity).apply {
            setOnClickListener { activity.finish() }
            val place = FrameLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT, Gravity.BOTTOM)
            place.topMargin = dp(64)
            addView(scroll, place)
            setOnApplyWindowInsetsListener { _, insets -> insets.also { pad(it) } }
        }
        // Also behind the bars of the system, as newer versions of Android do anyway.
        WindowCompat.setDecorFitsSystemWindows(activity.window, false)
        activity.setContentView(root)
    }

    @Suppress("DEPRECATION") // The new way needs Android 11.
    private fun pad(insets: WindowInsets) = panel.setPadding(
        insets.systemWindowInsetLeft,
        dp(20),
        insets.systemWindowInsetRight,
        insets.systemWindowInsetBottom + dp(12),
    )

    fun show(title: String, detail: String?, choices: List<SheetChoice>) {
        panel.removeAllViews()
        panel.addView(text(title, 18f, R.color.ink, R.font.plex_semibold).apply { isAccessibilityHeading = true })
        if (!detail.isNullOrBlank()) {
            panel.addView(text(detail, 14f, R.color.muted, R.font.plex_regular).apply { maxLines = 2 })
        }
        panel.addView(View(activity), LinearLayout.LayoutParams(MATCH_PARENT, dp(8)))
        for (choice in choices) panel.addView(line(choice))
        // A reader says where the person is now.
        activity.title = title
    }

    private fun text(value: String, size: Float, color: Int, font: Int) =
        TextView(activity).apply {
            text = value
            setTextSize(TypedValue.COMPLEX_UNIT_SP, size)
            setTextColor(activity.getColor(color))
            typeface = activity.resources.getFont(font)
            includeFontPadding = false
            ellipsize = TextUtils.TruncateAt.END
            setPadding(dp(24), dp(4), dp(24), dp(4))
        }

    private fun line(choice: SheetChoice) = LinearLayout(activity).apply {
        gravity = Gravity.CENTER_VERTICAL
        minimumHeight = dp(56)
        setPadding(dp(24), dp(8), dp(24), dp(8))
        val pressed = ColorStateList.valueOf(activity.getColor(R.color.line))
        background = RippleDrawable(pressed, null, GradientDrawable().apply { setColor(-1) })
        if (choice.icon != null) {
            val icon = ImageView(activity).apply {
                setImageResource(choice.icon)
                imageTintList = ColorStateList.valueOf(activity.getColor(R.color.accent_text))
            }
            addView(icon, LinearLayout.LayoutParams(dp(24), dp(24)).apply { marginEnd = dp(16) })
        }
        addView(text(choice.label, 16f, R.color.ink, R.font.plex_regular).apply { setPadding(0, 0, 0, 0) })
        contentDescription = choice.label
        accessibilityDelegate = ButtonDelegate
        setOnClickListener { choice.onChoose() }
    }

    private fun dp(value: Int) = (value * activity.resources.displayMetrics.density).roundToInt()
}

/** Readers say that the line can be pressed. */
private object ButtonDelegate : View.AccessibilityDelegate() {
    override fun onInitializeAccessibilityNodeInfo(
        host: View,
        info: AccessibilityNodeInfo,
    ) {
        super.onInitializeAccessibilityNodeInfo(host, info)
        info.className = "android.widget.Button"
    }
}

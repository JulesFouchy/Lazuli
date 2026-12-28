package io.github.julesfouchy.lazuli

import android.content.Context
import android.graphics.Color
import android.view.View
import android.webkit.JavascriptInterface
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge

/**
 * The bands behind the status bar and the navigation bar, in the page's colour.
 *
 * The page is kept clear of both, so what shows there is the view behind it.
 * `src/theme.ts` says which colour whenever it changes, and it is remembered
 * here because the bands are on screen before the page is.
 */
class SystemBars(private val activity: ComponentActivity) {
  private val remembered
    get() = activity.getSharedPreferences("system-bars", Context.MODE_PRIVATE)

  /** The bands as they last were. The default is `--bg` of the light theme in `src/styles.css`. */
  fun restore() = show(
    remembered.getInt("colour", Color.parseColor("#c6dafb")),
    remembered.getBoolean("dark", false)
  )

  @JavascriptInterface
  fun paint(colour: String, dark: Boolean) = activity.runOnUiThread {
    val parsed = Color.parseColor(colour)
    remembered.edit().putInt("colour", parsed).putBoolean("dark", dark).apply()
    show(parsed, dark)
  }

  private fun show(colour: Int, dark: Boolean) {
    // Light icons over a dark band and dark ones over a light one. The second
    // colour is for an Android too old to draw dark icons.
    val style =
      if (dark) SystemBarStyle.dark(Color.TRANSPARENT)
      else SystemBarStyle.light(Color.TRANSPARENT, Color.parseColor("#66000000"))
    activity.enableEdgeToEdge(style, style)
    activity.findViewById<View>(android.R.id.content).setBackgroundColor(colour)
  }
}

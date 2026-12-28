package io.github.julesfouchy.lazuli

import android.os.Bundle
import android.os.Environment
import android.view.View
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  /** wry would walk the webview's own history, which the page does not use. */
  override val handleBackNavigation = false

  private val bars = SystemBars(this)

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    bars.restore()
    keepClearOfTheSystemBars()
    if (savedInstanceState == null) clearOldCaptures()
  }

  /** Called before the page is loaded, which is what makes the object visible to it. */
  override fun onWebViewCreate(webView: WebView) {
    // Android stretches the whole page at the end of a scroll, pictures included.
    webView.overScrollMode = View.OVER_SCROLL_NEVER
    webView.addJavascriptInterface(StorageAccess(this), "LazuliStorage")
    webView.addJavascriptInterface(bars, "LazuliBars")
    onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
      override fun handleOnBackPressed() {
        // The page answers whether there was anything to go back from.
        webView.evaluateJavascript("window.lazuliBack ? window.lazuliBack() : false") { wentBack ->
          if (wentBack != "true") moveTaskToBack(true)
        }
      }
    })
  }

  /**
   * Shrink the page to what the status bar, the navigation bar, a cutout and
   * the keyboard leave free.
   *
   * Android 15 draws every app edge to edge whether it asks or not, and which
   * of these a webview reports as `env(safe-area-inset-*)` depends on its
   * version, so the page is never given the space in the first place.
   */
  private fun keepClearOfTheSystemBars() {
    val content = findViewById<View>(android.R.id.content)
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val taken = insets.getInsets(
        WindowInsetsCompat.Type.systemBars() or
          WindowInsetsCompat.Type.displayCutout() or
          WindowInsetsCompat.Type.ime()
      )
      view.setPadding(taken.left, taken.top, taken.right, taken.bottom)
      WindowInsetsCompat.CONSUMED
    }
  }

  /**
   * wry has the camera app write each photo to a file here and never removes
   * it. The project holds its own copy by then, so this one is only space.
   */
  private fun clearOldCaptures() {
    val yesterday = System.currentTimeMillis() - 24 * 60 * 60 * 1000
    getExternalFilesDir(Environment.DIRECTORY_PICTURES)
      ?.listFiles { file -> file.name.startsWith("JPEG_") && file.lastModified() < yesterday }
      ?.forEach { it.delete() }
  }
}

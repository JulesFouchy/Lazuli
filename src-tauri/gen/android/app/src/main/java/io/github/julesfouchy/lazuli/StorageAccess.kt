package io.github.julesfouchy.lazuli

import android.Manifest
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.Settings
import android.webkit.JavascriptInterface

/**
 * Permission to read and write `Documents/Lazuli` as an ordinary folder.
 *
 * Projects live in shared storage so that a syncer, a file manager or a cable
 * can reach them, and since Android 11 an app may only read what *another* app
 * wrote there, a syncer included, with "All files access". It is granted on a
 * settings page rather than in a prompt, so `src/storage-access.ts` asks again
 * when the app comes back instead of being told the answer.
 */
class StorageAccess(private val activity: Activity) {
  @JavascriptInterface
  fun granted(): Boolean =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      Environment.isExternalStorageManager()
    } else {
      activity.checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) ==
        PackageManager.PERMISSION_GRANTED
    }

  @JavascriptInterface
  fun request() = activity.runOnUiThread {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      try {
        activity.startActivity(
          Intent(
            Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
            Uri.parse("package:${activity.packageName}")
          )
        )
      } catch (_: ActivityNotFoundException) {
        // Some phones only have the page listing every app.
        activity.startActivity(Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION))
      }
    } else {
      activity.requestPermissions(
        arrayOf(
          Manifest.permission.READ_EXTERNAL_STORAGE,
          Manifest.permission.WRITE_EXTERNAL_STORAGE
        ),
        0
      )
    }
  }
}

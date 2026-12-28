# Called from the page by name, which the shrinker cannot see. See
# StorageAccess.kt and SystemBars.kt.
-keepclassmembers class io.github.julesfouchy.lazuli.* {
    @android.webkit.JavascriptInterface <methods>;
}

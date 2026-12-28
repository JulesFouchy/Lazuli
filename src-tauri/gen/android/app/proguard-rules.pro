# Called from the page by name, which the shrinker cannot see. See
# StorageAccess.kt.
-keepclassmembers class io.github.julesfouchy.lazuli.StorageAccess {
    @android.webkit.JavascriptInterface <methods>;
}

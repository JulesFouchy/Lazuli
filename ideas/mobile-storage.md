---
summary: What is left to decide about storage on phones: Google Play may refuse "All files access" on Android, and iOS is not built
affects: [src-tauri/src/commands.rs, src-tauri/gen/android/app/src/main/java/io/github/julesfouchy/lazuli/StorageAccess.kt, src/storage-access.ts]
---

# Where a project lives on a phone

A project has to be in a folder a syncer can also reach, so never in the app's private storage. On Android that is `Documents/Lazuli`, opened with the "All files access" permission (`MANAGE_EXTERNAL_STORAGE`), which gives real paths: `std::fs`, `atomic::write`, the trash and the thumbnails are the same code as on a desktop.

## If Google Play refuses the permission

An APK installed directly needs nobody's approval. Play does: the permission is for file managers, backup, anti-virus and "document management" apps, granted after a declaration saying why the Storage Access Framework is not enough. Access to *media* files is listed as an invalid use, so the case to make is that a project is a folder of documents shared with other apps. Nothing published says whether a journal qualifies. Submit the declaration well before counting on a Play release.

The alternative is the Storage Access Framework: the user picks a folder and the app gets a `content://` tree instead of a path. It would mean:

- A storage layer under `store`, `atomic`, `trashcan`, `thumbs`, `authors` and `conflicts`, none of which could keep using `std::fs`.
- Polling instead of `notify`, and a protocol handler of our own to show pictures.
- A folder listing becoming a round trip into another process. Measure a scan of a few hundred entries before committing to it.
- A folder picker from a third-party plugin (`tauri-plugin-android-fs`, `tauri-plugin-scoped-storage`): `tauri-plugin-dialog` has none on mobile.

Projects would not have to move: they are ordinary folders in `Documents/Lazuli`, which the user would pick once.

## iOS

An app can ask for a *folder* through the document picker and keep a security-scoped bookmark to it, which covers iCloud Drive, and Dropbox, Google Drive and OneDrive through their Files providers. Once access is started the folder is a real path, so the core works unchanged. The picking and the bookmark are Swift of our own: `tauri-plugin-dialog` has neither.

- iCloud Drive is the reliable one. Third-party providers can hand over placeholders for files not yet downloaded, which read as an empty or missing picture until something asks for the contents; coordinated reads (`NSFileCoordinator`) are how a file is made to arrive.
- Whether `notify` sees changes a provider writes is unknown. Coming back to the app rescans either way.

Not built because the testers are on Android. A build does not need a Mac of our own, GitHub's macOS runners do it, but putting it on anybody's iPhone needs the paid Apple Developer Program (TestFlight, then the App Store), and finding out why something fails on an iPhone is slow without a Mac.

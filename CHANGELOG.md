# Changelog

What changed in each release, for the person using Lazuli rather than the person building it.

Each version's section becomes the release notes verbatim, so write it before cutting the release — `scripts/release.mjs` refuses a version that has no section here, or one whose heading still says "unreleased". Headings are `## <version> — <date>`.

## 0.5.2 — unreleased

- **A cover whose picture is gone no longer shows as a broken image.** When the file was deleted from outside Lazuli, or a syncer has not brought it yet, the project is shown without a cover, in its banner and on the launch screen. The cover comes back by itself if the picture does.

## 0.5.1 — 2026-12-31

- **On Android, the pictures in your projects no longer show up in the phone's gallery.** They could appear there as duplicates of your own photos, and deleting one removed it from its entry. A photo taken from inside Lazuli is therefore found in Lazuli, not in the gallery.

## 0.5.0 — 2026-12-29

- **Lazuli is on Android.** Download the `.apk` below and open it on the phone, which asks you to allow the install. Your projects are in `Documents/Lazuli`, where any app that syncs a folder can keep them in step with a computer. A phone does not update Lazuli by itself: install the next `.apk` over this one, and everything stays.
- **What you delete stays in the project, and Undo works on a Mac.** Deleting an entry, an image or a whole project used to hand it to the system Recycle Bin, which macOS will not let anything read back — so on a Mac the app could only tell you to go and find it in the Trash yourself. Deletions now move into a `.lazuli-trash/` folder instead: inside the project for an entry or an image, and beside your projects for a whole one. Undo works the same way on all three platforms, what you deleted is sitting in the folder where you can see it, and after thirty days it is passed on to the Recycle Bin — Lazuli still throws nothing away itself.
- Deleting no longer fails because something else has the file open. The move is a rename now, which nothing can refuse the way the Recycle Bin could.
- **Entries record who wrote them, and say so once more than one person has.** A project kept somewhere two people can both write to — a shared folder, or a repository — now shows a name and a small round picture beside the date on each entry. A journal you keep by yourself looks exactly as it did: they appear only when a project has more than one author. Entries written before this are left as they are rather than being claimed for anyone.
- **Settings is where you set your name and picture**, beside the theme and the language. Both are yours rather than any project's — they are copied into each project you write in, so whoever else opens it sees who wrote what, and nothing of yours has to leave your machine for them to. Your name starts as your account name here.
- **Your name and picture no longer vanish.** Two things erased them. Any older version of Lazuli that saved its settings wrote back only the settings it knew, which took your name and picture with it — so running an older copy beside a newer one kept wiping them. And when the settings file could not be read for a moment, the app took it for a blank file and saved the blankness back. Who you are now lives in a file of its own that no older version knows about, a file that cannot be read is left exactly as it is, and the same goes for your list of projects.
- **A newer version's changes survive an older one editing the same project.** Every file Lazuli rewrites — a project, an entry, an author, the trash, your project list — now keeps whatever it does not recognise, so a project shared between people on different versions no longer loses what the newer one wrote each time the older one saves.
- **Your name can differ in one project.** Open Settings while the project is on screen, and set what you are called there; leave it empty and your own name shows, and renaming yourself later reaches every project you have not overridden.
- **Your other devices know you are you.** The first time a device opens a project whose authors it has not met, it asks which of them is you. Choose yourself and that device writes under your name and picture from then on, so an entry written on one computer and one written on another are by the same person rather than by two people who happen to share a name. If two of your devices already show as two people, "One of these authors is also me" in Settings joins them.
- **Keep a project in Dropbox, OneDrive, iCloud, Drive for Desktop, Syncthing or git, and share it that way.** Lazuli does not sync anything itself; everything above is what makes it safe to let something else do it. The README says how.
- **An entry that came back from a merge in two versions says so, instead of disappearing.** Conflict markers in an `entry.md` made the file unreadable, and Lazuli quietly left that entry off the timeline — nothing was lost on disk, and nothing told you. Such an entry now sits on its own day with both versions side by side and a button under each; the one you do not keep goes to the project's trash rather than away. The second copy a folder syncer leaves beside an entry, rather than touching it, is offered the same way — whichever syncer it was, Syncthing, Dropbox, OneDrive, iCloud or another, since each names its copy differently. Nothing is ever merged for you: two versions of a sentence is a question only you can answer.
- **A long timeline of real photographs scrolls properly.** Cards and the image picker were decoding full-resolution pictures to draw them at a fraction of the size. Lazuli now keeps a small copy of each picture beside the project, in `.lazuli-thumbs/`, and shows that instead — about a tenth of the bytes on a real project. They are built in the background the first time you open a project and as each new picture is added, and a card falls back to the full-size picture until its copy is there. The viewer and the entry editor still show the original, because that is the one you opened them to look at.
- **Lazuli speaks French.** It follows the language of your system, and Settings has a choice between the two.
- **Drag the entries of a day into the order you want.** Press on a card that shares its day with another and move it up or down. The order is saved in the entries themselves, so it follows the project everywhere. An entry you move to another date goes to the end of that day.
- **Today sits at the top of the timeline**, as a card with the date and the New entry button. Click anywhere on it to write today's entry; closing the form without a note or a picture adds nothing. Until 5am it is still the day before, as it is for the entries themselves.
- **Bold, italic, code and strikethrough have shortcuts**: Ctrl+B, Ctrl+I, Ctrl+E and Ctrl+Shift+X, on the selection or the word the caret is in, in every field that takes Markdown. The same shortcut takes it off again.
- **A project starts with its first entry.** There is no start date to set any more, so Day 1 is always the day of the earliest entry, and in a project whose start date was another day the day numbers shift to match. Lazuli 0.4.0 and older cannot open a project created from this version on.
- **The banner no longer carries the project's details.** The start date and the number of entries are gone from it, and with them the small text that was hard to read over a photograph.
- **Tabs are gone.** The projects list is one list again. Projects you had filed under other tabs follow those of the first one, in the same order, and none is lost.
- **Deleted items show their pictures**, not only their names: a deleted image, or the chosen image of a deleted entry.
- "Add project…" is now "Import project". It does the same thing: the project appears in the list and its folder stays where it is.
- **The timeline always runs newest first.** The button that reversed it is gone.
- An entry with no note no longer says so: a picture alone is an entry.
- Appearance is now Settings, an icon in the corner of the banner.
- **The dark backgrounds on offer are easier to tell apart**: each dot is shown in the lighter colour that background gives the cards.
- **Zoom as far as you like in the viewer**, with Ctrl and the wheel or a pinch on a trackpad. A click still zooms in and out as before.
- Right-click menus say what each choice does under its name, rather than in a tooltip.
- **A note that could not be saved is tried again**, every few seconds while the entry is open and once more as you close it. It used to wait for you to type something else. Enter keeps the entry open until its note is saved, so the words are not lost; Escape still closes it.
- An error message goes by itself once what it was about works again, and failing twice shows it once.
- **Swiping sideways goes back and forward on a touch screen**, as it does on a trackpad: right to leave the entry or the project you are in, left to return to it.
- The message after a delete says only "Deleted", with its Undo button.
- A project with no entries no longer says so: the New entry card is enough.
- **Rename a project or change its cover from the projects list**, by right-clicking it, or with a long press on a phone. Both are also at the top of Settings while a project is open.
- **Undo works after choosing between two versions of an entry**, with the button in the message or with Ctrl+Z. Both versions come back, and the question with them.
- Delete is always red in the menu on a phone, where there is no hover to show it.
- The Undo message stays on screen for fifteen seconds on a phone, rather than six.
- **"Restore deleted items" brings back what you deleted**. It is on a project's right-click menu in the projects list and at the bottom of its Settings. It lists the entries, the pictures and the versions of an entry you did not keep that can still be put back.
- **A deleted project can be restored** long after its Undo message has gone, from the bottom of Settings on the projects list. After thirty days it goes to the Recycle Bin, or for good on a phone.
- **One failure no longer stops every project from opening.** On a phone, an operation cut short while Lazuli was in the background could leave every project answering "Could not open that folder: … opening lock was poisoned" until the app was restarted.
- A message about something that went wrong inside Lazuli now says where, and the same line is kept in `panics.log` in Lazuli's own settings folder.
- **Select some text and a bar of buttons comes up over it**: bold, italic, strikethrough, title, list and code, in every field that takes Markdown. A project's name is one line, so it has no title or list. A button that is lit takes its format off again. On a phone the bar is under the text, because the phone puts its own Cut and Copy above.
- **Lazuli opens in its light theme** until you choose another. If you never touched the theme, yours changes too: Dark is in Settings.
- **Settings asks for your name and picture only when one of your projects has entries by more than one person.** Nobody sees them before that.
- **On a phone, Enter starts a new line in a note.** It used to close the entry. Back, or a tap outside, closes it and keeps what you wrote.
- **A button to finish an entry**, beside its date: "Create entry" for a new one, "Update entry" for one you reopened. An entry can be created empty that way, to fill in later. It closes the form; what you type is still saved as you go.
- On a phone, Create project is available from the first letter of the name, and Enter creates the project the first time you press it.
- **A button to choose an image file**, in an entry and for a cover. Dropping an image and pasting one work as before.
- On Android, the bands behind the status and navigation bars follow the theme.
- Clicking the cover beside a project's name opens the covers, rather than putting the cursor in the name.
- Fewer words on screen: the reminders of Markdown's syntax, the instructions under the images and their count are gone, and the projects list shows names without their folders.
- The New project form no longer tells you to give a name, or which folder it is about to create. It speaks up only when something is in the way.
- On a phone, the menu a long press opens is aligned to the left, and New project sits in the middle of the screen.
- A long folder path in an error message no longer runs out of its box.
- **Swipe a message away on a phone**, to the left or to the right, rather than waiting for it to go. Let go before it has moved far and it slides back.
- **Cut, copy and paste entries**, by right-clicking a card, or with a long press on a phone. Paste is there on a card and anywhere around them, in the same project to duplicate an entry or in another one to bring it there. It keeps its date, its note, all its pictures and who wrote it, and Undo takes the paste back.
- **Copy a picture from one entry to another, or to a cover**: Copy is on its menu under Image and among the covers, and Paste is on the menu there too. Ctrl+V works as well.
- The sample of a date and buttons under Accent is gone from Settings, and the colour you mixed yourself sits in the middle of its ring.
- Among the deleted items, an entry with no note shows its date alone.
- Adding a picture, undoing something or restoring a deleted item no longer brings up a message to say so: the result is there to see.
- **A new line in a list starts with its own dash**, or the next number. On an item you have left empty, it ends the list instead.
- **Swiping between pictures on a phone slides them side by side**, the next one following your finger, instead of jumping to it when you let go.
- **Going back no longer gets stuck.** Closing Settings and going back again could reopen it, over and over, after Lazuli had been closed with an empty new entry on screen.
- An empty note and an empty projects list no longer have words in them, and the button giving Lazuli access to its folder is centred on Android.

## 0.4.0 — 2026-09-22

- **Take the picture with your camera, from inside the entry.** "Take a photo…" sits under the images in the entry editor and in the cover picker: press it and the preview takes the grid's place, press Take photo and the shot is saved into the entry and chosen. The preview is a mirror, like a mirror is, and the picture you keep is the one you saw. A machine with more than one camera gets a button to switch between them.
- **Your projects stay in the order you put them in, and you drag them into it.** The launch screen no longer reshuffles itself: opening a project leaves it exactly where it is, and dragging a row up or down the list is what moves it. The list is no longer capped at twelve either — nothing falls off the bottom because you added a thirteenth.
- **Tabs, for filing projects into groups of your own.** The list starts under one tab called Projects; hover the strip above it and a `+` appears to add more — Wip and Done, say, or one per part of your life. Drag a project onto a tab to file it there. Right-click a tab to rename or delete it, and drag it along the strip to reorder. Deleting a tab keeps every project in it, handing them back to the first tab, and Undo puts the tab back as it was. Nothing on disk moves: a tab is filing and nothing else. With a single tab the screen looks exactly as it did.
- A picture with transparency in it no longer shows the timeline through itself in the viewer. It is laid on black now, and only where the picture is — the rest of the window stays the dimmed page it was.

## 0.3.0 — 2026-09-16

- **Notes and project names take Markdown.** `**bold**`, `*italic*`, `` `code` ``, `~~struck~~`, `#` headings and `-` or `1.` lists, on the timeline and in the viewer. Nested lists, links, tables and quotes are not in: a day's note is a sentence and sometimes a short list.
- **Every field that holds Markdown shows it working as you type it** — the note, the project's name in its banner, and the name in the New project dialog. The `*` and the `#` stay where you put them, dimmed, and the text they mark is already bold, italic or a heading: the way a Markdown file looks in an editor rather than a preview beside one. A card and the viewer show it finished, markers gone. The name in the banner does both: formatted until you click into it, the Markdown itself while you are in it. Double-clicking a word selects the word and not the markers around it.
- **Which end of the timeline a project opens on is now the project's own.** Newest first or oldest first is stored beside the project rather than on the machine, so a hundred-day challenge can be read from day one while a work journal opens on what happened last, and each stays as you left it. Everything reads newest first to begin with, which is what every project showed before.
- **Ctrl+; shows the spelling suggestions for the word you are in**, without reaching for the right mouse button.
- **A project's folder is named after what its name reads as**, not after how it is written: a project called `**Test** Test` lives in `Test Test`. Renaming it follows the folder the same way, when the folder was named after the project to begin with. Folders you named yourself are still left where they are.
- **Clicking a card opens its editor. Clicking its picture opens the viewer.** Anywhere else on the card — the date's row, the sentence, the space around the picture — is the editor now, which is the half of a card you came back to change. The pencil is gone, and so are Ctrl+click and Shift+click, which were shortcuts to something a plain click does.
- **Pasting a copied path adds the image it points at.** Explorer's "Copy as path" puts text on the clipboard and no file, so it used to paste the path into the note.
- **The light theme's blue is deeper, and the accent is brighter.** If you have chosen your own background or accent, yours is kept.
- **The custom colour in Appearance stays yours.** It keeps what you mixed when you step over to a preset to compare the two, it comes back the next time you open the app, and clicking it both puts it back in use and opens the picker on it. One swatch is ringed at a time, even when what you mixed is a colour the palette also has.
- **Typing a project name survives the app saving.** A rescan landing mid-word used to take the field away, along with whatever was in it and any Windows emoji picker open over it.
- Going forward to a project you have since deleted does nothing, rather than reporting an error about a folder you threw away yourself.
- Leaving a project for the Recent list stays on the Recent list. Editing a file in that project's folder from outside the app used to put the project back on screen a moment later.
- **The video export is gone for now, and will come back.** It could not be reached from the UI and had never worked end to end; the version that returns will be rendered by a tool of its own. Nothing in your projects changes — an entry was always a date, a sentence and a picture, which is all a frame needs.
- **The title bar comes down whenever you reach the top edge.** On a window that opened maximised it often did not come at all, and where it did it stopped beside the scrollbar instead of passing over it. The strip that summons it is wider, so it no longer competes with the pixels Windows keeps for resizing, and the bar itself is the three buttons and nothing else — the name and the icon were repeating what the window already says.
- Bold is properly bold and italic is a real italic. The app bundled two weights of its typeface and no italic at all, so `**bold**` in a project's name — already a heading, already heavy — changed nothing, and `*italic*` was an upright letter the browser sheared. It now bundles the whole weight range, and the drawn italic alongside it.

## 0.2.0 — 2026-09-16

**Lapis is now Lazuli.** The same app and the same stone — *lapis* just sounds like something unfortunate in French.

Three things to know, all one-time:

- **Uninstall the old Lapis yourself.** Windows treats Lazuli as a separate app, so it installs alongside rather than over, and you will see both in Add/Remove Programs. Removing Lapis there takes nothing with it — your projects are folders on your own disk and were never inside the app.
- **Your theme, accent and background go back to their defaults**, because the window's stored settings move with the app's name. Set them again in Appearance.
- **Each project's `lapis.yaml` becomes `lazuli.yaml`** the first time you open it. Folders from even older versions still work too; nothing is lost, and nothing needs doing.

## 0.1.2 — 2026-09-16

- Updates no longer close Lapis. Before, a new version was installed as you closed the app, and if you opened Lapis again in the few seconds that took, the installer shut it straight back down. Now the download waits on disk and is applied at the start of your next launch, before the window appears — that one launch takes a moment longer, and nothing else changes.
- Lapis draws its own title bar. It stays hidden until the pointer reaches the top edge, then slides down over the page — so at rest it costs no height, and going straight to the top-right corner still lands on Close.
- Pasting an image file copied from Explorer imports it. It kept failing because the paste listener sat on an element that never had focus.
- The colour wells in Appearance no longer close the OS picker the moment you start dragging in it.
- Error messages stay on screen until you click them, instead of vanishing while you read.
- "Open folder…" is now "Add project…": it puts the folder at the top of Recent and leaves you on the launch screen, rather than opening it.

## 0.1.1 — 2026-09-16

- **F11** puts Lapis fullscreen, and takes it back out. It works from anywhere — the timeline, an open entry, the image viewer.

## 0.1.0 — 2026-09-16

First release.

- A project is a folder on disk: `lapis.yaml`, a `cover/` folder, and one folder per entry holding an `entry.md` and every image tried for it. Editing any of it by hand works, and the app follows along while you watch.
- A timeline of entries, where the gaps between them are named as plainly as the entries themselves. Click any date to flip the whole page between real dates and day numbers.
- A journal day runs 05:00 → 04:59, so an entry written after midnight belongs to the evening it came from.
- Nothing is deleted or overwritten on your behalf. Deletes go to the Recycle Bin and Ctrl+Z takes them back; a filename clash keeps both files.
- Light and dark, a choice of background, and a choice of accent.
- Lapis keeps itself up to date. It looks for a new version shortly after starting, downloads it quietly if there is one, and installs it as you close the app — so the next time you open Lapis, it is the new one. You are never asked and never interrupted, and nothing else ever leaves your machine.

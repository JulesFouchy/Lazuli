![](assets/banner.png)

# Lazuli

**One picture a day, until the project is done.**

A local-first journal for a long project. One picture and one sentence for each day you worked on it, shown as a timeline where the gaps between entries are named as plainly as the entries themselves.

A one-second-per-entry summary video is planned and not yet built — see [ideas/video-export.md](ideas/video-export.md) for what it is waiting on.

## Local-first

A project is a folder of plain files. No database, no app-owned store, nothing to export from.

```
<project>/
  lazuli.yaml               name, chosen cover, how it is read
  cover/                    every cover image ever added
  entries/
    <uuid>/
      entry.md              YAML frontmatter + the sentence
      IMG_4821.jpg          every image tried for this entry
      IMG_4822.jpg
  authors/
    <uuid>/
      profile.yaml          a name and picture for whoever has written here
      face.jpg
  .lazuli-thumbs/           small copies of every picture, for the timeline
  .lazuli-trash/            what you deleted, for thirty days
```

Open the folder in an editor, a git repo, or Explorer and it still makes sense. Edit an `entry.md` by hand and the app picks the change up while you watch.

An entry that comes back from a merge in two versions says so on its card, with both versions and a button under each — nothing is merged for you, and the version you do not keep goes to `.lazuli-trash/`. An entry records who wrote it, and a card shows that name and picture only once a project has more than one author — put a project somewhere two people can both write to and the timeline says who did what; keep it to yourself and nothing changes. Your own name and picture are in Settings once one of your projects has entries by more than one person, and are copied into each project you write in so that whoever opens it can see them.

Nothing is thrown away on your behalf: every image you tried for an entry stays in its folder, the app just records which one is chosen. Deleting is always something you did, and Ctrl+Z takes it back — what you delete moves into `.lazuli-trash/` inside the project, where it stays for thirty days before being passed on to the Recycle Bin. Until then "Restore deleted items", on a project's right-click menu and in its Settings, puts it back, on any machine the folder reaches.

## Syncing, and sharing

Lazuli does not sync anything itself. A project is a folder, so it goes wherever a folder can go: put it somewhere that keeps folders in step, and every device and every person that folder reaches has the project.

- **Your own computers:** Dropbox, OneDrive, iCloud Drive, Google Drive for Desktop or Syncthing. Put the project folder inside the synced folder and open it from there with **Import project**.
- **Other people:** a shared folder in any of those, or a git repository. A journal kept in the repository of the project it is about is the natural case — commit and pull it like any other file. Commit `.lazuli-thumbs/` and `.lazuli-trash/` too: the trash is how another checkout learns that an entry was deleted.
- **An Android phone:** projects are in `Documents/Lazuli`, which any syncer that writes to a folder can keep in step — Syncthing or FolderSync, say. It is not released yet.

What Lazuli does is stay correct while something else moves the files:

- Two devices adding entries never collide, because an entry folder is a UUID.
- Every write lands whole, so a syncer never picks up half a file.
- A deletion is a move into `.lazuli-trash/`, so it travels like any other change, and can be restored from any device for thirty days.
- An entry edited in two places comes back as a card offering both versions, whether the syncer left a second file beside it — Syncthing, Dropbox, OneDrive and iCloud all do, each with its own naming — or git left conflict markers inside it. Nothing is merged for you.

Your name and picture travel with the project: they are copied into its `authors/` folder when you write in it. Nothing carries *who you are* between your own devices, so the first time a device opens a project whose authors it does not know, it asks **which of these is you** — choose yourself and that device writes under the same name and picture from then on. If two of your devices show as two people anyway, open Settings on one of them, with the project on screen, and choose **One of these authors is also me**. You can also be called something different in one project, the way you can on one Discord server: open Settings while that project is on screen.

Lazuli once synced through Google Drive itself; it was taken out because receiving a project somebody else shared cannot work on the permission Google grants without an annual security audit. [ideas/rejected/syncing-through-google-drive.md](ideas/rejected/syncing-through-google-drive.md) has the details, and what would bring it back.

## The 5am rule

A journal day runs from **05:00 to 04:59 the next morning**. Add an entry on July 11 at 01:00 and it is dated July 10 — you were still up working on the 10th. Sleep, wake, add another, and that one is July 11.

The rule decides what a new entry is dated. After that the date is the entry's own: it sits in `entry.md` as a plain day, and you can change it to any other day. An entry has no time — `created:` records when you wrote it, only so that two entries on the same day keep the order you wrote them in. Drag one of them up or down to change that order, which is then kept as an `order:` in each entry of that day.

Clicking any date flips every date on the page between `Sep 15, 2026` and `Day 39`. Day 1 is the day of the project's first entry: a project has no start date of its own, so writing an earlier entry is what moves it back.

## Running it

```
npm install
npm run tauri dev
```

`lazuli <folder>` opens straight into a project. New projects default into [`projects/`](projects/).

## Development

```
cargo test -j 1                              # in src-tauri/
cargo clippy -j 1 --all-targets -- -D warnings
npx tsc --noEmit
node scripts/make-fixture.mjs   # a throwaway project, in the temp folder
node scripts/make-icon.mjs icon.png 1024 && npx tauri icon icon.png
node scripts/make-icon.mjs src-tauri/icons/256x256.png 256   # tauri icon skips this one
node scripts/make-banner.mjs assets/banner.png 1280 640
```

Always single-job: parallel builds exhaust the Windows page file. See [CLAUDE.md](CLAUDE.md) for the invariants worth knowing before changing anything.

**Nothing runs in CI on a push.** Those three commands are the whole check, and running them here costs nothing where a private repository's Actions minutes do not. A release runs them once on Linux before it fans out to four runners.

### Keeping releases from starting cold

Actions caches are readable only from the ref that wrote them and from the default branch. The release workflow runs on tags, so each release writes its caches onto its own tag where the next release cannot reach them. [`warm-cache.yml`](.github/workflows/warm-cache.yml) puts the same caches on `main`, where every tag run can read them — run it by hand from the Actions tab, **with `main` selected**.

Worth running after anything that changes `Cargo.lock`, when `rustc` goes up a stable release, and if more than a week has passed since the last release — GitHub deletes a cache that has not been read for seven days, and each release that restores one resets that clock.

## Releasing

Write the `## 0.2.0` section in [CHANGELOG.md](CHANGELOG.md) first — it becomes the release notes. Then:

```
node scripts/release.mjs 0.2.0
```

That is the whole thing. It refuses to start if you are not on `main`, if any of the files that hold the version has uncommitted changes, if the tag exists, or if the CHANGELOG has nothing to say; otherwise it sets the version in all three manifests, commits exactly those files, tags and pushes. Everything else uncommitted in the tree is left alone and stays out of the release. `--dry-run` prints what it would do.

Everything after that is unattended. [`.github/workflows/release.yml`](.github/workflows/release.yml) builds for Windows, macOS (Apple Silicon and Intel) and Linux, signs each installer with the updater key, uploads them to the public [`lazuli-releases`](https://github.com/JulesFouchy/lazuli-releases) repo as a draft, and publishes that draft once all four have landed. About fifteen minutes.

The draft matters: the updater reads `latest.json` from the *latest published* release, so publishing early would offer everyone an update while three of the four installers were still building.

Once it publishes, every install picks the new version up on its own: downloaded quietly in the background during a session, applied between sessions, never with a prompt. On Windows it is applied at the start of the next launch, before the window appears, because a running executable cannot be replaced and doing it at close raced with the user reopening the app; on macOS and Linux the files are swapped in place as the window closes. Either way the version changes only between sessions.

### What the repository needs, once

Five secrets on this repo, under Settings → Secrets and variables → Actions:

| Secret | What |
| --- | --- |
| `RELEASES_TOKEN` | A fine-grained PAT scoped to `lazuli-releases` with **Contents: read and write**. The workflow's own token cannot write to another repository. |
| `TAURI_SIGNING_PRIVATE_KEY` | The contents of `~/.tauri/lazuli.key`. |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | Empty, as the key was generated without one. The secret still has to exist. |
| `ANDROID_KEYSTORE_BASE64` | `~/.tauri/lazuli-android.jks`, in base64. |
| `ANDROID_KEYSTORE_PASSWORD` | The contents of `~/.tauri/lazuli-android.password`. |

**Back up `~/.tauri/lazuli.key` somewhere that is not this machine.** It is the only thing that can sign an update Lazuli will accept. Lose it and every existing install is stranded on its current version for good — there is no recovery, only asking each user to download and reinstall by hand. The matching public key is in [`src-tauri/tauri.conf.json`](src-tauri/tauri.conf.json), baked into every build, and changing it is exactly the break just described.

**Back up `~/.tauri/lazuli-android.jks` and its password the same way.** Android installs an update only over an app signed with the same key, so losing it means everybody uninstalls and starts again. Their projects survive that; the order of their list and their settings do not.

### An APK for Android

`gh workflow run Android`, then download the artifact: a signed release APK. It is not part of a release yet.

## Why "Lazuli"

- it's pretty (both the sonorities of the name, and the gem)
- short and memorable
- gives a good idea for the logo and overall theme / artistic direction
- reference to Obsidian, which is a software I really like, and we share some philosophy : local-first, "note taking" app
- minecraft origin: the idea for Lazuli emerged when i was coding a minecraft mod, and I added the exact same timeline inside minecraft, and enjoyed it so much i wanted to make samilar timelines for all my projects not only my minecraft world, and so I made Lazuli
- I love cakes, so I don't mind the Indonesian lapis cake

**It means layer.** In Indonesian, *lapis* is a layer; *kue lapis* is the layer cake. A journal is exactly that: days laid down one on top of the last, and readable afterwards precisely because none of them was flattened into the others. That was the idea the name was chosen for, and it was a small surprise to find it already inside the word.

**It was Lapis first.** Until enough French speakers pointed out that *lapis* lands on *la pisse*. Lazuli is the half that survives being said aloud — and it is the same stone either way, so the reasons above are the reasons this is called Lazuli. The layer is still in there: lapis lazuli keeps the whole name, and only the app dropped half of it.

**It started in Minecraft.** The first version of this timeline was a mod: a dated picture for each session in one world. It worked well enough that it became obvious every long project deserved the same thing, not just that world. Lapis lazuli is a Minecraft ore, so the name carries where it came from.

**It nods to [Obsidian](https://obsidian.md).** Another app named for a stone, and one this shares a position with: your notes are plain files in a folder you own, the app is a way of reading them, and it can be uninstalled without taking anything with it.

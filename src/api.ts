// Typed wrappers over the Rust command surface.
//
// The shapes here mirror `src-tauri/src/model.rs`. Rust derives the journal
// date and day number, so the UI never recomputes the 5am rule.

import { convertFileSrc, invoke } from "@tauri-apps/api/core";

import { plainText } from "./markdown";
import { HAS_RAW_IPC } from "./platform";

export interface ProjectMeta {
  name: string;
  /** Filename within `cover/`, or null. */
  cover: string | null;
  /** How this project's dates are read. A property of the project, not of the machine. */
  date_format: DateFormat;
}

/** `Sep 05, 2026`, or `Day 39`. */
export type DateFormat = "real" | "day";

export interface Entry {
  /** The entry folder's name. Stable across date edits. */
  id: string;
  text: string;
  /** The chosen image, or null when none is set or the file has gone. */
  image: string | null;
  /** Every image in the entry folder, sorted. */
  images: string[];
  /**
   * `YYYY-MM-DD`: the day the entry is about, and the only date it has.
   *
   * An entry records no time. Rust keeps a `created` stamp in the file to order
   * entries that share a day, and deliberately does not send it here.
   */
  journal_date: string;
  day_number: number;
  /**
   * Who wrote it, as an author id to look up in the project's `authors`.
   *
   * Null for an entry from before authors were recorded. Shown only when a
   * project's entries are by more than one author, so a solo journal reads as it
   * always has.
   */
  author: string | null;
  /**
   * Set when the entry arrived in more than one version and one has to be
   * chosen. Null for every ordinary entry, which is nearly all of them.
   */
  conflict: Conflict | null;
}

/** One version of an entry that arrived in more than one. */
export interface ConflictVersion {
  /** Where this one came from, in words: "Yours", "Theirs", or a filename. */
  label: string;
  text: string;
  /** The day it claims, or null when it does not parse on its own. */
  date: string | null;
  image: string | null;
}

export interface Conflict {
  /** `markers` for a merge's leftovers, `sidecar` for a syncer's second file. */
  kind: "markers" | "sidecar";
  /** The versions to choose between, the file's own first. */
  versions: ConflictVersion[];
}

/**
 * Settle a conflicted entry by keeping the version at `version`.
 *
 * The losers go to the project's trash rather than being removed.
 */
export const resolveConflict = (id: string, version: number) =>
  invoke<void>("resolve_conflict", { id, version });

/** What a project records about one of its authors. */
export interface AuthorProfile {
  name: string;
  /** Picture filename, beside the record in `authors/<id>/`. */
  avatar: string | null;
  /** Accounts an older, Drive-syncing build recorded. Read by nothing. */
  accounts: string[];
  /** What to call them in this project, when that differs from `name`. */
  display_name: string | null;
}

/** This user's own profile, as the avatar button and its dialog show it. */
export interface MyProfile {
  name: string;
  /** A `data:` URL, or null when they have not chosen a picture. */
  avatar: string | null;
}

export const myProfile = () => invoke<MyProfile>("my_profile");

export const setMyName = (name: string) =>
  invoke<MyProfile>("set_my_name", { name });

export const setMyAvatar = (filename: string, bytes: Uint8Array) =>
  invoke<MyProfile>("set_my_avatar", {
    filename,
    bytes: Array.from(bytes),
  });

export const clearMyAvatar = () => invoke<MyProfile>("clear_my_avatar");

/**
 * Set, or clear, what you are called in the open project alone.
 *
 * The Discord model: your name is yours everywhere until you decide it is not,
 * and then only here.
 */
export const setMyNameHere = (name: string | null) =>
  invoke<void>("set_my_name_here", { name });

/** What you are called in the open project, when that differs from your name. */
export const myNameHere = () => invoke<string | null>("my_name_here");

/**
 * Authors in the open project this device might be, by id.
 *
 * Nothing carries who you are from one device to the next, so a device that
 * opens a project it has not written in yet asks. Empty when there is nothing
 * to ask.
 */
export const unclaimedAuthors = () => invoke<string[]>("unclaimed_authors");

/** Every author in the open project but you, by id, asked about before or not. */
export const otherAuthors = () => invoke<string[]>("other_authors");

/** Whether any project on the list has entries by more than one person. */
export const hasSharedProject = () => invoke<boolean>("has_shared_project");

/**
 * Say which author in the open project is you, or `null` for none of them.
 *
 * Choosing one adopts it whole, name and picture included. Everyone else in
 * `offered` is remembered as somebody else and not asked about again.
 */
export const claimAuthor = (me: string | null, offered: string[]) =>
  invoke<MyProfile>("claim_author", { me, offered });

export interface Project {
  root: string;
  meta: ProjectMeta;
  /** Oldest first. */
  entries: Entry[];
  cover_images: string[];
  /**
   * Every author with a record here, by id. Not all of them need have an entry
   * on the timeline.
   */
  authors: Record<string, AuthorProfile>;
  /** Whether the entries are by more than one person. */
  several_authors: boolean;
}

/** A project as the launch screen lists it, without opening it. */
export interface ListedProject {
  name: string;
  path: string;
  /** Filename within the project's `cover/`, when one is chosen. */
  cover: string | null;
}

export interface UndoOutcome {
  /** Something to say that the page does not show by itself. */
  message: string | null;
  more: boolean;
}

export const openProject = (path: string) =>
  invoke<Project>("open_project", { path });

export interface NewProjectTarget {
  /** The folder that would be created: `parent` plus the project's `folderName`. */
  path: string;
  /** Why that folder cannot be used, or null when it can. */
  problem: string | null;
}

/**
 * What a project called `name` should have as its folder.
 *
 * A name is Markdown, and a folder should be called what the name *reads* as:
 * `**Test** Test` belongs in `Test Test`, not in a folder with the asterisks
 * still in it. Rust cannot work this out — it knows nothing about Markdown — so
 * every command that touches the folder is told, and it is worked out here
 * rather than at each call so that none of them can forget.
 *
 * Rust still sanitises whatever it is given for the filesystem.
 */
const folderName = (name: string): string => plainText(name);

/** Preview the folder a new project would land in, without creating anything. */
export const newProjectTarget = (parent: string, name: string) =>
  invoke<NewProjectTarget>("new_project_target", {
    parent,
    folder: folderName(name),
  });

/** Create a project in a new folder inside `parent`, at the top of the list. */
export const createProject = (parent: string, name: string) =>
  invoke<Project>("create_project", {
    parent,
    folder: folderName(name),
    name,
  });

export const closeProject = () => invoke<void>("close_project");

/** Every project the app knows about, in the user's order. */
export const listedProjects = () => invoke<ListedProject[]>("listed_projects");

/** Put a project folder at an index in the list, without opening it. */
export const addProject = (path: string, index: number) =>
  invoke<void>("add_project", { path, index });

/** Put a project at an index: the far end of a drag. */
export const moveProject = (path: string, index: number) =>
  invoke<void>("move_project", { path, index });

/** Drop a project from the list, returning where it was. */
export const forgetProject = (path: string) =>
  invoke<number | null>("forget_project", { path });

/** Put a forgotten project back where it was. */
export const restoreListing = (path: string, index: number) =>
  invoke<void>("restore_listing", { path, index });

/** A project in the projects directory's trash, and where it sat in the list. */
export type TrashedProject = {
  /** The deletion's id, which is what puts it back. */
  id: string;
  index: number;
};

/**
 * Move a project folder into the projects directory's trash.
 *
 * Not the system Recycle Bin: a rename into a folder the app owns behaves the
 * same on every platform, where reading the system bin back does not exist on
 * macOS at all.
 */
export const trashProject = (path: string) =>
  invoke<TrashedProject | null>("trash_project", { path });

/** Take a deleted project back, returning the path it came back at. */
export const restoreProject = (path: string, id: string, index: number) =>
  invoke<string>("restore_project", { path, id, index });

/**
 * Rename the project, and the folder it lives in if the folder was named after
 * it.
 *
 * `wasCalled` is the name being replaced. Rust needs it to tell a folder it
 * named itself from one the user named — and needs it as a *folder* name, for
 * the same reason the new one is a folder name.
 */
export const setProjectName = (name: string, wasCalled: string) =>
  invoke<void>("set_project_name", {
    name,
    folder: folderName(name),
    wasFolder: folderName(wasCalled),
  });

/** Rename a project without opening it, returning the path of its folder now. */
export const renameProject = (path: string, name: string, wasCalled: string) =>
  invoke<string>("rename_project", {
    path,
    name,
    folder: folderName(name),
    wasFolder: folderName(wasCalled),
  });

export const setCover = (filename: string | null) =>
  invoke<void>("set_cover", { filename });

export const setDateFormat = (format: DateFormat) =>
  invoke<void>("set_date_format", { format });

/**
 * Open the webview's context menu on the word the caret is in, which is where
 * the spelling suggestions are. Rust presses the Menu key; see `keys.rs`.
 */
export const showSpellingSuggestions = () =>
  invoke<void>("show_spelling_suggestions");

/** The journal day in progress, `YYYY-MM-DD`. Rust's, so the 5am rule holds. */
export const journalToday = () => invoke<string>("today");

/** An id and a date for a new entry. Writes nothing; `createEntry` does. */
export const draftEntry = () =>
  invoke<{ id: string; date: string }>("draft_entry");

/** Write a new, empty entry, under the id `draftEntry` gave it. */
export const createEntry = (id: string, date: string) =>
  invoke<void>("create_entry", { id, date });

/**
 * Patch an entry. Omitted fields are left alone; passing `image: null` clears
 * the chosen image, whereas leaving `image` out keeps it.
 */
export const updateEntry = (
  id: string,
  patch: { date?: string; text?: string; image?: string | null },
) =>
  invoke<void>("update_entry", {
    id,
    date: patch.date ?? null,
    text: patch.text ?? null,
    // The Rust side takes `Option<Option<String>>`: absent means "no change",
    // present-but-null means "clear". `undefined` serialises to absent.
    image: "image" in patch ? patch.image : undefined,
  });

/** Put one day's entries in this order, first to last. */
export const setDayOrder = (ids: string[]) =>
  invoke<void>("set_day_order", { ids });

export const importImages = (entryId: string | null, sources: string[]) =>
  invoke<string[]>("import_images", { entryId, sources });

/**
 * Save a picture the page is holding — a photo just taken, a pasted screenshot.
 *
 * The bytes go over as the request body, not as an argument. An argument is
 * JSON, and a four-megabyte photograph becomes sixteen megabytes of
 * comma-separated integers: built as a string here and parsed again there. A
 * phone's camera hands over three times as much as a webcam does. Where there is
 * no sending a body (see `HAS_RAW_IPC`), base64 is a third larger than the
 * picture rather than four times.
 *
 * Which leaves the headers for everything else, and a header is ASCII — so the
 * name is percent-encoded, because `Été.jpg` is an ordinary thing to be given.
 */
export const importImageBytes = async (
  entryId: string | null,
  filename: string,
  picture: Blob,
) =>
  invoke<string>(
    "import_image_bytes",
    HAS_RAW_IPC
      ? new Uint8Array(await picture.arrayBuffer())
      : { base64: await base64(picture) },
    {
      headers: {
        "x-entry-id": entryId ?? "",
        "x-filename": encodeURIComponent(filename),
      },
    },
  );

/** Through a data URL, which the browser encodes natively. */
function base64(picture: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result);
      resolve(url.slice(url.indexOf(",") + 1));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(picture);
  });
}

export const trashImage = (entryId: string | null, filename: string) =>
  invoke<void>("trash_image", { entryId, filename });

export const trashEntry = (id: string) => invoke<void>("trash_entry", { id });

/**
 * Paste an entry of the project at `from` into the open one: the entry itself
 * when it was `cut`, a copy of it otherwise. Answers with its id there.
 */
export const pasteEntry = (from: string, id: string, cut: boolean) =>
  invoke<string>("paste_entry", { from, id, cut });

export const undoDelete = () => invoke<UndoOutcome | null>("undo_delete");

/** Something deleted that can still be restored. */
export interface TrashedItem {
  id: string;
  /** The folder whose trash it is in. */
  trash: string;
  /** RFC 3339, with the offset it was deleted in. */
  deleted: string;
  what:
    | { kind: "entry"; date: string | null; text: string }
    /** The side of a conflict that was not kept. */
    | { kind: "version"; text: string }
    | { kind: "file"; name: string }
    | { kind: "project"; name: string };
  /** What to show it by: `path` is relative to the project folder `root`. */
  picture: { root: string; path: string } | null;
}

/** What can be restored in a project, open or not, latest deletion first. */
export const trashContents = (path: string) =>
  invoke<TrashedItem[]>("trash_contents", { path });

export const restoreTrashed = (path: string, id: string) =>
  invoke<void>("restore_trashed", { path, id });

export const deletedProjects = () =>
  invoke<TrashedItem[]>("deleted_projects");

/** Put a deleted project back where it was, at the top of the list. */
export const restoreDeletedProject = (trash: string, id: string) =>
  invoke<void>("restore_deleted_project", { trash, id });

/**
 * Mirror the theme choice into the Rust settings file.
 *
 * The page's own copy is in `localStorage`, which is the one that matters for
 * painting the page. This copy exists so the *window* can be built in the right
 * theme next launch, before any of this is running — see `theme.rs`.
 */
export const setThemePreference = (
  theme: string,
  backgroundDark: string,
  backgroundLight: string,
) =>
  invoke<void>("set_theme_preference", {
    theme,
    backgroundDark,
    backgroundLight,
  });

/** Where the "new project" dialog should open. */
export const defaultProjectsDir = () => invoke<string>("default_projects_dir");

/** A project folder named on the command line, if any. */
export const startupProject = () => invoke<string | null>("startup_project");

/**
 * Read the open project's folder again, from scratch.
 *
 * The watcher is what normally notices a change, and it is not something to
 * rely on having stayed alive: a machine that slept, a folder on a drive that
 * went away and came back, a syncer that wrote while the window was behind
 * another one. Asking again on the way back costs a stat per entry and closes
 * all of it.
 */
export const rescanNow = () => invoke<void>("rescan_now");

/** A `file://` path the webview is allowed to load. */
export function assetUrl(...segments: string[]): string {
  return convertFileSrc(segments.join("/"));
}

/** Where a project keeps the downscaled copies of its images. */
const THUMBS_DIR = ".lazuli-thumbs";

/**
 * The downscaled copy of an image, which mirrors its path with a `.jpg` name.
 *
 * Worked out here rather than asked for, because the rule is the whole of it —
 * see `thumbs.rs`. There may be no such file: one is still being built, or the
 * picture is in a format Rust cannot decode. Use [`showSmall`] rather than this
 * directly, so that a card falls back to the picture itself.
 */
export function thumbUrl(root: string, ...segments: string[]): string {
  const path = segments.join("/").replace(/\.[^./]*$/, "");
  return assetUrl(root, THUMBS_DIR, `${path}.jpg`);
}

/**
 * Point an `img` at an image's thumbnail, falling back to the picture itself.
 *
 * The fallback is the browser's own `error` event rather than anything asked of
 * Rust: whether a thumbnail exists is a question with a one-line answer the
 * `img` is already asking, and a command per picture would be a round trip per
 * card.
 */
export function showSmall(
  image: HTMLImageElement,
  root: string,
  ...segments: string[]
): HTMLImageElement {
  return showSmallOr(image, null, root, ...segments);
}

/**
 * [`showSmall`], with something to do when the picture itself is not there
 * either: deleted from outside the app, or not yet brought by a syncer.
 */
export function showSmallOr(
  image: HTMLImageElement,
  missing: (() => void) | null,
  root: string,
  ...segments: string[]
): HTMLImageElement {
  let triedFull = false;
  const failed = (): void => {
    if (!triedFull) {
      triedFull = true;
      image.src = assetUrl(root, ...segments);
      return;
    }
    // Only the two: if the original fails too, there is nothing further to try
    // and a loop would be the worst way to find that out.
    image.removeEventListener("error", failed);
    missing?.();
  };
  image.addEventListener("error", failed);
  image.src = thumbUrl(root, ...segments);
  return image;
}

// The grid of image candidates shared by the entry editor and the cover
// picker.
//
// Every image ever added is shown. One is marked as chosen; the rest are
// attempts that were kept. Nothing is removed except by an explicit delete.

import { importImageBytes, importImages, showSmall, trashImage } from "./api";
import { cameraAvailable, openCamera, photoName, stopCamera } from "./camera";
import { openContextMenu } from "./context-menu";
import { fileStamp } from "./dates";
import { withPicture } from "./drafts";
import { t } from "./i18n";
import { imageKey, isDeleting, markDeleting, unmarkDeleting } from "./pending";
import { HAS_SYSTEM_PICTURES } from "./platform";
import { el, toast, toastError } from "./ui";

export interface PickerOptions {
  /** The project folder, which is what a thumbnail's path is relative to. */
  root: string;
  /** Absolute path of the folder the images live in. */
  directory: string;
  filenames: string[];
  chosen: string | null;
  /** Entry id, or null for the project cover. */
  entryId: string | null;
  onChoose: (filename: string | null) => void;
  /** Called after any change that needs the surrounding view redrawn. */
  onChanged: () => void;
  /** Offered as soon as a delete starts; the promise says whether it stuck. */
  onDeleted: (filename: string, deleted: Promise<boolean>) => void;
}

export function renderImagePicker(options: PickerOptions): HTMLElement {
  const zone = el("div", { class: "dropzone" });

  // Rebuilding the picker leaves any preview that was in it off the page, and
  // a stream nobody stopped keeps the camera light on.
  stopCamera();

  /** Draw the grid, which is also what the camera view closes back to. */
  const paint = (): void => {
    const grid = el("div", { class: "thumbs" });

    // A thumbnail whose delete is still running is already gone from the page.
    const filenames = options.filenames.filter(
      (filename) => !isDeleting(imageKey(options.directory, filename)),
    );
    for (const filename of filenames) {
      grid.append(thumbnail(filename, options));
    }

    const takePhoto = el("button", {
      class: "button camera__open",
      text: t("Take a photo"),
      onclick: () =>
        void openCamera(zone, {
          entryId: options.entryId,
          onChanged: options.onChanged,
          // One shot, then the grid: the new picture is chosen, and the rescan
          // that brings its thumbnail in is on its way.
          onClosed: paint,
        }),
    });

    zone.replaceChildren(
      filenames.length > 0
        ? grid
        : el("p", { class: "hint", text: t("No images yet.") }),
      ...(HAS_SYSTEM_PICTURES
        ? [systemPictures(options)]
        : // Nothing to offer on a machine with no camera at all.
          cameraAvailable()
          ? [takePhoto]
          : []),
      el("p", {
        class: "hint",
        text: HAS_SYSTEM_PICTURES
          ? t("Every image you add is kept.")
          : t("Drop images here, or paste one — a file, a screenshot, or a copied path. Every image you add is kept."),
      }),
    );
  };
  paint();

  wireDrop(zone);
  openPicker = { zone, options };
  return zone;
}

/** The phone's camera app and its gallery. */
function systemPictures(options: PickerOptions): HTMLElement {
  return el(
    "div",
    { class: "row picker__sources" },
    el("button", {
      class: "button",
      text: t("Take a photo"),
      onclick: () => askForPictures(options, { capture: "environment" }),
    }),
    el("button", {
      class: "button",
      text: t("Choose from gallery"),
      onclick: () => askForPictures(options, { multiple: "" }),
    }),
  );
}

/** The input being answered, held so it outlives the picker being repainted. */
let asking: HTMLInputElement | null = null;

function askForPictures(
  options: PickerOptions,
  attributes: { capture: string } | { multiple: string },
): void {
  const input = el("input", {
    type: "file",
    accept: "image/*",
    ...attributes,
  }) as HTMLInputElement;
  asking = input;
  input.addEventListener("change", () => {
    asking = null;
    void (async () => {
      // One at a time: each one added becomes the chosen one, and the last
      // should be the one that stays it.
      for (const file of input.files ?? []) {
        await addFile(file, options, "capture" in attributes ? photoName() : file.name);
      }
    })();
  });
  asking.click();
}

function thumbnail(filename: string, options: PickerOptions): HTMLElement {
  const isChosen = filename === options.chosen;

  return el(
    "button",
    {
      class: isChosen ? "thumb thumb--chosen" : "thumb",
      title: t(isChosen ? "{name} (chosen)" : "{name} — click to choose", {
        name: filename,
      }),
      onclick: () => options.onChoose(isChosen ? null : filename),
      // Delete is on the menu rather than on a cross in the corner: the cross
      // sat on top of the picture it was about, a few pixels from the click
      // that chooses it.
      oncontextmenu: (event: Event) =>
        openContextMenu(event as MouseEvent, [
          {
            label: t("Delete"),
            danger: true,
            run: () => void deleteImage(filename, options),
          },
        ]),
    },
    showSmall(
      el("img", {
        alt: filename,
        loading: "lazy",
        decoding: "async",
      }) as HTMLImageElement,
      options.root,
      // A thumbnail mirrors where its picture sits in the project, so the
      // picker has to say which of the two places this one is.
      ...(options.entryId ? ["entries", options.entryId] : ["cover"]),
      filename,
    ),
    // No badge: the accent outline already says which one is chosen, and a
    // label over the corner of a small square hides part of the picture.
  );
}

async function deleteImage(
  filename: string,
  options: PickerOptions,
): Promise<void> {
  // Gone from the grid at once; back again if the move into the trash fails.
  const key = imageKey(options.directory, filename);
  markDeleting(key);
  options.onChanged();

  const deleted = trashImage(options.entryId, filename).then(
    () => true,
    (err) => {
      toastError(t("Could not delete {name}", { name: filename }), err);
      return false;
    },
  );
  // Offered at once, like the thumbnail disappearing at once.
  options.onDeleted(filename, deleted);
  await deleted;
  unmarkDeleting(key);
  options.onChanged();
}

/** Accept files dropped onto the zone. */
function wireDrop(zone: HTMLElement): void {
  zone.addEventListener("dragover", (event) => {
    event.preventDefault();
    zone.classList.add("dropzone--over");
  });
  zone.addEventListener("dragleave", () =>
    zone.classList.remove("dropzone--over"),
  );
  zone.addEventListener("drop", (event) => {
    event.preventDefault();
    zone.classList.remove("dropzone--over");
    // Paths from an Explorer drag arrive through Tauri's own drag-drop event,
    // which the project view forwards; this branch only sees in-page drags.
  });
}

/**
 * The picker on screen, if there is one.
 *
 * Paste is listened for on the document rather than on the zone, because a
 * paste goes to whatever has focus and the zone is a plain `div` that never
 * does. Focus is normally in the note being written beside it, so a zone
 * listener only ever fired when a thumbnail happened to have been clicked
 * first — which is to say, almost never.
 */
let openPicker: { zone: HTMLElement; options: PickerOptions } | null = null;

document.addEventListener("paste", (event) => {
  // Whatever was open last is still the one on screen, unless it has since
  // been taken off it.
  if (!openPicker?.zone.isConnected) return;
  const files = [...(event.clipboardData?.files ?? [])].filter((file) =>
    file.type.startsWith("image/"),
  );
  if (files.length > 0) {
    // The note beside the picker must keep its own paste; this only claims the
    // event once there is an image in it to claim.
    event.preventDefault();
    for (const file of files) void addFile(file, openPicker.options, pastedName(file));
    return;
  }

  const paths = imagePaths(event.clipboardData?.getData("text") ?? "");
  if (paths.length === 0) return;
  event.preventDefault();
  void addDroppedPaths(openPicker.options.entryId, paths);
});

/**
 * Image files named by a clipboard's worth of text, or nothing.
 *
 * Explorer's "Copy as path" puts a quoted path on the clipboard as text and no
 * file at all, and so does copying one out of a terminal — so without this,
 * the one gesture Windows offers for "the location of this picture" pasted the
 * location into the note instead.
 *
 * The test is deliberately narrow, because the note beside the picker is what
 * gets a text paste when this declines: it has to be rooted, and it has to name
 * an image. A sentence someone wrote cannot pass it, which is what makes
 * claiming the paste safe.
 */
function imagePaths(text: string): string[] {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 4096) return [];
  return trimmed
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/^"(.*)"$/, "$1"))
    .filter((line) => ROOTED_IMAGE.test(line));
}

/**
 * A rooted path ending in an extension Lazuli can show: a drive letter, a UNC
 * share, or a POSIX absolute path. `IMAGE_EXTENSIONS` in `model.rs` is the
 * list Rust will actually accept, and this is a copy of it.
 */
const ROOTED_IMAGE =
  /^(?:[a-z]:[\\/]|\\\\|\/)[^\r\n]*\.(?:jpg|jpeg|png|gif|webp|bmp|avif|tif|tiff|heic|heif)$/i;

/**
 * Chromium's name for a bitmap pasted from the clipboard — a screenshot, or a
 * copy out of another app. A file copied in Explorer arrives under its own
 * name, which is worth keeping.
 */
const UNNAMED = /^image\.[a-z0-9]+$/i;

function pastedName(file: File): string {
  const extension = file.type.split("/")[1] ?? "png";
  return file.name && !UNNAMED.test(file.name)
    ? file.name
    : `pasted-${fileStamp()}.${extension}`;
}

async function addFile(
  file: File,
  options: PickerOptions,
  filename: string,
): Promise<void> {
  try {
    const saved = await withPicture(options.entryId, () =>
      importImageBytes(options.entryId, filename, file),
    );
    toast(t("Added {name}", { name: saved }));
    options.onChanged();
  } catch (err) {
    toastError(t("Could not add that image"), err);
  }
}

/** Copy files that were dragged in from Explorer. */
export async function addDroppedPaths(
  entryId: string | null,
  paths: string[],
): Promise<void> {
  try {
    // Asked of the names first, so that a file Rust would turn down does not
    // turn a new entry into an empty one.
    const saved = paths.some((path) => ROOTED_IMAGE.test(path))
      ? await withPicture(entryId, () => importImages(entryId, paths))
      : [];
    if (saved.length === 0) {
      toast(t("Nothing added: those files are not images Lazuli can show."));
      return;
    }
    // Names can differ from the originals when something already had them.
    const renamed = saved.filter((name, index) => !paths[index]?.endsWith(name));
    toast(
      renamed.length > 0
        ? t("Added {count}, one as {name}", {
            count: saved.length,
            name: renamed[0],
          })
        : saved.length === 1
          ? t("Added 1 image")
          : t("Added {count} images", { count: saved.length }),
    );
  } catch (err) {
    toastError(t("Could not add those images"), err);
  }
}

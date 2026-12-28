// The entry editor and the cover picker.
//
// There is no save button: edits are written straight to `entry.md`. Every such
// write comes back as a rescan a moment later, so the editor is refreshed in
// place rather than rebuilt — see `refreshEntryEditor`. Rebuilding it would
// replace the note field under the cursor, which is exactly what the user is
// using at the time.

import type { Entry, Project } from "./api";
import { setCover, trashEntry, updateEntry } from "./api";
import { stopCamera } from "./camera";
import { formatRealWorld } from "./dates";
import { draftOf, ensureWritten, type Draft } from "./drafts";
import { t } from "./i18n";
import { renderImagePicker } from "./image-picker";
import {
  markdownInput,
  MARKDOWN_HINT,
  type MarkdownInput,
} from "./md-input";
import { closeModal, openModal, replaceModalBody } from "./modal";
import { entryKey, markDeleting, unmarkDeleting } from "./pending";
import { coarsePointer } from "./platform";
import { el, focusWhenActive, toast, toastError } from "./ui";

/** How long to wait after the last keystroke before writing to disk. */
const SAVE_DEBOUNCE_MS = 400;

/**
 * The fields of the editor currently on screen.
 *
 * Held so a rescan can update them individually, leaving whichever one has the
 * cursor alone.
 */
interface OpenEditor {
  id: string;
  dateInput: HTMLInputElement;
  note: MarkdownInput;
  imagesLabel: HTMLElement;
  pickerHost: HTMLElement;
  /** What the picker was last drawn from, so it is rebuilt only when it changed. */
  pickerSignature: string;
  /**
   * Write the note now rather than when the debounce next fires. Resolves once
   * no save is under way.
   */
  flushNote: () => Promise<void>;
}

let editor: OpenEditor | null = null;

/** The image state the picker reflects, as a single comparable string. */
function pickerSignature(entry: Entry): string {
  return `${entry.image ?? ""}::${entry.images.join("|")}`;
}

export interface EditorContext {
  project: () => Project;
  /** Re-read the entry from the latest project state, or null if it is gone. */
  entry: (id: string) => Entry | null;
  refresh: () => void;
  /**
   * Offer an undo for something just deleted.
   *
   * `deleted` resolves to whether the delete actually happened: the toast goes
   * up before the move into the trash has been asked for.
   */
  noteDeletion: (what: string, deleted: Promise<boolean>) => void;
}

export function openEntryEditor(id: string, context: EditorContext): void {
  const entry = context.entry(id);
  if (!entry) return;

  // Held for as long as the form is open: `draftOf` stops answering once a scan
  // has found the entry.
  const draft = draftOf(id);
  const built = editorBody(entry, draft, context);
  openModal({
    // No header: the date was in it and in the field at the bottom, and the
    // field is the one that can be edited. Escape, Back and the backdrop
    // close it, and delete is on the card's own right-click menu.
    title: null,
    body: built.node,
    onClose: () => {
      // Escape, the backdrop and Back all land here. Whatever is still sitting
      // in the debounce is written rather than lost.
      const saved = editor?.flushNote();
      if (draft) void saved?.then(() => discardIfEmpty(draft, context));
      // Closing the dialog on an open preview leaves nothing to stop it.
      stopCamera();
      editor = null;
    },
  });
  // After `openModal`, which dismisses whatever was there and so clears this.
  editor = built.fields;
  // Straight into the note: writing it is the reason the editor is open. Not on
  // a touch screen, where it brings a keyboard up over the rest of the entry.
  if (!coarsePointer()) focusWhenActive(built.fields.note.node);
}

/**
 * Take back a new entry whose note was typed and then erased.
 *
 * One nothing was ever put in was never written, so there is nothing to undo.
 */
function discardIfEmpty(draft: Draft, context: EditorContext): void {
  if (!draft.written || draft.pictures > 0 || draft.entry.text.trim()) return;
  moveToTrash(draft.entry, context);
}

/**
 * Bring the open editor up to date after a rescan.
 *
 * Updates each field rather than replacing the body, and skips whichever field
 * has the cursor: every keystroke in the note is saved, and every save comes
 * back through here, so rebuilding would take the focus away mid-sentence.
 */
export function refreshEntryEditor(id: string, context: EditorContext): void {
  // Not the editor on screen — or none is. Reopening one the user has closed
  // would be worse than doing nothing.
  if (!editor || editor.id !== id) return;
  // Not found on disk yet, so the scan has nothing to say about it.
  if (draftOf(id)) return;

  const entry = context.entry(id);
  if (!entry) {
    replaceModalBody(el("p", { class: "empty", text: t("This entry is gone.") }));
    editor = null;
    return;
  }

  if (document.activeElement !== editor.dateInput) {
    editor.dateInput.value = entry.journal_date;
  }
  // Not while it has the caret: what came back is this field's own last save,
  // and anything typed since is newer than it.
  if (document.activeElement !== editor.note.node) {
    editor.note.setValue(entry.text);
  }

  const signature = pickerSignature(entry);
  if (signature !== editor.pickerSignature) {
    editor.pickerSignature = signature;
    editor.imagesLabel.textContent = t("Images ({count})", {
      count: entry.images.length,
    });
    editor.pickerHost.replaceChildren(imagePicker(entry, context));
  }
}

function editorBody(
  entry: Entry,
  draft: Draft | undefined,
  context: EditorContext,
): { node: HTMLElement; fields: OpenEditor } {
  const id = entry.id;

  const dateInput = el("input", {
    class: "input input--date",
    type: "date",
    // An entry has a day and no time: this is the whole of its date.
    value: entry.journal_date,
  }) as HTMLInputElement;

  dateInput.addEventListener("change", () => {
    const date = dateInput.value;
    if (!date) return;
    if (draft) {
      draft.entry.journal_date = date;
      // A date alone is not an entry: it is written with the note or picture.
      if (!draft.written) return;
    }
    void ensureWritten(id)
      .then(() => updateEntry(id, { date }))
      .catch((err) => toastError(t("Could not change the date"), err));
  });

  let timer: number | undefined;
  let saving = Promise.resolve();
  const writeNote = async (text: string) => {
    if (draft) {
      draft.entry.text = text;
      if (!draft.written && !text.trim()) return;
    }
    try {
      await ensureWritten(id);
      await updateEntry(id, { text });
    } catch (err) {
      toastError(t("Could not save the note"), err);
    }
  };
  const saveNote = () => {
    window.clearTimeout(timer);
    timer = undefined;
    const text = note.value();
    // One after the other, so the last one typed is the last one written.
    saving = saving.then(() => writeNote(text));
    return saving;
  };
  const flushNote = () => (timer === undefined ? saving : saveNote());

  const note = markdownInput({
    class: "input md-input--note",
    placeholder: t("What happened today?"),
    onInput: () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void saveNote(), SAVE_DEBOUNCE_MS);
    },
    onKeydown: (event) => {
      if (event.key !== "Enter" || event.shiftKey) return;
      // An entry is a sentence, so Enter means "done" and Shift+Enter is the
      // escape hatch for the rare multi-line one — including the one that is a
      // list. Write before closing: the debounce would otherwise still be
      // holding the last few keystrokes.
      event.preventDefault();
      void saveNote().then(() => closeModal());
    },
  });
  note.setValue(entry.text);

  const imagesLabel = el("label", {
    text: t("Images ({count})", { count: entry.images.length }),
  });
  const pickerHost = el("div", {}, imagePicker(entry, context));

  return {
    node: el(
      "div",
      { class: "modal__body-inner" },
      // Note and images first; the date is already right nearly every time, so
      // it sits at the bottom out of the way rather than in the first field.
      el(
        "div",
        { class: "field" },
        el("label", { text: t("Note") }),
        note.node,
        // Said here because the field is Markdown source rather than a
        // formatting toolbar, so nothing else would say it. The field styles
        // what it recognises as you type, which says the rest.
        el("p", { class: "hint", text: MARKDOWN_HINT }),
      ),
      el("div", { class: "field" }, imagesLabel, pickerHost),
      el("div", { class: "field" }, el("label", { text: t("Date") }), dateInput),
    ),
    fields: {
      id,
      dateInput,
      note,
      imagesLabel,
      pickerHost,
      pickerSignature: pickerSignature(entry),
      flushNote,
    },
  };
}

function imagePicker(entry: Entry, context: EditorContext): HTMLElement {
  return renderImagePicker({
    root: context.project().root,
    directory: `${context.project().root}/entries/${entry.id}`,
    filenames: entry.images,
    chosen: entry.image,
    entryId: entry.id,
    onChoose: async (filename) => {
      try {
        await updateEntry(entry.id, { image: filename });
        context.refresh();
      } catch (err) {
        toastError(t("Could not choose that image"), err);
      }
    },
    onChanged: () => context.refresh(),
    onDeleted: (filename, deleted) => context.noteDeletion(filename, deleted),
  });
}

/**
 * Move an entry and its images into the project's trash.
 *
 * Nothing is asked first: the toast offers Undo, and Ctrl+Z reaches the same
 * place, which is a better answer than a dialog in the way of every delete.
 * The card goes at once and comes back if the delete fails.
 */
export function deleteEntry(id: string, context: EditorContext): void {
  const entry = context.entry(id);
  if (!entry) return;
  closeModal();
  moveToTrash(entry, context);
}

function moveToTrash(entry: Entry, context: EditorContext): void {
  const key = entryKey(entry.id);
  markDeleting(key);
  context.refresh();

  const deleted = trashEntry(entry.id).then(
    () => true,
    (err) => {
      toastError(t("Could not delete the entry"), err);
      return false;
    },
  );
  // Offered at once, like the card disappearing at once.
  // Formatted, not the raw `2026-09-20`: every other date on screen reads as a
  // date, and this one appeared beside them in the trash.
  context.noteDeletion(t("the entry from {date}", { date: formatRealWorld(entry.journal_date) }), deleted);
  void deleted.then(() => {
    unmarkDeleting(key);
    context.refresh();
  });
}

export function openCoverPicker(context: EditorContext): void {
  openModal({
    title: t("Cover image"),
    body: coverBody(context),
    // Same as the entry editor: the preview goes off the page with the dialog.
    onClose: stopCamera,
  });
}

export function refreshCoverPicker(context: EditorContext): void {
  replaceModalBody(coverBody(context));
}

function coverBody(context: EditorContext): HTMLElement {
  const project = context.project();
  return el(
    "div",
    {},
    renderImagePicker({
      root: project.root,
      directory: `${project.root}/cover`,
      filenames: project.cover_images,
      chosen: project.meta.cover,
      entryId: null,
      onChoose: async (filename) => {
        try {
          await setCover(filename);
          context.refresh();
        } catch (err) {
          toastError(t("Could not set the cover"), err);
        }
      },
      onChanged: () => context.refresh(),
      onDeleted: (filename, deleted) => context.noteDeletion(filename, deleted),
    }),
  );
}

/** Shared by both pickers: report what a delete did and how to take it back. */
export function announceDeletion(
  what: string,
  deleted: Promise<boolean>,
  undo: () => void,
  onGone?: () => void,
): () => void {
  return toast(t("Deleted {what}", { what }), {
    action: {
      label: t("Undo"),
      // The toast goes up before the delete has been asked for, so the undo
      // waits for the answer -- and does nothing if the delete turned out to
      // fail, which would otherwise pop whatever was underneath it.
      run: () => void deleted.then((ok) => ok && undo()),
    },
    onGone,
  });
}

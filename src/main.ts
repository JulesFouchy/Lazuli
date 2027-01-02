// App shell: the launch screen, the project view, and the global keys.

import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { openPath } from "@tauri-apps/plugin-opener";

import type {
  Entry,
  ListedProject,
  Project,
} from "./api";
import {
  addProject,
  assetUrl,
  defaultProjectsDir,
  forgetProject,
  journalToday,
  listedProjects,
  moveProject,
  openProject,
  pasteEntry,
  rescanNow,
  resolveConflict,
  restoreListing,
  restoreProject,
  setDayOrder,
  renameProject,
  setProjectName,
  showSmallOr,
  startupProject,
  trashProject,
  undoDelete,
  unclaimedAuthors,
} from "./api";
import { whileBusy } from "./busy";
import { cutOrCopiedEntry, hold, holdNothing, projectMoved } from "./clipboard";
import {
  closeContextMenu,
  isContextMenuOpen,
  openContextMenu,
  type MenuItem,
} from "./context-menu";
import { adoptDateFormat, onDateFormatChange } from "./dates";
import { draftOf, forgetWritten, startDraft } from "./drafts";
import { beginDrag } from "./drag";
import {
  announceUndoable,
  deleteEntry,
  openCoverPicker,
  openEntryEditor,
  refreshCoverPicker,
  refreshEntryEditor,
  type EditorContext,
} from "./entry-editor";
import { t } from "./i18n";
import { iconButton } from "./icons";
import { addDroppedPaths } from "./image-picker";
import {
  openLightbox,
  refreshLightbox,
  type ViewerContext,
} from "./lightbox";
import { hasMarkup, plainText, renderInline } from "./markdown";
import {
  caretOffset,
  markdownInput,
  placeCaret,
  type MarkdownInput,
} from "./md-input";
import { closeModal, isModalOpen, onModalDismissed, openModal } from "./modal";
import { isDeleting, markDeleting, projectKey, unmarkDeleting } from "./pending";
import {
  HAS_MOUSE_HISTORY,
  HAS_OS_FILE_DROP,
  HAS_WINDOW_CHROME,
  PROJECTS_LIVE_ANYWHERE,
} from "./platform";
import { authorChoice, settleWhoYouAre } from "./profile";
import { openNewProjectDialog, openRenameDialog } from "./project-setup";
import { openSettingsDialog } from "./settings";
import { startTheme } from "./theme";
import { displayedEntries, renderTimeline } from "./timeline";
import { storageGranted, storageRequest } from "./storage-access";
import { startTitlebar } from "./titlebar";
import { openTrashDialog } from "./trash-view";
import { onSwipe } from "./swipe";
import { clear, el, isEditing, settled, toast, toastError } from "./ui";

function appRoot(): HTMLElement {
  const node = document.getElementById("app");
  if (!node) throw new Error("#app is missing from index.html");
  return node;
}

const root = appRoot();

/** Everything the view needs. Rebuilt wholesale on every change. */
interface AppState {
  project: Project | null;
  /** The journal day in progress, or null until Rust has said. */
  today: string | null;
}

const state: AppState = {
  project: null,
  today: null,
};

/** Ask Rust what day it is, and redraw an open project if that has changed. */
async function readToday(): Promise<void> {
  const today = await journalToday().catch(() => state.today);
  if (today === state.today) return;
  state.today = today;
  if (state.project) render();
}

/**
 * Put a project fresh from Rust on screen. The caller renders.
 *
 * Everything that reads as a preference but belongs to the project travels in
 * `lazuli.yaml` and so arrives with it, the date format included.
 */
function adopt(project: Project): void {
  state.project = project;
  adoptDateFormat(project.meta.date_format);
  forgetWritten(project);
}

/** The project list as last read, so redrawing the launch screen is instant. */
let knownProjects: ListedProject[] | null = null;

/** How many reads have been asked for, so a stale answer can be spotted. */
let listsAsked = 0;

/**
 * Read the project list into the cache. The newest read asked for wins.
 *
 * Several of these are in flight at once — a paint, a delete finishing, an undo
 * finishing — and they do not come back in the order they were asked for. An
 * older answer landing last puts a row back in the cache that the newer one
 * knows is gone, and the next paint shows it.
 */
async function readProjects(): Promise<void> {
  const asked = ++listsAsked;
  const projects = await whileBusy(listedProjects());
  settled("project-list");
  if (asked === listsAsked) knownProjects = projects;
}

/**
 * Whether a drag is in progress, during which the launch screen is left alone.
 *
 * The rows are being moved in the DOM by hand, and a repaint underneath that —
 * a list read landing, a delete elsewhere finishing — would replace the very
 * node the pointer is holding.
 */
let dragging = false;

// --- rendering -----------------------------------------------------------

function render(): void {
  // The end of the drag renders by itself.
  if (dragging) return;
  const editing = captureNameEdit();
  clear(root);
  root.append(state.project ? projectView(state.project) : launchView());
  restoreNameEdit(editing);
}

// --- the project name mid-edit ---------------------------------------------
//
// `render` rebuilds the banner from scratch, which replaces the very field the
// caret is in: the focus goes, and so does whatever had been typed but not yet
// saved. That is not a rare case — every write the app makes comes back as a
// rescan a moment later, so it happens while a name is simply being typed, and
// it is how an open Windows emoji picker ends up inserting into nothing.
//
// So the field's contents and its caret are carried across the render by hand.

interface NameEdit {
  source: string;
  caret: number;
}

/** The name field on screen, which `banner` replaces on every render. */
let nameInput: MarkdownInput | null = null;

/** What the name field holds, if it is the thing with the caret in it. */
function captureNameEdit(): NameEdit | null {
  const field = nameInput?.node;
  if (!field || document.activeElement !== field) return null;
  return { source: field.textContent ?? "", caret: caretOffset(field) };
}

function restoreNameEdit(edit: NameEdit | null): void {
  // A different field from the one captured from: `render` has run in between
  // and `banner` has put a new one here.
  if (!edit || !nameInput) return;
  nameInput.setValue(edit.source);
  nameInput.showValue();
  nameInput.focus();
  placeCaret(nameInput.node, edit.caret);
}

function launchView(): HTMLElement {
  if (!storageGranted()) return storageRequest(render);

  const view = el(
    "div",
    { class: "launch" },
    el(
      "div",
      { class: "launch__actions" },
      el("button", {
        class: "button button--primary",
        text: t("New project"),
        onclick: () => newProject(),
      }),
      PROJECTS_LIVE_ANYWHERE
        ? el("button", {
            class: "button button--ghost",
            text: t("Import project"),
            onclick: () => void importProject(),
          })
        : null,
      el("span", { class: "launch__spacer" }),
      iconButton("settings", t("Settings"), () =>
        openHere({ kind: "settings" }),
      ),
    ),
  );

  const list = el("div", { class: "recent" });
  view.append(list);

  const paint = (projects: ListedProject[]) => {
    const rows = projects.filter(
      (project) => !isDeleting(projectKey(project.path)),
    );
    for (const { at, project } of reappearing.values()) {
      // The list it is waiting for can arrive before the undo that asked for
      // it has finished, and one row is wanted, not two.
      if (rows.some((row) => row.path === project.path)) continue;
      rows.splice(Math.min(at, rows.length), 0, project);
    }
    // Its frame would otherwise be drawn around nothing.
    list.className = rows.length === 0 ? "" : "recent";
    list.replaceChildren(...rows.map((project) => projectRow(project, list)));
  };

  // Painted from the last list before the fresh one is asked for. Reading the
  // list is a round trip, and without this every redraw of this screen —
  // including the one that hides a project being deleted — showed an empty
  // list for a frame first.
  if (knownProjects) paint(knownProjects);
  void readProjects()
    // Left alone for the same reason `render` leaves it alone: this answer can
    // land after a drag has started.
    .then(() => {
      if (!dragging) paint(knownProjects ?? []);
    })
    // Without this a failure leaves the screen looking like a first run. It
    // happens: the window can be up and asking before the backend is ready.
    .catch((err) =>
      toastError(t("Could not read the project list"), err, "project-list"),
    );

  return view;
}

// --- the project rows ------------------------------------------------------

/**
 * One project on the launch screen, behind its own cover.
 *
 * The whole row is the button. Forget and Delete are on the right-click menu
 * rather than beside the name: both are rare, and a destructive control sitting
 * permanently next to the thing you actually came to click is one you
 * eventually hit by accident.
 *
 * It is also what is dragged, up and down, to arrange the list.
 */
function projectRow(project: ListedProject, list: HTMLElement): HTMLElement {
  const row = el(
    "button",
    {
      // The white, outlined label only makes sense over a photograph, so a row
      // without a cover is left as a plain surface in whichever theme.
      class: `recent__row${project.cover ? " recent__row--cover" : ""}`,
      onclick: () => void openListed(project.path),
      onpointerdown: (event: Event) =>
        beginDrag(event as PointerEvent, {
          node: row,
          items: () => [...list.querySelectorAll<HTMLElement>(".recent__row")],
          onDrop: (index) => relocate(project.path, index),
          onStart: () => {
            dragging = true;
          },
          onEnd: () => {
            dragging = false;
            render();
          },
        }),
      oncontextmenu: (event: Event) =>
        openContextMenu(event as MouseEvent, [
          {
            label: t("Rename"),
            run: () =>
              openRenameDialog(project.name, (name) =>
                void renameListed(project, name),
              ),
          },
          {
            label: t("Change cover"),
            run: () => void changeListedCover(project),
          },
          {
            label: t("Restore deleted items"),
            hint: t("Entries and pictures deleted in the last thirty days."),
            run: () => openTrashDialog(project.path, render),
          },
          ...(PROJECTS_LIVE_ANYWHERE
            ? [
                {
                  label: t("Open in Explorer"),
                  // The folder itself, not the folder selected in its parent:
                  // what you want from here is to be inside it.
                  run: () =>
                    void openPath(project.path).catch((err) =>
                      toastError(t("Could not open that folder"), err),
                    ),
                },
                {
                  label: t("Forget"),
                  // Which of the two removals is which is the thing to be sure
                  // of before clicking, and neither label can carry it alone.
                  hint: t("Removes it from this list. The folder stays where it is."),
                  run: () => forgetListing(project),
                },
              ]
            : []),
          {
            label: t("Delete"),
            hint: t("Moves the whole project folder into the trash, where it stays for thirty days."),
            danger: true,
            run: () => deleteProject(project),
          },
        ]),
    },
    project.cover
      ? showSmallOr(
          el("img", {
            class: "recent__image",
            alt: "",
            decoding: "async",
          }) as HTMLImageElement,
          // The name comes from `lazuli.yaml`, which goes on naming a picture
          // that is no longer in `cover/`. The row is then one without a cover.
          () => {
            row.classList.remove("recent__row--cover");
            row.querySelector(".recent__image")?.remove();
          },
          project.path,
          "cover",
          project.cover,
        )
      : null,
    el(
      "div",
      { class: "recent__label" },
      el("div", { class: "recent__name" }, renderInline(project.name)),
    ),
  );
  return row;
}

/**
 * Put a project where a drag left it.
 *
 * The cache is moved first and the disk told afterwards: the row is already
 * sitting where the pointer dropped it, and a repaint from a list that has not
 * caught up would take it back for the length of a round trip.
 */
function relocate(path: string, index: number): void {
  const at = indexOf(path);
  if (!knownProjects || at < 0 || at === index) return;
  const [moving] = knownProjects.splice(at, 1);
  knownProjects.splice(index, 0, moving);

  void moveProject(path, index)
    .catch((err) => toastError(t("Could not move that project"), err))
    .then(readProjects)
    .catch(() => {})
    .finally(render);
}

function projectView(project: Project): HTMLElement {
  return el("div", {}, banner(project), timelineSection(project));
}

function banner(project: Project): HTMLElement {
  const cover = project.meta.cover;

  // Formatted while it is read, the Markdown itself while it is written. The
  // name on disk is `**Trip** to Rome`, and a field that hid that would be a
  // different thing from the text it saves.
  const name = markdownInput({
    // Still the page's `h1`: it is the name of what you are looking at as much
    // as it is a field you can type in.
    tag: "h1",
    class: "banner__name",
    singleLine: true,
    // Only when the field is showing the formatted name and nothing else. A
    // field holding an edit in progress must be left alone, and that is not a
    // hypothetical ordering: a focus asked for while the window has none is
    // *deferred* by the browser until the window gets it back, so a render that
    // put an unsaved name back while the emoji picker had the keyboard arrives
    // here a good deal later, with that name in the field.
    //
    // A name with no markup is the same string in both views, and swapping that
    // one would only throw away wherever in it the user just clicked.
    onFocus: () => {
      const source = project.meta.name;
      if (!hasMarkup(source) || name.node.textContent !== plainText(source)) {
        return;
      }
      name.showValue();
      placeCaret(name.node, source.length);
    },
    onBlur: (written) => {
      const trimmed = written.trim();
      if (trimmed && trimmed !== project.meta.name) {
        const about = `rename:${project.root}`;
        void setProjectName(trimmed, project.meta.name).then(
          () => settled(about),
          (err) => toastError(t("Could not rename the project"), err, about),
        );
      }
      // Back to the formatted name either way. The rescan a save triggers
      // would redraw this too, but not for another moment.
      name.showInstead(renderInline(trimmed || project.meta.name));
    },
    onKeydown: (event) => {
      // Enter is "done" on a one-line field, and `singleLine` has already
      // stopped it inserting a newline.
      if (event.key === "Enter") name.node.blur();
    },
  });
  name.setValue(project.meta.name);
  name.showInstead(renderInline(project.meta.name));

  const nameField = name.node;
  // Empty rather than absent, or it would show the banner's, about the cover.
  nameField.title = "";
  nameField.addEventListener("click", (event) => event.stopPropagation());
  nameInput = name;

  return el(
    "header",
    {
      class: `banner${cover ? " banner--cover" : ""}`,
      title: cover
        ? t("Click to change the cover")
        : t("Click to add a cover picture"),
      onclick: () => openHere({ kind: "cover" }),
      // A press beside editable text puts the caret in it, however far off it
      // lands, so only one on the name itself may. Leaving the name is then
      // ours to do as well.
      onmousedown: (event: Event) => {
        if (nameField.contains(event.target as Node)) return;
        event.preventDefault();
        nameField.blur();
      },
    },
    cover
      ? // The picture itself: the banner is as wide as the window, which is
        // well past the size of a thumbnail.
        el("img", {
          class: "banner__image",
          alt: plainText(project.meta.name),
          decoding: "async",
          src: assetUrl(project.root, "cover", cover),
        })
      : null,
    // Only on an empty banner, where there is nothing to say it can hold a
    // picture: the name is the one piece of text that goes over a photograph.
    !cover &&
      el("div", {
        class: "banner__hint",
        text: t("Click to add a cover picture"),
      }),
    // Nothing here for leaving the project, which Escape and the mouse's Back
    // button do, nor for Reveal in Explorer, which is on the project's own
    // right-click menu on the launch screen.
    el(
      "div",
      { class: "banner__bar" },
      nameField,
      el(
        "div",
        {
          class: "banner__tools",
          // The banner beneath opens the cover picker.
          onclick: (event: Event) => event.stopPropagation(),
        },
        iconButton("settings", t("Settings"), () =>
          openHere({ kind: "settings" }),
        ),
      ),
    ),
  );
}

function timelineSection(project: Project): HTMLElement {
  return el(
    "main",
    { class: "timeline" },
    renderTimeline(
      project,
      {
        addEntry: () => void addEntry(),
        viewEntry: (entry: Entry) => openHere({ kind: "view", id: entry.id }),
        editEntry: (entry: Entry) => openHere({ kind: "entry", id: entry.id }),
        deleteEntry: (entry: Entry) =>
          deleteEntry(entry.id, editorContext),
        cutEntry: (entry: Entry) => holdEntry(project, entry, true),
        copyEntry: (entry: Entry) => holdEntry(project, entry, false),
        pasteItems,
        dragEntry: (event, card) => dragEntry(project, event, card),
        resolveConflict: (entry: Entry, version: number) =>
          settleConflict(entry, version),
      },
      state.today,
    ),
  );
}

// --- cutting, copying and pasting entries -----------------------------------

function holdEntry(project: Project, entry: Entry, cut: boolean): void {
  hold({ kind: "entry", root: project.root, id: entry.id, cut });
  // The card that was cut is dimmed, and one cut before it no longer is.
  render();
}

/** Paste, when there is an entry to. */
function pasteItems(): MenuItem[] {
  return cutOrCopiedEntry()
    ? [{ label: t("Paste"), run: () => void pasteHere() }]
    : [];
}

async function pasteHere(): Promise<void> {
  const held = cutOrCopiedEntry();
  const project = state.project;
  if (!held || !project) return;
  // Already where it is being moved to.
  if (held.cut && held.root === project.root) {
    holdNothing();
    render();
    return;
  }
  const asked = opensAsked;
  // Let go of before the answer, so a second Paste cannot ask for it again.
  if (held.cut) holdNothing();
  try {
    const id = await whileBusy(pasteEntry(held.root, held.id, held.cut));
    if (asked !== opensAsked) return;
    offerProjectUndo(held.cut ? t("Moved") : t("Pasted"), Promise.resolve(true));
    pasted = id;
    showPasted();
  } catch (err) {
    if (held.cut && !cutOrCopiedEntry()) hold(held);
    toastError(t("Could not paste that entry"), err);
  }
}

/**
 * The entry just pasted, until the page has been put on it: it keeps its date,
 * which may be far from where Paste was pressed.
 */
let pasted: string | null = null;

/** The rescan that brings the card may come before the paste answers, or after. */
function showPasted(): void {
  if (!pasted) return;
  const card = root.querySelector(`[data-entry="${CSS.escape(pasted)}"]`);
  if (!card) return;
  pasted = null;
  const centre = () => card.scrollIntoView({ block: "center" });
  centre();
  // Its picture takes no room until it has loaded, and then pushes the card's
  // middle down.
  const image = card.querySelector("img.card__image");
  if (image instanceof HTMLImageElement && !image.complete) {
    image.addEventListener("load", centre, { once: true });
  }
}

// The page around the cards. On the document, because a short project does not
// fill the window. A card's own menu has already answered for a press on it.
document.addEventListener("contextmenu", (event) => {
  if (event.defaultPrevented || !state.project || isModalOpen()) return;
  const target = event.target as Element;
  // A field keeps the menu the system gives it, with a Paste of its own.
  if (target.closest("[contenteditable], input, textarea")) return;
  const items = pasteItems();
  if (items.length > 0) openContextMenu(event, items);
});

/** Drag an entry among the others of its day. */
function dragEntry(
  project: Project,
  event: PointerEvent,
  card: HTMLElement,
): void {
  const day = card.parentElement;
  if (!day) return;
  const cards = () => [...day.querySelectorAll<HTMLElement>("[data-entry]")];
  const before = cards().indexOf(card);
  beginDrag(event, {
    node: card,
    items: cards,
    onDrop: (index) => {
      if (index === before) return;
      const ids = cards().map((item) => item.dataset.entry ?? "");
      // The page runs newest first, and the order is kept first to last.
      arrangeDay(project, ids.reverse());
    },
    onStart: () => {
      dragging = true;
    },
    onEnd: () => {
      dragging = false;
      render();
    },
  });
}

/**
 * Put a day's entries in this order, first to last.
 *
 * Shown first and written afterwards, like the sort order. A write that failed
 * puts the page back.
 */
function arrangeDay(project: Project, ids: string[]): void {
  const before = project.entries;
  const arranged = ids.flatMap((id) => before.filter((entry) => entry.id === id));
  project.entries = before.map((entry) =>
    ids.includes(entry.id) ? (arranged.shift() ?? entry) : entry,
  );
  void setDayOrder(ids).catch((err) => {
    project.entries = before;
    render();
    toastError(t("Could not move that entry"), err);
  });
}

// --- the context the editors close over -----------------------------------

const editorContext: EditorContext = {
  project: () => {
    if (!state.project) throw new Error("no project is open");
    return state.project;
  },
  entry: (id) =>
    state.project?.entries.find((e) => e.id === id) ?? draftOf(id)?.entry ?? null,
  refresh: () => render(),
  noteDeletion: (deleted) => {
    offerProjectUndo(t("Deleted"), deleted);
  },
};

/**
 * The project whose cover is being changed from the launch screen, while the
 * picker is up. Open in Rust, which is what the picker's commands act on, but
 * never on screen: that is `state.project`.
 */
let covering: Project | null = null;

const listedCoverContext: EditorContext = {
  ...editorContext,
  project: () => {
    if (!covering) throw new Error("no cover is being changed");
    return covering;
  },
  noteDeletion: (deleted) => {
    editorContext.noteDeletion(deleted);
    // For Ctrl+Z once the picker has closed, and until another project's undo
    // stack has replaced this one's in Rust.
    const asked = opensAsked;
    launchUndo = () => {
      if (asked === opensAsked) void undoInProject();
      else toast(t("Nothing to undo."));
    };
  },
};

const viewerContext: ViewerContext = {
  project: () => {
    if (!state.project) throw new Error("no project is open");
    return state.project;
  },
  entry: (id) => state.project?.entries.find((e) => e.id === id) ?? null,
  entries: () =>
    state.project ? displayedEntries(state.project) : [],
  moved: (id) => noteViewerMoved(id),
};

interface UndoOffer {
  dismiss: () => void;
}

/**
 * Toasts offering an undo in the project still on screen, oldest first.
 *
 * The Rust undo stack pops the last thing done, which is the one the newest
 * of these describes, so taking that one down on Ctrl+Z keeps the two in step:
 * every toast left is still offering exactly the undo it names.
 */
const liveOffers: UndoOffer[] = [];

/** Say what was just done in the project, and offer to take it back. */
function offerProjectUndo(message: string, done: Promise<boolean>): void {
  const offer: UndoOffer = { dismiss: () => {} };
  offer.dismiss = announceUndoable(message, done, () => void undoInProject(), () => {
    const at = liveOffers.indexOf(offer);
    if (at >= 0) liveOffers.splice(at, 1);
  });
  liveOffers.push(offer);
}

/** Opening a project starts a new undo stack in Rust, so these offers are gone. */
function dismissOffers(): void {
  for (const offer of [...liveOffers]) offer.dismiss();
}

// --- actions ---------------------------------------------------------------

/**
 * Add a project folder to the list, and stay on the launch screen.
 *
 * Pointing at a folder says where a project is, not that you want to be in it:
 * the row appears at the top of the list and is opened by the same click as
 * every other project.
 */
async function importProject(): Promise<void> {
  const chosen = await openDialog({
    directory: true,
    title: t("Import a Lazuli project"),
    defaultPath: await defaultProjectsDir(),
  });
  if (typeof chosen !== "string") return;
  try {
    await whileBusy(addProject(chosen, 0));
  } catch (err) {
    toastError(t("Could not import that folder"), err);
    return;
  }
  // Repaints from the cached list and then reads a fresh one; the new row
  // arrives with that read, the same way every other change to the list does.
  render();
}

function newProject(): void {
  openHere({ kind: "new-project" });
}

/** How many opens have been asked for, so a stale answer can be spotted. */
let opensAsked = 0;

/**
 * Open a project folder, reporting whether it worked.
 *
 * Opens run off the main thread in Rust and so are no longer serialised: two
 * quick clicks are two opens in flight, and they need not come back in order.
 * Only the newest one asked for gets to become the project on screen — it is
 * also the one Rust ends up holding open, so the two stay in step.
 */
async function loadProject(path: string, quiet = false): Promise<boolean> {
  const asked = ++opensAsked;
  const about = `open:${path}`;
  try {
    const project = await whileBusy(openProject(path));
    settled(about);
    if (asked !== opensAsked) return false;
    dismissOffers();
    adopt(project);
    render();
    void askWhoYouAre(project);
    return true;
  } catch (err) {
    if (asked === opensAsked && !quiet) {
      toastError(t("Could not open that folder"), err, about);
    }
    return false;
  }
}

function openListed(path: string): Promise<void> {
  return goTo({ project: path, modal: null });
}

// --- deleting and forgetting a project -------------------------------------
//
// Both are undone from the toast rather than from the Rust undo stack, which
// belongs to an open project and so is not reachable from the launch screen.
// `launchUndo` is what makes Ctrl+Z work here too.

/** The last thing done on the launch screen that can still be taken back. */
let launchUndo: (() => void) | null = null;

function offerUndo(message: string, undo: () => void): void {
  const dismiss = toast(message, {
    action: {
      label: t("Undo"),
      run: () => {
        launchUndo = null;
        undo();
      },
    },
  });
  // Ctrl+Z does the same thing the button does, so it takes the offer down
  // with it: a toast still offering an undo that has already happened would
  // undo whatever came before it instead.
  launchUndo = () => {
    dismiss();
    undo();
  };
}

/**
 * Projects an undo has asked back, shown until the list itself has them again.
 *
 * The mirror of `pending.ts`: that one hides rows the backend still has, this
 * one shows rows it does not have yet. Undo can be pressed before the delete it
 * undoes has even reached the trash, and the row should be back the
 * moment it is pressed rather than after two round trips.
 */
const reappearing = new Map<string, { at: number; project: ListedProject }>();

/** Put a row back on screen at once, and do the real restore behind it. */
function undoRemoval<Removed>(
  project: ListedProject,
  at: number,
  key: string,
  removal: Promise<Removed | null>,
  restore: (removed: Removed) => Promise<unknown>,
): void {
  reappearing.set(project.path, { at, project });
  unmarkDeleting(key);
  render();
  void removal
    .then((removed) => (removed === null ? null : restore(removed)))
    .catch((err) => toastError(t("Could not undo"), err))
    // The row stays on screen throughout: it is held here until a list read
    // asked for *after* the restore finished has replaced the cache, so the
    // paint that stops holding it already has the row of its own. A restore
    // that failed drops it too — the toast has said so, and a row for a
    // project that is not there is worse than no row.
    .then(readProjects)
    .catch(() => {})
    .finally(() => {
      reappearing.delete(project.path);
      render();
    });
}

/**
 * Move a project folder into the trash, list entry and all.
 *
 * Nothing is asked first: Undo is the answer to a mis-click, and it is a better
 * one than a dialog in front of every delete. The row goes immediately and
 * comes back if the move is refused.
 */
function deleteProject(project: ListedProject): void {
  const key = projectKey(project.path);
  const at = Math.max(indexOf(project.path), 0);
  markDeleting(key);
  render();

  // Started, not awaited: the toast and the empty row both want to be there
  // before the move has finished.
  const deleted = trashProject(project.path).then(
    (trashed) => trashed,
    (err) => {
      toastError(t("Could not delete {name}", { name: plainText(project.name) }), err);
      return null;
    },
  );
  offerUndo(t("Deleted"), () =>
    undoRemoval(project, at, key, deleted, ({ id, index }) =>
      restoreProject(project.path, id, index),
    ),
  );
  void deleted.then(() => stopHiding(key));
}

/**
 * Keep one version of an entry that arrived in more than one.
 *
 * No optimism here, unlike a delete: the card is a question, and the honest
 * thing is to leave it on screen until the answer has actually been written.
 * The rescan that follows is what takes it away.
 */
function settleConflict(entry: Entry, version: number): void {
  const label = entry.conflict?.versions[version]?.label ?? t("that version");
  void resolveConflict(entry.id, version).then(
    () =>
      offerProjectUndo(
        t("Kept {version}", { version: label }),
        Promise.resolve(true),
      ),
    (err) => toastError(t("Could not settle that entry"), err),
  );
}

/**
 * Ask which of a project's authors this device is, when it does not know.
 *
 * Nothing carries who you are from one device to the next — there is no
 * account — so a laptop and a phone would otherwise be two people, and a
 * journal kept by one person would start showing names. Asked once: whatever
 * is answered, the authors offered are never offered here again; Settings is
 * where the answer can be changed.
 *
 * Not over another dialog. Opening a project can put a viewer or an editor back
 * on screen, and this can wait for the next time the project is opened.
 */
async function askWhoYouAre(project: Project): Promise<void> {
  let offered: string[];
  try {
    offered = await unclaimedAuthors();
  } catch {
    return;
  }
  if (offered.length === 0 || isModalOpen() || state.project?.root !== project.root) {
    return;
  }

  openModal({
    title: t("Which of these is you?"),
    body: el(
      "div",
      { class: "modal__body-inner" },
      el("p", {
        class: "hint",
        text:
          t("This project has entries by people this device does not know yet. If one of them is you, writing from another device, choose it: this device then writes as them, with their name and picture, and your entries stay under one name."),
      }),
      authorChoice(project, offered, (id) => settleWhoYouAre(id, offered)),
    ),
    foot: el(
      "div",
      { class: "modal__foot" },
      el("button", {
        class: "button",
        text: t("None of these"),
        title: t("You are new to this project. You will not be asked about these people again."),
        onclick: () => settleWhoYouAre(null, offered),
      }),
    ),
  });
}

/** Rename a project from its row, the folder following as it does in the banner. */
async function renameListed(project: ListedProject, name: string): Promise<void> {
  const about = `rename:${project.path}`;
  try {
    const path = await whileBusy(renameProject(project.path, name, project.name));
    settled(about);
    followRename(project.path, path);
  } catch (err) {
    toastError(t("Could not rename the project"), err, about);
  }
  // Even after a failure: the name can have been saved and the folder refused.
  await readProjects().catch(() => {});
  render();
}

/** Change a project's cover from its row, without leaving the launch screen. */
async function changeListedCover(project: ListedProject): Promise<void> {
  const asked = ++opensAsked;
  const about = `open:${project.path}`;
  try {
    const opened = await whileBusy(openProject(project.path));
    settled(about);
    // Gone somewhere else in the meantime.
    if (asked !== opensAsked || state.project || isModalOpen()) return;
    dismissOffers();
    covering = opened;
    openCoverPicker(listedCoverContext, () => {
      covering = null;
    });
  } catch (err) {
    if (asked === opensAsked) {
      toastError(t("Could not open that folder"), err, about);
    }
  }
}

/** Drop a project from the list, leaving the folder where it is. */
function forgetListing(project: ListedProject): void {
  const key = projectKey(project.path);
  const at = Math.max(indexOf(project.path), 0);
  markDeleting(key);
  render();

  const forgotten = forgetProject(project.path).then(
    (index) => index ?? at,
    (err) => {
      toastError(t("Could not forget {name}", { name: plainText(project.name) }), err);
      return null;
    },
  );
  offerUndo(t("Forgot {name}", { name: plainText(project.name) }), () =>
    undoRemoval(project, at, key, forgotten, (index) =>
      restoreListing(project.path, index),
    ),
  );
  void forgotten.then(() => stopHiding(key));
}

/** Where a project is in the list as last read, or -1. */
function indexOf(path: string): number {
  return (knownProjects ?? []).findIndex((project) => project.path === path);
}

/**
 * Stop hiding a row, once the list itself agrees about it.
 *
 * Dropping the key the moment the call returns is one paint too early:
 * `launchView` draws `knownProjects` before the fresh list has arrived, so a row
 * that is gone from the backend but still in that cache flashes back for the
 * length of one round trip. Reading the list first means the paint that follows
 * has nothing to flash. A row whose delete failed is still in the list and
 * comes back the same way.
 */
function stopHiding(key: string): void {
  // Not worth a toast: the paint below asks for the list again anyway, and the
  // only cost of a failure here is the flicker this avoids.
  void readProjects()
    .catch(() => {})
    .finally(() => {
      unmarkDeleting(key);
      render();
    });
}

function projectCreated(project: Project): void {
  // Already open in Rust, so this records the move and closes the dialog
  // rather than opening the folder a second time. It replaces the dialog's own
  // slot instead of following it, so Back goes to the launch screen rather
  // than back into a form whose project already exists.
  adopt(project);
  render();
  void replaceHere({ project: project.root, modal: null });
}

// --- back and forward ------------------------------------------------------
//
// A stack of the app's own places rather than the webview's history, which is
// about URLs this app does not have. A place is "which project, and which
// dialog on top of it", which is the whole of where you can be — so the stack
// runs from the launch screen inwards, and Back and Forward move between
// dialogs as readily as between screens.
//
// It is deliberately not a browser history. Back never retraces a route: it is
// the same move as Escape, always one layer out. What it leaves behind stays
// ahead of the cursor, and Forward is what goes back down to it — to the dialog
// just dismissed, or to the project just left.

/** A dialog, identified by enough to reopen it. */
type Modal =
  | { kind: "entry"; id: string }
  | { kind: "view"; id: string }
  | { kind: "cover" }
  | { kind: "new-project" }
  | { kind: "settings" }
  /** What can be restored: in the project, or the deleted projects. */
  | { kind: "trash" };

interface Place {
  /** Project folder, or null for the launch screen. */
  project: string | null;
  modal: Modal | null;
  /** How far down the page was, so coming back lands on the same cards. */
  scroll?: number;
}

/** A fresh launch-screen place; fresh because places are mutated as they are scrolled. */
const launch = (): Place => ({ project: null, modal: null });

const history: Place[] = [launch()];
let cursor = 0;

// The whole stack outlives the page: closing the app, or the dev server
// reloading it after a code change, comes back to the same place with the same
// Back and Forward still available.
const HISTORY_KEY = "lazuli.history";

function saveHistory(): void {
  localStorage.setItem(
    HISTORY_KEY,
    JSON.stringify({ places: history, cursor }),
  );
}

/** What the last session saved, or null when there is nothing usable. */
function loadSavedHistory(): { places: Place[]; cursor: number } | null {
  const raw = localStorage.getItem(HISTORY_KEY);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const { places, cursor } = parsed as Record<string, unknown>;
    if (!Array.isArray(places) || !places.every(isPlace)) return null;
    if (typeof cursor !== "number" || cursor < 0 || cursor >= places.length) {
      return null;
    }
    return { places, cursor };
  } catch {
    return null;
  }
}

function isPlace(value: unknown): value is Place {
  if (!value || typeof value !== "object") return false;
  const { project, modal, scroll } = value as Record<string, unknown>;
  if (project !== null && typeof project !== "string") return false;
  if (scroll !== undefined && typeof scroll !== "number") return false;
  if (modal === null) return true;
  if (!modal || typeof modal !== "object") return false;
  const { kind, id } = modal as Record<string, unknown>;
  if (kind === "entry" || kind === "view") return typeof id === "string";
  return (
    kind === "cover" ||
    kind === "new-project" ||
    kind === "settings" ||
    kind === "trash"
  );
}

/**
 * How many `apply` calls are in flight, so their own closes and opens are not
 * recorded as moves. A count rather than a flag: `apply` awaits, so a second
 * one can start before the first has finished.
 */
let navigating = 0;

/** Which dialog is on screen, so an unchanged one is not torn down and rebuilt. */
let shownModal: string | null = null;

/** Identifies a dialog well enough to tell "still the same one" from "a different one". */
function modalKey(place: Place): string | null {
  const { project, modal } = place;
  if (!modal) return null;
  // Qualified by the project, so the same kind of dialog over a different
  // project is not mistaken for the one already up.
  const which =
    modal.kind === "entry" || modal.kind === "view"
      ? `${modal.kind}:${modal.id}`
      : modal.kind;
  return `${project}::${which}`;
}

/**
 * Record which entry the viewer is showing, without recording a move.
 *
 * The arrows walk the timeline a picture at a time; a place each would turn
 * Back from a long read into a long walk home. So the current place is edited
 * where it stands, which leaves Back meaning "out of the viewer" throughout.
 */
function noteViewerMoved(id: string): void {
  const place = here();
  if (place.modal?.kind !== "view") return;
  place.modal = { kind: "view", id };
  shownModal = modalKey(place);
  viewerLeftOn = id;
  saveHistory();
}

function here(): Place {
  return history[cursor];
}

/**
 * The open project's folder has moved, because renaming the project renamed it.
 *
 * A place remembers a folder, and every place that named the old one still
 * means this project. Without this, the next dialog opened would try to open a
 * folder that is no longer there and silently do nothing.
 */
function followRename(from: string, to: string): void {
  projectMoved(from, to);
  for (const place of history) {
    if (place.project === from) place.project = to;
  }
  saveHistory();
}

/** Go somewhere new. Anything that was ahead of here is dropped, as in a browser. */
async function goTo(place: Place): Promise<void> {
  history.length = cursor + 1;
  history.push(place);
  cursor = history.length - 1;
  saveHistory();
  await apply(place);
}

/**
 * Go somewhere instead of where we are, rather than after it.
 *
 * For a place the one we are on was only ever a step towards: the new-project
 * dialog is replaced by the project it made, so Back from that project reaches
 * the launch screen rather than reopening the form that has already been used.
 */
async function replaceHere(place: Place): Promise<void> {
  history[cursor] = place;
  history.length = cursor + 1;
  saveHistory();
  await apply(place);
}

/**
 * Move the cursor without recording anything, so the way ahead is kept.
 *
 * A step whose project has since been deleted is not a step at all: the cursor
 * goes back where it was and nothing is said. There is nothing to show and
 * nothing to do about it, and an error for a folder the user themselves threw
 * away is noise in front of a screen that has not changed.
 */
function stepTo(index: number): void {
  const from = cursor;
  cursor = index;
  saveHistory();
  void apply(here(), { quiet: true }).then((shown) => {
    // Unless something else has navigated since, in which case that move is
    // the one on screen and this one has already been superseded.
    if (shown || cursor !== index) return;
    cursor = from;
    saveHistory();
  });
}

/** Whether `outer` is what `inner` is laid over, and so what leaving it shows. */
function isBeneath(outer: Place, inner: Place): boolean {
  if (!inner.modal) return outer.project === null && !outer.modal;
  if (outer.project !== inner.project) return false;
  const fromSettings =
    inner.modal.kind === "cover" || inner.modal.kind === "trash";
  return !outer.modal || (fromSettings && outer.modal.kind === "settings");
}

/**
 * Leave `place`, which is what is on screen, for what is beneath it.
 *
 * Looked for rather than taken to be the one before: a place can open nothing,
 * its entry having been deleted or never written, and what is opened next then
 * lands on top of it. Going there would show a dialog again that has already
 * been closed. The places passed over are dropped, so that Forward comes
 * straight back. False on the launch screen, which has nothing beneath it.
 */
function stepOutOf(place: Place): boolean {
  if (!place.project && !place.modal) return false;
  let beneath = cursor - 1;
  while (beneath >= 0 && !isBeneath(history[beneath], place)) beneath -= 1;
  if (beneath >= 0) {
    history.splice(beneath + 1, cursor - beneath - 1);
    cursor = beneath + 1;
  } else {
    const outer = place.modal
      ? { project: place.project, modal: null }
      : launch();
    history.splice(cursor, 0, outer);
    cursor += 1;
  }
  stepTo(cursor - 1);
  return true;
}

/**
 * Out one layer, and the whole of what Back and Escape both do.
 *
 * Neither retraces where you have been: the stack runs from the launch screen
 * inwards to whatever is on top, and this only ever comes back up it. Going
 * back down is Forward's job.
 */
function goUp(): boolean {
  // The menu is the topmost layer, and is not itself a place.
  if (isContextMenuOpen()) {
    closeContextMenu();
    return true;
  }
  if (isModalOpen()) {
    closeModal();
    return true;
  }
  // A field that owns its keystrokes is a layer too: this gets out of the
  // project name before it gets out of the project.
  if (isEditing()) {
    (document.activeElement as HTMLElement | null)?.blur();
    return true;
  }
  // No dialog is up, whatever the place says.
  return stepOutOf({ project: here().project, modal: null });
}

/** Back down into whatever was last left: the dialog, or the project. */
function goForward(): void {
  closeContextMenu();
  if (cursor < history.length - 1) stepTo(cursor + 1);
}

/**
 * Show a place. False when its project could not be opened.
 *
 * `quiet` swallows the failure's toast, for a move the user did not ask to make
 * into that particular folder — see `stepTo`.
 */
async function apply(
  place: Place,
  options: { quiet?: boolean } = {},
): Promise<boolean> {
  navigating += 1;
  try {
    if (place.project !== (state.project?.root ?? null)) {
      if (place.project === null) {
        state.project = null;
        render();
      } else if (!(await loadProject(place.project, options.quiet))) {
        // The folder has been moved or deleted since. Better to stay put than
        // to show a project that is not there.
        return false;
      }
      restoreScroll(place.scroll ?? 0);
    } else {
      // Same page, so it stays where it is — a dialog opening or closing does
      // not move the timeline behind it — and the place records that.
      place.scroll = root.scrollTop;
    }

    const wanted = modalKey(place);
    if (wanted === shownModal) return true;
    if (place.modal) {
      showModal(place.modal);
      // An entry deleted since this place was recorded opens nothing.
      shownModal = isModalOpen() ? wanted : null;
    } else {
      closeModal();
      shownModal = null;
      // Every way out of the viewer arrives here, so this is where the page is
      // put back on the entry it ended on. After the scroll was recorded just
      // above, which is the position this replaces.
      landOnViewerEntry();
    }
    return true;
  } finally {
    navigating -= 1;
  }
}

// --- scroll position -------------------------------------------------------
//
// `#app` is the scroll container — the document itself never scrolls, so that
// the title bar can come down over the scrollbar — so `root.scrollTop` is the
// position. It is recorded into the current place as the user
// scrolls, and put back whenever a place is shown again.

/** Undoes the listeners of the restore in progress, if there is one. */
let stopPinning: (() => void) | null = null;

/** Inputs that mean the user has taken the scroll position over. */
const USER_SCROLL_INPUTS = ["wheel", "keydown", "pointerdown", "touchstart"];

/**
 * Scroll to `top`, and keep it there while the cards' images load.
 *
 * A card has no height until its image arrives, so straight after a render the
 * page is shorter than it will be and `top` lands on the wrong cards. Each
 * image that loads pushes everything below it down, so the position is set
 * again on every load until the last one — unless the user scrolls first, at
 * which point it is theirs.
 */
function restoreScroll(top: number): void {
  stopPinning?.();
  root.scrollTop = top;

  const pending = Array.from(root.querySelectorAll("img")).filter(
    (image) => !image.complete,
  );
  if (pending.length === 0) return;

  let remaining = pending.length;
  const stop = (): void => {
    stopPinning = null;
    for (const image of pending) {
      image.removeEventListener("load", settle);
      image.removeEventListener("error", settle);
    }
    for (const type of USER_SCROLL_INPUTS) {
      window.removeEventListener(type, stop);
    }
  };
  const settle = (): void => {
    root.scrollTop = top;
    if (--remaining === 0) stop();
  };
  for (const image of pending) {
    image.addEventListener("load", settle);
    image.addEventListener("error", settle);
  }
  for (const type of USER_SCROLL_INPUTS) {
    window.addEventListener(type, stop);
  }
  stopPinning = stop;
}

let scrollSave: ReturnType<typeof setTimeout> | null = null;

root.addEventListener("scroll", () => {
  // While a place is being applied the page is mid-rebuild, and where the
  // browser clamps it to says nothing about where the user was.
  if (navigating > 0) return;
  here().scroll = root.scrollTop;
  // Scrolling fires every frame; one write once it settles is plenty.
  if (scrollSave !== null) clearTimeout(scrollSave);
  scrollSave = setTimeout(() => {
    scrollSave = null;
    saveHistory();
  }, 200);
});

// The last scroll before the page goes must not wait for the timer.
window.addEventListener("pagehide", saveHistory);

function showModal(modal: Modal): void {
  const project = state.project;
  switch (modal.kind) {
    case "entry":
      openEntryEditor(modal.id, editorContext);
      break;
    case "view":
      viewerLeftOn = modal.id;
      openLightbox(modal.id, viewerContext);
      break;
    case "cover":
      if (project) openCoverPicker(editorContext);
      break;
    case "new-project":
      openNewProjectDialog(projectCreated);
      break;
    case "settings":
      openSettingsDialog(project, {
        changeCover: () => openHere({ kind: "cover" }),
        restoreDeleted: () => openHere({ kind: "trash" }),
      });
      break;
    case "trash":
      openTrashDialog(project?.root ?? null, () => {
        // An open project redraws from the rescan; the list has to be asked.
        if (!state.project) render();
      });
      break;
  }
}

/** Open a dialog over wherever we are. */
function openHere(modal: Modal): void {
  void goTo({ project: here().project, modal });
}

// Dismissing a dialog — the Close button, the backdrop, a delete that closes it
// — is the same move as pressing Back, so Forward brings the dialog back.
onModalDismissed(() => {
  if (navigating > 0 || !here().modal) return;
  // `shownModal` stays as it is: clearing it here would make the step below
  // look like a move to the place already on screen, and `apply` would return
  // without doing the work of leaving — including putting the page back on the
  // entry the viewer ended on.
  stepOutOf(here());
});

/**
 * The entry the viewer was last showing, until the page has been put back on it.
 *
 * The viewer can walk a long way from the card it was opened on, and every way
 * out of it — Escape, the backdrop, Back, a Forward that steps past it — should
 * leave the page on the entry it ended on rather than where it was left.
 */
let viewerLeftOn: string | null = null;

/** Put the page on the entry the viewer ended on, if it has not been already. */
function landOnViewerEntry(): void {
  const id = viewerLeftOn;
  viewerLeftOn = null;
  if (!id) return;
  const card = root.querySelector(`[data-entry="${CSS.escape(id)}"]`);
  card?.scrollIntoView({ block: "center" });
}

/** Open the form on a new entry, which exists once it is created or filled in. */
async function addEntry(): Promise<void> {
  try {
    const id = await startDraft();
    // The second click of a double click, or a project left in the meantime.
    if (isModalOpen() || !state.project) return;
    openHere({ kind: "entry", id });
  } catch (err) {
    toastError(t("Could not add an entry"), err);
  }
}

async function runUndo(): Promise<void> {
  // The Rust undo stack belongs to the open project, so the launch screen keeps
  // the last thing done there itself.
  if (!state.project && !covering) {
    const undo = launchUndo;
    launchUndo = null;
    if (undo) undo();
    else toast(t("Nothing to undo."));
    return;
  }
  await undoInProject();
}

/**
 * Take back the last deletion or paste made inside a project, or conflict
 * settled there.
 *
 * A toast's own Undo button comes straight here: the toast can outlive the
 * project's page, and Rust keeps the project open behind the launch screen.
 */
async function undoInProject(): Promise<void> {
  try {
    const outcome = await undoDelete();
    if (!outcome) {
      toast(t("Nothing to undo."));
      return;
    }
    // The offer this just took up goes, so it cannot be taken twice.
    liveOffers.pop()?.dismiss();
    if (outcome.message) toast(outcome.message);
    // What came back may be the cover of a row on the launch screen, which no
    // rescan redraws.
    if (!state.project) render();
  } catch (err) {
    // Rust keeps no record of an undo that failed, so its offer goes too.
    liveOffers.pop()?.dismiss();
    toastError(t("Could not undo"), err);
  }
}

// --- wiring ----------------------------------------------------------------

// A rescan found the folder genuinely different. Redraw, and put any open
// editor back the way it was.
void listen<Project>("project-changed", (event) => {
  // Rust keeps a project open after the app has navigated out of it, so a
  // rescan of that folder still arrives while the launch screen is showing.
  // Nothing on this screen is about that project, and adopting it would put
  // the project view back over the screen the user just left. Unless its cover
  // is being changed from there, which the picker and the row both show.
  if (!state.project) {
    if (covering?.root !== event.payload.root) return;
    covering = event.payload;
    render();
    refreshCoverPicker(listedCoverContext);
    return;
  }
  const was = state.project.root;
  adopt(event.payload);
  // The same project at a different path is a rename, and nothing else: a
  // different project arrives through an open, not through a rescan.
  if (was && was !== event.payload.root) followRename(was, event.payload.root);
  render();
  showPasted();
  const modal = here().modal;
  if (modal?.kind === "entry") refreshEntryEditor(modal.id, editorContext);
  else if (modal?.kind === "view") refreshLightbox(modal.id, viewerContext);
  else if (modal?.kind === "cover") refreshCoverPicker(editorContext);
});

// Coming back to the window, ask the folder again rather than trusting that
// nothing was missed while it was away. A watcher can be outlived by a sleep,
// by a drive going away and coming back, or by a syncer writing while the
// window sat behind another one -- and on a phone the process is frozen or
// killed outright the moment it is backgrounded, which is precisely when a
// syncer runs. A settled project costs a stat per entry and emits nothing.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  void readToday();
  if (state.project || covering) void rescanNow();
  // The list too: a syncer may have brought a project, or Android's settings
  // may just have granted the folder they are in.
  if (!state.project) render();
});

// Files dragged in from Explorer arrive here, not through the DOM drop event.
// A phone has nowhere to drag a file from and no path to hand over if it did;
// pictures get there through the system picker instead.
if (HAS_OS_FILE_DROP) {
  void getCurrentWebview().onDragDropEvent((event) => {
    if (event.payload.type !== "drop" || !(state.project || covering)) return;
    const paths = event.payload.paths;
    if (paths.length === 0) return;
    // Into the open entry if there is one, otherwise the cover.
    const modal = here().modal;
    const into =
      modal?.kind === "entry" || modal?.kind === "view" ? modal.id : null;
    void addDroppedPaths(into, paths);
  });
}

// The mouse's thumb buttons. The webview would otherwise take them as history
// navigation and leave the single-page app, so both halves of the click are
// swallowed and turned into a move within the app instead.
const THUMB_BUTTONS = new Map([
  [3, goUp],
  [4, goForward],
]);

if (HAS_MOUSE_HISTORY) {
  for (const type of ["mousedown", "auxclick"]) {
    window.addEventListener(type, (event) => {
      if (THUMB_BUTTONS.has((event as MouseEvent).button))
        event.preventDefault();
    });
  }

  window.addEventListener("mouseup", (event) => {
    const move = THUMB_BUTTONS.get(event.button);
    if (!move) return;
    event.preventDefault();
    move();
  });
}

// A two-finger sideways swipe on a trackpad, which reaches the page as a
// horizontal wheel. Fingers to the right is out one layer and fingers to the
// left is back down, the way every browser reads the same gesture.
//
// One gesture is one move: crossing the threshold makes the move, and the rest
// of that gesture is then ignored. Which needs an answer to where one gesture
// ends, and a pause in the stream is not it — a flick keeps reporting momentum
// for a second and a half, far longer than the pause between two swipes, so a
// second swipe lands in the tail of the first with a gap of 30ms.
//
// Momentum only ever slows down, so the next gesture starts where the wheel
// speeds up again — fingers are back on the glass — or where it turns around,
// which momentum never does either. The quiet gap stays as a backstop.
//
// Speed, not delta: a stalled frame folds several deltas into one fat event,
// and a measured tail ran 12, 11, then 39 after a 67ms gap, which is the same
// speed and no push at all. Divided by the time since the last event, the
// stream is a curve that only falls. Two things still break it:
//
// - A push is not smooth. One ran 16, 63, 66, 82, 232, 0, 1, 42, 31 — two
//   deltas of nothing in the middle of it, then a rise. So a rise is measured
//   against the fastest of the last few events, which the dip does not erase.
// - The move is made on the way up, and the rest of the rise would look like a
//   push. So nothing counts as one until the flick has clearly turned down.
const SWIPE_STEP = 120;
const SWIPE_GAP = 400;
/** How much faster than the recent envelope, in px/ms, fingers have to be. */
const SWIPE_RISE = 0.5;
/** How many recent speeds make up that envelope. */
const SWIPE_WINDOW = 4;
/** The fraction of its peak speed below which a flick has turned down. */
const SWIPE_FALL = 0.6;
/** A delta after a stall is spread over at most this long, ms. */
const SWIPE_STALL = 100;

let swipeTowards = 0;
let lastWheelAt = 0;
let lastDelta = 0;
let swiped = false;
/** Since the move was made: the last few speeds, the fastest, and whether it has turned down. */
let recentSpeeds: number[] = [];
let peakSpeed = 0;
let fallen = false;

window.addEventListener("wheel", (event) => {
  // A phone has no trackpad; a finger's swipe is `onSwipe`, below.
  if (!HAS_MOUSE_HISTORY) return;

  // The viewer claims the up-and-down wheel to walk the timeline, and
  // preventing the default is how it says so — its listener is registered as
  // this module imports it, so it has always run by the time this one does.
  if (event.defaultPrevented) return;

  const delta = event.deltaX;
  const since = event.timeStamp - lastWheelAt;
  if (since > SWIPE_GAP) {
    swipeTowards = 0;
    lastDelta = 0;
    swiped = false;
  }
  lastWheelAt = event.timeStamp;

  // A swipe that is mostly up or down is scrolling the timeline, however
  // crooked it happens to be. A wheel that reports nothing sideways at all
  // lands here too, and leaves the gesture it interrupts as it found it.
  if (Math.abs(delta) <= Math.abs(event.deltaY)) {
    swipeTowards = 0;
    return;
  }

  const reversed = delta * lastDelta < 0;
  lastDelta = delta;
  const speed = Math.abs(delta) / Math.min(Math.max(since, 1), SWIPE_STALL);

  if (swiped) {
    peakSpeed = Math.max(peakSpeed, speed);
    if (speed < SWIPE_FALL * peakSpeed) fallen = true;
    const pushed = fallen && speed > Math.max(...recentSpeeds) + SWIPE_RISE;
    recentSpeeds.push(speed);
    if (recentSpeeds.length > SWIPE_WINDOW) recentSpeeds.shift();
    if (!pushed && !reversed) return;
    swiped = false;
    swipeTowards = 0;
  } else if (reversed) {
    // Turning back mid-gesture starts the count again rather than cancelling
    // out what has already been wound up.
    swipeTowards = 0;
  }

  swipeTowards += delta;
  if (Math.abs(swipeTowards) < SWIPE_STEP) return;

  swiped = true;
  swipeTowards = 0;
  recentSpeeds = [speed];
  peakSpeed = speed;
  fallen = false;
  if (delta > 0) goForward();
  else goUp();
});

// The same gesture made with a finger on the screen.
onSwipe({ left: goForward, right: goUp });

/**
 * Fullscreen, asked for and read back from the window rather than tracked here.
 *
 * The window can leave fullscreen without going through this — the OS has its
 * own ways — so a boolean kept on this side would eventually disagree with the
 * window and hand the user an F11 that does nothing.
 */
async function toggleFullscreen(): Promise<void> {
  const appWindow = getCurrentWindow();
  await appWindow.setFullscreen(!(await appWindow.isFullscreen()));
}

window.addEventListener("keydown", (event) => {
  const ctrl = event.ctrlKey || event.metaKey;

  // Before anything else, and without the usual "not while editing" guard: F11
  // is not a key that types anything, so it should work from inside a note and
  // from inside the viewer just as it does from the timeline.
  if (event.key === "F11" && HAS_WINDOW_CHROME) {
    event.preventDefault();
    void toggleFullscreen().catch((err) =>
      toastError(t("Could not switch fullscreen"), err),
    );
    return;
  }

  // Alt with the arrows, as a browser has them. The viewer leaves arrows with
  // a modifier alone, so this works from inside it too.
  const arrow = event.key === "ArrowLeft" || event.key === "ArrowRight";
  if (event.altKey && !ctrl && arrow) {
    event.preventDefault();
    if (event.key === "ArrowLeft") goUp();
    else goForward();
    return;
  }

  // Ctrl+Z inside a text field stays the browser's own text undo. Hijacking it
  // globally would make writing a note maddening; the toast keeps the delete
  // undo reachable in that case.
  if (ctrl && event.key === "z" && !event.shiftKey && !isEditing()) {
    event.preventDefault();
    void runUndo();
    return;
  }

  if (event.key === "Escape") {
    event.preventDefault();
    goUp();
  }
});


onDateFormatChange(render);

// Polled rather than timed for the next 5am: a timer that long does not count
// the hours a laptop spends asleep.
setInterval(() => void readToday(), 60_000);

// After the inline script in `index.html`, which has already put the theme on
// the root element; this adds the accent's derived shades and starts following
// the OS while the choice is `system`.
startTheme();

// The window is built without decorations, so the bar that minimises, maximises
// and closes it is one of ours. There is no such bar on a phone, and no way to
// reach one if there were: it comes down when the pointer reaches the top edge,
// and a finger has no position until it is already pressing something.
if (HAS_WINDOW_CHROME) startTitlebar();

// Android's back button and edge swipe. `MainActivity.kt` calls this on every
// press, and leaves the app when the answer is that nothing was left to leave.
(window as { lazuliBack?: () => boolean }).lazuliBack = () => {
  if (isContextMenuOpen() || isModalOpen()) {
    goUp();
    return true;
  }
  // Unlike Escape, not a layer of its own: the first press has already closed
  // the keyboard, and the field is still focused with nothing to show for it.
  const editing = isEditing();
  (document.activeElement as HTMLElement | null)?.blur();
  return goUp() || editing;
};

// Pick up where the last session left off. The first paint is only drawn here
// when it is the launch screen; a project is drawn once it has loaded, rather
// than flashing the launch screen in front of it.
const saved = loadSavedHistory();
if (saved) {
  history.splice(0, history.length, ...saved.places);
  cursor = saved.cursor;
}
if (!here().project) render();

// The other half of the startup timing that `lib.rs` prints to stderr: how long
// the page's own HTML took to arrive, and when the first render happened, both
// counted from the moment the webview began navigating.
if (import.meta.env.DEV) {
  const [navigation] = performance.getEntriesByType("navigation");
  const responseStart =
    navigation instanceof PerformanceNavigationTiming
      ? Math.round(navigation.responseStart)
      : "?";
  console.info(
    `lazuli: html arrived at ${responseStart} ms, script ran at ${Math.round(performance.now())} ms`,
  );
}

// `lazuli <folder>` opens straight into that project; otherwise the saved
// place is shown again, dialog included. Today is waited for with it, so that a
// project's first paint already has its date.
void Promise.all([startupProject(), readToday()]).then(async ([path]) => {
  if (path) {
    await openListed(path);
    return;
  }
  if (!(await apply(here()))) {
    // The project folder has gone since last time. Its history is no use
    // without it, so start over from the launch screen.
    history.splice(0, history.length, launch());
    cursor = 0;
    saveHistory();
    render();
  }
});

// What can still be taken back: a project's deleted entries and pictures, or
// the deleted projects.
//
// Undo reaches only what this session did. The trash is a folder on disk, so it
// holds deletions from every session and, once a project is shared, from every
// machine.

import type { TrashedItem } from "./api";
import {
  deletedProjects,
  restoreDeletedProject,
  restoreTrashed,
  showSmall,
  trashContents,
} from "./api";
import { formatRealWorld } from "./dates";
import { t } from "./i18n";
import { plainText } from "./markdown";
import { openModal } from "./modal";
import { el, settled, toast, toastError } from "./ui";

/** How long the trash keeps things: `RETENTION_DAYS` in `trashcan.rs`. */
const RETENTION_DAYS = 30;

/** `project` is the folder to restore things into, or null for whole projects. */
export function openTrashDialog(
  project: string | null,
  onRestored: () => void,
): void {
  const list = el(
    "div",
    { class: "modal__body-inner" },
    el("p", { class: "empty", text: t("Reading…") }),
  );
  const about = `trash:${project}`;

  const refresh = async (): Promise<void> => {
    try {
      const items = await (project === null
        ? deletedProjects()
        : trashContents(project));
      settled(about);
      list.replaceChildren(
        items.length === 0
          ? el("p", { class: "empty", text: t("Nothing to restore.") })
          : el("ul", { class: "trash" }, ...items.map(row)),
      );
    } catch (err) {
      toastError(t("Could not read what was deleted"), err, about);
    }
  };

  const restore = async (
    item: TrashedItem,
    button: HTMLButtonElement,
  ): Promise<void> => {
    button.disabled = true;
    try {
      await (project === null
        ? restoreDeletedProject(item.trash, item.id)
        : restoreTrashed(project, item.id));
      toast(t("Restored"));
      onRestored();
    } catch (err) {
      toastError(t("Could not restore it"), err);
    }
    // Whether or not it worked: a failure can mean it is already gone, and the
    // re-read is what takes the row away.
    await refresh();
  };

  const row = (item: TrashedItem): HTMLElement => {
    const button: HTMLButtonElement = el("button", {
      class: "button button--ghost",
      text: t("Restore"),
      onclick: () => void restore(item, button),
    });
    return el(
      "li",
      { class: "trash__row" },
      // The space is kept where there is no picture, so the names line up.
      el(
        "div",
        { class: "trash__picture" },
        item.picture &&
          showSmall(
            el("img", {
              alt: "",
              loading: "lazy",
              decoding: "async",
            }) as HTMLImageElement,
            item.picture.root,
            ...item.picture.path.split("/"),
          ),
      ),
      el(
        "div",
        { class: "trash__what" },
        el("span", { class: "trash__name", text: nameOf(item) }),
        el("span", { class: "trash__when", text: when(item) }),
      ),
      button,
    );
  };

  openModal({
    title:
      project === null
        ? t("Restore a deleted project")
        : t("Restore deleted items"),
    body: list,
  });
  void refresh();
}

/** What to call the thing, as the user would: an entry's folder is a UUID. */
function nameOf({ what }: TrashedItem): string {
  if (what.kind === "file") return what.name;
  if (what.kind === "project") return plainText(what.name);
  const text = plainText(what.text).trim();
  if (what.kind === "version") {
    return t("Version not kept: {text}", { text: text || t("No note") });
  }
  // The calendar date even in a project that reads in day numbers: those are
  // places on a timeline this has left.
  return [what.date && formatRealWorld(what.date), text || t("No note")]
    .filter(Boolean)
    .join(" — ");
}

/** "Deleted 3 days ago", and how long is left where something is counting. */
function when(item: TrashedItem): string {
  const elapsed = Date.now() - new Date(item.deleted).getTime();
  const days = Math.max(0, Math.floor(elapsed / 86_400_000));
  const deleted =
    days === 0
      ? t("Deleted today")
      : days === 1
        ? t("Deleted yesterday")
        : t("Deleted {days} days ago", { days });
  // Opening a project is what empties its trash; nothing empties the one that
  // deleted projects are in.
  const left = RETENTION_DAYS - days;
  if (item.what.kind === "project" || left <= 0) return deleted;
  return `${deleted} · ${left === 1 ? t("1 day left") : t("{days} days left", { days: left })}`;
}

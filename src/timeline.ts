// The timeline: entry cards, and the gaps between them.

import type { Entry, Project } from "./api";
import { assetUrl, showSmall } from "./api";
import {
  daysBetween,
  formatDate,
  formatDateAlternate,
  formatGap,
  toggleDateFormat,
} from "./dates";
import { openContextMenu } from "./context-menu";
import { t } from "./i18n";
import { plainText, renderBlocks } from "./markdown";
import { entryKey, isDeleting } from "./pending";
import { authorAvatar } from "./profile";
import { el } from "./ui";


export interface TimelineHandlers {
  addEntry: () => void;
  /** A click on the picture: the picture, full size. */
  viewEntry: (entry: Entry) => void;
  /** A click anywhere else on the card. */
  editEntry: (entry: Entry) => void;
  deleteEntry: (entry: Entry) => void;
  /** A press on a card that shares its day, which may become a drag. */
  dragEntry: (event: PointerEvent, card: HTMLElement) => void;
  /** Settle an entry that arrived in more than one version. */
  resolveConflict: (entry: Entry, version: number) => void;
}

/**
 * The entries the timeline draws, oldest first.
 *
 * Entries being deleted are already gone as far as the page is concerned, so
 * the gaps either side of them close up rather than straddling a hole.
 */
export function visibleEntries(project: Project): Entry[] {
  return project.entries.filter((entry) => !isDeleting(entryKey(entry.id)));
}

/** The same entries in the order they appear on the page, newest first. */
export function displayedEntries(project: Project): Entry[] {
  return visibleEntries(project).reverse();
}

export function renderTimeline(
  project: Project,
  handlers: TimelineHandlers,
  today: string | null,
): HTMLElement {
  const container = el("div", { class: "timeline__list" });

  const entries = visibleEntries(project);
  container.append(todayCard(project, handlers, today));

  if (entries.length === 0) return container;

  // Days and gaps are worked out oldest first, then flipped for display.
  const days: Entry[][] = [];
  for (const entry of entries) {
    const day = days[days.length - 1];
    if (day?.[0].journal_date === entry.journal_date) day.push(entry);
    else days.push([entry]);
  }

  const showAuthors = hasSeveralAuthors(entries);
  const pieces: HTMLElement[] = [];
  days.forEach((day, index) => {
    if (index > 0) {
      pieces.push(
        gapConnector(
          daysBetween(days[index - 1][0].journal_date, day[0].journal_date),
        ),
      );
    }
    pieces.push(daySection(project, day, showAuthors, handlers));
  });

  // How long since the latest entry. One written today sits against the card,
  // as entries sharing a day do. One dated ahead of today leaves no gap to
  // label either, but is another day's, so the card stands apart.
  const latest = entries[entries.length - 1].journal_date;
  const since = today ? daysBetween(latest, today) : -1;
  container.append(
    since > 0
      ? gapConnector(since)
      : el("div", { class: since === 0 ? "today__same-day" : "today__apart" }),
    ...pieces.reverse(),
  );
  return container;
}

/**
 * Today, at the top of the page, and where an entry is added.
 *
 * A click anywhere on it but the date adds one. The button has no handler of
 * its own: its click reaches the card's, and a second would add two entries.
 * `today` is null only when Rust could not be asked, and the button works
 * without it.
 */
function todayCard(
  project: Project,
  handlers: TimelineHandlers,
  today: string | null,
): HTMLElement {
  const first = project.entries[0];
  return el(
    "section",
    { class: "card card--today", onclick: () => handlers.addEntry() },
    el(
      "header",
      { class: "card__head" },
      today !== null &&
        dateToggle({
          journal_date: today,
          // The first entry is Day 1, so in an empty project today would be.
          day_number: first
            ? first.day_number + daysBetween(first.journal_date, today)
            : 1,
        }),
      el("button", {
        class: "button button--primary",
        text: t("New entry"),
      }),
    ),
  );
}

/**
 * One day's entries, sitting together with no connector between them.
 *
 * Several of them can be dragged into another order. Not while one of them is
 * in two versions: its file may not parse, and there would be nowhere to write
 * its place down until it is settled.
 */
function daySection(
  project: Project,
  entries: Entry[],
  showAuthors: boolean,
  handlers: TimelineHandlers,
): HTMLElement {
  const sortable =
    entries.length > 1 && !entries.some((entry) => entry.conflict);
  const cards = entries.map((entry) => {
    const card = entryCard(project, entry, showAuthors, handlers);
    if (sortable) {
      card.addEventListener("pointerdown", (event) =>
        handlers.dragEntry(event, card),
      );
    }
    return card;
  });
  return el(
    "div",
    { class: sortable ? "day day--sortable" : "day" },
    ...cards.reverse(),
  );
}

/**
 * The dashed run between two entries, always the same height and always
 * labelled.
 *
 * The length used to grow with the gap, so a long pause took up a lot of the
 * page. The label carries that now — and reads exactly the same for one day as
 * for a hundred, which is what makes two connectors comparable at a glance.
 */
function gapConnector(days: number): HTMLElement {
  return el(
    "div",
    { class: "gap" },
    el("div", { class: "gap__rule" }),
    el("span", { text: formatGap(days) }),
  );
}

/**
 * Whether these entries are by more than one person, which is when each card
 * says who wrote it.
 *
 * A journal one person keeps is not a list of who did what, and a name on every
 * card of it would be noise the whole way down. The moment somebody else writes
 * here it stops being noise and starts being the point.
 *
 * Asked of the entries and not of `project.authors`: a record there can belong
 * to somebody who only changed their name with the project open, and it outlives
 * the last entry they wrote.
 */
function hasSeveralAuthors(entries: Entry[]): boolean {
  const authors = new Set(entries.map((entry) => entry.author));
  // An entry from before authors were recorded says nothing about who wrote it.
  authors.delete(null);
  return authors.size > 1;
}

/**
 * Who wrote this one.
 *
 * An entry with no author is one written before authors were recorded, and it
 * is left unlabelled rather than guessed at.
 */
function authorLabel(project: Project, entry: Entry): HTMLElement | false {
  const who = entry.author ? project.authors[entry.author] : undefined;
  if (!who) return false;
  return el(
    "span",
    { class: "card__author", title: t("Who wrote this") },
    authorAvatar(
      who.avatar &&
        entry.author &&
        assetUrl(project.root, "authors", entry.author, who.avatar),
      who.name,
    ),
    // The name they chose for this project when they chose one, and their own
    // otherwise — see `authors.rs`.
    el("span", { text: who.display_name ?? who.name }),
  );
}

/**
 * The choice an entry that arrived twice has to be settled with.
 *
 * Shown on the card rather than behind a dialog, because an unsettled entry is
 * something to notice while reading the timeline, not something to go looking
 * for. Prose is never merged for you — that is `wip.md`'s own rule — so both
 * versions are here in full and one of them wins.
 */
function conflictChoice(entry: Entry, handlers: TimelineHandlers): HTMLElement {
  const conflict = entry.conflict;
  if (!conflict) return el("div");
  return el(
    "div",
    {
      class: "conflict",
      // The card beneath opens the editor, which is not what any click in here
      // means.
      onclick: (event: Event) => event.stopPropagation(),
    },
    el("p", {
      class: "conflict__why",
      text:
        conflict.kind === "markers"
          ? t("This entry came back from a merge in two versions. Keep one.")
          : t("Two copies of this entry arrived. Keep one."),
    }),
    ...conflict.versions.map((version, index) =>
      el(
        "div",
        { class: "conflict__version" },
        el("div", { class: "conflict__label", text: version.label }),
        el("div", {
          class: version.text ? "conflict__text" : "conflict__text conflict__text--empty",
          text: version.text || t("No note"),
        }),
        el("button", {
          class: "button",
          text: t("Keep this one"),
          onclick: () => handlers.resolveConflict(entry, index),
        }),
      ),
    ),
    el("p", {
      class: "hint",
      text: t("The one you do not keep stays in the project's .lazuli-trash folder for thirty days."),
    }),
  );
}

function entryCard(
  project: Project,
  entry: Entry,
  showAuthors: boolean,
  handlers: TimelineHandlers,
): HTMLElement {
  const card = el(
    "article",
    {
      class: entry.conflict ? "card card--conflicted" : "card",
      // So the viewer can put the page back on whichever card it ended on.
      "data-entry": entry.id,
      // The card edits, the picture views. Everything on a card other than the
      // picture is something you would change rather than look at, so the whole
      // of the rest of it — the date's row, the note, the padding between them
      // — is one target, and only the picture opts out. No tooltip on either:
      // one that follows the pointer across every card on the page is in the
      // way of reading them.
      onclick: () => handlers.editEntry(entry),
      oncontextmenu: (event: Event) =>
        openContextMenu(event as MouseEvent, [
          {
            label: t("Delete"),
            danger: true,
            run: () => handlers.deleteEntry(entry),
          },
        ]),
    },
    // No pencil: the card itself is the edit button, so a second one beside the
    // date was a control that did what clicking next to it already did.
    el(
      "header",
      { class: "card__head" },
      dateToggle(entry),
      showAuthors && authorLabel(project, entry),
    ),
    // A `div` and not a `p`: the note can hold a heading or a list, and a
    // paragraph cannot legally contain either — the browser would close the
    // `p` before them and the card's own text would end up outside it.
    !entry.conflict &&
      !!entry.text &&
      el("div", { class: "card__text" }, renderBlocks(entry.text)),
    // In place of the note, because the whole question is which note this is.
    !!entry.conflict && conflictChoice(entry, handlers),
    // No picture, no frame for one: an entry that is only a sentence is a
    // small card, not a card with a hole in it.
    entry.image !== null &&
      el(
        "div",
        { class: "card__figure" },
        showSmall(
          el("img", {
            class: "card__image",
            // The note without its markers: an `alt` is read aloud, and nobody
            // wants to hear the asterisks.
            alt: plainText(entry.text) || t("Entry illustration"),
            // Thousands of photos would otherwise all decode at once; the
            // browser skips the offscreen ones.
            loading: "lazy",
            decoding: "async",
            // The one part of a card that is to be looked at rather than
            // changed, so it takes the click back off the card.
            onclick: (event: Event) => {
              event.stopPropagation();
              handlers.viewEntry(entry);
            },
          }) as HTMLImageElement,
          project.root,
          "entries",
          entry.id,
          entry.image,
        ),
      ),
  );

  return card;
}

/**
 * The date label. Clicking it flips every date on the page, so the click must
 * not also open the entry.
 */
export function dateToggle(
  entry: Pick<Entry, "journal_date" | "day_number">,
): HTMLElement {
  return el("button", {
    class: "date-toggle",
    title: t("{date} — click to switch how dates are displayed", {
      date: formatDateAlternate(entry.journal_date, entry.day_number),
    }),
    text: formatDate(entry.journal_date, entry.day_number),
    onclick: (event: Event) => {
      event.stopPropagation();
      toggleDateFormat();
    },
  });
}

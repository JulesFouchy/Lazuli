// Date presentation, and the open project's format toggle.
//
// This mirrors the *formatting* half of `src-tauri/src/dates.rs`. It
// deliberately does not reimplement the 5am rule: `journal_date` and
// `day_number` arrive already computed on every entry, and today's date is asked
// of Rust, so there is exactly one implementation of the rule that matters.

import { setDateFormat, type DateFormat } from "./api";
import { language, t } from "./i18n";
import { settled, toastError } from "./ui";

const MONTHS =
  language === "fr"
    ? [
        "janv.", "févr.", "mars", "avr.", "mai", "juin",
        "juil.", "août", "sept.", "oct.", "nov.", "déc.",
      ]
    : [
        "Jan", "Feb", "Mar", "Apr", "May", "Jun",
        "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
      ];

/**
 * The format of whichever project is open.
 *
 * A copy of what `lazuli.yaml` says, so the renderers do not each have to be
 * handed the project. [`adoptDateFormat`] is what keeps it a copy.
 */
let current: DateFormat = "real";

const listeners = new Set<() => void>();

/**
 * Take the format from a project that has just arrived from Rust.
 *
 * Deliberately silent: every caller redraws immediately afterwards, and firing
 * the listeners here would make the toggle's own rescan redraw a second time.
 */
export function adoptDateFormat(format: DateFormat): void {
  current = format;
}

/**
 * Flip every date on the page at once.
 *
 * Clicking any single date toggles all of them: the format is a way of reading
 * the whole project, not a property of one entry — which is why it is stored in
 * `lazuli.yaml` rather than against this machine.
 */
export function toggleDateFormat(): void {
  const previous = current;
  current = current === "real" ? "day" : "real";
  for (const listener of listeners) listener();
  // Shown first and written afterwards: a click should not wait for a file
  // write. The rescan the write triggers says the same thing, so nothing moves
  // when it lands — unless the write failed, and then the page goes back to
  // what is actually on disk.
  void setDateFormat(current).then(
    () => settled("date-format"),
    (err) => {
      current = previous;
      for (const listener of listeners) listener();
      toastError(t("Could not save the date format"), err, "date-format");
    },
  );
}

export function onDateFormatChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** `Sep 05, 2026`, or `05 sept. 2026` — zero-padded, so the width never changes. */
export function formatRealWorld(journalDate: string): string {
  const [year, month, day] = journalDate.split("-");
  const name = MONTHS[Number(month) - 1];
  return language === "fr" ? `${day} ${name} ${year}` : `${name} ${day}, ${year}`;
}

/** `Day 39`. Zero and negative numbers are shown honestly. */
export function formatDayNumber(dayNumber: number): string {
  return t("Day {day}", { day: dayNumber });
}

/** Whichever format is currently selected. */
export function formatDate(journalDate: string, dayNumber: number): string {
  return current === "real"
    ? formatRealWorld(journalDate)
    : formatDayNumber(dayNumber);
}

/** The other format, for a tooltip so the toggle is discoverable. */
export function formatDateAlternate(
  journalDate: string,
  dayNumber: number,
): string {
  return current === "real"
    ? formatDayNumber(dayNumber)
    : formatRealWorld(journalDate);
}

/** Whole days between two `YYYY-MM-DD` journal dates. */
export function daysBetween(from: string, to: string): number {
  const ms = Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`);
  return Math.round(ms / 86_400_000);
}

/**
 * `2026-09-17T13-47-48`: a moment, spelled so a filesystem will take it.
 *
 * Local, like the `created` stamp Rust writes beside it, and for the same
 * reason — an image named for 11-47 when it was taken at 13:47 is one nobody
 * can match to the moment they remember. `toISOString` converts to UTC first,
 * which is what this exists instead of.
 */
export function fileStamp(when: Date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  const day = `${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())}`;
  const time = `${pad(when.getHours())}-${pad(when.getMinutes())}-${pad(when.getSeconds())}`;
  return `${day}T${time}`;
}

/** `3 days`, `1 day`, `2 months` — the label on a timeline gap connector. */
export function formatGap(days: number): string {
  // Its own phrase because French counts zero in the singular.
  if (days === 0) return t("0 days");
  if (days < 60) return days === 1 ? t("1 day") : t("{count} days", { count: days });
  const months = Math.round(days / 30.44);
  if (months < 24) return t("{count} months", { count: months });
  return t("{count} years", {
    count: (days / 365.25).toLocaleString(language, {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    }),
  });
}


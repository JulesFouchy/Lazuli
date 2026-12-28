// The little bar of formatting buttons that comes up over selected text.
//
// For a Markdown field, whose shortcuts and markers nobody has to know to use
// it. The field keeps the focus and the selection throughout: a button acts on
// what is selected, and leaves it selected for the next one.

import { t } from "./i18n";
import { iconButton } from "./icons";
import type { Format } from "./markdown";
import { coarsePointer } from "./platform";
import { el } from "./ui";

/** Between the bar and the text, and between the bar and the window's edge. */
const GAP = 8;

/** Clear of the handles a phone hangs under a selection. */
const TOUCH_GAP = 32;

const BUTTONS: { format: Format; label: string; block?: true }[] = [
  { format: "bold", label: t("Bold (Ctrl+B)") },
  { format: "italic", label: t("Italic (Ctrl+I)") },
  { format: "strike", label: t("Strikethrough (Ctrl+Shift+X)") },
  { format: "heading", label: t("Title"), block: true },
  { format: "list", label: t("List"), block: true },
  { format: "code", label: t("Code (Ctrl+E)") },
];

export interface FormatMenuOptions {
  /** One line, which has nowhere to put a title or a list. */
  singleLine: boolean;
  /** Whether all of what is selected has this format. */
  isOn: (format: Format) => boolean;
  toggle: (format: Format) => void;
}

/** Bring the bar up over `field` whenever some of its text is selected. */
export function attachFormatMenu(
  field: HTMLElement,
  options: FormatMenuOptions,
): void {
  const buttons = BUTTONS.filter(
    ({ block }) => !(block && options.singleLine),
  ).map(({ format, label }) => {
    const button = iconButton(format, label, () => {
      options.toggle(format);
      update();
    });
    // Out of the Tab order: it is there only while the field has the focus.
    button.tabIndex = -1;
    return { format, button };
  });
  const bar = el(
    "div",
    {
      class: "format-menu",
      role: "toolbar",
      // What a press would otherwise do is take the focus, and with it the
      // selection the button is about.
      onmousedown: (event: Event) => event.preventDefault(),
    },
    ...buttons.map(({ button }) => button),
  );

  /** A mouse is still drawing the selection, and the bar would be in its way. */
  let selecting = false;

  const update = (): void => {
    // A field taken off the page is not always told that it lost the focus.
    if (!field.isConnected) {
      detach();
      return;
    }
    const selected = selecting ? null : selectionIn(field);
    if (!selected) {
      bar.remove();
      return;
    }
    for (const { format, button } of buttons) {
      button.setAttribute("aria-pressed", String(options.isOn(format)));
    }
    if (!bar.isConnected) document.body.append(bar);
    place(bar, field, selected);
  };

  const press = (event: PointerEvent): void => {
    if (event.pointerType === "touch" || bar.contains(event.target as Node)) return;
    selecting = true;
    update();
  };
  const release = (): void => {
    if (!selecting) return;
    selecting = false;
    update();
  };

  const attach = (): void => {
    document.addEventListener("selectionchange", update);
    window.addEventListener("pointerdown", press, true);
    window.addEventListener("pointerup", release, true);
    window.addEventListener("pointercancel", release, true);
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    update();
  };
  const detach = (): void => {
    document.removeEventListener("selectionchange", update);
    window.removeEventListener("pointerdown", press, true);
    window.removeEventListener("pointerup", release, true);
    window.removeEventListener("pointercancel", release, true);
    window.removeEventListener("scroll", update, true);
    window.removeEventListener("resize", update);
    selecting = false;
    bar.remove();
  };

  // The press that gives the field the focus comes before the focus does.
  field.addEventListener("pointerdown", (event) => {
    if (event.pointerType !== "touch") selecting = true;
  });
  field.addEventListener("focus", attach);
  field.addEventListener("blur", detach);
}

/** The selection, when it is in `field` and holds something to format. */
function selectionIn(field: HTMLElement): Range | null {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  if (!field.contains(range.commonAncestorContainer)) return null;
  return range.toString().trim() ? range : null;
}

/**
 * Above the selection, or below it where there is no room.
 *
 * Always below under a finger: a phone puts its own Cut and Copy above.
 */
function place(bar: HTMLElement, field: HTMLElement, selected: Range): void {
  const text = selected.getBoundingClientRect();
  // A long note scrolls inside its field, and may take the selection with it.
  const box = field.getBoundingClientRect();
  const top = Math.min(Math.max(text.top, box.top), box.bottom);
  const bottom = Math.max(Math.min(text.bottom, box.bottom), box.top);

  const { width, height } = bar.getBoundingClientRect();
  const touch = coarsePointer();
  const above = top - height - GAP;
  const below = bottom + (touch ? TOUCH_GAP : GAP);
  const wanted = touch || above < GAP ? below : above;

  const limit = (at: number, size: number, available: number): number =>
    Math.max(GAP, Math.min(at, available - size - GAP));
  const middle = text.left + text.width / 2;
  bar.style.left = `${limit(middle - width / 2, width, window.innerWidth)}px`;
  bar.style.top = `${limit(wanted, height, window.innerHeight)}px`;
}

// A text field that shows its own Markdown as you write it.
//
// Used by the note in the entry editor and by the project's name. Both hold
// Markdown source, both should show what it does while it is being typed, and
// the two would otherwise have grown separate machinery for the same thing.
//
// **Why not a textarea with a highlighted layer behind it.** That is the usual
// trick — a mirror `div` under a transparent `textarea` — and it cannot work
// here. It only holds while the styling leaves the glyphs where they were, so
// it is fine for colour and wrong for weight and slant: bold Inter is wider
// than regular, and one bold word early in a line slides every character after
// it out from under the caret. Showing bold means the text itself carries the
// style, which means one editable element with markup inside it.
//
// So: `contenteditable="plaintext-only"`, which is a plain-text field the
// browser will not put its own markup into — Enter inserts a newline, paste
// arrives as text, and the inline styling below is ours alone. On every
// keystroke the content is re-highlighted and the caret put back where it was,
// by character offset; see `caretOffset`.

import { showSpellingSuggestions } from "./api";
import { attachFormatMenu } from "./format-menu";
import { t } from "./i18n";
import {
  continueList,
  hasFormat,
  highlight,
  toggleFormat,
  wordAround,
  type Edited,
  type Emphasis,
  type Format,
} from "./markdown";
import { el, toastError } from "./ui";

export interface MarkdownInputOptions {
  /**
   * The element to make editable. `div` unless something else is wanted for
   * what the text *is* — the project's name is the page's `h1` as well as a
   * field, and an editable element keeps whatever role its tag gave it.
   */
  tag?: "div" | "h1";
  /** Class on the field itself, on top of `md-input`. */
  class?: string;
  /** Shown while the field is empty. */
  placeholder?: string;
  /** One line, so Enter is not a newline and is left to `onKeydown`. */
  singleLine?: boolean;
  onInput?: (value: string) => void;
  onKeydown?: (event: KeyboardEvent) => void;
  onBlur?: (value: string) => void;
  onFocus?: () => void;
}

export interface MarkdownInput {
  node: HTMLElement;
  /** The Markdown source. */
  value: () => string;
  /**
   * Replace the source. Keeps the caret where it was if the field has it, so
   * this is safe to call from a rescan that landed mid-sentence.
   */
  setValue: (source: string) => void;
  /** Draw `source` without making it the value — for a blurred preview. */
  showInstead: (content: Node) => void;
  /** Put the field back to showing its own value, highlighted. */
  showValue: () => void;
  focus: () => void;
}

/**
 * How long a run of keystrokes counts as one thing to undo.
 *
 * Typing a word and pressing Ctrl+Z should take the word, not the last letter
 * of it, so consecutive edits inside this window collapse into one step.
 */
const UNDO_COALESCE_MS = 500;

/** Cap on the undo stack, so a long editing session does not grow without bound. */
const MAX_UNDO = 200;

/** The keys that turn an emphasis on and off, with Ctrl or Cmd held. */
const EMPHASIS_KEYS = new Map<string, Emphasis>([
  ["b", "bold"],
  ["i", "italic"],
  ["e", "code"],
  ["shift+x", "strike"],
]);

interface Snapshot {
  source: string;
  caret: number;
}

export function markdownInput(
  options: MarkdownInputOptions = {},
): MarkdownInput {
  let source = "";

  // No `role="textbox"`: a browser exposes a `contenteditable` as editable text
  // on its own, and saying it here would take the heading role off the `h1`.
  const node = el(options.tag ?? "div", {
    class: options.class ? `md-input ${options.class}` : "md-input",
    contenteditable: "plaintext-only",
    // Said rather than inherited, because this replaced a `textarea` and an
    // `input` and both had it.
    spellcheck: "true",
    "aria-multiline": String(!options.singleLine),
    "data-placeholder": options.placeholder ?? "",
  }) as HTMLElement;

  /** True while an IME is composing, when the DOM must be left alone. */
  let composing = false;

  /** Show the placeholder if `text`, what the field now holds, is empty. */
  const showPlaceholder = (text: string): void => {
    node.classList.toggle("md-input--empty", text.length === 0);
  };
  showPlaceholder(source);

  const isFocused = (): boolean => document.activeElement === node;

  /**
   * Re-highlight, and put the caret back where it was — or where asked.
   *
   * Unless the field already holds what this would build, which is the case
   * for every keystroke that does not change the markup, and so for nearly all
   * of them: typing a letter into a word leaves the browser's own edit exactly
   * right, and `highlight` agrees with it.
   *
   * That check is not an optimisation. Replacing the field's contents throws
   * away the spelling markers Chromium has computed for it, and doing that on
   * every keystroke meant the check never finished and the squiggles never
   * appeared at all.
   */
  const paint = (caret?: number): void => {
    const built = document.createElement("div");
    built.append(highlight(source));
    if (built.innerHTML === node.innerHTML) {
      // Still where the caller asked, even with nothing to redraw: an undo
      // that lands on the same text still moves the caret.
      if (caret !== undefined) placeCaret(node, caret);
      return;
    }
    const at = caret ?? (isFocused() ? caretOffset(node) : null);
    node.replaceChildren(...built.childNodes);
    if (at !== null && at !== undefined) placeCaret(node, at);
  };

  // --- undo ---------------------------------------------------------------
  //
  // The browser's own undo does not survive this field: replacing its contents
  // on every keystroke throws away the nodes its undo transactions refer to,
  // and Ctrl+Z goes from "take back that word" to doing nothing at all. So the
  // field keeps its own stack of what it held, and claims Ctrl+Z.

  const undoStack: Snapshot[] = [];
  const redoStack: Snapshot[] = [];
  let lastPushAt = 0;

  /** Record what the field held before an edit, unless that edit joins the last. */
  const pushUndo = (was: Snapshot, becomes: string): void => {
    const now = Date.now();
    // A space or a newline ends a word, and a word is the unit worth taking
    // back — so a keystroke that types one always starts a new step.
    const boundary = /\s/.test(becomes.slice(was.source.length)) ||
      becomes.length < was.source.length;
    if (now - lastPushAt >= UNDO_COALESCE_MS || boundary) {
      undoStack.push(was);
      if (undoStack.length > MAX_UNDO) undoStack.shift();
    }
    lastPushAt = now;
    // Anything typed after an undo is a new future, so the old one goes.
    redoStack.length = 0;
  };

  const restore = (to: Snapshot, onto: Snapshot[]): void => {
    onto.push({ source, caret: isFocused() ? caretOffset(node) : source.length });
    source = to.source;
    showPlaceholder(source);
    paint(to.caret);
    // The same notification a keystroke sends, so whatever saves this field
    // saves an undo too.
    options.onInput?.(source);
    // A step is one edit however long the burst that made it was.
    lastPushAt = 0;
  };

  /** Make an edit that is not the browser's, as one step to undo. */
  const apply = (next: Edited, caret: number): void => {
    if (next.source !== source) {
      undoStack.push({ source, caret });
      if (undoStack.length > MAX_UNDO) undoStack.shift();
      redoStack.length = 0;
      // Whatever is typed next is an edit of its own.
      lastPushAt = 0;
      source = next.source;
      showPlaceholder(source);
      paint(next.end);
      options.onInput?.(source);
    }
    if (next.start === next.end) placeCaret(node, next.end);
    else selectRange(node, next.start, next.end);
  };

  const toggle = (format: Format): void => {
    const { start, end } = selectedOffsets(node);
    apply(toggleFormat(source, start, end, format), end);
  };

  /** Take in the word a phone's keyboard is still composing, before an edit. */
  const endComposition = (): void => {
    if (!composing) return;
    composing = false;
    read();
  };

  node.addEventListener("compositionstart", () => {
    composing = true;
  });
  node.addEventListener("compositionend", () => {
    composing = false;
    read();
  });

  const read = (): void => {
    // `textContent` rather than `innerText`: the field is one `pre-wrap` box
    // with only inline markup in it, so the two agree about the text and only
    // `textContent` agrees about the newlines.
    const text = node.textContent ?? "";
    // The end of a composition has usually been read already, letter by letter.
    if (text === source) return;
    source = text;
    showPlaceholder(source);
    options.onInput?.(source);
  };

  // Not on `keydown`, where Enter may be about to close the form instead.
  node.addEventListener("beforeinput", (event) => {
    const newLine =
      event.inputType === "insertLineBreak" ||
      event.inputType === "insertParagraph";
    if (!newLine || options.singleLine) return;
    const { start, end } = selectedOffsets(node);
    const next = continueList(node.textContent ?? "", start, end);
    if (!next) return;
    event.preventDefault();
    endComposition();
    apply(next, end);
    scrollToCaret(node);
  });

  node.addEventListener("input", () => {
    if (composing) {
      // An Android keyboard composes every word, so waiting for the end of it
      // would leave the placeholder under the first word of the note, and a
      // form's button greyed out until something ended the word. Read, but not
      // painted: replacing the nodes would break the composition.
      read();
      return;
    }
    const was = { source, caret: caretOffset(node) };
    const becomes = node.textContent ?? "";
    pushUndo(was, becomes);
    read();
    // Re-styling on every keystroke is what makes this a preview rather than a
    // thing that catches up when you stop. The field is a sentence, so there is
    // no amount of text here that makes it worth debouncing.
    paint();
  });

  node.addEventListener("keydown", (event) => {
    if (options.singleLine && event.key === "Enter") event.preventDefault();

    const ctrl = event.ctrlKey || event.metaKey;
    const redo =
      (ctrl && event.key === "y") ||
      (ctrl && event.shiftKey && event.key.toLowerCase() === "z");
    if (redo) {
      event.preventDefault();
      const next = redoStack.pop();
      if (next) restore(next, undoStack);
      return;
    }
    if (ctrl && !event.shiftKey && event.key === "z") {
      event.preventDefault();
      const previous = undoStack.pop();
      if (previous) restore(previous, redoStack);
      return;
    }
    // Not with Alt: AltGr is Ctrl+Alt on Windows, and AltGr+E is how a French
    // keyboard types a euro sign.
    if (ctrl && !event.altKey && !composing) {
      const key = event.key.toLowerCase();
      const style = EMPHASIS_KEYS.get(event.shiftKey ? `shift+${key}` : key);
      if (style) {
        event.preventDefault();
        toggle(style);
        return;
      }
    }
    // The spelling suggestions for the word under the caret. They live in the
    // webview's own context menu and nowhere else, so this asks Rust to press
    // the Menu key — see `src-tauri/src/keys.rs` for why it cannot be done
    // here. The keystroke it sends arrives at this field, which is why the
    // field's handler is where the shortcut lives.
    if (ctrl && event.key === ";") {
      event.preventDefault();
      void showSpellingSuggestions().catch((err) =>
        toastError(t("Could not open the spelling suggestions"), err),
      );
      return;
    }

    // An Enter that only accepts what an IME proposes is not one for the form.
    // 229 rather than `isComposing`, which is also true of an Android
    // keyboard's real Enter in the middle of a word.
    if (event.keyCode === 229) return;
    options.onKeydown?.(event);
  });

  // A double-click selects a word, and the browser decides what a word is from
  // the text alone — it cannot know that the `_` in front of one is a marker
  // rather than a letter. `wordAround` does know, so the field overrides the
  // selection with its own answer. After the event, not instead of it: the
  // browser has already made its selection by the time this runs, and replacing
  // it is simpler than predicting it.
  node.addEventListener("dblclick", (event) => {
    const clicked = offsetFromPoint(node, event.clientX, event.clientY);
    if (clicked === null) return;
    const word = wordAround(source, clicked);
    // Null where the browser's own answer is the right one: on a marker, or on
    // something that is not a word at all.
    if (!word) return;
    selectRange(node, word.start, word.end);
  });

  node.addEventListener("focus", () => options.onFocus?.());
  node.addEventListener("blur", () => options.onBlur?.(source));

  // After the focus listener above, which can put the source back in place of
  // the formatted text.
  attachFormatMenu(node, {
    singleLine: options.singleLine ?? false,
    isOn: (format) => {
      const { start, end } = selectedOffsets(node);
      return hasFormat(node.textContent ?? "", start, end, format);
    },
    toggle: (format) => {
      endComposition();
      toggle(format);
    },
  });

  return {
    node,
    value: () => source,
    setValue: (next) => {
      if (next === source) return;
      source = next;
      showPlaceholder(source);
      paint();
    },
    showInstead: (content) => {
      node.replaceChildren(content);
    },
    showValue: () => {
      node.replaceChildren(highlight(source));
    },
    focus: () => node.focus(),
  };
}

/**
 * How many characters of `field` are before the caret.
 *
 * The field's markup changes on every keystroke, so a caret cannot be held as
 * a node and an offset into it — that node is about to be replaced. A count of
 * characters survives, because the highlighting never changes the text.
 */
export function caretOffset(field: HTMLElement): number {
  const selection = window.getSelection();
  const length = (field.textContent ?? "").length;
  if (!selection || selection.rangeCount === 0) return length;
  const caret = selection.getRangeAt(0);
  if (!field.contains(caret.endContainer)) return length;
  const range = document.createRange();
  range.selectNodeContents(field);
  range.setEnd(caret.endContainer, caret.endOffset);
  return range.toString().length;
}

/** The selection as character offsets, which are the same when it is a caret. */
function selectedOffsets(field: HTMLElement): { start: number; end: number } {
  const end = caretOffset(field);
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return { start: end, end };
  const { startContainer, startOffset } = selection.getRangeAt(0);
  if (!field.contains(startContainer)) return { start: end, end };
  const range = document.createRange();
  range.selectNodeContents(field);
  range.setEnd(startContainer, startOffset);
  return { start: range.toString().length, end };
}

/** Put the caret `at` characters into `field`, counting through its markup. */
export function placeCaret(field: HTMLElement, at: number): void {
  const position = positionAt(field, at);
  if (position) collapse(position.text, position.offset);
  else collapseToEnd(field);
}

/** Scroll `field` to the caret, which the browser does after its own edits only. */
function scrollToCaret(field: HTMLElement): void {
  const caret = window.getSelection()?.getRangeAt(0).getClientRects()[0];
  if (!caret) return;
  const box = field.getBoundingClientRect();
  if (caret.bottom > box.bottom) field.scrollTop += caret.bottom - box.bottom + 9;
  else if (caret.top < box.top) field.scrollTop -= box.top - caret.top + 9;
}

/** Select the characters from `start` to `end`, counting through the markup. */
function selectRange(field: HTMLElement, start: number, end: number): void {
  const from = positionAt(field, start);
  const to = positionAt(field, end);
  if (!from || !to) return;
  const range = document.createRange();
  range.setStart(from.text, from.offset);
  range.setEnd(to.text, to.offset);
  select(range);
}

/**
 * Which text node holds character `at`, and where in it.
 *
 * Past the end lands on the end of the last text there is, which is where a
 * caret after the final character belongs.
 */
function positionAt(
  field: HTMLElement,
  at: number,
): { text: Text; offset: number } | null {
  const walker = document.createTreeWalker(field, NodeFilter.SHOW_TEXT);
  let remaining = at;
  let last: Text | null = null;

  while (walker.nextNode()) {
    const text = walker.currentNode as Text;
    // Strictly inside this node. A position exactly at its end belongs to the
    // start of the next one instead, for two reasons: a caret just after a
    // marker is in the text that marker applies to rather than at the marker's
    // tail, so typing there lands inside the emphasis; and Chromium will not
    // hold a selection that starts at the end of one inline element and ends
    // inside another — it collapses it to nothing.
    if (remaining < text.length) return { text, offset: remaining };
    remaining -= text.length;
    last = text;
  }
  // Past every node, which is where a caret after the last character sits.
  return last ? { text: last, offset: last.length } : null;
}

/** Where in `field` a point on screen is, as a character offset. */
function offsetFromPoint(
  field: HTMLElement,
  x: number,
  y: number,
): number | null {
  // Not standard, but it is what Chromium has, and this is a WebView2 app.
  const at = (
    document as Document & {
      caretRangeFromPoint?: (x: number, y: number) => Range | null;
    }
  ).caretRangeFromPoint?.(x, y);
  if (!at || !field.contains(at.startContainer)) return null;
  const range = document.createRange();
  range.selectNodeContents(field);
  range.setEnd(at.startContainer, at.startOffset);
  return range.toString().length;
}

function collapse(text: Text, offset: number): void {
  const range = document.createRange();
  range.setStart(text, Math.min(offset, text.length));
  range.collapse(true);
  select(range);
}

function collapseToEnd(field: HTMLElement): void {
  const range = document.createRange();
  range.selectNodeContents(field);
  range.collapse(false);
  select(range);
}

function select(range: Range): void {
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

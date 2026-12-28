// Small DOM helpers and the toast queue.

import { t } from "./i18n";
import { coarsePointer } from "./platform";
import { swipeAway } from "./swipe";

type Attrs = Record<string, string | number | boolean | EventListener | null>;
type Child = Node | string | null | undefined | false;

/**
 * Build an element. Keys starting with `on` are treated as listeners, `class`
 * and `text` are spelled out, everything else becomes an attribute.
 */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === false) continue;
    if (key.startsWith("on") && typeof value === "function") {
      node.addEventListener(key.slice(2).toLowerCase(), value as EventListener);
    } else if (key === "text") {
      node.textContent = String(value);
    } else if (key === "class") {
      node.className = String(value);
    } else {
      node.setAttribute(key, String(value));
    }
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child);
  }
  return node;
}

export function clear(node: HTMLElement): HTMLElement {
  node.replaceChildren();
  return node;
}

const TOAST_MS = 6000;

/** For a toast offering an Undo under a finger, which has no Ctrl+Z to fall back on. */
const TOUCH_ACTION_MS = 15_000;

export interface ToastOptions {
  /** A single inline action, typically "Undo". */
  action?: { label: string; run: () => void };
  error?: boolean;
  /** Milliseconds on screen, or null to stay until it is clicked. */
  duration?: number | null;
  /** Called when it leaves the screen, however it came to go. */
  onGone?: () => void;
}

/**
 * Show a transient message, returning the way to take it back down.
 *
 * Deletes are not confirmed with a dialog, so this is where the undo lives: the
 * toast has to stay long enough to be a real safety net, and stays clickable
 * for cases where Ctrl+Z would be swallowed by a focused text field. An offer
 * taken up elsewhere — Ctrl+Z rather than the button — dismisses it, so what is
 * on screen is only ever what can still be done.
 */
export function toast(message: string, options: ToastOptions = {}): () => void {
  const host = document.getElementById("toasts");
  if (!host) return () => {};

  const stays = options.duration === null;

  const node = el(
    "div",
    {
      class: `toast${options.error ? " toast--error" : ""}${stays ? " toast--stays" : ""}`,
      role: "status",
      title: stays ? t("Click to dismiss") : null,
      onclick: stays ? () => dismiss() : null,
    },
    el("span", { class: "toast__message", text: message }),
    options.action &&
      el("button", {
        class: "toast__action",
        text: options.action.label,
        onclick: () => {
          options.action?.run();
          dismiss();
        },
      }),
  );

  let timer: ReturnType<typeof setTimeout> | undefined;
  let gone = false;
  const dismiss = () => {
    if (gone) return;
    gone = true;
    clearTimeout(timer);
    node.remove();
    options.onGone?.();
  };

  host.append(node);
  const usual = options.action && coarsePointer() ? TOUCH_ACTION_MS : TOAST_MS;
  const startTimer = () => {
    clearTimeout(timer);
    if (!stays && !gone) timer = setTimeout(dismiss, options.duration ?? usual);
  };
  startTimer();
  // Not taken away from under the finger that is holding it.
  swipeAway(node, {
    hold: () => clearTimeout(timer),
    release: startTimer,
    gone: dismiss,
  });
  if (!stays) {
    // Keep it up while the pointer is on it, so a slow reader can still undo.
    node.addEventListener("mouseenter", () => clearTimeout(timer));
    node.addEventListener("mouseleave", () => {
      timer = setTimeout(dismiss, 1200);
    });
  }
  return dismiss;
}

/**
 * Report a failed command without swallowing the cause.
 *
 * Errors stay until they are clicked. They are the longest thing the app puts
 * on screen — a sentence plus whatever Rust said — and a timer that is generous
 * for "Nothing to undo" is not long enough to read one of these, still less to
 * read it after the pointer has brushed past and cut the timer short.
 *
 * `about` is for a failure that can stop being true: see [`toastProblem`].
 */
export function toastError(context: string, err: unknown, about?: string): void {
  const detail = typeof err === "string" ? err : String(err);
  const message = t("{context}: {detail}", { context, detail });
  if (about === undefined) toast(message, { error: true, duration: null });
  else toastProblem(about, message);
}

/** The way to take down each problem on screen, by what it is about. */
const problems = new Map<string, () => void>();

/**
 * Show an error that goes by itself once [`settled`] says it is over.
 *
 * Only for something the next success really makes good: a note that saves the
 * second time is saved, but an image that could not be added is not in the
 * entry because another one was. `about` therefore names the operation and what
 * it was done to. Failing again replaces the message rather than stacking a
 * second one.
 */
export function toastProblem(about: string, message: string): void {
  settled(about);
  const dismiss = toast(message, {
    error: true,
    duration: null,
    onGone: () => problems.delete(about),
  });
  problems.set(about, dismiss);
}

/** Take down the error about something that has now worked, if there is one. */
export function settled(about: string): void {
  problems.get(about)?.();
}

/**
 * Put the caret in a field, but never at the cost of taking the keyboard.
 *
 * Opening a dialog is a reason to put the caret in its first field; it is not a
 * reason to pull the focus off whatever the user has switched to meanwhile —
 * the Windows emoji picker, which is a window of its own, being the one that
 * bites. So a window without the focus waits for it, and lands the caret when
 * the user comes back.
 */
export function focusWhenActive(node: HTMLElement): void {
  if (document.hasFocus()) {
    node.focus();
    return;
  }
  const land = (): void => {
    window.removeEventListener("focus", land);
    if (node.isConnected) node.focus();
  };
  window.addEventListener("focus", land);
}

/** Whether the focus is somewhere that owns its own keystrokes. */
export function isEditing(): boolean {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement)) return false;
  return (
    active.isContentEditable ||
    active instanceof HTMLInputElement ||
    active instanceof HTMLTextAreaElement
  );
}

// A single-instance modal host.

import { t } from "./i18n";
import { el } from "./ui";

let current: { overlay: HTMLElement; onClose?: () => void } | null = null;

/**
 * Stop the page behind the dialog scrolling, and let it again afterwards.
 *
 * The backdrop covers the timeline but does not catch the wheel, so scrolling
 * over a dialog used to move the page underneath it — and left you somewhere
 * else entirely when the dialog closed. The dialog itself still scrolls: it is
 * `max-height: 100%; overflow: auto`, so its own contents are unaffected.
 *
 * Removing the scrollbar takes its gutter with it and the page jumps sideways,
 * so the same width goes back as padding while the lock is on.
 *
 * `#app` rather than the document: that is what scrolls, so that the title bar
 * comes down over the scrollbar rather than stopping beside it.
 */
let unlockedOverflow: string | null = null;

function scroller(): HTMLElement | null {
  return document.getElementById("app");
}

function lockPageScroll(): void {
  const page = scroller();
  if (unlockedOverflow !== null || !page) return;
  const gutter = page.offsetWidth - page.clientWidth;
  unlockedOverflow = page.style.overflowY;
  page.style.overflowY = "hidden";
  if (gutter > 0) page.style.paddingRight = `${gutter}px`;
}

function unlockPageScroll(): void {
  const page = scroller();
  if (unlockedOverflow === null || !page) return;
  page.style.overflowY = unlockedOverflow;
  page.style.paddingRight = "";
  unlockedOverflow = null;
}

export interface ModalOptions {
  /**
   * Plain text, a node when the title is itself a control, or null for a
   * dialog with no header at all -- one whose contents say what it is, and
   * which Escape, Back and the backdrop are enough to close.
   */
  title: string | HTMLElement | null;
  /** Extra class on the dialog box, for one that is not a panel of fields. */
  class?: string;
  body: HTMLElement;
  foot?: HTMLElement;
  onClose?: () => void;
}

/**
 * Notified when the modal layer becomes empty.
 *
 * Distinct from a modal's own `onClose`: one modal replacing another is not a
 * dismissal, and the app's history must not record it as a move.
 */
let onDismissed: (() => void) | null = null;

export function onModalDismissed(listener: () => void): void {
  onDismissed = listener;
}

export function openModal(options: ModalOptions): void {
  closeModal({ replacing: true });

  // A click's target is the common ancestor of where it went down and where it
  // came up, so dragging a text selection out of the dialog and releasing on
  // the backdrop reports the backdrop. Requiring the press to have started
  // there too is what tells a dismissal from a selection that overshot.
  let pressedBackdrop = false;

  const overlay = el(
    "div",
    {
      class: "overlay",
      onpointerdown: (event: Event) => {
        pressedBackdrop = event.target === overlay;
      },
      onclick: (event: Event) => {
        if (event.target === overlay && pressedBackdrop) closeModal();
      },
    },
    el(
      "div",
      {
        class: options.class ? `modal ${options.class}` : "modal",
        role: "dialog",
        "aria-modal": "true",
      },
      // The close button is for a touch screen, and the stylesheet hides it
      // anywhere else: with a mouse and a keyboard, Escape, the Back button and
      // a click on the backdrop all dismiss, and it only took up the corner.
      options.title === null
        ? el("div", { class: "modal__bar" }, closeButton())
        : el(
            "header",
            { class: "modal__head" },
            typeof options.title === "string"
              ? el("h2", { class: "modal__title", text: options.title })
              : options.title,
            closeButton(),
          ),
      el("div", { class: "modal__body" }, options.body),
      options.foot ?? null,
    ),
  );

  document.body.append(overlay);
  current = { overlay, onClose: options.onClose };
  lockPageScroll();
}

const closeButton = (): HTMLElement =>
  el("button", {
    class: "modal__close",
    text: "✕",
    "aria-label": t("Close"),
    onclick: () => closeModal(),
  });

export function closeModal(options: { replacing?: boolean } = {}): void {
  if (!current) return;
  const { overlay, onClose } = current;
  // Clear first: `onClose` may itself want to open another modal.
  current = null;
  overlay.remove();
  // One dialog replacing another keeps the lock: releasing it between the two
  // would put the scrollbar back for a frame and shift the page sideways.
  if (!options.replacing) unlockPageScroll();
  onClose?.();
  if (!options.replacing) onDismissed?.();
}

export const isModalOpen = () => current !== null;

/** Swap the open modal's contents without the dismiss-and-reopen flicker. */
export function replaceModalBody(body: HTMLElement): void {
  const host = current?.overlay.querySelector(".modal__body");
  if (host) host.replaceChildren(body);
}

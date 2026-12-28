// The buttons that are a drawing rather than a word.

import { el } from "./ui";

// Line art on a 24 unit square, in the colour of the text around it.
const ICONS = {
  settings:
    '<path d="M18.3 10.1L20.9 10.5L20.9 13.5L18.3 13.9L17.8 15.1L19.3 17.2L17.2 19.3L15.1 17.8L13.9 18.3L13.5 20.9L10.5 20.9L10.1 18.3L8.9 17.8L6.8 19.3L4.7 17.2L6.2 15.1L5.7 13.9L3.1 13.5L3.1 10.5L5.7 10.1L6.2 8.9L4.7 6.8L6.8 4.7L8.9 6.2L10.1 5.7L10.5 3.1L13.5 3.1L13.9 5.7L15.1 6.2L17.2 4.7L19.3 6.8L17.8 8.9Z"/><circle cx="12" cy="12" r="2.8"/>',
  trash:
    '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l.8 12.5h9.4L17.5 7M10 10.5v5.5M14 10.5v5.5"/>',
};

/** `label` is its tooltip, and what a screen reader says. */
export function iconButton(
  icon: keyof typeof ICONS,
  label: string,
  onclick: () => void,
): HTMLElement {
  const button = el("button", {
    class: "button button--ghost button--icon",
    title: label,
    "aria-label": label,
    onclick,
  });
  button.innerHTML =
    '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" ' +
    `stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICONS[icon]}</svg>`;
  return button;
}

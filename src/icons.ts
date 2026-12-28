// The buttons that are a drawing rather than a word.

import { el } from "./ui";

// Line art on a 24 unit square, in the colour of the text around it.
const ICONS = {
  palette:
    '<path d="M12 3a9 9 0 1 0 0 18c1.4 0 2-.9 2-1.8 0-1.3-1-1.6-1-2.7 0-.9.7-1.5 1.7-1.5H17a4 4 0 0 0 4-4C21 6.5 17 3 12 3Z"/>' +
    '<circle cx="7.5" cy="11.5" r=".6"/><circle cx="10" cy="7.5" r=".6"/><circle cx="14.5" cy="7.5" r=".6"/><circle cx="17" cy="11" r=".6"/>',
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

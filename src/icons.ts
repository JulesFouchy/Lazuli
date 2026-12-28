// The buttons that are a drawing rather than a word.

import { el } from "./ui";

// Line art on a 24 unit square, in the colour of the text around it.
const ICONS = {
  settings:
    '<path d="M18.3 10.1L20.9 10.5L20.9 13.5L18.3 13.9L17.8 15.1L19.3 17.2L17.2 19.3L15.1 17.8L13.9 18.3L13.5 20.9L10.5 20.9L10.1 18.3L8.9 17.8L6.8 19.3L4.7 17.2L6.2 15.1L5.7 13.9L3.1 13.5L3.1 10.5L5.7 10.1L6.2 8.9L4.7 6.8L6.8 4.7L8.9 6.2L10.1 5.7L10.5 3.1L13.5 3.1L13.9 5.7L15.1 6.2L17.2 4.7L19.3 6.8L17.8 8.9Z"/><circle cx="12" cy="12" r="2.8"/>',
  bold: '<path stroke-width="2.6" d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7.5a3.5 3.5 0 0 1 0 7H7z"/>',
  italic: '<path d="M10 5h8M6 19h8M14.5 5l-5 14"/>',
  strike:
    '<path d="M16.5 7.5C16 5.8 14.300 5 12 5C9 5 7.200 6.400 7.200 8.500C7.200 10.300 8.500 11.300 12 12C15.500 12.700 16.800 13.700 16.800 15.500C16.800 17.600 15 19 12 19C9.500 19 7.700 18 7.200 16.200M4 12h16"/>',
  heading: '<path d="M5 8V5h14v3M12 5v14M9 19h6"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11"/><path stroke-width="2.6" d="M4.500 6h.01M4.500 12h.01M4.500 18h.01"/>',
  code: '<path d="M8 7l-5 5l5 5M16 7l5 5l-5 5"/>',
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

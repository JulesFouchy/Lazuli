// Whether the app may use the folder projects are kept in.
//
// Only Android has to be asked: a desktop hands over any folder the user can
// reach. The answer comes from `StorageAccess.kt`, which puts this object on
// the page before it loads.

import { t } from "./i18n";
import { el } from "./ui";

interface StorageBridge {
  granted(): boolean;
  request(): void;
}

const bridge = (window as { LazuliStorage?: StorageBridge }).LazuliStorage;

export const storageGranted = (): boolean => bridge?.granted() ?? true;

/**
 * What the launch screen shows until the permission is given.
 *
 * Android grants it on a settings page and tells nobody, so the button checks
 * before it asks: whoever comes back with the permission and finds this screen
 * still up is let in by pressing it again.
 */
export function storageRequest(onGranted: () => void): HTMLElement {
  return el(
    "div",
    { class: "launch storage-request" },
    el("h1", { text: t("Where your projects live") }),
    el("p", {
      text: t("Lazuli keeps each project as a plain folder in Documents/Lazuli, where you can browse it, back it up, or sync it with your computer."),
    }),
    el("p", {
      text: t("Android asks for “All files access” before it lets an app do that. Lazuli only uses its own folder."),
    }),
    el("button", {
      class: "button button--primary",
      text: t("Allow access…"),
      onclick: () => (storageGranted() ? onGranted() : bridge?.request()),
    }),
  );
}

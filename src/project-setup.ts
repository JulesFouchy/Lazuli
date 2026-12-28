// Creating a project, and renaming one.

import { open as openDialog } from "@tauri-apps/plugin-dialog";

import type { Project } from "./api";
import { createProject, defaultProjectsDir, newProjectTarget } from "./api";
import { whileBusy } from "./busy";
import { t } from "./i18n";
import { closeModal, openModal } from "./modal";
import { markdownInput, MARKDOWN_HINT_INLINE } from "./md-input";
import { PROJECTS_LIVE_ANYWHERE } from "./platform";
import { el, focusWhenActive, toastError } from "./ui";

/** Ask for a project's new name. An empty or unchanged one renames nothing. */
export function openRenameDialog(
  current: string,
  onRename: (name: string) => void,
): void {
  const rename = () => {
    const name = nameInput.value().trim();
    if (!name) return;
    closeModal();
    if (name !== current) onRename(name);
  };
  const nameInput = markdownInput({
    class: "input",
    singleLine: true,
    placeholder: t("Project name"),
    onInput: (value) => {
      renameButton.disabled = !value.trim();
    },
    onKeydown: (event) => {
      if (event.key === "Enter") rename();
    },
  });
  const renameButton = el("button", {
    class: "button button--primary",
    text: t("Rename"),
    onclick: rename,
  }) as HTMLButtonElement;

  openModal({
    title: t("Rename project"),
    body: el(
      "div",
      { class: "modal__body-inner" },
      el(
        "div",
        { class: "field" },
        nameInput.node,
        el("p", { class: "hint", text: MARKDOWN_HINT_INLINE }),
      ),
    ),
    foot: el(
      "div",
      { class: "modal__foot" },
      el("span", { class: "card__grow" }),
      renameButton,
    ),
  });

  nameInput.setValue(current);
  focusWhenActive(nameInput.node);
  // Selected whole, so typing replaces the name and an arrow key edits it.
  window.getSelection()?.selectAllChildren(nameInput.node);
}

/**
 * Ask for a name and a place to put it, then create the folder.
 *
 * The folder is created rather than chosen: picking an existing empty folder
 * meant making one in the file dialog first, and offered the app a folder with
 * someone else's files in it as the normal case rather than the mistake.
 */
export function openNewProjectDialog(
  onCreated: (project: Project) => void,
): void {
  // Markdown, and shown working as it is typed, because this is the same text
  // as the name in the banner and typing it here should look like typing it
  // there. One line, so no headings and no lists.
  const nameInput = markdownInput({
    class: "input",
    singleLine: true,
    // A label, not an example: the example read as a suggestion of what kind
    // of thing a project is supposed to be.
    placeholder: t("Project name"),
    // Wrapped rather than passed: both are declared below this.
    onInput: () => refreshDestination(),
    onKeydown: (event) => {
      if (event.key === "Enter" && !createButton.disabled) create();
    },
  });

  // Typed as well as browsed: pasting a path is often quicker than walking a
  // folder tree, and a path that does not exist yet is fine — the folder is
  // created either way.
  const locationInput = el("input", {
    class: "input card__grow",
    type: "text",
    spellcheck: "false",
  }) as HTMLInputElement;

  // Why the project cannot be created, and nothing at all while it can.
  const obstacle = el("p", { class: "hint" });
  const showObstacle = (text: string | null, isProblem: boolean) => {
    obstacle.textContent = text;
    obstacle.hidden = !text;
    obstacle.classList.toggle("hint--problem", isProblem);
  };
  const createButton = el("button", {
    class: "button button--primary",
    text: t("Create project"),
  }) as HTMLButtonElement;

  /** The folder we last confirmed is free, or null while anything is wrong. */
  let target: string | null = null;
  // Every keystroke asks Rust where the project would land; a stale answer
  // arriving late must not overwrite a newer one.
  let latestRequest = 0;

  const refreshDestination = () => {
    const name = nameInput.value().trim();
    const parent = locationInput.value;
    // Taken before the early return too, so that an answer about a name since
    // erased is a stale one.
    const request = ++latestRequest;
    if (!name || !parent) {
      target = null;
      createButton.disabled = true;
      showObstacle(name ? t("Choose where to keep it.") : null, false);
      return;
    }

    void newProjectTarget(parent, name)
      .then(({ path, problem }) => {
        if (request !== latestRequest) return;
        target = problem === null ? path : null;
        createButton.disabled = problem !== null;
        showObstacle(problem, true);
      })
      .catch((err) => {
        if (request !== latestRequest) return;
        target = null;
        createButton.disabled = true;
        showObstacle(String(err), true);
      });
  };

  // The name field's own listeners are its options above; only the location
  // is a plain input.
  locationInput.addEventListener("input", refreshDestination);
  locationInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !createButton.disabled) create();
  });

  const browse = async () => {
    const chosen = await openDialog({
      directory: true,
      title: t("Where should the project folder go?"),
      defaultPath: locationInput.value || (await defaultProjectsDir()),
    });
    if (typeof chosen !== "string") return;
    locationInput.value = chosen;
    refreshDestination();
  };

  const create = () => {
    const parent = locationInput.value;
    const name = nameInput.value().trim();
    if (!target || !parent || !name) return;
    createButton.disabled = true;
    void (async () => {
      try {
        // The caller closes this dialog, as part of recording the move to the
        // new project; closing it here would record an extra step back to the
        // launch screen on the way.
        onCreated(await whileBusy(createProject(parent, name)));
      } catch (err) {
        toastError(t("Could not create the project"), err);
        createButton.disabled = false;
      }
    })();
  };

  createButton.addEventListener("click", create);

  openModal({
    title: t("New project"),
    body: el(
      "div",
      { class: "modal__body-inner" },
      el(
        "div",
        { class: "field" },
        el("label", { text: t("Name") }),
        nameInput.node,
        el("p", { class: "hint", text: MARKDOWN_HINT_INLINE }),
      ),
      PROJECTS_LIVE_ANYWHERE
        ? el(
            "div",
            { class: "field" },
            el("label", { text: t("Location") }),
            el(
              "div",
              { class: "row" },
              locationInput,
              el("button", {
                class: "button",
                text: t("Browse"),
                onclick: () => void browse(),
              }),
            ),
          )
        : null,
      obstacle,
    ),
    foot: el(
      "div",
      { class: "modal__foot" },
      el("span", { class: "card__grow" }),
      createButton,
    ),
  });

  createButton.disabled = true;
  obstacle.hidden = true;
  focusWhenActive(nameInput.node);

  // The default needs a round trip; filled in as it arrives rather than holding
  // the dialog closed until it does.
  void defaultProjectsDir().then((dir) => {
    if (!locationInput.value) {
      locationInput.value = dir;
      refreshDestination();
    }
  });
}

// Who you are: your name and picture, as Settings asks for them.
//
// The profile is global, not per project. It is edited here once and *copied*
// into each project you write in, because whoever else opens that folder can
// read the folder and nothing else of yours — see `authors.rs`.

import type { MyProfile, Project } from "./api";
import {
  assetUrl,
  claimAuthor,
  clearMyAvatar,
  hasSharedProject,
  myNameHere,
  myProfile,
  otherAuthors,
  setMyAvatar,
  setMyName,
  setMyNameHere,
} from "./api";
import { t } from "./i18n";
import { plainText } from "./markdown";
import { closeModal } from "./modal";
import { el, settled, toast, toastError } from "./ui";

/** What the last read said, so Settings paints without waiting for a call. */
let known: MyProfile | null = null;

/** Whether any project shows who wrote its entries, as of the last time it was asked. */
let sharing = false;

/** Repaints the section on screen, while there is one. */
let repaintSection: (() => void) | null = null;

/** Take a fresh profile and repaint whatever is showing it. */
function adopt(profile: MyProfile): void {
  known = profile;
  repaintSection?.();
}

/**
 * What goes inside a round avatar: the picture, or a figure drawn in line art.
 *
 * Drawn rather than an initial: an initial stands in for a name, and the name
 * is already written beside this everywhere it appears.
 */
export function avatarContents(source: string | null, alt: string): HTMLElement {
  if (source) {
    return el("img", { class: "avatar__image", src: source, alt });
  }
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", "avatar__figure");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML =
    '<circle cx="12" cy="8.5" r="3.6" fill="none" stroke="currentColor" stroke-width="1.7"/>' +
    '<path d="M4.8 19.6a7.2 7.2 0 0 1 14.4 0" fill="none" stroke="currentColor" ' +
    'stroke-width="1.7" stroke-linecap="round"/>';
  return svg as unknown as HTMLElement;
}

/** A small round avatar for somebody else, as an entry card shows it. */
export function authorAvatar(source: string | null, name: string): HTMLElement {
  return el("span", { class: "avatar avatar--tiny" }, avatarContents(source, name));
}

/** What an author is called in `project`. */
function nameIn(project: Project, id: string): string {
  const who = project.authors[id];
  return who ? who.display_name ?? who.name : t("Someone");
}

/** Some of a project's authors, one row each, the whole row the button. */
export function authorChoice(
  project: Project,
  ids: string[],
  choose: (id: string) => void,
): HTMLElement {
  return el(
    "div",
    { class: "claim" },
    ...ids.map((id) => {
      const avatar = project.authors[id]?.avatar;
      const picture = avatar ? assetUrl(project.root, "authors", id, avatar) : null;
      const name = nameIn(project, id);
      return el(
        "button",
        { class: "claim__row", onclick: () => choose(id) },
        el("span", { class: "avatar" }, avatarContents(picture, name)),
        el("span", { text: name }),
      );
    }),
  );
}

/**
 * Close the dialog that asked, and make this device `me`, or nobody it was
 * offered when `me` is null.
 */
export function settleWhoYouAre(me: string | null, offered: string[]): void {
  closeModal();
  void claimAuthor(me, offered).then(
    (profile) => {
      adopt(profile);
      if (me) toast(t("This device now writes as {name}", { name: profile.name }));
    },
    (err) => toastError(t("Could not settle who you are"), err),
  );
}

/**
 * `project` is the one on screen, when there is one: the section then also
 * offers what you are called there alone, and who else there is you.
 */
export function profileSection(project: Project | null): HTMLElement {
  const picture = el("div", { class: "avatar avatar--large" });
  const remove = el("button", { class: "button button--ghost", text: t("Remove picture") });

  const nameField = el("input", {
    class: "input",
    type: "text",
    placeholder: t("Your name"),
    value: known?.name ?? "",
  }) as HTMLInputElement;

  // A hidden file input rather than the native dialog plugin: the page needs the
  // bytes anyway to send them, and this way a picture can be dragged onto the
  // chooser as well as picked in it.
  const file = el("input", {
    type: "file",
    accept: "image/*",
    class: "profile__file",
  }) as HTMLInputElement;

  const paint = () => {
    picture.replaceChildren(avatarContents(known?.avatar ?? null, known?.name ?? ""));
    remove.hidden = !known?.avatar;
    // Not while it is being typed in, which is the same rule the entry editor's
    // note follows: what came back is this field's own last save.
    if (document.activeElement !== nameField) {
      nameField.value = known?.name ?? "";
    }
  };
  repaintSection = paint;

  const apply = async (
    call: Promise<MyProfile>,
    about: "my-name" | "my-picture",
    whenItFails: string,
  ) => {
    try {
      adopt(await call);
      settled(about);
    } catch (err) {
      toastError(whenItFails, err, about);
    }
    paint();
  };

  // Saved on blur and on Enter rather than as it is typed: a name is short and
  // finished in one go, and a write per keystroke would republish it into the
  // open project each time.
  nameField.addEventListener("blur", () => {
    if (nameField.value.trim() === (known?.name ?? "")) return;
    void apply(setMyName(nameField.value), "my-name", t("Could not change your name"));
  });
  nameField.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      nameField.blur();
    }
  });

  remove.onclick = () =>
    void apply(clearMyAvatar(), "my-picture", t("Could not remove the picture"));

  file.addEventListener("change", () => {
    const chosen = file.files?.[0];
    file.value = "";
    if (!chosen) return;
    void chosen.arrayBuffer().then((buffer) =>
      apply(
        setMyAvatar(chosen.name, new Uint8Array(buffer)),
        "my-picture",
        t("Could not use that picture"),
      ),
    );
  });

  paint();
  // Painted from what was last known, then brought up to date. Another window
  // may have changed it since, and a stale name in the field is one that would
  // be saved back.
  void myProfile()
    .then(adopt)
    .catch(() => {});

  const section = el(
    "section",
    { class: "modal__body-inner settings__you" },
    el("h3", { class: "settings__heading", text: t("Your name and picture") }),
    el(
      "div",
      { class: "profile" },
      el(
        "button",
        {
          class: "profile__picture",
          title: t("Choose a picture"),
          onclick: () => file.click(),
        },
        picture,
        el("span", { class: "profile__change", text: t("Change") }),
      ),
      el(
        "div",
        { class: "profile__fields" },
        el("div", { class: "field" }, el("label", { text: t("Name") }), nameField),
        remove,
      ),
    ),
    file,
    el("p", {
      class: "hint",
      text:
        t("Your name and picture are yours rather than any project's. They are copied into each project you write in, so whoever else opens it can see who wrote what — and a project only you write in shows neither."),
    }),
    project && nameHereField(plainText(project.meta.name)),
    project && alsoMeField(project),
  );

  // Most people never share a project, and nobody would see what they set here.
  section.hidden = !sharing;
  void hasSharedProject()
    .then((answer) => {
      sharing = answer;
      section.hidden = !sharing;
    })
    .catch(() => {});

  return section;
}

/**
 * Saying that another of the project's authors is you, on another device.
 *
 * Opening a project asks this too, but only of a device that has not written
 * there, and only once; see `askWhoYouAre`. Two devices that both wrote before
 * their entries met were never asked, and this is where they are joined.
 *
 * Confirmed, unlike the rest of Settings: it changes who this device is in
 * every project, and nothing in the app takes it back.
 */
function alsoMeField(project: Project): HTMLElement {
  const field = el("div", { class: "field" });
  // Until there is known to be somebody to choose.
  field.hidden = true;

  void otherAuthors()
    .then((others) => {
      field.hidden = others.length === 0;

      const closed = () =>
        field.replaceChildren(
          el("button", {
            class: "button",
            text: t("One of these authors is also me…"),
            onclick: choosing,
          }),
          el("p", {
            class: "hint",
            text: t("For when you write in this project from two devices and they show as two people."),
          }),
        );
      const choosing = () =>
        field.replaceChildren(
          el("label", { text: t("Which of these is also you?") }),
          authorChoice(project, others, confirming),
          el(
            "div",
            { class: "row" },
            el("button", { class: "button", text: t("Cancel"), onclick: closed }),
          ),
        );
      const confirming = (id: string) => {
        const name = nameIn(project, id);
        field.replaceChildren(
          el("label", { text: t("Are you {name}?", { name }) }),
          el("p", {
            class: "hint",
            text: t("This device will write as {name} in every project, with their name and picture, and the entries you wrote from it will show as theirs. This cannot be undone.", { name }),
          }),
          el(
            "div",
            { class: "row" },
            el("button", {
              class: "button button--primary",
              text: t("Yes, that is me"),
              onclick: () => settleWhoYouAre(id, []),
            }),
            el("button", { class: "button", text: t("Cancel"), onclick: closed }),
          ),
        );
      };
      closed();
    })
    .catch(() => {});

  return field;
}

/**
 * What you are called in the project on screen alone.
 *
 * The Discord model: your name everywhere until you decide otherwise, and then
 * only where you decided it. Saved on blur, like the name above, and for the
 * same reason — each save is a write into the project.
 */
function nameHereField(projectName: string): HTMLElement {
  const field = el("input", {
    class: "input",
    type: "text",
    placeholder: known?.name ?? t("Your name"),
  }) as HTMLInputElement;
  let saved = "";
  const about = `my-name-in:${projectName}`;
  void myNameHere()
    .then((name) => {
      saved = name ?? "";
      if (document.activeElement !== field) field.value = saved;
    })
    .catch(() => {});

  field.addEventListener("blur", () => {
    const name = field.value.trim();
    if (name === saved) return;
    void setMyNameHere(name || null)
      .then(() => {
        saved = name;
        settled(about);
      })
      .catch((err) =>
        toastError(t("Could not change how you appear here"), err, about),
      );
  });
  field.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      field.blur();
    }
  });

  return el(
    "div",
    { class: "field" },
    el("label", { text: t("In {project}", { project: projectName }) }),
    field,
    el("p", {
      class: "hint",
      text: t("Left empty, your own name shows. Filled in, it is used in this project and nowhere else."),
    }),
  );
}

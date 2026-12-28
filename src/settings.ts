// The Settings dialog: how the app looks, its language, and who you are.

import type { Project } from "./api";
import { setProjectName, showSmall } from "./api";
import { languageChoice, setLanguage, t, type LanguageChoice } from "./i18n";
import { MARKDOWN_HINT_INLINE, markdownInput } from "./md-input";
import { openModal } from "./modal";
import { profileSection } from "./profile";
import {
  ACCENT_PRESETS,
  accentColour,
  activeTheme,
  BG_PRESETS,
  backgroundColour,
  backgroundColourFor,
  backgroundVariables,
  customColour,
  normaliseHex,
  onAppearanceChange,
  rememberCustomColour,
  setAccent,
  setBackground,
  setThemeChoice,
  themeChoice,
  type Theme,
  type ThemeChoice,
  type Well,
} from "./theme";
import { el, settled, toastError } from "./ui";

const THEMES: { value: ThemeChoice; label: string }[] = [
  { value: "system", label: t("Auto") },
  { value: "light", label: t("Light") },
  { value: "dark", label: t("Dark") },
];

/** Each language under its own name, so it can be found by who reads it. */
const LANGUAGES: { value: LanguageChoice; label: string }[] = [
  { value: "system", label: t("Auto") },
  { value: "en", label: "English" },
  { value: "fr", label: "Français" },
];

/**
 * `project` is the one on screen, when there is one: its own fields come first,
 * and see `profileSection`. `restoreDeleted` offers what was deleted from it, or
 * the deleted projects when there is none.
 *
 * There is no Save and no Cancel: every control applies as it is touched, and
 * the page behind the dialog is the preview. A setting you can see the effect
 * of does not need to be confirmed, and an accent chosen against a swatch
 * rather than against the app is chosen blind.
 */
export function openSettingsDialog(
  project: Project | null,
  open: { changeCover: () => void; restoreDeleted: () => void },
): void {
  const body = el("div", { class: "modal__body-inner" });

  const themeRow = el("div", { class: "segmented" });

  // What each well shows, which is the last colour mixed *in that well* rather
  // than the colour in force — see `paintSwatches`. It outlives the dialog, so
  // a well that has been mixed in once opens on that colour rather than on
  // whichever preset happens to be selected.
  let wellAccent = customColour("accent") ?? accentColour();
  const wellGround: Record<Theme, string> = {
    dark: customColour("dark") ?? backgroundColourFor("dark"),
    light: customColour("light") ?? backgroundColourFor("light"),
  };

  // Which of a row's swatches wears the ring, when the well happens to hold a
  // colour that is also on the palette. Two rings for one colour says the
  // setting is in two places; the one that was clicked is the true answer.
  //
  // On opening there is nothing to have clicked, so it is derived: a colour
  // that is not on the palette can only have come from the well.
  const fromWell: Record<Well, boolean> = {
    accent: !onPalette(ACCENT_PRESETS, accentColour()),
    dark: !onPalette(BG_PRESETS.dark, backgroundColourFor("dark")),
    light: !onPalette(BG_PRESETS.light, backgroundColourFor("light")),
  };

  const customGround = el("input", {
    class: "swatch swatch--custom",
    type: "color",
    title: t("The colour you mixed. Click to use it, and to change it"),
    "aria-label": t("Custom background colour"),
    // Not `preventDefault`: the OS picker opens on this same click, which is
    // the other half of what it is for.
    onclick: () => {
      fromWell[activeTheme()] = true;
      setBackground(wellGround[activeTheme()]);
    },
    oninput: (event: Event) => {
      const hex = (event.target as HTMLInputElement).value;
      wellGround[activeTheme()] = hex;
      fromWell[activeTheme()] = true;
      rememberCustomColour(activeTheme(), hex);
      setBackground(hex);
    },
  });

  // The native colour well. `input` rather than `change`, so dragging around
  // the picker repaints the app as it goes.
  const custom = el("input", {
    class: "swatch swatch--custom",
    type: "color",
    title: t("The colour you mixed. Click to use it, and to change it"),
    "aria-label": t("Custom accent colour"),
    onclick: () => {
      fromWell.accent = true;
      setAccent(wellAccent);
    },
    oninput: (event: Event) => {
      const hex = (event.target as HTMLInputElement).value;
      wellAccent = hex;
      fromWell.accent = true;
      rememberCustomColour("accent", hex);
      setAccent(hex);
    },
  });

  // The wells are built into their rows once and never taken out again; see
  // `paintSwatches`.
  const swatchRow = el("div", { class: "swatches" }, custom);
  const groundRow = el("div", { class: "swatches" }, customGround);

  const paint = () => {
    const choice = themeChoice();
    themeRow.replaceChildren(
      ...THEMES.map(({ value, label }) =>
        el("button", {
          class: "segmented__option",
          text: label,
          "aria-pressed": String(choice === value),
          onclick: () => setThemeChoice(value),
        }),
      ),
    );

    paintSwatches({
      row: swatchRow,
      well: custom,
      wellHex: wellAccent,
      wellChosen: fromWell.accent,
      presets: ACCENT_PRESETS,
      current: accentColour(),
      pick: (hex) => {
        fromWell.accent = false;
        setAccent(hex);
      },
    });
    // The grounds on offer are the ones that belong to the theme on screen —
    // a dark one is no use while the page is paper.
    paintSwatches({
      row: groundRow,
      well: customGround,
      wellHex: wellGround[activeTheme()],
      wellChosen: fromWell[activeTheme()],
      presets: BG_PRESETS[activeTheme()],
      current: backgroundColour(),
      // A small dot of a dark ground looks black whatever its hue, so it wears
      // the lighter colour the ground gives its cards. Not on light, where
      // every card is all but white.
      shownAs: (hex) =>
        activeTheme() === "dark"
          ? backgroundVariables(hex, "dark")["--bg-raised"]
          : hex,
      pick: (hex) => {
        fromWell[activeTheme()] = false;
        setBackground(hex);
      },
    });
  };

  const languageRow = el(
    "div",
    { class: "segmented" },
    ...LANGUAGES.map(({ value, label }) =>
      el("button", {
        class: "segmented__option",
        text: label,
        "aria-pressed": String(languageChoice() === value),
        onclick: (event: Event) => {
          setLanguage(value);
          for (const option of languageRow.children) {
            option.setAttribute("aria-pressed", String(option === event.target));
          }
        },
      }),
    ),
  );

  paint();
  const stop = onAppearanceChange(paint);

  const name = project && nameField(project);
  if (project && name) body.append(name.node, coverField(project, open.changeCover));

  body.append(
    el(
      "div",
      { class: "field" },
      el("label", { text: t("Theme") }),
      themeRow,
    ),
    el(
      "div",
      { class: "field" },
      el("label", { text: t("Background") }),
      groundRow,
    ),
    el(
      "div",
      { class: "field" },
      el("label", { text: t("Accent") }),
      swatchRow,
      el(
        "div",
        { class: "settings__preview" },
        el("span", { class: "settings__sample-date", text: t("Day {day}", { day: 12 }) }),
        el("button", { class: "button button--primary", text: t("New entry") }),
        el("button", { class: "button", text: t("Settings") }),
      ),
    ),
    el(
      "div",
      { class: "field" },
      el("label", { text: t("Language") }),
      languageRow,
    ),
    // Low down, because it matters only to whoever shares a project.
    profileSection(project),
    el(
      "div",
      { class: "settings__restore" },
      el("button", {
        class: "button",
        text: project
          ? t("Restore deleted items")
          : t("Restore a deleted project"),
        onclick: open.restoreDeleted,
      }),
    ),
  );

  openModal({
    title: t("Settings"),
    body,
    onClose: () => {
      stop();
      // Closing with the caret still in the field keeps what was typed,
      // whether or not the browser sends a blur to a field taken off the page.
      name?.save();
    },
  });
}

/** The project's name, saved on blur and on Enter as it is in the banner. */
function nameField(project: Project): { node: HTMLElement; save: () => void } {
  let saved = project.meta.name;
  const about = `rename:${project.root}`;

  const save = () => {
    const name = input.value().trim();
    if (!name) {
      input.setValue(saved);
      return;
    }
    if (name === saved) return;
    const was = saved;
    saved = name;
    void setProjectName(name, was).then(
      () => settled(about),
      (err) => {
        saved = was;
        toastError(t("Could not rename the project"), err, about);
      },
    );
  };
  const input = markdownInput({
    class: "input",
    singleLine: true,
    placeholder: t("Project name"),
    onBlur: save,
    onKeydown: (event) => {
      if (event.key === "Enter") input.node.blur();
    },
  });
  input.setValue(saved);

  return {
    node: el(
      "div",
      { class: "field" },
      el("label", { text: t("Project name") }),
      input.node,
      el("p", { class: "hint", text: MARKDOWN_HINT_INLINE }),
    ),
    save,
  };
}

/** The project's cover, which is itself the button that changes it. */
function coverField(project: Project, changeCover: () => void): HTMLElement {
  const { cover } = project.meta;
  return el(
    "div",
    { class: "field" },
    el("label", { text: t("Cover image") }),
    cover
      ? el(
          "button",
          {
            class: "settings__cover",
            title: t("Change cover"),
            "aria-label": t("Change cover"),
            onclick: changeCover,
          },
          showSmall(
            el("img", { alt: "", decoding: "async" }) as HTMLImageElement,
            project.root,
            "cover",
            cover,
          ),
        )
      : el(
          "div",
          { class: "row" },
          el("button", {
            class: "button",
            text: t("Choose a picture"),
            onclick: changeCover,
          }),
        ),
  );
}

/**
 * Redraw a row of preset swatches, leaving the colour well beside them alone.
 *
 * The well must never be detached, not even for the instant `replaceChildren`
 * takes to hand the same node straight back: a detached `<input type="color">`
 * loses the OS picker open on it. Every touch of that picker repaints the app
 * and so ran this, which is why the picker shut the moment it was dragged.
 *
 * `wellHex` is the well's own colour and is not `current`. Stepping over to a
 * preset to compare it against what you mixed must not be what destroys what
 * you mixed — the well holds it until it is next used, so the comparison runs
 * both ways.
 *
 * `wellChosen` breaks the tie when the well holds a colour that is on the
 * palette too, so that the row has exactly one ring on it rather than two.
 *
 * `shownAs` is the colour a swatch is painted in, where that is not its own.
 */
function paintSwatches(options: {
  row: HTMLElement;
  well: HTMLInputElement;
  wellHex: string;
  wellChosen: boolean;
  presets: { name: string; hex: string }[];
  current: string;
  shownAs?: (hex: string) => string;
  pick: (hex: string) => void;
}): void {
  const { row, well, wellHex, wellChosen, presets, current, pick } = options;
  const shownAs = options.shownAs ?? ((hex: string) => hex);

  const ringed = (hex: string): boolean => current === normaliseHex(hex);
  const wellRinged = wellChosen && ringed(wellHex);

  for (const child of [...row.children]) {
    if (child !== well) child.remove();
  }
  row.prepend(
    ...presets.map(({ name, hex }) =>
      el("button", {
        class: "swatch",
        style: `background: ${shownAs(hex)}`,
        title: name,
        "aria-label": name,
        "aria-pressed": String(ringed(hex) && !wellRinged),
        onclick: () => pick(hex),
      }),
    ),
  );
  well.value = wellHex;
  well.style.setProperty("--well-fill", shownAs(wellHex));
  well.dataset.chosen = String(wellRinged);
}

/** Whether `hex` is one of the offered colours. */
const onPalette = (
  presets: { name: string; hex: string }[],
  hex: string,
): boolean => presets.some((preset) => normaliseHex(preset.hex) === hex);

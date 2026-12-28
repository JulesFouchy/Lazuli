// The fullscreen entry viewer.
//
// A card crops its picture to keep several entries on the page at once; this is
// the one place the picture is shown whole, and the one place it can be looked
// into. The arrows and the wheel walk the timeline without leaving the viewer,
// so a project can be read straight through; sideways is left alone, and is
// the app's back and forward in here as much as anywhere else.

import type { Entry, Project } from "./api";
import { assetUrl } from "./api";
import { onDateFormatChange } from "./dates";
import { t } from "./i18n";
import { plainText, renderBlocks } from "./markdown";
import { closeModal, openModal } from "./modal";
import { dateToggle } from "./timeline";
import { el } from "./ui";

/** How far a click into the picture magnifies it. */
const ZOOM = 2.5;

/** Wheel delta to accumulate before stepping to the next entry. */
const WHEEL_STEP = 60;

/** Pointer movement, in pixels, past which a press was a drag and not a click. */
const DRAG_SLOP = 4;

export interface ViewerContext {
  project: () => Project;
  /** Re-read the entry from the latest project state, or null if it is gone. */
  entry: (id: string) => Entry | null;
  /** The entries in the order the page shows them. */
  entries: () => Entry[];
  /**
   * The viewer is showing a different entry.
   *
   * Walking the timeline is not a move: it records which entry is on screen
   * without pushing a place, so Back leaves the viewer rather than retracing
   * every step one picture at a time.
   */
  moved: (id: string) => void;
}

interface OpenViewer {
  id: string;
  context: ViewerContext;
  /** The whole of the dialog: stage, caption and the margin around both. */
  body: HTMLElement;
  stage: HTMLElement;
  caption: HTMLElement;
  /** The picture, or null for an entry that has none. */
  image: HTMLImageElement | null;
  /** What the stage was last drawn from, so a rescan only rebuilds a changed picture. */
  shown: string;
  /** Magnified, and therefore pannable. */
  zoomed: boolean;
  panX: number;
  panY: number;
}

let viewer: OpenViewer | null = null;

export function openLightbox(id: string, context: ViewerContext): void {
  if (!context.entry(id)) return;

  const stage = el("div", { class: "viewer__stage" });
  const caption = el("div", { class: "viewer__caption" });
  const body = el("div", { class: "viewer" }, stage, caption);

  bindPointer(body);

  openModal({
    // No header: the date is in the caption, under the picture it belongs to.
    title: null,
    class: "modal--viewer",
    body,
    onClose: () => {
      viewer = null;
      wheelTowards = 0;
    },
  });

  // After `openModal`, which dismisses whatever was there and so clears this.
  viewer = {
    id,
    context,
    body,
    stage,
    caption,
    image: null,
    shown: "",
    zoomed: false,
    panX: 0,
    panY: 0,
  };
  draw({ reset: true });
}

/**
 * Bring the viewer up to date after a rescan.
 *
 * Keeps the magnification: a rescan is the app's own writes coming back, and
 * losing your place in a picture every time something on disk settles would
 * make the viewer unusable while anything else is happening.
 */
export function refreshLightbox(id: string, context: ViewerContext): void {
  // Not the entry on screen — or the viewer is not open. Either way there is
  // nothing here to correct.
  if (!viewer || viewer.id !== id) return;
  viewer.context = context;
  draw();
}

/** Move `delta` entries along the page's own order, if there is one to move to. */
function step(delta: number): void {
  if (!viewer) return;
  const entries = viewer.context.entries();
  const at = entries.findIndex((entry) => entry.id === viewer?.id);
  const target = at < 0 ? undefined : entries[at + delta];
  if (!target) return;
  viewer.id = target.id;
  viewer.context.moved(target.id);
  draw({ reset: true });
}

/**
 * Redraw whatever has changed.
 *
 * `reset` is for arriving at a different entry, where carrying a magnification
 * over would land the next picture cropped to a corner of the one before.
 */
function draw(options: { reset?: boolean } = {}): void {
  if (!viewer) return;
  const { context, stage, caption } = viewer;
  const entry = context.entry(viewer.id);

  if (options.reset) {
    viewer.zoomed = false;
    viewer.panX = 0;
    viewer.panY = 0;
  }

  if (!entry) {
    viewer.image = null;
    viewer.shown = "gone";
    viewer.zoomed = false;
    stage.replaceChildren(
      el("p", { class: "empty", text: t("This entry is gone.") }),
    );
    caption.replaceChildren();
    applyTransform();
    return;
  }

  // Rebuilding an unchanged picture would reload it, and a reload is a flash of
  // nothing where the picture was.
  const shown = `${entry.id}::${entry.image ?? ""}`;
  if (shown !== viewer.shown) {
    viewer.shown = shown;
    viewer.image = entry.image
      ? (el("img", {
          class: "viewer__image",
          src: assetUrl(
            context.project().root,
            "entries",
            entry.id,
            entry.image,
          ),
          alt: plainText(entry.text) || t("Entry illustration"),
          // Until it has loaded there is no `naturalWidth`, and so no
          // rectangle to give it; this is the first moment there is one.
          onload: () => applyTransform(),
        }) as HTMLImageElement)
      : null;
    stage.replaceChildren(
      viewer.image ??
        el("div", { class: "viewer__placeholder", text: t("No image chosen") }),
    );
  }

  drawCaption(entry);
  applyTransform();
}

/**
 * The date and the note, each in a frame of its own.
 *
 * Two frames rather than one pill that fits its sentence: the date then starts
 * at the same place on every entry, and walking the timeline does not shuffle
 * it about under the eye.
 */
function drawCaption(entry: Entry): void {
  if (!viewer) return;
  viewer.caption.replaceChildren(
    el("div", { class: "viewer__date" }, dateToggle(entry)),
    el(
      "div",
      { class: "viewer__note" },
      // A `div`, as on the card and for the same reason: the note can hold a
      // heading or a list, and a `p` cannot contain either.
      el(
        "div",
        {
          class: entry.text
            ? "viewer__text"
            : "viewer__text viewer__text--empty",
        },
        entry.text ? renderBlocks(entry.text) : t("No note yet"),
      ),
    ),
  );
}

// --- zoom and pan ----------------------------------------------------------
//
// The stage is whatever the caption leaves, and the picture is the largest
// rectangle of its own proportions that fits in it. Nothing in the stylesheet
// can work that rectangle out, so `sizeToPicture` below measures it and gives
// it to the element: the element is then the picture exactly, which is what
// lets the stylesheet give it an opaque background without blacking out the
// letterbox bars either side. That rectangle is also what panning is clamped
// against, and what tells a click on the picture from a click on the bare
// stage beside it.
//
// Magnifying is a transform on the element, so it leaves that rectangle alone —
// every measurement here is of the unmagnified picture, and `ZOOM` is applied
// to it where it matters.

/** Where the picture actually is: its size within the stage, and the stage's. */
function geometry(): {
  stage: DOMRect;
  width: number;
  height: number;
} | null {
  const image = viewer?.image;
  if (!viewer || !image || !image.naturalWidth) return null;
  const stage = viewer.stage.getBoundingClientRect();
  const fit = Math.min(
    stage.width / image.naturalWidth,
    stage.height / image.naturalHeight,
  );
  return {
    stage,
    width: image.naturalWidth * fit,
    height: image.naturalHeight * fit,
  };
}

/** Keep the pan within the range that still leaves the picture covering the stage. */
function clampPan(): void {
  if (!viewer) return;
  const geo = geometry();
  if (!geo || !viewer.zoomed) {
    viewer.panX = 0;
    viewer.panY = 0;
    return;
  }
  const limitX = Math.max(0, (geo.width * ZOOM - geo.stage.width) / 2);
  const limitY = Math.max(0, (geo.height * ZOOM - geo.stage.height) / 2);
  viewer.panX = Math.max(-limitX, Math.min(limitX, viewer.panX));
  viewer.panY = Math.max(-limitY, Math.min(limitY, viewer.panY));
}

/**
 * Give the element the picture's rectangle, so the two are the same thing.
 *
 * Fills the stage rather than only shrinking to it: a small picture is exactly
 * the one worth blowing up. Before the picture has loaded there is no rectangle
 * to give, and the stylesheet's max-widths hold it until there is.
 */
function sizeToPicture(): void {
  const image = viewer?.image;
  if (!image) return;
  const geo = geometry();
  if (!geo) return;
  image.style.width = `${geo.width}px`;
  image.style.height = `${geo.height}px`;
}

function applyTransform(): void {
  if (!viewer) return;
  sizeToPicture();
  clampPan();
  const { image, body, zoomed, panX, panY } = viewer;
  if (image) {
    image.style.transform = zoomed
      ? `translate(${panX}px, ${panY}px) scale(${ZOOM})`
      : "";
  }
  body.classList.toggle("viewer--zoomed", zoomed);
}

/** Whether a point in the window is on the picture rather than beside it. */
function onPicture(clientX: number, clientY: number): boolean {
  if (!viewer) return false;
  // No picture at all: the stage is bare from edge to edge, and a click
  // anywhere on it is a click beside nothing.
  if (!viewer.image) return false;
  const geo = geometry();
  // There is a picture, but it has not arrived yet and so has no rectangle to
  // be inside. A click while it loads must not be read as a click past it and
  // take the viewer down.
  if (!geo) return true;
  // Magnified, the picture covers the stage in at least one direction and the
  // bars are gone; treat the whole stage as picture rather than doing the
  // arithmetic twice.
  if (viewer.zoomed) return true;
  const dx = Math.abs(clientX - (geo.stage.left + geo.stage.width / 2));
  const dy = Math.abs(clientY - (geo.stage.top + geo.stage.height / 2));
  return dx <= geo.width / 2 && dy <= geo.height / 2;
}

/**
 * Clicking and dragging in the viewer.
 *
 * A click on the picture magnifies it around the point clicked, and a click
 * anywhere while it is magnified puts it back. A click beside a picture that
 * does not fill the stage — on the bare stage or in the margin — dismisses,
 * which is what a click there would do over any other dialog. The caption is
 * exempt from all three: its date is a toggle with a click of its own, and a
 * click on the note is a click on nothing.
 *
 * A drag moves the picture pixel for pixel with the pointer, so it stays under
 * the hand that is moving it. It is bound to the whole viewer, margin and
 * caption included, and not to the stage: at 2.5x the far side of the picture
 * is further away than the edge of the screen, so the drag that reaches it
 * runs the pointer into that edge with the picture still short of its corner,
 * and the hand has to let go and take hold again where it is. Where it is, is
 * wherever the screen's edge falls across the window — the margin or the
 * caption as often as the stage — and a press there that did nothing was the
 * picture being stuck in a corner. A drag that starts on the caption's date
 * must not flip it on release, hence the swallowed click.
 *
 * Two other ways a drag has got stuck. A drag across the middle of the picture
 * used to select the image, silently, and the browser answers a press on a
 * selected image by dragging the image itself: `pointercancel` on the first
 * move, and the picture stayed put until something cleared the selection —
 * that one is the stylesheet's `user-select: none` and the `dragstart` handler.
 * And a release the viewer never saw: let go outside the window and no
 * `pointerup` arrives, so the drag stayed live and the picture went on
 * following a pointer with no button held — hence the check on `buttons` and
 * the two backstops at the bottom of this file.
 */
let dragging = false;
let lastX = 0;
let lastY = 0;
let travelled = 0;
/** The press landed on the caption, whose date has a click of its own. */
let pressedCaption = false;
/** The press turned out to be a drag, so the click it ends with means nothing. */
let swallowClick = false;

function endDrag(): void {
  dragging = false;
}

function bindPointer(body: HTMLElement): void {
  // No pointer capture: it would retarget the click that follows a press from
  // the caption's date to the viewer, and the toggle would never see it. The
  // viewer fills the window, so there is nowhere inside it for a pointer to
  // stray to; outside the window is the backstops' job.
  body.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || !viewer) return;
    dragging = true;
    swallowClick = false;
    travelled = 0;
    lastX = event.clientX;
    lastY = event.clientY;
    pressedCaption = viewer.caption.contains(event.target as Node);
  });

  body.addEventListener("pointermove", (event) => {
    if (!dragging || !viewer) return;
    if ((event.buttons & 1) === 0) {
      endDrag();
      return;
    }
    const dx = event.clientX - lastX;
    const dy = event.clientY - lastY;
    lastX = event.clientX;
    lastY = event.clientY;
    travelled += Math.abs(dx) + Math.abs(dy);
    if (!viewer.zoomed) return;
    viewer.panX += dx;
    viewer.panY += dy;
    applyTransform();
  });

  body.addEventListener("pointerup", (event) => {
    if (!dragging || !viewer) return;
    const wasDrag = travelled > DRAG_SLOP;
    endDrag();
    // A drag that happened to end where it started is still a drag.
    swallowClick = wasDrag;
    if (wasDrag || pressedCaption) return;

    if (viewer.zoomed) {
      viewer.zoomed = false;
      applyTransform();
      return;
    }
    if (!onPicture(event.clientX, event.clientY)) {
      closeModal();
      return;
    }
    zoomAt(event.clientX, event.clientY);
  });

  // Before the click reaches whatever the drag ended on: the date toggle, if
  // the drag started there and came back.
  body.addEventListener(
    "click",
    (event) => {
      if (!swallowClick) return;
      swallowClick = false;
      event.stopPropagation();
    },
    { capture: true },
  );

  body.addEventListener("pointercancel", endDrag);

  // Nothing in the viewer is for dragging out of it. The stylesheet already
  // keeps a drag from selecting anything, and a selection is what the browser
  // would otherwise start dragging; this is the same intent at the point where
  // it would take effect.
  body.addEventListener("dragstart", (event) => event.preventDefault());
}

// The release that ends a drag may happen where the viewer never sees it —
// outside the window, or with the window losing focus underneath it.
window.addEventListener("pointerup", endDrag);
window.addEventListener("blur", endDrag);

// A stage of a different size is a picture of a different size, and the pan it
// will take is different too. Every other way the stage can change shape goes
// through `draw`, which ends in the same place.
window.addEventListener("resize", () => {
  if (viewer) applyTransform();
});

/** Magnify about a point, so whatever was under the cursor stays under it. */
function zoomAt(clientX: number, clientY: number): void {
  const geo = geometry();
  if (!viewer || !geo) return;
  const fromCentreX = clientX - (geo.stage.left + geo.stage.width / 2);
  const fromCentreY = clientY - (geo.stage.top + geo.stage.height / 2);
  viewer.zoomed = true;
  // The transform scales about the centre, so a point `d` from it lands at
  // `ZOOM * d`; this is the translation that undoes that for the point clicked.
  viewer.panX = fromCentreX * (1 - ZOOM);
  viewer.panY = fromCentreY * (1 - ZOOM);
  applyTransform();
}

// --- walking the timeline ---------------------------------------------------

/**
 * Wheel travel since the last step, so one flick is one entry.
 *
 * A wheel reports a stream of small deltas rather than one event per notch, and
 * a trackpad reports dozens; without a threshold a single gesture would run off
 * the end of the project.
 */
let wheelTowards = 0;

window.addEventListener(
  "wheel",
  (event) => {
    if (!viewer) return;
    // Sideways is the app's back and forward, in here as much as anywhere
    // else, so it is left for the shell to read — untouched, default and all,
    // which is how the shell knows the viewer has not claimed it.
    if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    // The page behind is already locked, but the overlay is not a scroller and
    // the browser would otherwise look for one.
    event.preventDefault();

    // The same whether or not the picture is magnified: the wheel is how you
    // move through the project, and a gesture that changed meaning depending on
    // how closely you happened to be looking would be a trap. Dragging is how
    // you get around a magnified picture.
    const delta = event.deltaY;
    // Turning back mid-gesture starts the count again rather than cancelling
    // out what has already been wound up.
    if (delta * wheelTowards < 0) wheelTowards = 0;
    wheelTowards += delta;
    if (Math.abs(wheelTowards) < WHEEL_STEP) return;
    // Down is further along the page, which is the direction the right arrow
    // goes.
    step(wheelTowards > 0 ? 1 : -1);
    wheelTowards = 0;
  },
  { passive: false },
);

/** Back along the page, and forward. Up and down because the page is a column. */
const ARROWS = new Map([
  ["ArrowLeft", -1],
  ["ArrowUp", -1],
  ["ArrowRight", 1],
  ["ArrowDown", 1],
]);

window.addEventListener("keydown", (event) => {
  if (!viewer || event.ctrlKey || event.metaKey || event.altKey) return;
  const delta = ARROWS.get(event.key);
  if (delta === undefined) return;
  event.preventDefault();
  step(delta);
});

// The caption's date is a toggle like any other, and flips the whole page. The
// page behind redraws itself; the caption has to follow, or the one date the
// user actually clicked is the one that does not change.
onDateFormatChange(() => {
  const entry = viewer?.context.entry(viewer.id);
  if (entry) drawCaption(entry);
});

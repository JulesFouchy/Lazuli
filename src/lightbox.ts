// The fullscreen entry viewer.
//
// A card crops its picture to keep several entries on the page at once; this is
// the one place the picture is shown whole, and the one place it can be looked
// into. The arrows and the wheel walk the timeline without leaving the viewer,
// so a project can be read straight through; a sideways wheel is left alone,
// and is the app's back and forward in here as much as anywhere else. On a
// touch screen, where there is neither, a sideways swipe walks it instead.

import type { Entry, Project } from "./api";
import { assetUrl } from "./api";
import { onDateFormatChange } from "./dates";
import { t } from "./i18n";
import { plainText, renderBlocks } from "./markdown";
import { closeModal, openModal } from "./modal";
import { coarsePointer } from "./platform";
import { dateToggle } from "./timeline";
import { el } from "./ui";

/** How far a click into the picture magnifies it. */
const ZOOM = 2.5;

/** How far a pinch or Ctrl and the wheel can. */
const MAX_ZOOM = 8;

/** How far a finger goes sideways before letting go turns the page. */
const SWIPE = 60;

/** How long pages take to slide to rest. `.viewer--sliding` has the same. */
const SLIDE_MS = 240;

/** The space between a page and the one beside it, in pixels. */
const PAGE_GAP = 24;

/** Two taps this close together, in milliseconds, are a double tap. */
const DOUBLE_TAP = 300;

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

/** What the stage shows for one entry: its picture, or a box saying it has none. */
interface Page {
  node: HTMLElement;
  /** The picture, or null for an entry that has none. */
  image: HTMLImageElement | null;
  /** What it was drawn from, so a rescan only rebuilds a changed picture. */
  key: string;
}

interface OpenViewer {
  id: string;
  context: ViewerContext;
  /** The whole of the dialog: stage, caption and the margin around both. */
  body: HTMLElement;
  stage: HTMLElement;
  caption: HTMLElement;
  /** Null when the entry is gone. */
  page: Page | null;
  /** The page a swipe is bringing in or taking out: 1 is on the right, -1 on the left. */
  beside: (Page & { side: 1 | -1 }) | null;
  /** How magnified the picture is. Past 1 it can be panned. */
  scale: number;
  panX: number;
  panY: number;
  /** How far a finger has pulled the page sideways. */
  swipe: number;
  /** The timer that ends a slide, while there is one. */
  sliding: number | undefined;
  /** The pictures either side, held so that the browser keeps them. */
  fetched: HTMLImageElement[];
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
      window.clearTimeout(viewer?.sliding);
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
    page: null,
    beside: null,
    scale: 1,
    panX: 0,
    panY: 0,
    swipe: 0,
    sliding: undefined,
    fetched: [],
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

/** The entry `delta` along the timeline's own order, if there is one. */
function neighbour(delta: number): Entry | undefined {
  if (!viewer) return undefined;
  const entries = viewer.context.entries();
  const at = entries.findIndex((entry) => entry.id === viewer?.id);
  return at < 0 ? undefined : entries[at + delta];
}

/** Move `delta` entries along, if there is one to move to. */
function step(delta: number): void {
  const target = neighbour(delta);
  if (!viewer || !target) return;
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
    stopSliding();
    viewer.scale = 1;
  }

  if (!entry) {
    stopSliding();
    viewer.page = null;
    viewer.scale = 1;
    stage.replaceChildren(
      el("p", { class: "empty", text: t("This entry is gone.") }),
    );
    caption.replaceChildren();
    applyTransform();
    return;
  }

  // Rebuilding an unchanged picture would reload it, and a reload is a flash of
  // nothing where the picture was.
  if (viewer.page?.key !== pageKey(entry)) {
    stopSliding();
    viewer.page = makePage(entry, context);
    stage.replaceChildren(viewer.page.node);
  }

  drawCaption(entry);
  applyTransform();
}

const pageKey = (entry: Entry): string => `${entry.id}::${entry.image ?? ""}`;

function makePage(entry: Entry, context: ViewerContext): Page {
  const key = pageKey(entry);
  if (!entry.image) {
    const node = el("div", {
      class: "viewer__placeholder",
      text: t("No image chosen"),
    });
    return { node, image: null, key };
  }
  const image = el("img", {
    class: "viewer__image",
    src: pictureUrl(entry.id, entry.image, context),
    alt: plainText(entry.text) || t("Entry illustration"),
    // Until it has loaded there is no `naturalWidth`, and so no rectangle to
    // give it; this is the first moment there is one.
    onload: () => {
      applyTransform();
      if (viewer?.page?.image === image) fetchNeighbours();
    },
  }) as HTMLImageElement;
  return { node: image, image, key };
}

const pictureUrl = (
  id: string,
  filename: string,
  context: ViewerContext,
): string => assetUrl(context.project().root, "entries", id, filename);

/** Fetch the pictures either side, so a swipe has something to bring in. */
function fetchNeighbours(): void {
  if (!viewer || !coarsePointer()) return;
  const { context } = viewer;
  viewer.fetched = [neighbour(1), neighbour(-1)].flatMap((entry) => {
    if (!entry?.image) return [];
    const image = new Image();
    image.src = pictureUrl(entry.id, entry.image, context);
    return [image];
  });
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
  );
  if (!entry.text) return;
  viewer.caption.append(
    el(
      "div",
      { class: "viewer__note" },
      // A `div`, as on the card and for the same reason: the note can hold a
      // heading or a list, and a `p` cannot contain either.
      el("div", { class: "viewer__text" }, renderBlocks(entry.text)),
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
// every measurement here is of the unmagnified picture, and `scale` is applied
// to it where it matters.

/** Where a picture actually is: its size within the stage, and the stage's. */
function geometry(image = viewer?.page?.image): {
  stage: DOMRect;
  width: number;
  height: number;
} | null {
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
  if (!geo || viewer.scale === 1) {
    viewer.panX = 0;
    viewer.panY = 0;
    return;
  }
  const limitX = Math.max(0, (geo.width * viewer.scale - geo.stage.width) / 2);
  const limitY = Math.max(0, (geo.height * viewer.scale - geo.stage.height) / 2);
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
function sizeToPicture(image: HTMLImageElement | null | undefined): void {
  if (!image) return;
  const geo = geometry(image);
  if (!geo) return;
  image.style.width = `${geo.width}px`;
  image.style.height = `${geo.height}px`;
}

function applyTransform(): void {
  if (!viewer) return;
  const { page, beside, body, swipe } = viewer;
  sizeToPicture(page?.image);
  sizeToPicture(beside?.image);
  clampPan();
  const { scale, panX, panY } = viewer;
  // With nothing on that side the page gives a little, and goes back.
  const pulled = beside ? swipe : swipe / 3;
  if (page) place(page.node, panX + pulled, panY, scale);
  if (beside) place(beside.node, pulled + beside.side * pageSpan(), 0, 1);
  body.classList.toggle("viewer--zoomed", scale > 1);
}

function place(node: HTMLElement, x: number, y: number, scale: number): void {
  node.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
}

// --- turning the page -------------------------------------------------------
//
// A finger pulls the page and the one beside it along together, as a phone's
// gallery does. Letting go far enough makes that one the page at once, and what
// is left is only the two of them sliding to rest, which anything may cut short.

/** From one page to the next. */
const pageSpan = (): number => (viewer?.stage.clientWidth ?? 0) + PAGE_GAP;

/** Have the page the finger is pulling in there to be seen, if there is one. */
function bringBeside(): void {
  if (!viewer || viewer.swipe === 0) return;
  const side = viewer.swipe < 0 ? 1 : -1;
  if (viewer.beside?.side === side) return;
  viewer.beside?.node.remove();
  viewer.beside = null;
  const entry = neighbour(side);
  if (!entry) return;
  viewer.beside = { ...makePage(entry, viewer.context), side };
  viewer.stage.append(viewer.beside.node);
}

/** Make the page beside this one the page, if there is one. */
function turnPage(): void {
  if (!viewer?.beside || !viewer.page) return;
  const { page: leaving, beside } = viewer;
  const target = neighbour(beside.side);
  if (!target) return;
  slide(() => {
    if (!viewer) return;
    viewer.beside = { ...leaving, side: beside.side === 1 ? -1 : 1 };
    viewer.page = { node: beside.node, image: beside.image, key: beside.key };
    viewer.swipe = 0;
    viewer.id = target.id;
    viewer.context.moved(target.id);
    draw();
  });
  fetchNeighbours();
}

/**
 * Do `change`, and have the pages slide from where they were to where it puts
 * them.
 *
 * Measured rather than worked out: another entry's note is another height, which
 * leaves the stage, and so both pictures, another size.
 */
function slide(change: () => void): void {
  if (!viewer) return;
  const nodes = [viewer.page, viewer.beside].flatMap((page) =>
    page ? [page.node] : [],
  );
  const before = nodes.map((node) => node.getBoundingClientRect());
  viewer.body.classList.remove("viewer--sliding");
  change();
  const { beside } = viewer;
  nodes.forEach((node, index) => {
    const was = before[index];
    const is = node.getBoundingClientRect();
    const rest = node === beside?.node ? beside.side * pageSpan() : 0;
    place(
      node,
      rest + (was.left + was.right - is.left - is.right) / 2,
      (was.top + was.bottom - is.top - is.bottom) / 2,
      // Neither has a width before its picture has loaded.
      was.width && is.width ? was.width / is.width : 1,
    );
  });
  // Laid out there first, or there is nothing to slide from.
  void viewer.stage.offsetWidth;
  viewer.body.classList.add("viewer--sliding");
  applyTransform();
  window.clearTimeout(viewer.sliding);
  viewer.sliding = window.setTimeout(stopSliding, SLIDE_MS);
}

/** Leave the page alone on the stage, where it belongs, at once. */
function stopSliding(): void {
  if (!viewer) return;
  window.clearTimeout(viewer.sliding);
  viewer.sliding = undefined;
  viewer.body.classList.remove("viewer--sliding");
  viewer.beside?.node.remove();
  viewer.beside = null;
  viewer.swipe = 0;
  applyTransform();
}

/** Whether a point in the window is on the picture rather than beside it. */
function onPicture(clientX: number, clientY: number): boolean {
  if (!viewer) return false;
  // No picture at all: the stage is bare from edge to edge, and a click
  // anywhere on it is a click beside nothing.
  if (!viewer.page?.image) return false;
  const geo = geometry();
  // There is a picture, but it has not arrived yet and so has no rectangle to
  // be inside. A click while it loads must not be read as a click past it and
  // take the viewer down.
  if (!geo) return true;
  // Magnified, the picture covers the stage in at least one direction and the
  // bars are gone; treat the whole stage as picture rather than doing the
  // arithmetic twice.
  if (viewer.scale > 1) return true;
  const dx = Math.abs(clientX - (geo.stage.left + geo.stage.width / 2));
  const dy = Math.abs(clientY - (geo.stage.top + geo.stage.height / 2));
  return dx <= geo.width / 2 && dy <= geo.height / 2;
}

/**
 * Clicking, dragging, swiping and pinching in the viewer.
 *
 * A click on the picture magnifies it around the point clicked, and a click
 * anywhere while it is magnified puts it back. A finger has to tap twice for
 * either, which is what every phone gallery asks and what keeps a stray touch
 * from throwing the picture about. A click beside a picture that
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
/** Every finger, or the mouse, that is down, and where it is. */
const down = new Map<number, { x: number; y: number }>();
/** There have been two of them since the first came down: not a tap or a swipe. */
let pinched = false;
/** When and where a finger last tapped the picture. */
let lastTap = { at: 0, x: 0, y: 0 };
/** The press landed on the caption, whose date has a click of its own. */
let pressedCaption = false;
/** The press turned out to be a drag, so the click it ends with means nothing. */
let swallowClick = false;

function endDrag(): void {
  dragging = false;
  down.clear();
  if (!viewer?.swipe) return;
  slide(() => {
    if (viewer) viewer.swipe = 0;
    applyTransform();
  });
}

/** The middle of two fingers, and how far apart they are. */
function pinch(): { x: number; y: number; apart: number } {
  const [a, b] = [...down.values()];
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    apart: Math.hypot(a.x - b.x, a.y - b.y),
  };
}

function bindPointer(body: HTMLElement): void {
  // No pointer capture: it would retarget the click that follows a press from
  // the caption's date to the viewer, and the toggle would never see it. The
  // viewer fills the window, so there is nowhere inside it for a pointer to
  // stray to; outside the window is the backstops' job.
  body.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || !viewer) return;
    down.set(event.pointerId, { x: event.clientX, y: event.clientY });
    stopSliding();
    if (down.size > 1) {
      pinched = true;
      return;
    }
    pinched = false;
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
    if (!down.has(event.pointerId)) return;
    if (down.size > 1) {
      const before = pinch();
      down.set(event.pointerId, { x: event.clientX, y: event.clientY });
      const now = pinch();
      viewer.panX += now.x - before.x;
      viewer.panY += now.y - before.y;
      zoomTo(viewer.scale * (now.apart / before.apart), now.x, now.y);
      // Whichever finger is left at the end carries on from where it is.
      lastX = event.clientX;
      lastY = event.clientY;
      return;
    }
    const dx = event.clientX - lastX;
    const dy = event.clientY - lastY;
    lastX = event.clientX;
    lastY = event.clientY;
    travelled += Math.abs(dx) + Math.abs(dy);
    if (viewer.scale === 1) {
      if (event.pointerType !== "touch" || pinched) return;
      viewer.swipe += dx;
      bringBeside();
      applyTransform();
      return;
    }
    viewer.panX += dx;
    viewer.panY += dy;
    applyTransform();
  });

  body.addEventListener("pointerup", (event) => {
    if (!dragging || !viewer) return;
    down.delete(event.pointerId);
    if (down.size > 0) {
      // One finger of a pinch is still down, and may go on to pan.
      const [left] = down.values();
      lastX = left.x;
      lastY = left.y;
      return;
    }
    const touch = event.pointerType === "touch";
    const wasDrag = pinched || travelled > (touch ? SWIPE / 6 : DRAG_SLOP);
    if (Math.abs(viewer.swipe) > SWIPE) turnPage();
    endDrag();
    // A drag that happened to end where it started is still a drag.
    swallowClick = wasDrag;
    if (wasDrag || pressedCaption) return;

    const { clientX: x, clientY: y } = event;
    if (!onPicture(x, y)) {
      closeModal();
      return;
    }
    if (touch) {
      const again =
        event.timeStamp - lastTap.at < DOUBLE_TAP &&
        Math.hypot(x - lastTap.x, y - lastTap.y) < 40;
      lastTap = { at: again ? 0 : event.timeStamp, x, y };
      if (!again) return;
    }
    zoomTo(viewer.scale > 1 ? 1 : ZOOM, x, y);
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
window.addEventListener("pointerup", (event) => {
  down.delete(event.pointerId);
  if (down.size === 0) endDrag();
});
window.addEventListener("blur", endDrag);

// A stage of a different size is a picture of a different size, and the pan it
// will take is different too. Every other way the stage can change shape goes
// through `draw`, which ends in the same place.
window.addEventListener("resize", () => {
  if (viewer) applyTransform();
});

/** Magnify about a point, so whatever was under the cursor stays under it. */
function zoomTo(scale: number, clientX: number, clientY: number): void {
  const geo = geometry();
  if (!viewer || !geo) return;
  const x = clientX - (geo.stage.left + geo.stage.width / 2);
  const y = clientY - (geo.stage.top + geo.stage.height / 2);
  const next = Math.max(1, Math.min(MAX_ZOOM, scale));
  // The transform scales about the centre and then pans, so what is now under
  // the point was `(x - pan) / scale` from the centre of the picture, and this
  // is the pan that keeps it there.
  const by = next / viewer.scale;
  viewer.panX = x - (x - viewer.panX) * by;
  viewer.panY = y - (y - viewer.panY) * by;
  viewer.scale = next;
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
    // With Ctrl it magnifies, and a trackpad's pinch arrives as the same thing.
    if (event.ctrlKey) {
      event.preventDefault();
      zoomTo(
        viewer.scale * Math.exp(-event.deltaY / 200),
        event.clientX,
        event.clientY,
      );
      return;
    }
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

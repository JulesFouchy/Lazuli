// Dragging a row to somewhere else.
//
// Under a finger a drag begins with a hold, because a finger that simply moves
// is scrolling. The hold is the same one that opens the row's menu: let go and
// the menu stays, move and it gives way to the drag.
//
// Built on pointer events rather than HTML5 drag-and-drop. The window already
// listens for files being dropped onto it — that is how images are added — and
// on Windows the WebView2 host takes the OS drag over, so a `dragstart` inside
// the page competes with it. Pointer events are also the only way to get a
// pointer *capture*, which is what keeps a drag alive when the pointer leaves
// the row it started on.

import { closeContextMenu } from "./context-menu";

export interface DragOptions {
  /** The element being dragged. It is moved within its own parent. */
  node: HTMLElement;
  /** The rows it is among, in the order they are shown, itself included. */
  items: () => HTMLElement[];
  /** Dropped, at this index among the rows. */
  onDrop: (index: number) => void;
  /** Called once the drag is real, which is after the threshold is passed. */
  onStart?: () => void;
  /** Called however the drag ends, including a cancel. */
  onEnd?: () => void;
}

/**
 * How far the pointer moves before this is a drag and not a click.
 *
 * Nothing happens below it, so a click on a row still opens the project and a
 * right-click still opens its menu.
 */
const THRESHOLD = 5;

/** The same for a finger, which is never quite still. */
const TOUCH_THRESHOLD = 10;

/** How close to the edge of the scroller the pointer pulls the list along. */
const SCROLL_MARGIN = 64;
const SCROLL_SPEED = 14;

export function beginDrag(event: PointerEvent, options: DragOptions): void {
  // The left button only: a right-click is for the context menu, and the
  // middle one for nothing here.
  if (event.button !== 0) return;
  const touch = event.pointerType === "touch";
  const threshold = touch ? TOUCH_THRESHOLD : THRESHOLD;

  const { node } = options;
  const parent = node.parentElement;
  if (!parent) return;

  const startX = event.clientX;
  const startY = event.clientY;
  const origin = node.nextElementSibling;
  const pointer = event.pointerId;

  let ghost: HTMLElement | null = null;
  /** Where the row was on screen when the drag began, which is the ghost's. */
  let rect = new DOMRect();
  let scrolling = 0;
  let dragging = false;
  /** Allowed to become a drag: a finger has to have been held first. */
  let ready = !touch;
  /** The last horizontal position, which an autoscroll re-places the row at. */
  let lastX = startX;

  const scroller = scrollerOf(node);

  const start = (): void => {
    rect = node.getBoundingClientRect();
    ghost = node.cloneNode(true) as HTMLElement;
    ghost.classList.add("drag-ghost");
    ghost.style.width = `${rect.width}px`;
    ghost.style.height = `${rect.height}px`;
    ghost.style.left = `${rect.left}px`;
    ghost.style.top = `${rect.top}px`;
    document.body.append(ghost);
    node.classList.add("drag-source");
    // So the drag survives the pointer leaving the row, which it does at once:
    // the row moves out from under it.
    node.setPointerCapture(pointer);
    document.body.classList.add("dragging");
    options.onStart?.();
  };

  const place = (clientX: number, clientY: number): void => {
    if (!ghost) return;

    ghost.style.transform = `translate(${clientX - startX}px, ${clientY - startY}px)`;

    // Past the middle of a neighbour is past that neighbour, and it is the
    // edge of what is dragged that has to get there rather than the pointer: a
    // card with a picture is most of a screen tall, and one held by its date
    // would have to be carried all the way down the next.
    const top = rect.top + clientY - startY;
    const items = options.items();
    const at = items.indexOf(node);
    const before = items.find((item, index) => {
      if (item === node) return false;
      const area = item.getBoundingClientRect();
      const edge = index < at ? top : top + rect.height;
      return edge < area.top + area.height / 2;
    });
    parent.insertBefore(node, before ?? null);
  };

  const autoScroll = (clientY: number): void => {
    cancelAnimationFrame(scrolling);
    if (!scroller) return;
    const area =
      scroller === document.scrollingElement
        ? new DOMRect(0, 0, window.innerWidth, window.innerHeight)
        : scroller.getBoundingClientRect();
    const up = clientY - area.top;
    const down = area.bottom - clientY;
    const by =
      up < SCROLL_MARGIN
        ? -SCROLL_SPEED * (1 - up / SCROLL_MARGIN)
        : down < SCROLL_MARGIN
          ? SCROLL_SPEED * (1 - down / SCROLL_MARGIN)
          : 0;
    if (by === 0) return;
    const step = (): void => {
      scroller.scrollTop += by;
      // The row is placed again as the list slides under the pointer, which
      // has not moved: without this the gap stays where it was on screen.
      place(lastX, clientY);
      scrolling = requestAnimationFrame(step);
    };
    scrolling = requestAnimationFrame(step);
  };

  const onMove = (move: PointerEvent): void => {
    if (move.pointerId !== pointer) return;
    if (!dragging) {
      if (
        Math.abs(move.clientX - startX) < threshold &&
        Math.abs(move.clientY - startY) < threshold
      ) {
        return;
      }
      if (!ready) {
        finish(false);
        return;
      }
      closeContextMenu();
      // Repainted out of the page between the press and the move — a fresh
      // list landing, say. There is nothing left to drag, and a capture on a
      // detached node throws.
      if (!node.isConnected) {
        finish(false);
        return;
      }
      dragging = true;
      start();
    }
    lastX = move.clientX;
    place(move.clientX, move.clientY);
    autoScroll(move.clientY);
  };

  const finish = (dropped: boolean): void => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onCancel);
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("contextmenu", onHold, true);
    window.removeEventListener("touchmove", onTouchMove);
    cancelAnimationFrame(scrolling);
    if (!dragging) return;

    ghost?.remove();
    node.classList.remove("drag-source");
    document.body.classList.remove("dragging");
    if (node.hasPointerCapture(pointer)) node.releasePointerCapture(pointer);

    // The click that a pointerup brings with it would open the project that
    // was just dragged. Dropped in place or not, the gesture was a drag.
    const swallow = (click: Event): void => {
      click.stopPropagation();
      click.preventDefault();
    };
    window.addEventListener("click", swallow, true);
    setTimeout(() => window.removeEventListener("click", swallow, true));

    if (dropped) {
      options.onDrop(options.items().indexOf(node));
    } else {
      parent.insertBefore(node, origin);
    }
    options.onEnd?.();
  };

  const onUp = (up: PointerEvent): void => {
    if (up.pointerId === pointer) finish(true);
  };
  const onCancel = (cancelled: PointerEvent): void => {
    if (cancelled.pointerId === pointer) finish(false);
  };
  const onKey = (key: KeyboardEvent): void => {
    if (key.key !== "Escape") return;
    key.stopPropagation();
    finish(false);
  };

  // What the browser reports a long press as.
  const onHold = (): void => {
    ready = true;
  };
  // Once held, the finger is the drag's: without this the page would scroll
  // under it, and cancel the pointer.
  const onTouchMove = (move: TouchEvent): void => {
    if (ready) move.preventDefault();
  };

  if (touch) {
    window.addEventListener("contextmenu", onHold, true);
    window.addEventListener("touchmove", onTouchMove, { passive: false });
  }
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onCancel);
  window.addEventListener("keydown", onKey, true);
}

/** The nearest ancestor that scrolls, which is what a drag near its edge moves. */
function scrollerOf(node: HTMLElement): HTMLElement | null {
  for (
    let parent = node.parentElement;
    parent;
    parent = parent.parentElement
  ) {
    const { overflowY } = getComputedStyle(parent);
    if (overflowY === "auto" || overflowY === "scroll") return parent;
  }
  return document.scrollingElement as HTMLElement | null;
}

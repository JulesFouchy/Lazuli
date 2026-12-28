// A finger swiped sideways across the page.
//
// Built on touch events rather than pointer events: the browser cancels the
// pointer as soon as it takes a movement for scrolling, and goes on reporting
// the touch.

/** How far a finger goes before it is clear which way it is going. */
const SLOP = 10;

/** How far sideways it has to end up to be a swipe. */
const DISTANCE = 60;

/**
 * Where a sideways finger already means something: the viewer walks the
 * timeline with it, a message goes away with it, and in a text field it is
 * after the caret.
 */
const CLAIMED = ".modal--viewer, .toast, input, textarea, [contenteditable]";

/** How long a swiped element takes to leave, or to go back. */
const SETTLE_MS = 160;

/**
 * Let a finger push `node` off either side of the screen.
 *
 * It follows the finger, and goes back where it was unless it is let go of
 * further than `DISTANCE` away. Pointer events do here, unlike below, because
 * `touch-action: pan-y` on the element leaves sideways movement to the page.
 */
export function swipeAway(
  node: HTMLElement,
  on: { hold: () => void; release: () => void; gone: () => void },
): void {
  let held: { pointer: number; x: number } | null = null;
  let moved = 0;
  let leaving = false;

  const place = (x: number, moving: boolean): void => {
    node.style.transition = moving
      ? "none"
      : `transform ${SETTLE_MS}ms ease-out, opacity ${SETTLE_MS}ms ease-out`;
    node.style.transform = x === 0 ? "" : `translateX(${x}px)`;
    node.style.opacity = x === 0 ? "" : String(Math.max(0, 1 - Math.abs(x) / node.offsetWidth));
  };

  node.addEventListener("pointerdown", (event) => {
    if (event.pointerType !== "touch" || held || leaving) return;
    held = { pointer: event.pointerId, x: event.clientX };
    moved = 0;
    on.hold();
  });

  node.addEventListener("pointermove", (event) => {
    if (event.pointerId !== held?.pointer) return;
    const dx = event.clientX - held.x;
    // Still until it is clearly a swipe, so a tap on Undo does not wobble.
    if (moved === 0 && Math.abs(dx) < SLOP) return;
    moved = dx;
    place(dx, true);
  });

  const letGo = (event: PointerEvent): void => {
    if (event.pointerId !== held?.pointer) return;
    held = null;
    if (event.type === "pointerup" && Math.abs(moved) >= DISTANCE) {
      leaving = true;
      place(Math.sign(moved) * window.innerWidth, false);
      setTimeout(on.gone, SETTLE_MS);
      return;
    }
    place(0, false);
    on.release();
  };
  node.addEventListener("pointerup", letGo);
  node.addEventListener("pointercancel", letGo);
}

export function onSwipe(handlers: { left: () => void; right: () => void }): void {
  /** Where the finger came down, or null when this touch cannot be a swipe. */
  let start: { x: number; y: number } | null = null;
  let sideways = false;

  const abandon = (): void => {
    start = null;
  };

  window.addEventListener(
    "touchstart",
    (event) => {
      sideways = false;
      const touch = event.touches[0];
      const claimed = (event.target as Element).closest(CLAIMED);
      start =
        event.touches.length > 1 || claimed
          ? null
          : { x: touch.clientX, y: touch.clientY };
    },
    { passive: true },
  );

  // The first few pixels settle it, so a scroll that wanders is still a scroll.
  window.addEventListener(
    "touchmove",
    (event) => {
      if (!start || sideways) return;
      const dx = Math.abs(event.touches[0].clientX - start.x);
      const dy = Math.abs(event.touches[0].clientY - start.y);
      if (Math.max(dx, dy) < SLOP) return;
      if (dx > dy) sideways = true;
      else abandon();
    },
    { passive: true },
  );

  window.addEventListener("touchend", (event) => {
    if (!start || !sideways) return;
    const dx = event.changedTouches[0].clientX - start.x;
    const dy = event.changedTouches[0].clientY - start.y;
    abandon();
    if (Math.abs(dx) < DISTANCE || Math.abs(dx) < Math.abs(dy)) return;
    if (dx > 0) handlers.right();
    else handlers.left();
  });

  // The system took the touch: Android's own back gesture, from the edge.
  window.addEventListener("touchcancel", abandon);
  // A long press opens a menu or picks a row up, and what follows is a drag.
  window.addEventListener("contextmenu", abandon, true);
}

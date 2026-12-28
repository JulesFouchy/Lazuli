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
 * timeline with it, and in a text field it is after the caret.
 */
const CLAIMED = ".modal--viewer, input, textarea, [contenteditable]";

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

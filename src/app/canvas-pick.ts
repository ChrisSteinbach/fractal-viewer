/**
 * Waits for a place on the picture: one click or tap. The camera keeps its
 * drags, pinches and wheel meanwhile, so the view can be turned first.
 */

/** A press that moves farther than this, in CSS pixels, is a drag. A finger is
 * less steady than a mouse. */
const STEADY = { mouse: 5, touch: 14 };

export interface CanvasPick {
  /** Clicked at this place, from 0 to 1 across from the left and up from the
   * bottom. */
  onPick: (across: number, up: number) => void;
  /** Esc. */
  onCancel: () => void;
}

/** Start waiting. The function it returns stops it. */
export function waitForPick(
  canvas: HTMLElement,
  { onPick, onCancel }: CanvasPick,
): () => void {
  let press: PointerEvent | null = null;
  const down = new Set<number>();
  const stop = new AbortController();
  const { signal } = stop;
  const { ownerDocument: doc } = canvas;

  canvas.addEventListener(
    "pointerdown",
    (event) => {
      down.add(event.pointerId);
      // A second finger makes it a pinch, and another button turns the view.
      press = down.size === 1 && event.button === 0 ? event : null;
    },
    { signal },
  );
  doc.addEventListener(
    "pointerup",
    (event) => {
      down.delete(event.pointerId);
      const from = press;
      press = null;
      if (from === null || from.pointerId !== event.pointerId) return;
      const moved = Math.hypot(
        event.clientX - from.clientX,
        event.clientY - from.clientY,
      );
      if (moved > STEADY[event.pointerType === "mouse" ? "mouse" : "touch"])
        return;
      const { left, bottom, width, height } = canvas.getBoundingClientRect();
      onPick((event.clientX - left) / width, (bottom - event.clientY) / height);
    },
    { signal },
  );
  doc.addEventListener(
    "pointercancel",
    (event) => {
      down.delete(event.pointerId);
      press = null;
    },
    { signal },
  );
  doc.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Escape") onCancel();
    },
    { signal, capture: true },
  );
  canvas.classList.add("picking");
  return () => {
    stop.abort();
    canvas.classList.remove("picking");
  };
}

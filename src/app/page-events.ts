/**
 * What the browser tells the page, apart from the pointer on the canvas
 * (interactions.ts): undo keys, dropped files, resizes, address changes and
 * the page being put away. Each is installed where main() reaches it.
 */

/** A glide gives way to the next gesture on the canvas. Capture phase, so this
 * runs before interactions.ts's own listeners on the same canvas. */
export function cancelOnCanvasInput(
  canvas: EventTarget,
  cancel: () => void,
): void {
  const options: AddEventListenerOptions = { capture: true, passive: true };
  canvas.addEventListener("pointerdown", cancel, options);
  canvas.addEventListener("wheel", cancel, options);
  canvas.addEventListener("touchstart", cancel, options);
}

/** Flush a pending debounced save when the page is hidden or left, so an edit
 * made just before the tab is closed or backgrounded is not lost. */
export function flushOnPageHide(
  flush: () => void,
  page: Document = document,
  view: EventTarget = window,
): void {
  page.addEventListener("visibilitychange", () => {
    if (page.visibilityState === "hidden") flush();
  });
  view.addEventListener("pagehide", () => flush());
}

export function followAddressChanges(
  follow: (hash: string) => void,
  view: Window = window,
): void {
  view.addEventListener("popstate", () => follow(view.location.hash));
}

/**
 * Drag-and-drop import: dropping a file anywhere on the page feeds the same
 * sink as "⬆ Import file". preventDefault runs for EVERY file drag, not just
 * ones that turn out to be scene files — the browser's default drop action is
 * navigating to the file, which would discard the whole session over a stray
 * drop. Non-file drags (text selections onto inputs) are left alone.
 */
export function acceptDroppedFiles(
  importFile: (file: File) => Promise<unknown>,
  view: EventTarget = window,
): void {
  view.addEventListener("dragover", (event) => {
    const e = event as DragEvent;
    if (e.dataTransfer?.types.includes("Files")) e.preventDefault();
  });
  view.addEventListener("drop", (event) => {
    const e = event as DragEvent;
    if (!e.dataTransfer?.types.includes("Files")) return;
    e.preventDefault();
    const file = e.dataTransfer.files[0];
    if (file) void importFile(file);
  });
}

/**
 * Undo/redo keyboard shortcuts. Guarded so a text-editing target keeps its
 * native undo. The app's number inputs — the panel sliders' numeric companions
 * (range-number-control.ts) — rely on that fall-through: a "number" input is
 * not one of the excluded types below, so a focused companion keeps the
 * browser's native undo/redo for its edits. Sliders/selects/checkboxes have no
 * native undo, so a focused slider still lets Ctrl+Z time-travel the scene.
 * Cmd+Y is deliberately NOT bound: it is the browser's history shortcut on
 * macOS.
 */
export function bindUndoKeys(
  history: { undo: () => void; redo: () => void },
  view: EventTarget = window,
): void {
  view.addEventListener("keydown", (event) => {
    const e = event as KeyboardEvent;
    const t = e.target;
    if (t instanceof HTMLElement) {
      if (t.isContentEditable || t instanceof HTMLTextAreaElement) return;
      if (
        t instanceof HTMLInputElement &&
        !["range", "checkbox", "radio", "button"].includes(t.type)
      )
        return;
    }
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const key = e.key.toLowerCase();
    if (key === "z") {
      e.preventDefault();
      if (e.shiftKey) history.redo();
      else history.undo();
    } else if (key === "y" && e.ctrlKey && !e.metaKey && !e.shiftKey) {
      e.preventDefault();
      history.redo();
    }
  });
}

export function followWindowResize(
  resize: (width: number, height: number) => void,
  view: Window = window,
): void {
  view.addEventListener("resize", () =>
    resize(view.innerWidth, view.innerHeight),
  );
}

export interface ReducedMotionDeps {
  reduced: () => boolean;
  setAvailable: (available: boolean) => void;
  /** End a running show. */
  stop: () => void;
  query: Pick<MediaQueryList, "addEventListener"> | undefined;
}

/**
 * Drift and timeline playback are unavailable under reduced motion — no motion
 * means no show: both toggles disable themselves with an explanation rather
 * than silently doing nothing (timeline AUTHORING stays available — adding
 * keyframes isn't motion). Tracked live, so flipping the OS preference
 * mid-session both disables the toggles and ends a running show immediately
 * (DriftPolicy.advance's leg-boundary check is the belt-and-braces for engines
 * that never fire the change event).
 */
export function followReducedMotion(deps: ReducedMotionDeps): void {
  function sync(): void {
    const available = !deps.reduced();
    deps.setAvailable(available);
    // Silent: the reduced-motion availability sync itself.
    if (!available) deps.stop();
  }
  sync();
  deps.query?.addEventListener("change", sync);
}

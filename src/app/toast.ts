/**
 * The bottom-center toast: how long it stays, what holds it open and its one
 * optional action.
 */
/** How long a plain `flashToast` confirmation stays on screen. */
const TOAST_DURATION_MS = 1800;
/** The auto-hide countdown for a `flashToast` carrying an
 * {@link ToastAction} — paused while hovered or focused, restarted in
 * full on leave — longer than a plain confirmation's
 * {@link TOAST_DURATION_MS} so there's time to notice the action and
 * react, not just read the message. Also `flashReason`'s: a reason
 * takes that long to read. */
const TOAST_LONG_DURATION_MS = 6000;
/** An optional call-to-action rendered inside a `flashToast` — e.g.
 * "Undo" after a destructive delete. Clicking it runs `onAction` and hides the
 * toast immediately, without waiting for the auto-hide timer. */
export interface ToastAction {
  label: string;
  onAction: () => void;
}

export class Toast {
  /** Pending {@link flashToast} auto-hide, cleared/rearmed on each toast. */
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  // The auto-hide pause (WCAG 2.2.1): while the pointer is over the toast
  // or focus is inside it (Tab reaches an action toast's Undo), the
  // countdown holds — the actionable toast is the ONLY recovery path
  // after a collection/keyframe delete, and 6s is not enough to hear the
  // announcement, navigate there and press it. Leaving re-arms a full
  // countdown. Both flags reset on every fresh toast and on hide, so a
  // boundary event a browser drops (an element hidden under a parked
  // pointer fires no mouseleave) can never wedge a later toast open.
  private toastHovered = false;
  private toastFocused = false;

  constructor(
    private readonly doc: Document,
    private readonly toast: HTMLElement,
  ) {
    // Pause-on-hover/focus: the element is permanent, so the four
    // listeners bind once here rather than per flashToast. mouseenter only
    // ever fires on an actionable toast — the plain one keeps
    // `pointer-events: none` (see .toast/.toast-actionable in style.css) —
    // while focusin covers the keyboard route to the action button.
    this.toast.addEventListener("mouseenter", () => this.holdToast("hover"));
    this.toast.addEventListener("mouseleave", () => this.releaseToast("hover"));
    this.toast.addEventListener("focusin", () => this.holdToast("focus"));
    this.toast.addEventListener("focusout", () => this.releaseToast("focus"));
  }

  /**
   * Flash a brief bottom-center confirmation ("Saved to collection", "Link
   * copied"), auto-hiding after {@link TOAST_DURATION_MS} — or, given an
   * `action` (e.g. "Undo" after a destructive delete), after the longer
   * {@link TOAST_LONG_DURATION_MS} instead — unless the pointer or focus
   * is holding it open: hover/focusin pause the countdown and leaving
   * restarts it in full. Re-arming (any fresh call, action or not) cancels
   * the previous hide and rebuilds the toast's content from scratch, so
   * rapid actions don't leave it stuck or flickering and a stale action
   * button from a PRIOR toast can never linger into a plain one. Clicking
   * the action runs `onAction` and hides the toast immediately, ahead of
   * its own timer.
   */
  flashToast(message: string, action?: ToastAction): void {
    this.showToast(
      message,
      action ? TOAST_LONG_DURATION_MS : TOAST_DURATION_MS,
      action,
    );
  }

  /** {@link flashToast} for a message that has to be read, not just noticed:
   * why something did not happen, and what to do instead. */
  flashReason(reason: string): void {
    this.showToast(reason, TOAST_LONG_DURATION_MS);
  }

  private showToast(
    message: string,
    durationMs: number,
    action?: ToastAction,
  ): void {
    this.toast.replaceChildren(this.doc.createTextNode(message));
    if (action) this.toast.appendChild(this.buildToastActionButton(action));
    // An actionable toast opts its whole pill back into pointer events
    // (style.css's .toast-actionable) so mousing toward Undo pauses the
    // countdown; a plain toast stays click-through.
    this.toast.classList.toggle("toast-actionable", action !== undefined);
    this.toast.classList.remove("hidden");
    // A fresh toast starts a fresh countdown — but hover is RE-PROBED from
    // the live hit-test state, never assumed gone: an actionable toast
    // replacing a hovered actionable toast fires no new mouseenter (the
    // pointer never crossed the pill's boundary), and a blind reset dropped
    // the hold and auto-hid the new Undo under the user's own pointer.
    // Focus IS reset: replaceChildren above destroyed any focused action
    // button without a focusout, and a stale focus flag would wedge
    // releaseToast into never re-arming — which is the staleness the old
    // blind reset existed to prevent. A toast born held arms no timer;
    // releaseToast starts the full countdown when the pointer leaves.
    this.toastHovered = this.toast.matches(":hover");
    this.toastFocused = false;
    if (this.toastTimer !== null) clearTimeout(this.toastTimer);
    this.toastTimer = this.toastHovered
      ? null
      : setTimeout(() => this.hideToast(), durationMs);
  }

  /** Hold the toast open: the pointer entered it, or focus landed inside it
   * — reading or reaching for the action must not race the auto-hide.
   * Cancels the pending hide; {@link releaseToast} re-arms it. */
  private holdToast(via: "hover" | "focus"): void {
    if (via === "hover") this.toastHovered = true;
    else this.toastFocused = true;
    if (this.toastTimer !== null) {
      clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
  }

  /** The pointer left the toast, or focus did: once NEITHER holds it and it
   * is still on screen, restart the full countdown ({@link holdToast}'s
   * other half). The timer-already-armed guard keeps a stray boundary event
   * from stacking a second timer. */
  private releaseToast(via: "hover" | "focus"): void {
    if (via === "hover") this.toastHovered = false;
    else this.toastFocused = false;
    if (this.toastHovered || this.toastFocused) return;
    if (this.toast.classList.contains("hidden")) return;
    if (this.toastTimer !== null) return;
    this.toastTimer = setTimeout(
      () => this.hideToast(),
      this.toastIsActionable() ? TOAST_LONG_DURATION_MS : TOAST_DURATION_MS,
    );
  }

  /** Whether the on-screen toast currently carries an action button — read
   * straight off the rendered DOM rather than a duplicate field: the button's
   * presence IS what makes a toast actionable, so it cannot drift from itself
   * the way a separately-set flag could. The `.toast-actionable` CLASS is not
   * it — that class exists for style.css's pointer-events opt-in and is its
   * own derivation of the same fact, one {@link releaseToast} must not
   * round-trip through. */
  private toastIsActionable(): boolean {
    return this.toast.querySelector(".toast-action") !== null;
  }

  /** The `<button>` inside an action toast (see {@link flashToast}) — a
   * plain `.toast-action` element styled in style.css, built fresh per
   * flashToast call so it never outlives the toast that created it. */
  private buildToastActionButton(action: ToastAction): HTMLButtonElement {
    const button = this.doc.createElement("button");
    button.type = "button";
    button.className = "toast-action";
    button.textContent = action.label;
    button.addEventListener("click", () => {
      this.hideToast();
      action.onAction();
    });
    return button;
  }

  /** Hide the toast now and cancel any pending auto-hide — shared by the
   * timer's own trailing edge and the action button's immediate dismiss.
   * Clears the pause flags too: a hidden toast can fire no leave events, so
   * flags left set would hold the NEXT toast open forever. */
  private hideToast(): void {
    if (this.toastTimer !== null) clearTimeout(this.toastTimer);
    this.toast.classList.add("hidden");
    this.toastTimer = null;
    this.toastHovered = false;
    this.toastFocused = false;
  }
}

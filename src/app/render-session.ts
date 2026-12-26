/**
 * The enter / exit / terminate + first-frame-gate choreography shared by
 * the two worker controllers — the flame render and the solid voxel
 * render. Both are session-only overlays OF the explorer:
 * a Render click freezes (flame) or accumulates a world-space volume over
 * (solid) the current system in a fresh worker, and the app returns to the
 * live explorer on Back, on a render error, or on an undo/redo that
 * time-travels the document.
 *
 * The two controllers were near-twins — the solid one's comment literally said
 * it "mirrors the flame session above exactly". Both share: the enter/exit
 * ordering; a defensive "double-entry" terminate guarding against a leaked
 * worker; the first-frame gate (main.ts's animate() keeps showing the
 * frozen/live explorer until the session's first image/grid lands, avoiding a
 * flash of the render canvas's blank-or-stale contents during the worker
 * startup gap); and the error->exit fallback. They differ only in their
 * GENUINE specifics — the flame render freezes the camera and owns a
 * SharedArrayBuffer transport; the solid render keeps the camera
 * live and drops the transform selection (its lens has no guide box, so pointer
 * gestures should orbit instead of dragging a box that is no longer shown).
 * This class owns the shared skeleton; every genuine difference is injected via
 * {@link RenderSessionDeps}.
 *
 * No DOM, no Three.js, no worker globals: the handle is any
 * `{ post, terminate }` (a real Worker wrapped in one), and every side effect
 * is injected — so the choreography is unit-tested with fakes the same way
 * `EditSession` and `FourDView` are, no browser required.
 */

/**
 * A running render session, reduced to the two operations this controller
 * needs after the mode-specific `start` hands one back: forward a command to
 * it, and tear it down. flame-session.ts wraps the flame Worker in one;
 * solid-session.ts wraps the voxel Worker's `postMessage`/`terminate` in one.
 * `C` is the mode's worker command type (`FlameWorkerCommand` /
 * `VoxelWorkerCommand`).
 */
export interface RenderSessionHandle<C> {
  post(command: C): void;
  terminate(): void;
}

/**
 * The genuine per-mode differences, injected so {@link RenderSession} owns only
 * the shared choreography.
 */
export interface RenderSessionDeps<C> {
  /**
   * Spin up the session and post its `start` command, returning the handle to
   * post to / tear down later. Runs AFTER {@link RenderSession.enter} has
   * cleared the previous render's notes + progress and reset the first-frame
   * gate, so it only has to build and kick off. The flame path decides its
   * WebGPU host + SharedArrayBuffer transport here; the solid path creates the
   * voxel worker and wires its message/error handlers. It posts its own `start`
   * via the freshly-created handle, NOT via {@link RenderSession.post} —
   * `enter` only stores the returned handle afterwards, so `post` can't reach
   * the new session yet.
   */
  start: () => RenderSessionHandle<C>;
  /** Report a synchronous startup error before deactivation. Without a
   * reporter the caller receives the original exception after cleanup. */
  onStartError?: (error: unknown) => void;
  /**
   * Clear this mode's UI render notes (flame: supersample + backend; solid:
   * resolution) so a previous render's note can't linger and mislabel this one.
   * Runs on BOTH enter (before the fresh session reports its own) and exit
   * (back to the explorer).
   */
  clearNotes: () => void;
  /**
   * Reset the progress label to 0 / budget so a previous render's "100%"
   * doesn't stick until the first progress event lands. Enter only — the
   * explorer hides the label, so exit needn't touch it.
   */
  resetProgress: () => void;
  /**
   * Switch the app's render mode to this session's own (`setRenderMode`),
   * run any enter-only extras, and refresh the UI. Solid additionally drops
   * the transform selection and refreshes guides before refreshing the UI.
   */
  activate: () => void;
  /**
   * Return the app's render mode to `"points"` (guarded: only when this
   * session's own mode is still the active one), run any exit-only extras,
   * and refresh the UI. Flame additionally drops its half of the
   * SharedArrayBuffer transport (with the worker's half gone too, the SABs
   * become collectable).
   */
  deactivate: () => void;
  /**
   * Optional: fired the first time {@link RenderSession.markFirstFrame} lands
   * for the CURRENT render generation — the TRANSITION, not every call,
   * since a mode's first-frame signal is usually its ordinary progress event
   * (the flame marks one per chunk). A re-{@link RenderSession.enter} or an
   * in-session {@link RenderSession.invalidateFirstFrame} resets the gate, so
   * a fresh generation fires again.
   *
   * The moment the app's answer to "has this render produced its picture?"
   * flips, which is the moment anything that fell back to the explorer while
   * it was `false` becomes correctable: thumbnail-patch.ts patches the late
   * thumbnails from here. Runs after the gate has flipped, so a handler
   * reading {@link RenderSession.hasFirstFrame} sees `true`.
   */
  onFirstFrame?: () => void;
}

/**
 * The enter/exit/terminate + first-frame-gate state machine shared by the
 * render controllers. Each controller constructs one per mode with the
 * mode's {@link RenderSessionDeps}, calls {@link enter}/{@link exit} from the
 * Render/Back buttons (and `exit` from the worker error handlers and
 * undo/redo), calls {@link markFirstFrame} from the session's first-frame
 * event, and reads {@link hasFirstFrame} + {@link post}s live tone-map/param
 * commands from the animate loop and control handlers.
 */
export class RenderSession<C> {
  private handle: RenderSessionHandle<C> | null = null;
  private firstFrame = false;

  constructor(private readonly deps: RenderSessionDeps<C>) {}

  /**
   * True once the CURRENT render generation's first frame — a flame image / a
   * solid grid — has arrived. main.ts's animate() reads this to keep drawing
   * the frozen (flame) or live (solid) explorer during a worker startup/rebuild
   * gap instead of flashing the render canvas's blank-or-stale contents. Reset
   * to false by every {@link enter}/{@link exit} and by an explicit
   * {@link invalidateFirstFrame}, so neither a prior session nor a prior
   * in-session generation can answer for the current one.
   */
  get hasFirstFrame(): boolean {
    return this.firstFrame;
  }

  /** Record that the current generation's first frame has arrived — called
   * from the mode's worker-event handler on the first
   * "progress"/"sharedFrame" (flame) or "grid" (solid) event. Callers fire it
   * per EVENT rather than per generation (the flame's every-chunk progress),
   * so the gate absorbs the repeats and
   * {@link RenderSessionDeps.onFirstFrame} sees only the transition. */
  markFirstFrame(): void {
    if (!this.handle || this.firstFrame) return;
    this.firstFrame = true;
    this.deps.onFirstFrame?.();
  }

  /**
   * Record that the active worker discarded the generation which produced
   * the currently installed frame. The worker may deliberately leave that
   * old picture on the canvas while the replacement builds, but it is no
   * longer a valid answer to "has the current generation produced a frame?"
   * — in particular, an export must wait for the replacement rather than
   * capture the stale input. The next {@link markFirstFrame} opens the gate
   * again and fires {@link RenderSessionDeps.onFirstFrame} for that new
   * generation.
   *
   * Idempotent by construction. Calling it during initial startup (the voxel
   * worker emits `restarted` for its first allocation too) leaves the already
   * closed gate closed.
   */
  invalidateFirstFrame(): void {
    this.firstFrame = false;
  }

  /** Forward a command to the running session, or a no-op when none is running.
   * Used for live tone-map / render-param changes after {@link enter}; the
   * `start` command itself is posted inside {@link RenderSessionDeps.start}. */
  post(command: C): void {
    this.handle?.post(command);
  }

  /**
   * Start a fresh render. Defensively terminates any session still running (a
   * theoretical double-entry would otherwise leak a worker/host), clears the
   * previous render's UI notes + progress, resets the first-frame gate, then
   * starts the new session and flips the app into this mode.
   */
  enter(): void {
    this.release();
    this.deps.clearNotes();
    this.deps.resetProgress();
    try {
      this.handle = this.deps.start();
    } catch (error) {
      try {
        if (!this.deps.onStartError) throw error;
        this.deps.onStartError(error);
      } finally {
        this.deps.deactivate();
      }
      return;
    }
    this.deps.activate();
  }

  /**
   * Discard the in-progress render and return to the explorer. Terminates the
   * session outright rather than winding it down — an in-flight accumulate
   * chunk can't be interrupted mid-call anyway (a worker is single-threaded
   * JS too), and the next {@link enter} spins up a fresh session regardless. Idempotent: calling
   * `exit` with nothing running just clears notes and re-flips the
   * already-off flag, which is how main.ts's undo/redo can call it
   * unconditionally.
   */
  exit(): void {
    this.release();
    this.deps.clearNotes();
    this.deps.deactivate();
  }

  private release(): void {
    const handle = this.handle;
    this.handle = null;
    this.firstFrame = false;
    handle?.terminate();
  }
}

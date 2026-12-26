/**
 * A clip of a render's own motion ("Record motion" in Flame, Solid and
 * Surface): the camera circles a flat scene, and a 4D one turns through the
 * fourth dimension.
 *
 * Every frame is the finished picture of its own view (offline-export.ts), so
 * it costs what a picture costs there. That is why there is none of Points,
 * whose pictures are finished at once: the realtime recorder films those as
 * they are. Surface traces a new picture, and Flame starts its one over. A 4D
 * Solid pays the most in the app, one FULL VOXEL REBUILD per frame (bounds
 * re-pilot, grid reallocation, the whole iteration budget, pack + hierarchy),
 * because the pose is baked into the density volume and no cheaper reuse
 * exists: a 4D rotation's 3D projection is a deformation, not a rigid motion of
 * the volume before. A flat Solid is the opposite extreme: its volume is
 * world-space and only the camera moves, so a frame is one paint.
 *
 * The view is the clip's own while it is made. Whatever else wants it, a hand on
 * the scene, another renderer or Save PNG, ends the clip, which then saves what
 * it has.
 */
import type { FourDView } from "./four-d-view";
import type { ClipMaker, ClipSource } from "./offline-export";
import { MAX_RECORDING_SECONDS } from "./recorder";
import type { RenderProgress } from "./render-progress";
import type { RenderMode } from "./state";
import type { Ui } from "./ui";

/** Default frame rate of BOTH frame-exact exports — this motion clip and
 * the timeline's Export clip (`offline-export.ts`'s loop drives both) — so
 * "30 fps" has one meaning on every machine. Each export's own session
 * rate slider starts here. 30 halves the per-clip generation work of 60
 * while staying a standard smooth video rate, and unlike the realtime
 * capture the rate is exact: every frame is authored, none are dropped. */
export const MOTION_EXPORT_FPS = 30;

/** The rate sliders' domain (both exports' — the Capture section's and the
 * Timeline section's), which a `?motionfps` override obeys as well. */
export const MOTION_CLIP_MIN_FPS = 1;
export const MOTION_CLIP_MAX_FPS = 60;

/** What a rate slider's value stands for, whatever the page says it is. */
export function clipRate(raw: number): number {
  const fps = Math.round(raw);
  return Math.min(MOTION_CLIP_MAX_FPS, Math.max(MOTION_CLIP_MIN_FPS, fps));
}

/**
 * `?motionfps=N`: a rate that wins over the slider's, for a browser check that
 * wants a clip of two or three frames instead of sixty full pictures, and must
 * not depend on a slider that it does not see. Null if there is none, or it is
 * no rate that the slider could have.
 */
export function fixedClipRate(raw: string | null): number | null {
  const fps = Number.parseInt(raw ?? "", 10);
  return fps >= MOTION_CLIP_MIN_FPS && fps <= MOTION_CLIP_MAX_FPS ? fps : null;
}

/** Authored clip length bounds, in seconds. The default is long enough for
 * the tumble's ~48 s xy revolution to read as motion, short enough that a
 * frame-expensive session (a full flame re-accumulation or surface re-trace
 * per frame) doesn't silently commit to hours; the hard
 * `MAX_RECORDING_SECONDS` cap still applies on top via the frame budget. */
export const MOTION_CLIP_MIN_SECONDS = 2;
export const MOTION_CLIP_MAX_SECONDS = 60;
export const MOTION_CLIP_DEFAULT_SECONDS = 8;

/** The automatic motion a supported session can record. */
export type MotionKind = "tumble" | "orbit";

export type MotionClipPlan =
  { ok: true; kind: MotionKind } | { ok: false; reason: string };

/**
 * Which motion the session in `mode` can record, and which refusal to
 * disclose when none. `nonFlat` is the active session's dimension (the
 * flame session's own `activeFlameNonFlat`, the solid session's
 * `activeSolidNonFlat`, the surface session's 4D-ness).
 *
 * - Points refuses: the realtime recorder already records it honestly — a
 *   points frame converges instantly, so a live capture IS a converged
 *   clip; the frame-exact machinery would buy nothing.
 * - Flame, Solid and Surface support both kinds: a 4D session records the
 *   tumble (rotor commits — flame re-accumulates at the new rotor, the
 *   solid worker rebuilds its whole volume, the surface compute spec
 *   re-reads `view4` per frame), a flat one records the auto-orbit
 *   turntable (flame through the `setProjection` camera restart, surface
 *   and solid through the camera being live at paint time — the solid
 *   volume is world-space, so its frame needs no commit at all).
 */
export function resolveMotionClip(
  mode: "points" | "flame" | "solid" | "surface" | "glass",
  nonFlat: boolean,
): MotionClipPlan {
  if (mode === "points" || mode === "glass") {
    return {
      ok: false,
      reason:
        "Motion clips record a Flame, Solid or Surface render — enter one of those modes first",
    };
  }
  return { ok: true, kind: nonFlat ? "tumble" : "orbit" };
}

/** Frames an authored clip is: duration × fps, capped to the recorder-parity
 * frame budget. A non-finite/underflow-safe plan — the slider's domain
 * already keeps duration inside bounds, this is the driver's arithmetic. */
export function motionClipFrameCount(
  durationS: number,
  fps: number,
  maxFrames: number,
): number {
  const frames = Math.ceil(Math.max(0, durationS) * fps);
  return Math.max(0, Math.min(frames, maxFrames));
}

export interface MotionClipDeps {
  readonly clips: Pick<ClipMaker, "make">;
  readonly renderProgress: Pick<RenderProgress, "changed" | "redrawn">;
  readonly ui: Pick<Ui, "flashToast" | "setRecordMotionState">;
  /** Whether this browser can encode a clip at all. */
  readonly canEncode: () => boolean;
  /** The rate that the page's address asks for: it wins over the slider's. */
  readonly fixedRate: number | null;
  readonly mode: () => RenderMode;
  /** Whether the render on screen is 4D. */
  readonly fourD: () => boolean;
  /** The Capture size. */
  readonly scale: () => number;
  /** Whether a timeline plays, or is being made into a clip. */
  readonly timelineBusy: () => boolean;
  /** The view is the clip's from here on: shows end, and a link's lets go. */
  readonly takeView: () => void;
  /** Nothing but the clip draws Surface while it is `held`. */
  readonly holdSurface: (held: boolean) => void;
  /** Whether a hand is on the scene. */
  readonly grabbed: () => boolean;
  /** Take the camera, or the scene in 4D, so many seconds further. */
  readonly circle: (seconds: number) => void;
  readonly tumble: FourDView["step"];
  readonly applyCamera: () => void;
  /** The view that Flame's and Solid's workers draw: how to tell it from
   * another, and how to send it. */
  readonly view: (kind: MotionKind) => unknown;
  readonly sendView: (kind: MotionKind) => void;
  /** Surface cuts where the 4D view says. */
  readonly placeSlice: () => void;
  /** The background is drawn for this view. */
  readonly settle: () => Promise<void>;
  /** Whether Surface has drawn anything yet. Until then it shows points. */
  readonly surfaceDrawn: () => boolean;
  readonly drawSurface: () => Promise<void>;
  /** Put the renderer's picture on the canvas. */
  readonly paint: (now: number) => void;
}

export class MotionClip {
  /** How long one is to be. */
  seconds = MOTION_CLIP_DEFAULT_SECONDS;
  private fps = MOTION_EXPORT_FPS;
  /** The one on its way, from the button to the file. */
  private pending: Promise<void> | null = null;
  /** Something has ended it before it began. */
  private refused = false;
  private run: {
    going: boolean;
    /** The view that the worker was sent last. */
    view: string | null;
    /** Whether it draws a new picture for this frame. */
    redraws: boolean;
  } | null = null;

  constructor(private readonly app: MotionClipDeps) {}

  /** Whether one is being made, or is about to be. */
  get busy(): boolean {
    return this.pending !== null;
  }

  /** The slider's frames a second. */
  get rate(): number {
    return this.fps;
  }

  set rate(fps: number) {
    this.fps = clipRate(fps);
  }

  /** How many frames a clip would have. */
  get frames(): number {
    const fps = this.app.fixedRate ?? this.fps;
    return motionClipFrameCount(this.seconds, fps, MAX_RECORDING_SECONDS * fps);
  }

  /** The button: make one, or end the one that is being made. */
  async toggle(): Promise<void> {
    const { canEncode, fourD, mode, timelineBusy, ui } = this.app;
    if (this.run !== null) {
      this.stop();
      return;
    }
    // Pressed twice: it is about to begin.
    if (this.pending !== null) return;
    if (timelineBusy()) {
      ui.flashToast("Another export or playback is running");
      return;
    }
    const plan = resolveMotionClip(mode(), fourD());
    if (!plan.ok) {
      ui.flashToast(plan.reason);
      return;
    }
    if (!canEncode()) {
      ui.flashToast("Frame-exact export unavailable in this browser");
      return;
    }
    this.refused = false;
    this.pending = this.make(plan.kind);
    await this.pending;
  }

  /** Something else needs the view: end the clip, if there is one. */
  stop(): void {
    this.refused = true;
    if (this.run === null) return;
    this.run.going = false;
    // It may be waiting for a picture.
    this.app.renderProgress.changed();
  }

  /** The same for something that needs the canvas as well. Resolves once the
   * file is written, and the canvas has its own size and the page's view. */
  async giveWay(): Promise<void> {
    this.stop();
    await this.pending;
  }

  private async make(kind: MotionKind): Promise<void> {
    const { clips, ui } = this.app;
    try {
      // The realtime recorder cannot stand in: it would film pictures that are
      // not finished, and this clip is there to show nothing else.
      if (!(await clips.make(this.source(kind))))
        ui.flashToast("No frame-exact encoder for this canvas size");
    } finally {
      this.pending = null;
    }
  }

  private source(kind: MotionKind): ClipSource {
    const { app } = this;
    const mode = app.mode();
    const fps = app.fixedRate ?? this.fps;
    const totalFrames = this.frames;
    const run = { going: true, view: null, redraws: false };
    const stopped = "Recording stopped";
    return {
      fps,
      seconds: this.seconds,
      scale: app.scale(),
      // It has no other end than its length.
      maxFrames: Math.max(1, totalFrames),
      totalFrames,
      wanted: () => {
        if (this.refused)
          app.ui.flashToast(`${stopped} — no frame was finished`);
        return !this.refused;
      },
      begin: () => {
        app.takeView();
        if (mode === "surface") app.holdSurface(true);
        this.run = run;
      },
      stepFrame: async () => {
        if (app.grabbed()) {
          this.stop();
          return;
        }
        const seconds = 1000 / fps / 1000;
        if (kind === "tumble") app.tumble(seconds);
        else app.circle(seconds);
        app.applyCamera();
        this.send(kind, mode);
        await app.settle();
      },
      running: () => run.going,
      renderParked: () => false,
      renderFrame: (now) => this.draw(mode, now),
      stop: () => this.stop(),
      complete: (frames) => run.going && frames >= totalFrames,
      end: () => {
        this.run = null;
        if (mode === "surface") app.holdSurface(false);
      },
      progress: (text) => app.ui.setRecordMotionState(text),
      saved: "Motion clip saved",
      stopped,
    };
  }

  /** Give the renderer the view of this frame. */
  private send(kind: MotionKind, mode: RenderMode): void {
    const { app, run } = this;
    if (run === null) return;
    run.redraws = false;
    if (mode === "surface") {
      if (kind === "tumble") app.placeSlice();
      return;
    }
    // Only the camera goes around a flat Solid.
    if (mode === "solid" && kind === "orbit") return;
    // The same view again would start nothing over, and nobody could wait for
    // the end of that.
    const view = JSON.stringify(app.view(kind));
    if (view === run.view) return;
    run.view = view;
    run.redraws = true;
    app.sendView(kind);
  }

  private async draw(mode: RenderMode, now: number): Promise<void> {
    const { app, run } = this;
    app.applyCamera();
    if (mode === "surface" && app.surfaceDrawn()) {
      await app.drawSurface();
      return;
    }
    if (run?.redraws && (mode === "flame" || mode === "solid")) {
      // A worker that fails takes its renderer off the screen, and tells nobody.
      const gone = () => !run.going || app.mode() !== mode;
      if (!(await app.renderProgress.redrawn(mode, gone))) {
        this.stop();
        return;
      }
    }
    app.paint(now);
  }
}

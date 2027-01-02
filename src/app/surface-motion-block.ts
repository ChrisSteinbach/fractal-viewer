/**
 * Continuous motion in Surface: a run of keyframes in the timeline whose legs
 * morph inside the running session, 3D and 4D, on either engine.
 *
 * The run's first keyframe arrives as any other. When its session has drawn,
 * the view starts to move (block-motion.ts), goes on through every hold, and
 * eases from one saved view to the next (block-view.ts). A leg swaps step after
 * step into the session: the blended system, built as a session's start builds
 * its own (surface-block-frame.ts), the place of floor, balloon and focus
 * between the two ends (surface-block-leg.ts), and the blended look
 * (surface-look-morph.ts). Live playback swaps a few times a second, with quick
 * pictures in between. An export swaps for every frame and draws each in full.
 *
 * Not every leg can. Which, surface-leg-verdict.ts decides for this and for the
 * panel alike. Some ENTER first: they start the session anew on another
 * program, at the leg's own beginning, and morph from there. What it refuses
 * goes through the backdrop instead (leg-dip.ts). And where an engine refuses a
 * step on the way, the session starts anew on the arrival, which the document
 * holds since the leg began, and the motion starts again there.
 */
import type { SurfaceCalls } from "../surface/surface-scene";
import { canonicalJson } from "../remix/morph-blocks";
import type { MorphSystem } from "../remix/morph";
import type { SetAdmissibleEnds } from "../remix/morph-set-path";
import type { SurfaceDE } from "../bounds/surface-de-state";
import type { Ball } from "../shape/types";
import {
  blockSegments,
  MOTION_BLOCK_LIVE_COMMIT_MS,
  motionDistance,
  type MotionSegment,
} from "./block-motion";
import type { BlockView, SavedBlockView } from "./block-view";
import type { BlockViews } from "./block-views";
import { smoothstep } from "../shape/vec";
import type { FractalScene } from "./scene";
import { morphSystemOf } from "./state-composition";
import type { AppState } from "./state-model";
import {
  buildSurfaceBlockFrame,
  surfaceBlockComputeSystem,
  surfaceBlockEntryBall,
  surfaceBlockMaterialsRefusal,
  surfaceBlockSessionOf,
  type SurfaceBlockFrame,
  type SurfaceBlockSession,
} from "./surface-block-frame";
import {
  surfaceBlockLegEntryEnd,
  surfaceBlockLegSystem,
  surfaceLegPlacementBall,
  surfaceLegPlacementCenter,
} from "./surface-block-leg";
import type { SurfaceComputeFrames } from "../surface/surface-compute-frames";
import type { SurfaceGridRequests } from "./surface-grid-requests";
import {
  errorText,
  surfaceLegEndOf,
  SurfaceLegFrames,
  surfaceLegLaunch,
  type SurfaceLegLaunch,
  type SurfaceLegPathProgram,
} from "./surface-leg-verdict";
import {
  surfaceLookMorph,
  surfaceLookOf,
  type SurfaceLook,
} from "./surface-look-morph";
import type { SurfaceSession } from "./surface-session";
import type { TimelineStep } from "./timeline";
import type { TimelinePlayer } from "./timeline-player";
import type { WebgpuAccess } from "../browser/webgpu-access";

export interface SurfaceMotionBlockDeps {
  readonly doc: () => AppState;
  readonly now: () => number;
  readonly webgpu: Pick<WebgpuAccess, "available">;
  readonly session: Pick<SurfaceSession, "facts" | "canDraw" | "serial">;
  readonly compute: Pick<
    SurfaceComputeFrames,
    "previewInFlight" | "renderer" | "showsTarget"
  >;
  readonly grid: Pick<SurfaceGridRequests, "cancel" | "request">;
  readonly scene: Pick<
    FractalScene,
    "setBalloonPalette" | "setBalloonTint" | "setFogDensity" | "setFogTint"
  > & {
    readonly surface: SurfaceCalls<
      | "retargetBulbSystem"
      | "retargetEscapeSystem"
      | "retargetMengerSystem"
      | "retargetSurfaceComputeSystem"
      | "retargetSurfaceSystem"
      | "retargetSurfaceSystem4"
      | "setSurfaceBalloonRadius"
      | "setSurfaceColorLUT"
      | "setSurfaceExposure"
      | "setSurfaceLegPlacement"
      | "setSurfaceMaterials"
      | "setSurfaceParams"
      | "setSurfaceRealLightShare"
      | "surfaceRetargetMismatch"
      | "surfaceSessionMaterials"
    >;
  };
  readonly player: Pick<TimelinePlayer, "hold" | "resume">;
  /** Every frame is waited for, as in an export, so each gets its own step. */
  readonly everyFrame: () => boolean;
  /** The document becomes `next`, and its backdrop follows within `ms`. */
  readonly adopt: (next: AppState, ms: number) => void;
  readonly refreshUi: () => void;

  readonly views: Pick<BlockViews, "advance" | "create" | "glide">;
  /** Give the tracer the 4D view as it stands. */
  readonly pushSlice: () => void;

  /** Start the session anew on {@link SurfaceMotionBlock.entryDocument}. */
  readonly enter: (keepCamera: boolean) => void;
  /** This block is over. */
  readonly onEnd: () => void;
  /** So is this one, and another starts from keyframe `index` when that has
   * been drawn. */
  readonly onRestart: (index: number) => void;
}

interface Running {
  segments: MotionSegment[];
  startMs: number;
  /** The session that the legs swap into. When another has taken its place, the
   * block is over. */
  serial: number;
  view: BlockView;
  /** What that session's start has fixed. Null for the kinds that cannot swap,
   * whose view moves all the same. */
  session: SurfaceBlockSession | null;
  /** Null while a keyframe is held. */
  leg: Leg | null;
}

interface Leg {
  from: MorphSystem;
  to: MorphSystem;
  /** The way between them on which every step has a set to draw, or null where
   * the plain blend does (surface-block-leg.ts). */
  path: SetAdmissibleEnds | null;
  /** What the leg draws at its start: `from`, or the path's own beginning where
   * the leg entered a session on the path's program. */
  departure: MorphSystem;
  /** When the leg began to wait for the session that it entered. Its clock and
   * the block's motion stand still until that has drawn. */
  waitingSince: number | null;
  fromBall: Ball;
  toBall: Ball;
  look: (t: number) => SurfaceLook;
  /** The keyframe it goes to. */
  arrival: number;
  startMs: number;
  ms: number;
}

/** How a leg arrives. */
export interface SurfaceLegArrival {
  readonly saved: SavedBlockView;
  readonly ms: number;
  /** The keyframe's place in the timeline. */
  readonly index: number;
}

export class SurfaceMotionBlock {
  /** Steps swapped in, and legs that entered a session and morphed from there,
   * since the page was opened: what `?surfacestate` tells a leg by. */
  swaps = 0;
  entries = 0;
  private running: Running | null = null;
  /** A leg's arrival is the next one's departure, so each keyframe is built
   * once. */
  private readonly ends = new SurfaceLegFrames(4);
  private lastSwapMs = -Infinity;
  private lastSwap: { blend: number; system: MorphSystem } | null = null;
  /** The system that the last swap put into the WebGL tracer for 3D maps, the
   * only one with an empty-space grid. Swapping dropped that. */
  private gridless: SurfaceDE | null = null;
  /** The ramps last uploaded. A look keeps the array of a ramp that does not
   * change, so only one that blends goes up again with every step. */
  private ramp: Float32Array | null | undefined;
  private balloonRamp: Float32Array | null | undefined;
  /** What a session draws that starts now, instead of the document's system. */
  private entrySystem: MorphSystem | null = null;

  constructor(private readonly app: SurfaceMotionBlockDeps) {}

  /** The scene as a session that starts now draws it. While a leg waits for its
   * session that is the leg's beginning, for the document is at the arrival
   * already. It stays so until that session has drawn, even if the first try
   * loses its graphics card. */
  entryDocument(): AppState {
    const doc = this.app.doc();
    if (this.entrySystem === null) return doc;
    const { transforms, finalTransform, symmetry, ...rest } = this.entrySystem;
    return {
      ...doc,
      transforms,
      finalTransform: finalTransform ?? undefined,
      symmetry,
      shapeTrap: rest.shapeTrap ?? undefined,
      condensationDepthBand: rest.condensationDepthBand ?? undefined,
    };
  }

  /** Keyframe `first` has been drawn and its hold begins. */
  start(steps: readonly TimelineStep[], first: number, now: number): void {
    this.end();
    const { session, views } = this.app;
    this.running = {
      segments: blockSegments(steps, first),
      startMs: now,
      serial: session.serial,
      view: views.create(session.facts.is4D),
      session: this.sessionNow(),
      leg: null,
    };
  }

  end(): void {
    this.running = null;
    this.lastSwapMs = -Infinity;
    this.lastSwap = null;
    this.gridless = null;
    this.entrySystem = null;
  }

  private sessionNow(): SurfaceBlockSession | null {
    const { blockKind } = this.app.session.facts;
    return blockKind && surfaceBlockSessionOf(blockKind, this.app.doc());
  }

  /**
   * A leg to `next` begins, if it can morph: the document is there at once, the
   * session within `ms`, and the view eases to the saved one. Otherwise nothing
   * happens, and this says why.
   */
  launch(
    next: AppState,
    { saved, ms, index }: SurfaceLegArrival,
  ): string | null {
    const { app, running } = this;
    const from = app.doc();
    if (running === null || from.renderMode !== "surface")
      return "no Surface block is running";
    if (app.session.serial !== running.serial)
      return "the Surface session was re-entered";
    const plan = this.plan(running, from, next);
    if (!plan.admitted) return plan.refusal.reason;

    const { path, enter } = plan;
    const { available } = app.webgpu;
    const fromSystem = morphSystemOf(from);
    const fromBall = surfaceBlockEntryBall(plan.departure.built);
    const toBall = surfaceBlockEntryBall(plan.arrival.built);
    app.adopt(next, ms);
    // The first swap drops the grid and turns away one that comes later, for
    // which an export would only wait.
    app.grid.cancel();
    const now = app.now();
    const leg: Leg = {
      from: fromSystem,
      to: morphSystemOf(app.doc()),
      path,
      departure:
        enter !== null && path !== null
          ? surfaceBlockLegEntryEnd(fromSystem, path)
          : fromSystem,
      waitingSince: enter === null ? null : now,
      fromBall,
      toBall,
      look: surfaceLookMorph(
        surfaceLookOf(from, available),
        surfaceLookOf(app.doc(), available),
        [fromBall.center, toBall.center],
      ),
      arrival: index,
      startMs: now,
      ms,
    };
    running.leg = leg;
    this.ramp = undefined;
    this.balloonRamp = undefined;
    app.views.glide(running.view, saved);
    app.refreshUi();
    if (enter !== null) {
      console.info(
        `Timeline: continuous-motion Surface leg enters ${path === null ? "WebGPU" : "its path's program"}, then morphs in place (${enter}).`,
      );
      this.entrySystem = leg.departure;
      app.player.hold();
      // The view is the block's.
      app.enter(true);
    }
    return null;
  }

  private plan(
    { session }: Running,
    from: AppState,
    next: AppState,
  ): SurfaceLegLaunch {
    const { app } = this;
    return surfaceLegLaunch(from, next, {
      computeAvailable: app.webgpu.available,
      engine: () => (app.compute.renderer === null ? "webgl" : "compute"),
      session,
      endFrame: (on, end) =>
        this.ends.end(on, morphSystemOf(end === "departure" ? from : next)),
      liveMaterials: () => app.scene.surface.surfaceSessionMaterials,
      pathProgram: (on, _departure, path) =>
        this.pathProgram(on, from, next, path),
    });
  }

  /** Why the running program cannot draw the steps of a path between its ends,
   * or null. They all have the same maps, so one frame answers for all. Asking
   * leaves the session as it is. */
  private pathProgram(
    session: SurfaceBlockSession,
    from: AppState,
    next: AppState,
    path: SetAdmissibleEnds,
  ): SurfaceLegPathProgram {
    const { compute, scene } = this.app;
    let frame: SurfaceBlockFrame;
    try {
      frame = buildSurfaceBlockFrame(
        session,
        surfaceBlockLegSystem(
          surfaceLegEndOf(from),
          surfaceLegEndOf(next),
          path,
          0.5,
        ),
      );
    } catch (error) {
      return { estimator: errorText(error) };
    }
    const { built } = frame;
    let mismatch: string | null = null;
    if (compute.renderer !== null) {
      mismatch = compute.renderer.systemMismatch(
        surfaceBlockComputeSystem(session, frame),
        { holdBoxSearch: true },
      );
    } else if (built.kind === "ifs" || built.kind === "ifs4") {
      mismatch = scene.surface.surfaceRetargetMismatch(built);
    }
    return mismatch === null ? null : { program: mismatch };
  }

  /**
   * A Surface session has drawn its first picture. If a leg waited for it, the
   * leg starts now, and the motion goes on from where it stood.
   *
   * The leg's first step is swapped in at once, before that picture is shown:
   * the session drew it in the arrival's look, and in the colors of the path's
   * maps. An export takes it for the leg's first frame.
   *
   * False when the schedule must not go on with it: the picture is from the
   * session before, or that first step was refused.
   */
  sessionDrew(now: number): boolean {
    const { app, running } = this;
    const leg = running?.leg;
    if (!running || !leg || leg.waitingSince === null) return true;
    if (!app.session.canDraw) return false;
    running.startMs += now - leg.waitingSince;
    running.serial = app.session.serial;
    running.session = this.sessionNow();
    leg.waitingSince = null;
    leg.startMs = now;
    this.entrySystem = null;
    app.player.resume(leg.ms);
    if (!this.step(running, leg, 0, now)) return false;
    this.entries++;
    return true;
  }

  /** Whether the next tick swaps in another step of a live leg. A picture begun
   * now would be thrown away, and in real light all that it has kept. */
  get swapDue(): boolean {
    return (
      this.running?.leg?.waitingSince === null &&
      !this.app.everyFrame() &&
      this.app.compute.showsTarget
    );
  }

  /** Whether the last step has yet to be seen. A swap cancels the picture that
   * is being drawn. So where quick pictures take longer than the pause between
   * two swaps, as faded maps can, swapping by the clock alone showed nothing for
   * a whole leg. A quick picture on WebGPU ends the wait early. */
  private unseen(now: number): boolean {
    const { compute } = this.app;
    if (compute.showsTarget) return false;
    return (
      now - this.lastSwapMs < MOTION_BLOCK_LIVE_COMMIT_MS ||
      (compute.renderer !== null && compute.previewInFlight)
    );
  }

  /** One frame of the page. */
  tick(now: number): void {
    const { app, running } = this;
    if (running === null) return;
    const { leg } = running;
    const waits = leg !== null && leg.waitingSince !== null;
    // A leg that waits has a new session coming.
    if (
      app.doc().renderMode !== "surface" ||
      (!waits && app.session.serial !== running.serial)
    ) {
      // The document is at the arrival, so its view belongs to it.
      if (leg !== null) this.moveView(running, now, 1);
      app.onEnd();
      return;
    }
    let t = 0;
    if (leg !== null && !waits)
      t = leg.ms > 0 ? (now - leg.startMs) / leg.ms : 1;
    const eased = smoothstep(t);
    this.moveView(running, now, eased);
    if (leg === null || waits) return;
    const done = t >= 1;
    if (!app.everyFrame() && !done && this.unseen(now)) return;
    if (this.step(running, leg, eased, now) && done) running.leg = null;
  }

  /** Playback is over. A leg on its way lands on its arrival, so that what stays
   * on screen is the document. */
  land(): void {
    this.finishLeg();
    this.restoreGrid();
  }

  private finishLeg(): void {
    const { app, running } = this;
    const leg = running?.leg;
    if (!running || !leg) return;
    this.moveView(running, app.now(), 1);
    running.leg = null;
    const inSurface = app.doc().renderMode === "surface";
    let why: string | null = "its entry had not drawn";
    if (leg.waitingSince === null) {
      if (!inSurface || app.session.serial !== running.serial) return;
      why = this.swap(running, leg, 1);
      if (why === null) return;
      this.showLook(leg.look(1));
    }
    this.entrySystem = null;
    if (!inSurface) return;
    console.info(
      `Timeline: the stopped Surface leg re-enters the render on its arrival (${why}).`,
    );
    app.enter(false);
  }

  /** The swaps dropped the empty-space grid of a session that goes on now
   * without them: ask for the one of the system that it holds. A session that
   * has started since asks for its own. */
  private restoreGrid(): void {
    const { gridless, running } = this;
    const { doc, grid, session } = this.app;
    const { balloonEcho, balloonRadius, renderMode } = doc();
    if (
      gridless === null ||
      renderMode !== "surface" ||
      session.serial !== running?.serial
    ) {
      return;
    }
    grid.request(gridless, {
      // No leg into or out of a tiled scene morphs.
      tiled: false,
      balloon: balloonEcho ? balloonRadius : null,
    });
  }

  /** The view at `now`, eased `t` of the way through the leg's own. */
  private moveView(running: Running, now: number, t: number): void {
    const { segments, startMs, view, leg } = running;
    const { pushSlice, session, views } = this.app;
    views.advance(
      view,
      motionDistance(segments, (leg?.waitingSince ?? now) - startMs),
      t,
    );
    // Not left to the frame that is drawn next: an export asks for its picture
    // before that.
    if (session.facts.is4D) pushSlice();
  }

  /** Swap in the leg at eased `t`. Where an engine refuses, the session starts
   * anew on the arrival, and this says false. */
  private step(running: Running, leg: Leg, t: number, now: number): boolean {
    const { app } = this;
    this.lastSwapMs = now;
    const why = this.swap(running, leg, t);
    if (why === null) return true;
    console.info(
      `Timeline: continuous-motion Surface leg re-enters the render mid-leg (${why}).`,
    );
    this.showLook(leg.look(1));
    this.moveView(running, app.now(), 1);
    app.onRestart(leg.arrival);
    app.player.hold();
    app.enter(false);
    return false;
  }

  /** Put the leg at eased `t` into the session: its system, its materials, its
   * place and its look. Or say why not: an engine that refuses has changed
   * nothing. */
  private swap({ session }: Running, leg: Leg, t: number): string | null {
    const { compute, scene } = this.app;
    if (session === null)
      return "the live session cannot swap its system in place";
    const { from, to, path } = leg;
    let system: MorphSystem;
    let frame: SurfaceBlockFrame;
    try {
      system = surfaceBlockLegSystem(leg.departure, to, path, t);
      frame = buildSurfaceBlockFrame(
        session,
        system,
        surfaceLegPlacementCenter(leg.fromBall, leg.toBall, t),
        // A path's maps wear the two keyframes' colors, blended. The last step
        // is the arrival itself.
        path !== null && t < 1 ? { from, to, path, t } : null,
      );
    } catch (error) {
      return `the estimator refused a frame (${errorText(error)})`;
    }
    const { built, materials } = frame;
    const { renderer } = compute;
    const refused =
      surfaceBlockMaterialsRefusal(
        scene.surface.surfaceSessionMaterials,
        materials,
      ) ??
      (renderer !== null
        ? (renderer.setSystem(surfaceBlockComputeSystem(session, frame), {
            holdBoxSearch: t < 1,
          }) ?? scene.surface.retargetSurfaceComputeSystem(built))
        : retargetWebgl(scene, session, frame));
    if (refused !== null) return refused;
    scene.surface.setSurfaceMaterials(materials);
    scene.surface.setSurfaceLegPlacement(
      surfaceLegPlacementBall(leg.fromBall, leg.toBall, frame.ball, t),
    );
    this.showLook(leg.look(t));
    this.swaps++;
    this.lastSwap = { blend: t, system };
    this.gridless = renderer === null && built.kind === "ifs" ? built.de : null;
    return null;
  }

  private showLook(look: SurfaceLook): void {
    const { doc, scene } = this.app;
    scene.surface.setSurfaceParams(look.surface);
    // After the lights, whose own field cannot say that a curve is half there.
    scene.surface.setSurfaceExposure(look.exposure);
    scene.surface.setSurfaceRealLightShare(look.realLight, look.ordinaryBlur);
    if (look.colorLUT !== null && look.colorLUT !== this.ramp) {
      this.ramp = look.colorLUT;
      scene.surface.setSurfaceColorLUT(look.colorLUT);
    }
    scene.setFogDensity(look.fogDensity);
    scene.setFogTint(look.fogTint, look.fogTintStrength);
    scene.surface.setSurfaceBalloonRadius(look.balloonRadius);
    scene.setBalloonTint(look.balloonTint, look.balloonTintStrength);
    if (doc().balloonEcho && look.balloonLUT !== this.balloonRamp) {
      this.balloonRamp = look.balloonLUT;
      scene.setBalloonPalette(look.balloonLUT);
    }
  }

  /** The hand has the camera, and a leg's glide gives way to it. */
  releaseCamera(): void {
    this.running?.view.releaseCamera();
  }

  /** The same for the 4D view. */
  releaseFourD(): void {
    this.running?.view.releaseFourD();
  }

  /** What `?surfacestate` tells of the block that runs. */
  report() {
    const { app, lastSwap, running } = this;
    if (running === null) return null;
    return {
      session: running.serial,
      swappable: running.session !== null,
      leg: running.leg !== null,
      fourD: running.view.baseRotor !== null,
      blend: lastSwap?.blend ?? null,
      /** Whether the last step was the document itself. */
      onDocument:
        lastSwap &&
        canonicalJson(lastSwap.system) ===
          canonicalJson(morphSystemOf(app.doc())),
      maps:
        lastSwap?.system.transforms.filter((t) => (t.weight ?? 1) > 0).length ??
        null,
      carve: lastSwap?.system.mengerTwist ?? null,
    };
  }
}

function retargetWebgl(
  scene: SurfaceMotionBlockDeps["scene"],
  { shapeTrap }: SurfaceBlockSession,
  { built, colors, trapIndices }: SurfaceBlockFrame,
): string | null {
  switch (built.kind) {
    case "ifs":
      return scene.surface.retargetSurfaceSystem(built.de, colors, trapIndices);
    case "ifs4":
      return scene.surface.retargetSurfaceSystem4(
        built.de,
        colors,
        trapIndices,
      );
    case "escape":
      return scene.surface.retargetEscapeSystem(built.de, colors[0], shapeTrap);
    case "bulb":
      return scene.surface.retargetBulbSystem(built.de, colors[0], shapeTrap);
    case "menger":
      return scene.surface.retargetMengerSystem(built.de, colors[0]);
    case "escape4":
      return "the 4D escape chain has no WebGL tracer";
    case "menger4":
      return "the 4D Menger carve has no WebGL tracer";
  }
}

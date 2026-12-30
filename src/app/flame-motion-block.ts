/**
 * Continuous motion in Flame: a run of keyframes in the timeline whose legs
 * morph inside the running render, 3D and 4D. The twin of
 * surface-motion-block.ts.
 *
 * The run's first keyframe arrives as any other. When its flame has converged,
 * the view starts to move (block-motion.ts), goes on through every hold, and
 * eases from one saved view to the next (block-view.ts). Each step hands the
 * render its system, its look (flame-look-morph.ts) and its view in one
 * command, which starts the picture over, always with the seed of the first
 * one: so what noise is left holds still. An export waits for every step to
 * converge. Live playback takes one a few times a second and shows what has
 * gathered by then, a cheap preview and an honest one.
 *
 * A render keeps the dimension, the tiling, the balloon and the meshes that it
 * was started with. A leg that changes one of them goes through the backdrop
 * instead (leg-dip.ts).
 */
import { toTransform4 } from "../fractal/affine4";
import { flameLookMorph, type FlameLook } from "../fractal/flame-look-morph";
import { lerpSystem, type MorphSystem } from "../fractal/morph";
import { resolvePalette } from "../fractal/palette";
import {
  blockSegments,
  MOTION_BLOCK_LIVE_COMMIT_MS,
  motionDistance,
  type MotionSegment,
} from "./block-motion";
import type { BlockView, SavedBlockView } from "./block-view";
import type { BlockViews } from "./block-views";
import type { FlameWorkerCommand } from "./flame-worker-protocol";
import { smoothstep } from "../fractal/vec";
import { toSnapshot } from "./scene-snapshot";
import type { FractalScene } from "./scene";
import { sceneCustomMeshIds } from "./scene-mesh-assets";
import { morphSystemOf } from "./state-composition";
import { systemIsNonFlat } from "./state-view";
import type { AppState } from "./state-model";
import type { TimelineStep } from "./timeline";

export interface FlameMotionBlockDeps {
  readonly doc: () => AppState;
  readonly now: () => number;
  readonly session: {
    /** Null while no flame is drawn. */
    readonly seed: () => number | null;
    readonly is4D: () => boolean;
    readonly post: (command: FlameWorkerCommand) => void;
    /** Its 4D view as it stands. */
    readonly view4: () => Extract<
      FlameWorkerCommand,
      { type: "setFourDView" }
    >["view"];
  };
  /** Whether the cloud on screen is 4D. */
  readonly cloudIs4D: () => boolean;
  readonly scene: Pick<FractalScene, "flameProjectionMatrix">;
  readonly views: Pick<BlockViews, "advance" | "create" | "glide">;
  /** Every frame is waited for, as in an export, so each gets its own step. */
  readonly everyFrame: () => boolean;
  /** The document becomes `next`, and its backdrop follows within `ms`. */
  readonly adopt: (next: AppState, ms: number) => void;
  readonly refreshUi: () => void;
  /** This block is over. */
  readonly onEnd: () => void;
}

interface Running {
  segments: MotionSegment[];
  startMs: number;
  is4D: boolean;
  view: BlockView;
  seed: number;
  /** Null while a keyframe is held. */
  leg: Leg | null;
}

interface Leg {
  from: MorphSystem;
  to: MorphSystem;
  look: (t: number) => FlameLook;
  /** What a blend cannot say changes half way. */
  departure: Pick<AppState, "depthLift" | "schedule">;
  startMs: number;
  ms: number;
}

/** The part of a scene that its flame is colored and developed by. */
export function flameLookOf({ customPalette, flame }: AppState): FlameLook {
  return {
    palette: resolvePalette(flame.paletteId, customPalette),
    exposure: flame.exposure,
    gamma: flame.gamma,
    vibrancy: flame.vibrancy,
    ...(flame.highlightPower !== undefined
      ? { highlightPower: flame.highlightPower }
      : {}),
    estimatorRadius: flame.estimatorRadius,
    estimatorMinimumRadius: flame.estimatorMinimumRadius,
    estimatorCurve: flame.estimatorCurve,
  };
}

export class FlameMotionBlock {
  /** The look of a leg on its way: the document has the arrival's already. Null
   * at every other time. */
  look: FlameLook | null = null;
  private running: Running | null = null;
  private lastStepMs = -Infinity;
  private stepped = false;

  constructor(private readonly app: FlameMotionBlockDeps) {}

  get active(): boolean {
    return this.running !== null;
  }

  /** Keyframe `first` has converged and its hold begins. */
  start(steps: readonly TimelineStep[], first: number, now: number): void {
    this.end();
    const { session, views } = this.app;
    const seed = session.seed();
    if (seed === null) return;
    const is4D = session.is4D();
    this.running = {
      segments: blockSegments(steps, first),
      startMs: now,
      is4D,
      view: views.create(is4D),
      seed,
      leg: null,
    };
  }

  end(): void {
    this.running = null;
    this.look = null;
    this.lastStepMs = -Infinity;
    this.stepped = false;
  }

  /**
   * A leg to `next` begins, if it can morph: the document is there at once, the
   * render within `ms`, and the view eases to the saved one. Otherwise nothing
   * happens, and this says why.
   */
  launch(
    next: AppState,
    { saved, ms }: { saved: SavedBlockView; ms: number },
  ): string | null {
    const { app, running } = this;
    if (running === null || !this.canMorph(next))
      return "dimension, tiling, balloon or mesh assets changed";
    const from = app.doc();
    app.adopt(next, ms);
    const to = app.doc();
    running.leg = {
      from: morphSystemOf(from),
      to: morphSystemOf(to),
      look: flameLookMorph(flameLookOf(from), flameLookOf(to)),
      departure: { depthLift: from.depthLift, schedule: from.schedule },
      startMs: app.now(),
      ms,
    };
    app.views.glide(running.view, saved);
    app.refreshUi();
    return null;
  }

  /** Whether the running render can become the one of `next`. It need not have
   * drawn anything: every step takes its picture away. */
  private canMorph(next: AppState): boolean {
    const { cloudIs4D, doc, session } = this.app;
    const now = doc();
    const is4D = session.is4D();
    return (
      now.renderMode === "flame" &&
      systemIsNonFlat(next) === is4D &&
      cloudIs4D() === is4D &&
      JSON.stringify(next.tiling ?? null) ===
        JSON.stringify(now.tiling ?? null) &&
      next.balloonEcho === now.balloonEcho &&
      meshesOf(next) === meshesOf(now)
    );
  }

  /** One frame of the page. */
  tick(now: number): void {
    const { app, running } = this;
    if (running === null) return;
    if (!this.inItsRender(running)) {
      this.land();
      app.onEnd();
      return;
    }
    const { leg } = running;
    let t = 0;
    if (leg !== null) t = leg.ms > 0 ? (now - leg.startMs) / leg.ms : 1;
    if (
      !app.everyFrame() &&
      t < 1 &&
      now - this.lastStepMs < MOTION_BLOCK_LIVE_COMMIT_MS
    ) {
      return;
    }
    this.lastStepMs = now;
    this.step(running, now, t);
  }

  /** Playback is over. A leg on its way lands on its arrival, so that what stays
   * on screen is the document. */
  land(): void {
    const { running } = this;
    if (running === null || running.leg === null) return;
    const now = this.app.now();
    if (this.inItsRender(running)) this.step(running, now, 1);
    else this.moveView(running, now, 1);
  }

  /** Whether a step was taken since this was last asked: the picture on its way
   * is another one. */
  tookStep(): boolean {
    const { stepped } = this;
    this.stepped = false;
    return stepped;
  }

  /** The hand has the 4D view, and a leg's glide gives way to it. (Flame takes
   * no hand on the camera.) */
  releaseFourD(): void {
    this.running?.view.releaseFourD();
  }

  private inItsRender({ is4D }: Running): boolean {
    const { doc, session } = this.app;
    return doc().renderMode === "flame" && session.is4D() === is4D;
  }

  private moveView(
    { segments, startMs, view }: Running,
    now: number,
    t: number,
  ): void {
    this.app.views.advance(view, motionDistance(segments, now - startMs), t);
  }

  /** Hand the render the block at `now`, `t` of the way through its leg. */
  private step(running: Running, now: number, t: number): void {
    const { doc, scene, session } = this.app;
    const { is4D, leg, seed } = running;
    const at = doc();
    const eased = smoothstep(t);
    let system = morphSystemOf(at);
    let look = flameLookOf(at);
    let { depthLift, schedule } = at;
    if (leg !== null) {
      system = lerpSystem(leg.from, leg.to, eased);
      look = leg.look(eased);
      if (eased < 0.5) ({ depthLift, schedule } = leg.departure);
      if (t >= 1) running.leg = null;
    }
    this.look = running.leg !== null ? look : null;
    this.moveView(running, now, eased);
    const { finalTransform, symmetry, transforms } = system;
    // In one command, the view too. With two, the end of the picture between
    // them could pass for the end of this one.
    session.post({
      type: "setSystem",
      projection: scene.flameProjectionMatrix(),
      transforms,
      finalTransform,
      order: symmetry.order,
      plane: symmetry.plane,
      ...(symmetry.twist !== undefined ? { twist: symmetry.twist } : {}),
      // One kaleidoscope fades into the other, as in Points.
      ...(symmetry.blend !== undefined ? { blend: symmetry.blend } : {}),
      schedule: schedule ?? null,
      depthLift: depthLift ?? null,
      ...(is4D
        ? {
            fourDView: session.view4(),
            fourD: {
              transforms4: transforms.map(toTransform4),
              finalTransform4: finalTransform && toTransform4(finalTransform),
            },
          }
        : {}),
      look,
      seed,
    });
    this.stepped = true;
  }
}

function meshesOf(doc: AppState): string {
  return JSON.stringify([...sceneCustomMeshIds(toSnapshot(doc))].sort());
}

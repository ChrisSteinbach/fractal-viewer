/**
 * The timeline, played: one leg after another, 3D and 4D, in every renderer.
 * timeline-player.ts says when each is due, drift-policy.ts what ends the show.
 *
 * A LEG is a load of its keyframe's scene, with an undo step of its own. The
 * cloud morphs over the leg's time while camera and 4D view glide to the saved
 * ones; a scene saved without a camera is framed instead. The first keyframe is
 * a cut: the clip opens on it. A seed from the timeline makes every run draw the
 * same points and the same noise.
 *
 * A keyframe IN A RENDERER is entered when its cloud has landed. From the leg's
 * start until its picture is finished the schedule stands still, so even a
 * keyframe that is held for no time at all is seen finished.
 *
 * CONTINUOUS MOTION: a run of marked keyframes in Flame or in Surface is a
 * block. Its first keyframe arrives as any other. When that is drawn the view
 * starts to move, and the legs inside the block morph in the renderer
 * (flame-motion-block.ts, surface-motion-block.ts).
 *
 * THE DIP: a leg inside a block that cannot morph goes through the backdrop
 * (leg-dip.ts). The last picture fades out, the arrival cuts in and is drawn out
 * of sight, and it fades in when it is ready. Only then do its hold and the
 * motion begin.
 */
import type { CameraTween } from "../view/camera-tween";
import type { SavedSceneMode } from "./collection";
import { DriftPolicy } from "./drift-policy";
import type { FlameMotionBlock } from "./flame-motion-block";
import type { FourDTween } from "../view/four-d-view";
import { LegDip, type LegDipVeil } from "./leg-dip";
import type { PendingLoadHints } from "./load-hints";
import { decodeScene } from "./persist";
import { fromSnapshot, type SceneSnapshot } from "./scene-snapshot";
import type { AppState } from "./state-model";
import type { SurfaceMotionBlock } from "./surface-motion-block";
import {
  legSeed,
  motionLegKind,
  playbackTimings,
  type TimelineStore,
} from "./timeline";
import type { TimelinePlayer } from "./timeline-player";

/** The renderers that have blocks. */
type BlockMode = "flame" | "surface";

export interface TimelinePlaybackDeps {
  readonly timeline: Pick<TimelineStore, "all" | "seed" | "size">;
  readonly player: TimelinePlayer;
  readonly now: () => number;
  readonly reducedMotion: () => boolean;
  readonly doc: () => AppState;
  /** Whether a clip of the timeline is being made, or about to be. */
  readonly exporting: () => boolean;
  /** Load what these scenes need, and keep it until the answer is called. Null
   * if that fails, or if one of them cannot be read. */
  readonly holdMeshes: (
    encoded: readonly string[],
  ) => Promise<(() => void) | null>;
  /** Load `scene`: morph to it within `ms`, and frame it if `fit`. */
  readonly load: (
    scene: SceneSnapshot,
    leg: { fit: boolean; ms: number; seed: number },
  ) => void;
  readonly hints: Pick<
    PendingLoadHints,
    "armMode" | "armPose" | "armSeed" | "mode"
  >;
  /** Whether it is still being decided if Surface can open. */
  readonly surfaceOpening: () => boolean;
  readonly cameraTween: Pick<CameraTween, "glideToPose">;
  readonly fourDTween: Pick<FourDTween, "glideToPose">;
  readonly flame: Pick<
    FlameMotionBlock,
    "end" | "land" | "launch" | "start" | "tick"
  >;
  readonly surface: Pick<
    SurfaceMotionBlock,
    "end" | "land" | "launch" | "sessionDrew" | "start" | "tick"
  >;
  readonly veil: {
    /** Keep the picture on screen for the dip to fade. False if there is none
     * yet. */
    readonly holdStill: () => boolean;
    readonly show: (veil: LegDipVeil | null) => void;
  };
  /** A run begins. */
  readonly onStart: () => void;
  /** It has ended, at its last keyframe or by a stop. `notify`: by something
   * that the user did elsewhere. */
  readonly onFinished: () => void;
  readonly onStopped: (notify: boolean) => void;
}

export class TimelinePlayback {
  private readonly policy: DriftPolicy;
  /** The first keyframe of a block that is on its way: the motion starts when
   * that has been drawn. */
  private entry: number | null = null;
  private dip: {
    clock: LegDip;
    mode: BlockMode;
    held: boolean;
    /** The arrival has been drawn, and its motion waits for the dip's end. */
    motionDue: boolean;
  } | null = null;
  private releaseMeshes: (() => void) | null = null;

  constructor(private readonly app: TimelinePlaybackDeps) {
    this.policy = new DriftPolicy({
      show: app.player,
      reducedMotion: app.reducedMotion,
      onStopped: (notify) => {
        this.wrapUp();
        app.onStopped(notify);
      },
    });
  }

  /** Whether a leg fades through the backdrop. */
  get dips(): boolean {
    return this.dip !== null;
  }

  /** The Play button: play, or stop. */
  async toggle(): Promise<void> {
    if (this.app.player.active) this.policy.stop();
    else if (await this.prepare()) this.start();
  }

  /** Get ready what the keyframes need, for a run that starts now. False if
   * something speaks against one, or does by the time all is there. */
  async prepare(): Promise<boolean> {
    if (!this.canStart()) return false;
    const { holdMeshes, timeline } = this.app;
    const asked = this.signature();
    const release = await holdMeshes(
      timeline.all().map(({ encoded }) => encoded),
    );
    if (release === null || !this.canStart() || this.signature() !== asked) {
      release?.();
      return false;
    }
    this.keepMeshes(release);
    return true;
  }

  /** What a run would play: two timelines with the same are the same. */
  signature(): string {
    const { timeline } = this.app;
    return JSON.stringify([
      timeline.seed,
      timeline
        .all()
        .map(({ id, encoded, morphMs, holdMs, mode }) => [
          id,
          encoded,
          morphMs,
          holdMs,
          mode,
        ]),
    ]);
  }

  start(): void {
    const { onStart, player, timeline } = this.app;
    onStart();
    player.start(playbackTimings(timeline.all()));
  }

  stop(opts?: { notify?: boolean }): void {
    this.policy.stop(opts);
  }

  /** Nothing plays after all: let go of what was kept for it. */
  letGo(): void {
    if (!this.app.player.active) this.keepMeshes(null);
  }

  /** One frame of the page. */
  tick(now: number): void {
    const { flame, onFinished, player, surface } = this.app;
    // Its end starts the arrival's motion, which must run before a leg that is
    // due at the same instant.
    this.tickDip(now);
    const event = player.frame();
    if (event?.kind === "leg") {
      this.policy.advance(() => this.leg(event.index));
    } else if (event !== null) {
      this.wrapUp();
      onFinished();
    }
    flame.tick(now);
    surface.tick(now);
  }

  /** The renderer on screen has finished its picture; Surface has drawn its
   * first. The keyframe that the schedule waited for is there. */
  pictureFinished(mode: SavedSceneMode): void {
    const { now, player, surface } = this.app;
    // A leg that waits for its Surface session goes on by itself.
    if (mode === "surface" && !surface.sessionDrew(now())) return;
    const dip = this.dip?.mode === mode ? this.dip : null;
    if (dip === null) {
      const waited = player.holding;
      player.resume();
      if (waited) this.startMotion(mode, now());
      return;
    }
    const ready = now();
    dip.clock.markReady(ready);
    player.resume(Math.max(0, (dip.clock.endMs() ?? ready) - ready));
    dip.motionDue = true;
  }

  /** Points gives way to another renderer. If the schedule does not wait for
   * one, it was the user, and the show ends: it cannot say how long a picture
   * takes that no keyframe asks for. */
  rendererOpens(): void {
    if (!this.app.player.holding) this.policy.stop();
  }

  /** Points is on screen. If the schedule waits for a renderer all the same and
   * none is on its way, it has gone before it was finished. */
  pointsShown(): void {
    const { hints, player, surfaceOpening } = this.app;
    if (player.holding && hints.mode === null && !surfaceOpening())
      player.resume();
  }

  /** The motion is over, for whichever renderer it ran in. */
  endMotion(): void {
    this.entry = null;
    this.app.flame.end();
    this.app.surface.end();
  }

  /** The motion is over, and starts again from keyframe `index` when that has
   * been drawn. */
  restartMotion(index: number): void {
    this.endMotion();
    this.entry = index;
  }

  private canStart(): boolean {
    const { exporting, player, reducedMotion, timeline } = this.app;
    return (
      !player.active && !exporting() && !reducedMotion() && timeline.size > 0
    );
  }

  /** False when there is nothing to show at `index`. */
  private leg(index: number): boolean {
    const { app } = this;
    const steps = app.timeline.all();
    if (index >= steps.length) return false;
    const { encoded, mode } = steps[index];
    const scene = decodeScene(encoded);
    if (scene === null) return false;
    const { camera, fourD } = scene;
    const kind = motionLegKind(steps, index);
    let ms = playbackTimings(steps)[index].morphMs;
    if (kind === "inside") {
      const surface = mode === "surface";
      const refusal = (surface ? app.surface : app.flame).launch(
        fromSnapshot(scene, app.doc()),
        { saved: { camera, fourD }, ms, index },
      );
      if (refusal === null) return true;
      console.info(
        `Timeline: continuous-motion ${surface ? "Surface " : ""}leg dips through the backdrop and re-enters the render (${refusal}).`,
      );
      // The dip spends the leg's time, and the scene cuts in behind it.
      this.startDip(surface ? "surface" : "flame", ms);
      ms = 0;
    }
    if (kind === "enter" || kind === "inside") this.restartMotion(index);
    else this.endMotion();

    const seed = legSeed(app.timeline.seed, index);
    app.load(scene, { fit: camera === undefined, ms, seed });
    if (camera) app.cameraTween.glideToPose(camera, ms);
    // Also armed for the landing: the glide may be over before the cloud is
    // there, or a hand may have stopped it.
    app.hints.armPose(fourD ?? null);
    if (fourD) app.fourDTween.glideToPose(fourD, ms);
    if (mode) {
      app.hints.armMode(mode);
      app.hints.armSeed(seed);
      app.player.hold();
    }
    return true;
  }

  private startMotion(mode: SavedSceneMode, now: number): void {
    const { app, entry } = this;
    if (entry === null || (mode !== "flame" && mode !== "surface")) return;
    this.entry = null;
    app[mode].start(app.timeline.all(), entry, now);
  }

  private startDip(mode: BlockMode, ms: number): void {
    const { now, veil } = this.app;
    this.endDip();
    const held = veil.holdStill();
    const clock = new LegDip(now(), ms);
    this.dip = { clock, mode, held, motionDue: false };
    veil.show(held ? clock.veil(clock.startMs) : { still: 0, alpha: 1 });
  }

  private endDip(): void {
    if (this.dip === null) return;
    this.dip = null;
    this.app.veil.show(null);
  }

  private tickDip(now: number): void {
    const { dip } = this;
    if (dip === null) return;
    const { clock, mode, held, motionDue } = dip;
    const { doc, hints, surfaceOpening, veil } = this.app;
    // Its renderer has gone before it was ready: fade in on what is there.
    if (
      !clock.ready &&
      doc().renderMode !== mode &&
      hints.mode === null &&
      !surfaceOpening()
    ) {
      clock.markReady(now);
    }
    const end = clock.endMs();
    if (end === null || now < end) {
      const mix = clock.veil(now);
      veil.show(held ? mix : { ...mix, still: 0 });
      return;
    }
    this.endDip();
    // From the dip's own end, not from the frame that noticed it: a clip must
    // not depend on that.
    if (motionDue) this.startMotion(mode, end);
  }

  /** Playback is over. */
  private wrapUp(): void {
    this.endDip();
    this.app.flame.land();
    this.app.surface.land();
    this.endMotion();
    this.keepMeshes(null);
  }

  private keepMeshes(release: (() => void) | null): void {
    this.releaseMeshes?.();
    this.releaseMeshes = release;
  }
}

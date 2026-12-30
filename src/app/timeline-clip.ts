/**
 * The timeline as a video, 3D and 4D.
 *
 * FRAME BY FRAME where the browser can encode one (offline-export.ts). The show
 * plays by the clip's time, and nothing goes on before a frame is there in full,
 * so the clip is as long as the timeline says and the same on every computer.
 * While a keyframe's picture is drawn the clip stands still, and then shows it
 * finished.
 *
 * FILMED as it plays where it cannot, or where a recording runs already. That
 * clip shows what the screen did, and is longer by the time that the keyframes'
 * pictures took. Whatever ends the show ends the recording.
 */
import type { FlameMotionBlock } from "./flame-motion-block";
import { clipRate, MOTION_EXPORT_FPS } from "./clip-rate";
import type { ClipMaker, ClipSource } from "./offline-export";
import {
  formatElapsed,
  MAX_RECORDING_SECONDS,
  type CanvasRecorder,
} from "./recorder";
import type { RenderProgress } from "./render-progress";
import type { RenderMode } from "./state-model";
import { timelineDurationMs, type TimelineStore } from "./timeline";
import type { TimelinePlayback } from "./timeline-playback";
import type { TimelinePlayer } from "./timeline-player";
import type { Ui } from "./ui";

export interface TimelineClipDeps {
  readonly clips: Pick<ClipMaker, "make">;
  readonly playback: Pick<
    TimelinePlayback,
    "letGo" | "prepare" | "signature" | "start" | "stop"
  >;
  readonly player: Pick<TimelinePlayer, "active" | "holding">;
  readonly timeline: Pick<TimelineStore, "all" | "size">;
  readonly recorder: Pick<CanvasRecorder, "recording" | "stop" | "toggle">;
  readonly renderProgress: Pick<RenderProgress, "changed" | "redrawn">;
  readonly flame: Pick<FlameMotionBlock, "tookStep">;
  readonly ui: Pick<Ui, "flashToast" | "setTimelineExportProgress">;
  /** Whether this browser can encode a clip at all. */
  readonly canEncode: () => boolean;
  readonly mode: () => RenderMode;
  /** Whether it is still being decided if Surface can open. */
  readonly surfaceOpening: () => boolean;
  /** Everything that moves goes to where it is at `now`: the show itself, the
   * morph, the glides. */
  readonly move: (now: number) => void;
  /** The cloud that this frame asked for has landed. */
  readonly cloudLanded: () => Promise<void>;
  readonly applyCamera: () => void;
  /** The background, and what a renderer needs before it can draw this frame,
   * are ready. */
  readonly settle: (now: number) => Promise<void>;
  /** Draw the frame in full. */
  readonly draw: (now: number) => Promise<void>;
  /** How far Solid is with its picture, in words. */
  readonly solidStatus: () => string;
}

export class TimelineClip {
  /** Frames a second. */
  private fps = MOTION_EXPORT_FPS;
  /** From the button to the file. */
  private pending = false;
  /** The show that is being made into a clip frame by frame. */
  private run: { finished: boolean } | null = null;
  /** The recorder films the show. */
  private filming = false;

  constructor(private readonly app: TimelineClipDeps) {}

  /** Whether one is being made, or is about to be. */
  get busy(): boolean {
    return this.pending;
  }

  /** Whether it moves the page along, frame by frame: nothing else may. */
  get drives(): boolean {
    return this.run !== null;
  }

  get rate(): number {
    return this.fps;
  }

  set rate(fps: number) {
    this.fps = clipRate(fps);
  }

  /** The button: make one, or break off the one that is being made. */
  async toggle(): Promise<void> {
    const { canEncode, playback, recorder, timeline, ui } = this.app;
    if (this.pending) {
      playback.stop();
      return;
    }
    if (!(await playback.prepare())) return;
    if (timelineDurationMs(timeline.all()) > MAX_RECORDING_SECONDS * 1000) {
      ui.flashToast(
        `Clips cap at ${formatElapsed(MAX_RECORDING_SECONDS)} — the end will be cut off`,
      );
    }
    if (canEncode() && !recorder.recording) await this.make();
    else this.film();
  }

  /** The show has come to its last keyframe's end. */
  showFinished(): void {
    const { ui } = this.app;
    if (this.run !== null) {
      this.run.finished = true;
    } else if (this.filming) {
      this.cut();
      ui.flashToast("Timeline finished — saving clip");
    } else {
      ui.flashToast("Timeline finished");
    }
  }

  /** The show was stopped. */
  showStopped(): void {
    // A clip may be waiting for a picture. It saves what it has.
    if (this.run !== null) this.app.renderProgress.changed();
    else if (this.filming) this.cut();
  }

  /** The recorder has stopped, or never started. The show goes on without. */
  recordingEnded(): void {
    this.filming = false;
  }

  /** Solid is at work on a keyframe's picture: the button says how far it is. */
  solidWorks(): void {
    const { mode, solidStatus, ui } = this.app;
    if (this.pending && mode() === "solid")
      ui.setTimelineExportProgress(`waiting · ${solidStatus()}`);
  }

  private async make(): Promise<void> {
    const { clips, playback, ui } = this.app;
    this.pending = true;
    try {
      if (await clips.make(this.source())) return;
      ui.flashToast("Frame-exact export unavailable — recording live");
      this.film();
    } finally {
      this.pending = false;
      playback.letGo();
    }
  }

  private film(): void {
    const { playback, recorder } = this.app;
    this.filming = true;
    playback.start();
    // One that runs already becomes the show's, and ends with it.
    if (!recorder.recording) recorder.toggle();
  }

  private cut(): void {
    this.filming = false;
    this.app.recorder.stop();
  }

  private source(): ClipSource {
    const { app, fps } = this;
    const { mode, playback, player, solidStatus, timeline, ui } = app;
    const planned = playback.signature();
    const ms = timelineDurationMs(timeline.all());
    const maxFrames = MAX_RECORDING_SECONDS * fps;
    return {
      fps,
      seconds: Math.min(ms / 1000, MAX_RECORDING_SECONDS),
      maxFrames,
      totalFrames: Math.max(
        1,
        Math.min(Math.ceil(ms / (1000 / fps)), maxFrames),
      ),
      wanted: () => {
        const why = player.active
          ? "playback already started"
          : timeline.size === 0
            ? "the timeline is empty"
            : playback.signature() !== planned
              ? "the timeline changed"
              : null;
        if (why !== null) ui.flashToast(`Export abandoned — ${why}`);
        return why === null;
      },
      begin: () => {
        playback.start();
        this.run = { finished: false };
        // The panel has just closed over the button that would say so.
        ui.flashToast("Exporting frame-exact clip…");
      },
      stepFrame: (now) => this.step(now),
      running: () => player.active,
      // The picture of a keyframe is still being drawn. While its cloud is on
      // the way the schedule waits as well, but that morph belongs to the clip.
      // Not so while Surface asks for the graphics card, still in Points: each
      // of those frames made the clip longer than the timeline.
      renderParked: () =>
        player.holding && (mode() !== "points" || app.surfaceOpening()),
      renderFrame: app.draw,
      stop: () => playback.stop(),
      complete: () => this.run?.finished === true,
      end: () => {
        this.run = null;
      },
      progress: (text) => ui.setTimelineExportProgress(text),
      detail: () => (mode() === "solid" ? solidStatus() : undefined),
      saved: "Timeline finished — clip saved",
      stopped: "Export stopped",
    };
  }

  private async step(now: number): Promise<void> {
    const { app } = this;
    app.move(now);
    await app.cloudLanded();
    // A Flame still keeps the camera that it was entered with.
    if (app.mode() !== "flame") app.applyCamera();
    await app.settle(now);
    // This frame gave Flame another scene or view of a block that moves.
    if (app.flame.tookStep()) {
      await app.renderProgress.redrawn(
        "flame",
        () => !app.player.active || app.mode() !== "flame",
      );
    }
  }
}

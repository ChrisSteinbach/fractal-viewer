/**
 * What the panel says about a clip in real light before it is made: how many
 * frames, and about how long they take. Other clips are drawn faster, or show
 * their pace from the start.
 */
import { aboutTime } from "../browser/export-progress";
import type { MotionClip, MotionKind } from "./motion-export";
import { decodeScene } from "./persist";
import type { SurfaceComputeFrame } from "../surface/surface-compute-types";
import type { TimelineClip } from "./timeline-clip";
import {
  motionLegKind,
  playbackTimings,
  type TimelineStep,
  type TimelineStore,
} from "./timeline";

/** What a clip's frame takes in real light, as a share of a finished picture
 * of the same size. A camera that circles the shape finds most of the light
 * there already. A shape that turns needs a new copy and new light for every
 * frame. Typical values: `docs/surface-real-light.md` has the measurements. */
export const REAL_LIGHT_CLIP_SHARE: Readonly<Record<MotionKind, number>> = {
  orbit: 0.3,
  tumble: 0.5,
};

/** How many frames of a timeline's clip are drawn in real light, each anew.
 * `lit` says which of its keyframes have it. A keyframe that stands still is
 * drawn once. */
export function realLightTimelineFrames(
  steps: readonly Pick<
    TimelineStep,
    "morphMs" | "holdMs" | "motionSpeed" | "mode"
  >[],
  lit: readonly boolean[],
  fps: number,
): number {
  let frames = 0;
  playbackTimings(steps).forEach(({ morphMs, holdMs }, i) => {
    const step = steps[i];
    if (step.mode !== "surface") return;
    const inside = motionLegKind(steps, i) === "inside";
    if (inside && (lit[i] || lit[i - 1])) frames += (morphMs / 1000) * fps;
    if (lit[i])
      frames += step.motionSpeed === undefined ? 1 : (holdMs / 1000) * fps;
  });
  return Math.round(frames);
}

/** What the panel says before an export with so many frames in real light, of
 * so many ms each if that is known. */
export function realLightClipNote(
  frames: number,
  frameMs: number | null,
): string {
  const one = frames === 1;
  const many = `${String(frames)} ${one ? "frame" : "frames"} in real light`;
  return frameMs === null
    ? `${many}, ${one ? "" : "each one "}drawn in full.`
    : `${many}: ${aboutTime(frames * frameMs)}.`;
}

export interface ClipNotesDeps {
  readonly canvas: Pick<HTMLCanvasElement, "height" | "width">;
  readonly timeline: Pick<TimelineStore, "all">;
  readonly timelineClip: Pick<TimelineClip, "rate">;
  readonly motionClip: Pick<MotionClip, "frames">;
  /** What a clip of the render on screen would show. */
  readonly motion: () => MotionKind;
  /** The Capture size, for that clip alone. */
  readonly scale: () => number;
  /** Whether real light can be drawn here at all. Where it cannot, its
   * keyframes are in the ordinary light. */
  readonly realLight: () => boolean;
  readonly show: (motion: string | null, timeline: string | null) => void;
}

export class ClipNotes {
  /** Which keyframes have real light. */
  private lit: boolean[] = [];
  /** What the last picture in real light took per pixel, in ms. Null while
   * there is none of this Surface session. */
  private pixelMs: { still: number; orbit: number } | null = null;

  constructor(private readonly app: ClipNotesDeps) {}

  /** Surface has finished a picture. */
  pictureDrawn(
    picture: Pick<
      SurfaceComputeFrame,
      "height" | "realLight" | "wallMs" | "width"
    >,
  ): void {
    const { height, realLight, wallMs, width } = picture;
    if (realLight) {
      // In lamp-lit rooms the light can take most of the still. An orbit
      // reuses it. Bound the ordinary estimate by the work outside lighting
      // when the renderer has a breakdown (docs/surface-real-light.md).
      const ordinary = wallMs * REAL_LIGHT_CLIP_SHARE.orbit;
      const outside = realLight.copyMs + realLight.viewMs;
      const pixels = width * height;
      this.pixelMs = {
        still: wallMs / pixels,
        orbit: (outside > 0 ? Math.min(ordinary, outside) : ordinary) / pixels,
      };
    } else this.pixelMs = null;
    this.refresh();
  }

  /** Surface starts a session, or ends one. */
  sessionChanged(): void {
    this.pixelMs = null;
    this.refresh();
  }

  timelineChanged(): void {
    this.lit = this.app.timeline
      .all()
      .map(
        ({ encoded, mode }) =>
          mode === "surface" &&
          decodeScene(encoded)?.surface.realLight !== undefined,
      );
    this.refresh();
  }

  /** A clip's length, rate or size is another one, or the canvas's is. */
  refresh(): void {
    const { app, pixelMs } = this;
    const { height, width } = app.canvas;
    const turnMs =
      pixelMs === null
        ? null
        : pixelMs.still * REAL_LIGHT_CLIP_SHARE.tumble * width * height;
    const motionMs =
      pixelMs === null
        ? null
        : app.motion() === "orbit"
          ? pixelMs.orbit * width * height
          : turnMs;
    const frames = app.realLight()
      ? realLightTimelineFrames(
          app.timeline.all(),
          this.lit,
          app.timelineClip.rate,
        )
      : 0;
    app.show(
      motionMs === null
        ? null
        : realLightClipNote(app.motionClip.frames, motionMs * app.scale() ** 2),
      frames === 0 ? null : realLightClipNote(frames, turnMs),
    );
  }
}

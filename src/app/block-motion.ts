/**
 * The timeline's continuous-motion CLOCK: how far the automatic view
 * motion (the 3D auto-orbit turntable, the 4D rotor tumble) has travelled
 * at a given moment of a continuous-motion block — pure arithmetic, so the
 * live playback and the frame-exact offline export land every frame on the
 * same pose.
 *
 * A block (see `timeline.ts`'s `motionLegKind`) is a contiguous run of
 * flagged keyframes of ONE render mode (Flame or Surface). Its motion starts
 * the moment the block's FIRST step arrives (that step's leg glides to its
 * saved pose classically) and runs through every hold and every inside leg
 * until the last flagged step's hold ends. Each flagged step carries a speed multiplier; during a
 * hold the speed is that step's, and across an inside morph it moves
 * LINEARLY in time from the departing step's speed to the arriving one's.
 *
 * Both motions are linear in DISTANCE — seconds × speed — so the clock
 * reports only that integral, in closed form (a trapezoid per morph, never
 * a per-frame sum): frame rate and dropped frames cannot change the path.
 * The 3D orbit turns `theta` by `-AUTO_ORBIT_RATE × distance`; the 4D
 * tumble composes `four-d-view.ts`'s `tumbleRotor` once with the distance
 * (its two planes commute, so one composition equals any history).
 */
import type { TimelineStep } from "./timeline";

/**
 * Auto-orbit BASE rate for the 3D view: camera theta in rad/s at the
 * default 1× orbit speed (the user's speed slider multiplies it). One
 * revolution every ~52 s — stately, not a spinner — and in the same family
 * as the 4D tumble rates (see `four-d-view.ts`). Applied in the
 * negative-theta direction, matching a slow rightward drag (see
 * OrbitCamera.rotate). Lives here so the explorer's ambient orbit, the
 * motion clip and the timeline block clock read ONE definition.
 */
export const AUTO_ORBIT_RATE = 0.12;

/** How often live playback puts another step of a leg into the render, at most.
 * Each starts the picture over, so a step per frame of the page would never
 * show more than a picture's first moment. */
export const MOTION_BLOCK_LIVE_COMMIT_MS = 150;

/** One stretch of a block's motion: `ms` long, speed moving linearly from
 * `fromSpeed` to `toSpeed` (equal for a hold). */
export interface MotionSegment {
  ms: number;
  fromSpeed: number;
  toSpeed: number;
}

/**
 * The block that starts at step `first` (an `"enter"` leg's arrival) as
 * motion segments: `first`'s hold, then for each following flagged step its
 * morph (speed lerping across it) and its hold. Stops at the first
 * unflagged step, and at the first step of another render mode — the leg
 * into it is a block boundary (`motionLegKind`), so one clock never spans
 * two renderers. Empty when `first` itself is unflagged.
 */
export function blockSegments(
  steps: readonly Pick<
    TimelineStep,
    "morphMs" | "holdMs" | "motionSpeed" | "mode"
  >[],
  first: number,
): MotionSegment[] {
  const segments: MotionSegment[] = [];
  const head = steps[first]?.motionSpeed;
  if (head === undefined) return segments;
  const mode = steps[first].mode;
  segments.push({ ms: steps[first].holdMs, fromSpeed: head, toSpeed: head });
  let previous = head;
  for (let i = first + 1; i < steps.length; i++) {
    const speed = steps[i].motionSpeed;
    if (speed === undefined || steps[i].mode !== mode) break;
    segments.push({
      ms: steps[i].morphMs,
      fromSpeed: previous,
      toSpeed: speed,
    });
    segments.push({ ms: steps[i].holdMs, fromSpeed: speed, toSpeed: speed });
    previous = speed;
  }
  return segments;
}

/**
 * Distance travelled (seconds × speed) `elapsedMs` after the block's motion
 * started. Clamped at both ends: negative time is 0, and time past the last
 * segment holds the block's total (the motion stops with the block).
 */
export function motionDistance(
  segments: readonly MotionSegment[],
  elapsedMs: number,
): number {
  let remaining = Math.max(0, elapsedMs);
  let distance = 0;
  for (const segment of segments) {
    if (remaining <= 0) break;
    const ms = Math.min(remaining, segment.ms);
    // Speed at the end of the covered part of this segment; the covered
    // part's area is the trapezoid between the two speeds.
    const endSpeed =
      segment.ms > 0
        ? segment.fromSpeed +
          (segment.toSpeed - segment.fromSpeed) * (ms / segment.ms)
        : segment.toSpeed;
    distance += ((segment.fromSpeed + endSpeed) / 2) * (ms / 1000);
    remaining -= ms;
  }
  return distance;
}

/** The 3D orbit's theta offset for a travelled distance. */
export function orbitThetaOffset(distance: number): number {
  return -AUTO_ORBIT_RATE * distance;
}

/**
 * What the Surface progress row says while a picture is being drawn: which
 * picture, on which engine, and how far it is. A heavy view can take minutes,
 * and whether it is worth the wait is for the person at the screen to say, so
 * the row tells them all it knows and guesses nothing. No row means that
 * nothing is being drawn, or nothing long enough to tell.
 *
 * The engine is named because a page that quietly drew on the processor once
 * passed for the graphics card a whole day.
 */
import type { SurfaceScene } from "./surface-scene";
import { formatRenderPercent } from "../browser/export-progress";

export interface SurfaceProgressRow {
  label: string;
  pct: number;
  /** After the percentage, which stays the first thing read. */
  detail?: string;
  /** A preview can be skipped: there is a finished picture to skip to. */
  skippable: boolean;
}

/** How far the WebGPU engine is with what it draws. */
export interface SurfaceComputeProgress {
  /** From 0 to 1, for a preview that runs without a time limit. The quick ones
   * are over before anything could be read. */
  preview: number | null;
  /** From 0 to 1, for the finished picture. */
  finished: number | null;
  /** Which of its passes the finished picture is on, from 1. */
  pass: number | null;
  passes: number;
}

/** A finished picture is drawn several times over, a little to the side each
 * time. From the second pass on the row says why the percentage still climbs
 * under a picture that already looks done. */
const passText = (pass: number, passes: number): string | null =>
  pass > 1 ? `antialiasing pass ${String(pass)}/${String(passes)}` : null;

/** The row of a session on WebGPU. */
export function surfaceComputeRow(
  { preview, finished, pass, passes }: SurfaceComputeProgress,
  { software, realLight }: { software: boolean; realLight: boolean },
): SurfaceProgressRow | null {
  // A finished picture that is being called off may still report for a moment;
  // the preview is the one that runs.
  const fraction = preview ?? finished;
  if (fraction === null) return null;
  // Real light counts its own steps, so there it is named instead of a pass.
  const detail =
    preview !== null
      ? null
      : realLight
        ? "real light"
        : passText(pass ?? 1, passes);
  return {
    label: `${preview !== null ? "Preview" : "Full detail"} · ${
      software ? "WebGPU (software)" : "WebGPU"
    }`,
    ...(detail === null ? {} : { detail }),
    pct: formatRenderPercent(fraction),
    skippable: preview !== null,
  };
}

/** The same for Glass, whose row holds a text and a fraction. */
export function glassComputeProgress(
  { preview, finished }: SurfaceComputeProgress,
  settled: boolean,
): { text: string; fraction: number } {
  const fraction = preview ?? finished;
  if (fraction === null) {
    return { text: settled ? "" : "Preparing Glass…", fraction: 0 };
  }
  const what = preview !== null ? "Preview" : "Full detail";
  return {
    text: `${what} · WebGPU ${formatRenderPercent(fraction)}%`,
    fraction,
  };
}

/** The row of a session on WebGL. `why` it is not on WebGPU comes before the
 * pass that it is on. */
export function surfaceWebglRow(
  progress: ReturnType<SurfaceScene["surfaceRenderProgress"]>,
  why: string | null,
): SurfaceProgressRow | null {
  if (progress === null) return null;
  const preview = progress.phase === "preview";
  const detail = [
    why,
    preview ? null : passText(progress.sample, progress.samples),
  ]
    .filter((text) => text !== null)
    .join(" · ");
  return {
    label: `${preview ? "Preview" : "Full detail"} · WebGL`,
    ...(detail === "" ? {} : { detail }),
    pct: formatRenderPercent(progress.fraction),
    skippable: preview,
  };
}

/**
 * Publication: what a frame's readbacks become for the caller — a partial
 * picture while it develops, then the finished, deferred or joint sample.
 * Command encoding is not here.
 */

import type { SurfaceComputeFrameBuffers } from "./surface-compute-frame-buffers";
import type { SurfaceComputeReadback } from "./surface-compute-readback";
import {
  encodeSurfaceComputeHdr,
  NO_PIXELS,
  surfaceComputeLightingVisibility,
} from "./surface-compute-samples";
import type { SurfaceDispatchSchedule } from "./surface-compute-schedule";
import type { newTransportTally } from "./surface-compute-transport";
import type {
  JointTransportJob,
  SurfaceComputeFrame,
  SurfaceComputeFrameOptions,
  SurfaceComputeSample,
} from "./surface-compute-types";

/** One readback's color and layer bytes as a picture. `lighting` color is
 * linear radiance, kept, and encoded unless the caller wants light alone. */
export function decodeSurfaceComputeReadback(
  colorBytes: ArrayBuffer,
  layerBytes: ArrayBuffer,
  lighting: boolean,
  lightOnly: boolean | undefined,
) {
  const light = lighting ? new Float32Array(colorBytes) : undefined;
  const pixels = !light
    ? new Uint8Array(colorBytes)
    : lightOnly
      ? NO_PIXELS
      : encodeSurfaceComputeHdr(light);
  return { light, pixels, layers: new Uint8Array(layerBytes) };
}

/** What the progressive presents of one frame read and go to. */
export interface SurfaceComputePresentation {
  readback: SurfaceComputeReadback;
  buffers: Pick<
    SurfaceComputeFrameBuffers,
    "color" | "stagingColor" | "layer" | "stagingLayer"
  >;
  rays: number;
  colorBytes: number;
  lighting: boolean;
  lightOnly: boolean | undefined;
  /** The caller's progress sink; absent presents nothing. */
  sink: SurfaceComputeFrameOptions["onProgress"];
  schedule: SurfaceDispatchSchedule;
  /** Rays' worth of work done so far. */
  progress: () => number;
  cancelled: () => boolean;
  trace: (line: string) => void;
}

/** Progress presents fire BETWEEN bounded pieces of work — march
 * slices and shade batches alike — never only at iteration ends: a
 * full-depth shade drain can grind for minutes, and the whole point
 * of progressive presents is that the screen develops through it.
 * `doneOverride` — the optical transport lane's own tally: the march
 * and shade queues are empty there, so the formula would read
 * complete while the replay passes still have pending rays; the
 * lane reports rays-minus-pending instead. */
export function surfaceComputePresenter(frame: SurfaceComputePresentation) {
  return async (
    doneOverride?: number,
    sink = frame.sink,
    total = frame.rays,
  ): Promise<boolean> => {
    const { schedule, buffers, rays } = frame;
    if (!sink) return true;
    if (!schedule.presentDue(performance.now())) return true;
    // The present's whole span is the cost the share cap prices —
    // readback, encode and the sink's upload — so it starts at the
    // decision, not at the readback.
    const presentStart = performance.now();
    frame.trace("present readback BEGIN");
    const [partialBytes, partialLayerBytes] = await frame.readback.frame(
      buffers.color,
      buffers.stagingColor,
      buffers.layer,
      buffers.stagingLayer,
      rays * 4,
      frame.colorBytes,
    );
    const partial = decodeSurfaceComputeReadback(
      partialBytes,
      partialLayerBytes,
      frame.lighting,
      frame.lightOnly,
    );
    frame.trace("present readback END");
    if (frame.cancelled()) {
      return false;
    }
    // March credit accrues per consumed step, shade credit on shaded
    // pixels — surfaceComputeProgressDone owns the formula and the
    // monotonicity argument.
    sink(
      partial.pixels,
      partial.layers,
      doneOverride ?? frame.progress(),
      total,
      partial.light,
    );
    schedule.presented(presentStart, performance.now());
    return !frame.cancelled();
  };
}

/** What a frame's march and shade left to report. */
export interface SurfaceComputeSampleTally {
  width: number;
  height: number;
  /** `performance.now()` at the frame's start. */
  wallStart: number;
  /** The schedule's GPU time as the march and shade left it. */
  gpuMs: number;
  marchGpuMs: number;
  shadeGpuMs: number;
  passes: number;
  truncated: boolean;
  counts: SurfaceComputeFrame["counts"];
  exhaustedIndices: SurfaceComputeSample["exhaustedIndices"];
}

// The tally is kept as rays LEAVE the active list, so it needs no
// final pass over the ray states (there is none to read). ACTIVE is
// what is left over — rays a budget cut stranded mid-march, rays no
// sweep ever classified, and (unreachably) any status outside the
// vocabulary, which is exactly what the whole-buffer scan used to
// count as active.
export function surfaceComputeActiveRays(
  counts: SurfaceComputeFrame["counts"],
  rays: number,
): number {
  return rays - counts.hit - counts.miss - counts.exhausted - counts.plane;
}

function sampleBase(tally: SurfaceComputeSampleTally) {
  const { width, height, wallStart, passes, truncated, counts } = tally;
  return {
    width,
    height,
    wallMs: performance.now() - wallStart,
    gpuMs: tally.gpuMs,
    marchMs: tally.marchGpuMs,
    shadeMs: tally.shadeGpuMs,
    passes,
    truncated,
    counts,
    exhaustedIndices: tally.exhaustedIndices,
  };
}

/** A joint sample whose march is done and whose color waits on the last
 * sample's transport pool. */
export function surfaceComputeDeferredSample(
  tally: SurfaceComputeSampleTally,
): SurfaceComputeSample {
  return {
    pixels: new Uint8Array(0),
    layers: new Uint8Array(0),
    deferred: true,
    ...sampleBase(tally),
    transport: {
      resolved: 0,
      unresolved: 0,
      invalid: 0,
      passes: 0,
      batchMs: [],
      continuationChunks: 0,
    },
  };
}

/** A frame's own finished sample. */
export function surfaceComputeFinishedSample(
  tally: SurfaceComputeSampleTally,
  picture: ReturnType<typeof decodeSurfaceComputeReadback>,
  extra: {
    /** The optical transport's records, when the caller asked for them. */
    transportState?: Uint32Array;
    /** The frame's transport tally; absent on a session without optics. */
    transport?: ReturnType<typeof newTransportTally>;
    /** Traces continue across submissions, so their chunks are counted. */
    continuation: boolean;
  },
): SurfaceComputeSample {
  const { pixels, layers, light } = picture;
  const { transport, transportState } = extra;
  return {
    pixels,
    layers,
    ...(light
      ? {
          light,
          lightingVisibility: surfaceComputeLightingVisibility(light),
        }
      : {}),
    ...sampleBase(tally),
    ...(transportState ? { transportState } : {}),
    ...(transport
      ? {
          transport: {
            resolved: transport.resolved,
            unresolved: transport.unresolved,
            invalid: transport.invalid,
            skipped: transport.skipped,
            passes: transport.passes,
            batchMs: transport.batchMs,
            ...(extra.continuation
              ? { continuationChunks: transport.continuationChunks }
              : {}),
            ...(transport.tailCut ? { tailCut: transport.tailCut } : {}),
          },
        }
      : {}),
  };
}

/** An earlier joint sample, completed from its arena and its tally once the
 * last sample's pool has run. */
export function surfaceComputeJointSample(
  frame: SurfaceComputeSample,
  pixelBytes: ArrayBuffer,
  layerBytes: ArrayBuffer,
  tally: JointTransportJob["tallies"][number],
): SurfaceComputeSample {
  const { deferred: _deferred, ...rest } = frame;
  return {
    ...rest,
    pixels: new Uint8Array(pixelBytes),
    layers: new Uint8Array(layerBytes),
    transport: {
      ...(frame.transport ?? { batchMs: [] }),
      resolved: tally.resolved,
      unresolved: tally.unresolved,
      invalid: tally.invalid,
      passes: tally.passes,
    },
  };
}

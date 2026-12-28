/**
 * One supersampled job: the passes it traces, how each finished pass folds
 * into the mean, and what the caller sees of it. No GPU here; the renderer
 * traces the passes and stops asking when it is superseded.
 */

import {
  SURFACE_BYTE_TO_LIGHT,
  surfaceMeanLight,
} from "../fractal/surface-exposure";
import type { SurfaceOpacityState } from "../fractal/surface-opacity";
import { surfaceComputeJointArenaBytes } from "./surface-compute-raster";
import {
  encodeLinearMean,
  encodeSurfaceComputeLayerMean,
  foldSurfaceComputeLayerSample,
  NO_PIXELS,
  subPixelSample,
} from "./surface-compute-samples";
import type {
  JointTransportJob,
  SurfaceComputeFrame,
  SurfaceComputeFrameOptions,
  SurfaceComputeFrameSpec,
  SurfaceComputeSample,
} from "./surface-compute-types";

/** A renderer's accumulators, zero-filled per job and kept while the raster
 * holds. */
export class SurfaceComputeSampleStore {
  private accum: Float32Array | null = null;
  private layerAccum: Float32Array | null = null;
  private coc: Uint8Array | null = null;

  take(rays: number) {
    return {
      accum:
        this.accum?.length === rays * 3
          ? this.accum.fill(0)
          : (this.accum = new Float32Array(rays * 3)),
      layerAccum:
        this.layerAccum?.length === rays * 3
          ? this.layerAccum.fill(0)
          : (this.layerAccum = new Float32Array(rays * 3)),
      frontmostCoc:
        this.coc?.length === rays
          ? this.coc.fill(255)
          : (this.coc = new Uint8Array(rays).fill(255)),
    };
  }
}

/**
 * One supersampling job: {@link samples} passes at {@link subPixelSample}
 * offsets, averaged in LINEAR light. (A job of one pass is never built: the
 * renderer traces that frame itself, call for call.)
 *
 * AVERAGING IS LINEAR, NOT sRGB. Both tracers finish with the
 * `pow(lit, 1/2.2)` encode (surface-material.ts's shade path, mirrored
 * in the WGSL), so the bytes coming back are gamma-encoded; averaging
 * them directly is the classic edge-darkening antialiasing bug. Decode
 * through a 256-entry table (exact, free), accumulate, re-encode once
 * per completed sample.
 *
 * A SUPERSEDED JOB KEEPS WHAT IT FINISHED. The renderer's frame resolves null
 * the moment its token moves, so a camera nudge mid-refinement returns the
 * mean of the samples already taken rather than throwing them away —
 * and sample 0 alone is exactly the frame this renderer produced before
 * supersampling, so the caller can never end up with less than it used
 * to get. A TRUNCATED sample (a wall budget cut mid-pass) ends the
 * refinement too: its unresolved pixels still carry the frame seed's
 * uncovered backdrop, so folding it in would dilute the mean with
 * pixels that were never traced.
 *
 * FADED MAPS RIDE THE SAME PASSES (`surface-opacity.ts`). With several
 * opacity states a job is whole ROUNDS, each tracing every state once, and
 * its mean weighs each pass by its state's share. Two rules change. No
 * mean exists until a round is complete, so nothing is presented or
 * returned before the first one. And the first round always runs to its
 * end under a shared wall budget, reporting `truncated` if any of it was
 * cut, because half a round is a picture with the piece wrongly solid or
 * wrongly gone.
 */
export class SurfaceComputeSampleJob {
  private readonly states: readonly SurfaceOpacityState[];
  private readonly faded: boolean;
  private readonly rays: number;
  /** Passes of the whole job: every state the same number of times. */
  readonly samples: number;
  private readonly opts: SurfaceComputeFrameOptions;
  private readonly lighting: boolean;
  private readonly accum: Float32Array;
  private readonly layerAccum: Float32Array;
  private readonly frontmostCoc: Uint8Array;
  /** When the job began, for sharing a wall budget among its passes. */
  private readonly start: number;
  private taken = 0;
  private out: SurfaceComputeFrame | null = null;
  private wallMs = 0;
  private gpuMs = 0;
  private lightingExhausted = 0;
  private lightingInvalid = 0;
  /** The lit job's mean light, rewritten by each completed pass. */
  private meanLight: Float32Array | null = null;
  /** A faded job's first frame, the one hiding the least: the census the
   * job reports. */
  private census: SurfaceComputeSample | null = null;
  private cut = false;

  constructor(job: {
    states: readonly SurfaceOpacityState[];
    rays: number;
    samples: number;
    opts: SurfaceComputeFrameOptions;
    lighting: boolean;
    store: SurfaceComputeSampleStore;
  }) {
    this.states = job.states;
    this.faded = job.states.length > 1;
    this.rays = job.rays;
    this.samples = job.samples;
    this.opts = job.opts;
    this.lighting = job.lighting;
    const { accum, layerAccum, frontmostCoc } = job.store.take(job.rays);
    this.accum = accum;
    this.layerAccum = layerAccum;
    this.frontmostCoc = frontmostCoc;
    this.start = performance.now();
  }

  /** The mean so far, or the first pass untouched; null before the first
   * completed round. */
  get result(): SurfaceComputeFrame | null {
    return this.out;
  }

  /** The options pass `s` is traced under: its share of a wall budget, and
   * what of its progress reaches the caller. */
  passOptions(s: number): SurfaceComputeFrameOptions {
    const { states, faded, samples, opts, start: jobStart } = this;
    const firstRoundLeft = faded ? states.length - s : 0;
    return {
      ...opts,
      ...(opts.budgetMs !== undefined && firstRoundLeft > 0
        ? {
            budgetMs: Math.max(
              0,
              (opts.budgetMs - (performance.now() - jobStart)) / firstRoundLeft,
            ),
          }
        : {}),
      // Sample 0 presents its partials exactly as a single-sample
      // frame does — the image has to develop the way it always has —
      // and its ray tallies are stretched over the whole job so the
      // progress row stays monotone across every sample. Later samples
      // present only their finished mean: a partial pass would repaint
      // aliased pixels over the smoothed ones and read as the render
      // getting worse. (A joint job's pool presents sample 0's arena
      // through its own sink.)
      // A faded job's first round has no picture to develop, so its
      // passes report their coverage alone.
      onProgress: !opts.onProgress
        ? undefined
        : firstRoundLeft > 0
          ? (_pixels, _layers, done, total) => {
              opts.onHeldProgress?.(s * total + done, total * samples);
            }
          : s === 0
            ? (pixels, layers, done, total, light) => {
                opts.onProgress?.(pixels, layers, done, total * samples, light);
              }
            : undefined,
    };
  }

  /** Fold one completed sample into the job; false ends the job. */
  take(frame: SurfaceComputeSample, s: number): boolean {
    const {
      states,
      faded,
      rays,
      samples,
      opts,
      accum,
      layerAccum,
      frontmostCoc,
    } = this;
    const state = states[s % states.length];
    const firstRound = s < states.length;
    if (!frame.truncated) opts.onSample?.(frame, s);
    this.wallMs += frame.wallMs;
    this.gpuMs += frame.gpuMs;
    if (s > 0 && frame.truncated && !(faded && firstRound)) return false;
    this.lightingExhausted += frame.lightingVisibility?.exhausted ?? 0;
    this.lightingInvalid += frame.lightingVisibility?.invalid ?? 0;
    const px = frame.pixels;
    const layers = frame.layers;
    const light = frame.light;
    for (let i = 0, p = 0, a = 0; i < rays; i++, p += 4, a += 3) {
      accum[a] += state.weight * (light?.[p] ?? SURFACE_BYTE_TO_LIGHT[px[p]]);
      accum[a + 1] +=
        state.weight * (light?.[p + 1] ?? SURFACE_BYTE_TO_LIGHT[px[p + 1]]);
      accum[a + 2] +=
        state.weight * (light?.[p + 2] ?? SURFACE_BYTE_TO_LIGHT[px[p + 2]]);
    }
    foldSurfaceComputeLayerSample(
      layerAccum,
      frontmostCoc,
      layers,
      state.weight,
      state.leads,
    );
    if (faded) {
      this.census ??= frame;
      this.cut ||= frame.truncated;
      if ((s + 1) % states.length !== 0) {
        if (firstRound) opts.onHeldProgress?.((s + 1) * rays, samples * rays);
        return true;
      }
    }
    // Passes for an ordinary job, completed rounds for a faded one: what
    // the weights summed so far come to.
    const taken = ++this.taken;
    if (s === 0) {
      // Pass 0 IS the pre-supersampling frame — hand it back untouched
      // (its own frame already presented its partials), so a job
      // superseded here delivers exactly what this
      // renderer delivered before supersampling existed.
      this.out = { ...frame, wallMs: this.wallMs, gpuMs: this.gpuMs };
    } else {
      if (light)
        this.meanLight = surfaceMeanLight(accum, 1 / taken, this.meanLight);
      const { meanLight } = this;
      const mean =
        light && opts.lightOnly
          ? NO_PIXELS
          : encodeLinearMean(accum, taken, px);
      const layerMean = encodeSurfaceComputeLayerMean(
        layerAccum,
        taken,
        frontmostCoc,
      );
      this.out = {
        ...(this.census ?? frame),
        pixels: mean,
        ...(meanLight ? { light: meanLight } : {}),
        layers: layerMean,
        wallMs: this.wallMs,
        gpuMs: this.gpuMs,
        truncated: this.cut || frame.truncated,
        ...(faded ? { opacityStates: states.length } : {}),
      };
      // The completed mean is what later samples present; their in-flight
      // prefill remains deliberately uncovered background.
      opts.onProgress?.(
        mean,
        layerMean,
        (s + 1) * rays,
        samples * rays,
        meanLight ?? undefined,
      );
    }
    if (this.out && this.lighting)
      this.out.lightingVisibility = {
        exhausted: this.lightingExhausted,
        invalid: this.lightingInvalid,
      };
    return !frame.truncated && !this.cut;
  }
}

/**
 * The joint pool for a supersampled frame, or undefined for one pool
 * per sample. Joint only where it is a schedule and nothing else: an
 * adaptive sphere-inversion glass session, unlit (the arenas carry RGBA8
 * color), unbudgeted (a budget cut would strand every sample at once,
 * where one sample at a time keeps the finished ones), no diagnostic
 * record readback, and every sample's arena inside
 * {@link SURFACE_COMPUTE_JOINT_ARENA_BYTES}, the device's binding limit
 * and the pool word's ray field.
 */
export function surfaceComputeJointJob(
  spec: Pick<SurfaceComputeFrameSpec, "width" | "height">,
  opts: SurfaceComputeFrameOptions,
  samples: number,
  session: {
    adaptiveSchedule: boolean;
    lighting: boolean;
    limits: Parameters<typeof surfaceComputeJointArenaBytes>[2];
  },
): JointTransportJob | undefined {
  if (
    !session.adaptiveSchedule ||
    session.lighting ||
    Number.isFinite(opts.budgetMs ?? Infinity) ||
    opts.endTail ||
    opts.transportReadback ||
    surfaceComputeJointArenaBytes(
      spec.width * spec.height,
      samples,
      session.limits,
    ) === 0
  )
    return undefined;
  const onProgress = opts.onProgress;
  return {
    slots: samples,
    jitters: Array.from({ length: samples }, (_, s) => subPixelSample(s)),
    words: [],
    tallies: Array.from({ length: samples }, () => ({
      resolved: 0,
      unresolved: 0,
      invalid: 0,
      passes: 0,
      failures: new Map<string, number>(),
    })),
    ...(onProgress ? { onProgress } : {}),
  };
}

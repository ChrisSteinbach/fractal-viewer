/**
 * The seam between a Flame worker session and the engine that accumulates:
 * {@link FlameAccumBackend}, the requests a WebGPU factory is handed, the
 * failure classes it may throw, and the two CPU engines. Which engine runs is
 * `flame-backend-selection.ts`'s decision; this module holds no session state.
 */
import type { accumulateFlame, FlameBalloonEcho } from "../fractal/flame";
import type { DensityEstimatorParams } from "../fractal/flame-adaptive";
import type { FlameHistogram } from "../fractal/flame-histogram";
import type { Mat4, Vec3 } from "../fractal/vec";
import type { PreparedChaosGame } from "../fractal/chaos-game-prepare";
import type { PreparedChaosGame4 } from "../fractal/chaos-game-prepare-4d";
import { accumulateFlame4 } from "../fractal/flame-4d";
import type { FourDRenderColor } from "../fractal/color";
import type { FourDView, RotorProjection4 } from "../fractal/project4";
import type { PaletteSpec } from "../fractal/palette";
import type { Rng } from "../fractal/rng";
import type { PointTilingPlan } from "../fractal/point-tiling-plan";
import type {
  DepthLift,
  HybridSchedule,
  SymmetryPlane,
  Transform,
  Transform4,
} from "../fractal/types";

/** Fixed reconstruction-filter radius (display pixels) `downsampleFlame` blurs
 * PROGRESSIVE (not-yet-finished) frames with in `runChunk` — see its doc for
 * why fixed rather than density-adaptive. The finished frame instead gets
 * `adaptiveDownsampleFlame`, which has no equivalent fixed-radius
 * constant since its whole point is a radius computed per cell. Exported
 * so `GpuBackendRequest`'s `progressiveFilterRadius` and the
 * gpu-bench agreement harness both read the SAME value rather than each
 * re-declaring their own copy that could silently drift from this one. */
export const FLAME_FILTER_RADIUS = 0.4;

export function describeError(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/**
 * A GPU backend-factory failure caused by the ACCUMULATION SIZE — the
 * histogram (or its staging twin) exceeds a device limit, or its allocation
 * was refused by the browser's allocator (a scoped out-of-memory error at
 * create time). Thrown by `flame-gpu-backend.ts`'s factories; defined HERE,
 * next to the seam those factories implement, so the session can classify
 * failures by `instanceof` without importing the WebGPU-touching module
 * (which imports this one — the classes living there would be a cycle).
 *
 * The session treats this class as RETRYABLE AT A SMALLER SIZE (the
 * supersample ladder): the same GPU that refuses a `w*ss × h*ss` histogram
 * almost always accepts `ss-1` — measured ceilings sit far below reported
 * limits and even move run-to-run with memory pressure, so "this size
 * failed" carries no information about smaller sizes.
 */
export class FlameGpuSizeError extends Error {}

/**
 * WebGPU is not usable in the calling CONTEXT at all: `navigator.gpu` is
 * missing or `requestAdapter()` returned null. Same placement rationale as
 * {@link FlameGpuSizeError}. The session treats this as permanent for the
 * session (no size would help) and reports it as `reason: "no-webgpu"` on
 * the `gpuUnavailable` event.
 */
export class FlameGpuUnavailableError extends Error {}

/**
 * A GPU backend's adaptive-display pass stopped because its `onBand`
 * callback answered "superseded" — the session must DROP it silently,
 * never fall back to the CPU job: a newer pass (or a resumed accumulation)
 * already owns the display slot and the frame, and re-running the CPU job
 * here would fight it. Defined next to the seam that documents the
 * contract, like the two GPU error classes above.
 */
export class FlameGpuAdaptiveAbortError extends Error {}

/**
 * One accumulation run's engine — the seam a WebGPU accumulator
 * (`flame-gpu.ts`) plugs into alongside the CPU implementation below. The
 * session (`FlameWorkerSession.runChunk`) drives whichever backend is current in chunks and
 * snapshots it on the redisplay cadence; nothing outside this interface
 * (and `FlameBackendSelection.createBackend`, which chooses an implementation) knows which engine
 * is actually running.
 *
 * `accumulate`/`snapshot` return a plain value OR a `Promise` of one quite
 * deliberately, not always a `Promise` — see `runChunk`'s `isPromiseLike`
 * guard. The CPU backend below returns synchronously, and `runChunk` only
 * evaluates an `await` when the returned value is ACTUALLY a promise, so a
 * CPU-only accumulation never yields to the microtask queue: it runs one
 * chunk start-to-finish (accumulate, maybe snapshot, maybe schedule the
 * next chunk) in the same synchronous stretch it always has, which is what
 * keeps it byte-identical to before this seam existed and keeps it
 * drivable by a plain synchronous `while` loop (see
 * flame-worker-core.test.ts's `stepScheduler`).
 */
export interface FlameAccumBackend {
  readonly kind: "cpu" | "gpu";
  /**
   * Advance ~`iterations` more steps; returns (or resolves to) the count
   * ACTUALLY retired. The CPU backend retires exactly `iterations`; a GPU
   * backend may retire more (rounding up to its dispatch granularity) but
   * never less — `runChunk` accumulates whatever comes back into
   * `iterationsDone`, so a render can finish slightly ABOVE its budget.
   * May throw/reject; the session owns recovery (see `runChunk`'s catch).
   */
  accumulate(iterations: number): number | Promise<number>;
  /**
   * Everything accumulated so far, as a {@link FlameHistogram}. The CPU
   * backend returns its live accumulator object — the exact same object
   * every call, zero conversion cost. A GPU backend reads its device buffers
   * back and converts them into one. Called only on the redisplay cadence
   * (`runChunk`'s `due` branch) or once more at finish — never per chunk —
   * since a GPU readback is comparatively expensive. May throw/reject (a GPU
   * readback can fail on its own — e.g. a device lost between a successful
   * `accumulate` and this call — independently of `accumulate` ever
   * failing); the session owns recovery, with the same GPU-fallback/CPU-
   * error shape as `accumulate`'s (see `runChunk`'s `due` branch).
   */
  snapshot(): FlameHistogram | Promise<FlameHistogram>;
  /**
   * OPTIONAL: a progressive-display-resolution downsample WITHOUT a
   * full-histogram readback — a GPU backend runs its downsample compute
   * kernel over the resident accumulation buffer and reads back only a
   * `displayWidth x displayHeight` histogram, instead of `snapshot()`'s full
   * `width x height` one followed by a CPU `downsampleFlame` pass. Display
   * dimensions and filter radius are baked in at backend-creation time (see
   * `GpuBackendRequest`'s `displayWidth`/`displayHeight`/
   * `progressiveFilterRadius`); the caller passes an `out` histogram with
   * EXACTLY those dimensions (one of `runChunk`'s `displaySlots`), and every
   * bucket is unconditionally overwritten (the same dirty-reuse contract as
   * `downsampleFlame`'s own `out`). The CPU backend does NOT implement this
   * — its live accumulator IS already display-cheap to downsample on the
   * main-thread-adjacent worker, so there is no readback to avoid. When
   * present, `runChunk`'s due branch prefers this over `snapshot()` for every
   * NOT-yet-finished redisplay tick; the finished frame always calls
   * `snapshot()` regardless (see that method's doc and `runChunk`'s own).
   */
  snapshotDisplay?(
    out: FlameHistogram,
  ): FlameHistogram | Promise<FlameHistogram>;
  /**
   * OPTIONAL: the finished-frame adaptive density-estimate pass, run on the
   * device over the RESIDENT accumulation histogram instead of the CPU
   * job `createAdaptiveDownsampleJob`. A GPU backend implements this (the
   * CPU backend does NOT — its live accumulator is already display-cheap to
   * process locally, and `flame-adaptive.ts`'s banded job is both the oracle and the
   * fallback); `FlameWorkerDisplay` prefers it whenever it exists and
   * falls back to the CPU job — into the SAME `out` slot — on any non-abort
   * throw or rejection, so a GPU failure can never leave a half-written
   * display.
   *
   * `out` is a display-slot histogram at the backend's own
   * `displayWidth`/`displayHeight`, unconditionally overwritten exactly like
   * `snapshotDisplay`'s; `hist` is the full-resolution snapshot the caller
   * already holds (the class mapping is resolved from it CPU-side — see
   * `flame-gpu.ts`'s adaptive section). `params` are the LIVE estimator
   * params, re-read per call: this is the pass a finished-frame estimator
   * edit re-runs.
   *
   * `onBand(done, total)` is called after every completed row band with
   * cumulative whole-number work units (`adaptiveGatherWork` over each
   * cell's full in-bounds footprint) and the pass's fixed total; returning
   * `false` makes the backend throw {@link FlameGpuAdaptiveAbortError} and
   * leave `out` untouched — the session's supersession check between bands,
   * which is what lets a live edit or an accumulation restart abandon an
   * in-flight pass cleanly.
   */
  adaptiveDisplay?(
    hist: FlameHistogram,
    params: DensityEstimatorParams,
    out: FlameHistogram,
    onBand?: (done: number, total: number) => boolean,
  ): FlameHistogram | Promise<FlameHistogram>;
  /** Release any resources this backend holds (GPU buffers/pipelines). A
   * no-op for the CPU backend. Idempotent — safe to call more than once
   * (e.g. a generation hand-off destroying an already-orphaned backend). */
  destroy(): void;
  /** Adapter/device label the backend factory discovered (e.g. a
   * `GPUAdapterInfo` description) — surfaced verbatim in the `"backend"`
   * event for the UI to display. `undefined` for the CPU backend, and for
   * any GPU backend that has no better label to offer. */
  readonly adapterLabel?: string;
  /**
   * True when this GPU backend runs on a FALLBACK (software) adapter —
   * SwiftShader-class, not real hardware. Chrome hands exactly that out
   * right after a GPU-process crash (measured: the crashed
   * hardware gets blocklisted for a while and `requestAdapter()` silently
   * succeeds with `google/swiftshader`), so the session's device-loss retry
   * checks this to avoid trading a hardware backend for a 10-100x slower
   * software one without saying so. Absent/`undefined` on the CPU backend.
   */
  readonly software?: boolean;
}

/**
 * Everything a `createGpuBackend` factory needs to stand up one
 * accumulation's worth of GPU state — the GPU counterpart of the fields the
 * CPU backend reads off the session directly (it doesn't need a request
 * object; it closes over the session's own fields instead, since it never
 * crosses an async boundary before its first use).
 */
export interface GpuBackendRequest {
  /** The raw (un-rotated, un-symmetried) transform list — see
   * `FlameWorkerSession.baseTransforms`. */
  transforms: Transform[];
  finalTransform: Transform | null;
  /** Kaleidoscope symmetry — see `chaos-game-prepare.ts`'s `prepareChaosGame`. */
  order: number;
  plane: SymmetryPlane;
  /** The rotated copies' crossfade strength (`SymmetryParams.blend`),
   * absent for the full kaleidoscope — the same value the CPU oracle's
   * prepare received. */
  blend?: number;
  /** Structural-coloring palette; `"legacy"` = per-transform hue, and it
   * may also be a self-contained `CustomPalette` payload. */
  palette: PaletteSpec;
  projection: Mat4;
  /** Same optional echo object the CPU accumulator receives. */
  echo?: FlameBalloonEcho;
  /** Independent balloon LUT, or absent for exact primary-color inherit. */
  echoColorLUT?: Float32Array;
  /** The scheduled-hybrid post-word block the session retained from its
   * start command — `packGpuSystem` appends B's affine slots and the kernel
   * runs the plot-time post-word; absent/`null` is byte-identical. */
  schedule?: HybridSchedule | null;
  /** The session's depth lift (`depth-lift.ts`), shared with the CPU
   * oracle's `prepareChaosGame`. Absent/null is the classic path. */
  depthLift?: DepthLift | null;
  /** Worker-resolved point-space tiling plan for this accumulation. `null`/
   * absent preserves the historical one-attractor kernel path. */
  pointTilingPlan?: PointTilingPlan | null;
  /** ACCUMULATION resolution (display size x effective supersample) — NOT
   * the display resolution `start.width`/`height` carry. */
  width: number;
  height: number;
  /**
   * Deterministic per-restart seed, drawn from the session's own (already
   * `start`-seeded) `Rng` at backend-creation time — so it is fully
   * determined by the `start` command's seed, yet distinct for every
   * restart within the session, mirroring how the CPU path's continuing
   * `rng` instance makes each restart's orbit stream distinct too.
   */
  seed: number;
  /**
   * DISPLAY resolution (the session's fixed `width`/`height` — NOT
   * `width`/`height` above, which are the accumulation size) and the fixed
   * reconstruction-filter radius progressive redisplays blur with — sizes
   * and parameterizes a `snapshotDisplay`-capable backend's downsample
   * pipeline at creation time, once per accumulation.
   */
  displayWidth: number;
  displayHeight: number;
  progressiveFilterRadius: number;
}

/**
 * Everything a `createGpuBackend4` factory needs to stand up one 4D
 * accumulation's worth of GPU state — the 4D twin of
 * {@link GpuBackendRequest}, carrying exactly what `flame-gpu-4d.ts`'s
 * packers consume. `projection`, `view`, and `color` are the SAME objects
 * the CPU oracle (`accumulateFlame4`, via `Cpu4DFlameBackend`) takes, so
 * the two engines cannot disagree on what is being rendered. There is no
 * `palette`: its dispatch is already resolved into `color` by the session's
 * own `buildFourDColor`.
 */
export interface GpuBackendRequest4 {
  /** The raw (un-rotated, un-symmetried) 4D transform set — see
   * `FlameWorkerSession.baseTransforms4`. */
  transforms4: Transform4[];
  finalTransform4: Transform4 | null;
  /** Kaleidoscope symmetry — see `chaos-game-prepare-4d.ts`'s
   * `prepareChaosGame4`. Flattened exactly like {@link GpuBackendRequest}'s
   * `order`/`plane`, plus the `twist` only a 4D rotation can carry. */
  order: number;
  plane: SymmetryPlane;
  twist: number;
  /** See {@link GpuBackendRequest}'s own `blend`. */
  blend?: number;
  /** The 20-coefficient composed rotor+camera affine (`project4.ts`'s
   * `composeFlameProjection4`), row-major 4x5 — the same array
   * `accumulateFlame4` takes. */
  projection: Float64Array;
  /** Separate reduction and camera maps needed for project-then-invert. */
  rotorProjection?: RotorProjection4;
  cameraProjection?: Mat4;
  /** Same optional echo object the CPU 4D accumulator receives. */
  echo?: FlameBalloonEcho;
  /** Independent balloon LUT, or absent for exact primary-color inherit. */
  echoColorLUT?: Float32Array;
  /** The scheduled-hybrid post-word block, in the DOCUMENT's flat 3D form —
   * `packGpuSystem4` lifts it exactly as `prepareSchedule4` lifts the CPU
   * oracle's; absent/`null` is byte-identical. */
  schedule?: HybridSchedule | null;
  /** The session's depth lift (`depth-lift.ts`), both amounts — shared
   * with the CPU oracle's `prepareChaosGame4`. */
  depthLift?: DepthLift | null;
  /** Worker-resolved 4D point-space tiling plan. `null`/absent preserves the
   * historical one-attractor kernel path. */
  pointTilingPlan?: PointTilingPlan | null;
  /** The current accumulation's 4D view (signed-w normalization + soft slice) — see
   * `project4.ts`'s `FourDView`. */
  view: FourDView;
  /** The session's built {@link FourDRenderColor} — see `buildFourDColor`. */
  color: FourDRenderColor;
  /** ACCUMULATION resolution (display size x effective supersample). */
  width: number;
  height: number;
  /** Deterministic per-restart seed — same contract as
   * {@link GpuBackendRequest.seed}. */
  seed: number;
  /** Display resolution + progressive filter radius — same contract
   * as {@link GpuBackendRequest}'s fields of the same names. */
  displayWidth: number;
  displayHeight: number;
  progressiveFilterRadius: number;
}

/**
 * Resolves `value` immediately if it is already a plain value, or `await`s
 * it if it is genuinely a promise — see {@link FlameAccumBackend}'s doc for
 * why this distinction (rather than an unconditional `await`) is load-
 * bearing: an `async` function's `await` ALWAYS defers to the microtask
 * queue, even for a non-thenable operand, so unconditionally writing `await
 * backend.accumulate(n)` would make every CPU chunk yield once — breaking a
 * synchronous `while` loop's ability to drive a render to completion (its
 * next iteration would find nothing queued yet, since the scheduled
 * continuation is still sitting in the microtask queue). Guarding the
 * `await` so it is only ever textually evaluated for an actual thenable
 * keeps a CPU-only `runChunk` fully synchronous end-to-end, exactly as
 * before this backend seam existed.
 */
export function isPromiseLike<T>(value: T | Promise<T>): value is Promise<T> {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as Promise<T>).then === "function"
  );
}

/**
 * The CPU accumulation backend: wraps today's exact `accumulateFlame` call
 * behind {@link FlameAccumBackend} so the session can drive either engine
 * through one seam. Holds the one thing that makes a chunked render
 * resumable — its own {@link FlameHistogram}, `null` until the first
 * `accumulate` call — plus everything `accumulateFlame` needs that doesn't
 * change chunk to chunk (the prepared geometry, camera, dimensions,
 * palette/colorLUT, and the session's SHARED `Rng` instance: threading the
 * very same live `rng` through every chunk, rather than each backend owning
 * a copy, is what makes a chunked render produce the identical orbit a
 * single unchunked call would).
 */
export class CpuFlameBackend implements FlameAccumBackend {
  readonly kind = "cpu" as const;
  private histogram: FlameHistogram | null = null;

  constructor(
    private readonly accumulateFn: typeof accumulateFlame,
    private readonly prepared: PreparedChaosGame,
    private readonly projection: Mat4,
    private readonly width: number,
    private readonly height: number,
    private readonly palette: Vec3[],
    private readonly rng: Rng,
    private readonly colorLUT: Float32Array | null,
    private readonly echo: FlameBalloonEcho | undefined,
    private readonly echoColorLUT: Float32Array | null,
    private readonly tilingPlan: PointTilingPlan | null,
  ) {}

  accumulate(iterations: number): number {
    this.histogram = this.accumulateFn(
      this.prepared,
      this.projection,
      this.width,
      this.height,
      iterations,
      this.rng,
      this.palette,
      this.histogram ?? undefined,
      this.colorLUT ?? undefined,
      this.echo,
      this.echoColorLUT ?? undefined,
      this.tilingPlan ?? undefined,
    );
    return iterations; // CPU always retires exactly what it was asked for.
  }

  snapshot(): FlameHistogram {
    // Shouldn't happen: `runChunk` only ever snapshots after at least one
    // successful `accumulate` on this backend. Thrown, not silently
    // defaulted, so a future ordering bug surfaces immediately.
    if (!this.histogram) {
      throw new Error("CpuFlameBackend.snapshot() called before accumulate()");
    }
    return this.histogram;
  }

  destroy(): void {
    // Nothing to release: accumulateFlame only ever touches plain JS
    // objects/typed arrays, which the GC reclaims on its own.
  }
}

/**
 * The CPU 4D accumulation backend: wraps `flame-4d.ts`'s
 * `accumulateFlame4` in the same shape {@link CpuFlameBackend} wraps
 * `accumulateFlame` in for the 3D path. Driven through the same
 * `FlameAccumBackend` seam and `runChunk` loop as every other
 * engine (until the 4D GPU kernel existed, this class had its own
 * synchronous `runChunk4` twin); its `accumulate`/`snapshot` return plain
 * values (never promises), so `runChunk`'s `isPromiseLike` guard keeps a
 * CPU-only 4D render exactly as synchronous as it always was. This is both
 * the no-GPU engine and the engine a 4D session falls BACK to when the
 * `createGpuBackend4` factory is absent or fails — the same role
 * `CpuFlameBackend` plays for 3D.
 */
export class Cpu4DFlameBackend implements FlameAccumBackend {
  readonly kind = "cpu" as const;
  private histogram: FlameHistogram | null = null;

  constructor(
    private readonly prepared: PreparedChaosGame4,
    private readonly projection: Float64Array,
    private readonly view: FourDView,
    private readonly width: number,
    private readonly height: number,
    private readonly rng: Rng,
    private readonly color: FourDRenderColor,
    private readonly echo: FlameBalloonEcho | undefined,
    private readonly rotorProjection: RotorProjection4 | undefined,
    private readonly cameraProjection: Mat4 | undefined,
    private readonly echoColorLUT: Float32Array | null,
    private readonly tilingPlan: PointTilingPlan | null,
  ) {}

  accumulate(iterations: number): number {
    this.histogram = accumulateFlame4(
      this.prepared,
      this.projection,
      this.view,
      this.width,
      this.height,
      iterations,
      this.rng,
      this.color,
      this.histogram ?? undefined,
      this.echo,
      this.rotorProjection,
      this.cameraProjection,
      this.echoColorLUT ?? undefined,
      this.tilingPlan ?? undefined,
    );
    return iterations; // CPU always retires exactly what it was asked for.
  }

  snapshot(): FlameHistogram {
    // Shouldn't happen: runChunk only ever snapshots after at least one
    // successful accumulate() on this backend — see CpuFlameBackend's own
    // snapshot() for the same discipline.
    if (!this.histogram) {
      throw new Error(
        "Cpu4DFlameBackend.snapshot() called before accumulate()",
      );
    }
    return this.histogram;
  }

  destroy(): void {
    // Nothing to release: accumulateFlame4 only ever touches plain JS
    // objects/typed arrays, which the GC reclaims on its own.
  }
}

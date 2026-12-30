/**
 * The way from Flame's histogram to the picture, GPU against CPU on the same
 * histogram: the downsample, its passage at scale 1, and the adaptive density
 * estimate. These are checks of exactness but for f32 rounding, not of statistics.
 */
import { adaptiveDownsampleFlame } from "../../flame/flame-adaptive";
import { createFlameHistogram } from "../../flame/flame-histogram";
import { downsampleFlame } from "../../flame/flame-downsample";
import type { DensityEstimatorParams } from "../../flame/flame-adaptive";
import type { FlameHistogram } from "../../flame/flame-histogram";
import { createGpuFlameBackend } from "../../flame/flame-gpu-backend";
import { FLAME_FILTER_RADIUS } from "../../flame/flame-accum-backend";
import type { FlameAccumBackend } from "../../flame/flame-accum-backend";
import {
  DISPLAY_HEIGHT,
  DISPLAY_WIDTH,
  SEED,
  buildProjection,
  prepare3D,
  prepare4D,
} from "./flame-engines";
import type {
  AdaptiveDisplayMetrics,
  DisplayDownsampleMetrics,
  RedisplayCostMetrics,
} from "./flame-results";
import { SCENARIOS } from "./flame-scenarios";
import type { ScenarioDef3D, ScenarioDef4D } from "./flame-scenarios";
import { describeError } from "./page";
import type { SkippedResult } from "./page";

/** Per-bucket tolerance for the display-downsample exactness check —
 * `max(1e-6, 1e-4 * max(|cpu|, 1))`. */
function displayDownsampleTolerance(cpuValue: number): number {
  return Math.max(1e-6, 1e-4 * Math.max(Math.abs(cpuValue), 1));
}

/**
 * The display-downsample agreement leg: compares the GPU
 * `snapshotDisplay` kernel's output against `downsampleFlame` fed the exact
 * SAME resident histogram (both `gpu` and `cpu` here are downsampled from
 * the same `backend.snapshot()` readback — see `GpuEqualNResult`'s doc) — an
 * EXACTNESS check modulo f32 rounding, NOT a statistical one like
 * `passesAgreement`'s tone-mapped-image MAE/bias thresholds (which pin
 * equal-N ACCUMULATION agreement instead, across two independently-run
 * accumulations), so tight per-bucket tolerances are valid here.
 */
export function compareDisplayDownsample(
  gpu: FlameHistogram,
  cpu: FlameHistogram,
): DisplayDownsampleMetrics {
  let maxAbsHitsError = 0;
  let withinTolerance = true;
  for (let i = 0; i < gpu.hits.length; i++) {
    const err = Math.abs(gpu.hits[i] - cpu.hits[i]);
    if (err > maxAbsHitsError) maxAbsHitsError = err;
    if (err > displayDownsampleTolerance(cpu.hits[i])) withinTolerance = false;
  }
  let maxAbsColorError = 0;
  for (let i = 0; i < gpu.sumRGB.length; i++) {
    const err = Math.abs(gpu.sumRGB[i] - cpu.sumRGB[i]);
    if (err > maxAbsColorError) maxAbsColorError = err;
    if (err > displayDownsampleTolerance(cpu.sumRGB[i])) {
      withinTolerance = false;
    }
  }
  const maxHitsRelError =
    cpu.maxHits !== 0
      ? Math.abs(gpu.maxHits - cpu.maxHits) / cpu.maxHits
      : Math.abs(gpu.maxHits);
  // Same shape and bound as the maxHits leg. Both masses are host-side sums
  // over the SAME arrays' worth of buckets (see the field's doc), so this is
  // the tone-map anchor's own precondition, not an independent accumulator
  // comparison.
  const massRelError =
    cpu.hitMass !== 0
      ? Math.abs(gpu.hitMass - cpu.hitMass) / cpu.hitMass
      : Math.abs(gpu.hitMass);
  return {
    maxAbsHitsError,
    maxAbsColorError,
    maxHitsRelError,
    massRelError,
    pass: withinTolerance && maxHitsRelError <= 1e-4 && massRelError <= 1e-4,
  };
}

/** Per-bucket floor for the adaptive leg's relative errors: below this
 * magnitude a bucket's own denominator is noise-level, so the leg gates on
 * the ABSOLUTE error there instead. */
const ADAPTIVE_REL_FLOOR = 1;

/**
 * Per-bucket adaptive-gather tolerance — looser than the display leg's
 * `max(1e-6, 1e-4 * max(|cpu|, 1))` because the adaptive gather sums
 * THOUSANDS of f32 taps per cell (radius 11 x supersample 2 is a 133x133
 * source footprint) where the display filter sums a handful, and its
 * normalization is the separable product rather than the CPU's flat-order
 * memo. MEASURED over both arms and both param sets on i7-1165G7 / Iris Xe
 * (real driver: worst relative hits error 4.9e-6, worst relative color error
 * 5.3e-6, maxHits 6.6e-7, hitMass 5.9e-8; SwiftShader agrees to the same
 * order, within ~1.5x on each), so 1e-4 is ~20x the measured worst case
 * while still far below anything a class-boundary or clip mismatch would
 * produce (those move a cell by a percent). The absolute floor of 1e-2
 * covers buckets whose own value is below {@link ADAPTIVE_REL_FLOOR}: a
 * bucket at the floor with a full-footprint sum is still hundreds of taps,
 * so one f32 ULP of the summed magnitude sits far under it.
 */
function adaptiveDisplayTolerance(cpuValue: number): number {
  return Math.max(
    1e-2,
    1e-4 * Math.max(Math.abs(cpuValue), ADAPTIVE_REL_FLOOR),
  );
}

/**
 * The adaptive-density-estimate agreement leg: compares the GPU
 * `adaptiveDisplay` gather's output against `adaptiveDownsampleFlame` fed
 * the exact SAME resident histogram and params (both sides consume the same
 * `backend.snapshot()` readback — the GPU side re-reads its own resident
 * buffer, which that snapshot converted). Exact modulo the disclosed
 * f32-vs-f64 tolerances above — NOT a statistical comparison.
 */
function compareAdaptiveDisplay(
  gpu: FlameHistogram,
  cpu: FlameHistogram,
): Omit<AdaptiveDisplayMetrics, "cpuMs" | "gpuMs" | "bands"> {
  let maxAbsHitsError = 0;
  let maxRelHitsError = 0;
  let withinTolerance = true;
  for (let i = 0; i < cpu.hits.length; i++) {
    const err = Math.abs(gpu.hits[i] - cpu.hits[i]);
    if (err > maxAbsHitsError) maxAbsHitsError = err;
    const rel = err / Math.max(Math.abs(cpu.hits[i]), ADAPTIVE_REL_FLOOR);
    if (rel > maxRelHitsError) maxRelHitsError = rel;
    if (err > adaptiveDisplayTolerance(cpu.hits[i])) withinTolerance = false;
  }
  let maxAbsColorError = 0;
  let maxRelColorError = 0;
  for (let i = 0; i < cpu.sumRGB.length; i++) {
    const err = Math.abs(gpu.sumRGB[i] - cpu.sumRGB[i]);
    if (err > maxAbsColorError) maxAbsColorError = err;
    const rel = err / Math.max(Math.abs(cpu.sumRGB[i]), ADAPTIVE_REL_FLOOR);
    if (rel > maxRelColorError) maxRelColorError = rel;
    if (err > adaptiveDisplayTolerance(cpu.sumRGB[i])) {
      withinTolerance = false;
    }
  }
  const maxHitsRelError =
    cpu.maxHits !== 0
      ? Math.abs(gpu.maxHits - cpu.maxHits) / cpu.maxHits
      : Math.abs(gpu.maxHits);
  const massRelError =
    cpu.hitMass !== 0
      ? Math.abs(gpu.hitMass - cpu.hitMass) / cpu.hitMass
      : Math.abs(gpu.hitMass);
  return {
    maxAbsHitsError,
    maxAbsColorError,
    maxRelHitsError,
    maxRelColorError,
    maxHitsRelError,
    massRelError,
    pass: withinTolerance && maxHitsRelError <= 1e-4 && massRelError <= 1e-4,
  };
}

/** Reps averaged by {@link measureRedisplayCost} — enough to smooth out a
 * stray GC pause or driver hiccup without materially lengthening the bench. */
const REDISPLAY_COST_REPS = 5;

/**
 * The GPU display-downsample's acceptance-evidence measurement: how much
 * cheaper a progressive redisplay tick is with the new resident-buffer
 * downsample (`snapshotDisplay` — GPU dispatch + readback + convert already
 * included) than with the OLD full-histogram-readback path (`snapshot` —
 * readback + convert already included — followed by a CPU `downsampleFlame`
 * pass). Both are timed against the SAME already-accumulated `backend` (no
 * further `accumulate()` calls in between, or between the two loops below),
 * so neither side's timing is skewed by doing more or less actual
 * accumulation
 * work — the ratio isolates the redisplay mechanism's own cost. Returns
 * `null` when `backend` has no `snapshotDisplay` (see `GpuEqualNResult`'s
 * doc for when that can happen).
 */
export async function measureRedisplayCost(
  backend: FlameAccumBackend,
): Promise<RedisplayCostMetrics | null> {
  if (!backend.snapshotDisplay) return null;
  const snapshotDisplay = backend.snapshotDisplay.bind(backend);
  const oldOut = createFlameHistogram(DISPLAY_WIDTH, DISPLAY_HEIGHT);
  const newOut = createFlameHistogram(DISPLAY_WIDTH, DISPLAY_HEIGHT);

  let oldMs = 0;
  for (let i = 0; i < REDISPLAY_COST_REPS; i++) {
    const t0 = performance.now();
    const full = await backend.snapshot();
    downsampleFlame(
      full,
      DISPLAY_WIDTH,
      DISPLAY_HEIGHT,
      FLAME_FILTER_RADIUS,
      oldOut,
    );
    oldMs += performance.now() - t0;
  }

  let newMs = 0;
  for (let i = 0; i < REDISPLAY_COST_REPS; i++) {
    const t0 = performance.now();
    await snapshotDisplay(newOut);
    newMs += performance.now() - t0;
  }

  oldMs /= REDISPLAY_COST_REPS;
  newMs /= REDISPLAY_COST_REPS;
  return { oldMs, newMs, ratio: newMs / oldMs };
}

// ---------------------------------------------------------------------------
// Standalone ss=1 display-downsample check
// ---------------------------------------------------------------------------

/** Small enough to accumulate and read back quickly — this check only needs
 * to exercise the ss=1 (scale-1, no-supersample) codepath, not produce a
 * representative-quality image. */
const SS1_WIDTH = 240;

const SS1_HEIGHT = 135;

const SS1_ITERATIONS = 4_000_000;

/**
 * The ss=1 (no supersample) display-downsample agreement check,
 * standalone from the per-scenario legs above: every `SCENARIOS` entry runs
 * at the same fixed ss=2 accumulation (`ACCUM_WIDTH`/`ACCUM_HEIGHT`, both
 * `DISPLAY_WIDTH`/`HEIGHT * SUPERSAMPLE`), so none of them ever exercises
 * `downsampleFlame`'s (and the mirrored GPU kernel's) scale-1 pass-through
 * path — phase pinned to 0, sigma pinned to its `MIN_FILTER_SIGMA` floor
 * (see flame-downsample.ts's `downsampleFlame` doc). Reworking every `ScenarioDef` to
 * carry its own supersample factor just for this would be a much bigger
 * change than this check warrants, so this runs one small, cheap,
 * independent accumulation at `SS1_WIDTH x SS1_HEIGHT` (accumulation ===
 * display resolution) using the first scenario's system, purely to exercise
 * that path — not a timed/visual comparison the way the scenarios above are.
 */
export async function runSs1DisplayDownsampleCheck(): Promise<
  DisplayDownsampleMetrics | SkippedResult
> {
  // The first 3D scenario's system: this check pins the SHARED downsample
  // kernel's scale-1 pass-through path (dimension-independent — the 4D
  // programs drive the very same kernel; see flame-gpu-4d.ts's module doc),
  // so one dimension's system suffices.
  const def = SCENARIOS.find((s): s is ScenarioDef3D => s.kind === "3d");
  if (!def) {
    return { skipped: "no 3D scenario to build the ss=1 check from" };
  }
  const projection = buildProjection(
    SS1_WIDTH,
    SS1_HEIGHT,
    def.cameraPos,
    def.lookAt,
  );
  let backend: FlameAccumBackend;
  try {
    backend = await createGpuFlameBackend({
      transforms: def.transforms,
      finalTransform: def.finalTransform,
      order: def.symmetry.order,
      plane: def.symmetry.plane,
      palette: def.paletteId,
      projection,
      width: SS1_WIDTH,
      height: SS1_HEIGHT,
      seed: SEED,
      displayWidth: SS1_WIDTH,
      displayHeight: SS1_HEIGHT,
      progressiveFilterRadius: FLAME_FILTER_RADIUS,
    });
  } catch (e) {
    return { skipped: describeError(e) };
  }
  try {
    if (!backend.snapshotDisplay) {
      return { skipped: "backend has no snapshotDisplay" };
    }
    const retired = await backend.accumulate(SS1_ITERATIONS);
    if (retired < SS1_ITERATIONS) {
      throw new Error(
        `[gpu-bench] ss=1 check: backend.accumulate(${SS1_ITERATIONS}) retired ` +
          `only ${retired} iterations`,
      );
    }
    const full = await backend.snapshot();
    const gpuDisplay = await backend.snapshotDisplay(
      createFlameHistogram(SS1_WIDTH, SS1_HEIGHT),
    );
    const cpuDisplay = downsampleFlame(
      full,
      SS1_WIDTH,
      SS1_HEIGHT,
      FLAME_FILTER_RADIUS,
    );
    return compareDisplayDownsample(gpuDisplay, cpuDisplay);
  } finally {
    backend.destroy();
  }
}

// ---------------------------------------------------------------------------
// Standalone adaptive density-estimate agreement check
// ---------------------------------------------------------------------------

/** The check's raster: 192x108 display is small enough that the CPU ORACLE
 * (`adaptiveDownsampleFlame`) runs in tens of milliseconds per arm — at the
 * bench's own 960x540 the oracle itself would become the sweep's longest
 * phase — while still spanning several radius classes. Accumulation is 2x,
 * so the phase-corrected even-supersample kernels are exercised. */
const ADAPT_DISPLAY_WIDTH = 192;

const ADAPT_DISPLAY_HEIGHT = 108;

const ADAPT_ACCUM_SCALE = 2;

const ADAPT_ITERATIONS = 8_000_000;

/** The app's default params and the imported-genome classic — both inside
 * the panel's slider ranges, so the leg certifies what the UI can author:
 * the default (6/0.4/0) leaves well-sampled cells pin-sharp while empty
 * ones take the widest radius, and the imported classic (11/0.6/2) keeps a
 * nonzero minimum floor and narrows much faster with count. */
const ADAPT_PARAM_SETS: DensityEstimatorParams[] = [
  { estimatorRadius: 6, estimatorMinimumRadius: 0, estimatorCurve: 0.4 },
  { estimatorRadius: 11, estimatorMinimumRadius: 2, estimatorCurve: 0.6 },
];

/**
 * One dimension's adaptive-display agreement arm: prepare the same engines
 * a full scenario run uses (first of each kind), at the small raster above,
 * accumulate a fixed budget, then compare `adaptiveDisplay` against
 * `adaptiveDownsampleFlame` for each param set — same histogram, same
 * params, both engines fed the identical snapshot readback.
 *
 * The GPU side consumes the resident emulated-u64 histogram; the CPU side
 * consumes `backend.snapshot()`'s conversion of that same buffer, so this
 * compares GATHER arithmetic only, exactly like the display-downsample leg
 * compares `snapshotDisplay` against `downsampleFlame`. Progress is also
 * checked: the band callback must be called at least once and must reach
 * the pass's total exactly.
 */
async function runAdaptiveDisplayArm(
  kind: "3d" | "4d",
): Promise<AdaptiveDisplayMetrics | SkippedResult> {
  const def = SCENARIOS.find(
    (s): s is ScenarioDef3D | ScenarioDef4D => s.kind === kind,
  );
  if (!def) {
    return { skipped: `no ${kind} scenario to build the adaptive check from` };
  }
  const width = ADAPT_DISPLAY_WIDTH * ADAPT_ACCUM_SCALE;
  const height = ADAPT_DISPLAY_HEIGHT * ADAPT_ACCUM_SCALE;
  const engines =
    def.kind === "3d"
      ? prepare3D(def, width, height, ADAPT_DISPLAY_WIDTH, ADAPT_DISPLAY_HEIGHT)
      : prepare4D(
          def,
          width,
          height,
          ADAPT_DISPLAY_WIDTH,
          ADAPT_DISPLAY_HEIGHT,
        );
  let backend: FlameAccumBackend;
  try {
    backend = await engines.createBackend();
  } catch (e) {
    return { skipped: describeError(e) };
  }
  try {
    if (!backend.adaptiveDisplay) {
      return { skipped: "backend has no adaptiveDisplay" };
    }
    const adaptiveDisplay = backend.adaptiveDisplay.bind(backend);
    const retired = await backend.accumulate(ADAPT_ITERATIONS);
    if (retired < ADAPT_ITERATIONS) {
      throw new Error(
        `[gpu-bench] adaptive check: backend.accumulate(${ADAPT_ITERATIONS}) ` +
          `retired only ${retired} iterations`,
      );
    }
    const full = await backend.snapshot();

    let worst: AdaptiveDisplayMetrics | null = null;
    for (const params of ADAPT_PARAM_SETS) {
      const out = createFlameHistogram(
        ADAPT_DISPLAY_WIDTH,
        ADAPT_DISPLAY_HEIGHT,
      );
      let bands = 0;
      let finalDone = -1;
      let finalTotal = -1;
      const cpuStart = performance.now();
      const expected = adaptiveDownsampleFlame(
        full,
        ADAPT_DISPLAY_WIDTH,
        ADAPT_DISPLAY_HEIGHT,
        params,
      );
      const cpuMs = performance.now() - cpuStart;
      const gpuStart = performance.now();
      const gpu = await adaptiveDisplay(full, params, out, (done, total) => {
        bands++;
        finalDone = done;
        finalTotal = total;
        return true;
      });
      const gpuMs = performance.now() - gpuStart;
      const comparison = compareAdaptiveDisplay(gpu, expected);
      const metrics: AdaptiveDisplayMetrics = {
        ...comparison,
        cpuMs,
        gpuMs,
        bands,
        pass:
          comparison.pass &&
          bands >= 1 &&
          finalDone === finalTotal &&
          finalTotal > 0,
      };
      if (
        worst === null ||
        (worst.pass && !metrics.pass) ||
        (worst.pass === metrics.pass &&
          (metrics.maxRelHitsError > worst.maxRelHitsError ||
            (metrics.maxRelHitsError === worst.maxRelHitsError &&
              metrics.maxRelColorError > worst.maxRelColorError)))
      ) {
        worst = metrics;
      }
    }
    return worst ?? { skipped: "no adaptive param sets ran" };
  } finally {
    backend.destroy();
  }
}

/** Both dimensions' arms — the result shape `FlameResults` carries. */
export async function runAdaptiveDisplayCheck(): Promise<{
  d3: AdaptiveDisplayMetrics | SkippedResult;
  d4: AdaptiveDisplayMetrics | SkippedResult;
}> {
  return {
    d3: await runAdaptiveDisplayArm("3d"),
    d4: await runAdaptiveDisplayArm("4d"),
  };
}

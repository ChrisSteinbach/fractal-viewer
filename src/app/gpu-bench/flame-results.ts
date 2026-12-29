/**
 * What Flame's page finds out, and the verdict over all of it.
 */
import type { SkippedResult } from "./page";

export interface TimedResult {
  iterations: number;
  ms: number;
  itersPerSec: number;
}

export interface TimedGpuResult extends TimedResult {
  /** Total `backend.accumulate()` calls issued across the timed run. Unlike
   * the spike's "dispatches" count, an individual `dispatchWorkgroups` tally
   * is now an implementation detail fully internal to `flame-gpu-backend.ts`
   * (`planGpuDispatches` can fan one `accumulate()` call out to several) —
   * this counts the unit the PAGE actually controls. */
  calls: number;
  /** `FlameAccumBackend.adapterLabel` — the GPU backend's own best-effort
   * adapter description (see `flame-gpu-backend.ts`'s doc), independent of
   * the page-level adapter probe that drives the banner. `undefined` when it
   * had no better label to offer. */
  adapterLabel?: string;
}

/**
 * A standalone check this shard did not run because another shard owns it
 * (`shardOwnsStandaloneChecks`). Distinct from {@link SkippedResult} on
 * purpose: "skipped" means not certified and keeps the verdict from passing,
 * while "delegated" means certified by the owning shard's own verdict,
 * which CI's aggregate requires to be green alongside this one.
 */
interface DelegatedResult {
  delegated: string;
}

export interface ComparisonMetrics {
  /** Mean |Δ| over every R/G/B sample (0-255 scale) between the CPU and GPU
   * tone-mapped images. */
  maeRGB: number;
  /** Mean SIGNED per-channel delta (CPU - GPU), each averaged over all pixels. */
  biasRGB: [number, number, number];
  maxAbs: number;
  /** Total-variation distance between the NORMALIZED CPU/GPU downsampled hit
   * fields. Unlike tone-mapped MAE this measures density directly, before
   * log compression and color can hide a localized mass redistribution. */
  densityTv: number;
  /** Optional scenario-owned density bar. Absent for the historic scenarios,
   * whose image noise floors were calibrated before this metric existed; the
   * overlapping-emitter controlled pair sets it explicitly. */
  densityTvThreshold?: number;
  /** `maxHits` of the ACCUMULATION (not display) histograms. */
  maxHitsCpu: number;
  maxHitsGpu: number;
  /** The MAE bar `pass` was judged against — `AGREEMENT_MAE_THRESHOLD`
   * unless the scenario overrides it (see `ScenarioDef3D.maeThreshold`);
   * recorded so results.json shows the ruler, not just the verdict. */
  maeThreshold: number;
  /** The equal-N budget this comparison ran at (`resolveEqualNCalls`), so
   * results.json names the N its noise floor belongs to. */
  equalNIterations: number;
  /** `maeRGB < maeThreshold && every |biasRGB| <
   * AGREEMENT_BIAS_THRESHOLD`, plus `densityTv < densityTvThreshold` when the
   * scenario owns that optional bar — the agreement CHECK, not just a report;
   * see `computeAgreement` for how this rolls up into the top-level verdict. */
  pass: boolean;
}

/**
 * The adaptive density-estimate agreement leg's metrics — the GPU
 * `adaptiveDisplay` gather against `adaptiveDownsampleFlame` fed the exact
 * SAME resident histogram and params (see `runAdaptiveDisplayCheck`'s doc).
 * An EXACTNESS check modulo f32 rounding like {@link
 * DisplayDownsampleMetrics}, but over a GATHER whose footprint is thousands
 * of taps wide rather than a short fixed kernel, so its tolerance is looser
 * and MEASURED (see the constants below).
 */
export interface AdaptiveDisplayMetrics {
  /** Largest |gpu - cpu| observed over every `hits` bucket. */
  maxAbsHitsError: number;
  /** Largest |gpu - cpu| observed over every `sumRGB` channel. */
  maxAbsColorError: number;
  /** Largest per-bucket hits error relative to `max(|cpu|, floor)`. */
  maxRelHitsError: number;
  /** Largest per-channel color error relative to `max(|cpu|, floor)`. */
  maxRelColorError: number;
  /** |gpu.maxHits - cpu.maxHits| / cpu.maxHits (or |gpu.maxHits| at 0). */
  maxHitsRelError: number;
  /** |gpu.hitMass - cpu.hitMass| / cpu.hitMass (or |gpu.hitMass| at 0). */
  massRelError: number;
  /** Summed wall ms of the CPU oracle over this arm's param sets. */
  cpuMs: number;
  /** Summed wall ms of `adaptiveDisplay` (readback + convert included). */
  gpuMs: number;
  /** Bands the GPU pass reported progress for (summed; always >= 1). */
  bands: number;
  /** Every error within its measured tolerance AND progress reaching its
   * total exactly. */
  pass: boolean;
}

/**
 * The display-downsample agreement leg's metrics — comparing the GPU
 * `snapshotDisplay` kernel's output against `downsampleFlame` fed the exact
 * SAME resident histogram (see `compareDisplayDownsample`'s doc). An
 * EXACTNESS check modulo f32 rounding, not a statistical one like
 * {@link ComparisonMetrics} — hence the much tighter tolerances `pass`
 * above applies.
 */
export interface DisplayDownsampleMetrics {
  /** Largest |gpu - cpu| observed over every `hits` bucket. */
  maxAbsHitsError: number;
  /** Largest |gpu - cpu| observed over every `sumRGB` channel. */
  maxAbsColorError: number;
  /** |gpu.maxHits - cpu.maxHits| / cpu.maxHits (or |gpu.maxHits| when
   * cpu.maxHits is exactly 0). */
  maxHitsRelError: number;
  /** |gpu.hitMass - cpu.hitMass| / cpu.hitMass (or |gpu.hitMass| when
   * cpu.hitMass is exactly 0). Nearly free as an extra leg: both sides
   * derive their tone-map anchor from the same arrays (the mass is the sum
   * of the converted/downsampled `hits` — see `FlameHistogram.hitMass`), so
   * mass agreement is the tone-map agreement's PRECONDITION, and the old
   * dispatch-rounding worry (GPU workgroup-order accumulation vs a single
   * CPU running sum) is gone — the mass is recomputed host-side from the
   * readback arrays on both engines, identically. */
  massRelError: number;
  /** Every hits/sumRGB bucket within `max(1e-6, 1e-4 * max(|cpu|, 1))`, AND
   * `maxHitsRelError <= 1e-4` AND `massRelError <= 1e-4`. */
  pass: boolean;
}

/**
 * The GPU display-downsample's acceptance-evidence measurement: how much
 * cheaper a progressive redisplay tick is with the new resident-buffer
 * downsample (`snapshotDisplay`, readback + convert already included) than
 * with the old full-histogram-readback path (`snapshot` + CPU
 * `downsampleFlame`) — see `measureRedisplayCost`'s doc.
 */
export interface RedisplayCostMetrics {
  /** Mean ms of `snapshot()` (readback + convert already included) + CPU
   * `downsampleFlame`, over several reps. */
  oldMs: number;
  /** Mean ms of `snapshotDisplay()` (readback + convert already included),
   * over the same number of reps. */
  newMs: number;
  /** `newMs / oldMs` — the new path's cost as a fraction of the old path's;
   * moving the downsample onto the GPU is only worth it if this lands well
   * under 1. */
  ratio: number;
}

export interface ScenarioResultRecord {
  name: string;
  cpu: TimedResult;
  gpu: TimedGpuResult | SkippedResult;
  comparison: ComparisonMetrics | SkippedResult;
  /** The display-downsample agreement leg — see
   * `DisplayDownsampleMetrics`'s doc. Skipped under the exact same condition
   * as `comparison` (no GPU backend at all this run). */
  displayDownsample: DisplayDownsampleMetrics | SkippedResult;
  /** See `RedisplayCostMetrics`'s doc — this scenario's measured
   * redisplay-cost ratio, the GPU downsample's acceptance evidence. */
  redisplayCost: RedisplayCostMetrics | SkippedResult;
}

export interface FlameResults {
  backendSmoke?: { pass: boolean; scenarios: string[]; wallMs: number };
  /** The orbit seed (`?seed=`, default 0xc0ffee): one realization of the
   * noise floor, recorded so a measurement names its draw. */
  seed: number;
  scenarios: ScenarioResultRecord[];
  /** A standalone ss=1 (no supersample) display-downsample agreement
   * check — every `scenarios` entry runs at the same ss=2 accumulation (see
   * `ACCUM_WIDTH`/`ACCUM_HEIGHT`), so this is the only leg exercising
   * `downsampleFlame`'s (and the GPU kernel's) scale-1 pass-through path —
   * see `runSs1DisplayDownsampleCheck`'s doc.
   */
  ss1DisplayDownsample:
    DisplayDownsampleMetrics | SkippedResult | DelegatedResult;
  /** The standalone adaptive density-estimate agreement check — one arm per
   * dimension (`runAdaptiveDisplayCheck`'s doc). "skipped" until a full
   * sweep runs, "delegated" in every shard but the owner (see
   * `DelegatedResult`); a single arm can be skipped independently (e.g. a
   * 4D backend failure's `describeError`), which the agreement rollup
   * treats as "not certified" rather than "passed". */
  adaptiveDisplay: {
    d3: AdaptiveDisplayMetrics | SkippedResult | DelegatedResult;
    d4: AdaptiveDisplayMetrics | SkippedResult | DelegatedResult;
  };
  /** "fail" iff any scenario's `comparison.pass`/`displayDownsample.pass`, or
   * the standalone `ss1DisplayDownsample.pass`, or either
   * adaptive-display arm, is `false`; "pass" only once every one of those has actually run
   * and all passed — including vacuously "skipped" before any scenario has
   * run, or when every GPU leg was skipped (no WebGPU in this browser: see
   * `computeAgreement`'s doc for why that is deliberately NOT a failure). */
  agreement: "pass" | "fail" | "skipped";
}

/**
 * Roll every scenario's `comparison`/`displayDownsample`, plus the standalone
 * `ss1DisplayDownsample` check and the two adaptive-display arms, up into one
 * verdict:
 *
 * - `"fail"`: at least one of those actually RAN and did not clear its
 *   thresholds — the kernel and its CPU oracle disagree.
 * - `"pass"`: at least one scenario's `comparison` ran, at least one
 *   scenario's `displayDownsample` ran, `ss1DisplayDownsample` ran, AND
 *   both adaptive arms ran — and every one of those passed.
 * - `"skipped"`: nothing to fail, but not everything above ran either (no
 *   WebGPU in this browser, every GPU run failed, or the full sweep — every
 *   scenario plus the standalone checks — hasn't finished yet). Deliberately
 *   its own state rather than a vacuous "pass": an agreement check that
 *   silently checked nothing must never read as green — a CI box that loses
 *   WebGPU (a flag change, a busted SwiftShader) would otherwise keep
 *   reporting success while pinning nothing. `scripts/gpu-flame-bench.mjs`
 *   exits non-zero on BOTH "fail" and "skipped" for exactly that reason; a
 *   human on a non-WebGPU browser (e.g. benchmarking a phone's CPU side)
 *   just sees the honest label.
 */
export function computeAgreement(
  scenarios: ScenarioResultRecord[],
  ss1: FlameResults["ss1DisplayDownsample"],
  adaptive: FlameResults["adaptiveDisplay"],
): FlameResults["agreement"] {
  const ranImage = scenarios.filter((s) => "pass" in s.comparison);
  const ranDisplay = scenarios.filter((s) => "pass" in s.displayDownsample);
  // A delegated check counts as covered: its owning shard ran it and gates
  // on it (see DelegatedResult). A skipped one never does.
  const covered = (r: object): boolean => "pass" in r || "delegated" in r;
  const ss1Ran = covered(ss1);
  const adaptiveArms = [adaptive.d3, adaptive.d4];
  const adaptiveRan = adaptiveArms.every(covered);
  const anyImageFail = ranImage.some(
    (s) => "pass" in s.comparison && !s.comparison.pass,
  );
  const anyDisplayFail = ranDisplay.some(
    (s) => "pass" in s.displayDownsample && !s.displayDownsample.pass,
  );
  const ss1Fail = "pass" in ss1 && !ss1.pass;
  const adaptiveFail = adaptiveArms.some((arm) => "pass" in arm && !arm.pass);
  if (anyImageFail || anyDisplayFail || ss1Fail || adaptiveFail) {
    return "fail";
  }
  return ranImage.length > 0 && ranDisplay.length > 0 && ss1Ran && adaptiveRan
    ? "pass"
    : "skipped";
}

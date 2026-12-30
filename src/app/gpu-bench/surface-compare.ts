/**
 * When a kernel's answers count as the CPU's: the tolerance, the comparison for each
 * family, and the canary that tells a device gone wrong from a kernel gone wrong.
 */
import { mulberry32 } from "../../fractal/rng";
import { SURFACE_FOLD_BEAM_WIDTH } from "../../fractal/surface-de-state";
import { buildSurfaceDE } from "../../fractal/surface-de-build";
import { surfaceDeKernelWgsl } from "../../fractal/surface-de-gpu";
import type { SurfaceGpu4View } from "../../fractal/surface-de-gpu-pack4";
import type { Vec3 } from "../../fractal/vec";
import { describeError } from "./page";
import {
  SURFACE_AFFINE_LADDER_WIDTH,
  buildSurfacePipeline,
  destroySurfaceEvalBuffers,
  ensureSurfaceEvalBuffers,
  runSurfaceEvalDispatch,
} from "./surface-device";
import type {
  Surface4SystemState,
  SurfaceForwardSystemState,
  SurfaceSystemState,
} from "./surface-device";
import { SURFACE_NO_SYMMETRY, surface4ToleranceR } from "./surface-queries";
import type {
  SurfaceAgreementOutlier,
  SurfaceAgreementRow,
  SurfaceDeviceSanityResult,
  SurfaceKernelConfig,
} from "./surface-rows";
import { surfaceAffineTetra } from "./surface-systems";

/** {@link SURFACE_ESCAPE_FLIP_CAP} for the bulb leg — same
 * 1%-of-700 reasoning, same meaning (isolated post-hoc shadow flips are
 * the chaos tax; dozens are a bug wearing its costume). */
export const SURFACE_BULB_FLIP_CAP = 7;

/** The standard surface eval tolerance — `compareSurfaceAgreement`'s formula,
 * factored out so its escape-leg twin ({@link compareSurfaceForwardAgreement})
 * uses the IDENTICAL bound rather than a second copy that could drift. */
export function surfaceEvalTol(cpu: number, R: number): number {
  return Math.max(2e-4 * R, 2e-3 * Math.max(Math.abs(cpu), 0.05 * R));
}

/** Thrown by the device-sanity canary ({@link createSurfaceCanary})
 * when the shared device stops reproducing its own baseline mid-run. The
 * section's outer catch turns it into the `"device-unreliable"` verdict
 * instead of a plausible-looking numeric "fail". */
export class SurfaceDeviceUnreliableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SurfaceDeviceUnreliableError";
  }
}

/** Canary query count — big enough to exercise the whole refined-ladder
 * descent across the attractor and its surroundings, small enough that a
 * check (dispatch + readback sync) is noise against any leg. */
const SURFACE_CANARY_QUERY_COUNT = 128;

/** Canary workgroup size — the private-variant default. */
const SURFACE_CANARY_WG = 64;

/** Canary query seed (arbitrary, frozen so every run replays the identical
 * dispatch). */
const SURFACE_CANARY_SEED = 0x76b9;

export interface SurfaceCanary {
  sanity: SurfaceDeviceSanityResult;
  /** Re-dispatch the canary and bit-compare against the t0 baseline.
   * Resolves clean or throws {@link SurfaceDeviceUnreliableError};
   * `boundary` names the leg that just finished (it lands in
   * `sanity.trippedAt`, the verdict reason, and a note). */
  check(boundary: string): Promise<void>;
  destroy(): void;
}

/**
 * The device-sanity tripwire. Observed incident: `bench:surface`
 * on SwiftShader, run concurrently with the full vitest suite + a dev
 * server + a driven browser, reported plausible gating failures
 * (lens4MandelboxOverAffine fail=676/700 maxAbs=0.96, persisting into the
 * next leg) that vanished on a quiet machine — a mid-run software-Vulkan
 * device upset under CPU starvation, not a kernel defect, and ~40 min of
 * baseline-vs-feature bisection to prove that. The failure class is
 * detectable in-run because this section's arithmetic is DETERMINISTIC:
 * the cross-check legs already gate exact f32 equality across pipeline
 * variants, so a re-dispatch of one frozen pipeline over frozen buffers
 * must reproduce its own earlier readback bit for bit. Any drift proves
 * the device's answers changed mid-run — at which point every numeric row
 * is suspect and "rerun on a quiet machine" is the only honest verdict.
 *
 * Mechanism: a self-contained affine-core eval (its own tetra DE, its own
 * 128 frozen queries, its own buffers — no lifecycle overlap with the leg
 * systems, whose buffers legs re-ensure and the finally destroys). The
 * baseline is captured by dispatching TWICE at t0 — nondeterminism before
 * any leg has run is itself an upset — then `check()` re-dispatches at
 * every leg banner and bit-compares (Uint32Array views: NaN-safe, no
 * tolerance questions). A `device.lost` latch (ignoring the routine
 * `"destroyed"` reason) and an `onuncapturederror`→notes hook ride along.
 *
 * Scope, honestly: leg-granular and device-wide. An upset that corrupts
 * exactly one leg's own readback and heals before the boundary check still
 * lands as that leg's numeric fail; the observed class (state that
 * persists — the only kind reruns can't immediately absolve) is caught,
 * and clean checks bracket the upset window from both sides. Setup
 * failures (DE build, pipeline, buffers) DISABLE the canary with a note
 * rather than blocking the bench — the legs themselves will surface real
 * device trouble; but a baseline DISPATCH failure or t0 nondeterminism
 * throws {@link SurfaceDeviceUnreliableError} outright, because a device
 * that cannot reproduce a trivial dispatch twice cannot certify anything.
 *
 * `syntheticTripAt` (`surfaceCanaryTrip=N`) corrupts the Nth check's
 * readback in-place so the whole trip → verdict → exit-code path can be
 * rehearsed end-to-end; the detail string says SYNTHETIC so the rehearsal
 * can never read as a real upset.
 */
export async function createSurfaceCanary(
  device: GPUDevice,
  pipelineLayout: GPUPipelineLayout,
  bindGroupLayout: GPUBindGroupLayout,
  syntheticTripAt: number,
  onNote: (note: string) => void,
): Promise<SurfaceCanary | { disabled: string }> {
  // Wired before setup so a run whose canary fails to arm still discloses
  // device loss / uncaptured errors through notes.
  let lostReason: string | undefined;
  void device.lost.then((info) => {
    if (info.reason === "destroyed") return;
    lostReason = `${info.reason}: ${info.message}`;
    onNote(`device.lost fired mid-run — ${lostReason}`);
  });
  device.onuncapturederror = (event): void => {
    onNote(`uncaptured device error: ${event.error.message}`);
  };

  const setup = await (async (): Promise<
    | { sys: SurfaceSystemState; pipeline: GPUComputePipeline }
    | { disabled: string }
  > => {
    try {
      const transforms = surfaceAffineTetra();
      const de = buildSurfaceDE(transforms, null, SURFACE_NO_SYMMETRY);
      const rng = mulberry32(SURFACE_CANARY_SEED);
      const ext = 1.2 * de.boundingRadius;
      const queries: Vec3[] = [];
      for (let i = 0; i < SURFACE_CANARY_QUERY_COUNT; i += 1) {
        queries.push([
          Math.fround(ext * (2 * rng() - 1)),
          Math.fround(ext * (2 * rng() - 1)),
          Math.fround(ext * (2 * rng() - 1)),
        ]);
      }
      // cpu stays empty: the canary never compares against an oracle — its
      // whole contract is bit-exact agreement with its own t0 readback.
      const sys: SurfaceSystemState = {
        name: "canary",
        core: "affine",
        de,
        transforms,
        queries,
        cpu: [],
      };
      const code = surfaceDeKernelWgsl({
        mode: "eval",
        core: "affine",
        width: SURFACE_AFFINE_LADDER_WIDTH,
        workgroupSize: SURFACE_CANARY_WG,
        sharedFrontier: false,
        bnbStage2: false,
      });
      const { pipeline } = await buildSurfacePipeline(
        device,
        pipelineLayout,
        code,
        "evalQueries",
        "surface-de canary",
      );
      await ensureSurfaceEvalBuffers(device, bindGroupLayout, sys);
      return { sys, pipeline };
    } catch (e) {
      return { disabled: describeError(e) };
    }
  })();
  if ("disabled" in setup) return setup;
  const { sys, pipeline } = setup;

  const dispatch = async (context: string): Promise<Float32Array> => {
    try {
      return await runSurfaceEvalDispatch(
        device,
        pipeline,
        sys,
        SURFACE_CANARY_WG,
      );
    } catch (e) {
      throw new SurfaceDeviceUnreliableError(
        `canary dispatch failed ${context}: ${describeError(e)}`,
      );
    }
  };
  const first = await dispatch("capturing the baseline");
  const second = await dispatch("re-checking the baseline");
  const baseline = first;
  const baselineBits = new Uint32Array(baseline.buffer);
  const drift = (
    out: Float32Array,
  ): { mismatches: number; maxAbsDrift: number } => {
    const bits = new Uint32Array(out.buffer);
    let mismatches = 0;
    let maxAbsDrift = 0;
    for (let i = 0; i < baselineBits.length; i += 1) {
      if (bits[i] === baselineBits[i]) continue;
      mismatches += 1;
      const abs = Math.abs(out[i] - baseline[i]);
      if (Number.isFinite(abs) && abs > maxAbsDrift) maxAbsDrift = abs;
    }
    return { mismatches, maxAbsDrift };
  };
  {
    const t0 = drift(second);
    if (t0.mismatches > 0) {
      throw new SurfaceDeviceUnreliableError(
        `canary baseline nondeterministic before any leg ran — ` +
          `${t0.mismatches}/${SURFACE_CANARY_QUERY_COUNT} values changed between ` +
          `two identical dispatches (maxAbs ${t0.maxAbsDrift.toExponential(2)})`,
      );
    }
  }

  const sanity: SurfaceDeviceSanityResult = {
    checks: 0,
    n: SURFACE_CANARY_QUERY_COUNT,
  };
  const trip = (boundary: string, detail: string): never => {
    sanity.trippedAt = boundary;
    sanity.detail = detail;
    onNote(`device-sanity canary TRIPPED after ${boundary}: ${detail}`);
    throw new SurfaceDeviceUnreliableError(
      `device-sanity canary tripped after ${boundary} — ${detail}`,
    );
  };
  return {
    sanity,
    async check(boundary: string): Promise<void> {
      if (lostReason !== undefined) {
        trip(boundary, `device.lost fired mid-run (${lostReason})`);
      }
      const out = await dispatch(`at "${boundary}"`).catch((e: unknown) =>
        trip(boundary, describeError(e)),
      );
      const synthetic =
        syntheticTripAt > 0 && sanity.checks + 1 === syntheticTripAt;
      if (synthetic) {
        // Flip one exponent bit of the first value — an unmistakable,
        // finite drift for the rehearsal to detect and report.
        new Uint32Array(out.buffer)[0] ^= 0x40000000;
      }
      const d = drift(out);
      if (d.mismatches > 0) {
        trip(
          boundary,
          `${synthetic ? `SYNTHETIC (surfaceCanaryTrip=${syntheticTripAt}) — ` : ""}` +
            `${d.mismatches}/${sanity.n} canary values changed vs the t0 baseline ` +
            `(maxAbs drift ${d.maxAbsDrift.toExponential(2)}) — the identical ` +
            `dispatch previously reproduced bit for bit`,
        );
      }
      sanity.checks += 1;
    },
    destroy(): void {
      destroySurfaceEvalBuffers(sys);
    },
  };
}

export function compareSurfaceAgreement(
  sys: {
    name: string;
    de: { boundingRadius: number };
    cpu: number[];
    // Optional extras the balloon helper's spread carries — the
    // comparator reads none of them.
    queries?: Vec3[];
    stable?: boolean[];
    view4?: SurfaceGpu4View | null;
    buffers?: unknown;
  },
  cfg: SurfaceKernelConfig,
  gpu: Float32Array,
): SurfaceAgreementRow {
  const R = sys.de.boundingRadius;
  const absErrs: number[] = [];
  let maxAbsErr = 0;
  let maxRelErr = 0;
  let failures = 0;
  let maxGpuMinusCpu = -Infinity;
  let minGpuMinusCpu = Infinity;
  let failuresOver = 0;
  const failuresByClass = { jittered: 0, uniform: 0, exact: 0 };
  for (let i = 0; i < sys.cpu.length; i++) {
    const cpu = sys.cpu[i];
    const signed = gpu[i] - cpu;
    const err = Math.abs(signed);
    absErrs.push(err);
    if (err > maxAbsErr) maxAbsErr = err;
    if (signed > maxGpuMinusCpu) maxGpuMinusCpu = signed;
    if (signed < minGpuMinusCpu) minGpuMinusCpu = signed;
    const rel = err / Math.max(Math.abs(cpu), 0.05 * R);
    if (rel > maxRelErr) maxRelErr = rel;
    const tol = surfaceEvalTol(cpu, R);
    if (err > tol) {
      failures++;
      if (signed > 0) failuresOver++;
      // The query mix's deterministic layout — see surfaceQueries.
      if (i < 400) failuresByClass.jittered++;
      else if (i < 600) failuresByClass.uniform++;
      else failuresByClass.exact++;
    }
  }
  absErrs.sort((a, b) => a - b);
  const p99AbsErr =
    absErrs.length > 0
      ? absErrs[Math.min(absErrs.length - 1, Math.floor(0.99 * absErrs.length))]
      : 0;
  return {
    system: sys.name,
    core: cfg.core,
    variant: cfg.variant,
    width: cfg.width,
    stage2: cfg.stage2,
    wg: cfg.wg,
    n: sys.cpu.length,
    maxAbsErr,
    maxRelErr,
    p99AbsErr,
    gating: cfg.core === "affine" || cfg.width === SURFACE_FOLD_BEAM_WIDTH,
    failures,
    maxGpuMinusCpu: Number.isFinite(maxGpuMinusCpu) ? maxGpuMinusCpu : 0,
    minGpuMinusCpu: Number.isFinite(minGpuMinusCpu) ? minGpuMinusCpu : 0,
    failuresOver,
    failuresByClass,
  };
}

/**
 * {@link compareSurfaceAgreement}'s FORWARD-leg twin (escape first, then
 * parameterized on the f32 evaluator and the tolerance radius so the bulb
 * leg shares the identical error math rather than a second copy that could
 * drift). A forward escape-time orbit is CHAOTIC — with no
 * beam-of-several-chains to absorb a
 * clamp-boundary rounding flip the way the IFS beam estimators do, an f32
 * trajectory can diverge from its f64 twin long before either orbit
 * escapes, producing total DE disagreement that is orbit chaos, not a
 * kernel bug (measured on the canonical query mix: 2/700 on the axis-aligned
 * mandelbox, 28/700 on the rotated, negative-weight one, both at
 * `maxAbs` ~1.17). So this gate compares GPU against the f64 oracle only on
 * queries `sys.stable` already marked f32-stable against that SAME f64
 * oracle — `excluded` reports how many were skipped, and the caller pins
 * that fraction (never silently loses its teeth) by failing the section
 * outright if too many queries end up excluded. */
/**
 * The forward-orbit eval legs' POST-HOC flip verification — the march
 * legs' per-mismatch discipline lifted over here, and
 * evaluator-parameterized beside its ensemble twin above, so escape and
 * bulb share one definition. A stable-classified
 * query can still fail when the GPU's f32 rounding seeds (FMA
 * contraction, reciprocal rounding) push a marginal orbit across the
 * escape dichotomy in a direction none of the classifier's seven fround
 * orbits explored — measured on real Iris: 6 such flips under the
 * single-twin classifier, still 2 under the ensemble. Chaos guarantees
 * SOME orbit always sits in the crack, so instead of ever-wider pre-hoc
 * exclusion, each residual failure must PROVE itself a shadow flip: some
 * fround orbit within a 1..4-ULP single-axis perturbation family of the
 * query must reproduce the GPU's value within tolerance — i.e. the GPU
 * answered with a legitimate f32 shadow of a neighboring orbit. An
 * unverified failure stays a failure (a kernel arithmetic bug's wrong
 * value matches no neighbor's orbit), and verified flips are counted and
 * capped ({@link SURFACE_ESCAPE_FLIP_CAP}) — a systematic bug
 * masquerading as chaos would blow past both the cap and the stable
 * rows' fail=0 gate long before it could hide here.
 */
function forwardShadowFlipVerified(
  evalF32: (p: Vec3) => number,
  q: Vec3,
  gpuValue: number,
  tol: number,
): boolean {
  for (let ulps = 1; ulps <= 4; ulps++) {
    for (let axis = 0; axis < 3; axis++) {
      for (const dir of [1, -1]) {
        const p: Vec3 = [q[0], q[1], q[2]];
        const base = Math.fround(p[axis]);
        const step = Math.max(Math.abs(base) * 1.2e-7, 1e-38) * ulps;
        p[axis] = Math.fround(base + dir * step);
        if (Math.abs(evalF32(p) - gpuValue) <= tol) {
          return true;
        }
      }
    }
  }
  return false;
}

/** Verified chaotic flips tolerated per escape system before the leg
 * fails anyway (1%): isolated shadow flips are the chaos tax, dozens are
 * a bug wearing its costume. Measured on real Iris: 2/700. */
export const SURFACE_ESCAPE_FLIP_CAP = 7;

export function compareSurfaceForwardAgreement<TDe>(
  sys: SurfaceForwardSystemState<TDe>,
  R: number,
  evalF32: (p: Vec3) => number,
  cfg: SurfaceKernelConfig,
  gpu: Float32Array,
  compileMs: number,
  gpuMs: number,
): SurfaceAgreementRow {
  const absErrs: number[] = [];
  let stableCount = 0;
  let maxAbsErr = 0;
  let maxRelErr = 0;
  let failures = 0;
  let chaoticFlips = 0;
  let maxGpuMinusCpu = -Infinity;
  let minGpuMinusCpu = Infinity;
  let failuresOver = 0;
  const outliers: SurfaceAgreementOutlier[] = [];
  for (let i = 0; i < sys.cpu64.length; i++) {
    if (!sys.stable[i]) continue;
    stableCount++;
    const cpu = sys.cpu64[i];
    const signed = gpu[i] - cpu;
    const err = Math.abs(signed);
    const tol = surfaceEvalTol(cpu, R);
    if (
      err > tol &&
      forwardShadowFlipVerified(evalF32, sys.queries[i], gpu[i], tol)
    ) {
      // A verified shadow flip: the GPU's value IS a neighboring orbit's
      // value — excluded from the error statistics like the pre-hoc
      // unstable set, but counted separately so it stays visible.
      chaoticFlips++;
      if (outliers.length < 24) {
        outliers.push({
          i,
          q: [...sys.queries[i]] as [number, number, number],
          cpu64: cpu,
          gpu: gpu[i],
          twin: evalF32(sys.queries[i]),
          tol,
          ulpVerified: true,
        });
      }
      continue;
    }
    if (err > tol && outliers.length < 24) {
      outliers.push({
        i,
        q: [...sys.queries[i]] as [number, number, number],
        cpu64: cpu,
        gpu: gpu[i],
        twin: evalF32(sys.queries[i]),
        tol,
        ulpVerified: false,
      });
    }
    absErrs.push(err);
    if (err > maxAbsErr) maxAbsErr = err;
    if (signed > maxGpuMinusCpu) maxGpuMinusCpu = signed;
    if (signed < minGpuMinusCpu) minGpuMinusCpu = signed;
    const rel = err / Math.max(Math.abs(cpu), 0.05 * R);
    if (rel > maxRelErr) maxRelErr = rel;
    if (err > tol) {
      failures++;
      if (signed > 0) failuresOver++;
    }
  }
  absErrs.sort((a, b) => a - b);
  const p99AbsErr =
    absErrs.length > 0
      ? absErrs[Math.min(absErrs.length - 1, Math.floor(0.99 * absErrs.length))]
      : 0;
  return {
    system: sys.name,
    core: cfg.core,
    variant: cfg.variant,
    width: cfg.width,
    stage2: cfg.stage2,
    wg: cfg.wg,
    n: sys.cpu64.length,
    maxAbsErr,
    maxRelErr,
    p99AbsErr,
    // Forward-orbit rows always gate, like affine: the loop has no width
    // sweep, so there is no narrower-than-production row to demote.
    gating: true,
    failures,
    maxGpuMinusCpu: Number.isFinite(maxGpuMinusCpu) ? maxGpuMinusCpu : 0,
    minGpuMinusCpu: Number.isFinite(minGpuMinusCpu) ? minGpuMinusCpu : 0,
    failuresOver,
    // Not meaningful here — surfaceQueries' jittered/uniform/exact layout
    // doesn't describe escapeQueries'/bulbQueries' uniform/boundary/cluster
    // mix. These legs' own query-mix diagnostic is `excluded` below.
    failuresByClass: { jittered: 0, uniform: 0, exact: 0 },
    excluded: sys.cpu64.length - stableCount,
    stabilityExcluded: sys.stabilityExcluded,
    boundaryExcluded: sys.boundaryExcluded,
    chaoticFlips,
    outliers: outliers.length > 0 ? outliers : undefined,
    compileMs,
    gpuMs,
  };
}

/**
 * {@link compareSurfaceAgreement}'s affine4-leg twin (M3): the
 * identical per-row error math and {@link surfaceEvalTol} bound against the
 * COMPOSED f64 oracle values, with `R` from {@link surface4ToleranceR}
 * (the lens-aware radius the query generator already scaled from). The
 * refined beam's mins absorb f32 trajectory flips exactly as the 3D M0
 * ladder's do (the measured verdict for ladder cores) — p99 ~2e-7
 * across every system — so no per-flip machinery exists here. The ONE
 * exclusion is pre-hoc: rows `sys.stable` marked as parked on a
 * beam-selection discontinuity ({@link surface4QueryStable}'s doc carries
 * the measured verdict) never enter the gate, `excluded` reports how many
 * were skipped, and the caller pins that fraction ({@link
 * SURFACE_AFFINE4_EXCLUDED_CAP}) so the classifier can never quietly eat
 * the leg — the M2 escape row's shape, cheaper criterion.
 */
export function compareSurface4Agreement(
  sys: Surface4SystemState,
  cfg: SurfaceKernelConfig,
  gpu: Float32Array,
): SurfaceAgreementRow {
  const R = surface4ToleranceR(sys.de);
  const absErrs: number[] = [];
  let stableCount = 0;
  let maxAbsErr = 0;
  let maxRelErr = 0;
  let failures = 0;
  let maxGpuMinusCpu = -Infinity;
  let minGpuMinusCpu = Infinity;
  let failuresOver = 0;
  for (let i = 0; i < sys.cpu.length; i++) {
    if (!sys.stable[i]) continue;
    stableCount++;
    const cpu = sys.cpu[i];
    const signed = gpu[i] - cpu;
    const err = Math.abs(signed);
    absErrs.push(err);
    if (err > maxAbsErr) maxAbsErr = err;
    if (signed > maxGpuMinusCpu) maxGpuMinusCpu = signed;
    if (signed < minGpuMinusCpu) minGpuMinusCpu = signed;
    const rel = err / Math.max(Math.abs(cpu), 0.05 * R);
    if (rel > maxRelErr) maxRelErr = rel;
    if (err > surfaceEvalTol(cpu, R)) {
      failures++;
      if (signed > 0) failuresOver++;
    }
  }
  absErrs.sort((a, b) => a - b);
  const p99AbsErr =
    absErrs.length > 0
      ? absErrs[Math.min(absErrs.length - 1, Math.floor(0.99 * absErrs.length))]
      : 0;
  return {
    system: sys.name,
    core: cfg.core,
    variant: cfg.variant,
    width: cfg.width,
    stage2: cfg.stage2,
    wg: cfg.wg,
    n: sys.cpu.length,
    maxAbsErr,
    maxRelErr,
    p99AbsErr,
    // Affine4 rows always gate, like affine and escape: the 4D ladder is
    // fixed at the oracle's beamWidth 4, so every row is like against like.
    gating: true,
    failures,
    maxGpuMinusCpu: Number.isFinite(maxGpuMinusCpu) ? maxGpuMinusCpu : 0,
    minGpuMinusCpu: Number.isFinite(minGpuMinusCpu) ? minGpuMinusCpu : 0,
    failuresOver,
    // Not meaningful here — surfaceQueries' jittered/uniform/exact layout
    // doesn't describe affine4Queries' uniform/boundary/cluster mix (the
    // escape rows' convention).
    failuresByClass: { jittered: 0, uniform: 0, exact: 0 },
    excluded: sys.cpu.length - stableCount,
  };
}

/**
 * {@link compareSurface4Agreement}'s fold4-leg twin (M4): the
 * identical per-row error math, {@link surfaceEvalTol} bound, and pre-hoc
 * oracle-continuity exclusion (`sys.cpu`/`sys.stable` already computed
 * against the PLAIN composed oracle — `estimateSurface4Composed(...,
 * false)`, `descendFold4` refine=false). The ONE difference from the
 * fixed-width affine4 ladder: fold4 has a real frontier WIDTH to sweep
 * (`width` is LIVE, surface-de-gpu.ts's module doc), so `gating` mirrors
 * the 3D fold row's own idiom ({@link compareSurfaceAgreement}) instead of
 * affine4's "always gate" — only rows at the CPU oracle's fixed
 * `SURFACE_FOLD_BEAM_WIDTH` frontier width compare like against like;
 * narrower rows are the same narrow-width erosion measurement,
 * informational only.
 */
export function compareSurfaceFold4Agreement(
  sys: Surface4SystemState,
  cfg: SurfaceKernelConfig,
  gpu: Float32Array,
): SurfaceAgreementRow {
  const R = surface4ToleranceR(sys.de);
  const absErrs: number[] = [];
  let stableCount = 0;
  let maxAbsErr = 0;
  let maxRelErr = 0;
  let failures = 0;
  let maxGpuMinusCpu = -Infinity;
  let minGpuMinusCpu = Infinity;
  let failuresOver = 0;
  for (let i = 0; i < sys.cpu.length; i++) {
    if (!sys.stable[i]) continue;
    stableCount++;
    const cpu = sys.cpu[i];
    const signed = gpu[i] - cpu;
    const err = Math.abs(signed);
    absErrs.push(err);
    if (err > maxAbsErr) maxAbsErr = err;
    if (signed > maxGpuMinusCpu) maxGpuMinusCpu = signed;
    if (signed < minGpuMinusCpu) minGpuMinusCpu = signed;
    const rel = err / Math.max(Math.abs(cpu), 0.05 * R);
    if (rel > maxRelErr) maxRelErr = rel;
    if (err > surfaceEvalTol(cpu, R)) {
      failures++;
      if (signed > 0) failuresOver++;
    }
  }
  absErrs.sort((a, b) => a - b);
  const p99AbsErr =
    absErrs.length > 0
      ? absErrs[Math.min(absErrs.length - 1, Math.floor(0.99 * absErrs.length))]
      : 0;
  return {
    system: sys.name,
    core: cfg.core,
    variant: cfg.variant,
    width: cfg.width,
    stage2: cfg.stage2,
    wg: cfg.wg,
    n: sys.cpu.length,
    maxAbsErr,
    maxRelErr,
    p99AbsErr,
    // Unlike affine4's fixed-width-4 ladder, fold4 keeps a real width
    // sweep — the 3D fold row's own gating rule, one dimension up.
    gating: cfg.width === SURFACE_FOLD_BEAM_WIDTH,
    failures,
    maxGpuMinusCpu: Number.isFinite(maxGpuMinusCpu) ? maxGpuMinusCpu : 0,
    minGpuMinusCpu: Number.isFinite(minGpuMinusCpu) ? minGpuMinusCpu : 0,
    failuresOver,
    // Not meaningful here — see compareSurface4Agreement's identical note.
    failuresByClass: { jittered: 0, uniform: 0, exact: 0 },
    excluded: sys.cpu.length - stableCount,
  };
}

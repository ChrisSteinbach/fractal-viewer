/**
 * What Surface's section reports: one row type for each family of legs, and the
 * whole result.
 */
import type {
  SurfaceComputeFrame,
  SurfaceComputeFrameSpec,
} from "../../surface/surface-compute-types";
import type { BenchAdapterInfo, SkippedResult } from "./page";
import type { SphereInversionBenchResults } from "./sphere-inversion-legs";

//
// Pins `src/distance/surface-de-gpu.ts`'s fold-DE compute kernel against
// `estimateDistance` (surface-de.ts, refine=false — the exact estimator the
// kernel mirrors) on real query points, then times the march kernel on
// mandelboxKifs — the brief §3.7 measurement. The section also pins the
// kernel's SECOND descent core: a fold-free system compiles
// `core: "affine"` — the width-4 refined ladder — and is compared against
// `estimateDistanceRefined`, the estimator THAT core mirrors. Which core
// and which oracle is inferred per system from `deHasFolds(de)`, exactly
// as surface-de.ts's own estimators route. Runs only when `?surface=1`
// (after the flame scenarios) or `?surface=only` (instead of them), or via
// its own button; with the param absent the flame pipeline above and
// `computeAgreement` behave bit-for-bit as before.

export type SurfaceVariant = "shared" | "private";

export interface SurfaceKernelConfig {
  /** Which descent body the kernel carries.
   * "fold" is the frontier this section was built around; "affine" is the
   * fixed width-4 refined ladder, where `variant`/`stage2` are inert (the
   * generator ignores them) and `width` is always the ladder's own 4;
   * "escape" is the forward escape-time loop, where `variant`/`stage2` are
   * likewise inert and `width` is carried only for a readable label (the
   * generator ignores it too); "bulb" is that loop's sibling
   * one formula over — the forward triplex-power orbit — with the same
   * inert options for the same reason; "affine4" is that ladder ONE
   * DIMENSION UP behind the view lift — same inert options as "affine",
   * same fixed width 4 (`buildSurfaceDE4`'s `beamWidth`); "fold4" is the
   * fold frontier ONE DIMENSION UP behind the same view lift —
   * `variant` is always "private" (the frontier is function-scope private
   * by construction, module doc) and `width` is LIVE like "fold"'s, so
   * unlike "affine4" it keeps a real width sweep and its own
   * production/informational split. "escape4" is the escape loop ONE
   * DIMENSION UP behind the same view lift the 4D descent cores
   * take — a FORWARD core and a 4D one at once — so it inherits escape's
   * inert `variant`/`stage2`/`width` exactly (the generator ignores all
   * three) and affine4's fixed-width, always-gating row rule. */
  core:
    | "fold"
    | "affine"
    | "escape"
    | "bulb"
    | "affine4"
    | "fold4"
    | "escape4"
    | "menger"
    | "menger4"
    | "sphaira"
    | "sphaira4";
  variant: SurfaceVariant;
  width: number;
  stage2: boolean;
  wg: number;
}

/** One query-level disagreement on a forward-orbit agreement row —
 * {@link SurfaceAgreementRow.outliers}' entry shape. Enough to re-run the
 * orbit CPU-side (`docs/gpu-bench-surface.md`'s calibration sections) and
 * name the exit-step structure without a second GPU run. */
export interface SurfaceAgreementOutlier {
  /** The query's index in the fixture's own query list. */
  i: number;
  q: [number, number, number];
  /** The f64 oracle's value (the comparison base). */
  cpu64: number;
  /** The GPU's value. */
  gpu: number;
  /** The fround twin's value AT the query. */
  twin: number;
  /** `surfaceEvalTol(cpu64, R)` — the tolerance the query missed. */
  tol: number;
  /** True when the ±1..4-ULP walk verified the GPU's value (the row
   * counted it a `chaoticFlips` entry), false when it stands a failure. */
  ulpVerified: boolean;
}

export interface SurfaceAgreementRow {
  system: string;
  core:
    | "fold"
    | "affine"
    | "escape"
    | "bulb"
    | "affine4"
    | "fold4"
    | "escape4"
    | "menger"
    | "menger4"
    | "sphaira"
    | "sphaira4";
  variant: SurfaceVariant;
  width: number;
  stage2: boolean;
  wg: number;
  n: number;
  maxAbsErr: number;
  /** Max of `absErr / max(|cpu|, 0.05·R)` — the tolerance's own scale. */
  maxRelErr: number;
  p99AbsErr: number;
  /** Whether this row gates the section verdict. The CPU oracle's fold
   * frontier width is the FIXED module constant
   * `SURFACE_FOLD_BEAM_WIDTH` (12) — `estimateDistance` cannot be built
   * narrower (the beam-width sweep rewrote the source to change it) — so
   * only rows at exactly that width compare like against like. Narrower
   * kernel widths are still run as an INFORMATIONAL measurement of the
   * narrow-width erosion (a real, expected estimator difference, not
   * kernel disagreement). AFFINE-core rows always gate:
   * their ladder is fixed at {@link SURFACE_AFFINE_LADDER_WIDTH}, which
   * IS the oracle's production `beamWidth`, so there is no width sweep
   * and every row is like against like. Escape and affine4 rows gate the
   * same way — neither has a width to sweep — and so do ESCAPE4 rows,
   * for the escape row's reason rather than the affine one's: a forward
   * orbit has no frontier at all. FOLD4 rows gate like "fold"'s, not
   * affine4's: the fold frontier's production width is the same fixed
   * `SURFACE_FOLD_BEAM_WIDTH` constant, one dimension up, so only rows at
   * that width compare like against like — narrower rows are the same
   * narrow-width erosion measurement, informational only. The M5 LENS
   * leg's rows gate exactly like whichever core the lens wraps — a
   * `core: "affine4"` lens row always gates, a `core: "fold4"` one only at
   * `SURFACE_FOLD_BEAM_WIDTH` — since {@link compareSurface4Agreement}/
   * {@link compareSurfaceFold4Agreement} read `cfg.core`/`cfg.width` alone
   * and never look at whether a lens rides along. */
  gating: boolean;
  /** Queries whose error exceeded
   * `max(2e-4·R, 2e-3·max(|cpu|, 0.05·R))` — any nonzero count on a
   * GATING row fails the section verdict; on non-gating rows it counts
   * the expected width-erosion excursions. */
  failures: number;
  /** Appended swirl Balloon rows: strict echo winners in the CPU query mix.
   * Both terms must win somewhere, so a compiled but inert union cannot pass. */
  shellQueries?: number;
  /** Error-distribution report (diagnosis, not gating): the most positive
   * and most negative `gpu − cpu`. At a width NARROWER than the oracle's
   * both signs are pure width effects, per the descendFold doc: silent
   * in-sphere floor-0 drops lose the true ancestor chain and OVERSHOOT (gpu
   * > cpu — the pure-fold branch sweep measured exactly this on-attractor),
   * while drop-folded escaped certificates freeze shallow and
   * UNDER-estimate
   * ("loses tightness, never validity"). At the production width both
   * must vanish into f32 noise. */
  maxGpuMinusCpu: number;
  minGpuMinusCpu: number;
  /** Failures where the GPU OVER-estimated (gpu > cpu) — the dangerous
   * direction for a distance bound. */
  failuresOver: number;
  /** Failures split by the query mix's deterministic layout: first 400
   * jittered, next 200 uniform, last 100 exact on-attractor. Always zeros
   * on an escape row — `escapeQueries`' uniform/boundary/cluster mix
   * doesn't share this layout, and `excluded` below is that leg's own
   * query-mix diagnostic. */
  failuresByClass: { jittered: number; uniform: number; exact: number };
  /** The escape, affine4, fold4, M5 lens4, bulb and escape4 legs:
   * queries a pre-hoc stability gate excluded before computing `failures`
   * — `n - stableCount`. The THREE FORWARD legs' gate is the f32-vs-f64
   * orbit ensemble (`compareSurfaceForwardAgreement`'s doc); the
   * affine4, fold4 AND lens4 legs' is the SAME oracle-continuity classifier
   * ({@link surface4QueryStable} — bisection queries parked on
   * beam-selection discontinuities), evaluated against whichever composed
   * oracle that system's `refined` flag selects (fold4 and lens4-over-fold
   * PLAIN `estimateDistance4`; affine4 and lens4-over-affine
   * `estimateDistance4Refined`) — the lens argmin adds its OWN
   * discontinuity set on top, so a lens4 row's exclusion count typically
   * runs higher than its non-lensed counterpart, per
   * {@link SURFACE_LENS4_EXCLUDED_CAP}'s doc. `undefined` on every 3D
   * fold/affine/lens row (nothing is ever excluded there). */
  excluded?: number;
  /** The FORWARD-orbit legs: the one-ULP ensemble's own exclusion count
   * ({@link SurfaceForwardSystemState.stabilityExcluded}) — the population
   * the `SURFACE_ESCAPE_EXCLUDED_CAP`-class caps bind, and exactly what
   * `excluded` was before the boundary rings existed. Equal to `excluded`
   * on the bulb leg and on every row predating the rings. */
  stabilityExcluded?: number;
  /** The escape and escape4 legs: queries the one-ULP ensemble passed but
   * a boundary ring excluded ({@link SurfaceForwardSystemState.
   * boundaryExcluded}) — capped by `SURFACE_ESCAPE_BOUNDARY_EXCLUDED_CAP`.
   * 0 on the bulb leg and on every row predating the rings. */
  boundaryExcluded?: number;
  /** The FORWARD-orbit legs only (escape, bulb, escape4):
   * stable-classified failures POST-HOC verified as shadow flips (the GPU's
   * value matched a 1..4-ULP neighbor orbit's fround value —
   * {@link forwardShadowFlipVerified}); excluded from `failures` but
   * capped ({@link SURFACE_ESCAPE_FLIP_CAP} /
   * {@link SURFACE_BULB_FLIP_CAP} — the escape4 leg reuses the escape
   * one, since it runs the same orbit one dimension up). */
  chaoticFlips?: number;
  /** The FORWARD-orbit legs only, and only when a row's disagreement
   * population is non-empty: the query-level detail the adapter-
   * calibration questions ask (`docs/gpu-bench-surface.md`'s classifier
   * sections — every one of them had to re-derive which queries moved).
   * One entry per stable query whose GPU value missed tolerance (a
   * `chaoticFlips` entry or a failure), capped at 24; a quiet row emits
   * no field. */
  outliers?: SurfaceAgreementOutlier[];
  /** The FORWARD-orbit legs only: the shared core pipeline's compile time
   * (identical across every row of a leg — one pipeline serves all its
   * systems, like the M0 affine leg's). */
  compileMs?: number;
  /** The FORWARD-orbit legs only: this system's own GPU dispatch wall
   * time. */
  gpuMs?: number;
}

interface SurfaceCrossCheckRow {
  /** "shared-vs-private": identical (width, stage2) must be EXACTLY equal
   * (same arithmetic, different frontier storage) — mismatches fail the
   * verdict. "stage2-on-vs-off": informational only — the branch-and-bound
   * stage-2 skips are value no-ops in exact arithmetic, but f32 rounding
   * may flip marginal frontier insertions, so deltas are reported, never
   * gated. "slabext-on-vs-off": the fold4 leg's `slabExt` A/B on
   * `fold4Boxfold` (`sliceHalfW` 0) — `segmentRadius4(q, 0)` is `length(q)`
   * bit for bit there (surface-de-gpu.ts's `slabExt` doc), so this is
   * TOLERANCE-gated like the opt-in aff4 sweep leg's own slab/no-slab
   * check ({@link SURFACE_AFF4_SWEEP_TOL_FACTOR}), not `shared-vs-private`'s
   * exact-equality rule — mismatches past tolerance fail the verdict
   * through the section's own `fold4SlabExtFailed` flag, not the generic
   * any-mismatch cross-check gate. "cover-on-vs-noslab": the M5b cover
   * leg's analog on its own `sliceHalfW` 0 rows — the cover wrapper's
   * `params.sliceHalfW <= 0.0` branch IS the point body, so the covered
   * kernel and the `slabExt: false` kernel must agree within the same
   * tolerance; mismatches past it fail through `cover4IdentityFailed`. */
  kind:
    | "shared-vs-private"
    | "stage2-on-vs-off"
    | "slabext-on-vs-off"
    | "cover-on-vs-noslab"
    | "tiled-slab-on-vs-noslab"
    | "tiled-cover-on-vs-noslab";
  system: string;
  width: number;
  n: number;
  mismatches: number;
  maxDelta: number;
  note: string;
}

export interface SurfaceTimingRow {
  variant: SurfaceVariant;
  width: number;
  stage2: boolean;
  wg: number;
  rays: number;
  hits: number;
  miss: number;
  exhausted: number;
  activeRemaining: number;
  meanSteps: number;
  /** Σ per-pass performance.now() span submit → onSubmittedWorkDone. */
  gpuMs: number;
  wallMs: number;
  /** Shader-module + pipeline creation time — the headline number against
   * the WebGL fold tracer's ~25s links. */
  compileMs: number;
  passes: number;
  truncated: boolean;
  completedFraction?: number;
  /** `gpuMs / fractionOfRayStepsDone` where the fraction assumes every
   * still-active ray runs to the full step budget — an EXTRAPOLATION, not a
   * measurement. */
  extrapolatedMs?: number;
  gpuHitRate?: number;
  cpuHitRate?: number;
  /** "suspect" when |gpuHitRate − cpuHitRate| > 0.15 on the sampled pixels
   * — informational (f32 trajectories legitimately diverge; only a gross
   * mismatch matters). */
  sanity?: "ok" | "suspect" | "skipped (truncated)";
}

/**
 * Leg A — the march-unproject agreement gate: the app path's ray
 * derivation (`rays:"unproject"`, dirs from ShadeParams.invProjView, the
 * exact kernel config `SurfaceComputeRenderer` compiles) marched to
 * completion and compared per ray against a CPU emulator that derives rays
 * by the SAME f32 unproject arithmetic and then runs `surfaceCpuMarch`'s
 * loop on the plain-`estimateDistance` oracle. GATING: any `failures` (or a
 * truncated march, which verifies nothing) fails the section.
 */
export interface SurfaceUnprojectRow {
  system: string;
  /** Strict scalar/probe attribution at CPU hit endpoints. Present only on
   * finite Balloon rows; both source and shell must actually be visible. */
  finiteBalloonHits?: { source: number; shell: number };
  width: number;
  wg: number;
  rasterWidth: number;
  rasterHeight: number;
  rays: number;
  /** Rays whose terminal status (hit/miss/exhausted) differs. */
  statusMismatches: number;
  /** Status mismatches excluded from the gate per {@link boundaryFlipRule}:
   * CPU and GPU tracked the same trajectory (final `t` within the hit-t
   * tolerance) and only classified its terminal event differently —
   * f32-vs-f64 noise at the hit floor / sphere exit / budget edge, not ray
   * or estimator disagreement. */
  boundaryFlips: number;
  /** Status mismatches where exactly one side HIT, excluded from the gate
   * per {@link boundaryFlipRule} clause (c): the CPU march's own closest
   * approach lands at the hitting side's `t` (same trajectory, same point)
   * within a factor of {@link SURFACE_SILHOUETTE_RATIO_BAND} of the
   * acceptance threshold, so which side of `d < eps` each arithmetic landed
   * on is f32-vs-f64 noise rather than estimator disagreement. Kept apart
   * from {@link boundaryFlips} — that rule proves same trajectory via a
   * shared terminal `t`, which a hit-vs-miss pair can never have, since the
   * miss runs on to the sphere exit. Measured: 1 ray per leg on Iris Xe
   * (0.6% and 2% of eps from the threshold).
   *
   * READ THE COUNT, not just the verdict. Each flip is individually noise,
   * but the rule excuses them one ray at a time and cannot see a pattern:
   * an eps or hit-floor that differed between the two sides would flip
   * every silhouette ray in the SAME direction and still be excluded here,
   * showing up only as a count in the dozens against a `gpuHits`/`cpuHits`
   * imbalance to match. That is why this is its own field rather than
   * folded into {@link boundaryFlips}. */
  silhouetteFlips: number;
  /** The exclusion rule, verbatim, so the row is self-reporting. */
  boundaryFlipRule: string;
  /** Max |gpuT − cpuT| over rays where BOTH sides hit — corridor matches
   * included, so a nonzero match count can legitimately show a large max. */
  maxAbsT: number;
  /** Rays where both sides hit but their sampled terminal t differs, while
   * the strict CPU oracle confirms some on-ray `d < eps` point inside the
   * existing t tolerance. This directly compares output geometry rather
   * than requiring a discontinuous DE's marcher to sample the same sheet. */
  hitTCorridorMatches: number;
  /** Smaller of the hard-seven and three-percent caps for corridor matches. */
  hitTCorridorCap: number;
  /** Rays on which both CPU and GPU report HIT. */
  bothHits: number;
  /** Both-hit rays whose |gpuT − cpuT| exceeded the eval gate's tolerance
   * formula applied to the hit distance —
   * `max(2e-4·R, 2e-3·max(|cpuT|, 0.05·R))` — AND whose GPU endpoint the
   * oracle could NOT confirm on-surface: real disagreement. */
  hitTFailures: number;
  /** Unexcluded status/depth failures plus any corridor matches over their
   * prevalence cap; any nonzero fails the section. */
  failures: number;
  /** Per-ray evidence persisted in JSON as well as logged. Failure and
   * informational diagnostics have separate caps so exclusions cannot hide
   * the first real failure. */
  diagnostics: string[];
  gpuHits: number;
  cpuHits: number;
  compileMs: number;
  gpuMs: number;
  passes: number;
  truncated: boolean;
}

/**
 * Leg B — one end-to-end frame through the PRODUCTION
 * `SurfaceComputeRenderer` (march slices + shade batches, the app's exact
 * host loop), presented onto a canvas the headless runner screenshots.
 * Informational, except: zero hit rays on a REAL adapter, or a null
 * `renderFrame`, fail the section (see the verdict computation).
 */
export interface SurfaceComputeFrameRow {
  width: number;
  height: number;
  /** The production renderer's OWN adapter disclosure. Its create() call
   * acquires independently from the Surface section's standalone device. */
  adapterLabel?: string;
  software?: boolean;
  wallMs: number;
  gpuMs: number;
  passes: number;
  truncated: boolean;
  counts: { hit: number; miss: number; exhausted: number; active: number };
  /** Escape frame leg only: whole-frame GPU hit rate vs a
   * strided CPU sanity march's rate — the timing legs' rate-band idiom in
   * place of a per-pixel comparison (see the leg's design comment). */
  sanityGpuHitRate?: number;
  sanityCpuHitRate?: number;
  /** Same-pixel stride comparison used by the mesh-atlas leg. */
  sanitySamples?: number;
  sanityHitMismatches?: number;
  sanityMismatchRate?: number;
  /** ifs4 frame leg only (the fold4 invocation gets one too, same leg
   * function): a SECOND frame rendered by the SAME renderer at a different
   * `view4` (rotated rotor, different w0) — the per-frame view-repack proof
   * (`spec.view4` is per-renderFrame state,
   * exactly scene.ts's live rotor/slice contract). Same numbers as the
   * primary frame's, gated by the call site under the same rules. */
  view2?: {
    wallMs: number;
    gpuMs: number;
    passes: number;
    truncated: boolean;
    counts: { hit: number; miss: number; exhausted: number; active: number };
    sanityGpuHitRate: number;
    sanityCpuHitRate: number;
  };
}

/**
 * Leg B's GROUND-PLANE row — one end-to-end frame through a
 * `groundPlane: true` kernel, whose whole point is the fifth ray status.
 * Its own row type rather than a widened {@link SurfaceComputeFrameRow}
 * because `counts.plane` is the measurement here (every other frame leg's
 * plane tally is structurally 0), and because the leg reports TWO rates
 * against the CPU sanity march instead of one.
 */
export interface SurfacePlaneFrameRow {
  system: string;
  width: number;
  height: number;
  wallMs: number;
  gpuMs: number;
  passes: number;
  truncated: boolean;
  counts: {
    hit: number;
    miss: number;
    exhausted: number;
    active: number;
    plane: number;
  };
  /** The floor the kernel was packed with, in world units — surface-scene-systems.ts's
   * `surfaceGroundPlaneSpec` numbers for this system's session ball, echoed
   * so a row is readable without re-deriving them. */
  plane: { y: number; fadeStart: number; fadeEnd: number; ballRadius: number };
  /** Whole-frame GPU hit rate vs the strided CPU sanity march's, the
   * {@link runSurfaceComputeFrameEscapeLeg} band idiom. */
  sanityGpuHitRate: number;
  sanityCpuHitRate: number;
  /** The same comparison for the PLANE status: GPU `counts.plane` over the
   * raster vs the CPU march's own plane classification over its stride
   * sample. Gated by the same band — see the leg's doc. */
  sanityGpuPlaneRate: number;
  sanityCpuPlaneRate: number;
  /** Rays the CPU sanity march sampled (stride
   * {@link SURFACE_SANITY_STRIDE} in both axes) — the denominator behind
   * both `sanityCpu*` rates, and the band's own noise scale. */
  sanitySamples: number;
}

/** One arm's {@link SurfaceComputeFrame} timing/status, sliced for a
 * {@link SurfaceShadeAbRow}. */
export interface ShadeAbArmResult {
  wallMs: number;
  gpuMs: number;
  marchMs: number;
  shadeMs: number;
  passes: number;
  truncated: boolean;
  counts: { hit: number; miss: number; exhausted: number; active: number };
}

/**
 * The shade probe-width A/B leg — one row per (pose, probe width): the
 * PRODUCTION `SurfaceComputeRenderer` at shipped-parity (`shadeDeWidth =
 * SURFACE_FOLD_BEAM_WIDTH`, "baseline") against a cheap-shade-probe-width
 * renderer ("cheap"), same DE/frame-spec/raster otherwise. Purely
 * informational (see `runSurfaceShadeAbLeg`'s doc) — this is where the
 * probe-width verdict was measured, not a section gate.
 */
export interface SurfaceShadeAbRow {
  pose: "standard" | "near";
  probeWidth: number;
  raster: { width: number; height: number };
  baseline: ShadeAbArmResult;
  cheap: ShadeAbArmResult;
  diff: {
    /** Pixels where any of R/G/B differs at all (not just over the report
     * threshold below). */
    diffPixels: number;
    totalPixels: number;
    /** Mean |Δ| over R/G/B, averaged over `diffPixels` ONLY — background/
     * agreeing pixels are identical by construction (identical march
     * kernel, identical per-pixel hash dither in both arms) and would
     * dilute an all-pixels mean toward ~0 regardless of how different the
     * actually-shaded pixels are. */
    meanAbsDeltaDiffPixels: number;
    /** Largest single-channel |Δ| over every pixel. */
    maxAbsDelta: number;
    /** Percent of ALL pixels (not just `diffPixels`) whose largest channel
     * delta exceeds {@link SURFACE_SHADE_AB_DIFF_THRESHOLD}. */
    pctPixelsOver8: number;
  };
  /** The two arms' terminal ray-status tallies (`counts`) disagree. The
   * march kernel and its ray derivation are IDENTICAL between arms (only
   * the shade probe width differs) and the hash dither is per-pixel
   * deterministic, so hit sets must match by construction — a mismatch
   * here is a march determinism bug, not a shading difference. Surfaced
   * prominently, never gated (this leg is informational). */
  hitMismatch: boolean;
  /** Set when either arm's frame resolved null (superseded/lost) or
   * truncated — the diff numbers above are still computed where possible
   * but are not a fair like-for-like comparison. */
  suspect?: boolean;
  reason?: string;
}

/**
 * The 4D kernel-cost opt-in sweep leg — one (order, core, variant, maps)
 * timing row. `usPerQuery` is derived from `minMs` (the
 * least-noise-contaminated estimate of the kernel's own cost), not
 * `meanMs`. `reps` is normally {@link SURFACE_AFF4_SWEEP_REPS}, but reads
 * lower when a timed dispatch
 * blew past {@link SURFACE_AFF4_SWEEP_REP_CAP_MS} and the loop stopped
 * early — `minMs`/`meanMs` still cover exactly the reps that ran. `core`
 * and `maps` are the two probe axes this row can vary over independently
 * of `variant`: `core` picks which descent body (`affine4`'s fixed-width
 * refined ladder or `fold4`'s fold frontier) generated it, and `maps`
 * picks which address space its per-map data was bound from
 * (`surface-de-gpu.ts`'s `mapsUniform` option doc) — `variant` stays
 * `"slab"` only for `core: "affine4"` (fold4 runs noslab-only in this
 * leg; see `runSurfaceAff4SweepLeg`'s doc). `n` is this row's OWN adaptive
 * batch size (the leg's doc's pilot → batch derivation), not a fixed
 * constant — it varies by (order, core) but is identical across every arm
 * of the same (order, core) pair, keeping A/B comparisons apples-to-apples.
 */
export interface SurfaceAff4SweepRow {
  order: number;
  core: "affine4" | "fold4";
  variant: "slab" | "noslab";
  maps: "storage" | "uniform";
  n: number;
  reps: number;
  minMs: number;
  meanMs: number;
  usPerQuery: number;
}

/**
 * The 4D kernel-cost opt-in sweep leg — one order's exact-equality check
 * between two kernel variants that are expected to agree bit for bit (see
 * {@link SURFACE_AFF4_SWEEP_TOL_FACTOR}'s doc for why). `pair` names which
 * two arms are being compared: `"slab-vs-noslab"` is the original affine4
 * register-pressure A/B; `"affine4-uniform-vs-storage"` and
 * `"fold4-uniform-vs-storage"` are the maps-load probe, one per core, each
 * comparing that core's noslab-uniform arm against its own noslab-storage
 * arm. `withinTolerance` false means the leg fails the
 * section — see `runSurfaceAff4SweepLeg`'s doc.
 */
export interface SurfaceAff4SweepAgreement {
  order: number;
  pair:
    | "slab-vs-noslab"
    | "affine4-uniform-vs-storage"
    | "fold4-uniform-vs-storage";
  n: number;
  mismatches: number;
  maxAbs: number;
  withinTolerance: boolean;
}

/**
 * The 4D kernel-cost opt-in sweep leg's structured result
 * (`config.aff4Sweep`, `surfaceAff4Sweep=1`) — see
 * `runSurfaceAff4SweepLeg`'s doc for what it measures. Every row/agreement
 * entry is duplicated as a human-readable line in `results.notes` (the
 * `computeFrame4` leg's dual-reporting convention), so a headless run's
 * stdout discloses it via the existing `note:` printer without a bespoke
 * stdout formatter.
 */
export interface SurfaceAff4SweepResult {
  rows: SurfaceAff4SweepRow[];
  agreement: SurfaceAff4SweepAgreement[];
  /** The leg's five pipelines each compile once and serve every order (the
   * kernel text is order-independent — symmetry order is a params value,
   * not a codegen option), keyed
   * `"affine4-slab" | "affine4-noslab" | "affine4-noslab-uniform" |
   * "fold4-noslab" | "fold4-noslab-uniform"`. */
  compileMs: Record<string, number>;
}

/** The device-sanity tripwire's result — see
 * {@link createSurfaceCanary}'s doc for the mechanism and the incident it
 * exists for. Present whenever the canary armed (absent = canary disabled,
 * with the reason in `notes`). */
export interface SurfaceDeviceSanityResult {
  /** Clean boundary checks completed (one per leg banner below, plus the
   * final one right before the verdict rollup). */
  checks: number;
  /** Canary query count — the number of f32 values bit-compared per check. */
  n: number;
  /** Set when the tripwire fired: the boundary label of the leg the device
   * upset was detected AFTER (rows from that leg and later are suspect;
   * earlier legs re-verified the canary clean). */
  trippedAt?: string;
  /** Human-readable trip detail (drift counts, device.lost reason, …) —
   * duplicated into `notes` so headless stdout discloses it. */
  detail?: string;
}

/** One transport agreement leg's row (`runSurfaceTransportAgreementLegs`):
 * the emitted optics body's boundary query and replay trace pinned per
 * kernel core against `surface-transport-fixture.ts`'s CPU twin over the
 * deterministic probe set. A mismatch THROWS (the leg fails closed), so a
 * row only ever lands with both agreement flags true — they record what
 * was compared, not a tolerance outcome. */
/** One transport agreement row as the run's notes print it. */
export function surfaceTransportAgreementNote(
  row: SurfaceTransportAgreementRow,
): string {
  return (
    `transport agreement ${row.core} × ${row.system} [${row.backend}, ${row.opticsSoundness}]: queries=${String(row.queries)} ` +
    `boundaryAgree=${String(row.boundaryAgree)} traceAgree=${String(row.traceAgree)} ` +
    `maxRadianceDelta=${row.maxRadianceDelta.toExponential(2)} ` +
    `maxResidualDelta=${row.maxResidualDelta.toExponential(2)} ` +
    `maxNormalDelta=${row.maxNormalDelta.toExponential(2)} ` +
    (row.maxShadowDelta !== undefined
      ? `maxShadowDelta=${row.maxShadowDelta.toExponential(2)} `
      : "") +
    (row.maxDisplacementDelta !== undefined
      ? `maxDisplacementDelta=${row.maxDisplacementDelta.toExponential(2)} `
      : "") +
    `compileMs=${String(Math.round(row.compileMs))}`
  );
}

export interface SurfaceTransportAgreementRow {
  core: SurfaceKernelConfig["core"] | "sphereInv" | "sphereInv4";
  /** The DE the leg drove (the section's own fixture system name). */
  system: string;
  /** The boundary backend the leg pinned ({@link SurfaceTransportLegSpec}). */
  backend: SurfaceTransportLegBackend;
  opticsSoundness: "resolving";
  compileMs: number;
  /** Total control queries dispatched: one trace + two boundary probes
   * per hit ray (padded to the workgroup multiple for dispatch). */
  queries: number;
  boundaryAgree: boolean;
  traceAgree: boolean;
  /** Max per-channel |gpu − cpu| over the trace probes' radiance. */
  maxRadianceDelta: number;
  /** Max |gpu − cpu| over the trace probes' residual. */
  maxResidualDelta: number;
  /** Max per-channel |gpu − cpu| over the boundary probes' optical
   * normals (f32 taps at a fractal surface — the loosest of the three). */
  maxNormalDelta: number;
  /** Closed-solid rows only: max per-channel |gpu − cpu| over the shadow
   * probes' straight visibility (the corridor fix), which includes the
   * analytic control's delta (the twin's tolerance is the tighter of
   * the two pins). */
  maxShadowDelta?: number;
  /** Closed-solid rows only: max per-channel |gpu − cpu| over the
   * terminal-displacement probes (the smoothed normal and the virtual
   * parallel slab's lateral offset, the accepted bounded distortion
   * model). */
  maxDisplacementDelta?: number;
  /** Count of probes excluded by the capped ULP ensemble. */
  flipsExcluded: number;
}

export interface SurfaceDeResults {
  /** Exact finite camera-boundary status/depth versus independent f64
   * occupied-cell interval unions, through the real marchRays entry. */
  /** The sphere-inversion cores' legs (`sphere-inversion-legs.ts`):
   * compile matrix, eval agreement, march agreement, production frames and
   * eval timing. Any gate failure fails the section. */
  sphereInversion?: SphereInversionBenchResults;
  /** `"device-unreliable"` means the device-sanity canary tripped mid-run:
   * numeric rows in this result are NOT evidence of a kernel defect —
   * rerun on a quiet machine. The node driver refuses to exit
   * green on it (exit 2, the "refusing to report success" convention). */
  verdict: "pass" | "fail" | "skipped" | "device-unreliable";
  reason?: string;
  adapter: BenchAdapterInfo | null;
  limits: Record<string, number>;
  agreement: SurfaceAgreementRow[];
  crossChecks: SurfaceCrossCheckRow[];
  timing: SurfaceTimingRow[];
  /** Leg A (gating) — absent until the leg runs; SkippedResult when
   * it could not run (the error is also in notes, and the verdict fails). */
  marchUnproject?: SurfaceUnprojectRow | SkippedResult;
  /** Stage C: leg A over the post-bearing lens field class
   * (lensBoxfoldPostOverAffine) — a posted affine core under a posted
   * boxfold lens, marched by the app's exact ray derivation. Gates like
   * {@link marchUnproject}. */
  marchUnprojectLens?: SurfaceUnprojectRow | SkippedResult;
  /** balloonMarch: leg A over the balloon inverted-union — one fold
   * system's kernel with `balloon: true` at the rest regime
   * (R = 1.6, the state that persists — the balloon spike's regimes),
   * marched by the app's exact ray derivation through the balloon march
   * entry (no visible-sphere gate, `t = 0` start, the oracle's far cap)
   * against the CPU emulator's balloon arm (the union DE over the same
   * core-routed estimator). Gates like {@link marchUnproject}, the
   * silhouette-flip exclusion machinery included. */
  marchUnprojectBalloon?: SurfaceUnprojectRow | SkippedResult;
  /** Leg A over the condensation field class: Gearworks through the affine
   * descent with its code-generated gear SDF, packed emitter record and
   * all-depth band. Same per-ray CPU/GPU gate as {@link marchUnproject};
   * appended as a new leg so the older fold/lens/balloon baselines do not
   * change fixtures or ordering. */
  marchUnprojectCondensation?: SurfaceUnprojectRow | SkippedResult;
  /** The shipped Sponge of Ferns scheduled hybrid through the app's
   * unproject march path. In addition to ordinary per-ray agreement this
   * row must complete real work and produce a mixed hit/background raster;
   * compilation-only and empty/full frames fail as vacuous. */
  marchUnprojectSchedule?: SurfaceUnprojectRow | SkippedResult;
  /** The shipped isolated Fern | Sponge xaos graph through the app's
   * unproject march path. Requires a dispatched, completed, agreeing mixed
   * hit/background result; its source is compiled with an explicit chaos
   * spec so the classic all-paths kernel cannot satisfy this row. */
  marchUnprojectChaos?: SurfaceUnprojectRow | SkippedResult;
  /** Every swirl base core, in both dimensions, with and without Balloon.
   * Uses the established per-ray agreement thresholds and step budget. */
  marchUnprojectSwirl?: SurfaceUnprojectRow[];
  /** Browser-qualified finite A3/A4 geometry through the same numerical
   * ray gate, with strict source/shell witnesses on the actual hit rays. */
  marchUnprojectFiniteBalloon?: SurfaceUnprojectRow[];
  /** Posted swirl + Balloon + pattern through the production marcher and
   * shade/probe pipeline, one frame per dimensional/base-core combination. */
  computeFrameSwirl?: (SurfaceComputeFrameRow & { system: string })[];
  computeFrameFiniteBalloon?: (SurfaceComputeFrameRow & { system: string })[];
  /** Leg B (informational + canvas artifact) — absent until run;
   * SkippedResult when mandelboxKifs was excluded or the renderer broke. */
  computeFrame?: SurfaceComputeFrameRow | SkippedResult;
  /** Production SurfaceComputeRenderer over the shipped scheduled hybrid.
   * Gates activation/useful geometry on every adapter; a real-GPU frame
   * must also complete with HIT and MISS and no EXHAUSTED/ACTIVE rays. */
  computeFrameSchedule?: SurfaceComputeFrameRow | SkippedResult;
  /** Production SurfaceComputeRenderer over the isolated Fern | Sponge
   * graph. Every adapter must dispatch and find geometry; real hardware
   * must finish with a clean HIT/MISS terminal mix. */
  computeFrameChaos?: SurfaceComputeFrameRow | SkippedResult;
  /** Stage C: leg B over the lens field class — the PRODUCTION
   * SurfaceComputeRenderer on lensBoxfoldPostOverAffine (posted affine
   * core + posted boxfold lens, branch-scaled priors). Gates like
   * {@link computeFrame} (zero hits on real hardware fails). */
  computeFrameLens?: SurfaceComputeFrameRow | SkippedResult;
  /** Tier-3 mesh condensation through the PRODUCTION renderer: Star Foundry
   * makes binding 11's R32F atlas live in both march and shade kernels, then
   * a strided CPU Surface march gates the completed frame's same-pixel hit
   * mask. Kept separate from the direct M8 eval leg because that older 0..3
   * bind-group fixture intentionally has no texture binding. */
  computeFrameMesh?: SurfaceComputeFrameRow | SkippedResult;
  /** Leg B over the escape class — the PRODUCTION renderer on
   * escMandelbox through `{ kind: "escape" }` (forward-orbit core, no
   * maps buffer, unscaled priors). Gates like {@link computeFrame}, plus
   * the strided CPU sanity march's hit-rate band on real hardware. */
  computeFrameEscape?: SurfaceComputeFrameRow | SkippedResult;
  /** {@link computeFrameEscape} over a CROSS-FAMILY chain
   * (`escChainBulb` — mandelbox -> triplex power). Same leg, same gates,
   * one thing the M2 eval leg above cannot reach: the HIT-INFO body's
   * power branch and its `log(log r / log R) / log d` escape count, which
   * the value body has no counterpart for. It also renders the claim the
   * cross-family power links actually make — that a document holding a
   * Mandelbox and a Mandelbulb reaches the production renderer through the
   * existing `{ kind: "escape" }` target — end to end.
   *
   * NOT a substitute for the eval row, and it is worth being explicit
   * about that: the fear going in was that a power link's `8·r⁷` noise
   * growth would blow past the eval leg's exclusion/flip caps and force
   * the rows onto this rate band instead. Measured, it did not (see the
   * cross-family fixture block's numbers), so both gates cover them.
   *
   * MEASURED: real Iris, 256x144 in 247ms wall / 202ms GPU, 41 passes, 0
   * exhausted, 8205 hits — GPU rate 0.223 against the CPU sanity march's
   * 0.226; SwiftShader, 96x54 in 132ms, 28 passes, 1155 hits, 0.223
   * against 0.202. The two adapters agree on the rate to three decimals,
   * and the row carries one result beyond agreement: at the harness pose
   * this cross-family chain draws 0.223 of its rays against the FOLD
   * sibling `escMandelbox`'s 0.153, i.e. a mandelbox-plus-Mandelbulb
   * chain is DENSER than the mandelbox alone — one more measurement
   * against the stiffness prediction that a power link renders a chain
   * marginal or empty (escape-de.ts's POWER LINKS ARE STIFF paragraph,
   * whose own ball-fill and ray-hit tables refute it from the CPU side).
   * NOTE the same stdout caveat as {@link computeFrame4}: the runner's
   * printer predates this field, so the row also lands in `notes`. */
  computeFrameEscapeXfam?: SurfaceComputeFrameRow | SkippedResult;
  /** Stage B2: leg B over the ifs4 class — the PRODUCTION
   * renderer on aff4Kaleido through `{ kind: "ifs4" }` (affine4 ladder
   * core, GpuMap4 maps, the REQUIRED `view4` spec field), plus a
   * second-view4 frame from the same renderer ({@link
   * SurfaceComputeFrameRow.view2}). Gates like {@link computeFrameEscape}
   * — zero hits on real hardware, the rate band on untruncated frames —
   * plus ONE strengthened clause: a COMPLETED frame with zero hits while
   * the CPU sanity march hit fails on ANY adapter. The kaleido slice's
   * correct rates are SPARSE (~0.02-0.04 at the harness pose — a twisted
   * order-3 sweep of two ~0.5-scale maps is dust), so the 0.15 band alone
   * cannot tell broken-empty from correct-sparse there; completed-empty
   * against CPU-found hits is deterministic breakage evidence, not
   * slowness. NOTE: the headless runner's stdout printer predates this
   * field — the row also lands in `notes` (the frame-row voice) so the
   * run's summary discloses it; results.json carries the full row. */
  computeFrame4?: SurfaceComputeFrameRow | SkippedResult;
  /** {@link computeFrame4}'s fold4 twin — the SAME leg
   * body ({@link runSurfaceComputeFrame4Leg}) on `fold4Boxfold` instead of
   * `aff4Kaleido`. An `ifs4` target whose DE carries fold maps routes
   * `SurfaceComputeRenderer.create` to `core: "fold4"` on its own
   * (`deHasFolds4`, surface-compute-plan.ts) — nothing in the leg is
   * aff4Kaleido-specific — so this pins the SAME production loop (4-pipeline
   * compile, fold-fan prior scaling, march slices, shade batches, per-frame
   * view4 repack) through the fold4 core the way {@link computeFrame4} pins
   * it through affine4's. The CPU sanity march switches to the matching
   * plain estimator (`surface4CpuSanityRate`'s `refined = false` here).
   * Same gates as {@link computeFrame4}, verbatim — zero hits on real
   * hardware, the rate band on untruncated frames, and the
   * completed-empty-vs-CPU-hits clause. Same dual notes/results.json
   * reporting. */
  computeFrame4Fold?: SurfaceComputeFrameRow | SkippedResult;
  /** Ground-plane opt-in leg (`config.planeFrame`, `surfacePlaneFrame=1`)
   * — leg B over a `groundPlane: true` kernel, the ONE composition no other
   * leg reaches (the plane kernels are otherwise pinned by source/packer
   * tests and in-browser verification alone). `SkippedResult` when
   * requested but the fixture did not build or the renderer broke; ABSENT
   * when the flag is off (the `shadeAb`/`aff4Sweep` opt-in convention —
   * silent, no note). Gates like {@link computeFrameEscape}: zero hits on a
   * real adapter, and on an untruncated frame BOTH rate bands against the
   * strided CPU sanity march (hit and plane). Same dual notes/results.json
   * reporting as {@link computeFrame4} — the headless runner's stdout
   * printer does not know this field. */
  computeFramePlane?: SurfacePlaneFrameRow | SkippedResult;
  /** Shade probe-width A/B leg (informational + canvas artifacts) — absent
   * when `surfaceShadeWidths` is empty (the default, silent) or every
   * requested width was skipped (see `runSurfaceShadeAbLeg`'s doc); never
   * affects {@link SurfaceDeResults.verdict}. */
  shadeAb?: SurfaceShadeAbRow[];
  /** The 4D kernel-cost opt-in leg (`config.aff4Sweep`,
   * `surfaceAff4Sweep=1`) — `surfaceShadeWidths`' "absent when not
   * requested" convention, not {@link computeFrame4}'s always-attempted
   * `SkippedResult` shape: absent
   * when off (the default, silent), when skipped on a software adapter
   * without `surfaceForce=1` (noted), or before the first order's kernels
   * ever compiled; otherwise holds whatever orders completed even if a
   * later order threw (progressive — see `runSurfaceAff4SweepLeg`'s doc).
   * Gates {@link SurfaceDeResults.verdict} on a slab/no-slab disagreement
   * beyond {@link SURFACE_AFF4_SWEEP_TOL_FACTOR}, or on an unhandled
   * error mid-sweep (also noted either way). */
  aff4Sweep?: SurfaceAff4SweepResult;
  /** Device-sanity tripwire state — absent only when the canary
   * could not arm (setup failure, disclosed in notes). */
  deviceSanity?: SurfaceDeviceSanityResult;
  /** The optical-transport agreement legs (`runSurfaceTransportAgreementLegs`):
   * one row per kernel core whose fixture system built, each pinning the
   * emitted optics body (`mode: "shade"` + `optics: true`) against
   * `surface-transport-fixture.ts`'s CPU twin — the boundary query on
   * unanchored/anchored probes, the replay trace on the primary-hit
   * rays. Fail-closed: a mismatch throws, the gate flag turns the
   * verdict to fail. Absent when no fixture system was available (noted).
   * NOTE: the runner's stdout printer predates this field, so each row
   * also lands in `notes` (the computeFrame4 dual-reporting convention). */
  transportAgreement?: SurfaceTransportAgreementRow[];

  /** `--surface-si-glass-envelope=1`: the curved-glass starters' rows and
   * depth curve (measured, not gated). */
  glassEnvelope?: {
    rows: SurfaceTransportEnvelopeRow[];
    lines: { core: string; system: string; misses: string[] }[];
    depthCurve: SurfaceGlassDepthPoint[];
  };

  /** Skipped configs/systems, WGSL compile errors (verbatim), and other
   * per-run context — never silent. */
  notes: string[];
}

export type SurfaceTransportLegBackend = "sphereInversion";

/** One envelope arm's measured frame — the production renderer's own
 * tallies plus the per-submission record the checkpoint line is judged
 * on. `maxBatchMs` is max(frame.transport.batchMs) — one dispatch's fence
 * round-trip, i.e. one cancellation checkpoint. */
export interface SurfaceTransportEnvelopeSample {
  index: number;
  counts: SurfaceComputeFrame["counts"];
  transport: NonNullable<SurfaceComputeFrame["transport"]>;
  maxBatchMs: number;
}

export interface SurfaceTransportEnvelopeFrame {
  width: number;
  height: number;
  wallMs: number;
  gpuMs: number;
  truncated: boolean;
  counts: SurfaceComputeFrame["counts"];
  transport: NonNullable<SurfaceComputeFrame["transport"]>;
  maxBatchMs: number;
  /** Exact per-sample evidence before runSamples returns its last census. */
  sampleEvidence: SurfaceTransportEnvelopeSample[];
}

/** One envelope arm's full record: an admitted core (affine 3D / affine4
 * 4D), an optics-authored fixture document driven through the PRODUCTION
 * `SurfaceComputeRenderer` at the delegated rasters. */
export interface SurfaceTransportEnvelopeRow {
  core: "sphereInv" | "sphereInv4";
  system: string;
  /** The exact sphere-inversion transport arm. */
  backend: SurfaceTransportLegBackend;
  adapterLabel: string | undefined;
  /** Authored preset materials and room with fresh-app lighting defaults;
   * both tier specs are retained to disclose the benchmark convention. */
  presetScene?: {
    preset: "glassPearls" | "glassPearls4";
    previewSpec: SurfaceComputeFrameSpec;
    settleSpec: SurfaceComputeFrameSpec;
    conventions: string[];
  };
  preview: SurfaceTransportEnvelopeFrame;
  /** The preview rendered twice — production-realistic reuse (the app
   * re-previews a parked pose continuously, and the steady raster reuses
   * the frame buffers) plus the determinism discipline the envelope's
   * retained-state certification rode. `byteIdentical` is null when
   * either frame truncated (a truncation point is wall-clock, not
   * arithmetic) — the check is defined only on completed frames. */
  previewRepeat: {
    wallMs: number;
    byteIdentical: boolean | null;
    sampleEvidence: SurfaceTransportEnvelopeSample[];
  };
  settle: SurfaceTransportEnvelopeFrame & { samples: number };
  /** Mid-flight cancel through the public API — the user-visible
   * cancellation checkpoint: time from `renderer.cancel()` to the frame
   * resolving null. Retried at halved delays when the frame completed
   * before the cancel landed. */
  cancelProbe: {
    attempts: number;
    delayMs: number;
    latencyMs: number;
    cancelledToNull: boolean;
  };
  /** The transport lane's ADDITIONAL retained allocation, computed from
   * the shipped constants: 32 B/ray records + 4 B/ray status + 4 B/ray
   * staging at the settle raster, plus the create-time opticsMaps lane
   * pair (32 B/slot), plus finite-only batch continuation scratch and its
   * four-byte running-count staging. The frame buffers are reused at a steady raster
   * (the frame buffer allocation's rays check), so this is the steady-state
   * retained cost, not a per-frame accrual. */
  retainedBytes: number;
  heapWatch?: { beforeBytes: number; afterBytes: number };
  /** Sphere-inversion arms only: the pending chain's replay log A/B.
   * The OFF renderer (created with `transportLogOff`) re-renders the
   * same preview raster twice — its cold frame prices the chain without
   * the log (the asymmetry is machine-warmup only; a first-touch effect
   * was measured absent), its warm repeat is compared BYTE FOR BYTE
   * with the log-on renderer's warm repeat, which is the pin: the log
   * must move no pixel. */
  logAB?: {
    coldOffMs: number;
    coldOnMs: number;
    warmOffMs: number;
    byteIdenticalWarm: boolean | null;
  };
}

/** One point of the glass depth-versus-cost curve: the starter's block at
 * one depth, one unbudgeted 256×144 1-sample frame. */
export interface SurfaceGlassDepthPoint {
  core: string;
  preset: string;
  depth: number;
  width: number;
  height: number;
  wallMs: number;
  hit: number;
  resolved: number;
  unresolved: number;
  invalid: number;
  maxBatchMs: number;
}

import type { Rng } from "./rng";
import type { Variation, VariationType, Vec3 } from "./types";
import { clamp } from "./vec";

/**
 * A nonlinear variation: it maps the point produced by a transform's affine
 * part to a warped point. Borrowed from Draves & Reckase's fractal flame
 * algorithm, where a "variation" is a fixed function `V(x, y)` applied after the
 * affine map. Most ignore the {@link Rng}; the stochastic ones (e.g. `julia`)
 * draw from it, so every variation takes it for a uniform signature.
 *
 * The classic variations are planar. Here each is generalised to 3-D under a
 * consistent scheme: the *radial* warps (`spherical`, `bubble`) and `swirl` use
 * the full 3-D radius `x²+y²+z²`, so depth genuinely participates; the *angular*
 * warps (`polar`, `handkerchief`, `heart`, `disc`, `spiral`, `julia`, plus the
 * exact flam3 `bipolar`/`diamond`/`ex`/`pdj`/`rings` batch, batch 1's
 * `fisheye`/`waves`/`gaussian_blur`/`rectangles`/`blur`/`cylinder` and batch
 * 2's `hyperbolic`/`rings2`/`eyefish`/`radial_blur`/`perspective`/
 * `exponential`, batch 3's `noise`/`super_shape`/`fan`/`power`/`bent`/
 * `cross`, batch 5's `cosine`/`popcorn`/`parabola`/`waves2`/`disc2`/
 * `secant2`/`arch`, batch 4's `flower`/`blob`/`pre_blur`/`ngon`/`fan2`/
 * `pie`, batch 6's `rays`/`tangent`/`blade`/`conic`/`split`/`twintrian`/
 * `bent2`/`wedge_sph`, batch 7's complex-function family `exp` … `coth`
 * batch 8's `square`/`boarders`/`butterfly`/`edisc`/`elliptic`/
 * `foci`/`loonie`/`polar2`/`scry` and batch 9's `cell`/`escher`/
 * `modulus`/`splits`/`stripes`/`whorl`/`flux`) act in the
 * xy-plane — with each warp retaining flam3's own angle convention — and carry `z`
 * through unchanged, warping every z-slice the same way. The *fold* warps
 * (`boxfold`, `spherefold`, `mandelbox`) are natively 3-D: per-axis plane
 * reflections and a full-3D-radius ball inversion, the Mandelbox's two
 * moves — the Mandelbox itself due to Tom Lowe ("tglad"), who introduced it
 * on fractalforums in 2010.
 */
export type VariationFn = (x: number, y: number, z: number, rng: Rng) => Vec3;

/**
 * Small floor added to divisors that could otherwise be zero at the origin, so
 * every variation is total (never NaN/Inf) on finite input. A point that lands
 * exactly where a warp diverges is pushed to a large-but-finite spot, which the
 * chaos game's escape check then reseeds — far better than a NaN poisoning the
 * whole orbit.
 */
const EPS = 1e-12;

/** flam3's own `EPS` constant. Kept separate because legacy `rings`,
 * `waves`, `hyperbolic`, `rings2`, `fan`, `cross`, `ngon`, `fan2`, `rays`,
 * `wedge_sph`, `butterfly` and `scry` put it directly into the authored
 * formula, rather than using this module's newer totality floor. */
const FLAM3_EPS = 1e-10;

/** 2π, restated here (the file carries no angle constants today) for the
 * julia family's branch sweep and its WGSL mirrors' shared convention. */
const TWO_PI = Math.PI * 2;

/**
 * One axis of the Mandelbox box fold: reflect `t` back off the `|t| = 1`
 * planes. `2·clamp(t, −1, 1) − t` is the branchless closed form — inside the
 * box it is the identity (`2t − t`), outside it mirrors inward (`±2 − t`),
 * continuous at the fold planes. Shared by `boxfold` and `mandelbox`;
 * `variations4.ts` duplicates it under the twin-file convention.
 */
const foldAxis = (t: number) => 2 * clamp(t, -1, 1) - t;

/**
 * The Mandelbox sphere-fold scale factor for a squared radius: `fR²/clamp(r²,
 * mR², fR²)` with the classic minimum radius `mR² = 0.25` and fixed radius
 * `fR² = 1`. Points inside the small ball inflate ×4, the mid shell inverts
 * (`1/r²`), everything at or beyond the unit sphere passes through unchanged.
 * The clamp floor doubles as the EPS guard (the divisor is never below 0.25),
 * so the fold is total with no explicit epsilon.
 */
const sphereFoldFactor = (r2: number) => 1 / clamp(r2, 0.25, 1);

/* ---- the fold's three lengths ------------------------------------- */

/** The sphere fold's classic minimum radius `mR`. An absent
 * {@link Variation.minRadius} is exactly this. */
export const SPHERE_FOLD_MIN_RADIUS = 0.5;

/** The sphere fold's classic fixed radius `fR`. An absent
 * {@link Variation.fixedRadius} is exactly this. */
export const SPHERE_FOLD_FIXED_RADIUS = 1;

/** The box fold's classic reflection plane. An absent
 * {@link Variation.boxLimit} is exactly this. */
export const BOX_FOLD_LIMIT = 1;

/**
 * Smallest `fixedRadius` (and `boxLimit`) the fold arithmetic will work in.
 * Anything below it — including 0 and every non-finite value — resolves to
 * the classic length instead, which is what keeps `fR² > 0` and so keeps the
 * sphere fold's division total (this module's stated guarantee).
 */
const FOLD_MIN_LENGTH = 1e-6;

/**
 * Floor on `minRadius / fixedRadius`, i.e. a ceiling of `1e12` on the
 * magnification `fR²/mR²`. RELATIVE and not absolute on purpose: the whole
 * fold family is equivariant under a uniform rescale of its three lengths,
 * and an absolute floor would break that equivariance for small apparatus
 * sizes — a rescaled system would stop being the same shape.
 */
const FOLD_MIN_RADIUS_RATIO = 1e-6;

/** A fold's three lengths, resolved: never absent, never non-finite, and
 * always ordered `0 < minRadius <= fixedRadius`. */
export interface FoldRadii {
  /** `mR` — the sphere fold's minimum radius. */
  minRadius: number;
  /** `fR` — the sphere fold's fixed radius. */
  fixedRadius: number;
  /** The box fold's reflection plane, `|t| = boxLimit`. */
  boxLimit: number;
}

/** The classic Mandelbox lengths, shared so a caller can compare against the
 * default set by identity rather than by re-typing three numbers. */
export const CLASSIC_FOLD_RADII: FoldRadii = {
  minRadius: SPHERE_FOLD_MIN_RADIUS,
  fixedRadius: SPHERE_FOLD_FIXED_RADIUS,
  boxLimit: BOX_FOLD_LIMIT,
};

/**
 * A variation's fold lengths, with absent and out-of-domain values resolved —
 * THE ONE PLACE the "absent means classic" rule from {@link Variation} is
 * written down. Every forward fold, every inverse-branch estimator and every
 * eligibility gate reads its lengths from here, so none of them can disagree
 * about what an under-specified document means.
 *
 * The domain it enforces, and why each part is not merely defensive:
 * - `fixedRadius` below {@link FOLD_MIN_LENGTH} (0, negative, NaN, absent)
 *   falls back to the classic length. `fR² = 0` would make the sphere fold's
 *   divisor zero, and this module promises totality on finite input.
 * - `minRadius` is clamped into `[fixedRadius · FOLD_MIN_RADIUS_RATIO,
 *   fixedRadius]`. The upper end is the fold's own domain: at `mR = fR` the
 *   mid shell closes and the fold is exactly the identity, and past it the
 *   inversion would run backwards. The lower end keeps the magnification —
 *   which is the sphere fold's Lipschitz bound, and therefore an input to
 *   `surface-de.ts`'s contraction gate — finite.
 * - `boxLimit` below zero or non-finite falls back to the classic length.
 *   Zero itself is kept: `2·clamp(t, 0, 0) − t = −t` is a point reflection,
 *   total and a legitimate (if extreme) authored fold.
 *
 * Clamping rather than rejecting is what keeps a MORPH continuous: `mR` and
 * `fR` interpolate independently, and a path that would cross `mR = fR`
 * arrives at the identity fold and stays there, with no jump in the rendered
 * point.
 */
export function resolveFoldRadii(v: Variation): FoldRadii {
  const fixedRadius =
    Number.isFinite(v.fixedRadius) &&
    (v.fixedRadius as number) >= FOLD_MIN_LENGTH
      ? (v.fixedRadius as number)
      : SPHERE_FOLD_FIXED_RADIUS;
  const minRadius = Number.isFinite(v.minRadius)
    ? clamp(
        v.minRadius as number,
        fixedRadius * FOLD_MIN_RADIUS_RATIO,
        fixedRadius,
      )
    : Math.min(SPHERE_FOLD_MIN_RADIUS, fixedRadius);
  const boxLimit =
    Number.isFinite(v.boxLimit) && (v.boxLimit as number) >= 0
      ? (v.boxLimit as number)
      : BOX_FOLD_LIMIT;
  return { minRadius, fixedRadius, boxLimit };
}

/** Are these the classic lengths — i.e. does this fold render exactly as it
 * did before the fields existed? The forward and inverse paths both branch on
 * it to take their ORIGINAL code, so "absent is byte-identical" holds by
 * construction rather than by an argument about floating point. */
export function isClassicFoldRadii(r: FoldRadii): boolean {
  return (
    r.minRadius === SPHERE_FOLD_MIN_RADIUS &&
    r.fixedRadius === SPHERE_FOLD_FIXED_RADIUS &&
    r.boxLimit === BOX_FOLD_LIMIT
  );
}

/**
 * The sphere fold's forward Lipschitz bound: the magnification `fR²/mR²`.
 *
 * It is attained on the inner ball, where the fold is that exact linear
 * scaling, and the mid inversion's local scale `fR²/|x|²` peaks at the same
 * value on the shell's inner edge `|x| = mR` — so the bound is tight, not
 * merely valid. The outer branch is the identity, and the BOX fold's
 * per-axis reflections are isometries at any `boxLimit`, so this is also the
 * bound for the `mandelbox` composite: the box wall does not enter it.
 *
 * This is the expression `surface-de.ts`'s contraction gate multiplies by
 * `|w|·sigma_max(M)`, and — as the deliberate complement — the one
 * `escape-de.ts` tests for expansion, so the fold's own radii move the seam
 * between the two render modes with them — how far is tabulated in
 * `scripts/spherefold-radius-sweep.harness.ts`.
 */
export function sphereFoldLipschitz(r: FoldRadii): number {
  return (r.fixedRadius * r.fixedRadius) / (r.minRadius * r.minRadius);
}

/**
 * The three fold warps at arbitrary lengths — {@link VARIATIONS}'s
 * `boxfold`/`spherefold`/`mandelbox` entries with their constants lifted out.
 * Returns the SHARED classic entry when the lengths are classic, so an
 * unparameterized document does not merely compute the same numbers, it runs
 * the same function.
 */
export function foldVariationFn(
  type: "boxfold" | "spherefold" | "mandelbox",
  r: FoldRadii,
): VariationFn {
  if (isClassicFoldRadii(r)) return VARIATIONS[type];
  const { boxLimit: wall } = r;
  const mR2 = r.minRadius * r.minRadius;
  const fR2 = r.fixedRadius * r.fixedRadius;
  const axis = (t: number) => 2 * clamp(t, -wall, wall) - t;
  const factor = (r2: number) => fR2 / clamp(r2, mR2, fR2);
  if (type === "boxfold") {
    return (x, y, z) => [axis(x), axis(y), axis(z)];
  }
  if (type === "spherefold") {
    return (x, y, z) => {
      const c = factor(x * x + y * y + z * z);
      return [x * c, y * c, z * c];
    };
  }
  return (x, y, z) => {
    const bx = axis(x);
    const by = axis(y);
    const bz = axis(z);
    const c = factor(bx * bx + by * by + bz * bz);
    return [bx * c, by * c, bz * c];
  };
}

/** The fold family, as a type guard — the variations that read
 * {@link FoldRadii}. Everything else ignores the three fields entirely. */
export function isFoldVariationType(
  type: VariationType,
): type is "boxfold" | "spherefold" | "mandelbox" {
  return type === "boxfold" || type === "spherefold" || type === "mandelbox";
}

/* ---- the parametric julia family and curl --------------------------- */

/** The julian/juliascope classic power. An absent `Variation.julianPower`
 * (or `juliascopePower`) is exactly this — flam3's own param default
 * (`variations.c`'s julian/juliascope init). */
export const CLASSIC_JULIA_POWER = 1;

/** The julian/juliascope classic distance exponent. An absent
 * `Variation.julianDist` (or `juliascopeDist`) is exactly this. */
export const CLASSIC_JULIA_DIST = 1;

/** The curl classic real coefficient. An absent `Variation.curlC1` is
 * exactly this — flam3's own default, a well-defined complex reciprocal. */
export const CLASSIC_CURL_C1 = 1;

/** The curl classic anti-holomorphic coefficient. An absent
 * `Variation.curlC2` is exactly this — flam3's default curl is a pure c1
 * term. */
export const CLASSIC_CURL_C2 = 0;

/**
 * Smallest `|power|` the julia machinery works in. Anything below it —
 * including 0 and every non-finite value — resolves to the classic power
 * instead. This is not merely defensive: the output angle divides by
 * `power`, so at `power = 0` the angle itself explodes, and near-zero
 * powers send `2πt/power` and the radius exponent `dist/(2·power)` to
 * garbage. flam3 has no such guard (its params arrive pre-validated);
 * ours lives here so every consumer — CPU blend, GPU lane packer, morph,
 * mutation — inherits one domain. Exported because mutate-system's power
 * jitter clamps at the resolver's own floor rather than re-typing it.
 */
export const JULIA_POWER_FLOOR = 1e-6;

/** The julian/juliascope parameters, resolved: never absent, never
 * non-finite, `power` never smaller in magnitude than 1e-6. */
export interface JuliaParams {
  /** The angular copy count and angle divisor. */
  power: number;
  /** The radius exponent's numerator. */
  dist: number;
}

/** The curl parameters, resolved: never absent, never non-finite. */
export interface CurlParams {
  /** The holomorphic coefficient. */
  c1: number;
  /** The anti-holomorphic coefficient. */
  c2: number;
}

/** The classic parameter sets, shared so a caller can compare against the
 * defaults by identity rather than by re-typing the numbers. */
export const CLASSIC_JULIA_PARAMS: JuliaParams = {
  power: CLASSIC_JULIA_POWER,
  dist: CLASSIC_JULIA_DIST,
};
export const CLASSIC_CURL_PARAMS: CurlParams = {
  c1: CLASSIC_CURL_C1,
  c2: CLASSIC_CURL_C2,
};

/**
 * A julia-family variation's power and dist, with absent and out-of-domain
 * values resolved — THE ONE PLACE the "absent means classic" rule for
 * {@link Variation.julianPower}/`julianDist`/`juliascopePower`/
 * `juliascopeDist` is written down. Both julia types share identical
 * machinery, so one resolver serves both: the TYPE says which FIELDS to
 * read (flam3's params are per-variation wire attributes, so the document
 * stores them under the type's own names) while the resolved SHAPE is the
 * same. Every consumer — the CPU blend, both WGSL lane packers, the
 * `.flame` import/export and the UI rows — reads its values from here, so
 * none of them can disagree about what an under-specified document means.
 *
 * The domain it enforces, and why each part is not merely defensive:
 * - `power` below 1e-6 in magnitude (0, sub-float noise, NaN, absent) falls
 *   back to the classic 1. The angle division is the reason — see
 *   {@link JULIA_POWER_FLOOR} — and the FALLBACK (rather than a clamp) is
 *   what keeps a morph that would cross power 0 from hanging on a
 *   degenerate frame: the value crosses into the classic map and stays
 *   there, continuous in the rendered point the way `resolveFoldRadii`'s
 *   clamp is.
 * - `dist` is kept for any finite value. 0 is a unit ring (every point maps
 *   onto the unit circle — total, and a legitimate authored shape);
 *   negative values invert the radius power exactly as flam3's real-valued
 *   dist does. The one degenerate corner, `x = y = 0` with a NEGATIVE
 *   exponent (`dist / (2·power) < 0`), sends `0^negative` to `+Infinity` —
 *   flam3's own behavior, and the chaos game's escape-reseed catches an
 *   infinite landing exactly as it catches a large-but-finite one.
 */
export function resolveJuliaParams(
  type: "julian" | "juliascope",
  v: Variation,
): JuliaParams {
  const rawPower = type === "julian" ? v.julianPower : v.juliascopePower;
  const rawDist = type === "julian" ? v.julianDist : v.juliascopeDist;
  return {
    power:
      Number.isFinite(rawPower) &&
      Math.abs(rawPower as number) >= JULIA_POWER_FLOOR
        ? (rawPower as number)
        : CLASSIC_JULIA_POWER,
    dist: Number.isFinite(rawDist) ? (rawDist as number) : CLASSIC_JULIA_DIST,
  };
}

/**
 * A curl variation's c1/c2, with absent and out-of-domain values resolved —
 * the curl twin of {@link resolveJuliaParams}. Both coefficients accept any
 * finite value: at the classic c1 = 1, c2 = 0 the map is the complex
 * reciprocal `(x+iy) / (1 + z)`, well-defined everywhere the module's own
 * EPS floor reaches; c1 = 0 is a pure c2 term and equally total (the
 * divisor below carries the same EPS floor `spherical` and `horseshoe`
 * carry, so the one exactly-singular input flam3 would divide by zero on —
 * `re = im = 0` — pushes to a large-but-finite spot instead).
 */
export function resolveCurlParams(v: Variation): CurlParams {
  return {
    c1: Number.isFinite(v.curlC1) ? (v.curlC1 as number) : CLASSIC_CURL_C1,
    c2: Number.isFinite(v.curlC2) ? (v.curlC2 as number) : CLASSIC_CURL_C2,
  };
}

/** Are these the classic parameters — i.e. does this julia variation render
 * exactly as it would with the fields absent? The blend branches on it to
 * return the ORIGINAL shared function object, so "absent is byte-identical"
 * holds by construction rather than by an argument about floating point. */
export function isClassicJuliaParams(p: JuliaParams): boolean {
  return p.power === CLASSIC_JULIA_POWER && p.dist === CLASSIC_JULIA_DIST;
}

/** {@link isClassicJuliaParams}' curl twin. */
export function isClassicCurlParams(p: CurlParams): boolean {
  return p.c1 === CLASSIC_CURL_C1 && p.c2 === CLASSIC_CURL_C2;
}

/**
 * The parametric julia family and curl, as a type guard — the variations
 * that read the parameters resolved by
 * {@link resolveJuliaParams}/{@link resolveCurlParams}. Everything else
 * ignores the six fields entirely. This is the guard the fold family's
 * {@link isFoldVariationType} role is to the folds: the packers, the UI
 * rows and the analyzers gate on it, so a parametric variation's params can
 * never be silently ignored at a site that still thinks in
 * type -> weight maps.
 */
export type ParametricVariationType = "julian" | "juliascope" | "curl";

export function isParametricVariationType(
  type: VariationType,
): type is ParametricVariationType {
  return type === "julian" || type === "juliascope" || type === "curl";
}

/**
 * The ACTIVE parametric entries' types, in list order — the eligibility
 * gates' named-refusal helper. Each Surface/escape/bulb analyzer keeps its
 * own private whitelist of estimable warps, so a parametric one is refused
 * by default; this helper lets each refusal NAME what it refuses
 * (`surface-eligibility.ts`'s qsquare-hint precedent) instead of the
 * generic "uses variations" that leaves the reader guessing which warp.
 * "Active" is `composeVariations`' filter (finite, nonzero weight), the
 * same criterion the analyzers already apply.
 */
export function activeParametricVariationTypes(
  variations: Variation[] | undefined,
): ParametricVariationType[] {
  const out: ParametricVariationType[] = [];
  for (const v of variations ?? []) {
    if (
      isParametricVariationType(v.type) &&
      Number.isFinite(v.weight) &&
      v.weight !== 0 &&
      !out.includes(v.type)
    ) {
      out.push(v.type);
    }
  }
  return out;
}

/* ---- measured exact-flam3 batch ---------------------------------- */

/** flam3's absent/default `bipolar_shift`. */
export const CLASSIC_BIPOLAR_SHIFT = 0;

/** Cross-backend finite extension for bipolar's two exact log foci. Positive
 * nonsingular source terms are never clamped. */
export const BIPOLAR_SAFE_TERM = 1e-30;

/** The four coefficients of flam3's PDJ variation. */
export interface PdjParams {
  a: number;
  b: number;
  c: number;
  d: number;
}

/** flam3 initializes every PDJ coefficient to zero. */
export const CLASSIC_PDJ_PARAMS: Readonly<PdjParams> = {
  a: 0,
  b: 0,
  c: 0,
  d: 0,
};

/** Resolve bipolar's sole parameter once per composed blend. */
export function resolveBipolarShift(v: Variation): number {
  return Number.isFinite(v.bipolarShift)
    ? (v.bipolarShift as number)
    : CLASSIC_BIPOLAR_SHIFT;
}

/** Resolve PDJ's four parameters once per composed blend. */
export function resolvePdjParams(v: Variation): PdjParams {
  return {
    a: Number.isFinite(v.pdjA) ? (v.pdjA as number) : CLASSIC_PDJ_PARAMS.a,
    b: Number.isFinite(v.pdjB) ? (v.pdjB as number) : CLASSIC_PDJ_PARAMS.b,
    c: Number.isFinite(v.pdjC) ? (v.pdjC as number) : CLASSIC_PDJ_PARAMS.c,
    d: Number.isFinite(v.pdjD) ? (v.pdjD as number) : CLASSIC_PDJ_PARAMS.d,
  };
}

/* ---- flam3 batch 1 ------------------------------------------------ */

/** The rectangles cell size, flam3's `rectangles_x`/`rectangles_y`. */
export interface RectanglesParams {
  x: number;
  y: number;
}

/** flam3 initializes both rectangles parameters to 1 (`variations.c`'s
 * xform defaults), so an absent attribute — and an absent field — is 1. */
export const CLASSIC_RECTANGLES_PARAMS: Readonly<RectanglesParams> = {
  x: 1,
  y: 1,
};

/** Resolve rectangles' two parameters once per composed blend. Any finite
 * value is kept — 0 is flam3's own per-axis pass-through branch, and a
 * negative width is a legal (mirrored) cell. */
export function resolveRectanglesParams(v: Variation): RectanglesParams {
  return {
    x: Number.isFinite(v.rectanglesX)
      ? (v.rectanglesX as number)
      : CLASSIC_RECTANGLES_PARAMS.x,
    y: Number.isFinite(v.rectanglesY)
      ? (v.rectanglesY as number)
      : CLASSIC_RECTANGLES_PARAMS.y,
  };
}

/** Is this rectangles' flam3 default — the registry's shared entry? */
export function isClassicRectanglesParams(p: RectanglesParams): boolean {
  return (
    p.x === CLASSIC_RECTANGLES_PARAMS.x && p.y === CLASSIC_RECTANGLES_PARAMS.y
  );
}

/**
 * The four composed PRE-affine coefficients flam3's transform-coupled
 * variations read off their own xform, in flam3's `c[col][row]` naming:
 * `tx = c00·x + c10·y + c20`, `ty = c01·x + c11·y + c21`. `rings` (var21)
 * reads `c20`; `waves` (var15) reads `c10`, `c11`, `c20` and `c21`; `fan`
 * (var22) and `popcorn` (var17) read `c20` and `c21`. Bound
 * LIVE from the composed affine at compose time — never snapshotted into the
 * document — so an edited, morphed or mutated affine moves the warp with it,
 * exactly as it does in flam3. In this engine's row-major affine, `c10` is
 * the x row's y coefficient and `c11` the y row's; the dimension-specific
 * builders are {@link preAffineCoupling} and `variations4.ts`'s
 * `preAffineCoupling4`.
 */
export interface PreAffineCoupling {
  c10: number;
  c11: number;
  c20: number;
  c21: number;
}

/** The coupling of an absent/identity pre-affine — what the registry's
 * shared `rings`/`waves`/`fan`/`popcorn` entries are bound to. */
export const NO_PRE_AFFINE_COUPLING: Readonly<PreAffineCoupling> = {
  c10: 0,
  c11: 0,
  c20: 0,
  c21: 0,
};

/** The coupling of a composed 3D affine (row-major 3x3 `m`, translation
 * `t`) — `chaos-game.ts`'s one call shape. */
export function preAffineCoupling(a: {
  m: readonly number[];
  t: readonly number[];
}): PreAffineCoupling {
  return { c10: a.m[1], c11: a.m[4], c20: a.t[0], c21: a.t[1] };
}

/** Does this coupling equal {@link NO_PRE_AFFINE_COUPLING} exactly? The
 * compose branches on it to return the shared registry entries. */
export function isZeroPreAffineCoupling(c: PreAffineCoupling): boolean {
  return c.c10 === 0 && c.c11 === 0 && c.c20 === 0 && c.c21 === 0;
}

/* ---- flam3 batch 2 ------------------------------------------------ */

/** flam3's absent/default `rings2_val`. */
export const CLASSIC_RINGS2_VAL = 0;

/** Resolve rings2's sole parameter once per composed blend. */
export function resolveRings2Val(v: Variation): number {
  return Number.isFinite(v.rings2Val)
    ? (v.rings2Val as number)
    : CLASSIC_RINGS2_VAL;
}

/** rings2's band width `dx = val² + EPS`, flam3's own expression — the CPU
 * closure and the GPU lane's pool value both come from here. */
export function rings2Dx(val: number): number {
  return val * val + FLAM3_EPS;
}

/** radial_blur's resolved angle and flam3's precalc of it,
 * `radialBlur_spinvar`/`_zoomvar`. */
export interface RadialBlurParams {
  angle: number;
  spin: number;
  zoom: number;
}

/** flam3's absent/default `radial_blur_angle`. */
export const CLASSIC_RADIAL_BLUR_ANGLE = 0;

/** Resolve radial_blur's angle and run flam3's `radial_blur_precalc`
 * (`sincos(angle·π/2, &spin, &zoom)`) — the ONE place it is written. */
export function resolveRadialBlurParams(v: Variation): RadialBlurParams {
  const angle = Number.isFinite(v.radialBlurAngle)
    ? (v.radialBlurAngle as number)
    : CLASSIC_RADIAL_BLUR_ANGLE;
  const a = (angle * Math.PI) / 2;
  return { angle, spin: Math.sin(a), zoom: Math.cos(a) };
}

/** perspective's resolved angle and distance plus flam3's precalc'd
 * `persp_vsin` and `persp_vfcos`. */
export interface PerspectiveParams {
  angle: number;
  dist: number;
  vsin: number;
  vfcos: number;
}

/** flam3 initializes both perspective parameters to 0. */
export const CLASSIC_PERSPECTIVE_ANGLE = 0;
export const CLASSIC_PERSPECTIVE_DIST = 0;

/** Resolve perspective's two parameters and run flam3's
 * `perspective_precalc` (`ang = angle·π/2`, `vsin = sin ang`,
 * `vfcos = dist·cos ang`) — the ONE place it is written. */
export function resolvePerspectiveParams(v: Variation): PerspectiveParams {
  const angle = Number.isFinite(v.perspectiveAngle)
    ? (v.perspectiveAngle as number)
    : CLASSIC_PERSPECTIVE_ANGLE;
  const dist = Number.isFinite(v.perspectiveDist)
    ? (v.perspectiveDist as number)
    : CLASSIC_PERSPECTIVE_DIST;
  const ang = (angle * Math.PI) / 2;
  return { angle, dist, vsin: Math.sin(ang), vfcos: dist * Math.cos(ang) };
}

/** C's `(int)` truncation of a double as x86-64 executes it (`cvttsd2si`):
 * an out-of-range or NaN value becomes INT_MIN. flam3's rings2 casts
 * `(r+dx)/(2dx)` this way, and at its default `rings2_val = 0` (dx = 1e-10)
 * every r above ~0.43 overflows — so the quirk IS the default look, and is
 * kept. The WGSL lanes mirror it explicitly (WGSL's own f32→i32 saturates). */
export function flam3IntCast(q: number): number {
  return q < 2147483648 && q >= -2147483648 ? Math.trunc(q) : -2147483648;
}

/* ---- flam3 batch 3 ------------------------------------------------ */

/** super_shape's six resolved parameters plus flam3's `supershape_precalc`
 * (`pm_4 = m/4`, `pneg1_n1 = -1/n1`). */
export interface SuperShapeParams {
  rnd: number;
  m: number;
  n1: number;
  n2: number;
  n3: number;
  holes: number;
  pm4: number;
  pneg1N1: number;
}

/** flam3's absent/default super_shape parameters (`variations.c`'s xform
 * initializer). */
export const CLASSIC_SUPER_SHAPE_PARAMS: Readonly<{
  rnd: number;
  m: number;
  n1: number;
  n2: number;
  n3: number;
  holes: number;
}> = { rnd: 0, m: 0, n1: 1, n2: 1, n3: 1, holes: 0 };

/** Resolve super_shape's six parameters — absent or non-finite reads
 * flam3's default, and rnd clamps to [0, 1] exactly as flam3's parser
 * clamps `super_shape_rnd` — and run flam3's precalc. The ONE place either
 * is written; the CPU closures, both WGSL pools, the exporter and the
 * editor read it. */
export function resolveSuperShapeParams(v: Variation): SuperShapeParams {
  const d = CLASSIC_SUPER_SHAPE_PARAMS;
  const fin = (n: number | undefined, dflt: number) =>
    Number.isFinite(n) ? (n as number) : dflt;
  const rnd = clamp(fin(v.superShapeRnd, d.rnd), 0, 1);
  const m = fin(v.superShapeM, d.m);
  const n1 = fin(v.superShapeN1, d.n1);
  const n2 = fin(v.superShapeN2, d.n2);
  const n3 = fin(v.superShapeN3, d.n3);
  const holes = fin(v.superShapeHoles, d.holes);
  return { rnd, m, n1, n2, n3, holes, pm4: m / 4, pneg1N1: -1 / n1 };
}

/** Are these resolved parameters flam3's defaults exactly? */
export function isClassicSuperShapeParams(p: SuperShapeParams): boolean {
  const d = CLASSIC_SUPER_SHAPE_PARAMS;
  return (
    p.rnd === d.rnd &&
    p.m === d.m &&
    p.n1 === d.n1 &&
    p.n2 === d.n2 &&
    p.n3 === d.n3 &&
    p.holes === d.holes
  );
}

/* ---- flam3 batch 5 ------------------------------------------------ */

/** parabola's resolved amplitudes (flam3's `parabola_height`/`_width`). */
export interface ParabolaParams {
  height: number;
  width: number;
}

/** flam3 initializes both parabola amplitudes to 0 — the zero map. */
export const CLASSIC_PARABOLA_PARAMS: Readonly<ParabolaParams> = {
  height: 0,
  width: 0,
};

/** Resolve parabola's two amplitudes (absent or non-finite ⇒ 0). */
export function resolveParabolaParams(v: Variation): ParabolaParams {
  const fin = (n: number | undefined) =>
    Number.isFinite(n) ? (n as number) : 0;
  return { height: fin(v.parabolaHeight), width: fin(v.parabolaWidth) };
}

/** waves2's resolved scales and frequencies. */
export interface Waves2Params {
  scaleX: number;
  scaleY: number;
  freqX: number;
  freqY: number;
}

/** flam3 initializes all four waves2 parameters to 0 — the identity. */
export const CLASSIC_WAVES2_PARAMS: Readonly<Waves2Params> = {
  scaleX: 0,
  scaleY: 0,
  freqX: 0,
  freqY: 0,
};

/** Resolve waves2's four parameters (absent or non-finite ⇒ 0). */
export function resolveWaves2Params(v: Variation): Waves2Params {
  const fin = (n: number | undefined) =>
    Number.isFinite(n) ? (n as number) : 0;
  return {
    scaleX: fin(v.waves2ScaleX),
    scaleY: fin(v.waves2ScaleY),
    freqX: fin(v.waves2FreqX),
    freqY: fin(v.waves2FreqY),
  };
}

/** disc2's resolved rot/twist plus flam3's `disc2_precalc` terms. */
export interface Disc2Params {
  rot: number;
  twist: number;
  timespi: number;
  sinadd: number;
  cosadd: number;
}

/** flam3 initializes disc2's rot and twist to 0. */
export const CLASSIC_DISC2_ROT = 0;
export const CLASSIC_DISC2_TWIST = 0;

/** Resolve disc2's two parameters and run flam3's `disc2_precalc` — the ONE
 * place it is written: `timespi = rot·π`, `(sinadd, cosadd) = (sin, cos
 * twist - 1)`, both scaled by `1 + twist ∓ 2π` when |twist| passes 2π. */
export function resolveDisc2Params(v: Variation): Disc2Params {
  const rot = Number.isFinite(v.disc2Rot)
    ? (v.disc2Rot as number)
    : CLASSIC_DISC2_ROT;
  const twist = Number.isFinite(v.disc2Twist)
    ? (v.disc2Twist as number)
    : CLASSIC_DISC2_TWIST;
  let sinadd = Math.sin(twist);
  let cosadd = Math.cos(twist) - 1;
  if (twist > TWO_PI) {
    const k = 1 + twist - TWO_PI;
    cosadd *= k;
    sinadd *= k;
  }
  if (twist < -TWO_PI) {
    const k = 1 + twist + TWO_PI;
    cosadd *= k;
    sinadd *= k;
  }
  return { rot, twist, timespi: rot * Math.PI, sinadd, cosadd };
}

/* ---- flam3 batch 4 ------------------------------------------------ */

const finiteOr = (n: number | undefined, dflt: number): number =>
  Number.isFinite(n) ? (n as number) : dflt;

/** flower's resolved petals and holes. */
export interface FlowerParams {
  petals: number;
  holes: number;
}
/** flam3's flower initializer. */
export const CLASSIC_FLOWER_PARAMS: Readonly<FlowerParams> = {
  petals: 0,
  holes: 0,
};
/** Resolve flower's parameters (absent or non-finite ⇒ flam3's default). */
export function resolveFlowerParams(v: Variation): FlowerParams {
  const d = CLASSIC_FLOWER_PARAMS;
  return {
    petals: finiteOr(v.flowerPetals, d.petals),
    holes: finiteOr(v.flowerHoles, d.holes),
  };
}

/** blob's resolved low/high radii and wave count. */
export interface BlobParams {
  low: number;
  high: number;
  waves: number;
}
/** flam3's blob initializer. */
export const CLASSIC_BLOB_PARAMS: Readonly<BlobParams> = {
  low: 0,
  high: 1,
  waves: 1,
};
/** Resolve blob's parameters (absent or non-finite ⇒ flam3's default). */
export function resolveBlobParams(v: Variation): BlobParams {
  const d = CLASSIC_BLOB_PARAMS;
  return {
    low: finiteOr(v.blobLow, d.low),
    high: finiteOr(v.blobHigh, d.high),
    waves: finiteOr(v.blobWaves, d.waves),
  };
}

/** ngon's resolved sides, power, corners and circle. */
export interface NgonParams {
  sides: number;
  power: number;
  corners: number;
  circle: number;
}
/** flam3's ngon initializer. */
export const CLASSIC_NGON_PARAMS: Readonly<NgonParams> = {
  sides: 5,
  power: 3,
  corners: 2,
  circle: 1,
};
/** Resolve ngon's parameters (absent or non-finite ⇒ flam3's default). */
export function resolveNgonParams(v: Variation): NgonParams {
  const d = CLASSIC_NGON_PARAMS;
  return {
    sides: finiteOr(v.ngonSides, d.sides),
    power: finiteOr(v.ngonPower, d.power),
    corners: finiteOr(v.ngonCorners, d.corners),
    circle: finiteOr(v.ngonCircle, d.circle),
  };
}

/** fan2's resolved x/y. */
export interface Fan2Params {
  x: number;
  y: number;
}
/** flam3's fan2 initializer. */
export const CLASSIC_FAN2_PARAMS: Readonly<Fan2Params> = { x: 0, y: 0 };
/** Resolve fan2's parameters (absent or non-finite ⇒ 0). */
export function resolveFan2Params(v: Variation): Fan2Params {
  return { x: finiteOr(v.fan2X, 0), y: finiteOr(v.fan2Y, 0) };
}
/** fan2's sector width `dx = π(x² + EPS)`, flam3's own expression — the
 * CPU closure and the GPU lane's pool value both come from here. */
export function fan2Dx(x: number): number {
  return Math.PI * (x * x + FLAM3_EPS);
}

/** pie's resolved slices, rotation and thickness. */
export interface PieParams {
  slices: number;
  rotation: number;
  thickness: number;
}
/** flam3's pie initializer. */
export const CLASSIC_PIE_PARAMS: Readonly<PieParams> = {
  slices: 6,
  rotation: 0,
  thickness: 0.5,
};
/** Resolve pie's parameters (absent or non-finite ⇒ flam3's default). */
export function resolvePieParams(v: Variation): PieParams {
  const d = CLASSIC_PIE_PARAMS;
  return {
    slices: finiteOr(v.pieSlices, d.slices),
    rotation: finiteOr(v.pieRotation, d.rotation),
    thickness: finiteOr(v.pieThickness, d.thickness),
  };
}

/* ---- flam3 batch 6 ------------------------------------------------ */

/** conic's resolved eccentricity and holes. */
export interface ConicParams {
  eccentricity: number;
  holes: number;
}
/** flam3 leaves both conic parameters 0 — the zero map. */
export const CLASSIC_CONIC_PARAMS: Readonly<ConicParams> = {
  eccentricity: 0,
  holes: 0,
};
/** Resolve conic's parameters (absent or non-finite ⇒ 0). */
export function resolveConicParams(v: Variation): ConicParams {
  return {
    eccentricity: finiteOr(v.conicEccentricity, 0),
    holes: finiteOr(v.conicHoles, 0),
  };
}

/** split's resolved band sizes. */
export interface SplitParams {
  xSize: number;
  ySize: number;
}
/** flam3 initializes both split sizes to 0 — the identity. */
export const CLASSIC_SPLIT_PARAMS: Readonly<SplitParams> = {
  xSize: 0,
  ySize: 0,
};
/** Resolve split's parameters (absent or non-finite ⇒ 0). */
export function resolveSplitParams(v: Variation): SplitParams {
  return {
    xSize: finiteOr(v.splitXSize, 0),
    ySize: finiteOr(v.splitYSize, 0),
  };
}

/** bent2's resolved negative-half factors. */
export interface Bent2Params {
  x: number;
  y: number;
}
/** flam3 initializes both bent2 factors to 1 — the identity. */
export const CLASSIC_BENT2_PARAMS: Readonly<Bent2Params> = { x: 1, y: 1 };
/** Resolve bent2's parameters (absent or non-finite ⇒ 1). */
export function resolveBent2Params(v: Variation): Bent2Params {
  return { x: finiteOr(v.bent2X, 1), y: finiteOr(v.bent2Y, 1) };
}

/** wedge_sph's resolved angle, hole, count and swirl. */
export interface WedgeSphParams {
  angle: number;
  hole: number;
  count: number;
  swirl: number;
}
/** flam3's wedge_sph initializer. */
export const CLASSIC_WEDGE_SPH_PARAMS: Readonly<WedgeSphParams> = {
  angle: 0,
  hole: 0,
  count: 1,
  swirl: 0,
};
/** Resolve wedge_sph's parameters (absent or non-finite ⇒ flam3's
 * default). count stays a real, as flam3 reads it. */
export function resolveWedgeSphParams(v: Variation): WedgeSphParams {
  const d = CLASSIC_WEDGE_SPH_PARAMS;
  return {
    angle: finiteOr(v.wedgeSphAngle, d.angle),
    hole: finiteOr(v.wedgeSphHole, d.hole),
    count: finiteOr(v.wedgeSphCount, d.count),
    swirl: finiteOr(v.wedgeSphSwirl, d.swirl),
  };
}

/* ---- flam3 batch 9's parameters: each absent or non-finite ⇒ flam3's
 * initialize_xforms default. ------------------------------------------- */

/** cell's resolved cell size. */
export interface CellParams {
  size: number;
}
/** flam3 initializes cell_size to 1. */
export const CLASSIC_CELL_PARAMS: Readonly<CellParams> = { size: 1 };
/** Resolve cell's parameter (absent or non-finite ⇒ 1). */
export function resolveCellParams(v: Variation): CellParams {
  return { size: finiteOr(v.cellSize, 1) };
}

/** escher's resolved beta. */
export interface EscherParams {
  beta: number;
}
/** flam3 initializes escher_beta to 0. */
export const CLASSIC_ESCHER_PARAMS: Readonly<EscherParams> = { beta: 0 };
/** Resolve escher's parameter (absent or non-finite ⇒ 0). */
export function resolveEscherParams(v: Variation): EscherParams {
  return { beta: finiteOr(v.escherBeta, 0) };
}

/** modulus's resolved half-widths. */
export interface ModulusParams {
  x: number;
  y: number;
}
/** flam3 initializes both modulus half-widths to 0 — the zero map. */
export const CLASSIC_MODULUS_PARAMS: Readonly<ModulusParams> = { x: 0, y: 0 };
/** Resolve modulus's parameters (absent or non-finite ⇒ 0). */
export function resolveModulusParams(v: Variation): ModulusParams {
  return { x: finiteOr(v.modulusX, 0), y: finiteOr(v.modulusY, 0) };
}

/** splits' resolved offsets. */
export interface SplitsParams {
  x: number;
  y: number;
}
/** flam3 initializes both splits offsets to 0 — the identity. */
export const CLASSIC_SPLITS_PARAMS: Readonly<SplitsParams> = { x: 0, y: 0 };
/** Resolve splits' parameters (absent or non-finite ⇒ 0). */
export function resolveSplitsParams(v: Variation): SplitsParams {
  return { x: finiteOr(v.splitsX, 0), y: finiteOr(v.splitsY, 0) };
}

/** stripes' resolved space and warp. */
export interface StripesParams {
  space: number;
  warp: number;
}
/** flam3 initializes stripes space and warp to 0 — the identity. */
export const CLASSIC_STRIPES_PARAMS: Readonly<StripesParams> = {
  space: 0,
  warp: 0,
};
/** Resolve stripes' parameters (absent or non-finite ⇒ 0). */
export function resolveStripesParams(v: Variation): StripesParams {
  return {
    space: finiteOr(v.stripesSpace, 0),
    warp: finiteOr(v.stripesWarp, 0),
  };
}

/** whorl's resolved inside and outside twists. */
export interface WhorlParams {
  inside: number;
  outside: number;
}
/** flam3 initializes both whorl twists to 0. */
export const CLASSIC_WHORL_PARAMS: Readonly<WhorlParams> = {
  inside: 0,
  outside: 0,
};
/** Resolve whorl's parameters (absent or non-finite ⇒ 0). */
export function resolveWhorlParams(v: Variation): WhorlParams {
  return {
    inside: finiteOr(v.whorlInside, 0),
    outside: finiteOr(v.whorlOutside, 0),
  };
}

/** flux's resolved spread. */
export interface FluxParams {
  spread: number;
}
/** flam3 initializes flux_spread to 0. */
export const CLASSIC_FLUX_PARAMS: Readonly<FluxParams> = { spread: 0 };
/** Resolve flux's parameter (absent or non-finite ⇒ 0). */
export function resolveFluxParams(v: Variation): FluxParams {
  return { spread: finiteOr(v.fluxSpread, 0) };
}

/* ---- flam3 batch 10's parameters: each absent or non-finite ⇒ flam3's
 * initialize_xforms default (wedge_julia's precalcs run in its closure). - */

/** cpow's resolved parameters (flam3's cpow_r, cpow_i, cpow_power). */
export interface CpowParams {
  r: number;
  i: number;
  power: number;
}
/** flam3's initialize_xforms defaults for cpow. */
export const CLASSIC_CPOW_PARAMS: Readonly<CpowParams> = {
  r: 1,
  i: 0,
  power: 1,
};
/** Resolve cpow's parameters (absent or non-finite ⇒ flam3's default). */
export function resolveCpowParams(v: Variation): CpowParams {
  const d = CLASSIC_CPOW_PARAMS;
  return {
    r: finiteOr(v.cpowR, d.r),
    i: finiteOr(v.cpowI, d.i),
    power: finiteOr(v.cpowPower, d.power),
  };
}

/** curve's resolved parameters (flam3's curve_xamp, curve_yamp, curve_xlength, curve_ylength). */
export interface CurveParams {
  xAmp: number;
  yAmp: number;
  xLength: number;
  yLength: number;
}
/** flam3's initialize_xforms defaults for curve. */
export const CLASSIC_CURVE_PARAMS: Readonly<CurveParams> = {
  xAmp: 0,
  yAmp: 0,
  xLength: 1,
  yLength: 1,
};
/** Resolve curve's parameters (absent or non-finite ⇒ flam3's default). */
export function resolveCurveParams(v: Variation): CurveParams {
  const d = CLASSIC_CURVE_PARAMS;
  return {
    xAmp: finiteOr(v.curveXAmp, d.xAmp),
    yAmp: finiteOr(v.curveYAmp, d.yAmp),
    xLength: finiteOr(v.curveXLength, d.xLength),
    yLength: finiteOr(v.curveYLength, d.yLength),
  };
}

/** lazysusan's resolved parameters (flam3's lazysusan_space, lazysusan_twist, lazysusan_spin, lazysusan_x, lazysusan_y). */
export interface LazysusanParams {
  space: number;
  twist: number;
  spin: number;
  x: number;
  y: number;
}
/** flam3's initialize_xforms defaults for lazysusan. */
export const CLASSIC_LAZYSUSAN_PARAMS: Readonly<LazysusanParams> = {
  space: 0,
  twist: 0,
  spin: 0,
  x: 0,
  y: 0,
};
/** Resolve lazysusan's parameters (absent or non-finite ⇒ flam3's default). */
export function resolveLazysusanParams(v: Variation): LazysusanParams {
  const d = CLASSIC_LAZYSUSAN_PARAMS;
  return {
    space: finiteOr(v.lazysusanSpace, d.space),
    twist: finiteOr(v.lazysusanTwist, d.twist),
    spin: finiteOr(v.lazysusanSpin, d.spin),
    x: finiteOr(v.lazysusanX, d.x),
    y: finiteOr(v.lazysusanY, d.y),
  };
}

/** oscilloscope's resolved parameters (flam3's oscilloscope_separation, oscilloscope_frequency, oscilloscope_amplitude, oscilloscope_damping). */
export interface OscilloscopeParams {
  separation: number;
  frequency: number;
  amplitude: number;
  damping: number;
}
/** flam3's initialize_xforms defaults for oscilloscope. */
export const CLASSIC_OSCILLOSCOPE_PARAMS: Readonly<OscilloscopeParams> = {
  separation: 1,
  frequency: Math.PI,
  amplitude: 1,
  damping: 0,
};
/** Resolve oscilloscope's parameters (absent or non-finite ⇒ flam3's default). */
export function resolveOscilloscopeParams(v: Variation): OscilloscopeParams {
  const d = CLASSIC_OSCILLOSCOPE_PARAMS;
  return {
    separation: finiteOr(v.oscilloscopeSeparation, d.separation),
    frequency: finiteOr(v.oscilloscopeFrequency, d.frequency),
    amplitude: finiteOr(v.oscilloscopeAmplitude, d.amplitude),
    damping: finiteOr(v.oscilloscopeDamping, d.damping),
  };
}

/** popcorn2's resolved parameters (flam3's popcorn2_x, popcorn2_y, popcorn2_c). */
export interface Popcorn2Params {
  x: number;
  y: number;
  c: number;
}
/** flam3's initialize_xforms defaults for popcorn2. */
export const CLASSIC_POPCORN2_PARAMS: Readonly<Popcorn2Params> = {
  x: 0,
  y: 0,
  c: 0,
};
/** Resolve popcorn2's parameters (absent or non-finite ⇒ flam3's default). */
export function resolvePopcorn2Params(v: Variation): Popcorn2Params {
  const d = CLASSIC_POPCORN2_PARAMS;
  return {
    x: finiteOr(v.popcorn2X, d.x),
    y: finiteOr(v.popcorn2Y, d.y),
    c: finiteOr(v.popcorn2C, d.c),
  };
}

/** separation's resolved parameters (flam3's separation_x, separation_xinside, separation_y, separation_yinside). */
export interface SeparationParams {
  x: number;
  xInside: number;
  y: number;
  yInside: number;
}
/** flam3's initialize_xforms defaults for separation. */
export const CLASSIC_SEPARATION_PARAMS: Readonly<SeparationParams> = {
  x: 0,
  xInside: 0,
  y: 0,
  yInside: 0,
};
/** Resolve separation's parameters (absent or non-finite ⇒ flam3's default). */
export function resolveSeparationParams(v: Variation): SeparationParams {
  const d = CLASSIC_SEPARATION_PARAMS;
  return {
    x: finiteOr(v.separationX, d.x),
    xInside: finiteOr(v.separationXInside, d.xInside),
    y: finiteOr(v.separationY, d.y),
    yInside: finiteOr(v.separationYInside, d.yInside),
  };
}

/** wedge's resolved parameters (flam3's wedge_angle, wedge_hole, wedge_count, wedge_swirl). */
export interface WedgeParams {
  angle: number;
  hole: number;
  count: number;
  swirl: number;
}
/** flam3's initialize_xforms defaults for wedge. */
export const CLASSIC_WEDGE_PARAMS: Readonly<WedgeParams> = {
  angle: 0,
  hole: 0,
  count: 1,
  swirl: 0,
};
/** Resolve wedge's parameters (absent or non-finite ⇒ flam3's default). */
export function resolveWedgeParams(v: Variation): WedgeParams {
  const d = CLASSIC_WEDGE_PARAMS;
  return {
    angle: finiteOr(v.wedgeAngle, d.angle),
    hole: finiteOr(v.wedgeHole, d.hole),
    count: finiteOr(v.wedgeCount, d.count),
    swirl: finiteOr(v.wedgeSwirl, d.swirl),
  };
}

/** wedge_julia's resolved parameters (flam3's wedge_julia_power, wedge_julia_dist, wedge_julia_count, wedge_julia_angle). */
export interface WedgeJuliaParams {
  power: number;
  dist: number;
  count: number;
  angle: number;
}
/** flam3's initialize_xforms defaults for wedge_julia. */
export const CLASSIC_WEDGE_JULIA_PARAMS: Readonly<WedgeJuliaParams> = {
  power: 1,
  dist: 0,
  count: 1,
  angle: 0,
};
/** Resolve wedge_julia's parameters (absent or non-finite ⇒ flam3's default). */
export function resolveWedgeJuliaParams(v: Variation): WedgeJuliaParams {
  const d = CLASSIC_WEDGE_JULIA_PARAMS;
  return {
    power: finiteOr(v.wedgeJuliaPower, d.power),
    dist: finiteOr(v.wedgeJuliaDist, d.dist),
    count: finiteOr(v.wedgeJuliaCount, d.count),
    angle: finiteOr(v.wedgeJuliaAngle, d.angle),
  };
}

/** auger's resolved parameters (flam3's auger_freq, auger_weight, auger_sym, auger_scale). */
export interface AugerParams {
  freq: number;
  weight: number;
  sym: number;
  scale: number;
}
/** flam3's initialize_xforms defaults for auger. */
export const CLASSIC_AUGER_PARAMS: Readonly<AugerParams> = {
  freq: 1,
  weight: 0.5,
  sym: 0,
  scale: 1,
};
/** Resolve auger's parameters (absent or non-finite ⇒ flam3's default). */
export function resolveAugerParams(v: Variation): AugerParams {
  const d = CLASSIC_AUGER_PARAMS;
  return {
    freq: finiteOr(v.augerFreq, d.freq),
    weight: finiteOr(v.augerWeight, d.weight),
    sym: finiteOr(v.augerSym, d.sym),
    scale: finiteOr(v.augerScale, d.scale),
  };
}

/** mobius's resolved parameters (flam3's mobius_re_a, mobius_im_a, mobius_re_b, mobius_im_b, mobius_re_c, mobius_im_c, mobius_re_d, mobius_im_d). */
export interface MobiusParams {
  reA: number;
  imA: number;
  reB: number;
  imB: number;
  reC: number;
  imC: number;
  reD: number;
  imD: number;
}
/** flam3's initialize_xforms defaults for mobius. */
export const CLASSIC_MOBIUS_PARAMS: Readonly<MobiusParams> = {
  reA: 0,
  imA: 0,
  reB: 0,
  imB: 0,
  reC: 0,
  imC: 0,
  reD: 0,
  imD: 0,
};
/** Resolve mobius's parameters (absent or non-finite ⇒ flam3's default). */
export function resolveMobiusParams(v: Variation): MobiusParams {
  const d = CLASSIC_MOBIUS_PARAMS;
  return {
    reA: finiteOr(v.mobiusReA, d.reA),
    imA: finiteOr(v.mobiusImA, d.imA),
    reB: finiteOr(v.mobiusReB, d.reB),
    imB: finiteOr(v.mobiusImB, d.imB),
    reC: finiteOr(v.mobiusReC, d.reC),
    imC: finiteOr(v.mobiusImC, d.imC),
    reD: finiteOr(v.mobiusReD, d.reD),
    imD: finiteOr(v.mobiusImD, d.imD),
  };
}

/** The summed pre_blur weight of a variation list — flam3's `has_preblur`.
 * pre_blur is not a summed term: flam3 jitters the affine output by
 * `rndG·(cos, sin)(2πU₅)`, `rndG = weight·(U₁+U₂+U₃+U₄-2)`, BEFORE every
 * other variation reads it. Repeated entries add (one flam3 xform carries
 * one weight). The CPU composers and both GPU packers read it here. */
export function preBlurWeight(
  variations: readonly Variation[] | undefined,
): number {
  let total = 0;
  for (const v of variations ?? []) {
    if (v.type === "pre_blur" && Number.isFinite(v.weight)) total += v.weight;
  }
  return total;
}

/** The whole measured exact-flam3 vocabulary: the parametric family, the
 * bipolar/diamond/ex/pdj/rings batch and batches 1 to 7. Surface-family refusals
 * use this broader set rather than the parameter-only guard so every one of
 * them is named. */
export type ExactFlam3VariationType =
  | ParametricVariationType
  | "bipolar"
  | "diamond"
  | "ex"
  | "pdj"
  | "rings"
  | "fisheye"
  | "waves"
  | "gaussian_blur"
  | "rectangles"
  | "blur"
  | "cylinder"
  | "hyperbolic"
  | "rings2"
  | "eyefish"
  | "radial_blur"
  | "perspective"
  | "exponential"
  | "noise"
  | "super_shape"
  | "fan"
  | "power"
  | "bent"
  | "cross"
  | "cosine"
  | "popcorn"
  | "parabola"
  | "waves2"
  | "disc2"
  | "secant2"
  | "arch"
  | "flower"
  | "blob"
  | "pre_blur"
  | "ngon"
  | "fan2"
  | "pie"
  | "rays"
  | "tangent"
  | "blade"
  | "conic"
  | "split"
  | "twintrian"
  | "bent2"
  | "wedge_sph"
  | "exp"
  | "log"
  | "sin"
  | "cos"
  | "tan"
  | "sec"
  | "csc"
  | "cot"
  | "sinh"
  | "cosh"
  | "tanh"
  | "sech"
  | "csch"
  | "coth"
  | "square"
  | "boarders"
  | "butterfly"
  | "edisc"
  | "elliptic"
  | "foci"
  | "loonie"
  | "polar2"
  | "scry"
  | "cell"
  | "escher"
  | "modulus"
  | "splits"
  | "stripes"
  | "whorl"
  | "flux"
  | "cpow"
  | "curve"
  | "lazysusan"
  | "oscilloscope"
  | "popcorn2"
  | "separation"
  | "wedge"
  | "wedge_julia"
  | "auger"
  | "mobius";

export function isExactFlam3VariationType(
  type: VariationType,
): type is ExactFlam3VariationType {
  return (
    isParametricVariationType(type) ||
    type === "bipolar" ||
    type === "diamond" ||
    type === "ex" ||
    type === "pdj" ||
    type === "rings" ||
    type === "fisheye" ||
    type === "waves" ||
    type === "gaussian_blur" ||
    type === "rectangles" ||
    type === "blur" ||
    type === "cylinder" ||
    type === "hyperbolic" ||
    type === "rings2" ||
    type === "eyefish" ||
    type === "radial_blur" ||
    type === "perspective" ||
    type === "exponential" ||
    type === "noise" ||
    type === "super_shape" ||
    type === "fan" ||
    type === "power" ||
    type === "bent" ||
    type === "cross" ||
    type === "cosine" ||
    type === "popcorn" ||
    type === "parabola" ||
    type === "waves2" ||
    type === "disc2" ||
    type === "secant2" ||
    type === "arch" ||
    type === "flower" ||
    type === "blob" ||
    type === "pre_blur" ||
    type === "ngon" ||
    type === "fan2" ||
    type === "pie" ||
    type === "rays" ||
    type === "tangent" ||
    type === "blade" ||
    type === "conic" ||
    type === "split" ||
    type === "twintrian" ||
    type === "bent2" ||
    type === "wedge_sph" ||
    isComplexFunctionVariationType(type) ||
    type === "square" ||
    type === "boarders" ||
    type === "butterfly" ||
    type === "edisc" ||
    type === "elliptic" ||
    type === "foci" ||
    type === "loonie" ||
    type === "polar2" ||
    type === "scry" ||
    type === "cell" ||
    type === "escher" ||
    type === "modulus" ||
    type === "splits" ||
    type === "stripes" ||
    type === "whorl" ||
    type === "flux" ||
    type === "cpow" ||
    type === "curve" ||
    type === "lazysusan" ||
    type === "oscilloscope" ||
    type === "popcorn2" ||
    type === "separation" ||
    type === "wedge" ||
    type === "wedge_julia" ||
    type === "auger" ||
    type === "mobius"
  );
}

/** flam3 batch 7, the complex-function family (var82..var95), in flam3's
 * own order. Parameterless and draw-free; listed once here so the analyzer
 * refusals and tests name the same fourteen. */
export const COMPLEX_FUNCTION_VARIATION_TYPES = [
  "exp",
  "log",
  "sin",
  "cos",
  "tan",
  "sec",
  "csc",
  "cot",
  "sinh",
  "cosh",
  "tanh",
  "sech",
  "csch",
  "coth",
] as const satisfies readonly VariationType[];

export type ComplexFunctionVariationType =
  (typeof COMPLEX_FUNCTION_VARIATION_TYPES)[number];

export function isComplexFunctionVariationType(
  type: VariationType,
): type is ComplexFunctionVariationType {
  return (
    COMPLEX_FUNCTION_VARIATION_TYPES as readonly VariationType[]
  ).includes(type);
}

/** Active exact-flam3 batch entries in document order, deduplicated. */
export function activeExactFlam3VariationTypes(
  variations: Variation[] | undefined,
): ExactFlam3VariationType[] {
  const out: ExactFlam3VariationType[] = [];
  for (const v of variations ?? []) {
    if (
      isExactFlam3VariationType(v.type) &&
      Number.isFinite(v.weight) &&
      v.weight !== 0 &&
      !out.includes(v.type)
    ) {
      out.push(v.type);
    }
  }
  return out;
}

/** flam3 var55 (`bipolar`) at an already-resolved shift. The two logarithm
 * arguments are algebraic squares, `(x±1)^2+y^2`; flooring only their exact
 * singular zeros extends flam3's formula to a finite total map. */
export function bipolarVariationFn(shift: number): VariationFn {
  return (x, y, z) => {
    const x2y2 = x * x + y * y;
    const t = x2y2 + 1;
    const x2 = 2 * x;
    let a = 0.5 * Math.atan2(2 * y, x2y2 - 1) - (Math.PI / 2) * shift;
    if (a > Math.PI / 2) {
      a = -Math.PI / 2 + ((a + Math.PI / 2) % Math.PI);
    } else if (a < -Math.PI / 2) {
      a = Math.PI / 2 - ((Math.PI / 2 - a) % Math.PI);
    }
    const numerator = t + x2;
    const denominator = t - x2;
    // Preserve flam3's quotient-and-log operation for every nonsingular
    // input. Only an algebraic zero (or a negative from final-bit rounding)
    // takes the shared finite extension. The safe term is large enough that
    // this quotient remains representable in both f32 WGSL and f64 TS.
    const logRatio = Math.log(
      (numerator > 0 ? numerator : BIPOLAR_SAFE_TERM) /
        (denominator > 0 ? denominator : BIPOLAR_SAFE_TERM),
    );
    return [0.25 * (2 / Math.PI) * logRatio, (2 / Math.PI) * a, z];
  };
}

/** flam3 var24 (`pdj`) at already-resolved coefficients. */
export function pdjVariationFn(p: PdjParams): VariationFn {
  const { a, b, c, d } = p;
  return (x, y, z) => [
    Math.sin(a * y) - Math.cos(b * x),
    Math.sin(c * x) - Math.cos(d * y),
    z,
  ];
}

/** flam3 var21 (`rings`). `preTranslateX` is the live composed pre-affine
 * x translation ({@link PreAffineCoupling}'s `c20`) (`c[2][0]` on flam3's wire), deliberately not a new
 * per-variation parameter. */
export function ringsVariationFn(preTranslateX: number): VariationFn {
  const tx = Number.isFinite(preTranslateX) ? preTranslateX : 0;
  const dx = tx * tx + FLAM3_EPS;
  return (x, y, z) => {
    const radius = Math.hypot(x, y);
    if (radius === 0) return [0, 0, z];
    const warpedRadius = ((radius + dx) % (2 * dx)) - dx + radius * (1 - dx);
    return [(y / radius) * warpedRadius, (x / radius) * warpedRadius, z];
  };
}

/** flam3 var15 (`waves`) bound to a transform's live pre-affine coupling:
 * `x + c10·sin(y / (c20² + EPS))`, `y + c11·sin(x / (c21² + EPS))`, with
 * flam3's own EPS and its precalc's reciprocal form (`waves_dx2`). Non-
 * finite coefficients read as 0, the `rings` binder's rule. */
export function wavesVariationFn(c: PreAffineCoupling): VariationFn {
  const fin = (n: number) => (Number.isFinite(n) ? n : 0);
  const c10 = fin(c.c10);
  const c11 = fin(c.c11);
  const c20 = fin(c.c20);
  const c21 = fin(c.c21);
  const dx2 = 1 / (c20 * c20 + FLAM3_EPS);
  const dy2 = 1 / (c21 * c21 + FLAM3_EPS);
  return (x, y, z) => [
    x + c10 * Math.sin(y * dx2),
    y + c11 * Math.sin(x * dy2),
    z,
  ];
}

/** flam3 var40 (`rectangles`) at already-resolved cell sizes. A zero size
 * passes its axis through, exactly flam3's branch. */
export function rectanglesVariationFn(p: RectanglesParams): VariationFn {
  const { x: rx, y: ry } = p;
  return (x, y, z) => [
    rx === 0 ? x : (2 * Math.floor(x / rx) + 1) * rx - x,
    ry === 0 ? y : (2 * Math.floor(y / ry) + 1) * ry - y,
    z,
  ];
}

/** flam3 var26 (`rings2`) at an already-resolved `rings2_val`:
 * `R = r + r(1-dx) - 2dx·(int)((r+dx)/(2dx))` with flam3's int cast
 * ({@link flam3IntCast}), output `(x/r·R, y/r·R)`. flam3's `precalc_sina`
 * is `x/r`, NaN at the origin; the finite extension there is planar zero
 * (the `diamond`/`rings` rule). */
export function rings2VariationFn(val: number): VariationFn {
  const dx = rings2Dx(val);
  return (x, y, z) => {
    const r = Math.hypot(x, y);
    if (r === 0) return [0, 0, z];
    const R = r - 2 * dx * flam3IntCast((r + dx) / (2 * dx)) + r * (1 - dx);
    return [(x / r) * R, (y / r) * R, z];
  };
}

/** flam3 var36 (`radial_blur`) at resolved spin/zoom, bound to its OWN blend
 * weight. flam3 scales the pseudo-gaussian by the weight —
 * `rndG = w·(Σ4 uniforms - 2)` — and adds `ra·(cos, sin)(atan2(y,x) +
 * spin·rndG) + (zoom·rndG - 1)·(x, y)` UNscaled. This engine's blend
 * multiplies every entry by its weight, so the closure returns that
 * contribution divided by the weight it was bound to (the composer never
 * binds a zero weight). FOUR draws, radius terms only. */
export function radialBlurVariationFn(
  p: RadialBlurParams,
  weight: number,
): VariationFn {
  const { spin, zoom } = p;
  const inv = 1 / weight;
  return (x, y, z, rng) => {
    const rndG = weight * (rng() + rng() + rng() + rng() - 2);
    const ra = Math.hypot(x, y);
    const a = Math.atan2(y, x) + spin * rndG;
    const rz = zoom * rndG - 1;
    return [
      (ra * Math.cos(a) + rz * x) * inv,
      (ra * Math.sin(a) + rz * y) * inv,
      z,
    ];
  };
}

/** flam3 var30 (`perspective`) at resolved (precalc'd) parameters:
 * `t = 1/(dist - y·vsin)`, `(dist·x·t, vfcos·y·t)`. The pole `y·vsin =
 * dist` (every point at flam3's default dist = 0, angle = 0) takes the
 * finite extension planar zero — the dist = 0 map's own continuous value. */
export function perspectiveVariationFn(p: PerspectiveParams): VariationFn {
  const { dist, vsin, vfcos } = p;
  return (x, y, z) => {
    const d = dist - y * vsin;
    if (d === 0) return [0, 0, z];
    const t = 1 / d;
    return [dist * x * t, vfcos * y * t, z];
  };
}

/** flam3 var50 (`super_shape`) at resolved (precalc'd) parameters:
 * `θ = pm_4·atan2(y, x) + π/4`, `k = ((rnd·U + (1-rnd)·r) - holes) ·
 * (|cos θ|^n2 + |sin θ|^n3)^(-1/n1) / r`, output `k·(x, y)`. ONE draw per
 * call, taken even at rnd = 0 and at the origin, exactly as flam3 does. The
 * `/ r` pole at the origin takes planar zero (flam3 is NaN there). */
export function superShapeVariationFn(p: SuperShapeParams): VariationFn {
  const { rnd, n2, n3, holes, pm4, pneg1N1 } = p;
  return (x, y, z, rng) => {
    const u = rng();
    const r = Math.hypot(x, y);
    if (r === 0) return [0, 0, z];
    const theta = pm4 * Math.atan2(y, x) + Math.PI / 4;
    const t1 = Math.pow(Math.abs(Math.cos(theta)), n2);
    const t2 = Math.pow(Math.abs(Math.sin(theta)), n3);
    const k =
      ((rnd * u + (1 - rnd) * r - holes) * Math.pow(t1 + t2, pneg1N1)) / r;
    return [k * x, k * y, z];
  };
}

/** flam3 var17 (`popcorn`) bound to the live composed pre-affine
 * translation: `(x + c20·sin(tan 3y), y + c21·sin(tan 3x))`. Non-finite
 * coefficients read as 0, the `rings` rule. */
export function popcornVariationFn(c20: number, c21: number): VariationFn {
  const cx = Number.isFinite(c20) ? c20 : 0;
  const cy = Number.isFinite(c21) ? c21 : 0;
  return (x, y, z) => [
    x + cx * Math.sin(Math.tan(3 * y)),
    y + cy * Math.sin(Math.tan(3 * x)),
    z,
  ];
}

/** flam3 var53 (`parabola`) at resolved amplitudes: `(h·sin²r·U₁,
 * w·cos r·U₂)` — TWO draws, height's first. */
export function parabolaVariationFn(p: ParabolaParams): VariationFn {
  const { height, width } = p;
  return (x, y, z, rng) => {
    const r = Math.hypot(x, y);
    const sr = Math.sin(r);
    const ox = height * sr * sr * rng();
    const oy = width * Math.cos(r) * rng();
    return [ox, oy, z];
  };
}

/** flam3 var81 (`waves2`) at resolved parameters: `(x + sx·sin(y·fx),
 * y + sy·sin(x·fy))`. */
export function waves2VariationFn(p: Waves2Params): VariationFn {
  const { scaleX, scaleY, freqX, freqY } = p;
  return (x, y, z) => [
    x + scaleX * Math.sin(y * freqX),
    y + scaleY * Math.sin(x * freqY),
    z,
  ];
}

/** flam3 var49 (`disc2`) at resolved (precalc'd) parameters: `t =
 * timespi·(x+y)`, `r = atan2(x, y)/π` (flam3's swapped precalc_atan),
 * output `((sin t + cosadd)·r, (cos t + sinadd)·r)`. No pole: atan2(0, 0)
 * is 0 in both C and JS. */
export function disc2VariationFn(p: Disc2Params): VariationFn {
  const { timespi, sinadd, cosadd } = p;
  return (x, y, z) => {
    const t = timespi * (x + y);
    const r = Math.atan2(x, y) / Math.PI;
    return [(Math.sin(t) + cosadd) * r, (Math.cos(t) + sinadd) * r, z];
  };
}

/** flam3 var46 (`secant2`) bound to its OWN blend weight `w`: flam3 adds
 * `w·x` and `w·(1/cos(w·r) ± 1)` (+1 where the cosine is negative), so the
 * weight sits inside the cosine. The blend multiplies every entry by its
 * weight, so this closure returns `(x, 1/cos(w·r) ± 1)` exactly — no
 * division. A cosine of exactly 0 overflows; it escapes and reseeds. */
export function secant2VariationFn(weight: number): VariationFn {
  return (x, y, z) => {
    const cr = Math.cos(weight * Math.hypot(x, y));
    const icr = 1 / cr;
    return [x, cr < 0 ? icr + 1 : icr - 1, z];
  };
}

/** flam3 var41 (`arch`) bound to its OWN blend weight `w`: ONE draw, `a =
 * U·w·π`, flam3 adds `w·(sin a, sin²a/cos a)`. The input point is not read
 * at all. Returned without the weight, which the blend multiplies back. */
export function archVariationFn(weight: number): VariationFn {
  return (_x, _y, z, rng) => {
    const a = rng() * weight * Math.PI;
    const s = Math.sin(a);
    return [s, (s * s) / Math.cos(a), z];
  };
}

/** flam3 var51 (`flower`): ONE draw, `θ = atan2(y, x)`, `k = (U - holes)·
 * cos(petals·θ)/r`, output `k·(x, y)`. The `/ r` pole takes planar zero
 * (the draw is still taken there, as flam3 takes it). */
export function flowerVariationFn(p: FlowerParams): VariationFn {
  const { petals, holes } = p;
  return (x, y, z, rng) => {
    const u = rng();
    const r = Math.hypot(x, y);
    if (r === 0) return [0, 0, z];
    const k = ((u - holes) * Math.cos(petals * Math.atan2(y, x))) / r;
    return [k * x, k * y, z];
  };
}

/** flam3 var23 (`blob`): `a = atan2(x, y)` (flam3's swapped precalc_atan),
 * `R = r·(low + (high-low)·(½ + ½·sin(waves·a)))`, output `(x/r·R, y/r·R)`
 * (flam3's precalc_sina/cosa). Planar zero at the origin, where flam3's
 * `x/r` is NaN. */
export function blobVariationFn(p: BlobParams): VariationFn {
  const { low, high, waves } = p;
  const diff = high - low;
  return (x, y, z) => {
    const r = Math.hypot(x, y);
    if (r === 0) return [0, 0, z];
    const R =
      r * (low + diff * (0.5 + 0.5 * Math.sin(waves * Math.atan2(x, y))));
    return [(x / r) * R, (y / r) * R, z];
  };
}

/** flam3 var38 (`ngon`): `b = 2π/sides`, `φ = θ - b·⌊θ/b⌋` (θ = atan2(y,
 * x)) folded to `(-b/2, b/2]`, `amp = (corners·(1/(cos φ + EPS) - 1) +
 * circle)/(r^power + EPS)`, output `amp·(x, y)`. Finite at the origin
 * (flam3's EPS); sides 0 is NaN in flam3 and here alike. */
export function ngonVariationFn(p: NgonParams): VariationFn {
  const { sides, power, corners, circle } = p;
  const b = (2 * Math.PI) / sides;
  const halfPower = power / 2;
  return (x, y, z) => {
    const rf = Math.pow(x * x + y * y, halfPower);
    const theta = Math.atan2(y, x);
    let phi = theta - b * Math.floor(theta / b);
    if (phi > b / 2) phi -= b;
    const amp =
      (corners * (1 / (Math.cos(phi) + FLAM3_EPS) - 1) + circle) /
      (rf + FLAM3_EPS);
    return [x * amp, y * amp, z];
  };
}

/** flam3 var25 (`fan2`): `dx = π(x² + EPS)`, `a = atan2(x, y)` (swapped),
 * `t = a + y - dx·(int)((a + y)/dx)` with flam3's x86 int cast
 * ({@link flam3IntCast} — it overflows at the default x = 0 for |a + y| >
 * ~0.67), `a ∓ dx/2` by `t > dx/2`, output `r·(sin a, cos a)` — sine first,
 * unlike fan. */
export function fan2VariationFn(p: Fan2Params): VariationFn {
  const dx = fan2Dx(p.x);
  const dy = p.y;
  const dx2 = 0.5 * dx;
  return (x, y, z) => {
    const r = Math.hypot(x, y);
    let a = Math.atan2(x, y);
    const t = a + dy - dx * flam3IntCast((a + dy) / dx);
    a = t > dx2 ? a - dx2 : a + dx2;
    return [r * Math.sin(a), r * Math.cos(a), z];
  };
}

/** flam3 var37 (`pie`): THREE draws — slice `(int)(U₁·slices + ½)`
 * (flam3's int cast), angle `rotation + 2π(slice + U₂·thickness)/slices`,
 * radius U₃ — output `U₃·(cos, sin)(angle)`. The input point is not read. */
export function pieVariationFn(p: PieParams): VariationFn {
  const { slices, rotation, thickness } = p;
  return (_x, _y, z, rng) => {
    const sl = flam3IntCast(rng() * slices + 0.5);
    const a = rotation + (2 * Math.PI * (sl + rng() * thickness)) / slices;
    const r = rng();
    return [r * Math.cos(a), r * Math.sin(a), z];
  };
}

/** flam3 var44 (`rays`) bound to its OWN blend weight `w`: ONE draw, `a =
 * U·w·π`, flam3 adds `w·tan a·w/(x²+y²+EPS)·(cos x, sin y)` — the weight
 * twice, once inside the angle. Returned with one `w` removed, which the
 * blend multiplies back. No pole: flam3's EPS sits in the divisor. */
export function raysVariationFn(weight: number): VariationFn {
  return (x, y, z, rng) => {
    const ang = weight * rng() * Math.PI;
    const r = weight / (x * x + y * y + FLAM3_EPS);
    const tanr = Math.tan(ang) * r;
    return [tanr * Math.cos(x), tanr * Math.sin(y), z];
  };
}

/** flam3 var45 (`blade`) bound to its OWN blend weight `w`: ONE draw, `r =
 * U·w·hypot(x, y)`, flam3 adds `w·x·(cos r + sin r, cos r - sin r)` — both
 * outputs read x, flam3's quirk, kept. Returned without the weight. */
export function bladeVariationFn(weight: number): VariationFn {
  return (x, y, z, rng) => {
    const r = rng() * weight * Math.hypot(x, y);
    const s = Math.sin(r);
    const c = Math.cos(r);
    return [x * (c + s), x * (c - s), z];
  };
}

/** flam3 var47 (`twintrian`) bound to its OWN blend weight `w`: ONE draw,
 * `r = U·w·hypot(x, y)`, `diff = log10(sin²r) + cos r` — flam3's
 * `badvalue` (NaN or beyond ±1e10, so the -∞ of sin r = 0) replaced by -30
 * — then `w·x·(diff, diff - π·sin r)`. Both outputs read x, as in flam3.
 * Returned without the weight. */
export function twintrianVariationFn(weight: number): VariationFn {
  return (x, y, z, rng) => {
    const r = rng() * weight * Math.hypot(x, y);
    const s = Math.sin(r);
    let diff = Math.log10(s * s) + Math.cos(r);
    if (!(diff >= -1e10 && diff <= 1e10)) diff = -30;
    return [x * diff, x * (diff - s * Math.PI), z];
  };
}

/** flam3 var52 (`conic`) at resolved parameters: ONE draw, `ct = x/r`,
 * `k = (U - holes)·e/(1 + e·ct)/r`, output `k·(x, y)`. The draw is taken
 * even at the pole; `r = 0` (flam3 NaN, a direction-dependent limit)
 * returns planar zero. An exact zero `1 + e·ct` overflows and reseeds. */
export function conicVariationFn(p: ConicParams): VariationFn {
  const { eccentricity: e, holes } = p;
  return (x, y, z, rng) => {
    const u = rng();
    const r = Math.hypot(x, y);
    if (r === 0) return [0, 0, z];
    const k = ((u - holes) * e) / (1 + (e * x) / r) / r;
    return [k * x, k * y, z];
  };
}

/** flam3 var74 (`split`) at resolved sizes: y keeps its sign where
 * `cos(x·xSize·π) ≥ 0` and flips otherwise; x likewise off `cos(y·ySize·π)`.
 * The default (0, 0) is the identity. */
export function splitVariationFn(p: SplitParams): VariationFn {
  const { xSize, ySize } = p;
  return (x, y, z) => [
    Math.cos(y * ySize * Math.PI) >= 0 ? x : -x,
    Math.cos(x * xSize * Math.PI) >= 0 ? y : -y,
    z,
  ];
}

/** flam3 var54 (`bent2`): negative x scaled by `x`, negative y by `y`. The
 * default (1, 1) is the identity. */
export function bent2VariationFn(p: Bent2Params): VariationFn {
  const { x: bx, y: by } = p;
  return (x, y, z) => [x < 0 ? x * bx : x, y < 0 ? y * by : y, z];
}

/** flam3 var79 (`wedge_sph`): `ρ = 1/(r + EPS)`, `a = atan2(y, x) +
 * swirl·ρ`, wedge `c = ⌊(count·a + π)/(2π)⌋`, `a ← a·(1 - angle·count/
 * (2π)) + c·angle`, output `(ρ + hole)·(cos a, sin a)`. flam3's EPS keeps
 * the origin finite (ρ = 1e10). */
export function wedgeSphVariationFn(p: WedgeSphParams): VariationFn {
  const { angle, hole, count, swirl } = p;
  const compFac = 1 - angle * count * (1 / Math.PI) * 0.5;
  return (x, y, z) => {
    const r = 1 / (Math.hypot(x, y) + FLAM3_EPS);
    let a = Math.atan2(y, x) + swirl * r;
    const c = Math.floor((count * a + Math.PI) * (1 / Math.PI) * 0.5);
    a = a * compFac + c * angle;
    const rr = r + hole;
    return [rr * Math.cos(a), rr * Math.sin(a), z];
  };
}

/** flam3 var22 (`fan`) bound to the live composed pre-affine translation
 * ({@link PreAffineCoupling}'s `c20`, `c21` — flam3's `c[2][0]`, `c[2][1]`):
 * `dx = π(c20² + EPS)`, `a = atan2(x, y)` (flam3's swapped `precalc_atan`),
 * `a ± dx/2` by `fmod(a + c21, dx) > dx/2` (C's fmod, which JS `%` is), output
 * `r·(cos a, sin a)`. Non-finite coefficients read as 0, the `rings` rule. */
export function fanVariationFn(c20: number, c21: number): VariationFn {
  const tx = Number.isFinite(c20) ? c20 : 0;
  const dy = Number.isFinite(c21) ? c21 : 0;
  const dx = Math.PI * (tx * tx + FLAM3_EPS);
  const dx2 = 0.5 * dx;
  return (x, y, z) => {
    const r = Math.hypot(x, y);
    let a = Math.atan2(x, y);
    a += (a + dy) % dx > dx2 ? -dx2 : dx2;
    return [r * Math.cos(a), r * Math.sin(a), z];
  };
}

/**
 * The julian/juliascope warps at arbitrary parameters — {@link VARIATIONS}'s
 * two julia entries with their constants lifted out. Both apply the SAME
 * complex-power machinery to the input's xy-plane (flam3's var31/var33
 * verbatim semantics):
 *
 *     t     = trunc(|power| · rand01)                    — one RNG draw
 *     theta = (atan2(y, x) + 2π·t) / power               (julian)
 *     theta = (2π·t ± atan2(y, x)) / power, sign by
 *             branch parity: even t keeps +atan2, odd flips to −atan2
 *                                                            (juliascope)
 *     r     = (x² + y²)^(dist / (2·power))
 *
 * The weight multiplies OUTSIDE the function (`composeVariations`' blend),
 * the existing registry convention — so `r` carries no `w` here. Returns
 * the SHARED classic entry when the parameters are classic, so an
 * unparameterized document does not merely compute the same numbers, it
 * runs the same function — {@link foldVariationFn}'s early-return pattern
 * reproduced for the parametric family.
 */
export function juliaVariationFn(
  type: "julian" | "juliascope",
  p: JuliaParams,
): VariationFn {
  if (isClassicJuliaParams(p)) return VARIATIONS[type];
  const { power, dist } = p;
  return (x, y, z, rng) => {
    const t = Math.trunc(Math.abs(power) * rng());
    const a = Math.atan2(y, x);
    const theta =
      type === "julian"
        ? (a + TWO_PI * t) / power
        : (TWO_PI * t + (t % 2 === 0 ? a : -a)) / power;
    const r = Math.pow(x * x + y * y, dist / (2 * power));
    return [r * Math.cos(theta), r * Math.sin(theta), z];
  };
}

/**
 * The curl warp at arbitrary coefficients — flam3's var46 verbatim: the
 * complex reciprocal `(x+iy) / (1 + c1·z + c2·z²)` expanded into real
 * arithmetic over the input's xy-plane,
 *
 *     re = 1 + c1·x + c2·(x² − y²)
 *     im = c1·y + 2·c2·x·y
 *     r  = w / (re² + im²)          — weight outside, per the registry
 *     x' = (x·re + y·im)·r,  y' = (y·re − x·im)·r
 *
 * The divisor carries the module's own EPS floor (the `spherical`/
 * `horseshoe` convention): at the classic c1 = 1, c2 = 0 the exact
 * reciprocal's `re² + im²` vanishes at exactly (−1, 0), and an EPS-floor is
 * what keeps this module's totality promise there rather than a flam3-
 * faithful 1/0. Returns the SHARED classic entry at classic parameters.
 */
export function curlVariationFn(p: CurlParams): VariationFn {
  if (isClassicCurlParams(p)) return VARIATIONS.curl;
  const { c1, c2 } = p;
  return (x, y, z) => {
    const re = 1 + c1 * x + c2 * (x * x - y * y);
    const im = c1 * y + 2 * c2 * x * y;
    const r = 1 / (re * re + im * im + EPS);
    return [(x * re + y * im) * r, (y * re - x * im) * r, z];
  };
}

/** The parametric family's blend dispatch — {@link composeVariations}' and
 * {@link composeVariations4}'s shared second arm beside the fold family's:
 * resolves ONCE per compose, never per plotted point, and returns the
 * shared classic function object when nothing was authored. */
export function parametricVariationFn(
  type: ParametricVariationType,
  v: Variation,
): VariationFn {
  if (type === "curl") return curlVariationFn(resolveCurlParams(v));
  return juliaVariationFn(type, resolveJuliaParams(type, v));
}

/**
 * The White/Nylander triplex 8th power — the Mandelbulb's map.
 * The "triplex" product is the spherical-coordinate one, `(r, θ, φ) · (r',
 * θ', φ') = (r·r', θ+θ', φ+φ')` with `z` as the polar axis, so the 8th power
 * is `(r, θ, φ) ↦ (r⁸, 8θ, 8φ)`:
 *
 *     x' = r⁸·sin(8θ)·cos(8φ)   y' = r⁸·sin(8θ)·sin(8φ)   z' = r⁸·cos(8θ)
 *     cos θ = z/r,  ρ = √(x²+y²),  (cos φ, sin φ) = (x, y)/ρ
 *
 * Written WITHOUT trigonometry, which is an exact rewrite and not an
 * approximation: `cos 8θ` and `sin 8θ / sin θ` are the Chebyshev polynomials
 * `T₈`/`U₇` evaluated at `cos θ` (homogenised here so no division by `r`
 * appears), and `(cos 8φ, sin 8φ)` is the 8th power of the unit complex
 * number `(x + iy)/ρ` — de Moivre, three squarings. Measured: the estimator
 * built on it (`bulb-de.ts`) runs ~11x cheaper than the same loop with the
 * trigonometric form, and the two agree to 6e-14 relative — f64 rounding —
 * over 200k queries (`bulb-de.test.ts` pins the agreement;
 * `scripts/bulb-preview.harness.ts` is the measurement).
 *
 * NOT an algebra: triplex multiplication is neither associative nor
 * distributive, so `p⁸` means this closed form and nothing else — in
 * particular it is NOT `((p²)²)²`. Squaring three times re-canonicalises the
 * polar angle into `[0, π]` at every step and flips the azimuth by π
 * whenever it leaves, which renders a DIFFERENT object — measured: the two
 * disagree on 48.8% of a uniform query set, and the harness keeps the
 * squaring as the refutation's executable record. That non-associativity is
 * also why the power is baked in rather than parameterised: every power
 * needs its own closed form (the harness renders 3, 5 and 12 from the
 * trigonometric reference, which is the only form that generalises).
 *
 * Total on all finite input. On the polar axis (`ρ = 0`) `sin θ = 0`, so the
 * `x'`/`y'` terms vanish and the reciprocal is replaced by 0 rather than
 * floored by an EPS — the azimuth is genuinely undefined there, not merely
 * ill-conditioned, and 0 is the value the limit takes from every direction.
 */
export function triplexPow8(x: number, y: number, z: number): Vec3 {
  const a = x * x + y * y; // ρ²
  const r2 = a + z * z;
  const z2 = z * z;
  const r4 = r2 * r2;
  // z' = r⁸·T₈(z/r) = 128z⁸ − 256z⁶r² + 160z⁴r⁴ − 32z²r⁶ + r⁸.
  const zOut =
    128 * z2 * z2 * z2 * z2 -
    256 * z2 * z2 * z2 * r2 +
    160 * z2 * z2 * r4 -
    32 * z2 * r4 * r2 +
    r4 * r4;
  // r⁸·sin(8θ) = ρ · r⁷·U₇(z/r) = ρ · (128z⁷ − 192z⁵r² + 80z³r⁴ − 8z·r⁶).
  const s =
    128 * z2 * z2 * z2 * z -
    192 * z2 * z2 * z * r2 +
    80 * z2 * z * r4 -
    8 * z * r4 * r2;
  const rho = Math.sqrt(a);
  const inv = rho > 0 ? 1 / rho : 0;
  // (cos 8φ, sin 8φ) = ((x + iy)/ρ)⁸ — three complex squarings.
  const u1 = x * inv;
  const v1 = y * inv;
  const u2 = u1 * u1 - v1 * v1;
  const v2 = 2 * u1 * v1;
  const u4 = u2 * u2 - v2 * v2;
  const v4 = 2 * u2 * v2;
  const u8 = u4 * u4 - v4 * v4;
  const v8 = 2 * u4 * v4;
  return [rho * s * u8, rho * s * v8, zOut];
}

/* ---- flam3 batch 8: the parameterless geometric warps ----------------- */

/** C's `rint` under the default rounding mode: the nearest integer, ties
 * to EVEN (`rint(2.5) = 2`), where `Math.round` sends ties up. flam3's
 * `boarders` snaps to the lattice with it, and WGSL's `round` is the same
 * ties-to-even rule, so CPU and GPU agree on the half-integer lines. */
export function rintHalfEven(t: number): number {
  const r = Math.round(t);
  return r - t === 0.5 && r % 2 !== 0 ? r - 1 : r;
}

/** flam3 var57 (`butterfly`)'s constant `4/√(3π)`: flam3 writes
 * 1.3029400317411197908970256609023, which denotes exactly this double. */
export const BUTTERFLY_SCALE = 1.3029400317411197;

/** flam3 var61 (`edisc`)'s output divisor, as flam3 writes it. */
export const EDISC_DIVISOR = 11.57034632;

/** flam3 var43 (`square`): TWO draws, `(U₁ - ½, U₂ - ½)` — a unit square
 * of noise. The input point is not read. */
const square: VariationFn = (_x, _y, z, rng) => {
  const u = rng() - 0.5;
  return [u, rng() - 0.5, z];
};

/** flam3 var56 (`boarders`): ONE draw, taken first. The point snaps to its
 * nearest lattice point ({@link rintHalfEven}) with its offset halved; with
 * probability ¼ that is all, otherwise it is pushed a quarter toward the
 * cell edge its larger offset faces, sheared by the offset ratio. A
 * lattice point on that branch reads `0/0` (flam3's NaN, a
 * direction-dependent limit) and takes the finite extension, planar zero. */
const boarders: VariationFn = (x, y, z, rng) => {
  const roundX = rintHalfEven(x);
  const roundY = rintHalfEven(y);
  const offsetX = x - roundX;
  const offsetY = y - roundY;
  if (rng() >= 0.75) {
    return [offsetX * 0.5 + roundX, offsetY * 0.5 + roundY, z];
  }
  if (Math.abs(offsetX) >= Math.abs(offsetY)) {
    if (offsetX === 0) return [0, 0, z];
    if (offsetX >= 0) {
      return [
        offsetX * 0.5 + roundX + 0.25,
        offsetY * 0.5 + roundY + (0.25 * offsetY) / offsetX,
        z,
      ];
    }
    return [
      offsetX * 0.5 + roundX - 0.25,
      offsetY * 0.5 + roundY - (0.25 * offsetY) / offsetX,
      z,
    ];
  }
  if (offsetY >= 0) {
    return [
      offsetX * 0.5 + roundX + (offsetX / offsetY) * 0.25,
      offsetY * 0.5 + roundY + 0.25,
      z,
    ];
  }
  return [
    offsetX * 0.5 + roundX - (offsetX / offsetY) * 0.25,
    offsetY * 0.5 + roundY - 0.25,
    z,
  ];
};

/** flam3 var57 (`butterfly`): `r = c·√(|xy|/(EPS + x² + 4y²))` with `c =`
 * {@link BUTTERFLY_SCALE}, output `r·(x, 2y)`. flam3's EPS keeps the origin
 * finite. */
const butterfly: VariationFn = (x, y, z) => {
  const y2 = y * 2;
  const r =
    BUTTERFLY_SCALE *
    Math.sqrt(Math.abs(x * y) / (FLAM3_EPS + x * x + y2 * y2));
  return [r * x, r * y2, z];
};

/** flam3 var61 (`edisc`): elliptic coordinates about the foci (±1, 0) —
 * `xmax` the mean focal distance, `a1 = ln(xmax + √(xmax - 1))`, `a2 =
 * -acos(x/xmax)` — then `(cosh a2·cos a1, sinh a2·sin a1)/`
 * {@link EDISC_DIVISOR}, the sine negated where `y > 0`. Mathematically
 * `xmax ≥ 1`, `|x/xmax| ≤ 1` and both focal radicands are `≥ 0`; on the
 * focal segment rounding can cross those bounds by an ulp, where flam3
 * writes NaN — clamped back here (the formula's own value, not a fix). */
const edisc: VariationFn = (x, y, z) => {
  const tmp = x * x + y * y + 1;
  const tmp2 = 2 * x;
  const r1 = Math.sqrt(Math.max(0, tmp + tmp2));
  const r2 = Math.sqrt(Math.max(0, tmp - tmp2));
  const xmax = (r1 + r2) * 0.5;
  const a1 = Math.log(xmax + Math.sqrt(Math.max(0, xmax - 1)));
  const a2 = -Math.acos(clamp(x / xmax, -1, 1));
  const snv = y > 0 ? -Math.sin(a1) : Math.sin(a1);
  return [
    (Math.cosh(a2) * Math.cos(a1)) / EDISC_DIVISOR,
    (Math.sinh(a2) * snv) / EDISC_DIVISOR,
    z,
  ];
};

/** flam3 var62 (`elliptic`): the same elliptic coordinates as `edisc` —
 * `a = x/xmax` — output `(atan2(a, √(1 - a²)), ±ln(xmax + √(xmax - 1)))·2/π`,
 * the second positive where `y > 0`. flam3 clamps both radicands at 0
 * itself; the focal radicands get the same rounding clamp as `edisc`. */
const elliptic: VariationFn = (x, y, z) => {
  const tmp = x * x + y * y + 1;
  const x2 = 2 * x;
  const xmax =
    0.5 * (Math.sqrt(Math.max(0, tmp + x2)) + Math.sqrt(Math.max(0, tmp - x2)));
  const a = x / xmax;
  const b = 1 - a * a;
  const ssx = xmax - 1;
  const sb = b < 0 ? 0 : Math.sqrt(b);
  const sx = ssx < 0 ? 0 : Math.sqrt(ssx);
  const w = 1 / (Math.PI / 2);
  const l = w * Math.log(xmax + sx);
  return [w * Math.atan2(a, sb), y > 0 ? l : -l, z];
};

/** flam3 var64 (`foci`): `e = eˣ/2`, `t = 1/(e + 1/(4e) - cos y)` (= 1/(cosh
 * x - cos y)), output `t·(e - 1/(4e), sin y)`. The denominator is 0 at the
 * poles (0, 2kπ), the origin among them — planar zero. Overflow of `eˣ`
 * far out is not a pole: it escapes and reseeds. */
const foci: VariationFn = (x, y, z) => {
  const expx = Math.exp(x) * 0.5;
  const expnx = 0.25 / expx;
  const d = expx + expnx - Math.cos(y);
  if (d === 0) return [0, 0, z];
  const t = 1 / d;
  return [t * (expx - expnx), t * Math.sin(y), z];
};

/** flam3 var70 (`polar2`): `(atan2(x, y), ½·ln(x² + y²))/π` — flam3's
 * swapped `precalc_atan`. The origin (ln 0) is planar zero. */
const polar2: VariationFn = (x, y, z) => {
  const r2 = x * x + y * y;
  if (r2 === 0) return [0, 0, z];
  return [Math.atan2(x, y) / Math.PI, Math.log(r2) / (2 * Math.PI), z];
};

/** flam3 var66 (`loonie`) bound to its OWN blend weight `w`: inside the
 * circle `r² < w²` flam3 adds `w·√(w²/r² - 1)·(x, y)`, outside `w·(x, y)`.
 * Returned without the weight. The origin (`w²/0`, a direction-dependent
 * limit of length `w`) is planar zero. */
export function loonieVariationFn(weight: number): VariationFn {
  const w2 = weight * weight;
  return (x, y, z) => {
    const r2 = x * x + y * y;
    if (r2 >= w2) return [x, y, z];
    if (r2 === 0) return [0, 0, z];
    const r = Math.sqrt(w2 / r2 - 1);
    return [r * x, r * y, z];
  };
}

/** flam3 var72 (`scry`) bound to its OWN blend weight `w`: `r = 1/(√t·(t +
 * 1/(w + EPS)))`, `t = x² + y²`, and flam3 adds `r·(x, y)` WITHOUT the
 * weight — so it is returned over `w`, which the blend multiplies back. A
 * zero denominator (the origin, and for a negative weight the circle `t =
 * -1/(w + EPS)`) is planar zero. */
export function scryVariationFn(weight: number): VariationFn {
  const inv = 1 / (weight + FLAM3_EPS);
  return (x, y, z) => {
    const t = x * x + y * y;
    const d = Math.sqrt(t) * (t + inv);
    if (d === 0) return [0, 0, z];
    const r = 1 / d / weight;
    return [x * r, y * r, z];
  };
}

/* ---- flam3 batch 9: the light-parameter warps ------------------------- */

/** flam3 var58 (`cell`) at a resolved size `s`: the input cell `(⌊x/s⌋,
 * ⌊y/s⌋)` (flam3's int cast) is re-indexed so the four quadrants
 * interleave — non-negative `n → 2n`, negative `n → -(2n + 1)` — and the
 * point keeps its offset inside it; flam3 NEGATES the y output (`p1 -=`),
 * kept. Size 0 (flam3's `1/0`, a NaN map) is planar zero. */
export function cellVariationFn(p: CellParams): VariationFn {
  const size = p.size;
  const inv = 1 / size;
  return (x, y, z) => {
    if (size === 0) return [0, 0, z];
    let cx = flam3IntCast(Math.floor(x * inv));
    let cy = flam3IntCast(Math.floor(y * inv));
    const dx = x - cx * size;
    const dy = y - cy * size;
    cy = cy >= 0 ? cy * 2 : -(2 * cy + 1);
    cx = cx >= 0 ? cx * 2 : -(2 * cx + 1);
    return [dx + cx * size, -(dy + cy * size), z];
  };
}

/** flam3 var63 (`escher`) at a resolved beta: `vc = (1 + cos β)/2`, `vd =
 * sin β/2`, `m = exp(vc·ln r - vd·θ)`, `n = vc·θ + vd·ln r` (θ = atan2(y,
 * x)), output `m·(cos n, sin n)` — the complex power `z^(vc + i·vd)`. The
 * origin (`ln 0`) is planar zero, the limit wherever `vc > 0`. */
export function escherVariationFn(p: EscherParams): VariationFn {
  const vc = 0.5 * (1 + Math.cos(p.beta));
  const vd = 0.5 * Math.sin(p.beta);
  return (x, y, z) => {
    const r2 = x * x + y * y;
    if (r2 === 0) return [0, 0, z];
    const a = Math.atan2(y, x);
    const lnr = 0.5 * Math.log(r2);
    const m = Math.exp(vc * lnr - vd * a);
    const n = vc * a + vd * lnr;
    return [m * Math.cos(n), m * Math.sin(n), z];
  };
}

/** One axis of flam3 var68 (`modulus`): beyond `±m` the coordinate wraps
 * into `[-m, m)` by C's `fmod` (JS `%` is the same truncated remainder);
 * inside it passes through. A zero half-width (flam3's default: `fmod(t,
 * 0)` is NaN) is 0, the band's own limit as it closes. */
export function modulusAxis(t: number, m: number): number {
  const r = 2 * m;
  if (t > m) return r === 0 ? 0 : -m + ((t + m) % r);
  if (t < -m) return r === 0 ? 0 : m - ((m - t) % r);
  return t;
}

/** flam3 var68 (`modulus`) at resolved half-widths: {@link modulusAxis} on
 * each of x and y. At flam3's default (0, 0) it is the zero map. */
export function modulusVariationFn(p: ModulusParams): VariationFn {
  const { x: mx, y: my } = p;
  return (x, y, z) => [modulusAxis(x, mx), modulusAxis(y, my), z];
}

/** flam3 var75 (`splits`) at resolved offsets: each coordinate pushed
 * away from its axis by its offset (`x ≥ 0` → `x + sx`, else `x - sx`;
 * likewise y). The default (0, 0) is the identity. */
export function splitsVariationFn(p: SplitsParams): VariationFn {
  const { x: sx, y: sy } = p;
  return (x, y, z) => [x >= 0 ? x + sx : x - sx, y >= 0 ? y + sy : y - sy, z];
}

/** flam3 var76 (`stripes`) at resolved space and warp: `o = x - ⌊x + ½⌋`,
 * output `(o·(1 - space) + ⌊x + ½⌋, y + o²·warp)` — vertical stripes
 * narrowed by `space` and bent by `warp`. The default (0, 0) is the
 * identity. */
export function stripesVariationFn(p: StripesParams): VariationFn {
  const { space, warp } = p;
  return (x, y, z) => {
    const roundx = Math.floor(x + 0.5);
    const offsetx = x - roundx;
    return [offsetx * (1 - space) + roundx, y + offsetx * offsetx * warp, z];
  };
}

/** flam3 var80 (`whorl`) bound to its OWN blend weight `w` at resolved
 * twists: `θ' = θ + inside/(w - r)` where `r < w`, `θ + outside/(w - r)`
 * otherwise, flam3 adds `w·r·(cos θ', sin θ')`. Returned without the
 * weight. The circle `r = w` (flam3's `x/0`) is planar zero. */
export function whorlVariationFn(p: WhorlParams, weight: number): VariationFn {
  const { inside, outside } = p;
  return (x, y, z) => {
    const r = Math.sqrt(x * x + y * y);
    const d = weight - r;
    if (d === 0) return [0, 0, z];
    const a = Math.atan2(y, x) + (r < weight ? inside : outside) / d;
    return [r * Math.cos(a), r * Math.sin(a), z];
  };
}

/** flam3 var97 (`flux`) bound to its OWN blend weight `w` at a resolved
 * spread: bipolar about `(±w, 0)` — `R = w·(2 + spread)·√(ρ₊/ρ₋)` (ρ± the
 * distances to `(∓w, 0)`), `θ = (atan2(y, x - w) - atan2(y, x + w))/2`,
 * flam3 adds `R·(cos θ, sin θ)` (the weight once, inside R). Returned
 * without the weight. The pole `(w, 0)` (ρ₋ = 0) is planar zero. */
export function fluxVariationFn(p: FluxParams, weight: number): VariationFn {
  const k = 2 + p.spread;
  return (x, y, z) => {
    const xpw = x + weight;
    const xmw = x - weight;
    const den = Math.sqrt(y * y + xmw * xmw);
    if (den === 0) return [0, 0, z];
    const avgr = k * Math.sqrt(Math.sqrt(y * y + xpw * xpw) / den);
    const avga = (Math.atan2(y, xmw) - Math.atan2(y, xpw)) * 0.5;
    return [avgr * Math.cos(avga), avgr * Math.sin(avga), z];
  };
}

/* ---- flam3 batch 10: the heavy-parameter warps ----------------------- */

/** flam3 var59 (`cpow`) at resolved `(r, i, power)`: `z^((r + i·i)/power)`
 * on a random branch — `ang = vc·θ + vd·ln ρ + (2π/power)·⌊power·U⌋`,
 * `m = exp(vc·ln ρ − vd·θ)` (`vc = r/power`, `vd = i/power`). ONE draw
 * per application, taken before any pole so the stream shape never
 * changes. The origin (`log 0`) and `power = 0` (flam3's `x/0`) are planar
 * zero. */
export function cpowVariationFn(p: CpowParams): VariationFn {
  const { r: cr, i: ci, power } = p;
  const va = (2 * Math.PI) / power;
  const vc = cr / power;
  const vd = ci / power;
  return (x, y, z, rng) => {
    const u = rng();
    const sumsq = x * x + y * y;
    if (power === 0 || sumsq === 0) return [0, 0, z];
    const a = Math.atan2(y, x);
    const lnr = 0.5 * Math.log(sumsq);
    const ang = vc * a + vd * lnr + va * Math.floor(power * u);
    const m = Math.exp(vc * lnr - vd * a);
    return [m * Math.cos(ang), m * Math.sin(ang), z];
  };
}

/** flam3 var60 (`curve`) at resolved amplitudes and lengths: `x + xamp·
 * e^(−y²/xlength²)`, `y + yamp·e^(−x²/ylength²)`, each squared length
 * floored at flam3's 1e-20. */
export function curveVariationFn(p: CurveParams): VariationFn {
  const { xAmp, yAmp } = p;
  let xl = p.xLength * p.xLength;
  let yl = p.yLength * p.yLength;
  if (xl < 1e-20) xl = 1e-20;
  if (yl < 1e-20) yl = 1e-20;
  return (x, y, z) => [
    x + xAmp * Math.exp((-y * y) / xl),
    y + yAmp * Math.exp((-x * x) / yl),
    z,
  ];
}

/** flam3 var65 (`lazysusan`) bound to its OWN blend weight `w`: about the
 * centre `(lx, −ly)`, a point within `r < w` turns by `spin + twist·(w −
 * r)` and scales by `w`; outside it is pushed out by `w·(1 + space/r)`.
 * flam3 adds the centre offset WITHOUT the weight, so the value comes back
 * over `w`. The centre itself outside the disc (`r = 0`, only for `w ≤ 0`)
 * is planar zero. */
export function lazysusanVariationFn(
  p: LazysusanParams,
  weight: number,
): VariationFn {
  const { space, twist, spin, x: lx, y: ly } = p;
  if (weight === 0) return (_x, _y, z) => [0, 0, z];
  const ox = lx / weight;
  const oy = ly / weight;
  return (x, y, z) => {
    const px = x - lx;
    const py = y + ly;
    const r = Math.sqrt(px * px + py * py);
    if (r < weight) {
      const a = Math.atan2(py, px) + spin + twist * (weight - r);
      return [r * Math.cos(a) + ox, r * Math.sin(a) - oy, z];
    }
    if (r === 0) return [0, 0, z];
    const k = 1 + space / r;
    return [k * px + ox, k * py - oy, z];
  };
}

/** flam3 var69 (`oscilloscope`, flam3's `oscope_*` fields) at resolved
 * parameters: `t = amplitude·[e^(−|x|·damping)]·cos(2π·frequency·x) +
 * separation` (the exponential only when damping ≠ 0, as flam3 branches);
 * `y` is mirrored where `|y| ≤ t`. */
export function oscilloscopeVariationFn(p: OscilloscopeParams): VariationFn {
  const { separation, amplitude, damping } = p;
  const tpf = 2 * Math.PI * p.frequency;
  return (x, y, z) => {
    const t =
      damping === 0
        ? amplitude * Math.cos(tpf * x) + separation
        : amplitude * Math.exp(-Math.abs(x) * damping) * Math.cos(tpf * x) +
          separation;
    return Math.abs(y) <= t ? [x, -y, z] : [x, y, z];
  };
}

/** flam3 var71 (`popcorn2`) at resolved `(x, y, c)`: `x + px·sin(tan(c·y))`,
 * `y + py·sin(tan(c·x))`. */
export function popcorn2VariationFn(p: Popcorn2Params): VariationFn {
  const { x: px, y: py, c } = p;
  return (x, y, z) => [
    x + px * Math.sin(Math.tan(y * c)),
    y + py * Math.sin(Math.tan(x * c)),
    z,
  ];
}

/** flam3 var73 (`separation`) at resolved offsets: per axis, `√(t² + s²) −
 * t·inside` for `t > 0`, `−(√(t² + s²) + t·inside)` otherwise. */
export function separationVariationFn(p: SeparationParams): VariationFn {
  const sx2 = p.x * p.x;
  const sy2 = p.y * p.y;
  const { xInside, yInside } = p;
  return (x, y, z) => [
    x > 0
      ? Math.sqrt(x * x + sx2) - x * xInside
      : -(Math.sqrt(x * x + sx2) + x * xInside),
    y > 0
      ? Math.sqrt(y * y + sy2) - y * yInside
      : -(Math.sqrt(y * y + sy2) + y * yInside),
    z,
  ];
}

/** flam3 var77 (`wedge`) at resolved `(angle, hole, count, swirl)`:
 * {@link wedgeSphVariationFn}'s wedge on the plain radius — `a = θ +
 * swirl·r`, `c = ⌊(count·a + π)/(2π)⌋`, `a ← a·(1 − angle·count/(2π)) +
 * c·angle`, output `(r + hole)·(cos a, sin a)`. */
export function wedgeVariationFn(p: WedgeParams): VariationFn {
  const { angle, hole, count, swirl } = p;
  const compFac = 1 - angle * count * (1 / Math.PI) * 0.5;
  return (x, y, z) => {
    const r = Math.sqrt(x * x + y * y);
    let a = Math.atan2(y, x) + swirl * r;
    const c = Math.floor((count * a + Math.PI) * (1 / Math.PI) * 0.5);
    a = a * compFac + c * angle;
    const rr = r + hole;
    return [rr * Math.cos(a), rr * Math.sin(a), z];
  };
}

/** flam3 var78 (`wedge_julia`) at resolved `(power, dist, count, angle)`
 * with flam3's precalcs (`cf = 1 − angle·count/(2π)`, `rN = |power|`, `cn
 * = dist/power/2`): `r = ρ²ⁿ` on branch `⌊rN·U⌋` (flam3's int cast), `a =
 * (θ + 2π·branch)/power`, wedged as {@link wedgeVariationFn}. ONE draw per
 * application, before any pole. `power = 0` and the origin under a
 * negative `cn` (flam3's `x/0`) are planar zero. */
export function wedgeJuliaVariationFn(p: WedgeJuliaParams): VariationFn {
  const { power, count, angle } = p;
  const cf = 1 - angle * count * (1 / Math.PI) * 0.5;
  const rN = Math.abs(power);
  const cn = p.dist / power / 2;
  return (x, y, z, rng) => {
    const u = rng();
    if (power === 0) return [0, 0, z];
    const sumsq = x * x + y * y;
    if (sumsq === 0 && cn < 0) return [0, 0, z];
    const r = Math.pow(sumsq, cn);
    const tRnd = flam3IntCast(rN * u);
    let a = (Math.atan2(y, x) + 2 * Math.PI * tRnd) / power;
    const c = Math.floor((count * a + Math.PI) * (1 / Math.PI) * 0.5);
    a = a * cf + c * angle;
    return [r * Math.cos(a), r * Math.sin(a), z];
  };
}

/** flam3 var96 (`auger`) at resolved `(freq, weight, sym, scale)` (its own
 * `weight` parameter, not the blend's): `s = sin(freq·x)`, `t = sin(freq·
 * y)`, `dy = y + weight·(scale·s/2 + |y|·s)`, `dx = x + weight·(scale·t/2
 * + |x|·t)`, output `(x + sym·(dx − x), dy)`. */
export function augerVariationFn(p: AugerParams): VariationFn {
  const { freq, weight: aw, sym, scale } = p;
  return (x, y, z) => {
    const s = Math.sin(freq * x);
    const t = Math.sin(freq * y);
    const dy = y + aw * ((scale * s) / 2.0 + Math.abs(y) * s);
    const dx = x + aw * ((scale * t) / 2.0 + Math.abs(x) * t);
    return [x + sym * (dx - x), dy, z];
  };
}

/** flam3 var98 (`mobius`) at resolved complex `a, b, c, d`: `(a·z + b)/(c·z
 * + d)`. A zero denominator — everywhere at flam3's all-zero default, so
 * the default is the zero map — is planar zero. */
export function mobiusVariationFn(p: MobiusParams): VariationFn {
  const { reA, imA, reB, imB, reC, imC, reD, imD } = p;
  return (x, y, z) => {
    const reU = reA * x - imA * y + reB;
    const imU = reA * y + imA * x + imB;
    const reV = reC * x - imC * y + reD;
    const imV = reC * y + imC * x + imD;
    const d = reV * reV + imV * imV;
    if (d === 0) return [0, 0, z];
    const radV = 1 / d;
    return [radV * (reU * reV + imU * imV), radV * (imU * reV - reU * imV), z];
  };
}

/**
 * The variation registry: every {@link VariationType} mapped to its warp. Typed
 * as a total `Record`, so adding a name to `VARIATION_TYPES` without an
 * implementation here (or vice versa) fails to compile.
 */
const VARIATIONS: Record<VariationType, VariationFn> = {
  // The affine result, untouched — lets a map blend a linear component in with
  // its nonlinear ones (a pure `[{ linear, 1 }]` is exactly the old behaviour).
  linear: (x, y, z) => [x, y, z],

  // Fold each axis through a sine — space ripples into a tiled, wavy lattice.
  sinusoidal: (x, y, z) => [Math.sin(x), Math.sin(y), Math.sin(z)],

  // Inversion through the unit sphere: `p / |p|²`. Turns the interior inside out
  // and packs the exterior toward the origin — the signature flame "bubble".
  spherical: (x, y, z) => {
    const c = 1 / (x * x + y * y + z * z + EPS);
    return [x * c, y * c, z * c];
  },

  // Rotate about the z-axis by an angle equal to the (3-D) squared radius, so
  // shells at different depths and radii twist by different amounts.
  swirl: (x, y, z) => {
    const r2 = x * x + y * y + z * z;
    const s = Math.sin(r2);
    const c = Math.cos(r2);
    return [x * s - y * c, x * c + y * s, z];
  },

  // Opens the plane out like a horseshoe: angle doubled, radius kept. Applied
  // per z-slice, dividing by the planar radius.
  horseshoe: (x, y, z) => {
    const c = 1 / (Math.hypot(x, y) + EPS);
    return [c * (x - y) * (x + y), c * 2 * x * y, z];
  },

  // Unroll (θ, r) onto a strip: angle → x, radius → y. Straightens rings.
  polar: (x, y, z) => {
    const rp = Math.hypot(x, y);
    return [Math.atan2(y, x) / Math.PI, rp - 1, z];
  },

  // Waves that ripple outward with the radius — a fluttering "handkerchief".
  handkerchief: (x, y, z) => {
    const rp = Math.hypot(x, y);
    const t = Math.atan2(y, x);
    return [rp * Math.sin(t + rp), rp * Math.cos(t - rp), z];
  },

  // Pinches the plane into nested heart shapes.
  heart: (x, y, z) => {
    const rp = Math.hypot(x, y);
    const t = Math.atan2(y, x);
    return [rp * Math.sin(t * rp), -rp * Math.cos(t * rp), z];
  },

  // Wraps the plane onto a rippling disc — concentric arcs sweep by angle.
  disc: (x, y, z) => {
    const rp = Math.hypot(x, y);
    const t = Math.atan2(y, x) / Math.PI;
    const pr = Math.PI * rp;
    return [t * Math.sin(pr), t * Math.cos(pr), z];
  },

  // Sweeps points along spiralling arms (diverges near the origin, where the
  // EPS floor keeps it finite and the chaos game reseeds).
  spiral: (x, y, z) => {
    const rp = Math.hypot(x, y);
    const c = 1 / (rp + EPS);
    const t = Math.atan2(y, x);
    return [
      c * (Math.cos(t) + Math.sin(rp)),
      c * (Math.sin(t) - Math.cos(rp)),
      z,
    ];
  },

  // Maps all of space into a ball of radius 1 (`4/(r²+4)`): nested spheres.
  bubble: (x, y, z) => {
    const c = 4 / (x * x + y * y + z * z + 4);
    return [x * c, y * c, z * c];
  },

  // Half the angle plus a random half-turn and the square-rooted radius — the
  // two-valued map behind flame "julia" flowers. Draws one bit from the RNG.
  julia: (x, y, z, rng) => {
    const rq = Math.sqrt(Math.hypot(x, y));
    const t = Math.atan2(y, x) / 2 + (rng() < 0.5 ? 0 : Math.PI);
    return [rq * Math.cos(t), rq * Math.sin(t), z];
  },

  // The Mandelbox box fold: reflect each axis off the |t| = 1 planes. The
  // interior of the unit box passes through untouched; outside, points mirror
  // inward — the crease that grows box-lattice structure.
  boxfold: (x, y, z) => [foldAxis(x), foldAxis(y), foldAxis(z)],

  // The Mandelbox sphere fold (ball inversion) — see `sphereFoldFactor`.
  spherefold: (x, y, z) => {
    const c = sphereFoldFactor(x * x + y * y + z * z);
    return [x * c, y * c, z * c];
  },

  // The full Mandelbox step, `sphereFold(boxFold(p))`, as ONE variation:
  // blending is a weighted SUM, so no combination of `boxfold` and
  // `spherefold` entries can express the composition — it has to be its own
  // function. The variation weight is the classic scale `s` in
  // `s·sphereFold(boxFold(p))` (weight 2 = the canonical Mandelbox step), and
  // the transform's affine part supplies the rotation/translation.
  mandelbox: (x, y, z) => {
    const bx = foldAxis(x);
    const by = foldAxis(y);
    const bz = foldAxis(z);
    const c = sphereFoldFactor(bx * bx + by * by + bz * bz);
    return [bx * c, by * c, bz * c];
  },

  // The quaternion square with `x` as the REAL part and `(y, z)` as `(i, j)`
  // — the `w = 0` restriction of `variations4.ts`'s full `q²`. The subalgebra
  // `span{1, i, j}` is closed under squaring (`ij + ji = 0` kills the `k`
  // term), so this is not a projection or a truncation: it is the exact 4D
  // map on the slice, which is what keeps the twin files bit-exact at
  // `w = 0`. Total on all finite input — no divisor, hence no EPS.
  //
  // Composed as `V(M v + t)`, a transform carrying this alone iterates
  // `v ← (v + t)²`, which is conjugate by translation to the classic Julia
  // form `q ← q² + c` with `c = t`. That conjugacy is what lets the
  // quaternion Julia set be a render mode over the existing document
  // vocabulary rather than a second document format — see `qjulia-de.ts`.
  qsquare: (x, y, z) => [x * x - y * y - z * z, 2 * x * y, 2 * x * z],

  // The White/Nylander triplex 8th power — see {@link triplexPow8} for the
  // formula, the trig-free rewrite and why the power is fixed. Composed as
  // `V(M v + t)` with the QUERY POINT re-added each iteration, this is the
  // map whose escape-time set is the Mandelbulb (`bulb-de.ts`); iterated
  // inside the chaos game it is simply a very sharp radial warp (`r⁸` sends
  // anything past the unit sphere away fast, which `chaos-game.ts`'s
  // ESCAPE_LIMIT reseed then catches, exactly as it does for `qsquare`).
  bulb: triplexPow8,

  // The three PARAMETRIC warps, at their classic parameters — the values
  // an absent params object resolves to ({@link resolveJuliaParams}/
  // {@link resolveCurlParams}). `julian`/`juliascope` share machinery, so
  // their entries are one shared body's two spellings: the branch sweep
  // `t = trunc(|power|·rand01)` (ONE RNG draw, like `julia`'s bit) over
  // `n = trunc(|power|)` sectors and the radius power `dist/(2·power)`,
  // with juliascope flipping the input angle's sign on odd branches (flam3's
  // var33) where julian keeps it. At the classic power 1 / dist 1 both
  // reduce to the weight-scaled identity in xy (t is always 0 — one draw,
  // one branch), which is why an unparameterized document was never able to
  // carry these types at all before the GPU lane existed. Parameterized
  // documents do NOT run these entries: `juliaVariationFn`/`curlVariationFn`
  // build the parameterized closures, and only the classic parameters
  // resolve back to these shared objects.
  //
  // julian at power 2, dist 1: theta = atan2/2 + π·t over t ∈ {0, 1} — the
  // two-valued julia map behind flame "juliaN" flowers.
  julian: (x, y, z, rng) => {
    const t = Math.trunc(Math.abs(CLASSIC_JULIA_POWER) * rng());
    const theta = (Math.atan2(y, x) + TWO_PI * t) / CLASSIC_JULIA_POWER;
    const r = Math.pow(
      x * x + y * y,
      CLASSIC_JULIA_DIST / (2 * CLASSIC_JULIA_POWER),
    );
    return [r * Math.cos(theta), r * Math.sin(theta), z];
  },

  juliascope: (x, y, z, rng) => {
    const t = Math.trunc(Math.abs(CLASSIC_JULIA_POWER) * rng());
    const a = Math.atan2(y, x);
    const theta = (TWO_PI * t + (t % 2 === 0 ? a : -a)) / CLASSIC_JULIA_POWER;
    const r = Math.pow(
      x * x + y * y,
      CLASSIC_JULIA_DIST / (2 * CLASSIC_JULIA_POWER),
    );
    return [r * Math.cos(theta), r * Math.sin(theta), z];
  },

  // The complex reciprocal `(x+iy) / (1 + c1·z + c2·z²)` (z = x + iy), at
  // flam3's own defaults c1 = 1, c2 = 0 — a gentle conformal swirl that
  // folds the plane toward the point (−1, 0), where the module's EPS floor
  // takes over from flam3's own 1/0 (see {@link curlVariationFn}). No RNG.
  // An xy-plane warp: carries the third coordinate through like the angular
  // warps do, which is what keeps the 4D lift bit-exact at w = 0.
  curl: (x, y, z) => {
    const re = 1 + CLASSIC_CURL_C1 * x + CLASSIC_CURL_C2 * (x * x - y * y);
    const im = CLASSIC_CURL_C1 * y + 2 * CLASSIC_CURL_C2 * x * y;
    const r = 1 / (re * re + im * im + EPS);
    return [(x * re + y * im) * r, (y * re - x * im) * r, z];
  },

  // flam3 var55. The parameterized closure below owns the exact formula;
  // the registry entry is its absent-means-zero instance.
  bipolar: bipolarVariationFn(CLASSIC_BIPOLAR_SHIFT),

  // flam3 var11: sin/cos of planar angle and radius, z carried through.
  diamond: (x, y, z) => {
    const radius = Math.hypot(x, y);
    if (radius === 0) return [0, 0, z];
    return [
      (x / radius) * Math.cos(radius),
      (y / radius) * Math.sin(radius),
      z,
    ];
  },

  // flam3 var12: the cubed sin/cos lobes of angle +/- radius.
  ex: (x, y, z) => {
    const radius = Math.hypot(x, y);
    const angle = Math.atan2(x, y);
    const n0 = Math.sin(angle + radius);
    const n1 = Math.cos(angle - radius);
    const m0 = n0 * n0 * n0 * radius;
    const m1 = n1 * n1 * n1 * radius;
    return [m0 + m1, m0 - m1, z];
  },

  // flam3 var24 at its four absent-means-zero coefficients.
  pdj: pdjVariationFn(CLASSIC_PDJ_PARAMS),

  // flam3 var21 at c[2][0] = 0. A composed blend replaces this shared entry
  // when its transform's live pre-affine x translation is nonzero.
  rings: ringsVariationFn(0),

  // flam3 var16, ported as flam3 has it: radius 2r/(r+1) but the output
  // written (y, x) — swapped relative to its own comment and to eyefish.
  // r + 1 >= 1, so there is no pole.
  fisheye: (x, y, z) => {
    const r = 2 / (Math.hypot(x, y) + 1);
    return [r * y, r * x, z];
  },

  // flam3 var15 at a zero coupling (the xy identity). A composed blend
  // replaces this shared entry with its transform's live coefficients.
  waves: wavesVariationFn(NO_PRE_AFFINE_COUPLING),

  // flam3 var35: a random direction at a radius of (sum of four uniforms
  // - 2) — an approximate gaussian ignoring the input point. FIVE draws, in
  // flam3's order: angle first, then the four radius terms.
  gaussian_blur: (_x, _y, z, rng) => {
    const angle = rng() * TWO_PI;
    const r = rng() + rng() + rng() + rng() - 2;
    return [r * Math.cos(angle), r * Math.sin(angle), z];
  },

  // flam3 var40 at its default unit cells.
  rectangles: rectanglesVariationFn(CLASSIC_RECTANGLES_PARAMS),

  // flam3 var34: a random point of the unit disc's radial-uniform measure,
  // ignoring the input point. TWO draws: angle, then radius.
  blur: (_x, _y, z, rng) => {
    const angle = rng() * TWO_PI;
    const r = rng();
    return [r * Math.cos(angle), r * Math.sin(angle), z];
  },

  // flam3 var29: sin(x), y.
  cylinder: (x, y, z) => [Math.sin(x), y, z],

  // flam3 var10: (sina/(r+EPS), cosa·(r+EPS)) with sina = x/r, cosa = y/r
  // (flam3's precalc names). NaN at the origin in flam3; planar zero here.
  hyperbolic: (x, y, z) => {
    const r = Math.hypot(x, y);
    if (r === 0) return [0, 0, z];
    const d = r + FLAM3_EPS;
    return [x / r / d, (y / r) * d, z];
  },

  // flam3 var26 at its default rings2_val = 0 (int-cast overflow included).
  rings2: rings2VariationFn(CLASSIC_RINGS2_VAL),

  // flam3 var27: radius 2r/(r+1), written (x, y) — fisheye's unswapped
  // sibling. r + 1 >= 1, so there is no pole.
  eyefish: (x, y, z) => {
    const r = 2 / (Math.hypot(x, y) + 1);
    return [r * x, r * y, z];
  },

  // flam3 var36 at angle 0 and unit weight. A composed blend always binds
  // its own weight (radialBlurVariationFn); this entry is the unit instance.
  radial_blur: radialBlurVariationFn({ angle: 0, spin: 0, zoom: 1 }, 1),

  // flam3 var30 at its default (0, 0): the whole plane is the pole.
  perspective: perspectiveVariationFn({
    angle: 0,
    dist: 0,
    vsin: 0,
    vfcos: 0,
  }),

  // flam3 var18: exp(x-1)·(cos πy, sin πy). Overflow escapes and reseeds.
  exponential: (x, y, z) => {
    const dx = Math.exp(x - 1);
    const dy = Math.PI * y;
    return [dx * Math.cos(dy), dx * Math.sin(dy), z];
  },

  // flam3 var31: TWO draws, angle then radius — (x·U₂·cos 2πU₁,
  // y·U₂·sin 2πU₁). The input scales each axis, unlike blur.
  noise: (x, y, z, rng) => {
    const a = rng() * TWO_PI;
    const r = rng();
    return [x * r * Math.cos(a), y * r * Math.sin(a), z];
  },

  // flam3 var50 at its defaults (rnd 0, m 0, n1 = n2 = n3 = 1, holes 0).
  super_shape: superShapeVariationFn(
    resolveSuperShapeParams({ type: "super_shape", weight: 1 }),
  ),

  // flam3 var22 at a zero pre-affine translation. A composed blend binds
  // its own live coupling (fanVariationFn).
  fan: fanVariationFn(0, 0),

  // flam3 var19: r^sina·(cosa, sina) with flam3's sina = x/r, cosa = y/r.
  // NaN at the origin in flam3 (and the limit depends on direction);
  // planar zero here, the diamond/rings rule.
  power: (x, y, z) => {
    const r = Math.hypot(x, y);
    if (r === 0) return [0, 0, z];
    const sina = x / r;
    const rr = Math.pow(r, sina);
    return [rr * (y / r), rr * sina, z];
  },

  // flam3 var14: negative x doubles, negative y halves.
  bent: (x, y, z) => [x < 0 ? x * 2 : x, y < 0 ? y / 2 : y, z],

  // flam3 var48: (x, y)·sqrt(1/((x²-y²)² + EPS)). flam3's EPS keeps the
  // diagonals finite, so there is no pole.
  cross: (x, y, z) => {
    const s = x * x - y * y;
    const r = Math.sqrt(1 / (s * s + FLAM3_EPS));
    return [x * r, y * r, z];
  },

  // flam3 var20: (cos πx·cosh y, -sin πx·sinh y).
  cosine: (x, y, z) => {
    const a = x * Math.PI;
    return [Math.cos(a) * Math.cosh(y), -Math.sin(a) * Math.sinh(y), z];
  },

  // flam3 var17 at a zero pre-affine translation (the identity). A composed
  // blend binds its own live coupling (popcornVariationFn).
  popcorn: popcornVariationFn(0, 0),

  // flam3 var53 at its defaults (0, 0): the zero map, still two draws.
  parabola: parabolaVariationFn(CLASSIC_PARABOLA_PARAMS),

  // flam3 var81 at its defaults (all 0): the identity.
  waves2: waves2VariationFn(CLASSIC_WAVES2_PARAMS),

  // flam3 var49 at its defaults (rot 0, twist 0).
  disc2: disc2VariationFn(resolveDisc2Params({ type: "disc2", weight: 1 })),

  // flam3 var46 and var41 at unit weight. A composed blend always binds
  // its own weight (secant2VariationFn/archVariationFn).
  secant2: secant2VariationFn(1),
  arch: archVariationFn(1),

  // flam3 batch 4 at its defaults.
  flower: flowerVariationFn(CLASSIC_FLOWER_PARAMS),
  blob: blobVariationFn(CLASSIC_BLOB_PARAMS),
  // pre_blur is never summed: the composers lift it out of the list (see
  // composeVariations), so this entry is only the registry's totality.
  pre_blur: (_x, _y, z) => [0, 0, z],
  ngon: ngonVariationFn(CLASSIC_NGON_PARAMS),
  fan2: fan2VariationFn(CLASSIC_FAN2_PARAMS),
  pie: pieVariationFn(CLASSIC_PIE_PARAMS),

  // flam3 batch 6. rays, blade and twintrian at unit weight — a composed
  // blend always binds its own (raysVariationFn and its siblings).
  rays: raysVariationFn(1),
  // flam3 var42: (sin x / cos y, tan y).
  tangent: (x, y, z) => [Math.sin(x) / Math.cos(y), Math.tan(y), z],
  blade: bladeVariationFn(1),
  conic: conicVariationFn(CLASSIC_CONIC_PARAMS),
  split: splitVariationFn(CLASSIC_SPLIT_PARAMS),
  twintrian: twintrianVariationFn(1),
  bent2: bent2VariationFn(CLASSIC_BENT2_PARAMS),
  wedge_sph: wedgeSphVariationFn(CLASSIC_WEDGE_SPH_PARAMS),

  // flam3 batch 7, the complex-function family (var82..var95): z = x + iy
  // through a complex elementary function, spelled exactly as flam3 does
  // (its double-angle denominators included). A quotient whose denominator
  // is exactly 0 — the isolated poles, and log's at the origin — takes the
  // finite extension, planar zero, where flam3 writes Inf/NaN. Overflow of
  // exp/sinh/cosh far from the origin is not a pole: it escapes and
  // reseeds, as exponential's does.
  exp: (x, y, z) => {
    const e = Math.exp(x);
    return [e * Math.cos(y), e * Math.sin(y), z];
  },
  log: (x, y, z) => {
    const r2 = x * x + y * y;
    if (r2 === 0) return [0, 0, z];
    return [0.5 * Math.log(r2), Math.atan2(y, x), z];
  },
  sin: (x, y, z) => [Math.sin(x) * Math.cosh(y), Math.cos(x) * Math.sinh(y), z],
  cos: (x, y, z) => [
    Math.cos(x) * Math.cosh(y),
    -(Math.sin(x) * Math.sinh(y)),
    z,
  ],
  tan: (x, y, z) => {
    const d = Math.cos(2 * x) + Math.cosh(2 * y);
    if (d === 0) return [0, 0, z];
    const t = 1 / d;
    return [t * Math.sin(2 * x), t * Math.sinh(2 * y), z];
  },
  sec: (x, y, z) => {
    const d = Math.cos(2 * x) + Math.cosh(2 * y);
    if (d === 0) return [0, 0, z];
    const t = 2 / d;
    return [t * Math.cos(x) * Math.cosh(y), t * Math.sin(x) * Math.sinh(y), z];
  },
  csc: (x, y, z) => {
    const d = Math.cosh(2 * y) - Math.cos(2 * x);
    if (d === 0) return [0, 0, z];
    const t = 2 / d;
    return [
      t * Math.sin(x) * Math.cosh(y),
      -(t * Math.cos(x) * Math.sinh(y)),
      z,
    ];
  },
  cot: (x, y, z) => {
    const d = Math.cosh(2 * y) - Math.cos(2 * x);
    if (d === 0) return [0, 0, z];
    const t = 1 / d;
    return [t * Math.sin(2 * x), t * -1 * Math.sinh(2 * y), z];
  },
  sinh: (x, y, z) => [
    Math.sinh(x) * Math.cos(y),
    Math.cosh(x) * Math.sin(y),
    z,
  ],
  cosh: (x, y, z) => [
    Math.cosh(x) * Math.cos(y),
    Math.sinh(x) * Math.sin(y),
    z,
  ],
  tanh: (x, y, z) => {
    const d = Math.cos(2 * y) + Math.cosh(2 * x);
    if (d === 0) return [0, 0, z];
    const t = 1 / d;
    return [t * Math.sinh(2 * x), t * Math.sin(2 * y), z];
  },
  sech: (x, y, z) => {
    const d = Math.cos(2 * y) + Math.cosh(2 * x);
    if (d === 0) return [0, 0, z];
    const t = 2 / d;
    return [
      t * Math.cos(y) * Math.cosh(x),
      -(t * Math.sin(y) * Math.sinh(x)),
      z,
    ];
  },
  csch: (x, y, z) => {
    const d = Math.cosh(2 * x) - Math.cos(2 * y);
    if (d === 0) return [0, 0, z];
    const t = 2 / d;
    return [
      t * Math.sinh(x) * Math.cos(y),
      -(t * Math.cosh(x) * Math.sin(y)),
      z,
    ];
  },
  // flam3's quirk, kept: +sin 2y where coth has −sin 2y, so this is
  // coth(x − iy), the conjugate's — the one name of the fourteen that is not
  // its own function.
  coth: (x, y, z) => {
    const d = Math.cosh(2 * x) - Math.cos(2 * y);
    if (d === 0) return [0, 0, z];
    const t = 1 / d;
    return [t * Math.sinh(2 * x), t * Math.sin(2 * y), z];
  },

  // flam3 batch 8, the parameterless geometric warps, in flam3's order.
  // loonie and scry at unit weight — a composed blend always binds its own
  // (loonieVariationFn, scryVariationFn).
  square,
  boarders,
  butterfly,
  edisc,
  elliptic,
  foci,
  loonie: loonieVariationFn(1),
  polar2,
  scry: scryVariationFn(1),

  // flam3 batch 9 at its defaults (whorl and flux at unit weight — a
  // composed blend always binds its own).
  cell: cellVariationFn(CLASSIC_CELL_PARAMS),
  escher: escherVariationFn(CLASSIC_ESCHER_PARAMS),
  modulus: modulusVariationFn(CLASSIC_MODULUS_PARAMS),
  splits: splitsVariationFn(CLASSIC_SPLITS_PARAMS),
  stripes: stripesVariationFn(CLASSIC_STRIPES_PARAMS),
  whorl: whorlVariationFn(CLASSIC_WHORL_PARAMS, 1),
  flux: fluxVariationFn(CLASSIC_FLUX_PARAMS, 1),

  // flam3 batch 10 at its defaults (lazysusan at unit weight).
  cpow: cpowVariationFn(CLASSIC_CPOW_PARAMS),
  curve: curveVariationFn(CLASSIC_CURVE_PARAMS),
  lazysusan: lazysusanVariationFn(CLASSIC_LAZYSUSAN_PARAMS, 1),
  oscilloscope: oscilloscopeVariationFn(CLASSIC_OSCILLOSCOPE_PARAMS),
  popcorn2: popcorn2VariationFn(CLASSIC_POPCORN2_PARAMS),
  separation: separationVariationFn(CLASSIC_SEPARATION_PARAMS),
  wedge: wedgeVariationFn(CLASSIC_WEDGE_PARAMS),
  wedge_julia: wedgeJuliaVariationFn(CLASSIC_WEDGE_JULIA_PARAMS),
  auger: augerVariationFn(CLASSIC_AUGER_PARAMS),
  mobius: mobiusVariationFn(CLASSIC_MOBIUS_PARAMS),
};

/**
 * A transform's blended variation map, ready to apply to its affine output.
 * The returned `Vec3` is OWNED BY THE CLOSURE and overwritten in place on
 * every call — valid only until the next call on this SAME blend; copy
 * the components out before calling again if you need to keep them.
 */
export type VariationBlend = (
  x: number,
  y: number,
  z: number,
  rng: Rng,
) => Vec3;

/**
 * Whether one list entry takes part in a blend: a finite, nonzero weight.
 * The ONE filter {@link composeVariations} and `variations4.ts`'s
 * `composeVariations4` apply. A list with no such entry composes to `null`
 * and its map stays AFFINE, which renders as an implicit `[linear 1]`, not
 * as "no output". `morph.ts`'s variation lerp relies on that reading when it
 * fades a one-sided list in or out.
 */
export function isActiveVariation(v: Variation): boolean {
  return Number.isFinite(v.weight) && v.weight !== 0;
}

/**
 * Compile a transform's {@link Variation} list into a single blend function, or
 * `null` when there is nothing to apply — no list, an empty list, or every
 * weight zero/non-finite ({@link isActiveVariation}). A `null` return is the
 * fast path the chaos game uses to keep purely-affine systems byte-for-byte
 * identical to before.
 *
 * The blend is the weighted sum `Σ weight · V(type)` (flame semantics — weights
 * are free strengths, never normalised), evaluated left to right so a stochastic
 * variation consumes the RNG in list order.
 *
 * Allocation-free per call (measured 1.27-1.55x on 20M blend calls):
 * the fn/weight pairs are split into parallel arrays once here rather than a
 * `[fn, weight]` tuple list, and the returned closure accumulates into ONE
 * result array reused across calls — see {@link VariationBlend}'s reuse
 * contract.
 */
export function composeVariations(
  variations: Variation[] | undefined,
  coupling: PreAffineCoupling = NO_PRE_AFFINE_COUPLING,
): VariationBlend | null {
  if (!variations || variations.length === 0) return null;
  const active = variations.filter(isActiveVariation);
  if (active.length === 0) return null;

  // The fold family reads its three lengths off the entry and the
  // parametric julia/curl family its own parameters; every other type is
  // the shared parameterless warp. Resolved here, ONCE per compose, never
  // per plotted point — and the classic branch returns the SHARED
  // parameterless function object in both families, so an unparameterized
  // document runs the same functions, not merely the same numbers. Parallel
  // arrays rather than a [fn, weight] tuple list, so the hot closure below
  // indexes two flat arrays instead of destructuring a tuple on every call.
  // pre_blur is lifted out of the sum (flam3's has_preblur stage).
  const preBlur = preBlurWeight(active);
  const summed = active.filter((v) => v.type !== "pre_blur");
  const fns: VariationFn[] = summed.map((v) => {
    if (isFoldVariationType(v.type)) {
      return foldVariationFn(v.type, resolveFoldRadii(v));
    }
    if (isParametricVariationType(v.type)) {
      return parametricVariationFn(v.type, v);
    }
    if (v.type === "bipolar") {
      const shift = resolveBipolarShift(v);
      return shift === CLASSIC_BIPOLAR_SHIFT
        ? VARIATIONS.bipolar
        : bipolarVariationFn(shift);
    }
    if (v.type === "pdj") {
      const p = resolvePdjParams(v);
      return p.a === 0 && p.b === 0 && p.c === 0 && p.d === 0
        ? VARIATIONS.pdj
        : pdjVariationFn(p);
    }
    if (v.type === "rings") {
      return coupling.c20 === 0
        ? VARIATIONS.rings
        : ringsVariationFn(coupling.c20);
    }
    if (v.type === "waves") {
      return isZeroPreAffineCoupling(coupling)
        ? VARIATIONS.waves
        : wavesVariationFn(coupling);
    }
    if (v.type === "rectangles") {
      const p = resolveRectanglesParams(v);
      return isClassicRectanglesParams(p)
        ? VARIATIONS.rectangles
        : rectanglesVariationFn(p);
    }
    if (v.type === "rings2") {
      const val = resolveRings2Val(v);
      return val === CLASSIC_RINGS2_VAL
        ? VARIATIONS.rings2
        : rings2VariationFn(val);
    }
    if (v.type === "radial_blur") {
      return radialBlurVariationFn(resolveRadialBlurParams(v), v.weight);
    }
    if (v.type === "perspective") {
      return perspectiveVariationFn(resolvePerspectiveParams(v));
    }
    if (v.type === "super_shape") {
      const p = resolveSuperShapeParams(v);
      return isClassicSuperShapeParams(p)
        ? VARIATIONS.super_shape
        : superShapeVariationFn(p);
    }
    if (v.type === "fan") {
      return coupling.c20 === 0 && coupling.c21 === 0
        ? VARIATIONS.fan
        : fanVariationFn(coupling.c20, coupling.c21);
    }
    if (v.type === "popcorn") {
      return coupling.c20 === 0 && coupling.c21 === 0
        ? VARIATIONS.popcorn
        : popcornVariationFn(coupling.c20, coupling.c21);
    }
    if (v.type === "parabola") {
      return parabolaVariationFn(resolveParabolaParams(v));
    }
    if (v.type === "waves2") {
      return waves2VariationFn(resolveWaves2Params(v));
    }
    if (v.type === "disc2") {
      return disc2VariationFn(resolveDisc2Params(v));
    }
    if (v.type === "secant2") return secant2VariationFn(v.weight);
    if (v.type === "arch") return archVariationFn(v.weight);
    if (v.type === "flower") return flowerVariationFn(resolveFlowerParams(v));
    if (v.type === "blob") return blobVariationFn(resolveBlobParams(v));
    if (v.type === "ngon") return ngonVariationFn(resolveNgonParams(v));
    if (v.type === "fan2") return fan2VariationFn(resolveFan2Params(v));
    if (v.type === "pie") return pieVariationFn(resolvePieParams(v));
    if (v.type === "rays") return raysVariationFn(v.weight);
    if (v.type === "blade") return bladeVariationFn(v.weight);
    if (v.type === "twintrian") return twintrianVariationFn(v.weight);
    if (v.type === "loonie") return loonieVariationFn(v.weight);
    if (v.type === "scry") return scryVariationFn(v.weight);
    if (v.type === "cell") return cellVariationFn(resolveCellParams(v));
    if (v.type === "escher") return escherVariationFn(resolveEscherParams(v));
    if (v.type === "modulus") {
      return modulusVariationFn(resolveModulusParams(v));
    }
    if (v.type === "splits") return splitsVariationFn(resolveSplitsParams(v));
    if (v.type === "stripes") {
      return stripesVariationFn(resolveStripesParams(v));
    }
    if (v.type === "whorl") {
      return whorlVariationFn(resolveWhorlParams(v), v.weight);
    }
    if (v.type === "flux")
      return fluxVariationFn(resolveFluxParams(v), v.weight);
    if (v.type === "cpow") {
      return cpowVariationFn(resolveCpowParams(v));
    }
    if (v.type === "curve") {
      return curveVariationFn(resolveCurveParams(v));
    }
    if (v.type === "lazysusan") {
      return lazysusanVariationFn(resolveLazysusanParams(v), v.weight);
    }
    if (v.type === "oscilloscope") {
      return oscilloscopeVariationFn(resolveOscilloscopeParams(v));
    }
    if (v.type === "popcorn2") {
      return popcorn2VariationFn(resolvePopcorn2Params(v));
    }
    if (v.type === "separation") {
      return separationVariationFn(resolveSeparationParams(v));
    }
    if (v.type === "wedge") {
      return wedgeVariationFn(resolveWedgeParams(v));
    }
    if (v.type === "wedge_julia") {
      return wedgeJuliaVariationFn(resolveWedgeJuliaParams(v));
    }
    if (v.type === "auger") {
      return augerVariationFn(resolveAugerParams(v));
    }
    if (v.type === "mobius") {
      return mobiusVariationFn(resolveMobiusParams(v));
    }
    if (v.type === "conic") return conicVariationFn(resolveConicParams(v));
    if (v.type === "split") return splitVariationFn(resolveSplitParams(v));
    if (v.type === "bent2") return bent2VariationFn(resolveBent2Params(v));
    if (v.type === "wedge_sph") {
      return wedgeSphVariationFn(resolveWedgeSphParams(v));
    }
    return VARIATIONS[v.type];
  });
  const weights: number[] = summed.map((v) => v.weight);
  const n = fns.length;
  const out: Vec3 = [0, 0, 0];

  if (preBlur !== 0) {
    // flam3's pre_blur stage: five draws jitter the affine output before
    // any summed term reads it. With nothing else in the list the sum is
    // empty and the point maps to the origin, exactly as in flam3.
    return (x, y, z, rng) => {
      const g = preBlur * (rng() + rng() + rng() + rng() - 2);
      const a = rng() * TWO_PI;
      const jx = x + g * Math.cos(a);
      const jy = y + g * Math.sin(a);
      let ox = 0;
      let oy = 0;
      let oz = 0;
      for (let i = 0; i < n; i++) {
        const [vx, vy, vz] = fns[i](jx, jy, z, rng);
        const w = weights[i];
        ox += w * vx;
        oy += w * vy;
        oz += w * vz;
      }
      out[0] = ox;
      out[1] = oy;
      out[2] = oz;
      return out;
    };
  }

  return (x, y, z, rng) => {
    let ox = 0;
    let oy = 0;
    let oz = 0;
    for (let i = 0; i < n; i++) {
      const [vx, vy, vz] = fns[i](x, y, z, rng);
      const w = weights[i];
      ox += w * vx;
      oy += w * vy;
      oz += w * vz;
    }
    out[0] = ox;
    out[1] = oy;
    out[2] = oz;
    return out;
  };
}

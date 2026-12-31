import type { Variation } from "./types";
import { FLAM3_EPS, TWO_PI } from "./variation-constants";
import { clamp } from "./vec";

/**
 * What an absent or out-of-domain variation parameter means: one resolver, one
 * classic value and one shape per parametric flam3 warp, plus the two things a
 * blend reads off its transform (the pre-affine coupling and the `pre_blur`
 * weight). Both dimensions, the GPU packers, the editor and `.flame` I/O read
 * from here.
 */

/** Floors shared by the editor and Evolve for these asymmetric flam3 spans.
 * Imported values outside the spans remain valid authored parameters. */
export const FLAM3_VARIATION_FLOORS = {
  superShapeM: 0,
  superShapeN1: -2,
  superShapeN2: -2,
  superShapeN3: -2,
  superShapeHoles: -1,
  flowerPetals: 0,
  flowerHoles: -1,
  blobLow: -1,
  blobHigh: -1,
  blobWaves: 0,
  ngonSides: -4,
  ngonPower: -2,
  ngonCorners: -6,
  ngonCircle: -1,
  pieSlices: -6,
  conicEccentricity: 0,
  conicHoles: -1,
} as const;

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

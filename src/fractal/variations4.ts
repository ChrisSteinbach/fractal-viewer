import type { Rng } from "./rng";
import type { Variation, VariationType, Vec4 } from "./types";
import {
  BIPOLAR_SAFE_TERM,
  CLASSIC_CELL_PARAMS,
  CLASSIC_ESCHER_PARAMS,
  CLASSIC_MODULUS_PARAMS,
  CLASSIC_SPLITS_PARAMS,
  CLASSIC_STRIPES_PARAMS,
  CLASSIC_WHORL_PARAMS,
  CLASSIC_FLUX_PARAMS,
  modulusAxis,
  resolveCellParams,
  resolveEscherParams,
  resolveModulusParams,
  resolveSplitsParams,
  resolveStripesParams,
  resolveWhorlParams,
  resolveFluxParams,
  resolveCpowParams,
  CLASSIC_CPOW_PARAMS,
  resolveCurveParams,
  CLASSIC_CURVE_PARAMS,
  resolveLazysusanParams,
  CLASSIC_LAZYSUSAN_PARAMS,
  resolveOscilloscopeParams,
  CLASSIC_OSCILLOSCOPE_PARAMS,
  resolvePopcorn2Params,
  CLASSIC_POPCORN2_PARAMS,
  resolveSeparationParams,
  CLASSIC_SEPARATION_PARAMS,
  resolveWedgeParams,
  CLASSIC_WEDGE_PARAMS,
  resolveWedgeJuliaParams,
  CLASSIC_WEDGE_JULIA_PARAMS,
  resolveAugerParams,
  CLASSIC_AUGER_PARAMS,
  resolveMobiusParams,
  CLASSIC_MOBIUS_PARAMS,
  BUTTERFLY_SCALE,
  EDISC_DIVISOR,
  rintHalfEven,
  CLASSIC_CURL_C1,
  CLASSIC_CURL_C2,
  CLASSIC_BIPOLAR_SHIFT,
  CLASSIC_JULIA_DIST,
  CLASSIC_JULIA_POWER,
  CLASSIC_PDJ_PARAMS,
  CLASSIC_RECTANGLES_PARAMS,
  CLASSIC_PARABOLA_PARAMS,
  CLASSIC_RINGS2_VAL,
  CLASSIC_WAVES2_PARAMS,
  CLASSIC_BLOB_PARAMS,
  CLASSIC_FAN2_PARAMS,
  CLASSIC_FLOWER_PARAMS,
  CLASSIC_NGON_PARAMS,
  CLASSIC_PIE_PARAMS,
  CLASSIC_BENT2_PARAMS,
  CLASSIC_CONIC_PARAMS,
  CLASSIC_SPLIT_PARAMS,
  CLASSIC_WEDGE_SPH_PARAMS,
  fan2Dx,
  preBlurWeight,
  NO_PRE_AFFINE_COUPLING,
  isClassicSuperShapeParams,
  flam3IntCast,
  rings2Dx,
  isClassicCurlParams,
  isClassicRectanglesParams,
  isZeroPreAffineCoupling,
  isClassicFoldRadii,
  isClassicJuliaParams,
  isFoldVariationType,
  isParametricVariationType,
  resolveCurlParams,
  resolveBipolarShift,
  resolveFoldRadii,
  resolveJuliaParams,
  resolvePdjParams,
  resolvePerspectiveParams,
  resolveRadialBlurParams,
  resolveRectanglesParams,
  resolveRings2Val,
  resolveSuperShapeParams,
  resolveDisc2Params,
  resolveParabolaParams,
  resolveWaves2Params,
  resolveBlobParams,
  resolveFan2Params,
  resolveFlowerParams,
  resolveNgonParams,
  resolvePieParams,
  resolveBent2Params,
  resolveConicParams,
  resolveSplitParams,
  resolveWedgeSphParams,
} from "./variations";
import type {
  CurlParams,
  FoldRadii,
  JuliaParams,
  ParametricVariationType,
  PdjParams,
  PerspectiveParams,
  PreAffineCoupling,
  RadialBlurParams,
  RectanglesParams,
  SuperShapeParams,
  Disc2Params,
  ParabolaParams,
  Waves2Params,
  BlobParams,
  Fan2Params,
  FlowerParams,
  NgonParams,
  PieParams,
  Bent2Params,
  ConicParams,
  SplitParams,
  WedgeSphParams,
  CellParams,
  EscherParams,
  ModulusParams,
  SplitsParams,
  StripesParams,
  WhorlParams,
  FluxParams,
  CpowParams,
  CurveParams,
  LazysusanParams,
  OscilloscopeParams,
  Popcorn2Params,
  SeparationParams,
  WedgeParams,
  WedgeJuliaParams,
  AugerParams,
  MobiusParams,
} from "./variations";
import { clamp } from "./vec";

/**
 * The 4D lift of the one hundred and four nonlinear variation functions, the fourth
 * dimension raised over `variations.ts` by the SAME convention that file already
 * documents for its 2D → 3D lift — read that header first. One dimension up:
 *
 *   - **Angular/planar warps** (`polar`, `handkerchief`, `heart`, `disc`,
 *     `spiral`, `julia`, `bipolar`, `diamond`, `ex`, `pdj`, `rings`, and
 *     batch 1's `fisheye`, `waves`, `gaussian_blur`, `rectangles`, `blur`,
 *     `cylinder`, and batch 2's `hyperbolic`, `rings2`, `eyefish`,
 *     `radial_blur`, `perspective`, `exponential`, and batch 3's `noise`,
 *     `super_shape`, `fan`, `power`, `bent`, `cross`, and batch 5's
 *     `cosine`, `popcorn`, `parabola`, `waves2`, `disc2`, `secant2`,
 *     `arch`, and batch 4's `flower`, `blob`, `pre_blur`, `ngon`, `fan2`,
 *     `pie`, and batch 6's `rays`, `tangent`, `blade`, `conic`, `split`,
 *     `twintrian`, `bent2`, `wedge_sph`, and batch 7's complex-function
 *     family `exp` … `coth`, and batch 8's `square`, `boarders`,
 *     `butterfly`, `edisc`, `elliptic`, `foci`, `loonie`, `polar2`,
 *     `scry`, and batch 9's `cell`, `escher`, `modulus`, `splits`,
 *     `stripes`, `whorl`, `flux`, and batch 10's
 *     `cpow`, `curve`, `lazysusan`, `oscilloscope`, `popcorn2`,
 *     `separation`, `wedge`, `wedge_julia`, `auger`, `mobius`) act in
 *     the xy-plane — retaining each flam3 warp's own angle convention — and
 *     carry `z` AND `w` through unchanged, warping every
 *     (z, w)-slice the same way.
 *   - **Radial warps** (`spherical`, `bubble`) and `swirl` use the full 4-D
 *     radius `x²+y²+z²+w²`, so `w` genuinely participates; where the 3D code
 *     scales `z` by a radial factor, the 4D code scales `w` by that same factor.
 *   - **Fold warps** (`boxfold`, `spherefold`, `mandelbox`) treat `w` exactly
 *     like the spatial axes: the box fold reflects all four axes and the
 *     sphere fold inverts through the full 4-D radius.
 *   - **The parametric julia family and curl** (`julian`, `juliascope`,
 *     `curl`) are xy-plane warps — logarithmic spiral sector sweeps and a
 *     complex reciprocal read nothing but the planar angle and radius — so
 *     they lift like the angular warps: the EXACT 2D form applied to (x, y),
 *     with z AND w carried through. `bulb` already rode that same treatment.
 *   - `sinusoidal` folds each of the four axes through a sine; `linear` is the
 *     identity.
 *   - `qsquare` is the only entry whose 4D form is the DEFINITION and whose
 *     3D form is the restriction — the quaternions are natively 4D. `bulb`
 *     is the opposite extreme: triplex numbers have no 4D structure at all,
 *     so it warps `x, y, z` and carries `w` through, the angular warps'
 *     treatment of an axis their formula never mentions.
 *
 * ## The anchor property (the heart of the embed — see `embedTransform3`)
 *
 * At `w = 0` every lifted function reproduces its 3D counterpart EXACTLY and
 * returns `w' = 0`. Angular warps carry `w` through, so `w = 0 → w' = 0` and
 * their x/y/z outputs never involve `w` at all. Radial warps accumulate the
 * squared radius left-associated ending in `+ w*w` (`x*x + y*y + z*z + w*w`),
 * so at `w = 0` the final `+ 0` leaves the floating-point value BIT-identical to
 * the 3D expression `x*x + y*y + z*z` — hence identical `c`, identical x/y/z, and
 * `w' = w·c = 0`. Fold warps anchor the same way: `foldAxis(0) = 0` exactly, and
 * the sphere-fold radius ends in `+ w*w`. `bulb` carries `w` like an angular
 * warp and duplicates its x/y/z arithmetic term for term, and so do the three
 * parametric warps — all three read (x, y) alone. The equality is
 * exact (not merely close) for all sixty-four; the tests pin `toEqual`. That is what makes an
 * embedded 3D system's `w = 0` slice warp bit-for-bit like the native 3D path.
 */
export type VariationFn4 = (
  x: number,
  y: number,
  z: number,
  w: number,
  rng: Rng,
) => Vec4;

/**
 * Small floor added to divisors that could otherwise be zero at the origin, so
 * every variation is total (never NaN/Inf) on finite input. Identical to
 * `variations.ts`'s `EPS`, and placed at the SAME spot in each radius/hypot
 * expression, so the anchor property stays exact. See `variations.ts` for the
 * why (a point at a warp's singularity is pushed to a large-but-finite spot,
 * which the chaos game's escape check then reseeds — far better than a NaN).
 */
const EPS = 1e-12;

/** flam3's own EPS, used literally by legacy `rings`, `waves`,
 * `hyperbolic`, `rings2`, `fan`, `cross` and `ngon`. */
const FLAM3_EPS = 1e-10;

/** 2π — identical to `variations.ts`'s `TWO_PI` (duplicated under the
 * twin-file convention like `EPS`), so the julia family's branch arithmetic
 * stays term-for-term identical across the embed. */
const TWO_PI = Math.PI * 2;

/**
 * One axis of the Mandelbox box fold — identical arithmetic to
 * `variations.ts`'s `foldAxis` (duplicated under the twin-file convention, like
 * `EPS`), so the anchor property stays exact: `foldAxis(0) = 0` bit-exactly.
 */
const foldAxis = (t: number) => 2 * clamp(t, -1, 1) - t;

/**
 * The Mandelbox sphere-fold scale factor — identical arithmetic to
 * `variations.ts`'s `sphereFoldFactor` (classic `mR² = 0.25`, `fR² = 1`; the
 * clamp floor doubles as the EPS guard). Fed the 4-D squared radius written
 * left-associated ending in `+ w*w`, so at `w = 0` the factor is bit-identical
 * to the 3D one.
 */
const sphereFoldFactor = (r2: number) => 1 / clamp(r2, 0.25, 1);

/**
 * The three fold warps at arbitrary lengths — `variations.ts`'s
 * {@link foldVariationFn} one dimension up, and the twin-file convention's
 * one exception: the ARITHMETIC is duplicated as always, but the domain rule
 * ({@link resolveFoldRadii}) and the classic constants are IMPORTED, because
 * "what does an absent field mean" must have exactly one answer across both
 * dimensions or a 3D system and its 4D lift would render different objects.
 * Returns the shared classic entry at classic lengths, so a document that
 * predates the fields runs the same function it always did.
 */
function foldVariationFn4(
  type: "boxfold" | "spherefold" | "mandelbox",
  r: FoldRadii,
): VariationFn4 {
  if (isClassicFoldRadii(r)) return VARIATIONS4[type];
  const { boxLimit: wall } = r;
  const mR2 = r.minRadius * r.minRadius;
  const fR2 = r.fixedRadius * r.fixedRadius;
  const axis = (t: number) => 2 * clamp(t, -wall, wall) - t;
  const factor = (r2: number) => fR2 / clamp(r2, mR2, fR2);
  if (type === "boxfold") {
    return (x, y, z, w) => [axis(x), axis(y), axis(z), axis(w)];
  }
  if (type === "spherefold") {
    return (x, y, z, w) => {
      const c = factor(x * x + y * y + z * z + w * w);
      return [x * c, y * c, z * c, w * c];
    };
  }
  return (x, y, z, w) => {
    const bx = axis(x);
    const by = axis(y);
    const bz = axis(z);
    const bw = axis(w);
    const c = factor(bx * bx + by * by + bz * bz + bw * bw);
    return [bx * c, by * c, bz * c, bw * c];
  };
}

/**
 * The parametric julia family's two warps at arbitrary parameters —
 * `variations.ts`'s {@link juliaVariationFn} one dimension up, the
 * twin-file convention's second exception: the ARITHMETIC is duplicated as
 * always, but the domain rule ({@link resolveJuliaParams}) and the classic
 * constants are IMPORTED, exactly as the fold family's are — "what does an
 * absent field mean" must have one answer across both dimensions. The three
 * warps are xy-plane sweeps (planar angle and radius only), so the lift is
 * the angular warps': the 2D form on (x, y), z AND w carried through — and
 * the RNG draw count matches the 3D closure's exactly (one), which is what
 * keeps an embedded julia's branch bit identical to the native 3D path's.
 * Returns the shared classic entry at classic parameters.
 */
function juliaVariationFn4(
  type: "julian" | "juliascope",
  p: JuliaParams,
): VariationFn4 {
  if (isClassicJuliaParams(p)) return VARIATIONS4[type];
  const { power, dist } = p;
  return (x, y, z, w, rng) => {
    const t = Math.trunc(Math.abs(power) * rng());
    const a = Math.atan2(y, x);
    const theta =
      type === "julian"
        ? (a + TWO_PI * t) / power
        : (TWO_PI * t + (t % 2 === 0 ? a : -a)) / power;
    const r = Math.pow(x * x + y * y, dist / (2 * power));
    return [r * Math.cos(theta), r * Math.sin(theta), z, w];
  };
}

/**
 * The curl warp at arbitrary coefficients — {@link curlVariationFn} one
 * dimension up: the complex reciprocal over the input's xy-plane, z AND w
 * carried through, the divisor's EPS floor duplicated term for term so the
 * anchor property stays exact. Returns the shared classic entry at classic
 * coefficients.
 */
function curlVariationFn4(p: CurlParams): VariationFn4 {
  if (isClassicCurlParams(p)) return VARIATIONS4.curl;
  const { c1, c2 } = p;
  return (x, y, z, w) => {
    const re = 1 + c1 * x + c2 * (x * x - y * y);
    const im = c1 * y + 2 * c2 * x * y;
    const r = 1 / (re * re + im * im + EPS);
    return [(x * re + y * im) * r, (y * re - x * im) * r, z, w];
  };
}

/** The parametric family's blend dispatch one dimension up — the fold
 * family's own dispatcher shape beside {@link foldVariationFn4}: resolves
 * once per compose, never per plotted point. */
function parametricVariationFn4(
  type: ParametricVariationType,
  v: Variation,
): VariationFn4 {
  if (type === "curl") return curlVariationFn4(resolveCurlParams(v));
  return juliaVariationFn4(type, resolveJuliaParams(type, v));
}

/** flam3 var55 one dimension up: exact xy arithmetic, z/w carried. */
function bipolarVariationFn4(shift: number): VariationFn4 {
  return (x, y, z, w) => {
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
    const logRatio = Math.log(
      (numerator > 0 ? numerator : BIPOLAR_SAFE_TERM) /
        (denominator > 0 ? denominator : BIPOLAR_SAFE_TERM),
    );
    return [0.25 * (2 / Math.PI) * logRatio, (2 / Math.PI) * a, z, w];
  };
}

/** flam3 var24 one dimension up: exact xy arithmetic, z/w carried. */
function pdjVariationFn4(p: PdjParams): VariationFn4 {
  const { a, b, c, d } = p;
  return (x, y, z, w) => [
    Math.sin(a * y) - Math.cos(b * x),
    Math.sin(c * x) - Math.cos(d * y),
    z,
    w,
  ];
}

/** flam3 var21 one dimension up, bound to the transform's live composed
 * pre-affine x translation. */
function ringsVariationFn4(preTranslateX: number): VariationFn4 {
  const tx = Number.isFinite(preTranslateX) ? preTranslateX : 0;
  const dx = tx * tx + FLAM3_EPS;
  return (x, y, z, w) => {
    const radius = Math.hypot(x, y);
    if (radius === 0) return [0, 0, z, w];
    const warpedRadius = ((radius + dx) % (2 * dx)) - dx + radius * (1 - dx);
    return [(y / radius) * warpedRadius, (x / radius) * warpedRadius, z, w];
  };
}

/** `variations.ts`'s {@link PreAffineCoupling} read off a composed 4D affine
 * (row-major 4x4 `m`, translation `t`): the same xy-plane coefficients, at
 * the 4x4's own row stride. `chaos-game-4d.ts`'s one call shape. */
export function preAffineCoupling4(a: {
  m: readonly number[];
  t: readonly number[];
}): PreAffineCoupling {
  return { c10: a.m[1], c11: a.m[5], c20: a.t[0], c21: a.t[1] };
}

/** flam3 var15 one dimension up: exact xy arithmetic, z/w carried. */
function wavesVariationFn4(c: PreAffineCoupling): VariationFn4 {
  const fin = (n: number) => (Number.isFinite(n) ? n : 0);
  const c10 = fin(c.c10);
  const c11 = fin(c.c11);
  const c20 = fin(c.c20);
  const c21 = fin(c.c21);
  const dx2 = 1 / (c20 * c20 + FLAM3_EPS);
  const dy2 = 1 / (c21 * c21 + FLAM3_EPS);
  return (x, y, z, w) => [
    x + c10 * Math.sin(y * dx2),
    y + c11 * Math.sin(x * dy2),
    z,
    w,
  ];
}

/** flam3 var40 one dimension up: exact xy arithmetic, z/w carried. */
function rectanglesVariationFn4(p: RectanglesParams): VariationFn4 {
  const { x: rx, y: ry } = p;
  return (x, y, z, w) => [
    rx === 0 ? x : (2 * Math.floor(x / rx) + 1) * rx - x,
    ry === 0 ? y : (2 * Math.floor(y / ry) + 1) * ry - y,
    z,
    w,
  ];
}

/** flam3 var26 one dimension up: exact xy arithmetic (the shared
 * {@link rings2Dx} and {@link flam3IntCast}), z/w carried. */
function rings2VariationFn4(val: number): VariationFn4 {
  const dx = rings2Dx(val);
  return (x, y, z, w) => {
    const r = Math.hypot(x, y);
    if (r === 0) return [0, 0, z, w];
    const R = r - 2 * dx * flam3IntCast((r + dx) / (2 * dx)) + r * (1 - dx);
    return [(x / r) * R, (y / r) * R, z, w];
  };
}

/** flam3 var36 one dimension up, bound to its own blend weight exactly as
 * the 3D closure is; four draws; z/w carried. */
function radialBlurVariationFn4(
  p: RadialBlurParams,
  weight: number,
): VariationFn4 {
  const { spin, zoom } = p;
  const inv = 1 / weight;
  return (x, y, z, w, rng) => {
    const rndG = weight * (rng() + rng() + rng() + rng() - 2);
    const ra = Math.hypot(x, y);
    const a = Math.atan2(y, x) + spin * rndG;
    const rz = zoom * rndG - 1;
    return [
      (ra * Math.cos(a) + rz * x) * inv,
      (ra * Math.sin(a) + rz * y) * inv,
      z,
      w,
    ];
  };
}

/** flam3 var30 one dimension up: exact xy arithmetic, z/w carried. */
function perspectiveVariationFn4(p: PerspectiveParams): VariationFn4 {
  const { dist, vsin, vfcos } = p;
  return (x, y, z, w) => {
    const d = dist - y * vsin;
    if (d === 0) return [0, 0, z, w];
    const t = 1 / d;
    return [dist * x * t, vfcos * y * t, z, w];
  };
}

/** flam3 var50 one dimension up: exact xy arithmetic off the shared
 * resolver's precalc, one draw (taken at the pole too), z/w carried. */
function superShapeVariationFn4(p: SuperShapeParams): VariationFn4 {
  const { rnd, n2, n3, holes, pm4, pneg1N1 } = p;
  return (x, y, z, w, rng) => {
    const u = rng();
    const r = Math.hypot(x, y);
    if (r === 0) return [0, 0, z, w];
    const theta = pm4 * Math.atan2(y, x) + Math.PI / 4;
    const t1 = Math.pow(Math.abs(Math.cos(theta)), n2);
    const t2 = Math.pow(Math.abs(Math.sin(theta)), n3);
    const k =
      ((rnd * u + (1 - rnd) * r - holes) * Math.pow(t1 + t2, pneg1N1)) / r;
    return [k * x, k * y, z, w];
  };
}

/** flam3 var22 one dimension up on the live 4D pre-affine translation
 * (`preAffineCoupling4`'s c20/c21): exact xy arithmetic, z/w carried. */
function fanVariationFn4(c20: number, c21: number): VariationFn4 {
  const tx = Number.isFinite(c20) ? c20 : 0;
  const dy = Number.isFinite(c21) ? c21 : 0;
  const dx = Math.PI * (tx * tx + FLAM3_EPS);
  const dx2 = 0.5 * dx;
  return (x, y, z, w) => {
    const r = Math.hypot(x, y);
    let a = Math.atan2(x, y);
    a += (a + dy) % dx > dx2 ? -dx2 : dx2;
    return [r * Math.cos(a), r * Math.sin(a), z, w];
  };
}

/** flam3 var17 one dimension up on the live 4D pre-affine translation:
 * exact xy arithmetic, z/w carried. */
function popcornVariationFn4(c20: number, c21: number): VariationFn4 {
  const cx = Number.isFinite(c20) ? c20 : 0;
  const cy = Number.isFinite(c21) ? c21 : 0;
  return (x, y, z, w) => [
    x + cx * Math.sin(Math.tan(3 * y)),
    y + cy * Math.sin(Math.tan(3 * x)),
    z,
    w,
  ];
}

/** flam3 var53 one dimension up: two draws, height's first; z/w carried. */
function parabolaVariationFn4(p: ParabolaParams): VariationFn4 {
  const { height, width } = p;
  return (x, y, z, w, rng) => {
    const r = Math.hypot(x, y);
    const sr = Math.sin(r);
    const ox = height * sr * sr * rng();
    const oy = width * Math.cos(r) * rng();
    return [ox, oy, z, w];
  };
}

/** flam3 var81 one dimension up: exact xy arithmetic, z/w carried. */
function waves2VariationFn4(p: Waves2Params): VariationFn4 {
  const { scaleX, scaleY, freqX, freqY } = p;
  return (x, y, z, w) => [
    x + scaleX * Math.sin(y * freqX),
    y + scaleY * Math.sin(x * freqY),
    z,
    w,
  ];
}

/** flam3 var49 one dimension up off the shared resolver's precalc. */
function disc2VariationFn4(p: Disc2Params): VariationFn4 {
  const { timespi, sinadd, cosadd } = p;
  return (x, y, z, w) => {
    const t = timespi * (x + y);
    const r = Math.atan2(x, y) / Math.PI;
    return [(Math.sin(t) + cosadd) * r, (Math.cos(t) + sinadd) * r, z, w];
  };
}

/** flam3 var46 one dimension up, bound to its own weight as in 3D. */
function secant2VariationFn4(weight: number): VariationFn4 {
  return (x, y, z, w) => {
    const cr = Math.cos(weight * Math.hypot(x, y));
    const icr = 1 / cr;
    return [x, cr < 0 ? icr + 1 : icr - 1, z, w];
  };
}

/** flam3 var41 one dimension up, bound to its own weight; one draw. */
function archVariationFn4(weight: number): VariationFn4 {
  return (_x, _y, z, w, rng) => {
    const a = rng() * weight * Math.PI;
    const s = Math.sin(a);
    return [s, (s * s) / Math.cos(a), z, w];
  };
}

/** flam3 var51 one dimension up: one draw, planar zero at the pole. */
function flowerVariationFn4(p: FlowerParams): VariationFn4 {
  const { petals, holes } = p;
  return (x, y, z, w, rng) => {
    const u = rng();
    const r = Math.hypot(x, y);
    if (r === 0) return [0, 0, z, w];
    const k = ((u - holes) * Math.cos(petals * Math.atan2(y, x))) / r;
    return [k * x, k * y, z, w];
  };
}

/** flam3 var23 one dimension up: planar zero at the origin. */
function blobVariationFn4(p: BlobParams): VariationFn4 {
  const { low, high, waves } = p;
  const diff = high - low;
  return (x, y, z, w) => {
    const r = Math.hypot(x, y);
    if (r === 0) return [0, 0, z, w];
    const R =
      r * (low + diff * (0.5 + 0.5 * Math.sin(waves * Math.atan2(x, y))));
    return [(x / r) * R, (y / r) * R, z, w];
  };
}

/** flam3 var38 one dimension up: exact xy arithmetic, z/w carried. */
function ngonVariationFn4(p: NgonParams): VariationFn4 {
  const { sides, power, corners, circle } = p;
  const b = (2 * Math.PI) / sides;
  const halfPower = power / 2;
  return (x, y, z, w) => {
    const rf = Math.pow(x * x + y * y, halfPower);
    const theta = Math.atan2(y, x);
    let phi = theta - b * Math.floor(theta / b);
    if (phi > b / 2) phi -= b;
    const amp =
      (corners * (1 / (Math.cos(phi) + FLAM3_EPS) - 1) + circle) /
      (rf + FLAM3_EPS);
    return [x * amp, y * amp, z, w];
  };
}

/** flam3 var25 one dimension up (shared {@link fan2Dx} and flam3IntCast). */
function fan2VariationFn4(p: Fan2Params): VariationFn4 {
  const dx = fan2Dx(p.x);
  const dy = p.y;
  const dx2 = 0.5 * dx;
  return (x, y, z, w) => {
    const r = Math.hypot(x, y);
    let a = Math.atan2(x, y);
    const t = a + dy - dx * flam3IntCast((a + dy) / dx);
    a = t > dx2 ? a - dx2 : a + dx2;
    return [r * Math.sin(a), r * Math.cos(a), z, w];
  };
}

/** flam3 var37 one dimension up: three draws, input point unread. */
function pieVariationFn4(p: PieParams): VariationFn4 {
  const { slices, rotation, thickness } = p;
  return (_x, _y, z, w, rng) => {
    const sl = flam3IntCast(rng() * slices + 0.5);
    const a = rotation + (2 * Math.PI * (sl + rng() * thickness)) / slices;
    const r = rng();
    return [r * Math.cos(a), r * Math.sin(a), z, w];
  };
}

/** flam3 var44 one dimension up, bound to its own weight; one draw. */
function raysVariationFn4(weight: number): VariationFn4 {
  return (x, y, z, w, rng) => {
    const ang = weight * rng() * Math.PI;
    const r = weight / (x * x + y * y + FLAM3_EPS);
    const tanr = Math.tan(ang) * r;
    return [tanr * Math.cos(x), tanr * Math.sin(y), z, w];
  };
}

/** flam3 var45 one dimension up, bound to its own weight; one draw. */
function bladeVariationFn4(weight: number): VariationFn4 {
  return (x, y, z, w, rng) => {
    const r = rng() * weight * Math.hypot(x, y);
    const s = Math.sin(r);
    const c = Math.cos(r);
    return [x * (c + s), x * (c - s), z, w];
  };
}

/** flam3 var47 one dimension up, bound to its own weight; one draw,
 * flam3's badvalue → -30 kept. */
function twintrianVariationFn4(weight: number): VariationFn4 {
  return (x, y, z, w, rng) => {
    const r = rng() * weight * Math.hypot(x, y);
    const s = Math.sin(r);
    let diff = Math.log10(s * s) + Math.cos(r);
    if (!(diff >= -1e10 && diff <= 1e10)) diff = -30;
    return [x * diff, x * (diff - s * Math.PI), z, w];
  };
}

/** flam3 var52 one dimension up through the planar radius: one draw taken
 * even at the pole, planar zero at r = 0; z/w carried. */
function conicVariationFn4(p: ConicParams): VariationFn4 {
  const { eccentricity: e, holes } = p;
  return (x, y, z, w, rng) => {
    const u = rng();
    const r = Math.hypot(x, y);
    if (r === 0) return [0, 0, z, w];
    const k = ((u - holes) * e) / (1 + (e * x) / r) / r;
    return [k * x, k * y, z, w];
  };
}

/** flam3 var74 one dimension up: exact xy arithmetic, z/w carried. */
function splitVariationFn4(p: SplitParams): VariationFn4 {
  const { xSize, ySize } = p;
  return (x, y, z, w) => [
    Math.cos(y * ySize * Math.PI) >= 0 ? x : -x,
    Math.cos(x * xSize * Math.PI) >= 0 ? y : -y,
    z,
    w,
  ];
}

/** flam3 var54 one dimension up: exact xy arithmetic, z/w carried. */
function bent2VariationFn4(p: Bent2Params): VariationFn4 {
  const { x: bx, y: by } = p;
  return (x, y, z, w) => [x < 0 ? x * bx : x, y < 0 ? y * by : y, z, w];
}

/** flam3 var79 one dimension up through the planar radius; z/w carried. */
function wedgeSphVariationFn4(p: WedgeSphParams): VariationFn4 {
  const { angle, hole, count, swirl } = p;
  const compFac = 1 - angle * count * (1 / Math.PI) * 0.5;
  return (x, y, z, w) => {
    const r = 1 / (Math.hypot(x, y) + FLAM3_EPS);
    let a = Math.atan2(y, x) + swirl * r;
    const c = Math.floor((count * a + Math.PI) * (1 / Math.PI) * 0.5);
    a = a * compFac + c * angle;
    const rr = r + hole;
    return [rr * Math.cos(a), rr * Math.sin(a), z, w];
  };
}

/* ---- flam3 batch 8 one dimension up: the 3D twin's arithmetic in the
 * xy-plane (its rintHalfEven and constants imported), z/w carried, the
 * same planar zero at every pole. ---------------------------------------- */

/** flam3 var43: two draws, a unit square of noise. */
const square4: VariationFn4 = (_x, _y, z, w, rng) => {
  const u = rng() - 0.5;
  return [u, rng() - 0.5, z, w];
};

/** flam3 var56: one draw taken first; a lattice point on the shear branch
 * (flam3's 0/0) is planar zero. */
const boarders4: VariationFn4 = (x, y, z, w, rng) => {
  const roundX = rintHalfEven(x);
  const roundY = rintHalfEven(y);
  const offsetX = x - roundX;
  const offsetY = y - roundY;
  if (rng() >= 0.75) {
    return [offsetX * 0.5 + roundX, offsetY * 0.5 + roundY, z, w];
  }
  if (Math.abs(offsetX) >= Math.abs(offsetY)) {
    if (offsetX === 0) return [0, 0, z, w];
    if (offsetX >= 0) {
      return [
        offsetX * 0.5 + roundX + 0.25,
        offsetY * 0.5 + roundY + (0.25 * offsetY) / offsetX,
        z,
        w,
      ];
    }
    return [
      offsetX * 0.5 + roundX - 0.25,
      offsetY * 0.5 + roundY - (0.25 * offsetY) / offsetX,
      z,
      w,
    ];
  }
  if (offsetY >= 0) {
    return [
      offsetX * 0.5 + roundX + (offsetX / offsetY) * 0.25,
      offsetY * 0.5 + roundY + 0.25,
      z,
      w,
    ];
  }
  return [
    offsetX * 0.5 + roundX - (offsetX / offsetY) * 0.25,
    offsetY * 0.5 + roundY - 0.25,
    z,
    w,
  ];
};

/** flam3 var57: flam3's EPS keeps the origin finite. */
const butterfly4: VariationFn4 = (x, y, z, w) => {
  const y2 = y * 2;
  const r =
    BUTTERFLY_SCALE *
    Math.sqrt(Math.abs(x * y) / (FLAM3_EPS + x * x + y2 * y2));
  return [r * x, r * y2, z, w];
};

/** flam3 var61, with the 3D twin's rounding clamps. */
const edisc4: VariationFn4 = (x, y, z, w) => {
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
    w,
  ];
};

/** flam3 var62, with the 3D twin's rounding clamps. */
const elliptic4: VariationFn4 = (x, y, z, w) => {
  const tmp = x * x + y * y + 1;
  const x2 = 2 * x;
  const xmax =
    0.5 * (Math.sqrt(Math.max(0, tmp + x2)) + Math.sqrt(Math.max(0, tmp - x2)));
  const a = x / xmax;
  const b = 1 - a * a;
  const ssx = xmax - 1;
  const sb = b < 0 ? 0 : Math.sqrt(b);
  const sx = ssx < 0 ? 0 : Math.sqrt(ssx);
  const k = 1 / (Math.PI / 2);
  const l = k * Math.log(xmax + sx);
  return [k * Math.atan2(a, sb), y > 0 ? l : -l, z, w];
};

/** flam3 var64: poles at (0, 2kπ) are planar zero. */
const foci4: VariationFn4 = (x, y, z, w) => {
  const expx = Math.exp(x) * 0.5;
  const expnx = 0.25 / expx;
  const d = expx + expnx - Math.cos(y);
  if (d === 0) return [0, 0, z, w];
  const t = 1 / d;
  return [t * (expx - expnx), t * Math.sin(y), z, w];
};

/** flam3 var70: the origin is planar zero. */
const polar24: VariationFn4 = (x, y, z, w) => {
  const r2 = x * x + y * y;
  if (r2 === 0) return [0, 0, z, w];
  return [Math.atan2(x, y) / Math.PI, Math.log(r2) / (2 * Math.PI), z, w];
};

/** flam3 var66 one dimension up through the planar radius, bound to its own
 * weight; returned without it. */
function loonieVariationFn4(weight: number): VariationFn4 {
  const w2 = weight * weight;
  return (x, y, z, w) => {
    const r2 = x * x + y * y;
    if (r2 >= w2) return [x, y, z, w];
    if (r2 === 0) return [0, 0, z, w];
    const r = Math.sqrt(w2 / r2 - 1);
    return [r * x, r * y, z, w];
  };
}

/** flam3 var72 one dimension up through the planar radius, bound to its own
 * weight; flam3 never multiplies it by the weight, so it is returned over
 * it. */
function scryVariationFn4(weight: number): VariationFn4 {
  const inv = 1 / (weight + FLAM3_EPS);
  return (x, y, z, w) => {
    const t = x * x + y * y;
    const d = Math.sqrt(t) * (t + inv);
    if (d === 0) return [0, 0, z, w];
    const r = 1 / d / weight;
    return [x * r, y * r, z, w];
  };
}

/* ---- flam3 batch 9 one dimension up: the 3D twin's arithmetic in the
 * xy-plane (its resolvers and modulusAxis imported), z/w carried, the
 * same planar zero at every pole. ---------------------------------------- */

/** flam3 var58: interleaved cells, flam3's y negation kept; size 0 is
 * planar zero. */
function cellVariationFn4(p: CellParams): VariationFn4 {
  const size = p.size;
  const inv = 1 / size;
  return (x, y, z, w) => {
    if (size === 0) return [0, 0, z, w];
    let cx = flam3IntCast(Math.floor(x * inv));
    let cy = flam3IntCast(Math.floor(y * inv));
    const dx = x - cx * size;
    const dy = y - cy * size;
    cy = cy >= 0 ? cy * 2 : -(2 * cy + 1);
    cx = cx >= 0 ? cx * 2 : -(2 * cx + 1);
    return [dx + cx * size, -(dy + cy * size), z, w];
  };
}

/** flam3 var63: the complex power z^(vc + i·vd); the origin is planar
 * zero. */
function escherVariationFn4(p: EscherParams): VariationFn4 {
  const vc = 0.5 * (1 + Math.cos(p.beta));
  const vd = 0.5 * Math.sin(p.beta);
  return (x, y, z, w) => {
    const r2 = x * x + y * y;
    if (r2 === 0) return [0, 0, z, w];
    const a = Math.atan2(y, x);
    const lnr = 0.5 * Math.log(r2);
    const m = Math.exp(vc * lnr - vd * a);
    const n = vc * a + vd * lnr;
    return [m * Math.cos(n), m * Math.sin(n), z, w];
  };
}

/** flam3 var68 through the shared {@link modulusAxis}. */
function modulusVariationFn4(p: ModulusParams): VariationFn4 {
  const { x: mx, y: my } = p;
  return (x, y, z, w) => [modulusAxis(x, mx), modulusAxis(y, my), z, w];
}

/** flam3 var75: each coordinate pushed off its axis by its offset. */
function splitsVariationFn4(p: SplitsParams): VariationFn4 {
  const { x: sx, y: sy } = p;
  return (x, y, z, w) => [
    x >= 0 ? x + sx : x - sx,
    y >= 0 ? y + sy : y - sy,
    z,
    w,
  ];
}

/** flam3 var76: stripes narrowed by space and bent by warp. */
function stripesVariationFn4(p: StripesParams): VariationFn4 {
  const { space, warp } = p;
  return (x, y, z, w) => {
    const roundx = Math.floor(x + 0.5);
    const offsetx = x - roundx;
    return [offsetx * (1 - space) + roundx, y + offsetx * offsetx * warp, z, w];
  };
}

/** flam3 var80 through the planar radius, bound to its own weight and
 * returned without it; the circle r = weight is planar zero. */
function whorlVariationFn4(p: WhorlParams, weight: number): VariationFn4 {
  const { inside, outside } = p;
  return (x, y, z, w) => {
    const r = Math.sqrt(x * x + y * y);
    const d = weight - r;
    if (d === 0) return [0, 0, z, w];
    const a = Math.atan2(y, x) + (r < weight ? inside : outside) / d;
    return [r * Math.cos(a), r * Math.sin(a), z, w];
  };
}

/** flam3 var97, bound to its own weight and returned without it; the pole
 * (weight, 0) is planar zero. */
function fluxVariationFn4(p: FluxParams, weight: number): VariationFn4 {
  const k = 2 + p.spread;
  return (x, y, z, w) => {
    const xpw = x + weight;
    const xmw = x - weight;
    const den = Math.sqrt(y * y + xmw * xmw);
    if (den === 0) return [0, 0, z, w];
    const avgr = k * Math.sqrt(Math.sqrt(y * y + xpw * xpw) / den);
    const avga = (Math.atan2(y, xmw) - Math.atan2(y, xpw)) * 0.5;
    return [avgr * Math.cos(avga), avgr * Math.sin(avga), z, w];
  };
}

/* ---- flam3 batch 10, the heavy-parameter warps: xy-plane, z and w
 * carried; cpow and wedge_julia draw once, before any pole. ---------- */

/** flam3 var59 (cpow); see `cpowVariationFn`. */
function cpowVariationFn4(p: CpowParams): VariationFn4 {
  const { r: cr, i: ci, power } = p;
  const va = (2 * Math.PI) / power;
  const vc = cr / power;
  const vd = ci / power;
  return (x, y, z, w, rng) => {
    const u = rng();
    const sumsq = x * x + y * y;
    if (power === 0 || sumsq === 0) return [0, 0, z, w];
    const a = Math.atan2(y, x);
    const lnr = 0.5 * Math.log(sumsq);
    const ang = vc * a + vd * lnr + va * Math.floor(power * u);
    const m = Math.exp(vc * lnr - vd * a);
    return [m * Math.cos(ang), m * Math.sin(ang), z, w];
  };
}

/** flam3 var60 (curve); see `curveVariationFn`. */
function curveVariationFn4(p: CurveParams): VariationFn4 {
  const { xAmp, yAmp } = p;
  let xl = p.xLength * p.xLength;
  let yl = p.yLength * p.yLength;
  if (xl < 1e-20) xl = 1e-20;
  if (yl < 1e-20) yl = 1e-20;
  return (x, y, z, w) => [
    x + xAmp * Math.exp((-y * y) / xl),
    y + yAmp * Math.exp((-x * x) / yl),
    z,
    w,
  ];
}

/** flam3 var65 (lazysusan); see `lazysusanVariationFn`. */
function lazysusanVariationFn4(
  p: LazysusanParams,
  weight: number,
): VariationFn4 {
  const { space, twist, spin, x: lx, y: ly } = p;
  if (weight === 0) return (_x, _y, z, w) => [0, 0, z, w];
  const ox = lx / weight;
  const oy = ly / weight;
  return (x, y, z, w) => {
    const px = x - lx;
    const py = y + ly;
    const r = Math.sqrt(px * px + py * py);
    if (r < weight) {
      const a = Math.atan2(py, px) + spin + twist * (weight - r);
      return [r * Math.cos(a) + ox, r * Math.sin(a) - oy, z, w];
    }
    if (r === 0) return [0, 0, z, w];
    const k = 1 + space / r;
    return [k * px + ox, k * py - oy, z, w];
  };
}

/** flam3 var69 (oscilloscope); see `oscilloscopeVariationFn`. */
function oscilloscopeVariationFn4(p: OscilloscopeParams): VariationFn4 {
  const { separation, amplitude, damping } = p;
  const tpf = 2 * Math.PI * p.frequency;
  return (x, y, z, w) => {
    const t =
      damping === 0
        ? amplitude * Math.cos(tpf * x) + separation
        : amplitude * Math.exp(-Math.abs(x) * damping) * Math.cos(tpf * x) +
          separation;
    return Math.abs(y) <= t ? [x, -y, z, w] : [x, y, z, w];
  };
}

/** flam3 var71 (popcorn2); see `popcorn2VariationFn`. */
function popcorn2VariationFn4(p: Popcorn2Params): VariationFn4 {
  const { x: px, y: py, c } = p;
  return (x, y, z, w) => [
    x + px * Math.sin(Math.tan(y * c)),
    y + py * Math.sin(Math.tan(x * c)),
    z,
    w,
  ];
}

/** flam3 var73 (separation); see `separationVariationFn`. */
function separationVariationFn4(p: SeparationParams): VariationFn4 {
  const sx2 = p.x * p.x;
  const sy2 = p.y * p.y;
  const { xInside, yInside } = p;
  return (x, y, z, w) => [
    x > 0
      ? Math.sqrt(x * x + sx2) - x * xInside
      : -(Math.sqrt(x * x + sx2) + x * xInside),
    y > 0
      ? Math.sqrt(y * y + sy2) - y * yInside
      : -(Math.sqrt(y * y + sy2) + y * yInside),
    z,
    w,
  ];
}

/** flam3 var77 (wedge); see `wedgeVariationFn`. */
function wedgeVariationFn4(p: WedgeParams): VariationFn4 {
  const { angle, hole, count, swirl } = p;
  const compFac = 1 - angle * count * (1 / Math.PI) * 0.5;
  return (x, y, z, w) => {
    const r = Math.sqrt(x * x + y * y);
    let a = Math.atan2(y, x) + swirl * r;
    const c = Math.floor((count * a + Math.PI) * (1 / Math.PI) * 0.5);
    a = a * compFac + c * angle;
    const rr = r + hole;
    return [rr * Math.cos(a), rr * Math.sin(a), z, w];
  };
}

/** flam3 var78 (wedge_julia); see `wedgeJuliaVariationFn`. */
function wedgeJuliaVariationFn4(p: WedgeJuliaParams): VariationFn4 {
  const { power, count, angle } = p;
  const cf = 1 - angle * count * (1 / Math.PI) * 0.5;
  const rN = Math.abs(power);
  const cn = p.dist / power / 2;
  return (x, y, z, w, rng) => {
    const u = rng();
    if (power === 0) return [0, 0, z, w];
    const sumsq = x * x + y * y;
    if (sumsq === 0 && cn < 0) return [0, 0, z, w];
    const r = Math.pow(sumsq, cn);
    const tRnd = flam3IntCast(rN * u);
    let a = (Math.atan2(y, x) + 2 * Math.PI * tRnd) / power;
    const c = Math.floor((count * a + Math.PI) * (1 / Math.PI) * 0.5);
    a = a * cf + c * angle;
    return [r * Math.cos(a), r * Math.sin(a), z, w];
  };
}

/** flam3 var96 (auger); see `augerVariationFn`. */
function augerVariationFn4(p: AugerParams): VariationFn4 {
  const { freq, weight: aw, sym, scale } = p;
  return (x, y, z, w) => {
    const s = Math.sin(freq * x);
    const t = Math.sin(freq * y);
    const dy = y + aw * ((scale * s) / 2.0 + Math.abs(y) * s);
    const dx = x + aw * ((scale * t) / 2.0 + Math.abs(x) * t);
    return [x + sym * (dx - x), dy, z, w];
  };
}

/** flam3 var98 (mobius); see `mobiusVariationFn`. */
function mobiusVariationFn4(p: MobiusParams): VariationFn4 {
  const { reA, imA, reB, imB, reC, imC, reD, imD } = p;
  return (x, y, z, w) => {
    const reU = reA * x - imA * y + reB;
    const imU = reA * y + imA * x + imB;
    const reV = reC * x - imC * y + reD;
    const imV = reC * y + imC * x + imD;
    const d = reV * reV + imV * imV;
    if (d === 0) return [0, 0, z, w];
    const radV = 1 / d;
    return [
      radV * (reU * reV + imU * imV),
      radV * (imU * reV - reU * imV),
      z,
      w,
    ];
  };
}

/**
 * The 4D variation registry: every {@link VariationType} mapped to its lifted
 * warp. Typed as a total `Record`, so a name in `VARIATION_TYPES` without an
 * implementation here (or vice versa) fails to compile — the exact guard
 * `variations.ts`'s `VARIATIONS` carries, one dimension up.
 */
const VARIATIONS4: Record<VariationType, VariationFn4> = {
  // The affine result, untouched.
  linear: (x, y, z, w) => [x, y, z, w],

  // Fold each axis through a sine — now including w.
  sinusoidal: (x, y, z, w) => [
    Math.sin(x),
    Math.sin(y),
    Math.sin(z),
    Math.sin(w),
  ],

  // Inversion through the unit 3-sphere: `p / |p|²` with the full 4D radius.
  // Radius written `x*x + y*y + z*z + w*w + EPS` so at w = 0 it is bit-identical
  // to the 3D `x*x + y*y + z*z + EPS`.
  spherical: (x, y, z, w) => {
    const c = 1 / (x * x + y * y + z * z + w * w + EPS);
    return [x * c, y * c, z * c, w * c];
  },

  // Rotate in the xy-plane by an angle equal to the FULL 4D squared radius (the
  // 3D swirl uses the full 3D radius and carries z; here we carry z AND w).
  swirl: (x, y, z, w) => {
    const r2 = x * x + y * y + z * z + w * w;
    const s = Math.sin(r2);
    const c = Math.cos(r2);
    return [x * s - y * c, x * c + y * s, z, w];
  },

  // Horseshoe: angle doubled, planar radius kept. Applied per (z, w)-slice.
  horseshoe: (x, y, z, w) => {
    const c = 1 / (Math.hypot(x, y) + EPS);
    return [c * (x - y) * (x + y), c * 2 * x * y, z, w];
  },

  // Unroll (θ, r) onto a strip: angle → x, planar radius → y; z and w carried.
  polar: (x, y, z, w) => {
    const rp = Math.hypot(x, y);
    return [Math.atan2(y, x) / Math.PI, rp - 1, z, w];
  },

  // Waves rippling outward with the planar radius; z and w carried.
  handkerchief: (x, y, z, w) => {
    const rp = Math.hypot(x, y);
    const t = Math.atan2(y, x);
    return [rp * Math.sin(t + rp), rp * Math.cos(t - rp), z, w];
  },

  // Nested heart shapes in the xy-plane; z and w carried.
  heart: (x, y, z, w) => {
    const rp = Math.hypot(x, y);
    const t = Math.atan2(y, x);
    return [rp * Math.sin(t * rp), -rp * Math.cos(t * rp), z, w];
  },

  // Rippling disc — concentric arcs by angle in the xy-plane; z and w carried.
  disc: (x, y, z, w) => {
    const rp = Math.hypot(x, y);
    const t = Math.atan2(y, x) / Math.PI;
    const pr = Math.PI * rp;
    return [t * Math.sin(pr), t * Math.cos(pr), z, w];
  },

  // Spiralling arms in the xy-plane (diverges near the origin, where the EPS
  // floor keeps it finite and the chaos game reseeds); z and w carried.
  spiral: (x, y, z, w) => {
    const rp = Math.hypot(x, y);
    const c = 1 / (rp + EPS);
    const t = Math.atan2(y, x);
    return [
      c * (Math.cos(t) + Math.sin(rp)),
      c * (Math.sin(t) - Math.cos(rp)),
      z,
      w,
    ];
  },

  // Maps all of space into the unit 3-ball (`4/(r²+4)`) with the full 4D radius.
  // Radius written `… + w*w + 4` so at w = 0 it matches the 3D `… + z*z + 4`.
  bubble: (x, y, z, w) => {
    const c = 4 / (x * x + y * y + z * z + w * w + 4);
    return [x * c, y * c, z * c, w * c];
  },

  // Half the xy-angle plus a random half-turn and the square-rooted planar
  // radius; z and w carried. Draws ONE bit from the RNG, exactly like the 3D
  // julia (same draw count and order), so a seeded run is reproducible and an
  // embedded julia consumes the RNG identically to the 3D path.
  julia: (x, y, z, w, rng) => {
    const rq = Math.sqrt(Math.hypot(x, y));
    const t = Math.atan2(y, x) / 2 + (rng() < 0.5 ? 0 : Math.PI);
    return [rq * Math.cos(t), rq * Math.sin(t), z, w];
  },

  // The Mandelbox box fold with `w` folded like every spatial axis; at w = 0
  // the fourth output is foldAxis(0) = 0 exactly.
  boxfold: (x, y, z, w) => [foldAxis(x), foldAxis(y), foldAxis(z), foldAxis(w)],

  // The Mandelbox sphere fold through the full 4-D radius (`… + w*w` so the
  // w = 0 factor is bit-identical to 3D).
  spherefold: (x, y, z, w) => {
    const c = sphereFoldFactor(x * x + y * y + z * z + w * w);
    return [x * c, y * c, z * c, w * c];
  },

  // The full Mandelbox step `sphereFold(boxFold(p))` — see `variations.ts` for
  // why the composite must be its own variation (blending is a weighted sum).
  mandelbox: (x, y, z, w) => {
    const bx = foldAxis(x);
    const by = foldAxis(y);
    const bz = foldAxis(z);
    const bw = foldAxis(w);
    const c = sphereFoldFactor(bx * bx + by * by + bz * bz + bw * bw);
    return [bx * c, by * c, bz * c, bw * c];
  },

  // The quaternion square `q²` for `q = x + y·i + z·j + w·k` — `x` is the
  // REAL part. Writing `q = x + v` with `v` the vector part,
  // `q² = x² - |v|² + 2x·v` (the `v × v` term vanishes), which is the closed
  // form below. Anchors at `w = 0` the way this file requires: the fourth
  // output is `2xw = 0` exactly, and the first three collapse to
  // `variations.ts`'s `[x² - y² - z², 2xy, 2xz]` term for term, because
  // `span{1, i, j}` is closed under squaring.
  //
  // This is the only variation here whose 4D lift is the DEFINITION and whose
  // 3D form is the restriction, rather than the other way round — the
  // quaternions are natively 4D. See `qjulia-de.ts` for the escape-time set
  // it generates and why a transform's translation reads as the Julia
  // constant.
  qsquare: (x, y, z, w) => [
    x * x - y * y - z * z - w * w,
    2 * x * y,
    2 * x * z,
    2 * x * w,
  ],

  // The White/Nylander triplex 8th power (see `variations.ts`'s
  // `triplexPow8` for the formula), with `w` CARRIED THROUGH unchanged.
  //
  // This is the one entry whose lift is an admission rather than a
  // generalisation. `qsquare` above lifts because the quaternions ARE 4D and
  // the 3D form is their `w = 0` restriction; the fold and radial warps lift
  // because a 4th axis and a 4-radius are well defined. Triplex numbers are
  // none of that — they are R³ with a spherical-coordinate product that is
  // neither associative nor distributive, defined by the two angles a point
  // in THREE dimensions has. There is no fourth angle to add, and inventing
  // one (say, powering a quaternion's polar decomposition) would be a
  // different map wearing this one's name. So `w` rides through untouched,
  // which is exactly what the ANGULAR warps above do with the axes their
  // formula does not mention — and it anchors for the same reason: `w = 0`
  // in gives `w' = 0` out, with x/y/z arithmetic duplicated term for term
  // from the 3D file under the twin-file convention.
  bulb: (x, y, z, w) => {
    const a = x * x + y * y; // ρ²
    const r2 = a + z * z;
    const z2 = z * z;
    const r4 = r2 * r2;
    const zOut =
      128 * z2 * z2 * z2 * z2 -
      256 * z2 * z2 * z2 * r2 +
      160 * z2 * z2 * r4 -
      32 * z2 * r4 * r2 +
      r4 * r4;
    const s =
      128 * z2 * z2 * z2 * z -
      192 * z2 * z2 * z * r2 +
      80 * z2 * z * r4 -
      8 * z * r4 * r2;
    const rho = Math.sqrt(a);
    const inv = rho > 0 ? 1 / rho : 0;
    const u1 = x * inv;
    const v1 = y * inv;
    const u2 = u1 * u1 - v1 * v1;
    const v2 = 2 * u1 * v1;
    const u4 = u2 * u2 - v2 * v2;
    const v4 = 2 * u2 * v2;
    const u8 = u4 * u4 - v4 * v4;
    const v8 = 2 * u4 * v4;
    return [rho * s * u8, rho * s * v8, zOut, w];
  },

  // The three parametric warps, at their classic parameters — the values
  // an absent params object resolves to. The 3D registry entries' arithmetic
  // duplicated under the twin-file convention on (x, y) alone, z AND w
  // carried through (the angular warps' lift), which is exactly what makes
  // the anchor property hold: w = 0 in gives w' = 0 out, with x/y
  // arithmetic duplicated term for term from the 3D file.
  julian: (x, y, z, w, rng) => {
    const t = Math.trunc(Math.abs(CLASSIC_JULIA_POWER) * rng());
    const theta = (Math.atan2(y, x) + TWO_PI * t) / CLASSIC_JULIA_POWER;
    const r = Math.pow(
      x * x + y * y,
      CLASSIC_JULIA_DIST / (2 * CLASSIC_JULIA_POWER),
    );
    return [r * Math.cos(theta), r * Math.sin(theta), z, w];
  },

  juliascope: (x, y, z, w, rng) => {
    const t = Math.trunc(Math.abs(CLASSIC_JULIA_POWER) * rng());
    const a = Math.atan2(y, x);
    const theta = (TWO_PI * t + (t % 2 === 0 ? a : -a)) / CLASSIC_JULIA_POWER;
    const r = Math.pow(
      x * x + y * y,
      CLASSIC_JULIA_DIST / (2 * CLASSIC_JULIA_POWER),
    );
    return [r * Math.cos(theta), r * Math.sin(theta), z, w];
  },

  // The complex reciprocal over the xy-plane — see `variations.ts`'s `curl`
  // for the classic reduction and the EPS floor.
  curl: (x, y, z, w) => {
    const re = 1 + CLASSIC_CURL_C1 * x + CLASSIC_CURL_C2 * (x * x - y * y);
    const im = CLASSIC_CURL_C1 * y + 2 * CLASSIC_CURL_C2 * x * y;
    const r = 1 / (re * re + im * im + EPS);
    return [(x * re + y * im) * r, (y * re - x * im) * r, z, w];
  },

  bipolar: bipolarVariationFn4(CLASSIC_BIPOLAR_SHIFT),

  diamond: (x, y, z, w) => {
    const radius = Math.hypot(x, y);
    if (radius === 0) return [0, 0, z, w];
    return [
      (x / radius) * Math.cos(radius),
      (y / radius) * Math.sin(radius),
      z,
      w,
    ];
  },

  ex: (x, y, z, w) => {
    const radius = Math.hypot(x, y);
    const angle = Math.atan2(x, y);
    const n0 = Math.sin(angle + radius);
    const n1 = Math.cos(angle - radius);
    const m0 = n0 * n0 * n0 * radius;
    const m1 = n1 * n1 * n1 * radius;
    return [m0 + m1, m0 - m1, z, w];
  },

  pdj: pdjVariationFn4(CLASSIC_PDJ_PARAMS),

  rings: ringsVariationFn4(0),

  // flam3 var16 as flam3 writes it: (y, x) swapped; z and w carried.
  fisheye: (x, y, z, w) => {
    const r = 2 / (Math.hypot(x, y) + 1);
    return [r * y, r * x, z, w];
  },

  waves: wavesVariationFn4(NO_PRE_AFFINE_COUPLING),

  // flam3 var35 — five draws in the 3D entry's order; z and w carried.
  gaussian_blur: (_x, _y, z, w, rng) => {
    const angle = rng() * TWO_PI;
    const r = rng() + rng() + rng() + rng() - 2;
    return [r * Math.cos(angle), r * Math.sin(angle), z, w];
  },

  rectangles: rectanglesVariationFn4(CLASSIC_RECTANGLES_PARAMS),

  // flam3 var34 — two draws in the 3D entry's order; z and w carried.
  blur: (_x, _y, z, w, rng) => {
    const angle = rng() * TWO_PI;
    const r = rng();
    return [r * Math.cos(angle), r * Math.sin(angle), z, w];
  },

  cylinder: (x, y, z, w) => [Math.sin(x), y, z, w],

  // flam3 var10; planar zero at the origin; z and w carried.
  hyperbolic: (x, y, z, w) => {
    const r = Math.hypot(x, y);
    if (r === 0) return [0, 0, z, w];
    const d = r + FLAM3_EPS;
    return [x / r / d, (y / r) * d, z, w];
  },

  rings2: rings2VariationFn4(CLASSIC_RINGS2_VAL),

  // flam3 var27, unswapped (x, y); z and w carried.
  eyefish: (x, y, z, w) => {
    const r = 2 / (Math.hypot(x, y) + 1);
    return [r * x, r * y, z, w];
  },

  radial_blur: radialBlurVariationFn4({ angle: 0, spin: 0, zoom: 1 }, 1),

  perspective: perspectiveVariationFn4({
    angle: 0,
    dist: 0,
    vsin: 0,
    vfcos: 0,
  }),

  // flam3 var18; z and w carried.
  exponential: (x, y, z, w) => {
    const dx = Math.exp(x - 1);
    const dy = Math.PI * y;
    return [dx * Math.cos(dy), dx * Math.sin(dy), z, w];
  },

  // flam3 var31: two draws, angle then radius; z and w carried.
  noise: (x, y, z, w, rng) => {
    const a = rng() * TWO_PI;
    const r = rng();
    return [x * r * Math.cos(a), y * r * Math.sin(a), z, w];
  },

  super_shape: superShapeVariationFn4(
    resolveSuperShapeParams({ type: "super_shape", weight: 1 }),
  ),

  fan: fanVariationFn4(0, 0),

  // flam3 var19; planar zero at the origin; z and w carried.
  power: (x, y, z, w) => {
    const r = Math.hypot(x, y);
    if (r === 0) return [0, 0, z, w];
    const sina = x / r;
    const rr = Math.pow(r, sina);
    return [rr * (y / r), rr * sina, z, w];
  },

  // flam3 var14; z and w carried.
  bent: (x, y, z, w) => [x < 0 ? x * 2 : x, y < 0 ? y / 2 : y, z, w],

  // flam3 var48; z and w carried.
  cross: (x, y, z, w) => {
    const s = x * x - y * y;
    const r = Math.sqrt(1 / (s * s + FLAM3_EPS));
    return [x * r, y * r, z, w];
  },

  // flam3 var20; z and w carried.
  cosine: (x, y, z, w) => {
    const a = x * Math.PI;
    return [Math.cos(a) * Math.cosh(y), -Math.sin(a) * Math.sinh(y), z, w];
  },

  popcorn: popcornVariationFn4(0, 0),
  parabola: parabolaVariationFn4(CLASSIC_PARABOLA_PARAMS),
  waves2: waves2VariationFn4(CLASSIC_WAVES2_PARAMS),
  disc2: disc2VariationFn4(resolveDisc2Params({ type: "disc2", weight: 1 })),
  secant2: secant2VariationFn4(1),
  arch: archVariationFn4(1),

  flower: flowerVariationFn4(CLASSIC_FLOWER_PARAMS),
  blob: blobVariationFn4(CLASSIC_BLOB_PARAMS),
  // Never summed — composeVariations4 lifts it out, as the 3D twin does.
  pre_blur: (_x, _y, z, w) => [0, 0, z, w],
  ngon: ngonVariationFn4(CLASSIC_NGON_PARAMS),
  fan2: fan2VariationFn4(CLASSIC_FAN2_PARAMS),
  pie: pieVariationFn4(CLASSIC_PIE_PARAMS),

  // flam3 batch 6; z and w carried.
  rays: raysVariationFn4(1),
  tangent: (x, y, z, w) => [Math.sin(x) / Math.cos(y), Math.tan(y), z, w],
  blade: bladeVariationFn4(1),
  conic: conicVariationFn4(CLASSIC_CONIC_PARAMS),
  split: splitVariationFn4(CLASSIC_SPLIT_PARAMS),
  twintrian: twintrianVariationFn4(1),
  bent2: bent2VariationFn4(CLASSIC_BENT2_PARAMS),
  wedge_sph: wedgeSphVariationFn4(CLASSIC_WEDGE_SPH_PARAMS),

  // flam3 batch 7, the complex-function family: the 3D twin's arithmetic
  // in the xy-plane, z and w carried; the same planar zero at every pole.
  exp: (x, y, z, w) => {
    const e = Math.exp(x);
    return [e * Math.cos(y), e * Math.sin(y), z, w];
  },
  log: (x, y, z, w) => {
    const r2 = x * x + y * y;
    if (r2 === 0) return [0, 0, z, w];
    return [0.5 * Math.log(r2), Math.atan2(y, x), z, w];
  },
  sin: (x, y, z, w) => [
    Math.sin(x) * Math.cosh(y),
    Math.cos(x) * Math.sinh(y),
    z,
    w,
  ],
  cos: (x, y, z, w) => [
    Math.cos(x) * Math.cosh(y),
    -(Math.sin(x) * Math.sinh(y)),
    z,
    w,
  ],
  tan: (x, y, z, w) => {
    const d = Math.cos(2 * x) + Math.cosh(2 * y);
    if (d === 0) return [0, 0, z, w];
    const t = 1 / d;
    return [t * Math.sin(2 * x), t * Math.sinh(2 * y), z, w];
  },
  sec: (x, y, z, w) => {
    const d = Math.cos(2 * x) + Math.cosh(2 * y);
    if (d === 0) return [0, 0, z, w];
    const t = 2 / d;
    return [
      t * Math.cos(x) * Math.cosh(y),
      t * Math.sin(x) * Math.sinh(y),
      z,
      w,
    ];
  },
  csc: (x, y, z, w) => {
    const d = Math.cosh(2 * y) - Math.cos(2 * x);
    if (d === 0) return [0, 0, z, w];
    const t = 2 / d;
    return [
      t * Math.sin(x) * Math.cosh(y),
      -(t * Math.cos(x) * Math.sinh(y)),
      z,
      w,
    ];
  },
  cot: (x, y, z, w) => {
    const d = Math.cosh(2 * y) - Math.cos(2 * x);
    if (d === 0) return [0, 0, z, w];
    const t = 1 / d;
    return [t * Math.sin(2 * x), t * -1 * Math.sinh(2 * y), z, w];
  },
  sinh: (x, y, z, w) => [
    Math.sinh(x) * Math.cos(y),
    Math.cosh(x) * Math.sin(y),
    z,
    w,
  ],
  cosh: (x, y, z, w) => [
    Math.cosh(x) * Math.cos(y),
    Math.sinh(x) * Math.sin(y),
    z,
    w,
  ],
  tanh: (x, y, z, w) => {
    const d = Math.cos(2 * y) + Math.cosh(2 * x);
    if (d === 0) return [0, 0, z, w];
    const t = 1 / d;
    return [t * Math.sinh(2 * x), t * Math.sin(2 * y), z, w];
  },
  sech: (x, y, z, w) => {
    const d = Math.cos(2 * y) + Math.cosh(2 * x);
    if (d === 0) return [0, 0, z, w];
    const t = 2 / d;
    return [
      t * Math.cos(y) * Math.cosh(x),
      -(t * Math.sin(y) * Math.sinh(x)),
      z,
      w,
    ];
  },
  csch: (x, y, z, w) => {
    const d = Math.cosh(2 * x) - Math.cos(2 * y);
    if (d === 0) return [0, 0, z, w];
    const t = 2 / d;
    return [
      t * Math.sinh(x) * Math.cos(y),
      -(t * Math.cosh(x) * Math.sin(y)),
      z,
      w,
    ];
  },
  // flam3's quirk, kept (the 3D twin's note): coth(x − iy).
  coth: (x, y, z, w) => {
    const d = Math.cosh(2 * x) - Math.cos(2 * y);
    if (d === 0) return [0, 0, z, w];
    const t = 1 / d;
    return [t * Math.sinh(2 * x), t * Math.sin(2 * y), z, w];
  },

  // flam3 batch 8; loonie and scry at unit weight — a composed blend
  // always binds its own.
  square: square4,
  boarders: boarders4,
  butterfly: butterfly4,
  edisc: edisc4,
  elliptic: elliptic4,
  foci: foci4,
  loonie: loonieVariationFn4(1),
  polar2: polar24,
  scry: scryVariationFn4(1),

  // flam3 batch 9 at its defaults; whorl and flux at unit weight.
  cell: cellVariationFn4(CLASSIC_CELL_PARAMS),
  escher: escherVariationFn4(CLASSIC_ESCHER_PARAMS),
  modulus: modulusVariationFn4(CLASSIC_MODULUS_PARAMS),
  splits: splitsVariationFn4(CLASSIC_SPLITS_PARAMS),
  stripes: stripesVariationFn4(CLASSIC_STRIPES_PARAMS),
  whorl: whorlVariationFn4(CLASSIC_WHORL_PARAMS, 1),
  flux: fluxVariationFn4(CLASSIC_FLUX_PARAMS, 1),

  // flam3 batch 10 at its defaults; lazysusan at unit weight.
  cpow: cpowVariationFn4(CLASSIC_CPOW_PARAMS),
  curve: curveVariationFn4(CLASSIC_CURVE_PARAMS),
  lazysusan: lazysusanVariationFn4(CLASSIC_LAZYSUSAN_PARAMS, 1),
  oscilloscope: oscilloscopeVariationFn4(CLASSIC_OSCILLOSCOPE_PARAMS),
  popcorn2: popcorn2VariationFn4(CLASSIC_POPCORN2_PARAMS),
  separation: separationVariationFn4(CLASSIC_SEPARATION_PARAMS),
  wedge: wedgeVariationFn4(CLASSIC_WEDGE_PARAMS),
  wedge_julia: wedgeJuliaVariationFn4(CLASSIC_WEDGE_JULIA_PARAMS),
  auger: augerVariationFn4(CLASSIC_AUGER_PARAMS),
  mobius: mobiusVariationFn4(CLASSIC_MOBIUS_PARAMS),
};

/**
 * A transform's blended 4D variation map, ready to apply to its affine output.
 * The returned `Vec4` is OWNED BY THE CLOSURE and overwritten in place on
 * every call, mirroring `variations.ts`'s `VariationBlend` — valid only
 * until the next call on this SAME blend.
 */
export type VariationBlend4 = (
  x: number,
  y: number,
  z: number,
  w: number,
  rng: Rng,
) => Vec4;

/**
 * Compile a transform's {@link Variation} list into a single 4D blend function,
 * or `null` when there is nothing to apply — no list, an empty list, or every
 * weight zero/non-finite. The `null` return is the fast path
 * {@link import("./chaos-game-4d").runChaosGame4} uses to keep purely-affine 4D
 * systems byte-for-byte identical (no RNG draw, no code-path change) to before
 * variations existed. Mirrors `variations.ts`'s `composeVariations` exactly, one
 * dimension up — the parallel fn/weight arrays and the reused result array
 * included.
 *
 * The blend is the weighted sum `Σ weight · V(type)` (flame semantics — weights
 * are free strengths, never normalised), evaluated left to right so a stochastic
 * variation consumes the RNG in list order.
 */
export function composeVariations4(
  variations: Variation[] | undefined,
  coupling: PreAffineCoupling = NO_PRE_AFFINE_COUPLING,
): VariationBlend4 | null {
  if (!variations || variations.length === 0) return null;
  const active = variations.filter(
    (v) => Number.isFinite(v.weight) && v.weight !== 0,
  );
  if (active.length === 0) return null;

  // pre_blur is lifted out of the sum (flam3's has_preblur stage).
  const preBlur = preBlurWeight(active);
  const summed = active.filter((v) => v.type !== "pre_blur");
  const fns: VariationFn4[] = summed.map((v) => {
    if (isFoldVariationType(v.type)) {
      return foldVariationFn4(v.type, resolveFoldRadii(v));
    }
    if (isParametricVariationType(v.type)) {
      return parametricVariationFn4(v.type, v);
    }
    if (v.type === "bipolar") {
      const shift = resolveBipolarShift(v);
      return shift === CLASSIC_BIPOLAR_SHIFT
        ? VARIATIONS4.bipolar
        : bipolarVariationFn4(shift);
    }
    if (v.type === "pdj") {
      const p = resolvePdjParams(v);
      return p.a === 0 && p.b === 0 && p.c === 0 && p.d === 0
        ? VARIATIONS4.pdj
        : pdjVariationFn4(p);
    }
    if (v.type === "rings") {
      return coupling.c20 === 0
        ? VARIATIONS4.rings
        : ringsVariationFn4(coupling.c20);
    }
    if (v.type === "waves") {
      return isZeroPreAffineCoupling(coupling)
        ? VARIATIONS4.waves
        : wavesVariationFn4(coupling);
    }
    if (v.type === "rectangles") {
      const p = resolveRectanglesParams(v);
      return isClassicRectanglesParams(p)
        ? VARIATIONS4.rectangles
        : rectanglesVariationFn4(p);
    }
    if (v.type === "rings2") {
      const val = resolveRings2Val(v);
      return val === CLASSIC_RINGS2_VAL
        ? VARIATIONS4.rings2
        : rings2VariationFn4(val);
    }
    if (v.type === "radial_blur") {
      return radialBlurVariationFn4(resolveRadialBlurParams(v), v.weight);
    }
    if (v.type === "perspective") {
      return perspectiveVariationFn4(resolvePerspectiveParams(v));
    }
    if (v.type === "super_shape") {
      const p = resolveSuperShapeParams(v);
      return isClassicSuperShapeParams(p)
        ? VARIATIONS4.super_shape
        : superShapeVariationFn4(p);
    }
    if (v.type === "fan") {
      return coupling.c20 === 0 && coupling.c21 === 0
        ? VARIATIONS4.fan
        : fanVariationFn4(coupling.c20, coupling.c21);
    }
    if (v.type === "popcorn") {
      return coupling.c20 === 0 && coupling.c21 === 0
        ? VARIATIONS4.popcorn
        : popcornVariationFn4(coupling.c20, coupling.c21);
    }
    if (v.type === "parabola") {
      return parabolaVariationFn4(resolveParabolaParams(v));
    }
    if (v.type === "waves2") {
      return waves2VariationFn4(resolveWaves2Params(v));
    }
    if (v.type === "disc2") {
      return disc2VariationFn4(resolveDisc2Params(v));
    }
    if (v.type === "secant2") return secant2VariationFn4(v.weight);
    if (v.type === "arch") return archVariationFn4(v.weight);
    if (v.type === "flower") return flowerVariationFn4(resolveFlowerParams(v));
    if (v.type === "blob") return blobVariationFn4(resolveBlobParams(v));
    if (v.type === "ngon") return ngonVariationFn4(resolveNgonParams(v));
    if (v.type === "fan2") return fan2VariationFn4(resolveFan2Params(v));
    if (v.type === "pie") return pieVariationFn4(resolvePieParams(v));
    if (v.type === "rays") return raysVariationFn4(v.weight);
    if (v.type === "blade") return bladeVariationFn4(v.weight);
    if (v.type === "twintrian") return twintrianVariationFn4(v.weight);
    if (v.type === "loonie") return loonieVariationFn4(v.weight);
    if (v.type === "scry") return scryVariationFn4(v.weight);
    if (v.type === "cell") return cellVariationFn4(resolveCellParams(v));
    if (v.type === "escher") return escherVariationFn4(resolveEscherParams(v));
    if (v.type === "modulus") {
      return modulusVariationFn4(resolveModulusParams(v));
    }
    if (v.type === "splits") return splitsVariationFn4(resolveSplitsParams(v));
    if (v.type === "stripes") {
      return stripesVariationFn4(resolveStripesParams(v));
    }
    if (v.type === "whorl") {
      return whorlVariationFn4(resolveWhorlParams(v), v.weight);
    }
    if (v.type === "flux") {
      return fluxVariationFn4(resolveFluxParams(v), v.weight);
    }
    if (v.type === "cpow") {
      return cpowVariationFn4(resolveCpowParams(v));
    }
    if (v.type === "curve") {
      return curveVariationFn4(resolveCurveParams(v));
    }
    if (v.type === "lazysusan") {
      return lazysusanVariationFn4(resolveLazysusanParams(v), v.weight);
    }
    if (v.type === "oscilloscope") {
      return oscilloscopeVariationFn4(resolveOscilloscopeParams(v));
    }
    if (v.type === "popcorn2") {
      return popcorn2VariationFn4(resolvePopcorn2Params(v));
    }
    if (v.type === "separation") {
      return separationVariationFn4(resolveSeparationParams(v));
    }
    if (v.type === "wedge") {
      return wedgeVariationFn4(resolveWedgeParams(v));
    }
    if (v.type === "wedge_julia") {
      return wedgeJuliaVariationFn4(resolveWedgeJuliaParams(v));
    }
    if (v.type === "auger") {
      return augerVariationFn4(resolveAugerParams(v));
    }
    if (v.type === "mobius") {
      return mobiusVariationFn4(resolveMobiusParams(v));
    }
    if (v.type === "conic") return conicVariationFn4(resolveConicParams(v));
    if (v.type === "split") return splitVariationFn4(resolveSplitParams(v));
    if (v.type === "bent2") return bent2VariationFn4(resolveBent2Params(v));
    if (v.type === "wedge_sph") {
      return wedgeSphVariationFn4(resolveWedgeSphParams(v));
    }
    return VARIATIONS4[v.type];
  });
  const weights: number[] = summed.map((v) => v.weight);
  const n = fns.length;
  const out: Vec4 = [0, 0, 0, 0];

  if (preBlur !== 0) {
    // flam3's pre_blur stage, the 3D composer's exact form: five draws
    // jitter the affine output's xy before any summed term reads it.
    return (x, y, z, w, rng) => {
      const g = preBlur * (rng() + rng() + rng() + rng() - 2);
      const a = rng() * TWO_PI;
      const jx = x + g * Math.cos(a);
      const jy = y + g * Math.sin(a);
      let ox = 0;
      let oy = 0;
      let oz = 0;
      let ow = 0;
      for (let i = 0; i < n; i++) {
        const [vx, vy, vz, vw] = fns[i](jx, jy, z, w, rng);
        const wt = weights[i];
        ox += wt * vx;
        oy += wt * vy;
        oz += wt * vz;
        ow += wt * vw;
      }
      out[0] = ox;
      out[1] = oy;
      out[2] = oz;
      out[3] = ow;
      return out;
    };
  }

  return (x, y, z, w, rng) => {
    let ox = 0;
    let oy = 0;
    let oz = 0;
    let ow = 0;
    for (let i = 0; i < n; i++) {
      const [vx, vy, vz, vw] = fns[i](x, y, z, w, rng);
      const wt = weights[i];
      ox += wt * vx;
      oy += wt * vy;
      oz += wt * vz;
      ow += wt * vw;
    }
    out[0] = ox;
    out[1] = oy;
    out[2] = oz;
    out[3] = ow;
    return out;
  };
}

import {
  CLASSIC_PARAMETRIC_VARIATIONS4,
  bipolarVariationFn4,
  pdjVariationFn4,
  ringsVariationFn4,
  wavesVariationFn4,
  rectanglesVariationFn4,
  rings2VariationFn4,
  radialBlurVariationFn4,
  perspectiveVariationFn4,
  superShapeVariationFn4,
  fanVariationFn4,
  popcornVariationFn4,
  parabolaVariationFn4,
  waves2VariationFn4,
  disc2VariationFn4,
  secant2VariationFn4,
  archVariationFn4,
  flowerVariationFn4,
  blobVariationFn4,
  ngonVariationFn4,
  fan2VariationFn4,
  pieVariationFn4,
  raysVariationFn4,
  bladeVariationFn4,
  conicVariationFn4,
  splitVariationFn4,
  twintrianVariationFn4,
  bent2VariationFn4,
  wedgeSphVariationFn4,
  square4,
  boarders4,
  butterfly4,
  edisc4,
  elliptic4,
  foci4,
  loonieVariationFn4,
  polar24,
  scryVariationFn4,
  cellVariationFn4,
  escherVariationFn4,
  modulusVariationFn4,
  splitsVariationFn4,
  stripesVariationFn4,
  whorlVariationFn4,
  fluxVariationFn4,
  cpowVariationFn4,
  curveVariationFn4,
  lazysusanVariationFn4,
  oscilloscopeVariationFn4,
  popcorn2VariationFn4,
  separationVariationFn4,
  wedgeVariationFn4,
  wedgeJuliaVariationFn4,
  augerVariationFn4,
  mobiusVariationFn4,
  parametricVariationFn4,
} from "./flam3-variations4";
import type { Rng } from "./rng";
import type { Vec4, VariationType, Variation } from "./types";
import { EPS, TWO_PI, FLAM3_EPS } from "./variation-constants";
import {
  isActiveVariation,
  isParametricVariationType,
} from "./variation-families";
import { isFoldVariationType, resolveFoldRadii } from "./variation-folds";
import { CLASSIC_FOLD_VARIATIONS4, foldVariationFn4 } from "./variation-folds4";
import {
  CLASSIC_BIPOLAR_SHIFT,
  CLASSIC_PDJ_PARAMS,
  NO_PRE_AFFINE_COUPLING,
  CLASSIC_RECTANGLES_PARAMS,
  CLASSIC_RINGS2_VAL,
  resolveSuperShapeParams,
  CLASSIC_PARABOLA_PARAMS,
  CLASSIC_WAVES2_PARAMS,
  resolveDisc2Params,
  CLASSIC_FLOWER_PARAMS,
  CLASSIC_BLOB_PARAMS,
  CLASSIC_NGON_PARAMS,
  CLASSIC_FAN2_PARAMS,
  CLASSIC_PIE_PARAMS,
  CLASSIC_CONIC_PARAMS,
  CLASSIC_SPLIT_PARAMS,
  CLASSIC_BENT2_PARAMS,
  CLASSIC_WEDGE_SPH_PARAMS,
  CLASSIC_CELL_PARAMS,
  CLASSIC_ESCHER_PARAMS,
  CLASSIC_MODULUS_PARAMS,
  CLASSIC_SPLITS_PARAMS,
  CLASSIC_STRIPES_PARAMS,
  CLASSIC_WHORL_PARAMS,
  CLASSIC_FLUX_PARAMS,
  CLASSIC_CPOW_PARAMS,
  CLASSIC_CURVE_PARAMS,
  CLASSIC_LAZYSUSAN_PARAMS,
  CLASSIC_OSCILLOSCOPE_PARAMS,
  CLASSIC_POPCORN2_PARAMS,
  CLASSIC_SEPARATION_PARAMS,
  CLASSIC_WEDGE_PARAMS,
  CLASSIC_WEDGE_JULIA_PARAMS,
  CLASSIC_AUGER_PARAMS,
  CLASSIC_MOBIUS_PARAMS,
  preBlurWeight,
  resolveBipolarShift,
  resolvePdjParams,
  isZeroPreAffineCoupling,
  resolveRectanglesParams,
  isClassicRectanglesParams,
  resolveRings2Val,
  resolveRadialBlurParams,
  resolvePerspectiveParams,
  isClassicSuperShapeParams,
  resolveParabolaParams,
  resolveWaves2Params,
  resolveFlowerParams,
  resolveBlobParams,
  resolveNgonParams,
  resolveFan2Params,
  resolvePieParams,
  resolveCellParams,
  resolveEscherParams,
  resolveModulusParams,
  resolveSplitsParams,
  resolveStripesParams,
  resolveWhorlParams,
  resolveFluxParams,
  resolveCpowParams,
  resolveCurveParams,
  resolveLazysusanParams,
  resolveOscilloscopeParams,
  resolvePopcorn2Params,
  resolveSeparationParams,
  resolveWedgeParams,
  resolveWedgeJuliaParams,
  resolveAugerParams,
  resolveMobiusParams,
  resolveConicParams,
  resolveSplitParams,
  resolveBent2Params,
  resolveWedgeSphParams,
} from "./variation-params";
import type { PreAffineCoupling } from "./variation-params";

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

/** `variations.ts`'s {@link PreAffineCoupling} read off a composed 4D affine
 * (row-major 4x4 `m`, translation `t`): the same xy-plane coefficients, at
 * the 4x4's own row stride. `chaos-game-4d.ts`'s one call shape. */
export function preAffineCoupling4(a: {
  m: readonly number[];
  t: readonly number[];
}): PreAffineCoupling {
  return { c10: a.m[1], c11: a.m[5], c20: a.t[0], c21: a.t[1] };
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

  // The three project folds, at their classic lengths (`variation-folds4.ts`).
  boxfold: CLASSIC_FOLD_VARIATIONS4.boxfold,
  spherefold: CLASSIC_FOLD_VARIATIONS4.spherefold,
  mandelbox: CLASSIC_FOLD_VARIATIONS4.mandelbox,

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

  // The parametric julia family and curl at their classic parameters
  // (`flam3-variations4.ts`).
  julian: CLASSIC_PARAMETRIC_VARIATIONS4.julian,
  juliascope: CLASSIC_PARAMETRIC_VARIATIONS4.juliascope,
  curl: CLASSIC_PARAMETRIC_VARIATIONS4.curl,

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
  const active = variations.filter(isActiveVariation);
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

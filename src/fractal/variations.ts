import {
  CLASSIC_PARAMETRIC_VARIATIONS,
  bipolarVariationFn,
  pdjVariationFn,
  ringsVariationFn,
  wavesVariationFn,
  rectanglesVariationFn,
  rings2VariationFn,
  radialBlurVariationFn,
  perspectiveVariationFn,
  superShapeVariationFn,
  fanVariationFn,
  popcornVariationFn,
  parabolaVariationFn,
  waves2VariationFn,
  disc2VariationFn,
  secant2VariationFn,
  archVariationFn,
  flowerVariationFn,
  blobVariationFn,
  ngonVariationFn,
  fan2VariationFn,
  pieVariationFn,
  raysVariationFn,
  bladeVariationFn,
  conicVariationFn,
  splitVariationFn,
  twintrianVariationFn,
  bent2VariationFn,
  wedgeSphVariationFn,
  square,
  boarders,
  butterfly,
  edisc,
  elliptic,
  foci,
  loonieVariationFn,
  polar2,
  scryVariationFn,
  cellVariationFn,
  escherVariationFn,
  modulusVariationFn,
  splitsVariationFn,
  stripesVariationFn,
  whorlVariationFn,
  fluxVariationFn,
  cpowVariationFn,
  curveVariationFn,
  lazysusanVariationFn,
  oscilloscopeVariationFn,
  popcorn2VariationFn,
  separationVariationFn,
  wedgeVariationFn,
  wedgeJuliaVariationFn,
  augerVariationFn,
  mobiusVariationFn,
  parametricVariationFn,
} from "./flam3-variations";
import type { Rng } from "./rng";
import type { Vec3, VariationType, Variation } from "./types";
import { EPS, TWO_PI, FLAM3_EPS } from "./variation-constants";
import {
  isActiveVariation,
  isParametricVariationType,
} from "./variation-families";
import {
  CLASSIC_FOLD_VARIATIONS,
  isFoldVariationType,
  foldVariationFn,
  resolveFoldRadii,
} from "./variation-folds";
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

export * from "./flam3-variations";
export * from "./variation-families";
export * from "./variation-folds";
export * from "./variation-params";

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

  // The three project folds, at their classic lengths (`variation-folds.ts`).
  boxfold: CLASSIC_FOLD_VARIATIONS.boxfold,
  spherefold: CLASSIC_FOLD_VARIATIONS.spherefold,
  mandelbox: CLASSIC_FOLD_VARIATIONS.mandelbox,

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

  // The parametric julia family and curl at their classic parameters
  // (`flam3-variations.ts`).
  julian: CLASSIC_PARAMETRIC_VARIATIONS.julian,
  juliascope: CLASSIC_PARAMETRIC_VARIATIONS.juliascope,
  curl: CLASSIC_PARAMETRIC_VARIATIONS.curl,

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

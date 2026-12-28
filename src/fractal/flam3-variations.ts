import type { Variation } from "./types";
import { FLAM3_EPS, TWO_PI, EPS } from "./variation-constants";
import type { ParametricVariationType } from "./variation-families";
import {
  BIPOLAR_SAFE_TERM,
  rings2Dx,
  fan2Dx,
  CLASSIC_JULIA_POWER,
  CLASSIC_JULIA_DIST,
  CLASSIC_CURL_C1,
  CLASSIC_CURL_C2,
  isClassicJuliaParams,
  isClassicCurlParams,
  resolveCurlParams,
  resolveJuliaParams,
} from "./variation-params";
import type {
  PdjParams,
  PreAffineCoupling,
  RectanglesParams,
  RadialBlurParams,
  PerspectiveParams,
  SuperShapeParams,
  ParabolaParams,
  Waves2Params,
  Disc2Params,
  FlowerParams,
  BlobParams,
  NgonParams,
  Fan2Params,
  PieParams,
  ConicParams,
  SplitParams,
  Bent2Params,
  WedgeSphParams,
  JuliaParams,
  CurlParams,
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
} from "./variation-params";
import type { VariationFn } from "./variations";
import { clamp } from "./vec";

/**
 * flam3's parameterized, coupled and weight-bound maps, spelled as flam3 spells
 * them: the builders `composeVariations` binds once per blend, and the classic
 * instances the `VARIATIONS` catalog lists. `variations.ts` re-exports this
 * module; `flam3-variations4.ts` is its 4D twin.
 */

/** C's `(int)` truncation of a double as x86-64 executes it (`cvttsd2si`):
 * an out-of-range or NaN value becomes INT_MIN. flam3's rings2 casts
 * `(r+dx)/(2dx)` this way, and at its default `rings2_val = 0` (dx = 1e-10)
 * every r above ~0.43 overflows — so the quirk IS the default look, and is
 * kept. The WGSL lanes mirror it explicitly (WGSL's own f32→i32 saturates). */
export function flam3IntCast(q: number): number {
  return q < 2147483648 && q >= -2147483648 ? Math.trunc(q) : -2147483648;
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

/** The parametric family at its classic parameters: the SHARED objects
 * `VARIATIONS` lists and the builders below hand back. */
export const CLASSIC_PARAMETRIC_VARIATIONS: Record<
  ParametricVariationType,
  VariationFn
> = {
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
};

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
  if (isClassicJuliaParams(p)) return CLASSIC_PARAMETRIC_VARIATIONS[type];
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
  if (isClassicCurlParams(p)) return CLASSIC_PARAMETRIC_VARIATIONS.curl;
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
export const square: VariationFn = (_x, _y, z, rng) => {
  const u = rng() - 0.5;
  return [u, rng() - 0.5, z];
};

/** flam3 var56 (`boarders`): ONE draw, taken first. The point snaps to its
 * nearest lattice point ({@link rintHalfEven}) with its offset halved; with
 * probability ¼ that is all, otherwise it is pushed a quarter toward the
 * cell edge its larger offset faces, sheared by the offset ratio. A
 * lattice point on that branch reads `0/0` (flam3's NaN, a
 * direction-dependent limit) and takes the finite extension, planar zero. */
export const boarders: VariationFn = (x, y, z, rng) => {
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
export const butterfly: VariationFn = (x, y, z) => {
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
export const edisc: VariationFn = (x, y, z) => {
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
export const elliptic: VariationFn = (x, y, z) => {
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
export const foci: VariationFn = (x, y, z) => {
  const expx = Math.exp(x) * 0.5;
  const expnx = 0.25 / expx;
  const d = expx + expnx - Math.cos(y);
  if (d === 0) return [0, 0, z];
  const t = 1 / d;
  return [t * (expx - expnx), t * Math.sin(y), z];
};

/** flam3 var70 (`polar2`): `(atan2(x, y), ½·ln(x² + y²))/π` — flam3's
 * swapped `precalc_atan`. The origin (ln 0) is planar zero. */
export const polar2: VariationFn = (x, y, z) => {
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

import {
  flam3IntCast,
  rintHalfEven,
  BUTTERFLY_SCALE,
  EDISC_DIVISOR,
  modulusAxis,
} from "./flam3-variations";
import type { Variation } from "./types";
import { TWO_PI, EPS, FLAM3_EPS } from "./variation-constants";
import type { ParametricVariationType } from "./variation-families";
import {
  CLASSIC_JULIA_POWER,
  CLASSIC_JULIA_DIST,
  CLASSIC_CURL_C1,
  CLASSIC_CURL_C2,
  isClassicJuliaParams,
  isClassicCurlParams,
  resolveCurlParams,
  resolveJuliaParams,
  BIPOLAR_SAFE_TERM,
  rings2Dx,
  fan2Dx,
} from "./variation-params";
import type {
  JuliaParams,
  CurlParams,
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
import type { VariationFn4 } from "./variations4";
import { clamp } from "./vec";

/**
 * `flam3-variations.ts` one dimension up: each warp acts in the xy-plane and
 * carries `z` and `w` through (the lift `variations4.ts` describes). Parameter
 * resolution and shared constants are imported; only the arithmetic is twinned.
 */

/** The parametric family at its classic parameters, one dimension up: the
 * SHARED objects `VARIATIONS4` lists and the builders below hand back. */
export const CLASSIC_PARAMETRIC_VARIATIONS4: Record<
  ParametricVariationType,
  VariationFn4
> = {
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

  // The complex reciprocal over the xy-plane — see `flam3-variations.ts`'s `curl`
  // for the classic reduction and the EPS floor.
  curl: (x, y, z, w) => {
    const re = 1 + CLASSIC_CURL_C1 * x + CLASSIC_CURL_C2 * (x * x - y * y);
    const im = CLASSIC_CURL_C1 * y + 2 * CLASSIC_CURL_C2 * x * y;
    const r = 1 / (re * re + im * im + EPS);
    return [(x * re + y * im) * r, (y * re - x * im) * r, z, w];
  },
};

/**
 * The parametric julia family's two warps at arbitrary parameters —
 * `flam3-variations.ts`'s {@link juliaVariationFn} one dimension up, the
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
  if (isClassicJuliaParams(p)) return CLASSIC_PARAMETRIC_VARIATIONS4[type];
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
  if (isClassicCurlParams(p)) return CLASSIC_PARAMETRIC_VARIATIONS4.curl;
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
export function parametricVariationFn4(
  type: ParametricVariationType,
  v: Variation,
): VariationFn4 {
  if (type === "curl") return curlVariationFn4(resolveCurlParams(v));
  return juliaVariationFn4(type, resolveJuliaParams(type, v));
}

/** flam3 var55 one dimension up: exact xy arithmetic, z/w carried. */
export function bipolarVariationFn4(shift: number): VariationFn4 {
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
export function pdjVariationFn4(p: PdjParams): VariationFn4 {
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
export function ringsVariationFn4(preTranslateX: number): VariationFn4 {
  const tx = Number.isFinite(preTranslateX) ? preTranslateX : 0;
  const dx = tx * tx + FLAM3_EPS;
  return (x, y, z, w) => {
    const radius = Math.hypot(x, y);
    if (radius === 0) return [0, 0, z, w];
    const warpedRadius = ((radius + dx) % (2 * dx)) - dx + radius * (1 - dx);
    return [(y / radius) * warpedRadius, (x / radius) * warpedRadius, z, w];
  };
}

/** flam3 var15 one dimension up: exact xy arithmetic, z/w carried. */
export function wavesVariationFn4(c: PreAffineCoupling): VariationFn4 {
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
export function rectanglesVariationFn4(p: RectanglesParams): VariationFn4 {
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
export function rings2VariationFn4(val: number): VariationFn4 {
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
export function radialBlurVariationFn4(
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
export function perspectiveVariationFn4(p: PerspectiveParams): VariationFn4 {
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
export function superShapeVariationFn4(p: SuperShapeParams): VariationFn4 {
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
export function fanVariationFn4(c20: number, c21: number): VariationFn4 {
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
export function popcornVariationFn4(c20: number, c21: number): VariationFn4 {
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
export function parabolaVariationFn4(p: ParabolaParams): VariationFn4 {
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
export function waves2VariationFn4(p: Waves2Params): VariationFn4 {
  const { scaleX, scaleY, freqX, freqY } = p;
  return (x, y, z, w) => [
    x + scaleX * Math.sin(y * freqX),
    y + scaleY * Math.sin(x * freqY),
    z,
    w,
  ];
}

/** flam3 var49 one dimension up off the shared resolver's precalc. */
export function disc2VariationFn4(p: Disc2Params): VariationFn4 {
  const { timespi, sinadd, cosadd } = p;
  return (x, y, z, w) => {
    const t = timespi * (x + y);
    const r = Math.atan2(x, y) / Math.PI;
    return [(Math.sin(t) + cosadd) * r, (Math.cos(t) + sinadd) * r, z, w];
  };
}

/** flam3 var46 one dimension up, bound to its own weight as in 3D. */
export function secant2VariationFn4(weight: number): VariationFn4 {
  return (x, y, z, w) => {
    const cr = Math.cos(weight * Math.hypot(x, y));
    const icr = 1 / cr;
    return [x, cr < 0 ? icr + 1 : icr - 1, z, w];
  };
}

/** flam3 var41 one dimension up, bound to its own weight; one draw. */
export function archVariationFn4(weight: number): VariationFn4 {
  return (_x, _y, z, w, rng) => {
    const a = rng() * weight * Math.PI;
    const s = Math.sin(a);
    return [s, (s * s) / Math.cos(a), z, w];
  };
}

/** flam3 var51 one dimension up: one draw, planar zero at the pole. */
export function flowerVariationFn4(p: FlowerParams): VariationFn4 {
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
export function blobVariationFn4(p: BlobParams): VariationFn4 {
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
export function ngonVariationFn4(p: NgonParams): VariationFn4 {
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
export function fan2VariationFn4(p: Fan2Params): VariationFn4 {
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
export function pieVariationFn4(p: PieParams): VariationFn4 {
  const { slices, rotation, thickness } = p;
  return (_x, _y, z, w, rng) => {
    const sl = flam3IntCast(rng() * slices + 0.5);
    const a = rotation + (2 * Math.PI * (sl + rng() * thickness)) / slices;
    const r = rng();
    return [r * Math.cos(a), r * Math.sin(a), z, w];
  };
}

/** flam3 var44 one dimension up, bound to its own weight; one draw. */
export function raysVariationFn4(weight: number): VariationFn4 {
  return (x, y, z, w, rng) => {
    const ang = weight * rng() * Math.PI;
    const r = weight / (x * x + y * y + FLAM3_EPS);
    const tanr = Math.tan(ang) * r;
    return [tanr * Math.cos(x), tanr * Math.sin(y), z, w];
  };
}

/** flam3 var45 one dimension up, bound to its own weight; one draw. */
export function bladeVariationFn4(weight: number): VariationFn4 {
  return (x, y, z, w, rng) => {
    const r = rng() * weight * Math.hypot(x, y);
    const s = Math.sin(r);
    const c = Math.cos(r);
    return [x * (c + s), x * (c - s), z, w];
  };
}

/** flam3 var47 one dimension up, bound to its own weight; one draw,
 * flam3's badvalue → -30 kept. */
export function twintrianVariationFn4(weight: number): VariationFn4 {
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
export function conicVariationFn4(p: ConicParams): VariationFn4 {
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
export function splitVariationFn4(p: SplitParams): VariationFn4 {
  const { xSize, ySize } = p;
  return (x, y, z, w) => [
    Math.cos(y * ySize * Math.PI) >= 0 ? x : -x,
    Math.cos(x * xSize * Math.PI) >= 0 ? y : -y,
    z,
    w,
  ];
}

/** flam3 var54 one dimension up: exact xy arithmetic, z/w carried. */
export function bent2VariationFn4(p: Bent2Params): VariationFn4 {
  const { x: bx, y: by } = p;
  return (x, y, z, w) => [x < 0 ? x * bx : x, y < 0 ? y * by : y, z, w];
}

/** flam3 var79 one dimension up through the planar radius; z/w carried. */
export function wedgeSphVariationFn4(p: WedgeSphParams): VariationFn4 {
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
export const square4: VariationFn4 = (_x, _y, z, w, rng) => {
  const u = rng() - 0.5;
  return [u, rng() - 0.5, z, w];
};

/** flam3 var56: one draw taken first; a lattice point on the shear branch
 * (flam3's 0/0) is planar zero. */
export const boarders4: VariationFn4 = (x, y, z, w, rng) => {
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
export const butterfly4: VariationFn4 = (x, y, z, w) => {
  const y2 = y * 2;
  const r =
    BUTTERFLY_SCALE *
    Math.sqrt(Math.abs(x * y) / (FLAM3_EPS + x * x + y2 * y2));
  return [r * x, r * y2, z, w];
};

/** flam3 var61, with the 3D twin's rounding clamps. */
export const edisc4: VariationFn4 = (x, y, z, w) => {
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
export const elliptic4: VariationFn4 = (x, y, z, w) => {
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
export const foci4: VariationFn4 = (x, y, z, w) => {
  const expx = Math.exp(x) * 0.5;
  const expnx = 0.25 / expx;
  const d = expx + expnx - Math.cos(y);
  if (d === 0) return [0, 0, z, w];
  const t = 1 / d;
  return [t * (expx - expnx), t * Math.sin(y), z, w];
};

/** flam3 var70: the origin is planar zero. */
export const polar24: VariationFn4 = (x, y, z, w) => {
  const r2 = x * x + y * y;
  if (r2 === 0) return [0, 0, z, w];
  return [Math.atan2(x, y) / Math.PI, Math.log(r2) / (2 * Math.PI), z, w];
};

/** flam3 var66 one dimension up through the planar radius, bound to its own
 * weight; returned without it. */
export function loonieVariationFn4(weight: number): VariationFn4 {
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
export function scryVariationFn4(weight: number): VariationFn4 {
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
export function cellVariationFn4(p: CellParams): VariationFn4 {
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
export function escherVariationFn4(p: EscherParams): VariationFn4 {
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
export function modulusVariationFn4(p: ModulusParams): VariationFn4 {
  const { x: mx, y: my } = p;
  return (x, y, z, w) => [modulusAxis(x, mx), modulusAxis(y, my), z, w];
}

/** flam3 var75: each coordinate pushed off its axis by its offset. */
export function splitsVariationFn4(p: SplitsParams): VariationFn4 {
  const { x: sx, y: sy } = p;
  return (x, y, z, w) => [
    x >= 0 ? x + sx : x - sx,
    y >= 0 ? y + sy : y - sy,
    z,
    w,
  ];
}

/** flam3 var76: stripes narrowed by space and bent by warp. */
export function stripesVariationFn4(p: StripesParams): VariationFn4 {
  const { space, warp } = p;
  return (x, y, z, w) => {
    const roundx = Math.floor(x + 0.5);
    const offsetx = x - roundx;
    return [offsetx * (1 - space) + roundx, y + offsetx * offsetx * warp, z, w];
  };
}

/** flam3 var80 through the planar radius, bound to its own weight and
 * returned without it; the circle r = weight is planar zero. */
export function whorlVariationFn4(
  p: WhorlParams,
  weight: number,
): VariationFn4 {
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
export function fluxVariationFn4(p: FluxParams, weight: number): VariationFn4 {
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
export function cpowVariationFn4(p: CpowParams): VariationFn4 {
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
export function curveVariationFn4(p: CurveParams): VariationFn4 {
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
export function lazysusanVariationFn4(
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
export function oscilloscopeVariationFn4(p: OscilloscopeParams): VariationFn4 {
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
export function popcorn2VariationFn4(p: Popcorn2Params): VariationFn4 {
  const { x: px, y: py, c } = p;
  return (x, y, z, w) => [
    x + px * Math.sin(Math.tan(y * c)),
    y + py * Math.sin(Math.tan(x * c)),
    z,
    w,
  ];
}

/** flam3 var73 (separation); see `separationVariationFn`. */
export function separationVariationFn4(p: SeparationParams): VariationFn4 {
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
export function wedgeVariationFn4(p: WedgeParams): VariationFn4 {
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
export function wedgeJuliaVariationFn4(p: WedgeJuliaParams): VariationFn4 {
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
export function augerVariationFn4(p: AugerParams): VariationFn4 {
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
export function mobiusVariationFn4(p: MobiusParams): VariationFn4 {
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

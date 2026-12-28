/** flam3's 2D affine `coefs`/`post` reading, and its exact decomposition onto
 * a `Transform`'s rotation, scale and in-plane shear. */
import { rotationMatrixXYZ } from "../fractal/affine";
import type { SymmetryPlane } from "../fractal/types";
import { fmt } from "./flame-file-xml";

/** Below this first-column length the QR decomposition treats the column as
 * zero: `persist.ts` rounds to 4 decimals, so finer structure cannot survive
 * the encode anyway. */
const DEGENERATE_COLUMN = 1e-4;

/**
 * A 2D affine map in flam3's own reading of `coefs="a b c d e f"`:
 * `x' = a·x + c·y + e`, `y' = b·x + d·y + f`.
 */
export interface Coefs2D {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

export const IDENTITY_COEFS: Coefs2D = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

/** Parse a 6-number attribute (`coefs`/`post`) or `null` when malformed. */
export function parseCoefs(raw: string): Coefs2D | null {
  const parts = raw.trim().split(/\s+/).map(Number.parseFloat);
  if (parts.length !== 6 || parts.some((n) => !Number.isFinite(n))) {
    return null;
  }
  const [a, b, c, d, e, f] = parts;
  return { a, b, c, d, e, f };
}

/** Compose two {@link Coefs2D} as maps: `first`, then `second` — i.e.
 * `second(first(p))`. Used to fold a `post` matrix onto a purely affine
 * xform, where the composition is exact. */
export function composeCoefs(second: Coefs2D, first: Coefs2D): Coefs2D {
  // Linear blocks (row-major [[a, c], [b, d]]): S·F.
  return {
    a: second.a * first.a + second.c * first.b,
    b: second.b * first.a + second.d * first.b,
    c: second.a * first.c + second.c * first.d,
    d: second.b * first.c + second.d * first.d,
    e: second.a * first.e + second.c * first.f + second.e,
    f: second.b * first.e + second.d * first.f + second.f,
  };
}

export function isIdentityCoefs(m: Coefs2D): boolean {
  return (
    m.a === 1 && m.b === 0 && m.c === 0 && m.d === 1 && m.e === 0 && m.f === 0
  );
}

/**
 * QR-decompose a {@link Coefs2D} onto our `Transform` parameterization:
 * `M = R(θ)·diag(sx, sy)·U(k)` with `U` the unit upper-triangular in-plane
 * shear — exactly what `composeAffine` re-composes for a
 * `rotation [0, 0, θ] / scale [sx, sy, ·] / shear [k, 0, 0]` transform, so
 * the import is exact (up to `persist.ts`'s 4-decimal rounding).
 *
 * Degenerate first column (`|col0| < DEGENERATE_COLUMN`): the shear carries
 * no information (`k·sx ≈ 0`), so θ is taken from the second column instead
 * — `R(θ)·diag(0, sy)` spans every rank-≤1 matrix with a zero first column
 * exactly.
 */
export function decomposeCoefs(m: Coefs2D): {
  rotation: number;
  scaleX: number;
  scaleY: number;
  shear: number;
} {
  const colLen = Math.hypot(m.a, m.b);
  if (colLen < DEGENERATE_COLUMN) {
    return {
      rotation: m.c === 0 && m.d === 0 ? 0 : Math.atan2(-m.c, m.d),
      scaleX: 0,
      scaleY: Math.hypot(m.c, m.d),
      shear: 0,
    };
  }
  const rotation = Math.atan2(m.b, m.a);
  const det = m.a * m.d - m.b * m.c;
  return {
    rotation,
    scaleX: colLen,
    scaleY: det / colLen,
    shear: (m.a * m.c + m.b * m.d) / (colLen * colLen),
  };
}

/** Multiply two row-major 3x3 matrices: `A·B`. */
export function mul3(a: number[], b: number[]): number[] {
  const out = new Array<number>(9);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      out[r * 3 + c] =
        a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
    }
  }
  return out;
}

/** The rotation matrix of one kaleidoscope copy (`chaos-game.ts`'s
 * `symmetryRotation`, reproduced via the same one-angle Euler call — the same
 * plane → Euler mapping the axis → plane migration pins there). Throws on a
 * `w`-plane: a 4D kaleidoscope has no 3x3, and this exporter writes a flat 2D
 * shadow. */
export function symmetryRotation(
  plane: SymmetryPlane,
  angle: number,
): number[] {
  switch (plane) {
    case "yz":
      return rotationMatrixXYZ(angle, 0, 0);
    case "xz":
      return rotationMatrixXYZ(0, angle, 0);
    case "xy":
      return rotationMatrixXYZ(0, 0, angle);
    default:
      throw new Error(`symmetryRotation: "${plane}" mixes w and has no 3x3`);
  }
}

/** The composed affine of one transform, reduced to flam3's 2D reading:
 * linear block columns from the row-major 3x3's XY block. */
export function affineToCoefs(m: number[], t: readonly number[]): Coefs2D {
  return { a: m[0], b: m[3], c: m[1], d: m[4], e: t[0], f: t[1] };
}

export function coefsAttr(m: Coefs2D): string {
  return `${fmt(m.a)} ${fmt(m.b)} ${fmt(m.c)} ${fmt(m.d)} ${fmt(m.e)} ${fmt(m.f)}`;
}

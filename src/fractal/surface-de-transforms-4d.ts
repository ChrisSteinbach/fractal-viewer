import { composeAffine4, multiply4x4 } from "./affine4";
import type { Affine4 } from "./affine4";
import { pureFoldVariation } from "./surface-de-transforms";
import type { MapSigmas } from "./surface-de-transforms";
import type { Transform, Transform4, Variation, Vec4 } from "./types";
import {
  activeExactFlam3VariationTypes,
  resolveFoldRadii,
  sphereFoldLipschitz,
} from "./variations";
import { clamp } from "./vec";

/**
 * What 4D Surface reads off a document's maps before preparing anything:
 * the Jacobi singular values with and without the post stage, the 4x4
 * inverse and transpose, the pure fold applied to a point, and the
 * variation classification. The 3D twin is `surface-de-transforms.ts`.
 *
 * "The module doc" in a comment here is the header of `surface-de-4d.ts`.
 */

/** Fixed sweep order for {@link singularValues4}'s cyclic Jacobi: the six
 * off-diagonal pairs of a symmetric 4x4, visited in the same order every
 * call — what makes the eigen-solve deterministic, unlike the "largest
 * pivot first" classical Jacobi variant. */
const JACOBI_PAIRS: readonly (readonly [number, number])[] = [
  [0, 1],
  [0, 2],
  [0, 3],
  [1, 2],
  [1, 3],
  [2, 3],
];

/** Sweep cap for {@link singularValues4} — generous headroom over the
 * handful of sweeps a well-conditioned 4x4 typically needs to converge. */
const JACOBI_MAX_SWEEPS = 32;

/**
 * Zero the `(p, q)` off-diagonal entry of symmetric `a` (a row-major 4x4, 16
 * entries) with a Jacobi rotation, updating `a` in place. The standard
 * classical Jacobi eigenvalue step (Golub & Van Loan): `tau` measures how
 * lopsided the 2x2 sub-block `[[a_pp, a_pq], [a_pq, a_qq]]` already is, `t`
 * is the rotation's tangent chosen to exactly cancel `a_pq` (the smaller
 * root of its defining quadratic, for numerical stability), and `c`/`s` are
 * its cosine/sine. A no-op when `a_pq` is already exactly 0 — the common
 * case once a matrix is mostly diagonalized, and always true for the
 * untouched w-block of a 3D map's block-diagonal 4D lift (see the test
 * suite's cross-check against `singularValues3`).
 */
function zeroJacobiPair(a: number[], p: number, q: number): void {
  const apq = a[p * 4 + q];
  if (apq === 0) return;
  const app = a[p * 4 + p];
  const aqq = a[q * 4 + q];
  const tau = (aqq - app) / (2 * apq);
  const t =
    tau === 0 ? 1 : Math.sign(tau) / (Math.abs(tau) + Math.sqrt(1 + tau * tau));
  const c = 1 / Math.sqrt(1 + t * t);
  const s = t * c;

  // Full similarity update: every OTHER row r mixes its (p, q) entries by
  // (c, s); writing both a[r][p]/a[p][r] (and the q twin) together keeps A
  // symmetric throughout.
  for (let r = 0; r < 4; r++) {
    if (r === p || r === q) continue;
    const arp = a[r * 4 + p];
    const arq = a[r * 4 + q];
    const rotP = c * arp - s * arq;
    const rotQ = s * arp + c * arq;
    a[r * 4 + p] = rotP;
    a[p * 4 + r] = rotP;
    a[r * 4 + q] = rotQ;
    a[q * 4 + r] = rotQ;
  }
  a[p * 4 + p] = app - t * apq;
  a[q * 4 + q] = aqq + t * apq;
  a[p * 4 + q] = 0;
  a[q * 4 + p] = 0;
}

/** Frobenius norm of `a`'s six off-diagonal entries (each counted twice, for
 * its mirrored symmetric partner) — {@link singularValues4}'s convergence
 * signal: near 0 once every {@link JACOBI_PAIRS} rotation has become a
 * no-op. */
function offDiagonalNorm(a: number[]): number {
  let sumSq = 0;
  for (const [p, q] of JACOBI_PAIRS) {
    const v = a[p * 4 + q];
    sumSq += 2 * v * v;
  }
  return Math.sqrt(sumSq);
}

/**
 * Cyclic-Jacobi singular values of a row-major 4x4 `m`: the square roots of
 * the extreme eigenvalues of the symmetric `A = M^T M`, found by repeatedly
 * sweeping {@link JACOBI_PAIRS} in the same fixed order and zeroing each
 * with {@link zeroJacobiPair}, until the off-diagonal energy is negligible
 * (or {@link JACOBI_MAX_SWEEPS} sweeps run out) — see the module doc for why
 * a 4x4 needs this where 3D's `singularValues3` has a closed form.
 * Deterministic: the sweep order never depends on the data, so a given
 * matrix always converges to bit-identical output.
 */
export function singularValues4(m: number[]): MapSigmas {
  // A = M^T M: a[i*4+j] = sum_k m[k*4+i] * m[k*4+j] (M^T's row i is M's
  // column i).
  const a = new Array<number>(16);
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 4; j++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += m[k * 4 + i] * m[k * 4 + j];
      a[i * 4 + j] = sum;
    }
  }

  // Trace is invariant under every rotation below (each is an orthogonal
  // similarity transform), so the convergence tolerance can be fixed once,
  // up front, rather than recomputed per sweep.
  const traceMag = Math.abs(a[0] + a[5] + a[10] + a[15]);
  const tolerance = 1e-14 * (1 + traceMag);

  for (let sweep = 0; sweep < JACOBI_MAX_SWEEPS; sweep++) {
    for (const [p, q] of JACOBI_PAIRS) zeroJacobiPair(a, p, q);
    if (offDiagonalNorm(a) <= tolerance) break;
  }

  const e0 = a[0];
  const e1 = a[5];
  const e2 = a[10];
  const e3 = a[15];
  const minEig = Math.min(e0, e1, e2, e3);
  const maxEig = Math.max(e0, e1, e2, e3);
  return {
    min: Math.sqrt(Math.max(0, minEig)),
    max: Math.sqrt(Math.max(0, maxEig)),
  };
}

/**
 * Singular values of a lifted transform's 4x4 linear part. Mirrors 3D's
 * `transformSigmas`: without shear, `M = R · diag(scale)` with `R`
 * orthogonal, so the singular values are exactly `|scale|`'s extremes — no
 * eigen-solve needed. With shear, `M` is no longer orthogonal-times-diagonal
 * and {@link singularValues4} on the fully composed matrix is the only way.
 *
 * A PRESENT POST-AFFINE (`Transform4.post4`) is priced through the
 * composite — the map's forward linear chain is `post4.m · M`, so the
 * sigmas come off `singularValues4` of the product (the `|scale|` fast
 * path is invalid once a post exists). One pricing, both dimensions: 3D's
 * `transformSigmas` makes the same move one dimension down, so a system
 * and its lift cannot disagree about what a post contracts.
 */
export function transformSigmas4(t: Transform4): MapSigmas {
  const stages = transformStageSigmas4(t);
  if (stages.post !== null) {
    return singularValues4(multiply4x4(t.post4!.m, composeAffine4(t).m));
  }
  return stages.base;
}

/** 4D twin of {@link transformStageSigmas}. */
export function transformStageSigmas4(t: Transform4): {
  base: MapSigmas;
  post: MapSigmas | null;
} {
  const { post4, shear } = t;
  const sheared =
    shear !== undefined &&
    ((shear.xy ?? 0) !== 0 ||
      (shear.xz ?? 0) !== 0 ||
      (shear.yz ?? 0) !== 0 ||
      (shear.xw ?? 0) !== 0 ||
      (shear.yw ?? 0) !== 0 ||
      (shear.zw ?? 0) !== 0);
  const scales = t.scale.map(Math.abs);
  const base = !sheared
    ? {
        min: Math.min(...scales),
        max: Math.max(...scales),
      }
    : singularValues4(composeAffine4(t).m);
  return {
    base,
    post:
      post4 !== undefined && !isIdentityAffine4(post4)
        ? singularValues4(post4.m)
        : null,
  };
}

/** 4D twin of {@link transformSeparatedSigmas}. */
export function transformSeparatedSigmas4(t: Transform4): MapSigmas {
  const stages = transformStageSigmas4(t);
  return stages.post === null
    ? stages.base
    : {
        min: stages.post.min * stages.base.min,
        max: stages.post.max * stages.base.max,
      };
}

/** The 4D identity-post test — `affine.ts`'s `isIdentityAffine` one
 * dimension up (exact 16-entry identity, zero translation), so an
 * identity-shaped `post4` prices and packs exactly as absence. */
export function isIdentityAffine4(a: Affine4): boolean {
  const { m, t } = a;
  return (
    m.length === 16 &&
    m[0] === 1 &&
    m[1] === 0 &&
    m[2] === 0 &&
    m[3] === 0 &&
    m[4] === 0 &&
    m[5] === 1 &&
    m[6] === 0 &&
    m[7] === 0 &&
    m[8] === 0 &&
    m[9] === 0 &&
    m[10] === 1 &&
    m[11] === 0 &&
    m[12] === 0 &&
    m[13] === 0 &&
    m[14] === 0 &&
    m[15] === 1 &&
    t[0] === 0 &&
    t[1] === 0 &&
    t[2] === 0 &&
    t[3] === 0
  );
}

/** Mirrors `composeVariations`' active filter exactly (copied from
 * `surface-de.ts`, which cannot export a private helper): a variation entry
 * only warps space when its weight is finite and nonzero. `Transform` and
 * `Transform4` share the exact same `variations?: Variation[]` shape, but
 * this is only ever called on the INPUT `Transform`s here (never the lifted
 * `Transform4`s) — reasons are reported against what the caller authored,
 * mirroring 3D's `analyzeSurfaceSystem`. */
export function hasActiveVariations(t: Transform): boolean {
  return (
    t.variations?.some((v) => Number.isFinite(v.weight) && v.weight !== 0) ??
    false
  );
}

/** `transform.weight ?? 1 > 0` — copied from `surface-de.ts` for the same
 * reason as {@link hasActiveVariations}. */
export function isActive(t: Transform): boolean {
  return (t.weight ?? 1) > 0;
}

/** The named clause for a variation list the 4D fold-branch sweep cannot
 * decompose: when the list carries an exact flam3 warp, name it — 3D's
 * `exactFlam3Refusal` one dimension up, same helper, same wording up
 * to the dimension. Returned rather than pushed so the caller appends it to
 * ITS OWN reasons array; `null` when no such warp is active. */
export function exactFlam3Refusal4(label: string, t: Transform): string | null {
  const types = activeExactFlam3VariationTypes(t.variations);
  if (types.length === 0) return null;
  const plural = types.length > 1 ? "s" : "";
  return (
    `${label} uses the variation${plural} ${types.join(", ")}, ` +
    `which the 4D fold descent has no branch for`
  );
}

/** Forward Lipschitz bound of a pure-fold variation, weight folded in —
 * copied from `surface-de.ts`. The constants are dimension-free: a boxfold
 * branch is a reflection isometry per axis (L = 1) in any dimension at any
 * `boxLimit`, and the spherefold's magnification `fR²/mR²`
 * ({@link sphereFoldLipschitz}) is the same radial statement whatever the
 * ambient dimension — so the fold's own radii move the contraction gate
 * with them exactly as in 3D. */
export function foldLipschitz(v: Variation): number {
  return (
    Math.abs(v.weight) *
    (v.type === "boxfold" ? 1 : sphereFoldLipschitz(resolveFoldRadii(v)))
  );
}

/** Forward value of an admitted pure fold, including its authored weight. */
export function applyPureFold4(
  fold: Variation,
  x: number,
  y: number,
  z: number,
  w: number,
): Vec4 {
  const radii = resolveFoldRadii(fold);
  const wall = radii.boxLimit;
  const axis = (value: number) => 2 * clamp(value, -wall, wall) - value;
  let fx = x;
  let fy = y;
  let fz = z;
  let fw = w;
  if (fold.type === "boxfold" || fold.type === "mandelbox") {
    fx = axis(fx);
    fy = axis(fy);
    fz = axis(fz);
    fw = axis(fw);
  }
  if (fold.type === "spherefold" || fold.type === "mandelbox") {
    const minR2 = radii.minRadius * radii.minRadius;
    const fixedR2 = radii.fixedRadius * radii.fixedRadius;
    const factor =
      fixedR2 / clamp(fx * fx + fy * fy + fz * fz + fw * fw, minR2, fixedR2);
    fx *= factor;
    fy *= factor;
    fz *= factor;
    fw *= factor;
  }
  return [
    fold.weight * fx,
    fold.weight * fy,
    fold.weight * fz,
    fold.weight * fw,
  ];
}

/** True when the DOCUMENT is fold-shaped for a 4D surface session — any
 * ACTIVE pure-fold base map or a pure-fold final — WITHOUT building the DE
 * at all: the eligibility gate consults this per edit, and a
 * fold-shaped 4D system renders ONLY on the WebGPU compute path (the
 * fragment 4D tracer carries no fold GLSL — deliberately: the 3D fold GLSL
 * already sits at Mesa's link cliff, and a 243-branch 4D body there would
 * be unshippable), so the gate refuses it with a disclosure when compute
 * is unavailable rather than letting a fold-blind tracer render the wrong
 * object. Derived from transforms, never stored — the house predicate
 * discipline. */
export function systemFoldShaped4(
  transforms: Transform[],
  finalTransform: Transform | null,
): boolean {
  return (
    transforms.some((t) => isActive(t) && pureFoldVariation(t) !== null) ||
    (finalTransform !== null && pureFoldVariation(finalTransform) !== null)
  );
}

/**
 * Row-major 4x4 inverse via Gauss-Jordan elimination with partial pivoting
 * on an augmented `[M | I]` copy. Unlike 3D's `inverse3` (a closed-form
 * adjugate/determinant formula — cheap at 3x3, unwieldy at 4x4: the adjugate
 * of a 4x4 needs sixteen 3x3 cofactor determinants), Gauss-Jordan is the
 * practical choice one dimension up. Deterministic (fixed pivot-selection
 * rule, no randomness); the eligibility gate ({@link analyzeSurfaceSystem4})
 * guarantees every map this is called on has `sigma_min >=
 * NEAR_SINGULAR_SIGMA`, so the pivots this function selects are always well
 * clear of 0.
 */
export function inverse4(m: number[]): number[] {
  // Augmented rows [M | I], mutated in place by the elimination below.
  const rows: number[][] = [];
  for (let r = 0; r < 4; r++) {
    const row = new Array<number>(8).fill(0);
    for (let c = 0; c < 4; c++) row[c] = m[r * 4 + c];
    row[4 + r] = 1;
    rows.push(row);
  }

  for (let col = 0; col < 4; col++) {
    // Partial pivot: swap in whichever remaining row has the largest
    // magnitude in this column, for numerical stability.
    let pivotRow = col;
    let pivotMag = Math.abs(rows[col][col]);
    for (let r = col + 1; r < 4; r++) {
      const mag = Math.abs(rows[r][col]);
      if (mag > pivotMag) {
        pivotMag = mag;
        pivotRow = r;
      }
    }
    if (pivotRow !== col) {
      const swap = rows[col];
      rows[col] = rows[pivotRow];
      rows[pivotRow] = swap;
    }

    const invPivot = 1 / rows[col][col];
    for (let c = 0; c < 8; c++) rows[col][c] *= invPivot;
    for (let r = 0; r < 4; r++) {
      if (r === col) continue;
      const factor = rows[r][col];
      if (factor === 0) continue;
      for (let c = 0; c < 8; c++) rows[r][c] -= factor * rows[col][c];
    }
  }

  const inv = new Array<number>(16);
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) inv[r * 4 + c] = rows[r][4 + c];
  }
  return inv;
}

/** Row-major 4x4 transpose — for an orthogonal matrix (every kaleidoscope
 * generator) this is the exact inverse, bit-derived from the same entries. */
export function transpose4(m: number[]): number[] {
  // prettier-ignore
  return [
    m[0], m[4], m[8], m[12],
    m[1], m[5], m[9], m[13],
    m[2], m[6], m[10], m[14],
    m[3], m[7], m[11], m[15],
  ];
}

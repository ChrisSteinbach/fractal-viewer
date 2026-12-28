import {
  condensationHasFutureDepth,
  condensationTerm4,
} from "./condensation-de";
import { SHAPE_MARCH_SAFETY, shapeSdf } from "./shapes";
import { SURFACE_CHAOS_WILDCARD, surfaceChaosAllows } from "./surface-de-query";
import {
  SURFACE_FOLD_BOXFOLD,
  SURFACE_FOLD_NONE,
  SURFACE_FOLD_SPHEREFOLD,
} from "./surface-de-state";
import type { SurfaceFoldKind } from "./surface-de-state";
import type { SurfaceDE4, SurfaceDE4Map } from "./surface-de-state-4d";
import type { Vec4 } from "./types";
import { clamp } from "./vec";

/**
 * The small rules and the point arithmetic every 4D descent kernel asks
 * while it walks: fold branch counts, the backward sector step, the
 * post inverse applied to a point and its slab half-extent, the segment
 * radius and the condensation terms. The 3D twin is
 * `surface-de-query.ts`.
 *
 * "The module doc" in a comment here is the header of `surface-de-4d.ts`.
 */

/** Fold-branch fan per map application — 3D's `foldBranchCount` ONE
 * DIMENSION UP: the boxfold folds four axes, so its per-axis three-way
 * preimage choice fans 3^4 = 81 (3D: 27), the spherefold stays 3 (its
 * branches are radial — outer identity / inner ×4 / mid inversion — and
 * radial structure is dimension-free), and the mandelbox chains the two
 * into 3 · 81 = 243 (encoded `b = boxIndex + 81 · sphereIndex`, the 3D
 * `b = boxIndex + 27 · sphereIndex` convention re-based). */
export function foldBranchCount4(kind: SurfaceFoldKind): number {
  return kind === SURFACE_FOLD_NONE
    ? 1
    : kind === SURFACE_FOLD_BOXFOLD
      ? 81
      : kind === SURFACE_FOLD_SPHEREFOLD
        ? 3
        : 243;
}

/** True when any base map carries a fold — the 4D twin of `deHasFolds`,
 * and the routing key that sends a system to `descendFold4` (the frontier
 * body) instead of the unrolled affine ladder. */
export function deHasFolds4(de: SurfaceDE4): boolean {
  return de.maps.some((m) => m.foldKind !== SURFACE_FOLD_NONE);
}

/**
 * One sector step of the kaleidoscope sweep: turn `(x, y, z, w)`
 * BACKWARD by one sector — multiply by {@link SurfaceSymmetry4.stepBack} —
 * writing into `out` so the descent's hot loop never allocates. The 4D twin
 * of `surface-de.ts`'s `stepSector`, except the step is one whole matrix
 * (a double rotation has two angles; see the stepBack doc), so the three
 * per-plane branches collapse into one branchless multiply. A slab query's
 * half-extent takes the same multiply via {@link applyLinear4} at the call
 * sites — an isometry maps segments to segments.
 */
export function stepSector4(
  back: number[],
  x: number,
  y: number,
  z: number,
  w: number,
  out: number[],
): void {
  out[0] = back[0] * x + back[1] * y + back[2] * z + back[3] * w;
  out[1] = back[4] * x + back[5] * y + back[6] * z + back[7] * w;
  out[2] = back[8] * x + back[9] * y + back[10] * z + back[11] * w;
  out[3] = back[12] * x + back[13] * y + back[14] * z + back[15] * w;
}

/**
 * Distance from the ORIGIN to the segment `{q + s·e : s ∈ [-1, 1]}` — the
 * slab query's stand-in for `|q|` at every radius, escape test and ball
 * certificate the descent computes (see the module doc's SLAB
 * QUERIES section). `s` is the segment's own parameter at closest approach:
 * the unconstrained minimizer of `|q + s·e|²` is `-dot(q, e) / dot(e, e)`,
 * and clamping it to the segment's ends turns the infinite LINE's distance
 * (which undershoots, and by more than the slab justifies) into the
 * segment's exact one.
 *
 * At `e = 0` this returns `|q|` bit for bit — `ee = 0` takes the guarded
 * `s = 0` branch and `q + 0·e` is `q` exactly — which is what lets the whole
 * thickness feature ship defaulting to `h = 0` with the zero-thickness path
 * unchanged value for value.
 *
 * OVERFLOW TAIL (the GLSL mirror's, not this one's). `chainScale · |e| <= h`
 * bounds the extent at every level (module doc), and `ee` is `|e|²`, so `ee`
 * only overflows f32 once `|e|` passes that ceiling's square root, ~1.8e19 —
 * which takes a `chainScale` below `h / 1.8e19`, sixteen orders of magnitude
 * under `DEPTH_RESOLUTION`, where certificates are numerically dead. There
 * `ee` saturates to Infinity, `s` divides to 0, and this degrades to `|q|`:
 * an overshoot of a term already indistinguishable from zero. f64 (here)
 * never reaches it.
 */
export function segmentRadius(
  qx: number,
  qy: number,
  qz: number,
  qw: number,
  e: Float64Array,
): number {
  const ee = e[0] * e[0] + e[1] * e[1] + e[2] * e[2] + e[3] * e[3];
  const s =
    ee > 0
      ? clamp(-(qx * e[0] + qy * e[1] + qz * e[2] + qw * e[3]) / ee, -1, 1)
      : 0;
  const dx = qx + s * e[0];
  const dy = qy + s * e[1];
  const dz = qz + s * e[2];
  const dw = qw + s * e[3];
  return Math.sqrt(dx * dx + dy * dy + dz * dz + dw * dw);
}

/**
 * The UN-POST stage shared by every 4D descent loop — the map's own
 * post-affine inverse ({@link SurfaceDE4Map.postInvM}, null-skipped)
 * applied to the swept chain point, and its LINEAR part to a slab
 * half-extent (a translation slides a segment's centre, never its extent).
 * The sector sweep carries the copy dependence (Rot_kᵀ), so this factor is
 * per-MAP; `null` maps skip with the point untouched, byte-identically.
 * Writes the un-posted point into {@link UNPOST4} (module-scope scratch —
 * single-threaded by construction, like every descent scratch here) and
 * the un-posted extent into UNPOST_EXT4 when given.
 */
export const UNPOST4 = new Float64Array(4);

export const UNPOST_EXT4 = new Float64Array(4);

export function unpostPoint4(
  map: SurfaceDE4Map,
  x: number,
  y: number,
  z: number,
  w: number,
  ext: Float64Array | null,
): void {
  const pm = map.postInvM!;
  const pt = map.postInvT!;
  UNPOST4[0] = pm[0] * x + pm[1] * y + pm[2] * z + pm[3] * w + pt[0];
  UNPOST4[1] = pm[4] * x + pm[5] * y + pm[6] * z + pm[7] * w + pt[1];
  UNPOST4[2] = pm[8] * x + pm[9] * y + pm[10] * z + pm[11] * w + pt[2];
  UNPOST4[3] = pm[12] * x + pm[13] * y + pm[14] * z + pm[15] * w + pt[3];
  if (ext !== null) applyLinear4(pm, ext, UNPOST_EXT4);
}

/**
 * `dst = M · src` for a row-major 4x4 — the LINEAR part of an affine map,
 * which is all a segment's half-extent ever sees: a translation slides the
 * segment's centre and leaves its extent alone. Alias-safe (`src === dst` is
 * fine), since every component is read before any is written.
 */
export function applyLinear4(
  m: number[],
  src: Float64Array,
  dst: Float64Array,
): void {
  const x = src[0];
  const y = src[1];
  const z = src[2];
  const w = src[3];
  dst[0] = m[0] * x + m[1] * y + m[2] * z + m[3] * w;
  dst[1] = m[4] * x + m[5] * y + m[6] * z + m[7] * w;
  dst[2] = m[8] * x + m[9] * y + m[10] * z + m[11] * w;
  dst[3] = m[12] * x + m[13] * y + m[14] * z + m[15] * w;
}

/**
 * True when `halfExtent` describes a real slab rather than the point query.
 * Both estimators hoist this once and gate every extent PROPAGATION on it —
 * the arithmetic would collapse correctly anyway (a zero extent stays zero
 * through any linear map), so the flag buys only the work, never the values.
 * It mirrors the GLSL's `uSliceHalfW > 0.0`, which is dynamically uniform
 * across a draw and therefore free.
 */
export function isSegment(halfExtent: Vec4 | null): halfExtent is Vec4 {
  return (
    halfExtent !== null &&
    (halfExtent[0] !== 0 ||
      halfExtent[1] !== 0 ||
      halfExtent[2] !== 0 ||
      halfExtent[3] !== 0)
  );
}

export function scheduledCondensationTerm4(
  de: SurfaceDE4,
  depth: number,
  scale: number,
  x: number,
  y: number,
  z: number,
  w: number,
  currentState = SURFACE_CHAOS_WILDCARD,
): number {
  if (!de.condensation) return Infinity;
  const aDepth = depth - (de.schedule?.depth ?? 0);
  if (aDepth < 0) return Infinity;
  // The A root carries the wildcard, so word depth 0, where a hidden emitter
  // is skipped, always takes this branch.
  if (!de.chaos || currentState === SURFACE_CHAOS_WILDCARD) {
    return condensationTerm4(de.condensation, aDepth, scale, x, y, z, w);
  }
  const band = de.condensation.depthBand;
  if (aDepth < band.minDepth || aDepth > band.maxDepth) return Infinity;
  let best = Infinity;
  for (let i = 0; i < de.condensation.emitters.length; i++) {
    const state = de.chaos.emitterStateIndices[i];
    if (!surfaceChaosAllows(de.chaos, currentState, state)) continue;
    const emitter = de.condensation.emitters[i];
    const m = emitter.invM;
    const t = emitter.invT;
    const qx = m[0] * x + m[1] * y + m[2] * z + m[3] * w + t[0];
    const qy = m[4] * x + m[5] * y + m[6] * z + m[7] * w + t[1];
    const qz = m[8] * x + m[9] * y + m[10] * z + m[11] * w + t[2];
    const qw = m[12] * x + m[13] * y + m[14] * z + m[15] * w + t[3];
    const sd = shapeSdf(emitter.shape, qx, qy, qz);
    const value = emitter.sigmaMin * Math.hypot(Math.max(sd, 0), qw);
    if (value < best) best = value;
  }
  return scale * SHAPE_MARCH_SAFETY * best;
}

export function scheduledCondensationHasFutureDepth4(
  de: SurfaceDE4,
  nextDepth: number,
): boolean {
  if (!de.condensation) return false;
  const aDepth = nextDepth - (de.schedule?.depth ?? 0);
  return (
    aDepth < 0 ||
    (de.maps.length > 0 &&
      condensationHasFutureDepth(de.condensation.depthBand, aDepth))
  );
}

/** The descent's return value for a running min: the folded terms' min
 * floored by the depth-0 sphere bound, then un-scaled by the final lens.
 * {@link estimateDistance4Refined}'s tail and each of its cutoff exits land
 * here, so an early exit cannot drift from the full result it stands in for.
 * A private copy of the 3D twin's helper, like `isActive` above. */
export function descentValue(
  best: number,
  sphereBound: number,
  finalScale: number,
): number {
  let d = best;
  if (sphereBound > d) d = sphereBound;
  return d * finalScale;
}

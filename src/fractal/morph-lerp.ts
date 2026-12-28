import type { Vec3 } from "./types";

/**
 * The interpolation primitives every part of a morph uses: the endpoint-exact
 * scalar and vector lerps, the nearest-turn rule and the absent-means-fallback
 * lerps. `morph.ts` re-exports `nearestAngle`.
 */

/** The three w-mixing planes shared by {@link WExtension}'s `rotation` and
 * `shear` sub-objects (both `Pick<Rotation4 | Shear4, "xw" | "yw" | "zw">`,
 * structurally identical) — one shape lets {@link lerpWPlanes} serve both. */
type WPlanes = { xw?: number; yw?: number; zw?: number };

export const ZERO_VEC3: Vec3 = [0, 0, 0];

const TWO_PI = Math.PI * 2;

/** `a + (b - a) * t`, not `(1 - t) * a + t * b`: when `a === b` this form
 * returns that value EXACTLY (`x + 0 * t === x`), which the surplus-map
 * padding and flat-pair geometry pinning both rely on to stay bit-exact
 * across the whole morph. */
export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Shift `angle` by a multiple of `period` (default 2π) so it lands within
 * half a period of `reference` — the nearest representative of the same
 * rotation, so a component never lerps the "long way around" (350° -> 10°
 * turns +20° through 360°, not -340°). Exported as the one nearest-turn
 * rule: the Surface look morph turns its light azimuth (period 360°) and
 * the pentagrid floor's phases (period 1) and rotation (period 72°) by it. */
export function nearestAngle(
  reference: number,
  angle: number,
  period: number = TWO_PI,
): number {
  const half = period / 2;
  let delta = (angle - reference) % period;
  if (delta > half) delta -= period;
  if (delta < -half) delta += period;
  return reference + delta;
}

export function lerpVec3(a: Vec3, b: Vec3, t: number): Vec3 {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

/** Euler-XYZ rotation lerp: each component goes through {@link nearestAngle}
 * before the numeric lerp, so the turn is always the short way around. */
export function lerpRotation(a: Vec3, b: Vec3, t: number): Vec3 {
  return [
    lerp(a[0], nearestAngle(a[0], b[0]), t),
    lerp(a[1], nearestAngle(a[1], b[1]), t),
    lerp(a[2], nearestAngle(a[2], b[2]), t),
  ];
}

/** Absent-means-`fallback` scalar lerp, shared by every optional numeric
 * field (`weight`, `colorSpeed`, `w.position`, each w-mixing plane) — plus
 * `colorIndex`, whose `fallback` is `derivedColorIndex(i, n)`
 * rather than a constant (see {@link lerpTransforms}): absent on both sides
 * stays absent, otherwise both sides resolve through `fallback` and lerp. */
export function lerpOptional(
  a: number | undefined,
  b: number | undefined,
  fallback: number,
  t: number,
): number | undefined {
  if (a === undefined && b === undefined) return undefined;
  return lerp(a ?? fallback, b ?? fallback, t);
}

/** {@link lerpOptional}'s Vec3 shape, for `Transform.shear` (absent ⇒
 * `[0,0,0]`). */
export function lerpOptionalVec3(
  a: Vec3 | undefined,
  b: Vec3 | undefined,
  t: number,
): Vec3 | undefined {
  if (a === undefined && b === undefined) return undefined;
  return lerpVec3(a ?? ZERO_VEC3, b ?? ZERO_VEC3, t);
}

/** {@link WExtension.rotation}/`.shear`'s shared shape: each plane absent ⇒
 * 0, emitted UNLESS absent on both sides, and the whole sub-object omitted
 * when nothing gets emitted. */
export function lerpWPlanes(
  a: WPlanes | undefined,
  b: WPlanes | undefined,
  t: number,
): WPlanes | undefined {
  const result: WPlanes = {};
  const xw = lerpOptional(a?.xw, b?.xw, 0, t);
  if (xw !== undefined) result.xw = xw;
  const yw = lerpOptional(a?.yw, b?.yw, 0, t);
  if (yw !== undefined) result.yw = yw;
  const zw = lerpOptional(a?.zw, b?.zw, 0, t);
  if (zw !== undefined) result.zw = zw;
  return Object.keys(result).length === 0 ? undefined : result;
}

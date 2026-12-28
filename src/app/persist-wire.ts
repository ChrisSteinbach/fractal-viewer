/** Number and vector rules every part of the scene wire shares. */

import type { Vec3 } from "../fractal/types";

/** Round to 4 decimal places to keep encoded URLs compact. */
export function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

/** Encode exactly three coordinates with the caller's geometry precision. */
export function encodeGeometryVec3(
  v: Vec3,
  geometryNumber: (value: number) => number = round4,
): Vec3 {
  return [geometryNumber(v[0]), geometryNumber(v[1]), geometryNumber(v[2])];
}

/** Narrow `v` to Vec3: exactly 3 finite numbers. */
export function isVec3(v: unknown): v is Vec3 {
  return (
    Array.isArray(v) &&
    v.length === 3 &&
    v.every(
      (n: unknown): n is number => typeof n === "number" && Number.isFinite(n),
    )
  );
}

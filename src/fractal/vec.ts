/** A 3-component vector: `[x, y, z]`. */
export type Vec3 = [number, number, number];

/** A 4-component vector: `[x, y, z, w]` (see `affine4.ts`). */
export type Vec4 = [number, number, number, number];

/** Clamp `value` into the closed interval `[min, max]`. */
export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** The same turn as an angle in `(-π, π]`, for one at most a full turn out. */
export function wrapAngle(angle: number): number {
  if (angle > Math.PI) return angle - 2 * Math.PI;
  if (angle <= -Math.PI) return angle + 2 * Math.PI;
  return angle;
}

/** Toward a light at this horizontal angle and height above the horizon, both
 * in degrees: a unit vector. */
export function lightFrom(azimuth: number, height: number): Vec3 {
  const az = (azimuth * Math.PI) / 180;
  const el = (height * Math.PI) / 180;
  return [
    Math.cos(el) * Math.cos(az),
    Math.sin(el),
    Math.cos(el) * Math.sin(az),
  ];
}

/** Return a shallow copy of a Vec3 tuple. */
export function clone3(v: Vec3): Vec3 {
  return [v[0], v[1], v[2]];
}

/**
 * Scale a normalised sRGB channel `[0, 1]` to an 8-bit integer `[0, 255]`.
 * Used when building CSS `rgb(…)` strings from Vec3 colour values.
 */
export function to255(channel: number): number {
  return Math.round(channel * 255);
}

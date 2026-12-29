/** A 3-component vector: `[x, y, z]`. */
export type Vec3 = [number, number, number];

/** A 4-component vector: `[x, y, z, w]` (see `affine4.ts`). */
export type Vec4 = [number, number, number, number];

/**
 * A 4x4 matrix, row-major and flattened: `m[0..3]` is row 0, `m[4..7]` row 1,
 * `m[8..11]` row 2, `m[12..15]` row 3 (`m[r * 4 + c]` is row `r`, column `c`).
 * Applying it to a point computes clip-space `(cx, cy, cz, cw) = m · (x, y,
 * z, 1)`. `accumulateFlame` expects the camera's combined `projection *
 * view` matrix, so `cw` is positive exactly when the point is in front of
 * the camera (standard OpenGL/Three.js clip space).
 *
 * Plain `number[]`, not Three.js's `Matrix4` (which stores column-major, the
 * transpose of this) — `src/fractal/` stays dependency-free, so the app
 * layer is responsible for extracting and transposing the camera matrix
 * (`Matrix4.clone().transpose().elements` does exactly that).
 */
export type Mat4 = number[];

/** Clamp `value` into the closed interval `[min, max]`. */
export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** `a + (b - a) * t`, not `(1 - t) * a + t * b`: when `a === b` this form
 * returns that value EXACTLY (`x + 0 * t === x`), which the surplus-map
 * padding and flat-pair geometry pinning both rely on to stay bit-exact
 * across the whole morph. */
export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Cubic ease with a clamped input: 0 at `x <= 0`, 1 at `x >= 1`, smooth
 * (zero slope at both ends) in between. Used to animate the camera tween's
 * progress ratio (`elapsed / CAMERA_TWEEN_MS`) in `camera-tween.ts`'s
 * `CameraTween.advance`.
 */
export function smoothstep(x: number): number {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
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

/** {@link lightFrom} brought to length 1 once more, as the renderers that march
 * have always had it. The second time can change the last bit, and their pictures
 * are compared byte for byte. The order of the arithmetic is that of Three.js's
 * `normalize`. */
export function lightDirection(azimuth: number, height: number): Vec3 {
  const [x, y, z] = lightFrom(azimuth, height);
  const by = 1 / Math.sqrt(x * x + y * y + z * z);
  return [x * by, y * by, z * by];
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

/**
 * THE CAMERA EXPOSURE: how a lit Surface picture's averaged light becomes
 * screen color once its rig carries an `exposure` (surface-lighting.ts).
 *
 * The classic last step CLIPS. Light brighter than white turns white and the
 * rest takes a 2.2 power, so opening up a dark room by turning its lamps up
 * burns out whatever stands beside them. This step multiplies the light by an
 * exposure and then follows a camera curve, whose highlights fade out
 * instead, paler as they brighten. It runs on the finished average, so it
 * costs no tracing and grows no tracer shader.
 *
 * ABSENT MEANS CLASSIC. A rig without the field resolves to null here, and
 * every caller then takes the encode it shipped with, byte for byte.
 *
 * THE CURVE is AgX, by Troy Sobotka (https://github.com/sobotka/AgX), in the
 * polynomial fit by Benjamin Wrensch. That fit is MIT licensed;
 * `scripts/collect-third-party-licenses.mjs` ships its notice. It takes
 * linear sRGB, and its result is already encoded for the screen: no gamma
 * step follows. Look and saturation are fixed, so exposure is the only
 * control.
 *
 * ONE DEFINITION, TWO LANGUAGES. {@link surfaceExposureGlsl} emits the shader
 * from the constants the CPU half reads. The live pane develops its light in
 * the present blit (surface-material-present.ts), where a moved slider is one uniform.
 * Captures develop theirs on the CPU, band by band, because a 4x export's
 * light would not fit in memory at once. `scripts/surface-exposure.verify.mjs`
 * holds the two together: a saved PNG has to match the pane.
 *
 * Both dimensions and both engines share this module. The averaged light
 * carries no trace of which of them made it.
 */
import type { Vec3 } from "../shape/vec";

/** The gamma both tracers encode their output with (`pow(lit, 1/2.2)` in
 * surface-material.ts and its WGSL mirror). Averaging samples has to undo it
 * before summing and reapply it after, or antialiased edges come out too
 * dark: the classic non-linear-average bug. */
export const SURFACE_OUTPUT_GAMMA = 2.2;

/** Decode table for that gamma, byte to linear light: a pass then costs one
 * lookup per channel instead of one `Math.pow` per channel per pixel. */
export const SURFACE_BYTE_TO_LIGHT = /* @__PURE__ */ (() => {
  const table = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    table[i] = Math.pow(i / 255, SURFACE_OUTPUT_GAMMA);
  }
  return table;
})();

/** A picture's linear light, 4 numbers a pixel: floats, or half floats just as
 * the GPU wrote them. */
export type SurfaceLight = Float32Array | Uint16Array;

/** What every half float is worth, made when first needed. */
let halves: Float32Array | null = null;
function halfValues(): Float32Array {
  if (halves) return halves;
  halves = new Float32Array(1 << 16);
  for (let i = 0; i < halves.length; i++) {
    const exponent = (i >> 10) & 31;
    const fraction = i & 1023;
    const size =
      exponent === 31
        ? fraction === 0
          ? Infinity
          : NaN
        : exponent === 0
          ? fraction * 2 ** -24
          : (1024 + fraction) * 2 ** (exponent - 25);
    halves[i] = i >> 15 === 0 ? size : -size;
  }
  return halves;
}

/** The same light as floats, to calculate with. */
export function surfaceLightFloats(light: SurfaceLight): Float32Array {
  if (light instanceof Float32Array) return light;
  const table = halfValues();
  const out = new Float32Array(light.length);
  for (let i = 0; i < light.length; i++) out[i] = table[light[i]];
  return out;
}

/** A resolved exposure: what the last step needs, whatever authored it. */
export interface SurfaceExposure {
  /** Multiplies the light: 2 to the authored stops. */
  gain: number;
  /** The camera curve's share against the classic clip. An authored exposure
   * is 1. A Timeline leg between a scene that has one and a scene that has
   * none passes through the values between ({@link surfaceExposureBlend}). */
  amount: number;
}

/** Stops the renderer accepts. The panel's own range is narrower. */
const STOPS_LIMIT = 16;

/** Light above this is white under every exposure that shows anything, and a
 * half float cannot hold much more. */
const LIGHT_LIMIT = 65000;

/** Contrast and saturation of the look, one pair for every scene. A document
 * stores only its stops, so changing either would recolor every saved scene
 * that has an exposure. The saturation is that of AgX's own "Punchy" look; the
 * owner picked it over 1.1 from labelled pictures, for the color a lamp keeps
 * in its highlights. */
const LOOK_CONTRAST = 1.08;
const LOOK_SATURATION = 1.4;

const LOG2_MIN = -12.47393;
const LOG2_SPAN = 16.499999;

/** The fit's coefficients, highest power (6) first. */
const FIT = [15.5, -40.14, 31.96, -6.868, 0.4298, 0.1191, -0.00232] as const;

/** Into the curve's working space, and back out: row by row. */
const INSET = [
  [0.842479062253094, 0.0784335999999992, 0.0792237451477643],
  [0.0423282422610123, 0.878468636469772, 0.0791661274605434],
  [0.0423756549057051, 0.0784336, 0.879142973793104],
] as const;
const OUTSET = [
  [1.19687900512017, -0.0980208811401368, -0.0990297440797205],
  [-0.0528968517574562, 1.15190312990417, -0.0989611768448433],
  [-0.0529716355144438, -0.0980434501171241, 1.15107367264116],
] as const;
const LUMA = [0.2126, 0.7152, 0.0722] as const;

/** An authored exposure in stops as the last step reads it; absent is null,
 * the classic clip. */
export function resolveSurfaceExposure(
  stops: number | undefined,
): SurfaceExposure | null {
  if (stops === undefined) return null;
  const bounded = Number.isFinite(stops)
    ? Math.min(STOPS_LIMIT, Math.max(-STOPS_LIMIT, stops))
    : 0;
  return { gain: 2 ** bounded, amount: 1 };
}

export function surfaceExposuresEqual(
  a: SurfaceExposure | null,
  b: SurfaceExposure | null,
): boolean {
  return a === b || (a?.gain === b?.gain && a?.amount === b?.amount);
}

/** Between two looks at `t` in [0, 1]. Two exposures blend in stops, so the
 * brightening is even to the eye. Where only one end has one, its curve fades
 * in or out over the classic picture instead of switching halfway. */
export function surfaceExposureBlend(
  a: SurfaceExposure | null,
  b: SurfaceExposure | null,
  t: number,
): SurfaceExposure | null {
  if (t <= 0 || surfaceExposuresEqual(a, b)) return a;
  if (t >= 1) return b;
  if (a === null) return { gain: b!.gain, amount: b!.amount * t };
  if (b === null) return { gain: a.gain, amount: a.amount * (1 - t) };
  return {
    gain: a.gain ** (1 - t) * b.gain ** t,
    amount: a.amount + (b.amount - a.amount) * t,
  };
}

const unit = (x: number): number => (x > 0 ? (x < 1 ? x : 1) : 0);
/** Light as the curve takes it: NaN and negative light are black. */
const bounded = (x: number): number =>
  x > 0 ? (x < LIGHT_LIMIT ? x : LIGHT_LIMIT) : 0;

/** Bound a whole picture's light in place, for a half-float texture. Beside a
 * tiny strong lamp a texel could otherwise be infinite there, and filtering
 * would spread it to its neighbors as NaN. */
export function boundSurfaceLight(light: Float32Array): void {
  for (let i = 0; i < light.length; i++) light[i] = bounded(light[i]);
}

function curve(x: number): number {
  const v = unit((Math.log2(Math.max(x, 1e-10)) - LOG2_MIN) / LOG2_SPAN);
  const v2 = v * v;
  const v4 = v2 * v2;
  const y =
    FIT[0] * v4 * v2 +
    FIT[1] * v4 * v +
    FIT[2] * v4 +
    FIT[3] * v2 * v +
    FIT[4] * v2 +
    FIT[5] * v +
    FIT[6];
  return y > 0 ? Math.pow(y, LOOK_CONTRAST) : 0;
}

/** Linear light to screen color in [0, 1], written to `out`. */
export function exposeSurfaceLight(
  r: number,
  g: number,
  b: number,
  { gain, amount }: SurfaceExposure,
  out: Vec3,
): Vec3 {
  const lr = bounded(r);
  const lg = bounded(g);
  const lb = bounded(b);
  const cr = curve(
    (INSET[0][0] * lr + INSET[0][1] * lg + INSET[0][2] * lb) * gain,
  );
  const cg = curve(
    (INSET[1][0] * lr + INSET[1][1] * lg + INSET[1][2] * lb) * gain,
  );
  const cb = curve(
    (INSET[2][0] * lr + INSET[2][1] * lg + INSET[2][2] * lb) * gain,
  );
  const luma = LUMA[0] * cr + LUMA[1] * cg + LUMA[2] * cb;
  const sr = luma + (cr - luma) * LOOK_SATURATION;
  const sg = luma + (cg - luma) * LOOK_SATURATION;
  const sb = luma + (cb - luma) * LOOK_SATURATION;
  for (let c = 0; c < 3; c++) {
    out[c] = unit(OUTSET[c][0] * sr + OUTSET[c][1] * sg + OUTSET[c][2] * sb);
  }
  if (amount !== 1) {
    const classic = 1 / SURFACE_OUTPUT_GAMMA;
    out[0] = Math.pow(unit(lr), classic) * (1 - amount) + out[0] * amount;
    out[1] = Math.pow(unit(lg), classic) * (1 - amount) + out[1] * amount;
    out[2] = Math.pow(unit(lb), classic) * (1 - amount) + out[2] * amount;
  }
  return out;
}

/** Develop a whole picture into the RGB of `out`, leaving its alpha alone.
 * `light` holds `stride` floats per pixel; `scale` turns a running sum into
 * its mean. */
export function encodeExposedSurface(
  light: Float32Array,
  stride: 3 | 4,
  scale: number,
  exposure: SurfaceExposure,
  out: Uint8Array,
): void {
  const color: Vec3 = [0, 0, 0];
  for (let p = 0, a = 0; p < out.length; p += 4, a += stride) {
    exposeSurfaceLight(
      light[a] * scale,
      light[a + 1] * scale,
      light[a + 2] * scale,
      exposure,
      color,
    );
    out[p] = Math.round(255 * color[0]);
    out[p + 1] = Math.round(255 * color[1]);
    out[p + 2] = Math.round(255 * color[2]);
  }
}

/** The mean of a running sum (three floats a pixel) as a picture's light: four
 * floats a pixel, the shape both engines hand to the pane. Writes over
 * `into` when it already has the size. */
export function surfaceMeanLight(
  sum: Float32Array,
  scale: number,
  into: Float32Array | null = null,
): Float32Array {
  const length = (sum.length / 3) * 4;
  const out = into?.length === length ? into : new Float32Array(length);
  for (let a = 0, p = 0; a < sum.length; a += 3, p += 4) {
    out[p] = sum[a] * scale;
    out[p + 1] = sum[a + 1] * scale;
    out[p + 2] = sum[a + 2] * scale;
  }
  return out;
}

const float = (x: number): string => {
  const text = String(x);
  return /[.e]/.test(text) ? text : `${text}.0`;
};
/** GLSL matrices are column by column. */
const columns = (rows: readonly (readonly number[])[]): string =>
  `mat3(${[0, 1, 2]
    .flatMap((c) => rows.map((row) => float(row[c])))
    .join(", ")})`;

/** `vec3 surfaceExpose(vec3 light, float gain, float amount)`, the shader
 * twin of {@link exposeSurfaceLight}. */
export function surfaceExposureGlsl(): string {
  return `
  vec3 surfaceExpose(vec3 light, float gain, float amount) {
    light = clamp(light, vec3(0.0), vec3(${float(LIGHT_LIMIT)}));
    vec3 v = ${columns(INSET)} * light * gain;
    v = clamp((log2(max(v, vec3(1.0e-10))) - (${float(LOG2_MIN)})) / ${float(LOG2_SPAN)}, 0.0, 1.0);
    vec3 v2 = v * v;
    vec3 v4 = v2 * v2;
    v = ${float(FIT[0])} * v4 * v2 + (${float(FIT[1])}) * v4 * v + ${float(FIT[2])} * v4
      + (${float(FIT[3])}) * v2 * v + ${float(FIT[4])} * v2 + ${float(FIT[5])} * v + (${float(FIT[6])});
    v = pow(max(v, vec3(0.0)), vec3(${float(LOOK_CONTRAST)}));
    float luma = dot(v, vec3(${LUMA.map(float).join(", ")}));
    v = luma + (v - luma) * ${float(LOOK_SATURATION)};
    v = clamp(${columns(OUTSET)} * v, 0.0, 1.0);
    vec3 classic = pow(min(light, vec3(1.0)), vec3(1.0 / ${float(SURFACE_OUTPUT_GAMMA)}));
    return mix(classic, v, amount);
  }
`;
}

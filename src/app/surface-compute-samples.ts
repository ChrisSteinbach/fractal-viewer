/**
 * From samples to a picture: where each sample aims, how a job's samples are
 * averaged and encoded, and how a held picture seeds the next raster. Pure.
 */

import {
  SURFACE_BYTE_TO_LIGHT,
  SURFACE_OUTPUT_GAMMA,
  type SurfaceLight,
  surfaceLightFloats,
} from "../fractal/surface-exposure";
import { clamp } from "../fractal/vec";
import type { SurfaceComputeFrame } from "./surface-compute-types";

/**
 * Where inside its pixel sample `s` aims.
 *
 * Sample 0 is the pixel CENTRE exactly, so a supersampled job's first
 * pass reproduces the pre-supersampling frame value for value and every
 * later pass only refines it. The rest walk the R2 low-discrepancy
 * sequence (Roberts' generalized golden ratio) from that centre: a fixed,
 * seedless, well-distributed 2D stratification that needs no state, gives
 * the same offsets for the same `s` on every device, and — unlike a
 * jittered grid — is progressive, so stopping after any number of samples
 * still leaves an evenly covered pixel.
 */
export function subPixelSample(s: number): [number, number] {
  if (s <= 0) return [0.5, 0.5];
  return [
    (0.5 + 0.7548776662466927 * s) % 1,
    (0.5 + 0.569840290998053 * s) % 1,
  ];
}

/** The bytes of a frame whose caller asked for its light alone. */
export const NO_PIXELS = new Uint8Array(0);

/** Re-encode a linear-light accumulator as RGBA8, reusing `alpha`'s alpha
 * channel (always opaque, but copied rather than assumed). */
export function encodeLinearMean(
  accum: Float32Array,
  taken: number,
  alpha: Uint8Array,
): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(alpha.length);
  const inv = 1 / taken;
  const invGamma = 1 / SURFACE_OUTPUT_GAMMA;
  for (let p = 0, a = 0; p < out.length; p += 4, a += 3) {
    out[p] = Math.round(255 * Math.pow(clamp(accum[a] * inv, 0, 1), invGamma));
    out[p + 1] = Math.round(
      255 * Math.pow(clamp(accum[a + 1] * inv, 0, 1), invGamma),
    );
    out[p + 2] = Math.round(
      255 * Math.pow(clamp(accum[a + 2] * inv, 0, 1), invGamma),
    );
    out[p + 3] = alpha[p + 3];
  }
  return out;
}

/** Encode one linear HDR readback for presentation. The GPU values remain
 * unclipped until the progressive sample mean is formed; RGBA8 conversion
 * never feeds back into lighting accumulation. Writes only RGB, so a caller's
 * own `out` keeps its alpha. */
export function encodeSurfaceComputeHdr(
  light: SurfaceLight,
  out: Uint8Array<ArrayBuffer> = new Uint8Array(light.length).fill(255),
): Uint8Array<ArrayBuffer> {
  const linear = surfaceLightFloats(light);
  const invGamma = 1 / SURFACE_OUTPUT_GAMMA;
  for (let p = 0; p < out.length; p += 4) {
    for (let c = 0; c < 3; c++) {
      out[p + c] = Math.round(
        255 * Math.pow(clamp(linear[p + c], 0, 1), invGamma),
      );
    }
  }
  return out;
}

/** Decode the exact integer diagnostic carried in HDR.w by lighting kernels. */
export function surfaceComputeLightingVisibility(linear: Float32Array): {
  exhausted: number;
  invalid: number;
} {
  let exhausted = 0;
  let invalid = 0;
  for (let p = 3; p < linear.length; p += 4) {
    const packed = linear[p];
    if (!Number.isFinite(packed)) {
      invalid++;
      continue;
    }
    exhausted += packed % 65536;
    invalid += Math.floor(packed / 65536);
  }
  return { exhausted, invalid };
}

/** Fold one packed layer sample into the supersample accumulators. RGB are
 * scalar coefficients and sum arithmetically. Alpha is monotonic signed CoC,
 * so the nearest COVERED sample wins; uncovered sentinel 255 never masks a
 * real surface and an all-uncovered pixel remains 255. `weight` is the
 * sample's share of an opacity mean, and `takeCoc` is off for every state of
 * one but its heaviest: a depth cannot be averaged, so the pixel focuses
 * where most of its light comes from. Exported as the small
 * pure seam that pins this presentation-metadata rule without a GPU. */
export function foldSurfaceComputeLayerSample(
  accum: Float32Array,
  frontmostCoc: Uint8Array,
  layer: Uint8Array,
  weight = 1,
  takeCoc = true,
): void {
  for (let i = 0, p = 0, a = 0; i < frontmostCoc.length; i++, p += 4, a += 3) {
    accum[a] += weight * layer[p];
    accum[a + 1] += weight * layer[p + 1];
    accum[a + 2] += weight * layer[p + 2];
    if (takeCoc && layer[p] > 0 && layer[p + 3] < frontmostCoc[i]) {
      frontmostCoc[i] = layer[p + 3];
    }
  }
}

/** Average packed layer-sidecar RGB bytes in their own scalar space and
 * attach the front-most signed CoC selected by
 * {@link foldSurfaceComputeLayerSample}. */
export function encodeSurfaceComputeLayerMean(
  accum: Float32Array,
  taken: number,
  frontmostCoc: Uint8Array,
): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(frontmostCoc.length * 4);
  const inv = 1 / taken;
  for (let i = 0, p = 0, a = 0; i < frontmostCoc.length; i++, p += 4, a += 3) {
    out[p] = Math.round(accum[a] * inv);
    out[p + 1] = Math.round(accum[a + 1] * inv);
    out[p + 2] = Math.round(accum[a + 2] * inv);
    out[p + 3] = frontmostCoc[i];
  }
  return out;
}

/** A context with no usable WebGPU at all (`navigator.gpu` missing, or no
 * compatible adapter) — the session's signal to route to the WebGL tracer

/**
 * Nearest-neighbor resample of the previous frame's pixels into a new
 * raster — the compute path's analogue of the strip settle's
 * preview-seeded target (surface-scene.ts beginSurfaceSettle): unresolved rays
 * show the last known image instead of bare backdrop, so a settle's
 * progressive presents never look WORSE than the preview they follow.
 * Pure so the row mapping (row 0 = bottom on both sides) is unit-tested.
 */
export function resampleSurfacePixels(
  src: Uint8Array,
  srcWidth: number,
  srcHeight: number,
  width: number,
  height: number,
): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(width * height * 4);
  for (let py = 0; py < height; py++) {
    const sy = Math.min(
      srcHeight - 1,
      Math.floor(((py + 0.5) / height) * srcHeight),
    );
    for (let px = 0; px < width; px++) {
      const sx = Math.min(
        srcWidth - 1,
        Math.floor(((px + 0.5) / width) * srcWidth),
      );
      const s = (sy * srcWidth + sx) * 4;
      const o = (py * width + px) * 4;
      out[o] = src[s];
      out[o + 1] = src[s + 1];
      out[o + 2] = src[s + 2];
      out[o + 3] = src[s + 3];
    }
  }
  return out;
}

/** A picture on the way between the ordinary light and real light: `share` of
 * the real one, mixed as light. */
export function mixSurfaceComputeLights(
  plain: SurfaceComputeFrame,
  real: SurfaceComputeFrame & { light: SurfaceLight },
  share: number,
  lightOnly: boolean | undefined,
): SurfaceComputeFrame {
  const rays = plain.width * plain.height;
  const light = new Float32Array(rays * 4);
  const lit = surfaceLightFloats(real.light);
  const classic = plain.light ? surfaceLightFloats(plain.light) : null;
  for (let i = 0; i < light.length; i++) {
    const own = classic?.[i] ?? SURFACE_BYTE_TO_LIGHT[plain.pixels[i]];
    light[i] = own + (lit[i] - own) * share;
  }
  const layers = new Float32Array(rays * 3);
  const nearest = new Uint8Array(rays).fill(255);
  foldSurfaceComputeLayerSample(layers, nearest, plain.layers, 1 - share);
  foldSurfaceComputeLayerSample(layers, nearest, real.layers, share);
  return {
    ...real,
    pixels: lightOnly ? NO_PIXELS : encodeSurfaceComputeHdr(light),
    light,
    layers: encodeSurfaceComputeLayerMean(layers, 1, nearest),
    wallMs: plain.wallMs + real.wallMs,
    gpuMs: plain.gpuMs + real.gpuMs,
    marchMs: plain.marchMs + real.marchMs,
    shadeMs: plain.shadeMs + real.shadeMs,
    passes: plain.passes + real.passes,
    truncated: plain.truncated,
  };
}

/**
 * Variation thumbnails, the pure half: push a fixed test pattern through a
 * variation's REAL blend (`composeVariations`, the function the chaos game
 * runs) and frame the result. The panel's variation picker paints what this
 * returns; nothing here touches the DOM.
 *
 * The pattern is a grid of lines over [-2, 2]² plus the unit circle, in the
 * z = 0 plane by default, and every sample carries its SOURCE position
 * (u, v) in [0, 1]² so
 * the painter can color by where a point started. That coloring is what
 * makes a fold, a tear, an inversion or a scatter readable at 64 px.
 *
 * Points, never a warped mesh: a point plot draws a discontinuous warp
 * (split, cross, tangent) and a stochastic one (blur, pie) correctly with no
 * special case, where a mesh would stretch triangles across every tear.
 *
 * The span is ±2, not ±1, because the Mandelbox folds act only beyond the
 * unit cube: on [-1, 1]² a box fold is the identity and its tile would be
 * indistinguishable from `linear`'s.
 *
 * The thumbnail is a planar slice of the 3D warp for both dimensions: every
 * flam3 variation is planar in origin, and `variations4.ts` agrees with the
 * 3D registry at z = w = 0. The slice is xy unless the catalog says xz —
 * the triplex power maps the whole z = 0 plane onto the z axis
 * (`sin(8·π/2) = 0`), so its xy slice is honestly empty.
 */

import { mulberry32 } from "./rng";
import type { Variation } from "./types";
import { composeVariations } from "./variations";
import { NO_PRE_AFFINE_COUPLING } from "./variation-params";
import type { PreAffineCoupling } from "./variation-params";

/** Half-width of the test pattern's grid. */
export const PREVIEW_SPAN = 2;
/** Grid lines per axis across [-SPAN, SPAN] (both edges included). */
export const PREVIEW_GRID_LINES = 9;
/** Samples along each grid line. */
export const PREVIEW_SAMPLES_PER_LINE = 360;
/** Samples around the unit circle. */
export const PREVIEW_CIRCLE_SAMPLES = 720;
/** The fraction of points the frame is fitted to — robust against the
 * handful an inversion throws toward infinity. */
export const PREVIEW_FRAME_QUANTILE = 0.96;

export interface VariationPreviewSamples {
  /** Interleaved output x, y — finite samples only. */
  points: Float32Array;
  /** Interleaved source u, v in [0, 1]², aligned with `points`. */
  sources: Float32Array;
  count: number;
}

export interface PreviewFrame {
  cx: number;
  cy: number;
  /** Half-width of the square window, always > 0. */
  half: number;
}

/** The plane a thumbnail slices: the pattern's second axis is y or z. */
export type PreviewPlane = "xy" | "xz";

/** The test pattern's source points as interleaved a, b in [-SPAN, SPAN]². */
export function previewPattern(): Float32Array {
  const lines = PREVIEW_GRID_LINES;
  const per = PREVIEW_SAMPLES_PER_LINE;
  const total = 2 * lines * per + PREVIEW_CIRCLE_SAMPLES;
  const out = new Float32Array(total * 2);
  let k = 0;
  for (let i = 0; i < lines; i++) {
    const fixed = PREVIEW_SPAN * (-1 + (2 * i) / (lines - 1));
    for (let j = 0; j < per; j++) {
      const s = PREVIEW_SPAN * (-1 + (2 * j) / (per - 1));
      out[k++] = fixed; // vertical line x = fixed
      out[k++] = s;
      out[k++] = s; // horizontal line y = fixed
      out[k++] = fixed;
    }
  }
  for (let j = 0; j < PREVIEW_CIRCLE_SAMPLES; j++) {
    const a = (2 * Math.PI * j) / PREVIEW_CIRCLE_SAMPLES;
    out[k++] = Math.cos(a);
    out[k++] = Math.sin(a);
  }
  return out;
}

/**
 * Push the test pattern through `variations`' blend. Seeded, so a stochastic
 * warp's thumbnail is the same every time the picker opens. Non-finite
 * outputs are dropped, as the chaos game reseeds them.
 */
export function sampleVariationPreview(
  variations: readonly Variation[],
  coupling: PreAffineCoupling = NO_PRE_AFFINE_COUPLING,
  plane: PreviewPlane = "xy",
  seed = 0x5eed,
): VariationPreviewSamples {
  const pattern = previewPattern();
  const n = pattern.length / 2;
  const points = new Float32Array(n * 2);
  const sources = new Float32Array(n * 2);
  const blend = composeVariations(
    variations.map((v) => ({ ...v })),
    coupling,
  );
  const rng = mulberry32(seed);
  let count = 0;
  for (let i = 0; i < n; i++) {
    const x = pattern[2 * i];
    const y = pattern[2 * i + 1];
    let ox = x;
    let oy = y;
    if (blend) {
      const out = plane === "xy" ? blend(x, y, 0, rng) : blend(x, 0, y, rng);
      ox = out[0];
      oy = plane === "xy" ? out[1] : out[2];
    }
    if (!Number.isFinite(ox) || !Number.isFinite(oy)) continue;
    points[2 * count] = ox;
    points[2 * count + 1] = oy;
    sources[2 * count] = (x / PREVIEW_SPAN + 1) / 2;
    sources[2 * count + 1] = (y / PREVIEW_SPAN + 1) / 2;
    count++;
  }
  return {
    points: points.subarray(0, count * 2),
    sources: sources.subarray(0, count * 2),
    count,
  };
}

function quantileSorted(sorted: Float64Array, q: number): number {
  if (sorted.length === 0) return 0;
  const i = Math.min(
    sorted.length - 1,
    Math.max(0, Math.round(q * (sorted.length - 1))),
  );
  return sorted[i];
}

/**
 * A square window holding the central `quantile` (default
 * {@link PREVIEW_FRAME_QUANTILE}) of the samples on each axis, padded 10%. Each tile is framed on its own: one
 * fixed scale would push an inversion off the edge and shrink a contraction
 * to a dot. A degenerate spread (every point on one spot) gets a small
 * window rather than a zero one.
 */
export function framePreview(
  samples: VariationPreviewSamples,
  quantile: number = PREVIEW_FRAME_QUANTILE,
): PreviewFrame {
  if (samples.count === 0) return { cx: 0, cy: 0, half: 1 };
  const xs = new Float64Array(samples.count);
  const ys = new Float64Array(samples.count);
  for (let i = 0; i < samples.count; i++) {
    xs[i] = samples.points[2 * i];
    ys[i] = samples.points[2 * i + 1];
  }
  xs.sort();
  ys.sort();
  const tail = (1 - quantile) / 2;
  const x0 = quantileSorted(xs, tail);
  const x1 = quantileSorted(xs, 1 - tail);
  const y0 = quantileSorted(ys, tail);
  const y1 = quantileSorted(ys, 1 - tail);
  const span = Math.max(x1 - x0, y1 - y0);
  const half = span > 1e-6 ? span * 0.55 : 0.25;
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, half };
}

/** A source position's color: hue walks around the wheel with u, and v
 * runs from a deep to a light tone, so both axes of the pattern stay
 * legible after a warp has scrambled them. sRGB bytes. */
export function previewSourceColor(
  u: number,
  v: number,
): [number, number, number] {
  const h = (u * 300) / 60; // 0..5: red through magenta, never wrapping to red
  const l = 0.42 + 0.3 * v;
  const s = 0.85;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs((h % 2) - 1));
  const m = l - c / 2;
  const sector = Math.min(5, Math.floor(h));
  const [r, g, b] =
    sector === 0
      ? [c, x, 0]
      : sector === 1
        ? [x, c, 0]
        : sector === 2
          ? [0, c, x]
          : sector === 3
            ? [0, x, c]
            : sector === 4
              ? [x, 0, c]
              : [c, 0, x];
  return [
    Math.round((r + m) * 255),
    Math.round((g + m) * 255),
    Math.round((b + m) * 255),
  ];
}

/**
 * Rasterize framed samples into a `size`×`size` RGBA buffer: transparent
 * where nothing landed, the source color where something did (y up), each
 * sample a 2x2 block. Later
 * samples overwrite earlier ones; the circle is plotted last, so it reads on
 * top of the grid.
 */
export function rasterizeVariationPreview(
  samples: VariationPreviewSamples,
  frame: PreviewFrame,
  size: number,
): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(size * size * 4);
  const scale = size / (2 * frame.half);
  for (let i = 0; i < samples.count; i++) {
    const px = Math.floor(
      (samples.points[2 * i] - frame.cx) * scale + size / 2,
    );
    const py = Math.floor(
      size / 2 - (samples.points[2 * i + 1] - frame.cy) * scale,
    );
    if (px < 0 || py < 0 || px >= size || py >= size) continue;
    const [r, g, b] = previewSourceColor(
      samples.sources[2 * i],
      samples.sources[2 * i + 1],
    );
    // A 2x2 splat: the raster is shown at half size (device pixels at 2x
    // DPR), so a single-pixel point would be half a CSS pixel and a thin
    // warp (arch, rays) would vanish.
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        const qx = px + dx;
        const qy = py + dy;
        if (qx >= size || qy >= size) continue;
        const k = (qy * size + qx) * 4;
        out[k] = r;
        out[k + 1] = g;
        out[k + 2] = b;
        out[k + 3] = 255;
      }
    }
  }
  return out;
}

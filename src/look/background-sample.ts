/** CPU sampling of the analytic and image backdrops shared by Surface and Glass. */
import { backgroundColorAt } from "./background-shape";
import type {
  BackgroundShapeSpec,
  BackgroundStops,
  TraceBackgroundImage,
} from "./background-shape";

/**
 * A background as captured when a trace starts, or as resolved live later.
 * Stops/shape remain the trace fallback and the gradient source when `image`
 * is absent. When `image` is present it is the per-pixel color source instead.
 */
export interface TraceBackgroundSpec {
  readonly stops: BackgroundStops;
  readonly shape: BackgroundShapeSpec;
  readonly image?: TraceBackgroundImage;
}

/** Check the RGBA dimensions once before sampling an image repeatedly. */
export function validateTraceBackgroundImage(
  image: TraceBackgroundImage,
): void {
  if (!Number.isInteger(image.width) || image.width <= 0) {
    throw new Error(
      `Surface background image width must be a positive integer`,
    );
  }
  if (!Number.isInteger(image.height) || image.height <= 0) {
    throw new Error(
      `Surface background image height must be a positive integer`,
    );
  }
  const byteLength = image.width * image.height * 4;
  if (image.rgba.length !== byteLength) {
    throw new Error(
      `Surface background image RGBA length ${String(image.rgba.length)} does not match ${String(byteLength)}`,
    );
  }
}

/** Sample a previously validated image. */
export function sampleTraceBackgroundImageUnchecked(
  image: TraceBackgroundImage,
  u: number,
  v: number,
): [number, number, number] {
  // Match a clamp-to-edge, linearly filtered normalized texture lookup. The
  // half texel converts normalized coordinates to texel-index space. ImageData
  // rows run top-down while Surface's v=0 is the bottom, hence `1 - v` here.
  const x = u * image.width - 0.5;
  const topY = (1 - v) * image.height - 0.5;
  const x0 = Math.floor(x);
  const y0 = Math.floor(topY);
  const tx = x - x0;
  const ty = topY - y0;
  const left = Math.max(0, Math.min(image.width - 1, x0));
  const right = Math.max(0, Math.min(image.width - 1, x0 + 1));
  const top = Math.max(0, Math.min(image.height - 1, y0));
  const bottom = Math.max(0, Math.min(image.height - 1, y0 + 1));
  const rgba = image.rgba;
  const topLeft = (top * image.width + left) * 4;
  const topRight = (top * image.width + right) * 4;
  const bottomLeft = (bottom * image.width + left) * 4;
  const bottomRight = (bottom * image.width + right) * 4;
  const out: [number, number, number] = [0, 0, 0];
  for (let lane = 0; lane < 3; lane++) {
    const topMix =
      (rgba[topLeft + lane] * (1 - tx) + rgba[topRight + lane] * tx) / 255;
    const bottomMix =
      (rgba[bottomLeft + lane] * (1 - tx) + rgba[bottomRight + lane] * tx) /
      255;
    out[lane] = topMix * (1 - ty) + bottomMix * ty;
  }
  return out;
}

/**
 * Sample top-origin RGBA bytes through Surface's bottom-origin normalized UV.
 * Filtering matches a WebGL clamp-to-edge `LinearFilter` texture lookup.
 */
export function sampleTraceBackgroundImage(
  image: TraceBackgroundImage,
  u: number,
  v: number,
): [number, number, number] {
  validateTraceBackgroundImage(image);
  return sampleTraceBackgroundImageUnchecked(image, u, v);
}

/** Sample either an image source or the existing analytic gradient source. */
export function sampleTraceBackground(
  background: TraceBackgroundSpec,
  u: number,
  v: number,
): [number, number, number] {
  return background.image === undefined
    ? backgroundColorAt(u, v, background.stops, background.shape)
    : sampleTraceBackgroundImage(background.image, u, v);
}

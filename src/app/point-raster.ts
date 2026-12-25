/**
 * A small square picture made of point sprites, on the CPU: the few blend
 * modes and the two screen effects `scene.ts` draws a point cloud with. It is
 * drawn {@link SUPERSAMPLE} times larger than the picture that comes out.
 */
import type { Vec3 } from "../fractal/types";
import { BLOOM, EDL } from "./points-look";

/** A picture tile is about a quarter of a screen high, so that a pixel of the
 * raster is about one of the screen, and as big as the smallest point. */
const SUPERSAMPLE = 3;

/** How solid a sprite is at `r` of its radius. */
export type SpriteProfile = (r: number) => number;

/** Where a point lands on the raster: its middle, how many pixels it is
 * across, and how far it is from the camera. */
export interface Spot {
  x: number;
  y: number;
  pixels: number;
  distance: number;
}

/** What a translucent sprite is made of. */
export interface Paint {
  /** How solid it is from its middle outwards; null is a full square. */
  profile: SpriteProfile | null;
  opacity: number;
  /** How many such sprites it stands for. */
  times: number;
  over?: boolean;
  /** The shaders give up on a pixel this faint. */
  faintest?: number;
}

/** The first and the last pixel whose middle is within `half` of `middle`. */
const start = (middle: number, half: number): number =>
  Math.max(0, Math.ceil(middle - half - 0.5));
const end = (middle: number, half: number, edge: number): number =>
  Math.min(edge, Math.ceil(middle + half - 0.5));

const smoothstep = (from: number, to: number, value: number): number => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** Depth of field's and the echo's soft dot. */
export const softDot: SpriteProfile = (r) => 1 - smoothstep(0.25, 1, r);

/** Glow's bright core in a wide, faint halo. */
export const glowDot: SpriteProfile = (r) =>
  r < 0.25 ? 1 - 2 * r : (2 / 3) * (1 - r);

export class PointRaster {
  /** Pixels along each edge. */
  readonly edge: number;
  private readonly rgb: Float32Array;
  /** Distance of the nearest solid point, Infinity where there is none. */
  private readonly depth: Float32Array;

  constructor(private readonly size: number) {
    this.edge = size * SUPERSAMPLE;
    this.rgb = new Float32Array(this.edge * this.edge * 3);
    this.depth = new Float32Array(this.edge * this.edge).fill(Infinity);
  }

  /** `colorAt` gets the pixel of the picture, counted from the left and from
   * the bottom. */
  paintBackdrop(colorAt: (x: number, y: number) => Vec3): void {
    const { size, edge, rgb } = this;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const color = colorAt(x, size - 1 - y);
        for (let sub = 0; sub < SUPERSAMPLE; sub++) {
          let at = ((y * SUPERSAMPLE + sub) * edge + x * SUPERSAMPLE) * 3;
          for (let n = 0; n < SUPERSAMPLE; n++) {
            rgb[at++] = color[0];
            rgb[at++] = color[1];
            rgb[at++] = color[2];
          }
        }
      }
    }
  }

  /** A solid disc or square that hides what is behind it. */
  solid(
    { x, y, distance }: Spot,
    pixels: number,
    color: Vec3,
    round: boolean,
  ): void {
    const { edge, rgb, depth } = this;
    // The smallest point a screen draws is one pixel.
    const half = Math.max(1, pixels) / 2;
    const reach2 = round && half > 1 ? half * half : Infinity;
    const right = end(x, half, edge);
    const bottom = end(y, half, edge);
    for (let j = start(y, half); j < bottom; j++) {
      const down2 = (j + 0.5 - y) ** 2;
      for (let i = start(x, half); i < right; i++) {
        const at = j * edge + i;
        if (distance >= depth[at]) continue;
        if ((i + 0.5 - x) ** 2 + down2 > reach2) continue;
        depth[at] = distance;
        rgb[at * 3] = color[0];
        rgb[at * 3 + 1] = color[1];
        rgb[at * 3 + 2] = color[2];
      }
    }
  }

  /** A translucent sprite in front of everything solid but what is nearer.
   * Its light adds to what is there, unless it is to lie `over` it. */
  translucent(
    { x, y, pixels, distance }: Spot,
    color: Vec3,
    { profile, opacity, times, over = false, faintest = 0.01 }: Paint,
  ): void {
    const { edge, rgb, depth } = this;
    const half = pixels / 2;
    const right = end(x, half, edge);
    const bottom = end(y, half, edge);
    for (let j = start(y, half); j < bottom; j++) {
      const down2 = (j + 0.5 - y) ** 2;
      for (let i = start(x, half); i < right; i++) {
        let at = j * edge + i;
        if (distance > depth[at]) continue;
        let alpha = opacity;
        if (profile) {
          const r = Math.sqrt((i + 0.5 - x) ** 2 + down2) / half;
          if (r > 1) continue;
          alpha *= profile(r);
        }
        if (alpha < faintest) continue;
        const keep = over ? (1 - alpha) ** times : 1;
        const add = over ? 1 - keep : alpha * times;
        at *= 3;
        rgb[at] = rgb[at] * keep + color[0] * add;
        rgb[at + 1] = rgb[at + 1] * keep + color[1] * add;
        rgb[at + 2] = rgb[at + 2] * keep + color[2] * add;
      }
    }
  }

  /** Eye-dome lighting: darkens a pixel by how far its neighbours are in
   * front of it. `reach` is how far away they are, in pixels; `horizon` the
   * distance of what has no point. */
  shadeCreases(reach: number, horizon: number): void {
    const { edge, rgb, depth } = this;
    const step = Math.max(1, Math.round(reach));
    const slant = Math.max(1, Math.round(reach * 0.7));
    const around = [
      [step, 0],
      [-step, 0],
      [0, step],
      [0, -step],
      [slant, slant],
      [-slant, slant],
      [slant, -slant],
      [-slant, -slant],
    ];
    const distanceAt = (i: number, j: number): number =>
      Math.min(
        horizon,
        depth[
          Math.min(edge - 1, Math.max(0, j)) * edge +
            Math.min(edge - 1, Math.max(0, i))
        ],
      );
    for (let j = 0; j < edge; j++) {
      for (let i = 0; i < edge; i++) {
        const here = distanceAt(i, j);
        let sum = 0;
        for (const [di, dj] of around) {
          const nearer = (here - distanceAt(i + di, j + dj)) / here;
          sum += Math.min(EDL.cap, Math.max(0, nearer));
        }
        if (sum === 0) continue;
        const shade = Math.max(EDL.floor, Math.exp(-EDL.strength * (sum / 8)));
        for (let c = 0; c < 3; c++) rgb[(j * edge + i) * 3 + c] *= shade;
      }
    }
  }

  /** The finished picture, from the top row down. `bloomScale` lets the
   * brightest spots bleed into their surroundings: how many of the picture's
   * pixels there are to one of the screen the blur is measured in. */
  picture(bloomScale = 0): Uint8ClampedArray<ArrayBuffer> {
    const { size, edge, rgb } = this;
    const small = new Float32Array(size * size * 3);
    const bright = bloomScale > 0 ? new Float32Array(small.length) : null;
    const share = 1 / (SUPERSAMPLE * SUPERSAMPLE);
    for (let j = 0; j < edge; j++) {
      const row = Math.floor(j / SUPERSAMPLE) * size;
      for (let i = 0; i < edge; i++) {
        const from = (j * edge + i) * 3;
        const to = (row + Math.floor(i / SUPERSAMPLE)) * 3;
        const r = rgb[from];
        const g = rgb[from + 1];
        const b = rgb[from + 2];
        small[to] += Math.min(1, r) * share;
        small[to + 1] += Math.min(1, g) * share;
        small[to + 2] += Math.min(1, b) * share;
        if (bright && 0.2126 * r + 0.7152 * g + 0.0722 * b > BLOOM.threshold) {
          bright[to] += r * share;
          bright[to + 1] += g * share;
          bright[to + 2] += b * share;
        }
      }
    }
    if (bright) addBloom(small, bright, size, bloomScale);
    const out = new Uint8ClampedArray(size * size * 4);
    for (let at = 0; at < size * size; at++) {
      out[at * 4] = small[at * 3] * 255;
      out[at * 4 + 1] = small[at * 3 + 1] * 255;
      out[at * 4 + 2] = small[at * 3 + 2] * 255;
      out[at * 4 + 3] = 255;
    }
    return out;
  }
}

/** `UnrealBloomPass`'s five blurs, each on a picture half the size of the last
 * one's: their widths in pixels of the screen, and what each adds. */
const BLOOM_LEVELS = [6, 10, 14, 18, 22].map((reach, level) => {
  const share = 1 - 0.2 * level;
  return {
    sigma: (reach / 3) * 2 ** (level + 1),
    weight: BLOOM.strength * (share + (1.2 - share - share) * BLOOM.radius),
  };
});

function addBloom(
  onto: Float32Array,
  bright: Float32Array,
  size: number,
  scale: number,
): void {
  let blurred = bright;
  let sigmaSoFar = 0;
  BLOOM_LEVELS.forEach(({ sigma, weight }) => {
    // Blurring the last level by what is missing gives the same as blurring
    // the original by all of it.
    const wanted = sigma * scale;
    const more = Math.sqrt(Math.max(0, wanted ** 2 - sigmaSoFar ** 2));
    blurred = blur(blurred, size, more);
    sigmaSoFar = Math.max(wanted, sigmaSoFar);
    for (let at = 0; at < onto.length; at++) {
      onto[at] += blurred[at] * weight;
    }
  });
}

/** Two passes of a box, along each axis: near enough to a Gaussian. */
function blur(from: Float32Array, size: number, sigma: number): Float32Array {
  // The variance of a box 2r + 1 wide is r(r + 1) / 3.
  const reach = Math.round((Math.sqrt(1 + 6 * sigma * sigma) - 1) / 2);
  if (reach === 0) return from;
  let current = from;
  for (const [along, across] of [
    [3, size * 3],
    [size * 3, 3],
    [3, size * 3],
    [size * 3, 3],
  ]) {
    const next = new Float32Array(current.length);
    for (let line = 0; line < size; line++) {
      for (let c = 0; c < 3; c++) {
        const start = line * across + c;
        let sum = 0;
        for (let n = 0; n < Math.min(reach, size); n++) {
          sum += current[start + n * along];
        }
        for (let n = 0; n < size; n++) {
          if (n + reach < size) sum += current[start + (n + reach) * along];
          if (n > reach) sum -= current[start + (n - reach - 1) * along];
          next[start + n * along] = sum / (2 * reach + 1);
        }
      }
    }
    current = next;
  }
  return current;
}

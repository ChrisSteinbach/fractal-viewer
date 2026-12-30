/**
 * Focus blur on the CPU: the plain version of `real-light-lens.ts`, step for
 * step and with the same numbers.
 *
 * NOTHING IN THE APP CALLS IT. The unit tests hold it to optics, and the GPU
 * bench (`src/app/gpu-bench/real-light-lens.ts`) holds the GPU to it. So a
 * change to either side has to be made on both.
 */
import type { RealLightBlur } from "./real-light";
import { REAL_LIGHT_TILE } from "./real-light-gpu";
import {
  REAL_LIGHT_LENS_ENOUGH,
  REAL_LIGHT_LENS_LEAST,
  REAL_LIGHT_LENS_SHARP,
  REAL_LIGHT_LENS_STRONG,
} from "./real-light-lens";
import {
  basis,
  clamp,
  dot,
  hash,
  inBasis,
  map3,
  scaled,
  unit,
  type Mutable3,
} from "./real-light-reference";
import type { Vec3 } from "../shape/vec";

// --- the lens --------------------------------------------------------------

function reversed(x: number): number {
  let v = x;
  let out = 0;
  for (let bit = 0; bit < 32; bit++) {
    out = (out << 1) | (v & 1);
    v >>>= 1;
  }
  return out >>> 0;
}
function scrambled(x: number, seed: number): number {
  let v = (reversed(x) + seed) >>> 0;
  for (const factor of [0x6c50b47c, 0xb82f1e52, 0xc7afe638, 0x8d22f6e6])
    v = (v ^ Math.imul(v, factor)) >>> 0;
  return reversed(v);
}
/** The i-th of a row of points spread evenly over a square. */
export function spreadPoint(i: number, seed: number): [number, number] {
  const at = scrambled(i, seed);
  let y = 0;
  let column = 0x80000000;
  for (let rest = at; rest !== 0; rest >>>= 1) {
    if (rest & 1) y = (y ^ column) >>> 0;
    column = (column ^ (column >>> 1)) >>> 0;
  }
  return [
    (scrambled(reversed(at), hash(seed)) >>> 8) / 2 ** 24,
    (scrambled(y, hash((seed + 1) >>> 0)) >>> 8) / 2 ** 24,
  ];
}

/** The ray of a pixel, by its number in the whole picture, at one of the camera
 * positions. `rd` is the way through the middle of the lens. */
export function lensRay(
  { ahead, focus, radius }: RealLightBlur,
  eye: Vec3,
  rd: Vec3,
  { pixel, view }: { pixel: number; view: number },
): { ro: Vec3; rd: Vec3 } {
  if (radius <= 0) return { ro: eye, rd };
  const [u, v] = spreadPoint(view, hash((pixel * 3 + 29) >>> 0));
  const r = radius * Math.sqrt(u);
  const turn = 2 * Math.PI * v;
  const on = inBasis(basis(ahead), [r * Math.cos(turn), r * Math.sin(turn), 0]);
  const sharp = scaled(rd, focus / dot(rd, ahead));
  return {
    ro: map3((a) => eye[a] + on[a]),
    rd: unit(map3((a) => sharp[a] - on[a])),
  };
}

/** How far the lens spreads what is this far off along its way, in pixels: below
 * zero for what is nearer than the sharp plane. */
export const blurAt = (
  { far, focus }: Pick<RealLightBlur, "far" | "focus">,
  away: number,
): number => far * (1 - focus / Math.max(away, 1e-6 * focus));

// --- the picture -----------------------------------------------------------

export interface LensPicture {
  width: number;
  height: number;
  /** For each camera position the light of every pixel, 3 floats each, and
   * {@link blurAt} what it sees. */
  positions: readonly {
    light: ArrayLike<number>;
    blur: ArrayLike<number>;
  }[];
}

/** What a layer holds in each pixel or cell: its light, the share of the camera
 * positions that saw it, and that share over the radius of their discs. */
interface Layer {
  width: number;
  height: number;
  light: Mutable3[];
  share: number[];
  thin: number[];
}
const layerOf = (width: number, height: number): Layer => ({
  width,
  height,
  light: Array.from({ length: width * height }, () => [0, 0, 0]),
  share: new Array<number>(width * height).fill(0),
  thin: new Array<number>(width * height).fill(0),
});
/** From front to back. */
interface Layers {
  front: { strong: Layer; mild: Layer };
  sharp: Layer;
  back: { mild: Layer; strong: Layer };
}

/** Light and the share it is of. */
interface Seen {
  light: Mutable3;
  share: number;
}
const nothing = (): Seen => ({ light: [0, 0, 0], share: 0 });
function add(sum: Seen, light: Vec3, share: number, times: number): void {
  for (const a of [0, 1, 2]) sum.light[a] += light[a] * times;
  sum.share += share * times;
}

/** Every pixel's light at every camera position, sorted by its blur. */
function sorted(blur: RealLightBlur, picture: LensPicture): Layers {
  const { width, height, positions } = picture;
  const empty = (): Layer => layerOf(width, height);
  const layers: Layers = {
    front: { strong: empty(), mild: empty() },
    sharp: empty(),
    back: { mild: empty(), strong: empty() },
  };
  const share = 1 / positions.length;
  for (const { light, blur: blurs } of positions)
    for (let i = 0; i < width * height; i++) {
      const c = blurs[i];
      const r = clamp(
        blur.spread * Math.abs(c),
        REAL_LIGHT_LENS_LEAST,
        blur.largest,
      );
      const side = c < 0 ? layers.front : layers.back;
      const layer =
        Math.abs(c) < REAL_LIGHT_LENS_SHARP
          ? layers.sharp
          : r >= REAL_LIGHT_LENS_STRONG * blur.cell
            ? side.strong
            : side.mild;
      for (const a of [0, 1, 2]) layer.light[i][a] += light[i * 3 + a] * share;
      layer.share[i] += share;
      layer.thin[i] += share / r;
    }
  return layers;
}

/** The mean of a layer over square cells of so many pixels. */
function coarse(layer: Layer, size: number): Layer {
  const out = layerOf(
    Math.ceil(layer.width / size),
    Math.ceil(layer.height / size),
  );
  for (let cell = 0; cell < out.share.length; cell++) {
    const x = (cell % out.width) * size;
    const y = Math.floor(cell / out.width) * size;
    const inside: number[] = [];
    for (let j = y; j < Math.min(y + size, layer.height); j++)
      for (let i = x; i < Math.min(x + size, layer.width); i++)
        inside.push(j * layer.width + i);
    for (const i of inside) {
      for (const a of [0, 1, 2])
        out.light[cell][a] += layer.light[i][a] / inside.length;
      out.share[cell] += layer.share[i] / inside.length;
      out.thin[cell] += layer.thin[i] / inside.length;
    }
  }
  return out;
}

/** The largest disc of a layer that reaches each tile of the picture. */
function reaches(
  layer: Layer,
  discs: ArrayLike<number>,
  slack: number,
): (x: number, y: number) => number {
  const size = REAL_LIGHT_TILE;
  const across = Math.ceil(layer.width / size);
  const down = Math.ceil(layer.height / size);
  const largest = new Array<number>(across * down).fill(0);
  for (let i = 0; i < discs.length; i++) {
    const tile =
      Math.floor(i / layer.width / size) * across +
      Math.floor((i % layer.width) / size);
    largest[tile] = Math.max(largest[tile], discs[i]);
  }
  const reach = largest.map((_, tile) => {
    let most = 0;
    largest.forEach((disc, other) => {
      const dx = Math.abs((other % across) - (tile % across));
      const dy = Math.abs(
        Math.floor(other / across) - Math.floor(tile / across),
      );
      const gap = size * Math.hypot(Math.max(0, dx - 1), Math.max(0, dy - 1));
      if (disc + slack >= gap) most = Math.max(most, disc);
    });
    return most;
  });
  return (x, y) => reach[Math.floor(y / size) * across + Math.floor(x / size)];
}

/** What a point adds to one so far off, when it is spread over a disc of this
 * radius. */
export const disc = (away: number, radius: number): number =>
  clamp(radius + 0.5 - away, 0, 1) / (Math.PI * (radius * radius + 1 / 12));

/** Everything that discs up to `most` wide spread to one place of a layer. Past
 * its edge a picture goes on as it ends. */
function gathered(
  layer: Layer,
  [x, y]: readonly [number, number],
  most: number,
  size: number,
  each: (i: number, away: number) => void = () => undefined,
): Seen {
  const sum = nothing();
  const around = Math.ceil(most + 0.5);
  for (let dy = -around; dy <= around; dy++)
    for (let dx = -around; dx <= around; dx++) {
      const i =
        clamp(y + dy, 0, layer.height - 1) * layer.width +
        clamp(x + dx, 0, layer.width - 1);
      const away = Math.hypot(dx, dy);
      each(i, away);
      const share = layer.share[i];
      if (share <= 0) continue;
      const r = Math.max(0.5, share / (layer.thin[i] * size));
      add(sum, layer.light[i], share, disc(away, r));
    }
  return sum;
}

/** The picture its camera positions make together, 3 floats a pixel. */
export function throughLens(
  blur: RealLightBlur,
  picture: LensPicture,
): Float64Array {
  const { width, height, positions } = picture;
  const { cell } = blur;
  const layers = sorted(blur, picture);
  const { front, sharp, back } = layers;

  // The discs of one layer's pixels, the largest of all camera positions.
  const discsOf = (layer: Layer): number[] => {
    const out = new Array<number>(width * height).fill(0);
    if (layer.share.every((share) => share === 0)) return out;
    for (const { blur: blurs } of positions)
      for (let i = 0; i < out.length; i++) {
        const c = blurs[i];
        const r = clamp(
          blur.spread * Math.abs(c),
          REAL_LIGHT_LENS_LEAST,
          blur.largest,
        );
        const strong = r >= REAL_LIGHT_LENS_STRONG * cell;
        const side = c < 0 ? front : back;
        const mine =
          Math.abs(c) >= REAL_LIGHT_LENS_SHARP &&
          layer === (strong ? side.strong : side.mild);
        if (mine) out[i] = Math.max(out[i], r);
      }
    return out;
  };
  const reachOf = (layer: Layer): ((x: number, y: number) => number) =>
    reaches(layer, discsOf(layer), cell);

  // Strong blur, spread out in coarse cells and blended in between.
  const smooth = (layer: Layer): ((x: number, y: number) => Seen) => {
    const cells = coarse(layer, cell);
    const reach = reachOf(layer);
    const spread = cells.share.map((_, i) => {
      const at = [i % cells.width, Math.floor(i / cells.width)] as const;
      const most = reach(at[0] * cell, at[1] * cell) / cell;
      return most > 0 ? gathered(cells, at, most, cell) : nothing();
    });
    return (x, y) => {
      const u = (x + 0.5) / cell - 0.5;
      const v = (y + 0.5) / cell - 0.5;
      const sum = nothing();
      for (const [dx, dy] of [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ]) {
        const i = Math.floor(u) + dx;
        const j = Math.floor(v) + dy;
        const one =
          spread[
            clamp(j, 0, cells.height - 1) * cells.width +
              clamp(i, 0, cells.width - 1)
          ];
        const e = (1 - Math.abs(u - i)) * (1 - Math.abs(v - j));
        add(sum, one.light, one.share, e);
      }
      return sum;
    };
  };
  const near = smooth(front.strong);
  const far = smooth(back.strong);

  /** Mild blur, and the share of all that is behind it over the same disc. */
  const mild = (
    layer: Layer,
    behind: (i: number) => number,
  ): ((x: number, y: number) => Seen & { others: number }) => {
    const reach = reachOf(layer);
    return (x, y) => {
      let others = 0;
      const least = Math.max(reach(x, y), 0.5);
      const seen =
        reach(x, y) > 0
          ? gathered(layer, [x, y], least, 1, (i, away) => {
              others += behind(i) * disc(away, least);
            })
          : nothing();
      return { ...seen, others };
    };
  };
  const nearish = mild(
    front.mild,
    (i) => 1 - front.strong.share[i] - front.mild.share[i],
  );
  const farther = mild(back.mild, (i) => back.strong.share[i]);

  // Very coarse: what there is behind strong blur in front.
  const size = 2 * cell;
  const all = layerOf(width, height);
  for (const layer of [front.mild, sharp, back.mild])
    layer.share.forEach((share, i) => {
      for (const a of [0, 1, 2]) all.light[i][a] += layer.light[i][a];
      all.share[i] += share;
    });
  const behind = coarse(all, size);
  const furthest = coarse(coarse(back.strong, cell), 2);
  const hidden = (x: number, y: number): Seen => {
    const u = (x + 0.5) / size - 0.5;
    const v = (y + 0.5) / size - 0.5;
    const sum = nothing();
    for (let j = Math.floor(v) - 1; j <= Math.floor(v) + 2; j++)
      for (let i = Math.floor(u) - 1; i <= Math.floor(u) + 2; i++) {
        if (i < 0 || j < 0 || i >= behind.width || j >= behind.height) continue;
        const e = Math.max(1 - 0.5 * Math.hypot(i - u, j - v), 0) ** 2;
        for (const { light, share } of [behind, furthest])
          add(sum, light[j * behind.width + i], share[j * behind.width + i], e);
      }
    return sum;
  };

  const out = new Float64Array(width * height * 3);
  const enough = 1e-3;
  const least = 1e-5;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const at = y * width + x;
      let left = 1;
      const light: Mutable3 = [0, 0, 0];
      const over = (seen: Seen, hides: number): void => {
        for (const a of [0, 1, 2])
          light[a] += (seen.light[a] / seen.share) * left * hides;
        left *= 1 - hides;
      };
      const strong = near(x, y);
      if (strong.share > least) over(strong, Math.min(strong.share, 1));
      if (left > enough) {
        const seen = nearish(x, y);
        if (seen.share > least)
          over(seen, seen.share / (seen.share + Math.max(seen.others, 0)));
      }
      if (left > enough && sharp.share[at] > 0) {
        const share = sharp.share[at];
        const further = back.mild.share[at] + back.strong.share[at];
        over({ light: sharp.light[at], share }, share / (share + further));
      }
      if (left > enough) {
        const seen = farther(x, y);
        if (seen.share > least)
          over(seen, seen.share / (seen.share + seen.others));
      }
      if (left > enough) {
        const seen = far(x, y);
        if (seen.share > least)
          over(seen, Math.min(seen.share / REAL_LIGHT_LENS_ENOUGH, 1));
      }
      if (left > enough) {
        const seen = hidden(x, y);
        if (seen.share > enough) over(seen, 1);
      }
      for (const a of [0, 1, 2])
        out[at * 3 + a] = light[a] / Math.max(1 - left, 1e-6);
    }
  return out;
}

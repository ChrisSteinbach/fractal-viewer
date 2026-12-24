/**
 * Which copies of a shape a picture needs: the whole shape's, and for a
 * close-up finer ones of the part in view, each nested inside the last. All
 * arithmetic on what the GPU found out; `real-light-copy.ts` makes the copies.
 *
 * A VIEW THAT MOVES KEEPS ITS COPIES for as long as they will do. Every change
 * costs time and is a small change of the light as well.
 */
import {
  REAL_LIGHT_CELLS,
  REAL_LIGHT_MARGIN_CELLS,
  REAL_LIGHT_MAX_LEVELS,
  REAL_LIGHT_SCAN_CELLS,
  realLightGrid,
  type RealLightGrid,
} from "../fractal/real-light";
import { REAL_LIGHT_TALLY as TALLY } from "../fractal/real-light-gpu";
import type { Vec3 } from "../fractal/types";

/** A copy is fine enough where one of its cells spans at most this many
 * pixels of the picture. */
const CELL_PIXELS = 6;
/** A finer copy a moving view has stays while its cells are at most this many
 * times too large or too small, */
const KEEP_SIZE = 1.6;
/** and it holds at most this much less of the view than another would. */
const KEEP_HOLDS = 0.15;
/** A copy grows by this many cells where the shape comes near its edge. */
const GROW_CELLS = 8;

export function sameGrid(a: RealLightGrid, b: RealLightGrid): boolean {
  return (
    a.h === b.h &&
    a.lo.every((x, i) => x === b.lo[i]) &&
    a.dim.every((x, i) => x === b.dim[i])
  );
}

/** The shape's own box as the scan found it, or null when there is nothing to
 * see. */
export function scannedBox(tally: Uint32Array): [Vec3, Vec3] | null {
  const n = REAL_LIGHT_SCAN_CELLS;
  const region = new Float32Array(
    tally.slice(TALLY.region, TALLY.region + 4).buffer,
  );
  const h = (2 * region[3]) / n;
  const lo = [0, 1, 2].map((a) => region[a] - region[3]) as Vec3;
  const box = tally.subarray(TALLY.box, TALLY.box + 6);
  if (box[0] === 0xffffffff) return null;
  return [
    [0, 1, 2].map((a) => lo[a] + box[a] * h) as Vec3,
    [0, 1, 2].map((a) => lo[a] + (n - box[3 + a]) * h) as Vec3,
  ];
}

/** The same place in another number of cells. */
export function resizeGrid(
  { lo, h, dim }: RealLightGrid,
  cells: number,
): RealLightGrid {
  const side = (h * Math.max(...dim)) / cells;
  const next = dim.map((n) =>
    Math.max(8, Math.ceil((n * h) / side - 1e-6)),
  ) as RealLightGrid["dim"];
  return {
    lo: lo.map((x, a) => x + (dim[a] * h - next[a] * side) / 2) as Vec3,
    h: side,
    dim: next,
  };
}

/** Whether a box lies in a grid, this many cells from its edge. */
export function holdsBox(
  { lo, h, dim }: RealLightGrid,
  box: readonly [Vec3, Vec3],
  cells: number,
): boolean {
  return [0, 1, 2].every(
    (a) =>
      box[0][a] >= lo[a] + cells * h &&
      box[1][a] <= lo[a] + (dim[a] - cells) * h,
  );
}

/** The grid for the next picture of a shape that turns: the same one, so that
 * nothing jumps, for as long as the shape fits; wider by whole cells where it
 * comes near an edge; and a new one when that has made it much too large. */
export function growGrid(
  grid: RealLightGrid,
  box: readonly [Vec3, Vec3],
  cells: number,
): RealLightGrid {
  const near = REAL_LIGHT_MARGIN_CELLS - 1;
  const lo = [...grid.lo] as Vec3;
  const dim = [...grid.dim] as RealLightGrid["dim"];
  for (let a = 0; a < 3; a++) {
    if (box[0][a] < grid.lo[a] + near * grid.h) {
      lo[a] -= GROW_CELLS * grid.h;
      dim[a] += GROW_CELLS;
    }
    if (box[1][a] > grid.lo[a] + (grid.dim[a] - near) * grid.h)
      dim[a] += GROW_CELLS;
  }
  const span = Math.max(...[0, 1, 2].map((a) => box[1][a] - box[0][a]));
  const side = Math.max(...grid.dim) * grid.h;
  if (Math.max(...dim) > 1.5 * cells || span < 0.5 * side)
    return realLightGrid(box[0], box[1], cells);
  return dim.every((n, a) => n === grid.dim[a]) ? grid : { lo, h: grid.h, dim };
}

/** A place the camera sees, and how far away it is. */
export interface SeenPoint {
  at: Vec3;
  t: number;
}

/** The phase of a camera ray that met the shape, as the shader counts them. */
const HIT = 3;

/** The direction a camera looks in at a place in its picture, from -1 to 1
 * across and up. */
export function lookAt(m: ArrayLike<number>, x: number, y: number): Vec3 {
  const [near, far] = [-1, 1].map((z) => {
    const w = m[3] * x + m[7] * y + m[11] * z + m[15];
    return [0, 1, 2].map(
      (r) => (m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r]) / w,
    );
  });
  const d = far.map((v, a) => v - near[a]);
  const len = Math.hypot(...d);
  return d.map((v) => v / len) as Vec3;
}

/** Where a coarse picture's camera rays ended, unprojected here as the shader
 * does it. */
export function pointsSeen(
  rays: ArrayBuffer,
  columns: number,
  rows: number,
  camera: { invProjView: ArrayLike<number>; eye: Vec3 },
): SeenPoint[] {
  const f = new Float32Array(rays);
  const u = new Uint32Array(rays);
  const out: SeenPoint[] = [];
  for (let i = 0; i < columns * rows; i++) {
    if ((u[i * 4 + 2] & 15) !== HIT) continue;
    const x = (((i % columns) + 0.5) / columns) * 2 - 1;
    const y = ((Math.floor(i / columns) + 0.5) / rows) * 2 - 1;
    const d = lookAt(camera.invProjView, x, y);
    const t = f[i * 4];
    out.push({ at: camera.eye.map((e, a) => e + d[a] * t) as Vec3, t });
  }
  return out;
}

/** What a camera sees of places seen before it moved: those that are still
 * about in its picture, each as far away as it is now. */
export function stillSeen(
  seen: readonly SeenPoint[],
  { invProjView, eye }: { invProjView: ArrayLike<number>; eye: Vec3 },
): SeenPoint[] {
  const ahead = lookAt(invProjView, 0, 0);
  const corner = lookAt(invProjView, 1, 1);
  const dot = (a: readonly number[], b: readonly number[]): number =>
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const wide = dot(ahead, corner);
  return seen.flatMap(({ at }) => {
    const d = at.map((x, a) => x - eye[a]);
    const t = Math.hypot(...d);
    return dot(d, ahead) > wide * t ? [{ at, t }] : [];
  });
}

const middle = (values: number[]): number =>
  [...values].sort((a, b) => a - b)[values.length >> 1];
const holds = ({ lo, h, dim }: RealLightGrid, at: Vec3): boolean =>
  at.every((x, a) => x >= lo[a] + h && x <= lo[a] + (dim[a] - 1) * h);
const cellPixels = (h: number, pixelAngle: number, s: SeenPoint): number =>
  h / (pixelAngle * s.t);

/** Whether a camera could need a finer copy than this one: not from so far off
 * that its cells are small wherever they are. */
export function mayNeedFiner(
  { lo, h, dim }: RealLightGrid,
  eye: Vec3,
  pixelAngle: number,
): boolean {
  const away = eye.map((x, a) =>
    Math.max(lo[a] - x, 0, x - (lo[a] + dim[a] * h)),
  );
  return h > CELL_PIXELS * pixelAngle * Math.hypot(...away);
}

/** What a view sees of a copy whose cells are too coarse for it, or null when
 * that is too little to bother. */
function tooCoarse(
  grid: RealLightGrid,
  seen: readonly SeenPoint[],
  pixelAngle: number,
  pixels = CELL_PIXELS,
): SeenPoint[] | null {
  const coarse = seen.filter(
    (s) => holds(grid, s.at) && cellPixels(grid.h, pixelAngle, s) > pixels,
  );
  return coarse.length * 10 < seen.length || coarse.length === 0
    ? null
    : coarse;
}

/** A finer copy around the middle of these places, inside another. */
function finerGrid(
  parent: RealLightGrid,
  coarse: readonly SeenPoint[],
  pixelAngle: number,
  dim: number,
): RealLightGrid {
  const wide = middle(coarse.map((s) => cellPixels(parent.h, pixelAngle, s)));
  const h = parent.h / Math.min(4, Math.max(2, wide / 4));
  const lo = [0, 1, 2].map((a) => {
    const room = parent.dim[a] * parent.h;
    const side = Math.min(dim * h, room - 2 * parent.h);
    const at = middle(coarse.map((s) => s.at[a])) - side / 2;
    const low = parent.lo[a] + parent.h;
    const high = parent.lo[a] + room - parent.h - side;
    return Math.min(Math.max(at, low), Math.max(low, high));
  }) as Vec3;
  return {
    lo,
    h,
    dim: [0, 1, 2].map((a) =>
      Math.max(
        8,
        Math.floor(
          Math.min(dim, (parent.dim[a] * parent.h - 2 * parent.h) / h),
        ),
      ),
    ) as [number, number, number],
  };
}

/** Which finer copies a view needs, coarsest first. */
export function planLevels(
  whole: RealLightGrid,
  seen: readonly SeenPoint[],
  pixelAngle: number,
  dim = REAL_LIGHT_CELLS,
): RealLightGrid[] {
  const out: RealLightGrid[] = [];
  let parent = whole;
  while (out.length < REAL_LIGHT_MAX_LEVELS - 1) {
    const coarse = tooCoarse(parent, seen, pixelAngle);
    if (!coarse) break;
    parent = finerGrid(parent, coarse, pixelAngle, dim);
    out.push(parent);
  }
  return out;
}

/** The same for a view that moves, the whole shape's copy first: a finer copy
 * stays until another place for it would do much better. */
export function keepLevels(
  have: readonly RealLightGrid[],
  seen: readonly SeenPoint[],
  pixelAngle: number,
  dim = REAL_LIGHT_CELLS,
): RealLightGrid[] {
  const out = [have[0]];
  let kept = true;
  while (out.length < REAL_LIGHT_MAX_LEVELS) {
    const parent = out[out.length - 1];
    const next: RealLightGrid | undefined = kept
      ? have.at(out.length)
      : undefined;
    const coarse = tooCoarse(
      parent,
      seen,
      pixelAngle,
      next ? CELL_PIXELS / KEEP_SIZE : CELL_PIXELS,
    );
    if (!coarse) break;
    const best = finerGrid(parent, coarse, pixelAngle, dim);
    const held = (grid: RealLightGrid): number =>
      coarse.filter((s) => holds(grid, s.at)).length / coarse.length;
    kept =
      next !== undefined &&
      next.h < KEEP_SIZE * best.h &&
      next.h > best.h / KEEP_SIZE &&
      held(next) > held(best) - KEEP_HOLDS;
    out.push(kept ? next! : best);
  }
  return out;
}

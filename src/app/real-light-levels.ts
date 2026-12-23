/**
 * Which copies of a shape a picture needs: the whole shape's, and for a
 * close-up finer ones of the part in view, each nested inside the last. All
 * arithmetic on what the GPU found out; `real-light-copy.ts` makes the copies.
 */
import {
  REAL_LIGHT_CELLS,
  REAL_LIGHT_MAX_LEVELS,
  REAL_LIGHT_SCAN_CELLS,
  type RealLightGrid,
} from "../fractal/real-light";
import { REAL_LIGHT_TALLY as TALLY } from "../fractal/real-light-gpu";
import type { Vec3 } from "../fractal/types";

/** A copy is fine enough where one of its cells spans at most this many
 * pixels of the picture. */
const CELL_PIXELS = 6;

export function sameGrid(a: RealLightGrid, b: RealLightGrid): boolean {
  return (
    a.h === b.h &&
    a.lo.every((x, i) => x === b.lo[i]) &&
    a.dim.every((x, i) => x === b.dim[i])
  );
}

/** Where the scan looked, and the shape's own box in there, or null when there
 * is nothing to see. */
export function scannedBox(tally: Uint32Array): {
  lo: Vec3;
  h: number;
  box: [Vec3, Vec3] | null;
} {
  const n = REAL_LIGHT_SCAN_CELLS;
  const region = new Float32Array(
    tally.slice(TALLY.region, TALLY.region + 4).buffer,
  );
  const h = (2 * region[3]) / n;
  const lo = [0, 1, 2].map((a) => region[a] - region[3]) as Vec3;
  const box = tally.subarray(TALLY.box, TALLY.box + 6);
  return {
    lo,
    h,
    box:
      box[0] === 0xffffffff
        ? null
        : [
            [0, 1, 2].map((a) => lo[a] + box[a] * h) as Vec3,
            [0, 1, 2].map((a) => lo[a] + (n - box[3 + a]) * h) as Vec3,
          ],
  };
}

/** A place the camera sees, and how far away it is. */
export interface SeenPoint {
  at: Vec3;
  t: number;
}

/** The phase of a camera ray that met the shape, as the shader counts them. */
const HIT = 3;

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
  const m = camera.invProjView;
  const point = (x: number, y: number, z: number): Vec3 => {
    const w = m[3] * x + m[7] * y + m[11] * z + m[15];
    return [0, 1, 2].map(
      (r) => (m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r]) / w,
    ) as Vec3;
  };
  const out: SeenPoint[] = [];
  for (let i = 0; i < columns * rows; i++) {
    if ((u[i * 4 + 2] & 15) !== HIT) continue;
    const x = (((i % columns) + 0.5) / columns) * 2 - 1;
    const y = ((Math.floor(i / columns) + 0.5) / rows) * 2 - 1;
    const near = point(x, y, -1);
    const far = point(x, y, 1);
    const d = far.map((v, a) => v - near[a]);
    const len = Math.hypot(...d);
    const t = f[i * 4];
    out.push({
      at: camera.eye.map((e, a) => e + (d[a] / len) * t) as Vec3,
      t,
    });
  }
  return out;
}

const middle = (values: number[]): number =>
  [...values].sort((a, b) => a - b)[values.length >> 1];
const holds = ({ lo, h, dim }: RealLightGrid, at: Vec3): boolean =>
  at.every((x, a) => x >= lo[a] + h && x <= lo[a] + (dim[a] - 1) * h);
const cellPixels = (h: number, pixelAngle: number, s: SeenPoint): number =>
  h / (pixelAngle * s.t);

/** What a view sees of a copy whose cells are too coarse for it, or null when
 * that is too little to bother. */
function tooCoarse(
  grid: RealLightGrid,
  seen: readonly SeenPoint[],
  pixelAngle: number,
): SeenPoint[] | null {
  const coarse = seen.filter(
    (s) => holds(grid, s.at) && cellPixels(grid.h, pixelAngle, s) > CELL_PIXELS,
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

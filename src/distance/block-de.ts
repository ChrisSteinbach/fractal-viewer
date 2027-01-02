/**
 * Shapes made of blocks, searched by their boxes, in 3D and 4D alike.
 *
 * The other searches put a ball round every piece of a shape. Round a cube it
 * reaches 1.7 times as far as the sides do, and round a 4D cube twice as far. So
 * whoever looks through an opening of a sponge keeps meeting the balls of blocks
 * beside the way. Each has to be taken apart before it can be dismissed, and
 * where there is no time for that, the opening closes.
 *
 * Where a map only shrinks, shifts and mirrors along the axes, it takes a box to
 * a box. The shape is then a tree of boxes, and the distance to a box is as
 * cheap as the one to a ball. The search follows the nearest pieces, and drops
 * on sight whatever lies further than the best answer so far.
 *
 * WHICH SHAPES. Every corner of the box has to belong to the shape. Such a piece
 * reaches as far as its box says, so a piece that is not followed any further
 * can be taken for its box. A tetrahedron leaves most of its box empty and keeps
 * the search by balls. So does every shape with a turned or folded map, a
 * kaleidoscope, a schedule, chaos or condensation.
 *
 * ONE SEARCH FOR 3D AND 4D: a 3D shape is a 4D one without end along w.
 *
 * Real light uses it (`surface-de-gpu.ts`). {@link blockDistance} is the CPU
 * version that {@link blockSearchWgsl} is held to, by `npm run bench:gpu`.
 * What it saves: docs/surface-real-light.md.
 */
import { SURFACE_FOLD_NONE, type SurfaceDE } from "../bounds/surface-de-state";
import type { SurfaceDE4 } from "../bounds/surface-de-state-4d";
import { stepSector } from "./surface-de-query";

/** Four numbers, one per axis. */
type Lanes = [number, number, number, number];

/** A shape as a tree of boxes. */
export interface BlockTree {
  /** The box round the whole shape: its middle, and half its sides. */
  middle: Lanes;
  half: Lanes;
  /** For each map of the shape, where the middle of its piece lies in that box
   * and half the piece's sides, both as shares of `half`. A side the map
   * mirrors is negative. */
  pieces: { at: Lanes; size: Lanes; hidden: boolean }[];
}

/** Pieces a search follows at a time. */
const FOLLOWED = 4;
/** Half the length of a 3D shape along w, in world units. */
const ENDLESS = 1e6;
/** A turn this small is rounding. */
const STRAIGHT = 1e-9;
/** How near a corner has to be to count as one, as a share of `half`. */
const CORNER = 1e-6;
/** The smallest side a box may have, as a share of its longest: a flat shape
 * has none. */
const THIN = 1e-6;

/** What a map does along each axis: it takes x to `size * x + shift`. */
interface Straight {
  size: number[];
  shift: number[];
}

/** A map as {@link Straight}, from the inverse that the searches work with, or
 * null if it does more than that. */
function straight(
  map: SurfaceDE["maps"][number] | SurfaceDE4["maps"][number],
): Straight | null {
  if (map.foldKind !== SURFACE_FOLD_NONE) return null;
  const { invM, invT, postInvM, postInvT } = map;
  const d = invT.length;
  const size: number[] = [];
  const shift: number[] = [];
  for (let r = 0; r < d; r++) {
    let to = invT[r];
    const row = Array.from({ length: d }, (_, c) => {
      if (!postInvM) return invM[r * d + c];
      let sum = 0;
      for (let k = 0; k < d; k++) sum += invM[r * d + k] * postInvM[k * d + c];
      return sum;
    });
    if (postInvT) {
      for (let k = 0; k < d; k++) to += invM[r * d + k] * postInvT[k];
    }
    const along = row[r];
    if (!(Math.abs(along) > 1)) return null;
    if (row.some((x, c) => c !== r && Math.abs(x) > STRAIGHT * Math.abs(along)))
      return null;
    size.push(1 / along);
    shift.push(-to / along);
  }
  return { size, shift };
}

/** Whether every corner of the box is a point of the shape: whether one of the
 * maps takes some corner there that is one as well. */
function filledCorners(pieces: BlockTree["pieces"], d: number): boolean {
  const all = 1 << d;
  const from: number[][] = Array.from({ length: all }, () => []);
  for (const { at, size } of pieces) {
    for (let corner = 0; corner < all; corner++) {
      let to = 0;
      for (let r = 0; r < d && to >= 0; r++) {
        const x = at[r] + size[r] * ((corner >> r) & 1 ? 1 : -1);
        if (Math.abs(Math.abs(x) - 1) > CORNER) to = -1;
        else if (x > 0) to |= 1 << r;
      }
      if (to >= 0) from[to].push(corner);
    }
  }
  let filled = from.map(() => true);
  for (let round = 0; round < all; round++) {
    filled = from.map((corners) => corners.some((corner) => filled[corner]));
  }
  return filled.every(Boolean);
}

/** The inverse sector step, as rows of a rotation matrix in either dimension. */
function sectorRows(symmetry: SurfaceDE["symmetry"] | SurfaceDE4["symmetry"]) {
  if ("stepBack" in symmetry) {
    return [0, 4, 8, 12].map((offset) =>
      symmetry.stepBack.slice(offset, offset + 4),
    );
  }
  const axes = [0, 1, 2];
  const columns = axes.map((axis) => {
    const input = axes.map((r) => Number(axis === r));
    const out: number[] = [];
    stepSector(
      symmetry.plane,
      symmetry.stepCos,
      symmetry.stepSin,
      input[0],
      input[1],
      input[2],
      out,
    );
    return out;
  });
  return axes.map((r) => columns.map((column) => column[r]));
}

/** A signed axis permutation can be pushed through a box map when the
 * conjugated map belongs to the same set. Pushing every sector to the root
 * box then leaves exactly the original tree, at every depth. */
function invariantSectors(
  symmetry: SurfaceDE["symmetry"] | SurfaceDE4["symmetry"],
  maps: Straight[],
  hidden: boolean[],
): boolean {
  const rows = sectorRows(symmetry);
  const from = rows.map((row) =>
    row.findIndex((value) => Math.abs(Math.abs(value) - 1) <= STRAIGHT),
  );
  if (from.includes(-1) || new Set(from).size !== rows.length) return false;
  if (
    rows.some((row, r) =>
      row.some((value, c) => c !== from[r] && Math.abs(value) > STRAIGHT),
    )
  ) {
    return false;
  }
  const signs = rows.map((row, r) => Math.sign(row[from[r]]));
  return maps.every((map, j) => {
    const size = from.map((axis) => map.size[axis]);
    const shift = from.map((axis, r) => signs[r] * map.shift[axis]);
    return maps.some(
      (other, k) =>
        hidden[j] === hidden[k] &&
        size.every((value, r) => Math.abs(other.size[r] - value) <= STRAIGHT) &&
        shift.every((value, r) => Math.abs(other.shift[r] - value) <= STRAIGHT),
    );
  });
}

const known = new WeakMap<SurfaceDE | SurfaceDE4, { tree: BlockTree | null }>();

/** The shape as a tree of boxes, or null if it is none. */
export function blockTree(
  de: SurfaceDE | SurfaceDE4,
  allowInvariantSectors = false,
): BlockTree | null {
  if (de.symmetry.order > 1 && !allowInvariantSectors) return null;
  let found = known.get(de);
  if (!found) {
    found = { tree: makeTree(de) };
    known.set(de, found);
  }
  return found.tree;
}

function makeTree(de: SurfaceDE | SurfaceDE4): BlockTree | null {
  if (de.maps.length === 0 || de.schedule || de.condensation || de.chaos) {
    return null;
  }
  const maps: Straight[] = [];
  for (const map of de.maps) {
    const found = straight(map);
    if (!found) return null;
    maps.push(found);
  }
  const hidden = de.maps.map((map) => map.rootHidden === true);
  if (de.symmetry.order > 1 && !invariantSectors(de.symmetry, maps, hidden)) {
    return null;
  }
  const d = maps[0].size.length;
  const center: ArrayLike<number> =
    "boundCenter" in de ? de.boundCenter : [0, 0, 0, 0];
  const middle: Lanes = [0, 0, 0, 0];
  const half: Lanes = [ENDLESS, ENDLESS, ENDLESS, ENDLESS];
  for (let r = 0; r < d; r++) {
    // From the ball inward: what holds the shape still does after every map
    // has been applied to it, and it shrinks to the tightest there is.
    let lo = center[r] - de.boundingRadius;
    let hi = center[r] + de.boundingRadius;
    for (let round = 0; round < 200; round++) {
      let less = Infinity;
      let more = -Infinity;
      for (const { size, shift } of maps) {
        const a = size[r] * lo + shift[r];
        const b = size[r] * hi + shift[r];
        less = Math.min(less, a, b);
        more = Math.max(more, a, b);
      }
      const still =
        Math.abs(less - lo) + Math.abs(more - hi) < 1e-13 * (hi - lo);
      lo = less;
      hi = more;
      if (still) break;
    }
    middle[r] = (lo + hi) / 2;
    half[r] = (hi - lo) / 2;
  }
  const longest = Math.max(...half.slice(0, d));
  if (!(longest > 0)) return null;
  // A flat shape gets some thickness, and all its pieces get the same.
  const flat = half.map((side) => side < THIN * longest);
  for (let r = 0; r < d; r++) if (flat[r]) half[r] = THIN * longest;
  const pieces = maps.map(({ size, shift }, j) => {
    const at: Lanes = [0, 0, 0, 0];
    const sides: Lanes = [1, 1, 1, 1];
    for (let r = 0; r < d; r++) {
      if (flat[r]) continue;
      at[r] = (size[r] * middle[r] + shift[r] - middle[r]) / half[r];
      sides[r] = size[r];
    }
    return { at, size: sides, hidden: hidden[j] };
  });
  return filledCorners(pieces, d) ? { middle, half, pieces } : null;
}

/** A place in the frame of a piece, that piece's half sides in the world, and
 * how far outside its box the place is: negative inside. */
interface Followed {
  place: number[];
  sides: number[];
  off: number;
}

/** From `place` to the box in the middle of its frame at `at`, half `size` as
 * large as the frame's own. */
function boxOff(
  { place, sides }: Pick<Followed, "place" | "sides">,
  at: Lanes,
  size: Lanes,
): number {
  let out = 0;
  let most = -Infinity;
  for (let r = 0; r < 4; r++) {
    const x = sides[r] * (Math.abs(place[r] - at[r]) - Math.abs(size[r]));
    if (x > 0) out += x * x;
    most = Math.max(most, x);
  }
  return most > 0 ? Math.sqrt(out) : most;
}

/**
 * The distance from `q`, a point in the frame of the shape's maps, to the
 * pieces `levels` maps deep. It is never more than that. Anything that is not
 * under `reach` means "no nearer than `reach`".
 */
export function blockDistance(
  tree: BlockTree,
  q: ArrayLike<number>,
  levels: number,
  reach = Infinity,
): number {
  const { middle, half, pieces } = tree;
  const whole: Followed = {
    place: middle.map((m, r) => ((q[r] ?? 0) - m) / half[r]),
    sides: half,
    off: 0,
  };
  whole.off = boxOff(whole, [0, 0, 0, 0], [1, 1, 1, 1]);
  let best = reach;
  let followed = [whole];
  for (let level = 0; level < levels; level++) {
    const next: { off: number; from: Followed; j: number }[] = [];
    for (const from of followed) {
      if (from.off >= best) continue;
      for (let j = 0; j < pieces.length; j++) {
        if (level === 0 && pieces[j].hidden) continue;
        const off = boxOff(from, pieces[j].at, pieces[j].size);
        if (off >= best) continue;
        const slot = next.findIndex((other) => off < other.off);
        next.splice(slot < 0 ? next.length : slot, 0, { off, from, j });
        if (next.length <= FOLLOWED) continue;
        // One too many: its box has to do.
        const left = next.pop()!.off;
        if (left > 0) best = Math.min(best, left);
      }
    }
    followed = next.map(({ off, from, j }) => {
      const { at, size } = pieces[j];
      return {
        place: from.place.map((x, r) => (x - at[r]) / size[r]),
        sides: from.sides.map((x, r) => x * Math.abs(size[r])),
        off,
      };
    });
    if (followed.length === 0) break;
  }
  return followed.reduce((least, { off }) => Math.min(least, off), best);
}

/** The distance from `p` to a shape made of blocks, as the kernels answer it:
 * through its final affine map, and as deep as its other searches go. */
export function estimateBlockDistance(
  de: Pick<SurfaceDE | SurfaceDE4, "final" | "maxDepth">,
  tree: BlockTree,
  p: ArrayLike<number>,
): number {
  const { final } = de;
  if (!final) return blockDistance(tree, p, de.maxDepth);
  const { invM, invT, sigmaMin } = final;
  const d = invT.length;
  const q = Array.from({ length: d }, (_, r) => {
    let sum = invT[r];
    for (let c = 0; c < d; c++) sum += invM[r * d + c] * p[c];
    return sum;
  });
  return blockDistance(tree, q, de.maxDepth) * sigmaMin;
}

/** The most maps a shape on the GPU has. */
export const BLOCK_PIECES = 48;

/** {@link BlockTree} as `blockTree` in {@link blockSearchWgsl}; all zero without
 * one, which says that the shape is none. */
export function packBlocks(tree: BlockTree | null): ArrayBuffer {
  const out = new Float32Array(4 * (2 + 2 * BLOCK_PIECES));
  if (!tree || tree.pieces.length > BLOCK_PIECES) return out.buffer;
  out.set(tree.middle, 0);
  out.set(tree.half, 4);
  tree.pieces.forEach(({ at, size }, j) => {
    out.set(at, 8 + 8 * j);
    out.set(size, 12 + 8 * j);
  });
  return out.buffer;
}

const SLOTS = [0, 1, 2, 3];

/**
 * {@link blockDistance} in WGSL, as `blockDistance(q, levels, reach, enough)`.
 * An answer under `enough` may be rough. `hide` is the text that skips map `j`
 * at a `level` where the shape does not draw it.
 */
export const blockSearchWgsl = (
  binding: number,
  hide: (indent: string, level: string) => string,
): string => /* wgsl */ `
// A SHAPE MADE OF BLOCKS as a tree of boxes (block-de.ts): the box round the
// whole shape, and for each map where its piece lies in there, as shares of
// that box. \`half\` is zero for every other shape.
struct BlockPiece {
  at: vec4f,
  size: vec4f,
}
struct BlockTree {
  middle: vec4f,
  half: vec4f,
  pieces: array<BlockPiece, ${String(BLOCK_PIECES)}>,
}
@group(0) @binding(${String(binding)}) var<uniform> blockTree: BlockTree;

// How far outside a box a place is, negative inside.
fn blockOff(place: vec4f, sides: vec4f, at: vec4f, size: vec4f) -> f32 {
  let x = sides * (abs(place - at) - abs(size));
  let most = max(max(x.x, x.y), max(x.z, x.w));
  return select(most, length(max(x, vec4f(0.0))), most > 0.0);
}

fn blockDistance(q: vec4f, levels: u32, reach: f32, enough: f32) -> f32 {
  var best = reach;
  // The pieces that are followed, the nearest first: the place in the piece's
  // frame, its half sides in the world, and how far outside it the place is.
  var place0 = (q - blockTree.middle) / blockTree.half;
  var sides0 = blockTree.half;
  var off0 = blockOff(place0, sides0, vec4f(0.0), vec4f(1.0));
${SLOTS.slice(1)
  .map(
    (s) => `  var place${s} = place0;
  var sides${s} = sides0;
  var off${s} = 1.0e30;
`,
  )
  .join("")}  for (var level = 0u; level < levels; level++) {
    // They are in order, so none is left where the first is no use.
    if (off0 >= best) {
      break;
    }
${SLOTS.map((s) => `    var next${s} = 1.0e30;\n    var from${s} = 0u;\n`).join("")}    for (var c = 0u; c < ${String(FOLLOWED)}u; c++) {
      var place = place0;
      var sides = sides0;
      var off = off0;
${SLOTS.slice(1)
  .map(
    (s) => `      if (c == ${s}u) {
        place = place${s};
        sides = sides${s};
        off = off${s};
      }
`,
  )
  .join("")}      if (off >= best) {
        break;
      }
      for (var j = 0u; j < params.mapCount; j++) {
${hide("        ", "level")}        var key = blockOff(place, sides, blockTree.pieces[j].at, blockTree.pieces[j].size);
        if (key >= best) {
          continue;
        }
        var id = c * ${String(BLOCK_PIECES)}u + j;
${SLOTS.map(
  (s) => `        if (key < next${s}) {
          let worse = next${s};
          let was = from${s};
          next${s} = key;
          from${s} = id;
          key = worse;
          id = was;
        }
`,
).join("")}        // What is left is one too many: its box has to do.
        if (key > 0.0) {
          best = min(best, key);
        }
      }
    }
    if (best < enough) {
      return best;
    }
${SLOTS.map(
  (
    s,
  ) => `    let piece${s} = blockTree.pieces[from${s} % ${String(BLOCK_PIECES)}u];
    let chain${s} = from${s} / ${String(BLOCK_PIECES)}u;
    let into${s} = (select(select(place0, place1, chain${s} == 1u), select(place2, place3, chain${s} == 3u), chain${s} > 1u) - piece${s}.at) / piece${s}.size;
    let left${s} = select(select(sides0, sides1, chain${s} == 1u), select(sides2, sides3, chain${s} == 3u), chain${s} > 1u) * abs(piece${s}.size);
`,
).join("")}${SLOTS.map(
  (s) => `    place${s} = into${s};
    sides${s} = left${s};
    off${s} = next${s};
`,
).join("")}  }
  return min(best, off0);
}
`;

/**
 * The five 4D polytopes among the presets: their corners, their edges, and
 * which of them a scene is made of.
 *
 * Every such preset is a flake: each of its maps shrinks all of 4-space
 * towards one corner, so the shape touches the polytope exactly at its corners
 * and stays inside it. The Points view draws the edges around the cloud
 * (`src/app/guides.ts`), turned by the same rotation. That is what makes the
 * turning read as 4D: it changes the lengths and angles of the drawn edges as no
 * motion of a solid thing in three dimensions could.
 */
import { applyAffine4, composeAffine4, toTransform4 } from "./affine4";
import type { Transform } from "./types";
import type { Vec4 } from "./vec";
import { isActiveVariation } from "./variation-families";

export interface Polytope {
  readonly corners: Vec4[];
  /** Pairs of corners. */
  readonly edges: [Vec4, Vec4][];
}

/**
 * The regular 4-simplex (5-cell), circumradius 1: an alternated-cube
 * tetrahedron sitting in the `w = −1/4` hyperplane plus the apex on the `+w`
 * axis. With `s = √5/4` each corner is a unit vector, and every pair meets at
 * the regular-simplex angle `arccos(−1/4)`. All 10 pairs are edges.
 */
export const PENTATOPE = polytope(pentatopeCorners());

/** The 4-cube: every sign choice of `(±0.65)⁴`, circumradius 1.3. Its 32
 * edges join the pairs that differ in one coordinate. The best-known 4D
 * wireframe of all. */
export const TESSERACT = polytope(tesseractCorners(0.65));

/** The 16-cell (4D cross-polytope): `±1.3` on each axis, the reach of the 3D
 * octahedron flake. Its 24 edges are all pairs but the four opposite ones. */
export const SIXTEEN_CELL = polytope(sixteenCellCorners(1.3));

/** The 24-cell: all permutations of `(±1, ±1, 0, 0)`, scaled to circumradius
 * 1.4, the reach of the 3D icosahedron flake. Each corner has eight nearest
 * neighbours, which makes 96 edges, all as long as the circumradius. */
export const TWENTY_FOUR_CELL = polytope(twentyFourCellCorners(1.4));

/** The 3×3 duoprism, circumradius 1.3: a triangle in the xy-plane times one in
 * the zw-plane. Its 18 edges are each triangle's three, once for every corner
 * of the other. */
export const DUOPRISM = polytope(duoprismCorners(1.3));

const POLYTOPES = [
  PENTATOPE,
  TESSERACT,
  SIXTEEN_CELL,
  TWENTY_FOUR_CELL,
  DUOPRISM,
];

/** How far a map may move a corner and still be said to hold it: more than a
 * saved scene's rounding does, and less than an edit that shows. */
const HELD = 1e-3;

/**
 * The polytope that a scene's maps make, or null.
 *
 * A map belongs to a corner if it leaves that corner where it is. A scene
 * belongs to a polytope while more than half of its maps and more than half of
 * the corners are such pairs. So the preset's scene still does after a map or
 * two were moved, taken out or added, and its wireframe shows what the edit
 * did. The corners have to reach into the fourth dimension: a 3D octahedron has
 * six of the 16-cell's eight, and is none.
 *
 * It is a matter of the maps alone. How a scene was opened makes no difference,
 * and what else it does to its cloud is for the caller to ask.
 */
export function polytopeOf(transforms: readonly Transform[]): Polytope | null {
  const maps = transforms
    .filter(isPlain)
    .map((transform) => composeAffine4(toTransform4(transform)));
  const isMadeOf = ({ corners }: Polytope): boolean => {
    const held = new Set(
      maps.map((map) =>
        corners.find(
          (corner) => distance(applyAffine4(map, ...corner), corner) < HELD,
        ),
      ),
    );
    held.delete(undefined);
    return (
      held.size > Math.max(corners.length, transforms.length) / 2 &&
      [...held].some((corner) => corner?.[3] !== 0)
    );
  };
  return POLYTOPES.find(isMadeOf) ?? null;
}

/** Whether nothing bends or replaces what the map does by its position,
 * rotation and scale. */
function isPlain({ variations, post, emitter }: Transform): boolean {
  return !variations?.some(isActiveVariation) && !post && !emitter;
}

function distance(a: Vec4, b: Vec4): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2], a[3] - b[3]);
}

/**
 * The polytope with these corners. An edge is every pair whose distance ties
 * (within floating-point tolerance) the smallest there is. In each of the five
 * that smallest distance is the edge length, and the next one up is at least a
 * quarter longer, so no diagonal can get in.
 */
function polytope(corners: Vec4[]): Polytope {
  const pairs = corners.flatMap((a, i) =>
    corners.slice(i + 1).map((b): [Vec4, Vec4] => [a, b]),
  );
  const edge = Math.min(...pairs.map(([a, b]) => distance(a, b)));
  return {
    corners,
    edges: pairs.filter(([a, b]) => distance(a, b) <= edge * (1 + 1e-9)),
  };
}

function pentatopeCorners(): Vec4[] {
  const s = Math.sqrt(5) / 4;
  return [
    [s, s, s, -1 / 4],
    [s, -s, -s, -1 / 4],
    [-s, s, -s, -1 / 4],
    [-s, -s, s, -1 / 4],
    [0, 0, 0, 1],
  ];
}

function tesseractCorners(h: number): Vec4[] {
  const out: Vec4[] = [];
  for (const x of [-h, h]) {
    for (const y of [-h, h]) {
      for (const z of [-h, h]) {
        for (const w of [-h, h]) {
          out.push([x, y, z, w]);
        }
      }
    }
  }
  return out;
}

function sixteenCellCorners(r: number): Vec4[] {
  return [
    [r, 0, 0, 0],
    [-r, 0, 0, 0],
    [0, r, 0, 0],
    [0, -r, 0, 0],
    [0, 0, r, 0],
    [0, 0, -r, 0],
    [0, 0, 0, r],
    [0, 0, 0, -r],
  ];
}

function twentyFourCellCorners(r: number): Vec4[] {
  const s = r / Math.SQRT2;
  const out: Vec4[] = [];
  for (let i = 0; i < 4; i++) {
    for (let j = i + 1; j < 4; j++) {
      for (const si of [-1, 1]) {
        for (const sj of [-1, 1]) {
          const v: Vec4 = [0, 0, 0, 0];
          v[i] = si * s;
          v[j] = sj * s;
          out.push(v);
        }
      }
    }
  }
  return out;
}

function duoprismCorners(circumradius: number): Vec4[] {
  const r = circumradius / Math.SQRT2;
  const out: Vec4[] = [];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * 2 * Math.PI;
    for (let j = 0; j < 3; j++) {
      const b = (j / 3) * 2 * Math.PI;
      out.push([
        r * Math.cos(a),
        r * Math.sin(a),
        r * Math.cos(b),
        r * Math.sin(b),
      ]);
    }
  }
  return out;
}

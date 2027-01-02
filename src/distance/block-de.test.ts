import { composeAffine } from "../shape/affine";
import { composeAffine4, toTransform4 } from "../shape/affine4";
import {
  BLOCK_PIECES,
  blockDistance,
  blockTree,
  estimateBlockDistance,
  packBlocks,
} from "./block-de";
import { presetTransforms, type Preset } from "../examples/presets-catalog";
import { mulberry32 } from "../shape/rng";
import { buildSurfaceDE } from "./surface-de-build";
import { buildSurfaceDE4 } from "./surface-de-build-4d";
import type { Transform } from "../shape/types";
import type { Vec3 } from "../shape/vec";

const map = (position: Vec3, scale: Vec3): Transform => ({
  id: 0,
  position,
  rotation: [0, 0, 0],
  scale,
});

/** Eight uneven boxes in the corners of the one from -1 to 1, every other one
 * mirrored, and the whole thing moved off center. */
const UNEVEN: Transform[] = [-1, 1].flatMap((x) =>
  [-1, 1].flatMap((y) =>
    [-1, 1].map((z) => {
      const scale: Vec3 = [
        x > 0 ? 0.45 : 0.3,
        0.4 * x * y,
        z > 0 ? 0.25 : -0.5,
      ];
      const off: Vec3 = [2, -1, 0.5];
      return map(
        [x, y, z].map(
          (side, r) =>
            off[r] * (1 - scale[r]) + side * (1 - Math.abs(scale[r])),
        ) as Vec3,
        scale,
      );
    }),
  ),
);

/** The distance to every single box `levels` maps deep, from the maps alone:
 * `root` is the box round the whole shape. */
function everyBox(
  maps: readonly { m: number[]; t: ArrayLike<number> }[],
  root: { middle: number[]; half: number[] },
  levels: number,
): (q: readonly number[]) => number {
  const d = root.middle.length;
  let boxes = [root];
  for (let level = 0; level < levels; level++) {
    boxes = boxes.flatMap(({ middle, half }) =>
      maps.map(({ m, t }) => ({
        middle: middle.map((x, r) => m[r * d + r] * x + t[r]),
        half: half.map((h, r) => Math.abs(m[r * d + r]) * h),
      })),
    );
  }
  return (q) =>
    Math.min(
      ...boxes.map(({ middle, half }) => {
        const off = q.map((x, r) => Math.abs(x - middle[r]) - half[r]);
        const most = Math.max(...off);
        return most > 0 ? Math.hypot(...off.map((x) => Math.max(x, 0))) : most;
      }),
    );
}

const cube = (d: number, half: number) => ({
  middle: Array<number>(d).fill(0),
  half: Array<number>(d).fill(half),
});
const affine4 = (t: Transform) => composeAffine4(toTransform4(t));

/** Points in and around the shape. */
function points(
  { middle, half }: { middle: number[]; half: number[] },
  count: number,
): number[][] {
  const random = mulberry32(11);
  return Array.from({ length: count }, () =>
    middle.map((m, r) => m + (2 * random() - 1) * (1.2 * half[r] + 0.05)),
  );
}

describe("blockTree", () => {
  it.each<[Preset, number]>([
    ["menger", 20],
    ["jerusalem", 20],
  ])("takes %s apart into %i boxes", (preset, pieces) => {
    const tree = blockTree(buildSurfaceDE(presetTransforms(preset)));
    expect(tree?.pieces).toHaveLength(pieces);
  });

  it.each<[Preset, number]>([
    ["tesseract", 16],
    ["hyperMenger", 48],
  ])("takes the 4D %s apart into %i boxes", (preset, pieces) => {
    const tree = blockTree(buildSurfaceDE4(presetTransforms(preset)));
    expect(tree?.pieces).toHaveLength(pieces);
  });

  it("finds the box that just holds the shape", () => {
    const tree = blockTree(buildSurfaceDE(UNEVEN))!;
    [2, -1, 0.5].forEach((x, r) => expect(tree.middle[r]).toBeCloseTo(x, 9));
    [1, 1, 1].forEach((x, r) => expect(tree.half[r]).toBeCloseTo(x, 9));
  });

  it("leaves a shape alone that does not fill the corners of its box", () => {
    expect(
      blockTree(buildSurfaceDE(presetTransforms("sierpinski"))),
    ).toBeNull();
    expect(
      blockTree(buildSurfaceDE4(presetTransforms("pentatope"))),
    ).toBeNull();
  });

  it("leaves a sponge with a turned map alone", () => {
    const maps = presetTransforms("menger");
    maps[3] = { ...maps[3], rotation: [0, 1, 0] };
    expect(blockTree(buildSurfaceDE(maps))).toBeNull();
  });

  it("leaves a sponge with a folded map alone", () => {
    const maps = presetTransforms("menger");
    maps[3] = { ...maps[3], variations: [{ type: "boxfold", weight: 1 }] };
    expect(blockTree(buildSurfaceDE(maps))).toBeNull();
  });

  it("reuses the Menger boxes for quarter-turn sectors in Real light", () => {
    const maps = presetTransforms("menger");
    const plain = blockTree(buildSurfaceDE(maps))!;
    const sector = buildSurfaceDE(maps, null, { order: 4, plane: "xz" });

    expect(blockTree(sector)).toBeNull();
    const reused = blockTree(sector, true)!;
    expect(reused.pieces).toHaveLength(20);
    expect(blockDistance(reused, [0.2, 0.3, 0.4], 4)).toBeCloseTo(
      blockDistance(plain, [0.2, 0.3, 0.4], 4),
      9,
    );
  });

  it("reuses Hyper-Menger boxes when the fourth axis turns into the first", () => {
    const maps = presetTransforms("hyperMenger");
    const plain = blockTree(buildSurfaceDE4(maps))!;
    const sector = buildSurfaceDE4(maps, null, { order: 4, plane: "xw" });

    const reused = blockTree(sector, true)!;
    expect(reused.pieces).toHaveLength(48);
    expect(blockDistance(reused, [0.2, 0.3, 0.4, -0.5], 4)).toBeCloseTo(
      blockDistance(plain, [0.2, 0.3, 0.4, -0.5], 4),
      9,
    );
  });

  it("keeps sector search for a quarter-turn sponge with an asymmetric cut", () => {
    const de = buildSurfaceDE(presetTransforms("menger"), null, {
      order: 4,
      plane: "xz",
    });
    de.maps[0].rootHidden = true;

    expect(blockTree(de, true)).toBeNull();
  });

  it("leaves a sponge in a kaleidoscope alone", () => {
    const de = buildSurfaceDE(presetTransforms("menger"), null, {
      order: 3,
      plane: "xz",
    });
    expect(blockTree(de, true)).toBeNull();
  });
});

describe("blockDistance", () => {
  it("is the distance to the nearest of a sponge's 400 boxes", () => {
    const maps = presetTransforms("menger");
    const tree = blockTree(buildSurfaceDE(maps))!;
    const root = cube(3, 0.75);
    const exact = everyBox(maps.map(composeAffine), root, 2);
    for (const q of points(root, 400)) {
      expect(blockDistance(tree, q, 2)).toBeCloseTo(exact(q), 9);
    }
  });

  it("is the distance to the nearest of a 4D sponge's 2304 boxes", () => {
    const maps = presetTransforms("hyperMenger");
    const tree = blockTree(buildSurfaceDE4(maps))!;
    const root = cube(4, 0.75);
    const exact = everyBox(maps.map(affine4), root, 2);
    for (const q of points(root, 150)) {
      expect(blockDistance(tree, q, 2)).toBeCloseTo(exact(q), 9);
    }
  });

  it("is exact for uneven and mirrored boxes", () => {
    const tree = blockTree(buildSurfaceDE(UNEVEN))!;
    const root = { middle: [2, -1, 0.5], half: [1, 1, 1] };
    const exact = everyBox(UNEVEN.map(composeAffine), root, 3);
    for (const q of points(root, 300)) {
      expect(blockDistance(tree, q, 3)).toBeCloseTo(exact(q), 9);
    }
  });

  it("is exact for a flat shape", () => {
    const carpet = [-1, 0, 1].flatMap((x) =>
      [-1, 0, 1]
        .filter((z) => x !== 0 || z !== 0)
        .map((z) => map([0.5 * x, 0.2, 0.5 * z], [1 / 3, 1 / 3, 1 / 3])),
    );
    const tree = blockTree(buildSurfaceDE(carpet))!;
    const root = { middle: [0, 0.3, 0], half: [0.75, 0, 0.75] };
    const exact = everyBox(carpet.map(composeAffine), root, 3);
    for (const q of points(root, 200)) {
      // It has a thickness, a millionth of its size.
      expect(blockDistance(tree, q, 3)).toBeCloseTo(exact(q), 5);
    }
  });

  it("answers with the reach where nothing is nearer", () => {
    const tree = blockTree(buildSurfaceDE(presetTransforms("menger")))!;
    for (const q of points(cube(3, 0.75), 100)) {
      const far = blockDistance(tree, q, 6);
      expect(blockDistance(tree, q, 6, 0.01)).toBe(Math.min(far, 0.01));
    }
  });

  it("leaves out the piece of a hidden map, but not its share of the rest", () => {
    const maps = presetTransforms("menger");
    const corner = maps.findIndex(({ position }) =>
      position.every((x) => x < 0),
    );
    maps[corner] = { ...maps[corner], opacity: 0 };
    const tree = blockTree(buildSurfaceDE(maps))!;
    // The whole piece in that corner is gone.
    expect(blockDistance(tree, [-0.7, -0.7, -0.7], 6)).toBeGreaterThan(0.1);
    // The piece beside it still has a corner of its own there.
    expect(blockDistance(tree, [-0.7, -0.7, -0.2], 6)).toBeLessThan(0.01);
  });

  it("goes through a final map", () => {
    const maps = presetTransforms("menger");
    const half: Transform = { ...map([1, 0, 0], [0.5, 0.5, 0.5]), id: 9 };
    const de = buildSurfaceDE(maps, half);
    // From 0.3 above the top of a sponge of half the size, moved by 1.
    const p: Vec3 = [1.3, 0.375 + 0.3, 0.3];
    expect(estimateBlockDistance(de, blockTree(de)!, p)).toBeCloseTo(0.3, 6);
  });
});

describe("packBlocks", () => {
  it("is all zero for a shape that is not made of blocks", () => {
    const packed = new Float32Array(packBlocks(null));
    expect(packed).toHaveLength(8 + 8 * BLOCK_PIECES);
    expect(packed.every((x) => x === 0)).toBe(true);
  });

  it("holds the most maps a shape has on the GPU", () => {
    const tree = blockTree(buildSurfaceDE4(presetTransforms("hyperMenger")))!;
    const packed = new Float32Array(packBlocks(tree));
    expect(tree.pieces).toHaveLength(BLOCK_PIECES);
    expect([...packed.slice(-8)]).toEqual(
      [...tree.pieces.at(-1)!.at, ...tree.pieces.at(-1)!.size].map(Math.fround),
    );
  });
});

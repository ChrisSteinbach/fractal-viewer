/**
 * The shapes of the ready-made scenes (`surface-lighting-starters.ts`). They
 * are scene-only factories, not menu keys: nothing here is a `Preset`.
 */

import { STAR_PRISM_SHAPE } from "../shape/shapes";
import type { Transform } from "../shape/types";
import type { Vec3 } from "../shape/vec";

/** A ring of the {@link christmasTree}: so many branches, each so much of the
 * whole tree's size and pointing so far below the horizontal. */
const TREE_RING = 7;
const TREE_BRANCH_SIZE = 0.4;
const TREE_BRANCH_DROOP = 0.12;

/** The tree's baubles in rings from the lowest up: height, and how many. */
const TREE_BAUBLES = [
  [-0.62, 5],
  [-0.2, 5],
  [0.18, 4],
  [0.5, 3],
] as const;

/**
 * The fir of the ready-made Christmas Tree: every branch is the whole tree
 * again. One map sets the tree, a little smaller, on top of its first ring of
 * branches, and seven lay it down as that ring. So each ring is a smaller copy
 * of the one below it, a quarter of a gap further round. It stands from
 * y = -1 to 1, without the star.
 *
 * The rest are fixed shapes (emitters): a piece of trunk, which the first map
 * stacks into a whole one and the ring turns into twigs, a star and seventeen
 * baubles. Xaos rows say what may copy them:
 *
 * - The star goes to the tip of every branch, but not up with the tree above
 *   the first ring. That would put a smaller star inside it for every ring,
 *   each turned another way, and their points stick out of its sides.
 * - The baubles go nowhere, or every twig would carry all seventeen. Eight is
 *   the most one shape holds, so they are three.
 */
export function christmasTree(): Transform[] {
  const gap = (2 * Math.PI) / TREE_RING;
  const still = { rotation: [0, 0, 0] as Vec3, scale: [1, 1, 1] as Vec3 };
  const above: Omit<Transform, "id"> = {
    position: [0, 0.17, 0],
    rotation: [0, -gap / 4, 0],
    scale: [0.83, 0.83, 0.83],
    // What spreads the points evenly: 0.83^3 to 0.4^3 for each branch.
    weight: 9,
    colorIndex: 0,
  };
  const ring = Array.from({ length: TREE_RING }, (_, i) => {
    const around = (i + 0.25) * gap;
    const reach = TREE_BRANCH_SIZE * Math.cos(TREE_BRANCH_DROOP);
    return {
      position: [
        reach * Math.cos(around),
        -0.8 - TREE_BRANCH_SIZE * Math.sin(TREE_BRANCH_DROOP),
        reach * Math.sin(around),
      ] as Vec3,
      rotation: [0, -around, -Math.PI / 2 - TREE_BRANCH_DROOP] as Vec3,
      scale: [TREE_BRANCH_SIZE, TREE_BRANCH_SIZE, TREE_BRANCH_SIZE] as Vec3,
      colorIndex: 0.12,
    };
  });
  const balls = TREE_BAUBLES.flatMap(([y, count], r) =>
    Array.from({ length: count }, (_, i): Vec3 => {
      const around = (i / count + r * 0.137) * 2 * Math.PI + gap / 4;
      const out = (1 - y) * 0.4 + 0.02;
      return [out * Math.cos(around), y, out * Math.sin(around)];
    }),
  );
  const baubles = [balls.slice(0, 8), balls.slice(8, 16), balls.slice(16)];
  const emitters = 2 + baubles.length;
  const copiedBy = (first: number, others: number): number[] => [
    first,
    ...ring.map(() => others),
    ...Array.from({ length: emitters }, () => 1),
  ];
  const parts: Omit<Transform, "id">[] = [
    above,
    ...ring,
    {
      ...still,
      position: [0, -0.83, 0],
      weight: 0.3,
      colorIndex: 0.3,
      emitter: {
        parts: [
          {
            primitive: {
              kind: "capsule",
              a: [0, -0.2108, 0],
              b: [0, 0.2108, 0],
              radius: 0.044,
            },
            combine: "union",
          },
        ],
      },
    },
    {
      position: [0, 1.0715, 0],
      rotation: [0, 0.1256, 0],
      scale: [0.13, 0.13, 0.13],
      weight: 0.3,
      colorIndex: 1,
      emitter: STAR_PRISM_SHAPE,
      chaos: copiedBy(0, 1),
      finish: {
        specular: 0.8,
        shininess: 24,
        metalness: 1,
        reflect: 0.45,
        reflectionTint: 1,
      },
    },
    ...baubles.map((group): Omit<Transform, "id"> => ({
      ...still,
      position: [0, 0, 0],
      weight: 0.25,
      colorIndex: 1,
      emitter: {
        parts: group.map((offset) => ({
          primitive: { kind: "sphere", radius: 0.045 },
          combine: "union",
          pose: { offset },
        })),
      },
      chaos: copiedBy(0, 0),
      finish: {
        specular: 1,
        shininess: 96,
        metalness: 1,
        reflect: 0.9,
        reflectionTint: 0,
      },
    })),
  ];
  return parts.map((part, id) => ({ id, ...part }));
}

/**
 * The ready-made Snow Crystal: x, y and z are the crystal, and w is the
 * weather it fell through. A real one grows from the middle out, takes the
 * shape the air gives it at every stage, and has six arms alike because all
 * six fall through the same air. Here four kinds of growth own a quarter of
 * the w axis each. A slice at w therefore reads its base-4 digits, coarsest
 * first: which kind lays out the whole crystal, which one lays out each part
 * of that, and so on. All six arms of a ring share their w, so they read the
 * same digits and match, and every slice is another snowflake.
 *
 * Each kind is a middle and rings of six: [size of a copy, distance from the
 * middle, angle of the first, height]. A distance of 0 is a single copy. The
 * 48 of them are what the 4D tracer holds.
 */
export function snowCrystal(): Transform[] {
  const growth: (readonly [number, number, number, number])[][] = [
    // Plates that meet at their corners.
    [
      [1 / 3, 0, 0, 0],
      [1 / 3, 2 / 3, 0, 0],
    ],
    // Feathered arms.
    [
      [0.2, 0, 0, 0],
      [0.27, 0.3, 0, 0.01],
      [0.21, 0.57, 0, 0],
      [0.17, 0.83, 0, -0.01],
    ],
    // A broad plate with a scalloped edge.
    [
      [0.34, 0, 0, 0],
      [0.27, 0.5, Math.PI / 6, 0],
      [0.27, 0.72, 0, 0],
    ],
    // A plate capped front and back.
    [
      [0.36, 0, 0, 0.16],
      [0.36, 0, 0, -0.16],
      [0.3, 0, 0, 0],
      [0.38, 0.62, 0, 0],
    ],
  ];
  return growth
    .flatMap((kind, k) =>
      kind.flatMap(([size, out, from, height]) =>
        Array.from({ length: out === 0 ? 1 : 6 }, (_, arm) => {
          const around = from + (arm * Math.PI) / 3;
          return {
            position: [
              out * Math.cos(around),
              out * Math.sin(around),
              height,
            ] as Vec3,
            rotation: [0, 0, 0] as Vec3,
            scale: [size, size, size] as Vec3,
            w: { position: (2 * k - 3) / 4, scale: 1 / 4 },
          };
        }),
      ),
    )
    .map((part, id) => ({ id, ...part }));
}

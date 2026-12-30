import { toTransform4 } from "../shape/affine4";
import { runChaosGame } from "../chaos/chaos-game";
import { runChaosGame4 } from "../chaos/chaos-game-4d";
import { PRESET_SCHEDULES } from "../examples/presets-tables";
import { mulberry32 } from "../shape/rng";
import { buildSurfaceDE } from "./surface-de-build";
import { estimateDistance, estimateDistanceRefined } from "./surface-de";
import { evaluateSurfaceNativeCarriers } from "./surface-de-carriers";
import type {
  SurfaceDE,
  SurfaceDEBuildOptions,
} from "../bounds/surface-de-state";
import { buildSurfaceDE4 } from "./surface-de-build-4d";
import { estimateDistance4, estimateDistance4Refined } from "./surface-de-4d";
import { surfaceNativeCarriers4 } from "./surface-de-carriers-4d";
import { transformHidesAtRoot } from "../look/surface-opacity";
import type { SurfaceDE4 } from "../bounds/surface-de-state-4d";
import type { SymmetryParams, Transform } from "../shape/types";
import type { Vec3, Vec4 } from "../shape/vec";

// ROOT VISIBILITY (`surfaceRootHides`): opacity 0 on a map hides its
// top-level piece and nothing else. Ground truth is the chaos game itself,
// split by the map each point records: the points a visible map plotted are
// the picture, the points a hidden map plotted are not. Soundness is the
// estimate staying under the distance to the visible points; hiding is the
// estimate staying clear of zero on hidden points nothing visible is near.

const NO_SYMMETRY: SymmetryParams = { order: 1, plane: "xz" };

interface Scene {
  name: string;
  transforms: Transform[];
  finalTransform?: Transform;
  symmetry?: SymmetryParams;
  options?: SurfaceDEBuildOptions;
  /** Maps the picture leaves out for another reason than opacity: an emitter
   * whose own C0 the depth band excludes. */
  alsoOut?: number[];
}

/** Set map `index`'s opacity on a fresh copy. */
function withOpacity(
  transforms: readonly Transform[],
  index: number,
  opacity: number,
): Transform[] {
  return transforms.map((t, i) => (i === index ? { ...t, opacity } : t));
}

const corner = (
  id: number,
  position: Vec3,
  scale = 0.42,
  rest: Partial<Transform> = {},
): Transform => ({
  id,
  position,
  rotation: [0.2, 0.1 * id, 0],
  scale: [scale, scale, scale],
  ...rest,
});

const AFFINE: Transform[] = [
  corner(1, [0.8, 0, 0]),
  corner(2, [-0.8, 0, 0]),
  corner(3, [0, 0.9, 0.2]),
  corner(4, [0, -0.2, -0.9]),
];

const ball = (id: number, position: Vec3): Transform => ({
  id,
  position,
  rotation: [0, 0, 0],
  scale: [0.5, 0.5, 0.5],
  emitter: {
    parts: [{ primitive: { kind: "sphere", radius: 0.5 }, combine: "union" }],
  },
});

const schedule = PRESET_SCHEDULES.spongeOfFerns!();

const SCENES: Scene[] = [
  { name: "affine maps", transforms: withOpacity(AFFINE, 2, 0) },
  {
    name: "a kaleidoscope",
    transforms: withOpacity(AFFINE, 0, 0),
    symmetry: { order: 3, plane: "xz" },
  },
  {
    name: "a fold base map",
    transforms: withOpacity(
      [
        corner(1, [0.9, 0.1, 0], 0.4, {
          variations: [{ type: "boxfold", weight: 0.8 }],
        }),
        corner(2, [-0.9, 0.2, 0.3], 0.4),
        corner(3, [0, -0.9, 0], 0.4),
      ],
      1,
      0,
    ),
  },
  {
    name: "a hidden fold map",
    transforms: withOpacity(
      [
        corner(1, [0.9, 0.1, 0], 0.4, {
          variations: [{ type: "boxfold", weight: 0.8 }],
        }),
        corner(2, [-0.9, 0.2, 0.3], 0.4),
        corner(3, [0, -0.9, 0], 0.4),
      ],
      0,
      0,
    ),
  },
  {
    name: "a post-affine",
    transforms: withOpacity(
      AFFINE.map((t, i) =>
        i === 1
          ? {
              ...t,
              post: {
                m: [0.8, 0.2, 0, -0.2, 0.9, 0, 0, 0.1, 1],
                t: [0.1, -0.2, 0.3],
              },
            }
          : t,
      ),
      2,
      0,
    ),
  },
  {
    name: "an xaos graph",
    transforms: withOpacity(
      AFFINE.map((t, i) => (i === 0 ? { ...t, chaos: [1, 0, 1, 1] } : t)),
      3,
      0,
    ),
  },
  {
    name: "a final transform",
    transforms: withOpacity(AFFINE, 1, 0),
    finalTransform: corner(99, [0.3, -0.1, 0.2], 0.8),
  },
  {
    name: "a fold final",
    transforms: withOpacity(AFFINE, 1, 0),
    finalTransform: corner(99, [0.1, 0, 0.1], 0.8, {
      variations: [{ type: "boxfold", weight: 1 }],
    }),
  },
  {
    name: "a hybrid schedule",
    transforms: withOpacity(AFFINE, 2, 0),
    options: { schedule },
  },
  {
    name: "a hidden shape emitter",
    transforms: withOpacity([...AFFINE, ball(5, [2.2, 1.6, 0])], 4, 0),
  },
  {
    name: "a hidden map beside a shape emitter",
    transforms: withOpacity([...AFFINE, ball(5, [2.2, 1.6, 0])], 0, 0),
  },
  {
    name: "a hidden shape emitter under a schedule",
    transforms: withOpacity([...AFFINE, ball(5, [2.2, 1.6, 0])], 4, 0),
    options: { schedule },
  },
  {
    name: "a band that opens below the root, under a schedule",
    transforms: withOpacity([...AFFINE, ball(5, [2.2, 1.6, 0])], 0, 0),
    options: {
      schedule: { ...schedule, depth: 1 },
      condensationDepthBand: { minDepth: 1 },
    },
    alsoOut: [4],
  },
];

function nearest3(points: Vec3[], q: Vec3): number {
  let best = Infinity;
  for (const p of points) {
    best = Math.min(best, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]));
  }
  return best;
}

function nearest4(points: Vec4[], q: Vec4): number {
  let best = Infinity;
  for (const p of points) {
    best = Math.min(
      best,
      Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2], p[3] - q[3]),
    );
  }
  return best;
}

describe.each(SCENES)("root visibility in 3D over $name", (scene) => {
  const { transforms, finalTransform = null, options = {} } = scene;
  const symmetry = scene.symmetry ?? NO_SYMMETRY;
  const de = buildSurfaceDE(transforms, finalTransform, symmetry, options);
  const cloud = runChaosGame(
    transforms,
    24000,
    mulberry32(0x0fac),
    finalTransform,
    symmetry,
    undefined,
    options.schedule ?? null,
  );
  const visible: Vec3[] = [];
  const hidden: Vec3[] = [];
  for (let i = 0; i < cloud.count; i++) {
    const p: Vec3 = [
      cloud.positions[i * 3],
      cloud.positions[i * 3 + 1],
      cloud.positions[i * 3 + 2],
    ];
    const from = cloud.transformIndices[i];
    (transforms[from].opacity === 0 || scene.alsoOut?.includes(from)
      ? hidden
      : visible
    ).push(p);
  }

  it("stays a lower bound on the distance to the visible points", () => {
    const rng = mulberry32(0xbead);
    for (let i = 0; i < 240; i++) {
      const at = cloud.positions.subarray((i * 97 * 3) % (cloud.count * 3));
      const q: Vec3 =
        i % 4 === 0
          ? [(rng() - 0.5) * 4, (rng() - 0.5) * 4, (rng() - 0.5) * 4]
          : [
              at[0] + (rng() - 0.5) * 0.3,
              at[1] + (rng() - 0.5) * 0.3,
              at[2] + (rng() - 0.5) * 0.3,
            ];
      const near = nearest3(visible, q) + 1e-6;
      expect(estimateDistance(de, q)).toBeLessThanOrEqual(near);
      expect(estimateDistanceRefined(de, q)).toBeLessThanOrEqual(near);
    }
  });

  it("reads the hidden piece as empty space where nothing visible is near", () => {
    const alone = hidden
      .filter((_, i) => i % 29 === 0)
      .map((p) => ({ p, near: nearest3(visible, p) }))
      .filter(({ near }) => near > 0.08);
    expect(alone.length).toBeGreaterThan(10);
    for (const { p } of alone) {
      expect(estimateDistance(de, p)).toBeGreaterThan(1e-4);
      expect(estimateDistanceRefined(de, p)).toBeGreaterThan(1e-3);
    }
  });
});

describe.each(SCENES)("root visibility in 4D over $name", (scene) => {
  const { finalTransform = null, options = {} } = scene;
  const transforms: Transform[] = scene.transforms.map((t, i) => ({
    ...t,
    w: {
      position: [0.2, -0.25, 0.15, -0.1][i % 4],
      rotation: { xw: 0.2, yw: 0.1 * i },
    },
  }));
  const symmetry = scene.symmetry ?? NO_SYMMETRY;
  const de = buildSurfaceDE4(transforms, finalTransform, symmetry, options);
  const cloud = runChaosGame4(
    transforms.map(toTransform4),
    24000,
    mulberry32(0x0fac),
    finalTransform ? toTransform4(finalTransform) : null,
    symmetry,
    undefined,
    options.schedule ?? null,
  );
  const visible: Vec4[] = [];
  const hidden: Vec4[] = [];
  for (let i = 0; i < cloud.count; i++) {
    const p: Vec4 = [
      cloud.positions[i * 3],
      cloud.positions[i * 3 + 1],
      cloud.positions[i * 3 + 2],
      cloud.w[i],
    ];
    const from = cloud.transformIndices[i];
    (transforms[from].opacity === 0 || scene.alsoOut?.includes(from)
      ? hidden
      : visible
    ).push(p);
  }

  it("stays a lower bound on the distance to the visible points", () => {
    const rng = mulberry32(0xbead);
    for (let i = 0; i < 160; i++) {
      const k = (i * 97) % cloud.count;
      const q: Vec4 =
        i % 4 === 0
          ? [
              (rng() - 0.5) * 4,
              (rng() - 0.5) * 4,
              (rng() - 0.5) * 4,
              (rng() - 0.5) * 2,
            ]
          : [
              cloud.positions[k * 3] + (rng() - 0.5) * 0.3,
              cloud.positions[k * 3 + 1] + (rng() - 0.5) * 0.3,
              cloud.positions[k * 3 + 2] + (rng() - 0.5) * 0.3,
              cloud.w[k] + (rng() - 0.5) * 0.3,
            ];
      const near = nearest4(visible, q) + 1e-6;
      expect(estimateDistance4(de, q)).toBeLessThanOrEqual(near);
      expect(estimateDistance4Refined(de, q)).toBeLessThanOrEqual(near);
    }
  });

  it("reads the hidden piece as empty space where nothing visible is near", () => {
    const alone = hidden
      .filter((_, i) => i % 29 === 0)
      .map((p) => ({ p, near: nearest4(visible, p) }))
      .filter(({ near }) => near > 0.08);
    expect(alone.length).toBeGreaterThan(10);
    for (const { p } of alone) {
      expect(estimateDistance4(de, p)).toBeGreaterThan(1e-4);
      expect(estimateDistance4Refined(de, p)).toBeGreaterThan(1e-3);
    }
  });
});

describe("a hidden map against the same set written as a schedule", () => {
  // The visible union over f_i(A) IS a one-level schedule whose alphabet is
  // the visible maps, so a descriptor that says it that way, with the global
  // ball at both levels, must descend to the same bits.
  const folded = AFFINE.map((t, i) =>
    i === 0
      ? { ...t, variations: [{ type: "boxfold" as const, weight: 0.8 }] }
      : t,
  );

  it.each([
    ["affine", AFFINE],
    ["fold", folded],
  ])("descends %s maps bit for bit, 3D and 4D", (_, maps) => {
    const transforms = withOpacity(maps, 2, 0);
    const de = buildSurfaceDE(transforms);
    const level = {
      center: de.boundCenter,
      radius: de.boundingRadius,
      escapeRadius: de.escapeRadius,
    };
    const twin: SurfaceDE = {
      ...de,
      maps: de.maps.map((map) => ({ ...map, rootHidden: undefined })),
      schedule: {
        maps: de.maps.filter((map) => map.rootHidden !== true),
        depth: 1,
        bounds: [level, level],
      },
    };
    const de4 = buildSurfaceDE4(transforms);
    const level4 = {
      radius: de4.boundingRadius,
      escapeRadius: de4.escapeRadius,
    };
    const twin4: SurfaceDE4 = {
      ...de4,
      maps: de4.maps.map((map) => ({ ...map, rootHidden: undefined })),
      schedule: {
        maps: de4.maps.filter((map) => map.rootHidden !== true),
        depth: 1,
        bounds: [level4, level4],
      },
    };
    expect(twin.schedule!.maps).toHaveLength(de.maps.length - 1);
    const rng = mulberry32(0x7e57);
    for (let i = 0; i < 400; i++) {
      const q: Vec4 = [
        (rng() - 0.5) * 4,
        (rng() - 0.5) * 4,
        (rng() - 0.5) * 4,
        (rng() - 0.5) * 0.6,
      ];
      const q3: Vec3 = [q[0], q[1], q[2]];
      expect(estimateDistance(de, q3)).toBe(estimateDistance(twin, q3));
      expect(estimateDistanceRefined(de, q3)).toBe(
        estimateDistanceRefined(twin, q3),
      );
      expect(estimateDistance4(de4, q)).toBe(estimateDistance4(twin4, q));
      expect(estimateDistance4Refined(de4, q)).toBe(
        estimateDistance4Refined(twin4, q),
      );
      const half: Vec4 = [0, 0, 0, 0.1];
      expect(estimateDistance4Refined(de4, q, 0, half)).toBe(
        estimateDistance4Refined(twin4, q, 0, half),
      );
    }
  });
});

describe("the native pattern carriers under a hidden map", () => {
  const folded = AFFINE.map((t, i) =>
    i === 0
      ? { ...t, variations: [{ type: "boxfold" as const, weight: 0.8 }] }
      : t,
  );

  it.each([
    ["affine", AFFINE],
    ["fold", folded],
  ])("shade by the visible maps alone on %s systems", (_, transforms) => {
    // A hidden piece's own points take the hidden map first, so their
    // carriers only stay put if the gate is missing.
    const hiddenMap = withOpacity(transforms, 2, 0);
    const cloud = runChaosGame(hiddenMap, 2000, mulberry32(11));
    const plain = buildSurfaceDE(transforms);
    const gated = buildSurfaceDE(hiddenMap);
    const plain4 = buildSurfaceDE4(transforms);
    const gated4 = buildSurfaceDE4(hiddenMap);
    let moved = 0;
    let moved4 = 0;
    let seen = 0;
    for (let i = 0; i < cloud.count; i++) {
      if (cloud.transformIndices[i] !== 2) continue;
      seen++;
      const p: Vec3 = [
        cloud.positions[i * 3],
        cloud.positions[i * 3 + 1],
        cloud.positions[i * 3 + 2],
      ];
      const a = evaluateSurfaceNativeCarriers(plain, p);
      const b = evaluateSurfaceNativeCarriers(gated, p);
      if (a.rings !== b.rings || a.sheets !== b.sheets) moved++;
      const a4 = surfaceNativeCarriers4(plain4, [...p, 0]);
      const b4 = surfaceNativeCarriers4(gated4, [...p, 0]);
      if (a4.rings !== b4.rings || a4.sheets !== b4.sheets) moved4++;
    }
    expect(seen).toBeGreaterThan(200);
    expect(moved).toBeGreaterThan(seen / 2);
    expect(moved4).toBeGreaterThan(seen / 2);
  });
});

describe("what opacity asks of the Surface build", () => {
  const points: Vec3[] = [
    [0, 0, 0],
    [0.8, 0.1, 0.2],
    [-0.4, 0.9, 0.3],
    [1.7, -0.6, 0.4],
  ];

  it("hides at exactly 0 and draws every fractional opacity solid", () => {
    expect(transformHidesAtRoot({ opacity: 0 })).toBe(true);
    expect(transformHidesAtRoot({ opacity: 0.01 })).toBe(false);
    expect(transformHidesAtRoot({})).toBe(false);
  });

  it("builds the solid object for a fractional opacity, and says so on the record", () => {
    for (const build of [buildSurfaceDE, buildSurfaceDE4]) {
      const faded = build(withOpacity(AFFINE, 1, 0.3));
      const solid = build(AFFINE);
      expect(faded.maps.map((m) => m.rootOpacity)).toEqual(
        AFFINE.map((_, i) => (i === 1 ? 0.3 : undefined)),
      );
      for (const map of faded.maps) delete map.rootOpacity;
      expect(faded).toEqual(solid);
    }
  });

  it("keeps the images of a hidden piece under the visible maps", () => {
    // Dropping the map (weight 0) is a different, smaller attractor, so the
    // estimate at f_visible(hidden piece) tells the two apart.
    const hiddenMap = withOpacity(AFFINE, 2, 0);
    const dropped = AFFINE.map((t, i) => (i === 2 ? { ...t, weight: 0 } : t));
    const de = buildSurfaceDE(hiddenMap);
    const deDropped = buildSurfaceDE(dropped);
    const cloud = runChaosGame(hiddenMap, 4000, mulberry32(5));
    let images = 0;
    let gone = 0;
    for (let i = 1; i < cloud.count; i++) {
      if (
        cloud.transformIndices[i] === 2 ||
        cloud.transformIndices[i - 1] !== 2
      ) {
        continue;
      }
      const p: Vec3 = [
        cloud.positions[i * 3],
        cloud.positions[i * 3 + 1],
        cloud.positions[i * 3 + 2],
      ];
      images++;
      expect(estimateDistanceRefined(de, p)).toBeLessThan(5e-3);
      if (estimateDistanceRefined(deDropped, p) > 0.02) gone++;
    }
    expect(images).toBeGreaterThan(300);
    expect(gone).toBeGreaterThan(images / 4);
  });

  it("keeps the bounds of the whole attractor", () => {
    const plain = buildSurfaceDE(AFFINE);
    const hiddenMap = buildSurfaceDE(withOpacity(AFFINE, 2, 0));
    expect(hiddenMap.boundingRadius).toBe(plain.boundingRadius);
    expect(hiddenMap.boundCenter).toEqual(plain.boundCenter);
    for (const p of points) {
      expect(estimateDistanceRefined(hiddenMap, p)).toBeGreaterThanOrEqual(
        estimateDistanceRefined(plain, p) - 1e-9,
      );
    }
  });
});

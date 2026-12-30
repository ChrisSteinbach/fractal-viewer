import { PRESET_SCHEDULES } from "../../fractal/presets-tables";
import { surfaceHasRootOpacity } from "../../fractal/surface-opacity";
import type {
  SurfaceDE,
  SurfaceDEBuildOptions,
} from "../../fractal/surface-de-state";
import type { SurfaceDE4 } from "../../fractal/surface-de-state-4d";
import type { SurfaceGpuKernelOptions } from "../../fractal/surface-de-gpu-options";
import type { SymmetryParams, Transform } from "../../fractal/types";
import type { Vec3 } from "../../fractal/vec";
import { surfaceChaosKernelSpec, surfaceChaosStateBounds } from "./chaos";
import { surfaceCondensationKernelSpec } from "./condensation";
import { surfaceScheduleKernelSpec } from "./schedule";

/**
 * ROOT VISIBILITY's agreement fixtures (`surface-de-query.ts`'s
 * `surfaceRootHides`): opacity 0 on a map or an emitter, through every WGSL
 * descent site that gates on it. Each runs in both dimensions, the 4D one
 * lifted by {@link surfaceRootHiddenLift}. Under a B prefix the one-level
 * certificate and the pre-band stamp expansion read the A root themselves,
 * where a missing gate costs tightness rather than soundness, so only a
 * value-for-value comparison of the two engines sees it. The two CROWDED
 * rows ({@link crowd}) exist for that: with each gate removed in turn from
 * the CPU estimator, over 700 queries, the band row moves the certificate on
 * 85 (4D 91) and the expansion on 35 (63), where the shipped Sponge of Ferns
 * prefix moved 2 and none. They are also the only rows in the bench that
 * evict an in-ball candidate inside a schedule, which is how the expansion
 * reading the composite's ball and the A maps there was found.
 *
 * The two fold BAND rows hold the fold cores' own expansion, which decodes
 * every fold branch of the level below an evicted piece. Over 700 queries a
 * kernel that folds the bare ball terminal there instead reads 350 of the
 * first row's too near (4D 350) and 281 of the second's (276). The region
 * floors and the prune, removed on their own, move up to 170; the sectors, the
 * graph and the hidden A root a few each; the expansion's own mid-shell guard
 * and post-affine none, so only the source tests hold those two.
 *
 * The two kaleidoscope BAND rows hold the affine cores' expansion past sector 1,
 * on one scene whose band is level 2 alone and then open. Put back on its own,
 * a sweep that stops after two sectors moves 25 of 700 queries on the first row
 * (4D 29) and 24 on the second (11). Dropping the stamps of pieces just outside
 * their ball on the band's last level moves 6 (14) of the first, and leaving
 * the escaped pieces' certificates unrefined 69 (82) of the second.
 *
 * Crowded folds are full of branches whose region floors are equal in exact
 * arithmetic, and f32 can prune or evict the other one of such a pair. Both
 * answers are sound bounds and can be far apart, so the first row's scale,
 * reach and ball are a setting where no query does so on either backend (the
 * WebGL tracer, which no row here runs, flips one of 704). A single failing
 * query here after a fixture edit is that before it is a kernel fault: 2.4e-7
 * of noise on the oracle's floors reproduces it exactly.
 */
export interface SurfaceRootHiddenFixture {
  name: string;
  transforms: Transform[];
  symmetry?: SymmetryParams;
  options?: SurfaceDEBuildOptions;
}

const corner = (
  id: number,
  position: Vec3,
  rest: Partial<Transform> = {},
): Transform => ({
  id,
  position,
  rotation: [0.2, 0.1 * id, 0],
  scale: [0.42, 0.42, 0.42],
  ...rest,
});

const corners = (hidden: number | null): Transform[] =>
  (
    [
      [0.8, 0, 0],
      [-0.8, 0, 0],
      [0, 0.9, 0.2],
      [0, -0.2, -0.9],
    ] as Vec3[]
  ).map((position, i) =>
    corner(i + 1, position, i === hidden ? { opacity: 0 } : {}),
  );

const ball = (
  hidden: boolean,
  position: Transform["position"] = [2.2, 1.6, 0],
  radius = 0.5,
): Transform => ({
  id: 5,
  position,
  rotation: [0, 0, 0],
  scale: [0.5, 0.5, 0.5],
  emitter: {
    parts: [{ primitive: { kind: "sphere", radius }, combine: "union" }],
  },
  ...(hidden ? { opacity: 0 } : {}),
});

/** A boxfold map beside two plain ones, the second hidden. */
const foldCorners = (): Transform[] => [
  corner(1, [0.9, 0.1, 0], {
    variations: [{ type: "boxfold", weight: 0.8 }],
  }),
  corner(2, [-0.9, 0.2, 0.3], { opacity: 0 }),
  corner(3, [0, -0.9, 0]),
];

/** One map of each fold kind in turn, crowded enough that the root's level
 * already holds more in-ball branches than the frontier keeps. The inner
 * radius is raised so the sphere folds contract at this scale. */
const foldCrowd = (
  count: number,
  scale: number,
  reach: number,
  rest: Record<number, Partial<Transform>>,
): Transform[] =>
  Array.from({ length: count }, (_, i) => ({
    id: 201 + i,
    position: [
      reach * Math.cos(2.4 * i),
      reach * Math.sin(2.4 * i),
      0.05 * (i - (count - 1) / 2),
    ],
    rotation: [0.2, 0.1 * i, 0],
    scale: [scale, scale, scale],
    variations: [
      (
        [
          { type: "boxfold", weight: 0.8 },
          { type: "spherefold", weight: 0.8, minRadius: 0.8 },
          { type: "mandelbox", weight: 0.8, minRadius: 0.8 },
        ] as const
      )[i % 3],
    ],
    ...rest[i],
  }));

/** Twenty heavily overlapping maps: most queries sit inside more pieces than
 * the beam keeps, so the descent evicts in-ball candidates. As B maps that
 * happens one level above the A root, the case the certificate and expansion
 * gates serve. */
const crowd = (scale: number, hidden: number | null = null): Transform[] =>
  Array.from({ length: 20 }, (_, i) => ({
    id: 101 + i,
    position: [
      0.5 * Math.cos(2.4 * i),
      0.5 * Math.sin(2.4 * i),
      0.05 * (i - 9.5),
    ],
    rotation: [0, 0, 0],
    scale: [scale, scale, scale],
    ...(i === hidden ? { opacity: 0 } : {}),
  }));

export function surfaceRootHiddenFixtures(): SurfaceRootHiddenFixture[] {
  const schedule = PRESET_SCHEDULES.spongeOfFerns?.();
  if (!schedule) {
    throw new Error("root-visibility bench fixtures are missing a schedule");
  }
  return [
    { name: "rootHiddenAffine", transforms: corners(2) },
    {
      name: "rootHiddenKaleido",
      transforms: corners(0),
      symmetry: { order: 3, plane: "xz" },
    },
    {
      name: "rootHiddenXaos",
      transforms: corners(3).map((t, i) =>
        i === 0 ? { ...t, chaos: [1, 0, 1, 1] } : t,
      ),
    },
    {
      name: "rootHiddenSchedule",
      transforms: corners(2),
      options: { schedule: { ...schedule, depth: 1 } },
    },
    {
      name: "rootHiddenEmitter",
      transforms: [...corners(1), ball(true)],
    },
    {
      name: "rootHiddenBandUnderSchedule",
      transforms: [...corners(0), ball(false)],
      options: {
        schedule: { transforms: crowd(0.6), depth: 1 },
        condensationDepthBand: { minDepth: 1 },
      },
    },
    {
      name: "rootHiddenEmitterDeepSchedule",
      transforms: [...corners(1), ball(true)],
      options: { schedule: { transforms: crowd(0.4), depth: 2 } },
    },
    {
      name: "rootHiddenFold",
      transforms: foldCorners(),
    },
    {
      name: "rootHiddenFoldBand",
      transforms: [
        ...foldCrowd(6, 0.45, 0.65, {
          0: { chaos: [0, 0, 1, 1, 1, 1, 1] },
          1: { chaos: [1, 1, 0, 0, 1, 1, 1], opacity: 0 },
          2: { chaos: [1, 1, 1, 1, 0, 0, 1] },
          3: {
            chaos: [0, 1, 0, 1, 1, 1, 0],
            post: {
              m: [0.96, -0.1, 0, 0.1, 0.96, 0, 0, 0, 0.9],
              t: [0.1, 0, -0.05],
            },
          },
          4: { chaos: [1, 0, 1, 1, 0, 1, 1] },
          5: { chaos: [1, 1, 1, 0, 1, 0, 1] },
        }),
        ball(false, [2.2, 1.6, 0], 0.8),
      ],
      symmetry: { order: 2, plane: "xz" },
      options: { condensationDepthBand: { minDepth: 2 } },
    },
    {
      name: "rootHiddenFoldBandUnderSchedule",
      transforms: [
        ...foldCrowd(3, 0.45, 0.8, { 1: { opacity: 0 } }),
        ball(false, [1.6, 1.2, 0]),
      ],
      options: {
        schedule: { transforms: crowd(0.5), depth: 1 },
        condensationDepthBand: { minDepth: 1 },
      },
    },
    {
      name: "rootHiddenKaleidoBand",
      transforms: [...crowd(0.5, 1), ball(false)],
      symmetry: { order: 6, plane: "xz" },
      options: { condensationDepthBand: { minDepth: 2, maxDepth: 2 } },
    },
    {
      name: "rootHiddenKaleidoOpenBand",
      transforms: [...crowd(0.5, 1), ball(false)],
      symmetry: { order: 6, plane: "xz" },
      options: { condensationDepthBand: { minDepth: 2 } },
    },
  ];
}

/** The fixtures' 4D lift: a live w block on every map, so the 4D cores run
 * their own arithmetic rather than a flat copy of the 3D one. */
export function surfaceRootHiddenLift(
  transforms: readonly Transform[],
): Transform[] {
  return transforms.map((t, i) => ({
    ...t,
    w: {
      position: [0.2, -0.25, 0.15, -0.1][i % 4],
      rotation: { xw: 0.2, yw: 0.1 * i },
    },
  }));
}

/** The same system with every map drawn: the estimate a kernel that lost
 * its gate would compute. */
export function surfaceRootVisibleTwin(
  transforms: readonly Transform[],
): Transform[] {
  return transforms.map(({ opacity: _opacity, ...rest }) => rest);
}

/** The compile-time half of a fixture's kernel, throwing when nothing is
 * hidden: a row that compiled the classic source would agree and prove
 * nothing. */
export function surfaceRootHiddenKernelSpec(
  de: SurfaceDE | SurfaceDE4,
): Pick<
  SurfaceGpuKernelOptions,
  "rootHidden" | "schedule" | "condensation" | "chaos" | "stateBounds"
> {
  if (!surfaceHasRootOpacity(de)) {
    throw new Error("root-visibility bench fixture hides nothing");
  }
  return {
    rootHidden: true,
    ...(de.schedule ? { schedule: surfaceScheduleKernelSpec(de) } : {}),
    ...(de.condensation
      ? { condensation: surfaceCondensationKernelSpec(de) }
      : {}),
    ...(de.chaos ? { chaos: surfaceChaosKernelSpec(de) } : {}),
    stateBounds: surfaceChaosStateBounds(de),
  };
}

/** How many of a row's queries separate the hidden system from its visible
 * twin, and the fewest that make the row worth running. */
export const SURFACE_ROOT_HIDDEN_MIN_TEETH = 20;
export function surfaceRootHiddenTeeth(
  hidden: readonly number[],
  visible: readonly number[],
  tolerance: (distance: number) => number,
): number {
  return hidden.filter((d, i) => Math.abs(d - visible[i]) > 4 * tolerance(d))
    .length;
}

/**
 * Whether the oracle is continuous at `q` at the scale the 4D lift rounds.
 * The shared classifier (`surface4QueryStable`) steps one axis at a time by
 * that axis's OWN f32 ULP, but the rotor mixes the axes, so a small
 * coordinate is rounded at the largest one's scale. The crowded rows hold
 * far more beam-selection edges than the bench's other systems and the chord
 * bisection parks queries on them: one of 700 read 0.0608 low on the GPU
 * where the f64 oracle itself moves by -0.0608 inside one such step. Eight
 * diagonal steps at the largest coordinate's ULP see those.
 */
export function surfaceRootHiddenEdgeFree(
  q: Vec3,
  cpu: number,
  tolerance: number,
  estimateAt: (p: Vec3) => number,
): boolean {
  const step = Math.max(...q.map(Math.abs)) * 1.2e-7;
  for (let corner = 0; corner < 8; corner++) {
    const p = q.map(
      (x, axis) => x + ((corner >> axis) & 1 ? step : -step),
    ) as Vec3;
    if (Math.abs(estimateAt(p) - cpu) > tolerance / 2) return false;
  }
  return true;
}

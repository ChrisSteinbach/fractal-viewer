/**
 * A SYSTEM THAT USES EVERY STAGE OF A STEP AT ONCE, and the points it has to plot.
 * Points, Flame and Solid each carry a copy of the chaos game's step in their loop,
 * for speed. A test of each puts this system through its loop and compares with the
 * single steps (`stepOrbit`, `plotPoint`), which have tests of their own.
 *
 * No matrix has a zero in it, so a wrong sign or a wrong entry anywhere moves a point.
 * A kaleidoscope leaves some coordinates alone, so there is a system for each plane.
 */
import { toTransform4 } from "../shape/affine4";
import type { Rng } from "../shape/rng";
import { resolveTiling } from "../shape/tiling";
import type {
  DepthLift,
  HybridSchedule,
  SymmetryParams,
  Transform,
  Transform4,
} from "../shape/types";
import type { Vec3, Vec4 } from "../shape/vec";
import {
  CHAOS_SUB_ORBIT_POINTS,
  ESCAPE_LIMIT,
  plotPoint,
  stepOrbit,
  WARMUP_ITERATIONS,
} from "./chaos-game-orbit";
import { plotPoint4, stepOrbit4 } from "./chaos-game-orbit-4d";
import { prepareChaosGame, type PreparedChaosGame } from "./chaos-game-prepare";
import {
  prepareChaosGame4,
  type PreparedChaosGame4,
} from "./chaos-game-prepare-4d";
import {
  createPointTilingCursorState,
  visitPointTilingAttemptBounded,
} from "./point-tiling";
import {
  POINT_TILING_ACCUMULATION_FANOUT_CAP,
  resolvePointTilingPlan,
  type PointTilingPlan,
} from "./point-tiling-plan";

/** The maps of the 4D system; the 3D one passes over what they do in w. */
const MAPS: Transform[] = [
  {
    id: 0,
    position: [0.4, -0.3, 0.2],
    rotation: [0.3, -0.5, 0.7],
    scale: [0.5, 0.6, 0.45],
    weight: 3,
    // Which maps may follow this one, and how often.
    chaos: [1, 0.25, 1.5],
    colorIndex: 0.1,
    colorSpeed: 0.6,
    // The second of them draws a random number.
    variations: [
      { type: "sinusoidal", weight: 0.8 },
      { type: "julian", weight: 0.3 },
    ],
    post: {
      m: [0.9, 0.2, -0.15, -0.1, 0.8, 0.25, 0.2, -0.3, 0.85],
      t: [0.1, -0.15, 0.2],
    },
    w: {
      position: 0.3,
      scale: 0.55,
      rotation: { xw: 0.4, yw: -0.3, zw: 0.6 },
      post: {
        position: -0.1,
        scale: 0.9,
        rotation: { xw: -0.3, yw: 0.5, zw: 0.2 },
      },
    },
  },
  // Most scenes have maps without a variation and a post transform.
  {
    id: 1,
    position: [-0.5, 0.2, -0.3],
    rotation: [-0.6, 0.4, 0.2],
    scale: [0.6, 0.5, 0.55],
    weight: 2,
    opacity: 0.5,
    w: {
      position: -0.2,
      scale: 0.6,
      rotation: { xw: -0.5, yw: 0.2, zw: 0.3 },
    },
  },
  {
    id: 2,
    position: [0.2, 0.5, -0.4],
    rotation: [0.5, 0.3, -0.4],
    scale: [0.4, 0.5, 0.6],
    colorIndex: 0.9,
    emitter: {
      parts: [{ primitive: { kind: "sphere", radius: 0.5 }, combine: "union" }],
    },
    w: { position: 0.1, scale: 0.5, rotation: { xw: 0.3, yw: 0.6, zw: -0.2 } },
  },
];

/** So much along one axis, and nothing along the others. */
const along = (axis: number, much: number): Vec3 =>
  [0, 1, 2].map((a) => (a === axis ? much : 0)) as Vec3;

/** A map that puts every point so far along one axis: x, y, z or w. */
const putting = (axis: number, far: number): Transform => ({
  id: 3 + axis,
  position: along(axis, far),
  rotation: [0, 0, 0],
  scale: [0.1, 0.1, 0.1],
  weight: 0.1,
  w: { position: axis === 3 ? far : 0 },
});

/** Maps that throw the walk out of range or to no number, one for each axis: it
 * then begins anew. */
const throws = (axes: number[]): Transform[] =>
  [2 * ESCAPE_LIMIT, NaN].flatMap((far) =>
    axes.map((axis) => putting(axis, far)),
  );

/** It puts the points where the tilings' chambers are. */
const LENS: Transform = {
  id: 7,
  position: [0.1, -0.2, 0.15],
  rotation: [0.2, 0.3, -0.4],
  scale: [0.9, 1.1, 1.2],
  colorIndex: 0.8,
  colorSpeed: 0.3,
  variations: [
    { type: "sinusoidal", weight: 0.9 },
    { type: "julian", weight: 0.2 },
  ],
  post: {
    m: [1, 0.2, -0.3, 0.15, 0.9, 0.25, -0.2, 0.1, 1.1],
    t: [0.15, 0.2, 0.1],
  },
  w: {
    position: 0.2,
    scale: 1.1,
    rotation: { xw: 0.3, yw: -0.4, zw: 0.2 },
    post: {
      position: 1.1,
      scale: 0.95,
      rotation: { xw: 0.25, yw: 0.35, zw: -0.3 },
    },
  },
};

/** A lens that gives no number along one axis: a point then stays where it was. */
const failingLens = (axis: number): Transform => ({
  id: 7,
  position: [0.1, -0.2, 0.15],
  rotation: [0.2, 0.3, -0.4],
  scale: [0.9, 1.1, 1.2],
  post: { m: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: along(axis, NaN) },
  w: { post: { position: axis === 3 ? NaN : 0 } },
});

const SCHEDULED: Transform[] = [
  {
    id: 0,
    position: [0.3, -0.2, 0.1],
    rotation: [0.4, 0.2, -0.3],
    scale: [0.7, 0.8, 0.6],
    w: {
      position: 0.2,
      scale: 0.7,
      rotation: { xw: 0.5, yw: -0.2, zw: 0.3 },
    },
  },
  {
    id: 1,
    position: [-0.4, 0.3, 0.2],
    rotation: [-0.3, 0.5, 0.2],
    scale: [0.6, 0.7, 0.8],
    weight: 2,
    w: {
      position: -0.3,
      scale: 0.8,
      rotation: { xw: -0.2, yw: 0.4, zw: -0.6 },
    },
  },
];

/** Two of these maps in a row bend each point; where one of them gives no number,
 * the point stays where it was. */
const schedule = (axes: number[]): HybridSchedule => ({
  depth: 2,
  transforms: [...SCHEDULED, ...axes.map((axis) => putting(axis, NaN))],
});

const DEPTH_LIFT: DepthLift = { z: 0.7, w: 0.5 };

/** What the chaos game is given. */
interface Given<T> {
  scene: string;
  transforms: T[];
  final: T;
  symmetry: SymmetryParams;
  schedule: HybridSchedule;
  depthLift: DepthLift;
}
type Scene = Given<Transform> & { prepared: PreparedChaosGame };
type Scene4 = Given<Transform4> & { prepared: PreparedChaosGame4 };

/** The kaleidoscopes and lenses that make a scene of the system each. */
function scenes(
  symmetries: SymmetryParams[],
  axes: number[],
): { scene: string; symmetry: SymmetryParams; final: Transform }[] {
  return [
    ...symmetries.map((symmetry) => ({
      scene: `a kaleidoscope in ${symmetry.plane}`,
      symmetry,
      final: LENS,
    })),
    ...axes.map((axis) => ({
      scene: `a lens that fails along ${"xyzw"[axis]}`,
      symmetry: symmetries[0],
      final: failingLens(axis),
    })),
  ];
}

export function everyStage(): Scene[] {
  const axes = [0, 1, 2];
  const planes = ["xy", "xz", "yz"] as const;
  return scenes(
    planes.map((plane) => ({ order: 3, plane })),
    axes,
  ).map((scene) => {
    const given = {
      ...scene,
      transforms: [...MAPS, ...throws(axes)],
      schedule: schedule(axes),
      depthLift: DEPTH_LIFT,
    };
    return {
      ...given,
      prepared: prepareChaosGame(
        given.transforms,
        given.final,
        given.symmetry,
        given.schedule,
        given.depthLift,
      ),
    };
  });
}

/** Each of its kaleidoscopes turns in two planes, which are all six between them. */
export function everyStage4(): Scene4[] {
  const axes = [0, 1, 2, 3];
  const planes = ["xy", "xz", "xw"] as const;
  return scenes(
    planes.map((plane) => ({ order: 3, plane, twist: 1 })),
    axes,
  ).map((scene) => {
    const given = {
      ...scene,
      final: toTransform4(scene.final),
      transforms: [...MAPS, ...throws(axes)].map(toTransform4),
      schedule: schedule(axes),
      depthLift: DEPTH_LIFT,
    };
    return {
      ...given,
      prepared: prepareChaosGame4(
        given.transforms,
        given.final,
        given.symmetry,
        given.schedule,
        given.depthLift,
      ),
    };
  });
}

/** Every way to count the points in the first scene, and every other scene in the
 * first way: up to the point, all ways are the same code. */
export const inEach = <S, W>(list: S[], ways: W[]): (S & W)[] => [
  ...ways.map((way) => ({ ...list[0], ...way })),
  ...list.slice(1).map((scene) => ({ ...scene, ...ways[0] })),
];

/** The space as it is, and tiled by a group of mirrors. */
export const TILINGS = [
  { space: "plain", plan: undefined },
  {
    space: "tiled",
    plan: resolvePointTilingPlan(resolveTiling({ group: "a3" }), 3)!,
  },
];
export const TILINGS4 = [
  { space: "plain", plan: undefined },
  {
    space: "tiled",
    plan: resolvePointTilingPlan(resolveTiling({ group: "a4" }), 4)!,
  },
];

/** Gives the images of one point after the other that Flame and Solid count, and
 * with what weight. Without a tiling that is the point itself. */
export function imagesBy(
  plan: PointTilingPlan | undefined,
): (place: Vec4) => { place: Vec4; weight: number }[] {
  if (plan === undefined) return (place) => [{ place, weight: 1 }];
  const state = createPointTilingCursorState();
  return ([x, y, z, w]) => {
    const images: { place: Vec4; weight: number }[] = [];
    visitPointTilingAttemptBounded(
      plan,
      x,
      y,
      z,
      w,
      POINT_TILING_ACCUMULATION_FANOUT_CAP,
      state,
      (ix, iy, iz, iw, weight) => {
        images.push({ place: [ix, iy, iz, iw], weight });
      },
    );
    return images;
  };
}

/** A point as a picture gets it: where, by which map, and its place on a palette. */
export interface PlottedPoint<Place> {
  place: Place;
  map: number;
  color: number;
}

const toward = (color: number, slot: number, speed: number): number =>
  color * (1 - speed) + slot * speed;

/** Under chaos rows the walk begins anew after so many points. */
const beginsAnew = (
  { chaosRows }: { chaosRows: unknown },
  plotted: number,
): boolean =>
  chaosRows !== null && plotted > 0 && plotted % CHAOS_SUB_ORBIT_POINTS === 0;

/** The points that `rng` leads to, one after the other, each by the single steps. */
export function plottedPoints(
  prepared: PreparedChaosGame,
  count: number,
  rng: Rng,
): PlottedPoint<Vec3>[] {
  let x = 0;
  let y = 0;
  let z = 0;
  let map = -1;
  let last = -1;
  let color = 0.5;
  const step = (): void => {
    const next = stepOrbit(prepared, x, y, z, rng, rng, last);
    ({ x, y, z, index: map } = next);
    last = next.escaped ? -1 : map;
    color = next.escaped
      ? 0.5
      : toward(color, prepared.colorIndex[map], prepared.colorSpeed[map]);
  };
  const begin = (): void => {
    x = rng() - 0.5;
    y = rng() - 0.5;
    z = rng() - 0.5;
    last = -1;
    for (let i = 0; i < WARMUP_ITERATIONS; i++) step();
    color = 0.5;
  };
  begin();
  return Array.from({ length: count }, (_, i) => {
    if (beginsAnew(prepared, i)) begin();
    step();
    const [px, py, pz] = plotPoint(prepared, x, y, z, rng);
    return {
      place: [px, py, pz + prepared.depthZ * (color - 0.5)],
      map,
      color: toward(color, prepared.finalColorIndex, prepared.finalColorSpeed),
    };
  });
}

export function plottedPoints4(
  prepared: PreparedChaosGame4,
  count: number,
  rng: Rng,
): PlottedPoint<Vec4>[] {
  let x = 0;
  let y = 0;
  let z = 0;
  let w = 0;
  let map = -1;
  let last = -1;
  let color = 0.5;
  const step = (): void => {
    const next = stepOrbit4(prepared, x, y, z, w, rng, rng, last);
    ({ x, y, z, w, index: map } = next);
    last = next.escaped ? -1 : map;
    color = next.escaped
      ? 0.5
      : toward(color, prepared.colorIndex[map], prepared.colorSpeed[map]);
  };
  const begin = (): void => {
    x = rng() - 0.5;
    y = rng() - 0.5;
    z = rng() - 0.5;
    w = rng() - 0.5;
    last = -1;
    for (let i = 0; i < WARMUP_ITERATIONS; i++) step();
    color = 0.5;
  };
  begin();
  return Array.from({ length: count }, (_, i) => {
    if (beginsAnew(prepared, i)) begin();
    step();
    const [px, py, pz, pw] = plotPoint4(prepared, x, y, z, w, rng);
    return {
      place: [
        px,
        py,
        pz + prepared.depthZ * (color - 0.5),
        pw + (prepared.depthW?.[map] ?? 0),
      ],
      map,
      color: toward(color, prepared.finalColorIndex, prepared.finalColorSpeed),
    };
  });
}

/** Where two rows of numbers begin to differ, or null: of thousands of differences a
 * person needs the first, and to print them all takes seconds. */
export function firstDifference(
  is: ArrayLike<number>,
  shouldBe: ArrayLike<number>,
): { at: number; is: number; shouldBe: number } | null {
  const length = Math.max(is.length, shouldBe.length);
  for (let at = 0; at < length; at++)
    if (!Object.is(is[at], shouldBe[at]))
      return { at, is: is[at], shouldBe: shouldBe[at] };
  return null;
}

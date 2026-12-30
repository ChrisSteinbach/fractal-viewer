import { plotPoint4 } from "../chaos/chaos-game-orbit-4d";
import { prepareChaosGame4 } from "../chaos/chaos-game-prepare-4d";
import {
  applyAffine4,
  composeAffine4,
  symmetryRotation4,
  toTransform4,
} from "../shape/affine4";
import { mulberry32 } from "../shape/rng";
import type { Affine4, Transform, VariationType } from "../shape/types";
import type { Vec4 } from "../shape/vec";
import {
  invertScheduleMaps4,
  invertSurfaceMaps4,
  prepareSurfaceCondensation4,
  prepareSurfaceLens4,
} from "./surface-de-inverses-4d";
import { singularValues4, transformSigmas4 } from "./surface-de-transforms-4d";

/** It moves, turns, scales and shears, in w as well: no number of its matrix is
 * zero, so a wrong entry or a wrong sign anywhere shows. */
const MAP: Transform = {
  id: 1,
  position: [0.3, -0.7, 0.4],
  rotation: [0.5, -0.8, 1.1],
  scale: [0.4, 0.5, 0.3],
  shear: [0.2, -0.1, 0.3],
  w: {
    position: 0.2,
    scale: 0.35,
    rotation: { xw: 0.6, yw: -0.4, zw: 0.9 },
    shear: { xw: 0.2, yw: 0.1, zw: -0.3 },
  },
};
const WITH_POST: Transform = {
  ...MAP,
  id: 2,
  post: {
    m: [0.9, 0.2, -0.1, 0.1, 1.1, 0.3, -0.2, 0.15, 0.8],
    t: [0.25, -0.15, 0.35],
  },
  w: {
    ...MAP.w,
    post: {
      position: -0.3,
      scale: 0.85,
      rotation: { xw: 0.3, yw: 0.5, zw: -0.4 },
    },
  },
};
const LIFTED = [MAP, WITH_POST].map(toTransform4);
const POST = LIFTED[1].post4!;
const POINT: Vec4 = [0.6, -0.9, 1.3, 0.7];
const SIGMAS = transformSigmas4(LIFTED[0]);

const through = (a: Affine4, p: Vec4): Vec4 => applyAffine4(a, ...p);
const image = (t: Transform, p = POINT): Vec4 => {
  const lifted = toTransform4(t);
  const moved = through(composeAffine4(lifted), p);
  return lifted.post4 ? through(lifted.post4, moved) : moved;
};
const back = ({ invM, invT }: { invM: number[]; invT: Vec4 }, p: Vec4) =>
  through({ m: invM, t: invT }, p);
const unPost = (
  map: { postInvM: number[] | null; postInvT: Vec4 | null },
  p: Vec4,
): Vec4 =>
  map.postInvM && map.postInvT
    ? through({ m: map.postInvM, t: map.postInvT }, p)
    : p;

function expectAt(is: Vec4, shouldBe: Vec4): void {
  is.forEach((v, i) => expect(v).toBeCloseTo(shouldBe[i], 12));
}

describe("invertSurfaceMaps4", () => {
  const maps = invertSurfaceMaps4(
    [MAP, WITH_POST],
    LIFTED,
    LIFTED.map(transformSigmas4),
    false,
  );

  it("takes a point back through each map, and first through its post", () => {
    [MAP, WITH_POST].forEach((t, i) => {
      expectAt(back(maps[i], unPost(maps[i], image(t))), POINT);
    });
  });

  it("knows how much each stage shrinks at most", () => {
    expect(maps[0].postSigmaMin).toBe(1);
    expect(maps[1].postSigmaMin).toBe(singularValues4(POST.m).min);
    for (const { invM, invMSigmaMin } of maps) {
      expect(invMSigmaMin).toBeCloseTo(singularValues4(invM).min, 12);
    }
  });

  it("knows how far each inverse takes a point of a ball at the least", () => {
    // |invM p + invT| ≥ |invT| + bnbDir · p, the plane that the descent tests a
    // child's ball against. It touches at the origin.
    for (const { invM, invT, invTNorm, bnbDir } of maps) {
      expect(invTNorm).toBeCloseTo(Math.hypot(...invT), 12);
      for (const p of [POINT, [-0.3, 0.8, 0.1, -0.6] as Vec4]) {
        const plane = (scale: number): number =>
          invTNorm + bnbDir.reduce((sum, v, i) => sum + v * p[i] * scale, 0);
        const taken = (scale: number): number =>
          Math.hypot(...back({ invM, invT }, p.map((v) => v * scale) as Vec4));
        expect(taken(1)).toBeGreaterThanOrEqual(plane(1));
        expect((taken(1e-6) - plane(1e-6)) / 1e-6).toBeCloseTo(0, 4);
      }
    }
  });
});

describe("invertScheduleMaps4", () => {
  const { scheduleMaps } = invertScheduleMaps4({
    depth: 2,
    transforms: [WITH_POST],
  });

  it("takes a point back through a map, whose post plays no part", () => {
    expect(scheduleMaps).toHaveLength(1);
    expectAt(back(scheduleMaps![0], image(MAP)), POINT);
  });

  it("leaves out a map that is never picked, unless none has a weight", () => {
    const other: Transform = { ...MAP, id: 3, position: [1, 0, 0] };
    const taken = (weight: number) =>
      invertScheduleMaps4({
        depth: 2,
        transforms: [
          { ...MAP, weight: 0 },
          { ...other, weight },
        ],
      }).scheduleTransforms?.map(({ id }) => id);

    expect(taken(1)).toEqual([3]);
    expect(taken(0)).toEqual([1, 3]);
  });

  it("knows how much a map and its inverse shrink at most", () => {
    const [{ sigmaMin, foldSigma, invM, invMSigmaMin }] = scheduleMaps!;
    expect([sigmaMin, foldSigma]).toEqual([SIGMAS.min, SIGMAS.min]);
    expect(invMSigmaMin).toBeCloseTo(singularValues4(invM).min, 12);
  });
});

describe("prepareSurfaceCondensation4", () => {
  const RADIUS = 0.4;
  const transforms: Transform[] = [
    MAP,
    {
      ...WITH_POST,
      emitter: {
        parts: [
          { primitive: { kind: "sphere", radius: RADIUS }, combine: "union" },
        ],
      },
    },
  ];

  it.each(["xy", "xz", "yz", "xw", "yw", "zw"] as const)(
    "places an emitter in every sector of a kaleidoscope in %s, its post left out",
    (plane) => {
      const order = 3;
      const twist = 1;
      const prepared = prepareSurfaceCondensation4(
        transforms,
        transforms.map(toTransform4),
        true,
        1,
        { order, plane, twist },
        order,
        undefined,
      );

      expect(prepared.emitterBaseIndices).toEqual([1]);
      expect(prepared.emitterCopyBaseIndices).toEqual([1, 1, 1]);
      expect(prepared.condensation?.emitters).toHaveLength(order);
      prepared.condensation!.emitters.forEach((copy, k) => {
        const turn: Affine4 = {
          m: symmetryRotation4(plane, (2 * Math.PI * k) / order, twist),
          t: [0, 0, 0, 0],
        };
        expectAt(back(copy, through(turn, image(MAP))), POINT);
        expectAt(copy.center, through(turn, image(MAP, [0, 0, 0, 0])));
        expect(copy.radius).toBeCloseTo(SIGMAS.max * RADIUS, 12);
        expect(copy.sigmaMin).toBe(SIGMAS.min);
        expect(copy.baseIndex).toBe(1);
        expect(copy.shadeIndex).toBe(1);
      });
    },
  );
});

describe("prepareSurfaceLens4", () => {
  it.each([
    ["without a post", MAP],
    ["with a post", WITH_POST],
  ])("takes a point back through an affine lens %s", (_what, lens) => {
    const { final, foldFinal } = prepareSurfaceLens4(lens, 1.5);

    expect(foldFinal).toBeNull();
    expectAt(back(final!, image(lens)), POINT);
  });

  it("takes a point back through each stage of a folding lens", () => {
    const lens: Transform = {
      ...WITH_POST,
      variations: [{ type: "boxfold", weight: 0.6 }],
    };
    const { final, foldFinal } = prepareSurfaceLens4(lens, 1.5);

    expect(final).toBeNull();
    // The fold itself lies between the two.
    expectAt(unPost(foldFinal!, through(POST, POINT)), POINT);
    expectAt(back(foldFinal!, image(MAP)), POINT);
  });

  it.each([
    ["without a post", MAP],
    ["with a post", WITH_POST],
  ])(
    "has a radius that reaches just around the ball drawn through a lens %s",
    (_what, lens) => {
      const radius = 1.5;
      const { visibleBoundingRadius } = prepareSurfaceLens4(lens, radius);

      const { max } = transformSigmas4(toTransform4(lens));
      expect(visibleBoundingRadius).toBeCloseTo(
        Math.hypot(...image(lens, [0, 0, 0, 0])) + max * radius,
        12,
      );
    },
  );

  it.each<{ type: VariationType; radius: number; at: Transform }>([
    { type: "boxfold", radius: 0.5, at: WITH_POST },
    { type: "boxfold", radius: 6, at: WITH_POST },
    { type: "spherefold", radius: 0.5, at: WITH_POST },
    { type: "spherefold", radius: 6, at: WITH_POST },
    { type: "mandelbox", radius: 0.5, at: WITH_POST },
    { type: "mandelbox", radius: 6, at: WITH_POST },
    // Surface draws a swirl only this near to the origin.
    {
      type: "swirl",
      radius: 0.2,
      at: {
        ...WITH_POST,
        position: [0.05, -0.08, 0.06],
        w: { ...WITH_POST.w, position: 0.04 },
      },
    },
  ])(
    "has a radius that holds what a $type lens draws of a ball of $radius",
    ({ type, radius, at }) => {
      const lens: Transform = {
        ...at,
        variations: [{ type, weight: 0.6 }],
      };
      const { visibleBoundingRadius } = prepareSurfaceLens4(lens, radius);
      const prepared = prepareChaosGame4([LIFTED[0]], toTransform4(lens));
      const rng = mulberry32(3);

      let reach = 0;
      for (let i = 0; i < 5000; i++) {
        const out = [0, 1, 2, 3].map(() => rng() - 0.5);
        const far = radius / Math.hypot(...out);
        const [x, y, z, w] = out.map((v) => v * far);
        reach = Math.max(
          reach,
          Math.hypot(...plotPoint4(prepared, x, y, z, w, rng)),
        );
      }
      expect(reach).toBeGreaterThan(visibleBoundingRadius / 3);
      expect(reach).toBeLessThanOrEqual(visibleBoundingRadius);
    },
  );
});

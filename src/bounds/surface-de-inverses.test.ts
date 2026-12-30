import { plotPoint } from "../chaos/chaos-game-orbit";
import { prepareChaosGame } from "../chaos/chaos-game-prepare";
import { applyAffine, composeAffine, symmetryRotation } from "../shape/affine";
import { mulberry32 } from "../shape/rng";
import type { Affine, Transform, VariationType } from "../shape/types";
import type { Vec3 } from "../shape/vec";
import {
  invertScheduleMaps,
  invertSurfaceMaps,
  prepareSurfaceCondensation,
  prepareSurfaceLens,
} from "./surface-de-inverses";
import { singularValues3, transformSigmas } from "./surface-de-transforms";

/** It moves, turns, scales and shears: no number of its matrix is zero, so a
 * wrong entry or a wrong sign anywhere shows. */
const MAP: Transform = {
  id: 1,
  position: [0.3, -0.7, 0.4],
  rotation: [0.5, -0.8, 1.1],
  scale: [0.4, 0.5, 0.3],
  shear: [0.2, -0.1, 0.3],
};
const POST: Affine = {
  m: [0.9, 0.2, -0.1, 0.1, 1.2, 0.3, -0.2, 0.15, 0.8],
  t: [0.25, -0.15, 0.35],
};
const WITH_POST: Transform = { ...MAP, id: 2, post: POST };
const POINT: Vec3 = [0.6, -0.9, 1.3];
const SIGMAS = transformSigmas(MAP);

const through = (a: Affine, p: Vec3): Vec3 => applyAffine(a, ...p);
const image = (t: Transform, p = POINT): Vec3 => {
  const moved = through(composeAffine(t), p);
  return t.post ? through(t.post, moved) : moved;
};
const back = ({ invM, invT }: { invM: number[]; invT: Vec3 }, p: Vec3) =>
  through({ m: invM, t: invT }, p);
const unPost = (
  map: { postInvM: number[] | null; postInvT: Vec3 | null },
  p: Vec3,
): Vec3 =>
  map.postInvM && map.postInvT
    ? through({ m: map.postInvM, t: map.postInvT }, p)
    : p;

function expectAt(is: Vec3, shouldBe: Vec3): void {
  is.forEach((v, i) => expect(v).toBeCloseTo(shouldBe[i], 12));
}

describe("invertSurfaceMaps", () => {
  const maps = invertSurfaceMaps(
    [MAP, WITH_POST],
    [MAP, WITH_POST].map(transformSigmas),
    false,
  );

  it("takes a point back through each map, and first through its post", () => {
    [MAP, WITH_POST].forEach((t, i) => {
      expectAt(back(maps[i], unPost(maps[i], image(t))), POINT);
    });
  });

  it("knows how much each stage shrinks at most", () => {
    expect(maps[0].postSigmaMin).toBe(1);
    expect(maps[1].postSigmaMin).toBe(singularValues3(POST.m).min);
    for (const { invM, invMSigmaMin } of maps) {
      expect(invMSigmaMin).toBeCloseTo(singularValues3(invM).min, 12);
    }
  });
});

describe("invertScheduleMaps", () => {
  const { scheduleMaps } = invertScheduleMaps({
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
      invertScheduleMaps({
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
    expect(invMSigmaMin).toBeCloseTo(singularValues3(invM).min, 12);
  });
});

describe("prepareSurfaceCondensation", () => {
  const RADIUS = 0.4;
  const emitter: Transform = {
    ...WITH_POST,
    emitter: {
      parts: [
        { primitive: { kind: "sphere", radius: RADIUS }, combine: "union" },
      ],
    },
  };

  it.each(["xy", "xz", "yz"] as const)(
    "places an emitter in every sector of a kaleidoscope in %s, its post left out",
    (plane) => {
      const order = 3;
      const step = (2 * Math.PI) / order;
      const prepared = prepareSurfaceCondensation(
        [MAP, emitter],
        true,
        1,
        { order, plane },
        order,
        step,
        undefined,
      );

      expect(prepared.emitterBaseIndices).toEqual([1]);
      expect(prepared.emitterCopyBaseIndices).toEqual([1, 1, 1]);
      expect(prepared.condensation?.emitters).toHaveLength(order);
      prepared.condensation!.emitters.forEach((copy, k) => {
        const turn: Affine = {
          m: symmetryRotation(plane, step * k),
          t: [0, 0, 0],
        };
        expectAt(back(copy, through(turn, image(MAP))), POINT);
        expectAt(copy.center, through(turn, image(MAP, [0, 0, 0])));
        expect(copy.radius).toBeCloseTo(SIGMAS.max * RADIUS, 12);
        expect(copy.sigmaMin).toBe(SIGMAS.min);
        expect(copy.baseIndex).toBe(1);
        expect(copy.shadeIndex).toBe(1);
      });
    },
  );
});

describe("prepareSurfaceLens", () => {
  const CENTER: Vec3 = [0.2, -0.3, 0.1];

  it("reaches as far as the ball itself without a lens", () => {
    expect(prepareSurfaceLens(null, 1.5, [2, 3, 6]).visibleBoundingRadius).toBe(
      8.5,
    );
  });

  it.each([
    ["without a post", MAP],
    ["with a post", WITH_POST],
  ])("takes a point back through an affine lens %s", (_what, lens) => {
    const { final, foldFinal } = prepareSurfaceLens(lens, 1.5, CENTER);

    expect(foldFinal).toBeNull();
    expectAt(back(final!, image(lens)), POINT);
  });

  it("takes a point back through each stage of a folding lens", () => {
    const lens: Transform = {
      ...WITH_POST,
      variations: [{ type: "boxfold", weight: 0.6 }],
    };
    const { final, foldFinal } = prepareSurfaceLens(lens, 1.5, CENTER);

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
      const { visibleBoundingRadius } = prepareSurfaceLens(
        lens,
        radius,
        CENTER,
      );

      expect(visibleBoundingRadius).toBeCloseTo(
        Math.hypot(...image(lens, CENTER)) + transformSigmas(lens).max * radius,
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
      },
    },
  ])(
    "has a radius that holds what a $type lens draws of a ball of $radius",
    ({ type, radius, at }) => {
      const lens: Transform = {
        ...at,
        variations: [{ type, weight: 0.6 }],
      };
      const { visibleBoundingRadius } = prepareSurfaceLens(
        lens,
        radius,
        CENTER,
      );
      const prepared = prepareChaosGame([MAP], lens);
      const rng = mulberry32(3);

      let reach = 0;
      for (let i = 0; i < 5000; i++) {
        const out = [0, 1, 2].map(() => rng() - 0.5);
        const far = radius / Math.hypot(...out);
        const [x, y, z] = out.map((v, a) => CENTER[a] + v * far);
        reach = Math.max(
          reach,
          Math.hypot(...plotPoint(prepared, x, y, z, rng)),
        );
      }
      expect(reach).toBeGreaterThan(visibleBoundingRadius / 3);
      expect(reach).toBeLessThanOrEqual(visibleBoundingRadius);
    },
  );
});

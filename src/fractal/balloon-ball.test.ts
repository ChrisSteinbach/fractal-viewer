import { cloudBalloonBall, surfaceBalloonBall } from "./balloon-ball";
import type { BalloonBallSystem } from "./balloon-ball";
import {
  balloonBall,
  balloonBall4,
  buildBalloonFromBall,
  invertBalloon,
} from "./balloon-de";
import { runChaosGame } from "./chaos-game";
import { runChaosGame4 } from "./chaos-game-4d";
import { rotationMatrix4, toTransform4 } from "./affine4";
import {
  doubleRotation,
  mengerSponge,
  pentatope,
  sierpinskiTetrahedron,
  swirlTetrahedronLens,
} from "./presets";
import { composeRotorProjection4, projectedOrigin4 } from "./project4";
import { mulberry32 } from "./rng";
import { buildSurfaceDE } from "./surface-de";
import { buildSurfaceDE4 } from "./surface-de-4d";
import type { Vec3 } from "./types";

function system(over: Partial<BalloonBallSystem>): BalloonBallSystem {
  return {
    transforms: sierpinskiTetrahedron(),
    finalTransform: null,
    symmetry: { order: 1, plane: "xz" },
    schedule: null,
    fourD: false,
    ...over,
  };
}

describe("surfaceBalloonBall", () => {
  it.each([
    ["a plain system", {}],
    ["a kaleidoscope", { symmetry: { order: 3, plane: "xz" as const } }],
    ["a final lens", { finalTransform: swirlTetrahedronLens() }],
    ["a schedule", { schedule: { transforms: mengerSponge(), depth: 2 } }],
  ])("is the rendered estimator's ball for %s", (_name, over) => {
    const s = system(over);
    const de = buildSurfaceDE(s.transforms, s.finalTransform, s.symmetry, {
      schedule: s.schedule,
    });
    expect(surfaceBalloonBall(s)).toEqual(balloonBall(de));
  });

  it("is the rendered estimator's ball in 4D", () => {
    const transforms = pentatope();
    expect(surfaceBalloonBall(system({ transforms, fourD: true }))).toEqual(
      balloonBall4(buildSurfaceDE4(transforms)),
    );
  });

  it("centres the tetrahedron's echo in its hollow, clear of the set", () => {
    const ball = surfaceBalloonBall(system({}))!;
    const { positions } = runChaosGame(
      sierpinskiTetrahedron(),
      50_000,
      mulberry32(7),
    );
    let nearest = Infinity;
    for (let i = 0; i < positions.length; i += 3) {
      nearest = Math.min(
        nearest,
        Math.hypot(
          positions[i] - ball.center[0],
          positions[i + 1] - ball.center[1],
          positions[i + 2] - ball.center[2],
        ),
      );
    }
    expect(nearest).toBeGreaterThan(0.4);
  });

  it("has no answer for a system Surface refuses", () => {
    const transforms = sierpinskiTetrahedron().map((t) => ({
      ...t,
      variations: [{ type: "sinusoidal" as const, weight: 1 }],
    }));
    expect(surfaceBalloonBall(system({ transforms }))).toBeNull();
  });

  it("has no answer under a live depth lift, and ignores a zeroed one", () => {
    expect(surfaceBalloonBall(system({ depthLift: { z: 0.5 } }))).toBeNull();
    expect(surfaceBalloonBall(system({ depthLift: { z: 0 } }))).not.toBeNull();
  });
});

describe("cloudBalloonBall", () => {
  it("agrees with the estimator's ball on a system that has both", () => {
    const { positions, count } = runChaosGame(
      sierpinskiTetrahedron(),
      100_000,
      mulberry32(3),
    );
    const cloud = cloudBalloonBall({ fourD: false, positions, count })!;
    const surface = surfaceBalloonBall(system({}))!;
    expect(cloud.radius / surface.radius).toBeCloseTo(1, 1);
    expect(
      Math.hypot(...cloud.center.map((v, i) => v - surface.center[i])),
    ).toBeLessThan(0.05 * surface.radius);
  });

  it("follows a cloud that sits away from the origin", () => {
    const positions = new Float32Array([9, 0, 0, 11, 0, 0, 10, 1, 0]);
    const ball = cloudBalloonBall({ fourD: false, positions, count: 3 })!;
    expect(ball.center).toEqual([10, 0, 0]);
    expect(ball.radius).toBeCloseTo(1.051, 6);
  });

  it("has no ball for an empty cloud", () => {
    expect(
      cloudBalloonBall({
        fourD: false,
        positions: new Float32Array(),
        count: 0,
      }),
    ).toBeNull();
  });
});

describe("the 4D sphere under a tumble about the cloud's centre", () => {
  it("echoes every point exactly as Surface's origin-pivoted view does", () => {
    const transforms = doubleRotation();
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      200,
      mulberry32(5),
    );
    const ball = surfaceBalloonBall(system({ transforms, fourD: true }))!;
    const rotor = rotationMatrix4({ xw: 0.8, yz: 0.3, zw: -0.5 });
    const pivoted = composeRotorProjection4(rotor, cloud.center);
    const atOrigin = composeRotorProjection4(rotor, [0, 0, 0, 0]);
    const shift = projectedOrigin4(rotor, cloud.center);
    expect(Math.hypot(...shift)).toBeGreaterThan(0.05);
    const surface = buildBalloonFromBall(ball, 1.6);
    const points = buildBalloonFromBall({ ...ball, center: shift }, 1.6);
    const at = (m: Float64Array, i: number): Vec3 =>
      [0, 1, 2].map(
        (r) =>
          m[r * 5] * cloud.positions[i * 3] +
          m[r * 5 + 1] * cloud.positions[i * 3 + 1] +
          m[r * 5 + 2] * cloud.positions[i * 3 + 2] +
          m[r * 5 + 3] * cloud.w[i] +
          m[r * 5 + 4],
      ) as Vec3;
    for (let i = 0; i < cloud.count; i++) {
      const inPoints = invertBalloon(points, at(pivoted, i));
      const inSurface = invertBalloon(surface, at(atOrigin, i));
      for (let a = 0; a < 3; a++) {
        expect(inPoints[a] - shift[a]).toBeCloseTo(inSurface[a], 8);
      }
    }
  });
});

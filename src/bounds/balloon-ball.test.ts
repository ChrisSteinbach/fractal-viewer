import {
  balloonBall,
  balloonBall4,
  balloonEnclosure,
  buildBalloon,
  buildBalloon4,
  cloudBalloonBall,
  surfaceBalloonBall,
} from "./balloon-ball";
import type { BalloonBallSystem } from "./balloon-ball";
import {
  BALLOON_RHO_MARGIN,
  buildBalloonFromBall,
  invertBalloon,
} from "../shape/balloon";
import { runChaosGame } from "../chaos/chaos-game";
import { runChaosGame4 } from "../chaos/chaos-game-4d";
import { rotationMatrix4, toTransform4 } from "../shape/affine4";
import {
  defaultTransforms,
  doubleRotation,
  mengerSponge,
  pentatope,
  sierpinskiTetrahedron,
} from "../examples/presets-flakes";
import { swirlTetrahedronLens } from "../examples/presets-surface";
import { composeRotorProjection4, projectedOrigin4 } from "../shape/project4";
import { mulberry32 } from "../shape/rng";
import { prepareSurface } from "./surface-de-prepare";
import { prepareSurface4 } from "./surface-de-prepare-4d";
import type { Transform } from "../shape/types";
import type { Vec3 } from "../shape/vec";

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

describe("balloonBall / buildBalloon", () => {
  it("uses the probe-fit ball for a plain system", () => {
    const de = prepareSurface(defaultTransforms(), null, {
      order: 1,
      plane: "xz",
    });
    const ball = balloonBall(de);
    expect(ball.center).toEqual(de.boundCenter);
    expect(ball.radius).toBe(de.boundingRadius);
  });

  it("uses the analytic origin-centered visible ball for a lens system", () => {
    // Shape copied from balloon-inversion.harness.ts's lensArchetype().
    const final: Transform = {
      id: 99,
      position: [0.15, -0.1, 0.05],
      rotation: [0.25, 0.4, 0.1],
      scale: [0.85, 0.85, 0.85],
      variations: [{ type: "boxfold", weight: 1 }],
    };
    const de = prepareSurface(defaultTransforms(), final, {
      order: 1,
      plane: "xz",
    });
    const ball = balloonBall(de);
    expect(ball.center).toEqual([0, 0, 0]);
    expect(ball.radius).toBe(de.visibleBoundingRadius);
  });

  it("encloses a plain frame with the build's enclosure", () => {
    const de = prepareSurface(
      defaultTransforms(),
      null,
      { order: 1, plane: "xz" },
      { enclosureCenter: [0.1, 0.2, -0.1] },
    );

    expect(de.enclosure).toBeDefined();
    expect(balloonEnclosure(de)).toBe(de.enclosure);
  });

  it("keeps a lens system's visible ball even when the build certified an enclosure", () => {
    // The enclosure certifies the RAW attractor; the lens shows its image.
    const final: Transform = {
      id: 99,
      position: [0.15, -0.1, 0.05],
      rotation: [0.25, 0.4, 0.1],
      scale: [0.85, 0.85, 0.85],
      variations: [{ type: "boxfold", weight: 1 }],
    };
    const de = prepareSurface(
      defaultTransforms(),
      final,
      { order: 1, plane: "xz" },
      { enclosureCenter: [0.1, 0.2, -0.1] },
    );

    expect(de.enclosure).toBeDefined();
    expect(balloonEnclosure(de)).toEqual(balloonBall(de));
  });

  it("falls back to the balloon's own ball when the build certified none", () => {
    const de = prepareSurface(defaultTransforms(), null, {
      order: 1,
      plane: "xz",
    });

    expect(balloonEnclosure(de)).toEqual(balloonBall(de));
  });

  it("margins the raw radius into rho and scales it by rMult into R", () => {
    const de = prepareSurface(defaultTransforms(), null, {
      order: 1,
      plane: "xz",
    });
    const ball = balloonBall(de);
    const b = buildBalloon(de, 1.6);
    expect(b.center).toEqual(ball.center);
    expect(b.rho).toBe(ball.radius * BALLOON_RHO_MARGIN);
    expect(b.R).toBe(1.6 * ball.radius);
  });
});

describe("balloonBall4", () => {
  it("returns the origin and visibleBoundingRadius with or without a final transform -- the 3D final-transform fork is absent because 4D's ball is origin-anchored by construction", () => {
    const transforms = pentatope();
    const plain = prepareSurface4(transforms);
    const finalTransform: Transform = {
      id: 99,
      position: [0.2, -0.1, 0.05],
      rotation: [0.25, 0.4, 0.1],
      scale: [0.85, 0.85, 0.85],
    };
    const lensed = prepareSurface4(transforms, finalTransform);
    expect(plain.final).toBeNull();
    expect(lensed.final).not.toBeNull();
    // The two systems' visible radii genuinely differ (a real final
    // transform moves the visible set), so the "same formula either way"
    // checks below are not vacuous.
    expect(lensed.visibleBoundingRadius).not.toBe(plain.visibleBoundingRadius);

    const ballPlain = balloonBall4(plain);
    expect(ballPlain.center).toEqual([0, 0, 0]);
    expect(ballPlain.radius).toBe(plain.visibleBoundingRadius);

    const ballLensed = balloonBall4(lensed);
    expect(ballLensed.center).toEqual([0, 0, 0]);
    expect(ballLensed.radius).toBe(lensed.visibleBoundingRadius);
  });

  it("bounds EVERY w-slice about the origin, which is the one new precondition the 4D shell bound has", () => {
    // The shell term DIVIDES by rho, so rho under-covering the drawn set
    // inflates the bound into genuine overshoot -- and in 4D the drawn set
    // is a SLICE. The transfer argument on estimateBalloonDistance4 says
    // the slice sits inside ball(0, R4) because |q| <= |(q, w0)| <= R4;
    // this is that inequality measured, on the set the chaos game plots
    // rather than on the claim.
    const de4 = prepareSurface4(pentatope());
    const radius = balloonBall4(de4).radius;
    const cloud = runChaosGame4(
      pentatope().map(toTransform4),
      40000,
      mulberry32(0x5b1c4),
    );
    // NOTE the storage: `runChaosGame4` keeps xyz at stride 3 and `w` in
    // its OWN array (the cloud uploads them as separate attributes), so a
    // stride-4 read here silently mixes coordinates from three different
    // points — which is exactly what a first cut of this test did, and it
    // "found" a 6.8% ball violation that does not exist.
    let worst4 = 0;
    let worst3 = 0;
    for (let i = 0; i < cloud.count; i++) {
      const x = cloud.positions[i * 3];
      const y = cloud.positions[i * 3 + 1];
      const z = cloud.positions[i * 3 + 2];
      const w = cloud.w[i];
      worst4 = Math.max(worst4, Math.hypot(x, y, z, w));
      worst3 = Math.max(worst3, Math.hypot(x, y, z));
    }
    // The 4D ball covers the 4D set...
    expect(worst4).toBeLessThanOrEqual(radius);
    // ...and therefore every slice's 3D projection, with room to spare
    // (the projection drops |w|, so this is the strictly easier bound —
    // asserted separately because it is the one the shell term uses).
    expect(worst3).toBeLessThanOrEqual(radius);
    expect(worst3).toBeLessThanOrEqual(worst4);
  });
});

describe("buildBalloon4", () => {
  it("margins the raw radius into rho and scales it by rMult into R, exactly as buildBalloon does", () => {
    const de4 = prepareSurface4(pentatope());
    const ball = balloonBall4(de4);
    const b = buildBalloon4(de4, 1.6);
    expect(b.center).toEqual(ball.center);
    expect(b.rho).toBe(ball.radius * BALLOON_RHO_MARGIN);
    expect(b.R).toBe(1.6 * ball.radius);
  });
});

describe("surfaceBalloonBall", () => {
  it.each([
    ["a plain system", {}],
    ["a kaleidoscope", { symmetry: { order: 3, plane: "xz" as const } }],
    ["a final lens", { finalTransform: swirlTetrahedronLens() }],
    ["a schedule", { schedule: { transforms: mengerSponge(), depth: 2 } }],
  ])("is the prepared system's ball for %s", (_name, over) => {
    const s = system(over);
    const de = prepareSurface(s.transforms, s.finalTransform, s.symmetry, {
      schedule: s.schedule,
    });
    expect(surfaceBalloonBall(s)).toEqual(balloonBall(de));
  });

  it("is the prepared system's ball in 4D", () => {
    const transforms = pentatope();
    expect(surfaceBalloonBall(system({ transforms, fourD: true }))).toEqual(
      balloonBall4(prepareSurface4(transforms)),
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

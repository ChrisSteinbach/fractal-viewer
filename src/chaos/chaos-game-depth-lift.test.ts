import { runChaosGame } from "./chaos-game";
import { prepareChaosGame } from "./chaos-game-prepare";
import { runChaosGame4 } from "./chaos-game-4d";
import { toTransform4 } from "../shape/affine4";
import { mulberry32 } from "../shape/rng";
import type { Transform } from "../shape/types";

/** A planar Sierpinski triangle in the z = 0 plane (z contracts to 0), with
 * authored flam3 colors so the color walk is not the derived spread. */
function planarTriangle(): Transform[] {
  return [
    {
      id: 0,
      position: [-0.5, -0.4, 0],
      rotation: [0, 0, 0],
      scale: [0.5, 0.5, 0.5],
      colorIndex: 0,
      colorSpeed: 0.7,
    },
    {
      id: 1,
      position: [0.5, -0.4, 0],
      rotation: [0, 0, 0],
      scale: [0.5, 0.5, 0.5],
      colorIndex: 1,
      colorSpeed: 0.3,
    },
    {
      id: 2,
      position: [0, 0.5, 0],
      rotation: [0, 0, 0.2],
      scale: [0.5, 0.5, 0.5],
      colorIndex: 0.25,
    },
  ];
}

describe("depth lift — Points (runChaosGame)", () => {
  it("an off lift is byte-identical to no lift", () => {
    const plain = runChaosGame(planarTriangle(), 5000, mulberry32(3));
    const off = runChaosGame(
      planarTriangle(),
      5000,
      mulberry32(3),
      null,
      undefined,
      undefined,
      null,
      { z: 0, w: 0 },
    );
    expect(off.positions).toEqual(plain.positions);
  });

  it("keeps the xy shadow point for point", () => {
    const plain = runChaosGame(planarTriangle(), 5000, mulberry32(3));
    const lifted = runChaosGame(
      planarTriangle(),
      5000,
      mulberry32(3),
      null,
      undefined,
      undefined,
      null,
      { z: 2 },
    );
    for (let i = 0; i < 5000; i++) {
      expect(lifted.positions[i * 3]).toBe(plain.positions[i * 3]);
      expect(lifted.positions[i * 3 + 1]).toBe(plain.positions[i * 3 + 1]);
    }
  });

  it("lifts z by amount·(c − ½), c the flam3 color walk", () => {
    const transforms = planarTriangle();
    const plain = runChaosGame(transforms, 5000, mulberry32(3));
    const lifted = runChaosGame(
      transforms,
      5000,
      mulberry32(3),
      null,
      undefined,
      undefined,
      null,
      { z: 2 },
    );
    const prepared = prepareChaosGame(transforms);
    let c = 0.5;
    for (let i = 0; i < 5000; i++) {
      const b = lifted.transformIndices[i];
      c =
        c * (1 - prepared.colorSpeed[b]) +
        prepared.colorIndex[b] * prepared.colorSpeed[b];
      expect(lifted.positions[i * 3 + 2]).toBeCloseTo(
        plain.positions[i * 3 + 2] + 2 * (c - 0.5),
        5,
      );
    }
  });
});

describe("depth lift — 4D Points (runChaosGame4)", () => {
  it("pins a flat system's w so each point sits exactly on its map's sheet", () => {
    const transforms = planarTriangle().map(toTransform4);
    const lifted = runChaosGame4(
      transforms,
      3000,
      mulberry32(4),
      null,
      undefined,
      undefined,
      null,
      { w: 3 },
    );
    // Three maps: even spread 0, ½, 1 → sheets at −1.5, 0, +1.5.
    const sheets = [-1.5, 0, 1.5];
    for (let i = 0; i < 3000; i++) {
      expect(lifted.w[i]).toBeCloseTo(sheets[lifted.transformIndices[i]], 6);
    }
  });

  it("adds the sheet on top of a genuinely 4D system's own w", () => {
    const transforms = planarTriangle().map((t) => ({
      ...toTransform4(t),
      position: [t.position[0], t.position[1], 0, 0.3] as [
        number,
        number,
        number,
        number,
      ],
    }));
    const plain = runChaosGame4(transforms, 3000, mulberry32(4));
    const lifted = runChaosGame4(
      transforms,
      3000,
      mulberry32(4),
      null,
      undefined,
      undefined,
      null,
      { w: 3 },
    );
    const sheets = [-1.5, 0, 1.5];
    for (let i = 0; i < 3000; i++) {
      expect(lifted.w[i]).toBeCloseTo(
        plain.w[i] + sheets[lifted.transformIndices[i]],
        5,
      );
    }
  });
});

/** A planar, imported-style genome: zero z scale, flam3 variations whose
 * weight sums exceed 1 (the carried-z divergence risk). */
function planarGenome(): Transform[] {
  return [
    {
      id: 0,
      position: [-0.4, -0.3, 0],
      rotation: [0, 0, 0.3],
      scale: [0.6, 0.5, 0],
      variations: [
        { type: "linear", weight: 1.4 },
        { type: "sinusoidal", weight: 1.2 },
      ],
    },
    {
      id: 1,
      position: [0.5, -0.2, 0],
      rotation: [0, 0, -0.8],
      scale: [0.55, 0.6, 0],
      variations: [{ type: "spherical", weight: 1 }],
    },
    {
      id: 2,
      position: [0, 0.6, 0],
      rotation: [0, 0, 1.9],
      scale: [0.5, 0.45, 0],
      shear: [0.2, 0, 0],
    },
  ];
}

describe("inflateTransforms", () => {
  it("folds a planar genome out of the plane", () => {
    const run = runChaosGame(
      planarGenome(),
      4000,
      mulberry32(1),
      null,
      undefined,
      undefined,
      null,
      { inflateZ: 0.5 },
    );
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < run.count; i++) {
      minZ = Math.min(minZ, run.positions[i * 3 + 2]);
      maxZ = Math.max(maxZ, run.positions[i * 3 + 2]);
    }
    expect(maxZ - minZ).toBeGreaterThan(0.1);
  });

  it("keeps the inflated orbit bounded despite weight sums above 1", () => {
    const run = runChaosGame(
      planarGenome(),
      20000,
      mulberry32(2),
      null,
      undefined,
      undefined,
      null,
      { inflateZ: 1.2 },
    );
    let maxAbsZ = 0;
    for (let i = 0; i < run.count; i++) {
      maxAbsZ = Math.max(maxAbsZ, Math.abs(run.positions[i * 3 + 2]));
    }
    expect(maxAbsZ).toBeLessThan(10);
  });
});

describe("inflateTransforms4", () => {
  it("spreads a flat genome into bounded w", () => {
    const run = runChaosGame4(
      planarGenome().map(toTransform4),
      20000,
      mulberry32(3),
      null,
      undefined,
      undefined,
      null,
      { inflateW: 0.8 },
    );
    let minW = Infinity;
    let maxW = -Infinity;
    for (let i = 0; i < run.count; i++) {
      minW = Math.min(minW, run.w[i]);
      maxW = Math.max(maxW, run.w[i]);
    }
    expect(maxW - minW).toBeGreaterThan(0.1);
    expect(Math.max(-minW, maxW)).toBeLessThan(10);
  });
});

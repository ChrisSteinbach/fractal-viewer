import { runChaosGame, prepareChaosGame } from "./chaos-game";
import { prepareChaosGame4, runChaosGame4 } from "./chaos-game-4d";
import { toTransform4 } from "./affine4";
import {
  authorDepthLift,
  depthLiftIsActive,
  depthLiftIsNonFlat,
  resolveDepthLift,
} from "./depth-lift";
import { accumulateFlame } from "./flame";
import { accumulateFlame4 } from "./flame-4d";
import type { FourDView } from "./project4";
import { mulberry32 } from "./rng";
import type { Transform } from "./types";
import { computeVoxelBounds } from "./voxel";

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

/** Row-major 4x4: orthographic head-on view (x, y kept, z ignored). */
const HEAD_ON = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1];
/** Row-major 4x4: x' = (x + z)/2 — a view that sees depth. */
const OBLIQUE = [0.5, 0, 0.5, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1];

const FLAT_VIEW: FourDView = {
  invWAmp: 1,
  sliceOn: false,
  sliceCenter: 0,
  sliceWidth: 1,
  sliceRelativeColor: false,
};
/** Row-major 4x5 rotor+camera: clipX = x, clipY = y, clipW = 1, sRaw = w. */
const FLAT_PROJECTION4 = new Float64Array([
  1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0,
]);
/** clipX = (x + w)/2: a 4D view that sees the w sheets. */
const W_PROJECTION4 = new Float64Array([
  0.5, 0, 0, 0.5, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0,
]);

describe("resolveDepthLift", () => {
  it("resolves an absent block to off", () => {
    expect(resolveDepthLift(undefined)).toEqual({
      z: 0,
      w: 0,
      inflateZ: 0,
      inflateW: 0,
    });
  });

  it("reads non-finite amounts as zero", () => {
    expect(resolveDepthLift({ z: Number.NaN, w: Infinity })).toEqual({
      z: 0,
      w: 0,
      inflateZ: 0,
      inflateW: 0,
    });
  });

  it("is active only with a nonzero amount", () => {
    expect(depthLiftIsActive({ z: 0, w: 0 })).toBe(false);
    expect(depthLiftIsActive({ z: 0.4 })).toBe(true);
  });

  it("is non-flat only with a nonzero w", () => {
    expect(depthLiftIsNonFlat({ z: 1 })).toBe(false);
    expect(depthLiftIsNonFlat({ w: 1 })).toBe(true);
  });
});

describe("authorDepthLift", () => {
  it("removes the block when both amounts return to zero", () => {
    expect(authorDepthLift({ z: 0, w: 0 })).toBeUndefined();
  });

  it("writes only the nonzero keys", () => {
    expect(authorDepthLift({ z: 0.5, w: 0 })).toEqual({ z: 0.5 });
  });
});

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

describe("depth lift — Flame (accumulateFlame)", () => {
  it("leaves the head-on histogram unchanged", () => {
    const plain = accumulateFlame(
      prepareChaosGame(planarTriangle()),
      HEAD_ON,
      64,
      64,
      20000,
      mulberry32(9),
      [[1, 1, 1]],
    );
    const lifted = accumulateFlame(
      prepareChaosGame(planarTriangle(), null, undefined, null, { z: 2 }),
      HEAD_ON,
      64,
      64,
      20000,
      mulberry32(9),
      [[1, 1, 1]],
    );
    expect(lifted.hits).toEqual(plain.hits);
  });

  it("changes the histogram seen from an oblique view", () => {
    const plain = accumulateFlame(
      prepareChaosGame(planarTriangle()),
      OBLIQUE,
      64,
      64,
      20000,
      mulberry32(9),
      [[1, 1, 1]],
    );
    const lifted = accumulateFlame(
      prepareChaosGame(planarTriangle(), null, undefined, null, { z: 2 }),
      OBLIQUE,
      64,
      64,
      20000,
      mulberry32(9),
      [[1, 1, 1]],
    );
    expect(lifted.hits).not.toEqual(plain.hits);
  });
});

describe("depth lift — Solid bounds (computeVoxelBounds)", () => {
  it("encloses the lifted depth", () => {
    const plain = computeVoxelBounds(
      prepareChaosGame(planarTriangle()),
      mulberry32(5),
    );
    const lifted = computeVoxelBounds(
      prepareChaosGame(planarTriangle(), null, undefined, null, { z: 6 }),
      mulberry32(5),
    );
    expect(lifted.max[2] - lifted.min[2]).toBeGreaterThan(
      2 * (plain.max[2] - plain.min[2]),
    );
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

describe("depth lift — 4D Flame (accumulateFlame4)", () => {
  const color = {
    kind: "transform" as const,
    palette: [[1, 1, 1]] as [number, number, number][],
  };

  it("leaves the flat xy projection unchanged", () => {
    const transforms = planarTriangle().map(toTransform4);
    const plain = accumulateFlame4(
      prepareChaosGame4(transforms),
      FLAT_PROJECTION4,
      FLAT_VIEW,
      64,
      64,
      20000,
      mulberry32(2),
      color,
    );
    const lifted = accumulateFlame4(
      prepareChaosGame4(transforms, null, undefined, null, { z: 2, w: 2 }),
      FLAT_PROJECTION4,
      FLAT_VIEW,
      64,
      64,
      20000,
      mulberry32(2),
      color,
    );
    expect(lifted.hits).toEqual(plain.hits);
  });

  it("separates the w sheets in a view that sees w", () => {
    const transforms = planarTriangle().map(toTransform4);
    const plain = accumulateFlame4(
      prepareChaosGame4(transforms),
      W_PROJECTION4,
      FLAT_VIEW,
      64,
      64,
      20000,
      mulberry32(2),
      color,
    );
    const lifted = accumulateFlame4(
      prepareChaosGame4(transforms, null, undefined, null, { w: 2 }),
      W_PROJECTION4,
      FLAT_VIEW,
      64,
      64,
      20000,
      mulberry32(2),
      color,
    );
    expect(lifted.hits).not.toEqual(plain.hits);
  });
});

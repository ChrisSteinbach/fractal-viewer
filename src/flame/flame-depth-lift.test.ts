import { prepareChaosGame } from "../chaos/chaos-game-prepare";
import { prepareChaosGame4 } from "../chaos/chaos-game-prepare-4d";
import { toTransform4 } from "../shape/affine4";
import { accumulateFlame } from "./flame";
import { accumulateFlame4 } from "./flame-4d";
import type { FourDView } from "../shape/project4";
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

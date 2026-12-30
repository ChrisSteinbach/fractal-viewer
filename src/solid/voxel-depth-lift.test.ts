import { prepareChaosGame } from "../chaos/chaos-game-prepare";
import { mulberry32 } from "../shape/rng";
import type { Transform } from "../shape/types";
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

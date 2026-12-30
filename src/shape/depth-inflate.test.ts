import { composeAffine } from "./affine";
import { composeAffine4, toTransform4 } from "./affine4";

import {
  inflateContraction,
  inflateTransforms,
  inflateTransforms4,
} from "./depth-inflate";
import { depthLiftIsNonFlat } from "./depth-lift";

import type { Transform } from "./types";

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

describe("inflateContraction", () => {
  it("is the areal contraction for a purely affine map", () => {
    expect(inflateContraction(0.5, 0.32, undefined)).toBeCloseTo(0.4, 12);
  });

  it("divides by a variation weight sum above 1", () => {
    expect(
      inflateContraction(0.5, 0.5, [
        { type: "linear", weight: 2 },
        { type: "swirl", weight: -1 },
      ]),
    ).toBeCloseTo(0.5 / 3, 12);
  });
});

describe("inflateTransforms", () => {
  it("returns the document's own array when the tilt is 0", () => {
    const transforms = planarGenome();
    expect(inflateTransforms(transforms, { z: 1, w: 1 })).toBe(transforms);
  });

  it("leaves a map that already has a z scale at that scale", () => {
    const solid: Transform = { ...planarGenome()[2], scale: [0.5, 0.5, 0.7] };
    const [inflated] = inflateTransforms([solid], { inflateZ: 0.4 });
    expect(inflated.scale[2]).toBe(0.7);
  });
});

describe("inflateTransforms4", () => {
  it("returns the document's own array when both tilts are 0", () => {
    const transforms4 = planarGenome().map(toTransform4);
    expect(inflateTransforms4(transforms4, { z: 1 })).toBe(transforms4);
  });

  it("inflates xyz exactly as the 3D twin does when the w tilt is 0", () => {
    const lift = { inflateZ: 0.6 };
    const three = inflateTransforms(planarGenome(), lift);
    const four = inflateTransforms4(planarGenome().map(toTransform4), lift);
    three.forEach((t, i) => {
      const a3 = composeAffine(t);
      const a4 = composeAffine4(four[i]);
      const p4 = four[i].post4!;
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) {
          expect(a4.m[r * 4 + c]).toBeCloseTo(a3.m[r * 3 + c], 12);
          expect(p4.m[r * 4 + c]).toBeCloseTo(t.post!.m[r * 3 + c], 12);
        }
        expect(p4.t[r]).toBeCloseTo(t.post!.t[r], 12);
      }
    });
  });

  it("makes the scene 4D with a w tilt", () => {
    expect(depthLiftIsNonFlat({ inflateW: 0.3 })).toBe(true);
  });
});

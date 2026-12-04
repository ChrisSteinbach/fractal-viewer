import {
  applyAffine,
  composeAffine,
  decomposeAffine,
  rotationMatrixXYZ,
  shearMatrix,
} from "./affine";
import type { Transform, Vec3 } from "./types";

const HALF_PI = Math.PI / 2;

function transform(overrides: Partial<Transform>): Transform {
  return {
    id: 0,
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    ...overrides,
  };
}

function expectVecClose(actual: number[], expected: number[]): void {
  expect(actual).toHaveLength(expected.length);
  expected.forEach((value, i) => expect(actual[i]).toBeCloseTo(value, 10));
}

describe("rotationMatrixXYZ", () => {
  it("is the identity for zero angles", () => {
    expectVecClose(rotationMatrixXYZ(0, 0, 0), [1, 0, 0, 0, 1, 0, 0, 0, 1]);
  });

  it("rotates (0,1,0) to (0,0,1) about the X axis", () => {
    const a = composeAffine(transform({ rotation: [HALF_PI, 0, 0] }));
    expectVecClose(applyAffine(a, 0, 1, 0), [0, 0, 1]);
  });

  it("rotates (1,0,0) to (0,0,-1) about the Y axis", () => {
    const a = composeAffine(transform({ rotation: [0, HALF_PI, 0] }));
    expectVecClose(applyAffine(a, 1, 0, 0), [0, 0, -1]);
  });

  it("rotates (1,0,0) to (0,1,0) about the Z axis", () => {
    const a = composeAffine(transform({ rotation: [0, 0, HALF_PI] }));
    expectVecClose(applyAffine(a, 1, 0, 0), [0, 1, 0]);
  });
});

describe("composeAffine + applyAffine", () => {
  it("translates by the transform position", () => {
    const a = composeAffine(transform({ position: [1, 2, 3] }));
    expectVecClose(applyAffine(a, 0, 0, 0), [1, 2, 3]);
    expectVecClose(applyAffine(a, 1, 1, 1), [2, 3, 4]);
  });

  it("scales per axis before translating", () => {
    const a = composeAffine(transform({ scale: [2, 3, 4] }));
    expectVecClose(applyAffine(a, 1, 1, 1), [2, 3, 4]);
  });

  it("applies scale, then rotation, then translation", () => {
    // Scale (1,1,1)->(2,2,2), rotate 90° about Z: (2,2,2)->(-2,2,2),
    // then translate by (10,0,0) -> (8,2,2).
    const a = composeAffine(
      transform({
        position: [10, 0, 0],
        rotation: [0, 0, HALF_PI],
        scale: [2, 2, 2],
      }),
    );
    expectVecClose(applyAffine(a, 1, 1, 1), [8, 2, 2]);
  });

  it("halves toward a corner like the default Sierpinski-style map", () => {
    const a = composeAffine(
      transform({ position: [0.5, 0.5, 0.5], scale: [0.5, 0.5, 0.5] }),
    );
    expectVecClose(applyAffine(a, 1, 1, 1), [1, 1, 1]);
    expectVecClose(applyAffine(a, -1, -1, -1), [0, 0, 0]);
  });
});

describe("composeAffine shear", () => {
  it("is identical to no shear when shear is zero", () => {
    const base = composeAffine(transform({ scale: [2, 3, 4] }));
    const zero = composeAffine(
      transform({ scale: [2, 3, 4], shear: [0, 0, 0] }),
    );
    expectVecClose(zero.m, base.m);
  });

  it("shears x by y (the XY component)", () => {
    // M = U with shear [1,0,0]: x' = x + y, y and z unchanged.
    const a = composeAffine(transform({ shear: [1, 0, 0] }));
    expectVecClose(applyAffine(a, 0, 1, 0), [1, 1, 0]);
    expectVecClose(applyAffine(a, 1, 0, 0), [1, 0, 0]);
  });

  it("shears x by z and y by z (XZ and YZ components)", () => {
    const xz = composeAffine(transform({ shear: [0, 1, 0] }));
    expectVecClose(applyAffine(xz, 0, 0, 1), [1, 0, 1]); // x += z
    const yz = composeAffine(transform({ shear: [0, 0, 1] }));
    expectVecClose(applyAffine(yz, 0, 0, 1), [0, 1, 1]); // y += z
  });

  it("applies shear before scale (M = R · diag(scale) · U)", () => {
    // Shear x by y, then scale x by 2: x' = 2·(x + y).
    const a = composeAffine(transform({ scale: [2, 1, 1], shear: [1, 0, 0] }));
    expectVecClose(applyAffine(a, 1, 1, 0), [4, 1, 0]);
  });

  it("can reproduce a non-orthogonal (sheared) map a pure scale+rotation can't", () => {
    // Columns of the linear part need not be orthogonal once sheared.
    const a = composeAffine(transform({ shear: [0.5, 0, 0] }));
    const col0 = [a.m[0], a.m[3], a.m[6]];
    const col1 = [a.m[1], a.m[4], a.m[7]];
    const dot = col0[0] * col1[0] + col0[1] * col1[1] + col0[2] * col1[2];
    expect(dot).toBeCloseTo(0.5); // 0 would mean orthogonal (no shear)
  });
});

describe("shearMatrix", () => {
  it("is the identity for zero shear", () => {
    expectVecClose(shearMatrix([0, 0, 0]), [1, 0, 0, 0, 1, 0, 0, 0, 1]);
  });

  it("puts [xy, xz, yz] on the off-diagonal of a unit upper-triangular matrix", () => {
    // prettier-ignore
    expectVecClose(shearMatrix([0.3, -0.5, 0.7]), [
      1, 0.3, -0.5,
      0, 1,    0.7,
      0, 0,    1,
    ]);
  });

  it("matches the U composeAffine folds in, so guides can't drift from the fractal", () => {
    // With identity rotation and unit scale, composeAffine's linear part is
    // exactly U — the same convention, encoded two ways, pinned to agree.
    const shear: Vec3 = [0.3, -0.5, 0.7];
    expectVecClose(composeAffine(transform({ shear })).m, shearMatrix(shear));
  });
});

describe("decomposeAffine", () => {
  it("decomposes the identity to plain zeros and unit scale", () => {
    const parts = decomposeAffine({
      m: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      t: [0, 0, 0],
    });
    expect(parts).toEqual({
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      shear: [0, 0, 0],
    });
    expect(Object.is(parts.rotation[2], -0)).toBe(false);
  });

  it("recovers the channels a sheared, rotated, mirrored map was composed from", () => {
    const source = {
      position: [0.3, -1.2, 0.5] as Vec3,
      rotation: [0.4, -0.7, 1.1] as Vec3,
      scale: [0.8, -0.45, 1.3] as Vec3,
      shear: [0.25, -0.6, 0.9] as Vec3,
    };
    const parts = decomposeAffine(composeAffine(source));
    expectVecClose(parts.position, source.position);
    expectVecClose(parts.rotation, source.rotation);
    expectVecClose(parts.scale, source.scale);
    expectVecClose(parts.shear, source.shear);
  });

  it("round-trips arbitrary matrices through composeAffine", () => {
    // A fixed spread of general 3x3s, both determinant signs.
    const samples = [
      [0.9, -0.3, 0.2, 0.4, 1.1, -0.5, -0.2, 0.6, 0.7],
      [-0.5, 0.2, 0.1, 0.3, 0.4, 0.9, 0.8, -0.6, 0.05],
      [2, 0.1, -1, 0, -0.3, 0.2, 0.5, 0.5, 0.5],
    ];
    for (const m of samples) {
      const recomposed = composeAffine(decomposeAffine({ m, t: [1, 2, 3] }));
      expectVecClose(recomposed.m, m);
      expectVecClose(recomposed.t, [1, 2, 3]);
    }
  });

  it("decomposes a lifted flam3 2D post as a Z rotation with the mirror on Y", () => {
    // electricsheep.247.26977's waves2 post, transposed into our row-major
    // [[a c] [b d]] layout with z left alone, then mirrored.
    const a = 1.01425;
    const b = 0.0222738;
    const parts = decomposeAffine({
      m: [a, b, 0, -b, -a, 0, 0, 0, 1],
      t: [-0.235982, -0.00124673, 0],
    });
    expect(parts.rotation[0]).toBeCloseTo(0, 12);
    expect(parts.rotation[1]).toBeCloseTo(0, 12);
    expect(parts.rotation[2]).toBeCloseTo(Math.atan2(-b, a), 12);
    expect(parts.scale[0]).toBeCloseTo(Math.hypot(a, b), 12);
    expect(parts.scale[1]).toBeLessThan(0);
    expect(parts.scale[2]).toBeCloseTo(1, 12);
    expect(parts.shear[1]).toBeCloseTo(0, 12);
    expect(parts.shear[2]).toBeCloseTo(0, 12);
  });

  it("round-trips a matrix whose first column is zero", () => {
    const m = [0, 0.5, 0.2, 0, -0.3, 0.4, 0, 0.1, 0.9];
    const recomposed = composeAffine(decomposeAffine({ m, t: [0, 0, 0] }));
    expectVecClose(recomposed.m, m);
  });
});

import { NO_PRE_AFFINE_COUPLING, preAffineCoupling } from "./variation-params";
import { composeVariations } from "./variations";
import { composeVariations4, preAffineCoupling4 } from "./variations4";
import { mulberry32 } from "./rng";
import { VARIATION_TYPES } from "./types";
import type { Rng } from "./rng";
import type { Variation } from "./types";
import type { Vec4 } from "./vec";

/** Apply a single 3D variation at weight 1 — straight from the public API. */
function warp3(
  type: Variation["type"],
  x: number,
  y: number,
  z: number,
  rng: Rng,
): [number, number, number] {
  const blend = composeVariations([{ type, weight: 1 }]);
  if (!blend) throw new Error(`expected a 3D blend for ${type}`);
  return blend(x, y, z, rng);
}

/** Apply a single 4D variation at weight 1 — straight from the public API. */
function warp4(
  type: Variation["type"],
  x: number,
  y: number,
  z: number,
  w: number,
  rng: Rng = Math.random,
): Vec4 {
  const blend = composeVariations4([{ type, weight: 1 }]);
  if (!blend) throw new Error(`expected a 4D blend for ${type}`);
  return blend(x, y, z, w, rng);
}

describe("4D variation anchor property", () => {
  // The load-bearing property of the whole embed: at w = 0 each lifted warp is
  // BIT-identical to its 3D counterpart and emits w' = 0. Exact (toBe), for
  // every type — including julia, fed two identically-seeded RNGs so it draws
  // the same branch bit on each side.
  it("every lifted variation equals its 3D counterpart at w = 0 and returns w' = 0", () => {
    for (const type of VARIATION_TYPES) {
      for (const seed of [1, 5, 42, 500]) {
        const rng = mulberry32(seed);
        const x = (rng() - 0.5) * 3;
        const y = (rng() - 0.5) * 3;
        const z = (rng() - 0.5) * 3;
        const [x3, y3, z3] = warp3(type, x, y, z, mulberry32(99));
        const [x4, y4, z4, w4] = warp4(type, x, y, z, 0, mulberry32(99));
        expect(x4).toBe(x3);
        expect(y4).toBe(y3);
        expect(z4).toBe(z3);
        expect(w4).toBe(0);
      }
    }
  });

  // The origin is where several warps would divide by zero without their EPS
  // floor; the 4D radius must keep them finite too (and still w' = 0 at w = 0).
  it("stays finite at the origin for every type", () => {
    for (const type of VARIATION_TYPES) {
      const [x, y, z, w] = warp4(type, 0, 0, 0, 0, () => 0.5);
      for (const c of [x, y, z, w]) expect(Number.isFinite(c)).toBe(true);
    }
  });
});

describe("4D variation radius and carry-through", () => {
  it("spherical uses the full 4D radius (so w genuinely participates)", () => {
    // At (1, 0, 0, 1) the 4D squared radius is 2, so c = 1/2: every coordinate
    // is halved. A purely-3D (z-only) radius would leave w untouched — this
    // pins that w is really in the radius.
    const [x, y, z, w] = warp4("spherical", 1, 0, 0, 1);
    expect(x).toBeCloseTo(0.5, 12);
    expect(y).toBeCloseTo(0, 12);
    expect(z).toBeCloseTo(0, 12);
    expect(w).toBeCloseTo(0.5, 12);
  });

  it("bubble uses the full 4D radius", () => {
    // c = 4 / (r² + 4) with r² = 1 + 1 = 2, so c = 4/6 = 2/3; x and w scale by c.
    const [x, , , w] = warp4("bubble", 1, 0, 0, 1);
    expect(x).toBeCloseTo(2 / 3, 12);
    expect(w).toBeCloseTo(2 / 3, 12);
  });

  it("swirl carries w through and (per the 3D convention) preserves the planar radius", () => {
    // swirl rotates in the xy-plane by an angle set by the FULL 4D radius, so it
    // preserves hypot(x, y) and passes z AND w through unchanged — the 4D mirror
    // of variations.ts's "preserves the planar radius and passes z through".
    const [x, y, z, w] = warp4("swirl", 0.3, 0.4, 0.7, 0.5);
    expect(Math.hypot(x, y)).toBeCloseTo(0.5, 12); // hypot(0.3, 0.4)
    expect(z).toBe(0.7);
    expect(w).toBe(0.5);
  });

  it("a purely-angular warp (polar) passes both z and w through untouched", () => {
    const [, , z, w] = warp4("polar", 0.3, -0.6, 0.2, -0.9);
    expect(z).toBe(0.2);
    expect(w).toBe(-0.9);
  });

  it("boxfold folds w like the spatial axes", () => {
    // fold(1.5) = 2 − 1.5 = 0.5 on w, while the in-box axes pass through.
    const [x, y, z, w] = warp4("boxfold", 0.2, -0.4, 0.9, 1.5);
    expect([x, y, z]).toEqual([0.2, -0.4, 0.9]);
    expect(w).toBeCloseTo(0.5, 12);
  });

  it("spherefold uses the full 4D radius (so w genuinely participates)", () => {
    // The spatial radius alone (r² = 0.16) sits in the inner ball (×4), but w
    // pushes the FULL radius into the inversion band: r² = 0.16 + 0.81 = 0.97,
    // so every coordinate divides by 0.97 instead. This pins that w is really
    // in the radius, not just carried through.
    const [x, y, z, w] = warp4("spherefold", 0.4, 0, 0, 0.9);
    expect(x).toBeCloseTo(0.4 / 0.97, 12);
    expect(y).toBeCloseTo(0, 12);
    expect(z).toBeCloseTo(0, 12);
    expect(w).toBeCloseTo(0.9 / 0.97, 12);
  });

  it("mandelbox is exactly spherefold composed after boxfold in 4D", () => {
    const [bx, by, bz, bw] = warp4("boxfold", 1.3, -0.2, 0.4, -1.7);
    expect(warp4("mandelbox", 1.3, -0.2, 0.4, -1.7)).toEqual(
      warp4("spherefold", bx, by, bz, bw),
    );
  });
});

describe("4D exact-flam3 batch parity", () => {
  it("lifts authored bipolar/PDJ params and transform-coupled rings exactly through xy", () => {
    const cases: Array<{ variation: Variation; preX?: number }> = [
      {
        variation: { type: "bipolar", weight: 0.7, bipolarShift: -1.25 },
      },
      {
        variation: {
          type: "pdj",
          weight: 1.2,
          pdjA: 1.1,
          pdjB: -0.6,
          pdjC: 0.25,
          pdjD: 2.4,
        },
      },
      { variation: { type: "rings", weight: -0.5 }, preX: 0.37 },
      { variation: { type: "diamond", weight: 0.8 } },
      { variation: { type: "ex", weight: 0.9 } },
    ];
    for (const { variation, preX = 0 } of cases) {
      const coupling = { ...NO_PRE_AFFINE_COUPLING, c20: preX };
      const blend3 = composeVariations([variation], coupling)!;
      const blend4 = composeVariations4([variation], coupling)!;
      for (const [x, y, z, w] of [
        [0.3, -0.8, 0.2, -0.4],
        [-1.1, 0.7, -0.25, 0.6],
        [0, 0, 2, -3],
      ] as const) {
        const a = blend3(x, y, z, mulberry32(17));
        const b = blend4(x, y, z, w, mulberry32(17));
        expect(b[0]).toBe(a[0]);
        expect(b[1]).toBe(a[1]);
        expect(b[2]).toBe(a[2]);
        expect(b[3]).toBe(variation.weight * w);
      }
    }
  });

  it("keeps bipolar's exact foci finite in the 4D lift", () => {
    const blend = composeVariations4([
      { type: "bipolar", weight: 1, bipolarShift: 0.5 },
    ])!;
    for (const x of [-1, 1]) {
      for (const c of blend(x, 0, 0.2, -0.3, Math.random)) {
        expect(Number.isFinite(c)).toBe(true);
      }
    }
  });
});

describe("composeVariations4", () => {
  it("returns null when there is nothing to apply", () => {
    expect(composeVariations4(undefined)).toBeNull();
    expect(composeVariations4([])).toBeNull();
    expect(composeVariations4([{ type: "spherical", weight: 0 }])).toBeNull();
  });

  it("drops non-finite weights, treating an all-NaN list as empty", () => {
    expect(composeVariations4([{ type: "swirl", weight: NaN }])).toBeNull();
  });

  it("blends variations as a weighted sum across all four coordinates", () => {
    // 0.25·linear + 0.75·linear = linear, but proves weights scale every axis.
    const blend = composeVariations4([
      { type: "linear", weight: 0.25 },
      { type: "linear", weight: 0.75 },
    ]);
    expect(blend!(4, 8, -2, 6, Math.random)).toEqual([4, 8, -2, 6]);
  });

  it("scales a single variation by its weight (w included)", () => {
    const blend = composeVariations4([{ type: "linear", weight: 3 }]);
    expect(blend!(1, -1, 2, 4, Math.random)).toEqual([3, -3, 6, 12]);
  });

  it("ignores a zero-weight variation inside a blend", () => {
    const withDead = composeVariations4([
      { type: "linear", weight: 1 },
      { type: "spherical", weight: 0 },
    ]);
    expect(withDead!(2, 3, 4, 5, Math.random)).toEqual([2, 3, 4, 5]);
  });

  it("a second call reuses the result array with its own values, not the previous call's", () => {
    // Mirrors variations.test.ts's same-named 3D test, one dimension up —
    // the fourth (w) component is the one a partial reset would most easily
    // miss.
    const build = () =>
      composeVariations4([
        { type: "linear", weight: 0.5 },
        { type: "spherical", weight: 1.5 },
      ])!;
    const blend = build();
    blend(1, 2, 3, 4, () => 0.5); // dirties the reused array; result unread
    const second = blend(-4, 0.5, 2, -1, () => 0.5);
    const fresh = build();
    expect(second).toEqual(fresh(-4, 0.5, 2, -1, () => 0.5));
  });
});

describe("4D fold radii", () => {
  it("boxfold, spherefold and mandelbox render byte-identically in 4D whether the classic radii are absent or spelled out explicitly", () => {
    const points = mulberry32(20260815);
    const blendRng = mulberry32(7);
    const samples: [number, number, number, number][] = [
      [0, 0, 0, 0],
      [1, 0, 0, 0],
      [0.5, 0, 0, 0.5],
      [-1, -1, -1, -1],
    ];
    for (let i = 0; i < 200; i++) {
      samples.push([
        (points() - 0.5) * 6,
        (points() - 0.5) * 6,
        (points() - 0.5) * 6,
        (points() - 0.5) * 6,
      ]);
    }
    for (const type of ["boxfold", "spherefold", "mandelbox"] as const) {
      const implicit = composeVariations4([{ type, weight: 2 }]);
      const explicit = composeVariations4([
        { type, weight: 2, minRadius: 0.5, fixedRadius: 1, boxLimit: 1 },
      ]);
      if (!implicit || !explicit) {
        throw new Error(`expected both 4D blends for ${type}`);
      }
      for (const [x, y, z, w] of samples) {
        const a = implicit(x, y, z, w, blendRng);
        const b = explicit(x, y, z, w, blendRng);
        expect(b[0]).toBe(a[0]);
        expect(b[1]).toBe(a[1]);
        expect(b[2]).toBe(a[2]);
        expect(b[3]).toBe(a[3]);
      }
    }
  });

  // THE IMPORTANT ONE: a 3D system and its 4D lift must render the SAME
  // object at every fold length, not just the classic ones — otherwise a
  // document with a non-classic fold would mean two different shapes
  // depending on which file happened to iterate it.
  it("at w = 0 the 4D fold is bit-exact against the 3D fold at the same non-classic radii", () => {
    const points = mulberry32(424242);
    const nonClassic = { minRadius: 0.3, fixedRadius: 1.4, boxLimit: 0.8 };
    for (const type of ["boxfold", "spherefold", "mandelbox"] as const) {
      const blend3 = composeVariations([{ type, weight: 2, ...nonClassic }]);
      const blend4 = composeVariations4([{ type, weight: 2, ...nonClassic }]);
      if (!blend3 || !blend4) {
        throw new Error(`expected both blends for ${type}`);
      }
      for (let i = 0; i < 200; i++) {
        const x = (points() - 0.5) * 6;
        const y = (points() - 0.5) * 6;
        const z = (points() - 0.5) * 6;
        const [x3, y3, z3] = blend3(x, y, z, mulberry32(7));
        const [x4, y4, z4, w4] = blend4(x, y, z, 0, mulberry32(7));
        expect(x4).toBe(x3);
        expect(y4).toBe(y3);
        expect(z4).toBe(z3);
        expect(w4).toBe(0);
      }
    }
  });

  it("never produces NaN or Infinity in 4D across a grid of fold parameters and points, including the origin and 1e6-scale values", () => {
    const paramSets: Partial<Variation>[] = [
      {},
      { weight: 0 },
      { minRadius: 5, fixedRadius: 1 },
      { minRadius: 0 },
      { fixedRadius: 0 },
      { minRadius: -3, fixedRadius: -2, boxLimit: -1 },
      { minRadius: NaN, fixedRadius: NaN, boxLimit: NaN },
    ];
    const points4: [number, number, number, number][] = [
      [0, 0, 0, 0],
      [1e6, 0, 0, 0],
      [0, 1e6, -1e6, 1e6],
      [1, 2, -3, 4],
      [-0.5, 0.5, 0.25, -0.25],
    ];
    for (const type of ["boxfold", "spherefold", "mandelbox"] as const) {
      for (const params of paramSets) {
        const blend = composeVariations4([{ type, weight: 1, ...params }]);
        if (blend === null) continue; // weight 0 legitimately yields no blend
        for (const [x, y, z, w] of points4) {
          for (const c of blend(x, y, z, w, Math.random)) {
            expect(Number.isFinite(c)).toBe(true);
          }
        }
      }
    }
  });
});

describe("4D flam3 batch 1 parity", () => {
  it("lifts every batch-1 warp exactly through xy with z and w carried", () => {
    const coupling = { c10: 0.4, c11: -0.3, c20: 0.6, c21: -0.2 };
    const cases: Variation[] = [
      { type: "fisheye", weight: 0.7 },
      { type: "waves", weight: 1.1 },
      { type: "gaussian_blur", weight: -0.4 },
      { type: "rectangles", weight: 0.9, rectanglesX: 0.45, rectanglesY: -0.3 },
      { type: "rectangles", weight: 0.5 },
      { type: "blur", weight: 0.6 },
      { type: "cylinder", weight: 1.3 },
    ];
    for (const variation of cases) {
      const blend3 = composeVariations([variation], coupling)!;
      const blend4 = composeVariations4([variation], coupling)!;
      for (const [x, y, z, w] of [
        [0.3, -0.8, 0.2, -0.4],
        [-1.1, 0.7, -0.25, 0.6],
        [0, 0, 2, -3],
      ] as const) {
        const a = blend3(x, y, z, mulberry32(17));
        const b = blend4(x, y, z, w, mulberry32(17));
        expect(b[0]).toBe(a[0]);
        expect(b[1]).toBe(a[1]);
        expect(b[2]).toBe(a[2]);
        expect(b[3]).toBe(variation.weight * w);
      }
    }
  });

  it("reads the coupling off a 4x4 at its own row stride", () => {
    const m = [1, 0.4, 0, 0, 0.2, -0.3, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    expect(preAffineCoupling4({ m, t: [0.6, -0.2, 0, 0] })).toEqual({
      c10: 0.4,
      c11: -0.3,
      c20: 0.6,
      c21: -0.2,
    });
  });
});

describe("4D flam3 batch 2 parity", () => {
  it("lifts every batch-2 warp exactly through xy with z and w carried", () => {
    const cases: Variation[] = [
      { type: "hyperbolic", weight: 0.7 },
      { type: "rings2", weight: 1.1 },
      { type: "rings2", weight: 0.4, rings2Val: 0.6 },
      { type: "eyefish", weight: -0.4 },
      { type: "radial_blur", weight: 0.3 },
      { type: "radial_blur", weight: -0.6, radialBlurAngle: 0.5 },
      { type: "perspective", weight: 0.9 },
      {
        type: "perspective",
        weight: 0.5,
        perspectiveAngle: 0.3,
        perspectiveDist: 2.2,
      },
      { type: "exponential", weight: 1.3 },
    ];
    for (const variation of cases) {
      const blend3 = composeVariations([variation])!;
      const blend4 = composeVariations4([variation])!;
      for (const [x, y, z, w] of [
        [0.3, -0.8, 0.2, -0.4],
        [-1.1, 0.7, -0.25, 0.6],
        [0, 0, 2, -3],
      ] as const) {
        const a = blend3(x, y, z, mulberry32(17));
        const b = blend4(x, y, z, w, mulberry32(17));
        expect(b[0]).toBe(a[0]);
        expect(b[1]).toBe(a[1]);
        expect(b[2]).toBe(a[2]);
        expect(b[3]).toBe(variation.weight * w);
      }
    }
  });
});

describe("4D flam3 batch 3 parity", () => {
  it("lifts every batch-3 warp exactly through xy with z and w carried", () => {
    const cases: Variation[] = [
      { type: "noise", weight: 0.7 },
      { type: "super_shape", weight: 1.1 },
      {
        type: "super_shape",
        weight: -0.4,
        superShapeRnd: 0.3,
        superShapeM: 5,
        superShapeN1: 2,
        superShapeN2: 0.3,
        superShapeN3: 0.7,
        superShapeHoles: 0.1,
      },
      { type: "fan", weight: 0.6 },
      { type: "power", weight: 0.9 },
      { type: "bent", weight: -1.2 },
      { type: "cross", weight: 0.3 },
    ];
    for (const variation of cases) {
      const blend3 = composeVariations([variation])!;
      const blend4 = composeVariations4([variation])!;
      for (const [x, y, z, w] of [
        [0.3, -0.8, 0.2, -0.4],
        [-1.1, 0.7, -0.25, 0.6],
        [0, 0, 2, -3],
      ] as const) {
        const a = blend3(x, y, z, mulberry32(17));
        const b = blend4(x, y, z, w, mulberry32(17));
        expect(b[0]).toBe(a[0]);
        expect(b[1]).toBe(a[1]);
        expect(b[2]).toBe(a[2]);
        expect(b[3]).toBe(variation.weight * w);
      }
    }
  });

  it("binds fan to the 4D pre-affine translation exactly as the 3D twin binds its own", () => {
    const fan: Variation[] = [{ type: "fan", weight: 0.8 }];
    const coupling3 = preAffineCoupling({
      m: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      t: [0.5, 0.3, 0.1],
    });
    const coupling4 = preAffineCoupling4({
      m: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
      t: [0.5, 0.3, 0.1, -0.2],
    });
    expect(coupling4).toEqual(coupling3);
    const a = composeVariations(fan, coupling3)!(-1, 0.2, 0.4, Math.random);
    const b = composeVariations4(fan, coupling4)!(
      -1,
      0.2,
      0.4,
      0.9,
      Math.random,
    );
    expect([b[0], b[1], b[2]]).toEqual([a[0], a[1], a[2]]);
    expect(b[3]).toBe(0.8 * 0.9);
  });
});

describe("4D flam3 batch 5 parity", () => {
  it("lifts every batch-5 warp exactly through xy with z and w carried", () => {
    const cases: Variation[] = [
      { type: "cosine", weight: 0.7 },
      { type: "popcorn", weight: 0.6 },
      {
        type: "parabola",
        weight: 1.1,
        parabolaHeight: 1.2,
        parabolaWidth: 0.7,
      },
      {
        type: "waves2",
        weight: 0.99,
        waves2ScaleX: 0.066,
        waves2ScaleY: 0.02,
        waves2FreqX: -2,
        waves2FreqY: 20,
      },
      { type: "disc2", weight: -0.4, disc2Rot: 0.9, disc2Twist: 7 },
      { type: "secant2", weight: 2 },
      { type: "arch", weight: 0.4 },
    ];
    for (const variation of cases) {
      const blend3 = composeVariations([variation])!;
      const blend4 = composeVariations4([variation])!;
      for (const [x, y, z, w] of [
        [0.3, -0.8, 0.2, -0.4],
        [-1.1, 0.7, -0.25, 0.6],
        [0, 0, 2, -3],
      ] as const) {
        const a = blend3(x, y, z, mulberry32(17));
        const b = blend4(x, y, z, w, mulberry32(17));
        expect(b[0]).toBe(a[0]);
        expect(b[1]).toBe(a[1]);
        expect(b[2]).toBe(a[2]);
        expect(b[3]).toBe(variation.weight * w);
      }
    }
  });

  it("binds popcorn to the 4D pre-affine translation as the 3D twin does", () => {
    const popcorn: Variation[] = [{ type: "popcorn", weight: 0.8 }];
    const coupling3 = preAffineCoupling({
      m: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      t: [0.4, -0.25, 0.1],
    });
    const coupling4 = preAffineCoupling4({
      m: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
      t: [0.4, -0.25, 0.1, -0.2],
    });
    const a = composeVariations(popcorn, coupling3)!(
      0.3,
      -0.2,
      0.4,
      Math.random,
    );
    const b = composeVariations4(popcorn, coupling4)!(
      0.3,
      -0.2,
      0.4,
      0.9,
      Math.random,
    );
    expect([b[0], b[1], b[2]]).toEqual([a[0], a[1], a[2]]);
    expect(b[3]).toBe(0.8 * 0.9);
  });
});

describe("4D flam3 batch 4 parity", () => {
  it("lifts every batch-4 warp exactly through xy with z and w carried", () => {
    const cases: Variation[][] = [
      [{ type: "flower", weight: 0.7, flowerPetals: 3, flowerHoles: 0.2 }],
      [
        {
          type: "blob",
          weight: 0.6,
          blobLow: 0.3,
          blobHigh: 1.1,
          blobWaves: 6,
        },
      ],
      [{ type: "ngon", weight: 1.1 }],
      [{ type: "fan2", weight: 0.9, fan2X: 0.5, fan2Y: 0.3 }],
      [{ type: "fan2", weight: 0.9 }],
      [{ type: "pie", weight: -0.4, pieSlices: 5, pieRotation: 0.3 }],
      [
        { type: "pre_blur", weight: 0.5 },
        { type: "linear", weight: 0.8 },
      ],
    ];
    for (const list of cases) {
      const blend3 = composeVariations(list)!;
      const blend4 = composeVariations4(list)!;
      const summedWeight = list
        .filter((v) => v.type !== "pre_blur")
        .reduce((s, v) => s + v.weight, 0);
      for (const [x, y, z, w] of [
        [0.3, -0.8, 0.2, -0.4],
        [-1.1, 0.7, -0.25, 0.6],
        [0, 0, 2, -3],
      ] as const) {
        const a = blend3(x, y, z, mulberry32(17));
        const b = blend4(x, y, z, w, mulberry32(17));
        expect(b[0]).toBe(a[0]);
        expect(b[1]).toBe(a[1]);
        expect(b[2]).toBe(a[2]);
        expect(b[3]).toBe(summedWeight * w);
      }
    }
  });

  it("maps a pre_blur-only 4D xform to the origin, as the 3D twin does", () => {
    const blend = composeVariations4([{ type: "pre_blur", weight: 2 }])!;
    expect([...blend(0.3, -0.2, 0.4, 0.9, Math.random)]).toEqual([0, 0, 0, 0]);
  });
});

describe("4D flam3 batch 6 parity", () => {
  it("lifts every batch-6 warp exactly through xy with z and w carried", () => {
    const cases: Variation[][] = [
      [{ type: "rays", weight: 0.7 }],
      [{ type: "tangent", weight: 0.4 }],
      [{ type: "blade", weight: 0.8 }],
      [
        {
          type: "conic",
          weight: 0.5,
          conicEccentricity: 0.6,
          conicHoles: 0.2,
        },
      ],
      [{ type: "split", weight: 0.9, splitXSize: 0.8, splitYSize: 1.5 }],
      [{ type: "twintrian", weight: 0.6 }],
      [{ type: "bent2", weight: 1.1, bent2X: 2, bent2Y: -0.5 }],
      [
        {
          type: "wedge_sph",
          weight: 0.5,
          wedgeSphAngle: 0.7,
          wedgeSphHole: 0.1,
          wedgeSphCount: 3,
          wedgeSphSwirl: 0.2,
        },
      ],
    ];
    for (const list of cases) {
      const blend3 = composeVariations(list)!;
      const blend4 = composeVariations4(list)!;
      const summedWeight = list.reduce((s, v) => s + v.weight, 0);
      for (const [x, y, z, w] of [
        [0.3, -0.8, 0.2, -0.4],
        [-1.1, 0.7, -0.25, 0.6],
        [0, 0, 2, -3],
      ] as const) {
        const a = blend3(x, y, z, mulberry32(17));
        const b = blend4(x, y, z, w, mulberry32(17));
        expect(b[0]).toBe(a[0]);
        expect(b[1]).toBe(a[1]);
        expect(b[2]).toBe(a[2]);
        expect(b[3]).toBe(summedWeight * w);
      }
    }
  });
});

describe("4D flam3 batch 7 parity", () => {
  it("lifts every complex-function warp exactly through xy with z and w carried", () => {
    for (const type of VARIATION_TYPES.slice(64, 78)) {
      const list: Variation[] = [{ type, weight: 0.6 }];
      const blend3 = composeVariations(list)!;
      const blend4 = composeVariations4(list)!;
      for (const [x, y, z, w] of [
        [0.3, -0.8, 0.2, -0.4],
        [-1.1, 0.7, -0.25, 0.6],
        [0, 0, 2, -3],
      ] as const) {
        const a = blend3(x, y, z, mulberry32(17));
        const b = blend4(x, y, z, w, mulberry32(17));
        expect(b[0], type).toBe(a[0]);
        expect(b[1], type).toBe(a[1]);
        expect(b[2], type).toBe(a[2]);
        expect(b[3], type).toBe(0.6 * w);
      }
    }
  });
});

describe("4D flam3 batch 8 parity", () => {
  it("lifts every batch-8 warp exactly through xy with z and w carried, its own weight bound", () => {
    for (const type of VARIATION_TYPES.slice(78, 87)) {
      for (const weight of [0.6, -1.2]) {
        const list: Variation[] = [{ type, weight }];
        const blend3 = composeVariations(list)!;
        const blend4 = composeVariations4(list)!;
        for (const [x, y, z, w] of [
          [0.3, -0.8, 0.2, -0.4],
          [-1.1, 0.7, -0.25, 0.6],
          [0.2, 0.1, 1, 2],
          [0, 0, 2, -3],
        ] as const) {
          const a = blend3(x, y, z, mulberry32(17));
          const b = blend4(x, y, z, w, mulberry32(17));
          expect(b[0], type).toBe(a[0]);
          expect(b[1], type).toBe(a[1]);
          expect(b[2], type).toBe(a[2]);
          expect(b[3], type).toBe(weight * w);
        }
      }
    }
  });
});

describe("4D flam3 batch 9 parity", () => {
  it("lifts every batch-9 warp exactly through xy at authored parameters, z and w carried", () => {
    const cases: Variation[] = [
      { type: "cell", weight: 0.6, cellSize: 0.7 },
      { type: "escher", weight: 0.6, escherBeta: 0.9 },
      { type: "modulus", weight: 0.6, modulusX: 0.6, modulusY: -0.35 },
      { type: "splits", weight: 0.6, splitsX: 0.4, splitsY: -0.7 },
      { type: "stripes", weight: 0.6, stripesSpace: 0.3, stripesWarp: 2.5 },
      { type: "whorl", weight: 0.6, whorlInside: 0.4, whorlOutside: 0.8 },
      { type: "whorl", weight: -1.2, whorlInside: 0.4, whorlOutside: 0.8 },
      { type: "flux", weight: 0.6, fluxSpread: 0.6 },
      { type: "flux", weight: -1.2 },
    ];
    for (const v of cases) {
      const blend3 = composeVariations([v])!;
      const blend4 = composeVariations4([v])!;
      for (const [x, y, z, w] of [
        [0.3, -0.8, 0.2, -0.4],
        [-1.1, 0.7, -0.25, 0.6],
        [0.2, 0.1, 1, 2],
        [0, 0, 2, -3],
      ] as const) {
        const a = blend3(x, y, z, mulberry32(17));
        const b = blend4(x, y, z, w, mulberry32(17));
        expect(b[0], v.type).toBe(a[0]);
        expect(b[1], v.type).toBe(a[1]);
        expect(b[2], v.type).toBe(a[2]);
        expect(b[3], v.type).toBe(v.weight * w);
      }
    }
  });
});

describe("4D flam3 batch 10 parity", () => {
  it("lifts every batch-10 warp exactly through xy at authored parameters, z and w carried", () => {
    const cases: Variation[] = [
      { type: "cpow", weight: 0.6, cpowR: 1.4, cpowI: 0.3, cpowPower: 3 },
      { type: "curve", weight: 0.6, curveXAmp: 1.5, curveYAmp: -0.9 },
      {
        type: "lazysusan",
        weight: 0.6,
        lazysusanSpace: 0.6,
        lazysusanTwist: -1.2,
        lazysusanSpin: 0.8,
        lazysusanX: 0.3,
        lazysusanY: -0.25,
      },
      { type: "lazysusan", weight: -1.2, lazysusanSpace: 0.6 },
      { type: "oscilloscope", weight: 0.6, oscilloscopeDamping: 0.6 },
      { type: "popcorn2", weight: 0.6, popcorn2X: 0.15, popcorn2C: 2.5 },
      {
        type: "separation",
        weight: 0.6,
        separationX: 0.5,
        separationYInside: 0.7,
      },
      { type: "wedge", weight: 0.6, wedgeAngle: 1.8, wedgeCount: 3 },
      {
        type: "wedge_julia",
        weight: 0.6,
        wedgeJuliaPower: 4,
        wedgeJuliaDist: 1,
        wedgeJuliaCount: 2,
        wedgeJuliaAngle: 1.6,
      },
      { type: "auger", weight: 0.6, augerFreq: 3, augerSym: 0.4 },
      {
        type: "mobius",
        weight: 0.6,
        mobiusReA: -0.6,
        mobiusImA: 0.45,
        mobiusReC: -0.8,
        mobiusReD: 0.71,
      },
    ];
    for (const v of cases) {
      const blend3 = composeVariations([v])!;
      const blend4 = composeVariations4([v])!;
      for (const [x, y, z, w] of [
        [0.3, -0.8, 0.2, -0.4],
        [-1.1, 0.7, -0.25, 0.6],
        [0.2, 0.1, 1, 2],
        [0, 0, 2, -3],
      ] as const) {
        const a = blend3(x, y, z, mulberry32(17));
        const b = blend4(x, y, z, w, mulberry32(17));
        expect(b[0], v.type).toBe(a[0]);
        expect(b[1], v.type).toBe(a[1]);
        expect(b[2], v.type).toBe(a[2]);
        expect(b[3], v.type).toBe(v.weight * w);
      }
    }
  });
});

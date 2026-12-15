import { systemPartsAreNonFlat, toTransform4 } from "./affine4";
import { derivedColorIndex, runChaosGame } from "./chaos-game";
import { runChaosGame4 } from "./chaos-game-4d";
import { sierpinskiTetrahedron } from "./presets";
import { mulberry32 } from "./rng";
import { DIELECTRIC_IOR } from "./surface-dielectric";
import type { MeshAssetId } from "./mesh-shapes";
import {
  lerpShapeTrap,
  lerpMengerTwist,
  lerpSphairahedron,
  lerpSystem,
  lerpTiling,
  lerpTwist,
  nearestAngle,
} from "./morph";
import type { MorphSystem } from "./morph";
import { CLASSIC_SURFACE_FINISH } from "./surface-finish";
import type { ShapeSpec } from "./shapes";
import { PEACE_SIGN_SHAPE, GEAR_SHAPE } from "./shapes";
import { DEFAULT_SHAPE_TRAP_THRESHOLD } from "./shape-trap";
import type { TilingSpec } from "./tiling";
import type { ShapeTrap } from "./types";
import { MENGER_TWIST_DEFAULTS } from "./menger-twist";
import type { MengerTwistAuthored } from "./menger-twist";
import type { TwistAuthored } from "./twist";
import { VARIATION_TYPES } from "./types";
import type { Transform, VariationType } from "./types";
import {
  BOX_FOLD_LIMIT,
  SPHERE_FOLD_FIXED_RADIUS,
  SPHERE_FOLD_MIN_RADIUS,
} from "./variations";

function transform(overrides: Partial<Transform> = {}): Transform {
  return {
    id: 0,
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    ...overrides,
  };
}

function system(overrides: Partial<MorphSystem> = {}): MorphSystem {
  return {
    transforms: [transform()],
    finalTransform: null,
    symmetry: { order: 1, plane: "yz" },
    ...overrides,
  };
}

describe("lerpSystem endpoints", () => {
  it("returns a by the same reference at t=0 and for any t<0", () => {
    const a = system({ transforms: [transform({ id: 5 })] });
    const b = system({
      transforms: [transform({ id: 5, position: [1, 1, 1] })],
    });
    expect(lerpSystem(a, b, 0)).toBe(a);
    expect(lerpSystem(a, b, -0.5)).toBe(a);
  });

  it("returns b by the same reference at t=1 and for any t>1", () => {
    const a = system({ transforms: [transform()] });
    const b = system({
      transforms: [transform({ position: [1, 1, 1], weight: 3 })],
    });
    expect(lerpSystem(a, b, 1)).toBe(b);
    expect(lerpSystem(a, b, 1.5)).toBe(b);
  });
});

describe("lerpSystem condensation depth band", () => {
  it("keeps exact endpoints and target-pops the discrete band", () => {
    const a = system({ condensationDepthBand: { maxDepth: 0 } });
    const b = system({ condensationDepthBand: { minDepth: 2, maxDepth: 4 } });
    expect(lerpSystem(a, b, 0)).toBe(a);
    expect(lerpSystem(a, b, 1)).toBe(b);
    expect(lerpSystem(a, b, 0.01).condensationDepthBand).toEqual({
      minDepth: 2,
      maxDepth: 4,
    });
    expect(lerpSystem(b, system(), 0.5).condensationDepthBand).toBeUndefined();
  });
});

describe("lerpSystem rotation", () => {
  it("lerps through the nearest turn rather than raw numeric distance", () => {
    const a = system({
      transforms: [transform({ rotation: [(350 * Math.PI) / 180, 0, 0] })],
    });
    const b = system({
      transforms: [transform({ rotation: [(10 * Math.PI) / 180, 0, 0] })],
    });
    const mid = lerpSystem(a, b, 0.5);
    // 350deg -> 10deg is a +20deg turn through 360deg, so the midpoint sits
    // at 360deg (2*PI), not at the raw numeric midpoint (180deg = PI).
    expect(mid.transforms[0].rotation[0]).toBeCloseTo(2 * Math.PI, 10);
  });
});

describe("nearestAngle", () => {
  it("picks the representative within half a period of any period", () => {
    // 350 -> 10 on a 360 circle is +20 through 360, so 10 reads as 370.
    expect(nearestAngle(350, 10, 360)).toBe(370);
  });

  it("wraps a phase on a unit circle the short way across 1", () => {
    expect(nearestAngle(0.95, 0.05, 1)).toBeCloseTo(1.05, 12);
  });
});

describe("lerpSystem transform-count mismatch", () => {
  it("pins a surplus map's geometry bit-exact while its weight fades in from 0 (b longer)", () => {
    const a = system({ transforms: [transform({ id: 9 })] });
    const surplus = transform({
      id: 1,
      position: [0.3, -0.2, 0.1],
      rotation: [0.1, 0.2, 0.3],
      scale: [0.5, 0.6, 0.7],
    });
    const b = system({ transforms: [transform({ id: 9 }), surplus] });

    const mid = lerpSystem(a, b, 0.25);

    expect(mid.transforms).toHaveLength(2);
    expect(mid.transforms[1].position).toEqual(surplus.position);
    expect(mid.transforms[1].rotation).toEqual(surplus.rotation);
    expect(mid.transforms[1].scale).toEqual(surplus.scale);
    expect(mid.transforms[1].weight).toBe(0.25);
  });

  it("pins a surplus map's geometry bit-exact while its weight fades out to 0 (a longer)", () => {
    const surplus = transform({
      id: 1,
      position: [0.3, -0.2, 0.1],
      rotation: [0.1, 0.2, 0.3],
      scale: [0.5, 0.6, 0.7],
    });
    const a = system({ transforms: [transform({ id: 9 }), surplus] });
    const b = system({ transforms: [transform({ id: 9 })] });

    const mid = lerpSystem(a, b, 0.75);

    expect(mid.transforms).toHaveLength(2);
    expect(mid.transforms[1].position).toEqual(surplus.position);
    expect(mid.transforms[1].rotation).toEqual(surplus.rotation);
    expect(mid.transforms[1].scale).toEqual(surplus.scale);
    expect(mid.transforms[1].weight).toBe(0.25);
  });

  it("assigns each intermediate transform's id from its pair index, not either side's own id", () => {
    const a = system({ transforms: [transform({ id: 99 })] });
    const b = system({
      transforms: [transform({ id: 42, position: [1, 1, 1] })],
    });
    const mid = lerpSystem(a, b, 0.5);
    expect(mid.transforms[0].id).toBe(0);
  });
});

describe("lerpSystem variations", () => {
  it("unions variation types across both sides, a type missing on one side resolving to weight 0", () => {
    const a = system({
      transforms: [
        transform({ variations: [{ type: "spherical", weight: 1 }] }),
      ],
    });
    const b = system({
      transforms: [transform({ variations: [{ type: "swirl", weight: 0.5 }] })],
    });
    const mid = lerpSystem(a, b, 0.5);
    expect(mid.transforms[0].variations).toEqual([
      { type: "spherical", weight: 0.5 },
      { type: "swirl", weight: 0.25 },
    ]);
  });

  it("folds a side's own repeated entries of one type into a single lane at their summed weight", () => {
    const a = system({
      transforms: [
        transform({
          variations: [
            { type: "swirl", weight: 0.5 },
            { type: "swirl", weight: 0.25 },
          ],
        }),
      ],
    });
    const b = system({
      transforms: [transform({ variations: [{ type: "swirl", weight: 1.5 }] })],
    });
    const mid = lerpSystem(a, b, 0.5);
    // a's two swirl entries sum to 0.75 — the same blend, since a weighted
    // sum of one warp IS that warp at the summed weight — and 0.75 lerps
    // halfway to b's 1.5.
    expect(mid.transforms[0].variations).toEqual([
      { type: "swirl", weight: 1.125 },
    ]);
  });

  it("keeps the widest union a morph can build — the whole vocabulary, split disjointly — at one entry per type", () => {
    const blend = (types: readonly VariationType[]) =>
      types.map((type) => ({ type, weight: 1 }));
    const split = Math.ceil(VARIATION_TYPES.length / 2);
    const a = system({
      transforms: [
        transform({ variations: blend(VARIATION_TYPES.slice(0, split)) }),
      ],
    });
    const b = system({
      transforms: [
        transform({ variations: blend(VARIATION_TYPES.slice(split)) }),
      ],
    });

    const types = (lerpSystem(a, b, 0.5).transforms[0].variations ?? []).map(
      (v) => v.type,
    );

    // The union is keyed by TYPE rather than concatenated, so no morph
    // sample can ever carry more variations than the vocabulary has types —
    // the bound `flame-gpu.ts`'s fixed-count variation lanes rely on.
    expect(types).toHaveLength(VARIATION_TYPES.length);
    expect(new Set(types).size).toBe(VARIATION_TYPES.length);
  });
});

describe("lerpSystem implicit linear (a one-sided variation list)", () => {
  it("fades a list in from the affine side's implicit linear, not from nothing", () => {
    const a = system({ transforms: [transform()] });
    const b = system({
      transforms: [transform({ variations: [{ type: "swirl", weight: 1 }] })],
    });
    expect(lerpSystem(a, b, 0.25).transforms[0].variations).toEqual([
      { type: "linear", weight: 0.75 },
      { type: "swirl", weight: 0.25 },
    ]);
  });

  it("fades a list out to the affine side's implicit linear", () => {
    const a = system({
      transforms: [transform({ variations: [{ type: "swirl", weight: 1 }] })],
    });
    const b = system({ transforms: [transform()] });
    expect(lerpSystem(a, b, 0.25).transforms[0].variations).toEqual([
      { type: "swirl", weight: 0.75 },
      { type: "linear", weight: 0.25 },
    ]);
  });

  it("reads an all-zero-weight list as affine, the way composeVariations does", () => {
    const a = system({
      transforms: [transform({ variations: [{ type: "julia", weight: 0 }] })],
    });
    const b = system({
      transforms: [transform({ variations: [{ type: "julia", weight: 1 }] })],
    });
    expect(lerpSystem(a, b, 0.5).transforms[0].variations).toEqual([
      { type: "julia", weight: 0.5 },
      { type: "linear", weight: 0.5 },
    ]);
  });

  it("raises an inactive linear entry on the affine side to weight 1", () => {
    const a = system({
      transforms: [transform({ variations: [{ type: "linear", weight: 0 }] })],
    });
    const b = system({
      transforms: [transform({ variations: [{ type: "swirl", weight: 1 }] })],
    });
    expect(lerpSystem(a, b, 0.5).transforms[0].variations).toEqual([
      { type: "linear", weight: 0.5 },
      { type: "swirl", weight: 0.5 },
    ]);
  });

  it("lerps the implicit linear against an explicit linear on the active side", () => {
    const a = system({ transforms: [transform()] });
    const b = system({
      transforms: [
        transform({
          variations: [
            { type: "linear", weight: 0.5 },
            { type: "swirl", weight: 1 },
          ],
        }),
      ],
    });
    expect(lerpSystem(a, b, 0.5).transforms[0].variations).toEqual([
      { type: "linear", weight: 0.75 },
      { type: "swirl", weight: 0.5 },
    ]);
  });

  it("adds no linear when both sides are affine", () => {
    const a = system({ transforms: [transform()] });
    const b = system({
      transforms: [transform({ variations: [{ type: "swirl", weight: 0 }] })],
    });
    expect(lerpSystem(a, b, 0.5).transforms[0].variations).toEqual([
      { type: "swirl", weight: 0 },
    ]);
  });

  it("adds no linear when both sides carry active lists", () => {
    const a = system({
      transforms: [transform({ variations: [{ type: "swirl", weight: 1 }] })],
    });
    const b = system({
      transforms: [
        transform({ variations: [{ type: "spherical", weight: 1 }] }),
      ],
    });
    expect(
      lerpSystem(a, b, 0.5).transforms[0].variations?.map((v) => v.type),
    ).toEqual(["swirl", "spherical"]);
  });
});

/** The owner-reported timeline (four Flame keyframes over the Sierpinski
 * tetrahedron's four corner maps, differing only in their final lens):
 * none, then an identity-affine lens with [butterfly 1], then one with
 * [mandelbox 1], then none. Before the implicit-linear rule, the leg that
 * faded a lens in or out shrank the attractor toward a point near the
 * lens-less end (radius 1.68 -> 0.033 at t = 0.02). */
describe("lerpSystem keeps a lens fade from collapsing the attractor", () => {
  const lens = (type: VariationType): Transform => ({
    id: 4,
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    variations: [{ type, weight: 1 }],
  });
  const keyframe = (finalTransform: Transform | null): MorphSystem =>
    system({ transforms: sierpinskiTetrahedron(), finalTransform });
  const SAMPLES = [0.02, 0.1, 0.5, 0.9, 0.98];

  function radius3(sample: MorphSystem): number {
    const { positions, count } = runChaosGame(
      sample.transforms,
      20_000,
      mulberry32(7),
      sample.finalTransform,
      sample.symmetry,
    );
    let max = 0;
    for (let i = 0; i < count; i++) {
      const x = positions[3 * i];
      const y = positions[3 * i + 1];
      const z = positions[3 * i + 2];
      max = Math.max(max, Math.hypot(x, y, z));
    }
    return max;
  }

  function radius4(sample: MorphSystem): number {
    const { positions, w, count } = runChaosGame4(
      sample.transforms.map(toTransform4),
      20_000,
      mulberry32(7),
      sample.finalTransform ? toTransform4(sample.finalTransform) : null,
    );
    let max = 0;
    for (let i = 0; i < count; i++) {
      const x = positions[3 * i];
      const y = positions[3 * i + 1];
      const z = positions[3 * i + 2];
      max = Math.max(max, Math.hypot(x, y, z, w[i]));
    }
    return max;
  }

  function smallestSampleRatio(
    from: MorphSystem,
    to: MorphSystem,
    radius: (s: MorphSystem) => number,
  ): number {
    const floor = Math.min(radius(from), radius(to));
    return Math.min(
      ...SAMPLES.map((t) => radius(lerpSystem(from, to, t)) / floor),
    );
  }

  it("a butterfly lens fading in keeps the 3D attractor's size", () => {
    const ratio = smallestSampleRatio(
      keyframe(null),
      keyframe(lens("butterfly")),
      radius3,
    );
    expect(ratio).toBeGreaterThan(0.5);
  });

  it("a mandelbox lens fading out keeps the 3D attractor's size", () => {
    const ratio = smallestSampleRatio(
      keyframe(lens("mandelbox")),
      keyframe(null),
      radius3,
    );
    expect(ratio).toBeGreaterThan(0.5);
  });

  it("a butterfly lens fading in keeps the lifted 4D attractor's size", () => {
    const ratio = smallestSampleRatio(
      keyframe(null),
      keyframe(lens("butterfly")),
      radius4,
    );
    expect(ratio).toBeGreaterThan(0.5);
  });

  it("a mandelbox lens fading out keeps the lifted 4D attractor's size", () => {
    const ratio = smallestSampleRatio(
      keyframe(lens("mandelbox")),
      keyframe(null),
      radius4,
    );
    expect(ratio).toBeGreaterThan(0.5);
  });
});

describe("lerpSystem fold radii", () => {
  it("returns a/b by reference at the endpoints with fold lengths present, absent, and mixed", () => {
    const a = system({
      transforms: [
        // Both sides omit every fold length.
        transform({ id: 0, variations: [{ type: "spherefold", weight: 1 }] }),
        // Both sides author different values.
        transform({
          id: 1,
          variations: [
            {
              type: "mandelbox",
              weight: 1,
              minRadius: 0.2,
              fixedRadius: 0.7,
              boxLimit: 0.8,
            },
          ],
        }),
        // Mixed present/absent, one direction (a has it, b doesn't).
        transform({
          id: 2,
          variations: [{ type: "boxfold", weight: 1, boxLimit: 0.6 }],
        }),
        // Mixed present/absent, the other direction (b has it, a doesn't).
        transform({ id: 3, variations: [{ type: "spherefold", weight: 1 }] }),
      ],
    });
    const b = system({
      transforms: [
        transform({ id: 0, variations: [{ type: "spherefold", weight: 1 }] }),
        transform({
          id: 1,
          variations: [
            {
              type: "mandelbox",
              weight: 1,
              minRadius: 0.4,
              fixedRadius: 1.6,
              boxLimit: 1.3,
            },
          ],
        }),
        transform({
          id: 2,
          variations: [{ type: "boxfold", weight: 1 }],
        }),
        transform({
          id: 3,
          variations: [{ type: "spherefold", weight: 1, minRadius: 0.9 }],
        }),
      ],
    });
    expect(lerpSystem(a, b, 0)).toBe(a);
    expect(lerpSystem(a, b, 1)).toBe(b);
  });

  it("keeps fold lengths absent at the midpoint when both sides omit them", () => {
    const a = system({
      transforms: [
        transform({ variations: [{ type: "spherefold", weight: 1 }] }),
      ],
    });
    const b = system({
      transforms: [
        transform({
          variations: [{ type: "spherefold", weight: 0.4 }],
          position: [1, 1, 1],
        }),
      ],
    });
    const mid = lerpSystem(a, b, 0.5);
    const variations = mid.transforms[0].variations!;
    expect(variations).toHaveLength(1);
    expect(variations[0].type).toBe("spherefold");
    expect(variations[0].weight).toBeCloseTo(0.7, 10); // lerp(1, 0.4, 0.5)
    expect(variations[0].minRadius).toBeUndefined();
    expect(variations[0].fixedRadius).toBeUndefined();
    expect(variations[0].boxLimit).toBeUndefined();
  });

  it("lerps two authored fold lengths to their midpoint when both sides set them", () => {
    const a = system({
      transforms: [
        transform({
          variations: [
            {
              type: "mandelbox",
              weight: 2,
              minRadius: 0.2,
              fixedRadius: 0.8,
              boxLimit: 0.6,
            },
          ],
        }),
      ],
    });
    const b = system({
      transforms: [
        transform({
          variations: [
            {
              type: "mandelbox",
              weight: 2,
              minRadius: 0.6,
              fixedRadius: 1.6,
              boxLimit: 1.4,
            },
          ],
        }),
      ],
    });
    const mid = lerpSystem(a, b, 0.5);
    const v = mid.transforms[0].variations![0];
    expect(v.type).toBe("mandelbox");
    expect(v.weight).toBe(2); // a === b, exact via lerp's a + (b-a)*t form
    expect(v.minRadius).toBeCloseTo(0.4, 10);
    expect(v.fixedRadius).toBeCloseTo(1.2, 10);
    expect(v.boxLimit).toBeCloseTo(1, 10);
  });

  it("lerps the parametric julia/curl parameters when both sides set them, through their own classic fallbacks when one side omits", () => {
    const a = system({
      transforms: [
        transform({
          variations: [
            { type: "julian", weight: 1, julianPower: 3, julianDist: 1.5 },
            { type: "curl", weight: 1, curlC1: 2, curlC2: -1 },
            { type: "bipolar", weight: 1, bipolarShift: 2 },
            { type: "pdj", weight: 1, pdjA: 2, pdjD: -4 },
          ],
        }),
      ],
    });
    const b = system({
      transforms: [
        transform({
          variations: [
            { type: "julian", weight: 1, julianPower: 5 },
            { type: "curl", weight: 1, curlC1: 0 },
            { type: "bipolar", weight: 1 },
            { type: "pdj", weight: 1, pdjA: 4 },
          ],
        }),
      ],
    });
    const mid = lerpSystem(a, b, 0.5);
    const [julian, curl, bipolar, pdj] = mid.transforms[0].variations!;
    expect(julian.julianPower).toBeCloseTo(4, 10);
    // b omits julianDist: the absent side reads the CLASSIC 1 (flam3's own
    // default, imported — never a synthesized 0), so the midpoint sits
    // halfway to that.
    expect(julian.julianDist).toBeCloseTo(1.25, 10);
    expect(curl.curlC1).toBeCloseTo(1, 10);
    expect(curl.curlC2).toBeCloseTo(-0.5, 10);
    expect(bipolar.bipolarShift).toBeCloseTo(1, 10);
    expect(pdj.pdjA).toBeCloseTo(3, 10);
    expect(pdj.pdjD).toBeCloseTo(-2, 10);
  });

  it("lerps batch 2's raw parameters through flam3's zero default when one side omits them", () => {
    const a = system({
      transforms: [
        transform({
          variations: [
            { type: "rings2", weight: 1, rings2Val: 0.8 },
            { type: "perspective", weight: 1, perspectiveDist: 2 },
          ],
        }),
      ],
    });
    const b = system({
      transforms: [
        transform({
          variations: [
            { type: "rings2", weight: 1 },
            { type: "perspective", weight: 1, perspectiveAngle: 0.4 },
          ],
        }),
      ],
    });
    const [rings2, persp] = lerpSystem(a, b, 0.5).transforms[0].variations!;
    expect(rings2.rings2Val).toBeCloseTo(0.4, 10);
    expect(persp.perspectiveDist).toBeCloseTo(1, 10);
    expect(persp.perspectiveAngle).toBeCloseTo(0.2, 10);
    expect("radialBlurAngle" in persp).toBe(false);
  });

  it("lerps super_shape's raw parameters through flam3's defaults when one side omits them", () => {
    const a = system({
      transforms: [
        transform({
          variations: [
            { type: "super_shape", weight: 1, superShapeN1: 3, superShapeM: 4 },
          ],
        }),
      ],
    });
    const b = system({
      transforms: [
        transform({
          variations: [{ type: "super_shape", weight: 1, superShapeHoles: 1 }],
        }),
      ],
    });
    const [ss] = lerpSystem(a, b, 0.5).transforms[0].variations!;
    expect(ss.superShapeN1).toBeCloseTo(2, 10);
    expect(ss.superShapeM).toBeCloseTo(2, 10);
    expect(ss.superShapeHoles).toBeCloseTo(0.5, 10);
    expect("superShapeN2" in ss).toBe(false);
    expect("superShapeRnd" in ss).toBe(false);
  });

  it("lerps batch 5's raw parameters through flam3's zero defaults when one side omits them", () => {
    const a = system({
      transforms: [
        transform({
          variations: [
            { type: "waves2", weight: 1, waves2FreqY: 20 },
            { type: "disc2", weight: 1, disc2Twist: 0.8 },
          ],
        }),
      ],
    });
    const b = system({
      transforms: [
        transform({
          variations: [
            { type: "waves2", weight: 1, waves2ScaleX: 1 },
            { type: "disc2", weight: 1 },
          ],
        }),
      ],
    });
    const [w2, d2] = lerpSystem(a, b, 0.5).transforms[0].variations!;
    expect(w2.waves2FreqY).toBeCloseTo(10, 10);
    expect(w2.waves2ScaleX).toBeCloseTo(0.5, 10);
    expect("waves2ScaleY" in w2).toBe(false);
    expect(d2.disc2Twist).toBeCloseTo(0.4, 10);
    expect("disc2Rot" in d2).toBe(false);
  });

  it("lerps batch 4's raw parameters through flam3's initializer defaults", () => {
    const a = system({
      transforms: [
        transform({
          variations: [{ type: "ngon", weight: 1, ngonSides: 9 }],
        }),
      ],
    });
    const b = system({
      transforms: [
        transform({
          variations: [{ type: "ngon", weight: 1, ngonCircle: 3 }],
        }),
      ],
    });
    const [ngon] = lerpSystem(a, b, 0.5).transforms[0].variations!;
    expect(ngon.ngonSides).toBeCloseTo(7, 10);
    expect(ngon.ngonCircle).toBeCloseTo(2, 10);
    expect("ngonPower" in ngon).toBe(false);
  });

  it("lerps batch 6's raw parameters through flam3's initializer defaults", () => {
    const a = system({
      transforms: [
        transform({
          variations: [{ type: "wedge_sph", weight: 1, wedgeSphCount: 5 }],
        }),
      ],
    });
    const b = system({
      transforms: [
        transform({
          variations: [{ type: "wedge_sph", weight: 1, wedgeSphHole: 0.4 }],
        }),
      ],
    });
    const [wedge] = lerpSystem(a, b, 0.5).transforms[0].variations!;
    expect(wedge.wedgeSphCount).toBeCloseTo(3, 10);
    expect(wedge.wedgeSphHole).toBeCloseTo(0.2, 10);
    expect("wedgeSphAngle" in wedge).toBe(false);
  });

  it("lerps batch 10's parameters through flam3's initializer defaults", () => {
    const a = system({
      transforms: [
        transform({
          variations: [
            { type: "oscilloscope", weight: 1, oscilloscopeAmplitude: 3 },
          ],
        }),
      ],
    });
    const b = system({
      transforms: [
        transform({ variations: [{ type: "oscilloscope", weight: 1 }] }),
      ],
    });
    // oscilloscope's absent amplitude is flam3's 1, so the midpoint is 2.
    const [osc] = lerpSystem(a, b, 0.5).transforms[0].variations!;
    expect(osc.oscilloscopeAmplitude).toBeCloseTo(2, 10);
    expect("oscilloscopeFrequency" in osc).toBe(false);
  });

  it("lerps batch 9's parameters through flam3's initializer defaults", () => {
    const a = system({
      transforms: [
        transform({ variations: [{ type: "cell", weight: 1, cellSize: 2 }] }),
      ],
    });
    const b = system({
      transforms: [
        transform({
          variations: [{ type: "cell", weight: 1 }],
        }),
      ],
    });
    // cell's absent size is flam3's 1, so the midpoint is 1.5, not 1.
    const [cell] = lerpSystem(a, b, 0.5).transforms[0].variations!;
    expect(cell.cellSize).toBeCloseTo(1.5, 10);
    const c = system({
      transforms: [
        transform({
          variations: [{ type: "whorl", weight: 1, whorlOutside: 0.8 }],
        }),
      ],
    });
    const [whorl] = lerpSystem(c, b, 0.5).transforms[0].variations!.filter(
      (v) => v.type === "whorl",
    );
    expect(whorl.whorlOutside).toBeCloseTo(0.4, 10);
    expect("whorlInside" in whorl).toBe(false);
  });

  it("lerps bent2's factors through flam3's unit default", () => {
    const a = system({
      transforms: [
        transform({ variations: [{ type: "bent2", weight: 1, bent2X: 3 }] }),
      ],
    });
    const b = system({
      transforms: [transform({ variations: [{ type: "bent2", weight: 1 }] })],
    });
    const [bent2] = lerpSystem(a, b, 0.5).transforms[0].variations!;
    expect(bent2.bent2X).toBeCloseTo(2, 10);
    expect("bent2Y" in bent2).toBe(false);
  });

  it("lerps rectangles' cell size through flam3's unit default when one side omits it", () => {
    const a = system({
      transforms: [
        transform({
          variations: [
            { type: "rectangles", weight: 1, rectanglesX: 0.2, rectanglesY: 0 },
          ],
        }),
      ],
    });
    const b = system({
      transforms: [
        transform({ variations: [{ type: "rectangles", weight: 1 }] }),
      ],
    });
    const [rect] = lerpSystem(a, b, 0.5).transforms[0].variations!;
    expect(rect.rectanglesX).toBeCloseTo(0.6, 10);
    expect(rect.rectanglesY).toBeCloseTo(0.5, 10);
  });

  it("keeps parametric parameters absent at the midpoint when both sides omit them", () => {
    const a = system({
      transforms: [
        transform({
          variations: [
            { type: "julian", weight: 1 },
            { type: "bipolar", weight: 1 },
            { type: "pdj", weight: 1 },
          ],
        }),
      ],
    });
    const b = system({
      transforms: [
        transform({
          variations: [
            { type: "julian", weight: 0.4 },
            { type: "bipolar", weight: 0.4 },
            { type: "pdj", weight: 0.4 },
          ],
          position: [1, 1, 1],
        }),
      ],
    });
    const mid = lerpSystem(a, b, 0.5);
    const [julian, bipolar, pdj] = mid.transforms[0].variations!;
    expect(julian.julianPower).toBeUndefined();
    expect(julian.julianDist).toBeUndefined();
    expect(bipolar.bipolarShift).toBeUndefined();
    expect(pdj.pdjA).toBeUndefined();
    expect(pdj.pdjD).toBeUndefined();
  });

  it("keeps a variation's parameters absent when the type exists on only one side of a disjoint pair", () => {
    // A union by type: julian exists on `a` alone, so `b`'s side reads the
    // weight-0 phantom — and a phantom's absent params must stay absent,
    // not materialize the classic values as authored fields (the same
    // "absent stays absent" rule the fold lengths carry).
    const a = system({
      transforms: [transform({ variations: [{ type: "julian", weight: 1 }] })],
    });
    const b = system({
      transforms: [transform({ variations: [{ type: "curl", weight: 1 }] })],
    });
    const mid = lerpSystem(a, b, 0.25);
    const types = mid.transforms[0].variations!.map((v) => v.type);
    expect(types).toEqual(["julian", "curl"]);
    const [julian, curl] = mid.transforms[0].variations!;
    expect(julian.julianPower).toBeUndefined();
    expect(curl.curlC1).toBeUndefined();
  });

  it("interpolates a present minRadius against an absent one through the classic value's midpoint", () => {
    const a = system({
      transforms: [
        transform({
          variations: [{ type: "spherefold", weight: 1, minRadius: 0.3 }],
        }),
      ],
    });
    const b = system({
      transforms: [
        transform({ variations: [{ type: "spherefold", weight: 1 }] }),
      ],
    });
    const mid = lerpSystem(a, b, 0.5);
    // b omits minRadius, which means the classic SPHERE_FOLD_MIN_RADIUS —
    // never a synthesized 0 — so the midpoint sits halfway to THAT value.
    expect(mid.transforms[0].variations![0].minRadius).toBeCloseTo(
      (0.3 + SPHERE_FOLD_MIN_RADIUS) / 2,
      10,
    );
  });

  it("resolves each fold length independently through its own classic default when they're mixed present/absent in both directions", () => {
    const a = system({
      transforms: [
        transform({
          variations: [
            { type: "mandelbox", weight: 1, minRadius: 0.3, boxLimit: 1.5 },
          ],
        }),
      ],
    });
    const b = system({
      transforms: [
        transform({
          variations: [{ type: "mandelbox", weight: 1, fixedRadius: 1.4 }],
        }),
      ],
    });
    const mid = lerpSystem(a, b, 0.5);
    // a omits fixedRadius (-> classic SPHERE_FOLD_FIXED_RADIUS); b omits
    // minRadius and boxLimit (-> their own classic defaults). Each field
    // resolves independently of what the other fields on the same entry do.
    const v = mid.transforms[0].variations![0];
    expect(v.minRadius).toBeCloseTo((0.3 + SPHERE_FOLD_MIN_RADIUS) / 2, 10);
    expect(v.fixedRadius).toBeCloseTo((SPHERE_FOLD_FIXED_RADIUS + 1.4) / 2, 10);
    expect(v.boxLimit).toBeCloseTo((1.5 + BOX_FOLD_LIMIT) / 2, 10);
  });

  it("resolves fold lengths through the classic default when a fold type is present on only one side", () => {
    const a = system({
      transforms: [
        transform({
          variations: [{ type: "spherefold", weight: 1, minRadius: 0.2 }],
        }),
      ],
    });
    const b = system({ transforms: [transform({ position: [1, 1, 1] })] });
    const mid = lerpSystem(a, b, 0.5);
    // b carries no spherefold entry at all, which resolves exactly like a
    // present entry that merely omits minRadius: the classic default.
    const v = mid.transforms[0].variations![0];
    expect(v.type).toBe("spherefold");
    expect(v.weight).toBeCloseTo(0.5, 10);
    expect(v.minRadius).toBeCloseTo((0.2 + SPHERE_FOLD_MIN_RADIUS) / 2, 10);
  });

  it("morphs two unparameterized systems to a result carrying no fold fields at all", () => {
    const a = system({
      transforms: [
        transform({ variations: [{ type: "spherical", weight: 1 }] }),
      ],
    });
    const b = system({
      transforms: [
        transform({
          variations: [{ type: "swirl", weight: 0.5 }],
          position: [1, 1, 1],
        }),
      ],
    });
    const mid = lerpSystem(a, b, 0.5);
    expect(mid.transforms[0].variations).toEqual([
      { type: "spherical", weight: 0.5 },
      { type: "swirl", weight: 0.25 },
    ]);
  });
});

describe("lerpSystem flat/4D continuity", () => {
  it("derives an absent w.scale from that side's own mean spatial contraction, not the lerped scale", () => {
    const a = system({ transforms: [transform({ w: { scale: 0.2 } })] });
    const b = system({ transforms: [transform({ scale: [0.9, 0.3, 0.6] })] });
    const mid = lerpSystem(a, b, 0.5);
    // b's derived endpoint is (0.9+0.3+0.6)/3 = 0.6, so the midpoint is
    // lerp(0.2, 0.6, 0.5) = 0.4.
    expect(mid.transforms[0].w?.scale).toBeCloseTo(0.4, 10);
  });

  it("fades a one-sided post w-plane block from the identity", () => {
    const a = system({ transforms: [transform()] });
    const b = system({
      transforms: [
        transform({ w: { post: { scale: 0.5, rotation: { xw: 0.4 } } } }),
      ],
    });
    const mid = lerpSystem(a, b, 0.5);
    expect(mid.transforms[0].w?.post?.scale).toBeCloseTo(0.75, 12);
    expect(mid.transforms[0].w?.post?.rotation?.xw).toBeCloseTo(0.2, 12);
  });

  it("stays w-less when neither side carries a w block", () => {
    const a = system({ transforms: [transform()] });
    const b = system({
      transforms: [transform({ position: [1, 1, 1], scale: [0.5, 0.5, 0.5] })],
    });
    const mid = lerpSystem(a, b, 0.5);
    expect(mid.transforms[0].w).toBeUndefined();
  });

  it("stays w-less when a side's w block is present but trivially all-zero", () => {
    const a = system({ transforms: [transform({ w: { position: 0 } })] });
    const b = system({
      transforms: [transform({ position: [1, 1, 1], scale: [0.5, 0.5, 0.5] })],
    });
    const mid = lerpSystem(a, b, 0.5);
    expect(mid.transforms[0].w).toBeUndefined();
  });
});

describe("lerpSystem negative scale", () => {
  it("lerps scale straight through zero for a mirror fold-through", () => {
    const a = system({ transforms: [transform({ scale: [-1, 1, 1] })] });
    const b = system({ transforms: [transform({ scale: [1, 1, 1] })] });
    const mid = lerpSystem(a, b, 0.5);
    expect(mid.transforms[0].scale[0]).toBe(0);
  });
});

describe("lerpSystem finalTransform", () => {
  it("fades a final-transform lens in from the identity when only b has one", () => {
    const a = system({ finalTransform: null });
    const b = system({
      finalTransform: {
        id: 7,
        position: [1, 0, 0],
        rotation: [0, 0, 0],
        scale: [2, 1, 1],
        variations: [{ type: "julia", weight: 0.8 }],
      },
    });
    const mid = lerpSystem(a, b, 0.5);
    // The identity side's absent list is an implicit [linear 1], so the
    // lens's variations crossfade from it rather than from nothing.
    expect(mid.finalTransform).toEqual({
      id: 7,
      position: [0.5, 0, 0],
      rotation: [0, 0, 0],
      scale: [1.5, 1, 1],
      variations: [
        { type: "linear", weight: 0.5 },
        { type: "julia", weight: 0.4 },
      ],
    });
  });

  it("fades a final-transform lens out to the identity when only a has one", () => {
    const a = system({
      finalTransform: {
        id: 3,
        position: [0, 2, 0],
        rotation: [0, 0, 0],
        scale: [1, 3, 1],
      },
    });
    const b = system({ finalTransform: null });
    const mid = lerpSystem(a, b, 0.5);
    expect(mid.finalTransform).toEqual({
      id: 3,
      position: [0, 1, 0],
      scale: [1, 2, 1],
      rotation: [0, 0, 0],
    });
  });

  it("fades a lens's recolor in from no recolor (speed 0, index 0) when only b authors it", () => {
    const lens: Transform = {
      id: 1,
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    };
    const a = system({ finalTransform: lens });
    const b = system({
      finalTransform: { ...lens, colorIndex: 0.8, colorSpeed: 0.6 },
    });
    const mid = lerpSystem(a, b, 0.5).finalTransform;
    expect(mid?.colorIndex).toBeCloseTo(0.4, 12);
    expect(mid?.colorSpeed).toBeCloseTo(0.3, 12);
  });

  it("keeps finalTransform null when both sides have none", () => {
    const a = system({ finalTransform: null });
    const b = system({ finalTransform: null });
    expect(lerpSystem(a, b, 0.5).finalTransform).toBeNull();
  });
});

describe("lerpSystem chain twist", () => {
  it("glides the twist's angles and offset between two twisted systems", () => {
    const a = system({
      chainTwist: { rotation: [0.2, 0, 0], offset: [0, 0.4, 0] },
    });
    const b = system({
      chainTwist: { rotation: [0.6, 0, 0], offset: [0, 0.8, 0] },
    });

    const mid = lerpSystem(a, b, 0.5).chainTwist;

    expect(mid?.rotation?.[0]).toBeCloseTo(0.4);
    expect(mid?.offset?.[1]).toBeCloseTo(0.6);
  });

  it("grows a one-sided twist from the untwisted chain", () => {
    const a = system({});
    const b = system({ chainTwist: { rotation: [0.8, 0, 0] } });

    expect(lerpSystem(a, b, 0.25).chainTwist).toEqual({
      rotation: [0.2, 0, 0],
    });
  });

  it("stays absent when neither side is twisted", () => {
    expect(lerpSystem(system({}), system({}), 0.5)).not.toHaveProperty(
      "chainTwist",
    );
  });

  it("turns an angle the short way around", () => {
    const mid = lerpTwist(
      { rotation: [3, 0, 0] },
      { rotation: [-3, 0, 0] },
      0.5,
    );

    expect(mid?.rotation?.[0]).toBeCloseTo(Math.PI);
  });

  it("glides the 4D planes and offset, turning a plane the short way", () => {
    const mid = lerpTwist(
      { w: { rotation: { xw: 3, yw: 0.2 } } },
      { w: { rotation: { xw: -3 }, offset: 1 } },
      0.5,
    );

    expect(mid?.w?.rotation?.xw).toBeCloseTo(Math.PI);
    expect(mid?.w?.rotation?.yw).toBeCloseTo(0.1);
    expect(mid?.w?.offset).toBeCloseTo(0.5);
  });

  it("pops to the target's block, unchanged, when a side cannot be resolved", () => {
    const unreadable = { bend: 1 } as TwistAuthored;

    expect(lerpTwist({ rotation: [1, 0, 0] }, unreadable, 0.25)).toBe(
      unreadable,
    );
  });
});

describe("lerpSystem Menger carve", () => {
  it("glides the carve's angles and offset between two keyframes", () => {
    const a = system({
      mengerTwist: { rotation: [0, 0.2, 0], offset: [0, 0.4, 0] },
    });
    const b = system({
      mengerTwist: { rotation: [0, 0.6, 0], offset: [0, 0.8, 0] },
    });

    const mid = lerpSystem(a, b, 0.5).mengerTwist;

    expect(mid?.rotation?.[1]).toBeCloseTo(0.4);
    expect(mid?.offset?.[1]).toBeCloseTo(0.6);
  });

  it("winds from the family's own default turn when one side authors none", () => {
    const mid = lerpMengerTwist({}, { rotation: [0, 0, 0] }, 0.25);

    expect(mid?.rotation?.[1]).toBeCloseTo(
      MENGER_TWIST_DEFAULTS.rotation[1] * 0.75,
    );
  });

  it("leaves the rotation absent when neither side authors one", () => {
    const mid = lerpMengerTwist({}, { offset: [0.4, 0, 0] }, 0.5);

    expect(mid).toEqual({ offset: [0.2, 0, 0] });
  });

  it("glides the 4D planes and offset, turning a plane the short way", () => {
    const mid = lerpMengerTwist(
      { w: { rotation: { xw: 3 } } },
      { w: { rotation: { xw: -3 }, offset: 1 } },
      0.5,
    );

    expect(mid?.w?.rotation?.xw).toBeCloseTo(Math.PI);
    expect(mid?.w?.offset).toBeCloseTo(0.5);
  });

  it("takes the target's whole level count from the first intermediate", () => {
    const mid = lerpMengerTwist({ levels: 2 }, { levels: 5 }, 0.01);

    expect(mid?.levels).toBe(5);
  });

  it("pops to the target when only one side carves", () => {
    const carve: MengerTwistAuthored = { rotation: [0, 1, 0] };

    expect(lerpMengerTwist(null, carve, 0.25)).toBe(carve);
    expect(lerpMengerTwist(carve, null, 0.25)).toBeNull();
  });

  it("pops to the target's block, unchanged, when a side cannot be resolved", () => {
    const unreadable: MengerTwistAuthored = { levels: 99 };

    expect(lerpMengerTwist({}, unreadable, 0.25)).toBe(unreadable);
  });

  it("stays absent when neither side carves", () => {
    expect(lerpSystem(system({}), system({}), 0.5)).not.toHaveProperty(
      "mengerTwist",
    );
  });
});

describe("lerpSystem symmetry", () => {
  it("keeps a matching kaleidoscope untouched (by reference) across the whole morph", () => {
    const a = system({ symmetry: { order: 4, plane: "xz" } });
    const b = system({ symmetry: { order: 4, plane: "xz" } });
    expect(lerpSystem(a, b, 0.25).symmetry).toBe(a.symmetry);
    expect(lerpSystem(a, b, 0.75).symmetry).toBe(b.symmetry);
  });

  it("fades a departing kaleidoscope out over the first half when the target has none", () => {
    const a = system({ symmetry: { order: 6, plane: "xy" } });
    const b = system({ symmetry: { order: 1, plane: "yz" } });
    expect(lerpSystem(a, b, 0.25).symmetry).toEqual({
      order: 6,
      plane: "xy",
      blend: 0.5,
    });
    // From the midpoint on, the order-1 target rides by reference — nothing
    // left to fade.
    expect(lerpSystem(a, b, 0.5).symmetry).toBe(b.symmetry);
    expect(lerpSystem(a, b, 0.75).symmetry).toBe(b.symmetry);
  });

  it("fades an arriving kaleidoscope in over the second half when the source has none", () => {
    const a = system({ symmetry: { order: 1, plane: "yz" } });
    const b = system({ symmetry: { order: 5, plane: "xz" } });
    expect(lerpSystem(a, b, 0.25).symmetry).toBe(a.symmetry);
    expect(lerpSystem(a, b, 0.75).symmetry).toEqual({
      order: 5,
      plane: "xz",
      blend: 0.5,
    });
    // The blend closes to the full kaleidoscope as t -> 1 (t = 1 itself
    // returns `b` by reference via lerpSystem's endpoint rule).
    expect(lerpSystem(a, b, 0.9).symmetry).toEqual({
      order: 5,
      plane: "xz",
      blend: expect.closeTo(0.8),
    });
  });

  it("crossfades two differing kaleidoscopes through blend 0 at the midpoint", () => {
    const a = system({ symmetry: { order: 2, plane: "yz" } });
    const b = system({ symmetry: { order: 6, plane: "xy" } });
    expect(lerpSystem(a, b, 0.3).symmetry).toEqual({
      order: 2,
      plane: "yz",
      blend: expect.closeTo(0.4),
    });
    // Continuous at the midpoint: both sides sit at blend 0, which
    // prepareChaosGame renders bit-identically to order 1.
    expect(lerpSystem(a, b, 0.5).symmetry).toEqual({
      order: 6,
      plane: "xy",
      blend: 0,
    });
    expect(lerpSystem(a, b, 0.7).symmetry).toEqual({
      order: 6,
      plane: "xy",
      blend: expect.closeTo(0.4),
    });
  });

  it("departs from a mid-fade sample's own strength on a chained morph, never popping back to full", () => {
    // A chained restart's `from` is the in-flight morph's live sample
    // (morph-tween.ts), whose kaleidoscope may already be half-faded.
    const a = system({ symmetry: { order: 4, plane: "xz", blend: 0.6 } });
    const b = system({ symmetry: { order: 1, plane: "yz" } });
    expect(lerpSystem(a, b, 0.25).symmetry).toEqual({
      order: 4,
      plane: "xz",
      blend: expect.closeTo(0.3),
    });
  });

  it("treats a differing twist as a different kaleidoscope and crossfades, never interpolating the twist", () => {
    // Same order and plane, different second angle: (order, plane, twist) is
    // the identity tuple, so this pair crossfades — each half
    // still that side's own group, twist carried whole, no in-between twist
    // value ever synthesized (it would be a rotation in neither group).
    const a = system({ symmetry: { order: 6, plane: "xw", twist: 1 } });
    const b = system({ symmetry: { order: 6, plane: "xw", twist: 5 } });
    expect(lerpSystem(a, b, 0.25).symmetry).toEqual({
      order: 6,
      plane: "xw",
      twist: 1,
      blend: 0.5,
    });
    expect(lerpSystem(a, b, 0.75).symmetry).toEqual({
      order: 6,
      plane: "xw",
      twist: 5,
      blend: 0.5,
    });
  });

  it("keeps a matching twisted kaleidoscope untouched (by reference) across the whole morph", () => {
    const a = system({ symmetry: { order: 6, plane: "xy", twist: 2 } });
    const b = system({ symmetry: { order: 6, plane: "xy", twist: 2 } });
    expect(lerpSystem(a, b, 0.25).symmetry).toBe(a.symmetry);
    expect(lerpSystem(a, b, 0.75).symmetry).toBe(b.symmetry);
  });

  it("crossfades the kaleidoscopes of a flat -> 4D morph like any other differing pair", () => {
    // The old non-flat skip is gone: a 4D sample renders its
    // kaleidoscope, so the crossfade runs even though b's transform
    // carries a genuine w block and every intermediate is non-flat.
    const a = system({
      transforms: [transform()],
      symmetry: { order: 6, plane: "xy" },
    });
    const b = system({
      transforms: [transform({ w: { position: 0.5 } })],
      symmetry: { order: 5, plane: "xz" },
    });
    expect(lerpSystem(a, b, 0.1).symmetry).toEqual({
      order: 6,
      plane: "xy",
      blend: expect.closeTo(0.8),
    });
    expect(lerpSystem(a, b, 0.9).symmetry).toEqual({
      order: 5,
      plane: "xz",
      blend: expect.closeTo(0.8),
    });
  });

  it("produces genuinely non-flat intermediates when a flat-transform endpoint carries a w-plane kaleidoscope", () => {
    // Every transform on both sides is flat; only a's symmetry plane mixes
    // w. The departing kaleidoscope fades through the first half of the
    // morph, and while it is present the SAMPLE itself is a 4D system —
    // derived from the finished parts + symmetry, the same predicate the
    // app routes generation requests on.
    const a = system({ symmetry: { order: 6, plane: "xw" } });
    const b = system({ symmetry: { order: 1, plane: "xz" } });
    const sample = lerpSystem(a, b, 0.25);
    expect(sample.symmetry).toEqual({
      order: 6,
      plane: "xw",
      blend: 0.5,
    });
    expect(
      systemPartsAreNonFlat(
        sample.transforms,
        sample.finalTransform,
        sample.symmetry,
        null,
      ),
    ).toBe(true);
    // Past the midpoint only b's w-free order-1 side remains: flat again.
    const late = lerpSystem(a, b, 0.75);
    expect(
      systemPartsAreNonFlat(
        late.transforms,
        late.finalTransform,
        late.symmetry,
        null,
      ),
    ).toBe(false);
  });
});

describe("lerpSystem weight", () => {
  it("keeps weight absent when both sides omit it", () => {
    const a = system({ transforms: [transform()] });
    const b = system({ transforms: [transform({ position: [1, 1, 1] })] });
    const mid = lerpSystem(a, b, 0.5);
    expect(mid.transforms[0].weight).toBeUndefined();
  });

  it("emits weight explicitly, resolving an absent side to 1, when either side has one", () => {
    const a = system({ transforms: [transform({ weight: 3 })] });
    const b = system({ transforms: [transform({ position: [1, 1, 1] })] });
    const mid = lerpSystem(a, b, 0.5);
    expect(mid.transforms[0].weight).toBe(2); // lerp(3, 1, 0.5) = 2
  });
});

describe("lerpSystem shear", () => {
  it("keeps shear absent when both sides omit it", () => {
    const a = system({ transforms: [transform()] });
    const b = system({ transforms: [transform({ position: [1, 1, 1] })] });
    const mid = lerpSystem(a, b, 0.5);
    expect(mid.transforms[0].shear).toBeUndefined();
  });

  it("emits shear explicitly, resolving an absent side to [0,0,0], when either side has one", () => {
    const a = system({ transforms: [transform({ shear: [0.2, -0.1, 0.4] })] });
    const b = system({ transforms: [transform({ position: [1, 1, 1] })] });
    const mid = lerpSystem(a, b, 0.5);
    expect(mid.transforms[0].shear).toEqual([0.1, -0.05, 0.2]);
  });
});

describe("lerpSystem opacity", () => {
  it("keeps opacity absent when both sides omit it", () => {
    const a = system({ transforms: [transform()] });
    const b = system({ transforms: [transform({ position: [1, 1, 1] })] });
    expect(lerpSystem(a, b, 0.5).transforms[0].opacity).toBeUndefined();
  });

  it("fades a hidden map in from its absent (fully visible) side's 1", () => {
    const a = system({ transforms: [transform({ opacity: 0 })] });
    const b = system({ transforms: [transform()] });
    expect(lerpSystem(a, b, 0.25).transforms[0].opacity).toBeCloseTo(0.25, 12);
  });
});

describe("lerpSystem colorIndex/colorSpeed", () => {
  it("keeps both fields absent when both sides omit them", () => {
    const a = system({ transforms: [transform()] });
    const b = system({ transforms: [transform({ position: [1, 1, 1] })] });
    const mid = lerpSystem(a, b, 0.5);
    expect(mid.transforms[0].colorIndex).toBeUndefined();
    expect(mid.transforms[0].colorSpeed).toBeUndefined();
  });

  it("lerps both fields to their midpoint when both sides author them", () => {
    const a = system({
      transforms: [transform({ colorIndex: 0.2, colorSpeed: 0.1 })],
    });
    const b = system({
      transforms: [transform({ colorIndex: 0.8, colorSpeed: 0.9 })],
    });
    const mid = lerpSystem(a, b, 0.5);
    expect(mid.transforms[0].colorIndex).toBeCloseTo(0.5, 10);
    expect(mid.transforms[0].colorSpeed).toBeCloseTo(0.5, 10);
  });

  it("resolves an absent colorSpeed to DEFAULT_COLOR_SPEED (0.5) when only one side authors it", () => {
    const a = system({ transforms: [transform({ colorSpeed: 0.9 })] });
    const b = system({ transforms: [transform({ position: [1, 1, 1] })] });
    const mid = lerpSystem(a, b, 0.5);
    expect(mid.transforms[0].colorSpeed).toBe(0.7); // lerp(0.9, 0.5, 0.5) = 0.7
  });

  it("resolves an absent colorIndex through derivedColorIndex(i, n) when only one side authors it", () => {
    const a = system({
      transforms: [transform({ id: 0, colorIndex: 0.9 }), transform({ id: 1 })],
    });
    const b = system({
      transforms: [
        transform({ id: 0, position: [1, 1, 1] }),
        transform({ id: 1, position: [1, 1, 1] }),
      ],
    });
    const mid = lerpSystem(a, b, 0.5);
    // b's map 0 has no colorIndex, so it resolves through the paired-length
    // fallback derivedColorIndex(0, 2) = 0; lerp(0.9, 0, 0.5) = 0.45.
    expect(mid.transforms[0].colorIndex).toBeCloseTo(0.45, 10);
  });

  it("returns a/b by reference at the endpoints with authored color fields intact", () => {
    const a = system({
      transforms: [transform({ colorIndex: 0.3, colorSpeed: 0.2 })],
    });
    const b = system({
      transforms: [transform({ colorIndex: 0.7, colorSpeed: 0.8 })],
    });
    expect(lerpSystem(a, b, 0)).toBe(a);
    expect(lerpSystem(a, b, 1)).toBe(b);
  });

  it("uses the PAIRED transform count, not either side's own count, for an overlapping pair's colorIndex fallback", () => {
    const a = system({
      // Own length 2 -- no colorIndex authored on either map.
      transforms: [transform({ id: 0 }), transform({ id: 1 })],
    });
    const b = system({
      // Own length 4 -- map 1 authors colorIndex, the rest don't.
      transforms: [
        transform({ id: 0, position: [1, 1, 1] }),
        transform({ id: 1, position: [1, 1, 1], colorIndex: 0.6 }),
        transform({ id: 2, position: [1, 1, 1] }),
        transform({ id: 3, position: [1, 1, 1] }),
      ],
    });
    const mid = lerpSystem(a, b, 0.5);
    // Index 1 is a REAL pair on both sides (1 < min(2,4)), not phantom
    // padding. a's own count is 2 (derivedColorIndex(1,2) would be 1), but
    // the paired length is 4 (derivedColorIndex(1,4) = 1/3) -- the fallback
    // must resolve through the latter.
    const fallback = derivedColorIndex(1, 4);
    expect(fallback).toBeCloseTo(1 / 3, 10);
    expect(mid.transforms[1].colorIndex).toBeCloseTo(
      fallback + (0.6 - fallback) * 0.5,
      10,
    );
  });

  it("keeps a phantom-padded pair's colorIndex pinned bit-exact across the whole morph", () => {
    const a = system({ transforms: [transform({ id: 9 })] });
    const surplus = transform({ id: 1, colorIndex: 0.42 });
    const b = system({ transforms: [transform({ id: 9 }), surplus] });

    // The padded pair (index 1) is phantomTransform(surplus) against surplus
    // itself -- literally the same colorIndex on both sides -- so it lerps
    // exactly, at every t, the same way its geometry does.
    for (const t of [0.1, 0.5, 0.9]) {
      expect(lerpSystem(a, b, t).transforms[1].colorIndex).toBe(0.42);
    }
  });
});

describe("lerpSystem finish", () => {
  it("returns a/b by reference at the endpoints when only one side has a finish", () => {
    const a = system({
      transforms: [transform({ finish: { metalness: 0.8 } })],
    });
    const b = system({ transforms: [transform({ position: [1, 1, 1] })] });
    expect(lerpSystem(a, b, 0)).toBe(a);
    expect(lerpSystem(a, b, 1)).toBe(b);
  });

  it("keeps finish absent at every t when both sides omit it", () => {
    const a = system({ transforms: [transform()] });
    const b = system({ transforms: [transform({ position: [1, 1, 1] })] });
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      expect(lerpSystem(a, b, t).transforms[0].finish).toBeUndefined();
    }
  });

  it("morphs a present metalness against an absent side toward the classic 0 through the midpoint", () => {
    const a = system({
      transforms: [transform({ finish: { metalness: 1 } })],
    });
    const b = system({ transforms: [transform({ position: [1, 1, 1] })] });
    const mid = lerpSystem(a, b, 0.5);
    // b carries no finish at all, which resolves metalness through its
    // classic value (0) exactly as an absent field on a present finish
    // would: lerp(1, 0, 0.5) = 0.5.
    expect(mid.transforms[0].finish!.metalness).toBeCloseTo(0.5, 10);
  });

  it("lerps two authored finish fields to their midpoint when both sides set them", () => {
    const a = system({
      transforms: [transform({ finish: { specular: 0.2, shininess: 16 } })],
    });
    const b = system({
      transforms: [transform({ finish: { specular: 0.6, shininess: 48 } })],
    });
    const mid = lerpSystem(a, b, 0.5);
    expect(mid.transforms[0].finish!.specular).toBeCloseTo(0.4, 10);
    expect(mid.transforms[0].finish!.shininess).toBeCloseTo(32, 10);
  });

  it("keeps a field absent on both sides even though the finish object itself is present on one side", () => {
    const a = system({
      transforms: [transform({ finish: { metalness: 0.5 } })],
    });
    const b = system({ transforms: [transform({ position: [1, 1, 1] })] });
    const mid = lerpSystem(a, b, 0.5);
    // b has no `finish` at all, so `reflect` -- never authored on a either
    // -- stays absent rather than resolving through a synthesized 0 on both
    // sides.
    expect(mid.transforms[0].finish!.reflect).toBeUndefined();
    // Sanity: metalness DOES resolve, since a authored it.
    expect(mid.transforms[0].finish!.metalness).toBeCloseTo(0.25, 10);
  });

  it("resolves each finish field independently through its own classic default when mixed present/absent in both directions", () => {
    const a = system({
      transforms: [transform({ finish: { specular: 0.9, metalness: 0.4 } })],
    });
    const b = system({
      transforms: [transform({ finish: { shininess: 8 } })],
    });
    const mid = lerpSystem(a, b, 0.5);
    const f = mid.transforms[0].finish!;
    // a omits shininess (-> classic 32); b omits specular and metalness
    // (-> their own classic 0.4/0). Each field resolves independently of
    // what the other fields on the same object do.
    expect(f.specular).toBeCloseTo(
      (0.9 + CLASSIC_SURFACE_FINISH.specular) / 2,
      10,
    );
    expect(f.shininess).toBeCloseTo(
      (CLASSIC_SURFACE_FINISH.shininess + 8) / 2,
      10,
    );
    expect(f.metalness).toBeCloseTo(
      (0.4 + CLASSIC_SURFACE_FINISH.metalness) / 2,
      10,
    );
  });

  it("morphs two unparameterized systems to a result carrying no finish at all", () => {
    const a = system({
      transforms: [
        transform({ variations: [{ type: "spherical", weight: 1 }] }),
      ],
    });
    const b = system({
      transforms: [
        transform({
          variations: [{ type: "spherical", weight: 1 }],
          position: [1, 1, 1],
        }),
      ],
    });
    const mid = lerpSystem(a, b, 0.5);
    expect(mid.transforms[0].finish).toBeUndefined();
  });
});

describe("lerpSystem surface pattern", () => {
  it("returns authored endpoints by reference and preserves total absence", () => {
    const a = system({
      transforms: [transform({ surfacePattern: { kind: "wood", axis: "y" } })],
    });
    const b = system({ transforms: [transform({ position: [1, 1, 1] })] });
    expect(lerpSystem(a, b, 0)).toBe(a);
    expect(lerpSystem(a, b, 1)).toBe(b);
    const plain = system({ transforms: [transform()] });
    for (const t of [0.1, 0.5, 0.9]) {
      expect(
        lerpSystem(plain, b, t).transforms[0].surfacePattern,
      ).toBeUndefined();
    }
  });

  it("fades none to and from one retained family", () => {
    const plain = system({ transforms: [transform()] });
    const wood = system({
      transforms: [
        transform({
          surfacePattern: {
            kind: "wood",
            axis: "x",
            scale: 5,
            strength: 0.8,
          },
        }),
      ],
    });
    expect(lerpSystem(plain, wood, 0.25).transforms[0].surfacePattern).toEqual({
      kind: "wood",
      axis: "x",
      scale: 5,
      strength: 0.2,
    });
    const fadingOut = lerpSystem(wood, plain, 0.25).transforms[0]
      .surfacePattern!;
    expect(fadingOut).toMatchObject({ kind: "wood", axis: "x", scale: 5 });
    expect(fadingOut.strength).toBeCloseTo(0.6, 14);
  });

  it("interpolates same-family numeric leaves through defaults and preserves shared sparsity", () => {
    const a = system({
      transforms: [
        transform({ surfacePattern: { kind: "marble", axis: "y", scale: 2 } }),
      ],
    });
    const b = system({
      transforms: [
        transform({
          surfacePattern: { kind: "marble", axis: "y", strength: 0.4 },
        }),
      ],
    });
    expect(lerpSystem(a, b, 0.5).transforms[0].surfacePattern).toEqual({
      kind: "marble",
      axis: "y",
      scale: (2 + 1.35) / 2,
      strength: 0.7,
    });

    const sparseA = system({
      transforms: [
        transform({ surfacePattern: { kind: "strata", axis: "z" } }),
      ],
    });
    const sparseB = system({
      transforms: [
        transform({
          position: [1, 1, 1],
          surfacePattern: { kind: "strata", axis: "z" },
        }),
      ],
    });
    expect(
      lerpSystem(sparseA, sparseB, 0.5).transforms[0].surfacePattern,
    ).toEqual({ kind: "strata", axis: "z" });
  });

  it("crossfades family and axis changes through zero with a discrete midpoint", () => {
    const a = system({
      transforms: [
        transform({
          surfacePattern: {
            kind: "wood",
            axis: "x",
            scale: 3,
            strength: 1,
          },
        }),
      ],
    });
    const b = system({
      transforms: [
        transform({
          surfacePattern: {
            kind: "marble",
            axis: "z",
            scale: 5,
            strength: 1,
          },
        }),
      ],
    });
    expect(lerpSystem(a, b, 0.25).transforms[0].surfacePattern).toEqual({
      kind: "wood",
      axis: "x",
      scale: 3.5,
      strength: 0.5,
    });
    expect(lerpSystem(a, b, 0.5).transforms[0].surfacePattern).toEqual({
      kind: "marble",
      axis: "z",
      scale: 4,
      strength: 0,
    });
    expect(lerpSystem(a, b, 0.75).transforms[0].surfacePattern).toEqual({
      kind: "marble",
      axis: "z",
      scale: 4.5,
      strength: 0.5,
    });

    const axisB = system({
      transforms: [
        transform({
          surfacePattern: {
            kind: "wood",
            axis: "z",
            scale: 3,
            strength: 1,
          },
        }),
      ],
    });
    expect(
      lerpSystem(a, axisB, 0.5).transforms[0].surfacePattern,
    ).toMatchObject({ kind: "wood", axis: "z", strength: 0 });
  });

  it("pins a phantom surplus map's nested pattern and fades a final lens from none", () => {
    const plain = system({ transforms: [transform()] });
    const pattern = { kind: "strata" as const, axis: "y" as const, scale: 2.6 };
    const larger = system({
      transforms: [transform(), transform({ surfacePattern: pattern })],
      finalTransform: transform({ surfacePattern: pattern }),
    });
    const mid = lerpSystem(plain, larger, 0.5);
    expect(mid.transforms[1].surfacePattern).toBe(pattern);
    expect(mid.finalTransform!.surfacePattern).toEqual({
      ...pattern,
      strength: 0.5,
    });
  });
});

describe("lerpSystem optics", () => {
  it("returns authored endpoints by reference and preserves total absence", () => {
    const a = system({
      transforms: [transform({ optics: { model: "dielectric", scale: 2 } })],
    });
    const b = system({ transforms: [transform({ position: [1, 1, 1] })] });
    expect(lerpSystem(a, b, 0)).toBe(a);
    expect(lerpSystem(a, b, 1)).toBe(b);
    const plain = system({ transforms: [transform()] });
    for (const t of [0.1, 0.5, 0.9]) {
      expect(lerpSystem(plain, b, t).transforms[0].optics).toBeUndefined();
    }
  });

  it("holds a one-sided block until the midpoint, then drops it — the model change's own pop", () => {
    const a = system({
      transforms: [transform({ optics: { model: "dielectric", scale: 2 } })],
    });
    const b = system({ transforms: [transform({ position: [1, 1, 1] })] });
    expect(lerpSystem(a, b, 0.25).transforms[0].optics).toEqual({
      model: "dielectric",
      scale: 2,
    });
    expect(lerpSystem(a, b, 0.75).transforms[0].optics).toBeUndefined();
  });

  it("lerps scale through the default 1 when only one side authors it, and keeps a shared sparsity", () => {
    const a = system({
      transforms: [transform({ optics: { model: "dielectric", scale: 4 } })],
    });
    const b = system({
      transforms: [
        transform({ position: [1, 1, 1], optics: { model: "dielectric" } }),
      ],
    });
    expect(lerpSystem(a, b, 0.5).transforms[0].optics).toEqual({
      model: "dielectric",
      scale: 2.5,
    });
    // Both sides omit scale: the result omits it too, never a synthesized 1.
    const sparseA = system({
      transforms: [transform({ optics: { model: "dielectric" } })],
    });
    const sparseB = system({
      transforms: [transform({ optics: { model: "dielectric" } })],
    });
    expect(lerpSystem(sparseA, sparseB, 0.5).transforms[0].optics).toEqual({
      model: "dielectric",
    });
  });

  it("lerps distortion through the default 0 — the straight state — and keeps a shared sparsity", () => {
    const a = system({
      transforms: [
        transform({ optics: { model: "dielectric", distortion: 0.08 } }),
      ],
    });
    const b = system({
      transforms: [
        transform({ position: [1, 1, 1], optics: { model: "dielectric" } }),
      ],
    });
    // Absent on one side morphs 0 <-> authored, endpoint-exact.
    expect(lerpSystem(a, b, 0.5).transforms[0].optics).toEqual({
      model: "dielectric",
      distortion: 0.04,
    });
    expect(lerpSystem(a, b, 0).transforms[0].optics).toEqual({
      model: "dielectric",
      distortion: 0.08,
    });
    // Endpoint-exact: t = 1 is b's own block by reference — absent
    // distortion stays absent there.
    expect(lerpSystem(a, b, 1).transforms[0].optics).toEqual({
      model: "dielectric",
    });
    // Both sides omit distortion: the result omits it too, never a
    // synthesized 0.
    const sparseA = system({
      transforms: [transform({ optics: { model: "dielectric" } })],
    });
    const sparseB = system({
      transforms: [transform({ optics: { model: "dielectric" } })],
    });
    expect(lerpSystem(sparseA, sparseB, 0.5).transforms[0].optics).toEqual({
      model: "dielectric",
    });
  });

  it("pops the whole block at the midpoint when the model changes in either direction", () => {
    const glass = system({
      transforms: [transform({ optics: { model: "dielectric", scale: 3 } })],
    });
    const plain = system({ transforms: [transform({ position: [1, 1, 1] })] });
    expect(lerpSystem(glass, plain, 0.49).transforms[0].optics).toEqual({
      model: "dielectric",
      scale: 3,
    });
    expect(lerpSystem(glass, plain, 0.5).transforms[0].optics).toBeUndefined();
    expect(lerpSystem(plain, glass, 0.49).transforms[0].optics).toBeUndefined();
    expect(lerpSystem(plain, glass, 0.5).transforms[0].optics).toEqual({
      model: "dielectric",
      scale: 3,
    });
  });

  it("lerps the glass index through the qualified default and keeps a shared sparsity", () => {
    const a = system({
      transforms: [transform({ optics: { model: "dielectric", ior: 1.7 } })],
    });
    const b = system({
      transforms: [
        transform({ position: [1, 1, 1], optics: { model: "dielectric" } }),
      ],
    });
    // Absent on one side morphs default <-> authored, endpoint-exact; the
    // intermediate stays inside the resolver's band by convexity, so a
    // morphing two-glass document never blinks its optics off mid-leg.
    expect(lerpSystem(a, b, 0.5).transforms[0].optics).toEqual({
      model: "dielectric",
      ior: (1.7 + DIELECTRIC_IOR) / 2,
    });
    expect(lerpSystem(a, b, 0).transforms[0].optics).toEqual({
      model: "dielectric",
      ior: 1.7,
    });
    // Endpoint-exact: t = 1 is b's own block by reference — an absent index
    // stays absent there.
    expect(lerpSystem(a, b, 1).transforms[0].optics).toEqual({
      model: "dielectric",
    });
    // Both sides omit the index: the result omits it too, never a
    // synthesized default.
    const sparseA = system({
      transforms: [transform({ optics: { model: "dielectric" } })],
    });
    const sparseB = system({
      transforms: [transform({ optics: { model: "dielectric" } })],
    });
    expect(lerpSystem(sparseA, sparseB, 0.5).transforms[0].optics).toEqual({
      model: "dielectric",
    });
  });

  it("rides the final transform's optics by the same rule", () => {
    const a = system({
      finalTransform: transform({ optics: { model: "dielectric", scale: 2 } }),
    });
    const b = system({
      finalTransform: transform({ optics: { model: "dielectric" } }),
    });
    expect(lerpSystem(a, b, 0.5).finalTransform!.optics).toEqual({
      model: "dielectric",
      scale: 1.5,
    });
  });
});

describe("chaos row morphing", () => {
  it("lerps rows entrywise, padding the shorter (or absent) side with 1s", () => {
    const a = system({
      transforms: [transform({ chaos: [0, 2, 1] })],
    });
    const b = system({
      transforms: [transform({ chaos: [1, 1, 0.5] })],
    });
    const mid = lerpSystem(a, b, 0.5);
    expect(mid.transforms[0].chaos).toEqual([0.5, 1.5, 0.75]);

    // Absent side reads all-1s at the other side's length: [0, 2, 1] fades
    // toward "no constraint", never toward a synthesized zero row.
    const toAbsent = lerpSystem(a, system({ transforms: [transform()] }), 0.5);
    expect(toAbsent.transforms[0].chaos).toEqual([0.5, 1.5, 1]);

    // Two present rows of different lengths: the short one's missing tail
    // reads 1.
    const short = system({ transforms: [transform({ chaos: [0.5] })] });
    const long = system({ transforms: [transform({ chaos: [1, 3] })] });
    expect(lerpSystem(short, long, 0.5).transforms[0].chaos).toEqual([0.75, 2]);
  });

  it("drops an all-1s result — a trivial-vs-absent pair emits no row at any t", () => {
    const trivial = system({
      transforms: [transform({ chaos: [1, 1, 1] })],
    });
    const absent = system({ transforms: [transform()] });
    // lerp(1, 1, t) is exactly 1 (the a + (b - a) * t form), so every
    // intermediate is rowless — byte-identical to a pre-chi morph.
    expect(
      lerpSystem(trivial, absent, 0.25).transforms[0].chaos,
    ).toBeUndefined();
    expect(
      lerpSystem(absent, trivial, 0.75).transforms[0].chaos,
    ).toBeUndefined();
    // Both sides absent stays absent.
    expect(lerpSystem(absent, absent, 0.5).transforms[0].chaos).toBeUndefined();
  });

  it("is endpoint-exact: t = 0 and t = 1 return the authored rows by reference", () => {
    const a = system({ transforms: [transform({ chaos: [0, 2] })] });
    const b = system({ transforms: [transform({ chaos: [2, 0] })] });
    expect(lerpSystem(a, b, 0)).toBe(a);
    expect(lerpSystem(a, b, 1)).toBe(b);
  });

  it("carries the surplus map's row through phantom padding bit-exactly, only the weight animating", () => {
    // A transform-count mismatch pads the shorter side with a weight-0 copy
    // of the surplus map — its chaos row included — so the row rides the
    // whole morph unchanged.
    const a = system({ transforms: [transform()] });
    const b = system({
      transforms: [
        transform(),
        transform({ id: 1, position: [1, 0, 0], chaos: [0, 1] }),
      ],
    });
    const mid = lerpSystem(a, b, 0.5);
    expect(mid.transforms).toHaveLength(2);
    expect(mid.transforms[1].chaos).toEqual([0, 1]);
  });
});

describe("emitter morphing", () => {
  const gearSpec = (radius: number): ShapeSpec => ({
    parts: [
      {
        primitive: {
          kind: "gear",
          teeth: 8,
          radius,
          tooth: [0.2, 0.15],
          hole: 0.3,
          halfHeight: 0.25,
        },
        combine: "union",
        pose: { offset: [0.1, 0, 0], scale: 0.5 },
      },
    ],
  });
  const sphereSpec = (radius: number): ShapeSpec => ({
    parts: [{ primitive: { kind: "sphere", radius }, combine: "union" }],
  });
  const meshSpec = (
    meshId: MeshAssetId = "star-prism-v1",
    scale?: number,
  ): ShapeSpec => ({
    parts: [
      {
        primitive: { kind: "mesh", meshId },
        combine: "union",
        ...(scale === undefined ? {} : { pose: { scale } }),
      },
    ],
  });
  const foreignMeshSpec = (meshId: string, scale?: number): ShapeSpec =>
    ({
      parts: [
        {
          primitive: { kind: "mesh", meshId },
          combine: "union",
          ...(scale === undefined ? {} : { pose: { scale } }),
        },
      ],
    }) as unknown as ShapeSpec;

  it("lerps numeric shape params and pose for structurally equal specs", () => {
    const a = system({ transforms: [transform({ emitter: gearSpec(0.8) })] });
    const b = system({
      transforms: [
        transform({
          emitter: {
            parts: [
              {
                primitive: {
                  kind: "gear",
                  teeth: 8,
                  radius: 1.2,
                  tooth: [0.3, 0.25],
                  hole: 0.5,
                  halfHeight: 0.35,
                },
                combine: "union",
                pose: { offset: [0.3, 0, 0], scale: 0.7 },
              },
            ],
          },
        }),
      ],
    });
    const mid = lerpSystem(a, b, 0.5).transforms[0].emitter!;
    const prim = mid.parts[0].primitive as Extract<
      ShapeSpec["parts"][number]["primitive"],
      { kind: "gear" }
    >;
    expect(prim.kind).toBe("gear");
    expect(prim.teeth).toBe(8);
    expect(prim.radius).toBeCloseTo(1.0, 12);
    expect(prim.tooth[0]).toBeCloseTo(0.25, 12);
    expect(prim.tooth[1]).toBeCloseTo(0.2, 12);
    expect(prim.hole).toBeCloseTo(0.4, 12);
    expect(prim.halfHeight).toBeCloseTo(0.3, 12);
    expect(mid.parts[0].pose!.offset![0]).toBeCloseTo(0.2, 12);
    expect(mid.parts[0].pose!.scale).toBeCloseTo(0.6, 12);
  });

  it("pose fields lerp through their identity fallbacks when one side omits them", () => {
    const a = system({ transforms: [transform({ emitter: sphereSpec(0.4) })] });
    const bSpec: ShapeSpec = {
      parts: [
        {
          primitive: { kind: "sphere", radius: 0.4 },
          combine: "union",
          pose: { scale: 2 },
        },
      ],
    };
    const b = system({ transforms: [transform({ emitter: bSpec })] });
    const mid = lerpSystem(a, b, 0.5).transforms[0].emitter!;
    // Absent scale reads 1, so halfway to 2 is 1.5; absent-on-both offset
    // stays absent.
    expect(mid.parts[0].pose!.scale).toBeCloseTo(1.5, 12);
    expect(mid.parts[0].pose!.offset).toBeUndefined();
  });

  it("glides the pose of the same mesh asset while carrying its discrete id unchanged", () => {
    const a = system({
      transforms: [transform({ emitter: meshSpec(undefined, 0.5) })],
    });
    const b = system({
      transforms: [transform({ emitter: meshSpec(undefined, 1.5) })],
    });
    const mid = lerpSystem(a, b, 0.5).transforms[0].emitter!;
    expect(mid.parts[0].primitive).toEqual({
      kind: "mesh",
      meshId: "star-prism-v1",
    });
    expect(mid.parts[0].pose?.scale).toBeCloseTo(1, 12);
  });

  it("target-pops different mesh ids instead of inventing an intermediate asset", () => {
    const aSpec = meshSpec("star-prism-v1", 0.5);
    // A future catalog id is enough to pin the runtime morph rule; document
    // decoding separately refuses ids that this build does not know.
    const bSpec = foreignMeshSpec("future-mesh-v2", 1.5);
    const a = system({ transforms: [transform({ emitter: aSpec })] });
    const b = system({ transforms: [transform({ emitter: bSpec })] });
    expect(lerpSystem(a, b, 0.25).transforms[0].emitter).toBe(bSpec);
    expect(lerpSystem(a, b, 0.75).transforms[0].emitter).toBe(bSpec);
  });

  it("pops to the target's spec for a structural mismatch (different kind)", () => {
    const aSpec = sphereSpec(0.4);
    const bSpec = gearSpec(1);
    const a = system({ transforms: [transform({ emitter: aSpec })] });
    const b = system({ transforms: [transform({ emitter: bSpec })] });
    expect(lerpSystem(a, b, 0.25).transforms[0].emitter).toBe(bSpec);
    expect(lerpSystem(a, b, 0.75).transforms[0].emitter).toBe(bSpec);
  });

  it("pops for a gear TOOTH-COUNT mismatch — a discrete sector count never interpolates", () => {
    const aSpec = gearSpec(1);
    const bSpec: ShapeSpec = {
      parts: [
        {
          primitive: {
            kind: "gear",
            teeth: 12,
            radius: 1,
            tooth: [0.2, 0.15],
            hole: 0.3,
            halfHeight: 0.25,
          },
          combine: "union",
        },
      ],
    };
    const a = system({ transforms: [transform({ emitter: aSpec })] });
    const b = system({ transforms: [transform({ emitter: bSpec })] });
    expect(lerpSystem(a, b, 0.5).transforms[0].emitter).toBe(bSpec);
  });

  it("one-sided emitters pop too: source-only vanishes at the first intermediate, target-only appears", () => {
    const spec = sphereSpec(0.5);
    const withEmitter = system({
      transforms: [transform({ emitter: spec })],
    });
    const plain = system({ transforms: [transform({ position: [1, 0, 0] })] });
    // a has one, b doesn't → intermediates carry b's absence.
    expect(
      lerpSystem(withEmitter, plain, 0.1).transforms[0].emitter,
    ).toBeUndefined();
    // b has one, a doesn't → intermediates carry b's spec by reference.
    expect(lerpSystem(plain, withEmitter, 0.1).transforms[0].emitter).toBe(
      spec,
    );
  });

  it("stays endpoint-exact: t = 0 and t = 1 return the systems by reference, emitter included", () => {
    const a = system({ transforms: [transform({ emitter: sphereSpec(0.4) })] });
    const b = system({ transforms: [transform({ emitter: gearSpec(1) })] });
    expect(lerpSystem(a, b, 0)).toBe(a);
    expect(lerpSystem(a, b, 1)).toBe(b);
  });

  it("fades a surplus emitter map by weight through the phantom padding (count mismatch)", () => {
    const spec = sphereSpec(0.5);
    const a = system({ transforms: [transform({})] });
    const b = system({
      transforms: [
        transform({}),
        transform({ id: 1, emitter: spec, weight: 2 }),
      ],
    });
    const mid = lerpSystem(a, b, 0.5);
    expect(mid.transforms).toHaveLength(2);
    // The phantom copies b's surplus map (emitter included, structurally
    // equal on both sides of the pair, so the spec lerps to itself) and
    // only its weight animates: 0 -> 2.
    expect(mid.transforms[1].emitter).toEqual(spec);
    expect(mid.transforms[1].weight).toBeCloseTo(1, 12);
  });
});

describe("lerpShapeTrap (the shape-trap block's morph rule)", () => {
  const trapA: ShapeTrap = {
    shape: PEACE_SIGN_SHAPE,
    position: [1, 0, 0],
    rotation: [0, 0.4, 0],
    scale: 0.5,
    fade: 0.2,
  };
  const trapB: ShapeTrap = {
    shape: PEACE_SIGN_SHAPE,
    position: [0, 1, 0],
    scale: 1.5,
  };

  it("is endpoint-exact by reference at t = 0 and t = 1", () => {
    expect(lerpShapeTrap(trapA, trapB, 0)).toBe(trapA);
    expect(lerpShapeTrap(trapA, trapB, 1)).toBe(trapB);
    expect(lerpShapeTrap(null, trapB, 0)).toBeNull();
  });

  it("glides pose/scale/fade between two traps of the SAME shape through the absent-means-classic fallbacks", () => {
    const mid = lerpShapeTrap(trapA, trapB, 0.5)!;
    expect(mid.shape).toBe(trapB.shape);
    expect(mid.position).toEqual([0.5, 0.5, 0]);
    // rotation absent on B reads zero.
    expect(mid.rotation?.[1]).toBeCloseTo(0.2, 12);
    expect(mid.scale).toBeCloseTo(1, 12);
    // fade absent on B reads 0.
    expect(mid.fade).toBeCloseTo(0.1, 12);
    // absent-on-both stays absent.
    expect(mid.mode).toBeUndefined();
    expect(mid.threshold).toBeUndefined();
  });

  it("lerps the threshold under matching threshold modes, the absent side reading the classic bar", () => {
    const a: ShapeTrap = { shape: PEACE_SIGN_SHAPE, mode: "threshold" };
    const b: ShapeTrap = {
      shape: PEACE_SIGN_SHAPE,
      mode: "threshold",
      threshold: 0.45,
    };
    const mid = lerpShapeTrap(a, b, 0.5)!;
    expect(mid.mode).toBe("threshold");
    expect(mid.threshold).toBeCloseTo(
      (DEFAULT_SHAPE_TRAP_THRESHOLD + 0.45) / 2,
      12,
    );
  });

  it("target-pops geometry and its inclusive band while same-shape pose/color fields keep gliding", () => {
    const a: ShapeTrap = {
      ...trapA,
      geometry: true,
      geometryLevelMin: 1,
      geometryLevelMax: 3,
    };
    const b: ShapeTrap = {
      ...trapB,
      geometry: true,
      geometryLevelMin: 4,
      geometryLevelMax: 8,
    };
    const mid = lerpShapeTrap(a, b, 0.25)!;
    expect(mid.position).toEqual([0.75, 0.25, 0]);
    expect(mid.fade).toBeCloseTo(0.15, 12);
    expect(mid.geometry).toBe(true);
    expect(mid.geometryLevelMin).toBe(4);
    expect(mid.geometryLevelMax).toBe(8);

    const systemMid = lerpSystem(
      system({ shapeTrap: a }),
      system({ shapeTrap: b }),
      0.25,
    ).shapeTrap;
    expect(systemMid?.geometry).toBe(true);
    expect(systemMid?.geometryLevelMin).toBe(4);
    expect(systemMid?.geometryLevelMax).toBe(8);

    const off = lerpShapeTrap(a, trapB, 0.25)!;
    expect(off.position).toEqual([0.75, 0.25, 0]);
    expect(off.geometry).toBeUndefined();
    expect(off.geometryLevelMin).toBeUndefined();
    expect(off.geometryLevelMax).toBeUndefined();
  });

  it("keeps geometry-bearing endpoints exact by reference", () => {
    const a: ShapeTrap = {
      ...trapA,
      geometry: true,
      geometryLevelMin: 2,
    };
    const b: ShapeTrap = {
      ...trapB,
      geometry: true,
      geometryLevelMax: 6,
    };
    expect(lerpShapeTrap(a, b, 0)).toBe(a);
    expect(lerpShapeTrap(a, b, 1)).toBe(b);
  });

  it("POPS to the target for every other pair: one-sided, a different shape, a different mode", () => {
    // One-sided (either way).
    expect(lerpShapeTrap(null, trapB, 0.25)).toBe(trapB);
    expect(lerpShapeTrap(trapA, null, 0.25)).toBeNull();
    // A different shape.
    const gear: ShapeTrap = { shape: GEAR_SHAPE };
    expect(lerpShapeTrap(trapA, gear, 0.25)).toBe(gear);
    // A different mode class.
    const th: ShapeTrap = { shape: PEACE_SIGN_SHAPE, mode: "threshold" };
    expect(lerpShapeTrap(trapA, th, 0.25)).toBe(th);
  });

  it("glides between traps whose shapes are structurally equal but keyed differently", () => {
    // The same spec built two ways — a preset literal's key order vs the
    // order a persist-decoded document can carry. Key order is not shape.
    const a: ShapeTrap = {
      shape: {
        parts: [
          {
            primitive: { kind: "sphere", radius: 0.5 },
            combine: "union",
            pose: { offset: [0.2, 0, 0] },
          },
        ],
      },
      position: [1, 0, 0],
    };
    const b: ShapeTrap = {
      shape: {
        parts: [
          {
            pose: { offset: [0.2, 0, 0] },
            combine: "union",
            primitive: { radius: 0.5, kind: "sphere" },
          },
        ],
      },
      position: [0, 1, 0],
    };
    const mid = lerpShapeTrap(a, b, 0.5)!;
    // Glide: a fresh block with the pose interpolating — not the target
    // reference the whole-block pop returns.
    expect(mid).not.toBe(b);
    expect(mid.shape).toBe(b.shape);
    expect(mid.position).toEqual([0.5, 0.5, 0]);
  });

  it("rides lerpSystem: a shapeTrap-less pair stays absent and a trapped pair glides", () => {
    const system = (trap: ShapeTrap | null): MorphSystem => ({
      transforms: [
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
        },
      ],
      finalTransform: null,
      symmetry: { order: 1, plane: "xz" },
      shapeTrap: trap,
    });
    expect(
      lerpSystem(system(null), system(null), 0.5).shapeTrap,
    ).toBeUndefined();
    const mid = lerpSystem(system(trapA), system(trapB), 0.5).shapeTrap;
    expect(mid?.position).toEqual([0.5, 0.5, 0]);
  });
});

describe("lerpTiling (the tiling block's morph rule)", () => {
  const clipA: ShapeSpec = {
    parts: [
      {
        primitive: { kind: "sphere", radius: 0.5 },
        combine: "union",
        pose: { offset: [0.2, 0, 0] },
      },
    ],
  };
  const clipB: ShapeSpec = {
    parts: [
      {
        primitive: { kind: "sphere", radius: 0.5 },
        combine: "union",
        pose: { offset: [0.2, 0, 0] },
      },
    ],
  };
  const tilingA: TilingSpec = { group: "a3", clip: clipA };
  const tilingB: TilingSpec = { group: "b3", clip: clipB };
  const latticeA: TilingSpec = {
    kind: "lattice",
    cellScale: 1,
    clip: clipA,
  };
  const latticeB: TilingSpec = {
    kind: "lattice",
    cellScale: 7,
    clip: clipB,
  };

  it("is endpoint-exact by reference at t = 0 and t = 1", () => {
    expect(lerpTiling(tilingA, tilingB, 0)).toBe(tilingA);
    expect(lerpTiling(tilingA, tilingB, 1)).toBe(tilingB);
    expect(lerpTiling(null, tilingB, 0)).toBeNull();
    expect(lerpTiling(tilingA, null, 1)).toBeNull();
  });

  it("POPS the target's discrete group at the leg's first push — never interpolated", () => {
    // Every intermediate, however small, carries B's group.
    expect(lerpTiling(tilingA, tilingB, 0.01)).toEqual(
      expect.objectContaining({ group: "b3" }),
    );
    expect(lerpTiling(tilingA, tilingB, 0.5)).toEqual(
      expect.objectContaining({ group: "b3" }),
    );
    // The whole block pops when the target carries none.
    expect(lerpTiling(tilingA, null, 0.25)).toBeNull();
    // A group-only target pops the group and stays clip-less.
    const groupOnly = lerpTiling(tilingA, { group: "f4" }, 0.5);
    expect(groupOnly).toEqual({ group: "f4" });
  });

  it("rides the target's clip verbatim when both clips are deeply equal (the trap's shape rule)", () => {
    const mid = lerpTiling(tilingA, tilingB, 0.5)!;
    expect(mid).toEqual(expect.objectContaining({ group: "b3" }));
    expect(mid.clip).toBe(tilingB.clip);
  });

  it("rides the target's clip verbatim for clips equal up to key order (glide, not pop)", () => {
    // clipA's spec with a different key insertion order — structurally the
    // same clip, so the pair glides instead of popping the whole block.
    const reorderedClip: ShapeSpec = {
      parts: [
        {
          pose: { offset: [0.2, 0, 0] },
          combine: "union",
          primitive: { radius: 0.5, kind: "sphere" },
        },
      ],
    };
    const b: TilingSpec = { group: "b3", clip: reorderedClip };
    const mid = lerpTiling(tilingA, b, 0.5)!;
    expect(mid).not.toBe(b);
    expect(mid).toEqual(expect.objectContaining({ group: "b3" }));
    expect(mid.clip).toBe(reorderedClip);
  });

  it("lerps same-kind lattice cellScale without a default and keeps endpoints in-domain", () => {
    expect(lerpTiling(latticeA, latticeB, 0)).toBe(latticeA);
    expect(lerpTiling(latticeA, latticeB, 1)).toBe(latticeB);
    expect(lerpTiling(latticeA, latticeB, 0.25)).toEqual({
      kind: "lattice",
      cellScale: 2.5,
      clip: latticeB.clip,
    });
    expect(lerpTiling(latticeA, latticeB, 0.5)).toEqual({
      kind: "lattice",
      cellScale: 4,
      clip: latticeB.clip,
    });
  });

  it("pops the complete target on finite/lattice kind changes or differing clips", () => {
    expect(lerpTiling(tilingA, latticeB, 0.01)).toBe(latticeB);
    expect(lerpTiling(latticeA, tilingB, 0.01)).toBe(tilingB);
    const different: TilingSpec = {
      kind: "lattice",
      cellScale: 3,
      clip: GEAR_SHAPE,
    };
    expect(lerpTiling(latticeA, different, 0.5)).toBe(different);
  });

  it("POPS the target's whole block for every other clip pair: one-sided, or clips that differ", () => {
    // One-sided (either way).
    expect(lerpTiling(tilingA, { group: "b3" }, 0.25)).toEqual({
      group: "b3",
    });
    expect(lerpTiling({ group: "a3" }, tilingB, 0.25)).toBe(tilingB);
    // A different clip is a different composition — the trap's pop.
    const otherClip: TilingSpec = {
      group: "b3",
      clip: GEAR_SHAPE,
    };
    expect(lerpTiling(tilingA, otherClip, 0.25)).toBe(otherClip);
    // The block arrives whole, by reference, with nothing synthesized.
    expect(lerpTiling(null, tilingB, 0.25)).toBe(tilingB);
  });

  it("rides lerpSystem: an untiled pair stays absent and a tiled pair pops the target's block", () => {
    expect(lerpSystem(system(), system(), 0.5).tiling).toBeUndefined();
    const mid = lerpSystem(
      system({ tiling: tilingA }),
      system({ tiling: tilingB }),
      0.5,
    );
    expect(mid.tiling).toEqual(expect.objectContaining({ group: "b3" }));
    expect(mid.tiling?.clip).toBe(tilingB.clip);
    // A tiling-bearing morph into an untiled target pops to absence.
    expect(
      lerpSystem(system({ tiling: tilingA }), system(), 0.5).tiling,
    ).toBeUndefined();
  });
});

describe("lerpSystem and the sphere-inversion block", () => {
  it("never carries a sphere-inversion block into an intermediate: the document's block applies from the first push", () => {
    const a = {
      ...system(),
      sphereInversion: { arrangement: "oct6" },
    } as MorphSystem;
    const b = {
      ...system({ transforms: [transform({ position: [1, 0, 0] })] }),
      sphereInversion: { arrangement: "oct6", radiusFraction: 0.9 },
    } as MorphSystem;
    const mid = lerpSystem(a, b, 0.5);
    expect(mid).not.toBe(a);
    expect(mid).not.toBe(b);
    expect("sphereInversion" in mid).toBe(false);
  });
});

describe("lerpSphairahedron (the family's own morph stance)", () => {
  it("lerps the moduli between same-family endpoints; the endpoints are exact", () => {
    const a = { family: "cube1", za: 0.5, zb: 1.0 };
    const b = { family: "cube1", za: 0.6, zb: 1.2 };
    expect(lerpSphairahedron(a, b, 0)).toBe(a);
    expect(lerpSphairahedron(a, b, 1)).toBe(b);
    const mid = lerpSphairahedron(a, b, 0.5);
    expect(mid?.za).toBeCloseTo(0.55, 12);
    expect(mid?.zb).toBeCloseTo(1.1, 12);
    expect(mid?.family).toBe("cube1");
  });

  it("lerps the inversion sphere between two finite endpoints", () => {
    const a = {
      family: "cube1",
      za: 0.5,
      zb: 1.0,
      inversion: { cx: 0.1, cy: -1, cz: 0, r: 0.8 },
    };
    const b = {
      family: "cube1",
      za: 0.5,
      zb: 1.0,
      inversion: { cx: 0.3, cy: -1.4, cz: 0, r: 1.2 },
    };
    const mid = lerpSphairahedron(a, b, 0.5);
    expect(mid?.inversion).toEqual({
      cx: 0.2,
      cy: -1.2,
      cz: 0,
      r: 1.0,
    });
  });

  it("pops the target block for cross-family, infinite-to-finite, and one-sided pairs", () => {
    const a = { family: "cube1", za: 0.5, zb: 1.0 };
    const prism = { family: "prism2", z2: 1.5 };
    expect(lerpSphairahedron(a, prism, 0.5)).toBe(prism);
    expect(
      lerpSphairahedron(
        a,
        { ...a, inversion: { cx: 0, cy: 0, cz: 0, r: 1 } },
        0.5,
      )?.inversion,
    ).toBeDefined();
    expect(lerpSphairahedron(a, null, 0.5)).toBeNull();
    expect(lerpSphairahedron(null, a, 0.5)).toBe(a);
  });

  it("resolves SAME-FAMILY midpoints through the existence path: the cusp's swap midpoint builds though the region refuses it", () => {
    // The type-1 cusp (sqrt6/4, sqrt6/2) and its moduli swap are both
    // in-region; their midpoint is NOT (the region is not convex). The
    // lerp produces that midpoint as an AUTHORED block; the consumer's
    // existence path (buildSphairahedron) must build it so the morph
    // renders coherently — the decided stance the family doc records.
    const cusp = {
      family: "cube1",
      za: Math.sqrt(6) / 4,
      zb: Math.sqrt(6) / 2,
    };
    const swap = {
      family: "cube1",
      za: Math.sqrt(6) / 2,
      zb: Math.sqrt(6) / 4,
    };
    const mid = lerpSphairahedron(cusp, swap, 0.5);
    expect(mid).toEqual({
      family: "cube1",
      za: Math.sqrt(6) / 4 + (Math.sqrt(6) / 2 - Math.sqrt(6) / 4) * 0.5,
      zb: Math.sqrt(6) / 2 + (Math.sqrt(6) / 4 - Math.sqrt(6) / 2) * 0.5,
    });
  });
});

describe("lerpSystem and the sphairahedron block", () => {
  it("interpolates same-family blocks in the system sample and pops cross-family ones", () => {
    const a = {
      ...system(),
      sphairahedron: { family: "cube1", za: 0.5, zb: 1.0 },
    } as MorphSystem;
    const b = {
      ...system(),
      sphairahedron: { family: "cube1", za: 0.6, zb: 1.0 },
    } as MorphSystem;
    const mid = lerpSystem(a, b, 0.5);
    expect(mid.sphairahedron?.za).toBeCloseTo(0.55, 12);
    const prism = {
      ...system(),
      sphairahedron: { family: "prism2", z2: 1.5 },
    } as MorphSystem;
    expect(lerpSystem(a, prism, 0.5).sphairahedron?.family).toBe("prism2");
    // A morph into a blockless target pops to absence.
    expect(lerpSystem(a, system(), 0.5).sphairahedron).toBeUndefined();
  });
});

import { analyzeSurfaceSystem, prepareSurface } from "./surface-de-prepare";
import {
  DEPTH_RESOLUTION,
  MAX_DESCENT_DEPTH,
  NEAR_ZERO_FOLD_WEIGHT,
  SPHEREFOLD_LIPSCHITZ,
  SURFACE_FOLD_BOXFOLD,
  SURFACE_FOLD_MANDELBOX,
  SURFACE_FOLD_NONE,
} from "./surface-de-state";
import { applyAffine, composeAffine, rotationMatrixXYZ } from "../shape/affine";
import { runChaosGame } from "../chaos/chaos-game";
import { sierpinskiTetrahedron } from "../examples/presets-flakes";
import { mulberry32 } from "../shape/rng";
import type { Transform } from "../shape/types";
import type { Vec3 } from "../shape/vec";
import type { PreparedSurface } from "./surface-de-prepare";

/** Minimal contracting map for the eligibility-table tests below, merged
 * with each test's own overrides. */
function map(overrides: Partial<Transform> = {}): Transform {
  return {
    id: 0,
    position: [0.1, 0.2, 0.3],
    rotation: [0, 0, 0],
    scale: [0.5, 0.5, 0.5],
    ...overrides,
  };
}

/** Sierpinski tetrahedron with an anisotropic y-scale (0.25 instead of the
 * uniform 0.5), shared by the "degraded" eligibility/estimate tests. */
function anisotropicSierpinski(): Transform[] {
  return sierpinskiTetrahedron().map((t): Transform => ({
    ...t,
    scale: [0.5, 0.25, 0.5],
  }));
}

/** Walk `p` through `k` sector steps exactly as the descent's sweep does. */
function sectorPoint(de: PreparedSurface, k: number, p: Vec3): Vec3 {
  const { plane, stepCos: c, stepSin: s } = de.symmetry;
  let out: Vec3 = [p[0], p[1], p[2]];
  for (let n = 0; n < k; n++) {
    const [x, y, z] = out;
    if (plane === "yz") out = [x, c * y + s * z, -s * y + c * z];
    else if (plane === "xz") out = [c * x - s * z, y, s * x + c * z];
    else out = [c * x + s * y, -s * x + c * y, z];
  }
  return out;
}

/** A boxfold final lens over the Sierpinski tetrahedron — the fold-lens
 * archetype (an affine base under a fold lens; Surprise Me's boxfold-final
 * rolls land here). The SMALL weight matters: `u = p/w` reaches ~2.2, so
 * the attractor genuinely CROSSES the fold planes and the non-identity
 * branches carry real geometry — a weight much above 1 leaves `|u| < 1`
 * everywhere and the lens degenerates to its affine part. */
function boxfoldFinal(): Transform {
  return map({
    id: 99,
    position: [0.15, -0.1, 0.05],
    rotation: [0.2, 0.3, 0.1],
    scale: [0.9, 0.9, 0.9],
    variations: [{ type: "boxfold", weight: 0.55 }],
  });
}

describe("analyzeSurfaceSystem on sierpinskiTetrahedron", () => {
  it("classifies the uniform-scale system as eligible with no anisotropy", () => {
    const analysis = analyzeSurfaceSystem(sierpinskiTetrahedron());
    expect(analysis.status).toBe("eligible");
    expect(analysis.anisotropy).toBe(1);
    expect(analysis.stepScale).toBe(1);
    for (const s of analysis.sigmas) {
      expect(s).toEqual({ min: 0.5, max: 0.5 });
    }
  });
});

describe("analyzeSurfaceSystem on an anisotropic scale", () => {
  it("classifies scale [0.5, 0.25, 0.5] as degraded with anisotropy 2", () => {
    const analysis = analyzeSurfaceSystem(anisotropicSierpinski());
    expect(analysis.status).toBe("degraded");
    expect(analysis.anisotropy).toBe(2);
    expect(analysis.stepScale).toBe(0.55);
    for (const s of analysis.sigmas) {
      expect(s).toEqual({ min: 0.25, max: 0.5 });
    }
  });
});

describe("analyzeSurfaceSystem eligibility", () => {
  it("flags a map with an active variation as ineligible, naming the map", () => {
    const analysis = analyzeSurfaceSystem([
      map({ variations: [{ type: "spherical", weight: 0.5 }] }),
    ]);
    expect(analysis.status).toBe("ineligible");
    expect(analysis.reasons).toHaveLength(1);
    expect(analysis.reasons[0]).toMatch(/uses variations/);
    expect(analysis.reasons[0]).toContain("map 1");
  });

  it("names every exact-flam3 warp the descent cannot estimate", () => {
    // The named-refusal rule (surface-eligibility-forward.ts's qsquare-hint
    // precedent): the ordinary "uses variations" refusal stays, and a
    // SECOND clause says WHICH warp — exact flam3 warps are refused
    // by default (the gate's whitelist), but a refusal that doesn't name
    // the offender leaves the reader guessing.
    for (const type of [
      "julian",
      "juliascope",
      "curl",
      "bipolar",
      "diamond",
      "ex",
      "pdj",
      "rings",
      "fisheye",
      "waves",
      "gaussian_blur",
      "rectangles",
      "blur",
      "cylinder",
      "hyperbolic",
      "rings2",
      "eyefish",
      "radial_blur",
      "perspective",
      "exponential",
      "noise",
      "super_shape",
      "fan",
      "power",
      "bent",
      "cross",
      "cosine",
      "popcorn",
      "parabola",
      "waves2",
      "disc2",
      "secant2",
      "arch",
      "flower",
      "blob",
      "pre_blur",
      "ngon",
      "fan2",
      "pie",
      "rays",
      "tangent",
      "blade",
      "conic",
      "split",
      "twintrian",
      "bent2",
      "wedge_sph",
      "exp",
      "log",
      "sin",
      "cos",
      "tan",
      "sec",
      "csc",
      "cot",
      "sinh",
      "cosh",
      "tanh",
      "sech",
      "csch",
      "coth",
      "square",
      "boarders",
      "butterfly",
      "edisc",
      "elliptic",
      "foci",
      "loonie",
      "polar2",
      "scry",
      "cell",
      "escher",
      "modulus",
      "splits",
      "stripes",
      "whorl",
      "flux",
      "cpow",
      "curve",
      "lazysusan",
      "oscilloscope",
      "popcorn2",
      "separation",
      "wedge",
      "wedge_julia",
      "auger",
      "mobius",
    ] as const) {
      const analysis = analyzeSurfaceSystem([
        map({ variations: [{ type, weight: 1 }] }),
      ]);
      expect(analysis.status).toBe("ineligible");
      expect(analysis.reasons).toContain("map 1 uses variations");
      const named = analysis.reasons.find((r) => r !== "map 1 uses variations");
      expect(named).toContain(type);
      expect(named).toContain("no inverse descent");
    }
  });

  it("names an exact-flam3 warp on a blend and final transform too", () => {
    const blended = analyzeSurfaceSystem([
      map({
        variations: [
          { type: "mandelbox", weight: 1 },
          { type: "julian", weight: 0.5 },
        ],
      }),
    ]);
    expect(blended.status).toBe("ineligible");
    expect(blended.reasons.some((r) => r.includes("julian"))).toBe(true);

    const final = analyzeSurfaceSystem(
      [map()],
      map({ id: 99, variations: [{ type: "curl", weight: 1 }] }),
    );
    expect(final.status).toBe("ineligible");
    expect(final.reasons).toContain("final transform uses variations");
    expect(final.reasons.some((r) => r.includes("curl"))).toBe(true);
  });

  it("treats a weight-0 variation as inert, staying eligible", () => {
    const analysis = analyzeSurfaceSystem([
      map({ variations: [{ type: "spherical", weight: 0 }] }),
    ]);
    expect(analysis.status).toBe("eligible");
    expect(analysis.reasons).toEqual([]);
  });

  it("flags a map with a nontrivial w extension as ineligible", () => {
    const analysis = analyzeSurfaceSystem([map({ w: { position: 0.4 } })]);
    expect(analysis.status).toBe("ineligible");
    expect(analysis.reasons).toHaveLength(1);
    expect(analysis.reasons[0]).toMatch(/extends into 4D/);
  });

  it("flags a near-singular map as ineligible for being nearly flat", () => {
    const analysis = analyzeSurfaceSystem([map({ scale: [1e-9, 0.5, 0.5] })]);
    expect(analysis.status).toBe("ineligible");
    expect(analysis.reasons).toHaveLength(1);
    expect(analysis.reasons[0]).toMatch(/nearly flat/);
  });

  it("flags a non-contracting map as ineligible", () => {
    const analysis = analyzeSurfaceSystem([map({ scale: [1.2, 0.5, 0.5] })]);
    expect(analysis.status).toBe("ineligible");
    expect(analysis.reasons).toHaveLength(1);
    expect(analysis.reasons[0]).toMatch(/does not contract/);
  });

  it("ignores an inactive (weight-0) map's own issues, staying eligible", () => {
    const analysis = analyzeSurfaceSystem([
      map({ weight: 0, variations: [{ type: "spherical", weight: 1 }] }),
      map({ id: 1 }),
    ]);
    expect(analysis.status).toBe("eligible");
    expect(analysis.reasons).toEqual([]);
  });

  it("flags an empty system as ineligible", () => {
    const analysis = analyzeSurfaceSystem([]);
    expect(analysis.status).toBe("ineligible");
    expect(analysis.reasons).toEqual(["no transforms"]);
  });

  it("flags a system whose every map has weight 0 as ineligible", () => {
    const analysis = analyzeSurfaceSystem([
      map({ weight: 0 }),
      map({ id: 1, weight: 0 }),
    ]);
    expect(analysis.status).toBe("ineligible");
    expect(analysis.reasons).toEqual(["every transform has weight 0"]);
  });

  it("flags a final transform with an active variation as ineligible", () => {
    const analysis = analyzeSurfaceSystem(
      [map()],
      map({ variations: [{ type: "spherical", weight: 1 }] }),
    );
    expect(analysis.status).toBe("ineligible");
    expect(analysis.reasons).toHaveLength(1);
    expect(analysis.reasons[0]).toMatch(/final transform uses variations/);
  });

  it("allows an expanding final-transform lens as long as the base maps contract", () => {
    const analysis = analyzeSurfaceSystem(
      [map()],
      map({ scale: [1.5, 1.5, 1.5] }),
    );
    expect(analysis.status).toBe("eligible");
    expect(analysis.reasons).toEqual([]);
  });
});

describe("prepareSurface eligibility gate", () => {
  it("throws when building a DE for an ineligible system", () => {
    const ineligible = [
      map({ variations: [{ type: "spherical", weight: 1 }] }),
    ];
    expect(() => prepareSurface(ineligible)).toThrow(/variations/);
  });
});

describe("prepareSurface on sierpinskiTetrahedron", () => {
  it("probes a bounding radius padded beyond the sampled attractor", () => {
    const de = prepareSurface(sierpinskiTetrahedron());
    expect(de.boundingRadius).toBeGreaterThan(1.5);
    expect(de.boundingRadius).toBeLessThan(2.2);
  });

  it("sizes the depth cap within the clamp bounds", () => {
    const de = prepareSurface(sierpinskiTetrahedron());
    expect(de.maxDepth).toBeGreaterThanOrEqual(8);
    expect(de.maxDepth).toBeLessThanOrEqual(48);
  });

  it("builds one inverse map per active (unsymmetrized) transform", () => {
    const de = prepareSurface(sierpinskiTetrahedron());
    expect(de.maps).toHaveLength(4);
  });
});

describe("prepareSurface with kaleidoscope symmetry", () => {
  it("keeps one map slot per base transform instead of expanding by order", () => {
    const transforms = sierpinskiTetrahedron();
    const de = prepareSurface(transforms, null, { order: 3, plane: "xy" });
    expect(de.maps).toHaveLength(4);
    expect(de.maps.map((m) => m.baseIndex)).toEqual([0, 1, 2, 3]);
  });

  it("refuses a 4D kaleidoscope rather than descending it as a 3D one", () => {
    // A w-plane (or a twist) makes the SYSTEM 4D, so it routes to
    // surface-de-4d.ts; reaching this 3D builder with one is a routing bug.
    expect(() =>
      prepareSurface(sierpinskiTetrahedron(), null, { order: 3, plane: "zw" }),
    ).toThrow(/no 3D descent/);
    expect(() =>
      prepareSurface(sierpinskiTetrahedron(), null, {
        order: 3,
        plane: "xy",
        twist: 1,
      }),
    ).toThrow(/no 3D descent/);
  });

  it("still accepts a w-plane at order 1, which turns nothing", () => {
    // Order 1 is the identity for any plane, so such a document is flat and
    // must keep working — the sweep is a single unrotated pass.
    const de = prepareSurface(sierpinskiTetrahedron(), null, {
      order: 1,
      plane: "zw",
    });
    expect(de.symmetry.order).toBe(1);
  });

  it("carries the kaleidoscope as sector data the descent sweeps", () => {
    const de = prepareSurface(sierpinskiTetrahedron(), null, {
      order: 3,
      plane: "xy",
    });
    expect(de.symmetry.order).toBe(3);
    expect(de.symmetry.plane).toBe("xy");
    expect(de.symmetry.stepCos).toBeCloseTo(Math.cos((2 * Math.PI) / 3), 12);
    expect(de.symmetry.stepSin).toBeCloseTo(Math.sin((2 * Math.PI) / 3), 12);
  });

  it("reports a single sector for a system without symmetry", () => {
    const de = prepareSurface(sierpinskiTetrahedron());
    expect(de.symmetry.order).toBe(1);
  });

  it("clamps the sector count exactly as the chaos game does", () => {
    // effectiveSymmetryOrder caps order * transforms.length at MAX_TRANSFORMS
    // (256), so 4 base maps can never sweep more than 64 sectors — the DE's
    // swept set has to be the plotted set.
    const de = prepareSurface(sierpinskiTetrahedron(), null, {
      order: 200,
      plane: "xz",
    });
    expect(de.symmetry.order).toBe(64);
  });
});

describe("SurfaceDEMap inverse contract", () => {
  it("un-rotates a sector then un-maps the base map back to the original point", () => {
    // The kaleidoscope copy (k, i) is p -> Rot_k . f_i(p). Descending
    // through it must therefore turn the point BACK by k sectors and then
    // apply base map i's inverse — the two halves the sweep does in that
    // order, where the expansion baked them into one composed matrix.
    const transforms = sierpinskiTetrahedron();
    const order = 3;
    const de = prepareSurface(transforms, null, { order, plane: "xy" });
    const point: Vec3 = [0.3, -0.2, 0.5];

    for (const [baseIndex, k] of [
      [0, 0],
      [2, 1],
    ]) {
      const forward = applyAffine(
        composeAffine(transforms[baseIndex]),
        point[0],
        point[1],
        point[2],
      );
      const rot = rotationMatrixXYZ(0, 0, (2 * Math.PI * k) / order);
      const rotated: Vec3 = [
        rot[0] * forward[0] + rot[1] * forward[1] + rot[2] * forward[2],
        rot[3] * forward[0] + rot[4] * forward[1] + rot[5] * forward[2],
        rot[6] * forward[0] + rot[7] * forward[1] + rot[8] * forward[2],
      ];

      const unrotated = sectorPoint(de, k, rotated);
      const baseMap = de.maps[baseIndex];
      const back = applyAffine(
        { m: baseMap.invM, t: baseMap.invT },
        unrotated[0],
        unrotated[1],
        unrotated[2],
      );

      expect(back[0]).toBeCloseTo(point[0], 10);
      expect(back[1]).toBeCloseTo(point[1], 10);
      expect(back[2]).toBeCloseTo(point[2], 10);
    }
  });
});

describe("analyzeSurfaceSystem eligibility for pure-fold maps", () => {
  it("classifies a pure-boxfold map (plus a plain affine map) as not ineligible", () => {
    const analysis = analyzeSurfaceSystem([
      map({ variations: [{ type: "boxfold", weight: 1 }] }),
      map({ id: 1 }),
    ]);
    expect(analysis.status).not.toBe("ineligible");
    expect(analysis.reasons).toEqual([]);
  });

  it("keeps a blended fold+linear map ineligible, naming it a variations map — blends stay out forever", () => {
    const analysis = analyzeSurfaceSystem([
      map({
        variations: [
          { type: "mandelbox", weight: 1.2 },
          { type: "linear", weight: 0.25 },
        ],
      }),
    ]);
    expect(analysis.status).toBe("ineligible");
    expect(analysis.reasons).toEqual(["map 1 uses variations"]);
  });

  it("keeps a map blending two fold variations ineligible — a sum of folds is not a composition", () => {
    const analysis = analyzeSurfaceSystem([
      map({
        variations: [
          { type: "boxfold", weight: 1 },
          { type: "spherefold", weight: 0.5 },
        ],
      }),
    ]);
    expect(analysis.status).toBe("ineligible");
    expect(analysis.reasons).toEqual(["map 1 uses variations"]);
  });

  it("treats a weight-0 extra variation as inert alongside a pure-fold entry", () => {
    const analysis = analyzeSurfaceSystem([
      map({
        scale: [0.2, 0.2, 0.2],
        variations: [
          { type: "mandelbox", weight: 1 },
          { type: "linear", weight: 0 },
        ],
      }),
    ]);
    expect(analysis.status).not.toBe("ineligible");
    expect(analysis.reasons).toEqual([]);
  });

  it("gates a spherefold map on the composite Lipschitz bound, not the affine scale alone", () => {
    const analysis = analyzeSurfaceSystem([
      map({
        scale: [0.3, 0.3, 0.3],
        variations: [{ type: "spherefold", weight: 1.2 }],
      }),
    ]);
    expect(analysis.status).toBe("ineligible");
    expect(analysis.reasons).toEqual(["map 1 does not contract"]);
  });

  it("lets a boxfold map at the same weight and scale contract, since its Lipschitz bound is 1 not 4", () => {
    const analysis = analyzeSurfaceSystem([
      map({
        scale: [0.3, 0.3, 0.3],
        variations: [{ type: "boxfold", weight: 1.2 }],
      }),
    ]);
    expect(analysis.status).not.toBe("ineligible");
    expect(analysis.reasons).toEqual([]);
  });

  it("lets a small fold weight rescue an affine part that alone would expand", () => {
    const analysis = analyzeSurfaceSystem([
      map({
        scale: [5, 5, 5],
        variations: [{ type: "boxfold", weight: 0.1 }],
      }),
    ]);
    expect(analysis.status).not.toBe("ineligible");
    expect(analysis.reasons).toEqual([]);
  });

  it("admits a pure-fold final transform — the lens expands into one round of branch root descents", () => {
    const analysis = analyzeSurfaceSystem(
      [map()],
      map({ id: 99, variations: [{ type: "boxfold", weight: 1 }] }),
    );
    expect(analysis.status).not.toBe("ineligible");
    expect(analysis.reasons).toEqual([]);
  });

  it("puts no contraction gate on a pure-fold final — an un-iterated lens needs none", () => {
    // Weight 2 mandelbox: iterated it would need sigma_max < 0.125; as a
    // lens it is applied once and any weight is admissible.
    const analysis = analyzeSurfaceSystem(
      [map()],
      map({ id: 99, variations: [{ type: "mandelbox", weight: 2 }] }),
    );
    expect(analysis.status).not.toBe("ineligible");
    expect(analysis.reasons).toEqual([]);
  });

  it("keeps a BLENDED final transform ineligible — a weighted sum has no branch decomposition", () => {
    const analysis = analyzeSurfaceSystem(
      [map()],
      map({
        id: 99,
        variations: [
          { type: "boxfold", weight: 1 },
          { type: "linear", weight: 0.25 },
        ],
      }),
    );
    expect(analysis.status).toBe("ineligible");
    expect(analysis.reasons).toEqual(["final transform uses variations"]);
  });
});

describe("fold-weight eligibility floor", () => {
  it("refuses a boxfold map whose weight is just under the floor, though the composite Lipschitz gate alone would pass", () => {
    // A smaller |w| only ever HELPS the composite contraction bound (it
    // shrinks as w -> 0), so nothing here fails on that gate — the descent
    // divides the chain point by w instead, and NEAR_ZERO_FOLD_WEIGHT is the
    // only thing standing between this and that division blowing up.
    const analysis = analyzeSurfaceSystem([
      map({ variations: [{ type: "boxfold", weight: 5e-5 }] }),
    ]);
    expect(analysis.status).toBe("ineligible");
    expect(analysis.reasons).toEqual(["map 1 fold weight ≈ 0"]);
  });

  it("refuses the same weight negated — the floor is on |w|; folds are odd, so negative weights are otherwise legal above it", () => {
    const analysis = analyzeSurfaceSystem([
      map({ variations: [{ type: "boxfold", weight: -5e-5 }] }),
    ]);
    expect(analysis.status).toBe("ineligible");
    expect(analysis.reasons).toEqual(["map 1 fold weight ≈ 0"]);
  });

  it("admits a weight exactly at the floor — the gate is a strict less-than", () => {
    const analysis = analyzeSurfaceSystem([
      map({
        variations: [{ type: "boxfold", weight: NEAR_ZERO_FOLD_WEIGHT }],
      }),
    ]);
    expect(analysis.status).not.toBe("ineligible");
    expect(analysis.reasons).toEqual([]);
  });

  it("refuses a pure-fold FINAL transform at a near-zero weight — the lens has no contraction gate to catch it otherwise", () => {
    const analysis = analyzeSurfaceSystem(
      [map()],
      map({ id: 99, variations: [{ type: "mandelbox", weight: 5e-5 }] }),
    );
    expect(analysis.status).toBe("ineligible");
    expect(analysis.reasons).toEqual(["final transform fold weight ≈ 0"]);
  });

  it("leaves a weight-0 fold variation inert rather than naming it near-zero — it is not a fold map at all", () => {
    // composeVariations' active filter drops weight-0 entries outright, so
    // pureFoldVariation sees no active variation here; the floor must never
    // misfire on an entry that was never a fold map to begin with.
    const analysis = analyzeSurfaceSystem([
      map({ variations: [{ type: "boxfold", weight: 0 }] }),
    ]);
    expect(analysis.status).not.toBe("ineligible");
    expect(analysis.reasons).toEqual([]);
  });

  it("makes prepareSurface throw for a near-zero-weight fold system", () => {
    const ineligible = [
      map({ variations: [{ type: "boxfold", weight: 5e-5 }] }),
    ];
    expect(() => prepareSurface(ineligible)).toThrow(/fold weight/);
  });
});

describe("prepareSurface fold fields and depth sizing", () => {
  it("gives a plain affine map the inert fold defaults and a pure-fold map its signed weight and branch kind", () => {
    const transforms: Transform[] = [
      map(),
      map({
        id: 1,
        scale: [0.16, 0.16, 0.16],
        variations: [{ type: "mandelbox", weight: -1.25 }],
      }),
    ];
    const de = prepareSurface(transforms);
    const [affineMap, foldMap] = de.maps;
    expect(affineMap.foldKind).toBe(SURFACE_FOLD_NONE);
    expect(affineMap.foldInvW).toBe(1);
    expect(affineMap.foldSigma).toBe(affineMap.sigmaMin);
    expect(foldMap.foldKind).toBe(SURFACE_FOLD_MANDELBOX);
    expect(foldMap.sigmaMin).toBe(0.16);
    expect(foldMap.foldInvW).toBe(1 / -1.25);
    expect(foldMap.foldSigma).toBe(Math.abs(-1.25) * 0.16);
  });

  it("sizes maxDepth from the slowest fold branch factor, not the affine sigmaMin", () => {
    const transforms: Transform[] = [
      map({ scale: [0.2, 0.2, 0.2] }),
      map({
        id: 1,
        scale: [0.24, 0.24, 0.24],
        variations: [{ type: "spherefold", weight: 0.9 }],
      }),
    ];
    const de = prepareSurface(transforms);
    // The spherefold branch factor (|w| * sigmaMin * SPHEREFOLD_LIPSCHITZ)
    // beats the affine map's plain sigmaMin (0.2), so it drives the cap.
    const slowest = 0.9 * 0.24 * SPHEREFOLD_LIPSCHITZ;
    const expected = Math.min(
      MAX_DESCENT_DEPTH,
      Math.max(8, Math.ceil(Math.log(DEPTH_RESOLUTION) / Math.log(slowest))),
    );
    expect(de.maxDepth).toBe(expected);
  });
});

describe("prepareSurface with a pure-fold final lens", () => {
  it("builds foldFinal (and no affine final) with the lens's kind, weight and affine part", () => {
    const final = boxfoldFinal();
    const de = prepareSurface(sierpinskiTetrahedron(), final);
    expect(de.final).toBeNull();
    expect(de.foldFinal).not.toBeNull();
    expect(de.foldFinal!.foldKind).toBe(SURFACE_FOLD_BOXFOLD);
    expect(de.foldFinal!.invW).toBeCloseTo(1 / 0.55, 12);
    expect(de.foldFinal!.absW).toBeCloseTo(0.55, 12);
    expect(de.foldFinal!.sigmaMin).toBeCloseTo(0.9, 12);
  });

  it("bounds the visible set: every plotted point of the lensed cloud sits inside visibleBoundingRadius", () => {
    const final = boxfoldFinal();
    const de = prepareSurface(sierpinskiTetrahedron(), final);
    const cloud = runChaosGame(
      sierpinskiTetrahedron(),
      20000,
      mulberry32(11),
      final,
    );
    expect(cloud.bounds.maxR).toBeLessThanOrEqual(de.visibleBoundingRadius);
  });

  it("bounds the visible set of a mandelbox lens the same way", () => {
    const final = map({
      id: 99,
      variations: [{ type: "mandelbox", weight: 0.6 }],
    });
    const de = prepareSurface(sierpinskiTetrahedron(), final);
    const cloud = runChaosGame(
      sierpinskiTetrahedron(),
      20000,
      mulberry32(11),
      final,
    );
    expect(de.foldFinal!.foldKind).toBe(SURFACE_FOLD_MANDELBOX);
    expect(cloud.bounds.maxR).toBeLessThanOrEqual(de.visibleBoundingRadius);
  });

  it("includes a final post-affine in affine and fold visible bounds", () => {
    const transforms = sierpinskiTetrahedron();
    const post = {
      m: [1.5, 0, 0, 0, 0.75, 0, 0, 0, 0.5],
      t: [20, -4, 3] as Vec3,
    };
    for (const final of [
      map({ id: 98, scale: [0.9, 0.9, 0.9], post }),
      { ...boxfoldFinal(), post },
    ]) {
      const de = prepareSurface(transforms, final);
      const cloud = runChaosGame(transforms, 20000, mulberry32(0x65), final);
      expect(de.visibleBoundingRadius).toBeGreaterThan(20);
      expect(cloud.bounds.maxR).toBeLessThanOrEqual(de.visibleBoundingRadius);
    }
  });
});

describe("analyzeSurfaceSystem chaos rows", () => {
  it("admits a chi-carrying document now that descent prunes inadmissible chains", () => {
    const transforms = sierpinskiTetrahedron().map((t, i) =>
      i === 0 ? { ...t, chaos: [1, 0, 1, 1] } : t,
    );
    const analysis = analyzeSurfaceSystem(transforms);
    expect(analysis.status).toBe("eligible");
    expect(prepareSurface(transforms).chaos).toBeDefined();
    // A trivial (all-1s) row is no row at all — the same document stays
    // eligible with it.
    const trivial = sierpinskiTetrahedron().map((t) => ({
      ...t,
      chaos: [1, 1, 1, 1],
    }));
    expect(analyzeSurfaceSystem(trivial).status).toBe("eligible");
  });

  it("probes every xaos component, so the fit is not anchored to whichever block one window sampled", () => {
    // Two congruent six-map blocks, the second translated by DELTA. A single
    // 8192-point probe window enters a block by chance (its re-fused
    // sub-orbits) and here lands entirely in the first, so the old fit
    // anchored on block one and the analytic closure covered block two
    // around that center: the far block rendered with a visibly looser frame
    // — the reported "second system is always poorer". The coverage probe
    // must place the fit between the blocks instead.
    const delta = 1.6;
    const rowsA = [1, 1, 1, 1, 0, 0, 0, 0];
    const rowsB = [0, 0, 0, 0, 1, 1, 1, 1];
    const corner = (t: Transform): Transform => ({
      id: t.id,
      position: [...t.position] as Vec3,
      rotation: [...t.rotation] as Vec3,
      scale: [...t.scale] as Vec3,
    });
    const blockA = sierpinskiTetrahedron()
      .slice(0, 6)
      .map((t) => ({ ...corner(t), chaos: [...rowsA] }));
    const blockB = sierpinskiTetrahedron()
      .slice(0, 6)
      .map((t) => {
        const m = composeAffine(t).m;
        const d = [delta, 0, 0];
        return {
          ...corner(t),
          position: [
            t.position[0] + d[0] - m[0] * d[0],
            t.position[1] + d[1] - m[3] * d[0],
            t.position[2] + d[2] - m[6] * d[0],
          ] as Vec3,
          chaos: [...rowsB],
        };
      });
    const de = prepareSurface([...blockA, ...blockB]);
    expect(Math.abs(de.boundCenter[0] - delta / 2)).toBeLessThan(0.4);
    expect(de.boundingRadius).toBeLessThan(3);
  });
});

describe("analyzeSurfaceSystem eligibility with posts", () => {
  it("a strongly-contracting post keeps a system eligible, sigmas pricing the composite", () => {
    const transforms: Transform[] = sierpinskiTetrahedron().map((t) => ({
      ...t,
      post: {
        m: [0.25, 0, 0, 0, 0.25, 0, 0, 0, 0.25],
        t: [0, 0, 0] as Vec3,
      },
    }));
    const analysis = analyzeSurfaceSystem(transforms);
    expect(analysis.status).toBe("eligible");
    // Composite contraction: 0.5 · 0.25 = 0.125.
    for (const s of analysis.sigmas) {
      expect(s.max).toBeCloseTo(0.125, 12);
    }
  });
  it("an expanding post refuses with the existing 'does not contract' reason", () => {
    const transforms: Transform[] = sierpinskiTetrahedron().map((t) => ({
      ...t,
      post: { m: [4, 0, 0, 0, 4, 0, 0, 0, 4], t: [0, 0, 0] as Vec3 },
    }));
    const analysis = analyzeSurfaceSystem(transforms);
    expect(analysis.status).toBe("ineligible");
    expect(analysis.reasons.some((r) => r.includes("does not contract"))).toBe(
      true,
    );
  });
});

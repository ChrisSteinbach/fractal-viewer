import {
  analyzeSurfaceSystem4,
  prepareSurface4,
} from "./surface-de-prepare-4d";
import { transformSigmas4 } from "./surface-de-transforms-4d";
import type { SurfaceDE4Map } from "./surface-de-state-4d";
import {
  DEPTH_RESOLUTION,
  MAX_DESCENT_DEPTH,
  NEAR_ZERO_FOLD_WEIGHT,
  SPHEREFOLD_LIPSCHITZ,
  SURFACE_FOLD_BOXFOLD,
  SURFACE_FOLD_MANDELBOX,
  SURFACE_FOLD_NONE,
  surfaceOriginVisibleRadius,
} from "./surface-de-state";
import {
  applyAffine4,
  composeAffine4,
  symmetryRotation4,
  toTransform4,
} from "../shape/affine4";
import { symmetryRotation } from "../shape/affine";
import { runChaosGame4 } from "../chaos/chaos-game-4d";
import {
  doubleRotation,
  pentatope,
  twentyFourCellFlake,
} from "../examples/presets-flakes";
import { mulberry32 } from "../shape/rng";
import type { SymmetryParams, Transform } from "../shape/types";
import type { Vec4 } from "../shape/vec";

/** Minimal contracting 4D-analysis map for the eligibility-table tests
 * below, merged with each test's own overrides — mirrors `surface-de.test.ts`'s
 * `map()` exactly, since `analyzeSurfaceSystem4` still takes plain 3D
 * `Transform`s (the `w` block is what makes a case genuinely 4D). */
function map4(overrides: Partial<Transform> = {}): Transform {
  return {
    id: 0,
    position: [0.1, 0.2, 0.3],
    rotation: [0, 0, 0],
    scale: [0.5, 0.5, 0.5],
    ...overrides,
  };
}

/** Row-major 4x4 product `a . b`, for the invM/forward-M round-trip checks
 * below (independent of `surface-de-4d.ts`'s own matrix helpers). */
function multiply4x4(a: number[], b: number[]): number[] {
  const out = new Array<number>(16);
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += a[r * 4 + k] * b[k * 4 + c];
      out[r * 4 + c] = sum;
    }
  }
  return out;
}

/** Apply a {@link SurfaceDE4Map}'s inverse affine to a point. */
function applyInverse4(map: SurfaceDE4Map, p: Vec4): Vec4 {
  const { invM: im, invT: it } = map;
  return [
    im[0] * p[0] + im[1] * p[1] + im[2] * p[2] + im[3] * p[3] + it[0],
    im[4] * p[0] + im[5] * p[1] + im[6] * p[2] + im[7] * p[3] + it[1],
    im[8] * p[0] + im[9] * p[1] + im[10] * p[2] + im[11] * p[3] + it[2],
    im[12] * p[0] + im[13] * p[1] + im[14] * p[2] + im[15] * p[3] + it[3],
  ];
}

/** A boxfold FINAL lens over an affine 4D base — the fold-lens
 * archetype one dimension up, mirroring 3D's `boxfoldFinal`
 * (surface-de.test.ts). The SMALL weight matters: `u = p/w` reaches past
 * the fold planes, so the non-identity branches carry real geometry rather
 * than the lens degenerating to its affine part alone. Live w block: the
 * lens itself has a genuine 4D pose. */
function boxfoldFinal4(): Transform {
  return map4({
    id: 99,
    position: [0.15, -0.1, 0.05],
    rotation: [0.2, 0.3, 0.1],
    scale: [0.9, 0.9, 0.9],
    w: { position: 0.1, rotation: { yw: 0.2 } },
    variations: [{ type: "boxfold", weight: 0.55 }],
  });
}

/** A mandelbox FINAL lens (243 branches — the region-floor stress case),
 * mirroring 3D's inline mandelbox-lens fixture (surface-de.test.ts). */
function mandelboxFinal4(): Transform {
  return map4({
    id: 99,
    position: [0.05, 0.1, 0],
    rotation: [0.3, 0, 0.2],
    scale: [0.85, 0.85, 0.85],
    variations: [{ type: "mandelbox", weight: 0.6 }],
  });
}

describe("analyzeSurfaceSystem4 on presets", () => {
  it("classifies pentatope as eligible, isotropic, with all five sigmas {0.5, 0.5}", () => {
    const analysis = analyzeSurfaceSystem4(pentatope());
    expect(analysis.status).toBe("eligible");
    expect(analysis.anisotropy).toBe(1);
    expect(analysis.stepScale).toBe(1);
    expect(analysis.sigmas).toHaveLength(5);
    for (const s of analysis.sigmas) {
      expect(Math.abs(s.min - 0.5)).toBeLessThan(1e-12);
      expect(Math.abs(s.max - 0.5)).toBeLessThan(1e-12);
    }
  });

  it("classifies doubleRotation as eligible", () => {
    const analysis = analyzeSurfaceSystem4(doubleRotation());
    expect(analysis.status).toBe("eligible");
    expect(analysis.reasons).toEqual([]);
  });

  it("classifies the 24-map twentyFourCellFlake as eligible — the map count the tracer's raised cap admits", () => {
    const transforms = twentyFourCellFlake();
    expect(transforms).toHaveLength(24);
    const analysis = analyzeSurfaceSystem4(transforms);
    expect(analysis.status).toBe("eligible");
    expect(analysis.reasons).toEqual([]);
  });
});

describe("analyzeSurfaceSystem4 eligibility", () => {
  it("flags a map with an active variation as ineligible, naming the map", () => {
    const analysis = analyzeSurfaceSystem4([
      map4({ variations: [{ type: "swirl", weight: 1 }] }),
    ]);
    expect(analysis.status).toBe("ineligible");
    expect(analysis.reasons).toHaveLength(1);
    expect(analysis.reasons[0]).toMatch(/uses variations/);
    expect(analysis.reasons[0]).toContain("map 1");
  });

  it("names every exact-flam3 warp the 4D descent cannot estimate", () => {
    // The 3D gate's named-refusal rule one dimension up (parity): the
    // ordinary "uses variations" refusal stays, and a SECOND clause says
    // WHICH warp — the refusal must not leave the reader guessing.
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
      const analysis = analyzeSurfaceSystem4([
        map4({ variations: [{ type, weight: 1 }] }),
      ]);
      expect(analysis.status).toBe("ineligible");
      expect(analysis.reasons).toContain("map 1 uses variations");
      const named = analysis.reasons.find((r) => r !== "map 1 uses variations");
      expect(named).toContain(type);
      expect(named).toContain("no branch for");
    }

    const final = analyzeSurfaceSystem4(
      [map4()],
      map4({ id: 99, variations: [{ type: "curl", weight: 1 }] }),
    );
    expect(final.status).toBe("ineligible");
    expect(final.reasons).toContain("final transform uses variations");
    expect(final.reasons.some((r) => r.includes("curl"))).toBe(true);
  });

  it("treats a weight-0 variation as inert, staying eligible", () => {
    const analysis = analyzeSurfaceSystem4([
      map4({ variations: [{ type: "swirl", weight: 0 }] }),
    ]);
    expect(analysis.status).toBe("eligible");
    expect(analysis.reasons).toEqual([]);
  });

  it("flags a uniform scale-1 map as not contracting", () => {
    const analysis = analyzeSurfaceSystem4([map4({ scale: [1, 1, 1] })]);
    expect(analysis.status).toBe("ineligible");
    expect(analysis.reasons).toHaveLength(1);
    expect(analysis.reasons[0]).toMatch(/does not contract/);
  });

  it("flags a near-zero scale map as nearly flat", () => {
    const analysis = analyzeSurfaceSystem4([
      map4({ scale: [1e-5, 1e-5, 1e-5] }),
    ]);
    expect(analysis.status).toBe("ineligible");
    expect(analysis.reasons).toHaveLength(1);
    expect(analysis.reasons[0]).toMatch(/nearly flat/);
  });

  it("ignores a weight-0 non-contracting map, staying eligible if the rest are fine", () => {
    const analysis = analyzeSurfaceSystem4([
      map4({ weight: 0, scale: [1.5, 1.5, 1.5] }),
      map4({ id: 1 }),
    ]);
    expect(analysis.status).toBe("eligible");
    expect(analysis.reasons).toEqual([]);
  });

  it("does not gate a map that extends into 4D via its w block — that is the point of this module", () => {
    const analysis = analyzeSurfaceSystem4([
      map4({ w: { position: 0.6, rotation: { xw: 0.4 } } }),
    ]);
    expect(analysis.status).toBe("eligible");
    expect(analysis.reasons).toEqual([]);
  });

  it("flags an empty system as ineligible", () => {
    const analysis = analyzeSurfaceSystem4([]);
    expect(analysis.status).toBe("ineligible");
    expect(analysis.reasons).toEqual(["no transforms"]);
  });

  it("flags a system whose every map has weight 0 as ineligible", () => {
    const analysis = analyzeSurfaceSystem4([
      map4({ weight: 0 }),
      map4({ id: 1, weight: 0 }),
    ]);
    expect(analysis.status).toBe("ineligible");
    expect(analysis.reasons).toEqual(["every transform has weight 0"]);
  });
});

describe("prepareSurface4 eligibility gate", () => {
  it("throws when building a DE for an ineligible system", () => {
    const ineligible = [map4({ variations: [{ type: "swirl", weight: 1 }] })];
    expect(() => prepareSurface4(ineligible)).toThrow(/variations/);
  });
});

describe("prepareSurface4 on pentatope", () => {
  it("builds one inverse map per active transform", () => {
    const de = prepareSurface4(pentatope());
    expect(de.maps).toHaveLength(5);
  });

  it("probes a bounding radius that reaches the vertices' circumradius of 1", () => {
    const de = prepareSurface4(pentatope());
    expect(de.boundingRadius).toBeGreaterThanOrEqual(1);
    expect(de.boundingRadius).toBeLessThan(1.3);
  });

  it("sizes the depth cap at 14 (ceil(log(1e-4) / log(0.5)))", () => {
    const de = prepareSurface4(pentatope());
    expect(de.maxDepth).toBe(14);
    expect(de.slowestSigma).toBeCloseTo(0.5, 12);
  });

  it("derives escapeRadius as exactly 2x boundingRadius", () => {
    const de = prepareSurface4(pentatope());
    expect(de.escapeRadius).toBeCloseTo(2 * de.boundingRadius, 10);
  });

  it("contributes no slot for a weight-0 map, in a 6-transform variant", () => {
    const transforms = pentatope();
    const withInactive: Transform[] = [
      ...transforms,
      { ...transforms[0], id: 5, weight: 0 },
    ];
    expect(withInactive).toHaveLength(6);
    const de = prepareSurface4(withInactive);
    expect(de.maps).toHaveLength(5);
  });

  it("inverts the composed forward map exactly (forward . inverse = identity)", () => {
    const transforms = pentatope();
    const de = prepareSurface4(transforms);
    const forward = composeAffine4(toTransform4(transforms[0])).m;
    const product = multiply4x4(forward, de.maps[0].invM);
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        expect(product[r * 4 + c]).toBeCloseTo(r === c ? 1 : 0, 10);
      }
    }
  });

  it("round-trips a point through a map's forward image and back via invM/invT", () => {
    const transforms = pentatope();
    const de = prepareSurface4(transforms);
    const forward = composeAffine4(toTransform4(transforms[1]));
    const p: Vec4 = [0.1, -0.2, 0.05, 0.3];
    const image = applyAffine4(forward, p[0], p[1], p[2], p[3]);
    const back = applyInverse4(de.maps[1], image);
    expect(back[0]).toBeCloseTo(p[0], 10);
    expect(back[1]).toBeCloseTo(p[1], 10);
    expect(back[2]).toBeCloseTo(p[2], 10);
    expect(back[3]).toBeCloseTo(p[3], 10);
  });
});

describe("SurfaceDE4.radiusBand", () => {
  it("carries a sane band on pentatope: 0 <= minD < maxD, a finite center, and maxD within a loose sanity ceiling", () => {
    const de = prepareSurface4(pentatope());
    const { center, minD, maxD } = de.radiusBand;
    expect(minD).toBeGreaterThanOrEqual(0);
    expect(minD).toBeLessThan(maxD);
    for (const c of center) expect(Number.isFinite(c)).toBe(true);
    // Loose sanity ceiling: no probe point can sit more than a diameter past
    // the (padded) bounding sphere from any center inside it.
    expect(maxD).toBeLessThanOrEqual(de.boundingRadius * 2 + 1);
  });

  it("is deterministic: two builds of the same system return byte-identical bands (the probe is seeded)", () => {
    const transforms = pentatope();
    const de1 = prepareSurface4(transforms);
    const de2 = prepareSurface4(transforms);
    expect(de2.radiusBand.center).toEqual(de1.radiusBand.center);
    expect(de2.radiusBand.minD).toBe(de1.radiusBand.minD);
    expect(de2.radiusBand.maxD).toBe(de1.radiusBand.maxD);
  });

  it("moves the band to the visible set: a large pure-translation final transform shifts the center by roughly the translation", () => {
    const transforms = pentatope();
    const noFinal = prepareSurface4(transforms);
    // Identity rotation/scale, translation alone — large relative to
    // pentatope's ~1-radius attractor, so the shift is unmistakable.
    const finalTransform = map4({ position: [5, 0, 0], scale: [1, 1, 1] });
    const withFinal = prepareSurface4(transforms, finalTransform);
    // The no-final center sits near the raw attractor's own origin-region
    // extent (pentatope's bounding radius is ~1), anchoring the shift below
    // as meaningful rather than vacuous.
    expect(Math.abs(noFinal.radiusBand.center[0])).toBeLessThan(1);
    expect(
      withFinal.radiusBand.center[0] - noFinal.radiusBand.center[0],
    ).toBeCloseTo(5, 0);
  });
});

// -----------------------------------------------------------------------
// Final-transform lens (landed post-verdict): a straight port of
// 3D's `SurfaceDE.final` one dimension up — see the module doc's updated
// "WHAT THIS SPIKE DELIBERATELY LEAVES OUT" section. Mirrors
// `surface-de.test.ts`'s "buildSurfaceDE / estimateDistance with a final
// transform" describe block and its neighbors.
// -----------------------------------------------------------------------

describe("analyzeSurfaceSystem4 with a final transform", () => {
  it("flags a final transform with an active variation as ineligible", () => {
    const analysis = analyzeSurfaceSystem4(
      [map4()],
      map4({ variations: [{ type: "spherical", weight: 1 }] }),
    );
    expect(analysis.status).toBe("ineligible");
    expect(analysis.reasons).toHaveLength(1);
    expect(analysis.reasons[0]).toMatch(/final transform uses variations/);
  });

  it("flags a final transform with near-zero scale as ineligible", () => {
    const analysis = analyzeSurfaceSystem4(
      [map4()],
      map4({ scale: [1e-5, 1e-5, 1e-5] }),
    );
    expect(analysis.status).toBe("ineligible");
    expect(analysis.reasons).toHaveLength(1);
    expect(analysis.reasons[0]).toMatch(/final transform is nearly flat/);
  });

  it("does not gate a final transform that extends into 4D via its w block — unlike 3D's analyzeSurfaceSystem, which disqualifies a non-flat final transform", () => {
    const analysis = analyzeSurfaceSystem4(
      [map4()],
      map4({ w: { position: 0.6, rotation: { xw: 0.4 } } }),
    );
    expect(analysis.status).toBe("eligible");
    expect(analysis.reasons).toEqual([]);
  });

  it('degrades status to "degraded" for a strongly anisotropic (but invertible) final transform', () => {
    const analysis = analyzeSurfaceSystem4(
      [map4()],
      map4({ scale: [0.9, 0.05, 0.05] }),
    );
    expect(analysis.status).toBe("degraded");
    expect(analysis.reasons).toEqual([]);
  });
});

describe("prepareSurface4 with a final transform", () => {
  it("has no lens and visibleBoundingRadius equal to boundingRadius when built without one", () => {
    const de = prepareSurface4(pentatope());
    expect(de.final).toBeNull();
    expect(de.visibleBoundingRadius).toBe(de.boundingRadius);
    expect(surfaceOriginVisibleRadius(de)).toBe(de.visibleBoundingRadius);
  });

  it("populates the lens and derives visibleBoundingRadius from the lifted final transform's sigma_max and translation norm", () => {
    const transforms = pentatope();
    const finalTransform = map4({
      position: [0.2, -0.1, 0.05],
      scale: [0.6, 0.6, 0.6],
    });
    const de = prepareSurface4(transforms, finalTransform);
    expect(de.final).not.toBeNull();
    expect(de.final?.invM).toHaveLength(16);
    expect(de.final?.sigmaMin).toBeGreaterThan(0);

    const lifted = toTransform4(finalTransform);
    const affine = composeAffine4(lifted);
    const sigmas = transformSigmas4(lifted);
    const expected =
      sigmas.max * de.boundingRadius +
      Math.hypot(affine.t[0], affine.t[1], affine.t[2], affine.t[3]);
    expect(de.visibleBoundingRadius).toBeCloseTo(expected, 9);
    expect(surfaceOriginVisibleRadius(de)).toBe(de.visibleBoundingRadius);
  });

  it("throws when the final transform makes the system ineligible", () => {
    const transforms = pentatope();
    const ineligibleFinal = map4({
      variations: [{ type: "spherical", weight: 1 }],
    });
    expect(() => prepareSurface4(transforms, ineligibleFinal)).toThrow(
      /final transform uses variations/,
    );
  });
});

describe("prepareSurface4 with kaleidoscope symmetry", () => {
  it("keeps the maps array base-sized and carries the kaleidoscope as sector data", () => {
    const de = prepareSurface4(pentatope(), null, { order: 3, plane: "xy" });
    expect(de.maps).toHaveLength(5);
    expect(de.symmetry.order).toBe(3);
  });

  it("derives the backward step by transposing the exact forward rotation the chaos game rotates copies by", () => {
    const de = prepareSurface4(pentatope(), null, {
      order: 5,
      plane: "yw",
      twist: 2,
    });
    const forward = symmetryRotation4("yw", (2 * Math.PI) / 5, 2);
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        // Bit-equal, not merely close: the transpose is an element copy of
        // the same symmetryRotation4 entries, never a re-derivation.
        expect(de.symmetry.stepBack[r * 4 + c]).toBe(forward[c * 4 + r]);
      }
    }
  });

  it("reproduces the 3D kaleidoscope's backward step on a w-free plane at twist 0", () => {
    // The flat-correspondence guarantee: on the three w-free planes,
    // symmetryRotation4 reproduces affine.ts's 3D symmetryRotation
    // entry for entry (PLANE_SIGN's xz flip included), so the 4D backward
    // step's upper-left 3x3 is the 3D sweep's rotation transposed, with
    // the w row/column exactly [0, 0, 0, 1].
    const de = prepareSurface4(pentatope(), null, { order: 6, plane: "xz" });
    const forward3 = symmetryRotation("xz", (2 * Math.PI) / 6);
    const sb = de.symmetry.stepBack;
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        expect(sb[r * 4 + c]).toBeCloseTo(forward3[c * 3 + r], 12);
      }
    }
    expect([sb[3], sb[7], sb[11], sb[12], sb[13], sb[14]]).toEqual([
      0, 0, 0, 0, 0, 0,
    ]);
    expect(sb[15]).toBe(1);
  });

  it("reports a single sector for a system built without symmetry", () => {
    const de = prepareSurface4(pentatope());
    expect(de.symmetry.order).toBe(1);
  });

  it("clamps the effective order against the transform-count budget exactly as prepareChaosGame4 does", () => {
    // 5 base maps against the 256-slot Uint8 cap: floor(256 / 5) = 51
    // sectors at most, however large the ask.
    const de = prepareSurface4(pentatope(), null, { order: 999, plane: "zw" });
    expect(de.symmetry.order).toBe(51);
  });
});

describe("symmetry never affects surface eligibility", () => {
  it("keeps the bare system's verdict and step scale, and cannot rescue an ineligible one", () => {
    // analyzeSurfaceSystem4 takes no symmetry at all — mirrored from 3D's
    // stance (copies are rotations of maps already analyzed, twist
    // included) — so the build's derived analysis quantities match the
    // bare system's under any kaleidoscope, and an ineligible system
    // stays ineligible under one.
    const anisotropic = [map4({ scale: [0.8, 0.4, 0.4] })];
    const bare = analyzeSurfaceSystem4(anisotropic);
    expect(bare.status).toBe("degraded");
    const symmetry: SymmetryParams = { order: 6, plane: "yw", twist: 1 };
    const de = prepareSurface4(anisotropic, null, symmetry);
    expect(de.stepScale).toBe(bare.stepScale);
    const ineligible = [map4({ variations: [{ type: "swirl", weight: 1 }] })];
    expect(() => prepareSurface4(ineligible, null, symmetry)).toThrow(
      /no surface distance estimator/,
    );
  });
});

// -----------------------------------------------------------------------
// The fold port, one dimension up from `surface-de.test.ts`'s
// pure-fold base-map and pure-fold FINAL lens suites.
// Every describe below mirrors a named group in that file; see each one's
// doc comment for its 3D template.
// -----------------------------------------------------------------------

describe("analyzeSurfaceSystem4 eligibility for pure-fold maps", () => {
  it("classifies a pure-boxfold map with a live w block (plus a plain affine map) as not ineligible", () => {
    const analysis = analyzeSurfaceSystem4([
      map4({
        w: { position: 0.3, rotation: { xw: 0.3 } },
        variations: [{ type: "boxfold", weight: 1 }],
      }),
      map4({ id: 1 }),
    ]);
    expect(analysis.status).not.toBe("ineligible");
    expect(analysis.reasons).toEqual([]);
  });

  it("keeps a blended fold+linear map ineligible, naming it a variations map — blends stay out forever", () => {
    const analysis = analyzeSurfaceSystem4([
      map4({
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
    const analysis = analyzeSurfaceSystem4([
      map4({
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
    const analysis = analyzeSurfaceSystem4([
      map4({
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
    const analysis = analyzeSurfaceSystem4([
      map4({
        scale: [0.3, 0.3, 0.3],
        variations: [{ type: "spherefold", weight: 1.2 }],
      }),
    ]);
    expect(analysis.status).toBe("ineligible");
    expect(analysis.reasons).toEqual(["map 1 does not contract"]);
  });

  it("lets a boxfold map at the same weight and scale contract, since its Lipschitz bound is 1 not 4", () => {
    const analysis = analyzeSurfaceSystem4([
      map4({
        scale: [0.3, 0.3, 0.3],
        variations: [{ type: "boxfold", weight: 1.2 }],
      }),
    ]);
    expect(analysis.status).not.toBe("ineligible");
    expect(analysis.reasons).toEqual([]);
  });

  it("lets a small fold weight rescue an affine part that alone would expand", () => {
    const analysis = analyzeSurfaceSystem4([
      map4({
        scale: [5, 5, 5],
        variations: [{ type: "boxfold", weight: 0.1 }],
      }),
    ]);
    expect(analysis.status).not.toBe("ineligible");
    expect(analysis.reasons).toEqual([]);
  });

  it("admits a pure-fold final transform — the lens expands into one round of branch root descents, one dimension up", () => {
    const analysis = analyzeSurfaceSystem4(
      [map4()],
      map4({ id: 99, variations: [{ type: "boxfold", weight: 1 }] }),
    );
    expect(analysis.status).not.toBe("ineligible");
    expect(analysis.reasons).toEqual([]);
  });

  it("puts no contraction gate on a pure-fold final — an un-iterated lens needs none", () => {
    // Weight 2 mandelbox: iterated it would need sigma_max < 0.125; as a
    // lens it is applied once and any weight is admissible.
    const analysis = analyzeSurfaceSystem4(
      [map4()],
      map4({ id: 99, variations: [{ type: "mandelbox", weight: 2 }] }),
    );
    expect(analysis.status).not.toBe("ineligible");
    expect(analysis.reasons).toEqual([]);
  });

  it("keeps a BLENDED final transform ineligible — a weighted sum has no branch decomposition", () => {
    const analysis = analyzeSurfaceSystem4(
      [map4()],
      map4({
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

  it("refuses a fold map whose 4D LIFT breaks contraction even though its 3D part alone would contract — the composite gate prices the lifted sigmas", () => {
    // Boxfold Lipschitz is 1, so the composite bound is |w| * sigma_max: the
    // 3D part (scale 0.3) contracts comfortably, but an explicit w.scale of
    // 1.5 makes the LIFTED sigma_max 1.5, past CONTRACTION_LIMIT — exactly
    // the "sigmas here are the LIFTED map's" guarantee in the module doc.
    const analysis = analyzeSurfaceSystem4([
      map4({
        scale: [0.3, 0.3, 0.3],
        w: { scale: 1.5 },
        variations: [{ type: "boxfold", weight: 1 }],
      }),
    ]);
    expect(analysis.status).toBe("ineligible");
    expect(analysis.reasons).toEqual(["map 1 does not contract"]);
  });
});

describe("reasons-array hygiene", () => {
  it("still names a fold+swirl blend map with 'uses variations', matching the plain-swirl and fold+linear pins above", () => {
    const analysis = analyzeSurfaceSystem4([
      map4({
        variations: [
          { type: "boxfold", weight: 1 },
          { type: "swirl", weight: 0.4 },
        ],
      }),
    ]);
    expect(analysis.status).toBe("ineligible");
    expect(analysis.reasons).toEqual(["map 1 uses variations"]);
  });
});

describe("fold-weight eligibility floor", () => {
  it("refuses a boxfold map whose weight is just under the floor, though the composite Lipschitz gate alone would pass", () => {
    // A smaller |w| only ever HELPS the composite contraction bound (it
    // shrinks as w -> 0), so nothing here fails on that gate — the descent
    // divides the chain point by w instead, and NEAR_ZERO_FOLD_WEIGHT is the
    // only thing standing between this and that division blowing up.
    const analysis = analyzeSurfaceSystem4([
      map4({ variations: [{ type: "boxfold", weight: 5e-5 }] }),
    ]);
    expect(analysis.status).toBe("ineligible");
    expect(analysis.reasons).toEqual(["map 1 fold weight ≈ 0"]);
  });

  it("refuses the same weight negated — the floor is on |w|; folds are odd, so negative weights are otherwise legal above it", () => {
    const analysis = analyzeSurfaceSystem4([
      map4({ variations: [{ type: "boxfold", weight: -5e-5 }] }),
    ]);
    expect(analysis.status).toBe("ineligible");
    expect(analysis.reasons).toEqual(["map 1 fold weight ≈ 0"]);
  });

  it("admits a weight exactly at the floor — the gate is a strict less-than", () => {
    const analysis = analyzeSurfaceSystem4([
      map4({
        variations: [{ type: "boxfold", weight: NEAR_ZERO_FOLD_WEIGHT }],
      }),
    ]);
    expect(analysis.status).not.toBe("ineligible");
    expect(analysis.reasons).toEqual([]);
  });

  it("refuses a pure-fold FINAL transform at a near-zero weight — the lens has no contraction gate to catch it otherwise", () => {
    const analysis = analyzeSurfaceSystem4(
      [map4()],
      map4({ id: 99, variations: [{ type: "mandelbox", weight: 5e-5 }] }),
    );
    expect(analysis.status).toBe("ineligible");
    expect(analysis.reasons).toEqual(["final transform fold weight ≈ 0"]);
  });

  it("leaves a weight-0 fold variation inert rather than naming it near-zero — it is not a fold map at all", () => {
    // composeVariations' active filter drops weight-0 entries outright, so
    // pureFoldVariation sees no active variation here; the floor must never
    // misfire on an entry that was never a fold map to begin with.
    const analysis = analyzeSurfaceSystem4([
      map4({ variations: [{ type: "boxfold", weight: 0 }] }),
    ]);
    expect(analysis.status).not.toBe("ineligible");
    expect(analysis.reasons).toEqual([]);
  });

  it("makes prepareSurface4 throw for a near-zero-weight fold system", () => {
    const ineligible = [
      map4({ variations: [{ type: "boxfold", weight: 5e-5 }] }),
    ];
    expect(() => prepareSurface4(ineligible)).toThrow(/fold weight/);
  });
});

describe("prepareSurface4 fold fields and depth sizing", () => {
  it("gives a plain affine map the inert fold defaults and a pure-fold map its signed weight and branch kind", () => {
    const transforms: Transform[] = [
      map4(),
      map4({
        id: 1,
        scale: [0.16, 0.16, 0.16],
        variations: [{ type: "mandelbox", weight: -1.25 }],
      }),
    ];
    const de = prepareSurface4(transforms);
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
      map4({ scale: [0.2, 0.2, 0.2] }),
      map4({
        id: 1,
        scale: [0.24, 0.24, 0.24],
        variations: [{ type: "spherefold", weight: 0.9 }],
      }),
    ];
    const de = prepareSurface4(transforms);
    // The spherefold branch factor (|w| * sigmaMin * SPHEREFOLD_LIPSCHITZ)
    // beats the affine map's plain sigmaMin (0.2), so it drives the cap.
    const slowest = 0.9 * 0.24 * SPHEREFOLD_LIPSCHITZ;
    const expected = Math.min(
      MAX_DESCENT_DEPTH,
      Math.max(8, Math.ceil(Math.log(DEPTH_RESOLUTION) / Math.log(slowest))),
    );
    expect(de.maxDepth).toBe(expected);
    expect(de.slowestSigma).toBeCloseTo(slowest, 12);
  });
});

// -----------------------------------------------------------------------
// The pure-fold FINAL lens, one dimension up from
// `surface-de.test.ts`'s own lens suites ("buildSurfaceDE with a pure-fold
// final lens" and "estimateDistance / estimateDistanceRefined with a fold
// final lens"). Base transforms are `pentatope()` throughout (5 maps,
// affine-only) — 4D's analogue of 3D's `sierpinskiTetrahedron()` base.
// -----------------------------------------------------------------------

describe("prepareSurface4 with a pure-fold final lens", () => {
  it("builds foldFinal (and no affine final) with the lens's kind, weight and affine part", () => {
    const final = boxfoldFinal4();
    const de = prepareSurface4(pentatope(), final);
    expect(de.final).toBeNull();
    expect(de.foldFinal).not.toBeNull();
    expect(de.foldFinal!.foldKind).toBe(SURFACE_FOLD_BOXFOLD);
    expect(de.foldFinal!.invW).toBeCloseTo(1 / 0.55, 12);
    expect(de.foldFinal!.absW).toBeCloseTo(0.55, 12);
    expect(de.foldFinal!.sigmaMin).toBeCloseTo(0.9, 12);
  });

  it("bounds the visible set: every plotted point of a lensed boxfold cloud sits inside visibleBoundingRadius", () => {
    const transforms = pentatope();
    const final = boxfoldFinal4();
    const de = prepareSurface4(transforms, final);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      20000,
      mulberry32(11),
      toTransform4(final),
    );
    let maxR = 0;
    for (let i = 0; i < cloud.count; i++) {
      const x = cloud.positions[i * 3];
      const y = cloud.positions[i * 3 + 1];
      const z = cloud.positions[i * 3 + 2];
      const w = cloud.w[i];
      const r = Math.sqrt(x * x + y * y + z * z + w * w);
      if (r > maxR) maxR = r;
    }
    expect(maxR).toBeLessThanOrEqual(de.visibleBoundingRadius);
  });

  it("bounds the visible set of a mandelbox lens the same way (the sqrt(r^2 + 4) bound)", () => {
    const transforms = pentatope();
    const final = mandelboxFinal4();
    const de = prepareSurface4(transforms, final);
    expect(de.foldFinal!.foldKind).toBe(SURFACE_FOLD_MANDELBOX);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      20000,
      mulberry32(11),
      toTransform4(final),
    );
    let maxR = 0;
    for (let i = 0; i < cloud.count; i++) {
      const x = cloud.positions[i * 3];
      const y = cloud.positions[i * 3 + 1];
      const z = cloud.positions[i * 3 + 2];
      const w = cloud.w[i];
      const r = Math.sqrt(x * x + y * y + z * z + w * w);
      if (r > maxR) maxR = r;
    }
    expect(maxR).toBeLessThanOrEqual(de.visibleBoundingRadius);
  });

  it("includes a lifted final post-affine in affine and fold visible bounds", () => {
    const transforms = pentatope();
    const post = {
      m: [1.5, 0, 0, 0, 0.75, 0, 0, 0, 0.5],
      t: [20, -4, 3] as [number, number, number],
    };
    for (const final of [
      map4({ id: 98, scale: [0.9, 0.9, 0.9], post }),
      { ...boxfoldFinal4(), post },
    ]) {
      const de = prepareSurface4(transforms, final);
      const cloud = runChaosGame4(
        transforms.map(toTransform4),
        20000,
        mulberry32(0x65),
        toTransform4(final),
      );
      let maxR = 0;
      for (let i = 0; i < cloud.count; i++) {
        maxR = Math.max(
          maxR,
          Math.hypot(
            cloud.positions[i * 3],
            cloud.positions[i * 3 + 1],
            cloud.positions[i * 3 + 2],
            cloud.w[i],
          ),
        );
      }
      expect(de.visibleBoundingRadius).toBeGreaterThan(20);
      expect(maxR).toBeLessThanOrEqual(de.visibleBoundingRadius);
    }
  });
});

describe("analyzeSurfaceSystem4 chaos rows", () => {
  it("admits a chi-carrying 4D document and builds reverse support", () => {
    const transforms = pentatope().map((t, i) =>
      i === 0 ? { ...t, chaos: [1, 0, 1, 1, 1] } : t,
    );
    const analysis = analyzeSurfaceSystem4(transforms);
    expect(analysis.status).toBe("eligible");
    expect(prepareSurface4(transforms).chaos).toBeDefined();
    expect(
      analyzeSurfaceSystem4(
        pentatope().map((t) => ({ ...t, chaos: [1, 1, 1, 1, 1] })),
      ).status,
    ).toBe("eligible");
  });
});

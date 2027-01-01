import type { Transform } from "../shape/types";
import {
  surfaceShadeDeWidth,
  SURFACE_SHADE_DE_FAN_LIMIT_WEBGL,
  surfaceDescentCostWeight,
  estimateDistanceRefined,
  estimateDistance,
} from "./surface-de";
import { buildSurfaceDE } from "./surface-de-build";
import { mandelboxKifs } from "../examples/presets-surface";
import { sierpinskiTetrahedron } from "../examples/presets-flakes";
import {
  pureBoxfoldPair,
  map,
  boxfoldFinal,
  nearestDistance,
} from "./surface-de.fixture";
import {
  SURFACE_FOLD_BEAM_WIDTH,
  type SurfaceDE,
  surfaceOriginVisibleRadius,
  type SurfaceDEMap,
} from "../bounds/surface-de-state";
import {
  prepareSurface,
  analyzeSurfaceSystem,
} from "../bounds/surface-de-prepare";
import { calibrateSurfaceNativeCarriers } from "../look/surface-pattern";
import { runChaosGame } from "../chaos/chaos-game";
import { mulberry32 } from "../shape/rng";
import { evaluateSurfaceNativeCarriers } from "./surface-de-carriers";
import type { Vec3 } from "../shape/vec";
import { composeAffine } from "../shape/affine";
import { presetTransforms } from "../examples/presets-catalog";
import { PRESET_SCHEDULES } from "../examples/presets-tables";
import {
  transformSigmas,
  transformSeparatedSigmas,
} from "../bounds/surface-de-transforms";

describe("surfaceShadeDeWidth", () => {
  const folds = (
    type: "boxfold" | "spherefold" | "mandelbox",
    count: number,
  ): Transform[] =>
    Array.from({ length: count }, (_, id) => ({
      id,
      position: [0.1 * id, 0, 0],
      rotation: [0, 0, 0],
      scale: [0.1, 0.1, 0.1],
      variations: [{ type, weight: 1 }],
    }));

  it("lights a sparse spherefold pair with four chains", () => {
    expect(surfaceShadeDeWidth(buildSurfaceDE(folds("spherefold", 2)))).toBe(4);
  });

  it("stays wide up to twelve mandelbox maps and narrows at the thirteenth", () => {
    expect(surfaceShadeDeWidth(buildSurfaceDE(folds("mandelbox", 12)))).toBe(4);
    expect(surfaceShadeDeWidth(buildSurfaceDE(folds("mandelbox", 13)))).toBe(1);
  });

  it("lights mandelboxKifs wide on compute and narrow on WebGL, where wide loses the context", () => {
    const de = buildSurfaceDE(mandelboxKifs());
    expect(surfaceShadeDeWidth(de)).toBe(4);
    expect(surfaceShadeDeWidth(de, SURFACE_SHADE_DE_FAN_LIMIT_WEBGL)).toBe(1);
  });

  it("counts the kaleidoscope's sectors, which sweep every map", () => {
    const base = folds("boxfold", 9);
    const at = (order: number) =>
      surfaceShadeDeWidth(buildSurfaceDE(base, null, { order, plane: "xz" }));
    expect(at(4)).toBe(4);
    expect(at(5)).toBe(1);
  });

  it("counts a fold lens's branches, which multiply every tap", () => {
    const base = folds("mandelbox", 2);
    const lens: Transform = { ...folds("boxfold", 1)[0], scale: [1, 1, 1] };
    expect(surfaceShadeDeWidth(buildSurfaceDE(base))).toBe(4);
    expect(surfaceShadeDeWidth(buildSurfaceDE(base, lens))).toBe(1);
  });
});

describe("surfaceDescentCostWeight", () => {
  // render-tier.ts's preview ladder consumes this number to pick a starting
  // rung before a fold session has a single measured frame; these are its
  // first direct pins, one per shape the formula treats specially.

  it("is exactly 1 for an affine-only system — the ladder's untouched baseline", () => {
    const de = buildSurfaceDE(sierpinskiTetrahedron());
    expect(surfaceDescentCostWeight(de)).toBe(1);
  });

  it("prices a pure-boxfold pair at the 27-branch mean times the frontier/ladder width ratio", () => {
    const de = buildSurfaceDE(pureBoxfoldPair());
    // Every map contributes 27 branches, so the mean is 27; the frontier
    // (SURFACE_FOLD_BEAM_WIDTH = 12) prices over the affine ladder's 4
    // slots: 27 * (12/4) = 81.
    const expected = 27 * (SURFACE_FOLD_BEAM_WIDTH / 4);
    expect(surfaceDescentCostWeight(de)).toBeCloseTo(expected, 9);
  });

  it("prices a pure-spherefold pair at the 3-branch mean times the width ratio", () => {
    // Inline fixture — no local spherefold pair exists in this file.
    // Mirrors scripts/harness-profiles.ts's foldSpherefoldPair: uniform
    // contraction-safe scales and weights whose composite Lipschitz bound
    // (|w| * 4 * sigma_max) clears CONTRACTION_LIMIT on both maps.
    const transforms: Transform[] = [
      map({
        scale: [0.24, 0.24, 0.24],
        variations: [{ type: "spherefold", weight: 0.9 }],
      }),
      map({
        id: 1,
        scale: [0.2, 0.2, 0.2],
        variations: [{ type: "spherefold", weight: 1.1 }],
      }),
    ];
    const de = buildSurfaceDE(transforms);
    // 3 * (12/4) = 9.
    const expected = 3 * (SURFACE_FOLD_BEAM_WIDTH / 4);
    expect(surfaceDescentCostWeight(de)).toBeCloseTo(expected, 9);
  });

  it("prices the shipped mandelboxKifs preset from its 8 mandelbox + 4 boxfold maps", () => {
    const de = buildSurfaceDE(mandelboxKifs());
    // 8 mandelbox corner maps (81 branches) + 4 boxfold binder maps (27
    // branches) over 12 maps total, times the width ratio:
    // ((8*81 + 4*27) / 12) * (12/4) = 189. Update this pin deliberately if
    // the preset's composition ever changes.
    const expected = ((8 * 81 + 4 * 27) / 12) * (SURFACE_FOLD_BEAM_WIDTH / 4);
    expect(surfaceDescentCostWeight(de)).toBeCloseTo(expected, 9);
  });

  it("counts a plain affine map as 1 branch in a mixed mean", () => {
    const transforms: Transform[] = [
      map({ variations: [{ type: "boxfold", weight: 1 }] }),
      map({ id: 1 }),
    ];
    const de = buildSurfaceDE(transforms);
    // (27 + 1) / 2 = 14, times the width ratio: 14 * (12/4) = 42.
    const expected = ((27 + 1) / 2) * (SURFACE_FOLD_BEAM_WIDTH / 4);
    expect(surfaceDescentCostWeight(de)).toBeCloseTo(expected, 9);
  });

  it("multiplies by branchCount/8 for a pure-boxfold FINAL lens", () => {
    const de = buildSurfaceDE(
      [map()],
      map({ id: 99, variations: [{ type: "boxfold", weight: 1 }] }),
    );
    // No fold maps in the base system, so the map-side weight stays 1; the
    // lens multiplies by 27/8 = 3.375.
    const expected = 27 / 8;
    expect(surfaceDescentCostWeight(de)).toBeCloseTo(expected, 9);
  });

  it("clamps a pure-spherefold FINAL lens's multiplier to 1 — max(1, 3/8)", () => {
    const de = buildSurfaceDE(
      [map()],
      map({ id: 99, variations: [{ type: "spherefold", weight: 1 }] }),
    );
    expect(surfaceDescentCostWeight(de)).toBe(1);
  });

  it("multiplies the maps' fold cost by the lens's cost when a system has both", () => {
    const de = buildSurfaceDE(
      pureBoxfoldPair(),
      map({ id: 99, variations: [{ type: "boxfold", weight: 1 }] }),
    );
    const expected = 27 * (SURFACE_FOLD_BEAM_WIDTH / 4) * (27 / 8);
    expect(surfaceDescentCostWeight(de)).toBeCloseTo(expected, 9);
  });

  it("returns 1 for an empty maps array — guards the mean's 0/0 against NaN", () => {
    expect(surfaceDescentCostWeight({ maps: [] } as unknown as SurfaceDE)).toBe(
      1,
    );
  });
});

describe("buildSurfaceDE", () => {
  it("hands on the prepared system as it is and adds the pattern calibration", () => {
    const { probe, ...prepared } = prepareSurface(sierpinskiTetrahedron());
    const { patternCalibration, ...de } = buildSurfaceDE(
      sierpinskiTetrahedron(),
    );
    expect(probe.count).toBeGreaterThan(0);
    expect(de).toEqual(prepared);
    expect(patternCalibration).not.toEqual(calibrateSurfaceNativeCarriers([]));
  });

  it("leaves the patterns uncalibrated for a scene without any", () => {
    const de = buildSurfaceDE(sierpinskiTetrahedron(), null, undefined, {
      patternless: true,
    });
    expect(de.patternCalibration).toEqual(calibrateSurfaceNativeCarriers([]));
  });
});

describe("SurfaceDE native-carrier calibration", () => {
  const baseSystems = (): Transform[][] => [
    sierpinskiTetrahedron(),
    pureBoxfoldPair(),
  ];

  it("produces finite affine and fold carrier data with exact repeated-build calibration", () => {
    for (const transforms of baseSystems()) {
      const first = buildSurfaceDE(transforms);
      const second = buildSurfaceDE(transforms);
      expect(second.patternCalibration).toEqual(first.patternCalibration);
      expect(
        Object.values(first.patternCalibration).every(Number.isFinite),
      ).toBe(true);
      expect(first.patternCalibration.ringsInvSpan).toBeGreaterThanOrEqual(0);
      expect(first.patternCalibration.sheetsInvSpan).toBeGreaterThanOrEqual(0);

      const raw = runChaosGame(transforms, 64, mulberry32(0xc411b));
      const offset = (raw.count - 1) * 3;
      const carriers = evaluateSurfaceNativeCarriers(first, [
        raw.positions[offset],
        raw.positions[offset + 1],
        raw.positions[offset + 2],
      ]);
      expect(Number.isFinite(carriers.rings)).toBe(true);
      expect(Number.isFinite(carriers.sheets)).toBe(true);
      expect(carriers.rings).toBeGreaterThanOrEqual(0);
      expect(carriers.rings).toBeLessThanOrEqual(1);
      expect(carriers.sheets).toBeGreaterThanOrEqual(0);
      expect(carriers.sheets).toBeLessThanOrEqual(1);
    }
  });

  it("is exactly invariant under affine and pure-fold final lenses", () => {
    const affineFinal: Transform = {
      id: 98,
      position: [0.3, -0.2, 0.1],
      rotation: [0.4, 0.2, -0.3],
      scale: [0.8, 0.8, 0.8],
    };
    for (const transforms of baseSystems()) {
      const raw = buildSurfaceDE(transforms);
      const affineLens = buildSurfaceDE(transforms, affineFinal);
      const foldLens = buildSurfaceDE(transforms, boxfoldFinal());
      expect(affineLens.patternCalibration).toEqual(raw.patternCalibration);
      expect(foldLens.patternCalibration).toEqual(raw.patternCalibration);
    }
  });
});

// -----------------------------------------------------------------------
// PROBE-FIT CENTERED BOUNDING BALL. Shipped presets are authored
// near the origin, so the origin ball wins the build's tightness
// comparison on every one of them and the centered path never runs there
// (measured: every beam-harness system keeps its historical R). These
// tests exist to exercise the centered path deliberately — off-center
// systems (Surprise-Me rolls translate freely) are where it pays.
// -----------------------------------------------------------------------
describe("probe-fit centered bounding ball", () => {
  /** Translate an IFS so its attractor moves by exactly `d`: the map
   * x -> M(x − d) + t + d has translation t + d − M·d and the same linear
   * part, and its attractor is the original's shifted by `d`. */
  function translated(transforms: Transform[], d: Vec3): Transform[] {
    return transforms.map((t): Transform => {
      const m = composeAffine(t).m;
      const md: Vec3 = [
        m[0] * d[0] + m[1] * d[1] + m[2] * d[2],
        m[3] * d[0] + m[4] * d[1] + m[5] * d[2],
        m[6] * d[0] + m[7] * d[1] + m[8] * d[2],
      ];
      return {
        ...t,
        position: [
          (t.position?.[0] ?? 0) + d[0] - md[0],
          (t.position?.[1] ?? 0) + d[1] - md[1],
          (t.position?.[2] ?? 0) + d[2] - md[2],
        ],
      };
    });
  }

  it("keeps a far-translated system's ball tight instead of inflating it to reach the origin", () => {
    const d: Vec3 = [5, -3, 4];
    const de = buildSurfaceDE(sierpinskiTetrahedron());
    const shifted = buildSurfaceDE(translated(sierpinskiTetrahedron(), d));
    // The origin ball would need radius ~|d| + R (~8.8); the fit stays at
    // the attractor's own size and sits on the shifted attractor.
    expect(shifted.boundingRadius).toBeLessThan(Math.hypot(...d));
    expect(shifted.boundingRadius).toBeLessThan(de.boundingRadius * 1.35);
    const centerOffset = Math.hypot(
      shifted.boundCenter[0] - d[0],
      shifted.boundCenter[1] - d[1],
      shifted.boundCenter[2] - d[2],
    );
    expect(centerOffset).toBeLessThan(shifted.boundingRadius);
  });

  it("certifies no enclosure unless the build asks for one", () => {
    const transforms = presetTransforms("menger");
    const plain = buildSurfaceDE(transforms);
    const { enclosure, ...rest } = buildSurfaceDE(
      transforms,
      null,
      { order: 1, plane: "xz" },
      { enclosureCenter: [0.2, -0.1, 0.3] },
    );

    expect(plain.enclosure).toBeUndefined();
    expect(enclosure).toBeDefined();
    // Asking adds the field and changes nothing else.
    expect(rest).toEqual(plain);
  });

  it("certifies the raw attractor about the centre it is asked for", () => {
    // A centre the build did not choose, near an attractor the fit wins
    // on, checked against a sample from another seed than the build's probe.
    const transforms = translated(sierpinskiTetrahedron(), [5, -3, 4]);
    const center: Vec3 = [4.6, -2.5, 4.4];
    const de = buildSurfaceDE(
      transforms,
      null,
      { order: 1, plane: "xz" },
      { enclosureCenter: center },
    );
    const cloud = runChaosGame(transforms, 24_000, mulberry32(777), null, {
      order: 1,
      plane: "xz",
    });
    let farthest = 0;
    for (let i = 0; i < cloud.count; i++) {
      farthest = Math.max(
        farthest,
        Math.hypot(
          cloud.positions[i * 3] - center[0],
          cloud.positions[i * 3 + 1] - center[1],
          cloud.positions[i * 3 + 2] - center[2],
        ),
      );
    }

    expect(de.enclosure?.center).toEqual(center);
    expect(farthest).toBeLessThanOrEqual(de.enclosure?.radius ?? 0);
  });

  it("matches the origin bound about the origin when the origin ball wins", () => {
    const transforms = presetTransforms("menger");
    const de = buildSurfaceDE(
      transforms,
      null,
      { order: 1, plane: "xz" },
      { enclosureCenter: [0, 0, 0] },
    );

    expect(de.boundCenter).toEqual([0, 0, 0]);
    // The same probe and pad; only the probe's float32 storage differs.
    expect(de.enclosure?.radius).toBeCloseTo(de.boundingRadius, 6);
  });

  it("is no looser than a fitted bound about the fit's own centre", () => {
    const transforms = translated(sierpinskiTetrahedron(), [5, -3, 4]);
    const { boundCenter } = buildSurfaceDE(transforms);
    const de = buildSurfaceDE(
      transforms,
      null,
      { order: 1, plane: "xz" },
      { enclosureCenter: boundCenter },
    );

    expect(Math.hypot(...boundCenter)).toBeGreaterThan(0);
    expect(de.enclosure?.radius).toBeLessThanOrEqual(de.boundingRadius + 1e-12);
  });

  it("certifies a schedule's level-0 set, the set its bound encloses", () => {
    const schedule = PRESET_SCHEDULES.spongeOfFerns;
    if (!schedule) throw new Error("the spongeOfFerns schedule is missing");
    const transforms = presetTransforms("spongeOfFerns");
    const hybrid = schedule();
    const center: Vec3 = [0.1, -0.2, 0.15];
    const de = buildSurfaceDE(
      transforms,
      null,
      { order: 1, plane: "xz" },
      { schedule: hybrid, enclosureCenter: center },
    );
    // Another seed than the build's level-0 probe, through the same schedule.
    const cloud = runChaosGame(
      transforms,
      24_000,
      mulberry32(777),
      null,
      { order: 1, plane: "xz" },
      undefined,
      { transforms: hybrid.transforms, depth: de.schedule?.depth ?? 0 },
    );
    let farthest = 0;
    for (let i = 0; i < cloud.count; i++) {
      farthest = Math.max(
        farthest,
        Math.hypot(
          cloud.positions[i * 3] - center[0],
          cloud.positions[i * 3 + 1] - center[1],
          cloud.positions[i * 3 + 2] - center[2],
        ),
      );
    }

    expect(de.schedule?.depth).toBeGreaterThan(0);
    expect(farthest).toBeLessThanOrEqual(de.enclosure?.radius ?? 0);
  });

  it("restores a plain off-origin ball's center offset in its certified origin-visible radius", () => {
    const d: Vec3 = [5, -3, 4];
    const shiftedTransforms = translated(sierpinskiTetrahedron(), d);
    const shifted = buildSurfaceDE(shiftedTransforms);
    const expected =
      Math.hypot(
        shifted.boundCenter[0],
        shifted.boundCenter[1],
        shifted.boundCenter[2],
      ) + shifted.boundingRadius;

    expect(Math.hypot(...shifted.boundCenter)).toBeGreaterThan(0);
    expect(surfaceOriginVisibleRadius(shifted)).toBeCloseTo(expected, 12);
    expect(shifted.visibleBoundingRadius).toBeCloseTo(expected, 12);
  });

  it("uses the already-origin-visible radius of affine and fold final lenses", () => {
    const shiftedTransforms = translated(sierpinskiTetrahedron(), [5, -3, 4]);
    const affine = buildSurfaceDE(
      shiftedTransforms,
      map({
        id: 90,
        position: [1, -2, 0.5],
        scale: [0.8, 0.8, 0.8],
      }),
    );
    const fold = buildSurfaceDE(
      shiftedTransforms,
      map({
        id: 91,
        position: [0, 0, 0],
        scale: [1, 1, 1],
        variations: [{ type: "boxfold", weight: 1 }],
      }),
    );

    expect(affine.final).not.toBeNull();
    expect(surfaceOriginVisibleRadius(affine)).toBe(
      affine.visibleBoundingRadius,
    );
    expect(fold.foldFinal).not.toBeNull();
    expect(surfaceOriginVisibleRadius(fold)).toBe(fold.visibleBoundingRadius);
  });

  it("keeps a far-translated system's estimates valid and un-degraded by |d|", () => {
    const d: Vec3 = [5, -3, 4];
    const de = buildSurfaceDE(sierpinskiTetrahedron());
    const shiftedTransforms = translated(sierpinskiTetrahedron(), d);
    const shifted = buildSurfaceDE(shiftedTransforms);
    const cloud = runChaosGame(shiftedTransforms, 20000, mulberry32(1235));
    const rng = mulberry32(1234);
    const R = de.boundingRadius;
    for (let i = 0; i < 60; i++) {
      const p: Vec3 = [
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
      ];
      const q: Vec3 = [p[0] + d[0], p[1] + d[1], p[2] + d[2]];
      const a = estimateDistanceRefined(de, p);
      const b = estimateDistanceRefined(shifted, q);
      // Still a lower bound at the translated query...
      expect(b).toBeLessThanOrEqual(nearestDistance(cloud, q) + 1e-6);
      // ...and within the two BALLS' own shape difference of the
      // original's estimate — Ritter's few-percent radius slack plus the
      // fitted center's offset, measured ~0.18R worst here. The origin
      // ball would have degraded these estimates by |d|-scale slack
      // (whole units at |d| ~ 7), which this band cleanly excludes.
      expect(b).toBeGreaterThan(a - 0.25 * R);
    }
  });

  it("keeps descendFold a valid lower bound under a hand-centered ball", () => {
    // No shipped fold system picks a fitted center (fold attractors hug
    // the origin), so exercise the fold body's centered arithmetic
    // directly: any ball enclosing ball(0, R) is a valid bound ball, so
    // shifting the center by c and growing the radius by |c| must keep
    // every estimate a lower bound. The stage-2 skip data is rebuilt for
    // the new center exactly as buildSurfaceDE derives it.
    const transforms = pureBoxfoldPair();
    const de = buildSurfaceDE(transforms);
    const c: Vec3 = [0.11, -0.07, 0.09];
    const grown = de.boundingRadius + Math.hypot(...c);
    const maps = de.maps.map((m): SurfaceDEMap => {
      const tpx = m.invT[0] - c[0];
      const tpy = m.invT[1] - c[1];
      const tpz = m.invT[2] - c[2];
      const tn = Math.hypot(tpx, tpy, tpz);
      return {
        ...m,
        invTNorm: tn,
        bnbDir:
          tn > 0
            ? [
                (m.invM[0] * tpx + m.invM[3] * tpy + m.invM[6] * tpz) / tn,
                (m.invM[1] * tpx + m.invM[4] * tpy + m.invM[7] * tpz) / tn,
                (m.invM[2] * tpx + m.invM[5] * tpy + m.invM[8] * tpz) / tn,
              ]
            : [0, 0, 0],
      };
    });
    const centered: SurfaceDE = {
      ...de,
      maps,
      boundCenter: c,
      boundingRadius: grown,
      escapeRadius: 2 * grown,
    };
    const cloud = runChaosGame(transforms, 20000, mulberry32(55));
    const rng = mulberry32(56);
    for (let i = 0; i < 150; i++) {
      const base = Math.floor(rng() * cloud.count) * 3;
      const p: Vec3 = [
        cloud.positions[base] + (rng() - 0.5) * 0.3,
        cloud.positions[base + 1] + (rng() - 0.5) * 0.3,
        cloud.positions[base + 2] + (rng() - 0.5) * 0.3,
      ];
      const nearest = nearestDistance(cloud, p);
      expect(estimateDistance(centered, p)).toBeLessThanOrEqual(nearest + 1e-6);
      expect(estimateDistanceRefined(centered, p)).toBeLessThanOrEqual(
        nearest + 1e-6,
      );
    }
  });
});

// -----------------------------------------------------------------------
// FOOTPRINT-CAPPED DESCENT DEPTH. The marcher's per-step cone
// footprint (eps·t) caps how deep a descent can usefully resolve: a chain
// at depth d tracks a piece of diameter <= 2R·slowestSigma^d, so depth
// past ceil(log(f/2R)/log(slowestSigma)) resolves sub-footprint detail.
// The cap is VALID at any depth (cap terminals are certified bounds for
// their pieces); what it trades is resolution — bounded by the footprint
// itself, which is the `previewMaxDepth` argument made per-query.
// -----------------------------------------------------------------------
describe("footprint-capped descent depth", () => {
  /** The doubleRotation 3D mirror (sigma 0.93 — maxDepth 127, the
   * profile the solid-ball artifact was measured on; its slow
   * map's fixed point is the origin). */
  function slowProfile(): Transform[] {
    return [
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0.55],
        scale: [0.93, 0.93, 0.93],
        weight: 6,
      },
      {
        id: 1,
        position: [0.85, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.22, 0.22, 0.22],
        weight: 1,
      },
    ];
  }

  it("is bit-identical to the frame-wide descent at footprint 0 (and NaN)", () => {
    const de = buildSurfaceDE(slowProfile());
    const rng = mulberry32(31);
    for (let i = 0; i < 40; i++) {
      const p: Vec3 = [rng() * 2 - 1, rng() * 2 - 1, rng() * 2 - 1];
      expect(
        Object.is(estimateDistance(de, p), estimateDistance(de, p, 0, 0)),
      ).toBe(true);
      expect(
        Object.is(
          estimateDistanceRefined(de, p),
          estimateDistanceRefined(de, p, 0, Number.NaN),
        ),
      ).toBe(true);
    }
  });

  it("stays a valid lower bound at every footprint, on affine and fold systems alike", () => {
    for (const transforms of [sierpinskiTetrahedron(), pureBoxfoldPair()]) {
      const de = buildSurfaceDE(transforms);
      const cloud = runChaosGame(transforms, 20000, mulberry32(91));
      const rng = mulberry32(92);
      const R = de.boundingRadius;
      for (const f of [R / 10, R / 100, R / 1000]) {
        for (let i = 0; i < 40; i++) {
          const base = Math.floor(rng() * cloud.count) * 3;
          const p: Vec3 = [
            cloud.positions[base] + (rng() - 0.5) * 0.3,
            cloud.positions[base + 1] + (rng() - 0.5) * 0.3,
            cloud.positions[base + 2] + (rng() - 0.5) * 0.3,
          ];
          const nearest = nearestDistance(cloud, p);
          expect(estimateDistance(de, p, 0, f)).toBeLessThanOrEqual(
            nearest + 1e-6,
          );
          expect(estimateDistanceRefined(de, p, 0, f)).toBeLessThanOrEqual(
            nearest + 1e-6,
          );
        }
      }
    }
  });

  it("bounds any fabricated reading by the footprint itself", () => {
    // The resolution trade's whole envelope: a capped in-sphere terminal
    // is scale·(r − R) with scale <= footprint/2R by the cap's sizing, so
    // no capped estimate can sit below -footprint — the fabricated
    // surface, where one exists, is sub-footprint by construction.
    const de = buildSurfaceDE(slowProfile());
    const R = de.boundingRadius;
    const rng = mulberry32(93);
    for (const f of [R / 20, R / 200, R / 2000]) {
      for (let i = 0; i < 60; i++) {
        const p: Vec3 = [
          (rng() - 0.5) * 2.4 * R,
          (rng() - 0.5) * 2.4 * R,
          (rng() - 0.5) * 2.4 * R,
        ];
        expect(estimateDistance(de, p, 0, f)).toBeGreaterThanOrEqual(-f);
        expect(estimateDistanceRefined(de, p, 0, f)).toBeGreaterThanOrEqual(-f);
      }
    }
  });

  it("does not regrow the solid-ball artifact at a realistic pixel footprint", () => {
    // The record: at frame-wide cap 48 this profile read
    // est = |p| − 0.047 along a ray into the slow map's fixed point (the
    // origin) — a fat fabricated ball, ~5% of R. With the footprint form
    // at a full-tier pixel scale (f = 1e-3·R) the cap sizes itself to
    // ~105 levels and the fabricated band shrinks under f: probes well
    // clear of the attractor (nearest >= 0.02R, 20x the footprint) must
    // still read a no-hit-at-this-resolution estimate.
    const transforms = slowProfile();
    const de = buildSurfaceDE(transforms);
    const cloud = runChaosGame(transforms, 20000, mulberry32(94));
    const R = de.boundingRadius;
    const f = 1e-3 * R;
    let checked = 0;
    for (let i = 0; i < 400; i++) {
      // March-like samples along rays toward the origin from outside.
      const theta = (i / 400) * Math.PI * 2;
      const t = 0.02 + (0.18 * ((i * 7) % 400)) / 400;
      const p: Vec3 = [
        Math.cos(theta) * t * R,
        Math.sin(theta) * t * R,
        (((i * 13) % 400) / 400 - 0.5) * 0.2 * R,
      ];
      const nearest = nearestDistance(cloud, p);
      if (nearest < 0.02 * R) continue;
      checked++;
      expect(estimateDistance(de, p, 0, f)).toBeGreaterThan(f);
      expect(estimateDistanceRefined(de, p, 0, f)).toBeGreaterThan(f);
    }
    expect(checked).toBeGreaterThan(60);
  });

  it("actually engages: a coarse footprint coarsens some estimate", () => {
    const de = buildSurfaceDE(slowProfile());
    const R = de.boundingRadius;
    const rng = mulberry32(95);
    let differing = 0;
    for (let i = 0; i < 60; i++) {
      const p: Vec3 = [
        (rng() - 0.5) * 1.6 * R,
        (rng() - 0.5) * 1.6 * R,
        (rng() - 0.5) * 1.6 * R,
      ];
      if (
        !Object.is(estimateDistance(de, p), estimateDistance(de, p, 0, R / 2))
      ) {
        differing++;
      }
    }
    expect(differing).toBeGreaterThan(0);
  });
});

describe("transformSigmas with a post-affine", () => {
  it("prices the composite linear map once a post exists (the fast path is invalid)", () => {
    const t = map({ post: { m: [2, 0, 0, 0, 2, 0, 0, 0, 2], t: [0, 0, 0] } });
    // Composite = 2 · diag(0.5) = 1 on every axis.
    const s = transformSigmas(t);
    expect(s.min).toBeCloseTo(1, 12);
    expect(s.max).toBeCloseTo(1, 12);
  });
  it("an identity post prices exactly as absence", () => {
    const bare = transformSigmas(map());
    const withIdentity = transformSigmas(
      map({ post: { m: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] } }),
    );
    expect(withIdentity).toEqual(bare);
  });

  it("keeps base and post singular factors separated around a nonlinear fold", () => {
    const t = map({
      scale: [0.1, 0.8, 0.8],
      variations: [{ type: "boxfold", weight: 0.2 }],
      post: { m: [8, 0, 0, 0, 0.125, 0, 0, 0, 0.125], t: [0, 0, 0] },
    });
    // P*A happens to contract on every axis, but P and A sit on opposite
    // sides of the nonlinear fold and their anisotropy cannot cancel.
    expect(transformSigmas(t).max).toBeCloseTo(0.8, 12);
    expect(transformSeparatedSigmas(t).min).toBeCloseTo(0.0125, 12);
    expect(transformSeparatedSigmas(t).max).toBeCloseTo(6.4, 12);
    const analysis = analyzeSurfaceSystem([t]);
    expect(analysis.sigmas[0].min).toBeCloseTo(0.0125, 12);
    expect(analysis.sigmas[0].max).toBeCloseTo(6.4, 12);
    expect(analysis.reasons).toContain("map 1 does not contract");
  });

  it("records the post factor separately from the already-complete fold/core factor", () => {
    const t = map({
      scale: [0.1, 0.8, 0.8],
      variations: [{ type: "boxfold", weight: 0.2 }],
      post: { m: [0.5, 0, 0, 0, 0.125, 0, 0, 0, 0.125], t: [0, 0, 0] },
    });
    const built = buildSurfaceDE([t]).maps[0];
    expect(built.postSigmaMin).toBeCloseTo(0.125, 12);
    expect(built.sigmaMin).toBeCloseTo(0.0125, 12);
    expect(built.foldSigma).toBeCloseTo(0.2 * 0.0125, 12);
    expect(
      buildSurfaceDE([{ ...t, post: undefined }]).maps[0].postSigmaMin,
    ).toBe(1);
  });

  it("prices a contracting post on fold-map and fold-lens region floors in both value paths", () => {
    const post = {
      m: [0.25, 0, 0, 0, 0.25, 0, 0, 0, 0.25],
      t: [0, 0, 0] as Vec3,
    };
    const foldMap = map({
      scale: [0.2, 0.2, 0.2],
      variations: [{ type: "mandelbox", weight: 0.2 }],
      post,
    });
    const companion = map({
      id: 1,
      position: [-0.35, 0.2, -0.1],
      scale: [0.2, 0.2, 0.2],
      variations: [{ type: "mandelbox", weight: 0.2 }],
    });
    const mapDE = buildSurfaceDE([foldMap, companion]);
    mapDE.maxDepth = 4;
    const oldMapDE: SurfaceDE = {
      ...mapDE,
      maps: mapDE.maps.map((slot) => ({ ...slot, postSigmaMin: 1 })),
    };
    const lensDE = buildSurfaceDE(sierpinskiTetrahedron(), {
      ...boxfoldFinal(),
      post,
    });
    lensDE.maxDepth = 4;
    const oldLensDE: SurfaceDE = {
      ...lensDE,
      foldFinal: { ...lensDE.foldFinal!, postSigmaMin: 1 },
    };
    let mapStrict = 0;
    let lensStrict = 0;
    let carrierStrict = 0;
    for (let xi = -3; xi <= 3; xi++) {
      for (let yi = -3; yi <= 3; yi++) {
        for (let zi = -3; zi <= 3; zi++) {
          const p: Vec3 = [xi * 0.19, yi * 0.19, zi * 0.19];
          for (const estimate of [estimateDistance, estimateDistanceRefined]) {
            const mapNow = estimate(mapDE, p);
            const mapOld = estimate(oldMapDE, p);
            expect(mapNow).toBeLessThanOrEqual(mapOld + 1e-12);
            if (mapNow < mapOld - 1e-9) mapStrict++;
            const lensNow = estimate(lensDE, p);
            const lensOld = estimate(oldLensDE, p);
            expect(lensNow).toBeLessThanOrEqual(lensOld + 1e-12);
            if (lensNow < lensOld - 1e-9) lensStrict++;
          }
          const carrierNow = evaluateSurfaceNativeCarriers(mapDE, p);
          const carrierOld = evaluateSurfaceNativeCarriers(oldMapDE, p);
          if (
            Math.abs(carrierNow.rings - carrierOld.rings) > 1e-9 ||
            Math.abs(carrierNow.sheets - carrierOld.sheets) > 1e-9
          ) {
            carrierStrict++;
          }
        }
      }
    }
    expect(mapStrict).toBeGreaterThan(0);
    expect(lensStrict).toBeGreaterThan(0);
    expect(carrierStrict).toBeGreaterThan(0);
  });
});

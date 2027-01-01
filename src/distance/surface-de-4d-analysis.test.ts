import type { Transform4, Transform } from "../shape/types";
import {
  transformSigmas4,
  singularValues4,
  transformSeparatedSigmas4,
} from "../bounds/surface-de-transforms-4d";
import { composeAffine4, toTransform4 } from "../shape/affine4";
import {
  map4,
  boxfoldFinal4,
  pureBoxfoldPair4,
  pureSpherefoldPair4,
  pureMandelboxPair4,
  mandelboxFinal4,
  spherefoldFinal4,
} from "./surface-de-4d.fixture";
import {
  analyzeSurfaceSystem4,
  prepareSurface4,
} from "../bounds/surface-de-prepare-4d";
import { buildSurfaceDE4 } from "./surface-de-build-4d";
import type { SurfaceDE4 } from "../bounds/surface-de-state-4d";
import { pentatope } from "../examples/presets-flakes";
import type { Vec4 } from "../shape/vec";
import {
  estimateDistance4,
  estimateDistance4Refined,
  surfaceShadeDeWidth4,
  radiusBandInvRange,
  slabExact4,
  slabSupported4,
} from "./surface-de-4d";
import { surfaceNativeCarriers4 } from "./surface-de-carriers-4d";
import { calibrateSurfaceNativeCarriers } from "../look/surface-pattern";
import { mandelboxKifs } from "../examples/presets-surface";
import { foldBranchCount4, deHasFolds4 } from "./surface-de-query-4d";
import {
  SURFACE_FOLD_NONE,
  SURFACE_FOLD_BOXFOLD,
  SURFACE_FOLD_SPHEREFOLD,
  SURFACE_FOLD_MANDELBOX,
} from "../bounds/surface-de-state";

describe("transformSigmas4", () => {
  it("returns exact scale extremes when unsheared, ignoring rotation", () => {
    const t: Transform4 = {
      position: [0, 0, 0, 0],
      scale: [0.3, 0.7, 0.5, 0.4],
      rotation: { xy: 0.3, zw: -0.6 },
    };
    expect(transformSigmas4(t)).toEqual({ min: 0.3, max: 0.7 });
  });

  it("matches singularValues4(composeAffine4(t).m) when sheared", () => {
    const t: Transform4 = {
      position: [0, 0, 0, 0],
      scale: [0.5, 0.5, 0.5, 0.5],
      shear: { xy: 0.3, zw: 0.2 },
    };
    const expected = singularValues4(composeAffine4(t).m);
    expect(transformSigmas4(t)).toEqual(expected);
  });

  it("keeps lifted base and post factors separated around a nonlinear fold", () => {
    const t = map4({
      scale: [0.1, 0.8, 0.8],
      variations: [{ type: "boxfold", weight: 0.2 }],
      post: { m: [8, 0, 0, 0, 0.125, 0, 0, 0, 0.125], t: [0, 0, 0] },
    });
    const lifted = toTransform4(t);
    expect(transformSigmas4(lifted).max).toBeCloseTo(0.8, 12);
    expect(transformSeparatedSigmas4(lifted).max).toBeCloseTo(6.4, 12);
    const analysis = analyzeSurfaceSystem4([t]);
    expect(analysis.sigmas[0].max).toBeCloseTo(6.4, 12);
    expect(analysis.reasons).toContain("map 1 does not contract");
  });

  it("records lifted post sigma separately from the complete fold/core factor", () => {
    const t = map4({
      scale: [0.1, 0.8, 0.8],
      variations: [{ type: "boxfold", weight: 0.2 }],
      post: { m: [0.5, 0, 0, 0, 0.125, 0, 0, 0, 0.125], t: [0, 0, 0] },
    });
    const built = buildSurfaceDE4([t]).maps[0];
    expect(built.postSigmaMin).toBeCloseTo(0.125, 12);
    expect(built.sigmaMin).toBeCloseTo(0.0125, 12);
    expect(built.foldSigma).toBeCloseTo(0.2 * 0.0125, 12);
    expect(
      buildSurfaceDE4([{ ...t, post: undefined }]).maps[0].postSigmaMin,
    ).toBe(1);
  });

  it("prices a contracting post on 4D fold-map and fold-lens region floors in both value paths", () => {
    const post = {
      m: [0.25, 0, 0, 0, 0.25, 0, 0, 0, 0.25],
      t: [0, 0, 0] as [number, number, number],
    };
    const foldMap = map4({
      scale: [0.2, 0.2, 0.2],
      variations: [{ type: "mandelbox", weight: 0.2 }],
      post,
    });
    const companion = map4({
      id: 1,
      position: [-0.35, 0.2, -0.1],
      scale: [0.2, 0.2, 0.2],
      variations: [{ type: "mandelbox", weight: 0.2 }],
    });
    const mapDE = buildSurfaceDE4([foldMap, companion]);
    mapDE.maxDepth = 3;
    const oldMapDE: SurfaceDE4 = {
      ...mapDE,
      maps: mapDE.maps.map((slot) => ({ ...slot, postSigmaMin: 1 })),
    };
    const lensDE = buildSurfaceDE4(pentatope(), {
      ...boxfoldFinal4(),
      post,
    });
    lensDE.maxDepth = 3;
    const oldLensDE: SurfaceDE4 = {
      ...lensDE,
      foldFinal: { ...lensDE.foldFinal!, postSigmaMin: 1 },
    };
    let mapStrict = 0;
    let lensStrict = 0;
    let carrierStrict = 0;
    for (let xi = -2; xi <= 2; xi++) {
      for (let yi = -2; yi <= 2; yi++) {
        for (let zi = -2; zi <= 2; zi++) {
          for (let wi = -2; wi <= 2; wi++) {
            const p: Vec4 = [xi * 0.19, yi * 0.19, zi * 0.19, wi * 0.19];
            for (const estimate of [
              estimateDistance4,
              estimateDistance4Refined,
            ]) {
              const mapNow = estimate(mapDE, p);
              const mapOld = estimate(oldMapDE, p);
              expect(mapNow).toBeLessThanOrEqual(mapOld + 1e-12);
              if (mapNow < mapOld - 1e-9) mapStrict++;
              const lensNow = estimate(lensDE, p);
              const lensOld = estimate(oldLensDE, p);
              expect(lensNow).toBeLessThanOrEqual(lensOld + 1e-12);
              if (lensNow < lensOld - 1e-9) lensStrict++;
            }
            const carrierNow = surfaceNativeCarriers4(mapDE, p);
            const carrierOld = surfaceNativeCarriers4(oldMapDE, p);
            if (
              Math.abs(carrierNow.rings - carrierOld.rings) > 1e-9 ||
              Math.abs(carrierNow.sheets - carrierOld.sheets) > 1e-9
            ) {
              carrierStrict++;
            }
          }
        }
      }
    }
    expect(mapStrict).toBeGreaterThan(0);
    expect(lensStrict).toBeGreaterThan(0);
    expect(carrierStrict).toBeGreaterThan(0);
  });
});

describe("surfaceShadeDeWidth4", () => {
  const folds = (type: "boxfold" | "spherefold", count: number): Transform[] =>
    Array.from({ length: count }, (_, id) => ({
      id,
      position: [0.1 * id, 0, 0],
      rotation: [0, 0, 0],
      scale: [0.1, 0.1, 0.1],
      variations: [{ type, weight: 1 }],
      w: { rotation: { xw: 0.3 } },
    }));

  it("lights a sparse spherefold pair with four chains", () => {
    expect(surfaceShadeDeWidth4(buildSurfaceDE4(folds("spherefold", 2)))).toBe(
      4,
    );
  });

  it("counts the kaleidoscope's sectors", () => {
    const at = (order: number) =>
      surfaceShadeDeWidth4(
        buildSurfaceDE4(folds("boxfold", 3), null, { order, plane: "xz" }),
      );
    expect(at(4)).toBe(4);
    expect(at(5)).toBe(1);
  });

  it("counts the 4D fan: twelve 81-branch box folds are wide, a thirteenth narrows", () => {
    expect(surfaceShadeDeWidth4(buildSurfaceDE4(folds("boxfold", 12)))).toBe(4);
    expect(surfaceShadeDeWidth4(buildSurfaceDE4(folds("boxfold", 13)))).toBe(1);
  });
});

describe("buildSurfaceDE4", () => {
  it("hands on the prepared system as it is and adds the pattern calibration", () => {
    const { probe, ...prepared } = prepareSurface4(pentatope());
    const { patternCalibration, ...de } = buildSurfaceDE4(pentatope());
    expect(probe.count).toBeGreaterThan(0);
    expect(de).toEqual(prepared);
    expect(patternCalibration).not.toEqual(calibrateSurfaceNativeCarriers([]));
  });

  it("leaves the patterns uncalibrated for a scene without any", () => {
    const de = buildSurfaceDE4(pentatope(), null, undefined, {
      patternless: true,
    });
    expect(de.patternCalibration).toEqual(calibrateSurfaceNativeCarriers([]));
  });
});

describe("SurfaceDE4 native-pattern calibration", () => {
  function expectFiniteUnitCarriers(
    carriers: ReturnType<typeof surfaceNativeCarriers4>,
  ): void {
    expect(Number.isFinite(carriers.rings)).toBe(true);
    expect(Number.isFinite(carriers.sheets)).toBe(true);
    expect(carriers.rings).toBeGreaterThanOrEqual(0);
    expect(carriers.rings).toBeLessThanOrEqual(1);
    expect(carriers.sheets).toBeGreaterThanOrEqual(0);
    expect(carriers.sheets).toBeLessThanOrEqual(1);
  }

  function expectFiniteCalibration(de: SurfaceDE4): void {
    const calibration = de.patternCalibration;
    expect(Number.isFinite(calibration.ringsLow)).toBe(true);
    expect(Number.isFinite(calibration.ringsInvSpan)).toBe(true);
    expect(Number.isFinite(calibration.sheetsLow)).toBe(true);
    expect(Number.isFinite(calibration.sheetsInvSpan)).toBe(true);
    expect(calibration.ringsLow).toBeGreaterThanOrEqual(0);
    expect(calibration.ringsLow).toBeLessThanOrEqual(1);
    expect(calibration.sheetsLow).toBeGreaterThanOrEqual(0);
    expect(calibration.sheetsLow).toBeLessThanOrEqual(1);
    expect(calibration.ringsInvSpan).toBeGreaterThanOrEqual(0);
    expect(calibration.sheetsInvSpan).toBeGreaterThanOrEqual(0);
  }

  it("produces finite affine4 and fold4 carriers plus compact calibration", () => {
    const affine = buildSurfaceDE4(pentatope());
    const fold = buildSurfaceDE4(pureBoxfoldPair4());

    expectFiniteUnitCarriers(
      surfaceNativeCarriers4(affine, [0.1, -0.2, 0.3, 0.4]),
    );
    expectFiniteUnitCarriers(
      surfaceNativeCarriers4(fold, [-0.25, 0.15, 0.35, -0.45]),
    );
    expectFiniteCalibration(affine);
    expectFiniteCalibration(fold);
  });

  it("is exactly repeatable for the same seeded raw probe", () => {
    const transforms = pentatope();
    const first = buildSurfaceDE4(transforms);
    const second = buildSurfaceDE4(transforms);

    expect(second.patternCalibration).toEqual(first.patternCalibration);
  });

  it("is invariant across affine and fold final lenses", () => {
    const transforms = pentatope();
    const raw = buildSurfaceDE4(transforms);
    const affineFinal = buildSurfaceDE4(
      transforms,
      map4({
        id: 98,
        position: [1.5, -0.7, 0.4],
        rotation: [0.2, -0.3, 0.4],
        scale: [0.8, 0.9, 0.7],
        w: { position: 0.6, scale: 0.85, rotation: { xw: 0.35 } },
      }),
    );
    const foldFinal = buildSurfaceDE4(transforms, boxfoldFinal4());

    expect(affineFinal.patternCalibration).toEqual(raw.patternCalibration);
    expect(foldFinal.patternCalibration).toEqual(raw.patternCalibration);
  });

  it("is repeatable and lens-invariant for a fold4 base", () => {
    const transforms = pureBoxfoldPair4();
    const raw = buildSurfaceDE4(transforms);
    const repeated = buildSurfaceDE4(transforms);
    const affineFinal = buildSurfaceDE4(
      transforms,
      map4({
        id: 97,
        position: [-0.8, 0.6, 0.2],
        rotation: [-0.2, 0.3, 0.1],
        scale: [0.75, 0.85, 0.8],
        w: { position: -0.4, scale: 0.9, rotation: { yw: 0.25 } },
      }),
    );
    const foldFinal = buildSurfaceDE4(transforms, boxfoldFinal4());

    expect(repeated.patternCalibration).toEqual(raw.patternCalibration);
    expect(affineFinal.patternCalibration).toEqual(raw.patternCalibration);
    expect(foldFinal.patternCalibration).toEqual(raw.patternCalibration);
  });

  // A fixed wall-clock threshold is deliberately not enforceable here: the
  // widest build measures ~0.55-0.62 s CPU in isolation but ~1.7-2.0 s under
  // the 120-file parallel suite, and scheduler preemption plus memory-latency
  // and main-thread IPC-flush bursts inflate single measurement windows
  // unpredictably. The gate therefore samples min-of-3 widest and min-of-2
  // reference CPU windows (the min rejects any burst-hit window) and compares
  // them as a work ratio: the reference shares the widest build's fold
  // families at half scale and its memory-latency behaviour, so steady
  // contention inflates both windows together and cancels out of the ratio,
  // while a fold-path compute regression hits the widest build but not the
  // reference. The ratio measured 2.08-2.32 across quiet, noisy, and
  // full-suite runs; the normalized budget reading stayed 0.62-0.70 s across
  // all of them. GitHub still runs the suite under coverage and CPU
  // contention (measured 4.1 s for a 0.55-0.66 s cold local build), so the
  // whole gate stays skipped on CI.
  it.skipIf(process.env.CI === "true")(
    "keeps a widest-supported 4D fold pilot within the session-entry budget",
    // The five sampled builds take ~7-11 s wall under full-suite load, so the
    // default 5 s vitest timeout is far too short for the sampling protocol.
    { timeout: 30_000 },
    () => {
      const lift = (transform: Transform, index: number): Transform => ({
        ...transform,
        w: {
          position: ((index % 3) - 1) * 0.05,
          scale: transform.scale[0],
          rotation: { xw: 0.1 },
        },
      });
      const widestTransforms = mandelboxKifs().map(lift);
      // Reference: four mandelbox + two boxfold maps — the same fold families
      // at half scale, sharing the 8,192-point extent probe and native
      // calibration, so the work ratio is a pure property of the code.
      const referenceTransforms = mandelboxKifs()
        .slice(0, 4)
        .concat(mandelboxKifs().slice(8, 10))
        .map(lift);

      const cpuMs = (cpu: { user: number; system: number }): number =>
        (cpu.user + cpu.system) / 1000;
      const widestSamples = [0, 1, 2].map(() => {
        const start = process.cpuUsage();
        const de = buildSurfaceDE4(widestTransforms);
        return { de, cpuMs: cpuMs(process.cpuUsage(start)) };
      });
      const referenceSamples = [0, 1].map(() => {
        const start = process.cpuUsage();
        const de = buildSurfaceDE4(referenceTransforms);
        return { de, cpuMs: cpuMs(process.cpuUsage(start)) };
      });
      const widestCpuMs = Math.min(...widestSamples.map((s) => s.cpuMs));
      const refCpuMs = Math.min(...referenceSamples.map((s) => s.cpuMs));
      // The builds are seeded and deterministic, so any sample serves the
      // functional checks.
      const widest = widestSamples[0].de;
      const reference = referenceSamples[0].de;

      expect(widest.maps).toHaveLength(12);
      expect(widest.maxDepth).toBeGreaterThanOrEqual(100);
      expectFiniteCalibration(widest);
      expect(reference.maps).toHaveLength(6);

      // Work-share gate: the widest build must stay within a bounded factor
      // of the reference's work. The ratio measured 2.08-2.32 in quiet,
      // noisy, and full-suite-loaded runs, so the 2.7 bound carries ~16%
      // headroom and trips on any fold-path regression of ~1.2x or more —
      // the supported 243-branch, 12-map, depth-100 corner that simpler
      // affine fixtures miss.
      expect(widestCpuMs / refCpuMs).toBeLessThan(2.7);

      // Production budget, as uncontended-equivalent work: the reference
      // measures ~0.26-0.30 s CPU on the development host, so normalizing the
      // widest window by the reference's own rate cancels steady contention.
      // The 2.5 s ceiling then guards the session-entry budget itself — it
      // still includes the 8,192-point extent probe and native calibration.
      const referenceBaselineMs = 300;
      expect(widestCpuMs * (referenceBaselineMs / refCpuMs)).toBeLessThan(
        2_500,
      );
    },
  );
});

describe("radiusBandInvRange", () => {
  it("returns 1/(maxD - minD) for a normal band", () => {
    const band: SurfaceDE4["radiusBand"] = {
      center: [0, 0, 0, 0],
      minD: 0.5,
      maxD: 2.5,
    };
    expect(radiusBandInvRange(band)).toBe(0.5);
  });

  it("returns 1 for a degenerate band (minD === maxD)", () => {
    const band: SurfaceDE4["radiusBand"] = {
      center: [0, 0, 0, 0],
      minD: 1,
      maxD: 1,
    };
    expect(radiusBandInvRange(band)).toBe(1);
  });
});

describe("foldBranchCount4", () => {
  it("maps each fold kind to its branch count: 1 affine, 81 boxfold, 3 spherefold, 243 mandelbox", () => {
    expect(foldBranchCount4(SURFACE_FOLD_NONE)).toBe(1);
    expect(foldBranchCount4(SURFACE_FOLD_BOXFOLD)).toBe(81);
    expect(foldBranchCount4(SURFACE_FOLD_SPHEREFOLD)).toBe(3);
    expect(foldBranchCount4(SURFACE_FOLD_MANDELBOX)).toBe(243);
  });
});

describe("deHasFolds4", () => {
  it("is false for an affine-only system", () => {
    expect(deHasFolds4(buildSurfaceDE4(pentatope()))).toBe(false);
  });

  it("is true once any map carries a fold", () => {
    expect(deHasFolds4(buildSurfaceDE4(pureBoxfoldPair4()))).toBe(true);
  });
});

describe("slabExact4 truth table", () => {
  it("reads true for an affine-only system", () => {
    expect(slabExact4(buildSurfaceDE4(pentatope()))).toBe(true);
  });

  it("reads true for a boxfold-only system", () => {
    expect(slabExact4(buildSurfaceDE4(pureBoxfoldPair4()))).toBe(true);
  });

  it("reads false for a spherefold system", () => {
    expect(slabExact4(buildSurfaceDE4(pureSpherefoldPair4()))).toBe(false);
  });

  it("reads false for a mandelbox system", () => {
    expect(slabExact4(buildSurfaceDE4(pureMandelboxPair4()))).toBe(false);
  });

  it("reads true for a boxfold map mixed with a plain affine map", () => {
    const de = buildSurfaceDE4([
      map4({ variations: [{ type: "boxfold", weight: 1 }] }),
      map4({ id: 1 }),
    ]);
    expect(slabExact4(de)).toBe(true);
  });

  it("reads true for an affine base under a boxfold FINAL lens", () => {
    const de = buildSurfaceDE4([map4()], boxfoldFinal4());
    expect(slabExact4(de)).toBe(true);
  });

  it("reads false for an affine base under a mandelbox FINAL lens", () => {
    const de = buildSurfaceDE4([map4()], mandelboxFinal4());
    expect(slabExact4(de)).toBe(false);
  });
});

describe("slabSupported4 truth table", () => {
  // The public entries' gate, one step wider than slabExact4: every fold
  // family is admitted (the bounded midpoint cover answers the nonlinear
  // ones), and only the systems with no cover refuse.
  it("admits affine, boxfold, spherefold and mandelbox base maps", () => {
    expect(slabSupported4(buildSurfaceDE4(pentatope()))).toBe(true);
    expect(slabSupported4(buildSurfaceDE4(pureBoxfoldPair4()))).toBe(true);
    expect(slabSupported4(buildSurfaceDE4(pureSpherefoldPair4()))).toBe(true);
    expect(slabSupported4(buildSurfaceDE4(pureMandelboxPair4()))).toBe(true);
  });

  it("admits affine bases under boxfold, spherefold and mandelbox FINAL lenses", () => {
    expect(slabSupported4(buildSurfaceDE4([map4()], boxfoldFinal4()))).toBe(
      true,
    );
    expect(slabSupported4(buildSurfaceDE4([map4()], spherefoldFinal4()))).toBe(
      true,
    );
    expect(slabSupported4(buildSurfaceDE4([map4()], mandelboxFinal4()))).toBe(
      true,
    );
  });

  it("refuses a condensation shape", () => {
    const emitter = {
      parts: [
        {
          primitive: { kind: "sphere" as const, radius: 0.5 },
          combine: "union" as const,
        },
      ],
    };
    const withEmitter = pentatope().map((t, i) =>
      i === 1 ? { ...t, emitter } : t,
    );
    const de = buildSurfaceDE4(withEmitter);
    expect(slabExact4(de)).toBe(false);
    expect(slabSupported4(de)).toBe(false);
  });
});

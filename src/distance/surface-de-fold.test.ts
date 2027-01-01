import type { Transform } from "../shape/types";
import {
  defaultTransforms,
  sierpinskiTetrahedron,
} from "../examples/presets-flakes";
import { buildSurfaceDE } from "./surface-de-build";
import { mulberry32 } from "../shape/rng";
import type { Vec3 } from "../shape/vec";
import { estimateDistance, estimateDistanceRefined } from "./surface-de";
import {
  pureBoxfoldPair,
  nearestDistance,
  map,
  boxfoldFinal,
} from "./surface-de.fixture";
import {
  SURFACE_FOLD_BOXFOLD,
  SURFACE_FOLD_SPHEREFOLD,
  SURFACE_FOLD_BEAM_WIDTH,
  type SurfaceDE,
} from "../bounds/surface-de-state";
import { runChaosGame } from "../chaos/chaos-game";
import {
  type FoldFrontierCandidate,
  setFoldFrontierTap,
} from "./surface-de-fold";
import { analyzeSurfaceSystem } from "../bounds/surface-de-prepare";
import {
  SPHERE_FOLD_MIN_RADIUS,
  SPHERE_FOLD_FIXED_RADIUS,
  BOX_FOLD_LIMIT,
} from "../shape/variation-folds";
import { SHAPE_MARCH_SAFETY } from "../shape/shapes";

describe("estimateDistance cutoff on a mixed affine+boxfold system", () => {
  // The empty-space grid grew the cutoff param on the PLAIN estimator too —
  // it's the one the fold GLSL tracer marches (surface-material.ts's
  // SURFACE_FOLDS body has no refined variant; see that module's doc for
  // why), but no test ever exercised the cutoff path on a MIXED affine+fold
  // system — the shape that grew phantom box faces under the acceptance-eps
  // investigation (scripts/fold-phantom.harness.ts). Same cutoff contract
  // as the swept-kaleidoscope describe above, on defaultTransforms with a
  // boxfold map substituted in for map 0.
  function defaultTetraWithBoxfoldMap0(): Transform[] {
    return defaultTransforms().map((t) =>
      t.id === 0
        ? { ...t, variations: [{ type: "boxfold" as const, weight: 1 }] }
        : t,
    );
  }

  it("returns the full-descent value whenever the result clears the cutoff", () => {
    const de = buildSurfaceDE(defaultTetraWithBoxfoldMap0());
    const R = de.boundingRadius;
    // Seed picked (of 200 probed) so the 60-sample cube draws a handful of
    // near-surface points too — this system has no kaleidoscope sweep to
    // thicken the attractor's presence the way sierpinskiTetrahedron+
    // symmetry(8) does above, so the true dip rate here is only ~2%
    // (measured over 5000 uniform samples) and most seeds draw zero of
    // them at n=60. Seed 4 measures 57 cleared / 3 dipped.
    const rng = mulberry32(4);
    let cleared = 0;
    for (let i = 0; i < 60; i++) {
      const p: Vec3 = [
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
      ];
      const cutoff = 0.02 * R;
      const early = estimateDistance(de, p, cutoff);
      if (early < cutoff) continue;
      cleared++;
      expect(early).toBe(estimateDistance(de, p));
    }
    expect(cleared).toBeGreaterThan(40);
  });

  it("agrees with the full descent whenever the result falls under the cutoff", () => {
    const de = buildSurfaceDE(defaultTetraWithBoxfoldMap0());
    const R = de.boundingRadius;
    const rng = mulberry32(4);
    let dipped = 0;
    for (let i = 0; i < 60; i++) {
      const p: Vec3 = [
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
      ];
      const cutoff = 0.02 * R;
      const early = estimateDistance(de, p, cutoff);
      if (early >= cutoff) continue;
      dipped++;
      // The hit VERDICT is what the cutoff preserves, not the value.
      expect(estimateDistance(de, p)).toBeLessThan(cutoff);
    }
    expect(dipped).toBeGreaterThan(0);
  });
});

/** Two-map pure-mandelbox system: both maps carry exactly one active
 * mandelbox variation (`sphereFold . boxFold`), the widest branch count (81)
 * and the spherefold's query-dependent mid-branch sigma. */
function pureMandelboxPair(): Transform[] {
  return [
    {
      id: 0,
      position: [0.3, -0.15, 0.1],
      rotation: [0.2, 0.4, 0],
      scale: [0.2, 0.2, 0.2],
      variations: [{ type: "mandelbox", weight: 1.1 }],
    },
    {
      id: 1,
      position: [-0.25, 0.2, -0.2],
      rotation: [0.1, 0, 0.3],
      scale: [0.22, 0.22, 0.22],
      variations: [{ type: "mandelbox", weight: 0.9 }],
    },
  ];
}

describe("estimateDistance / estimateDistanceRefined validity on a pure-boxfold system", () => {
  it("keeps both estimators below the brute-force nearest cloud distance, jittered and uniform probes alike", () => {
    const transforms = pureBoxfoldPair();
    const de = buildSurfaceDE(transforms);
    expect(de.maps[0].foldKind).toBe(SURFACE_FOLD_BOXFOLD);
    expect(de.maps[1].foldKind).toBe(SURFACE_FOLD_BOXFOLD);
    const cloud = runChaosGame(transforms, 20000, mulberry32(101));
    const R = de.boundingRadius;
    const rng = mulberry32(202);
    const probes: Vec3[] = [];
    for (let i = 0; i < 100; i++) {
      const idx = Math.floor(rng() * cloud.count);
      probes.push([
        cloud.positions[idx * 3] + (rng() - 0.5) * 0.3,
        cloud.positions[idx * 3 + 1] + (rng() - 0.5) * 0.3,
        cloud.positions[idx * 3 + 2] + (rng() - 0.5) * 0.3,
      ]);
    }
    for (let i = 0; i < 50; i++) {
      probes.push([
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
      ]);
    }
    for (const p of probes) {
      const nearest = nearestDistance(cloud, p);
      expect(estimateDistance(de, p)).toBeLessThanOrEqual(nearest + 1e-9);
      expect(estimateDistanceRefined(de, p)).toBeLessThanOrEqual(
        nearest + 1e-9,
      );
    }
  });

  it("stays within 0.02R of the attractor for points sampled exactly on it (no erosion)", () => {
    const transforms = pureBoxfoldPair();
    const de = buildSurfaceDE(transforms);
    const cloud = runChaosGame(transforms, 20000, mulberry32(101));
    const R = de.boundingRadius;
    for (let i = 0; i < 50; i++) {
      const idx = (i * 337) % cloud.count;
      const p: Vec3 = [
        cloud.positions[idx * 3],
        cloud.positions[idx * 3 + 1],
        cloud.positions[idx * 3 + 2],
      ];
      expect(estimateDistanceRefined(de, p)).toBeLessThanOrEqual(0.02 * R);
    }
  });

  it("has zero void false hits: the refined estimate never dips below 0.01R once the true distance clears 0.15R", () => {
    const transforms = pureBoxfoldPair();
    const de = buildSurfaceDE(transforms);
    const cloud = runChaosGame(transforms, 20000, mulberry32(101));
    const R = de.boundingRadius;
    const rng = mulberry32(303);
    let voidProbes = 0;
    for (let i = 0; i < 150; i++) {
      const p: Vec3 = [
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
      ];
      const nearest = nearestDistance(cloud, p);
      if (nearest <= 0.15 * R) continue;
      voidProbes++;
      expect(estimateDistanceRefined(de, p)).toBeGreaterThanOrEqual(0.01 * R);
    }
    expect(voidProbes).toBeGreaterThan(0);
  });
});

describe("estimateDistanceRefined on a pure-mandelbox system", () => {
  it("never falls below the base estimate", () => {
    const transforms = pureMandelboxPair();
    const de = buildSurfaceDE(transforms);
    const R = de.boundingRadius;
    const rng = mulberry32(404);
    for (let i = 0; i < 100; i++) {
      const p: Vec3 = [
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
      ];
      expect(estimateDistanceRefined(de, p)).toBeGreaterThanOrEqual(
        estimateDistance(de, p) - 1e-12,
      );
    }
  });

  it("honors the early-out cutoff contract on a fold system: clearing the cutoff matches the full descent bit-for-bit, dipping under it implies the full descent does too", () => {
    const transforms = pureMandelboxPair();
    const de = buildSurfaceDE(transforms);
    const cloud = runChaosGame(transforms, 20000, mulberry32(101));
    const R = de.boundingRadius;
    const cutoff = 0.02 * R;
    const rng = mulberry32(505);
    const probes: Vec3[] = [];
    for (let i = 0; i < 60; i++) {
      const idx = Math.floor(rng() * cloud.count);
      const jitter = [0.004, 0.05, 0.3][i % 3];
      probes.push([
        cloud.positions[idx * 3] + (rng() - 0.5) * jitter,
        cloud.positions[idx * 3 + 1] + (rng() - 0.5) * jitter,
        cloud.positions[idx * 3 + 2] + (rng() - 0.5) * jitter,
      ]);
    }
    for (let i = 0; i < 40; i++) {
      probes.push([
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
      ]);
    }
    let cleared = 0;
    let dipped = 0;
    for (const q of probes) {
      const full = estimateDistanceRefined(de, q);
      const cut = estimateDistanceRefined(de, q, cutoff);
      if (cut >= cutoff) {
        cleared++;
        expect(cut).toBe(full);
      } else {
        dipped++;
        expect(full).toBeLessThan(cutoff);
      }
    }
    // Pins the mechanism as live on both sides, as the pre-existing cutoff
    // suites do for the affine descent.
    expect(cleared).toBeGreaterThan(0);
    expect(dipped).toBeGreaterThan(0);
  });
});

describe("spherefold mid-branch guard", () => {
  it("returns a finite estimate at and near the sector origin, where the mid branch's inversion would otherwise overflow", () => {
    const transforms: Transform[] = [
      map({
        scale: [0.2, 0.2, 0.2],
        variations: [{ type: "spherefold", weight: 1 }],
      }),
      map({
        id: 1,
        position: [-0.1, 0.1, -0.05],
        scale: [0.22, 0.22, 0.22],
        variations: [{ type: "spherefold", weight: 0.9 }],
      }),
    ];
    const de = buildSurfaceDE(transforms);
    expect(de.maps[0].foldKind).toBe(SURFACE_FOLD_SPHEREFOLD);
    expect(de.maps[1].foldKind).toBe(SURFACE_FOLD_SPHEREFOLD);
    const points: Vec3[] = [
      [0, 0, 0],
      [1e-9, 0, 0],
    ];
    for (const p of points) {
      expect(Number.isFinite(estimateDistanceRefined(de, p))).toBe(true);
    }
  });
});

describe("fold-branch sweep interactions: kaleidoscope and beamWidth", () => {
  it("stays a sound bound under a kaleidoscope sweep combined with pure-fold maps", () => {
    const transforms = pureBoxfoldPair();
    const symmetry = { order: 3, plane: "xz" } as const;
    const de = buildSurfaceDE(transforms, null, symmetry);
    const cloud = runChaosGame(
      transforms,
      20000,
      mulberry32(101),
      null,
      symmetry,
    );
    const R = de.boundingRadius;
    const rng = mulberry32(606);
    for (let i = 0; i < 80; i++) {
      const p: Vec3 = [
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
      ];
      const nearest = nearestDistance(cloud, p);
      expect(estimateDistance(de, p)).toBeLessThanOrEqual(nearest + 1e-9);
      expect(estimateDistanceRefined(de, p)).toBeLessThanOrEqual(
        nearest + 1e-9,
      );
    }
  });

  it("returns identical estimates whether the DE reports beamWidth 4 or is forced to 1 — the fold frontier ignores it", () => {
    const transforms = pureBoxfoldPair();
    const de = buildSurfaceDE(transforms);
    const narrow = { ...de, beamWidth: 1 as const };
    const R = de.boundingRadius;
    const rng = mulberry32(707);
    for (let i = 0; i < 20; i++) {
      const p: Vec3 = [
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
      ];
      expect(estimateDistance(narrow, p)).toBe(estimateDistance(de, p));
    }
  });
});

// -----------------------------------------------------------------------
// The c59b019 unsorted-worst-scan frontier restructure needs a
// direct pin on the KEPT SET itself, not just estimator validity — a
// dropped candidate always folds a VALID (if looser) bound, so the
// validity suites above would stay green through a kept-set regression.
// -----------------------------------------------------------------------
describe("descendFold frontier kept set", () => {
  // The tap reports every candidate that reaches frontier insertion
  // (arrival order) and each completed level's kept slots (slot order);
  // replayFrontier below is a brute-force model of the CONTRACT — fill in
  // arrival order; once full, replace the FIRST-scanned worst slot (strict
  // `>` scan from index 0) only when a STRICTLY smaller key arrives; ties
  // evict the newcomer — and the tests below demand slot-exact agreement.
  // Any future frontier restructure that drifts the kept set, the tie
  // rule, or the worst-slot tracking fails this suite.

  function replayFrontier(candidates: FoldFrontierCandidate[]): {
    slots: FoldFrontierCandidate[];
    replacements: number;
  } {
    const slots: FoldFrontierCandidate[] = [];
    let replacements = 0;
    for (const c of candidates) {
      if (slots.length < SURFACE_FOLD_BEAM_WIDTH) {
        slots.push(c);
        continue;
      }
      let worst = 0;
      for (let i = 1; i < slots.length; i++) {
        if (slots[i].key > slots[worst].key) worst = i;
      }
      if (c.key < slots[worst].key) {
        slots[worst] = c;
        replacements++;
      }
    }
    return { slots, replacements };
  }

  /** Installs the tap for one `estimateDistance` call and hands back every
   * candidate seen (by depth) alongside every completed level's kept slots. */
  function tapDescent(
    de: SurfaceDE,
    p: Vec3,
  ): {
    candidates: Map<number, FoldFrontierCandidate[]>;
    levels: Map<number, FoldFrontierCandidate[]>;
  } {
    const candidates = new Map<number, FoldFrontierCandidate[]>();
    const levels = new Map<number, FoldFrontierCandidate[]>();
    setFoldFrontierTap({
      candidate(depth, c) {
        let list = candidates.get(depth);
        if (!list) {
          list = [];
          candidates.set(depth, list);
        }
        list.push(c);
      },
      level(depth, kept) {
        levels.set(depth, kept);
      },
    });
    try {
      estimateDistance(de, p);
    } finally {
      setFoldFrontierTap(null);
    }
    return { candidates, levels };
  }

  it("agrees slot-for-slot with the replay on a pure-boxfold pair (27-branch isometries)", () => {
    const transforms = pureBoxfoldPair();
    const de = buildSurfaceDE(transforms);
    const cloud = runChaosGame(transforms, 20000, mulberry32(2101));
    const R = de.boundingRadius;
    const probes: Vec3[] = [];
    for (let i = 0; i < 8; i++) {
      const idx = (i * 337) % cloud.count;
      probes.push([
        cloud.positions[idx * 3],
        cloud.positions[idx * 3 + 1],
        cloud.positions[idx * 3 + 2],
      ]);
    }
    const rng = mulberry32(2102);
    for (let i = 0; i < 16; i++) {
      probes.push([
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
      ]);
    }

    let levelsChecked = 0;
    let saturated = false;
    let replacements = 0;
    for (const p of probes) {
      const { candidates, levels } = tapDescent(de, p);
      for (const [depth, kept] of levels) {
        const atDepth = candidates.get(depth) ?? [];
        const replay = replayFrontier(atDepth);
        expect(kept).toEqual(replay.slots);
        levelsChecked++;
        replacements += replay.replacements;
        if (atDepth.length > SURFACE_FOLD_BEAM_WIDTH) saturated = true;
      }
    }
    // Unlike the three fixtures below, a bare 2-map boxfold pair never
    // floods a level anywhere near SURFACE_FOLD_BEAM_WIDTH: every
    // non-identity branch differs from the identity branch by a
    // box-lattice reflection (a jump of ~2-4 units), and inv(M) EXPANDS
    // that gap (M itself contracts to build the attractor), so almost
    // every reflected branch lands past the escape radius immediately.
    // Measured directly (a hill-climbing search over query points
    // maximizing per-level candidate count, 40 restarts x 60 steps,
    // starting from this exact DE): the true ceiling is 4, and replacement
    // never triggers below FOLD_W. This it() therefore pins the replay
    // contract in the SPARSE regime — the complementary case to the
    // saturating fixtures below, where every candidate fits without ever
    // evicting — rather than asserting a saturation floor this pair
    // cannot reach.
    expect(levelsChecked).toBeGreaterThan(0);
    expect(saturated).toBe(false);
    expect(replacements).toBe(0);
  });

  it("agrees slot-for-slot with the replay on a pure-mandelbox pair (81-branch worst case, saturation guaranteed)", () => {
    const transforms = pureMandelboxPair();
    const de = buildSurfaceDE(transforms);
    const cloud = runChaosGame(transforms, 20000, mulberry32(2201));
    const R = de.boundingRadius;
    const probes: Vec3[] = [];
    for (let i = 0; i < 8; i++) {
      const idx = (i * 337) % cloud.count;
      probes.push([
        cloud.positions[idx * 3],
        cloud.positions[idx * 3 + 1],
        cloud.positions[idx * 3 + 2],
      ]);
    }
    const rng = mulberry32(2202);
    for (let i = 0; i < 16; i++) {
      probes.push([
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
      ]);
    }

    let levelsChecked = 0;
    let saturated = false;
    let replacements = 0;
    for (const p of probes) {
      const { candidates, levels } = tapDescent(de, p);
      for (const [depth, kept] of levels) {
        const atDepth = candidates.get(depth) ?? [];
        const replay = replayFrontier(atDepth);
        expect(kept).toEqual(replay.slots);
        levelsChecked++;
        replacements += replay.replacements;
        if (atDepth.length > SURFACE_FOLD_BEAM_WIDTH) saturated = true;
      }
    }
    expect(levelsChecked).toBeGreaterThan(0);
    expect(saturated).toBe(true);
    expect(replacements).toBeGreaterThan(0);
  });

  it("agrees slot-for-slot with the replay under a kaleidoscope sweep over a pure-boxfold pair", () => {
    const transforms = pureBoxfoldPair();
    const symmetry = { order: 3, plane: "xz" } as const;
    const de = buildSurfaceDE(transforms, null, symmetry);
    const cloud = runChaosGame(
      transforms,
      20000,
      mulberry32(2301),
      null,
      symmetry,
    );
    const R = de.boundingRadius;
    const probes: Vec3[] = [];
    for (let i = 0; i < 8; i++) {
      const idx = (i * 337) % cloud.count;
      probes.push([
        cloud.positions[idx * 3],
        cloud.positions[idx * 3 + 1],
        cloud.positions[idx * 3 + 2],
      ]);
    }
    const rng = mulberry32(2302);
    for (let i = 0; i < 16; i++) {
      probes.push([
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
      ]);
    }

    let levelsChecked = 0;
    let saturated = false;
    let replacements = 0;
    for (const p of probes) {
      const { candidates, levels } = tapDescent(de, p);
      for (const [depth, kept] of levels) {
        const atDepth = candidates.get(depth) ?? [];
        const replay = replayFrontier(atDepth);
        expect(kept).toEqual(replay.slots);
        levelsChecked++;
        replacements += replay.replacements;
        if (atDepth.length > SURFACE_FOLD_BEAM_WIDTH) saturated = true;
      }
    }
    expect(levelsChecked).toBeGreaterThan(0);
    expect(saturated).toBe(true);
    expect(replacements).toBeGreaterThan(0);
  });

  it("agrees slot-for-slot with the replay on a mixed boxfold + plain-affine pair (a single-candidate arm competing in the same stream)", () => {
    const transforms: Transform[] = [
      map({ variations: [{ type: "boxfold", weight: 1 }] }),
      // A hair off map 0's position (rather than sharing it verbatim): an
      // IDENTICAL affine part makes the plain map's one candidate exactly
      // coincide with the boxfold map's identity branch every time, which
      // floods saturated levels with EXACT duplicate keys and starves the
      // replacement path (ties always evict the newcomer). The 1e-4 offset
      // keeps this a plain, ordinarily-contracting affine map while letting
      // the two arms' candidates genuinely differ.
      map({ id: 1, position: [0.1001, 0.2, 0.3] }),
    ];
    const de = buildSurfaceDE(transforms);
    const cloud = runChaosGame(transforms, 20000, mulberry32(2401));
    const R = de.boundingRadius;
    const probes: Vec3[] = [];
    for (let i = 0; i < 8; i++) {
      const idx = (i * 337) % cloud.count;
      probes.push([
        cloud.positions[idx * 3],
        cloud.positions[idx * 3 + 1],
        cloud.positions[idx * 3 + 2],
      ]);
    }
    const rng = mulberry32(2402);
    for (let i = 0; i < 16; i++) {
      probes.push([
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
      ]);
    }

    let levelsChecked = 0;
    let saturated = false;
    let replacements = 0;
    for (const p of probes) {
      const { candidates, levels } = tapDescent(de, p);
      for (const [depth, kept] of levels) {
        const atDepth = candidates.get(depth) ?? [];
        const replay = replayFrontier(atDepth);
        expect(kept).toEqual(replay.slots);
        levelsChecked++;
        replacements += replay.replacements;
        if (atDepth.length > SURFACE_FOLD_BEAM_WIDTH) saturated = true;
      }
    }
    expect(levelsChecked).toBeGreaterThan(0);
    expect(saturated).toBe(true);
    expect(replacements).toBeGreaterThan(0);
  });
});

describe("estimateDistance / estimateDistanceRefined with a fold final lens", () => {
  it("keeps both estimators below the brute-force nearest distance to the LENSED cloud, jittered and uniform probes alike", () => {
    const transforms = sierpinskiTetrahedron();
    const final = boxfoldFinal();
    const de = buildSurfaceDE(transforms, final);
    const cloud = runChaosGame(transforms, 20000, mulberry32(101), final);
    const R = de.visibleBoundingRadius;
    const rng = mulberry32(202);
    const probes: Vec3[] = [];
    for (let i = 0; i < 100; i++) {
      const idx = Math.floor(rng() * cloud.count);
      probes.push([
        cloud.positions[idx * 3] + (rng() - 0.5) * 0.3,
        cloud.positions[idx * 3 + 1] + (rng() - 0.5) * 0.3,
        cloud.positions[idx * 3 + 2] + (rng() - 0.5) * 0.3,
      ]);
    }
    for (let i = 0; i < 50; i++) {
      probes.push([
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
      ]);
    }
    for (const p of probes) {
      const nearest = nearestDistance(cloud, p);
      expect(estimateDistance(de, p)).toBeLessThanOrEqual(nearest + 1e-9);
      expect(estimateDistanceRefined(de, p)).toBeLessThanOrEqual(
        nearest + 1e-9,
      );
    }
  });

  it("stays within 0.02R of the lensed attractor for points sampled exactly on it (no erosion)", () => {
    const transforms = sierpinskiTetrahedron();
    const final = boxfoldFinal();
    const de = buildSurfaceDE(transforms, final);
    const cloud = runChaosGame(transforms, 20000, mulberry32(101), final);
    const R = de.visibleBoundingRadius;
    for (let i = 0; i < 50; i++) {
      const idx = (i * 337) % cloud.count;
      const p: Vec3 = [
        cloud.positions[idx * 3],
        cloud.positions[idx * 3 + 1],
        cloud.positions[idx * 3 + 2],
      ];
      expect(estimateDistanceRefined(de, p)).toBeLessThanOrEqual(0.02 * R);
    }
  });

  it("absorbs a negative lens weight through |w| — both estimators stay sound", () => {
    const transforms = sierpinskiTetrahedron();
    const final = map({
      id: 99,
      position: [0.1, 0, -0.1],
      rotation: [0, 0.4, 0.2],
      scale: [0.8, 0.8, 0.8],
      variations: [{ type: "boxfold", weight: -0.6 }],
    });
    const de = buildSurfaceDE(transforms, final);
    const cloud = runChaosGame(transforms, 20000, mulberry32(31), final);
    const R = de.visibleBoundingRadius;
    const rng = mulberry32(32);
    for (let i = 0; i < 80; i++) {
      const p: Vec3 = [
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
      ];
      const nearest = nearestDistance(cloud, p);
      expect(estimateDistance(de, p)).toBeLessThanOrEqual(nearest + 1e-9);
      expect(estimateDistanceRefined(de, p)).toBeLessThanOrEqual(
        nearest + 1e-9,
      );
    }
  });

  it("stays sound with a mandelbox lens (81 branches, the region-floor stress case)", () => {
    const transforms = sierpinskiTetrahedron();
    const final = map({
      id: 99,
      position: [0.05, 0.1, 0],
      rotation: [0.3, 0, 0.2],
      scale: [0.85, 0.85, 0.85],
      variations: [{ type: "mandelbox", weight: 0.6 }],
    });
    const de = buildSurfaceDE(transforms, final);
    const cloud = runChaosGame(transforms, 20000, mulberry32(41), final);
    const R = de.visibleBoundingRadius;
    const rng = mulberry32(42);
    for (let i = 0; i < 80; i++) {
      const p: Vec3 = [
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
      ];
      const nearest = nearestDistance(cloud, p);
      expect(estimateDistance(de, p)).toBeLessThanOrEqual(nearest + 1e-9);
      expect(estimateDistanceRefined(de, p)).toBeLessThanOrEqual(
        nearest + 1e-9,
      );
    }
  });

  it("stays sound with a boxfold lens OVER a pure-fold base — lens branches seeding fold-frontier descents", () => {
    const transforms = pureBoxfoldPair();
    const final = map({
      id: 99,
      position: [0.1, -0.05, 0.1],
      rotation: [0.15, 0.25, 0],
      scale: [0.9, 0.9, 0.9],
      variations: [{ type: "boxfold", weight: 0.6 }],
    });
    const de = buildSurfaceDE(transforms, final);
    const cloud = runChaosGame(transforms, 20000, mulberry32(51), final);
    const R = de.visibleBoundingRadius;
    const rng = mulberry32(52);
    for (let i = 0; i < 60; i++) {
      const p: Vec3 = [
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
      ];
      const nearest = nearestDistance(cloud, p);
      expect(estimateDistance(de, p)).toBeLessThanOrEqual(nearest + 1e-9);
      expect(estimateDistanceRefined(de, p)).toBeLessThanOrEqual(
        nearest + 1e-9,
      );
    }
  });

  it("stays sound under a kaleidoscope sweep beneath the lens", () => {
    const transforms = sierpinskiTetrahedron();
    const symmetry = { order: 3, plane: "xy" } as const;
    const final = boxfoldFinal();
    const de = buildSurfaceDE(transforms, final, symmetry);
    const cloud = runChaosGame(
      transforms,
      20000,
      mulberry32(61),
      final,
      symmetry,
    );
    const R = de.visibleBoundingRadius;
    const rng = mulberry32(62);
    for (let i = 0; i < 60; i++) {
      const p: Vec3 = [
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
      ];
      const nearest = nearestDistance(cloud, p);
      expect(estimateDistance(de, p)).toBeLessThanOrEqual(nearest + 1e-9);
      expect(estimateDistanceRefined(de, p)).toBeLessThanOrEqual(
        nearest + 1e-9,
      );
    }
  });

  it("honors the cutoff contract: values at or above the cutoff equal the full result, values below imply the full result is below too", () => {
    const transforms = sierpinskiTetrahedron();
    const final = boxfoldFinal();
    const de = buildSurfaceDE(transforms, final);
    const R = de.visibleBoundingRadius;
    const rng = mulberry32(72);
    for (let i = 0; i < 120; i++) {
      const p: Vec3 = [
        (rng() - 0.5) * 2.6 * R,
        (rng() - 0.5) * 2.6 * R,
        (rng() - 0.5) * 2.6 * R,
      ];
      const cutoff = rng() * 0.2 * R;
      const full = estimateDistanceRefined(de, p);
      const cut = estimateDistanceRefined(de, p, cutoff);
      if (cut >= cutoff) {
        expect(cut).toBe(full);
      } else {
        expect(full).toBeLessThan(cutoff);
      }
    }
  });

  it("reports positive distance across deep voids of the lensed set — the region floors close vacuous branch terms", () => {
    const transforms = sierpinskiTetrahedron();
    const final = boxfoldFinal();
    const de = buildSurfaceDE(transforms, final);
    // Density is the subject here, not just probe coverage: `nearest` below
    // stands in for "is p genuinely in a void of the lensed attractor", and
    // a sparse cloud would misclassify near-attractor points as void merely
    // from sampling gaps. Kept well above the 20k default (still 15x down
    // from the 300k this once built) with `deepVoidProbes > 20` re-verified at
    // this size.
    const cloud = runChaosGame(transforms, 80000, mulberry32(81), final);
    const R = de.visibleBoundingRadius;
    const rng = mulberry32(82);
    let deepVoidProbes = 0;
    for (let i = 0; i < 200; i++) {
      const p: Vec3 = [
        (rng() - 0.5) * 2.2 * R,
        (rng() - 0.5) * 2.2 * R,
        (rng() - 0.5) * 2.2 * R,
      ];
      const nearest = nearestDistance(cloud, p);
      if (nearest <= 0.15 * R) continue;
      deepVoidProbes++;
      expect(estimateDistanceRefined(de, p)).toBeGreaterThanOrEqual(0.01 * R);
    }
    expect(deepVoidProbes).toBeGreaterThan(20);
  });
});

describe("authored fold radii in the inverse branch algebra", () => {
  // The fold's three lengths became `Variation` fields, so every constant in
  // the branch enumeration became an expression. Two properties have to
  // survive that: the defaults must not move at all, and the bound must stay
  // a LOWER bound at lengths nobody has rendered before.
  //
  // Ground truth is `nearestDistance` against a chaos-game cloud, the same
  // oracle the affine sections above use — sound because the cloud is a
  // SUBSET of the attractor, so distance-to-cloud is an upper bound on
  // distance-to-attractor, which the estimate must sit under.

  it("descends a mandelbox map identically whether the classic radii are absent or spelled out", () => {
    const absent: Transform[] = [
      {
        id: 1,
        position: [0.2, 0.1, 0],
        rotation: [0.3, 0, 0.2],
        scale: [0.2, 0.2, 0.2],
        variations: [{ type: "mandelbox", weight: 0.25 }],
      },
      {
        id: 2,
        position: [-0.3, 0.25, 0.1],
        rotation: [0, 0.4, 0],
        scale: [0.5, 0.5, 0.5],
      },
    ];
    const spelled: Transform[] = [
      {
        ...absent[0],
        variations: [
          {
            type: "mandelbox",
            weight: 0.25,
            minRadius: 0.5,
            fixedRadius: 1,
            boxLimit: 1,
          },
        ],
      },
      absent[1],
    ];
    const deAbsent = buildSurfaceDE(absent);
    const deSpelled = buildSurfaceDE(spelled);
    const rng = mulberry32(0x5f11);
    for (let i = 0; i < 300; i++) {
      const p: Vec3 = [(rng() - 0.5) * 3, (rng() - 0.5) * 3, (rng() - 0.5) * 3];
      expect(estimateDistance(deSpelled, p)).toBe(
        estimateDistance(deAbsent, p),
      );
      expect(estimateDistanceRefined(deSpelled, p)).toBe(
        estimateDistanceRefined(deAbsent, p),
      );
    }
  });

  it("stays a lower bound on a boxfold map at a non-classic wall, which is the only length its branches read", () => {
    const transforms: Transform[] = [
      {
        id: 1,
        position: [0.15, 0.1, -0.05],
        rotation: [0.2, 0.3, 0],
        scale: [0.6, 0.6, 0.6],
        variations: [{ type: "boxfold", weight: 0.9, boxLimit: 0.6 }],
      },
      {
        id: 2,
        position: [-0.4, 0.2, 0.3],
        rotation: [0, -0.5, 0.25],
        scale: [0.45, 0.45, 0.45],
      },
    ];
    expect(analyzeSurfaceSystem(transforms).status).not.toBe("ineligible");
    const de = buildSurfaceDE(transforms);
    const cloud = runChaosGame(transforms, 20000, mulberry32(7));
    const rng = mulberry32(0x5f12);
    for (let i = 0; i < 300; i++) {
      const p: Vec3 = [(rng() - 0.5) * 4, (rng() - 0.5) * 4, (rng() - 0.5) * 4];
      const nearest = nearestDistance(cloud, p);
      expect(estimateDistance(de, p)).toBeLessThanOrEqual(nearest + 1e-6);
      expect(estimateDistanceRefined(de, p)).toBeLessThanOrEqual(
        nearest + 1e-6,
      );
    }
  });

  it("stays a lower bound on a spherefold map at a wider ball, where the magnification is unchanged but every radius moved", () => {
    // fR = 1.4, mR = 0.7 holds fR²/mR² at the classic 4 while moving the
    // outer region, the mid shell, the inversion radius and the inner
    // branch's output cap — so a failure here is a length substitution and
    // not the magnification.
    const transforms: Transform[] = [
      {
        id: 1,
        position: [0.1, 0.2, 0.05],
        rotation: [0, 0.35, 0.1],
        scale: [0.35, 0.35, 0.35],
        variations: [
          { type: "spherefold", weight: 0.6, minRadius: 0.7, fixedRadius: 1.4 },
        ],
      },
      {
        id: 2,
        position: [-0.35, -0.15, 0.2],
        rotation: [0.4, 0, -0.3],
        scale: [0.45, 0.45, 0.45],
      },
    ];
    expect(analyzeSurfaceSystem(transforms).status).not.toBe("ineligible");
    const de = buildSurfaceDE(transforms);
    const cloud = runChaosGame(transforms, 20000, mulberry32(7));
    const rng = mulberry32(0x5f13);
    for (let i = 0; i < 300; i++) {
      const p: Vec3 = [(rng() - 0.5) * 5, (rng() - 0.5) * 5, (rng() - 0.5) * 5];
      const nearest = nearestDistance(cloud, p);
      expect(estimateDistance(de, p)).toBeLessThanOrEqual(nearest + 1e-6);
      expect(estimateDistanceRefined(de, p)).toBeLessThanOrEqual(
        nearest + 1e-6,
      );
    }
  });

  it("stays a lower bound on a mandelbox map with all three lengths moved at once", () => {
    const transforms: Transform[] = [
      {
        id: 1,
        position: [0.2, -0.1, 0.15],
        rotation: [0.25, 0.4, 0],
        scale: [0.2, 0.2, 0.2],
        variations: [
          {
            type: "mandelbox",
            weight: 0.25,
            minRadius: 0.3,
            fixedRadius: 1.2,
            boxLimit: 0.8,
          },
        ],
      },
      {
        id: 2,
        position: [-0.3, 0.3, -0.2],
        rotation: [0, -0.6, 0.2],
        scale: [0.5, 0.5, 0.5],
      },
    ];
    expect(analyzeSurfaceSystem(transforms).status).not.toBe("ineligible");
    const de = buildSurfaceDE(transforms);
    const cloud = runChaosGame(transforms, 20000, mulberry32(7));
    const rng = mulberry32(0x5f14);
    for (let i = 0; i < 300; i++) {
      const p: Vec3 = [(rng() - 0.5) * 4, (rng() - 0.5) * 4, (rng() - 0.5) * 4];
      const nearest = nearestDistance(cloud, p);
      expect(estimateDistance(de, p)).toBeLessThanOrEqual(nearest + 1e-6);
      expect(estimateDistanceRefined(de, p)).toBeLessThanOrEqual(
        nearest + 1e-6,
      );
    }
  });

  it("stays a lower bound through a fold LENS at non-classic lengths — descendLens has no contraction gate to keep it honest", () => {
    const transforms: Transform[] = [
      {
        id: 1,
        position: [0.4, 0.3, 0.1],
        rotation: [0.2, 0.5, 0],
        scale: [0.5, 0.5, 0.5],
      },
      {
        id: 2,
        position: [-0.4, 0.15, -0.25],
        rotation: [0, -0.6, 0.3],
        scale: [0.48, 0.48, 0.48],
      },
    ];
    const lens: Transform = {
      id: 3,
      position: [0.05, -0.1, 0],
      rotation: [0.1, 0.2, 0],
      scale: [0.9, 0.9, 0.9],
      variations: [
        {
          type: "mandelbox",
          weight: 1.1,
          minRadius: 0.35,
          fixedRadius: 1.3,
          boxLimit: 0.75,
        },
      ],
    };
    expect(analyzeSurfaceSystem(transforms, lens).status).not.toBe(
      "ineligible",
    );
    const de = buildSurfaceDE(transforms, lens);
    const cloud = runChaosGame(transforms, 20000, mulberry32(7), lens);
    const rng = mulberry32(0x5f15);
    for (let i = 0; i < 300; i++) {
      const p: Vec3 = [(rng() - 0.5) * 5, (rng() - 0.5) * 5, (rng() - 0.5) * 5];
      const nearest = nearestDistance(cloud, p);
      expect(estimateDistance(de, p)).toBeLessThanOrEqual(nearest + 1e-6);
      expect(estimateDistanceRefined(de, p)).toBeLessThanOrEqual(
        nearest + 1e-6,
      );
    }
  });

  it("moves the eligibility gate with the magnification — a map that contracts at the classic radii need not at a smaller minRadius", () => {
    // `SPHEREFOLD_LIPSCHITZ` is no longer a constant the gate multiplies; it
    // is `fR²/mR²`, so the same weight and scale fall on either side of
    // CONTRACTION_LIMIT depending on the authored radii (measured:
    // `mandelboxKifs` sits 9% from this seam).
    const at = (minRadius?: number): Transform[] => [
      {
        id: 1,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.2, 0.2, 0.2],
        variations: [{ type: "spherefold", weight: 1, minRadius }],
      },
    ];
    // Classic: 1 x 4 x 0.2 = 0.8, contracts.
    expect(analyzeSurfaceSystem(at()).status).not.toBe("ineligible");
    // mR = 0.25: 1 x 16 x 0.2 = 3.2, does not.
    expect(analyzeSurfaceSystem(at(0.25)).reasons).toContain(
      "map 1 does not contract",
    );
  });
});

describe("fold-radius rescale equivariance", () => {
  // The sharpest check the fold family admits, and the reason the
  // no-fourth-SIZE-field argument could measure anything at all: a uniform
  // rescale is EQUIVARIANT through both folds, so conjugating a system by
  // `p = k·q` gives back the same system with all three lengths and every
  // translation divided by k —
  //
  //     T(p)  = w·V_{mR,fR,wall}(M p + t)
  //     T'(q) = T(k q)/k = w·V_{mR/k, fR/k, wall/k}(M q + t/k)
  //
  // — whose attractor is exactly `A/k`. So `DE'(q)` must equal `DE(k q)/k`
  // to floating point, at every query, and that is an EQUALITY rather than
  // an inequality: it fails in BOTH directions, which the conservatism
  // bounds above cannot do. Every LENGTH the branch algebra reads (`fixedR`,
  // its square and reciprocal, `outputR`, the box wall, the mid guard) is
  // pinned by it; the two dimensionless RATIOS are invariant under the
  // rescale and are pinned by the tightness floors instead.
  //
  // The tolerance is relative and not exact because `buildSurfaceDE` fits
  // its bounding ball from a seeded chaos-game probe whose first point is
  // NOT rescaled — the two clouds converge to proportional within a few
  // warm-up iterations, not identically.
  const K = 2.5;
  /** Measured worst relative disagreement across these four fixtures is
   * 1.9e-3 to 2.6e-3, and it tracks the bounding-ball ratio (0.9974-0.9987)
   * almost exactly — so this is the probe, not the algebra. 1% leaves ~4x
   * margin while staying two orders under the O(1) shift any wrong length
   * produces. */
  const RELATIVE_TOLERANCE = 0.01;

  /** `S` conjugated by `p = k·q`: same linear parts and weights, every
   * translation and every fold length divided by `k`. */
  function rescale(t: Transform, k: number): Transform {
    return {
      ...t,
      position: [t.position[0] / k, t.position[1] / k, t.position[2] / k],
      variations: t.variations?.map((v) => ({
        ...v,
        minRadius: (v.minRadius ?? SPHERE_FOLD_MIN_RADIUS) / k,
        fixedRadius: (v.fixedRadius ?? SPHERE_FOLD_FIXED_RADIUS) / k,
        boxLimit: (v.boxLimit ?? BOX_FOLD_LIMIT) / k,
      })),
    };
  }

  function expectEquivariant(
    transforms: Transform[],
    lens: Transform | null,
    seed: number,
    span: number,
  ): void {
    const de = buildSurfaceDE(transforms, lens);
    const deK = buildSurfaceDE(
      transforms.map((t) => rescale(t, K)),
      lens ? rescale(lens, K) : null,
    );
    const rng = mulberry32(seed);
    let compared = 0;
    for (let i = 0; i < 200; i++) {
      const q: Vec3 = [
        (rng() - 0.5) * span,
        (rng() - 0.5) * span,
        (rng() - 0.5) * span,
      ];
      const scaled: Vec3 = [q[0] * K, q[1] * K, q[2] * K];
      for (const estimate of [estimateDistance, estimateDistanceRefined]) {
        const small = estimate(deK, q);
        const large = estimate(de, scaled) / K;
        if (Math.abs(large) <= 1e-3) continue;
        expect(
          Math.abs(small - large) / Math.abs(large),
          `q=[${q.join(", ")}] ${small} vs ${large}`,
        ).toBeLessThan(RELATIVE_TOLERANCE);
        compared++;
      }
    }
    // Guard against a vacuous pass: the queries must actually reach the
    // descent rather than all bailing out at the sphere gate.
    expect(compared).toBeGreaterThan(100);
  }

  it("holds for a mandelbox map with all three lengths authored", () => {
    expectEquivariant(
      [
        {
          id: 1,
          position: [0.2, -0.1, 0.15],
          rotation: [0.25, 0.4, 0],
          scale: [0.2, 0.2, 0.2],
          variations: [
            {
              type: "mandelbox",
              weight: 0.25,
              minRadius: 0.3,
              fixedRadius: 1.2,
              boxLimit: 0.8,
            },
          ],
        },
        {
          id: 2,
          position: [-0.3, 0.3, -0.2],
          rotation: [0, -0.6, 0.2],
          scale: [0.5, 0.5, 0.5],
        },
      ],
      null,
      0x5f21,
      4,
    );
  });

  it("holds for a spherefold map, where only the radial lengths are in play", () => {
    expectEquivariant(
      [
        {
          id: 1,
          position: [0.1, 0.2, 0.05],
          rotation: [0, 0.35, 0.1],
          scale: [0.35, 0.35, 0.35],
          variations: [
            {
              type: "spherefold",
              weight: 0.6,
              minRadius: 0.7,
              fixedRadius: 1.4,
            },
          ],
        },
        {
          id: 2,
          position: [-0.35, -0.15, 0.2],
          rotation: [0.4, 0, -0.3],
          scale: [0.45, 0.45, 0.45],
        },
      ],
      null,
      0x5f22,
      5,
    );
  });

  it("holds for a boxfold map, where only the wall is in play", () => {
    expectEquivariant(
      [
        {
          id: 1,
          position: [0.15, 0.1, -0.05],
          rotation: [0.2, 0.3, 0],
          scale: [0.6, 0.6, 0.6],
          variations: [{ type: "boxfold", weight: 0.9, boxLimit: 0.6 }],
        },
        {
          id: 2,
          position: [-0.4, 0.2, 0.3],
          rotation: [0, -0.5, 0.25],
          scale: [0.45, 0.45, 0.45],
        },
      ],
      null,
      0x5f23,
      4,
    );
  });

  it("holds at queries within the mid branch's near-origin guard, where it folds a shell bound instead of inverting", () => {
    // The mid branch stops inverting inside `SPHEREFOLD_MID_MIN_R·fR` of the
    // sector origin and folds a shell bound instead. No query drawn across
    // the bounding ball reaches that regime, so it needs probes aimed at the
    // origin — and equivariance is the invariant that still holds there.
    //
    // DISCLOSED LIMIT, measured by mutating each substitution and re-running
    // this file: three of the fold constants are NOT observable through the
    // public estimate on any fixture here, so no test in this describe pins
    // them. The mid guard's THRESHOLD would need a query landing in the thin
    // band between the classic 1e-3 and 1e-3·fR; its SHELL STAND-IN is
    // deliberately loose enough (~|w|·fR) never to be the argmin, which is
    // the whole reason it is safe; and the inner branch's `innerScale` is
    // dominated by that branch's own region floor, which reads `outputR`
    // (pinned) rather than the child position. The inner branch's SIGMA is
    // pinned, and it is the same authored ratio, so a wrong magnification
    // still fails — what is unpinned is only an inconsistent pair no single
    // edit produces. The argument for the mid threshold scaling with fR
    // rather than fR² is therefore dimensional, and lives on the constant.
    expectEquivariant(
      [
        {
          id: 1,
          position: [0.2, -0.1, 0.15],
          rotation: [0.25, 0.4, 0],
          scale: [0.2, 0.2, 0.2],
          variations: [
            {
              type: "mandelbox",
              weight: 0.25,
              minRadius: 0.3,
              fixedRadius: 1.2,
              boxLimit: 0.8,
            },
          ],
        },
        {
          id: 2,
          position: [-0.3, 0.3, -0.2],
          rotation: [0, -0.6, 0.2],
          scale: [0.5, 0.5, 0.5],
        },
      ],
      null,
      0x5f25,
      1e-4,
    );
  });

  it("holds through a fold LENS, whose branches are swept at the query rather than iterated", () => {
    expectEquivariant(
      [
        {
          id: 1,
          position: [0.4, 0.3, 0.1],
          rotation: [0.2, 0.5, 0],
          scale: [0.5, 0.5, 0.5],
        },
        {
          id: 2,
          position: [-0.4, 0.15, -0.25],
          rotation: [0, -0.6, 0.3],
          scale: [0.48, 0.48, 0.48],
        },
      ],
      {
        id: 3,
        position: [0.05, -0.1, 0],
        rotation: [0.1, 0.2, 0],
        scale: [0.9, 0.9, 0.9],
        variations: [
          {
            type: "mandelbox",
            weight: 1.1,
            minRadius: 0.35,
            fixedRadius: 1.3,
            boxLimit: 0.75,
          },
        ],
      },
      0x5f24,
      5,
    );
  });
});

describe("a fold descent with an emitter", () => {
  it("folds the stamp seen through every fold branch it could not prune", () => {
    // A stamp's term is damped to 0.9 of its distance, so it can advance the
    // min where the certificate of the ball around it cannot. The GPU
    // descents fold it there, so a branch-and-bound skip must not drop it.
    const corner = (id: number, position: Vec3): Transform => ({
      id,
      position,
      rotation: [0, 0, 0],
      scale: [0.5, 0.5, 0.5],
    });
    const stamp: Vec3 = [1.2, 0.8, 0];
    const folded: Vec3 = [0.9, 0.1, 0];
    const weight = 0.8;
    const de = buildSurfaceDE(
      [
        { ...corner(1, folded), variations: [{ type: "boxfold", weight }] },
        corner(2, [-0.9, 0.2, 0.3]),
        corner(3, [0, -0.9, 0]),
        {
          ...corner(5, stamp),
          emitter: {
            parts: [
              { primitive: { kind: "sphere", radius: 1 }, combine: "union" },
            ],
          },
        },
      ],
      null,
    );
    const rng = mulberry32(3);
    const axis = (): number => (rng() - 0.5) * 2.4 * de.boundingRadius;
    let worst = -Infinity;
    for (let i = 0; i < 6000; i++) {
      const q: Vec3 = [axis(), axis(), axis()];
      const value = estimateDistance(de, q);
      // Outside the ball the entry bound may be the larger one; it answers.
      const entry =
        Math.hypot(...q.map((x, k) => x - de.boundCenter[k])) -
        de.boundingRadius;
      if (value <= entry + 1e-9) continue;
      const u = q.map((x) => x / weight);
      for (let b = 0; b < 27; b++) {
        const sel = [b % 3, Math.floor(b / 3) % 3, Math.floor(b / 9)];
        // The preimage under identity, the upper wall and the lower wall, and
        // how far the query is from that branch's output slab.
        const pre = u.map((x, k) => [x, 2 - x, -2 - x][sel[k]]);
        const gap = u.map((x, k) =>
          Math.max(0, sel[k] === 2 ? 0 : x - 1, sel[k] === 1 ? 0 : -1 - x),
        );
        if (weight * Math.hypot(...gap) >= value - 1e-9) continue;
        const img = pre.map((x, k) => (x - folded[k]) / 0.5);
        const distance =
          Math.hypot(img[0] - stamp[0], img[1] - stamp[1], img[2] - stamp[2]) -
          0.5;
        worst = Math.max(
          worst,
          value - SHAPE_MARCH_SAFETY * weight * 0.5 * distance,
        );
      }
    }
    expect(worst).toBeLessThan(1e-9);
  });
});

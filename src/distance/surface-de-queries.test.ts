import type { Transform } from "../shape/types";
import {
  sierpinskiTetrahedron,
  defaultTransforms,
  mengerSponge,
} from "../examples/presets-flakes";
import { buildSurfaceDE } from "./surface-de-build";
import { runChaosGame } from "../chaos/chaos-game";
import { mulberry32 } from "../shape/rng";
import type { Vec3 } from "../shape/vec";
import { estimateDistance, estimateDistanceRefined } from "./surface-de";
import { nearestDistance } from "./surface-de.fixture";
import { applyAffine } from "../shape/affine";

/** Sierpinski tetrahedron with an anisotropic y-scale (0.25 instead of the
 * uniform 0.5), shared by the "degraded" eligibility/estimate tests. */
function anisotropicSierpinski(): Transform[] {
  return sierpinskiTetrahedron().map((t): Transform => ({
    ...t,
    scale: [0.5, 0.25, 0.5],
  }));
}

/** Value at percentile `frac` (0..1) of an ascending-sorted array —
 * nearest-rank, matching how the tightness thresholds below were measured. */
function percentile(sortedAscending: number[], frac: number): number {
  return sortedAscending[Math.floor(frac * (sortedAscending.length - 1))];
}

describe("estimateDistance on sierpinskiTetrahedron", () => {
  it("stays within 0.05 of the attractor for points sampled on it", () => {
    const transforms = sierpinskiTetrahedron();
    const de = buildSurfaceDE(transforms);
    const cloud = runChaosGame(transforms, 20000, mulberry32(42));
    for (let i = 0; i < 200; i++) {
      const idx = (i * 97) % cloud.count;
      const p: Vec3 = [
        cloud.positions[idx * 3],
        cloud.positions[idx * 3 + 1],
        cloud.positions[idx * 3 + 2],
      ];
      expect(estimateDistance(de, p)).toBeLessThanOrEqual(0.05);
    }
  });

  it("never exceeds the brute-force nearest sampled distance, for every probe", () => {
    const transforms = sierpinskiTetrahedron();
    const de = buildSurfaceDE(transforms);
    const cloud = runChaosGame(transforms, 20000, mulberry32(7));
    const rng = mulberry32(1234);
    for (let i = 0; i < 300; i++) {
      const p: Vec3 = [(rng() - 0.5) * 3, (rng() - 0.5) * 3, (rng() - 0.5) * 3];
      const nearest = nearestDistance(cloud, p);
      expect(estimateDistance(de, p)).toBeLessThanOrEqual(nearest + 1e-6);
    }
  });

  it("stays within a bounded fraction of the true nearest distance (not a uselessly slack bound)", () => {
    const transforms = sierpinskiTetrahedron();
    const de = buildSurfaceDE(transforms);
    const cloud = runChaosGame(transforms, 20000, mulberry32(7));
    const rng = mulberry32(1234);
    const ratios: number[] = [];
    for (let i = 0; i < 300; i++) {
      const p: Vec3 = [(rng() - 0.5) * 3, (rng() - 0.5) * 3, (rng() - 0.5) * 3];
      const nearest = nearestDistance(cloud, p);
      if (nearest > 0.02 && nearest < 1) {
        const d = estimateDistance(de, p);
        ratios.push(Math.max(d, 0) / nearest);
      }
    }
    ratios.sort((a, b) => a - b);
    expect(percentile(ratios, 0.1)).toBeGreaterThan(0.25);
    expect(percentile(ratios, 0.5)).toBeGreaterThan(0.5);
  });

  it("crosses the central void rather than stalling at a non-positive bound", () => {
    const de = buildSurfaceDE(sierpinskiTetrahedron());
    expect(estimateDistance(de, [0, -0.1, 0])).toBeGreaterThan(0);
  });

  it("bounds a far-away point by the padded bounding sphere", () => {
    const de = buildSurfaceDE(sierpinskiTetrahedron());
    const R = de.boundingRadius;
    const d = estimateDistance(de, [10 * R, 0, 0]);
    expect(d).toBeGreaterThanOrEqual(9 * R - 1e-9);
    expect(d).toBeLessThanOrEqual(11 * R);
  });
});

describe("estimateDistance on an anisotropic system", () => {
  it("stays within 0.05 of the attractor despite the non-uniform scale", () => {
    const transforms = anisotropicSierpinski();
    const de = buildSurfaceDE(transforms);
    const cloud = runChaosGame(transforms, 20000, mulberry32(42));
    for (let i = 0; i < 200; i++) {
      const idx = (i * 97) % cloud.count;
      const p: Vec3 = [
        cloud.positions[idx * 3],
        cloud.positions[idx * 3 + 1],
        cloud.positions[idx * 3 + 2],
      ];
      expect(estimateDistance(de, p)).toBeLessThanOrEqual(0.05);
    }
  });

  it("never exceeds the brute-force nearest sampled distance, for every probe", () => {
    const transforms = anisotropicSierpinski();
    const de = buildSurfaceDE(transforms);
    const cloud = runChaosGame(transforms, 20000, mulberry32(7));
    const rng = mulberry32(1234);
    for (let i = 0; i < 300; i++) {
      const p: Vec3 = [(rng() - 0.5) * 3, (rng() - 0.5) * 3, (rng() - 0.5) * 3];
      const nearest = nearestDistance(cloud, p);
      expect(estimateDistance(de, p)).toBeLessThanOrEqual(nearest + 1e-6);
    }
  });
});

describe("estimateDistance beam descent", () => {
  it("buildSurfaceDE always builds beamWidth 4 — the paired chains plus the rank-3/4 validity slots", () => {
    const de = buildSurfaceDE(sierpinskiTetrahedron());
    expect(de.beamWidth).toBe(4);
  });

  it("holds for the 3D mirror of doubleRotation's profile: no jittered query exceeds the cloud-distance bound", () => {
    // The 3D mirror of the 4D `doubleRotation` preset's profile (2 maps,
    // weight 6:1, sigma 0.93 vs 0.22 — see `surface-de-4d.test.ts`'s
    // doubleRotation descent-depth-stress tests for the 4D original this
    // mirrors). Its slowest map (sigma 0.93) drives maxDepth to 127
    // levels (the full formula depth under the MAX_DESCENT_DEPTH
    // ceiling), same as that 4D twin's depth-stress test — so this uses
    // the same 1e-6 tolerance that test documents an accumulated fp-noise
    // floor for, looser than the other estimateDistance tests above.
    const transforms: Transform[] = [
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
    const de = buildSurfaceDE(transforms);
    const cloud = runChaosGame(transforms, 20000, mulberry32(1));
    const jitterRng = mulberry32(2);
    const queries: Vec3[] = [];
    for (let i = 0; i < cloud.count; i += 40) {
      queries.push([
        cloud.positions[i * 3] + (jitterRng() - 0.5) * 0.3,
        cloud.positions[i * 3 + 1] + (jitterRng() - 0.5) * 0.3,
        cloud.positions[i * 3 + 2] + (jitterRng() - 0.5) * 0.3,
      ]);
    }
    for (const q of queries) {
      const nearest = nearestDistance(cloud, q);
      expect(estimateDistance(de, q)).toBeLessThanOrEqual(nearest + 1e-6);
    }
  });

  it("overshoots somewhere on the same queries when forced to beamWidth 1 — the overshoot the beam repairs", () => {
    // Same profile and query construction as the fix test above, forced
    // back to beamWidth 1 (the old single-chain algorithm). Measured (this
    // exact profile, this test's cloud/query construction): max excess
    // ~26% of R — the same order of magnitude as the module doc's own
    // harness figure for this profile (worst measured case across every
    // system it tried, ~19% of R over a broader query sweep).
    const transforms: Transform[] = [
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
    const de = { ...buildSurfaceDE(transforms), beamWidth: 1 as const };
    const cloud = runChaosGame(transforms, 20000, mulberry32(1));
    const jitterRng = mulberry32(2);
    const queries: Vec3[] = [];
    for (let i = 0; i < cloud.count; i += 40) {
      queries.push([
        cloud.positions[i * 3] + (jitterRng() - 0.5) * 0.3,
        cloud.positions[i * 3 + 1] + (jitterRng() - 0.5) * 0.3,
        cloud.positions[i * 3 + 2] + (jitterRng() - 0.5) * 0.3,
      ]);
    }
    const violatesSomewhere = queries.some((q) => {
      const nearest = nearestDistance(cloud, q);
      return estimateDistance(de, q) > nearest + 1e-9;
    });
    expect(violatesSomewhere).toBe(true);
  });
});

// -----------------------------------------------------------------------
// estimateDistanceRefined (the 4D spike's ghost-eliminator ported
// down; see the module doc's refined-certificates paragraph): one extra
// Hutchinson level applied to escaped-sibling certificates before they
// freeze, lifting the barely-escaped near-zero bounds the marcher
// false-hit as smooth "balloon" membranes across attractor voids. The GLSL
// tracer mirrors THIS estimator; the plain one stays as the mechanism seam.
// -----------------------------------------------------------------------
describe("estimateDistanceRefined never falls below the base estimate", () => {
  it("holds for sierpinskiTetrahedron across jittered, uniform, and on-cloud queries", () => {
    const transforms = sierpinskiTetrahedron();
    const de = buildSurfaceDE(transforms);
    const cloud = runChaosGame(transforms, 20000, mulberry32(42));
    const rng = mulberry32(9);
    const queries: Vec3[] = [];
    for (let i = 0; i < 60; i++) {
      const idx = (i * 331) % cloud.count;
      queries.push([
        cloud.positions[idx * 3] + (rng() - 0.5) * 0.3,
        cloud.positions[idx * 3 + 1] + (rng() - 0.5) * 0.3,
        cloud.positions[idx * 3 + 2] + (rng() - 0.5) * 0.3,
      ]);
    }
    for (let i = 0; i < 40; i++) {
      queries.push([(rng() - 0.5) * 3, (rng() - 0.5) * 3, (rng() - 0.5) * 3]);
    }
    for (let i = 0; i < 20; i++) {
      const idx = (i * 977) % cloud.count;
      queries.push([
        cloud.positions[idx * 3],
        cloud.positions[idx * 3 + 1],
        cloud.positions[idx * 3 + 2],
      ]);
    }
    for (const q of queries) {
      expect(estimateDistanceRefined(de, q)).toBeGreaterThanOrEqual(
        estimateDistance(de, q) - 1e-12,
      );
    }
  });
});

describe("estimateDistanceRefined validity (never exceeds the true distance to a sampled cloud)", () => {
  it("holds for sierpinskiTetrahedron across uniform probes", () => {
    const transforms = sierpinskiTetrahedron();
    const de = buildSurfaceDE(transforms);
    const cloud = runChaosGame(transforms, 20000, mulberry32(7));
    const rng = mulberry32(1234);
    for (let i = 0; i < 300; i++) {
      const p: Vec3 = [(rng() - 0.5) * 3, (rng() - 0.5) * 3, (rng() - 0.5) * 3];
      const nearest = nearestDistance(cloud, p);
      expect(estimateDistanceRefined(de, p)).toBeLessThanOrEqual(
        nearest + 1e-6,
      );
    }
  });

  it("on a kaleidoscope system, keeps strict validity at the built width while eliminating the base estimator's balloons", () => {
    // 3D-specific coverage the 4D suite has no analogue for: the refined
    // inner sweep runs over every (sector, base map) pair — 3 x 4 = 12
    // branches here — and kaleidoscope sectors only exist in this module.
    // Order 3 triples
    // every branch, so levels with >= 3 simultaneous in-sphere branches are
    // common — the validity-slot drop class. Before the width-4 slots
    // this construction measured the disclosed TRADE (refined: 0 ghosts but
    // 2/200 probes overshooting <= 0.0465 = 2.6%R); with them it measures
    // CLEAN — sierpinski's maps all translate, so no branch norms tie
    // exactly and rank-3/4 coverage repairs every drop (the tie-tree
    // residual needs zero-translation copies; see the module doc). Measured
    // on this exact cloud/probe stream at the built width:
    //   base:    4/140 genuine-void probes read under the 0.01R marcher
    //            proxy — balloons on the symmetric render
    //   refined: 0 overshoots (was 2/200 at width 2), 0 ghosts, min void
    //            estimate 0.0431 vs the 0.0176 hit floor
    // The 1e-6 tolerance is the deep-descent fp-noise allowance the beam
    // tests above document.
    const transforms = sierpinskiTetrahedron();
    const symmetry = { order: 3, plane: "xy" } as const;
    const de = buildSurfaceDE(transforms, null, symmetry);
    const R = de.boundingRadius;
    // Density is the subject: `baseGhosts` counts probes the cloud calls
    // genuinely void (nearest > 0.05R) where the base estimator false-hits,
    // and a sparse cloud misclassifies near-attractor points as void from
    // sampling gaps alone — measured at 80k, one probe's refined estimate
    // (0.0142) landed just under the 0.01R floor once its "far" classification
    // stopped being reliable at that density. Kept well above the 20k default
    // (still 1.5x down from the 300k this once built).
    const cloud = runChaosGame(
      transforms,
      200000,
      mulberry32(7),
      null,
      symmetry,
    );
    const rng = mulberry32(1234);
    let baseGhosts = 0;
    for (let i = 0; i < 200; i++) {
      const p: Vec3 = [(rng() - 0.5) * 3, (rng() - 0.5) * 3, (rng() - 0.5) * 3];
      const nearest = nearestDistance(cloud, p);
      const refined = estimateDistanceRefined(de, p);
      expect(refined).toBeLessThanOrEqual(nearest + 1e-6);
      if (nearest > 0.05 * R) {
        if (estimateDistance(de, p) < 0.01 * R) baseGhosts++;
        expect(refined).toBeGreaterThanOrEqual(0.01 * R);
      }
    }
    expect(baseGhosts).toBeGreaterThan(0);
  });

  it("holds at the built width on the doubleRotation-mirror profile — refinement does not reopen the branch-selection overshoot the beam closed", () => {
    // The scary interaction, pinned: refinement RAISES certificates, and on
    // profiles where descent drops in-sphere branches a raised min
    // can expose more of the drop's invalidity — the 4D spike measured exactly
    // that at width 1 in 4D. At the BUILT width the beam keeps this
    // profile clean, refined or not (harness at width 4, depth 127:
    // viol=66 exact-class @3.2e-8 fp noise, maxExcess 0.0%R). Same
    // 127-level depth and 1e-6 tolerance as the base estimator's beam
    // tests above.
    const transforms: Transform[] = [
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
    const de = buildSurfaceDE(transforms);
    const cloud = runChaosGame(transforms, 20000, mulberry32(1));
    const jitterRng = mulberry32(2);
    for (let i = 0; i < cloud.count; i += 40) {
      const q: Vec3 = [
        cloud.positions[i * 3] + (jitterRng() - 0.5) * 0.3,
        cloud.positions[i * 3 + 1] + (jitterRng() - 0.5) * 0.3,
        cloud.positions[i * 3 + 2] + (jitterRng() - 0.5) * 0.3,
      ];
      const nearest = nearestDistance(cloud, q);
      expect(estimateDistanceRefined(de, q)).toBeLessThanOrEqual(
        nearest + 1e-6,
      );
    }
  });
});

// -----------------------------------------------------------------------
// Rank-3/4 validity slots (widths 3/4): a second insert-shift ladder holds
// each level's rank-3/4 candidates, which continue as extra chains ONLY
// while in-sphere — the branches that carry no positive certificate, whose
// silent drop was width 2's measured invalidity (3+ simultaneous in-sphere
// branches: jerusalem 3.6%R, sigma >= 0.96 ~2%R). The sigma-0.96 2-map
// profile pins the mechanism at its sharpest: with m = 2 a level exposes at
// most 4 candidates, so width 4's coverage is EXHAUSTIVE — nothing in-sphere
// can ever drop — while width 2 measurably overshoots on the same queries.
// -----------------------------------------------------------------------
describe("validity slots on the sigma-0.96 slow-map profile", () => {
  function sigma096Profile(): Transform[] {
    return [
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0.55],
        scale: [0.96, 0.96, 0.96],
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

  it("holds at the built width: no jittered query exceeds the cloud-distance bound", () => {
    // Same construction and 1e-6 deep-descent fp-noise tolerance as the
    // beam tests above, one sigma notch up (0.93 -> 0.96) — the
    // notch where sigma clamps at the MAX_DESCENT_DEPTH ceiling (128) and
    // the harness measured width 2 retaining ~2%R real excess (55 refined
    // violations @2.3e-2) while width 4 collapses the real excess to 0
    // (31 surviving counts, all sub-5e-7 fp noise; CLOUD=300k).
    const transforms = sigma096Profile();
    const de = buildSurfaceDE(transforms);
    const cloud = runChaosGame(transforms, 20000, mulberry32(1));
    const jitterRng = mulberry32(2);
    for (let i = 0; i < cloud.count; i += 40) {
      const q: Vec3 = [
        cloud.positions[i * 3] + (jitterRng() - 0.5) * 0.3,
        cloud.positions[i * 3 + 1] + (jitterRng() - 0.5) * 0.3,
        cloud.positions[i * 3 + 2] + (jitterRng() - 0.5) * 0.3,
      ];
      const nearest = nearestDistance(cloud, q);
      expect(estimateDistanceRefined(de, q)).toBeLessThanOrEqual(
        nearest + 1e-6,
      );
    }
  });

  it("overshoots somewhere on the same queries when forced back to beamWidth 2 — the drop the validity slots repair", () => {
    const transforms = sigma096Profile();
    const de = { ...buildSurfaceDE(transforms), beamWidth: 2 as const };
    const cloud = runChaosGame(transforms, 20000, mulberry32(1));
    const jitterRng = mulberry32(2);
    const queries: Vec3[] = [];
    for (let i = 0; i < cloud.count; i += 40) {
      queries.push([
        cloud.positions[i * 3] + (jitterRng() - 0.5) * 0.3,
        cloud.positions[i * 3 + 1] + (jitterRng() - 0.5) * 0.3,
        cloud.positions[i * 3 + 2] + (jitterRng() - 0.5) * 0.3,
      ]);
    }
    const violatesSomewhere = queries.some((q) => {
      const nearest = nearestDistance(cloud, q);
      return estimateDistanceRefined(de, q) > nearest + 1e-9;
    });
    expect(violatesSomewhere).toBe(true);
  });
});

describe("estimateDistanceRefined collapses a measured balloon point the base estimator false-hits", () => {
  it("clears the sierpinski central-void probe that rendered as a membrane across the cavity", () => {
    // Pinned from the refinement finder (cloud mulberry32(101)/300_000, uniform
    // probe stream mulberry32(3), probe #140): a genuine void point in the
    // tetrahedron's central cavity — the smooth membrane the surface render
    // visibly painted across it. Measured (this build, bit-exact to
    // R = 1.7736184730150315):
    //   width-2 base    = 0.010280685515655863  (< 0.01*R = 0.0177...: a
    //                     marcher false-hit — the balloon)
    //   width-2 refined = 0.2739168941440459    (clears eps_hit 15x over)
    //   true nearest sampled distance = 0.3634189034867699 (20% of R)
    const de = buildSurfaceDE(sierpinskiTetrahedron());
    const p: Vec3 = [
      0.20299153421451924, -0.2487552135097045, -0.019194388149953938,
    ];
    expect(estimateDistance(de, p)).toBeLessThan(0.01 * de.boundingRadius);
    expect(estimateDistanceRefined(de, p)).toBeGreaterThan(0.1);
  });

  it("clears a default-preset void probe the same way", () => {
    // Same finder, default preset, probe #464. Measured: base
    // 0.014314948609363665 (< 0.01*R = 0.01792...), refined
    // 0.09926437339620453, true nearest sampled distance 0.229 (13% of R).
    const de = buildSurfaceDE(defaultTransforms());
    const p: Vec3 = [
      -0.03995422658712331, -0.12167598089345305, -0.1888897693966145,
    ];
    expect(estimateDistance(de, p)).toBeLessThan(0.01 * de.boundingRadius);
    expect(estimateDistanceRefined(de, p)).toBeGreaterThan(0.05);
  });
});

// estimateDistanceRefined's early-out cutoff. The march needs a
// HIT DECISION, not a distance, so it hands the DE its acceptance epsilon
// and the descent may stop once the value it would return is already below
// it. Two properties carry the whole contract, and every test below asserts
// both over a spread of probe distances:
//   (A) a returned value >= cutoff EQUALS the cutoff-0 result bit-for-bit
//       — step sizes above the hit threshold never drift;
//   (B) a returned value < cutoff implies the cutoff-0 result is < cutoff
//       — the hit verdict is identical: no false hit, no lost hit.
// The trap the exits are placed against: `best` must only ever be tested
// AFTER a fold settles it (refined, on this path). Exiting on a raw
// pre-refinement certificate would re-open the balloon ghosts refinement
// killed, which the directed void tests at the end of this section pin.
describe("estimateDistanceRefined early-out cutoff", () => {
  it("runs the full descent for a cutoff too small to fire, bit-for-bit", () => {
    // The claim the `cutoff = 0` default makes, stated against a DIFFERENT
    // call: every exit is guarded `cutoff > 0 && best < cutoff`, so a cutoff
    // below every value the descent can report has to be a no-op. Comparing
    // the default-arg call against an explicit `0` would be the identical
    // call on both sides and could not fail.
    const de = buildSurfaceDE(sierpinskiTetrahedron());
    const rng = mulberry32(11);
    const tiny = 1e-12 * de.boundingRadius;
    for (let i = 0; i < 60; i++) {
      const p: Vec3 = [(rng() - 0.5) * 4, (rng() - 0.5) * 4, (rng() - 0.5) * 4];
      const full = estimateDistanceRefined(de, p);
      // Keeps the equality below from passing vacuously off an exit that
      // COULD have fired: no probe here sits within `tiny` of the set.
      expect(full).toBeGreaterThan(tiny);
      expect(estimateDistanceRefined(de, p, tiny)).toBe(full);
    }
  });

  it("holds both properties on sierpinskiTetrahedron across on-surface, near and far probes", () => {
    const transforms = sierpinskiTetrahedron();
    const de = buildSurfaceDE(transforms);
    const cloud = runChaosGame(transforms, 20000, mulberry32(1));
    const rng = mulberry32(4242);
    const probes: Vec3[] = [];
    for (let i = 0; i < 40; i++) {
      const idx = Math.floor(rng() * cloud.count);
      const jitter = [0.004, 0.05, 0.4][i % 3];
      probes.push([
        cloud.positions[idx * 3] + (rng() - 0.5) * jitter,
        cloud.positions[idx * 3 + 1] + (rng() - 0.5) * jitter,
        cloud.positions[idx * 3 + 2] + (rng() - 0.5) * jitter,
      ]);
    }
    for (let i = 0; i < 20; i++) {
      probes.push([(rng() - 0.5) * 4, (rng() - 0.5) * 4, (rng() - 0.5) * 4]);
    }
    const cutoffs = [1e-4, 1e-2, 5e-2, 2e-1].map((f) => f * de.boundingRadius);
    let earlyExits = 0;
    for (const p of probes) {
      const full = estimateDistanceRefined(de, p);
      for (const cutoff of cutoffs) {
        const value = estimateDistanceRefined(de, p, cutoff);
        // An early exit can only stop the running min from falling further,
        // so it never reports LESS distance than the full descent.
        expect(value).toBeGreaterThanOrEqual(full);
        if (value >= cutoff) expect(value).toBe(full);
        else expect(full).toBeLessThan(cutoff);
        if (value !== full) earlyExits++;
      }
    }
    // Pins the mechanism as live: a cutoff that never fires would satisfy
    // both properties vacuously.
    expect(earlyExits).toBeGreaterThan(0);
  });

  it("holds both properties on mengerSponge, whose 20 maps make every level's fold sweep wide", () => {
    const transforms = mengerSponge();
    const de = buildSurfaceDE(transforms);
    const cloud = runChaosGame(transforms, 20000, mulberry32(1));
    const rng = mulberry32(909);
    const probes: Vec3[] = [];
    for (let i = 0; i < 30; i++) {
      const idx = Math.floor(rng() * cloud.count);
      const jitter = [0.004, 0.05, 0.4][i % 3];
      probes.push([
        cloud.positions[idx * 3] + (rng() - 0.5) * jitter,
        cloud.positions[idx * 3 + 1] + (rng() - 0.5) * jitter,
        cloud.positions[idx * 3 + 2] + (rng() - 0.5) * jitter,
      ]);
    }
    for (let i = 0; i < 15; i++) {
      probes.push([(rng() - 0.5) * 4, (rng() - 0.5) * 4, (rng() - 0.5) * 4]);
    }
    const cutoffs = [1e-4, 1e-2, 5e-2, 2e-1].map((f) => f * de.boundingRadius);
    let earlyExits = 0;
    for (const p of probes) {
      const full = estimateDistanceRefined(de, p);
      for (const cutoff of cutoffs) {
        const value = estimateDistanceRefined(de, p, cutoff);
        expect(value).toBeGreaterThanOrEqual(full);
        if (value >= cutoff) expect(value).toBe(full);
        else expect(full).toBeLessThan(cutoff);
        if (value !== full) earlyExits++;
      }
    }
    expect(earlyExits).toBeGreaterThan(0);
  });

  it("holds both properties on the doubleRotation-mirror profile, whose slow map descends all 127 levels", () => {
    // The profile the early-out is FOR: sigma 0.93 pushes the depth cap to
    // 127 levels, so a probe that settles its min early otherwise pays the
    // whole descent. Same two maps as the refined-beam test above.
    const transforms: Transform[] = [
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
    const de = buildSurfaceDE(transforms);
    const cloud = runChaosGame(transforms, 20000, mulberry32(1));
    const rng = mulberry32(77);
    const probes: Vec3[] = [];
    for (let i = 0; i < 30; i++) {
      const idx = Math.floor(rng() * cloud.count);
      const jitter = [0.004, 0.05, 0.4][i % 3];
      probes.push([
        cloud.positions[idx * 3] + (rng() - 0.5) * jitter,
        cloud.positions[idx * 3 + 1] + (rng() - 0.5) * jitter,
        cloud.positions[idx * 3 + 2] + (rng() - 0.5) * jitter,
      ]);
    }
    for (let i = 0; i < 15; i++) {
      probes.push([(rng() - 0.5) * 4, (rng() - 0.5) * 4, (rng() - 0.5) * 4]);
    }
    const cutoffs = [1e-4, 1e-2, 5e-2, 2e-1].map((f) => f * de.boundingRadius);
    let earlyExits = 0;
    for (const p of probes) {
      const full = estimateDistanceRefined(de, p);
      for (const cutoff of cutoffs) {
        const value = estimateDistanceRefined(de, p, cutoff);
        expect(value).toBeGreaterThanOrEqual(full);
        if (value >= cutoff) expect(value).toBe(full);
        else expect(full).toBeLessThan(cutoff);
        if (value !== full) earlyExits++;
      }
    }
    expect(earlyExits).toBeGreaterThan(0);
  });

  it("holds both properties on a kaleidoscope-expanded sierpinski, where every level folds rotated copies too", () => {
    const transforms = sierpinskiTetrahedron();
    const symmetry = { order: 3, plane: "xy" } as const;
    const de = buildSurfaceDE(transforms, null, symmetry);
    const cloud = runChaosGame(
      transforms,
      20000,
      mulberry32(1),
      null,
      symmetry,
    );
    const rng = mulberry32(31337);
    const probes: Vec3[] = [];
    for (let i = 0; i < 30; i++) {
      const idx = Math.floor(rng() * cloud.count);
      const jitter = [0.004, 0.05, 0.4][i % 3];
      probes.push([
        cloud.positions[idx * 3] + (rng() - 0.5) * jitter,
        cloud.positions[idx * 3 + 1] + (rng() - 0.5) * jitter,
        cloud.positions[idx * 3 + 2] + (rng() - 0.5) * jitter,
      ]);
    }
    for (let i = 0; i < 15; i++) {
      probes.push([(rng() - 0.5) * 4, (rng() - 0.5) * 4, (rng() - 0.5) * 4]);
    }
    const cutoffs = [1e-4, 1e-2, 5e-2, 2e-1].map((f) => f * de.boundingRadius);
    let earlyExits = 0;
    for (const p of probes) {
      const full = estimateDistanceRefined(de, p);
      for (const cutoff of cutoffs) {
        const value = estimateDistanceRefined(de, p, cutoff);
        expect(value).toBeGreaterThanOrEqual(full);
        if (value >= cutoff) expect(value).toBe(full);
        else expect(full).toBeLessThan(cutoff);
        if (value !== full) earlyExits++;
      }
    }
    expect(earlyExits).toBeGreaterThan(0);
  });

  it("holds both properties through a final-transform lens, where the cutoff is compared in lensed units", () => {
    // The lens is the one place the exit test is not just `best < cutoff`:
    // the descent works in RAW attractor units and the caller's epsilon is
    // in VISIBLE ones, so both the running min and the depth-0 sphere floor
    // have to be scaled by the lens before either is compared.
    const transforms = sierpinskiTetrahedron();
    const finalTransform: Transform = {
      id: 99,
      position: [0.3, -0.2, 0.1],
      rotation: [0.4, 0.2, -0.3],
      scale: [0.8, 0.8, 0.8],
    };
    const de = buildSurfaceDE(transforms, finalTransform);
    const cloud = runChaosGame(
      transforms,
      20000,
      mulberry32(1),
      finalTransform,
    );
    const rng = mulberry32(5150);
    const probes: Vec3[] = [];
    for (let i = 0; i < 30; i++) {
      const idx = Math.floor(rng() * cloud.count);
      const jitter = [0.004, 0.05, 0.4][i % 3];
      probes.push([
        cloud.positions[idx * 3] + (rng() - 0.5) * jitter,
        cloud.positions[idx * 3 + 1] + (rng() - 0.5) * jitter,
        cloud.positions[idx * 3 + 2] + (rng() - 0.5) * jitter,
      ]);
    }
    for (let i = 0; i < 15; i++) {
      probes.push([(rng() - 0.5) * 4, (rng() - 0.5) * 4, (rng() - 0.5) * 4]);
    }
    const cutoffs = [1e-4, 1e-2, 5e-2, 2e-1].map((f) => f * de.boundingRadius);
    let earlyExits = 0;
    for (const p of probes) {
      const full = estimateDistanceRefined(de, p);
      for (const cutoff of cutoffs) {
        const value = estimateDistanceRefined(de, p, cutoff);
        expect(value).toBeGreaterThanOrEqual(full);
        if (value >= cutoff) expect(value).toBe(full);
        else expect(full).toBeLessThan(cutoff);
        if (value !== full) earlyExits++;
      }
    }
    expect(earlyExits).toBeGreaterThan(0);
  });

  it("does not false-hit the sierpinski void probe at a cutoff above its plain-certificate dip", () => {
    // The ghost class refinement killed, aimed straight at the early-out: at
    // this void point the PLAIN certificates dip to 0.0103 while the refined
    // descent settles at 0.2739 (the fixture two describes up). A cutoff of
    // 0.05 sits between them, so an exit that fired on a raw pre-refinement
    // certificate would return under 0.05 — a balloon membrane across the
    // cavity. Fully refined, the value is above the cutoff and property (A)
    // demands it be the full result, bit for bit.
    const de = buildSurfaceDE(sierpinskiTetrahedron());
    const p: Vec3 = [
      0.20299153421451924, -0.2487552135097045, -0.019194388149953938,
    ];
    expect(estimateDistance(de, p)).toBeLessThan(0.05);
    expect(estimateDistanceRefined(de, p, 0.05)).toBe(
      estimateDistanceRefined(de, p),
    );
    expect(estimateDistanceRefined(de, p, 0.05)).toBeGreaterThan(0.1);
  });

  it("does not false-hit the default-preset void probe at a cutoff above its plain-certificate dip", () => {
    // Same shape on the default preset: plain certificates dip to 0.0143,
    // refined settles at 0.0993, so a cutoff of 0.03 separates them.
    const de = buildSurfaceDE(defaultTransforms());
    const p: Vec3 = [
      -0.03995422658712331, -0.12167598089345305, -0.1888897693966145,
    ];
    expect(estimateDistance(de, p)).toBeLessThan(0.03);
    expect(estimateDistanceRefined(de, p, 0.03)).toBe(
      estimateDistanceRefined(de, p),
    );
    expect(estimateDistanceRefined(de, p, 0.03)).toBeGreaterThan(0.05);
  });
});

// The depth-0 sphere floor's own unconditional exit: once `best`
// falls to or below `sphereBound`, descentValue's `max(best, sphereBound)`
// clamp is already pinned there, and `best` only ever falls further from a
// fold — so the descent may return the instant that happens, no cutoff
// required. That makes the exit value-exact for EVERY caller, unlike the
// cutoff exit above (exact only at or above the cutoff), but it
// also makes it value-INVISIBLE: the returned number is identical whether
// or not the exit fired. There is deliberately no "did it fire" counter
// below — the tests instead pin the invariant the exit leans on (the
// return never drops below the floor) and re-run the cutoff
// contract over probe corpora biased into the region where the new exit
// actually triggers.
describe("estimateDistanceRefined sphere-floor pin", () => {
  it("never returns below the depth-0 sphere floor, for probes inside, near and beyond the bounding sphere", () => {
    const transforms = sierpinskiTetrahedron();
    const de = buildSurfaceDE(transforms);
    const cloud = runChaosGame(transforms, 20000, mulberry32(1));
    const rng = mulberry32(7331);
    const probes: Vec3[] = [];
    // On-surface, jittered — the part-1 cloud+jitter pattern.
    for (let i = 0; i < 20; i++) {
      const idx = Math.floor(rng() * cloud.count);
      const jitter = [0.004, 0.05, 0.4][i % 3];
      probes.push([
        cloud.positions[idx * 3] + (rng() - 0.5) * jitter,
        cloud.positions[idx * 3 + 1] + (rng() - 0.5) * jitter,
        cloud.positions[idx * 3 + 2] + (rng() - 0.5) * jitter,
      ]);
    }
    // Uniform box probes.
    for (let i = 0; i < 15; i++) {
      probes.push([(rng() - 0.5) * 4, (rng() - 0.5) * 4, (rng() - 0.5) * 4]);
    }
    // Outside the bounding sphere, 1.05-3x its radius, random directions.
    for (let i = 0; i < 25; i++) {
      const dx = rng() - 0.5;
      const dy = rng() - 0.5;
      const dz = rng() - 0.5;
      const n = Math.hypot(dx, dy, dz) || 1;
      const radius = (1.05 + rng() * 1.95) * de.boundingRadius;
      probes.push([(dx / n) * radius, (dy / n) * radius, (dz / n) * radius]);
    }
    for (const p of probes) {
      // The exact prologue formula (`descend`'s `startR`), not Math.hypot —
      // the assertion below is bit-exact, so it must match the arithmetic
      // the descent itself runs, not a merely-equivalent one.
      const floor =
        Math.sqrt(p[0] * p[0] + p[1] * p[1] + p[2] * p[2]) - de.boundingRadius;
      expect(estimateDistance(de, p)).toBeGreaterThanOrEqual(floor);
      expect(estimateDistanceRefined(de, p)).toBeGreaterThanOrEqual(floor);
    }
  });

  it("computes the floor in lensed units when a final transform is present", () => {
    const transforms = sierpinskiTetrahedron();
    const finalTransform: Transform = {
      id: 99,
      position: [0.3, -0.2, 0.1],
      rotation: [0.4, 0.2, -0.3],
      scale: [0.8, 0.8, 0.8],
    };
    const de = buildSurfaceDE(transforms, finalTransform);
    const f = de.final;
    if (!f) throw new Error("expected a final-transform lens");
    const rng = mulberry32(24601);
    for (let i = 0; i < 12; i++) {
      const dx = rng() - 0.5;
      const dy = rng() - 0.5;
      const dz = rng() - 0.5;
      const n = Math.hypot(dx, dy, dz) || 1;
      const radius = (1.2 + rng() * 1.8) * de.visibleBoundingRadius;
      const p: Vec3 = [(dx / n) * radius, (dy / n) * radius, (dz / n) * radius];
      // The descend prologue's lens step, verbatim: row-major 3x3 invM
      // then invT, THEN the norm — matching order matters for bit-exactness.
      const qx =
        f.invM[0] * p[0] + f.invM[1] * p[1] + f.invM[2] * p[2] + f.invT[0];
      const qy =
        f.invM[3] * p[0] + f.invM[4] * p[1] + f.invM[5] * p[2] + f.invT[1];
      const qz =
        f.invM[6] * p[0] + f.invM[7] * p[1] + f.invM[8] * p[2] + f.invT[2];
      const lensedR = Math.sqrt(qx * qx + qy * qy + qz * qz);
      const floor = (lensedR - de.boundingRadius) * f.sigmaMin;
      expect(estimateDistanceRefined(de, p)).toBeGreaterThanOrEqual(floor);
    }
  });

  it("keeps both cutoff properties on the slow-descending two-map profile when probes are biased outside the bounding sphere", () => {
    // Same two maps as the cutoff doubleRotation-mirror test above: sigma
    // 0.93 pushes the depth cap to 127 levels, so this is where an exit
    // that fires early skips the most descent.
    const transforms: Transform[] = [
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
    const de = buildSurfaceDE(transforms);
    const cloud = runChaosGame(transforms, 20000, mulberry32(1));
    const rng = mulberry32(2718);
    const probes: Vec3[] = [];
    for (let i = 0; i < 24; i++) {
      const dx = rng() - 0.5;
      const dy = rng() - 0.5;
      const dz = rng() - 0.5;
      const n = Math.hypot(dx, dy, dz) || 1;
      const radius = (1.0 + rng() * 1.5) * de.boundingRadius;
      probes.push([(dx / n) * radius, (dy / n) * radius, (dz / n) * radius]);
    }
    for (let i = 0; i < 8; i++) {
      const idx = Math.floor(rng() * cloud.count);
      const jitter = [0.004, 0.05, 0.4][i % 3];
      probes.push([
        cloud.positions[idx * 3] + (rng() - 0.5) * jitter,
        cloud.positions[idx * 3 + 1] + (rng() - 0.5) * jitter,
        cloud.positions[idx * 3 + 2] + (rng() - 0.5) * jitter,
      ]);
    }
    const cutoffs = [1e-4, 1e-2, 5e-2, 2e-1].map((f) => f * de.boundingRadius);
    let earlyExits = 0;
    for (const p of probes) {
      const full = estimateDistanceRefined(de, p);
      for (const cutoff of cutoffs) {
        const value = estimateDistanceRefined(de, p, cutoff);
        expect(value).toBeGreaterThanOrEqual(full);
        if (value >= cutoff) expect(value).toBe(full);
        else expect(full).toBeLessThan(cutoff);
        if (value !== full) earlyExits++;
      }
    }
    expect(earlyExits).toBeGreaterThan(0);
  });

  it("keeps both cutoff properties on a kaleidoscope-swept sierpinski when probes are biased outside the bounding sphere", () => {
    const transforms = sierpinskiTetrahedron();
    const symmetry = { order: 3, plane: "xy" } as const;
    const de = buildSurfaceDE(transforms, null, symmetry);
    const cloud = runChaosGame(
      transforms,
      20000,
      mulberry32(1),
      null,
      symmetry,
    );
    const rng = mulberry32(31415);
    const probes: Vec3[] = [];
    for (let i = 0; i < 24; i++) {
      const dx = rng() - 0.5;
      const dy = rng() - 0.5;
      const dz = rng() - 0.5;
      const n = Math.hypot(dx, dy, dz) || 1;
      const radius = (1.0 + rng() * 1.5) * de.boundingRadius;
      probes.push([(dx / n) * radius, (dy / n) * radius, (dz / n) * radius]);
    }
    for (let i = 0; i < 8; i++) {
      const idx = Math.floor(rng() * cloud.count);
      const jitter = [0.004, 0.05, 0.4][i % 3];
      probes.push([
        cloud.positions[idx * 3] + (rng() - 0.5) * jitter,
        cloud.positions[idx * 3 + 1] + (rng() - 0.5) * jitter,
        cloud.positions[idx * 3 + 2] + (rng() - 0.5) * jitter,
      ]);
    }
    const cutoffs = [1e-4, 1e-2, 5e-2, 2e-1].map((f) => f * de.boundingRadius);
    let earlyExits = 0;
    for (const p of probes) {
      const full = estimateDistanceRefined(de, p);
      for (const cutoff of cutoffs) {
        const value = estimateDistanceRefined(de, p, cutoff);
        expect(value).toBeGreaterThanOrEqual(full);
        if (value >= cutoff) expect(value).toBe(full);
        else expect(full).toBeLessThan(cutoff);
        if (value !== full) earlyExits++;
      }
    }
    expect(earlyExits).toBeGreaterThan(0);
  });
});

describe("buildSurfaceDE / estimateDistance with a final transform", () => {
  function finalT(): Transform {
    return {
      id: 99,
      position: [0.3, -0.2, 0.1],
      rotation: [0.4, 0.2, -0.3],
      scale: [0.8, 0.8, 0.8],
    };
  }

  it("stays within 0.05 of the attractor for points sampled through the lens", () => {
    const transforms = sierpinskiTetrahedron();
    const de = buildSurfaceDE(transforms, finalT());
    const cloud = runChaosGame(transforms, 20000, mulberry32(42), finalT());
    for (let i = 0; i < 300; i++) {
      const idx = (i * 61) % cloud.count;
      const p: Vec3 = [
        cloud.positions[idx * 3],
        cloud.positions[idx * 3 + 1],
        cloud.positions[idx * 3 + 2],
      ];
      expect(estimateDistance(de, p)).toBeLessThanOrEqual(0.05);
    }
  });

  it("derives visibleBoundingRadius from the lens's sigma_max and translation length", () => {
    const de = buildSurfaceDE(sierpinskiTetrahedron(), finalT());
    const expected = 0.8 * de.boundingRadius + Math.hypot(0.3, -0.2, 0.1);
    expect(de.visibleBoundingRadius).toBeCloseTo(expected, 6);
  });
});

describe("the inverse descent with a per-map post-affine", () => {
  // A shearing, NON-orthogonal post with a translation: the exact shape the
  // old transpose-only shortcut could not represent.
  const post = {
    m: [0.4, 0.1, 0, 0, 0.35, 0.05, 0, 0, 0.4],
    t: [0.02, -0.03, 0.01] as [number, number, number],
  };
  const postedSierpinski = (): Transform[] =>
    sierpinskiTetrahedron().map((t) => ({ ...t, post }));

  it("forward-maps the query through the chaos game's actual step algebra: inv(post)∘post ≈ identity", () => {
    const m = post.m;
    const t = post.t;
    const det =
      m[0] * (m[4] * m[8] - m[5] * m[7]) -
      m[1] * (m[3] * m[8] - m[5] * m[6]) +
      m[2] * (m[3] * m[7] - m[4] * m[6]);
    expect(Math.abs(det)).toBeGreaterThan(1e-6);
    const inv = 1 / det;
    const im = [
      (m[4] * m[8] - m[5] * m[7]) * inv,
      (m[2] * m[7] - m[1] * m[8]) * inv,
      (m[1] * m[5] - m[2] * m[4]) * inv,
      (m[5] * m[6] - m[3] * m[8]) * inv,
      (m[0] * m[8] - m[2] * m[6]) * inv,
      (m[2] * m[3] - m[0] * m[5]) * inv,
      (m[3] * m[7] - m[4] * m[6]) * inv,
      (m[1] * m[6] - m[0] * m[7]) * inv,
      (m[0] * m[4] - m[1] * m[3]) * inv,
    ];
    // The descent's own inverse form: P⁻¹(x) = invM·x + (−invM·t).
    const invT: Vec3 = [
      -(im[0] * t[0] + im[1] * t[1] + im[2] * t[2]),
      -(im[3] * t[0] + im[4] * t[1] + im[5] * t[2]),
      -(im[6] * t[0] + im[7] * t[1] + im[8] * t[2]),
    ];
    const rng = mulberry32(7);
    for (let i = 0; i < 32; i++) {
      const p: Vec3 = [rng() - 0.5, rng() - 0.5, rng() - 0.5];
      const y = applyAffine({ m, t }, p[0], p[1], p[2]);
      const round = applyAffine({ m: im, t: invT }, y[0], y[1], y[2]);
      expect(round[0]).toBeCloseTo(p[0], 10);
      expect(round[1]).toBeCloseTo(p[1], 10);
      expect(round[2]).toBeCloseTo(p[2], 10);
    }
  });

  it("the DE descends queries on the attractor the POSTED chaos game plots (affine maps)", () => {
    const transforms = postedSierpinski();
    const de = buildSurfaceDE(transforms);
    const cloud = runChaosGame(transforms, 8192, mulberry32(0x5eed));
    for (let i = 0; i < cloud.count; i += 7) {
      const p: Vec3 = [
        cloud.positions[i * 3],
        cloud.positions[i * 3 + 1],
        cloud.positions[i * 3 + 2],
      ];
      const d = estimateDistanceRefined(de, p);
      // A point ON the attractor descends to <= 0 (up to sampling slack):
      // the nearest sampled neighbour bounds how close to the surface a
      // cloud point can be expected to sit.
      const truth = nearestDistance(cloud, p);
      expect(d).toBeLessThan(truth + 0.05);
    }
  });

  it("the DE's un-post stage agrees with the forward algebra at kaleidoscope order 3", () => {
    const transforms = postedSierpinski();
    const symmetry = { order: 3, plane: "xy" as const };
    const de = buildSurfaceDE(transforms, null, symmetry);
    // Sanity: the estimator is finite, and query points of the POSTED
    // plotted cloud descend non-positive more often than the pre-post
    // cloud's would — the plotted set itself is the ground truth here.
    const cloud = runChaosGame(
      transforms,
      8192,
      mulberry32(0x5eed),
      null,
      symmetry,
    );
    let inside = 0;
    let total = 0;
    for (let i = 0; i < cloud.count; i += 5) {
      const p: Vec3 = [
        cloud.positions[i * 3],
        cloud.positions[i * 3 + 1],
        cloud.positions[i * 3 + 2],
      ];
      const d = estimateDistanceRefined(de, p);
      total++;
      if (d <= 0.02) inside++;
    }
    // At least half the sampled attractor points read as on/at the set.
    expect(inside / total).toBeGreaterThan(0.5);
  });
});

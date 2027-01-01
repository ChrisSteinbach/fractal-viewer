import {
  pentatope,
  sixteenCellFlake,
  doubleRotation,
} from "../examples/presets-flakes";
import { buildSurfaceDE4 } from "./surface-de-build-4d";
import { runChaosGame4 } from "../chaos/chaos-game-4d";
import { toTransform4, composeAffine4, applyAffine4 } from "../shape/affine4";
import { mulberry32 } from "../shape/rng";
import {
  validityQueries,
  nearestDistance4,
  jitteredQueries,
  map4,
} from "./surface-de-4d.fixture";
import { estimateDistance4, estimateDistance4Refined } from "./surface-de-4d";
import type { Vec4 } from "../shape/vec";
import type { Transform } from "../shape/types";

describe("estimateDistance4 validity (never exceeds the true distance to a sampled cloud)", () => {
  it("holds for pentatope across jittered/uniform/exact queries", () => {
    const transforms = pentatope();
    const de = buildSurfaceDE4(transforms);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      20000,
      mulberry32(1),
    );
    for (const q of validityQueries(cloud)) {
      const nearest = nearestDistance4(cloud, q);
      expect(estimateDistance4(de, q)).toBeLessThanOrEqual(nearest + 1e-9);
    }
  });

  it("holds for sixteenCellFlake across jittered/uniform/exact queries", () => {
    const transforms = sixteenCellFlake();
    const de = buildSurfaceDE4(transforms);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      20000,
      mulberry32(1),
    );
    for (const q of validityQueries(cloud)) {
      const nearest = nearestDistance4(cloud, q);
      expect(estimateDistance4(de, q)).toBeLessThanOrEqual(nearest + 1e-9);
    }
  });
});

describe("estimateDistance4 on-attractor", () => {
  it("reads at or below ~0 at each pentatope vertex (a fixed point of its own map)", () => {
    const de = buildSurfaceDE4(pentatope());
    const s = Math.sqrt(5) / 4;
    const vertices: Vec4[] = [
      [s, s, s, -0.25],
      [s, -s, -s, -0.25],
      [-s, s, -s, -0.25],
      [-s, -s, s, -0.25],
      [0, 0, 0, 1],
    ];
    for (const v of vertices) {
      expect(estimateDistance4(de, v)).toBeLessThanOrEqual(1e-6);
    }
  });
});

describe("estimateDistance4 far-point bound", () => {
  it("floors at the sphere bound and stays within the true nearest-sample distance", () => {
    const transforms = pentatope();
    const de = buildSurfaceDE4(transforms);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      20000,
      mulberry32(1),
    );
    const q: Vec4 = [10, 0, 0, 0];
    const d = estimateDistance4(de, q);
    expect(d).toBeGreaterThanOrEqual(10 - de.boundingRadius - 1e-9);
    const nearest = nearestDistance4(cloud, q);
    expect(d).toBeLessThanOrEqual(nearest + 1e-9);
  });
});

describe("estimateDistance4 void positivity", () => {
  it("confirms the pentatope centroid sits in a genuine void of a dense sampled cloud", () => {
    const transforms = pentatope();
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      200000,
      mulberry32(11),
    );
    // Measured (this probe, this seed): true nearest-cloud distance from the
    // centroid is ~0.412 — comfortably clear of the margin below, well
    // outside sampling noise.
    const trueDistance = nearestDistance4(cloud, [0, 0, 0, 0]);
    expect(trueDistance).toBeGreaterThan(0.1);
  });

  it("reads a strictly positive DE at the pentatope centroid (that same void)", () => {
    const de = buildSurfaceDE4(pentatope());
    // True nearest-cloud distance measured above is ~0.412 (DE itself reads
    // ~0.242 there); this pins a conservative threshold well under both,
    // robust to sampling noise.
    expect(estimateDistance4(de, [0, 0, 0, 0])).toBeGreaterThan(0.02);
  });
});

describe("estimateDistance4 descent depth stress (doubleRotation, maxDepth 127)", () => {
  it("holds validity for exact cloud-sample queries despite the deep descent", () => {
    const transforms = doubleRotation();
    const de = buildSurfaceDE4(transforms);
    // 127 = ceil(ln 1e-4 / ln 0.93): sigma 0.93 needs the full formula
    // depth, comfortably under the MAX_DESCENT_DEPTH ceiling of 128 that
    // it was raised to (the old 48 ceiling clamped this preset and
    // rendered its unresolved core as a solid ball).
    expect(de.maxDepth).toBe(127);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      20000,
      mulberry32(1),
    );
    // Exact (unjittered) samples, not the jittered/uniform mix the other two
    // presets' validity tests use above — see the "known limitation" test
    // below for why. These stay governed by the terminal KIFS bound, which
    // is unconditionally valid at any depth (see the module doc), so this
    // still meaningfully exercises the 127-level descent itself. The
    // epsilon is looser than the other validity tests' 1e-9: up to 127
    // levels of accumulated 4x4 matrix-multiply rounding widens the
    // floating-point noise floor.
    for (let i = 0; i < cloud.count; i += 400) {
      const q: Vec4 = [
        cloud.positions[i * 3],
        cloud.positions[i * 3 + 1],
        cloud.positions[i * 3 + 2],
        cloud.w[i],
      ];
      const nearest = nearestDistance4(cloud, q);
      expect(estimateDistance4(de, q)).toBeLessThanOrEqual(nearest + 1e-6);
    }
  });

  it("still bounds a far point correctly", () => {
    const de = buildSurfaceDE4(doubleRotation());
    const d = estimateDistance4(de, [8, 0, 0, 0]);
    expect(d).toBeGreaterThanOrEqual(8 - de.boundingRadius - 1e-9);
  });

  it("holds under the width-2 beam: no query in jitteredQueries(cloud, 20) exceeds the cloud-distance bound", () => {
    // doubleRotation has only two maps, weight 6:1, sigma 0.93 vs 0.22 (see
    // its preset doc) — a system this far from evenly-weighted/conformal is
    // exactly the profile the width-2 descent beam was built to repair
    // (see the module doc's THAT EXCLUSION'S RESOLUTION section): a second
    // simultaneous in-sphere branch, dropped uncounted at width 1, is
    // refined by the second chain instead of lost. Tolerance is 1e-6, not
    // the validity tests' 1e-9 above: this system descends 127 levels, and
    // the "holds validity for exact cloud-sample queries" test above
    // already documents the accumulated fp-noise floor at that depth.
    const transforms = doubleRotation();
    const de = buildSurfaceDE4(transforms);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      20000,
      mulberry32(1),
    );
    const violatesSomewhere = jitteredQueries(cloud, 20).some((q) => {
      const nearest = nearestDistance4(cloud, q);
      return estimateDistance4(de, q) > nearest + 1e-6;
    });
    expect(violatesSomewhere).toBe(false);
  });

  it("still violates somewhere when forced back to beamWidth 1 — the single-chain mechanism the beam repairs", () => {
    // Forcing the built DE's beamWidth to 1 reproduces the OLD greedy
    // single-chain descent value-for-value (see the module doc): a second
    // simultaneous in-sphere branch is dropped uncounted instead of refined,
    // and doubleRotation's 2-map, weight-6:1, sigma-0.93/0.22 profile —
    // confirmed during the 4D spike's development to be INHERITED from 3D
    // `estimateDistance`, not introduced by the 4D port — is exactly where
    // that drop measurably overshoots the cloud-distance bound. This is the
    // bug the width-2 beam test above fixes; both tests share the same
    // cloud and query set so the only variable is beamWidth.
    const transforms = doubleRotation();
    const de = buildSurfaceDE4(transforms);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      20000,
      mulberry32(1),
    );
    const violatesSomewhere = jitteredQueries(cloud, 20).some((q) => {
      const nearest = nearestDistance4(cloud, q);
      return estimateDistance4({ ...de, beamWidth: 1 }, q) > nearest + 1e-9;
    });
    expect(violatesSomewhere).toBe(true);
  });
});

// -----------------------------------------------------------------------
// estimateDistance4Refined (the spike verdict — see the module doc's
// SPIKE VERDICT section): the certificate-refinement variant that measurably
// eliminates the slice-march ghosting section (e) traced to the sibling-
// certificate term. The doubleRotation-profile greedy branch-selection gap
// the spike also measured is a SEPARATE mechanism refinement never touches on
// its own (still reproducible by forcing beamWidth: 1, see the tests below);
// the width-2 descent beam is what closes it in the built DE — see the
// module doc's THAT EXCLUSION'S RESOLUTION section.
// -----------------------------------------------------------------------
describe("estimateDistance4Refined never falls below the base estimate", () => {
  it("holds for pentatope across the validityQueries mix", () => {
    const transforms = pentatope();
    const de = buildSurfaceDE4(transforms);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      20000,
      mulberry32(1),
    );
    for (const q of validityQueries(cloud)) {
      const base = estimateDistance4(de, q);
      const refined = estimateDistance4Refined(de, q);
      expect(refined).toBeGreaterThanOrEqual(base - 1e-12);
    }
  });
});

describe("estimateDistance4Refined validity (never exceeds the true distance to a sampled cloud)", () => {
  it("holds for pentatope across jittered/uniform/exact queries", () => {
    const transforms = pentatope();
    const de = buildSurfaceDE4(transforms);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      20000,
      mulberry32(1),
    );
    for (const q of validityQueries(cloud)) {
      const nearest = nearestDistance4(cloud, q);
      expect(estimateDistance4Refined(de, q)).toBeLessThanOrEqual(
        nearest + 1e-9,
      );
    }
  });

  it("holds for sixteenCellFlake across jittered/uniform/exact queries", () => {
    const transforms = sixteenCellFlake();
    const de = buildSurfaceDE4(transforms);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      20000,
      mulberry32(1),
    );
    for (const q of validityQueries(cloud)) {
      const nearest = nearestDistance4(cloud, q);
      expect(estimateDistance4Refined(de, q)).toBeLessThanOrEqual(
        nearest + 1e-9,
      );
    }
  });
});

// -----------------------------------------------------------------------
// Rank-3/4 validity slots (widths 3/4) — the 4D mirror of
// `surface-de.test.ts`'s "validity slots on the sigma-0.96
// slow-map profile" describe block; see that file for the mechanism (a
// second insert-shift ladder holds each level's rank-3/4 candidates, which
// continue as extra chains ONLY while in-sphere). Same 2-map profile as the
// 3D test (sigma 0.96/0.22, weight 6:1) — one notch faster than this
// module's own `doubleRotation` preset (sigma 0.93/0.22), the notch where
// the 3D harness measured width 2 retaining a residual.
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
    // Same construction as the 3D mirror test (same profile, same cloud
    // seed/size); `jitteredQueries(cloud, 500)` reproduces that test's
    // inline stride-40 loop exactly (500 = 20000/40 points, same jitter RNG
    // and +-0.15/coord magnitude), plus a jittered w here.
    //
    // Measured (this build): UNLIKE 3D, forcing beamWidth 2 on this
    // jittered construction does NOT reveal a violation in 4D (0/500 at
    // tol 1e-9, vs 3D's reliable overshoot on the same construction) — in
    // 4D the drop surfaces on EXACT on-attractor queries instead, which is
    // what the width pair below pins. This test keeps the standard
    // jittered probe valid at the built width.
    const transforms = sigma096Profile();
    const de = buildSurfaceDE4(transforms);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      20000,
      mulberry32(1),
    );
    for (const q of jitteredQueries(cloud, 500)) {
      const nearest = nearestDistance4(cloud, q);
      expect(estimateDistance4Refined(de, q)).toBeLessThanOrEqual(
        nearest + 1e-6,
      );
    }
  });

  it("covers every exact on-attractor query at the built width", () => {
    // Exact (unjittered) on-cloud queries — the "descent depth stress"
    // convention above: the query IS an attractor sample, so its true
    // distance is 0 and any estimate past the deep-descent fp-noise floor
    // (tolerance 1e-6; sigma 0.96 clamps at the 128-level
    // MAX_DESCENT_DEPTH ceiling) is the dropped-branch overshoot
    // surfacing as clipped-away surface. Measured (this build): forced
    // width 2 reads positive on 17/50 of these, max 4.6e-3 (~0.4%R); the
    // built width's validity slots cover all 50 (max estimate 2.5e-8).
    const transforms = sigma096Profile();
    const de = buildSurfaceDE4(transforms);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      20000,
      mulberry32(1),
    );
    for (let i = 0; i < cloud.count; i += 400) {
      const q: Vec4 = [
        cloud.positions[i * 3],
        cloud.positions[i * 3 + 1],
        cloud.positions[i * 3 + 2],
        cloud.w[i],
      ];
      expect(estimateDistance4Refined(de, q)).toBeLessThanOrEqual(1e-6);
    }
  });

  it("overshoots some of those exact queries when forced back to beamWidth 2 — the drop the validity slots repair", () => {
    const transforms = sigma096Profile();
    const de = { ...buildSurfaceDE4(transforms), beamWidth: 2 as const };
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      20000,
      mulberry32(1),
    );
    let violates = false;
    for (let i = 0; i < cloud.count; i += 400) {
      const q: Vec4 = [
        cloud.positions[i * 3],
        cloud.positions[i * 3 + 1],
        cloud.positions[i * 3 + 2],
        cloud.w[i],
      ];
      if (estimateDistance4Refined(de, q) > 1e-6) violates = true;
    }
    expect(violates).toBe(true);
  });
});

describe("estimateDistance4 beam and estimateDistance4Refined both collapse a measured ghost point", () => {
  it("clears a pentatope void probe that would false-hit a slice march at eps_hit=0.01R — width-1 alone still ghosts", () => {
    // Pinned from the spike's (g2) run (`surface-de-4d.spike.test.ts`,
    // seeds: main cloud mulberry32(101)/500_000, w0 = 10th percentile of the
    // w-distribution, void probe mulberry32(31) index 3): a genuine void
    // (d3 = 0.2057 >> theta_vis = 0.05*R = 0.0516) where the OLD single-chain
    // estimator — still reproduced by forcing beamWidth: 1 below — reads
    // DE = 0.00562, comfortably under the eps_hit = 0.01*R = 0.01032 a slice
    // march would hit-test against, i.e. a measured false-hit ("ghost").
    // The width-2 beam (built DE, no forcing) ALSO clears this ghost —
    // not just the certificate refinement it was originally measured
    // against — though refinement stays the stronger of the two. Measured
    // (this build, this point, bit-exact to boundingRadius R = 1.03171):
    //   width-1 base    = 0.005624521216463618  (the historical ghost)
    //   width-2 base    = 0.06858950489971172   (built DE — clears eps_hit)
    //   width-2 refined = 0.1519913667366567    (clears it by a wider margin)
    //   d3      = 0.20574953287596418  (true nearest slice distance)
    //   d4      = 0.20575046436319630  (true nearest 4D distance — d3 ≈ d4:
    //             the nearest attractor content is already in this slice,
    //             so this is exactly the base estimator's OWN slack, not
    //             off-slice content the base case could ever have reached)
    const transforms = pentatope();
    const de = buildSurfaceDE4(transforms);
    const p: Vec4 = [
      0.2012058828743044, -0.22083853166311757, 0.28312175332393863,
      -0.24930457323789598,
    ];
    const base1 = estimateDistance4({ ...de, beamWidth: 1 }, p);
    const base2 = estimateDistance4(de, p);
    const refined2 = estimateDistance4Refined(de, p);
    expect(base1).toBeLessThan(0.011);
    expect(base2).toBeGreaterThan(0.05);
    expect(refined2).toBeGreaterThan(0.03);
  });
});

describe("estimateDistance4Refined does not repair width-1's branch-selection overshoot; the width-2 beam does (doubleRotation)", () => {
  it("still violates somewhere at beamWidth 1 — certificate refinement and branch selection are independent mechanisms", () => {
    // Companion to the width-1 mechanism test in the descent-depth-stress
    // describe above: that test shows the BASE estimator overshoots on
    // doubleRotation, forced to beamWidth 1, via the greedy branch-selection
    // heuristic (not a certificate-tightness problem — see the module doc's
    // SPIKE VERDICT section). The certificate refinement only ever raises a
    // certificate; it cannot fix a wrong branch selection, so at width 1 the
    // same overshoot survives refinement — this pins that the two
    // mechanisms are independent, not that refinement is broken.
    const transforms = doubleRotation();
    const de = buildSurfaceDE4(transforms);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      20000,
      mulberry32(1),
    );
    const violatesSomewhere = jitteredQueries(cloud, 20).some((q) => {
      const nearest = nearestDistance4(cloud, q);
      return (
        estimateDistance4Refined({ ...de, beamWidth: 1 }, q) > nearest + 1e-9
      );
    });
    expect(violatesSomewhere).toBe(true);
  });

  it("has no violations on the built (width-2) DE — the beam, not refinement, is what repairs branch selection", () => {
    // Same query set and the same 1e-6 depth-descent tolerance as the base
    // estimator's width-2 fix test above: the width-2 beam is what
    // closes the branch-selection gap, independent of (and in addition to)
    // certificate refinement.
    const transforms = doubleRotation();
    const de = buildSurfaceDE4(transforms);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      20000,
      mulberry32(1),
    );
    const violatesSomewhere = jitteredQueries(cloud, 20).some((q) => {
      const nearest = nearestDistance4(cloud, q);
      return estimateDistance4Refined(de, q) > nearest + 1e-6;
    });
    expect(violatesSomewhere).toBe(false);
  });
});

describe("estimateDistance4 / estimateDistance4Refined with a final transform", () => {
  it("an identity final (scale 1, no rotation/translation) leaves both estimators unchanged", () => {
    const transforms = pentatope();
    const identityFinal = map4({ position: [0, 0, 0], scale: [1, 1, 1] });
    const withFinal = buildSurfaceDE4(transforms, identityFinal);
    const withoutFinal = buildSurfaceDE4(transforms);
    const points: Vec4[] = [
      [0.3, -0.2, 0.1, 0.05],
      [1.2, 0.4, -0.6, 0.2],
      [0, 0, 0, 0],
      [-0.5, 0.5, -0.5, 0.5],
    ];
    for (const p of points) {
      expect(estimateDistance4(withFinal, p)).toBeCloseTo(
        estimateDistance4(withoutFinal, p),
        12,
      );
      expect(estimateDistance4Refined(withFinal, p)).toBeCloseTo(
        estimateDistance4Refined(withoutFinal, p),
        12,
      );
    }
  });

  it("a pure uniform-scale final F scales both estimators by sigma_min(F): DE(F(q)) ≈ sigma_min(F) * DE(q)", () => {
    const transforms = pentatope();
    const finalTransform = map4({
      position: [0, 0, 0],
      scale: [0.5, 0.5, 0.5],
    });
    const withFinal = buildSurfaceDE4(transforms, finalTransform);
    const withoutFinal = buildSurfaceDE4(transforms);
    const forward = composeAffine4(toTransform4(finalTransform));
    const points: Vec4[] = [
      [0.3, -0.2, 0.1, 0.05],
      [1.2, 0.4, -0.6, 0.2],
      [-0.5, 0.5, -0.5, 0.5],
    ];
    for (const q of points) {
      const fq = applyAffine4(forward, q[0], q[1], q[2], q[3]);
      expect(estimateDistance4(withFinal, fq)).toBeCloseTo(
        0.5 * estimateDistance4(withoutFinal, q),
        9,
      );
      expect(estimateDistance4Refined(withFinal, fq)).toBeCloseTo(
        0.5 * estimateDistance4Refined(withoutFinal, q),
        9,
      );
    }
  });
});

describe("estimateDistance4Refined never falls below the base estimate, with a final transform in play", () => {
  it("holds for pentatope across the validityQueries mix", () => {
    const transforms = pentatope();
    const finalTransform = map4({
      position: [0.15, -0.1, 0.2],
      scale: [0.6, 0.4, 0.5],
      rotation: [0.3, -0.2, 0.5],
    });
    const de = buildSurfaceDE4(transforms, finalTransform);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      20000,
      mulberry32(1),
    );
    for (const q of validityQueries(cloud)) {
      const base = estimateDistance4(de, q);
      const refined = estimateDistance4Refined(de, q);
      expect(refined).toBeGreaterThanOrEqual(base - 1e-9);
    }
  });
});

// estimateDistance4Refined's early-out cutoff, the 3D twin's
// contract one dimension up. The slice march needs a HIT DECISION, not a
// distance, so it hands the DE its acceptance epsilon and the descent may
// stop once the value it would return is already below it. Two properties
// carry the contract, and every test below asserts both across a spread of
// probe distances:
//   (A) a returned value >= cutoff EQUALS the cutoff-0 result bit-for-bit
//       — step sizes above the hit threshold never drift;
//   (B) a returned value < cutoff implies the cutoff-0 result is < cutoff
//       — the hit verdict is identical: no false hit, no lost hit.
// The trap the exits are placed against: `best` must only ever be tested
// AFTER a fold settles it (refined, on this path). Exiting on a raw
// pre-refinement certificate would re-open the spike's ghost class, which
// the directed void test at the end of this section pins.
describe("estimateDistance4Refined early-out cutoff", () => {
  it("runs the full descent for a cutoff too small to fire, bit-for-bit", () => {
    // The 3D twin's test one dimension up: the claim the `cutoff = 0`
    // default makes, stated against a DIFFERENT call. Every exit is guarded
    // `cutoff > 0 && best < cutoff`, so a cutoff below every value the
    // descent can report has to be a no-op; comparing the default-arg call
    // against an explicit `0` would be the identical call on both sides and
    // could not fail.
    const de = buildSurfaceDE4(pentatope());
    const rng = mulberry32(11);
    const tiny = 1e-12 * de.boundingRadius;
    for (let i = 0; i < 60; i++) {
      const p: Vec4 = [
        (rng() - 0.5) * 4,
        (rng() - 0.5) * 4,
        (rng() - 0.5) * 4,
        (rng() - 0.5) * 4,
      ];
      const full = estimateDistance4Refined(de, p);
      // Keeps the equality below from passing vacuously off an exit that
      // COULD have fired: no probe here sits within `tiny` of the set.
      expect(full).toBeGreaterThan(tiny);
      expect(estimateDistance4Refined(de, p, tiny)).toBe(full);
    }
  });

  it("holds both properties on pentatope across on-surface, near and far probes", () => {
    const transforms = pentatope();
    const de = buildSurfaceDE4(transforms);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      20000,
      mulberry32(1),
    );
    const rng = mulberry32(4242);
    const probes: Vec4[] = [];
    for (let i = 0; i < 40; i++) {
      const idx = Math.floor(rng() * cloud.count);
      const jitter = [0.004, 0.05, 0.4][i % 3];
      probes.push([
        cloud.positions[idx * 3] + (rng() - 0.5) * jitter,
        cloud.positions[idx * 3 + 1] + (rng() - 0.5) * jitter,
        cloud.positions[idx * 3 + 2] + (rng() - 0.5) * jitter,
        cloud.w[idx] + (rng() - 0.5) * jitter,
      ]);
    }
    for (let i = 0; i < 20; i++) {
      probes.push([
        (rng() - 0.5) * 4,
        (rng() - 0.5) * 4,
        (rng() - 0.5) * 4,
        (rng() - 0.5) * 4,
      ]);
    }
    const cutoffs = [1e-4, 1e-2, 5e-2, 2e-1].map((f) => f * de.boundingRadius);
    let earlyExits = 0;
    for (const p of probes) {
      const full = estimateDistance4Refined(de, p);
      for (const cutoff of cutoffs) {
        const value = estimateDistance4Refined(de, p, cutoff);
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

  it("holds both properties on sixteenCellFlake, whose 16 maps make every level's fold sweep wide", () => {
    const transforms = sixteenCellFlake();
    const de = buildSurfaceDE4(transforms);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      20000,
      mulberry32(1),
    );
    const rng = mulberry32(909);
    const probes: Vec4[] = [];
    for (let i = 0; i < 30; i++) {
      const idx = Math.floor(rng() * cloud.count);
      const jitter = [0.004, 0.05, 0.4][i % 3];
      probes.push([
        cloud.positions[idx * 3] + (rng() - 0.5) * jitter,
        cloud.positions[idx * 3 + 1] + (rng() - 0.5) * jitter,
        cloud.positions[idx * 3 + 2] + (rng() - 0.5) * jitter,
        cloud.w[idx] + (rng() - 0.5) * jitter,
      ]);
    }
    for (let i = 0; i < 15; i++) {
      probes.push([
        (rng() - 0.5) * 4,
        (rng() - 0.5) * 4,
        (rng() - 0.5) * 4,
        (rng() - 0.5) * 4,
      ]);
    }
    const cutoffs = [1e-4, 1e-2, 5e-2, 2e-1].map((f) => f * de.boundingRadius);
    let earlyExits = 0;
    for (const p of probes) {
      const full = estimateDistance4Refined(de, p);
      for (const cutoff of cutoffs) {
        const value = estimateDistance4Refined(de, p, cutoff);
        expect(value).toBeGreaterThanOrEqual(full);
        if (value >= cutoff) expect(value).toBe(full);
        else expect(full).toBeLessThan(cutoff);
        if (value !== full) earlyExits++;
      }
    }
    expect(earlyExits).toBeGreaterThan(0);
  });

  it("holds both properties on doubleRotation, the profile whose branch selection the beam exists for", () => {
    const transforms = doubleRotation();
    const de = buildSurfaceDE4(transforms);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      20000,
      mulberry32(1),
    );
    const rng = mulberry32(77);
    const probes: Vec4[] = [];
    for (let i = 0; i < 30; i++) {
      const idx = Math.floor(rng() * cloud.count);
      const jitter = [0.004, 0.05, 0.4][i % 3];
      probes.push([
        cloud.positions[idx * 3] + (rng() - 0.5) * jitter,
        cloud.positions[idx * 3 + 1] + (rng() - 0.5) * jitter,
        cloud.positions[idx * 3 + 2] + (rng() - 0.5) * jitter,
        cloud.w[idx] + (rng() - 0.5) * jitter,
      ]);
    }
    for (let i = 0; i < 15; i++) {
      probes.push([
        (rng() - 0.5) * 4,
        (rng() - 0.5) * 4,
        (rng() - 0.5) * 4,
        (rng() - 0.5) * 4,
      ]);
    }
    const cutoffs = [1e-4, 1e-2, 5e-2, 2e-1].map((f) => f * de.boundingRadius);
    let earlyExits = 0;
    for (const p of probes) {
      const full = estimateDistance4Refined(de, p);
      for (const cutoff of cutoffs) {
        const value = estimateDistance4Refined(de, p, cutoff);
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
    const transforms = pentatope();
    const finalTransform = map4({
      position: [0.15, -0.1, 0.2],
      scale: [0.6, 0.4, 0.5],
      rotation: [0.3, -0.2, 0.5],
    });
    const de = buildSurfaceDE4(transforms, finalTransform);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      20000,
      mulberry32(1),
    );
    const rng = mulberry32(5150);
    const probes: Vec4[] = [];
    for (let i = 0; i < 30; i++) {
      const idx = Math.floor(rng() * cloud.count);
      const jitter = [0.004, 0.05, 0.4][i % 3];
      probes.push([
        cloud.positions[idx * 3] + (rng() - 0.5) * jitter,
        cloud.positions[idx * 3 + 1] + (rng() - 0.5) * jitter,
        cloud.positions[idx * 3 + 2] + (rng() - 0.5) * jitter,
        cloud.w[idx] + (rng() - 0.5) * jitter,
      ]);
    }
    for (let i = 0; i < 15; i++) {
      probes.push([
        (rng() - 0.5) * 4,
        (rng() - 0.5) * 4,
        (rng() - 0.5) * 4,
        (rng() - 0.5) * 4,
      ]);
    }
    const cutoffs = [1e-4, 1e-2, 5e-2, 2e-1].map((f) => f * de.boundingRadius);
    let earlyExits = 0;
    for (const p of probes) {
      const full = estimateDistance4Refined(de, p);
      for (const cutoff of cutoffs) {
        const value = estimateDistance4Refined(de, p, cutoff);
        expect(value).toBeGreaterThanOrEqual(full);
        if (value >= cutoff) expect(value).toBe(full);
        else expect(full).toBeLessThan(cutoff);
        if (value !== full) earlyExits++;
      }
    }
    expect(earlyExits).toBeGreaterThan(0);
  });

  it("does not false-hit the pentatope void probe at a cutoff above its plain-certificate dip", () => {
    // The ghost class refinement killed, aimed straight at the early-out: at
    // this void point (the fixture pinned earlier in this file) the plain
    // estimator reads 0.0686 while the refined descent settles at 0.1520. A
    // cutoff of 0.1 sits between them, so an exit that fired on a raw
    // pre-refinement certificate would return under 0.1 — a ghost membrane
    // in the slice march. Fully refined, the value is above the cutoff and
    // property (A) demands it be the full result, bit for bit.
    const de = buildSurfaceDE4(pentatope());
    const p: Vec4 = [
      0.2012058828743044, -0.22083853166311757, 0.28312175332393863,
      -0.24930457323789598,
    ];
    expect(estimateDistance4(de, p)).toBeLessThan(0.1);
    expect(estimateDistance4Refined(de, p, 0.1)).toBe(
      estimateDistance4Refined(de, p),
    );
    expect(estimateDistance4Refined(de, p, 0.1)).toBeGreaterThan(0.1);
  });
});

// The depth-0 sphere floor's own unconditional exit, the 3D
// twin's contract one dimension up: once `best` falls to or below
// `sphereBound`, descentValue's `max(best, sphereBound)` clamp is already
// pinned there, and `best` only ever falls further — so the descent may
// return the instant that happens, no cutoff required. Value-exact for
// EVERY caller (unlike the cutoff exit, exact only at or above the
// cutoff), but also value-INVISIBLE: the returned number is identical
// whether or not the exit fired, so there is no "did it fire" counter
// below — the tests instead pin the invariant the exit leans on (the
// return never drops below the floor) and re-run the cutoff
// contract over probe corpora biased into the region where the new exit
// actually triggers.
describe("estimateDistance4Refined sphere-floor pin", () => {
  it("never returns below the depth-0 sphere floor on pentatope (no lens), for both estimateDistance4 and estimateDistance4Refined", () => {
    const transforms = pentatope();
    const de = buildSurfaceDE4(transforms);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      20000,
      mulberry32(1),
    );
    const rng = mulberry32(7331);
    const probes: Vec4[] = [];
    // On-surface, jittered — the part-1 cloud+jitter pattern.
    for (let i = 0; i < 20; i++) {
      const idx = Math.floor(rng() * cloud.count);
      const jitter = [0.004, 0.05, 0.4][i % 3];
      probes.push([
        cloud.positions[idx * 3] + (rng() - 0.5) * jitter,
        cloud.positions[idx * 3 + 1] + (rng() - 0.5) * jitter,
        cloud.positions[idx * 3 + 2] + (rng() - 0.5) * jitter,
        cloud.w[idx] + (rng() - 0.5) * jitter,
      ]);
    }
    // Uniform hyper-box probes.
    for (let i = 0; i < 15; i++) {
      probes.push([
        (rng() - 0.5) * 4,
        (rng() - 0.5) * 4,
        (rng() - 0.5) * 4,
        (rng() - 0.5) * 4,
      ]);
    }
    // Outside the bounding hypersphere, 1.05-3x its radius, random
    // directions.
    for (let i = 0; i < 25; i++) {
      const dx = rng() - 0.5;
      const dy = rng() - 0.5;
      const dz = rng() - 0.5;
      const dw = rng() - 0.5;
      const n = Math.hypot(dx, dy, dz, dw) || 1;
      const radius = (1.05 + rng() * 1.95) * de.boundingRadius;
      probes.push([
        (dx / n) * radius,
        (dy / n) * radius,
        (dz / n) * radius,
        (dw / n) * radius,
      ]);
    }
    for (const p of probes) {
      // The exact prologue formula (both estimators' `startR`), not
      // Math.hypot — the assertion below is bit-exact, so it must match
      // the arithmetic the descent itself runs, not a merely-equivalent one.
      const floor =
        Math.sqrt(p[0] * p[0] + p[1] * p[1] + p[2] * p[2] + p[3] * p[3]) -
        de.boundingRadius;
      expect(estimateDistance4(de, p)).toBeGreaterThanOrEqual(floor);
      expect(estimateDistance4Refined(de, p)).toBeGreaterThanOrEqual(floor);
    }
  });

  it("computes the floor in lensed units when a final transform is present", () => {
    const transforms = pentatope();
    const finalTransform = map4({
      position: [0.15, -0.1, 0.2],
      scale: [0.6, 0.4, 0.5],
      rotation: [0.3, -0.2, 0.5],
    });
    const de = buildSurfaceDE4(transforms, finalTransform);
    const f = de.final;
    if (!f) throw new Error("expected a final-transform lens");
    const rng = mulberry32(24601);
    for (let i = 0; i < 12; i++) {
      const dx = rng() - 0.5;
      const dy = rng() - 0.5;
      const dz = rng() - 0.5;
      const dw = rng() - 0.5;
      const n = Math.hypot(dx, dy, dz, dw) || 1;
      const radius = (1.2 + rng() * 1.8) * de.visibleBoundingRadius;
      const p: Vec4 = [
        (dx / n) * radius,
        (dy / n) * radius,
        (dz / n) * radius,
        (dw / n) * radius,
      ];
      // The descend prologue's lens step, verbatim: row-major 4x4 invM
      // then invT, THEN the norm — matching order matters for bit-exactness.
      const im = f.invM;
      const it = f.invT;
      const qx =
        im[0] * p[0] + im[1] * p[1] + im[2] * p[2] + im[3] * p[3] + it[0];
      const qy =
        im[4] * p[0] + im[5] * p[1] + im[6] * p[2] + im[7] * p[3] + it[1];
      const qz =
        im[8] * p[0] + im[9] * p[1] + im[10] * p[2] + im[11] * p[3] + it[2];
      const qw =
        im[12] * p[0] + im[13] * p[1] + im[14] * p[2] + im[15] * p[3] + it[3];
      const lensedR = Math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw);
      const floor = (lensedR - de.boundingRadius) * f.sigmaMin;
      expect(estimateDistance4Refined(de, p)).toBeGreaterThanOrEqual(floor);
    }
  });

  it("keeps both cutoff properties on doubleRotation when probes are biased outside the bounding sphere", () => {
    const transforms = doubleRotation();
    const de = buildSurfaceDE4(transforms);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      20000,
      mulberry32(1),
    );
    const rng = mulberry32(2718);
    const probes: Vec4[] = [];
    for (let i = 0; i < 24; i++) {
      const dx = rng() - 0.5;
      const dy = rng() - 0.5;
      const dz = rng() - 0.5;
      const dw = rng() - 0.5;
      const n = Math.hypot(dx, dy, dz, dw) || 1;
      const radius = (1.0 + rng() * 1.5) * de.boundingRadius;
      probes.push([
        (dx / n) * radius,
        (dy / n) * radius,
        (dz / n) * radius,
        (dw / n) * radius,
      ]);
    }
    for (let i = 0; i < 8; i++) {
      const idx = Math.floor(rng() * cloud.count);
      const jitter = [0.004, 0.05, 0.4][i % 3];
      probes.push([
        cloud.positions[idx * 3] + (rng() - 0.5) * jitter,
        cloud.positions[idx * 3 + 1] + (rng() - 0.5) * jitter,
        cloud.positions[idx * 3 + 2] + (rng() - 0.5) * jitter,
        cloud.w[idx] + (rng() - 0.5) * jitter,
      ]);
    }
    const cutoffs = [1e-4, 1e-2, 5e-2, 2e-1].map((f) => f * de.boundingRadius);
    let earlyExits = 0;
    for (const p of probes) {
      const full = estimateDistance4Refined(de, p);
      for (const cutoff of cutoffs) {
        const value = estimateDistance4Refined(de, p, cutoff);
        expect(value).toBeGreaterThanOrEqual(full);
        if (value >= cutoff) expect(value).toBe(full);
        else expect(full).toBeLessThan(cutoff);
        if (value !== full) earlyExits++;
      }
    }
    expect(earlyExits).toBeGreaterThan(0);
  });
});

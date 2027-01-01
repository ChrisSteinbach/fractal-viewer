import type { SurfaceDE, SurfaceDEMap } from "../bounds/surface-de-state";
import { symmetryRotation } from "../shape/affine";
import { sierpinskiTetrahedron } from "../examples/presets-flakes";
import { buildSurfaceDE } from "./surface-de-build";
import { runChaosGame } from "../chaos/chaos-game";
import { mulberry32 } from "../shape/rng";
import type { Vec3 } from "../shape/vec";
import { estimateDistance, estimateDistanceRefined } from "./surface-de";
import type { SymmetryPlane, Transform } from "../shape/types";
import { nearestDistance } from "./surface-de.fixture";

/** Row-major 3x3 transpose. */
function transpose3(m: number[]): number[] {
  return [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
}

/** Row-major 3x3 product `a · b`. */
function mulMat3(a: number[], b: number[]): number[] {
  const out = new Array<number>(9);
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      out[row * 3 + col] =
        a[row * 3] * b[col] +
        a[row * 3 + 1] * b[3 + col] +
        a[row * 3 + 2] * b[6 + col];
    }
  }
  return out;
}

/**
 * The pre-sweep symmetry EXPANSION, preserved here and only here as the
 * reference oracle the sector sweep is measured against: materialise every
 * kaleidoscope copy `Rot_k . f_i` into its own composed inverse slot
 * (`inv(M_i) . Rot_k^T`, sector-major, copy 0 unrotated first — the exact
 * lines `buildSurfaceDE` used to run) and hand back a symmetry-FREE
 * `SurfaceDE`. Order 1 leaves the descent no sectors to sweep, so the
 * returned descriptor reproduces exactly what production computed before
 * the sweep landed.
 */
function expandedReference(de: SurfaceDE): SurfaceDE {
  const { order, plane } = de.symmetry;
  const maps: SurfaceDEMap[] = [];
  for (let k = 0; k < order; k++) {
    const rot = symmetryRotation(plane, (2 * Math.PI * k) / order);
    const rotT = transpose3(rot);
    for (const base of de.maps) {
      const [gx, gy, gz] = base.bnbDir;
      maps.push({
        invM: mulMat3(base.invM, rotT),
        invT: base.invT,
        sigmaMin: base.sigmaMin,
        foldKind: base.foldKind,
        foldInvW: base.foldInvW,
        foldSigma: base.foldSigma,
        foldRadii: base.foldRadii,
        baseIndex: base.baseIndex,
        // The per-map post inverse is copy-independent (the sector sweep
        // carries the copy dependence), so every copy shares the base's.
        postInvM: base.postInvM,
        postInvT: base.postInvT,
        postSigmaMin: base.postSigmaMin,
        // Rotations leave singular values (and invT) alone, so the
        // composed copy's stage-2 scalars are the base map's exactly;
        // the directional bound rotates with the matrix:
        // (invM·rotT)^T · d = rot · (invM^T · d).
        invMSigmaMin: base.invMSigmaMin,
        invTNorm: base.invTNorm,
        bnbDir: [
          rot[0] * gx + rot[1] * gy + rot[2] * gz,
          rot[3] * gx + rot[4] * gy + rot[5] * gz,
          rot[6] * gx + rot[7] * gy + rot[8] * gz,
        ],
      });
    }
  }
  return {
    ...de,
    maps,
    symmetry: { order: 1, plane, stepCos: 1, stepSin: 0 },
  };
}

describe("estimateDistance with kaleidoscope symmetry", () => {
  it("stays within 0.08 of the symmetric attractor for points sampled on it", () => {
    const transforms = sierpinskiTetrahedron();
    const symmetry = { order: 3, plane: "xy" } as const;
    const de = buildSurfaceDE(transforms, null, symmetry);
    const cloud = runChaosGame(
      transforms,
      20000,
      mulberry32(42),
      null,
      symmetry,
    );
    for (let i = 0; i < 300; i++) {
      const idx = (i * 61) % cloud.count;
      const p: Vec3 = [
        cloud.positions[idx * 3],
        cloud.positions[idx * 3 + 1],
        cloud.positions[idx * 3 + 2],
      ];
      expect(estimateDistance(de, p)).toBeLessThanOrEqual(0.08);
    }
  });
});

// ——— The sector sweep that replaced the symmetry expansion ———
//
// The sweep re-associates `inv(M_i) . Rot_k^T . q` into
// `inv(M_i) . (Rot_k^T . q)` and walks the sectors incrementally, so it is
// the SAME candidate set in the SAME order — only the floating-point
// association differs. These tests hold it to that: agreement with the
// expansion it replaced (which lives above as `expandedReference`), with
// the strict lower-bound direction asserted separately, because an estimate
// that came out ABOVE the reference's would be a march that steps through
// surfaces. The measured deviation on every case below is ~1e-16 absolute
// — deep-descent fp noise, orders of magnitude under the 1e-9 the
// assertions allow.
const SWEEP_FP_TOLERANCE = 1e-9;

describe("sector sweep agreement with the symmetry expansion", () => {
  it("reproduces the expansion's estimate for an order-3 z kaleidoscope", () => {
    const de = buildSurfaceDE(sierpinskiTetrahedron(), null, {
      order: 3,
      plane: "xy",
    });
    const reference = expandedReference(de);
    expect(de.maps).toHaveLength(4);
    expect(reference.maps).toHaveLength(12);
    const rng = mulberry32(1234);
    for (let i = 0; i < 400; i++) {
      const p: Vec3 = [(rng() - 0.5) * 3, (rng() - 0.5) * 3, (rng() - 0.5) * 3];
      expect(estimateDistanceRefined(de, p)).toBeCloseTo(
        estimateDistanceRefined(reference, p),
        9,
      );
    }
  });

  it("reproduces the expansion's estimate for an order-5 y kaleidoscope", () => {
    const de = buildSurfaceDE(sierpinskiTetrahedron(), null, {
      order: 5,
      plane: "xz",
    });
    const reference = expandedReference(de);
    const rng = mulberry32(99);
    for (let i = 0; i < 400; i++) {
      const p: Vec3 = [(rng() - 0.5) * 3, (rng() - 0.5) * 3, (rng() - 0.5) * 3];
      expect(estimateDistanceRefined(de, p)).toBeCloseTo(
        estimateDistanceRefined(reference, p),
        9,
      );
    }
  });

  it("reproduces the expansion's estimate for an order-6 x kaleidoscope", () => {
    const de = buildSurfaceDE(sierpinskiTetrahedron(), null, {
      order: 6,
      plane: "yz",
    });
    const reference = expandedReference(de);
    const rng = mulberry32(2024);
    for (let i = 0; i < 400; i++) {
      const p: Vec3 = [(rng() - 0.5) * 3, (rng() - 0.5) * 3, (rng() - 0.5) * 3];
      expect(estimateDistanceRefined(de, p)).toBeCloseTo(
        estimateDistanceRefined(reference, p),
        9,
      );
    }
  });

  it("keeps the width-1 greedy descent on the expansion's numbers too", () => {
    // The legacy estimator shares the descent body, so it sweeps sectors on
    // exactly the same code path — pinned separately because its single
    // chain reaches different branches than the production beam does.
    const de = buildSurfaceDE(sierpinskiTetrahedron(), null, {
      order: 5,
      plane: "xy",
    });
    const narrow = { ...de, beamWidth: 1 } as const;
    const reference = { ...expandedReference(de), beamWidth: 1 } as const;
    const rng = mulberry32(555);
    for (let i = 0; i < 300; i++) {
      const p: Vec3 = [(rng() - 0.5) * 4, (rng() - 0.5) * 4, (rng() - 0.5) * 4];
      expect(estimateDistance(narrow, p)).toBeCloseTo(
        estimateDistance(reference, p),
        9,
      );
    }
  });

  it("never over-estimates the expansion's bound in any supported plane", () => {
    // The direction that matters: an estimate ABOVE the reference's is a
    // march that steps through a surface. Asserted one-sided across every
    // plane and a spread of orders, on both estimators.
    const table: { order: number; plane: SymmetryPlane }[] = [
      { order: 2, plane: "yz" },
      { order: 3, plane: "xz" },
      { order: 4, plane: "xy" },
      { order: 5, plane: "yz" },
      { order: 6, plane: "xz" },
    ];
    for (const symmetry of table) {
      const de = buildSurfaceDE(sierpinskiTetrahedron(), null, symmetry);
      const reference = expandedReference(de);
      const rng = mulberry32(17);
      for (let i = 0; i < 200; i++) {
        const p: Vec3 = [
          (rng() - 0.5) * 3,
          (rng() - 0.5) * 3,
          (rng() - 0.5) * 3,
        ];
        expect(estimateDistanceRefined(de, p)).toBeLessThanOrEqual(
          estimateDistanceRefined(reference, p) + SWEEP_FP_TOLERANCE,
        );
        expect(estimateDistance(de, p)).toBeLessThanOrEqual(
          estimateDistance(reference, p) + SWEEP_FP_TOLERANCE,
        );
      }
    }
  });

  it("agrees with the expansion on hit decisions at march epsilons", () => {
    const de = buildSurfaceDE(sierpinskiTetrahedron(), null, {
      order: 5,
      plane: "xy",
    });
    const reference = expandedReference(de);
    const rng = mulberry32(808);
    for (const epsilon of [0.001, 0.01, 0.05]) {
      for (let i = 0; i < 200; i++) {
        const p: Vec3 = [
          (rng() - 0.5) * 3,
          (rng() - 0.5) * 3,
          (rng() - 0.5) * 3,
        ];
        expect(estimateDistanceRefined(de, p) < epsilon).toBe(
          estimateDistanceRefined(reference, p) < epsilon,
        );
      }
    }
  });

  it("sweeps every sector at any blend, exactly as the expansion included every copy", () => {
    // SymmetryParams.blend fades the rotated copies' SELECTION WEIGHTS, not
    // their geometry, and the expansion never read it when choosing which
    // copies to materialise — so a DE built at blend 0 still describes the
    // full kaleidoscope, not the bare base system.
    const transforms = sierpinskiTetrahedron();
    for (const blend of [0, 0.35, 1]) {
      const de = buildSurfaceDE(transforms, null, {
        order: 4,
        plane: "xz",
        blend,
      });
      expect(de.symmetry.order).toBe(4);
      const reference = expandedReference(de);
      expect(reference.maps).toHaveLength(16);
      const rng = mulberry32(1010);
      for (let i = 0; i < 150; i++) {
        const p: Vec3 = [
          (rng() - 0.5) * 3,
          (rng() - 0.5) * 3,
          (rng() - 0.5) * 3,
        ];
        expect(estimateDistanceRefined(de, p)).toBeCloseTo(
          estimateDistanceRefined(reference, p),
          9,
        );
      }
    }
  });

  it("still lets blend move the probed bounding radius, exactly as before", () => {
    // Not a symmetry-support question: blend reaches the DE only through the
    // seeded chaos-game probe that sizes `boundingRadius` (a faded copy is
    // drawn less often, so the sampled extent shifts). The expansion fed
    // that same probe the same params, so this is unchanged behavior —
    // pinned here so the "blend never moves the swept geometry" claim above
    // cannot be misread as "blend is inert".
    const transforms = sierpinskiTetrahedron();
    const full = buildSurfaceDE(transforms, null, { order: 4, plane: "xz" });
    const faded = buildSurfaceDE(transforms, null, {
      order: 4,
      plane: "xz",
      blend: 0,
    });
    expect(faded.boundingRadius).not.toBeCloseTo(full.boundingRadius, 3);
  });
});

describe("sector sweep at the wedge boundaries", () => {
  // Where a naive KIFS fold breaks: a fold picks ONE group element from the
  // query's own angle, and near a sector boundary the certificate-minimising
  // element can be a NEIGHBOUR — so the fold minimises over a subset and
  // comes out too high. The sweep has no such seam (it keeps every sector),
  // and these probes sit exactly where the seam would have been.

  /** A probe at cylindrical `(radius, angle)` about the z axis. */
  function aboutZ(radius: number, angle: number, z: number): Vec3 {
    return [radius * Math.cos(angle), radius * Math.sin(angle), z];
  }

  it("matches the expansion for probes lying exactly on a sector boundary", () => {
    const order = 6;
    const de = buildSurfaceDE(sierpinskiTetrahedron(), null, {
      order,
      plane: "xy",
    });
    const reference = expandedReference(de);
    for (let k = 0; k < order; k++) {
      const angle = (2 * Math.PI * k) / order;
      for (const radius of [0.2, 0.6, 1.1]) {
        for (const z of [-0.4, 0, 0.5]) {
          const p = aboutZ(radius, angle, z);
          expect(estimateDistanceRefined(de, p)).toBeCloseTo(
            estimateDistanceRefined(reference, p),
            9,
          );
        }
      }
    }
  });

  it("matches the expansion just either side of a sector boundary", () => {
    const order = 6;
    const de = buildSurfaceDE(sierpinskiTetrahedron(), null, {
      order,
      plane: "xy",
    });
    const reference = expandedReference(de);
    for (let k = 0; k < order; k++) {
      const boundary = (2 * Math.PI * k) / order;
      for (const nudge of [-1e-3, -1e-7, 1e-7, 1e-3]) {
        for (const radius of [0.3, 0.9]) {
          const p = aboutZ(radius, boundary + nudge, 0.25);
          expect(estimateDistanceRefined(de, p)).toBeCloseTo(
            estimateDistanceRefined(reference, p),
            9,
          );
        }
      }
    }
  });

  it("matches the expansion near the axis where every sector converges", () => {
    const order = 8;
    const de = buildSurfaceDE(sierpinskiTetrahedron(), null, {
      order,
      plane: "xy",
    });
    const reference = expandedReference(de);
    const rng = mulberry32(4242);
    for (let i = 0; i < 200; i++) {
      // Radii collapsing onto the axis, where the sectors are within
      // fp-noise of each other and a fold's choice is arbitrary.
      const radius = 10 ** (-1 - 6 * rng());
      const p = aboutZ(radius, rng() * 2 * Math.PI, (rng() - 0.5) * 1.5);
      expect(estimateDistanceRefined(de, p)).toBeCloseTo(
        estimateDistanceRefined(reference, p),
        9,
      );
    }
  });

  it("stays a valid bound for probes exactly ON the symmetry axis", () => {
    // The axis is the sweep's one genuinely degenerate configuration: every
    // sector rotation FIXES it, so all `order` sector points are bit-equal
    // and the candidate ladder sees exact ties. Validity is what has to
    // hold there — never a bound above the true distance — and it does.
    const transforms = sierpinskiTetrahedron();
    const symmetry = { order: 7, plane: "xy" } as const;
    const de = buildSurfaceDE(transforms, null, symmetry);
    const cloud = runChaosGame(
      transforms,
      20000,
      mulberry32(7),
      null,
      symmetry,
    );
    for (let i = 0; i < 60; i++) {
      const p: Vec3 = [0, 0, -2 + (4 * i) / 59];
      expect(estimateDistanceRefined(de, p)).toBeLessThanOrEqual(
        nearestDistance(cloud, p) + 1e-6,
      );
    }
  });

  it("splits exact sector ties deterministically where the expansion split them by rounding", () => {
    // The one place the sweep is not a pure repacking, pinned rather than
    // papered over. On the axis every sector's image is bit-identical under
    // the sweep, while the expansion's COMPOSED matrices carried per-copy
    // rounding that scattered the tie — so the two fill the beam with
    // different (equally certified) branches and their estimates part
    // company, with both estimators valid against the attractor
    // throughout. Off the axis, where nothing ties, the two agree to 1e-15
    // (the suites above). Probes sweep the segment of the axis inside the
    // bounding ball: outside it, the tighter probe-fit sphere bound
    // DOMINATES the returned max on both sides, which masks the tie noise
    // this test exists to pin (the original origin-ball sweep of
    // z in [-2, 2] measured 21/400 differing; the ball-clipped sweep keeps
    // the phenomenon observable regardless of how tight the fit gets).
    const de = buildSurfaceDE(sierpinskiTetrahedron(), null, {
      order: 5,
      plane: "xy",
    });
    const reference = expandedReference(de);
    const zLo = de.boundCenter[2] - de.boundingRadius;
    const zHi = de.boundCenter[2] + de.boundingRadius;
    let differing = 0;
    for (let i = 0; i < 400; i++) {
      const p: Vec3 = [0, 0, zLo + ((zHi - zLo) * i) / 399];
      const gap = Math.abs(
        estimateDistanceRefined(de, p) - estimateDistanceRefined(reference, p),
      );
      if (gap > SWEEP_FP_TOLERANCE) differing++;
      expect(gap).toBeLessThan(0.02);
    }
    expect(differing).toBeGreaterThan(0);
  });
});

describe("kaleidoscope orders the symmetry expansion could not carry", () => {
  // 4 base maps x order 8 = 32 expanded slots, past the tracer's 24-slot
  // budget: the class the mode used to refuse outright. The sweep carries it
  // in 4 slots, so the only question left is whether the estimate is any
  // good.
  const beyondCap = { order: 8, plane: "xy" } as const;

  it("builds in base-sized slots where the expansion would have overflowed", () => {
    const de = buildSurfaceDE(sierpinskiTetrahedron(), null, beyondCap);
    expect(de.maps).toHaveLength(4);
    expect(de.symmetry.order).toBe(8);
    expect(de.maps.length * de.symmetry.order).toBeGreaterThan(24);
  });

  it("reads as a hit on points sampled from the beyond-cap attractor", () => {
    const transforms = sierpinskiTetrahedron();
    const de = buildSurfaceDE(transforms, null, beyondCap);
    const cloud = runChaosGame(
      transforms,
      20000,
      mulberry32(42),
      null,
      beyondCap,
    );
    for (let i = 0; i < 300; i++) {
      const idx = (i * 61) % cloud.count;
      const p: Vec3 = [
        cloud.positions[idx * 3],
        cloud.positions[idx * 3 + 1],
        cloud.positions[idx * 3 + 2],
      ];
      expect(estimateDistanceRefined(de, p)).toBeLessThanOrEqual(
        0.02 * de.boundingRadius,
      );
    }
  });

  it("computes exactly what the expansion would have, 32 slots and all", () => {
    // The decisive one for the newly-admitted class: the estimate the mode
    // now serves is the estimate the old code would have produced if its
    // uniform arrays had been big enough. Measured over 3000 probes,
    // maxAbs = 8.9e-16.
    const de = buildSurfaceDE(sierpinskiTetrahedron(), null, beyondCap);
    const reference = expandedReference(de);
    expect(reference.maps).toHaveLength(32);
    const rng = mulberry32(31337);
    for (let i = 0; i < 600; i++) {
      const p: Vec3 = [(rng() - 0.5) * 3, (rng() - 0.5) * 3, (rng() - 0.5) * 3];
      expect(estimateDistanceRefined(de, p)).toBeCloseTo(
        estimateDistanceRefined(reference, p),
        9,
      );
    }
  });

  it("never over-estimates the distance to the beyond-cap attractor", () => {
    const transforms = sierpinskiTetrahedron();
    const de = buildSurfaceDE(transforms, null, beyondCap);
    const cloud = runChaosGame(
      transforms,
      20000,
      mulberry32(7),
      null,
      beyondCap,
    );
    const rng = mulberry32(1234);
    for (let i = 0; i < 200; i++) {
      const p: Vec3 = [(rng() - 0.5) * 3, (rng() - 0.5) * 3, (rng() - 0.5) * 3];
      expect(estimateDistanceRefined(de, p)).toBeLessThanOrEqual(
        nearestDistance(cloud, p) + 1e-6,
      );
    }
  });

  it("ghosts in voids at high order exactly as much as the expansion does", () => {
    // The feature's honest limitation, pinned to the ORDER rather than to
    // the sweep. The module doc's disclosed interaction — order >= 3
    // multiplies every branch, so levels with more simultaneous in-sphere
    // branches than the beam has slots get common — bites hard at order 8:
    // 11 of 101 genuine-void probes read under the marcher's 0.01R floor,
    // and the minimum void estimate goes slightly negative. The expansion
    // scores IDENTICALLY on the same probes, so lifting the cap exposes a
    // pre-existing high-order weakness rather than introducing one; the
    // beam width, not the map packing, is what would close it.
    const transforms = sierpinskiTetrahedron();
    const de = buildSurfaceDE(transforms, null, beyondCap);
    const reference = expandedReference(de);
    const R = de.boundingRadius;
    // Density is the subject: this test classifies probes as void via
    // `nearestDistance(cloud, p) <= 0.05 * R`, and a sparser cloud would
    // widen every gap and manufacture spurious "voids" rather than finding
    // the genuine ones the ghosting property is about. Kept well above the
    // 20k default (still 2.5x down from the 200k this once built).
    const cloud = runChaosGame(
      transforms,
      80000,
      mulberry32(7),
      null,
      beyondCap,
    );
    const rng = mulberry32(1234);
    let voidProbes = 0;
    let sweepGhosts = 0;
    let referenceGhosts = 0;
    for (let i = 0; i < 200; i++) {
      const p: Vec3 = [(rng() - 0.5) * 3, (rng() - 0.5) * 3, (rng() - 0.5) * 3];
      if (nearestDistance(cloud, p) <= 0.05 * R) continue;
      voidProbes++;
      if (estimateDistanceRefined(de, p) < 0.01 * R) sweepGhosts++;
      if (estimateDistanceRefined(reference, p) < 0.01 * R) referenceGhosts++;
    }
    expect(voidProbes).toBeGreaterThan(20);
    expect(sweepGhosts).toBe(referenceGhosts);
    expect(sweepGhosts).toBeGreaterThan(0);
  });
});

describe("estimateDistanceRefined cutoff on a swept kaleidoscope", () => {
  // The cutoff contract has to survive the sweep: the early-out exits sit
  // inside the loop the sector sweep now wraps.
  const symmetry = { order: 8, plane: "xy" } as const;

  it("returns the full-descent value whenever the result clears the cutoff", () => {
    const de = buildSurfaceDE(sierpinskiTetrahedron(), null, symmetry);
    const rng = mulberry32(31337);
    let cleared = 0;
    for (let i = 0; i < 300; i++) {
      const p: Vec3 = [(rng() - 0.5) * 3, (rng() - 0.5) * 3, (rng() - 0.5) * 3];
      const cutoff = 0.02 * de.boundingRadius;
      const early = estimateDistanceRefined(de, p, cutoff);
      if (early < cutoff) continue;
      cleared++;
      expect(early).toBe(estimateDistanceRefined(de, p));
    }
    expect(cleared).toBeGreaterThan(50);
  });

  it("agrees with the full descent whenever the result falls under the cutoff", () => {
    const de = buildSurfaceDE(sierpinskiTetrahedron(), null, symmetry);
    const rng = mulberry32(31337);
    let dipped = 0;
    for (let i = 0; i < 300; i++) {
      const p: Vec3 = [(rng() - 0.5) * 3, (rng() - 0.5) * 3, (rng() - 0.5) * 3];
      const cutoff = 0.02 * de.boundingRadius;
      const early = estimateDistanceRefined(de, p, cutoff);
      if (early >= cutoff) continue;
      dipped++;
      // The hit VERDICT is what the cutoff preserves, not the value.
      expect(estimateDistanceRefined(de, p)).toBeLessThan(cutoff);
    }
    expect(dipped).toBeGreaterThan(20);
  });
});

describe("stamps past evicted pieces on a kaleidoscope", () => {
  const stampBall = (position: Vec3, radius: number): Transform => ({
    id: 60,
    position,
    rotation: [0, 0, 0],
    scale: [0.5, 0.5, 0.5],
    emitter: {
      parts: [{ primitive: { kind: "sphere", radius }, combine: "union" }],
    },
  });

  it.each([
    ["plain", estimateDistance, []],
    ["refined", estimateDistanceRefined, []],
    ["fold descent", estimateDistance, ["boxfold"]],
  ] as const)(
    "never reads past one in any sector (%s)",
    (_, estimate, folds) => {
      // Twenty crowded maps, three sectors, and a band holding level 2 alone:
      // the beam evicts most in-ball pieces one level short of it. A fold map
      // only adds stamps to the ones posed here.
      const centre: Vec3 = [1.6, 0.4, 0];
      const crowd = Array.from({ length: 20 }, (_, i): Transform => ({
        id: 101 + i,
        position: [
          0.5 * Math.cos(2.4 * i),
          0.5 * Math.sin(2.4 * i),
          0.05 * (i - 9.5),
        ],
        rotation: [0, 0, 0],
        scale: [0.6, 0.6, 0.6],
      }));
      const de = buildSurfaceDE(
        [
          ...crowd,
          ...folds.map((type): Transform => ({
            id: 200,
            position: [0, 0, 0],
            rotation: [0, 0, 0],
            scale: [0.5, 0.5, 0.5],
            variations: [{ type, weight: 0.8 }],
          })),
          stampBall(centre, 0.5),
        ],
        null,
        { order: 3, plane: "xz" },
        { condensationDepthBand: { minDepth: 2, maxDepth: 2 } },
      );
      const sectors = ([x, y, z]: Vec3): Vec3[] =>
        [0, 1, 2].map((k) => {
          const c = Math.cos((2 * Math.PI * k) / 3);
          const s = Math.sin((2 * Math.PI * k) / 3);
          return [c * x + s * z, y, c * z - s * x];
        });
      const images = (points: Vec3[]): Vec3[] =>
        points.flatMap((p) =>
          crowd.flatMap(({ position }) =>
            sectors([
              0.6 * p[0] + position[0],
              0.6 * p[1] + position[1],
              0.6 * p[2] + position[2],
            ]),
          ),
        );
      const stamps = images(images(sectors(centre)));
      const radius = 0.5 * 0.5 * 0.6 * 0.6;
      // Two queries random ones rarely match: the nearest stamp of the first
      // hangs off a piece just outside its ball, and the fold descent evicts
      // the piece that holds the second's.
      const rng = mulberry32(4);
      const axis = (): number => (rng() - 0.5) * 2 * de.boundingRadius;
      const queries = Array.from({ length: 400 }, (): Vec3 => [
        axis(),
        axis(),
        axis(),
      ]);
      queries.push([0.102, 0.938, -1.095], [0.625, 0.301, -0.713]);
      let worst = -Infinity;
      for (const q of queries) {
        let nearest = Infinity;
        for (const c of stamps) {
          const d = Math.hypot(c[0] - q[0], c[1] - q[1], c[2] - q[2]);
          if (d < nearest) nearest = d;
        }
        worst = Math.max(
          worst,
          estimate(de, q) - Math.max(0, nearest - radius),
        );
      }
      expect(worst).toBeLessThan(1e-9);
    },
  );

  it("never draws an escaped piece's ball as a shell", () => {
    // The nearest surface is 0.31 away. Covering all six sectors with the
    // plain certificate scale * (r - R) read 0.0014 here, a hit.
    const de = buildSurfaceDE(
      [
        ...[0, 1, 2].map((i): Transform => ({
          id: i + 1,
          position: [0.9 + 0.25 * i, 0.3 * i, 0.2 * i],
          rotation: [0, 0, 0],
          scale: [0.45, 0.45, 0.45],
        })),
        stampBall([1.4, 0.5, 0.3], 0.4),
      ],
      null,
      { order: 6, plane: "xz" },
      { condensationDepthBand: { minDepth: 2 } },
    );
    expect(
      estimateDistanceRefined(de, [-0.028, 1.397, -1.075]),
    ).toBeGreaterThan(0.1);
  });
});

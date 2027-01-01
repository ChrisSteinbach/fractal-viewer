import type { SurfaceDE4, SurfaceDE4Map } from "../bounds/surface-de-state-4d";
import type { SymmetryParams, Transform } from "../shape/types";
import { symmetryRotation4, toTransform4 } from "../shape/affine4";
import { buildSurfaceDE4 } from "./surface-de-build-4d";
import { pentatope } from "../examples/presets-flakes";
import { mulberry32 } from "../shape/rng";
import type { Vec4, Vec3 } from "../shape/vec";
import { estimateDistance4Refined, estimateDistance4 } from "./surface-de-4d";
import { runChaosGame4 } from "../chaos/chaos-game-4d";
import {
  validityQueries,
  nearestDistance4,
  map4,
} from "./surface-de-4d.fixture";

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

// -----------------------------------------------------------------------
// The 4D kaleidoscope sector sweep — 3D's sweep shape one
// dimension up. The sweep re-associates `inv(M_i) . g_k^T . q` into
// `inv(M_i) . (g_k^T . q)` and walks the sectors incrementally off ONE
// backward-step matrix, so it is the SAME candidate set in the SAME
// (sector-major, `k*n + i`) order as an explicit expansion — only the
// floating-point association differs. These tests mirror the 3D suite's
// sweep section: agreement with the expansion (which lives below as
// `expandedReference4`), the strict lower-bound direction separately, the
// slab query's rotated half-extent, and the 4D novelties a blind mirror
// would get wrong (w-planes, the twist's double rotation, and the
// origin-anchored ball where 3D projects a fitted centre).
// -----------------------------------------------------------------------
const SWEEP4_FP_TOLERANCE = 1e-9;

/** Row-major 4x4 identity — the no-kaleidoscope backward step. */
const IDENTITY_STEP4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** Row-major 4x4 transpose, independent of the module under test. */
function transpose4x4(m: number[]): number[] {
  const out = new Array<number>(16);
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) out[r * 4 + c] = m[c * 4 + r];
  }
  return out;
}

/**
 * The symmetry EXPANSION the sweep replaces, preserved here and only here as
 * the reference oracle (the 3D suite's `expandedReference`, one dimension
 * up): materialise every kaleidoscope copy `g_k . f_i` into its own composed
 * inverse slot (`inv(M_i) . g_k^T`, sector-major, copy 0 unrotated first —
 * exactly `chaos-game-4d.ts`'s `k*n + i` slot order, with `g_k` the same
 * `symmetryRotation4` matrices `prepareChaosGame4` rotates copies by) and
 * hand back a symmetry-FREE {@link SurfaceDE4}. The composed copy's `invT`
 * is the base map's exactly: `-(inv(M_i) g_k^T)(g_k t_i) = -inv(M_i) t_i`.
 */
function expandedReference4(
  de: SurfaceDE4,
  symmetry: SymmetryParams,
): SurfaceDE4 {
  const { order } = de.symmetry;
  const maps: SurfaceDE4Map[] = [];
  for (let k = 0; k < order; k++) {
    const rot = symmetryRotation4(
      symmetry.plane,
      (2 * Math.PI * k) / order,
      symmetry.twist ?? 0,
    );
    const rotT = transpose4x4(rot);
    for (const base of de.maps) {
      const [gx, gy, gz, gw] = base.bnbDir;
      maps.push({
        invM: multiply4x4(base.invM, rotT),
        invT: base.invT,
        // The per-map post inverse is copy-independent (the sector sweep
        // carries the copy dependence), so every copy shares the base's.
        postInvM: base.postInvM,
        postInvT: base.postInvT,
        postSigmaMin: base.postSigmaMin,
        sigmaMin: base.sigmaMin,
        baseIndex: base.baseIndex,
        // Copied through for type completeness exactly like 3D's
        // expandedReference: fold slots are never run through this
        // expansion oracle (a fold does not commute with the copy
        // rotation, so an expanded fold slot would be algebraically
        // wrong — fold-kaleidoscope agreement is tested against clouds
        // and frontier replays instead).
        foldKind: base.foldKind,
        foldInvW: base.foldInvW,
        foldSigma: base.foldSigma,
        foldRadii: base.foldRadii,
        // Rotations leave singular values (and invT) alone; the
        // directional bound rotates with the matrix:
        // (invM·rotT)^T · d = rot · (invM^T · d).
        invMSigmaMin: base.invMSigmaMin,
        invTNorm: base.invTNorm,
        bnbDir: [
          rot[0] * gx + rot[1] * gy + rot[2] * gz + rot[3] * gw,
          rot[4] * gx + rot[5] * gy + rot[6] * gz + rot[7] * gw,
          rot[8] * gx + rot[9] * gy + rot[10] * gz + rot[11] * gw,
          rot[12] * gx + rot[13] * gy + rot[14] * gz + rot[15] * gw,
        ],
      });
    }
  }
  return { ...de, maps, symmetry: { order: 1, stepBack: IDENTITY_STEP4 } };
}

describe("sector sweep agreement with the symmetry expansion", () => {
  it("reproduces the expansion's estimate for an order-3 xy kaleidoscope — a w-free plane at twist 0", () => {
    const symmetry: SymmetryParams = { order: 3, plane: "xy" };
    const de = buildSurfaceDE4(pentatope(), null, symmetry);
    const reference = expandedReference4(de, symmetry);
    expect(de.maps).toHaveLength(5);
    expect(reference.maps).toHaveLength(15);
    const rng = mulberry32(1234);
    for (let i = 0; i < 120; i++) {
      const p: Vec4 = [
        (rng() - 0.5) * 3,
        (rng() - 0.5) * 3,
        (rng() - 0.5) * 3,
        (rng() - 0.5) * 3,
      ];
      expect(estimateDistance4Refined(de, p)).toBeCloseTo(
        estimateDistance4Refined(reference, p),
        9,
      );
    }
  });

  it("reproduces the expansion's estimate for an order-4 zw kaleidoscope — a w-plane", () => {
    const symmetry: SymmetryParams = { order: 4, plane: "zw" };
    const de = buildSurfaceDE4(pentatope(), null, symmetry);
    const reference = expandedReference4(de, symmetry);
    const rng = mulberry32(99);
    for (let i = 0; i < 120; i++) {
      const p: Vec4 = [
        (rng() - 0.5) * 3,
        (rng() - 0.5) * 3,
        (rng() - 0.5) * 3,
        (rng() - 0.5) * 3,
      ];
      expect(estimateDistance4Refined(de, p)).toBeCloseTo(
        estimateDistance4Refined(reference, p),
        9,
      );
    }
  });

  it("reproduces the expansion's estimate for an order-5 xy double rotation (twist 1) — the 4D novelty", () => {
    const symmetry: SymmetryParams = { order: 5, plane: "xy", twist: 1 };
    const de = buildSurfaceDE4(pentatope(), null, symmetry);
    const reference = expandedReference4(de, symmetry);
    expect(reference.maps).toHaveLength(25);
    const rng = mulberry32(2024);
    for (let i = 0; i < 100; i++) {
      const p: Vec4 = [
        (rng() - 0.5) * 3,
        (rng() - 0.5) * 3,
        (rng() - 0.5) * 3,
        (rng() - 0.5) * 3,
      ];
      expect(estimateDistance4Refined(de, p)).toBeCloseTo(
        estimateDistance4Refined(reference, p),
        9,
      );
    }
  });

  it("keeps the width-1 greedy descent on the expansion's numbers too", () => {
    // The legacy estimator shares the descent body, so it sweeps sectors on
    // exactly the same code path — pinned separately because its single
    // chain reaches different branches than the production beam does.
    const symmetry: SymmetryParams = { order: 5, plane: "xw" };
    const de = buildSurfaceDE4(pentatope(), null, symmetry);
    const narrow = { ...de, beamWidth: 1 } as const;
    const reference = {
      ...expandedReference4(de, symmetry),
      beamWidth: 1,
    } as const;
    const rng = mulberry32(555);
    for (let i = 0; i < 100; i++) {
      const p: Vec4 = [
        (rng() - 0.5) * 4,
        (rng() - 0.5) * 4,
        (rng() - 0.5) * 4,
        (rng() - 0.5) * 4,
      ];
      expect(estimateDistance4(narrow, p)).toBeCloseTo(
        estimateDistance4(reference, p),
        9,
      );
    }
  });

  it("never over-estimates the expansion's bound in any supported plane or twist", () => {
    // The direction that matters: an estimate ABOVE the reference's is a
    // march that steps through a surface. Asserted one-sided across every
    // plane, twists included, on both estimators.
    const table: SymmetryParams[] = [
      { order: 2, plane: "xy" },
      { order: 3, plane: "xz", twist: 1 },
      { order: 4, plane: "yz" },
      { order: 3, plane: "xw" },
      { order: 5, plane: "yw", twist: 2 },
      { order: 6, plane: "zw", twist: 1 },
    ];
    for (const symmetry of table) {
      const de = buildSurfaceDE4(pentatope(), null, symmetry);
      const reference = expandedReference4(de, symmetry);
      const rng = mulberry32(17);
      for (let i = 0; i < 60; i++) {
        const p: Vec4 = [
          (rng() - 0.5) * 3,
          (rng() - 0.5) * 3,
          (rng() - 0.5) * 3,
          (rng() - 0.5) * 3,
        ];
        expect(estimateDistance4Refined(de, p)).toBeLessThanOrEqual(
          estimateDistance4Refined(reference, p) + SWEEP4_FP_TOLERANCE,
        );
        expect(estimateDistance4(de, p)).toBeLessThanOrEqual(
          estimateDistance4(reference, p) + SWEEP4_FP_TOLERANCE,
        );
      }
    }
  });

  it("sweeps every sector at any blend, exactly as the expansion included every copy", () => {
    // SymmetryParams.blend fades the rotated copies' SELECTION WEIGHTS, not
    // their geometry — a DE built at blend 0 still describes the full
    // kaleidoscope, not the bare base system (the 3D module doc's BLEND
    // rule, dimension-free).
    for (const blend of [0, 0.35, 1]) {
      const symmetry: SymmetryParams = { order: 4, plane: "zw", blend };
      const de = buildSurfaceDE4(pentatope(), null, symmetry);
      expect(de.symmetry.order).toBe(4);
      const reference = expandedReference4(de, symmetry);
      const rng = mulberry32(1010);
      for (let i = 0; i < 40; i++) {
        const p: Vec4 = [
          (rng() - 0.5) * 3,
          (rng() - 0.5) * 3,
          (rng() - 0.5) * 3,
          (rng() - 0.5) * 3,
        ];
        expect(estimateDistance4Refined(de, p)).toBeCloseTo(
          estimateDistance4Refined(reference, p),
          9,
        );
      }
    }
  });
});

describe("estimateDistance4 with kaleidoscope symmetry", () => {
  it("reads near zero for points sampled on the symmetric attractor, rotated copies included", () => {
    // An xw kaleidoscope turns base structure INTO w, so these samples
    // cover copies a 3D sweep could never produce; the true-ancestor-branch
    // argument (a point ON the attractor can never earn a positive bound)
    // holds for the swept candidate set exactly as for the expanded one.
    const transforms = pentatope();
    const symmetry: SymmetryParams = { order: 3, plane: "xw" };
    const de = buildSurfaceDE4(transforms, null, symmetry);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      20000,
      mulberry32(42),
      null,
      symmetry,
    );
    for (let i = 0; i < 200; i++) {
      const idx = (i * 61) % cloud.count;
      const p: Vec4 = [
        cloud.positions[idx * 3],
        cloud.positions[idx * 3 + 1],
        cloud.positions[idx * 3 + 2],
        cloud.w[idx],
      ];
      expect(estimateDistance4Refined(de, p)).toBeLessThanOrEqual(0.08);
    }
  });

  it("stays conservative against the sampled symmetric attractor for off-attractor queries on a w-plane kaleidoscope", () => {
    // Strict fp tolerance holds here (measured, this suite): pentatope's
    // zw-rotated copies separate cleanly, so the >= 5-simultaneous
    // in-sphere drops that loosen dense kaleidoscopes never fire on this
    // probe set — contrast the off-origin twisted suite at the end of this
    // file, which needs (and documents) the disclosed residual band.
    const transforms = pentatope();
    const symmetry: SymmetryParams = { order: 4, plane: "zw" };
    const de = buildSurfaceDE4(transforms, null, symmetry);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      20000,
      mulberry32(1),
      null,
      symmetry,
    );
    for (const q of validityQueries(cloud)) {
      const truth = nearestDistance4(cloud, q);
      expect(estimateDistance4(de, q)).toBeLessThanOrEqual(truth + 1e-9);
      expect(estimateDistance4Refined(de, q)).toBeLessThanOrEqual(truth + 1e-9);
    }
  });
});

describe("kaleidoscope order 1 is the identity", () => {
  it("returns bit-identical estimates to a build without symmetry, for any plane and twist", () => {
    const transforms = pentatope();
    const plain = buildSurfaceDE4(transforms);
    const identities: SymmetryParams[] = [
      { order: 1, plane: "xy" },
      { order: 1, plane: "zw", twist: 1 },
    ];
    for (const symmetry of identities) {
      const de = buildSurfaceDE4(transforms, null, symmetry);
      // The probe is byte-identical at order 1 (prepareChaosGame4's order-1
      // expansion is a no-op), so the whole build matches, radius included.
      expect(de.boundingRadius).toBe(plain.boundingRadius);
      const rng = mulberry32(11);
      for (let i = 0; i < 60; i++) {
        const p: Vec4 = [
          (rng() - 0.5) * 4,
          (rng() - 0.5) * 4,
          (rng() - 0.5) * 4,
          (rng() - 0.5) * 4,
        ];
        expect(estimateDistance4(de, p)).toBe(estimateDistance4(plain, p));
        expect(estimateDistance4Refined(de, p)).toBe(
          estimateDistance4Refined(plain, p),
        );
      }
    }
  });
});

describe("slab queries rotate the carried half-extent through the sectors", () => {
  it("matches the expansion with a nonzero half-extent on a w-plane kaleidoscope", () => {
    // The expansion's composed inverse rotates the extent through its own
    // matrix product, so this equality pins the sweep's per-sector extent
    // rotation — an unrotated extent would march the wrong segment in
    // every k > 0 sector and break it.
    const symmetry: SymmetryParams = { order: 4, plane: "xw" };
    const de = buildSurfaceDE4(pentatope(), null, symmetry);
    const reference = expandedReference4(de, symmetry);
    const halfExtent: Vec4 = [0, 0, 0, 0.08];
    const rng = mulberry32(88);
    for (let i = 0; i < 80; i++) {
      const p: Vec4 = [
        (rng() - 0.5) * 3,
        (rng() - 0.5) * 3,
        (rng() - 0.5) * 3,
        (rng() - 0.5) * 3,
      ];
      expect(estimateDistance4Refined(de, p, 0, halfExtent)).toBeCloseTo(
        estimateDistance4Refined(reference, p, 0, halfExtent),
        9,
      );
      expect(estimateDistance4(de, p, halfExtent)).toBeCloseTo(
        estimateDistance4(reference, p, halfExtent),
        9,
      );
    }
  });

  it("matches the expansion with a nonzero half-extent under a double rotation (twist 1)", () => {
    const symmetry: SymmetryParams = { order: 3, plane: "yz", twist: 1 };
    const de = buildSurfaceDE4(pentatope(), null, symmetry);
    const reference = expandedReference4(de, symmetry);
    const halfExtent: Vec4 = [0, 0, 0, 0.08];
    const rng = mulberry32(313);
    for (let i = 0; i < 80; i++) {
      const p: Vec4 = [
        (rng() - 0.5) * 3,
        (rng() - 0.5) * 3,
        (rng() - 0.5) * 3,
        (rng() - 0.5) * 3,
      ];
      expect(estimateDistance4Refined(de, p, 0, halfExtent)).toBeCloseTo(
        estimateDistance4Refined(reference, p, 0, halfExtent),
        9,
      );
      expect(estimateDistance4(de, p, halfExtent)).toBeCloseTo(
        estimateDistance4(reference, p, halfExtent),
        9,
      );
    }
  });

  it("sees a rotated copy that only the slab's rotated segment can reach", () => {
    // FLAT base maps (their own attractor pins to w = 0) under an xw
    // kaleidoscope: any sample with |w| clearly off zero sits on a ROTATED
    // copy. A slab query centred 0.9h short of such a sample in w reaches
    // it only through the carried segment, which the descent must turn
    // through the sectors along with the point (design point D); the point
    // query at the same centre misses the copy for most samples, which is
    // what makes the segment's reach observable. Scale 0.4 keeps the
    // 8-copy attractor sparse enough for that contrast (measured, this
    // suite: slab reads under eps on 40/40 samples while the point query
    // misses 31/40 — scale-0.5 maps left it a near-space-filling dust the
    // point query found other content in, 9/40).
    const flat = [
      map4({ position: [0.6, 0.2, -0.1], scale: [0.4, 0.4, 0.4] }),
      map4({ id: 1, position: [-0.4, 0.35, 0.3], scale: [0.4, 0.4, 0.4] }),
    ];
    const symmetry: SymmetryParams = { order: 4, plane: "xw" };
    const de = buildSurfaceDE4(flat, null, symmetry);
    const cloud = runChaosGame4(
      flat.map(toTransform4),
      20000,
      mulberry32(1),
      null,
      symmetry,
    );
    const eps = 0.005 * de.boundingRadius;
    const h = 0.12;
    const halfExtent: Vec4 = [0, 0, 0, h];
    let checked = 0;
    let missedByPointQuery = 0;
    for (let i = 0; i < cloud.count && checked < 40; i++) {
      if (Math.abs(cloud.w[i]) < 0.25) continue;
      const p: Vec4 = [
        cloud.positions[i * 3],
        cloud.positions[i * 3 + 1],
        cloud.positions[i * 3 + 2],
        cloud.w[i] - 0.9 * h,
      ];
      expect(estimateDistance4Refined(de, p, 0, halfExtent)).toBeLessThan(eps);
      if (estimateDistance4Refined(de, p) >= eps) missedByPointQuery++;
      checked++;
    }
    expect(checked).toBe(40);
    expect(missedByPointQuery).toBeGreaterThan(checked / 2);
  });
});

describe("twisted symmetry on an off-origin attractor stays conservative (the fixed-subspace two-case)", () => {
  // The one place a blind 3D mirror would go wrong: 3D recentres its
  // probe-fit ball by zeroing the two IN-PLANE coordinates (projection onto
  // the rotation axis, the group-fixed subspace). Under a twist the
  // generator fixes ONLY the origin — both angles are nonzero multiples of
  // 2π/order inside (0, 2π) — so that same projection would leave a
  // NON-invariant centre and an unsound certificate. The 4D ball is
  // origin-anchored (surface-de-4d.ts never adopted the centred fit), which
  // every generator fixes; these tests make that observable by driving the
  // base attractor far off-origin inside the twist plane, where an invalid
  // recentred bound would overshoot near the rotated copies.
  const offOrigin = () => [
    map4({ position: [0.5, 0.35, 0.2], rotation: [0.4, 0.2, -0.3] }),
    map4({ id: 1, position: [0.65, 0.15, -0.1], rotation: [-0.2, 0.5, 0.1] }),
    map4({ id: 2, position: [0.45, 0.5, 0.05], rotation: [0.1, -0.3, 0.6] }),
  ];

  it("never exceeds the sampled distance under a twist-1 kaleidoscope whose base attractor sits far off-origin, within the disclosed kaleidoscope residual", () => {
    // Tolerance is the KALEIDOSCOPE residual band, not fp noise:
    // orders >= 3 multiply every branch, so the >= 5 simultaneous
    // in-sphere drops that break strict beam validity get common (the 3D
    // module doc discloses ~2.6%R for fast-map kaleidoscopes). Measured on
    // THIS system (probe-overshoot harness, 520 queries): 3 overshoots,
    // worst 1.66%R, and the sweep matches the EXPANSION to 6.1e-16 at
    // every one of them — the residual is the beam's, present under the
    // old expansion too, not the sweep's or the origin-anchored ball's. A
    // wrongly recentred ball (the complement-plane projection a blind 3D
    // mirror would apply, invalid under a twist) would overshoot by the
    // centre offset's scale — tens of %R — so the 3%R band still
    // discriminates exactly the failure this test exists to catch.
    const transforms = offOrigin();
    const symmetry: SymmetryParams = { order: 3, plane: "xy", twist: 1 };
    const de = buildSurfaceDE4(transforms, null, symmetry);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      20000,
      mulberry32(1),
      null,
      symmetry,
    );
    const residual = 0.03 * de.boundingRadius;
    for (const q of validityQueries(cloud)) {
      const truth = nearestDistance4(cloud, q);
      expect(estimateDistance4(de, q)).toBeLessThanOrEqual(truth + residual);
      expect(estimateDistance4Refined(de, q)).toBeLessThanOrEqual(
        truth + residual,
      );
    }
  });

  it("matches the expansion on that same off-origin twisted system", () => {
    const transforms = offOrigin();
    const symmetry: SymmetryParams = { order: 3, plane: "xy", twist: 1 };
    const de = buildSurfaceDE4(transforms, null, symmetry);
    const reference = expandedReference4(de, symmetry);
    const rng = mulberry32(747);
    for (let i = 0; i < 80; i++) {
      const p: Vec4 = [
        (rng() - 0.5) * 4,
        (rng() - 0.5) * 4,
        (rng() - 0.5) * 4,
        (rng() - 0.5) * 4,
      ];
      expect(estimateDistance4Refined(de, p)).toBeCloseTo(
        estimateDistance4Refined(reference, p),
        9,
      );
    }
  });
});

describe("stamps past evicted pieces on a 4D kaleidoscope", () => {
  // The 3D twins' scenes, flat at w = 0, where the slice is theirs.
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
    ["plain", estimateDistance4, []],
    ["refined", estimateDistance4Refined, []],
    ["fold descent", estimateDistance4, ["boxfold"]],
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
      const de = buildSurfaceDE4(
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
      // Three queries random ones rarely match: the nearest stamp of the first
      // hangs off a piece just outside its ball, that of the second off one the
      // rank-3/4 slots displaced, and the fold descent evicts the third's.
      const rng = mulberry32(4);
      const axis = (): number => (rng() - 0.5) * 2 * de.boundingRadius;
      const queries = Array.from({ length: 400 }, (): Vec3 => [
        axis(),
        axis(),
        axis(),
      ]);
      queries.push(
        [0.102, 0.938, -1.095],
        [0.287, 0.667, -0.733],
        [-0.551, 1.043, -0.234],
      );
      let worst = -Infinity;
      for (const q of queries) {
        let nearest = Infinity;
        for (const c of stamps) {
          const d = Math.hypot(c[0] - q[0], c[1] - q[1], c[2] - q[2]);
          if (d < nearest) nearest = d;
        }
        worst = Math.max(
          worst,
          estimate(de, [...q, 0]) - Math.max(0, nearest - radius),
        );
      }
      expect(worst).toBeLessThan(1e-9);
    },
  );

  it("never draws an escaped piece's ball as a shell", () => {
    // The nearest surface is 0.22 away. Covering all six sectors with the
    // plain certificate scale * (r - R) read 0.0017 here, a hit.
    const de = buildSurfaceDE4(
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
      estimateDistance4Refined(de, [0.379, -0.222, 0.375, 0]),
    ).toBeGreaterThan(0.1);
  });
});

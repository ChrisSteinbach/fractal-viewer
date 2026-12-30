import {
  applyAffine4,
  composeAffine4,
  embedTransform3,
  symmetryRotation4,
  toTransform4,
} from "../shape/affine4";
import {
  CHAOS_SUB_ORBIT_POINTS,
  ESCAPE_LIMIT,
  WARMUP_ITERATIONS,
  plotPoint,
} from "./chaos-game-orbit";
import {
  DEFAULT_COLOR_SPEED,
  MAX_TRANSFORMS,
  derivedColorIndex,
  effectiveSymmetryOrder,
  prepareChaosGame,
} from "./chaos-game-prepare";
import { runChaosGame } from "./chaos-game";
import { pickIndex4, plotPoint4, stepOrbit4 } from "./chaos-game-orbit-4d";
import { prepareChaosGame4 } from "./chaos-game-prepare-4d";
import { runChaosGame4 } from "./chaos-game-4d";
import { runChaosGame4TiledPoints } from "./chaos-game-tiled-4d";
import type { PreparedChaosGame4 } from "./chaos-game-prepare-4d";
import { fernSpongeIsolated } from "../examples/presets-compositions";
import { pentatope, sierpinskiTetrahedron } from "../examples/presets-flakes";
import { prepareShapeSampler } from "../shape/shapes";
import type { ShapeSpec, Bounds4, Transform, Transform4 } from "../shape/types";
import { iterationRng, mulberry32 } from "../shape/rng";
import type { IterationRng, Rng } from "../shape/rng";
import { composeVariations4, preAffineCoupling4 } from "../shape/variations4";
import { resolvePointTilingPlan } from "./point-tiling-plan";
import {
  foldToChamber,
  resolveTiling,
  TILING_GROUP_INFO,
} from "../shape/tiling";
import type { Vec4 } from "../shape/vec";

describe("runChaosGame4TiledPoints", () => {
  it("applies genuine 4D finite images before view reduction with an origin pivot", () => {
    const source = foldToChamber(
      TILING_GROUP_INFO.f4,
      [0.13, -0.27, 0.41, 0.59],
      [0, 0, 0, 0],
    )! as Vec4;
    const plan = resolvePointTilingPlan(resolveTiling({ group: "f4" }), 4)!;
    const result = runChaosGame4TiledPoints(
      [{ position: source, scale: [0, 0, 0, 0] }],
      300,
      plan,
      mulberry32(7),
    );

    expect(result.count).toBe(300);
    expect(result.positions).toHaveLength(900);
    expect(result.w).toHaveLength(300);
    expect(result.canonicalPositions).toHaveLength(900);
    expect(result.canonicalW).toHaveLength(300);
    expect(result.pointTilingState.attempts).toBe(2);
    expect(result.center).toEqual([0, 0, 0, 0]);
    expect(result.canonicalCenter).toEqual(source);
    expect(result.originRadius).toBe(result.radius);
    expect(
      Array.from(result.w).some((value) => value !== Math.fround(source[3])),
    ).toBe(true);
    for (let i = 0; i < result.count; i++) {
      expect(
        Array.from(result.canonicalPositions.subarray(i * 3, i * 3 + 3)),
      ).toEqual(source.slice(0, 3).map(Math.fround));
      expect(result.canonicalW[i]).toBe(Math.fround(source[3]));
      expect(result.transformIndices[i]).toBe(0);
    }
    let expectedRadius = 0;
    for (let i = 0; i < result.count; i++) {
      expectedRadius = Math.max(
        expectedRadius,
        Math.hypot(
          result.positions[i * 3],
          result.positions[i * 3 + 1],
          result.positions[i * 3 + 2],
          result.w[i],
        ),
      );
    }
    expect(result.radius).toBe(expectedRadius);
  });

  it("bounds minimum-scale lattice proposals and keeps unit-density source provenance", () => {
    const plan = resolvePointTilingPlan(
      resolveTiling({ kind: "lattice", cellScale: 1 }, 1),
      4,
    )!;
    const source: Vec4 = [0.1, 0.2, 0.3, 0.4];
    const result = runChaosGame4TiledPoints(
      [{ position: source, scale: [0, 0, 0, 0] }],
      64,
      plan,
      mulberry32(19),
    );

    expect(result.count).toBe(64);
    expect(result.pointTilingState.attempts).toBeLessThanOrEqual(512);
    expect(result.pointTilingState.candidateTests).toBe(
      result.pointTilingState.attempts,
    );
    expect(result.pointTilingState.candidateTests).toBeLessThanOrEqual(512);
    for (let i = 0; i < result.count; i++) {
      expect(
        Array.from(result.canonicalPositions.subarray(i * 3, i * 3 + 3)),
      ).toEqual(source.slice(0, 3).map(Math.fround));
      expect(result.canonicalW[i]).toBe(Math.fround(source[3]));
    }
  });

  it("returns zero-length raw and canonical prefixes for empty content", () => {
    const plan = resolvePointTilingPlan(
      resolveTiling({
        group: "a4",
        clip: {
          parts: [
            {
              primitive: { kind: "sphere", radius: 0.1 },
              combine: "union",
              pose: { offset: [100, 100, 100] },
            },
          ],
        },
      }),
      4,
    )!;
    const result = runChaosGame4TiledPoints(
      pentatopeGasket(),
      9,
      plan,
      mulberry32(23),
    );

    expect(result.count).toBe(0);
    expect(result.positions).toHaveLength(0);
    expect(result.w).toHaveLength(0);
    expect(result.canonicalPositions).toHaveLength(0);
    expect(result.canonicalW).toHaveLength(0);
    expect(result.pointTilingState.attempts).toBe(72);
    expect(result.center).toEqual([0, 0, 0, 0]);
    expect(result.canonicalCenter).toEqual([0, 0, 0, 0]);
    expect(result.radius).toBe(0);
    expect(result.originRadius).toBe(0);
    expect(result.bounds).toEqual({
      minX: 0,
      maxX: 0,
      minY: 0,
      maxY: 0,
      minZ: 0,
      maxZ: 0,
      minW: 0,
      maxW: 0,
    });
  });

  it("uses 4D source attempts for chi re-fuse and iteration numbering", () => {
    const plan = resolvePointTilingPlan(
      resolveTiling({
        group: "a4",
        clip: {
          parts: [
            {
              primitive: { kind: "sphere", radius: 0.1 },
              combine: "union",
              pose: { offset: [100, 100, 100] },
            },
          ],
        },
      }),
      4,
    )!;
    const transforms = fernSpongeIsolated().map(toTransform4);
    const requested = 600;
    const attempts = requested * 8;
    const tiledPrimary = mulberry32(117);
    const legacyPrimary = mulberry32(117);
    const tiledIteration = iterationRng(991);
    const legacyIteration = iterationRng(991);

    const tiled = runChaosGame4TiledPoints(
      transforms,
      requested,
      plan,
      tiledPrimary,
      null,
      { order: 1, plane: "xz" },
      tiledIteration,
    );
    runChaosGame4(
      transforms,
      attempts,
      legacyPrimary,
      null,
      { order: 1, plane: "xz" },
      legacyIteration,
    );

    expect(tiled.pointTilingState.attempts).toBe(attempts);
    expect(tiledPrimary()).toBe(legacyPrimary());
    expect(tiledIteration.draw()).toBe(legacyIteration.draw());
  });
});

// presets4.ts (the 4D spike's native-Transform4 preset module) was deleted
// once "4D" was unified into an ordinary Transform's optional `w`
// block: `presets-flakes.ts`'s `pentatope` + `toTransform4` now produce the
// bit-identical Transform4[] its old `pentatopeGasket` did (composeAffine4
// skips the lift's all-zero rotation exactly like an absent one — see
// presets.test.ts), so this local alias keeps every assertion below
// unchanged.
function pentatopeGasket(): Transform4[] {
  return pentatope().map(toTransform4);
}

function makeMaps(count: number): Transform4[] {
  return Array.from({ length: count }, (): Transform4 => ({
    position: [0.25, 0.25, 0.25, 0.25],
    scale: [0.5, 0.5, 0.5, 0.5],
  }));
}

describe("runChaosGame4 result shape", () => {
  it("returns an empty result with no transforms", () => {
    const result = runChaosGame4([], 1000);
    expect(result.count).toBe(0);
    expect(result.positions).toHaveLength(0);
    expect(result.w).toHaveLength(0);
    expect(result.transformIndices).toHaveLength(0);
    expect(result.radius).toBe(0);
    expect(result.originRadius).toBe(0);
    expect(result.center).toEqual([0, 0, 0, 0]);
    expect(result.bounds).toEqual({
      minX: 0,
      maxX: 0,
      minY: 0,
      maxY: 0,
      minZ: 0,
      maxZ: 0,
      minW: 0,
      maxW: 0,
    });
  });

  it("returns an empty result for zero points", () => {
    const result = runChaosGame4(makeMaps(4), 0);
    expect(result.count).toBe(0);
    expect(result.positions).toHaveLength(0);
    expect(result.w).toHaveLength(0);
  });

  it("produces count points with matching buffer lengths", () => {
    const result = runChaosGame4(makeMaps(4), 500, mulberry32(1));
    expect(result.count).toBe(500);
    expect(result.positions).toHaveLength(500 * 3);
    expect(result.w).toHaveLength(500);
    expect(result.transformIndices).toHaveLength(500);
  });

  it("rejects systems with more than the supported number of transforms", () => {
    expect(() => runChaosGame4(makeMaps(MAX_TRANSFORMS + 1), 10)).toThrow(
      RangeError,
    );
  });
});

describe("runChaosGame4 determinism", () => {
  it("is byte-for-byte identical for a given seed", () => {
    const a = runChaosGame4(pentatopeGasket(), 400, mulberry32(7));
    const b = runChaosGame4(pentatopeGasket(), 400, mulberry32(7));
    expect(Array.from(a.positions)).toEqual(Array.from(b.positions));
    expect(Array.from(a.w)).toEqual(Array.from(b.w));
    expect(Array.from(a.transformIndices)).toEqual(
      Array.from(b.transformIndices),
    );
  });

  it("records each 4D orbit point, w included, without changing the run", () => {
    const orbit = new Float32Array(400 * 4);
    const a = runChaosGame4(
      pentatopeGasket(),
      400,
      mulberry32(7),
      null,
      undefined,
      undefined,
      null,
      null,
      orbit,
    );
    const b = runChaosGame4(pentatopeGasket(), 400, mulberry32(7));
    expect(Array.from(a.positions)).toEqual(Array.from(b.positions));
    const plotted = Array.from({ length: 400 }, (_, i) => [
      b.positions[i * 3],
      b.positions[i * 3 + 1],
      b.positions[i * 3 + 2],
      b.w[i],
    ]).flat();
    expect(Array.from(orbit)).toEqual(plotted);
  });

  it("differs for a different seed", () => {
    const a = runChaosGame4(pentatopeGasket(), 400, mulberry32(7));
    const b = runChaosGame4(pentatopeGasket(), 400, mulberry32(8));
    expect(Array.from(a.positions)).not.toEqual(Array.from(b.positions));
  });

  // Golden pin (the prepared-seam refactor): exact values captured from the
  // UNMODIFIED (pre-prepareChaosGame4) implementation. If the seam refactor
  // changes RNG consumption order, this fails — fix the refactor, never these
  // constants.
  it("is unchanged by the prepared-seam refactor (golden pin, pentatope, seed 123)", () => {
    const result = runChaosGame4(
      pentatope().map(toTransform4),
      10_000,
      mulberry32(123),
      null,
    );
    let posSum = 0;
    for (const v of result.positions) posSum += v;
    let wSum = 0;
    for (const v of result.w) wSum += v;
    let idxSum = 0;
    for (const v of result.transformIndices) idxSum += v;
    expect(posSum).toBe(-35.70872919570684);
    expect(wSum).toBe(19.6837997417897);
    expect(idxSum).toBe(20069);
    expect(result.radius).toBe(1.13994626685649);
    expect(result.center).toEqual([
      -0.0003939631899278484, -0.000957899587122335, -0.000301348846510896,
      0.3673757091824691,
    ]);
    expect(Array.from(result.positions.slice(0, 9))).toEqual([
      -0.007044479250907898, 0.4197215735912323, -0.13282717764377594,
      0.2759862542152405, 0.48936927318573, 0.21309490501880646,
      0.41750162839889526, 0.5241931080818176, 0.38605594635009766,
    ]);
    expect(Array.from(result.w.slice(0, 3))).toEqual([
      -0.24938935041427612, -0.24969467520713806, -0.24984733760356903,
    ]);
  });
});

describe("runChaosGame4 escape guard", () => {
  it("keeps every coordinate finite and within the escape limit under an expansive map", () => {
    // A single net-expansive map (scale 3) sends the orbit to infinity; the
    // reseed guard — extended to w — must catch it before anything is recorded.
    const expansive: Transform4[] = [
      { position: [0.1, 0, 0, 0.1], scale: [3, 3, 3, 3] },
    ];
    const result = runChaosGame4(expansive, 4000, mulberry32(4));
    for (let i = 0; i < result.count; i++) {
      const x = result.positions[i * 3];
      const y = result.positions[i * 3 + 1];
      const z = result.positions[i * 3 + 2];
      const w = result.w[i];
      for (const c of [x, y, z, w]) {
        expect(Number.isFinite(c)).toBe(true);
        expect(Math.abs(c)).toBeLessThanOrEqual(ESCAPE_LIMIT);
      }
    }
  });
});

describe("runChaosGame4 weighting", () => {
  it("draws maps in proportion to their weights (3:1 ≈ 75%)", () => {
    // Identical geometry so only the weights bias the pick.
    const maps: Transform4[] = [
      { position: [0.3, 0, 0, 0], scale: [0.5, 0.5, 0.5, 0.5], weight: 3 },
      { position: [-0.3, 0, 0, 0], scale: [0.5, 0.5, 0.5, 0.5], weight: 1 },
    ];
    const result = runChaosGame4(maps, 20000, mulberry32(5));
    let zero = 0;
    for (const idx of result.transformIndices) if (idx === 0) zero++;
    const share = zero / result.count;
    expect(share).toBeGreaterThan(0.72);
    expect(share).toBeLessThan(0.78);
  });
});

describe("runChaosGame4 embedding a 3D system (structural equivalence)", () => {
  it("attracts an embedded 3D system to the w = 0 slice while reproducing its xyz attractor", () => {
    // A 3D transform embeds with scale w = its mean spatial contraction (see
    // embedTransform3's JSDoc — this is what keeps later 4D parameter edits
    // contractive), so the seed's w decays geometrically: ~2^-100 after the
    // warmup alone for these ½-scale maps. The attractor genuinely lives in
    // the w = 0 slice, and the xyz attractor matches a native 3D run of the
    // same preset (a different RNG stream, so bounds agree only to within the
    // sampling slop of the shared attractor).
    const embedded = sierpinskiTetrahedron().map(embedTransform3);
    const four = runChaosGame4(embedded, 50000, mulberry32(11));

    // The whole cloud has collapsed onto w = 0 (far below Float32 precision).
    expect(Math.abs(four.bounds.minW)).toBeLessThan(1e-25);
    expect(Math.abs(four.bounds.maxW)).toBeLessThan(1e-25);
    // center.w follows, so w never inflates the framing radius.
    expect(Math.abs(four.center[3])).toBeLessThan(1e-25);

    const three = runChaosGame(sierpinskiTetrahedron(), 50000, mulberry32(23));
    expect(four.bounds.minX).toBeCloseTo(three.bounds.minX, 1);
    expect(four.bounds.maxX).toBeCloseTo(three.bounds.maxX, 1);
    expect(four.bounds.minY).toBeCloseTo(three.bounds.minY, 1);
    expect(four.bounds.maxY).toBeCloseTo(three.bounds.maxY, 1);
    expect(four.bounds.minZ).toBeCloseTo(three.bounds.minZ, 1);
    expect(four.bounds.maxZ).toBeCloseTo(three.bounds.maxZ, 1);
  });
});

describe("runChaosGame4 with variations", () => {
  it("stays bounded and reproducible with a spherical variation and a seed", () => {
    // Two contractive maps, one carrying a nonlinear spherical warp (the full 4D
    // radius genuinely participates). The warp can send a near-origin point far
    // out; the escape guard — which now runs AFTER the warp — must keep every
    // recorded coordinate finite and within the escape limit.
    const maps: Transform4[] = [
      {
        position: [0.3, 0.1, -0.2, 0.15],
        scale: [0.5, 0.5, 0.5, 0.5],
        variations: [{ type: "spherical", weight: 0.6 }],
      },
      { position: [-0.3, 0.2, 0.15, -0.1], scale: [0.5, 0.5, 0.5, 0.5] },
    ];
    const a = runChaosGame4(maps, 5000, mulberry32(7));
    const b = runChaosGame4(maps, 5000, mulberry32(7));
    // Byte-for-byte reproducible for a given seed (the warp draws no RNG, but the
    // path is otherwise identical run to run).
    expect(Array.from(a.positions)).toEqual(Array.from(b.positions));
    expect(Array.from(a.w)).toEqual(Array.from(b.w));
    for (let i = 0; i < a.count; i++) {
      for (const c of [
        a.positions[i * 3],
        a.positions[i * 3 + 1],
        a.positions[i * 3 + 2],
        a.w[i],
      ]) {
        expect(Number.isFinite(c)).toBe(true);
        expect(Math.abs(c)).toBeLessThanOrEqual(ESCAPE_LIMIT);
      }
    }
  });
});

describe("runChaosGame4 embedding a 3D system WITH variations (anchor property end-to-end)", () => {
  it("collapses w onto the w = 0 slice while reproducing the warped xyz attractor", () => {
    // A Sierpinski tetrahedron with a spherical variation on one map — a system
    // that genuinely HAS a nonlinear warp. Because the 4D lift is w = 0-exact
    // (the anchor property), the embedded system's w = 0 slice warps bit-for-bit
    // like the native 3D path: w decays geometrically onto 0 (the map contracts
    // w at its mean spatial rate), and the xyz attractor matches a 3D run of the
    // identical warped system (a different RNG stream, so bounds agree only to
    // within sampling slop of the shared attractor).
    const system: Transform[] = sierpinskiTetrahedron().map((t, i) =>
      i === 0 ? { ...t, variations: [{ type: "spherical", weight: 0.6 }] } : t,
    );
    const embedded = system.map(embedTransform3);
    const four = runChaosGame4(embedded, 50000, mulberry32(11));

    // The whole cloud has collapsed onto w = 0 (far below Float32 precision),
    // so bounds.minW/maxW — the extremes of w — bound every recorded point.
    expect(Math.abs(four.bounds.minW)).toBeLessThan(1e-25);
    expect(Math.abs(four.bounds.maxW)).toBeLessThan(1e-25);
    expect(Math.abs(four.center[3])).toBeLessThan(1e-25);

    const three = runChaosGame(system, 50000, mulberry32(23));
    expect(four.bounds.minX).toBeCloseTo(three.bounds.minX, 1);
    expect(four.bounds.maxX).toBeCloseTo(three.bounds.maxX, 1);
    expect(four.bounds.minY).toBeCloseTo(three.bounds.minY, 1);
    expect(four.bounds.maxY).toBeCloseTo(three.bounds.maxY, 1);
    expect(four.bounds.minZ).toBeCloseTo(three.bounds.minZ, 1);
    expect(four.bounds.maxZ).toBeCloseTo(three.bounds.maxZ, 1);
  });
});

describe("runChaosGame4 with a final-transform lens", () => {
  it("bends the plotted cloud through the lens without feeding back into the orbit", () => {
    // A pure-affine lens consumes no RNG, so the underlying orbit — and thus the
    // transform indices — stay identical to a run without it; only the plotted
    // positions change, each the orbit point run through the lens affine. That
    // pins all three properties at once: applied at plot time, applied to the
    // orbit point (not fed back), and RNG-neutral when it has no variation.
    const lens: Transform4 = {
      position: [1, -2, 0.5, 0.3],
      scale: [2, 2, 2, 2],
    };
    const base = runChaosGame4(pentatopeGasket(), 2000, mulberry32(9));
    const lensed = runChaosGame4(pentatopeGasket(), 2000, mulberry32(9), lens);

    expect(Array.from(lensed.transformIndices)).toEqual(
      Array.from(base.transformIndices),
    );
    // The bent cloud really moved: its bounds differ from the un-lensed run.
    expect(lensed.bounds).not.toEqual(base.bounds);

    const F = composeAffine4(lens);
    for (let i = 0; i < base.count; i++) {
      const [ex, ey, ez, ew] = applyAffine4(
        F,
        base.positions[i * 3],
        base.positions[i * 3 + 1],
        base.positions[i * 3 + 2],
        base.w[i],
      );
      expect(lensed.positions[i * 3]).toBeCloseTo(ex, 4);
      expect(lensed.positions[i * 3 + 1]).toBeCloseTo(ey, 4);
      expect(lensed.positions[i * 3 + 2]).toBeCloseTo(ez, 4);
      expect(lensed.w[i]).toBeCloseTo(ew, 4);
    }
  });

  it("leaves the cloud unchanged for an identity lens", () => {
    const identity: Transform4 = {
      position: [0, 0, 0, 0],
      scale: [1, 1, 1, 1],
    };
    const without = runChaosGame4(pentatopeGasket(), 1000, mulberry32(4));
    const withIdentity = runChaosGame4(
      pentatopeGasket(),
      1000,
      mulberry32(4),
      identity,
    );
    expect(Array.from(withIdentity.positions)).toEqual(
      Array.from(without.positions),
    );
    expect(Array.from(withIdentity.w)).toEqual(Array.from(without.w));
  });

  it("keeps every coordinate finite when the lens diverges at a singularity", () => {
    // spherical inverts through the origin, sending points near it to infinity;
    // the finite guard must plot the un-bent orbit point rather than leak NaN/∞.
    const lens: Transform4 = {
      position: [0, 0, 0, 0],
      scale: [1, 1, 1, 1],
      variations: [{ type: "spherical", weight: 1 }],
    };
    const { positions, w } = runChaosGame4(
      pentatopeGasket(),
      3000,
      mulberry32(4),
      lens,
    );
    for (const v of positions) expect(Number.isFinite(v)).toBe(true);
    for (const v of w) expect(Number.isFinite(v)).toBe(true);
  });

  it("is deterministic for a seed even with a stochastic (julia) lens", () => {
    const lens: Transform4 = {
      position: [0, 0, 0, 0],
      scale: [1, 1, 1, 1],
      variations: [{ type: "julia", weight: 1 }],
    };
    const a = runChaosGame4(pentatopeGasket(), 500, mulberry32(9), lens);
    const b = runChaosGame4(pentatopeGasket(), 500, mulberry32(9), lens);
    expect(Array.from(a.positions)).toEqual(Array.from(b.positions));
    expect(Array.from(a.w)).toEqual(Array.from(b.w));
  });
});

describe("runChaosGame4 bounds, center and radius", () => {
  it("frames the pentatope: w spans its apex-to-base extent and the radius bounds every point", () => {
    const result = runChaosGame4(pentatopeGasket(), 50000, mulberry32(3));
    const { minW, maxW, maxX } = result.bounds;
    // The apex vertex sits at w = 1, the four base vertices at w = −1/4; the
    // cloud approaches all five fixed points.
    expect(maxW).toBeGreaterThan(0.95);
    expect(maxW).toBeLessThanOrEqual(1 + 1e-6);
    expect(minW).toBeGreaterThanOrEqual(-0.25 - 1e-6);
    expect(minW).toBeLessThan(-0.24);
    // Two vertices reach x = √5/4 ≈ 0.559.
    expect(maxX).toBeGreaterThan(0.5);
    expect(maxX).toBeLessThanOrEqual(0.56);
    // Bounds-box center along w.
    expect(result.center[3]).toBeCloseTo((minW + maxW) / 2, 12);
    // Circumradius-1 simplex about a center offset up the w axis: ~1.1.
    expect(result.radius).toBeGreaterThan(0.9);
    expect(result.radius).toBeLessThan(1.2);
  });

  it("reports radius as the exact max distance from center over the emitted cloud", () => {
    const result = runChaosGame4(pentatopeGasket(), 2000, mulberry32(9));
    let maxDistSq = 0;
    for (let i = 0; i < result.count; i++) {
      const dx = result.positions[i * 3] - result.center[0];
      const dy = result.positions[i * 3 + 1] - result.center[1];
      const dz = result.positions[i * 3 + 2] - result.center[2];
      const dw = result.w[i] - result.center[3];
      maxDistSq = Math.max(maxDistSq, dx * dx + dy * dy + dz * dz + dw * dw);
    }
    expect(result.radius).toBeCloseTo(Math.sqrt(maxDistSq), 6);
    // Every point is within the radius (it is the max, by construction).
    expect(result.radius).toBeGreaterThanOrEqual(Math.sqrt(maxDistSq) - 1e-9);
  });

  it("reports the exact full-cloud radius from the 4D origin", () => {
    const result = runChaosGame4(pentatopeGasket(), 2000, mulberry32(19));
    let maxDistSq = 0;
    for (let i = 0; i < result.count; i++) {
      const x = result.positions[i * 3];
      const y = result.positions[i * 3 + 1];
      const z = result.positions[i * 3 + 2];
      const w = result.w[i];
      maxDistSq = Math.max(maxDistSq, x * x + y * y + z * z + w * w);
    }
    expect(result.originRadius).toBe(Math.sqrt(maxDistSq));
  });
});

describe("prepareChaosGame4", () => {
  it("composes one affine and one variation slot per transform", () => {
    const prepared = prepareChaosGame4(makeMaps(4));
    expect(prepared.affines).toHaveLength(4);
    expect(prepared.variations).toHaveLength(4);
    expect(prepared.transformCount).toBe(4);
  });

  it("has no final transform when none is passed", () => {
    const prepared = prepareChaosGame4(makeMaps(2));
    expect(prepared.finalAffine).toBeNull();
    expect(prepared.finalWarp).toBeNull();
  });

  it("binds rings to each base and final transform's composed pre-affine x translation", () => {
    const rings = [{ type: "rings" as const, weight: 1 }];
    const base: Transform4 = {
      position: [0.4, 0.1, 0, -0.2],
      scale: [0.5, 0.5, 0.5, 0.5],
      variations: rings,
    };
    const final: Transform4 = {
      position: [-0.35, 0, 0, 0.1],
      scale: [1, 1, 1, 1],
      variations: rings,
    };
    const prepared = prepareChaosGame4([base], final);
    const input = [0.3, -0.8, 0.2, -0.4] as const;
    expect(prepared.variations[0]!(...input, Math.random)).toEqual(
      composeVariations4(rings, preAffineCoupling4(composeAffine4(base)))!(
        ...input,
        Math.random,
      ),
    );
    expect(prepared.finalWarp!(...input, Math.random)).toEqual(
      composeVariations4(rings, preAffineCoupling4(composeAffine4(final)))!(
        ...input,
        Math.random,
      ),
    );
    expect(prepared.variations[0]!(...input, Math.random)).not.toEqual(
      prepared.finalWarp!(...input, Math.random),
    );
  });

  it("flags a system as weighted only when a weight differs from 1", () => {
    const uniform = prepareChaosGame4(makeMaps(2));
    expect(uniform.weighted).toBe(false);

    const skewed: Transform4[] = [
      { position: [0, 0, 0, 0], scale: [1, 1, 1, 1] },
      { position: [0, 0, 0, 0], scale: [1, 1, 1, 1], weight: 3 },
    ];
    const weighted = prepareChaosGame4(skewed);
    expect(weighted.weighted).toBe(true);
    expect(weighted.totalWeight).toBe(4);
    expect(Array.from(weighted.cumulative)).toEqual([1, 4]);
  });

  it("rejects systems with more than the supported number of transforms", () => {
    expect(() => prepareChaosGame4(makeMaps(MAX_TRANSFORMS + 1))).toThrow(
      RangeError,
    );
  });
});

describe("prepareChaosGame4 flame color resolution", () => {
  it("resolves an all-absent system to the derived spread and DEFAULT_COLOR_SPEED", () => {
    const prepared = prepareChaosGame4(makeMaps(4));
    expect(Array.from(prepared.colorIndex)).toEqual([0, 1 / 3, 2 / 3, 1]);
    expect(Array.from(prepared.colorSpeed)).toEqual([
      DEFAULT_COLOR_SPEED,
      DEFAULT_COLOR_SPEED,
      DEFAULT_COLOR_SPEED,
      DEFAULT_COLOR_SPEED,
    ]);
  });

  it("resolves authored values per-transform, deriving only where one leaves them absent", () => {
    const maps = makeMaps(3);
    maps[0] = { ...maps[0], colorIndex: 0.9, colorSpeed: 0.1 };
    const prepared = prepareChaosGame4(maps);
    expect(prepared.colorIndex[0]).toBe(0.9);
    expect(prepared.colorSpeed[0]).toBe(0.1);
    expect(prepared.colorIndex[1]).toBe(derivedColorIndex(1, 3));
    expect(prepared.colorIndex[2]).toBe(derivedColorIndex(2, 3));
    expect(prepared.colorSpeed[1]).toBe(DEFAULT_COLOR_SPEED);
    expect(prepared.colorSpeed[2]).toBe(DEFAULT_COLOR_SPEED);
  });

  it("keys the resolved arrays on the raw transform count when there is no kaleidoscope", () => {
    const prepared = prepareChaosGame4(makeMaps(5));
    expect(prepared.transformCount).toBe(5);
    expect(prepared.colorIndex).toHaveLength(5);
    expect(prepared.colorSpeed).toHaveLength(5);
    expect(Array.from(prepared.colorIndex)).toEqual([
      derivedColorIndex(0, 5),
      derivedColorIndex(1, 5),
      derivedColorIndex(2, 5),
      derivedColorIndex(3, 5),
      derivedColorIndex(4, 5),
    ]);
  });

  it("keys colorIndex/colorSpeed on baseTransformCount, not the symmetry-expanded transformCount", () => {
    const prepared = prepareChaosGame4(makeMaps(2), null, {
      order: 4,
      plane: "xw",
    });
    expect(prepared.transformCount).toBe(8);
    expect(prepared.baseTransformCount).toBe(2);
    expect(prepared.colorIndex).toHaveLength(2);
    expect(prepared.colorSpeed).toHaveLength(2);
    expect(Array.from(prepared.colorIndex)).toEqual([
      derivedColorIndex(0, 2),
      derivedColorIndex(1, 2),
    ]);
  });
});

describe("pickIndex4", () => {
  it("draws uniformly with exactly one rng call when unweighted", () => {
    const prepared = prepareChaosGame4(makeMaps(4));
    let calls = 0;
    const rng = () => {
      calls++;
      return 0.5; // floor(0.5 * 4) = 2.
    };
    expect(pickIndex4(prepared, rng)).toBe(2);
    expect(calls).toBe(1);
  });

  it("picks by cumulative weight band when weighted", () => {
    const maps: Transform4[] = [
      { position: [0, 0, 0, 0], scale: [1, 1, 1, 1], weight: 1 },
      { position: [0, 0, 0, 0], scale: [1, 1, 1, 1], weight: 3 },
    ];
    const prepared = prepareChaosGame4(maps);
    // cumulative = [1, 4], totalWeight = 4.
    expect(pickIndex4(prepared, () => 0)).toBe(0); // r = 0, band [0, 1).
    expect(pickIndex4(prepared, () => 0.9999)).toBe(1); // r ~= 4, band [1, 4).
  });
});

describe("stepOrbit4", () => {
  it("matches a hand-applied affine + variation step", () => {
    const maps: Transform4[] = [
      {
        position: [0.3, 0.1, -0.2, 0.15],
        scale: [0.5, 0.5, 0.5, 0.5],
        variations: [{ type: "spherical", weight: 0.6 }],
      },
    ];
    const prepared = prepareChaosGame4(maps);
    const s = stepOrbit4(prepared, 0.2, -0.1, 0.05, 0.1, mulberry32(7));

    // A single-transform unweighted system's pick consumes exactly one rng
    // call (see pickIndex4), so a fresh rng of the same seed must be advanced
    // past that draw before hand-computing the expected variation step.
    const rngForHand = mulberry32(7);
    rngForHand();
    const affine = composeAffine4(maps[0]);
    const warp = composeVariations4(maps[0].variations)!;
    const [ax, ay, az, aw] = applyAffine4(affine, 0.2, -0.1, 0.05, 0.1);
    const [ex, ey, ez, ew] = warp(ax, ay, az, aw, rngForHand);

    expect(s.x).toBeCloseTo(ex, 10);
    expect(s.y).toBeCloseTo(ey, 10);
    expect(s.z).toBeCloseTo(ez, 10);
    expect(s.w).toBeCloseTo(ew, 10);
    expect(s.index).toBe(0);
  });

  it("reseeds all four coordinates on escape", () => {
    // A single net-expansive map (scale 3) sends the orbit to infinity from
    // any point already near the escape limit; the reseed guard — extended
    // to w — must catch it before it poisons the rest of the orbit.
    const expansive: Transform4[] = [
      { position: [0.1, 0, 0, 0.1], scale: [3, 3, 3, 3] },
    ];
    const prepared = prepareChaosGame4(expansive);
    const s = stepOrbit4(prepared, 40, 40, 40, 40, mulberry32(4));
    for (const c of [s.x, s.y, s.z, s.w]) {
      expect(Number.isFinite(c)).toBe(true);
      expect(Math.abs(c)).toBeLessThanOrEqual(ESCAPE_LIMIT);
    }
  });
});

describe("prepareChaosGame4 / stepOrbit4 with symmetry", () => {
  function fixedRng(value: number) {
    return () => value;
  }

  // Base map 0 is pure affine; base map 1 carries a (deterministic, RNG-free)
  // variation, so tests below can exercise "rotate the FULL output" against
  // both the affine-only and the affine+variation case.
  const twoMaps: Transform4[] = [
    {
      position: [0.1, 0.05, -0.05, 0.02],
      rotation: { yz: 0.1, xz: 0.2, xy: 0.05 },
      scale: [0.5, 0.5, 0.5, 0.5],
    },
    {
      position: [-0.1, 0.05, 0.1, -0.02],
      rotation: { xy: 0.2, zw: 0.1 },
      scale: [0.5, 0.5, 0.5, 0.5],
      variations: [{ type: "swirl", weight: 1 }],
    },
  ];

  it("order 1 leaves the prepared system byte-identical to omitting symmetry, for any plane or twist", () => {
    const withDefault = prepareChaosGame4(twoMaps);
    const explicitOrderOne = prepareChaosGame4(twoMaps, null, {
      order: 1,
      plane: "zw",
      twist: 2,
    });
    expect(explicitOrderOne.transformCount).toBe(withDefault.transformCount);
    expect(explicitOrderOne.baseTransformCount).toBe(
      withDefault.baseTransformCount,
    );
    expect(explicitOrderOne.affines).toEqual(withDefault.affines);
    expect(explicitOrderOne.postRotations).toEqual(withDefault.postRotations);
    expect(explicitOrderOne.postRotations.every((p) => p === null)).toBe(true);
  });

  it("expands to order * n slots, k-major, sharing each copy's base affine/variation by reference", () => {
    const prepared = prepareChaosGame4(twoMaps, null, {
      order: 3,
      plane: "xw",
    });
    expect(prepared.transformCount).toBe(6);
    expect(prepared.baseTransformCount).toBe(2);
    // Copy 0 (slots 0-1) is always unrotated.
    expect(prepared.postRotations[0]).toBeNull();
    expect(prepared.postRotations[1]).toBeNull();
    // Copies 1 and 2 (slots 2-3, 4-5) are rotated, and reuse — not
    // recompute — their base map's composed affine/variation.
    expect(prepared.postRotations[2]).not.toBeNull();
    expect(prepared.postRotations[4]).not.toBeNull();
    expect(prepared.affines[2]).toBe(prepared.affines[0]);
    expect(prepared.affines[4]).toBe(prepared.affines[0]);
    expect(prepared.variations[3]).toBe(prepared.variations[1]);
  });

  it("clamps the effective order to fit MAX_TRANSFORMS, matching effectiveSymmetryOrder", () => {
    const transforms = makeMaps(20);
    expect(effectiveSymmetryOrder(20, 20)).toBe(12);
    const prepared = prepareChaosGame4(transforms, null, {
      order: 20,
      plane: "yw",
    });
    expect(prepared.transformCount).toBe(12 * 20);
  });

  it("rotates a slot's FULL affine+variation output, not just its affine (critical ordering)", () => {
    // transformCount = 6 for order 3 over 2 maps: slots [0,1]=k0, [2,3]=k1,
    // [4,5]=k2. Force the single pickIndex4 draw onto slot 3 (k=1, base map
    // 1 — the one with a variation) via a fixed rng() in [3/6, 4/6).
    const order = 3;
    const twist = 1;
    const prepared = prepareChaosGame4(twoMaps, null, {
      order,
      plane: "xw",
      twist,
    });
    const rng = fixedRng(0.55); // floor(0.55 * 6) === 3
    const x = 0.2;
    const y = -0.15;
    const z = 0.1;
    const w = 0.05;

    const step = stepOrbit4(prepared, x, y, z, w, rng);

    const baseAffine = composeAffine4(twoMaps[1]);
    const warp = composeVariations4(twoMaps[1].variations);
    if (warp === null) throw new Error("expected map 1 to have a variation");
    const [ax, ay, az, aw] = applyAffine4(baseAffine, x, y, z, w);
    const [fx, fy, fz, fw] = warp(ax, ay, az, aw, rng);
    const r = symmetryRotation4("xw", (2 * Math.PI * 1) / order, twist);
    const expected = [0, 1, 2, 3].map(
      (row) =>
        r[row * 4] * fx +
        r[row * 4 + 1] * fy +
        r[row * 4 + 2] * fz +
        r[row * 4 + 3] * fw,
    );

    expect(step.x).toBeCloseTo(expected[0], 12);
    expect(step.y).toBeCloseTo(expected[1], 12);
    expect(step.z).toBeCloseTo(expected[2], 12);
    expect(step.w).toBeCloseTo(expected[3], 12);
    // Recorded index is the BASE map (1), not the expanded slot (3).
    expect(step.index).toBe(1);
  });

  it("keeps every recorded transform index a valid BASE index, never an expanded slot", () => {
    const base = pentatopeGasket();
    const prepared = prepareChaosGame4(base, null, { order: 5, plane: "yz" });
    const rng = mulberry32(21);
    let x = 0.1;
    let y = -0.1;
    let z = 0.2;
    let w = 0.05;
    for (let i = 0; i < 500; i++) {
      const s = stepOrbit4(prepared, x, y, z, w, rng);
      expect(s.index).toBeGreaterThanOrEqual(0);
      expect(s.index).toBeLessThan(base.length);
      x = s.x;
      y = s.y;
      z = s.z;
      w = s.w;
    }
  });

  it("gives every copy an equal share of its base map's weight (3:1 stays 3:1)", () => {
    const weighted: Transform4[] = [
      { position: [0.3, 0, 0, 0], scale: [0.4, 0.4, 0.4, 0.4], weight: 3 },
      { position: [-0.3, 0, 0, 0], scale: [0.4, 0.4, 0.4, 0.4], weight: 1 },
    ];
    const result = runChaosGame4(weighted, 8000, mulberry32(5), null, {
      order: 4,
      plane: "zw",
    });
    let zero = 0;
    for (const idx of result.transformIndices) if (idx === 0) zero++;
    const share = zero / result.count;
    // Same 3:1 ratio as the unsymmetric weighting test — symmetry replicates
    // geometry, not bias.
    expect(share).toBeGreaterThan(0.72);
    expect(share).toBeLessThan(0.78);
  });
});

describe("runChaosGame4 with symmetry", () => {
  // An attractor pinned strictly to +x, so a kaleidoscope in the xy plane
  // spreads it into as many angular sectors as it has copies — and the share
  // of points per sector reads the copies' selection share directly.
  function offAxisSystem(): Transform4[] {
    return [
      { position: [1, 0.2, 0, 0], scale: [0.4, 0.4, 0.4, 0.4] },
      { position: [1, -0.2, 0, 0], scale: [0.4, 0.4, 0.4, 0.4] },
    ];
  }

  it("renders order 1 byte-identically to omitting symmetry entirely", () => {
    const explicit = runChaosGame4(
      pentatopeGasket(),
      2000,
      mulberry32(3),
      null,
      {
        order: 1,
        plane: "yw",
        twist: 2,
      },
    );
    const omitted = runChaosGame4(pentatopeGasket(), 2000, mulberry32(3));
    expect(explicit.positions).toEqual(omitted.positions);
    expect(explicit.w).toEqual(omitted.w);
    expect(explicit.transformIndices).toEqual(omitted.transformIndices);
    expect(explicit.bounds).toEqual(omitted.bounds);
  });

  it("spreads an off-axis attractor evenly over the order's rotated copies", () => {
    const order = 3;
    const result = runChaosGame4(offAxisSystem(), 9000, mulberry32(11), null, {
      order,
      plane: "xy",
    });
    // The attractor of {R^k ∘ f_i} is exactly R-invariant (k ranges over every
    // residue), so each of the `order` angular sectors of the xy plane holds
    // the same share of the cloud — the plotted form of "n rotated copies".
    const sectors = new Array<number>(order).fill(0);
    for (let i = 0; i < result.count; i++) {
      const angle = Math.atan2(result.positions[i * 3 + 1], result.positions[i * 3]); // prettier-ignore
      const turns = (angle / (2 * Math.PI) + 1) % 1;
      sectors[Math.floor(turns * order)]++;
    }
    for (const count of sectors) {
      expect(count / result.count).toBeCloseTo(1 / order, 1);
    }
  });

  it("still records BASE map indices under an expanded kaleidoscope", () => {
    const result = runChaosGame4(offAxisSystem(), 3000, mulberry32(11), null, {
      order: 6,
      plane: "xy",
    });
    const seen = new Set(result.transformIndices);
    // Two base maps, six copies each: every recorded index names one of the
    // two logical maps, never one of the twelve expanded slots.
    expect([...seen].sort()).toEqual([0, 1]);
  });

  it("lifts a FLAT system out of the w = 0 hyperplane on a w-plane", () => {
    const flat = sierpinskiTetrahedron().map(toTransform4);
    const plain = runChaosGame4(flat, 20000, mulberry32(11));
    const turned = runChaosGame4(flat, 20000, mulberry32(11), null, {
      order: 4,
      plane: "xw",
    });
    // Without the kaleidoscope the lifted system collapses onto w = 0 (the
    // embedding property); rotating copies in the xw plane carries the
    // attractor's x extent into w, which is exactly why such a symmetry makes
    // the SYSTEM non-flat (affine4.ts's symmetryIsNonFlat).
    expect(plain.bounds.maxW - plain.bounds.minW).toBeLessThan(1e-25);
    expect(turned.bounds.maxW - turned.bounds.minW).toBeGreaterThan(0.1);
  });

  it("lifts a FLAT system out of the w = 0 hyperplane with a twist on a w-free plane", () => {
    const flat = sierpinskiTetrahedron().map(toTransform4);
    const simple = runChaosGame4(flat, 20000, mulberry32(11), null, {
      order: 4,
      plane: "xy",
    });
    const twisted = runChaosGame4(flat, 20000, mulberry32(11), null, {
      order: 4,
      plane: "xy",
      twist: 1,
    });
    // The twist turns the ORTHOGONAL plane (zw) at the same rate, carrying z
    // into w — a double rotation, the thing 4D has and 3D does not. The
    // untwisted run in the same w-free plane stays flat, so this isolates the
    // twist itself.
    expect(simple.bounds.maxW - simple.bounds.minW).toBeLessThan(1e-25);
    expect(twisted.bounds.maxW - twisted.bounds.minW).toBeGreaterThan(0.1);
  });

  it("renders blend 0 bit-identically to order 1", () => {
    const faded = runChaosGame4(offAxisSystem(), 3000, mulberry32(3), null, {
      order: 5,
      plane: "xw",
      twist: 2,
      blend: 0,
    });
    const orderOne = runChaosGame4(offAxisSystem(), 3000, mulberry32(3));
    expect(faded.positions).toEqual(orderOne.positions);
    expect(faded.w).toEqual(orderOne.w);
    expect(faded.transformIndices).toEqual(orderOne.transformIndices);
    expect(faded.bounds).toEqual(orderOne.bounds);
  });
});

describe("runChaosGame4 vs. runChaosGame under a w-free kaleidoscope (continuity)", () => {
  // Pure translate + scale: no rotation, no shear, no variation. That is what
  // makes the two paths comparable ENTRY FOR ENTRY rather than to within a
  // few ulps — `composeAffine4` builds its 3x3 block from `rotationMatrix4`'s
  // 4x4 products, which associate differently than `rotationMatrixXYZ`'s
  // hand-factored terms, so a rotated map's two affines agree only to ~1e-16
  // (pinned at 1e-12 in affine4.test.ts). At zero rotation both are exactly
  // diag(scale), and the ONLY remaining difference between the paths is the
  // kaleidoscope matrix — which is the thing under test.
  function flatMaps(): Transform[] {
    return [
      { id: 0, position: [0.4, 0.1, -0.2], rotation: [0, 0, 0], scale: [0.5, 0.5, 0.5] }, // prettier-ignore
      { id: 1, position: [-0.3, 0.25, 0.1], rotation: [0, 0, 0], scale: [0.5, 0.5, 0.5] }, // prettier-ignore
      { id: 2, position: [0.1, -0.35, 0.3], rotation: [0, 0, 0], scale: [0.5, 0.5, 0.5] }, // prettier-ignore
    ];
  }

  /**
   * `mulberry32(seed)` with a single `0.5` spliced in as the FOURTH draw — the
   * one `runChaosGame4` spends seeding the orbit's `w`, which `runChaosGame`
   * has no counterpart for. `0.5 - 0.5` is exactly `0`, so the 4D orbit starts
   * ON the `w = 0` hyperplane, and every draw after it is the 3D run's own, in
   * order: the two pick streams stay aligned iteration for iteration (these
   * maps are contractive, so no escape ever consumes an extra draw). Without
   * it the two runs share a seed but not a stream, and only sample the same
   * attractor.
   */
  function seedAlignedRng(seed: number): Rng {
    const base = mulberry32(seed);
    let calls = 0;
    return () => (++calls === 4 ? 0.5 : base());
  }

  /** `-0` normalized to `+0`: a 4D sum carries one extra `+ post[3] * 0` term
   * the 3D one does not, which can only ever turn a `-0` coordinate into `+0`
   * — the same number for every purpose downstream. */
  function normalized(values: Float32Array): number[] {
    return Array.from(values, (v) => v + 0);
  }

  it("plots the identical xyz cloud, entry for entry, at w exactly 0", () => {
    // Every w-free plane, including `xz` — whose angle `symmetryRotation4`
    // NEGATES, because "rotation about +y" carries +z toward +x. Get that sign
    // backwards and this test sees a MIRRORED kaleidoscope, which is precisely
    // the continuity the shared vocabulary exists to provide.
    for (const plane of ["xy", "xz", "yz"] as const) {
      const symmetry = { order: 5, plane } as const;
      const three = runChaosGame(
        flatMaps(),
        2000,
        mulberry32(31),
        null,
        symmetry,
      );
      const four = runChaosGame4(
        flatMaps().map(toTransform4),
        2000,
        seedAlignedRng(31),
        null,
        symmetry,
      );
      expect(normalized(four.positions)).toEqual(normalized(three.positions));
      expect(normalized(four.w)).toEqual(new Array<number>(2000).fill(0));
      expect(Array.from(four.transformIndices)).toEqual(
        Array.from(three.transformIndices),
      );
    }
  });
});

describe("plotPoint4", () => {
  it("returns the orbit point unchanged when the prepared system has no final transform", () => {
    const prepared = prepareChaosGame4(makeMaps(4));
    expect(plotPoint4(prepared, 1, -2, 0.5, 0.3, mulberry32(1))).toEqual([
      1, -2, 0.5, 0.3,
    ]);
  });

  it("bends the point through the final transform when one is present", () => {
    const finalTransform: Transform4 = {
      position: [1, -2, 0.5, 0.3],
      scale: [2, 2, 2, 2],
    };
    const prepared = prepareChaosGame4(makeMaps(4), finalTransform);
    const F = composeAffine4(finalTransform);
    const [ex, ey, ez, ew] = applyAffine4(F, 0.3, 0.1, -0.2, 0.15);
    const [px, py, pz, pw] = plotPoint4(
      prepared,
      0.3,
      0.1,
      -0.2,
      0.15,
      mulberry32(1),
    );
    expect(px).toBeCloseTo(ex, 10);
    expect(py).toBeCloseTo(ey, 10);
    expect(pz).toBeCloseTo(ez, 10);
    expect(pw).toBeCloseTo(ew, 10);
  });

  it("falls back to the orbit point when the lens produces a non-finite value", () => {
    // An infinite scale composes an affine whose off-diagonal entries are
    // 0 * Infinity = NaN, so applying it to ANY point yields NaN in every
    // coordinate — deterministic, no variation or RNG needed to provoke it.
    const lens: Transform4 = {
      position: [0, 0, 0, 0],
      scale: [Infinity, Infinity, Infinity, Infinity],
    };
    const prepared = prepareChaosGame4(makeMaps(4), lens);
    const result = plotPoint4(prepared, 0.3, 0.1, -0.2, 0.15, mulberry32(1));
    expect(result).toEqual([0.3, 0.1, -0.2, 0.15]);
  });
});

describe("runChaosGame4 vs. stepOrbit4/plotPoint4 (allocation-free oracle)", () => {
  // runChaosGame4's recording loop is hand-inlined (mirroring
  // flame-4d.ts's accumulateFlame4) to avoid allocating an OrbitStep4
  // object and two Vec4 arrays per point. This block pins that inlined loop
  // against the real, unmodified stepOrbit4/plotPoint4 building blocks it
  // must stay byte-for-byte equivalent to — if the inlined copy ever drifts
  // from the real thing, one of the scenarios below catches it.
  //
  // referenceChaosGame4 is the oracle computation itself (the same loop
  // shape as the real stepOrbit4/plotPoint4 building blocks, not
  // runChaosGame4's hand-inlined version: seed x/y/z/w, warm up through the
  // real stepOrbit4, then per point stepOrbit4 + plotPoint4, bounds tracked
  // with the same if-comparisons runChaosGame4 uses, then a second pass for
  // the exact center/radius) — identical by
  // construction for every scenario, so it is shared rather than re-typed
  // five times; each scenario below still states its own
  // system/seed/point-count inline so it reads standalone.
  function referenceChaosGame4(
    prepared: PreparedChaosGame4,
    numPoints: number,
    rng: Rng,
  ): {
    positions: Float32Array;
    w: Float32Array;
    transformIndices: Uint8Array;
    bounds: Bounds4;
    center: Vec4;
    radius: number;
    originRadius: number;
  } {
    let x = rng() - 0.5;
    let y = rng() - 0.5;
    let z = rng() - 0.5;
    let w = rng() - 0.5;
    for (let i = 0; i < WARMUP_ITERATIONS; i++) {
      const s = stepOrbit4(prepared, x, y, z, w, rng);
      x = s.x;
      y = s.y;
      z = s.z;
      w = s.w;
    }

    const positions = new Float32Array(numPoints * 3);
    const wBuffer = new Float32Array(numPoints);
    const transformIndices = new Uint8Array(numPoints);
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    let minW = Infinity;
    let maxW = -Infinity;
    for (let i = 0; i < numPoints; i++) {
      const s = stepOrbit4(prepared, x, y, z, w, rng);
      x = s.x;
      y = s.y;
      z = s.z;
      w = s.w;
      const [px, py, pz, pw] = plotPoint4(prepared, x, y, z, w, rng);
      positions[i * 3] = px;
      positions[i * 3 + 1] = py;
      positions[i * 3 + 2] = pz;
      wBuffer[i] = pw;
      transformIndices[i] = s.index;
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
      if (pz < minZ) minZ = pz;
      if (pz > maxZ) maxZ = pz;
      if (pw < minW) minW = pw;
      if (pw > maxW) maxW = pw;
    }

    const center: Vec4 = [
      (minX + maxX) / 2,
      (minY + maxY) / 2,
      (minZ + maxZ) / 2,
      (minW + maxW) / 2,
    ];

    let radiusSq = 0;
    let originRadiusSq = 0;
    for (let i = 0; i < numPoints; i++) {
      const px = positions[i * 3];
      const py = positions[i * 3 + 1];
      const pz = positions[i * 3 + 2];
      const pw = wBuffer[i];
      const dx = px - center[0];
      const dy = py - center[1];
      const dz = pz - center[2];
      const dw = pw - center[3];
      const d2 = dx * dx + dy * dy + dz * dz + dw * dw;
      if (d2 > radiusSq) radiusSq = d2;
      const originD2 = px * px + py * py + pz * pz + pw * pw;
      if (originD2 > originRadiusSq) originRadiusSq = originD2;
    }
    const radius = Math.sqrt(radiusSq);
    const originRadius = Math.sqrt(originRadiusSq);

    return {
      positions,
      w: wBuffer,
      transformIndices,
      bounds: { minX, maxX, minY, maxY, minZ, maxZ, minW, maxW },
      center,
      radius,
      originRadius,
    };
  }

  it("matches for a system carrying POST4 post-affines (shearing, with translations, one map absent)", () => {
    const post4 = {
      m: [0.4, 0.1, 0, 0, 0, 0.35, 0.05, 0, 0, 0, 0.4, 0.02, 0, 0, 0, 0.45],
      t: [0.02, -0.03, 0.01, 0.015] as [number, number, number, number],
    };
    const transforms: Transform4[] = pentatopeGasket().map((t, i) => ({
      ...t,
      ...(i === 3 ? {} : { post4 }),
      variations: [{ type: "julian", weight: 0.6 }],
    }));
    const numPoints = 800;
    const seed = 42;

    const actual = runChaosGame4(transforms, numPoints, mulberry32(seed));
    const reference = referenceChaosGame4(
      prepareChaosGame4(transforms),
      numPoints,
      mulberry32(seed),
    );

    expect(Array.from(actual.positions)).toEqual(
      Array.from(reference.positions),
    );
    expect(Array.from(actual.w)).toEqual(Array.from(reference.w));
    expect(Array.from(actual.transformIndices)).toEqual(
      Array.from(reference.transformIndices),
    );
  });

  it("matches for a plain multi-transform system (no variations, no final transform)", () => {
    const transforms = pentatopeGasket();
    const numPoints = 800;
    const seed = 42;

    const actual = runChaosGame4(transforms, numPoints, mulberry32(seed));
    const reference = referenceChaosGame4(
      prepareChaosGame4(transforms),
      numPoints,
      mulberry32(seed),
    );

    expect(Array.from(actual.positions)).toEqual(
      Array.from(reference.positions),
    );
    expect(Array.from(actual.w)).toEqual(Array.from(reference.w));
    expect(Array.from(actual.transformIndices)).toEqual(
      Array.from(reference.transformIndices),
    );
    expect(actual.count).toBe(numPoints);
    expect(actual.bounds).toEqual(reference.bounds);
    expect(actual.center).toEqual(reference.center);
    expect(actual.radius).toBe(reference.radius);
    expect(actual.originRadius).toBe(reference.originRadius);
  });

  it("matches for a system with a variation on one transform (warp !== null branch)", () => {
    const transforms: Transform4[] = [
      {
        position: [0.3, 0.1, -0.2, 0.15],
        scale: [0.5, 0.5, 0.5, 0.5],
        variations: [{ type: "spherical", weight: 0.6 }],
      },
      { position: [-0.3, 0.2, 0.15, -0.1], scale: [0.5, 0.5, 0.5, 0.5] },
    ];
    const numPoints = 600;
    const seed = 7;

    const actual = runChaosGame4(transforms, numPoints, mulberry32(seed));
    const reference = referenceChaosGame4(
      prepareChaosGame4(transforms),
      numPoints,
      mulberry32(seed),
    );

    expect(Array.from(actual.positions)).toEqual(
      Array.from(reference.positions),
    );
    expect(Array.from(actual.w)).toEqual(Array.from(reference.w));
    expect(Array.from(actual.transformIndices)).toEqual(
      Array.from(reference.transformIndices),
    );
    expect(actual.bounds).toEqual(reference.bounds);
    expect(actual.center).toEqual(reference.center);
    expect(actual.radius).toBe(reference.radius);
    expect(actual.originRadius).toBe(reference.originRadius);
  });

  it("matches for a system with a final-transform lens that itself has a variation (inlined plotPoint4's affine+warp)", () => {
    const transforms = pentatopeGasket();
    const lens: Transform4 = {
      position: [0, 0, 0, 0],
      scale: [1, 1, 1, 1],
      variations: [{ type: "julia", weight: 1 }],
    };
    const numPoints = 500;
    const seed = 9;

    const actual = runChaosGame4(transforms, numPoints, mulberry32(seed), lens);
    const reference = referenceChaosGame4(
      prepareChaosGame4(transforms, lens),
      numPoints,
      mulberry32(seed),
    );

    expect(Array.from(actual.positions)).toEqual(
      Array.from(reference.positions),
    );
    expect(Array.from(actual.w)).toEqual(Array.from(reference.w));
    expect(Array.from(actual.transformIndices)).toEqual(
      Array.from(reference.transformIndices),
    );
    expect(actual.bounds).toEqual(reference.bounds);
    expect(actual.center).toEqual(reference.center);
    expect(actual.radius).toBe(reference.radius);
    expect(actual.originRadius).toBe(reference.originRadius);
  });

  it("matches for a weighted system (pickIndex4's weighted path)", () => {
    const transforms: Transform4[] = [
      { position: [0.3, 0, 0, 0], scale: [0.5, 0.5, 0.5, 0.5], weight: 3 },
      { position: [-0.3, 0, 0, 0], scale: [0.5, 0.5, 0.5, 0.5], weight: 1 },
    ];
    const numPoints = 900;
    const seed = 5;

    const actual = runChaosGame4(transforms, numPoints, mulberry32(seed));
    const reference = referenceChaosGame4(
      prepareChaosGame4(transforms),
      numPoints,
      mulberry32(seed),
    );

    expect(Array.from(actual.positions)).toEqual(
      Array.from(reference.positions),
    );
    expect(Array.from(actual.w)).toEqual(Array.from(reference.w));
    expect(Array.from(actual.transformIndices)).toEqual(
      Array.from(reference.transformIndices),
    );
    expect(actual.bounds).toEqual(reference.bounds);
    expect(actual.center).toEqual(reference.center);
    expect(actual.radius).toBe(reference.radius);
    expect(actual.originRadius).toBe(reference.originRadius);
  });

  it("matches for a system with symmetry order > 1 (postRotations branch)", () => {
    const transforms: Transform4[] = [
      {
        position: [0.1, 0.05, -0.05, 0.02],
        rotation: { yz: 0.1, xz: 0.2, xw: 0.05 },
        scale: [0.5, 0.5, 0.5, 0.5],
      },
      {
        position: [-0.1, 0.05, 0.1, -0.02],
        rotation: { xy: 0.2, zw: 0.1 },
        scale: [0.5, 0.5, 0.5, 0.5],
        variations: [{ type: "swirl", weight: 1 }],
      },
    ];
    const symmetry = { order: 3, plane: "xw", twist: 1 } as const;
    const numPoints = 700;
    const seed = 21;

    const actual = runChaosGame4(
      transforms,
      numPoints,
      mulberry32(seed),
      null,
      symmetry,
    );
    const reference = referenceChaosGame4(
      prepareChaosGame4(transforms, null, symmetry),
      numPoints,
      mulberry32(seed),
    );

    expect(Array.from(actual.positions)).toEqual(
      Array.from(reference.positions),
    );
    expect(Array.from(actual.w)).toEqual(Array.from(reference.w));
    expect(Array.from(actual.transformIndices)).toEqual(
      Array.from(reference.transformIndices),
    );
    expect(actual.bounds).toEqual(reference.bounds);
    expect(actual.center).toEqual(reference.center);
    expect(actual.radius).toBe(reference.radius);
    expect(actual.originRadius).toBe(reference.originRadius);
  });
});

describe("iteration-local randomness isolation (4D twin)", () => {
  // The 3D gauntlet fixture from chaos-game.test.ts lifted through
  // toTransform4 — a weighted map (weighted pick path), a `julia`-carrying
  // map (stochastic draws), and a `spherical`-carrying map that diverges
  // near the origin (occasional escape reseeds) — so the run exercises
  // every iteration-local draw without being net-expansive.
  function gauntletSystem4(): Transform4[] {
    const flat: Transform[] = [
      {
        id: 0,
        position: [0.5, 0.5, 0.5],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0.5],
        weight: 2,
      },
      {
        id: 1,
        position: [-0.5, -0.5, -0.5],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0.5],
        variations: [
          { type: "linear", weight: 1 },
          { type: "julia", weight: 0.3 },
        ],
      },
      {
        id: 2,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.6, 0.6, 0.6],
        variations: [{ type: "spherical", weight: 1 }],
      },
    ];
    return flat.map(toTransform4);
  }

  it("shares one stream when iterationRng is omitted — the original behavior", () => {
    // Without an iterationRng, julia's coin flips and the escape reseeds
    // draw from the primary stream: its consumption exceeds the rigid
    // one-draw-per-pick floor (4 seed draws + one pick per warmup and
    // recorded iteration).
    const numPoints = 4000;
    let draws = 0;
    const inner = mulberry32(5);
    const primary: Rng = () => {
      draws++;
      return inner();
    };

    runChaosGame4(gauntletSystem4(), numPoints, primary);

    expect(draws).toBeGreaterThan(4 + WARMUP_ITERATIONS + numPoints);
  });

  it("keeps the primary stream rigid — one draw per pick — when an iterationRng is provided", () => {
    const numPoints = 4000;
    let primaryDraws = 0;
    const inner = mulberry32(5);
    const primary: Rng = () => {
      primaryDraws++;
      return inner();
    };
    let auxDraws = 0;
    const iter = iterationRng(1234);
    const countingIter: IterationRng = {
      begin: (i) => iter.begin(i),
      draw: () => {
        auxDraws++;
        return iter.draw();
      },
    };

    runChaosGame4(
      gauntletSystem4(),
      numPoints,
      primary,
      null,
      undefined,
      countingIter,
    );

    // 4 draws seed the initial point, then exactly one pick per warmup and
    // recorded iteration — no matter how often julia flipped its coin or
    // the orbit escaped: those land on the iteration stream instead.
    expect(primaryDraws).toBe(4 + WARMUP_ITERATIONS + numPoints);
    expect(auxDraws).toBeGreaterThan(0);
  });
});

describe("graph-directed selection (chaos rows), one dimension up", () => {
  // Two non-flat two-map blocks conjugated apart along x — a minimal 4D
  // block-diagonal system. Each block is a pair of contractions toward
  // opposite corners with a slight w extension, so the system is genuinely
  // non-flat and never escapes.
  function blockSystem4(offBlock: number): Transform4[] {
    const block = (
      cx: number,
      chaosRow: number[],
      sign: number,
    ): Transform4 => ({
      position: [cx, 0.4 * sign, 0.2 * sign, 0.15 * sign],
      scale: [0.5, 0.5, 0.5, 0.5],
      weight: 1,
      chaos: chaosRow,
    });
    const row = (inFirst: boolean): number[] =>
      inFirst ? [1, 1, offBlock, offBlock] : [offBlock, offBlock, 1, 1];
    return [
      block(-1 + 0.3, row(true), 1),
      block(-1 - 0.3, row(true), -1),
      block(1 + 0.3, row(false), 1),
      block(1 - 0.3, row(false), -1),
    ];
  }

  it("is byte-identical to a chaos-free run at explicit all-1s chi", () => {
    const numPoints = 6000;
    const base = pentatope().map(toTransform4);
    const trivial = base.map((t) => ({
      ...t,
      chaos: [1, 1, 1, 1, 1],
    }));

    const countingRun = (transforms4: Transform4[]) => {
      let draws = 0;
      const inner = mulberry32(21);
      const spy: Rng = () => {
        draws++;
        return inner();
      };
      const result = runChaosGame4(transforms4, numPoints, spy);
      return { draws, result };
    };

    const plain = countingRun(base);
    const withChi = countingRun(trivial);

    expect(withChi.draws).toBe(plain.draws);
    expect(Array.from(withChi.result.positions)).toEqual(
      Array.from(plain.result.positions),
    );
    expect(Array.from(withChi.result.w)).toEqual(Array.from(plain.result.w));
    expect(Array.from(withChi.result.transformIndices)).toEqual(
      Array.from(plain.result.transformIndices),
    );
  });

  it("matches a reference loop driving stepOrbit4/plotPoint4 by hand under chi with a kaleidoscope and a sub-orbit boundary", () => {
    // The 3D chi oracle one dimension up: runChaosGame4's inlined loop must
    // stay byte-for-byte what the real stepping blocks produce when the
    // caller threads prevBase and re-fuses per the documented contract.
    const transforms4 = blockSystem4(0.05);
    const symmetry = { order: 2, plane: "xy" as const };
    const numPoints = 5000;
    const seed = 31;

    const actual = runChaosGame4(
      transforms4,
      numPoints,
      mulberry32(seed),
      null,
      symmetry,
    );

    const prepared = prepareChaosGame4(transforms4, null, symmetry);
    const rng = mulberry32(seed);
    let x = rng() - 0.5;
    let y = rng() - 0.5;
    let z = rng() - 0.5;
    let w = rng() - 0.5;
    let prevBase = -1;
    for (let i = 0; i < WARMUP_ITERATIONS; i++) {
      const s = stepOrbit4(prepared, x, y, z, w, rng, rng, prevBase);
      x = s.x;
      y = s.y;
      z = s.z;
      w = s.w;
      prevBase = s.escaped ? -1 : s.index;
    }
    const positions = new Float32Array(numPoints * 3);
    const wBuffer = new Float32Array(numPoints);
    const transformIndices = new Uint8Array(numPoints);
    for (let i = 0; i < numPoints; i++) {
      if (i > 0 && i % CHAOS_SUB_ORBIT_POINTS === 0) {
        x = rng() - 0.5;
        y = rng() - 0.5;
        z = rng() - 0.5;
        w = rng() - 0.5;
        prevBase = -1;
        for (let k = 0; k < WARMUP_ITERATIONS; k++) {
          const s = stepOrbit4(prepared, x, y, z, w, rng, rng, prevBase);
          x = s.x;
          y = s.y;
          z = s.z;
          w = s.w;
          prevBase = s.escaped ? -1 : s.index;
        }
      }
      const s = stepOrbit4(prepared, x, y, z, w, rng, rng, prevBase);
      x = s.x;
      y = s.y;
      z = s.z;
      w = s.w;
      prevBase = s.escaped ? -1 : s.index;
      const [px, py, pz, pw] = plotPoint4(prepared, x, y, z, w, rng);
      positions[i * 3] = px;
      positions[i * 3 + 1] = py;
      positions[i * 3 + 2] = pz;
      wBuffer[i] = pw;
      transformIndices[i] = s.index;
    }

    expect(Array.from(actual.positions)).toEqual(Array.from(positions));
    expect(Array.from(actual.w)).toEqual(Array.from(wBuffer));
    expect(Array.from(actual.transformIndices)).toEqual(
      Array.from(transformIndices),
    );
  });

  it("keeps block-diagonal 4D blocks isolated while both still receive points", () => {
    const numPoints = 20_000;
    const result = runChaosGame4(blockSystem4(0), numPoints, mulberry32(13));

    let first = 0;
    let second = 0;
    let crossings = 0;
    for (let i = 0; i < numPoints; i++) {
      const inFirst = result.transformIndices[i] < 2;
      if (inFirst) first++;
      else second++;
      if (i === 0 || i % CHAOS_SUB_ORBIT_POINTS === 0) continue;
      if (inFirst !== result.transformIndices[i - 1] < 2) crossings++;
    }
    expect(crossings).toBe(0);
    expect(first).toBeGreaterThan(0);
    expect(second).toBeGreaterThan(0);
  });
});

describe("scheduled hybrids: the 4D post-word stage", () => {
  function pairB(): Transform[] {
    return [
      {
        id: 0,
        position: [-0.5, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0.5],
      },
      {
        id: 1,
        position: [0.5, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0.5],
      },
    ];
  }

  function countingRng(seed: number): { rng: Rng; count: () => number } {
    const inner = mulberry32(seed);
    let n = 0;
    return {
      rng: () => {
        n++;
        return inner();
      },
      count: () => n,
    };
  }

  it("absent/depth-0 schedule is byte-identical: same stream, same output, zero extra draws", () => {
    const transforms4 = pentatopeGasket();
    const base = countingRng(13);
    const baseline = runChaosGame4(transforms4, 400, base.rng);

    const withNull = countingRng(13);
    const nullResult = runChaosGame4(
      transforms4,
      400,
      withNull.rng,
      null,
      undefined,
      undefined,
      null,
    );
    expect(nullResult.positions).toEqual(baseline.positions);
    expect(nullResult.w).toEqual(baseline.w);
    expect(withNull.count()).toBe(base.count());

    const dead = countingRng(13);
    const deadResult = runChaosGame4(
      transforms4,
      400,
      dead.rng,
      null,
      undefined,
      undefined,
      { transforms: pairB(), depth: 0 },
    );
    expect(deadResult.positions).toEqual(baseline.positions);
    expect(dead.count()).toBe(base.count());
  });

  it("draws exactly depth extra primary draws per plotted point", () => {
    const transforms4 = pentatopeGasket();
    const n = 300;
    const base = countingRng(17);
    runChaosGame4(transforms4, n, base.rng);
    const baselineDraws = base.count();
    expect(baselineDraws).toBe(4 + WARMUP_ITERATIONS + n);

    const counted = countingRng(17);
    runChaosGame4(transforms4, n, counted.rng, null, undefined, undefined, {
      transforms: pairB(),
      depth: 3,
    });
    expect(counted.count()).toBe(baselineDraws + n * 3);
  });

  it("lifts a flat B through toTransform4: xyz agrees with the 3D post-word bit for bit, w rides the embed's derived scale", () => {
    // A single-entry B (uniform pick over one map is deterministic), flat,
    // rotation-free — so its 4D lift's upper-left block and translation are
    // the 3D affine's own values bit for bit, and the embed derives
    // scale_w = (|sx| + |sy| + |sz|) / 3 = 0.5 for the fourth row.
    const b: Transform = {
      id: 0,
      position: [0.25, -0.125, 0.5],
      rotation: [0, 0, 0],
      scale: [0.5, 0.5, 0.5],
    };
    const prepared3 = prepareChaosGame(
      [b],
      null,
      { order: 1, plane: "xz" },
      { transforms: [b], depth: 1 },
    );
    const prepared4 = prepareChaosGame4(
      [toTransform4(b)],
      null,
      { order: 1, plane: "xz" },
      { transforms: [b], depth: 1 },
    );
    const p3 = plotPoint(prepared3, 0.3, -0.7, 0.9, mulberry32(2));
    const p4 = plotPoint4(prepared4, 0.3, -0.7, 0.9, 0.8, mulberry32(2));
    expect(p4[0]).toBe(p3[0]);
    expect(p4[1]).toBe(p3[1]);
    expect(p4[2]).toBe(p3[2]);
    // Flat B: w rides through the embed's derived w-scale (0.5 here) with
    // no w-translation — the post-word cannot collapse the fourth
    // coordinate.
    expect(p4[3]).toBe(0.4);
  });

  it("plotPoint4 applies the post-word BEFORE the lens", () => {
    const lens4 = toTransform4({
      id: 0,
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [2, 2, 2],
    });
    const prepared = prepareChaosGame4(
      pentatopeGasket(),
      lens4,
      { order: 1, plane: "xz" },
      {
        transforms: [
          {
            id: 0,
            position: [1, 0, 0],
            rotation: [0, 0, 0],
            scale: [1, 1, 1],
          },
        ],
        depth: 1,
      },
    );
    // lens(B(p)): translate x by 1, then scale xyz by 2 — and w by the
    // LENS's own derived w-scale (2), after B's identity w-scale (1).
    const out = plotPoint4(prepared, 0.25, 0.5, 0.75, 0.3, mulberry32(1));
    expect(out[0]).toBe(2.5);
    expect(out[1]).toBe(1);
    expect(out[2]).toBe(1.5);
    expect(out[3]).toBe(0.6);
  });
});

describe("shape emitters in 4D (condensation at w = 0)", () => {
  const SPHERE_SPEC: ShapeSpec = {
    parts: [{ primitive: { kind: "sphere", radius: 0.5 }, combine: "union" }],
  };

  /** One 4D contraction plus one emitter map whose affine genuinely mixes
   * w, so the w-column-drops-out claim is load-bearing. */
  function emitterSystem4(): Transform4[] {
    return [
      {
        position: [0.3, 0.3, 0.3, 0.2],
        scale: [0.5, 0.5, 0.5, 0.5],
      },
      {
        position: [0.1, -0.1, 0, 0.35],
        scale: [0.6, 0.6, 0.6, 0.6],
        rotation: { xw: 0.5, xy: 0.3 },
        emitter: SPHERE_SPEC,
      },
    ];
  }

  it("emits the 3D sample embedded at w = 0 through the transform's 4D affine", () => {
    const transforms = emitterSystem4();
    const prepared = prepareChaosGame4(transforms);
    expect(prepared.emitters).not.toBeNull();
    expect(prepared.emitters![0]).toBeNull();
    expect(prepared.emitters![1]).not.toBeNull();

    // Drive the pick onto the emitter (index 1 of 2).
    const primary = [0.9, 0.31337];
    let at = 0;
    const rng: Rng = () => primary[at++];
    const step = stepOrbit4(prepared, 9, 9, 9, 9, rng);

    const seed = (0.31337 * 0x100000000) >>> 0;
    const sample = prepareShapeSampler(SPHERE_SPEC)(mulberry32(seed));
    const expected = applyAffine4(
      prepared.affines[1],
      sample[0],
      sample[1],
      sample[2],
      0, // the parity decision: the shape lives at w = 0
    );
    expect([step.x, step.y, step.z, step.w]).toEqual(expected);
    expect(step.index).toBe(1);
    // The xw rotation carries the sample's x into w, so the emitted point
    // genuinely leaves the w = 0 slice — the pose owns the lift.
    expect(Math.abs(step.w - 0.35)).toBeGreaterThan(0); // t_w plus rotated x
  });

  it("reproduces runChaosGame4's output exactly when driven by hand (inlined-mirror oracle with an emitter)", () => {
    const transforms = emitterSystem4();
    transforms[0].weight = 2;
    const numPoints = 2500;
    const seed = 47;

    const expected = runChaosGame4(transforms, numPoints, mulberry32(seed));

    const prepared = prepareChaosGame4(transforms);
    const rng = mulberry32(seed);
    let x = rng() - 0.5;
    let y = rng() - 0.5;
    let z = rng() - 0.5;
    let w = rng() - 0.5;
    for (let i = 0; i < WARMUP_ITERATIONS; i++) {
      const s = stepOrbit4(prepared, x, y, z, w, rng);
      x = s.x;
      y = s.y;
      z = s.z;
      w = s.w;
    }
    for (let i = 0; i < numPoints; i++) {
      const s = stepOrbit4(prepared, x, y, z, w, rng);
      x = s.x;
      y = s.y;
      z = s.z;
      w = s.w;
      const [px, py, pz, pw] = plotPoint4(prepared, x, y, z, w, rng);
      expect(expected.positions[i * 3]).toBe(Math.fround(px));
      expect(expected.positions[i * 3 + 1]).toBe(Math.fround(py));
      expect(expected.positions[i * 3 + 2]).toBe(Math.fround(pz));
      expect(expected.w[i]).toBe(Math.fround(pw));
      expect(expected.transformIndices[i]).toBe(s.index);
    }
  });

  it("emitter-free 4D documents keep the exact pre-emitter draw count", () => {
    const numPoints = 600;
    let draws = 0;
    const inner = mulberry32(5);
    const spy: Rng = () => {
      draws++;
      return inner();
    };
    runChaosGame4(makeMaps(3), numPoints, spy);
    // 4 seed draws + one pick per warmup and recorded step.
    expect(draws).toBe(4 + WARMUP_ITERATIONS + numPoints);
    expect(prepareChaosGame4(makeMaps(3)).emitters).toBeNull();
  });

  it("costs the primary stream exactly pick + seed per emitter step (single always-emit map)", () => {
    const transforms: Transform4[] = [
      {
        position: [0, 0, 0, 0.2],
        scale: [0.4, 0.4, 0.4, 0.4],
        emitter: SPHERE_SPEC,
      },
    ];
    const numPoints = 400;
    let draws = 0;
    const inner = mulberry32(9);
    const spy: Rng = () => {
      draws++;
      return inner();
    };
    runChaosGame4(transforms, numPoints, spy);
    expect(draws).toBe(4 + 2 * (WARMUP_ITERATIONS + numPoints));
  });
});

describe("toTransform4 end-to-end (runChaosGame4 equivalence)", () => {
  it("runs identically to a hand-built Transform4 carrying the same params", () => {
    // A transform with overrides on every w field, lifted, must compose and
    // run exactly like a Transform4 written out by hand with the same
    // numbers — the anchor property that makes toTransform4 a genuine 3D/4D
    // unification rather than a separate code path.
    const t: Transform = {
      id: 0,
      position: [0.2, -0.1, 0.3],
      rotation: [0.1, 0.4, -0.2],
      scale: [0.5, 0.5, 0.5],
      w: {
        position: 0.15,
        scale: 0.45,
        rotation: { xw: 0.2, yw: -0.1, zw: 0.05 },
        shear: { xw: 0.1, yw: -0.05, zw: 0.02 },
      },
    };
    const lifted = toTransform4(t);
    // Hand-worked: embedTransform3 maps rotation [rx,ry,rz] = [0.1,0.4,-0.2]
    // to { yz: rx, xz: -ry, xy: rz }, the mean contraction (0.5) is overridden
    // by w.scale (0.45), and the w-column shear is created fresh (the 3D base
    // carries no shear of its own).
    const handBuilt: Transform4 = {
      position: [0.2, -0.1, 0.3, 0.15],
      scale: [0.5, 0.5, 0.5, 0.45],
      rotation: { yz: 0.1, xz: -0.4, xy: -0.2, xw: 0.2, yw: -0.1, zw: 0.05 },
      shear: { xw: 0.1, yw: -0.05, zw: 0.02 },
    };
    expect(lifted).toEqual(handBuilt);
    expect(composeAffine4(lifted)).toEqual(composeAffine4(handBuilt));

    const a = runChaosGame4([lifted], 500, mulberry32(13));
    const b = runChaosGame4([handBuilt], 500, mulberry32(13));
    expect(Array.from(a.positions)).toEqual(Array.from(b.positions));
    expect(Array.from(a.w)).toEqual(Array.from(b.w));
    expect(Array.from(a.transformIndices)).toEqual(
      Array.from(b.transformIndices),
    );
  });
});

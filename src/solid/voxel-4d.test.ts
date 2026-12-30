import {
  VOXEL4_SKIP_WEIGHT,
  accumulateVoxels4,
  computeVoxelBounds4,
  prepareVoxelPointTiling4,
} from "./voxel-4d";
import { BOUNDS_MARGIN, BOUNDS_QUANTILE, createVoxelGrid } from "./voxel";
import type { VoxelBounds } from "./voxel";
import {
  CHAOS_SUB_ORBIT_POINTS,
  ESCAPE_LIMIT,
  WARMUP_ITERATIONS,
} from "../chaos/chaos-game-orbit";
import {
  DEFAULT_COLOR_SPEED,
  derivedColorIndex,
} from "../chaos/chaos-game-prepare";
import { plotPoint4, stepOrbit4 } from "../chaos/chaos-game-orbit-4d";
import { prepareChaosGame4 } from "../chaos/chaos-game-prepare-4d";
import { rotationMatrix4, toTransform4 } from "../shape/affine4";
import {
  buildColorModeLUT,
  transformColors,
  wRampColor,
  W_SIDE_PALETTES,
} from "../look/color";
import type { FourDRenderColor } from "../look/color";
import { coloredPlaces } from "../look/colored-places.fixture";
import { buildPaletteLUT } from "../look/palette";
import { composeRotorProjection4, sliceWeight } from "../shape/project4";
import type { FourDView, RotorProjection4 } from "../shape/project4";
import {
  POINT_TILING_ACCUMULATION_FANOUT_CAP,
  resolvePointTilingPlan,
} from "../chaos/point-tiling-plan";
import {
  createPointTilingCursorState,
  pointTilingLatticeVisibility,
  visitPointTilingAttemptBounded,
} from "../chaos/point-tiling";
import type { PointTilingPlan } from "../chaos/point-tiling-plan";
import { pentatope } from "../examples/presets-flakes";
import { mulberry32 } from "../shape/rng";
import type { ShapeSpec, Transform4 } from "../shape/types";
import {
  TILING_GROUP_INFO,
  foldToChamber,
  resolveTiling,
} from "../shape/tiling";
import type { TilingGroup } from "../shape/tiling";
import type { Vec3, Vec4 } from "../shape/vec";

/** A single map that ignores its input and always lands exactly on `point`:
 * scale 0 collapses the linear part to zero, so every orbit step (including
 * warmup) returns `point` unchanged — the 4D twin of `voxel.test.ts`'s
 * `fixedPointSystem`. */
function fixedPointSystem4(point: Vec4): Transform4[] {
  return [{ position: point, scale: [0, 0, 0, 0] }];
}

/** The pentatope gasket, embedded flat (w = 0) via `toTransform4`, but
 * weighted unevenly (1..5) so the "weighted" pick path in `pickIndex4` is
 * genuinely exercised — mirrors `flame-4d.test.ts`'s own fixture. */
function weightedPentatope(): Transform4[] {
  return pentatope()
    .map(toTransform4)
    .map((t, i) => ({ ...t, weight: i + 1 }));
}

/** A symmetric cube around the origin, so voxel indices are easy to predict —
 * the 4D twin of `voxel.test.ts`'s `unitishBounds`. */
function unitishBounds(half: number): VoxelBounds {
  return {
    min: [-half, -half, -half],
    max: [half, half, half],
    color: {
      minX: -half,
      maxX: half,
      minY: -half,
      maxY: half,
      minZ: -half,
      maxZ: half,
      minR: 0,
      maxR: half,
    },
  };
}

/** Row-major 4x4 identity rotor — no rotation, so the rotor-projection step
 * degenerates to "drop w, keep xyz", exactly like an inert 4D view. */
// prettier-ignore
const IDENTITY_ROTOR = [
  1, 0, 0, 0,
  0, 1, 0, 0,
  0, 0, 1, 0,
  0, 0, 0, 1,
];

/** The identity-rotor-about-the-origin projection: `(x, y, z, w, 1) -> (x,
 * y, z, w)` verbatim (`px = x`, `py = y`, `pz = z`, `sRaw = w`) — for tests
 * that aren't exercising the rotor/center math itself. */
const FLAT_ROTOR_PROJ: RotorProjection4 = composeRotorProjection4(
  IDENTITY_ROTOR,
  [0, 0, 0, 0],
);

const FLAT_VIEW: FourDView = {
  invWAmp: 1,
  sliceOn: false,
  sliceCenter: 0,
  sliceWidth: 1,
  sliceRelativeColor: false,
};

function finitePlan4(group: TilingGroup): {
  plan: PointTilingPlan;
  source: Vec4;
} {
  const resolved = resolveTiling({ group });
  const plan = resolvePointTilingPlan(resolved, 4);
  if (!plan) throw new Error(`expected ${group} point-tiling plan`);
  const source = foldToChamber(
    TILING_GROUP_INFO[group],
    [0.13, 0.27, 0.39, 0.51],
    [0, 0, 0, 0],
  );
  if (!source) throw new Error(`expected ${group} chamber point`);
  return { plan, source: source as Vec4 };
}

describe("accumulateVoxels4 vs. stepOrbit4/plotPoint4 (correctness oracle)", () => {
  it("matches a reference loop built directly from stepOrbit4/plotPoint4 and the two-step rotor projection, iteration for iteration", () => {
    // A genuinely 4D weighted system (varying weights) with a final
    // transform that mixes x into w (real w-spread), projected by hand via
    // the documented two-step rotor math (rotate about center, drop w, add
    // back xyz) with a non-identity rotor and nonzero center — mirrors
    // flame-4d.test.ts's own oracle one render-target up.
    const transforms4 = weightedPentatope();
    const finalTransform4: Transform4 = {
      position: [0.15, -0.1, 0.05, 0.2],
      scale: [1.1, 1.1, 1.1, 1.1],
      rotation: { xw: 0.25, yz: 0.4 },
    };
    const prepared = prepareChaosGame4(transforms4, finalTransform4);
    const palette = transformColors(transforms4.length);
    const bounds = unitishBounds(3);
    const size = 8;
    const iterations = 2000;
    const seed = 42;

    const rotor = rotationMatrix4({ xw: 0.35, yw: -0.2, xy: 0.15 });
    const center: Vec4 = [0.05, -0.03, 0.02, 0.1];
    const rotorProj = composeRotorProjection4(rotor, center);
    // sliceOn: false — the slice/ghost-floor weighting has its own dedicated
    // tests below (fixed-point systems, immune to the ULP noise a real
    // weighted Gaussian would introduce over thousands of iterations); this
    // oracle isolates the projection/plot/pick/bucketing math, weight 1
    // always — see flame-4d.test.ts's oracle for the same reasoning.
    const view: FourDView = {
      invWAmp: 0.8,
      sliceOn: false,
      sliceCenter: 0.1,
      sliceWidth: 0.6,
      sliceRelativeColor: false,
    };

    const actual = accumulateVoxels4(
      prepared,
      createVoxelGrid(size, bounds),
      iterations,
      mulberry32(seed),
      rotorProj,
      view,
      { kind: "transform", palette },
    );

    const rng = mulberry32(seed);
    let x = rng() - 0.5;
    let y = rng() - 0.5;
    let z = rng() - 0.5;
    let w = rng() - 0.5;
    for (let i = 0; i < WARMUP_ITERATIONS; i++) {
      const step = stepOrbit4(prepared, x, y, z, w, rng);
      x = step.x;
      y = step.y;
      z = step.z;
      w = step.w;
    }
    const expected = createVoxelGrid(size, bounds);
    const invCell = size / (bounds.max[0] - bounds.min[0]);
    for (let i = 0; i < iterations; i++) {
      const step = stepOrbit4(prepared, x, y, z, w, rng);
      x = step.x;
      y = step.y;
      z = step.z;
      w = step.w;
      const [px, py, pz, pw] = plotPoint4(prepared, x, y, z, w, rng);

      // Two-step rotor projection, exactly as project4.ts documents:
      // q = R * (v - center); p = q.xyz + center.xyz; sRaw = q.w.
      const vx = px - center[0];
      const vy = py - center[1];
      const vz = pz - center[2];
      const vw = pw - center[3];
      const qx = rotor[0] * vx + rotor[1] * vy + rotor[2] * vz + rotor[3] * vw;
      const qy = rotor[4] * vx + rotor[5] * vy + rotor[6] * vz + rotor[7] * vw;
      const qz =
        rotor[8] * vx + rotor[9] * vy + rotor[10] * vz + rotor[11] * vw;
      const projX = qx + center[0];
      const projY = qy + center[1];
      const projZ = qz + center[2];

      const bx = Math.floor((projX - bounds.min[0]) * invCell);
      if (bx < 0 || bx >= size) continue;
      const by = Math.floor((projY - bounds.min[1]) * invCell);
      if (by < 0 || by >= size) continue;
      const bz = Math.floor((projZ - bounds.min[2]) * invCell);
      if (bz < 0 || bz >= size) continue;

      const bucket = bz * size * size + by * size + bx;
      const weight = 1; // sliceOn is false above.
      const d = expected.density[bucket] + weight;
      expected.density[bucket] = d;
      if (d > expected.maxDensity) expected.maxDensity = d;
      const rgb = palette[step.index] ?? [1, 1, 1];
      const o = bucket * 3;
      const invWeight = weight / d;
      expected.avgRGB[o] += (rgb[0] - expected.avgRGB[o]) * invWeight;
      expected.avgRGB[o + 1] += (rgb[1] - expected.avgRGB[o + 1]) * invWeight;
      expected.avgRGB[o + 2] += (rgb[2] - expected.avgRGB[o + 2]) * invWeight;
    }
    expected.orbit = [x, y, z];
    expected.orbitW = w;

    expect(actual.density).toEqual(expected.density);
    expect(actual.avgRGB).toEqual(expected.avgRGB);
    expect(actual.maxDensity).toBe(expected.maxDensity);
    expect(actual.orbit).toEqual(expected.orbit);
    expect(actual.orbitW).toBe(expected.orbitW);
    // Not a vacuous comparison of all-zero grids.
    expect(actual.maxDensity).toBeGreaterThan(0);
  });
});

describe("accumulateVoxels4 escape-reseed", () => {
  it("reseeds every iteration when the map always lands past ESCAPE_LIMIT, keeping the grid finite and populated", () => {
    // The 4D twin of voxel.test.ts's escape-reseed test: every oracle above
    // is built from a contracting system that never escapes, so none of
    // them walks voxel-4d.ts's inlined reseed branch. This map always lands
    // at (2 * ESCAPE_LIMIT) on every axis — comfortably past the limit
    // regardless of the current orbit point — so EVERY iteration of the hot
    // loop walks that branch.
    const escapedCoord = ESCAPE_LIMIT * 2;
    const prepared = prepareChaosGame4(
      fixedPointSystem4([
        escapedCoord,
        escapedCoord,
        escapedCoord,
        escapedCoord,
      ]),
    );
    const grid = createVoxelGrid(4, unitishBounds(1));
    const palette = transformColors(1);

    const result = accumulateVoxels4(
      prepared,
      grid,
      30,
      mulberry32(1),
      FLAT_ROTOR_PROJ,
      FLAT_VIEW,
      { kind: "transform", palette },
    );

    // Every reseed redraws x/y/z/w in [-0.5, 0.5) — comfortably inside the
    // [-1, 1] grid bounds — so a working guard leaves a populated, finite
    // grid; a deleted guard leaves the point stuck outside ESCAPE_LIMIT
    // forever, permanently outside the grid, and every voxel at zero.
    expect(Array.from(result.density).some((d) => d > 0)).toBe(true);
    expect(Array.from(result.density).every(Number.isFinite)).toBe(true);
    expect(Array.from(result.avgRGB).every(Number.isFinite)).toBe(true);
  });
});

describe("accumulateVoxels4 determinism", () => {
  it("produces identical grids for the same seed", () => {
    const prepared = prepareChaosGame4(weightedPentatope());
    const color: FourDRenderColor = {
      kind: "transform",
      palette: transformColors(5),
    };
    const bounds = unitishBounds(6);
    const a = accumulateVoxels4(
      prepared,
      createVoxelGrid(8, bounds),
      2000,
      mulberry32(5),
      FLAT_ROTOR_PROJ,
      FLAT_VIEW,
      color,
    );
    const b = accumulateVoxels4(
      prepared,
      createVoxelGrid(8, bounds),
      2000,
      mulberry32(5),
      FLAT_ROTOR_PROJ,
      FLAT_VIEW,
      color,
    );
    expect(a.density).toEqual(b.density);
    expect(a.avgRGB).toEqual(b.avgRGB);
    expect(a.orbit).toEqual(b.orbit);
    expect(a.orbitW).toBe(b.orbitW);
  });

  it("differs for a different seed", () => {
    const prepared = prepareChaosGame4(weightedPentatope());
    const color: FourDRenderColor = {
      kind: "transform",
      palette: transformColors(5),
    };
    const bounds = unitishBounds(6);
    const a = accumulateVoxels4(
      prepared,
      createVoxelGrid(8, bounds),
      2000,
      mulberry32(5),
      FLAT_ROTOR_PROJ,
      FLAT_VIEW,
      color,
    );
    const b = accumulateVoxels4(
      prepared,
      createVoxelGrid(8, bounds),
      2000,
      mulberry32(6),
      FLAT_ROTOR_PROJ,
      FLAT_VIEW,
      color,
    );
    expect(Array.from(a.density)).not.toEqual(Array.from(b.density));
  });
});

describe("accumulateVoxels4 progressive accumulation", () => {
  it("produces the identical grid whether run as one call or resumed across chunks (pins orbit/orbitW/orbitColor)", () => {
    const prepared = prepareChaosGame4(weightedPentatope());
    const color: FourDRenderColor = {
      kind: "transform",
      palette: transformColors(5),
    };
    const bounds = unitishBounds(6);
    const size = 8;

    const oneShot = accumulateVoxels4(
      prepared,
      createVoxelGrid(size, bounds),
      1000,
      mulberry32(11),
      FLAT_ROTOR_PROJ,
      FLAT_VIEW,
      color,
    );

    const chunkedRng = mulberry32(11);
    const chunked = createVoxelGrid(size, bounds);
    accumulateVoxels4(
      prepared,
      chunked,
      400,
      chunkedRng,
      FLAT_ROTOR_PROJ,
      FLAT_VIEW,
      color,
    );
    accumulateVoxels4(
      prepared,
      chunked,
      600,
      chunkedRng,
      FLAT_ROTOR_PROJ,
      FLAT_VIEW,
      color,
    );

    expect(chunked.density).toEqual(oneShot.density);
    expect(chunked.avgRGB).toEqual(oneShot.avgRGB);
    expect(chunked.maxDensity).toBe(oneShot.maxDensity);
    expect(chunked.orbit).toEqual(oneShot.orbit);
    expect(chunked.orbitW).toBe(oneShot.orbitW);
    expect(chunked.orbitColor).toBe(oneShot.orbitColor);
  });
});

describe("accumulateVoxels4 bucketing and the w-slice", () => {
  it("lands a fixed-point system's every iteration in the predicted voxel", () => {
    const prepared = prepareChaosGame4(fixedPointSystem4([0, 0, 0, 0]));
    const grid = createVoxelGrid(4, unitishBounds(1));

    accumulateVoxels4(
      prepared,
      grid,
      10,
      mulberry32(1),
      FLAT_ROTOR_PROJ,
      FLAT_VIEW,
      { kind: "transform", palette: transformColors(1) },
    );

    // World origin in a [-1, 1] cube of 4 voxels: floor((0 + 1) * 2) = 2 on
    // every axis, x-fastest layout — same as voxel.test.ts's 3D fixture.
    const bucket = 2 * 16 + 2 * 4 + 2;
    expect(grid.density[bucket]).toBe(10);
    expect(grid.maxDensity).toBe(10);
    const total = Array.from(grid.density).reduce((a, b) => a + b, 0);
    expect(total).toBe(10);
  });

  it("skips every point (density stays 0) when its slice weight underflows below the 1e-3 gate", () => {
    // A fixed point AT the rotor's pivot (the origin) has sRaw = q.w = 0
    // exactly, ~20 slice-widths from sliceCenter = 1, which underflows the
    // pure (floor-0) Gaussian to exactly 0 in double precision — see
    // flame-4d.test.ts's identical reasoning for its own ghost-floor test.
    // Floor 0 (unlike the flame's 0.06) means the weight is 0, not just
    // small, so every point is skipped entirely.
    const prepared = prepareChaosGame4(fixedPointSystem4([0, 0, 0, 0]));
    const grid = createVoxelGrid(4, unitishBounds(1));
    const view: FourDView = {
      invWAmp: 1,
      sliceOn: true,
      sliceCenter: 1,
      sliceWidth: 0.05,
      sliceRelativeColor: false,
    };

    accumulateVoxels4(
      prepared,
      grid,
      10,
      mulberry32(1),
      FLAT_ROTOR_PROJ,
      view,
      {
        kind: "transform",
        palette: transformColors(1),
      },
    );

    expect(Array.from(grid.density).every((d) => d === 0)).toBe(true);
    expect(grid.maxDensity).toBe(0);
    // The orbit still advances even though every point was skipped.
    expect(grid.orbit).toEqual([0, 0, 0]);
    expect(grid.orbitW).toBe(0);
  });

  it("lands density exactly at the iteration count when s sits exactly at the slice center (weight === 1)", () => {
    const prepared = prepareChaosGame4(fixedPointSystem4([0, 0, 0, 0]));
    const grid = createVoxelGrid(4, unitishBounds(1));
    const view: FourDView = {
      invWAmp: 1,
      sliceOn: true,
      sliceCenter: 0,
      sliceWidth: 0.5,
      sliceRelativeColor: false,
    };

    accumulateVoxels4(
      prepared,
      grid,
      10,
      mulberry32(1),
      FLAT_ROTOR_PROJ,
      view,
      {
        kind: "transform",
        palette: transformColors(1),
      },
    );

    const bucket = 2 * 16 + 2 * 4 + 2;
    expect(grid.density[bucket]).toBe(10);
    expect(grid.maxDensity).toBe(10);
  });
});

describe("accumulateVoxels4 pre-projection 4D tiling", () => {
  it.each(["a4", "b4", "f4"] as const)(
    "deposits a normalized bounded burst of raw %s images before an XW projection",
    (group) => {
      const { plan, source } = finitePlan4(group);
      const rotorProj = composeRotorProjection4(
        rotationMatrix4({ xw: 0.41, yw: -0.17 }),
        [0, 0, 0, 0],
      );
      const tiling = prepareVoxelPointTiling4(plan, 1, rotorProj, FLAT_VIEW);
      const grid = createVoxelGrid(32, unitishBounds(1));
      grid.pointTiling = createPointTilingCursorState();
      // One source attempt can now spend the full frozen Solid cap.
      grid.pointTiling.credit = POINT_TILING_ACCUMULATION_FANOUT_CAP - 1;

      const lut = new Float32Array(256 * 3);
      for (let index = 0; index < 256; index++) {
        lut[index * 3] = index / 255;
        lut[index * 3 + 1] = 0.4;
        lut[index * 3 + 2] = 0.6;
      }
      accumulateVoxels4(
        prepareChaosGame4(fixedPointSystem4(source)),
        grid,
        1,
        mulberry32(17),
        rotorProj,
        FLAT_VIEW,
        { kind: "height", lut, minY: -1, maxY: 1 },
        tiling,
      );

      const total = Array.from(grid.density).reduce((sum, d) => sum + d, 0);
      // Bounded finite selection is an unbiased image-count estimator:
      // K selected representatives each carry |G|/K, so one accepted source
      // deposits the full group's mass even when |G| exceeds the cap.
      expect(total).toBeCloseTo(TILING_GROUP_INFO[group].order, 5);
      expect(grid.pointTiling).toMatchObject({
        attempts: 1,
        accepted: 1,
        selected: POINT_TILING_ACCUMULATION_FANOUT_CAP,
        emitted: POINT_TILING_ACCUMULATION_FANOUT_CAP,
      });
      expect(
        Array.from(grid.density).filter((d) => d > 0).length,
      ).toBeGreaterThan(1);
      const colorIndex = Math.max(
        0,
        Math.min(255, (((source[1] + 1) / 2) * 255 + 0.5) | 0),
      );
      for (let bucket = 0; bucket < grid.density.length; bucket++) {
        if (grid.density[bucket] === 0) continue;
        expect(grid.avgRGB[bucket * 3]).toBeCloseTo(lut[colorIndex * 3], 6);
        expect(grid.avgRGB[bucket * 3 + 1]).toBeCloseTo(0.4, 6);
        expect(grid.avgRGB[bucket * 3 + 2]).toBeCloseTo(0.6, 6);
      }
    },
  );

  it("colors finite images from each raw image w instead of copying the source w-ramp", () => {
    const { plan, source } = finitePlan4("a4");
    const grid = createVoxelGrid(64, unitishBounds(1));
    grid.pointTiling = createPointTilingCursorState();
    grid.pointTiling.credit = POINT_TILING_ACCUMULATION_FANOUT_CAP - 1;
    const side = W_SIDE_PALETTES.wBlueOrange;
    accumulateVoxels4(
      prepareChaosGame4(fixedPointSystem4(source)),
      grid,
      1,
      mulberry32(23),
      FLAT_ROTOR_PROJ,
      FLAT_VIEW,
      { kind: "wRamp", side },
      prepareVoxelPointTiling4(plan, 1, FLAT_ROTOR_PROJ, FLAT_VIEW),
    );

    const imageColors = new Set<string>();
    for (let bucket = 0; bucket < grid.density.length; bucket++) {
      if (grid.density[bucket] === 0) continue;
      imageColors.add(
        Array.from(grid.avgRGB.slice(bucket * 3, bucket * 3 + 3))
          .map((channel) => channel.toFixed(5))
          .join(","),
      );
    }
    const sourceColor = wRampColor(source[3], side)
      .map((channel) => channel.toFixed(5))
      .join(",");
    expect(imageColors.size).toBeGreaterThan(1);
    expect([...imageColors].some((color) => color !== sourceColor)).toBe(true);
  });

  it("matches the shared bounded lattice oracle with a slice-aware proposal and no untiled fallback", () => {
    const resolved = resolveTiling({ kind: "lattice", cellScale: 1 }, 1);
    const plan = resolvePointTilingPlan(resolved, 4);
    if (!plan || plan.kind !== "lattice") {
      throw new Error("expected 4D lattice point-tiling plan");
    }
    const source: Vec4 = [0.12, 0.2, -0.17, 0.31];
    const rotorProj = composeRotorProjection4(
      rotationMatrix4({ xw: 0.37, zw: -0.22 }),
      [0, 0, 0, 0],
    );
    const view: FourDView = {
      invWAmp: 1 / plan.tiling.presentation.outerRadius,
      sliceOn: true,
      sliceCenter: 0.63,
      sliceWidth: 0.18,
      sliceRelativeColor: false,
    };
    const tiling = prepareVoxelPointTiling4(plan, 1, rotorProj, view);
    expect(tiling.latticeProposal).toBeDefined();
    expect(
      tiling.latticeProposal!.cdfByWallMask[0].cellOrdinals.length,
    ).toBeLessThan(plan.cdfByWallMask[0].cellOrdinals.length);
    // Independently rebuild the mask-0 slice ceiling and its normalized
    // products. Every omitted cell must be unable to clear the deposit gate;
    // every retained probability must be q_k = u_k v_k / sum(u v).
    const products = new Float64Array(plan.upper.length);
    const live = [];
    const h2 = 2 * plan.tiling.h;
    const halfWidth = plan.tiling.radius * view.invWAmp;
    for (let cell = 0; cell < plan.upper.length; cell++) {
      const base = cell * plan.repeatedAxes;
      const rawCenter =
        rotorProj[15] * h2 * plan.cells[base] +
        rotorProj[17] * h2 * plan.cells[base + 1] +
        rotorProj[18] * h2 * plan.cells[base + 2] +
        rotorProj[19];
      const center = rawCenter * view.invWAmp;
      const lo = Math.max(-1, Math.min(1, center - halfWidth));
      const hi = Math.max(-1, Math.min(1, center + halfWidth));
      const visibility =
        view.sliceCenter >= lo && view.sliceCenter <= hi
          ? 1
          : sliceWeight(
              Math.abs(lo - view.sliceCenter) < Math.abs(hi - view.sliceCenter)
                ? lo
                : hi,
              view.sliceCenter,
              view.sliceWidth,
              0,
            );
      products[cell] = plan.upper[cell] * visibility;
      if (products[cell] >= VOXEL4_SKIP_WEIGHT) live.push(cell);
      else expect(products[cell]).toBeLessThan(VOXEL4_SKIP_WEIGHT);
    }
    const proposalCdf = tiling.latticeProposal!.cdfByWallMask[0];
    expect(new Set(proposalCdf.cellOrdinals)).toEqual(new Set(live));
    const totalProduct = live.reduce((sum, cell) => sum + products[cell], 0);
    let previous = 0;
    for (let index = 0; index < proposalCdf.cellOrdinals.length; index++) {
      const probability = proposalCdf.cumulative[index] - previous;
      previous = proposalCdf.cumulative[index];
      expect(probability).toBeCloseTo(
        products[proposalCdf.cellOrdinals[index]] / totalProduct,
        13,
      );
    }

    const bounds = unitishBounds(tiling.carrierRadius);
    const actual = createVoxelGrid(24, bounds);
    actual.pointTiling = createPointTilingCursorState();
    actual.pointTiling.credit = POINT_TILING_ACCUMULATION_FANOUT_CAP - 1;
    accumulateVoxels4(
      prepareChaosGame4(fixedPointSystem4(source)),
      actual,
      1,
      mulberry32(29),
      rotorProj,
      view,
      { kind: "uniform", color: [1, 1, 1] },
      tiling,
    );

    const expected = createVoxelGrid(24, bounds);
    const state = createPointTilingCursorState();
    state.credit = POINT_TILING_ACCUMULATION_FANOUT_CAP - 1;
    const invCell = expected.size / (bounds.max[0] - bounds.min[0]);
    visitPointTilingAttemptBounded(
      plan,
      ...source,
      POINT_TILING_ACCUMULATION_FANOUT_CAP,
      state,
      (imageX, imageY, imageZ, imageW, imageWeight) => {
        const projX =
          rotorProj[0] * imageX +
          rotorProj[1] * imageY +
          rotorProj[2] * imageZ +
          rotorProj[3] * imageW +
          rotorProj[4];
        const projY =
          rotorProj[5] * imageX +
          rotorProj[6] * imageY +
          rotorProj[7] * imageZ +
          rotorProj[8] * imageW +
          rotorProj[9];
        const projZ =
          rotorProj[10] * imageX +
          rotorProj[11] * imageY +
          rotorProj[12] * imageZ +
          rotorProj[13] * imageW +
          rotorProj[14];
        const sRaw =
          rotorProj[15] * imageX +
          rotorProj[16] * imageY +
          rotorProj[17] * imageZ +
          rotorProj[18] * imageW +
          rotorProj[19];
        const sScaled = sRaw * view.invWAmp;
        const s = Math.max(-1, Math.min(1, sScaled));
        const slice = sliceWeight(s, view.sliceCenter, view.sliceWidth, 0);
        const coverage = pointTilingLatticeVisibility(
          plan,
          Math.hypot(imageX, imageY, imageZ, imageW),
        );
        if (coverage * slice < VOXEL4_SKIP_WEIGHT) return;
        const weight = imageWeight * slice;
        const vx = Math.floor((projX - bounds.min[0]) * invCell);
        const vy = Math.floor((projY - bounds.min[1]) * invCell);
        const vz = Math.floor((projZ - bounds.min[2]) * invCell);
        if (
          vx < 0 ||
          vx >= expected.size ||
          vy < 0 ||
          vy >= expected.size ||
          vz < 0 ||
          vz >= expected.size
        ) {
          return;
        }
        const bucket =
          vz * expected.size * expected.size + vy * expected.size + vx;
        expected.density[bucket] += weight;
        expected.maxDensity = Math.max(
          expected.maxDensity,
          expected.density[bucket],
        );
        expected.avgRGB.fill(1, bucket * 3, bucket * 3 + 3);
      },
      tiling.latticeProposal,
    );

    expect(actual.density).toEqual(expected.density);
    expect(actual.avgRGB).toEqual(expected.avgRGB);
    // The stored density arrays round through Float32; maxDensity retains the
    // pre-store f64 running sum in both production accumulation paths.
    expect(actual.maxDensity).toBeCloseTo(expected.maxDensity, 6);
    expect(actual.pointTiling).toEqual(state);
    expect(actual.maxDensity).toBeGreaterThan(0);
  });

  it("keeps both finite and lattice cursor/deposition state identical across chunks", () => {
    const finite = finitePlan4("a4");
    const latticeResolved = resolveTiling({ kind: "lattice", cellScale: 1 }, 1);
    const lattice = resolvePointTilingPlan(latticeResolved, 4);
    if (!lattice || lattice.kind !== "lattice") {
      throw new Error("expected lattice plan");
    }

    for (const fixture of [finite, { plan: lattice, source: finite.source }]) {
      const tiling = prepareVoxelPointTiling4(
        fixture.plan,
        1,
        FLAT_ROTOR_PROJ,
        FLAT_VIEW,
      );
      const prepared = prepareChaosGame4(fixedPointSystem4(fixture.source));
      const color: FourDRenderColor = {
        kind: "uniform",
        color: [0.3, 0.5, 0.7],
      };
      const bounds = unitishBounds(tiling.carrierRadius);
      const oneShot = accumulateVoxels4(
        prepared,
        createVoxelGrid(20, bounds),
        47,
        mulberry32(71),
        FLAT_ROTOR_PROJ,
        FLAT_VIEW,
        color,
        tiling,
      );
      const chunked = createVoxelGrid(20, bounds);
      const rng = mulberry32(71);
      accumulateVoxels4(
        prepared,
        chunked,
        13,
        rng,
        FLAT_ROTOR_PROJ,
        FLAT_VIEW,
        color,
        tiling,
      );
      accumulateVoxels4(
        prepared,
        chunked,
        34,
        rng,
        FLAT_ROTOR_PROJ,
        FLAT_VIEW,
        color,
        tiling,
      );
      expect(chunked.density).toEqual(oneShot.density);
      expect(chunked.avgRGB).toEqual(oneShot.avgRGB);
      expect(chunked.maxDensity).toBe(oneShot.maxDensity);
      expect(chunked.pointTiling).toEqual(oneShot.pointTiling);
      expect(chunked.orbit).toEqual(oneShot.orbit);
      expect(chunked.orbitW).toBe(oneShot.orbitW);
    }
  });

  it("treats an excluding finite clip as an empty tiled set, never as untiled output", () => {
    const resolved = resolveTiling({
      group: "a4",
      clip: {
        parts: [
          {
            combine: "union",
            primitive: { kind: "sphere", radius: 0.05 },
            pose: { offset: [10, 0, 0] },
          },
        ],
      },
    });
    const plan = resolvePointTilingPlan(resolved, 4);
    if (!plan) throw new Error("expected clipped finite plan");
    const grid = createVoxelGrid(8, unitishBounds(1));
    accumulateVoxels4(
      prepareChaosGame4(fixedPointSystem4([0.1, 0.2, 0.3, 0.4])),
      grid,
      5,
      mulberry32(3),
      FLAT_ROTOR_PROJ,
      FLAT_VIEW,
      { kind: "uniform", color: [1, 1, 1] },
      prepareVoxelPointTiling4(plan, 1, FLAT_ROTOR_PROJ, FLAT_VIEW),
    );
    expect(Array.from(grid.density).every((d) => d === 0)).toBe(true);
    expect(grid.pointTiling).toMatchObject({
      attempts: 5,
      accepted: 0,
      emitted: 0,
    });
  });

  it("omitted tiling and explicit-undefined tiling are identical and leave grid.pointTiling literally undefined", () => {
    const prepared = prepareChaosGame4(weightedPentatope());
    const color: FourDRenderColor = {
      kind: "transform",
      palette: transformColors(5),
    };
    const bounds = unitishBounds(6);
    const omitted = accumulateVoxels4(
      prepared,
      createVoxelGrid(8, bounds),
      2000,
      mulberry32(5),
      FLAT_ROTOR_PROJ,
      FLAT_VIEW,
      color,
    );
    const explicit = accumulateVoxels4(
      prepared,
      createVoxelGrid(8, bounds),
      2000,
      mulberry32(5),
      FLAT_ROTOR_PROJ,
      FLAT_VIEW,
      color,
      undefined,
    );
    expect(explicit.density).toEqual(omitted.density);
    expect(explicit.avgRGB).toEqual(omitted.avgRGB);
    expect(explicit.maxDensity).toBe(omitted.maxDensity);
    expect(explicit.maxDensity).toBeGreaterThan(0);
    // The cursor is allocated lazily for tiled accumulation only: an untiled
    // run must never materialize grid.pointTiling.
    expect(omitted.pointTiling).toBe(undefined);
    expect(explicit.pointTiling).toBe(undefined);
  });
});

describe("computeVoxelBounds4 tiled carrier cubes", () => {
  it("returns exact finite and lattice carrier cubes without consuming the orbit RNG", () => {
    const finite = finitePlan4("b4").plan;
    const latticeResolved = resolveTiling(
      { kind: "lattice", cellScale: 1 },
      0.75,
    );
    const lattice = resolvePointTilingPlan(latticeResolved, 4);
    if (!lattice || lattice.kind !== "lattice") {
      throw new Error("expected lattice plan");
    }
    const fixtures = [
      prepareVoxelPointTiling4(finite, 0.75, FLAT_ROTOR_PROJ, FLAT_VIEW),
      prepareVoxelPointTiling4(lattice, 0.75, FLAT_ROTOR_PROJ, FLAT_VIEW),
    ];
    for (const tiling of fixtures) {
      const bounds = computeVoxelBounds4(
        prepareChaosGame4(fixedPointSystem4([0, 0, 0, 0])),
        FLAT_ROTOR_PROJ,
        FLAT_VIEW,
        () => {
          throw new Error("tiled exact bounds consumed RNG");
        },
        100,
        tiling,
      );
      expect(bounds.min).toEqual([
        -tiling.carrierRadius,
        -tiling.carrierRadius,
        -tiling.carrierRadius,
      ]);
      expect(bounds.max).toEqual([
        tiling.carrierRadius,
        tiling.carrierRadius,
        tiling.carrierRadius,
      ]);
    }
    expect(fixtures[0].carrierRadius).toBe(0.75);
    expect(fixtures[1].carrierRadius).toBe(
      lattice.tiling.presentation.outerRadius,
    );
  });
});

describe("accumulateVoxels4 weighted running-mean color", () => {
  it("reduces exactly to the unweighted 3D-style running mean when the slice is off", () => {
    // Two transforms that both collapse to the SAME fixed point (scale 0)
    // but are picked with different indices, so the structural color
    // coordinate `c` evolves differently each iteration even though every
    // point lands in the exact same voxel — a single-transform fixed point
    // can never vary `s`/its color at all, so this is what actually
    // exercises the weighted running-mean update.
    const point: Vec4 = [0, 0, 0, 0];
    const transforms4: Transform4[] = [
      { position: point, scale: [0, 0, 0, 0] },
      { position: point, scale: [0, 0, 0, 0] },
    ];
    const prepared = prepareChaosGame4(transforms4);
    const lut = buildPaletteLUT("spectrum");
    if (!lut) throw new Error("spectrum should have a LUT");
    const bounds = unitishBounds(1);
    const size = 4;
    const iterations = 50;

    const actual = accumulateVoxels4(
      prepared,
      createVoxelGrid(size, bounds),
      iterations,
      mulberry32(3),
      FLAT_ROTOR_PROJ,
      FLAT_VIEW, // sliceOn: false -> weight is always 1.
      { kind: "structural", lut },
    );

    // Hand-computed reference using the UNWEIGHTED 3D formula
    // (`avg += (c - avg) / d`, `voxel.ts`'s own accumulateVoxels) over the
    // identical sequence of picked transforms — weight is always 1 with the
    // slice off, so the weighted and unweighted formulas must agree exactly.
    const rng = mulberry32(3);
    let x = rng() - 0.5;
    let y = rng() - 0.5;
    let z = rng() - 0.5;
    let w = rng() - 0.5;
    for (let i = 0; i < WARMUP_ITERATIONS; i++) {
      const step = stepOrbit4(prepared, x, y, z, w, rng);
      x = step.x;
      y = step.y;
      z = step.z;
      w = step.w;
    }
    const expected = createVoxelGrid(size, bounds);
    const invCell = size / (bounds.max[0] - bounds.min[0]);
    let c = 0.5;
    for (let i = 0; i < iterations; i++) {
      const step = stepOrbit4(prepared, x, y, z, w, rng);
      x = step.x;
      y = step.y;
      z = step.z;
      w = step.w;
      const slot = step.index / 1; // colorDenom = transformCount - 1 = 1.
      c = (c + slot) * 0.5;

      const vx = Math.floor((x - bounds.min[0]) * invCell);
      const vy = Math.floor((y - bounds.min[1]) * invCell);
      const vz = Math.floor((z - bounds.min[2]) * invCell);
      const bucket = vz * size * size + vy * size + vx;
      const weight = 1;
      const d = expected.density[bucket] + weight;
      expected.density[bucket] = d;
      if (d > expected.maxDensity) expected.maxDensity = d;
      const li = Math.min(255, (c * 256) | 0) * 3;
      const o = bucket * 3;
      const invWeight = weight / d;
      expected.avgRGB[o] += (lut[li] - expected.avgRGB[o]) * invWeight;
      expected.avgRGB[o + 1] +=
        (lut[li + 1] - expected.avgRGB[o + 1]) * invWeight;
      expected.avgRGB[o + 2] +=
        (lut[li + 2] - expected.avgRGB[o + 2]) * invWeight;
    }
    expected.orbit = [x, y, z];
    expected.orbitW = w;
    expected.orbitColor = c;

    expect(actual.density).toEqual(expected.density);
    expect(actual.avgRGB).toEqual(expected.avgRGB);
    expect(actual.maxDensity).toBe(expected.maxDensity);
    expect(actual.orbit).toEqual(expected.orbit);
    expect(actual.orbitW).toBe(expected.orbitW);
    expect(actual.orbitColor).toBe(expected.orbitColor);
  });
});

describe("computeVoxelBounds4", () => {
  it("centers a degenerate single-point attractor on its projected xyz, dropping w, under the identity rotor", () => {
    const prepared = prepareChaosGame4(fixedPointSystem4([1, 2, 3, 4]));
    const bounds = computeVoxelBounds4(
      prepared,
      FLAT_ROTOR_PROJ,
      FLAT_VIEW,
      mulberry32(1),
      1000,
    );

    expect((bounds.min[0] + bounds.max[0]) / 2).toBeCloseTo(1, 6);
    expect((bounds.min[1] + bounds.max[1]) / 2).toBeCloseTo(2, 6);
    expect((bounds.min[2] + bounds.max[2]) / 2).toBeCloseTo(3, 6);
    // Floored away from zero so the world-to-voxel mapping stays invertible.
    expect(bounds.max[0] - bounds.min[0]).toBeGreaterThan(0);
  });

  it.each([0, 1, 2])(
    "has room to spare around a cloud that is longest along axis %i",
    (axis) => {
      const at = (far: number): Vec4 =>
        [0, 1, 2, 3].map((a) => (a === axis ? far : 0)) as Vec4;
      const prepared = prepareChaosGame4([
        ...fixedPointSystem4(at(0.2)),
        ...fixedPointSystem4(at(1.4)),
      ]);
      const { min, max } = computeVoxelBounds4(
        prepared,
        FLAT_ROTOR_PROJ,
        FLAT_VIEW,
        mulberry32(1),
        1000,
      );

      expect(min[axis]).toBeLessThan(0.2);
      expect(max[axis]).toBeGreaterThan(1.4);
      expect(max[axis] - min[axis]).toBeCloseTo(1.2 * (1 + BOUNDS_MARGIN), 9);
    },
  );

  it("matches a direct computation of the trimmed quantiles for a flat embedded system under the identity rotor", () => {
    const transforms4 = weightedPentatope();
    const prepared = prepareChaosGame4(transforms4);
    const samples = 2000;
    const seed = 9;

    const bounds = computeVoxelBounds4(
      prepared,
      FLAT_ROTOR_PROJ,
      FLAT_VIEW,
      mulberry32(seed),
      samples,
    );

    // Direct computation: identity rotor about the origin, sliceOn false —
    // the rotor projection degenerates to "drop w, keep xyz" verbatim, so
    // this is just the 3D pilot's own trimmed-quantile math over the SAME
    // warmed-up, plotPoint4-lensed orbit computeVoxelBounds4 drives.
    const rng = mulberry32(seed);
    let x = rng() - 0.5;
    let y = rng() - 0.5;
    let z = rng() - 0.5;
    let w = rng() - 0.5;
    for (let i = 0; i < WARMUP_ITERATIONS; i++) {
      const step = stepOrbit4(prepared, x, y, z, w, rng);
      x = step.x;
      y = step.y;
      z = step.z;
      w = step.w;
    }
    const xs = new Float64Array(samples);
    const ys = new Float64Array(samples);
    const zs = new Float64Array(samples);
    for (let i = 0; i < samples; i++) {
      const step = stepOrbit4(prepared, x, y, z, w, rng);
      x = step.x;
      y = step.y;
      z = step.z;
      w = step.w;
      const [px, py, pz] = plotPoint4(prepared, x, y, z, w, rng);
      xs[i] = px;
      ys[i] = py;
      zs[i] = pz;
    }
    xs.sort();
    ys.sort();
    zs.sort();
    const lo = Math.floor(BOUNDS_QUANTILE * samples);
    const hi = Math.max(lo, samples - 1 - lo);
    const cx = (xs[lo] + xs[hi]) / 2;
    const cy = (ys[lo] + ys[hi]) / 2;
    const cz = (zs[lo] + zs[hi]) / 2;
    const half = Math.max(
      ((xs[hi] - xs[lo]) / 2) * (1 + BOUNDS_MARGIN),
      ((ys[hi] - ys[lo]) / 2) * (1 + BOUNDS_MARGIN),
      ((zs[hi] - zs[lo]) / 2) * (1 + BOUNDS_MARGIN),
      1e-6,
    );

    expect(bounds.min[0]).toBeCloseTo(cx - half, 9);
    expect(bounds.max[0]).toBeCloseTo(cx + half, 9);
    expect(bounds.min[1]).toBeCloseTo(cy - half, 9);
    expect(bounds.max[1]).toBeCloseTo(cy + half, 9);
    expect(bounds.min[2]).toBeCloseTo(cz - half, 9);
    expect(bounds.max[2]).toBeCloseTo(cz + half, 9);
  });

  it("shrinks the cube toward the currently-visible slice for a system with real w-spread", () => {
    // The final transform's xw rotation mixes the underlying spatial spread
    // into the plotted w, so the system has genuine (not just embed-derived)
    // w variation for the slice to actually restrict against.
    const transforms4 = weightedPentatope();
    const finalTransform4: Transform4 = {
      position: [0, 0, 0, 0],
      scale: [1, 1, 1, 1],
      rotation: { xw: 0.9 },
    };
    const prepared = prepareChaosGame4(transforms4, finalTransform4);
    const samples = 4000;
    const seed = 21;

    const unsliced = computeVoxelBounds4(
      prepared,
      FLAT_ROTOR_PROJ,
      {
        invWAmp: 1,
        sliceOn: false,
        sliceCenter: 0,
        sliceWidth: 1,
        sliceRelativeColor: false,
      },
      mulberry32(seed),
      samples,
    );
    const sliced = computeVoxelBounds4(
      prepared,
      FLAT_ROTOR_PROJ,
      {
        invWAmp: 1,
        sliceOn: true,
        sliceCenter: 0.8,
        sliceWidth: 0.15,
        sliceRelativeColor: false,
      },
      mulberry32(seed),
      samples,
    );

    const unslicedExtent = unsliced.max[0] - unsliced.min[0];
    const slicedExtent = sliced.max[0] - sliced.min[0];
    expect(slicedExtent).toBeLessThan(unslicedExtent);
  });

  it("falls back to every sample (matching sliceOn: false bounds exactly) when the slice sits far outside the cloud", () => {
    const transforms4 = weightedPentatope();
    const finalTransform4: Transform4 = {
      position: [0, 0, 0, 0],
      scale: [1, 1, 1, 1],
      rotation: { xw: 0.9 },
    };
    const prepared = prepareChaosGame4(transforms4, finalTransform4);
    const samples = 4000;
    const seed = 21;

    const unsliced = computeVoxelBounds4(
      prepared,
      FLAT_ROTOR_PROJ,
      {
        invWAmp: 1,
        sliceOn: false,
        sliceCenter: 0,
        sliceWidth: 1,
        sliceRelativeColor: false,
      },
      mulberry32(seed),
      samples,
    );
    // s is always clamped into [-1, 1], so a center of 50 is many widths
    // away from every sample regardless of the system — fewer than 1%
    // (here, zero) qualify, so the fallback takes over.
    const farSlice = computeVoxelBounds4(
      prepared,
      FLAT_ROTOR_PROJ,
      {
        invWAmp: 1,
        sliceOn: true,
        sliceCenter: 50,
        sliceWidth: 0.1,
        sliceRelativeColor: false,
      },
      mulberry32(seed),
      samples,
    );

    expect(farSlice).toEqual(unsliced);
  });
});

describe("accumulateVoxels4 color kinds", () => {
  const bounds = unitishBounds(1);
  const size = 4;
  // World origin in a [-1, 1] cube of 4 voxels, x-fastest layout — every
  // fixture below lands its single point at the exact origin in xyz (the
  // identity rotor about the origin leaves it untouched), so every test
  // shares this same landing bucket.
  const bucket = 2 * 16 + 2 * 4 + 2;

  it("structural: pins the LUT color at c = 0.5 (a single-transform system stays pinned there)", () => {
    const prepared = prepareChaosGame4(fixedPointSystem4([0, 0, 0, 0]));
    const lut = new Float32Array(256 * 3);
    for (let i = 0; i < 256; i++) {
      lut[i * 3] = i / 255;
      lut[i * 3 + 1] = 0;
      lut[i * 3 + 2] = 1 - i / 255;
    }
    const grid = accumulateVoxels4(
      prepared,
      createVoxelGrid(size, bounds),
      1,
      mulberry32(1),
      FLAT_ROTOR_PROJ,
      FLAT_VIEW,
      { kind: "structural", lut },
    );
    const li = 128 * 3; // (0.5 * 256) | 0 = 128.
    const o = bucket * 3;
    expect(grid.avgRGB[o]).toBe(lut[li]);
    expect(grid.avgRGB[o + 1]).toBe(lut[li + 1]);
    expect(grid.avgRGB[o + 2]).toBe(lut[li + 2]);
  });

  it("wRamp: matches wRampColor at the point's normalized signed-w signal", () => {
    // Fixed point at w = 0.5, identity rotor about the origin, invWAmp = 1:
    // sRaw = 0.5 exactly, so s = 0.5.
    const prepared = prepareChaosGame4(fixedPointSystem4([0, 0, 0, 0.5]));
    const side = W_SIDE_PALETTES.wBlueOrange;
    const grid = accumulateVoxels4(
      prepared,
      createVoxelGrid(size, bounds),
      1,
      mulberry32(1),
      FLAT_ROTOR_PROJ,
      FLAT_VIEW,
      { kind: "wRamp", side },
    );
    const expected = wRampColor(0.5, side);
    const o = bucket * 3;
    // toBeCloseTo, not toBe: avgRGB is a Float32Array (voxel.ts's own
    // memory-saving choice — see VoxelGrid's doc), so storing a float64
    // wRampColor result rounds it to float32 precision.
    expect(grid.avgRGB[o]).toBeCloseTo(expected[0], 6);
    expect(grid.avgRGB[o + 1]).toBeCloseTo(expected[1], 6);
    expect(grid.avgRGB[o + 2]).toBeCloseTo(expected[2], 6);
  });

  it("wRamp: with the slice on and sliceRelativeColor, matches wRampColor at the slice-recentered signal", () => {
    // Same fixture as the previous test (s = 0.5 exactly), sliceCenter 0.25
    // sits close enough to it that the floor-0 slice weight
    // (sliceWeight(0.5, 0.25, 0.3, 0) ≈ 0.71) stays well clear of the 1e-3
    // skip gate. avgRGB is a weighted running MEAN (unlike the flame's
    // weighted sum), so the expected color is just the recentered
    // wRampColor triple directly — no weight multiplication needed.
    const prepared = prepareChaosGame4(fixedPointSystem4([0, 0, 0, 0.5]));
    const side = W_SIDE_PALETTES.wBlueOrange;
    const view: FourDView = {
      invWAmp: 1,
      sliceOn: true,
      sliceCenter: 0.25,
      sliceWidth: 0.3,
      sliceRelativeColor: true,
    };
    const grid = accumulateVoxels4(
      prepared,
      createVoxelGrid(size, bounds),
      1,
      mulberry32(1),
      FLAT_ROTOR_PROJ,
      view,
      { kind: "wRamp", side },
    );
    const s = 0.5;
    const expected = wRampColor((s - 0.25) / (2 * 0.3), side);
    const o = bucket * 3;
    expect(grid.avgRGB[o]).toBeCloseTo(expected[0], 6);
    expect(grid.avgRGB[o + 1]).toBeCloseTo(expected[1], 6);
    expect(grid.avgRGB[o + 2]).toBeCloseTo(expected[2], 6);
  });

  it("wRamp: sliceRelativeColor changes the accumulated color but never the slice weight (density)", () => {
    // sliceCenter (0.25) sits off the fixed point's s (0.5), so recentering
    // the ramp on it genuinely changes which color is sampled — while
    // density (built from sliceWeight, unaffected by sliceColorRemap) stays
    // identical between the two runs.
    const prepared = prepareChaosGame4(fixedPointSystem4([0, 0, 0, 0.5]));
    const side = W_SIDE_PALETTES.wBlueOrange;
    const baseView = {
      invWAmp: 1,
      sliceOn: true,
      sliceCenter: 0.25,
      sliceWidth: 0.3,
    };
    const withoutRemap = accumulateVoxels4(
      prepared,
      createVoxelGrid(size, bounds),
      1,
      mulberry32(1),
      FLAT_ROTOR_PROJ,
      { ...baseView, sliceRelativeColor: false },
      { kind: "wRamp", side },
    );
    const withRemap = accumulateVoxels4(
      prepared,
      createVoxelGrid(size, bounds),
      1,
      mulberry32(1),
      FLAT_ROTOR_PROJ,
      { ...baseView, sliceRelativeColor: true },
      { kind: "wRamp", side },
    );
    expect(withRemap.density).toEqual(withoutRemap.density);
    expect(withRemap.avgRGB).not.toEqual(withoutRemap.avgRGB);
  });

  it("transform: pins palette[idx] for the single transform that fired", () => {
    const prepared = prepareChaosGame4(fixedPointSystem4([0, 0, 0, 0]));
    const palette = transformColors(1);
    const grid = accumulateVoxels4(
      prepared,
      createVoxelGrid(size, bounds),
      1,
      mulberry32(1),
      FLAT_ROTOR_PROJ,
      FLAT_VIEW,
      { kind: "transform", palette },
    );
    const expected = palette[0];
    const o = bucket * 3;
    // toBeCloseTo, not toBe — see the wRamp test above for why (Float32
    // avgRGB rounds the float64 palette color).
    expect(grid.avgRGB[o]).toBeCloseTo(expected[0], 6);
    expect(grid.avgRGB[o + 1]).toBeCloseTo(expected[1], 6);
    expect(grid.avgRGB[o + 2]).toBeCloseTo(expected[2], 6);
  });

  it("radius: pins the radius-ramp LUT at the point's normalized 4D distance from color.center", () => {
    const prepared = prepareChaosGame4(fixedPointSystem4([0, 0, 0, 0]));
    const lut = buildColorModeLUT("radius", 1);
    const grid = accumulateVoxels4(
      prepared,
      createVoxelGrid(size, bounds),
      1,
      mulberry32(1),
      FLAT_ROTOR_PROJ,
      FLAT_VIEW,
      { kind: "radius", lut, center: [1, 0, 0, 0], minD: 0, maxD: 2 },
    );
    // d4 = distance((0,0,0,0), (1,0,0,0)) = 1; t = (1 - 0) / (2 - 0) = 0.5;
    // li = (0.5 * 255 + 0.5) | 0 = 128 (round-to-nearest — voxel.ts's convention).
    const li = 128 * 3;
    const o = bucket * 3;
    expect(grid.avgRGB[o]).toBe(lut[li]);
    expect(grid.avgRGB[o + 1]).toBe(lut[li + 1]);
    expect(grid.avgRGB[o + 2]).toBe(lut[li + 2]);
  });

  it("Height/Position/Uniform lift the raw-XYZ 3D color semantics", () => {
    const prepared = prepareChaosGame4(fixedPointSystem4([0, 0, 0, 0]));
    const heightLut = buildColorModeLUT("height", 2);
    const axes = {
      x: [0, 1, 0] as Vec3,
      y: [0, 0, 1] as Vec3,
      z: [1, 0, 0] as Vec3,
    };
    const render = (color: FourDRenderColor) =>
      accumulateVoxels4(
        prepared,
        createVoxelGrid(size, bounds),
        1,
        mulberry32(1),
        FLAT_ROTOR_PROJ,
        FLAT_VIEW,
        color,
      );
    const o = bucket * 3;

    const heightGrid = render({
      kind: "height",
      lut: heightLut,
      minY: -1,
      maxY: 3,
    });
    expect(Array.from(heightGrid.avgRGB.slice(o, o + 3))).toEqual(
      Array.from(heightLut.slice(64 * 3, 64 * 3 + 3)),
    );

    const positionGrid = render({
      kind: "position",
      min: [-1, -2, -3],
      max: [3, 2, 1],
      colorGamma: 1,
      axisColors: axes,
    });
    expect(Array.from(positionGrid.avgRGB.slice(o, o + 3))).toEqual(
      [0.8, 0.4, 0.6].map(Math.fround),
    );

    const uniformGrid = render({
      kind: "uniform",
      color: [0.4, 0.8, 1],
    });
    expect(Array.from(uniformGrid.avgRGB.slice(o, o + 3))).toEqual(
      [0.4, 0.8, 1].map(Math.fround),
    );
  });
});

describe("accumulateVoxels4 at a place that Points colors", () => {
  it.each(coloredPlaces())(
    "gives it the same color, plain and tiled: $name",
    ({ scene, color, expected }) => {
      const { plan } = finitePlan4("a4");
      const tiled = prepareVoxelPointTiling4(
        plan,
        1,
        FLAT_ROTOR_PROJ,
        FLAT_VIEW,
      );
      for (const tiling of [undefined, tiled]) {
        // One voxel holds the place and all its images.
        const grid = accumulateVoxels4(
          prepareChaosGame4(scene),
          createVoxelGrid(1, unitishBounds(2)),
          100,
          mulberry32(3),
          FLAT_ROTOR_PROJ,
          FLAT_VIEW,
          color,
          tiling,
        );

        expect(grid.maxDensity).toBeGreaterThan(0);
        expect(Array.from(grid.avgRGB)).toEqual(
          expected.map((channel) => expect.closeTo(channel, 1) as number),
        );
      }
    },
  );
});

describe("accumulateVoxels4 structural coloring: per-transform colorIndex/colorSpeed", () => {
  it("pins an all-absent accumulation exactly identical to the same system with every derived default authored explicitly", () => {
    const base = pentatope().map(toTransform4);
    const n = base.length;
    const withDefaultsAuthored = base.map((t, i) => ({
      ...t,
      colorIndex: derivedColorIndex(i, n),
      colorSpeed: DEFAULT_COLOR_SPEED,
    }));
    const lut = buildPaletteLUT("spectrum");
    if (!lut) throw new Error("spectrum should have a LUT");
    const bounds = unitishBounds(6);
    const size = 8;
    const iterations = 3000;

    const absent = accumulateVoxels4(
      prepareChaosGame4(base),
      createVoxelGrid(size, bounds),
      iterations,
      mulberry32(13),
      FLAT_ROTOR_PROJ,
      FLAT_VIEW,
      { kind: "structural", lut },
    );
    const explicit = accumulateVoxels4(
      prepareChaosGame4(withDefaultsAuthored),
      createVoxelGrid(size, bounds),
      iterations,
      mulberry32(13),
      FLAT_ROTOR_PROJ,
      FLAT_VIEW,
      { kind: "structural", lut },
    );

    expect(explicit.density).toEqual(absent.density);
    expect(explicit.avgRGB).toEqual(absent.avgRGB);
    expect(explicit.maxDensity).toBe(absent.maxDensity);
    expect(explicit.orbitColor).toBe(absent.orbitColor);
  });

  it("authored colorIndex/colorSpeed never perturb the orbit: density and maxDensity match a derived render, same seed", () => {
    const base = pentatope().map(toTransform4);
    const colored = base.map((t, i) => ({
      ...t,
      colorIndex: (i + 1) / (base.length + 1),
      colorSpeed: 0.2,
    }));
    const lut = buildPaletteLUT("spectrum");
    if (!lut) throw new Error("spectrum should have a LUT");
    const bounds = unitishBounds(6);
    const size = 8;
    const iterations = 3000;

    const plain = accumulateVoxels4(
      prepareChaosGame4(base),
      createVoxelGrid(size, bounds),
      iterations,
      mulberry32(4),
      FLAT_ROTOR_PROJ,
      FLAT_VIEW,
      { kind: "structural", lut },
    );
    const withColors = accumulateVoxels4(
      prepareChaosGame4(colored),
      createVoxelGrid(size, bounds),
      iterations,
      mulberry32(4),
      FLAT_ROTOR_PROJ,
      FLAT_VIEW,
      { kind: "structural", lut },
    );

    expect(withColors.density).toEqual(plain.density);
    expect(withColors.maxDensity).toBe(plain.maxDensity);
  });

  it("authored colorIndex genuinely changes the accumulated colors vs. the derived default", () => {
    const base = pentatope().map(toTransform4);
    const lut = buildPaletteLUT("spectrum");
    if (!lut) throw new Error("spectrum should have a LUT");
    const bounds = unitishBounds(6);
    const size = 8;
    const iterations = 3000;

    const derived = accumulateVoxels4(
      prepareChaosGame4(base),
      createVoxelGrid(size, bounds),
      iterations,
      mulberry32(4),
      FLAT_ROTOR_PROJ,
      FLAT_VIEW,
      { kind: "structural", lut },
    );
    const authored = base.map((t, i) => ({
      ...t,
      colorIndex: (i + 1) / (base.length + 1),
    }));
    const withAuthored = accumulateVoxels4(
      prepareChaosGame4(authored),
      createVoxelGrid(size, bounds),
      iterations,
      mulberry32(4),
      FLAT_ROTOR_PROJ,
      FLAT_VIEW,
      { kind: "structural", lut },
    );

    expect(withAuthored.avgRGB).not.toEqual(derived.avgRGB);
  });
});

// ---------------------------------------------------------------------------
// Kaleidoscope symmetry — the 4D twin of voxel.test.ts's own
// symmetry block, and flame-4d.test.ts's line for line.
// ---------------------------------------------------------------------------

/** A flat (w-collapsing) three-map system: `scale[3] = 0` and no w
 * translation, so after one step every orbit point sits EXACTLY on the
 * `w = 0` hyperplane. That exactness is what lets the w-plane test below
 * assert on integer-vs-fractional slice weights rather than on a tolerance.
 * Mirrors `flame-4d.test.ts`'s fixture of the same name. */
function flatSystem4(): Transform4[] {
  return [
    { position: [0.3, 0.2, 0.1, 0], scale: [0.5, 0.5, 0.5, 0] },
    { position: [-0.3, 0.1, -0.2, 0], scale: [0.5, 0.5, 0.5, 0] },
    { position: [0.1, -0.3, 0.25, 0], scale: [0.5, 0.5, 0.5, 0] },
  ];
}

describe("accumulateVoxels4 with symmetry", () => {
  it("matches the stepOrbit4/plotPoint4 oracle when the prepared system has rotated copies", () => {
    // The oracle test at the top of this file, but with a genuinely 4D
    // kaleidoscope prepared in: stepOrbit4 already rotates a picked slot's
    // full affine + variation output, so if accumulateVoxels4's hand-inlined
    // loop ever drifts from that — its post-rotation block or its BASE-index
    // handling — this is what catches it.
    const transforms4 = weightedPentatope();
    const prepared = prepareChaosGame4(transforms4, null, {
      order: 3,
      plane: "zw",
      twist: 1,
    });
    const palette = transformColors(transforms4.length);
    const bounds = unitishBounds(3);
    const size = 8;
    const iterations = 2000;
    const seed = 42;

    const actual = accumulateVoxels4(
      prepared,
      createVoxelGrid(size, bounds),
      iterations,
      mulberry32(seed),
      FLAT_ROTOR_PROJ,
      FLAT_VIEW,
      { kind: "transform", palette },
    );

    const rng = mulberry32(seed);
    let x = rng() - 0.5;
    let y = rng() - 0.5;
    let z = rng() - 0.5;
    let w = rng() - 0.5;
    for (let i = 0; i < WARMUP_ITERATIONS; i++) {
      const step = stepOrbit4(prepared, x, y, z, w, rng);
      x = step.x;
      y = step.y;
      z = step.z;
      w = step.w;
    }
    const expected = createVoxelGrid(size, bounds);
    const invCell = size / (bounds.max[0] - bounds.min[0]);
    for (let i = 0; i < iterations; i++) {
      const step = stepOrbit4(prepared, x, y, z, w, rng);
      x = step.x;
      y = step.y;
      z = step.z;
      w = step.w;
      // FLAT_ROTOR_PROJ is `(x, y, z, w, 1) -> (x, y, z, w)` verbatim, so the
      // projected point is the plotted point's own xyz.
      const [px, py, pz] = plotPoint4(prepared, x, y, z, w, rng);

      const bx = Math.floor((px - bounds.min[0]) * invCell);
      if (bx < 0 || bx >= size) continue;
      const by = Math.floor((py - bounds.min[1]) * invCell);
      if (by < 0 || by >= size) continue;
      const bz = Math.floor((pz - bounds.min[2]) * invCell);
      if (bz < 0 || bz >= size) continue;

      const bucket = bz * size * size + by * size + bx;
      const d = expected.density[bucket] + 1;
      expected.density[bucket] = d;
      if (d > expected.maxDensity) expected.maxDensity = d;
      // step.index is already the BASE map (see chaos-game-orbit-4d.ts's
      // stepOrbit4), so this indexes `palette` — sized to transforms4.length,
      // NOT the expanded slot count — exactly like the no-symmetry oracle.
      const rgb = palette[step.index] ?? [1, 1, 1];
      const o = bucket * 3;
      const invWeight = 1 / d;
      expected.avgRGB[o] += (rgb[0] - expected.avgRGB[o]) * invWeight;
      expected.avgRGB[o + 1] += (rgb[1] - expected.avgRGB[o + 1]) * invWeight;
      expected.avgRGB[o + 2] += (rgb[2] - expected.avgRGB[o + 2]) * invWeight;
    }

    expect(actual.density).toEqual(expected.density);
    expect(actual.avgRGB).toEqual(expected.avgRGB);
    expect(actual.maxDensity).toBe(expected.maxDensity);
    expect(actual.orbit).toEqual([x, y, z]);
    expect(actual.orbitW).toBe(w);
    // Not a vacuous comparison of all-zero grids.
    expect(actual.maxDensity).toBeGreaterThan(0);
  });

  it("order 1 accumulates byte-identically to omitting symmetry, whatever the plane and twist", () => {
    const transforms4 = weightedPentatope();
    const bounds = unitishBounds(3);
    const size = 8;
    const color: FourDRenderColor = {
      kind: "transform",
      palette: transformColors(transforms4.length),
    };
    const run = (prepared: ReturnType<typeof prepareChaosGame4>) =>
      accumulateVoxels4(
        prepared,
        createVoxelGrid(size, bounds),
        2000,
        mulberry32(7),
        FLAT_ROTOR_PROJ,
        FLAT_VIEW,
        color,
      );

    const omitted = run(prepareChaosGame4(transforms4));
    const orderOne = run(
      prepareChaosGame4(transforms4, null, {
        order: 1,
        plane: "zw",
        twist: 3,
      }),
    );

    expect(orderOne.density).toEqual(omitted.density);
    expect(orderOne.avgRGB).toEqual(omitted.avgRGB);
    expect(orderOne.maxDensity).toBe(omitted.maxDensity);
    expect(orderOne.orbit).toEqual(omitted.orbit);
    expect(orderOne.orbitW).toBe(omitted.orbitW);
    expect(orderOne.orbitColor).toBe(omitted.orbitColor);
  });

  it("an order-4 kaleidoscope occupies more voxels than the same system unreplicated", () => {
    const transforms4 = flatSystem4();
    const bounds = unitishBounds(1.5);
    const size = 16;
    const color: FourDRenderColor = {
      kind: "transform",
      palette: transformColors(transforms4.length),
    };
    const run = (prepared: ReturnType<typeof prepareChaosGame4>) =>
      accumulateVoxels4(
        prepared,
        createVoxelGrid(size, bounds),
        20000,
        mulberry32(11),
        FLAT_ROTOR_PROJ,
        FLAT_VIEW,
        color,
      );
    const occupied = (density: Float32Array) =>
      Array.from(density).filter((d) => d > 0).length;

    const plain = run(prepareChaosGame4(transforms4));
    const kaleido = run(
      prepareChaosGame4(transforms4, null, { order: 4, plane: "xy" }),
    );

    expect(occupied(kaleido.density)).toBeGreaterThan(occupied(plain.density));
    expect(kaleido.density).not.toEqual(plain.density);
  });

  it("colors every kaleidoscope copy as the BASE map it copies, never as an expanded slot", () => {
    // Two maps, two saturated palette entries and NO third: an accumulator
    // that indexed `palette` by the expanded slot (0..5 at order 3) would
    // fall through to accumulateVoxels4's white FALLBACK_COLOR and light the
    // blue channel, which the base palette can never do.
    const transforms4 = flatSystem4().slice(0, 2);
    const palette: Vec3[] = [
      [1, 0, 0],
      [0, 1, 0],
    ];
    const grid = accumulateVoxels4(
      prepareChaosGame4(transforms4, null, { order: 3, plane: "xy" }),
      createVoxelGrid(16, unitishBounds(1.5)),
      20000,
      mulberry32(3),
      FLAT_ROTOR_PROJ,
      FLAT_VIEW,
      { kind: "transform", palette },
    );

    expect(grid.maxDensity).toBeGreaterThan(0);
    for (let i = 0; i < grid.density.length; i++) {
      if (grid.density[i] === 0) continue;
      const o = i * 3;
      expect(grid.avgRGB[o + 2]).toBe(0); // no white fallback ever fired.
      // Every hit contributed exactly one saturated channel, so the running
      // mean's red and green shares sum to exactly 1.
      expect(grid.avgRGB[o] + grid.avgRGB[o + 1]).toBeCloseTo(1, 6);
    }
  });

  it("a w-plane moves density off the w = 0 slice; a w-free plane leaves it exactly on it", () => {
    // flatSystem4 collapses w to exactly 0, and FLAT_ROTOR_PROJ's sRaw row is
    // w verbatim, so under a narrow slice centered at 0 every surviving point
    // weighs exactly 1 — every voxel an integer. A zw-plane copy turns z into
    // w, which no other mechanism in this render can do.
    const transforms4 = flatSystem4();
    const slice: FourDView = {
      invWAmp: 1,
      sliceOn: true,
      sliceCenter: 0,
      sliceWidth: 0.05,
      sliceRelativeColor: false,
    };
    const run = (plane: "xy" | "zw") =>
      accumulateVoxels4(
        prepareChaosGame4(transforms4, null, { order: 4, plane }),
        createVoxelGrid(16, unitishBounds(1.5)),
        20000,
        mulberry32(5),
        FLAT_ROTOR_PROJ,
        slice,
        { kind: "transform", palette: transformColors(transforms4.length) },
      );

    const wFree = run("xy");
    const wPlane = run("zw");

    expect(wFree.maxDensity).toBeGreaterThan(0);
    expect(Array.from(wFree.density).every(Number.isInteger)).toBe(true);
    expect(Array.from(wPlane.density).some((d) => !Number.isInteger(d))).toBe(
      true,
    );
  });
});

describe("accumulateVoxels4 graph-directed selection (chaos rows)", () => {
  // flame-4d.test.ts's chi fixture verbatim (weighted pentatope + an
  // origin-anchored spherical map that occasionally escapes), so both 4D
  // mirrors pin against the same hardest case.
  function chiSystem4(): Transform4[] {
    const base = weightedPentatope().map((t, i) => ({
      ...t,
      chaos: [1, 0.25, 1.5, 1, 0.5, 2].map((v, j) => (j === i ? 1 : v)),
    }));
    base.push({
      position: [0, 0, 0, 0],
      scale: [0.6, 0.6, 0.6, 0.6],
      variations: [{ type: "spherical", weight: 1 }],
      chaos: [2, 1, 1, 1, 1, 0],
    });
    return base;
  }

  it("matches a stepOrbit4/plotPoint4 reference under chi — weighted, kaleidoscope order 2, escapes, a sub-orbit boundary", () => {
    const transforms4 = chiSystem4();
    const symmetry = { order: 2, plane: "xy" as const };
    const palette = transformColors(transforms4.length);
    const color: FourDRenderColor = { kind: "transform", palette };
    const bounds = unitishBounds(3);
    const size = 8;
    const iterations = 6000;

    const actual = createVoxelGrid(size, bounds);
    accumulateVoxels4(
      prepareChaosGame4(transforms4, null, symmetry),
      actual,
      iterations,
      mulberry32(42),
      FLAT_ROTOR_PROJ,
      FLAT_VIEW,
      color,
    );

    const prepared = prepareChaosGame4(transforms4, null, symmetry);
    const rng = mulberry32(42);
    const expected = createVoxelGrid(size, bounds);
    let x = rng() - 0.5;
    let y = rng() - 0.5;
    let z = rng() - 0.5;
    let w = rng() - 0.5;
    let prevBase = -1;
    for (let i = 0; i < WARMUP_ITERATIONS; i++) {
      const step = stepOrbit4(prepared, x, y, z, w, rng, rng, prevBase);
      x = step.x;
      y = step.y;
      z = step.z;
      w = step.w;
      prevBase = step.escaped ? -1 : step.index;
    }
    let chaosLeft = CHAOS_SUB_ORBIT_POINTS;
    const invCell = size / (bounds.max[0] - bounds.min[0]);
    for (let n = 0; n < iterations; n++) {
      if (chaosLeft <= 0) {
        x = rng() - 0.5;
        y = rng() - 0.5;
        z = rng() - 0.5;
        w = rng() - 0.5;
        prevBase = -1;
        for (let k = 0; k < WARMUP_ITERATIONS; k++) {
          const step = stepOrbit4(prepared, x, y, z, w, rng, rng, prevBase);
          x = step.x;
          y = step.y;
          z = step.z;
          w = step.w;
          prevBase = step.escaped ? -1 : step.index;
        }
        chaosLeft = CHAOS_SUB_ORBIT_POINTS;
      }
      chaosLeft--;
      const step = stepOrbit4(prepared, x, y, z, w, rng, rng, prevBase);
      x = step.x;
      y = step.y;
      z = step.z;
      w = step.w;
      prevBase = step.escaped ? -1 : step.index;
      const [px, py, pz, pw] = plotPoint4(prepared, x, y, z, w, rng);
      // FLAT_ROTOR_PROJ: projX/Y/Z = the plotted xyz; sliceOn false ⇒
      // weight 1, exactly the 3D reference's bucketing.
      void pw;
      const vx = Math.floor((px - bounds.min[0]) * invCell);
      const vy = Math.floor((py - bounds.min[1]) * invCell);
      const vz = Math.floor((pz - bounds.min[2]) * invCell);
      if (vx < 0 || vx >= size || vy < 0 || vy >= size) continue;
      if (vz < 0 || vz >= size) continue;
      const bucket = vz * size * size + vy * size + vx;
      const d = expected.density[bucket] + 1;
      expected.density[bucket] = d;
      if (d > expected.maxDensity) expected.maxDensity = d;
      const rgb = palette[step.index] ?? [1, 1, 1];
      const o = bucket * 3;
      const inv = 1 / d;
      expected.avgRGB[o] += (rgb[0] - expected.avgRGB[o]) * inv;
      expected.avgRGB[o + 1] += (rgb[1] - expected.avgRGB[o + 1]) * inv;
      expected.avgRGB[o + 2] += (rgb[2] - expected.avgRGB[o + 2]) * inv;
    }

    expect(actual.density).toEqual(expected.density);
    expect(actual.avgRGB).toEqual(expected.avgRGB);
    expect(actual.maxDensity).toBe(expected.maxDensity);
    expect(actual.orbit).toEqual([x, y, z]);
    expect(actual.orbitW).toBe(w);
    expect(actual.orbitPrevBase).toBe(prevBase);
    expect(actual.orbitChaosLeft).toBe(chaosLeft);
  });

  it("accumulates independently of chunk boundaries under chi — the re-fuse counter rides the grid", () => {
    const transforms4 = chiSystem4();
    const palette = transformColors(transforms4.length);
    const color: FourDRenderColor = { kind: "transform", palette };
    const bounds = unitishBounds(3);
    const size = 8;

    const chunkedRng = mulberry32(7);
    const chunked = createVoxelGrid(size, bounds);
    accumulateVoxels4(
      prepareChaosGame4(transforms4),
      chunked,
      4000,
      chunkedRng,
      FLAT_ROTOR_PROJ,
      FLAT_VIEW,
      color,
    );
    accumulateVoxels4(
      prepareChaosGame4(transforms4),
      chunked,
      5000,
      chunkedRng,
      FLAT_ROTOR_PROJ,
      FLAT_VIEW,
      color,
    );

    const single = createVoxelGrid(size, bounds);
    accumulateVoxels4(
      prepareChaosGame4(transforms4),
      single,
      9000,
      mulberry32(7),
      FLAT_ROTOR_PROJ,
      FLAT_VIEW,
      color,
    );

    expect(chunked.density).toEqual(single.density);
    expect(chunked.avgRGB).toEqual(single.avgRGB);
    expect(chunked.orbit).toEqual(single.orbit);
    expect(chunked.orbitW).toBe(single.orbitW);
    expect(chunked.orbitPrevBase).toBe(single.orbitPrevBase);
    expect(chunked.orbitChaosLeft).toBe(single.orbitChaosLeft);
  });

  it("computeVoxelBounds4's pilot re-fuses, so a block-diagonal 4D system's grid covers BOTH blocks", () => {
    // Two 2-map blocks conjugated apart along ±x with block-diagonal rows:
    // without the pilot's sub-orbit re-fuse the trimmed extents hug one
    // block and the other never makes it into the solidified grid.
    const block = (cx: number, inFirst: boolean, sign: number): Transform4 => ({
      position: [cx, 0.4 * sign, 0.2 * sign, 0.15 * sign],
      scale: [0.5, 0.5, 0.5, 0.5],
      chaos: inFirst ? [1, 1, 0, 0] : [0, 0, 1, 1],
    });
    const transforms4 = [
      block(-1.3, true, 1),
      block(-0.7, true, -1),
      block(1.3, false, 1),
      block(0.7, false, -1),
    ];
    const bounds = computeVoxelBounds4(
      prepareChaosGame4(transforms4),
      FLAT_ROTOR_PROJ,
      FLAT_VIEW,
      mulberry32(5),
    );
    expect(bounds.color.minX).toBeLessThan(-0.6);
    expect(bounds.color.maxX).toBeGreaterThan(0.6);
  });
});

describe("accumulateVoxels4 scheduled-hybrid post-word (correctness oracle)", () => {
  it("matches the stepOrbit4/plotPoint4 reference when the prepared system carries a schedule", () => {
    // The top oracle with a live post-word: plotPoint4's schedule stage is
    // pinned in chaos-game-4d.test.ts, so equality FORCES
    // accumulateVoxels4's hand-inlined copy.
    const transforms4 = weightedPentatope();
    const finalTransform4: Transform4 = {
      position: [0.15, -0.1, 0.05, 0.2],
      scale: [1.1, 1.1, 1.1, 1.1],
      rotation: { xw: 0.25, yz: 0.4 },
    };
    const schedule = {
      transforms: [
        {
          id: 0,
          position: [-0.5, 0, 0] as Vec3,
          rotation: [0, 0, 0] as Vec3,
          scale: [0.5, 0.5, 0.5] as Vec3,
        },
        {
          id: 1,
          position: [0.5, 0.2, 0] as Vec3,
          rotation: [0, 0, 0.4] as Vec3,
          scale: [0.5, 0.5, 0.5] as Vec3,
          weight: 3,
        },
      ],
      depth: 2,
    };
    const prepared = prepareChaosGame4(
      transforms4,
      finalTransform4,
      { order: 1, plane: "xz" },
      schedule,
    );
    const palette = transformColors(transforms4.length);
    const bounds = unitishBounds(3);
    const size = 8;
    const iterations = 2000;
    const seed = 42;

    const rotor = rotationMatrix4({ xw: 0.35, yw: -0.2, xy: 0.15 });
    const center: Vec4 = [0.05, -0.03, 0.02, 0.1];
    const rotorProj = composeRotorProjection4(rotor, center);
    const view: FourDView = {
      invWAmp: 0.8,
      sliceOn: false,
      sliceCenter: 0.1,
      sliceWidth: 0.6,
      sliceRelativeColor: false,
    };

    const actual = accumulateVoxels4(
      prepared,
      createVoxelGrid(size, bounds),
      iterations,
      mulberry32(seed),
      rotorProj,
      view,
      { kind: "transform", palette },
    );

    const rng = mulberry32(seed);
    let x = rng() - 0.5;
    let y = rng() - 0.5;
    let z = rng() - 0.5;
    let w = rng() - 0.5;
    for (let i = 0; i < WARMUP_ITERATIONS; i++) {
      const step = stepOrbit4(prepared, x, y, z, w, rng);
      x = step.x;
      y = step.y;
      z = step.z;
      w = step.w;
    }
    const expected = createVoxelGrid(size, bounds);
    const invCell = size / (bounds.max[0] - bounds.min[0]);
    for (let i = 0; i < iterations; i++) {
      const step = stepOrbit4(prepared, x, y, z, w, rng);
      x = step.x;
      y = step.y;
      z = step.z;
      w = step.w;
      const [px, py, pz, pw] = plotPoint4(prepared, x, y, z, w, rng);

      const vx = px - center[0];
      const vy = py - center[1];
      const vz = pz - center[2];
      const vw = pw - center[3];
      const qx = rotor[0] * vx + rotor[1] * vy + rotor[2] * vz + rotor[3] * vw;
      const qy = rotor[4] * vx + rotor[5] * vy + rotor[6] * vz + rotor[7] * vw;
      const qz =
        rotor[8] * vx + rotor[9] * vy + rotor[10] * vz + rotor[11] * vw;
      const projX = qx + center[0];
      const projY = qy + center[1];
      const projZ = qz + center[2];

      const bx = Math.floor((projX - bounds.min[0]) * invCell);
      if (bx < 0 || bx >= size) continue;
      const by = Math.floor((projY - bounds.min[1]) * invCell);
      if (by < 0 || by >= size) continue;
      const bz = Math.floor((projZ - bounds.min[2]) * invCell);
      if (bz < 0 || bz >= size) continue;

      const bucket = bz * size * size + by * size + bx;
      const d = expected.density[bucket] + 1;
      expected.density[bucket] = d;
      if (d > expected.maxDensity) expected.maxDensity = d;
      const rgb = palette[step.index] ?? [1, 1, 1];
      const o = bucket * 3;
      const invWeight = 1 / d;
      expected.avgRGB[o] += (rgb[0] - expected.avgRGB[o]) * invWeight;
      expected.avgRGB[o + 1] += (rgb[1] - expected.avgRGB[o + 1]) * invWeight;
      expected.avgRGB[o + 2] += (rgb[2] - expected.avgRGB[o + 2]) * invWeight;
    }
    expected.orbit = [x, y, z];
    expected.orbitW = w;

    expect(actual.density).toEqual(expected.density);
    expect(actual.avgRGB).toEqual(expected.avgRGB);
    expect(actual.maxDensity).toBe(expected.maxDensity);
    expect(actual.orbit).toEqual(expected.orbit);
    expect(actual.orbitW).toBe(expected.orbitW);
    expect(actual.maxDensity).toBeGreaterThan(0);
  });
});

describe("accumulateVoxels4 shape emitters (correctness oracle)", () => {
  it("matches the stepOrbit4/plotPoint4 oracle with an emitter forced through the inlined loop", () => {
    // The condensation twin of the top oracle (chaos-game-4d.test.ts pins
    // the branch's own semantics: sample embedded at w = 0, one primary
    // seed draw, variations skipped). Identity rotor keeps the projection
    // trivial; the emitter map mixes w through an xw rotation and carries a
    // variation on purpose, and the deposit count asserts the branch fired.
    const spec: ShapeSpec = {
      parts: [{ primitive: { kind: "sphere", radius: 0.5 }, combine: "union" }],
    };
    const transforms4: Transform4[] = [
      ...weightedPentatope(),
      {
        position: [0.1, -0.05, 0, 0.3],
        scale: [0.5, 0.5, 0.5, 0.5],
        rotation: { xw: 0.4 },
        weight: 4,
        variations: [{ type: "swirl", weight: 0.6 }],
        emitter: spec,
      },
    ];
    const prepared = prepareChaosGame4(transforms4);
    const palette = transformColors(transforms4.length);
    const bounds = unitishBounds(2);
    const size = 8;
    const iterations = 3000;
    const seed = 93;

    const actual = accumulateVoxels4(
      prepared,
      createVoxelGrid(size, bounds),
      iterations,
      mulberry32(seed),
      FLAT_ROTOR_PROJ,
      FLAT_VIEW,
      { kind: "transform", palette },
    );

    const rng = mulberry32(seed);
    let x = rng() - 0.5;
    let y = rng() - 0.5;
    let z = rng() - 0.5;
    let w = rng() - 0.5;
    for (let i = 0; i < WARMUP_ITERATIONS; i++) {
      const step = stepOrbit4(prepared, x, y, z, w, rng);
      x = step.x;
      y = step.y;
      z = step.z;
      w = step.w;
    }
    const expected = createVoxelGrid(size, bounds);
    const invCell = size / (bounds.max[0] - bounds.min[0]);
    let emitterSteps = 0;
    const emitterIndex = transforms4.length - 1;
    for (let i = 0; i < iterations; i++) {
      const step = stepOrbit4(prepared, x, y, z, w, rng);
      if (step.index === emitterIndex) emitterSteps++;
      x = step.x;
      y = step.y;
      z = step.z;
      w = step.w;
      const [px, py, pz] = plotPoint4(prepared, x, y, z, w, rng);
      // Identity rotor about the origin: projX/Y/Z are the xyz verbatim.
      const bx = Math.floor((px - bounds.min[0]) * invCell);
      if (bx < 0 || bx >= size) continue;
      const by = Math.floor((py - bounds.min[1]) * invCell);
      if (by < 0 || by >= size) continue;
      const bz = Math.floor((pz - bounds.min[2]) * invCell);
      if (bz < 0 || bz >= size) continue;
      const bucket = bz * size * size + by * size + bx;
      const d = expected.density[bucket] + 1;
      expected.density[bucket] = d;
      if (d > expected.maxDensity) expected.maxDensity = d;
      const rgb = palette[step.index] ?? [1, 1, 1];
      const o = bucket * 3;
      const invWeight = 1 / d;
      expected.avgRGB[o] += (rgb[0] - expected.avgRGB[o]) * invWeight;
      expected.avgRGB[o + 1] += (rgb[1] - expected.avgRGB[o + 1]) * invWeight;
      expected.avgRGB[o + 2] += (rgb[2] - expected.avgRGB[o + 2]) * invWeight;
    }

    expect(actual.density).toEqual(expected.density);
    expect(actual.avgRGB).toEqual(expected.avgRGB);
    expect(actual.maxDensity).toBe(expected.maxDensity);
    expect(actual.orbit).toEqual([x, y, z]);
    expect(actual.orbitW).toBe(w);
    expect(emitterSteps).toBeGreaterThan(iterations / 10);
  });
});

describe("computeVoxelBounds4 with a shape emitter", () => {
  it("sizes the grid to cover the emitted geometry through the rotor projection", () => {
    // The 4D twin of voxel.test.ts's emitter bounds pin: the pilot goes
    // through the real stepOrbit4, so a far-off emitter must widen the
    // projected cube.
    const spec: ShapeSpec = {
      parts: [{ primitive: { kind: "sphere", radius: 0.4 }, combine: "union" }],
    };
    const transforms4: Transform4[] = [
      {
        position: [0.1, 0.1, 0.1, 0],
        scale: [0.4, 0.4, 0.4, 0.4],
      },
      {
        position: [3, 0, 0, 0],
        scale: [1, 1, 1, 1],
        emitter: spec,
      },
    ];
    const withEmitter = computeVoxelBounds4(
      prepareChaosGame4(transforms4),
      FLAT_ROTOR_PROJ,
      FLAT_VIEW,
      mulberry32(5),
    );
    expect(withEmitter.max[0]).toBeGreaterThan(3);

    const plain = computeVoxelBounds4(
      prepareChaosGame4(transforms4.slice(0, 1)),
      FLAT_ROTOR_PROJ,
      FLAT_VIEW,
      mulberry32(5),
    );
    expect(plain.max[0]).toBeLessThan(1);
  });
});

describe("accumulateVoxels4 final-lens recolor (the 3D blend, one dimension up)", () => {
  function render(color: Partial<Transform4>) {
    const lut = buildPaletteLUT("spectrum");
    if (!lut) throw new Error("spectrum should have a LUT");
    const final: Transform4 = {
      position: [0.1, 0, 0, 0.05],
      scale: [0.9, 0.9, 0.9, 0.9],
      ...color,
    };
    const grid = accumulateVoxels4(
      prepareChaosGame4(weightedPentatope(), final),
      createVoxelGrid(8, unitishBounds(2)),
      2000,
      mulberry32(7),
      FLAT_ROTOR_PROJ,
      FLAT_VIEW,
      { kind: "structural", lut },
    );
    return { grid, lut };
  }

  it("a lens authoring no speed fills the grid byte-identically to one authoring none of the pair", () => {
    const plain = render({}).grid;
    const indexOnly = render({ colorIndex: 0.9 }).grid;

    expect(Array.from(indexOnly.avgRGB)).toEqual(Array.from(plain.avgRGB));
  });

  it("speed 1 colors every occupied voxel at the lens's Index, with density untouched", () => {
    const plain = render({}).grid;
    const { grid, lut } = render({ colorIndex: 0.25, colorSpeed: 1 });

    expect(Array.from(grid.density)).toEqual(Array.from(plain.density));
    const li = Math.min(255, (0.25 * 256) | 0) * 3;
    let occupied = 0;
    for (let v = 0; v < grid.density.length; v++) {
      if (grid.density[v] === 0) continue;
      occupied++;
      expect(grid.avgRGB[v * 3]).toBeCloseTo(lut[li], 5);
    }
    expect(occupied).toBeGreaterThan(0);
  });
});

describe("accumulateVoxels4 plot opacity (the 3D weight, one dimension up)", () => {
  function render(opacity: (i: number) => number | undefined) {
    const lut = buildPaletteLUT("spectrum");
    if (!lut) throw new Error("spectrum should have a LUT");
    const transforms = weightedPentatope().map((t, i) => {
      const o = opacity(i);
      return o === undefined ? t : { ...t, opacity: o };
    });
    return accumulateVoxels4(
      prepareChaosGame4(transforms),
      createVoxelGrid(8, unitishBounds(2)),
      2000,
      mulberry32(7),
      FLAT_ROTOR_PROJ,
      FLAT_VIEW,
      { kind: "structural", lut },
    );
  }

  it("opacity 1 everywhere fills the grid byte-identically to no opacity at all", () => {
    const plain = render(() => undefined);
    const ones = render(() => 1);
    expect(Array.from(ones.density)).toEqual(Array.from(plain.density));
    expect(Array.from(ones.avgRGB)).toEqual(Array.from(plain.avgRGB));
  });

  it("a hidden map leaves the orbit untouched and drops only its own density", () => {
    const plain = render(() => undefined);
    const hidden = render((i) => (i === 0 ? 0 : undefined));
    expect(hidden.orbit).toEqual(plain.orbit);
    const sum = (a: Float32Array) => a.reduce((x, y) => x + y, 0);
    expect(sum(hidden.density)).toBeLessThan(sum(plain.density));
    expect(sum(hidden.density)).toBeGreaterThan(0);
  });

  it("half opacity on every map scales density by a tenth", () => {
    const plain = render(() => undefined);
    const half = render(() => 0.5);
    for (let v = 0; v < plain.density.length; v++) {
      expect(half.density[v]).toBeCloseTo(plain.density[v] * 0.1, 2);
    }
  });
});

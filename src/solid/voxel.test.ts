import {
  accumulateVoxels,
  BOUNDS_MARGIN,
  computeVoxelBounds,
  createVoxelGrid,
  voxelTextureData,
} from "./voxel";
import type { VoxelBounds } from "./voxel";
import {
  CHAOS_SUB_ORBIT_POINTS,
  ESCAPE_LIMIT,
  WARMUP_ITERATIONS,
  plotPoint,
  stepOrbit,
} from "../chaos/chaos-game-orbit";
import {
  DEFAULT_COLOR_SPEED,
  derivedColorIndex,
  prepareChaosGame,
} from "../chaos/chaos-game-prepare";
import {
  UNIFORM_POINT_COLOR,
  buildColorModeLUT,
  transformColors,
} from "../look/color";
import type { PositionAxisColors } from "../look/color";
import { buildPaletteLUT } from "../look/palette";
import type { CustomPalette } from "../look/palette";
import { mulberry32 } from "../shape/rng";
import { fernSpongeIsolated } from "../examples/presets-compositions";
import { sierpinskiTetrahedron } from "../examples/presets-flakes";
import { GEAR_SHAPE } from "../shape/shapes";
import type { ShapeSpec, Transform } from "../shape/types";
import type { Vec3 } from "../shape/vec";

/**
 * A single map that ignores its input and always lands exactly on `point`:
 * scale 0 collapses the linear part to zero, so every orbit step (including
 * warmup) returns `point` unchanged. Lets a test predict exactly which voxel
 * *every* iteration lands in, without hand-simulating the RNG.
 */
function fixedPointSystem(point: Vec3): Transform[] {
  return [{ id: 0, position: point, rotation: [0, 0, 0], scale: [0, 0, 0] }];
}

/** A symmetric cube around the origin, so voxel indices are easy to predict;
 * color extents match the cube (radius 0..half) so mode tests can compute
 * their expected normalized coordinates by hand. */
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

describe("createVoxelGrid", () => {
  it("starts with every voxel at zero and the orbit not yet started", () => {
    const grid = createVoxelGrid(4, unitishBounds(1));
    expect(grid.size).toBe(4);
    expect(grid.density).toHaveLength(64);
    expect(grid.avgRGB).toHaveLength(192);
    expect(Array.from(grid.density).every((d) => d === 0)).toBe(true);
    expect(grid.maxDensity).toBe(0);
    expect(grid.orbit).toBeNull();
    // The color coordinate starts mid-gradient (flam3's convention).
    expect(grid.orbitColor).toBe(0.5);
  });
});

describe("computeVoxelBounds", () => {
  it("returns a cube (equal extent on every axis) enclosing the attractor", () => {
    const prepared = prepareChaosGame(sierpinskiTetrahedron());
    const bounds = computeVoxelBounds(prepared, mulberry32(7), 5000);

    const ex = bounds.max[0] - bounds.min[0];
    const ey = bounds.max[1] - bounds.min[1];
    const ez = bounds.max[2] - bounds.min[2];
    expect(ex).toBeGreaterThan(0);
    expect(ex).toBeCloseTo(ey, 12);
    expect(ex).toBeCloseTo(ez, 12);

    // The Sierpinski tetrahedron preset's attractor spans roughly a unit-ish
    // region; the cube must actually cover structure, not collapse to a dot.
    expect(ex).toBeGreaterThan(0.5);
    expect(ex).toBeLessThan(10);
  });

  it("centers a degenerate single-point attractor on that point", () => {
    const prepared = prepareChaosGame(fixedPointSystem([1, 2, 3]));
    const bounds = computeVoxelBounds(prepared, mulberry32(1), 1000);

    expect((bounds.min[0] + bounds.max[0]) / 2).toBeCloseTo(1, 6);
    expect((bounds.min[1] + bounds.max[1]) / 2).toBeCloseTo(2, 6);
    expect((bounds.min[2] + bounds.max[2]) / 2).toBeCloseTo(3, 6);
    // Floored away from zero so the world-to-voxel mapping stays invertible.
    expect(bounds.max[0] - bounds.min[0]).toBeGreaterThan(0);
  });

  it.each([0, 1, 2])(
    "has room to spare around a cloud that is longest along axis %i",
    (axis) => {
      const at = (far: number): Vec3 =>
        [0, 1, 2].map((a) => (a === axis ? far : 0)) as Vec3;
      const prepared = prepareChaosGame([
        ...fixedPointSystem(at(0.2)),
        ...fixedPointSystem(at(1.4)),
      ]);
      const { min, max } = computeVoxelBounds(prepared, mulberry32(1), 1000);

      expect(min[axis]).toBeLessThan(0.2);
      expect(max[axis]).toBeGreaterThan(1.4);
      expect(max[axis] - min[axis]).toBeCloseTo(1.2 * (1 + BOUNDS_MARGIN), 9);
    },
  );

  it("reports the attractor's own trimmed extents for color normalization", () => {
    const prepared = prepareChaosGame(fixedPointSystem([1, 2, 3]));
    const bounds = computeVoxelBounds(prepared, mulberry32(5), 1000);

    // A single-point attractor: every extent collapses onto the point.
    expect(bounds.color.minY).toBeCloseTo(2, 9);
    expect(bounds.color.maxY).toBeCloseTo(2, 9);
    expect(bounds.color.minX).toBeCloseTo(1, 9);
    expect(bounds.color.maxZ).toBeCloseTo(3, 9);
    const r = Math.sqrt(1 + 4 + 9);
    expect(bounds.color.minR).toBeCloseTo(r, 9);
    expect(bounds.color.maxR).toBeCloseTo(r, 9);
  });

  it("trims rare outliers instead of stretching the grid to reach them", () => {
    // Two fixed points: one at the origin picked ~99.9% of the time, one far
    // away picked ~0.1% — below the 0.5% quantile trim, so the far point is
    // an outlier the bounds must NOT chase (untrimmed, the attractor would
    // occupy a handful of voxels in a grid stretched to [40, 40, 40]).
    const transforms: Transform[] = [
      { id: 0, position: [0, 0, 0], rotation: [0, 0, 0], scale: [0, 0, 0] },
      {
        id: 1,
        position: [40, 40, 40],
        rotation: [0, 0, 0],
        scale: [0, 0, 0],
        weight: 0.001,
      },
    ];
    const prepared = prepareChaosGame(transforms);
    const bounds = computeVoxelBounds(prepared, mulberry32(3), 30_000);

    expect(bounds.max[0]).toBeLessThan(1);
    expect(bounds.min[0]).toBeGreaterThan(-1);
  });
});

describe("accumulateVoxels bucketing", () => {
  it("lands a fixed-point system's every iteration in the predicted voxel", () => {
    const prepared = prepareChaosGame(fixedPointSystem([0, 0, 0]));
    const palette = transformColors(1);
    const grid = createVoxelGrid(4, unitishBounds(1));

    accumulateVoxels(prepared, grid, 10, mulberry32(1), palette);

    // World origin in a [-1, 1] cube of 4 voxels: floor((0 + 1) * 2) = 2 on
    // every axis, x-fastest layout.
    const bucket = 2 * 16 + 2 * 4 + 2;
    expect(grid.density[bucket]).toBe(10);
    expect(grid.maxDensity).toBe(10);
    const total = Array.from(grid.density).reduce((a, b) => a + b, 0);
    expect(total).toBe(10);
  });

  it("holds the running-mean color of a single-transform system at that transform's palette color", () => {
    const prepared = prepareChaosGame(fixedPointSystem([0, 0, 0]));
    const palette = transformColors(1);
    const grid = createVoxelGrid(4, unitishBounds(1));

    accumulateVoxels(prepared, grid, 25, mulberry32(1), palette);

    const bucket = 2 * 16 + 2 * 4 + 2;
    const o = bucket * 3;
    expect(grid.avgRGB[o]).toBeCloseTo(palette[0][0], 6);
    expect(grid.avgRGB[o + 1]).toBeCloseTo(palette[0][1], 6);
    expect(grid.avgRGB[o + 2]).toBeCloseTo(palette[0][2], 6);
  });

  it("skips points outside the bounds without recording anything", () => {
    const prepared = prepareChaosGame(fixedPointSystem([5, 5, 5]));
    const palette = transformColors(1);
    const grid = createVoxelGrid(4, unitishBounds(1));

    accumulateVoxels(prepared, grid, 50, mulberry32(1), palette);

    expect(Array.from(grid.density).every((d) => d === 0)).toBe(true);
    expect(grid.maxDensity).toBe(0);
    // The orbit still advanced — the next chunk resumes from the attractor.
    expect(grid.orbit).toEqual([5, 5, 5]);
  });
});

describe("accumulateVoxels color modes", () => {
  it("colors by the height ramp at the point's normalized height", () => {
    const prepared = prepareChaosGame(fixedPointSystem([0, 0, 0]));
    const grid = createVoxelGrid(4, unitishBounds(1));

    accumulateVoxels(
      prepared,
      grid,
      10,
      mulberry32(1),
      transformColors(1),
      "height",
    );

    // y = 0 in a [-1, 1] color range: t = 0.5 → LUT index (0.5*255+0.5)|0.
    const lut = buildColorModeLUT("height");
    const li = ((0.5 * 255 + 0.5) | 0) * 3;
    const o = (2 * 16 + 2 * 4 + 2) * 3;
    expect(grid.avgRGB[o]).toBeCloseTo(lut[li], 6);
    expect(grid.avgRGB[o + 1]).toBeCloseTo(lut[li + 1], 6);
    expect(grid.avgRGB[o + 2]).toBeCloseTo(lut[li + 2], 6);
  });

  it("colors by the radius ramp at the point's normalized radius", () => {
    const prepared = prepareChaosGame(fixedPointSystem([0.5, 0, 0]));
    const grid = createVoxelGrid(4, unitishBounds(1));

    accumulateVoxels(
      prepared,
      grid,
      10,
      mulberry32(1),
      transformColors(1),
      "radius",
    );

    // r = 0.5 with color extents 0..1: t = 0.5. Voxel: x floor(1.5*2)=3, y=z=2.
    const lut = buildColorModeLUT("radius");
    const li = ((0.5 * 255 + 0.5) | 0) * 3;
    const o = (2 * 16 + 2 * 4 + 3) * 3;
    expect(grid.avgRGB[o]).toBeCloseTo(lut[li], 6);
    expect(grid.avgRGB[o + 1]).toBeCloseTo(lut[li + 1], 6);
    expect(grid.avgRGB[o + 2]).toBeCloseTo(lut[li + 2], 6);
  });

  it("colors by normalized position mapped into the compressed RGB range", () => {
    const prepared = prepareChaosGame(fixedPointSystem([0, 0, 0]));
    const grid = createVoxelGrid(4, unitishBounds(1));

    accumulateVoxels(
      prepared,
      grid,
      10,
      mulberry32(1),
      transformColors(1),
      "position",
    );

    // Every axis: t = 0.5 → 0.5 * 0.8 + 0.2 = 0.6, matching buildColors.
    const o = (2 * 16 + 2 * 4 + 2) * 3;
    expect(grid.avgRGB[o]).toBeCloseTo(0.6, 6);
    expect(grid.avgRGB[o + 1]).toBeCloseTo(0.6, 6);
    expect(grid.avgRGB[o + 2]).toBeCloseTo(0.6, 6);
  });

  it("colors uniform mode with the explorer's flat cyan", () => {
    const prepared = prepareChaosGame(fixedPointSystem([0, 0, 0]));
    const grid = createVoxelGrid(4, unitishBounds(1));

    accumulateVoxels(
      prepared,
      grid,
      10,
      mulberry32(1),
      transformColors(1),
      "uniform",
    );

    const o = (2 * 16 + 2 * 4 + 2) * 3;
    expect(grid.avgRGB[o]).toBeCloseTo(UNIFORM_POINT_COLOR[0], 6);
    expect(grid.avgRGB[o + 1]).toBeCloseTo(UNIFORM_POINT_COLOR[1], 6);
    expect(grid.avgRGB[o + 2]).toBeCloseTo(UNIFORM_POINT_COLOR[2], 6);
  });

  it("colors voxels through the shared writePositionColor blend for custom axis colors", () => {
    // A fixed point with a DISTINCT normalized coordinate per axis
    // (tx=0.6, ty=0.3, tz=0.8), so swapping any two axis colors — or wiring
    // an axis to the wrong channel — lands on a visibly different value;
    // the axis colors are chosen so no channel clips, pinning the blend
    // arithmetic itself (the clip is pinned by color.test.ts).
    const prepared = prepareChaosGame(fixedPointSystem([0.2, -0.4, 0.6]));
    const grid = createVoxelGrid(4, unitishBounds(1));
    const axes: PositionAxisColors = {
      x: [0.5, 0, 0.25],
      y: [0, 0.5, 0.25],
      z: [0.5, 0.5, 0.5],
    };

    accumulateVoxels(
      prepared,
      grid,
      10,
      mulberry32(1),
      transformColors(1),
      "position",
      undefined,
      1,
      "legacy",
      axes,
    );

    // r = 0.2 + 0.8*(0.6*0.5  + 0.3*0    + 0.8*0.5) = 0.76
    // g = 0.2 + 0.8*(0.6*0    + 0.3*0.5  + 0.8*0.5) = 0.64
    // b = 0.2 + 0.8*(0.6*0.25 + 0.3*0.25 + 0.8*0.5) = 0.70
    // (legacy identity at the same point would be 0.68 / 0.44 / 0.84).
    // Voxel for [0.2, -0.4, 0.6] in the size-4 grid over [-1, 1]:
    // vx = floor((0.2+1)*2) = 2, vy = floor((-0.4+1)*2) = 1,
    // vz = floor((0.6+1)*2) = 3.
    const o = (3 * 16 + 1 * 4 + 2) * 3;
    expect(grid.avgRGB[o]).toBeCloseTo(0.76, 6);
    expect(grid.avgRGB[o + 1]).toBeCloseTo(0.64, 6);
    expect(grid.avgRGB[o + 2]).toBeCloseTo(0.7, 6);
  });

  it("leaves the orbit (and thus density) byte-identical across color modes", () => {
    // Coloring must never consume rng: the same seed has to trace the same
    // attractor regardless of how it is painted.
    const transforms = sierpinskiTetrahedron();
    const palette = transformColors(transforms.length);
    const run = (mode: "transform" | "height"): Float32Array => {
      const grid = createVoxelGrid(8, unitishBounds(2));
      accumulateVoxels(
        prepareChaosGame(transforms),
        grid,
        1000,
        mulberry32(42),
        palette,
        mode,
      );
      return grid.density;
    };
    expect(run("height")).toEqual(run("transform"));
  });
});

describe("accumulateVoxels color contrast", () => {
  it("reshapes height-mode colors without changing density at all", () => {
    const prepared = prepareChaosGame(fixedPointSystem([0, 0, 0]));
    const palette = transformColors(1);

    const linear = createVoxelGrid(4, unitishBounds(1));
    accumulateVoxels(prepared, linear, 10, mulberry32(1), palette, "height");

    const contrasty = createVoxelGrid(4, unitishBounds(1));
    accumulateVoxels(
      prepared,
      contrasty,
      10,
      mulberry32(1),
      palette,
      "height",
      undefined,
      2,
    );

    // Gamma repaints, but must never touch which voxels were hit.
    expect(contrasty.density).toEqual(linear.density);
    expect(contrasty.avgRGB).not.toEqual(linear.avgRGB);
  });

  it("reshapes position-mode colors without changing density at all", () => {
    const prepared = prepareChaosGame(fixedPointSystem([0.5, 0, 0]));
    const palette = transformColors(1);

    const linear = createVoxelGrid(4, unitishBounds(1));
    accumulateVoxels(prepared, linear, 10, mulberry32(1), palette, "position");

    const contrasty = createVoxelGrid(4, unitishBounds(1));
    accumulateVoxels(
      prepared,
      contrasty,
      10,
      mulberry32(1),
      palette,
      "position",
      undefined,
      2,
    );

    expect(contrasty.density).toEqual(linear.density);
    expect(contrasty.avgRGB).not.toEqual(linear.avgRGB);
  });
});

describe("accumulateVoxels rampPalette", () => {
  it("colors by a custom ramp palette instead of the built-in height ramp", () => {
    const blackToWhite: CustomPalette = {
      stops: [
        [0, 0, 0],
        [1, 1, 1],
      ],
    };

    const builtIn = createVoxelGrid(4, unitishBounds(1));
    accumulateVoxels(
      prepareChaosGame(fixedPointSystem([0, 0, 0])),
      builtIn,
      10,
      mulberry32(1),
      transformColors(1),
      "height",
    );

    const palette = createVoxelGrid(4, unitishBounds(1));
    accumulateVoxels(
      prepareChaosGame(fixedPointSystem([0, 0, 0])),
      palette,
      10,
      mulberry32(1),
      transformColors(1),
      "height",
      undefined,
      1,
      blackToWhite,
    );

    // Same voxel/index math as the built-in-ramp test above (y = 0 in a
    // [-1, 1] color range: t = 0.5 → LUT index (0.5*255+0.5)|0) — only the
    // ramp LUT's source palette differs.
    const lut = buildColorModeLUT("height", 1, blackToWhite);
    const li = ((0.5 * 255 + 0.5) | 0) * 3;
    const o = (2 * 16 + 2 * 4 + 2) * 3;
    expect(palette.avgRGB[o]).toBeCloseTo(lut[li], 6);
    expect(palette.avgRGB[o + 1]).toBeCloseTo(lut[li + 1], 6);
    expect(palette.avgRGB[o + 2]).toBeCloseTo(lut[li + 2], 6);
    // And it must actually differ from the built-in HSL ramp's color at the
    // same voxel, proving the palette path — not the legacy ramp — ran.
    expect(Array.from(palette.avgRGB)).not.toEqual(Array.from(builtIn.avgRGB));
  });
});

describe("accumulateVoxels progressive accumulation", () => {
  it("produces the identical grid whether run as one call or resumed across chunks", () => {
    const transforms = sierpinskiTetrahedron();
    const palette = transformColors(transforms.length);
    const bounds = unitishBounds(2);

    const oneShot = createVoxelGrid(8, bounds);
    accumulateVoxels(
      prepareChaosGame(transforms),
      oneShot,
      500,
      mulberry32(42),
      palette,
    );

    const chunked = createVoxelGrid(8, bounds);
    const rng = mulberry32(42);
    const prepared = prepareChaosGame(transforms);
    accumulateVoxels(prepared, chunked, 200, rng, palette);
    accumulateVoxels(prepared, chunked, 300, rng, palette);

    expect(chunked.density).toEqual(oneShot.density);
    expect(chunked.avgRGB).toEqual(oneShot.avgRGB);
    expect(chunked.maxDensity).toBe(oneShot.maxDensity);
    expect(chunked.orbit).toEqual(oneShot.orbit);
  });
});

describe("accumulateVoxels vs. stepOrbit/plotPoint (correctness oracle)", () => {
  it("matches a reference loop built directly from stepOrbit/plotPoint, iteration for iteration", () => {
    // The reference is the tested public stepping API driven by hand,
    // bucketed by the same formula. If accumulateVoxels' inlined copy of
    // stepOrbit/plotPoint ever drifts (a changed escape rule, a reordered
    // rng draw), the two grids diverge and this fails. Variations + a final
    // transform are included so every rng-consuming path is exercised.
    const transforms: Transform[] = sierpinskiTetrahedron().map((t, i) =>
      i === 0
        ? { ...t, variations: [{ type: "sinusoidal" as const, weight: 0.7 }] }
        : t,
    );
    const finalTransform: Transform = {
      id: 0,
      position: [0.1, 0, 0],
      rotation: [0, 0.3, 0],
      scale: [1, 1, 1],
    };
    const palette = transformColors(transforms.length);
    const bounds = unitishBounds(2);
    const size = 8;
    const iterations = 2000;

    const actual = createVoxelGrid(size, bounds);
    accumulateVoxels(
      prepareChaosGame(transforms, finalTransform),
      actual,
      iterations,
      mulberry32(99),
      palette,
    );

    const prepared = prepareChaosGame(transforms, finalTransform);
    const rng = mulberry32(99);
    const expected = createVoxelGrid(size, bounds);
    let x = rng() - 0.5;
    let y = rng() - 0.5;
    let z = rng() - 0.5;
    for (let i = 0; i < 100; i++) {
      const s = stepOrbit(prepared, x, y, z, rng);
      x = s.x;
      y = s.y;
      z = s.z;
    }
    const invCell = size / (bounds.max[0] - bounds.min[0]);
    for (let n = 0; n < iterations; n++) {
      const s = stepOrbit(prepared, x, y, z, rng);
      x = s.x;
      y = s.y;
      z = s.z;
      const [px, py, pz] = plotPoint(prepared, x, y, z, rng);
      const vx = Math.floor((px - bounds.min[0]) * invCell);
      const vy = Math.floor((py - bounds.min[1]) * invCell);
      const vz = Math.floor((pz - bounds.min[2]) * invCell);
      if (vx < 0 || vx >= size || vy < 0 || vy >= size) continue;
      if (vz < 0 || vz >= size) continue;
      const bucket = vz * size * size + vy * size + vx;
      const d = expected.density[bucket] + 1;
      expected.density[bucket] = d;
      if (d > expected.maxDensity) expected.maxDensity = d;
      const rgb = palette[s.index];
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
  });

  it("matches a reference loop that tracks the color coordinate the same way (colorLUT)", () => {
    // The colorLUT counterpart to the oracle above: the color coordinate `c`
    // rides the orbit (init 0.5, blended halfway toward the picked
    // transform's slot each step) and indexes the gradient. Because updating
    // `c` consumes no rng, the orbit — and thus `density` — is byte-identical
    // to the no-colorLUT path; only avgRGB differs, and this pins it to the
    // same rule the inlined loop uses.
    const transforms: Transform[] = sierpinskiTetrahedron().map((t, i) =>
      i === 0
        ? { ...t, variations: [{ type: "sinusoidal" as const, weight: 0.7 }] }
        : t,
    );
    const finalTransform: Transform = {
      id: 0,
      position: [0.1, 0, 0],
      rotation: [0, 0.3, 0],
      scale: [1, 1, 1],
    };
    const palette = transformColors(transforms.length);
    const colorLUT = buildPaletteLUT("spectrum");
    if (!colorLUT) throw new Error("spectrum should have a LUT");
    const bounds = unitishBounds(2);
    const size = 8;
    const iterations = 2000;
    const n = transforms.length;

    const prepared = prepareChaosGame(transforms, finalTransform);
    const actual = createVoxelGrid(size, bounds);
    accumulateVoxels(
      prepared,
      actual,
      iterations,
      mulberry32(99),
      palette,
      "transform",
      colorLUT,
    );

    const rng = mulberry32(99);
    const expected = createVoxelGrid(size, bounds);
    let x = rng() - 0.5;
    let y = rng() - 0.5;
    let z = rng() - 0.5;
    for (let i = 0; i < 100; i++) {
      const s = stepOrbit(prepared, x, y, z, rng);
      x = s.x;
      y = s.y;
      z = s.z;
    }
    const invCell = size / (bounds.max[0] - bounds.min[0]);
    let c = 0.5;
    for (let n2 = 0; n2 < iterations; n2++) {
      const s = stepOrbit(prepared, x, y, z, rng);
      x = s.x;
      y = s.y;
      z = s.z;
      const slot = n > 1 ? s.index / (n - 1) : 0.5;
      c = (c + slot) / 2;
      const [px, py, pz] = plotPoint(prepared, x, y, z, rng);
      const vx = Math.floor((px - bounds.min[0]) * invCell);
      const vy = Math.floor((py - bounds.min[1]) * invCell);
      const vz = Math.floor((pz - bounds.min[2]) * invCell);
      if (vx < 0 || vx >= size || vy < 0 || vy >= size) continue;
      if (vz < 0 || vz >= size) continue;
      const bucket = vz * size * size + vy * size + vx;
      const d = expected.density[bucket] + 1;
      expected.density[bucket] = d;
      if (d > expected.maxDensity) expected.maxDensity = d;
      const li = Math.min(255, (c * 256) | 0) * 3;
      const o = bucket * 3;
      const inv = 1 / d;
      expected.avgRGB[o] += (colorLUT[li] - expected.avgRGB[o]) * inv;
      expected.avgRGB[o + 1] +=
        (colorLUT[li + 1] - expected.avgRGB[o + 1]) * inv;
      expected.avgRGB[o + 2] +=
        (colorLUT[li + 2] - expected.avgRGB[o + 2]) * inv;
    }
    expected.orbit = [x, y, z];
    expected.orbitColor = c;

    expect(actual.density).toEqual(expected.density);
    expect(actual.avgRGB).toEqual(expected.avgRGB);
    expect(actual.maxDensity).toBe(expected.maxDensity);
    expect(actual.orbit).toEqual(expected.orbit);
    expect(actual.orbitColor).toBe(expected.orbitColor);
  });

  it("matches the same oracle when the prepared system has rotated copies", () => {
    // Same shape as the plain oracle above, but `prepared` is built with
    // symmetry: stepOrbit already rotates a picked slot's full affine +
    // variation output (see chaos-game.test.ts), so if accumulateVoxels'
    // hand-inlined loop ever drifts from that — including its post-rotation
    // and BASE-index handling for "By Transform" coloring — this is what
    // catches it.
    const transforms: Transform[] = sierpinskiTetrahedron().map((t, i) =>
      i === 0
        ? { ...t, variations: [{ type: "sinusoidal" as const, weight: 0.7 }] }
        : t,
    );
    const finalTransform: Transform = {
      id: 0,
      position: [0.1, 0, 0],
      rotation: [0, 0.3, 0],
      scale: [1, 1, 1],
    };
    const symmetry = { order: 4 as const, plane: "xz" as const };
    const palette = transformColors(transforms.length);
    const bounds = unitishBounds(3);
    const size = 8;
    const iterations = 2000;

    const prepared = prepareChaosGame(transforms, finalTransform, symmetry);
    const actual = createVoxelGrid(size, bounds);
    accumulateVoxels(prepared, actual, iterations, mulberry32(99), palette);

    const rng = mulberry32(99);
    const expected = createVoxelGrid(size, bounds);
    let x = rng() - 0.5;
    let y = rng() - 0.5;
    let z = rng() - 0.5;
    for (let i = 0; i < 100; i++) {
      const s = stepOrbit(prepared, x, y, z, rng);
      x = s.x;
      y = s.y;
      z = s.z;
    }
    const invCell = size / (bounds.max[0] - bounds.min[0]);
    for (let n = 0; n < iterations; n++) {
      const s = stepOrbit(prepared, x, y, z, rng);
      x = s.x;
      y = s.y;
      z = s.z;
      const [px, py, pz] = plotPoint(prepared, x, y, z, rng);
      const vx = Math.floor((px - bounds.min[0]) * invCell);
      const vy = Math.floor((py - bounds.min[1]) * invCell);
      const vz = Math.floor((pz - bounds.min[2]) * invCell);
      if (vx < 0 || vx >= size || vy < 0 || vy >= size) continue;
      if (vz < 0 || vz >= size) continue;
      const bucket = vz * size * size + vy * size + vx;
      const d = expected.density[bucket] + 1;
      expected.density[bucket] = d;
      if (d > expected.maxDensity) expected.maxDensity = d;
      // s.index is already the BASE map (see chaos-game-orbit.ts's stepOrbit), so
      // this indexes `palette` (sized to transforms.length) exactly like the
      // no-symmetry oracle above.
      const rgb = palette[s.index];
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
  });

  it("matches the structural-coloring (colorLUT) oracle when the prepared system has rotated copies", () => {
    const transforms: Transform[] = sierpinskiTetrahedron().map((t, i) =>
      i === 0
        ? { ...t, variations: [{ type: "sinusoidal" as const, weight: 0.7 }] }
        : t,
    );
    const finalTransform: Transform = {
      id: 0,
      position: [0.1, 0, 0],
      rotation: [0, 0.3, 0],
      scale: [1, 1, 1],
    };
    const symmetry = { order: 4 as const, plane: "xz" as const };
    const palette = transformColors(transforms.length);
    const colorLUT = buildPaletteLUT("ember");
    if (!colorLUT) throw new Error("ember should have a LUT");
    const bounds = unitishBounds(3);
    const size = 8;
    const iterations = 2000;
    // BASE count — colorDenom keys on this, not the expanded slot count (see
    // voxel.ts's accumulateVoxels), so every rotated copy of a base map
    // repeats that map's gradient slot instead of smearing across copies.
    const n = transforms.length;

    const prepared = prepareChaosGame(transforms, finalTransform, symmetry);
    const actual = createVoxelGrid(size, bounds);
    accumulateVoxels(
      prepared,
      actual,
      iterations,
      mulberry32(99),
      palette,
      "transform",
      colorLUT,
    );

    const rng = mulberry32(99);
    const expected = createVoxelGrid(size, bounds);
    let x = rng() - 0.5;
    let y = rng() - 0.5;
    let z = rng() - 0.5;
    for (let i = 0; i < 100; i++) {
      const s = stepOrbit(prepared, x, y, z, rng);
      x = s.x;
      y = s.y;
      z = s.z;
    }
    const invCell = size / (bounds.max[0] - bounds.min[0]);
    let c = 0.5;
    for (let n2 = 0; n2 < iterations; n2++) {
      const s = stepOrbit(prepared, x, y, z, rng);
      x = s.x;
      y = s.y;
      z = s.z;
      const slot = n > 1 ? s.index / (n - 1) : 0.5;
      c = (c + slot) / 2;
      const [px, py, pz] = plotPoint(prepared, x, y, z, rng);
      const vx = Math.floor((px - bounds.min[0]) * invCell);
      const vy = Math.floor((py - bounds.min[1]) * invCell);
      const vz = Math.floor((pz - bounds.min[2]) * invCell);
      if (vx < 0 || vx >= size || vy < 0 || vy >= size) continue;
      if (vz < 0 || vz >= size) continue;
      const bucket = vz * size * size + vy * size + vx;
      const d = expected.density[bucket] + 1;
      expected.density[bucket] = d;
      if (d > expected.maxDensity) expected.maxDensity = d;
      const li = Math.min(255, (c * 256) | 0) * 3;
      const o = bucket * 3;
      const inv = 1 / d;
      expected.avgRGB[o] += (colorLUT[li] - expected.avgRGB[o]) * inv;
      expected.avgRGB[o + 1] +=
        (colorLUT[li + 1] - expected.avgRGB[o + 1]) * inv;
      expected.avgRGB[o + 2] +=
        (colorLUT[li + 2] - expected.avgRGB[o + 2]) * inv;
    }
    expected.orbit = [x, y, z];
    expected.orbitColor = c;

    expect(actual.density).toEqual(expected.density);
    expect(actual.avgRGB).toEqual(expected.avgRGB);
    expect(actual.maxDensity).toBe(expected.maxDensity);
    expect(actual.orbit).toEqual(expected.orbit);
    expect(actual.orbitColor).toBe(expected.orbitColor);
  });

  it("produces a differently-shaped grid than the same seed without symmetry", () => {
    const transforms = sierpinskiTetrahedron();
    const palette = transformColors(transforms.length);
    const bounds = unitishBounds(3);
    const size = 8;
    const iterations = 2000;

    const withoutSymmetry = accumulateVoxels(
      prepareChaosGame(transforms),
      createVoxelGrid(size, bounds),
      iterations,
      mulberry32(1),
      palette,
    );
    const withSymmetry = accumulateVoxels(
      prepareChaosGame(transforms, null, { order: 5, plane: "yz" }),
      createVoxelGrid(size, bounds),
      iterations,
      mulberry32(1),
      palette,
    );

    expect(Array.from(withSymmetry.density)).not.toEqual(
      Array.from(withoutSymmetry.density),
    );
  });
});

describe("accumulateVoxels escape-reseed", () => {
  it("reseeds every iteration when the map always lands past ESCAPE_LIMIT, keeping the grid finite and populated", () => {
    // Every oracle above is built from a contracting system that never
    // escapes, so none of them walks voxel.ts's inlined reseed branch
    // (vx/vy/vz redrawn from rng()). This map always lands at
    // (2 * ESCAPE_LIMIT) on every axis — comfortably past the limit
    // regardless of the current orbit point (scale 0 zeroes out the input)
    // — so EVERY iteration of the hot loop, not just an occasional one,
    // walks that branch.
    const escapedCoord = ESCAPE_LIMIT * 2;
    const prepared = prepareChaosGame(
      fixedPointSystem([escapedCoord, escapedCoord, escapedCoord]),
    );
    const grid = createVoxelGrid(4, unitishBounds(1));
    const palette = transformColors(1);

    const result = accumulateVoxels(prepared, grid, 30, mulberry32(1), palette);

    // Every reseed redraws x/y/z in [-0.5, 0.5) — comfortably inside the
    // [-1, 1] grid bounds — so a working guard leaves a populated, finite
    // grid; a deleted guard leaves the point stuck outside ESCAPE_LIMIT
    // forever, permanently outside the grid, and every voxel at zero.
    expect(Array.from(result.density).some((d) => d > 0)).toBe(true);
    expect(Array.from(result.density).every(Number.isFinite)).toBe(true);
    expect(Array.from(result.avgRGB).every(Number.isFinite)).toBe(true);
  });
});

describe("accumulateVoxels structural coloring (colorLUT)", () => {
  it("threads the color coordinate across chunks (progressive == single-shot)", () => {
    const transforms = sierpinskiTetrahedron();
    const palette = transformColors(transforms.length);
    const colorLUT = buildPaletteLUT("lagoon");
    if (!colorLUT) throw new Error("lagoon should have a LUT");
    const bounds = unitishBounds(2);
    const size = 8;

    const chunkedRng = mulberry32(11);
    const prepared = prepareChaosGame(transforms);
    const chunked = createVoxelGrid(size, bounds);
    accumulateVoxels(
      prepared,
      chunked,
      400,
      chunkedRng,
      palette,
      "transform",
      colorLUT,
    );
    accumulateVoxels(
      prepared,
      chunked,
      600,
      chunkedRng,
      palette,
      "transform",
      colorLUT,
    );

    const singleShot = createVoxelGrid(size, bounds);
    accumulateVoxels(
      prepareChaosGame(transforms),
      singleShot,
      1000,
      mulberry32(11),
      palette,
      "transform",
      colorLUT,
    );

    expect(chunked.avgRGB).toEqual(singleShot.avgRGB);
    expect(chunked.orbitColor).toBe(singleShot.orbitColor);
  });

  it("colors by the gradient instead of colorMode, without changing the orbit", () => {
    const transforms = sierpinskiTetrahedron();
    const bounds = unitishBounds(2);
    const size = 8;

    const legacy = createVoxelGrid(size, bounds);
    accumulateVoxels(
      prepareChaosGame(transforms),
      legacy,
      1000,
      mulberry32(3),
      transformColors(transforms.length),
      "height",
    );
    // The no-colorLUT path never touches the color coordinate.
    expect(legacy.orbitColor).toBe(0.5);

    const colorLUT = buildPaletteLUT("aurora");
    if (!colorLUT) throw new Error("aurora should have a LUT");
    const colored = createVoxelGrid(size, bounds);
    accumulateVoxels(
      prepareChaosGame(transforms),
      colored,
      1000,
      mulberry32(3),
      transformColors(transforms.length),
      "height",
      colorLUT,
    );

    expect(colored.orbitColor).not.toBe(0.5);
    // Same seed, same orbit → identical density whether or not a LUT is
    // supplied, regardless of colorMode.
    expect(colored.density).toEqual(legacy.density);
    // ...but the accumulated colors differ (gradient vs colorMode ramp).
    expect(colored.avgRGB).not.toEqual(legacy.avgRGB);
  });
});

describe("accumulateVoxels structural coloring: per-transform colorIndex/colorSpeed", () => {
  it("pins an all-absent accumulation exactly identical to the same system with every derived default authored explicitly", () => {
    const base = sierpinskiTetrahedron();
    const n = base.length;
    const withDefaultsAuthored = base.map((t, i) => ({
      ...t,
      colorIndex: derivedColorIndex(i, n),
      colorSpeed: DEFAULT_COLOR_SPEED,
    }));
    const palette = transformColors(n);
    const colorLUT = buildPaletteLUT("spectrum");
    if (!colorLUT) throw new Error("spectrum should have a LUT");
    const bounds = unitishBounds(2);
    const size = 8;
    const iterations = 3000;

    const absent = accumulateVoxels(
      prepareChaosGame(base),
      createVoxelGrid(size, bounds),
      iterations,
      mulberry32(17),
      palette,
      "transform",
      colorLUT,
    );
    const explicit = accumulateVoxels(
      prepareChaosGame(withDefaultsAuthored),
      createVoxelGrid(size, bounds),
      iterations,
      mulberry32(17),
      palette,
      "transform",
      colorLUT,
    );

    expect(explicit.density).toEqual(absent.density);
    expect(explicit.avgRGB).toEqual(absent.avgRGB);
    expect(explicit.maxDensity).toBe(absent.maxDensity);
    expect(explicit.orbitColor).toBe(absent.orbitColor);
  });

  it("authored colorIndex/colorSpeed never perturb the orbit: density and maxDensity match a derived render, same seed", () => {
    const base = sierpinskiTetrahedron();
    const colored = base.map((t, i) => ({
      ...t,
      colorIndex: (i + 1) / (base.length + 1),
      colorSpeed: 0.15,
    }));
    const palette = transformColors(base.length);
    const colorLUT = buildPaletteLUT("spectrum");
    if (!colorLUT) throw new Error("spectrum should have a LUT");
    const bounds = unitishBounds(2);
    const size = 8;
    const iterations = 3000;

    const plain = accumulateVoxels(
      prepareChaosGame(base),
      createVoxelGrid(size, bounds),
      iterations,
      mulberry32(9),
      palette,
      "transform",
      colorLUT,
    );
    const withColors = accumulateVoxels(
      prepareChaosGame(colored),
      createVoxelGrid(size, bounds),
      iterations,
      mulberry32(9),
      palette,
      "transform",
      colorLUT,
    );

    expect(withColors.density).toEqual(plain.density);
    expect(withColors.maxDensity).toBe(plain.maxDensity);
  });

  it("authored colorIndex genuinely changes the accumulated colors vs. the derived default", () => {
    const base = sierpinskiTetrahedron();
    const palette = transformColors(base.length);
    const colorLUT = buildPaletteLUT("spectrum");
    if (!colorLUT) throw new Error("spectrum should have a LUT");
    const bounds = unitishBounds(2);
    const size = 8;
    const iterations = 3000;

    const derived = accumulateVoxels(
      prepareChaosGame(base),
      createVoxelGrid(size, bounds),
      iterations,
      mulberry32(9),
      palette,
      "transform",
      colorLUT,
    );
    const authored = base.map((t, i) => ({
      ...t,
      colorIndex: (i + 1) / (base.length + 1),
    }));
    const withAuthored = accumulateVoxels(
      prepareChaosGame(authored),
      createVoxelGrid(size, bounds),
      iterations,
      mulberry32(9),
      palette,
      "transform",
      colorLUT,
    );

    expect(withAuthored.avgRGB).not.toEqual(derived.avgRGB);
  });
});

describe("voxelTextureData", () => {
  it("packs an empty grid to all-transparent zeros", () => {
    const grid = createVoxelGrid(2, unitishBounds(1));
    const data = voxelTextureData(grid);
    expect(data).toHaveLength(32);
    expect(Array.from(data).every((b) => b === 0)).toBe(true);
  });

  it("packs the hottest voxel to alpha 255 and scales others by log-density", () => {
    const grid = createVoxelGrid(2, unitishBounds(1));
    grid.density[0] = 1;
    grid.density[1] = 9;
    grid.maxDensity = 9;

    const data = voxelTextureData(grid);

    expect(data[3]).toBe(Math.round((Math.log1p(1) / Math.log1p(9)) * 255));
    expect(data[7]).toBe(255);
    // Untouched voxels stay fully transparent.
    expect(data[11]).toBe(0);
    expect(data[15]).toBe(0);
  });

  it("packs a voxel's running-mean color into its RGB bytes", () => {
    const grid = createVoxelGrid(1, unitishBounds(1));
    grid.density[0] = 3;
    grid.maxDensity = 3;
    grid.avgRGB.set([0.5, 0.25, 1]);

    const data = voxelTextureData(grid);

    expect(Array.from(data)).toEqual([128, 64, 255, 255]);
  });
});

describe("accumulateVoxels graph-directed selection (chaos rows)", () => {
  // Weighted, occasionally-escaping chi fixture — flame.test.ts's chi
  // fixture verbatim, so the two mirrors are pinned against the same
  // hardest case (escape re-fuse + scheduled re-fuse + row-directed picks).
  function chiVoxelSystem(): Transform[] {
    return [
      {
        id: 0,
        position: [0.5, 0.5, 0.5],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0.5],
        weight: 2,
        chaos: [1, 0.25, 1.5],
      },
      {
        id: 1,
        position: [-0.5, -0.5, -0.5],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0.5],
        chaos: [2, 1, 1],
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
  }

  it("matches a stepOrbit/plotPoint reference under chi — weighted, kaleidoscope order 2, escapes, a sub-orbit boundary", () => {
    const transforms = chiVoxelSystem();
    const symmetry = { order: 2, plane: "xz" as const };
    const palette = transformColors(transforms.length);
    const bounds = unitishBounds(3);
    const size = 8;
    const iterations = 6000;

    const actual = createVoxelGrid(size, bounds);
    accumulateVoxels(
      prepareChaosGame(transforms, null, symmetry),
      actual,
      iterations,
      mulberry32(42),
      palette,
    );

    const prepared = prepareChaosGame(transforms, null, symmetry);
    const rng = mulberry32(42);
    const expected = createVoxelGrid(size, bounds);
    let x = rng() - 0.5;
    let y = rng() - 0.5;
    let z = rng() - 0.5;
    let prevBase = -1;
    for (let i = 0; i < WARMUP_ITERATIONS; i++) {
      const s = stepOrbit(prepared, x, y, z, rng, rng, prevBase);
      x = s.x;
      y = s.y;
      z = s.z;
      prevBase = s.escaped ? -1 : s.index;
    }
    let chaosLeft = CHAOS_SUB_ORBIT_POINTS;
    const invCell = size / (bounds.max[0] - bounds.min[0]);
    for (let n = 0; n < iterations; n++) {
      if (chaosLeft <= 0) {
        x = rng() - 0.5;
        y = rng() - 0.5;
        z = rng() - 0.5;
        prevBase = -1;
        for (let k = 0; k < WARMUP_ITERATIONS; k++) {
          const s = stepOrbit(prepared, x, y, z, rng, rng, prevBase);
          x = s.x;
          y = s.y;
          z = s.z;
          prevBase = s.escaped ? -1 : s.index;
        }
        chaosLeft = CHAOS_SUB_ORBIT_POINTS;
      }
      chaosLeft--;
      const s = stepOrbit(prepared, x, y, z, rng, rng, prevBase);
      x = s.x;
      y = s.y;
      z = s.z;
      prevBase = s.escaped ? -1 : s.index;
      const [px, py, pz] = plotPoint(prepared, x, y, z, rng);
      const vx = Math.floor((px - bounds.min[0]) * invCell);
      const vy = Math.floor((py - bounds.min[1]) * invCell);
      const vz = Math.floor((pz - bounds.min[2]) * invCell);
      if (vx < 0 || vx >= size || vy < 0 || vy >= size) continue;
      if (vz < 0 || vz >= size) continue;
      const bucket = vz * size * size + vy * size + vx;
      const d = expected.density[bucket] + 1;
      expected.density[bucket] = d;
      if (d > expected.maxDensity) expected.maxDensity = d;
      const rgb = palette[s.index];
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
    expect(actual.orbitPrevBase).toBe(prevBase);
    expect(actual.orbitChaosLeft).toBe(chaosLeft);
  });

  it("accumulates independently of chunk boundaries — the re-fuse counter rides the grid", () => {
    // flame.test.ts's chunk-independence pin, on the voxel mirror: a
    // 4000 + 5000 split puts the first re-fuse (4096) inside the second
    // chunk, so worker-local chi state would diverge from one 9000 call.
    const transforms = chiVoxelSystem();
    const palette = transformColors(transforms.length);
    const bounds = unitishBounds(3);
    const size = 8;

    const chunkedRng = mulberry32(7);
    const chunked = createVoxelGrid(size, bounds);
    accumulateVoxels(
      prepareChaosGame(transforms),
      chunked,
      4000,
      chunkedRng,
      palette,
    );
    accumulateVoxels(
      prepareChaosGame(transforms),
      chunked,
      5000,
      chunkedRng,
      palette,
    );

    const single = createVoxelGrid(size, bounds);
    accumulateVoxels(
      prepareChaosGame(transforms),
      single,
      9000,
      mulberry32(7),
      palette,
    );

    expect(chunked.density).toEqual(single.density);
    expect(chunked.avgRGB).toEqual(single.avgRGB);
    expect(chunked.orbit).toEqual(single.orbit);
    expect(chunked.orbitPrevBase).toBe(single.orbitPrevBase);
    expect(chunked.orbitChaosLeft).toBe(single.orbitChaosLeft);
  });

  it("computeVoxelBounds' pilot re-fuses too, so a block-diagonal system's grid covers BOTH blocks", () => {
    // Without the pilot's sub-orbit re-fuse, one orbit stays in whichever
    // block its entry pick landed in and the grid hugs that block alone —
    // cropping the other system out of the solid render entirely. The
    // shipped isolated preset seats the fern around x = -1.2 and the sponge
    // around x = +1.2, so covering both means the color extents span well
    // past the origin on each side.
    const bounds = computeVoxelBounds(
      prepareChaosGame(fernSpongeIsolated()),
      mulberry32(5),
    );
    expect(bounds.color.minX).toBeLessThan(-0.8);
    expect(bounds.color.maxX).toBeGreaterThan(0.8);
  });
});

describe("accumulateVoxels scheduled-hybrid post-word (correctness oracle)", () => {
  it("matches the stepOrbit/plotPoint reference when the prepared system carries a schedule", () => {
    // The top oracle with a live post-word: plotPoint's schedule stage is
    // pinned in chaos-game.test.ts, so equality FORCES accumulateVoxels'
    // hand-inlined copy — draws, post-word -> lens order, and the
    // adopt-only-if-finite rule. A lens rides along so the inlined section
    // exercises both stages in one run.
    const transforms = sierpinskiTetrahedron();
    const finalTransform: Transform = {
      id: 0,
      position: [0.1, 0, 0],
      rotation: [0, 0.3, 0],
      scale: [1, 1, 1],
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
    const palette = transformColors(transforms.length);
    const bounds = unitishBounds(2);
    const size = 8;
    const iterations = 2000;

    const actual = createVoxelGrid(size, bounds);
    accumulateVoxels(
      prepareChaosGame(
        transforms,
        finalTransform,
        { order: 1, plane: "xz" },
        schedule,
      ),
      actual,
      iterations,
      mulberry32(99),
      palette,
    );

    const prepared = prepareChaosGame(
      transforms,
      finalTransform,
      { order: 1, plane: "xz" },
      schedule,
    );
    const rng = mulberry32(99);
    const expected = createVoxelGrid(size, bounds);
    let x = rng() - 0.5;
    let y = rng() - 0.5;
    let z = rng() - 0.5;
    for (let i = 0; i < 100; i++) {
      const s = stepOrbit(prepared, x, y, z, rng);
      x = s.x;
      y = s.y;
      z = s.z;
    }
    const invCell = size / (bounds.max[0] - bounds.min[0]);
    for (let n = 0; n < iterations; n++) {
      const s = stepOrbit(prepared, x, y, z, rng);
      x = s.x;
      y = s.y;
      z = s.z;
      const [px, py, pz] = plotPoint(prepared, x, y, z, rng);
      const vx = Math.floor((px - bounds.min[0]) * invCell);
      const vy = Math.floor((py - bounds.min[1]) * invCell);
      const vz = Math.floor((pz - bounds.min[2]) * invCell);
      if (vx < 0 || vx >= size || vy < 0 || vy >= size) continue;
      if (vz < 0 || vz >= size) continue;
      const bucket = vz * size * size + vy * size + vx;
      const d = expected.density[bucket] + 1;
      expected.density[bucket] = d;
      if (d > expected.maxDensity) expected.maxDensity = d;
      const rgb = palette[s.index];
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
  });
});

describe("accumulateVoxels shape emitters (correctness oracle)", () => {
  it("matches the stepOrbit/plotPoint oracle with a gear emitter forced through the inlined loop", () => {
    // The top oracle with a condensation system (see chaos-game.test.ts for
    // the emitter branch's own semantics pins): a variation rides the
    // emitter map on purpose — the inlined loop must NOT run it on emitter
    // steps — and the deposit count asserts the path genuinely fired.
    const transforms: Transform[] = [
      ...sierpinskiTetrahedron(),
      {
        id: 4,
        position: [0, 0.1, 0],
        rotation: [0.8, 0, 0.3],
        scale: [0.45, 0.45, 0.45],
        weight: 1.5,
        variations: [{ type: "swirl", weight: 0.8 }],
        emitter: GEAR_SHAPE,
      },
    ];
    const palette = transformColors(transforms.length);
    const bounds = unitishBounds(2);
    const size = 8;
    const iterations = 3000;

    const actual = createVoxelGrid(size, bounds);
    accumulateVoxels(
      prepareChaosGame(transforms),
      actual,
      iterations,
      mulberry32(77),
      palette,
    );

    const prepared = prepareChaosGame(transforms);
    const rng = mulberry32(77);
    const expected = createVoxelGrid(size, bounds);
    let x = rng() - 0.5;
    let y = rng() - 0.5;
    let z = rng() - 0.5;
    for (let i = 0; i < WARMUP_ITERATIONS; i++) {
      const s = stepOrbit(prepared, x, y, z, rng);
      x = s.x;
      y = s.y;
      z = s.z;
    }
    const invCell = size / (bounds.max[0] - bounds.min[0]);
    let emitterSteps = 0;
    for (let n = 0; n < iterations; n++) {
      const s = stepOrbit(prepared, x, y, z, rng);
      if (s.index === 4) emitterSteps++;
      x = s.x;
      y = s.y;
      z = s.z;
      const [px, py, pz] = plotPoint(prepared, x, y, z, rng);
      const vx = Math.floor((px - bounds.min[0]) * invCell);
      const vy = Math.floor((py - bounds.min[1]) * invCell);
      const vz = Math.floor((pz - bounds.min[2]) * invCell);
      if (vx < 0 || vx >= size || vy < 0 || vy >= size) continue;
      if (vz < 0 || vz >= size) continue;
      const bucket = vz * size * size + vy * size + vx;
      const d = expected.density[bucket] + 1;
      expected.density[bucket] = d;
      if (d > expected.maxDensity) expected.maxDensity = d;
      const rgb = palette[s.index];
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
    expect(emitterSteps).toBeGreaterThan(iterations / 8);
  });
});

describe("computeVoxelBounds with a shape emitter", () => {
  it("sizes the grid to cover the emitted geometry, not just the plain attractor", () => {
    // The emitter parks a far-off sphere: without emitter awareness the
    // pilot would size the cube to the near-origin contraction alone and
    // the solid render would crop every stamp out. The pilot goes through
    // the real stepOrbit, so this pins that route end to end.
    const spec: ShapeSpec = {
      parts: [{ primitive: { kind: "sphere", radius: 0.4 }, combine: "union" }],
    };
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0.1, 0.1, 0.1],
        rotation: [0, 0, 0],
        scale: [0.4, 0.4, 0.4],
      },
      {
        id: 1,
        position: [3, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        emitter: spec,
      },
    ];
    const withEmitter = computeVoxelBounds(
      prepareChaosGame(transforms),
      mulberry32(5),
    );
    // The emitted stamps live around x = 3 (±0.4 plus contraction images);
    // the grid must reach them.
    expect(withEmitter.max[0]).toBeGreaterThan(3);

    const plain = computeVoxelBounds(
      prepareChaosGame(transforms.slice(0, 1)),
      mulberry32(5),
    );
    expect(plain.max[0]).toBeLessThan(1);
  });
});

describe("accumulateVoxels final-lens recolor", () => {
  function render(color: Partial<Transform>) {
    const transforms = sierpinskiTetrahedron();
    const colorLUT = buildPaletteLUT("spectrum");
    if (!colorLUT) throw new Error("spectrum should have a LUT");
    const final: Transform = {
      id: 0,
      position: [0.1, 0, 0],
      rotation: [0, 0.3, 0],
      scale: [0.9, 0.9, 0.9],
      ...color,
    };
    const grid = createVoxelGrid(8, unitishBounds(2));
    accumulateVoxels(
      prepareChaosGame(transforms, final),
      grid,
      2000,
      mulberry32(7),
      transformColors(transforms.length),
      "transform",
      colorLUT,
    );
    return { grid, colorLUT };
  }

  it("a lens authoring no speed fills the grid byte-identically to one authoring none of the pair", () => {
    const plain = render({}).grid;
    const indexOnly = render({ colorIndex: 0.9 }).grid;

    expect(Array.from(indexOnly.avgRGB)).toEqual(Array.from(plain.avgRGB));
  });

  it("speed 1 colors every occupied voxel at the lens's Index, with density untouched", () => {
    const plain = render({}).grid;
    const { grid, colorLUT } = render({ colorIndex: 0.25, colorSpeed: 1 });

    expect(Array.from(grid.density)).toEqual(Array.from(plain.density));
    const li = Math.min(255, (0.25 * 256) | 0) * 3;
    let occupied = 0;
    for (let v = 0; v < grid.density.length; v++) {
      if (grid.density[v] === 0) continue;
      occupied++;
      expect(grid.avgRGB[v * 3]).toBeCloseTo(colorLUT[li], 5);
      expect(grid.avgRGB[v * 3 + 2]).toBeCloseTo(colorLUT[li + 2], 5);
    }
    expect(occupied).toBeGreaterThan(0);
  });
});

describe("accumulateVoxels plot opacity (Transform.opacity)", () => {
  function render(opacity: (i: number) => number | undefined) {
    const transforms = sierpinskiTetrahedron().map((t, i) => {
      const o = opacity(i);
      return o === undefined ? t : { ...t, opacity: o };
    });
    const colorLUT = buildPaletteLUT("spectrum");
    if (!colorLUT) throw new Error("spectrum should have a LUT");
    const grid = createVoxelGrid(8, unitishBounds(2));
    accumulateVoxels(
      prepareChaosGame(transforms),
      grid,
      2000,
      mulberry32(7),
      transformColors(transforms.length),
      "transform",
      colorLUT,
    );
    return grid;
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

  it("half opacity on every map scales density by a tenth and keeps each voxel's mean color", () => {
    const plain = render(() => undefined);
    const half = render(() => 0.5);
    for (let v = 0; v < plain.density.length; v++) {
      expect(half.density[v]).toBeCloseTo(plain.density[v] * 0.1, 2);
      if (plain.density[v] === 0) continue;
      expect(half.avgRGB[v * 3]).toBeCloseTo(plain.avgRGB[v * 3], 4);
    }
  });
});

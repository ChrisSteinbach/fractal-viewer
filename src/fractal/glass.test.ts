import { rotationMatrix4 } from "./affine4";
import {
  compactGlass,
  depositGlass,
  glassBall,
  glassBlur,
  glassCloud,
  glassField,
  glassGrid,
  glassNearest,
  glassOrbitCoordinates,
  glassOrbitFrame,
  glassPalette,
  glassRamp,
  glassRampLabel,
  glassSeeds,
  glassTint,
  glassVolume,
  resolveGlass,
  GLASS_EMPTY,
  GLASS_LABEL_BITS,
  GLASS_LABEL_MASK,
  GLASS_ORBIT_STEPS_DEFAULT,
  type GlassCloud,
  type GlassOrbit,
} from "./glass";
import { glassPointKernel, packGlassGenerator } from "./glass-gpu";
import {
  GLASS_LIGHT,
  glassBeer,
  glassCrossing,
  glassNormal,
  glassSample,
  glassShadow,
  glassSplit,
  traceGlass,
} from "./glass-optics";
import { PRESET_FINALS, presetTransforms } from "./presets";
import type { Vec3 } from "./types";

describe("rounded glass", () => {
  it("tints Colored by its strength and leaves Clear alone", () => {
    expect(glassTint({ look: "colored" })).toBeCloseTo(2.2);
    expect(glassTint({ look: "colored", colorStrength: 35 })).toBeCloseTo(1.1);
    expect(glassTint({ look: "clear", colorStrength: 100 })).toBe(0);
  });

  it("uses the intrinsic ball across slice changes, including off-centre rotation", () => {
    const ball = {
      center: [1, 0, 0, 0] as [number, number, number, number],
      radius: 2,
      extent: 2,
    };
    const rotor = rotationMatrix4({ xw: Math.PI / 2 });
    const slice = rotor[12];
    const front = glassGrid(ball, { rotor, slice });
    const back = glassGrid(ball, { rotor, slice: slice + 1 });
    expect(front.center[0]).toBeCloseTo(0);
    expect(front.h / ball.radius).toBeCloseTo(2.43 / 153, 8);
    expect(front.costScale).toBe(16384);
    expect(back.h).toBeLessThan(front.h);
    expect(back.coat).toBe(front.coat);
  });

  /** A settled line from -1 to 1, its first point thrown out to `stray`. */
  function line(stray: number) {
    const positions = new Float32Array(3000);
    for (let i = 0; i < 1000; i++) positions[i * 3] = i / 499.5 - 1;
    positions[0] = stray;
    return {
      positions,
      transformIndices: new Uint8Array(1000),
      visible: null,
    };
  }

  it("does not let a distant stray rescale a settled cloud", () => {
    const stray = glassBall(line(50));
    expect(stray.radius).toBeLessThan(1.11);
    expect(stray.extent).toBeLessThan(1.51);
    expect(Math.abs(stray.center[0])).toBeLessThan(0.01);
    expect(glassBall(line(5000))).toEqual(stray);
  });

  it("grows the ball without a jump as a point leaves the cloud", () => {
    let last = glassBall(line(1));
    for (let x = 1; x < 4; x += 0.01) {
      const next = glassBall(line(x));
      expect(Math.abs(next.radius - last.radius)).toBeLessThan(0.02);
      expect(Math.abs(next.extent - last.extent)).toBeLessThan(0.02);
      last = next;
    }
  });

  it("encloses every point of a settled cloud", () => {
    const { center, radius, extent } = glassBall(line(-1));
    expect(Math.abs(center[0])).toBeLessThan(0.01);
    expect(extent).toBe(radius);
    expect(radius).toBeGreaterThan(1);
    expect(radius).toBeLessThan(1.03);
  });

  it("gives no glass to a point outside the ball, also along the slice axis", () => {
    const ball = {
      center: [0, 0, 0, 0] as [number, number, number, number],
      radius: 1,
      extent: 1,
    };
    const grid = glassGrid(
      ball,
      { rotor: rotationMatrix4({}), slice: 1 },
      {},
      32,
    );
    const offers = (x: number, w: number) => {
      const cells = new Uint32Array(32 ** 3).fill(GLASS_EMPTY);
      depositGlass(grid, cells, x, 0, 0, w, 0);
      return cells.filter((c) => c !== GLASS_EMPTY).length;
    };
    expect(offers(0, 0.99)).toBe(8);
    expect(offers(0, 1.01)).toBe(0);
    expect(offers(0.2, 0.99)).toBe(0);
  });

  it("keeps all eight offers and adds squared distance from the slice", () => {
    const grid = glassGrid(
      { center: [0, 0, 0, 0], radius: 1, extent: 1 },
      null,
      {},
      32,
    );
    const cells = new Uint32Array(32 ** 3).fill(GLASS_EMPTY);
    depositGlass(grid, cells, 0, 0, 0, 0, 14);
    const costs = cells.filter((c) => c !== GLASS_EMPTY);
    expect(costs).toHaveLength(8);
    const away = new Uint32Array(cells.length).fill(GLASS_EMPTY);
    depositGlass(grid, away, 0, 0, 0, grid.h, 13);
    const keys = away.filter((c) => c !== GLASS_EMPTY);
    expect(keys).toHaveLength(8);
    for (const [i, key] of keys.entries()) {
      expect(key & GLASS_LABEL_MASK).toBe(13);
      expect((key >>> GLASS_LABEL_BITS) - (costs[i] >>> GLASS_LABEL_BITS)).toBe(
        grid.costScale,
      );
    }
  });

  it("propagates the true integer minimum and breaks ties by label without unsigned wrap", () => {
    const grid = glassGrid(
      { center: [0, 0, 0, 0], radius: 1, extent: 1 },
      null,
      {},
      32,
    );
    let cells: Uint32Array = new Uint32Array(32 ** 3).fill(GLASS_EMPTY);
    cells[0] = 17;
    cells[2] = 9;
    for (let i = 0; i < 3; i++) cells = glassNearest(grid, cells, i);
    expect(cells[1 + 2 * 32 + 3 * 32 * 32]).toBe(
      ((14 * grid.costScale) << GLASS_LABEL_BITS) + 9,
    );
    expect(cells.at(-1)).toBe(GLASS_EMPTY);
  });

  it("does not erase the raw distance with zero smoothing", () => {
    const grid = glassGrid(
      { center: [0, 0, 0, 0], radius: 1, extent: 1 },
      null,
      { smoothness: 0 },
      32,
    );
    const cells = new Uint32Array(32 ** 3).fill(GLASS_EMPTY);
    cells[1] = 0;
    const field = glassField(grid, cells, [[1, 0, 0]]);
    const smooth = glassBlur(grid, field, 0);
    expect(smooth[7]).toEqual(field[7]);
    expect(smooth[4]).toBeLessThan(1);
  });

  it.each([
    "default",
    "sierpinski",
    "menger",
    "swirl",
    "julia",
    "radiolarian",
    "tesseract",
    "hyperMenger",
    "hyperfern",
    "hopfBloom",
  ] as const)(
    "%s reaches a colored skin with the stock generator",
    (preset) => {
      const fourD = [
        "tesseract",
        "hyperMenger",
        "hyperfern",
        "hopfBloom",
      ].includes(preset);
      const system = {
        transforms: presetTransforms(preset),
        finalTransform: PRESET_FINALS[preset]?.() ?? null,
        symmetry: { order: 1, plane: "xy" as const },
        fourD,
      };
      const pose = fourD
        ? { rotor: rotationMatrix4({ xw: 0.4 }), slice: 0 }
        : null;
      const cloud = glassCloud(system, 20000);
      // At 40 cells a side the thin Julia Set and Hyperfern lose their
      // skin altogether. 72 is the coarsest that holds all ten.
      const grid = glassGrid(glassBall(cloud), pose, {}, 72);
      const seeds = glassSeeds(grid, cloud, pose);
      const { volume } = glassVolume(grid, seeds, glassPalette(system));
      let count = 0;
      for (let i = 3; i < volume.length; i += 4) if (volume[i] < 0) count++;
      expect(count).toBeGreaterThan(10);
    },
  );
});

describe("glass point kernel", () => {
  it.each([false, true])(
    "offers each plotted point to the grid instead of the picture (4D: %s)",
    (fourD) => {
      const orbit = glassPointKernel(fourD).split(
        "@compute @workgroup_size(",
      )[1];
      expect(orbit).toContain("offerGlass(");
      expect(orbit).not.toMatch(/deposit(Point|Primary)\(/);
      expect(orbit).toContain(
        fourD ? "dot(params.projS, pp)" : "vec4f(pp, 0.0)",
      );
    },
  );

  it("refuses a 4D scene without a pose and a 3D scene with one", () => {
    const system = {
      transforms: presetTransforms("menger"),
      finalTransform: null,
      symmetry: { order: 1, plane: "xy" as const },
      fourD: false,
    };
    const pose = { rotor: rotationMatrix4({}), slice: 0 };
    expect(() => packGlassGenerator(system, 64).params(pose, 8)).toThrow();
    expect(() =>
      packGlassGenerator({ ...system, fourD: true }, 64).params(null, 8),
    ).toThrow();
  });
});

describe("rounded glass transport", () => {
  // Analytic test volume, independent of splatting or the lower envelope.
  const grid = glassGrid(
    { center: [0, 0, 0, 0], radius: 1, extent: 1 },
    null,
    {},
    48,
  );
  const volume = new Float32Array(grid.size ** 3 * 4);
  for (let i = 0; i < volume.length / 4; i++) {
    const p = grid.lo.map(
      (v, k) => v + grid.h * (Math.floor(i / grid.size ** k) % grid.size),
    );
    volume.set([1, 0.2, 0.1, Math.hypot(...p) - 0.6], 4 * i);
  }
  it("uses one cubic surface for the root and normal", () => {
    const t = glassCrossing(grid, volume, [0, 0, -1], [0, 0, 1], false, 2);
    expect(t).toBeCloseTo(0.4, 2);
    const p: Vec3 = [0, 0, t - 1];
    expect(Math.abs(glassSample(grid, volume, p, 3, true))).toBeLessThan(
      grid.h * 0.003,
    );
    expect(glassNormal(grid, volume, p)[2]).toBeCloseTo(-1, 5);
  });
  it("reflects internally past the critical angle", () => {
    const split = glassSplit([0.8, 0, 0.6], [0, 0, 1], true);
    expect(split.reflectance).toBe(1);
    expect(split.reflected).toEqual([0.8, 0, -0.6]);
  });
  it("integrates tint along the path and transmits its strongest channel", () => {
    const tint = glassBeer(grid, volume, [0, 0, -0.5], [0, 0, 1], 1, 2.2);
    expect(tint[0]).toBe(1);
    expect(tint[1]).toBeCloseTo((0.12 + 0.88 * 0.2) ** 2.2);
    expect(tint[2]).toBeLessThan(tint[1]);
  });
  it("colors the shadow only where daylight crosses the skin", () => {
    const shadow = glassShadow(
      grid,
      volume,
      GLASS_LIGHT.map((x) => -2 * x) as Vec3,
      2.2,
    );
    expect(shadow[0]).toBeGreaterThan(0.8);
    expect(shadow[2]).toBeLessThan(0.1);
    expect(glassShadow(grid, volume, [-3, 0, 0], 2.2)).toEqual([1, 1, 1]);
  });
  it("traces both splits through a closed skin before reaching the room", () => {
    const color = traceGlass(
      { grid, volume, tint: 0, random: () => 0.5, rear: () => [1, 1, 1] },
      [0, 0, -2],
      [0, 0, 1],
    );
    expect(color[0]).toBeLessThan(color[2]);
    expect(color[0]).toBeGreaterThan(0.78);
    expect(color[2]).toBeLessThan(1);
  });
});

describe("glass point color ramps", () => {
  /** Three points on a vertical line, all from map 0. */
  function line(w?: number[]): GlassCloud {
    return {
      positions: new Float32Array([0, -1, 0, 0, 1, 0, 0, 3, 0]),
      w: w && new Float32Array(w),
      transformIndices: new Uint8Array(3),
      visible: null,
    };
  }

  it("stores only a non-default color source", () => {
    expect(compactGlass({ colorSource: "height" })).toEqual({
      colorSource: "height",
    });
    expect(compactGlass({ colorSource: "radius" })).toEqual({
      colorSource: "radius",
    });
    expect(compactGlass({ colorSource: "transform" })).toBeUndefined();
    expect(compactGlass({ colorSource: "position" })).toBeUndefined();
  });

  it("stores only a number of samples that is offered, and not the usual one", () => {
    expect(compactGlass({ samples: 128 })).toEqual({ samples: 128 });
    expect(compactGlass({ samples: 64 })).toBeUndefined();
    // Halfway between two by how many times more: 90 is 1.41 × 64.
    expect(compactGlass({ samples: 92 })).toEqual({ samples: 128 });
    expect(compactGlass({ samples: 89 })).toBeUndefined();
    expect(compactGlass({ samples: 1e9 })).toEqual({ samples: 256 });
    expect(compactGlass({ samples: -5 })).toEqual({ samples: 16 });
    for (const samples of ["128", NaN, Infinity, null])
      expect(compactGlass({ samples })).toBeUndefined();
    expect(resolveGlass({}).samples).toBe(64);
  });

  it("spans Height over the cloud's raw Y like Points", () => {
    const ramp = glassRamp(line(), "height");
    expect(glassRampLabel(ramp, 0, -1, 0, 0)).toBe(0);
    expect(glassRampLabel(ramp, 0, 1, 0, 0)).toBe(128);
    expect(glassRampLabel(ramp, 0, 3, 0, 0)).toBe(255);
    expect(glassRampLabel(ramp, 9, 9, 9, 9)).toBe(255);
  });

  it("measures 3D Radius from the origin like Points", () => {
    const ramp = glassRamp(line(), "radius");
    expect(ramp.center).toEqual([0, 0, 0, 0]);
    expect(glassRampLabel(ramp, 0, 1, 0, 0)).toBe(0);
    expect(glassRampLabel(ramp, 3, 0, 0, 0)).toBe(255);
  });

  it("measures 4D Radius from the cloud's 4D centre like 4D Points", () => {
    const ramp = glassRamp(line([2, 2, 2]), "radius");
    expect(ramp.center).toEqual([0, 1, 0, 2]);
    expect(glassRampLabel(ramp, 0, 1, 0, 2)).toBe(0);
    expect(glassRampLabel(ramp, 0, 3, 0, 2)).toBe(255);
  });

  it("offers ramp labels in place of map labels at every 4D pose", () => {
    const cloud = line([0, 0, 0]);
    const ramp = glassRamp(cloud, "height");
    const ball = {
      center: [0, 1, 0, 0] as [number, number, number, number],
      radius: 3,
      extent: 3,
    };
    const labels = (rotor: number[]) => {
      const pose = { rotor, slice: 0 };
      const grid = glassGrid(ball, pose, {}, 48);
      return new Set(
        Array.from(glassSeeds(grid, cloud, pose, ramp))
          .filter((key) => key !== GLASS_EMPTY)
          .map((key) => key & GLASS_LABEL_MASK),
      );
    };
    expect(labels(rotationMatrix4({}))).toEqual(new Set([0, 128, 255]));
    expect(labels(rotationMatrix4({ xw: 0.4 }))).toEqual(
      new Set([0, 128, 255]),
    );
  });
});

describe("glass point orbit sources", () => {
  function orbit(mode: GlassOrbit["mode"], steps: number): GlassOrbit {
    return {
      mode,
      center: [0, 0, 0, 0],
      scale: 0.25,
      decay: 0.5,
      steps,
      values: [0, 1],
    };
  }

  it("stores an orbit source under Surface's name", () => {
    for (const colorSource of ["palette", "rings", "sheets"] as const)
      expect(compactGlass({ colorSource })).toEqual({ colorSource });
  });

  it("blends the trap newest map first, each older step weighted by Color speed", () => {
    const t = glassOrbitCoordinates(
      orbit("palette", 2),
      new Float32Array(12),
      3,
      [0, 1, 1, 0],
    );
    expect(Number.isNaN(t[0]) && Number.isNaN(t[1])).toBe(true);
    expect(t[2]).toBeCloseTo(1);
    expect(t[3]).toBeCloseTo(1 / 3);
  });

  it("takes rings from the points a step started from, never the point itself", () => {
    // Distances 2, 1, 0 from the centre, in units of 1/scale = 4.
    const positions = new Float32Array([2, 0, 0, 0, 1, 0, 0, 0, 0]);
    const one = glassOrbitCoordinates(
      orbit("rings", 1),
      positions,
      3,
      [0, 0, 0],
    );
    expect(Array.from(one.subarray(1))).toEqual([0.5, 0.25]);
    const two = glassOrbitCoordinates(
      orbit("rings", 2),
      positions,
      3,
      [0, 0, 0],
    );
    expect(two[2]).toBe(0.25);
  });

  it("measures 4D rings with w, and sheets by |y| alone", () => {
    const positions = new Float32Array([0, -1, 0, 2, 0, 0, 0, 0]);
    expect(
      glassOrbitCoordinates(orbit("rings", 1), positions, 4, [0, 0])[1],
    ).toBeCloseTo(Math.hypot(1, 2) / 4);
    expect(
      glassOrbitCoordinates(orbit("sheets", 1), positions, 4, [0, 0])[1],
    ).toBe(0.25);
  });

  it("labels each point by its orbit, skipping points with no full window", () => {
    const cloud: GlassCloud = {
      positions: new Float32Array([0, 0, 0, 0, 0, 0, 0, 0, 0]),
      transformIndices: new Uint8Array([1, 1, 0]),
      visible: null,
      orbit: new Float32Array([4, 0, 0, 2, 0, 0, 0, 0, 0]),
    };
    const ball = {
      center: [0, 0, 0, 0] as [number, number, number, number],
      radius: 1,
      extent: 1,
    };
    const grid = glassGrid(ball, null, {}, 16);
    const labels = Array.from(
      glassSeeds(grid, cloud, null, orbit("rings", 1)),
    ).filter((key) => key !== GLASS_EMPTY);
    // Points 1 and 2 share a cell; point 2 (from |p1| = 2, label 128)
    // and point 1 (from |p0| = 4, label 255) both offer it.
    expect(new Set(labels.map((key) => key & GLASS_LABEL_MASK)).has(128)).toBe(
      true,
    );
  });

  it("follows Surface's bound and walk depth for a scene Surface draws", () => {
    const system = {
      transforms: presetTransforms("menger"),
      finalTransform: null,
      symmetry: { order: 1, plane: "xy" as const },
      fourD: false,
    };
    const frame = glassOrbitFrame(system, glassBall(glassCloud(system, 4096)));
    expect(frame.surface).toBe(true);
    expect(frame.steps).toBe(9);
  });

  it("falls back to the glass ball for a scene Surface refuses", () => {
    const system = {
      transforms: presetTransforms("barnsley"),
      finalTransform: PRESET_FINALS.barnsley?.() ?? null,
      symmetry: { order: 1, plane: "xy" as const },
      fourD: false,
    };
    const ball = glassBall(glassCloud(system, 4096));
    expect(glassOrbitFrame(system, ball)).toEqual({
      center: ball.center,
      radius: ball.radius,
      steps: GLASS_ORBIT_STEPS_DEFAULT,
      surface: false,
    });
  });
});

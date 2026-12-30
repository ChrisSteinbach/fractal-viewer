import { composeAffine } from "../shape/affine";
import { systemPartsAreNonFlat, toTransform4 } from "../shape/affine4";
import {
  DEFAULT_COLOR_SPEED,
  derivedColorIndex,
  systemHasChaos,
} from "./chaos-game-prepare";
import { runChaosGame } from "./chaos-game";
import { systemHasEmitters } from "./chaos-game-emitters";
import { GEAR_SHAPE, shapeSdf } from "../shape/shapes";
import { isMeshAssetId } from "../shape/mesh-asset";
import { meshAsset } from "../shape/mesh-registry";
import { meshUnsignedDistance } from "../shape/mesh-query";
import { runChaosGame4 } from "./chaos-game-4d";
import { barnsleyFern, curlingFern, hyperfern } from "../examples/presets-fern";
import {
  chiralLace,
  dodecahedronFlake,
  doubleRotation,
  duoprism,
  icosahedronFlake,
  jerusalemCube,
  octahedronFlake,
  sierpinskiPyramid,
  sierpinskiTetrahedron,
  sixteenCellFlake,
  tesseract,
  twentyFourCellFlake,
} from "../examples/presets-flakes";
import {
  hopfBloom,
  juliaStrata,
  pentatopePinwheel,
  juliaDust,
  juliaIsland,
  juliaPinwheel,
  juliaSet,
  mandelboxLattice,
  radiolarian,
  swirlFlame,
  dyedSpiral,
} from "../examples/presets-flame";
import { hyperkifs, mandelboxKifs } from "../examples/presets-surface";
import {
  fernSpongeIsolated,
  fernSpongeLeak,
  gearworks,
  starFoundry,
} from "../examples/presets-compositions";
import { mulberry32 } from "../shape/rng";
import type { Transform } from "../shape/types";

describe("flake presets converge", () => {
  const flakes = {
    sierpinskiPyramid: sierpinskiPyramid(),
    octahedronFlake: octahedronFlake(),
    icosahedronFlake: icosahedronFlake(),
    dodecahedronFlake: dodecahedronFlake(),
  };

  for (const [name, transforms] of Object.entries(flakes)) {
    it(`${name} renders a finite, bounded cloud`, () => {
      const { bounds } = runChaosGame(transforms, 2000, mulberry32(1));
      for (const v of Object.values(bounds)) {
        expect(Number.isFinite(v)).toBe(true);
        expect(Math.abs(v)).toBeLessThan(10);
      }
    });
  }
});

describe("jerusalemCube", () => {
  it("renders a finite, bounded cloud", () => {
    const { bounds } = runChaosGame(jerusalemCube(), 2000, mulberry32(1));
    for (const v of Object.values(bounds)) {
      expect(Number.isFinite(v)).toBe(true);
      expect(Math.abs(v)).toBeLessThan(10);
    }
  });
});

describe("chiralLace", () => {
  it("renders a finite, bounded cloud", () => {
    const { bounds } = runChaosGame(chiralLace(), 2000, mulberry32(1));
    for (const v of Object.values(bounds)) {
      expect(Number.isFinite(v)).toBe(true);
      expect(Math.abs(v)).toBeLessThan(10);
    }
  });
});

describe("barnsleyFern", () => {
  // A fern frond is a flat leaf, taller than it is wide: the cloud collapses
  // onto a plane (negligible depth) and its height dominates its width.
  it("renders a flat, upright leaf", () => {
    const { bounds } = runChaosGame(barnsleyFern(), 4000, mulberry32(1));
    for (const v of Object.values(bounds)) {
      expect(Number.isFinite(v)).toBe(true);
      expect(Math.abs(v)).toBeLessThan(10);
    }
    const width = bounds.maxX - bounds.minX;
    const height = bounds.maxY - bounds.minY;
    const depth = bounds.maxZ - bounds.minZ;
    expect(height).toBeGreaterThan(width);
    expect(depth).toBeLessThan(0.01 * height);
  });
});

describe("curlingFern", () => {
  // Unlike the flat fern (depth ≈ 0), the curl gives the leaf real depth while
  // it stays an upright leaf — taller than wide, and not ballooned into a blob.
  it("lifts the leaf out of plane while staying upright", () => {
    const { bounds } = runChaosGame(curlingFern(), 4000, mulberry32(1));
    for (const v of Object.values(bounds)) {
      expect(Number.isFinite(v)).toBe(true);
      expect(Math.abs(v)).toBeLessThan(10);
    }
    const width = bounds.maxX - bounds.minX;
    const height = bounds.maxY - bounds.minY;
    const depth = bounds.maxZ - bounds.minZ;
    expect(height).toBeGreaterThan(width);
    expect(depth).toBeGreaterThan(0.1 * height); // genuinely 3-D, not flat
    expect(depth).toBeLessThan(height); // still a leaf, not a blob
  });
});

describe("variation flame presets", () => {
  // Nonlinear maps can diverge at singularities; the point of the test is that
  // the chaos game's guard keeps the whole cloud finite (never NaN/Inf) and the
  // attractor has real extent rather than collapsing to a point.
  for (const [name, transforms] of Object.entries({
    radiolarian: radiolarian(),
    swirlFlame: swirlFlame(),
    mandelboxLattice: mandelboxLattice(),
    mandelboxKifs: mandelboxKifs(),
    juliaSet: juliaSet(),
    juliaDust: juliaDust(),
    juliaIsland: juliaIsland(),
    juliaPinwheel: juliaPinwheel(),
  })) {
    it(`${name} renders a finite, non-degenerate cloud`, () => {
      const { bounds } = runChaosGame(transforms, 3000, mulberry32(1));
      for (const v of Object.values(bounds)) {
        expect(Number.isFinite(v)).toBe(true);
      }
      expect(bounds.maxX - bounds.minX).toBeGreaterThan(0);
      expect(bounds.maxY - bounds.minY).toBeGreaterThan(0);
    });
  }
});

describe("juliaSet / juliaDust (IIM Julia sets)", () => {
  /** Recover a juliaSet/juliaDust preset's Julia constant from its one
   * transform's position (c = -position) rather than duplicating the
   * literal — these tests check what the preset actually emits. */
  function juliaConstant(transforms: Transform[]): [number, number] {
    const [px, py] = transforms[0].position;
    return [-px, -py];
  }

  /** Forward-iterate z <- z^2 + c from `(px, py)`; true if it escapes the
   * classic bailout radius 2 within `iters` steps. */
  function escapesForward(
    px: number,
    py: number,
    cx: number,
    cy: number,
    iters: number,
  ): boolean {
    let x = px;
    let y = py;
    for (let i = 0; i < iters; i++) {
      const nx = x * x - y * y + cx;
      const ny = 2 * x * y + cy;
      x = nx;
      y = ny;
      if (x * x + y * y > 4) return true;
    }
    return false;
  }

  /**
   * Fraction of points `(xs[i], ys[i])` whose 8-direction, radius-`delta`
   * neighborhood has SOME probe directions that escape z^2 + c within 40
   * forward iterations and some that don't — i.e. straddles the boundary
   * between the filled and escaping sets. A point deep inside a bounded
   * component, or deep in the escaping exterior, never straddles; only
   * points close to the Julia set itself do (the presets' own probe
   * methodology, cleaned up).
   */
  function straddleFraction(
    xs: Float32Array,
    ys: Float32Array,
    cx: number,
    cy: number,
    delta: number,
  ): number {
    const dirs = 8;
    const iters = 40;
    let straddling = 0;
    for (let i = 0; i < xs.length; i++) {
      let escapeCount = 0;
      for (let d = 0; d < dirs; d++) {
        const angle = (d / dirs) * 2 * Math.PI;
        const ox = xs[i] + delta * Math.cos(angle);
        const oy = ys[i] + delta * Math.sin(angle);
        if (escapesForward(ox, oy, cx, cy, iters)) escapeCount++;
      }
      if (escapeCount > 0 && escapeCount < dirs) straddling++;
    }
    return straddling / xs.length;
  }

  // The recipe's central claim: IIM concentrates plotted points ON the
  // Julia set, so a small neighborhood around a typical plotted point has
  // both escaping and non-escaping directions. A uniform sample of the same
  // disk mostly lands deep in one region or the other instead. Thresholds
  // sit with real headroom around the measured values (93.84% / 8.39% at
  // delta 0.01, juliaSet's own doc) so ordinary run-to-run/engine noise
  // can't flip this, while a broken recipe (wrong sign on -c, a dropped
  // z-pin letting variations.ts's `julia` see a nonzero seed z, or `julia`
  // itself changing) reliably would.
  it("juliaSet concentrates points on the Julia boundary, unlike a uniform sample of the same disk", () => {
    const transforms = juliaSet();
    const [cx, cy] = juliaConstant(transforms);
    const n = 50000;
    const { positions, bounds } = runChaosGame(transforms, n, mulberry32(7));
    const xs = new Float32Array(n);
    const ys = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      xs[i] = positions[i * 3];
      ys[i] = positions[i * 3 + 1];
    }

    // Guards the straddle metric itself: a variation with no per-step
    // randomness (unlike `julia`'s coin flip) collapses the whole orbit onto
    // a single fixed point after warmup, which can straddle the boundary
    // trivially (50000 copies of one point, all-or-nothing) and slip past
    // the assertion below unless the cloud's actual spread is checked too.
    // The true Julia set spans a max radius of 1.4148 (juliaSet's doc); 0.5
    // is comfortably below that and above a collapsed orbit's ~0 spread.
    expect(bounds.maxR - bounds.minR).toBeGreaterThan(0.5);
    expect(straddleFraction(xs, ys, cx, cy, 0.01)).toBeGreaterThan(0.8);

    // Uniform control over the disk the cloud actually filled.
    const radius = bounds.maxR;
    const controlRng = mulberry32(11);
    const cxs = new Float32Array(n);
    const cys = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const r = radius * Math.sqrt(controlRng());
      const theta = controlRng() * 2 * Math.PI;
      cxs[i] = r * Math.cos(theta);
      cys[i] = r * Math.sin(theta);
    }
    expect(straddleFraction(cxs, cys, cx, cy, 0.01)).toBeLessThan(0.3);
  });

  // The recipe's z-pin: `variations.ts`'s `julia` carries z through
  // unchanged, so without `scale.z = 0` the cloud would sit wherever the
  // seed point's z happened to warm up to, not flattened at 0 (juliaIim's
  // doc). The straddle test above only reads x/y, so this is the z-pin's
  // own check.
  it("juliaSet and juliaDust stay pinned to z = 0", () => {
    for (const transforms of [juliaSet(), juliaDust()]) {
      const { bounds } = runChaosGame(transforms, 2000, mulberry32(3));
      expect(bounds.minZ).toBe(0);
      expect(bounds.maxZ).toBe(0);
    }
  });
});

describe("julia showcases", () => {
  // The documented defect and its documented fix, side by side: the flame's
  // color coordinate can only move between SLOTS, and a one-map system has
  // exactly one.
  it("gives the island the second color slot juliaSet structurally cannot have", () => {
    expect(juliaSet()).toHaveLength(1);
    expect(derivedColorIndex(0, juliaSet().length)).toBe(0.5);

    const island = juliaIsland();
    expect(derivedColorIndex(0, island.length)).not.toBe(
      derivedColorIndex(1, island.length),
    );
  });
});

describe("doubleRotation (unified 4D preset)", () => {
  it("fills all four dimensions, stays bounded, and carries visible w structure", () => {
    const result = runChaosGame4(
      doubleRotation().map(toTransform4),
      30000,
      mulberry32(4),
    );
    const { minX, maxX, minY, maxY, minZ, maxZ, minW, maxW } = result.bounds;
    // Genuinely 4D: every coordinate opens up, not collapsed to a lower flat.
    expect(maxX - minX).toBeGreaterThan(0.2);
    expect(maxY - minY).toBeGreaterThan(0.2);
    expect(maxZ - minZ).toBeGreaterThan(0.2);
    expect(maxW - minW).toBeGreaterThan(0.2);
    // Bounded (contractive maps never let it run away).
    expect(result.radius).toBeLessThan(3);
    // The double-rotation signature: the zw-plane spin pushes points well off
    // the w = 0 slice a 3D system could never leave.
    let farW = 0;
    for (const w of result.w) farW = Math.max(farW, Math.abs(w));
    expect(farW).toBeGreaterThan(0.15);
  });
});

describe("tesseract (4D preset)", () => {
  // Ratio ⅓ makes the attractor the four-fold product of middle-third Cantor
  // sets: the dust must span the full ±h cube on EVERY axis, w included.
  it("renders Cantor dust with full, equal extent on all four axes", () => {
    const result = runChaosGame4(
      tesseract().map(toTransform4),
      30000,
      mulberry32(4),
    );
    const { minX, maxX, minY, maxY, minZ, maxZ, minW, maxW } = result.bounds;
    for (const extent of [maxX - minX, maxY - minY, maxZ - minZ, maxW - minW]) {
      expect(extent).toBeGreaterThan(1.2);
      expect(extent).toBeLessThanOrEqual(1.3 + 1e-6);
    }
    expect(result.radius).toBeLessThan(1.4);
  });
});

describe("sixteenCellFlake (4D preset)", () => {
  // The 4D signature: unlike its 3D sibling (octahedronFlake, w extent 0),
  // the two ±w lobes give the attractor the same span in w as in x/y/z.
  it("spans w as fully as the three visible axes", () => {
    const result = runChaosGame4(
      sixteenCellFlake().map(toTransform4),
      30000,
      mulberry32(4),
    );
    const { minX, maxX, minY, maxY, minZ, maxZ, minW, maxW } = result.bounds;
    for (const extent of [maxX - minX, maxY - minY, maxZ - minZ, maxW - minW]) {
      expect(extent).toBeGreaterThan(2.3);
      expect(extent).toBeLessThanOrEqual(2.6 + 1e-6);
    }
  });
});

describe("twentyFourCellFlake (4D preset)", () => {
  it("fills all four dimensions and stays bounded", () => {
    const result = runChaosGame4(
      twentyFourCellFlake().map(toTransform4),
      30000,
      mulberry32(4),
    );
    const { minX, maxX, minY, maxY, minZ, maxZ, minW, maxW } = result.bounds;
    for (const extent of [maxX - minX, maxY - minY, maxZ - minZ, maxW - minW]) {
      expect(extent).toBeGreaterThan(1.9);
    }
    expect(result.radius).toBeLessThan(1.5);
  });
});

describe("duoprism (4D preset)", () => {
  it("fills all four dimensions and stays bounded", () => {
    const result = runChaosGame4(
      duoprism().map(toTransform4),
      30000,
      mulberry32(4),
    );
    const { minX, maxX, minY, maxY, minZ, maxZ, minW, maxW } = result.bounds;
    // Each triangle spans its own plane: full triangle height in x/z, full
    // side in y/w (the vertex sets are identical in both planes).
    expect(maxX - minX).toBeGreaterThan(1.3);
    expect(maxZ - minZ).toBeGreaterThan(1.3);
    expect(maxY - minY).toBeGreaterThan(1.5);
    expect(maxW - minW).toBeGreaterThan(1.5);
    expect(result.radius).toBeLessThan(2);
  });
});

describe("hyperfern (4D preset)", () => {
  // The 4D counterpart of curlingFern's acceptance test: the leaf develops
  // real extent in w (the curl) while staying EXACTLY planar in z and keeping
  // its upright leaf proportions.
  it("curls through w while staying flat in z and leaf-shaped", () => {
    const result = runChaosGame4(
      hyperfern().map(toTransform4),
      30000,
      mulberry32(4),
    );
    const { minX, maxX, minY, maxY, minZ, maxZ, minW, maxW } = result.bounds;
    const width = maxX - minX;
    const height = maxY - minY;
    expect(Number.isFinite(result.radius)).toBe(true);
    expect(result.radius).toBeLessThan(3);
    expect(height).toBeGreaterThan(width); // still an upright leaf
    // Planar in z: nothing ever mixes z, so the seed's z decays to nothing.
    expect(maxZ - minZ).toBeLessThan(1e-9);
    expect(maxW - minW).toBeGreaterThan(0.2 * height); // genuinely curled
  });
});

describe("dyedSpiral (per-transform flame color showcase)", () => {
  // The preset exists to demonstrate what the DERIVED spread cannot express,
  // so these pin its authored intent rather than its geometry: an edit that
  // quietly dropped the color pair would still render a pretty spiral, just a
  // meaningless rainbow one, and no other test would notice.
  it("gives its two arm maps the SAME palette slot", () => {
    const [armA, armB] = dyedSpiral();

    expect(armA.colorIndex).toBeDefined();
    expect(armB.colorIndex).toBe(armA.colorIndex);
    // And that shared slot is genuinely off the spread those two indices
    // would otherwise get (0 and 1/3 across four maps).
    expect(armA.colorIndex).not.toBe(derivedColorIndex(0, 4));
    expect(armA.colorIndex).not.toBe(derivedColorIndex(1, 4));
  });

  it("snaps its core map toward a far-off slot", () => {
    const core = dyedSpiral()[2];

    expect(core.colorSpeed).toBeGreaterThan(DEFAULT_COLOR_SPEED);
    // Far enough from the arms' shared slot to read as contrast, not drift.
    expect(
      Math.abs(core.colorIndex! - dyedSpiral()[0].colorIndex!),
    ).toBeGreaterThan(0.4);
  });

  it("converges to a bounded attractor", () => {
    const { positions, count, bounds } = runChaosGame(
      dyedSpiral(),
      4000,
      mulberry32(7),
    );

    expect(count).toBeGreaterThan(0);
    for (const v of positions) expect(Number.isFinite(v)).toBe(true);
    expect(bounds.maxR).toBeLessThan(20);
  });
});

describe("fern | sponge xaos pair", () => {
  it("carries block-structured chaos rows — 0 off-block isolated, 0.01 off-block leaked", () => {
    const isolated = fernSpongeIsolated();
    const leak = fernSpongeLeak();
    expect(systemHasChaos(isolated)).toBe(true);
    expect(systemHasChaos(leak)).toBe(true);
    for (let i = 0; i < 24; i++) {
      const inFern = i < 4;
      for (let j = 0; j < 24; j++) {
        const sameBlock = inFern === j < 4;
        expect(isolated[i].chaos![j]).toBe(sameBlock ? 1 : 0);
        expect(leak[i].chaos![j]).toBe(sameBlock ? 1 : 0.01);
      }
    }
  });
});

describe("gearworks (shape-emitter condensation preset)", () => {
  it("is four Sierpinski corners plus ONE gear emitter with a distinct authored cog color", () => {
    const transforms = gearworks();
    expect(transforms).toHaveLength(5);
    const corners = transforms.slice(0, 4);
    const emitter = transforms[4];
    // The structure maps share one hue; the emitter authors its own,
    // distinct one — cog color vs structure color.
    for (const corner of corners) {
      expect(corner.emitter).toBeUndefined();
      expect(corner.colorIndex).toBe(corners[0].colorIndex);
    }
    expect(emitter.emitter).toEqual(GEAR_SHAPE);
    expect(emitter.colorIndex).toBeDefined();
    expect(emitter.colorIndex).not.toBe(corners[0].colorIndex);
    expect(systemHasEmitters(transforms)).toBe(true);
    // The corner maps are the plain Sierpinski contraction geometry.
    expect(corners.map((t) => t.scale)).toEqual(
      sierpinskiTetrahedron().map((t) => t.scale),
    );
  });

  it("renders with a healthy emitted share and stamps that lie in the posed gear", () => {
    const transforms = gearworks();
    const numPoints = 20000;
    const { transformIndices, positions } = runChaosGame(
      transforms,
      numPoints,
      mulberry32(17),
    );
    let emitted = 0;
    for (let i = 0; i < numPoints; i++) {
      if (transformIndices[i] === 4) emitted++;
    }
    // weight 1.4 of 5.4 total ≈ 26% of plotted points are fresh stamps.
    expect(emitted / numPoints).toBeGreaterThan(0.2);
    expect(emitted / numPoints).toBeLessThan(0.33);
    // Every fresh stamp sits inside the emitter's posed gear: invert the
    // TRS (uniform scale + rotation) and ask the shape's own SDF.
    const aff = composeAffine(transforms[4]);
    const s2 = transforms[4].scale[0] * transforms[4].scale[0];
    for (let i = 0; i < numPoints; i++) {
      if (transformIndices[i] !== 4) continue;
      const dx = positions[i * 3] - aff.t[0];
      const dy = positions[i * 3 + 1] - aff.t[1];
      const dz = positions[i * 3 + 2] - aff.t[2];
      const sx = (aff.m[0] * dx + aff.m[3] * dy + aff.m[6] * dz) / s2;
      const sy = (aff.m[1] * dx + aff.m[4] * dy + aff.m[7] * dz) / s2;
      const sz = (aff.m[2] * dx + aff.m[5] * dy + aff.m[8] * dz) / s2;
      expect(shapeSdf(GEAR_SHAPE, sx, sy, sz)).toBeLessThanOrEqual(1e-9);
    }
  });
});

describe("starFoundry (Tier-3 mesh condensation preset)", () => {
  it("is four Sierpinski corners plus one known mesh emitter in a distinct authored color", () => {
    const transforms = starFoundry();
    expect(transforms).toHaveLength(5);
    const corners = transforms.slice(0, 4);
    const emitter = transforms[4];
    for (const corner of corners) {
      expect(corner.emitter).toBeUndefined();
      expect(corner.colorIndex).toBe(corners[0].colorIndex);
    }
    expect(emitter.emitter?.parts).toHaveLength(1);
    const primitive = emitter.emitter!.parts[0].primitive;
    expect(primitive).toEqual({
      kind: "mesh",
      meshId: "star-prism-v1",
    });
    if (primitive.kind !== "mesh") throw new Error("expected mesh emitter");
    expect(isMeshAssetId(primitive.meshId)).toBe(true);
    expect(emitter.colorIndex).toBeDefined();
    expect(emitter.colorIndex).not.toBe(corners[0].colorIndex);
    expect(systemHasEmitters(transforms)).toBe(true);
    expect(corners.map((t) => t.scale)).toEqual(
      sierpinskiTetrahedron().map((t) => t.scale),
    );
  });

  it("has a healthy seeded fresh-stamp share whose triangle samples meet the same baked SDF", () => {
    const transforms = starFoundry();
    const emitter = transforms[4];
    const shape = emitter.emitter!;
    const numPoints = 20000;
    const { transformIndices, positions } = runChaosGame(
      transforms,
      numPoints,
      mulberry32(0x57a2),
    );
    let emitted = 0;
    const aff = composeAffine(emitter);
    const s2 = emitter.scale[0] * emitter.scale[0];
    const mesh = meshAsset("star-prism-v1");
    for (let i = 0; i < numPoints; i++) {
      if (transformIndices[i] !== 4) continue;
      emitted++;
      const dx = positions[i * 3] - aff.t[0];
      const dy = positions[i * 3 + 1] - aff.t[1];
      const dz = positions[i * 3 + 2] - aff.t[2];
      const sx = (aff.m[0] * dx + aff.m[3] * dy + aff.m[6] * dz) / s2;
      const sy = (aff.m[1] * dx + aff.m[4] * dy + aff.m[7] * dz) / s2;
      const sz = (aff.m[2] * dx + aff.m[5] * dy + aff.m[8] * dz) / s2;
      // The sampler's independent triangle oracle places the point on this
      // catalog asset (modulo the float32 position buffer and inverse-pose
      // round trip), while the shape field reaches the SAME asset's
      // conservative, trilinearly sampled 64^3 bake. The latter's zero
      // carries a disclosed voxel-width tolerance rather than analytic
      // exactness.
      expect(meshUnsignedDistance(mesh, [sx, sy, sz])).toBeLessThan(1e-6);
      expect(Math.abs(shapeSdf(shape, sx, sy, sz))).toBeLessThan(0.08);
    }
    // 1.4 of 5.4 total weight, the same balanced share as Gearworks.
    expect(emitted / numPoints).toBeGreaterThan(0.2);
    expect(emitted / numPoints).toBeLessThan(0.33);
  });
});

describe("the 4D flame presets", () => {
  it("all three are genuinely non-flat, contractive systems that converge", () => {
    for (const build of [hopfBloom, juliaStrata, pentatopePinwheel]) {
      const transforms = build();
      expect(
        systemPartsAreNonFlat(
          transforms,
          null,
          { order: 1, plane: "xz" },
          null,
        ),
      ).toBe(true);
      const res = runChaosGame4(
        transforms.map(toTransform4),
        20000,
        mulberry32(7),
      );
      const b = res.bounds;
      for (const [lo, hi] of [
        [b.minX, b.maxX],
        [b.minY, b.maxY],
        [b.minZ, b.maxZ],
        [b.minW, b.maxW],
      ]) {
        expect(Number.isFinite(lo)).toBe(true);
        expect(Number.isFinite(hi)).toBe(true);
        expect(Math.max(Math.abs(lo), Math.abs(hi))).toBeLessThan(10);
      }
      // The w axis is open for every one of them — a pinned w extent would
      // mean the preset's 4D content collapsed (the strata's xy/z sheets
      // stay exactly planar by design, so only w is asserted open).
      expect(b.maxW - b.minW).toBeGreaterThan(0.01);
    }
  });
});

describe("the second-wave 4D surface presets", () => {
  it("hyperkifs renders a bounded, four-dimensional cloud", () => {
    const res = runChaosGame4(
      hyperkifs().map(toTransform4),
      20000,
      mulberry32(7),
    );
    const b = res.bounds;
    for (const [lo, hi] of [
      [b.minX, b.maxX],
      [b.minY, b.maxY],
      [b.minZ, b.maxZ],
      [b.minW, b.maxW],
    ]) {
      expect(Number.isFinite(lo)).toBe(true);
      expect(Number.isFinite(hi)).toBe(true);
      expect(Math.max(Math.abs(lo), Math.abs(hi))).toBeLessThan(10);
    }
    // The attractor extends into w by as much as it does into x — the
    // corner arrangement is isotropic in all four axes.
    const wx = (b.maxW - b.minW) / 2;
    const hx = (b.maxX - b.minX) / 2;
    expect(wx).toBeGreaterThan(hx * 0.7);
    expect(wx).toBeLessThan(hx * 1.3);
  });
});

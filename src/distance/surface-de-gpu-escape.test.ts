import type { Transform } from "../shape/types";
import {
  buildEscapeDE,
  ESCAPE_TIME_RADIUS,
  ESCAPE_STEP_SCALE,
  ESCAPE_TIME_ITERATIONS,
  ESCAPE_LINK_MANDELBOX,
  ESCAPE_LINK_BULB,
  ESCAPE_LINK_QSQUARE,
} from "./escape-de";
import {
  canonicalMandelbox,
  rotatedBoxfold,
  POST_WIRE_AFFINE,
  POST_WIRE_FORWARD_3,
  POST_WIRE_INVERSE_3,
  kernelOpts,
  escape4Mandelbox,
  escape4RotatedBoxfold,
  view4,
  POST_WIRE_FORWARD_4,
  POST_WIRE_INVERSE_4,
} from "./surface-de-gpu.fixture";
import {
  packEscapeGpuParams,
  packEscapeGpuMaps,
  type SurfaceGpuGroundPlane,
} from "./surface-de-gpu-pack";
import {
  SURFACE_GPU_PARAMS_BYTES,
  SURFACE_GPU_HIT_FLOOR,
  SURFACE_GPU_MAP_VEC4,
  SURFACE_GPU_PARAMS4_ESCAPE_BYTES,
  SURFACE_GPU_PARAMS4_PLANE_BYTES,
  SURFACE_GPU_MAP4_VEC4,
} from "./surface-de-gpu-layout";
import {
  type SurfaceGpuPose,
  surfaceGpuWorkgroupBytes,
} from "./surface-de-gpu-options";
import { surfaceDeKernelWgsl } from "./surface-de-gpu";
import { buildEscapeDE4, SYM_PLANE_CODE4 } from "./escape-de-4d";
import {
  packEscape4GpuParams,
  packEscape4GpuMaps,
} from "./surface-de-gpu-pack4";

/** Same shape with a NEGATIVE weight and a non-unit scale, so `w` (-2) and
 * `derivGrowth` (|w|·sigmaMax = 3) land on distinct values — a same-sign
 * same-magnitude fixture would let the 208..271 variant block's offset
 * 260/264 pair swap silently. */
function negativeWeightMandelbox(): Transform {
  return {
    id: 0,
    position: [0.4, 0.3, 0.2],
    rotation: [0, 0, 0],
    scale: [1.5, 1.5, 1.5],
    variations: [{ type: "mandelbox", weight: -2 }],
  };
}

/** A triplex-power LINK for the power-link chain fixtures — `EscapeLinkKind`
 * 4, the first kind that is not a fold. Pre-scaled to 0.3, the pre-scale
 * escape-de.ts's POWER LINKS table measures a renderable object at, so the
 * fixture is a chain a session could actually author. A LONE power map is
 * refused by the gate (the Mandelbulb render owns it), so every fixture
 * here chains it behind {@link canonicalMandelbox}. */
function bulbLink(): Transform {
  return {
    id: 2,
    position: [0, 0, 0],
    rotation: [0, 0.2, 0],
    scale: [0.3, 0.3, 0.3],
    variations: [{ type: "bulb", weight: 1 }],
  };
}

/** The quaternion square LINK — `EscapeLinkKind` 5, the other side of the
 * `kind < 4u` guard, at the pre-scale its own stiffness bound allows. */
function qsquareLink(): Transform {
  return {
    id: 3,
    position: [0.1, 0, -0.05],
    rotation: [0, 0, 0],
    scale: [0.4, 0.4, 0.4],
    variations: [{ type: "qsquare", weight: 1 }],
  };
}

describe("packEscapeGpuParams", () => {
  it("packs focusDepth at offset 92 without growing the base ABI", () => {
    const de = buildEscapeDE([canonicalMandelbox()]);
    const view = new DataView(
      packEscapeGpuParams(de, { itemCount: 1, focusDepth: 5.5 }),
    );
    expect(view.getFloat32(92, true)).toBe(Math.fround(5.5));
    expect(view.byteLength).toBe(SURFACE_GPU_PARAMS_BYTES);
  });

  it("returns an ArrayBuffer of exactly SURFACE_GPU_PARAMS_BYTES, the same struct size the fold/affine packer uses", () => {
    const de = buildEscapeDE([canonicalMandelbox()]);
    const buf = packEscapeGpuParams(de, { itemCount: 1 });
    expect(buf).toBeInstanceOf(ArrayBuffer);
    expect(buf.byteLength).toBe(SURFACE_GPU_PARAMS_BYTES);
  });

  it("packs the LINK COUNT at mapCount and the wedge fold's order/plane at symOrder/symPlane", () => {
    const chain = buildEscapeDE(
      [canonicalMandelbox(), rotatedBoxfold()],
      null,
      { order: 5, plane: "xz" },
    );
    const view = new DataView(packEscapeGpuParams(chain, { itemCount: 1 }));
    expect(view.getUint32(48, true)).toBe(2);
    expect(view.getUint32(40, true)).toBe(5);
    expect(view.getUint32(44, true)).toBe(1); // SYM_PLANE_CODE.xz
    // The sector-sweep pair stays inert — that is a descent concept; the
    // escape arm derives its sector angle from the order alone.
    expect(view.getFloat32(32, true)).toBe(1);
    expect(view.getFloat32(36, true)).toBe(0);
  });

  it("packs the frozen scalar offsets: zero boundCenter, the bailout ball as bounding/visible radius, the orbit bailout at escapeRadius, ESCAPE_STEP_SCALE, and symmetry pinned off", () => {
    const de = buildEscapeDE([canonicalMandelbox()]);
    const view = new DataView(packEscapeGpuParams(de, { itemCount: 1 }));

    // boundCenter zeros — the escape loop has no bounding-ball center.
    expect(view.getFloat32(0, true)).toBe(0);
    expect(view.getFloat32(4, true)).toBe(0);
    expect(view.getFloat32(8, true)).toBe(0);
    expect(view.getFloat32(12, true)).toBe(Math.fround(de.boundingRadius));
    // escapeRadius packs the ORBIT BAILOUT, not the outer sphere: the value
    // body's per-step escape test reads this lane, and the chain twist
    // grows boundingRadius by its offset's length (the packer doc). The
    // value is value-identical to the old dead 2R lane's reader-less fill
    // only in being unread before; now it is read, as the constant the
    // set is defined by.
    expect(view.getFloat32(16, true)).toBe(Math.fround(ESCAPE_TIME_RADIUS));
    expect(view.getFloat32(20, true)).toBe(Math.fround(ESCAPE_STEP_SCALE));
    // visibleRadius is the SAME bailout ball as boundingRadius.
    expect(view.getFloat32(24, true)).toBe(Math.fround(de.boundingRadius));
    expect(view.getFloat32(28, true)).toBe(1); // slowestSigma
    expect(view.getFloat32(32, true)).toBe(1); // stepCos
    expect(view.getFloat32(36, true)).toBe(0); // stepSin
    expect(view.getUint32(40, true)).toBe(1); // symOrder
    expect(view.getUint32(44, true)).toBe(1); // symPlane
    expect(view.getUint32(48, true)).toBe(1); // mapCount
  });

  it("packs maxDepth at offset 52 as ESCAPE_TIME_ITERATIONS by default, overridden by run.maxDepth (the preview clamp door)", () => {
    const de = buildEscapeDE([canonicalMandelbox()]);
    const def = new DataView(packEscapeGpuParams(de, { itemCount: 1 }));
    expect(def.getUint32(52, true)).toBe(ESCAPE_TIME_ITERATIONS);

    const clamped = new DataView(
      packEscapeGpuParams(de, { itemCount: 1, maxDepth: 12 }),
    );
    expect(clamped.getUint32(52, true)).toBe(12);
  });

  it("round-trips the run params' itemCount/stepsThisPass/cutoff/marchSteps at their documented offsets", () => {
    const de = buildEscapeDE([canonicalMandelbox()]);
    const view = new DataView(
      packEscapeGpuParams(de, {
        itemCount: 321,
        stepsThisPass: 9,
        cutoff: 0.04,
        marchSteps: 96,
      }),
    );
    expect(view.getUint32(56, true)).toBe(321);
    expect(view.getUint32(60, true)).toBe(9);
    expect(view.getFloat32(64, true)).toBe(Math.fround(0.04));
    expect(view.getUint32(72, true)).toBe(96);
  });

  // The escape core shares the frozen block's offset-204
  // fogDensity slot (former pad1) — packEscapeGpuParams never wrote it
  // before this, leaving it at the ArrayBuffer's zero default.
  it("defaults offset 204 (fogDensity, former pad1) to 1 when run.fogDensity is omitted", () => {
    const de = buildEscapeDE([canonicalMandelbox()]);
    const view = new DataView(packEscapeGpuParams(de, { itemCount: 1 }));
    expect(view.getFloat32(204, true)).toBe(1);
  });

  it("round-trips a non-default run.fogDensity at offset 204", () => {
    const de = buildEscapeDE([canonicalMandelbox()]);
    const view = new DataView(
      packEscapeGpuParams(de, { itemCount: 1, fogDensity: 0.35 }),
    );
    expect(view.getFloat32(204, true)).toBe(Math.fround(0.35));
  });

  it("packs footprint at offset 68 as 0 even when run.footprint is passed — a forward loop has no cone-footprint depth cap", () => {
    const de = buildEscapeDE([canonicalMandelbox()]);
    const withFootprint = new DataView(
      packEscapeGpuParams(de, { itemCount: 1, footprint: 0.5 }),
    );
    expect(withFootprint.getFloat32(68, true)).toBe(0);
    const without = new DataView(packEscapeGpuParams(de, { itemCount: 1 }));
    expect(without.getFloat32(68, true)).toBe(0);
  });

  it("packs hitFloorEps at offset 80 as fround(boundingRadius * SURFACE_GPU_HIT_FLOOR) by default, and fround(boundingRadius * run.hitFloor) when given", () => {
    const de = buildEscapeDE([canonicalMandelbox()]);
    const def = new DataView(packEscapeGpuParams(de, { itemCount: 1 }));
    expect(def.getFloat32(80, true)).toBe(
      Math.fround(de.boundingRadius * SURFACE_GPU_HIT_FLOOR),
    );
    const overridden = new DataView(
      packEscapeGpuParams(de, { itemCount: 1, hitFloor: 0.03 }),
    );
    expect(overridden.getFloat32(80, true)).toBe(
      Math.fround(de.boundingRadius * 0.03),
    );
  });

  it("packs the final transform as identity/1 at 96..156 — the escape gate refuses final transforms, so nothing else is ever eligible to fill it", () => {
    const de = buildEscapeDE([canonicalMandelbox()]);
    const view = new DataView(packEscapeGpuParams(de, { itemCount: 1 }));
    expect(view.getFloat32(96, true)).toBe(1);
    expect(view.getFloat32(100, true)).toBe(0);
    expect(view.getFloat32(104, true)).toBe(0);
    expect(view.getFloat32(108, true)).toBe(0);
    expect(view.getFloat32(112, true)).toBe(0);
    expect(view.getFloat32(116, true)).toBe(1);
    expect(view.getFloat32(120, true)).toBe(0);
    expect(view.getFloat32(124, true)).toBe(0);
    expect(view.getFloat32(128, true)).toBe(0);
    expect(view.getFloat32(132, true)).toBe(0);
    expect(view.getFloat32(136, true)).toBe(1);
    expect(view.getFloat32(140, true)).toBe(0);
    expect(view.getFloat32(156, true)).toBe(1); // finalSigmaMin
  });

  it("packs pose ro/right/up/fwd/tanHalf/aspect/pixelEps/raster at their documented offsets, and the documented defaults when no pose is given", () => {
    const de = buildEscapeDE([canonicalMandelbox()]);
    const pose: SurfaceGpuPose = {
      ro: [1.1, 2.2, 3.3],
      right: [1, 0, 0],
      up: [0, 1, 0],
      fwd: [0, 0, -1],
      tanHalf: 0.5773,
      aspect: 1.7778,
      rasterWidth: 640,
      rasterHeight: 360,
      pixelEps: 0.0007,
    };
    const view = new DataView(packEscapeGpuParams(de, { itemCount: 1, pose }));

    expect(view.getFloat32(76, true)).toBe(Math.fround(pose.pixelEps));
    expect(view.getUint32(84, true)).toBe(pose.rasterWidth);
    expect(view.getUint32(88, true)).toBe(pose.rasterHeight);
    expect(view.getFloat32(144, true)).toBe(Math.fround(pose.ro[0]));
    expect(view.getFloat32(148, true)).toBe(Math.fround(pose.ro[1]));
    expect(view.getFloat32(152, true)).toBe(Math.fround(pose.ro[2]));
    expect(view.getFloat32(160, true)).toBe(Math.fround(pose.right[0]));
    expect(view.getFloat32(164, true)).toBe(Math.fround(pose.right[1]));
    expect(view.getFloat32(168, true)).toBe(Math.fround(pose.right[2]));
    expect(view.getFloat32(172, true)).toBe(Math.fround(pose.tanHalf));
    expect(view.getFloat32(176, true)).toBe(Math.fround(pose.up[0]));
    expect(view.getFloat32(180, true)).toBe(Math.fround(pose.up[1]));
    expect(view.getFloat32(184, true)).toBe(Math.fround(pose.up[2]));
    expect(view.getFloat32(188, true)).toBe(Math.fround(pose.aspect));
    expect(view.getFloat32(192, true)).toBe(Math.fround(pose.fwd[0]));
    expect(view.getFloat32(196, true)).toBe(Math.fround(pose.fwd[1]));
    expect(view.getFloat32(200, true)).toBe(Math.fround(pose.fwd[2]));

    const noPose = new DataView(packEscapeGpuParams(de, { itemCount: 1 }));
    expect(noPose.getFloat32(76, true)).toBe(0);
    expect(noPose.getUint32(84, true)).toBe(0);
    expect(noPose.getUint32(88, true)).toBe(0);
    expect(noPose.getFloat32(144, true)).toBe(0);
    expect(noPose.getFloat32(148, true)).toBe(0);
    expect(noPose.getFloat32(152, true)).toBe(0);
    expect(noPose.getFloat32(160, true)).toBe(1);
    expect(noPose.getFloat32(164, true)).toBe(0);
    expect(noPose.getFloat32(168, true)).toBe(0);
    expect(noPose.getFloat32(172, true)).toBe(0);
    expect(noPose.getFloat32(176, true)).toBe(0);
    expect(noPose.getFloat32(180, true)).toBe(1);
    expect(noPose.getFloat32(184, true)).toBe(0);
    expect(noPose.getFloat32(188, true)).toBe(1);
    expect(noPose.getFloat32(192, true)).toBe(0);
    expect(noPose.getFloat32(196, true)).toBe(0);
    expect(noPose.getFloat32(200, true)).toBe(1);
  });

  it("packs the forward map's m rows / t / escParams at the documented 208..271 offsets, a negative weight keeping w and derivGrowth distinguishable", () => {
    const de = buildEscapeDE([negativeWeightMandelbox()]);
    // Sanity pin on the fixture (escape-de.test.ts owns buildEscapeDE's own
    // correctness): w and derivGrowth must differ, or this test could not
    // catch an offset swap between 260 and 264.
    expect(de.w).toBe(-2);
    expect(de.derivGrowth).toBeCloseTo(3, 12);

    const view = new DataView(packEscapeGpuParams(de, { itemCount: 1 }));
    expect(view.getFloat32(208, true)).toBe(Math.fround(de.m[0]));
    expect(view.getFloat32(212, true)).toBe(Math.fround(de.m[1]));
    expect(view.getFloat32(216, true)).toBe(Math.fround(de.m[2]));
    expect(view.getFloat32(220, true)).toBe(Math.fround(de.t[0]));
    expect(view.getFloat32(224, true)).toBe(Math.fround(de.m[3]));
    expect(view.getFloat32(228, true)).toBe(Math.fround(de.m[4]));
    expect(view.getFloat32(232, true)).toBe(Math.fround(de.m[5]));
    expect(view.getFloat32(236, true)).toBe(Math.fround(de.t[1]));
    expect(view.getFloat32(240, true)).toBe(Math.fround(de.m[6]));
    expect(view.getFloat32(244, true)).toBe(Math.fround(de.m[7]));
    expect(view.getFloat32(248, true)).toBe(Math.fround(de.m[8]));
    expect(view.getFloat32(252, true)).toBe(Math.fround(de.t[2]));
    // The kernel reads escParams.x as the chain twist's on-flag now, so
    // the untwisted packer zeroes that lane (the head link's kind was
    // ballast there — never zero — and would have flag-twisted every
    // untwisted session; the packer doc names the catch).
    expect(view.getFloat32(256, true)).toBe(0);
    expect(view.getFloat32(260, true)).toBe(Math.fround(de.w));
    expect(view.getFloat32(264, true)).toBe(Math.fround(de.derivGrowth));
    // The quartet's tail is the chain-level estimate-form flag, 0 on a
    // fold-only chain (the row below is its 1 case).
    expect(view.getFloat32(268, true)).toBe(0);
  });

  it("packs logEstimate at offset 268 — 0 for a fold-only chain, 1 once a POWER link makes the escape super-exponential", () => {
    const folds = buildEscapeDE([canonicalMandelbox(), rotatedBoxfold()]);
    expect(folds.logEstimate).toBe(false);
    expect(
      new DataView(packEscapeGpuParams(folds, { itemCount: 1 })).getFloat32(
        268,
        true,
      ),
    ).toBe(0);

    for (const power of [bulbLink(), qsquareLink()]) {
      const chain = buildEscapeDE([canonicalMandelbox(), power]);
      expect(chain.logEstimate).toBe(true);
      expect(
        new DataView(packEscapeGpuParams(chain, { itemCount: 1 })).getFloat32(
          268,
          true,
        ),
      ).toBe(1);
    }
  });

  it("reads the estimate form off the CHAIN and not the head link — a fold head with a power tail still packs 1", () => {
    // The form is one number per CHAIN: it rides offset 268, read off the
    // links, so a packer that derived it from the flat (head-link) fields
    // would read 0 here and the kernel would march the linear estimate
    // under a super-exponential orbit. The twist flag lane at 256 stays 0
    // for this untwisted chain (the kind-lane hazard the packer doc names).
    const chain = buildEscapeDE([canonicalMandelbox(), bulbLink()]);
    const view = new DataView(packEscapeGpuParams(chain, { itemCount: 1 }));
    expect(view.getFloat32(268, true)).toBe(1);
    expect(view.getFloat32(256, true)).toBe(0);
  });
});

describe("packEscapeGpuMaps (the formula chain)", () => {
  it("packs one GpuMap stride per link, in document order, with the forward rows and the uEscParams quartet", () => {
    const de = buildEscapeDE([canonicalMandelbox(), rotatedBoxfold()]);
    const maps = packEscapeGpuMaps(de);
    expect(maps.length).toBe(2 * SURFACE_GPU_MAP_VEC4 * 4);
    de.links.forEach((link, j) => {
      const base = j * SURFACE_GPU_MAP_VEC4 * 4;
      // r0/r1/r2: the FORWARD linear part's rows, t in the .w lanes.
      expect(Array.from(maps.slice(base, base + 12))).toEqual(
        [
          link.m[0],
          link.m[1],
          link.m[2],
          link.t[0],
          link.m[3],
          link.m[4],
          link.m[5],
          link.t[1],
          link.m[6],
          link.m[7],
          link.m[8],
          link.t[2],
        ].map(Math.fround),
      );
      // p0: the GLSL uEscParams order, so both mirrors read one quartet.
      expect(maps[base + 12]).toBe(link.kind);
      expect(maps[base + 13]).toBe(Math.fround(link.w));
      expect(maps[base + 14]).toBe(Math.fround(link.derivGrowth));
      expect(maps[base + 15]).toBe(0);
      // bnb/p1: inverse-descent lanes this core never reads, zero-packed
      // for layout parity (the affine cores' own contract).
      expect(Array.from(maps.slice(base + 16, base + 24))).toEqual(
        new Array(8).fill(0),
      );
    });
  });

  it("keeps the links DISTINCT — a chain of two different folds packs two different strides", () => {
    const de = buildEscapeDE([canonicalMandelbox(), rotatedBoxfold()]);
    const maps = packEscapeGpuMaps(de);
    const stride = SURFACE_GPU_MAP_VEC4 * 4;
    const head = Array.from(maps.slice(0, stride));
    const tail = Array.from(maps.slice(stride, 2 * stride));
    expect(head).not.toEqual(tail);
    // Specifically the fold KIND lane: mandelbox (3) then boxfold (1), the
    // dispatch every body branches on.
    expect(maps[12]).not.toBe(maps[stride + 12]);
  });

  it("packs a live 3D escape post FORWARD, not as the descent inverse", () => {
    const de = buildEscapeDE([
      { ...canonicalMandelbox(), post: POST_WIRE_AFFINE },
    ]);
    const maps = packEscapeGpuMaps(de);
    expect(SURFACE_GPU_MAP_VEC4 * 4).toBe(40);
    expect(maps.length).toBe(SURFACE_GPU_MAP_VEC4 * 4);
    expect(Array.from(maps.slice(28, 40))).toEqual(POST_WIRE_FORWARD_3);
    expect(Array.from(maps.slice(28, 40))).not.toEqual(POST_WIRE_INVERSE_3);
  });

  it("agrees with the params block's head link — the wire's one redundancy cannot drift", () => {
    const de = buildEscapeDE([canonicalMandelbox(), rotatedBoxfold()]);
    const maps = packEscapeGpuMaps(de);
    const view = new DataView(packEscapeGpuParams(de, { itemCount: 1 }));
    expect(maps[0]).toBe(view.getFloat32(208, true));
    expect(maps[3]).toBe(view.getFloat32(220, true));
    // The kind lane no longer carries the head link: the kernel reads
    // escParams.x as the chain twist's on-flag and the untwisted packer
    // zeroes it (the packer doc names the catch).
    expect(maps[12]).not.toBe(view.getFloat32(256, true));
    expect(view.getFloat32(256, true)).toBe(0);
    expect(maps[13]).toBe(view.getFloat32(260, true));
    expect(maps[14]).toBe(view.getFloat32(264, true));
  });

  it("writes the POWER kinds 4 and 5 in the p0.x lane a fold link uses for 1/2/3 — one dispatch code space for the whole chain", () => {
    const de = buildEscapeDE([canonicalMandelbox(), bulbLink(), qsquareLink()]);
    const maps = packEscapeGpuMaps(de);
    const stride = SURFACE_GPU_MAP_VEC4 * 4;
    expect(maps[12]).toBe(ESCAPE_LINK_MANDELBOX);
    expect(maps[stride + 12]).toBe(ESCAPE_LINK_BULB);
    expect(maps[2 * stride + 12]).toBe(ESCAPE_LINK_QSQUARE);
    // A power link has no fold apparatus, and buildEscapeLink resolves the
    // CLASSIC lengths for it rather than zeros — so the lane a stray
    // sphere-fold read would divide by is never 0 (escape-de.ts's own
    // reason). Squared on the wire, like every other link's.
    expect(maps[stride + 24]).toBe(Math.fround(0.5 * 0.5));
    expect(maps[stride + 25]).toBe(1);
    expect(maps[stride + 26]).toBe(1);
  });

  it("pads to one zero stride rather than an empty array, like packSurfaceGpuMaps", () => {
    const de = buildEscapeDE([canonicalMandelbox()]);
    const empty = packEscapeGpuMaps({ ...de, links: [] });
    expect(empty.length).toBe(SURFACE_GPU_MAP_VEC4 * 4);
    expect(Array.from(empty)).toEqual(
      new Array(SURFACE_GPU_MAP_VEC4 * 4).fill(0),
    );
  });
});

describe("surfaceDeKernelWgsl escape core (core)", () => {
  it("throws when combined with a fold-final lens — the escape gate refuses final transforms, so no shape is pinned", () => {
    expect(() =>
      surfaceDeKernelWgsl(kernelOpts({ core: "escape", lens: true })),
    ).toThrow(/escape core cannot take a fold-final lens/);
  });

  it("still validates width and workgroupSize, even though the forward loop ignores both", () => {
    expect(() =>
      surfaceDeKernelWgsl(kernelOpts({ core: "escape", width: 0 })),
    ).toThrow();
    expect(() =>
      surfaceDeKernelWgsl(kernelOpts({ core: "escape", workgroupSize: 0 })),
    ).toThrow();
  });

  it("mode 'eval' emits the forward-loop body once, reads its chain from the maps binding, and carries none of the fold/affine descent markers", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ mode: "eval", core: "escape" }),
    );
    expect(wgsl).toContain("fn evalQueries");
    expect(
      wgsl.split("fn surfaceDE(pIn: vec3f, cutoff: f32, li: u32)").length,
    ).toBe(2);
    expect(wgsl).toContain("dr = L.p0.z * localL * dr + 1.0");
    // The formula chain rides the maps storage binding — one
    // GpuMap per link — and the head link's params block stays declared
    // as frozen layout ballast the body no longer reads.
    expect(wgsl).toContain(
      "@group(0) @binding(1) var<storage, read> maps: array<GpuMap>;",
    );
    expect(wgsl).toContain("struct GpuMap {");
    expect(wgsl).toContain("escM0: vec3f");
    expect(wgsl).toContain("escT0: f32");
    expect(wgsl).toContain("escParams: vec4f");
    for (const marker of [
      "mapApply",
      "stepSector",
      "frontierIx",
      "fcX",
      "refinedCert",
      "surfaceDECore",
    ]) {
      expect(wgsl).not.toContain(marker);
    }
  });

  it("mode 'eval' CYCLES through the chain: maxDepth * mapCount single-link steps, slot i mod n, the offset and the bailout test after EACH link", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ mode: "eval", core: "escape" }),
    );
    // A PASS is one full cycle, so maxDepth keeps meaning "how many times
    // is each link applied" (escape-de.ts's A PASS IS ONE FULL CYCLE).
    expect(wgsl).toContain("let n = params.mapCount;");
    expect(wgsl).toContain("let steps = params.maxDepth * n;");
    expect(wgsl).toContain("let L = maps[link];");
    // The cycle's wrap — slot i mod n without an integer division.
    expect(wgsl).toContain("link++;");
    expect(wgsl).toContain("if (link == n) {");
    // The bailout test sits at the head of the SINGLE-LINK step, and the
    // Mandelbrot offset lands per link — never once per pass (chaining
    // fattens the set to 37.1% of the bailout ball at six links, against
    // cycling's 0.2%). The link's own output is `f` in a `let`, which the
    // chain twist then conditionally rotates onto the hoisted anchor
    // (the untwisted else runs the original line verbatim).
    expect(wgsl).toContain("let f = linkPostForward(L, L.p0.y * y);");
    expect(wgsl).toContain("if (params.escParams.x != 0.0) {");
    expect(wgsl).toContain(") + twistAnchor;");
    // The per-step escape test reads the ORBIT BAILOUT lane, not the
    // (twist-grown) marching ball.
    expect(wgsl).toContain("if (r > params.escapeRadius) {");
  });

  it("mode 'eval' folds the query into the kaleidoscope's wedge ONCE before the orbit, dihedrally", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ mode: "eval", core: "escape" }),
    );
    expect(wgsl).toContain("fn foldQuerySector(p: vec3f) -> vec3f {");
    // Order 1 returns the point untouched — what keeps an unsymmetrised
    // document bit-identical to the pre-chain kernel.
    expect(wgsl).toContain("if (params.symOrder <= 1u) {\n    return p;");
    // DIHEDRAL: a rotation back to the wedge AND a mirror (the abs). A
    // rotate-only fold is discontinuous across seams and has no Lipschitz
    // bound at all (escape-de.ts's KALEIDOSCOPE IS FREE section).
    expect(wgsl).toContain("let turn = round(atan2(b, a) / sector) * sector;");
    expect(wgsl).toContain("let fb = abs(b * c - a * s);");
    // Seeded AND offset by the folded point, so the set is exactly
    // g^-1(M) rather than a rotated smear of it.
    expect(wgsl).toContain("let q = foldQuerySector(pIn);");
  });

  it("mode 'march' keeps the same absence set, and rays 'unproject' composes normally with ShadeParams at binding 4", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ mode: "march", core: "escape" }),
    );
    expect(wgsl).toContain("fn marchRays");
    for (const marker of [
      "mapApply",
      "stepSector",
      "frontierIx",
      "fcX",
      "refinedCert",
      "surfaceDECore",
    ]) {
      expect(wgsl).not.toContain(marker);
    }

    const unprojected = surfaceDeKernelWgsl(
      kernelOpts({ mode: "march", core: "escape", rays: "unproject" }),
    );
    expect(unprojected).toContain("fn marchRays");
    expect(unprojected).toContain("shade.invProjView");
    expect(unprojected).toContain(
      "@group(0) @binding(4) var<uniform> shade: ShadeParams;",
    );
  });

  it("mode 'shade' emits the escape hit-info once, with the escape fraction as trap, over the full shading interface", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", core: "escape" }),
    );
    expect(wgsl).toContain("fn shadeRays");
    expect(wgsl).toContain("escapedAt = i");
    // The CONTINUOUS escape count — the raw integer read as
    // confetti under a palette once the object stopped being a blob.
    // Normalized by the PASS budget and not the single-link step budget
    // (mirroring the GLSL arm): escapedAt counts single-link steps
    // and an orbit escapes after a handful of them however long the chain
    // is, so dividing by a budget that multiplies by the link count painted
    // a six-link chain inside the darkest fifth of its palette.
    expect(wgsl).toContain("(f32(escapedAt) - escFrac) / f32(params.maxDepth)");
    expect(wgsl).not.toContain("(f32(escapedAt) - escFrac) / f32(steps)");
    // Only the denominator moved: the loop bound and the escaped test stay
    // the per-link step budget.
    expect(wgsl).toContain("let steps = params.maxDepth * n;");
    expect(wgsl).toContain("if (escapedAt < steps) {");
    // The constant-factor arm is the fold family's, and the power links
    // moved it behind the power arm rather than changing it.
    expect(wgsl).toContain("} else if (growth > 1.0) {");
    // ...and the growth rate the fraction divides by is the link that
    // actually produced the escaping radius, not a fixed uniform.
    expect(wgsl).toContain("growth = L.p0.z;");
    expect(wgsl).toContain("let q = foldQuerySector(p);");
    expect(wgsl.split("fn surfaceDEHitInfo(").length).toBe(2);
    expect(wgsl).toContain(
      "@group(0) @binding(5) var<storage, read> shadeMaps: array<vec4f>;",
    );
    expect(wgsl).toContain(
      "@group(0) @binding(6) var<storage, read_write> colorOut: array<u32>;",
    );
    expect(wgsl).toContain(
      "@group(0) @binding(7) var lutTex: texture_2d<f32>;",
    );
    expect(wgsl).toContain("@group(0) @binding(8) var lutSamp: sampler;");
    expect(wgsl).not.toContain("fn surfaceDEProbe");
  });

  it("ignores width, sharedFrontier and bnbStage2 — all producing identical eval source", () => {
    const base = surfaceDeKernelWgsl(
      kernelOpts({ mode: "eval", core: "escape", width: 4 }),
    );
    expect(
      surfaceDeKernelWgsl(
        kernelOpts({ mode: "eval", core: "escape", width: 12 }),
      ),
    ).toBe(base);
    expect(
      surfaceDeKernelWgsl(
        kernelOpts({ mode: "eval", core: "escape", sharedFrontier: true }),
      ),
    ).toBe(base);
    expect(
      surfaceDeKernelWgsl(
        kernelOpts({ mode: "eval", core: "escape", bnbStage2: true }),
      ),
    ).toBe(base);
  });

  it("ignores shadeDeWidth in shade mode too — no probe descent for a forward loop with nothing to narrow", () => {
    const shadeBase = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", core: "escape" }),
    );
    expect(
      surfaceDeKernelWgsl(
        kernelOpts({ mode: "shade", core: "escape", shadeDeWidth: 1 }),
      ),
    ).toBe(shadeBase);
    expect(
      surfaceDeKernelWgsl(
        kernelOpts({ mode: "shade", core: "escape", shadeDeWidth: 12 }),
      ),
    ).toBe(shadeBase);
  });

  it("guards the fold pair behind kind < 4u in BOTH bodies, and dispatches the two power maps past it", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", core: "escape" }),
    );
    // The value body and the hit-info body each carry the guard: the fold
    // pair is exhaustive by NEGATION over {1, 2, 3}, so an unguarded kind
    // 4 satisfies both `!= 2u` and `!= 1u` and runs BOTH folds.
    expect(wgsl.split("if (kind < 4u) {").length).toBe(3);
    expect(wgsl.split("} else if (kind == 4u) {").length).toBe(3);
    // The triplex power's local factor and the quaternion square's, in the
    // value body only — the hit-info body tracks no dr (colors-only).
    expect(wgsl).toContain("localL = 8.0 * (r2y * r2y * r2y * sqrt(r2y));");
    expect(wgsl).toContain("localL = 2.0 * length(y);");
    expect(wgsl.split("y = bulbPow8(").length).toBe(3);
    expect(
      wgsl.split(
        "y = vec3f(y.x * y.x - y.y * y.y - y.z * y.z, 2.0 * y.x * y.y, 2.0 * y.x * y.z);",
      ).length,
    ).toBe(3);
  });

  it("reads the chain's estimate form off escParams.w — linear r/dr at 0, the Böttcher form at 1, with the inside exit below r = 1", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ mode: "eval", core: "escape" }),
    );
    expect(wgsl).toContain(
      "if (params.escParams.w == 0.0) {\n    return r / dr;",
    );
    // `ln r` is negative below 1 and a negative estimate marches the
    // tracer backwards, so the converging orbit's exit is 0 — the bulb
    // core's identical closing pair.
    expect(wgsl).toContain("if (r <= 1.0) {\n    return 0.0;\n  }");
    expect(wgsl).toContain("return 0.5 * r * log(r) / dr;");
  });

  it("picks the trap's interpolant by the DEGREE of the link that produced the terminal radius", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", core: "escape" }),
    );
    // 0 for a fold — asymptotically affine, no exponent to multiply — so a
    // fold-only chain still reads the constant-factor arm at every step.
    expect(wgsl).toContain("var lastPower = 0.0;");
    expect(wgsl).toContain(
      "lastPower = select(select(0.0, 2.0, kind == 5u), 8.0, kind == 4u);",
    );
    // The power arm is the bulb core's own expression with the link's
    // degree in place of its baked-in 8. A pre-scaled power link has
    // growth < 1, so without it the constant-factor guard fires and the
    // trap degenerates to the raw integer step function.
    expect(wgsl).toContain(
      "escFrac = clamp(log(log(r) / log(params.boundingRadius)) / log(lastPower), 0.0, 1.0);",
    );
  });

  it("emits ONE bulbPow8, character for character the bulb core's — the escape chain's kind-4 link and the bulb core share the definition rather than copying it", () => {
    const grab = (src: string): string => {
      const start = src.indexOf("fn bulbPow8(");
      expect(start).toBeGreaterThan(-1);
      return src.slice(start, src.indexOf("\n}", start) + 2);
    };
    const escape = surfaceDeKernelWgsl(kernelOpts({ core: "escape" }));
    const bulb = surfaceDeKernelWgsl(kernelOpts({ core: "bulb" }));
    expect(escape.split("fn bulbPow8(").length).toBe(2);
    expect(bulb.split("fn bulbPow8(").length).toBe(2);
    expect(grab(escape)).toBe(grab(bulb));
  });

  it("emits it even when no link could be a power map — the source is memoized on the CODEGEN CONFIG, so the chain's contents must not reach the text", () => {
    // Dead code the compiler drops. Narrowing it to chains that carry a
    // kind-4 link would key two different kernels to one cache entry,
    // which is why the emission is unconditional for this core.
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ mode: "eval", core: "escape" }),
    );
    expect(wgsl).toContain("fn bulbPow8(");
  });

  it("leaves the DESCENT cores' source untouched — no bulbPow8 anywhere in an affine or fold kernel", () => {
    for (const core of ["affine", "fold", "affine4", "fold4"] as const) {
      for (const mode of ["eval", "march", "shade"] as const) {
        const wgsl = surfaceDeKernelWgsl(kernelOpts({ mode, core }));
        expect(wgsl).not.toContain("bulbPow8");
        expect(wgsl).not.toContain("kind < 4u");
      }
    }
  });

  it("surfaceGpuWorkgroupBytes returns 0 for core 'escape' even under sharedFrontier — the forward loop has no frontier concept", () => {
    expect(
      surfaceGpuWorkgroupBytes({
        core: "escape",
        width: 12,
        workgroupSize: 32,
        sharedFrontier: true,
      }),
    ).toBe(0);
  });
});

/** The quaternion-square link -- EscapeLinkKind 5, chained behind
 * escape4Mandelbox() below the lone-power-map refusal, at the pre-scale
 * escape-de.ts's own POWER LINKS table measures a renderable object at. */
function escape4QsquareLink(): Transform {
  return {
    id: 3,
    position: [0.1, 0, -0.05],
    rotation: [0, 0, 0],
    scale: [0.4, 0.4, 0.4],
    variations: [{ type: "qsquare", weight: 1 }],
  };
}

describe("packEscape4GpuParams byte length", () => {
  it("returns SURFACE_GPU_PARAMS4_ESCAPE_BYTES (576) without a ground plane and SURFACE_GPU_PARAMS4_PLANE_BYTES (624) with one", () => {
    expect(SURFACE_GPU_PARAMS4_ESCAPE_BYTES).toBe(576);
    expect(SURFACE_GPU_PARAMS4_PLANE_BYTES).toBe(624);
    const de = buildEscapeDE4([escape4Mandelbox(), escape4RotatedBoxfold()]);
    const plain = packEscape4GpuParams(de, view4(), { itemCount: 1 });
    expect(plain).toBeInstanceOf(ArrayBuffer);
    expect(plain.byteLength).toBe(SURFACE_GPU_PARAMS4_ESCAPE_BYTES);
    const gp: SurfaceGpuGroundPlane = {
      y: 0,
      fadeStart: 1,
      fadeEnd: 2,
      ballCenter: [0, 0, 0],
      ballRadius: 1,
      albedo: [1, 1, 1],
    };
    const withPlane = packEscape4GpuParams(de, view4(), { itemCount: 1 }, gp);
    expect(withPlane.byteLength).toBe(SURFACE_GPU_PARAMS4_PLANE_BYTES);
  });
});

describe("packEscape4GpuParams frozen-block scalars", () => {
  it("packs focusDepth at offset 92 without growing the escape4 ABI", () => {
    const de = buildEscapeDE4([escape4Mandelbox(), escape4RotatedBoxfold()]);
    const view = new DataView(
      packEscape4GpuParams(de, view4(), {
        itemCount: 1,
        focusDepth: 8.5,
      }),
    );
    expect(view.getFloat32(92, true)).toBe(Math.fround(8.5));
    expect(view.byteLength).toBe(SURFACE_GPU_PARAMS4_ESCAPE_BYTES);
  });

  it("packs the bailout ball at boundingRadius (12), the orbit bailout at escapeRadius (16), ESCAPE_STEP_SCALE (20), the link count at mapCount (48) and maxDepth (52, overridable by run.maxDepth)", () => {
    const de = buildEscapeDE4([escape4Mandelbox(), escape4RotatedBoxfold()]);
    const view = new DataView(
      packEscape4GpuParams(de, view4(), { itemCount: 1 }),
    );
    expect(view.getFloat32(12, true)).toBe(Math.fround(de.boundingRadius));
    // The ORBIT BAILOUT — the 3D escape packer's rule (the value body's
    // per-step test, which may not read the twist-grown marching ball).
    expect(view.getFloat32(16, true)).toBe(Math.fround(ESCAPE_TIME_RADIUS));
    expect(view.getFloat32(20, true)).toBe(Math.fround(ESCAPE_STEP_SCALE));
    expect(view.getUint32(48, true)).toBe(de.links.length);
    expect(view.getUint32(48, true)).toBe(2);
    expect(view.getUint32(52, true)).toBe(ESCAPE_TIME_ITERATIONS);

    const clamped = new DataView(
      packEscape4GpuParams(de, view4(), { itemCount: 1, maxDepth: 12 }),
    );
    expect(clamped.getUint32(52, true)).toBe(12);
  });

  it("packs the slice-adjusted radius at offset 24 as sqrt(R^2 - w0^2) for a nonzero w0", () => {
    const de = buildEscapeDE4([escape4Mandelbox(), escape4RotatedBoxfold()]);
    const R = de.boundingRadius;
    const w0 = 0.3 * R;
    const view = new DataView(
      packEscape4GpuParams(de, view4({ w0 }), { itemCount: 1 }),
    );
    expect(view.getFloat32(24, true)).toBe(
      Math.fround(Math.sqrt(R * R - w0 * w0)),
    );
  });

  it("packs symOrder at 40 and symPlane at 44 in SYM_PLANE_CODE4's six-plane code -- a w-plane packs its own code, not the descents' collapsed 0", () => {
    expect(SYM_PLANE_CODE4.xw).toBe(3);
    const chain = [escape4Mandelbox(), escape4RotatedBoxfold()];
    const de = buildEscapeDE4(chain, null, { order: 5, plane: "xw" });
    const view = new DataView(
      packEscape4GpuParams(de, view4(), { itemCount: 1 }),
    );
    expect(view.getUint32(40, true)).toBe(5);
    expect(view.getUint32(44, true)).toBe(3);
  });

  it("packs w0 (416), sliceHalfW as 0 (420, a forward orbit cannot thread a segment), visRadius4 as R (428) and radiusInvRange as 1/R (452)", () => {
    const de = buildEscapeDE4([escape4Mandelbox(), escape4RotatedBoxfold()]);
    const R = de.boundingRadius;
    const view = new DataView(
      packEscape4GpuParams(de, view4({ w0: 0.37 }), { itemCount: 1 }),
    );
    expect(view.getFloat32(416, true)).toBe(Math.fround(0.37));
    expect(view.getFloat32(420, true)).toBe(0);
    expect(view.getFloat32(428, true)).toBe(Math.fround(R));
    expect(view.getFloat32(452, true)).toBe(Math.fround(1 / R));
  });

  it("packs logEstimate at offset 464 -- 0 for a fold-only chain, 1 once a qsquare link is present", () => {
    const folds = buildEscapeDE4([escape4Mandelbox(), escape4RotatedBoxfold()]);
    expect(folds.logEstimate).toBe(false);
    expect(
      new DataView(
        packEscape4GpuParams(folds, view4(), { itemCount: 1 }),
      ).getFloat32(464, true),
    ).toBe(0);

    const withPower = buildEscapeDE4([
      escape4Mandelbox(),
      escape4QsquareLink(),
    ]);
    expect(withPower.logEstimate).toBe(true);
    expect(
      new DataView(
        packEscape4GpuParams(withPower, view4(), { itemCount: 1 }),
      ).getFloat32(464, true),
    ).toBe(1);
  });
});

describe("packEscape4GpuParams stepBack4/final4M identity and the rotor transpose", () => {
  it("packs stepBack4 (272..335) and final4M (336..399) as identity -- no sector sweep, no lens", () => {
    const de = buildEscapeDE4([escape4Mandelbox(), escape4RotatedBoxfold()]);
    const view = new DataView(
      packEscape4GpuParams(de, view4(), { itemCount: 1 }),
    );
    for (const base of [272, 336]) {
      for (let r = 0; r < 4; r++) {
        expect(view.getFloat32(base + r * 20, true)).toBe(1); // diagonal
      }
      // A sample of off-diagonal entries: zero-init, never written.
      expect(view.getFloat32(base + 4, true)).toBe(0);
      expect(view.getFloat32(base + 8, true)).toBe(0);
      expect(view.getFloat32(base + 16, true)).toBe(0);
    }
  });

  it("packs the rotor rows at 208..271 as the TRANSPOSE of the passed row-major rotor", () => {
    const de = buildEscapeDE4([escape4Mandelbox(), escape4RotatedBoxfold()]);
    // Sixteen distinct values so a row/column mixup cannot hide behind a
    // repeated entry -- the same recipe packSurface4GpuParams's own rotor
    // test uses.
    const rotor = Array.from({ length: 16 }, (_, i) => i + 1);
    const view = new DataView(
      packEscape4GpuParams(de, view4({ rotor }), { itemCount: 1 }),
    );
    for (let i = 0; i < 4; i++) {
      const at = 208 + i * 16;
      expect(view.getFloat32(at, true)).toBe(rotor[i]);
      expect(view.getFloat32(at + 4, true)).toBe(rotor[4 + i]);
      expect(view.getFloat32(at + 8, true)).toBe(rotor[8 + i]);
      expect(view.getFloat32(at + 12, true)).toBe(rotor[12 + i]);
    }
  });
});

describe("packEscape4GpuParams slab refusal and ground-plane block", () => {
  it("throws for a nonzero sliceHalfW -- a forward orbit cannot thread a segment", () => {
    const de = buildEscapeDE4([escape4Mandelbox(), escape4RotatedBoxfold()]);
    expect(() =>
      packEscape4GpuParams(de, view4({ sliceHalfW: 0.05 }), { itemCount: 1 }),
    ).toThrow(/slab/);
    expect(() =>
      packEscape4GpuParams(de, view4({ sliceHalfW: 0 }), { itemCount: 1 }),
    ).not.toThrow();
  });

  it("lands the ground-plane block at 576..623 without disturbing 0..575", () => {
    const de = buildEscapeDE4([escape4Mandelbox(), escape4RotatedBoxfold()]);
    const gp: SurfaceGpuGroundPlane = {
      y: 0.125,
      fadeStart: 1.5,
      fadeEnd: 4.5,
      ballCenter: [0.25, -0.5, 0.75],
      ballRadius: 1.25,
      albedo: [0.375, 0.625, 0.875],
    };
    const plain = new Uint8Array(
      packEscape4GpuParams(de, view4(), { itemCount: 4 }),
    );
    const buf = packEscape4GpuParams(de, view4(), { itemCount: 4 }, gp);
    expect(buf.byteLength).toBe(SURFACE_GPU_PARAMS4_PLANE_BYTES);
    expect(new Uint8Array(buf, 0, SURFACE_GPU_PARAMS4_ESCAPE_BYTES)).toEqual(
      plain,
    );
    const view = new DataView(buf);
    expect(view.getFloat32(576, true)).toBe(Math.fround(gp.y));
    expect(view.getFloat32(580, true)).toBe(Math.fround(gp.fadeStart));
    expect(view.getFloat32(584, true)).toBe(Math.fround(gp.fadeEnd));
    expect(view.getFloat32(588, true)).toBe(Math.fround(gp.ballRadius));
    expect(view.getFloat32(592, true)).toBe(Math.fround(gp.ballCenter[0]));
    expect(view.getFloat32(596, true)).toBe(Math.fround(gp.ballCenter[1]));
    expect(view.getFloat32(600, true)).toBe(Math.fround(gp.ballCenter[2]));
    expect(view.getFloat32(608, true)).toBe(Math.fround(gp.albedo[0]));
    expect(view.getFloat32(612, true)).toBe(Math.fround(gp.albedo[1]));
    expect(view.getFloat32(616, true)).toBe(Math.fround(gp.albedo[2]));
  });
});

describe("packEscape4GpuMaps", () => {
  it("packs one 56-float GpuMap4 stride per link: 16 forward matrix entries, translation at 16..19, (kind, w, derivGrowth) at 20..22, squared radii + wall at 32..34, every other pre-post lane 0", () => {
    const de = buildEscapeDE4([escape4Mandelbox(), escape4RotatedBoxfold()]);
    const stride = SURFACE_GPU_MAP4_VEC4 * 4;
    // 36 -> 56: the per-link POST-AFFINE lane (forward rows + translation,
    // the escape packer's own lane meaning) appended at the struct's end.
    expect(stride).toBe(56);
    const maps = packEscape4GpuMaps(de);
    expect(maps.length).toBe(2 * stride);
    de.links.forEach((link, j) => {
      const base = j * stride;
      for (let i = 0; i < 16; i++) {
        expect(maps[base + i]).toBe(Math.fround(link.m[i]));
      }
      expect(maps[base + 16]).toBe(Math.fround(link.t[0]));
      expect(maps[base + 17]).toBe(Math.fround(link.t[1]));
      expect(maps[base + 18]).toBe(Math.fround(link.t[2]));
      expect(maps[base + 19]).toBe(Math.fround(link.t[3]));
      expect(maps[base + 20]).toBe(link.kind);
      expect(maps[base + 21]).toBe(Math.fround(link.w));
      expect(maps[base + 22]).toBe(Math.fround(link.derivGrowth));
      expect(maps[base + 32]).toBe(Math.fround(link.minRadius2));
      expect(maps[base + 33]).toBe(Math.fround(link.fixedRadius2));
      expect(maps[base + 34]).toBe(Math.fround(link.boxLimit));
      // Every other lane -- 23..31 and 35 -- is 0: the "one layout, lanes
      // a core may ignore" contract the 4D descent cores already ride.
      for (const lane of [23, 24, 25, 26, 27, 28, 29, 30, 31, 35]) {
        expect(maps[base + lane]).toBe(0);
      }
    });
  });

  it("keeps the links DISTINCT -- a chain of two different links (a fold and a POWER map) packs two different strides", () => {
    const de = buildEscapeDE4([escape4Mandelbox(), escape4QsquareLink()]);
    const maps = packEscape4GpuMaps(de);
    const stride = SURFACE_GPU_MAP4_VEC4 * 4;
    const head = Array.from(maps.slice(0, stride));
    const tail = Array.from(maps.slice(stride, 2 * stride));
    expect(head).not.toEqual(tail);
    expect(maps[20]).not.toBe(maps[stride + 20]);
  });

  it("packs a lifted 4D escape post FORWARD at the GpuMap4 tail", () => {
    const de = buildEscapeDE4([
      { ...escape4Mandelbox(), post: POST_WIRE_AFFINE },
    ]);
    const maps = packEscape4GpuMaps(de);
    expect(SURFACE_GPU_MAP4_VEC4 * 4).toBe(56);
    expect(maps.length).toBe(SURFACE_GPU_MAP4_VEC4 * 4);
    expect(Array.from(maps.slice(36, 56))).toEqual(POST_WIRE_FORWARD_4);
    expect(Array.from(maps.slice(36, 56))).not.toEqual(POST_WIRE_INVERSE_4);
  });

  it("pads to one zero stride rather than an empty array, like packEscapeGpuMaps", () => {
    const de = buildEscapeDE4([escape4Mandelbox(), escape4RotatedBoxfold()]);
    const empty = packEscape4GpuMaps({ ...de, links: [] });
    const stride = SURFACE_GPU_MAP4_VEC4 * 4;
    expect(empty.length).toBe(stride);
    expect(Array.from(empty)).toEqual(new Array(stride).fill(0));
  });
});

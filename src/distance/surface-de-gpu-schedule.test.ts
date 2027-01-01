import {
  type SurfaceGpuGroundPlane,
  packSurfaceGpuParams,
} from "./surface-de-gpu-pack";
import { buildSurfaceDE } from "./surface-de-build";
import {
  condensationTransforms,
  view4,
  kernelOpts,
  withSchedule3,
  withSchedule4,
  CONDENSATION_SPHERE,
  CONDENSATION_BOX,
} from "./surface-de-gpu.fixture";
import type { SurfaceDE } from "../bounds/surface-de-state";
import { packSurfaceGpuMaps, packSurfaceGpuMaps4 } from "./surface-de-gpu-maps";
import { buildSurfaceDE4 } from "./surface-de-build-4d";
import type { SurfaceDE4 } from "../bounds/surface-de-state-4d";
import { packSurface4GpuParams } from "./surface-de-gpu-pack4";
import { surfaceDeKernelWgsl } from "./surface-de-gpu";
import {
  SURFACE_GPU_PARAMS_SCHEDULE_BYTES,
  SURFACE_GPU_PARAMS_BALLOON_SCHEDULE_BYTES,
  SURFACE_GPU_PARAMS_PLANE_SCHEDULE_BYTES,
  SURFACE_GPU_PARAMS4_SCHEDULE_BYTES,
  SURFACE_GPU_PARAMS4_BALLOON_SCHEDULE_BYTES,
  SURFACE_GPU_PARAMS4_PLANE_SCHEDULE_BYTES,
  SURFACE_GPU_MAP_VEC4,
  SURFACE_GPU_PARAMS_SCHEDULE_CONDENSATION_BYTES,
  SURFACE_GPU_MAP4_VEC4,
  SURFACE_GPU_PARAMS4_SCHEDULE_CONDENSATION_BYTES,
  SURFACE_GPU_PARAMS_BALLOON_SCHEDULE_CONDENSATION_BYTES,
  SURFACE_GPU_PARAMS_PLANE_SCHEDULE_CONDENSATION_BYTES,
  SURFACE_GPU_PARAMS4_BALLOON_SCHEDULE_CONDENSATION_BYTES,
  SURFACE_GPU_PARAMS4_PLANE_SCHEDULE_CONDENSATION_BYTES,
  SURFACE_GPU_CHAOS_BYTES,
  SURFACE_GPU_PARAMS_CHAOS_BYTES,
  SURFACE_GPU_PARAMS4_CHAOS_BYTES,
  SURFACE_GPU_PARAMS_SCHEDULE_CONDENSATION_CHAOS_BYTES,
  SURFACE_GPU_PARAMS4_SCHEDULE_CONDENSATION_CHAOS_BYTES,
} from "./surface-de-gpu-layout";

describe("hybrid schedule GPU ABI", () => {
  const balloon = {
    center: [0.1, -0.2, 0.3] as [number, number, number],
    rho: 1.5,
    R: 2.5,
    far: 3.5,
  };
  const groundPlane: SurfaceGpuGroundPlane = {
    y: -1,
    fadeStart: 2,
    fadeEnd: 3,
    ballCenter: [0, 0, 0],
    ballRadius: 2,
    albedo: [0.2, 0.3, 0.4],
  };

  it("keeps zero/empty schedules on the exact legacy bytes and source", () => {
    const plain3 = buildSurfaceDE([condensationTransforms()[0]]);
    const empty3: SurfaceDE = {
      ...plain3,
      schedule: {
        maps: [],
        depth: 0,
        bounds: [
          {
            center: plain3.boundCenter,
            radius: plain3.boundingRadius,
            escapeRadius: plain3.escapeRadius,
          },
        ],
      },
    };
    expect(packSurfaceGpuParams(empty3, { itemCount: 2 })).toEqual(
      packSurfaceGpuParams(plain3, { itemCount: 2 }),
    );
    expect(packSurfaceGpuMaps(empty3)).toEqual(packSurfaceGpuMaps(plain3));

    const plain4 = buildSurfaceDE4([condensationTransforms()[0]]);
    const empty4: SurfaceDE4 = {
      ...plain4,
      schedule: {
        maps: [],
        depth: 0,
        bounds: [
          { radius: plain4.boundingRadius, escapeRadius: plain4.escapeRadius },
        ],
      },
    };
    expect(packSurface4GpuParams(empty4, view4(), { itemCount: 2 })).toEqual(
      packSurface4GpuParams(plain4, view4(), { itemCount: 2 }),
    );
    expect(packSurfaceGpuMaps4(empty4)).toEqual(packSurfaceGpuMaps4(plain4));

    for (const core of ["fold", "affine", "fold4", "affine4"] as const) {
      const legacy = surfaceDeKernelWgsl(
        kernelOpts({ mode: "shade", core, width: 4 }),
      );
      expect(
        surfaceDeKernelWgsl(
          kernelOpts({
            mode: "shade",
            core,
            width: 4,
            schedule: { mapCount: 1, scheduleMapCount: 0 },
          }),
        ),
      ).toBe(legacy);
    }
  });

  it("appends controls and five clamped bounds after every 3D/4D feature tail", () => {
    const base3 = buildSurfaceDE([condensationTransforms()[0]]);
    const scheduled3 = withSchedule3(base3);
    const p3 = new DataView(packSurfaceGpuParams(scheduled3, { itemCount: 1 }));
    expect(p3.byteLength).toBe(SURFACE_GPU_PARAMS_SCHEDULE_BYTES);
    expect(p3.getFloat32(0, true)).toBe(4);
    expect(p3.getFloat32(4, true)).toBe(5);
    expect(p3.getFloat32(8, true)).toBe(6);
    expect(p3.getFloat32(12, true)).toBe(11);
    expect(p3.getFloat32(16, true)).toBe(22);
    expect(p3.getUint32(48, true)).toBe(base3.maps.length);
    expect(p3.getUint32(288, true)).toBe(2);
    expect(p3.getUint32(292, true)).toBe(2);
    expect(Array.from(new Float32Array(p3.buffer, 304, 4))).toEqual([
      1, 2, 3, 7,
    ]);
    expect(p3.getFloat32(380, true)).toBeCloseTo(base3.boundingRadius, 6);
    expect(
      packSurfaceGpuParams(scheduled3, { itemCount: 1 }, balloon).byteLength,
    ).toBe(SURFACE_GPU_PARAMS_BALLOON_SCHEDULE_BYTES);
    expect(
      packSurfaceGpuParams(scheduled3, { itemCount: 1 }, null, groundPlane)
        .byteLength,
    ).toBe(SURFACE_GPU_PARAMS_PLANE_SCHEDULE_BYTES);

    const base4 = buildSurfaceDE4([condensationTransforms()[0]]);
    const scheduled4 = withSchedule4(base4);
    const p4 = new DataView(
      packSurface4GpuParams(scheduled4, view4(), { itemCount: 1 }),
    );
    expect(p4.byteLength).toBe(SURFACE_GPU_PARAMS4_SCHEDULE_BYTES);
    expect(p4.getFloat32(12, true)).toBe(11);
    expect(p4.getFloat32(16, true)).toBe(22);
    expect(p4.getUint32(576, true)).toBe(2);
    expect(p4.getUint32(580, true)).toBe(2);
    expect(Array.from(new Float32Array(p4.buffer, 592, 4))).toEqual([
      0, 0, 0, 7,
    ]);
    expect(p4.getFloat32(668, true)).toBeCloseTo(base4.boundingRadius, 6);
    expect(
      packSurface4GpuParams(scheduled4, view4(), { itemCount: 1 }, balloon)
        .byteLength,
    ).toBe(SURFACE_GPU_PARAMS4_BALLOON_SCHEDULE_BYTES);
    expect(
      packSurface4GpuParams(
        scheduled4,
        view4(),
        { itemCount: 1 },
        null,
        groundPlane,
      ).byteLength,
    ).toBe(SURFACE_GPU_PARAMS4_PLANE_SCHEDULE_BYTES);
  });

  it("places B between A and condensation emitters and keeps shade selectors A-relative", () => {
    const options = {
      condensationDepthBand: { minDepth: 1, maxDepth: 3 },
    };
    const base3 = buildSurfaceDE(
      condensationTransforms(),
      null,
      undefined,
      options,
    );
    const scheduled3 = withSchedule3(base3);
    const maps3 = packSurfaceGpuMaps(scheduled3);
    const b3 = base3.maps.length * SURFACE_GPU_MAP_VEC4 * 4;
    expect(maps3[b3 + 15]).toBe(0);
    expect(Array.from(maps3.slice(b3 + 24, b3 + 27))).toEqual([0.5, 1, 1]);
    const emitter3 =
      (base3.maps.length + scheduled3.schedule!.maps.length) *
      SURFACE_GPU_MAP_VEC4 *
      4;
    expect(maps3[emitter3 + 13]).toBe(
      base3.condensation!.emitters[0].shadeIndex,
    );
    expect(maps3[emitter3 + 14]).toBe(
      base3.condensation!.emitters[0].shadeIndex - base3.maps.length,
    );
    const params3 = new DataView(
      packSurfaceGpuParams(scheduled3, { itemCount: 1 }),
    );
    expect(params3.byteLength).toBe(
      SURFACE_GPU_PARAMS_SCHEDULE_CONDENSATION_BYTES,
    );
    expect(params3.getUint32(288, true)).toBe(
      base3.condensation!.emitters.length,
    );
    expect(params3.getUint32(304, true)).toBe(scheduled3.schedule!.maps.length);

    const base4 = buildSurfaceDE4(
      condensationTransforms(),
      null,
      undefined,
      options,
    );
    const scheduled4 = withSchedule4(base4);
    const maps4 = packSurfaceGpuMaps4(scheduled4);
    const b4 = base4.maps.length * SURFACE_GPU_MAP4_VEC4 * 4;
    expect(maps4[b4 + 23]).toBe(0);
    const emitter4 =
      (base4.maps.length + scheduled4.schedule!.maps.length) *
      SURFACE_GPU_MAP4_VEC4 *
      4;
    expect(maps4[emitter4 + 21]).toBe(
      base4.condensation!.emitters[0].shadeIndex,
    );
    expect(maps4[emitter4 + 22]).toBe(
      base4.condensation!.emitters[0].shadeIndex - base4.maps.length,
    );
    const params4 = new DataView(
      packSurface4GpuParams(scheduled4, view4(), { itemCount: 1 }),
    );
    expect(params4.byteLength).toBe(
      SURFACE_GPU_PARAMS4_SCHEDULE_CONDENSATION_BYTES,
    );
    expect(params4.getUint32(576, true)).toBe(
      base4.condensation!.emitters.length,
    );
    expect(params4.getUint32(592, true)).toBe(scheduled4.schedule!.maps.length);

    expect(
      packSurfaceGpuParams(scheduled3, { itemCount: 1 }, balloon).byteLength,
    ).toBe(SURFACE_GPU_PARAMS_BALLOON_SCHEDULE_CONDENSATION_BYTES);
    expect(
      packSurfaceGpuParams(scheduled3, { itemCount: 1 }, null, groundPlane)
        .byteLength,
    ).toBe(SURFACE_GPU_PARAMS_PLANE_SCHEDULE_CONDENSATION_BYTES);
    expect(
      packSurface4GpuParams(scheduled4, view4(), { itemCount: 1 }, balloon)
        .byteLength,
    ).toBe(SURFACE_GPU_PARAMS4_BALLOON_SCHEDULE_CONDENSATION_BYTES);
    expect(
      packSurface4GpuParams(
        scheduled4,
        view4(),
        { itemCount: 1 },
        null,
        groundPlane,
      ).byteLength,
    ).toBe(SURFACE_GPU_PARAMS4_PLANE_SCHEDULE_CONDENSATION_BYTES);
  });

  it("accepts 48 physical records and rejects 49 on the production wire, 24 on the maps-uniform probe", () => {
    // The production storage packers carry the compute cap
    // (SURFACE_COMPUTE_MAX_MAPS) in BOTH dimensions — 48 records pack, 49
    // refuse — while the maps-uniform probe keeps its fixed 24 (its
    // `array<GpuMap4, 24>` cannot address more, so a 25-record pack into it
    // refuses instead of silently truncating).
    const base3 = buildSurfaceDE([condensationTransforms()[0]]);
    expect(packSurfaceGpuMaps(withSchedule3(base3, 23))).toHaveLength(
      24 * SURFACE_GPU_MAP_VEC4 * 4,
    );
    expect(packSurfaceGpuMaps(withSchedule3(base3, 47))).toHaveLength(
      48 * SURFACE_GPU_MAP_VEC4 * 4,
    );
    expect(() => packSurfaceGpuMaps(withSchedule3(base3, 48))).toThrow(
      /49.*cap is 48/,
    );
    // The 4D production wire carries the same compute cap — the
    // hyper-Menger's 48 maps are the point of the lift.
    const base4 = buildSurfaceDE4([condensationTransforms()[0]]);
    expect(packSurfaceGpuMaps4(withSchedule4(base4, 23))).toHaveLength(
      24 * SURFACE_GPU_MAP4_VEC4 * 4,
    );
    expect(packSurfaceGpuMaps4(withSchedule4(base4, 47))).toHaveLength(
      48 * SURFACE_GPU_MAP4_VEC4 * 4,
    );
    expect(() => packSurfaceGpuMaps4(withSchedule4(base4, 48))).toThrow(
      /49.*cap is 48/,
    );
    // The descent codegen prices the same compute cap for the 3D core...
    expect(() =>
      surfaceDeKernelWgsl(
        kernelOpts({ schedule: { mapCount: 1, scheduleMapCount: 47 } }),
      ),
    ).not.toThrow();
    expect(() =>
      surfaceDeKernelWgsl(
        kernelOpts({ schedule: { mapCount: 1, scheduleMapCount: 48 } }),
      ),
    ).toThrow(/49.*cap is 48/);
    // ...and for the 4D descent pair.
    expect(() =>
      surfaceDeKernelWgsl(
        kernelOpts({
          core: "affine4",
          schedule: { mapCount: 1, scheduleMapCount: 47 },
        }),
      ),
    ).not.toThrow();
    expect(() =>
      surfaceDeKernelWgsl(
        kernelOpts({
          core: "affine4",
          schedule: { mapCount: 1, scheduleMapCount: 48 },
        }),
      ),
    ).toThrow(/49.*cap is 48/);
    // The maps-uniform probe keeps its fixed 24: the same 25-record wire
    // the production affine4 packs refuses on the probe (its
    // `array<GpuMap4, 24>` cannot address more), refusing instead of
    // silently truncating.
    expect(() =>
      surfaceDeKernelWgsl(
        kernelOpts({
          core: "affine4",
          schedule: { mapCount: 1, scheduleMapCount: 24 },
        }),
      ),
    ).not.toThrow();
    expect(() =>
      surfaceDeKernelWgsl(
        kernelOpts({
          core: "affine4",
          mapsUniform: true,
          schedule: { mapCount: 1, scheduleMapCount: 24 },
        }),
      ),
    ).toThrow(/25.*cap is 24/);
  });
});

describe("surfaceDeKernelWgsl hybrid schedule", () => {
  const schedule = { mapCount: 2, scheduleMapCount: 3 };

  it("switches all hit/value/refined loops and bounds across the four descent cores", () => {
    for (const core of ["fold", "affine", "fold4", "affine4"] as const) {
      const wgsl = surfaceDeKernelWgsl(
        kernelOpts({
          mode: "shade",
          core,
          width: 4,
          bnbStage2: true,
          schedule,
        }),
      );
      expect(wgsl).toContain("scheduleMapStart(depth)");
      expect(wgsl).toContain("scheduleMapEnd(depth)");
      expect(wgsl).toContain("scheduleSymOrder(depth)");
      expect(wgsl).not.toContain("k < params.symOrder");
      expect(wgsl).not.toContain("j < params.mapCount");
      expect(wgsl).toContain("r - scheduleBound(depth + 1u).w");
      expect(wgsl).toContain("scheduleEscapeRadius(depth + 1u)");
      expect(wgsl).toContain("if (depth == params.scheduleDepth");
      expect(wgsl).toContain("if (depth >= params.scheduleDepth)");
      expect(wgsl).not.toContain("let bnbSigma =");
      if (core === "fold" || core === "affine") {
        expect(wgsl).toContain("scheduleBound(depth + 1u).xyz");
        expect(wgsl).toContain("scheduleBound(maxDepth).w");
      } else {
        expect(wgsl).toContain("scheduleBound(params.maxDepth).w");
      }
      if (core === "affine" || core === "affine4") {
        expect(wgsl).toMatch(/fn refinedCert\([^)]*depth: u32/);
        expect(wgsl).toContain("max(r - scheduleBound(depth).w, inner)");
      }
    }
  });

  it("keeps lens inversion outside scheduled cores", () => {
    for (const core of ["fold", "affine", "fold4", "affine4"] as const) {
      const wgsl = surfaceDeKernelWgsl(
        kernelOpts({ mode: "shade", core, lens: true, schedule }),
      );
      expect(wgsl).toContain("fn surfaceDECore(");
      expect(wgsl).toContain("fn surfaceDEHitInfoCore(");
      expect(wgsl).toContain("scheduleMapStart(depth)");
      expect(wgsl).toContain("fn surfaceDE(");
    }
  });

  it("shifts condensation to A depth and reads emitters after B", () => {
    const condensation = {
      mapCount: 2,
      emitters: [
        { shape: CONDENSATION_SPHERE, shadeIndex: 2, sigmaMin: 1 },
        { shape: CONDENSATION_BOX, shadeIndex: 3, sigmaMin: 1 },
      ],
    };
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", core: "affine", schedule, condensation }),
    );
    expect(wgsl).toContain(
      "maps[params.mapCount + params.scheduleMapCount + e]",
    );
    expect(wgsl).toContain("if (depth < params.scheduleDepth)");
    expect(wgsl).toContain("let aDepth = depth - params.scheduleDepth;");
    expect(wgsl).toContain(
      "let aChildDepth = childDepth - params.scheduleDepth;",
    );
    expect(() =>
      surfaceDeKernelWgsl(
        kernelOpts({
          schedule: { mapCount: 2, scheduleMapCount: 45 },
          condensation,
        }),
      ),
    ).toThrow(/49 physical.*48/);
  });
});

describe("graph-directed Surface GPU ABI", () => {
  const masks = Uint32Array.from([0b101, 0b010, 0b111]);

  function withChaos3(de: SurfaceDE): SurfaceDE {
    return {
      ...de,
      chaos: {
        activeStateCount: 3,
        predecessorMasks: masks,
        emitterStateIndices: Uint8Array.from(
          de.condensation?.emitters.map((e) => e.shadeIndex) ?? [],
        ),
      },
    };
  }

  function withChaos4(de: SurfaceDE4): SurfaceDE4 {
    return {
      ...de,
      chaos: {
        activeStateCount: 3,
        predecessorMasks: masks,
        emitterStateIndices: Uint8Array.from(
          de.condensation?.emitters.map((e) => e.shadeIndex) ?? [],
        ),
      },
    };
  }

  it("appends six vec4u masks after the existing 3D and forced-576 4D tails", () => {
    expect(SURFACE_GPU_CHAOS_BYTES).toBe(96);
    const plain3 = buildSurfaceDE([condensationTransforms()[0]]);
    const chaos3: SurfaceDE = {
      ...plain3,
      chaos: {
        activeStateCount: 1,
        predecessorMasks: Uint32Array.of(1),
        emitterStateIndices: new Uint8Array(),
      },
    };
    const packed3 = new DataView(
      packSurfaceGpuParams(chaos3, { itemCount: 1 }),
    );
    expect(packed3.byteLength).toBe(SURFACE_GPU_PARAMS_CHAOS_BYTES);
    expect(new Uint8Array(packed3.buffer, 0, 288)).toEqual(
      new Uint8Array(packSurfaceGpuParams(plain3, { itemCount: 1 })),
    );
    expect(packed3.getUint32(288, true)).toBe(1);
    expect(packed3.getUint32(292, true)).toBe(0);

    const plain4 = buildSurfaceDE4([condensationTransforms()[0]]);
    const chaos4: SurfaceDE4 = {
      ...plain4,
      chaos: {
        activeStateCount: 1,
        predecessorMasks: Uint32Array.of(1),
        emitterStateIndices: new Uint8Array(),
      },
    };
    const packed4 = new DataView(
      packSurface4GpuParams(chaos4, view4(), { itemCount: 1 }),
    );
    expect(packed4.byteLength).toBe(SURFACE_GPU_PARAMS4_CHAOS_BYTES);
    expect(new Uint8Array(packed4.buffer, 0, 464)).toEqual(
      new Uint8Array(packSurface4GpuParams(plain4, view4(), { itemCount: 1 })),
    );
    expect(Array.from(new Uint8Array(packed4.buffer, 464, 112))).toEqual(
      new Array(112).fill(0),
    );
    expect(packed4.getUint32(576, true)).toBe(1);
  });

  it("places masks after combined schedule and condensation in both dimensions", () => {
    const base3 = buildSurfaceDE(condensationTransforms(), null, undefined, {
      condensationDepthBand: { minDepth: 1, maxDepth: 3 },
    });
    const de3 = withChaos3(withSchedule3(base3));
    const packed3 = new DataView(packSurfaceGpuParams(de3, { itemCount: 1 }));
    expect(packed3.byteLength).toBe(
      SURFACE_GPU_PARAMS_SCHEDULE_CONDENSATION_CHAOS_BYTES,
    );
    expect(packed3.getUint32(304, true)).toBe(2);
    expect(Array.from(new Uint32Array(packed3.buffer, 400, 4))).toEqual([
      0b101, 0b010, 0b111, 0,
    ]);

    const base4 = buildSurfaceDE4(condensationTransforms(), null, undefined, {
      condensationDepthBand: { minDepth: 1, maxDepth: 3 },
    });
    const de4 = withChaos4(withSchedule4(base4));
    const packed4 = new DataView(
      packSurface4GpuParams(de4, view4(), { itemCount: 1 }),
    );
    expect(packed4.byteLength).toBe(
      SURFACE_GPU_PARAMS4_SCHEDULE_CONDENSATION_CHAOS_BYTES,
    );
    expect(packed4.getUint32(592, true)).toBe(2);
    expect(Array.from(new Uint32Array(packed4.buffer, 688, 4))).toEqual([
      0b101, 0b010, 0b111, 0,
    ]);
  });

  it("keeps missing, null, and zero-state chaos source byte-identical", () => {
    for (const core of ["fold", "affine", "fold4", "affine4"] as const) {
      const overrides = {
        core,
        mode: "shade" as const,
        lens: true,
        slabExt: core.endsWith("4") ? false : undefined,
      };
      const classic = surfaceDeKernelWgsl(kernelOpts(overrides));
      expect(
        surfaceDeKernelWgsl(kernelOpts({ ...overrides, chaos: null })),
      ).toBe(classic);
      expect(
        surfaceDeKernelWgsl(
          kernelOpts({
            ...overrides,
            chaos: { activeStateCount: 0, predecessorMasks: [] },
          }),
        ),
      ).toBe(classic);
    }
  });

  it("threads wildcard/current/child state through every value and shade core", () => {
    const chaos = {
      activeStateCount: 3,
      predecessorMasks: [0b101, 0b010, 0b111],
    };
    const schedule = { mapCount: 2, scheduleMapCount: 1 };
    const condensation = {
      mapCount: 2,
      emitters: [{ shape: CONDENSATION_SPHERE, shadeIndex: 2, sigmaMin: 1 }],
    };
    for (const core of ["fold", "affine", "fold4", "affine4"] as const) {
      for (const lens of [false, true]) {
        const wgsl = surfaceDeKernelWgsl(
          kernelOpts({
            mode: "shade",
            core,
            lens,
            slabExt: core.endsWith("4") ? false : undefined,
            schedule,
            condensation,
            chaos,
          }),
        );
        expect(wgsl).toContain("chaosMask0: vec4u");
        expect(wgsl).toContain("fn chaosAllows(source: u32, current: u32)");
        expect(wgsl).toContain("!chaosAllows(j, pState)");
        expect(wgsl).toContain("chaosChildState(depth, j)");
        expect(wgsl).toContain(
          "select(source, CHAOS_WILDCARD, depth < params.scheduleDepth)",
        );
        expect(wgsl).toContain("!chaosAllows(u32(m.p0.y), currentState)");
        expect(wgsl).toContain("if (depth == params.scheduleDepth");
        expect(wgsl).toContain("fn surfaceDEHitInfo");
        if (core === "fold" || core === "fold4") {
          expect(wgsl).toContain("fcState");
          expect(wgsl).toContain("fnState");
        } else {
          expect(wgsl).toContain("currentState: u32");
          expect(wgsl).toContain("c4State");
        }
      }
    }
  });

  it("validates mask shape and refuses graph selection on forward cores", () => {
    expect(() =>
      surfaceDeKernelWgsl(
        kernelOpts({
          chaos: { activeStateCount: 3, predecessorMasks: [1, 2] },
        }),
      ),
    ).toThrow(/exactly 3 predecessor masks/);
    expect(() =>
      surfaceDeKernelWgsl(
        kernelOpts({
          chaos: { activeStateCount: 2, predecessorMasks: [1, 4] },
        }),
      ),
    ).toThrow(/outside 0\.\.1/);
    for (const core of ["escape", "bulb", "escape4"] as const) {
      expect(() =>
        surfaceDeKernelWgsl(
          kernelOpts({
            core,
            chaos: { activeStateCount: 1, predecessorMasks: [1] },
          }),
        ),
      ).toThrow(/graph-directed.*descent cores/);
    }
  });
});

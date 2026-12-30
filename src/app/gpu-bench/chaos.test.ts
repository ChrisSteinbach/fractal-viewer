import { describe, expect, it } from "vitest";
import { presetTransforms } from "../../examples/presets-catalog";
import { buildSurfaceDE } from "../../distance/surface-de-build";
import { buildSurfaceDE4 } from "../../distance/surface-de-build-4d";
import {
  SURFACE_GPU_MAP4_STATE_STRIDE_VEC4,
  SURFACE_GPU_MAP4_VEC4,
  SURFACE_GPU_MAP_STATE_STRIDE_VEC4,
  SURFACE_GPU_MAP_VEC4,
  SURFACE_GPU_PARAMS4_CHAOS_BYTES,
  SURFACE_GPU_PARAMS_CHAOS_BYTES,
} from "../../distance/surface-de-gpu-layout";
import { packSurface4GpuParams } from "../../distance/surface-de-gpu-pack4";
import {
  packSurfaceGpuMaps,
  packSurfaceGpuMaps4,
} from "../../distance/surface-de-gpu-maps";
import { packSurfaceGpuParams } from "../../distance/surface-de-gpu-pack";
import { surfaceDeKernelWgsl } from "../../distance/surface-de-gpu";
import {
  surfaceChaosFrameAcceptance,
  surfaceChaosKernelSpec,
  surfaceChaosMarchAcceptance,
} from "./chaos";

describe("graph-directed Surface benchmark fixture", () => {
  it("projects the shipped isolated fern/sponge graph at the 24-state cap", () => {
    const transforms = presetTransforms("fernSponge");
    const de3 = buildSurfaceDE(transforms);
    const de4 = buildSurfaceDE4(transforms);
    const spec3 = surfaceChaosKernelSpec(de3);
    const spec4 = surfaceChaosKernelSpec(de4);

    expect(de3.maps).toHaveLength(24);
    expect(de4.maps).toHaveLength(24);
    expect(spec3.activeStateCount).toBe(24);
    expect(spec4.activeStateCount).toBe(24);
    expect(Array.from(spec3.predecessorMasks)).toEqual([
      ...new Array<number>(4).fill(0x00000f),
      ...new Array<number>(20).fill(0xfffff0),
    ]);
    expect(Array.from(spec4.predecessorMasks)).toEqual(
      Array.from(spec3.predecessorMasks),
    );
    expect(packSurfaceGpuMaps(de3).byteLength).toBe(
      24 * SURFACE_GPU_MAP_VEC4 * 16,
    );
    expect(packSurfaceGpuMaps4(de4).byteLength).toBe(
      24 * SURFACE_GPU_MAP4_VEC4 * 16,
    );
    expect(packSurfaceGpuParams(de3, { itemCount: 1 }).byteLength).toBe(
      SURFACE_GPU_PARAMS_CHAOS_BYTES,
    );
    expect(
      packSurface4GpuParams(
        de4,
        {
          rotor: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
          w0: 0,
          sliceHalfW: 0,
        },
        { itemCount: 1 },
      ).byteLength,
    ).toBe(SURFACE_GPU_PARAMS4_CHAOS_BYTES);

    for (const [core, spec] of [
      ["affine", spec3],
      ["affine4", spec4],
    ] as const) {
      const wgsl = surfaceDeKernelWgsl({
        mode: "eval",
        core,
        width: 4,
        workgroupSize: 64,
        sharedFrontier: false,
        bnbStage2: false,
        chaos: spec,
      });
      expect(wgsl).toContain("fn chaosAllows(source: u32, current: u32)");
      expect(wgsl).toContain("source < 24u");
      expect(wgsl).toContain("params.chaosMask5[lane]");
    }
  });

  it("appends the state-bound lane exactly under the option, value for value", () => {
    const transforms = presetTransforms("fernSponge");
    const de3 = buildSurfaceDE(transforms);
    const de4 = buildSurfaceDE4(transforms);
    expect(de3.maps[0].stateBoundRadius).toBeDefined();
    expect(de4.maps[0].stateBoundRadius).toBeDefined();

    // 3D: one appended lane (center xyz + radius w) after the 10-vec4
    // record; off stays the pre-lane stride.
    const on3 = packSurfaceGpuMaps(de3, { stateBounds: true });
    expect(on3.byteLength).toBe(24 * SURFACE_GPU_MAP_STATE_STRIDE_VEC4 * 16);
    for (const j of [0, 7, 23]) {
      const lane = j * SURFACE_GPU_MAP_STATE_STRIDE_VEC4 * 4 + 40;
      const c = de3.maps[j].stateBoundCenter!;
      expect(on3[lane]).toBeCloseTo(c[0], 6);
      expect(on3[lane + 1]).toBeCloseTo(c[1], 6);
      expect(on3[lane + 2]).toBeCloseTo(c[2], 6);
      expect(on3[lane + 3]).toBeCloseTo(de3.maps[j].stateBoundRadius!, 6);
    }
    expect(packSurfaceGpuMaps(de3).byteLength).toBe(
      24 * SURFACE_GPU_MAP_VEC4 * 16,
    );

    // 4D: the fit centre is itself four components, so the lane pair
    // carries center xyzw then the radius in the next lane's .x.
    const on4 = packSurfaceGpuMaps4(de4, { stateBounds: true });
    expect(on4.byteLength).toBe(24 * SURFACE_GPU_MAP4_STATE_STRIDE_VEC4 * 16);
    for (const j of [0, 7, 23]) {
      const lane = j * SURFACE_GPU_MAP4_STATE_STRIDE_VEC4 * 4 + 56;
      const c = de4.maps[j].stateBoundCenter!;
      expect(on4[lane]).toBeCloseTo(c[0], 6);
      expect(on4[lane + 1]).toBeCloseTo(c[1], 6);
      expect(on4[lane + 2]).toBeCloseTo(c[2], 6);
      expect(on4[lane + 3]).toBeCloseTo(c[3], 6);
      expect(on4[lane + 4]).toBeCloseTo(de4.maps[j].stateBoundRadius!, 6);
    }
    expect(packSurfaceGpuMaps4(de4).byteLength).toBe(
      24 * SURFACE_GPU_MAP4_VEC4 * 16,
    );
  });

  it("compiles the affine ladders with the lane and refuses every other pairing", () => {
    const transforms = presetTransforms("fernSponge");
    const de3 = buildSurfaceDE(transforms);
    const spec3 = surfaceChaosKernelSpec(de3);
    const base = {
      mode: "eval" as const,
      width: 4,
      workgroupSize: 64,
      sharedFrontier: false,
      bnbStage2: false,
      chaos: spec3,
      stateBounds: true,
    };
    const on3 = surfaceDeKernelWgsl({ ...base, core: "affine" });
    expect(on3).toContain("stateBound: vec4f");
    expect(on3).toContain("fn stateCenterOf(");
    expect(on3).toContain("fn stateRadiusOf(");
    expect(on3).toContain("stateRadiusOf(c1State");
    // Off stays the pinned classic source: no lane, no helpers, no
    // state-radius reads.
    const off3 = surfaceDeKernelWgsl({
      ...base,
      core: "affine",
      stateBounds: false,
    });
    expect(off3).not.toContain("stateBound");
    expect(off3).not.toContain("stateRadiusOf");

    const de4 = buildSurfaceDE4(transforms);
    const on4 = surfaceDeKernelWgsl({
      ...base,
      core: "affine4",
      chaos: surfaceChaosKernelSpec(de4),
    });
    expect(on4).toContain("stateBound: vec4f");
    expect(on4).toContain("stateRadius: vec4f");
    expect(on4).toContain("fn stateCenterOf4(");
    expect(on4).toContain("fn stateRadiusOf4(");

    // Loud refusals: the fold frontier's oracle reads no state ball; the
    // lane is meaningless without a chaos graph; a hybrid schedule's
    // level bounds govern instead.
    expect(() => surfaceDeKernelWgsl({ ...base, core: "fold" })).toThrow(
      /state bounds are supported only by the affine/,
    );
    expect(() =>
      surfaceDeKernelWgsl({ ...base, core: "affine", chaos: null }),
    ).toThrow(/state bounds require a chaos graph/);
    expect(() =>
      surfaceDeKernelWgsl({
        ...base,
        core: "affine",
        schedule: { mapCount: 1, scheduleMapCount: 1 },
      }),
    ).toThrow(/state bounds are not supported with a hybrid schedule/);
  });

  it("refuses to let an xaos row silently compile the classic kernel", () => {
    expect(() =>
      surfaceChaosKernelSpec(buildSurfaceDE(presetTransforms("sierpinski"))),
    ).toThrow("has no active chaos graph");
  });

  it("requires a completed, dispatched, agreeing mixed ray result", () => {
    const useful = {
      rays: 100,
      gpuHits: 24,
      cpuHits: 25,
      passes: 3,
      failures: 0,
      truncated: false,
    };
    expect(surfaceChaosMarchAcceptance(useful)).toMatchObject({
      ok: true,
      activated: true,
      completed: true,
      agreed: true,
      gpuUseful: true,
      cpuUseful: true,
    });
    expect(surfaceChaosMarchAcceptance({ ...useful, passes: 0 }).ok).toBe(
      false,
    );
    expect(
      surfaceChaosMarchAcceptance({ ...useful, gpuHits: 0, cpuHits: 0 }).ok,
    ).toBe(false);
    expect(
      surfaceChaosMarchAcceptance({
        ...useful,
        gpuHits: useful.rays,
        cpuHits: useful.rays,
      }).ok,
    ).toBe(false);
    expect(surfaceChaosMarchAcceptance({ ...useful, truncated: true }).ok).toBe(
      false,
    );
    expect(surfaceChaosMarchAcceptance({ ...useful, failures: 1 }).ok).toBe(
      false,
    );
  });

  it("requires useful geometry and clean real-adapter terminal statuses", () => {
    const useful = {
      passes: 4,
      truncated: false,
      counts: { hit: 30, miss: 70, exhausted: 0, active: 0 },
    };
    expect(surfaceChaosFrameAcceptance(useful, false)).toEqual({
      ok: true,
      activated: true,
      geometry: true,
      settled: true,
    });
    expect(
      surfaceChaosFrameAcceptance({ ...useful, passes: 0 }, false).ok,
    ).toBe(false);
    expect(
      surfaceChaosFrameAcceptance(
        { ...useful, counts: { ...useful.counts, hit: 0 } },
        false,
      ).ok,
    ).toBe(false);
    expect(
      surfaceChaosFrameAcceptance(
        {
          passes: 1,
          truncated: false,
          counts: { hit: 1, miss: 0, exhausted: 2, active: 0 },
        },
        true,
      ).ok,
    ).toBe(true);
    expect(
      surfaceChaosFrameAcceptance(
        { ...useful, counts: { ...useful.counts, miss: 0 } },
        false,
      ).ok,
    ).toBe(false);
    expect(
      surfaceChaosFrameAcceptance(
        { ...useful, counts: { ...useful.counts, exhausted: 1 } },
        false,
      ).ok,
    ).toBe(false);
    expect(
      surfaceChaosFrameAcceptance(
        {
          passes: 1,
          truncated: true,
          counts: { hit: 1, miss: 0, exhausted: 0, active: 99 },
        },
        true,
      ).ok,
    ).toBe(true);
    expect(
      surfaceChaosFrameAcceptance(
        {
          passes: 1,
          truncated: true,
          counts: { hit: 1, miss: 0, exhausted: 0, active: 99 },
        },
        false,
      ).ok,
    ).toBe(false);
  });
});

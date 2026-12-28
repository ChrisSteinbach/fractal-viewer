import {
  SPHERE_INVERSION_JOINT_SAMPLES_MAX,
  sphereInversionJointStride,
  transportLogDataBytes,
  transportLogIndexBytes,
  transportWorkBytes,
  TRANSPORT_PATH_BYTES,
} from "../fractal/finite-transport-work";
import {
  SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH,
  surfaceComputeMaxDispatchRays,
} from "./surface-compute-batches";
import { setSurfaceComputeSchedulePins } from "./surface-compute-pins";
import {
  fitSurfaceComputeRaster,
  SURFACE_COMPUTE_JOINT_ARENA_BYTES,
  SURFACE_COMPUTE_LIGHTING_RAY_BYTES,
  SURFACE_COMPUTE_MAX_TILE_RAYS,
  SURFACE_COMPUTE_RAY_BYTES,
  SURFACE_COMPUTE_RAY_STATE_BYTES,
  surfaceComputeAllocationFailure,
  surfaceComputeFrameLayout,
  surfaceComputeFrameSizeRefusal,
  surfaceComputeJointArenaBytes,
  surfaceComputeMaxFrameRays,
  surfaceComputeSeedDispatches,
  surfaceComputeTileRows,
  type SurfaceComputeFrameGates,
  type SurfaceComputeFrameLayout,
} from "./surface-compute-raster";
import { SURFACE_COMPUTE_TRANSPORT_POOL_SLOTS } from "./surface-compute-transport";

vi.stubGlobal("GPUBufferUsage", {
  MAP_READ: 1,
  COPY_SRC: 4,
  COPY_DST: 8,
  STORAGE: 128,
});

describe("surfaceComputeSeedDispatches", () => {
  it("covers an ordinary raster with one dispatch of 16-pixel workgroups", () => {
    expect(
      surfaceComputeSeedDispatches(1280, 720, {
        maxComputeWorkgroupsPerDimension: 65535,
      }),
    ).toEqual([{ originX: 0, originY: 0, groupsX: 80, groupsY: 45 }]);
  });

  it("rounds a partial workgroup up so the last row and column are seeded", () => {
    // 17 pixels is one whole 16-pixel workgroup plus one pixel; the kernel's
    // own bounds check discards the other fifteen invocations.
    expect(
      surfaceComputeSeedDispatches(17, 1, {
        maxComputeWorkgroupsPerDimension: 65535,
      }),
    ).toEqual([{ originX: 0, originY: 0, groupsX: 2, groupsY: 1 }]);
  });

  it("tiles a side past the device's workgroup ceiling, each tile from its own origin", () => {
    // Two workgroups a side is a 32-pixel tile, so a 40-pixel-wide raster
    // needs a second tile starting at x = 32 with one workgroup.
    expect(
      surfaceComputeSeedDispatches(40, 20, {
        maxComputeWorkgroupsPerDimension: 2,
      }),
    ).toEqual([
      { originX: 0, originY: 0, groupsX: 2, groupsY: 2 },
      { originX: 32, originY: 0, groupsX: 1, groupsY: 2 },
    ]);
  });

  it("needs no dispatch for an empty raster", () => {
    expect(
      surfaceComputeSeedDispatches(0, 10, {
        maxComputeWorkgroupsPerDimension: 65535,
      }),
    ).toEqual([]);
  });
});

describe("surfaceComputeMaxFrameRays", () => {
  it("sizes the frame by the ray-state buffer against the tighter ceiling", () => {
    // A 128 MiB storage-binding ceiling under a 256 MiB buffer ceiling: the
    // binding one governs, and it buys 128 MiB / 16 B = 8.4M rays — just
    // over a 4K raster, and a quarter of what a 4x export of a 1920x1057
    // pane would ask for (the device-ceiling report).
    expect(
      surfaceComputeMaxFrameRays({
        maxBufferSize: 256 * 1024 * 1024,
        maxStorageBufferBindingSize: 128 * 1024 * 1024,
      }),
    ).toBe((128 * 1024 * 1024) / SURFACE_COMPUTE_RAY_STATE_BYTES);
  });

  it("takes the buffer ceiling when it is the lower of the two", () => {
    expect(
      surfaceComputeMaxFrameRays({
        maxBufferSize: 64 * 1024 * 1024,
        maxStorageBufferBindingSize: 2 * 1024 * 1024 * 1024,
      }),
    ).toBe((64 * 1024 * 1024) / SURFACE_COMPUTE_RAY_STATE_BYTES);
  });

  it("does NOT clamp to the dispatch ceiling — a memory question, not a submission-shape one", () => {
    // A 128 MiB storage binding still buys 8.4M rays here even though that
    // is twice surfaceComputeMaxDispatchRays of a spec-minimum device: the
    // two are deliberately not met against each other, since folding the
    // smaller in would soften a 4K pane's raster for a submission-shape
    // ceiling no single piece of work has to meet. Every dispatch this
    // loop issues sizes and clamps at its own call site instead.
    const frameRays = surfaceComputeMaxFrameRays({
      maxBufferSize: 256 * 1024 * 1024,
      maxStorageBufferBindingSize: 128 * 1024 * 1024,
    });
    const dispatchRays = surfaceComputeMaxDispatchRays({
      maxComputeWorkgroupsPerDimension: 65535,
    });
    expect(frameRays).toBe(
      (128 * 1024 * 1024) / SURFACE_COMPUTE_RAY_STATE_BYTES,
    );
    expect(frameRays).toBeGreaterThan(dispatchRays);
  });
});

describe("surfaceComputeTileRows", () => {
  it("traces an ordinary export as one whole tile", () => {
    // 1920x1057 at 1x is 2.0M rays — comfortably inside the cap, so the
    // capture keeps its single-frame path.
    expect(surfaceComputeTileRows(1920, 1057, Infinity)).toBe(1057);
  });

  it("bands a 4x export under the tile cap", () => {
    // The device-ceiling report's raster: 7680x4228 = 32.5M rays, which
    // asked for a 520 MB ray-state buffer as one frame.
    const rows = surfaceComputeTileRows(7680, 4228, Infinity);
    expect(rows * 7680).toBeLessThanOrEqual(SURFACE_COMPUTE_MAX_TILE_RAYS);
    expect(Math.ceil(4228 / rows)).toBe(9);
  });

  it("balances the bands rather than leaving a one-row remainder", () => {
    // 521 rows per tile would fit the cap, but 4228 = 8x521 + 60: the
    // last band would be a 60-row sliver, and the export modal's
    // per-tile progress would lurch through it.
    const rows = surfaceComputeTileRows(7680, 4228, Infinity);
    const count = Math.ceil(4228 / rows);
    expect(4228 - (count - 1) * rows).toBeGreaterThan(rows / 2);
  });

  it("covers every row exactly once, none of them over the cap", () => {
    for (const [w, h, cap] of [
      [7680, 4228, Infinity],
      [3840, 2160, 1_000_000],
      [1000, 1000, 999_999],
      [1920, 1057, 100_000],
    ] as const) {
      const rows = surfaceComputeTileRows(w, h, cap);
      const count = Math.ceil(h / rows);
      let covered = 0;
      for (let i = 0; i < count; i++) {
        const band = Math.min(rows, h - i * rows);
        expect(band).toBeGreaterThan(0);
        expect(band * w).toBeLessThanOrEqual(
          Math.min(cap, SURFACE_COMPUTE_MAX_TILE_RAYS),
        );
        covered += band;
      }
      expect(covered).toBe(h);
    }
  });

  it("honours a device ceiling below the tile cap", () => {
    // A device that allocates 500k rays per frame gets 250-row bands
    // (500k / 2000 px), not the 4M-ray constant's 2000-row whole image.
    expect(surfaceComputeTileRows(2000, 2000, 500_000)).toBe(250);
  });

  it("leaves room for the rows that a band is traced with beyond its own", () => {
    const [w, h] = [7680, 4228];
    for (const beyond of [30, 90]) {
      const rows = surfaceComputeTileRows(w, h, Infinity, 8, beyond);
      expect((rows + 2 * beyond) * w).toBeLessThanOrEqual(
        SURFACE_COMPUTE_MAX_TILE_RAYS,
      );
    }
    // None are beyond the whole image.
    expect(surfaceComputeTileRows(1920, 1057, Infinity, 8, 90)).toBe(1057);
  });

  it("gets on however far a band has to be traced beyond its own rows", () => {
    // 520 rows fit. With 300 beyond on both sides that leaves none.
    const rows = surfaceComputeTileRows(7680, 4228, Infinity, 8, 300);
    expect(rows).toBeGreaterThan(250);
    expect(rows).toBeLessThanOrEqual(300);
  });

  it("starts every band on the edge of a block of pixels when asked", () => {
    expect(surfaceComputeTileRows(2000, 2000, 500_000, 8)).toBe(248);
    // A little taller where the device allows it, so there are no more bands.
    expect(surfaceComputeTileRows(7680, 4228, Infinity, 8)).toBe(472);
    expect(surfaceComputeTileRows(7680, 4228, Infinity)).toBe(470);
    // A device that has no room for a block still gets its rows.
    expect(surfaceComputeTileRows(2000, 2000, 10_000, 8)).toBe(5);
  });
});

describe("fitSurfaceComputeRaster", () => {
  it("leaves a raster the device can allocate for alone", () => {
    expect(fitSurfaceComputeRaster(1920, 1057, Infinity)).toEqual({
      width: 1920,
      height: 1057,
    });
  });

  it("shrinks an oversized live raster keeping its aspect", () => {
    // A hidpi 5K pane (14.7M rays) on a device that allocates 8.4M: the
    // pane traces softer and blits up rather than failing to allocate.
    const fit = fitSurfaceComputeRaster(5120, 2880, 8_388_608);
    expect(fit.width * fit.height).toBeLessThanOrEqual(8_388_608);
    expect(fit.width / fit.height).toBeCloseTo(5120 / 2880, 2);
  });

  it("fits even a ceiling below one row of the raster", () => {
    const fit = fitSurfaceComputeRaster(1000, 1, 2);
    expect(fit.width * fit.height).toBeLessThanOrEqual(2);
    expect(fit.width).toBeGreaterThanOrEqual(1);
    expect(fit.height).toBeGreaterThanOrEqual(1);
  });
});

describe("surfaceComputeJointArenaBytes (the glass joint pool's size rules)", () => {
  const roomy = {
    maxStorageBufferBindingSize: 2 ** 31,
    maxBufferSize: 2 ** 31,
  };

  it("takes the envelope's 4-sample settle and the app's 8-sample settle at 512x288", () => {
    expect(surfaceComputeJointArenaBytes(512 * 288, 4, roomy)).toBe(
      4 * 512 * 288 * 56,
    );
    expect(surfaceComputeJointArenaBytes(512 * 288, 8, roomy)).toBe(
      8 * 512 * 288 * 56,
    );
  });

  it("keeps one pool per sample past the arena ceiling, at one sample, and under the pin", () => {
    expect(surfaceComputeJointArenaBytes(1920 * 1080, 4, roomy)).toBe(0);
    expect(4 * 1920 * 1080 * 56).toBeGreaterThan(
      SURFACE_COMPUTE_JOINT_ARENA_BYTES,
    );
    expect(surfaceComputeJointArenaBytes(512 * 288, 1, roomy)).toBe(0);
    setSurfaceComputeSchedulePins({ siJointOff: true });
    try {
      expect(surfaceComputeJointArenaBytes(512 * 288, 4, roomy)).toBe(0);
    } finally {
      setSurfaceComputeSchedulePins({});
    }
  });

  it("refuses an arena whose transport records outgrow one storage binding", () => {
    const small = {
      maxStorageBufferBindingSize: 2 ** 24,
      maxBufferSize: 2 ** 31,
    };
    expect(512 * 288 * 4 * 32).toBeGreaterThan(
      small.maxStorageBufferBindingSize,
    );
    expect(surfaceComputeJointArenaBytes(512 * 288, 4, small)).toBe(0);
  });
});

describe("surfaceComputeFrameLayout", () => {
  const classic: SurfaceComputeFrameGates = {
    lighting: false,
    optics: false,
    chunkPaths: 0,
    adaptiveSchedule: false,
    transportLog: false,
  };
  const sizes = (layout: SurfaceComputeFrameLayout): Record<string, number> =>
    Object.fromEntries(layout.buffers.map(([name, spec]) => [name, spec.size]));
  const bytesPerRay = (layout: SurfaceComputeFrameLayout): number =>
    layout.buffers.reduce((sum, [, spec]) => sum + spec.size, 0) / layout.rays;

  it("allocates the eight per-ray buffers, in order, at the priced total", () => {
    const layout = surfaceComputeFrameLayout(1000, 1, classic);

    expect(layout.buffers.map(([name]) => name)).toEqual([
      "states",
      "active",
      "color",
      "layer",
      "status",
      "stagingStatus",
      "stagingColor",
      "stagingLayer",
    ]);
    expect(bytesPerRay(layout)).toBe(SURFACE_COMPUTE_RAY_BYTES);
  });

  it("widens color and its staging twin to vec4f under authored lighting", () => {
    const layout = surfaceComputeFrameLayout(1000, 1, {
      ...classic,
      lighting: true,
    });

    expect(sizes(layout).color).toBe(16_000);
    expect(sizes(layout).stagingColor).toBe(16_000);
    expect(sizes(layout).layer).toBe(4000);
    expect(bytesPerRay(layout)).toBe(SURFACE_COMPUTE_LIGHTING_RAY_BYTES);
  });

  it("adds the transport records and status only when the optics gate is live", () => {
    const layout = surfaceComputeFrameLayout(1000, 1, {
      ...classic,
      optics: true,
    });

    expect(sizes(layout)).toMatchObject({
      transportState: 32_000,
      transportStatus: 4000,
      stagingTransportStatus: 4000,
    });
    expect(sizes(layout)).not.toHaveProperty("transportWork");
  });

  it("sizes the continuation workspace by the refill pool's slots or the shade batch", () => {
    const chunked = { ...classic, optics: true, chunkPaths: 16 };
    const rays =
      2 *
      Math.max(
        SURFACE_COMPUTE_TRANSPORT_POOL_SLOTS,
        SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH,
      );

    const pooled = surfaceComputeFrameLayout(rays, 1, {
      ...chunked,
      adaptiveSchedule: true,
    });
    const fixed = surfaceComputeFrameLayout(rays, 1, chunked);

    expect(sizes(pooled).transportWork).toBe(
      transportWorkBytes(
        SURFACE_COMPUTE_TRANSPORT_POOL_SLOTS,
        TRANSPORT_PATH_BYTES,
      ),
    );
    expect(sizes(fixed).transportWork).toBe(
      transportWorkBytes(
        SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH,
        TRANSPORT_PATH_BYTES,
      ),
    );
    expect(sizes(pooled).stagingTransportRunning).toBe(4);
    expect(sizes(pooled)).not.toHaveProperty("transportLogData");
  });

  it("adds the replay log's two buffers only while the log is on", () => {
    const layout = surfaceComputeFrameLayout(1000, 1, {
      ...classic,
      optics: true,
      chunkPaths: 16,
      adaptiveSchedule: true,
      transportLog: true,
    });

    expect(sizes(layout).transportLogIndex).toBe(
      transportLogIndexBytes(SURFACE_COMPUTE_TRANSPORT_POOL_SLOTS),
    );
    expect(sizes(layout).transportLogData).toBe(transportLogDataBytes());
  });

  it("aligns each joint sample's stride and widens only the arenas", () => {
    const rays = 1001;
    const stride = sphereInversionJointStride(rays);

    const joint = surfaceComputeFrameLayout(rays, 4, {
      ...classic,
      optics: true,
    });

    expect(joint.sampleStride).toBe(stride);
    expect(stride).toBeGreaterThan(rays);
    expect(sizes(joint)).toMatchObject({
      states: 4 * stride * 16,
      color: 4 * stride * 4,
      layer: 4 * stride * 4,
      transportState: 4 * stride * 32,
      active: rays * 4,
      status: rays * 4,
      stagingColor: rays * 4,
    });
  });

  it("keeps one sample's arenas at exactly the raster", () => {
    expect(surfaceComputeFrameLayout(1001, 1, classic).sampleStride).toBe(1001);
  });
});

describe("surfaceComputeFrameSizeRefusal", () => {
  const limits = {
    maxBufferSize: 1 << 20,
    maxStorageBufferBindingSize: 1 << 20,
  };
  const cap = surfaceComputeMaxFrameRays(limits);

  it("admits a frame of exactly the device's cap", () => {
    expect(surfaceComputeFrameSizeRefusal(cap, limits)).toBeNull();
  });

  it("refuses one ray more, naming both ceilings and the cap", () => {
    const refusal = surfaceComputeFrameSizeRefusal(cap + 1, limits);

    expect(refusal).toContain(`a ${String(cap + 1)}-ray frame`);
    expect(refusal).toContain("maxStorageBufferBindingSize 1.0 MiB");
    expect(refusal).toContain("maxBufferSize 1.0 MiB");
    expect(refusal).toContain(`at most ${String(cap)} rays fit`);
  });

  it("names the lit size when the allocator refuses a lit frame", () => {
    expect(surfaceComputeAllocationFailure(1 << 20, true, "no memory")).toBe(
      "Surface compute: allocating a 1048576-ray frame (68.0 MiB of buffers) " +
        "failed: no memory",
    );
  });
});

describe("the joint arena's sample count", () => {
  it("stops at the pool's sample ceiling", () => {
    const roomy = {
      maxStorageBufferBindingSize: 2 ** 31,
      maxBufferSize: 2 ** 31,
    };

    expect(
      surfaceComputeJointArenaBytes(
        64,
        SPHERE_INVERSION_JOINT_SAMPLES_MAX + 1,
        roomy,
      ),
    ).toBe(0);
  });
});

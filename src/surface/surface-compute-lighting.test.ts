import {
  lightingDispatchHarness,
  createPaletteResourceHarness,
  framesOf,
  SHADE_SAMPLE_INDEX_FLOAT,
  SHADE_LIGHTING_FLOAT,
  flushMicrotasks,
} from "./surface-compute.fixture";
import { SURFACE_GPU_SHADE_LIGHTING_BYTES } from "../distance/surface-de-gpu-layout";
import {
  SURFACE_COMPUTE_RAY_BYTES,
  SURFACE_COMPUTE_LIGHTING_RAY_BYTES,
} from "./surface-compute-raster";
import { DEFAULT_SURFACE_LIGHTING } from "../look/surface-lighting";
import type { SurfaceLight } from "./surface-exposure";
import {
  encodeSurfaceComputeHdr,
  surfaceComputeLightingVisibility,
} from "./surface-compute-samples";

describe("SurfaceComputeRenderer authored lighting", () => {
  it.each([1, 2])(
    "observes each raw completed sample before a %i-sample mean",
    async (samples) => {
      const { renderer, spec } = lightingDispatchHarness();
      const observed: { index: number; red: number; missed: number }[] = [];
      const frame = await renderer.renderFrame(spec, {
        samples,
        onSample: (sample, index) =>
          observed.push({
            index,
            red: sample.pixels[0],
            missed: sample.counts.miss,
          }),
      });
      expect(frame).not.toBeNull();
      expect(observed.map((sample) => sample.index)).toEqual(
        samples === 1 ? [0] : [0, 1],
      );
      expect(observed[0].red).toBe(255);
      if (samples === 2) expect(observed[1].red).toBe(0);
      expect(
        observed.every((sample) => sample.missed === spec.width * spec.height),
      ).toBe(true);
      renderer.destroy();
    },
  );

  it("does not certify a truncated sample through the completion observer", async () => {
    const { renderer, spec } = lightingDispatchHarness();
    const onSample = vi.fn();
    const frame = await renderer.renderFrame(spec, { budgetMs: -1, onSample });
    expect(frame?.truncated).toBe(true);
    expect(onSample).not.toHaveBeenCalled();
    renderer.destroy();
  });

  it("allocates the opt-in HDR ABI and background binding without moving mesh binding 11", async () => {
    const plain = await createPaletteResourceHarness(false);
    const lit = await createPaletteResourceHarness(false, undefined, true);
    expect(plain.bufferDescriptors[1].size).toBe(224);
    expect(lit.bufferDescriptors[1].size).toBe(
      SURFACE_GPU_SHADE_LIGHTING_BYTES,
    );
    expect(
      Array.from(lit.layoutDescriptors[0].entries).some(
        (entry) => entry.binding === 12,
      ),
    ).toBe(false);
    expect(
      Array.from(lit.layoutDescriptors[1].entries).some(
        (entry) => entry.binding === 12,
      ),
    ).toBe(true);
    for (const [harness, bytes] of [
      [plain, SURFACE_COMPUTE_RAY_BYTES],
      [lit, SURFACE_COMPUTE_LIGHTING_RAY_BYTES],
    ] as const) {
      const before = harness.bufferDescriptors.length;
      framesOf(harness.renderer).ensure(3);
      expect(
        harness.bufferDescriptors
          .slice(before)
          .reduce((sum, descriptor) => sum + descriptor.size, 0),
      ).toBe(bytes * 3);
    }
  });

  it("averages HDR before clipping and widens the lit dispatch as it learns", async () => {
    const { renderer, spec, dispatches, shadeWrites, fences } =
      lightingDispatchHarness();
    spec.width = 128;
    spec.height = 1;
    const pending = renderer.renderFrame(spec, { samples: 2 });
    // The spec's nested rig must not follow a later UI edit mid-frame.
    spec.lighting!.lights[0].position[0] = 999;
    const frame = await pending;
    expect(frame).not.toBeNull();
    expect(frame!.pixels[0]).toBe(Math.round(255 * Math.pow(0.8, 1 / 2.2)));
    expect(frame!.pixels[3]).toBe(255);
    expect(frame!.lightingVisibility).toEqual({ exhausted: 512, invalid: 256 });
    expect(shadeWrites.map((write) => write[SHADE_SAMPLE_INDEX_FLOAT])).toEqual(
      [0, 1],
    );
    expect(shadeWrites[0][SHADE_LIGHTING_FLOAT]).toBe(
      DEFAULT_SURFACE_LIGHTING.lights[0].position[0],
    );
    // Lane 8's first word: one surface sample per pass, whatever the rig.
    expect(shadeWrites[0][SHADE_LIGHTING_FLOAT + 8 * 4]).toBe(1);
    // Every ray here MISSES, and a miss is free work under any rig: the
    // whole raster drains in one dispatch per pass, which is what the
    // participating medium used to make impossible (its rays paid
    // visibility marches whether or not the primary ray hit anything).
    expect(dispatches).toEqual([
      { rays: 128, groups: 2 },
      { rays: 128, groups: 2 },
    ]);
    expect(fences.length).toBeGreaterThan(0);
  });

  it("hands over the averaged light its pixels were clipped from", async () => {
    const { renderer, spec } = lightingDispatchHarness();
    const presented: (SurfaceLight | undefined)[] = [];
    const frame = await renderer.renderFrame(spec, {
      samples: 2,
      onProgress: (_pixels, _layers, _done, _total, light) => {
        presented.push(light);
      },
    });
    // 1.6 and 0: the mean the classic bytes round, still past white.
    expect(frame!.light![0]).toBeCloseTo(0.8, 6);
    expect(encodeSurfaceComputeHdr(frame!.light!)).toEqual(frame!.pixels);
    expect(presented.at(-1)).toBe(frame!.light);
  });

  it("skips the bytes for a caller that draws from the light", async () => {
    const { renderer, spec } = lightingDispatchHarness();
    const frame = await renderer.renderFrame(spec, {
      samples: 2,
      lightOnly: true,
    });
    expect(frame!.pixels).toHaveLength(0);
    expect(frame!.light![0]).toBeCloseTo(0.8, 6);
    expect(frame!.layers).toHaveLength(spec.width * spec.height * 4);
  });

  it("defers destruction while a lit dispatch is parked on submitted work", async () => {
    const { renderer, spec, dispatches, deviceDestroy, resume } =
      lightingDispatchHarness(true);
    const onSample = vi.fn();
    const frame = renderer.renderFrame(spec, { onSample });
    await flushMicrotasks();
    expect(dispatches).toHaveLength(1);
    renderer.destroy();
    expect(deviceDestroy).not.toHaveBeenCalled();
    resume();
    expect(await frame).toBeNull();
    expect(onSample).not.toHaveBeenCalled();
    expect(deviceDestroy).toHaveBeenCalledTimes(1);
  });

  it("presents linear radiance at opaque alpha whatever its diagnostic lane holds", () => {
    // The w lane is the packed visibility diagnostic, not display alpha.
    const linear = new Float32Array([0, 0, 1, 0, 1, 0, 0, 3 + 2 * 65536]);
    expect(
      encodeSurfaceComputeHdr(linear).filter(
        (_value, index) => index % 4 === 3,
      ),
    ).toEqual(new Uint8Array(2).fill(255));
  });

  it("unpacks exhausted and invalid visibility counts from the diagnostic lane", () => {
    expect(
      surfaceComputeLightingVisibility(
        new Float32Array([0, 0, 0, 3 + 2 * 65536, 0, 0, 0, 7]),
      ),
    ).toEqual({ exhausted: 10, invalid: 2 });
  });
});

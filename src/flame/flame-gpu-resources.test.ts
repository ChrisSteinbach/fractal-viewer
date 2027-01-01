/**
 * The size refusals and error-scope classification of the Flame backend's
 * resource build, over a fake device: which failures the session's
 * supersample ladder may retry ({@link FlameGpuSizeError}) and which it may
 * not. What a real driver accepts is `npm run bench:gpu`'s.
 */
import { buildFlameGpuResources } from "./flame-gpu-resources";
import { FlameGpuSizeError } from "./flame-accum-backend";
import { fakeFlameDevice, installWebGpuFlags } from "./flame-gpu-fake.fixture";
import type { GpuProgramSpec } from "./flame-gpu-program";

installWebGpuFlags();

/** An 8x8 accumulation: a 2,048-byte histogram. */
function program(): GpuProgramSpec {
  return {
    label: "3D kernel",
    kernel: "",
    multiPartEmitters: false,
    params: new ArrayBuffer(16),
    paramsItersOffsetBytes: 0,
    slots: new ArrayBuffer(16),
    colors: new ArrayBuffer(16),
    chains: new ArrayBuffer(16),
    convertSnapshot: (_words, _width, _height, out) => out,
    convertDisplay: (_data, _width, _height, out) => out,
    width: 8,
    height: 8,
    displayWidth: 4,
    displayHeight: 4,
    progressiveFilterRadius: 0.5,
  };
}

describe("buildFlameGpuResources", () => {
  it.each(["maxStorageBufferBindingSize", "maxBufferSize"] as const)(
    "refuses a histogram past %s before creating anything",
    async (limit) => {
      const fake = fakeFlameDevice({ limits: { [limit]: 2047 } });

      const built = buildFlameGpuResources(fake.device, program());

      await expect(built).rejects.toBeInstanceOf(FlameGpuSizeError);
      await expect(built).rejects.toThrow(limit);
      expect(fake.createBuffer).not.toHaveBeenCalled();
    },
  );

  it("classifies a scoped out-of-memory error as a size failure", async () => {
    const fake = fakeFlameDevice({ outOfMemory: "allocation refused" });

    const built = buildFlameGpuResources(fake.device, program());

    await expect(built).rejects.toBeInstanceOf(FlameGpuSizeError);
    await expect(built).rejects.toThrow("allocation refused");
  });

  it("reports a scoped validation error as not retryable by size", async () => {
    const fake = fakeFlameDevice({ validation: "bad bind group" });

    const error = await buildFlameGpuResources(fake.device, program()).catch(
      (e: unknown) => e,
    );

    expect(error).not.toBeInstanceOf(FlameGpuSizeError);
    expect(error).toEqual(
      new Error("Flame GPU: validation error during setup: bad bind group"),
    );
  });

  it("names the program's kernel when it does not compile", async () => {
    const fake = fakeFlameDevice({ compileError: "flame-gpu kernel" });

    await expect(
      buildFlameGpuResources(fake.device, program()),
    ).rejects.toThrow("3D kernel WGSL compilation failed");
  });

  it("submits the warmup, closes both scopes and leaves the device alive", async () => {
    const fake = fakeFlameDevice();

    await buildFlameGpuResources(fake.device, program());

    expect(fake.submit).toHaveBeenCalledTimes(2);
    expect(fake.submit).toHaveBeenNthCalledWith(1, [expect.anything()]);
    expect(fake.submit).toHaveBeenNthCalledWith(2, []);
    expect(fake.openScopes()).toBe(0);
    expect(fake.destroy).not.toHaveBeenCalled();
  });
});

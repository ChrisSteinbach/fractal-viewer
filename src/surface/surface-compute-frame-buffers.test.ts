import {
  SurfaceComputeFrameResources,
  type SurfaceComputeFrameBindGroups,
} from "./surface-compute-frame-buffers";
import {
  SURFACE_COMPUTE_RAY_BYTES,
  SurfaceComputeFrameSizeError,
  type SurfaceComputeFrameGates,
} from "./surface-compute-raster";

globalThis.GPUBufferUsage = {
  MAP_READ: 0x0001,
  MAP_WRITE: 0x0002,
  COPY_SRC: 0x0004,
  COPY_DST: 0x0008,
  INDEX: 0x0010,
  VERTEX: 0x0020,
  UNIFORM: 0x0040,
  STORAGE: 0x0080,
  INDIRECT: 0x0100,
  QUERY_RESOLVE: 0x0200,
};

const classic: SurfaceComputeFrameGates = {
  lighting: false,
  optics: false,
  chunkPaths: 0,
  adaptiveSchedule: false,
  transportLog: false,
};

interface FakeBuffer {
  size: number;
  destroy: ReturnType<typeof vi.fn>;
}

/** A device that records buffers and error scopes. `failAt` throws from that
 * createBuffer call; `scopes` answers the two pops in turn. */
function fakeDevice(
  opts: { failAt?: number; scopes?: (string | null)[] } = {},
) {
  const buffers: FakeBuffer[] = [];
  const scopes: string[] = [];
  const answers = [...(opts.scopes ?? [])];
  const submit = vi.fn();
  const device = {
    limits: {
      maxBufferSize: 1 << 24,
      maxStorageBufferBindingSize: 1 << 24,
    },
    queue: { submit },
    createBuffer: (descriptor: GPUBufferDescriptor) => {
      if (buffers.length === opts.failAt) throw new Error("no buffer");
      const buffer = { size: descriptor.size, destroy: vi.fn() };
      buffers.push(buffer);
      return buffer;
    },
    pushErrorScope: (filter: string) => scopes.push(filter),
    popErrorScope: async () => {
      scopes.pop();
      const message = answers.shift() ?? null;
      return message === null ? null : { message };
    },
  };
  return {
    device: device as unknown as GPUDevice,
    buffers,
    scopes,
    submit,
  };
}

const groups = (): SurfaceComputeFrameBindGroups =>
  ({
    marchBindGroup: {},
    shadeBindGroup: {},
    seedBindGroup: {},
    sampleGroups: [],
  }) as unknown as SurfaceComputeFrameBindGroups;

const timesDestroyed = (buffers: FakeBuffer[]): number[] =>
  buffers.map((b) => b.destroy.mock.calls.length);

describe("SurfaceComputeFrameResources", () => {
  it("keeps the held set for a raster it already takes", async () => {
    const { device, buffers } = fakeDevice();
    const frames = new SurfaceComputeFrameResources(device, classic, groups);
    const first = await frames.allocate(100);
    const made = buffers.length;
    await expect(frames.allocate(60)).resolves.toBe(first);
    expect(frames.ensure(100)).toBe(first);
    expect(buffers).toHaveLength(made);
    expect(buffers.reduce((sum, b) => sum + b.size, 0)).toBe(
      100 * SURFACE_COMPUTE_RAY_BYTES,
    );
  });

  it.each([
    ["more rays", 200, 1],
    ["more sample slots", 100, 2],
  ])(
    "replaces the set for %s, destroying each old buffer once",
    (_, rays, slots) => {
      const { device, buffers } = fakeDevice();
      const frames = new SurfaceComputeFrameResources(device, classic, groups);
      const first = frames.ensure(100);
      const old = buffers.slice();
      const second = frames.ensure(rays, slots);
      expect(second).not.toBe(first);
      expect(second.sampleSlots).toBe(slots);
      expect(timesDestroyed(old)).toEqual(old.map(() => 1));
      expect(timesDestroyed(buffers.slice(old.length))).toEqual(
        old.map(() => 0),
      );
    },
  );

  it("destroys each buffer exactly once however often it is released", () => {
    const { device, buffers } = fakeDevice();
    const frames = new SurfaceComputeFrameResources(device, classic, groups);
    frames.ensure(100);
    frames.release();
    frames.release();
    expect(frames.current).toBeNull();
    expect(timesDestroyed(buffers)).toEqual(buffers.map(() => 1));
  });

  it("destroys the half-made set and unwinds only its scopes when a buffer creation throws", async () => {
    const { device, buffers, scopes, submit } = fakeDevice({ failAt: 3 });
    device.pushErrorScope("internal");
    const frames = new SurfaceComputeFrameResources(device, classic, groups);
    await expect(frames.allocate(100)).rejects.toThrow("no buffer");
    expect(frames.current).toBeNull();
    expect(timesDestroyed(buffers)).toEqual([1, 1, 1]);
    expect(scopes).toEqual(["internal"]);
    expect(submit).not.toHaveBeenCalled();
    frames.release();
    expect(timesDestroyed(buffers)).toEqual([1, 1, 1]);
  });

  it("disposes of both sets once when growing fails partway", () => {
    // Eight buffers make the first set; the third of the second one throws.
    const { device, buffers } = fakeDevice({ failAt: 10 });
    const frames = new SurfaceComputeFrameResources(device, classic, groups);
    frames.ensure(100);
    expect(() => frames.ensure(200)).toThrow("no buffer");
    expect(frames.current).toBeNull();
    expect(buffers).toHaveLength(10);
    expect(timesDestroyed(buffers)).toEqual(buffers.map(() => 1));
    frames.release();
    expect(timesDestroyed(buffers)).toEqual(buffers.map(() => 1));
  });

  it("sizes the color buffers to the session's frame format", () => {
    const sizes = (lighting: boolean): number => {
      const { device, buffers } = fakeDevice();
      new SurfaceComputeFrameResources(
        device,
        { ...classic, lighting },
        groups,
      ).ensure(100);
      return buffers.reduce((sum, b) => sum + b.size, 0);
    };
    // Color and its staging copy, RGBA8 against four floats.
    expect(sizes(true) - sizes(false)).toBe(100 * 2 * (16 - 4));
  });

  it("destroys the new buffers and unwinds both scopes when a bind group creation throws", async () => {
    const { device, buffers, scopes } = fakeDevice();
    const frames = new SurfaceComputeFrameResources(device, classic, () => {
      throw new Error("no bind group");
    });
    await expect(frames.allocate(100)).rejects.toThrow("no bind group");
    expect(frames.current).toBeNull();
    expect(timesDestroyed(buffers)).toEqual(buffers.map(() => 1));
    expect(scopes).toEqual([]);
  });

  it.each([
    ["out of memory", ["out of memory", null]],
    ["invalid", [null, "invalid"]],
  ])(
    "drops a set the device reports %s, naming the size, and submits nothing",
    async (cause, scopes) => {
      const fake = fakeDevice({ scopes });
      const frames = new SurfaceComputeFrameResources(
        fake.device,
        classic,
        groups,
      );
      const failed = frames.allocate(100);
      await expect(failed).rejects.toBeInstanceOf(SurfaceComputeFrameSizeError);
      await expect(failed).rejects.toThrow(`100-ray frame`);
      await expect(failed).rejects.toThrow(cause);
      expect(frames.current).toBeNull();
      expect(timesDestroyed(fake.buffers)).toEqual(fake.buffers.map(() => 1));
      expect(fake.scopes).toEqual([]);
      expect(fake.submit).not.toHaveBeenCalled();
    },
  );

  it("refuses a raster past the device's limits before creating anything", async () => {
    const { device, buffers, scopes } = fakeDevice();
    const frames = new SurfaceComputeFrameResources(device, classic, groups);
    await expect(frames.allocate(1 << 24)).rejects.toBeInstanceOf(
      SurfaceComputeFrameSizeError,
    );
    expect(buffers).toHaveLength(0);
    expect(scopes).toEqual([]);
  });

  it("rebinds in place over the same buffers", () => {
    const { device, buffers } = fakeDevice();
    const bind = vi.fn(groups);
    const frames = new SurfaceComputeFrameResources(device, classic, bind);
    frames.rebind();
    expect(bind).not.toHaveBeenCalled();
    const held = frames.ensure(100);
    const { marchBindGroup, states } = held;
    const made = buffers.length;
    frames.rebind();
    expect(frames.current).toBe(held);
    expect(held.marchBindGroup).not.toBe(marchBindGroup);
    expect(held.states).toBe(states);
    expect(buffers).toHaveLength(made);
    expect(timesDestroyed(buffers)).toEqual(buffers.map(() => 0));
  });
});

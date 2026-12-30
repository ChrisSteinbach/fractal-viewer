import { defaultTransforms } from "../examples/presets-flakes";
import { buildSurfaceDE } from "../distance/surface-de-build";
import { SurfaceComputeRenderer } from "./surface-compute";
import {
  acquireSurfaceComputeDevice,
  SurfaceComputeUnavailableError,
} from "./surface-compute-setup";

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
globalThis.GPUShaderStage = { VERTEX: 0x1, FRAGMENT: 0x2, COMPUTE: 0x4 };
globalThis.GPUTextureUsage = {
  COPY_SRC: 0x01,
  COPY_DST: 0x02,
  TEXTURE_BINDING: 0x04,
  STORAGE_BINDING: 0x08,
  RENDER_ATTACHMENT: 0x10,
  TRANSIENT_ATTACHMENT: 0x20,
};

type Fault = "none" | "buffer" | "validation" | "out-of-memory" | "compile";

/** `create()` over a fake adapter whose device fails in one way. */
function setup(fault: Fault) {
  const destroy = vi.fn();
  const submit = vi.fn();
  const scopes: string[] = [];
  let buffers = 0;
  const device = {
    lost: new Promise<GPUDeviceLostInfo>(() => {}),
    features: new Set<string>(),
    limits: { maxComputeWorkgroupStorageSize: 16384 },
    queue: { writeBuffer: () => {}, writeTexture: () => {}, submit },
    pushErrorScope: (filter: string) => scopes.push(filter),
    popErrorScope: async () =>
      scopes.pop() === fault ? { message: `${fault} fault` } : null,
    createShaderModule: () => ({
      getCompilationInfo: async () => ({
        messages:
          fault === "compile"
            ? [{ type: "error", lineNum: 1, linePos: 2, message: "no" }]
            : [],
      }),
    }),
    createBindGroupLayout: () => ({}),
    createPipelineLayout: () => ({}),
    createComputePipelineAsync: async () => ({}),
    createBuffer: () => {
      if (fault === "buffer" && ++buffers === 3) throw new Error("no buffer");
      return { destroy: vi.fn() };
    },
    createTexture: () => ({ destroy: vi.fn(), createView: () => ({}) }),
    createSampler: () => ({}),
    destroy,
  };
  const adapter = {
    limits: {},
    features: new Set<string>(),
    info: {},
    requestDevice: async () => device,
  };
  vi.stubGlobal("navigator", {
    gpu: { requestAdapter: async () => adapter },
  });
  const made = SurfaceComputeRenderer.create(
    { kind: "ifs", de: buildSurfaceDE(defaultTransforms()) },
    [[1, 1, 1]],
    [0],
  );
  return { made, destroy, submit };
}

describe("a compute session's setup", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("hands the device to the renderer, neither destroyed nor submitted to", async () => {
    const { made, destroy, submit } = setup("none");
    const renderer = await made;
    expect(destroy).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
    renderer.destroy();
    renderer.destroy();
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["a buffer creation throws", "buffer", "no buffer"],
    ["a kernel does not compile", "compile", "WGSL compile failed"],
    ["validation fails", "validation", "validation fault"],
    ["memory runs out", "out-of-memory", "out-of-memory fault"],
  ] as const)(
    "destroys the device exactly once when %s, having submitted nothing",
    async (_, fault, message) => {
      const { made, destroy, submit } = setup(fault);
      await expect(made).rejects.toThrow(message);
      expect(destroy).toHaveBeenCalledTimes(1);
      expect(submit).not.toHaveBeenCalled();
    },
  );
});

describe("acquireSurfaceComputeDevice", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function adapter(features: string[] = []) {
    const requestDevice = vi.fn(async () => ({}) as GPUDevice);
    vi.stubGlobal("navigator", {
      gpu: {
        requestAdapter: async () => ({
          limits: {
            maxStorageBufferBindingSize: 1000,
            maxBufferSize: 2000,
            maxStorageBuffersPerShaderStage: 10,
          },
          features: new Set(features),
          info: {},
          requestDevice,
        }),
      },
    });
    return requestDevice;
  }

  it("is unavailable without navigator.gpu", async () => {
    vi.stubGlobal("navigator", {});
    await expect(acquireSurfaceComputeDevice(false)).rejects.toBeInstanceOf(
      SurfaceComputeUnavailableError,
    );
  });

  it("is unavailable where no adapter answers", async () => {
    vi.stubGlobal("navigator", { gpu: { requestAdapter: async () => null } });
    await expect(acquireSurfaceComputeDevice(false)).rejects.toThrow(
      "requestAdapter() returned null",
    );
  });

  it("asks for the adapter's buffer ceilings and nothing more", async () => {
    const requestDevice = adapter();
    await acquireSurfaceComputeDevice(false);
    expect(requestDevice.mock.calls[0]).toEqual([
      {
        requiredLimits: {
          maxStorageBufferBindingSize: 1000,
          maxBufferSize: 2000,
        },
      },
    ]);
  });

  it("asks for more storage buffers for optics, and the pass clock where there is one", async () => {
    const requestDevice = adapter(["timestamp-query"]);
    await acquireSurfaceComputeDevice(true);
    expect(requestDevice.mock.calls[0]).toEqual([
      {
        requiredLimits: {
          maxStorageBufferBindingSize: 1000,
          maxBufferSize: 2000,
          maxStorageBuffersPerShaderStage: 10,
        },
        requiredFeatures: ["timestamp-query"],
      },
    ]);
  });
});

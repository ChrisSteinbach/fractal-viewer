/* eslint-disable @typescript-eslint/require-await -- The fake GPU operations keep the WebGPU promise contract. */
import { SurfaceComputeRenderer } from "./surface-compute";
import type { SurfaceComputeFrameResources } from "./surface-compute-frame-buffers";
import type { SurfaceComputeSystem } from "./surface-compute-system";
import type { SurfaceComputeTables } from "./surface-compute-tables";
import type { SurfaceComputeReadback } from "./surface-compute-readback";
import type {
  SurfaceComputeAnyTarget,
  SurfaceComputeTarget,
} from "./surface-compute-target";
import { buildSurfaceDE } from "../distance/surface-de-build";
import { defaultTransforms } from "../examples/presets-flakes";
import { buildSurfaceComputeSession } from "./surface-compute-setup";
import { sphereInversionShadeSlots } from "../distance/surface-slots";
import type { SurfaceComputeFrameSpec } from "./surface-compute-types";
import { SURFACE_GPU_RAY_MISS } from "../distance/surface-de-gpu-layout";
import {
  cloneSurfaceLighting,
  DEFAULT_SURFACE_LIGHTING,
  surfaceLightingRuntime,
} from "../look/surface-lighting";

// ---------------------------------------------------------------------------
// Deferred-teardown harness
//
// Pins the state machine `destroy()` / `releaseFrame()` / `destroyDevice()`
// make between them: a `destroy()` landing while a frame is still counted
// must not touch the device until that frame unwinds, and the device must
// never be destroyed twice. Tearing a device down under a frame parked on
// live submitted GPU work took the whole Firefox PROCESS down, so this is the
// costliest thing in the file to get wrong — and a fake GPUDevice is the only
// way to drive a state machine whose real inputs are a GPU driver's timing.
// `scripts/surface-teardown.verify.mjs` stays the authority on real devices;
// these tests are the fast regression net under the counting.
//
// The renderer is built through its init-object constructor, the seam this
// suite exists for — the same one `flame-gpu-backend.test.ts` drives its twin
// through.
// ---------------------------------------------------------------------------

// `GPUBufferUsage` is a real runtime global in a browser/WebGPU context, not
// just the compile-time ambient type `@webgpu/types` declares — a frame's
// buffer allocation reads its flags directly, mirroring the real WebGPU API.
// Node has no such global, so a plain Node test run needs the same minimal
// stand-in a browser provides for free (values are the WebGPU spec's own flag
// bits; nothing here reads them beyond handing them to the fake `createBuffer`
// below, which ignores its argument entirely). Same stand-in, same reason, as
// flame-gpu-backend.test.ts's `GPUMapMode`.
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

globalThis.GPUMapMode = { READ: 0x1, WRITE: 0x2 };

globalThis.GPUShaderStage = {
  VERTEX: 0x1,
  FRAGMENT: 0x2,
  COMPUTE: 0x4,
};

globalThis.GPUTextureUsage = {
  COPY_SRC: 0x01,
  COPY_DST: 0x02,
  TEXTURE_BINDING: 0x04,
  STORAGE_BINDING: 0x08,
  RENDER_ATTACHMENT: 0x10,
  TRANSIENT_ATTACHMENT: 0x20,
};

export type Vec3 = [number, number, number];

/** The renderer's private resource owners, for the tests that stand in for
 * one of them or read what it holds. */
export const framesOf = (
  renderer: SurfaceComputeRenderer,
): SurfaceComputeFrameResources =>
  Reflect.get(renderer, "frames") as SurfaceComputeFrameResources;

export const systemOf = (
  renderer: SurfaceComputeRenderer,
): SurfaceComputeSystem =>
  Reflect.get(renderer, "system") as SurfaceComputeSystem;

export const tablesOf = (
  renderer: SurfaceComputeRenderer,
): SurfaceComputeTables =>
  Reflect.get(renderer, "tables") as SurfaceComputeTables;

/** The renderer's readback owner, whose drains a harness with no mappable
 * buffers answers. */
export const readbackOf = (renderer: SurfaceComputeRenderer) =>
  Reflect.get(renderer, "readback") as SurfaceComputeReadback;

export interface PaletteResourceHarness {
  renderer: SurfaceComputeRenderer;
  layoutDescriptors: GPUBindGroupLayoutDescriptor[];
  bufferDescriptors: GPUBufferDescriptor[];
  paramsBuffer: GPUBuffer;
  shaderSources: string[];
  textureDescriptors: GPUTextureDescriptor[];
  textureWrites: ReturnType<typeof vi.fn>;
  bufferWrites: ReturnType<typeof vi.fn>;
  bindGroups: GPUBindGroupDescriptor[];
  primaryTexture: GPUTexture;
  balloonTexture: GPUTexture | null;
}

/** Drive the real session setup over an inert device.
 * Shader generation and all packers remain production code; only WebGPU
 * allocation/compilation outcomes are supplied by the fake. */
export async function createPaletteResourceHarness(
  balloon: boolean,
  targetOverride?: SurfaceComputeAnyTarget,
  lighting = false,
  deviceFeatures: string[] = [],
  opticsOpts?: {
    chunkPaths?: number;
    maxPaths?: number;
    backend?: "sphereInversion";
    transportLogOff?: boolean;
  },
  finiteCacheCrossings?: boolean,
  slots: { colors: [number, number, number][]; trapIndices: number[] } = {
    colors: [[1, 1, 1]],
    trapIndices: [0],
  },
): Promise<PaletteResourceHarness> {
  const layoutDescriptors: GPUBindGroupLayoutDescriptor[] = [];
  const bufferDescriptors: GPUBufferDescriptor[] = [];
  const shaderSources: string[] = [];
  const textureDescriptors: GPUTextureDescriptor[] = [];
  const bindGroups: GPUBindGroupDescriptor[] = [];
  const textureWrites = vi.fn();
  const bufferWrites = vi.fn();
  const buffers: GPUBuffer[] = [];
  const textures: GPUTexture[] = [];
  const neverLost = new Promise<GPUDeviceLostInfo>(() => {});
  const device = {
    lost: neverLost,
    // The pass-duration instrument gates on the device's own feature set
    // (defensively, this fake predates the check); a harness that names
    // "timestamp-query" gets the query set allocated and its two staging
    // buffers captured beside the session's own.
    features: new Set<string>(deviceFeatures),
    createQuerySet: () => ({}),
    limits: {
      maxBufferSize: 1 << 28,
      maxStorageBufferBindingSize: 1 << 28,
      maxComputeWorkgroupsPerDimension: 65535,
    },
    queue: {
      writeBuffer: bufferWrites,
      writeTexture: textureWrites,
      // The frame seed's one submission, which precedes the Params upload
      // the capture helpers below stop at. Inert: nothing here is traced.
      submit: () => {},
    },
    createCommandEncoder: () => ({
      beginComputePass: () => ({
        setPipeline: () => {},
        setBindGroup: () => {},
        dispatchWorkgroups: () => {},
        end: () => {},
      }),
      finish: () => ({}),
    }),
    pushErrorScope: () => {},
    popErrorScope: async () => null,
    createShaderModule: (descriptor: GPUShaderModuleDescriptor) => {
      // The frame seed compiles as its own module beside the kernel pair;
      // `shaderSources` is the pair's codegen, which these tests pin.
      if (!descriptor.code.includes("fn seedFrame(")) {
        shaderSources.push(descriptor.code);
      }
      return {
        getCompilationInfo: async () => ({ messages: [] }),
      };
    },
    createBindGroupLayout: (descriptor: GPUBindGroupLayoutDescriptor) => {
      layoutDescriptors.push(descriptor);
      return {};
    },
    createPipelineLayout: () => ({}),
    createComputePipelineAsync: async () => ({}),
    createBuffer: (descriptor: GPUBufferDescriptor) => {
      bufferDescriptors.push(descriptor);
      const buffer = { destroy: vi.fn() } as unknown as GPUBuffer;
      buffers.push(buffer);
      return buffer;
    },
    createTexture: (descriptor: GPUTextureDescriptor) => {
      textureDescriptors.push(descriptor);
      const texture = {
        createView: () => ({}),
        destroy: vi.fn(),
      } as unknown as GPUTexture;
      textures.push(texture);
      return texture;
    },
    createSampler: () => ({}),
    createBindGroup: (descriptor: GPUBindGroupDescriptor) => {
      bindGroups.push(descriptor);
      return {};
    },
    destroy: vi.fn(),
  } as unknown as GPUDevice;
  const de = buildSurfaceDE(defaultTransforms(), null, {
    order: 1,
    plane: "xz",
  });
  const target: SurfaceComputeAnyTarget = targetOverride ?? {
    kind: "ifs",
    de,
    balloon,
  };
  const siOptics = opticsOpts?.backend === "sphereInversion";
  const session = await buildSurfaceComputeSession(device, {
    target,
    colors: slots.colors,
    trapIndices: slots.trapIndices,
    shadeDeWidth: 1,
    adapterStatus: { label: undefined, software: false },
    materials: opticsOpts
      ? sphereInversionShadeSlots(
          1,
          { materials: [{ optics: { model: "dielectric" } }] },
          1,
          true,
        ).materials
      : null,
    lighting,
    opticsBackend: opticsOpts?.backend,
    transportMaxPaths: opticsOpts?.maxPaths,
    sphereInversionTransportChunkPaths: siOptics
      ? opticsOpts.chunkPaths
      : undefined,
    transportLogOff: opticsOpts?.transportLogOff === true,
  });
  const renderer = new SurfaceComputeRenderer(session);
  return {
    renderer,
    layoutDescriptors,
    bufferDescriptors,
    paramsBuffer: buffers[0],
    shaderSources,
    textureDescriptors,
    textureWrites,
    bufferWrites,
    bindGroups,
    primaryTexture: textures[0],
    balloonTexture: textures[1] ?? null,
  };
}

/** Stop a real host frame at its first Params upload. Everything through
 * target routing and the selected production packer has run; command
 * encoding/readback remain outside this host-only fake-device seam. */
export async function captureParamsWrite(
  harness: PaletteResourceHarness,
  spec: SurfaceComputeFrameSpec,
): Promise<ArrayBuffer> {
  const opaqueBuffer = (): GPUBuffer => ({}) as GPUBuffer;
  Reflect.set(framesOf(harness.renderer), "allocate", async () => ({
    rays: spec.width * spec.height,
    states: opaqueBuffer(),
    active: opaqueBuffer(),
    color: opaqueBuffer(),
    layer: opaqueBuffer(),
  }));
  Reflect.set(
    tablesOf(harness.renderer),
    "uploadedLutVersion",
    spec.lutVersion,
  );
  harness.bufferWrites.mockClear();

  const stop = new Error("params upload observed");
  let params: ArrayBuffer | null = null;
  harness.bufferWrites.mockImplementation(
    (buffer: GPUBuffer, _offset: number, data: ArrayBuffer) => {
      if (buffer === harness.paramsBuffer) {
        params = data;
        throw stop;
      }
    },
  );
  const run = Reflect.get(harness.renderer, "runFrame") as (
    token: number,
    frame: SurfaceComputeFrameSpec,
    opts: Record<string, never>,
  ) => Promise<unknown>;
  // The live token: a frame under an older one (a swap's cancel bumped it)
  // is superseded before it uploads anything.
  const token = Reflect.get(harness.renderer, "frameToken") as number;
  await expect(run.call(harness.renderer, token, spec, {})).rejects.toBe(stop);
  expect(params).not.toBeNull();
  return params!;
}

/** A promise a test settles on its own schedule, independent of when the
 * class under test actually awaits it — mirrors flame-gpu-backend.test.ts's
 * helper of the same name. */
export function deferred(): { promise: Promise<null>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<null>((res) => {
    resolve = () => {
      res(null);
    };
  });
  return { promise, resolve };
}

/** Resolves after a real macrotask boundary, by which point every microtask
 * queued so far has drained — a frame takes several internal `await`s to
 * reach the point it parks at. */
export function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** The smallest frame the renderer will accept. Only `width`/`height` matter
 * to the teardown path (they size the per-ray buffers); every other field is
 * required by the type and never read before the frame parks. */
export function frameSpec(): SurfaceComputeFrameSpec {
  return {
    width: 2,
    height: 2,
    invProjView: new Float32Array(16),
    camPos: [0, 0, 3],
    camForward: [0, 0, -1],
    focusDepth: 3,
    acceptPixelEps: 1e-3,
    tracePixelEps: 1e-3,
    maxDepth: 8,
    marchSteps: 32,
    shadowSteps: 0,
    aoTaps: 0,
    hitFloor: 1e-4,
    lightDir: [0, 1, 0],
    ambient: 0.2,
    bgTop: [0, 0, 0],
    bgBottom: [0, 0, 0],
    colorSource: 0,
    colorSpeed: 0.5,
    lut: null,
    lutVersion: 0,
    dither: false,
  };
}

export interface TeardownHarness {
  renderer: SurfaceComputeRenderer;
  /** Spy on the fake device's own `destroy()` — the one call the whole
   * deferred-teardown state machine exists to TIME correctly. */
  deviceDestroy: ReturnType<typeof vi.fn>;
  /** One destroy spy per per-frame GPU buffer the renderer has allocated so
   * far (states/active/color/layer/status + the three staging buffers). Grows as
   * frames allocate; a parked frame's staging buffers are exactly the ones
   * that must not be freed under it. */
  bufferDestroys: ReturnType<typeof vi.fn>[];
  /** The createBuffer descriptor of each buffer in {@link bufferDestroys},
   * same order — lets a test pick out a frame's buffers by size. */
  bufferDescriptors: GPUBufferDescriptor[];
  /** Settles the device round trip an in-flight frame is parked on. A frame
   * makes several, and the FIRST — the error-scope pair
   * `allocateFrameBuffers` awaits over its buffer allocation — is the one a
   * fake device reaches without reimplementing the march loop's readbacks.
   * In production a frame parks further in, on
   * `mapAsync`/`onSubmittedWorkDone` over submitted work; either way what is
   * under test is the COUNTED SPAN, from `renderFrame`'s increment to its
   * `.finally` release, which is the same span whichever await the frame
   * happens to be sitting on. It settles with NO error, so the frame resumes
   * into the ordinary token check and unwinds there — the real cancellation
   * path a `destroy()` (or a newer frame) puts
   * it on, not an error path. */
  settleFrameWork: () => void;
  /** Resolves the device's `lost` promise, which is what a real device does
   * once it goes away — including when we destroyed it ourselves. */
  loseDevice: () => void;
}

/**
 * Builds a `SurfaceComputeRenderer` over a fake GPUDevice. The fake
 * CONFIGURES outcomes (a settle-on-demand device round trip, spies counting
 * destroys) and implements no GPU behavior: pipelines, layouts, bind groups
 * and the LUT texture/sampler are opaque casts, since nothing on the teardown
 * path inspects them. `lost` never settles unless a test calls `loseDevice` —
 * or `lostBeforeConstruction` settles it up front, which is what a device
 * that died during `create()`'s pipeline compiles hands the constructor.
 */
export function createHarness(
  opts: {
    lostBeforeConstruction?: boolean;
    target?: SurfaceComputeTarget;
    /** Live optics lane. */
    optics?: boolean;
  } = {},
): TeardownHarness {
  const work = deferred();
  const lost = deferred();
  const bufferDestroys: ReturnType<typeof vi.fn>[] = [];
  const bufferDescriptors: GPUBufferDescriptor[] = [];
  const deviceDestroy = vi.fn();
  const device = {
    lost: lost.promise,
    // Generous enough that a 2x2 frame is nowhere near the device's ray
    // ceiling this renderer checks before it allocates anything.
    limits: {
      maxBufferSize: 1 << 28,
      maxStorageBufferBindingSize: 1 << 28,
      maxComputeWorkgroupsPerDimension: 65535,
    },
    pushErrorScope: () => {},
    // Both of the allocation's two pops share one promise, so a single
    // `settleFrameWork()` releases the parked frame.
    popErrorScope: () => work.promise,
    createBuffer: (descriptor: GPUBufferDescriptor) => {
      const destroy = vi.fn();
      bufferDestroys.push(destroy);
      bufferDescriptors.push(descriptor);
      return { destroy } as unknown as GPUBuffer;
    },
    createBindGroup: () => ({}) as GPUBindGroup,
    destroy: deviceDestroy,
  } as unknown as GPUDevice;

  // Settled BEFORE the renderer exists, so its constructor's `.then` is
  // already queued to run with nothing registered to hear it.
  if (opts.lostBeforeConstruction) lost.resolve();

  const renderer = new SurfaceComputeRenderer({
    device,
    // The teardown path never reads the target: the packers that do sit past
    // the point a parked frame has reached.
    target: opts.target ?? ({ kind: "ifs" } as unknown as SurfaceComputeTarget),
    marchPipeline: {} as GPUComputePipeline,
    marchLayout: {} as GPUBindGroupLayout,
    shadePipeline: {} as GPUComputePipeline,
    shadeLayout: {} as GPUBindGroupLayout,
    marchPipelineNoSlab: null,
    shadePipelineNoSlab: null,
    transportPipeline: opts.optics ? ({} as GPUComputePipeline) : null,
    transportPipelineNoSlab: null,
    opticsMapsBuf: null,
    seedPipeline: {} as GPUComputePipeline,
    seedLayout: {} as GPUBindGroupLayout,
    seedBuf: {} as GPUBuffer,
    paramsBuf: {} as GPUBuffer,
    shadeBuf: {} as GPUBuffer,
    mapsBuf: {} as GPUBuffer,
    shadeMapsBuf: {} as GPUBuffer,
    lutTex: { createView: () => ({}) } as unknown as GPUTexture,
    lutSamp: {} as GPUSampler,
    software: false,
  });

  return {
    renderer,
    deviceDestroy,
    bufferDestroys,
    bufferDescriptors,
    settleFrameWork: work.resolve,
    loseDevice: lost.resolve,
  };
}

/** Float offsets into the packed shade buffer: the 240-byte legacy+pattern
 * prefix is 60 floats, then the nine lighting lanes. */
export const SHADE_LIGHTING_FLOAT = 60;

export const SHADE_SAMPLE_INDEX_FLOAT = SHADE_LIGHTING_FLOAT + 8 * 4 + 2;

interface LightingDispatchHarness {
  renderer: SurfaceComputeRenderer;
  spec: SurfaceComputeFrameSpec;
  dispatches: { rays: number; groups: number }[];
  shadeWrites: Float32Array[];
  fences: number[];
  deviceDestroy: ReturnType<typeof vi.fn>;
  resume(): void;
  bufferDestroys: ReturnType<typeof vi.fn>[];
  submits: ReturnType<typeof vi.fn>;
  pendingMaps(): number;
  failMaps(): void;
  loseDevice(): void;
}

/** Configured GPU outcomes through the real frame scheduler. No shader math
 * is simulated: every primary ray misses and each readback supplies a known
 * linear sample. Uniform writes, dispatch widths and cancellation are real
 * host code. */
export function lightingDispatchHarness(
  parkShade: boolean | number = false,
  /** Leave the renderer's own readbacks in place, over buffers whose maps
   * stay pending until `failMaps` rejects them; `loseDevice` resolves
   * `device.lost`. */
  holdReadbacks = false,
): LightingDispatchHarness {
  const parked = deferred();
  const lost = deferred();
  const bufferDestroys: ReturnType<typeof vi.fn>[] = [];
  const maps: ((reason: Error) => void)[] = [];
  const submits = vi.fn();
  const dispatches: { rays: number; groups: number }[] = [];
  const shadeWrites: Float32Array[] = [];
  const fences: number[] = [];
  const deviceDestroy = vi.fn();
  const paramsBuf = {} as GPUBuffer;
  const shadeBuf = {} as GPUBuffer;
  const marchPipeline = {} as GPUComputePipeline;
  const shadePipeline = {} as GPUComputePipeline;
  let itemCount = 0;
  let sampleIndex = 0;
  let lastWasShade = false;
  const device = {
    lost: lost.promise,
    limits: {
      maxBufferSize: 1 << 28,
      maxStorageBufferBindingSize: 1 << 28,
      maxComputeWorkgroupsPerDimension: 65535,
      maxTextureDimension2D: 8192,
    },
    pushErrorScope: () => {},
    popErrorScope: async () => null,
    createBuffer: () => {
      const destroy = vi.fn();
      bufferDestroys.push(destroy);
      return {
        destroy,
        mapAsync: () =>
          new Promise<void>((_resolve, reject) => {
            maps.push(reject);
          }),
      };
    },
    createBindGroup: () => ({}),
    queue: {
      writeTexture: () => {},
      writeBuffer: (
        buffer: GPUBuffer,
        offset: number,
        data: ArrayBuffer | ArrayBufferView,
      ) => {
        const bytes = ArrayBuffer.isView(data)
          ? data.buffer.slice(
              data.byteOffset,
              data.byteOffset + data.byteLength,
            )
          : data;
        if (buffer === paramsBuf)
          itemCount = new DataView(bytes).getUint32(56, true);
        if (buffer === shadeBuf) {
          const floats = new Float32Array(bytes);
          shadeWrites.push(floats.slice());
          sampleIndex = floats[SHADE_SAMPLE_INDEX_FLOAT];
        }
      },
      submit: submits,
      onSubmittedWorkDone: () => {
        fences.push(dispatches.length);
        const shouldPark =
          typeof parkShade === "number"
            ? dispatches.length >= parkShade
            : parkShade;
        return shouldPark && lastWasShade ? parked.promise : Promise.resolve();
      },
    },
    createCommandEncoder: () => ({
      beginComputePass: () => {
        let selected: GPUComputePipeline;
        return {
          setPipeline: (pipeline: GPUComputePipeline) => {
            selected = pipeline;
          },
          setBindGroup: () => {},
          dispatchWorkgroups: (groups: number) => {
            lastWasShade = selected === shadePipeline;
            if (lastWasShade) dispatches.push({ rays: itemCount, groups });
          },
          end: () => {},
        };
      },
      copyBufferToBuffer: () => {},
      finish: () => ({}),
    }),
    destroy: deviceDestroy,
  } as unknown as GPUDevice;
  const de = buildSurfaceDE(defaultTransforms(), null, {
    order: 1,
    plane: "xz",
  });
  const renderer = new SurfaceComputeRenderer({
    device,
    target: { kind: "ifs", de },
    marchPipeline,
    shadePipeline,
    marchLayout: {} as GPUBindGroupLayout,
    shadeLayout: {} as GPUBindGroupLayout,
    marchPipelineNoSlab: null,
    shadePipelineNoSlab: null,
    transportPipeline: null,
    transportPipelineNoSlab: null,
    opticsMapsBuf: null,
    seedPipeline: {} as GPUComputePipeline,
    seedLayout: {} as GPUBindGroupLayout,
    seedBuf: {} as GPUBuffer,
    paramsBuf,
    shadeBuf,
    mapsBuf: {} as GPUBuffer,
    shadeMapsBuf: {} as GPUBuffer,
    lutTex: { createView: () => ({}) } as unknown as GPUTexture,
    lightingBackgroundTex: { createView: () => ({}) } as unknown as GPUTexture,
    lutSamp: {} as GPUSampler,
    software: false,
    lighting: true,
  });
  const answer = (name: "staging" | "frame", stub: unknown): void => {
    if (!holdReadbacks) Reflect.set(readbackOf(renderer), name, stub);
  };
  answer(
    "staging",
    async (_buffer: GPUBuffer, bytes: number) =>
      new Uint32Array(bytes / 4).fill(SURFACE_GPU_RAY_MISS).buffer,
  );
  answer(
    "frame",
    async (
      _color: GPUBuffer,
      _staging: GPUBuffer,
      _layer: GPUBuffer,
      _layerStaging: GPUBuffer,
      layerBytes: number,
      colorBytes: number,
    ) => {
      expect(colorBytes).toBe(layerBytes * 4);
      const hdr = new Float32Array(colorBytes / 4);
      for (let p = 0; p < hdr.length; p += 4) {
        hdr[p] = sampleIndex === 0 ? 1.6 : 0;
        hdr[p + 3] = 2 + 65536;
      }
      // Every ray reads back uncovered: coverage 0, fog 0, beta 255, far
      // CoC 255 — the seed's own layer bytes.
      const layer = new Uint8Array(layerBytes);
      for (let p = 0; p < layer.length; p += 4) {
        layer[p + 2] = 255;
        layer[p + 3] = 255;
      }
      return [hdr.buffer, layer.buffer];
    },
  );
  const spec = frameSpec();
  spec.lighting = cloneSurfaceLighting(DEFAULT_SURFACE_LIGHTING);
  spec.lightingRuntime = surfaceLightingRuntime({
    dimension: 3,
    boundingRadius: 2,
  });
  return {
    renderer,
    spec,
    dispatches,
    shadeWrites,
    fences,
    deviceDestroy,
    resume: parked.resolve,
    bufferDestroys,
    submits,
    pendingMaps: () => maps.length,
    failMaps: () => {
      for (const reject of maps) reject(new Error("device lost"));
    },
    loseDevice: lost.resolve,
  };
}

import { resolveSphereInversion } from "../shape/sphere-inversion";
import { buildSphereInversionDE } from "../distance/sphere-inversion-de";
import {
  deferred,
  frameSpec,
  createPaletteResourceHarness,
  systemOf,
  framesOf,
} from "./surface-compute.fixture";
import {
  SURFACE_GPU_RAY_HIT,
  SURFACE_GPU_TRANSPORT_COMPLETE,
  SURFACE_GPU_TRANSPORT_PENDING,
  SURFACE_GPU_TRANSPORT_UNRESOLVED,
  SURFACE_GPU_TRANSPORT_INVALID,
} from "../distance/surface-de-gpu-layout";
import {
  FINITE_TRANSPORT_RUNNING,
  transportWorkBytes,
  TRANSPORT_PATH_BYTES,
  transportLogIndexBytes,
  transportLogDataBytes,
  SPHERE_INVERSION_POOL_RAY_MASK,
  SPHERE_INVERSION_POOL_FRESH_BIT,
  SPHERE_INVERSION_POOL_RAY_BITS,
  SPHERE_INVERSION_POOL_PASS_MASK,
  SPHERE_INVERSION_POOL_SPEC_BIT,
  sphereInversionPoolWord,
} from "../look/finite-transport-work";
import { SurfaceComputeRenderer } from "./surface-compute";
import type { Transform } from "../shape/types";
import { defaultTransforms } from "../examples/presets-flakes";
import type { SurfaceComputeAnyTarget } from "./surface-compute-target";
import { buildSurfaceDE4 } from "../distance/surface-de-build-4d";
import { buildSurfaceDE } from "../distance/surface-de-build";
import {
  SURFACE_COMPUTE_SHADE_HIT_CAP_START,
  SURFACE_COMPUTE_TRANSPORT_DISPATCH_CEILING_MS,
} from "./surface-compute-batches";
import { DIELECTRIC_REPLAY_PASSES } from "../look/surface-dielectric";
import { setSurfaceComputeSchedulePins } from "./surface-compute-pins";

/** A small glass-shaped sphere-inversion subject for the host-loop fakes:
 * the loop never reads its geometry, only its target kind. */
function continuationSphereInversionDE() {
  const r = resolveSphereInversion({
    arrangement: "oct6",
    seed: { kind: "ball", size: 0.28 },
    depth: 2,
  });
  if (!r.ok) throw new Error(r.reasons.join("; "));
  return buildSphereInversionDE(r.construction);
}

interface FiniteHostDispatch {
  submission: number;
  initialize: number;
  counterBefore: number;
  /** The header's per-submission scheduling quantum. */
  quantum: number;
  generation: number;
  rayIds: number[];
  replayPass: number;
  statusBefore: number[];
}

/** Exercise the actual host loop, copies and readbacks over byte-backed GPU
 * buffers. Writes and submitted commands remain queued until a fence or map
 * completes. The simulated kernel supplies only completion outcomes; it does
 * not reproduce optical arithmetic or the continuation implementation. */
function sphereContinuationHarness(
  opts: {
    kind?: "finite" | "finite4" | "sphereInversion";
    chunkPaths?: number;
    /** The sphere-inversion lane's quantum ladder (init field). */
    adaptiveSchedule?: boolean;
    maxPaths?: number;
    parkLabel?: string;
    outcome?: (dispatch: FiniteHostDispatch) => {
      running: number;
      statuses: (number | null)[];
    };
  } = {},
) {
  interface BufferMemory {
    data: ArrayBuffer;
    descriptor: GPUBufferDescriptor;
    destroy: ReturnType<typeof vi.fn>;
  }
  const memory = new Map<GPUBuffer, BufferMemory>();
  const bindGroups = new Map<GPUBindGroup, Map<number, GPUBuffer>>();
  const dispatches: FiniteHostDispatch[] = [];
  const copies: {
    submission: number;
    src: GPUBuffer;
    dst: GPUBuffer;
    srcOffset: number;
    bytes: number;
  }[] = [];
  const maps: string[] = [];
  const completions: {
    kind: "map" | "fence";
    label?: string;
    transportDispatches: number;
  }[] = [];
  const queued: { submission: number; operation: () => void }[] = [];
  const parked = deferred();
  let didPark = false;
  let submission = 0;
  let executingSubmission = 0;
  const completeQueue = (kind: "map" | "fence", label?: string) => {
    const before = dispatches.length;
    for (const command of queued.splice(0)) {
      executingSubmission = command.submission;
      command.operation();
    }
    completions.push({
      kind,
      label,
      transportDispatches: dispatches.length - before,
    });
  };
  const createBuffer = (descriptor: GPUBufferDescriptor): GPUBuffer => {
    const item: BufferMemory = {
      data: new ArrayBuffer(Number(descriptor.size)),
      descriptor,
      destroy: vi.fn(),
    };
    let mapped = false;
    const buffer = {
      size: Number(descriptor.size),
      destroy: item.destroy,
      mapAsync: async () => {
        const label = descriptor.label ?? "";
        maps.push(label);
        if (!didPark && opts.parkLabel === label) {
          didPark = true;
          await parked.promise;
        }
        await Promise.resolve();
        completeQueue("map", label);
        mapped = true;
      },
      getMappedRange: (offset = 0, size = item.data.byteLength - offset) => {
        expect(mapped).toBe(true);
        return item.data.slice(offset, offset + size);
      },
      unmap: () => {
        mapped = false;
      },
    } as unknown as GPUBuffer;
    memory.set(buffer, item);
    return buffer;
  };
  const words = (buffer: GPUBuffer) =>
    new Uint32Array(memory.get(buffer)!.data);
  const plain = (size = 512) =>
    createBuffer({
      size,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
  const paramsBuf = plain();
  const shadeBuf = plain();
  const mapsBuf = plain();
  const pipelines = {
    seed: {} as GPUComputePipeline,
    march: {} as GPUComputePipeline,
    shade: {} as GPUComputePipeline,
    transport: {} as GPUComputePipeline,
  };
  const deviceDestroy = vi.fn();
  const device = {
    lost: new Promise<GPUDeviceLostInfo>(() => {}),
    limits: {
      maxBufferSize: 1 << 28,
      maxStorageBufferBindingSize: 1 << 28,
      maxComputeWorkgroupsPerDimension: 65535,
    },
    pushErrorScope: () => {},
    popErrorScope: async () => null,
    createBuffer,
    createBindGroup: (descriptor: GPUBindGroupDescriptor) => {
      const group = {} as GPUBindGroup;
      const bindings = new Map<number, GPUBuffer>();
      for (const entry of descriptor.entries) {
        if ("buffer" in entry.resource)
          bindings.set(entry.binding, entry.resource.buffer);
      }
      bindGroups.set(group, bindings);
      return group;
    },
    queue: {
      writeTexture: () => {},
      writeBuffer: (
        buffer: GPUBuffer,
        offset: number,
        data: ArrayBuffer | ArrayBufferView,
      ) => {
        const view = ArrayBuffer.isView(data)
          ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
          : new Uint8Array(data);
        const bytes = view.slice();
        queued.push({
          submission: 0,
          operation: () => {
            new Uint8Array(memory.get(buffer)!.data).set(bytes, offset);
          },
        });
      },
      submit: (commands: { operations: (() => void)[] }[]) => {
        submission++;
        for (const command of commands)
          for (const operation of command.operations)
            queued.push({ submission, operation });
      },
      onSubmittedWorkDone: async () => {
        await Promise.resolve();
        completeQueue("fence");
      },
    },
    createCommandEncoder: () => {
      const operations: (() => void)[] = [];
      return {
        beginComputePass: () => {
          let pipeline: GPUComputePipeline;
          let group: GPUBindGroup;
          return {
            setPipeline: (value: GPUComputePipeline) => {
              pipeline = value;
            },
            setBindGroup: (_index: number, value: GPUBindGroup) => {
              group = value;
            },
            dispatchWorkgroups: (count: number) => {
              operations.push(() => {
                if (count === 0) return;
                const bindings = bindGroups.get(group)!;
                const length = words(paramsBuf)[14]; // shared Params.itemCount
                if (pipeline === pipelines.march) {
                  words(bindings.get(5)!).fill(SURFACE_GPU_RAY_HIT, 0, length);
                } else if (pipeline === pipelines.transport) {
                  // The sphere-inversion continuation rides binding 16; an
                  // unchunked session has none (binding 1 is its table).
                  const work =
                    opts.kind === "sphereInversion"
                      ? (bindings.get(16) ?? mapsBuf)
                      : bindings.get(1)!;
                  const header = work === mapsBuf ? [1, 0, 0] : words(work);
                  const status = words(bindings.get(15)!);
                  const rayIds = Array.from(
                    words(bindings.get(2)!).slice(0, length),
                  );
                  const dispatch: FiniteHostDispatch = {
                    submission: executingSubmission,
                    initialize: header[0],
                    counterBefore: header[1],
                    quantum: header[4] ?? 0,
                    generation: header[2],
                    rayIds,
                    replayPass: new Float32Array(
                      memory.get(shadeBuf)!.data,
                    )[56],
                    statusBefore: Array.from(status.slice(0, length)),
                  };
                  dispatches.push(dispatch);
                  const outcome = opts.outcome?.(dispatch) ?? {
                    running:
                      work !== mapsBuf && dispatch.initialize === 1 ? 1 : 0,
                    statuses: rayIds.map((_, i) =>
                      work !== mapsBuf && dispatch.initialize === 1 && i === 0
                        ? FINITE_TRANSPORT_RUNNING
                        : SURFACE_GPU_TRANSPORT_COMPLETE,
                    ),
                  };
                  outcome.statuses.forEach((value, i) => {
                    if (value !== null) status[i] = value;
                  });
                  if (work !== mapsBuf) words(work)[1] = outcome.running;
                  // Non-round f32 bits ensure the diagnostic path is a raw
                  // GPU copy rather than reconstructed display pixels.
                  const records = words(bindings.get(14)!);
                  for (const ray of rayIds) records[ray * 8] = 0x3f800001 + ray;
                }
              });
            },
            end: () => {},
          };
        },
        copyBufferToBuffer: (
          src: GPUBuffer,
          srcOffset: number,
          dst: GPUBuffer,
          dstOffset: number,
          bytes: number,
        ) => {
          operations.push(() => {
            expect(
              memory.get(src)!.descriptor.usage & GPUBufferUsage.COPY_SRC,
            ).not.toBe(0);
            new Uint8Array(memory.get(dst)!.data, dstOffset, bytes).set(
              new Uint8Array(memory.get(src)!.data, srcOffset, bytes),
            );
            copies.push({
              submission: executingSubmission,
              src,
              dst,
              srcOffset,
              bytes,
            });
          });
        },
        finish: () => ({ operations }),
      };
    },
    destroy: deviceDestroy,
  } as unknown as GPUDevice;
  const renderer = new SurfaceComputeRenderer({
    device,
    target: { kind: "sphereInversion", de: continuationSphereInversionDE() },
    marchPipeline: pipelines.march,
    shadePipeline: pipelines.shade,
    marchLayout: {} as GPUBindGroupLayout,
    shadeLayout: {} as GPUBindGroupLayout,
    marchPipelineNoSlab: null,
    shadePipelineNoSlab: null,
    transportPipeline: pipelines.transport,
    transportPipelineNoSlab: null,
    sphereInversionTransportChunkPaths: opts.chunkPaths,
    sphereInversionAdaptiveSchedule: opts.adaptiveSchedule,
    transportMaxPaths: opts.maxPaths,
    opticsMapsBuf: plain(),
    seedPipeline: pipelines.seed,
    seedLayout: {} as GPUBindGroupLayout,
    seedBuf: plain(),
    paramsBuf,
    shadeBuf,
    mapsBuf,
    shadeMapsBuf: plain(),
    lutTex: { createView: () => ({}) } as unknown as GPUTexture,
    lutSamp: {} as GPUSampler,
    software: false,
  });
  const spec = frameSpec();
  spec.width = 3;
  spec.height = 1;
  return {
    renderer,
    spec,
    memory,
    maps,
    completions,
    copies,
    dispatches,
    deviceDestroy,
    resume: parked.resolve,
  };
}

describe("SurfaceComputeRenderer see-through maps", () => {
  /** The default maps with the first `opacities.length` authored. */
  function faded(...opacities: number[]): Transform[] {
    return defaultTransforms().map((t, i) =>
      i < opacities.length ? { ...t, opacity: opacities[i] } : t,
    );
  }

  /** A session whose traced frame is all white while map 0 is there and all
   * black while it is hidden, so a job's brightness IS the share the map
   * covers. `truncated` names the passes a wall budget cuts. */
  async function session(
    dimension: 3 | 4,
    transforms: Transform[],
    truncated: readonly number[] = [],
  ) {
    const target = (t: Transform[]): SurfaceComputeAnyTarget =>
      dimension === 4
        ? { kind: "ifs4", de: buildSurfaceDE4(t) }
        : { kind: "ifs", de: buildSurfaceDE(t) };
    const harness = await createPaletteResourceHarness(
      false,
      target(transforms),
    );
    const { renderer } = harness;
    // Map 0's root-visibility float in its packed record.
    const flag = dimension === 4 ? 30 : 21;
    let live = Float32Array.from(systemOf(renderer).mapsData!);
    harness.bufferWrites.mockImplementation((buffer, _at, data) => {
      if (buffer === systemOf(renderer).mapsBuf)
        live = Float32Array.from(data as Float32Array);
    });
    const jitters: [number, number][] = [];
    const runFrame = vi.fn(
      (
        _token: number,
        _spec: unknown,
        opts: { onProgress?: (...args: unknown[]) => void },
        jitter: [number, number],
      ) => {
        const pass = jitters.push(jitter) - 1;
        const there = live[flag] === 0;
        const pixels = new Uint8Array(4).fill(there ? 255 : 0);
        const layers = new Uint8Array([there ? 255 : 0, 0, 0, there ? 9 : 99]);
        opts.onProgress?.(pixels, layers, 1, 1);
        return Promise.resolve({
          pixels,
          layers,
          width: 1,
          height: 1,
          wallMs: 1,
          gpuMs: 1,
          passes: 1,
          truncated: truncated.includes(pass),
          counts: { hit: there ? 1 : 0 },
        });
      },
    );
    Reflect.set(renderer, "runFrame", runFrame);
    const spec = { ...frameSpec(), width: 1, height: 1 };
    return { renderer, spec, jitters, runFrame, target };
  }

  /** The linear light of a job's one pixel. */
  const light = (frame: { pixels: Uint8Array } | null): number =>
    Math.pow(frame!.pixels[0] / 255, 2.2);

  it.each([3, 4] as const)(
    "covers the slider's share of what is behind in %sD, at one sample per pixel",
    async (dimension) => {
      const s = await session(dimension, faded(0.25));
      const frame = await s.renderer.renderFrame(s.spec);
      expect(light(frame)).toBeCloseTo(0.25, 2);
      expect(frame!.layers[0]).toBe(Math.round(0.25 * 255));
      expect(s.jitters).toEqual([
        [0.5, 0.5],
        [0.5, 0.5],
      ]);
      s.renderer.destroy();
    },
  );

  it("rounds antialiasing up to whole rounds and keeps the same mean", async () => {
    const s = await session(3, faded(0.25, 0.5));
    const frame = await s.renderer.renderFrame(s.spec, { samples: 5 });
    expect(s.runFrame).toHaveBeenCalledTimes(8);
    expect(light(frame)).toBeCloseTo(0.25, 2);
    s.renderer.destroy();
  });

  it("traces one frame for a document whose maps are all solid", async () => {
    const s = await session(3, faded(1));
    await s.renderer.renderFrame(s.spec);
    expect(s.runFrame).toHaveBeenCalledTimes(1);
    s.renderer.destroy();
  });

  it("presents only completed rounds, reporting progress alone before the first", async () => {
    const s = await session(3, faded(0.25));
    const shown: number[] = [];
    const held: number[] = [];
    await s.renderer.renderFrame(s.spec, {
      samples: 4,
      onHeldProgress: (done, total) => held.push(done / total),
      onProgress: (pixels) => shown.push(light({ pixels })),
    });
    expect(held).toEqual([0.25, 0.25, 0.5]);
    expect(shown).toHaveLength(2);
    for (const value of shown) expect(value).toBeCloseTo(0.25, 2);
    s.renderer.destroy();
  });

  it("finishes the first round under a spent budget and says it was cut", async () => {
    const s = await session(3, faded(0.25), [0]);
    const frame = await s.renderer.renderFrame(s.spec, { budgetMs: 0 });
    expect(s.runFrame).toHaveBeenCalledTimes(2);
    expect(frame!.truncated).toBe(true);
    expect(light(frame)).toBeCloseTo(0.25, 2);
    s.renderer.destroy();
  });

  it("blends a drag's preview from three frames, merging the closest opacities", async () => {
    const s = await session(3, faded(0.25, 0.5, 0.75));
    const frame = await s.renderer.renderFrame(s.spec, { budgetMs: 1000 });
    expect(s.runFrame).toHaveBeenCalledTimes(3);
    expect(light(frame)).toBeCloseTo(0.375, 2);
    expect(frame!.opacityStates).toBe(3);
    await s.renderer.renderFrame(s.spec);
    expect(s.runFrame).toHaveBeenCalledTimes(3 + 8);
    s.renderer.destroy();
  });

  it("focuses where most of the light comes from", async () => {
    const mostlyThere = await session(3, faded(0.75));
    const mostlyGone = await session(3, faded(0.25));
    const depth = async (s: typeof mostlyThere): Promise<number> =>
      (await s.renderer.renderFrame(s.spec))!.layers[3];
    expect(await depth(mostlyThere)).toBe(9);
    expect(await depth(mostlyGone)).toBe(255);
    mostlyThere.renderer.destroy();
    mostlyGone.renderer.destroy();
  });

  it("leaves a swapped-in system's maps alone once its job is superseded", async () => {
    const s = await session(3, faded(0.25));
    const trace = s.runFrame.getMockImplementation()!;
    s.runFrame.mockImplementationOnce((...args) => {
      expect(
        s.renderer.setSystem({
          target: s.target(faded(0.5)),
          colors: defaultTransforms().map(() => [1, 1, 1]),
          trapIndices: defaultTransforms().map(() => 0),
          materials: null,
        }),
      ).toBeNull();
      s.renderer.cancel();
      return trace(...args);
    });
    expect(await s.renderer.renderFrame(s.spec)).toBeNull();
    expect(s.runFrame).toHaveBeenCalledTimes(1);
    expect(light(await s.renderer.renderFrame(s.spec))).toBeCloseTo(0.5, 2);
    s.renderer.destroy();
  });
});

describe("SurfaceComputeRenderer sphere-inversion glass continuation", () => {
  function glassTarget(): SurfaceComputeAnyTarget {
    return { kind: "sphereInversion", de: continuationSphereInversionDE() };
  }

  it("binds its continuation at 16, the pending chain's log at 19/20, beside the table it leaves at 1", async () => {
    const h = await createPaletteResourceHarness(
      false,
      glassTarget(),
      false,
      [],
      { backend: "sphereInversion" },
    );
    const shadeLayout = Array.from(h.layoutDescriptors[1].entries);
    expect(
      shadeLayout.filter((e) => e.buffer && e.buffer.type !== "uniform"),
    ).toHaveLength(12);
    expect(shadeLayout.find((e) => e.binding === 1)?.buffer?.type).toBe(
      "read-only-storage",
    );
    expect(shadeLayout.find((e) => e.binding === 16)?.buffer?.type).toBe(
      "storage",
    );
    expect(shadeLayout.find((e) => e.binding === 19)?.buffer?.type).toBe(
      "storage",
    );
    expect(shadeLayout.find((e) => e.binding === 20)?.buffer?.type).toBe(
      "storage",
    );
    const transport = h.shaderSources.find((src) =>
      src.includes("fn transportRays("),
    );
    expect(transport).toContain(
      "@group(0) @binding(16) var<storage, read_write> siWork: SiTransportBatch;",
    );
    expect(transport).toContain(
      "@group(0) @binding(19) var<storage, read_write> transportLogIndex: array<u32>;",
    );
    expect(transport).toContain(
      "@group(0) @binding(20) var<storage, read_write> transportLogData: array<u32>;",
    );
    // The consume rule and the write, on the estimator query's site.
    expect(transport).toContain("hitFromLog = true;");
    expect(transport).toContain("transportLogData[outReg + 2u] = wIdx + 1u;");
    expect(transport).toContain(
      "processed - chunkStartProcessed >= siWork.quantum",
    );
    await framesOf(h.renderer).allocate(17);
    const work = h.bufferDescriptors.filter(
      (b) => b.label === "si-transport-work",
    );
    expect(work).toHaveLength(1);
    expect(work[0].size).toBe(transportWorkBytes(17, TRANSPORT_PATH_BYTES));
    const logIndex = h.bufferDescriptors.find(
      (b) => b.label === "si-transport-log-index",
    );
    expect(logIndex?.size).toBe(transportLogIndexBytes(16384));
    const logData = h.bufferDescriptors.find(
      (b) => b.label === "si-transport-log-data",
    );
    expect(logData?.size).toBe(transportLogDataBytes());
    const entry = (group: number, binding: number) =>
      Array.from(h.bindGroups[group].entries).find((e) => e.binding === binding)
        ?.resource;
    // The table stays the table in both groups; the work and the log pair
    // are the shade entry's own.
    expect(entry(1, 1)).toEqual(entry(0, 1));
    expect(entry(1, 16)).toBeDefined();
    expect(entry(0, 16)).toBeUndefined();
    expect(entry(1, 19)).toBeDefined();
    expect(entry(1, 20)).toBeDefined();
    expect(entry(0, 19)).toBeUndefined();
    h.renderer.destroy();
  });

  it("traces without the log when it is off: the old layout, kernel text, and buffers", async () => {
    const h = await createPaletteResourceHarness(
      false,
      glassTarget(),
      false,
      [],
      { backend: "sphereInversion", transportLogOff: true },
    );
    const shadeLayout = Array.from(h.layoutDescriptors[1].entries);
    expect(
      shadeLayout.filter((e) => e.buffer && e.buffer.type !== "uniform"),
    ).toHaveLength(10);
    expect(shadeLayout.some((e) => e.binding === 19)).toBe(false);
    expect(shadeLayout.some((e) => e.binding === 20)).toBe(false);
    const transport = h.shaderSources.find((src) =>
      src.includes("fn transportRays("),
    );
    expect(transport).not.toContain("transportLogIndex");
    expect(transport).not.toContain("transportLogData");
    expect(transport).not.toContain("hitFromLog");
    await framesOf(h.renderer).allocate(17);
    expect(
      h.bufferDescriptors.some((b) => b.label === "si-transport-log-index"),
    ).toBe(false);
    expect(
      h.bufferDescriptors.some((b) => b.label === "si-transport-log-data"),
    ).toBe(false);
    h.renderer.destroy();
  });

  it("keeps the uninterrupted control's nine bindings and kernel text when the quantum is zero", async () => {
    const h = await createPaletteResourceHarness(
      false,
      glassTarget(),
      false,
      [],
      { backend: "sphereInversion", chunkPaths: 0 },
    );
    const shadeLayout = Array.from(h.layoutDescriptors[1].entries);
    expect(
      shadeLayout.filter((e) => e.buffer && e.buffer.type !== "uniform"),
    ).toHaveLength(9);
    expect(shadeLayout.some((e) => e.binding === 16)).toBe(false);
    for (const src of h.shaderSources) {
      expect(src).not.toContain("siWork");
      expect(src).not.toContain("Work.quantum");
    }
    await framesOf(h.renderer).allocate(17);
    expect(
      h.bufferDescriptors.some((b) => b.label === "si-transport-work"),
    ).toBe(false);
    h.renderer.destroy();
  });

  it("resumes a paused trace from the same slot list through its own running counter", async () => {
    const h = sphereContinuationHarness({ kind: "sphereInversion" });
    const frame = await h.renderer.renderFrame(h.spec);
    expect(frame?.transport?.resolved).toBe(3);
    expect(frame?.transport?.continuationChunks).toBe(1);
    expect(
      h.dispatches.map((d) => [d.initialize, d.generation, d.rayIds]),
    ).toEqual([
      [1, 1, [0, 1, 2]],
      [0, 1, [0, 1, 2]],
    ]);
    expect(
      h.copies.filter(
        (c) => h.memory.get(c.dst)!.descriptor.label === "si-transport-running",
      ),
    ).toHaveLength(2);
    h.renderer.destroy();
  });

  it("pilots at one workgroup and grows on its worst CHUNK, not on the batch the chunks sum to", async () => {
    let now = 0;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
    // Four chunks of 150 ms: every submission is well under the transport
    // ceiling, while the batch they sum to (600 ms) is over it. Judged per
    // submission the lane grows; judged per batch it would stay pinned.
    const chunks = new Map<number, number>();
    const h = sphereContinuationHarness({
      kind: "sphereInversion",
      outcome: (d) => {
        now += 150;
        const k = (chunks.get(d.generation) ?? 0) + 1;
        chunks.set(d.generation, k);
        const running = k < 4 ? d.rayIds.length : 0;
        return {
          running,
          statuses: d.rayIds.map(() =>
            running > 0
              ? FINITE_TRANSPORT_RUNNING
              : SURFACE_GPU_TRANSPORT_COMPLETE,
          ),
        };
      },
    });
    try {
      h.spec.width = 400;
      const frame = await h.renderer.renderFrame(h.spec);
      expect(frame?.transport?.resolved).toBe(400);
      const batches = h.dispatches
        .filter((d) => d.initialize === 1)
        .map((d) => d.rayIds.length);
      expect(batches[0]).toBe(SURFACE_COMPUTE_SHADE_HIT_CAP_START);
      expect(batches[1]).toBeGreaterThan(SURFACE_COMPUTE_SHADE_HIT_CAP_START);
      expect(4 * 150).toBeGreaterThan(
        SURFACE_COMPUTE_TRANSPORT_DISPATCH_CEILING_MS,
      );
    } finally {
      h.renderer.destroy();
      clock.mockRestore();
    }
  });

  it("grows a drained pool's quantum from the base", async () => {
    let now = 0;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
    // A batch whose chunks each cost 5 ms and stay running for six chunks:
    // far under the ladder's growth line, so every chunk doubles the next.
    const chunks = new Map<number, number>();
    const h = sphereContinuationHarness({
      kind: "sphereInversion",
      chunkPaths: 32,
      adaptiveSchedule: true,
      outcome: (d) => {
        now += 5;
        const k = (chunks.get(d.generation) ?? 0) + 1;
        chunks.set(d.generation, k);
        const running = k < 6 ? d.rayIds.length : 0;
        return {
          running,
          statuses: d.rayIds.map(() =>
            running > 0
              ? FINITE_TRANSPORT_RUNNING
              : SURFACE_GPU_TRANSPORT_COMPLETE,
          ),
        };
      },
    });
    try {
      const frame = await h.renderer.renderFrame(h.spec);
      expect(frame?.transport?.resolved).toBe(3);
      expect(h.dispatches.map((d) => d.quantum)).toEqual([
        32, 64, 128, 256, 512, 1024,
      ]);
    } finally {
      h.renderer.destroy();
      clock.mockRestore();
    }
  });

  it("holds the base quantum while the pool can still widen (width first)", async () => {
    let now = 0;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
    // Cheap chunks (5 ms, far under the growth line) over 5,000 hits: every
    // trace pauses once. While rays wait in the queue and the width is
    // under capacity, the quantum must stay at the base so the width
    // ladder keeps its base-quantum chunks to learn from.
    const seen = new Set<number>();
    const h = sphereContinuationHarness({
      kind: "sphereInversion",
      chunkPaths: 32,
      adaptiveSchedule: true,
      outcome: (d) => {
        now += 5;
        const statuses = d.rayIds.map((w) => {
          const ray = w & SPHERE_INVERSION_POOL_RAY_MASK;
          if ((w & SPHERE_INVERSION_POOL_FRESH_BIT) !== 0) {
            seen.add(ray);
            return FINITE_TRANSPORT_RUNNING;
          }
          return SURFACE_GPU_TRANSPORT_COMPLETE;
        });
        return {
          running: statuses.filter((v) => v === FINITE_TRANSPORT_RUNNING)
            .length,
          statuses,
        };
      },
    });
    try {
      h.spec.width = 5000;
      const frame = await h.renderer.renderFrame(h.spec);
      expect(frame?.transport?.resolved).toBe(5000);
      const widths = h.dispatches.map((d) => d.rayIds.length);
      expect(widths.slice(0, 5)).toEqual([64, 128, 256, 512, 1024]);
      expect(h.dispatches.slice(0, 5).map((d) => d.quantum)).toEqual([
        32, 32, 32, 32, 32,
      ]);
    } finally {
      h.renderer.destroy();
      clock.mockRestore();
    }
  });

  it("refills a finished pool slot with the next queued ray, fresh", async () => {
    // 100 hits against a one-workgroup opening width: the first chunk
    // holds 64 rays, every trace completes at once, and the next chunk's
    // slots carry the remaining 36 rays with the fresh bit set.
    const h = sphereContinuationHarness({
      kind: "sphereInversion",
      chunkPaths: 32,
      adaptiveSchedule: true,
      outcome: (d) => ({
        running: 0,
        statuses: d.rayIds.map(() => SURFACE_GPU_TRANSPORT_COMPLETE),
      }),
    });
    try {
      h.spec.width = 100;
      const frame = await h.renderer.renderFrame(h.spec);
      expect(frame?.transport?.resolved).toBe(100);
      const fresh = SPHERE_INVERSION_POOL_FRESH_BIT;
      const [first, second] = h.dispatches;
      expect(first.rayIds).toHaveLength(64);
      expect(first.rayIds.every((w) => (w & fresh) !== 0)).toBe(true);
      expect(
        first.rayIds.map((w) => w & SPHERE_INVERSION_POOL_RAY_MASK),
      ).toEqual(Array.from({ length: 64 }, (_, i) => i));
      expect(
        second.rayIds
          .filter((w) => (w & fresh) !== 0)
          .map((w) => w & SPHERE_INVERSION_POOL_RAY_MASK),
      ).toEqual(Array.from({ length: 36 }, (_, i) => 64 + i));
    } finally {
      h.renderer.destroy();
    }
  });

  it("re-queues a pending trace at its next replay pass instead of waiting for the pass to end", async () => {
    // Ray 0 comes back PENDING at pass 0 while ray 1 keeps running; the
    // next chunk restarts ray 0 at pass 1 beside ray 1's continuation.
    let chunk = 0;
    const h = sphereContinuationHarness({
      kind: "sphereInversion",
      chunkPaths: 32,
      adaptiveSchedule: true,
      outcome: (d) => {
        chunk++;
        return {
          running: chunk === 1 ? 1 : 0,
          statuses: d.rayIds.map((w, i) => {
            const ray = w & SPHERE_INVERSION_POOL_RAY_MASK;
            if (chunk === 1)
              return ray === 0
                ? SURFACE_GPU_TRANSPORT_PENDING
                : ray === 1
                  ? FINITE_TRANSPORT_RUNNING
                  : SURFACE_GPU_TRANSPORT_COMPLETE;
            return i < 3 ? SURFACE_GPU_TRANSPORT_COMPLETE : null;
          }),
        };
      },
    });
    try {
      const frame = await h.renderer.renderFrame(h.spec);
      expect(frame?.transport?.resolved).toBe(3);
      expect(frame?.transport?.passes).toBe(2);
      const second = h.dispatches[1].rayIds;
      const pass = (w: number) =>
        (w >>> SPHERE_INVERSION_POOL_RAY_BITS) &
        SPHERE_INVERSION_POOL_PASS_MASK;
      // Slot 0 restarts ray 0 at pass 1; slot 1 resumes ray 1 unflagged.
      expect(second[0] & SPHERE_INVERSION_POOL_RAY_MASK).toBe(0);
      expect(pass(second[0])).toBe(1);
      expect(second[0] & SPHERE_INVERSION_POOL_FRESH_BIT).not.toBe(0);
      expect(second[1]).toBe(1);
    } finally {
      h.renderer.destroy();
    }
  });

  describe("speculative replay passes", () => {
    const flags =
      SPHERE_INVERSION_POOL_SPEC_BIT | SPHERE_INVERSION_POOL_FRESH_BIT;
    const keyOf = (w: number) => (w & ~flags) >>> 0;
    const key = (ray: number, pass: number) =>
      sphereInversionPoolWord(ray, pass, false);
    const isSpec = (w: number) => (w & SPHERE_INVERSION_POOL_SPEC_BIT) !== 0;
    const isFresh = (w: number) => (w & SPHERE_INVERSION_POOL_FRESH_BIT) !== 0;
    const R = FINITE_TRANSPORT_RUNNING;
    const C = SURFACE_GPU_TRANSPORT_COMPLETE;
    const P = SURFACE_GPU_TRANSPORT_PENDING;
    const U = SURFACE_GPU_TRANSPORT_UNRESOLVED;
    /** A pool over glass rays whose kernel answers each dispatched word
     * from `script(key, n, word)`, `n` counting that key's dispatches
     * (1-based) within the frame. The parked sentinel answers INVALID, as
     * the kernel's bounds guard does. `primed` first renders a frame in
     * which ray 0 goes pending once at pass 0: the prediction the measured
     * frame at the same raster seeds. */
    const scripted = async (
      script: (k: number, n: number, word: number) => number,
      primed = true,
      width = 3,
    ) => {
      const seen = new Map<number, number>();
      let priming = primed;
      const h = sphereContinuationHarness({
        kind: "sphereInversion",
        chunkPaths: 32,
        adaptiveSchedule: true,
        outcome: (d) => {
          const statuses = d.rayIds.map((w) => {
            if (
              (w & SPHERE_INVERSION_POOL_RAY_MASK) ===
              SPHERE_INVERSION_POOL_RAY_MASK
            )
              return SURFACE_GPU_TRANSPORT_INVALID;
            const k = keyOf(w);
            const n = (seen.get(k) ?? 0) + 1;
            seen.set(k, n);
            if (priming) return k === key(0, 0) ? P : C;
            return script(k, n, w);
          });
          return {
            running: statuses.filter((v) => v === R).length,
            statuses,
          };
        },
      });
      h.spec.width = width;
      if (primed) {
        const primer = await h.renderer.renderFrame(h.spec);
        expect(primer?.transport?.passes).toBe(2);
        priming = false;
        seen.clear();
      }
      const before = h.dispatches.length;
      return { h, measured: () => h.dispatches.slice(before) };
    };
    const wordsOf = (dispatches: FiniteHostDispatch[], k: number) =>
      dispatches.flatMap((d) => d.rayIds.filter((w) => keyOf(w) === k));

    it("seeds a predicted pixel's next pass beside its pass 0, and makes it the real pass when pass 0 goes pending", async () => {
      const { h, measured } = await scripted((k, n) =>
        k === key(0, 0)
          ? n < 4
            ? R
            : P
          : k === key(0, 1)
            ? n < 6
              ? R
              : C
            : C,
      );
      try {
        const frame = await h.renderer.renderFrame(h.spec);
        expect(frame?.transport?.resolved).toBe(3);
        expect(frame?.transport?.passes).toBe(2);
        const [first] = measured();
        // The first chunk carries pass 0 and its speculated pass 1 together.
        expect(first.rayIds.map(keyOf)).toContain(key(0, 1));
        const pass1 = wordsOf(measured(), key(0, 1));
        expect(isSpec(pass1[0]) && isFresh(pass1[0])).toBe(true);
        // Speculative through chunk 4, where pass 0 goes pending; then the
        // same trace resumes unflagged. Never restarted.
        expect(pass1.slice(0, 4).every(isSpec)).toBe(true);
        expect(pass1.slice(4).every((w) => w === key(0, 1))).toBe(true);
        expect(pass1.filter(isFresh)).toHaveLength(1);
      } finally {
        h.renderer.destroy();
      }
    });

    it("commits a speculative trace that finished in the same chunk its predecessor went pending", async () => {
      const { h, measured } = await scripted((k, n, w) =>
        k === key(0, 0)
          ? n < 4
            ? R
            : P
          : k === key(0, 1)
            ? isSpec(w)
              ? n < 4
                ? R
                : C
              : C // the commit re-reports the stored status
            : C,
      );
      try {
        const frame = await h.renderer.renderFrame(h.spec);
        expect(frame?.transport?.resolved).toBe(3);
        expect(frame?.transport?.passes).toBe(2);
        const pass1 = wordsOf(measured(), key(0, 1));
        // Four speculative chunks, then ONE commit: same slot, unflagged.
        expect(pass1.filter(isSpec)).toHaveLength(4);
        expect(pass1.at(-1)).toBe(key(0, 1));
        expect(pass1.filter((w) => !isSpec(w))).toHaveLength(1);
      } finally {
        h.renderer.destroy();
      }
    });

    it("holds a speculative trace that fails before its predecessor finishes, and commits it when the predecessor goes pending", async () => {
      // A later pass can fail sooner (its stack fills first).
      const { h, measured } = await scripted((k, n) =>
        k === key(0, 0) ? (n < 5 ? R : P) : k === key(0, 1) ? U : C,
      );
      try {
        const frame = await h.renderer.renderFrame(h.spec);
        expect(frame?.transport?.resolved).toBe(2);
        expect(frame?.transport?.unresolved).toBe(1);
        expect(frame?.transport?.passes).toBe(2);
        const pass1 = wordsOf(measured(), key(0, 1));
        expect(pass1.filter(isFresh)).toHaveLength(1);
        expect(pass1.at(-1)).toBe(key(0, 1));
        expect(pass1.filter((w) => !isSpec(w))).toHaveLength(1);
      } finally {
        h.renderer.destroy();
      }
    });

    it("drops a held speculative result when its predecessor finishes for good", async () => {
      const { h, measured } = await scripted((k, n) =>
        k === key(0, 0) ? (n < 5 ? R : C) : k === key(0, 1) ? U : C,
      );
      try {
        const frame = await h.renderer.renderFrame(h.spec);
        expect(frame?.transport?.resolved).toBe(3);
        expect(frame?.transport?.unresolved).toBe(0);
        expect(frame?.transport?.passes).toBe(1);
        expect(wordsOf(measured(), key(0, 1)).some((w) => !isSpec(w))).toBe(
          false,
        );
      } finally {
        h.renderer.destroy();
      }
    });

    it("parks a running speculative slot, unwritten, when its predecessor finishes for good", async () => {
      // Ray 0's pass 0 completes in chunk 3 while its pass 1 still runs;
      // ray 1 keeps the pool going and the parked slot inside the width.
      const { h, measured } = await scripted(
        (k, n) =>
          k === key(0, 0)
            ? n < 3
              ? R
              : C
            : k === key(3, 0)
              ? n < 7
                ? R
                : C
              : k === key(0, 1)
                ? R
                : C,
        true,
        4,
      );
      try {
        const frame = await h.renderer.renderFrame(h.spec);
        expect(frame?.transport?.resolved).toBe(4);
        const after = measured().slice(3);
        expect(after.length).toBeGreaterThan(0);
        expect(
          after.some((d) => d.rayIds.some((w) => keyOf(w) === key(0, 1))),
        ).toBe(false);
        expect(after[0].rayIds).toContain(SPHERE_INVERSION_POOL_RAY_MASK);
      } finally {
        h.renderer.destroy();
      }
    });

    it("never speculates a ray that has not gone pending without a prediction, nor across a raster change", async () => {
      // The 4D starter's shape: long traces, none pending. Every chunk waits
      // for its slowest lane, so speculating them would only slow them.
      const cold = await scripted(
        (k, n) => (k === key(0, 0) ? (n < 6 ? R : C) : C),
        false,
      );
      const moved = await scripted((k, n) =>
        k === key(0, 0) ? (n < 6 ? R : C) : C,
      );
      try {
        await cold.h.renderer.renderFrame(cold.h.spec);
        moved.h.spec.width = 4;
        await moved.h.renderer.renderFrame(moved.h.spec);
        for (const { measured } of [cold, moved])
          expect(measured().some((d) => d.rayIds.some((w) => isSpec(w)))).toBe(
            false,
          );
      } finally {
        cold.h.renderer.destroy();
        moved.h.renderer.destroy();
      }
    });

    it("stops speculating once a prediction fails to come true, and re-arms when the pending set repeats", async () => {
      // Primer: ray 0 pending. Frame A: ray 0 completes (the guess was
      // wrong). Frame B: ray 0 pending again, but unspeculated. Frame C:
      // pending again, and speculated.
      // (Frame B's pending pass 0 still chains its pass 2 ahead of the
      // real pass 1 — SPEC_AHEAD, the ray's own evidence — so the
      // prediction is read off pass 1 alone.)
      let frame = "A";
      const { h, measured } = await scripted((k) =>
        k === key(0, 0) ? (frame === "A" ? C : P) : C,
      );
      try {
        const specPass1 = (ds: FiniteHostDispatch[]) =>
          ds.some((d) =>
            d.rayIds.some((w) => isSpec(w) && keyOf(w) === key(0, 1)),
          );
        const at = () => h.dispatches.length;
        await h.renderer.renderFrame(h.spec);
        expect(specPass1(measured())).toBe(true); // trusted once
        let before = at();
        frame = "B";
        await h.renderer.renderFrame(h.spec);
        expect(specPass1(h.dispatches.slice(before))).toBe(false);
        before = at();
        frame = "C";
        await h.renderer.renderFrame(h.spec);
        expect(specPass1(h.dispatches.slice(before))).toBe(true);
      } finally {
        h.renderer.destroy();
      }
    });

    it("keeps one pass speculated ahead of a cold ray that went pending", async () => {
      // No prediction: ray 0 goes pending at passes 0 and 1 and completes
      // at pass 2. Pass 2 runs speculatively beside the real pass 1, and
      // pass 3 beside the promoted pass 2, killed unwritten at its end.
      const { h, measured } = await scripted(
        (k, n) =>
          k === key(0, 0)
            ? n < 3
              ? R
              : P
            : k === key(0, 1)
              ? n < 3
                ? R
                : P
              : k === key(0, 2)
                ? n < 8
                  ? R
                  : C
                : k === key(0, 3)
                  ? R
                  : C,
        false,
      );
      try {
        const frame = await h.renderer.renderFrame(h.spec);
        expect(frame?.transport?.resolved).toBe(3);
        expect(frame?.transport?.passes).toBe(3);
        const ds = measured();
        const pass1 = wordsOf(ds, key(0, 1));
        const pass2 = wordsOf(ds, key(0, 2));
        const pass3 = wordsOf(ds, key(0, 3));
        // Pass 1 is real from the start (nothing predicted it).
        expect(pass1.some(isSpec)).toBe(false);
        // Pass 2 starts speculatively beside pass 1, once, and becomes real.
        expect(pass2.filter(isFresh)).toHaveLength(1);
        expect(isSpec(pass2[0])).toBe(true);
        expect(pass2.at(-1)).toBe(key(0, 2));
        // Pass 3 only ever ran speculatively, and never past pass 2's end.
        expect(pass3.length).toBeGreaterThan(0);
        expect(pass3.every(isSpec)).toBe(true);
        let lastPass2 = -1;
        ds.forEach((d, i) => {
          if (d.rayIds.some((w) => keyOf(w) === key(0, 2))) lastPass2 = i;
        });
        expect(
          ds
            .slice(lastPass2 + 1)
            .some((d) => d.rayIds.some((w) => keyOf(w) === key(0, 3))),
        ).toBe(false);
      } finally {
        h.renderer.destroy();
      }
    });

    it("never chains a ray the prediction seeded", async () => {
      // Primed: ray 0 predicted to pass 1. It goes pending at pass 0 and
      // completes at pass 1, so its promoted pass 1 is its last: nothing
      // runs at pass 2.
      const { h, measured } = await scripted((k, n) =>
        k === key(0, 0)
          ? n < 3
            ? R
            : P
          : k === key(0, 1)
            ? n < 6
              ? R
              : C
            : C,
      );
      try {
        const frame = await h.renderer.renderFrame(h.spec);
        expect(frame?.transport?.passes).toBe(2);
        expect(wordsOf(measured(), key(0, 2))).toHaveLength(0);
      } finally {
        h.renderer.destroy();
      }
    });

    it("never chains past the last replay pass", async () => {
      const { h, measured } = await scripted(
        (k) =>
          (k >>> SPHERE_INVERSION_POOL_RAY_BITS) + 1 <
            DIELECTRIC_REPLAY_PASSES &&
          (k & SPHERE_INVERSION_POOL_RAY_MASK) === 0
            ? P
            : C,
        false,
      );
      try {
        const frame = await h.renderer.renderFrame(h.spec);
        expect(frame?.transport?.passes).toBe(DIELECTRIC_REPLAY_PASSES);
        const passes = measured()
          .flatMap((d) => d.rayIds)
          .filter((w) => (w & SPHERE_INVERSION_POOL_RAY_MASK) === 0)
          .map(
            (w) =>
              (keyOf(w) >>> SPHERE_INVERSION_POOL_RAY_BITS) &
              SPHERE_INVERSION_POOL_PASS_MASK,
          );
        expect(Math.max(...passes)).toBe(DIELECTRIC_REPLAY_PASSES - 1);
      } finally {
        h.renderer.destroy();
      }
    });

    it("marks a budget cut in the pool's serial tail, and only there", async () => {
      // The wall is jumped past the budget from the pool's second chunk
      // on. Three rays fit the first chunk, so the cut finds an empty
      // queue: the tail. Two hundred do not, so the cut finds rays still
      // owed a slot: not the tail.
      const realNow = performance.now.bind(performance);
      let offset = 0;
      const clock = vi
        .spyOn(performance, "now")
        .mockImplementation(() => realNow() + offset);
      try {
        const cut = async (width: number) => {
          const { h } = await scripted(
            (k, n) => {
              if (n >= 2) offset = 1e9;
              return k === key(0, 0) ? R : C;
            },
            false,
            width,
          );
          try {
            offset = 0;
            return await h.renderer.renderFrame(h.spec, { budgetMs: 1e8 });
          } finally {
            h.renderer.destroy();
          }
        };
        const tail = await cut(3);
        expect(tail?.truncated).toBe(true);
        expect(tail?.transport?.tailCut).toBe("budget");
        const early = await cut(200);
        expect(early?.truncated).toBe(true);
        expect(early?.transport?.tailCut).toBeUndefined();
      } finally {
        clock.mockRestore();
      }
    });

    it("yields its serial tail to endTail, and never before every ray had a slot", async () => {
      // Two hundred rays outnumber the first chunks, so endTail is asked
      // only once the queue drains; ray 0 is still running then.
      const run = async (endTail: () => boolean) => {
        const { h } = await scripted(
          (k, n) => (k === key(0, 0) ? (n < 40 ? R : C) : C),
          false,
          200,
        );
        try {
          return await h.renderer.renderFrame(h.spec, { endTail });
        } finally {
          h.renderer.destroy();
        }
      };
      const yielded = await run(() => true);
      expect(yielded?.truncated).toBe(true);
      expect(yielded?.transport?.tailCut).toBe("yielded");
      expect(yielded?.transport?.resolved).toBe(199);
      const whole = await run(() => false);
      expect(whole?.truncated).toBe(false);
      expect(whole?.transport?.tailCut).toBeUndefined();
      expect(whole?.transport?.resolved).toBe(200);
    });

    it("never speculates under ?surfacesispec=0", async () => {
      const { h, measured } = await scripted((k, n) =>
        k === key(0, 0) ? (n < 4 ? R : P) : C,
      );
      setSurfaceComputeSchedulePins({ siSpecOff: true });
      try {
        const frame = await h.renderer.renderFrame(h.spec);
        expect(frame?.transport?.resolved).toBe(3);
        expect(measured().some((d) => d.rayIds.some((w) => isSpec(w)))).toBe(
          false,
        );
      } finally {
        setSurfaceComputeSchedulePins({});
        h.renderer.destroy();
      }
    });
  });

  it("keeps a pinned quantum fixed: without the ladder every chunk runs the base", async () => {
    const chunks = new Map<number, number>();
    const h = sphereContinuationHarness({
      kind: "sphereInversion",
      chunkPaths: 32,
      outcome: (d) => {
        const k = (chunks.get(d.generation) ?? 0) + 1;
        chunks.set(d.generation, k);
        const running = k < 4 ? d.rayIds.length : 0;
        return {
          running,
          statuses: d.rayIds.map(() =>
            running > 0
              ? FINITE_TRANSPORT_RUNNING
              : SURFACE_GPU_TRANSPORT_COMPLETE,
          ),
        };
      },
    });
    try {
      await h.renderer.renderFrame(h.spec);
      expect(h.dispatches.map((d) => d.quantum)).toEqual([32, 32, 32, 32]);
    } finally {
      h.renderer.destroy();
    }
  });
});

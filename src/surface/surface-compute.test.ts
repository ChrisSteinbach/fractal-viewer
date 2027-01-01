import { buildSurfaceDE } from "../distance/surface-de-build";
import { defaultTransforms } from "../examples/presets-flakes";
import { SurfaceComputeRenderer } from "./surface-compute";
import {
  readbackOf,
  createHarness,
  frameSpec,
  flushMicrotasks,
  lightingDispatchHarness,
} from "./surface-compute.fixture";
import {
  SURFACE_GPU_RAY_MISS,
  SURFACE_GPU_RAY_ACTIVE,
} from "../distance/surface-de-gpu-layout";
import { setSurfaceComputeSchedulePins } from "./surface-compute-pins";
import {
  SURFACE_COMPUTE_FENCE_GROUP_STAGED_BYTES,
  SURFACE_COMPUTE_PASS_TARGET_MS,
} from "./surface-compute-batches";

/** The real unlit frame loop over a fake device that records every queue
 * write (target, size, bytes), the descriptor of every buffer the FRAME
 * allocates, and every dispatch. Every primary ray misses on its first
 * sweep and readbacks return zeroed bytes, so a frame runs seed, march,
 * shade and readback once. Session buffers are handed in directly, so
 * `descriptors` holds only the frame's own per-ray buffers. */
function frameStagingHarness(
  opts: {
    /** Status a ray reads back after `steps` march steps; default: every
     * ray misses. */
    status?: (ray: number, steps: number) => number;
    /** Called at each fence with the march dispatches since the last one. */
    onFence?: (marches: { rays: number[]; steps: number }[]) => void;
  } = {},
) {
  const descriptors = new Map<GPUBuffer, GPUBufferDescriptor>();
  const writes: { buffer: GPUBuffer; bytes: number; data: ArrayBuffer }[] = [];
  const dispatches: { pipeline: GPUComputePipeline; x: number; y: number }[] =
    [];
  /** Every write, dispatch and fence in queue order. */
  const events: (
    | { kind: "write"; bytes: number }
    | { kind: "dispatch"; pipeline: GPUComputePipeline; x: number }
    | { kind: "fence" }
  )[] = [];
  /** Every march dispatch with the ray list it read. */
  const marches: { rays: number[]; steps: number }[] = [];
  let fencedMarches = 0;
  let run = { items: 0, steps: 0 };
  let rayList: number[] = [];
  const seedBuf = {} as GPUBuffer;
  const paramsBuf = {} as GPUBuffer;
  const marchPipeline = {} as GPUComputePipeline;
  const shadePipeline = {} as GPUComputePipeline;
  const seedPipeline = {} as GPUComputePipeline;
  const device = {
    lost: new Promise<GPUDeviceLostInfo>(() => {}),
    limits: {
      maxBufferSize: 1 << 28,
      maxStorageBufferBindingSize: 1 << 28,
      maxComputeWorkgroupsPerDimension: 65535,
      maxTextureDimension2D: 8192,
    },
    pushErrorScope: () => {},
    popErrorScope: async () => null,
    createBuffer: (descriptor: GPUBufferDescriptor) => {
      const buffer = { destroy: vi.fn() } as unknown as GPUBuffer;
      descriptors.set(buffer, descriptor);
      return buffer;
    },
    createBindGroup: () => ({}),
    queue: {
      writeTexture: () => {},
      writeBuffer: (
        buffer: GPUBuffer,
        _offset: number,
        data: ArrayBuffer | ArrayBufferView,
      ) => {
        const bytes = ArrayBuffer.isView(data)
          ? new Uint8Array(
              data.buffer,
              data.byteOffset,
              data.byteLength,
            ).slice().buffer
          : data.slice(0);
        writes.push({ buffer, bytes: bytes.byteLength, data: bytes });
        if (buffer === paramsBuf) {
          const view = new DataView(bytes);
          run = {
            items: view.getUint32(56, true),
            steps: view.getUint32(60, true),
          };
        } else if (descriptors.has(buffer)) {
          rayList = Array.from(new Uint32Array(bytes));
        }
        events.push({ kind: "write", bytes: bytes.byteLength });
      },
      submit: () => {},
      onSubmittedWorkDone: () => {
        events.push({ kind: "fence" });
        opts.onFence?.(marches.slice(fencedMarches));
        fencedMarches = marches.length;
        return Promise.resolve();
      },
    },
    createCommandEncoder: () => ({
      beginComputePass: () => {
        let selected = {} as GPUComputePipeline;
        return {
          setPipeline: (pipeline: GPUComputePipeline) => {
            selected = pipeline;
          },
          setBindGroup: () => {},
          dispatchWorkgroups: (x: number, y = 1) => {
            dispatches.push({ pipeline: selected, x, y });
            events.push({ kind: "dispatch", pipeline: selected, x });
            if (x === 0) return;
            const rays = rayList.slice(0, run.items);
            if (selected === marchPipeline)
              marches.push({ rays, steps: run.steps });
          },
          end: () => {},
        };
      },
      copyBufferToBuffer: () => {},
      finish: () => ({}),
    }),
    destroy: vi.fn(),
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
    seedPipeline,
    seedLayout: {} as GPUBindGroupLayout,
    seedBuf,
    paramsBuf,
    shadeBuf: {} as GPUBuffer,
    mapsBuf: {} as GPUBuffer,
    shadeMapsBuf: {} as GPUBuffer,
    lutTex: { createView: () => ({}) } as unknown as GPUTexture,
    lutSamp: {} as GPUSampler,
    software: false,
  });
  Reflect.set(
    readbackOf(renderer),
    "staging",
    async (_buffer: GPUBuffer, bytes: number) => {
      const statuses = new Uint32Array(bytes / 4).fill(SURFACE_GPU_RAY_MISS);
      const { status } = opts;
      if (status !== undefined) {
        // One status per dispatched slot of the sweep, in dispatch order.
        let slot = statuses.length;
        for (let m = marches.length - 1; slot > 0; m--) {
          const { rays } = marches[m];
          slot -= rays.length;
          const before = marches
            .slice(0, m + 1)
            .filter((d) => d.rays.includes(rays[0]))
            .reduce((sum, d) => sum + d.steps, 0);
          rays.forEach((ray, k) => {
            statuses[slot + k] = status(ray, before);
          });
        }
      }
      return statuses.buffer;
    },
  );
  Reflect.set(
    readbackOf(renderer),
    "frame",
    async (
      _color: GPUBuffer,
      _staging: GPUBuffer,
      _layer: GPUBuffer,
      _layerStaging: GPUBuffer,
      layerBytes: number,
      colorBytes: number,
    ) => [new ArrayBuffer(colorBytes), new ArrayBuffer(layerBytes)],
  );
  return {
    renderer,
    descriptors,
    writes,
    dispatches,
    events,
    marches,
    seedBuf,
    seedPipeline,
    marchPipeline,
  };
}

describe("SurfaceComputeRenderer teardown", () => {
  it("defers device.destroy() until an in-flight frame unwinds", async () => {
    const { renderer, deviceDestroy, settleFrameWork } = createHarness();
    const frame = renderer.renderFrame(frameSpec());
    await flushMicrotasks();

    renderer.destroy();
    expect(deviceDestroy).toHaveBeenCalledTimes(0);

    settleFrameWork();
    await frame;
    expect(deviceDestroy).toHaveBeenCalledTimes(1);
  });

  it("tears the device down synchronously when no frame is in flight", () => {
    const { renderer, deviceDestroy } = createHarness();
    renderer.destroy();
    expect(deviceDestroy).toHaveBeenCalledTimes(1);
  });

  it("destroys the device exactly once when destroy() is called twice during the deferred window", async () => {
    const { renderer, deviceDestroy, settleFrameWork } = createHarness();
    const frame = renderer.renderFrame(frameSpec());
    await flushMicrotasks();

    renderer.destroy();
    renderer.destroy(); // second call while still deferred: must not re-commit the teardown.
    expect(deviceDestroy).toHaveBeenCalledTimes(0);

    settleFrameWork();
    await frame;
    expect(deviceDestroy).toHaveBeenCalledTimes(1);
  });

  it("waits for the LAST of two in-flight frames, not the first", async () => {
    // A frame is counted from its renderFrame CALL, not from when the chain
    // lets it run — so the second one here is in flight (queued behind the
    // first) without ever having touched the device, and destroy() owes it
    // the same wait. Both then unwind: the first at its post-allocation token
    // check, the second at its first, since destroy() moved the token.
    const { renderer, deviceDestroy, settleFrameWork } = createHarness();
    // Read at the moment the first frame has fully unwound (its release runs
    // before its promise resolves) with the second still counted — the one
    // instant that tells "waits for the last" apart from "waits for one".
    let destroysWhenFirstUnwound = -1;
    const first = renderer.renderFrame(frameSpec()).then((frame) => {
      destroysWhenFirstUnwound = deviceDestroy.mock.calls.length;
      return frame;
    });
    // Only once the first is PARKED, or it would resolve null at its opening
    // token check (the second call supersedes it) and never be in flight at
    // the same time — a latest-wins request during a live frame is what
    // actually puts two of them in the count.
    await flushMicrotasks();
    const second = renderer.renderFrame(frameSpec());

    renderer.destroy();
    expect(deviceDestroy).toHaveBeenCalledTimes(0);

    settleFrameWork();
    expect(await first).toBeNull();
    expect(await second).toBeNull();
    expect(destroysWhenFirstUnwound).toBe(0);
    expect(deviceDestroy).toHaveBeenCalledTimes(1);
  });

  it("never destroys the device a second time when a frame starts after the teardown", async () => {
    const { renderer, deviceDestroy } = createHarness();
    renderer.destroy(); // idle, so the device is already gone.
    expect(deviceDestroy).toHaveBeenCalledTimes(1);

    // The OTHER path into the real teardown: this frame is counted, resolves
    // null at its first token check (destroy() bumped the token) and then
    // releases — arriving at the teardown with `destroyed` already true, which
    // is exactly what the separate `deviceDestroyed` flag is there to catch.
    expect(await renderer.renderFrame(frameSpec())).toBeNull();
    expect(deviceDestroy).toHaveBeenCalledTimes(1);
  });

  it("never destroys a frame's buffers directly, leaving them to the device", async () => {
    // Freeing a staging buffer out from under a pending map is its own
    // crash vector — the reason the teardown hands everything to
    // `device.destroy()` rather than walking the buffers first
    // (flame-gpu-backend's own finding, one module over).
    const { renderer, bufferDestroys, settleFrameWork } = createHarness();
    const frame = renderer.renderFrame(frameSpec());
    await flushMicrotasks();
    expect(bufferDestroys.length).toBeGreaterThan(0); // the frame really allocated.

    renderer.destroy();
    settleFrameWork();
    await frame;

    bufferDestroys.forEach((destroy) =>
      expect(destroy).toHaveBeenCalledTimes(0),
    );
  });

  it("does not report a device loss that its own destroy() caused", async () => {
    // A real device resolves `lost` when it is destroyed, and onLost is the
    // session's cue to re-enter through the WebGL tracer — firing it on a
    // deliberate exit would toast the user and restart a mode they just left.
    const { renderer, loseDevice } = createHarness();
    const onLost = vi.fn();
    renderer.onLost = onLost;

    renderer.destroy();
    loseDevice();
    await flushMicrotasks();

    expect(onLost).not.toHaveBeenCalled();
    // The handler DID run — otherwise the assertion above passes vacuously.
    expect(renderer.lost).toBe(true);
  });
});

describe("SurfaceComputeRenderer device loss", () => {
  it("reports a loss that arrives after the callback is registered", async () => {
    const { renderer, loseDevice } = createHarness();
    const onLost = vi.fn();
    renderer.onLost = onLost;

    loseDevice();
    await flushMicrotasks();

    expect(onLost).toHaveBeenCalledTimes(1);
    expect(renderer.lost).toBe(true);
  });

  it("reports a loss that PRECEDED the callback's registration", async () => {
    // `create()` spends seconds in pipeline compiles, which is exactly when a
    // flaky driver dies — so `device.lost` can already be resolved by the time
    // the session gets the renderer back and assigns onLost. The loss is the
    // session's only cue to fall back to WebGL; dropping it leaves a renderer
    // whose every frame resolves null behind a permanently blank pane.
    const { renderer } = createHarness({ lostBeforeConstruction: true });
    await flushMicrotasks(); // the constructor's handler runs with no callback.
    expect(renderer.lost).toBe(true);

    const onLost = vi.fn();
    renderer.onLost = onLost;
    await flushMicrotasks();

    expect(onLost).toHaveBeenCalledTimes(1);
  });

  it("does not re-report a delivered loss to a second callback", async () => {
    // One loss is one fallback. A later assignment must not toast the user and
    // re-enter the mode again over the same dead device.
    const { renderer } = createHarness({ lostBeforeConstruction: true });
    await flushMicrotasks(); // deliver through the SETTER, as the test above.
    const first = vi.fn();
    renderer.onLost = first;
    await flushMicrotasks();
    expect(first).toHaveBeenCalledTimes(1);

    const second = vi.fn();
    renderer.onLost = second;
    await flushMicrotasks();

    expect(second).not.toHaveBeenCalled();
    expect(first).toHaveBeenCalledTimes(1);
  });
});

describe("SurfaceComputeRenderer device loss during a readback", () => {
  it("resolves no frame, submits nothing more and disposes of nothing twice", async () => {
    const h = lightingDispatchHarness(false, true);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const onLost = vi.fn();
    h.renderer.onLost = onLost;
    const pending = h.renderer.renderFrame(h.spec);
    await vi.waitFor(() => expect(h.pendingMaps()).toBeGreaterThan(0));
    await flushMicrotasks();
    const submitted = h.submits.mock.calls.length;

    h.loseDevice();
    await flushMicrotasks();
    h.failMaps();

    await expect(pending).resolves.toBeNull();
    expect(onLost).toHaveBeenCalledTimes(1);
    expect(errors).not.toHaveBeenCalled();
    expect(h.submits).toHaveBeenCalledTimes(submitted);
    await expect(h.renderer.renderFrame(h.spec)).resolves.toBeNull();
    expect(h.submits).toHaveBeenCalledTimes(submitted);
    h.renderer.destroy();
    h.renderer.destroy();
    expect(h.deviceDestroy).toHaveBeenCalledTimes(1);
    for (const destroy of h.bufferDestroys) {
      expect(destroy.mock.calls.length).toBeLessThanOrEqual(1);
    }
    errors.mockRestore();
  });
});

it("an upload that cancels its own frame stops the next march slice", async () => {
  setSurfaceComputeSchedulePins({ marchChunk: 1, fenceGroup: 1 });
  try {
    const { renderer, marches } = frameStagingHarness();
    const onProgress = vi.fn(() => renderer.cancel());
    const frame = await renderer.renderFrame(frameSpec(), {
      progressIntervalMs: 0,
      onProgress,
    });
    expect(frame).toBeNull();
    expect(onProgress).toHaveBeenCalledOnce();
    expect(marches).toHaveLength(1);
  } finally {
    setSurfaceComputeSchedulePins({});
  }
});

it("loss followed by teardown while allocation is parked never publishes a picture", async () => {
  const { renderer, loseDevice, settleFrameWork, deviceDestroy } =
    createHarness();
  const onProgress = vi.fn();
  const frame = renderer.renderFrame(frameSpec(), { onProgress });
  await flushMicrotasks();
  loseDevice();
  await flushMicrotasks();
  renderer.destroy();
  expect(deviceDestroy).not.toHaveBeenCalled();
  settleFrameWork();
  expect(await frame).toBeNull();
  expect(onProgress).not.toHaveBeenCalled();
  expect(deviceDestroy).toHaveBeenCalledOnce();
});

describe("SurfaceComputeRenderer frame seed", () => {
  it("stages no colour, layer or ray-state upload: the frame's only raster-sized write target is its active ray list", async () => {
    const { renderer, descriptors, writes } = frameStagingHarness();
    const spec = frameSpec();
    spec.width = 64;
    spec.height = 32;

    expect(await renderer.renderFrame(spec)).not.toBeNull();

    const rays = spec.width * spec.height;
    const frameTargets = new Set(
      writes.map((write) => write.buffer).filter((b) => descriptors.has(b)),
    );
    expect(frameTargets.size).toBe(1);
    const [onlyTarget] = frameTargets;
    expect(descriptors.get(onlyTarget)).toEqual({
      size: rays * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
  });

  it("stages no larger a write outside the ray lists at 256x128 than at 16x8", async () => {
    const largestSessionWrite = async (width: number, height: number) => {
      const { renderer, descriptors, writes } = frameStagingHarness();
      const spec = frameSpec();
      spec.width = width;
      spec.height = height;
      expect(await renderer.renderFrame(spec)).not.toBeNull();
      return Math.max(
        ...writes
          .filter((write) => !descriptors.has(write.buffer))
          .map((write) => write.bytes),
      );
    };

    expect(await largestSessionWrite(256, 128)).toBe(
      await largestSessionWrite(16, 8),
    );
  });

  it("seeds the whole raster with one device dispatch before the first march", async () => {
    const {
      renderer,
      writes,
      dispatches,
      seedBuf,
      seedPipeline,
      marchPipeline,
    } = frameStagingHarness();
    const spec = frameSpec();
    spec.width = 100;
    spec.height = 40;

    expect(await renderer.renderFrame(spec)).not.toBeNull();

    const seedAt = dispatches.findIndex((d) => d.pipeline === seedPipeline);
    const marchAt = dispatches.findIndex((d) => d.pipeline === marchPipeline);
    expect(
      dispatches
        .filter((d) => d.pipeline === seedPipeline)
        .map(({ x, y }) => [x, y]),
    ).toEqual([[7, 3]]);
    expect(seedAt).toBeLessThan(marchAt);
    expect(
      writes
        .filter((write) => write.buffer === seedBuf)
        .map((write) => Array.from(new Uint32Array(write.data))),
    ).toEqual([[100, 40, 0, 0]]);
  });
});

describe("SurfaceComputeRenderer fence group staging", () => {
  /** Each fence's group: the bytes written and the real dispatches
   * submitted since the previous fence (calibration probes dispatch zero
   * workgroups and the frame seed is not a group member, so neither
   * counts). */
  const fenceGroups = (
    events: ReturnType<typeof frameStagingHarness>["events"],
    seedPipeline: GPUComputePipeline,
  ): { bytes: number; dispatches: number }[] => {
    const groups: { bytes: number; dispatches: number }[] = [];
    let bytes = 0;
    let dispatches = 0;
    for (const event of events) {
      if (event.kind === "write") bytes += event.bytes;
      else if (event.kind === "dispatch") {
        if (event.x > 0 && event.pipeline !== seedPipeline) dispatches++;
      } else {
        groups.push({ bytes, dispatches });
        bytes = 0;
        dispatches = 0;
      }
    }
    return groups;
  };

  it("never stands a second dispatch behind a fence once the group's staged bytes reach the ceiling", async () => {
    // 1024x512 in 180,000-ray slices: after the pilot slice, slices two and
    // three (720 KB and 657 KB of ray list) would share a fence on the
    // count cap alone.
    setSurfaceComputeSchedulePins({ marchChunk: 180_000 });
    try {
      const { renderer, events, seedPipeline } = frameStagingHarness();
      const spec = frameSpec();
      spec.width = 1024;
      spec.height = 512;

      expect(await renderer.renderFrame(spec)).not.toBeNull();

      const groups = fenceGroups(events, seedPipeline);
      for (const group of groups.filter((g) => g.dispatches >= 2)) {
        expect(group.bytes).toBeLessThan(
          SURFACE_COMPUTE_FENCE_GROUP_STAGED_BYTES,
        );
      }
      // The oversized path really ran: a lone dispatch past the ceiling.
      expect(
        groups.some(
          (g) =>
            g.dispatches === 1 &&
            g.bytes >= SURFACE_COMPUTE_FENCE_GROUP_STAGED_BYTES,
        ),
      ).toBe(true);
    } finally {
      setSurfaceComputeSchedulePins({});
    }
  });

  it("still stands small dispatches behind one fence", async () => {
    setSurfaceComputeSchedulePins({ marchChunk: 256 });
    try {
      const { renderer, events, seedPipeline } = frameStagingHarness();
      const spec = frameSpec();
      spec.width = 64;
      spec.height = 32;

      expect(await renderer.renderFrame(spec)).not.toBeNull();

      // The count cap rose to 8, so the grouping this test guards is
      // "more than one dispatch per fence" rather than exactly two — the
      // sweep's eight 256-ray slices may now all share one fence.
      expect(
        fenceGroups(events, seedPipeline).some((g) => g.dispatches > 1),
      ).toBe(true);
    } finally {
      setSurfaceComputeSchedulePins({});
    }
  });
});

describe("SurfaceComputeRenderer march pacing", () => {
  it("never asks a slow frame for more steps than its measured dispatches can afford", async () => {
    // A dispatch here costs its steps alone, 130 ms each, whatever its
    // width: the shape a small active list has on a heavy estimator.
    const STEP_MS = 130;
    let now = 0;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
    try {
      const { renderer, marches } = frameStagingHarness({
        status: (_ray, steps) =>
          steps >= 32 ? SURFACE_GPU_RAY_MISS : SURFACE_GPU_RAY_ACTIVE,
        onFence: (fenced) => {
          for (const d of fenced) now += d.steps * STEP_MS;
        },
      });
      const spec = frameSpec();
      spec.width = 32;
      spec.height = 32;

      expect(await renderer.renderFrame(spec)).not.toBeNull();

      const costs = marches.map((d) => d.steps * STEP_MS);
      expect(Math.max(...costs)).toBeLessThanOrEqual(
        2 * SURFACE_COMPUTE_PASS_TARGET_MS,
      );
      // It still climbs while the measurements allow it.
      expect(Math.max(...marches.map((d) => d.steps))).toBeGreaterThan(1);
    } finally {
      clock.mockRestore();
    }
  });
});

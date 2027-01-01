/**
 * Validated construction of one Flame backend's GPU objects on an acquired
 * device: size refusals, then every buffer, bind group and pipeline of the
 * accumulation, downsample and adaptive stages and the warmup dispatch, under
 * one pair of error scopes. It submits only the warmup and never destroys:
 * `flame-gpu-backend.ts` owns the device, and destroying that reclaims
 * whatever a failed build left behind.
 */
import { gpuDone } from "../browser/gpu-wait";
import { BYTES_PER_GPU_BUCKET, WORKGROUP_SIZE } from "../chaos/chaos-gpu-wire";
import { FLAME_GPU_ADAPTIVE_WGSL } from "./flame-gpu-adaptive";
import {
  DOWNSAMPLE_PARAMS_BYTES,
  FLAME_GPU_DOWNSAMPLE_WGSL,
  packGpuDownsample,
} from "./flame-gpu-downsample";
import { FlameGpuSizeError } from "./flame-accum-backend";
import { NUM_CHAINS } from "./flame-gpu-program";
import type { GpuProgramSpec } from "./flame-gpu-program";

/** Bytes per display-resolution downsample bucket: interleaved f32 [hits, r,
 * g, b] — see flame-gpu-downsample.ts's FLAME_GPU_DOWNSAMPLE_WGSL doc. */
export const DISPLAY_BUCKET_BYTES = 16;

/** Smallest workgroup count covering `total` invocations at `size` per
 * workgroup — used to size both downsample passes' 2D dispatches. */
export function ceilDiv(total: number, size: number): number {
  return Math.ceil(total / size);
}

/** The accumulation histogram's size; its staging twin is as large. */
export function histogramBytes(program: GpuProgramSpec): number {
  return program.width * program.height * BYTES_PER_GPU_BUCKET;
}

/** The progressive-display two-pass separable downsample's pipelines, shared
 * bind group and the two buffers the backend reads through. */
export interface DownsampleResources {
  downsampleXPipeline: GPUComputePipeline;
  downsampleYPipeline: GPUComputePipeline;
  downsampleBindGroup: GPUBindGroup;
  displayBuffer: GPUBuffer;
  displayStagingBuffer: GPUBuffer;
}

/** The adaptive density-estimate gather's pipelines and bind-group layout.
 * Its buffers are NOT created here: `flame-gpu-adaptive-pass.ts` allocates
 * them lazily on the first pass (the outHistogram reasoning — a render that
 * never reaches a finished frame should not pay for them). */
export interface AdaptiveStage {
  adaptiveMarkTilesPipeline: GPUComputePipeline;
  adaptiveScanTilesXPipeline: GPUComputePipeline;
  adaptiveScanTilesYPipeline: GPUComputePipeline;
  adaptiveGatherPipeline: GPUComputePipeline;
  adaptiveBindGroupLayout: GPUBindGroupLayout;
}

/** Everything built here that the backend goes on using. Only the buffers it
 * still TOUCHES are handed over: `params` for `accumulate`'s one mid-session
 * rewrite, and the copy/readback pairs. The rest of the packed set (slots,
 * colors, chains, the downsample intermediate/weights/params) is reachable
 * only through the bind groups, which is all it ever needed to be —
 * `device.destroy()` frees it. */
export interface FlameGpuResources extends DownsampleResources, AdaptiveStage {
  accumulatePipeline: GPUComputePipeline;
  bindGroup: GPUBindGroup;
  paramsBuffer: GPUBuffer;
  histBuffer: GPUBuffer;
  stagingBuffer: GPUBuffer;
}

/**
 * Build {@link FlameGpuResources} for `program` on `device`. All resource
 * creation — buffers, pipelines, bind groups, AND the warmup dispatch — runs
 * inside a pair of error scopes, because WebGPU's `createBuffer` NEVER throws
 * on allocation failure: it returns an invalid-but-real-looking buffer whose
 * failure otherwise surfaces only when something touches it mid-render,
 * seconds later and with a message naming the wrong thing ("invalid due to a
 * previous error" at the first snapshot readback — reproduced exactly this at
 * 4K x supersample 3, and a Firefox field report was the same mechanism). The
 * scopes convert that into a create-time, classified, retryable failure.
 * Measured on both Chrome and Firefox: allocation refusals DO report
 * synchronously through `pushErrorScope("out-of-memory")` here, at sizes far
 * below the limits the adapter reports (see
 * `docs/flame-gpu-selection-investigation.md` and scripts/gpu-probe.mjs).
 */
export async function buildFlameGpuResources(
  device: GPUDevice,
  program: GpuProgramSpec,
): Promise<FlameGpuResources> {
  const histBytes = program.width * program.height * BYTES_PER_GPU_BUCKET;
  if (histBytes > device.limits.maxStorageBufferBindingSize) {
    // The session's own RAM budget already sized the accumulation
    // resolution for a CPU Float64 histogram; this device's storage-buffer
    // ceiling is a SEPARATE, GPU-specific limit that can bind tighter — the
    // session retries a smaller supersample (or runs on CPU) when this
    // throws.
    throw new FlameGpuSizeError(
      `Flame GPU: histogram buffer for ${program.width}x${program.height} ` +
        `needs ${histBytes} bytes, exceeding this device's ` +
        `maxStorageBufferBindingSize (${device.limits.maxStorageBufferBindingSize} bytes)`,
    );
  }
  if (histBytes > device.limits.maxBufferSize) {
    // Same size, different limit: the MAP_READ staging twin is not a
    // storage BINDING, so only maxBufferSize governs it (and buffer
    // creation in general) — a device could pass the binding guard above
    // yet be unable to create the staging buffer at all.
    throw new FlameGpuSizeError(
      `Flame GPU: histogram staging buffer needs ${histBytes} bytes, ` +
        `exceeding this device's maxBufferSize (${device.limits.maxBufferSize} bytes)`,
    );
  }

  // See this function's doc: everything from here to the matching pops runs
  // under an out-of-memory + validation scope pair, so an allocation the
  // reported limits permit but the allocator refuses fails HERE, classified,
  // not seconds later at the first readback.
  device.pushErrorScope("out-of-memory");
  device.pushErrorScope("validation");

  const { warmupPipeline, ...accumulation } = await createAccumulationStage(
    device,
    program,
    histBytes,
  );
  const downsample = await createDownsampleStage(
    device,
    program,
    accumulation.histBuffer,
  );
  const adaptive = await createAdaptiveStage(device);
  await runWarmup(device, warmupPipeline, accumulation.bindGroup);

  // Close the scope pair opened before the first createBuffer (pop order is
  // the reverse of push). An OOM here is the "reported limits lie" case this
  // module's doc describes — classified FlameGpuSizeError so the session's
  // supersample ladder retries smaller ON this GPU instead of writing the
  // GPU off for the session.
  const validationError = await device.popErrorScope();
  const oomError = await device.popErrorScope();
  if (oomError) {
    throw new FlameGpuSizeError(
      `Flame GPU: out of memory creating resources for a ` +
        `${program.width}x${program.height} accumulation (~${Math.round(
          (histBytes * 2) / (1024 * 1024),
        )} MiB histogram + staging): ${oomError.message}`,
    );
  }
  if (validationError) {
    throw new Error(
      `Flame GPU: validation error during setup: ${validationError.message}`,
    );
  }

  return { ...accumulation, ...downsample, ...adaptive };
}

/** The kernel's own buffers, bind group and its two pipelines. */
async function createAccumulationStage(
  device: GPUDevice,
  program: GpuProgramSpec,
  histBytes: number,
) {
  const paramsBuffer = device.createBuffer({
    label: "flame-gpu params",
    size: program.params.byteLength,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(paramsBuffer, 0, program.params);

  const slotsBuffer = device.createBuffer({
    label: "flame-gpu slots",
    size: program.slots.byteLength,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(slotsBuffer, 0, program.slots);

  const colorsBuffer = device.createBuffer({
    label: "flame-gpu colors",
    size: program.colors.byteLength,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(colorsBuffer, 0, program.colors);

  // In inherit/off mode binding 5 aliases the primary table and the kernel's
  // flag keeps it unread, avoiding a second allocation/upload. A selected
  // balloon palette gets its own immutable 4 KiB table.
  let echoColorsBuffer = colorsBuffer;
  if (program.echoColors) {
    echoColorsBuffer = device.createBuffer({
      label: "flame-gpu echo colors",
      size: program.echoColors.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(echoColorsBuffer, 0, program.echoColors);
  }

  // Chi-free mode binding 6 aliases the primary table the same way (two
  // read-only bindings of one buffer are legal), and the kernel's
  // chaosEnabled flag keeps the alias unread. A chi document gets its own
  // immutable row table.
  let chaosRowsBuffer = colorsBuffer;
  if (program.chaosRows) {
    chaosRowsBuffer = device.createBuffer({
      label: "flame-gpu chaos rows",
      size: program.chaosRows.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(chaosRowsBuffer, 0, program.chaosRows);
  }

  // No-triangulated-emitter mode binding 7 aliases the primary table, the
  // same idiom again — every slot's own emitterFlag/part kind gates whether
  // the kernel reads it. A gear- or mesh-emitter document gets its own CDF
  // and vertex table. The request field keeps its historical API name.
  let triangleTableBuffer = colorsBuffer;
  if (program.gearTable) {
    triangleTableBuffer = device.createBuffer({
      label: "flame-gpu emitter triangle table",
      size: program.gearTable.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(triangleTableBuffer, 0, program.gearTable);
  }

  const chainsBuffer = device.createBuffer({
    label: "flame-gpu chains",
    size: program.chains.byteLength,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(chainsBuffer, 0, program.chains);

  // Tiling state is accumulator state, deliberately separate from the
  // dimension-specific orbit chains. WebGPU zero-initializes a fresh buffer;
  // no upload can accidentally seed credit/cursor from stale host memory.
  const pointTilingStatesBuffer = program.pointTilingStateBytes
    ? device.createBuffer({
        label: "flame-gpu point tiling states",
        size: program.pointTilingStateBytes,
        usage: GPUBufferUsage.STORAGE,
      })
    : undefined;

  // Zero-initialized by WebGPU (createBuffer with no mappedAtCreation) —
  // exactly the fresh histogram createFlameHistogram would hand back.
  const histBuffer = device.createBuffer({
    label: "flame-gpu hist",
    size: histBytes,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
  });
  // ONE reusable staging buffer for every snapshot() readback over this
  // backend's whole lifetime — a fresh mappable buffer per call (as the
  // spike did, readHistogram() being called once at the very end there)
  // would be needless per-redisplay churn here, where runChunk calls
  // snapshot() repeatedly over a render's whole progressive lifetime.
  const stagingBuffer = device.createBuffer({
    label: "flame-gpu hist staging",
    size: histBytes,
    usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
  });

  const bindGroupLayout = device.createBindGroupLayout({
    label: "flame-gpu bind group layout",
    entries: [
      {
        binding: 0,
        visibility: GPUShaderStage.COMPUTE,
        buffer: { type: "uniform" },
      },
      {
        binding: 1,
        visibility: GPUShaderStage.COMPUTE,
        buffer: { type: "read-only-storage" },
      },
      {
        binding: 2,
        visibility: GPUShaderStage.COMPUTE,
        buffer: { type: "read-only-storage" },
      },
      {
        binding: 3,
        visibility: GPUShaderStage.COMPUTE,
        buffer: { type: "storage" },
      },
      {
        binding: 4,
        visibility: GPUShaderStage.COMPUTE,
        buffer: { type: "storage" },
      },
      {
        binding: 5,
        visibility: GPUShaderStage.COMPUTE,
        buffer: { type: "read-only-storage" },
      },
      {
        binding: 6,
        visibility: GPUShaderStage.COMPUTE,
        buffer: { type: "read-only-storage" },
      },
      {
        binding: 7,
        visibility: GPUShaderStage.COMPUTE,
        buffer: { type: "read-only-storage" },
      },
      ...(pointTilingStatesBuffer
        ? [
            {
              binding: 8,
              visibility: GPUShaderStage.COMPUTE,
              buffer: { type: "storage" as const },
            },
          ]
        : []),
    ],
  });
  // An explicit (not "auto") pipeline layout, shared by both pipelines
  // below, so ONE bind group works for both — "auto" layouts can't share a
  // bind group across pipelines, and warmup/accumulate must read/write the
  // exact same buffers (a spike lesson).
  const pipelineLayout = device.createPipelineLayout({
    label: "flame-gpu pipeline layout",
    bindGroupLayouts: [bindGroupLayout],
  });

  const shaderModule = device.createShaderModule({
    label: "flame-gpu kernel",
    code: program.kernel,
  });
  const compilationInfo = await shaderModule.getCompilationInfo();
  const errors = compilationInfo.messages.filter((m) => m.type === "error");
  if (errors.length > 0) {
    throw new Error(
      `Flame GPU: ${program.label} WGSL compilation failed:\n${errors
        .map((m) => `  ${m.lineNum}:${m.linePos}: ${m.message}`)
        .join("\n")}`,
    );
  }

  // Two specializations of the same entry point via the PLOT override
  // constant (see the kernels' shared doc) — warmup iterates every chain
  // without recording into hist. MULTI_PART_EMITTERS is identical in both:
  // it is a whole-program property whose false specialization removes the
  // bounded overlap sampler's large retry/containment call graph.
  const pipelineConstants = {
    MULTI_PART_EMITTERS: program.multiPartEmitters ? 1 : 0,
  };
  const warmupPipeline = device.createComputePipeline({
    label: "flame-gpu warmup pipeline",
    layout: pipelineLayout,
    compute: {
      module: shaderModule,
      entryPoint: "accumulate",
      constants: { PLOT: 0, ...pipelineConstants },
    },
  });
  const accumulatePipeline = device.createComputePipeline({
    label: "flame-gpu accumulate pipeline",
    layout: pipelineLayout,
    compute: {
      module: shaderModule,
      entryPoint: "accumulate",
      constants: { PLOT: 1, ...pipelineConstants },
    },
  });

  const bindGroup = device.createBindGroup({
    label: "flame-gpu bind group",
    layout: bindGroupLayout,
    entries: [
      { binding: 0, resource: { buffer: paramsBuffer } },
      { binding: 1, resource: { buffer: slotsBuffer } },
      { binding: 2, resource: { buffer: colorsBuffer } },
      { binding: 3, resource: { buffer: chainsBuffer } },
      { binding: 4, resource: { buffer: histBuffer } },
      { binding: 5, resource: { buffer: echoColorsBuffer } },
      { binding: 6, resource: { buffer: chaosRowsBuffer } },
      { binding: 7, resource: { buffer: triangleTableBuffer } },
      ...(pointTilingStatesBuffer
        ? [
            {
              binding: 8,
              resource: { buffer: pointTilingStatesBuffer },
            },
          ]
        : []),
    ],
  });

  return {
    warmupPipeline,
    accumulatePipeline,
    bindGroup,
    paramsBuffer,
    histBuffer,
    stagingBuffer,
  };
}

async function createDownsampleStage(
  device: GPUDevice,
  program: GpuProgramSpec,
  histBuffer: GPUBuffer,
): Promise<DownsampleResources> {
  // The progressive-display two-pass separable downsample — built
  // once per backend (display dims + filter radius are fixed for the whole
  // accumulation), driven by GpuFlameBackend.snapshotDisplay() on every
  // progressive redisplay tick instead of a full histogram readback + CPU
  // downsampleFlame. Shared verbatim by the 3D and 4D programs (the filter
  // is linear, so the 4D buckets' extra fixed-point weight factor divides
  // out in the program's convertDisplay instead — see
  // flame-gpu-histogram.ts's convertGpuDisplayHistogram4).
  const packedDownsample = packGpuDownsample(
    program.width,
    program.height,
    program.displayWidth,
    program.displayHeight,
    program.progressiveFilterRadius,
  );

  const downsampleParamsBuffer = device.createBuffer({
    label: "flame-gpu downsample params",
    size: DOWNSAMPLE_PARAMS_BYTES,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(downsampleParamsBuffer, 0, packedDownsample.params);

  const downsampleWeightsBuffer = device.createBuffer({
    label: "flame-gpu downsample weights",
    size: packedDownsample.weights.byteLength,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(
    downsampleWeightsBuffer,
    0,
    packedDownsample.weights,
  );

  // intermediate: one row per SOURCE row, one column per OUTPUT column (see
  // downsampleX's doc) — outW * srcH * 16 B, always <= the already-limit-
  // checked hist buffer's 32 B * srcW * srcH (since srcW >= outW), so no new
  // device-limit guard is needed here.
  const intermediateBuffer = device.createBuffer({
    label: "flame-gpu downsample intermediate",
    size: program.displayWidth * program.height * DISPLAY_BUCKET_BYTES,
    usage: GPUBufferUsage.STORAGE,
  });
  const displayBytes =
    program.displayWidth * program.displayHeight * DISPLAY_BUCKET_BYTES;
  const displayBuffer = device.createBuffer({
    label: "flame-gpu downsample display",
    size: displayBytes,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
  });
  // ONE reusable staging buffer for every snapshotDisplay() readback over
  // this backend's whole lifetime — same rationale as the accumulate
  // histogram's own `stagingBuffer` above.
  const displayStagingBuffer = device.createBuffer({
    label: "flame-gpu downsample display staging",
    size: displayBytes,
    usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
  });

  const downsampleBindGroupLayout = device.createBindGroupLayout({
    label: "flame-gpu downsample bind group layout",
    entries: [
      {
        binding: 0,
        visibility: GPUShaderStage.COMPUTE,
        buffer: { type: "uniform" },
      },
      {
        binding: 1,
        visibility: GPUShaderStage.COMPUTE,
        buffer: { type: "read-only-storage" },
      },
      {
        binding: 2,
        visibility: GPUShaderStage.COMPUTE,
        buffer: { type: "read-only-storage" },
      },
      {
        binding: 3,
        visibility: GPUShaderStage.COMPUTE,
        buffer: { type: "storage" },
      },
      {
        binding: 4,
        visibility: GPUShaderStage.COMPUTE,
        buffer: { type: "storage" },
      },
    ],
  });
  // ONE explicit layout shared by both downsample pipelines, same
  // "auto layouts can't share a bind group across pipelines" reasoning as
  // the accumulate/warmup pipeline pair above — downsampleY must read the
  // exact `intermediate` buffer downsampleX just wrote.
  const downsamplePipelineLayout = device.createPipelineLayout({
    label: "flame-gpu downsample pipeline layout",
    bindGroupLayouts: [downsampleBindGroupLayout],
  });

  const downsampleShaderModule = device.createShaderModule({
    label: "flame-gpu downsample kernel",
    code: FLAME_GPU_DOWNSAMPLE_WGSL,
  });
  const downsampleCompilationInfo =
    await downsampleShaderModule.getCompilationInfo();
  const downsampleErrors = downsampleCompilationInfo.messages.filter(
    (m) => m.type === "error",
  );
  if (downsampleErrors.length > 0) {
    throw new Error(
      `Flame GPU: downsample WGSL compilation failed:\n${downsampleErrors
        .map((m) => `  ${m.lineNum}:${m.linePos}: ${m.message}`)
        .join("\n")}`,
    );
  }

  const downsampleXPipeline = device.createComputePipeline({
    label: "flame-gpu downsampleX pipeline",
    layout: downsamplePipelineLayout,
    compute: { module: downsampleShaderModule, entryPoint: "downsampleX" },
  });
  const downsampleYPipeline = device.createComputePipeline({
    label: "flame-gpu downsampleY pipeline",
    layout: downsamplePipelineLayout,
    compute: { module: downsampleShaderModule, entryPoint: "downsampleY" },
  });

  // binding 1 reuses the accumulate pipeline's own `histBuffer` (created
  // above) as a read-only resource — the whole point of the GPU downsample
  // is running it over that RESIDENT buffer, never reading it back in full.
  const downsampleBindGroup = device.createBindGroup({
    label: "flame-gpu downsample bind group",
    layout: downsampleBindGroupLayout,
    entries: [
      { binding: 0, resource: { buffer: downsampleParamsBuffer } },
      { binding: 1, resource: { buffer: histBuffer } },
      { binding: 2, resource: { buffer: downsampleWeightsBuffer } },
      { binding: 3, resource: { buffer: intermediateBuffer } },
      { binding: 4, resource: { buffer: displayBuffer } },
    ],
  });

  return {
    downsampleXPipeline,
    downsampleYPipeline,
    downsampleBindGroup,
    displayBuffer,
    displayStagingBuffer,
  };
}

async function createAdaptiveStage(device: GPUDevice): Promise<AdaptiveStage> {
  // The adaptive density-estimate gather — one WGSL module, four pipelines
  // (mark, two serial SAT scans, band gather) over one explicit layout, all
  // created here so a compile error fails compile-time-classified inside the
  // error scopes rather than mid-render. Dimension-agnostic: both kernel
  // programs share this code (the histogram is 2D and the readback
  // converters already split per dimension). No buffers are bound here — the
  // backend allocates those lazily on its first pass (see
  // GpuFlameBackendInit's doc), so the layout alone is handed over.
  const adaptiveBindGroupLayout = device.createBindGroupLayout({
    label: "flame-gpu adaptive bind group layout",
    entries: [
      {
        binding: 0,
        visibility: GPUShaderStage.COMPUTE,
        buffer: { type: "uniform" },
      },
      ...[1, 2, 3, 4, 5].map((binding) => ({
        binding,
        visibility: GPUShaderStage.COMPUTE,
        buffer: { type: "read-only-storage" as const },
      })),
      {
        binding: 6,
        visibility: GPUShaderStage.COMPUTE,
        buffer: { type: "storage" },
      },
      {
        binding: 7,
        visibility: GPUShaderStage.COMPUTE,
        buffer: { type: "storage" },
      },
    ],
  });
  const adaptivePipelineLayout = device.createPipelineLayout({
    label: "flame-gpu adaptive pipeline layout",
    bindGroupLayouts: [adaptiveBindGroupLayout],
  });
  const adaptiveShaderModule = device.createShaderModule({
    label: "flame-gpu adaptive kernel",
    code: FLAME_GPU_ADAPTIVE_WGSL,
  });
  const adaptiveCompilationInfo =
    await adaptiveShaderModule.getCompilationInfo();
  const adaptiveErrors = adaptiveCompilationInfo.messages.filter(
    (m) => m.type === "error",
  );
  if (adaptiveErrors.length > 0) {
    throw new Error(
      `Flame GPU: adaptive WGSL compilation failed:\n${adaptiveErrors
        .map((m) => `  ${m.lineNum}:${m.linePos}: ${m.message}`)
        .join("\n")}`,
    );
  }
  const adaptiveMarkTilesPipeline = device.createComputePipeline({
    label: "flame-gpu adaptive mark tiles pipeline",
    layout: adaptivePipelineLayout,
    compute: { module: adaptiveShaderModule, entryPoint: "adaptiveMarkTiles" },
  });
  const adaptiveScanTilesXPipeline = device.createComputePipeline({
    label: "flame-gpu adaptive scan tiles X pipeline",
    layout: adaptivePipelineLayout,
    compute: {
      module: adaptiveShaderModule,
      entryPoint: "adaptiveScanTilesX",
    },
  });
  const adaptiveScanTilesYPipeline = device.createComputePipeline({
    label: "flame-gpu adaptive scan tiles Y pipeline",
    layout: adaptivePipelineLayout,
    compute: {
      module: adaptiveShaderModule,
      entryPoint: "adaptiveScanTilesY",
    },
  });
  const adaptiveGatherPipeline = device.createComputePipeline({
    label: "flame-gpu adaptive gather pipeline",
    layout: adaptivePipelineLayout,
    compute: { module: adaptiveShaderModule, entryPoint: "adaptiveGather" },
  });

  return {
    adaptiveMarkTilesPipeline,
    adaptiveScanTilesXPipeline,
    adaptiveScanTilesYPipeline,
    adaptiveGatherPipeline,
    adaptiveBindGroupLayout,
  };
}

async function runWarmup(
  device: GPUDevice,
  warmupPipeline: GPUComputePipeline,
  bindGroup: GPUBindGroup,
): Promise<void> {
  // Run every chain forward WARMUP_ITERATIONS steps without recording (the
  // PLOT=0 pipeline), BEFORE this factory resolves — the GPU counterpart of
  // the CPU accumulators' fresh-start warmup loop, so the session's very
  // first real accumulate() call starts already on the attractor. Runs
  // inside the error scopes too: a validation error here means the whole
  // setup is broken and every later dispatch would silently no-op.
  const workgroupCount = NUM_CHAINS / WORKGROUP_SIZE;
  {
    const encoder = device.createCommandEncoder({
      label: "flame-gpu warmup",
    });
    const pass = encoder.beginComputePass({ label: "flame-gpu warmup pass" });
    pass.setPipeline(warmupPipeline);
    pass.setBindGroup(0, bindGroup);
    pass.dispatchWorkgroups(workgroupCount);
    pass.end();
    device.queue.submit([encoder.finish()]);
    await gpuDone(device.queue, device.queue.onSubmittedWorkDone());
  }
}

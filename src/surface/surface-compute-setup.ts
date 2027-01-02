/**
 * A compute session's setup on an acquired device: the plan, the kernels and
 * pipelines, and every session resource, inside one pair of error scopes.
 *
 * OWNERSHIP: everything made here belongs to the device until this returns.
 * On a throw nothing is handed over, and the caller destroys the device —
 * the one disposal of a half-made session. Nothing is submitted here.
 */

import {
  SURFACE_GPU_SEED_PARAMS_BYTES,
  surfaceComputeSeedWgsl,
} from "../distance/surface-de-gpu-helpers";
import type { SurfaceMaterialSlots } from "../distance/surface-material-wire";
import type { Vec3 } from "../shape/vec";
import { webgpuAdapterStatus } from "../browser/render-backend";
import {
  type SurfaceComputeLayoutGates,
  surfaceComputeMarchLayoutEntries,
  surfaceComputeSeedLayoutEntries,
  surfaceComputeShadeLayoutEntries,
} from "./surface-compute-layouts";
import {
  surfaceComputeMapsKey,
  surfaceComputeSessionPlan,
  type SurfaceComputeSessionPlan,
  type SurfaceComputeSessionSettings,
  surfaceComputeSessionShape,
  type SurfaceComputeSessionShape,
} from "./surface-compute-plan";
import { createSurfaceComputeSystemBuffers } from "./surface-compute-system";
import { createSurfaceComputeTables } from "./surface-compute-tables";
import type { SurfaceComputeAnyTarget } from "./surface-compute-target";
import {
  SURFACE_COMPUTE_TS_QUERY_CAPACITY,
  type SurfaceComputeTimestampInstrument,
} from "./surface-compute-timing";

/** A context with no usable WebGPU: the session routes to the WebGL tracer. */
export class SurfaceComputeUnavailableError extends Error {}

/** A context without `navigator.gpu` never gets as far as an adapter. */
export function surfaceComputeSupported(): boolean {
  return typeof navigator !== "undefined" && !!navigator.gpu;
}

/** A session's device, with the limits and features it asks for, and what the
 * adapter says of itself. */
export async function acquireSurfaceComputeDevice(
  /** The session compiles the optical transport. */
  optics: boolean,
): Promise<{
  device: GPUDevice;
  adapterStatus: { label: string | undefined; software: boolean };
}> {
  if (!surfaceComputeSupported()) {
    throw new SurfaceComputeUnavailableError(
      "Surface compute: WebGPU is not available (navigator.gpu is undefined)",
    );
  }
  const adapter = await navigator.gpu.requestAdapter({
    powerPreference: "high-performance",
  });
  if (!adapter) {
    throw new SurfaceComputeUnavailableError(
      "Surface compute: requestAdapter() returned null — no compatible GPU adapter",
    );
  }
  // Without requiredLimits the device silently defaults to WebGPU's
  // conservative spec minimums — the flame accumulation spike's lesson.
  // A full-resolution settle's state buffer (16 bytes/ray) fits the
  // 128MiB default comfortably, but pass the adapter's real ceiling
  // anyway so a hi-res export never trips a limit the hardware doesn't
  // have. The pass-duration instrument rides along when the adapter
  // exposes it ({@link SurfaceComputeTimestampInstrument}): its GPU-side
  // currency is the one the driver's deadline is denominated in, and it
  // is opt-in per browser flag (Chrome gates the feature behind
  // `--enable-dawn-features=allow_unsafe_apis`), so absence is the
  // normal path and the wall currency stays exactly as shipped.
  //
  // The OPTICS sessions need one more ceiling: the transport lane's
  // three buffers (13/14/15) take the shade stage's storage-buffer count
  // to 9, past the spec-default per-stage limit of 8 — a default device
  // fails the shade bind group layout's validation and poisons every
  // layout and pipeline derived from it ("[Invalid PipelineLayout] is
  // invalid due to a previous error"; the renderer-envelope leg's
  // finding, which is what made the merged transport reachable). The
  // adapter's real ceiling rides the same way the buffer-size ceilings
  // do; an adapter that cannot grant it fails create into the classic
  // fallback, disclosed.
  const device = await adapter.requestDevice({
    requiredLimits: {
      maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize,
      maxBufferSize: adapter.limits.maxBufferSize,
      ...(optics
        ? {
            maxStorageBuffersPerShaderStage:
              adapter.limits.maxStorageBuffersPerShaderStage,
          }
        : {}),
    },
    ...(adapter.features.has("timestamp-query")
      ? { requiredFeatures: ["timestamp-query"] as GPUFeatureName[] }
      : {}),
  });
  // Capture the adapter's identity before the reference is dropped —
  // the renderer discloses label + software verdict to the UI (the
  // shared render-backend derivation, same as the flame worker's; the
  // older spec kept `isFallbackAdapter` on the adapter itself).
  const adapterStatus = webgpuAdapterStatus(
    adapter.info,
    (adapter as { isFallbackAdapter?: boolean }).isFallbackAdapter,
  );
  return { device, adapterStatus };
}

/**
 * Everything {@link SurfaceComputeRenderer}'s constructor needs, built up
 * by {@link buildSurfaceComputeSession}. The
 * same shape `GpuFlameBackendInit` takes one module over, and for the
 * same two reasons: there are enough GPU resources here that positional
 * arguments would be unreadable, and a NAMED init object is an injection
 * point — `surface-compute.test.ts` drives this renderer's
 * deferred-teardown state machine over a fake device through it, which a
 * private constructor behind an adapter-acquiring `create()` offered no
 * way to reach. Production code still arrives through
 * {@link SurfaceComputeRenderer.create}, never by naming this type.
 */
export interface SurfaceComputeRendererInit {
  device: GPUDevice;
  /** The system's target at enter. A system EDIT re-enters the session (see
   * {@link SurfaceComputeRenderer.create}); the one in-place retarget is
   * {@link SurfaceComputeRenderer.setSystem}, within this session's
   * {@link shape}. */
  target: SurfaceComputeAnyTarget;
  /** The settings and shape {@link SurfaceComputeRenderer.create} built the
   * session from ({@link surfaceComputeSessionPlan}): what
   * {@link SurfaceComputeRenderer.setSystem} plans a new system under and
   * compares it against. Absent on a hand-built renderer, which then
   * refuses every swap. */
  settings?: SurfaceComputeSessionSettings | null;
  shape?: SurfaceComputeSessionShape | null;
  marchPipeline: GPUComputePipeline;
  marchLayout: GPUBindGroupLayout;
  shadePipeline: GPUComputePipeline;
  shadeLayout: GPUBindGroupLayout;
  /** ifs4 only: the slab-free kernel pair every sliceHalfW=0 frame rides
   * — null for every other target kind. */
  marchPipelineNoSlab: GPUComputePipeline | null;
  shadePipelineNoSlab: GPUComputePipeline | null;
  /** The optical transport pass — compiled from the shade module's
   * `transportRays` entry under the session's optics gate; null for every
   * classic session. The NoSlab twin mirrors the shade pipeline's ifs4
   * pair. */
  transportPipeline: GPUComputePipeline | null;
  transportPipelineNoSlab: GPUComputePipeline | null;
  /** Sphere-inversion glass only: continuation over the generic
   * path stride, on binding 16. Omitted selects the production quantum;
   * zero is the uninterrupted equivalence control. */
  sphereInversionTransportChunkPaths?: number;
  /** Sphere-inversion glass only: the ADAPTIVE transport schedule — the
   * refill pool (`finite-transport-work.ts`'s slot word) with its
   * per-submission quantum ladder ({@link nextTransportQuantum}) — in place
   * of fixed batches at a fixed quantum. True exactly when no caller or pin
   * chose the quantum, so a pinned quantum stays the fixed schedule it
   * names (the A/B arm). */
  sphereInversionAdaptiveSchedule?: boolean;
  /** The pending chain's replay log ON (si glass shade sessions only): the
   * kernel was generated with the log, the pool arms and pins slots, and
   * the log buffers exist. The codegen's own default is on; this field
   * mirrors the create-time decision for the buffers and the pool. */
  transportLogOn?: boolean;
  /** Diagnostic override of the shader's existing coupled path/interface cap. */
  transportMaxPaths?: number;
  /** The frozen `opticsMaps` lane buffer (packSurfaceGpuOpticsMaps) —
   * null when no slot resolves optics. */
  opticsMapsBuf: GPUBuffer | null;
  blockTreeBuf?: GPUBuffer | null;
  /** The frame seed (`surfaceComputeSeedWgsl`, lighting variant matching the
   * session's compile gate): writes `color`/`layer`/`states` on the device
   * so no frame stages them through the queue. */
  seedPipeline: GPUComputePipeline;
  seedLayout: GPUBindGroupLayout;
  /** The seed's 16-byte `SeedParams` uniform. */
  seedBuf: GPUBuffer;
  paramsBuf: GPUBuffer;
  shadeBuf: GPUBuffer;
  mapsBuf: GPUBuffer;
  /** What {@link mapsBuf} was filled with, for the opacity states to flip
   * their flags in. Absent draws every faded map solid. */
  mapsData?: Float32Array<ArrayBuffer>;
  /** {@link surfaceComputeMapsKey} of the plan. */
  mapsKey?: string;
  /** {@link SurfaceComputeSessionPlan.realLightSource}. */
  realLightSource?: SurfaceComputeSessionPlan["realLightSource"];
  shadeMapsBuf: GPUBuffer;
  lutTex: GPUTexture;
  /** Balloon-only LUT, allocated only for a target compiled with balloon. */
  balloonLutTex?: GPUTexture | null;
  /** Mesh-only conservative R32F atlas at frozen binding 11. */
  meshSdfTex?: GPUTexture | null;
  /** Lighting-only full-image backdrop texture, initially a valid 1x1. */
  lightingBackgroundTex?: GPUTexture | null;
  /** Session compile gate and color-buffer ABI; absent retains RGBA8. */
  lighting?: boolean;
  lutSamp: GPUSampler;
  /** The GPU-side pass-duration instrument, or null when the device
   * exposes no `timestamp-query` — the wall currency then prices every
   * dispatch exactly as shipped. Null also on a broken instrument mid-
   * session (see {@link tsBroken}). */
  timestamps?: SurfaceComputeTimestampInstrument | null;
  /** Adapter label from create()'s requestAdapter — surfaced in the UI's
   * backend disclosure; undefined when the adapter offered no
   * vendor/architecture. */
  adapterLabel?: string;
  /** True when the adapter is a software rasterizer (fallback flag or a
   * SwiftShader-class string tell — see render-backend.ts): the UI's cue to
   * warn rather than let a CPU-rasterized settle pass as the GPU. */
  software: boolean;
}

/** What {@link buildSurfaceComputeSession} builds a session from: create()'s
 * system and options, with the pins already folded in. */
export interface SurfaceComputeSessionRequest {
  target: SurfaceComputeAnyTarget;
  colors: Vec3[];
  trapIndices: number[];
  shadeDeWidth?: number;
  adapterStatus: { label: string | undefined; software: boolean };
  materials: SurfaceMaterialSlots | null;
  lighting?: boolean;
  opticsBackend?: "sphereInversion";
  transportMaxPaths?: number;
  sphereInversionTransportChunkPaths?: number;
  sphereInversionExactNormal?: boolean;
  transportLogOff?: boolean;
}

export async function buildSurfaceComputeSession(
  device: GPUDevice,
  request: SurfaceComputeSessionRequest,
): Promise<SurfaceComputeRendererInit> {
  const {
    target,
    colors,
    trapIndices,
    shadeDeWidth,
    adapterStatus,
    materials,
    lighting = false,
    opticsBackend,
    transportMaxPaths,
    sphereInversionTransportChunkPaths,
    sphereInversionExactNormal = false,
    transportLogOff = false,
  } = request;
  // The error-scope pair (out-of-memory outside, validation inside):
  // WebGPU's createBuffer never throws on allocation failure — it
  // returns an invalid buffer whose failure would otherwise surface
  // mid-render with a message naming the wrong thing.
  device.pushErrorScope("out-of-memory");
  device.pushErrorScope("validation");
  const settings: SurfaceComputeSessionSettings = {
    shadeDeWidth,
    lighting,
    opticsBackend,
    transportMaxPaths,
    sphereInversionTransportChunkPaths,
    sphereInversionExactNormal,
    transportLogOff,
  };
  const plan = surfaceComputeSessionPlan(
    { target, colors, trapIndices, materials },
    settings,
    device.limits,
  );
  const {
    siChunkPaths,
    siAdaptiveSchedule,
    transportLogOn,
    targetHasBalloon,
    targetMeshIds,
    targetHasMesh,
    paramsBufferSize,
    shadeBufferSize,
    mapsData,
  } = plan;
  const compileEntry = async (
    mode: "march" | "shade",
    code: string,
  ): Promise<GPUShaderModule> => {
    const module = device.createShaderModule({ code });
    const info = await module.getCompilationInfo();
    const errors = info.messages.filter((m) => m.type === "error");
    if (errors.length > 0) {
      throw new Error(
        `Surface compute: ${mode} WGSL compile failed:\n${errors
          .map((m) => `${String(m.lineNum)}:${String(m.linePos)}: ${m.message}`)
          .join("\n")}`,
      );
    }
    return module;
  };

  const layoutGates: SurfaceComputeLayoutGates = {
    mesh: targetHasMesh,
    blocks: plan.blockTreeData !== null,
    balloon: targetHasBalloon,
    lighting,
    optics: Boolean(materials?.optics),
    chunkedTransport: siChunkPaths > 0,
    transportLog: transportLogOn,
  };
  const marchLayout = device.createBindGroupLayout({
    entries: surfaceComputeMarchLayoutEntries(layoutGates),
  });
  const shadeLayout = device.createBindGroupLayout({
    entries: surfaceComputeShadeLayoutEntries(layoutGates),
  });
  const [marchModule, shadeModule, marchModuleNoSlab, shadeModuleNoSlab] =
    await Promise.all([
      compileEntry("march", plan.sources.march),
      compileEntry("shade", plan.sources.shade),
      plan.sources.marchNoSlab === null
        ? null
        : compileEntry("march", plan.sources.marchNoSlab),
      plan.sources.shadeNoSlab === null
        ? null
        : compileEntry("shade", plan.sources.shadeNoSlab),
    ]);
  const marchPipelineLayout = device.createPipelineLayout({
    bindGroupLayouts: [marchLayout],
  });
  const shadePipelineLayout = device.createPipelineLayout({
    bindGroupLayouts: [shadeLayout],
  });
  const [
    marchPipeline,
    shadePipeline,
    marchPipelineNoSlab,
    shadePipelineNoSlab,
    transportPipeline,
    transportPipelineNoSlab,
  ] = await Promise.all([
    device.createComputePipelineAsync({
      layout: marchPipelineLayout,
      compute: { module: marchModule, entryPoint: "marchRays" },
    }),
    device.createComputePipelineAsync({
      layout: shadePipelineLayout,
      compute: { module: shadeModule, entryPoint: "shadeRays" },
    }),
    marchModuleNoSlab
      ? device.createComputePipelineAsync({
          layout: marchPipelineLayout,
          compute: { module: marchModuleNoSlab, entryPoint: "marchRays" },
        })
      : null,
    shadeModuleNoSlab
      ? device.createComputePipelineAsync({
          layout: shadePipelineLayout,
          compute: { module: shadeModuleNoSlab, entryPoint: "shadeRays" },
        })
      : null,
    materials?.optics
      ? device.createComputePipelineAsync({
          layout: shadePipelineLayout,
          compute: { module: shadeModule, entryPoint: "transportRays" },
        })
      : null,
    materials?.optics && shadeModuleNoSlab
      ? device.createComputePipelineAsync({
          layout: shadePipelineLayout,
          compute: {
            module: shadeModuleNoSlab,
            entryPoint: "transportRays",
          },
        })
      : null,
  ]);
  // The frame seed writes color/layer/states on the device.
  const seedLayout = device.createBindGroupLayout({
    entries: surfaceComputeSeedLayoutEntries(layoutGates),
  });
  const seedModule = device.createShaderModule({
    code: surfaceComputeSeedWgsl({
      lighting,
      optics: materials?.optics ?? false,
    }),
  });
  const seedErrors = (await seedModule.getCompilationInfo()).messages.filter(
    (m) => m.type === "error",
  );
  if (seedErrors.length > 0) {
    throw new Error(
      `Surface compute: seed WGSL compile failed:\n${seedErrors
        .map((m) => `${String(m.lineNum)}:${String(m.linePos)}: ${m.message}`)
        .join("\n")}`,
    );
  }
  const seedPipeline = await device.createComputePipelineAsync({
    layout: device.createPipelineLayout({ bindGroupLayouts: [seedLayout] }),
    compute: { module: seedModule, entryPoint: "seedFrame" },
  });

  const uniform = (size: number): GPUBuffer =>
    device.createBuffer({
      size,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
  // Hybrid schedules append their live depth/map-range/bound block after
  // the legacy variant regions. Use the matching host allocation for every
  // balloon/plane/condensation combination; schedule-off sizes stay exactly
  // on the frozen ABI. Both sizes are the session plan's.
  const paramsBuf = uniform(paramsBufferSize);
  const shadeBuf = uniform(shadeBufferSize);
  const system = createSurfaceComputeSystemBuffers(device, plan);
  const tables = createSurfaceComputeTables(device, {
    balloon: targetHasBalloon,
    meshIds: targetHasMesh ? targetMeshIds : null,
    lighting,
  });
  const seedBuf = uniform(SURFACE_GPU_SEED_PARAMS_BYTES);
  const timestamps = createTimestampInstrument(device);

  const validation = await device.popErrorScope();
  const oom = await device.popErrorScope();
  const scopeError = validation ?? oom;
  if (scopeError) {
    throw new Error(
      `Surface compute: resource creation failed: ${scopeError.message}`,
    );
  }

  return {
    device,
    target,
    settings,
    shape: surfaceComputeSessionShape(plan),
    marchPipeline,
    marchLayout,
    shadePipeline,
    shadeLayout,
    marchPipelineNoSlab,
    shadePipelineNoSlab,
    transportPipeline,
    transportPipelineNoSlab,
    sphereInversionTransportChunkPaths: siChunkPaths,
    sphereInversionAdaptiveSchedule: siAdaptiveSchedule,
    transportLogOn,
    transportMaxPaths,
    seedPipeline,
    seedLayout,
    seedBuf,
    paramsBuf,
    shadeBuf,
    ...system,
    mapsData,
    mapsKey: surfaceComputeMapsKey(plan),
    realLightSource: plan.realLightSource,
    ...tables,
    lighting,
    timestamps,
    adapterLabel: adapterStatus.label,
    software: adapterStatus.software,
  };
}

/**
 * The GPU-side pass-duration instrument, when the device exposes the feature
 * create() requested. Made inside the setup's error scopes like every other
 * resource, so a createQuerySet failure surfaces as the honest "resource
 * creation failed" and the caller falls back to the WebGL tracer — an
 * instrument that cannot be created is a refusal, never a silently degraded
 * session. The fake-device seam in the tests predates the feature check, so
 * `features` is read defensively rather than assumed.
 */
function createTimestampInstrument(
  device: GPUDevice,
): SurfaceComputeTimestampInstrument | null {
  if (
    (device as { features?: GPUSupportedFeatures }).features?.has(
      "timestamp-query",
    ) !== true
  ) {
    return null;
  }
  const querySet = device.createQuerySet({
    type: "timestamp",
    count: SURFACE_COMPUTE_TS_QUERY_CAPACITY,
  });
  const resolveBuf = device.createBuffer({
    size: SURFACE_COMPUTE_TS_QUERY_CAPACITY * 8,
    usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
  });
  const readBuf = device.createBuffer({
    size: SURFACE_COMPUTE_TS_QUERY_CAPACITY * 8,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  });
  return { querySet, resolveBuf, readBuf };
}

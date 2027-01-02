/**
 * The device, pipelines and buffers of Surface's legs, and what a prepared system
 * consists of.
 */
import type { BulbDE } from "../../distance/bulb-de";
import type { EscapeDE } from "../../distance/escape-de";
import type { EscapeDE4 } from "../../distance/escape-de-4d";
import type { SurfaceDE } from "../../bounds/surface-de-state";
import type { SurfaceDE4 } from "../../bounds/surface-de-state-4d";
import { packSurface4GpuParams } from "../../distance/surface-de-gpu-pack4";
import {
  packSurfaceGpuMaps,
  packSurfaceGpuMaps4,
} from "../../distance/surface-de-gpu-maps";
import { packSurfaceGpuParams } from "../../distance/surface-de-gpu-pack";
import type { SurfaceGpu4View } from "../../distance/surface-de-gpu-pack4";
import type { ResolvedTiling } from "../../shape/tiling";
import type { Transform } from "../../shape/types";
import type { Vec3 } from "../../shape/vec";
import { surfaceChaosStateBounds } from "./chaos";
import { describeError, isSoftwareAdapter } from "./page";
import type { BenchAdapterInfo } from "./page";

/** The affine core's ladder width: fixed at the CPU oracle's
 * production `SurfaceDE.beamWidth`, which `buildSurfaceDE` always sets to
 * 4 and `surface-material-glsl-affine.ts` hardcodes. Unlike the fold
 * frontier there is no width to sweep — so every affine agreement row is
 * a GATING row. */
export const SURFACE_AFFINE_LADDER_WIDTH = 4;

/** WebGPU's default `maxComputeWorkgroupStorageSize` — above this the
 * device must be asked for more at acquisition (surface-de-gpu.ts doc). */
export const SURFACE_DEFAULT_WORKGROUP_STORAGE = 16_384;

export interface SurfaceDeviceHandle {
  device: GPUDevice;
  adapterInfo: BenchAdapterInfo;
  software: boolean;
  limits: Record<string, number>;
}

/**
 * One device for the whole section, per flame-gpu-backend.ts's acquisition
 * discipline: high-performance adapter; requiredLimits passing the
 * adapter's real maxStorageBufferBindingSize/maxBufferSize ceilings through
 * (devices otherwise silently default to WebGPU's spec minimums — see the
 * comment there); PLUS `maxComputeWorkgroupStorageSize` when any
 * shared-frontier config needs more than the 16384-byte default (clamped to
 * what the adapter offers — configs the grant still can't cover are skipped
 * per config, with a note, never silently).
 */
export async function acquireSurfaceDevice(
  neededWorkgroupBytes: number,
): Promise<SurfaceDeviceHandle | { skipped: string }> {
  if (!navigator.gpu) {
    return { skipped: "WebGPU unavailable (navigator.gpu is undefined)" };
  }
  let adapter: GPUAdapter | null;
  try {
    adapter = await navigator.gpu.requestAdapter({
      powerPreference: "high-performance",
    });
  } catch (e) {
    return { skipped: `requestAdapter threw: ${describeError(e)}` };
  }
  if (!adapter) {
    return { skipped: "requestAdapter() returned null — no WebGPU adapter" };
  }
  const requiredLimits: Record<string, number> = {
    maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize,
    maxBufferSize: adapter.limits.maxBufferSize,
  };
  if (neededWorkgroupBytes > SURFACE_DEFAULT_WORKGROUP_STORAGE) {
    requiredLimits.maxComputeWorkgroupStorageSize = Math.min(
      adapter.limits.maxComputeWorkgroupStorageSize,
      neededWorkgroupBytes,
    );
  }
  let device: GPUDevice;
  try {
    device = await adapter.requestDevice({ requiredLimits });
  } catch (e) {
    return { skipped: `requestDevice failed: ${describeError(e)}` };
  }
  const info = adapter.info;
  const adapterInfo: BenchAdapterInfo = {
    vendor: info.vendor,
    architecture: info.architecture,
    device: info.device,
    description: info.description,
  };
  return {
    device,
    adapterInfo,
    software: isSoftwareAdapter(adapterInfo),
    limits: {
      maxComputeWorkgroupStorageSize:
        device.limits.maxComputeWorkgroupStorageSize,
      maxComputeInvocationsPerWorkgroup:
        device.limits.maxComputeInvocationsPerWorkgroup,
      maxStorageBufferBindingSize: device.limits.maxStorageBufferBindingSize,
      maxBufferSize: device.limits.maxBufferSize,
      adapterMaxComputeWorkgroupStorageSize:
        adapter.limits.maxComputeWorkgroupStorageSize,
      requestedWorkgroupStorage: neededWorkgroupBytes,
    },
  };
}

/**
 * Shader module + compute pipeline for one kernel config, under the
 * out-of-memory + validation error-scope pair (flame-gpu-backend.ts's
 * resource-creation discipline). WGSL diagnostics surface as
 * `line:col: message` VERBATIM (plus the offending source line) — the lead
 * needs them untouched to fix the kernel. `compileMs` spans module +
 * pipeline creation.
 *
 * `layout` is normally an explicit `GPUPipelineLayout` — every pipeline
 * bound against this section's one shared `bindGroupLayout` uses the same
 * object, so their bind groups interchange freely. Pass `"auto"` only when
 * a pipeline's binding TYPES diverge from that shared layout (the sweep
 * leg's `mapsUniform: true` arms need binding 1 typed `uniform` where the
 * shared layout declares `read-only-storage`, and WebGPU has no "same
 * layout, different binding type" escape hatch) — callers doing so MUST derive
 * that pipeline's bind group from its own `getBindGroupLayout(0)`, never
 * the shared `bindGroupLayout`, which would throw at bind-group creation
 * (binding-type mismatch).
 */
export async function buildSurfacePipeline(
  device: GPUDevice,
  layout: GPUPipelineLayout | "auto",
  code: string,
  entryPoint:
    "evalQueries" | "marchRays" | "transportRays" | "controlTransport",
  label: string,
): Promise<{ pipeline: GPUComputePipeline; compileMs: number }> {
  const t0 = performance.now();
  device.pushErrorScope("out-of-memory");
  device.pushErrorScope("validation");
  const module = device.createShaderModule({ label, code });
  const info = await module.getCompilationInfo();
  const errors = info.messages.filter((m) => m.type === "error");
  if (errors.length > 0) {
    await device.popErrorScope();
    await device.popErrorScope();
    const lines = code.split("\n");
    throw new Error(
      `WGSL compile errors (${label}):\n` +
        errors
          .map(
            (m) =>
              `${m.lineNum}:${m.linePos}: ${m.message}\n  > ${(lines[m.lineNum - 1] ?? "").trim()}`,
          )
          .join("\n"),
    );
  }
  let pipeline: GPUComputePipeline;
  try {
    pipeline = await device.createComputePipelineAsync({
      label,
      layout,
      compute: { module, entryPoint },
    });
  } catch (e) {
    await device.popErrorScope();
    await device.popErrorScope();
    throw new Error(
      `pipeline creation failed (${label}): ${describeError(e)}`,
      { cause: e },
    );
  }
  const validation = await device.popErrorScope();
  const oom = await device.popErrorScope();
  if (oom) {
    throw new Error(
      `pipeline creation (${label}): out-of-memory: ${oom.message}`,
    );
  }
  if (validation) {
    throw new Error(
      `pipeline creation (${label}): validation: ${validation.message}`,
    );
  }
  return { pipeline, compileMs: performance.now() - t0 };
}

/** `createBuffer` under the same error-scope pair — WebGPU's createBuffer
 * never throws on allocation failure (see flame-gpu-backend.ts's doc), so
 * the scopes convert that into a create-time failure here. */
export async function createSurfaceBuffer(
  device: GPUDevice,
  label: string,
  size: number,
  usage: GPUBufferUsageFlags,
): Promise<GPUBuffer> {
  device.pushErrorScope("out-of-memory");
  device.pushErrorScope("validation");
  const buffer = device.createBuffer({ label, size, usage });
  const validation = await device.popErrorScope();
  const oom = await device.popErrorScope();
  if (oom || validation) {
    buffer.destroy();
    throw new Error(
      `createBuffer(${label}): ${(oom ?? validation)?.message ?? "error"}`,
    );
  }
  return buffer;
}

/** One agreement system's frozen state: DE, query set, CPU-oracle values,
 * and (once created) its GPU-side buffers + bind group. */
export interface SurfaceSystemState {
  name: string;
  /** Which kernel core this system is entitled to, and therefore which CPU
   * oracle `cpu` below holds — both inferred from the DE by `deHasFolds`,
   * exactly as `surface-de.ts`'s own estimators route. Widened to the
   * shared `"fold" | "affine" | "escape"` vocabulary, though
   * this state never actually carries "escape": `buildSurfaceDE` refuses
   * escape-time shapes by design, so those systems live in the separate
   * {@link SurfaceEscapeSystemState} array below instead — its own `de`
   * (`EscapeDE`) shares almost none of `SurfaceDE`'s fields, so there is no
   * single state shape the two could usefully share. */
  core: "fold" | "affine" | "escape";
  de: SurfaceDE;
  /** The authored system behind `de`, passed to `surface-slots.ts`'s
   * `surfaceSlotColors`/`surfaceTrapIndices` so the bench shades with the
   * app's exact keying rather than a copy of it. */
  transforms: Transform[];
  queries: Vec3[];
  cpu: number[];
  buffers?: {
    params: GPUBuffer;
    maps: GPUBuffer;
    input: GPUBuffer;
    output: GPUBuffer;
    staging: GPUBuffer;
    bindGroup: GPUBindGroup;
  };
}

/** The subset needed by the production IFS frame leg. Keeping this narrower
 * lets the mesh-atlas fixture avoid building an otherwise unused 700-query
 * eval table just to exercise SurfaceComputeRenderer. */
export type SurfaceFrameSystem = Pick<
  SurfaceSystemState,
  "name" | "de" | "transforms"
>;

/** One FORWARD-orbit system's frozen state (escape first; made generic
 * for the bulb, which differs only in the DE type; escape4 extends it
 * below): the forward-map DE, its own dedicated query set
 * (`escapeQueries` / `bulbQueries` / `escape4Queries`, not
 * `surfaceQueries` — a single expanding map has no attractor to scatter a
 * chaos-game cloud onto), and the f64/f32 CPU-oracle pair the eval leg's
 * stability gate is built from
 * (`compareSurfaceForwardAgreement`'s doc). */
export interface SurfaceForwardSystemState<TDe> {
  name: string;
  de: TDe;
  queries: Vec3[];
  /** `estimateEscapeDistance` / `estimateBulbDistance` (f64) — the CPU
   * oracle the kernel is pinned against. */
  cpu64: number[];
  /** The bench's fround twin of that oracle, evaluated at the SAME
   * points, so any gap against `cpu64` isolates f32-vs-f64 orbit
   * divergence from kernel arithmetic (see its doc). */
  cpu32: number[];
  /** Per-query stability: the seven-orbit ensemble verdict
   * ({@link forwardQueryStable}). Only stable queries enter the GPU
   * agreement gate — see `compareSurfaceForwardAgreement`. On the escape
   * and escape4 systems this is the ensemble's verdict MINUS the boundary
   * rings' ({@link boundaryRingUnstable}); on bulb systems it is the
   * ensemble's alone. */
  stable: boolean[];
  /** The one-ULP ensemble's own exclusion count — what `excluded` was
   * before the boundary rings existed, and the population the
   * `SURFACE_ESCAPE_EXCLUDED_CAP`-class caps keep binding. */
  stabilityExcluded: number;
  /** Queries the one-ULP ensemble called stable but a boundary ring
   * excluded ({@link boundaryRingUnstable}) — the discontinuity-parked
   * population, capped by `SURFACE_ESCAPE_BOUNDARY_EXCLUDED_CAP`. 0 on
   * systems built without the rings (the bulb leg). */
  boundaryExcluded: number;
  buffers?: {
    params: GPUBuffer;
    /** The forward chain's storage list: the escape core's
     * links, one `GpuMap` each; ONE zero stride for the bulb core, whose
     * single map still rides the params variant block and which never
     * declares the binding (the layout may carry an entry a shader
     * ignores — surface-compute.ts's own idiom). */
    maps: GPUBuffer;
    input: GPUBuffer;
    output: GPUBuffer;
    staging: GPUBuffer;
    bindGroup: GPUBindGroup;
  };
}

export type SurfaceEscapeSystemState = SurfaceForwardSystemState<EscapeDE>;

export type SurfaceBulbSystemState = SurfaceForwardSystemState<BulbDE>;

/**
 * M7: the escape4 leg's system state — the forward state above
 * plus the frozen per-system VIEW, because this is the first forward core
 * whose kernel input is a 3D point standing for a 4D one. Everything the
 * shared forward machinery reads (`de`, `queries`, `cpu64`, `cpu32`,
 * `stable`, `buffers`) means exactly what it means for escape and bulb, so
 * {@link compareSurfaceForwardAgreement} and
 * {@link ensureSurfaceForwardEvalBuffers} take this structurally without a
 * second copy of either; `view4` is the one field only this leg's own code
 * touches (the composed oracle, the f32 lift, and the packer).
 */
export interface SurfaceEscape4SystemState extends SurfaceForwardSystemState<EscapeDE4> {
  /** Rotor + `w0` + `sliceHalfW` — the packer's {@link SurfaceGpu4View}.
   * `sliceHalfW` is ALWAYS 0 here: a forward orbit cannot thread a
   * segment, and `packEscape4GpuParams` throws on a nonzero one. */
  view4: SurfaceGpu4View;
}

/** One affine4 (4D) agreement system's frozen state (M3): the built
 * `SurfaceDE4`, the frozen per-system view (rotor + w0 + sliceHalfW — the
 * packer's {@link SurfaceGpu4View}), its own view-space query set
 * ({@link affine4Queries}) and the COMPOSED f64 oracle values
 * ({@link estimateSurface4Composed} — view lift + `estimateDistance4Refined`,
 * the exact function the kernel computes). The buffer set mirrors
 * {@link SurfaceSystemState}'s maps-bound shape: unlike escape, the affine4
 * core DOES declare binding 1 (`array<GpuMap4>`, `packSurfaceGpuMaps4`). */
export interface Surface4SystemState {
  name: string;
  de: SurfaceDE4;
  view4: SurfaceGpu4View;
  /** The authored system behind `de` — the ifs frame leg's
   * `surfaceSlotColors`/`surfaceTrapIndices` keying (SurfaceSystemState's
   * field, mirrored so the ifs4 frame leg shades with the app's exact
   * slot keying too). */
  transforms: Transform[];
  queries: Vec3[];
  cpu: number[];
  /** Per-query oracle continuity: the six ±1-f32-ULP neighbors' f64 oracle
   * values all within tol/2 of `cpu` ({@link surface4QueryStable}). Only
   * stable queries enter the fail gate — see `compareSurface4Agreement`. */
  stable: boolean[];
  buffers?: {
    params: GPUBuffer;
    maps: GPUBuffer;
    input: GPUBuffer;
    output: GPUBuffer;
    staging: GPUBuffer;
    bindGroup: GPUBindGroup;
  };
}

/** One public inverse-descent field: 4D adds the view lift, while the march
 * protocol and per-ray comparison remain identical. */
export type SurfaceMarchSystem = SurfaceSystemState | Surface4SystemState;

/** The section's fixed 4-binding interface (surface-de-gpu.ts's contract):
 * 0 = params uniform, 1 = maps storage read, 2 = input storage read,
 * 3 = output storage read_write. Shared by eval and march. */
export function surfaceBindGroupLayout(device: GPUDevice): GPUBindGroupLayout {
  return device.createBindGroupLayout({
    label: "surface-de bind group layout",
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
    ],
  });
}

/** The FORWARD cores' shared interface (surface-de-gpu.ts's contract;
 * escape, bulb and escape4 all take it):
 * 0 = params uniform, 1 = maps storage read, 2 = input storage read,
 * 3 = output storage read_write.
 *
 * Binding 1 is declared here for the two ESCAPE cores, whose formula
 * CHAIN is a list of forward maps on that binding — one `GpuMap` per link
 * in 3D, one `GpuMap4` in 4D. The BULB kernel never declares it (its single
 * forward map rides the params uniform's
 * 208..271 variant block), which is fine in the harmless direction: a
 * LAYOUT may carry an entry a shader ignores, so that leg binds one zero
 * stride and shares this definition rather than forking a 3-entry twin.
 * The reverse would throw — a bind group missing an entry the layout
 * declares is invalid. */
export function surfaceForwardBindGroupLayout(
  device: GPUDevice,
): GPUBindGroupLayout {
  return device.createBindGroupLayout({
    label: "surface-de forward bind group layout",
    entries: [
      {
        binding: 0,
        visibility: GPUShaderStage.COMPUTE,
        buffer: { type: "uniform" },
      },
      {
        // The ESCAPE core's formula chain (one GpuMap per link).
        // The BULB core ignores it — a layout may carry entries a shader
        // never declares, which is what lets both legs share this one.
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
    ],
  });
}

/** The march "unproject" interface: the march set (0-3) plus
 * binding 4 = the 128-byte ShadeParams uniform the kernel reads its rays +
 * dither inputs from (surface-de-gpu.ts's binding table). */
export function surfaceUnprojectBindGroupLayout(
  device: GPUDevice,
): GPUBindGroupLayout {
  return device.createBindGroupLayout({
    label: "surface-de march-unproject bind group layout",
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
        buffer: { type: "uniform" },
      },
    ],
  });
}

export async function ensureSurfaceEvalBuffers(
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  sys: SurfaceSystemState,
): Promise<NonNullable<SurfaceSystemState["buffers"]>> {
  if (sys.buffers) return sys.buffers;
  const n = sys.queries.length;
  // eval params are config-independent: itemCount = query count, cutoff 0,
  // footprint 0 — the oracle's estimateDistance(de, q, 0) call, mirrored.
  const paramsData = packSurfaceGpuParams(sys.de, {
    itemCount: n,
    cutoff: 0,
    footprint: 0,
  });
  // Re-wrapped copy: packSurfaceGpuMaps' bare Float32Array type
  // (ArrayBufferLike-backed) doesn't satisfy writeBuffer's non-shared
  // buffer requirement, and the kernel module stays untouched.
  const mapsData = new Float32Array(
    packSurfaceGpuMaps(sys.de, {
      stateBounds: surfaceChaosStateBounds(sys.de),
    }),
  );
  const inputData = new Float32Array(n * 4);
  sys.queries.forEach((q, i) => {
    inputData[i * 4] = q[0];
    inputData[i * 4 + 1] = q[1];
    inputData[i * 4 + 2] = q[2];
  });
  const params = await createSurfaceBuffer(
    device,
    `surface-de params ${sys.name}`,
    paramsData.byteLength,
    GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  );
  device.queue.writeBuffer(params, 0, paramsData);
  const maps = await createSurfaceBuffer(
    device,
    `surface-de maps ${sys.name}`,
    mapsData.byteLength,
    GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  );
  device.queue.writeBuffer(maps, 0, mapsData);
  const input = await createSurfaceBuffer(
    device,
    `surface-de queries ${sys.name}`,
    inputData.byteLength,
    GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  );
  device.queue.writeBuffer(input, 0, inputData);
  const output = await createSurfaceBuffer(
    device,
    `surface-de results ${sys.name}`,
    n * 4,
    GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
  );
  const staging = await createSurfaceBuffer(
    device,
    `surface-de staging ${sys.name}`,
    n * 4,
    GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
  );
  const bindGroup = device.createBindGroup({
    label: `surface-de bind group ${sys.name}`,
    layout,
    entries: [
      { binding: 0, resource: { buffer: params } },
      { binding: 1, resource: { buffer: maps } },
      { binding: 2, resource: { buffer: input } },
      { binding: 3, resource: { buffer: output } },
    ],
  });
  sys.buffers = { params, maps, input, output, staging, bindGroup };
  return sys.buffers;
}

export function destroySurfaceEvalBuffers(sys: SurfaceSystemState): void {
  if (!sys.buffers) return;
  sys.buffers.params.destroy();
  sys.buffers.maps.destroy();
  sys.buffers.input.destroy();
  sys.buffers.output.destroy();
  sys.buffers.staging.destroy();
  sys.buffers = undefined;
}

/** {@link ensureSurfaceEvalBuffers}'s FORWARD-core twin (made
 * core-agnostic for the bulb, which passes the packed params in rather
 * than naming a packer; widened further for the menger legs, whose
 * states carry the plain comparator's `cpu` rather than the forward
 * pair): the same lazy-create-once contract, with the caller passing
 * BOTH packed buffers — the escape core's formula chain rides the maps
 * binding (`packEscapeGpuMaps`), while the bulb/menger cores' single
 * construction rides the params variant block and takes one zero stride
 * here (see {@link surfaceForwardBindGroupLayout}). */
export async function ensureSurfaceForwardEvalBuffers<
  TSys extends {
    name: string;
    queries: Vec3[];
    buffers?: {
      params: GPUBuffer;
      maps: GPUBuffer;
      input: GPUBuffer;
      output: GPUBuffer;
      staging: GPUBuffer;
      bindGroup: GPUBindGroup;
    };
  },
>(
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  sys: TSys,
  paramsData: ArrayBuffer,
  mapsData: Float32Array,
  extraBindings: GPUBindGroupEntry[] = [],
): Promise<NonNullable<TSys["buffers"]>> {
  if (sys.buffers) return sys.buffers;
  const n = sys.queries.length;
  const inputData = new Float32Array(n * 4);
  sys.queries.forEach((q, i) => {
    inputData[i * 4] = q[0];
    inputData[i * 4 + 1] = q[1];
    inputData[i * 4 + 2] = q[2];
  });
  const params = await createSurfaceBuffer(
    device,
    `surface-de forward params ${sys.name}`,
    paramsData.byteLength,
    GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  );
  device.queue.writeBuffer(params, 0, paramsData);
  const maps = await createSurfaceBuffer(
    device,
    `surface-de forward maps ${sys.name}`,
    mapsData.byteLength,
    GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  );
  device.queue.writeBuffer(maps, 0, new Float32Array(mapsData));
  const input = await createSurfaceBuffer(
    device,
    `surface-de forward queries ${sys.name}`,
    inputData.byteLength,
    GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  );
  device.queue.writeBuffer(input, 0, inputData);
  const output = await createSurfaceBuffer(
    device,
    `surface-de forward results ${sys.name}`,
    n * 4,
    GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
  );
  const staging = await createSurfaceBuffer(
    device,
    `surface-de forward staging ${sys.name}`,
    n * 4,
    GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
  );
  const bindGroup = device.createBindGroup({
    label: `surface-de forward bind group ${sys.name}`,
    layout,
    entries: [
      { binding: 0, resource: { buffer: params } },
      { binding: 1, resource: { buffer: maps } },
      { binding: 2, resource: { buffer: input } },
      { binding: 3, resource: { buffer: output } },
      ...extraBindings,
    ],
  });
  sys.buffers = { params, maps, input, output, staging, bindGroup };
  return sys.buffers;
}

export function destroySurfaceForwardEvalBuffers<
  TSys extends {
    name: string;
    buffers?: {
      params: GPUBuffer;
      maps: GPUBuffer;
      input: GPUBuffer;
      output: GPUBuffer;
      staging: GPUBuffer;
      bindGroup: GPUBindGroup;
    };
  },
>(sys: TSys): void {
  if (!sys.buffers) return;
  sys.buffers.params.destroy();
  sys.buffers.maps.destroy();
  sys.buffers.input.destroy();
  sys.buffers.output.destroy();
  sys.buffers.staging.destroy();
  sys.buffers = undefined;
}

/** {@link ensureSurfaceEvalBuffers}' affine4 twin (M3): the same
 * lazy-create-once contract and the same four bindings, with the 4D packers
 * — `packSurface4GpuParams` (the frozen block + the 208.. 4D variant tail,
 * fed the system's frozen view) and `packSurfaceGpuMaps4` (`GpuMap4`
 * layout at binding 1). Eval params mirror the composed oracle's call:
 * itemCount = query count, cutoff 0, no footprint (the 4D packer THROWS on
 * one — the oracle takes none). */
export async function ensureSurface4EvalBuffers(
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  sys: Surface4SystemState,
  tiling: ResolvedTiling | null = null,
): Promise<NonNullable<Surface4SystemState["buffers"]>> {
  if (sys.buffers) return sys.buffers;
  const n = sys.queries.length;
  const paramsData = packSurface4GpuParams(
    sys.de,
    sys.view4,
    {
      itemCount: n,
      cutoff: 0,
    },
    null,
    null,
    tiling,
  );
  // Re-wrapped copy — see ensureSurfaceEvalBuffers' mapsData note.
  const mapsData = new Float32Array(
    packSurfaceGpuMaps4(sys.de, {
      stateBounds: surfaceChaosStateBounds(sys.de),
    }),
  );
  const inputData = new Float32Array(n * 4);
  sys.queries.forEach((q, i) => {
    inputData[i * 4] = q[0];
    inputData[i * 4 + 1] = q[1];
    inputData[i * 4 + 2] = q[2];
  });
  const params = await createSurfaceBuffer(
    device,
    `surface-de affine4 params ${sys.name}`,
    paramsData.byteLength,
    GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  );
  device.queue.writeBuffer(params, 0, paramsData);
  const maps = await createSurfaceBuffer(
    device,
    `surface-de affine4 maps ${sys.name}`,
    mapsData.byteLength,
    GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  );
  device.queue.writeBuffer(maps, 0, mapsData);
  const input = await createSurfaceBuffer(
    device,
    `surface-de affine4 queries ${sys.name}`,
    inputData.byteLength,
    GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  );
  device.queue.writeBuffer(input, 0, inputData);
  const output = await createSurfaceBuffer(
    device,
    `surface-de affine4 results ${sys.name}`,
    n * 4,
    GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
  );
  const staging = await createSurfaceBuffer(
    device,
    `surface-de affine4 staging ${sys.name}`,
    n * 4,
    GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
  );
  const bindGroup = device.createBindGroup({
    label: `surface-de affine4 bind group ${sys.name}`,
    layout,
    entries: [
      { binding: 0, resource: { buffer: params } },
      { binding: 1, resource: { buffer: maps } },
      { binding: 2, resource: { buffer: input } },
      { binding: 3, resource: { buffer: output } },
    ],
  });
  sys.buffers = { params, maps, input, output, staging, bindGroup };
  return sys.buffers;
}

export function destroySurface4EvalBuffers(sys: Surface4SystemState): void {
  if (!sys.buffers) return;
  sys.buffers.params.destroy();
  sys.buffers.maps.destroy();
  sys.buffers.input.destroy();
  sys.buffers.output.destroy();
  sys.buffers.staging.destroy();
  sys.buffers = undefined;
}

/** Shared by every eval leg (fold/affine/lens AND escape): the
 * dispatch body only ever touches the query count and the three bindings
 * every eval bind group carries in common (results/staging/bindGroup — the
 * escape core's params/queries/results trio, or the maps-bound legs'
 * params/maps/queries/results, land the same three names either way), so
 * ONE function serves both {@link SurfaceSystemState} and {@link
 * SurfaceEscapeSystemState} through this narrower structural parameter
 * type rather than forking a byte-identical twin. */
export async function runSurfaceEvalDispatch(
  device: GPUDevice,
  pipeline: GPUComputePipeline,
  sys: {
    queries: Vec3[];
    buffers?: {
      output: GPUBuffer;
      staging: GPUBuffer;
      bindGroup: GPUBindGroup;
    };
  },
  wg: number,
): Promise<Float32Array> {
  const bufs = sys.buffers;
  if (!bufs) throw new Error("eval buffers not created");
  const n = sys.queries.length;
  const encoder = device.createCommandEncoder();
  const pass = encoder.beginComputePass();
  pass.setPipeline(pipeline);
  pass.setBindGroup(0, bufs.bindGroup);
  pass.dispatchWorkgroups(Math.ceil(n / wg));
  pass.end();
  encoder.copyBufferToBuffer(bufs.output, 0, bufs.staging, 0, n * 4);
  device.queue.submit([encoder.finish()]);
  await device.queue.onSubmittedWorkDone();
  await bufs.staging.mapAsync(GPUMapMode.READ);
  const out = new Float32Array(bufs.staging.getMappedRange().slice(0));
  bufs.staging.unmap();
  return out;
}

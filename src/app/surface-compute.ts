/**
 * WebGPU compute renderer for fold, escape, bulb and 4D surface sessions
 * (`{kind:"ifs"|"escape"|"bulb"|"escape4"|"ifs4"}`) — the app integration
 * of the WGSL kernel spike's measured verdict: the march
 * kernel traces mandelboxKifs at ~49µs/ray on the same hardware where the
 * WebGL fragment tracer is unbounded (>1300µs/ray), and compiles in
 * ~0.1-0.3s where the fold GLSL links in ~25s on Mesa (the entry cliff
 * behind the kernel-confirmed i915 preemption hang).
 *
 * A frame is TWO pipelines (an ifs4 session holds two PAIRS: a slab-free
 * variant serves every sliceHalfW=0 frame at a measured 2.2-2.4x kernel
 * discount, the full slab pair any h > 0 frame), both bounded by
 * construction (no submission ever outruns the i915 watchdog): MARCH
 * passes advance every active ray by `stepsThisPass` DE steps (the
 * bench's proven register-light kernel, ray derivation swapped to the
 * GLSL tracer's unproject), with the active list compacted host-side
 * between them FROM 4 B PER ACTIVE RAY (the march status side-channel:
 * the march writes each dispatched ray's status to its own slot in the
 * list being rebuilt, so the sweep no longer reads the whole 16 B/ray
 * states buffer back to look at one field of it — the frame's states
 * never leave the device now, and the terminal tally is kept as rays
 * leave the list); rays that turn terminal join the SHADE QUEUES drained
 * in host-sized batches through the shade kernel (the GLSL tracer's full
 * shading, mirrored term for term). The split is a measured verdict, not
 * taste: shading a freshly-hit ray costs ~40 zero-cutoff on-surface DE
 * evals, and the v1 megakernel — which shaded rays inside whichever march
 * pass terminated them — measured 1.1-5.3s per pass on Iris and LOST THE
 * DEVICE at full depth/budgets (the i915 watchdog through the shading
 * door).
 *
 * Shade batches are sized in HIT units, not ray units (the probe-width
 * verdict's second lesson): only HIT rays pay the on-surface probe evals
 * — miss/exhausted rays write one background pixel — and the queue
 * arrives in scanline order, so cost is spatially CLUSTERED. The original
 * ray-unit doubling grew batch capacity across a run of ~free misses and
 * then submitted thousands of rays straight into a hit band (~108 ms/hit
 * measured full-width near-surface on Iris) — several seconds past the
 * ~7.5 s i915 preemption watchdog, five kernel-confirmed GPU HANGs (ecode
 * 12:1:85dcfffb) in one bench session, and reactive quartering can only
 * react AFTER the killing batch. Now misses drain WHOLE — one dispatch
 * per sweep, no cost cap, since one background write per ray is not a
 * cost to model — and hit batches are sized predictively from a two-term
 * cost model, `intercept + n·marginal` ({@link ShadeHitCost},
 * {@link shadeHitBatchSize}), under a slow-growing capacity cap
 * ({@link nextShadeBatchSize}) that bounds the first encounter with an
 * unmeasured-cost region. THE TWO TERMS ARE THE POINT: a shade dispatch's
 * wall time is flat in its width to at least eight workgroups on Iris, so
 * charging a whole submission's time to its ray count read LATENCY as
 * per-hit work and the sizer walked itself down to the floor — the
 * settle-park trapdoor at every width below the occupancy knee rather
 * than only at n=1.
 *
 * Division of labor: this module owns the DEVICE — acquisition, the
 * per-session pipeline (the DE is frozen at session enter, matching the
 * surface session's snapshot semantics), the bounded pass loop, readback —
 * and returns finished RGBA8 frames. scene.ts owns presentation (DataTexture
 * upload + the shared surface blit to the one WebGL canvas, so capture and
 * the recorder keep working unchanged) and assembles frame specs (camera,
 * tier budgets, live SurfaceParams). `surface-session.ts` owns the routing and
 * the fallback to the WebGL tracer, `surface-compute-frames.ts` the cadence of
 * previews and settles.
 *
 * No Three.js here, deliberately: inputs are plain arrays and numbers, so
 * the module's contract is the kernel's byte-layout contract plus a handful
 * of pure helpers (seed tiling, pass sizing) that carry unit tests.
 *
 * Failure taxonomy follows flame-gpu-backend.ts: a context with no usable
 * WebGPU throws {@link SurfaceComputeUnavailableError} (the session routes
 * to the WebGL tracer — THE fallback); anything else (WGSL compile, device
 * creation) is a plain rejection the session treats the same way. The
 * renderer never attempts its own fallback. `device.lost` latches
 * {@link SurfaceComputeRenderer.lost} and fires `onLost` once — the session
 * re-enters via the WebGL path.
 */

import {
  runTransportBatches,
  runTransportPool,
  newTransportTally,
  type TransportPrediction,
} from "./surface-compute-transport";
import {
  surfaceComputeFenceGroupStagedFull,
  SURFACE_COMPUTE_SHADE_DISPATCH_CEILING_MS,
  SURFACE_COMPUTE_WORKGROUP_SIZE,
  initialShadeHitCost,
  SURFACE_COMPUTE_COVER_HIT_CEILING_MS,
  SURFACE_COMPUTE_SHADE_HIT_CAP_START,
  type ShadeSizerState,
  SURFACE_COMPUTE_INITIAL_RAY_STEP_US,
  surfaceComputeMaxDispatchRays,
} from "./surface-compute-batches";
import {
  SurfaceDispatchSchedule,
  type PendingDispatch,
  type PendingDispatchBase,
} from "./surface-compute-schedule";
import { SurfaceRaySweep } from "./surface-compute-sweep";
import {
  backgroundShapeCode,
  DEFAULT_BACKGROUND_SHAPE,
  DEFAULT_BACKGROUND_SHAPE_CENTER,
  type BackgroundShapeSpec,
} from "../fractal/background-shape";
import { resolveShapeTrap } from "../fractal/shape-trap";
import { PENTAGRID_UNIFORM_FLOATS } from "../fractal/pentagrid-floor";
import { activeMeshSdfAtlas } from "../fractal/mesh-sdf-atlas-cache";
import type { MeshSdfAtlas } from "../fractal/mesh-shapes";
import { latticePresentationPolicyOf } from "../fractal/lattice-march";
import { isResolvedLatticeTiling, resolveTiling } from "../fractal/tiling";
import {
  FINITE_TRANSPORT_RUNNING_OFFSET,
  SPHERE_INVERSION_POOL_RAY_MASK,
  sphereInversionPoolWord,
  SPHERE_INVERSION_JOINT_SAMPLES_MAX,
  SPHERE_INVERSION_JOINT_STRIDE_OFFSET,
  resolveSphereInversionTransportChunkPaths,
} from "../fractal/finite-transport-work";
import type {
  SurfaceGpuRunParams,
  SurfaceGpuShadeParams,
} from "../fractal/surface-de-gpu";
import {
  packBulbGpuParams,
  packEscape4GpuParams,
  packSphereInversion4GpuParams,
  packSphereInversionGpuParams,
  packEscapeGpuParams,
  packSurface4GpuParams,
  writeSurfaceGpuRootHidden,
  packSurfaceGpuParams,
  packSurfaceGpuSeed,
  packSurfaceGpuShade,
  packMenger4GpuParams,
  packMengerGpuParams,
  packSphaira4GpuParams,
  packSphairaGpuParams,
} from "../fractal/surface-de-gpu";
import {
  SURFACE_GPU_SEED_PARAMS_BYTES,
  SURFACE_GPU_TRANSPORT_MAX_PROCESSED_PATHS,
  surfaceComputeSeedWgsl,
} from "../fractal/surface-de-gpu";
import { DIELECTRIC_REPLAY_PASSES } from "../fractal/surface-dielectric";
import { FOOTPRINT_DEPTH_FLOOR } from "../fractal/surface-de";
import { surfaceOpacityPasses } from "../fractal/surface-opacity";
import type { SurfaceOpacityState } from "../fractal/surface-opacity";
import {
  SURFACE_BYTE_TO_LIGHT,
  SURFACE_OUTPUT_GAMMA,
  surfaceLightFloats,
  surfaceMeanLight,
  type SurfaceLight,
} from "../fractal/surface-exposure";
import type { SurfaceMaterialSlots } from "../fractal/surface-material-wire";
import {
  cloneSurfaceLighting,
  resolveSurfaceLighting,
  surfaceLightingRuntime,
  type SurfaceLighting,
  type SurfaceLightingRuntime,
} from "../fractal/surface-lighting";
import {
  sampleTraceBackgroundImage,
  type TraceBackgroundImage,
} from "../fractal/surface-background-layer";
import { slabExact4 } from "../fractal/surface-de-4d";
import { SURFACE_LENS_SWIRL } from "../fractal/swirl-lens";
import type { Vec3 } from "../fractal/types";
import { clamp } from "../fractal/vec";
import {
  REAL_LIGHT_CELLS,
  REAL_LIGHT_LENS_VIEWS,
  REAL_LIGHT_PASSES,
  REAL_LIGHT_PATHS,
  realLightBlur,
  realLightMistDensity,
  resolveRealLightRig,
  type RealLightLens,
} from "../fractal/real-light";
import { blockTree, packBlocks } from "../fractal/block-de";
import { REAL_LIGHT_BEHIND } from "../fractal/real-light-gpu";
import { gpuDone, gpuUnnoticed } from "./gpu-wait";
import { reachOfBlur, rowsForBlur } from "./real-light-blur";
import { depthInOrdinaryLight, placeAtDepth } from "./surface-focus";
import {
  REAL_LIGHT_CLIP_VIEWS,
  RealLightCompute,
  type RealLightWatch,
} from "./real-light-compute";
import type { RealLightShape, RealLightView } from "./real-light-copy";
import { webgpuAdapterStatus } from "./render-backend";
import {
  surfaceComputeMarchLayoutEntries,
  surfaceComputeSeedLayoutEntries,
  surfaceComputeShadeLayoutEntries,
  type SurfaceComputeLayoutGates,
} from "./surface-compute-layouts";
import {
  surfaceComputePins,
  surfaceComputeTraceSink,
} from "./surface-compute-pins";
import {
  planSurfaceComputeSwap,
  surfaceComputeMapsKey,
  surfaceComputeOpacityStates,
  surfaceComputeSessionPlan,
  surfaceComputeSessionShape,
  type SurfaceComputeSessionPlan,
  type SurfaceComputeSessionSettings,
  type SurfaceComputeSessionShape,
  type SurfaceComputeSessionSystem,
} from "./surface-compute-plan";
import {
  SurfaceComputeFrameSizeError,
  surfaceComputeAllocationFailure,
  surfaceComputeFrameLayout,
  surfaceComputeFrameSizeRefusal,
  surfaceComputeJointArenaBytes,
  surfaceComputeMaxFrameRays,
  surfaceComputeSeedDispatches,
  SURFACE_COMPUTE_RAY_STATE_BYTES,
  SURFACE_COMPUTE_TRANSPORT_RECORD_BYTES,
  type SurfaceComputeFrameBufferName,
} from "./surface-compute-raster";
import {
  isDescentTarget,
  isForwardTarget,
  isFourDTarget,
  isSphereInversionTarget,
  sphereInversionGpuTablesFor,
  type SurfaceComputeAnyTarget,
} from "./surface-compute-target";
import {
  surfaceComputeFenceRoundTripMs,
  surfaceComputePassDurationsMs,
  SURFACE_COMPUTE_FENCE_ALIGNMENT_PROBES,
  SURFACE_COMPUTE_FENCE_PROBES,
  SURFACE_COMPUTE_TS_FENCE_COST_MS,
  SURFACE_COMPUTE_TS_QUERY_CAPACITY,
  type SurfaceComputeTimestampInstrument,
} from "./surface-compute-timing";
import type {
  JointTransportJob,
  SurfaceComputeFrame,
  SurfaceComputeFrameOptions,
  SurfaceComputeFrameSpec,
  SurfaceComputeSample,
} from "./surface-compute-types";
export {
  transportBatchSize,
  nextTransportQuantum,
  transportQuantumCap,
  SURFACE_COMPUTE_TRANSPORT_POOL_SLOTS,
  SURFACE_COMPUTE_TRANSPORT_SPEC_AHEAD,
  SURFACE_COMPUTE_TRANSPORT_SPEC_MIN_OVERLAP,
  SURFACE_COMPUTE_TRANSPORT_QUANTUM_TARGET_MS,
} from "./surface-compute-transport";
export * from "./surface-compute-batches";
export * from "./surface-compute-plan";
export * from "./surface-compute-raster";
export * from "./surface-compute-target";
export * from "./surface-compute-timing";
export * from "./surface-compute-types";
export {
  setSurfaceComputeSchedulePins,
  setSurfaceComputeTrace,
} from "./surface-compute-pins";

/**
 * Where inside its pixel sample `s` aims.
 *
 * Sample 0 is the pixel CENTRE exactly, so a supersampled job's first
 * pass reproduces the pre-supersampling frame value for value and every
 * later pass only refines it. The rest walk the R2 low-discrepancy
 * sequence (Roberts' generalized golden ratio) from that centre: a fixed,
 * seedless, well-distributed 2D stratification that needs no state, gives
 * the same offsets for the same `s` on every device, and — unlike a
 * jittered grid — is progressive, so stopping after any number of samples
 * still leaves an evenly covered pixel.
 */
export function subPixelSample(s: number): [number, number] {
  if (s <= 0) return [0.5, 0.5];
  return [
    (0.5 + 0.7548776662466927 * s) % 1,
    (0.5 + 0.569840290998053 * s) % 1,
  ];
}

/** The bytes of a frame whose caller asked for its light alone. */
const NO_PIXELS = new Uint8Array(0);

/** Re-encode a linear-light accumulator as RGBA8, reusing `alpha`'s alpha
 * channel (always opaque, but copied rather than assumed). */
function encodeLinearMean(
  accum: Float32Array,
  taken: number,
  alpha: Uint8Array,
): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(alpha.length);
  const inv = 1 / taken;
  const invGamma = 1 / SURFACE_OUTPUT_GAMMA;
  for (let p = 0, a = 0; p < out.length; p += 4, a += 3) {
    out[p] = Math.round(255 * Math.pow(clamp(accum[a] * inv, 0, 1), invGamma));
    out[p + 1] = Math.round(
      255 * Math.pow(clamp(accum[a + 1] * inv, 0, 1), invGamma),
    );
    out[p + 2] = Math.round(
      255 * Math.pow(clamp(accum[a + 2] * inv, 0, 1), invGamma),
    );
    out[p + 3] = alpha[p + 3];
  }
  return out;
}

/** Encode one linear HDR readback for presentation. The GPU values remain
 * unclipped until the progressive sample mean is formed; RGBA8 conversion
 * never feeds back into lighting accumulation. Writes only RGB, so a caller's
 * own `out` keeps its alpha. */
export function encodeSurfaceComputeHdr(
  light: SurfaceLight,
  out: Uint8Array<ArrayBuffer> = new Uint8Array(light.length).fill(255),
): Uint8Array<ArrayBuffer> {
  const linear = surfaceLightFloats(light);
  const invGamma = 1 / SURFACE_OUTPUT_GAMMA;
  for (let p = 0; p < out.length; p += 4) {
    for (let c = 0; c < 3; c++) {
      out[p + c] = Math.round(
        255 * Math.pow(clamp(linear[p + c], 0, 1), invGamma),
      );
    }
  }
  return out;
}

/** Decode the exact integer diagnostic carried in HDR.w by lighting kernels. */
export function surfaceComputeLightingVisibility(linear: Float32Array): {
  exhausted: number;
  invalid: number;
} {
  let exhausted = 0;
  let invalid = 0;
  for (let p = 3; p < linear.length; p += 4) {
    const packed = linear[p];
    if (!Number.isFinite(packed)) {
      invalid++;
      continue;
    }
    exhausted += packed % 65536;
    invalid += Math.floor(packed / 65536);
  }
  return { exhausted, invalid };
}

/** Fold one packed layer sample into the supersample accumulators. RGB are
 * scalar coefficients and sum arithmetically. Alpha is monotonic signed CoC,
 * so the nearest COVERED sample wins; uncovered sentinel 255 never masks a
 * real surface and an all-uncovered pixel remains 255. `weight` is the
 * sample's share of an opacity mean, and `takeCoc` is off for every state of
 * one but its heaviest: a depth cannot be averaged, so the pixel focuses
 * where most of its light comes from. Exported as the small
 * pure seam that pins this presentation-metadata rule without a GPU. */
export function foldSurfaceComputeLayerSample(
  accum: Float32Array,
  frontmostCoc: Uint8Array,
  layer: Uint8Array,
  weight = 1,
  takeCoc = true,
): void {
  for (let i = 0, p = 0, a = 0; i < frontmostCoc.length; i++, p += 4, a += 3) {
    accum[a] += weight * layer[p];
    accum[a + 1] += weight * layer[p + 1];
    accum[a + 2] += weight * layer[p + 2];
    if (takeCoc && layer[p] > 0 && layer[p + 3] < frontmostCoc[i]) {
      frontmostCoc[i] = layer[p + 3];
    }
  }
}

/** Average packed layer-sidecar RGB bytes in their own scalar space and
 * attach the front-most signed CoC selected by
 * {@link foldSurfaceComputeLayerSample}. */
export function encodeSurfaceComputeLayerMean(
  accum: Float32Array,
  taken: number,
  frontmostCoc: Uint8Array,
): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(frontmostCoc.length * 4);
  const inv = 1 / taken;
  for (let i = 0, p = 0, a = 0; i < frontmostCoc.length; i++, p += 4, a += 3) {
    out[p] = Math.round(accum[a] * inv);
    out[p + 1] = Math.round(accum[a + 1] * inv);
    out[p + 2] = Math.round(accum[a + 2] * inv);
    out[p + 3] = frontmostCoc[i];
  }
  return out;
}

/** A context with no usable WebGPU at all (`navigator.gpu` missing, or no
 * compatible adapter) — the session's signal to route to the WebGL tracer
 * without noting an error. */
export class SurfaceComputeUnavailableError extends Error {}

/** The baked distances of mesh shapes, as every kernel of
 * `surfaceMeshSdfWgslSource` reads them. */
export function meshSdfTexture(
  device: GPUDevice,
  { width, height, depth, values }: MeshSdfAtlas,
): GPUTexture {
  const size = { width, height, depthOrArrayLayers: depth };
  const texture = device.createTexture({
    size,
    dimension: "3d",
    format: "r32float",
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  device.queue.writeTexture(
    { texture },
    values,
    {
      bytesPerRow: width * Float32Array.BYTES_PER_ELEMENT,
      rowsPerImage: height,
    },
    size,
  );
  return texture;
}

/**
 * Nearest-neighbor resample of the previous frame's pixels into a new
 * raster — the compute path's analogue of the strip settle's
 * preview-seeded target (surface-scene.ts beginSurfaceSettle): unresolved rays
 * show the last known image instead of bare backdrop, so a settle's
 * progressive presents never look WORSE than the preview they follow.
 * Pure so the row mapping (row 0 = bottom on both sides) is unit-tested.
 */
export function resampleSurfacePixels(
  src: Uint8Array,
  srcWidth: number,
  srcHeight: number,
  width: number,
  height: number,
): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(width * height * 4);
  for (let py = 0; py < height; py++) {
    const sy = Math.min(
      srcHeight - 1,
      Math.floor(((py + 0.5) / height) * srcHeight),
    );
    for (let px = 0; px < width; px++) {
      const sx = Math.min(
        srcWidth - 1,
        Math.floor(((px + 0.5) / width) * srcWidth),
      );
      const s = (sy * srcWidth + sx) * 4;
      const o = (py * width + px) * 4;
      out[o] = src[s];
      out[o + 1] = src[s + 1];
      out[o + 2] = src[s + 2];
      out[o + 3] = src[s + 3];
    }
  }
  return out;
}

const WHITE_LUT = new Uint8Array(256 * 4).fill(255);

/**
 * Everything {@link SurfaceComputeRenderer}'s constructor needs, built up
 * by the (long) {@link SurfaceComputeRenderer.buildOnDevice} driver. The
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

/** A per-ray arena's sub-range, in rays. */
interface ArenaRange {
  offset: number;
  size: number;
}

/** A buffer binding over `range` of `buffer`, whose rays are
 * `bytesPerRay` wide; no range binds the whole buffer. */
function arenaResource(
  buffer: GPUBuffer,
  bytesPerRay: number,
  range?: ArenaRange,
): GPUBufferBinding {
  return range
    ? {
        buffer,
        offset: range.offset * bytesPerRay,
        size: range.size * bytesPerRay,
      }
    : { buffer };
}

interface SampleBindGroups {
  marchBindGroup: GPUBindGroup;
  shadeBindGroup: GPUBindGroup;
  /** The frame seed's bind group: rebuilt with the shade one, since both
   * bind the lighting background texture. */
  seedBindGroup: GPUBindGroup;
}

interface FrameBindGroups extends SampleBindGroups {
  /** A joint frame's per-sample groups (index = sample); empty for one
   * sample slot, whose groups are the frame's own. */
  sampleGroups: SampleBindGroups[];
  /** A joint frame's transport group over the WHOLE arenas. */
  jointShadeBindGroup?: GPUBindGroup;
}

type FrameBufferSet = Omit<FrameBuffers, keyof FrameBindGroups>;

interface FrameBuffers extends FrameBindGroups {
  rays: number;
  /** Supersamples the per-ray arenas hold (the joint pool's; 1 = one). */
  sampleSlots: number;
  /** Rays per sample in the arenas: `rays` for one slot, else rounded up
   * to the joint stride alignment. */
  sampleStride: number;
  states: GPUBuffer;
  active: GPUBuffer;
  color: GPUBuffer;
  /** Packed RGBA8 presentation sidecar: coverage/fog/beta/signed-CoC. */
  layer: GPUBuffer;
  /** The march status side-channel: one `u32` per ACTIVE-LIST SLOT,
   * written by every march dispatch and read back once per sweep. */
  status: GPUBuffer;
  stagingStatus: GPUBuffer;
  stagingColor: GPUBuffer;
  stagingLayer: GPUBuffer;
  /** The optical transport's per-ray records (two vec4f each) — present
   * only when the session's optics gate is live; the seed zeroes them per
   * frame and the transport lane reads the status side-channel beside it,
   * never these 32 B/ray records. */
  transportState?: GPUBuffer;
  /** The transport's status side-channel: one `u32` per RAY, written at
   * every transport pass exit (SKIPPED for classic slots). */
  transportStatus?: GPUBuffer;
  stagingTransportStatus?: GPUBuffer;
  /** One reusable finite continuation batch, never a full-image stack. */
  transportWork?: GPUBuffer;
  stagingTransportRunning?: GPUBuffer;
  /** The pending chain's replay log (transportLogOn gate only): binding 19
   * is one index word per pool slot (host-written between dispatches),
   * binding 20 the log slots' two regions each (kernel-written only). */
  transportLogIndex?: GPUBuffer;
  transportLogData?: GPUBuffer;
}

/** Camera positions of a finished picture in real light: the scene's own
 * samples. A lens takes more, and at least as many as a clip has, or single
 * ones would show. */
function realLightStillViews(samples: number, lens: boolean): number {
  const views = Math.max(1, Math.floor(samples));
  return lens
    ? Math.max(REAL_LIGHT_CLIP_VIEWS, views * REAL_LIGHT_LENS_VIEWS)
    : views;
}

/** The lens that real light looks through, or null for none. */
function realLightLensOf(spec: SurfaceComputeFrameSpec): RealLightLens | null {
  const { camForward: ahead, focusDepth: focus, lensBlur: blur = 0 } = spec;
  return blur > 0 ? { ahead, focus, blur } : null;
}

/** Rows that a band of a saved picture may be traced with on either side of its
 * own, for the blur of what is in them ({@link rowsForBlur}). The fewest camera
 * positions reach farthest. */
export function surfaceComputeLensRows(spec: SurfaceComputeFrameSpec): number {
  const lens = realLightLensOf(spec);
  const picture = {
    height: spec.bgExtent?.[1] ?? spec.height,
    pixelAngle: spec.tracePixelEps,
  };
  const blur = lens && realLightBlur(lens, picture, REAL_LIGHT_CLIP_VIEWS);
  return blur ? reachOfBlur(blur) : 0;
}

/** How the light paths of a finished picture in real light are shared out over
 * its camera positions, of which it needs so many or as many passes. A lens
 * takes more positions, but no more paths. */
export function realLightPasses(
  views: number,
  least: number,
  lens: boolean,
): { passesPerView: number; paths: number } {
  const passesPerView = Math.ceil(least / views);
  const paths = REAL_LIGHT_PATHS / REAL_LIGHT_PASSES;
  if (!lens) return { passesPerView, paths };
  const without = views / REAL_LIGHT_LENS_VIEWS;
  const usual = without * Math.ceil(least / without);
  return {
    passesPerView,
    paths: Math.ceil((paths * usual) / (views * passesPerView)),
  };
}

/** How many pixels of a picture in real light are covered. */
function coveredCounts(layers: Uint8Array): SurfaceComputeFrame["counts"] {
  let hit = 0;
  for (let p = 0; p < layers.length; p += 4) if (layers[p] > 0) hit++;
  const miss = layers.length / 4 - hit;
  return { hit, miss, exhausted: 0, active: 0, plane: 0 };
}

/** `?reallightreference[=paths]`: a diagnostic that sends real light through
 * the exact shape, one path a pass so no job runs long. How many paths a
 * pixel gets, or 0 for the usual light. */
const realLightReference = (): number => {
  if (typeof location === "undefined") return 0;
  const asked = new URLSearchParams(location.search).get("reallightreference");
  return asked === null ? 0 : Math.max(0, Number(asked)) || REAL_LIGHT_PATHS;
};

/**
 * How deep real light's copy descends for cells of this side: to pieces half
 * a cell wide, which is as fine as such cells can show. The full depth is for
 * the picture; on a Mandelbox KIFS it costs a copy 400 times as much and
 * changes no cell. A shape with emitters or a schedule keeps its full depth,
 * because its levels are not all alike.
 */
export function realLightCopyDepth(
  target: SurfaceComputeAnyTarget,
  maxDepth: number,
  cell: number,
): number {
  if (!isDescentTarget(target)) return maxDepth;
  const { de } = target;
  if (de.schedule || de.condensation || de.maps.length === 0) return maxDepth;
  const levels = Math.ceil(
    Math.log(cell / (4 * de.boundingRadius)) / Math.log(de.slowestSigma),
  );
  return Math.min(maxDepth, Math.max(FOOTPRINT_DEPTH_FLOOR, levels));
}

/** The last {@link SurfaceComputeRenderer.targetRevision} handed out. One
 * counter for the whole page, so no session ever repeats a revision an
 * earlier session used. */
let lastSurfaceComputeTargetRevision = 0;

export class SurfaceComputeRenderer {
  /** Cheap sync routing predicate — a context without `navigator.gpu`
   * never even attempts {@link create}. */
  static supported(): boolean {
    return typeof navigator !== "undefined" && !!navigator.gpu;
  }

  /** One UNCACHED adapter probe: whether a fresh `requestAdapter()` yields
   * an adapter in this context RIGHT NOW. {@link supported} alone admits
   * contexts that EXPOSE `navigator.gpu` with no working adapter behind
   * it — modern Firefox ships the object ahead of per-platform support —
   * and fold-4D routing has no fallback arm to absorb that late surprise.
   * The probed adapter is discarded — {@link create} requests its own;
   * same powerPreference so the answers cannot diverge.
   *
   * The verdict is a RETRYABLE class, not a one-way one: an adapter's
   * absence is usually Chrome's GPU process still initializing, not a
   * missing GPU. The retry and re-probe policy that exploits that —
   * `surface-compute-reprobe.ts`'s boot ladder (retry a fresh probe on a
   * short backoff before latching "unavailable") and session-door
   * re-probe (a stale "unavailable" verdict is re-asked at the next
   * Surface entry, so a page that lost the race recovers on its first
   * click) — drives THIS method; every attempt is uncached by design, so
   * a losing race's answer never outlives its moment. The one-way class
   * is a failed create() or a lost device, which is a different block
   * value ("failed") and never re-probed. */
  static probeAdapterFresh(): Promise<boolean> {
    if (!SurfaceComputeRenderer.supported()) return Promise.resolve(false);
    return navigator.gpu
      .requestAdapter({ powerPreference: "high-performance" })
      .then((adapter) => adapter !== null)
      .catch(() => false);
  } /**
   * Acquire a device and build the session pipeline for `target` (frozen
   * — a system edit re-enters the session; the one in-place retarget is a
   * continuous-motion block's {@link setSystem}, admitted only within the
   * session's shape; an ifs4 target's rotor/slice view is per-frame SPEC
   * state, the one deliberately live input). `colors[j]`/`trapIndices[j]` shade
   * `de.maps[j]` for the IFS kinds (3D and 4D alike) — the same per-slot
   * inputs the GLSL packers take — and slot 0 alone for the escape kind
   * (one map, the GLSL `setEscapeSystem` shape). `opts.shadeDeWidth` overrides the shipped shade probe width
   * ({@link surfaceComputeShadeDeWidth}) — the gpu-bench A/B knob,
   * never set by the app; inert for escape (its loop has no width).
   * Rejects with {@link SurfaceComputeUnavailableError} when WebGPU is
   * absent, or a plain error (compile/validation) the caller treats
   * identically: fall back to the WebGL tracer.
   */
  static async create(
    target: SurfaceComputeAnyTarget,
    colors: Vec3[],
    trapIndices: number[],
    opts: {
      shadeDeWidth?: number;
      /** Unified per-slot materials (`surface-slots.ts`'s
       * `surfaceSlotMaterials`), or null/absent for classic+none —
       * THE COMPILE GATES: non-null packs the stride-3 shadeMaps buffer,
       * while its independent finish/pattern flags drive codegen;
       * absent compiles literally today's program text (the caller
       * decides through the shared slot resolver, since parametric finish
       * is value- not byte-identical at the classic lanes). Must
       * cover every color slot when present — the packer throws on a
       * mismatch. Forward targets pass ONE slot, chosen by the shared
       * first-positive-weight rule (their kernels' `firstChoice` is 0).
       * CREATE-TIME state, like the
       * colors beside it: a material edit reaches a live session through
       * the same session re-enter a color edit takes. `optics: true`
       * (the wire's third gate) compiles the optical transport beside
       * the shade entry, allocates the frozen `opticsMaps` lane buffer
       * and the per-frame transport records, and routes HIT rays through
       * the replay-pass lane — the capability matrix in
       * `docs/surface-dielectric-transport.md` records per core/wrapper
       * what that admits. Refuses to combine with `lighting` (both own
       * the hit path's output — the codegen throws). */
      materials?: SurfaceMaterialSlots | null;
      lighting?: boolean;
      /** Exact dielectric transport for sphere-inversion cores. */
      opticsBackend?: "sphereInversion";
      /** Omitted selects production continuation. Zero uses one submission. */
      sphereInversionTransportChunkPaths?: number;
      /** Diagnostic guard-equivalence control; production leaves it absent. */
      transportMaxPaths?: number;
      /** The pending chain's replay log OFF (`surface-de-gpu.ts`'s
       * `transportLog`): pass k+1 re-marches pass k's queries and a
       * pending ray's next real pass queues FIFO. The log's A/B arm —
       * the byte-identity legs run both ways; no pixel moves. Absent
       * (on) is the production path. */
      transportLogOff?: boolean;
    } = {},
  ): Promise<SurfaceComputeRenderer> {
    if (!SurfaceComputeRenderer.supported()) {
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
        ...(opts.materials?.optics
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
    try {
      const renderer = await SurfaceComputeRenderer.buildOnDevice(
        device,
        target,
        colors,
        trapIndices,
        opts.shadeDeWidth,
        adapterStatus,
        opts.materials ?? null,
        opts.lighting ?? false,
        opts.opticsBackend,
        opts.transportMaxPaths,
        opts.sphereInversionTransportChunkPaths ??
          surfaceComputePins().siTransportChunk ??
          undefined,
        surfaceComputePins().siExactNormal,
        opts.transportLogOff === true || surfaceComputePins().siTransportLogOff,
      );
      return renderer;
    } catch (e) {
      // Partial resources die with the device — never leak a live
      // GPUDevice from a failed create (flame-gpu-backend's discipline).
      device.destroy();
      throw e;
    }
  }

  private static async buildOnDevice(
    device: GPUDevice,
    target: SurfaceComputeAnyTarget,
    colors: Vec3[],
    trapIndices: number[],
    shadeDeWidth: number | undefined,
    adapterStatus: { label: string | undefined; software: boolean },
    materials: SurfaceMaterialSlots | null,
    lighting = false,
    opticsBackend?: "sphereInversion",
    transportMaxPaths?: number,
    sphereInversionTransportChunkPaths?: number,
    sphereInversionExactNormal = false,
    transportLogOff = false,
  ): Promise<SurfaceComputeRenderer> {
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
      shadeMapsData,
      opticsMapsData,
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
            .map(
              (m) => `${String(m.lineNum)}:${String(m.linePos)}: ${m.message}`,
            )
            .join("\n")}`,
        );
      }
      return module;
    };

    const layoutGates: SurfaceComputeLayoutGates = {
      mesh: targetHasMesh,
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

    const paramsBuf = device.createBuffer({
      // Hybrid schedules append their live depth/map-range/bound block after
      // the legacy variant regions. Use the matching host allocation for
      // every balloon/plane/condensation combination; schedule-off sizes stay
      // exactly on the frozen ABI above.
      size: paramsBufferSize,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    const shadeBuf = device.createBuffer({
      // The size is the session plan's (surfaceComputeSessionPlan):
      // the per-gate top every frame's shade spec packs into.
      size: shadeBufferSize,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    const mapsBuf = device.createBuffer({
      size: mapsData.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(mapsBuf, 0, mapsData);
    const shadeMapsBuf = device.createBuffer({
      size: shadeMapsData.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(shadeMapsBuf, 0, shadeMapsData);
    const opticsMapsBuf = opticsMapsData
      ? device.createBuffer({
          size: opticsMapsData.byteLength,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        })
      : null;
    if (opticsMapsBuf && opticsMapsData) {
      device.queue.writeBuffer(opticsMapsBuf, 0, opticsMapsData);
    }
    const lutTex = device.createTexture({
      size: { width: 256, height: 1 },
      format: "rgba8unorm",
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    device.queue.writeTexture(
      { texture: lutTex },
      WHITE_LUT,
      { bytesPerRow: 256 * 4 },
      { width: 256, height: 1 },
    );
    const balloonLutTex = targetHasBalloon
      ? device.createTexture({
          size: { width: 256, height: 1 },
          format: "rgba8unorm",
          usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
        })
      : null;
    if (balloonLutTex) {
      device.queue.writeTexture(
        { texture: balloonLutTex },
        WHITE_LUT,
        { bytesPerRow: 256 * 4 },
        { width: 256, height: 1 },
      );
    }
    const meshAtlas = targetHasMesh ? activeMeshSdfAtlas(targetMeshIds) : null;
    const meshSdfTex = meshAtlas ? meshSdfTexture(device, meshAtlas) : null;
    const lutSamp = device.createSampler({
      magFilter: "linear",
      minFilter: "linear",
      addressModeU: "clamp-to-edge",
      addressModeV: "clamp-to-edge",
    });
    const lightingBackgroundTex = lighting
      ? device.createTexture({
          size: { width: 1, height: 1 },
          format: "rgba8unorm",
          usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
        })
      : null;
    if (lightingBackgroundTex) {
      device.queue.writeTexture(
        { texture: lightingBackgroundTex },
        new Uint8Array([0, 0, 0, 255]),
        { bytesPerRow: 4 },
        { width: 1, height: 1 },
      );
    }

    const seedBuf = device.createBuffer({
      size: SURFACE_GPU_SEED_PARAMS_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });

    // The GPU-side pass-duration instrument, when the device exposes the
    // feature create() requested. Guarded through the same error scopes as
    // every other resource, so a createQuerySet failure surfaces as the
    // honest "resource creation failed" and the caller falls back to the
    // WebGL tracer — an instrument that cannot be created is a refusal,
    // never a silently degraded session. The fake-device seam in the
    // tests predates the feature check, so `features` is read defensively
    // rather than assumed.
    let timestamps: SurfaceComputeTimestampInstrument | null = null;
    if (
      (device as { features?: GPUSupportedFeatures }).features?.has(
        "timestamp-query",
      ) === true
    ) {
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
      timestamps = { querySet, resolveBuf, readBuf };
    }

    const validation = await device.popErrorScope();
    const oom = await device.popErrorScope();
    const scopeError = validation ?? oom;
    if (scopeError) {
      throw new Error(
        `Surface compute: resource creation failed: ${scopeError.message}`,
      );
    }

    return new SurfaceComputeRenderer({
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
      opticsMapsBuf,
      seedPipeline,
      seedLayout,
      seedBuf,
      paramsBuf,
      shadeBuf,
      mapsBuf,
      mapsData,
      mapsKey: surfaceComputeMapsKey(plan),
      realLightSource: plan.realLightSource,
      shadeMapsBuf,
      lutTex,
      balloonLutTex,
      meshSdfTex,
      lightingBackgroundTex,
      lighting,
      lutSamp,
      timestamps,
      adapterLabel: adapterStatus.label,
      software: adapterStatus.software,
    });
  }

  /** Latched true by `device.lost` (or {@link destroy}); every later
   * {@link renderFrame} resolves null. */
  get lost(): boolean {
    return this.isLost;
  }

  /**
   * The largest raster this device can trace as ONE frame, in rays —
   * {@link surfaceComputeMaxFrameRays} of its real limits. Callers that
   * own the raster read it: captures TILE against it
   * ({@link surfaceComputeTileRows}), the live pane FITS to it
   * ({@link fitSurfaceComputeRaster}). A frame past it throws
   * {@link SurfaceComputeFrameSizeError} rather than reaching the
   * kernels.
   */
  get maxFrameRays(): number {
    return surfaceComputeMaxFrameRays(this.device.limits);
  }

  /** Fired once when the device is lost OUTSIDE {@link destroy} — the
   * session's cue to re-enter via the WebGL path. */
  get onLost(): (() => void) | null {
    return this.onLostCb;
  }

  /**
   * An ACCESSOR rather than a plain field because the loss can PRECEDE the
   * assignment: `create()` spends seconds in pipeline compiles (Mesa's own
   * worst case, and exactly when a flaky driver dies), so `device.lost` can
   * already be resolved when the constructor registers its handler — which
   * then runs with no callback to call, and main.ts, whose only reader of
   * this state is `onLost` itself, would never hear about it (a silently
   * dead renderer whose every {@link renderFrame} resolves null: a
   * permanently blank pane, no toast, no WebGL fallback). So a pending loss
   * is DELIVERED here instead. Exactly once across both paths, so
   * re-assigning a callback afterwards is not a second toast-and-re-enter.
   */
  set onLost(cb: (() => void) | null) {
    this.onLostCb = cb;
    if (cb === null || !this.isLost || this.destroyed || this.lossDelivered)
      return;
    this.lossDelivered = true;
    // Never from inside the assignment itself: the handler RE-ENTERS the
    // surface session, and its assigning caller is mid-setup (it marks
    // the session's first frame several statements below this line — on the
    // re-entered WebGL session, which has not drawn anything yet). A
    // microtask is also how the ordinary path arrives, so a delivered loss
    // and a live one look the same from outside.
    queueMicrotask(() => {
      if (this.destroyed) return;
      this.onLostCb?.();
    });
  }

  private onLostCb: (() => void) | null = null;
  /** True once a device loss has been handed to a callback — by the
   * constructor's `device.lost` handler or by the setter above, whichever
   * saw one first. Not "the device was lost" ({@link isLost} is that): a
   * loss observed with no callback registered is still UNDELIVERED, and the
   * next assignment owes it. */
  private lossDelivered = false;

  private isLost = false;
  /** True once {@link destroy} has been called. This is the cancellation
   * signal every in-flight await checks — it means "teardown requested",
   * NOT "device gone": with a frame still parked on live submitted GPU
   * work, the real `device.destroy()` is deferred until
   * {@link framesInFlight} drains to zero. See {@link deviceDestroyed}
   * for
   * the device's actual state. */
  private destroyed = false;
  /** True once `device.destroy()` has actually run. Both {@link destroy}
   * (nothing was in flight) and {@link releaseFrame} (the last in-flight
   * frame just unwound) can reach the real teardown, and since `destroyed`
   * alone no longer tells the two apart, this is the guard that keeps
   * either path from calling `device.destroy()` a second time. */
  private deviceDestroyed = false;
  private frameToken = 0;
  /** Monotonic across frames and AA samples; never reused for a new batch. */
  private transportGeneration = 0;
  /** The speculative replay passes' PREDICTION (the pool's doc): the last
   * completed transport pool's raster and, per pixel that went pending, the
   * deepest replay pass it reached. */
  private transportPendingPrediction: TransportPrediction | null = null;
  /** The session's own fence round-trip in ms, measured once by the first
   * frame's calibration probes and subtracted from every later dispatch
   * before a sizing model sees it — {@link surfaceComputeDispatchWorkMs}
   * for what that buys and why it is measured per SESSION rather than
   * assumed per browser. `null` means "not calibrated yet", which is a
   * zero subtraction. On the pass-duration instrument's GPU currency
   * ({@link SURFACE_COMPUTE_TS_FENCE_COST_MS}) the sizers do not read
   * fence-subtracted wall, but the calibration still runs: the fallback
   * groups (slot exhaustion under a group pin, a broken instrument) need
   * it, and `scripts/surface-fence-cost.verify.mjs` reads the calibrated
   * figure as its regression signal in both currencies. It is also the
   * instrument's ENGAGEMENT gate — a fence expensive enough that the
   * resolve's own submission+map would cost a second poll keeps the wall
   * currency. */
  private fenceMs: number | null = null;
  /** That gate's verdict, from the calibration on. */
  private readsClock = false;
  /** The GPU-side pass-duration instrument when the device exposes the
   * feature (see {@link SurfaceComputeTimestampInstrument}); null sizes
   * everything from the fence-subtracted wall share exactly as shipped. */
  private readonly timestamps: SurfaceComputeTimestampInstrument | null;
  /** Latched by one failed timestamp readback: the instrument stops
   * answering for the rest of the session and every group reverts to the
   * wall currency, rather than paying a failed map per group. */
  private tsBroken = false;
  /** Frames between their {@link renderFrame} call and their final
   * unwind. A frame parks on LIVE submitted GPU work (`mapAsync` over a
   * submitted `copyBufferToBuffer`, `onSubmittedWorkDone` over a
   * submitted dispatch), and destroying the device out from under one of
   * those takes the whole browser process down on Firefox — so
   * {@link destroy} hands the real teardown to whichever frame unwinds
   * last instead of running
   * it out from under a live await. */
  private framesInFlight = 0;
  /** Serializes frames: they share buffers and staging maps, so two pass
   * loops must never interleave. */
  private chain: Promise<unknown> = Promise.resolve();
  private frame: FrameBuffers | null = null;
  /** {@link runFrame}'s identity active list, contents pass-invariant, so
   * it is cached at exact size and refilled only when the raster changes.
   * Nothing writes into it once built: the pass loop reads `active` and
   * rebinds its local at each sweep's rebuild. (The ray STATES are seeded on
   * the device instead — {@link SurfaceComputeRendererInit.seedPipeline}.) */
  private activeSeed: Uint32Array<ArrayBuffer> | null = null;
  /** {@link runSamples}' supersampling accumulators, zero-filled per job —
   * the sibling of scene.ts's `beginSurfaceSamples` reuse. */
  private sampleAccum: Float32Array | null = null;
  private sampleLayerAccum: Float32Array | null = null;
  private sampleCoc: Uint8Array | null = null;
  private uploadedLutVersion: number | null = null;
  private uploadedBalloonLutVersion: number | null = null;
  private readonly device: GPUDevice;
  /** The system's target — replaced in place only by {@link setSystem},
   * whose admission keeps every pipeline and buffer below valid for it. */
  private target: SurfaceComputeAnyTarget;
  /** See {@link targetRevision}. */
  private targetRevisionValue = ++lastSurfaceComputeTargetRevision;
  /** See {@link SurfaceComputeRendererInit.settings}. */
  private readonly sessionSettings: SurfaceComputeSessionSettings | null;
  /** The live system's shape: the create's, then each accepted
   * {@link setSystem}'s, whose map buffers may be sized anew. */
  private sessionShape: SurfaceComputeSessionShape | null;
  private readonly marchPipeline: GPUComputePipeline;
  private readonly marchLayout: GPUBindGroupLayout;
  private readonly shadePipeline: GPUComputePipeline;
  private readonly shadeLayout: GPUBindGroupLayout;
  /** ifs4 only: the slab-free kernel pair every sliceHalfW=0 frame rides
   * — null for every other target kind. */
  private readonly marchPipelineNoSlab: GPUComputePipeline | null;
  private readonly shadePipelineNoSlab: GPUComputePipeline | null;
  /** The optical transport pass, under the session's optics gate; null
   * for every classic session. */
  private readonly transportPipeline: GPUComputePipeline | null;
  private readonly transportPipelineNoSlab: GPUComputePipeline | null;
  /** Processed paths per continuation submission (0: uninterrupted), the
   * backend whose continuation it is, and that backend's stack stride. */
  private readonly transportChunkPaths: number;
  /** The adaptive transport schedule is live (the init field's doc). */
  private readonly transportAdaptiveSchedule: boolean;
  /** The pending chain's replay log ON (init.transportLogOn): the pool
   * arms log slots, pins pending chains to their slot, and binds the two
   * log buffers the kernel's generated text expects. */
  private readonly transportLogOn: boolean;
  private readonly transportChunkBackend: "sphereInversion" | null;
  private readonly transportMaxProcessed: number;
  /** The opticsMaps lane buffer; null when no slot resolves optics. Its
   * presence is frozen at create; {@link setSystem} may size it anew. */
  private opticsMapsBuf: GPUBuffer | null;
  /** The session's optics gate — the wire's own state, frozen at create
   * like the materials it derives from. */
  private readonly optics: boolean;
  /** See {@link SurfaceComputeRendererInit.seedPipeline}. */
  private readonly seedPipeline: GPUComputePipeline;
  private readonly seedLayout: GPUBindGroupLayout;
  private readonly seedBuf: GPUBuffer;
  private readonly paramsBuf: GPUBuffer;
  private readonly shadeBuf: GPUBuffer;
  /** The per-system storage buffers, sized to the live system's map count
   * ({@link setSystem} reallocates them when a swap changes it). */
  private mapsBuf: GPUBuffer;
  /** {@link SurfaceComputeRendererInit.mapsData}; follows the target. */
  private mapsData: Float32Array<ArrayBuffer> | null;
  /** Follows the target too. A Timeline leg that only changes the light
   * repeats it at every step, so real light keeps its copy of the shape. */
  private mapsKey: string;
  /** Follows the target, like the maps. */
  private realLightSource: SurfaceComputeSessionPlan["realLightSource"] | null;
  /** Made by the first picture that asks for real light. */
  private realLight: RealLightCompute | null = null;
  /** Real light could not run on this device. The frame that asked for it has
   * no picture; the session should ask again without. */
  onRealLightFailed: (() => void) | null = null;
  /** The frames whose mean draws {@link target}'s faded maps
   * (`surface-opacity.ts`): one state when nothing is faded. A frame with a
   * wall budget is a drag's preview and takes the shorter list. */
  private opacityStates: ReturnType<typeof surfaceComputeOpacityStates>;
  private shadeMapsBuf: GPUBuffer;
  private readonly lutTex: GPUTexture;
  private readonly balloonLutTex: GPUTexture | null;
  private readonly meshSdfTex: GPUTexture | null;
  private lightingBackgroundTex: GPUTexture | null;
  private lightingBackgroundSize: [number, number] = [1, 1];
  private uploadedLightingBackground: TraceBackgroundImage | null = null;
  private readonly lighting: boolean;
  /** The pentagrid floor's session gate (init target's groundPlane): true
   * compiles the shade struct's gated floor tail + the WGSL floor body
   * (the look field's own gate — the pattern VALUE is live per frame, so
   * the flag keys the text, never the pattern), and the shade spec packs
   * the 32-float wire. The march kernel's text stays byte-identical. */
  private readonly floorPattern: boolean;
  private readonly lutSamp: GPUSampler;
  /** See {@link SurfaceComputeRendererInit.adapterLabel}. */
  readonly adapterLabel: string | undefined;
  /** See {@link SurfaceComputeRendererInit.software}. */
  readonly software: boolean;

  /** Public over a NAMED init object rather than private over sixteen
   * positional GPU resources — see {@link SurfaceComputeRendererInit} for
   * why (the flame backend's own constructor shape, and the seam
   * `surface-compute.test.ts` drives the teardown state machine through).
   * Production builds this through {@link create}. */
  constructor(init: SurfaceComputeRendererInit) {
    this.device = init.device;
    this.target = init.target;
    this.sessionSettings = init.settings ?? null;
    this.sessionShape = init.shape ?? null;
    this.marchPipeline = init.marchPipeline;
    this.marchLayout = init.marchLayout;
    this.shadePipeline = init.shadePipeline;
    this.shadeLayout = init.shadeLayout;
    this.marchPipelineNoSlab = init.marchPipelineNoSlab;
    this.shadePipelineNoSlab = init.shadePipelineNoSlab;
    this.transportPipeline = init.transportPipeline;
    this.transportPipelineNoSlab = init.transportPipelineNoSlab;
    this.opticsMapsBuf = init.opticsMapsBuf;
    this.optics = init.transportPipeline !== null;
    const siChunk = this.optics && isSphereInversionTarget(init.target);
    this.transportChunkPaths = siChunk
      ? resolveSphereInversionTransportChunkPaths(
          init.sphereInversionTransportChunkPaths,
        )
      : 0;
    this.transportAdaptiveSchedule =
      siChunk &&
      this.transportChunkPaths > 0 &&
      init.sphereInversionAdaptiveSchedule === true;
    this.transportLogOn =
      siChunk && this.transportChunkPaths > 0 && init.transportLogOn === true;
    this.transportChunkBackend =
      this.transportChunkPaths === 0 ? null : "sphereInversion";
    // The shader uses the same limit for path and interface counts.
    this.transportMaxProcessed =
      init.transportMaxPaths ?? SURFACE_GPU_TRANSPORT_MAX_PROCESSED_PATHS;
    this.seedPipeline = init.seedPipeline;
    this.seedLayout = init.seedLayout;
    this.seedBuf = init.seedBuf;
    this.paramsBuf = init.paramsBuf;
    this.shadeBuf = init.shadeBuf;
    this.mapsBuf = init.mapsBuf;
    this.mapsData = init.mapsData ?? null;
    this.mapsKey = init.mapsKey ?? "";
    this.realLightSource = init.realLightSource ?? null;
    this.opacityStates = surfaceComputeOpacityStates(
      init.target,
      this.mapsData,
    );
    this.shadeMapsBuf = init.shadeMapsBuf;
    this.lutTex = init.lutTex;
    this.balloonLutTex = init.balloonLutTex ?? null;
    this.meshSdfTex = init.meshSdfTex ?? null;
    this.lightingBackgroundTex = init.lightingBackgroundTex ?? null;
    this.lighting = init.lighting ?? false;
    this.floorPattern = init.target.groundPlane === true;
    this.lutSamp = init.lutSamp;
    this.timestamps = init.timestamps ?? null;
    this.adapterLabel = init.adapterLabel;
    this.software = init.software;
    void this.device.lost.then(() => {
      this.isLost = true;
      // No callback yet means UNDELIVERED, not delivered-to-nobody: the
      // setter picks it up (see {@link lossDelivered}).
      if (this.destroyed || this.lossDelivered || this.onLostCb === null)
        return;
      this.lossDelivered = true;
      this.onLostCb();
    });
  }

  /**
   * Trace one frame as bounded compute passes and resolve with its RGBA8
   * pixels — or null when superseded ({@link cancel} or a newer frame),
   * lost, or destroyed. Frames are serialized internally; latest-wins
   * semantics belong to the caller (cancel, then request anew).
   */
  renderFrame(
    spec: SurfaceComputeFrameSpec,
    opts: SurfaceComputeFrameOptions = {},
  ): Promise<SurfaceComputeFrame | null> {
    // A queued frame must retain the rig authored at request time; mutable
    // nested light/medium arrays must not follow a later UI edit. Backdrop
    // images already carry the immutable content/revision contract.
    const snapshot = spec.lighting
      ? {
          ...spec,
          lighting: cloneSurfaceLighting(spec.lighting),
          ...(spec.lightingRuntime
            ? { lightingRuntime: { ...spec.lightingRuntime } }
            : {}),
        }
      : spec;
    return this.queue((token) => this.runLights(token, snapshot, opts));
  }

  /**
   * The place that a pixel of a picture shows, counted from its left and its
   * bottom edge, or null for the backdrop. Also null when superseded, as a
   * frame is, because it waits its turn among them. It is exact in real light,
   * and to 1/127 of the shape's radius in ordinary light.
   */
  placeAt(
    spec: SurfaceComputeFrameSpec,
    pixel: readonly [number, number],
  ): Promise<Vec3 | null> {
    return this.queue((token) => this.findPlace(token, spec, pixel));
  }

  /** Do a piece of work once those asked for before it are done or have
   * stopped. */
  private queue<T>(
    work: (token: number) => Promise<T | null>,
  ): Promise<T | null> {
    const token = ++this.frameToken;
    // Counted from here to the .finally below, whatever the outcome —
    // this is the span destroy() waits out before it is safe to actually
    // tear the device down.
    this.framesInFlight++;
    const run = this.chain
      .then(() =>
        work(token).catch((error: unknown) => {
          // A destroyed/lost device rejects in-flight awaits — that is a
          // cancellation, not a render error. Anything else is logged once
          // and degrades to "no frame"; the session's lost-latch (not this
          // path) owns recovery.
          if (!this.destroyed && !this.isLost) {
            console.error("Surface compute frame failed", error);
          }
          return null;
        }),
      )
      .finally(() => {
        this.releaseFrame();
      });
    this.chain = run;
    return run;
  }

  /** One picture in the light its spec asks for. */
  private async runLights(
    token: number,
    spec: SurfaceComputeFrameSpec,
    opts: SurfaceComputeFrameOptions,
  ): Promise<SurfaceComputeFrame | null> {
    if (!spec.realLight) {
      // Real light was switched off, and what it keeps is of no more use.
      this.realLight?.release();
      return this.runSamples(token, spec, opts);
    }
    try {
      return await (spec.realLight < 1
        ? this.runMixedLight(token, spec, opts)
        : this.runRealLight(token, spec, opts));
    } catch (error) {
      if (this.destroyed || this.isLost) throw error;
      console.error("Real light failed; this session does without.", error);
      this.realLight?.destroy();
      this.realLight = null;
      this.onRealLightFailed?.();
      return null;
    }
  }

  /**
   * The supersampling wrapper: `opts.samples` passes of {@link runFrame}
   * at {@link subPixelSample} offsets, averaged in LINEAR light. At
   * `samples <= 1` it is {@link runFrame} itself, call for call.
   *
   * AVERAGING IS LINEAR, NOT sRGB. Both tracers finish with the
   * `pow(lit, 1/2.2)` encode (surface-material.ts's shade path, mirrored
   * in the WGSL), so the bytes coming back are gamma-encoded; averaging
   * them directly is the classic edge-darkening antialiasing bug. Decode
   * through a 256-entry table (exact, free), accumulate, re-encode once
   * per completed sample.
   *
   * A SUPERSEDED JOB KEEPS WHAT IT FINISHED. `runFrame` resolves null the
   * moment the token moves, so a camera nudge mid-refinement returns the
   * mean of the samples already taken rather than throwing them away —
   * and sample 0 alone is exactly the frame this renderer produced before
   * supersampling, so the caller can never end up with less than it used
   * to get. A TRUNCATED sample (a wall budget cut mid-pass) ends the
   * refinement too: its unresolved pixels still carry the frame seed's
   * uncovered backdrop, so folding it in would dilute the mean with
   * pixels that were never traced.
   *
   * FADED MAPS RIDE THE SAME PASSES (`surface-opacity.ts`). With several
   * opacity states a job is whole ROUNDS, each tracing every state once, and
   * its mean weighs each pass by its state's share. Two rules change. No
   * mean exists until a round is complete, so nothing is presented or
   * returned before the first one. And the first round always runs to its
   * end under a shared wall budget, reporting `truncated` if any of it was
   * cut, because half a round is a picture with the piece wrongly solid or
   * wrongly gone.
   */
  private async runSamples(
    token: number,
    spec: SurfaceComputeFrameSpec,
    opts: SurfaceComputeFrameOptions,
  ): Promise<SurfaceComputeFrame | null> {
    const requested = Math.max(1, Math.floor(opts.samples ?? 1));
    const states = Number.isFinite(opts.budgetMs ?? Infinity)
      ? this.opacityStates.preview
      : this.opacityStates.full;
    const faded = states.length > 1;
    const samples = surfaceOpacityPasses(states.length, requested);
    if (samples === 1) {
      const frame = await this.runFrame(token, spec, opts);
      if (frame && !frame.truncated) opts.onSample?.(frame, 0);
      return frame;
    }
    const rays = spec.width * spec.height;
    const accum =
      this.sampleAccum?.length === rays * 3
        ? this.sampleAccum.fill(0)
        : (this.sampleAccum = new Float32Array(rays * 3));
    const layerAccum =
      this.sampleLayerAccum?.length === rays * 3
        ? this.sampleLayerAccum.fill(0)
        : (this.sampleLayerAccum = new Float32Array(rays * 3));
    const frontmostCoc =
      this.sampleCoc?.length === rays
        ? this.sampleCoc.fill(255)
        : (this.sampleCoc = new Uint8Array(rays).fill(255));
    let taken = 0;
    let out: SurfaceComputeFrame | null = null;
    let wallMs = 0;
    let gpuMs = 0;
    let lightingExhausted = 0;
    let lightingInvalid = 0;
    // ONE hit-shade sizer for the whole job. Every pass here traces the
    // SAME pose at the SAME raster with the SAME DE — only the sub-pixel
    // offset moves — so the cost model pass 0 measured is exactly the
    // model passes 1..N-1 need, and re-deriving it from one workgroup
    // each time costs the job N climbs for one frame's worth of
    // information. This is the only carry that is sound: across frames
    // the pose can jump, and the capacity ladder's first-encounter bound
    // is precisely what a jumped pose needs.
    const jobSizer: ShadeSizerState = {
      cost: initialShadeHitCost(),
      cap: SURFACE_COMPUTE_SHADE_HIT_CAP_START,
    };
    // One pool per sample where the maps change between samples: a deferred
    // sample would finish its glass against another state's scene.
    const joint = faded
      ? undefined
      : this.jointTransportJob(spec, opts, samples);
    const jobStart = performance.now();
    /** The lit job's mean light, rewritten by each completed pass. */
    let meanLight: Float32Array | null = null;
    /** A faded job's first frame, the one hiding the least: the census the
     * job reports. */
    let census: SurfaceComputeSample | null = null;
    let cut = false;
    /** Fold one completed sample into the job; false ends the job. */
    const take = (frame: SurfaceComputeSample, s: number): boolean => {
      const state = states[s % states.length];
      const firstRound = s < states.length;
      if (!frame.truncated) opts.onSample?.(frame, s);
      wallMs += frame.wallMs;
      gpuMs += frame.gpuMs;
      if (s > 0 && frame.truncated && !(faded && firstRound)) return false;
      lightingExhausted += frame.lightingVisibility?.exhausted ?? 0;
      lightingInvalid += frame.lightingVisibility?.invalid ?? 0;
      const px = frame.pixels;
      const layers = frame.layers;
      const light = frame.light;
      for (let i = 0, p = 0, a = 0; i < rays; i++, p += 4, a += 3) {
        accum[a] += state.weight * (light?.[p] ?? SURFACE_BYTE_TO_LIGHT[px[p]]);
        accum[a + 1] +=
          state.weight * (light?.[p + 1] ?? SURFACE_BYTE_TO_LIGHT[px[p + 1]]);
        accum[a + 2] +=
          state.weight * (light?.[p + 2] ?? SURFACE_BYTE_TO_LIGHT[px[p + 2]]);
      }
      foldSurfaceComputeLayerSample(
        layerAccum,
        frontmostCoc,
        layers,
        state.weight,
        state.leads,
      );
      if (faded) {
        census ??= frame;
        cut ||= frame.truncated;
        if ((s + 1) % states.length !== 0) {
          if (firstRound) opts.onHeldProgress?.((s + 1) * rays, samples * rays);
          return true;
        }
      }
      // Passes for an ordinary job, completed rounds for a faded one: what
      // the weights summed so far come to.
      taken++;
      if (s === 0) {
        // Pass 0 IS the pre-supersampling frame — hand it back untouched
        // (its own runFrame already presented its partials), so a job
        // superseded here delivers exactly what this
        // renderer delivered before supersampling existed.
        out = { ...frame, wallMs, gpuMs };
      } else {
        if (light) meanLight = surfaceMeanLight(accum, 1 / taken, meanLight);
        const mean =
          light && opts.lightOnly
            ? NO_PIXELS
            : encodeLinearMean(accum, taken, px);
        const layerMean = encodeSurfaceComputeLayerMean(
          layerAccum,
          taken,
          frontmostCoc,
        );
        out = {
          ...(census ?? frame),
          pixels: mean,
          ...(meanLight ? { light: meanLight } : {}),
          layers: layerMean,
          wallMs,
          gpuMs,
          truncated: cut || frame.truncated,
          ...(faded ? { opacityStates: states.length } : {}),
        };
        // The completed mean is what later samples present; their in-flight
        // prefill remains deliberately uncovered background.
        opts.onProgress?.(
          mean,
          layerMean,
          (s + 1) * rays,
          samples * rays,
          meanLight ?? undefined,
        );
      }
      if (out && this.lighting)
        out.lightingVisibility = {
          exhausted: lightingExhausted,
          invalid: lightingInvalid,
        };
      return !frame.truncated && !cut;
    };
    // A joint job's earlier samples, waiting on the last one's pool.
    const deferred: SurfaceComputeSample[] = [];
    for (let s = 0; s < samples; s++) {
      if (faded) {
        // A job superseded by setSystem must not write its old system's
        // flags over the maps the swap just installed.
        if (token !== this.frameToken || this.isLost || this.destroyed) break;
        this.writeOpacityState(states[s % states.length]);
      }
      const firstRoundLeft = faded ? states.length - s : 0;
      const frame = await this.runFrame(
        token,
        spec,
        {
          ...opts,
          ...(opts.budgetMs !== undefined && firstRoundLeft > 0
            ? {
                budgetMs: Math.max(
                  0,
                  (opts.budgetMs - (performance.now() - jobStart)) /
                    firstRoundLeft,
                ),
              }
            : {}),
          // Sample 0 presents its partials exactly as a single-sample
          // frame does — the image has to develop the way it always has —
          // and its ray tallies are stretched over the whole job so the
          // progress row stays monotone across every sample. Later samples
          // present only their finished mean: a partial pass would repaint
          // aliased pixels over the smoothed ones and read as the render
          // getting worse. (A joint job's pool presents sample 0's arena
          // through its own sink.)
          // A faded job's first round has no picture to develop, so its
          // passes report their coverage alone.
          onProgress: !opts.onProgress
            ? undefined
            : firstRoundLeft > 0
              ? (_pixels, _layers, done, total) => {
                  opts.onHeldProgress?.(s * total + done, total * samples);
                }
              : s === 0
                ? (pixels, layers, done, total, light) => {
                    opts.onProgress?.(
                      pixels,
                      layers,
                      done,
                      total * samples,
                      light,
                    );
                  }
                : undefined,
        },
        // One sample per pixel stays at the centre for every state.
        subPixelSample(requested === 1 ? 0 : s),
        jobSizer,
        s,
        joint,
      );
      if (!frame) break;
      if (frame.deferred) {
        deferred.push(frame);
        continue;
      }
      if (joint) {
        // The pool has finished every sample: read each earlier one's
        // arena and tally, then fold them in order before this one.
        for (let d = 0; d < deferred.length; d++) {
          const filled = await this.readJointSample(
            token,
            deferred[d],
            d,
            joint,
            rays,
          );
          if (!filled) return out;
          if (!take(filled, d)) return out;
        }
      }
      if (!take(frame, s)) break;
    }
    if (
      opts.transportReadback &&
      (token !== this.frameToken || this.isLost || this.destroyed)
    )
      return null;
    return out;
  }

  /** Point the live maps at one opacity state's root visibility. */
  private writeOpacityState(state: SurfaceOpacityState): void {
    const maps = this.mapsData;
    if (maps === null || !isDescentTarget(this.target)) return;
    writeSurfaceGpuRootHidden(
      maps,
      state.hidden,
      this.target.kind === "ifs4" ? 4 : 3,
    );
    this.device.queue.writeBuffer(this.mapsBuf, 0, maps);
  }

  /**
   * The joint pool for this supersampled frame, or undefined for one pool
   * per sample. Joint only where it is a schedule and nothing else: an
   * adaptive sphere-inversion glass session, unlit (the arenas carry RGBA8
   * color), unbudgeted (a budget cut would strand every sample at once,
   * where one sample at a time keeps the finished ones), no diagnostic
   * record readback, and every sample's arena inside
   * {@link SURFACE_COMPUTE_JOINT_ARENA_BYTES}, the device's binding limit
   * and the pool word's ray field.
   */
  private jointTransportJob(
    spec: SurfaceComputeFrameSpec,
    opts: SurfaceComputeFrameOptions,
    samples: number,
  ): JointTransportJob | undefined {
    if (
      !this.transportAdaptiveSchedule ||
      this.lighting ||
      Number.isFinite(opts.budgetMs ?? Infinity) ||
      opts.endTail ||
      opts.transportReadback ||
      surfaceComputeJointArenaBytes(
        spec.width * spec.height,
        samples,
        this.device.limits,
      ) === 0
    )
      return undefined;
    const onProgress = opts.onProgress;
    return {
      slots: samples,
      jitters: Array.from({ length: samples }, (_, s) => subPixelSample(s)),
      words: [],
      tallies: Array.from({ length: samples }, () => ({
        resolved: 0,
        unresolved: 0,
        invalid: 0,
        passes: 0,
        failures: new Map<string, number>(),
      })),
      ...(onProgress ? { onProgress } : {}),
    };
  }

  /** A joint frame's earlier sample, completed from its arena and its
   * tally once the last sample's pool has run; null when superseded. */
  private async readJointSample(
    token: number,
    frame: SurfaceComputeSample,
    sample: number,
    joint: JointTransportJob,
    rays: number,
  ): Promise<SurfaceComputeSample | null> {
    const buffers = this.frame;
    if (!buffers || buffers.sampleSlots < joint.slots)
      throw new Error("Surface compute: joint arenas were released mid-job");
    const [pixelBytes, layerBytes] = await this.readbackFrame(
      buffers.color,
      buffers.stagingColor,
      buffers.layer,
      buffers.stagingLayer,
      rays * 4,
      rays * 4,
      sample * buffers.sampleStride,
    );
    if (token !== this.frameToken || this.isLost || this.destroyed) return null;
    const tally = joint.tallies[sample];
    const { deferred: _deferred, ...rest } = frame;
    return {
      ...rest,
      pixels: new Uint8Array(pixelBytes),
      layers: new Uint8Array(layerBytes),
      transport: {
        ...(frame.transport ?? { batchMs: [] }),
        resolved: tally.resolved,
        unresolved: tally.unresolved,
        invalid: tally.invalid,
        passes: tally.passes,
      },
    };
  }

  /** Supersede any in-flight and queued frames — they resolve null at
   * their next await. */
  cancel(): void {
    this.frameToken++;
  }

  /** Update the one live field of an existing lattice target. Pipelines and
   * buffer sizes are unchanged because kind and clip stay frozen; the next
   * frame's params pack reads the new canonical `h`. Cancel first so an
   * in-flight multi-pass frame cannot mix two cell sizes. */
  setLatticeScale(cellScale: number): void {
    const current = this.target.tiling;
    if (!current || !isResolvedLatticeTiling(current)) return;
    const next = resolveTiling(
      {
        kind: "lattice",
        cellScale,
        ...(current.clip ? { clip: current.clip } : {}),
      },
      current.radius,
      latticePresentationPolicyOf(current.presentation),
    );
    if (!next || !isResolvedLatticeTiling(next)) {
      throw new Error("Surface compute: failed to resolve live lattice scale");
    }
    if (next.h === current.h) return;
    this.cancel();
    this.target.tiling = next;
    this.targetRevisionValue = ++lastSurfaceComputeTargetRevision;
  }

  /**
   * Which geometry the session traces. Fresh for every session, and bumped
   * by each in-place change to the target: an accepted {@link setSystem}, or
   * a {@link setLatticeScale} that moves `h`. A refused swap keeps it. The
   * frame spec carries none of that state, so the offline-export force-frame
   * memo (`surface-force-frame-key.ts`) keys this number. Without it, a swap
   * under a parked camera would re-present the previous system's frame.
   */
  get targetRevision(): number {
    return this.targetRevisionValue;
  }

  /**
   * Whether {@link setSystem} would accept `system`: null when it would,
   * else the refusal's reason. Plans the system under this session's own
   * settings and compares the shapes, touching no device state — the exact
   * predicate the swap applies, so a caller can pre-flight a morph path
   * against it.
   */
  systemMismatch(system: SurfaceComputeSessionSystem): string | null {
    const planned = this.planSystem(system);
    return planned.ok ? null : planned.reason;
  }

  /**
   * Retarget the LIVE session at `system` without a new device or
   * pipeline: the continuous-motion block's in-place morph. Admitted only
   * for a route kind in {@link SURFACE_COMPUTE_SWAP_KINDS} whose
   * {@link SurfaceComputeSessionShape} the session can take
   * ({@link surfaceComputeSessionShapeMismatch}): the same kernel text and
   * uniform sizes. Cancels any in-flight or queued frame first (they
   * resolve null, so no frame presents a mix of two systems), then rewrites
   * the per-system storage buffers create() filled (maps, shadeMaps,
   * opticsMaps), reallocating each whose size the map count changed
   * ({@link resizeSystemBuffers}); the params and shade uniforms are packed
   * from the live target every frame already. The frame loop's own state —
   * fence calibration, cost models, LUT uploads — survives: none of it
   * describes the system, and a morph's cost moves smoothly. Returns null
   * when the swap happened (bumping {@link targetRevision}), or the
   * refusal's reason with the session untouched; the caller then re-enters
   * the session classically.
   */
  setSystem(system: SurfaceComputeSessionSystem): string | null {
    const planned = this.planSystem(system);
    if (!planned.ok) return planned.reason;
    const { plan } = planned;
    this.cancel();
    this.resizeSystemBuffers(plan);
    const queue = this.device.queue;
    queue.writeBuffer(this.mapsBuf, 0, plan.mapsData);
    queue.writeBuffer(this.shadeMapsBuf, 0, plan.shadeMapsData);
    if (this.opticsMapsBuf !== null && plan.opticsMapsData !== null) {
      queue.writeBuffer(this.opticsMapsBuf, 0, plan.opticsMapsData);
    }
    this.target = system.target;
    this.mapsData = plan.mapsData;
    this.mapsKey = surfaceComputeMapsKey(plan);
    this.realLightSource = plan.realLightSource;
    this.opacityStates = surfaceComputeOpacityStates(
      system.target,
      plan.mapsData,
    );
    this.targetRevisionValue = ++lastSurfaceComputeTargetRevision;
    // The speculative replay's prediction describes the old geometry's
    // pending pixels: stale, it would only cost speculation, but nothing
    // in it carries over to the new system.
    this.transportPendingPrediction = null;
    return null;
  }

  /**
   * Reallocate each per-system storage buffer `plan` sizes differently from
   * the live one, at EXACTLY the plan's size, as create() sizes them: the
   * opticsMaps kernels find their jitter table at the buffer's
   * `arrayLength`, so a buffer larger than its data would be misread. The
   * replaced buffers are destroyed (WebGPU keeps one alive for work already
   * submitted), and every bind group over the frame's buffers is rebuilt in
   * place, the lighting background's resize stance: a frame span already
   * holding the object reads the new groups.
   */
  private resizeSystemBuffers(plan: SurfaceComputeSessionPlan): void {
    const shape = surfaceComputeSessionShape(plan);
    const live = this.sessionShape;
    this.sessionShape = shape;
    if (live === null) return;
    const storage = (size: number): GPUBuffer =>
      this.device.createBuffer({
        size,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
    let rebound = false;
    if (shape.mapsBytes !== live.mapsBytes) {
      this.mapsBuf.destroy();
      this.mapsBuf = storage(shape.mapsBytes);
      rebound = true;
    }
    if (shape.shadeMapsBytes !== live.shadeMapsBytes) {
      this.shadeMapsBuf.destroy();
      this.shadeMapsBuf = storage(shape.shadeMapsBytes);
      rebound = true;
    }
    if (
      this.opticsMapsBuf !== null &&
      shape.opticsMapsBytes !== null &&
      shape.opticsMapsBytes !== live.opticsMapsBytes
    ) {
      this.opticsMapsBuf.destroy();
      this.opticsMapsBuf = storage(shape.opticsMapsBytes);
      rebound = true;
    }
    if (rebound && this.frame) {
      Object.assign(this.frame, this.frameBindGroups(this.frame));
    }
  }

  private planSystem(system: SurfaceComputeSessionSystem) {
    return planSurfaceComputeSwap(
      {
        gone: this.destroyed || this.isLost,
        settings: this.sessionSettings,
        shape: this.sessionShape,
      },
      system,
      this.device.limits,
    );
  }

  /** Cancel, then tear the device down — immediately if nothing is in
   * flight, or deferred to {@link releaseFrame} if a frame is still
   * parked on live submitted GPU work. Destroying the device under a
   * pending `mapAsync`/`onSubmittedWorkDone` takes the whole browser
   * process down on Firefox, so this hands the real `device.destroy()`
   * call to whichever frame unwinds last rather than running it out from
   * under one; the token bump below already guarantees no NEW work gets
   * submitted meanwhile, so the only cost of waiting is one device
   * outliving its session by the length of one in-flight frame. Safe to
   * call twice — the early return below means a second call during that
   * deferred window is a no-op and will NOT retry the teardown, which is
   * fine only because the FIRST call already committed it to
   * {@link releaseFrame}. `onLost` does not fire for a deliberate
   * destroy. */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.frameToken++;
    if (this.framesInFlight > 0) return;
    this.destroyDevice();
  }

  /** One frame's counted span ({@link renderFrame}) has fully unwound.
   * Releases its claim on the device and, if {@link destroy} came in while
   * it — or a sibling queued behind it on {@link chain} — was still live,
   * this is the last one out and owes the deferred teardown. */
  private releaseFrame(): void {
    this.framesInFlight--;
    if (this.framesInFlight === 0 && this.destroyed) this.destroyDevice();
  }

  /** The actual `GPUDevice.destroy()` call, behind the one-shot
   * {@link deviceDestroyed} guard: reachable from both {@link destroy}
   * (idle — nothing was in flight) and {@link releaseFrame} (busy —
   * something was, and just finished), and since `destroyed` alone no
   * longer distinguishes those two calls from the outside, the guard is
   * what keeps them from ever destroying the
   * device twice. */
  private destroyDevice(): void {
    if (this.deviceDestroyed) return;
    this.deviceDestroyed = true;
    this.realLight?.destroy();
    this.device.destroy();
  }

  /**
   * {@link ensureFrameBuffers} with the device's own verdict attached. A
   * frame's eight per-ray buffers are the only allocation that scales with
   * the caller's raster, and WebGPU reports both ways it can fail WITHOUT
   * throwing: an over-limit size is a validation error returning an
   * invalid buffer, an exhausted allocator an out-of-memory one. Either
   * way the first REJECTION comes from a staging `mapAsync` several
   * awaits later ("Invalid buffer" — the field report), so the size that
   * caused it is checked up front and the scopes convert what is left
   * into an error that names it.
   *
   * Only the allocating call pays for this: a reused frame (every frame
   * at a steady raster) returns before the scopes are pushed, so the
   * `popErrorScope` round-trip never lands in the per-frame path.
   */
  private async allocateFrameBuffers(
    rays: number,
    sampleSlots = 1,
  ): Promise<FrameBuffers> {
    if (
      this.frame &&
      this.frame.rays >= rays &&
      this.frame.sampleSlots >= sampleSlots
    )
      return this.frame;
    const refusal = surfaceComputeFrameSizeRefusal(rays, this.device.limits);
    if (refusal !== null) throw new SurfaceComputeFrameSizeError(refusal);
    this.device.pushErrorScope("validation");
    this.device.pushErrorScope("out-of-memory");
    const buffers = this.ensureFrameBuffers(rays, sampleSlots);
    const oom = await this.device.popErrorScope();
    const validation = await this.device.popErrorScope();
    const error = oom ?? validation;
    if (error) {
      // The buffers behind an error scope are invalid but still cached,
      // and a later (smaller) frame would happily reuse them — drop them
      // so the next raster allocates fresh.
      this.releaseFrameBuffers();
      throw new SurfaceComputeFrameSizeError(
        surfaceComputeAllocationFailure(rays, this.lighting, error.message),
      );
    }
    return buffers;
  }

  private releaseFrameBuffers(): void {
    if (!this.frame) return;
    for (const b of [
      this.frame.states,
      this.frame.active,
      this.frame.color,
      this.frame.layer,
      this.frame.status,
      this.frame.stagingStatus,
      this.frame.stagingColor,
      this.frame.stagingLayer,
      this.frame.transportState,
      this.frame.transportStatus,
      this.frame.stagingTransportStatus,
      this.frame.transportWork,
      this.frame.stagingTransportRunning,
      this.frame.transportLogIndex,
      this.frame.transportLogData,
    ]) {
      b?.destroy();
    }
    this.frame = null;
  }

  private ensureFrameBuffers(rays: number, sampleSlots = 1): FrameBuffers {
    if (
      this.frame &&
      this.frame.rays >= rays &&
      this.frame.sampleSlots >= sampleSlots
    )
      return this.frame;
    this.releaseFrameBuffers();
    const layout = surfaceComputeFrameLayout(rays, sampleSlots, {
      lighting: this.lighting,
      optics: this.optics,
      chunkPaths: this.transportChunkPaths,
      adaptiveSchedule: this.transportAdaptiveSchedule,
      transportLog: this.transportLogOn,
    });
    const buffers: Partial<Record<SurfaceComputeFrameBufferName, GPUBuffer>> =
      {};
    for (const [name, spec] of layout.buffers) {
      buffers[name] = this.device.createBuffer(spec);
    }
    const frame: FrameBufferSet = {
      rays,
      sampleSlots,
      sampleStride: layout.sampleStride,
      ...(buffers as Pick<FrameBufferSet, SurfaceComputeFrameBufferName>),
    };
    this.frame = { ...frame, ...this.frameBindGroups(frame) };
    return this.frame;
  }

  /** Every bind group over a frame's buffers. One sample slot binds the
   * whole buffers, the pre-joint groups exactly. A joint frame binds each
   * sample's arena sub-range for its march, shade and seed (sample 0's as
   * the frame's own groups, so every single-sample path is unchanged) and
   * the WHOLE arenas for the joint pool's transport. */
  private frameBindGroups(frame: FrameBufferSet): FrameBindGroups {
    const groupsFor = (range?: ArenaRange): SampleBindGroups => ({
      marchBindGroup: this.device.createBindGroup({
        layout: this.marchLayout,
        entries: [
          { binding: 0, resource: { buffer: this.paramsBuf } },
          { binding: 1, resource: { buffer: this.mapsBuf } },
          { binding: 2, resource: { buffer: frame.active } },
          {
            binding: 3,
            resource: arenaResource(
              frame.states,
              SURFACE_COMPUTE_RAY_STATE_BYTES,
              range,
            ),
          },
          { binding: 4, resource: { buffer: this.shadeBuf } },
          { binding: 5, resource: { buffer: frame.status } },
          ...(this.meshSdfTex
            ? [
                {
                  binding: 11,
                  resource: this.meshSdfTex.createView({ dimension: "3d" }),
                },
              ]
            : []),
        ],
      }),
      shadeBindGroup: this.createShadeBindGroup(frame, range),
      // After the march and shade groups, so their creation order is
      // unchanged.
      seedBindGroup: this.createSeedBindGroup(frame, range),
    });
    if (frame.sampleSlots <= 1) return { ...groupsFor(), sampleGroups: [] };
    const sampleGroups: SampleBindGroups[] = [];
    for (let s = 0; s < frame.sampleSlots; s++)
      sampleGroups.push(
        groupsFor({ offset: s * frame.sampleStride, size: frame.sampleStride }),
      );
    return {
      ...sampleGroups[0],
      sampleGroups,
      jointShadeBindGroup: this.createShadeBindGroup(frame),
    };
  }

  private createShadeBindGroup(
    frame: FrameBufferSet,
    range?: ArenaRange,
  ): GPUBindGroup {
    const {
      active,
      states,
      color,
      layer,
      transportState,
      transportStatus,
      transportWork,
    } = frame;
    const colorStride = this.lighting ? 16 : 4;
    const siWork =
      this.transportChunkBackend === "sphereInversion"
        ? transportWork
        : undefined;
    return this.device.createBindGroup({
      layout: this.shadeLayout,
      entries: [
        { binding: 0, resource: { buffer: this.paramsBuf } },
        {
          binding: 1,
          resource: { buffer: this.mapsBuf },
        },
        { binding: 2, resource: { buffer: active } },
        {
          binding: 3,
          resource: arenaResource(
            states,
            SURFACE_COMPUTE_RAY_STATE_BYTES,
            range,
          ),
        },
        { binding: 4, resource: { buffer: this.shadeBuf } },
        { binding: 5, resource: { buffer: this.shadeMapsBuf } },
        { binding: 6, resource: arenaResource(color, colorStride, range) },
        { binding: 7, resource: this.lutTex.createView() },
        { binding: 8, resource: this.lutSamp },
        { binding: 9, resource: arenaResource(layer, 4, range) },
        ...(this.lightingBackgroundTex
          ? [{ binding: 12, resource: this.lightingBackgroundTex.createView() }]
          : []),
        ...(this.balloonLutTex
          ? [
              {
                binding: 10,
                resource: this.balloonLutTex.createView(),
              },
            ]
          : []),
        ...(this.meshSdfTex
          ? [
              {
                binding: 11,
                resource: this.meshSdfTex.createView({ dimension: "3d" }),
              },
            ]
          : []),
        ...(transportState && transportStatus && this.opticsMapsBuf
          ? [
              {
                binding: 13,
                resource: { buffer: this.opticsMapsBuf },
              },
              {
                binding: 14,
                resource: arenaResource(
                  transportState,
                  SURFACE_COMPUTE_TRANSPORT_RECORD_BYTES,
                  range,
                ),
              },
              { binding: 15, resource: { buffer: transportStatus } },
              ...(siWork
                ? [{ binding: 16, resource: { buffer: siWork } }]
                : []),
              ...(frame.transportLogIndex && frame.transportLogData
                ? [
                    {
                      binding: 19,
                      resource: { buffer: frame.transportLogIndex },
                    },
                    {
                      binding: 20,
                      resource: { buffer: frame.transportLogData },
                    },
                  ]
                : []),
            ]
          : []),
      ],
    });
  }

  /** Called only inside the serialized frame span, after all earlier GPU
   * work unwound. Replacing a texture rebuilds the two bind groups that bind
   * it — the shade group and the frame seed's. Returns the bytes it staged
   * through `writeTexture` (0 when nothing changed), which count toward the
   * first fence group's staged-bytes bound. */
  private prepareLightingBackground(
    image: TraceBackgroundImage | undefined,
  ): number {
    if (!image || !this.lighting) return 0;
    const previous = this.uploadedLightingBackground;
    if (
      previous &&
      previous.width === image.width &&
      previous.height === image.height &&
      previous.revision === image.revision &&
      previous.rgba === image.rgba
    )
      return 0;
    // Reuse the shared image validator before allocation/upload.
    sampleTraceBackgroundImage(image, 0.5, 0.5);
    if (
      image.width > this.device.limits.maxTextureDimension2D ||
      image.height > this.device.limits.maxTextureDimension2D
    ) {
      throw new SurfaceComputeFrameSizeError(
        "Surface compute: lighting background exceeds the device texture limit",
      );
    }
    if (
      this.lightingBackgroundSize[0] !== image.width ||
      this.lightingBackgroundSize[1] !== image.height
    ) {
      this.lightingBackgroundTex?.destroy();
      this.lightingBackgroundTex = this.device.createTexture({
        size: { width: image.width, height: image.height },
        format: "rgba8unorm",
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
      });
      this.lightingBackgroundSize = [image.width, image.height];
      if (this.frame) {
        // Every group binding the texture, rebuilt over the SAME buffers —
        // the transport bindings and every sample's sub-range included.
        // In place: a frame span already holding this object reads them.
        Object.assign(this.frame, this.frameBindGroups(this.frame));
      }
    }
    if (!this.lightingBackgroundTex)
      throw new Error(
        "Surface compute: lighting background texture is missing",
      );
    this.device.queue.writeTexture(
      { texture: this.lightingBackgroundTex },
      new Uint8Array(image.rgba),
      { bytesPerRow: image.width * 4 },
      { width: image.width, height: image.height },
    );
    this.uploadedLightingBackground = image;
    return image.rgba.byteLength;
  }

  /** The frame seed's bind group, at the shade kernel's binding numbers
   * (`surfaceComputeSeedWgsl`'s doc). It binds the session's own shade
   * uniform, and — lit — the same backdrop texture and sampler the shade
   * group does, so {@link prepareLightingBackground} rebuilds both. */
  private createSeedBindGroup(
    frame: FrameBufferSet,
    range?: ArenaRange,
  ): GPUBindGroup {
    const { states, color, layer, transportState } = frame;
    return this.device.createBindGroup({
      layout: this.seedLayout,
      entries: [
        { binding: 0, resource: { buffer: this.seedBuf } },
        {
          binding: 3,
          resource: arenaResource(
            states,
            SURFACE_COMPUTE_RAY_STATE_BYTES,
            range,
          ),
        },
        { binding: 4, resource: { buffer: this.shadeBuf } },
        {
          binding: 6,
          resource: arenaResource(color, this.lighting ? 16 : 4, range),
        },
        { binding: 9, resource: arenaResource(layer, 4, range) },
        ...(transportState
          ? [
              {
                binding: 14,
                resource: arenaResource(
                  transportState,
                  SURFACE_COMPUTE_TRANSPORT_RECORD_BYTES,
                  range,
                ),
              },
            ]
          : []),
        ...(this.lightingBackgroundTex
          ? [
              { binding: 8, resource: this.lutSamp },
              {
                binding: 12,
                resource: this.lightingBackgroundTex.createView(),
              },
            ]
          : []),
      ],
    });
  }

  /** Copy the immutable reference and its layer sidecar in one submission,
   * then map both staging buffers together. Their row/ray order is identical
   * by construction, so callers always receive an aligned pair. */
  private async readbackFrame(
    color: GPUBuffer,
    stagingColor: GPUBuffer,
    layer: GPUBuffer,
    stagingLayer: GPUBuffer,
    bytes: number,
    colorBytes = bytes,
    /** The first ray read: a joint frame's sample arena offset. */
    fromRay = 0,
  ): Promise<[ArrayBuffer, ArrayBuffer]> {
    const encoder = this.device.createCommandEncoder();
    encoder.copyBufferToBuffer(
      color,
      fromRay * (this.lighting ? 16 : 4),
      stagingColor,
      0,
      colorBytes,
    );
    encoder.copyBufferToBuffer(layer, fromRay * 4, stagingLayer, 0, bytes);
    this.device.queue.submit([encoder.finish()]);
    return Promise.all([
      this.drainStaging(stagingColor, colorBytes),
      this.drainStaging(stagingLayer, bytes),
    ]);
  }

  /** Map, copy out and unmap a staging buffer whose bytes are ALREADY on
   * the queue — the march statuses arrive that way, one copy per slice
   * riding the slice's own submission, and the resolved timestamp pairs
   * the same way, one resolve+copy per group riding
   * {@link resolvePassTimestamps}'s own submission — so the caller pays
   * one `mapAsync` round trip rather than one per piece. `mapAsync` queues
   * behind everything already submitted, which is the same ordering
   * guarantee {@link readbackFrame} leans on. */
  private async drainStaging(
    staging: GPUBuffer,
    bytes: number,
    offset = 0,
  ): Promise<ArrayBuffer> {
    await gpuDone(
      this.device.queue,
      staging.mapAsync(GPUMapMode.READ, offset, bytes),
    );
    // Copy out BEFORE unmap(): unmap() detaches the range getMappedRange()
    // views, and a throw between map and unmap would leave the buffer
    // wedged mapped for every later mapAsync.
    try {
      return staging.getMappedRange(offset, bytes).slice(0);
    } finally {
      staging.unmap();
    }
  }

  /** Resolve one fence group's recorded begin/end pairs — `pairs` passes
   * starting at query slot `tsFrom` — and read them off the MAP_READ
   * staging. The resolve+copy is its OWN submission, submitted here AFTER
   * the group's fence has resolved: MEASURED on Chrome/Dawn (see
   * `submitDispatch`), a resolve riding the pass's own submission zeroes
   * every later pass's readings, while this shape reads every pair. The
   * `mapAsync` is requested right after the resolve submission, so the
   * group pays the fence it already waited on plus one tiny submission;
   * on a polled backend both deliver on the next poll — which is what
   * {@link SURFACE_COMPUTE_TS_FENCE_COST_MS} gates. Returns the passes'
   * device durations in ms, in submission order. */
  private async resolvePassTimestamps(
    tsFrom: number,
    pairs: number,
  ): Promise<number[]> {
    const timestamps = this.timestamps;
    if (timestamps === null || pairs <= 0) return [];
    const bytes = pairs * 2 * 8;
    const encoder = this.device.createCommandEncoder();
    encoder.resolveQuerySet(
      timestamps.querySet,
      tsFrom,
      pairs * 2,
      timestamps.resolveBuf,
      0,
    );
    encoder.copyBufferToBuffer(
      timestamps.resolveBuf,
      0,
      timestamps.readBuf,
      0,
      bytes,
    );
    this.device.queue.submit([encoder.finish()]);
    const raw = new BigUint64Array(
      await this.drainStaging(timestamps.readBuf, bytes),
    );
    return surfaceComputePassDurationsMs(raw, pairs);
  }

  /** One dispatch's share of the params uniform: budgets and the camera. */
  private runParams(
    spec: SurfaceComputeFrameSpec,
    itemCount: number,
    steps: number,
  ): SurfaceGpuRunParams {
    const { width, height } = spec;
    return {
      itemCount,
      stepsThisPass: steps,
      marchSteps: spec.marchSteps,
      maxDepth: spec.maxDepth,
      hitFloor: spec.hitFloor,
      cutoff: 0,
      footprint: 0,
      fogDensity: spec.fogDensity,
      focusDepth: spec.focusDepth,
      pose: {
        ro: spec.camPos,
        right: [1, 0, 0],
        up: [0, 1, 0],
        fwd: spec.camForward,
        tanHalf: 0,
        aspect: width / Math.max(1, height),
        rasterWidth: width,
        rasterHeight: height,
        // The ACCEPTANCE slope: eps = max(pixelEps * t, hitFloorEps) in
        // the kernel's march — native-height derived, tier-independent.
        pixelEps: spec.acceptPixelEps,
      },
    };
  }

  private realLightEngine(): RealLightCompute {
    return (this.realLight ??= new RealLightCompute(this.device, {
      balloon: this.balloonLutTex !== null,
      mesh: this.meshSdfTex !== null,
    }));
  }

  /** Compile real light while the first previews are drawn, so the first
   * finished picture need not wait for it. `thick` is whether the 4D slice
   * has a thickness. */
  prepareRealLight(thick: boolean): void {
    if (this.realLightSource === null || this.isLost || this.destroyed) return;
    this.realLightEngine()
      .prepare(this.realLightSource(thick).code, isForwardTarget(this.target))
      // The picture itself meets the same failure and reports it.
      .catch(() => undefined);
  }

  /** A picture on the way from the ordinary light to real light or back, on a
   * Timeline leg: one in each, mixed as light. */
  private async runMixedLight(
    token: number,
    spec: SurfaceComputeFrameSpec,
    opts: SurfaceComputeFrameOptions,
  ): Promise<SurfaceComputeFrame | null> {
    const { realLight: share = 1, ...ordinary } = spec;
    const { onProgress: _unmixed, onHeldProgress, ...quiet } = opts;
    const rays = spec.width * spec.height;
    const real = await this.runRealLight(
      token,
      // The ordinary light is blurred on the way to the screen, and that blur
      // makes way for the lens as its light does.
      { ...spec, fogDensity: 0, lensBlur: (spec.lensBlur ?? 0) * share },
      {
        ...quiet,
        lightOnly: true,
        onHeldProgress: (done) => onHeldProgress?.(done / 2, rays),
      },
    );
    if (!real?.light) return null;
    // Both have the floor at one height.
    const y = real.realLight?.floorY ?? null;
    if (ordinary.groundPlane && y !== null)
      ordinary.groundPlane = { ...ordinary.groundPlane, y };
    const plain = await this.runSamples(token, ordinary, {
      ...quiet,
      lightOnly: false,
      // As few states of faded maps as a preview has, but all of the picture.
      budgetMs: opts.motion === "live" ? Number.MAX_SAFE_INTEGER : undefined,
      onHeldProgress: (done, total) =>
        onHeldProgress?.((rays * (1 + done / Math.max(1, total))) / 2, rays),
    });
    if (!plain) return null;
    const light = new Float32Array(rays * 4);
    const lit = surfaceLightFloats(real.light);
    const classic = plain.light ? surfaceLightFloats(plain.light) : null;
    for (let i = 0; i < light.length; i++) {
      const own = classic?.[i] ?? SURFACE_BYTE_TO_LIGHT[plain.pixels[i]];
      light[i] = own + (lit[i] - own) * share;
    }
    const layers = new Float32Array(rays * 3);
    const nearest = new Uint8Array(rays).fill(255);
    foldSurfaceComputeLayerSample(layers, nearest, plain.layers, 1 - share);
    foldSurfaceComputeLayerSample(layers, nearest, real.layers, share);
    return {
      ...real,
      pixels: opts.lightOnly ? NO_PIXELS : encodeSurfaceComputeHdr(light),
      light,
      layers: encodeSurfaceComputeLayerMean(layers, 1, nearest),
      wallMs: plain.wallMs + real.wallMs,
      gpuMs: plain.gpuMs + real.gpuMs,
      marchMs: plain.marchMs + real.marchMs,
      shadeMs: plain.shadeMs + real.shadeMs,
      passes: plain.passes + real.passes,
      truncated: plain.truncated,
    };
  }

  /**
   * A picture drawn with real light: {@link runLights}' branch that leaves
   * the classic frame loop out altogether. A finished one has `opts.samples`
   * camera positions; the light paths of a pixel are spread over them, so more
   * of them cost little. One of many (`opts.motion`) reads its light from
   * cells. The light is always linear, and a camera exposure develops it like
   * any lit picture. With `spec.realLight` below 1 it is the real part of a
   * mixed one.
   */
  private async runRealLight(
    token: number,
    spec: SurfaceComputeFrameSpec,
    opts: SurfaceComputeFrameOptions,
  ): Promise<SurfaceComputeFrame | null> {
    const { motion, samples = 1 } = opts;
    const { height, bgOffset: [x, bottom] = [0, 0] } = spec;
    const states =
      motion === "live" ? this.opacityStates.preview : this.opacityStates.full;
    const lens = realLightLensOf(spec);
    const still = realLightStillViews(samples, lens !== null);
    const views = surfaceOpacityPasses(
      states.length,
      motion === "live"
        ? 1
        : motion === "clip"
          ? REAL_LIGHT_CLIP_VIEWS
          : // A lens in exact light: every path from a place of its own on it.
            lens
            ? Math.max(realLightReference(), still)
            : still,
    );
    const full = spec.bgExtent?.[1] ?? height;
    const picture = { height: full, pixelAngle: spec.tracePixelEps };
    const blur = lens && realLightBlur(lens, picture, views / states.length);
    const rows = blur
      ? rowsForBlur(blur, { bottom, height }, full)
      : { bottom, height };
    const wide: SurfaceComputeFrameSpec =
      rows.height === height
        ? spec
        : { ...spec, height: rows.height, bgOffset: [x, rows.bottom] };
    const frame = await this.drawRealLight(token, wide, opts, {
      states,
      views,
      lens,
    });
    if (!frame || wide === spec) return frame;
    const from = spec.width * (bottom - rows.bottom) * 4;
    const to = from + spec.width * height * 4;
    const layers = frame.layers.slice(from, to);
    return {
      ...frame,
      pixels: frame.pixels.slice(from, to),
      light: frame.light?.slice(from, to),
      layers,
      height,
      counts: coveredCounts(layers),
    };
  }

  /** What the engine is told of a frame: the view, and the shape in each state
   * of its faded maps. */
  private realLightScene(
    spec: SurfaceComputeFrameSpec,
    states: readonly SurfaceOpacityState[],
    lens: RealLightLens | null,
  ): {
    view: RealLightView;
    shapeOf: (state: SurfaceOpacityState) => RealLightShape;
  } {
    this.prepareLightingBackground(spec.lightingBackground);
    this.uploadRamps(spec);
    const { target } = this;
    const { width, height, realLight: share = 1 } = spec;
    const thick = (spec.view4?.sliceHalfW ?? 0) > 0;
    const pack = this.paramsPacker(spec);
    const run = this.runParams(spec, 0, 0);
    // The copy is of the shape alone, so its numbers name no camera and no
    // tier: a view that starts to move keeps the finished picture's.
    const copyParams = (cell: number): ArrayBuffer =>
      pack({
        ...run,
        marchSteps: 0,
        maxDepth: realLightCopyDepth(target, spec.maxDepth, cell),
        hitFloor: 0,
        focusDepth: 0,
        pose: {
          ...run.pose!,
          ro: [0, 0, 0],
          fwd: [0, 0, -1],
          aspect: 1,
          rasterWidth: 1,
          rasterHeight: 1,
          pixelEps: 1e-3,
        },
      });
    const params = pack(run);
    // Offset 24, which every core packs from its own idea of the radius.
    const visibleRadius = new Float32Array(params)[6];
    const shade = this.shadeParams(spec, [0.5, 0.5], undefined, undefined);
    const floor = spec.groundPlane;
    const rig = resolveRealLightRig(spec.lightDir, spec.lighting);
    const { code, pieces } = this.realLightSource!(thick);
    const key = [
      this.mapsKey,
      thick,
      ...new Uint32Array(copyParams((2 * visibleRadius) / REAL_LIGHT_CELLS)),
      shade.colorSource,
      shade.colorSpeed,
      shade.balloonPalette,
      spec.balloonTint,
      spec.balloonTintStrength,
      shade.patternCalibration,
      spec.lutVersion,
      spec.balloonLutVersion,
    ].join("|");
    const view: RealLightView = {
      width,
      height,
      imageOffset: spec.bgOffset ?? [0, 0],
      imageExtent: spec.bgExtent ?? [width, height],
      invProjView: spec.invProjView,
      eye: spec.camPos,
      pixelAngle: spec.tracePixelEps,
      rig,
      behind: rig.sky
        ? REAL_LIGHT_BEHIND.sky
        : spec.lightingBackground
          ? REAL_LIGHT_BEHIND.image
          : REAL_LIGHT_BEHIND.gradient,
      floor: floor
        ? {
            fadeStart: floor.fadeStart,
            fadeEnd: floor.fadeEnd,
            center: [floor.ballCenter[0], floor.ballCenter[2]],
            glow: floor.emission ?? 0,
            key: [
              floor.albedo,
              floor.pattern,
              floor.tileScale,
              floor.pentagridWire,
            ].join("|"),
            // The same few shapes, moving or not, or the floor would jump.
            ...(states.length > 1
              ? {
                  shapes: {
                    key: JSON.stringify([key, this.opacityStates.preview]),
                    of: this.opacityStates.preview.map((state) => ({
                      weight: state.weight,
                      choose: () => this.writeOpacityState(state),
                    })),
                  },
                }
              : {}),
            ...(share < 1 ? { rising: { from: floor.y, share } } : {}),
          }
        : null,
      radius: visibleRadius,
      mist: realLightMistDensity(spec.mist, visibleRadius),
      lens,
    };
    const shapeOf = (state: SurfaceOpacityState): RealLightShape => ({
      code,
      maps: this.mapsBuf,
      blocks: packBlocks(isDescentTarget(target) ? blockTree(target.de) : null),
      shadeMaps: this.shadeMapsBuf,
      lut: this.lutTex,
      sampler: this.lutSamp,
      balloonLut: this.balloonLutTex,
      mesh: this.meshSdfTex,
      backdrop: spec.lightingBackground ? this.lightingBackgroundTex : null,
      params,
      copyParams,
      shade: packSurfaceGpuShade(shade),
      radius: visibleRadius,
      leaps: isForwardTarget(target),
      pieces,
      key: `${state.hidden.map(Number).join("")}|${key}`,
      // One session draws one shape, or on a Timeline leg its next step.
      kin: String(thick),
    });
    return { view, shapeOf };
  }

  private async findPlace(
    token: number,
    spec: SurfaceComputeFrameSpec,
    [x, y]: readonly [number, number],
  ): Promise<Vec3 | null> {
    const alive = (): boolean =>
      token === this.frameToken && !this.isLost && !this.destroyed;
    if (!alive()) return null;
    const { width, height } = spec;
    const one: SurfaceComputeFrameSpec = {
      ...spec,
      width: 1,
      height: 1,
      bgOffset: [x, y],
      bgExtent: [width, height],
    };
    if (spec.realLight && this.realLightSource) {
      const states = this.opacityStates.preview;
      const state = states.find(({ leads }) => leads)!;
      if (states.length > 1) this.writeOpacityState(state);
      const { view, shapeOf } = this.realLightScene(one, states, null);
      return this.realLightEngine().look(shapeOf(state), view, alive);
    }
    const params = this.paramsPacker(one)(this.runParams(one, 0, 0));
    const depth = await depthInOrdinaryLight(
      spec.focusDepth,
      new Float32Array(params)[6],
      async (focusDepth) => {
        const looked = { ...one, focusDepth };
        // A capture's picture: the next one on screen takes nothing from it.
        const frame = await this.runSamples(token, looked, { capture: true });
        return frame && frame.layers;
      },
    );
    const at = [(2 * x + 1) / width - 1, (2 * y + 1) / height - 1] as const;
    return depth === null ? null : placeAtDepth(spec, at, depth);
  }

  private async drawRealLight(
    token: number,
    spec: SurfaceComputeFrameSpec,
    opts: SurfaceComputeFrameOptions,
    {
      states,
      views,
      lens,
    }: {
      states: readonly SurfaceOpacityState[];
      views: number;
      lens: RealLightLens | null;
    },
  ): Promise<SurfaceComputeFrame | null> {
    const alive = (): boolean =>
      token === this.frameToken && !this.isLost && !this.destroyed;
    if (this.realLightSource === null || !alive()) return null;
    const start = performance.now();
    const engine = this.realLightEngine();
    const { view, shapeOf } = this.realLightScene(spec, states, lens);
    const { motion } = opts;
    const viewsPerState = views / states.length;
    const exact = realLightReference();
    const { width, height } = spec;
    const rays = width * height;
    /** The mean over the opacity states, or the one state's own light. */
    let light: SurfaceLight | null = null;
    let layers: Uint8Array | null = null;
    let jobs = 0;
    let done = 0;
    const spent: NonNullable<SurfaceComputeFrame["realLight"]> = {
      copyMs: 0,
      viewMs: 0,
      lightMs: 0,
      worstMs: 0,
      worstJob: "",
      fixedMs: 0,
      floorY: null,
    };
    for (let s = 0; s < states.length; s++) {
      const state = states[s];
      if (states.length > 1) this.writeOpacityState(state);
      const shape = shapeOf(state);
      const watch: RealLightWatch = {
        alive,
        onWork: (fraction) => {
          done = ((s + fraction) / states.length) * rays;
          opts.onHeldProgress?.(done, rays);
        },
      };
      const frame =
        motion === "live"
          ? await engine.move(shape, view, watch, {
              index: s,
              count: states.length,
            })
          : motion === "clip"
            ? await engine.film(
                shape,
                view,
                { views: viewsPerState, jitter: subPixelSample },
                alive,
              )
            : await engine.render(
                shape,
                {
                  ...view,
                  views: viewsPerState,
                  jitter: subPixelSample,
                  ...(exact
                    ? { passesPerView: Math.ceil(exact / views), paths: 1 }
                    : realLightPasses(
                        viewsPerState,
                        Math.max(4, REAL_LIGHT_PASSES / states.length),
                        lens !== null,
                      )),
                  exact: exact > 0,
                },
                {
                  ...watch,
                  // One state alone is a picture with a faded map solid or
                  // gone, and a capture shows nothing before its end.
                  ...(opts.onProgress && !opts.capture && states.length === 1
                    ? {
                        onSharp: ({ light, layers }) =>
                          opts.onProgress?.(
                            opts.lightOnly
                              ? NO_PIXELS
                              : encodeSurfaceComputeHdr(light),
                            layers,
                            done,
                            rays,
                            light,
                          ),
                      }
                    : {}),
                },
              );
      if (!frame) return null;
      const { timings } = engine;
      spent.copyMs += timings.copyMs;
      spent.viewMs += timings.viewMs;
      spent.lightMs += timings.lightMs;
      spent.fixedMs += timings.fixedMs;
      spent.floorY ??= frame.floorY;
      if (timings.worstMs > spent.worstMs) {
        spent.worstMs = timings.worstMs;
        spent.worstJob = timings.worstJob;
      }
      for (const job of Object.values(timings.jobs)) jobs += job.count;
      if (states.length === 1) {
        light = frame.light;
      } else {
        const one = surfaceLightFloats(frame.light);
        const mean: SurfaceLight = (light ??= new Float32Array(rays * 4));
        for (let p = 0; p < mean.length; p++) mean[p] += state.weight * one[p];
      }
      if (layers === null) layers = frame.layers;
      else if (state.leads) layers.set(frame.layers);
    }
    if (light === null || layers === null) return null;
    return {
      pixels: opts.lightOnly ? NO_PIXELS : encodeSurfaceComputeHdr(light),
      light,
      layers,
      width,
      height,
      wallMs: performance.now() - start,
      gpuMs: spent.copyMs + spent.viewMs + spent.lightMs,
      marchMs: spent.copyMs + spent.viewMs,
      shadeMs: spent.lightMs,
      realLight: spent,
      passes: jobs,
      truncated: false,
      ...(states.length > 1 ? { opacityStates: states.length } : {}),
      counts: coveredCounts(layers),
      exhaustedIndices: [],
    };
  }

  /** Bring the color ramps up to date. Returns the bytes it staged. */
  private uploadRamps(spec: SurfaceComputeFrameSpec): number {
    let staged = 0;
    if (spec.lutVersion !== this.uploadedLutVersion) {
      this.device.queue.writeTexture(
        { texture: this.lutTex },
        // Re-wrapped: the spec's bytes are scene.ts's live texture data
        // (ArrayBufferLike-typed); 1KB per ramp change.
        spec.lut ? new Uint8Array(spec.lut) : WHITE_LUT,
        { bytesPerRow: 256 * 4 },
        { width: 256, height: 1 },
      );
      this.uploadedLutVersion = spec.lutVersion;
      staged += 256 * 4;
    }
    if (
      this.balloonLutTex &&
      spec.balloonLut &&
      (spec.balloonLutVersion ?? 0) !== this.uploadedBalloonLutVersion
    ) {
      this.device.queue.writeTexture(
        { texture: this.balloonLutTex },
        new Uint8Array(spec.balloonLut),
        { bytesPerRow: 256 * 4 },
        { width: 256, height: 1 },
      );
      this.uploadedBalloonLutVersion = spec.balloonLutVersion ?? 0;
      staged += 256 * 4;
    }
    return staged;
  }

  /** The shade uniform's fields for one frame at one sub-pixel position. */
  private shadeParams(
    spec: SurfaceComputeFrameSpec,
    pixelJitter: [number, number],
    lighting: SurfaceLighting | undefined,
    runtime: SurfaceLightingRuntime | undefined,
  ): SurfaceGpuShadeParams {
    const { width, height } = spec;
    // An absent bgOffset/bgExtent means an ordinary frame — this raster
    // IS the full image (module doc on SurfaceComputeFrameSpec).
    const bgOffset: [number, number] = spec.bgOffset ?? [0, 0];
    const bgExtent: [number, number] = spec.bgExtent ?? [width, height];
    // An absent bgShape means linear, the shape that shipped first.
    const bgShape: BackgroundShapeSpec = spec.bgShape ?? {
      kind: DEFAULT_BACKGROUND_SHAPE,
    };
    const bgCenter: [number, number] =
      bgShape.center ?? DEFAULT_BACKGROUND_SHAPE_CENTER;
    const bgScale: [number, number] = bgShape.scale ?? [1, 1];

    return {
      invProjView: spec.invProjView,
      lightDir: spec.lightDir,
      ambient: spec.ambient,
      lighting,
      lightingRuntime: runtime,
      lightingBackground: this.lighting && !!spec.lightingBackground,
      bgTop: spec.bgTop,
      bgBottom: spec.bgBottom,
      colorSpeed: spec.colorSpeed,
      tracePixelEps: spec.tracePixelEps,
      colorSource: spec.colorSource,
      shadowSteps: spec.shadowSteps,
      aoTaps: spec.aoTaps,
      dither: spec.dither,
      balloonPalette: this.balloonLutTex !== null && !!spec.balloonLut,
      fogTint: spec.fogTint,
      fogTintStrength: spec.fogTintStrength,
      // Ground and balloon kernels are mutually exclusive. Reuse the
      // balloon tint tail for the floor's shading-only appearance so the
      // frozen ShadeParams layout does not grow: (tile, emission, pattern).
      balloonTint: spec.groundPlane
        ? [
            spec.groundPlane.tileScale ?? 0.64,
            spec.groundPlane.emission ?? 0,
            spec.groundPlane.pattern ?? 0,
          ]
        : spec.balloonTint,
      balloonTintStrength: spec.balloonTintStrength,
      // The pattern arm's native-carrier calibration, present exactly
      // when the session compiled the pattern gate — the shade struct's
      // conditional member at 224 (the buffer was sized 240 above).
      patternCalibration:
        spec.materials?.pattern === true
          ? [
              spec.materials.patternCalibration.ringsLow,
              spec.materials.patternCalibration.ringsInvSpan,
              spec.materials.patternCalibration.sheetsLow,
              spec.materials.patternCalibration.sheetsInvSpan,
            ]
          : undefined,
      // The pentagrid floor's wire, present exactly when the session
      // compiled the floor tail (the target's groundPlane gate): the
      // spec's once-per-build packed wire packs verbatim into the tail,
      // so a live pattern/rule/palette/grout edit is a uniform rewrite.
      floorPentagrid:
        this.floorPattern && spec.groundPlane !== undefined
          ? (spec.groundPlane.pentagridWire ??
            new Float32Array(PENTAGRID_UNIFORM_FLOATS))
          : undefined,
      pixelJitter,
      envStrength: spec.envLight,
      bgOffset,
      bgExtent,
      bgCenter,
      bgScale,
      bgShape: backgroundShapeCode(bgShape.kind),
    };
  }

  /** What packs the live target's params uniform, given the frame's own
   * blocks: 4D view, balloon, floor, shape trap. */
  private paramsPacker(
    spec: SurfaceComputeFrameSpec,
  ): (run: SurfaceGpuRunParams) => ArrayBuffer {
    // One packer per frame, kind-routed once: the 4D packer additionally
    // closes over the spec's live view (rotor/slice re-read per frame by
    // scene.ts) — an ifs4 frame without one is a contract bug, thrown
    // loud here rather than defaulted (a 4D frame with no pose has no
    // meaningful default).
    const target = this.target;
    // A plane session's spec must carry the live floor block
    // (view4/balloon's required-throw discipline — the 336-byte kernel
    // struct has no meaningful default); a no-plane session ignores any
    // stray spec.groundPlane — its buffer never grew.
    const groundPlane =
      target.groundPlane === true
        ? (() => {
            const gp = spec.groundPlane;
            if (!gp) {
              throw new Error(
                "Surface compute: a ground-plane frame spec must carry groundPlane",
              );
            }
            return gp;
          })()
        : null;
    // The 4D kinds' live view, read once per frame — an ifs4/escape4
    // frame without one is a contract bug, thrown loud rather than
    // defaulted.
    const view4 = isFourDTarget(target)
      ? (() => {
          const v = spec.view4;
          if (!v) {
            throw new Error(
              `Surface compute: an ${target.kind} frame spec must carry view4`,
            );
          }
          return v;
        })()
      : null;
    // The trap session's live block, resolved once per frame — a
    // trap-kernel frame spec must carry the document block (the trap-grown
    // params struct has no meaningful default; the balloon's required-throw
    // discipline). A trap-free session ignores any stray spec.shapeTrap —
    // its buffer never grew.
    const shapeTrap =
      isForwardTarget(target) && target.shapeTrap !== undefined
        ? (() => {
            const st = spec.shapeTrap;
            if (!st) {
              throw new Error(
                "Surface compute: a shape-trap frame spec must carry shapeTrap",
              );
            }
            return resolveShapeTrap(st);
          })()
        : null;
    return target.kind === "sphereInversion"
      ? (run) =>
          packSphereInversionGpuParams(
            sphereInversionGpuTablesFor(target.de),
            run,
            groundPlane,
          )
      : target.kind === "sphereInversion4"
        ? (run) =>
            packSphereInversion4GpuParams(
              sphereInversionGpuTablesFor(target.de),
              view4!,
              run,
              groundPlane,
            )
        : target.kind === "menger"
          ? // The carve packer's own variant block: the twist rows +
            // levels word, the construction's box ball as both radii.
            (run) => packMengerGpuParams(target.de, run, groundPlane)
          : target.kind === "menger4"
            ? // The carve packer one dimension up, behind the 4D view
              // lift (the rotor transposed exactly packEscape4GpuParams's
              // dance).
              (run) => packMenger4GpuParams(target.de, view4!, run, groundPlane)
            : target.kind === "sphairahedron"
              ? // The fold packer's own variant block: the counts word,
                // the tables riding binding 1.
                (run) => packSphairaGpuParams(target.de, run, groundPlane)
              : target.kind === "sphairahedron4"
                ? // The fold packer one dimension up, behind the 4D view
                  // lift (the rotor transposed exactly
                  // packMenger4GpuParams's dance); the slab throws.
                  (run) =>
                    packSphaira4GpuParams(target.de, view4!, run, groundPlane)
                : target.kind === "escape"
                  ? (run) =>
                      packEscapeGpuParams(
                        target.de,
                        run,
                        groundPlane,
                        shapeTrap,
                        target.tiling ?? null,
                      )
                  : target.kind === "escape4"
                    ? (run) =>
                        packEscape4GpuParams(
                          target.de,
                          view4!,
                          run,
                          groundPlane,
                          shapeTrap,
                          target.tiling ?? null,
                        )
                    : target.kind === "bulb"
                      ? // The escape packer's twin — one asymmetry, and it
                        // is inside packBulbGpuParams: the ORBIT bailout and the
                        // QUERY-space marching ball are different numbers for this
                        // object, so the frozen radii take the latter.
                        (run) =>
                          packBulbGpuParams(
                            target.de,
                            run,
                            groundPlane,
                            shapeTrap,
                            target.tiling ?? null,
                          )
                      : target.kind === "ifs4"
                        ? (() => {
                            // A balloon 4D session's spec must carry the live balloon
                            // block, exactly as a 3D one's does.
                            if (target.balloon === true) {
                              const balloon = spec.balloon;
                              if (!balloon) {
                                throw new Error(
                                  "Surface compute: a balloon frame spec must carry balloon",
                                );
                              }
                              return (run: SurfaceGpuRunParams) =>
                                packSurface4GpuParams(
                                  target.de,
                                  view4!,
                                  run,
                                  balloon,
                                  null,
                                  target.tiling ?? null,
                                );
                            }
                            return (run: SurfaceGpuRunParams) =>
                              packSurface4GpuParams(
                                target.de,
                                view4!,
                                run,
                                null,
                                groundPlane,
                                target.tiling ?? null,
                              );
                          })()
                        : (() => {
                            // A balloon session's spec must carry the live balloon
                            // block (the R slider's per-frame door — view4's
                            // required-throw discipline; the 320-byte kernel struct
                            // has no meaningful default). A no-balloon session ignores
                            // any stray spec.balloon — its buffer is 288 bytes.
                            if (target.balloon === true) {
                              const balloon = spec.balloon;
                              if (!balloon) {
                                throw new Error(
                                  "Surface compute: a balloon frame spec must carry balloon",
                                );
                              }
                              return (run: SurfaceGpuRunParams) =>
                                packSurfaceGpuParams(
                                  target.de,
                                  run,
                                  balloon,
                                  null,
                                  target.tiling ?? null,
                                );
                            }
                            return (run: SurfaceGpuRunParams) =>
                              packSurfaceGpuParams(
                                target.de,
                                run,
                                null,
                                groundPlane,
                                target.tiling ?? null,
                              );
                          })();
  }

  private async runFrame(
    token: number,
    spec: SurfaceComputeFrameSpec,
    opts: SurfaceComputeFrameOptions,
    /** This pass's sub-pixel sample position. The default is the pixel
     * centre — the value every ray derivation used to hardcode — so
     * a single-sample frame is the pre-supersampling one. */
    pixelJitter: [number, number] = [0.5, 0.5],
    /** The supersampling job's shared hit-shade sizer state, mutated in
     * place so each pass starts where the last one converged.
     * Absent = a fresh model and a one-workgroup capacity. */
    jobSizer?: ShadeSizerState,
    sampleIndex = 0,
    /** A joint frame's shared pool; absent is a frame with its own. */
    joint?: JointTransportJob,
  ): Promise<SurfaceComputeSample | null> {
    const trace = surfaceComputeTraceSink();
    // Read once per frame beside the trace sink, so a pin can never change
    // under a frame that is already scheduling against it (see
    // {@link SurfaceComputeSchedulePins.marchChunk}).
    const marchChunkPin = surfaceComputePins().marchChunk;
    const marchStepsPin = surfaceComputePins().marchSteps;
    const shadeHitsPin = surfaceComputePins().shadeHits;
    // The measurement-currency pin, read per frame like the rest: false
    // forces the fence-subtracted wall share for this whole frame, even on
    // a device carrying the instrument; true forces the GPU currency past
    // the fence-cost ceiling (its own A/B lever, priced in
    // SURFACE_COMPUTE_TS_FENCE_COST_MS's doc); null leaves the measured
    // rule.
    const tsPin = surfaceComputePins().timestamps;
    const tsPinOff = tsPin === false;
    // The instrument's per-frame verdict: present, unbroken, unpinned.
    // (`tsBroken` is additionally checked live per dispatch, since it can
    // latch mid-frame, and the fence-cost gate is checked per group in
    // flushGroup — the calibration can complete mid-frame.)
    const tsInstrumentLive =
      this.timestamps !== null && !this.tsBroken && !tsPinOff;
    // The pass-duration instrument's slot cursor and the open group's
    // first slot — two per instrumented pass, reset after each group's
    // read ({@link SURFACE_COMPUTE_TS_QUERY_CAPACITY} bounds them).
    let tsNext = 0;
    let tsGroupStartSlot = -1;
    const traceT0 = performance.now();
    const tr = (line: string): void => {
      trace?.(`[${(performance.now() - traceT0).toFixed(0)}ms] ${line}`);
    };
    const frameCancelled = () =>
      token !== this.frameToken || this.isLost || this.destroyed;
    if (frameCancelled()) return null;
    const wallStart = performance.now();
    const budgetMs = opts.budgetMs ?? Infinity;
    const { width, height } = spec;
    const rays = width * height;
    const device = this.device;
    if (this.lighting !== (spec.lighting !== undefined)) {
      throw new Error(
        "Surface compute: lighting presence must match the session compile gate",
      );
    }
    const lighting = spec.lighting
      ? resolveSurfaceLighting(spec.lighting)
      : undefined;
    const runtime = lighting
      ? {
          ...(spec.lightingRuntime ??
            surfaceLightingRuntime({
              dimension: isFourDTarget(this.target) ? 4 : 3,
              boundingRadius: this.target.de.boundingRadius,
            })),
          sampleIndex: (spec.lightingRuntime?.sampleIndex ?? 0) + sampleIndex,
        }
      : undefined;
    const colorBytes = rays * (this.lighting ? 16 : 4);
    /** Bytes put through `queue.writeBuffer`/`writeTexture` since the last
     * fence — the fence group's second closing rule
     * ({@link surfaceComputeFenceGroupStagedFull}). Everything this frame
     * stages goes through {@link stage} or adds itself here. */
    let stagedBytes = this.prepareLightingBackground(spec.lightingBackground);
    const stage = (
      buffer: GPUBuffer,
      data: ArrayBuffer | ArrayBufferView<ArrayBuffer>,
    ): void => {
      device.queue.writeBuffer(buffer, 0, data);
      stagedBytes += data.byteLength;
    };
    const frameBuffers = await this.allocateFrameBuffers(
      rays,
      joint?.slots ?? 1,
    );
    if (frameCancelled()) return null;
    // A joint sample traces into its own arena sub-range; everything else
    // binds the frame's own groups, sample 0's.
    const buffers = joint
      ? { ...frameBuffers, ...frameBuffers.sampleGroups[sampleIndex] }
      : frameBuffers;
    const jointStride = joint ? frameBuffers.sampleStride : 0;
    const deferTransport = joint !== undefined && sampleIndex < joint.slots - 1;

    stagedBytes += this.uploadRamps(spec);
    // Hoisted so the optical transport's replay lane can re-pack the SAME
    // uniform with a new replay-pass word per pass — the transport word is
    // the one per-pass quantity, and the write is 240/256 B against the
    // dispatch it schedules.
    const shadeParamsBase = this.shadeParams(
      spec,
      pixelJitter,
      lighting,
      runtime,
    );
    stage(
      this.shadeBuf,
      packSurfaceGpuShade(
        this.optics
          ? {
              ...shadeParamsBase,
              transport: [0, DIELECTRIC_REPLAY_PASSES] as [number, number],
            }
          : shadeParamsBase,
      ),
    );
    // Composite-layer seed contract: rays still ACTIVE at a budget cut are
    // uncovered background in BOTH buffers. A prior frame's RGB cannot be
    // paired with coverage zero under this frame's background reference:
    // the first edit would apply the wrong delta to stale geometry. The
    // layer describes this frame's CURRENT trace — uncovered, unfogged and
    // wholly background-responsive (beta 1) until a ray reaches a terminal
    // shade — so a truncated frame's active metadata cannot masquerade as
    // the previous frame's settled geometry. Every ray starts ACTIVE and
    // unmarched.
    //
    // All three are written ON THE DEVICE by the seed kernel, which reads
    // the shade uniform staged just above. Staging them through writeBuffer
    // (24 B/ray unlit, 36 lit) is the volume that exhausts Firefox's device
    // ({@link SURFACE_COMPUTE_FENCE_GROUP_MAX}). The submission lands ahead
    // of the first march in queue order, so every readback sees seeded
    // values, and rides the first fence rather than paying its own; nothing
    // awaits between the token check above and these submits.
    for (const tile of surfaceComputeSeedDispatches(
      width,
      height,
      device.limits,
    )) {
      stage(
        this.seedBuf,
        packSurfaceGpuSeed(width, height, tile.originX, tile.originY),
      );
      const encoder = device.createCommandEncoder();
      const pass = encoder.beginComputePass();
      pass.setPipeline(this.seedPipeline);
      pass.setBindGroup(0, buffers.seedBindGroup);
      pass.dispatchWorkgroups(tile.groupsX, tile.groupsY);
      pass.end();
      device.queue.submit([encoder.finish()]);
    }

    let active: Uint32Array<ArrayBuffer>;
    if (this.activeSeed !== null && this.activeSeed.length === rays) {
      active = this.activeSeed;
    } else {
      active = new Uint32Array(rays);
      for (let i = 0; i < rays; i++) active[i] = i;
      this.activeSeed = active;
    }
    // A fold FINAL lens multiplies every march step by its branch sweep
    // — 27 boxfold / 3 spherefold / 81 mandelbox branches around the
    // core, discounted /8 for the prunes' measured-typical survival
    // (surfaceDescentCostWeight's factor, surface-de.ts) — so
    // first-slice sizing starts from a proportionally raised prior and
    // stays watchdog-safe before the EMA takes over. The SHADE side
    // carries no prior at all (see SURFACE_COMPUTE_SHADE_HIT_CAP_START):
    // its first batch is one workgroup whatever a prior would have said,
    // so scaling one only lengthened the climb back out. (Both FORWARD
    // kinds scale nothing: the orbit is phone-cheap — the bulb measured
    // 3.5x CHEAPER per eval than the fold mode (bulb-de.ts's verdict) —
    // and the pessimistic base prior only errs toward smaller first
    // slices. Affine 4D targets scale nothing either — the affine4
    // ladder starts from the same pessimistic base prior the 3D affine
    // class would. FOLD-shaped 4D targets scale: the base
    // prior absorbed the 3D fold class's 27/81-branch fans, and the 4D
    // fans are 3x wider — 81 boxfold / 243 mandelbox — so the first
    // slice scales by maxFan/27 (spherefold's 3 stays at the floor); a
    // 4D fold FINAL multiplies its own fan/8 exactly like the 3D lens.)
    const lensKind = isDescentTarget(this.target)
      ? this.target.de.foldFinal?.foldKind
      : undefined;
    const lensFan4 =
      this.target.kind === "ifs4" && lensKind !== undefined
        ? lensKind === 1
          ? 81
          : lensKind === 2
            ? 3
            : 243
        : undefined;
    const baseFoldScale =
      this.target.kind === "ifs4"
        ? Math.max(
            1,
            this.target.de.maps.reduce(
              (acc, m) =>
                Math.max(
                  acc,
                  m.foldKind === 1 ? 81 : m.foldKind === 3 ? 243 : 1,
                ),
              1,
            ) / 27,
          )
        : 1;
    const lensCostScale =
      baseFoldScale *
      (lensKind === undefined || lensKind === SURFACE_LENS_SWIRL
        ? 1
        : Math.max(
            1,
            (lensFan4 ?? (lensKind === 1 ? 27 : lensKind === 2 ? 3 : 81)) / 8,
          ));
    // The balloon union pays the inverted shell eval on top of the
    // fractal term — the balloon spike measured rest-state march steps
    // x1.25-2.06 over plain (value queries x1.00-1.27) — so the first
    // march slice's prior starts doubled; erring toward smaller first
    // slices is the safe direction, and the EMA takes over from the
    // first measurement.
    const balloonCostScale =
      (this.target.kind === "ifs" || this.target.kind === "ifs4") &&
      this.target.balloon === true
        ? 2
        : 1;
    let passes = 0;

    const packParams = this.paramsPacker(spec);
    // An ifs4 frame at the shipped sliceHalfW 0 rides the slab-free
    // kernel pair (measured 2.2-2.4x cheaper at every kaleidoscope order
    // — the slab's ext registers are occupancy tax even when dynamically
    // dead); any h > 0 frame takes the full slab pair. Per frame, not
    // per session — the thickness slider is live and can cross 0
    // mid-session. Non-ifs4 targets carry no noslab pair, so they always
    // resolve to the main one. The h = 0 outputs are bit-identical
    // between the pairs (segmentRadius4 at e = 0 IS length(q)), pinned
    // by the bench's aff4 sweep agreement gate.
    const slabFrame = (spec.view4?.sliceHalfW ?? 0) > 0;
    // A thick frame of a fold set the exact segment refuses: every DE eval
    // is the sixteen-piece midpoint cover, so its hit batches aim at
    // {@link SURFACE_COMPUTE_COVER_HIT_CEILING_MS}.
    const coverFrame =
      slabFrame && this.target.kind === "ifs4" && !slabExact4(this.target.de);
    const hitCeilingMs = coverFrame
      ? SURFACE_COMPUTE_COVER_HIT_CEILING_MS
      : SURFACE_COMPUTE_SHADE_DISPATCH_CEILING_MS;
    const marchPipeline =
      !slabFrame && this.marchPipelineNoSlab !== null
        ? this.marchPipelineNoSlab
        : this.marchPipeline;
    const shadePipeline =
      !slabFrame && this.shadePipelineNoSlab !== null
        ? this.shadePipelineNoSlab
        : this.shadePipeline;
    const transportPipeline =
      !slabFrame && this.transportPipelineNoSlab !== null
        ? this.transportPipelineNoSlab
        : this.transportPipeline;
    /** One dispatch's params block, packed but not yet staged —
     * `stageDispatch` below decides whether a fence must come first. */
    const packRunParams = (itemCount: number, steps: number): ArrayBuffer => {
      return packParams(this.runParams(spec, itemCount, steps));
    };
    const submitDispatch = (
      pipeline: GPUComputePipeline,
      bindGroup: GPUBindGroup,
      count: number,
      /** A device-local copy appended to the SAME submission — the
       * march slice's `count` statuses, staged at the slice's own
       * offset in the sweep's readback. Riding the dispatch costs no
       * extra submission and no extra fence; it lands in the measured
       * pass time, which is the honest place for it (a `count`-word
       * copy
       * against a `count`×`stepsThisPass` DE march). */
      copyAfter?: {
        src: GPUBuffer;
        dst: GPUBuffer;
        dstOffset: number;
        /** Finite-only continuation counter, copied beside the statuses. */
        running?: { src: GPUBuffer; dst: GPUBuffer };
        /** The inside-miss dump's per-slot records, copied beside the
         * statuses (`dstOffset` in record bytes). */
      },
    ): { t0: number; tsSlot: number } => {
      const encoder = device.createCommandEncoder();
      // The pass-duration instrument: a begin/end timestamp pair for THIS
      // pass in the next two free slots of the session's query set. The
      // pairs are RESOLVED LATER — one `resolveQuerySet` per fence group,
      // in its own submission after the group's fence resolves
      // (`flushGroup`), never inside this one. MEASURED (Chrome/Dawn on
      // this machine's RX 7900 XTX): a resolve riding the pass's OWN
      // submission zeroes every later pass's readings — even within one
      // fence group — while one resolve after the fence reads every pair
      // correctly; `docs/surface-compute-renderer.md` carries the
      // isolation matrix. A pass that does not fit the capacity (a
      // pin-built group past {@link SURFACE_COMPUTE_TS_QUERY_CAPACITY})
      // gets -1 and prices its group from the wall currency instead.
      const tsActive =
        this.timestamps !== null &&
        !this.tsBroken &&
        !tsPinOff &&
        tsNext + 2 <= SURFACE_COMPUTE_TS_QUERY_CAPACITY;
      const tsSlot = tsActive ? tsNext : -1;
      if (tsActive) tsNext += 2;
      const pass = encoder.beginComputePass(
        tsActive && this.timestamps !== null
          ? {
              timestampWrites: {
                querySet: this.timestamps.querySet,
                beginningOfPassWriteIndex: tsSlot,
                endOfPassWriteIndex: tsSlot + 1,
              },
            }
          : undefined,
      );
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, bindGroup);
      pass.dispatchWorkgroups(
        Math.ceil(count / SURFACE_COMPUTE_WORKGROUP_SIZE),
      );
      pass.end();
      if (copyAfter) {
        encoder.copyBufferToBuffer(
          copyAfter.src,
          0,
          copyAfter.dst,
          copyAfter.dstOffset,
          count * 4,
        );
        if (copyAfter.running)
          encoder.copyBufferToBuffer(
            copyAfter.running.src,
            FINITE_TRANSPORT_RUNNING_OFFSET,
            copyAfter.running.dst,
            0,
            4,
          );
      }
      const t0 = performance.now();
      device.queue.submit([encoder.finish()]);
      return { t0, tsSlot };
    };
    /**
     * THE SESSION'S OWN FENCE ROUND-TRIP, measured once and thereafter
     * subtracted from every dispatch the sizers read
     * ({@link surfaceComputeDispatchWorkMs}). A NULL dispatch — this
     * frame's real pipeline and bind group at ZERO workgroups, so it is a
     * genuine submit-and-fence with no GPU work, no side effect and no
     * dependence on what the params buffer happens to hold — repeated
     * {@link SURFACE_COMPUTE_FENCE_ALIGNMENT_PROBES} +
     * {@link SURFACE_COMPUTE_FENCE_PROBES} times: the leading alignment
     * probe(s) put every later probe at the phase a real dispatch actually
     * lands at, and only {@link surfaceComputeFenceRoundTripMs} gets to
     * see which is which (it discards the leading one(s) itself — see its
     * own doc for the tick-phase finding this fixes).
     *
     * MEASURED rather than assumed per browser: the constant is the
     * PLATFORM's (~2.4 ms Chrome, ~100 ms Firefox, same AMD adapter, same
     * build, measured by this very probe) and this renderer has no
     * business hard-coding either. It is paid INSIDE the frame's own
     * in-flight accounting so {@link destroy} still drains it, the token
     * is re-checked between probes so cancellation stays responsive, and
     * it hangs off the first real dispatch rather than the top of
     * `runFrame` so a frame that never reaches one — the params-write
     * seam the tiling tests stop at — never pays for it either.
     *
     * IT STAYS UNCONDITIONAL, instrument or not. With the pass-duration
     * instrument live the sizers no longer read fence-subtracted wall —
     * but the calibration is once per session, it keeps the fallback
     * currency calibrated for the groups that must still use it (slot
     * exhaustion under a group pin, a mid-session instrument failure),
     * and `scripts/surface-fence-cost.verify.mjs` reads the calibrated
     * figure as its own regression signal in both currencies.
     *
     * Returns false when the frame was cancelled mid-calibration.
     */
    const ensureFenceCalibrated = async (
      pipeline: GPUComputePipeline,
      bindGroup: GPUBindGroup,
    ): Promise<boolean> => {
      if (this.fenceMs !== null) return true;
      const probes: number[] = [];
      const totalProbes =
        SURFACE_COMPUTE_FENCE_ALIGNMENT_PROBES + SURFACE_COMPUTE_FENCE_PROBES;
      for (let i = 0; i < totalProbes; i++) {
        const { t0 } = submitDispatch(pipeline, bindGroup, 0);
        await gpuDone(device.queue, device.queue.onSubmittedWorkDone());
        if (frameCancelled()) {
          return false;
        }
        probes.push(performance.now() - t0);
      }
      // Each probe paid a real fence, so nothing staged before them is
      // still outstanding.
      stagedBytes = 0;
      this.fenceMs = surfaceComputeFenceRoundTripMs(probes);
      this.readsClock =
        this.fenceMs <= SURFACE_COMPUTE_TS_FENCE_COST_MS &&
        !(await gpuUnnoticed(device.queue));
      // The trace lists EVERY timed probe, the alignment one included —
      // cheap context for reading a session's own calibration.
      // `surfaceComputeFenceRoundTripMs` is what discards the leading
      // one(s), not this line.
      tr(
        `fence calibrated ms=${this.fenceMs.toFixed(2)} probes=${probes
          .map((ms) => ms.toFixed(2))
          .join(",")} clock=${this.readsClock ? "gpu" : "wall"}`,
      );
      return true;
    };

    let pending: PendingDispatch[] = [];
    /** `performance.now()` at the group's FIRST submit — the group's wall
     * clock is measured from there across the one fence, so it is the
     * honest "time the frame spent on this group". */
    let groupStart = 0;
    // The device's own ceiling on ONE dispatch — the last clamp on every
    // sizing path below (the hit sizers, the march slice, and the LIT
    // ladder's climb ceiling). See {@link surfaceComputeMaxDispatchRays}.
    const maxDispatchRays = surfaceComputeMaxDispatchRays(device.limits);

    const schedule = new SurfaceDispatchSchedule({
      maxDispatchRays,
      wallStart,
      budgetMs,
      progressIntervalMs: opts.progressIntervalMs,
      progressive: !!opts.onProgress,
      initialRayStepUs:
        SURFACE_COMPUTE_INITIAL_RAY_STEP_US * lensCostScale * balloonCostScale,
      lighting: this.lighting,
      hitCeilingMs,
      marchChunkPin,
      marchStepsPin,
      shadeHitsPin,
      fenceGroupPin: surfaceComputePins().fenceGroup,
      jobSizer,
      trace: tr,
    });
    const sweep = new SurfaceRaySweep({
      seed: active,
      optics: !!this.optics,
      marchSteps: spec.marchSteps,
      schedule,
    });
    /** Submit one dispatch into the current group. Returns false only
     * when the frame was cancelled during the session's one-time fence
     * calibration. */
    const queueDispatch = async (
      pipeline: GPUComputePipeline,
      bindGroup: GPUBindGroup,
      count: number,
      record: PendingDispatchBase,
      copyAfter?: { src: GPUBuffer; dst: GPUBuffer; dstOffset: number },
    ): Promise<boolean> => {
      if (!(await ensureFenceCalibrated(pipeline, bindGroup))) return false;
      if (frameCancelled()) return false;
      const { t0, tsSlot } = submitDispatch(
        pipeline,
        bindGroup,
        count,
        copyAfter,
      );
      if (pending.length === 0) {
        groupStart = t0;
        tsGroupStartSlot = tsSlot;
      }
      pending.push({ ...record, ts: tsSlot });
      passes++;
      // WRITTEN AT SUBMIT, NOT AT THE FENCE, and that is the whole of why
      // it exists. Every other number a frame records is taken in
      // `flushGroup` when `onSubmittedWorkDone` RESOLVES, so a submission
      // that never resolves — the one that lost the device — is never
      // recorded at all, and "the worst dispatch we measured was 40 ms"
      // is a statement about the survivors alone. A session that dies
      // mid-frame now leaves its last line naming the dispatch it died
      // on: the lane, what was handed to the queue, and how much work the
      // host believed was already outstanding behind this fence — the
      // interval quantity {@link surfaceComputeFenceGroupAllowanceMs}
      // bounds, which nothing else here prints. Diagnostic only, and it
      // costs nothing when it is not wanted: the sink is null unless
      // `?surfacetrace` installed one, and the prediction is not walked
      // at all in that case.
      if (trace) {
        const detail =
          record.kind === "march"
            ? `steps=${record.steps}`
            : `isFree=${record.free}`;
        tr(
          `${record.kind} SUBMIT len=${count} ${detail} ahead=${pending.length - 1} predicted=${schedule.predictedWorkMs(pending).toFixed(1)}`,
        );
      }
      return true;
    };
    /**
     * Fence the group, then hand its ONE measurement to the models the
     * dispatches behind it belong to. Returns false when the frame was
     * cancelled (the caller returns null, exactly as a null dispatch
     * timing used to mean).
     *
     *
     * THE RESOLVE IS ITS OWN SUBMISSION, AFTER THE FENCE, and the same
     * matrix that forced that shape also prices it. MEASURED (Chrome/Dawn,
     * RX 7900 XTX): resolving inside the pass's own submission zeroes every
     * later pass's readings, so the resolve cannot ride the dispatches; it
     * costs one tiny resolve+copy submission after the fence instead, and
     * the map waits on it. On a polled backend (Firefox resolves fences and
     * delivers maps on one ~100 ms poll) that submission+map adds one more
     * poll to every group — MEASURED 201 ms per group against the 100 ms
     * the group already pays — so THE INSTRUMENT ENGAGES ONLY WHERE A FENCE
     * IS CHEAP: the session's own calibrated round-trip
     * ({@link SURFACE_COMPUTE_TS_FENCE_COST_MS}) decides, the same measured
     * per-session constant the wall currency subtracts, and a polled
     * backend, even one made to look (`gpu-wait.ts`), keeps the wall
     * currency exactly as shipped. The `?surfacets` pins override either way.
     */
    const flushGroup = async (): Promise<boolean> => {
      if (pending.length === 0) return true;
      const instrumented =
        tsInstrumentLive &&
        (tsPin === true || this.readsClock) &&
        pending.every((d) => d.ts >= 0) &&
        tsGroupStartSlot >= 0;
      await gpuDone(device.queue, device.queue.onSubmittedWorkDone());
      if (frameCancelled()) {
        return false;
      }
      let memberGpuMs: number[] | null = null;
      if (instrumented && this.timestamps !== null) {
        try {
          // One resolve+copy submission for the group's pairs, then the
          // map. AFTER the fence by measurement (the same-submission
          // resolve zeroes later readings); the map's completion is
          // event-driven where the fence is, so the group pays one fence
          // plus a sub-ms resolve on this class of stack.
          memberGpuMs = await this.resolvePassTimestamps(
            tsGroupStartSlot,
            pending.length,
          );
        } catch {
          // One failed readback ends the instrument for the session; a
          // rejected `mapAsync` always leaves the buffer unmapped, so no
          // wedge is left behind.
          this.tsBroken = true;
          memberGpuMs = null;
          tr("ts readback failed; wall currency for the rest of the session");
        }
      }

      if (frameCancelled()) return false;
      tsNext = 0;
      tsGroupStartSlot = -1;
      const group = pending;
      pending = [];
      // The fence released everything staged ahead of it.
      stagedBytes = 0;
      schedule.measure({
        group,
        wallMs: performance.now() - groupStart,
        memberGpuMs,
        fenceMs: this.fenceMs ?? 0,
      });
      return true;
    };
    // Progress presents fire BETWEEN bounded pieces of work — march
    // slices and shade batches alike — never only at iteration ends: a
    // full-depth shade drain can grind for minutes, and the whole point
    // of progressive presents is that the screen develops through it.
    // `doneOverride` — the optical transport lane's own tally: the march
    // and shade queues are empty there, so the formula would read
    // complete while the replay passes still have pending rays; the
    // lane reports rays-minus-pending instead.
    const maybePresent = async (
      doneOverride?: number,
      sink = opts.onProgress,
      total = rays,
    ): Promise<boolean> => {
      if (!sink) return true;
      if (!schedule.presentDue(performance.now())) return true;
      // The present's whole span is the cost the share cap prices —
      // readback, encode and the sink's upload — so it starts at the
      // decision, not at the readback.
      const presentStart = performance.now();
      tr("present readback BEGIN");
      const [partialBytes, partialLayerBytes] = await this.readbackFrame(
        buffers.color,
        buffers.stagingColor,
        buffers.layer,
        buffers.stagingLayer,
        rays * 4,
        colorBytes,
      );
      const light = this.lighting ? new Float32Array(partialBytes) : undefined;
      const partial = !light
        ? new Uint8Array(partialBytes)
        : opts.lightOnly
          ? NO_PIXELS
          : encodeSurfaceComputeHdr(light);
      const partialLayers = new Uint8Array(partialLayerBytes);
      tr("present readback END");
      if (frameCancelled()) {
        return false;
      }
      // March credit accrues per consumed step, shade credit on shaded
      // pixels — surfaceComputeProgressDone owns the formula and the
      // monotonicity argument.
      sink(
        partial,
        partialLayers,
        doneOverride ?? sweep.progress,
        total,
        light,
      );
      schedule.presented(presentStart, performance.now());
      return !frameCancelled();
    };

    /**
     * Stage one dispatch's params block and ray list — fencing the open
     * group FIRST when adding them would carry its staged bytes to
     * {@link SURFACE_COMPUTE_FENCE_GROUP_STAGED_BYTES}, so a raster-sized
     * list never joins a group already holding staging (the rule's
     * pre-check; `groupClosed` is its post-check). An empty group is never
     * fenced here, so an oversized dispatch still goes out, alone. Returns
     * false when the frame was cancelled during that fence or its present.
     */
    const stageDispatch = async (
      itemCount: number,
      steps: number,
      list: Uint32Array<ArrayBuffer>,
    ): Promise<boolean> => {
      if (frameCancelled()) return false;
      const params = packRunParams(itemCount, steps);
      const nextBytes = params.byteLength + list.byteLength;
      if (
        surfaceComputeFenceGroupStagedFull(
          pending.length,
          stagedBytes,
          nextBytes,
        )
      ) {
        tr(`fence staged=${stagedBytes} next=${nextBytes}`);
        if (!(await flushGroup())) return false;
        if (!(await maybePresent())) return false;
      }
      stage(this.paramsBuf, params);
      stage(buffers.active, list);
      return true;
    };

    const { sizer, rayStepEmaUs } = schedule;
    tr(
      `frame start sample=${sampleIndex} samples=${Math.max(1, Math.floor(opts.samples ?? 1))} token=${token} rays=${rays} marchSteps=${spec.marchSteps} budgetMs=${budgetMs} fenceMs=${(this.fenceMs ?? 0).toFixed(2)} ts=${tsInstrumentLive ? "on" : "off"} shadeCost0=${sizer.cost.interceptUs.toFixed(0)}+n*${sizer.cost.marginalUs.toFixed(1)}us rayStepEmaUs0=${rayStepEmaUs} shadeHitCap0=${sizer.cap}`,
    );

    const outcome = await sweep.run({
      now: () => performance.now(),
      cancelled: frameCancelled,
      stageDispatch,
      groupClosed: () =>
        schedule.groupClosed(pending, stagedBytes, performance.now()),
      flushGroup,
      maybePresent,
      readStatus: async (count) =>
        new Uint32Array(
          await this.drainStaging(buffers.stagingStatus, count * 4),
        ),
      submit: (record) =>
        record.kind === "march"
          ? queueDispatch(
              marchPipeline,
              buffers.marchBindGroup,
              record.rays,
              record,
              {
                src: buffers.status,
                dst: buffers.stagingStatus,
                dstOffset: record.offset * 4,
              },
            )
          : queueDispatch(
              shadePipeline,
              buffers.shadeBindGroup,
              record.hits,
              record,
            ),
    });
    if (outcome === "cancelled" || frameCancelled()) return null;
    let truncated = outcome === "truncated";
    const { transportQueue, counts, exhaustedIndices } = sweep;
    const { fences, gpuMs, marchGpuMs, shadeGpuMs } = schedule;

    // Optical replay is scheduled in surface-compute-transport.ts.
    // The contract's GPU resumption shape: each pass dispatches the
    // still-pending rays and every pending sample re-traces FROM SCRATCH
    // at the halved theta; an accepted sample never reprocesses. Six
    // passes and a still-pending sample is final UNRESOLVED — the kernel
    // writes that itself on the last pass — and the frame's counts
    // disclose every terminal kind. One dispatch is one submission (the
    // watchdog's unit), completed and checked for cancellation independently,
    // including finite chunks at the same theta. This is not a fence-group
    // lane: the group machinery's measurement attribution is
    // keyed to the march/shade lanes, and a transport pass has no
    // sibling work to share a fence with.

    const tally = newTransportTally();
    // A joint frame's earlier samples queue their glass rays for the last
    // sample's pool, as global rays over the arenas.
    if (deferTransport)
      for (const ray of transportQueue)
        joint.words.push(
          sphereInversionPoolWord(sampleIndex * jointStride + ray, 0, false),
        );
    if (
      this.optics &&
      transportPipeline !== null &&
      !deferTransport &&
      (transportQueue.length > 0 || (joint?.words.length ?? 0) > 0) &&
      buffers.transportStatus !== undefined &&
      buffers.stagingTransportStatus !== undefined
    ) {
      const transportBuffers = {
        status: buffers.transportStatus,
        stagingStatus: buffers.stagingTransportStatus,
      };

      const replay = {
        rays,
        transportQueue,
        maxDispatchRays,
        maxProcessed: this.transportMaxProcessed,
        chunkPaths: this.transportChunkPaths,
        fenceMs: this.fenceMs ?? 0,
        tr,
        tally,
      };
      const checks = {
        frameCancelled,
        expired: () => schedule.expired(performance.now()),
        present: (done: number, total: number) =>
          maybePresent(done, joint ? joint.onProgress : opts.onProgress, total),
      };
      const nextGeneration = () => {
        const generation = ++this.transportGeneration;
        if (generation > 0xffffffff)
          throw new Error(
            "Surface compute: finite continuation generation exhausted",
          );

        return generation;
      };
      if (this.transportAdaptiveSchedule) {
        const work = buffers.transportWork;
        if (!work)
          throw new Error("Surface compute: transport pool buffers missing");
        const transportLogIndex = buffers.transportLogIndex;
        if (joint) {
          const opticsMaps = this.opticsMapsBuf;
          if (!opticsMaps)
            throw new Error(
              "Surface compute: joint pool lost its optics lanes",
            );
          const jitters = new Float32Array(
            SPHERE_INVERSION_JOINT_SAMPLES_MAX * 4,
          );
          joint.jitters.forEach(([x, y], i) => {
            jitters[i * 4] = x;
            jitters[i * 4 + 1] = y;
          });
          device.queue.writeBuffer(
            opticsMaps,
            opticsMaps.size - jitters.byteLength,
            jitters,
          );
          stagedBytes += jitters.byteLength;
        }

        const generation = nextGeneration();
        const speculate =
          !surfaceComputePins().siSpecOff &&
          frameBuffers.states.size / SURFACE_COMPUTE_RAY_STATE_BYTES <=
            SPHERE_INVERSION_POOL_RAY_MASK;

        const pooled = await runTransportPool(
          {
            ...replay,
            width,
            height,
            joint,
            sampleIndex,
            jointStride,
            speculate,
            previous: this.transportPendingPrediction,
            endTail: opts.endTail,
            logSlots:
              this.transportLogOn && transportLogIndex
                ? transportLogIndex.size / 4
                : 0,
          },
          {
            ...checks,
            writeLog: (values, offset, count) => {
              if (transportLogIndex)
                device.queue.writeBuffer(
                  transportLogIndex,
                  offset * 4,
                  values.buffer,
                  offset * 4,
                  count * 4,
                );
            },
            dispatch: async (words, quantum) => {
              const width = words.length;
              if (!(await stageDispatch(width, 0, words)) || frameCancelled())
                return null;
              const header = new Uint32Array([
                0,
                0,
                generation,
                width,
                quantum,
                0,
                0,
                0,
              ]);
              header[SPHERE_INVERSION_JOINT_STRIDE_OFFSET / 4] = jointStride;
              stage(work, header);
              const { t0 } = submitDispatch(
                transportPipeline,
                joint
                  ? (frameBuffers.jointShadeBindGroup ?? buffers.shadeBindGroup)
                  : buffers.shadeBindGroup,
                width,
                {
                  src: transportBuffers.status,
                  dst: transportBuffers.stagingStatus,
                  dstOffset: 0,
                },
              );
              // The status copy rides the chunk's own submission, so its map
              // completion fences the chunk and every staged write before it.
              const statusCopy = new Uint32Array(
                await this.drainStaging(
                  transportBuffers.stagingStatus,
                  width * 4,
                ),
              );
              if (frameCancelled()) return null;
              stagedBytes = 0;
              const wallMs = performance.now() - t0;

              return { statusCopy, wallMs };
            },
          },
        );
        if (!pooled || frameCancelled()) return null;
        this.transportPendingPrediction = pooled.prediction;
        truncated ||= pooled.truncated;
      } else {
        const work = buffers.transportWork;
        const runningReadback = buffers.stagingTransportRunning;
        if (this.transportChunkPaths > 0 && (!work || !runningReadback))
          throw new Error(
            "Surface compute: transport continuation buffers missing",
          );
        let generation = 0;

        const fixed = await runTransportBatches(
          {
            ...replay,
            sphereInversion: this.transportChunkBackend === "sphereInversion",
            continuation: !!work,
          },
          {
            ...checks,
            beginPass: (transportPass) => {
              // The pass word is the one per-pass quantity: re-pack the SAME
              // uniform the frame staged (240/256 B against a full pass of
              // traces).
              stage(
                this.shadeBuf,
                packSurfaceGpuShade({
                  ...shadeParamsBase,
                  transport: [transportPass, DIELECTRIC_REPLAY_PASSES],
                }),
              );
            },
            beginBatch: async (slice) => {
              if (
                !(await stageDispatch(slice.length, 0, slice)) ||
                frameCancelled()
              )
                return false;
              if (work) generation = nextGeneration();
              return true;
            },
            dispatch: async ({ offset, count, chunk }) => {
              if (work) {
                stage(
                  work,
                  new Uint32Array([
                    chunk === 0 ? 1 : 0,
                    0,
                    generation,
                    count,
                    this.transportChunkPaths,
                    0,
                    0,
                    0,
                  ]),
                );
              }
              const { t0 } = submitDispatch(
                transportPipeline,
                buffers.shadeBindGroup,
                count,
                {
                  src: transportBuffers.status,
                  dst: transportBuffers.stagingStatus,
                  dstOffset: offset * 4,
                  ...(work && runningReadback
                    ? { running: { src: work, dst: runningReadback } }
                    : {}),
                },
              );

              let running = 0;
              if (runningReadback) {
                // This copy follows the dispatch and status copy in the SAME
                // submission. Its map completion fences the whole chunk and
                // all prior staged writes, without a redundant queue fence.
                const counter = new Uint32Array(
                  await this.drainStaging(runningReadback, 4),
                );
                if (frameCancelled()) return null;
                if (counter.length !== 1)
                  throw new Error(
                    "Surface compute: invalid transport continuation running count",
                  );
                running = counter[0];
              } else {
                await gpuDone(device.queue, device.queue.onSubmittedWorkDone());
                if (frameCancelled()) return null;
              }
              stagedBytes = 0;
              // Finite timing includes the completing map, not merely submit
              // or a preceding fence. Keep one observation per real chunk.
              const wallMs = performance.now() - t0;

              return { running, wallMs };
            },
            statuses: async (count) =>
              new Uint32Array(
                await this.drainStaging(
                  transportBuffers.stagingStatus,
                  count * 4,
                ),
              ),
          },
        );
        if (!fixed || frameCancelled()) return null;
        truncated ||= fixed.truncated;
      }
    }

    if (this.optics && transportPipeline !== null && !deferTransport) {
      // The transport lane's own per-frame tally — the failure-mode
      // diagnostic the field-qualification work reads (resolved /
      // unresolved / invalid split the black-pixel question three ways:
      // budget exhaustion, refused queries, and NaN paths respectively).
      tr(
        `transport done final resolved=${tally.resolved} unresolved=${tally.unresolved} (cumulative resolved=${tally.resolved} unresolved=${tally.unresolved} invalid=${tally.invalid}) passes=${tally.passes} skipped=${tally.skipped}`,
      );
    }

    if (tally.failures.size > 0) {
      tr(
        `transport failures ${[...tally.failures].map(([key, count]) => `${key}=${count}`).join(" ")}`,
      );
    }
    if (joint && !deferTransport) {
      // The joint pool finished every earlier sample too. Their tallies
      // are tagged with the sample they belong to, so a reader of the feed
      // files each under that sample's own frame (surface-transport-trace.mjs).
      for (let k = 0; k < joint.slots; k++) {
        if (k === sampleIndex) continue;
        const t = joint.tallies[k];
        tr(
          `transport done final sample=${k} resolved=${t.resolved} unresolved=${t.unresolved} (cumulative resolved=${t.resolved} unresolved=${t.unresolved} invalid=${t.invalid}) passes=${t.passes}`,
        );
        if (t.failures.size > 0)
          tr(
            `transport failures sample=${k} ${[...t.failures].map(([key, count]) => `${key}=${count}`).join(" ")}`,
          );
      }
    }

    let rawTransportState: Uint32Array | undefined;
    if (opts.transportReadback && buffers.transportState && !truncated) {
      if (frameCancelled()) return null;
      const bytes = rays * SURFACE_COMPUTE_TRANSPORT_RECORD_BYTES;
      const staging = device.createBuffer({
        label: "transport diagnostic readback",
        size: bytes,
        usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
      });
      try {
        const encoder = device.createCommandEncoder();
        encoder.copyBufferToBuffer(
          buffers.transportState,
          0,
          staging,
          0,
          bytes,
        );
        device.queue.submit([encoder.finish()]);
        rawTransportState = new Uint32Array(
          await this.drainStaging(staging, bytes),
        );
        if (frameCancelled()) return null;
      } finally {
        staging.destroy();
      }
    }

    if (deferTransport) {
      // The joint pool has not run yet: renderFrame reads this sample's
      // arena, and its tally, once the last sample's pool finishes.
      counts.active =
        rays - counts.hit - counts.miss - counts.exhausted - counts.plane;
      // Its march is done; its transport tally arrives, tagged, with the
      // last sample's pool.
      tr("transport deferred (joint pool)");
      tr(
        `frame done passes=${passes} fences=${fences} truncated=${truncated} hit=${counts.hit} miss=${counts.miss} exhausted=${counts.exhausted} active=${counts.active} plane=${counts.plane}`,
      );
      return {
        pixels: new Uint8Array(0),
        layers: new Uint8Array(0),
        deferred: true,
        width,
        height,
        wallMs: performance.now() - wallStart,
        gpuMs,
        marchMs: marchGpuMs,
        shadeMs: shadeGpuMs,
        passes,
        truncated,
        counts,
        exhaustedIndices,
        transport: {
          resolved: 0,
          unresolved: 0,
          invalid: 0,
          passes: 0,
          batchMs: [],
          continuationChunks: 0,
        },
      };
    }
    tr("final readback BEGIN");
    const [pixelBytes, layerBytes] = await this.readbackFrame(
      buffers.color,
      buffers.stagingColor,
      buffers.layer,
      buffers.stagingLayer,
      rays * 4,
      colorBytes,
      sampleIndex * jointStride,
    );
    const light = this.lighting ? new Float32Array(pixelBytes) : undefined;
    const pixels = !light
      ? new Uint8Array(pixelBytes)
      : opts.lightOnly
        ? NO_PIXELS
        : encodeSurfaceComputeHdr(light);
    const layers = new Uint8Array(layerBytes);
    if (frameCancelled()) return null;
    // The tally is kept as rays LEAVE the active list, so it needs no
    // final pass over the ray states (there is none to read). ACTIVE is
    // what is left over — rays a budget cut stranded mid-march, rays no
    // sweep ever classified, and (unreachably) any status outside the
    // vocabulary, which is exactly what the whole-buffer scan used to
    // count as active.
    counts.active =
      rays - counts.hit - counts.miss - counts.exhausted - counts.plane;
    tr(
      `frame done passes=${passes} fences=${fences} truncated=${truncated} hit=${counts.hit} miss=${counts.miss} exhausted=${counts.exhausted} active=${counts.active} plane=${counts.plane}`,
    );
    return {
      pixels,
      layers,
      ...(light
        ? {
            light,
            lightingVisibility: surfaceComputeLightingVisibility(light),
          }
        : {}),
      width,
      height,
      wallMs: performance.now() - wallStart,
      gpuMs,
      marchMs: marchGpuMs,
      shadeMs: shadeGpuMs,
      passes,
      truncated,
      counts,
      exhaustedIndices,
      ...(rawTransportState ? { transportState: rawTransportState } : {}),
      ...(this.optics
        ? {
            transport: {
              resolved: tally.resolved,
              unresolved: tally.unresolved,
              invalid: tally.invalid,
              skipped: tally.skipped,
              passes: tally.passes,
              batchMs: tally.batchMs,
              ...(this.transportChunkPaths > 0
                ? { continuationChunks: tally.continuationChunks }
                : {}),
              ...(tally.tailCut ? { tailCut: tally.tailCut } : {}),
            },
          }
        : {}),
    };
  }
}

/**
 * What one Flame accumulation program is, per dimension: the kernel text, its
 * packed buffers, the chain count and the readback conversions that
 * `flame-gpu-resources.ts` builds GPU objects from. Packing only — no device.
 */
import {
  FLAME_GPU_KERNEL_WGSL,
  buildFlameGpuPointTilingKernel,
} from "../fractal/flame-gpu";
import { PARAMS_ITERS_OFFSET_BYTES } from "../fractal/flame-gpu-wire";
import { WARMUP_ITERATIONS } from "../fractal/chaos-game-orbit";
import {
  packGpuChains,
  packGpuColorLUT,
  packGpuParams,
  packGpuSystem,
} from "../fractal/flame-gpu-pack";
import {
  convertGpuDisplayHistogram,
  convertGpuHistogram,
  convertGpuDisplayHistogram4,
  convertGpuHistogram4,
} from "../fractal/flame-gpu-histogram";
import {
  assertGpuPointTilingCompatibility,
  packGpuPointTiling,
  pointTilingGpuWgsl,
} from "../fractal/point-tiling-gpu";
import {
  FLAME_GPU_KERNEL_4D_WGSL,
  buildFlameGpuPointTilingKernel4,
} from "../fractal/flame-gpu-4d";
import { PARAMS4_ITERS_OFFSET_BYTES } from "../fractal/flame-gpu-4d-wire";
import {
  packGpuChains4,
  packGpuParams4,
  packGpuSystem4,
} from "../fractal/flame-gpu-4d-pack";
import type { FlameHistogram } from "../fractal/flame-histogram";
import type {
  GpuBackendRequest,
  GpuBackendRequest4,
} from "./flame-accum-backend";

/**
 * Independent chains iterated in parallel — must be a multiple of
 * {@link WORKGROUP_SIZE} (512 workgroups at 128). The spike measured this
 * as a good default across integrated and discrete GPUs; unlike the
 * spike, this isn't caller-configurable — one fixed value keeps the packed
 * chains buffer's size (and thus a big chunk of this backend's VRAM
 * footprint) predictable from the accumulation resolution alone.
 *
 * The phone validation kept this same value for mobile: an arm-valhall
 * phone passed the gpu-bench agreement checks and measured ~19-36x its CPU
 * worker at 65536 chains, so there is no adapter-conditional lower count —
 * the minimum dispatch quantum (one iteration per chain, ~1.2 ms at that
 * phone's ~55 M iters/s) stays far below the 24 ms GPU chunk budget.
 */
export const NUM_CHAINS = 65536;

/** Convert a `snapshot()` staging readback into a {@link FlameHistogram} —
 * dimension-named converters over the shared weighted bucket layout. */
export type SnapshotConverter = (
  words: Uint32Array,
  width: number,
  height: number,
  out: FlameHistogram,
) => FlameHistogram;

/** Convert a `snapshotDisplay()` staging readback — same 3D/4D split as
 * {@link SnapshotConverter} (see `convertGpuDisplayHistogram4`'s doc for why
 * the shared downsample kernel needs only a different readback scale). */
export type DisplayConverter = (
  data: Float32Array,
  width: number,
  height: number,
  out: FlameHistogram,
) => FlameHistogram;

/**
 * One accumulation program's worth of dimension-SPECIFIC state:
 * the WGSL kernel, its packed buffers, the one mid-session-rewritten uniform
 * field's offset, and the readback conversions — everything about a backend
 * that differs between the 3D and 4D kernels. The dimension-AGNOSTIC rest is
 * `flame-gpu-resources.ts` (bind groups, pipelines, downsample, warmup) and
 * `flame-gpu-backend.ts` (the device and the backend class).
 */
export interface GpuProgramSpec {
  /** Names the kernel in compile-error messages (e.g. "3D kernel"). */
  label: string;
  kernel: string;
  /** Compile-time specialization for the bounded multipart-emitter overlap
   * correction. Keeping it false for the overwhelmingly common zero/single
   * part case lets software WebGPU eliminate the nested retry/SDF call graph
   * before lowering the accumulation kernel. */
  multiPartEmitters: boolean;
  /** Packed uniform contents — `itersPerInvocation` must already be
   * {@link WARMUP_ITERATIONS}, the value the warmup dispatch reads. */
  params: ArrayBuffer;
  /** Byte offset of the uniform's `itersPerInvocation` — the one field
   * `accumulate()` rewrites mid-session. */
  paramsItersOffsetBytes: number;
  slots: ArrayBuffer;
  colors: ArrayBuffer;
  /** Independent balloon colors; absent aliases binding 5 to `colors`. */
  echoColors?: ArrayBuffer;
  /** Graph-directed selection rows (`packChaosRowsTable`'s layout); absent
   * aliases binding 6 to `colors` — the echoColors idiom exactly: the
   * kernel's `chaosEnabled` flag keeps the alias unread, avoiding a second
   * allocation/upload for the chi-free common case. */
  chaosRows?: ArrayBuffer;
  /** Every triangulated shape-emitter part's CDF/vertex table (gear or
   * catalog mesh; flame-gpu.ts's binding-7 `emitterTriangleTable`). The
   * historical packer field remains `gearTable`; absent aliases binding 7
   * to `colors`, and each slot's own flag/kind gates shader reads. */
  gearTable?: ArrayBuffer;
  /** Active point-image state at binding 8. Absent keeps the historical
   * seven-storage-buffer layout and kernel literally unchanged. */
  pointTilingStateBytes?: number;
  chains: ArrayBuffer;
  convertSnapshot: SnapshotConverter;
  convertDisplay: DisplayConverter;
  /** Accumulation resolution (display size x effective supersample). */
  width: number;
  height: number;
  /** Display resolution + progressive filter radius — sizes the
   * shared downsample pipeline (see `GpuBackendRequest`'s same fields). */
  displayWidth: number;
  displayHeight: number;
  progressiveFilterRadius: number;
}

/** Pack `request` into the 3D program (`flame-gpu.ts`). Throws what the
 * packers throw, so a factory awaiting a backend rejects with it. */
export function flameGpuProgram(request: GpuBackendRequest): GpuProgramSpec {
  if (request.pointTilingPlan) {
    assertGpuPointTilingCompatibility(
      request.pointTilingPlan,
      3,
      request.order,
      request.echo !== undefined,
    );
  }
  const packed = packGpuSystem({
    transforms: request.transforms,
    finalTransform: request.finalTransform,
    symmetry: {
      order: request.order,
      plane: request.plane,
      ...(request.blend !== undefined ? { blend: request.blend } : {}),
    },
    palette: request.palette,
    schedule: request.schedule ?? null,
    depthLift: request.depthLift ?? null,
  });
  const pointTiling = request.pointTilingPlan
    ? packGpuPointTiling(request.pointTilingPlan, packed.gearTable, NUM_CHAINS)
    : null;
  // itersPerInvocation starts at WARMUP_ITERATIONS: the FIRST dispatch this
  // backend ever runs is the warmup one (see buildFlameGpuResources), which
  // reads this very same Params field (warmup and accumulate are two
  // specializations of the same WGSL entry point). GpuFlameBackend.
  // accumulate() takes over rewriting it, once construction hands back a
  // backend whose `currentItersPerInvocation` already agrees with this value.
  return {
    label: "3D kernel",
    kernel: pointTiling
      ? buildFlameGpuPointTilingKernel(pointTilingGpuWgsl(pointTiling))
      : FLAME_GPU_KERNEL_WGSL,
    multiPartEmitters: packed.multiPartEmitters,
    params: packGpuParams({
      projection: request.projection,
      width: request.width,
      height: request.height,
      transformCount: packed.transformCount,
      baseTransformCount: packed.baseTransformCount,
      itersPerInvocation: WARMUP_ITERATIONS,
      colorMode: packed.colorMode,
      weighted: packed.weighted,
      hasFinal: packed.hasFinal,
      totalWeight: packed.totalWeight,
      numChains: NUM_CHAINS,
      echo: request.echo,
      echoPalette: request.echoColorLUT !== undefined,
      scheduleCount: packed.scheduleCount,
      scheduleDepth: packed.scheduleDepth,
      scheduleWeighted: packed.scheduleWeighted,
      scheduleTotalWeight: packed.scheduleTotalWeight,
      depthZ: packed.depthZ,
      chaosEnabled: packed.chaosRows !== null,
    }),
    paramsItersOffsetBytes: PARAMS_ITERS_OFFSET_BYTES,
    slots: packed.slots,
    colors: packed.colors,
    echoColors: request.echoColorLUT
      ? packGpuColorLUT(request.echoColorLUT)
      : undefined,
    chaosRows: packed.chaosRows ?? undefined,
    gearTable: pointTiling?.auxTable ?? packed.gearTable ?? undefined,
    pointTilingStateBytes: pointTiling?.stateBytes,
    chains: packGpuChains(NUM_CHAINS, request.seed),
    convertSnapshot: convertGpuHistogram,
    convertDisplay: convertGpuDisplayHistogram,
    width: request.width,
    height: request.height,
    displayWidth: request.displayWidth,
    displayHeight: request.displayHeight,
    progressiveFilterRadius: request.progressiveFilterRadius,
  };
}

/** The 4D twin of {@link flameGpuProgram}: `flame-gpu-4d.ts`'s program, the
 * kernel pinned against `accumulateFlame4`. Note the 4D dimension-named
 * readback converters over the shared x256 weighted layout. */
export function flameGpuProgram4(request: GpuBackendRequest4): GpuProgramSpec {
  if (request.pointTilingPlan) {
    assertGpuPointTilingCompatibility(
      request.pointTilingPlan,
      4,
      request.order,
      request.echo !== undefined,
    );
  }
  const packed = packGpuSystem4({
    transforms4: request.transforms4,
    finalTransform4: request.finalTransform4,
    symmetry: {
      order: request.order,
      plane: request.plane,
      twist: request.twist,
      ...(request.blend !== undefined ? { blend: request.blend } : {}),
    },
    color: request.color,
    schedule: request.schedule ?? null,
    depthLift: request.depthLift ?? null,
  });
  const pointTiling = request.pointTilingPlan
    ? packGpuPointTiling(request.pointTilingPlan, packed.gearTable, NUM_CHAINS)
    : null;
  // itersPerInvocation starts at WARMUP_ITERATIONS — same warmup contract as
  // the 3D factory above.
  return {
    label: "4D kernel",
    kernel: pointTiling
      ? buildFlameGpuPointTilingKernel4(pointTiling)
      : FLAME_GPU_KERNEL_4D_WGSL,
    multiPartEmitters: packed.multiPartEmitters,
    params: packGpuParams4({
      projection: request.projection,
      width: request.width,
      height: request.height,
      transformCount: packed.transformCount,
      baseTransformCount: packed.baseTransformCount,
      itersPerInvocation: WARMUP_ITERATIONS,
      weighted: packed.weighted,
      hasFinal: packed.hasFinal,
      totalWeight: packed.totalWeight,
      numChains: NUM_CHAINS,
      view: request.view,
      color: request.color,
      echo: request.echo,
      echoPalette: request.echoColorLUT !== undefined,
      rotorProjection: request.rotorProjection,
      cameraProjection: request.cameraProjection,
      scheduleCount: packed.scheduleCount,
      scheduleDepth: packed.scheduleDepth,
      scheduleWeighted: packed.scheduleWeighted,
      scheduleTotalWeight: packed.scheduleTotalWeight,
      depthZ: packed.depthZ,
      depthW: packed.depthW,
      chaosEnabled: packed.chaosRows !== null,
    }),
    paramsItersOffsetBytes: PARAMS4_ITERS_OFFSET_BYTES,
    slots: packed.slots,
    colors: packed.colors,
    echoColors: request.echoColorLUT
      ? packGpuColorLUT(request.echoColorLUT)
      : undefined,
    chaosRows: packed.chaosRows ?? undefined,
    gearTable: pointTiling?.auxTable ?? packed.gearTable ?? undefined,
    pointTilingStateBytes: pointTiling?.stateBytes,
    chains: packGpuChains4(NUM_CHAINS, request.seed),
    convertSnapshot: convertGpuHistogram4,
    convertDisplay: convertGpuDisplayHistogram4,
    width: request.width,
    height: request.height,
    displayWidth: request.displayWidth,
    displayHeight: request.displayHeight,
    progressiveFilterRadius: request.progressiveFilterRadius,
  };
}

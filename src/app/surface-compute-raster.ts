/**
 * The compute renderer's memory arithmetic: what a ray costs, the largest
 * frame a device may be asked for, how a raster is fitted or tiled to that,
 * the frame seed's dispatches, and the one plan of a frame's buffers. Pure:
 * device limits come in as numbers.
 */

import {
  SPHERE_INVERSION_JOINT_SAMPLES_MAX,
  SPHERE_INVERSION_POOL_RAY_MASK,
  sphereInversionJointStride,
  TRANSPORT_PATH_BYTES,
  transportLogDataBytes,
  transportLogIndexBytes,
  transportWorkBytes,
} from "../fractal/finite-transport-work";
import { SURFACE_GPU_SEED_WORKGROUP_SIZE } from "../fractal/surface-de-gpu";
import { SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH } from "./surface-compute-batches";
import { surfaceComputePins } from "./surface-compute-pins";
import { SURFACE_COMPUTE_TRANSPORT_POOL_SLOTS } from "./surface-compute-transport";

/**
 * A raster this device cannot allocate a frame's buffers for: past its
 * own `maxBufferSize`/`maxStorageBufferBindingSize`, or refused by the
 * allocator. Thrown BEFORE the kernels ever see it, because WebGPU does
 * not throw here on its own — an over-limit `createBuffer` returns an
 * INVALID buffer plus a validation error, and the first thing that
 * rejects is the staging `mapAsync`, whose "Invalid buffer" says nothing
 * about the size that caused it (the field report that found this, from a
 * 4x export).
 */
export class SurfaceComputeFrameSizeError extends Error {}

/** One dispatch of the frame seed: the pixel its workgroup (0, 0) starts at
 * and its 2D workgroup counts. */
export interface SurfaceComputeSeedDispatch {
  originX: number;
  originY: number;
  groupsX: number;
  groupsY: number;
}

/**
 * The frame seed's dispatches (`surface-de-gpu.ts`'s
 * `surfaceComputeSeedWgsl`, which writes `color`, `layer` and `states` on
 * the device) for a `width x height` raster: ONE 2D dispatch of
 * {@link SURFACE_GPU_SEED_WORKGROUP_SIZE}-square workgroups, tiled only
 * where a side would need more than the device's
 * `maxComputeWorkgroupsPerDimension` — 1,048,560 pixels a side at the spec
 * minimum, so every real raster is one tile. An empty raster needs none.
 * Pure, so the tiling arithmetic is unit-tested.
 */
export function surfaceComputeSeedDispatches(
  width: number,
  height: number,
  limits: { maxComputeWorkgroupsPerDimension: number },
): SurfaceComputeSeedDispatch[] {
  const edge = SURFACE_GPU_SEED_WORKGROUP_SIZE;
  const tile =
    Math.max(1, Math.floor(limits.maxComputeWorkgroupsPerDimension)) * edge;
  const dispatches: SurfaceComputeSeedDispatch[] = [];
  for (let originY = 0; originY < height; originY += tile) {
    for (let originX = 0; originX < width; originX += tile) {
      dispatches.push({
        originX,
        originY,
        groupsX: Math.ceil(Math.min(tile, width - originX) / edge),
        groupsY: Math.ceil(Math.min(tile, height - originY) / edge),
      });
    }
  }
  return dispatches;
}

/** Bytes the WIDEST per-ray buffer costs (the `vec4f` ray state) — the one
 * a device's buffer/binding ceilings bite first. It has no staging twin
 * since the march status side-channel landed: nothing reads it back. */
export const SURFACE_COMPUTE_RAY_STATE_BYTES = 16;

/** Bytes one ray costs in each of the eight per-ray buffers a frame holds.
 * The allocation ({@link surfaceComputeFrameLayout}) and the two totals
 * below read this one table. Authored lighting replaces color and
 * stagingColor by vec4f radiance; the six other buffers keep their frozen
 * layout. */
function rayBufferBytes(lighting: boolean) {
  const color = lighting ? 16 : 4;
  return {
    states: SURFACE_COMPUTE_RAY_STATE_BYTES,
    active: 4,
    color,
    layer: 4,
    status: 4,
    stagingStatus: 4,
    stagingColor: color,
    stagingLayer: 4,
  };
}

const sumOfRayBytes = (lighting: boolean): number =>
  Object.values(rayBufferBytes(lighting)).reduce((sum, b) => sum + b, 0);

/** Bytes of GPU buffer ONE ray costs a frame: 44. Was 36 immediately before
 * the background-composite sidecar; the earlier status-side-channel change
 * had cut 44 to 36 by trading the 16 B/ray states staging twin for a 4 B/ray
 * status side-channel and its own twin. */
export const SURFACE_COMPUTE_RAY_BYTES = sumOfRayBytes(false);

/** The same under authored lighting: 68. */
export const SURFACE_COMPUTE_LIGHTING_RAY_BYTES = sumOfRayBytes(true);

/** The optical transport's per-ray record: TWO vec4f — radiance.rgb +
 * residual, then status/failure/reason/generation. Allocated only under
 * the session's optics gate; the seed zeroes it per frame. */
export const SURFACE_COMPUTE_TRANSPORT_RECORD_BYTES = 32;

/** Byte count as MiB, for the size errors' messages. */
function mib(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

/**
 * The largest raster ONE frame may allocate for on a device with these
 * limits, in rays. `states` is both the widest per-ray buffer and a bound
 * STORAGE buffer, so it meets whichever ceiling is lower — and it is the
 * binding ceiling that decides, which is why the status side-channel's
 * cheaper readback (one 4 B/ray status buffer in place of the 16 B/ray
 * staging twin) cuts a frame's total commitment without moving this
 * bound. Pure so the arithmetic behind a refusal is unit-tested.
 *
 * DELIBERATELY NOT MET AGAINST {@link surfaceComputeMaxDispatchRays},
 * even though that one is the lower of the two on a spec-minimum device:
 * a frame's rays are a MEMORY question and a dispatch's are a
 * SUBMISSION-SHAPE one, and folding the smaller in here would make a 4K
 * pane (8.3M rays, inside a spec-minimum 128 MiB binding) fit one rung
 * softer for a ceiling no single piece of work has to meet. Every
 * dispatch this loop issues is sized at its own site, and clamps there.
 */
export function surfaceComputeMaxFrameRays(limits: {
  maxBufferSize: number;
  maxStorageBufferBindingSize: number;
}): number {
  const widest = Math.min(
    limits.maxBufferSize,
    limits.maxStorageBufferBindingSize,
  );
  return Math.max(1, Math.floor(widest / SURFACE_COMPUTE_RAY_STATE_BYTES));
}

/**
 * Rays one CAPTURE tile may cost, however much the device would allow. A
 * frame's buffers are 44 B/ray and its host mirrors another ~28 B/ray, so
 * an untiled 4x export of a 1920x1057 pane (32.5M rays) commits ~1.43 GB
 * of GPU memory plus its host mirrors and reads back up to 130 MB of ray status per march sweep
 * (a flat 520 MB of ray STATE before the status side-channel) — a device
 * that reports gigabytes of `maxBufferSize` will still refuse or thrash.
 * At this cap a tile is ~176 MB of GPU buffers, comfortably above the live
 * rasters the same code paths run all session (a 1920x1057 pane is 2.0M
 * rays), so tiling costs an export nothing it was not already paying per
 * frame.
 */
export const SURFACE_COMPUTE_MAX_TILE_RAYS = 4_000_000;

/**
 * Rows per capture tile: as tall a band as {@link
 * SURFACE_COMPUTE_MAX_TILE_RAYS} and the device's own ceiling allow,
 * BALANCED across the tiles it takes (so the last band is never a
 * one-row remainder, and the export modal's per-tile progress advances
 * evenly). Full-width bands on purpose — rows are the raster's own
 * contiguous unit, so a tile's pixels land in the assembled image with
 * one `set`. Floored at ONE row, which no real device can refuse: an
 * export row is at most EXPORT_MAX_LONG_SIDE rays (~131 KB of ray
 * state) against a `maxStorageBufferBindingSize` whose SPEC MINIMUM is
 * 128 MiB. Real light works in square blocks of pixels: given their side, every
 * band starts on one's edge, as they lie in the whole image. A band that is
 * traced with rows `beyond` its own ({@link surfaceComputeLensRows}) leaves room
 * for them, but has no fewer of its own, or the export would hardly get on.
 * Pure so the bound is unit-tested.
 */
export function surfaceComputeTileRows(
  width: number,
  height: number,
  maxFrameRays: number,
  block = 1,
  beyond = 0,
): number {
  const cap = Math.max(
    1,
    Math.min(maxFrameRays, SURFACE_COMPUTE_MAX_TILE_RAYS),
  );
  const fits = Math.max(1, Math.floor(cap / Math.max(1, width)));
  if (fits >= height) return height;
  const perTile = Math.max(1, fits - 2 * beyond, Math.min(fits, beyond));
  const rows = Math.ceil(height / Math.ceil(height / perTile));
  const up = Math.ceil(rows / block) * block;
  return up <= perTile ? up : Math.floor(rows / block) * block || rows;
}

/**
 * Shrink a raster to fit a device's own frame ceiling, keeping its
 * aspect. The live pane cannot tile the way a capture can — one frame IS the
 * image — so an enormous drawing buffer (a hidpi 5K desktop) that would
 * overrun {@link surfaceComputeMaxFrameRays} traces slightly soft and
 * blits up, the preview tier's own mechanism, instead of failing to
 * allocate. Pure so the fit is unit-tested.
 */
export function fitSurfaceComputeRaster(
  width: number,
  height: number,
  maxFrameRays: number,
): { width: number; height: number } {
  if (width * height <= maxFrameRays) return { width, height };
  const s = Math.sqrt(maxFrameRays / (width * height));
  let w = Math.max(1, Math.floor(width * s));
  let h = Math.max(1, Math.floor(height * s));
  if (w * h > maxFrameRays) {
    // Only reachable for a ceiling below one row or column of the raster
    // — no real device — but the fit has to hold there too.
    w = Math.max(1, Math.min(w, Math.floor(maxFrameRays / h)));
    h = Math.max(1, Math.min(h, Math.floor(maxFrameRays / w)));
  }
  return { width: w, height: h };
}

/** Bytes one ray costs in EACH joint-pool sample arena: states 16 + color
 * 4 + layer 4 + transport record 32 (the four per-ray buffers the
 * transport reads or writes; the joint pool is refused for lit sessions,
 * whose color is 16). */
export const SURFACE_COMPUTE_JOINT_RAY_BYTES = 16 + 4 + 4 + 32;

/**
 * THE JOINT POOL'S ARENA CEILING: the most bytes a frame's per-sample
 * arenas may hold, all samples together. A sphere-inversion glass sample's
 * transport is paced by its longest serial traces, not by the device's
 * width, so a supersampled frame queues every sample's glass rays into ONE
 * pool (finite-transport-work.ts's joint pool) and their drains overlap —
 * but only where every sample's per-ray state fits beside the pool's own
 * slots. 64 MiB holds the 8-sample app settle at 512x288 (66 MB with the
 * stride's rounding) and the envelope's 4-sample settle with room; with
 * the pool's 36.8 MiB it stays inside the envelope's 128 MiB of
 * additional state. An export raster past it keeps one pool per sample —
 * its line already passes that way.
 */
export const SURFACE_COMPUTE_JOINT_ARENA_BYTES = 64 * 1024 * 1024;

/** The joint pool's arena bytes, all samples together, for a supersampled
 * glass frame of `rays` at `samples` — or 0 where the frame keeps one pool
 * per sample by the size rules: the ceiling above, the device's binding
 * and buffer limits (the transport records are the widest arena) and the
 * pool word's ray field. The session-kind rules (adaptive glass, unlit,
 * unbudgeted) are the renderer's. Pure apart from `?surfacesijoint=0`. */
export function surfaceComputeJointArenaBytes(
  rays: number,
  samples: number,
  limits: { maxStorageBufferBindingSize: number; maxBufferSize: number },
): number {
  if (
    surfaceComputePins().siJointOff ||
    samples <= 1 ||
    samples > SPHERE_INVERSION_JOINT_SAMPLES_MAX
  )
    return 0;
  const arenaRays = samples * sphereInversionJointStride(rays);
  const bytes = arenaRays * SURFACE_COMPUTE_JOINT_RAY_BYTES;
  const widest = arenaRays * SURFACE_COMPUTE_TRANSPORT_RECORD_BYTES;
  return arenaRays > SPHERE_INVERSION_POOL_RAY_MASK ||
    bytes > SURFACE_COMPUTE_JOINT_ARENA_BYTES ||
    widest > limits.maxStorageBufferBindingSize ||
    widest > limits.maxBufferSize
    ? 0
    : bytes;
}

/** One per-frame buffer: what `createBuffer` is handed. */
export interface SurfaceComputeBufferSpec {
  label?: string;
  size: number;
  usage: GPUBufferUsageFlags;
}

/** What of a session decides which per-frame buffers exist and how wide. */
export interface SurfaceComputeFrameGates {
  lighting: boolean;
  optics: boolean;
  /** Processed paths per continuation submission; 0 is uninterrupted. */
  chunkPaths: number;
  /** The sphere-inversion refill pool is live. */
  adaptiveSchedule: boolean;
  /** The pending chain's replay log is live. */
  transportLog: boolean;
}

export type SurfaceComputeFrameBufferName =
  | keyof ReturnType<typeof rayBufferBytes>
  | "transportState"
  | "transportStatus"
  | "stagingTransportStatus"
  | "transportWork"
  | "stagingTransportRunning"
  | "transportLogIndex"
  | "transportLogData";

export interface SurfaceComputeFrameLayout {
  rays: number;
  /** Supersamples the per-ray arenas hold (the joint pool's; 1 = one). */
  sampleSlots: number;
  /** Rays per sample in the arenas: `rays` for one slot, else rounded up
   * to the joint stride alignment. */
  sampleStride: number;
  /** Every buffer of the set, in creation order. */
  buffers: [SurfaceComputeFrameBufferName, SurfaceComputeBufferSpec][];
}

/**
 * The buffers one frame allocates for `rays` pixels: the allocation's only
 * definition, pure so 3D, 4D, lit, optical and joint plans are tested without
 * a device.
 */
export function surfaceComputeFrameLayout(
  rays: number,
  sampleSlots: number,
  gates: SurfaceComputeFrameGates,
): SurfaceComputeFrameLayout {
  // The joint pool's arenas (finite-transport-work.ts): the four per-ray
  // buffers the transport reads or writes hold `sampleSlots` samples at a
  // 256-byte-aligned stride. One slot is today's exact allocation.
  const sampleStride =
    sampleSlots > 1 ? sphereInversionJointStride(rays) : rays;
  const arenaRays = sampleSlots * sampleStride;
  const bytes = rayBufferBytes(gates.lighting);
  const { STORAGE, COPY_DST, COPY_SRC, MAP_READ } = GPUBufferUsage;
  // The states buffer is no longer a COPY_SRC — nothing reads it back.
  // The host's per-sweep question is one field of it, and the march
  // answers that directly through `status`.
  const buffers: SurfaceComputeFrameLayout["buffers"] = [
    ["states", { size: arenaRays * bytes.states, usage: STORAGE | COPY_DST }],
    ["active", { size: rays * bytes.active, usage: STORAGE | COPY_DST }],
    [
      "color",
      {
        size: arenaRays * bytes.color,
        usage: STORAGE | COPY_DST | COPY_SRC,
      },
    ],
    [
      "layer",
      {
        size: arenaRays * bytes.layer,
        usage: STORAGE | COPY_DST | COPY_SRC,
      },
    ],
    ["status", { size: rays * bytes.status, usage: STORAGE | COPY_SRC }],
    [
      "stagingStatus",
      { size: rays * bytes.stagingStatus, usage: MAP_READ | COPY_DST },
    ],
    [
      "stagingColor",
      { size: rays * bytes.stagingColor, usage: MAP_READ | COPY_DST },
    ],
    [
      "stagingLayer",
      { size: rays * bytes.stagingLayer, usage: MAP_READ | COPY_DST },
    ],
  ];
  // The optical transport's per-frame state: the per-ray record pair
  // (seed-zeroed on device) and its 4 B/ray status side-channel. Both
  // exist exactly when the session's optics gate is live — a classic
  // session allocates none of it.
  if (gates.optics) {
    buffers.push(
      [
        "transportState",
        {
          size: arenaRays * SURFACE_COMPUTE_TRANSPORT_RECORD_BYTES,
          usage: STORAGE | COPY_DST | COPY_SRC,
        },
      ],
      ["transportStatus", { size: rays * 4, usage: STORAGE | COPY_SRC }],
      [
        "stagingTransportStatus",
        { size: rays * 4, usage: MAP_READ | COPY_DST },
      ],
    );
    if (gates.chunkPaths > 0) {
      buffers.push(
        [
          "transportWork",
          {
            label: "si-transport-work",
            size: transportWorkBytes(
              Math.min(
                rays,
                gates.adaptiveSchedule
                  ? SURFACE_COMPUTE_TRANSPORT_POOL_SLOTS
                  : SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH,
              ),
              TRANSPORT_PATH_BYTES,
            ),
            usage: STORAGE | COPY_DST | COPY_SRC,
          },
        ],
        [
          "stagingTransportRunning",
          {
            label: "si-transport-running",
            size: 4,
            usage: MAP_READ | COPY_DST,
          },
        ],
      );
    }
    if (gates.transportLog) {
      // THE PENDING CHAIN'S REPLAY LOG: one index word per pool slot
      // (host-written, all-unarmed until the pool arms a slot) and the
      // log slots' two regions each (kernel-written only). The pool's
      // arming rule is the tail: the queue drains while the frame's
      // long traces are still live, and those are the chains the log
      // exists for.
      buffers.push(
        [
          "transportLogIndex",
          {
            label: "si-transport-log-index",
            size: transportLogIndexBytes(SURFACE_COMPUTE_TRANSPORT_POOL_SLOTS),
            usage: STORAGE | COPY_DST,
          },
        ],
        [
          "transportLogData",
          {
            label: "si-transport-log-data",
            size: transportLogDataBytes(),
            usage: STORAGE,
          },
        ],
      );
    }
  }
  return { rays, sampleSlots, sampleStride, buffers };
}

/** Why a device cannot allocate a `rays`-ray frame at all, or null when it
 * fits its ceilings ({@link surfaceComputeMaxFrameRays}). */
export function surfaceComputeFrameSizeRefusal(
  rays: number,
  limits: { maxBufferSize: number; maxStorageBufferBindingSize: number },
): string | null {
  const cap = surfaceComputeMaxFrameRays(limits);
  if (rays <= cap) return null;
  return (
    `Surface compute: a ${String(rays)}-ray frame needs a ` +
    `${mib(rays * SURFACE_COMPUTE_RAY_STATE_BYTES)} ray-state buffer, ` +
    `past this device's limits (maxStorageBufferBindingSize ` +
    `${mib(limits.maxStorageBufferBindingSize)}, maxBufferSize ` +
    `${mib(limits.maxBufferSize)}) — at most ${String(cap)} rays fit`
  );
}

/** What an allocation the device refused says, naming the size. */
export function surfaceComputeAllocationFailure(
  rays: number,
  lighting: boolean,
  cause: string,
): string {
  return (
    `Surface compute: allocating a ${String(rays)}-ray frame ` +
    `(${mib(rays * (lighting ? SURFACE_COMPUTE_LIGHTING_RAY_BYTES : SURFACE_COMPUTE_RAY_BYTES))} of buffers) failed: ` +
    cause
  );
}

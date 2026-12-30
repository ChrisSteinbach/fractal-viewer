/**
 * The optical transport of one compute frame: what a session's transport is,
 * what it carries between frames, and the replay lane's GPU side — its
 * buffers, submissions and readbacks. The scheduling itself is
 * `surface-compute-transport.ts`'s.
 */

import {
  resolveSphereInversionTransportChunkPaths,
  SPHERE_INVERSION_JOINT_SAMPLES_MAX,
  SPHERE_INVERSION_JOINT_STRIDE_OFFSET,
  SPHERE_INVERSION_POOL_RAY_MASK,
  sphereInversionPoolWord,
} from "../look/finite-transport-work";
import {
  packSurfaceGpuShade,
  type SurfaceGpuShadeParams,
} from "../distance/surface-de-gpu-shade";
import { SURFACE_GPU_TRANSPORT_MAX_PROCESSED_PATHS } from "../distance/surface-de-gpu-layout";
import { DIELECTRIC_REPLAY_PASSES } from "../look/surface-dielectric";
import { gpuDone } from "../browser/gpu-wait";
import type { SurfaceComputeFrameBuffers } from "./surface-compute-frame-buffers";
import { surfaceComputePins } from "./surface-compute-pins";
import { SURFACE_COMPUTE_RAY_STATE_BYTES } from "./surface-compute-raster";
import type { SurfaceComputeReadback } from "./surface-compute-readback";
import type {
  SurfaceComputeStaging,
  SurfaceComputeSubmissions,
} from "./surface-compute-submissions";
import {
  isSphereInversionTarget,
  type SurfaceComputeAnyTarget,
} from "./surface-compute-target";
import {
  type newTransportTally,
  runTransportBatches,
  runTransportPool,
  type TransportPrediction,
} from "./surface-compute-transport";
import type { JointTransportJob } from "./surface-compute-types";

/** A session's transport, frozen at create. */
export interface SurfaceComputeTransportGates {
  /** The session's optics gate — the wire's own state, frozen at create
   * like the materials it derives from. */
  optics: boolean;
  /** Processed paths per continuation submission (0: uninterrupted). */
  chunkPaths: number;
  /** The adaptive transport schedule is live (the init field's doc). */
  adaptiveSchedule: boolean;
  /** The pending chain's replay log ON (init.transportLogOn): the pool
   * arms log slots, pins pending chains to their slot, and binds the two
   * log buffers the kernel's generated text expects. */
  logOn: boolean;
  /** The backend whose continuation `chunkPaths` is. */
  chunkBackend: "sphereInversion" | null;
  maxProcessed: number;
}

export function surfaceComputeTransportGates(init: {
  target: SurfaceComputeAnyTarget;
  transportPipeline: GPUComputePipeline | null;
  sphereInversionTransportChunkPaths?: number;
  sphereInversionAdaptiveSchedule?: boolean;
  transportLogOn?: boolean;
  transportMaxPaths?: number;
}): SurfaceComputeTransportGates {
  const optics = init.transportPipeline !== null;
  const siChunk = optics && isSphereInversionTarget(init.target);
  const chunkPaths = siChunk
    ? resolveSphereInversionTransportChunkPaths(
        init.sphereInversionTransportChunkPaths,
      )
    : 0;
  const adaptiveSchedule =
    siChunk && chunkPaths > 0 && init.sphereInversionAdaptiveSchedule === true;
  const logOn = siChunk && chunkPaths > 0 && init.transportLogOn === true;
  const chunkBackend = chunkPaths === 0 ? null : ("sphereInversion" as const);
  // The shader uses the same limit for path and interface counts.
  const maxProcessed =
    init.transportMaxPaths ?? SURFACE_GPU_TRANSPORT_MAX_PROCESSED_PATHS;
  return {
    optics,
    chunkPaths,
    adaptiveSchedule,
    logOn,
    chunkBackend,
    maxProcessed,
  };
}

/** What a session's transport carries from one frame to the next. */
export class SurfaceComputeTransportHistory {
  /** Monotonic across frames and AA samples; never reused for a new batch. */
  private generation = 0;
  /** The speculative replay passes' PREDICTION (the pool's doc): the last
   * completed transport pool's raster and, per pixel that went pending, the
   * deepest replay pass it reached. */
  prediction: TransportPrediction | null = null;

  nextGeneration(): number {
    const generation = ++this.generation;
    if (generation > 0xffffffff)
      throw new Error(
        "Surface compute: finite continuation generation exhausted",
      );

    return generation;
  }
}

/** What one frame's transport lane runs over. */
export interface SurfaceComputeTransportLane {
  gates: SurfaceComputeTransportGates;
  history: SurfaceComputeTransportHistory;
  device: GPUDevice;
  submissions: SurfaceComputeSubmissions;
  staging: SurfaceComputeStaging;
  readback: SurfaceComputeReadback;
  pipeline: GPUComputePipeline;
  /** The session's buffers, and the ones this sample traces into (a joint
   * sample's arena groups over the same buffers). */
  frameBuffers: SurfaceComputeFrameBuffers;
  buffers: SurfaceComputeFrameBuffers;
  opticsMapsBuf: GPUBuffer | null;
  shadeBuf: GPUBuffer;
  /** The frame's shade block, re-packed per replay pass. */
  shadeParams: SurfaceGpuShadeParams;
  rays: number;
  width: number;
  height: number;
  sampleIndex: number;
  jointStride: number;
  joint: JointTransportJob | undefined;
  /** The hit rays whose glass this frame still owes. */
  transportQueue: number[];
  maxDispatchRays: number;
  fenceMs: number;
  tally: ReturnType<typeof newTransportTally>;
  endTail: (() => boolean) | undefined;
  /** The renderer's cancellation boundary, asked after every await. */
  cancelled: () => boolean;
  expired: () => boolean;
  present: (done: number, total: number) => Promise<boolean>;
  trace: (line: string) => void;
}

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
export async function runSurfaceComputeTransport(
  lane: SurfaceComputeTransportLane,
): Promise<{ truncated: boolean } | null> {
  const {
    gates,
    history,
    device,
    submissions,
    staging,
    readback,
    pipeline: transportPipeline,
    frameBuffers,
    buffers,
    rays,
    width,
    height,
    sampleIndex,
    jointStride,
    joint,
    transportQueue,
    maxDispatchRays,
    fenceMs,
    tally,
    cancelled: frameCancelled,
    expired,
    present,
    trace: tr,
  } = lane;
  if (
    (transportQueue.length === 0 && (joint?.words.length ?? 0) === 0) ||
    buffers.transportStatus === undefined ||
    buffers.stagingTransportStatus === undefined
  )
    return { truncated: false };

  const transportBuffers = {
    status: buffers.transportStatus,
    stagingStatus: buffers.stagingTransportStatus,
  };

  const replay = {
    rays,
    transportQueue,
    maxDispatchRays,
    maxProcessed: gates.maxProcessed,
    chunkPaths: gates.chunkPaths,
    fenceMs,
    tr,
    tally,
  };
  const checks = { frameCancelled, expired, present };
  if (gates.adaptiveSchedule) {
    const work = buffers.transportWork;
    if (!work)
      throw new Error("Surface compute: transport pool buffers missing");
    const transportLogIndex = buffers.transportLogIndex;
    if (joint) {
      const opticsMaps = lane.opticsMapsBuf;
      if (!opticsMaps)
        throw new Error("Surface compute: joint pool lost its optics lanes");
      const jitters = new Float32Array(SPHERE_INVERSION_JOINT_SAMPLES_MAX * 4);
      joint.jitters.forEach(([x, y], i) => {
        jitters[i * 4] = x;
        jitters[i * 4 + 1] = y;
      });
      device.queue.writeBuffer(
        opticsMaps,
        opticsMaps.size - jitters.byteLength,
        jitters,
      );
      staging.add(jitters.byteLength);
    }

    const generation = history.nextGeneration();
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
        previous: history.prediction,
        endTail: lane.endTail,
        logSlots:
          gates.logOn && transportLogIndex ? transportLogIndex.size / 4 : 0,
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
          if (
            !(await submissions.stageDispatch(width, 0, words)) ||
            frameCancelled()
          )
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
          staging.write(work, header);
          const { t0 } = submissions.submit(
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
            await readback.staging(transportBuffers.stagingStatus, width * 4),
          );
          if (frameCancelled()) return null;
          staging.fenced();
          const wallMs = performance.now() - t0;

          return { statusCopy, wallMs };
        },
      },
    );
    if (!pooled || frameCancelled()) return null;
    history.prediction = pooled.prediction;
    return { truncated: pooled.truncated };
  } else {
    const work = buffers.transportWork;
    const runningReadback = buffers.stagingTransportRunning;
    if (gates.chunkPaths > 0 && (!work || !runningReadback))
      throw new Error(
        "Surface compute: transport continuation buffers missing",
      );
    let generation = 0;

    const fixed = await runTransportBatches(
      {
        ...replay,
        sphereInversion: gates.chunkBackend === "sphereInversion",
        continuation: !!work,
      },
      {
        ...checks,
        beginPass: (transportPass) => {
          // The pass word is the one per-pass quantity: re-pack the SAME
          // uniform the frame staged (240/256 B against a full pass of
          // traces).
          staging.write(
            lane.shadeBuf,
            packSurfaceGpuShade({
              ...lane.shadeParams,
              transport: [transportPass, DIELECTRIC_REPLAY_PASSES],
            }),
          );
        },
        beginBatch: async (slice) => {
          if (
            !(await submissions.stageDispatch(slice.length, 0, slice)) ||
            frameCancelled()
          )
            return false;
          if (work) generation = history.nextGeneration();
          return true;
        },
        dispatch: async ({ offset, count, chunk }) => {
          if (work) {
            staging.write(
              work,
              new Uint32Array([
                chunk === 0 ? 1 : 0,
                0,
                generation,
                count,
                gates.chunkPaths,
                0,
                0,
                0,
              ]),
            );
          }
          const { t0 } = submissions.submit(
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
              await readback.staging(runningReadback, 4),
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
          staging.fenced();
          // Finite timing includes the completing map, not merely submit
          // or a preceding fence. Keep one observation per real chunk.
          const wallMs = performance.now() - t0;

          return { running, wallMs };
        },
        statuses: async (count) =>
          new Uint32Array(
            await readback.staging(transportBuffers.stagingStatus, count * 4),
          ),
      },
    );
    if (!fixed || frameCancelled()) return null;
    return { truncated: fixed.truncated };
  }
}

/** A joint frame's earlier samples queue their glass rays for the last
 * sample's pool, as global rays over the arenas. */
export function queueSurfaceComputeJointRays(
  joint: JointTransportJob,
  transportQueue: readonly number[],
  sampleIndex: number,
  jointStride: number,
): void {
  for (const ray of transportQueue)
    joint.words.push(
      sphereInversionPoolWord(sampleIndex * jointStride + ray, 0, false),
    );
}

/** The transport lines of a frame that ran its own lane (`ran`) or a joint
 * pool. */
export function traceSurfaceComputeTransport(
  tr: (line: string) => void,
  tally: ReturnType<typeof newTransportTally>,
  ran: boolean,
  /** The joint job whose pool this frame ran, if it did. */
  joint: JointTransportJob | undefined,
  sampleIndex: number,
): void {
  if (ran) {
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
  if (joint) {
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
}

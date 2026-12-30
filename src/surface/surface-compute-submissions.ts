/**
 * How a frame's work reaches the queue: the bytes staged since the last fence,
 * the timestamp slots, and the group a fence closes. NO SUBMISSION MAY OUTRUN
 * A WATCHDOG: every dispatch is its own. Cancellation is the renderer's; this
 * asks it after each await and stops.
 */

import { gpuDone } from "../browser/gpu-wait";
import { surfaceComputeFenceGroupStagedFull } from "./surface-compute-batches";
import type { SurfaceComputeClock } from "./surface-compute-clock";
import {
  type SurfaceComputeCopyAfter,
  surfaceComputeDispatchCommands,
} from "./surface-compute-commands";
import type { SurfaceComputeReadback } from "./surface-compute-readback";
import type {
  PendingDispatch,
  PendingDispatchBase,
  SurfaceDispatchSchedule,
} from "./surface-compute-schedule";
import { SURFACE_COMPUTE_TS_QUERY_CAPACITY } from "./surface-compute-timing";

/**
 * Bytes a frame has put through `queue.writeBuffer`/`writeTexture` since the
 * last fence — the fence group's second closing rule
 * ({@link surfaceComputeFenceGroupStagedFull}). Everything a frame stages goes
 * through {@link SurfaceComputeStaging.write} or adds itself.
 */
export class SurfaceComputeStaging {
  bytes = 0;

  constructor(private readonly queue: GPUQueue) {}

  write(
    buffer: GPUBuffer,
    data: ArrayBuffer | ArrayBufferView<ArrayBuffer>,
  ): void {
    this.queue.writeBuffer(buffer, 0, data);
    this.bytes += data.byteLength;
  }

  /** Bytes staged by another writer. */
  add(bytes: number): void {
    this.bytes += bytes;
  }

  /** A fence released everything staged ahead of it. */
  fenced(): void {
    this.bytes = 0;
  }
}

/** What one frame's submissions go by, fixed when its sweep begins. */
export interface SurfaceComputeSubmissionFrame {
  device: GPUDevice;
  clock: SurfaceComputeClock;
  readback: SurfaceComputeReadback;
  staging: SurfaceComputeStaging;
  schedule: SurfaceDispatchSchedule;
  /** The renderer's cancellation boundary, asked after every await. */
  cancelled: () => boolean;
  /** The pass-duration instrument was present, unbroken and unpinned at
   * frame start. */
  instrumented: boolean;
  /** The `?surfacets` pin, as read at frame start. */
  tsPin: boolean | null;
  /** A trace sink is installed. */
  tracing: boolean;
  trace: (line: string) => void;
  /** One dispatch's params block, packed but not yet staged. */
  params: (itemCount: number, steps: number) => ArrayBuffer;
  paramsBuf: GPUBuffer;
  /** The frame's ray list. */
  active: GPUBuffer;
  /** Present a partial picture if one is due; false when cancelled. */
  present: () => Promise<boolean>;
}

/**
 * One frame's dispatches: each its own submission, fenced in groups whose one
 * measurement goes to the schedule.
 */
export class SurfaceComputeSubmissions {
  /** Dispatches submitted by {@link queue}. */
  passes = 0;
  private pending: PendingDispatch[] = [];
  /** `performance.now()` at the group's FIRST submit — the group's wall
   * clock is measured from there across the one fence, so it is the
   * honest "time the frame spent on this group". */
  private groupStart = 0;
  // The pass-duration instrument's slot cursor and the open group's
  // first slot — two per instrumented pass, reset after each group's
  // read ({@link SURFACE_COMPUTE_TS_QUERY_CAPACITY} bounds them).
  private tsNext = 0;
  private tsGroupStartSlot = -1;

  constructor(private readonly frame: SurfaceComputeSubmissionFrame) {}

  private get tracing(): boolean {
    return this.frame.tracing;
  }

  /** Submit one dispatch over `count` items, outside any group. */
  submit(
    pipeline: GPUComputePipeline,
    bindGroup: GPUBindGroup,
    count: number,
    copyAfter?: SurfaceComputeCopyAfter,
  ): { t0: number; tsSlot: number } {
    const { device, clock, instrumented } = this.frame;
    // The pass-duration instrument: a begin/end timestamp pair for THIS
    // pass in the next two free slots of the session's query set. The
    // pairs are RESOLVED LATER — one `resolveQuerySet` per fence group,
    // in its own submission after the group's fence resolves
    // ({@link flush}), never inside this one. MEASURED (Chrome/Dawn on
    // this machine's RX 7900 XTX): a resolve riding the pass's OWN
    // submission zeroes every later pass's readings — even within one
    // fence group — while one resolve after the fence reads every pair
    // correctly; `docs/surface-compute-renderer.md` carries the
    // isolation matrix. A pass that does not fit the capacity (a
    // pin-built group past {@link SURFACE_COMPUTE_TS_QUERY_CAPACITY})
    // gets -1 and prices its group from the wall currency instead.
    const instrument = instrumented ? clock.instrument : null;
    const timed =
      instrument !== null &&
      this.tsNext + 2 <= SURFACE_COMPUTE_TS_QUERY_CAPACITY
        ? { querySet: instrument.querySet, slot: this.tsNext }
        : null;
    if (timed) this.tsNext += 2;
    const encoder = surfaceComputeDispatchCommands(
      device,
      pipeline,
      bindGroup,
      count,
      timed,
      copyAfter,
    );
    const t0 = performance.now();
    device.queue.submit([encoder.finish()]);
    return { t0, tsSlot: timed ? timed.slot : -1 };
  }

  /** Submit one dispatch into the current group. Returns false only
   * when the frame was cancelled during the session's one-time fence
   * calibration. */
  async queue(
    pipeline: GPUComputePipeline,
    bindGroup: GPUBindGroup,
    count: number,
    record: PendingDispatchBase,
    copyAfter?: SurfaceComputeCopyAfter,
  ): Promise<boolean> {
    const { device, clock, cancelled, staging } = this.frame;
    const calibration = await clock.calibrate(
      device.queue,
      () => this.submit(pipeline, bindGroup, 0).t0,
      cancelled,
      this.frame.trace,
    );
    if (calibration === "cancelled") return false;
    // Each probe paid a real fence, so nothing staged before them is
    // still outstanding.
    if (calibration === "measured") staging.fenced();
    if (cancelled()) return false;
    const { t0, tsSlot } = this.submit(pipeline, bindGroup, count, copyAfter);
    if (this.pending.length === 0) {
      this.groupStart = t0;
      this.tsGroupStartSlot = tsSlot;
    }
    this.pending.push({ ...record, ts: tsSlot });
    this.passes++;
    // WRITTEN AT SUBMIT, NOT AT THE FENCE, and that is the whole of why
    // it exists. Every other number a frame records is taken in
    // `flush` when `onSubmittedWorkDone` RESOLVES, so a submission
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
    if (this.tracing) {
      const detail =
        record.kind === "march"
          ? `steps=${record.steps}`
          : `isFree=${record.free}`;
      this.frame.trace(
        `${record.kind} SUBMIT len=${count} ${detail} ahead=${this.pending.length - 1} predicted=${this.frame.schedule.predictedWorkMs(this.pending).toFixed(1)}`,
      );
    }
    return true;
  }

  /**
   * Fence the group, then hand its ONE measurement to the models the
   * dispatches behind it belong to. Returns false when the frame was
   * cancelled (the caller returns null, exactly as a null dispatch
   * timing used to mean).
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
  async flush(): Promise<boolean> {
    if (this.pending.length === 0) return true;
    const { device, clock, readback, cancelled, schedule } = this.frame;
    const { tsPin } = this.frame;
    const instrumented =
      this.frame.instrumented &&
      (tsPin === true || clock.readsClock) &&
      this.pending.every((d) => d.ts >= 0) &&
      this.tsGroupStartSlot >= 0;
    await gpuDone(device.queue, device.queue.onSubmittedWorkDone());
    if (cancelled()) {
      return false;
    }
    let memberGpuMs: number[] | null = null;
    const instrument = clock.instrument;
    if (instrumented && instrument !== null) {
      try {
        // One resolve+copy submission for the group's pairs, then the
        // map. AFTER the fence by measurement (the same-submission
        // resolve zeroes later readings); the map's completion is
        // event-driven where the fence is, so the group pays one fence
        // plus a sub-ms resolve on this class of stack.
        memberGpuMs = await readback.passDurations(
          instrument,
          this.tsGroupStartSlot,
          this.pending.length,
        );
      } catch {
        // One failed readback ends the instrument for the session; a
        // rejected `mapAsync` always leaves the buffer unmapped, so no
        // wedge is left behind.
        clock.breakInstrument();
        memberGpuMs = null;
        this.frame.trace(
          "ts readback failed; wall currency for the rest of the session",
        );
      }
    }

    if (cancelled()) return false;
    this.tsNext = 0;
    this.tsGroupStartSlot = -1;
    const group = this.pending;
    this.pending = [];
    // The fence released everything staged ahead of it.
    this.frame.staging.fenced();
    schedule.measure({
      group,
      wallMs: performance.now() - this.groupStart,
      memberGpuMs,
      fenceMs: clock.fenceMs ?? 0,
    });
    return true;
  }

  /** Whether the open group should be fenced before more joins it. */
  closed(): boolean {
    return this.frame.schedule.groupClosed(
      this.pending,
      this.frame.staging.bytes,
      performance.now(),
    );
  }

  /**
   * Stage one dispatch's params block and ray list — fencing the open
   * group FIRST when adding them would carry its staged bytes to
   * {@link SURFACE_COMPUTE_FENCE_GROUP_STAGED_BYTES}, so a raster-sized
   * list never joins a group already holding staging (the rule's
   * pre-check; `groupClosed` is its post-check). An empty group is never
   * fenced here, so an oversized dispatch still goes out, alone. Returns
   * false when the frame was cancelled during that fence or its present.
   */
  async stageDispatch(
    itemCount: number,
    steps: number,
    list: Uint32Array<ArrayBuffer>,
  ): Promise<boolean> {
    const { cancelled, staging } = this.frame;
    if (cancelled()) return false;
    const params = this.frame.params(itemCount, steps);
    const nextBytes = params.byteLength + list.byteLength;
    if (
      surfaceComputeFenceGroupStagedFull(
        this.pending.length,
        staging.bytes,
        nextBytes,
      )
    ) {
      this.frame.trace(`fence staged=${staging.bytes} next=${nextBytes}`);
      if (!(await this.flush())) return false;
      if (!(await this.frame.present())) return false;
    }
    staging.write(this.frame.paramsBuf, params);
    staging.write(this.frame.active, list);
    return true;
  }
}

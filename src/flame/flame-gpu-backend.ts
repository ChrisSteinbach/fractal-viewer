/**
 * The WebGPU flame-accumulation backend's BROWSER side: plugs
 * `chaos-gpu.ts`'s pure packing/planning/conversion layer into the flame
 * worker session's {@link FlameAccumBackend} seam (`flame-accum-backend.ts`).
 * `flame-worker.ts` wires {@link createGpuFlameBackend} in as that seam's
 * `createGpuBackend` factory, so everything here runs INSIDE the flame
 * worker — `navigator.gpu` below is the `WorkerNavigator`'s, not the main
 * thread's (see that module's own doc for why `self`/`navigator` aren't
 * typed via the `webworker` lib in this project).
 *
 * Structurally this is the GPU flame-accumulation spike's driver
 * (`docs/flame-gpu-accumulation-spike.md`), on `chaos-gpu.ts`'s committed
 * layouts.
 *
 * This module owns the device and every live submission: acquisition, the
 * {@link GpuFlameBackend} class, its operation count and its deferred
 * teardown. What a program is per dimension is `flame-gpu-program.ts`
 * ({@link createGpuFlameBackend} takes the 3D one, {@link
 * createGpuFlameBackend4} the 4D one, pinned against `accumulateFlame4`);
 * building its GPU objects is `flame-gpu-resources.ts`; the adaptive gather
 * is `flame-gpu-adaptive-pass.ts`. All of those are dimension-agnostic apart
 * from the program, so the two paths can never drift on the driving.
 *
 * This module never falls back to CPU itself — every failure mode here is a
 * thrown (`create`) or rejected (`accumulate`) error with a message naming
 * what went wrong, and a CLASS naming its kind: `FlameGpuUnavailableError`
 * when the context has no usable WebGPU, `FlameGpuSizeError` when the
 * accumulation size is what failed (device limits, or a scoped
 * out-of-memory at resource creation), plain `Error` otherwise.
 * `flame-backend-selection.ts` (`handleGpuFailure` — the
 * supersample-shrink ladder in front of the `gpuFailed` ratchet) owns all
 * recovery and keys its retry policy off those classes. Diagnostics that
 * aren't part of that control flow (a genuinely lost device, an uncaptured
 * device error mid-render, the one-line backend-up breadcrumb) just
 * `console.info`/`console.error` — the session's own `log` sink is what
 * tells the user-visible fallback story once the next `accumulate()`
 * throws.
 */
import { gpuDone } from "../browser/gpu-wait";
import { BYTES_PER_GPU_BUCKET, WORKGROUP_SIZE } from "../chaos/chaos-gpu-wire";
import { WARMUP_ITERATIONS } from "../chaos/chaos-game-orbit";
import { planGpuDispatches } from "../chaos/chaos-gpu-pack";
import { DOWNSAMPLE_WORKGROUP_SIZE } from "./flame-gpu-downsample";
import { createFlameHistogram } from "./flame-histogram";
import type { DensityEstimatorParams } from "./flame-adaptive";
import type { FlameHistogram } from "./flame-histogram";
import { FlameGpuUnavailableError } from "./flame-accum-backend";
import { webgpuAdapterStatus } from "../browser/render-backend";
import { FlameGpuAdaptivePass } from "./flame-gpu-adaptive-pass";
import {
  NUM_CHAINS,
  flameGpuProgram,
  flameGpuProgram4,
} from "./flame-gpu-program";
import type {
  DisplayConverter,
  GpuProgramSpec,
  SnapshotConverter,
} from "./flame-gpu-program";
import {
  DISPLAY_BUCKET_BYTES,
  buildFlameGpuResources,
  ceilDiv,
  histogramBytes,
} from "./flame-gpu-resources";
import type { FlameGpuResources } from "./flame-gpu-resources";
import type {
  FlameAccumBackend,
  GpuBackendRequest,
  GpuBackendRequest4,
} from "./flame-accum-backend";

/**
 * Ceiling on iterations-per-chain a single dispatch runs (see
 * `planGpuDispatches`). A dispatch's fixed JS/submit overhead (building the
 * command encoder, `queue.submit`, `onSubmittedWorkDone`) is roughly
 * constant regardless of how many iterations it covers, so this bounds how
 * long the GPU can run "heads down" between opportunities for `runChunk` to
 * reschedule — too small wastes throughput on overhead, too large risks a
 * single dispatch blowing well past the GPU frame budget
 * (`FLAME_GPU_FRAME_BUDGET_MS` in flame-worker-core.ts).
 */
const MAX_ITERS_PER_INVOCATION = 512;

/**
 * Everything {@link GpuFlameBackend}'s constructor needs: the built
 * {@link FlameGpuResources} beside the facts of the program and adapter they
 * were built for. Mirrors `flame-accum-backend.ts`'s `CpuFlameBackend`
 * constructor-argument shape in spirit — a plain bag of "what this backend
 * needs to do its job" — but as an object rather than positional arguments,
 * since there are enough GPU resources here that position would be unreadable.
 */
export interface GpuFlameBackendInit extends FlameGpuResources {
  device: GPUDevice;
  /** See {@link GpuProgramSpec} — the program's mid-session-rewritten
   * uniform offset and readback conversions, threaded through to the
   * backend's accumulate/snapshot/snapshotDisplay. */
  paramsItersOffsetBytes: number;
  convertSnapshot: SnapshotConverter;
  convertDisplay: DisplayConverter;
  /** Accumulation resolution (display size x effective supersample) — see
   * `GpuBackendRequest`'s doc. */
  width: number;
  height: number;
  adapterLabel?: string;
  /** Whether the adapter is a software fallback — see
   * {@link FlameAccumBackend.software}. */
  software: boolean;
  /** Display resolution — what `snapshotDisplay`'s `out` histogram must
   * already be sized to (baked in at backend-creation time). */
  displayWidth: number;
  displayHeight: number;
}

/**
 * The GPU accumulation backend: drives a {@link GpuProgramSpec}'s kernel
 * (3D or 4D) over one packed system, behind the same
 * {@link FlameAccumBackend} seam `CpuFlameBackend` implements. Built and
 * warmed up entirely by {@link buildFlameGpuResources} — by the time
 * this class exists, every chain has already run its `WARMUP_ITERATIONS`
 * steps unrecorded, so the very first `accumulate()` call starts already on
 * the attractor, exactly like the CPU accumulators' fresh-start.
 *
 * Exported for `flame-gpu-backend.test.ts`, which drives the teardown
 * lifecycle ({@link destroy}, {@link beginOp}, {@link releaseOp}) over a
 * fake device — the same injected-fakes seam `FlameWorkerSession` is tested
 * through, and the only way to pin a state machine whose real inputs are a
 * GPU driver's timing. Production code reaches this class through the two
 * factories at the bottom of this file, never by name.
 */
export class GpuFlameBackend implements FlameAccumBackend {
  readonly kind = "gpu" as const;
  readonly adapterLabel?: string;
  readonly software: boolean;

  private readonly device: GPUDevice;
  private readonly accumulatePipeline: GPUComputePipeline;
  private readonly bindGroup: GPUBindGroup;
  private readonly paramsBuffer: GPUBuffer;
  private readonly histBuffer: GPUBuffer;
  private readonly stagingBuffer: GPUBuffer;
  private readonly paramsItersOffsetBytes: number;
  private readonly convertSnapshot: SnapshotConverter;
  private readonly convertDisplay: DisplayConverter;
  private readonly width: number;
  private readonly height: number;
  private readonly histBytes: number;
  private readonly workgroupCount = NUM_CHAINS / WORKGROUP_SIZE;
  /** The `snapshot()` target, allocated LAZILY on the first `snapshot()`
   * call and reused every call after — the GPU counterpart of
   * `CpuFlameBackend` handing back its own live accumulator object every
   * time. The converters' `out` contract unconditionally overwrites every
   * bucket, so reuse is indistinguishable from a fresh allocation to any
   * caller. Lazy because these are accumulation-resolution
   * Float64 arrays on the CPU heap — up to gigabytes at a desktop
   * resolution x supersample — and progressive redisplays never touch them
   * (they use `snapshotDisplay`): only the finished frame does. Allocating
   * them eagerly at create time taxed every GPU render with memory
   * pressure that — measured — directly shrinks how much the
   * GPU allocator will grant this same render's device buffers. */
  private outHistogram: FlameHistogram | null = null;
  /** The progressive-display two-pass downsample's pipelines,
   * buffers, and shared bind group — see `snapshotDisplay`'s doc. */
  private readonly downsampleXPipeline: GPUComputePipeline;
  private readonly downsampleYPipeline: GPUComputePipeline;
  private readonly downsampleBindGroup: GPUBindGroup;
  private readonly displayBuffer: GPUBuffer;
  private readonly displayStagingBuffer: GPUBuffer;
  private readonly displayWidth: number;
  private readonly displayHeight: number;
  private readonly displayBytes: number;
  /** The adaptive gather and its lazily allocated buffers. */
  private readonly adaptivePass: FlameGpuAdaptivePass;
  /** Serializes adaptive passes: a live estimator edit can arrive while the
   * previous pass is still winding down (the worker's `estimatorRedisplay`
   * coalescing spans passes, not calls), and the two would then share the
   * pass's write target and — worse — could race `mapAsync` on one staging
   * buffer. Chaining the runs makes the second wait out the first, which
   * the first's between-band abort check keeps to at most one band. */
  private adaptiveChain: Promise<unknown> = Promise.resolve();
  /** Dispatch geometry for the two downsample passes, precomputed once (both
   * are fixed for the backend's whole lifetime): downsampleX covers (display
   * width, accumulation height), downsampleY covers (display width, display
   * height) — see FLAME_GPU_DOWNSAMPLE_WGSL's doc for why the two passes
   * have different shapes. */
  private readonly downsampleXWorkgroups: readonly [number, number];
  private readonly downsampleYWorkgroups: readonly [number, number];
  /** The Params buffer's CURRENT `itersPerInvocation` field — starts at
   * {@link WARMUP_ITERATIONS} because that is the value the warmup dispatch
   * (run by `buildFlameGpuResources`, before this instance exists) actually
   * wrote there. `accumulate()` only pays for a `writeBuffer` when a new
   * plan's value differs from this, per the program's
   * `paramsItersOffsetBytes` doc ("the one field the driver rewrites
   * mid-session"). */
  private currentItersPerInvocation = WARMUP_ITERATIONS;
  /** Set once — a lost device never comes back — by the `device.lost`
   * handler wired up below. Checked by {@link beginOp} so a doomed device
   * fails fast with a clear message instead of queuing a dispatch that will
   * never complete. */
  private lost = false;
  /** True once {@link destroy} has been called. It means "teardown
   * REQUESTED", not "device gone": with an op still parked on
   * live submitted GPU work, the real teardown is deferred until
   * {@link opsInFlight} drains. {@link beginOp} refuses new work once this
   * is set, which is what makes that drain finite. {@link deviceDestroyed}
   * carries the device's actual state. */
  private destroyed = false;
  /** True once `device.destroy()` has actually run — the one-shot guard
   * over the two paths that reach the real teardown ({@link destroy}, when
   * nothing was in flight, and {@link releaseOp}, when the last in-flight
   * op just unwound), since `destroyed` alone no longer tells those two
   * apart. */
  private deviceDestroyed = false;
  /** GPU work spans between their `queue.submit` and their final unwind:
   * `accumulate`'s `onSubmittedWorkDone`, and the two snapshots' `mapAsync`
   * over a submitted `copyBufferToBuffer`. Tearing this backend down out
   * from under one of those is the browser-killing teardown measured one
   * module over, so {@link destroy} hands the real teardown to whichever op
   * unwinds last. Each op parks on exactly ONE await, so the wait is
   * bounded by the chunk already in flight and there is nothing to cancel —
   * unlike `SurfaceComputeRenderer`, whose multi-await frames need a token
   * bump to bail out early. */
  private opsInFlight = 0;

  constructor(init: GpuFlameBackendInit) {
    this.device = init.device;
    this.accumulatePipeline = init.accumulatePipeline;
    this.bindGroup = init.bindGroup;
    this.paramsBuffer = init.paramsBuffer;
    this.histBuffer = init.histBuffer;
    this.stagingBuffer = init.stagingBuffer;
    this.paramsItersOffsetBytes = init.paramsItersOffsetBytes;
    this.convertSnapshot = init.convertSnapshot;
    this.convertDisplay = init.convertDisplay;
    this.width = init.width;
    this.height = init.height;
    this.adapterLabel = init.adapterLabel;
    this.software = init.software;
    this.histBytes = init.width * init.height * BYTES_PER_GPU_BUCKET;
    this.downsampleXPipeline = init.downsampleXPipeline;
    this.downsampleYPipeline = init.downsampleYPipeline;
    this.downsampleBindGroup = init.downsampleBindGroup;
    this.displayBuffer = init.displayBuffer;
    this.displayStagingBuffer = init.displayStagingBuffer;
    this.displayWidth = init.displayWidth;
    this.displayHeight = init.displayHeight;
    this.displayBytes =
      init.displayWidth * init.displayHeight * DISPLAY_BUCKET_BYTES;
    this.adaptivePass = new FlameGpuAdaptivePass({
      ...init,
      displayBytes: this.displayBytes,
    });
    this.downsampleXWorkgroups = [
      ceilDiv(init.displayWidth, DOWNSAMPLE_WORKGROUP_SIZE),
      ceilDiv(init.height, DOWNSAMPLE_WORKGROUP_SIZE),
    ];
    this.downsampleYWorkgroups = [
      ceilDiv(init.displayWidth, DOWNSAMPLE_WORKGROUP_SIZE),
      ceilDiv(init.displayHeight, DOWNSAMPLE_WORKGROUP_SIZE),
    ];

    // Fatal only: a validation error in one dispatch does NOT resolve this
    // (it surfaces via onuncapturederror instead, logged but non-fatal) —
    // only a genuine device loss (driver crash, an explicit destroy(), or
    // the browser reclaiming the device) does, which is also the only case
    // worth refusing further work for.
    this.device.lost
      .then((info) => {
        this.lost = true;
        // reason "destroyed" means THIS backend's own destroy() caused it
        // (the routine case: every setSupersample/setPalette/setSymmetry
        // restart, and every session end, destroys the outgoing backend) —
        // confirmed-intentional, not a failure, so it doesn't warrant an
        // error-level log; only a genuinely unexpected loss ("unknown") do.
        if (info.reason !== "destroyed") {
          console.error(
            `Flame GPU: device lost (${info.reason}): ${info.message}`,
          );
        }
      })
      .catch((e: unknown) => {
        console.error("Flame GPU: device.lost rejected unexpectedly:", e);
      });
    this.device.onuncapturederror = (event) => {
      console.error("Flame GPU: uncaptured device error:", event.error.message);
    };
  }

  async accumulate(iterations: number): Promise<number> {
    this.beginOp("accumulate");
    try {
      const plan = planGpuDispatches(
        iterations,
        NUM_CHAINS,
        MAX_ITERS_PER_INVOCATION,
      );
      if (plan.itersPerInvocation !== this.currentItersPerInvocation) {
        this.device.queue.writeBuffer(
          this.paramsBuffer,
          this.paramsItersOffsetBytes,
          new Uint32Array([plan.itersPerInvocation]),
        );
        this.currentItersPerInvocation = plan.itersPerInvocation;
      }

      const encoder = this.device.createCommandEncoder({
        label: "flame-gpu accumulate",
      });
      // Every dispatch this plan calls for goes in ONE compute pass — WebGPU
      // guarantees dispatches within a pass observe each other's storage
      // writes in issue order, so this is `plan.dispatches` sequential steps
      // of the SAME orbit (each chain's `pos`/`aux` feeding the next), not
      // `plan.dispatches` independent ones.
      const pass = encoder.beginComputePass({
        label: "flame-gpu accumulate pass",
      });
      pass.setPipeline(this.accumulatePipeline);
      pass.setBindGroup(0, this.bindGroup);
      for (let i = 0; i < plan.dispatches; i++) {
        pass.dispatchWorkgroups(this.workgroupCount);
      }
      pass.end();
      this.device.queue.submit([encoder.finish()]);
      await gpuDone(this.device.queue, this.device.queue.onSubmittedWorkDone());
      return plan.iterations;
    } finally {
      this.releaseOp();
    }
  }

  async snapshot(): Promise<FlameHistogram> {
    this.beginOp("snapshot");
    try {
      // Deferred from construction — see this field's doc. A CPU allocation
      // failure here rejects like any other snapshot failure, into the
      // session's ordinary recovery.
      this.outHistogram ??= createFlameHistogram(this.width, this.height);
      const encoder = this.device.createCommandEncoder({
        label: "flame-gpu hist readback",
      });
      encoder.copyBufferToBuffer(
        this.histBuffer,
        0,
        this.stagingBuffer,
        0,
        this.histBytes,
      );
      this.device.queue.submit([encoder.finish()]);
      await gpuDone(
        this.device.queue,
        this.stagingBuffer.mapAsync(GPUMapMode.READ),
      );
      // Convert BEFORE unmap(): unmap() detaches the ArrayBuffer backing
      // getMappedRange()'s view, so reading `words` after it would throw.
      try {
        const words = new Uint32Array(this.stagingBuffer.getMappedRange());
        this.convertSnapshot(words, this.width, this.height, this.outHistogram);
      } finally {
        this.stagingBuffer.unmap();
      }
      return this.outHistogram;
    } finally {
      this.releaseOp();
    }
  }

  /**
   * The progressive-display downsample — runs the two-pass separable
   * Gaussian filter (`FLAME_GPU_DOWNSAMPLE_WGSL`) over the RESIDENT `hist`
   * buffer (no full-histogram readback) and reads back only a
   * `displayWidth x displayHeight` f32 histogram into `out`. Both dispatches
   * go in ONE compute pass: WebGPU orders a pass's dispatches so each one
   * observes the prior dispatch's storage writes, so downsampleY always sees
   * downsampleX's freshly-written `intermediate` buffer, never a stale one.
   */
  async snapshotDisplay(out: FlameHistogram): Promise<FlameHistogram> {
    this.beginOp("snapshot display");
    try {
      const encoder = this.device.createCommandEncoder({
        label: "flame-gpu downsample display",
      });
      const pass = encoder.beginComputePass({
        label: "flame-gpu downsample pass",
      });
      pass.setBindGroup(0, this.downsampleBindGroup);
      pass.setPipeline(this.downsampleXPipeline);
      pass.dispatchWorkgroups(...this.downsampleXWorkgroups);
      pass.setPipeline(this.downsampleYPipeline);
      pass.dispatchWorkgroups(...this.downsampleYWorkgroups);
      pass.end();
      encoder.copyBufferToBuffer(
        this.displayBuffer,
        0,
        this.displayStagingBuffer,
        0,
        this.displayBytes,
      );
      this.device.queue.submit([encoder.finish()]);
      await gpuDone(
        this.device.queue,
        this.displayStagingBuffer.mapAsync(GPUMapMode.READ),
      );
      // Convert BEFORE unmap() — same reason as snapshot()'s own readback above.
      try {
        const data = new Float32Array(
          this.displayStagingBuffer.getMappedRange(),
        );
        this.convertDisplay(data, this.displayWidth, this.displayHeight, out);
      } finally {
        this.displayStagingBuffer.unmap();
      }
      return out;
    } finally {
      this.releaseOp();
    }
  }

  /**
   * The finished-frame adaptive density-estimate gather — the GPU port of
   * `flame-adaptive.ts`'s `adaptiveDownsampleFlame`, run over the RESIDENT `hist`
   * buffer (the display downsample's own source) and read back into a
   * `displayWidth x displayHeight` f32 histogram in `out`, exactly like
   * {@link snapshotDisplay}. The class mapping is resolved CPU-side from
   * `hist` and uploaded; the occupancy prepass and the row-banded gather run
   * on the device; `convertDisplay` gives the readback the dimension's own
   * scale — see `flame-gpu-adaptive.ts` for the full contract.
   *
   * `onBand(done, total)` is the caller's between-band supersession check
   * (see {@link FlameAccumBackend.adaptiveDisplay}): it reports cumulative
   * `adaptiveGatherWork` units over each band and answers `false` to abort,
   * which throws {@link FlameGpuAdaptiveAbortError} with `out` untouched.
   * Band width starts at a small pilot and is retargeted from each band's
   * measured wall time (`flame-gpu-adaptive-pass.ts`) — the strip planner's
   * measured-cost discipline, and specifically NOT the CPU job's work-unit
   * budget.
   *
   * Passes are serialized on {@link adaptiveChain}; a queued pass still
   * builds its class map only when it reaches the front, so a superseded
   * call's work is bounded by one band of the pass ahead of it.
   */
  adaptiveDisplay(
    hist: FlameHistogram,
    params: DensityEstimatorParams,
    out: FlameHistogram,
    onBand?: (done: number, total: number) => boolean,
  ): Promise<FlameHistogram> {
    const run = (): Promise<FlameHistogram> =>
      this.runAdaptiveDisplay(hist, params, out, onBand);
    const next = this.adaptiveChain.then(run, run);
    this.adaptiveChain = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  private async runAdaptiveDisplay(
    hist: FlameHistogram,
    params: DensityEstimatorParams,
    out: FlameHistogram,
    onBand?: (done: number, total: number) => boolean,
  ): Promise<FlameHistogram> {
    this.beginOp("adaptive display");
    try {
      return await this.adaptivePass.run(hist, params, out, onBand);
    } finally {
      this.releaseOp();
    }
  }

  /**
   * Refuse-or-count, the one gate all three GPU entry points pass through.
   * A lost device and a requested teardown both fail fast with a
   * message naming `what`; anything that gets past them is COUNTED into
   * {@link opsInFlight} until its `finally` releases it.
   *
   * Refusing after `destroy()` is not defensive validation — it is what
   * gives the deferred teardown a state to be in. Before it a
   * destroyed backend held a destroyed device, so work submitted to it
   * could do nothing by construction; now the device outlives `destroy()`
   * by up to one op, and a backend that kept accepting work would keep
   * running a superseded accumulation on a live device the session has
   * already replaced — and could hold that device (and its VRAM) alive
   * indefinitely behind its own successor. Nothing in the shipped worker
   * actually trips it: `startAccumulation` nulls `this.backend` in the same
   * breath as destroying it, and every `runChunk` resume re-checks its
   * generation before touching the backend again. So the refusal is the
   * retired state's DEFINITION rather than a live path — and if one ever
   * did reach it, that caller is by construction a stale chunk whose
   * rejection lands in a `catch` that already knows to drop it.
   */
  private beginOp(what: string): void {
    if (this.lost) {
      throw new Error(`Flame GPU: device is lost, cannot ${what}`);
    }
    if (this.destroyed) {
      throw new Error(`Flame GPU: backend is destroyed, cannot ${what}`);
    }
    this.opsInFlight++;
  }

  /** One counted op ({@link beginOp}) has fully unwound — success, throw or
   * rejection alike, since every call site releases from a `finally`. If
   * {@link destroy} came in while it was live, this is the last one out and
   * owes the deferred teardown. */
  private releaseOp(): void {
    this.opsInFlight--;
    if (this.opsInFlight === 0 && this.destroyed) this.destroyDevice();
  }

  /**
   * Retire this backend — immediately if nothing is in flight, or deferred
   * to {@link releaseOp} if an op is still parked on live submitted GPU
   * work. Idempotent, per the {@link FlameAccumBackend.destroy} contract;
   * the early return means a second call during the deferred window is a
   * no-op and will NOT retry the teardown, which is fine only because the
   * FIRST call already committed it to {@link releaseOp}.
   *
   * Stays synchronous and `void`: `flame-worker-core.ts`'s
   * `startAccumulation` is a command handler that must land its restart in
   * one tick, and the seam's own contract declares this `void`. The idle
   * path therefore still tears down inline — which is also what gpu-bench's
   * `finally { backend.destroy(); }` scenarios rely on to keep one device
   * alive at a time (their destroys all follow an `await` that already
   * resolved, so the counter is zero there).
   */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.opsInFlight > 0) return;
    this.destroyDevice();
  }

  /**
   * The actual teardown, behind the one-shot {@link deviceDestroyed}
   * guard: reachable from both {@link destroy} (idle) and
   * {@link releaseOp} (the last in-flight op just finished), and
   * `destroyed` alone no longer tells those two calls apart.
   *
   * `device.destroy()` reclaims every buffer this backend owns, so the
   * eleven explicit `GPUBuffer.destroy()` calls that used to run ahead of it
   * are GONE rather than merely reordered: two of them are the staging
   * buffers a parked `mapAsync` holds a pending mapping on, and freeing a
   * buffer out from under a pending map is its own crash vector — the same
   * class of bug this deferral exists to close.
   */
  private destroyDevice(): void {
    if (this.deviceDestroyed) return;
    this.deviceDestroyed = true;
    this.device.destroy();
  }
}

/**
 * Stand up one accumulation's worth of GPU state for a packed
 * {@link GpuProgramSpec} and return it behind the {@link FlameAccumBackend}
 * seam — the dimension-agnostic driver both factories share: acquire the
 * device here, build on it, and destroy it if the build fails.
 *
 * Every early-exit here is a thrown `Error` (which, inside this `async`
 * function, becomes a REJECTED promise) with a message naming what failed;
 * see the module doc for why this never attempts its own CPU fallback. The
 * error's CLASS is the session's classification signal:
 * {@link FlameGpuUnavailableError} for a context with no usable WebGPU at
 * all, {@link FlameGpuSizeError} for size-caused failures — the device-limit
 * guards AND any scoped out-of-memory error from resource creation, which
 * the session's supersample ladder retries smaller — anything else for
 * failures where a retry makes no sense (e.g. a WGSL compile error).
 */
async function createBackendForProgram(
  program: GpuProgramSpec,
): Promise<FlameAccumBackend> {
  if (!navigator.gpu) {
    throw new FlameGpuUnavailableError(
      "Flame GPU: WebGPU is not available (navigator.gpu is undefined)",
    );
  }
  // powerPreference is advisory, but on dual-GPU machines the default may
  // be the low-power integrated adapter (often with smaller limits); a
  // long-running compute burst is the textbook high-performance case.
  const adapter = await navigator.gpu.requestAdapter({
    powerPreference: "high-performance",
  });
  if (!adapter) {
    throw new FlameGpuUnavailableError(
      "Flame GPU: navigator.gpu.requestAdapter() returned null — no compatible GPU adapter",
    );
  }

  // Without requiredLimits, the DEVICE (not just the adapter) is silently
  // capped at WebGPU's conservative spec-default limits (128 MiB) even on
  // hardware that supports far more — the spike caught this the hard
  // way; every render past a trivial accumulation resolution needs the
  // adapter's REAL ceiling, not the spec default.
  const device = await adapter.requestDevice({
    requiredLimits: {
      maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize,
      maxBufferSize: adapter.limits.maxBufferSize,
    },
  });
  try {
    return await buildBackendOnDevice(device, adapter, program);
  } catch (e) {
    // Whatever partial resources were created die with the device — without
    // this, every failed attempt (e.g. each step of the session's
    // supersample ladder) would leak a live GPUDevice until GC.
    device.destroy();
    throw e;
  }
}

/**
 * The build half of {@link createBackendForProgram}, split out so its caller
 * can own exactly one `device.destroy()`-on-throw path.
 */
async function buildBackendOnDevice(
  device: GPUDevice,
  adapter: GPUAdapter,
  program: GpuProgramSpec,
): Promise<FlameAccumBackend> {
  const resources = await buildFlameGpuResources(device, program);
  const histBytes = histogramBytes(program);

  // A fallback adapter is SOFTWARE WebGPU (SwiftShader-class) — flagged on
  // the backend for the session's device-loss-retry policy, and labeled so
  // the UI note never passes software rasterization off as the real GPU.
  // Detection + label shape live in render-backend.ts, shared
  // with the surface compute renderer: the fallback flag's older home on
  // the adapter itself is read too, and the string tell catches the
  // real-looking software stacks Chrome hands out with `isFallbackAdapter`
  // unset (the field incident that made the string tell necessary).
  const { label: adapterLabel, software } = webgpuAdapterStatus(
    adapter.info,
    (adapter as { isFallbackAdapter?: boolean }).isFallbackAdapter,
  );

  // The one create-time diagnostic breadcrumb: when a field report
  // says "it picked X", this line says what the context offered and what
  // was asked of it. console.info, not the session's log sink — same
  // pattern as the device-lost diagnostics in GpuFlameBackend's
  // constructor: informational, not part of the fallback control flow.
  console.info(
    `Flame GPU: backend up on "${adapterLabel ?? "unnamed adapter"}" — ` +
      `${program.width}x${program.height} accumulation, ` +
      `${Math.round(histBytes / (1024 * 1024))} MiB histogram + equal staging ` +
      `(device maxStorageBufferBindingSize ${Math.round(
        device.limits.maxStorageBufferBindingSize / (1024 * 1024),
      )} MiB, maxBufferSize ${Math.round(
        device.limits.maxBufferSize / (1024 * 1024),
      )} MiB)`,
  );

  return new GpuFlameBackend({
    software,
    ...resources,
    device,
    paramsItersOffsetBytes: program.paramsItersOffsetBytes,
    convertSnapshot: program.convertSnapshot,
    convertDisplay: program.convertDisplay,
    width: program.width,
    height: program.height,
    adapterLabel,
    displayWidth: program.displayWidth,
    displayHeight: program.displayHeight,
  });
}

/**
 * Stand up one 3D accumulation's worth of GPU state for `request` and return
 * it behind the {@link FlameAccumBackend} seam — the `createGpuBackend`
 * factory `flame-worker.ts` wires into `FlameWorkerSession`. Matches
 * `FlameWorkerDeps.createGpuBackend`'s signature exactly, so it plugs in
 * with no adapter shim.
 */
export async function createGpuFlameBackend(
  request: GpuBackendRequest,
): Promise<FlameAccumBackend> {
  return createBackendForProgram(flameGpuProgram(request));
}

/**
 * The 4D twin of {@link createGpuFlameBackend}, over the same shared driver.
 * Matches `FlameWorkerDeps.createGpuBackend4`'s signature exactly.
 */
export async function createGpuFlameBackend4(
  request: GpuBackendRequest4,
): Promise<FlameAccumBackend> {
  return createBackendForProgram(flameGpuProgram4(request));
}

/**
 * Everything between a Flame accumulation and the frame the main thread
 * sees: the latest snapshot, the display slots, the progressive downsample,
 * the finished frame's banded adaptive pass (on either engine) and the
 * `progress`/`sharedFrame` events. It reads the run it publishes through
 * {@link FlameRunState} and never changes it.
 */
import { createAdaptiveDownsampleJob } from "../fractal/flame-adaptive";
import {
  createFlameHistogram,
  viewFlameHistogram,
} from "../fractal/flame-histogram";
import { downsampleFlame } from "../fractal/flame-downsample";
import {
  tonemapFlame,
  DEFAULT_GAMMA_THRESHOLD,
} from "../fractal/flame-tonemap";
import type { DensityEstimatorParams } from "../fractal/flame-adaptive";
import type { FlameHistogram } from "../fractal/flame-histogram";
import type { TonemapParams } from "../fractal/flame-tonemap";
import type { FlameLook } from "../fractal/flame-look-morph";
import {
  FLAME_FILTER_RADIUS,
  FlameGpuAdaptiveAbortError,
  isPromiseLike,
  type FlameAccumBackend,
} from "./flame-accum-backend";
import type {
  FlameWorkerCommand,
  FlameWorkerDeps,
  FlameWorkerEvent,
} from "./flame-worker-protocol";

/** Minimum time between downsample + tone-map + transfer refreshes while
 * actively accumulating. Accumulation itself still runs every scheduled
 * chunk; only the pricier, unchunked progressive downsample pass is
 * throttled. The finished-frame adaptive pass (banded, see
 * {@link FLAME_ESTIMATE_BAND_WORK}) reuses this same interval as its
 * `estimateProgress` event cadence. */
const FLAME_REDISPLAY_INTERVAL_MS = 150;

/**
 * Work budget per scheduled band of the finished-frame adaptive
 * density-estimation pass — `AdaptiveDownsampleJob.run`'s `workBudget`, in
 * the pass's own tap units. Sized so one band is roughly a tenth of a second
 * at the pass's measured throughput (~2-3e8 taps/s; figures in
 * `docs/architecture.md`'s flame section): long enough that the scheduler's
 * per-yield overhead stays a small tax, short enough that a live estimator
 * edit or a restart is picked up within a band. Overridable per session via
 * `FlameWorkerDeps.estimateBandWork` so tests can force multi-band passes
 * cheaply.
 */
const FLAME_ESTIMATE_BAND_WORK = 30_000_000;

/** The session's one active accumulation, as publication reads it. */
export interface FlameRunState {
  /** Bumped by every restart in place; stale work compares against it. */
  readonly generation: number;
  /** True while a chunk is scheduled or in flight. */
  readonly running: boolean;
  readonly iterationsDone: number;
  readonly iterationsBudget: number;
  readonly backend: FlameAccumBackend | null;
}

export class FlameWorkerDisplay {
  private readonly now: () => number;
  private readonly schedule: (fn: () => void) => void;
  private readonly emit: (event: FlameWorkerEvent) => void;

  /** The latest accumulation snapshot: CPU backend, the live accumulator
   * object itself (identical semantics to before this backend seam
   * existed, since a chunked CPU accumulate mutates and returns that same
   * object every call — see `CpuFlameBackend`); GPU backend-to-come, the
   * last-converted mirror. Refreshed only on the redisplay cadence
   * (`runChunk`'s `due` branch), same as `displayHistogram` below — every
   * OTHER reader of this field (`redisplayWithFreshEstimate`, the
   * `setIterationsBudget`-lowered path) only ever runs once accumulation
   * has stopped, by which point the terminal chunk's `due` branch (finished
   * is always due) has already refreshed it. At accumWidth x accumHeight
   * (display size x effective supersample). */
  private histogram: FlameHistogram | null = null;
  /** Display-resolution derivative, refreshed on the cadence `runChunk`
   * decides — never fed back into `accumulateFlame` (see `downsampleFlame`).
   * Always points at whichever of {@link displaySlots} was written last to
   * COMPLETION: an in-flight banded adaptive pass writes its target slot
   * across several ticks but does not move this pointer (or
   * {@link lastDisplaySlot}) until it finishes, so a live tone-map re-send
   * mid-pass can never name a half-written frame. `null` only while nothing
   * has been downsampled yet this accumulation. */
  private displayHistogram: FlameHistogram | null = null;
  /** The display-resolution histogram(s) `rebuildDisplay` cycles through as
   * `downsampleFlame`/`adaptiveDownsampleFlame` `out` targets. Shared mode:
   * the two SAB-backed slots from the `start` command (the double buffer the
   * protocol doc describes). Transfer mode: ONE locally-owned histogram —
   * reused so a progressive render stops churning a display-size Float64
   * allocation every redisplay tick (nobody else ever reads it; the
   * tone-map happens synchronously right after each rebuild). */
  private displaySlots: FlameHistogram[] = [];
  /** Cursor into {@link displaySlots}: which slot the NEXT rebuild writes. */
  private nextDisplaySlot = 0;
  /** Index of the slot written to completion LAST — what a `sharedFrame`
   * notification names, including a re-notification for an already-built
   * frame. Recorded by whoever finishes a slot write, never by
   * {@link takeDisplaySlot} itself: an in-flight banded pass must not name
   * its target until the last band has landed in it. */
  private lastDisplaySlot = 0;
  /** True when `start` carried `sharedFrames` — selects which event shape
   * {@link sendProgress} emits. */
  private sharedMode = false;

  /** Display resolution — fixed for the session's life. */
  private width = 0;
  private height = 0;

  private tonemapParams: TonemapParams = {
    exposure: 1,
    gamma: 1,
    gammaThreshold: DEFAULT_GAMMA_THRESHOLD,
    vibrancy: 1,
  };
  /** Only ever read once accumulation is finished (see `runChunk`'s `due`
   * block) — this inline default is overwritten by `start` before that can
   * happen, same as `tonemapParams` above. */
  private estimatorParams: DensityEstimatorParams = {
    estimatorRadius: 0,
    estimatorMinimumRadius: 0,
    estimatorCurve: 1,
  };

  /** undefined until the first downsample+tonemap+transfer of this session,
   * so that first one is never throttled. */
  private lastDownsampleAt: number | undefined;
  /**
   * "The finished-frame adaptive display for the CURRENT accumulation +
   * budget has been sent, or is being produced by the one in-flight banded
   * adaptive pass" (latched at pass START — see `beginAdaptiveRebuild`).
   * Exists because a
   * `snapshotDisplay`-capable (GPU) backend's progressive due ticks
   * deliberately never refresh `this.histogram` (see that method's doc) —
   * so `setIterationsBudget`'s lowered-mid-render branch can no longer
   * safely re-run the finished-frame adaptive pass itself (its only
   * histogram to rebuild from would be null or, worse, STALE from a
   * previous finish). This flag lets that branch do nothing for a non-CPU
   * backend (see its own doc) and instead guards `runChunk`'s budget-met
   * entry bail, which fetches a fresh snapshot and produces the finished
   * frame exactly once per accumulation+budget, no matter how many already-
   * scheduled chunks re-enter after the render is actually done.
   */
  finalFrameDisplayed = false;
  /** True while a deferred re-estimate is sitting in the schedule
   * queue — guards `setEstimatorParam` against queuing a second one on top
   * of it, which is what lets a burst of live estimator-param commands
   * coalesce into a single adaptive pass instead of one per command (see
   * that method's doc). Cleared when the deferred task actually runs,
   * whether or not it goes on to call `redisplayWithFreshEstimate` — a
   * stale/superseded/still-running bail still means nothing is pending
   * anymore, so the next live change should queue a fresh one. */
  private estimatorRedisplayPending = false;
  /** Id of the newest banded adaptive density-estimation pass; bumped every
   * time one starts, so an older pass's next scheduled band sees it has been
   * superseded (by a live estimator edit, or by an accumulation-restarting
   * command) and stops without writing or emitting anything further. 0 means
   * no pass has run yet in this session. */
  private estimateRunId = 0;
  /** {@link FlameWorkerDeps.now} stamp of the last `estimateProgress`
   * emission — the throttled cadence, reset (`undefined`) at every pass
   * start so the pass's first band always gets a number out promptly. */
  private lastEstimateProgressAt: number | undefined;
  /** Work budget per banded step — see {@link FLAME_ESTIMATE_BAND_WORK}. */
  private readonly estimateBandWork: number;

  constructor(
    deps: FlameWorkerDeps,
    private readonly run: FlameRunState,
  ) {
    this.now = deps.now;
    this.schedule = deps.schedule;
    this.emit = deps.emit;
    this.estimateBandWork = deps.estimateBandWork ?? FLAME_ESTIMATE_BAND_WORK;
  }

  /** A new session's display size, transport and look. */
  configure(cmd: Extract<FlameWorkerCommand, { type: "start" }>): void {
    this.width = cmd.width;
    this.height = cmd.height;
    this.sharedMode = cmd.sharedFrames !== undefined;
    this.displaySlots = cmd.sharedFrames
      ? cmd.sharedFrames.map((frame) =>
          viewFlameHistogram(
            cmd.width,
            cmd.height,
            frame.hits,
            frame.sumRGB,
            0,
            0,
          ),
        )
      : [createFlameHistogram(cmd.width, cmd.height)];
    this.nextDisplaySlot = 0;
    this.tonemapParams = {
      exposure: cmd.exposure,
      gamma: cmd.gamma,
      gammaThreshold: DEFAULT_GAMMA_THRESHOLD,
      vibrancy: cmd.vibrancy,
      ...(cmd.highlightPower !== undefined
        ? { highlightPower: cmd.highlightPower }
        : {}),
    };
    this.estimatorParams = {
      estimatorRadius: cmd.estimatorRadius,
      estimatorMinimumRadius: cmd.estimatorMinimumRadius,
      estimatorCurve: cmd.estimatorCurve,
    };
  }

  /** The look half of a `setSystem` sample; its palette is the scene's. */
  setLook(look: FlameLook): void {
    this.tonemapParams = {
      ...this.tonemapParams,
      exposure: look.exposure,
      gamma: look.gamma,
      vibrancy: look.vibrancy,
      highlightPower: look.highlightPower,
    };
    if (look.highlightPower === undefined) {
      delete this.tonemapParams.highlightPower;
    }
    this.estimatorParams = {
      estimatorRadius: look.estimatorRadius,
      estimatorMinimumRadius: look.estimatorMinimumRadius,
      estimatorCurve: look.estimatorCurve,
    };
  }

  /** Forget the outgoing accumulation's frames. */
  discard(): void {
    this.histogram = null;
    this.displayHistogram = null;
    this.lastDownsampleAt = undefined;
    this.finalFrameDisplayed = false;
  }

  /** Whether a full snapshot of the current accumulation is in hand. */
  get hasSnapshot(): boolean {
    return this.histogram !== null;
  }

  /** Whether the throttled cadence wants another redisplay at `at`. */
  isRefreshDue(at: number): boolean {
    return (
      this.lastDownsampleAt === undefined ||
      at - this.lastDownsampleAt >= FLAME_REDISPLAY_INTERVAL_MS
    );
  }

  markRefreshed(at: number): void {
    this.lastDownsampleAt = at;
  }

  /** Take a full snapshot and rebuild the display from it: the cheap filter,
   * or the finished frame's adaptive pass. */
  refresh(snapshot: FlameHistogram, finished: boolean): void {
    this.histogram = snapshot;
    this.rebuildDisplay(finished);
  }

  /** Publish a slot an engine downsampled into itself. */
  adoptSlot(display: FlameHistogram, index: number): void {
    this.displayHistogram = display;
    this.lastDisplaySlot = index;
  }

  setTonemapParam<K extends keyof TonemapParams>(
    key: K,
    value: TonemapParams[K],
  ): void {
    this.tonemapParams = { ...this.tonemapParams, [key]: value };
    // Transfer mode only, in practice: in shared mode the main thread owns
    // the tone-map and applies these params locally without ever sending a
    // command (see flame-session.ts) — if one arrives anyway, the redisplay below
    // just re-notifies the current slot, which is harmless.
    //
    // While still accumulating, the next naturally-scheduled (throttled)
    // redisplay already reads tonemapParams fresh, so nothing else to do.
    // Once done, nothing else will ever refresh the display again — this is
    // the only thing that will, so do it now.
    if (!this.run.running) this.redisplayNow();
  }

  /**
   * Unlike tonemapParams (re-read fresh by sendProgress on every send, so
   * just resending picks up a live change), estimatorParams only feeds the
   * adaptive downsample baked into `displayHistogram` by `runChunk`'s
   * finished branch — resending as-is would just re-tonemap the OLD
   * estimate. While still accumulating, that finished branch hasn't run yet
   * and will read estimatorParams fresh when it does, so nothing else to do
   * here. Once finished, nothing will ever rebuild displayHistogram again on
   * its own — this is the only thing that will.
   *
   * That adaptive pass is O(width * height * radius^2) — can take seconds
   * at a wide radius — and dragging an estimator slider posts a BURST of
   * these commands in quick succession. Running the pass synchronously per
   * command makes the visible display lag behind the pointer by (queued
   * commands × pass cost): a one-second drag can queue ~30 of them, each
   * replaying the full pass before the next command is even read.
   *
   * So instead of running it inline, defer the pass through `schedule`
   * (`(fn) => setTimeout(fn, 0)` in the real worker) and coalesce with
   * `estimatorRedisplayPending` so a burst only ever has ONE deferred pass
   * outstanding. `estimatorParams` above is still updated eagerly on every
   * call — only the expensive part is deferred. `setTimeout(fn, 0)` lands
   * behind every command already sitting in the session thread's message
   * queue, so by the time the deferred pass fires, the whole burst has
   * already landed in `estimatorParams` — the pass reads it once, at the
   * end, with the NEWEST value of every param, not just whichever command
   * happened to trigger it. Ticks that arrive WHILE a long pass is
   * running queue up behind it the same way: the deferred task clears the
   * flag BEFORE doing the work, so once the pass finishes, the first
   * queued tick re-arms one fresh deferred pass and the rest of the
   * backlog coalesces into it. Net effect: the display lags at most one
   * pass behind the newest params, with no fixed debounce constant to tune
   * and no perceptible added latency when the pass itself is fast.
   *
   * The deferred callback re-validates before doing the expensive work,
   * mirroring `runChunk`'s own supersede discipline: `gen` covers a restart
   * in the meantime (a DIFFERENT accumulation's own finished branch already
   * reads estimatorParams fresh on its own, so this stale task has nothing
   * useful left to do). `running` additionally
   * covers `setIterationsBudget` resuming accumulation WITHOUT bumping
   * `generation` (see that case's comment) — without this check, a
   * deferred pass firing mid-resume would waste a full pass on a histogram
   * about to be overwritten AND prematurely set `finalFrameDisplayed`,
   * suppressing the resumed render's own real finished frame.
   */
  setEstimatorParam<K extends keyof DensityEstimatorParams>(
    key: K,
    value: DensityEstimatorParams[K],
  ): void {
    this.estimatorParams = { ...this.estimatorParams, [key]: value };
    if (this.run.running || this.estimatorRedisplayPending) return;
    this.estimatorRedisplayPending = true;
    const gen = this.run.generation;
    this.schedule(() => {
      this.estimatorRedisplayPending = false;
      if (gen !== this.run.generation || this.run.running) return;
      this.redisplayWithFreshEstimate();
    });
  }

  /**
   * Advance the display-slot cursor and return the slot the caller should
   * write into next, plus its index — the slot-cycling dance `rebuildDisplay`
   * (the CPU/finished-frame downsample path) and the GPU progressive display
   * path (`runChunk`'s due branch) both need identically: cycles
   * {@link displaySlots} (the SAB-backed double buffer in shared mode, or the
   * one locally-owned reused histogram in transfer mode). The caller records
   * the index into {@link lastDisplaySlot} only once its write is COMPLETE —
   * the banded adaptive pass does so on its final band — so a `sharedFrame`
   * notice can never name a slot still being written.
   */
  takeDisplaySlot(): { slot: FlameHistogram; index: number } {
    const index = this.nextDisplaySlot;
    this.nextDisplaySlot = (index + 1) % this.displaySlots.length;
    return { slot: this.displaySlots[index], index };
  }

  /**
   * Rebuild `displayHistogram` from the current (full-resolution)
   * `histogram`. `adaptive` picks the filter and the shape of the work: the
   * full density-estimation pass is O(width * height * radius^2) and runs as
   * a banded, scheduler-yielding job ({@link beginAdaptiveRebuild}) so it can
   * report determinate progress and let live commands supersede it — cheap
   * enough to pay ONCE on the finished frame, but not on every throttled
   * progressive redisplay while still accumulating (that loop's whole reason
   * to be throttled at all). The cheap fixed-radius filter covers every
   * preview tick instead, synchronously; see `downsampleFlame`'s and
   * `adaptiveDownsampleFlame`'s docs for why the two coexist rather than one
   * replacing the other.
   */
  private rebuildDisplay(adaptive: boolean): void {
    if (!this.histogram) return;
    if (adaptive) {
      this.beginAdaptiveRebuild();
      return;
    }
    const { slot, index } = this.takeDisplaySlot();
    this.displayHistogram = downsampleFlame(
      this.histogram,
      this.width,
      this.height,
      FLAME_FILTER_RADIUS,
      slot,
    );
    this.lastDisplaySlot = index;
  }

  /**
   * Start the finished-frame adaptive density-estimation pass. Two engines
   * can own it, chosen here:
   *
   * - A backend with {@link FlameAccumBackend.adaptiveDisplay} (GPU
   *   accumulation) runs the pass on the device, in row bands that report
   *   the same whole-number work units and are re-checked for supersession
   *   between bands; any non-abort failure falls back to the CPU job below,
   *   into the SAME slot, under the same pass id.
   * - Otherwise (CPU accumulation, or a fallback) the banded CPU job of
   *   `flame-adaptive.ts`'s `createAdaptiveDownsampleJob` runs exactly as before:
   *   plan synchronously (fixing the work total), run the FIRST band inline
   *   (so a quick pass still finishes in the caller's own tick, exactly as
   *   the pre-banding synchronous pass did), then one band per scheduled
   *   task, emitting throttled `estimateProgress` events and finishing with
   *   the frame itself.
   *
   * SUPERSESSION, in three layers, all checked before any work or emission —
   * so nothing from a stale pass can reach the display or the UI:
   * - `estimateRunId`: a newer pass exists (a live estimator edit, or the
   *   deferred re-estimate it queued), so this one stops; the newer pass has
   *   already taken its own display slot and emits its own pulse/total.
   * - `generation`: an accumulation restart (palette/supersample/symmetry/
   *   fourD view/backend fallback) owns the session now; its own finished
   *   frame will refresh the display when it converges.
   * - `running`: accumulation resumed under the SAME generation (a raised
   *   budget — see `setIterationsBudget`), so this pass is estimating a
   *   histogram about to be extended; that command cleared
   *   `finalFrameDisplayed`, and the resumed render's own finished pass will
   *   follow. Checked on every band but the first — the first band runs
   *   while a chunk is legitimately executing, or queued behind a lowered
   *   budget.
   *
   * `finalFrameDisplayed` is latched HERE, at pass start, not at completion:
   * it means "the finished-frame adaptive display for this
   * accumulation+budget is owned", which keeps `runChunk`'s budget-met entry
   * bail from fetching a snapshot and starting a second pass while this one
   * is still running. `lastDisplaySlot`/`displayHistogram` are only moved on
   * completion (see {@link takeDisplaySlot}), so no reader can observe the
   * half-written slot.
   */
  private beginAdaptiveRebuild(): void {
    if (!this.histogram) return;
    const { slot, index } = this.takeDisplaySlot();
    const runId = ++this.estimateRunId;
    const gen = this.run.generation;
    this.finalFrameDisplayed = true;
    this.lastEstimateProgressAt = undefined;
    // The pulse goes out BEFORE the plan/upload below so the UI is busy
    // across it; the plan is synchronous by design — it must fix `total`
    // before the first number can be reported — and costs no more than the
    // old inline per-cell work did (see the job's doc).
    this.emit({ type: "estimating" });
    const backend = this.run.backend;
    if (backend?.adaptiveDisplay !== undefined) {
      this.beginGpuAdaptiveRebuild(backend, slot, index, runId, gen);
      return;
    }
    this.beginCpuAdaptiveRebuild(slot, index, runId, gen);
  }

  /** {@link beginAdaptiveRebuild}'s CPU arm — the banded oracle job. Also
   * the fallback a failed GPU pass lands in (see
   * {@link handleGpuAdaptiveFailure}), which is why the `estimating` pulse
   * is the CALLER's: a fallback must not re-announce. */
  private beginCpuAdaptiveRebuild(
    slot: FlameHistogram,
    index: number,
    runId: number,
    gen: number,
  ): void {
    const histogram = this.histogram;
    if (!histogram) return;
    const job = createAdaptiveDownsampleJob(
      histogram,
      this.width,
      this.height,
      this.estimatorParams,
      slot,
    );
    const runBand = (inline: boolean): void => {
      if (
        runId !== this.estimateRunId ||
        gen !== this.run.generation ||
        // The inline first band runs inside the caller's own tick, where
        // `running` is legitimately true (a chunk is executing, or a
        // chunk is already queued behind a lowered budget). Only a
        // SCHEDULED band treats a raised `running` as "accumulation
        // resumed after this pass started" and stops.
        (!inline && this.run.running)
      ) {
        return;
      }
      const finished = job.run(this.estimateBandWork);
      if (finished) {
        this.displayHistogram = job.result();
        this.lastDisplaySlot = index;
        // Close a determinate sequence, but only one that actually started:
        // a pass quick enough to finish in the first band emits no
        // `estimateProgress` at all (the frame event follows directly), so a
        // common quick pass looks exactly as it did before banding.
        if (this.lastEstimateProgressAt !== undefined) {
          this.emit({
            type: "estimateProgress",
            done: job.done,
            total: job.total,
          });
        }
        this.sendProgress();
        return;
      }
      const now = this.now();
      if (
        this.lastEstimateProgressAt === undefined ||
        now - this.lastEstimateProgressAt >= FLAME_REDISPLAY_INTERVAL_MS
      ) {
        this.lastEstimateProgressAt = now;
        this.emit({
          type: "estimateProgress",
          done: job.done,
          total: job.total,
        });
      }
      this.schedule(() => runBand(false));
    };
    // The first band runs INLINE: a quick pass therefore finishes and sends
    // its frame in the caller's own tick (the pre-banding timing, and what
    // keeps the pulse-only path above event-identical), while a long pass
    // yields from here on. The pulse was posted before the plan, so the main
    // thread paints it while this band crunches.
    runBand(true);
  }

  /**
   * {@link beginAdaptiveRebuild}'s GPU arm: hand the pass to the backend,
   * which drives it in row bands and calls `onBand` after each one. The
   * callback is the between-band supersession check — the GPU counterpart
   * of `runBand`'s guard — and returns `false` to abort (the backend then
   * throws {@link FlameGpuAdaptiveAbortError}, which
   * {@link handleGpuAdaptiveFailure} drops silently).
   */
  private beginGpuAdaptiveRebuild(
    backend: FlameAccumBackend,
    slot: FlameHistogram,
    index: number,
    runId: number,
    gen: number,
  ): void {
    const histogram = this.histogram;
    if (!histogram) return;
    let firstBand = true;
    let sawProgress = false;
    let lastDone = 0;
    let lastTotal = 0;
    const onBand = (done: number, total: number): boolean => {
      if (runId !== this.estimateRunId || gen !== this.run.generation)
        return false;
      if (!firstBand && this.run.running) return false;
      firstBand = false;
      lastDone = done;
      lastTotal = total;
      const now = this.now();
      if (
        this.lastEstimateProgressAt === undefined ||
        now - this.lastEstimateProgressAt >= FLAME_REDISPLAY_INTERVAL_MS
      ) {
        this.lastEstimateProgressAt = now;
        sawProgress = true;
        this.emit({ type: "estimateProgress", done, total });
      }
      return true;
    };
    let result: FlameHistogram | Promise<FlameHistogram>;
    try {
      result = backend.adaptiveDisplay!(
        histogram,
        this.estimatorParams,
        slot,
        onBand,
      );
    } catch (e) {
      this.handleGpuAdaptiveFailure(e, runId, gen, slot, index);
      return;
    }
    if (isPromiseLike(result)) {
      result.then(
        (hist) =>
          this.completeGpuAdaptive(
            hist,
            runId,
            gen,
            index,
            sawProgress,
            lastDone,
            lastTotal,
          ),
        (e: unknown) =>
          this.handleGpuAdaptiveFailure(e, runId, gen, slot, index),
      );
    } else {
      this.completeGpuAdaptive(
        result,
        runId,
        gen,
        index,
        sawProgress,
        lastDone,
        lastTotal,
      );
    }
  }

  /** The GPU pass finished: adopt its display histogram exactly as the CPU
   * job's final band would, under the same supersession re-check (a
   * superseded pass must not move `displayHistogram`/`lastDisplaySlot` or
   * send a frame). `running` is re-checked here too: a budget raise between
   * the last band and this completion resumed accumulation, so the frame
   * would be estimating a histogram that is already being extended. */
  private completeGpuAdaptive(
    hist: FlameHistogram,
    runId: number,
    gen: number,
    index: number,
    sawProgress: boolean,
    done: number,
    total: number,
  ): void {
    if (runId !== this.estimateRunId || gen !== this.run.generation) return;
    if (this.run.running) return;
    this.displayHistogram = hist;
    this.lastDisplaySlot = index;
    if (sawProgress) {
      this.emit({ type: "estimateProgress", done, total });
    }
    this.sendProgress();
  }

  /**
   * A GPU adaptive pass failed. Four cases:
   * - Superseded (runId/generation moved): drop, the newer owner has the
   *   slot.
   * - {@link FlameGpuAdaptiveAbortError}: the between-band callback said
   *   superseded (including "accumulation resumed" without a generation
   *   bump) — drop; falling back to the CPU job here would fight the
   *   resumed render.
   * - `running` became true without a newer pass (a budget raise): the
   *   histogram is about to be extended — drop for the same reason.
   * - Anything else: a genuine GPU failure. The CPU job is the oracle AND
   *   the fallback (the standing requirement), so re-run the pass in the
   *   SAME slot under the SAME pass id — its own guards then apply.
   */
  private handleGpuAdaptiveFailure(
    e: unknown,
    runId: number,
    gen: number,
    slot: FlameHistogram,
    index: number,
  ): void {
    if (runId !== this.estimateRunId || gen !== this.run.generation) return;
    if (e instanceof FlameGpuAdaptiveAbortError) return;
    if (this.run.running) return;
    this.beginCpuAdaptiveRebuild(slot, index, runId, gen);
  }

  sendProgress(): void {
    const display = this.displayHistogram;
    if (!display) return;
    if (this.sharedMode) {
      // The frame is already sitting in the shared slot; only scalars cross.
      // This postMessage is also the memory-visibility edge for the slot's
      // bucket writes — see the module doc.
      this.emit({
        type: "sharedFrame",
        slot: this.lastDisplaySlot,
        maxHits: display.maxHits,
        hitMass: display.hitMass,
        iterationsDone: this.run.iterationsDone,
        iterationsBudget: this.run.iterationsBudget,
      });
      return;
    }
    const image = tonemapFlame(display, this.tonemapParams);
    this.emit({
      type: "progress",
      iterationsDone: this.run.iterationsDone,
      iterationsBudget: this.run.iterationsBudget,
      image,
      width: this.width,
      height: this.height,
    });
  }

  redisplayNow(): void {
    if (this.displayHistogram) this.sendProgress();
  }

  /** Re-runs the adaptive pass over the frame already in hand with the
   * latest `estimatorParams` (into the next display slot) — the
   * finished-frame counterpart to `redisplayNow`'s "just re-send what's
   * already there", used when the thing that changed affects the downsample
   * itself, not just the tone-map applied after it. Only ever called once
   * accumulation is finished (see call sites — `setEstimatorParam`'s
   * deferred callback re-checks `running`/`generation` itself right before
   * calling this, precisely so that stays true even though the command
   * that queued it may have arrived mid-accumulation), so this IS the
   * finished-frame adaptive display for the current accumulation + budget —
   * the banded pass owns the frame send and the `finalFrameDisplayed` latch
   * on completion (see {@link beginAdaptiveRebuild}). */
  redisplayWithFreshEstimate(): void {
    if (!this.histogram) return;
    this.rebuildDisplay(true);
  }
}

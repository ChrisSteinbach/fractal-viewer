/**
 * The flame render's Web Worker session state machine: supersampled
 * accumulation, the proactive + reactive OOM guard, throttled downsample, a
 * finished-frame adaptive density-estimation blur, and live
 * tone-map/estimate re-application all run here, off the main thread.
 * `flame-worker.ts` is the thin `self.onmessage`/`postMessage` glue
 * that wires a {@link FlameWorkerSession} to the real worker globals; this
 * module touches none of them directly (no `self`, `postMessage`,
 * `performance`, `setTimeout`), which is what makes it plain-Vitest testable
 * with an injected {@link FlameWorkerDeps} instead of a real Worker.
 *
 * Transport comes in two flavors. The upgrade is a
 * **SharedArrayBuffer-backed display histogram**: when the page is
 * cross-origin isolated (COOP/COEP — natively from the dev server's headers,
 * or injected by the service worker in `sw/sw.ts` on hosts like GitHub Pages
 * that can't send them), the main thread passes two SAB-backed
 * display-resolution frame slots in the `start` command; this session
 * downsamples into them alternately (a double buffer, so the slot the main
 * thread last read is never the one being overwritten) and each update
 * crosses as a scalars-only `sharedFrame` notification — the main thread
 * tone-maps straight out of the live shared buckets, which is also what
 * makes exposure/gamma/vibrancy changes land instantly there with no worker
 * round trip. The notification postMessage doubles as the memory-visibility
 * edge for the bucket writes (message delivery happens-after them), so no
 * Atomics are involved. The **fallback** is the worker's original
 * postMessage TRANSFER: without isolation (SAB is unavailable there at all)
 * the session keeps every histogram to itself and hands the main thread an
 * already-downsampled-and-tone-mapped display-resolution RGBA image per
 * update. Either way the big supersampled accumulator never leaves the
 * worker.
 *
 * Accumulation itself runs through a pluggable {@link FlameAccumBackend}:
 * CPU by default, or — when the `start` command's `gpuPreference` opts in
 * and the real worker wires up a `createGpuBackend` factory — a WebGPU
 * accumulator (`flame-gpu.ts`), which `runChunk` drives through the exact
 * same chunk/redisplay loop. A GPU failure runs through
 * `FlameBackendSelection`'s recovery ladder — retry ON the GPU at a
 * smaller supersample, one fresh-device retry — before the permanent
 * once-per-session CPU fallback (`gpuFailed`). See that interface's doc for
 * the seam's contract.
 *
 * The session here owns the commands, the one active accumulation
 * ({@link FlameRun}) and the chunk loop. Its parts: `flame-worker-protocol.ts`
 * (commands, events, deps), `flame-worker-scene.ts` (what is being rendered),
 * `flame-backend-selection.ts` (engine, size and GPU recovery),
 * `flame-accum-backend.ts` (the engine seam and the CPU engines),
 * `flame-worker-display.ts` (snapshots, filtering and frame events) and
 * `flame-accum-budget.ts` (the memory budget the main thread sends).
 */
import type { FlameHistogram } from "../fractal/flame";
import {
  describeError,
  isPromiseLike,
  type FlameAccumBackend,
} from "./flame-accum-backend";
import { FlameBackendSelection } from "./flame-backend-selection";
import { FlamePerfMeter } from "./flame-perf";
import { FlameWorkerDisplay, type FlameRunState } from "./flame-worker-display";
import type {
  FlameWorkerCommand,
  FlameWorkerDeps,
  FlameWorkerEvent,
} from "./flame-worker-protocol";
import { FlameWorkerScene } from "./flame-worker-scene";

export {
  FLAME_FILTER_RADIUS,
  FlameGpuAdaptiveAbortError,
  FlameGpuSizeError,
  FlameGpuUnavailableError,
} from "./flame-accum-backend";
export type {
  FlameAccumBackend,
  GpuBackendRequest,
  GpuBackendRequest4,
} from "./flame-accum-backend";
export { flameAccumBudgetBuckets } from "./flame-accum-budget";
export type {
  FlameWorkerCommand,
  FlameWorkerDeps,
  FlameWorkerEvent,
  SharedFrameBuffers,
} from "./flame-worker-protocol";

// ---------------------------------------------------------------------------
// Tuning constants for the accumulation loop's chunk size: unaffected by
// which thread runs the loop.
// ---------------------------------------------------------------------------

/** Iterations per accumulation chunk; self-tunes toward FLAME_FRAME_BUDGET_MS. */
const FLAME_CHUNK_INITIAL = 1_000_000;
const FLAME_CHUNK_MIN = 100_000;
const FLAME_CHUNK_MAX = 20_000_000;
/** Target wall-clock time per accumulation chunk — keeps chunks short enough
 * that a `setSupersample`/`setExposure`/etc. command is picked up promptly
 * (the worker only checks for a new command between scheduled chunks). */
const FLAME_FRAME_BUDGET_MS = 8;

/**
 * GPU counterparts of the CPU chunk-size constants above — used by
 * `adaptChunkSize`/`startAccumulation` whenever the CURRENT backend's `kind`
 * is `"gpu"`. An order of magnitude (or more) bigger than the CPU numbers
 * because a GPU dispatch's iteration rate is itself orders of magnitude
 * higher, so a CPU-sized chunk would be gone in a fraction of a millisecond
 * — all overhead, no useful work.
 */
const FLAME_GPU_CHUNK_INITIAL = 8_000_000;
const FLAME_GPU_CHUNK_MIN = 262_144;
const FLAME_GPU_CHUNK_MAX = 536_870_912;
/**
 * Target wall-clock time per GPU accumulation chunk — much larger than
 * {@link FLAME_FRAME_BUDGET_MS}. A GPU chunk's fixed JS/submit overhead
 * (building the bind group, `queue.submit`, the dispatch bookkeeping) is
 * roughly 1-2 ms REGARDLESS of how many iterations the chunk covers, so
 * chasing the CPU's 8 ms target would tax throughput by ~20% just servicing
 * that fixed cost every chunk; 24 ms keeps the tax to roughly 4-8% while
 * still picking up a live command ~40 times a second — plenty responsive
 * (see `FLAME_FRAME_BUDGET_MS`'s doc for why that cadence matters). The MAX
 * above is sized so even a single chunk on a very fast (~10 G
 * iterations/second) discrete GPU comfortably fits within this budget with
 * room to spare, rather than needing a second dispatch mid-budget.
 */
const FLAME_GPU_FRAME_BUDGET_MS = 24;

/**
 * The session's ONE active accumulation: its identity, its engine and its
 * progress. Only the session writes it; {@link FlameRunState} is what
 * publication reads.
 */
class FlameRun implements FlameRunState {
  /** True while a chunk is scheduled or in flight — guards against
   * double-scheduling the loop (e.g. a `setIterationsBudget` bump arriving
   * while a chunk is already pending). */
  running = false;
  /** The current accumulation's engine — `null` between a
   * `startAccumulation` and the next `runChunk` call, which creates one
   * lazily (GPU creation is async; `startAccumulation`'s callers are all
   * synchronous command handlers, so they can't await it themselves). */
  backend: FlameAccumBackend | null = null;
  /** Bumped every `startAccumulation` (a restart, in place, of the SAME
   * session) — `runChunk` captures it on entry and re-checks it after every
   * `await`, so a restart that lands while a chunk/backend-creation is in
   * flight is detected and that stale work is discarded rather than
   * clobbering the new accumulation's state (see `runChunk`'s doc). */
  generation = 0;
  iterationsDone = 0;
  iterationsBudget = 0;

  /** Replace the accumulation in place: a new generation, so work in flight
   * for the old one recognizes itself as stale, and no engine or progress. */
  replace(): void {
    this.generation++;
    this.backend?.destroy();
    this.backend = null;
    this.iterationsDone = 0;
  }
}

/**
 * One flame render's worker-side session: it runs the supersampled
 * accumulation in chunks, the OOM guard and every live edit, over the scene,
 * engine selection and display it holds. One instance per `start` — a
 * supersample change restarts accumulation in-place (see
 * {@link startAccumulation}), it does not create a new session; the main
 * thread gets a fresh session by terminating the worker and spinning up a new
 * one (see `flame-session.ts`), so there is no `cancel` command here — an in-flight synchronous
 * `accumulateFlame` call can't be interrupted mid-call regardless (workers
 * are single-threaded JS too), and `Worker.terminate()` from the main thread
 * is the only thing that actually stops one immediately.
 */
export class FlameWorkerSession {
  private readonly now: () => number;
  private readonly schedule: (fn: () => void) => void;
  private readonly emit: (event: FlameWorkerEvent) => void;
  /** Diagnostic sink for GPU-fallback/failure messages — see FlameWorkerDeps. */
  private readonly log: (message: string) => void;
  private readonly initialChunkSize: number;
  private chunkSize: number;

  /** Throughput instrumentation, all inert unless the `start` command
   * set `instrument` (see its doc). `perf` accumulates per-chunk phase timings
   * and periodically yields a summary to `log`; `lastChunkEndAt` is the clock
   * reading at the previous chunk's end, so the next chunk can attribute the
   * scheduling gap between them. Every clock read that feeds these is guarded
   * by `this.instrument`, so a non-instrumented run's timing is unchanged. */
  private instrument = false;
  private perf: FlamePerfMeter | null = null;
  private lastChunkEndAt: number | undefined = undefined;

  /** See the start command's `iterationsBudgetScale`. Session-lifetime, set by `start`. */
  private iterationsBudgetScale = 1;

  private readonly run = new FlameRun();
  private readonly scene: FlameWorkerScene;
  private readonly selection: FlameBackendSelection;
  private readonly display: FlameWorkerDisplay;

  constructor(deps: FlameWorkerDeps) {
    this.now = deps.now;
    this.schedule = deps.schedule;
    this.emit = deps.emit;
    this.log = deps.log ?? (() => {});
    this.initialChunkSize = deps.initialChunkSize ?? FLAME_CHUNK_INITIAL;
    this.chunkSize = this.initialChunkSize;
    this.scene = new FlameWorkerScene(this.emit, this.log);
    this.selection = new FlameBackendSelection(deps, this.scene, () =>
      this.restart(),
    );
    this.display = new FlameWorkerDisplay(deps, this.run);
  }

  /** Dispatch one command from the main thread. */
  handle(command: FlameWorkerCommand): void {
    switch (command.type) {
      case "start":
        this.start(command);
        break;
      case "setIterationsBudget": {
        const run = this.run;
        const wasFinished = run.iterationsDone >= run.iterationsBudget;
        run.iterationsBudget = Math.round(
          command.iterations * this.iterationsBudgetScale,
        );
        if (run.iterationsDone < run.iterationsBudget) {
          // Resuming past a prior finish (or past whatever had accumulated)
          // means a new finished frame will eventually be owed again —
          // un-latch the guard before ensureRunning() schedules the
          // chunk that will (eventually) produce it.
          this.display.finalFrameDisplayed = false;
          this.ensureRunning();
        } else if (wasFinished) {
          // Already finished before this change, so the frame on screen is
          // already the adaptive finished one — only the label's target is
          // now stale. Re-send (a cheap re-tonemap in transfer
          // mode, a scalars-only re-notification in shared mode) so it
          // reads 100% against the new budget.
          this.display.redisplayNow();
        } else if (run.backend?.kind === "cpu" && this.display.hasSnapshot) {
          // Lowered to/below the accumulated count mid-render: that finishes
          // the render on the spot, but no chunk will run to say so — the
          // already-scheduled one bails silently in runChunk — so the label
          // would freeze at its last value and the display would
          // keep the cheap progressive filter instead of the finished-frame
          // adaptive estimate. Finish here: adaptive pass + final progress —
          // but ONLY for the CPU backend, whose live snapshot is
          // always current (this preserves today's synchronous event timing
          // for CPU exactly).
          this.display.redisplayWithFreshEstimate();
        }
        // else: a snapshotDisplay-capable (GPU) backend mid-render, or no
        // backend/histogram yet at all. The snapshot here is either absent
        // (never refreshed this accumulation — GPU's progressive due ticks
        // deliberately skip it, see FlameAccumBackend.snapshotDisplay's doc)
        // or STALE (left over from a PREVIOUS finish), so redisplaying from
        // it now would either no-op or silently show old data — do nothing
        // here. runChunk's own budget-met entry bail is what
        // actually finishes the render in this case: it fetches a fresh
        // `backend.snapshot()` and produces the finished frame instead —
        // mid-render implies `running === true`, so a chunk is always
        // scheduled or in flight, and is therefore guaranteed to reach that
        // bail and run it, exactly once (see `finalFrameDisplayed`'s doc).
        break;
      }
      case "setExposure":
        this.display.setTonemapParam("exposure", command.exposure);
        break;
      case "setGamma":
        this.display.setTonemapParam("gamma", command.gamma);
        break;
      case "setVibrancy":
        this.display.setTonemapParam("vibrancy", command.vibrancy);
        break;
      case "setHighlightPower":
        this.display.setTonemapParam("highlightPower", command.highlightPower);
        break;
      case "setSupersample":
        this.setSupersample(command.supersample);
        break;
      case "setEstimatorRadius":
        this.display.setEstimatorParam(
          "estimatorRadius",
          command.estimatorRadius,
        );
        break;
      case "setEstimatorMinimumRadius":
        this.display.setEstimatorParam(
          "estimatorMinimumRadius",
          command.estimatorMinimumRadius,
        );
        break;
      case "setEstimatorCurve":
        this.display.setEstimatorParam(
          "estimatorCurve",
          command.estimatorCurve,
        );
        break;
      // Each scene edit answers whether the accumulated histogram is now
      // wrong; only then is it discarded.
      case "setPalette":
        if (this.scene.setPalette(command.palette)) this.restart();
        break;
      case "setColorInputs":
        if (this.scene.setColorInputs(command.inputs)) this.restart();
        break;
      case "setBalloonPalette":
        if (this.scene.setBalloonPalette(command.palette)) this.restart();
        break;
      case "setFourDView":
        if (this.scene.setFourDView(command.view)) this.restart();
        break;
      case "setProjection":
        if (this.scene.setProjection(command.projection)) this.restart();
        break;
      case "setSymmetry":
        if (
          this.scene.setSymmetry(
            command.order,
            command.plane,
            command.twist ?? 0,
          )
        ) {
          this.restart();
        }
        break;
      case "setSystem":
        if (this.scene.replaceSystem(command)) {
          if (command.look) this.display.setLook(command.look);
          this.restart();
        }
        break;
    }
  }

  private start(cmd: Extract<FlameWorkerCommand, { type: "start" }>): void {
    this.scene.install(cmd);
    this.display.configure(cmd);
    this.iterationsBudgetScale = Math.max(1, cmd.iterationsBudgetScale ?? 1);
    this.run.iterationsBudget = Math.round(
      cmd.iterationsBudget * this.iterationsBudgetScale,
    );
    this.instrument = cmd.instrument ?? false;
    this.perf = this.instrument ? new FlamePerfMeter() : null;
    this.lastChunkEndAt = undefined;
    this.selection.begin(cmd);
    this.startAccumulation(cmd.requestedSupersample);
  }

  /**
   * (Re)size the accumulator for `requested` (clamped to what fits the
   * memory budget) and discard any progress: shared by `start`, a live
   * `setSupersample`/`setPalette`/`setFourDView`/`setSymmetry` command, and the
   * allocation-failure fallback in `runChunk` — all need a from-scratch
   * histogram at a (possibly new) size, and this is the ONE place that
   * actually discards one, which is also where the `restarted` event is
   * emitted. Assumes the display size is already set.
   */
  private startAccumulation(requested: number): void {
    const effective = this.selection.resize(requested);
    // A restart, in place, of the SAME session — bump the
    // generation so a `runChunk` already in flight (mid-chunk, or awaiting
    // GPU backend creation) recognizes on its next check that IT has been
    // superseded, and destroy the outgoing backend now rather than leaving
    // that to whichever stale `runChunk` eventually notices (it may never
    // get the chance to — see that method's doc).
    this.run.replace();
    this.display.discard();
    // Tell the main thread right now, not on the next chunk (see the
    // `restarted` event's doc) — emitted unconditionally, including from
    // `start`'s own call into this method, which keeps this the one place
    // that announces a discard rather than special-casing the first one.
    this.emit({
      type: "restarted",
      iterationsBudget: this.run.iterationsBudget,
    });
    // Reset to the CPU initial unconditionally: a backend doesn't exist yet
    // (just destroyed above), so the CPU size is the only sane baseline —
    // `runChunk` bumps this to the GPU initial itself, once, right after it
    // lazily creates a GPU backend (see its doc).
    this.chunkSize = this.initialChunkSize;
    // The color sums a fresh accumulation will produce depend on the
    // CURRENT paletteSpec/colorMode — rebuilt here (not just in `start`) so a
    // live setPalette's restart picks up the new palette (see
    // buildFourDColor's doc).
    this.scene.rebuildFourDColor();
    this.emitSupersampleNote(effective, requested);
    this.ensureRunning();
  }

  /** Discard and accumulate again at the supersample last asked for. */
  private restart(): void {
    this.startAccumulation(this.selection.requestedSupersample);
  }

  private emitSupersampleNote(effective: number, requested: number): void {
    this.emit({
      type: "supersampleNote",
      effective: effective < requested ? effective : null,
      requested,
    });
  }

  private setSupersample(requested: number): void {
    if (!this.scene.hasGeometry()) return; // no active session yet.
    const newEffective = this.selection.computeEffectiveSupersample(requested);
    if (newEffective !== this.selection.effectiveSupersample) {
      this.startAccumulation(requested);
    } else {
      // The effective size didn't change (e.g. two requested values already
      // clamp to the same one), so nothing to restart — but the note's
      // "(from Nx)" wording would otherwise go stale, still naming whatever
      // was requested the last time a restart actually ran.
      this.selection.noteRequest(requested);
      this.emitSupersampleNote(newEffective, requested);
    }
  }

  private ensureRunning(): void {
    if (this.run.running) return;
    if (!this.scene.hasGeometry()) return;
    if (this.run.iterationsDone >= this.run.iterationsBudget) return;
    this.run.running = true;
    this.schedule(() => {
      void this.runChunk();
    });
  }

  /**
   * Advance the current accumulation by one chunk, refresh the display on
   * the throttled cadence, and reschedule until the iteration budget is
   * met. `async` so a GPU backend's genuinely-asynchronous
   * accumulate/snapshot/creation calls can be awaited — but every `await`
   * below is guarded by `isPromiseLike` (see its doc), so a CPU-only
   * accumulation never actually suspends: it runs exactly as synchronously
   * as a CPU-only accumulation always has, which is what lets
   * flame-worker-core.test.ts's synchronous `scheduler.drain()` keep
   * driving every CPU-only test to completion unmodified — an
   * unconditional `await` here would instead make even a CPU chunk yield to
   * the microtask queue, and a plain synchronous `while` loop can never
   * catch that continuation (see `isPromiseLike`'s doc).
   *
   * Generation handling: `gen` is this call's accumulation
   * identity, captured on entry. Because backend creation and accumulation
   * can both genuinely suspend (the GPU paths), a `setSupersample`/
   * `setPalette`/`setFourDView`/`setSymmetry`/OOM-ratchet/GPU-failure restart can land on
   * this session WHILE this call is suspended — `startAccumulation` bumps
   * the run's generation, destroys its backend, and — because `run.running`
   * is still `true` (this very call hasn't returned yet) — its own
   * `ensureRunning()` no-ops, leaving THIS call as the only thing that will
   * ever reschedule the loop. So every point below that resumes from an
   * `await` re-checks `gen !== run.generation` and, if superseded, cleans
   * up anything only this stale call owns (an orphaned just-created
   * backend nobody has installed yet) and calls `run.running = false;
   * this.ensureRunning();` — which this time actually schedules the new
   * generation's first chunk, hanging the loop off to it rather than
   * letting it die or double-running it.
   */
  private async runChunk(): Promise<void> {
    const run = this.run;
    const gen = run.generation;
    // Re-checked here, not just in ensureRunning's gate before scheduling:
    // a chunk already scheduled runs regardless of what happens in between
    // (JS is single-threaded, but a `setIterationsBudget` command handled
    // before this chunk fires doesn't retroactively unschedule it).
    // `hasGeometry()` covers whichever dimension this session runs in (this
    // one loop drives 3D and 4D alike; see `createBackend`).
    if (!this.scene.hasGeometry()) {
      run.running = false;
      return;
    }

    // A budget LOWERED below iterationsDone in the meantime (or one that was
    // never raised past it) must stop here too — without this,
    // `iterationsBudget - iterationsDone` below goes negative and silently
    // corrupts the progress count instead of just finishing. Split out from
    // the prepared/projection bail above: unlike that,
    // this case may still owe the finished-frame adaptive display — a
    // snapshotDisplay-capable (GPU) backend's progressive due ticks
    // deliberately never take a full snapshot (see
    // FlameAccumBackend.snapshotDisplay's doc), so `setIterationsBudget`'s
    // lowered-mid-render branch can't safely redisplay from it itself (see
    // that branch's own doc) — THIS pending chunk (guaranteed to run, since
    // mid-render implies `running` was true when the budget changed) is
    // where that finished frame actually gets produced instead.
    // `finalFrameDisplayed` (see its doc) makes this idempotent: a chunk
    // that re-enters here after the render is already fully displayed just
    // bails, without redoing the fetch+rebuild+send.
    if (run.iterationsDone >= run.iterationsBudget) {
      if (!this.display.finalFrameDisplayed && run.backend !== null) {
        const backend = run.backend;
        let snap: FlameHistogram;
        try {
          const snapResult = backend.snapshot();
          snap = isPromiseLike(snapResult) ? await snapResult : snapResult;
        } catch (e) {
          // Mirrors the due branch's own finished-snapshot catch below
          // exactly (gen-recheck first, then the GPU-recovery / CPU-error
          // split) — kept as a separate, inline copy rather than a shared
          // helper: the two call sites sit in different control-flow
          // shapes (this one always bails outright; the due branch's falls
          // through to the reschedule-or-stop tail), and threading a helper
          // through both would either flatten that difference back out via
          // an extra tri-state return value or muddy the generation dance
          // this method's own doc describes — inline duplication reads more
          // clearly here than the abstraction would.
          if (gen !== run.generation) {
            run.running = false;
            this.ensureRunning();
            return;
          }
          if (backend.kind === "gpu") {
            this.selection.handleGpuFailure(e, "midrender", "GPU snapshot");
            run.running = false;
            this.ensureRunning();
          } else {
            run.running = false;
            this.emit({ type: "error", message: describeError(e) });
          }
          return;
        }
        if (gen !== run.generation) {
          run.running = false;
          this.ensureRunning();
          return;
        }
        // Starts the banded adaptive pass, which latches `finalFrameDisplayed`
        // and sends the frame when it completes — see
        // `FlameWorkerDisplay`'s `beginAdaptiveRebuild`.
        this.display.refresh(snap, true);
      }
      // backend === null here means the budget was lowered before any chunk
      // ever ran this accumulation — nothing has been accumulated yet, so
      // there is nothing to display; bail as today.
      run.running = false;
      return;
    }

    // Lazily bring up this accumulation's backend — not in
    // startAccumulation, which is a synchronous command handler and can't
    // await the (possibly async) GPU factory.
    if (run.backend === null) {
      const createdResult = this.selection.createBackend();
      const created = isPromiseLike(createdResult)
        ? await createdResult
        : createdResult;
      if (created === null || gen !== run.generation) {
        // Superseded while the factory was in flight — by a live command's
        // restart, or (`null`) by the factory's own failure ladder
        // restarting at a smaller supersample (see this method's doc and
        // handleGpuFailure). Nobody else references `created` — it was
        // never installed as the run's backend — so release it now rather
        // than leak it (a no-op for CPU, real cleanup for GPU).
        created?.destroy();
        run.running = false;
        this.ensureRunning();
        return;
      }
      run.backend = created;
      // A GPU backend just came up: its dispatch granularity dwarfs a CPU
      // chunk (see FLAME_GPU_CHUNK_INITIAL's doc) — bump off the CPU-sized
      // value startAccumulation just reset chunkSize to, rather than wait
      // for adaptChunkSize to climb there one 2x step at a time. The
      // equality check is always true here in practice (backend creation
      // only ever happens immediately after that reset, before anything
      // else can touch chunkSize) — kept explicit rather than unconditional
      // so the intent ("bump only the first GPU chunk after a backend
      // comes up") reads directly at the call site instead of leaning on
      // that ordering invariant silently.
      if (created.kind === "gpu" && this.chunkSize === this.initialChunkSize) {
        this.chunkSize = FLAME_GPU_CHUNK_INITIAL;
      }
      this.emit({
        type: "backend",
        backend: created.kind,
        adapter: created.adapterLabel,
        software: created.software,
        ...this.selection.cpuReason(created),
      });
    }
    const backend = run.backend;

    // Instrumentation: this chunk's steady-state start (AFTER any
    // one-time backend creation above, so backend-bring-up cost isn't charged
    // to steady-state throughput) and the scheduling gap since the previous
    // chunk's work ended. Both guarded — a non-instrumented run reads the
    // clock exactly where it always did (t0/t1 around accumulate).
    const tEntry = this.instrument ? this.now() : 0;
    const gapMs =
      this.instrument && this.lastChunkEndAt !== undefined
        ? tEntry - this.lastChunkEndAt
        : 0;

    const chunk = Math.min(
      this.chunkSize,
      run.iterationsBudget - run.iterationsDone,
    );
    // Only the FIRST accumulate call for a given backend allocates (inside
    // accumulateFlame, CPU side) — a later call resuming an already-
    // allocated histogram isn't expected to newly fail for memory reasons,
    // so only a fresh-start failure gets the shrink-and-retry treatment
    // below; anything else is a real bug and should surface, not be
    // swallowed. Still exactly "no snapshot yet", not something
    // read off the backend: the very first chunk after ANY (re)start is
    // unconditionally "due" (`lastDownsampleAt` is freshly `undefined` — see
    // the `due` computation below), so that very chunk's snapshot is in
    // hand before `runChunk` can be called again — this session-level
    // flag correctly tracks "fresh start" across every backend. (A
    // snapshotDisplay-capable GPU backend's progressive due ticks take no
    // snapshot — see that method's doc — so the "first due chunk takes a
    // snapshot" invariant above doesn't hold universally. It still holds everywhere
    // `wasFreshStart` is actually READ, though: this flag is only ever
    // consulted below, in the CPU-only OOM-ratchet catch, which a GPU
    // backend's `accumulate` failure never reaches — it takes the
    // unconditional `backend.kind === "gpu"` branch first, several lines
    // down. CPU backends never have `snapshotDisplay`, so wherever this
    // flag is read, its computation above holds correctly.)
    const wasFreshStart = !this.display.hasSnapshot;
    const t0 = this.now();
    let actual: number;
    try {
      const result = backend.accumulate(chunk);
      actual = isPromiseLike(result) ? await result : result;
    } catch (e) {
      if (gen !== run.generation) {
        // Superseded while accumulating — the new generation already owns
        // its own backend/state; this stale failure carries nothing useful.
        run.running = false;
        this.ensureRunning();
        return;
      }
      if (backend.kind === "gpu") {
        // GPU failure recovery: a GPU accumulate failure at a big
        // supersample IS very often a size signal — measured
        // allocation ceilings far below reported limits, moving with live
        // memory pressure, and surfacing mid-render when create-time scopes
        // miss them — so handleGpuFailure's ladder retries smaller ON the
        // GPU (then one fresh-device retry, then the permanent CPU ratchet).
        this.selection.handleGpuFailure(e, "midrender", "GPU accumulation");
        run.running = false;
        this.ensureRunning();
        return;
      }
      run.running = false;
      if (wasFreshStart && this.selection.effectiveSupersample > 1) {
        // The proactive budget estimate (clampSupersampleToBudget) wasn't
        // conservative enough for this device at this size — learn that and
        // retry smaller, rather than failing every attempt forever.
        // requested state (the user's slider) is untouched: this is a
        // capability ceiling, not the user's request.
        this.selection.learnCpuCeiling();
        this.restart();
      } else {
        // Nothing smaller left to fall back to (already at 1x), or this
        // wasn't even a fresh allocation — surface it; the main thread
        // returns to the explorer rather than retrying forever.
        this.emit({ type: "error", message: describeError(e) });
      }
      return;
    }
    if (gen !== run.generation) {
      // Succeeded, but superseded while in flight — discard the result
      // rather than folding a stale generation's work into the new one's
      // iterationsDone/histogram.
      run.running = false;
      this.ensureRunning();
      return;
    }

    const t1 = this.now();
    // `actual`, not `chunk`: a backend may retire MORE than it was asked
    // for (GPU rounds up to its dispatch granularity — see
    // FlameAccumBackend's doc) — iterationsDone may end up slightly ABOVE
    // iterationsBudget, which is fine: the `finished`/`due` checks below
    // only ever compare `>=`.
    run.iterationsDone += actual;
    this.adaptChunkSize(t1 - t0);

    const finished = run.iterationsDone >= run.iterationsBudget;
    const due = finished || this.display.isRefreshDue(t1);
    // Bracket the WHOLE redisplay (readback + convert + display) so its
    // cost is attributed apart from accumulate. Reading the clock here (not
    // inside the branches) leaves their control flow untouched; a superseded/
    // failed readback returns early and never reaches the meter feed below.
    const tReadback0 = this.instrument && due ? this.now() : 0;
    if (due) {
      if (!finished && backend.snapshotDisplay !== undefined) {
        // GPU progressive display path: the downsample runs
        // resident on the device, reading back only a display-resolution
        // histogram — no full w*h*ss^2 readback + CPU downsampleFlame every
        // tick (see FlameAccumBackend.snapshotDisplay's doc). The full snapshot
        // is deliberately NOT refreshed here: only the full-snapshot branch
        // below (which this `!finished` guard always routes away from while
        // a GPU backend is still mid-render) and the budget-met entry bail
        // above ever populate it.
        const { slot, index } = this.display.takeDisplaySlot();
        let result: FlameHistogram;
        try {
          const resultOrPromise = backend.snapshotDisplay(slot);
          result = isPromiseLike(resultOrPromise)
            ? await resultOrPromise
            : resultOrPromise;
        } catch (e) {
          // Mirrors the full-snapshot catch below (gen-recheck first, then
          // the GPU recovery ladder) but with no CPU flavor to fall through
          // to: `snapshotDisplay` only ever exists on a GPU backend (see
          // that method's doc — the CPU backend never implements it), so
          // routing to handleGpuFailure unconditionally (rather than
          // branching on `backend.kind`, as the other two catches in this
          // method do) is exact, not a simplifying assumption.
          if (gen !== run.generation) {
            run.running = false;
            this.ensureRunning();
            return;
          }
          this.selection.handleGpuFailure(
            e,
            "midrender",
            "GPU display downsample",
          );
          run.running = false;
          this.ensureRunning();
          return;
        }
        if (gen !== run.generation) {
          run.running = false;
          this.ensureRunning();
          return;
        }
        this.display.adoptSlot(result, index);
        this.display.markRefreshed(t1);
        this.display.sendProgress();
      } else {
        let snap: FlameHistogram;
        try {
          const snapResult = backend.snapshot();
          snap = isPromiseLike(snapResult) ? await snapResult : snapResult;
        } catch (e) {
          // Mirrors the accumulate catch above: a GPU readback can fail on
          // its own (e.g. a device lost between a successful accumulate and
          // this snapshot) independently of accumulate ever failing, and
          // letting that rejection escape `runChunk` unhandled would trip
          // the main thread's generic worker.onerror ("crashed") path
          // instead of the graceful fallback accumulate failures get for the
          // exact same underlying event — inconsistent recovery for the same
          // failure.
          if (gen !== run.generation) {
            run.running = false;
            this.ensureRunning();
            return;
          }
          if (backend.kind === "gpu") {
            this.selection.handleGpuFailure(e, "midrender", "GPU snapshot");
            run.running = false;
            this.ensureRunning();
          } else {
            // CpuFlameBackend.snapshot only throws on a broken invariant (see
            // its doc) — not a retryable/ratchetable condition like the CPU
            // accumulate OOM path above — so there is nothing smaller to try;
            // surface it exactly like the accumulate catch's own CPU branch.
            run.running = false;
            this.emit({ type: "error", message: describeError(e) });
          }
          return;
        }
        if (gen !== run.generation) {
          run.running = false;
          this.ensureRunning();
          return;
        }
        this.display.refresh(snap, finished);
        this.display.markRefreshed(t1);
        // A progressive redisplay (CPU backend, not finished) is synchronous
        // and is sent right here, as always. The FINISHED adaptive pass is
        // banded: it owns the send and the `finalFrameDisplayed` latch, and
        // completes on a later scheduled band — see `FlameWorkerDisplay`.
        if (!finished) this.display.sendProgress();
      }
    }

    // Feed this chunk's phase timings to the meter and periodically log
    // a summary. Reaching here means the chunk's accumulate (and any due
    // redisplay) both succeeded for the current generation. `now` also stamps
    // the chunk's end so the NEXT chunk can attribute the scheduling gap.
    if (this.instrument && this.perf) {
      const now = this.now();
      const summary = this.perf.record({
        accumulateMs: t1 - t0,
        iterations: actual,
        readbackMs: due ? now - tReadback0 : 0,
        gapMs,
        wallMs: now - tEntry,
        chunkSize: this.chunkSize,
        backendKind: backend.kind,
      });
      if (summary !== null) this.log(summary);
      this.lastChunkEndAt = now;
    }

    if (finished) {
      run.running = false;
    } else {
      this.schedule(() => {
        void this.runChunk();
      });
    }
  }

  private adaptChunkSize(elapsed: number): void {
    if (elapsed <= 0) return;
    // Damped multiplicative correction (capped to 0.5x-2x per chunk) so one
    // slow chunk (e.g. a GC pause) doesn't overcorrect wildly. Target/bounds
    // are picked by the CURRENT backend's kind (see the FLAME_GPU_* consts'
    // doc for why the GPU numbers are so much larger); falls back to the CPU
    // numbers if somehow called with no backend up yet, though in practice
    // this only ever runs right after a successful accumulate, which always
    // has one.
    const gpu = this.run.backend?.kind === "gpu";
    const budgetMs = gpu ? FLAME_GPU_FRAME_BUDGET_MS : FLAME_FRAME_BUDGET_MS;
    const minChunk = gpu ? FLAME_GPU_CHUNK_MIN : FLAME_CHUNK_MIN;
    const maxChunk = gpu ? FLAME_GPU_CHUNK_MAX : FLAME_CHUNK_MAX;
    const scale = Math.min(2, Math.max(0.5, budgetMs / elapsed));
    this.chunkSize = Math.round(
      Math.min(maxChunk, Math.max(minChunk, this.chunkSize * scale)),
    );
  }
}

/**
 * THE STRIP QUEUE. Every picture that Surface traces through WebGL goes to the card
 * through here, a strip at a time, so that no single submission outruns the driver's
 * watchdog (the kernel-confirmed i915 preemption hang). A canvas has one queue. The
 * live preview and settle advance their job once a frame; the two drains of a save
 * run theirs to its end. They differ in how they wait, not in how they submit.
 *
 * WHY FENCES. Waiting for a strip with a readback costs 10 to 25 ms on Mesa/Iris
 * however small the strip is, and a capped fold picture has thousands of them. One
 * wait for each made 55 s out of about 2 s of work. A fence costs some 50 us a strip,
 * so the caps that keep each submission safe come almost for free.
 *
 * The queue never looks at what a strip draws: 3D and 4D, every formula and every
 * light are the same to it. It knows the card and the page only by the two interfaces
 * below (`surface-scene-strips.ts` is WebGL and the browser). In tests
 * `strip-queue.fixture.ts` stands in for both, which proves the bookkeeping and not a
 * driver. The record, with the faults that each rule here answers, is
 * docs/surface-strip-pipeline.md.
 */
import {
  queuedPxPrices,
  stripJobCoverage,
  SURFACE_STRIP_QUEUE_WORST_MS,
  type StripJob,
  type StripMark,
  type StripMarkState,
} from "./strip-job";
import type { Strip } from "./strip-planner";

/** Predicted in-flight GPU work (ms) the pipelined strip pump keeps
 * queued: deep enough to saturate the GPU between rAF polls,
 * short enough that a present-on-drain gap or an interrupting
 * invalidation waits behind at most a few hundred milliseconds of stale
 * strips. */
const SURFACE_STRIP_QUEUE_MS = 600;
/** Cap on strips submitted per pump call — bounds the refill loop's own
 * CPU cost (draw setup + flush per strip) per animation frame when the
 * estimate prices strips near-free. */
const SURFACE_STRIP_MAX_SUBMITS_PER_PUMP = 256;
/** Predicted cost (ms) at which a fence group closes. MEASURED by A/B:
 * every sync point — fence observation or forced-completion
 * readback alike — costs ~66-90ms of wall on this stack REGARDLESS of the
 * strips behind it, which made per-strip fences cost `strips x 80ms` (the
 * whole main-vs-branch settle gap: ~50 strips on main vs hundreds under
 * the safety caps). Strips still go out as individually flushed draw
 * groups — the flush is the watchdog's preemption boundary — but only
 * every ~this much predicted work pays a fence, so the sync tax is
 * amortized across the group while measurement granularity stays useful
 * for the planner. */
const SURFACE_STRIP_FENCE_GROUP_MS = 300;
/** Strip count at which a fence group closes regardless of predicted
 * cost — bounds how much REAL work an estimate-lagged group can hold at
 * a cost-band entry (each strip is individually capped, so a group is at
 * most this many worst-case strips), and keeps a mispriced cheap run
 * from riding one fence so long that a batch measurement means
 * nothing. */
const SURFACE_STRIP_FENCE_GROUP_MAX = 8;
/** Fixed cost (ms) of one sync-point observation on this stack — fence
 * service or forced-completion readback alike, measured ~66-90ms on
 * Iris/ANGLE/Chromium regardless of the work behind it (measured A/B).
 * Batch measurements subtract it so the planner, the worst-price
 * evidence, and the queue all price MARGINAL trace work; leaving it in
 * inflated the evidence ~5x, which tightened the caps 5x, which
 * quintupled the strip count, which multiplied the tax — the vicious
 * cycle that made capped settles ~15x slower than main. On stacks with a
 * cheaper sync point the subtraction under-prices batches once, and the
 * five-percent floor plus the planner's growth cap converge the estimate
 * within a couple of groups. */
const SURFACE_STRIP_SYNC_TAX_MS = 80;
/** Sync-collapse escape (ms): a no-prior job joining strips serially
 * (light-system fast path) that measures a strip past this is not light —
 * it seeds the pipelined regime's estimate instead of paying a
 * ~10-25ms forced-completion drain per strip for thousands of strips
 * (the perf-review regression that made the pump pipelined). */
const SURFACE_STRIP_SYNC_ESCAPE_MS = 25;
/** Limit all of the synchronous probe work to one short turn plus the last strip. */
const SURFACE_STRIP_SYNC_TURN_MS = 50;
/** A cancelled save can wait this long for work it already submitted. */
const SURFACE_STRIP_CANCEL_WAIT_MS = 5_000;
/** Look at fences between frames when the page's animation clock runs slowly. */
const SURFACE_STRIP_POLL_BACKSTOP_MS = 120;
/** `?surfperf` tells of any batch that took longer than this (ms): the field signal
 * for the GPU-watchdog class. A healthy
 * planner never plans a strip past `STRIP_WORST_CASE_CAP_MS` of
 * worst-case cost, so a heavy-strip log is either the bounded
 * cheap-to-expensive transition (expected, rare, ~seconds at most) or
 * evidence the priors are wrong on this hardware. */
const HEAVY_STRIP_MS = 500;

/** The graphics card. `Target` is what a picture is drawn into. */
export interface StripCard<Target> {
  /** Its context is gone. It draws nothing any more, and calls everything done. */
  readonly lost: boolean;
  /** Draw a strip, and leave the target bound and clipped to it. */
  draw(target: Target, strip: Strip): void;
  /** Send off what has been drawn, as a submission of its own. */
  submit(): void;
  /** Mark the end of the line, or null if the context is dying. */
  mark(): StripMark | null;
  /** Stand still until the last strip is finished, or everything in the target that is
   * bound. */
  waitFor(strip?: Strip): void;
  /** Unbind the target and open all of it again. */
  release(target: Target): void;
  /** Stand still until the card has done everything it was given for this target. */
  join(target: Target): void;
}

/** The web page that waits for the card. */
export interface StripPage {
  /** Its clock, in ms. */
  now(): number;
  /** Hand it back between two looks at the card. */
  turn(): Promise<void>;
  /** Arrange a later, cancellable observation without asking for a frame. */
  schedulePoll(delayMs: number, poll: () => void): () => void;
  /** Who listens to `?surfperf`, if anybody does. */
  log?(line: string): void;
}

/** How a drain ended. "ceiling" is the spending limit, a refusal that the caller
 * reports. "cancelled" is the user's own choice. "cancel-timeout" also
 * reports that the submitted work did not finish in time. */
export type DrainOutcome =
  "done" | "ceiling" | "cancelled" | "cancel-timeout" | "context-lost";

/** What a pump call leaves its caller to do. The owner of a finished or lost job
 * retires it once, by its own rules. */
export interface PumpResult {
  done: boolean;
  /** The queue has run dry on schedule: this is the moment to show the picture. */
  present: boolean;
  /** The context died, so nothing of this picture landed. */
  lost: boolean;
}

/** The strips of dropped jobs that the card has still to work off. */
interface StripBacklog {
  entries: { mark: StripMark; px: number }[];
  px: number;
  /** Since when the card has been busy with the oldest of them. */
  busyMark: number;
  /** What they may still take (ms) by their own jobs' estimates. Nobody watches the
   * backlog while it waits, so without this an adoption minutes later would take all
   * that idle time for work. */
  predictedMs: number;
}

export interface StripBacklogSnapshot {
  count: number;
  px: number;
  busyMark: number;
  predictedMs: number;
}

/** Takes the fixed price of a wait off what a batch took, but never more than leaves
 * 5% of it, so that a card that waits cheaply cannot price its pixels at nothing. */
function marginalMs(ms: number): number {
  return Math.max(ms - SURFACE_STRIP_SYNC_TAX_MS, ms * 0.05);
}

export class StripQueue<Target> {
  /** Deleting a dropped job's fences does not recall its strips: the card still
   * works them off ahead of everything that follows. When they were forgotten, every
   * new job of a drag stacked its first strip behind them, and charged their time to
   * its own pixels (measured at about 90 times the truth on a 4D kaleidoscope). */
  private backlog: StripBacklog | null = null;
  private readonly scheduledPolls = new WeakMap<StripJob, () => void>();

  constructor(
    private readonly card: StripCard<Target>,
    private readonly page: StripPage,
  ) {}

  /**
   * Take what the card has finished, hand it more, and never wait for it, with two
   * exceptions: a job that is still thought cheap is traced on the spot
   * ({@link collapse}), and a card that refuses a fence is asked with a readback.
   *
   * SHOWING THE PICTURE. The blit to the canvas joins the same line as the strips.
   * Behind a full queue it held up the page's own frames for seconds. So every
   * `presentIntervalMs` the queue is left to run dry, and the caller shows the
   * picture into that gap.
   */
  pump(job: StripJob, target: Target): PumpResult {
    const { card, page } = this;
    const { diagnostic } = job;
    // A lost context draws nothing, and its fences and readbacks "succeed" at once.
    // Without this the whole picture was worked off as empty strips and passed for
    // finished, a clean miss in every pixel.
    if (card.lost) return this.lost(job);
    diagnostic.lastPumpAt = page.now();
    diagnostic.lastQueueBudgetMs = SURFACE_STRIP_QUEUE_MS;
    diagnostic.lastExitReason = "pumping";
    if (job.presentDue === 0) {
      job.stat.t0 = page.now();
      job.presentDue = job.stat.t0 + job.presentIntervalMs;
    }
    job.stat.calls += 1;
    // Only on an EMPTY queue. A job without a price that took over a backlog looks at
    // those fences first: a wait here would stand behind all of them and charge them
    // to one strip.
    if (job.msPerPxEstimate === null && job.inFlight.length === 0) {
      const done = !this.collapse(job, target) || job.planner.done;
      // No next call would notice a loss during the last strip.
      if (card.lost) return this.lost(job);
      diagnostic.lastExitReason = done ? "sync-complete" : "sync-budget";
      diagnostic.lastPumpExitAt = page.now();
      return { done, present: done, lost: false };
    }
    this.collect(job);
    const now = page.now();
    const present =
      job.inFlight.length === 0 && now >= job.presentDue && !job.refillOwed;
    if (present) {
      // The next call OWES a refill, even if it comes past the next due time.
      // Without that debt, a page with a frame a second showed the picture on
      // every call and never went on with it.
      job.refillOwed = true;
      job.stat.presents += 1;
      job.presentDue = now + job.presentIntervalMs;
      diagnostic.lastExitReason = "present-gap";
    } else {
      this.refill(job, target, now);
    }
    card.release(target);
    if (card.lost) return this.lost(job);
    this.schedulePoll(job);
    diagnostic.lastPumpExitAt = page.now();
    return {
      done: job.planner.done && job.inFlight.length === 0,
      present,
      lost: false,
    };
  }

  private lost(job: StripJob): PumpResult {
    this.stopPoll(job);
    const { diagnostic } = job;
    diagnostic.lastExitReason = "context-lost";
    diagnostic.lastPumpExitAt = this.page.now();
    return { done: true, present: false, lost: true };
  }

  /** Observe completion on a slow frame clock. The pump owns batch retirement. */
  private schedulePoll(job: StripJob): void {
    if (job.inFlight.length === 0 || this.scheduledPolls.has(job)) return;
    const stop = this.page.schedulePoll(SURFACE_STRIP_POLL_BACKSTOP_MS, () => {
      this.scheduledPolls.delete(job);
      const tail = job.inFlight.at(-1);
      if (!tail || this.card.lost) return;
      const now = this.page.now();
      const lastLook = job.diagnostic.lastFencePollAt ?? job.busyMark;
      if (now - (lastLook ?? now) >= SURFACE_STRIP_POLL_BACKSTOP_MS) {
        const state = this.poll(job, tail.mark, now);
        if (state === "reached") {
          job.queueReadyAt = now;
          return;
        }
        if (state === "waiting") job.tailWaitingAt = now;
      }
      this.schedulePoll(job);
    });
    this.scheduledPolls.set(job, stop);
  }

  private stopPoll(job: StripJob): void {
    this.scheduledPolls.get(job)?.();
    this.scheduledPolls.delete(job);
  }

  private poll(job: StripJob, mark: StripMark, now: number): StripMarkState {
    const state = mark.state();
    job.diagnostic.fencePolls += 1;
    job.diagnostic.lastFenceState = state;
    job.diagnostic.lastFencePollAt = now;
    return state;
  }

  /**
   * Submit strips until enough work waits. Each strip is flushed as a submission of
   * its own, which is where the driver may step in. Only a GROUP of them gets a
   * fence, because looking at one costs about 80 ms whatever stands behind it.
   *
   * TWO BOUNDS. What waits is priced as it was last measured, so that the card stays
   * busy. That estimate is one batch behind, and the dear parts of a fold picture
   * cost 100 to 1,000 times the cheap ones: the queue once took in 16 to 22 s of
   * unforeseen work at the edge of one. So it is also priced at its worst, and an
   * empty queue always takes one strip.
   */
  private refill(job: StripJob, target: Target, since: number): void {
    const { card, page } = this;
    const { planner, diagnostic } = job;
    let now = since;
    // A refill that is owed is bounded by the prices alone, not by the clock.
    const owed = job.refillOwed;
    let submits = 0;
    let groupPx = 0;
    let groupStrips = 0;
    /** Why no strip may follow now, or null if one may. A bound says "not below"
     * instead of "above", so that a price that is no number stops the queue. */
    const full = (): string | null => {
      if (planner.done) return "planner-done";
      // Only behind an adopted backlog that nothing has priced yet. The estimate
      // would read 0 and let everything through.
      if (job.msPerPxEstimate === null) return "waiting-for-price";
      if (now >= job.presentDue && !owed) return "waiting-for-present-drain";
      if (submits >= SURFACE_STRIP_MAX_SUBMITS_PER_PUMP) return "submit-limit";
      const { likely, worst } = queuedPxPrices(job);
      const waitingPx = job.inFlightPx + groupPx;
      if (!(waitingPx * likely < SURFACE_STRIP_QUEUE_MS))
        return "estimate-budget";
      if (!(waitingPx * worst < SURFACE_STRIP_QUEUE_WORST_MS))
        return "worst-budget";
      return null;
    };
    const closeGroup = (): boolean => {
      if (groupPx === 0) return true;
      const mark = card.mark();
      if (!mark) {
        diagnostic.fenceFailures += 1;
        return false;
      }
      diagnostic.fencesCreated += 1;
      job.busyMark ??= page.now();
      job.inFlight.push({ mark, px: groupPx, inherited: false });
      job.inFlightPx += groupPx;
      groupPx = 0;
      groupStrips = 0;
      return true;
    };
    let why = full();
    while (why === null) {
      // Null and not the estimate: `collect` has reported each batch at the width it
      // was measured at. The same figure at the width of one strip would be a
      // measurement that nobody made.
      const strip = planner.next(null)!;
      card.draw(target, strip);
      card.submit();
      diagnostic.flushes += 1;
      job.stat.strips += 1;
      groupPx += strip.px;
      groupStrips += 1;
      if (
        (groupPx * queuedPxPrices(job).likely >= SURFACE_STRIP_FENCE_GROUP_MS ||
          groupStrips >= SURFACE_STRIP_FENCE_GROUP_MAX) &&
        !closeGroup()
      ) {
        // The context is dying. Wait for the group with a readback, so that the job
        // still comes to an end.
        const t0 = page.now();
        card.waitFor(strip);
        const ms = page.now() - t0;
        job.spentMs += ms;
        job.msPerPxEstimate = ms / Math.max(1, groupPx);
        planner.observe(ms, groupPx);
        groupPx = 0;
        groupStrips = 0;
      }
      submits += 1;
      job.refillOwed = false;
      now = page.now();
      why = full();
    }
    diagnostic.lastExitReason = why;
    if (!closeGroup()) card.waitFor();
  }

  /**
   * Take off the queue what the card has finished, and learn from it.
   *
   * `assumeComplete` takes everything WITHOUT asking, and only {@link drainSync} may
   * say so, right after it has waited for the card. The state of a fence is brought
   * up to date by the page's event loop, so a loop that never returns to it reads
   * "waiting" for ever: a thumbnail of 4.3 s became a hang of more than 300 s, which
   * not even the spending limit could end, because nothing was ever counted as spent.
   *
   * Own pixels get their share of measured time. The planner can learn from
   * the whole batch, including inherited pixels. If even the timer could not
   * look within two intervals, a completion only bounds the work from above.
   * Keep the existing price unless an earlier waiting fence proves it too low.
   */
  private collect(job: StripJob, assumeComplete = false): void {
    const { diagnostic } = job;
    const now = this.page.now();
    const busySince = job.busyMark ?? now;
    const headWaitingAt = job.headWaitingAt ?? busySince;
    const readyAt = job.queueReadyAt ?? now;
    let px = 0;
    let ownPx = 0;
    let groups = 0;
    while (job.inFlight.length > 0) {
      const head = job.inFlight[0];
      if (!assumeComplete && job.queueReadyAt === null) {
        const state = this.poll(job, head.mark, now);
        // The card works in order, so the first unfinished group ends the batch. A
        // failed one counts as finished, or this never ends.
        if (state === "waiting") {
          job.headWaitingAt = now;
          break;
        }
      }
      head.mark.release();
      diagnostic.fencesRetired += 1;
      job.inFlight.shift();
      job.inFlightPx -= head.px;
      if (head.inherited) job.inheritedPx -= head.px;
      else ownPx += head.px;
      px += head.px;
      groups += 1;
    }
    if (groups > 0) {
      // The tail's wait only proves the busy time of a batch that reached it.
      const tailWaitingAt =
        job.inFlight.length === 0
          ? (job.tailWaitingAt ?? busySince)
          : busySince;
      const knownBusyThrough = Math.max(
        busySince,
        headWaitingAt,
        tailWaitingAt,
      );
      const incomplete =
        !assumeComplete &&
        readyAt - knownBusyThrough > 2 * SURFACE_STRIP_POLL_BACKSTOP_MS;
      const busyMs = (incomplete ? knownBusyThrough : readyAt) - busySince;
      job.timingIncomplete ||= incomplete;
      job.spentMs += busyMs * (ownPx / px);
      const ms = marginalMs(busyMs);
      const pxEstimate = ms / px;
      const { interceptMs, marginalMsPerPx } = job.planner.cost;
      if (
        !incomplete ||
        (pxEstimate > (job.msPerPxEstimate ?? 0) &&
          ms > interceptMs + marginalMsPerPx * px)
      ) {
        job.msPerPxEstimate = pxEstimate;
        job.planner.observe(ms, px);
      }
      job.stat.polls += 1;
      if (busyMs > HEAVY_STRIP_MS) {
        this.page.log?.(
          `[surfperf] heavy batch px=${px} strips=${groups}` +
            ` ms=${busyMs.toFixed(0)}`,
        );
      }
    }
    if (groups > 0 || job.inFlight.length === 0) {
      job.busyMark = job.inFlight.length > 0 ? now : null;
    }
    if (job.inFlight.length === 0) {
      job.queueReadyAt = null;
      job.headWaitingAt = null;
      job.tailWaitingAt = null;
      this.stopPoll(job);
    }
  }

  /** Trace a job that nothing prices on the spot, a strip and a wait at a time. A
   * cheap picture is finished within this call, in a handful of strips. A strip of
   * more than {@link SURFACE_STRIP_SYNC_ESCAPE_MS}, or a turn that has used
   * its total budget, seeds the job's first price and yields the rest of the
   * picture back to the pipelined pump. True if the job changes pace. */
  private collapse(job: StripJob, target: Target): boolean {
    const { card, page } = this;
    const deadline = page.now() + SURFACE_STRIP_SYNC_TURN_MS;
    let lastMs: number | null = null;
    let escaped = false;
    for (;;) {
      const strip: Strip | null = job.planner.next(lastMs);
      if (!strip) break;
      card.draw(target, strip);
      job.diagnostic.syncStrips += 1;
      const t0 = page.now();
      card.waitFor(strip);
      lastMs = page.now() - t0;
      job.spentMs += lastMs;
      // Here too: the planner is never asked for a strip after the last one.
      job.planner.observe(lastMs, strip.px);
      if (lastMs > HEAVY_STRIP_MS) {
        page.log?.(
          `[surfperf] heavy strip px=${strip.px} ms=${lastMs.toFixed(0)}`,
        );
      }
      if (lastMs > SURFACE_STRIP_SYNC_ESCAPE_MS || page.now() >= deadline) {
        job.msPerPxEstimate = marginalMs(lastMs) / Math.max(1, strip.px);
        escaped = true;
        break;
      }
    }
    card.release(target);
    return escaped;
  }

  /**
   * Run a job to its end within this call, for an exported film's frames and for
   * thumbnails. It waits once for each queueful. With a wait for each strip, a
   * picture that the live view finished in 19 s was at 37% after 60 (SwiftShader).
   *
   * The page stands still meanwhile, without a percentage or a Cancel button. So once
   * the job has taken `spendCeilingMs`, it gives up and the caller says why.
   */
  drainSync(
    job: StripJob,
    target: Target,
    spendCeilingMs: number,
  ): Exclude<DrainOutcome, "cancelled" | "cancel-timeout"> {
    for (;;) {
      const { done, lost } = this.pump(job, target);
      if (lost) return "context-lost";
      if (done) return "done";
      const abort = job.spentMs > spendCeilingMs;
      // The pump has handed over all it may, so nothing moves until the card has
      // caught up. This is also all that giving up owes the queue.
      this.card.join(target);
      this.collect(job, true);
      if (abort) return "ceiling";
    }
  }

  /**
   * The same for Save PNG, which hands the page back between two looks at the card:
   * its dialog can show how far the picture is, and its Cancel can be pressed. A
   * cancel is noticed at the next look, even while a strip of seconds is running, and
   * then waits for what is already on the card.
   *
   * There is no spending limit here. The user sees the percentage and decides.
   *
   * The caller keeps everybody else away from the target and the frozen uniforms
   * for as long as this runs (`surfaceCaptureBusy`).
   */
  async drainAsync(
    job: StripJob,
    target: Target,
    hooks: {
      onProgress?: (fraction: number) => void;
      cancelled?: () => boolean;
    },
  ): Promise<Exclude<DrainOutcome, "ceiling">> {
    while (hooks.cancelled?.() !== true) {
      const { done, lost } = this.pump(job, target);
      if (lost) return "context-lost";
      if (done) return "done";
      hooks.onProgress?.(stripJobCoverage(job));
      await this.page.turn();
    }
    // What is submitted cannot be recalled. It draws into a target of the export's
    // size, which the next picture resizes. Wait for it unless the card stops
    // reporting. Keep any outstanding fences for the next job's queue budget.
    const deadline = this.page.now() + SURFACE_STRIP_CANCEL_WAIT_MS;
    while (job.inFlight.length > 0) {
      this.collect(job);
      if (job.inFlight.length === 0) break;
      if (this.page.now() >= deadline) {
        this.poolBacklog(job);
        return "cancel-timeout";
      }
      await this.page.turn();
    }
    return "cancelled";
  }

  /** Wait until the card has done everything it was given for this target, whoever
   * gave it, and forget the backlog: there is nothing left of it. */
  clear(target: Target): void {
    this.card.join(target);
    this.flushBacklog();
  }

  /** Keep what a dropped job still has on the card for the next one to take over. */
  poolBacklog(job: StripJob | null): void {
    if (!job) return;
    this.stopPoll(job);
    if (job.inFlight.length === 0) return;
    const busyMark = job.busyMark ?? this.page.now();
    const pool = (this.backlog ??= {
      entries: [],
      px: 0,
      busyMark,
      predictedMs: 0,
    });
    pool.busyMark = Math.min(pool.busyMark, busyMark);
    // A job can hold strips without a price of its own, if it took them over and was
    // dropped before one was finished. Priced at nothing, they would hand the next
    // job a first batch that cost nothing, and an open door. Unknown means unbounded.
    pool.predictedMs +=
      job.msPerPxEstimate === null
        ? Number.POSITIVE_INFINITY
        : job.inFlightPx * job.msPerPxEstimate;
    for (const { mark, px } of job.inFlight) {
      pool.entries.push({ mark, px });
      pool.px += px;
    }
    job.inFlight = [];
    job.inFlightPx = 0;
    job.inheritedPx = 0;
  }

  /** Put the backlog at the head of a new job: its bounds then count what really
   * waits on the card, and its first batch shares the time out over all those pixels
   * instead of charging them to its own. */
  adoptBacklog(job: StripJob): void {
    const pool = this.backlog;
    if (!pool) return;
    this.backlog = null;
    job.inFlight = pool.entries.map((entry) => ({ ...entry, inherited: true }));
    job.inFlightPx = pool.px;
    job.inheritedPx = pool.px;
    // Not further back than the work can have lasted. After a cancelled export the
    // backlog may have waited out minutes in which the card was long idle.
    job.busyMark = Math.max(pool.busyMark, this.page.now() - pool.predictedMs);
    this.page.log?.(
      `[surfperf] adopted backlog px=${pool.px} groups=${pool.entries.length}`,
    );
  }

  /** Forget the backlog, where a job must not learn from its predecessor: another
   * system has other prices. */
  flushBacklog(): void {
    const pool = this.backlog;
    this.backlog = null;
    for (const { mark } of pool?.entries ?? []) mark.release();
  }

  /** The backlog in figures, for `?stripdiag`. */
  get backlogSnapshot(): StripBacklogSnapshot | null {
    if (!this.backlog) return null;
    const { entries, px, busyMark, predictedMs } = this.backlog;
    return { count: entries.length, px, busyMark, predictedMs };
  }
}

/**
 * A STRIP JOB: one picture on its way through the strip queue (strip-queue.ts). It
 * holds the plan of its strips, what has been measured of them, and which of them the
 * graphics card still has.
 */
import {
  createStripPlanner,
  STRIP_WORST_CASE_CAP_MS,
  type StripPlanner,
} from "./strip-planner";
import type { StripPrices } from "./strip-prices";

/** What the card says of a {@link StripMark}. "failed" comes from a dying context. */
export type StripMarkState = "waiting" | "reached" | "failed";

/** A place in the card's line of work (a fence, in WebGL). */
export interface StripMark {
  /** As far as the page can tell: it only learns of it between two turns of its
   * event loop. */
  state(): StripMarkState;
  release(): void;
}

export interface StripJob {
  planner: StripPlanner;
  /** Latest per-pixel cost estimate (ms): seeded from the probe prior
   * (null = no prior = the sync-collapse regime), batch-attributed by the
   * pipelined pump thereafter. It PRICES the pump's queue and its own
   * regime marker, and it no longer sizes anything — the
   * planner's two-term {@link StripPlanner.cost} does, off the same
   * batch measurements reported through `observe` at their real widths,
   * and the pump's queue prices off its marginal. A prior-seeded value
   * therefore never reaches the planner as a measurement at all, which is
   * what the job's old `measured` flag existed to guarantee (caught live
   * once: worstSeen exactly 10.000 = STRIP_FOLD_PRIOR_MS_PER_PX). */
  msPerPxEstimate: number | null;
  /** Frozen-at-arm per-pixel price (ms) for the pump's in-flight queue
   * bound ({@link StripPrices.queueWorstMsPerPx}) — {@link queuedPxPrices}
   * raises it live with the planner's own ratcheted observations. */
  queueWorstMsPerPx: number;
  /** Accumulated GPU-busy wall time (ms) — the preview governor's sample,
   * the px-cost numerator, and the capture drains' spend ceiling. "Busy" is
   * measured as WALL WITH THE QUEUE OUTSTANDING, not as GPU time: a batch
   * is charged from the moment its group was fenced to the moment a poll
   * observed it complete, so a queue that empties between polls bills the
   * idle remainder too (up to one caller tick). At saturation — the regime
   * the pacing aims for and the one where the numbers are used — the two
   * agree; a queue pinned small by the worst-price bound over a
   * cheap band is where they diverge, and the drift is one-directional
   * (reads high, refuses early, never over-spends). */
  spentMs: number;
  /** Fenced strips submitted but not yet observed complete, in
   * submission order. `inherited` entries are a superseded predecessor's
   * fences adopted at arm — same GL queue, so they complete
   * ahead of everything this job submits; the pump prices the queue over
   * them but excludes their busy share from `spentMs` (they traced
   * another pose's pixels). */
  inFlight: { mark: StripMark; px: number; inherited: boolean }[];
  /** Sum of `inFlight` pixels — inherited backlog included, because the
   * refill ceiling must see the REAL GL queue. */
  inFlightPx: number;
  /** The inherited subset of `inFlightPx`. Own in-flight pixels — the
   * progress readout's and the superseded-job extrapolation's share —
   * are `inFlightPx - inheritedPx`. */
  inheritedPx: number;
  /** Timestamp the in-flight queue last went (or was observed) busy —
   * the base of the next poll's busy-time attribution. Null while the
   * queue is empty. */
  busyMark: number | null;
  /** When the pump next drains the queue for a present (0 = set on first
   * pump call). */
  presentDue: number;
  /** Set by a present into a drained queue, cleared by the next submit:
   * while set, the pump refills instead of presenting again, so a caller
   * ticking slower than `presentIntervalMs` still advances the job. */
  refillOwed: boolean;
  /** Diagnostics (surfperf): submits, polls-with-completions, presents,
   * and the first pump-call timestamp. */
  stat: {
    strips: number;
    polls: number;
    presents: number;
    calls: number;
    t0: number;
  };
  /** What the queue did with this job, for `?stripdiag`. */
  diagnostic: StripJobDiagnostic;
  /** Present cadence — tighter for the interactive preview than for the
   * parked settle, `Infinity` for a capture (which presents once, at the
   * end, and only into the export image). */
  presentIntervalMs: number;
}

/** How the strips of a kind of picture are paced. */
export interface StripPace {
  /** How often (ms) the queue is left to run dry so that the picture can be shown. */
  presentIntervalMs: number;
  /** The time (ms) each strip aims for, where the planner's own will not do. */
  targetMs?: number;
}
/** Short strips that fit between the frames of a drag, shown often. */
export const PREVIEW_PACE: StripPace = { presentIntervalMs: 200, targetMs: 12 };
/** The view is parked, and fewer gaps keep the card busier. */
export const SETTLE_PACE: StripPace = { presentIntervalMs: 600 };
/** A save is never shown: its target has another size than the canvas, and a gap
 * would leave the card idle for a picture that nobody sees. */
export const CAPTURE_PACE: StripPace = { presentIntervalMs: Infinity };

/** Plan a picture in strips and open the job that traces them. Its prices are
 * frozen here, and the planner raises them as it measures. */
export function newStripJob(
  { width, height }: { width: number; height: number },
  prices: StripPrices,
  { presentIntervalMs, targetMs }: StripPace,
): StripJob {
  const { priorMsPerPx, worstMsPerPx, maxStripPixels } = prices;
  return {
    planner: createStripPlanner(height, width, {
      targetMs,
      priorMsPerPx,
      worstMsPerPx,
      maxStripPixels,
    }),
    msPerPxEstimate: priorMsPerPx,
    queueWorstMsPerPx: prices.queueWorstMsPerPx,
    spentMs: 0,
    inFlight: [],
    inFlightPx: 0,
    inheritedPx: 0,
    busyMark: null,
    presentDue: 0,
    refillOwed: false,
    presentIntervalMs,
    stat: { strips: 0, polls: 0, presents: 0, calls: 0, t0: 0 },
    diagnostic: newStripDiagnostic(worstMsPerPx),
  };
}

/** What a waiting pixel costs (ms), as last measured and at worst. The measured
 * one is the MARGINAL price: a batch's average carries the fixed cost of a wait,
 * and with that on the few pixels of a small batch the queue shrank to a strip. */
export function queuedPxPrices(job: StripJob): {
  likely: number;
  worst: number;
} {
  const { marginalMsPerPx } = job.planner.cost;
  return {
    likely: marginalMsPerPx > 0 ? marginalMsPerPx : (job.msPerPxEstimate ?? 0),
    worst: Math.max(job.queueWorstMsPerPx, job.planner.observedWorstMsPerPx),
  };
}

/** Queue-price ceiling (ms) on the pipelined pump's in-flight work —
 * the safety half of the no-automatic-give-up verdict. The est-priced {@link
 * SURFACE_STRIP_QUEUE_MS} keeps the GPU fed, but the estimate is one fence
 * batch behind reality and fold+grid frames are 100-1000x bimodal: at a
 * cost-band entry the queue held `QUEUE_MS / est` pixels of REAL monster work
 * (measured 16-22s groups in the stale-evidence incident; ~3s main-thread
 * stalls once per crease pixel; ~46s pings at parked monster poses) and every
 * main-thread touch of the GL stream — draw submission backpressure, the seed
 * join, the present — stalled behind it. The refill ALSO prices the
 * queue at the job's queue price ({@link StripPrices.queueWorstMsPerPx} —
 * typical-cost class floor / completed-job evidence, raised mid-job by
 * the planner's own ratchet) and stops at this ceiling. Equal to
 * {@link STRIP_WORST_CASE_CAP_MS} by design: the queue tolerates as
 * much mispredicted work as one strip is allowed to plan. On
 * measured-cheap systems the evidence-relaxed price keeps the bound at
 * or above the est-priced one (the reporting lens hash: ~1600px
 * queue-priced vs ~1660px est-priced), so the measured fast paths
 * never feel it; post-discovery monster poses pin to ~one strip in
 * flight, which a 3s crease strip saturates anyway. */
export const SURFACE_STRIP_QUEUE_WORST_MS = STRIP_WORST_CASE_CAP_MS;
/** How much of the picture is finished, from 0 to 1. Planned pixels include
 * submissions that have no result yet. An inherited
 * fence belongs to the previous picture and must not reduce this one's work. */
export function stripJobCoverage(job: {
  planner: { plannedPx: number; totalPx: number };
  inFlightPx: number;
  inheritedPx: number;
}): number {
  return (
    (job.planner.plannedPx - (job.inFlightPx - job.inheritedPx)) /
    Math.max(1, job.planner.totalPx)
  );
}

/** Counters only. Asking the card for more could set the very queue going again that
 * somebody is trying to understand. */
interface StripJobDiagnostic {
  id: number;
  plannerWorstFloorMsPerPx: number;
  lastPumpAt: number | null;
  lastPumpExitAt: number | null;
  lastExitReason: string;
  lastQueueBudgetMs: number;
  fencePolls: number;
  lastFenceState: StripMarkState | null;
  lastFencePollAt: number | null;
  fencesCreated: number;
  fenceFailures: number;
  fencesRetired: number;
  flushes: number;
  syncStrips: number;
}

export interface StripJobSnapshot {
  width: number;
  height: number;
  planner: {
    done: boolean;
    plannedPx: number;
    totalPx: number;
    probePx: number;
    observedWorstMsPerPx: number;
    worstFloorMsPerPx: number;
    capPx: number;
    cost: StripPlanner["cost"];
  };
  queue: {
    inFlightCount: number;
    inFlightPx: number;
    inheritedPx: number;
    headPx: number | null;
    headInherited: boolean | null;
    estimatedMs: number;
    worstMs: number;
    worstBudgetMs: number;
    pricesFinite: boolean;
  };
  msPerPxEstimate: number | null;
  queueWorstMsPerPx: number;
  spentMs: number;
  busyMark: number | null;
  presentDue: number;
  presentInMs: number;
  presentIntervalMs: number;
  stat: StripJob["stat"];
  diagnostic: StripJobDiagnostic;
}

/** Copies are made only on a diagnostics consumer's explicit read, never
 * per pump. Numeric prices expose admission failures, including NaN/Infinity
 * through `pricesFinite`, without asking GL about its state. */
export function stripJobSnapshot(
  job: StripJob | null,
  { width, height }: { width: number; height: number },
  nowMs: number,
): StripJobSnapshot | null {
  if (!job) return null;
  const { planner, diagnostic } = job;
  const { likely, worst } = queuedPxPrices(job);
  const plannerWorst = Math.max(
    diagnostic.plannerWorstFloorMsPerPx,
    planner.observedWorstMsPerPx,
  );
  const head = job.inFlight.at(0);
  return {
    width,
    height,
    planner: {
      done: planner.done,
      plannedPx: planner.plannedPx,
      totalPx: planner.totalPx,
      probePx: planner.probePx,
      observedWorstMsPerPx: planner.observedWorstMsPerPx,
      worstFloorMsPerPx: diagnostic.plannerWorstFloorMsPerPx,
      capPx: Math.max(1, Math.floor(STRIP_WORST_CASE_CAP_MS / plannerWorst)),
      cost: { ...planner.cost },
    },
    queue: {
      inFlightCount: job.inFlight.length,
      inFlightPx: job.inFlightPx,
      inheritedPx: job.inheritedPx,
      headPx: head?.px ?? null,
      headInherited: head?.inherited ?? null,
      estimatedMs: job.inFlightPx * likely,
      worstMs: job.inFlightPx * worst,
      worstBudgetMs: SURFACE_STRIP_QUEUE_WORST_MS,
      pricesFinite: Number.isFinite(likely) && Number.isFinite(worst),
    },
    msPerPxEstimate: job.msPerPxEstimate,
    queueWorstMsPerPx: job.queueWorstMsPerPx,
    spentMs: job.spentMs,
    busyMark: job.busyMark,
    presentDue: job.presentDue,
    presentInMs: job.presentDue - nowMs,
    presentIntervalMs: job.presentIntervalMs,
    stat: { ...job.stat },
    diagnostic: { ...diagnostic },
  };
}

let stripDiagnosticId = 0;
function newStripDiagnostic(
  plannerWorstFloorMsPerPx: number,
): StripJobDiagnostic {
  return {
    id: ++stripDiagnosticId,
    plannerWorstFloorMsPerPx,
    lastPumpAt: null,
    lastPumpExitAt: null,
    lastExitReason: "unstarted",
    lastQueueBudgetMs: 0,
    fencePolls: 0,
    lastFenceState: null,
    lastFencePollAt: null,
    fencesCreated: 0,
    fenceFailures: 0,
    fencesRetired: 0,
    flushes: 0,
    syncStrips: 0,
  };
}

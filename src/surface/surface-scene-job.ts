/** A strip job carries its own in-flight measurements, deadlines and diagnostics. */
import * as THREE from "three";

import { STRIP_WORST_CASE_CAP_MS, type StripPlanner } from "./strip-planner";
export const SURFACE_CAMERA_FORWARD = new THREE.Vector3(0, 0, -1);
export const SURFACE_FOCUS_AWAY = new THREE.Vector3();
/** Scratch for `renderSurface`'s per-call drawing-buffer query. */
export const DRAW_SIZE = new THREE.Vector2();
/** Predicted in-flight GPU work (ms) the pipelined strip pump keeps
 * queued: deep enough to saturate the GPU between rAF polls,
 * short enough that a present-on-drain gap or an interrupting
 * invalidation waits behind at most a few hundred milliseconds of stale
 * strips. */
export const SURFACE_STRIP_QUEUE_MS = 600;
/** Present cadence (ms) for the preview job's progressive fill — tight:
 * it is the interactive tier. */
export const SURFACE_PREVIEW_PRESENT_MS = 200;
/** Present cadence (ms) for the settle job's progressive sharpening —
 * the view is parked; fewer drain gaps means better GPU utilization. */
export const SURFACE_SETTLE_PRESENT_MS = 600;
/** Cap on strips submitted per pump call — bounds the refill loop's own
 * CPU cost (draw setup + flush per strip) per animation frame when the
 * estimate prices strips near-free. */
export const SURFACE_STRIP_MAX_SUBMITS_PER_PUMP = 256;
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
export const SURFACE_STRIP_FENCE_GROUP_MS = 300;
/** Strip count at which a fence group closes regardless of predicted
 * cost — bounds how much REAL work an estimate-lagged group can hold at
 * a cost-band entry (each strip is individually capped, so a group is at
 * most this many worst-case strips), and keeps a mispriced cheap run
 * from riding one fence so long that a batch measurement means
 * nothing. */
export const SURFACE_STRIP_FENCE_GROUP_MAX = 8;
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
export const SURFACE_STRIP_SYNC_TAX_MS = 80;
/** Sync-collapse escape (ms): a no-prior job joining strips serially
 * (light-system fast path) that measures a strip past this is not light —
 * it seeds the pipelined regime's estimate instead of paying a
 * ~10-25ms forced-completion drain per strip for thousands of strips
 * (the perf-review regression that made the pump pipelined). */
export const SURFACE_STRIP_SYNC_ESCAPE_MS = 25;
// STRIP_WORST_EVIDENCE_SAFETY moved to strip-evidence.ts with the chain;
// predictSurfaceFullCostMs still applies it below.
/** Measured GPU time (ms) each preview strip aims for — well
 * under the settle tier's 75 so strips interleave with a live drag: a
 * preview frame's budget below fits two of these plus the probe. */
export const SURFACE_PREVIEW_STRIP_TARGET_MS = 12;
/** Queue-price ceiling (ms) on the pipelined pump's in-flight work —
 * the safety half of the no-automatic-give-up verdict. The est-priced {@link
 * SURFACE_STRIP_QUEUE_MS} keeps the GPU fed, but the estimate is one fence
 * batch behind reality and fold+grid frames are 100-1000x bimodal: at a
 * cost-band entry the queue held `QUEUE_MS / est` pixels of REAL monster work
 * (measured 16-22s groups in the stale-evidence incident; ~3s main-thread
 * stalls once per crease pixel; ~46s pings at parked monster poses) and every
 * main-thread touch of the GL stream — draw submission backpressure, the seed
 * join, the present — stalled behind it. The refill ALSO prices the
 * queue at the job's queue price (surfaceStripQueueWorstMsPerPx —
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
/** Predicted-cost ceiling (ms) past which a full-tier SYNCHRONOUS frame
 * REFUSES up front (sync callers only — the interactive capture discloses and
 * lets the user stop it instead of predicting for them). Prediction uses
 * measured evidence only — a completed settle's whole-frame cost, else the
 * completed preview's scaled by the tier gap; never the fold-class prior,
 * which is probe-sizing pessimism ~100x past typical fold pixels and would
 * refuse every fold export sight unseen. Generous by design: prediction
 * honesty is ~4x at worst (a floor-rung preview measured overpredicting the
 * real grind 4x), so this only catches the minutes-to-HOURS class that the
 * spend ceiling below would otherwise burn a real minute of frozen tab
 * discovering. */
export const SURFACE_CAPTURE_PREDICT_CEILING_MS = 120_000;
/** Measured-spend ceiling (ms) at which an in-progress full-tier sync
 * drain gives up — the backstop for poses with no (or
 * pose-stale) evidence: an offline export's fresh keyframe pose runs
 * un-predicted, and a monster pose there used to freeze the tab for
 * the frame's bounded-submission-but-hours-long duration. A minute of
 * genuine grind is the tolerated worst case — long enough for every
 * legitimately expensive export measured to date, short enough that a
 * user (or the browser's hang detector) still owns the tab. The yielding
 * capture drain has no equivalent: nothing about it is frozen,
 * so the tab is the user's throughout and Cancel is the backstop. */
export const SURFACE_CAPTURE_SPEND_CEILING_MS = 60_000;
/** Pacing floor (ms) for the yielding capture drain's hand-back when the
 * page is HIDDEN — see {@link nextDrainTick}. A visible page
 * paces on rAF, which leaves the main thread genuinely idle between polls;
 * a hidden one has no frame clock and cannot use timers either (throttled
 * to 1s, and to a minute past five minutes hidden), so it spins the
 * un-throttleable macrotask yield instead. That spin holds a core for the
 * length of the export — no worse than the per-strip drain, which blocked
 * the thread outright in every tab, but worth naming rather than calling
 * the cycles free: it buys a backgrounded export full speed instead of a
 * throttled crawl. This bound is what keeps the GL fence polling behind it
 * at ~125/s rather than the ~20k/s a bare yield loop would reach — a rate
 * at which the poll's own driver round trip competes with the tracing it is
 * waiting for. Far tighter than the ~600ms queue needs either way. */
export const SURFACE_CAPTURE_TICK_MS = 8;
/** Timer backstop (ms) behind the visible page's rAF pacing: a
 * frame, so the drain polls at a frame's cadence whether or not this page
 * is actually being ASKED for frames. Both halves of that matter. A page
 * that never gets a frame callback would otherwise hang the export
 * outright; and a page whose frame clock merely runs SLOW starves the GPU
 * between polls, which is not hypothetical — headless SwiftShader serves
 * rAF at ~10Hz, where a 100ms backstop measured a 504k-px export at 6.5s
 * against the same frame's 2.7s settle, all of the difference idle queue.
 * A timer is the right instrument for that: unlike the hidden-page spin it
 * leaves the main thread genuinely idle between polls, and a visible page's
 * timers are not throttled. */
export const SURFACE_CAPTURE_TICK_BACKSTOP_MS = 16;

/** How a capture drain ended. "ceiling" is the measured-spend
 * backstop — a refusal the caller reports; "cancelled" is the user's own
 * choice, which is not an error at all. */
export type SurfaceDrainOutcome =
  "done" | "ceiling" | "cancelled" | "context-lost";

/** A full-tier frame's arming state: the strip job, plus the measured
 * evidence the arming itself discarded. */
export interface SurfaceFullFrameArm {
  job: SurfaceStripJob;
  /** {@link SurfaceScene.surfaceFullPxCostMs} as it stood before
   * `abandonSurfaceSettle` cleared it. Restored when the frame does not
   * complete — see {@link SurfaceScene.finishSurfaceFullFrame}. */
  priorPxCostMs: number | null;
}

/** Hand the main thread back for one macrotask. A `MessageChannel` rather
 * than `setTimeout(0)`: no 4ms clamp, no background-tab throttling, and
 * the browser gets a genuine rendering opportunity between turns — the
 * same primitive main.ts's offline-export driver yields with. */
function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = (): void => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(null);
  });
}

/**
 * One tick of the yielding capture drain: hand the main thread
 * back and give the submitted queue time to advance before the next pump.
 *
 * A visible page paces on rAF — the live pump's own clock. 60Hz is ~40x
 * more often than a {@link SURFACE_STRIP_QUEUE_MS} queue needs to stay fed,
 * and between callbacks the main thread is genuinely IDLE: the export modal
 * paints, its Cancel button responds, and nothing spins. A frame callback
 * is not a GUARANTEE though (a page can be "visible" and still not be asked
 * to produce frames), and a tick that never resolves is an export that
 * hangs with a Cancel button that cannot even be observed — so a plain
 * timer backstops it at {@link SURFACE_CAPTURE_TICK_BACKSTOP_MS}, whichever
 * arrives first.
 *
 * A hidden page stops firing rAF altogether, and there timers are the one
 * primitive that must NOT be reached for (throttled to 1s hidden, to a
 * minute past five minutes hidden — a backgrounded export would crawl), so
 * it falls back to spinning the un-throttleable macrotask yield for
 * {@link SURFACE_CAPTURE_TICK_MS}. Re-checked every tick, so a tab switch
 * mid-export lands on the right clock immediately.
 */
export function nextDrainTick(): Promise<void> {
  if (
    typeof requestAnimationFrame === "function" &&
    typeof document !== "undefined" &&
    document.visibilityState === "visible"
  ) {
    return new Promise((resolve) => {
      let settled = false;
      const tick = (): void => {
        if (settled) return;
        settled = true;
        resolve();
      };
      requestAnimationFrame(tick);
      setTimeout(tick, SURFACE_CAPTURE_TICK_BACKSTOP_MS);
    });
  }
  return spinYieldToEventLoop(SURFACE_CAPTURE_TICK_MS);
}

/** {@link yieldToEventLoop} until `ms` of wall has passed — the hidden-tab
 * pacing floor. Each turn is a macrotask, so the page stays responsive
 * throughout; what the spin costs is main-thread cycles that are otherwise
 * idle while the GPU traces. */
async function spinYieldToEventLoop(ms: number): Promise<void> {
  const until = performance.now() + ms;
  do {
    await yieldToEventLoop();
  } while (performance.now() < until);
}

/** "~Ns of GPU" / "~N min of GPU" / "~N hr of GPU" for
 * {@link SurfaceCaptureCostError} messages. The hours tier exists
 * because heavy-pose preview evidence can put hour-scale full-frame
 * predictions into the refusal message — "3534 min" reads as a bug,
 * not a verdict. Same 90x tier rule at both cuts. */
export function formatGpuMinutes(ms: number): string {
  if (ms < 90_000) return `${String(Math.round(ms / 1000))}s of GPU time`;
  if (ms < 90 * 60_000) {
    return `${String(Math.round(ms / 60_000))} min of GPU time`;
  }
  return `${String(Math.round(ms / 3_600_000))} hr of GPU time`;
}

/** An in-flight strip job over one of the surface targets: the planner,
 * the previous strip's measurement (the planner's sizing input), the
 * job's accumulated measured cost (the preview governor's sample on
 * completion), and the fence of a heavy strip submitted but not yet
 * observed complete (see pumpStrips' pacing regimes). */
export interface SurfaceStripJob {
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
   * bound (see surfaceStripQueueWorstMsPerPx) — the pump maxes
   * it live with the planner's own ratcheted observations. */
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
  inFlight: { sync: WebGLSync; px: number; inherited: boolean }[];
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
  /** Bounded counters only when `?stripdiag` asks. No GL handles escape
   * through the public snapshot, and no extra driver work observes them. */
  diagnostic: StripJobDiagnostic | null;
  /** Present cadence — tighter for the interactive preview than for the
   * parked settle, `Infinity` for a capture (which presents once, at the
   * end, and only into the export image). */
  presentIntervalMs: number;
}

export interface StripJobDiagnostic {
  id: number;
  plannerWorstFloorMsPerPx: number;
  lastPumpAt: number | null;
  lastPumpExitAt: number | null;
  lastExitReason: string;
  lastQueueBudgetMs: number;
  fencePolls: number;
  lastFenceResult: number | null;
  lastFencePollAt: number | null;
  fencesCreated: number;
  fenceFailures: number;
  fencesRetired: number;
  flushes: number;
  syncStrips: number;
}

export interface SurfaceStripJobSnapshot {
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
  stat: SurfaceStripJob["stat"];
  diagnostic: StripJobDiagnostic;
}

export interface SurfaceStripDiagnostics {
  nowMs: number;
  sampleIndex: number;
  sampleTotal: number;
  captureFlight: boolean;
  preview: SurfaceStripJobSnapshot | null;
  settle: SurfaceStripJobSnapshot | null;
  backlog: {
    count: number;
    px: number;
    busyMark: number;
    predictedMs: number;
  } | null;
}

/** Copies are made only on a diagnostics consumer's explicit read, never
 * per pump. Numeric prices expose admission failures, including NaN/Infinity
 * through `pricesFinite`, without asking GL about its state. */
export function stripJobSnapshot(
  job: SurfaceStripJob | null,
  target: THREE.WebGLRenderTarget,
  nowMs: number,
): SurfaceStripJobSnapshot | null {
  if (!job?.diagnostic) return null;
  const { planner, diagnostic } = job;
  const est =
    planner.cost.marginalMsPerPx > 0
      ? planner.cost.marginalMsPerPx
      : (job.msPerPxEstimate ?? 0);
  const worst = Math.max(job.queueWorstMsPerPx, planner.observedWorstMsPerPx);
  const plannerWorst = Math.max(
    diagnostic.plannerWorstFloorMsPerPx,
    planner.observedWorstMsPerPx,
  );
  const head = job.inFlight[0];
  return {
    width: target.width,
    height: target.height,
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
      estimatedMs: job.inFlightPx * est,
      worstMs: job.inFlightPx * worst,
      worstBudgetMs: SURFACE_STRIP_QUEUE_WORST_MS,
      pricesFinite: Number.isFinite(est) && Number.isFinite(worst),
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

export const STRIP_DIAGNOSTICS =
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).has("stripdiag");
let stripDiagnosticId = 0;
export function nextStripDiagnosticId() {
  return ++stripDiagnosticId;
}

/** Scratch for the strip renderer's forced-completion 1x1 readbacks. */
export const SYNC_PIXEL = new Uint8Array(4);

/** `?surfperf`: diagnostics-only opt-in, the surface twin of
 * main.ts's `?flameperf`. When present, every completed surface strip job
 * logs its accumulated MEASURED GPU cost (`spentMs` — per-strip
 * forced-completion/fence timings, the planner's own bookkeeping), which
 * lets external sweeps (the fold beam-width spill probe) read
 * settled-frame trace cost from the console without new plumbing. */
export const SURFPERF =
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).has("surfperf");
/** `?surfperf` also logs any single strip whose MEASURED cost exceeded
 * this (ms) — the field signal for the GPU-watchdog class: a healthy
 * planner never plans a strip past `STRIP_WORST_CASE_CAP_MS` of
 * worst-case cost, so a heavy-strip log is either the bounded
 * cheap-to-expensive transition (expected, rare, ~seconds at most) or
 * evidence the priors are wrong on this hardware. */
export const SURFPERF_HEAVY_STRIP_MS = 500;

/** Resize a render target only when the wanted size differs — `setSize`
 * reallocates, so per-frame calls must be no-ops at steady state. */
export function sizeTarget(
  target: THREE.WebGLRenderTarget,
  width: number,
  height: number,
): void {
  if (target.width !== width || target.height !== height) {
    target.setSize(width, height);
  }
}

/** Give a WebGL trace target the storage its picture needs: unclipped light
 * for a lit one, bytes for any other. A change of storage drops the picture. */
export function fitSurfaceTarget(
  target: THREE.WebGLRenderTarget,
  lit: boolean,
): void {
  const type = lit ? THREE.FloatType : THREE.UnsignedByteType;
  if (target.texture.type === type) return;
  target.dispose();
  target.texture.type = type;
  // Float texture filtering is optional; nearest works on every device
  // with EXT_color_buffer_float. Final accumulated images filter normally.
  target.texture.minFilter = lit ? THREE.NearestFilter : THREE.LinearFilter;
  target.texture.magFilter = target.texture.minFilter;
}

/** The preview prior survives a change of pose. The full-frame measurement
 * survives only while that same view stays installed. */
export class SurfaceTraceCosts {
  /** Measured per-pixel cost (ms) of the FRESHEST preview evidence for the
   * current system — the last completed preview trace, or a superseded job's
   * partial attribution when a re-arm interrupted one that had measured
   * (fresher pose wins; see {@link armSurfacePreview}) — or null before any.
   * SIZES the next job's probe strip (the planner turns a prior into a
   * pixel-bounded probe), so a heavy DE's first submission is target-sized
   * from its very first strip, and prices the pipelined queue's est-side
   * admission. Reset with the governor on every system upload — a new DE is a
   * new cost profile. */
  private preview: number | null = null;
  /** Measured per-pixel cost (ms) of the last COMPLETED full-tier frame —
   * a finished settle job or a finished capture drain — for the CURRENT
   * pose, or null. The capture cost ceiling's best predictor:
   * unlike {@link preview} it needs no tier-gap scaling.
   * Cleared wherever the pose-validity of a settle dies — every
   * {@link abandonSurfaceSettle} (each preview invalidation lands there)
   * and every system upload — so it can never price a moved pose. */
  private full: number | null = null;

  get previewMs() {
    return this.preview;
  }
  get fullMs() {
    return this.full;
  }
  observePreview(cost: number): void {
    this.preview = cost;
  }
  observeFull(ms: number, pixels: number): void {
    this.full = ms / Math.max(1, pixels);
  }
  restoreFull(cost: number | null): void {
    this.full = cost;
  }
  invalidatePose(): void {
    this.full = null;
  }
  resetPreview(): void {
    this.preview = null;
  }
  reset(): void {
    this.resetPreview();
    this.invalidatePose();
  }
}

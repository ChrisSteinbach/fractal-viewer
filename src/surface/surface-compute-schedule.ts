/** Scheduling for one sample, driven by measured dispatch groups and
 * presentation events. All times are milliseconds unless marked Us. */
import {
  surfaceComputePresentCostEma,
  surfaceComputePresentInterval,
  surfaceComputeFenceGroupStagedFull,
  surfaceComputeFenceGroupSize,
  surfaceComputeDispatchWorkMs,
  surfaceComputeGpuGroupMs,
  surfaceComputeGroupDispatchMs,
  nextShadeBatchSize,
  SURFACE_COMPUTE_WORKGROUP_SIZE,
  nextShadeHitCost,
  surfaceComputeLightingBudgetMs,
  SURFACE_COMPUTE_LIGHTING_DISPATCH_TARGET_MS,
  SURFACE_COMPUTE_LIGHTING_DISPATCH_CEILING_MS,
  nextLightingRayCap,
  initialShadeHitCost,
  SURFACE_COMPUTE_MARCH_EVIDENCE_MIN_RAYSTEPS,
  SURFACE_COMPUTE_MARCH_SATURATION_MIN_RAYSTEPS,
  SURFACE_COMPUTE_SHADE_HIT_CAP_START,
  type ShadeSizerState,
  SURFACE_COMPUTE_PROGRESS_MS,
} from "./surface-compute-batches";
import { nextShadeWidthTrial } from "./surface-compute-shade-width";
/**
 * THE FENCE GROUP: what has been SUBMITTED since the last fence and
 * what each of those dispatches still owes its model.
 *
 * Every dispatch is still its own submission — the i915 preemption
 * boundary, and the reason `submitDispatch` is untouched — but the
 * `onSubmittedWorkDone` round-trip is paid once per GROUP, because
 * that round-trip costs the same whatever stands behind it — this
 * session's own calibration probes say how much, and the two
 * browsers this project measures differ by more than an order of
 * magnitude. A group is a fence, not a wider dispatch.
 *
 * The record is what the flush needs and nothing more: a march slice
 * owes the per-ray·step EMA its ray·steps, a hit batch owes
 * {@link nextShadeHitCost} its width and the two capacity ladders the
 * budget it was sized against plus whether the queue could even fill
 * it. A FREE batch owes nothing — it has no cost model, and its GPU
 * time is a background write per ray.
 *
 * `ts` is the pass's timestamp-pair slot (-1 when uninstrumented),
 * recorded at submit so `flushGroup` knows whether the group's pairs
 * are all present and where they start — the base record omits it,
 * because only the submit knows the slot.
 */
export type PendingDispatchBase =
  | {
      kind: "march";
      offset: number;
      rays: number;
      steps: number;
      /** What this slice was PREDICTED at submit — the EMA the sizer
       * used, which the flush needs so the measured overshoot is
       * judged against the sizing that committed the work, not
       * against an EMA the group has since moved. */
      predictedUs: number;
    }
  | {
      kind: "shade";
      free: boolean;
      hits: number;
      /** What the sizer ASKED for, against which `hits` says whether
       * this batch was queue-limited — the evidence rule the capacity
       * ladders below turn on. */
      wanted: number;
      budgetMs: number;
      /** A lit session's LIT budget for this batch: what
       * {@link surfaceComputeLightingBudgetMs} predicted when the lit
       * sizer picked its width, which the lit ladder judges it
       * against. `null` in an unlit session. */
      litBudgetMs: number | null;
    };
export type PendingDispatch = PendingDispatchBase & { ts: number };

export interface SurfaceScheduleOptions {
  wallStart: number;
  budgetMs: number;
  progressIntervalMs?: number;
  progressive: boolean;
  initialRayStepUs: number;
  maxDispatchRays: number;
  lighting: boolean;
  hitCeilingMs: number;
  shadeHitsPin: number | null;
  marchStepsPin: number | null;
  marchChunkPin: number | null;
  fenceGroupPin: number | null;
  jobSizer?: ShadeSizerState;
  trace: (line: string) => void;
}

export class SurfaceDispatchSchedule {
  readonly sizer: ShadeSizerState;
  readonly lightingSizer: ShadeSizerState["lighting"];
  private lastProgress: number;
  private readonly baseProgressMs: number;
  progressMs: number;
  private presentCostEma = 0;
  rayStepEmaUs: number;
  /**
   * THE MARCH LANE'S WATCHDOG EVIDENCE, per frame: the worst measured
   * per-ray·step cost AT SATURATED WIDTHS — the quantity the sizer's
   * true-cost cap prices every slice at, because the EMA prices the
   * AVERAGE band and the amdgpu cut landed on the average's blind spot
   * (a ~1.9M-ray·step mid-sweep slice at the cheap bands' EMA cost 3 s
   * of TRUE work on the 1.6µs band, five times one evening). Resets
   * per frame with the EMA: a new pose re-prices from evidence, not
   * from a stale frame's bands.
   */
  marchWorstRayStepUs = 0;
  /** The current sweep's costliest march dispatch (ms), every reading
   * counted: what {@link nextStepsPerPass} paces the next sweep by. */
  sweepPeakWorkMs = 0;
  /**
   * THE EVIDENCE THE GROUP SIZE IS BUILT ON: each lane's running MAXIMUM
   * fence-free work per dispatch, this frame
   * ({@link surfaceComputeFenceGroupSize}). `null` until that lane's
   * first group comes back, which is the PILOT — one dispatch, one
   * fence, no group built on a cost nothing has measured.
   *
   * PER FRAME, not per session: a frame is one pose at one raster, so
   * its dispatches are comparable to each other in a way another
   * frame's are not, and an expensive band cannot pin the group size
   * for the life of a session. A shade group reads the HIT lane — a
   * free batch has no cost of its own to contribute, and pricing the
   * group by the hits it also carries is the conservative direction.
   */
  private marchPeakWorkMs: number | null = null;
  private hitPeakWorkMs: number | null = null;

  gpuMs = 0;
  marchGpuMs = 0;
  shadeGpuMs = 0;
  fences = 0;
  constructor(readonly options: SurfaceScheduleOptions) {
    this.rayStepEmaUs = options.initialRayStepUs;
    this.lastProgress = options.wallStart;
    this.progressMs = this.baseProgressMs =
      options.progressIntervalMs ?? SURFACE_COMPUTE_PROGRESS_MS;
    const { jobSizer, shadeHitsPin } = options;
    // The hit-shade cost model and its capacity ladder. A supersampling
    // JOB hands the same carrier to every pass: passes 1..N-1 differ
    // from pass 0 by a sub-pixel offset and NOTHING else — same pose,
    // same raster, same DE, same hits — so re-learning the model from
    // one workgroup eight times over is eight ramps paid for one frame's
    // worth of information. A single-sample frame gets a fresh model,
    // which is where the ladder's first-encounter bound belongs.
    const sizer = (this.sizer = jobSizer ?? {
      cost: initialShadeHitCost(),
      cap: SURFACE_COMPUTE_SHADE_HIT_CAP_START,
    });
    this.lightingSizer = options.lighting
      ? (sizer.lighting ??= {
          surfaceCost: initialShadeHitCost(),
          // One workgroup until the frame's own dispatches say a wider one
          // fits — {@link nextLightingRayCap}. `?surfaceshadehits=N` FIXES
          // the width instead, which is the offline lever a two-term fit
          // needs (`nextShadeHitCost`'s own record: "over a WIDE lever or
          // not at all") and is how this path's terms were identified.
          rayCap: shadeHitsPin ?? SURFACE_COMPUTE_WORKGROUP_SIZE,
        })
      : undefined;
  }
  expired(now: number): boolean {
    return now - this.options.wallStart > this.options.budgetMs;
  }
  presentDue(now: number): boolean {
    return now - this.lastProgress >= this.progressMs;
  }
  presented(start: number, end: number): void {
    const { baseProgressMs } = this;
    const tr = this.options.trace;
    // The interval turns AFTER the whole present is paid — the sunk cost
    // prices the next gap, and `this.lastProgress` stays "when the screen was
    // last updated" only if it moves at the sink's end. (It used to move
    // before the sink, which under-counted the upload on every frame
    // whose pane upload was comparable to its readback.)
    this.lastProgress = end;
    const presentMs = this.lastProgress - start;
    this.presentCostEma = surfaceComputePresentCostEma(
      this.presentCostEma,
      presentMs,
    );
    this.progressMs = surfaceComputePresentInterval(
      baseProgressMs,
      this.presentCostEma,
    );
    tr(
      `present cost=${presentMs.toFixed(1)}ms ema=${this.presentCostEma.toFixed(1)}ms interval→${this.progressMs.toFixed(0)}ms`,
    );
  }
  /**
   * WHAT THE OPEN GROUP HAS PREDICTED FOR ITSELF, in ms — read from the
   * same two models that SIZED its members, so the figure and the
   * sizing cannot disagree: the march's per-ray·step EMA, and the hit
   * queue's `intercept + n·marginal` in the exact shape
   * {@link nextShadeHitCost} subtracts its surprise from. A FREE batch
   * contributes nothing, exactly as it is attributed nothing at the
   * fence.
   *
   * IT IS NOT EVIDENCE AND NOTHING SIZES ANYTHING FROM IT. A dispatch's
   * predicted cost is its sizer's target BY CONSTRUCTION —
   * {@link surfaceComputeFenceGroupSize}'s own doc is the record of what
   * reading it as evidence cost. It is here because it is the only
   * figure that EXISTS before the work runs, and a submit-time line has
   * nothing else to carry.
   */
  predictedWorkMs(pending: readonly PendingDispatch[]): number {
    const { sizer, rayStepEmaUs } = this;
    let us = 0;
    let hitDispatches = 0;
    let hits = 0;
    for (const d of pending) {
      if (d.kind === "march") {
        us += d.rays * Math.max(1, d.steps) * rayStepEmaUs;
      } else if (!d.free) {
        hitDispatches++;
        hits += d.hits;
      }
    }
    us += hitDispatches * sizer.cost.interceptUs + hits * sizer.cost.marginalUs;
    return us / 1000;
  }

  /** A frame's budget and its next presentation both bound a group.
   * Staging volume still binds under an explicit count pin. */
  groupClosed(
    pending: readonly PendingDispatch[],
    stagedBytes: number,
    now: number,
  ): boolean {
    const { wallStart, budgetMs, progressive, fenceGroupPin } = this.options;
    const limitMs = Math.min(
      progressive ? this.progressMs - (now - this.lastProgress) : Infinity,
      budgetMs - (now - wallStart),
    );
    if (pending.length === 0) return false;
    // The staged-bytes bound comes first and binds under a pin too: it
    // only ever shrinks a group, and it is what makes a raised count
    // safe at any raster (SURFACE_COMPUTE_FENCE_GROUP_STAGED_BYTES).
    if (surfaceComputeFenceGroupStagedFull(pending.length, stagedBytes)) {
      return true;
    }
    // A pin names a COUNT outright, so it stands in for the measured
    // sizing entirely — `=1` is one fence per dispatch, the loop
    // exactly as it ran before grouping.
    const pin = fenceGroupPin;
    if (pin !== null) return pending.length >= pin;
    const lane =
      pending[0].kind === "march" ? this.marchPeakWorkMs : this.hitPeakWorkMs;
    return pending.length >= surfaceComputeFenceGroupSize(lane, limitMs);
  }

  /** Record one homogeneous group after its fence and any timestamp readback.
   * A free batch can share the fence with hits but never trains a hit sizer.
   * The tally always pays wall time. The ladders pay either measured pass
   * durations or the wall time less one calibrated round trip. */
  measure({
    group,
    wallMs,
    memberGpuMs,
    fenceMs,
  }: {
    group: readonly PendingDispatch[];
    wallMs: number;
    memberGpuMs: number[] | null;
    fenceMs: number;
  }): void {
    if (!group.length) return;
    const { sizer, lightingSizer } = this;
    const { trace: tr, maxDispatchRays, shadeHitsPin } = this.options;
    this.fences++;
    const gpuTotalMs = surfaceComputeGpuGroupMs(memberGpuMs);
    const useGpu = gpuTotalMs !== null;
    const src = useGpu ? "gpu" : "wall";
    // On the wall currency this is the fence-subtracted share, exactly
    // as shipped; on the GPU currency it is the group's pass durations
    // summed — no fence inside it to subtract.
    const workMs = useGpu
      ? gpuTotalMs
      : surfaceComputeDispatchWorkMs(wallMs, fenceMs);
    this.gpuMs += wallMs;
    // A GROUP IS HOMOGENEOUS by construction, which is what lets one
    // tally lane take its whole wall: the sweep closes its group at the
    // end of the active list (the status readback cannot run behind
    // unfenced work) and the drain closes its own when the queues empty
    // or the HOLD breaks out, so a march slice and a shade batch can
    // never share a fence. Free and hit batches DO share one — same
    // lane, same tally — and the attribution below is what keeps them
    // apart where it matters.
    if (group[0].kind === "march") {
      this.marchGpuMs += wallMs;
      // BOTH currencies, per dispatch: `ms` is this member's share of
      // the group's WALL (a fence the frame really waited on is time the
      // frame really spent — that attribution is unchanged), and `work`
      // is the member's OWN measured pass duration on the GPU currency
      // or its equal share of the fence-free wall on the fallback.
      const marchWallShare = surfaceComputeGroupDispatchMs(
        wallMs,
        group.length,
      );
      const marchWorkShare = surfaceComputeGroupDispatchMs(
        workMs,
        group.length,
      );
      let peak = this.marchPeakWorkMs ?? 0;
      let member = 0;
      let trustedRaySteps = 0;
      let trustedWorkMs = 0;
      for (const d of group) {
        if (d.kind !== "march") continue;
        const ownWork = useGpu
          ? (memberGpuMs as number[])[member]
          : marchWorkShare;
        member++;
        tr(
          `march END ms=${marchWallShare.toFixed(1)} work=${ownWork.toFixed(1)} len=${d.rays} steps=${d.steps} predicted=${(d.predictedUs / 1000).toFixed(1)}`,
        );
        peak = Math.max(peak, ownWork);
        this.sweepPeakWorkMs = Math.max(this.sweepPeakWorkMs, ownWork);
        // TWO HONESTY GATES, one per consumer. The EMA's aggregate rate
        // prices throughput from dispatches at or above the sizer's own
        // floor — a queue-limited remnant's work is the deep band's
        // total spread over a few ray·steps, and believing that reading
        // is what ratcheted an earlier cut of this fix into 793 tiny
        // dispatches and a tripled settle. The watchdog cap's input
        // prices safety from SATURATED dispatches only
        // ({@link SURFACE_COMPUTE_MARCH_SATURATION_MIN_RAYSTEPS}) — the
        // same deep bands read 1.6-3µs at 159-316k ray·steps and 9-45µs
        // at 3-16k, and feeding the cap the small-width readings
        // collapsed the widths it caps and held the slow regime.
        const memberRaySteps = d.rays * Math.max(1, d.steps);
        if (memberRaySteps >= SURFACE_COMPUTE_MARCH_EVIDENCE_MIN_RAYSTEPS) {
          trustedRaySteps += memberRaySteps;
          trustedWorkMs += ownWork;
        }
        if (memberRaySteps >= SURFACE_COMPUTE_MARCH_SATURATION_MIN_RAYSTEPS) {
          this.marchWorstRayStepUs = Math.max(
            this.marchWorstRayStepUs,
            (ownWork * 1000) / memberRaySteps,
          );
        }
      }
      // ONCE PER TRUSTED DISPATCH, at the group's aggregate rate over the
      // trusted members: the measurement covers those dispatches' worth
      // of ray·steps, so it is that much evidence, and folding it in once
      // would slow the EMA's convergence — and with it marchChunkFor's
      // climb — by the group size. MEASURED on Chrome, where a single
      // fold per group turned a 141-dispatch settle into a 210-dispatch
      // one at the same wall time: more, smaller slices, each still
      // paying a submission. Sub-threshold members price nothing — their
      // work is the band's, not a rate.
      if (trustedRaySteps > 0) {
        const usPerRayStep = (trustedWorkMs * 1000) / trustedRaySteps;
        this.rayStepEmaUs = this.rayStepEmaUs * 0.6 + usPerRayStep * 0.4;
      }
      this.marchPeakWorkMs = peak;
      tr(
        `fence march dispatches=${group.length} wall=${wallMs.toFixed(1)} work=${workMs.toFixed(1)} src=${src} perDispatch=${marchWorkShare.toFixed(1)} peak=${this.marchPeakWorkMs.toFixed(1)} emaUs=${this.rayStepEmaUs.toFixed(3)} worstRayStepUs=${this.marchWorstRayStepUs.toFixed(3)}`,
      );
      return;
    }
    this.shadeGpuMs += wallMs;
    const shade = group.filter(
      (d): d is Extract<PendingDispatch, { kind: "shade" }> =>
        d.kind === "shade",
    );
    const hits = shade.filter((d) => !d.free);
    const priced = hits.length > 0 ? hits : shade;
    const shareMs = surfaceComputeGroupDispatchMs(workMs, priced.length);
    const shareWallMs = surfaceComputeGroupDispatchMs(wallMs, priced.length);
    // Each member's own measured device time on the GPU currency — the
    // group no longer measures once for N pieces, so the ladders below
    // judge each member's own duration — or the wall currency's equal
    // share, unchanged.
    const ownWorkMs = (d: Extract<PendingDispatch, { kind: "shade" }>) =>
      useGpu
        ? (memberGpuMs as number[])[shade.indexOf(d)]
        : priced.includes(d)
          ? shareMs
          : 0;
    for (const d of shade) {
      const own = priced.includes(d);
      tr(
        `shade END ms=${(own ? shareWallMs : 0).toFixed(1)} work=${ownWorkMs(d).toFixed(1)} isFree=${d.free} len=${d.hits}`,
      );
    }
    if (hits.length > 0) {
      let totalHits = 0;
      for (const d of hits) totalHits += d.hits;
      // Hit economics only — free batches would just dilute the model
      // toward zero and re-open the miss-inflated-capacity hole.
      sizer.cost = nextShadeHitCost(
        sizer.cost,
        totalHits,
        workMs * 1000,
        hits.length,
      );
      for (const d of hits) {
        // A QUEUE-LIMITED batch (the sweep had fewer hits than the
        // sizer asked for) may shrink the capacity but never grow it:
        // coming in under budget on a batch that could not be any wider
        // is not evidence that a wider one would fit. That is the
        // probe-width lesson — miss runs inflating a capacity a hit
        // band then paid — in the one place it can still happen now the
        // queues are split.
        const grown = nextShadeBatchSize(sizer.cap, ownWorkMs(d), d.budgetMs);
        sizer.cap = d.hits < d.wanted ? Math.min(sizer.cap, grown) : grown;
      }
      tr(
        `shade cost→${sizer.cost.interceptUs.toFixed(0)}+n*${sizer.cost.marginalUs.toFixed(1)}us cap→${sizer.cap}`,
      );
      if (lightingSizer && shadeHitsPin === null) {
        // The lit lanes, on the same evidence rule as the unlit one
        // above: a QUEUE-LIMITED batch may shrink the capacity and
        // never grow it, because coming in under budget on a batch
        // that could not be wider is not evidence that a wider one
        // fits. A pinned width is the offline lever and is left alone.
        lightingSizer.surfaceCost = nextShadeHitCost(
          lightingSizer.surfaceCost,
          totalHits,
          workMs * 1000,
          hits.length,
        );
        for (const d of hits) {
          // The watchdog sees dispatches, not groups, so the ladder is
          // paced by this dispatch's OWN measured time (GPU currency) or
          // its equal share (wall currency), and its climb stops at the
          // device's own dispatch ceiling.
          const litGrown = nextLightingRayCap(
            lightingSizer.rayCap,
            ownWorkMs(d),
            d.litBudgetMs ?? SURFACE_COMPUTE_LIGHTING_DISPATCH_TARGET_MS,
            maxDispatchRays,
          );
          lightingSizer.rayCap =
            d.hits < d.wanted
              ? Math.min(lightingSizer.rayCap, litGrown)
              : litGrown;
        }
        tr(
          `lit cost surf→${lightingSizer.surfaceCost.interceptUs.toFixed(0)}+n*${lightingSizer.surfaceCost.marginalUs.toFixed(1)}us rayCap→${lightingSizer.rayCap} budget→${surfaceComputeLightingBudgetMs(lightingSizer.surfaceCost.interceptUs).toFixed(0)}ms`,
        );
      }
      // Wall time gives a usable hit sample when the group contains only
      // equal-width hit batches. GPU timestamps price each member.
      if (
        shadeHitsPin === null &&
        (useGpu ||
          (hits.length === shade.length &&
            hits.every((d) => d.hits === hits[0].hits)))
      ) {
        const ceilingMs = lightingSizer
          ? SURFACE_COMPUTE_LIGHTING_DISPATCH_CEILING_MS
          : this.options.hitCeilingMs;
        for (const d of hits) {
          sizer.widthTrial = nextShadeWidthTrial(
            sizer.widthTrial,
            d.hits,
            d.wanted,
            ownWorkMs(d),
            ceilingMs,
          );
        }
      }
      this.hitPeakWorkMs = Math.max(
        this.hitPeakWorkMs ?? 0,
        ...priced.map((d) => ownWorkMs(d)),
      );
    }
    tr(
      `fence shade dispatches=${group.length} hitDispatches=${hits.length} wall=${wallMs.toFixed(1)} work=${workMs.toFixed(1)} src=${src} perDispatch=${shareMs.toFixed(1)} peak=${(this.hitPeakWorkMs ?? 0).toFixed(1)}`,
    );
  }
}

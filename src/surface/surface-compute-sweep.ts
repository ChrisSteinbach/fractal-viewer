/** March and shade queues for one sample. The executor supplies the clock,
 * stages a list, submits one dispatch and returns the status words. Tests
 * can feed the same events without a graphics device. */
import {
  SURFACE_GPU_RAY_ACTIVE,
  SURFACE_GPU_RAY_HIT,
  SURFACE_GPU_RAY_PLANE,
  SURFACE_GPU_RAY_MISS,
  SURFACE_GPU_RAY_EXHAUSTED,
} from "../distance/surface-de-gpu-layout";
import type {
  SurfaceDispatchSchedule,
  PendingDispatchBase,
} from "./surface-compute-schedule";
import {
  shadeBandHitCap,
  shadeHitBatchSize,
  SURFACE_COMPUTE_PASS_TARGET_MS,
  shadeHitBudgetUs,
  surfaceComputeLightingBudgetMs,
  surfaceComputeLightingRayBatch,
  marchChunkFor,
  nextStepsPerPass,
  SURFACE_COMPUTE_MARCH_STEPS_PIN_CAP,
  surfaceComputeProgressDone,
} from "./surface-compute-batches";

interface SweepExecutor {
  now(): number;
  cancelled(): boolean;
  stageDispatch(
    count: number,
    steps: number,
    list: Uint32Array<ArrayBuffer>,
  ): Promise<boolean>;
  submit(record: PendingDispatchBase): Promise<boolean>;
  groupClosed(): boolean;
  flushGroup(): Promise<boolean>;
  maybePresent(): Promise<boolean>;
  readStatus(count: number): Promise<Uint32Array>;
}

/** Only an accepted submission earns progress. A budget cut retains
 * the seed at unresolved pixels. A cancelled sample produces no output. */
export class SurfaceRaySweep {
  readonly counts = { hit: 0, miss: 0, exhausted: 0, active: 0, plane: 0 };
  readonly exhaustedIndices: number[] = [];
  readonly transportQueue: number[] = [];
  private active: Uint32Array<ArrayBuffer>;
  private shadeHitQueue: number[] = [];
  private shadeFreeQueue: number[] = [];
  private sweepSteps = 0;
  private sweepSliced = 0;
  private stepsThisPass: number;

  constructor(
    private readonly input: {
      seed: Uint32Array<ArrayBuffer>;
      optics: boolean;
      marchSteps: number;
      schedule: SurfaceDispatchSchedule;
    },
  ) {
    this.active = input.seed;
    this.stepsThisPass = Math.min(
      input.schedule.options.marchStepsPin ?? 1,
      SURFACE_COMPUTE_MARCH_STEPS_PIN_CAP,
    );
  }
  get progress(): number {
    return surfaceComputeProgressDone({
      rays: this.input.seed.length,
      active: this.active.length,
      shadeQueued: this.shadeHitQueue.length + this.shadeFreeQueue.length,
      sweepSteps: this.sweepSteps,
      sliced: this.sweepSliced,
      stepsThisPass: this.stepsThisPass,
      marchSteps: this.input.marchSteps,
    });
  }
  private classify(statusCopy: Uint32Array): void {
    const {
      active,
      shadeHitQueue,
      shadeFreeQueue,
      counts,
      exhaustedIndices,
      transportQueue,
    } = this;
    const { schedule, optics } = this.input;
    const { marchStepsPin } = schedule.options;
    const next: number[] = [];
    for (let slot = 0; slot < active.length; slot++) {
      const ray = active[slot];
      const rayStatus = statusCopy[slot];
      if (rayStatus === SURFACE_GPU_RAY_ACTIVE) {
        next.push(ray);
      } else if (
        rayStatus === SURFACE_GPU_RAY_HIT ||
        rayStatus === SURFACE_GPU_RAY_PLANE
      ) {
        if (rayStatus === SURFACE_GPU_RAY_HIT) counts.hit++;
        else counts.plane++;
        // Plane rays are priced WITH the hits — a floor pixel pays
        // the penumbra-shadow/AO probe evals a hit pays (within
        // its corridor gates), nothing like a miss's one
        // background write; the hit EMA's slow-trust policy
        // absorbs the remaining within-band spread, and the
        // original 100-1000x miss/hit bimodality that forced the
        // queue split never recurs.
        shadeHitQueue.push(ray);
        // The transport takes HIT rays only — a floor terminal is
        // shadeRays's, and it is also a rear-scene terminal the
        // dielectric never re-enters.
        if (optics && rayStatus === SURFACE_GPU_RAY_HIT) {
          transportQueue.push(ray);
        }
      } else {
        if (rayStatus === SURFACE_GPU_RAY_MISS) counts.miss++;
        else if (rayStatus === SURFACE_GPU_RAY_EXHAUSTED) {
          counts.exhausted++;
          exhaustedIndices.push(ray);
        }
        shadeFreeQueue.push(ray);
      }
    }
    // Steps grow only while the WHOLE active set fits a single slice
    // — small rasters (previews) climb toward 32 exactly like the
    // bench loop; big rasters stay at fine steps and let the slicing
    // do the bounding (same total work, bounded pieces, presents in
    // between). The test sizes at the pass target with the same
    // worst-rate cap the slices use, so the answer is the one the
    // sizing made.
    const sweptWhole =
      marchChunkFor(
        schedule.rayStepEmaUs,
        this.stepsThisPass,
        SURFACE_COMPUTE_PASS_TARGET_MS,
        schedule.marchWorstRayStepUs,
      ) >= active.length;
    // Every surviving ray consumed this sweep's steps; must land
    // BEFORE this.stepsThisPass may grow for the next sweep.
    this.sweepSteps += this.stepsThisPass;
    this.sweepSliced = 0;
    this.active = Uint32Array.from(next);

    if (marchStepsPin === null) {
      const paced = nextStepsPerPass(
        this.stepsThisPass,
        schedule.sweepPeakWorkMs,
      );
      if (sweptWhole || paced < this.stepsThisPass) this.stepsThisPass = paced;
    }
  }
  async run(
    io: SweepExecutor,
  ): Promise<"cancelled" | "truncated" | "complete"> {
    const { schedule } = this.input;
    const { sizer, lightingSizer } = schedule;
    const {
      marchChunkPin,
      shadeHitsPin,
      hitCeilingMs,
      maxDispatchRays,
      wallStart,
      trace: tr,
    } = schedule.options;

    let lastHitDispatch = wallStart;
    // Rays that turned terminal in a march pass, awaiting a shade batch.
    // The QUEUES are the v2 architecture's point: shading a freshly-HIT
    // ray costs ~40 zero-cutoff on-surface DE evals — orders of
    // magnitude more than a march step — and letting it ride the march
    // pass that terminated it measured 1.1-5.3s submissions and a real
    // device loss on Iris (the i915 watchdog through the shading door).
    // Hits and misses queue SEPARATELY because their costs differ by
    // those same orders of magnitude and the arrival order is
    // scanline-coherent: a shared ray-unit queue let miss runs inflate
    // the batch size that a following hit band then paid — the module
    // doc's five kernel-confirmed GPU hangs. Host-sized pure batches
    // keep every shading submission bounded in the unit that actually
    // costs.

    while (
      this.active.length > 0 ||
      this.shadeHitQueue.length > 0 ||
      this.shadeFreeQueue.length > 0
    ) {
      if (io.cancelled()) return "cancelled";
      if (schedule.expired(io.now())) {
        tr("budget truncated (outer)");
        return "truncated";
      }
      if (this.active.length > 0) {
        // One sweep over the active list, in slices sized from the
        // measured per-ray·step cost so no single submission outruns the
        // pass target — a full-resolution settle is ~200x a preview's
        // rays, and this.stepsThisPass alone cannot bound it.
        schedule.sweepPeakWorkMs = 0;
        for (let offset = 0; offset < this.active.length;) {
          if (schedule.expired(io.now())) {
            if (!(await io.flushGroup())) return "cancelled";

            tr("budget truncated (march)");
            return "truncated";
          }
          // marchChunkPin carries no cap of its own — the two terms below
          // already bound whatever it asks for (a ray count, unlike the
          // steps pin's per-ray work), so an unclamped parse is not a
          // hazard here. The sizer prices the slice at the EMA (the pass
          // target) and caps it at one fence-group allowance of TRUE work
          // at the frame's measured saturated worst rate
          // ({@link marchChunkFor}).
          const chunk = Math.min(
            marchChunkPin ??
              marchChunkFor(
                schedule.rayStepEmaUs,
                this.stepsThisPass,
                SURFACE_COMPUTE_PASS_TARGET_MS,
                schedule.marchWorstRayStepUs,
              ),
            this.active.length - offset,
            maxDispatchRays,
          );
          if (!Number.isFinite(chunk) || chunk <= 0) {
            tr(`ANOMALY march chunk=${chunk} emaUs=${schedule.rayStepEmaUs}`);
          }
          const slice = this.active.subarray(offset, offset + chunk);
          if (
            !(await io.stageDispatch(slice.length, this.stepsThisPass, slice))
          ) {
            return "cancelled";
          }
          tr(
            `march BEGIN offset=${offset} chunk=${chunk} len=${slice.length} steps=${this.stepsThisPass} emaUs=${schedule.rayStepEmaUs.toFixed(3)} active=${this.active.length}`,
          );
          if (
            io.cancelled() ||
            !(await io.submit({
              kind: "march",
              offset,
              rays: slice.length,
              steps: this.stepsThisPass,
              // The EMA the slice was sized against, frozen at submit —
              // the flush's overshoot evidence must judge the sizing
              // that committed the work, not whatever the group has
              // since measured.
              predictedUs:
                slice.length *
                Math.max(1, this.stepsThisPass) *
                schedule.rayStepEmaUs,
            }))
          )
            return "cancelled";
          offset += chunk;
          this.sweepSliced = offset;
          // The sweep's own end closes the group whatever it holds: the
          // status readback below cannot run behind unfenced work, and a
          // present between sweeps is the cadence this loop promises.
          if (offset >= this.active.length || io.groupClosed()) {
            if (!(await io.flushGroup())) return "cancelled";
            if (!(await io.maybePresent()) || io.cancelled())
              return "cancelled";
          }
        }
        if (!(await io.flushGroup()) || io.cancelled()) return "cancelled";
        // 4 B per ACTIVE ray, already staged by the slices' own
        // submissions — where this used to read the WHOLE 16 B/ray states
        // buffer back every sweep, active list or not, to look at one
        // field of it. The saving compounds as the sweep count rises: a
        // raster too big to sweep whole holds this.stepsThisPass at 1, so a
        // full-tier settle is up to `marchSteps` sweeps, and each one
        // used to cost the frame's entire ray state.
        tr(`status readback BEGIN active=${this.active.length}`);
        const statusCopy = await io.readStatus(this.active.length);
        tr("status readback END");
        if (io.cancelled()) return "cancelled";
        this.classify(statusCopy);
        tr(
          `sweep done active=${this.active.length} hitQ=${this.shadeHitQueue.length} freeQ=${this.shadeFreeQueue.length} sweepSteps=${this.sweepSteps} stepsThisPass=${this.stepsThisPass}`,
        );
      }
      while (this.shadeHitQueue.length > 0 || this.shadeFreeQueue.length > 0) {
        if (schedule.expired(io.now())) {
          // Marched-but-unshaded rays keep their seed pixels — the
          // documented truncation contract.
          if (!(await io.flushGroup())) return "cancelled";

          tr("budget truncated (shade)");
          return "truncated";
        }
        // Free rays (miss/exhausted) first, ALL OF THEM IN ONE DISPATCH —
        // and presents fill the backdrop before the hit grind starts.
        //
        // The free queue has no cost model to cap because there is no
        // cost to model: every exit the shade entry offers a non-HIT
        // status is the same two lines — evaluate the backdrop ramp at
        // this pixel's row, store it — so a free batch's GPU time is its
        // (tiny) memory traffic plus the per-submission wall, and the
        // wall is the whole of it at any batch size worth naming.
        // MEASURED at the flat 4096 this used to share with the hit
        // queue: 3.2 ms per dispatch, 2492 dispatches, 8.0 s of a 35 s
        // settle spent painting backdrop — ~307 submissions per
        // full-resolution frame times the 8 supersampling passes. Nothing
        // in that number is work.
        //
        // The i915 hangs behind the hit queue's slow-trust sizing do not
        // reach here: they were HIT batches sized in RAY units, where one
        // ray's probe evals can cost 100 ms. The only ceiling a free batch
        // has to meet is the device's own dispatch one.
        const isFree = this.shadeFreeQueue.length > 0;
        // Feed the trial through the same allowance and caps as the cold
        // fit so a wider request still pays for its predicted work.
        const measuredWidth = sizer.widthTrial?.wanted ?? 0;
        const hitWorkUs = measuredWidth * Math.max(1, sizer.cost.marginalUs);
        const litWorkUs =
          measuredWidth *
          Math.max(1, lightingSizer?.surfaceCost.marginalUs ?? 0);
        // The budget this batch is SIZED for, kept for the capacity
        // ladder below: the growth threshold has to be the number the
        // sizer aimed at, not a fixed constant.
        const hitBudgetMs =
          shadeHitBudgetUs(
            sizer.cost.interceptUs,
            SURFACE_COMPUTE_PASS_TARGET_MS,
            hitCeilingMs,
            hitWorkUs,
          ) / 1000;
        // The BAND ceiling: this frame's own worst measured per-eval march
        // rate prices the largest width an unmeasured expensive band can
        // still afford — the cliff argument
        // {@link SURFACE_COMPUTE_SHADE_BAND_EVALS_BOUND} carries. Read per
        // batch: the march lane's worst updates as the frame's sweeps
        // measure, and the drain interleaves with them.
        const bandCap = shadeBandHitCap(schedule.marchWorstRayStepUs);
        // shadeHitsPin is unclamped at parse too, but it names a HIT
        // COUNT, not per-ray work, so the device's own maxDispatchRays
        // clamp on this batch already bounds it exactly like the free
        // queue's batch size — no separate cap needed, unlike
        // marchStepsPin ({@link SURFACE_COMPUTE_MARCH_STEPS_PIN_CAP}).
        const batchSize = isFree
          ? Math.min(this.shadeFreeQueue.length, maxDispatchRays)
          : Math.min(
              lightingSizer
                ? Math.min(
                    shadeHitsPin ?? Infinity,
                    surfaceComputeLightingRayBatch(
                      lightingSizer.surfaceCost,
                      lightingSizer.rayCap,
                      litWorkUs,
                    ),
                  )
                : (shadeHitsPin ??
                    shadeHitBatchSize(
                      sizer.cost,
                      Math.min(sizer.cap, bandCap),
                      hitCeilingMs,
                      hitWorkUs,
                    )),
              maxDispatchRays,
            );
        // HOLD a partial hit batch for the next sweep's hits rather than
        // paying a whole dispatch's fixed cost for it. The intercept is
        // the same whether a dispatch carries 15 hits or 1000 — ~88 ms
        // measured on the boxfold pair, ~480 ms on mandelboxKifs — and a
        // sweep hands over its hits a few hundred at a time, so draining
        // to empty after every sweep spent a frame's fixed costs several
        // times over (MEASURED: 6 hit dispatches per settle frame where
        // the sizer had priced 2-3, every one of the extras a
        // queue-limited sliver).
        //
        // TWO BOUNDS keep it from becoming a stall. The march must still
        // be able to ADD to the queue — once the active list is empty
        // nothing more is coming, and the outer loop's own condition
        // means the queue always drains before the frame ends. And no hit
        // waits longer than one progressive-present interval: the screen
        // has to keep developing, which is the whole reason presents fire
        // between bounded pieces at all. Rays held over a budget cut keep
        // their seed pixels — uncovered backdrop in both the colour and
        // layer buffers, the composite-layer seed contract at the top of
        // runFrame — never a previous frame's shading.
        if (
          !isFree &&
          this.active.length > 0 &&
          this.shadeHitQueue.length < batchSize &&
          io.now() - lastHitDispatch < schedule.progressMs
        ) {
          tr(
            `shade HOLD hitQ=${this.shadeHitQueue.length} want=${batchSize} active=${this.active.length}`,
          );
          break;
        }
        const batch = Uint32Array.from(
          (isFree ? this.shadeFreeQueue : this.shadeHitQueue).slice(
            0,
            batchSize,
          ),
        );
        if (!Number.isFinite(batchSize) || batch.length === 0) {
          tr(
            `ANOMALY shade isFree=${isFree} batchSize=${batchSize} len=${batch.length} cost=${sizer.cost.interceptUs}+n*${sizer.cost.marginalUs} cap=${sizer.cap}`,
          );
        }
        tr(
          `shade BEGIN isFree=${isFree} hitQ=${this.shadeHitQueue.length} freeQ=${this.shadeFreeQueue.length} batchSize=${batchSize} len=${batch.length} interceptUs=${sizer.cost.interceptUs.toFixed(0)} marginalUs=${sizer.cost.marginalUs.toFixed(1)} budgetMs=${hitBudgetMs.toFixed(0)} cap=${sizer.cap} bandCap=${bandCap}`,
        );
        if (!(await io.stageDispatch(batch.length, 0, batch)))
          return "cancelled";
        if (
          io.cancelled() ||
          !(await io.submit({
            kind: "shade",
            free: isFree,
            hits: batch.length,
            wanted: batchSize,
            budgetMs: hitBudgetMs,
            litBudgetMs: lightingSizer
              ? surfaceComputeLightingBudgetMs(
                  lightingSizer.surfaceCost.interceptUs,
                  litWorkUs,
                )
              : null,
          }))
        )
          return "cancelled";

        // The queues advance at SUBMIT time — a later batch in the same
        // group must not re-send rays this one already took — while every
        // model and ladder waits for the group's one measurement.
        if (isFree)
          this.shadeFreeQueue = this.shadeFreeQueue.slice(batch.length);
        else {
          this.shadeHitQueue = this.shadeHitQueue.slice(batch.length);
          lastHitDispatch = io.now();
        }
        // Draining the queues closes the group: the outer loop is about
        // to march again (a different pipeline, a different tally lane),
        // and nothing more is coming to fill this fence.
        if (
          (this.shadeHitQueue.length === 0 &&
            this.shadeFreeQueue.length === 0) ||
          io.groupClosed()
        ) {
          if (!(await io.flushGroup())) return "cancelled";
          if (!(await io.maybePresent()) || io.cancelled()) return "cancelled";
        }
      }
      // The HOLD above breaks out with hits still queued and possibly a
      // group still open; the march is next, so close it here.
      if (!(await io.flushGroup())) return "cancelled";
    }
    return "complete";
  }
}

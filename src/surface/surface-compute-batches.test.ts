import {
  nextStepsPerPass,
  SURFACE_COMPUTE_PASS_TARGET_MS,
  SURFACE_COMPUTE_MAX_STEPS_PER_PASS,
  marchChunkFor,
  SURFACE_COMPUTE_MARCH_CHUNK_MIN,
  shadeHitAllowanceUs,
  shadeHitBudgetUs,
  SURFACE_COMPUTE_SHADE_WORK_PER_FIXED_COST,
  SURFACE_COMPUTE_SHADE_COST_PIVOT,
  shadeHitBatchSize,
  SURFACE_COMPUTE_SHADE_DISPATCH_CEILING_MS,
  SURFACE_COMPUTE_LIGHTING_DISPATCH_TARGET_MS,
  nextLightingRayCap,
  SURFACE_COMPUTE_WORKGROUP_SIZE,
  surfaceComputeLightingBudgetMs,
  surfaceComputeLightingAllowanceUs,
  SURFACE_COMPUTE_LIGHTING_DISPATCH_CEILING_MS,
  surfaceComputeLightingRayBatch,
  nextShadeBatchSize,
  SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH,
  surfaceComputeDispatchWorkMs,
  surfaceComputeGpuGroupMs,
  SURFACE_COMPUTE_SHADE_HIT_CAP_START,
  SURFACE_COMPUTE_COVER_HIT_CEILING_MS,
  initialShadeHitCost,
  shadeBandHitCap,
  SURFACE_COMPUTE_SHADE_HIT_CAP_FLOOR,
  SURFACE_COMPUTE_SHADE_BAND_EVALS_BOUND,
  nextShadeHitCost,
  SURFACE_COMPUTE_SHADE_MARGINAL_DECAY,
  surfaceComputeProgressDone,
  surfaceComputeFenceGroupSize,
  SURFACE_COMPUTE_FENCE_GROUP_MAX,
  SURFACE_COMPUTE_JOB_WATCHDOG_MS,
  SURFACE_COMPUTE_JOB_WATCHDOG_MARGIN,
  SURFACE_COMPUTE_FENCE_GROUP_MS,
  surfaceComputeFenceGroupAllowanceMs,
  surfaceComputeFenceGroupStagedFull,
  SURFACE_COMPUTE_FENCE_GROUP_STAGED_BYTES,
  surfaceComputePresentCostEma,
  surfaceComputePresentInterval,
  surfaceComputeGroupDispatchMs,
} from "./surface-compute-batches";

describe("nextStepsPerPass", () => {
  it("doubles while the last pass came in under the target", () => {
    expect(nextStepsPerPass(1, 10)).toBe(2);
    expect(nextStepsPerPass(8, SURFACE_COMPUTE_PASS_TARGET_MS - 1)).toBe(16);
  });

  it("holds from the target up to twice it", () => {
    expect(nextStepsPerPass(8, SURFACE_COMPUTE_PASS_TARGET_MS)).toBe(8);
    expect(nextStepsPerPass(8, 2 * SURFACE_COMPUTE_PASS_TARGET_MS)).toBe(8);
  });

  it("comes back down past twice the target, to a count predicted to fit it", () => {
    // 8 steps at 1000 ms is 125 ms a step: four of them are 500 ms.
    expect(nextStepsPerPass(8, 1000)).toBe(4);
    // The measured Hyperbox KIFS slab tail: 4 steps cost 1262 ms, and the
    // blind doubling to 8 is the dispatch that took the GPU down.
    expect(nextStepsPerPass(4, 1262)).toBe(1);
  });

  it("never goes below one step, however slow a step is", () => {
    expect(nextStepsPerPass(1, 5000)).toBe(1);
  });

  it("caps at the per-pass step bound", () => {
    expect(nextStepsPerPass(SURFACE_COMPUTE_MAX_STEPS_PER_PASS, 1)).toBe(
      SURFACE_COMPUTE_MAX_STEPS_PER_PASS,
    );
    expect(nextStepsPerPass(20, 1)).toBe(SURFACE_COMPUTE_MAX_STEPS_PER_PASS);
  });
});

describe("marchChunkFor", () => {
  it("sizes slices to the pass target from the measured per-ray-step cost", () => {
    // 10µs/ray·step at 1 step → 25k rays fill the 250ms target.
    expect(marchChunkFor(10, 1)).toBe(25_000);
    // Deeper steps shrink the slice proportionally (floored).
    expect(marchChunkFor(10, 2)).toBe(12_500);
  });

  it("keeps the shipped dispatch-overhead floor wherever safety affords it", () => {
    // One step, budget-sized below the floor: the floor raises it — the
    // shipped cold start.
    expect(marchChunkFor(200, 1)).toBe(SURFACE_COMPUTE_MARCH_CHUNK_MIN);
    // 32 steps with nothing measured: the shipped 4096-ray floor — the
    // 131k ray·step dispatch, byte-identical to the shipped loop.
    expect(marchChunkFor(10, 32)).toBe(SURFACE_COMPUTE_MARCH_CHUNK_MIN);
  });

  it("caps every slice at one allowance of TRUE work at the measured worst rate", () => {
    // The record's mid-sweep monster: a ~1.9M-ray·step slice priced at
    // the cheap bands' 0.2µs EMA. The cap prices it at the 1.6µs band's
    // saturated rate: 2 steps may carry 93,750 rays — 187k ray·steps,
    // ~300ms of TRUE work instead of 3 s.
    expect(marchChunkFor(0.2, 2, 250, 1.6)).toBe(93_750);
    // The record's deepest saturated band (3µs) at 32 steps: 3125 rays —
    // 100k ray·steps, saturated and ~300ms of true work, where the
    // shipped floor's 4096 rays were 1.7s on the deeper 13.2µs band.
    expect(marchChunkFor(1.57, 32, 250, 3)).toBe(3125);
    // A slice the budget already sized under the cap stands.
    expect(marchChunkFor(5, 4, 250, 1.6)).toBe(12_500);
  });

  it("yields the floor to the worst measured rate, nothing else", () => {
    // The floor is 4096 RAYS — the occupancy floor — and yields only
    // where the worst rate says even that is a watchdog conversation:
    // 25.5µs at 4 steps affords 2941 rays.
    expect(marchChunkFor(15, 4, 250, 25.5)).toBe(2941);
    // And the pass-target budget can never shrink below the floor while
    // safety affords it: the 90µs prior at 1 step asks 2777 and gets 4096.
    expect(marchChunkFor(90, 1)).toBe(SURFACE_COMPUTE_MARCH_CHUNK_MIN);
  });
});

describe("shadeHitAllowanceUs", () => {
  it("is the room left inside the pass target while the fixed cost fits there", () => {
    // lens3's ~25ms of fixed dispatch cost leaves ~225ms of the 250ms
    // target to buy hits with, and the predicted total is the target
    // itself. That branch owns every intercept under
    // 250ms / (1 + WORK_PER_FIXED_COST).
    expect(shadeHitAllowanceUs(25_000)).toBe(
      SURFACE_COMPUTE_PASS_TARGET_MS * 1000 - 25_000,
    );
    expect(shadeHitBudgetUs(25_000)).toBe(
      SURFACE_COMPUTE_PASS_TARGET_MS * 1000,
    );
  });

  it("spends a multiple of the fixed cost once the dispatch is latency-bound", () => {
    // A dispatch whose fixed cost alone is 100ms cannot be made cheaper
    // by shrinking it, so it buys hits in proportion rather than refusing
    // to widen.
    expect(shadeHitAllowanceUs(100_000)).toBe(
      SURFACE_COMPUTE_SHADE_WORK_PER_FIXED_COST * 100_000,
    );
  });

  it("names a WIDTH in that branch, not a ratio the scene has a say in", () => {
    // nextShadeHitCost preserves intercept = PIVOT x marginal identically
    // (proof at that function), so the allowance divided by the marginal
    // is WORK_PER_FIXED_COST x PIVOT hits for EVERY scene that reaches
    // this branch. The two models below differ by 100x in both terms and
    // in what a hit costs, and the sizer asks for the same width — which
    // is exactly why that constant had to be chosen by measuring widths.
    const wide =
      SURFACE_COMPUTE_SHADE_WORK_PER_FIXED_COST *
      SURFACE_COMPUTE_SHADE_COST_PIVOT;
    // Both models sit in the middle branch, which owns fixed costs from
    // 250ms/(1+K) to 250ms — i.e. marginals of ~61 to ~488us per hit.
    for (const marginalUs of [100, 400]) {
      expect(
        shadeHitBatchSize(
          {
            interceptUs: SURFACE_COMPUTE_SHADE_COST_PIVOT * marginalUs,
            marginalUs,
          },
          Number.MAX_SAFE_INTEGER,
        ),
      ).toBe(wide);
    }
  });

  it("admits a measured width without exceeding the unlit hit capacity", () => {
    const cost = { interceptUs: 51_200, marginalUs: 100 };

    expect(shadeHitBatchSize(cost, 4096, 2000, 700_000)).toBe(4096);
  });

  it("keeps a measured wider lit batch under its dispatch ceiling", () => {
    const cost = { interceptUs: 51_200, marginalUs: 100 };

    expect(surfaceComputeLightingRayBatch(cost, 10_000, 700_000)).toBe(4480);
    expect(surfaceComputeLightingBudgetMs(cost.interceptUs, 700_000)).toBe(500);
  });

  it("keeps buying hits across the whole range real scenes measure in", () => {
    // The ceiling on the predicted TOTAL necessarily squeezes the allowance
    // to nothing as the intercept approaches it — a dispatch that costs the
    // ceiling before its first hit has no room for hits. That squeeze is
    // the settle-park trapdoor if it lands where scenes live, and
    // mandelboxKifs, the hardest scene here, measures its intercept between
    // 430 and 960 ms. So across 0-1s of fixed cost the allowance is never
    // less than a quarter of the pass target, and never less than what a
    // batch of hits can be bought with.
    for (let interceptUs = 0; interceptUs <= 1_000_000; interceptUs += 10_000) {
      expect(shadeHitAllowanceUs(interceptUs)).toBeGreaterThanOrEqual(
        (SURFACE_COMPUTE_PASS_TARGET_MS * 1000) / 4,
      );
    }
  });

  it("never aims a dispatch lower as its fixed cost rises", () => {
    // The property the allowance exists to have, stated on the number it is
    // about: what one dispatch is PREDICTED to cost in total. A rule that
    // traded the allowance away against a rising intercept would shrink the
    // dispatch exactly where shrinking it cannot help, which is the
    // settle-park trapdoor. Monotone up to the ceiling and then pinned
    // there — the allowance itself falls through that upper range only
    // because the intercept it is added to is rising.
    let prev = 0;
    for (let interceptUs = 0; interceptUs <= 1_900_000; interceptUs += 10_000) {
      const totalUs = shadeHitBudgetUs(interceptUs);
      expect(totalUs).toBeGreaterThanOrEqual(prev);
      prev = totalUs;
    }
    expect(shadeHitBudgetUs(300_000)).toBe(
      SURFACE_COMPUTE_SHADE_DISPATCH_CEILING_MS * 1000,
    );
  });

  it("stops adding work as the predicted total approaches the ceiling", () => {
    // Above the ceiling there is nothing safe left to add — and unlike
    // the range above, this is a regime where a dispatch's FIXED cost
    // alone is a watchdog conversation, so declining to widen it is the
    // answer rather than a trapdoor.
    const ceilingUs = SURFACE_COMPUTE_SHADE_DISPATCH_CEILING_MS * 1000;
    expect(shadeHitBudgetUs(1_500_000)).toBe(ceilingUs);
    expect(shadeHitAllowanceUs(ceilingUs)).toBe(0);
    expect(shadeHitAllowanceUs(3_000_000)).toBe(0);
  });
});

describe("nextLightingRayCap", () => {
  // The ladder's ceiling is the caller's DEVICE cap —
  // surfaceComputeMaxDispatchRays of a real adapter — never a fixed
  // constant: the shipped 4096 was one fixed width too many and throttled
  // every lit settle 5.5x (nextLightingRayCap's own doc). 4096 here is a
  // stand-in device ceiling, the smallest round number that still shows
  // every rung of the climb.
  const CEILING = 4096;
  // A cheap scene's budget: the lit target itself, which is what every
  // dispatch whose fixed cost is under 6.25 ms is sized against.
  const BUDGET = SURFACE_COMPUTE_LIGHTING_DISPATCH_TARGET_MS;

  it("doubles while the worst dispatch fits its budget, and saturates at the ceiling", () => {
    expect(nextLightingRayCap(64, 49, BUDGET, CEILING)).toBe(128);
    expect(nextLightingRayCap(2048, 49, BUDGET, CEILING)).toBe(4096);
    // The ceiling is the ceiling; nothing above it, however cheap the
    // dispatch measured.
    expect(nextLightingRayCap(4096, 1, BUDGET, CEILING)).toBe(4096);
  });

  it("holds between the budget and double it", () => {
    expect(nextLightingRayCap(512, 50, BUDGET, CEILING)).toBe(512);
    expect(nextLightingRayCap(512, 100, BUDGET, CEILING)).toBe(512);
  });

  it("quarters on a 2x overrun and floors at one workgroup", () => {
    expect(nextLightingRayCap(1024, 101, BUDGET, CEILING)).toBe(256);
    expect(nextLightingRayCap(64, 500, BUDGET, CEILING)).toBe(
      SURFACE_COMPUTE_WORKGROUP_SIZE,
    );
  });

  it("climbs one workgroup to the cap in six steps — the ladder paces, it does not leap", () => {
    let cap = SURFACE_COMPUTE_WORKGROUP_SIZE;
    const seen = [cap];
    for (let i = 0; i < 6; i++) {
      cap = nextLightingRayCap(cap, 1, BUDGET, CEILING);
      seen.push(cap);
    }
    expect(seen).toEqual([64, 128, 256, 512, 1024, 2048, 4096]);
  });

  it("climbs out of one workgroup when that workgroup alone costs more than the lit target", () => {
    // MEASURED (real RX 7900 XTX, Platonic Bloom's Menger -> Sierpinski
    // leg at blend 0.99): the frame's lit model read 43,775 us + 90.1 us
    // per hit, and its 64-hit dispatches measured 63 ms on average. Judged
    // against the bare 50 ms target that holds the cap at 64 for the whole
    // frame. Judged against the budget the sizer aimed at, it climbs.
    const budgetMs = surfaceComputeLightingBudgetMs(43_775);
    expect(nextLightingRayCap(64, 50, BUDGET, CEILING)).toBe(64);
    expect(nextLightingRayCap(64, 63, budgetMs, CEILING)).toBe(128);
  });
});

describe("surfaceComputeLightingAllowanceUs", () => {
  it("is the room left inside the lit target while the fixed cost fits there", () => {
    // Under target / (1 + K) the target branch binds, so a cheap lit
    // scene's dispatch is aimed at 50 ms exactly as it was before the
    // middle term existed.
    expect(surfaceComputeLightingAllowanceUs(5_000)).toBe(
      SURFACE_COMPUTE_LIGHTING_DISPATCH_TARGET_MS * 1000 - 5_000,
    );
    expect(surfaceComputeLightingBudgetMs(5_000)).toBe(
      SURFACE_COMPUTE_LIGHTING_DISPATCH_TARGET_MS,
    );
  });

  it("spends a multiple of the fixed cost once one workgroup is most of the target", () => {
    // The measured leg frame's model: its fixed cost alone is 88% of the
    // target, and shrinking a dispatch cannot take it under that.
    expect(surfaceComputeLightingAllowanceUs(43_775)).toBe(
      SURFACE_COMPUTE_SHADE_WORK_PER_FIXED_COST * 43_775,
    );
  });

  it("never aims a lit dispatch past the lit ceiling", () => {
    const ceilingMs = SURFACE_COMPUTE_LIGHTING_DISPATCH_CEILING_MS;
    expect(surfaceComputeLightingBudgetMs(100_000)).toBe(ceilingMs);
    expect(surfaceComputeLightingAllowanceUs(ceilingMs * 1000)).toBe(0);
    expect(surfaceComputeLightingAllowanceUs(3_000_000)).toBe(0);
  });

  it("never aims a lit dispatch lower as its fixed cost rises", () => {
    let prev = 0;
    for (let interceptUs = 0; interceptUs <= 600_000; interceptUs += 1_000) {
      const budgetMs = surfaceComputeLightingBudgetMs(interceptUs);
      expect(budgetMs).toBeGreaterThanOrEqual(prev);
      prev = budgetMs;
    }
  });
});

describe("surfaceComputeLightingRayBatch on measured costs", () => {
  it("widens once the lane carries a measured cost, where an inert lane pinned it to the cap", () => {
    // MEASURED on this project's own cathedral fixture. The model affords
    // far more than the cap passed here, so the capacity ladder is what
    // paces the width — the division of labour the unlit queue has.
    const surface = { interceptUs: 16600, marginalUs: 7.59 };
    expect(surfaceComputeLightingRayBatch(surface, 4096)).toBe(4096);
    // The ladder still binds while it is climbing.
    expect(surfaceComputeLightingRayBatch(surface, 256)).toBe(256);
    // A genuinely expensive scene is held down by the model, not the cap.
    expect(
      surfaceComputeLightingRayBatch(
        { interceptUs: 5630, marginalUs: 200 },
        4096,
      ),
    ).toBe(192);
  });

  it("widens a latency-bound lit dispatch instead of flooring it at one workgroup", () => {
    // MEASURED (real RX 7900 XTX): Platonic Bloom's Menger -> Sierpinski
    // leg at blend 0.99 read 43,775 us + 90.1 us per hit. The target
    // branch alone left 6.2 ms for hits, 69 of them, so 658 of the frame's
    // 929 lit dispatches ran one workgroup wide and the 320x180 settle took
    // 108.5 s. Forced to 4,096 hits the same frame settled in 12.7 s with
    // an identical census. The fixed-cost branch buys 7 x 43.8 ms of hits.
    const width = surfaceComputeLightingRayBatch(
      { interceptUs: 43_775, marginalUs: 90.1 },
      4_194_240,
    );
    expect(width).toBe(3392);
    expect(width).toBeGreaterThan(50 * SURFACE_COMPUTE_WORKGROUP_SIZE);
  });
});

describe("nextShadeBatchSize", () => {
  it("doubles only while batches come in under the budget they were sized for", () => {
    expect(nextShadeBatchSize(32, 249, 250)).toBe(64);
    // In the holding band (between the budget and double it) the capacity
    // neither grows nor shrinks.
    expect(nextShadeBatchSize(32, 250, 250)).toBe(32);
  });

  it("reads the LATENCY-BOUND budget, not a fixed pass target", () => {
    // A 500ms dispatch under an 800ms budget is a batch that fit: the
    // capacity has to keep climbing there. Judged against the old fixed
    // PASS_TARGET/2 threshold this froze at whatever width cost 125ms —
    // ~256 hits on the measured scene against a measured optimum of ~1050.
    expect(nextShadeBatchSize(256, 500, 800)).toBe(512);
    expect(nextShadeBatchSize(256, 500, SURFACE_COMPUTE_PASS_TARGET_MS)).toBe(
      256,
    );
  });

  it("quarters on a big overshoot — the watchdog-safety bias", () => {
    expect(nextShadeBatchSize(256, 501, 250)).toBe(64);
  });

  it("quarters down to the one-workgroup floor, never below", () => {
    // Quartering from just above the floor lands exactly on it...
    expect(nextShadeBatchSize(256, 10_000, 250)).toBe(
      SURFACE_COMPUTE_WORKGROUP_SIZE,
    );
    // ...and quartering FROM the floor holds there rather than dropping
    // below it: a sub-workgroup batch buys no submission-wall safety (GPU
    // cost inside one workgroup is depth-, not width-dominated), so
    // shrinking further would only multiply worst-ray-cost submissions —
    // the settle park was exactly this floor missing, quartering all the
    // way to 1-ray batches.
    expect(
      nextShadeBatchSize(SURFACE_COMPUTE_WORKGROUP_SIZE, 10_000, 250),
    ).toBe(SURFACE_COMPUTE_WORKGROUP_SIZE);
  });

  it("caps at the batch ceiling", () => {
    expect(
      nextShadeBatchSize(SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH, 1, 250),
    ).toBe(SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH);
  });
});

describe("surfaceComputeDispatchWorkMs", () => {
  it("takes the session's fence round-trip out of the measured wall time", () => {
    expect(surfaceComputeDispatchWorkMs(106, 101)).toBeCloseTo(5, 10);
  });

  it("floors at zero when the dispatch came in under the measured fence", () => {
    // Under a polling-tick fence a dispatch can land early in the tick it
    // is charged to, so the wall time can read below the calibrated
    // constant. That is not negative work.
    expect(surfaceComputeDispatchWorkMs(98, 101)).toBe(0);
  });

  it("is the identity when the fence has not been measured", () => {
    // fenceMs 0 is what an unmeasured session carries, and it must render
    // today's behaviour value for value.
    expect(surfaceComputeDispatchWorkMs(106, 0)).toBe(106);
  });
});

describe("surfaceComputeGpuGroupMs", () => {
  it("sums the group's own pass durations — the sizers' GPU-side input", () => {
    expect(surfaceComputeGpuGroupMs([18.4, 21.2])).toBeCloseTo(39.6, 10);
  });

  it("reads no readings as the wall currency's cue", () => {
    expect(surfaceComputeGpuGroupMs(null)).toBe(null);
  });

  it("reads an empty group as the wall currency's cue", () => {
    expect(surfaceComputeGpuGroupMs([])).toBe(null);
  });

  it("rejects a non-finite reading — the group was not measured, not cheap", () => {
    expect(surfaceComputeGpuGroupMs([18.4, NaN])).toBe(null);
    expect(surfaceComputeGpuGroupMs([Infinity])).toBe(null);
  });

  it("rejects an all-zero set — a broken instrument is not free work", () => {
    // The capacity ladders GROW on under-budget readings and the two-term
    // model would converge to zero: an all-zero set must fall back to the
    // wall currency, never be read as "every dispatch cost nothing".
    expect(surfaceComputeGpuGroupMs([0, 0])).toBe(null);
  });

  it("keeps a mix of zeros with real durations — a trivial pass is legal", () => {
    expect(surfaceComputeGpuGroupMs([0, 21.5])).toBeCloseTo(21.5, 10);
  });
});

describe("the lit capacity ladder under a Firefox-class fence", () => {
  it("walks the lit cap to the one-workgroup floor and pins it there on RAW wall time", () => {
    // A ~5ms lit dispatch measured across Firefox's ~101ms fence reads
    // 106ms — over double a cheap lit dispatch's 50ms budget, so the ladder
    // can only ever quarter. One full-pane lit pass then turns Chrome's
    // few hundred dispatches into tens of thousands, each paying another
    // fence.
    const rawMs = 106;
    let cap = 4096;
    const seen = [cap];
    for (let i = 0; i < 6; i++) {
      cap = nextLightingRayCap(
        cap,
        rawMs,
        SURFACE_COMPUTE_LIGHTING_DISPATCH_TARGET_MS,
        4096,
      );
      seen.push(cap);
    }
    expect(seen).toEqual([4096, 1024, 256, 64, 64, 64, 64]);
  });

  it("climbs the same dispatch back to the ceiling once its fence is subtracted", () => {
    // Identical measurements, read through surfaceComputeDispatchWorkMs:
    // 5ms of actual work fits the 50ms target, so the ladder doubles out
    // of the floor the raw reading pinned it at.
    const workMs = surfaceComputeDispatchWorkMs(106, 101);
    let cap = SURFACE_COMPUTE_WORKGROUP_SIZE;
    const seen = [cap];
    for (let i = 0; i < 6; i++) {
      cap = nextLightingRayCap(
        cap,
        workMs,
        SURFACE_COMPUTE_LIGHTING_DISPATCH_TARGET_MS,
        4096,
      );
      seen.push(cap);
    }
    expect(seen).toEqual([64, 128, 256, 512, 1024, 2048, 4096]);
  });
});

describe("the unlit hit capacity ladder under a Firefox-class fence", () => {
  it("freezes the hit capacity on RAW wall time, where the fence-free work would grow it", () => {
    // The budget the sizer aimed at, from a measured intercept: 250ms,
    // shadeHitAllowanceUs's PASS_TARGET floor. A 200ms hit dispatch FIT
    // that budget, but measured across Firefox's ~101ms fence it reads
    // 301ms and the ladder reads a batch that overran.
    const budgetMs = shadeHitBudgetUs(16_600) / 1000;
    expect(budgetMs).toBe(250);
    expect(nextShadeBatchSize(512, 301, budgetMs)).toBe(512);
    expect(
      nextShadeBatchSize(512, surfaceComputeDispatchWorkMs(301, 101), budgetMs),
    ).toBe(1024);
  });

  it("stays pinned at the starting capacity for the whole run on RAW wall time", () => {
    // Iterated, the frozen ladder is the damage: the capacity never
    // leaves the width it started at, so every hit batch of the session
    // is sized by a cap that has learned nothing. Ten doublings is what
    // the fence-subtracted reading needs to saturate the raised cap.
    const budgetMs = shadeHitBudgetUs(16_600) / 1000;
    let rawCap = SURFACE_COMPUTE_SHADE_HIT_CAP_START;
    let workCap = SURFACE_COMPUTE_SHADE_HIT_CAP_START;
    for (let i = 0; i < 10; i++) {
      rawCap = nextShadeBatchSize(rawCap, 301, budgetMs);
      workCap = nextShadeBatchSize(
        workCap,
        surfaceComputeDispatchWorkMs(301, 101),
        budgetMs,
      );
    }
    expect(rawCap).toBe(SURFACE_COMPUTE_SHADE_HIT_CAP_START);
    expect(workCap).toBe(SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH);
  });

  it("cannot be QUARTERED by a Firefox-class fence — the unlit budget floor is five times the lit target", () => {
    // Said explicitly because the lit ladder's failure and this one's are
    // not the same failure. Quartering needs the reading to exceed DOUBLE
    // the budget, so the fence would have to exceed the whole budget —
    // and shadeHitBudgetUs never returns less than PASS_TARGET's 250ms,
    // against a measured fence of ~101ms. A 399ms dispatch is the worst
    // this fence can misreport, and it lands in the holding band, not the
    // quartering one.
    const budgetMs = shadeHitBudgetUs(16_600) / 1000;
    expect(nextShadeBatchSize(512, 399 + 101, budgetMs)).toBe(512);
  });
});

describe("shadeHitBatchSize", () => {
  it("holds a slab-cover batch's predicted total to a quarter of the submission deadline", () => {
    const cost = { interceptUs: 180_000, marginalUs: 90 };
    const width = shadeHitBatchSize(
      cost,
      65_536,
      SURFACE_COMPUTE_COVER_HIT_CEILING_MS,
    );
    const totalMs = (cost.interceptUs + width * cost.marginalUs) / 1000;
    expect(totalMs).toBeLessThanOrEqual(500);
    expect(totalMs).toBeGreaterThan(499);
    // The plain lane would have aimed the same batch at over a second.
    expect(shadeHitBatchSize(cost, 65_536)).toBeGreaterThan(3 * width);
  });

  it("hands a frame that has measured nothing exactly one workgroup", () => {
    // The empty model asks for everything (the two-term model deleted the
    // per-hit prior — it could only ask for less than the floor already
    // gives) and the one-workgroup starting capacity is what answers.
    expect(
      shadeHitBatchSize(
        initialShadeHitCost(),
        SURFACE_COMPUTE_SHADE_HIT_CAP_START,
      ),
    ).toBe(SURFACE_COMPUTE_SHADE_HIT_CAP_START);
  });

  it("divides the budget by the MARGINAL cost, not by a whole submission over its rays", () => {
    // The measured boxfold-pair model: ~88ms fixed per dispatch, ~154us per
    // hit beyond it. 7 x 88ms / 154us = 4000 hits, where the shipped sizer
    // before the two-term model sat at 64-256 — and 512 after it, this
    // model's own intercept/marginal ratio being what named that number
    // rather than anything measured (see shadeHitAllowanceUs).
    expect(
      shadeHitBatchSize(
        { interceptUs: 88_000, marginalUs: 154 },
        SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH,
      ),
    ).toBe(4000);
  });

  it("widens a latency-bound dispatch instead of refusing to", () => {
    // 400ms of fixed cost, 500us per hit: the ceiling caps the predicted
    // total at 2s, so the sizer buys the 1.6s that leaves — 3200 hits.
    // Under a fixed 250ms target the allowance would be negative and this
    // would floor at 64 — a 50x throughput loss for no reduction in the
    // submission wall, since the wall is the 400ms.
    expect(
      shadeHitBatchSize(
        { interceptUs: 400_000, marginalUs: 500 },
        SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH,
      ),
    ).toBe(3200);
  });

  it("keeps buying hits right up to the ceiling", () => {
    // A 1.4s intercept is 1.4s whatever the width, so the sizer spends
    // what the 2s ceiling leaves — 600ms of hits at 500us each — rather
    // than declining to widen a dispatch it cannot shorten. At a 1s
    // ceiling this same model floored at 64 hits for the same 1.4s: 19x
    // fewer hits for the same wall, which is the trapdoor
    // SURFACE_COMPUTE_SHADE_DISPATCH_CEILING_MS's placement exists to
    // keep out of the range real scenes measure in.
    expect(
      shadeHitBatchSize(
        { interceptUs: 1_400_000, marginalUs: 500 },
        SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH,
      ),
    ).toBe(1200);
  });

  it("never collapses below one workgroup when per-hit cost is enormous", () => {
    expect(
      shadeHitBatchSize(
        { interceptUs: 0, marginalUs: 400_000 },
        SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH,
      ),
    ).toBe(SURFACE_COMPUTE_WORKGROUP_SIZE);
    // A cap below one workgroup can't reduce submission wall either, so
    // the floor overrides it.
    expect(shadeHitBatchSize({ interceptUs: 0, marginalUs: 400_000 }, 8)).toBe(
      SURFACE_COMPUTE_WORKGROUP_SIZE,
    );
  });

  it("lets cheap measured costs fill the earned capacity, no further", () => {
    expect(shadeHitBatchSize({ interceptUs: 0, marginalUs: 1_000 }, 64)).toBe(
      64,
    );
    expect(shadeHitBatchSize({ interceptUs: 0, marginalUs: 1_000 }, 4096)).toBe(
      250,
    );
  });
});

describe("shadeBandHitCap", () => {
  // The band ceiling is the safety argument the flat 4096 cap used to
  // provide alone, now that the hard cap rose 16x for the immersed regime
  // (the free-drain record's own declined headroom, taken with measurements
  // this time). Its product bound: a dispatch's worst plausible cost is
  // width x BAND_EVALS_BOUND x worstRayStepUs, and the ceiling divides the
  // shade dispatch ceiling by exactly that factor, so every width it
  // allows prices the unmeasured band at or under the ceiling the shipped
  // 4096 cap accepted.
  it("never returns below the floor the first four months shipped", () => {
    // No scene's width may shrink below today's behavior: the heaviest
    // recorded march rates would otherwise cap the width BELOW the 4096
    // their byCost answers already sit at.
    for (const worstRayStepUs of [0, 1e-6, 0.002, 1.6, 3, 100, 1e9]) {
      expect(shadeBandHitCap(worstRayStepUs)).toBeGreaterThanOrEqual(
        SURFACE_COMPUTE_SHADE_HIT_CAP_FLOOR,
      );
    }
  });

  it("hands a frame that has measured nothing the hard cap — the ladder paces the climb", () => {
    // worstRayStepUs of zero is the cold frame: the march's first sweeps
    // have not produced a saturated dispatch yet. The ladder's measured
    // doublings are the first-encounter bound there, at ladder speed
    // instead of by decree.
    expect(shadeBandHitCap(0)).toBe(SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH);
  });

  it("lets the immersed regime reach the hard cap — the sphaira's measured march rate", () => {
    // The sphere-less tetra's zoomed settle measures ~0.0005-0.002 µs per
    // ray·step at saturated widths. The band ceiling there is millions of
    // hits, so the hard cap binds and the drain's 2.07M hits run in ~32
    // dispatches instead of ~507 (the measured A/B: 9.4 s -> 3.7 s).
    expect(shadeBandHitCap(0.0005)).toBe(SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH);
    expect(shadeBandHitCap(0.002)).toBe(SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH);
  });

  it("holds the recorded scenes' widths where they shipped", () => {
    // mandelboxKifs reads ~1.6-3 µs per ray·step on the deep bands and its
    // width is ceiling-bound at ~2731 — under the floor, so the band cap
    // must hand back the floor and leave the scene byte-identical. Same
    // for a kaleido4-class ~1 µs rate against a byCost of ~3854.
    expect(shadeBandHitCap(2)).toBe(SURFACE_COMPUTE_SHADE_HIT_CAP_FLOOR);
    expect(shadeBandHitCap(3)).toBe(SURFACE_COMPUTE_SHADE_HIT_CAP_FLOOR);
    expect(shadeBandHitCap(1)).toBe(SURFACE_COMPUTE_SHADE_HIT_CAP_FLOOR);
  });

  it("prices an unmeasured expensive band at or under the shade dispatch ceiling", () => {
    // The product the constant exists to bound: for any marginal the
    // band argument covers (marginal <= BAND_EVALS_BOUND x worstRayStepUs
    // — the record measures the ratio at 130-600 against a bound of
    // 4096), the width this cap allows times that marginal stays under
    // the ~2 s the shipped 4096 x 390 µs/hit accepted. Swept over the
    // march rates the record spans — the sphaira's ~0.0005 µs through
    // mandelboxKifs's ~3 µs and out to where the ceiling term stops
    // binding and the floor takes over (today's behavior exactly).
    const ceilingUs = SURFACE_COMPUTE_SHADE_DISPATCH_CEILING_MS * 1000;
    const crossover =
      ceilingUs /
      (SURFACE_COMPUTE_SHADE_BAND_EVALS_BOUND *
        SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH);
    for (let w = 1e-6; w <= crossover; w *= 1.25) {
      const cap = shadeBandHitCap(w);
      const cliffUs = cap * SURFACE_COMPUTE_SHADE_BAND_EVALS_BOUND * w;
      expect(cliffUs).toBeLessThanOrEqual(ceilingUs + 1e-6);
    }
  });

  it("binds below the hard cap exactly where the record's margin runs out", () => {
    // The crossover: BAND_EVALS_BOUND x worstRayStepUs = CEILING / MAX —
    // a march rate past ~0.0075 µs per ray·step narrows the ceiling below
    // the hard cap, the scenes expensive enough that an unmeasured band
    // at the hard width would outrun the accepted dispatch. The sphaira's
    // ~0.0005 sits 15x under it; mandelboxKifs's ~2 sits far past it,
    // where the floor holds the width at today's cap.
    const ceilingUs = SURFACE_COMPUTE_SHADE_DISPATCH_CEILING_MS * 1000;
    const crossover =
      ceilingUs /
      (SURFACE_COMPUTE_SHADE_BAND_EVALS_BOUND *
        SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH);
    expect(shadeBandHitCap(crossover)).toBe(
      SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH,
    );
    expect(shadeBandHitCap(crossover * 2)).toBe(
      Math.floor(SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH / 2),
    );
  });
});

describe("nextShadeHitCost", () => {
  it("fits the measurement it just took — the split double-counts nothing", () => {
    const cost = nextShadeHitCost(
      { interceptUs: 40_000, marginalUs: 300 },
      256,
      190_000,
    );
    expect(cost.interceptUs + 256 * cost.marginalUs).toBeCloseTo(190_000, 3);
  });

  it("credits a one-workgroup dispatch to the INTERCEPT — it cannot be about per-hit cost", () => {
    // 64 hits at 97.9ms from an empty model: w = 64/(64+512) = 0.111, so
    // ~89% of it lands on the fixed term. The truth on that scene was
    // 88ms fixed and 154us/hit.
    const cost = nextShadeHitCost(initialShadeHitCost(), 64, 97_856);
    expect(cost.interceptUs).toBeGreaterThan(0.85 * 97_856);
    expect(cost.marginalUs).toBeLessThan(200);
  });

  it("credits a wide dispatch to the MARGINAL — that is what a wide one measures", () => {
    const cost = nextShadeHitCost(initialShadeHitCost(), 4096, 700_000);
    expect(4096 * cost.marginalUs).toBeGreaterThan(0.85 * 700_000);
  });

  it("shrugs off a QUEUE-LIMITED batch instead of shrinking on it", () => {
    // The converged boxfold-pair model, then a sweep that only had 100
    // hits to give — and 5% dearer than priced, so there is a real
    // surprise to attribute rather than a no-op.
    const before = { interceptUs: 88_000, marginalUs: 154 };
    const measuredUs = 1.05 * (88_000 + 100 * 154);
    const cap = SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH;

    // The OLD reading of that same dispatch: a whole submission over its
    // rays is 1.14ms per hit, 7.4x the marginal, which the spike-lift EMA
    // took instantly and which sizes 219 hits — a 4.8x cut off the back
    // of a batch that was small because the QUEUE was, not the region.
    const wholeSubmissionUsPerHit = measuredUs / 100;
    expect(wholeSubmissionUsPerHit).toBeGreaterThan(7 * before.marginalUs);
    expect(
      Math.floor(
        (SURFACE_COMPUTE_PASS_TARGET_MS * 1000) / wholeSubmissionUsPerHit,
      ),
    ).toBeLessThan(0.25 * shadeHitBatchSize(before, cap));

    // The pivot hands a 100-hit measurement mostly to the intercept, so
    // the next batch barely moves. (At PIVOT = 0 — the single-term model
    // this replaced — it would fall to 0.75x and this would fail.)
    const after = nextShadeHitCost(before, 100, measuredUs);
    expect(shadeHitBatchSize(after, cap)).toBeGreaterThan(
      0.85 * shadeHitBatchSize(before, cap),
    );
  });

  it("cuts the next batch hard on a genuine cost spike", () => {
    // The same converged model walking into a band 30x more expensive per
    // hit at 1024 hits — the scanline-clustered near-surface silhouette
    // the whole slow-trust policy exists for. ONE observation lifts the
    // marginal by more than an order and cuts the next batch by more than
    // 6x — and the cut is not the ceiling doing it, which is worth
    // pinning: the marginal alone accounts for it, since a batch sized
    // against the pass target on the new marginal is the same order.
    const before = { interceptUs: 88_000, marginalUs: 154 };
    const spiked = nextShadeHitCost(before, 1024, 88_000 + 1024 * 154 * 30);
    expect(spiked.marginalUs).toBeGreaterThan(10 * before.marginalUs);
    const cap = SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH;
    expect(shadeHitBatchSize(spiked, cap)).toBeLessThan(
      shadeHitBatchSize(before, cap) / 6,
    );
  });

  it("will not become optimistic faster than the capacity ladder grows", () => {
    // A wildly cheap measurement against a converged model — a wide batch
    // of ground-plane terminals, which the ground plane queues WITH the
    // hits but which shade analytically. Clamped at zero the marginal would
    // read "hits are free" and the sizer would ask for the entire capacity
    // on one dispatch's evidence, which on a fold monster is a multi-second
    // submission. The decay floor holds it to a halving, i.e. at most a
    // doubling of the next batch — the rate the ladder already enforces.
    const before = { interceptUs: 500_000, marginalUs: 900 };
    const after = nextShadeHitCost(before, 2048, 1_000);
    expect(after.marginalUs).toBeGreaterThanOrEqual(
      before.marginalUs * SURFACE_COMPUTE_SHADE_MARGINAL_DECAY,
    );
    const cap = SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH;
    expect(shadeHitBatchSize(after, cap)).toBeLessThanOrEqual(
      2 * shadeHitBatchSize(before, cap),
    );
    // Repeated cheap measurements DO get there — the floor is a rate
    // limit, not a pin.
    let cost = before;
    for (let i = 0; i < 20; i++) cost = nextShadeHitCost(cost, 2048, 1_000);
    expect(cost.marginalUs).toBeLessThan(1);
  });

  it("converges on its target width within a frame's worth of dispatches", () => {
    // The whole sizer, run against the measured cost curve for the boxfold
    // pair: 88ms of fixed dispatch cost plus 154us per hit. It reaches its
    // target width in single digits, and the capacity ladder — not the
    // model — is what paces the climb, so no batch is ever wider than
    // measured-cheap evidence supports.
    const costOf = (n: number): number => 88_000 + 154 * n;
    let cost = initialShadeHitCost();
    let cap = SURFACE_COMPUTE_SHADE_HIT_CAP_START;
    const widths: number[] = [];
    for (let i = 0; i < 10; i++) {
      const budgetMs = shadeHitBudgetUs(cost.interceptUs) / 1000;
      const n = shadeHitBatchSize(cost, cap);
      const measuredUs = costOf(n);
      widths.push(n);
      // No dispatch on the way up may pass double the budget it was
      // sized for — the bound the capacity ladder is there to keep.
      expect(measuredUs / 1000).toBeLessThan(2 * budgetMs);
      cost = nextShadeHitCost(cost, n, measuredUs);
      cap = nextShadeBatchSize(cap, measuredUs / 1000, budgetMs);
    }
    expect(widths[widths.length - 1]).toBe(
      SURFACE_COMPUTE_SHADE_WORK_PER_FIXED_COST *
        SURFACE_COMPUTE_SHADE_COST_PIVOT,
    );
    // And the climb is the ladder's doubling, not a jump: every step at
    // most doubles the last.
    for (let i = 1; i < widths.length; i++) {
      expect(widths[i]).toBeLessThanOrEqual(2 * widths[i - 1]);
    }
    // WHAT THIS DOES NOT SHOW, said here because an earlier version of
    // this test claimed the opposite: the model does NOT recover the two
    // physical terms, and cannot. nextShadeHitCost preserves
    // intercept = PIVOT x marginal identically, so the reported pair
    // lands near (88ms, 154us) here only because that curve's own ratio
    // happens to be near the pivot — feed it a curve of the same shape
    // with an eight times larger fixed cost and the same identity holds
    // and the same width comes out. The split is exact-fitting at the
    // width it measured, and that is all it is.
    expect(cost.interceptUs / cost.marginalUs).toBeCloseTo(
      SURFACE_COMPUTE_SHADE_COST_PIVOT,
      6,
    );
    const steep = (n: number): number => 700_000 + 154 * n;
    let other = initialShadeHitCost();
    let otherCap = SURFACE_COMPUTE_SHADE_HIT_CAP_START;
    for (let i = 0; i < 10; i++) {
      const budgetMs = shadeHitBudgetUs(other.interceptUs) / 1000;
      const n = shadeHitBatchSize(other, otherCap);
      other = nextShadeHitCost(other, n, steep(n));
      otherCap = nextShadeBatchSize(otherCap, steep(n) / 1000, budgetMs);
    }
    expect(other.interceptUs / other.marginalUs).toBeCloseTo(
      SURFACE_COMPUTE_SHADE_COST_PIVOT,
      6,
    );
  });

  it("loses that ratio the moment the marginal's decay floor binds", () => {
    // The identity is UNCLAMPED algebra, and one of the clamps is
    // reachable in ordinary operation — an earlier draft of this file's
    // comments claimed it held "whatever the measurements say" and the
    // tests above all walk straight-line curves upward, so none of them
    // could see otherwise. The floor binds exactly when a dispatch
    // measures under HALF its prediction, and the ratio then becomes
    // 2 * PIVOT * (measured / predicted).
    const cost = {
      interceptUs: SURFACE_COMPUTE_SHADE_COST_PIVOT * 200,
      marginalUs: 200,
    };
    const n = 3584;
    const predictedUs = cost.interceptUs + n * cost.marginalUs;
    const measuredUs = predictedUs * 0.4;
    const after = nextShadeHitCost(cost, n, measuredUs);
    expect(after.marginalUs).toBe(
      cost.marginalUs * SURFACE_COMPUTE_SHADE_MARGINAL_DECAY,
    );
    expect(after.interceptUs / after.marginalUs).toBeCloseTo(
      2 * SURFACE_COMPUTE_SHADE_COST_PIVOT * 0.4,
      6,
    );
  });

  it("makes K x PIVOT an upper bound on the width, never a floor", () => {
    // Which is the property that actually matters, since the ratio is not
    // a constant: whatever the clamps do, the sizer may not come out
    // ASKING FOR MORE than the dial names. It errs narrow — the shipped
    // kaleido4 settle reports 3583 at its widest against a 2464 mean.
    const wide =
      SURFACE_COMPUTE_SHADE_WORK_PER_FIXED_COST *
      SURFACE_COMPUTE_SHADE_COST_PIVOT;
    let cost = initialShadeHitCost();
    let cap = SURFACE_COMPUTE_SHADE_HIT_CAP_START;
    // the width fix's own kaleido4 curve, driven with the drain pattern its
    // own record describes: full-width batches interleaved with the
    // queue-limited slivers the partial-batch HOLD releases on a present
    // interval, which is the pair that trips the floor.
    const costOf = (n: number): number => 283_100 + 64.8 * n;
    for (let i = 0; i < 40; i++) {
      const asked = shadeHitBatchSize(cost, cap);
      const sent = i % 4 === 1 ? Math.min(asked, 200) : asked;
      const budgetMs = shadeHitBudgetUs(cost.interceptUs) / 1000;
      const measuredUs = costOf(sent);
      expect(asked).toBeLessThanOrEqual(wide);
      expect(asked).toBeGreaterThanOrEqual(SURFACE_COMPUTE_WORKGROUP_SIZE);
      cost = nextShadeHitCost(cost, sent, measuredUs);
      cap = nextShadeBatchSize(cap, measuredUs / 1000, budgetMs);
    }
  });
});

describe("surfaceComputeProgressDone", () => {
  it("reads zero at frame start, before any dispatch", () => {
    expect(
      surfaceComputeProgressDone({
        rays: 100,
        active: 100,
        shadeQueued: 0,
        sweepSteps: 0,
        sliced: 0,
        stepsThisPass: 1,
        marchSteps: 160,
      }),
    ).toBe(0);
  });

  it("accrues continuous march credit mid-sweep — the in-sphere first sweep no longer parks at 0", () => {
    // 40 of the 100 active rays are sliced into the current 8-step pass:
    // 0.5 * 40 * (8/160) of the march half; the rest hold the (zero)
    // completed-sweep fraction.
    expect(
      surfaceComputeProgressDone({
        rays: 100,
        active: 100,
        shadeQueued: 0,
        sweepSteps: 0,
        sliced: 40,
        stepsThisPass: 8,
        marchSteps: 160,
      }),
    ).toBe(1);
  });

  it("credits terminal-but-unshaded rays half — the shipped behavior unchanged", () => {
    expect(
      surfaceComputeProgressDone({
        rays: 100,
        active: 0,
        shadeQueued: 60,
        sweepSteps: 20,
        sliced: 0,
        stepsThisPass: 8,
        marchSteps: 160,
      }),
    ).toBe(70);
  });

  it("reaches exactly the ray total at frame completion", () => {
    expect(
      surfaceComputeProgressDone({
        rays: 100,
        active: 0,
        shadeQueued: 0,
        sweepSteps: 40,
        sliced: 0,
        stepsThisPass: 8,
        marchSteps: 160,
      }),
    ).toBe(100);
  });

  it("caps a marching ray's credit at the terminal half once steps meet the budget", () => {
    // sweepSteps (200) may legitimately exceed marchSteps (160) while the
    // last exhausted rays drain: 90 terminal rays plus 10 active rays
    // capped at 0.5 each, never more.
    expect(
      surfaceComputeProgressDone({
        rays: 100,
        active: 10,
        shadeQueued: 0,
        sweepSteps: 200,
        sliced: 0,
        stepsThisPass: 8,
        marchSteps: 160,
      }),
    ).toBe(95);
  });

  it("is continuous across a sweep boundary — dispatched-ray credit equals next sweep's base credit", () => {
    // A fully-dispatched sweep (sliced === active) folding stepsThisPass
    // into sweepSteps must not move the number when no rays terminated:
    // the monotonicity seam the doc comment argues for.
    const preBoundary = surfaceComputeProgressDone({
      rays: 100,
      active: 50,
      shadeQueued: 20,
      sweepSteps: 8,
      sliced: 50,
      stepsThisPass: 8,
      marchSteps: 160,
    });
    const postBoundary = surfaceComputeProgressDone({
      rays: 100,
      active: 50,
      shadeQueued: 20,
      sweepSteps: 16,
      sliced: 0,
      stepsThisPass: 8,
      marchSteps: 160,
    });
    expect(preBoundary).toBe(42.5);
    expect(postBoundary).toBe(42.5);
    expect(preBoundary).toBe(postBoundary);
  });
});

describe("surfaceComputeFenceGroupSize", () => {
  it("fences one dispatch at a time until the lane has been measured", () => {
    // THE PILOT: no group is built on a cost this frame has not measured.
    expect(surfaceComputeFenceGroupSize(null)).toBe(1);
  });

  it("sizes the group from twice the lane's worst measured dispatch", () => {
    // 300 ms of group budget against 2 x 25 ms of measured work is six
    // dispatches, and since the browser ceiling rose to eight the WORK
    // rule is what lands there — the cap now binds only on cheaper lanes,
    // which the next test covers.
    expect(surfaceComputeFenceGroupSize(25, Infinity, 16)).toBe(6);
    expect(surfaceComputeFenceGroupSize(25)).toBe(6);
  });

  it("gives an expensive lane a group of one", () => {
    // A dispatch already worth its own round-trip closes its own group,
    // which is what keeps the grouping off the frames that never needed
    // it.
    expect(surfaceComputeFenceGroupSize(250)).toBe(1);
  });

  it("caps a nearly free lane at the dispatch count", () => {
    // The bound that actually binds on a frame of queue-limited slivers,
    // where the measured work per dispatch is almost nothing.
    expect(surfaceComputeFenceGroupSize(0)).toBe(
      SURFACE_COMPUTE_FENCE_GROUP_MAX,
    );
    expect(surfaceComputeFenceGroupSize(0.001)).toBe(
      SURFACE_COMPUTE_FENCE_GROUP_MAX,
    );
  });

  it("never queues past what the caller has left to spend", () => {
    // The time before the next progressive present falls due, or before
    // the frame budget cuts — the screen has to keep developing and a
    // budget cut has to be able to land.
    expect(surfaceComputeFenceGroupSize(10, 60, 16)).toBe(3);
    expect(surfaceComputeFenceGroupSize(10, 0)).toBe(1);
    expect(surfaceComputeFenceGroupSize(10, -100)).toBe(1);
  });

  it("treats a nonsense measurement as unmeasured", () => {
    expect(surfaceComputeFenceGroupSize(Number.NaN)).toBe(1);
    expect(surfaceComputeFenceGroupSize(-5)).toBe(1);
  });

  it("honours a pinned ceiling, and 1 is the pre-grouping loop", () => {
    // `?surfacefencegroup=1` is the before arm of this feature's own A/B.
    expect(surfaceComputeFenceGroupSize(0, Infinity, 1)).toBe(1);
    expect(surfaceComputeFenceGroupSize(0, Infinity, 4)).toBe(4);
  });
});

describe("surfaceComputeFenceGroupAllowanceMs", () => {
  it("holds a fence interval to a quarter of the measured job deadline, which binds nothing today", () => {
    // The measured single-job ceiling is 2000 ms on this repository's AMD
    // RX 7900 XTX under Chrome, and the project's usual watchdog margin is
    // 4x, so an interval may stand behind 500 ms of work. The shipped work
    // target is 300, so the min picks the target and nothing this renderer
    // sizes moves — the no-op claim pinned rather than left in prose.
    expect(
      SURFACE_COMPUTE_JOB_WATCHDOG_MS / SURFACE_COMPUTE_JOB_WATCHDOG_MARGIN,
    ).toBe(500);
    expect(SURFACE_COMPUTE_FENCE_GROUP_MS).toBe(300);
    expect(surfaceComputeFenceGroupAllowanceMs()).toBe(
      SURFACE_COMPUTE_FENCE_GROUP_MS,
    );
    // 300 ms against 2 x 25 ms of measured work is still six dispatches,
    // exactly as it was before the bound existed.
    expect(surfaceComputeFenceGroupSize(25, Infinity, 16)).toBe(6);
  });

  it("clamps a raised work target at the driver's job deadline", () => {
    // The reason the bound is written down at all: a session tuning the
    // fence tax raises the work target on throughput grounds, where that
    // trade has no term for the watchdog in it. Tested through the
    // parameter rather than by mutating the module's constant.
    expect(surfaceComputeFenceGroupAllowanceMs(400)).toBe(400);
    expect(surfaceComputeFenceGroupAllowanceMs(500)).toBe(500);
    expect(surfaceComputeFenceGroupAllowanceMs(1200)).toBe(500);
    expect(
      surfaceComputeFenceGroupAllowanceMs(SURFACE_COMPUTE_JOB_WATCHDOG_MS),
    ).toBe(500);
  });
});

describe("surfaceComputeFenceGroupStagedFull", () => {
  const KB16 = 16 * 1024;

  it("closes a group once its staged bytes reach the ceiling", () => {
    expect(
      surfaceComputeFenceGroupStagedFull(
        2,
        SURFACE_COMPUTE_FENCE_GROUP_STAGED_BYTES,
      ),
    ).toBe(true);
  });

  it("closes an open group before a write that would carry it to the ceiling", () => {
    // Row D's shape: a small dispatch already queued, and a raster-sized
    // ray list next — the list must not join it.
    expect(
      surfaceComputeFenceGroupStagedFull(
        1,
        KB16,
        SURFACE_COMPUTE_FENCE_GROUP_STAGED_BYTES,
      ),
    ).toBe(true);
  });

  it("still sends an oversized single dispatch out, as a group of one", () => {
    // Row E: 8 MB behind a group of ONE is harmless. An empty group never
    // closes, so the dispatch goes out; once it is queued the group closes.
    const eightMb = 8 * 1024 * 1024;
    expect(surfaceComputeFenceGroupStagedFull(0, 0, eightMb)).toBe(false);
    expect(surfaceComputeFenceGroupStagedFull(1, eightMb)).toBe(true);
  });

  it("keeps two 16 KB dispatches grouped", () => {
    // Row C's writes: small staging must not close a group early.
    expect(surfaceComputeFenceGroupStagedFull(1, KB16, KB16)).toBe(false);
    expect(surfaceComputeFenceGroupStagedFull(2, 2 * KB16)).toBe(false);
  });
});

describe("surfaceComputePresentCostEma", () => {
  it("adopts the first measurement fully", () => {
    // A stale-zero seed must not hold a ~200 ms present to the shipped
    // 500 ms cadence — one over-frequent present is the defect the share
    // cap exists to stop.
    expect(surfaceComputePresentCostEma(0, 206)).toBe(206);
  });

  it("averages later measurements at 0.5", () => {
    expect(surfaceComputePresentCostEma(206, 20)).toBeCloseTo(113, 10);
  });

  it("readapts within two presents after a raster change", () => {
    // A settle's expensive presents stretched the EMA; a preview's cheap
    // one pulls it halfway back, a second one arrives at the base.
    let ema = surfaceComputePresentCostEma(0, 206);
    ema = surfaceComputePresentCostEma(ema, 6);
    expect(ema).toBeCloseTo(106, 10);
    ema = surfaceComputePresentCostEma(ema, 6);
    expect(surfaceComputePresentInterval(500, ema)).toBe(500);
  });
});

describe("surfaceComputePresentInterval", () => {
  it("keeps the shipped cadence while a present is cheap", () => {
    // Unlit pane-scale presents measured ~21 ms and previews' far less —
    // their interval must stay byte for byte at the base.
    expect(surfaceComputePresentInterval(500, 21)).toBe(500);
    expect(surfaceComputePresentInterval(500, 0)).toBe(500);
  });

  it("stretches to four times a present the base cannot afford", () => {
    // The measured lit pane-scale present (~206 ms) against the shipped
    // 500 ms: share = 206/(500+206) ≈ 29%, the defect. At the shipped 0.2
    // share the interval is cost·(1−0.2)/0.2 = 4·cost.
    expect(surfaceComputePresentInterval(500, 206)).toBeCloseTo(824, 10);
  });

  it("never shrinks below the base, whatever the measured cost", () => {
    expect(surfaceComputePresentInterval(1000, 206)).toBe(1000);
    expect(surfaceComputePresentInterval(500, 1_000_000)).toBe(4_000_000);
  });

  it("bounds the completion-to-completion share at the constant", () => {
    // The invariant, not the formula: cost/(interval+cost) ≤ 0.2 for any
    // interval the policy produces over the base.
    const cost = 206;
    const interval = surfaceComputePresentInterval(500, cost);
    expect(cost / (interval + cost)).toBeLessThanOrEqual(0.2);
  });
});

describe("surfaceComputeGroupDispatchMs", () => {
  it("splits a group's fence-free work equally across its dispatches", () => {
    expect(surfaceComputeGroupDispatchMs(120, 4)).toBe(30);
  });

  it("is the identity for a group of one", () => {
    expect(surfaceComputeGroupDispatchMs(120, 1)).toBe(120);
  });

  it("never divides by zero when a group has no priced member", () => {
    expect(surfaceComputeGroupDispatchMs(120, 0)).toBe(120);
  });
});

describe("nextShadeHitCost over a fence group", () => {
  it("fits the group's whole measurement exactly", () => {
    // d dispatches and N hits, one measurement: after the update the
    // model reproduces it. That is the same exact-fit property the
    // single-dispatch form has, which is what keeps nothing double
    // counted in either direction.
    const before = { interceptUs: 90_000, marginalUs: 40 };
    const d = 3;
    const hits = 1500;
    const measuredUs = 500_000;
    const after = nextShadeHitCost(before, hits, measuredUs, d);
    expect(d * after.interceptUs + hits * after.marginalUs).toBeCloseTo(
      measuredUs,
      3,
    );
  });

  it("preserves intercept = PIVOT x marginal at any group size", () => {
    // The ratio invariant the single-dispatch form has, unchanged by the
    // generalization — the weight carries the dispatch count so the
    // algebra cancels exactly as it does at d = 1.
    const marginalUs = 40;
    const on = {
      interceptUs: SURFACE_COMPUTE_SHADE_COST_PIVOT * marginalUs,
      marginalUs,
    };
    for (const d of [1, 2, 8]) {
      const after = nextShadeHitCost(on, 900 * d, 4_000_000, d);
      expect(after.interceptUs / after.marginalUs).toBeCloseTo(
        SURFACE_COMPUTE_SHADE_COST_PIVOT,
        6,
      );
    }
  });

  it("is the same answer as folding each member at the equal share, at equal widths", () => {
    // The identity surfaceComputeGroupDispatchMs's own comment names: a
    // uniform group read jointly and read member by member agree by
    // algebra, so the two attributions cannot disagree where they overlap.
    const before = { interceptUs: 90_000, marginalUs: 40 };
    const d = 4;
    const n = 700;
    const measuredUs = 800_000;
    const joint = nextShadeHitCost(before, n * d, measuredUs, d);
    let member = before;
    for (let i = 0; i < d; i++) {
      member = nextShadeHitCost(member, n, measuredUs / d);
    }
    expect(joint.interceptUs).toBeCloseTo(member.interceptUs, 6);
    expect(joint.marginalUs).toBeCloseTo(member.marginalUs, 6);
  });

  it("is the original function for a group of one", () => {
    const before = { interceptUs: 90_000, marginalUs: 40 };
    expect(nextShadeHitCost(before, 512, 300_000, 1)).toEqual(
      nextShadeHitCost(before, 512, 300_000),
    );
  });
});

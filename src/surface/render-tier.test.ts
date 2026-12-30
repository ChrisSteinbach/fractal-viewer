import {
  createLearningPreviewGovernor,
  createPreviewGovernor,
  createRenderTierScheduler,
  previewMaxDepth,
  PREVIEW_SCALE_RUNGS,
  PREVIEW_START_SCALE,
  TIER_SETTLE_MS,
} from "./render-tier";

describe("previewMaxDepth", () => {
  it("halves a deep full-quality depth, rounding the odd remainder up", () => {
    expect(previewMaxDepth(127)).toBe(64);
  });

  it("rounds a small odd depth up before halving", () => {
    expect(previewMaxDepth(9)).toBe(5);
  });

  it("halves an even depth exactly", () => {
    expect(previewMaxDepth(14)).toBe(7);
  });

  it("lands exactly on the 4-level floor when halving an 8-level depth", () => {
    expect(previewMaxDepth(8)).toBe(4);
  });

  it("floors a 6-level depth up to the 4-level minimum", () => {
    expect(previewMaxDepth(6)).toBe(4);
  });

  it("floors the shallowest full-quality depth up to the 4-level minimum", () => {
    expect(previewMaxDepth(4)).toBe(4);
  });

  it("reproduces the half-depth anchor exactly at the 0.3 rung", () => {
    // The scale-aware form must agree with the fixed one it generalizes,
    // rung for rung, or the shipped mid-ladder behavior has changed.
    expect(previewMaxDepth(20, PREVIEW_START_SCALE)).toBe(10);
    expect(previewMaxDepth(127, PREVIEW_START_SCALE)).toBe(64);
    expect(previewMaxDepth(9, PREVIEW_START_SCALE)).toBe(5);
  });

  it("traces the system's whole depth at the full-scale rung", () => {
    // At scale 1 the preview resolves the same pixels the settle frame
    // does, so a shallower descent would pop when the settle frame lands.
    expect(previewMaxDepth(20, 1)).toBe(20);
    expect(previewMaxDepth(127, 1)).toBe(127);
  });

  it("traces deeper at a finer rung than at a coarser one", () => {
    expect(previewMaxDepth(20, 0.55)).toBeGreaterThan(
      previewMaxDepth(20, PREVIEW_START_SCALE),
    );
    expect(previewMaxDepth(20, 0.15)).toBeLessThan(
      previewMaxDepth(20, PREVIEW_START_SCALE),
    );
  });

  it("never trades depth back as the ladder climbs, rung by rung", () => {
    // PREVIEW_SCALE_RUNGS is ordered finest first, so depth must fall
    // monotonically along it — a rung that resolved smaller pixels while
    // descending fewer levels would put an unresolved core blob on screen.
    const depths = PREVIEW_SCALE_RUNGS.map((scale) =>
      previewMaxDepth(20, scale),
    );
    expect(depths).toEqual([20, 18, 16, 13, 10, 10, 9, 8, 7]);
  });

  it("keeps the 4-level floor even at the coarsest rung", () => {
    expect(previewMaxDepth(6, 0.07)).toBe(4);
  });
});

describe("createPreviewGovernor", () => {
  it("starts on the shipped fixed preview scale", () => {
    // Mid-ladder by design: an unmeasured device gets exactly the
    // originally shipped behavior, and measurement only moves it from there.
    expect(createPreviewGovernor().scale).toBe(0.3);
  });

  it("ignores the very first trace, which carries shader compile cost", () => {
    const governor = createPreviewGovernor();
    // Catastrophic on paper, but a session's first trace also links the
    // program and allocates the target — panicking here would drop a
    // perfectly capable GPU to the floor on every entry to surface mode.
    expect(governor.sample(400)).toBeNull();
    expect(governor.scale).toBe(0.3);
  });

  it("panics straight to the floor on a TRUNCATED first trace — budget exhaustion is not compile overhead", () => {
    const governor = createPreviewGovernor();
    // A truncated trace means the renderer's wall budget elapsed with rays
    // still unresolved — no warm cache would have absorbed that. Swallowing
    // it as warm-up left a parked entry's second (and last) preview
    // re-running the exact rung the first just proved unholdable, and the
    // pane black until the full settle (measured 45s on Firefox's slower
    // WebGPU where Chrome previews in 0.4s).
    const dropped = governor.sample(2000, { truncated: true });
    expect(dropped).toBe(0.07);
    expect(governor.scale).toBe(0.07);
  });

  it("reports no change for a truncated trace already at the floor, so the caller's re-kick cannot loop", () => {
    const governor = createPreviewGovernor();
    governor.sample(2000, { truncated: true });
    expect(governor.scale).toBe(0.07);
    expect(governor.sample(2000, { truncated: true })).toBeNull();
    expect(governor.scale).toBe(0.07);
  });

  it("does not step on a single slow trace after warm-up", () => {
    const governor = createPreviewGovernor();
    governor.sample(50);
    expect(governor.sample(200)).toBeNull();
    expect(governor.scale).toBe(0.3);
  });

  it("steps down a rung once slow traces sustain the down window", () => {
    const governor = createPreviewGovernor();
    governor.sample(60);
    // 600ms of down-sustain at 60ms a trace = 10 qualifying samples; 12
    // is past that and still inside the hold-off that follows the step,
    // so exactly one rung is given up.
    for (let i = 0; i < 12; i++) governor.sample(60);
    expect(governor.scale).toBe(0.22);
  });

  it("reports the new scale from the sample that tips a step down", () => {
    const governor = createPreviewGovernor();
    governor.sample(60);
    const steps = Array.from({ length: 12 }, () => governor.sample(60)).filter(
      (s) => s !== null,
    );
    expect(steps).toEqual([0.22]);
  });

  it("keeps stepping down while the device stays too slow to hold a rung", () => {
    const governor = createPreviewGovernor();
    governor.sample(60);
    for (let i = 0; i < 60; i++) governor.sample(60);
    expect(governor.scale).toBeLessThan(0.22);
  });

  it("steps up a rung once fast traces sustain the longer up window", () => {
    const governor = createPreviewGovernor();
    governor.sample(5);
    for (let i = 0; i < 200; i++) governor.sample(5);
    expect(governor.scale).toBe(0.4);
  });

  it("climbs to full scale when the device keeps tracing comfortably", () => {
    const governor = createPreviewGovernor();
    governor.sample(3);
    for (let i = 0; i < 2000; i++) governor.sample(3);
    expect(governor.scale).toBe(1);
  });

  it("makes a fast device wait far longer to climb than a slow one waits to drop", () => {
    const slow = createPreviewGovernor();
    slow.sample(40);
    let slowSamples = 0;
    while (slow.scale === 0.3) {
      slow.sample(40);
      slowSamples++;
    }

    const fast = createPreviewGovernor();
    fast.sample(5);
    let fastSamples = 0;
    while (fast.scale === 0.3) {
      fast.sample(5);
      fastSamples++;
    }

    expect(fastSamples).toBeGreaterThan(slowSamples * 4);
  });

  it("never moves while trace cost sits in the dead band between the thresholds", () => {
    const governor = createPreviewGovernor();
    // 20ms is comfortably under the 33ms budget but nowhere near the
    // margin a step up needs — the band that stops the ladder flapping
    // between two rungs when cost hovers near a single threshold.
    governor.sample(20);
    for (let i = 0; i < 1000; i++) {
      expect(governor.sample(20)).toBeNull();
    }
    expect(governor.scale).toBe(0.3);
  });

  it("does not step up for a device that only just beats the frame budget", () => {
    const governor = createPreviewGovernor();
    governor.sample(32);
    for (let i = 0; i < 1000; i++) governor.sample(32);
    expect(governor.scale).toBe(0.3);
  });

  it("drops straight to the floor rung on one catastrophic trace", () => {
    const governor = createPreviewGovernor();
    governor.sample(10);
    expect(governor.sample(300)).toBe(0.07);
    expect(governor.scale).toBe(0.07);
  });

  it("panics from the top of the ladder without walking down it", () => {
    const governor = createPreviewGovernor();
    governor.sample(3);
    for (let i = 0; i < 2000; i++) governor.sample(3);
    expect(governor.scale).toBe(1);

    // A close-up that suddenly costs a quarter second is the last warning
    // before the GPU watchdog, not a data point to average.
    expect(governor.sample(300)).toBe(0.07);
  });

  it("panics even while the hold-off from a previous step is still running", () => {
    const governor = createPreviewGovernor();
    governor.sample(60);
    for (let i = 0; i < 12; i++) governor.sample(60);
    expect(governor.scale).toBe(0.22);
    expect(governor.sample(400)).toBe(0.07);
  });

  it("ignores a nonsensical measurement entirely", () => {
    const governor = createPreviewGovernor();
    governor.sample(20);
    expect(governor.sample(Number.NaN)).toBeNull();
    expect(governor.sample(-5)).toBeNull();
    expect(governor.scale).toBe(0.3);
  });

  it("reset() returns to the starting rung and forgets the measurements", () => {
    const governor = createPreviewGovernor();
    governor.sample(10);
    governor.sample(300);
    expect(governor.scale).toBe(0.07);

    governor.reset();
    expect(governor.scale).toBe(PREVIEW_START_SCALE);
    // Warm-up applies again: the first trace on the new system cannot step.
    expect(governor.sample(400)).toBeNull();
    expect(governor.scale).toBe(PREVIEW_START_SCALE);
  });

  it("reset(costWeight) enters at the rung whose area discount covers the weight", () => {
    const governor = createPreviewGovernor();
    // 0.22's area discount vs 0.3 is (0.22/0.3)^2 ~ 0.54 — enough for a
    // system 1.8x the anchor cost, not for 2x.
    governor.reset(1.8);
    expect(governor.scale).toBe(0.22);
    governor.reset(2);
    expect(governor.scale).toBe(0.15);
  });

  it("reset(costWeight) saturates at the floor for fold-frontier weights", () => {
    const governor = createPreviewGovernor();
    // A mandelbox pair's static weight is ~243x (81 branches x 12/4 wide
    // frontier) — far past what any scale rung can buy back. The ladder
    // starts at the floor; depth clamp, march budget and strip pacing
    // carry the rest.
    governor.reset(243);
    expect(governor.scale).toBe(0.07);
  });

  it("reset(1) and reset() keep the shipped anchor entry bit for bit", () => {
    const governor = createPreviewGovernor();
    governor.reset(1);
    expect(governor.scale).toBe(PREVIEW_START_SCALE);
    governor.reset();
    expect(governor.scale).toBe(PREVIEW_START_SCALE);
  });

  it("a weighted entry can still climb once traces measure fast", () => {
    const governor = createPreviewGovernor();
    governor.reset(243);
    expect(governor.scale).toBe(0.07);
    governor.sample(5);
    // 2500ms of up-sustain at 16ms minimum accrual per fast trace.
    for (let i = 0; i < 200 && governor.scale === 0.07; i++) {
      governor.sample(5);
    }
    expect(governor.scale).toBe(0.1);
  });
});

describe("createRenderTierScheduler", () => {
  it("returns preview for an invalidated frame", () => {
    const tier = createRenderTierScheduler();
    expect(tier.frame(1000, true)).toBe("preview");
  });

  it("keeps returning preview across consecutive invalidated frames", () => {
    const tier = createRenderTierScheduler();
    expect(tier.frame(1000, true)).toBe("preview");
    expect(tier.frame(1016, true)).toBe("preview");
    expect(tier.frame(1032, true)).toBe("preview");
  });

  it("returns null for a quiet frame before the settle delay elapses", () => {
    const tier = createRenderTierScheduler();
    tier.frame(1000, true);
    expect(tier.frame(1000 + TIER_SETTLE_MS - 1, false)).toBeNull();
  });

  it("fires exactly one full once quiet for the full settle delay, then null on later quiet frames", () => {
    const tier = createRenderTierScheduler();
    tier.frame(1000, true);
    expect(tier.frame(1000 + TIER_SETTLE_MS, false)).toBe("full");
    expect(tier.frame(1000 + 2 * TIER_SETTLE_MS, false)).toBeNull();
  });

  it("fires full for a quiet frame landing exactly on the settle deadline", () => {
    const tier = createRenderTierScheduler();
    tier.frame(1000, true);
    // >= comparison: the deadline itself must already tip, not just the
    // moment after it.
    expect(tier.frame(1000 + TIER_SETTLE_MS, false)).toBe("full");
  });

  it("restarts the settle timer from the latest invalidation seen during the pending window", () => {
    const tier = createRenderTierScheduler();
    tier.frame(1000, true);
    expect(tier.frame(1100, false)).toBeNull();
    expect(tier.frame(1150, true)).toBe("preview");
    expect(tier.frame(1150 + TIER_SETTLE_MS - 1, false)).toBeNull();
    expect(tier.frame(1150 + TIER_SETTLE_MS, false)).toBe("full");
  });

  it("starts a fresh preview-then-full cycle after a settle has already fired", () => {
    const tier = createRenderTierScheduler();
    tier.frame(1000, true);
    expect(tier.frame(1000 + TIER_SETTLE_MS, false)).toBe("full");

    expect(tier.frame(2000, true)).toBe("preview");
    expect(tier.frame(2000 + TIER_SETTLE_MS, false)).toBe("full");
  });

  it("returns null on quiet frames when no invalidation has ever been seen", () => {
    const tier = createRenderTierScheduler();
    expect(tier.frame(1000, false)).toBeNull();
    // Even past where a settle deadline would have landed, there is no
    // invalidation timestamp to measure it from.
    expect(tier.frame(1000 + TIER_SETTLE_MS, false)).toBeNull();
  });

  it("reset() cancels a pending settle", () => {
    const tier = createRenderTierScheduler();
    tier.frame(1000, true);
    tier.reset();
    expect(tier.frame(1000 + TIER_SETTLE_MS, false)).toBeNull();
  });
});

describe("createLearningPreviewGovernor", () => {
  /** Repeatable noise between 0.9 and 1.1. */
  const noise = (seed = 7): (() => number) => {
    let s = seed;
    return () => 0.9 + 0.2 * ((s = (s * 16807) % 2147483647) / 2147483647);
  };
  /** The scales of `count` pictures, each of which takes `cost(area, i)` ms. */
  const run = (
    cost: (area: number, i: number) => number,
    count = 400,
    governor = createLearningPreviewGovernor(),
    seed?: number,
  ): number[] => {
    const shake = noise(seed);
    return Array.from({ length: count }, (_, i) => {
      const { scale } = governor;
      governor.sample(cost(scale * scale, i) * shake());
      return scale;
    });
  };
  const last = (scales: number[]): number => scales.at(-1)!;
  /** Whether nearly all of the second half has the last picture's scale: now
   * and then it tries a finer one again. */
  const settled = (scales: number[]): boolean => {
    const later = scales.slice(scales.length / 2);
    const same = later.filter((scale) => scale === last(scales)).length;
    return same > 0.9 * later.length;
  };

  it("starts on the shipped preview scale", () => {
    expect(createLearningPreviewGovernor().scale).toBe(PREVIEW_START_SCALE);
  });

  it("keeps its pictures sharp where small ones are no quicker", () => {
    // What a 4D sponge takes: the slowest ray, at any size. A noisy moment
    // may send it down now and then.
    const later = Array.from({ length: 40 }, (_, i) =>
      run((area) => 85 + 60 * area, 400, undefined, 1000 + 7 * i).slice(100),
    ).flat();
    const mean = later.reduce((sum, scale) => sum + scale, 0) / later.length;
    expect(mean).toBeGreaterThan(0.6);
    const coarse = later.filter((scale) => scale < 0.4);
    expect(coarse.length).toBeLessThan(0.1 * later.length);
  });

  it("does not take a quick start for what a coarse picture saves", () => {
    // Quick pictures first, then slow ones, at any size: the change may come
    // just as another size is tried.
    for (let quick = 3; quick <= 20; quick++) {
      const governor = createLearningPreviewGovernor();
      const scales = Array.from({ length: 75 }, (_, i) => {
        const { scale } = governor;
        governor.sample(i < quick ? 24 : 39);
        return scale;
      });
      expect(last(scales), `quick for ${quick} pictures`).toBe(1);
    }
  });

  it("stays sharp whatever the machine's moods where size buys nothing", () => {
    // Quick spells and slow ones of 4 to 20 pictures, in 60 short drags.
    const ends = Array.from({ length: 60 }, (_, drag) => {
      const random = noise(1000 + 77 * drag);
      let slow = drag % 2 === 0;
      let left = 0;
      const ms = (area: number): number => {
        if (left-- <= 0) {
          slow = !slow;
          left = 4 + 80 * (random() - 0.9);
        }
        return (slow ? 40 : 23) + 3 * area;
      };
      return last(run(ms, 75, undefined, 500 + drag));
    });
    expect(ends.filter((scale) => scale >= 0.75).length).toBeGreaterThan(56);
  });

  it("tries a finer size first unless its pictures are really slow", () => {
    // A turn of a 4D shape: a copy, and a wait that no size shortens.
    const governor = createLearningPreviewGovernor();
    const scales = Array.from({ length: 45 }, () => {
      const { scale } = governor;
      governor.sample(20 + 17 + 3 * scale * scale, { fixedMs: 20 });
      return scale;
    });
    expect(Math.min(...scales)).toBe(PREVIEW_START_SCALE);
    expect(last(scales)).toBe(1);
  });

  it("finds out what size buys before it gives up most of the pixels", () => {
    // A view so slow that its first pictures alone would call for the
    // smallest there are, which are hardly quicker.
    const scales = run((area) => 250 + 800 * area, 40);
    expect(Math.min(...scales)).toBe(0.15);
    expect(scales.filter((scale) => scale === 0.15)).toHaveLength(1);
  });

  it("stops where the pixels begin to count", () => {
    // 115 ms at 0.55 and 214 at the next size.
    const scales = run((area) => Math.max(100, 380 * area));
    expect(last(scales)).toBe(0.55);
    expect(settled(scales)).toBe(true);
  });

  it("takes the size that fits where time follows the pixels", () => {
    for (const [perPicture, scale] of [
      [20, 1],
      [80, 0.75],
      [280, 0.4],
      [600, 0.22],
      [20_000, 0.07],
    ]) {
      const scales = run((area) => perPicture * area);
      expect(last(scales)).toBe(scale);
      expect(settled(scales)).toBe(true);
    }
  });

  it("leaves a size at once that it only tried and found too slow", () => {
    const scales = run((area) => 5 + 100 * area, 60);
    const tried = scales.slice(scales.indexOf(0.75));
    expect(tried.findIndex((scale) => scale !== 0.75)).toBeLessThan(8);
    expect(last(scales)).toBe(0.55);
  });

  it("does not go so coarse that little is left to see, just to save time", () => {
    // 41 ms at 0.1, and 67 at the next size.
    const scales = run((area) => 3000 * area);
    expect(last(scales)).toBe(0.15);
    expect(settled(scales)).toBe(true);
  });

  it("comes down within three pictures on a very slow device", () => {
    expect(run((area) => 20_000 * area, 4).at(-1)).toBe(0.07);
  });

  it("goes back up at once when coming down has not helped there", () => {
    const governor = createLearningPreviewGovernor();
    const scales = Array.from({ length: 5 }, () => {
      const { scale } = governor;
      governor.sample(2000);
      return scale;
    });
    expect(scales).toEqual([0.3, 0.3, 0.15, 0.3, 0.4]);
  });

  it("follows a view whose pictures become slow, and quick again", () => {
    const governor = createLearningPreviewGovernor();
    const light = (area: number): number => 5 + 20 * area;
    const heavy = (area: number): number => 5 + 400 * area;
    expect(last(run(light, 300, governor))).toBe(1);
    const down = run(heavy, 300, governor);
    expect(last(down)).toBeLessThanOrEqual(0.3);
    expect(settled(down)).toBe(true);
    expect(last(run(light, 300, governor))).toBe(1);
  });

  it("does not hold one bad moment against a size forever", () => {
    // Anything else on the graphics card, just while this size is tried.
    const governor = createLearningPreviewGovernor();
    let tried = 0;
    const scales = Array.from({ length: 800 }, () => {
      const { scale } = governor;
      const busy = scale === 0.4 && tried++ < 12;
      governor.sample((busy ? 80 : 5) + 40 * scale * scale);
      return scale;
    });
    expect(scales.slice(0, 40)).toContain(0.4);
    expect(scales[40]).toBe(0.3);
    expect(last(scales)).toBeGreaterThan(0.4);
  });

  it("leaves a coarse size that slow first pictures sent it to", () => {
    // The first pictures of a costly scene, before the rays' jobs have found
    // their size, take several times as long as the later ones.
    const scales = run((area, i) => (i < 2 ? 900 : 45 + 250 * area), 60);
    expect(scales.slice(0, 5)).toContain(0.15);
    expect(last(scales)).toBeGreaterThanOrEqual(0.22);
  });

  it("looks at a second size when it knows only the coarsest", () => {
    // Another cost from one picture to the next: what it knew is void.
    const governor = createLearningPreviewGovernor();
    run((area) => 20_000 * area, 30, governor);
    expect(governor.scale).toBe(0.07);
    const scales = run((area) => 60 + 10 * area, 100, governor);
    expect(last(scales)).toBeGreaterThanOrEqual(0.3);
  });

  it("counts work that is the same at any size apart", () => {
    // Making a copy, once in a while: no reason for a coarser picture.
    const governor = createLearningPreviewGovernor();
    const scales = Array.from({ length: 200 }, (_, i) => {
      const { scale } = governor;
      const fixedMs = i % 9 === 0 ? 300 : 2;
      governor.sample(fixedMs + 5 + 25 * scale * scale, { fixedMs });
      return scale;
    });
    expect(Math.min(...scales)).toBe(0.3);
    expect(last(scales)).toBe(1);
  });

  it("does not take slow first pictures for what a coarse size takes", () => {
    // Much like a room that was measured: slow first pictures, then 43 ms at
    // 0.4, 48 at 0.55 and 64 at 0.75, where it used to stay.
    const governor = createLearningPreviewGovernor();
    const scales = Array.from({ length: 60 }, (_, i) => {
      const { scale } = governor;
      governor.sample(i < 4 ? 80 : 40 + 65 * scale ** 4 + 4 * scale);
      return scale;
    });
    expect(scales).toContain(0.75);
    expect(last(scales)).toBe(0.55);
  });

  it("allows as long for a picture in all, whatever part of it is fixed", () => {
    // 48 ms at 0.55, which is quick enough, and 69 at the next size.
    const governor = createLearningPreviewGovernor();
    const scales = Array.from({ length: 100 }, () => {
      const { scale } = governor;
      governor.sample(20 + 4 + 80 * scale * scale, { fixedMs: 20 });
      return scale;
    });
    expect(scales).toContain(0.75);
    expect(Math.min(...scales.slice(scales.indexOf(0.55)))).toBe(0.55);
    expect(last(scales)).toBe(0.55);
  });

  it("forgets everything on reset", () => {
    const governor = createLearningPreviewGovernor();
    run((area) => 4000 * area, 100, governor);
    governor.reset();
    expect(governor.scale).toBe(PREVIEW_START_SCALE);
    expect(last(run((area) => 20 * area, 300, governor))).toBe(1);
  });
});

import type {
  FlameWorkerEvent,
  SharedFrameBuffers,
} from "./flame-worker-protocol";
import {
  harness,
  startCommand,
  progressEvents,
  fakeClock,
  defaultFourD,
  drainAsync,
  backendEvents,
  flushMicrotasks,
  stepScheduler,
} from "./flame-worker-core.fixture";
import { accumulateFlame } from "./flame";
import { tonemapFlame, DEFAULT_GAMMA_THRESHOLD } from "./flame-tonemap";
import {
  viewFlameHistogram,
  createFlameHistogram,
  type FlameHistogram,
} from "./flame-histogram";
import {
  type FlameAccumBackend,
  FlameGpuAdaptiveAbortError,
} from "./flame-accum-backend";
import { FlameWorkerSession } from "./flame-worker-core";
import { adaptiveDownsampleFlame } from "./flame-adaptive";

function sharedFrameEvents(
  events: FlameWorkerEvent[],
): Extract<FlameWorkerEvent, { type: "sharedFrame" }>[] {
  return events.filter((e) => e.type === "sharedFrame");
}

/** Two real SAB-backed frame slots, exactly as flame-session.ts allocates them (Node
 * exposes SharedArrayBuffer unconditionally — no isolation needed here). */
function makeSharedFrames(
  width: number,
  height: number,
): [SharedFrameBuffers, SharedFrameBuffers] {
  const bytes = Float64Array.BYTES_PER_ELEMENT;
  const frame = (): SharedFrameBuffers => ({
    hits: new Float64Array(new SharedArrayBuffer(width * height * bytes)),
    sumRGB: new Float64Array(new SharedArrayBuffer(width * height * 3 * bytes)),
  });
  return [frame(), frame()];
}

function estimatingEvents(
  events: FlameWorkerEvent[],
): Extract<FlameWorkerEvent, { type: "estimating" }>[] {
  return events.filter((e) => e.type === "estimating");
}

function estimateProgressEvents(
  events: FlameWorkerEvent[],
): Extract<FlameWorkerEvent, { type: "estimateProgress" }>[] {
  return events.filter((e) => e.type === "estimateProgress");
}

// ---------------------------------------------------------------------------
// Adaptive density-estimation blur: fixed-radius previews, adaptive
// only on the finished frame.
// ---------------------------------------------------------------------------

describe("FlameWorkerSession adaptive density-estimation blur", () => {
  it("ignores estimator params for a progressive (not-yet-finished) preview", () => {
    // Two sessions, identical in every way except wildly different estimator
    // params, each stepped through only its FIRST (not final) chunk: since
    // the progressive-preview path never reads estimatorParams at all (see
    // runChunk's `due` branch), the two images must be byte-identical.
    const a = harness({ initialChunkSize: 10 });
    a.session.handle(
      startCommand({
        seed: 7,
        iterationsBudget: 40,
        estimatorRadius: 1,
        estimatorMinimumRadius: 0,
        estimatorCurve: 1,
      }),
    );
    a.scheduler.step();

    const b = harness({ initialChunkSize: 10 });
    b.session.handle(
      startCommand({
        seed: 7,
        iterationsBudget: 40,
        estimatorRadius: 15,
        estimatorMinimumRadius: 15,
        estimatorCurve: 3,
      }),
    );
    b.scheduler.step();

    const imgA = progressEvents(a.events)[0].image;
    const imgB = progressEvents(b.events)[0].image;
    expect(imgA).toHaveLength(imgB.length);
    expect(Array.from(imgA)).toEqual(Array.from(imgB));
  });

  it("applies estimator params to the finished frame", () => {
    // Same seed and budget, run to completion, differing only in estimator
    // params — a narrow-everywhere run (radius pinned to 1 throughout) must
    // render differently from a wide-and-curved one once the adaptive pass
    // has actually run.
    const a = harness();
    a.session.handle(
      startCommand({
        seed: 7,
        iterationsBudget: 500,
        estimatorRadius: 1,
        estimatorMinimumRadius: 1,
        estimatorCurve: 1,
      }),
    );
    a.scheduler.drain();

    const b = harness();
    b.session.handle(
      startCommand({
        seed: 7,
        iterationsBudget: 500,
        estimatorRadius: 8,
        estimatorMinimumRadius: 0,
        estimatorCurve: 0.3,
      }),
    );
    b.scheduler.drain();

    const imgA = progressEvents(a.events).at(-1)!.image;
    const imgB = progressEvents(b.events).at(-1)!.image;
    expect(Array.from(imgA)).not.toEqual(Array.from(imgB));
  });
});

// ---------------------------------------------------------------------------
// Busy indicator for the adaptive pass: an "estimating" event
// queued right before the synchronous adaptive downsample, so the main
// thread can show a busy label while the worker is still crunching it.
// ---------------------------------------------------------------------------

describe("FlameWorkerSession estimating event", () => {
  it("emits an estimating event before the finished frame's progress event", () => {
    const { session, events, scheduler } = harness();
    session.handle(startCommand({ iterationsBudget: 500 }));
    scheduler.drain();

    const estimatingIndex = events.findIndex((e) => e.type === "estimating");
    const progressIndex = events.findIndex((e) => e.type === "progress");
    expect(estimatingIndex).toBeGreaterThanOrEqual(0);
    expect(progressIndex).toBeGreaterThan(estimatingIndex);
  });

  it("does not emit an estimating event for a progressive (not-yet-finished) redisplay", () => {
    // Same setup as the chunking suite's "redisplays more than just the
    // first and last chunk" test (clock crosses the throttle interval every
    // chunk, so several progressive redisplays happen before the budget is
    // met) but stopped short of the budget: since the adaptive pass only
    // ever runs on the finished frame, none of these progressive redisplays
    // should have emitted "estimating".
    const { session, events, scheduler } = harness({
      initialChunkSize: 10,
      now: fakeClock(200), // > FLAME_REDISPLAY_INTERVAL_MS (150) between every chunk.
    });
    session.handle(startCommand({ iterationsBudget: 250_000 }));
    scheduler.step();
    scheduler.step();
    scheduler.step(); // several due redisplays, still short of the budget.

    expect(progressEvents(events).length).toBeGreaterThan(1);
    expect(progressEvents(events).at(-1)!.iterationsDone).toBeLessThan(250_000);
    expect(estimatingEvents(events)).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// Determinate progress for the banded adaptive pass: the pulse event is
// followed by estimateProgress events in the pass's own work units,
// monotonic within a pass and ending exactly at its total, with the frame
// event after them. Overridden estimateBandWork forces multi-band passes on
// tiny fixtures; the default band work means every fixture here would finish
// in the inline first band (which is itself pinned below as the quick-pass
// behavior).
// ---------------------------------------------------------------------------

describe("FlameWorkerSession estimate progress", () => {
  it("reports monotonic work ending at the total, between the pulse and the frame", () => {
    const { session, events, scheduler } = harness({
      estimateBandWork: 1, // one cell per band.
      now: fakeClock(200), // every band is outside the throttle window.
    });
    session.handle(startCommand({ iterationsBudget: 50 }));
    scheduler.drain();

    expect(estimatingEvents(events)).toHaveLength(1);
    const progress = estimateProgressEvents(events);
    expect(progress.length).toBeGreaterThan(1);
    const total = progress[0].total;
    expect(total).toBeGreaterThan(0);

    let previous = 0;
    for (const event of progress) {
      expect(event.total).toBe(total);
      expect(event.done).toBeGreaterThan(previous);
      expect(event.done).toBeLessThanOrEqual(total);
      previous = event.done;
    }
    expect(progress.at(-1)!.done).toBe(total);

    const pulseIndex = events.findIndex((e) => e.type === "estimating");
    const firstEstimateIndex = events.findIndex(
      (e) => e.type === "estimateProgress",
    );
    const frameIndex = events.findIndex((e) => e.type === "progress");
    expect(pulseIndex).toBeLessThan(firstEstimateIndex);
    expect(firstEstimateIndex).toBeLessThan(frameIndex);
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(50);
  });

  it("throttles intermediate events to the redisplay interval and still ends at the total", () => {
    const { session, events, scheduler } = harness({ estimateBandWork: 1 });
    session.handle(startCommand({ iterationsBudget: 50 }));
    scheduler.drain();

    // The clock never advances: the inline first band reports (no prior
    // stamp), every scheduled band falls inside the window, and completion
    // closes the sequence with exactly one more event.
    const progress = estimateProgressEvents(events);
    expect(progress).toHaveLength(2);
    expect(progress[0].total).toBe(progress[1].total);
    expect(progress[0].done).toBeLessThan(progress[0].total);
    expect(progress[1].done).toBe(progress[1].total);
  });

  it("emits no estimateProgress at all when the pass finishes in its inline first band", () => {
    const { session, events, scheduler } = harness(); // default band work: this fixture is one band.
    session.handle(startCommand({ iterationsBudget: 50 }));
    scheduler.drain();

    expect(estimateProgressEvents(events)).toHaveLength(0);
    const last2 = events.slice(-2);
    expect(last2[0]).toEqual({ type: "estimating" });
    expect(last2[1].type).toBe("progress");
  });

  it("reports the same determinate progress for a 4D session", () => {
    // The histogram and the estimate are dimension-agnostic; the session
    // path must not special-case either half.
    const { session, events, scheduler } = harness({
      estimateBandWork: 1,
      now: fakeClock(200),
    });
    session.handle(
      startCommand({ fourD: defaultFourD(), iterationsBudget: 50 }),
    );
    scheduler.drain();

    const progress = estimateProgressEvents(events);
    expect(progress.length).toBeGreaterThan(1);
    expect(progress.at(-1)!.done).toBe(progress.at(-1)!.total);
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(50);
  });

  it("a restart mid-pass leaves no stale estimate progress or frame", () => {
    const { session, events, scheduler } = harness({
      estimateBandWork: 1,
      now: fakeClock(200),
    });
    session.handle(startCommand({ iterationsBudget: 50 }));
    scheduler.step(); // whole render + the inline first band of its estimate.
    const staleTotal = estimateProgressEvents(events).at(-1)!.total;
    expect(estimateProgressEvents(events).length).toBeGreaterThan(0);
    expect(estimateProgressEvents(events).at(-1)!.done).toBeLessThan(
      staleTotal,
    );

    const restartAt = events.length;
    session.handle(startCommand({ iterationsBudget: 50, width: 9, height: 9 }));
    scheduler.drain();

    const afterRestart = events.slice(restartAt);
    // No event from the superseded pass can survive: its queued bands abort
    // on the generation check, and only the new (9x9, different total) pass
    // reports.
    expect(
      afterRestart.some(
        (e) => e.type === "estimateProgress" && e.total === staleTotal,
      ),
    ).toBe(false);
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(50);
  });

  it("a live estimator edit mid-pass supersedes the running pass and completes a fresh one", () => {
    const { session, events, scheduler } = harness({
      estimateBandWork: 1,
      now: fakeClock(200),
    });
    session.handle(startCommand({ iterationsBudget: 50, estimatorRadius: 4 }));
    for (let i = 0; i < 10; i++) scheduler.step(); // render + several estimate bands.
    const before = estimateProgressEvents(events).at(-1)!;
    expect(before.done).toBeLessThan(before.total);

    session.handle({ type: "setEstimatorRadius", estimatorRadius: 9 });
    scheduler.drain();

    // The superseded pass stops where it was; exactly one fresh pass starts
    // (its own pulse), restarts its sequence from the beginning, and ends at
    // its own total.
    expect(estimatingEvents(events)).toHaveLength(2);
    const series = estimateProgressEvents(events).map((e) => e.done);
    let resets = 0;
    for (let i = 1; i < series.length; i++) {
      if (series[i] < series[i - 1]) resets++;
    }
    expect(resets).toBe(1);
    const last = estimateProgressEvents(events).at(-1)!;
    expect(last.done).toBe(last.total);
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(50);
  });
});

// ---------------------------------------------------------------------------
// Live estimator params: mirrors "live tone-map params" above, but
// a change re-runs the adaptive downsample itself (not just a re-tonemap of
// the existing displayHistogram), since estimatorParams feed that pass, not
// tonemapFlame. A live change defers that re-estimate through the scheduler
// instead of running it inline, so a burst of these commands from a slider
// drag coalesces into a single adaptive pass rather than one per command
// — see setEstimatorParam's doc.
// ---------------------------------------------------------------------------

describe("FlameWorkerSession live estimator params", () => {
  it("does not force an extra redisplay while still accumulating — the next naturally-due one picks it up", () => {
    const { session, events, scheduler } = harness({ initialChunkSize: 10 });
    session.handle(startCommand({ iterationsBudget: 40 }));
    scheduler.step(); // first chunk: due (lastDownsampleAt was undefined) -> 1 progress event so far.
    expect(progressEvents(events)).toHaveLength(1);

    session.handle({ type: "setEstimatorRadius", estimatorRadius: 10 });
    // A zero-step clock means no chunk before the last is "due" again, so
    // the live param change alone must not have emitted anything extra.
    expect(progressEvents(events)).toHaveLength(1);

    scheduler.drain();
    // The final chunk is always due (finished) — that's the next progress,
    // and it runs the adaptive pass with the just-set radius.
    expect(progressEvents(events)).toHaveLength(2);
    const last = progressEvents(events).at(-1)!;
    expect(last.iterationsDone).toBe(40);
  });

  it("defers the re-estimate to the next scheduler tick when a param changes after accumulation is done", () => {
    const { session, events, scheduler } = harness();
    session.handle(startCommand({ iterationsBudget: 50 }));
    scheduler.drain();
    const doneCount = progressEvents(events).length;
    expect(doneCount).toBeGreaterThan(0); // budget (50) < initial chunk size -> finished already.

    session.handle({ type: "setEstimatorRadius", estimatorRadius: 10 });
    // Deferred through the scheduler, not run inline — handle()
    // itself must not have produced anything synchronously.
    expect(progressEvents(events)).toHaveLength(doneCount);

    scheduler.drain();
    expect(progressEvents(events)).toHaveLength(doneCount + 1);
  });

  it("coalesces a burst of estimator commands into a single adaptive pass", () => {
    const { session, events, scheduler } = harness();
    session.handle(startCommand({ iterationsBudget: 50 }));
    scheduler.drain();
    const doneProgress = progressEvents(events).length;
    const doneEstimating = estimatingEvents(events).length;

    // All three commands fire before anything is drained — exactly what a
    // fast slider drag looks like from the worker's side.
    session.handle({ type: "setEstimatorRadius", estimatorRadius: 8 });
    session.handle({
      type: "setEstimatorMinimumRadius",
      estimatorMinimumRadius: 0,
    });
    session.handle({ type: "setEstimatorCurve", estimatorCurve: 0.3 });
    scheduler.drain();

    // One coalesced pass, not three — a fixed cost regardless of burst size.
    expect(estimatingEvents(events)).toHaveLength(doneEstimating + 1);
    expect(progressEvents(events)).toHaveLength(doneProgress + 1);
  });

  it("the coalesced pass uses the newest value of every param, not just whichever command triggered it", () => {
    // Mirrors "applies estimator params to the finished frame" above: same
    // seed and budget, differing only in HOW the final estimator params are
    // reached — a burst of live commands (session A) vs. starting with them
    // already in place (session B). If the coalesced pass reads the newest
    // value of every field (not just the field named by whichever command
    // happened to trigger the deferred pass), the two must render
    // byte-identical.
    const a = harness();
    a.session.handle(
      startCommand({
        seed: 3,
        iterationsBudget: 500,
        estimatorRadius: 1,
        estimatorMinimumRadius: 1,
        estimatorCurve: 1,
      }),
    );
    a.scheduler.drain();
    a.session.handle({ type: "setEstimatorRadius", estimatorRadius: 8 });
    a.session.handle({
      type: "setEstimatorMinimumRadius",
      estimatorMinimumRadius: 0,
    });
    a.session.handle({ type: "setEstimatorCurve", estimatorCurve: 0.3 });
    a.scheduler.drain();
    const imgA = Array.from(progressEvents(a.events).at(-1)!.image);

    const b = harness();
    b.session.handle(
      startCommand({
        seed: 3,
        iterationsBudget: 500,
        estimatorRadius: 8,
        estimatorMinimumRadius: 0,
        estimatorCurve: 0.3,
      }),
    );
    b.scheduler.drain();
    const imgB = Array.from(progressEvents(b.events).at(-1)!.image);

    expect(imgA).toEqual(imgB);
  });

  it("emits an estimating event immediately before the resulting progress event when a param changes after accumulation is done", () => {
    const { session, events, scheduler } = harness();
    session.handle(startCommand({ iterationsBudget: 50 }));
    scheduler.drain();

    session.handle({ type: "setEstimatorRadius", estimatorRadius: 10 });
    scheduler.drain(); // runs the deferred re-estimate.

    const last = events.slice(-2);
    expect(last[0]).toEqual({ type: "estimating" });
    expect(last[1].type).toBe("progress");
  });

  it("does not re-accumulate for a live estimator param change once done", () => {
    const calls: number[] = [];
    const countingAccumulate: typeof accumulateFlame = (...args) => {
      calls.push(args[4]); // iterations argument.
      return accumulateFlame(...args);
    };
    const { session, scheduler } = harness({ accumulate: countingAccumulate });
    session.handle(startCommand({ iterationsBudget: 50 }));
    scheduler.drain(); // reach "done" for real before the param change.
    const callsAfterDone = calls.length;

    session.handle({ type: "setEstimatorCurve", estimatorCurve: 2 });
    scheduler.drain(); // runs the deferred re-estimate — still no accumulate call.
    expect(calls).toHaveLength(callsAfterDone); // no new accumulate call.
  });

  it("actually changes the rendered image, not just re-sends the same one (proving the downsample itself re-ran)", () => {
    const { session, events, scheduler } = harness();
    session.handle(
      startCommand({
        seed: 3,
        iterationsBudget: 500,
        estimatorRadius: 1,
        estimatorMinimumRadius: 1,
        estimatorCurve: 1,
      }),
    );
    scheduler.drain();
    const finishedImage = Array.from(progressEvents(events).at(-1)!.image);

    session.handle({ type: "setEstimatorRadius", estimatorRadius: 8 });
    session.handle({
      type: "setEstimatorMinimumRadius",
      estimatorMinimumRadius: 0,
    });
    session.handle({ type: "setEstimatorCurve", estimatorCurve: 0.3 });
    scheduler.drain(); // runs the deferred (coalesced) re-estimate.
    const afterChange = Array.from(progressEvents(events).at(-1)!.image);

    expect(afterChange).not.toEqual(finishedImage);
  });

  it("drops a pending re-estimate when a new render supersedes it", () => {
    const { session, events, scheduler } = harness();
    session.handle(startCommand({ iterationsBudget: 500 }));
    scheduler.drain();
    const doneEstimating = estimatingEvents(events).length;

    session.handle({ type: "setEstimatorRadius", estimatorRadius: 10 }); // defers a re-estimate.
    session.handle(startCommand({ iterationsBudget: 50 })); // a fresh start — bumps generation.
    scheduler.drain();

    // Only the new render's own finished-frame pass ran — the stale
    // deferred task (still carrying the OLD generation) bailed on the
    // `gen !== this.generation` check instead of wastefully re-running.
    expect(estimatingEvents(events)).toHaveLength(doneEstimating + 1);
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(50);
  });

  it("a budget raise racing the deferred re-estimate still yields the resumed render's finished frame", () => {
    const { session, events, scheduler } = harness({ initialChunkSize: 10 });
    session.handle(startCommand({ iterationsBudget: 40 }));
    scheduler.drain();
    const doneEstimating = estimatingEvents(events).length;

    session.handle({ type: "setEstimatorRadius", estimatorRadius: 10 }); // defers a re-estimate.
    // Resumes accumulation WITHOUT bumping generation (see that command's
    // own case comment) — the deferred task above must not mistake this for
    // "still the same finished render" and fire early.
    session.handle({ type: "setIterationsBudget", iterations: 80 });
    scheduler.drain();

    // The deferred task bailed on `this.running` (true again mid-resume)
    // rather than running early and prematurely latching `finalFrameDisplayed`
    // — only the resumed render's OWN finished-frame pass produced a
    // new estimating event, and the render actually reached the raised budget.
    expect(estimatingEvents(events)).toHaveLength(doneEstimating + 1);
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(80);
  });
});

// ---------------------------------------------------------------------------
// Shared-frame transport: `start` carrying SAB-backed slots flips
// the session to downsampling into shared memory and emitting scalars-only
// sharedFrame notifications; the main thread tone-maps the named slot itself.
// ---------------------------------------------------------------------------

describe("FlameWorkerSession shared-frame transport", () => {
  it("emits sharedFrame notifications instead of progress transfers, with the frame in the named slot", () => {
    const frames = makeSharedFrames(8, 8);
    const { session, events, scheduler } = harness();
    session.handle(startCommand({ sharedFrames: frames }));
    scheduler.drain();

    expect(progressEvents(events)).toHaveLength(0); // nothing tone-mapped worker-side.
    const shared = sharedFrameEvents(events);
    expect(shared).toHaveLength(1); // budget (500) < one chunk -> a single, finished frame.
    const frame = shared[0];
    expect(frame.iterationsDone).toBe(500);
    expect(frame.iterationsBudget).toBe(500);
    expect(frame.slot).toBe(0); // the double buffer starts at slot 0.

    // The named slot really holds the downsampled frame, and the event's
    // maxHits is that slot's own peak and its hitMass the slot's exact
    // deposited mass — together the inputs the main thread's tone-map needs
    // (the mass is the curve's normalizer, the max an instrument scalar).
    const slotHits = frames[frame.slot].hits;
    expect(Math.max(...slotHits)).toBeGreaterThan(0);
    expect(frame.maxHits).toBe(Math.max(...slotHits));
    const slotMass = Array.from(slotHits).reduce((a, b) => a + b, 0);
    expect(frame.hitMass).toBeCloseTo(slotMass, 9);
  });

  it("produces the byte-identical image the transfer transport would, for the same seed (oracle)", () => {
    const transfer = harness();
    transfer.session.handle(startCommand({ seed: 42 }));
    transfer.scheduler.drain();
    const transferImage = progressEvents(transfer.events).at(-1)!.image;

    const frames = makeSharedFrames(8, 8);
    const shared = harness();
    shared.session.handle(startCommand({ seed: 42, sharedFrames: frames }));
    shared.scheduler.drain();
    const note = sharedFrameEvents(shared.events).at(-1)!;

    // Reconstruct exactly what flame-session.ts's presentSharedFrame does: a view
    // over the shared buckets plus the notified maxHits and hitMass,
    // tone-mapped with the same (start-command) params the transfer-mode
    // worker used.
    const image = tonemapFlame(
      viewFlameHistogram(
        8,
        8,
        frames[note.slot].hits,
        frames[note.slot].sumRGB,
        note.maxHits,
        note.hitMass,
      ),
      {
        exposure: 1,
        gamma: 1,
        gammaThreshold: DEFAULT_GAMMA_THRESHOLD,
        vibrancy: 1,
      },
    );
    expect(Array.from(image)).toEqual(Array.from(transferImage));
  });

  it("alternates between the two slots across redisplays, never overwriting the slot it just notified", () => {
    // A clock stepping past the redisplay throttle makes every chunk due, so
    // a multi-chunk render produces a run of sharedFrames; consecutive ones
    // must name different slots (the double buffer's whole guarantee: the
    // main thread can still be reading slot N while N+1 is being written).
    const frames = makeSharedFrames(8, 8);
    const { session, events, scheduler } = harness({
      initialChunkSize: 10,
      now: fakeClock(200),
    });
    session.handle(
      startCommand({ iterationsBudget: 250_000, sharedFrames: frames }),
    );
    scheduler.drain();

    const slots = sharedFrameEvents(events).map((e) => e.slot);
    expect(slots.length).toBeGreaterThan(2);
    for (let i = 1; i < slots.length; i++) {
      expect(slots[i]).toBe(1 - slots[i - 1]);
    }
  });

  it("rebuilds an estimator change into the OTHER slot, leaving the previous frame intact", () => {
    const frames = makeSharedFrames(8, 8);
    const { session, events, scheduler } = harness();
    session.handle(
      startCommand({
        seed: 3,
        sharedFrames: frames,
        estimatorRadius: 1,
        estimatorMinimumRadius: 1,
        estimatorCurve: 1,
      }),
    );
    scheduler.drain();
    const first = sharedFrameEvents(events).at(-1)!;
    expect(first.slot).toBe(0);
    const firstSlotSnapshot = Array.from(frames[0].hits);

    // ONE command -> exactly one adaptive rebuild, which must land in the
    // other slot (each command cycles the buffer, so a second one would wrap
    // back around to slot 0 — deliberately not sent here).
    session.handle({ type: "setEstimatorRadius", estimatorRadius: 8 });
    scheduler.drain(); // runs the deferred re-estimate.

    const after = sharedFrameEvents(events).at(-1)!;
    expect(after.slot).toBe(1);
    expect(Array.from(frames[0].hits)).not.toEqual(Array.from(frames[1].hits)); // genuinely different estimates.
    expect(Array.from(frames[0].hits)).toEqual(firstSlotSnapshot); // the previously notified slot was never touched.
  });

  it("re-notifies the same already-built slot when a finished render's budget target changes (label parity)", () => {
    const frames = makeSharedFrames(8, 8);
    const { session, events, scheduler } = harness();
    session.handle(startCommand({ sharedFrames: frames }));
    scheduler.drain();
    const finished = sharedFrameEvents(events).at(-1)!;
    expect(finished.iterationsBudget).toBe(500);

    session.handle({ type: "setIterationsBudget", iterations: 20 });

    const relabeled = sharedFrameEvents(events).at(-1)!;
    expect(relabeled.slot).toBe(finished.slot); // nothing re-downsampled — same frame, fresh scalars.
    expect(relabeled.maxHits).toBe(finished.maxHits);
    expect(relabeled.hitMass).toBe(finished.hitMass);
    expect(relabeled.iterationsDone).toBe(500);
    expect(relabeled.iterationsBudget).toBe(20);
  });
});

// ---------------------------------------------------------------------------
// GPU progressive display downsample: the optional
// FlameAccumBackend.snapshotDisplay seam — a GPU backend's progressive
// (not-yet-finished) due ticks prefer it over a full snapshot(), and the
// finalFrameDisplayed latch that keeps the finished-frame adaptive display
// correct even though those progressive ticks never refresh this.histogram.
// Every fake backend below returns REAL promises, like the "GPU accumulation
// backend" suite above, so these tests drive the session with
// drainAsync/flushMicrotasks rather than the synchronous scheduler.drain().
// ---------------------------------------------------------------------------

describe("FlameWorkerSession GPU progressive display", () => {
  it("takes the snapshotDisplay path (not snapshot) on a not-yet-finished due tick, landing in the expected shared slot; the finished tick still uses the full snapshot + adaptive estimate", async () => {
    const frames = makeSharedFrames(8, 8);
    let snapshotCalls = 0;
    let snapshotDisplayCalls = 0;
    const backend: FlameAccumBackend = {
      kind: "gpu",
      accumulate: async (n) => n,
      snapshot: async () => {
        snapshotCalls++;
        return createFlameHistogram(8, 8);
      },
      snapshotDisplay: async (out) => {
        snapshotDisplayCalls++;
        out.hits.fill(42);
        out.maxHits = 42;
        return out;
      },
      destroy: () => {},
    };
    const createGpuBackend = async (): Promise<FlameAccumBackend> => backend;
    const { session, events, scheduler } = harness({ createGpuBackend });
    // Same 20,000,000-budget/8,000,000-GPU-chunk shape as the "GPU
    // accumulation backend" suite's own equivalent test: three accumulate
    // calls (8M/8M/4M), but only the FIRST (not finished, due — lastDownsampleAt
    // was undefined) and the LAST (finished) chunks are ever "due" under a
    // zero-step clock.
    session.handle(
      startCommand({
        gpuPreference: "auto",
        iterationsBudget: 20_000_000,
        sharedFrames: frames,
      }),
    );
    await drainAsync(scheduler);

    expect(snapshotDisplayCalls).toBe(1); // the one progressive due tick.
    expect(snapshotCalls).toBe(1); // the one finished due tick — never more.

    const shared = sharedFrameEvents(events);
    expect(shared).toHaveLength(2);
    const progressiveEvent = shared[0];
    expect(progressiveEvent.maxHits).toBe(42);
    expect(Array.from(frames[progressiveEvent.slot].hits)).toEqual(
      new Array(64).fill(42),
    ); // the snapshotDisplay mock's own fill really landed in the named slot.

    // The finished frame still runs the (synchronous, unchunked) adaptive
    // density-estimation pass — the "estimating" busy event,
    // queued right before it — even though the progressive tick above never
    // touched that codepath at all (it used snapshotDisplay, not
    // rebuildDisplay).
    expect(estimatingEvents(events)).toHaveLength(1);
    const last2 = events.slice(-2);
    expect(last2[0]).toEqual({ type: "estimating" });
    expect(last2[1].type).toBe("sharedFrame");
  });

  it("restarts on CPU from scratch when the GPU backend's snapshotDisplay rejects on a progressive due tick", async () => {
    let snapshotDisplayCalls = 0;
    const backend: FlameAccumBackend = {
      kind: "gpu",
      accumulate: async () => 10, // always retires exactly 10, regardless of what's requested.
      snapshot: async () => createFlameHistogram(8, 8),
      snapshotDisplay: async () => {
        snapshotDisplayCalls++;
        throw new Error("device lost during display downsample");
      },
      destroy: () => {},
    };
    const createGpuBackend = async (): Promise<FlameAccumBackend> => backend;
    const { session, events, scheduler } = harness({ createGpuBackend });
    session.handle(
      startCommand({ gpuPreference: "auto", iterationsBudget: 40 }),
    );
    await drainAsync(scheduler);

    expect(snapshotDisplayCalls).toBe(2); // the first attempt's due tick + the fresh-device retry's.
    expect(backendEvents(events).map((e) => e.backend)).toEqual([
      "gpu",
      "gpu",
      "cpu",
    ]);
    // Neither GPU attempt's due tick ever reported progress (snapshotDisplay
    // rejected both times, unlike the mirrored snapshot-rejection test,
    // whose accumulate succeeds and reports once before its failing due
    // tick) — so the only progress event at all is the CPU restart's own
    // finish, from scratch.
    expect(progressEvents(events).map((p) => p.iterationsDone)).toEqual([40]);
    expect(events.filter((e) => e.type === "error")).toHaveLength(0); // recovered, not surfaced as a fatal error.
  });

  it("produces the finished adaptive frame via the pending chunk when the budget is lowered below done mid-GPU-render, with FRESH (not stale/missing) data", async () => {
    // Regression test for the stale-histogram hole: a GPU backend's
    // progressive due ticks never refresh this.histogram (they use
    // snapshotDisplay instead), so setIterationsBudget's lowered-mid-render
    // branch must NOT try to redisplay from it itself — it would either
    // no-op (histogram still null) or, worse, silently show a stale frame
    // from a PREVIOUS finish. The pending (already-scheduled) chunk's own
    // budget-met entry bail is what has to fetch a fresh snapshot instead.
    let snapshotCalls = 0;
    let snapshotDisplayCalls = 0;
    const backend: FlameAccumBackend = {
      kind: "gpu",
      accumulate: async () => 10, // always retires exactly 10 -> forces a second (pending) chunk.
      snapshot: async () => {
        snapshotCalls++;
        // Uniform hits alone would tonemap identically regardless of the
        // absolute count (density normalizes by the histogram's own max) —
        // a distinct COLOR (green, via sumRGB) is what actually makes this
        // call's tone-mapped image distinguishable from snapshotDisplay's
        // (red) fill below.
        const hist = createFlameHistogram(8, 8);
        hist.hits.fill(10);
        for (let i = 0; i < hist.sumRGB.length; i += 3) {
          hist.sumRGB[i + 1] = 10; // pure green.
        }
        hist.maxHits = 10;
        return hist;
      },
      snapshotDisplay: async (out) => {
        snapshotDisplayCalls++;
        out.hits.fill(10);
        for (let i = 0; i < out.sumRGB.length; i += 3) {
          out.sumRGB[i] = 10; // pure red — must never leak into the finished frame.
        }
        out.maxHits = 10;
        return out;
      },
      destroy: () => {},
    };
    const createGpuBackend = async (): Promise<FlameAccumBackend> => backend;
    const { session, events, scheduler } = harness({ createGpuBackend });
    session.handle(
      startCommand({ gpuPreference: "auto", iterationsBudget: 40 }),
    );
    scheduler.step(); // chunk 1: 10 done, not finished, due (first chunk) -> snapshotDisplay path.
    await flushMicrotasks();

    expect(snapshotDisplayCalls).toBe(1);
    expect(snapshotCalls).toBe(0); // this.histogram is untouched by the progressive tick.
    expect(progressEvents(events)).toHaveLength(1); // the progressive tick's own send.

    session.handle({ type: "setIterationsBudget", iterations: 5 }); // below iterationsDone(10).
    // GPU (not CPU), so the lowered branch does nothing itself — no new
    // event yet; the already-scheduled chunk 2 is what will finish this.
    expect(progressEvents(events)).toHaveLength(1);
    expect(snapshotCalls).toBe(0);

    scheduler.step(); // the already-scheduled chunk 2 -> the new budget-met entry bail.
    await flushMicrotasks();

    expect(snapshotCalls).toBe(1); // backend.snapshot() called exactly once, by the finish bail.
    const last2 = events.slice(-2);
    expect(last2[0]).toEqual({ type: "estimating" });
    expect(last2[1].type).toBe("progress");
    const finalProgress = progressEvents(events).at(-1)!;
    expect(finalProgress.iterationsDone).toBe(10); // what actually accumulated, unchanged.
    expect(finalProgress.iterationsBudget).toBe(5); // the new (already-met) target.

    // Fresh, not stale/missing: the finished image (from backend.snapshot's
    // green fill) must differ from the progressive tick's own image (from
    // snapshotDisplay's red fill) — proving the finish bail genuinely fetched
    // a NEW snapshot rather than reusing/leaking the progressive one.
    const progressiveImage = Array.from(progressEvents(events)[0].image);
    expect(Array.from(finalProgress.image)).not.toEqual(progressiveImage);
  });

  it("discards a stale in-flight snapshotDisplay when a restart supersedes it, without double-scheduling, and the new accumulation completes normally", async () => {
    const events: FlameWorkerEvent[] = [];
    const scheduler = stepScheduler();
    let scheduleCalls = 0;
    let snapshotDisplayCalls = 0;
    let resolveFirstSnapshotDisplay:
      ((value: FlameHistogram) => void) | undefined;
    const backend: FlameAccumBackend = {
      kind: "gpu",
      accumulate: async (n) => n,
      snapshot: async () => createFlameHistogram(8, 8),
      snapshotDisplay: (out) => {
        snapshotDisplayCalls++;
        if (snapshotDisplayCalls === 1) {
          // Held deliberately — resolved only after the restart below, to
          // prove the stale continuation's eventual result is discarded.
          return new Promise<FlameHistogram>((resolve) => {
            resolveFirstSnapshotDisplay = resolve;
          });
        }
        return Promise.resolve(out);
      },
      destroy: () => {},
    };
    const session = new FlameWorkerSession({
      now: fakeClock(0),
      schedule: (fn) => {
        scheduleCalls++;
        scheduler.schedule(fn);
      },
      emit: (event) => events.push(event),
      createGpuBackend: async () => backend,
    });

    session.handle(
      startCommand({ gpuPreference: "auto", iterationsBudget: 20_000_000 }),
    );
    expect(scheduleCalls).toBe(1); // start's ensureRunning scheduled chunk 1.
    scheduler.step(); // runs chunk 1: backend creation, accumulate (not finished, due) -> the held snapshotDisplay call.
    await flushMicrotasks();
    expect(snapshotDisplayCalls).toBe(1); // confirms we're genuinely stuck mid-snapshotDisplay.

    session.handle({ type: "setSupersample", supersample: 2 }); // supersedes it.
    // The restart's OWN ensureRunning() (inside startAccumulation) no-ops —
    // `running` is still true, since the stale runChunk call above hasn't
    // returned yet — so this must not schedule a second chunk on its own.
    expect(scheduleCalls).toBe(1);

    resolveFirstSnapshotDisplay!(createFlameHistogram(8, 8)); // let the stale chunk's promise settle.
    await flushMicrotasks();
    // The stale continuation noticed it had been superseded and handed the
    // loop off: exactly one NEW chunk scheduled for the new generation.
    expect(scheduleCalls).toBe(2);

    await drainAsync(scheduler);
    // Reaches exactly 20,000,000 via the NEW generation's own accumulation —
    // the discarded stale call never fed anything into it.
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(20_000_000);
  });

  it("produces a fresh finished adaptive frame each time: finish, raise budget, finish again (finalFrameDisplayed resets)", () => {
    const { session, events, scheduler } = harness();
    session.handle(startCommand({ iterationsBudget: 50 }));
    scheduler.drain();
    const estimatingAfterFirstFinish = estimatingEvents(events).length;
    expect(estimatingAfterFirstFinish).toBeGreaterThan(0);
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(50);

    session.handle({ type: "setIterationsBudget", iterations: 120 });
    scheduler.drain();

    // A second "estimating" event proves the adaptive pass genuinely re-ran
    // for this second finish too — not just silently reusing whatever
    // finalFrameDisplayed's latch left over from the first finish.
    expect(estimatingEvents(events).length).toBeGreaterThan(
      estimatingAfterFirstFinish,
    );
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(120);
  });
});

// ---------------------------------------------------------------------------
// GPU adaptive density-estimate pass: the optional
// FlameAccumBackend.adaptiveDisplay seam. The session prefers it whenever
// the backend implements it, reports whole-number band progress on the
// existing estimateProgress cadence, falls back to the CPU job in the SAME
// slot on any non-abort failure, and drops an aborted pass silently.
// ---------------------------------------------------------------------------

describe("FlameWorkerSession GPU adaptive display", () => {
  const ESTIMATOR = {
    estimatorRadius: 4,
    estimatorMinimumRadius: 0,
    estimatorCurve: 0.4,
  };

  /** A snapshot histogram whose CPU adaptive pass carries RED color, so a
   * GPU pass filling GREEN is distinguishable in the final image. */
  function snapshotHistogram(width = 8, height = 8): FlameHistogram {
    const hist = createFlameHistogram(width, height);
    hist.hits.fill(4);
    for (let i = 0; i < hist.sumRGB.length; i += 3) hist.sumRGB[i] = 4;
    hist.maxHits = 4;
    hist.hitMass = 4 * width * height;
    return hist;
  }

  /** Fill the display slot with a uniform GREEN image distinct from the
   * snapshot's red. */
  function fillGreen(out: FlameHistogram): void {
    out.hits.fill(9);
    for (let i = 0; i < out.sumRGB.length; i += 3) out.sumRGB[i + 1] = 9;
    out.maxHits = 9;
    out.hitMass = 9 * out.width * out.height;
  }

  it("prefers the backend's adaptiveDisplay over the CPU job and adopts its frame", async () => {
    let adaptiveCalls = 0;
    const backend: FlameAccumBackend = {
      kind: "gpu",
      accumulate: async (n) => n,
      snapshot: async () => snapshotHistogram(),
      adaptiveDisplay: async (_hist, _params, out, onBand) => {
        adaptiveCalls++;
        // One yield, like the real backend's first fence: a pass that ran
        // entirely inside the starting chunk would see `running` still true
        // (the chunk has not unwound) — the exempt-first-band rule covers
        // only the real inline first band.
        await Promise.resolve();
        expect(onBand?.(30, 100)).toBe(true);
        expect(onBand?.(100, 100)).toBe(true);
        fillGreen(out);
        return out;
      },
      destroy: () => {},
    };
    const createGpuBackend = async (): Promise<FlameAccumBackend> => backend;
    const { session, events, scheduler } = harness({ createGpuBackend });
    session.handle(
      startCommand({ gpuPreference: "auto", iterationsBudget: 50 }),
    );
    await drainAsync(scheduler);

    expect(adaptiveCalls).toBe(1);
    const estimate = estimateProgressEvents(events);
    expect(estimate.length).toBeGreaterThan(0);
    expect(estimate.at(-1)).toEqual({
      type: "estimateProgress",
      done: 100,
      total: 100,
    });
    // The final image is the GPU pass's green, not the snapshot's red — the
    // adaptive-display result was adopted, and the CPU job never ran.
    const image = progressEvents(events).at(-1)!.image;
    expect(image[0]).toBe(0);
    expect(image[1]).toBeGreaterThan(0);
  });

  it("falls back to the CPU job in the same slot when adaptiveDisplay rejects, re-announcing nothing", async () => {
    let adaptiveCalls = 0;
    const backend: FlameAccumBackend = {
      kind: "gpu",
      accumulate: async (n) => n,
      snapshot: async () => snapshotHistogram(),
      adaptiveDisplay: async () => {
        adaptiveCalls++;
        throw new Error("device lost during adaptive display");
      },
      destroy: () => {},
    };
    const createGpuBackend = async (): Promise<FlameAccumBackend> => backend;
    const { session, events, scheduler } = harness({ createGpuBackend });
    session.handle(
      startCommand({ gpuPreference: "auto", iterationsBudget: 50 }),
    );
    await drainAsync(scheduler);

    expect(adaptiveCalls).toBe(1);
    // One pulse for the one pass attempt, even though two engines ran it.
    expect(estimatingEvents(events)).toHaveLength(1);
    expect(events.filter((e) => e.type === "error")).toHaveLength(0);
    // The frame is the ORACLE's own output, pixel for pixel.
    const expected = tonemapFlame(
      adaptiveDownsampleFlame(snapshotHistogram(), 8, 8, ESTIMATOR),
      {
        exposure: 1,
        gamma: 1,
        gammaThreshold: DEFAULT_GAMMA_THRESHOLD,
        vibrancy: 1,
      },
    );
    expect(Array.from(progressEvents(events).at(-1)!.image)).toEqual(
      Array.from(expected),
    );
  });

  it("reports the aborted pass's supersession to the backend and drops it without falling back", async () => {
    let calls = 0;
    let firstOnBand: ((done: number, total: number) => boolean) | undefined;
    let rejectFirst: ((e: unknown) => void) | undefined;
    const backend: FlameAccumBackend = {
      kind: "gpu",
      accumulate: async (n) => n,
      snapshot: async () => snapshotHistogram(),
      adaptiveDisplay: (_hist, _params, out, onBand) => {
        calls++;
        if (calls === 1) {
          firstOnBand = onBand;
          return new Promise<FlameHistogram>((_resolve, reject) => {
            rejectFirst = reject;
          });
        }
        expect(onBand?.(1, 1)).toBe(true);
        fillGreen(out);
        return Promise.resolve(out);
      },
      destroy: () => {},
    };
    const createGpuBackend = async (): Promise<FlameAccumBackend> => backend;
    const { session, events, scheduler } = harness({ createGpuBackend });
    session.handle(
      startCommand({ gpuPreference: "auto", iterationsBudget: 50 }),
    );
    await drainAsync(scheduler);
    expect(calls).toBe(1);
    expect(firstOnBand).toBeDefined();

    // A live estimator edit queues its deferred re-estimate; stepping the
    // scheduler starts pass #2 while pass #1 is still parked mid-pass.
    session.handle({ type: "setEstimatorRadius", estimatorRadius: 5 });
    scheduler.drain();
    await flushMicrotasks();
    expect(calls).toBe(2);

    // Pass #1's next band now reports superseded; the backend turns that
    // into an abort, which the session must drop without a CPU fallback.
    expect(firstOnBand!(1, 1)).toBe(false);
    rejectFirst!(new FlameGpuAdaptiveAbortError("superseded"));
    await flushMicrotasks();
    expect(events.filter((e) => e.type === "error")).toHaveLength(0);
    // Pass #2's own frame is what landed (green, one band).
    const image = progressEvents(events).at(-1)!.image;
    expect(image[0]).toBe(0);
    expect(image[1]).toBeGreaterThan(0);
  });
});

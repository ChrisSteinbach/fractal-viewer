import type { CustomMeshAssetId } from "../shape/mesh-asset";
import {
  type SerializedPreparedMeshAsset,
  uninstallCustomMeshAsset,
  hasMeshAsset,
} from "../shape/mesh-registry";
import type { Transform } from "../shape/types";
import type { Mat4 } from "../shape/vec";
import { sierpinskiTetrahedron } from "../examples/presets-flakes";
import {
  defaultFourD,
  makeTransforms4,
  startCommand,
  harness,
  progressEvents,
  noteEvents,
  BALLOON_ECHO,
  fakeClock,
  restartedEvents,
  backendEvents,
  tilingOutcomeEvents,
  ORTHOGRAPHIC,
} from "./flame-worker-core.fixture";
import { emitterSamplerCapability } from "../chaos/chaos-game-emitters";
import { type FlameBalloonEcho, accumulateFlame } from "./flame";
import { buildPaletteLUT } from "../look/palette";
import { surfaceBalloonBall } from "../bounds/balloon-ball";
import { buildBalloonFromBall } from "../shape/balloon";

const FLAME_MESH_ID: CustomMeshAssetId = `mesh-sha256-${"5".repeat(64)}`;

function meshSource(
  id: CustomMeshAssetId = FLAME_MESH_ID,
): SerializedPreparedMeshAsset {
  return {
    id,
    name: "Worker tetra",
    vertices: new Float64Array([1, 1, 1, -1, -1, 1, -1, 1, -1, 1, -1, -1]),
    triangles: new Uint32Array([0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3]),
  };
}

function customEmitter(id: CustomMeshAssetId = FLAME_MESH_ID) {
  return {
    parts: [
      {
        combine: "union" as const,
        primitive: { kind: "mesh" as const, meshId: id },
      },
    ],
  };
}

function customMeshTransform(): Transform {
  return {
    id: 0,
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [0.5, 0.5, 0.5],
    emitter: customEmitter(),
  };
}

// ---------------------------------------------------------------------------
// setProjection: the motion-clip export's flat camera commit
// ---------------------------------------------------------------------------

/** A translated orthographic camera: xNDC = x + 0.1 — a real Mat4 that
 * differs from ORTHOGRAPHIC in one entry, so a restart consuming it is
 * observable through the accumulate spy's projection argument. */
// prettier-ignore
const ORTHOGRAPHIC_SHIFTED: Mat4 = [
  1, 0, 0, 0.1,
  0, 1, 0, 0,
  0, 0, 1, 0,
  0, 0, 0, 1,
];

// ---------------------------------------------------------------------------
// Basic session lifecycle
// ---------------------------------------------------------------------------

describe("FlameWorkerSession start", () => {
  it.each(["3D", "4D"] as const)(
    "installs a custom mesh emitter payload for a %s session",
    (dimension) => {
      const transforms =
        dimension === "3D" ? [customMeshTransform()] : sierpinskiTetrahedron();
      const fourD =
        dimension === "4D"
          ? {
              ...defaultFourD(),
              transforms4: [
                { ...makeTransforms4(1)[0], emitter: customEmitter() },
              ],
            }
          : undefined;
      const command = startCommand({
        transforms,
        fourD,
        iterationsBudget: 40,
      });

      const { session, events, scheduler } = harness();
      try {
        session.handle({ ...command, meshAssets: [meshSource()] });
        scheduler.drain();
        expect(progressEvents(events).at(-1)?.iterationsDone).toBe(40);
        const emitter =
          dimension === "3D"
            ? transforms[0].emitter
            : fourD?.transforms4[0].emitter;
        expect(emitterSamplerCapability(emitter).status).toBe("sampleable");
      } finally {
        uninstallCustomMeshAsset(FLAME_MESH_ID);
      }
    },
  );

  it("rejects a malformed batch without partially installing earlier wires", () => {
    const malformedId: CustomMeshAssetId = `mesh-sha256-${"6".repeat(64)}`;
    const { session, events } = harness();
    expect(() =>
      session.handle(
        startCommand({
          transforms: [customMeshTransform()],
          meshAssets: [
            meshSource(),
            { ...meshSource(malformedId), vertices: new Float64Array([0]) },
          ],
        }),
      ),
    ).toThrow(/malformed/);
    expect(hasMeshAsset(FLAME_MESH_ID)).toBe(false);
    expect(events).toHaveLength(0);
  });

  it("rejects source batches above the scene budget", () => {
    const { session } = harness();
    expect(() =>
      session.handle(
        startCommand({
          meshAssets: Array.from({ length: 5 }, () => meshSource()),
        }),
      ),
    ).toThrow(/too many custom mesh sources/);
  });

  it("runs to completion and reports the final progress at the full budget", () => {
    const { session, events, scheduler } = harness();
    session.handle(startCommand({ iterationsBudget: 500 }));
    scheduler.drain();

    const progress = progressEvents(events);
    expect(progress.length).toBeGreaterThan(0);
    const last = progress[progress.length - 1];
    expect(last.iterationsDone).toBe(500);
    expect(last.iterationsBudget).toBe(500);
    expect(last.width).toBe(8);
    expect(last.height).toBe(8);
    expect(last.image).toHaveLength(8 * 8 * 4);
  });

  it("emits a supersampleNote with a null effective when no clamp is needed", () => {
    const { session, events, scheduler } = harness();
    session.handle(startCommand({ requestedSupersample: 1 }));
    scheduler.drain();

    const notes = noteEvents(events);
    expect(notes[0]).toEqual({
      type: "supersampleNote",
      effective: null,
      requested: 1,
    });
  });

  it("accumulates identically for two sessions given the same seed (determinism)", () => {
    const a = harness();
    a.session.handle(startCommand({ seed: 42, iterationsBudget: 800 }));
    a.scheduler.drain();

    const b = harness();
    b.session.handle(startCommand({ seed: 42, iterationsBudget: 800 }));
    b.scheduler.drain();

    const lastA = progressEvents(a.events).at(-1)!;
    const lastB = progressEvents(b.events).at(-1)!;
    expect(Array.from(lastA.image)).toEqual(Array.from(lastB.image));
  });

  it("forwards the balloon echo and its independently resolved LUT into every CPU chunk", () => {
    const seen: Array<FlameBalloonEcho | undefined> = [];
    const seenLuts: Array<Float32Array | undefined> = [];
    const { session, scheduler } = harness({
      initialChunkSize: 10,
      accumulate: (...args) => {
        seen.push(args[9]);
        seenLuts.push(args[10]);
        return accumulateFlame(...args);
      },
    });
    session.handle(
      startCommand({
        balloonEcho: BALLOON_ECHO,
        balloonPalette: "aurora",
        iterationsBudget: 35,
      }),
    );
    scheduler.drain();

    expect(seen.length).toBeGreaterThan(1);
    expect(seen.every((echo) => echo === BALLOON_ECHO)).toBe(true);
    expect(seenLuts.every((lut) => lut === seenLuts[0])).toBe(true);
    expect(Array.from(seenLuts[0]!)).toEqual(
      Array.from(buildPaletteLUT("aurora")!),
    );
  });

  it("treats an accidental null balloon LUT as exact inherit", () => {
    const seenLuts: Array<Float32Array | undefined> = [];
    const { session, scheduler } = harness({
      accumulate: (...args) => {
        seenLuts.push(args[10]);
        return accumulateFlame(...args);
      },
    });
    session.handle(
      startCommand({
        balloonEcho: BALLOON_ECHO,
        // Only gradient specs are sent by the UI. This intentionally pins
        // the defensive buildPaletteLUT(null) path for malformed/stale data.
        balloonPalette: "legacy",
        iterationsBudget: 35,
      }),
    );
    scheduler.drain();

    expect(seenLuts.length).toBeGreaterThan(0);
    expect(seenLuts.every((lut) => lut === undefined)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Chunking / multi-chunk progression
// ---------------------------------------------------------------------------

describe("FlameWorkerSession chunking", () => {
  it("spans multiple chunks for a budget larger than the initial chunk size, finishing exactly at the budget", () => {
    const { session, events, scheduler } = harness({ initialChunkSize: 10 });
    session.handle(startCommand({ iterationsBudget: 35 }));

    let steps = 0;
    while (scheduler.step()) steps++;
    expect(steps).toBeGreaterThan(1); // genuinely spanned more than one chunk (10+10+10+5).

    const last = progressEvents(events).at(-1)!;
    expect(last.iterationsDone).toBe(35);
  });

  it("throttles redisplay: only the first and last chunks report progress when the clock never crosses the interval", () => {
    // A zero-step clock never crosses FLAME_REDISPLAY_INTERVAL_MS, so only
    // the very first chunk (lastDownsampleAt was undefined) and the final
    // one (finished) are ever "due" for a redisplay.
    const { session, events, scheduler } = harness({ initialChunkSize: 10 });
    session.handle(startCommand({ iterationsBudget: 40 }));
    scheduler.drain();

    expect(progressEvents(events)).toHaveLength(2);
  });

  it("redisplays more than just the first and last chunk when the clock keeps crossing the throttle interval", () => {
    // Note: adaptChunkSize clamps up to FLAME_CHUNK_MIN (100,000) as soon as
    // any nonzero elapsed time is observed, regardless of initialChunkSize —
    // that's real production behavior (a faithful adaptive-chunk-size
    // interaction), not a test artifact, so the budget here is large enough
    // to still need several chunks even after that jump.
    const { session, events, scheduler } = harness({
      initialChunkSize: 10,
      now: fakeClock(200), // > FLAME_REDISPLAY_INTERVAL_MS (150) between every chunk.
    });
    session.handle(startCommand({ iterationsBudget: 250_000 }));
    scheduler.drain();

    // Contrasts with the zero-step-clock test above (exactly 2 — first and
    // last only): a clock that keeps crossing the throttle interval must
    // make more than just the bookend chunks "due".
    expect(progressEvents(events).length).toBeGreaterThan(2);
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(250_000);
  });
});

// ---------------------------------------------------------------------------
// Live tone-map params (exposure/gamma/vibrancy)
// ---------------------------------------------------------------------------

describe("FlameWorkerSession live tone-map params", () => {
  it("does not force an extra redisplay while still accumulating — the next naturally-due one picks it up", () => {
    const { session, events, scheduler } = harness({ initialChunkSize: 10 });
    session.handle(startCommand({ iterationsBudget: 40 }));
    scheduler.step(); // first chunk: due (lastDownsampleAt was undefined) -> 1 progress event so far.
    expect(progressEvents(events)).toHaveLength(1);

    session.handle({ type: "setExposure", exposure: 2 });
    // A zero-step clock means no chunk before the last is "due" again, so
    // the live param change alone must not have emitted anything extra.
    expect(progressEvents(events)).toHaveLength(1);

    scheduler.drain();
    // The final chunk is always due (finished) — that's the next progress.
    expect(progressEvents(events)).toHaveLength(2);
    const last = progressEvents(events).at(-1)!;
    expect(last.iterationsDone).toBe(40);
  });

  it("re-tone-maps and sends immediately when the param changes after accumulation is done", () => {
    const { session, events, scheduler } = harness();
    session.handle(startCommand({ iterationsBudget: 50, exposure: 1 }));
    scheduler.drain();
    const doneCount = progressEvents(events).length;
    expect(doneCount).toBeGreaterThan(0); // budget (50) < initial chunk size -> finished already.

    session.handle({ type: "setExposure", exposure: 3 });
    expect(progressEvents(events)).toHaveLength(doneCount + 1);

    session.handle({ type: "setGamma", gamma: 2 });
    session.handle({ type: "setVibrancy", vibrancy: 0.5 });
    expect(progressEvents(events)).toHaveLength(doneCount + 3);
  });

  it("does not re-accumulate for a live param change once done", () => {
    const calls: number[] = [];
    const countingAccumulate: typeof accumulateFlame = (...args) => {
      calls.push(args[4]); // iterations argument.
      return accumulateFlame(...args);
    };
    const { session } = harness({ accumulate: countingAccumulate });
    session.handle(startCommand({ iterationsBudget: 50 }));
    const callsAfterDone = calls.length;

    session.handle({ type: "setExposure", exposure: 2 });
    expect(calls).toHaveLength(callsAfterDone); // no new accumulate call.
  });
});

// ---------------------------------------------------------------------------
// Iteration budget
// ---------------------------------------------------------------------------

describe("FlameWorkerSession setIterationsBudget", () => {
  it("resumes accumulation when the budget is raised past what had already finished", () => {
    const { session, events, scheduler } = harness();
    session.handle(startCommand({ iterationsBudget: 50 }));
    scheduler.drain();
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(50);

    session.handle({ type: "setIterationsBudget", iterations: 120 });
    scheduler.drain();
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(120);
  });

  it("stops cleanly, without an extra accumulate call, when the budget is lowered below what is already scheduled to run", () => {
    // Regression: a chunk already scheduled (via ensureRunning) still fires
    // even after a setIterationsBudget command handled in between — runChunk
    // must re-check done-vs-budget itself, not just trust that
    // iterationsBudget - iterationsDone is still positive (which would go
    // negative here and silently corrupt the progress count instead of just
    // stopping).
    const calls: number[] = [];
    const countingAccumulate: typeof accumulateFlame = (...args) => {
      calls.push(args[4]); // iterations argument.
      return accumulateFlame(...args);
    };
    const { session, events, scheduler } = harness({
      initialChunkSize: 10,
      accumulate: countingAccumulate,
    });
    session.handle(startCommand({ iterationsBudget: 40 }));
    scheduler.step(); // one chunk in (10 done), next chunk already scheduled.
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(10);
    expect(calls).toHaveLength(1);

    session.handle({ type: "setIterationsBudget", iterations: 5 }); // below iterationsDone.
    scheduler.drain(); // the already-scheduled chunk fires, but must no-op.

    expect(calls).toHaveLength(1); // no further (and certainly no negative-count) accumulate call.
  });

  it("reports the finish immediately when the budget is lowered below what has already accumulated", () => {
    // Lowering the budget below iterationsDone finishes the render on the
    // spot, but no chunk runs to say so — the session must emit the final
    // progress itself, or the label freezes at its pre-change value.
    const { session, events, scheduler } = harness({ initialChunkSize: 10 });
    session.handle(startCommand({ iterationsBudget: 40 }));
    scheduler.step(); // one chunk in (10 done).
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(10);

    session.handle({ type: "setIterationsBudget", iterations: 5 });

    const last = progressEvents(events).at(-1)!;
    expect(last.iterationsDone).toBe(10); // what actually accumulated, unchanged.
    expect(last.iterationsBudget).toBe(5); // the new (already-met) target.
  });

  it("emits an estimating event before the resulting frame when a lowered budget ends the render early", () => {
    const { session, events, scheduler } = harness({ initialChunkSize: 10 });
    session.handle(startCommand({ iterationsBudget: 40 }));
    scheduler.step(); // one chunk in (10 done).

    session.handle({ type: "setIterationsBudget", iterations: 5 });

    const last = events.slice(-2);
    expect(last[0]).toEqual({ type: "estimating" });
    expect(last[1].type).toBe("progress");
  });

  it("applies the finished-frame adaptive estimate when a lowered budget ends the render early", () => {
    // Two sessions identical except for wildly different estimator params,
    // each ended early by lowering the budget below what accumulated: since
    // progressive previews ignore estimator params entirely (pinned by the
    // adaptive-blur suite), differing final images prove the early finish
    // ran the finished-frame adaptive pass, not another cheap preview.
    function earlyFinishImage(estimatorRadius: number): Uint8ClampedArray {
      const { session, events, scheduler } = harness({ initialChunkSize: 10 });
      session.handle(
        startCommand({
          seed: 7,
          iterationsBudget: 40,
          estimatorRadius,
          estimatorMinimumRadius: estimatorRadius,
          estimatorCurve: 1,
        }),
      );
      scheduler.step(); // one chunk in (10 done).
      session.handle({ type: "setIterationsBudget", iterations: 5 });
      return progressEvents(events).at(-1)!.image;
    }
    expect(Array.from(earlyFinishImage(15))).not.toEqual(
      Array.from(earlyFinishImage(1)),
    );
  });

  it("refreshes the label's target when an already-finished render's budget is lowered further", () => {
    const { session, events, scheduler } = harness();
    session.handle(startCommand({ iterationsBudget: 50 }));
    scheduler.drain();
    expect(progressEvents(events).at(-1)!.iterationsBudget).toBe(50);

    session.handle({ type: "setIterationsBudget", iterations: 20 });

    const last = progressEvents(events).at(-1)!;
    expect(last.iterationsDone).toBe(50);
    expect(last.iterationsBudget).toBe(20);
  });
});

// ---------------------------------------------------------------------------
// Hi-res export iteration-budget scaling
// ---------------------------------------------------------------------------

describe("FlameWorkerSession iterationsBudgetScale", () => {
  // A start WITHOUT iterationsBudgetScale behaving exactly as before (events
  // report the raw budget) is already pinned by "FlameWorkerSession start"'s
  // "runs to completion and reports the final progress at the full budget".

  it("scales the start command's iterationsBudget by iterationsBudgetScale", () => {
    const { session, events, scheduler } = harness();
    session.handle(
      startCommand({ iterationsBudget: 1000, iterationsBudgetScale: 4 }),
    );
    scheduler.drain();

    const last = progressEvents(events).at(-1)!;
    expect(last.iterationsBudget).toBe(4000);
    expect(last.iterationsDone).toBe(4000);
  });

  it("scales every later setIterationsBudget command by the same factor", () => {
    const { session, events, scheduler } = harness();
    session.handle(
      startCommand({ iterationsBudget: 1000, iterationsBudgetScale: 4 }),
    );
    scheduler.drain();

    session.handle({ type: "setIterationsBudget", iterations: 2000 });
    scheduler.drain();

    const last = progressEvents(events).at(-1)!;
    expect(last.iterationsBudget).toBe(8000);
    expect(last.iterationsDone).toBe(8000);
  });

  it("treats a scale below 1 as 1 (no scaling)", () => {
    const { session, events, scheduler } = harness();
    session.handle(
      startCommand({ iterationsBudget: 1000, iterationsBudgetScale: 0.5 }),
    );
    scheduler.drain();

    const last = progressEvents(events).at(-1)!;
    expect(last.iterationsBudget).toBe(1000);
    expect(last.iterationsDone).toBe(1000);
  });
});

// ---------------------------------------------------------------------------
// Supersample: live setSupersample command
// ---------------------------------------------------------------------------

describe("FlameWorkerSession setSupersample", () => {
  it("restarts accumulation from zero when the effective size actually changes", () => {
    const { session, events, scheduler } = harness({ initialChunkSize: 10 });
    session.handle(
      startCommand({ requestedSupersample: 1, iterationsBudget: 40 }),
    );
    scheduler.step();
    scheduler.step(); // partway through, iterationsDone > 0.
    const progressedSoFar = progressEvents(events).at(-1)!.iterationsDone;
    expect(progressedSoFar).toBeGreaterThan(0);
    expect(progressedSoFar).toBeLessThan(40);

    session.handle({ type: "setSupersample", supersample: 2 });
    // A fresh supersampleNote for the restart, and iterationsDone back at 0
    // (visible once the restarted render's first chunk reports progress).
    expect(noteEvents(events)).toHaveLength(2);

    scheduler.drain();
    const last = progressEvents(events).at(-1)!;
    expect(last.iterationsDone).toBe(40); // still reaches the same budget after restarting.
  });

  it("also restarts correctly when the render had already finished (not mid-flight)", () => {
    const { session, events, scheduler } = harness({ initialChunkSize: 10 });
    session.handle(
      startCommand({ requestedSupersample: 1, iterationsBudget: 20 }),
    );
    scheduler.drain();
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(20);

    session.handle({ type: "setSupersample", supersample: 2 });
    scheduler.drain();

    const last = progressEvents(events).at(-1)!;
    expect(last.iterationsDone).toBe(20); // reached the same budget again after restarting.
    expect(noteEvents(events)).toHaveLength(2); // start's note, then the restart's.
  });

  it("does not restart when the effective size is unchanged, but still refreshes the note", () => {
    // requested 2x and 3x both clamp to the same 1x under a tiny budget, so
    // switching between them shouldn't restart accumulation.
    const calls: number[] = [];
    const countingAccumulate: typeof accumulateFlame = (...args) => {
      calls.push(args[4]);
      return accumulateFlame(...args);
    };
    const { session, events, scheduler } = harness({
      maxAccumBuckets: 50,
      accumulate: countingAccumulate,
    });
    session.handle(
      startCommand({ width: 10, height: 10, requestedSupersample: 2 }),
    );
    scheduler.drain();
    const callsBefore = calls.length;

    session.handle({ type: "setSupersample", supersample: 3 });
    expect(calls).toHaveLength(callsBefore); // no restart -> no new accumulate call.

    const notes = noteEvents(events);
    expect(notes.at(-1)).toEqual({
      type: "supersampleNote",
      effective: 1,
      requested: 3,
    });
  });
});

// ---------------------------------------------------------------------------
// Palette: live setPalette command
// ---------------------------------------------------------------------------

describe("FlameWorkerSession setPalette", () => {
  it("restarts a finished render so it re-accumulates in the new palette", () => {
    const { session, events, scheduler } = harness({ initialChunkSize: 10 });
    session.handle(startCommand({ iterationsBudget: 20, palette: "legacy" }));
    scheduler.drain();
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(20);
    const framesBefore = progressEvents(events).length;

    session.handle({ type: "setPalette", palette: "spectrum" });
    scheduler.drain();

    // A finished render produces no more frames on its own; that it climbs back
    // to the budget AND emits new frames proves it reset to zero and re-ran.
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(20);
    expect(progressEvents(events).length).toBeGreaterThan(framesBefore);
  });

  it("colors differently under a gradient palette than legacy for the same seed", () => {
    function finalImage(palette: "legacy" | "spectrum"): Uint8ClampedArray {
      const { session, events, scheduler } = harness();
      session.handle(startCommand({ seed: 7, iterationsBudget: 500, palette }));
      scheduler.drain();
      return progressEvents(events).at(-1)!.image;
    }
    // Same seed → identical orbit and hits; only the baked-in colors differ, so
    // the tone-mapped image must differ once a gradient palette is in play.
    expect(Array.from(finalImage("spectrum"))).not.toEqual(
      Array.from(finalImage("legacy")),
    );
  });
});

// ---------------------------------------------------------------------------
// Balloon palette: live setBalloonPalette command
// ---------------------------------------------------------------------------

describe("FlameWorkerSession setBalloonPalette", () => {
  it("restarts an active echo for a new independent LUT and for inherit", () => {
    const seenLuts: Array<Float32Array | undefined> = [];
    const { session, events, scheduler } = harness({
      initialChunkSize: 10,
      accumulate: (...args) => {
        seenLuts.push(args[10]);
        return accumulateFlame(...args);
      },
    });
    session.handle(
      startCommand({
        balloonEcho: BALLOON_ECHO,
        iterationsBudget: 20,
      }),
    );
    scheduler.drain();
    expect(seenLuts.at(-1)).toBeUndefined();

    const framesBeforeGradient = progressEvents(events).length;
    const restartsBeforeGradient = restartedEvents(events).length;
    session.handle({ type: "setBalloonPalette", palette: "spectrum" });
    expect(restartedEvents(events)).toHaveLength(restartsBeforeGradient + 1);
    expect(progressEvents(events)).toHaveLength(framesBeforeGradient);
    scheduler.drain();
    expect(Array.from(seenLuts.at(-1)!)).toEqual(
      Array.from(buildPaletteLUT("spectrum")!),
    );

    const framesBeforeInherit = progressEvents(events).length;
    const restartsBeforeInherit = restartedEvents(events).length;
    session.handle({ type: "setBalloonPalette" });
    expect(restartedEvents(events)).toHaveLength(restartsBeforeInherit + 1);
    expect(progressEvents(events)).toHaveLength(framesBeforeInherit);
    scheduler.drain();
    expect(seenLuts.at(-1)).toBeUndefined();
  });

  it("does no work when no balloon echo is active", () => {
    const { session, events, scheduler } = harness({ initialChunkSize: 10 });
    session.handle(startCommand({ iterationsBudget: 20 }));
    scheduler.drain();
    const framesBefore = progressEvents(events).length;
    const restartsBefore = restartedEvents(events).length;
    const backendsBefore = backendEvents(events).length;

    session.handle({ type: "setBalloonPalette", palette: "aurora" });

    expect(scheduler.step()).toBe(false);
    expect(progressEvents(events)).toHaveLength(framesBefore);
    expect(restartedEvents(events)).toHaveLength(restartsBefore);
    expect(backendEvents(events)).toHaveLength(backendsBefore);
  });
});

// ---------------------------------------------------------------------------
// Symmetry: live setSymmetry command
// ---------------------------------------------------------------------------

describe("FlameWorkerSession setSymmetry", () => {
  it("runs to completion and reports the final progress when order > 1", () => {
    const { session, events, scheduler } = harness();
    session.handle(
      startCommand({ order: 3, plane: "xz", iterationsBudget: 500 }),
    );
    scheduler.drain();

    const progress = progressEvents(events);
    expect(progress.length).toBeGreaterThan(0);
    const last = progress[progress.length - 1];
    expect(last.iterationsDone).toBe(500);
    expect(last.iterationsBudget).toBe(500);
    expect(last.width).toBe(8);
    expect(last.height).toBe(8);
    expect(last.image).toHaveLength(8 * 8 * 4);
  });

  it("restarts accumulation from zero when the order actually changes", () => {
    const { session, events, scheduler } = harness({ initialChunkSize: 10 });
    session.handle(
      startCommand({ order: 1, plane: "xz", iterationsBudget: 40 }),
    );
    scheduler.step();
    scheduler.step(); // partway through; the second chunk isn't "due" (clock is frozen), so only one progress event exists so far.
    const framesBeforeRestart = progressEvents(events).length;
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(10);

    session.handle({ type: "setSymmetry", order: 3, plane: "xz" });
    scheduler.step(); // the restarted render's first chunk — always "due" (lastDownsampleAt was reset to undefined).
    const afterOneStep = progressEvents(events);
    expect(afterOneStep.length).toBe(framesBeforeRestart + 1); // a genuinely NEW event landed, not just a re-send.
    expect(afterOneStep.at(-1)!.iterationsDone).toBe(10); // exactly one chunk's worth, not 20 -> iterationsDone was reset to 0.

    scheduler.drain();
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(40); // still reaches the same budget after restarting.
  });

  it("restarts accumulation when only the axis changes (order held constant)", () => {
    const { session, events, scheduler } = harness({ initialChunkSize: 10 });
    session.handle(
      startCommand({ order: 3, plane: "xz", iterationsBudget: 40 }),
    );
    scheduler.step();
    scheduler.step(); // partway through; only the first chunk's event is visible (see the order-change test above).
    const framesBeforeRestart = progressEvents(events).length;
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(10);

    session.handle({ type: "setSymmetry", order: 3, plane: "xy" });
    scheduler.step();
    const afterOneStep = progressEvents(events);
    expect(afterOneStep.length).toBe(framesBeforeRestart + 1);
    expect(afterOneStep.at(-1)!.iterationsDone).toBe(10); // reset to 0, one chunk back in.
  });

  it("does not restart when order and axis are unchanged (no-op guard)", () => {
    const calls: number[] = [];
    const countingAccumulate: typeof accumulateFlame = (...args) => {
      calls.push(args[4]); // iterations argument.
      return accumulateFlame(...args);
    };
    const { session, scheduler } = harness({ accumulate: countingAccumulate });
    session.handle(
      startCommand({ order: 3, plane: "xz", iterationsBudget: 20 }),
    );
    scheduler.drain();
    const callsBefore = calls.length;

    session.handle({ type: "setSymmetry", order: 3, plane: "xz" });
    expect(calls).toHaveLength(callsBefore); // no restart -> no new accumulate call.
  });

  it("is a no-op and does not throw when sent before any start", () => {
    const { session, events } = harness();
    expect(() =>
      session.handle({ type: "setSymmetry", order: 3, plane: "xz" }),
    ).not.toThrow();
    expect(events).toHaveLength(0);
  });

  it("retains a tiled 3D orbit when a w-plane symmetry arrives before renderer re-entry", () => {
    // A live symmetry edit can turn a flat system 4D under a render session
    // whose dimension was fixed at start. `symmetryRotation` THROWS on a
    // w-plane, so without the symmetry3D guard this would kill the worker.
    const preparedCounts: number[] = [];
    const plans: Array<Parameters<typeof accumulateFlame>[11]> = [];
    const accumulate: typeof accumulateFlame = (...args) => {
      preparedCounts.push(args[0].transformCount);
      plans.push(args[11]);
      return accumulateFlame(...args);
    };
    const { session, events, scheduler } = harness({
      initialChunkSize: 10,
      accumulate,
    });
    session.handle(
      startCommand({
        order: 1,
        plane: "xz",
        tiling: { group: "a3" },
        iterationsBudget: 40,
      }),
    );
    scheduler.drain();

    expect(() =>
      session.handle({ type: "setSymmetry", order: 3, plane: "zw", twist: 1 }),
    ).not.toThrow();
    scheduler.drain();

    // Still renders — the restart ran, and to the same budget.
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(40);
    expect(preparedCounts.at(-1)).toBe(sierpinskiTetrahedron().length);
    expect(plans.at(-1)?.dimension).toBe(3);
    expect(tilingOutcomeEvents(events).at(-1)?.outcome).toEqual({
      availability: "active",
      kind: "finite",
    });
  });
});

// ---------------------------------------------------------------------------
// Restart notification: the "restarted" event
// ---------------------------------------------------------------------------

describe("FlameWorkerSession restarted event", () => {
  it("setPalette posts restarted, carrying the iteration budget, before the next progress event", () => {
    const { session, events, scheduler } = harness({ initialChunkSize: 10 });
    session.handle(startCommand({ iterationsBudget: 40, palette: "legacy" }));
    scheduler.drain();
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(40);
    const framesBeforeRestart = progressEvents(events).length;

    session.handle({ type: "setPalette", palette: "spectrum" });
    // Posted synchronously by the restart itself, before the restarted
    // render's first chunk (still just sitting in the scheduler queue) has
    // had any chance to run — proves it lands before whatever progress
    // event eventually reports the reset.
    expect(restartedEvents(events).at(-1)).toEqual({
      type: "restarted",
      iterationsBudget: 40,
    });
    expect(progressEvents(events)).toHaveLength(framesBeforeRestart);

    scheduler.drain();
    expect(progressEvents(events).length).toBeGreaterThan(framesBeforeRestart);
  });

  it("setSupersample posts restarted, carrying the iteration budget, before the next progress event", () => {
    const { session, events, scheduler } = harness({ initialChunkSize: 10 });
    session.handle(
      startCommand({ requestedSupersample: 1, iterationsBudget: 40 }),
    );
    scheduler.drain();
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(40);
    const framesBeforeRestart = progressEvents(events).length;

    session.handle({ type: "setSupersample", supersample: 2 });
    expect(restartedEvents(events).at(-1)).toEqual({
      type: "restarted",
      iterationsBudget: 40,
    });
    expect(progressEvents(events)).toHaveLength(framesBeforeRestart);

    scheduler.drain();
    expect(progressEvents(events).length).toBeGreaterThan(framesBeforeRestart);
  });

  it("is also posted by the initial start, harmlessly, before its first progress event", () => {
    const { session, events, scheduler } = harness({ initialChunkSize: 10 });
    session.handle(startCommand({ iterationsBudget: 40 }));
    // The very first event of the session — nothing stale exists yet, but
    // startAccumulation emits unconditionally (see its doc).
    expect(events[0]).toEqual({ type: "restarted", iterationsBudget: 40 });
    expect(restartedEvents(events)).toHaveLength(1);

    scheduler.drain();
    expect(restartedEvents(events)).toHaveLength(1); // no extra restarts along the way.
    expect(progressEvents(events).length).toBeGreaterThan(0);
  });
});

describe("FlameWorkerSession setProjection", () => {
  function projectionSpy(): {
    accumulate: typeof accumulateFlame;
    projections: Mat4[];
  } {
    const projections: Mat4[] = [];
    const accumulate: typeof accumulateFlame = (...args) => {
      projections.push(args[1]);
      return accumulateFlame(...args);
    };
    return { accumulate, projections };
  }

  it("restarts a flat session's accumulation with the new camera, emitting restarted first", () => {
    const { accumulate, projections } = projectionSpy();
    const { session, events, scheduler } = harness({ accumulate });
    session.handle(
      startCommand({ projection: ORTHOGRAPHIC, iterationsBudget: 40 }),
    );
    scheduler.drain();
    expect(projections).toHaveLength(1);
    expect(projections[0]).toEqual(ORTHOGRAPHIC);
    const framesBefore = progressEvents(events).length;

    session.handle({ type: "setProjection", projection: ORTHOGRAPHIC_SHIFTED });
    // Synchronously, before the restarted render's first chunk — the
    // restarted-event contract every live command shares.
    expect(restartedEvents(events).at(-1)).toEqual({
      type: "restarted",
      iterationsBudget: 40,
    });
    expect(progressEvents(events)).toHaveLength(framesBefore);

    scheduler.drain();
    const projectionArgs = projections.slice(1);
    expect(projectionArgs.length).toBeGreaterThan(0);
    for (const projection of projectionArgs) {
      expect(projection).toEqual(ORTHOGRAPHIC_SHIFTED);
    }
  });

  it("no-ops on an unchanged projection instead of discarding a converging frame", () => {
    const { session, events, scheduler } = harness({ initialChunkSize: 10 });
    session.handle(
      startCommand({ projection: ORTHOGRAPHIC, iterationsBudget: 40 }),
    );
    scheduler.drain();
    const framesBefore = progressEvents(events).length;
    const restartsBefore = restartedEvents(events).length;

    session.handle({ type: "setProjection", projection: [...ORTHOGRAPHIC] });
    expect(restartedEvents(events)).toHaveLength(restartsBefore);
    scheduler.drain();
    expect(progressEvents(events).length).toBe(framesBefore);
  });

  it("is ignored by a 4D session — its camera is setFourDView's subject", () => {
    const { session, events, scheduler } = harness({ initialChunkSize: 10 });
    session.handle(
      startCommand({ fourD: defaultFourD(), iterationsBudget: 40 }),
    );
    scheduler.drain();
    const framesBefore = progressEvents(events).length;
    const restartsBefore = restartedEvents(events).length;

    session.handle({ type: "setProjection", projection: ORTHOGRAPHIC_SHIFTED });
    expect(restartedEvents(events)).toHaveLength(restartsBefore);
    scheduler.drain();
    // The 4D accumulation continues undisturbed: no restart fired, so the
    // completed budget's readout was never reset (already met its 40).
    expect(progressEvents(events)).toHaveLength(framesBefore);
    expect(progressEvents(events).at(-1)!.iterationsDone).toBe(40);
  });

  it("is ignored before a session has geometry", () => {
    const { session, events } = harness({ initialChunkSize: 10 });
    session.handle({
      type: "setProjection",
      projection: ORTHOGRAPHIC_SHIFTED,
    });
    expect(events).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// 4D flame render: the `fourD` start-command block drives a
// 4D session through the SAME unified runChunk/FlameAccumBackend seam as a 3D
// one — there is no separate synchronous runChunk4 loop anymore.
// `gpuPreference: "auto"` tries the `createGpuBackend4` factory
// (`chaos-gpu-4d.ts`'s WGSL kernel), falling back to Cpu4DFlameBackend on any
// failure and ratcheting `gpuFailed` exactly like the 3D path's
// `createGpuBackend`/`CpuFlameBackend` does; a 4D session never calls the 3D
// factory, and a 3D session never calls the 4D one (see `createBackend`'s
// dimension-aware dispatch). Every other command handler must still behave
// sanely — same-dimension setSymmetry and setPalette both restart. A plain 3D
// start (no fourD) must keep behaving exactly as every other describe block in
// this file already proves.
// ---------------------------------------------------------------------------

describe("FlameWorkerSession balloon sphere", () => {
  it("re-derives the sphere when a live symmetry edit changes the system", () => {
    const echoes: FlameBalloonEcho[] = [];
    const { session, scheduler } = harness({
      accumulate: (...args) => {
        echoes.push(args[9]!);
        return accumulateFlame(...args);
      },
    });
    // Off-centre, so a kaleidoscope moves the enclosing sphere.
    const transforms = sierpinskiTetrahedron().map((t) => ({
      ...t,
      position: [t.position[0] + 1, t.position[1], t.position[2]] as [
        number,
        number,
        number,
      ],
    }));
    const system = (order: number) =>
      surfaceBalloonBall({
        transforms,
        finalTransform: null,
        symmetry: { order, plane: "xz" },
        schedule: null,
        fourD: false,
      })!;
    session.handle(
      startCommand({
        transforms,
        balloonEcho: {
          ...BALLOON_ECHO,
          balloon: buildBalloonFromBall(system(1), 1.6),
        },
        iterationsBudget: 40,
      }),
    );
    scheduler.drain();
    session.handle({ type: "setSymmetry", order: 3, plane: "xz" });
    scheduler.drain();

    const expected = buildBalloonFromBall(system(3), 1.6);
    const actual = echoes.at(-1)!.balloon;
    expect(actual.center).toEqual(expected.center);
    expect(actual.rho).toBe(expected.rho);
    expect(actual.R).toBeCloseTo(expected.R, 10);
    expect(actual.center).not.toEqual(system(1).center);
  });
});

// ---------------------------------------------------------------------------
// Throughput instrumentation wiring (the meter's own math is covered by
// flame-perf.test.ts — these pin that the session actually drives it, and only
// when opted in). A large fixed clock step makes a single chunk's summed
// wall+gap cross the meter's window, so one render is enough to emit.
// ---------------------------------------------------------------------------

describe("FlameWorkerSession instrumentation", () => {
  it("logs a throughput summary when the start command opts into instrument", () => {
    const logs: string[] = [];
    const { session, scheduler } = harness({
      now: fakeClock(2000),
      log: (message) => logs.push(message),
    });
    session.handle(startCommand({ instrument: true, iterationsBudget: 500 }));
    scheduler.drain();

    // A CPU render (no GPU factory) still reports its accumulate/readback/gap
    // split — the meter is backend-agnostic.
    expect(logs.some((m) => m.includes("flame perf"))).toBe(true);
    expect(logs.some((m) => m.includes("[cpu]"))).toBe(true);
  });

  it("logs nothing extra when instrument is absent (the production default)", () => {
    const logs: string[] = [];
    const { session, scheduler } = harness({
      now: fakeClock(2000),
      log: (message) => logs.push(message),
    });
    session.handle(startCommand({ iterationsBudget: 500 }));
    scheduler.drain();

    // No instrument flag: the meter is never constructed, so the loop's guarded
    // clock reads and the summary log never happen.
    expect(logs.some((m) => m.includes("flame perf"))).toBe(false);
  });
});

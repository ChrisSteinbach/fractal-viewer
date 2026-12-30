import { createBalloonInflate } from "./balloon-inflate";
import { BALLOON_SWEEP_MS } from "./constants";
import { DEFAULT_BALLOON_RADIUS, MIN_BALLOON_RADIUS } from "./state-params";
import type { AppState, RenderMode } from "./state-model";
import { initialState } from "./state-initial";

/** A sweep on a clock the test moves. */
function harness(options: { mode?: RenderMode; reducedMotion?: boolean } = {}) {
  let state: AppState = {
    ...initialState(true),
    renderMode: options.mode ?? "points",
  };
  let now = 1000;
  const calls: string[] = [];
  const inflate = createBalloonInflate({
    state: () => state,
    replace: (next) => {
      state = next;
    },
    now: () => now,
    reducedMotion: () => options.reducedMotion ?? false,
    scene: {
      setBalloonEchoEnabled: () => {},
      setBalloonEchoRadius: () => {},
      surface: {
        setSurfaceBalloonRadius: (r) => calls.push(`radius ${r}`),
      },
    },
    updateLabels: () => {},
    syncPalette: () => {},
    surfaceActive: () => state.renderMode === "surface",
    restartSurface: () => calls.push("restart surface"),
    restartFlame: () => calls.push("restart flame"),
  });
  return {
    inflate,
    calls,
    state: () => state,
    at: (ms: number) => {
      now = 1000 + ms;
      inflate.tick(now);
    },
  };
}

describe("createBalloonInflate", () => {
  it("eases from the smallest ball out to the rest radius", () => {
    const sweep = harness();
    sweep.inflate.start();
    sweep.at(0);
    expect(sweep.state().balloonRadius).toBe(MIN_BALLOON_RADIUS);
    sweep.at(BALLOON_SWEEP_MS / 2);
    expect(sweep.state().balloonRadius).toBeCloseTo(
      (MIN_BALLOON_RADIUS + DEFAULT_BALLOON_RADIUS) / 2,
    );
    sweep.at(BALLOON_SWEEP_MS);
    expect(sweep.state().balloonRadius).toBe(DEFAULT_BALLOON_RADIUS);
  });

  it("is over once it has arrived", () => {
    const sweep = harness();
    sweep.inflate.start();
    sweep.at(BALLOON_SWEEP_MS);
    sweep.calls.length = 0;
    sweep.at(BALLOON_SWEEP_MS + 16);
    expect(sweep.calls).toEqual([]);
  });

  it("stops where it was when it is cancelled", () => {
    const sweep = harness();
    sweep.inflate.start();
    sweep.at(BALLOON_SWEEP_MS / 2);
    const parked = sweep.state().balloonRadius;
    sweep.inflate.cancel();
    sweep.at(BALLOON_SWEEP_MS);
    expect(sweep.state().balloonRadius).toBe(parked);
  });

  it("starts a Surface session again when it turns the balloon on", () => {
    const sweep = harness({ mode: "surface" });
    sweep.inflate.start();
    expect(sweep.state().balloonEcho).toBe(true);
    expect(sweep.calls).toContain("restart surface");
  });

  it("lands Flame at rest and starts one exposure", () => {
    const sweep = harness({ mode: "flame" });
    sweep.inflate.start();
    sweep.at(BALLOON_SWEEP_MS / 2);
    expect(sweep.calls).toEqual([
      `radius ${DEFAULT_BALLOON_RADIUS}`,
      "restart flame",
    ]);
  });

  it("jumps to rest under reduced motion", () => {
    const sweep = harness({ reducedMotion: true });
    sweep.inflate.start();
    sweep.at(BALLOON_SWEEP_MS / 2);
    expect(sweep.state().balloonRadius).toBe(DEFAULT_BALLOON_RADIUS);
  });
});

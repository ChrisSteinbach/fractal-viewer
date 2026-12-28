// @vitest-environment jsdom
import { installStateProbes, type StateProbeDeps } from "./state-probes";
import { initialState } from "./state-initial";

const CENSUS = { hits: 1 };

/** Deps for a WebGL Surface session whose frame has or has not completed. */
function deps(completed: boolean): StateProbeDeps {
  return {
    state: () => ({ ...initialState(true), renderMode: "surface" }),
    scene: {
      needsRender: false,
      veil: { shown: null },
      presentationFloors: () => ({ solid: null, surface: null }),
      surface: {
        surfaceRayCensus: CENSUS,
        surfaceRealLightShown: 0,
        surfaceGridInfo: null,
        surfacePreviewActive: false,
        surfaceSettleActive: false,
      },
    },
    surfaceActive: () => true,
    surfaceSession: { facts: { latticePresentation: null } },
    surfaceFrames: {
      compute: { renderer: null },
      settle: { done: completed, due: false },
    },
    surfaceMotion: { report: () => null, swaps: 0, entries: 0 },
    fourDView: { pose: () => ({ pair: { p: [], q: [] } }) },
    webgl: { label: "a driver", software: false },
  } as unknown as StateProbeDeps;
}

afterEach(() => {
  delete window.__surfaceState;
});

describe("installStateProbes", () => {
  it("installs nothing that the address does not ask for", () => {
    installStateProbes("?flameperf", deps(true));
    expect(window.__surfaceState).toBeUndefined();
    expect("__glassState" in window).toBe(false);
  });

  it("reports a census only for a completed picture", () => {
    installStateProbes("?surfacestate", deps(false));
    expect(window.__surfaceState!()).toMatchObject({
      engine: "webgl",
      settled: false,
      census: null,
    });

    installStateProbes("?surfacestate", deps(true));
    expect(window.__surfaceState!()).toMatchObject({
      settled: true,
      census: CENSUS,
    });
  });
});

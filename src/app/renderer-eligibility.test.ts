import {
  PRESET_SPHAIRAHEDRONS,
  PRESET_SPHERE_INVERSIONS,
} from "../examples/presets-tables";
import { createRendererEligibility } from "./renderer-eligibility";
import { initialState } from "./state-initial";
import type { AppState, RenderMode } from "./state-model";

const BLOCK = Object.values(PRESET_SPHERE_INVERSIONS)[0]();
const SPHAIRAHEDRON = Object.values(PRESET_SPHAIRAHEDRONS)[0]();

/** The refresh with a document that can be changed under it. */
function harness(patch: Partial<AppState>) {
  let state: AppState = { ...initialState(true), ...patch };
  const calls: string[] = [];
  let buttons: string | null = null;
  const eligibility = createRendererEligibility({
    state: () => state,
    computeAvailable: () => true,
    ui: {
      setSurfaceEligibility: (status) => calls.push(`surface ${status}`),
      setSubjectModeRefusal: (note) => (buttons = note),
      flashToast: () => calls.push("toast"),
    },
    switchRenderMode: (mode: RenderMode) => {
      calls.push(`switch ${mode}`);
      state = { ...state, renderMode: mode };
    },
    refreshGlass: () => calls.push("glass gate"),
    refreshFinalSwirlRadius: () => {},
    followLegEngine: () => {},
    syncBackdrop: () => {},
    surfaceActive: () => state.renderMode === "surface",
    surfaceDrawsBlocks: () => false,
    restartSurface: () => calls.push("restart"),
    roundedGlassActive: () => true,
  });
  return {
    eligibility,
    calls,
    /** Why the Flame and Solid buttons are off, or null where they are on. */
    buttons: () => buttons,
    edit: (next: Partial<AppState>) => (state = { ...state, ...next }),
  };
}

/** Let the queued mode changes run. */
const settle = () => Promise.resolve();

describe("createRendererEligibility", () => {
  it("gates Glass before it tells the panel about Surface", () => {
    const { eligibility, calls } = harness({});
    eligibility.refreshSurface();
    expect(calls).toEqual(["glass gate", "surface eligible"]);
  });

  it("leaves Flame for Points once when a block it cannot draw arrives", async () => {
    const { eligibility, calls } = harness({
      renderMode: "flame",
      sphereInversion: BLOCK,
    });
    eligibility.refreshSubjects();
    eligibility.refreshSubjects();
    await settle();
    expect(calls.filter((call) => call !== "toast")).toEqual(["switch points"]);
    expect(calls).toContain("toast");
  });

  it("stays in Flame if the block has gone before it can leave", async () => {
    const { eligibility, calls, edit } = harness({
      renderMode: "flame",
      sphereInversion: BLOCK,
    });
    eligibility.refreshSubjects();
    edit({ sphereInversion: undefined });
    await settle();
    expect(calls).toEqual([]);
  });

  it.each([
    [{ sphereInversion: BLOCK }, /sphere-inversion scene/],
    [{ sphairahedron: SPHAIRAHEDRON }, /sphairahedron scene/],
    [
      { sphereInversion: BLOCK, sphairahedron: SPHAIRAHEDRON },
      /sphere-inversion scene/,
    ],
  ])(
    "turns Flame and Solid off under a block they cannot draw",
    (blocks, why) => {
      const { eligibility, buttons } = harness(blocks);
      eligibility.refreshSubjects();
      expect(buttons()).toMatch(why);
    },
  );

  it("turns Flame and Solid on again without one", () => {
    const { eligibility, buttons, edit } = harness({ sphereInversion: BLOCK });
    eligibility.refreshSubjects();
    edit({ sphereInversion: undefined });
    eligibility.refreshSubjects();
    expect(buttons()).toBeNull();
  });

  it("restarts a Surface session that draws other blocks", () => {
    const { eligibility, calls } = harness({ renderMode: "surface" });
    eligibility.refreshSubjects();
    expect(calls).toEqual(["restart"]);
  });

  it("changes Glass over to the renderer the block needs", async () => {
    const { eligibility, calls } = harness({
      renderMode: "glass",
      sphereInversion: BLOCK,
    });
    eligibility.refreshSubjects();
    await settle();
    expect(calls).toEqual(["switch points", "switch glass"]);
  });
});

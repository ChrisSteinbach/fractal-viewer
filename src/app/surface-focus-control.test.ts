// @vitest-environment jsdom
import { createSurfaceFocusControl } from "./surface-focus-control";
import type { AppState } from "./state-model";
import { initialState } from "./state-initial";

/** Depth of Field over a live Surface session, or none. */
function harness(
  options: { depthOfField?: boolean; surface?: boolean; width?: number } = {},
) {
  const base = initialState(true);
  let state: AppState = {
    ...base,
    surface: { ...base.surface, depthOfField: options.depthOfField ?? true },
  };
  const calls: string[] = [];
  const control = createSurfaceFocusControl({
    state: () => state,
    replace: (next) => {
      state = next;
    },
    scene: {
      canvas: document.createElement("canvas"),
      surface: {
        setSurfaceParams: () => calls.push("surface params"),
        surfaceFocusInView: null,
        surfaceFocusMovedTo: (distance) => [distance, 0, 0],
      },
    },
    ui: {
      updateLabels: () => {},
      setSurfaceFocusPicking: () => {},
      flashToast: () => calls.push("toast"),
    },
    surfaceFrames: { placeAt: async () => null },
    surfaceActive: () => options.surface ?? true,
    roundedGlassActive: () => false,
    glassFrame: () => undefined,
    glassPlaceAt: async () => null,
    viewportWidth: () => options.width ?? 1200,
    stopShows: () => calls.push("stop shows"),
    beginEdit: () => calls.push("begin edit"),
    flush: () => calls.push("flush"),
    refreshUi: () => calls.push("refresh"),
  });
  return { control, calls, state: () => state };
}

describe("createSurfaceFocusControl", () => {
  it("has no sharp plane while Depth of Field is off", () => {
    expect(harness({ depthOfField: false }).control.view()).toBeNull();
  });

  it("has none in a renderer that draws no depth of field", () => {
    expect(harness({ surface: false }).control.view()).toBeNull();
  });

  it("moves the sharp plane as one undoable edit", () => {
    const { control, calls, state } = harness();
    control.handlers.onSurfaceFocusDistance(2);
    expect(state().surface.focus).toEqual([2, 0, 0]);
    expect(calls).toEqual(["stop shows", "begin edit", "surface params"]);
  });

  it("returns the focus to the centre and closes the edit", () => {
    const { control, calls, state } = harness();
    control.handlers.onSurfaceFocusDistance(2);
    calls.length = 0;
    control.handlers.onSurfaceFocusCentre();
    expect(state().surface.focus).toBeUndefined();
    expect(calls).toContain("flush");
  });

  it("closes the panel on a phone so the picture can be picked", () => {
    const { control, calls, state } = harness({ width: 400 });
    control.handlers.onSurfaceFocusPick(true);
    expect(state().panelOpen).toBe(false);
    expect(calls).toEqual(["refresh", "toast"]);
  });

  it("leaves the panel open on a wide screen", () => {
    const { control, state } = harness();
    control.handlers.onSurfaceFocusPick(true);
    expect(state().panelOpen).toBe(true);
  });
});

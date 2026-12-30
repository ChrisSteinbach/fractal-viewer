import { createPanelRefresh } from "./panel-refresh";
import { initialState } from "./state-initial";
import { toSnapshot } from "./scene-snapshot";
import type { AppState } from "./state-model";

function setup(
  over: {
    state?: AppState;
    webgpu?: boolean;
    surface?: boolean;
    failed?: boolean;
    optics?: boolean;
    pendingMode?: "surface" | "glass";
  } = {},
) {
  const state = over.state ?? initialState(false);
  const ui = {
    setPointsViewLayout: vi.fn(),
    setPointsAxisProjection: vi.fn(),
    setRealLightRefusal: vi.fn(),
    updateLabels: vi.fn(),
    setPortableLinkSharingAvailable: vi.fn(),
    setSolidBalloonAvailable: vi.fn(),
    renderTransformList: vi.fn(),
    renderTransformEditor: vi.fn(),
    renderXaosSection: vi.fn(),
  };
  const scene = {
    setPointsAxisProjection: vi.fn(),
    solidBalloonAvailable: () => true,
    surface: { surfaceSessionMaterials: { optics: over.optics ?? false } },
  };
  const layout = { points: "single" as never, show: vi.fn() };
  const panel = createPanelRefresh({
    state: () => state,
    ui,
    scene,
    layout,
    surfaceSession: () => ({
      pendingMode: over.pendingMode ?? null,
      facts: { realLightFailed: over.failed ?? false } as never,
    }),
    surfaceActive: () => over.surface ?? false,
    webgpuAvailable: () => over.webgpu ?? true,
    document: () => toSnapshot(state),
    followRenderer: vi.fn(),
    refreshClipNotes: vi.fn(),
    refreshLightGuides: vi.fn(),
    syncContinuousZoomUi: vi.fn(),
    refreshEligibility: vi.fn(),
    refreshGuides: vi.fn(),
    reconcileEvolution: vi.fn(),
  });
  return { panel, ui, scene, layout };
}

describe("why Real light is off", () => {
  it("is WebGPU where the browser has none", () => {
    expect(setup({ webgpu: false }).panel.realLightRefusal()).toBe("webgpu");
  });

  it("is nothing outside a Surface render", () => {
    expect(setup({ failed: true }).panel.realLightRefusal()).toBeNull();
  });

  it("is the failure once it has failed here", () => {
    const { panel } = setup({ surface: true, failed: true });
    expect(panel.realLightRefusal()).toBe("failed");
  });

  it("is the glass of a scene that keeps its own light", () => {
    const { panel } = setup({ surface: true, optics: true });
    expect(panel.realLightRefusal()).toBe("glass");
  });
});

it("shows the panel for the renderer on its way", () => {
  const { panel, layout } = setup({ pendingMode: "surface" });
  panel.refreshUi();
  expect(layout.show).toHaveBeenCalledWith("surface");
});

it("edits no map when none is selected", () => {
  const { panel, ui } = setup();
  panel.refreshUi();
  expect(ui.renderTransformEditor).toHaveBeenCalledWith(
    null,
    null,
    initialState(false).transforms.length,
  );
});

it("edits the selected map", () => {
  const state = { ...initialState(false), selectedTransform: 1 as const };
  const { panel, ui } = setup({ state });
  panel.refreshUi();
  expect(ui.renderTransformEditor).toHaveBeenCalledWith(
    state.transforms[1],
    1,
    state.transforms.length,
  );
});

it("keeps the chosen axis projection across a redraw", () => {
  const { panel, ui, scene } = setup();
  panel.setAxisProjection("orthographic" as never);
  panel.refreshUi();
  expect(ui.setPointsAxisProjection).toHaveBeenCalledWith("orthographic");
  expect(scene.setPointsAxisProjection).toHaveBeenLastCalledWith(
    "orthographic",
  );
});

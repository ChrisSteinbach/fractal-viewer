import {
  BOOT_SEED,
  BOOT_SYNC_MAX_POINTS,
  openPage,
  runStartup,
} from "./startup";
import type { OpenPageDeps, StartupDeps } from "./startup";
import { hydrateSceneCustomMeshes } from "./custom-mesh-hydrator";
import { sceneHasCustomMeshes } from "./scene-mesh-assets";
import { initialState } from "./state-initial";
import { toSnapshot } from "./scene-snapshot";

vi.mock("./custom-mesh-hydrator", () => ({
  hydrateSceneCustomMeshes: vi.fn(() => Promise.resolve()),
}));
vi.mock("./scene-mesh-assets", () => ({
  sceneCustomMeshIds: vi.fn(() => []),
  sceneHasCustomMeshes: vi.fn(() => false),
}));

function setup(
  over: {
    saved?: StartupDeps["saved"];
    numPoints?: number;
    cloudIs4D?: boolean;
    backdropIsFlame?: boolean;
  } = {},
) {
  const calls: string[] = [];
  const said = (name: string) => () => {
    calls.push(name);
  };
  const params = { numPoints: over.numPoints ?? 100_000, seed: BOOT_SEED };
  const generation = {
    bootParams: vi.fn(() => params as never),
    generateSync: vi.fn(() => calls.push("generateSync")),
    request: vi.fn(() => calls.push("request")),
  };
  runStartup({
    saved: over.saved,
    generation: () => generation,
    cloudIs4D: () => over.cloudIs4D ?? false,
    backdropIsFlame: () => over.backdropIsFlame ?? false,
    hideLoading: said("hideLoading"),
    pushDocumentLook: said("look"),
    applyBackgroundNow: said("background"),
    applyCameraPose: said("savedCamera"),
    fitCameraNow: said("fitCamera"),
    applyFourDPose: said("savedFourD"),
    requestFlameBackdrop: said("flameBackdrop"),
    resetAutoOrbitView: said("autoOrbit"),
    showDocument: said("showDocument"),
    showSessionDefaults: said("sessionDefaults"),
    bootRenderer: said("bootRenderer"),
    followMotionPreference: said("motion"),
    refreshTimeline: said("timeline"),
  });
  return { calls, generation };
}

const camera = {
  target: [0, 0, 0] as [number, number, number],
  radius: 4,
  theta: 0,
  phi: 1,
};

it("hands the look over, draws, frames and only then boots the renderer", () => {
  const { calls } = setup();
  expect(calls).toEqual([
    "hideLoading",
    "look",
    "background",
    "generateSync",
    "fitCamera",
    "autoOrbit",
    "showDocument",
    "sessionDefaults",
    "request",
    "bootRenderer",
    "motion",
    "timeline",
  ]);
});

it("draws a capped cloud first, from the pinned seed", () => {
  const { generation } = setup({ numPoints: 5_000_000 });
  expect(generation.bootParams).toHaveBeenCalledWith(BOOT_SEED);
  expect(generation.generateSync).toHaveBeenCalledWith(
    expect.objectContaining({ numPoints: BOOT_SYNC_MAX_POINTS }),
  );
  expect(generation.request).toHaveBeenCalledWith(
    expect.objectContaining({ numPoints: 5_000_000 }),
  );
});

it("asks for no second cloud when the first was all of it", () => {
  const { generation } = setup({ numPoints: 1_000 });
  expect(generation.request).not.toHaveBeenCalled();
});

it("reopens with the saved camera instead of framing", () => {
  const { calls } = setup({ saved: { camera } });
  expect(calls).toContain("savedCamera");
  expect(calls).not.toContain("fitCamera");
});

it("reapplies a saved 4D view after the first 4D cloud", () => {
  const { calls } = setup({
    saved: { camera, fourD: {} as never },
    cloudIs4D: true,
  });
  expect(calls.indexOf("savedFourD")).toBeGreaterThan(
    calls.indexOf("generateSync"),
  );
  expect(calls).not.toContain("autoOrbit");
});

it("ignores a 4D view saved with a flat scene", () => {
  const { calls } = setup({ saved: { fourD: {} as never } });
  expect(calls).not.toContain("savedFourD");
});

it("redraws a flame backdrop from the framed view", () => {
  const { calls } = setup({ backdropIsFlame: true });
  expect(calls.indexOf("flameBackdrop")).toBeGreaterThan(
    calls.indexOf("fitCamera"),
  );
});

describe("opening the page", () => {
  function open(over: Partial<OpenPageDeps<string>> = {}) {
    const showError = vi.fn();
    const deps: OpenPageDeps<string> = {
      container: {} as HTMLElement,
      webglAvailable: () => true,
      createScene: () => "scene",
      showError,
      loadScene: () => null,
      assetStore: () => null as never,
      panelOpen: true,
      ...over,
    };
    return { showError, page: openPage(deps) };
  }
  const savedScene = () => ({
    scene: { ...toSnapshot(initialState(false)), pointSize: 3 },
  });

  it("starts from the defaults when nothing was saved", async () => {
    const page = await open().page;
    expect(page?.scene).toBe("scene");
    expect(page?.saved).toBeNull();
    expect(page?.state).toEqual(initialState(true));
  });

  it("starts from the saved scene", async () => {
    const page = await open({ loadScene: () => savedScene() as never }).page;
    expect(page?.state.pointSize).toBe(3);
  });

  it("says so without a place to draw", async () => {
    const { page, showError } = open({ container: null });
    expect(await page).toBeNull();
    expect(showError).toHaveBeenCalledWith("Missing #container element.");
  });

  it("says so without WebGL", async () => {
    const { page, showError } = open({ webglAvailable: () => false });
    expect(await page).toBeNull();
    expect(showError).toHaveBeenCalledWith(expect.stringContaining("WebGL"));
  });

  it("says why the renderer could not be made", async () => {
    const { page, showError } = open({
      createScene: () => {
        throw new Error("no context");
      },
    });
    expect(await page).toBeNull();
    expect(showError).toHaveBeenCalledWith(
      "Failed to create WebGL renderer: no context",
    );
  });

  it("refuses a scene whose meshes cannot all be found", async () => {
    vi.mocked(sceneHasCustomMeshes).mockReturnValueOnce(true);
    vi.mocked(hydrateSceneCustomMeshes).mockRejectedValueOnce(
      new Error("trefoil is missing"),
    );
    const { page, showError } = open({
      loadScene: () => savedScene() as never,
    });
    expect(await page).toBeNull();
    expect(showError).toHaveBeenCalledWith(
      expect.stringContaining("trefoil is missing"),
    );
  });
});

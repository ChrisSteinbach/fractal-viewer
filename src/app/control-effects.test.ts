import {
  createControlEffects,
  type ControlEffectsDeps,
} from "./control-effects";
import { initialState } from "./state-initial";
import type { AppState } from "./state-model";

function setup(
  over: {
    state?: Partial<AppState>;
    flameNonFlat?: boolean;
    pointsMatch?: boolean;
    surface?: boolean;
  } = {},
) {
  const state = { ...initialState(false), ...over.state };
  const deps = {
    state: () => state,
    scene: {} as ControlEffectsDeps["scene"],
    flame: {
      nonFlat: over.flameNonFlat ?? false,
      restart: vi.fn(),
      restartFlameTilingRender: vi.fn(),
      presentSharedFlameFrame: () => false,
      flameSession: { post: vi.fn() },
    },
    solid: {
      nonFlat: false,
      applySolidTilingEdit: vi.fn(),
      solidSession: { post: vi.fn(), enter: vi.fn() },
    },
    schedulePoints: vi.fn(),
    pointsMatchAuthored: () => over.pointsMatch ?? true,
    markStale: vi.fn(),
    setPointBalloonEcho: vi.fn(),
    refreshSurfaceEligibility: vi.fn(),
    recolor: vi.fn(),
    applyFourDColor: vi.fn(),
    syncSolidTiling: vi.fn(),
    refreshClipNotes: vi.fn(),
    surfaceScene: { setSurfaceLatticeScale: vi.fn() },
    surfaceFrames: { compute: { renderer: null } as never },
    surfaceSession: { enter: vi.fn() },
    surfaceActive: () => over.surface ?? false,
    syncSurfaceSettleSamples: vi.fn(),
    refreshUi: vi.fn(),
    applyBackground: vi.fn(),
    trackAutoBackground: vi.fn(),
    cancelBalloonSweep: vi.fn(),
  } satisfies ControlEffectsDeps;
  return { deps, effects: createControlEffects(deps) };
}

describe("a symmetry edit", () => {
  it("is refused by a flame drawn in the other number of dimensions", () => {
    const { effects } = setup({
      state: { renderMode: "flame" },
      flameNonFlat: true,
    });
    expect(effects.activeRendererAcceptsSymmetryEdit()).toBe(false);
  });

  it("is taken by the flame of the document's own dimensions", () => {
    const { effects } = setup({ state: { renderMode: "flame" } });
    expect(effects.activeRendererAcceptsSymmetryEdit()).toBe(true);
  });
});

describe("the point cloud after an edit", () => {
  it("is made again with Auto update on", () => {
    const { effects, deps } = setup();
    effects.regenerateIfAutoUpdate();
    expect(deps.schedulePoints).toHaveBeenCalledTimes(1);
  });

  it("is only marked stale with Auto update off", () => {
    const { effects, deps } = setup({ state: { autoUpdate: false } });
    effects.regenerateIfAutoUpdate();
    expect(deps.markStale).toHaveBeenCalled();
    expect(deps.schedulePoints).not.toHaveBeenCalled();
  });

  it("is fitted when its subject was replaced", () => {
    const { effects, deps } = setup();
    effects.regenerateSubjectFitIfAutoUpdate();
    expect(deps.schedulePoints).toHaveBeenCalledWith(true);
  });

  it("is not made again while it already shows the document", () => {
    const { effects, deps } = setup();
    effects.resumePointAutoUpdate();
    expect(deps.schedulePoints).not.toHaveBeenCalled();
  });
});

describe("restarting Surface", () => {
  it("re-enters a live session", () => {
    const { effects, deps } = setup({ surface: true });
    effects.restartSurfaceRender();
    expect(deps.syncSurfaceSettleSamples).toHaveBeenCalled();
    expect(deps.surfaceSession.enter).toHaveBeenCalled();
  });

  it("does nothing without one", () => {
    const { effects, deps } = setup();
    effects.restartSurfaceRender();
    expect(deps.surfaceSession.enter).not.toHaveBeenCalled();
  });
});

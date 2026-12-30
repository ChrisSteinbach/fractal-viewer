import {
  createCanvasGestures,
  type CanvasGesturesDeps,
} from "./canvas-gestures";
import { initialState } from "./state-initial";
import type { RenderMode } from "./state-model";

function setup(
  over: {
    mode?: RenderMode;
    cloudIs4D?: boolean;
    flameNonFlat?: boolean;
    surfaceActive?: boolean;
    surfaceIs4D?: boolean;
    glass4D?: boolean;
    motionOn?: boolean;
    holdsView?: boolean;
  } = {},
) {
  const state = { ...initialState(false), renderMode: over.mode ?? "points" };
  const deps = {
    state: () => state,
    cloudIs4D: () => over.cloudIs4D ?? false,
    selectedTransform: () => null,
    onTransformChange: vi.fn(),
    onTransformCommit: vi.fn(),
    onFourDViewCommit: vi.fn(),
    onFourDSliceNudge: vi.fn(),
    onCameraZoom: vi.fn(),
    flame: { nonFlat: over.flameNonFlat ?? false },
    solid: { nonFlat: false },
    surfaceSession: { facts: { is4D: over.surfaceIs4D ?? false } },
    surfaceActive: () => over.surfaceActive ?? false,
    roundedGlassActive: () => over.glass4D ?? false,
    glassIsNonFlat: () => over.glass4D ?? false,
    touchTurnsFourD: () => true,
    releaseFourDPoseControl: vi.fn(),
    fourDView: { rotate: vi.fn(), sliceOn: false },
    openedLink: { holdsView: over.holdsView ?? false, letGo: vi.fn() },
    autoMotionEnabled: () => over.motionOn ?? false,
    setAutoMotionToggle: vi.fn(),
    applyAutoMotionToggle: vi.fn(),
  } satisfies CanvasGesturesDeps;
  return { deps, gestures: createCanvasGestures(deps) };
}

const turn = { xw: 0.1, yw: 0, zw: 0 };

describe("a 4D turn", () => {
  it("turns the view in Points, letting go of a gliding pose", () => {
    const { gestures, deps } = setup();
    gestures.onFourDRotate(turn);
    expect(deps.releaseFourDPoseControl).toHaveBeenCalled();
    expect(deps.fourDView.rotate).toHaveBeenCalledWith(0.1, 0, 0);
  });

  it("is ignored by a flat Flame", () => {
    const { gestures, deps } = setup({ mode: "flame" });
    gestures.onFourDRotate(turn);
    expect(deps.fourDView.rotate).not.toHaveBeenCalled();
  });

  it("is taken by a 4D Flame", () => {
    const { gestures, deps } = setup({ mode: "flame", flameNonFlat: true });
    gestures.onFourDRotate(turn);
    expect(deps.fourDView.rotate).toHaveBeenCalled();
  });

  it("needs a live Surface render for a 4D Surface scene", () => {
    const idle = setup({ mode: "surface", surfaceIs4D: true });
    idle.gestures.onFourDRotate(turn);
    expect(idle.deps.fourDView.rotate).not.toHaveBeenCalled();
    const live = setup({
      mode: "surface",
      surfaceIs4D: true,
      surfaceActive: true,
    });
    live.gestures.onFourDRotate(turn);
    expect(live.deps.fourDView.rotate).toHaveBeenCalled();
  });
});

describe("what the canvas offers", () => {
  it("fixes the camera in Flame only", () => {
    expect(setup({ mode: "flame" }).gestures.frozen()).toBe(true);
    expect(setup().gestures.frozen()).toBe(false);
  });

  it("offers the 4D planes for a 4D cloud, surface or glass", () => {
    expect(setup().gestures.fourDView()).toBe(false);
    expect(setup({ cloudIs4D: true }).gestures.fourDView()).toBe(true);
    expect(setup({ surfaceIs4D: true }).gestures.fourDView()).toBe(true);
    expect(setup({ glass4D: true }).gestures.fourDView()).toBe(true);
  });

  it("keeps the slice keys alive in a 4D Surface render", () => {
    expect(setup({ surfaceIs4D: true }).gestures.fourDSliceOn()).toBe(true);
    expect(setup().gestures.fourDSliceOn()).toBe(false);
  });

  it("turns 4D by touch in Glass only", () => {
    expect(setup({ mode: "glass" }).gestures.touchTurnsFourD!()).toBe(true);
    expect(setup().gestures.touchTurnsFourD!()).toBe(false);
  });
});

describe("Space", () => {
  it("turns the automatic motion on, checkbox and all", () => {
    const { gestures, deps } = setup();
    gestures.onToggleAutoMotion();
    expect(deps.setAutoMotionToggle).toHaveBeenCalledWith(true);
    expect(deps.applyAutoMotionToggle).toHaveBeenCalledWith(true);
  });

  it("does nothing in a flat Flame, whose camera is fixed", () => {
    const { gestures, deps } = setup({ mode: "flame" });
    gestures.onToggleAutoMotion();
    expect(deps.applyAutoMotionToggle).not.toHaveBeenCalled();
  });

  it("works in a flat Solid, which can turn", () => {
    const { gestures, deps } = setup({ mode: "solid" });
    gestures.onToggleAutoMotion();
    expect(deps.applyAutoMotionToggle).toHaveBeenCalled();
  });

  it("starts waiting motion without changing the choice", () => {
    const { gestures, deps } = setup({ motionOn: true, holdsView: true });
    gestures.onToggleAutoMotion();
    expect(deps.openedLink.letGo).toHaveBeenCalled();
    expect(deps.applyAutoMotionToggle).not.toHaveBeenCalled();
  });
});

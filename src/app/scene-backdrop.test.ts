import { createSceneBackdrop, type SceneBackdropDeps } from "./scene-backdrop";
import { initialState } from "./state-initial";
import { FourDView } from "../view/four-d-view";
import { toSnapshot } from "./scene-snapshot";
function setup() {
  const state = initialState(false);
  const app = {
    state,
    viewIs4D: false as boolean,
    scene: {
      setBackground: vi.fn(),
      setFlameBackdropImage: vi.fn(),
      setFloorPaletteAlbedo: vi.fn(),
      flameProjectionMatrix: vi.fn(() => [1, 2]),
      flameBackdropRenderSize: () => ({ width: 64, height: 32 }),
      surface: {
        surfaceRealLight: false,
      },
    },
    fourDView: new FourDView(),
    morphTween: { active: false },
    liveSliceCenter: () => 0.25,
    prefersReducedMotion: () => false,
    nowMs: () => 0,
    currentDocument: () => toSnapshot(state),
    customMeshWires: () => [],
    fourDRenderSnapshot: () => undefined,
  } satisfies SceneBackdropDeps;
  return { app, backdrop: createSceneBackdrop(app) };
}
it("a morph to a flame backdrop holds the visible source without requesting intermediate views", () => {
  const { app, backdrop } = setup();
  app.state.background = { mode: "flame" };
  backdrop.startBackgroundMorph(500);
  expect(backdrop.held).toBe(true);
  expect(backdrop.flameBackdropView()).toBeNull();
  app.state.background = { mode: "dark" };
  backdrop.finishBackgroundMorphHold();
  expect(backdrop.held).toBe(false);
  expect(app.scene.setBackground).toHaveBeenCalledOnce();
});
it("a flame view includes rotor and live slice only in 4D", () => {
  const { app, backdrop } = setup();
  app.state.background = { mode: "flame" };
  expect(backdrop.flameBackdropView()).toEqual([1, 2, 64, 32]);
  app.viewIs4D = true;
  app.fourDView.sliceOn = true;
  expect(backdrop.flameBackdropView()).toEqual([
    1,
    2,
    64,
    32,
    ...app.fourDView.matrix(),
    0.25,
  ]);
});
it("a load during a gradient fade cancels the old endpoint", () => {
  const { app, backdrop } = setup();
  app.state.background = { mode: "haze" };
  backdrop.startBackgroundMorph(500);
  backdrop.tick(250);
  app.state.background = { mode: "dark" };
  backdrop.applyBackgroundNow();
  app.scene.setBackground.mockClear();
  backdrop.tick(600);
  expect(app.scene.setBackground).not.toHaveBeenCalled();
});

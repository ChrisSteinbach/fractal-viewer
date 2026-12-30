import { FourDTween, FourDView } from "../view/four-d-view";
import { createLiveView } from "./live-view";
import { OrbitCamera } from "../view/orbit";
import { initialState } from "./state-initial";
import { presetLoadState } from "./preset-load";
import { documentCloudParams } from "./cloud-request";
import { generateCloud } from "../points/cloud-worker-core";
function setup() {
  const state = presetLoadState(initialState(false), "pentatope");
  const fourDView = new FourDView();
  const fourDTween = new FourDTween(
    fourDView,
    () => 0,
    () => false,
  );
  const app = {
    state: () => state,
    fourDView,
    fourDTween,
    orbit: new OrbitCamera([1, 2, 3]),
    scene: {
      fourDWSupport: vi.fn(() => 4),
      setFourDSlice: vi.fn(),
      setRot4: vi.fn(),
      surface: {
        setSurface4View: vi.fn(),
      },
    },
    ui: {
      setAutoMotionToggle: vi.fn(),
      resetFourDSlice: vi.fn(),
      resetFourDTumbleSpeed: vi.fn(),
      updateLabels: vi.fn(),
      setFourDSlice: vi.fn(),
      resetAutoOrbitSpeed: vi.fn(),
    },
    preference: false,
    prefersReducedMotion: () => false,
    save: vi.fn(),
    showMotion: vi.fn(),
    letGo: vi.fn(),
    viewMoved: vi.fn(),
    motionHeld: vi.fn(() => false),
    stopClip: vi.fn(),
    releaseFlame: vi.fn(),
    releaseSurface: vi.fn(),
    clearPose: vi.fn(),
    captureHeld: vi.fn(() => false),
    sliceOutgrewCloud: () => false,
    slabAvailable: vi.fn(() => true),
    commitFlame: vi.fn(),
    commitSolid: vi.fn(),
    projected: () => {
      const result = generateCloud({
        ...documentCloudParams(state),
        numPoints: 64,
        seed: 42,
        id: 1,
        replaced: false,
        fit: false,
      });
      return result.fourD ? result : null;
    },
  };
  const view = createLiveView(app);
  return { view, app };
}
describe("live orbit and 4D view", () => {
  it("a browser motion choice survives fresh visits in both dimensions", () => {
    const { view, app } = setup();
    expect(app.fourDView.tumbleOn).toBe(false);
    view.handlers.onAutoMotionToggle(true);
    view.resetFourDView();
    view.resetAutoOrbitView();
    expect(view.orbitOn).toBe(true);
    expect(app.fourDView.tumbleOn).toBe(true);
    expect(app.save).toHaveBeenCalledExactlyOnceWith(true);
  });
  it("a manual slice takes over a pose glide and publishes one settled worker endpoint", () => {
    const { view, app } = setup();
    app.fourDTween.glideToPose(app.fourDView.pose(), 1000);
    view.handlers.onFourDSliceInput(0.25);
    view.handlers.onFourDSliceInput(0.5);
    expect(app.fourDTween.active).toBe(false);
    expect(app.clearPose).toHaveBeenCalled();
    expect(app.commitFlame).not.toHaveBeenCalled();
    view.handlers.onFourDSliceCommit();
    expect(app.commitFlame).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ sliceCenter: 0.5 }),
    );
    expect(app.commitSolid.mock.calls).toEqual(app.commitFlame.mock.calls);
  });
  it("tells of every hand on the 4D view, and of nothing else", () => {
    const { view, app } = setup();
    view.handlers.onAutoMotionToggle(true);
    view.handlers.onFourDTumbleSpeedInput(2);
    view.advanceFourDPose(1);
    expect(app.viewMoved).not.toHaveBeenCalled();

    view.handlers.onFourDSliceToggle(true);
    view.handlers.onFourDSliceInput(0.25);
    view.handlers.onFourDSliceThicknessInput(0.1);
    view.handlers.onFourDSliceRelColorToggle(true);
    view.nudge(0.1);
    view.releaseFourDPoseControl();
    expect(app.viewMoved).toHaveBeenCalledTimes(6);
  });
  it("knows how far the camera has gone round by itself", () => {
    const { view, app } = setup();
    const { theta } = app.orbit.spherical;
    view.circleCamera(2);
    view.handlers.onAutoOrbitSpeedInput(3);
    view.circleCamera(1);
    expect(view.circled).toBeGreaterThan(0);
    expect(app.orbit.spherical.theta + view.circled).toBeCloseTo(theta, 12);
  });
  it("retains a world plane as support changes, until the slider moves", () => {
    const { view, app } = setup();
    view.handlers.onFourDSliceInput(0.25);
    expect(view.fourDPoseForDocument().sliceW).toBe(1);
    app.scene.fourDWSupport.mockReturnValue(8);
    expect(view.liveSliceCenter()).toBe(0.125);
    expect(view.fourDPoseForDocument().sliceW).toBe(1);
    view.handlers.onFourDSliceInput(0.5);
    expect(view.fourDPoseForDocument().sliceW).toBe(4);
  });
  it("keeps live slice pushes out of a capture and clamps unsupported slabs", () => {
    const { view, app } = setup();
    view.handlers.onFourDSliceThicknessInput(0.2);
    app.captureHeld.mockReturnValue(true);
    view.pushSurface4View();
    expect(app.scene.surface.setSurface4View).not.toHaveBeenCalled();
    app.captureHeld.mockReturnValue(false);
    app.slabAvailable.mockReturnValue(false);
    view.pushSurface4View();
    expect(app.scene.surface.setSurface4View.mock.calls[0][2]).toBe(0);
  });
  it("the entry snapshot and the settled view use the same normalized slice and rotor", () => {
    const { view } = setup();
    view.handlers.onFourDSliceToggle(true);
    view.handlers.onFourDSliceInput(0.5);
    expect(view.fourDRenderSnapshot()).toMatchObject(view.fourDWorkerView());
  });
});

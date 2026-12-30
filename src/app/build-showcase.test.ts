import { createBuildShowcase } from "./build-showcase";
import { generateCloud } from "../points/cloud-worker-core";
import { documentCloudParams } from "./cloud-request";
import { initialState } from "./state-initial";
import { HOP_MS, ACCRETE_MS } from "./build-replay";
function setup(fourD: boolean) {
  const state = initialState(true);
  const cloud = generateCloud({
    ...documentCloudParams(state),
    id: 1,
    numPoints: 500,
    seed: 42,
    replaced: false,
    fit: false,
    fourD,
  });
  const view = {
    fourD,
    tumbleOn: false,
    orbit: false,
    time: 0,
    reduced: false,
  };
  const scene = {
    setDrawCount: vi.fn(),
    setReplayCursor: vi.fn(),
    setGuideHighlight: vi.fn(),
    setColors: vi.fn(),
    setFourDColorSource: vi.fn(),
  };
  const ui = {
    setReplayCaption: vi.fn(),
    setPointCount: vi.fn(),
    setFourDTumbleActive: vi.fn(),
    setReplayShowcaseLegend: vi.fn(),
    updateLabels: vi.fn(),
    setReplayPointCount: vi.fn(),
    flashToast: vi.fn(),
    closeAbout: vi.fn(),
  };
  const showcase = createBuildShowcase({
    now: () => view.time,
    state: () => state,
    scene,
    ui,
    fourDView: view,
    fourD: () => view.fourD,
    cloud3: () => (cloud.fourD ? null : cloud),
    cloud4: () => (cloud.fourD ? cloud : null),
    tilingMatches: () => true,
    orbitOn: () => view.orbit,
    orbit: (on) => {
      view.orbit = on;
    },
    panel: (open) => {
      state.panelOpen = open;
    },
    wide: () => true,
    points: vi.fn(),
    stopShows: vi.fn(),
    snapMorph: vi.fn(),
    prefersReducedMotion: () => view.reduced,
    refreshGuides: vi.fn(),
    applyFourDColor: vi.fn(),
    recolor: vi.fn(),
  });
  return { showcase, state, view, scene, ui };
}
describe.each([false, true])("watch it build (4D %s)", (fourD) => {
  it("restarting keeps the original panel and motion through the last caption", () => {
    const { showcase, state, view, scene } = setup(fourD);
    showcase.watch();
    showcase.watch();
    showcase.tick();
    expect(state.panelOpen).toBe(false);
    expect(view.tumbleOn).toBe(fourD);
    expect(view.orbit).toBe(!fourD);
    view.time = HOP_MS + ACCRETE_MS + 1;
    showcase.tick();
    expect(
      fourD ? scene.setFourDColorSource : scene.setColors,
    ).toHaveBeenCalledOnce();
    view.time = 60000;
    showcase.tick();
    expect(showcase.active).toBe(false);
    expect(state.panelOpen).toBe(true);
    expect([view.orbit, view.tumbleOn]).toEqual([false, false]);
  });
  it("restores the new motion choice when the user interrupts the replay", () => {
    const { showcase, view } = setup(fourD);
    showcase.watch();
    showcase.motionChosen(true);
    showcase.cancel();
    expect(fourD ? view.tumbleOn : view.orbit).toBe(true);
  });
  it("reduced motion still reveals the cloud but leaves the view parked", () => {
    const { showcase, view } = setup(fourD);
    view.reduced = true;
    showcase.watch();
    expect(showcase.active).toBe(true);
    expect([view.orbit, view.tumbleOn]).toEqual([false, false]);
  });
});
it("a view change cannot strand a forced tumble", () => {
  const { showcase, view } = setup(true);
  showcase.watch();
  view.fourD = false;
  showcase.cancel();
  expect(view.tumbleOn).toBe(false);
});

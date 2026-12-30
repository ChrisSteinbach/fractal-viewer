import { createLiveDocument } from "./live-document";
import { initialState } from "./state-initial";
import type { AppState } from "./state-model";
import type { FourDPose } from "../view/four-d-view";

const camera = {
  target: [0, 0, 0] as [number, number, number],
  radius: 4,
  theta: 0,
  phi: 1,
};
const pose = { sliceOn: true } as unknown as FourDPose;

function setup(state: AppState, cloudIs4D: boolean, framesOnLanding = false) {
  const poseForDocument = vi.fn((shown?: FourDPose) => shown);
  const live = createLiveDocument({
    state: () => state,
    cameraPose: () => camera,
    cloudIs4D: () => cloudIs4D,
    fourDPose: () => pose,
    loadHints: () => ({ framesOnLanding, poseForDocument }),
  });
  return { live, poseForDocument };
}

/** A document whose own system is 4D. */
function fourD(): AppState {
  const state = initialState(false);
  return {
    ...state,
    transforms: state.transforms.map((t) => ({ ...t, w: { position: 0.3 } })),
  };
}

it("saves the scene with the camera it is looked at with", () => {
  const { live } = setup(initialState(false), false);
  expect(live.currentDocument().camera).toBe(camera);
});

it("saves no camera with a scene that will be framed when it lands", () => {
  const { live } = setup(initialState(false), false, true);
  expect(live.currentDocument().camera).toBeUndefined();
});

it("saves no 4D view with a flat scene, whatever cloud is on screen", () => {
  const { live, poseForDocument } = setup(initialState(false), true);
  expect(live.viewPose().fourD).toBeUndefined();
  expect(poseForDocument).not.toHaveBeenCalled();
});

it("saves the 4D view of a 4D scene", () => {
  const { live } = setup(fourD(), true);
  expect(live.viewPose().fourD).toBe(pose);
});

it("leaves the flat cloud's view out while the 4D one is on its way", () => {
  const { live, poseForDocument } = setup(fourD(), false);
  live.viewPose();
  expect(poseForDocument).toHaveBeenCalledWith(undefined);
});

import { CameraTween } from "../view/camera-tween";
import { createLiveCamera } from "./live-camera";
import { adaptiveSurfaceDetail, OrbitCamera } from "../view/orbit";
const bounds = {
  minX: -1,
  maxX: 3,
  minY: 0,
  maxY: 4,
  minZ: 2,
  maxZ: 6,
  minR: 0,
  maxR: 8,
};
const arrival = {
  count: 64,
  held: false,
  fit: true,
  track: false,
  emptyBounds: null,
  preset: null,
};

function setup() {
  const orbit = new OrbitCamera([5, 6, 7]);
  const tween = new CameraTween(
    orbit,
    () => 0,
    () => false,
  );
  const release = vi.fn();
  const camera = createLiveCamera({
    orbit,
    cameraTween: tween,
    aspect: () => 1.5,
    mode: () => "points",
    surfaceActive: () => false,
    release,
    attractorFramingBounds: () => bounds,
    scene: {
      invalidate: vi.fn(),
      surface: {
        setSurfaceZoomMagnification: (m) => adaptiveSurfaceDetail(8, m, null),
      },
    },
    ui: { flashToast: vi.fn(), setContinuousZoom: vi.fn() },
  });
  return { orbit, tween, camera, release };
}
describe("camera ownership on arrival", () => {
  it("a grab cancels tracking and a held camera rejects the late terminal fit", () => {
    const { camera, tween, release } = setup();
    camera.frameArrival({ ...arrival, track: true, fit: false });
    expect(tween.active).toBe(true);
    camera.cancelTween();
    expect(release).toHaveBeenCalledOnce();
    camera.frameArrival({ ...arrival, held: true });
    expect(tween.active).toBe(false);
  });
  it("an authored preset replaces the normal fit", () => {
    const { camera, tween } = setup();
    const preset = vi.fn();
    camera.frameArrival({ ...arrival, preset });
    expect(preset).toHaveBeenCalledOnce();
    expect(tween.active).toBe(false);
  });
  it("an empty cloud fits the construction rather than its empty sample", () => {
    const { camera, tween } = setup();
    camera.frameArrival({
      ...arrival,
      count: 0,
      emptyBounds: { ...bounds, maxX: 9 },
    });
    tween.finish();
    expect(camera.cameraPose().target).toEqual([4, 2, 4]);
  });
  it("a restored close-up cancels a glide and retains its optical zoom", () => {
    const { camera, orbit, tween } = setup();
    camera.frameArrival(arrival);
    const saved = { ...camera.cameraPose(), fov: 5, infiniteZoom: true };
    camera.applyCameraPose(saved);
    expect(tween.active).toBe(false);
    expect(camera.cameraPose()).toEqual(saved);
    expect(orbit.savedFraming).toBe(true);
  });

  it("a whole-scene fit ends the saved view's display framing", () => {
    const { camera, orbit } = setup();
    camera.applyCameraPose(camera.cameraPose());
    camera.frameArrival(arrival);
    expect(orbit.savedFraming).toBe(false);
  });
});

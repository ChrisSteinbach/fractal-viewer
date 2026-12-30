import type { SavedBlockView } from "./block-view";
import { BlockViews } from "./block-views";
import { FourDView } from "../view/four-d-view";
import { OrbitCamera } from "../view/orbit";
import { identityRotorPair, rotateInPlane, rotorMatrix } from "../view/rotor4";

function setUp() {
  const orbit = new OrbitCamera([0, 0, 5]);
  const fourDView = new FourDView();
  const scene = {
    applyCamera: vi.fn<(orbit: OrbitCamera) => void>(),
    fourDWSupport: vi.fn<(m?: number[]) => number>(() => 2),
    setRot4: vi.fn<(m: number[]) => void>(),
  };
  const cameraTween = { cancel: vi.fn() };
  const fourDTween = { cancel: vi.fn() };
  const onZoom = vi.fn();
  const onFourDArrived = vi.fn();
  const views = new BlockViews({
    orbit,
    fourDView,
    scene,
    cameraTween,
    fourDTween,
    onZoom,
    onFourDArrived,
  });
  return {
    cameraTween,
    fourDTween,
    fourDView,
    onFourDArrived,
    onZoom,
    orbit,
    scene,
    views,
  };
}

const camera: SavedBlockView["camera"] = {
  target: [0, 0, 0],
  radius: 9,
  theta: 0,
  phi: Math.PI / 2,
};
const turned = rotateInPlane(identityRotorPair(), "xw", 0.5);
const fourD: SavedBlockView["fourD"] = {
  pair: turned,
  sliceOn: true,
  sliceCenter: 0.5,
  sliceThickness: 0,
  sliceRelColor: false,
};

describe("a block's view on screen", () => {
  it("eases to the saved camera", () => {
    const { orbit, scene, views } = setUp();
    const view = views.create(false);
    views.glide(view, { camera });

    views.advance(view, 0, 0.5);
    expect(orbit.spherical.radius).toBeGreaterThan(5);
    expect(orbit.spherical.radius).toBeLessThan(9);
    views.advance(view, 0, 1);

    expect(orbit.spherical.radius).toBeCloseTo(9);
    expect(scene.applyCamera).toHaveBeenCalledTimes(2);
    expect(scene.applyCamera).toHaveBeenCalledWith(orbit);
  });

  it("takes over from the glide of a leg outside the block", () => {
    const { cameraTween, fourDTween, views } = setUp();
    const view = views.create(false);
    expect(cameraTween.cancel).not.toHaveBeenCalled();

    views.glide(view, { camera });

    expect(cameraTween.cancel).toHaveBeenCalledTimes(1);
    expect(fourDTween.cancel).toHaveBeenCalledTimes(1);
  });

  it("says when the lens moves, and only then", () => {
    const { onZoom, views } = setUp();
    const view = views.create(false);
    views.glide(view, { camera });
    views.advance(view, 0, 0.5);
    expect(onZoom).not.toHaveBeenCalled();

    views.glide(view, { camera: { ...camera, fov: 20 } });
    views.advance(view, 0, 0.5);
    expect(onZoom).toHaveBeenCalledTimes(1);
    // From one narrow lens to another.
    views.advance(view, 0, 0.8);

    expect(onZoom).toHaveBeenCalledTimes(2);
  });

  it("says when the zoom has no end any more", () => {
    const { onZoom, orbit, views } = setUp();
    const view = views.create(false);
    views.glide(view, {
      camera: { ...camera, fov: orbit.fov, infiniteZoom: true },
    });
    views.advance(view, 0, 1);
    expect(orbit.infiniteZoom).toBe(true);
    expect(onZoom).toHaveBeenCalledTimes(1);
  });
});

describe("a 4D block's view on screen", () => {
  it("turns, and says when it has arrived", () => {
    const { fourDView, onFourDArrived, scene, views } = setUp();
    const view = views.create(true);
    views.glide(view, { fourD });

    views.advance(view, 0, 0.5);
    expect(onFourDArrived).not.toHaveBeenCalled();
    views.advance(view, 0, 1);

    expect(onFourDArrived).toHaveBeenCalledTimes(1);
    const last = scene.setRot4.mock.lastCall?.[0] ?? [];
    rotorMatrix(turned).forEach((v, i) => expect(last[i]).toBeCloseTo(v));
    expect(fourDView.sliceCenter).toBeCloseTo(0.5);
  });

  it("gives the scene its turn without the tumble, by which a slice is measured", () => {
    const { fourDView, scene, views } = setUp();
    fourDView.tumbleOn = true;
    const view = views.create(true);

    views.advance(view, 10, 1);

    const still = rotorMatrix(identityRotorPair());
    const last = scene.setRot4.mock.lastCall?.[0] ?? [];
    still.forEach((v, i) => expect(last[i]).toBeCloseTo(v));
    expect(fourDView.matrix()).not.toEqual(still);
  });

  it("may outgrow the cloud with a leg, but not before one, and not in 3D", () => {
    const { views } = setUp();
    views.glide(views.create(false), { camera });
    expect(views.sliceOutgrewCloud).toBe(false);

    const view = views.create(true);
    expect(views.sliceOutgrewCloud).toBe(false);
    views.glide(view, { fourD });

    expect(views.sliceOutgrewCloud).toBe(true);
  });
});

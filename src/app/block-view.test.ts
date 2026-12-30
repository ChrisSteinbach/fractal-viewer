import { AUTO_ORBIT_RATE } from "./block-motion";
import { BlockView } from "./block-view";
import { FourDView, tumbleRotor } from "../view/four-d-view";
import type { FourDPose } from "../view/four-d-view";
import { OrbitCamera } from "../view/orbit";
import type { CameraPose } from "../view/orbit";
import { identityRotorPair, rotateInPlane, rotorMatrix } from "../view/rotor4";
import type { RotorPair } from "../view/rotor4";

const NEAR: CameraPose = {
  target: [0, 0, 0],
  radius: 3,
  theta: 0.2,
  phi: 1.2,
};
const FAR: CameraPose = {
  target: [1, -0.5, 0.25],
  radius: 12,
  theta: 0.7,
  phi: 1.6,
  roll: 0.3,
};

/** An orbit camera resting on `pose`, as an entry leg leaves it. */
function orbitAt(pose: CameraPose): OrbitCamera {
  const orbit = new OrbitCamera([0, 0, 5]);
  pose.target.forEach((v, axis) => (orbit.target[axis] = v));
  orbit.spherical.radius = pose.radius;
  orbit.spherical.theta = pose.theta;
  orbit.spherical.phi = pose.phi;
  return orbit;
}

const orbitState = (orbit: OrbitCamera): number[] => [
  ...orbit.target,
  orbit.spherical.radius,
  orbit.spherical.theta,
  orbit.spherical.phi,
  orbit.fov,
  orbit.roll,
];

function expectRotor(view: FourDView, pair: RotorPair): void {
  const expected = rotorMatrix(pair);
  view.matrix().forEach((v, k) => expect(v).toBeCloseTo(expected[k], 9));
}

const fourDPose = (over: Partial<FourDPose> = {}): FourDPose => ({
  pair: identityRotorPair(),
  sliceOn: true,
  sliceCenter: 0,
  sliceThickness: 0,
  sliceRelColor: false,
  ...over,
});

/** A 4D view resting on `pose`, over a cloud whose w-support is 2 under
 * every rotor. */
function fourDAt(pose: FourDPose): {
  view: FourDView;
  support: () => number;
} {
  const view = new FourDView();
  view.applyPose(pose);
  return { view, support: () => 2 };
}

describe("BlockView in 3D", () => {
  it("turns only the azimuth while no leg is gliding", () => {
    const orbit = orbitAt(NEAR);
    const view = new BlockView(orbit, null);

    view.advance(2, 0);

    expect(orbit.spherical.theta).toBeCloseTo(0.2 - 2 * AUTO_ORBIT_RATE);
    expect(orbit.spherical.radius).toBe(3);
    expect(orbit.spherical.phi).toBe(1.2);
    expect([...orbit.target]).toEqual([0, 0, 0]);
  });

  it("reaches the arriving keyframe's saved distance, target, tilt and roll", () => {
    const orbit = orbitAt(NEAR);
    const view = new BlockView(orbit, null);
    view.advance(1, 0);
    view.glideTo({ camera: FAR });

    view.advance(3, 1);

    expect(orbit.spherical.radius).toBe(12);
    expect([...orbit.target]).toEqual([1, -0.5, 0.25]);
    expect(orbit.spherical.phi).toBe(1.6);
    expect(orbit.roll).toBeCloseTo(0.3, 12);
  });

  it("reaches the saved azimuth turned by the motion so far", () => {
    const orbit = orbitAt(NEAR);
    const view = new BlockView(orbit, null);
    view.advance(1, 0);
    view.glideTo({ camera: FAR });

    view.advance(3, 1);

    expect(orbit.spherical.theta).toBeCloseTo(0.7 - 3 * AUTO_ORBIT_RATE, 12);
  });

  it("is between the two saved framings halfway through the leg", () => {
    const orbit = orbitAt(NEAR);
    const view = new BlockView(orbit, null);
    view.glideTo({ camera: FAR });

    view.advance(0, 0.5);

    expect(orbit.spherical.radius).toBeCloseTo(7.5);
    expect(orbit.target[0]).toBeCloseTo(0.5);
    expect(orbit.spherical.theta).toBeCloseTo(0.45);
  });

  it("keeps orbiting one way between keyframes saved from one angle", () => {
    const orbit = orbitAt(NEAR);
    const view = new BlockView(orbit, null);
    view.advance(4, 0);
    view.glideTo({ camera: { ...FAR, theta: NEAR.theta } });
    const thetas: number[] = [orbit.spherical.theta];

    for (let i = 1; i <= 10; i++) {
      view.advance(4 + i * 0.1, i / 10);
      thetas.push(orbit.spherical.theta);
    }

    thetas.slice(1).forEach((v, i) => expect(v).toBeLessThan(thetas[i]));
  });

  it("lands a moment on one view whatever frames came before it", () => {
    const sparse = orbitAt(NEAR);
    const dense = orbitAt(NEAR);
    const sparseView = new BlockView(sparse, null);
    const denseView = new BlockView(dense, null);
    sparseView.glideTo({ camera: FAR });
    denseView.glideTo({ camera: FAR });

    for (let i = 0; i < 60; i++) denseView.advance(i / 40, i / 80);
    denseView.advance(1.5, 0.75);
    sparseView.advance(1.5, 0.75);

    expect(orbitState(dense)).toEqual(orbitState(sparse));
  });

  it("glides the lens to a continuous-zoom keyframe and back", () => {
    const orbit = orbitAt(NEAR);
    const view = new BlockView(orbit, null);
    view.glideTo({ camera: { ...NEAR, fov: 10, infiniteZoom: true } });

    view.advance(0, 0.5);
    expect(orbit.fov).toBeCloseTo(35);
    expect(orbit.infiniteZoom).toBe(true);
    view.advance(0, 1);
    expect(orbit.fov).toBe(10);

    view.glideTo({ camera: NEAR });
    view.advance(0, 1);

    expect(orbit.fov).toBe(60);
    expect(orbit.infiniteZoom).toBe(false);
  });

  it("holds the block's framing for a keyframe saved without a camera", () => {
    const orbit = orbitAt(NEAR);
    const view = new BlockView(orbit, null);
    view.glideTo({});

    view.advance(1, 0.5);

    expect(orbit.spherical.radius).toBe(3);
    expect(orbit.spherical.theta).toBeCloseTo(0.2 - AUTO_ORBIT_RATE);
  });

  it("leaves from a keyframe's own view when it is held for no time", () => {
    const orbit = orbitAt(NEAR);
    const view = new BlockView(orbit, null);
    view.glideTo({ camera: FAR });
    view.advance(1, 0.9);

    // The next leg launches before the last one's landing frame.
    view.glideTo({ camera: NEAR });
    view.advance(1, 0);

    expect(orbit.spherical.radius).toBe(12);
    expect([...orbit.target]).toEqual([1, -0.5, 0.25]);
    expect(orbit.spherical.theta).toBeCloseTo(0.7 - AUTO_ORBIT_RATE, 12);
  });

  it("leaves from the framing a hand set during the hold", () => {
    const orbit = orbitAt(NEAR);
    const view = new BlockView(orbit, null);
    view.advance(1, 0);
    orbit.spherical.radius = 5;
    view.advance(2, 0);
    expect(orbit.spherical.radius).toBe(5);

    view.glideTo({ camera: FAR });
    view.advance(2, 0);

    expect(orbit.spherical.radius).toBe(5);
  });

  it("gives the camera to a hand that takes it mid-glide, still orbiting", () => {
    const orbit = orbitAt(NEAR);
    const view = new BlockView(orbit, null);
    view.glideTo({ camera: FAR });
    view.advance(1, 0.5);
    const theta = orbit.spherical.theta;

    view.releaseCamera();
    orbit.spherical.radius = 4;
    view.advance(2, 1);

    expect(orbit.spherical.radius).toBe(4);
    expect(orbit.spherical.theta).toBeCloseTo(theta - AUTO_ORBIT_RATE, 12);
  });
});

describe("BlockView in 4D", () => {
  const TURNED = rotateInPlane(identityRotorPair(), "xw", 0.8);

  it("tumbles the rotor and leaves the camera alone while no leg is gliding", () => {
    const orbit = orbitAt(NEAR);
    const fourD = fourDAt(fourDPose({ pair: TURNED }));
    const before = orbitState(orbit);
    const view = new BlockView(orbit, fourD);

    view.advance(2, 0);

    expectRotor(fourD.view, tumbleRotor(TURNED, 2));
    expect(orbitState(orbit)).toEqual(before);
  });

  it("reaches the saved camera exactly, azimuth included", () => {
    const orbit = orbitAt(NEAR);
    const view = new BlockView(orbit, fourDAt(fourDPose()));
    view.glideTo({ camera: FAR, fourD: fourDPose() });

    view.advance(5, 1);

    expect(orbit.spherical.radius).toBe(12);
    expect(orbit.spherical.theta).toBeCloseTo(0.7, 12);
    expect([...orbit.target]).toEqual([1, -0.5, 0.25]);
  });

  it("reaches the saved rotor turned by the tumble so far", () => {
    const fourD = fourDAt(fourDPose());
    const view = new BlockView(orbitAt(NEAR), fourD);
    view.advance(1, 0);
    view.glideTo({ fourD: fourDPose({ pair: TURNED }) });

    const landed = view.advance(3, 1);

    expect(landed).toBe(true);
    expectRotor(fourD.view, tumbleRotor(TURNED, 3));
  });

  it("names the rotor without the tumble, glide included", () => {
    const fourD = fourDAt(fourDPose());
    const view = new BlockView(orbitAt(NEAR), fourD);
    view.glideTo({ fourD: fourDPose({ pair: TURNED }) });

    view.advance(3, 1);

    const base = new FourDView();
    base.applyPose(fourDPose({ pair: view.baseRotor ?? undefined }));
    expectRotor(base, TURNED);
  });

  it("lands on the saved slice verbatim, its world plane included", () => {
    const fourD = fourDAt(fourDPose({ sliceCenter: 0.1, sliceW: 0.2 }));
    const view = new BlockView(orbitAt(NEAR), fourD);
    const saved = fourDPose({
      sliceCenter: 0.5,
      sliceW: 3,
      sliceThickness: 0.2,
      sliceRelColor: true,
    });
    view.glideTo({ fourD: saved });

    view.advance(1, 1);

    const { pair: _turned, ...slice } = fourD.view.pose();
    const { pair: _saved, ...expected } = saved;
    expect(slice).toEqual(expected);
  });

  it("sweeps the slice between the two keyframes' world planes", () => {
    const fourD = fourDAt(fourDPose({ sliceCenter: 0.1, sliceW: 0.2 }));
    const view = new BlockView(orbitAt(NEAR), fourD);
    view.glideTo({ fourD: fourDPose({ sliceCenter: 0.5, sliceW: 3 }) });

    view.advance(0, 0.5);

    expect(fourD.view.sliceW).toBeCloseTo(1.6);
  });

  it("reads a keyframe that names no world plane on the block's own cloud", () => {
    const fourD = fourDAt(fourDPose({ sliceCenter: 0.5 }));
    const view = new BlockView(orbitAt(NEAR), fourD);
    view.glideTo({ fourD: fourDPose({ sliceCenter: -0.5 }) });

    // Support 2: from the plane at 1 to the plane at -1.
    view.advance(0, 0.25);

    expect(fourD.view.sliceW).toBeCloseTo(0.5);
  });

  it("sweeps the point the slice is measured from along with it", () => {
    const fourD = fourDAt(fourDPose({ sliceAnchor: [0, 0, 0, 0.4] }));
    const view = new BlockView(orbitAt(NEAR), fourD);
    const saved = fourDPose({ sliceAnchor: [0, 0.2, 0, 0] });
    view.glideTo({ fourD: saved });

    view.advance(0, 0.5);
    const middle = fourD.view.sliceAnchor;
    view.advance(1, 1);

    expect(middle).toEqual([0, 0.1, 0, 0.2]);
    expect(fourD.view.sliceAnchor).toEqual([0, 0.2, 0, 0]);
  });

  it("keeps tumbling from where a hand on the rotor or slice took over", () => {
    const fourD = fourDAt(fourDPose({ sliceCenter: 0 }));
    const view = new BlockView(orbitAt(NEAR), fourD);
    view.glideTo({ fourD: fourDPose({ pair: TURNED, sliceCenter: 0.8 }) });
    view.advance(1, 0.5);
    const base = view.baseRotor;

    view.releaseFourD();
    fourD.view.sliceCenter = -0.3;
    view.advance(2, 1);

    expect(fourD.view.sliceCenter).toBe(-0.3);
    expect(base).not.toBeNull();
    if (base !== null) expectRotor(fourD.view, tumbleRotor(base, 2));
  });

  it("leaves from a keyframe's own rotor and slice when it is held for no time", () => {
    const fourD = fourDAt(fourDPose());
    const view = new BlockView(orbitAt(NEAR), fourD);
    view.glideTo({
      fourD: fourDPose({ pair: TURNED, sliceCenter: 0.5, sliceW: 1 }),
    });
    view.advance(1, 0.9);

    view.glideTo({ fourD: fourDPose() });
    view.advance(1, 0);

    expectRotor(fourD.view, tumbleRotor(TURNED, 1));
    expect(fourD.view.sliceW).toBeCloseTo(1);
  });
});

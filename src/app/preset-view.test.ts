import { rotationMatrix4 } from "../fractal/affine4";
import { finiteSolidBoundingRadius } from "../fractal/finite-solid";
import { PRESET_VIEWS, type PresetFourDView } from "../fractal/presets";
import { packSurfaceGpuParamsFinite4 } from "../fractal/surface-de-gpu";
import type { Bounds4, Vec4 } from "../fractal/types";
import { MIN_RADIUS, sphericalToCartesian } from "./orbit";
import {
  presetCameraPose,
  presetFourDPose,
  presetRotorPair,
} from "./preset-view";
import {
  identityRotorPair,
  rotateInPlane,
  rotatedW,
  rotorMatrix,
  wSupport,
} from "./rotor4";

const CENTRED: Vec4 = [0, 0, 0, 0];

describe("presetCameraPose", () => {
  it.each(["glassMenger", "glassMenger4"] as const)(
    "%s opens at the accepted dielectric study camera",
    (preset) => {
      const pose = presetCameraPose(PRESET_VIEWS[preset]!);
      const offset = sphericalToCartesian(pose);
      const eye = pose.target.map(
        (component, axis) => component + offset[axis],
      );
      [2.1, 1.4, 3.2].forEach((component, axis) => {
        expect(eye[axis]).toBeCloseTo(component, 12);
      });
      expect(pose.target).toEqual([0, 0, 0]);
      expect(Math.tan((pose.fov! * Math.PI) / 360)).toBeCloseTo(0.39, 12);
    },
  );

  it("places the camera exactly at the authored eye when it is far enough from the target", () => {
    const pose = presetCameraPose({
      camera: { eye: [0.4, 1.6, 0.5], target: [0, 0, 0], fov: 62 },
    });
    const offset = sphericalToCartesian(pose);
    expect(pose.target).toEqual([0, 0, 0]);
    expect(pose.target[0] + offset[0]).toBeCloseTo(0.4, 12);
    expect(pose.target[1] + offset[1]).toBeCloseTo(1.6, 12);
    expect(pose.target[2] + offset[2]).toBeCloseTo(0.5, 12);
    expect(pose.fov).toBe(62);
  });

  it("pushes the pivot out along the line of sight for an interior eye closer than the orbit minimum, keeping eye and direction", () => {
    const eye = [0.15, 0.3, 0.1] as const;
    const target = [-0.2, -0.3, 0.1] as const;
    const pose = presetCameraPose({
      camera: { eye: [...eye], target: [...target], fov: 81 },
    });
    expect(pose.radius).toBe(MIN_RADIUS);
    const offset = sphericalToCartesian(pose);
    const cam = pose.target.map((t, i) => t + offset[i]);
    for (let i = 0; i < 3; i++) expect(cam[i]).toBeCloseTo(eye[i], 12);
    const authored = target.map((t, i) => t - eye[i]);
    const len = Math.hypot(...authored);
    for (let i = 0; i < 3; i++) {
      expect(-offset[i] / pose.radius).toBeCloseTo(authored[i] / len, 12);
    }
  });
});

describe("presetFourDPose", () => {
  const bounds: Bounds4 = {
    minX: -1.2,
    maxX: 1.2,
    minY: -1.1,
    maxY: 1.3,
    minZ: -1,
    maxZ: 1,
    minW: -0.8,
    maxW: 0.8,
  };

  it("composes the plane rotations in the order listed", () => {
    const pair = presetRotorPair({
      rotation: [
        ["xw", 0.4],
        ["yw", 0.3],
      ],
      w0: 0,
    });
    const expected = rotateInPlane(
      rotateInPlane(identityRotorPair(), "xw", 0.4),
      "yw",
      0.3,
    );
    expect(pair).toEqual(expected);
  });

  it("normalizes a world w0 so the tracer's own conversion lands back on it", () => {
    const fourD = {
      rotation: [
        ["xw", 0.4],
        ["zw", 0.2],
      ] as const,
      w0: 0.1545,
    };
    const pose = presetFourDPose(fourD, bounds, CENTRED);
    // scene.ts's setSurface4View: w0 = sliceCenter · wSupport(rotor, half).
    const half = [1.2, 1.2, 1, 0.8] as [number, number, number, number];
    const world = pose.sliceCenter * wSupport(rotorMatrix(pose.pair), half);
    expect(world).toBeCloseTo(0.1545, 12);
  });

  it("turns the slice window on at zero thickness", () => {
    const pose = presetFourDPose({ rotation: [], w0: 0.2 }, bounds, CENTRED);
    expect(pose.sliceOn).toBe(true);
    expect(pose.sliceThickness).toBe(0);
    expect(pose.sliceCenter).toBeCloseTo(0.25, 12);
  });

  it("clamps a slice past the cloud's support to the slider's domain", () => {
    const pose = presetFourDPose({ rotation: [], w0: -2 }, bounds, CENTRED);
    expect(pose.sliceCenter).toBe(-1);
  });
});

// ---------------------------------------------------------------------------
// The preset's authored `w0` is a WORLD hyperplane, and presetFourDPose now
// carries it through as FourDPose.sliceW beside this cloud's normalized
// reading of it. Two sessions sample differently-seeded clouds, so the
// normalized readings differ while the plane must not.
// ---------------------------------------------------------------------------

describe("presetFourDPose world slice", () => {
  const fourD: PresetFourDView = { rotation: [["xw", 0.3]], w0: 0.1 };
  const bounds = (h: [number, number, number, number]): Bounds4 => ({
    minX: -h[0],
    maxX: h[0],
    minY: -h[1],
    maxY: h[1],
    minZ: -h[2],
    maxZ: h[2],
    minW: -h[3],
    maxW: h[3],
  });

  it("packs the glass hyper-Menger's accepted world-to-intrinsic pose and nonzero slice", () => {
    const pose = presetFourDPose(
      PRESET_VIEWS.glassMenger4!.fourD!,
      bounds([0.75, 0.75, 0.75, 0.75]),
      CENTRED,
    );
    const packed = new DataView(
      packSurfaceGpuParamsFinite4(
        { rotor: rotorMatrix(pose.pair), w0: pose.sliceW!, sliceHalfW: 0 },
        { itemCount: 1 },
        2,
        finiteSolidBoundingRadius(4),
      ),
    );
    // The study applies this matrix directly; the app's packer transposes
    // its view rotor. Copying the study's angles into the view would invert
    // the wrong matrix and produce a different slice.
    const studyRows = rotationMatrix4({ xw: 0.57, yw: -0.31 });
    for (let i = 0; i < 16; i++) {
      expect(packed.getFloat32(208 + 4 * i, true)).toBeCloseTo(studyRows[i], 7);
    }
    expect(pose.sliceW).toBe(0.18);
    expect(packed.getFloat32(416, true)).toBe(Math.fround(0.18));
  });

  it("carries the authored world w0 through untouched", () => {
    const pose = presetFourDPose(fourD, bounds([1.2, 1.1, 1, 0.9]), CENTRED);

    expect(pose.sliceW).toBe(0.1);
  });

  it("names one hyperplane across two differently sampled clouds", () => {
    const halfA: [number, number, number, number] = [1.2, 1.1, 1, 0.9];
    const halfB: [number, number, number, number] = [1.27, 1.04, 0.93, 0.97];

    const a = presetFourDPose(fourD, bounds(halfA), CENTRED);
    const b = presetFourDPose(fourD, bounds(halfB), CENTRED);

    // Different clouds, so the sliders sit at different normalized centres...
    expect(a.sliceCenter).not.toBe(b.sliceCenter);
    // ...on the same world plane, which is what the document carries.
    expect(a.sliceW).toBe(b.sliceW);
    const supportA = wSupport(rotorMatrix(a.pair), halfA);
    const supportB = wSupport(rotorMatrix(b.pair), halfB);
    expect(a.sliceCenter * supportA).toBeCloseTo(0.1, 12);
    expect(b.sliceCenter * supportB).toBeCloseTo(0.1, 12);
  });

  it("lands on the authored world plane when the cloud's middle is off the origin", () => {
    const middle: Vec4 = [0.2, 0, 0, 0.35];

    const pose = presetFourDPose(fourD, bounds([1.2, 1.1, 1, 0.9]), middle);

    expect(pose.sliceAnchor).toEqual(middle);
    const zero = rotatedW(rotorMatrix(pose.pair), middle);
    expect(zero + pose.sliceW!).toBeCloseTo(0.1, 12);
  });
});

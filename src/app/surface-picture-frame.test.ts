import type { Preset } from "../examples/presets-catalog";
import type { FourDPose } from "../view/four-d-view";
import { fromSnapshot, toSnapshot, type SceneSnapshot } from "./scene-snapshot";
import { presetLoadState } from "./preset-load";
import { identityRotorPair } from "../view/rotor4";
import { initialState } from "./state-initial";
import { surfacePictureFrame, surfaceShows } from "./surface-picture-frame";

const VIEW = { width: 1600, height: 800 };

const sceneOf = (
  preset: Preset,
  changes: Partial<SceneSnapshot> = {},
): SceneSnapshot => ({
  ...toSnapshot(presetLoadState(initialState(false), preset)),
  ...changes,
});
const frameOf = (scene: SceneSnapshot) =>
  surfacePictureFrame(fromSnapshot(scene, initialState(false)), scene, {
    pixels: 60,
    view: VIEW,
  });

const POSE: FourDPose = {
  pair: identityRotorPair(),
  sliceOn: false,
  sliceCenter: 0,
  sliceThickness: 0,
  sliceRelColor: false,
};

describe("whether Surface shows a scene", () => {
  it.each<[Preset, boolean | "alone"]>([
    ["sierpinski", true],
    ["pentatope", true],
    ["mengerCarve", true],
    ["mengerCarve4", true],
    ["sphairaOrb", true],
    ["sphairaOrb4", true],
    ["tiledOctahedron", true],
    ["barnsley", false],
    // Points has only stray dots of these.
    ["mandelbulbClassic", "alone"],
    ["mandelboxClassic", "alone"],
    ["mandelboxBrick", "alone"],
  ])("%s: %s", (preset, shows) => {
    expect(surfaceShows(sceneOf(preset))).toBe(shows);
  });

  it("not a balloon where the shape has no end", () => {
    for (const preset of ["mirroredLattice", "mirroredLattice4"] as const) {
      expect(surfaceShows(sceneOf(preset))).toBe(true);
      expect(surfaceShows(sceneOf(preset, { balloonEcho: true }))).toBe(false);
    }
  });
});

describe("the frame that a Surface picture is made of", () => {
  it.each([
    ["sierpinski", "ifs", false],
    ["pentatope", "ifs4", true],
    ["mandelboxClassic", "escape", false],
    ["mandelboxBrick", "escape4", true],
    ["mandelbulbClassic", "bulb", false],
    ["mengerCarve", "menger", false],
    ["mengerCarve4", "menger4", true],
    ["sphairaOrb", "sphairahedron", false],
    ["sphairaOrb4", "sphairahedron4", true],
  ] as const)("draws %s as %s", (preset, kind, fourD) => {
    const frame = frameOf(sceneOf(preset))!;
    expect(frame.system.target.kind).toBe(kind);
    expect(frame.spec.view4 !== undefined).toBe(fourD);
    expect(frame.spec.maxDepth).toBeGreaterThan(0);
  });

  it("is none where Surface refuses the scene", () => {
    expect(frameOf(sceneOf("barnsley"))).toBeNull();
  });

  it("is seen by the camera that the scene was saved with", () => {
    const camera = {
      target: [0, 0, 0],
      radius: 4,
      theta: 0,
      phi: 1.2,
    } as const;
    const { spec } = frameOf(
      sceneOf("sierpinski", { camera: { ...camera, target: [0, 0, 0] } }),
    )!;
    expect(Math.hypot(...spec.camPos)).toBeCloseTo(4);
    const toTarget = spec.camPos.map((v) => -v / 4);
    spec.camForward.forEach((v, axis) => {
      expect(v).toBeCloseTo(toTarget[axis]);
    });
    // The middle square of a canvas twice as wide as it is high.
    expect(spec.bgExtent).toEqual([120, 60]);
    expect(spec.bgOffset).toEqual([30, 0]);
  });

  it("cuts a 4D shape where its saved view does, as thick as that says", () => {
    const cut = (changes: Partial<FourDPose>) =>
      frameOf(sceneOf("pentatope", { fourD: { ...POSE, ...changes } }))!.spec
        .view4!;
    expect(cut({}).w0).toBeCloseTo(0);
    expect(cut({}).sliceHalfW).toBe(0);
    const half = cut({ sliceOn: true, sliceCenter: 0.5, sliceThickness: 0.2 });
    expect(half.w0).toBeGreaterThan(0);
    expect(half.sliceHalfW).toBeGreaterThan(0);
  });

  it.each(["sierpinski", "pentatope"] as const)(
    "has what the scene puts around %s",
    (preset) => {
      const plain = frameOf(sceneOf(preset))!.spec;
      expect(plain.balloon).toBeUndefined();
      expect(plain.groundPlane).toBeUndefined();
      const full = frameOf(
        sceneOf(preset, {
          balloonEcho: true,
          fogDensity: 0.4,
          background: {
            mode: "custom",
            custom: { top: [1, 0, 0], bottom: [0, 0, 1] },
          },
        }),
      )!.spec;
      expect(full.balloon!.far).toBeGreaterThan(full.balloon!.R);
      expect(full.fogDensity).toBe(0.4);
      expect(full.bgTop).toEqual([1, 0, 0]);
      const floored = frameOf(sceneOf(preset, { groundPlane: true }))!.spec;
      expect(floored.groundPlane).toBeDefined();
    },
  );
});

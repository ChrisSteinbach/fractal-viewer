import { findSlotCapacityOverflow } from "../fractal/flame-gpu";
import { PRESET_NAMES } from "../fractal/presets";
import { glassCamera } from "../fractal/glass-optics";
import { glassCoreZoom } from "../fractal/glass-core";
import { glassDocumentRefusal, glassSystem, GlassView } from "./glass-view";
import { glassShapeKey } from "./glass-compute";
import { decodeScene, encodeScene, fromSnapshot, toSnapshot } from "./persist";
import { presetLoadState } from "./preset-load";
import { initialState, setGlass, setRenderMode } from "./state";
import { sanitizeMotionSpeed } from "./timeline";

describe("Glass documents", () => {
  it("admits 54 map presets, including all 15 explorer-only attractors", () => {
    const admitted = PRESET_NAMES.filter(
      (preset) =>
        glassDocumentRefusal(presetLoadState(initialState(true), preset)) ===
        null,
    );
    expect(admitted).toHaveLength(54);
    expect(admitted).toEqual(
      expect.arrayContaining([
        "barnsley",
        "curling",
        "radiolarian",
        "swirl",
        "dyedSpiral",
        "julia",
        "juliaDust",
        "juliaIsland",
        "juliaSnowflake",
        "juliaPinwheel",
        "mandelbox",
        "hyperfern",
        "hopfBloom",
        "juliaStrata",
        "pentatopePinwheel",
      ]),
    );
    expect(PRESET_NAMES.length - admitted.length).toBe(40);
  });

  it("finds no variation slot overflow in the preset catalog", () => {
    for (const preset of PRESET_NAMES) {
      const state = presetLoadState(initialState(true), preset);
      expect(
        findSlotCapacityOverflow([
          ...state.transforms.map((map) => map.variations),
          state.finalTransform?.variations,
        ]),
        preset,
      ).toBeNull();
    }
  });

  it("preserves authored settings and drops each default independently", () => {
    const initial = initialState(true);
    const edited = setGlass(setRenderMode(initial, "glass"), {
      look: "colored",
      thickness: 8,
      smoothness: 23,
      colorStrength: 55,
      surroundings: "scene",
    });
    const wire = encodeScene(toSnapshot(edited));
    const decoded = decodeScene(wire)!;
    expect(decoded.glass).toEqual({
      look: "colored",
      smoothness: 23,
      colorStrength: 55,
      surroundings: "scene",
    });
    expect(fromSnapshot(decoded, initial).renderMode).toBe("points");
    const reset = setGlass(edited, {
      look: "clear",
      thickness: 8,
      smoothness: 45,
      colorStrength: 70,
      surroundings: "studio",
    });
    const classic = encodeScene(toSnapshot(initial));
    expect(encodeScene(toSnapshot(reset))).toBe(classic);
    const restored = fromSnapshot(decodeScene(classic)!, edited);
    expect(encodeScene(toSnapshot(restored))).toBe(classic);
  });

  it("round-trips Sealed with its own default coat and an explicit thinner coat", () => {
    const scene = initialState(true);
    const sealed = setGlass(scene, { look: "sealed", thickness: 9 });
    expect(decodeScene(encodeScene(toSnapshot(sealed)))?.glass).toEqual({
      look: "sealed",
    });
    const thinner = setGlass(sealed, { look: "sealed", thickness: 8 });
    expect(decodeScene(encodeScene(toSnapshot(thinner)))?.glass).toEqual({
      look: "sealed",
      thickness: 8,
    });
  });

  it("keeps Sealed's camera outside the core without changing its magnification", () => {
    const view = new GlassView();
    const scene = setGlass(presetLoadState(initialState(true), "menger"), {
      look: "sealed",
    });
    const target: [number, number, number] = [0, 0, 0];
    const camera = glassCamera([0, 0, 0.1], target, [0, 1, 0], 45);
    const picture = view.picture(scene, null, camera, 320, 240, false);
    expect(picture.frame.camera.eye[2]).toBeGreaterThan(picture.ball.extent);
    expect(
      glassCoreZoom(picture.ball.extent, target, picture.frame.camera),
    ).toBeCloseTo(glassCoreZoom(picture.ball.extent, target, camera));
  });

  it("keeps the captured focus when the live orbit target is panned", () => {
    const target: [number, number, number] = [0, 0, 0];
    const camera = glassCamera([0, 0, 3], target, [0, 1, 0], 45);
    target[0] = 0.5;
    expect(camera.target).toEqual([0, 0, 0]);
  });

  it("keeps the skin through camera, tint and surroundings changes", () => {
    const view = new GlassView();
    const scene = initialState(true);
    const camera = glassCamera([0, 0, 5], [0, 0, 0], [0, 1, 0], 45);
    const first = view.picture(scene, null, camera, 320, 240, false);
    const look = setGlass(scene, { look: "colored", surroundings: "scene" });
    const next = view.picture(
      look,
      null,
      { ...camera, tanHalfFov: 0.6 },
      240,
      180,
      false,
    );
    expect(next.ball).toBe(first.ball);
    expect(glassShapeKey(next)).toBe(glassShapeKey(first));
    const thicker = view.picture(
      setGlass(look, { thickness: 12 }),
      null,
      camera,
      320,
      240,
      false,
    );
    expect(glassShapeKey(thicker)).not.toBe(glassShapeKey(first));
  });

  it("changes the skin on a new fourth-axis slice", () => {
    const view = new GlassView();
    const scene = presetLoadState(initialState(true), "tesseract");
    expect(glassSystem(scene).fourD).toBe(true);
    const camera = glassCamera([0, 0, 5], [0, 0, 0], [0, 1, 0], 45);
    const pose = {
      rotor: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
      slice: 0,
    };
    const first = view.picture(scene, pose, camera, 320, 240, false);
    const next = view.picture(
      scene,
      { ...pose, slice: 0.15 },
      camera,
      320,
      240,
      false,
    );
    expect(next.ball).toBe(first.ball);
    expect(glassShapeKey(next)).not.toBe(glassShapeKey(first));
  });

  it("keeps Glass keyframes in the ordinary Points morph path", () => {
    expect(sanitizeMotionSpeed("glass", 1)).toBeUndefined();
  });
});

import { rotationMatrix4 } from "../fractal/affine4";
import { buildColorModeLUT } from "../fractal/color";
import { findSlotCapacityOverflow } from "../fractal/flame-gpu-lanes";
import { PRESET_NAMES } from "../fractal/presets-catalog";
import { glassCamera } from "../fractal/glass-optics";
import { glassCoreZoom } from "../fractal/glass-core";
import { resolveSphairahedron } from "../fractal/sphairahedron";
import { glassDocumentRefusal, glassSystem, GlassView } from "./glass-view";
import { glassFamily } from "./glass-source";
import { glassUsesExactSpheres } from "./surface-optics-backend";
import { glassShapeKey } from "./glass-compute";
import { decodeScene, encodeScene } from "./persist";
import { fromSnapshot, toSnapshot } from "./scene-snapshot";
import { presetLoadState } from "./preset-load";
import { initialState } from "./state-initial";
import { setGlass } from "./state-renderers";
import { setRenderMode, systemIsNonFlat } from "./state-view";
import { displayedIsNonFlat } from "./on-screen";
import { sanitizeMotionSpeed } from "./timeline";

describe("Glass documents", () => {
  it("admits every preset, including the explorer-only attractors", () => {
    const routes = PRESET_NAMES.map((preset) => {
      const state = presetLoadState(initialState(true), preset);
      expect(glassDocumentRefusal(state), preset).toBeNull();
      const route = glassUsesExactSpheres(state.sphereInversion)
        ? "exact"
        : glassFamily(state)
          ? "formula"
          : "points";
      return { preset, route };
    });
    const pointPresets = routes
      .filter(({ route }) => route === "points")
      .map(({ preset }) => preset);
    expect(pointPresets).toHaveLength(55);
    expect(routes.filter(({ route }) => route === "formula")).toHaveLength(29);
    expect(routes.filter(({ route }) => route === "exact")).toHaveLength(10);
    expect(pointPresets).toEqual(
      expect.arrayContaining([
        "barnsley",
        "curling",
        "radiolarian",
        "swirl",
        "glassSwirl",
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

  it.each(["sphairaQuasisphere", "sphairaOrb4"] as const)(
    "sizes the glass on %s itself, not on its mirror spheres",
    (preset) => {
      const scene = presetLoadState(initialState(true), preset);
      const { ball } = new GlassView().formulaFor(scene)!;
      const resolved = resolveSphairahedron(scene.sphairahedron!);
      if (!resolved.ok) throw new Error(resolved.reasons.join());
      expect(ball.radius).toBeLessThan(resolved.construction.bound.radius / 4);
      expect(ball.extent).toBe(ball.radius);
    },
  );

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

  it("rebuilds formula seeds for color and slice changes using one intrinsic bound", () => {
    const view = new GlassView();
    const scene = presetLoadState(initialState(true), "mengerCarve4");
    const rotor = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    const camera = glassCamera([0, 0, 5], [0, 0, 0], [0, 1, 0], 45);
    const first = view.picture(
      scene,
      { rotor, slice: 0 },
      camera,
      320,
      240,
      false,
    );
    const sliced = view.picture(
      scene,
      { rotor, slice: 0.1 },
      camera,
      320,
      240,
      false,
    );
    const colored = view.picture(
      {
        ...scene,
        surface: { ...scene.surface, colorSource: "height" },
      },
      { rotor, slice: 0 },
      camera,
      320,
      240,
      false,
    );
    expect(first.formula?.fourD).toBe(true);
    expect(first.ball).toEqual({ center: [0, 0, 0, 0], radius: 2, extent: 2 });
    expect(sliced.ball).toBe(first.ball);
    expect(glassShapeKey(sliced)).not.toBe(glassShapeKey(first));
    expect(glassShapeKey(colored)).not.toBe(glassShapeKey(first));
  });

  it("gives a Mandelbulb its formula dimension when the placeholder has a point lift", () => {
    const scene = {
      ...presetLoadState(initialState(true), "mandelbulbClassic"),
      renderMode: "glass" as const,
      depthLift: { w: 0.5 },
    };
    expect(systemIsNonFlat(scene)).toBe(true);
    expect(displayedIsNonFlat(scene)).toBe(false);
  });

  it("colors a point skin with the shared ramp only once a source is chosen", () => {
    const view = new GlassView();
    const scene = presetLoadState(initialState(true), "swirl");
    const camera = glassCamera([0, 0, 5], [0, 0, 0], [0, 1, 0], 45);
    const classic = view.picture(scene, null, camera, 320, 240, false);
    expect(classic.pointColor).toBeUndefined();
    const ramp = {
      ...setGlass(scene, { look: "colored", colorSource: "height" }),
      rampPaletteId: "dusk" as const,
    };
    const height = view.picture(ramp, null, camera, 320, 240, false);
    const lut = buildColorModeLUT("height", ramp.colorGamma, "dusk");
    expect(height.pointColor?.source.mode).toBe("height");
    expect(height.pointColor?.palette).toHaveLength(256);
    expect(height.pointColor?.palette[255]).toEqual(Array.from(lut.slice(765)));
    expect(height.ball).toBe(classic.ball);
    expect(glassShapeKey(height)).not.toBe(glassShapeKey(classic));
    const contrast = view.picture(
      { ...ramp, colorGamma: 2 },
      null,
      camera,
      320,
      240,
      false,
    );
    expect(glassShapeKey(contrast)).not.toBe(glassShapeKey(height));
  });

  it("keeps a 4D point ramp through a turn and a slice change", () => {
    const view = new GlassView();
    const scene = setGlass(presetLoadState(initialState(true), "tesseract"), {
      look: "sealed",
      colorSource: "radius",
    });
    const camera = glassCamera([0, 0, 5], [0, 0, 0], [0, 1, 0], 45);
    const first = view.picture(
      scene,
      { rotor: rotationMatrix4({}), slice: 0 },
      camera,
      320,
      240,
      false,
    );
    const turned = view.picture(
      scene,
      { rotor: rotationMatrix4({ xw: 0.3 }), slice: 0.1 },
      camera,
      320,
      240,
      false,
    );
    expect(first.pointColor?.source.mode).toBe("radius");
    expect(turned.pointColor).toEqual(first.pointColor);
  });

  it("colors a map scene's orbit by Surface's trap values, Color speed and depth", () => {
    const view = new GlassView();
    const loaded = presetLoadState(initialState(true), "menger");
    const scene = setGlass(
      { ...loaded, surface: { ...loaded.surface, colorSpeed: 0.3 } },
      { look: "colored", colorSource: "palette" },
    );
    const camera = glassCamera([0, 0, 5], [0, 0, 0], [0, 1, 0], 45);
    const { pointColor } = view.picture(scene, null, camera, 320, 240, false);
    const source = pointColor?.source;
    if (!source || !("steps" in source)) throw new Error("no orbit source");
    expect(source.decay).toBe(0.3);
    expect(source.steps).toBe(9);
    expect(source.values).toEqual(
      scene.transforms.map((_, i) => i / (scene.transforms.length - 1)),
    );
    expect(pointColor?.palette).toHaveLength(256);
  });

  it("keeps a 4D map scene's orbit rings through a turn", () => {
    const view = new GlassView();
    const scene = setGlass(presetLoadState(initialState(true), "tesseract"), {
      look: "sealed",
      colorSource: "rings",
    });
    const camera = glassCamera([0, 0, 5], [0, 0, 0], [0, 1, 0], 45);
    const first = view.picture(
      scene,
      { rotor: rotationMatrix4({}), slice: 0 },
      camera,
      320,
      240,
      false,
    );
    const turned = view.picture(
      scene,
      { rotor: rotationMatrix4({ xw: 0.3 }), slice: 0.1 },
      camera,
      320,
      240,
      false,
    );
    expect(first.pointColor?.source.center).toEqual([0, 0, 0, 0]);
    expect(turned.pointColor).toEqual(first.pointColor);
  });

  it("round-trips the point color source and drops By Transform", () => {
    const scene = setGlass(initialState(true), { colorSource: "radius" });
    expect(decodeScene(encodeScene(toSnapshot(scene)))?.glass).toEqual({
      colorSource: "radius",
    });
    const back = setGlass(scene, { colorSource: "transform" });
    expect(encodeScene(toSnapshot(back))).toBe(
      encodeScene(toSnapshot(initialState(true))),
    );
  });

  it("keeps Glass keyframes in the ordinary Points morph path", () => {
    expect(sanitizeMotionSpeed("glass", 1)).toBeUndefined();
  });
});

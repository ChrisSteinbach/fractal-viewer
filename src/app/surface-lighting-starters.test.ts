import { estimateBalloonDistance } from "../distance/balloon-de";
import { buildBalloon } from "../bounds/balloon-ball";
import { buildSurfaceDE } from "../distance/surface-de-build";
import { estimateDistanceRefined } from "../distance/surface-de";
import { buildSurfaceDE4 } from "../distance/surface-de-build-4d";
import { estimateDistance4Refined } from "../distance/surface-de-4d";
import type { Vec3, Vec4 } from "../shape/vec";
import { sphericalToCartesian, type CameraPose } from "../view/orbit";
import { decodeScene, encodeScene } from "./persist";
import { fromSnapshot } from "./scene-snapshot";
import { rotorMatrix } from "../view/rotor4";
import { initialState } from "./state-initial";
import { sceneIsNonFlat } from "./state-view";
import {
  createSurfaceLightingStarter,
  SURFACE_LIGHTING_STARTERS,
  surfaceLightingStarterTip,
} from "./surface-lighting-starters";

function eyeOf(camera: CameraPose): Vec3 {
  const offset = sphericalToCartesian(camera);
  return [
    offset[0] + camera.target[0],
    offset[1] + camera.target[1],
    offset[2] + camera.target[2],
  ];
}

describe("the ready-made scenes", () => {
  it.each(SURFACE_LIGHTING_STARTERS)(
    "opens $label in real light, with a look of its own",
    ({ id }) => {
      const scene = createSurfaceLightingStarter(id);

      expect(scene.surface.realLight).toBeDefined();
      expect(scene.composedLook).toBe(true);
      expect(scene.camera).toBeDefined();
      expect(scene.showGuides).toBe(false);
    },
  );

  it.each(SURFACE_LIGHTING_STARTERS)(
    "says in the menu whether $label is four-dimensional",
    ({ id, label }) => {
      const scene = createSurfaceLightingStarter(id);
      const nonFlat = sceneIsNonFlat(fromSnapshot(scene, initialState(true)));

      expect(label.endsWith("(4D)")).toBe(nonFlat);
      expect(scene.fourD !== undefined).toBe(nonFlat);
    },
  );

  it.each(SURFACE_LIGHTING_STARTERS)(
    "shares $label as a link without losing its view or light",
    ({ id }) => {
      const scene = createSurfaceLightingStarter(id);

      const opened = decodeScene(encodeScene(scene))!;

      expect(opened.surface.realLight).toEqual(scene.surface.realLight);
      expect(opened.surface.lighting).toEqual(scene.surface.lighting);
      expect(opened.surface.focus).toEqual(scene.surface.focus);
      expect(opened.composedLook).toBe(true);
      expect(opened.fourD).toEqual(scene.fourD);
      const [eye, before] = [eyeOf(opened.camera!), eyeOf(scene.camera!)];
      for (let i = 0; i < 3; i++) expect(eye[i]).toBeCloseTo(before[i], 8);
      expect(opened.camera!.fov).toBeCloseTo(scene.camera!.fov!, 8);
    },
  );

  it.each(["christmas-tree", "snow-crystal"] as const)(
    "gives %s its own colors in every renderer",
    (id) => {
      const scene = createSurfaceLightingStarter(id);

      expect(scene.surface.paletteId).toBe("custom");
      expect(scene.flame.paletteId).toBe("custom");
      expect(scene.solid.paletteId).toBe("custom");
      expect(scene.rampPaletteId).toBe("custom");
      expect(scene.colorMode).toBe(scene.surface.colorSource);
      expect(scene.fourDColor).toBe(scene.surface.colorSource);
    },
  );

  it("shows every slice of the snow crystal at once outside Surface", () => {
    expect(createSurfaceLightingStarter("snow-crystal").fourD!.sliceOn).toBe(
      false,
    );
    expect(createSurfaceLightingStarter("copper-stars").fourD!.sliceOn).toBe(
      true,
    );
  });

  it("tells in a few words what to try in the snow crystal, and only there", () => {
    const told = SURFACE_LIGHTING_STARTERS.filter(
      ({ id }) => surfaceLightingStarterTip(id) !== null,
    );

    expect(told.map(({ id }) => id)).toEqual(["snow-crystal"]);
    expect(
      surfaceLightingStarterTip("snow-crystal")!.split(/\s+/).length,
    ).toBeLessThanOrEqual(16);
  });

  it("stands elsewhere on a tall screen when the wide view would be cut off", () => {
    const wide = createSurfaceLightingStarter("metal-studio");
    const tall = createSurfaceLightingStarter("metal-studio", true);

    expect(tall.camera!.radius).toBeGreaterThan(wide.camera!.radius);
    expect({ ...tall, camera: wide.camera }).toEqual(wide);
  });

  it("keeps the cathedral's one view on a tall screen", () => {
    expect(createSurfaceLightingStarter("cathedral", true)).toEqual(
      createSurfaceLightingStarter("cathedral"),
    );
  });

  // The two interiors the owner approved, by their numbers.
  it.each([
    ["cathedral", [0.065, -0.17, 0.72], 0.6, 7, 1.8, 0.24],
    ["balloon-cavern", [1.05, -0.2, 0.95], 0.65, 80, 1, 0.1],
  ] as const)(
    "keeps %s's approved camera, lamps, exposure and mist",
    (id, eye, zoom, flux, stops, mist) => {
      const scene = createSurfaceLightingStarter(id);

      const actual = eyeOf(scene.camera!);
      for (let i = 0; i < 3; i++) expect(actual[i]).toBeCloseTo(eye[i], 12);
      expect(Math.tan((scene.camera!.fov! * Math.PI) / 360)).toBeCloseTo(
        zoom,
        12,
      );
      expect(scene.surface.lighting!.lights[0].intensity).toBe(flux);
      expect(scene.surface.lighting!.exposure).toBe(stops);
      expect(scene.surface.realLight).toEqual({ mist });
      // The mist these two were first composed around was a part of the rig
      // and is gone; the mist of real light is a separate field.
      expect(scene.surface.lighting).not.toHaveProperty("medium");
      expect(scene.groundPlane).toBe(false);
      expect(scene.surface.antialiasSamples).toBe(8);
    },
  );

  it.each([false, true])(
    "stands clear of the walls in both 3D interiors (tall screen: %s)",
    (portrait) => {
      for (const id of ["cathedral", "balloon-cavern"] as const) {
        const scene = createSurfaceLightingStarter(id, portrait);
        const de = buildSurfaceDE(scene.transforms);
        const eye = eyeOf(scene.camera!);
        const clearance = scene.balloonEcho
          ? estimateBalloonDistance(
              estimateDistanceRefined,
              de,
              buildBalloon(de, scene.balloonRadius!),
              eye,
            ).d
          : estimateDistanceRefined(de, eye);

        expect(clearance).toBeGreaterThan(0.02);
      }
    },
  );

  it.each([false, true])(
    "stands clear of the 4D spire's walls (tall screen: %s)",
    (portrait) => {
      const scene = createSurfaceLightingStarter("sunlit-spire", portrait);
      const { pair, sliceW } = scene.fourD!;
      const m = rotorMatrix(pair);
      const seen = [...eyeOf(scene.camera!), sliceW!];
      // The turn takes the shape to the view, so its transpose takes the
      // camera back to the shape.
      const eye = [0, 1, 2, 3].map((c) =>
        seen.reduce((sum, value, r) => sum + m[r * 4 + c] * value, 0),
      ) as Vec4;

      expect(
        estimateDistance4Refined(buildSurfaceDE4(scene.transforms), eye),
      ).toBeGreaterThan(0.02);
    },
  );

  it("owns every returned composition independently", () => {
    const first = createSurfaceLightingStarter("balloon-cavern");
    const second = createSurfaceLightingStarter("balloon-cavern");
    first.transforms[0].position[0] = 8;
    first.camera!.target[0] = 8;
    first.surface.lighting!.lights[0].color[0] = 8;
    first.surface.lighting!.ambient[0] = 8;
    expect(second).toEqual(createSurfaceLightingStarter("balloon-cavern"));
    expect(second.customPalette).not.toBe(first.customPalette);
    expect(second.background).not.toBe(first.background);
  });
});

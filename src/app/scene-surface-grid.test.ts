import { sceneWithSurface } from "./scene-surface.fixture";
import { describe, expect, it } from "vitest";
import type { FractalScene } from "./scene";

function bareScene(): FractalScene {
  return sceneWithSurface();
}

describe("FractalScene surfaceGridInfo", () => {
  it("is null while no grid is installed", () => {
    const scene = bareScene();
    Reflect.set(scene["surface"], "surfaceGridTexture", null);
    Reflect.set(scene["surface"], "surfaceGridResolution", null);
    Reflect.set(scene["surface"], "surfaceGridHalfExtent", null);
    expect(scene.surface.surfaceGridInfo).toBeNull();
  });

  it("reports the built resolution, half extent and the live enable flag", () => {
    const scene = bareScene();
    Reflect.set(scene["surface"], "surfaceGridTexture", { dispose() {} });
    Reflect.set(scene["surface"], "surfaceGridResolution", 48);
    Reflect.set(scene["surface"], "surfaceGridHalfExtent", 1.03);
    Reflect.set(scene["surface"], "surfaceMaterial", {
      uniforms: { uGridEnabled: { value: 1 } },
    });

    expect(scene.surface.surfaceGridInfo).toEqual({
      resolution: 48,
      halfExtent: 1.03,
      enabled: true,
    });

    // A balloon session whose shell does not clear the cube marches
    // gridless over the installed grid — `enabled` is the march's live
    // answer, not a property of the grid.
    Reflect.set(scene["surface"], "surfaceMaterial", {
      uniforms: { uGridEnabled: { value: 0 } },
    });
    expect(scene.surface.surfaceGridInfo).toEqual({
      resolution: 48,
      halfExtent: 1.03,
      enabled: false,
    });
  });
});

import { installSolid } from "./scene-surface.fixture";
import { describe, expect, it } from "vitest";
import { resolveTiling } from "../shape/tiling";
import { FractalScene } from "./scene";
import {
  finiteTilingPresentationRadius,
  materialVoxelTiling,
  setVoxelBalloon,
} from "../solid/voxel-material";

describe("FractalScene Solid tiling lifecycle", () => {
  it("can invert finite Solid content when the held Points cloud was empty", () => {
    const scene = Object.create(FractalScene.prototype) as FractalScene;
    const solid = installSolid(scene);
    const texture = solid["voxelTexture"];
    const material = solid["voxelMaterial"];
    Reflect.set(scene["points"], "_balloonEchoEnabled", true);
    Reflect.set(scene["points"], "_balloonEchoRadius", 0.7);
    scene.setVoxelTiling(null, 2);
    expect(material.fragmentShader).toContain("densityAtEcho");
    expect(material.uniforms.uBalloonR.value).toBe(1.4);
    expect(scene.solidBalloonAvailable()).toBe(true);
    material.dispose();
    texture.dispose();
  });

  it("retains Balloon while installing finite tiling and its certified origin ball", () => {
    const scene = Object.create(FractalScene.prototype) as FractalScene;
    const material = installSolid(scene)["voxelMaterial"];
    setVoxelBalloon(material, {
      center: [0, 0, 0],
      radius: 1,
      rho: 1.02,
      R: 1.6,
    });
    expect(material.fragmentShader).toContain("densityAtEcho");

    Reflect.set(scene["points"], "balloonBall", {
      center: [1, 0, 0],
      radius: 1,
    });

    Reflect.set(scene["points"], "_balloonEchoEnabled", true);
    Reflect.set(scene["points"], "_balloonEchoRadius", 0.7);
    Reflect.set(scene, "renderNeeded", false);
    const tiling = resolveTiling({ group: "a3" })!;

    scene.setVoxelTiling(tiling, 2);
    expect(material.fragmentShader).toContain("densityAtEcho");
    expect(material.uniforms.uBalloonCenter.value.toArray()).toEqual([0, 0, 0]);
    expect(material.uniforms.uBalloonR.value).toBe(1.4);
    expect(materialVoxelTiling(material)).toBe(tiling);
    expect(Reflect.get(scene, "renderNeeded")).toBe(true);

    scene.setVoxelTiling(null);
    expect(materialVoxelTiling(material)).toBeNull();
    expect(material.uniforms.uBalloonCenter.value.toArray()).toEqual([1, 0, 0]);
    expect(material.fragmentShader).toContain("densityAtEcho");
    material.dispose();
  });

  it("re-derives the finite carrier radius from every grid's AABB", () => {
    const scene = Object.create(FractalScene.prototype) as FractalScene;
    const material = installSolid(scene)["voxelMaterial"];

    const tiling = resolveTiling({ group: "a3" })!;
    scene.setVoxelTiling(tiling);

    const boundsMin: [number, number, number] = [-1, -1, -1];
    const boundsMax: [number, number, number] = [1, 1, 1];
    scene.setVoxelGrid(
      new Uint8Array(32 ** 3 * 4),
      32,
      boundsMin,
      boundsMax,
      null,
    );
    expect(material.uniforms.uTilingPresentationR.value).toBeCloseTo(
      finiteTilingPresentationRadius(boundsMin, [2, 2, 2]),
      10,
    );
    material.dispose();
  });
});

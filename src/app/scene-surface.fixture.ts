/** Use the production Surface owner and live host getters without opening
 * a WebGL context. Each test supplies just its camera, renderer and targets. */
import { PointsScene } from "../points/points-scene";
import { PointsSceneViews } from "../points/points-scene-views";
import type { PointsSceneMaterials } from "../points/points-scene-materials";
import * as THREE from "three";
import { PictureScene } from "./picture-scene";
import { SceneVeil } from "./picture-scene-veil";
import { FractalScene } from "./scene";
export function sceneWithSurface() {
  const scene = Object.create(FractalScene.prototype) as FractalScene;
  Reflect.set(scene, "surface", FractalScene["createSurface"](scene));
  installSolid(scene);
  return scene;
}

/** Production Solid presentation with no GPU context. */
export function installSolid(scene: FractalScene) {
  // Only projection and placement need the picture host. Tests supply
  // the quads or canvases that they actually draw.
  const picture = Object.create(PictureScene.prototype) as PictureScene;
  Reflect.set(picture, "host", FractalScene["pictureHost"](scene));
  Reflect.set(picture, "backdropSource", null);
  Reflect.set(picture, "_backdropImage", null);
  Reflect.set(scene, "picture", picture);
  // No dip runs in these tests, so the veil never reaches the renderer.
  Reflect.set(
    scene,
    "veil",
    new SceneVeil({} as THREE.WebGLRenderer, new THREE.Texture(), () => {}),
  );
  if (!scene["scene"]) Reflect.set(scene, "scene", new THREE.Scene());
  Reflect.set(
    scene,
    "points",
    new PointsScene(
      FractalScene["pointsHost"](scene),
      {} as PointsSceneMaterials,
    ),
  );
  Reflect.set(
    scene,
    "views",
    new PointsSceneViews(FractalScene["viewsHost"](scene)),
  );
  Reflect.set(scene, "guides", FractalScene["createGuides"](scene));
  const solid = FractalScene["createSolid"](scene);
  Reflect.set(scene, "solid", solid);
  return solid;
}

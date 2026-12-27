/** Use the production Surface owner and live host getters without opening
 * a WebGL context. Each test supplies just its camera, renderer and targets. */
import * as THREE from "three";
import { PictureScene } from "./picture-scene";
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
  if (!scene["scene"]) Reflect.set(scene, "scene", new THREE.Scene());
  Reflect.set(scene, "guides", FractalScene["createGuides"](scene));
  const solid = FractalScene["createSolid"](scene);
  Reflect.set(scene, "solid", solid);
  return solid;
}

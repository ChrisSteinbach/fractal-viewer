/** Use the production Surface owner and live host getters without opening
 * a WebGL context. Each test supplies just its camera, renderer and targets. */
import { FractalScene } from "./scene";
export function sceneWithSurface() {
  const scene = Object.create(FractalScene.prototype) as FractalScene;
  Reflect.set(scene, "surface", FractalScene["createSurface"](scene));
  return scene;
}

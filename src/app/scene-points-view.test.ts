// @vitest-environment jsdom
import * as THREE from "three";
import { sceneWithSurface } from "./scene-surface.fixture";
import type { FractalScene } from "./scene";

function fourViewScene(): {
  scene: FractalScene;
  renderer: {
    setScissorTest: ReturnType<typeof vi.fn>;
    setViewport: ReturnType<typeof vi.fn>;
    setScissor: ReturnType<typeof vi.fn>;
    clear: ReturnType<typeof vi.fn>;
    render: ReturnType<typeof vi.fn>;
    getPixelRatio: ReturnType<typeof vi.fn>;
    domElement: HTMLCanvasElement;
  };
  cameras: Record<"x" | "y" | "z", THREE.PerspectiveCamera>;
  parallelCameras: Record<"x" | "y" | "z", THREE.OrthographicCamera>;
  nativePointMaterials: THREE.PointsMaterial[];
  shaderMaterials: Array<{
    uniforms: {
      uHalfHeight: { value: number };
      uOrthographic: { value: number };
      uParallelPointScale: { value: number };
    };
  }>;
  backdropQuad: { render: ReturnType<typeof vi.fn> };
} {
  const scene = sceneWithSurface();
  const domElement = document.createElement("canvas");
  const renderer = {
    setScissorTest: vi.fn(),
    setViewport: vi.fn(),
    setScissor: vi.fn(),
    clear: vi.fn(),
    render: vi.fn(),
    getPixelRatio: vi.fn(() => 2),
    domElement,
  };
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 1000);
  camera.position.set(5, 4, 5);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const cameras = {
    x: new THREE.PerspectiveCamera(),
    y: new THREE.PerspectiveCamera(),
    z: new THREE.PerspectiveCamera(),
  };
  cameras.y.up.set(0, 0, -1);
  const parallelCameras = {
    x: new THREE.OrthographicCamera(),
    y: new THREE.OrthographicCamera(),
    z: new THREE.OrthographicCamera(),
  };
  parallelCameras.y.up.set(0, 0, -1);
  const nativePointMaterials = [4, 6, 8, 10].map(
    (size) => new THREE.PointsMaterial({ size }),
  );
  const shaderMaterials = Array.from({ length: 3 }, () => ({
    uniforms: {
      uHalfHeight: { value: 0 },
      uOrthographic: { value: 0 },
      uParallelPointScale: { value: 1 },
    },
  }));
  const backdropQuad = { render: vi.fn() };

  Reflect.set(scene, "renderer", renderer);
  Reflect.set(scene, "scene", new THREE.Scene());
  Reflect.set(scene, "camera", camera);
  Reflect.set(scene["views"], "perspectiveAxisCameras", cameras);
  Reflect.set(scene["views"], "parallelAxisCameras", parallelCameras);
  Reflect.set(scene["views"], "pointsAxisProjection", "perspective");
  Reflect.set(scene["views"], "layout", "four");
  Reflect.set(scene, "viewportWidth", 1000);
  Reflect.set(scene, "viewportHeight", 600);
  Reflect.set(scene, "rightInsetPx", 200);
  Reflect.set(scene, "lastCameraPose", [5, 4, 5, 0, 0, 0, 50, 0.1]);
  Reflect.set(scene, "renderNeeded", true);
  Reflect.set(scene["points"], "_fourDActive", false);
  Reflect.set(scene["points"], "renderStyle", "depthFade");
  Reflect.set(scene["points"]["graphics"], "pointGeometry", {
    boundingSphere: null,
  });
  Reflect.set(scene, "picture", {
    renderBackdrop: () => {
      backdropQuad.render(renderer);
    },
  });
  Reflect.set(
    scene["points"]["graphics"],
    "baseMaterial",
    nativePointMaterials[0],
  );
  Reflect.set(
    scene["points"]["graphics"],
    "discMaterial",
    nativePointMaterials[1],
  );
  Reflect.set(
    scene["points"]["graphics"],
    "glowMaterial",
    nativePointMaterials[2],
  );
  Reflect.set(scene["points"]["graphics"], "replayCursor", {
    material: nativePointMaterials[3],
  });
  Reflect.set(scene["points"]["graphics"], "dofMaterial", shaderMaterials[0]);
  Reflect.set(scene["points"]["graphics"], "fourDMaterial", shaderMaterials[1]);
  Reflect.set(
    scene["points"]["graphics"],
    "balloonEchoMaterial",
    shaderMaterials[2],
  );
  return {
    scene,
    renderer,
    cameras,
    parallelCameras,
    nativePointMaterials,
    shaderMaterials,
    backdropQuad,
  };
}

describe("FractalScene four-view Points rendering", () => {
  it("renders one shared scene through X/Y/Z/current scissored cameras", () => {
    const { scene, renderer, cameras, backdropQuad } = fourViewScene();

    scene.render();

    expect(backdropQuad.render).toHaveBeenCalledWith(renderer);
    expect(renderer.clear).not.toHaveBeenCalled();
    expect(renderer.setScissorTest.mock.calls).toEqual([
      [false],
      [true],
      [false],
    ]);
    expect(renderer.setScissor.mock.calls).toEqual([
      [0, 300, 400, 300],
      [400, 300, 400, 300],
      [0, 0, 400, 300],
      [400, 0, 400, 300],
    ]);
    const renderedCameras = renderer.render.mock.calls.map(
      (call) => call[1] as THREE.Camera,
    );
    expect(renderedCameras).toEqual([
      cameras.x,
      cameras.y,
      cameras.z,
      scene.camera,
    ]);
    expect(
      renderer.render.mock.calls.every((call) => call[0] === scene.scene),
    ).toBe(true);
    expect(renderer.setViewport.mock.calls).toEqual([
      [0, 0, 1000, 600],
      [0, 300, 400, 300],
      [400, 300, 400, 300],
      [0, 0, 400, 300],
      [400, 0, 400, 300],
      [0, 0, 1000, 600],
    ]);
    expect(Reflect.get(scene, "renderNeeded")).toBe(false);
  });

  it("keeps fixed directions while sharing the Current target/radius/lens", () => {
    const { scene, cameras } = fourViewScene();
    const target = new THREE.Vector3(2, -1, 3);
    scene.camera.position.set(7, 3, 8);
    scene.camera.lookAt(target);
    scene.camera.updateMatrixWorld();
    Reflect.set(scene, "lastCameraPose", [7, 3, 8, 2, -1, 3, 50, 0.1]);

    scene.render();

    const radius = scene.camera.position.distanceTo(target);
    expect(cameras.x.position.toArray()).toEqual([2 + radius, -1, 3]);
    expect(cameras.y.position.toArray()).toEqual([2, -1 + radius, 3]);
    expect(cameras.z.position.toArray()).toEqual([2, -1, 3 + radius]);
    for (const camera of Object.values(cameras)) {
      expect(camera.fov).toBe(scene.camera.fov);
      expect(camera.aspect).toBeCloseTo(4 / 3);
    }
  });

  it("counter-scales native point sprites per pane and restores authored sizes", () => {
    const { scene, renderer, nativePointMaterials } = fourViewScene();
    const renderedSizes: number[][] = [];
    renderer.render.mockImplementation(() => {
      renderedSizes.push(nativePointMaterials.map((material) => material.size));
    });

    scene.render();

    expect(renderedSizes).toEqual([
      [2, 3, 4, 5],
      [2, 3, 4, 5],
      [2, 3, 4, 5],
      [2, 3, 4, 5],
    ]);
    expect(nativePointMaterials.map((material) => material.size)).toEqual([
      4, 6, 8, 10,
    ]);
  });

  it("matches target-plane framing in parallel fixed panes while removing convergence", () => {
    const { scene, cameras, parallelCameras } = fourViewScene();
    scene.camera.zoom = 2;
    scene.camera.updateProjectionMatrix();
    scene.setPointsAxisProjection("parallel");

    scene.render();

    const target = new THREE.Vector3(0, 0, 0);
    const radius = scene.camera.position.distanceTo(target);
    const halfHeight =
      (radius * Math.tan(THREE.MathUtils.degToRad(25))) / scene.camera.zoom;
    for (const camera of Object.values(cameras)) {
      expect(camera.zoom).toBe(scene.camera.zoom);
    }
    for (const camera of Object.values(parallelCameras)) {
      expect(camera.left).toBeCloseTo((-halfHeight * 4) / 3);
      expect(camera.right).toBeCloseTo((halfHeight * 4) / 3);
      expect(camera.top).toBeCloseTo(halfHeight);
      expect(camera.bottom).toBeCloseTo(-halfHeight);
    }

    const targetPlanePoint = new THREE.Vector3(0, halfHeight * 0.5, 0);
    const perspectiveAtTarget = targetPlanePoint.clone().project(cameras.x);
    const parallelAtTarget = targetPlanePoint
      .clone()
      .project(parallelCameras.x);
    expect(parallelAtTarget.x).toBeCloseTo(perspectiveAtTarget.x);
    expect(parallelAtTarget.y).toBeCloseTo(perspectiveAtTarget.y);

    const nearerPoint = targetPlanePoint.clone().setX(radius * 0.25);
    const perspectiveNear = nearerPoint.clone().project(cameras.x);
    const parallelNear = nearerPoint.clone().project(parallelCameras.x);
    expect(perspectiveNear.y).not.toBeCloseTo(perspectiveAtTarget.y);
    expect(parallelNear.y).toBeCloseTo(parallelAtTarget.y);
  });

  it("keeps native and custom point sprites constant-size in parallel panes and restores Current", () => {
    const {
      scene,
      renderer,
      parallelCameras,
      nativePointMaterials,
      shaderMaterials,
    } = fourViewScene();
    const renderedCameras: THREE.Camera[] = [];
    const renderedSizes: number[][] = [];
    const renderedUniforms: Array<Array<[number, number]>> = [];
    renderer.render.mockImplementation((_scene, camera: THREE.Camera) => {
      renderedCameras.push(camera);
      renderedSizes.push(nativePointMaterials.map((material) => material.size));
      renderedUniforms.push(
        shaderMaterials.map((material) => [
          material.uniforms.uOrthographic.value,
          material.uniforms.uParallelPointScale.value,
        ]),
      );
    });
    scene.setPointsAxisProjection("parallel");

    scene.render();

    const radius = scene.camera.position.length();
    const parallelNativeScale = 300 / (2 * radius);
    const parallelShaderScale = 300 / radius;
    expect(renderedCameras).toEqual([
      parallelCameras.x,
      parallelCameras.y,
      parallelCameras.z,
      scene.camera,
    ]);
    for (const sizes of renderedSizes.slice(0, 3)) {
      sizes.forEach((size, index) => {
        expect(size).toBeCloseTo([4, 6, 8, 10][index] * parallelNativeScale);
      });
    }
    expect(renderedSizes[3]).toEqual([2, 3, 4, 5]);
    for (const paneUniforms of renderedUniforms.slice(0, 3)) {
      for (const [orthographic, scale] of paneUniforms) {
        expect(orthographic).toBe(1);
        expect(scale).toBeCloseTo(parallelShaderScale);
      }
    }
    for (const [orthographic] of renderedUniforms[3]) {
      expect(orthographic).toBe(0);
    }
    for (const material of shaderMaterials) {
      expect(material.uniforms.uOrthographic.value).toBe(0);
      expect(material.uniforms.uHalfHeight.value).toBe(600);
    }
    expect(nativePointMaterials.map((material) => material.size)).toEqual([
      4, 6, 8, 10,
    ]);
  });

  it("routes scaled client coordinates to production pane cameras and rejects the panel strip", () => {
    const { scene, renderer, cameras } = fourViewScene();
    vi.spyOn(renderer.domElement, "getBoundingClientRect").mockReturnValue({
      x: 20,
      y: 40,
      left: 20,
      top: 40,
      right: 520,
      bottom: 340,
      width: 500,
      height: 300,
      toJSON: () => ({}),
    });

    expect(scene.pointsInteractionView(21, 41)).toMatchObject({
      kind: "x",
      camera: cameras.x,
      rect: { left: 20, top: 40, width: 200, height: 150 },
      adjustable: false,
    });
    expect(scene.pointsInteractionView(220, 41)).toMatchObject({
      kind: "y",
      camera: cameras.y,
      rect: { left: 220, top: 40, width: 200, height: 150 },
      adjustable: false,
    });
    expect(scene.pointsInteractionView(21, 190)).toMatchObject({
      kind: "z",
      camera: cameras.z,
      rect: { left: 20, top: 190, width: 200, height: 150 },
      adjustable: false,
    });
    expect(scene.pointsInteractionView(220, 190)).toMatchObject({
      kind: "current",
      camera: scene.camera,
      rect: { left: 220, top: 190, width: 200, height: 150 },
      adjustable: true,
    });
    expect(scene.pointsInteractionView(420, 190)).toBeNull();
  });

  it("routes fixed interactions to parallel cameras without changing Current", () => {
    const { scene, renderer, cameras, parallelCameras } = fourViewScene();
    vi.spyOn(renderer.domElement, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 500,
      bottom: 300,
      width: 500,
      height: 300,
      toJSON: () => ({}),
    });

    scene.setPointsAxisProjection("parallel");

    expect(scene.pointsInteractionView(10, 10)).toMatchObject({
      kind: "x",
      camera: parallelCameras.x,
      adjustable: false,
    });
    expect(scene.pointsInteractionView(250, 200)).toMatchObject({
      kind: "current",
      camera: scene.camera,
      adjustable: true,
    });
    expect(renderer.domElement.getAttribute("aria-label")).toContain(
      "use parallel projection",
    );

    scene.setPointsAxisProjection("perspective");

    expect(scene.pointsInteractionView(10, 10)).toMatchObject({
      kind: "x",
      camera: cameras.x,
      adjustable: false,
    });
    expect(scene.pointsInteractionView(250, 200)).toMatchObject({
      kind: "current",
      camera: scene.camera,
      adjustable: true,
    });
    expect(renderer.domElement.getAttribute("aria-label")).toContain(
      "use perspective projection",
    );
  });
});

import { sceneWithSurface } from "./scene-surface.fixture";
import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import type { FractalScene } from "./scene";

function bareScene(): FractalScene {
  const scene = sceneWithSurface();
  Reflect.set(scene["surface"], "activeSurfaceMaterial", {
    defines: {},
    userData: {},
  });
  return scene;
}

describe("FractalScene Surface depth-of-field presentation", () => {
  it("averages bright lighting samples before display clipping", () => {
    const scene = bareScene();
    const bytes = new Uint8Array(4);
    let pass = 0;
    Reflect.set(scene, "renderer", {
      readRenderTargetPixels: (
        _target: unknown,
        _x: number,
        _y: number,
        _width: number,
        _height: number,
        out: Uint8Array | Float32Array,
        _face?: number,
        attachment?: number,
      ) => {
        if (attachment === 1) out.set([255, 0, 0, 128]);
        else {
          const encoded = pass++ === 0 ? Math.pow(1.6, 1 / 2.2) : 0;
          out.set([encoded, encoded, encoded, 1]);
        }
      },
    });
    Reflect.set(scene["surface"], "surfaceSettleTarget", {
      texture: { type: THREE.FloatType },
    });
    Reflect.set(scene["surface"], "surfaceSampleAccum", new Float32Array(3));
    Reflect.set(
      scene["surface"],
      "surfaceSampleLayerAccum",
      new Float32Array(3),
    );
    Reflect.set(scene["surface"], "surfaceSampleCoc", new Uint8Array([255]));
    Reflect.set(scene["surface"], "surfaceSampleTexture", {
      image: { data: bytes },
    });
    Reflect.set(scene["surface"], "surfaceSampleLayerTexture", {
      image: { data: new Uint8Array(4) },
    });
    Reflect.set(scene["surface"], "surfaceSampleWidth", 1);
    Reflect.set(scene["surface"], "surfaceSampleHeight", 1);
    Reflect.set(scene["surface"], "surfaceSampleTaken", 0);
    scene["surface"].foldSurfaceSample();
    scene["surface"].foldSurfaceSample();
    scene["surface"].encodeSurfaceSampleMean();
    const expected = Math.round(255 * Math.pow(0.8, 1 / 2.2));
    expect(Array.from(bytes)).toEqual([expected, expected, expected, 255]);
  });

  it("marks only retained presentation dirty when the setting changes", () => {
    const scene = bareScene();
    Reflect.set(scene["surface"], "surfaceDepthOfField", false);
    Reflect.set(scene["surface"], "surfaceDisplayActive", true);
    Reflect.set(scene["surface"], "surfaceCompositePending", false);
    Reflect.set(scene, "renderNeeded", false);
    Reflect.set(scene["surface"], "surfacePresentation", {
      color: {},
      layer: {},
      background: {},
      metadataInSourceAlpha: false,
    });

    scene.setSurfaceDepthOfField(true);

    expect(Reflect.get(scene["surface"], "surfaceDepthOfField")).toBe(true);
    expect(scene.surfaceCompositeNeeded).toBe(true);
    expect(scene.needsRender).toBe(false);
  });

  it("does not dirty tracing before a Surface frame has been retained", () => {
    const scene = bareScene();
    Reflect.set(scene["surface"], "surfaceDepthOfField", false);
    Reflect.set(scene["surface"], "surfaceDisplayActive", true);
    Reflect.set(scene["surface"], "surfaceCompositePending", false);
    Reflect.set(scene["surface"], "surfacePresentation", null);
    Reflect.set(scene, "renderNeeded", false);

    scene.setSurfaceDepthOfField(true);
    scene.setSurfaceDepthOfField(true);

    expect(scene.surfaceCompositeNeeded).toBe(false);
    expect(scene.needsRender).toBe(false);
  });

  it("projects autofocus through the enclosing-ball centre along camera forward", () => {
    const scene = bareScene();
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
    camera.position.set(1, 2, 8);
    camera.lookAt(1, 2, 0);
    camera.updateMatrixWorld();
    Reflect.set(scene, "camera", camera);
    Reflect.set(scene["surface"], "surfaceFocusBall", {
      center: [1, 2, 2],
      radius: 3,
    });

    const focus = Reflect.apply(
      Reflect.get(scene["surface"], "surfaceFocusPlane") as (
        ...args: never[]
      ) => {
        forward: THREE.Vector3;
        depth: number;
      },
      scene["surface"],
      [],
    );

    expect(focus.forward.x).toBeCloseTo(0, 12);
    expect(focus.forward.y).toBeCloseTo(0, 12);
    expect(focus.forward.z).toBeCloseTo(-1, 12);
    expect(focus.depth).toBeCloseTo(6, 12);
  });

  it("is sharp at the place the scene names, wherever the shape has its centre", () => {
    const scene = bareScene();
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
    camera.position.set(0, 0, 8);
    camera.updateMatrixWorld();
    Reflect.set(scene, "camera", camera);
    Reflect.set(scene["surface"], "surfaceFocusBall", {
      center: [0, 0, 0],
      radius: 3,
    });
    Reflect.set(scene["surface"], "surfaceComputeParams", { focus: [3, 0, 4] });

    const focus = Reflect.apply(
      Reflect.get(scene["surface"], "surfaceFocusPlane") as (
        ...args: never[]
      ) => {
        depth: number;
        ahead: number;
      },
      scene["surface"],
      [],
    );

    // 4 in front of the camera and 3 to its side.
    expect(focus.depth).toBeCloseTo(4, 12);
    expect(focus.ahead).toBeCloseTo(4 / 5, 12);
  });

  it("traces again when the switch moves in real light, whose lens is in the picture", () => {
    const scene = bareScene();
    Reflect.set(scene["surface"], "surfaceDepthOfField", false);
    Reflect.set(scene["surface"], "surfaceDisplayActive", true);
    Reflect.set(scene["surface"], "surfacePresentation", null);
    Reflect.set(scene, "renderNeeded", false);
    Reflect.set(scene["surface"], "surfaceComputeActive", true);
    Reflect.set(scene["surface"], "surfaceComputeParams", { realLight: {} });
    Reflect.set(scene["surface"], "surfaceRealLightShare", 1);

    scene.setSurfaceDepthOfField(true);

    expect(scene.needsRender).toBe(true);
  });

  it("re-presents retained metadata without touching the trace dirty bit", () => {
    const scene = bareScene();
    const blit = vi.fn();
    Reflect.set(scene["surface"], "blitSurface", blit);
    Reflect.set(scene["surface"], "surfaceCompositePending", true);
    Reflect.set(scene, "renderNeeded", false);
    const presentation = {
      color: {},
      layer: {},
      background: {},
      metadataInSourceAlpha: false,
    };
    Reflect.set(scene["surface"], "surfacePresentation", presentation);

    expect(scene.presentSurfaceComposite()).toBe(true);
    expect(blit).toHaveBeenCalledWith(
      presentation.color,
      null,
      presentation.layer,
      presentation.background,
      null,
      undefined,
      false,
    );
    expect(scene.surfaceCompositeNeeded).toBe(false);
    expect(scene.needsRender).toBe(false);
  });

  it("keeps the frontmost covered CoC through WebGL supersampling", () => {
    const scene = bareScene();
    const color = new Uint8Array(8);
    const layer = new Uint8Array(8);
    const layerPasses = [
      new Uint8Array([255, 20, 30, 200, 0, 0, 255, 255]),
      new Uint8Array([255, 40, 50, 40, 128, 20, 128, 180]),
    ];
    let pass = 0;
    Reflect.set(scene, "renderer", {
      readRenderTargetPixels: vi.fn(
        (
          _target: unknown,
          _x: number,
          _y: number,
          _width: number,
          _height: number,
          out: Uint8Array,
          _face?: number,
          attachment?: number,
        ) => {
          if (attachment === 1) out.set(layerPasses[pass++]);
          else out.set([0, 0, 0, 255, 0, 0, 0, 0]);
        },
      ),
    });
    Reflect.set(scene["surface"], "surfaceSettleTarget", {
      texture: { type: THREE.UnsignedByteType },
    });
    Reflect.set(scene["surface"], "surfaceSampleAccum", new Float32Array(6));
    Reflect.set(
      scene["surface"],
      "surfaceSampleLayerAccum",
      new Float32Array(6),
    );
    Reflect.set(
      scene["surface"],
      "surfaceSampleCoc",
      new Uint8Array([255, 255]),
    );
    Reflect.set(scene["surface"], "surfaceSampleTexture", {
      image: { data: color },
    });
    Reflect.set(scene["surface"], "surfaceSampleLayerTexture", {
      image: { data: layer },
    });
    Reflect.set(scene["surface"], "surfaceSampleWidth", 2);
    Reflect.set(scene["surface"], "surfaceSampleHeight", 1);
    Reflect.set(scene["surface"], "surfaceSampleTaken", 0);

    scene["surface"].foldSurfaceSample();
    scene["surface"].foldSurfaceSample();
    scene["surface"].encodeSurfaceSampleMean();

    expect(Array.from(layer)).toEqual([255, 30, 40, 40, 64, 10, 192, 180]);
  });

  it("averages a faded map's frames by weight and shows nothing before the round is whole", () => {
    const scene = bareScene();
    Reflect.set(scene["surface"], "activeSurfaceMaterial", {
      defines: { SURFACE_HIDDEN: 1 },
      userData: {
        surfaceOpacityStates: {
          full: [
            { weight: 0.25, hidden: [false], leads: false },
            { weight: 0.75, hidden: [true], leads: true },
          ],
        },
      },
    });
    // The map there in white at depth 40, then gone, showing black at 200.
    const passes = [
      { color: [255, 255, 255, 255], layer: [255, 0, 0, 40] },
      { color: [0, 0, 0, 255], layer: [255, 0, 100, 200] },
    ];
    let pass = 0;
    Reflect.set(scene, "renderer", {
      readRenderTargetPixels: (
        _target: unknown,
        _x: number,
        _y: number,
        _width: number,
        _height: number,
        out: Uint8Array,
        _face?: number,
        attachment?: number,
      ) => {
        out.set(attachment === 1 ? passes[pass++].layer : passes[pass].color);
      },
    });
    Reflect.set(scene["surface"], "surfaceSettleTarget", {
      texture: { type: THREE.UnsignedByteType },
    });
    const color = new Uint8Array(4);
    const layer = new Uint8Array(4);
    Reflect.set(scene["surface"], "surfaceSampleAccum", new Float32Array(3));
    Reflect.set(
      scene["surface"],
      "surfaceSampleLayerAccum",
      new Float32Array(3),
    );
    Reflect.set(scene["surface"], "surfaceSampleCoc", new Uint8Array([255]));
    Reflect.set(scene["surface"], "surfaceSampleTexture", {
      image: { data: color },
    });
    Reflect.set(scene["surface"], "surfaceSampleLayerTexture", {
      image: { data: layer },
    });
    Reflect.set(scene["surface"], "surfaceSampleWidth", 1);
    Reflect.set(scene["surface"], "surfaceSampleHeight", 1);
    Reflect.set(scene["surface"], "surfaceSampleTaken", 0);
    const blit = vi.fn();
    Reflect.set(scene["surface"], "blitSurface", blit);
    const call = (name: string): unknown =>
      Reflect.apply(
        Reflect.get(
          name in scene["surface"] ? scene["surface"] : scene,
          name,
        ) as () => unknown,
        scene["surface"],
        [],
      );

    call("foldSurfaceSample");
    call("encodeSurfaceSampleMean");
    expect(call("presentSurfaceSampleImage")).toBe(false);
    expect(Array.from(color)).toEqual([0, 0, 0, 0]);

    call("foldSurfaceSample");
    call("encodeSurfaceSampleMean");
    expect(call("presentSurfaceSampleImage")).toBe(true);
    expect(blit).toHaveBeenCalledTimes(1);
    const quarter = Math.round(255 * Math.pow(0.25, 1 / 2.2));
    expect(Array.from(color)).toEqual([quarter, quarter, quarter, 255]);
    expect(Array.from(layer)).toEqual([255, 0, 75, 200]);
  });
});

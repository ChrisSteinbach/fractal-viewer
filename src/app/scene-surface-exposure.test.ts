import { sceneWithSurface } from "./scene-surface.fixture";
import * as THREE from "three";
import { resolveSurfaceExposure } from "../fractal/surface-exposure";
import { encodeSurfaceComputeHdr } from "./surface-compute";
import { createSurfaceBlitMaterial } from "./surface-material";

const BRIGHTER = resolveSurfaceExposure(1);

/** A scene showing Surface, whose blit pass records what it was given instead
 * of drawing. */
function surfaceScene() {
  const scene = sceneWithSurface();
  const material = createSurfaceBlitMaterial(new THREE.Texture());
  const drawn: { source: number; data: unknown; gain: number }[] = [];
  const stubs = {
    surfaceBlitMaterial: material,
    surfaceBlitQuad: {
      render: () => {
        const u = material.uniforms;
        drawn.push({
          source: u.uLightSource.value as number,
          data: (u.uSrc.value as THREE.DataTexture).image.data,
          gain: (u.uExposure.value as THREE.Vector2).x,
        });
      },
    },
    renderer: { setRenderTarget: () => undefined },
    currentSurfaceBackground: () => ({}),
    setSurfaceBlitBackground: () => null,
    renderSurfaceLightGuides: () => undefined,
    paintVeil: () => undefined,
    surfaceDisplayActive: true,
    surfaceExposure: null,
    surfaceComputeTexture: null,
    surfaceComputeLight: null,
    surfaceLightTexture: null,
    surfaceSampleTexture: null,
    surfaceSampleLight: null,
    surfacePresentation: null,
    surfaceCompositePending: false,
    renderNeeded: false,
  };
  for (const [name, value] of Object.entries(stubs)) {
    Reflect.set(
      name in scene["surface"] ? scene["surface"] : scene,
      name,
      value,
    );
  }
  return { scene, drawn };
}

/** One pixel's averaged light, past the classic picture's white in red. */
const light = () => new Float32Array([1.6, 0.4, 0.1, 0]);

describe("FractalScene camera exposure", () => {
  it("recolors a finished lit picture without tracing it again", () => {
    const { scene, drawn } = surfaceScene();
    const frame = light();
    scene.presentSurfaceComputeFrame(
      encodeSurfaceComputeHdr(frame),
      1,
      1,
      undefined,
      undefined,
      { light: frame },
    );

    scene.setSurfaceExposure(BRIGHTER);

    expect(scene.needsRender).toBe(false);
    expect(scene.surfaceCompositeNeeded).toBe(true);
    scene.presentSurfaceComposite();
    expect(drawn.at(-1)).toEqual({ source: 1, data: frame, gain: 2 });
  });

  it("asks for nothing when the exposure did not move", () => {
    const { scene } = surfaceScene();
    const frame = light();
    scene.setSurfaceExposure(BRIGHTER);
    scene.presentSurfaceComputeFrame(
      new Uint8Array(0),
      1,
      1,
      undefined,
      undefined,
      { light: frame },
    );
    scene.clearRenderNeeded();

    scene.setSurfaceExposure(resolveSurfaceExposure(1));

    expect(scene.surfaceCompositeNeeded).toBe(false);
    expect(scene.needsRender).toBe(false);
  });

  it("traces again when the picture on screen has no light behind it", () => {
    const { scene } = surfaceScene();
    // A Save PNG larger than the pane leaves finished bytes alone.
    scene.presentSurfaceComputeFrame(new Uint8Array(4), 1, 1);

    scene.setSurfaceExposure(BRIGHTER);

    expect(scene.needsRender).toBe(true);
  });

  it("returns to the classic bytes a light-only frame left out", () => {
    const { scene, drawn } = surfaceScene();
    const frame = light();
    scene.setSurfaceExposure(BRIGHTER);
    scene.presentSurfaceComputeFrame(
      new Uint8Array(0),
      1,
      1,
      undefined,
      undefined,
      { light: frame },
    );

    scene.setSurfaceExposure(null);
    scene.presentSurfaceComposite();

    expect(drawn.at(-1)?.source).toBe(0);
    const rgb = (data: unknown) => [...(data as Uint8Array)].slice(0, 3);
    expect(rgb(drawn.at(-1)?.data)).toEqual(
      rgb(encodeSurfaceComputeHdr(frame)),
    );
  });

  it("hands the GPU only light a half float can hold", () => {
    const { scene, drawn } = surfaceScene();
    scene.setSurfaceExposure(BRIGHTER);

    scene.presentSurfaceComputeFrame(
      new Uint8Array(0),
      1,
      1,
      undefined,
      undefined,
      { light: new Float32Array([1e6, 0.4, NaN, 0]) },
    );

    const [red, green, blue] = drawn[0].data as Float32Array;
    expect(red).toBeGreaterThan(60_000);
    expect(red).toBeLessThan(65_504);
    expect(green).toBeCloseTo(0.4, 6);
    expect(blue).toBe(0);
  });

  it("shows an unlit picture's own bytes whatever the exposure", () => {
    const { scene, drawn } = surfaceScene();
    const bytes = new Uint8Array([10, 20, 30, 255]);
    scene.setSurfaceExposure(BRIGHTER);

    scene.presentSurfaceComputeFrame(bytes, 1, 1);

    expect(drawn).toEqual([{ source: 0, data: bytes, gain: 2 }]);
  });
});

// @vitest-environment jsdom
/** What an open panel moves, the picture on screen, and what it leaves alone:
 * every picture that is saved. */
import { sceneWithSurface } from "./scene-surface.fixture";
import * as THREE from "three";
import type { FractalScene } from "./scene";
import { createSurfaceBlitMaterial } from "../surface/surface-material-present";

const WIDTH = 1000;
const HEIGHT = 600;
const PANEL = 300;

function bareScene(fields: Record<string, unknown>): FractalScene {
  const scene = sceneWithSurface();
  const camera = new THREE.PerspectiveCamera(50, WIDTH / HEIGHT, 0.1, 1000);
  camera.position.set(5, 4, 5);
  camera.lookAt(0, 0, 0);
  const defaults = {
    camera,
    viewportWidth: WIDTH,
    viewportHeight: HEIGHT,
    rightInsetPx: 0,
    renderNeeded: false,
  };
  for (const [name, value] of Object.entries({ ...defaults, ...fields })) {
    Reflect.set(
      name in scene["surface"].samples
        ? scene["surface"].samples
        : /^(flame|backdrop|_backdrop)/.test(name)
          ? scene["picture"]
          : name in scene["surface"]
            ? scene["surface"]
            : scene,
      name,
      value,
    );
  }
  return scene;
}

describe("the Flame view", () => {
  it("is exactly the live view while no panel covers it", () => {
    const camera = new THREE.PerspectiveCamera(37, WIDTH / HEIGHT, 0.1, 1000);
    camera.zoom = 1.3;
    camera.position.set(5, 4, 5);
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
    const scene = bareScene({ camera });

    const drawn = scene.flameProjectionMatrix();

    const live = camera.projectionMatrix
      .clone()
      .multiply(camera.matrixWorldInverse)
      .transpose();
    expect(drawn).toEqual([...live.elements]);
  });

  it("is the same view with the panel open", () => {
    const scene = bareScene({});
    const closed = scene.flameProjectionMatrix();

    scene.setRightInset(PANEL);

    expect(scene.flameProjectionMatrix()).toEqual(closed);
  });
});

/** A scene whose shared Flame and Glass quad only records its sideways slide,
 * in device pixels. */
function sharedCanvasScene(pixelRatio: number) {
  const offset = new THREE.Vector2();
  const width = WIDTH * pixelRatio;
  const slides: number[] = [];
  const scene = bareScene({
    renderer: {
      autoClear: true,
      setRenderTarget: () => undefined,
      getDrawingBufferSize: (size: THREE.Vector2) =>
        size.set(width, HEIGHT * pixelRatio),
    },
    backdropQuad: { render: () => undefined },
    flameTexture: { offset },
    flameMaterial: { blending: THREE.CustomBlending },
    flameQuad: { render: () => slides.push(offset.x * width) },
  });
  return { scene, slides };
}

describe("a finished picture on screen", () => {
  it("slides a Flame clear of the open panel by whole device pixels", () => {
    const { scene, slides } = sharedCanvasScene(1.25);
    scene.setRightInset(301);

    scene.renderFlame();

    // Half of 301 CSS px is 188.1 device px: moved by 188, never resampled.
    expect(slides[0]).toBeCloseTo(188, 9);
  });

  it("leaves a Flame where it is with the panel closed", () => {
    const { scene, slides } = sharedCanvasScene(1);

    scene.renderFlame();

    expect(slides).toEqual([0]);
  });

  it("never slides Glass, which is traced beside the panel already", () => {
    const { scene, slides } = sharedCanvasScene(1);
    scene.setRightInset(PANEL);
    scene.renderFlame();

    scene.renderGlass();

    expect(slides).toEqual([PANEL / 2, 0]);
  });
});

describe("a Collection thumbnail beside an open panel", () => {
  /** Take one and return how much of the source's width it kept. */
  function keptWidth(
    mode: "flame" | "glass" | "surface",
    fields: Record<string, unknown>,
  ): number {
    const frame = document.createElement("canvas");
    frame.width = WIDTH;
    frame.height = HEIGHT;
    const drawImage = vi.fn();
    const context = {
      drawImage,
      fillRect: () => undefined,
      createLinearGradient: () => ({ addColorStop: () => undefined }),
    };
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      context as never,
    );
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("jpeg");
    const scene = bareScene({
      renderer: { domElement: frame },
      flameCanvas: frame,
      _backdrop: { top: [0, 0, 0], bottom: [0, 0, 0] },
      _backdropShape: "linear",
      ...fields,
    });
    scene.setRightInset(PANEL);
    scene.captureThumbnail(mode);
    vi.restoreAllMocks();
    const [source, , , width] = drawImage.mock.calls.at(-1) as unknown[];
    expect(source).toBe(frame);
    return width as number;
  }

  it("keeps the whole Flame, which is centered already", () => {
    expect(keptWidth("flame", {})).toBe(WIDTH);
  });

  it("leaves out what the panel covers of a finished Glass", () => {
    expect(keptWidth("glass", {})).toBe(WIDTH - PANEL);
  });

  it("leaves out what the panel covers of a WebGPU Surface", () => {
    expect(
      keptWidth("surface", {
        surfaceComputeActive: true,
        representSurfaceComputeFrame: () => true,
      }),
    ).toBe(WIDTH - PANEL);
  });

  it("leaves out what the panel covers of a settled WebGL Surface", () => {
    expect(
      keptWidth("surface", {
        surfaceComputeActive: false,
        surfaceCaptureFlight: false,
        census: {},
        presentSettledSurface: () => undefined,
      }),
    ).toBe(WIDTH - PANEL);
  });
});

/** A 4 x 2 pane showing Surface beside a panel, on a canvas that knows which
 * picture was painted on it last and which one a save read. */
function surfaceScene(fields: Record<string, unknown>) {
  const material = createSurfaceBlitMaterial(new THREE.Texture());
  const canvas = {
    width: 4,
    height: 2,
    shows: null as THREE.Texture | null,
    saved: null as THREE.Texture | null,
    toBlob(done: (blob: Blob) => void) {
      canvas.saved = canvas.shows;
      done(new Blob());
    },
  };
  const scene = bareScene({
    viewportWidth: 4,
    viewportHeight: 2,
    renderer: { domElement: canvas, setRenderTarget: () => undefined },
    surfaceBlitMaterial: material,
    surfaceBlitQuad: {
      render: () => {
        canvas.shows = material.uniforms.uSrc.value as THREE.Texture;
      },
    },
    currentSurfaceBackground: () => ({}),
    centeredSurfaceBackground: () => ({}),
    setSurfaceBlitBackground: () => null,
    renderSurfaceLightGuides: () => undefined,
    exportPixelRatio: () => 1,
    basePixelRatio: () => 1,
    resolutionScale: 1,
    surfaceDisplayActive: true,
    surfaceDepthOfField: false,
    surfaceExposure: null,
    ...fields,
  });
  scene.setRightInset(1);
  scene.clearRenderNeeded();
  return { scene, canvas };
}

const picture = (level: number) => new Uint8Array(4 * 2 * 4).fill(level);
const levelOf = (texture: THREE.Texture | null) =>
  (texture as THREE.DataTexture).image.data?.[0];

describe("saving a finished Surface beside an open panel", () => {
  it("puts the live WebGPU picture back without a trace", async () => {
    const { scene, canvas } = surfaceScene({
      surfaceComputeActive: true,
      surfaceComputeRayCap: 1000,
      surfaceComputeFrameSpecAt: () => ({
        width: 4,
        height: 2,
        bgTop: [0, 0, 0],
        bgBottom: [0, 0, 0],
      }),
    });
    scene.surface.presentSurfaceComputeFrame(picture(10), 4, 2);

    await scene.surface.captureSurfaceComputeFrame(1, () =>
      Promise.resolve({ pixels: picture(200) }),
    );

    expect(levelOf(canvas.saved)).toBe(200);
    expect(levelOf(canvas.shows)).toBe(10);
    expect(scene.needsRender).toBe(false);
  });

  it("restores a WebGPU picture when the centered delivery throws before encoding", async () => {
    const { scene, canvas } = surfaceScene({
      surfaceComputeActive: true,
      surfaceComputeRayCap: 1000,
      surfaceComputeFrameSpecAt: () => ({
        width: 4,
        height: 2,
        bgTop: [0, 0, 0],
        bgBottom: [0, 0, 0],
      }),
      deliverSurfaceCapture: () => {
        throw new Error("upload failed");
      },
    });
    scene.surface.presentSurfaceComputeFrame(picture(10), 4, 2);
    await expect(
      scene.surface.captureSurfaceComputeFrame(1, () =>
        Promise.resolve({ pixels: picture(200) }),
      ),
    ).rejects.toThrow("upload failed");
    canvas.shows = null;
    expect(scene.surface.representSurfaceComputeFrame()).toBe(true);
    expect(levelOf(canvas.shows)).toBe(10);
  });

  /** The WebGL arm around a stand-in for its strips. */
  function webglScene(outcome: "done" | "cancelled") {
    const live = new THREE.WebGLRenderTarget(4, 2, { count: 2 });
    const census = { rays: 8, covered: 8 };
    const made = surfaceScene({
      surfaceComputeActive: false,
      target: live,
      census,
      activeSurfaceMaterial: createSurfaceBlitMaterial(new THREE.Texture()),
      beginSurfaceSamples: () => undefined,
      beginSurfaceFullFrame: () => {
        Reflect.set(made.scene["surface"].samples, "census", null);
        return { job: {}, priorPxCostMs: null };
      },
      strips: {
        adoptBacklog: () => undefined,
        drainAsync: () => Promise.resolve(outcome),
      },
      finishSurfaceFullFrame: () => undefined,
    });
    made.scene.surface.presentSettledSurface();
    return { ...made, live, census };
  }

  it("keeps the live settled frame if preparing the centered capture throws", async () => {
    const { scene, canvas, live, census } = webglScene("done");
    Reflect.set(scene["surface"], "beginSurfaceFullFrame", () => {
      throw new Error("allocation failed");
    });
    await expect(scene.surface.captureSurfaceFrame()).rejects.toThrow(
      "allocation failed",
    );
    expect(scene.surface.surfaceRayCensus).toBe(census);
    scene.surface.presentSettledSurface();
    expect(canvas.shows).toBe(live.texture);
    expect(scene.surface.surfaceCaptureBusy).toBe(false);
  });

  it("puts the live WebGL picture back without a trace", async () => {
    const { scene, canvas, live, census } = webglScene("done");

    await scene.surface.captureSurfaceFrame();

    expect(canvas.saved).not.toBe(live.texture);
    expect(canvas.shows).toBe(live.texture);
    expect(scene.needsRender).toBe(false);
    // Still the finished picture for a thumbnail or a recording.
    expect(scene.surface.surfaceRayCensus).toBe(census);
    scene.surface.presentSettledSurface();
    expect(canvas.shows).toBe(live.texture);
  });

  it("keeps the live WebGL picture through a save that is cancelled", async () => {
    const { scene, canvas, live, census } = webglScene("cancelled");
    canvas.shows = null;

    expect(await scene.surface.captureSurfaceFrame()).toBeNull();

    // Nothing was painted, so nothing has to be repainted.
    expect(canvas.shows).toBeNull();
    expect(scene.surface.surfaceRayCensus).toBe(census);
    scene.surface.presentSettledSurface();
    expect(canvas.shows).toBe(live.texture);
  });
});

// @vitest-environment jsdom
import * as THREE from "three";
import { PictureScene, type PictureHost } from "./picture-scene";

function setup() {
  const ctx = {
    createLinearGradient: () => ({ addColorStop: vi.fn() }),
    fillRect: vi.fn(),
    clearRect: vi.fn(),
    drawImage: vi.fn(),
    putImageData: vi.fn(),
    getImageData: () => ({ data: new Uint8ClampedArray(256 * 256 * 4) }),
  };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    ctx as never,
  );
  vi.stubGlobal(
    "ImageData",
    class {
      constructor(readonly data: Uint8ClampedArray) {}
    },
  );
  const host = {
    camera: new THREE.PerspectiveCamera(50, 2),
    renderer: {} as THREE.WebGLRenderer,
    viewportWidth: 800,
    viewportHeight: 400,
    renderNeeded: false,
    solid: {
      background: vi.fn(),
      backgroundImage: vi.fn(),
      backgroundShape: vi.fn(),
    },
    backgroundChanged: vi.fn(),
    invalidate: vi.fn(),
    paintVeil: vi.fn(),
    imageLost: vi.fn(),
  } satisfies PictureHost;
  const picture = new PictureScene(host);
  picture.setFlameBackdropImage({
    width: 2,
    height: 1,
    rgba: new Uint8ClampedArray(8),
    meanRgb: [0, 1, 0],
    revision: 1,
  });
  return { picture, host };
}
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("returns the original live backdrop after centering a capture", () => {
  const { picture, host } = setup();
  const centered = picture.backdropImage;
  host.camera.setViewOffset(800, 400, 120, 0, 800, 400);
  picture.placeFlameBackdrop();
  const live = picture.backdropImage;
  expect(live).not.toBe(centered);
  host.camera.clearViewOffset();
  picture.placeFlameBackdrop();
  expect(picture.backdropImage).toBe(centered);
  host.camera.setViewOffset(800, 400, 120, 0, 800, 400);
  picture.placeFlameBackdrop();
  expect(picture.backdropImage).toBe(live);
  expect(host.backgroundChanged).toHaveBeenCalledOnce();
});

it("a gradient replaces the generated image even when it uses the original stops", () => {
  const { picture, host } = setup();
  const stops = picture.backdrop;
  picture.setBackground(stops);
  host.camera.setViewOffset(800, 400, 120, 0, 800, 400);
  picture.placeFlameBackdrop();
  expect(picture.backdropImage).toBeNull();
  expect(picture.flameBackdropPlacement().placed).toBeNull();
  expect(host.solid.background).toHaveBeenCalledWith(stops, { kind: "linear" });
});

it("restores a lost backdrop from the delivered pixels without another worker request", () => {
  const { picture, host } = setup();
  const before = picture.backdropImage;
  const canvas = picture.backdropTexture.image as HTMLCanvasElement;
  canvas.dispatchEvent(new Event("contextrestored"));
  expect(picture.backdropImage?.revision).toBeGreaterThan(before!.revision);
  expect(picture.meanColor()).toEqual([0, 1, 0]);
  expect(host.invalidate).toHaveBeenCalledOnce();
  expect(host.imageLost).not.toHaveBeenCalled();
});

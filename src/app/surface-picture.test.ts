import type { Preset } from "../examples/presets-catalog";
import { toSnapshot, type SceneSnapshot } from "./scene-snapshot";
import { presetLoadState } from "./preset-load";
import { initialState } from "./state-initial";
import type {
  SurfaceComputeFrame,
  SurfaceComputeFrameSpec,
} from "../surface/surface-compute-types";
import { createSurfaceLightingStarter } from "./surface-lighting-starters";
import { SurfacePictures } from "./surface-picture";

const SIZE = 4;
const OPTIONS = { size: SIZE, view: { width: 800, height: 600 } };

const sceneOf = (preset: Preset): SceneSnapshot =>
  toSnapshot(presetLoadState(initialState(false), preset));
const SIERPINSKI = sceneOf("sierpinski");
const PENTATOPE = sceneOf("pentatope");

/** A whole frame of one colour, or of one for each row from the bottom. */
function frame(
  { width, height }: SurfaceComputeFrameSpec,
  colorOf: (row: number, column: number) => number,
): SurfaceComputeFrame {
  const pixels = new Uint8Array(width * height * 4).fill(255);
  for (let at = 0; at < width * height; at++) {
    pixels.fill(
      colorOf(Math.floor(at / width), at % width),
      at * 4,
      at * 4 + 3,
    );
  }
  return {
    pixels,
    layers: new Uint8Array(pixels.length),
    width,
    height,
    wallMs: 0,
    gpuMs: 0,
    marchMs: 0,
    shadeMs: 0,
    passes: 1,
    truncated: false,
    counts: { hit: 0, miss: 0, exhausted: 0, active: 0, plane: 0 },
    exhaustedIndices: [],
  };
}

/** Pictures whose graphics card is played by the test. */
function studio() {
  const card = {
    available: true,
    refusesToStart: false,
    lost: false,
    made: 0,
    destroyed: 0,
    /** Frames under way, the newest last. */
    asked: [] as {
      spec: SurfaceComputeFrameSpec;
      end: (frame: SurfaceComputeFrame | null) => void;
    }[],
  };
  const pictures = new SurfacePictures(
    () => card.available,
    () => {
      if (card.refusesToStart) return Promise.reject(new Error("no card"));
      card.made += 1;
      return Promise.resolve({
        get lost() {
          return card.lost;
        },
        setSystem: () => null,
        renderFrame: (spec) =>
          new Promise((resolve) => {
            card.asked.push({ spec, end: resolve });
          }),
        cancel: () => card.asked.at(-1)?.end(null),
        destroy: () => {
          card.destroyed += 1;
        },
      });
    },
  );
  const settle = (): Promise<void> =>
    new Promise((done) => setTimeout(done, 0));
  return { card, pictures, settle };
}

const grey = (picture: Uint8ClampedArray | null, x: number, y: number) =>
  picture?.[(y * SIZE + x) * 4];

describe("a Surface picture", () => {
  it("has the renderer's bottom row at its bottom", async () => {
    const { card, pictures, settle } = studio();
    const drawn = pictures.draw(SIERPINSKI, OPTIONS);
    await settle();
    const { spec, end } = card.asked[0];
    end(frame(spec, (row) => (row < spec.height / SIZE ? 200 : 0)));
    const picture = await drawn;
    expect(picture).toHaveLength(SIZE * SIZE * 4);
    expect(grey(picture, 1, SIZE - 1)).toBe(200);
    expect(grey(picture, 1, 0)).toBe(0);
    expect(picture?.[3]).toBe(255);
  });

  it("mixes fine detail as light, which is brighter than the bytes' mean", async () => {
    const { card, pictures, settle } = studio();
    const drawn = pictures.draw(SIERPINSKI, OPTIONS);
    await settle();
    const { spec, end } = card.asked[0];
    end(frame(spec, (row, column) => ((row + column) % 2 === 0 ? 255 : 0)));
    expect(grey(await drawn, 1, 1)).toBeGreaterThan(150);
  });

  it("is none for a scene that Surface refuses, or without WebGPU", async () => {
    const { card, pictures } = studio();
    expect(await pictures.draw(sceneOf("barnsley"), OPTIONS)).toBeNull();
    card.available = false;
    expect(await pictures.draw(SIERPINSKI, OPTIONS)).toBeNull();
    expect(card.made).toBe(0);
  });

  it("falls back to the ordinary light when the real light fails", async () => {
    const { card, pictures, settle } = studio();
    const surface = { ...SIERPINSKI.surface, realLight: { mist: 0 } };
    const drawn = pictures.draw({ ...SIERPINSKI, surface }, OPTIONS);
    await settle();
    card.asked[0].end(null);
    await settle();
    const { spec, end } = card.asked[1];
    end(frame(spec, () => 90));
    expect(card.asked.map(({ spec: { realLight } }) => realLight)).toEqual([
      1, 0,
    ]);
    expect(grey(await drawn, 0, 0)).toBe(90);
  });
});

describe("Surface pictures in a row", () => {
  it("wait for each other and share one renderer", async () => {
    const { card, pictures, settle } = studio();
    const first = pictures.draw(SIERPINSKI, OPTIONS);
    const second = pictures.draw(PENTATOPE, OPTIONS);
    await settle();
    expect(card.asked).toHaveLength(1);
    card.asked[0].end(frame(card.asked[0].spec, () => 10));
    expect(grey(await first, 0, 0)).toBe(10);
    await settle();
    card.asked[1].end(frame(card.asked[1].spec, () => 20));
    expect(grey(await second, 0, 0)).toBe(20);
    expect(card.made).toBe(1);
  });

  it("get another renderer for a scene with lamps", async () => {
    const { card, pictures, settle } = studio();
    void pictures.draw(SIERPINSKI, OPTIONS);
    await settle();
    card.asked[0].end(null);
    void pictures.draw(createSurfaceLightingStarter("cathedral"), OPTIONS);
    await settle();
    expect([card.made, card.destroyed]).toEqual([2, 1]);
  });

  it("go on after one that nobody wants any more", async () => {
    const { card, pictures, settle } = studio();
    const first = pictures.draw(SIERPINSKI, OPTIONS);
    await settle();
    pictures.skip();
    expect(await first).toBeNull();
    const second = pictures.draw(PENTATOPE, OPTIONS);
    await settle();
    card.asked[1].end(frame(card.asked[1].spec, () => 20));
    expect(grey(await second, 0, 0)).toBe(20);
    expect(card.made).toBe(1);
  });

  it("start over after the graphics card was given back", async () => {
    const { card, pictures, settle } = studio();
    const first = pictures.draw(SIERPINSKI, OPTIONS);
    // Its renderer is still being made.
    pictures.release();
    expect(await first).toBeNull();
    void pictures.draw(SIERPINSKI, OPTIONS);
    await settle();
    expect(card.asked).toHaveLength(1);
    pictures.release();
    expect(card.destroyed).toBe(card.made);
  });

  it("ask nothing more of a graphics card that gave up", async () => {
    const { card, pictures, settle } = studio();
    const first = pictures.draw(SIERPINSKI, OPTIONS);
    await settle();
    card.lost = true;
    card.asked[0].end(null);
    expect(await first).toBeNull();
    expect(await pictures.draw(PENTATOPE, OPTIONS)).toBeNull();
    expect([card.made, card.asked.length]).toEqual([1, 1]);
    card.lost = false;
    pictures.release();
    void pictures.draw(PENTATOPE, OPTIONS);
    await settle();
    expect(card.made).toBe(2);
  });

  it("do not try again where no renderer can be made", async () => {
    const { card, pictures } = studio();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    card.refusesToStart = true;
    expect(await pictures.draw(SIERPINSKI, OPTIONS)).toBeNull();
    card.refusesToStart = false;
    expect(await pictures.draw(SIERPINSKI, OPTIONS)).toBeNull();
    expect(card.made).toBe(0);
    warn.mockRestore();
  });
});

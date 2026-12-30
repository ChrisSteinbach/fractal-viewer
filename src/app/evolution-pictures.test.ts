import type { Preset } from "../examples/presets-catalog";
import { DRAWING, EvolutionPictures, NO_PICTURE } from "./evolution-pictures";
import { toSnapshot, type SceneSnapshot } from "./scene-snapshot";
import { presetLoadState } from "./preset-load";
import { initialState } from "./state-initial";

const sceneOf = (preset: Preset): SceneSnapshot =>
  toSnapshot(presetLoadState(initialState(false), preset));

/** Two scenes that Points shows and two that only Surface can, in 3D and 4D. */
const SHOWN_BY_POINTS = ["sierpinski", "pentatope"] as const;
const SHOWN_BY_SURFACE_ALONE = ["mandelbulbClassic", "mandelboxBrick"] as const;

const POINTS = new Uint8ClampedArray([1, 1, 1, 255]);
const SURFACE = new Uint8ClampedArray([2, 2, 2, 255]);

function studio({ surfaceShown = false } = {}) {
  const frames: (() => void)[] = [];
  /** Surface pictures under way. */
  const tracing: {
    scene: SceneSnapshot;
    end: (pixels: Uint8ClampedArray<ArrayBuffer> | null) => void;
  }[] = [];
  const desk = {
    surfaceShown,
    pointsFail: false,
    skipped: 0,
    released: 0,
    /** Every scene whose points were drawn. */
    dotted: [] as SceneSnapshot[],
    tracing,
    /** What each tile was painted with, in order. */
    painted: {} as Record<string, string[]>,
  };
  const pictures = new EvolutionPictures({
    surfaceShown: () => desk.surfaceShown,
    pictureView: () => ({ width: 4, height: 3 }),
    pointsPicture: (scene) => {
      if (desk.pointsFail) throw new Error("no points");
      desk.dotted.push(scene);
      return POINTS;
    },
    surfacePictures: {
      draw: (scene) =>
        new Promise((resolve) => {
          tracing.push({ scene, end: resolve });
        }),
      skip: () => {
        desk.skipped += 1;
        tracing.at(-1)?.end(null);
      },
      release: () => {
        desk.released += 1;
      },
    },
    nextFrame: (run) => frames.push(run),
  });
  const show = (key: string, scene: SceneSnapshot): void =>
    pictures.show(key, scene, (picture) => {
      const painted = (desk.painted[key] ??= []);
      if (typeof picture === "string") painted.push(picture);
      else {
        const kind = picture.pixels === POINTS ? "points" : "surface";
        painted.push(picture.rough ? `rough ${kind}` : kind);
      }
    });
  const frame = (): void => frames.splice(0).forEach((run) => run());
  const settle = async (): Promise<void> => {
    do {
      while (frames.length > 0) frame();
      await new Promise((done) => setTimeout(done, 0));
    } while (frames.length > 0);
  };
  return { desk, pictures, show, frame, settle };
}

describe.each(SHOWN_BY_POINTS)("a picture of %s", (preset) => {
  const scene = sceneOf(preset);

  it("shows its points while Points is on screen", async () => {
    const { desk, show, settle } = studio();
    show("a", scene);
    await settle();
    expect(desk.painted.a).toEqual([DRAWING, "points"]);
    expect(desk.tracing).toEqual([]);
  });

  it("shows its points until the one of Surface is there", async () => {
    const { desk, show, settle } = studio({ surfaceShown: true });
    show("a", scene);
    await settle();
    expect(desk.painted.a).toEqual([DRAWING, "rough points"]);
    desk.tracing[0].end(SURFACE);
    await settle();
    expect(desk.painted.a).toEqual([DRAWING, "rough points", "surface"]);
    expect(desk.tracing).toHaveLength(1);
  });

  it("stays with its points when Surface has none", async () => {
    const { desk, show, settle } = studio({ surfaceShown: true });
    show("a", scene);
    await settle();
    desk.tracing[0].end(null);
    await settle();
    expect(desk.painted.a.at(-1)).toBe("points");
    expect(desk.tracing).toHaveLength(1);
  });

  it("follows the user from Surface to Points", async () => {
    const { desk, show, settle } = studio({ surfaceShown: true });
    show("a", scene);
    await settle();
    desk.tracing[0].end(SURFACE);
    await settle();
    desk.surfaceShown = false;
    show("a", scene);
    await settle();
    expect(desk.painted.a.slice(-2)).toEqual(["rough surface", "points"]);
  });

  it("says so when it has no points either", async () => {
    const { desk, show, settle } = studio();
    desk.pointsFail = true;
    show("a", scene);
    await settle();
    expect(desk.painted.a).toEqual([DRAWING, NO_PICTURE]);
  });
});

describe.each(SHOWN_BY_SURFACE_ALONE)("a picture of %s", (preset) => {
  const scene = sceneOf(preset);

  it("waits for the one of Surface wherever the user is", async () => {
    const { desk, show, settle } = studio();
    show("a", scene);
    await settle();
    expect(desk.painted.a).toEqual([DRAWING]);
    desk.tracing[0].end(SURFACE);
    await settle();
    expect(desk.painted.a).toEqual([DRAWING, "surface"]);
    expect(desk.dotted).toEqual([]);
  });

  it("is not there without Surface, until the dialog reopens", async () => {
    const { desk, pictures, show, settle } = studio();
    show("a", scene);
    await settle();
    desk.tracing[0].end(null);
    await settle();
    show("a", scene);
    await settle();
    expect(desk.painted.a).toEqual([DRAWING, NO_PICTURE, NO_PICTURE]);
    expect(desk.tracing).toHaveLength(1);
    pictures.rest();
    show("a", scene);
    await settle();
    expect(desk.painted.a.at(-1)).toBe(DRAWING);
    expect(desk.tracing).toHaveLength(2);
  });
});

describe("the pictures of a whole dialog", () => {
  const a = sceneOf("sierpinski");
  const b = sceneOf("pentatope");

  it("have a frame each for their points", () => {
    const { desk, show, frame } = studio();
    show("a", a);
    show("b", b);
    frame();
    expect(desk.dotted).toEqual([a]);
    frame();
    expect(desk.dotted).toEqual([a, b]);
  });

  it("are traced one at a time, in their order", async () => {
    const { desk, show, settle } = studio({ surfaceShown: true });
    show("a", a);
    show("b", b);
    await settle();
    expect(desk.tracing.map(({ scene }) => scene)).toEqual([a]);
    desk.tracing[0].end(SURFACE);
    await settle();
    expect(desk.tracing.map(({ scene }) => scene)).toEqual([a, b]);
  });

  it("are made once", async () => {
    const { desk, pictures, show, settle } = studio();
    show("a", a);
    await settle();
    pictures.clear();
    pictures.rest();
    show("a", a);
    await settle();
    expect(desk.dotted).toHaveLength(1);
    expect(desk.painted.a.at(-1)).toBe("points");
  });

  it("make room for those of the scenes shown next", async () => {
    const { desk, pictures, show, settle } = studio({ surfaceShown: true });
    show("a", a);
    await settle();
    pictures.clear();
    show("b", b);
    await settle();
    expect(desk.skipped).toBeGreaterThan(0);
    expect(desk.tracing.map(({ scene }) => scene)).toEqual([a, b]);
    expect(desk.painted.a).toEqual([DRAWING, "rough points"]);
  });

  it("are not of the scene that had the name before", async () => {
    const { desk, pictures, show, settle } = studio();
    show("a", a);
    await settle();
    pictures.forget("a");
    show("a", b);
    await settle();
    expect(desk.dotted).toEqual([a, b]);
    expect(desk.painted.a).toEqual([DRAWING, "points", DRAWING, "points"]);
  });

  it("give the graphics card back when the dialog closes", async () => {
    const { desk, pictures, show, settle } = studio({ surfaceShown: true });
    show("a", a);
    await settle();
    pictures.rest();
    desk.tracing[0].end(SURFACE);
    await settle();
    expect(desk.released).toBe(1);
    expect(desk.painted.a.at(-1)).toBe("rough points");
  });
});

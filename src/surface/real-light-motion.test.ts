import { REAL_LIGHT_BEHIND } from "./real-light-gpu";
import { type RealLightGrid, resolveRealLightRig } from "./real-light";
import type { Vec3 } from "../shape/vec";
import type { RealLightCopies } from "./real-light-copy";
import type {
  RealLightCopyPipelines,
  RealLightShape,
  RealLightView,
  ShapeCopy,
} from "./real-light-view";
import type { RealLightJobs } from "./real-light-jobs";
import type { SeenPoint } from "./real-light-levels";
import type { LitPicture, LitPipelines, RealLightLit } from "./real-light-lit";
import { Effort, litCellsAcross, RealLightMotion } from "./real-light-motion";

/** Pictures in a row, each with a part of `size` that takes `cost(size)` ms and
 * a rest that takes `rest`. Returns the sizes they were made with. */
function pictures(
  effort: Effort,
  cost: (size: number, picture: number) => number,
  { count = 120, rest = 10 } = {},
): number[] {
  const sizes: number[] = [];
  for (let i = 0; i < count; i++) {
    const { size } = effort;
    sizes.push(size);
    const ms = cost(size, i);
    effort.took(ms, ms + rest);
  }
  return sizes;
}
const SIZES = [1, 2, 4, 8, 16];
const effort = (at = 1): Effort =>
  new Effort(SIZES, at, { ms: 10, share: 0.25, power: 1 });

describe("how much a part of a moving picture does", () => {
  it("grows to all there is on a quick card", () => {
    expect(pictures(effort(), (size) => size * 0.1).at(-1)).toBe(16);
  });

  it("shrinks to the least on a slow one, and stays there", () => {
    const sizes = pictures(effort(4), (size) => size * 100);
    expect(sizes.at(-1)).toBe(1);
    expect(new Set(sizes.slice(40))).toEqual(new Set([1]));
  });

  it("settles on one size instead of going back and forth", () => {
    for (const ms of [0.7, 1.1, 1.7, 2.6, 4.1]) {
      const sizes = pictures(effort(), (size) => size * ms);
      expect(new Set(sizes.slice(60)).size).toBe(1);
    }
  });

  it("does not follow a single slow picture", () => {
    const steady = pictures(effort(), (size) => size * 1.1);
    const hiccup = pictures(effort(), (size, i) =>
      i === 80 ? 400 : size * 1.1,
    );
    expect(hiccup.at(-1)).toBe(steady.at(-1));
    expect(new Set(hiccup.slice(60)).size).toBe(1);
  });

  it("comes down after two pictures if they are slow, and to what fits", () => {
    const downAfter = (ms: number): number =>
      pictures(effort(3), (size) => (size * ms) / 8).findIndex((s) => s < 8);
    expect(downAfter(20)).toBe(6);
    expect(downAfter(200)).toBe(2);
    const slow = pictures(effort(4), (size) => size * 40, { count: 4 });
    expect(slow).toEqual([16, 16, 4, 4]);
  });

  it("may take its share of a picture that is slow for other reasons", () => {
    const cost = (size: number): number => size * 4;
    expect(pictures(effort(), cost, { rest: 5 }).at(-1)).toBe(2);
    expect(pictures(effort(), cost, { rest: 200 }).at(-1)).toBe(8);
  });

  it("starts with the largest size that fits what one took", () => {
    const start = effort();
    start.fit(20, 16);
    expect(start.size).toBe(8);
    start.fit(500, 16);
    expect(start.size).toBe(1);
  });
});

describe("lit cells across a picture", () => {
  it("are as many in every large one, and fewer in a small one", () => {
    expect(litCellsAcross(750)).toBe(litCellsAcross(2160));
    expect(litCellsAcross(150)).toBeLessThan(litCellsAcross(750));
    expect(litCellsAcross(1)).toBeGreaterThan(5);
  });
});

describe("the finer copies of a view that moves", () => {
  const whole: RealLightGrid = {
    lo: [-1.04, -1.04, -1.04],
    h: 2.08 / 224,
    dim: [224, 224, 224],
  };
  /** A wall across the view, this far down the z axis. */
  const wall = (z: number): Vec3[] =>
    Array.from({ length: 400 }, (_, i) => [
      ((i % 20) / 19 - 0.5) * 0.04,
      (Math.floor(i / 20) / 19 - 0.5) * 0.04,
      z,
    ]);
  const from = (places: Vec3[], z: number): SeenPoint[] =>
    places.map((at) => ({ at, t: z - at[2] }));
  /** From so far up the z axis, looking down it through a wide lens. */
  const viewFrom = (z: number): RealLightView => ({
    width: 480,
    height: 300,
    imageOffset: [0, 0],
    imageExtent: [480, 300],
    // prettier-ignore
    invProjView: [1, 0, 0, 0,  0, 1, 0, 0,  0, 0, -z, -1,  0, 0, z - 1, 1.01],
    eye: [0, 0, z],
    pixelAngle: 1 / 300,
    rig: resolveRealLightRig([0, 1, 0], undefined),
    behind: REAL_LIGHT_BEHIND.sky,
    floor: null,
    radius: 1,
  });

  /** An engine whose pictures see `places`, in front of a copy there is. */
  function setup() {
    const world = { places: wall(0) };
    const looks: number[] = [];
    const wanted: (readonly RealLightGrid[])[] = [];
    const litPictures: LitPicture[] = [];
    const copies = {
      copy: {
        key: "sponge",
        levels: [whole],
        madeMs: 10,
      } as unknown as ShapeCopy | null,
      shapeGroup: () => ({}),
      floors: { placeFloor: () => Promise.resolve(true) },
      rays: {
        learnRound: () => undefined,
        survey: (_: unknown, __: unknown, { eye }: RealLightView) => {
          looks.push(eye[2]);
          return Promise.resolve(from(world.places, eye[2]));
        },
      },
      finer: (
        _: unknown,
        __: unknown,
        copy: ShapeCopy,
        grids: readonly RealLightGrid[],
      ) => {
        wanted.push(grids);
        copy.levels = [whole, ...grids] as ShapeCopy["levels"];
        return Promise.resolve(grids.length);
      },
    };
    const jobs = {
      write: () => ({}),
      spent: () => 1,
      part: (_: number, __: number, run: () => unknown) => run(),
    };
    const lit = {
      draw: (
        _: unknown,
        __: unknown,
        { eye }: RealLightView,
        ___: unknown,
        how: LitPicture,
      ) => {
        litPictures.push(how);
        return Promise.resolve({ seen: from(world.places, eye[2]) });
      },
    };
    const motion = new RealLightMotion(
      jobs as unknown as RealLightJobs,
      copies as unknown as RealLightCopies,
      lit as unknown as RealLightLit,
    );
    const draw = (z: number, height = 300): Promise<unknown> =>
      motion.draw(
        { key: "sponge" } as RealLightShape,
        {} as RealLightCopyPipelines & LitPipelines,
        { ...viewFrom(z), imageExtent: [480, height] },
        { index: 0, count: 1 },
      );
    return { world, looks, wanted, motion, draw, litPictures };
  }
  const around = ({ lo, h, dim }: RealLightGrid, z: number): boolean =>
    lo[2] < z && z < lo[2] + dim[2] * h;

  it("go by what the last picture saw, without another look", async () => {
    const { looks, wanted, draw } = setup();
    await draw(0.1);
    expect(looks).toEqual([0.1]);
    await draw(0.09);
    expect(looks).toHaveLength(1);
    expect(wanted.at(-1)!.length).toBeGreaterThan(0);
    expect(wanted.at(-1)!.every((grid) => around(grid, 0))).toBe(true);
  });

  it("go by a look around once the camera has gone through the wall", async () => {
    const { world, looks, wanted, draw } = setup();
    await draw(0.02);
    world.places = wall(-0.1);
    await draw(-0.01);
    expect(looks.at(-1)).toBe(-0.01);
    expect(wanted.at(-1)!.length).toBeGreaterThan(0);
    expect(wanted.at(-1)!.every((grid) => around(grid, -0.1))).toBe(true);
  });

  it("are nothing to look for from far off, however far the camera came", async () => {
    const { looks, wanted, draw } = setup();
    await draw(3);
    await draw(6);
    expect(looks).toEqual([]);
    expect(wanted.at(-1)).toEqual([]);
  });

  it("uses fewer cells with more paths only while the camera is inside the copy", async () => {
    const { draw, litPictures } = setup();
    await draw(3);
    await draw(0.1);
    await draw(3);
    expect(litPictures.map(({ across, paths }) => [across, paths])).toEqual([
      [48, 64],
      [32, 128],
      [48, 64],
    ]);
  });

  it("keeps the minimum cell count in very small previews", async () => {
    const { draw, litPictures } = setup();
    await draw(0.1, 60);
    expect(litPictures[0]).toMatchObject({ across: 12, paths: 64 });
  });

  it("start from what the finished picture saw, not the last move", async () => {
    const { world, looks, wanted, motion, draw } = setup();
    await draw(0.1);
    world.places = wall(-0.5);
    motion.rested(from(world.places, -0.4), viewFrom(-0.4));
    looks.length = 0;
    await draw(-0.401);
    expect(looks).toEqual([]);
    expect(wanted.at(-1)!.length).toBeGreaterThan(0);
    expect(wanted.at(-1)!.every((grid) => around(grid, -0.5))).toBe(true);
  });
});

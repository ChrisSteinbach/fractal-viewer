import { realLightBlur, type RealLightBlur } from "./real-light";
import {
  blurAt,
  disc,
  lensRay,
  spreadPoint,
  throughLens,
  type LensPicture,
} from "./real-light-lens-reference";
import type { Vec3 } from "./types";

const EYE: Vec3 = [0.4, -0.2, 3];
const AHEAD: Vec3 = [0, 0, -1];
/** How large a pixel looks from a distance of 1. */
const PIXEL = 0.02;
const SIZE = 48;

/** A lens that spreads what is infinitely far off over discs of this radius. */
const lens = (far: number, focus: number, views: number): RealLightBlur => {
  const blur = far / SIZE;
  const picture = { height: SIZE, pixelAngle: PIXEL };
  return realLightBlur({ ahead: AHEAD, focus, blur }, picture, views)!;
};
/** Through the middle of the lens and the middle of a pixel. */
function through(pixel: number): Vec3 {
  const x = ((pixel % SIZE) + 0.5 - SIZE / 2) * PIXEL;
  const y = (Math.floor(pixel / SIZE) + 0.5 - SIZE / 2) * PIXEL;
  const far = Math.hypot(x, y, 1);
  return [x / far, y / far, -1 / far];
}
/** Where a ray is, this far ahead of the eye: across and up. */
function reached(ro: Vec3, rd: Vec3, depth: number): [number, number] {
  const t = (ro[2] - (EYE[2] - depth)) / -rd[2];
  return [ro[0] + rd[0] * t, ro[1] + rd[1] * t];
}

/** Boards that stand square to the way the camera looks. */
interface Board {
  depth: number;
  light: number;
  covers: (x: number, y: number) => boolean;
}
/** What the camera positions see of boards, one after the other. */
function photograph(
  boards: readonly Board[],
  blur: RealLightBlur,
  views: number,
): LensPicture {
  const near = [...boards].sort((a, b) => a.depth - b.depth);
  const positions = Array.from({ length: views }, (_, view) => {
    const light = new Float64Array(SIZE * SIZE * 3);
    const blurs = new Float64Array(SIZE * SIZE);
    for (let pixel = 0; pixel < SIZE * SIZE; pixel++) {
      const { ro, rd } = lensRay(blur, EYE, through(pixel), { pixel, view });
      const board = near.find(({ depth, covers }) =>
        covers(...reached(ro, rd, depth)),
      )!;
      light.fill(board.light, pixel * 3, pixel * 3 + 3);
      blurs[pixel] = blurAt(blur, board.depth);
    }
    return { light, blur: blurs };
  });
  return { width: SIZE, height: SIZE, positions };
}
/** One color of a picture, along the row through its middle. */
const middleRow = (picture: ArrayLike<number>): number[] =>
  Array.from({ length: SIZE }, (_, x) => picture[((SIZE / 2) * SIZE + x) * 3]);
const everywhere = (): boolean => true;
/** Left of the middle of the picture. */
const left = (x: number): boolean => x < EYE[0];

describe("a camera ray through a lens", () => {
  const blur = lens(6, 2, 32);

  it("starts on the lens and meets the others where things are sharp", () => {
    const pixel = 5 * SIZE + 40;
    const rd = through(pixel);
    const [x, y] = reached(EYE, rd, 2);
    let mean = 0;
    for (let view = 0; view < 32; view++) {
      const ray = lensRay(blur, EYE, rd, { pixel, view });
      const [dx, dy, dz] = ray.ro.map((o, a) => o - EYE[a]);
      expect(dz).toBeCloseTo(0, 12);
      expect(Math.hypot(dx, dy)).toBeLessThanOrEqual(blur.radius);
      mean += (dx ** 2 + dy ** 2) / 32;
      const [u, v] = reached(ray.ro, ray.rd, 2);
      expect(u).toBeCloseTo(x, 12);
      expect(v).toBeCloseTo(y, 12);
    }
    // A disc that is filled evenly.
    expect(mean).toBeCloseTo(blur.radius ** 2 / 2, 4);
  });

  it("spreads a point as far as the blur says", () => {
    const pixel = (SIZE / 2) * SIZE + SIZE / 2;
    const rd = through(pixel);
    for (const depth of [0.8, 1.5, 3, 40]) {
      const [x, y] = reached(EYE, rd, depth);
      let widest = 0;
      for (let view = 0; view < 512; view++) {
        const ray = lensRay(blur, EYE, rd, { pixel, view });
        const [u, v] = reached(ray.ro, ray.rd, depth);
        widest = Math.max(widest, Math.hypot(u - x, v - y) / (depth * PIXEL));
      }
      expect(widest / Math.abs(blurAt(blur, depth))).toBeCloseTo(1, 1);
    }
    expect(blurAt(blur, 0.8)).toBeLessThan(0);
    expect(blurAt(blur, 2)).toBeCloseTo(0, 12);
    expect(blurAt(blur, Infinity)).toBeCloseTo(6, 12);
  });

  it("goes through the middle where one position stands for the lens", () => {
    const one = lens(6, 2, 1);
    const rd = through(77);
    const ray = lensRay(one, EYE, rd, { pixel: 77, view: 0 });
    expect(ray).toEqual({ ro: EYE, rd });
  });

  it("has evenly spread points in every run of 2, 4, 8 and so on", () => {
    for (const size of [4, 16, 64])
      for (const from of [0, size, 3 * size]) {
        const cells = new Set<number>();
        const side = Math.sqrt(size);
        for (let i = from; i < from + size; i++) {
          const [u, v] = spreadPoint(i, 12345);
          cells.add(Math.floor(u * side) * side + Math.floor(v * side));
        }
        expect(cells.size).toBe(size);
      }
  });
});

describe("a picture through a lens", () => {
  it("stays as bright as it was where everything is equally bright", () => {
    const views = 8;
    const blur = lens(9, 2, views);
    const wall = { depth: 6, light: 0.7, covers: everywhere };
    const card = { depth: 0.9, light: 0.7, covers: left };
    for (const light of throughLens(
      blur,
      photograph([wall, card], blur, views),
    ))
      expect(light).toBeCloseTo(0.7, 9);
  });

  it("turns a far point into a disc that keeps its light", () => {
    const blur = lens(7, 2, 1);
    const pixels = SIZE * SIZE;
    const light = new Float64Array(pixels * 3);
    const point = (SIZE / 2) * SIZE + SIZE / 2;
    light[point * 3] = 100;
    const picture = throughLens(blur, {
      width: SIZE,
      height: SIZE,
      positions: [{ light, blur: new Float64Array(pixels).fill(7) }],
    });
    let sum = 0;
    let wide = 0;
    picture.forEach((l, i) => {
      if (i % 3 !== 0) return;
      const x = ((i / 3) % SIZE) - SIZE / 2;
      const y = Math.floor(i / 3 / SIZE) - SIZE / 2;
      sum += l;
      wide += l * Math.hypot(x, y) ** 2;
      if (Math.hypot(x, y) > 7 + 3) expect(l).toBeCloseTo(0, 9);
    });
    expect(sum).toBeCloseTo(100, 0);
    // The mean square distance from the middle of an even disc.
    expect(Math.sqrt((2 * wide) / sum)).toBeCloseTo(7, 0);
  });

  it("leaves a sharp edge clean in front of a blurred wall", () => {
    for (const views of [1, 32]) {
      const blur = lens(8, 1, views);
      const boards = [
        { depth: 9, light: 0.1, covers: everywhere },
        { depth: 1, light: 1, covers: left },
      ];
      const row = middleRow(throughLens(blur, photograph(boards, blur, views)));
      row.forEach((light, x) => {
        expect(light).toBeCloseTo(x < SIZE / 2 ? 1 : 0.1, 6);
      });
    }
  });

  it("softens the edge of what is in front, over what is sharp", () => {
    for (const views of [1, 32]) {
      const blur = lens(4, 3, views);
      // At half the way the blur is as strong as infinitely far off.
      const boards = [
        { depth: 3, light: 0, covers: everywhere },
        { depth: 1.5, light: 1, covers: left },
      ];
      const row = middleRow(throughLens(blur, photograph(boards, blur, views)));
      const at = (x: number): number => row[SIZE / 2 + x];
      expect(at(-7)).toBeCloseTo(1, 2);
      expect(at(7)).toBeCloseTo(0, 2);
      expect((at(-1) + at(0)) / 2).toBeCloseTo(0.5, 1);
      for (let x = 1; x < SIZE; x++)
        expect(row[x]).toBeLessThan(row[x - 1] + 0.06);
    }
  });

  /** The mean of many camera positions, and how far a plain mean and a blurred
   * picture of 32 are from it. */
  function against(
    boards: readonly Board[],
    focus: number,
  ): { plain: number; blurred: number } {
    const meanOf = ({ positions }: LensPicture): Float64Array => {
      const mean = new Float64Array(SIZE * SIZE * 3);
      for (const { light } of positions)
        for (let i = 0; i < mean.length; i++)
          mean[i] += light[i] / positions.length;
      return mean;
    };
    const many = meanOf(photograph(boards, lens(5, focus, 1024), 1024));
    const apart = (picture: Float64Array): number =>
      Math.sqrt(
        picture.reduce((sum, l, i) => sum + (l - many[i]) ** 2, 0) /
          many.length,
      );
    const blur = lens(5, focus, 32);
    const few = photograph(boards, blur, 32);
    return {
      plain: apart(meanOf(few)),
      blurred: apart(throughLens(blur, few)),
    };
  }
  /** Of every three strips this wide, the first. */
  const bars = (x: number, wide: number): boolean =>
    Math.floor(x / wide + 90) % 3 === 0;

  it("looks as very many camera positions would", () => {
    const boards = [
      {
        depth: 0.7,
        light: 0.9,
        covers: (x: number, y: number) => y > -0.2 && bars(x, 0.13),
      },
      { depth: 1.4, light: 0.5, covers: (_: number, y: number) => y > 0.05 },
      { depth: 4, light: 0.2, covers: (x: number) => bars(x, 0.5) },
      { depth: 9, light: 1, covers: everywhere },
    ];
    expect(against(boards, 1.4).blurred).toBeLessThan(0.02);
  });

  it("is far less grainy than their plain mean around small lights", () => {
    const lamps = (x: number, y: number): boolean =>
      Math.abs(((x + 9) % 1.4) - 0.7) < 0.09 &&
      Math.abs(((y + 9) % 1.4) - 0.7) < 0.09;
    const boards = [
      { depth: 4, light: 20, covers: lamps },
      { depth: 4.1, light: 0.3, covers: everywhere },
    ];
    const { plain, blurred } = against(boards, 1);
    expect(blurred).toBeLessThan(0.5 * plain);
  });
});

describe("the disc of a point", () => {
  it("gives out all of its light", () => {
    for (const radius of [0.5, 1, 2.3, 9]) {
      let sum = 0;
      for (let y = -12; y <= 12; y++)
        for (let x = -12; x <= 12; x++) sum += disc(Math.hypot(x, y), radius);
      expect(sum).toBeCloseTo(1, 1);
    }
  });
});

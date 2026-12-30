import { realLightBlur, type RealLightBlur } from "./real-light";
import {
  blurAt,
  disc,
  lensRay,
  spreadPoint,
  throughLens,
  type LensPicture,
} from "./real-light-lens-reference";
import type { Vec3 } from "../shape/vec";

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
/** How far across and up a pixel's middle is, at a depth of 1. */
const middleOf = (pixel: number): [number, number] => [
  ((pixel % SIZE) + 0.5 - SIZE / 2) * PIXEL,
  (Math.floor(pixel / SIZE) + 0.5 - SIZE / 2) * PIXEL,
];
/** Through the middle of the lens and the middle of a pixel. */
function through(pixel: number): Vec3 {
  const [x, y] = middleOf(pixel);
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
const fromTheFront = (boards: readonly Board[]): Board[] =>
  [...boards].sort((a, b) => a.depth - b.depth);
/** What the camera positions see of boards, one after the other. */
function photograph(
  boards: readonly Board[],
  blur: RealLightBlur,
  views: number,
): LensPicture {
  const near = fromTheFront(boards);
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
/** Points spread evenly over a disc of radius 1, along a spiral. */
const SPIRAL = Array.from({ length: 1024 }, (_, i): [number, number] => {
  const r = Math.sqrt((i + 0.5) / 1024);
  const turn = i * Math.PI * (3 - Math.sqrt(5));
  return [r * Math.cos(turn), r * Math.sin(turn)];
});
/** What a real lens makes of boards, one float a pixel: the mean over very many
 * of its points, by plain optics instead of the code under test. All ways through
 * the lens to one pixel meet in the sharp plane. At any other depth they are
 * apart as on the lens, times how far off that depth is. */
function trueLight(
  boards: readonly Board[],
  { focus, radius }: RealLightBlur,
): Float64Array {
  const near = fromTheFront(boards);
  return Float64Array.from({ length: SIZE * SIZE }, (_, pixel) => {
    const [x, y] = middleOf(pixel);
    let light = 0;
    for (const [u, v] of SPIRAL)
      light += near.find(({ depth, covers }) => {
        const off = radius * (1 - depth / focus);
        return covers(
          EYE[0] + x * depth + u * off,
          EYE[1] + y * depth + v * off,
        );
      })!.light;
    return light / SPIRAL.length;
  });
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

  /** How far the plain mean of 32 camera positions, and the blurred picture of
   * them, are from what the lens really makes of these boards. */
  function against(
    boards: readonly Board[],
    focus: number,
  ): { plain: number; blurred: number } {
    const blur = lens(5, focus, 32);
    const { positions, ...size } = photograph(boards, blur, 32);
    const picture = throughLens(blur, { ...size, positions });
    const exact = trueLight(boards, blur);
    const apart = (light: (pixel: number) => number): number =>
      Math.sqrt(
        exact.reduce((sum, l, i) => sum + (light(i) - l) ** 2, 0) /
          exact.length,
      );
    return {
      plain: apart((i) =>
        positions.reduce((sum, { light }) => sum + light[i * 3] / 32, 0),
      ),
      blurred: apart((i) => picture[i * 3]),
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

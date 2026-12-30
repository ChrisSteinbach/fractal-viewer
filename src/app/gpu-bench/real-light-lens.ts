/**
 * Focus blur against its CPU version (`surface/real-light-lens-reference.ts`),
 * on the copy that the check of the finished picture has made and compared.
 *
 * WHAT EACH CAMERA POSITION SAW IS TAKEN DOWN just before it is sorted into
 * layers. So a failure names where it is: the camera's rays through the lens and
 * the light on what they meet, or the picture put together from them. There is
 * a finished picture and one from cells.
 *
 * AND PICTURES THAT ARE MADE UP, of small bright things at every distance: in
 * the scenes of this check everything has something like it next to it, so that
 * hardly any of a disc's edges show.
 */
import type { RealLightBlur } from "../../surface/real-light";
import {
  REAL_LIGHT_LENS_SHARP,
  REAL_LIGHT_LENS_STRONG,
} from "../../surface/real-light-lens";
import {
  blurAt,
  lensRay,
  throughLens,
} from "../../surface/real-light-lens-reference";
import { dot, scaled } from "../../surface/real-light-reference";
import { mulberry32 } from "../../shape/rng";
import { blurOf } from "../../surface/real-light-view";
import { unpackHalves } from "./glass";
import { CellsCheck, HOW, type CellsCase } from "./real-light-cells";
import {
  comparePixels,
  raysApart,
  type PixelRay,
  type PixelsApart,
} from "./real-light-pixels";
import {
  cameraAt,
  HEIGHT,
  readBuffer,
  towardEye,
  WIDTH,
  type Inside,
} from "./real-light-shape";

/** Things are sharp this far off, in distances from the eye to the middle of
 * the shape: a little behind it. */
const FOCUS = 1.24;
/** Radius of the disc of a point infinitely far off, in pixels. */
const BLUR = 7;
/** The same for the pictures made up: one for each size of cell. */
const MADE_UP = [7, 20, 80];
/** These and the one from cells are a band of the finished picture, without its
 * last rows: the tiles and coarse cells at that edge are not whole. */
const ROWS = HEIGHT - 3;
/** Camera positions of the finished picture. */
const VIEWS = 4;
/** They see the same scene, so their light comes to the same but for this. */
const OWN_LIGHT = 0.2;

export interface LensApart {
  /** What a camera position sees through the lens, and the light on it. */
  seen: PixelsApart;
  /** The light of a blurred picture, as a share of it, and a pixel's. */
  mean: number;
  pixels: number;
  /** How many pixels of all positions went into each layer. */
  layers: Record<"nearest" | "near" | "sharp" | "far" | "farthest", number>;
}

/** What one camera position saw, 4 words a pixel, and its light, 4 floats. */
interface Position {
  pixels: Uint32Array;
  light: Float32Array;
}

/** Small bright things from a third of the focus to very far off, in front of a
 * wall that is sharp in one half of the picture and blurred in the other. Between
 * them is a gap that only the largest discs reach across. The light is in half
 * floats, and the way of pixel i goes ahead by `along`. */
function madeUp(
  { focus }: RealLightBlur,
  along: (i: number) => number,
): { pixels: Uint32Array<ArrayBuffer>; halves: Uint16Array<ArrayBuffer> } {
  const rng = mulberry32(5);
  const count = WIDTH * ROWS;
  const pixels = new Uint32Array(count * 4);
  const ts = new Float32Array(pixels.buffer);
  const halves = new Uint16Array(count * 4);
  for (let i = 0; i < count; i++) {
    const x = i % WIDTH;
    const small = rng() < 0.05 && (x < 16 || x >= 40);
    // In discs of what is infinitely far off.
    const blur = small ? 3 * rng() - 2 : x < WIDTH / 2 ? 0 : 0.9;
    ts[i * 4] = focus / (1 - blur) / along(i);
    pixels[i * 4 + 3] = 1 << 30;
    // Powers of two: 32, and from 1/8 to 1.
    for (let c = 0; c < 3; c++)
      halves[i * 4 + c] = (small ? 20 : 12 + Math.floor(rng() * 4)) << 10;
  }
  return { pixels, halves };
}

export async function checkRealLightLens(
  test: CellsCase,
  paths: number,
): Promise<LensApart> {
  const { engine, device, shape, picture, scene, eye, depth } = test;
  const { blurs, copies, jobs } = engine as unknown as Inside;
  const ahead = cameraAt(eye).forward;
  const focus = FOCUS * Math.hypot(...eye);
  const lens = { ahead, focus, blur: BLUR / HEIGHT };

  const words = async (from: string, count: number): Promise<ArrayBuffer> =>
    readBuffer(device, count * 4, (encoder, to) => {
      encoder.copyBufferToBuffer(jobs.buffers.get(from)!, 0, to, 0, count * 4);
    });
  let taken: Position[] = [];
  let blur: RealLightBlur | null = null;
  const open = blurs.open.bind(blurs);
  blurs.open = async (view, its, halves = false) => {
    const real = await open(view, its, halves);
    const count = view.width * view.height;
    blur = its;
    return {
      ...real,
      sort: async (first) => {
        const light = halves
          ? unpackHalves(await words("lit picture", count * 2))
          : new Float32Array(await words("light", count * 4));
        const pixels = new Uint32Array(await words("pixels", count * 4));
        if (first) taken = [];
        taken.push({ pixels, light });
        return real.sort(first);
      },
    };
  };

  const ray =
    (view: number) =>
    (i: number): PixelRay => {
      const middle = scaled(towardEye(eye, i), -1);
      const { ro, rd } = lensRay(blur!, eye, middle, { pixel: i, view });
      return { ro, v: scaled(rd, -1) };
    };
  const layers = { nearest: 0, near: 0, sharp: 0, far: 0, farthest: 0 };
  let mean = 0;
  let pixels = 0;
  /** A picture against the CPU's, from what its positions saw. */
  const compare = (drawn: Float32Array): void => {
    const { spread, cell, largest } = blur!;
    const count = drawn.length / 4;
    const [first, ...others] = taken.map(({ light }) =>
      light.reduce((sum, l) => sum + l, 0),
    );
    if (others.some((sum) => Math.abs(sum / first - 1) > OWN_LIGHT))
      throw new Error("A camera position has light of the ones before it");
    const positions = taken.map((position, view) => {
      const rayOf = ray(view);
      const ts = new Float32Array(position.pixels.buffer);
      const light = new Float64Array(count * 3);
      const blurs = new Float64Array(count);
      for (let i = 0; i < count; i++) {
        // The light of a finished picture comes with its weight.
        const [r, g, b, weight] = position.light.subarray(i * 4, i * 4 + 4);
        const whole = weight > 0 ? weight : 1 / taken.length;
        light.set([r / whole, g / whole, b / whole], i * 3);
        const open = position.pixels[i * 4 + 3] >>> 30 === 0;
        const c = blurAt(
          blur!,
          open ? Infinity : -ts[i * 4] * dot(rayOf(i).v, ahead),
        );
        blurs[i] = c;
        const strong =
          Math.min(spread * Math.abs(c), largest) >=
          REAL_LIGHT_LENS_STRONG * cell;
        if (Math.abs(c) < REAL_LIGHT_LENS_SHARP) layers.sharp++;
        else if (c < 0) layers[strong ? "nearest" : "near"]++;
        else layers[strong ? "farthest" : "far"]++;
      }
      return { light, blur: blurs };
    });
    const expected = throughLens(blur!, {
      width: WIDTH,
      height: count / WIDTH,
      positions,
    });
    let [mine, theirs, off] = [0, 0, 0];
    expected.forEach((light, i) => {
      const other = drawn[Math.floor(i / 3) * 4 + (i % 3)];
      mine += light;
      theirs += other;
      off += Math.abs(light - other);
    });
    mean = Math.max(mean, Math.abs(theirs / mine - 1));
    pixels = Math.max(pixels, off / mine);
  };

  try {
    const finished = await engine.render(
      shape,
      { ...picture, lens, views: VIEWS, passesPerView: 1 },
      { alive: () => true },
    );
    if (!finished) throw new Error("Real light drew no picture through a lens");
    if (taken.length !== VIEWS) throw new Error("A camera position is missing");
    compare(finished.light);
    const [{ pixels: first, light }] = taken;
    const seen = comparePixels({
      scene,
      depth,
      pixels: first,
      // Each position's light has the weight of one of them.
      light: light.map((x) => x * VIEWS),
      ray: ray(0),
      passes: () => [{ had: 0, straight: paths, paths }],
    });

    const check = new CellsCheck(test);
    const cells = await check.draw({ ...HOW, views: 2 }, scene, shape.params, {
      lens,
      height: ROWS,
    });
    compare(cells.light);
    seen.apart = Math.max(
      seen.apart,
      raysApart({ scene, pixels: taken[1].pixels, ray: ray(1) }),
    );

    for (const radius of MADE_UP) {
      const view = {
        ...picture,
        height: ROWS,
        lens: { ...lens, blur: radius / HEIGHT },
      };
      const its = blurOf(view, 1)!;
      copies.frameUniform("frame", view, copies.copy!, {
        index: 0,
        jitter: [0.5, 0.5],
        weight: 1,
        paths,
        blur: its,
      });
      const real = await blurs.open(view, its, true);
      const made = madeUp(its, (i) => -dot(towardEye(eye, i), ahead));
      const { queue } = device;
      queue.writeBuffer(jobs.buffers.get("pixels")!, 0, made.pixels);
      queue.writeBuffer(jobs.buffers.get("lit picture")!, 0, made.halves);
      if (!((await real.sort(true)) && (await real.blend())))
        throw new Error("A made-up picture was not blurred");
      compare(unpackHalves(await words("lit picture", WIDTH * ROWS * 2)));
    }
    return { seen, mean, pixels, layers };
  } finally {
    blurs.open = open;
  }
}

/**
 * Mist against its CPU version (`fractal/real-light-mist-reference.ts`), on the
 * copy that the check of the finished picture has made and compared.
 *
 * A picture in mist is the one in clear air, dimmed, and the light of the mist.
 * The clear one counts as known here, because the checks before this one are
 * its own. What is left is the mist's, and the CPU works that out from the
 * GPU's own cells of the air: for a view that moves, and for a finished picture,
 * whose cells are others and whose passes stand for camera positions.
 */
import { REAL_LIGHT_AIR_ACROSS } from "../../fractal/real-light";
import { lightCell } from "../../fractal/real-light-cells-reference";
import {
  REAL_LIGHT_MIST_PLACES,
  REAL_LIGHT_MIST_PLACES_STILL,
} from "../../fractal/real-light-mist";
import {
  airCells,
  inMist,
  mistCaught,
  mistOver,
  wayThrough,
  type MistCaught,
  type MistWay,
  type MistyAir,
} from "../../fractal/real-light-mist-reference";
import { realLightSky } from "../../fractal/real-light-reference";
import type { Vec3 } from "../../fractal/types";
import {
  CellsCheck,
  HOW,
  litScene,
  PATHS,
  type CellsApart,
  type CellsCase,
  type Table,
} from "./real-light-cells";
import { HEIGHT, PIXEL_ANGLE, towardEye, WIDTH } from "./real-light-shape";

/** Hides more than half of what the camera sees, */
const THICK = 0.3;
/** and lets it see far, where the floor fades out before the mist does. */
const THIN = 0.05;
/** Where the floor starts to fade, so that there is mist behind much of it. */
const FADE_START = 2;
/** A pixel whose mist is no further off than this, as a share of its light, is
 * right. */
const CLOSE = 0.02;
/** The CPU works out the mist of every so many pixels. */
const STRIDE = 3;

export interface MistApart extends CellsApart {
  /** Of the light of all the mist in a picture, and of its pixels', */
  mist: number;
  mistPixels: number;
  /** and the share of them that are further off than `CLOSE`: at its edges. */
  mistEdges: number;
  /** Its places that have no cell of the air to read. A finished picture asks
   * for them only once, and has a few in so few pixels. */
  unasked: number;
}

export async function checkRealLightMist(test: CellsCase): Promise<MistApart> {
  const check = new CellsCheck(test);
  const { engine, shape, eye } = test;
  const lit = litScene(test);
  const scene = { ...lit, floor: { ...lit.floor!, fadeStart: FADE_START } };
  const floor = {
    ...test.picture.floor!,
    fadeStart: FADE_START,
    key: "fades early",
  };
  const apart = { mist: 0, mistPixels: 0, mistEdges: 0, unasked: 0 };

  const compare = (
    density: number,
    pixels: Uint32Array,
    [clear, misty]: readonly Float32Array[],
    cells: Table,
    { n, views }: { n: number; views: number },
  ): void => {
    const wide = (PIXEL_ANGLE * HEIGHT) / REAL_LIGHT_AIR_ACROSS;
    const air: MistyAir = { scene, density, wide };
    let [asked, missing] = [0, 0];
    const light = airCells(air, {
      get: (key) => {
        const cell = cells.get(key);
        asked++;
        if (cell === undefined) missing++;
        return cell;
      },
    });
    const ts = new Float32Array(pixels.buffer, pixels.byteOffset);
    const ways = Array.from({ length: WIDTH * HEIGHT }, (_, i): MistWay => {
      const rd = towardEye(eye, i).map((x) => -x) as Vec3;
      const coverage = (pixels[i * 4 + 2] >>> 24) / 255;
      const seen = pixels[i * 4 + 3] >>> 30 > 0;
      return wayThrough(air, eye, rd, seen ? { t: ts[i * 4], coverage } : null);
    });
    const pictures = Array.from({ length: views }, (_, index) => {
      const made = new Map<number, MistCaught>();
      return (x: number, y: number) => {
        const i = y * WIDTH + x;
        let caught = made.get(i);
        if (!caught) {
          caught = mistCaught(air, ways[i], [x, y], { n, index, views }, light);
          made.set(i, caught);
        }
        return { way: ways[i], caught };
      };
    });
    let [mine, theirs, off, far, drawn] = [0, 0, 0, 0, 0];
    for (let i = 0; i < WIDTH * HEIGHT; i += STRIDE) {
      const way = ways[i];
      const px = [i % WIDTH, Math.floor(i / WIDTH)] as const;
      const mist: Vec3 = pictures.reduce<Vec3>(
        (sum, at) => {
          const one = mistOver(air, { width: WIDTH, height: HEIGHT, at }, px);
          return sum.map((x, c) => x + one[c] / views) as Vec3;
        },
        [0, 0, 0],
      );
      // Behind a floor that fades out is the horizon.
      const behind =
        way.open > 0 ? scene.rig.horizon : realLightSky(scene.rig, way.rd);
      const seen = [...clear.subarray(i * 4, i * 4 + 3)];
      const surface = seen.map(
        (x, c) => (x - behind[c] * way.open) / Math.max(1 - way.open, 1e-6),
      ) as Vec3;
      const expected = inMist(air, way, { surface, behind, mist });
      let worst = 0;
      for (let c = 0; c < 3; c++) {
        const wrong = misty[i * 4 + c] - expected[c];
        mine += mist[c];
        theirs += wrong;
        off += Math.abs(wrong);
        worst = Math.max(worst, Math.abs(wrong) / mist[c]);
      }
      drawn++;
      if (worst > CLOSE) far++;
    }
    apart.unasked = Math.max(apart.unasked, missing / asked);
    apart.mist = Math.max(apart.mist, Math.abs(theirs / mine));
    apart.mistPixels = Math.max(apart.mistPixels, off / mine);
    apart.mistEdges = Math.max(apart.mistEdges, far / drawn);
  };

  check.forget();
  const clear = await check.draw(HOW, scene, shape.params, { floor });
  const misty = await check.draw(HOW, scene, shape.params, {
    floor,
    mist: THICK,
  });
  const ofAir = [...misty.table].filter(([key]) => !clear.table.has(key));
  check.cells({ table: new Map(ofAir) }, (key) =>
    lightCell(scene, key, 0, PATHS),
  );
  compare(THICK, misty.pixels, [clear.light, misty.light], misty.table, {
    n: REAL_LIGHT_MIST_PLACES,
    views: 1,
  });

  const finished = async (mist: number): Promise<Float32Array> => {
    const picture = { ...test.picture, rig: scene.rig, floor, mist };
    const frame = await engine.render(shape, picture, { alive: () => true });
    if (!frame) throw new Error("Real light drew no picture in mist");
    return frame.light;
  };
  compare(
    THIN,
    misty.pixels,
    [await finished(0), await finished(THIN)],
    await check.readTable(true),
    { n: REAL_LIGHT_MIST_PLACES_STILL, views: test.picture.passesPerView },
  );
  return { ...check.apart, ...apart };
}

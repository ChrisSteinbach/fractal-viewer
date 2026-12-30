/**
 * Lit cells against their CPU version
 * (`surface/real-light-cells-reference.ts`), on the copy that the check of the
 * finished picture has just made and compared.
 *
 * TWO PARTS, so a failure names where it is: the light of the cells, then a
 * picture read from the GPU's own cells. Cells are lit in every way there is:
 * from nothing, with more light added, with some of what they held before the
 * light changed, and carried over when the levels of the copy change.
 */
import { realLightGloss, type RealLightRig } from "../../surface/real-light";
import {
  REAL_LIGHT_LIT_PATHS_STEP,
  REAL_LIGHT_LIT_WORDS,
} from "../../surface/real-light-cells";
import {
  lightCell,
  lightHolds,
  litPixel,
  rememberLight,
  type LitCell,
  type LitCells,
  type LitReading,
} from "../../surface/real-light-cells-reference";
import {
  levelAt,
  realLightSky,
  type RealLightMaterial,
  type RealLightScene,
} from "../../surface/real-light-reference";
import type { Vec3 } from "../../shape/vec";
import type {
  RealLightCompute,
  RealLightPicture,
} from "../../surface/real-light-compute";
import type { RealLightShape } from "../../surface/real-light-view";
import type { LitPicture } from "../../surface/real-light-lit";
import { unpackHalves } from "./glass";
import {
  HEIGHT,
  PIXEL_ANGLE,
  readBuffer,
  SHINE,
  SLIT,
  towardEye,
  WIDTH,
  type Inside,
} from "./real-light-shape";

/** Light paths of a new cell, and cells from the picture's top to its bottom.
 * With a fine copy the usual ones are of two sizes, the farther the larger, and
 * the few are the largest there are. Of the many, only those a mirror shows are
 * not the smallest: as large as it blurs. */
export const PATHS = 64;
const ACROSS = 40;
const ACROSS_FEW = 3;
const ACROSS_MANY = 256;
export const HOW: LitPicture = {
  views: 1,
  jitter: () => [0.5, 0.5],
  paths: PATHS,
  across: ACROSS,
  shadows: 8,
  memory: 0,
};
const wideOf = (across: number): number => (PIXEL_ANGLE * HEIGHT) / across;
/** What a turned light leaves a cell of what it held, at most. */
const MEMORY = 3 * PATHS;
/** So many cells and pixels of a picture are worked out again on the CPU. */
const CELLS = 120;
const PIXELS = 300;
/** Two places in a pixel for a picture from two camera positions. */
const PLACES = [
  [0.3, 0.4],
  [0.8, 0.7],
] as const;

export type Table = Map<number, LitCell | null>;

/** Differences from the CPU, as shares of the light there is. */
export interface CellsApart {
  /** Of the light the cells keep, and of all they keep together, */
  cells: number;
  bright: number;
  /** and of how much they see of the sun and the lamps, 0 to 1 each. */
  shown: number;
  /** From where one side gathers a cell's light to where the other does, in
   * sides of the cell. */
  moved: number;
  /** Cells that only one side has inside the shape, and those that hold
   * another number of light paths: where a cell is nearly dark, one path more
   * or less changes how much it remembers. */
  buried: number;
  paths: number;
  /** Cells that a picture needs and nobody has asked for. */
  missing: number;
  /** Of a picture's mean light, and of its pixels'. */
  mean: number;
  pixels: number;
  /** In a moving view, where the copy finishes the camera rays: how far from
   * the surface they land, in cells of the copy, and the share of pixels that
   * miss the shape although it is there. */
  landed: number;
  strayed: number;
  /** Where its cells look large, the rays go on by themselves: how far from
   * the surface they land on average, in world units. */
  closely: number;
}

interface Drawn {
  light: Float32Array;
  /** What the last camera position's pixels saw. */
  pixels: Uint32Array;
  table: Table;
}

export interface CellsCase {
  engine: RealLightCompute;
  device: GPUDevice;
  shape: RealLightShape;
  picture: RealLightPicture;
  /** What the CPU goes by: its own copy of the shape. */
  scene: RealLightScene;
  eye: Vec3;
  /** How far outside the shape a place is, below zero inside. */
  depth: (p: Vec3) => number;
  /** The shape in Chrome, the sharpest coat real light has. */
  polished: ArrayBuffer;
  name: string;
}

export class CellsCheck {
  readonly apart: CellsApart = {
    cells: 0,
    bright: 0,
    shown: 0,
    moved: 0,
    buried: 0,
    paths: 0,
    missing: 0,
    mean: 0,
    pixels: 0,
    landed: 0,
    strayed: 0,
    closely: 0,
  };

  constructor(private readonly test: CellsCase) {}

  private get inside(): Inside {
    return this.test.engine as unknown as Inside;
  }

  private async readWords(name: string, words: number): Promise<Uint32Array> {
    const { buffers } = this.inside.jobs;
    return new Uint32Array(
      await readBuffer(this.test.device, words * 4, (encoder, to) => {
        encoder.copyBufferToBuffer(buffers.get(name)!, 0, to, 0, words * 4);
      }),
    );
  }

  /** The cells of the table in use, by their keys, or of the air of a finished
   * picture, which has the other table. */
  async readTable(air = false): Promise<Table> {
    const { lit, jobs } = this.inside;
    const { set } = lit as unknown as { set: 0 | 1 };
    const of = String(air ? 1 - set : set);
    const size = (name: string): number => jobs.buffers.get(name)!.size / 4;
    const [keys, kept] = await Promise.all([
      this.readWords(`lit keys ${of}`, size("lit keys 0")),
      this.readWords(`lit cells ${of}`, size("lit cells 0")),
    ]);
    const table: Table = new Map();
    for (let slot = 0; slot < keys.length; slot++) {
      if (keys[slot] === 0) continue;
      const at = slot * REAL_LIGHT_LIT_WORDS;
      const head = kept[at + REAL_LIGHT_LIT_WORDS - 1];
      const paths = (head & 1023) * REAL_LIGHT_LIT_PATHS_STEP;
      if (head >>> 31) table.set(keys[slot], null);
      else if (paths > 0)
        table.set(keys[slot], {
          kept: unpackHalves(
            kept.slice(at, at + REAL_LIGHT_LIT_WORDS - 1).buffer,
          ),
          paths,
          moved: [10, 17, 24].map(
            (bit) => (((head >>> bit) & 127) - 63) / 32,
          ) as Vec3,
        });
    }
    return table;
  }

  async draw(
    how: LitPicture,
    scene: RealLightScene,
    params = this.test.shape.params,
    view: Partial<RealLightPicture> = {},
  ): Promise<Drawn> {
    const { engine, shape, picture } = this.test;
    const { lit, jobs, copies, begin } = this.inside;
    const pipelines = await engine.prepare(shape.code, shape.leaps);
    begin.call(engine, shape, () => true, true);
    const frame = await lit.draw(
      pipelines,
      copies.shapeGroup(shape, jobs.write("params", params)),
      { ...picture, rig: scene.rig, ...view },
      copies.copy!,
      how,
    );
    if (!frame) throw new Error("Real light drew no picture from cells");
    const [pixels, table] = await Promise.all([
      this.readWords("pixels", WIDTH * HEIGHT * 4),
      this.readTable(),
    ]);
    return {
      light: unpackHalves(frame.light.slice().buffer),
      pixels,
      table,
    };
  }

  /** The next picture finds no cells, only those it asks for. */
  forget(): void {
    this.inside.lit.release();
  }

  /** Lets the cells pass for lit by these lights. */
  keepCells(rig: RealLightRig): void {
    const { table } = this.inside.lit as unknown as {
      table: { light: string };
    };
    const [, ...rest] = JSON.parse(table.light) as unknown[];
    table.light = JSON.stringify([rig, ...rest]);
  }

  note(part: keyof CellsApart, off: number): void {
    this.apart[part] = Math.max(this.apart[part], off);
  }

  /** The light of the table's cells against the one expected of each. */
  cells(
    { table }: Pick<Drawn, "table">,
    expected: (key: number, theirs: LitCell | null) => LitCell | null,
  ): void {
    const every = Math.max(1, Math.floor(table.size / CELLS));
    let [all, off, mine, their, shownOff, movedOff] = [0, 0, 0, 0, 0, 0];
    let [buried, paths, count, at] = [0, 0, 0, 0];
    for (const [key, theirs] of table) {
      if (at++ % every > 0) continue;
      const cell = expected(key, theirs);
      count++;
      if (!cell || !theirs) {
        if (cell !== theirs) buried++;
        continue;
      }
      // They are counted in whole steps, and either side may round up.
      if (Math.abs(cell.paths - theirs.paths) > REAL_LIGHT_LIT_PATHS_STEP)
        paths++;
      for (let a = 0; a < 3; a++)
        movedOff += Math.abs(cell.moved[a] - theirs.moved[a]) / 3;
      for (let i = 0; i < 27; i++) {
        all += Math.abs(cell.kept[i]);
        off += Math.abs(cell.kept[i] - theirs.kept[i]);
      }
      for (let c = 0; c < 3; c++) {
        mine += cell.kept[c];
        their += theirs.kept[c];
      }
      for (let i = 27; i < 30; i++)
        shownOff += Math.abs(cell.kept[i] - theirs.kept[i]) / 3;
    }
    if (count < CELLS / 20)
      throw new Error(
        `${this.test.name}: only ${String(count)} cells to check`,
      );
    this.note("cells", off / all);
    this.note("bright", Math.abs(their / mine - 1));
    this.note("shown", shownOff / count);
    this.note("moved", movedOff / count);
    this.note("buried", buried / count);
    this.note("paths", paths / count);
  }

  /** A picture against the same read from the GPU's cells on the CPU: open sky,
   * matte and metal parts of the shape, metal in the narrow slit, and the floor
   * each by themselves. The metal's highlight has the exponent `shine`. */
  picture(
    { light }: Pick<Drawn, "light">,
    scene: RealLightScene,
    views: readonly {
      seen: Uint32Array;
      cells: LitCells;
      place?: readonly [number, number];
      how: LitReading;
    }[],
    shine: number = SHINE.metal,
  ): void {
    let [asked, missing] = [0, 0];
    const counted = (cells: LitCells): LitCells => ({
      get: (key) => {
        const cell = cells.get(key);
        asked++;
        if (cell === undefined) missing++;
        return cell;
      },
    });
    const every = Math.floor((WIDTH * HEIGHT) / PIXELS);
    const sums = Array.from({ length: 5 }, () => ({
      count: 0,
      mine: 0,
      theirs: 0,
      off: 0,
    }));
    for (let i = 0; i < WIDTH * HEIGHT; i++) {
      const finish = views[0].seen[i * 4 + 3];
      const metal = finish >>> 30 === 1 && ((finish >>> 10) & 1023) > 0;
      if (i % every > 0 && !metal) continue;
      const part =
        sums[!metal ? finish >>> 30 : this.inSlit(views[0], i) ? 4 : 3];
      part.count++;
      let sum: Vec3 = [0, 0, 0];
      for (const { seen, cells, place, how } of views) {
        const v = towardEye(this.test.eye, i, place);
        const one = this.pixel(
          scene,
          seen.subarray(i * 4, i * 4 + 4),
          v,
          counted(cells),
          how,
          shine,
        );
        sum = sum.map((x, c) => x + one[c] * how.weight) as Vec3;
      }
      for (let c = 0; c < 3; c++) {
        part.mine += sum[c];
        part.theirs += light[i * 4 + c];
        part.off += Math.abs(sum[c] - light[i * 4 + c]);
      }
    }
    this.note("missing", missing / asked);
    if (this.test.shape.pieces > 1 && sums[4].count < 5)
      throw new Error(`${this.test.name}: the slit is out of sight`);
    for (const { count, mine, theirs, off } of sums) {
      if (count < 5 || mine === 0) continue;
      this.note("mean", Math.abs(theirs / mine - 1));
      this.note("pixels", off / mine);
    }
  }

  /** Whether pixel i shows a wall of the slit. */
  private inSlit(
    { seen, place }: { seen: Uint32Array; place?: readonly [number, number] },
    i: number,
  ): boolean {
    const [t] = new Float32Array(seen.slice(i * 4, i * 4 + 1).buffer);
    const { eye, shape } = this.test;
    const x = eye[0] - towardEye(eye, i, place)[0] * t;
    return shape.pieces > 1 && Math.abs(x) < 1.1 * SLIT;
  }

  /** How far from the surface the camera rays of a moving view land, also in
   * cells of the copy. Those that miss are noted beside what `there` is. */
  landing({ pixels }: Drawn, there: Drawn): { off: number; cells: number }[] {
    const { eye, depth, scene } = this.test;
    const kindOf = (seen: Uint32Array, i: number): number =>
      seen[i * 4 + 3] >>> 30;
    const ts = new Float32Array(pixels.buffer, pixels.byteOffset);
    const landed: { off: number; cells: number }[] = [];
    let strayed = 0;
    for (let i = 0; i < WIDTH * HEIGHT; i++) {
      if (kindOf(pixels, i) === 1) {
        const v = towardEye(eye, i);
        const p = eye.map((e, a) => e - v[a] * ts[i * 4]) as Vec3;
        const { h } = scene.levels[Math.max(levelAt(scene.levels, p), 0)];
        const off = Math.abs(depth(p));
        landed.push({ off, cells: off / h });
      } else if (kindOf(there.pixels, i) === 1) {
        strayed++;
      }
    }
    this.note("strayed", strayed / (WIDTH * HEIGHT));
    return landed;
  }

  /** What one camera position shows in a pixel that recorded these words. */
  private pixel(
    scene: RealLightScene,
    seen: Uint32Array,
    v: Vec3,
    cells: LitCells,
    how: LitReading,
    shine: number,
  ): Vec3 {
    const kind = seen[3] >>> 30;
    const [t] = new Float32Array(seen.slice(0, 1).buffer);
    // Past its fade the floor hides the sky and shows the horizon.
    if (kind === 0)
      return t > 0
        ? scene.rig.horizon
        : realLightSky(scene.rig, v.map((x) => -x) as Vec3);
    const [r, g, b, covered] = new Uint8Array(seen.slice(2, 3).buffer);
    const color = [r, g, b].map((c) => Math.min((c / 255) ** 2.2, 0.9)) as Vec3;
    const p = this.test.eye.map((e, a) => e - v[a] * t) as Vec3;
    const matte = { color, f0: [0, 0, 0] as Vec3, a: 1, metal: 0 };
    if (kind === 2) {
      const n: Vec3 = [0, 1, 0];
      const lit = litPixel(
        scene,
        cells,
        { p, n, v, t, material: matte, onFloor: true },
        how,
      );
      const share = covered / 255;
      return lit.map(
        (x, c) => x * share + scene.rig.horizon[c] * (1 - share),
      ) as Vec3;
    }
    const part = (bit: number): number => ((seen[3] >>> bit) & 1023) / 1023;
    const metal = part(10);
    const coat = 0.04 * 2 * part(20);
    const material: RealLightMaterial = {
      color,
      f0: color.map((c) => coat + (c - coat) * metal) as Vec3,
      a: realLightGloss(metal > 0.5 ? shine : SHINE.matt, metal),
      metal,
    };
    return litPixel(
      scene,
      cells,
      { p, n: normalSeen(seen[1], v), v, t, material, onFloor: false },
      how,
    );
  }
}

/** A normal from its two packed halves, turned toward the viewer. */
function normalSeen(packed: number, v: Vec3): Vec3 {
  const [x, y] = new Int16Array(new Uint32Array([packed]).buffer);
  const e = [Math.max(x / 32767, -1), Math.max(y / 32767, -1)];
  const z = 1 - Math.abs(e[0]) - Math.abs(e[1]);
  const [a, b] =
    z >= 0
      ? e
      : [
          (1 - Math.abs(e[1])) * (e[0] >= 0 ? 1 : -1),
          (1 - Math.abs(e[0])) * (e[1] >= 0 ? 1 : -1),
        ];
  const long = Math.hypot(a, b, z);
  const n = [a / long, b / long, z / long];
  const facing = n[0] * v[0] + n[1] * v[1] + n[2] * v[2];
  if (facing >= 0) return n as Vec3;
  const turned = n.map((q, i) => q - v[i] * facing * 1.02);
  const length = Math.hypot(...turned);
  return turned.map((q) => q / length) as Vec3;
}

/** The scene of a case, on the floor the GPU found, with a wide sun and large
 * lamps, for shadows with wide edges. */
export function litScene({ engine, scene }: CellsCase): RealLightScene {
  const { floorY, floorColor } = (engine as unknown as Inside).copies.copy!;
  return {
    ...scene,
    floor: { ...scene.floor!, y: floorY!, color: floorColor },
    rig: {
      ...scene.rig,
      sunCos: 0.95,
      lamps: scene.rig.lamps.map((lamp) => ({ ...lamp, radius: 0.6 })),
    },
  };
}

/** Every way to light a cell, and pictures read from them. */
export async function checkRealLightCells(
  test: CellsCase,
): Promise<CellsApart> {
  const check = new CellsCheck(test);
  const copy = (test.engine as unknown as Inside).copies.copy!;
  const { shape, polished } = test;
  const scene = litScene(test);
  const how = {
    wide: wideOf(ACROSS),
    shadows: HOW.shadows,
    index: 0,
    weight: 1,
  };

  const first = await check.draw(HOW, scene);
  check.cells(first, (key) => lightCell(scene, key, 0, PATHS));
  check.picture(first, scene, [
    { seen: first.pixels, cells: first.table, how },
  ]);

  // The lights have gone around a corner and the cells do not know. All those
  // around a pixel may be sure of what its own rays find otherwise.
  const around = ([x, y, z]: Vec3): Vec3 => [z, y, -x];
  const elsewhere: RealLightScene = {
    ...scene,
    rig: {
      ...scene.rig,
      sunDir: around(scene.rig.sunDir),
      sunCos: 0.9999,
      lamps: scene.rig.lamps.map((lamp) => ({
        ...lamp,
        position: around(lamp.position),
        normal: around(lamp.normal),
        radius: 0.02,
      })),
    },
  };
  check.keepCells(elsewhere.rig);
  const late = await check.draw(HOW, elsewhere);
  check.picture(late, elsewhere, [
    { seen: late.pixels, cells: late.table, how },
  ]);

  const large = await check.draw({ ...HOW, across: ACROSS_FEW }, scene);
  check.picture(large, scene, [
    {
      seen: large.pixels,
      cells: large.table,
      how: { ...how, wide: wideOf(ACROSS_FEW) },
    },
  ]);

  // The same view again: its cells get more light in what time is left over,
  // once it is known how long that takes.
  const grown: Table = new Map();
  for (let i = 0; i < 6 && grown.size === 0; i++) {
    const moving = await check.draw({ ...HOW, asks: 1 }, scene);
    for (const { cells } of check.landing(moving, first))
      check.note("landed", cells);
    for (const [key, cell] of moving.table)
      if (cell && cell.paths > PATHS) grown.set(key, cell);
  }
  // As if its pixels were so small that the copy's cells look large.
  const tiny = 1e-6;
  const close = check.landing(
    await check.draw(
      { ...HOW, asks: 1, across: HOW.across * tiny },
      scene,
      shape.params,
      { pixelAngle: test.picture.pixelAngle * tiny },
    ),
    first,
  );
  const all = close.reduce((sum, { off }) => sum + off, 0);
  check.note("closely", all / close.length);
  check.cells({ table: grown }, (key, theirs) =>
    lightCell(scene, key, 0, theirs!.paths),
  );

  // Sharp mirrors.
  if (shape.pieces === 1) {
    const seen: Uint32Array[] = [];
    for (const place of PLACES) {
      check.forget();
      const one = await check.draw(
        { ...HOW, jitter: () => place },
        scene,
        polished,
      );
      seen.push(one.pixels);
      check.picture(
        one,
        scene,
        [{ seen: one.pixels, cells: one.table, place, how }],
        SHINE.chrome,
      );
    }
    // Each camera position's by a facet of its own.
    check.forget();
    const both = await check.draw(
      {
        ...HOW,
        views: PLACES.length,
        jitter: (view) => PLACES[view],
        across: ACROSS_MANY,
      },
      scene,
      polished,
    );
    check.picture(
      both,
      scene,
      PLACES.map((place, index) => ({
        seen: seen[index],
        cells: both.table,
        place,
        how: {
          ...how,
          wide: wideOf(ACROSS_MANY),
          index,
          weight: 1 / PLACES.length,
        },
      })),
      SHINE.chrome,
    );
  }

  // Another light, which some cells remember the old one in.
  const { rig } = scene;
  const other: RealLightScene = {
    ...scene,
    rig: {
      ...rig,
      sun: rig.sun.map((x) => x * 0.6) as Vec3,
      zenith: rig.zenith.map((x) => x * 1.2) as Vec3,
      lamps: rig.lamps.map((lamp, i) =>
        i === 0 ? { ...lamp, intensity: lamp.intensity * 0.6 } : lamp,
      ),
    },
  };
  const before = (await check.draw(HOW, scene)).table;
  const turned = await check.draw({ ...HOW, memory: MEMORY }, other);
  check.cells(turned, (key) => {
    const now = lightCell(other, key, 0, PATHS);
    return now && rememberLight(now, before.get(key), MEMORY);
  });
  check.picture(turned, other, [
    { seen: turned.pixels, cells: turned.table, how },
  ]);

  // The finest level goes: cells elsewhere stay as they are, and those that lie
  // in it get light through the copy that is left.
  if (copy.levels.length > 1) {
    const { levels } = copy;
    copy.levels = levels.slice(0, -1);
    const coarser = { ...other, levels: other.levels.slice(0, -1) };
    const moved = await check.draw({ ...HOW, memory: MEMORY }, coarser);
    copy.levels = levels;
    const stay: Table = new Map();
    const relit: Table = new Map();
    for (const [key, cell] of moved.table)
      if (turned.table.get(key))
        (lightHolds(coarser, other.levels, key) ? stay : relit).set(key, cell);
    check.cells({ table: stay }, (key) => turned.table.get(key)!);
    check.cells({ table: relit }, (key) => {
      const now = lightCell(coarser, key, 0, PATHS);
      return now && rememberLight(now, turned.table.get(key), MEMORY);
    });
  }
  return check.apart;
}

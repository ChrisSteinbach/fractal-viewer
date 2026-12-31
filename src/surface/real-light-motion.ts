/**
 * Real light for a view that moves: which copies of the shape its pictures go
 * by, and how much light they can afford. `real-light-lit.ts` lights them.
 *
 * THE CAMERA MOVES: the copy stays, and nearly all the light with it. Finer
 * copies come and go with the view.
 *
 * THE SHAPE TURNS, as every 4D shape does under its rotation, or it is edited:
 * each picture gets a rough copy of its own, in the place where the last
 * picture found the shape.
 *
 * WHAT IT COSTS SETS WHAT IT DOES. A copy and the light in its cells take the
 * same time at any picture size, so a slow graphics card gets smaller copies
 * and fewer light paths, one step at a time.
 */
import {
  REAL_LIGHT_CELLS,
  realLightGrid,
  type RealLightGrid,
} from "./real-light";
import { REAL_LIGHT_COPY_JOBS, type RealLightCopies } from "./real-light-copy";
import type {
  CopyPlan,
  RealLightCopyPipelines,
  RealLightShape,
  RealLightView,
  ShapeCopy,
} from "./real-light-view";
import { floorUnder } from "./real-light-floor";
import type { Vec3 } from "../shape/vec";
import type { RealLightJobs } from "./real-light-jobs";
import {
  growGrid,
  holdsBox,
  keepLevels,
  mayNeedFiner,
  resizeGrid,
  sameGrid,
  scannedBox,
  type SeenPoint,
  stillSeen,
} from "./real-light-levels";
import type { LitFrame, LitPipelines, RealLightLit } from "./real-light-lit";

/** Cells along the longest side of a copy made while the view moves. */
const COPY_CELLS = [64, 96, 128, 160, REAL_LIGHT_CELLS] as const;
/** Light paths of a new cell. */
const LIGHT_PATHS = [16, 32, 64, 128, 256] as const;
/** How often a camera ray asks the exact shape before the copy decides where
 * it lands, which lets the shape swell by half a cell. From 32 on that does
 * not show; with 16, small parts of a turning shape are blobs. */
const RAY_ASKS = [4, 8, 16, 32, 64] as const;
/** What new finer copies may take between two pictures, in ms, or if that is
 * more as a share of a picture. */
const FINER_MS = 12;
const FINER_SHARE = 0.35;
/** A copy with twice the cells along each side takes about 2 to this power
 * times as long: most of the work is at the surface. */
const COPY_POWER = 2.5;

/** Lit cells from a picture's top to its bottom, */
const LIT_ACROSS = 48;
/** but none smaller than this many pixels, */
const LIT_PIXELS = 5;
/** nor fewer of them than this. */
const LIT_LEAST = 12;
/** Inside the shape's grid, spend the light budget on more paths in fewer
 * cells. Narrow openings are too rare to sample well with the exterior mix. */
const INTERIOR_CELL_SHARE = 2 / 3;
const INTERIOR_PATH_FACTOR = 2;
/** Rays a pixel in half shadow sends to a light itself. */
export const REAL_LIGHT_OWN_SHADOWS = 32;
/** What a cell of a turning shape remembers, in shares of its base paths. */
const MEMORY = 3;
/** A camera that has come this share of the way to what it saw looks around
 * again. */
const STRAYED = 0.25;
/** How much of the work on a picture making its copy counts for, if it does. */
const COPY_SHARE = 0.6;

/** Kinds of job that take the same time at any picture size. */
export const REAL_LIGHT_FIXED_JOBS = [
  ...REAL_LIGHT_COPY_JOBS,
  "probe",
  "floor rays",
  "fill",
  "more",
];

/** Lit cells across a picture this many pixels high. */
export function litCellsAcross(height: number): number {
  return Math.min(LIT_ACROSS, Math.max(LIT_LEAST, height / LIT_PIXELS));
}

/** One of several sizes for a part of the picture. It goes up a step once
 * several pictures in a row have shown that there is time for more, and down
 * once they have shown that it takes too long. */
export class Effort {
  private votes = 0;

  /** The part may take `ms`, or if that is more this `share` of the picture.
   * Its time grows with this `power` of its size. */
  constructor(
    private readonly sizes: readonly number[],
    private at: number,
    private readonly budget: { ms: number; share: number; power: number },
  ) {}

  get size(): number {
    return this.sizes[this.at];
  }

  /** The largest size that fits, when one of `size` took this long. */
  fit(ms: number, size: number, most = this.budget.ms): void {
    const { power } = this.budget;
    const fits = this.sizes.filter((s) => ms * (s / size) ** power <= most);
    this.at = Math.max(0, fits.length - 1);
    this.votes = 0;
  }

  /** The part took `ms` of a picture's `whole` time. Returns whether the size
   * is another one now. */
  took(ms: number, whole: number): boolean {
    const { ms: least, share, power } = this.budget;
    const budget = Math.max(least, share * whole);
    const next = this.sizes.at(this.at + 1);
    // Slow pictures count more, as there will not be many.
    const weight = Math.min(PATIENCE / 2, Math.max(1, whole / SLOW_MS));
    let vote = 0;
    if (ms > 1.5 * budget) vote = this.at === 0 ? 0 : -weight;
    else if (next && ms * (next / this.size) ** power <= budget) vote = weight;
    this.votes = vote * this.votes <= 0 ? vote : this.votes + vote;
    if (Math.abs(this.votes) < PATIENCE) return false;
    if (this.votes > 0) {
      this.at++;
      this.votes = 0;
    } else {
      this.fit(ms, this.size, budget);
    }
    return true;
  }
}
/** Pictures in a row that must agree before a size changes, */
const PATIENCE = 6;
/** or down to two of them if they take longer than this, in ms. */
const SLOW_MS = 50;

/** With faded maps a picture is the mean of several, each with another choice
 * of them solid or gone. They take turns, so each has a shape of its own. */
export interface RealLightState {
  index: number;
  count: number;
}

/** What a picture saw, and from where. */
interface SeenFrom {
  seen: readonly SeenPoint[];
  eye: Vec3;
  /** How long it took if it was one of a moving view, in ms. */
  ms: number;
}

export class RealLightMotion {
  /** Where the next copy of a shape that turns goes, for each state. */
  private readonly turns: (CopyPlan | undefined)[] = [];
  /** What the last picture saw. */
  private last: SeenFrom | null = null;
  /** The last finer copy that was made on its own. */
  private finer: { ms: number; cells: number } | null = null;
  private readonly copyCells = new Effort(COPY_CELLS, 1, {
    ms: 8,
    share: 0.25,
    power: COPY_POWER,
  });
  private readonly paths = new Effort(LIGHT_PATHS, 2, {
    ms: 10,
    share: 0.35,
    power: 1,
  });
  private readonly asks = new Effort(RAY_ASKS, 3, {
    ms: 20,
    share: 0.35,
    power: 0.8,
  });

  constructor(
    private readonly jobs: RealLightJobs,
    private readonly copies: RealLightCopies,
    private readonly lit: RealLightLit,
  ) {}

  /** What is to come has nothing to do with what has been. */
  release(): void {
    this.turns.length = 0;
    this.last = null;
    this.finer = null;
  }

  /** A picture of another kind was made, a finished one or a clip's: this is
   * what it saw, and its copy is the one there is. */
  rested(seen: readonly SeenPoint[], { eye }: RealLightView): void {
    this.last = { seen, eye, ms: 0 };
    this.turns.length = 0;
  }

  /** One picture, or null when told to stop. */
  async draw(
    shape: RealLightShape,
    pipelines: RealLightCopyPipelines & LitPipelines,
    view: RealLightView,
    state: RealLightState,
  ): Promise<LitFrame | null> {
    const { jobs, copies, turns } = this;
    const { pixelAngle } = view;
    const started = performance.now();
    const before = copies.copy;
    const turned = before?.key !== shape.key;
    const plan = turned
      ? (turns[state.index] ?? this.planTurn(before))
      : undefined;
    let seen = this.stillInView(view);
    let copy: ShapeCopy | null = before;
    if (turned) {
      const cells = this.copyCells.size;
      if (plan)
        plan.grids = seen
          ? keepLevels(plan.grids, seen, pixelAngle, cells)
          : plan.grids.slice(0, 1);
      copy = await jobs.part(0, COPY_SHARE, () =>
        plan
          ? copies.again(shape, pipelines, plan)
          : copies.whole({ ...shape, cells }, pipelines, true),
      );
    }
    if (!copy) return null;
    const group0 = copies.shapeGroup(shape, jobs.write("params", shape.params));
    let finer: number | null = 0;
    if (copy.levels.length > 0 && !(plan && seen)) {
      seen ??= mayNeedFiner(copy.levels[0], view.eye, pixelAngle)
        ? await copies.rays.survey(group0, pipelines, view, copy, true)
        : [];
      if (!seen) return null;
      const wanted = this.planFiner(copy, seen, pixelAngle);
      finer = await copies.finer(shape, pipelines, copy, wanted);
      if (finer === null) return null;
    }
    const { floor } = view;
    // A turning shape stands on the last picture's floor. This one's is found
    // for the next.
    const later =
      plan !== undefined &&
      floor !== null &&
      !floor.shapes &&
      copy.floorY !== null &&
      copy.floorKey === floor.key &&
      copy.levels.length > 0;
    const placed = await (later
      ? copies.rays.sendFloorRays(group0, pipelines, view, copy, true)
      : copies.floors.placeFloor(group0, pipelines, view, copy, true));
    if (!placed) return null;
    const basePaths = this.paths.size;
    const across = litCellsAcross(view.imageExtent[1]);
    const coarse = copy.levels[0];
    const interiorPaths = basePaths * INTERIOR_PATH_FACTOR;
    const interiorAcross = across * INTERIOR_CELL_SHARE;
    const interior =
      coarse !== undefined &&
      interiorAcross >= LIT_LEAST &&
      interiorPaths <= LIGHT_PATHS[LIGHT_PATHS.length - 1] &&
      holdsBox(coarse, [view.eye, view.eye], 0);
    const done = turned ? COPY_SHARE : 0;
    const frame = await jobs.part(done, 1 - done, () =>
      this.lit.draw(pipelines, group0, view, copy, {
        views: 1,
        jitter: () => [0.5, 0.5],
        paths: interior ? interiorPaths : basePaths,
        across: interior ? interiorAcross : across,
        shadows: REAL_LIGHT_OWN_SHADOWS,
        // Another state's light would show pieces that are not there.
        memory: state.count > 1 ? 0 : MEMORY * basePaths,
        asks: this.asks.size,
      }),
    );
    if (!frame) return null;

    // What this picture has found out is for the next one.
    const whole = performance.now() - started;
    const copyMs = jobs.spent(REAL_LIGHT_COPY_JOBS);
    this.asks.took(jobs.spent(["view"]), whole);
    copies.rays.learnRound();
    // Only a picture that lights every cell shows what the light costs.
    if (turned && before) this.paths.took(jobs.spent(["fill"]), whole);
    if (copy.levels.length === 0) return frame;
    if (plan) copy.madeMs = copyMs;
    if (finer > 0 && !turned) {
      const cells = Math.max(...copy.levels.at(-1)!.dim);
      this.finer = { ms: copyMs / finer, cells };
    }
    this.last = { seen: frame.seen, eye: view.eye, ms: whole };
    if (!turned) return frame;
    if (!plan) {
      turns[state.index] = { grids: [...copy.levels], floorY: copy.floorY };
      return frame;
    }
    const cells = this.copyCells.size;
    const [level, ...others] = copy.levels;
    const box = scannedBox(frame.tally);
    if (box && !holdsBox(level, box, 1)) {
      // The shape has outgrown its copy: once more, in a grid that fits.
      const grid = realLightGrid(box[0], box[1], cells);
      turns[state.index] = { grids: [grid], floorY: copy.floorY };
      copy.key = "";
      return this.draw(shape, pipelines, view, state);
    }
    let grids = [box ? growGrid(level, box, cells) : level, ...others];
    if (this.copyCells.took(copyMs, whole))
      grids = grids.map((grid) => resizeGrid(grid, this.copyCells.size));
    turns[state.index] = {
      grids,
      floorY: later ? floorUnder(level, frame.tally) : copy.floorY,
    };
    return frame;
  }

  /** The first copy of a shape that starts to turn goes where the copy there
   * is has been. */
  private planTurn(copy: ShapeCopy | null): CopyPlan | undefined {
    if (!copy || copy.levels.length === 0) return undefined;
    if (copy.madeMs > 0) this.copyCells.fit(copy.madeMs, longest(copy));
    const { size } = this.copyCells;
    return {
      grids: copy.levels.map((grid) => resizeGrid(grid, size)),
      floorY: copy.floorY,
    };
  }

  /** What of the last picture this view still sees. Null when that tells
   * little: the camera has come far, for how near those places were, and may
   * have gone through a wall. */
  private stillInView(view: RealLightView): SeenPoint[] | null {
    const { last } = this;
    if (!last || last.seen.length === 0) return null;
    const moved = Math.hypot(...view.eye.map((x, a) => x - last.eye[a]));
    const near = last.seen.map(({ t }) => t).sort((a, b) => a - b);
    return moved < STRAYED * near[near.length >> 1]
      ? stillSeen(last.seen, view)
      : null;
  }

  /** The finer copies a view needs, as large as there is time for. */
  private planFiner(
    copy: ShapeCopy,
    seen: readonly SeenPoint[],
    pixelAngle: number,
  ): RealLightGrid[] {
    const { levels } = copy;
    const ms = this.last?.ms ?? 0;
    const plan = (count: number): RealLightGrid[] =>
      keepLevels(levels, seen, pixelAngle, this.finerCells(copy, ms, count));
    const next = plan(1);
    const fresh = next.filter((grid) => !levels.some((l) => sameGrid(l, grid)));
    return (fresh.length > 1 ? plan(fresh.length) : next).slice(1);
  }

  /** The size of so many finer copies that can be made between two pictures,
   * when one picture takes this long. */
  private finerCells(copy: ShapeCopy, whole: number, count: number): number {
    const { ms, cells } = this.finer ?? {
      ms: copy.madeMs,
      cells: longest(copy),
    };
    const most = Math.max(FINER_MS, FINER_SHARE * whole) / count;
    const fits = COPY_CELLS.filter(
      (size) => ms * (size / cells) ** COPY_POWER <= most,
    );
    return fits.at(-1) ?? COPY_CELLS[0];
  }
}

/** Cells along the longest side of a copy's first level. */
const longest = (copy: ShapeCopy): number => Math.max(...copy.levels[0].dim);

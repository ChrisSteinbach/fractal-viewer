/**
 * The camera rays through a scene's shape and its copy: the picture's, the few
 * that look around, and those that find the floor. A ray stops after a few
 * exact distances and goes on in the next job.
 */
import {
  REAL_LIGHT_FLOOR_RAYS,
  REAL_LIGHT_JOB_FRESH,
  REAL_LIGHT_PROBE_TILES,
  REAL_LIGHT_TALLY as TALLY,
  REAL_LIGHT_TILE,
  REAL_LIGHT_JOB_MOVING,
  REAL_LIGHT_LARGE_ASKS,
  REAL_LIGHT_VIEW_QUERIES,
} from "../fractal/real-light-gpu";
import { JOB_TARGET_MS } from "./job-pacer";
import type { RealLightJobs } from "./real-light-jobs";
import { pointsSeen } from "./real-light-levels";
import type { SeenPoint } from "./real-light-levels";
import type {
  RealLightView,
  RealLightCopyPipelines,
  RealLightPass,
  ShapeCopy,
} from "./real-light-view";
import { SURVEY_PASS } from "./real-light-view";

/** When every job of a round takes longer than this, it is not their size that
 * makes them long but single rays, which ask for too much at once. */
const JOB_LONG_MS = 50;
/** The most exact distances one ray can ask for: its march, then the closing
 * of the gap in front of its hit. */
const CLOSING_QUERIES = 12;
const ALL_QUERIES = REAL_LIGHT_VIEW_QUERIES + CLOSING_QUERIES;
/** The rays that find the floor under a turning shape take up to this many
 * rounds without asking in between which are done: the answer takes longer
 * than skipping those. */
const BLIND_ROUNDS = 3;
/** A round of a moving view's camera rays is to take between this and that, in
 * ms. */
const ROUND_SHORT_MS = 8;
const ROUND_LONG_MS = 20;
/** Another shape may cost this many times as much a ray as the last. */
const STRANGE = 16;
/** Camera rays across the picture that find where finer copies belong. */
const PROBE_COLUMNS = 48;
/** In a moving view each of them asks the shape this often before the copy
 * decides where it lands. */
const PROBE_ASKS = 16;
/** A tile of them may cost this many times what one of a picture's does. */
const PROBE_OVER = 4;
/** A cell of the copy looks small while it is at most this many pixels wide. */
const SMALL_PIXELS = 8;

/** One kind of rays that go on until all are done. */
interface Rays {
  /** Whose size their jobs go by. */
  cost: string;
  /** Searches a ray may make in one job. It makes them one after another, so
   * however few rays a job has, they set its length. */
  queries: number;
}

export const FLOOR_NAMES = {
  frame: "floor frame",
  pixels: "floor pixels",
  light: "floor light",
  side: "floor side",
};

/** The buffers of the passes that find the floor and its color. */
export function floorBuffers(jobs: RealLightJobs): void {
  jobs.buffer("floor pixels", REAL_LIGHT_FLOOR_RAYS ** 2 * 16);
  jobs.buffer("floor light", 16);
  jobs.buffer("floor side", 16);
}

/** What binds the copy and its view for a set of rays. */
export interface RealLightBindings {
  frameUniform(
    name: string,
    view: RealLightView,
    copy: Pick<ShapeCopy, "levels" | "floorY" | "floorColor">,
    pass: RealLightPass,
  ): void;
  viewGroup(names: typeof FLOOR_NAMES): GPUBindGroup;
}

export class RealLightRays {
  private readonly atRest: Rays = { cost: "march", queries: 1 };

  /** The rays that find the floor under a turning shape. */
  private readonly floor: Rays = { cost: "floor march", queries: 1 };

  /** Searches a camera ray of a moving view may make in one round, or null to
   * begin with as many as at rest, */
  private round: number | null = null;

  /** and the most that any ray of the last picture could make. */
  private searches = 1;

  /** Searches for one exact distance, of the shape being drawn. */
  pieces = 1;

  constructor(
    private readonly jobs: RealLightJobs,
    private readonly bound: RealLightBindings,
  ) {}

  /** The next shape is another: its rays may ask for much more, so they set
   * out with fewer searches a job. */
  unfamiliar(sameCode: boolean): void {
    const strange = sameCode ? STRANGE : Infinity;
    const fewer = (queries: number): number =>
      Math.max(1, Math.ceil(queries / strange));
    for (const rays of [this.atRest, this.floor])
      rays.queries = fewer(rays.queries);
    this.round = null;
  }

  /** What each pixel sees: its camera ray to the end, then the color and the
   * normal there. In a moving view the copy finishes the rays that have asked
   * the shape itself so many times. */
  async look(
    pipelines: RealLightCopyPipelines,
    group0: GPUBindGroup,
    group1: GPUBindGroup,
    { width, height, pixelAngle }: RealLightView,
    asks?: number,
  ): Promise<boolean> {
    const { jobs } = this;
    const across = Math.ceil(width / REAL_LIGHT_TILE);
    const tiles = across * Math.ceil(height / REAL_LIGHT_TILE);
    const rays = (count: number): void => {
      jobs.submit(pipelines.march, group0, group1, count);
    };
    const seen = await (asks === undefined
      ? this.march("view", tiles, across, rays)
      : this.glance("view", tiles, across, rays, asks, {
          large: REAL_LIGHT_LARGE_ASKS,
          small: SMALL_PIXELS * pixelAngle,
        }));
    if (!seen) return false;
    const flags = asks === undefined ? 0 : REAL_LIGHT_JOB_MOVING;
    return jobs.paced("resolve", tiles, (first, count) => {
      for (let done = 0; done < count; done += REAL_LIGHT_PROBE_TILES) {
        const some = Math.min(count - done, REAL_LIGHT_PROBE_TILES);
        jobs.setJob({ first: first + done, total: tiles, across, flags });
        jobs.submit(pipelines.probes, group0, group1, some, 4);
        jobs.submit(pipelines.resolve, group0, group1, some);
      }
    });
  }

  /** Trace the camera rays of a moving view: in rounds over the whole picture,
   * without asking in between which rays are done.
   *
   * A round takes as long as the longest searches of any one ray. So a scene
   * whose single searches are slow is quickest with few of them in a round:
   * MEASURED at 480x300 (RX 7900 XTX), Hyper-KIFS takes 93 ms with one, 126
   * with two and over 300 with eight. Light scenes take the same with any. */
  private async glance(
    kind: "view" | "probe",
    tiles: number,
    across: number,
    submit: (count: number) => void,
    piece: number,
    /** Cells above some size at distance 1 are too large to decide so soon. */
    cells = { large: 0, small: 1e30 },
  ): Promise<boolean> {
    const { jobs } = this;
    const asks = Math.max(piece, cells.large);
    const searches = this.pieces * (asks + CLOSING_QUERIES);
    const [stamp] = new Uint32Array(new Float32Array([cells.small]).buffer);
    this.searches = searches;
    this.round ??= this.atRest.queries;
    const steps = Math.min(this.round, searches);
    for (let done = 0; done < searches; done += steps) {
      const starts = done === 0;
      const flags = REAL_LIGHT_JOB_MOVING | (starts ? REAL_LIGHT_JOB_FRESH : 0);
      const job = { total: tiles, across, steps, flags, piece, stamp };
      const going = await jobs.paced(
        kind,
        tiles,
        (first, count) => {
          jobs.setJob({ first, ...job });
          submit(count);
        },
        starts ? kind : `${kind} on`,
      );
      if (!going) return false;
    }
    return true;
  }

  /** Choose the size of the next picture's rounds by how long the last one's
   * took. */
  learnRound(): void {
    const { jobs, round, searches } = this;
    if (round === null) return;
    const longest = jobs.longestOf("view");
    let next = round;
    if (longest > ROUND_LONG_MS) next = Math.ceil(round / 2);
    else if (longest < ROUND_SHORT_MS && round < searches) next *= 2;
    if (next === round) return;
    this.round = next;
    for (const cost of ["view", "view on", "probe", "probe on"])
      jobs.pacer.goOn(cost, round, next);
  }

  /** Trace one set of rays to the end, however many jobs that takes. */
  private async march(
    kind: string,
    tiles: number,
    across: number,
    submit: (count: number) => void,
    rays = this.atRest,
  ): Promise<boolean> {
    const { jobs } = this;
    const searches = ALL_QUERIES * this.pieces;
    const costs = [rays.cost, `${rays.cost} on`];
    const run = (
      steps: number,
      flags: number,
      cost: string,
    ): Promise<boolean> =>
      jobs.paced(
        kind,
        tiles,
        (first, count) => {
          jobs.setJob({ first, total: tiles, across, steps, flags });
          submit(count);
        },
        cost,
      );
    if (rays === this.floor) {
      const alone = jobs.pacer.expects(rays.cost, 1) ?? 0;
      if (alone > JOB_LONG_MS)
        rays.queries = Math.ceil((rays.queries * JOB_TARGET_MS) / alone);
      const { queries } = rays;
      if (queries * BLIND_ROUNDS >= searches) {
        for (let done = 0; done < searches; done += queries) {
          const steps = Math.min(queries, searches - done);
          const going = await (done === 0
            ? run(steps, REAL_LIGHT_JOB_FRESH, costs[0])
            : run(steps, 0, costs[1]));
          if (!going) return false;
        }
        return true;
      }
    }
    let flags = REAL_LIGHT_JOB_FRESH;
    let steps = rays.queries;
    for (let round = 0; round < searches; round++) {
      jobs.setTally(TALLY.active, new Uint32Array(1));
      const cost = round === 0 ? costs[0] : costs[1];
      const asked = steps;
      await jobs.finishJobs();
      jobs.longest = 0;
      jobs.shortest = Infinity;
      if (!(await run(asked, flags, cost))) return false;
      await jobs.finishJobs();
      flags = 0;
      // More distances a job while twice or four times as many still fit, fewer
      // when single rays make the jobs long. Full jobs of few steps are quicker
      // than small ones of many, which leave the GPU half empty.
      const room = JOB_TARGET_MS / jobs.longest;
      const more = room >= 4 ? 4 : room >= 2 ? 2 : 1;
      const fit = jobs.shortest > JOB_LONG_MS ? room : more;
      steps = Math.min(searches, Math.max(1, Math.floor(asked * fit)));
      jobs.pacer.goOn(cost, asked, steps, costs[1]);
      jobs.settled.add(costs[1]);
      if (round === 0) {
        rays.queries = steps;
        jobs.pacer.goOn(cost, asked, steps);
      }
      if (asked >= searches) return true;
      const tally = await jobs.readTally();
      if (!jobs.alive()) return false;
      if (tally[TALLY.active] === 0) return true;
      jobs.report(1 - tally[TALLY.active] / (tiles * REAL_LIGHT_TILE ** 2));
    }
    return true;
  }

  /** Send rays up from under the shape. The shortest one ends up in the tally,
   * for {@link floorUnder}. */
  async sendFloorRays(
    group0: GPUBindGroup,
    pipelines: RealLightCopyPipelines,
    view: RealLightView,
    copy: ShapeCopy,
    moving = false,
  ): Promise<boolean> {
    const { jobs } = this;
    floorBuffers(this.jobs);
    this.bound.frameUniform(
      "floor frame",
      { ...view, floor: null },
      copy,
      SURVEY_PASS,
    );
    const group1 = this.bound.viewGroup(FLOOR_NAMES);
    const across = REAL_LIGHT_FLOOR_RAYS / REAL_LIGHT_TILE;
    const rays = (count: number): void => {
      jobs.submit(pipelines.floorRays, group0, group1, count);
    };
    const { floor, atRest } = this;
    const sent = moving ? floor : atRest;
    return this.march("floor rays", across ** 2, across, rays, sent);
  }

  /** What is in view, by camera rays across the whole picture, or null when
   * told to stop. A `moving` view makes do with a glance. */
  async survey(
    group0: GPUBindGroup,
    pipelines: RealLightCopyPipelines,
    view: RealLightView,
    copy: ShapeCopy,
    moving = false,
  ): Promise<SeenPoint[] | null> {
    const { jobs } = this;
    const [w, h] = view.imageExtent;
    const columns = Math.min(PROBE_COLUMNS, w);
    const rows = Math.max(1, Math.min(h, Math.round((columns * h) / w)));
    const across = Math.ceil(columns / REAL_LIGHT_TILE);
    const tiles = across * Math.ceil(rows / REAL_LIGHT_TILE);
    jobs.buffer("probe pixels", columns * rows * 16);
    jobs.buffer("floor light", 16);
    jobs.buffer("floor side", 16);
    this.bound.frameUniform(
      "probe frame",
      {
        ...view,
        width: columns,
        height: rows,
        imageOffset: [0, 0],
        imageExtent: [columns, rows],
        floor: null,
      },
      // At rest a view sees the same whatever the last one has left.
      moving ? copy : { ...copy, levels: copy.levels.slice(0, 1) },
      SURVEY_PASS,
    );
    jobs.buffer("tally", TALLY.slots * 4);
    const group1 = this.bound.viewGroup({
      frame: "probe frame",
      pixels: "probe pixels",
      light: "floor light",
      side: "floor side",
    });
    const rays = (count: number): void => {
      jobs.submit(pipelines.march, group0, group1, count);
    };
    // Its rays are few and far apart. How long they take says nothing about
    // those of a picture, but the other way round it does.
    for (const on of ["", " on"])
      jobs.pacer.like(`probe${on}`, `view${on}`, PROBE_OVER);
    const found = await (moving
      ? this.glance("probe", tiles, across, rays, PROBE_ASKS)
      : this.march("probe", tiles, across, rays));
    if (!found) return null;
    const ends = await jobs.read("probe pixels", columns * rows * 16);
    return jobs.alive() ? pointsSeen(ends, columns, rows, view) : null;
  }
}

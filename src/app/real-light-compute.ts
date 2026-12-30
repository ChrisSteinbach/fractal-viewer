/**
 * Runs real light (`fractal/real-light.ts`) on a Surface session's own WebGPU
 * device: makes the coarse copy of the shape (`real-light-copy.ts`), traces
 * what the camera sees against the exact shape, and carries the light through
 * the copy, all in short jobs (`real-light-jobs.ts`).
 *
 * THREE KINDS OF PICTURE. A finished one works out the light of every pixel
 * anew, which takes a second or more. One of a view that moves reads it from
 * cells that keep it (`real-light-motion.ts`). So does one of a clip, but it
 * takes the time to do it well, and nothing in it depends on how fast the
 * computer is.
 *
 * A VIEW THAT COMES TO REST IS SHARP AT ONCE. It is drawn from the cells in
 * full size first, and stays so until the finished picture takes its place.
 */
import {
  REAL_LIGHT_CLOSE_PATHS_WGSL,
  REAL_LIGHT_PATHS_WGSL,
} from "../fractal/real-light-gpu-paths";
import {
  REAL_LIGHT_FRAME_BYTES,
  REAL_LIGHT_JOB_BYTES,
  REAL_LIGHT_TALLY as TALLY,
  REAL_LIGHT_TILE,
} from "../fractal/real-light-gpu";
import { REAL_LIGHT_MORE_PATHS } from "../fractal/real-light";
import {
  REAL_LIGHT_EXACT_MIST_WGSL,
  REAL_LIGHT_MIST_PLACES_STILL,
} from "../fractal/real-light-mist";
import type { Vec3 } from "../fractal/vec";
import { JobPacer } from "./job-pacer";
import { REAL_LIGHT_BLUR_JOBS, RealLightBlurs } from "./real-light-blur";
import {
  blurOf,
  floorHeight,
  type RealLightCopyPipelines,
  type RealLightShape,
  type RealLightView,
  type ShapeCopy,
} from "./real-light-view";
import { RealLightCopies } from "./real-light-copy";
import { RealLightJobs, type RealLightTimings } from "./real-light-jobs";
import { viewDirection } from "./orbit";
import { RealLightLit, type LitPipelines } from "./real-light-lit";
import {
  litCellsAcross,
  REAL_LIGHT_FIXED_JOBS,
  REAL_LIGHT_OWN_SHADOWS,
  RealLightMotion,
  type RealLightState,
} from "./real-light-motion";

/** The reference light has rays that take 50 ms on their own, and through a 4D
 * sponge 400. No more of them in a job than that. */
const EXACT_JOB_MS = 250;
/** Light paths of a new cell in a view that has just come to rest. */
const REST_PATHS = 256;
/** Light paths of each cell of the air that a finished picture has mist in. */
const AIR_PATHS = 1024;
/** How much of the work on a finished picture making its copy counts for, and
 * the sharp one that is shown before it. */
const COPY_SHARE = 0.15;
const SHARP_SHARE = 0.05;
/** Camera positions inside each pixel of a clip's picture. */
export const REAL_LIGHT_CLIP_VIEWS = 8;
/** What such a picture spends on its light: paths a cell, cells across, and a
 * pixel's own rays to a light in half shadow, from all its camera positions
 * together. */
const CLIP_PATHS = 1024;
const CLIP_ACROSS = 64;
const CLIP_SHADOWS = 64;

export interface RealLightPicture extends RealLightView {
  /** Camera positions inside each pixel, */
  views: number;
  /** where each one aims, */
  jitter: (view: number) => readonly [number, number];
  /** how many light passes each one gets, */
  passesPerView: number;
  /** and the light paths a pixel gets in one pass. */
  paths: number;
  /** Send the light through the shape itself instead of its copy: the
   * reference the copy is judged by, minutes instead of a second. */
  exact?: boolean;
}

export interface RealLightFrame {
  /** Mean linear light, 4 floats a pixel, bottom row first. */
  light: Float32Array;
  /** The presentation sidecar: covered, 0, live backdrop, focus. */
  layers: Uint8Array;
  /** Where the floor lies, if there is one. */
  floorY: number | null;
}

/** A picture from cells: the same, in half floats. */
export interface RealLightHalfFrame extends Omit<RealLightFrame, "light"> {
  light: Uint16Array;
}

/** What a caller hears of a picture while it is made, and says to it. */
export interface RealLightWatch {
  /** Whether it is still wanted. */
  alive: () => boolean;
  /** How much of the work is done, 0 to 1. */
  onWork?: (fraction: number) => void;
}

type Pipelines = RealLightCopyPipelines &
  LitPipelines & {
    paths: GPUComputePipeline;
    /** Light that asks the shape itself, */
    own: GPUComputePipeline | null;
    /** and what mist shows of it, in exact light. */
    ownMist: GPUComputePipeline | null;
  };

export class RealLightCompute {
  private readonly jobs: RealLightJobs;
  private readonly copies: RealLightCopies;
  private readonly blurs: RealLightBlurs;
  private readonly lit: RealLightLit;
  private readonly motion: RealLightMotion;
  private paths: Promise<GPUComputePipeline> | null = null;
  /** Light that asks the shape itself, by its code. */
  private readonly ownPaths = new Map<string, Promise<GPUComputePipeline>>();
  readonly timings: RealLightTimings;

  constructor(device: GPUDevice, options: { balloon: boolean; mesh: boolean }) {
    this.jobs = new RealLightJobs(device);
    this.copies = new RealLightCopies(this.jobs, options);
    this.blurs = new RealLightBlurs(this.jobs, this.copies);
    this.lit = new RealLightLit(this.jobs, this.copies, this.blurs);
    this.motion = new RealLightMotion(this.jobs, this.copies, this.lit);
    this.timings = this.jobs.timings;
  }

  /** Compile what a picture of this shape needs, ahead of time or not. */
  async prepare(
    code: string,
    leaps: boolean,
    exact = false,
  ): Promise<Pipelines> {
    const own = (text: string, entry?: string): Promise<GPUComputePipeline> =>
      this.ownLight(code + text, entry);
    const [copy, lit, paths, light, mist] = await Promise.all([
      this.copies.prepare(code),
      this.lit.prepare(leaps),
      this.sharedLight(),
      exact
        ? own(REAL_LIGHT_EXACT_MIST_WGSL)
        : leaps
          ? own(REAL_LIGHT_CLOSE_PATHS_WGSL)
          : null,
      exact ? own(REAL_LIGHT_EXACT_MIST_WGSL, "realLightMist") : null,
    ]);
    return { ...copy, ...lit, paths, own: light, ownMist: mist };
  }

  /** Give the memory back, a few hundred MB of it. The shaders stay, so the
   * next picture only has to make its copy again. */
  release(): void {
    this.jobs.release();
    this.copies.release();
    this.lit.release();
    this.motion.release();
  }

  destroy(): void {
    this.release();
    this.copies.destroy();
    this.lit.destroy();
    this.ownPaths.clear();
    this.paths = null;
  }

  private sharedLight(): Promise<GPUComputePipeline> {
    this.paths ??= this.lightPipeline(
      "light",
      REAL_LIGHT_PATHS_WGSL,
      this.copies.emptyLayout,
    );
    return this.paths;
  }

  private ownLight(code: string, entry?: string): Promise<GPUComputePipeline> {
    const key = `${entry ?? ""}|${code}`;
    let made = this.ownPaths.get(key);
    if (!made) {
      const { shapeLayout } = this.copies;
      made = this.lightPipeline("own light", code, shapeLayout, entry);
      this.ownPaths.set(key, made);
      made.catch(() => this.ownPaths.delete(key));
    }
    return made;
  }

  private async lightPipeline(
    label: string,
    code: string,
    group0: GPUBindGroupLayout,
    entry = "realLightPaths",
  ): Promise<GPUComputePipeline> {
    return this.jobs.pipeline(
      await this.jobs.module(label, code),
      entry,
      group0,
      this.copies.viewLayout,
    );
  }

  /** Where the last picture had its floor. */
  private floorOf({ floor }: RealLightView): number | null {
    const { copy } = this.copies;
    return copy && floorHeight(floor, copy);
  }

  private async readPicture(
    picture: RealLightPicture,
  ): Promise<RealLightFrame> {
    const { width, height, views } = picture;
    const rays = width * height;
    const [light, side] = await Promise.all([
      this.jobs.read("light", rays * 16),
      this.jobs.read("side", rays * 8),
    ]);
    const out = new Float32Array(light);
    for (let p = 0; p < out.length; p += 4) {
      const scale = out[p + 3] > 0 ? 1 / out[p + 3] : 0;
      out[p] *= scale;
      out[p + 1] *= scale;
      out[p + 2] *= scale;
      out[p + 3] = 0;
    }
    const sums = new Uint32Array(side);
    const layers = new Uint8Array(rays * 4);
    for (let i = 0; i < rays; i++) {
      const sum = sums[i * 2];
      layers[i * 4] = Math.round((sum & 0xffff) / views);
      layers[i * 4 + 2] = Math.round((sum >>> 16) / views);
      layers[i * 4 + 3] = sums[i * 2 + 1];
    }
    return { light: out, layers, floorY: this.floorOf(picture) };
  }

  /** Start on a picture. One of a row `goesOn` where the last one was. */
  private begin(
    shape: RealLightShape,
    alive: () => boolean,
    goesOn = false,
  ): void {
    const { jobs } = this;
    const same = this.copies.begin(shape);
    jobs.begin(alive, goesOn && same);
    jobs.pacer = jobs.usual;
    jobs.buffer("tally", TALLY.slots * 4);
    jobs.uniform("job", REAL_LIGHT_JOB_BYTES);
  }

  private async prepareLit(
    shape: RealLightShape,
  ): Promise<RealLightCopyPipelines & LitPipelines> {
    const [copy, lit] = await Promise.all([
      this.copies.prepare(shape.code),
      this.lit.prepare(shape.leaps),
    ]);
    return { ...copy, ...lit };
  }

  /** Sort the time of a picture from cells into its steps. */
  private sortTimes(): void {
    const { jobs, timings: t } = this;
    t.lightMs = jobs.spent([
      "ask",
      "fill",
      "more",
      "haze",
      "gather",
      ...REAL_LIGHT_BLUR_JOBS,
    ]);
    t.viewMs = jobs.spent(["view", "resolve"]);
    t.copyMs =
      Object.values(t.jobs).reduce((ms, job) => ms + job.ms, 0) -
      t.lightMs -
      t.viewMs;
    t.fixedMs = jobs.spent(REAL_LIGHT_FIXED_JOBS);
    t.levels = this.copies.copy?.levels.map(({ h }) => h) ?? [];
  }

  /** The copies that a view at rest and a clip go by, and the floor. */
  private async place(
    shape: RealLightShape,
    pipelines: RealLightCopyPipelines,
    view: RealLightView,
    clip = false,
  ): Promise<{ copy: ShapeCopy; group0: GPUBindGroup } | null> {
    const { jobs, copies } = this;
    const copy = await copies.whole(shape, pipelines);
    if (!copy) return null;
    const group0 = copies.shapeGroup(shape, jobs.write("params", shape.params));
    if (!(await copies.floors.placeFloor(group0, pipelines, view, copy)))
      return null;
    const seen = await copies.refine(
      shape,
      group0,
      pipelines,
      view,
      copy,
      clip,
    );
    if (!seen) return null;
    this.motion.rested(seen, view);
    return { copy, group0 };
  }

  /** The place that the only pixel of `view` shows, or null where there is
   * nothing, and when `alive` said to stop. */
  async look(
    shape: RealLightShape,
    view: RealLightView,
    alive: () => boolean,
  ): Promise<Vec3 | null> {
    const { jobs, copies } = this;
    const pipelines = await copies.prepare(shape.code);
    if (!alive()) return null;
    this.begin(shape, alive, true);
    const copy = await copies.whole(shape, pipelines, true);
    if (!copy) return null;
    const group0 = copies.shapeGroup(shape, jobs.write("params", shape.params));
    if (!(await copies.floors.placeFloor(group0, pipelines, view, copy)))
      return null;
    jobs.buffer("pixels", 16);
    jobs.buffer("light", 16);
    jobs.buffer("side", 8);
    jobs.uniform("frame", REAL_LIGHT_FRAME_BYTES);
    const group1 = copies.viewGroup({
      frame: "frame",
      pixels: "pixels",
      light: "light",
      side: "side",
    });
    copies.frameUniform("frame", view, copy, {
      index: 0,
      jitter: [0.5, 0.5],
      weight: 1,
      paths: 1,
    });
    if (!(await copies.rays.look(pipelines, group0, group1, view))) return null;
    const pixel = await jobs.read("pixels", 16);
    await jobs.finishJobs();
    if (!alive() || new Uint32Array(pixel)[3] >>> 30 === 0) return null;
    const [t] = new Float32Array(pixel);
    const at = ([0, 1] as const).map(
      (a) => ((view.imageOffset[a] + 0.5) / view.imageExtent[a]) * 2 - 1,
    );
    const rd = viewDirection(view.invProjView, at[0], at[1]);
    return view.eye.map((e, a) => e + rd[a] * t) as Vec3;
  }

  /** One picture of a view that moves, or null when `alive` said to stop.
   * With faded maps it takes several, one for each `state`. */
  async move(
    shape: RealLightShape,
    view: RealLightView,
    { alive, onWork }: RealLightWatch,
    state: RealLightState,
  ): Promise<RealLightHalfFrame | null> {
    const pipelines = await this.prepareLit(shape);
    if (!alive()) return null;
    this.begin(shape, alive, true);
    this.jobs.report = (fraction) => onWork?.(fraction);
    const frame = await this.motion.draw(shape, pipelines, view, state);
    if (!frame) return null;
    this.sortTimes();
    const { light, layers } = frame;
    return { light, layers, floorY: this.floorOf(view) };
  }

  /** One picture of a clip, from so many camera positions. */
  async film(
    shape: RealLightShape,
    view: RealLightView,
    clip: Pick<RealLightPicture, "views" | "jitter">,
    alive: () => boolean,
  ): Promise<RealLightHalfFrame | null> {
    const pipelines = await this.prepareLit(shape);
    if (!alive()) return null;
    this.begin(shape, alive, true);
    const placed = await this.place(shape, pipelines, view, true);
    if (!placed) return null;
    const { copy, group0 } = placed;
    const frame = await this.lit.draw(pipelines, group0, view, copy, {
      ...clip,
      paths: CLIP_PATHS,
      across: CLIP_ACROSS,
      shadows: Math.ceil(CLIP_SHADOWS / clip.views),
      memory: 0,
      clip: true,
    });
    if (!frame) return null;
    this.sortTimes();
    const { light, layers } = frame;
    return { light, layers, floorY: this.floorOf(view) };
  }

  /** One finished picture, or null when `alive` said to stop. */
  async render(
    shape: RealLightShape,
    picture: RealLightPicture,
    options: RealLightWatch & {
      /** The same picture from cells, sharp but not smooth yet. */
      onSharp?: (frame: RealLightHalfFrame) => void;
    },
  ): Promise<RealLightFrame | null> {
    const { jobs, copies, timings: t } = this;
    const pipelines = await this.prepare(
      shape.code,
      shape.leaps,
      picture.exact,
    );
    if (!options.alive()) return null;
    this.begin(shape, options.alive);
    if (picture.exact) jobs.pacer = new JobPacer(EXACT_JOB_MS);
    const started = performance.now();
    jobs.report = (fraction) => options.onWork?.(fraction);
    const placed = await jobs.part(0, COPY_SHARE, () =>
      this.place(shape, pipelines, picture),
    );
    if (!placed) return null;
    const { copy, group0 } = placed;
    t.copyMs = performance.now() - started;
    if (options.onSharp) {
      const sharp = await jobs.part(COPY_SHARE, SHARP_SHARE, () =>
        this.lit.draw(pipelines, group0, picture, copy, {
          views: 1,
          jitter: () => [0.5, 0.5],
          paths: REST_PATHS,
          across: litCellsAcross(picture.imageExtent[1]),
          shadows: REAL_LIGHT_OWN_SHADOWS,
          memory: 0,
        }),
      );
      if (!sharp) return null;
      const { light, layers } = sharp;
      options.onSharp({ light, layers, floorY: this.floorOf(picture) });
    }
    t.levels = copy.levels.map(({ h }) => h);

    const { width, height, paths } = picture;
    const rays = width * height;
    jobs.buffer("pixels", rays * 16);
    jobs.buffer("light", rays * 16);
    jobs.buffer("side", rays * 8);
    jobs.uniform("frame", REAL_LIGHT_FRAME_BYTES);
    const across = Math.ceil(width / REAL_LIGHT_TILE);
    const tiles = across * Math.ceil(height / REAL_LIGHT_TILE);
    jobs.buffer("noise", tiles * 8);
    const steps = picture.exact ? 0 : paths * REAL_LIGHT_MORE_PATHS;
    const group1 = copies.viewGroup({
      frame: "frame",
      pixels: "pixels",
      light: "light",
      side: "side",
    });
    const { views, passesPerView } = picture;
    const passes = views * passesPerView;
    const lens = blurOf(picture, views);
    // The reference leaves the lens to its camera positions alone.
    const blur = lens && picture.exact ? { ...lens, far: 0 } : lens;
    const blurred =
      blur && blur.far > 0 ? await this.blurs.open(picture, blur) : null;
    const misty = picture.mist !== undefined && picture.mist > 0;
    const places = picture.exact ? 1 : REAL_LIGHT_MIST_PLACES_STILL;
    let air: GPUBindGroup | null = null;
    // Then a march and the light for each camera position. A march is told by
    // its rays, the light by its passes.
    const before = COPY_SHARE + (options.onSharp ? SHARP_SHARE : 0);
    const share = (1 - before) / (2 * views);
    for (let view = 0; view < views; view++) {
      const from = before + 2 * view * share;
      const jitter = picture.jitter(view);
      const position = (): void =>
        copies.frameUniform("frame", picture, copy, {
          index: view,
          view,
          jitter,
          weight: 1 / views,
          paths,
          blur,
        });
      position();
      const viewStart = performance.now();
      const seen = await jobs.part(from, share, () =>
        copies.rays.look(pipelines, group0, group1, picture),
      );
      if (!seen) return null;
      const lightStart = performance.now();
      t.viewMs += lightStart - viewStart;
      if (misty && !picture.exact && !air) {
        air = await this.lit.air(pipelines, picture, copy, AIR_PATHS, blur);
        if (!air) return null;
      }
      for (let i = 0; i < passesPerView; i++) {
        const pass = view * passesPerView + i;
        copies.frameUniform("frame", picture, copy, {
          index: pass,
          view,
          jitter,
          weight: 1 / passes,
          paths,
          blur,
        });
        const lit = await jobs.paced("light", tiles, (first, n) => {
          jobs.setJob({ first, total: tiles, across, steps });
          if (pipelines.own) jobs.submit(pipelines.own, group0, group1, n);
          else jobs.submit(pipelines.paths, copies.emptyGroup, group1, n);
        });
        if (!lit) return null;
        if (misty) {
          const mist = (pass: "haze" | "mist"): Promise<boolean> =>
            jobs.paced(pass, tiles, (first, n) => {
              jobs.setJob({ first, total: tiles, across, steps: places });
              if (air) jobs.submit(pipelines[pass], copies.emptyGroup, air, n);
              else jobs.submit(pipelines.ownMist!, group0, group1, n);
            });
          if (air && !(await mist("haze"))) return null;
          if (!(await mist("mist"))) return null;
        }
        t.passes = pass + 1;
        jobs.report(from + share * (1 + (i + 1) / passesPerView));
      }
      if (blurred) {
        position();
        if (!(await blurred.sort(view === 0))) return null;
      }
      t.lightMs += performance.now() - lightStart;
    }
    if (blurred && !(await blurred.blend())) return null;
    await jobs.finishJobs();
    const frame = await this.readPicture(picture);
    return jobs.alive() ? frame : null;
  }
}

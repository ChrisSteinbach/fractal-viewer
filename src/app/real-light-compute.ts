/**
 * Runs real light (`fractal/real-light.ts`) on a Surface session's own WebGPU
 * device, and draws its finished pictures: makes the coarse copy of the shape
 * (`real-light-copy.ts`), traces what the camera sees against the exact shape,
 * and carries the light through the copy, all in short jobs
 * (`real-light-jobs.ts`).
 */
import {
  REAL_LIGHT_CLOSE_PATHS_WGSL,
  REAL_LIGHT_EXACT_PATHS_WGSL,
  REAL_LIGHT_FRAME_BYTES,
  REAL_LIGHT_JOB_BYTES,
  REAL_LIGHT_PATHS_WGSL,
  REAL_LIGHT_TALLY as TALLY,
  REAL_LIGHT_TILE,
} from "../fractal/real-light-gpu";
import { JobPacer } from "./job-pacer";
import {
  RealLightCopies,
  type RealLightCopyPipelines,
  type RealLightShape,
  type RealLightView,
} from "./real-light-copy";
import { RealLightJobs, type RealLightTimings } from "./real-light-jobs";

/** The reference light has rays that take 50 ms on their own, and through a 4D
 * sponge 400. No more of them in a job than that. */
const EXACT_JOB_MS = 250;
/** Light paths a pixel needs before an unfinished picture is worth showing,
 * and how long a picture has to have been in the making. */
const PARTIAL_PATHS = 128;
const PARTIAL_MS = 2500;
/** How much of the work on a picture making its copy counts for. */
const COPY_SHARE = 0.15;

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
}

type Pipelines = RealLightCopyPipelines & {
  paths: GPUComputePipeline;
  own: GPUComputePipeline | null;
};

export class RealLightCompute {
  private readonly jobs: RealLightJobs;
  private readonly copies: RealLightCopies;
  private paths: Promise<GPUComputePipeline> | null = null;
  /** Light that asks the shape itself, by its code. */
  private readonly ownPaths = new Map<string, Promise<GPUComputePipeline>>();
  readonly timings: RealLightTimings;

  constructor(device: GPUDevice, options: { balloon: boolean; mesh: boolean }) {
    this.jobs = new RealLightJobs(device);
    this.copies = new RealLightCopies(this.jobs, options);
    this.timings = this.jobs.timings;
  }

  /** Compile what a picture of this shape needs, ahead of time or not. */
  async prepare(
    code: string,
    leaps: boolean,
    exact = false,
  ): Promise<Pipelines> {
    const [copy, paths, own] = await Promise.all([
      this.copies.prepare(code),
      this.sharedLight(),
      exact
        ? this.ownLight(code + REAL_LIGHT_EXACT_PATHS_WGSL)
        : leaps
          ? this.ownLight(code + REAL_LIGHT_CLOSE_PATHS_WGSL)
          : null,
    ]);
    return { ...copy, paths, own };
  }

  /** Give the memory back, a few hundred MB of it. The shaders stay, so the
   * next picture only has to make its copy again. */
  release(): void {
    this.jobs.release();
    this.copies.release();
  }

  destroy(): void {
    this.release();
    this.copies.destroy();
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

  private ownLight(code: string): Promise<GPUComputePipeline> {
    let made = this.ownPaths.get(code);
    if (!made) {
      made = this.lightPipeline("own light", code, this.copies.shapeLayout);
      this.ownPaths.set(code, made);
      made.catch(() => this.ownPaths.delete(code));
    }
    return made;
  }

  private async lightPipeline(
    label: string,
    code: string,
    group0: GPUBindGroupLayout,
  ): Promise<GPUComputePipeline> {
    return this.jobs.pipeline(
      await this.jobs.module(label, code),
      "realLightPaths",
      group0,
      this.copies.viewLayout,
    );
  }

  /** The picture as it stands after so many camera positions. */
  private async readPicture(
    { width, height }: RealLightPicture,
    views: number,
  ): Promise<RealLightFrame> {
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
    return { light: out, layers };
  }

  /** One finished picture, or null when `alive` said to stop. */
  async render(
    shape: RealLightShape,
    picture: RealLightPicture,
    options: {
      alive: () => boolean;
      /** The mean so far of a picture that takes long. */
      onPartial?: (frame: RealLightFrame) => void;
      /** How much of the work is done, 0 to 1. */
      onWork?: (fraction: number) => void;
    },
  ): Promise<RealLightFrame | null> {
    const { jobs, copies, timings: t } = this;
    const pipelines = await this.prepare(
      shape.code,
      shape.leaps,
      picture.exact,
    );
    if (!options.alive()) return null;
    jobs.begin(options.alive);
    jobs.pacer = picture.exact ? new JobPacer(EXACT_JOB_MS) : jobs.usual;
    copies.begin(shape);
    const started = performance.now();
    // The steps of a picture: its copy, then a march and the light for each
    // camera position. A march is told by its rays, the light by its passes.
    const { views, passesPerView } = picture;
    const share = (1 - COPY_SHARE) / (2 * views);
    const step = (from: number, size: number): void => {
      jobs.report = (fraction) => options.onWork?.(from + size * fraction);
      jobs.report(0);
    };
    step(0, COPY_SHARE);
    jobs.buffer("tally", TALLY.slots * 4);
    jobs.uniform("job", REAL_LIGHT_JOB_BYTES);
    const copy = await copies.whole(shape, pipelines);
    if (!copy) return null;
    const group0 = copies.shapeGroup(shape, jobs.write("params", shape.params));
    if (!(await copies.placeFloor(group0, pipelines, picture, copy)))
      return null;
    if (!(await copies.refine(shape, group0, pipelines, picture, copy)))
      return null;
    t.copyMs = performance.now() - started;
    t.levels = copy.levels.map(({ h }) => h);

    const { width, height, paths } = picture;
    const rays = width * height;
    jobs.buffer("pixels", rays * 16);
    jobs.buffer("light", rays * 16);
    jobs.buffer("side", rays * 8);
    jobs.uniform("frame", REAL_LIGHT_FRAME_BYTES);
    const across = Math.ceil(width / REAL_LIGHT_TILE);
    const tiles = across * Math.ceil(height / REAL_LIGHT_TILE);
    const group1 = copies.viewGroup({
      frame: "frame",
      pixels: "pixels",
      light: "light",
      side: "side",
    });
    const passes = views * passesPerView;
    let shown = started;
    for (let view = 0; view < views; view++) {
      const jitter = picture.jitter(view);
      copies.frameUniform("frame", picture, copy, {
        index: view,
        jitter,
        weight: 1 / views,
        paths,
      });
      const viewStart = performance.now();
      step(COPY_SHARE + 2 * view * share, share);
      if (
        !(await copies.march("view", tiles, across, (n) => {
          jobs.submit(pipelines.march, group0, group1, n);
        }))
      )
        return null;
      const seen = await jobs.paced("resolve", tiles, (first, n) => {
        jobs.setJob({ first, total: tiles, across });
        jobs.submit(pipelines.resolve, group0, group1, n);
      });
      if (!seen) return null;
      const lightStart = performance.now();
      t.viewMs += lightStart - viewStart;
      step(COPY_SHARE + (2 * view + 1) * share, share);
      for (let i = 0; i < passesPerView; i++) {
        const pass = view * passesPerView + i;
        copies.frameUniform("frame", picture, copy, {
          index: pass,
          jitter,
          weight: 1 / passes,
          paths,
        });
        const lit = await jobs.paced("light", tiles, (first, n) => {
          jobs.setJob({ first, total: tiles, across });
          if (pipelines.own) jobs.submit(pipelines.own, group0, group1, n);
          else jobs.submit(pipelines.paths, copies.emptyGroup, group1, n);
        });
        if (!lit) return null;
        t.passes = pass + 1;
        jobs.report((i + 1) / passesPerView);
      }
      t.lightMs += performance.now() - lightStart;
      if (
        options.onPartial &&
        view + 1 < views &&
        t.passes * paths >= PARTIAL_PATHS &&
        performance.now() - shown > PARTIAL_MS
      ) {
        await jobs.finishJobs();
        const frame = await this.readPicture(picture, view + 1);
        if (!jobs.alive()) return null;
        options.onPartial(frame);
        shown = performance.now();
      }
    }
    await jobs.finishJobs();
    const frame = await this.readPicture(picture, views);
    return jobs.alive() ? frame : null;
  }
}

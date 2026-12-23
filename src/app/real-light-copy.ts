/**
 * The coarse copy of a scene's shape that real light travels through, and the
 * camera rays that find the shape itself: every pass that asks the exact shape
 * something, and what it takes to run them.
 *
 * THE COPY OUTLIVES THE CAMERA. It is rebuilt when the shape or its colors
 * change and kept while only the view does. A close-up adds finer copies of
 * the part in view, nested inside the first (`real-light-levels.ts`).
 *
 * RAYS STOP AND GO ON. On a costly shape a ray stops after a few exact
 * distances and carries on in the next job, so that no job runs long.
 */
import {
  REAL_LIGHT_MARGIN_CELLS,
  REAL_LIGHT_SCAN_CELLS,
  REAL_LIGHT_SOLID_CELLS,
  realLightFloodSteps,
  realLightGrid,
  type RealLightGrid,
  type RealLightRig,
} from "../fractal/real-light";
import {
  packRealLightFrame,
  packRealLightMake,
  REAL_LIGHT_BEHIND,
  REAL_LIGHT_BINDING as B,
  REAL_LIGHT_BLOCK,
  REAL_LIGHT_FLOOD_WGSL,
  REAL_LIGHT_FLOOR_RAYS,
  REAL_LIGHT_FRAME_BYTES,
  REAL_LIGHT_JOB_BYTES,
  REAL_LIGHT_JOB_FRESH,
  REAL_LIGHT_SHAPE_PASSES_WGSL,
  REAL_LIGHT_TALLY as TALLY,
  REAL_LIGHT_TILE,
  REAL_LIGHT_VIEW_QUERIES,
  realLightRowWords,
  type RealLightPlacedLevel,
} from "../fractal/real-light-gpu";
import type { Vec3 } from "../fractal/types";
import { gpuDone } from "./gpu-wait";
import { JOB_TARGET_MS } from "./job-pacer";
import type { RealLightJobs } from "./real-light-jobs";
import {
  planLevels,
  pointsSeen,
  sameGrid,
  scannedBox,
} from "./real-light-levels";

/** When every job of a round takes longer than this, it is not their size that
 * makes them long but single rays, which ask for too much at once. */
const JOB_LONG_MS = 50;
/** The most exact distances one ray can ask for: its march, then the closing
 * of the gap in front of its hit. Each is `pieces` searches. */
const ALL_QUERIES = REAL_LIGHT_VIEW_QUERIES + 12;
/** Camera rays across the picture that find where finer copies belong. */
const PROBE_COLUMNS = 48;

/** One scene's shape, as the session that owns the device describes it. */
export interface RealLightShape {
  /** The distance library, `surfaceDeKernelWgsl` with `realLight`. */
  code: string;
  /** Group 0 beside the two uniforms this module keeps itself. */
  maps: GPUBuffer;
  shadeMaps: GPUBuffer;
  lut: GPUTexture;
  sampler: GPUSampler;
  balloonLut: GPUTexture | null;
  mesh: GPUTexture | null;
  /** The scene's generated Backdrop image, or null. */
  backdrop: GPUTexture | null;
  /** `Params` for the picture, and for a copy whose cells have this side:
   * the same shape, descended no deeper than such cells can show. */
  params: ArrayBuffer;
  copyParams: (cell: number) => ArrayBuffer;
  /** `ShadeParams`. */
  shade: ArrayBuffer;
  /** Radius of the shape itself. */
  radius: number;
  /** The estimate leaps near the surface, as every escape-time one does. It
   * is also cheap enough to be asked where light rays set out. */
  leaps: boolean;
  /** Searches that make up one distance: many for a thick 4D slice through
   * folds, one for every other shape. A job asks for as few as one. */
  pieces: number;
  /** Names everything the copy depends on: the shape, its slice and its
   * colors. A picture whose key repeats keeps the copy. */
  key: string;
  /** Cells along a copy's longest side; a check makes do with fewer. */
  cells?: number;
}

/** What the camera looks at, and what lights it. */
export interface RealLightView {
  width: number;
  height: number;
  /** A band of a large picture: where it starts, and the whole one's size. */
  imageOffset: readonly [number, number];
  imageExtent: readonly [number, number];
  invProjView: ArrayLike<number>;
  eye: Vec3;
  /** World size of a pixel at distance 1. */
  pixelAngle: number;
  rig: RealLightRig;
  /** One of {@link REAL_LIGHT_BEHIND}. */
  behind: number;
  floor: {
    fadeStart: number;
    fadeEnd: number;
    center: readonly [number, number];
    glow: number;
    /** Changes whenever the floor's look does. */
    key: string;
  } | null;
  radius: number;
}

/** One camera position of a picture. */
export interface RealLightPass {
  index: number;
  /** Where in the pixel it aims, and how much it counts. */
  jitter: readonly [number, number];
  weight: number;
  paths: number;
}

interface ShapePipelines {
  scan: GPUComputePipeline;
  bake: GPUComputePipeline;
  march: GPUComputePipeline;
  resolve: GPUComputePipeline;
  floorRays: GPUComputePipeline;
  floorMean: GPUComputePipeline;
}
interface FloodPipelines {
  flood: GPUComputePipeline;
  pack: GPUComputePipeline;
}
export type RealLightCopyPipelines = ShapePipelines & FloodPipelines;

/** The copies of one shape, coarsest first, and the floor it stands on. */
export interface ShapeCopy {
  key: string;
  scan: { lo: Vec3; h: number };
  levels: RealLightPlacedLevel[];
  floorY: number | null;
  floorKey: string | null;
  floorColor: Vec3;
}

const CENTERED: Omit<RealLightPass, "paths"> = {
  index: 0,
  jitter: [0.5, 0.5],
  weight: 1,
};
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
/** For the passes that look at no picture. */
const NOWHERE: RealLightView = {
  width: 1,
  height: 1,
  imageOffset: [0, 0],
  imageExtent: [1, 1],
  invProjView: IDENTITY,
  eye: [0, 0, 0],
  pixelAngle: 0,
  rig: {
    sunDir: [0, 1, 0],
    sun: [0, 0, 0],
    sunCos: 1,
    zenith: [0, 0, 0],
    horizon: [0, 0, 0],
    nadir: [0, 0, 0],
    sky: false,
    lamps: [],
    bounces: 0,
  },
  behind: REAL_LIGHT_BEHIND.sky,
  floor: null,
  radius: 1,
};

export class RealLightCopies {
  /** The scene's copy, or null when there is none worth keeping. */
  copy: ShapeCopy | null = null;
  /** The levels of the copy, stacked along z. */
  atlas: {
    distance: GPUTexture;
    color: GPUTexture;
    size: [number, number, number];
  } | null = null;
  readonly shapeLayout: GPUBindGroupLayout;
  readonly viewLayout: GPUBindGroupLayout;
  readonly emptyLayout: GPUBindGroupLayout;
  readonly emptyGroup: GPUBindGroup;
  private readonly makeLayout: GPUBindGroupLayout;
  private readonly floodLayout: GPUBindGroupLayout;
  private readonly packLayout: GPUBindGroupLayout;
  private readonly sampler: GPUSampler;
  private readonly shapes = new Map<string, Promise<ShapePipelines>>();
  private making: Promise<FloodPipelines> | null = null;
  /** Searches a ray may make in one job. It makes them one after another, so
   * however few rays a job has, they set its length. */
  private queries = 1;
  /** The most of them any ray of this picture can need. */
  private searches = ALL_QUERIES;

  constructor(
    private readonly jobs: RealLightJobs,
    options: { balloon: boolean; mesh: boolean },
  ) {
    const { device } = jobs;
    const buffer = (
      binding: number,
      type: GPUBufferBindingType,
    ): GPUBindGroupLayoutEntry => ({
      binding,
      visibility: GPUShaderStage.COMPUTE,
      buffer: { type },
    });
    const texture = (
      binding: number,
      viewDimension: GPUTextureViewDimension,
      sampleType: GPUTextureSampleType = "float",
    ): GPUBindGroupLayoutEntry => ({
      binding,
      visibility: GPUShaderStage.COMPUTE,
      texture: { sampleType, viewDimension },
    });
    const filtering = (binding: number): GPUBindGroupLayoutEntry => ({
      binding,
      visibility: GPUShaderStage.COMPUTE,
      sampler: { type: "filtering" },
    });
    this.shapeLayout = device.createBindGroupLayout({
      label: "real-light shape",
      entries: [
        buffer(0, "uniform"),
        buffer(1, "read-only-storage"),
        buffer(4, "uniform"),
        buffer(5, "read-only-storage"),
        texture(7, "2d"),
        filtering(8),
        texture(12, "2d"),
        ...(options.balloon ? [texture(10, "2d")] : []),
        ...(options.mesh ? [texture(11, "3d", "unfilterable-float")] : []),
      ],
    });
    this.emptyLayout = device.createBindGroupLayout({ entries: [] });
    this.emptyGroup = device.createBindGroup({
      layout: this.emptyLayout,
      entries: [],
    });
    this.viewLayout = device.createBindGroupLayout({
      label: "real-light view",
      entries: [
        buffer(B.frame, "uniform"),
        buffer(B.job, "uniform"),
        buffer(B.pixels, "storage"),
        texture(B.distance, "3d"),
        texture(B.color, "3d"),
        filtering(B.sampler),
        buffer(B.tally, "storage"),
        buffer(B.light, "storage"),
        buffer(B.side, "storage"),
      ],
    });
    this.makeLayout = device.createBindGroupLayout({
      label: "real-light make",
      entries: [
        buffer(B.frame, "uniform"),
        buffer(B.job, "uniform"),
        texture(B.distance, "3d"),
        filtering(B.sampler),
        buffer(B.tally, "storage"),
        buffer(B.make, "uniform"),
        buffer(B.scan, "storage"),
        buffer(B.cells, "storage"),
        buffer(B.seedsOut, "storage"),
      ],
    });
    this.floodLayout = device.createBindGroupLayout({
      label: "real-light flood",
      entries: [
        buffer(B.job, "uniform"),
        buffer(B.make, "uniform"),
        buffer(B.seedsIn, "read-only-storage"),
        buffer(B.seedsOut, "storage"),
      ],
    });
    this.packLayout = device.createBindGroupLayout({
      label: "real-light pack",
      entries: [
        buffer(B.job, "uniform"),
        buffer(B.make, "uniform"),
        buffer(B.cells, "storage"),
        buffer(B.seedsIn, "read-only-storage"),
        buffer(B.packed, "storage"),
        {
          binding: B.colorOut,
          visibility: GPUShaderStage.COMPUTE,
          storageTexture: {
            access: "write-only",
            format: "rgba8unorm",
            viewDimension: "3d",
          },
        },
      ],
    });
    this.sampler = device.createSampler({
      magFilter: "linear",
      minFilter: "linear",
    });
  }

  /** Compile the passes for shapes with this distance library. */
  async prepare(code: string): Promise<RealLightCopyPipelines> {
    const [shape, making] = await Promise.all([
      this.shapePipelines(code),
      this.floodPipelines(),
    ]);
    return { ...shape, ...making };
  }

  /** Give the memory back. The shaders stay. */
  release(): void {
    this.releaseAtlas();
    this.copy = null;
  }

  destroy(): void {
    this.release();
    this.shapes.clear();
    this.making = null;
  }

  /** Start on a picture of this shape. */
  begin(shape: RealLightShape): void {
    this.searches = ALL_QUERIES * shape.pieces;
  }

  // --- pipelines ---------------------------------------------------------

  private shapePipelines(code: string): Promise<ShapePipelines> {
    let made = this.shapes.get(code);
    if (!made) {
      made = (async (): Promise<ShapePipelines> => {
        const module = await this.jobs.module(
          "shape",
          code + REAL_LIGHT_SHAPE_PASSES_WGSL,
        );
        const of = (
          entry: string,
          layout: GPUBindGroupLayout,
        ): Promise<GPUComputePipeline> =>
          this.jobs.pipeline(module, entry, this.shapeLayout, layout);
        const [scan, bake, march, resolve, floorRays, floorMean] =
          await Promise.all([
            of("realLightScan", this.makeLayout),
            of("realLightBake", this.makeLayout),
            of("realLightMarch", this.viewLayout),
            of("realLightResolve", this.viewLayout),
            of("realLightFloorRays", this.viewLayout),
            of("realLightFloorMean", this.viewLayout),
          ]);
        return { scan, bake, march, resolve, floorRays, floorMean };
      })();
      this.shapes.set(code, made);
      made.catch(() => this.shapes.delete(code));
    }
    return made;
  }

  private floodPipelines(): Promise<FloodPipelines> {
    this.making ??= (async (): Promise<FloodPipelines> => {
      const module = await this.jobs.module("flood", REAL_LIGHT_FLOOD_WGSL);
      const [flood, pack] = await Promise.all([
        this.jobs.pipeline(
          module,
          "realLightFlood",
          this.emptyLayout,
          this.floodLayout,
        ),
        this.jobs.pipeline(
          module,
          "realLightPack",
          this.emptyLayout,
          this.packLayout,
        ),
      ]);
      return { flood, pack };
    })();
    return this.making;
  }

  // --- resources ---------------------------------------------------------

  private releaseAtlas(): void {
    this.atlas?.distance.destroy();
    this.atlas?.color.destroy();
    this.atlas = null;
  }

  /** Room for all these levels, stacked along z. Those already there stay when
   * told to `keep` them. Finding that much memory can take the driver a tenth
   * of a second, so ask once for all of them, and do not blame the next job. */
  private async makeRoom(
    levels: readonly Pick<RealLightGrid, "dim">[],
    keep: boolean,
  ): Promise<void> {
    const size = [0, 1, 2].map((a) =>
      levels.reduce(
        (n, { dim }) => (a < 2 ? Math.max(n, dim[a]) : n + dim[a]),
        0,
      ),
    ) as [number, number, number];
    const old = this.atlas;
    if (old && size.every((s, a) => old.size[a] >= s)) return;
    const grown =
      keep && old
        ? (size.map((s, a) => Math.max(s, old.size[a])) as [
            number,
            number,
            number,
          ])
        : size;
    const { device } = this.jobs;
    const make = (format: GPUTextureFormat, extra: number): GPUTexture =>
      device.createTexture({
        label: `real-light ${format}`,
        size: grown,
        dimension: "3d",
        format,
        usage:
          GPUTextureUsage.TEXTURE_BINDING |
          GPUTextureUsage.COPY_SRC |
          GPUTextureUsage.COPY_DST |
          extra,
      });
    const next = {
      distance: make("r16float", 0),
      color: make("rgba8unorm", GPUTextureUsage.STORAGE_BINDING),
      size: grown,
    };
    if (keep && old) {
      const encoder = device.createCommandEncoder();
      for (const part of ["distance", "color"] as const) {
        encoder.copyTextureToTexture(
          { texture: old[part] },
          { texture: next[part] },
          old.size,
        );
      }
      device.queue.submit([encoder.finish()]);
    }
    this.releaseAtlas();
    this.atlas = next;
    await gpuDone(device.queue, device.queue.onSubmittedWorkDone());
  }

  /** Group 0 of every pass that asks the shape something. */
  shapeGroup(shape: RealLightShape, params: GPUBuffer): GPUBindGroup {
    const shade = this.jobs.write("shade", shape.shade);
    return this.jobs.device.createBindGroup({
      layout: this.shapeLayout,
      entries: [
        { binding: 0, resource: { buffer: params } },
        { binding: 1, resource: { buffer: shape.maps } },
        { binding: 4, resource: { buffer: shade } },
        { binding: 5, resource: { buffer: shape.shadeMaps } },
        { binding: 7, resource: shape.lut.createView() },
        { binding: 8, resource: shape.sampler },
        {
          binding: 12,
          resource: (shape.backdrop ?? shape.lut).createView(),
        },
        ...(shape.balloonLut
          ? [{ binding: 10, resource: shape.balloonLut.createView() }]
          : []),
        ...(shape.mesh
          ? [{ binding: 11, resource: shape.mesh.createView() }]
          : []),
      ],
    });
  }

  /** The buffers and the copy that camera rays and light work with. */
  viewGroup(names: {
    frame: string;
    pixels: string;
    light: string;
    side: string;
  }): GPUBindGroup {
    const { atlas, jobs } = this;
    if (!atlas) throw new Error("Real light: a picture before its copy");
    return jobs.device.createBindGroup({
      layout: this.viewLayout,
      entries: [
        { binding: B.frame, resource: jobs.bound(names.frame) },
        { binding: B.job, resource: jobs.bound("job") },
        { binding: B.pixels, resource: jobs.bound(names.pixels) },
        { binding: B.distance, resource: atlas.distance.createView() },
        { binding: B.color, resource: atlas.color.createView() },
        { binding: B.sampler, resource: this.sampler },
        { binding: B.tally, resource: jobs.bound("tally") },
        { binding: B.light, resource: jobs.bound(names.light) },
        { binding: B.side, resource: jobs.bound(names.side) },
      ],
    });
  }

  frameUniform(
    name: string,
    view: RealLightView,
    copy: Pick<ShapeCopy, "levels" | "floorY" | "floorColor">,
    pass: RealLightPass,
  ): void {
    const { floor } = view;
    this.jobs.write(
      name,
      packRealLightFrame({
        invProjView: view.invProjView,
        eye: view.eye,
        levels: copy.levels,
        atlas: this.atlas?.size ?? [1, 1, 1],
        width: view.width,
        height: view.height,
        paths: pass.paths,
        imageOffset: view.imageOffset,
        imageExtent: view.imageExtent,
        jitter: pass.jitter,
        pass: pass.index,
        weight: pass.weight,
        rig: view.rig,
        behind: view.behind,
        floor:
          floor && copy.floorY !== null
            ? {
                y: copy.floorY,
                fadeStart: floor.fadeStart,
                fadeEnd: floor.fadeEnd,
                center: floor.center,
                color: copy.floorColor,
                glow: floor.glow,
              }
            : null,
        radius: view.radius,
      }),
    );
  }

  // --- the copy ----------------------------------------------------------

  /** The copy of the whole shape: the one there is, if it is of this shape.
   * Null when told to stop. */
  async whole(
    shape: RealLightShape,
    pipelines: RealLightCopyPipelines,
  ): Promise<ShapeCopy | null> {
    if (this.copy?.key === shape.key) return this.copy;
    this.copy = null;
    this.copy = await this.makeWhole(shape, pipelines);
    return this.copy;
  }

  private async makeWhole(
    shape: RealLightShape,
    pipelines: RealLightCopyPipelines,
  ): Promise<ShapeCopy | null> {
    const { jobs } = this;
    // What another shape's jobs took says nothing about this one's.
    for (const cost of [
      "scan",
      "bake piece",
      "bake",
      "march",
      "march on",
      "resolve",
    ])
      jobs.pacer.forget(cost);
    this.queries = 1;
    // Something to bind until there is a level.
    await this.makeRoom([{ dim: [1, 1, 1] }], false);
    if (!(await this.scan(shape, pipelines))) return null;
    const tally = await jobs.readTally();
    if (!jobs.alive()) return null;
    const { lo, h, box } = scannedBox(tally);
    const copy: ShapeCopy = {
      key: shape.key,
      scan: { lo, h },
      levels: [],
      floorY: null,
      floorKey: null,
      floorColor: [0, 0, 0],
    };
    if (!box) return copy; // nothing there to see
    const grid = realLightGrid(box[0], box[1], shape.cells);
    await this.makeRoom([grid], false);
    const level = await this.makeLevel(shape, pipelines, grid, copy);
    if (!level) return null;
    copy.levels.push(level);
    return copy;
  }

  /** Find the shape's own box, and a rough distance everywhere around it. */
  private async scan(
    shape: RealLightShape,
    pipelines: RealLightCopyPipelines,
  ): Promise<boolean> {
    const { jobs } = this;
    const n = REAL_LIGHT_SCAN_CELLS;
    jobs.resetTally();
    jobs.buffer("scan", n ** 3 * 4);
    jobs.buffer("cells", 4);
    jobs.buffer("seeds a", 4);
    jobs.uniform("job", REAL_LIGHT_JOB_BYTES);
    jobs.uniform("make frame", REAL_LIGHT_FRAME_BYTES);
    jobs.write(
      "make",
      packRealLightMake({
        level: { lo: [0, 0, 0], h: 1, dim: [n, n, n], z0: 0 },
        scanLo: [0, 0, 0],
        scanH: 1,
        leaps: false,
        rowWords: 0,
        cutoff: 0,
        parent: -1,
      }),
    );
    const group0 = this.shapeGroup(
      shape,
      jobs.write("copy params", shape.copyParams((2 * shape.radius) / n)),
    );
    const group1 = this.makeGroup("seeds a");
    const total = n ** 3 / 64;
    for (let piece = 0; piece < shape.pieces; piece++) {
      const found = await jobs.paced("scan", total, (first, count) => {
        jobs.setJob({ first, total, piece });
        jobs.submit(pipelines.scan, group0, group1, count);
      });
      if (!found) return false;
    }
    return true;
  }

  /** One level, after those already in the copy. */
  private async makeLevel(
    shape: RealLightShape,
    pipelines: RealLightCopyPipelines,
    grid: RealLightGrid,
    copy: ShapeCopy,
  ): Promise<RealLightPlacedLevel | null> {
    const { jobs } = this;
    const { dim } = grid;
    const cells = dim[0] * dim[1] * dim[2];
    const z0 = copy.levels.reduce((z, l) => Math.max(z, l.z0 + l.dim[2]), 0);
    const level: RealLightPlacedLevel = { ...grid, z0 };
    const atlas = this.atlas!;
    jobs.buffer("cells", cells * 4);
    jobs.buffer("seeds a", cells * 4);
    const rowWords = realLightRowWords(dim[0]);
    // The free seed buffer also takes the packed distances.
    const other = Math.max(cells * 4, rowWords * 4 * dim[1] * dim[2]);
    jobs.buffer("seeds b", other);
    const parent = copy.levels.length - 1;
    jobs.write(
      "make",
      packRealLightMake({
        level,
        // A leaping estimate falls short, so its scan would only pass cells
        // over with less than their own points can tell: out of reach with it.
        scanLo: shape.leaps ? [1e6, 1e6, 1e6] : copy.scan.lo,
        scanH: copy.scan.h,
        leaps: shape.leaps,
        rowWords,
        cutoff: shape.leaps ? 0 : REAL_LIGHT_SOLID_CELLS,
        parent,
      }),
    );
    // The bake reads its parent level through the frame uniform.
    this.frameUniform("make frame", NOWHERE, copy, { ...CENTERED, paths: 0 });
    const group0 = this.shapeGroup(
      shape,
      jobs.write("copy params", shape.copyParams(grid.h)),
    );
    const makeGroup = this.makeGroup("seeds a");
    // A finer level's cells cost more than the last one's.
    jobs.settled.delete("bake");
    jobs.settled.delete("bake piece");
    const blocks = dim.map((d) => Math.ceil(d / REAL_LIGHT_BLOCK));
    const total = blocks[0] * blocks[1] * blocks[2];
    for (let piece = 0; piece < shape.pieces; piece++) {
      const baked = await jobs.paced(
        "bake",
        total,
        (first, n) => {
          jobs.report((piece + first / total) / shape.pieces);
          jobs.setJob({ first, total, piece });
          jobs.submit(pipelines.bake, group0, makeGroup, n);
        },
        // The last piece looks up the colors as well.
        piece + 1 < shape.pieces ? "bake piece" : "bake",
      );
      if (!baked) return null;
    }
    // Jump flooding, from half the grid down to single cells.
    let from = "seeds a";
    let to = "seeds b";
    for (const step of realLightFloodSteps(dim)) {
      const group = jobs.device.createBindGroup({
        layout: this.floodLayout,
        entries: [
          { binding: B.job, resource: jobs.bound("job") },
          { binding: B.make, resource: jobs.bound("make") },
          { binding: B.seedsIn, resource: jobs.bound(from) },
          { binding: B.seedsOut, resource: jobs.bound(to) },
        ],
      });
      const flooded = await jobs.paced("flood", blocks[2], (first, n) => {
        jobs.setJob({ first, steps: step });
        jobs.submit(
          pipelines.flood,
          this.emptyGroup,
          group,
          blocks[0],
          blocks[1],
          n,
        );
      });
      if (!flooded) return null;
      [from, to] = [to, from];
    }
    const packed = jobs.buffer(to, other);
    const packGroup = jobs.device.createBindGroup({
      layout: this.packLayout,
      entries: [
        { binding: B.job, resource: jobs.bound("job") },
        { binding: B.make, resource: jobs.bound("make") },
        { binding: B.cells, resource: jobs.bound("cells") },
        { binding: B.seedsIn, resource: jobs.bound(from) },
        { binding: B.packed, resource: { buffer: packed } },
        { binding: B.colorOut, resource: atlas.color.createView() },
      ],
    });
    const stored = await jobs.paced("pack", blocks[2], (first, n) => {
      jobs.setJob({ first });
      jobs.submit(
        pipelines.pack,
        this.emptyGroup,
        packGroup,
        Math.ceil(dim[0] / 2 / REAL_LIGHT_BLOCK),
        blocks[1],
        n,
      );
    });
    if (!stored) return null;
    const encoder = jobs.device.createCommandEncoder();
    encoder.copyBufferToTexture(
      { buffer: packed, bytesPerRow: rowWords * 4, rowsPerImage: dim[1] },
      { texture: atlas.distance, origin: [0, 0, z0] },
      dim,
    );
    jobs.device.queue.submit([encoder.finish()]);
    return level;
  }

  private makeGroup(seeds: string): GPUBindGroup {
    const { jobs } = this;
    return jobs.device.createBindGroup({
      layout: this.makeLayout,
      entries: [
        { binding: B.frame, resource: jobs.bound("make frame") },
        { binding: B.job, resource: jobs.bound("job") },
        { binding: B.distance, resource: this.atlas!.distance.createView() },
        { binding: B.sampler, resource: this.sampler },
        { binding: B.tally, resource: jobs.bound("tally") },
        { binding: B.make, resource: jobs.bound("make") },
        { binding: B.scan, resource: jobs.bound("scan") },
        { binding: B.cells, resource: jobs.bound("cells") },
        { binding: B.seedsOut, resource: jobs.bound(seeds) },
      ],
    });
  }

  // --- camera rays -------------------------------------------------------

  /** Trace one set of rays to the end, however many jobs that takes. */
  async march(
    kind: string,
    tiles: number,
    across: number,
    submit: (count: number) => void,
  ): Promise<boolean> {
    const { jobs } = this;
    let flags = REAL_LIGHT_JOB_FRESH;
    let steps = this.queries;
    for (let round = 0; round < this.searches; round++) {
      jobs.device.queue.writeBuffer(
        jobs.buffers.get("tally")!,
        TALLY.active * 4,
        new Uint32Array(1),
      );
      const cost = round === 0 ? "march" : "march on";
      const asked = steps;
      await jobs.finishJobs();
      jobs.longest = 0;
      jobs.shortest = Infinity;
      const going = await jobs.paced(
        kind,
        tiles,
        (first, count) => {
          jobs.setJob({ first, total: tiles, across, steps: asked, flags });
          submit(count);
        },
        cost,
      );
      if (!going) return false;
      await jobs.finishJobs();
      flags = 0;
      // More distances a job while twice or four times as many still fit, fewer
      // when single rays make the jobs long. Full jobs of few steps are quicker
      // than small ones of many, which leave the GPU half empty.
      const room = JOB_TARGET_MS / jobs.longest;
      const more = room >= 4 ? 4 : room >= 2 ? 2 : 1;
      const fit = jobs.shortest > JOB_LONG_MS ? room : more;
      steps = Math.min(this.searches, Math.max(1, Math.floor(asked * fit)));
      jobs.pacer.goOn(cost, asked, steps, "march on");
      jobs.settled.add("march on");
      if (round === 0) {
        this.queries = steps;
        jobs.pacer.goOn(cost, asked, steps);
      }
      if (asked >= this.searches) return true;
      const tally = await jobs.readTally();
      if (!jobs.alive()) return false;
      if (tally[TALLY.active] === 0) return true;
      jobs.report(1 - tally[TALLY.active] / (tiles * REAL_LIGHT_TILE ** 2));
    }
    return true;
  }

  /** Where the shape touches its floor, and the floor's mean color. */
  async placeFloor(
    group0: GPUBindGroup,
    pipelines: RealLightCopyPipelines,
    view: RealLightView,
    copy: ShapeCopy,
  ): Promise<boolean> {
    const { floor } = view;
    if (!floor || copy.levels.length === 0) return true;
    const { jobs } = this;
    const rays = REAL_LIGHT_FLOOR_RAYS ** 2;
    jobs.buffer("floor pixels", rays * 16);
    jobs.buffer("floor light", 16);
    jobs.buffer("floor side", 16);
    const across = REAL_LIGHT_FLOOR_RAYS / REAL_LIGHT_TILE;
    const names = {
      frame: "floor frame",
      pixels: "floor pixels",
      light: "floor light",
      side: "floor side",
    };
    const pass = { ...CENTERED, paths: 0 };
    if (copy.floorY === null) {
      jobs.resetTally();
      this.frameUniform("floor frame", { ...view, floor: null }, copy, pass);
      const group1 = this.viewGroup(names);
      if (
        !(await this.march("floor rays", across ** 2, across, (n) => {
          jobs.submit(pipelines.floorRays, group0, group1, n);
        }))
      )
        return false;
      const bits = (await jobs.readTally()).slice(TALLY.floor, TALLY.floor + 1);
      const level = copy.levels[0];
      copy.floorY =
        level.lo[1] +
        0.5 * level.h +
        (bits[0] === 0xffffffff
          ? REAL_LIGHT_MARGIN_CELLS * level.h
          : new Float32Array(bits.buffer)[0]);
    }
    if (copy.floorKey !== floor.key) {
      jobs.resetTally();
      jobs.device.queue.writeBuffer(
        jobs.buffers.get("tally")!,
        TALLY.floorColor * 4,
        new Uint32Array(4),
      );
      this.frameUniform("floor frame", view, copy, pass);
      jobs.setJob({ first: 0 });
      jobs.submit(pipelines.floorMean, group0, this.viewGroup(names), 64);
      const tally = await jobs.readTally();
      const count = Math.max(1, tally[TALLY.floorColor + 3]) * 4096;
      copy.floorColor = [0, 1, 2].map(
        (c) => tally[TALLY.floorColor + c] / count,
      ) as Vec3;
      copy.floorKey = floor.key;
    }
    return jobs.alive();
  }

  /** Finer copies for a close-up. Camera rays across the whole picture find
   * what is in view. While cells there are too coarse for the picture, the
   * middle of those places gets a finer copy, inside the last one. */
  async refine(
    shape: RealLightShape,
    group0: GPUBindGroup,
    pipelines: RealLightCopyPipelines,
    view: RealLightView,
    copy: ShapeCopy,
  ): Promise<boolean> {
    if (copy.levels.length === 0) return true;
    const { jobs } = this;
    const [w, h] = view.imageExtent;
    const columns = Math.min(PROBE_COLUMNS, w);
    const rows = Math.max(1, Math.min(h, Math.round((columns * h) / w)));
    const across = Math.ceil(columns / REAL_LIGHT_TILE);
    jobs.buffer("probe pixels", columns * rows * 16);
    jobs.buffer("floor light", 16);
    jobs.buffer("floor side", 16);
    const [whole] = copy.levels;
    this.frameUniform(
      "probe frame",
      {
        ...view,
        width: columns,
        height: rows,
        imageOffset: [0, 0],
        imageExtent: [columns, rows],
        floor: null,
      },
      { ...copy, levels: [whole] },
      { ...CENTERED, paths: 0 },
    );
    jobs.buffer("tally", TALLY.slots * 4);
    const group1 = this.viewGroup({
      frame: "probe frame",
      pixels: "probe pixels",
      light: "floor light",
      side: "floor side",
    });
    if (
      !(await this.march(
        "probe",
        across * Math.ceil(rows / REAL_LIGHT_TILE),
        across,
        (n) => jobs.submit(pipelines.march, group0, group1, n),
      ))
    )
      return false;
    const rays = await jobs.read("probe pixels", columns * rows * 16);
    if (!jobs.alive()) return false;
    const seen = pointsSeen(rays, columns, rows, view);
    const wanted = planLevels(whole, seen, view.pixelAngle, shape.cells);
    // Keep the finer levels already there when they are the ones wanted.
    const have = copy.levels.slice(1);
    let same = 0;
    while (
      same < wanted.length &&
      same < have.length &&
      sameGrid(wanted[same], have[same])
    )
      same++;
    copy.levels.length = 1 + same;
    const finer = wanted.slice(same);
    await this.makeRoom([...copy.levels, ...finer], true);
    if (!jobs.alive()) return false;
    for (const grid of finer) {
      const level = await this.makeLevel(shape, pipelines, grid, copy);
      if (!level) {
        this.copy = null;
        return false;
      }
      copy.levels.push(level);
    }
    return true;
  }
}

/**
 * The coarse copy of a scene's shape that real light travels through, and the
 * camera rays that find the shape itself: every pass that asks the exact shape
 * something, and what it takes to run them.
 *
 * THE COPY OUTLIVES THE CAMERA. It is rebuilt when the shape or its colors
 * change and kept while only the view does. A close-up adds finer copies of
 * the part in view, nested inside the first (`real-light-levels.ts`).
 *
 * A SHAPE THAT TURNS GETS A NEW COPY EVERY PICTURE, a rough one in the place
 * where the last one was. Nothing is waited for: whether the shape still fits
 * there, and where its floor is, are found out for the next picture.
 *
 * RAYS STOP AND GO ON. On a costly shape a ray stops after a few exact
 * distances and carries on in the next job, so that no job runs long.
 */
import {
  REAL_LIGHT_SCAN_CELLS,
  REAL_LIGHT_MAX_LEVELS,
  REAL_LIGHT_SOLID_CELLS,
  realLightFloodSteps,
  realLightGrid,
} from "../fractal/real-light";
import type { RealLightGrid } from "../fractal/real-light";
import {
  packRealLightFrame,
  packRealLightMake,
  REAL_LIGHT_BEHIND,
  REAL_LIGHT_BINDING as B,
  REAL_LIGHT_BLOCK,
  REAL_LIGHT_FRAME_BYTES,
  REAL_LIGHT_JOB_BYTES,
  REAL_LIGHT_PROBE_TILES,
  REAL_LIGHT_TILE,
  realLightRowWords,
} from "../fractal/real-light-gpu";
import { REAL_LIGHT_FLOOD_WGSL } from "../fractal/real-light-gpu-flood";
import { REAL_LIGHT_SHAPE_PASSES_WGSL } from "../fractal/real-light-gpu-shape";
import type { RealLightPlacedLevel } from "../fractal/real-light-gpu";
import { SURFACE_GPU_BLOCKS_BINDING } from "../fractal/surface-de-gpu";
import { gpuDone } from "./gpu-wait";
import type { RealLightJobs } from "./real-light-jobs";
import {
  keepLevels,
  planLevels,
  sameGrid,
  scannedBox,
} from "./real-light-levels";
import type { SeenPoint } from "./real-light-levels";
import type {
  RealLightShape,
  RealLightView,
  RealLightPass,
  ShapePipelines,
  FloodPipelines,
  RealLightCopyPipelines,
  ShapeCopy,
  CopyPlan,
} from "./real-light-view";
import { SURVEY_PASS, floorHeight } from "./real-light-view";
import { RealLightRays } from "./real-light-rays";
import { RealLightFloors } from "./real-light-floor";

export { blurOf, floorHeight } from "./real-light-view";
export type {
  CopyPlan,
  RealLightCopyPipelines,
  RealLightFloor,
  RealLightPass,
  RealLightShape,
  RealLightView,
  ShapeCopy,
} from "./real-light-view";

/** The kinds of job that make a copy. */
export const REAL_LIGHT_COPY_JOBS = ["scan", "bake", "flood", "pack"] as const;

/** Whose size the jobs that ask about a level's cells go by. The finer the
 * level, the more a cell costs, and the last piece of a shape looks up the
 * colors as well. */
const bakeCost = (level: number, piece: boolean): string =>
  `bake ${String(level)}${piece ? " piece" : ""}`;

/** A block of a level may cost this many times what one of the level before
 * does, or one of the scan. MEASURED over all presets: at most 13.7 and 1.5. */
const BAKE_OVER = 16;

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
  /** Its camera rays, and its floor. */
  readonly rays: RealLightRays;
  readonly floors: RealLightFloors;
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
  /** The distance library and the shape of the last picture. */
  private last: Pick<RealLightShape, "code" | "kin"> | null = null;

  constructor(
    private readonly jobs: RealLightJobs,
    options: { balloon: boolean; mesh: boolean },
  ) {
    this.rays = new RealLightRays(jobs, this);
    this.floors = new RealLightFloors(jobs, this, this.rays);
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
        buffer(SURFACE_GPU_BLOCKS_BINDING, "uniform"),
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
        buffer(B.probes, "storage"),
        buffer(B.noise, "storage"),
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
    this.last = null;
  }

  destroy(): void {
    this.release();
    this.shapes.clear();
    this.making = null;
  }

  /** Start on a picture of this shape. Returns whether the last one was of the
   * same, so that what its jobs took still holds. */
  begin(shape: RealLightShape): boolean {
    const { last } = this;
    const { code, kin } = shape;
    this.last = { code, kin };
    this.rays.pieces = shape.pieces;
    if (last?.code === code && last.kin === kin) return true;
    this.rays.unfamiliar(last?.code === code);
    if (last?.code === code) return false;
    for (const cost of [
      "scan",
      ...Array.from({ length: REAL_LIGHT_MAX_LEVELS }, (_, level) => [
        bakeCost(level, false),
        bakeCost(level, true),
      ]).flat(),
      ...["march", "floor march", "view", "probe"].flatMap((rays) => [
        rays,
        `${rays} on`,
      ]),
      "resolve",
    ])
      this.jobs.usual.forget(cost);
    return false;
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
        const [scan, bake, march, probes, resolve, floorRays, floorMean] =
          await Promise.all([
            of("realLightScan", this.makeLayout),
            of("realLightBake", this.makeLayout),
            of("realLightMarch", this.viewLayout),
            of("realLightProbeNormals", this.viewLayout),
            of("realLightResolve", this.viewLayout),
            of("realLightFloorRays", this.viewLayout),
            of("realLightFloorMean", this.viewLayout),
          ]);
        return { scan, bake, march, probes, resolve, floorRays, floorMean };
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
   * told to `keep` them.
   *
   * A browser clears a new texture before anything may write to a part of it,
   * unless the first thing it gets covers it whole. MEASURED in Chrome on an RX
   * 7900 XTX, with room for two levels: clearing takes 46 to 70 ms, and a copy
   * that covers everything 5. So each one is filled from a buffer first, with
   * whatever that holds, if a buffer may be that large. */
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
    const row = (bytes: number): number =>
      Math.ceil((grown[0] * bytes) / 256) * 256;
    const most = row(4) * grown[1] * grown[2];
    const buffer =
      most <= device.limits.maxBufferSize
        ? device.createBuffer({
            label: "real-light room",
            size: most,
            usage: GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
          })
        : null;
    const encoder = device.createCommandEncoder();
    for (const [part, bytes] of [
      ["distance", 2],
      ["color", 4],
    ] as const) {
      const from = keep && old ? { texture: old[part], size: old.size } : null;
      const to = { texture: next[part] };
      if (buffer) {
        const whole = {
          buffer,
          bytesPerRow: row(bytes),
          rowsPerImage: grown[1],
        };
        if (from) encoder.copyTextureToBuffer(from, whole, from.size);
        encoder.copyBufferToTexture(whole, to, grown);
      } else if (from) {
        encoder.copyTextureToTexture(from, to, from.size);
      }
    }
    device.queue.submit([encoder.finish()]);
    buffer?.destroy();
    this.releaseAtlas();
    this.atlas = next;
    // Not to blame the next job for it.
    await gpuDone(device.queue, device.queue.onSubmittedWorkDone());
  }

  /** Group 0 of every pass that asks the shape something. */
  shapeGroup(shape: RealLightShape, params: GPUBuffer): GPUBindGroup {
    const shade = this.jobs.write("shade", shape.shade);
    const blocks = this.jobs.write("blocks", shape.blocks);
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
        { binding: SURFACE_GPU_BLOCKS_BINDING, resource: { buffer: blocks } },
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
    const { jobs } = this;
    jobs.buffer("probes", REAL_LIGHT_PROBE_TILES * REAL_LIGHT_TILE ** 2 * 16);
    jobs.buffer("noise", 8);
    return jobs.device.createBindGroup({
      layout: this.viewLayout,
      entries: [
        { binding: B.frame, resource: jobs.bound(names.frame) },
        { binding: B.job, resource: jobs.bound("job") },
        { binding: B.pixels, resource: jobs.bound(names.pixels) },
        ...this.textures(),
        { binding: B.tally, resource: jobs.bound("tally") },
        { binding: B.light, resource: jobs.bound(names.light) },
        { binding: B.side, resource: jobs.bound(names.side) },
        { binding: B.probes, resource: jobs.bound("probes") },
        { binding: B.noise, resource: jobs.bound("noise") },
      ],
    });
  }

  /** The copy itself, to bind beside other buffers. */
  textures(): GPUBindGroupEntry[] {
    const { atlas } = this;
    if (!atlas) throw new Error("Real light: a picture before its copy");
    return [
      { binding: B.distance, resource: atlas.distance.createView() },
      { binding: B.color, resource: atlas.color.createView() },
      { binding: B.sampler, resource: this.sampler },
    ];
  }

  frameUniform(
    name: string,
    view: RealLightView,
    copy: Pick<ShapeCopy, "levels" | "floorY" | "floorColor">,
    pass: RealLightPass,
  ): void {
    const { floor } = view;
    const y = floorHeight(floor, copy);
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
        view: pass.view ?? pass.index,
        weight: pass.weight,
        rig: view.rig,
        behind: view.behind,
        floor:
          floor && y !== null
            ? {
                y,
                fadeStart: floor.fadeStart,
                fadeEnd: floor.fadeEnd,
                center: floor.center,
                color: copy.floorColor,
                glow: floor.glow,
              }
            : null,
        radius: view.radius,
        blur: pass.blur,
        ...(view.mist
          ? {
              mist: {
                density: view.mist,
                across: view.pixelAngle * view.imageExtent[1],
              },
            }
          : {}),
      }),
    );
  }

  // --- the copy ----------------------------------------------------------

  /** The copy of the whole shape: the one there is, if it is of this shape
   * and not too `rough`. Null when told to stop. */
  async whole(
    shape: RealLightShape,
    pipelines: RealLightCopyPipelines,
    rough = false,
  ): Promise<ShapeCopy | null> {
    const have = this.copy;
    if (have?.key === shape.key && (rough || !have.rough)) return have;
    this.copy = null;
    this.copy = await this.makeWhole(shape, pipelines, rough);
    return this.copy;
  }

  private async makeWhole(
    shape: RealLightShape,
    pipelines: RealLightCopyPipelines,
    rough: boolean,
  ): Promise<ShapeCopy | null> {
    const { jobs } = this;
    // Something to bind until there is a level.
    await this.makeRoom([{ dim: [1, 1, 1] }], false);
    if (!(await this.scan(shape, pipelines))) return null;
    const tally = await jobs.readTally();
    if (!jobs.alive()) return null;
    const copy: ShapeCopy = {
      key: shape.key,
      rough,
      madeMs: 0,
      levels: [],
      floorY: null,
      floorKey: null,
      floorColor: [0, 0, 0],
    };
    const box = scannedBox(tally);
    if (!box) return copy; // nothing there to see
    const grid = realLightGrid(box[0], box[1], shape.cells);
    await this.makeRoom([grid], false);
    if (!(await this.addLevel(shape, pipelines, copy, grid))) return null;
    await jobs.finishJobs();
    copy.madeMs = jobs.spent(REAL_LIGHT_COPY_JOBS);
    return copy;
  }

  /** The rough copy of a shape that has turned, in a place and at a size known
   * beforehand. */
  async again(
    shape: RealLightShape,
    pipelines: RealLightCopyPipelines,
    plan: CopyPlan,
  ): Promise<ShapeCopy | null> {
    const before = this.copy;
    this.copy = null;
    await this.makeRoom(plan.grids, false);
    if (!(await this.scan(shape, pipelines))) return null;
    const copy: ShapeCopy = {
      key: shape.key,
      rough: true,
      madeMs: 0,
      levels: [],
      floorY: plan.floorY,
      floorKey: before?.floorKey ?? null,
      floorColor: before?.floorColor ?? [0, 0, 0],
    };
    if (!(await this.addLevels(shape, pipelines, copy, plan.grids)))
      return null;
    this.copy = copy;
    return copy;
  }

  /** Give a copy the finer ones a view wants. Those it has already stay, as far
   * as they are the same. Returns how many it made, or null when told to
   * stop. */
  async finer(
    shape: RealLightShape,
    pipelines: RealLightCopyPipelines,
    copy: ShapeCopy,
    wanted: readonly RealLightGrid[],
  ): Promise<number | null> {
    const have = copy.levels.slice(1);
    let same = 0;
    while (
      same < wanted.length &&
      same < have.length &&
      sameGrid(wanted[same], have[same])
    )
      same++;
    copy.levels.length = 1 + same;
    const next = wanted.slice(same);
    if (next.length === 0) return 0;
    await this.makeRoom([...copy.levels, ...next], true);
    if (!(await this.addLevels(shape, pipelines, copy, next))) {
      this.copy = null;
      return null;
    }
    return next.length;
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

  /** Make some levels, each nested inside the last. */
  private async addLevels(
    shape: RealLightShape,
    pipelines: RealLightCopyPipelines,
    copy: ShapeCopy,
    grids: readonly RealLightGrid[],
  ): Promise<boolean> {
    const share = 1 / grids.length;
    for (const [i, grid] of grids.entries()) {
      const added = await this.jobs.part(i * share, share, () =>
        this.addLevel(shape, pipelines, copy, grid),
      );
      if (!added) return false;
    }
    return true;
  }

  /** Make one level, after those already in the copy. */
  private async addLevel(
    shape: RealLightShape,
    pipelines: RealLightCopyPipelines,
    copy: ShapeCopy,
    grid: RealLightGrid,
  ): Promise<boolean> {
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
        leaps: shape.leaps,
        rowWords,
        cutoff: shape.leaps ? 0 : REAL_LIGHT_SOLID_CELLS,
        parent,
      }),
    );
    // The bake reads its parent level through the frame uniform.
    this.frameUniform("make frame", NOWHERE, copy, SURVEY_PASS);
    const group0 = this.shapeGroup(
      shape,
      jobs.write("copy params", shape.copyParams(grid.h)),
    );
    const makeGroup = this.makeGroup("seeds a");
    const blocks = dim.map((d) => Math.ceil(d / REAL_LIGHT_BLOCK));
    const total = blocks[0] * blocks[1] * blocks[2];
    for (let piece = 0; piece < shape.pieces; piece++) {
      const costOf = (level: number): string =>
        level < 0 ? "scan" : bakeCost(level, piece + 1 < shape.pieces);
      const cost = costOf(parent + 1);
      jobs.pacer.like(cost, costOf(parent), BAKE_OVER);
      const baked = await jobs.paced(
        "bake",
        total,
        (first, n) => {
          jobs.report((piece + first / total) / shape.pieces);
          jobs.setJob({ first, total, piece });
          jobs.submit(pipelines.bake, group0, makeGroup, n);
        },
        cost,
      );
      if (!baked) return false;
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
      if (!flooded) return false;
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
    if (!stored) return false;
    const encoder = jobs.device.createCommandEncoder();
    encoder.copyBufferToTexture(
      { buffer: packed, bytesPerRow: rowWords * 4, rowsPerImage: dim[1] },
      { texture: atlas.distance, origin: [0, 0, z0] },
      dim,
    );
    jobs.device.queue.submit([encoder.finish()]);
    copy.levels.push(level);
    return true;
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

  /** Finer copies for a close-up, by what is in view. While cells there are too
   * coarse for the picture, the middle of those places gets a finer copy,
   * inside the last one. A picture of a `clip` keeps those of the last one that
   * will still do. Returns what is in view, or null when told to stop. */
  async refine(
    shape: RealLightShape,
    group0: GPUBindGroup,
    pipelines: RealLightCopyPipelines,
    view: RealLightView,
    copy: ShapeCopy,
    clip = false,
  ): Promise<SeenPoint[] | null> {
    const { levels } = copy;
    if (levels.length === 0) return [];
    const seen = await this.rays.survey(group0, pipelines, view, copy);
    if (!seen) return null;
    const wanted = clip
      ? keepLevels(levels, seen, view.pixelAngle, shape.cells).slice(1)
      : planLevels(levels[0], seen, view.pixelAngle, shape.cells);
    const made = await this.finer(shape, pipelines, copy, wanted);
    return made === null ? null : seen;
  }
}

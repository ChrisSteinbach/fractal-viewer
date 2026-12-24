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
  REAL_LIGHT_MARGIN_CELLS,
  REAL_LIGHT_SCAN_CELLS,
  REAL_LIGHT_MAX_LEVELS,
  REAL_LIGHT_SOLID_CELLS,
  realLightBlur,
  realLightFloodSteps,
  realLightGrid,
  type RealLightBlur,
  type RealLightGrid,
  type RealLightLens,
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
  REAL_LIGHT_PROBE_TILES,
  REAL_LIGHT_SHAPE_PASSES_WGSL,
  REAL_LIGHT_TALLY as TALLY,
  REAL_LIGHT_TILE,
  REAL_LIGHT_JOB_MOVING,
  REAL_LIGHT_LARGE_ASKS,
  REAL_LIGHT_VIEW_QUERIES,
  realLightRowWords,
  type RealLightPlacedLevel,
} from "../fractal/real-light-gpu";
import { SURFACE_GPU_BLOCKS_BINDING } from "../fractal/surface-de-gpu";
import type { Vec3 } from "../fractal/types";
import { gpuDone } from "./gpu-wait";
import { JOB_TARGET_MS } from "./job-pacer";
import type { RealLightJobs } from "./real-light-jobs";
import {
  keepLevels,
  planLevels,
  pointsSeen,
  sameGrid,
  scannedBox,
  type SeenPoint,
} from "./real-light-levels";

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

/** One scene's shape, as the session that owns the device describes it. */
export interface RealLightShape {
  /** The distance library, `surfaceDeKernelWgsl` with `realLight`. */
  code: string;
  /** Group 0 beside the two uniforms this module keeps itself. */
  maps: GPUBuffer;
  /** The shape as a tree of boxes (`packBlocks`), all zero if it is none. */
  blocks: ArrayBuffer;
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
  /** The same for a shape that is only turned, cut or colored another way, or
   * a step on in a morph. Pictures of such shapes cost about the same. */
  kin: string;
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
  floor: RealLightFloor | null;
  radius: number;
  /** What share of the light mist takes out of each unit of the way; without it
   * the air is clear. */
  mist?: number;
  /** Without one everything is sharp. */
  lens?: RealLightLens | null;
}
/** What the lens does to a picture from so many camera positions. */
export function blurOf(
  { lens, pixelAngle, imageExtent }: RealLightView,
  views: number,
): RealLightBlur | null {
  const picture = { height: imageExtent[1], pixelAngle };
  return lens ? realLightBlur(lens, picture, views) : null;
}
export interface RealLightFloor {
  fadeStart: number;
  fadeEnd: number;
  center: readonly [number, number];
  glow: number;
  /** Changes whenever the floor's look does. */
  key: string;
  /** With faded maps a picture is the mean of several shapes, and they share a
   * floor ({@link sharedFloor}). The first has everything the others have. */
  shapes?: {
    /** Changes whenever its height may. */
    key: string;
    /** How much each counts, and the call that makes it the one to trace. */
    of: readonly { weight: number; choose: () => void }[];
  };
  /** Ordinary light has its floor lower. On the way from there to real light
   * it lies at this height and has come up by this share. */
  rising?: { from: number; share: number };
}

/** One camera position of a picture. */
export interface RealLightPass {
  index: number;
  /** The number of the camera position, if it has several passes. */
  view?: number;
  /** Where in the pixel it aims, and how much it counts. */
  jitter: readonly [number, number];
  weight: number;
  paths: number;
  blur?: RealLightBlur | null;
}

interface ShapePipelines {
  scan: GPUComputePipeline;
  bake: GPUComputePipeline;
  march: GPUComputePipeline;
  probes: GPUComputePipeline;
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
  /** Made for a moving view, too coarse for a finished picture. */
  rough: boolean;
  /** What the first level took to make, in ms. */
  madeMs: number;
  levels: RealLightPlacedLevel[];
  floorY: number | null;
  floorKey: string | null;
  floorColor: Vec3;
}

/** The kinds of job that make a copy. */
export const REAL_LIGHT_COPY_JOBS = ["scan", "bake", "flood", "pack"] as const;

/** A copy to be: where, and on which floor. */
export interface CopyPlan {
  grids: readonly RealLightGrid[];
  floorY: number | null;
}

/** Whose size the jobs that ask about a level's cells go by. The finer the
 * level, the more a cell costs, and the last piece of a shape looks up the
 * colors as well. */
const bakeCost = (level: number, piece: boolean): string =>
  `bake ${String(level)}${piece ? " piece" : ""}`;

/** A block of a level may cost this many times what one of the level before
 * does, or one of the scan. MEASURED over all presets: at most 13.7 and 1.5. */
const BAKE_OVER = 16;

/** One kind of rays that go on until all are done. */
interface Rays {
  /** Whose size their jobs go by. */
  cost: string;
  /** Searches a ray may make in one job. It makes them one after another, so
   * however few rays a job has, they set its length. */
  queries: number;
}

/** Rays that look around and draw nothing. */
const SURVEY_PASS: RealLightPass = {
  index: 0,
  jitter: [0.5, 0.5],
  weight: 1,
  paths: 0,
};
const FLOOR_NAMES = {
  frame: "floor frame",
  pixels: "floor pixels",
  light: "floor light",
  side: "floor side",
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

/** Where a view has its floor under this copy's shape. */
export function floorHeight(
  floor: RealLightFloor | null,
  { floorY }: Pick<ShapeCopy, "floorY">,
): number | null {
  if (!floor || floorY === null) return null;
  const { from, share } = floor.rising ?? { from: 0, share: 1 };
  return from * (1 - share) + floorY * share;
}

/** The floor stays under a piece that is at least this much there. */
const FLOOR_SHARE = 0.25;

/** The one floor of several shapes that a picture is the mean of: under them
 * all. As a map fades out of sight it comes up past its piece, to be where the
 * others stand once that is gone. */
export function sharedFloor(
  floors: readonly { weight: number; y: number }[],
): number {
  let left = FLOOR_SHARE;
  let sum = 0;
  for (const { weight, y } of [...floors].sort((a, b) => a.y - b.y)) {
    const share = Math.min(weight, left);
    sum += share * y;
    left -= share;
  }
  return sum / (FLOOR_SHARE - left);
}

/** The height of the floor, after {@link RealLightCopies.sendFloorRays}. */
export function floorUnder(level: RealLightGrid, tally: Uint32Array): number {
  const bits = tally.slice(TALLY.floor, TALLY.floor + 1);
  const shortest =
    bits[0] === 0xffffffff
      ? REAL_LIGHT_MARGIN_CELLS * level.h
      : new Float32Array(bits.buffer)[0];
  return level.lo[1] + 0.5 * level.h + shortest;
}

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
  private readonly atRest: Rays = { cost: "march", queries: 1 };
  /** The rays that find the floor under a turning shape. */
  private readonly floor: Rays = { cost: "floor march", queries: 1 };
  /** The last floor under several shapes, by {@link RealLightFloor.shapes}. */
  private shared: { key: string; y: number } | null = null;
  /** Searches a camera ray of a moving view may make in one round, or null to
   * begin with as many as at rest, */
  private round: number | null = null;
  /** and the most that any ray of the last picture could make. */
  private searches = 1;
  /** Searches for one exact distance. */
  private pieces = 1;
  /** The distance library and the shape of the last picture. */
  private last: Pick<RealLightShape, "code" | "kin"> | null = null;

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
    this.pieces = shape.pieces;
    if (last?.code === code && last.kin === kin) return true;
    const strange = last?.code === code ? STRANGE : Infinity;
    const fewer = (queries: number): number =>
      Math.max(1, Math.ceil(queries / strange));
    for (const rays of [this.atRest, this.floor])
      rays.queries = fewer(rays.queries);
    this.round = null;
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

  // --- camera rays -------------------------------------------------------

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
    this.floorBuffers();
    this.frameUniform(
      "floor frame",
      { ...view, floor: null },
      copy,
      SURVEY_PASS,
    );
    const group1 = this.viewGroup(FLOOR_NAMES);
    const across = REAL_LIGHT_FLOOR_RAYS / REAL_LIGHT_TILE;
    const rays = (count: number): void => {
      jobs.submit(pipelines.floorRays, group0, group1, count);
    };
    const { floor, atRest } = this;
    const sent = moving ? floor : atRest;
    return this.march("floor rays", across ** 2, across, rays, sent);
  }

  private floorBuffers(): void {
    this.jobs.buffer("floor pixels", REAL_LIGHT_FLOOR_RAYS ** 2 * 16);
    this.jobs.buffer("floor light", 16);
    this.jobs.buffer("floor side", 16);
  }

  /** The height of the floor under the shape, or under all those that share
   * it. The copy is of the first of them, so no ray misses anything. */
  private async findFloor(
    group0: GPUBindGroup,
    pipelines: RealLightCopyPipelines,
    view: RealLightView,
    copy: ShapeCopy,
    moving: boolean,
  ): Promise<number | null> {
    const { jobs } = this;
    const one = { weight: 1, choose: () => undefined };
    const floors: { weight: number; y: number }[] = [];
    // The first shape comes last, for the picture goes on with it.
    for (const { weight, choose } of [
      ...(view.floor?.shapes?.of ?? [one]),
    ].reverse()) {
      // The next scene's maps may be where this one's were.
      if (!jobs.alive()) return null;
      choose();
      jobs.setTally(TALLY.floor, new Uint32Array([0xffffffff]));
      if (!(await this.sendFloorRays(group0, pipelines, view, copy, moving)))
        return null;
      const tally = await jobs.readTally();
      floors.push({ weight, y: floorUnder(copy.levels[0], tally) });
    }
    return sharedFloor(floors);
  }

  /** Where the shape touches its floor, and the floor's mean color. */
  async placeFloor(
    group0: GPUBindGroup,
    pipelines: RealLightCopyPipelines,
    view: RealLightView,
    copy: ShapeCopy,
    moving = false,
  ): Promise<boolean> {
    const { floor } = view;
    if (!floor || copy.levels.length === 0) return true;
    const { jobs, shared } = this;
    const { shapes } = floor;
    if (shapes || copy.floorY === null) {
      const y =
        shapes && shared?.key === shapes.key
          ? shared.y
          : await this.findFloor(group0, pipelines, view, copy, moving);
      if (y === null) return false;
      copy.floorY = y;
      this.shared = shapes ? { key: shapes.key, y } : null;
    }
    if (copy.floorKey !== floor.key) {
      jobs.setTally(TALLY.floorColor, new Uint32Array(4));
      this.floorBuffers();
      this.frameUniform("floor frame", view, copy, SURVEY_PASS);
      jobs.setJob({ first: 0 });
      jobs.submit(pipelines.floorMean, group0, this.viewGroup(FLOOR_NAMES), 64);
      const tally = await jobs.readTally();
      const count = Math.max(1, tally[TALLY.floorColor + 3]) * 4096;
      copy.floorColor = [0, 1, 2].map(
        (c) => tally[TALLY.floorColor + c] / count,
      ) as Vec3;
      copy.floorKey = floor.key;
    }
    return jobs.alive();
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
      // At rest a view sees the same whatever the last one has left.
      moving ? copy : { ...copy, levels: copy.levels.slice(0, 1) },
      SURVEY_PASS,
    );
    jobs.buffer("tally", TALLY.slots * 4);
    const group1 = this.viewGroup({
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
    const seen = await this.survey(group0, pipelines, view, copy);
    if (!seen) return null;
    const wanted = clip
      ? keepLevels(levels, seen, view.pixelAngle, shape.cells).slice(1)
      : planLevels(levels[0], seen, view.pixelAngle, shape.cells);
    const made = await this.finer(shape, pipelines, copy, wanted);
    return made === null ? null : seen;
  }
}

/**
 * Runs real light (`fractal/real-light.ts`) on a Surface session's own WebGPU
 * device: makes the coarse copy of the shape, traces what the camera sees
 * against the exact shape, and carries the light through the copy.
 *
 * EVERY JOB IS SHORT, AND SIZED BY THE LAST ONES (`job-pacer.ts`). One
 * unsplit pass over a costly shape once reset the graphics card. So each kind
 * of job starts tiny, grows while it stays cheap, and is its own submission;
 * one runs while the next waits. Rays on a costly shape also stop after a few
 * exact distances and carry on in the next job.
 *
 * THE COPY OUTLIVES THE CAMERA. It is rebuilt when the shape or its colors
 * change and kept while only the view does. A close-up adds finer copies of
 * the part in view, nested inside the first.
 */
import {
  REAL_LIGHT_CELLS,
  REAL_LIGHT_MARGIN_CELLS,
  REAL_LIGHT_MAX_LEVELS,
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
  REAL_LIGHT_FLOOR_RAYS,
  REAL_LIGHT_FRAME_BYTES,
  REAL_LIGHT_JOB_BYTES,
  REAL_LIGHT_JOB_FRESH,
  REAL_LIGHT_MAKE_BYTES,
  REAL_LIGHT_SHAPE_PASSES_WGSL,
  REAL_LIGHT_TALLY as TALLY,
  REAL_LIGHT_TILE,
  REAL_LIGHT_VIEW_QUERIES,
  REAL_LIGHT_CLOSE_PATHS_WGSL,
  REAL_LIGHT_EXACT_PATHS_WGSL,
  REAL_LIGHT_FLOOD_WGSL,
  REAL_LIGHT_PATHS_WGSL,
  realLightRowWords,
  realLightStride,
  type RealLightPlacedLevel,
} from "../fractal/real-light-gpu";
import type { Vec3 } from "../fractal/types";
import { gpuDone } from "./gpu-wait";
import { JOB_TARGET_MS, JobPacer } from "./job-pacer";

/** When every job of a round takes longer than this, it is not their size that
 * makes them long but single rays, which ask for too much at once. */
const JOB_LONG_MS = 50;
/** The reference light has rays that take 50 ms on their own, and through a 4D
 * sponge 400. No more of them in a job than that. */
const EXACT_JOB_MS = 250;
/** One job runs while another waits its turn. */
const JOBS_AT_ONCE = 2;
/** WebGPU's own limit on one dispatch. */
const MAX_WORKGROUPS = 65535;
/** The most exact distances one ray can ask for: its march, then the closing
 * of the gap in front of its hit. Each is `pieces` searches. */
const ALL_QUERIES = REAL_LIGHT_VIEW_QUERIES + 12;

/** A copy is fine enough where one of its cells spans at most this many
 * pixels of the picture. */
const CELL_PIXELS = 6;
/** Camera rays across the picture that find where finer copies belong. */
const PROBE_COLUMNS = 48;

/** Light paths a pixel needs before an unfinished picture is worth showing,
 * and how long a picture has to have been in the making. */
const PARTIAL_PATHS = 128;
const PARTIAL_MS = 2500;
/** How much of the work on a picture making its copy counts for. */
const COPY_SHARE = 0.15;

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

export interface RealLightPicture {
  width: number;
  height: number;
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

export interface RealLightTimings {
  copyMs: number;
  viewMs: number;
  lightMs: number;
  passes: number;
  /** Side of one cell of each copy, the whole shape's first. */
  levels: number[];
  /** The longest single job, in ms, and which it was. */
  worstMs: number;
  worstJob: string;
  jobs: Record<string, { ms: number; count: number }>;
}

interface ShapePipelines {
  scan: GPUComputePipeline;
  bake: GPUComputePipeline;
  march: GPUComputePipeline;
  resolve: GPUComputePipeline;
  floorRays: GPUComputePipeline;
  floorMean: GPUComputePipeline;
}
interface SharedPipelines {
  flood: GPUComputePipeline;
  pack: GPUComputePipeline;
  paths: GPUComputePipeline;
}
type Pipelines = ShapePipelines &
  SharedPipelines & { own: GPUComputePipeline | null };

interface Copy {
  key: string;
  scan: { lo: Vec3; h: number };
  levels: RealLightPlacedLevel[];
  floorY: number | null;
  floorKey: string | null;
  floorColor: Vec3;
}

const storage = (): number =>
  GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC;
const uniform = (): number => GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST;

export class RealLightCompute {
  private readonly buffers = new Map<string, GPUBuffer>();
  private readonly shapes = new Map<string, Promise<ShapePipelines>>();
  /** Light that asks the shape itself, by its code. */
  private readonly ownPaths = new Map<string, Promise<GPUComputePipeline>>();
  private shared: Promise<SharedPipelines> | null = null;
  private readonly shapeLayout: GPUBindGroupLayout;
  private readonly emptyLayout: GPUBindGroupLayout;
  private readonly emptyGroup: GPUBindGroup;
  private readonly viewLayout: GPUBindGroupLayout;
  private readonly makeLayout: GPUBindGroupLayout;
  private readonly floodLayout: GPUBindGroupLayout;
  private readonly packLayout: GPUBindGroupLayout;
  private readonly sampler: GPUSampler;
  private atlas: {
    distance: GPUTexture;
    color: GPUTexture;
    size: [number, number, number];
  } | null = null;
  private copy: Copy | null = null;
  private readonly usual = new JobPacer();
  private pacer = this.usual;
  /** Kinds of work that have run in this picture. */
  private readonly settled = new Set<string>();
  /** The longest and the shortest job since these were last cleared, in ms. */
  private longest = 0;
  private shortest = Infinity;
  /** Jobs handed to the GPU and not yet done, oldest first. */
  private readonly waiting: WaitingJob[] = [];
  /** When the last finished job was done. */
  private freed = 0;
  /** Searches a ray may make in one job. It makes them one after another, so
   * however few rays a job has, they set its length. */
  private queries = 1;
  /** The most of them any ray of this picture can need. */
  private searches = ALL_QUERIES;
  private alive: () => boolean = () => true;
  /** Told how far the current step of the picture has come, 0 to 1. */
  private report: (fraction: number) => void = () => undefined;
  readonly timings: RealLightTimings = {
    copyMs: 0,
    viewMs: 0,
    lightMs: 0,
    passes: 0,
    levels: [],
    worstMs: 0,
    worstJob: "",
    jobs: {},
  };

  constructor(
    private readonly device: GPUDevice,
    options: { balloon: boolean; mesh: boolean },
  ) {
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

  /** Compile what a picture of this shape needs, ahead of time or not. */
  async prepare(
    code: string,
    leaps: boolean,
    exact = false,
  ): Promise<Pipelines> {
    const [shape, shared, own] = await Promise.all([
      this.shapePipelines(code),
      this.sharedPipelines(),
      exact
        ? this.ownLight(code + REAL_LIGHT_EXACT_PATHS_WGSL)
        : leaps
          ? this.ownLight(code + REAL_LIGHT_CLOSE_PATHS_WGSL)
          : null,
    ]);
    return { ...shape, ...shared, own };
  }

  /** Give the memory back, a few hundred MB of it. The shaders stay, so the
   * next picture only has to make its copy again. */
  release(): void {
    for (const buffer of this.buffers.values()) buffer.destroy();
    this.buffers.clear();
    this.releaseAtlas();
    this.copy = null;
  }

  destroy(): void {
    this.release();
    this.shapes.clear();
    this.ownPaths.clear();
    this.shared = null;
  }

  // --- pipelines ---------------------------------------------------------

  private async module(label: string, code: string): Promise<GPUShaderModule> {
    const module = this.device.createShaderModule({ label, code });
    const { messages } = await module.getCompilationInfo();
    const errors = messages.filter((m) => m.type === "error");
    if (errors.length > 0) {
      throw new Error(
        `Real light: ${label} failed to compile:\n${errors
          .map((m) => `${String(m.lineNum)}:${String(m.linePos)}: ${m.message}`)
          .join("\n")}`,
      );
    }
    return module;
  }

  private pipeline(
    module: GPUShaderModule,
    entryPoint: string,
    group0: GPUBindGroupLayout,
    group1: GPUBindGroupLayout,
  ): Promise<GPUComputePipeline> {
    return this.device.createComputePipelineAsync({
      label: entryPoint,
      layout: this.device.createPipelineLayout({
        bindGroupLayouts: [group0, group1],
      }),
      compute: { module, entryPoint },
    });
  }

  private shapePipelines(code: string): Promise<ShapePipelines> {
    let made = this.shapes.get(code);
    if (!made) {
      made = (async (): Promise<ShapePipelines> => {
        const module = await this.module(
          "real-light shape",
          code + REAL_LIGHT_SHAPE_PASSES_WGSL,
        );
        const of = (
          entry: string,
          layout: GPUBindGroupLayout,
        ): Promise<GPUComputePipeline> =>
          this.pipeline(module, entry, this.shapeLayout, layout);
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

  private sharedPipelines(): Promise<SharedPipelines> {
    this.shared ??= (async (): Promise<SharedPipelines> => {
      const [making, light] = await Promise.all([
        this.module("real-light flood", REAL_LIGHT_FLOOD_WGSL),
        this.module("real-light light", REAL_LIGHT_PATHS_WGSL),
      ]);
      const [flood, pack, paths] = await Promise.all([
        this.pipeline(
          making,
          "realLightFlood",
          this.emptyLayout,
          this.floodLayout,
        ),
        this.pipeline(
          making,
          "realLightPack",
          this.emptyLayout,
          this.packLayout,
        ),
        this.pipeline(
          light,
          "realLightPaths",
          this.emptyLayout,
          this.viewLayout,
        ),
      ]);
      return { flood, pack, paths };
    })();
    return this.shared;
  }

  private ownLight(code: string): Promise<GPUComputePipeline> {
    let made = this.ownPaths.get(code);
    if (!made) {
      made = this.module("real-light own light", code).then((module) =>
        this.pipeline(
          module,
          "realLightPaths",
          this.shapeLayout,
          this.viewLayout,
        ),
      );
      this.ownPaths.set(code, made);
      made.catch(() => this.ownPaths.delete(code));
    }
    return made;
  }

  // --- resources ---------------------------------------------------------

  private buffer(name: string, size: number, usage = storage()): GPUBuffer {
    let b = this.buffers.get(name);
    if (!b || b.size < size) {
      b?.destroy();
      b = this.device.createBuffer({
        label: `real-light ${name}`,
        size,
        usage,
      });
      this.buffers.set(name, b);
    }
    return b;
  }

  private write(name: string, data: ArrayBuffer): GPUBuffer {
    const b = this.buffer(name, data.byteLength, uniform());
    this.device.queue.writeBuffer(b, 0, data);
    return b;
  }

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
    const make = (format: GPUTextureFormat, extra: number): GPUTexture =>
      this.device.createTexture({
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
      const encoder = this.device.createCommandEncoder();
      for (const part of ["distance", "color"] as const) {
        encoder.copyTextureToTexture(
          { texture: old[part] },
          { texture: next[part] },
          old.size,
        );
      }
      this.device.queue.submit([encoder.finish()]);
    }
    this.releaseAtlas();
    this.atlas = next;
    const { queue } = this.device;
    await gpuDone(queue, queue.onSubmittedWorkDone());
  }

  private shapeGroup(shape: RealLightShape, params: GPUBuffer): GPUBindGroup {
    return this.device.createBindGroup({
      layout: this.shapeLayout,
      entries: [
        { binding: 0, resource: { buffer: params } },
        { binding: 1, resource: { buffer: shape.maps } },
        { binding: 4, resource: { buffer: this.write("shade", shape.shade) } },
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

  private viewGroup(names: {
    frame: string;
    pixels: string;
    light: string;
    side: string;
  }): GPUBindGroup {
    const atlas = this.atlas;
    if (!atlas) throw new Error("Real light: a picture before its copy");
    const of = (name: string): GPUBindingResource => ({
      buffer: this.buffers.get(name)!,
    });
    return this.device.createBindGroup({
      layout: this.viewLayout,
      entries: [
        { binding: B.frame, resource: of(names.frame) },
        { binding: B.job, resource: of("job") },
        { binding: B.pixels, resource: of(names.pixels) },
        { binding: B.distance, resource: atlas.distance.createView() },
        { binding: B.color, resource: atlas.color.createView() },
        { binding: B.sampler, resource: this.sampler },
        { binding: B.tally, resource: of("tally") },
        { binding: B.light, resource: of(names.light) },
        { binding: B.side, resource: of(names.side) },
      ],
    });
  }

  // --- jobs --------------------------------------------------------------

  private setJob(job: {
    first: number;
    total?: number;
    across?: number;
    steps?: number;
    flags?: number;
    piece?: number;
  }): void {
    const total = job.total ?? 1;
    this.device.queue.writeBuffer(
      this.buffer("job", REAL_LIGHT_JOB_BYTES, uniform()),
      0,
      new Uint32Array([
        job.first,
        job.across ?? 1,
        job.steps ?? 0,
        job.flags ?? 0,
        realLightStride(total),
        total,
        job.piece ?? 0,
        0,
      ]),
    );
  }

  private submit(
    pipeline: GPUComputePipeline,
    group0: GPUBindGroup,
    group1: GPUBindGroup,
    x: number,
    y = 1,
    z = 1,
  ): void {
    const encoder = this.device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, group0);
    pass.setBindGroup(1, group1);
    pass.dispatchWorkgroups(x, y, z);
    pass.end();
    this.device.queue.submit([encoder.finish()]);
  }

  private note(kind: string, ms: number): void {
    const t = this.timings;
    if (ms > t.worstMs) {
      t.worstMs = ms;
      t.worstJob = kind;
    }
    const job = (t.jobs[kind] ??= { ms: 0, count: 0 });
    job.ms += ms;
    job.count++;
  }

  /** Wait for the oldest job and learn from it. */
  private async finishJob(): Promise<void> {
    const job = this.waiting.shift();
    if (!job) return;
    await gpuDone(this.device.queue, job.done);
    const now = performance.now();
    const ms = now - Math.max(job.start, this.freed);
    this.freed = now;
    this.longest = Math.max(this.longest, ms);
    if (job.full) {
      this.shortest = Math.min(this.shortest, ms);
      this.pacer.took(job.cost, job.count, ms);
    }
    this.note(job.kind, ms);
  }

  private async finishJobs(): Promise<void> {
    while (this.waiting.length > 0) await this.finishJob();
  }

  /** Work through `total` units in jobs the {@link JobPacer} sizes. One job
   * runs while the next is waiting, so the GPU is never idle in between.
   *
   * Returns false when told to stop, and otherwise possibly before the last
   * job is done. `cost` names the size to go by. */
  private async paced(
    kind: string,
    total: number,
    run: (first: number, count: number) => void,
    cost = kind,
  ): Promise<boolean> {
    // Another view or a finer level may cost much more than the last one.
    if (!this.settled.has(cost)) this.pacer.hold(cost, Math.ceil(total / 64));
    this.settled.add(cost);
    let first = 0;
    while (first < total) {
      if (!this.alive()) {
        await this.finishJobs();
        return false;
      }
      const size = Math.min(this.pacer.size(cost), MAX_WORKGROUPS);
      const count = Math.min(total - first, size);
      run(first, count);
      const start = performance.now();
      const done = this.device.queue.onSubmittedWorkDone();
      // A lost device fails every waiting job, and only the first is awaited.
      done.catch(() => undefined);
      const full = count === size || count === total;
      this.waiting.push({ kind, cost, count, full, start, done });
      if (this.waiting.length >= JOBS_AT_ONCE) await this.finishJob();
      first += count;
    }
    return this.alive();
  }

  private async readTally(): Promise<Uint32Array> {
    const size = TALLY.slots * 4;
    const staging = this.buffer(
      "tally staging",
      size,
      GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    );
    const encoder = this.device.createCommandEncoder();
    encoder.copyBufferToBuffer(this.buffers.get("tally")!, 0, staging, 0, size);
    this.device.queue.submit([encoder.finish()]);
    await gpuDone(this.device.queue, staging.mapAsync(GPUMapMode.READ));
    const out = new Uint32Array(staging.getMappedRange()).slice();
    staging.unmap();
    return out;
  }

  private resetTally(): void {
    const start = new Uint32Array(TALLY.slots);
    start.fill(0xffffffff, TALLY.floor, TALLY.box + 6);
    this.device.queue.writeBuffer(
      this.buffer("tally", TALLY.slots * 4),
      0,
      start,
    );
  }

  // --- the copy ----------------------------------------------------------

  private frameUniform(
    name: string,
    picture: Omit<
      RealLightPicture,
      "views" | "passesPerView" | "jitter" | "floor"
    >,
    copy: Copy,
    floor: RealLightPicture["floor"],
    pass: { index: number; jitter: readonly [number, number]; weight: number },
  ): void {
    const atlas = this.atlas;
    this.write(
      name,
      packRealLightFrame({
        invProjView: picture.invProjView,
        eye: picture.eye,
        levels: copy.levels,
        atlas: atlas?.size ?? [1, 1, 1],
        width: picture.width,
        height: picture.height,
        paths: picture.paths,
        imageOffset: picture.imageOffset,
        imageExtent: picture.imageExtent,
        jitter: pass.jitter,
        pass: pass.index,
        weight: pass.weight,
        rig: picture.rig,
        behind: picture.behind,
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
        radius: picture.radius,
      }),
    );
  }

  /** One level, after those already in the copy. */
  private async makeLevel(
    shape: RealLightShape,
    pipelines: Pipelines,
    grid: RealLightGrid,
    copy: Copy,
  ): Promise<RealLightPlacedLevel | null> {
    const { dim } = grid;
    const cells = dim[0] * dim[1] * dim[2];
    const z0 = copy.levels.reduce((z, l) => Math.max(z, l.z0 + l.dim[2]), 0);
    const level: RealLightPlacedLevel = { ...grid, z0 };
    const atlas = this.atlas!;
    this.buffer("cells", cells * 4);
    this.buffer("seeds a", cells * 4);
    const rowWords = realLightRowWords(dim[0]);
    // The free seed buffer also takes the packed distances.
    const other = Math.max(cells * 4, rowWords * 4 * dim[1] * dim[2]);
    this.buffer("seeds b", other);
    const parent = copy.levels.length - 1;
    this.write(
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
    this.frameUniform(
      "make frame",
      {
        width: 1,
        height: 1,
        imageOffset: [0, 0],
        imageExtent: [1, 1],
        invProjView: IDENTITY,
        eye: [0, 0, 0],
        pixelAngle: 0,
        rig: DARK,
        behind: REAL_LIGHT_BEHIND.sky,
        radius: 1,
        paths: 0,
      },
      copy,
      null,
      { index: 0, jitter: [0.5, 0.5], weight: 1 },
    );
    const group0 = this.shapeGroup(
      shape,
      this.write("copy params", shape.copyParams(grid.h)),
    );
    const of = (name: string): GPUBindingResource => ({
      buffer: this.buffers.get(name)!,
    });
    const makeGroup = this.makeGroup("seeds a");
    // A finer level's cells cost more than the last one's.
    this.settled.delete("bake");
    this.settled.delete("bake piece");
    const blocks = dim.map((d) => Math.ceil(d / REAL_LIGHT_BLOCK));
    const total = blocks[0] * blocks[1] * blocks[2];
    for (let piece = 0; piece < shape.pieces; piece++) {
      const baked = await this.paced(
        "bake",
        total,
        (first, n) => {
          this.report((piece + first / total) / shape.pieces);
          this.setJob({ first, total, piece });
          this.submit(pipelines.bake, group0, makeGroup, n);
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
      const group = this.device.createBindGroup({
        layout: this.floodLayout,
        entries: [
          { binding: B.job, resource: of("job") },
          { binding: B.make, resource: of("make") },
          { binding: B.seedsIn, resource: of(from) },
          { binding: B.seedsOut, resource: of(to) },
        ],
      });
      const flooded = await this.paced("flood", blocks[2], (first, n) => {
        this.setJob({ first, steps: step });
        this.submit(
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
    const packed = this.buffer(to, other);
    const packGroup = this.device.createBindGroup({
      layout: this.packLayout,
      entries: [
        { binding: B.job, resource: of("job") },
        { binding: B.make, resource: of("make") },
        { binding: B.cells, resource: of("cells") },
        { binding: B.seedsIn, resource: of(from) },
        { binding: B.packed, resource: { buffer: packed } },
        { binding: B.colorOut, resource: atlas.color.createView() },
      ],
    });
    const stored = await this.paced("pack", blocks[2], (first, n) => {
      this.setJob({ first });
      this.submit(
        pipelines.pack,
        this.emptyGroup,
        packGroup,
        Math.ceil(dim[0] / 2 / REAL_LIGHT_BLOCK),
        blocks[1],
        n,
      );
    });
    if (!stored) return null;
    const encoder = this.device.createCommandEncoder();
    encoder.copyBufferToTexture(
      { buffer: packed, bytesPerRow: rowWords * 4, rowsPerImage: dim[1] },
      { texture: atlas.distance, origin: [0, 0, z0] },
      dim,
    );
    this.device.queue.submit([encoder.finish()]);
    return level;
  }

  private makeGroup(seeds: string): GPUBindGroup {
    const atlas = this.atlas!;
    const of = (name: string): GPUBindingResource => ({
      buffer: this.buffers.get(name)!,
    });
    return this.device.createBindGroup({
      layout: this.makeLayout,
      entries: [
        { binding: B.frame, resource: of("make frame") },
        { binding: B.job, resource: of("job") },
        { binding: B.distance, resource: atlas.distance.createView() },
        { binding: B.sampler, resource: this.sampler },
        { binding: B.tally, resource: of("tally") },
        { binding: B.make, resource: of("make") },
        { binding: B.scan, resource: of("scan") },
        { binding: B.cells, resource: of("cells") },
        { binding: B.seedsOut, resource: of(seeds) },
      ],
    });
  }

  /** The copy of the whole shape. */
  private async makeWhole(
    shape: RealLightShape,
    pipelines: Pipelines,
  ): Promise<Copy | null> {
    const n = REAL_LIGHT_SCAN_CELLS;
    // What another shape's jobs took says nothing about this one's.
    for (const cost of [
      "scan",
      "bake piece",
      "bake",
      "march",
      "march on",
      "resolve",
    ])
      this.pacer.forget(cost);
    this.queries = 1;
    // Something to bind until there is a level.
    await this.makeRoom([{ dim: [1, 1, 1] }], false);
    this.resetTally();
    this.buffer("scan", n ** 3 * 4);
    this.buffer("cells", 4);
    this.buffer("seeds a", 4);
    this.buffer("job", REAL_LIGHT_JOB_BYTES, uniform());
    this.buffer("make frame", REAL_LIGHT_FRAME_BYTES, uniform());
    this.write(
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
      this.write("copy params", shape.copyParams((2 * shape.radius) / n)),
    );
    const group1 = this.makeGroup("seeds a");
    const total = n ** 3 / 64;
    for (let piece = 0; piece < shape.pieces; piece++) {
      const scanned = await this.paced("scan", total, (first, count) => {
        this.setJob({ first, total, piece });
        this.submit(pipelines.scan, group0, group1, count);
      });
      if (!scanned) return null;
    }
    const tally = await this.readTally();
    if (!this.alive()) return null;
    const region = new Float32Array(
      tally.slice(TALLY.region, TALLY.region + 4).buffer,
    );
    const h = (2 * region[3]) / n;
    const lo = [0, 1, 2].map((a) => region[a] - region[3]) as Vec3;
    const copy: Copy = {
      key: shape.key,
      scan: { lo, h },
      levels: [],
      floorY: null,
      floorKey: null,
      floorColor: [0, 0, 0],
    };
    const box = tally.subarray(TALLY.box, TALLY.box + 6);
    if (box[0] === 0xffffffff) return copy; // nothing there to see
    const grid = realLightGrid(
      [0, 1, 2].map((a) => lo[a] + box[a] * h) as Vec3,
      [0, 1, 2].map((a) => lo[a] + (n - box[3 + a]) * h) as Vec3,
      shape.cells,
    );
    await this.makeRoom([grid], false);
    const level = await this.makeLevel(shape, pipelines, grid, copy);
    if (!level) return null;
    copy.levels.push(level);
    return copy;
  }

  // --- the picture -------------------------------------------------------

  /** Trace one set of rays to the end, however many jobs that takes. */
  private async march(
    kind: string,
    tiles: number,
    across: number,
    submit: (count: number) => void,
  ): Promise<boolean> {
    let flags = REAL_LIGHT_JOB_FRESH;
    let steps = this.queries;
    for (let round = 0; round < this.searches; round++) {
      this.device.queue.writeBuffer(
        this.buffers.get("tally")!,
        TALLY.active * 4,
        new Uint32Array(1),
      );
      const cost = round === 0 ? "march" : "march on";
      const asked = steps;
      await this.finishJobs();
      this.longest = 0;
      this.shortest = Infinity;
      const going = await this.paced(
        kind,
        tiles,
        (first, count) => {
          this.setJob({ first, total: tiles, across, steps: asked, flags });
          submit(count);
        },
        cost,
      );
      if (!going) return false;
      await this.finishJobs();
      flags = 0;
      // More distances a job while twice or four times as many still fit, fewer
      // when single rays make the jobs long. Full jobs of few steps are quicker
      // than small ones of many, which leave the GPU half empty.
      const room = JOB_TARGET_MS / this.longest;
      const more = room >= 4 ? 4 : room >= 2 ? 2 : 1;
      const fit = this.shortest > JOB_LONG_MS ? room : more;
      steps = Math.min(this.searches, Math.max(1, Math.floor(asked * fit)));
      this.pacer.goOn(cost, asked, steps, "march on");
      this.settled.add("march on");
      if (round === 0) {
        this.queries = steps;
        this.pacer.goOn(cost, asked, steps);
      }
      if (asked >= this.searches) return true;
      const tally = await this.readTally();
      if (!this.alive()) return false;
      if (tally[TALLY.active] === 0) return true;
      this.report(1 - tally[TALLY.active] / (tiles * REAL_LIGHT_TILE ** 2));
    }
    return true;
  }

  /** Where the shape touches its floor, and the floor's mean color. */
  private async placeFloor(
    group0: GPUBindGroup,
    pipelines: ShapePipelines,
    picture: RealLightPicture,
    copy: Copy,
  ): Promise<boolean> {
    const { floor } = picture;
    if (!floor || copy.levels.length === 0) return true;
    const rays = REAL_LIGHT_FLOOR_RAYS ** 2;
    this.buffer("floor pixels", rays * 16);
    this.buffer("floor light", 16);
    this.buffer("floor side", 16);
    const across = REAL_LIGHT_FLOOR_RAYS / REAL_LIGHT_TILE;
    const names = {
      frame: "floor frame",
      pixels: "floor pixels",
      light: "floor light",
      side: "floor side",
    };
    const pass = { index: 0, jitter: [0.5, 0.5] as const, weight: 1 };
    if (copy.floorY === null) {
      this.resetTally();
      this.frameUniform("floor frame", picture, copy, null, pass);
      const group1 = this.viewGroup(names);
      if (
        !(await this.march("floor rays", across ** 2, across, (n) => {
          this.submit(pipelines.floorRays, group0, group1, n);
        }))
      )
        return false;
      const bits = (await this.readTally()).slice(TALLY.floor, TALLY.floor + 1);
      const level = copy.levels[0];
      copy.floorY =
        level.lo[1] +
        0.5 * level.h +
        (bits[0] === 0xffffffff
          ? REAL_LIGHT_MARGIN_CELLS * level.h
          : new Float32Array(bits.buffer)[0]);
    }
    if (copy.floorKey !== floor.key) {
      this.resetTally();
      this.device.queue.writeBuffer(
        this.buffers.get("tally")!,
        TALLY.floorColor * 4,
        new Uint32Array(4),
      );
      this.frameUniform("floor frame", picture, copy, floor, pass);
      this.setJob({ first: 0 });
      this.submit(pipelines.floorMean, group0, this.viewGroup(names), 64);
      const tally = await this.readTally();
      const count = Math.max(1, tally[TALLY.floorColor + 3]) * 4096;
      copy.floorColor = [0, 1, 2].map(
        (c) => tally[TALLY.floorColor + c] / count,
      ) as Vec3;
      copy.floorKey = floor.key;
    }
    return this.alive();
  }

  /** Finer copies for a close-up. Camera rays across the whole picture find
   * what is in view. While cells there are too coarse for the picture, the
   * middle of those places gets a finer copy, inside the last one. */
  private async refine(
    shape: RealLightShape,
    group0: GPUBindGroup,
    pipelines: Pipelines,
    picture: RealLightPicture,
    copy: Copy,
  ): Promise<boolean> {
    if (copy.levels.length === 0) return true;
    const [w, h] = picture.imageExtent;
    const columns = Math.min(PROBE_COLUMNS, w);
    const rows = Math.max(1, Math.min(h, Math.round((columns * h) / w)));
    const across = Math.ceil(columns / REAL_LIGHT_TILE);
    this.buffer("probe pixels", columns * rows * 16);
    this.buffer("floor light", 16);
    this.buffer("floor side", 16);
    const whole = copy.levels[0];
    const probe = { ...copy, levels: [whole] };
    this.frameUniform(
      "probe frame",
      {
        ...picture,
        width: columns,
        height: rows,
        imageOffset: [0, 0],
        imageExtent: [columns, rows],
      },
      probe,
      null,
      { index: 0, jitter: [0.5, 0.5], weight: 1 },
    );
    this.buffer("tally", TALLY.slots * 4);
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
        (n) => this.submit(pipelines.march, group0, group1, n),
      ))
    )
      return false;
    const raw = await this.read("probe pixels", columns * rows * 16);
    if (!this.alive()) return false;
    const seen = probeHits(raw, columns, rows, picture);
    const wanted = planLevels(whole, seen, picture.pixelAngle, shape.cells);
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
    if (!this.alive()) return false;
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

  private async read(name: string, bytes: number): Promise<ArrayBuffer> {
    const staging = this.buffer(
      `${name} staging`,
      bytes,
      GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    );
    const encoder = this.device.createCommandEncoder();
    encoder.copyBufferToBuffer(this.buffers.get(name)!, 0, staging, 0, bytes);
    this.device.queue.submit([encoder.finish()]);
    const mapped = staging.mapAsync(GPUMapMode.READ, 0, bytes);
    await gpuDone(this.device.queue, mapped);
    const out = staging.getMappedRange(0, bytes).slice(0);
    staging.unmap();
    return out;
  }

  private async readPicture(
    picture: RealLightPicture,
    views: number,
  ): Promise<RealLightFrame> {
    const rays = picture.width * picture.height;
    const [light, side] = await Promise.all([
      this.read("light", rays * 16),
      this.read("side", rays * 8),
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
    this.alive = options.alive;
    const t = this.timings;
    Object.assign(t, {
      copyMs: 0,
      viewMs: 0,
      lightMs: 0,
      passes: 0,
      levels: [],
      worstMs: 0,
      worstJob: "",
      jobs: {},
    } satisfies RealLightTimings);
    const pipelines = await this.prepare(
      shape.code,
      shape.leaps,
      picture.exact,
    );
    if (!this.alive()) return null;
    this.pacer = picture.exact ? new JobPacer(EXACT_JOB_MS) : this.usual;
    this.settled.clear();
    this.waiting.length = 0;
    this.searches = ALL_QUERIES * shape.pieces;
    const started = performance.now();
    // The steps of a picture: its copy, then a march and the light for each
    // camera position. A march is told by its rays, the light by its passes.
    const { views, passesPerView } = picture;
    const share = (1 - COPY_SHARE) / (2 * views);
    const step = (from: number, size: number): void => {
      this.report = (fraction) => options.onWork?.(from + size * fraction);
      this.report(0);
    };
    step(0, COPY_SHARE);
    this.buffer("tally", TALLY.slots * 4);
    this.buffer("job", REAL_LIGHT_JOB_BYTES, uniform());
    this.buffer("make", REAL_LIGHT_MAKE_BYTES, uniform());
    if (this.copy?.key !== shape.key) {
      this.copy = null;
      this.copy = await this.makeWhole(shape, pipelines);
      if (!this.copy) return null;
    }
    const copy = this.copy;
    const group0 = this.shapeGroup(shape, this.write("params", shape.params));
    if (!(await this.placeFloor(group0, pipelines, picture, copy))) return null;
    if (!(await this.refine(shape, group0, pipelines, picture, copy)))
      return null;
    t.copyMs = performance.now() - started;
    t.levels = copy.levels.map(({ h }) => h);

    const { width, height } = picture;
    const rays = width * height;
    this.buffer("pixels", rays * 16);
    this.buffer("light", rays * 16);
    this.buffer("side", rays * 8);
    this.buffer("frame", REAL_LIGHT_FRAME_BYTES, uniform());
    const across = Math.ceil(width / REAL_LIGHT_TILE);
    const tiles = across * Math.ceil(height / REAL_LIGHT_TILE);
    const group1 = this.viewGroup({
      frame: "frame",
      pixels: "pixels",
      light: "light",
      side: "side",
    });
    const passes = views * passesPerView;
    let shown = started;
    for (let view = 0; view < views; view++) {
      const jitter = picture.jitter(view);
      this.frameUniform("frame", picture, copy, picture.floor, {
        index: view,
        jitter,
        weight: 1 / views,
      });
      const viewStart = performance.now();
      step(COPY_SHARE + 2 * view * share, share);
      if (
        !(await this.march("view", tiles, across, (n) => {
          this.submit(pipelines.march, group0, group1, n);
        }))
      )
        return null;
      const seen = await this.paced("resolve", tiles, (first, n) => {
        this.setJob({ first, total: tiles, across });
        this.submit(pipelines.resolve, group0, group1, n);
      });
      if (!seen) return null;
      const lightStart = performance.now();
      t.viewMs += lightStart - viewStart;
      step(COPY_SHARE + (2 * view + 1) * share, share);
      for (let i = 0; i < passesPerView; i++) {
        const pass = view * passesPerView + i;
        this.frameUniform("frame", picture, copy, picture.floor, {
          index: pass,
          jitter,
          weight: 1 / passes,
        });
        const lit = await this.paced("light", tiles, (first, n) => {
          this.setJob({ first, total: tiles, across });
          if (pipelines.own) this.submit(pipelines.own, group0, group1, n);
          else this.submit(pipelines.paths, this.emptyGroup, group1, n);
        });
        if (!lit) return null;
        t.passes = pass + 1;
        this.report((i + 1) / passesPerView);
      }
      t.lightMs += performance.now() - lightStart;
      if (
        options.onPartial &&
        view + 1 < views &&
        t.passes * picture.paths >= PARTIAL_PATHS &&
        performance.now() - shown > PARTIAL_MS
      ) {
        await this.finishJobs();
        const frame = await this.readPicture(picture, view + 1);
        if (!this.alive()) return null;
        options.onPartial(frame);
        shown = performance.now();
      }
    }
    await this.finishJobs();
    const frame = await this.readPicture(picture, views);
    return this.alive() ? frame : null;
  }
}

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const DARK: RealLightRig = {
  sunDir: [0, 1, 0],
  sun: [0, 0, 0],
  sunCos: 1,
  zenith: [0, 0, 0],
  horizon: [0, 0, 0],
  nadir: [0, 0, 0],
  sky: false,
  lamps: [],
  bounces: 0,
};

function sameGrid(a: RealLightGrid, b: RealLightGrid): boolean {
  return (
    a.h === b.h &&
    a.lo.every((x, i) => x === b.lo[i]) &&
    a.dim.every((x, i) => x === b.dim[i])
  );
}

interface WaitingJob {
  kind: string;
  /** Whose size it went by and how many units it held. */
  cost: string;
  count: number;
  /** It held as much as its size, or all there was to do. */
  full: boolean;
  start: number;
  done: Promise<undefined>;
}

/** A place the camera sees, and how far away it is. */
interface Seen {
  at: Vec3;
  t: number;
}

const HIT = 3;

/** The probe's rays, unprojected here as the shader does it. */
function probeHits(
  raw: ArrayBuffer,
  columns: number,
  rows: number,
  picture: RealLightPicture,
): Seen[] {
  const f = new Float32Array(raw);
  const u = new Uint32Array(raw);
  const m = picture.invProjView;
  const point = (x: number, y: number, z: number): Vec3 => {
    const w = m[3] * x + m[7] * y + m[11] * z + m[15];
    return [0, 1, 2].map(
      (r) => (m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r]) / w,
    ) as Vec3;
  };
  const out: Seen[] = [];
  for (let i = 0; i < columns * rows; i++) {
    if ((u[i * 4 + 2] & 15) !== HIT) continue;
    const x = (((i % columns) + 0.5) / columns) * 2 - 1;
    const y = ((Math.floor(i / columns) + 0.5) / rows) * 2 - 1;
    const near = point(x, y, -1);
    const far = point(x, y, 1);
    const d = far.map((v, a) => v - near[a]);
    const len = Math.hypot(...d);
    const t = f[i * 4];
    out.push({
      at: picture.eye.map((e, a) => e + (d[a] / len) * t) as Vec3,
      t,
    });
  }
  return out;
}

const middle = (values: number[]): number =>
  [...values].sort((a, b) => a - b)[values.length >> 1];

/** Which finer copies a view needs, coarsest first. */
export function planLevels(
  whole: RealLightGrid,
  seen: readonly Seen[],
  pixelAngle: number,
  dim = REAL_LIGHT_CELLS,
): RealLightGrid[] {
  const out: RealLightGrid[] = [];
  let parent = whole;
  while (out.length < REAL_LIGHT_MAX_LEVELS - 1) {
    const holds = (at: Vec3): boolean =>
      at.every(
        (x, a) =>
          x >= parent.lo[a] + parent.h &&
          x <= parent.lo[a] + (parent.dim[a] - 1) * parent.h,
      );
    const pixels = (s: Seen): number => parent.h / (pixelAngle * s.t);
    const coarse = seen.filter((s) => holds(s.at) && pixels(s) > CELL_PIXELS);
    if (coarse.length * 10 < seen.length || coarse.length === 0) break;
    const ratio = Math.min(4, Math.max(2, middle(coarse.map(pixels)) / 4));
    const h = parent.h / ratio;
    const lo = [0, 1, 2].map((a) => {
      const room = parent.dim[a] * parent.h;
      const side = Math.min(dim * h, room - 2 * parent.h);
      const at = middle(coarse.map((s) => s.at[a])) - side / 2;
      const low = parent.lo[a] + parent.h;
      const high = parent.lo[a] + room - parent.h - side;
      return Math.min(Math.max(at, low), Math.max(low, high));
    }) as Vec3;
    const grid: RealLightGrid = {
      lo,
      h,
      dim: [0, 1, 2].map((a) =>
        Math.max(
          8,
          Math.floor(
            Math.min(dim, (parent.dim[a] * parent.h - 2 * parent.h) / h),
          ),
        ),
      ) as [number, number, number],
    };
    out.push(grid);
    parent = grid;
  }
  return out;
}

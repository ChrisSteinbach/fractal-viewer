/**
 * The rounded Glass renderer, one device and one in-flight job per session.
 * The shape, shadow and image have distinct lifetimes. In particular a
 * camera drag does not generate another cloud. See docs/rounded-glass.md.
 */
import { WARMUP_ITERATIONS, WORKGROUP_SIZE } from "../fractal/flame-gpu";
import {
  glassCloud,
  glassGrid,
  glassPalette,
  GLASS_SAMPLES,
} from "../fractal/glass";
import type {
  GlassBall,
  GlassGrid,
  GlassOrbit,
  GlassPose,
  GlassRamp,
  GlassSettings,
  GlassSystem,
} from "../fractal/glass";
import {
  glassCore,
  glassCoreZoom,
  glassFocusPoint,
  GLASS_FOCUS_START,
  type GlassCore,
} from "../fractal/glass-core";
import {
  GLASS_BLUR,
  GLASS_CLEAR,
  GLASS_FIELD,
  GLASS_NEAREST,
  GLASS_PARAM_WORD,
  GLASS_PLACE,
  GLASS_RESOLVE,
  GLASS_SHADOW,
  GLASS_TEXTURE,
  GLASS_TRACE,
  GLASS_TRACE_SEALED,
  glassPointKernel,
  glassTraceKernel,
  packGlassGenerator,
  packGlassParams,
} from "../fractal/glass-gpu";
import type { GlassFrame } from "../fractal/glass-gpu";
import {
  glassLatticeSide,
  glassNormalFootprint,
} from "../fractal/glass-formula";
import type { MeshSdfAtlas } from "../fractal/mesh-shapes";
import type { TraceBackgroundImage } from "../fractal/surface-background-layer";
import type { Vec3 } from "../fractal/types";
import type { GlassFormula } from "./glass-source";
import { webgpuAdapterStatus } from "./render-backend";
import { meshSdfTexture, surfaceComputeTileRows } from "./surface-compute";

export interface GlassQuality {
  size: number;
  points: number;
  light: number;
  coreSize?: number;
  corePoints?: number;
}

/** The approved recipe, and a size the software renderer can finish. */
export function glassQuality(
  fourD: boolean,
  software: boolean,
  rung = 0,
  preview = false,
): GlassQuality {
  const full = software ? 262144 : 8388608;
  const points = rung >= 3 ? full / 2 ** (rung - 2) : full;
  const size =
    rung >= 4 ? 72 : rung === 3 ? (software ? 80 : 112) : software ? 96 : 160;
  return {
    size,
    points: fourD ? 2 * points : points,
    light: rung >= 3 ? (software ? 96 : 240) : software ? 160 : 480,
    coreSize: software ? 160 : preview ? (rung >= 3 ? 256 : 384) : 576,
    corePoints: (fourD ? 2 : 1) * points * (software || preview ? 2 : 8),
  };
}

/** A point skin colored by Height, Radius or an orbit source instead of by
 * map. The labels index the source's 256-entry table. */
export interface GlassPointColor {
  source: GlassRamp | GlassOrbit;
  palette: Vec3[];
}

export interface GlassPicture {
  system: GlassSystem;
  formula?: GlassFormula;
  /** Point subjects only. Absent is By Transform. */
  pointColor?: GlassPointColor;
  ball: GlassBall;
  settings: GlassSettings;
  pose: GlassPose | null;
  frame: GlassFrame;
  quality: GlassQuality;
  preview?: boolean;
}

/** Only Sealed in a settled close-up depends on the camera. The descriptor
 * keys the grid itself so a pure orbit around the same focus can reuse it. */
export function glassShapeKey(
  p: GlassPicture,
  grid?: GlassGrid,
  core?: GlassCore,
): string {
  const { system, ball, pose, settings, quality } = p;
  const skin = grid ?? glassGrid(ball, pose, settings, quality.size);
  return JSON.stringify([
    p.formula?.key ?? system,
    p.formula ? null : (p.pointColor ?? null),
    pose,
    skin,
    p.formula ? null : quality.points,
    settings.look === "sealed",
    core,
    core && quality.corePoints,
  ]);
}

export interface GlassResult {
  pixels: Uint8ClampedArray<ArrayBuffer>;
  width: number;
  height: number;
  samples: number;
  rebuilt: boolean;
  buildMs: number;
  totalMs: number;
  focusedCore?: boolean;
}
export interface GlassRenderOptions {
  /** Go on from the samples that this very image already has, if it needs
   * more. A capture always starts fresh. */
  resume?: boolean;
  /** Samples a pixel of the finished image. */
  samples?: number;
  /** Shown the image on its way there, each time with four times the samples
   * and so with half the grain. */
  refined?: (image: GlassResult) => void;
  cancelled?: () => boolean;
  progress?: (done: number, total: number) => void;
}

/** The samples of the first image that {@link GlassRenderOptions.refined} is
 * shown: a preview has one, and a full window of eight is quickly there. */
const REFINED_FROM = 8;

type Binding = GPUBuffer | GPUTextureView | GPUSampler;
type Resources = Record<number, Binding>;
type Groups = [number, number?, number?];
type Pass = { pipeline: GPUComputePipeline; groups: GPUBindGroup[] };

/** No interleaving between a uniform write and the dispatch that reads it.
 * Validation errors are observed even on implementations where mapping a
 * staging buffer after a failed kernel succeeds and returns all zeroes. */
export class GlassDevice {
  private readonly cache = new Map<string, Promise<GPUComputePipeline>>();
  private readonly buffers = new Map<string, GPUBuffer>();
  private readonly textures = new Map<string, GPUTexture>();
  private readonly used = new Set<string>();
  private backdropTexture?: GPUTexture;
  private backdrop?: TraceBackgroundImage;
  private meshes?: { atlas: MeshSdfAtlas; texture: GPUTexture };
  private active = false;
  private closing = false;
  private gone = false;
  private fault: string | null = null;

  constructor(
    readonly device: GPUDevice,
    readonly software: boolean,
    readonly label?: string,
  ) {
    device.addEventListener("uncapturederror", (e) => {
      this.fault = e.error.message;
    });
    void device.lost.then((info) => {
      this.fault = info.message || "The WebGPU device was lost.";
    });
  }

  get maxPixels() {
    const l = this.device.limits;
    return Math.floor(
      Math.min(l.maxStorageBufferBindingSize, l.maxBufferSize) / 16,
    );
  }

  check(cancelled?: () => boolean) {
    if (this.closing || cancelled?.())
      throw new DOMException("Glass rendering stopped", "AbortError");
    if (this.fault) throw new Error(this.fault);
  }

  async job<T>(run: () => Promise<T>): Promise<T> {
    this.check();
    if (this.active) throw new Error("Overlapping Glass jobs");
    this.active = true;
    const d = this.device;
    d.pushErrorScope("out-of-memory");
    d.pushErrorScope("validation");
    let fault: GPUError | null;
    let result: T;
    try {
      try {
        result = await run();
      } finally {
        // Even a cancelled job can have outstanding writeBuffer or submit
        // calls. A lost device may reject the fence, but still must drain.
        const [validation, memory] = await Promise.all([
          d.popErrorScope(),
          d.popErrorScope(),
          d.queue.onSubmittedWorkDone().catch(() => undefined),
        ]);
        fault = validation ?? memory;
      }
      this.check();
      if (fault) throw new Error(fault.message);
      return result;
    } finally {
      this.active = false;
      if (this.closing) this.release();
    }
  }

  private release() {
    if (this.gone) return;
    this.gone = true;
    this.device.destroy();
  }
  destroy() {
    this.closing = true;
    if (!this.active) this.release();
  }

  buffer(
    name: string,
    size: number,
    usage = GPUBufferUsage.STORAGE |
      GPUBufferUsage.COPY_DST |
      GPUBufferUsage.COPY_SRC,
  ) {
    this.used.add(name);
    let b = this.buffers.get(name);
    if (!b || b.size < size || b.usage !== usage) {
      b?.destroy();
      b = this.device.createBuffer({
        label: "Glass " + name,
        size: Math.max(4, size),
        usage,
      });
      this.buffers.set(name, b);
    }
    return b;
  }
  upload(name: string, data: ArrayBuffer | Float32Array, uniform = false) {
    const b = this.buffer(
      name,
      data.byteLength,
      (uniform ? GPUBufferUsage.UNIFORM : GPUBufferUsage.STORAGE) |
        GPUBufferUsage.COPY_DST,
    );
    if (data.byteLength > 0)
      this.device.queue.writeBuffer(b, 0, data as GPUAllowSharedBufferSource);
    return b;
  }
  texture(name: string, size: number, volume = false) {
    this.used.add(name);
    let t = this.textures.get(name);
    if (!t || t.width !== size) {
      t?.destroy();
      t = this.device.createTexture({
        label: "Glass " + name,
        size: [size, size, volume ? size : 1],
        dimension: volume ? "3d" : "2d",
        format: "rgba16float",
        usage:
          GPUTextureUsage.TEXTURE_BINDING |
          GPUTextureUsage.STORAGE_BINDING |
          GPUTextureUsage.COPY_SRC,
      });
      this.textures.set(name, t);
    }
    return t.createView();
  }

  backdropView(image?: TraceBackgroundImage): GPUTextureView {
    const width = image?.width ?? 1;
    const height = image?.height ?? 1;
    if (
      this.backdropTexture?.width !== width ||
      this.backdropTexture.height !== height
    ) {
      this.backdropTexture?.destroy();
      this.backdropTexture = this.device.createTexture({
        label: "Glass backdrop",
        size: [width, height],
        format: "rgba8unorm",
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
      });
    }
    if (image && image !== this.backdrop) {
      this.device.queue.writeTexture(
        { texture: this.backdropTexture },
        image.rgba as GPUAllowSharedBufferSource,
        { bytesPerRow: width * 4 },
        [width, height],
      );
    }
    this.backdrop = image;
    return this.backdropTexture.createView();
  }

  /** An atlas never changes, so its texture serves until another is asked
   * for. */
  meshView(atlas: MeshSdfAtlas): GPUTextureView {
    if (this.meshes?.atlas !== atlas) {
      this.meshes?.texture.destroy();
      this.meshes = { atlas, texture: meshSdfTexture(this.device, atlas) };
    }
    return this.meshes.texture.createView();
  }

  beginFrame() {
    this.used.clear();
  }
  /** Drop what this frame did not name, such as an earlier scene's emitter
   * table. Only for a frame that rebuilt the skin: others name less. */
  prune() {
    for (const pool of [this.textures, this.buffers]) {
      for (const [name, b] of pool)
        if (!this.used.has(name)) {
          b.destroy();
          pool.delete(name);
        }
    }
  }

  pipeline(
    name: string,
    code: () => string,
    constants: Record<string, number> = {},
    entryPoint = "main",
  ) {
    let pipeline = this.cache.get(name);
    if (!pipeline) {
      const module = this.device.createShaderModule({
        label: "Glass " + name,
        code: code(),
      });
      pipeline = this.device.createComputePipelineAsync({
        label: "Glass " + name,
        layout: "auto",
        compute: { module, entryPoint, constants },
      });
      this.cache.set(name, pipeline);
    }
    return pipeline;
  }
  bind(pipeline: GPUComputePipeline, ...resources: Resources[]): Pass {
    const groups = resources.map((set, index) =>
      this.device.createBindGroup({
        layout: pipeline.getBindGroupLayout(index),
        entries: Object.entries(set).map(([key, b]) => ({
          binding: Number(key),
          resource: "mapAsync" in b ? { buffer: b } : b,
        })),
      }),
    );
    return { pipeline, groups };
  }
  dispatch(pass: Pass, groups: Groups) {
    const e = this.device.createCommandEncoder();
    const c = e.beginComputePass();
    c.setPipeline(pass.pipeline);
    pass.groups.forEach((g, i) => c.setBindGroup(i, g));
    c.dispatchWorkgroups(...groups);
    c.end();
    this.device.queue.submit([e.finish()]);
  }
  clear(buffer: GPUBuffer) {
    const encoder = this.device.createCommandEncoder();
    encoder.clearBuffer(buffer);
    this.device.queue.submit([encoder.finish()]);
  }
  async read(buffer: GPUBuffer, bytes: number) {
    const staging = this.buffer(
      "readback",
      bytes,
      GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    );
    const e = this.device.createCommandEncoder();
    e.copyBufferToBuffer(buffer, 0, staging, 0, bytes);
    this.device.queue.submit([e.finish()]);
    await staging.mapAsync(GPUMapMode.READ, 0, bytes);
    try {
      return staging.getMappedRange(0, bytes).slice(0);
    } finally {
      staging.unmap();
    }
  }

  /** Bench readback of a packed RGBA16F volume without row padding. */
  async readVolume(name: string, size: number): Promise<ArrayBuffer> {
    const texture = this.textures.get(name);
    if (
      !texture ||
      texture.width !== size ||
      texture.depthOrArrayLayers !== size
    )
      throw new Error("Missing Glass volume " + name);
    const row = size * 8;
    const bytesPerRow = Math.ceil(row / 256) * 256;
    const bytes = size * size * bytesPerRow;
    const packed = this.buffer("volume readback", bytes);
    const encoder = this.device.createCommandEncoder();
    encoder.copyTextureToBuffer(
      { texture },
      { buffer: packed, bytesPerRow, rowsPerImage: size },
      [size, size, size],
    );
    this.device.queue.submit([encoder.finish()]);
    const data = await this.read(packed, bytes);
    if (row === bytesPerRow) return data;
    const source = new Uint8Array(data);
    const contiguous = new Uint8Array(size * size * row);
    for (let i = 0; i < size * size; i++)
      contiguous.set(
        source.subarray(i * bytesPerRow, i * bytesPerRow + row),
        i * row,
      );
    return contiguous.buffer;
  }
}

export function glassGridGroups(size: number): Groups {
  return [Math.ceil(size / 8), Math.ceil(size / 8), Math.ceil(size / 4)];
}
export function glassColorBuffer(palette: Vec3[]) {
  const f = new Float32Array(4 * palette.length);
  palette.forEach((c, i) => f.set(c, i * 4));
  return f;
}

/** A slice group covers 512 sites. An escape group covers 256 columns
 * of at most 26 sites each (10 cells × at most 1.25 pitches per cell,
 * divided by a normal component of at least 0.5, plus the endpoint).
 * Bound a hardware lattice submission to 212,992 queries. Software
 * keeps the same 32,768 ceiling as a direct slice. */
export async function fillGlassFormula(
  gpu: GlassDevice,
  formula: GlassFormula,
  uniform: GPUBuffer,
  cells: GPUBuffer,
  bindings: Resources,
  size: number,
  cancelled?: () => boolean,
  skip = true,
): Promise<void> {
  const kernel = await gpu.pipeline(
    "formula fill:" + formula.program,
    formula.fill,
  );
  const pass = gpu.bind(kernel, { 0: uniform, 1: cells }, bindings);
  const lattice = formula.family === "escape4";
  if (lattice) {
    const clear = await gpu.pipeline("clear", () => GLASS_CLEAR);
    gpu.dispatch(
      gpu.bind(clear, { 0: uniform, 1: cells }),
      glassGridGroups(size),
    );
  }
  const side = lattice && skip ? glassLatticeSide(size) : Math.ceil(size / 8);
  const blocks = side ** 3 * (lattice ? 2 : 1);
  const perSubmit = lattice ? (gpu.software ? 4 : 32) : 64;
  const q = gpu.device.queue;
  for (let first = 0; first < blocks; first += perSubmit) {
    q.writeBuffer(
      uniform,
      4 * GLASS_PARAM_WORD.dispatchOffset,
      new Uint32Array([first, lattice ? side : Number(!skip)]),
    );
    gpu.dispatch(pass, [Math.min(perSubmit, blocks - first)]);
    if ((first / perSubmit + 1) % 8 === 0) {
      await q.onSubmittedWorkDone();
      gpu.check(cancelled);
    }
  }
}

/** What a formula's skin reads, and what its inclusion reads. */
export function glassFormulaBindings(
  gpu: GlassDevice,
  formula: GlassFormula,
  pose: GlassPose | null,
): { skin: Resources; inclusion: Resources } {
  const inclusion: Resources = {
    0: gpu.upload("formula params", formula.params(pose), true),
  };
  if (formula.maps) inclusion[1] = gpu.upload("formula tables", formula.maps);
  const { meshes } = formula;
  if (!meshes) return { skin: inclusion, inclusion };
  const skin = { ...inclusion, 11: gpu.meshView(meshes.atlas) };
  return { skin, inclusion: meshes.geometry ? skin : inclusion };
}

const SUBMISSION_MS = 50;
/** The most pixels in one submission, whatever the pace says: a view of
 * empty sky tells nothing about the glass that comes into it next. It just
 * holds a full-HD frame, which a card thirty times slower than the desktop
 * one of docs/rounded-glass.md traces in under a second. */
const SUBMISSION_PIXELS = 2 ** 21;
// A native core may query a long formula at every step inside the coat.
const FORMULA_SUBMISSION_PIXELS = 16384;
/** Work queued ahead of a cancellation check. */
const QUEUE_MS = 100;

/** Rows of a pass to submit at once, whole workgroups of eight. Without a
 * measured pace (pixels a millisecond) they are few enough for any card. */
export function glassStripRows(
  width: number,
  pace: number,
  software: boolean,
  cap = SUBMISSION_PIXELS,
): number {
  const pixels = Math.min(
    pace ? pace * SUBMISSION_MS : glassFirstStrip(software),
    cap,
  );
  return Math.max(8, Math.floor(pixels / width / 8) * 8);
}
function glassFirstStrip(software: boolean): number {
  return software ? 4096 : 262144;
}

export class GlassCompute {
  /** Pixels a millisecond over the last measured stretch of tracing. Small
   * strips cost a fast card twice the time, large ones would hang a slow
   * card, so the size follows from what this card just did. */
  private pace = 0;
  private queued = 0;
  private queuedSince = 0;
  private shapeKey = "";
  private shadowKey = "";
  private imageKey = "";
  private accumulated = 0;
  private readonly sampler: GPUSampler;
  private generator?: {
    key: string;
    packed: ReturnType<typeof packGlassGenerator>;
  };
  private focusCloud?: {
    system: GlassSystem;
    cloud: ReturnType<typeof glassCloud>;
  };
  constructor(readonly gpu: GlassDevice) {
    this.sampler = gpu.device.createSampler({
      magFilter: "linear",
      minFilter: "linear",
    });
  }

  static async create() {
    const adapter = await navigator.gpu?.requestAdapter({
      powerPreference: "high-performance",
    });
    if (!adapter) throw new Error("Glass needs a WebGPU adapter.");
    const status = webgpuAdapterStatus(
      adapter.info ?? {},
      (adapter as { isFallbackAdapter?: boolean }).isFallbackAdapter,
    );
    const device = await adapter.requestDevice();
    return new GlassCompute(
      new GlassDevice(device, status.software, status.label),
    );
  }

  destroy() {
    this.gpu.destroy();
  }

  private pictureCore(p: GlassPicture, grid: GlassGrid): GlassCore | undefined {
    if (p.formula || p.settings.look !== "sealed") return undefined;
    const { camera } = p.frame;
    let target = camera.target ?? grid.center;
    const zoom = glassCoreZoom(grid.extent, target, camera);
    if (!p.preview && zoom > GLASS_FOCUS_START) {
      if (this.focusCloud?.system !== p.system) {
        this.focusCloud = {
          system: p.system,
          cloud: glassCloud(p.system, 65536),
        };
      }
      target = glassFocusPoint(
        grid,
        this.focusCloud.cloud,
        p.pose,
        camera,
        zoom,
      );
    }
    return glassCore(grid, p.quality.coreSize ?? 160, target, zoom, p.preview);
  }

  private async points(
    p: GlassPicture,
    system: GlassSystem,
    uniform: GPUBuffer,
    cells: GPUBuffer,
    options: GlassRenderOptions,
    inclusion?: { cells: GPUBuffer; focused: boolean },
  ) {
    const gpu = this.gpu,
      q = gpu.device.queue;
    const chains = gpu.software ? 1024 : 32768;
    const key = JSON.stringify(system);
    if (this.generator?.key !== key)
      this.generator = { key, packed: packGlassGenerator(system, chains) };
    const { packed } = this.generator;
    const name =
      "orbit:" +
      [system.fourD, packed.multiPartEmitters, !!inclusion].join("/");
    const pipeline = await gpu.pipeline(
      name,
      () => glassPointKernel(system.fourD, !!inclusion),
      { MULTI_PART_EMITTERS: Number(packed.multiPartEmitters) },
      "accumulate",
    );
    const slots = gpu.upload("slots", packed.slots);
    const color = p.formula ? undefined : p.pointColor?.source;
    const orbit = color && "steps" in color ? color : null;
    const params = gpu.upload("orbit", packed.params(p.pose, 0), true);
    const bindings: Resources = {
      0: params,
      1: slots,
      3: gpu.upload("chains", packed.chains),
      6: packed.chaosRows ? gpu.upload("chi", packed.chaosRows) : slots,
      7: packed.gearTable ? gpu.upload("gear", packed.gearTable) : slots,
      8: uniform,
      9: cells,
      11: gpu.upload("trap", new Float32Array(orbit?.values ?? [0])),
    };
    if (inclusion) bindings[10] = inclusion.cells;
    const pass = gpu.bind(pipeline, bindings);
    const skin = Math.ceil(p.quality.points / chains);
    const points = p.quality.corePoints ?? p.quality.points;
    const boost =
      inclusion?.focused && !gpu.software ? (system.fourD ? 2 : 4) : 1;
    const total = inclusion
      ? Math.max(skin, Math.ceil((points * boost) / chains))
      : skin;
    let batch = 0;
    for (let i = 0; i < total;) {
      // An orbit source's window lives in each invocation's private memory,
      // so a later skin batch refills it before plotting. Core-only batches
      // carry no colors.
      const warm = i
        ? orbit && i < skin
          ? orbit.steps
          : 0
        : WARMUP_ITERATIONS;
      const end = i < skin ? skin : total;
      const n = Math.min(gpu.software || inclusion ? 64 : 128, end - i);
      q.writeBuffer(
        uniform,
        4 * GLASS_PARAM_WORD.warm,
        new Uint32Array([warm]),
      );
      if (inclusion) {
        q.writeBuffer(
          uniform,
          4 * GLASS_PARAM_WORD.plotSkin,
          new Uint32Array([Number(i < skin)]),
        );
      }
      q.writeBuffer(params, 0, packed.params(p.pose, n + warm));
      gpu.dispatch(pass, [chains / WORKGROUP_SIZE]);
      i += n;
      if (++batch % (gpu.software ? 1 : 8) === 0) {
        await q.onSubmittedWorkDone();
        gpu.check(options.cancelled);
      }
    }
  }

  private async field(
    p: GlassPicture,
    grid: GlassGrid,
    uniform: GPUBuffer,
    volume: GPUTextureView,
    options: GlassRenderOptions,
    raw: GPUTextureView | undefined,
    formulaBindings: Resources | undefined,
    inclusion?: { cells: GPUBuffer; focused: boolean },
  ) {
    const gpu = this.gpu;
    const n = grid.size;
    const xyz = glassGridGroups(n);
    const a = gpu.buffer("grid A", n ** 3 * 8),
      b = gpu.buffer("grid B", n ** 3 * 8);
    const palette = gpu.upload(
      "palette",
      glassColorBuffer(
        p.formula?.palette ?? p.pointColor?.palette ?? glassPalette(p.system),
      ),
    );
    if (p.formula && formulaBindings) {
      await fillGlassFormula(
        gpu,
        p.formula,
        uniform,
        a,
        formulaBindings,
        n,
        options.cancelled,
      );
    } else {
      const clear = await gpu.pipeline("clear", () => GLASS_CLEAR);
      gpu.dispatch(gpu.bind(clear, { 0: uniform, 1: a }), xyz);
      if (inclusion) gpu.clear(inclusion.cells);
      await this.points(p, p.system, uniform, a, options, inclusion);
    }
    const pipeline = async (
      name: string,
      code: string,
      bindings: Resources,
      axis?: number,
    ) => {
      const pl = await gpu.pipeline(
        name,
        () => code,
        axis === undefined ? {} : { AX: axis },
      );
      gpu.dispatch(gpu.bind(pl, { 0: uniform, ...bindings }), xyz);
    };
    for (let k = 0; k < 3; k++)
      await pipeline(
        "nearest" + k,
        GLASS_NEAREST,
        { 1: k % 2 ? b : a, 2: k % 2 ? a : b },
        k,
      );
    await pipeline("field", GLASS_FIELD, { 1: b, 2: a, 3: palette });
    if (raw) await pipeline("volume", GLASS_TEXTURE, { 1: a, 2: raw });
    for (let k = 0; k < 3; k++)
      await pipeline(
        "blur" + k,
        GLASS_BLUR,
        { 1: k % 2 ? b : a, 2: k % 2 ? a : b },
        k,
      );
    await pipeline("volume", GLASS_TEXTURE, { 1: b, 2: volume });
  }

  /** One pass over an image, in strips that are each their own submission.
   * The floor light is cheaper a pixel than the picture, so it neither uses
   * nor sets the pace. */
  private async raster(
    pass: Pass,
    uniform: GPUBuffer,
    width: number,
    height: number,
    options: GlassRenderOptions,
    picture = true,
    cap?: number,
  ) {
    const gpu = this.gpu;
    const start = Math.min(
      glassFirstStrip(gpu.software),
      cap ?? SUBMISSION_PIXELS,
    );
    const columns = cap ? Math.min(width, Math.floor(cap / 64) * 8) : width;
    for (let y = 0; y < height;) {
      const pace = picture ? this.pace : 0;
      const rows = Math.min(
        height - y,
        glassStripRows(
          cap ? Math.ceil(columns / 8) * 8 : columns,
          pace,
          gpu.software,
          cap,
        ),
      );
      for (let x = 0; x < width; x += columns) {
        const span = Math.min(columns, width - x);
        gpu.device.queue.writeBuffer(
          uniform,
          4 * GLASS_PARAM_WORD.dispatchOffset,
          new Uint32Array([x, y]),
        );
        if (!this.queued) this.queuedSince = performance.now();
        gpu.dispatch(pass, [Math.ceil(span / 8), Math.ceil(rows / 8)]);
        this.queued += rows * span;
        if (this.queued >= (pace ? pace * QUEUE_MS : start)) {
          await gpu.device.queue.onSubmittedWorkDone();
          if (picture) this.measure();
          this.queued = 0;
          gpu.check(options.cancelled);
        }
      }
      y += rows;
    }
  }

  /** Call once the queue is empty. A short stretch is mostly the round trip
   * to the card, so it may raise the pace but not lower it. */
  private measure() {
    const elapsed = performance.now() - this.queuedSince;
    const pace = this.queued / Math.max(1, elapsed);
    if (elapsed > 20 || pace > this.pace) this.pace = pace;
    this.queued = 0;
  }

  /** Everything up to the first sample: the skin, the floor's light and the
   * tracer, each made anew only when the last picture had another. */
  private async prepare(p: GlassPicture, options: GlassRenderOptions) {
    const start = performance.now();
    const gpu = this.gpu;
    const { frame, ball, pose, settings, quality } = p;
    const { width, height } = frame.tile ?? frame;
    const count = width * height;
    if (count < 1 || count > gpu.maxPixels)
      throw new RangeError("Glass raster exceeds WebGPU storage limits");
    const grid = glassGrid(ball, pose, settings, quality.size);
    const core = this.pictureCore(p, grid);
    const formulaCore = settings.look === "sealed" ? p.formula : undefined;
    const shape = glassShapeKey(p, grid, core);
    const rebuild = shape !== this.shapeKey;
    const shadow = JSON.stringify([
      shape,
      quality.light,
      frame.room.center,
      frame.room.radius,
      frame.room.pattern >= 0,
      frame.room.light?.direction,
      frame.tint,
    ]);
    const { backgroundImage, ...frameSettings } = frame;
    const image = JSON.stringify([
      shadow,
      frameSettings,
      backgroundImage?.revision,
    ]);
    const held = this.imageKey === image ? this.accumulated : 0;
    this.imageKey = "";
    gpu.beginFrame();
    const uniform = gpu.upload(
      "params",
      packGlassParams(
        grid,
        frame,
        quality.light,
        core,
        p.formula ? null : p.pointColor?.source,
      ),
      true,
    );
    const volume = gpu.texture("volume", grid.size, true);
    const inclusion = core
      ? {
          cells: gpu.buffer("core", core.words * 4),
          focused: core.globalSize > 0,
        }
      : undefined;
    const raw =
      core || formulaCore ? gpu.texture("raw", grid.size, true) : undefined;
    const formulaBindings =
      p.formula && (rebuild || formulaCore)
        ? glassFormulaBindings(gpu, p.formula, pose)
        : undefined;
    const light = gpu.texture("shadow", quality.light);
    const acc = gpu.buffer("accumulate", count * 16);
    if (rebuild) {
      this.shapeKey = "";
      this.shadowKey = "";
      await this.field(
        p,
        grid,
        uniform,
        volume,
        options,
        raw,
        formulaBindings?.skin,
        inclusion,
      );
      this.shapeKey = shape;
    }
    const common = { 0: uniform, 1: volume, 2: this.sampler };
    if (shadow !== this.shadowKey && frame.room.pattern >= 0) {
      this.shadowKey = "";
      const pl = await gpu.pipeline("shadow", () => GLASS_SHADOW);
      await this.raster(
        gpu.bind(pl, { ...common, 3: light }),
        uniform,
        quality.light,
        quality.light,
        options,
        false,
      );
    }
    this.shadowKey = shadow;
    if (rebuild) await gpu.device.queue.onSubmittedWorkDone();
    this.queued = 0;
    const buildMs = performance.now() - start;
    gpu.check(options.cancelled);
    const traceBindings: Resources = {
      ...common,
      3: light,
      4: acc,
      5: gpu.backdropView(backgroundImage),
    };
    if (raw) traceBindings[6] = raw;
    if (inclusion) traceBindings[7] = inclusion.cells;
    const secondaryFootprint = glassNormalFootprint(
      p.formula?.family,
      settings.look,
    );
    const traceKey = formulaCore
      ? "trace formula:" + formulaCore.program
      : core
        ? "trace sealed"
        : "trace:" + String(secondaryFootprint);
    const trace = gpu.bind(
      await gpu.pipeline(traceKey, () => {
        if (core) return GLASS_TRACE_SEALED;
        if (formulaCore || secondaryFootprint)
          return glassTraceKernel(formulaCore?.core(), secondaryFootprint);
        return GLASS_TRACE;
      }),
      traceBindings,
      ...(formulaCore && formulaBindings ? [formulaBindings.inclusion] : []),
    );
    return {
      start,
      width,
      height,
      image,
      held,
      uniform,
      acc,
      trace,
      rebuilt: rebuild,
      buildMs,
      focusedCore: core && core.globalSize > 0,
      cap: formulaCore ? FORMULA_SUBMISSION_PIXELS : undefined,
    };
  }

  private async renderTile(
    p: GlassPicture,
    options: GlassRenderOptions,
  ): Promise<GlassResult> {
    const gpu = this.gpu;
    const ready = await this.prepare(p, options);
    const { width, height, uniform, acc, rebuilt, buildMs, focusedCore } =
      ready;
    const samples = options.samples ?? GLASS_SAMPLES;
    const output = gpu.buffer("output", width * height * 4);
    const resolve = gpu.bind(
      await gpu.pipeline("resolve", () => GLASS_RESOLVE),
      { 0: uniform, 1: acc, 2: output },
    );
    const result = async (samples: number): Promise<GlassResult> => {
      gpu.dispatch(resolve, [Math.ceil(width / 8), Math.ceil(height / 8)]);
      const bytes = await gpu.read(output, width * height * 4);
      if (this.queued) this.measure();
      return {
        pixels: new Uint8ClampedArray(bytes),
        width,
        height,
        samples,
        rebuilt,
        buildMs,
        totalMs: performance.now() - ready.start,
        focusedCore,
      };
    };
    const first = options.resume && ready.held < samples ? ready.held : 0;
    let shown = REFINED_FROM;
    while (shown <= first) shown *= 4;
    for (let i = first; i < samples; i++) {
      gpu.check(options.cancelled);
      gpu.device.queue.writeBuffer(
        uniform,
        4 * GLASS_PARAM_WORD.frame,
        new Uint32Array([i]),
      );
      await this.raster(
        ready.trace,
        uniform,
        width,
        height,
        options,
        true,
        ready.cap,
      );
      options.progress?.(i + 1, samples);
      if (options.refined && i + 1 === shown && shown < samples) {
        options.refined(await result(shown));
        shown *= 4;
      }
    }
    gpu.check(options.cancelled);
    const finished = await result(samples);
    if (rebuilt) gpu.prune();
    this.imageKey = ready.image;
    this.accumulated = samples;
    return finished;
  }

  /** The place that one pixel of the picture shows, across and down from its
   * top left corner. Null for the sky. */
  async placeAt(
    picture: GlassPicture,
    [x, y]: readonly [number, number],
  ): Promise<Vec3 | null> {
    const tile = { x, y, width: 1, height: 1 };
    return this.job(async () => {
      const { uniform, acc, trace } = await this.prepare(
        { ...picture, frame: { ...picture.frame, tile } },
        {},
      );
      this.gpu.device.queue.writeBuffer(
        uniform,
        4 * GLASS_PARAM_WORD.dispatchOffset,
        new Uint32Array([0, 0]),
      );
      this.gpu.device.queue.writeBuffer(
        uniform,
        4 * GLASS_PARAM_WORD.frame,
        new Uint32Array([GLASS_PLACE]),
      );
      this.gpu.dispatch(trace, [1, 1]);
      const [px, py, pz, met] = new Float32Array(await this.gpu.read(acc, 16));
      return met > 0 ? [px, py, pz] : null;
    });
  }

  render(
    picture: GlassPicture,
    options: GlassRenderOptions = {},
  ): Promise<GlassResult> {
    return this.job(() => this.renderTile(picture, options), options.cancelled);
  }

  private async job<T>(
    run: () => Promise<T>,
    cancelled?: () => boolean,
  ): Promise<T> {
    try {
      return await this.gpu.job(run);
    } catch (error) {
      this.imageKey = "";
      // The stage invalidates its own key before writing. A stopped
      // picture keeps any skin and shadow it finished before cancellation.
      if (!cancelled?.()) {
        this.shapeKey = "";
        this.shadowKey = "";
      }
      throw error;
    }
  }

  /** Freeze the input before calling. Full-image NDC, backdrop and noise
   * coordinates are invariant under splitting, including the last band. */
  async capture(
    picture: GlassPicture,
    write: (band: GlassResult, y: number) => void,
    options: GlassRenderOptions = {},
    maxPixels = this.gpu.maxPixels,
  ): Promise<void> {
    const { width, height } = picture.frame;
    const rows = surfaceComputeTileRows(
      width,
      height,
      Math.min(maxPixels, this.gpu.maxPixels),
    );
    const total = options.samples ?? GLASS_SAMPLES;
    for (let y = 0; y < height; y += rows) {
      const tile = { x: 0, y, width, height: Math.min(height - y, rows) };
      const band = await this.render(
        { ...picture, frame: { ...picture.frame, tile } },
        {
          ...options,
          resume: false,
          refined: undefined,
          progress: (done) =>
            options.progress?.(y * total + tile.height * done, height * total),
        },
      );
      this.gpu.check(options.cancelled);
      write(band, y);
      options.progress?.((y + tile.height) * total, height * total);
    }
  }
}

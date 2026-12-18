/**
 * The rounded Glass renderer, one device and one in-flight job per session.
 * The shape, shadow and image have distinct lifetimes. In particular a
 * camera drag does not generate another cloud. See docs/rounded-glass.md.
 */
import { WARMUP_ITERATIONS, WORKGROUP_SIZE } from "../fractal/flame-gpu";
import { glassGrid, glassPalette, GLASS_SAMPLES } from "../fractal/glass";
import type {
  GlassBall,
  GlassGrid,
  GlassPose,
  GlassSettings,
  GlassSystem,
} from "../fractal/glass";
import {
  GLASS_BLUR,
  GLASS_CLEAR,
  GLASS_FIELD,
  GLASS_NEAREST,
  GLASS_PARAM_WORD,
  GLASS_RESOLVE,
  GLASS_SHADOW,
  GLASS_TEXTURE,
  GLASS_TRACE,
  glassPointKernel,
  packGlassGenerator,
  packGlassParams,
} from "../fractal/glass-gpu";
import type { GlassFrame } from "../fractal/glass-gpu";
import type { TraceBackgroundImage } from "../fractal/surface-background-layer";
import type { Vec3 } from "../fractal/types";
import { webgpuAdapterStatus } from "./render-backend";
import { surfaceComputeTileRows } from "./surface-compute";

export interface GlassQuality {
  size: number;
  points: number;
  light: number;
}

/** The approved recipe, and a size the software renderer can finish. */
export function glassQuality(
  fourD: boolean,
  software: boolean,
  rung = 0,
): GlassQuality {
  const full = software ? 262144 : 8388608;
  const points = rung >= 3 ? full / 2 ** (rung - 2) : full;
  const size =
    rung >= 4 ? 72 : rung === 3 ? (software ? 80 : 112) : software ? 96 : 160;
  return {
    size,
    points: fourD ? 2 * points : points,
    light: rung >= 3 ? (software ? 96 : 240) : software ? 160 : 480,
  };
}

export interface GlassPicture {
  system: GlassSystem;
  ball: GlassBall;
  settings: GlassSettings;
  pose: GlassPose | null;
  frame: GlassFrame;
  quality: GlassQuality;
}

/** Everything the skin is made from. The camera, the surroundings and the
 * strength of the tint are absent: changing those keeps the skin. */
export function glassShapeKey(p: GlassPicture): string {
  const { system, ball, pose, settings, quality } = p;
  return JSON.stringify([
    system,
    pose,
    glassGrid(ball, pose, settings, quality.size),
    quality.points,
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
}
export interface GlassRenderOptions {
  /** Add to an identical image only. A capture always starts fresh. */
  resume?: boolean;
  samples?: number;
  cancelled?: () => boolean;
  progress?: (done: number, total: number) => void;
}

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
}

export function glassGridGroups(size: number): Groups {
  return [Math.ceil(size / 8), Math.ceil(size / 8), Math.ceil(size / 4)];
}
export function glassColorBuffer(palette: Vec3[]) {
  const f = new Float32Array(4 * palette.length);
  palette.forEach((c, i) => f.set(c, i * 4));
  return f;
}

/** What one submission should take. A driver resets a card after seconds, so
 * this leaves room for a view that is harder than the last. */
const SUBMISSION_MS = 50;
/** The most pixels in one submission, whatever the pace says: a view of
 * empty sky tells nothing about the glass that comes into it next. It just
 * holds a full-HD frame, which a card thirty times slower than the desktop
 * one of docs/rounded-glass.md traces in under a second. */
const SUBMISSION_PIXELS = 2 ** 21;
/** Work queued ahead of a cancellation check. */
const QUEUE_MS = 100;

/** Rows of a pass to submit at once, whole workgroups of eight. Without a
 * measured pace (pixels a millisecond) they are few enough for any card. */
export function glassStripRows(
  width: number,
  pace: number,
  software: boolean,
): number {
  const pixels = Math.min(
    pace ? pace * SUBMISSION_MS : glassFirstStrip(software),
    SUBMISSION_PIXELS,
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

  private async points(
    p: GlassPicture,
    system: GlassSystem,
    uniform: GPUBuffer,
    cells: GPUBuffer,
    options: GlassRenderOptions,
  ) {
    const gpu = this.gpu,
      q = gpu.device.queue;
    const chains = gpu.software ? 1024 : 32768;
    const key = JSON.stringify(system);
    if (this.generator?.key !== key)
      this.generator = { key, packed: packGlassGenerator(system, chains) };
    const { packed } = this.generator;
    const name = "orbit:" + [system.fourD, packed.multiPartEmitters].join("/");
    const pipeline = await gpu.pipeline(
      name,
      () => glassPointKernel(system.fourD),
      { MULTI_PART_EMITTERS: Number(packed.multiPartEmitters) },
      "accumulate",
    );
    const slots = gpu.upload("slots", packed.slots);
    const params = gpu.upload("orbit", packed.params(p.pose, 0), true);
    const bindings: Resources = {
      0: params,
      1: slots,
      3: gpu.upload("chains", packed.chains),
      6: packed.chaosRows ? gpu.upload("chi", packed.chaosRows) : slots,
      7: packed.gearTable ? gpu.upload("gear", packed.gearTable) : slots,
      8: uniform,
      9: cells,
    };
    const pass = gpu.bind(pipeline, bindings);
    const total = Math.ceil(p.quality.points / chains);
    let batch = 0;
    for (let i = 0; i < total;) {
      const warm = i ? 0 : WARMUP_ITERATIONS;
      const n = Math.min(gpu.software ? 64 : 128, total - i);
      q.writeBuffer(
        uniform,
        4 * GLASS_PARAM_WORD.warm,
        new Uint32Array([warm]),
      );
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
  ) {
    const gpu = this.gpu;
    const n = grid.size;
    const xyz = glassGridGroups(n);
    const a = gpu.buffer("grid A", n ** 3 * 8),
      b = gpu.buffer("grid B", n ** 3 * 8);
    const palette = gpu.upload(
      "palette",
      glassColorBuffer(glassPalette(p.system)),
    );
    const clear = await gpu.pipeline("clear", () => GLASS_CLEAR);
    gpu.dispatch(gpu.bind(clear, { 0: uniform, 1: a }), xyz);
    await this.points(p, p.system, uniform, a, options);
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
  ) {
    const gpu = this.gpu;
    const start = glassFirstStrip(gpu.software);
    for (let y = 0; y < height;) {
      const pace = picture ? this.pace : 0;
      const rows = Math.min(
        height - y,
        glassStripRows(width, pace, gpu.software),
      );
      gpu.device.queue.writeBuffer(
        uniform,
        4 * GLASS_PARAM_WORD.dispatchOffset,
        new Uint32Array([0, y]),
      );
      if (!this.queued) this.queuedSince = performance.now();
      gpu.dispatch(pass, [Math.ceil(width / 8), Math.ceil(rows / 8)]);
      this.queued += rows * width;
      y += rows;
      if (this.queued >= (pace ? pace * QUEUE_MS : start)) {
        await gpu.device.queue.onSubmittedWorkDone();
        if (picture) this.measure();
        this.queued = 0;
        gpu.check(options.cancelled);
      }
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

  private async renderTile(
    p: GlassPicture,
    options: GlassRenderOptions,
  ): Promise<GlassResult> {
    const start = performance.now();
    const gpu = this.gpu;
    const { frame, ball, pose, settings, quality } = p;
    const { width, height } = frame.tile ?? frame;
    const count = width * height;
    if (count < 1 || count > gpu.maxPixels)
      throw new RangeError("Glass raster exceeds WebGPU storage limits");
    const grid = glassGrid(ball, pose, settings, quality.size);
    const shape = glassShapeKey(p);
    const rebuild = shape !== this.shapeKey;
    const shadow = JSON.stringify([
      shape,
      quality.light,
      frame.room.center,
      frame.room.radius,
      frame.room.pattern >= 0,
      frame.tint,
    ]);
    const { backgroundImage, ...frameSettings } = frame;
    const image = JSON.stringify([
      shadow,
      frameSettings,
      backgroundImage?.revision,
    ]);
    const resume = options.resume && this.imageKey === image;
    const first = resume ? this.accumulated : 0;
    const samples = Math.min(
      options.samples ?? GLASS_SAMPLES,
      GLASS_SAMPLES - first,
    );
    this.imageKey = "";
    gpu.beginFrame();
    const uniform = gpu.upload(
      "params",
      packGlassParams(grid, frame, quality.light),
      true,
    );
    const volume = gpu.texture("volume", grid.size, true);
    const light = gpu.texture("shadow", quality.light);
    const acc = gpu.buffer("accumulate", count * 16);
    const output = gpu.buffer("output", count * 4);
    if (rebuild) {
      this.shapeKey = "";
      this.shadowKey = "";
      await this.field(p, grid, uniform, volume, options);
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
    const trace = gpu.bind(await gpu.pipeline("trace", () => GLASS_TRACE), {
      ...common,
      3: light,
      4: acc,
      5: gpu.backdropView(backgroundImage),
    });
    const resolve = await gpu.pipeline("resolve", () => GLASS_RESOLVE);
    for (let i = 0; i < samples; i++) {
      gpu.check(options.cancelled);
      gpu.device.queue.writeBuffer(
        uniform,
        4 * GLASS_PARAM_WORD.frame,
        new Uint32Array([first + i]),
      );
      await this.raster(trace, uniform, width, height, options);
      options.progress?.(i + 1, samples);
    }
    gpu.check(options.cancelled);
    gpu.dispatch(gpu.bind(resolve, { 0: uniform, 1: acc, 2: output }), [
      Math.ceil(width / 8),
      Math.ceil(height / 8),
    ]);
    const pixels = new Uint8ClampedArray(await gpu.read(output, count * 4));
    if (this.queued) this.measure();
    if (rebuild) gpu.prune();
    this.imageKey = image;
    this.accumulated = first + samples;
    return {
      pixels,
      width,
      height,
      samples: this.accumulated,
      rebuilt: rebuild,
      buildMs,
      totalMs: performance.now() - start,
    };
  }

  async render(
    picture: GlassPicture,
    options: GlassRenderOptions = {},
  ): Promise<GlassResult> {
    try {
      return await this.gpu.job(() => this.renderTile(picture, options));
    } catch (error) {
      this.imageKey = "";
      // The stage invalidates its own key before writing. A stopped
      // picture keeps any skin and shadow it finished before cancellation.
      if (!options.cancelled?.()) {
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

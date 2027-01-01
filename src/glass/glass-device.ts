/**
 * One Glass session's device: its named buffers and textures, the pipelines it
 * has compiled, dispatch and readback, and a teardown that waits for the job
 * in flight. What is drawn with it, and when, is glass-compute.ts.
 */
import { gpuDone } from "../browser/gpu-wait";
import type { MeshSdfAtlas } from "../shape/mesh-bake";
import type { TraceBackgroundImage } from "../look/background-shape";
import { meshSdfTexture } from "../distance/mesh-sdf-texture";

type Binding = GPUBuffer | GPUTextureView | GPUSampler;
export type Resources = Record<number, Binding>;
export type Groups = [number, number?, number?];
export type Pass = { pipeline: GPUComputePipeline; groups: GPUBindGroup[] };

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
          gpuDone(d.queue, d.queue.onSubmittedWorkDone()).catch(
            () => undefined,
          ),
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
    await gpuDone(
      this.device.queue,
      staging.mapAsync(GPUMapMode.READ, 0, bytes),
    );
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

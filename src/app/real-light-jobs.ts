/**
 * Hands real light's work to the GPU, and keeps the buffers it works in.
 *
 * EVERY JOB IS SHORT, AND SIZED BY THE LAST ONES (`job-pacer.ts`). One
 * unsplit pass over a costly shape once reset the graphics card. So each kind
 * of job starts tiny, grows while it stays cheap, and is its own submission;
 * one runs while the next waits.
 */
import {
  REAL_LIGHT_JOB_BYTES,
  REAL_LIGHT_TALLY as TALLY,
  realLightStride,
} from "../fractal/real-light-gpu";
import { gpuDone } from "./gpu-wait";
import { JobPacer } from "./job-pacer";

/** One job runs while another waits its turn. */
const JOBS_AT_ONCE = 2;
/** WebGPU's own limit on one dispatch. */
const MAX_WORKGROUPS = 65535;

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

const storage = (): number =>
  GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC;
const uniform = (): number => GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST;

export class RealLightJobs {
  readonly buffers = new Map<string, GPUBuffer>();
  readonly usual = new JobPacer();
  pacer = this.usual;
  /** Kinds of work that have run in this picture. */
  readonly settled = new Set<string>();
  /** The longest and the shortest job since these were last cleared, in ms. */
  longest = 0;
  shortest = Infinity;
  alive: () => boolean = () => true;
  /** Told how far the current step of the picture has come, 0 to 1. */
  report: (fraction: number) => void = () => undefined;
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
  /** Jobs handed to the GPU and not yet done, oldest first. */
  private readonly waiting: WaitingJob[] = [];
  /** When the last finished job was done. */
  private freed = 0;

  constructor(readonly device: GPUDevice) {}

  /** Start on a picture, or on a step of one that is to start over. */
  begin(alive: () => boolean): void {
    this.alive = alive;
    this.report = () => undefined;
    Object.assign(this.timings, {
      copyMs: 0,
      viewMs: 0,
      lightMs: 0,
      passes: 0,
      levels: [],
      worstMs: 0,
      worstJob: "",
      jobs: {},
    } satisfies RealLightTimings);
    this.settled.clear();
    this.waiting.length = 0;
  }

  // --- shaders -----------------------------------------------------------

  async module(label: string, code: string): Promise<GPUShaderModule> {
    const module = this.device.createShaderModule({
      label: `real-light ${label}`,
      code,
    });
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

  pipeline(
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

  // --- buffers -----------------------------------------------------------

  /** The buffer of this name, made or made larger where it has to be. */
  buffer(name: string, size: number, usage = storage()): GPUBuffer {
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

  uniform(name: string, size: number): GPUBuffer {
    return this.buffer(name, size, uniform());
  }

  /** Fill a uniform buffer. */
  write(name: string, data: ArrayBuffer): GPUBuffer {
    const b = this.uniform(name, data.byteLength);
    this.device.queue.writeBuffer(b, 0, data);
    return b;
  }

  /** One of the buffers there are, to bind. */
  bound(name: string): GPUBindingResource {
    return { buffer: this.buffers.get(name)! };
  }

  release(): void {
    for (const buffer of this.buffers.values()) buffer.destroy();
    this.buffers.clear();
  }

  async read(name: string, bytes: number): Promise<ArrayBuffer> {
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

  async readTally(): Promise<Uint32Array> {
    return new Uint32Array(await this.read("tally", TALLY.slots * 4));
  }

  resetTally(): void {
    const start = new Uint32Array(TALLY.slots);
    start.fill(0xffffffff, TALLY.floor, TALLY.box + 6);
    this.device.queue.writeBuffer(
      this.buffer("tally", TALLY.slots * 4),
      0,
      start,
    );
  }

  // --- jobs --------------------------------------------------------------

  setJob(job: {
    first: number;
    total?: number;
    across?: number;
    steps?: number;
    flags?: number;
    piece?: number;
  }): void {
    const total = job.total ?? 1;
    this.device.queue.writeBuffer(
      this.uniform("job", REAL_LIGHT_JOB_BYTES),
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

  submit(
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

  async finishJobs(): Promise<void> {
    while (this.waiting.length > 0) await this.finishJob();
  }

  /** Work through `total` units in jobs the {@link JobPacer} sizes. One job
   * runs while the next is waiting, so the GPU is never idle in between.
   *
   * Returns false when told to stop, and otherwise possibly before the last
   * job is done. `cost` names the size to go by. */
  async paced(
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
}

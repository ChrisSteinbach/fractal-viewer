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
} from "./real-light-gpu";
import { gpuDone } from "../browser/gpu-wait";
import { JOB_TARGET_MS, JobPacer } from "../browser/job-pacer";

/** One job runs while another waits its turn, or more of them if they will
 * take no longer together than one may. */
const JOBS_AT_ONCE = 2;
/** The browser often tells of several short jobs at once. Those it tells of
 * within this many ms of the first ended nobody knows when. */
const TOGETHER_MS = 0.3;
/** Kinds of job that never ask the exact shape. Their light goes through the
 * copy, which takes about as long whatever the scene. */
const ALIKE = new Set(["ask", "fill", "gather"]);
/** WebGPU's own limit on one dispatch. */
const MAX_WORKGROUPS = 65535;
/** Dispatches of a picture that the GPU's own clock can time. */
const CLOCKED = 256;

export interface RealLightTimings {
  copyMs: number;
  viewMs: number;
  lightMs: number;
  /** What a picture of a moving view would have taken at any size. */
  fixedMs: number;
  passes: number;
  /** Side of one cell of each copy, the whole shape's first. */
  levels: number[];
  /** The longest single job, in ms, and which it was. */
  worstMs: number;
  worstJob: string;
  /** All jobs of one kind, and the longest of them. */
  jobs: Record<string, { ms: number; count: number; longest: number }>;
}

/** A job the GPU was given. */
export interface HandedJob {
  kind: string;
  /** Whose size it went by, and which units it held. */
  cost: string;
  first: number;
  count: number;
  /** Who learns from its time, if it says anything about its size: it held as
   * much as that, or all there was to do. */
  pacer: JobPacer | null;
  start: number;
  done: Promise<undefined>;
  /** How long it should take, in ms, and once it is done how long it did. */
  expected: number;
  ms: number;
  /** Its dispatches among those the clock has timed, or null. */
  clocked: readonly [number, number] | null;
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
    fixedMs: 0,
    passes: 0,
    levels: [],
    worstMs: 0,
    worstJob: "",
    jobs: {},
  };
  /** Jobs handed to the GPU and not yet done, oldest first. */
  private readonly waiting: HandedJob[] = [];
  /** When the last finished job was done. */
  private freed = 0;
  /** Finished jobs the browser told of at the same moment, when that was, and
   * their time. */
  private readonly told: HandedJob[] = [];
  private toldAt = 0;
  private toldMs = 0;
  /** Every job of this picture. */
  private readonly handed: HandedJob[] = [];
  /** The GPU's own clock, where the browser lets one read it. */
  private readonly clock: GPUQuerySet | null;
  private clocked = 0;

  constructor(readonly device: GPUDevice) {
    const { features } = device as { features?: GPUSupportedFeatures };
    this.clock = features?.has("timestamp-query")
      ? device.createQuerySet({ type: "timestamp", count: 2 * CLOCKED })
      : null;
  }

  /** Start on a picture. One that `goesOn` where the last one was, as those of
   * a moving view do, trusts the sizes that did for that one. */
  begin(alive: () => boolean, goesOn = false): void {
    this.alive = alive;
    this.report = () => undefined;
    Object.assign(this.timings, {
      copyMs: 0,
      viewMs: 0,
      lightMs: 0,
      fixedMs: 0,
      passes: 0,
      levels: [],
      worstMs: 0,
      worstJob: "",
      jobs: {},
    } satisfies RealLightTimings);
    if (!goesOn)
      for (const kind of this.settled)
        if (!ALIKE.has(kind)) this.settled.delete(kind);
    this.waiting.length = 0;
    this.told.length = 0;
    this.toldMs = 0;
    this.handed.length = 0;
    this.clocked = 0;
  }

  /** Let what `run` reports count for a part of the current step: from
   * `from` on, `size` of it. */
  async part<T>(from: number, size: number, run: () => Promise<T>): Promise<T> {
    const whole = this.report;
    this.report = (fraction) => whole(from + size * fraction);
    this.report(0);
    const result = await run();
    this.report = whole;
    return result;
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
    this.buffer("tally", TALLY.slots * 4);
    this.setTally(0, start);
  }

  /** Set some slots of the tally, and leave the others to who reads them. */
  setTally(slot: number, words: Uint32Array<ArrayBuffer>): void {
    const tally = this.buffers.get("tally")!;
    this.device.queue.writeBuffer(tally, slot * 4, words);
  }

  // --- jobs --------------------------------------------------------------

  setJob(job: {
    first: number;
    total?: number;
    across?: number;
    steps?: number;
    flags?: number;
    piece?: number;
    stamp?: number;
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
        job.stamp ?? 0,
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
    const { clock } = this;
    const at = 2 * this.clocked++;
    const pass = encoder.beginComputePass(
      clock && at < 2 * CLOCKED
        ? {
            timestampWrites: {
              querySet: clock,
              beginningOfPassWriteIndex: at,
              endOfPassWriteIndex: at + 1,
            },
          }
        : undefined,
    );
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, group0);
    pass.setBindGroup(1, group1);
    pass.dispatchWorkgroups(x, y, z);
    pass.end();
    this.device.queue.submit([encoder.finish()]);
  }

  /** Have the clock's times written down in the buffer "stamps", in a
   * submission after those of the jobs. Returns how many bytes they are. */
  stamps(encoder: GPUCommandEncoder): number {
    const count = 2 * Math.min(this.clocked, CLOCKED);
    if (!this.clock || count === 0) return 0;
    const stamps = this.buffer(
      "stamps",
      2 * CLOCKED * 8,
      GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
    );
    encoder.resolveQuerySet(this.clock, 0, count, stamps, 0);
    return count * 8;
  }

  /** Put the clock's times in place of those the browser told of, which may
   * be of several jobs together. */
  timed(stamps: BigUint64Array): void {
    const { timings } = this;
    const ms = (at: number): number =>
      Number(stamps[2 * at + 1] - stamps[2 * at]) / 1e6;
    // A clock that stands still is none.
    if (stamps.every((stamp) => stamp === stamps[0])) return;
    Object.assign(timings, { jobs: {}, worstMs: 0, worstJob: "" });
    for (const job of this.handed) {
      if (job.clocked) {
        job.ms = 0;
        for (let at = job.clocked[0]; at < job.clocked[1]; at++)
          job.ms += Math.max(0, ms(at));
      }
      this.note(job.kind, job.ms);
    }
  }

  private note(kind: string, ms: number): void {
    const t = this.timings;
    if (ms > t.worstMs) {
      t.worstMs = ms;
      t.worstJob = kind;
    }
    const job = (t.jobs[kind] ??= { ms: 0, count: 0, longest: 0 });
    job.ms += ms;
    job.count++;
    job.longest = Math.max(job.longest, ms);
  }

  /** What the jobs of these kinds have taken in this picture, in ms. */
  spent(kinds: readonly string[]): number {
    return kinds.reduce(
      (ms, kind) => ms + (this.timings.jobs[kind]?.ms ?? 0),
      0,
    );
  }

  /** The longest job of this kind in this picture, in ms. */
  longestOf(kind: string): number {
    return this.timings.jobs[kind]?.longest ?? 0;
  }

  /** Wait for the oldest job and learn from it. */
  private async finishJob(): Promise<void> {
    const job = this.waiting.shift();
    if (!job) return;
    await gpuDone(this.device.queue, job.done);
    const now = performance.now();
    const ms = now - Math.max(job.start, this.freed);
    this.freed = now;
    if (now - this.toldAt > TOGETHER_MS) {
      this.learn();
      this.toldAt = now;
    }
    this.told.push(job);
    this.toldMs += ms;
    if (this.waiting.length === 0) this.learn();
  }

  /** Share out the time of the jobs that were told of together, each its part
   * by what it was expected to take. */
  private learn(): void {
    const { told, toldMs } = this;
    const total = told.reduce((sum, job) => sum + job.expected, 0);
    for (const job of told) {
      const ms =
        total > 0 ? (toldMs * job.expected) / total : toldMs / told.length;
      job.ms = ms;
      this.longest = Math.max(this.longest, ms);
      if (job.pacer) {
        this.shortest = Math.min(this.shortest, ms);
        job.pacer.took(job.cost, job.count, ms);
      }
      this.note(job.kind, ms);
    }
    told.length = 0;
    this.toldMs = 0;
  }

  async finishJobs(): Promise<void> {
    while (this.waiting.length > 0) await this.finishJob();
  }

  /** Submit one job, and wait until there is room for another. */
  async hand(
    job: Pick<HandedJob, "kind" | "cost" | "first" | "count" | "pacer">,
    run: (first: number, count: number) => void,
    sizes = this.pacer,
  ): Promise<HandedJob> {
    const from = this.clocked;
    run(job.first, job.count);
    const start = performance.now();
    const done = this.device.queue.onSubmittedWorkDone();
    // A lost device fails every waiting job, and only the first is awaited.
    done.catch(() => undefined);
    const expected = sizes.expects(job.cost, job.count) ?? JOB_TARGET_MS;
    const handed: HandedJob = {
      ...job,
      start,
      done,
      expected,
      ms: 0,
      clocked:
        this.clock && this.clocked <= CLOCKED ? [from, this.clocked] : null,
    };
    this.waiting.push(handed);
    this.handed.push(handed);
    while (
      this.waiting.length >= JOBS_AT_ONCE &&
      this.waiting.reduce((ms, { expected }) => ms + expected, 0) >
        JOB_TARGET_MS
    )
      await this.finishJob();
    return handed;
  }

  /** Work through `total` units in jobs the {@link JobPacer} sizes. One job
   * runs while the next is waiting, so the GPU is never idle in between.
   *
   * Returns false when told to stop, and otherwise possibly before the last
   * job is done. `cost` names the size to go by. When some units may turn out
   * to be empty, the jobs go into `unsure` and teach the pacer nothing: that
   * is up to the caller, who will know. */
  async paced(
    kind: string,
    total: number,
    run: (first: number, count: number) => void,
    cost = kind,
    unsure?: HandedJob[],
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
      const full = count === size || count === total;
      const pacer = full && !unsure ? this.pacer : null;
      const job = await this.hand({ kind, cost, first, count, pacer }, run);
      unsure?.push(job);
      first += count;
    }
    return this.alive();
  }
}

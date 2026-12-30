/**
 * Lights a picture from cells that keep their light
 * (`fractal/real-light-cells.ts`): every pixel asks for the cells around what
 * it sees, the new ones are lit, and the picture is read from them all.
 *
 * NOTHING IS WAITED FOR. How many new cells a picture has is known only to the
 * GPU, and the answer takes as long as lighting them. So it is handed the work
 * for as many as the last picture had, and some more. If there were even more,
 * they and the picture are done in a second go.
 *
 * TIME LEFT OVER GOES INTO MORE LIGHT for cells that have some already, until
 * they are as good as those of a picture at rest.
 */
import {
  REAL_LIGHT_MAX_LEVELS,
  type RealLightBlur,
  type RealLightGrid,
} from "../fractal/real-light";
import {
  REAL_LIGHT_LIT_AIR,
  REAL_LIGHT_LIT_BINDING as L,
  REAL_LIGHT_LIT_LAST,
  REAL_LIGHT_LIT_MORE,
  REAL_LIGHT_LIT_MOVE,
  REAL_LIGHT_LIT_POINTS,
  REAL_LIGHT_LIT_REMEMBER,
  REAL_LIGHT_LIT_SLOTS,
  REAL_LIGHT_LIT_WORDS,
  realLightLitGroup,
  realLightLitWgsl,
} from "../fractal/real-light-cells";
import {
  packRealLightLevels,
  REAL_LIGHT_BINDING as B,
  REAL_LIGHT_FRAME_BYTES,
  REAL_LIGHT_TALLY as TALLY,
  REAL_LIGHT_TILE,
} from "../fractal/real-light-gpu";
import { REAL_LIGHT_MIST_PLACES } from "../fractal/real-light-mist";
import { gpuDone } from "./gpu-wait";
import type { RealLightBlurs } from "./real-light-blur";
import {
  blurOf,
  floorHeight,
  type RealLightCopyPipelines,
  type RealLightView,
  type ShapeCopy,
} from "./real-light-view";
import type { RealLightCopies } from "./real-light-copy";
import type { HandedJob, RealLightJobs } from "./real-light-jobs";
import { sameGrid, type SeenPoint } from "./real-light-levels";

/** The table starts over with the cells in view when it is this full. */
const FULL = 0.7;
/** What more light for lit cells may cost a moving picture, in ms, and how
 * many times the paths of a new cell one may get at once. */
const MORE_MS = 6;
const MORE_TIMES = 4;
/** Work is handed over for so many times as many new cells as the last picture
 * had, and for this many besides. */
const GUESS = 1.25;
const GUESS_MORE = 512;
/** A picture's other camera positions see at most this share of new cells more
 * than its first one. */
const GUESS_OTHERS = 0.25;
/** The time of a job with fewer groups than this says little about others. */
const TELLING = 16;
/** At least this share of the cells due for more light are taken to need it. */
const FEWEST = 1 / 64;

const POINTS = REAL_LIGHT_LIT_POINTS[0] * REAL_LIGHT_LIT_POINTS[1];

/** How a picture from cells is made. */
export interface LitPicture {
  /** Camera positions inside each pixel, and where each one aims. */
  views: number;
  jitter: (view: number) => readonly [number, number];
  /** Light paths of a new cell, */
  paths: number;
  /** cells from the picture's top to its bottom, */
  across: number;
  /** and rays that a pixel in half shadow sends to a light itself, from each
   * camera position. */
  shadows: number;
  /** After the shape has turned or the light has changed, what a cell held
   * counts for at most this many paths. */
  memory: number;
  /** Set for one of a row of pictures, each seen for a moment, which has one
   * camera position: how often a camera ray asks the exact shape before the
   * copy decides where it lands. */
  asks?: number;
  /** One of a clip, which must look the same whatever was drawn before it. It
   * only takes light over from others of a clip. */
  clip?: boolean;
}

export interface LitFrame {
  /** Linear light as half floats, 4 a pixel, bottom row first. */
  light: Uint16Array;
  /** The presentation sidecar: covered, 0, live backdrop, focus. */
  layers: Uint8Array;
  /** Places in view, evenly spread over the picture. */
  seen: SeenPoint[];
  tally: Uint32Array;
}

export interface LitPipelines {
  ask: GPUComputePipeline;
  fill: GPUComputePipeline;
  gather: GPUComputePipeline;
  /** What the mist in front of each pixel catches. */
  haze: GPUComputePipeline;
  /** Adds that to a finished picture; the gather does it for the others. */
  mist: GPUComputePipeline;
}
/** The two passes of the mist bind the same. */
type LitLayout = Exclude<keyof LitPipelines, "mist">;

/** The cells of one table, and what they were lit for. */
interface Table {
  /** Everything their light comes from but for the shape. */
  light: string;
  clip: boolean;
  radius: number;
  copy: ShapeCopy;
  grids: readonly RealLightGrid[];
  /** Which of the two sets of buffers holds them. */
  set: 0 | 1;
  /** How many there are, all lit. */
  cells: number;
  /** The place in the list whose cell gets more light next. */
  next: number;
}

export class RealLightLit {
  private readonly made = new Map<boolean, Promise<LitPipelines>>();
  private readonly layouts: Record<LitLayout, GPUBindGroupLayout>;
  /** Null after a picture that was not finished: its cells are in a muddle. */
  private table: Table | null = null;
  private set: 0 | 1 = 0;
  private pictures = 0;
  /** New cells of the last picture that began a table, and of the last that
   * went on with one. */
  private begun: number | null = null;
  private gained: number | null = null;
  /** How many cells there is time to give more light in a picture, as many
   * paths as a new one gets, */
  private spare = 1024;
  /** and which share of those that were due for it needed it. */
  private needy = 1;
  /** Light paths of the new cells of the last picture. */
  private paths = 1;

  constructor(
    private readonly jobs: RealLightJobs,
    private readonly copies: RealLightCopies,
    private readonly blurs: RealLightBlurs,
  ) {
    const buffer = (
      binding: number,
      type: GPUBufferBindingType = "storage",
    ): GPUBindGroupLayoutEntry => ({
      binding,
      visibility: GPUShaderStage.COMPUTE,
      buffer: { type },
    });
    const texture = (binding: number): GPUBindGroupLayoutEntry => ({
      binding,
      visibility: GPUShaderStage.COMPUTE,
      texture: { sampleType: "float", viewDimension: "3d" },
    });
    const layout = (
      label: string,
      entries: GPUBindGroupLayoutEntry[],
    ): GPUBindGroupLayout =>
      jobs.device.createBindGroupLayout({
        label: `real-light ${label}`,
        entries: [
          buffer(B.frame, "uniform"),
          buffer(B.job, "uniform"),
          texture(B.distance),
          texture(B.color),
          {
            binding: B.sampler,
            visibility: GPUShaderStage.COMPUTE,
            sampler: { type: "filtering" },
          },
          buffer(B.tally),
          buffer(L.keys),
          buffer(L.kept),
          ...entries,
        ],
      });
    this.layouts = {
      ask: layout("ask", [
        buffer(B.pixels),
        buffer(L.list),
        buffer(L.askedAt),
        buffer(L.points),
      ]),
      fill: layout("fill", [
        buffer(L.list),
        buffer(L.askedAt),
        buffer(L.oldKeys, "read-only-storage"),
        buffer(L.oldKept, "read-only-storage"),
        buffer(L.oldLevels, "uniform"),
      ]),
      gather: layout("gather", [
        buffer(B.pixels),
        buffer(B.light),
        buffer(B.side),
        buffer(L.out),
        buffer(L.haze),
      ]),
      haze: layout("haze", [buffer(B.pixels), buffer(B.light), buffer(L.haze)]),
    };
  }

  /** Compile the passes for shapes whose estimate leaps, or does not. */
  prepare(leaps: boolean): Promise<LitPipelines> {
    let made = this.made.get(leaps);
    if (!made) {
      made = (async (): Promise<LitPipelines> => {
        const module = await this.jobs.module("cells", realLightLitWgsl(leaps));
        const of = (
          entry: string,
          layout: GPUBindGroupLayout,
        ): Promise<GPUComputePipeline> =>
          this.jobs.pipeline(module, entry, this.copies.emptyLayout, layout);
        const [ask, fill, gather, haze, mist] = await Promise.all([
          of("realLightAsk", this.layouts.ask),
          of("realLightFill", this.layouts.fill),
          of("realLightGather", this.layouts.gather),
          of("realLightHaze", this.layouts.haze),
          of("realLightMistOver", this.layouts.haze),
        ]);
        return { ask, fill, gather, haze, mist };
      })();
      this.made.set(leaps, made);
      made.catch(() => this.made.delete(leaps));
    }
    return made;
  }

  /** The buffers are gone, and the light with them. */
  release(): void {
    this.table = null;
    this.begun = null;
    this.gained = null;
  }

  destroy(): void {
    this.release();
    this.made.clear();
  }

  /** One picture, or null when told to stop. `filled` is the table to draw it
   * from once more, now that all its cells are lit. */
  async draw(
    pipelines: RealLightCopyPipelines & LitPipelines,
    group0: GPUBindGroup,
    view: RealLightView,
    copy: ShapeCopy,
    how: LitPicture,
    filled: Table | null = null,
  ): Promise<LitFrame | null> {
    const { jobs, copies } = this;
    const { width, height } = view;
    const misty = view.mist !== undefined && view.mist > 0;
    this.makeBuffers(width * height, misty);
    const { table, flags, steps } = filled
      ? { table: filled, flags: 0, steps: 0 }
      : this.open(view, copy, how);
    this.table = null;
    const { paths } = how;
    const group = this.groupOf(paths);
    const group1 = copies.viewGroup({
      frame: "frame",
      pixels: "pixels",
      light: "light",
      side: "side",
    });
    const groups = this.groups(table.set);
    const blur = blurOf(view, how.views);
    const blurred = blur ? await this.blurs.open(view, blur, true) : null;
    const stamp = ++this.pictures;
    const across = Math.ceil(width / REAL_LIGHT_TILE);
    const tiles = across * Math.ceil(height / REAL_LIGHT_TILE);
    // How wide a cell is to look, from a distance of 1.
    const wide = new Uint32Array(
      new Float32Array([(view.pixelAngle * view.imageExtent[1]) / how.across])
        .buffer,
    )[0];
    const submit = (pass: LitLayout, count: number): void => {
      jobs.submit(pipelines[pass], copies.emptyGroup, groups[pass], count);
    };
    const places = misty ? REAL_LIGHT_MIST_PLACES : 0;
    // Half of the work on each camera position is its rays, and half the light
    // of its new cells.
    const share = 1 / how.views;
    const half = <T>(at: number, run: () => Promise<T>): Promise<T> =>
      jobs.part((at * share) / 2, share / 2, run);
    const fill = (
      v: number,
      from: number,
      until: number,
      unsure?: HandedJob[],
    ): Promise<boolean> =>
      half(2 * v + 1, () =>
        jobs.paced(
          "fill",
          Math.ceil((until - from) / group),
          (first, count) => {
            const total = until - from;
            jobs.report((first * group) / total);
            jobs.setJob({ first, across: from, total, steps, flags, stamp });
            submit("fill", count);
          },
          "fill",
          unsure,
        ),
      );
    const haze = (): Promise<boolean> =>
      jobs.paced("haze", tiles, (first, count) => {
        jobs.setJob({ first, total: tiles, across, steps: places });
        submit("haze", count);
      });
    // With a lens every camera position gives out its own light, to be sorted.
    const gather = async (v: number): Promise<boolean> => {
      const last = v + 1 === how.views;
      if (misty && !(await haze())) return false;
      const gathered = await jobs.paced("gather", tiles, (first, count) => {
        jobs.setJob({
          first,
          total: tiles,
          across,
          steps: wide,
          piece: how.shadows,
          flags: last || blurred ? REAL_LIGHT_LIT_LAST : 0,
        });
        submit("gather", count);
      });
      if (!gathered || !blurred) return gathered;
      return (await blurred.sort(v === 0)) && (!last || blurred.blend());
    };

    const had = table.cells;
    const moving = how.asks !== undefined;
    const usual = had > 0 ? this.gained : moving ? this.begun : null;
    // The cells up to here in the list are lit for certain, and so are this
    // many after them, if there are. Null where that is waited for: jobs whose
    // size is not known yet teach it only when it is known what they hold.
    let lit = had;
    const known = (): boolean => jobs.pacer.expects("fill", 1) !== null;
    let guess =
      usual !== null && known() ? Math.ceil(GUESS * usual) + GUESS_MORE : null;
    const guessed: HandedJob[] = [];
    let more: HandedJob | null = null;
    jobs.setTally(TALLY.asked, new Uint32Array([had, 0, 0, 0]));
    for (let v = 0; v < how.views; v++) {
      copies.frameUniform("frame", view, copy, {
        index: v,
        jitter: how.jitter(v),
        weight: share,
        paths,
        blur,
      });
      const seen = await half(2 * v, () =>
        copies.rays.look(pipelines, group0, group1, view, how.asks),
      );
      if (!seen) return null;
      const asked = await jobs.paced("ask", tiles, (first, count) => {
        const job = { total: tiles, across, steps: wide, piece: places, stamp };
        jobs.setJob({ first, ...job });
        submit("ask", count);
      });
      if (!asked) return null;
      if (guess === null) {
        const until = (await jobs.readTally())[TALLY.asked];
        if (!jobs.alive() || !(await fill(v, lit, until))) return null;
        lit = until;
        if (how.views > 1 && known())
          guess = Math.ceil(GUESS_OTHERS * (lit - had)) + GUESS_MORE;
      } else {
        if (!(await fill(v, lit, lit + guess, guessed))) return null;
        if (moving)
          more = await this.refine(table, stamp, group, (count) =>
            submit("fill", count),
          );
      }
      if (!(await gather(v))) return null;
    }

    let frame = await this.read(width * height);
    if (!jobs.alive()) return null;
    const { tally } = frame;
    const until = tally[TALLY.asked];
    await jobs.finishJobs();
    if (how.views === 1)
      for (const job of guessed)
        this.learn(job, Math.ceil((until - lit) / group) - job.first);
    if (more) this.learnMore(more, tally[TALLY.more], group);
    table.cells = until;
    lit += guess ?? 0;
    if (until > lit) {
      if (!(await fill(how.views - 1, lit, until))) return null;
      if (how.views === 1) {
        if (!(await gather(0))) return null;
        frame = { ...(await this.read(width * height)), tally };
        if (!jobs.alive()) return null;
      } else if (!filled) {
        // From this table, however full: a new one would fill up the same way.
        const again = await this.draw(
          pipelines,
          group0,
          view,
          copy,
          how,
          table,
        );
        if (!again) return null;
        frame = again;
      }
    }
    if (had > 0) this.gained = until - had;
    else this.begun = until;
    this.table = table;
    return frame;
  }

  /** Light the air of a finished picture, from the camera rays there are, in
   * cells of its own: it looks the same whatever was drawn before. Returns what
   * its mist binds, or null when told to stop. */
  async air(
    pipelines: LitPipelines,
    view: RealLightView,
    copy: ShapeCopy,
    paths: number,
    blur: RealLightBlur | null,
  ): Promise<GPUBindGroup | null> {
    const { jobs, copies } = this;
    const { width, height } = view;
    this.makeBuffers(width * height, true);
    // The table of the moving view stays for when it moves on.
    const set = this.set === 0 ? 1 : 0;
    this.clear(set);
    copies.frameUniform("frame", view, copy, {
      index: 0,
      jitter: [0.5, 0.5],
      weight: 1,
      paths,
      blur,
    });
    const groups = this.groups(set, "air");
    const stamp = ++this.pictures;
    const across = Math.ceil(width / REAL_LIGHT_TILE);
    const tiles = across * Math.ceil(height / REAL_LIGHT_TILE);
    const piece = REAL_LIGHT_MIST_PLACES;
    const flags = REAL_LIGHT_LIT_AIR;
    jobs.setTally(TALLY.asked, new Uint32Array(4));
    const asked = await jobs.paced("ask", tiles, (first, count) => {
      jobs.setJob({ first, total: tiles, across, flags, piece, stamp });
      jobs.submit(pipelines.ask, copies.emptyGroup, groups.ask, count);
    });
    if (!asked) return null;
    const total = (await jobs.readTally())[TALLY.asked];
    if (!jobs.alive()) return null;
    const group = this.groupOf(paths);
    const filled = await jobs.paced(
      "fill",
      Math.ceil(total / group),
      (first, count) => {
        jobs.setJob({ first, across: 0, total, stamp });
        jobs.submit(pipelines.fill, copies.emptyGroup, groups.fill, count);
      },
    );
    return filled ? groups.haze : null;
  }

  /** Cells that one workgroup lights with so many paths each. What a job of
   * them takes is known from those with the last number of paths. */
  private groupOf(paths: number): number {
    const group = realLightLitGroup(paths);
    if (paths !== this.paths)
      this.jobs.pacer.goOn(
        "fill",
        this.paths * realLightLitGroup(this.paths),
        paths * group,
      );
    this.paths = paths;
    return group;
  }

  /** Tell the pacer what a job took that turned out to hold so many groups of
   * cells. */
  private learn(job: HandedJob, groups: number): void {
    const count = Math.min(job.count, groups);
    if (count >= Math.min(job.count, TELLING))
      this.jobs.pacer.took(job.cost, count, job.ms);
  }

  /** More light for cells that have some, as far as the time goes. */
  private async refine(
    table: Table,
    stamp: number,
    group: number,
    submit: (count: number) => void,
  ): Promise<HandedJob | null> {
    const { cells, next: across } = table;
    if (cells === 0) return null;
    // Many are full, or out of sight.
    const total = Math.min(cells, Math.ceil(this.spare / this.needy));
    const room = Math.floor(this.spare / (total * this.needy));
    const piece = Math.max(1, Math.min(MORE_TIMES, room));
    table.next = (across + total) % cells;
    const count = Math.ceil(total / group);
    return this.jobs.hand(
      { kind: "more", cost: "more", first: 0, count, pacer: null },
      (first) => {
        const flags = REAL_LIGHT_LIT_MORE;
        const steps = cells;
        this.jobs.setJob({ first, across, total, steps, flags, piece, stamp });
        submit(count);
      },
    );
  }

  /** What a job of more light took, and how many cells it found in need. */
  private learnMore(job: HandedJob, lit: number, group: number): void {
    this.needy = Math.max(FEWEST, lit / (job.count * group));
    const change = MORE_MS / Math.max(job.ms, 0.1);
    this.spare *= Math.min(4, Math.max(0.25, change));
    this.spare = Math.min(REAL_LIGHT_LIT_SLOTS, Math.max(8, this.spare));
  }

  /** The table to go on with, or a new one, and what its cells take over from
   * the last one: `flags` and `steps` of a fill. */
  private open(
    view: RealLightView,
    copy: ShapeCopy,
    how: LitPicture,
  ): { table: Table; flags: number; steps: number } {
    const { floor, rig, radius } = view;
    const light = JSON.stringify([
      rig,
      copy.floorColor,
      floor && [floor.glow, floor.fadeStart, floor.fadeEnd, floor.center],
      floorHeight(floor, copy),
    ]);
    const clip = how.clip ?? false;
    const old = this.table?.clip === clip ? this.table : null;
    const same = old !== null && old.copy === copy && old.light === light;
    const grids = [...copy.levels];
    if (
      same &&
      old.radius === radius &&
      old.cells < FULL * REAL_LIGHT_LIT_SLOTS &&
      old.grids.length === grids.length &&
      old.grids.every((grid, i) => sameGrid(grid, grids[i]))
    )
      return { table: old, flags: 0, steps: 0 };
    this.set = this.set === 0 ? 1 : 0;
    this.jobs.write(
      "lit old levels",
      packRealLightLevels(old?.grids ?? []).buffer as ArrayBuffer,
    );
    this.clear(this.set);
    const usable = old?.radius === radius;
    return {
      table: {
        light,
        clip,
        radius,
        copy,
        grids,
        set: this.set,
        cells: 0,
        next: 0,
      },
      flags: !usable
        ? 0
        : same
          ? REAL_LIGHT_LIT_MOVE
          : how.memory > 0
            ? REAL_LIGHT_LIT_REMEMBER
            : 0,
      steps: how.memory,
    };
  }

  // --- buffers -----------------------------------------------------------

  /** Empty a table. */
  private clear(set: 0 | 1): void {
    const { device, buffers } = this.jobs;
    const encoder = device.createCommandEncoder();
    encoder.clearBuffer(buffers.get(`lit keys ${String(set)}`)!);
    device.queue.submit([encoder.finish()]);
  }

  private makeBuffers(rays: number, misty: boolean): void {
    const { jobs } = this;
    jobs.buffer("pixels", rays * 16);
    jobs.buffer("light", rays * 16);
    jobs.buffer("side", rays * 8);
    jobs.buffer("haze", misty ? rays * 16 : 16);
    jobs.uniform("frame", REAL_LIGHT_FRAME_BYTES);
    // A finished picture lights its air with it, also before any moving one.
    jobs.uniform("lit old levels", REAL_LIGHT_MAX_LEVELS * 32);
    const slots = REAL_LIGHT_LIT_SLOTS;
    for (const set of [0, 1]) {
      jobs.buffer(`lit keys ${String(set)}`, slots * 4);
      jobs.buffer(`lit cells ${String(set)}`, slots * REAL_LIGHT_LIT_WORDS * 4);
    }
    for (const whose of misty ? ["lit", "air"] : ["lit"]) {
      jobs.buffer(`${whose} list`, slots * 4);
      jobs.buffer(`${whose} asked at`, slots * 4);
    }
    jobs.buffer("lit picture", rays * 12);
    const points = jobs.buffer("lit points", POINTS * 16);
    const encoder = jobs.device.createCommandEncoder();
    encoder.clearBuffer(points);
    jobs.device.queue.submit([encoder.finish()]);
  }

  /** What the passes bind for a table of the picture's own cells, or of the air
   * of a finished one. */
  private groups(
    set: 0 | 1,
    whose: "lit" | "air" = "lit",
  ): Record<LitLayout, GPUBindGroup> {
    const { jobs, copies, layouts } = this;
    const entry = (binding: number, name: string): GPUBindGroupEntry => ({
      binding,
      resource: jobs.bound(name),
    });
    const other = String(1 - set);
    const group = (
      pass: LitLayout,
      entries: GPUBindGroupEntry[],
    ): GPUBindGroup =>
      jobs.device.createBindGroup({
        layout: layouts[pass],
        entries: [
          entry(B.frame, "frame"),
          entry(B.job, "job"),
          ...copies.textures(),
          entry(B.tally, "tally"),
          entry(L.keys, `lit keys ${String(set)}`),
          entry(L.kept, `lit cells ${String(set)}`),
          ...entries,
        ],
      });
    return {
      ask: group("ask", [
        entry(B.pixels, "pixels"),
        entry(L.list, `${whose} list`),
        entry(L.askedAt, `${whose} asked at`),
        entry(L.points, "lit points"),
      ]),
      fill: group("fill", [
        entry(L.list, `${whose} list`),
        entry(L.askedAt, `${whose} asked at`),
        entry(L.oldKeys, `lit keys ${other}`),
        entry(L.oldKept, `lit cells ${other}`),
        entry(L.oldLevels, "lit old levels"),
      ]),
      gather: group("gather", [
        entry(B.pixels, "pixels"),
        entry(B.light, "light"),
        entry(B.side, "side"),
        entry(L.out, "lit picture"),
        entry(L.haze, "haze"),
      ]),
      haze: group("haze", [
        entry(B.pixels, "pixels"),
        entry(B.light, "light"),
        entry(L.haze, "haze"),
      ]),
    };
  }

  /** The picture and what its passes found out, in one go. */
  private async read(rays: number): Promise<LitFrame> {
    const { jobs } = this;
    const { device, buffers } = jobs;
    const encoder = device.createCommandEncoder();
    const parts: [string, number][] = [
      ["tally", TALLY.slots * 4],
      ["lit points", POINTS * 16],
      ["stamps", jobs.stamps(encoder)],
      ["lit picture", rays * 12],
    ];
    const bytes = parts.reduce((sum, [, size]) => sum + size, 0);
    const staging = jobs.buffer(
      "lit staging",
      bytes,
      GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    );
    let at = 0;
    for (const [name, size] of parts) {
      if (size > 0)
        encoder.copyBufferToBuffer(buffers.get(name)!, 0, staging, at, size);
      at += size;
    }
    device.queue.submit([encoder.finish()]);
    await gpuDone(device.queue, staging.mapAsync(GPUMapMode.READ, 0, bytes));
    await jobs.finishJobs();
    const range = staging.getMappedRange(0, bytes);
    const tally = new Uint32Array(range, 0, TALLY.slots).slice();
    const points = new Float32Array(range, TALLY.slots * 4, POINTS * 4);
    const seen: SeenPoint[] = [];
    for (let i = 0; i < points.length; i += 4) {
      const [x, y, z, t] = points.subarray(i, i + 4);
      if (t > 0) seen.push({ at: [x, y, z], t });
    }
    const [, , [, stamped]] = parts;
    const picture = TALLY.slots * 4 + POINTS * 16 + stamped;
    if (stamped > 0)
      jobs.timed(new BigUint64Array(range, picture - stamped, stamped / 8));
    const light = new Uint16Array(range, picture, rays * 4).slice();
    const layers = new Uint8Array(range, picture + rays * 8, rays * 4).slice();
    staging.unmap();
    return { light, layers, seen, tally };
  }
}

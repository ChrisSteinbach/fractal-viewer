import {
  REAL_LIGHT_CELLS,
  REAL_LIGHT_MAX_LEVELS,
  resolveRealLightRig,
  type RealLightGrid,
} from "../fractal/real-light";
import {
  REAL_LIGHT_BEHIND,
  REAL_LIGHT_JOB_FRESH,
  REAL_LIGHT_TALLY,
} from "../fractal/real-light-gpu";
import type { Vec3 } from "../fractal/types";
import { JOB_TARGET_MS } from "./job-pacer";
import {
  planLevels,
  RealLightCompute,
  type RealLightPicture,
  type RealLightShape,
} from "./real-light-compute";

/** A copy of a shape two units across. */
const whole: RealLightGrid = {
  lo: [-1.04, -1.04, -1.04],
  h: 2.08 / 224,
  dim: [224, 224, 224],
};
/** A flat patch of surface as a camera `t` away sees it, `width` across. */
function patch(at: Vec3, width: number, t: number): { at: Vec3; t: number }[] {
  const out: { at: Vec3; t: number }[] = [];
  for (let i = 0; i < 400; i++) {
    const x = ((i % 20) / 19 - 0.5) * width;
    const y = (Math.floor(i / 20) / 19 - 0.5) * width;
    out.push({ at: [at[0] + x, at[1] + y, at[2]], t });
  }
  return out;
}
/** A view 800 pixels high through a usual lens. */
const PIXEL = 1 / 800;

describe("the finer copies a view gets", () => {
  it("has none where a cell is a few pixels wide", () => {
    expect(planLevels(whole, patch([0, 0, 0], 1.8, 3), PIXEL)).toEqual([]);
  });

  it("has none where the camera sees nothing", () => {
    expect(planLevels(whole, [], PIXEL)).toEqual([]);
  });

  it("nests them around what a close camera sees", () => {
    const at: Vec3 = [0.7, 0.2, 0.9];

    const levels = planLevels(whole, patch(at, 0.05, 0.06), PIXEL);

    expect(levels.length).toBeGreaterThan(1);
    expect(levels.length).toBeLessThan(REAL_LIGHT_MAX_LEVELS);
    [whole, ...levels].reduce((parent, level) => {
      expect(parent.h / level.h).toBeGreaterThanOrEqual(2);
      expect(parent.h / level.h).toBeLessThanOrEqual(4);
      level.dim.forEach((cells, a) => {
        const end = level.lo[a] + cells * level.h;
        expect(cells).toBeLessThanOrEqual(REAL_LIGHT_CELLS);
        expect(level.lo[a]).toBeGreaterThan(parent.lo[a]);
        expect(end).toBeLessThan(parent.lo[a] + parent.dim[a] * parent.h);
        expect(level.lo[a]).toBeLessThan(at[a]);
        expect(end).toBeGreaterThan(at[a]);
      });
      return level;
    });
  });

  it("ignores a few close pixels at the edge of a distant view", () => {
    const view = [
      ...patch([0, 0, 0], 1.8, 3),
      ...patch([0.5, 0.5, 0.5], 0.1, 0.1).slice(0, 20),
    ];
    expect(planLevels(whole, view, PIXEL)).toEqual([]);
  });
});

/** A device that does no work, for an engine that draws a scene with nothing
 * in it. Counts what it handed out and did not get back. */
function idleDevice(
  done: () => Promise<undefined>,
  hears: {
    write?: (data: unknown) => void;
    dispatch?: (groups: number) => void;
    submit?: () => void;
    raysLeft?: () => number;
  } = {},
) {
  const live = new Set<object>();
  const owned = <T extends object>(thing: T): T & { destroy: () => void } => {
    live.add(thing);
    return Object.assign(thing, { destroy: () => live.delete(thing) });
  };
  // Every scanned point says "nowhere near".
  const answer = (size: number): ArrayBuffer => {
    const words = new Uint32Array(size / 4);
    words.fill(0xffffffff, REAL_LIGHT_TALLY.box, REAL_LIGHT_TALLY.box + 6);
    words[REAL_LIGHT_TALLY.active] = hears.raysLeft?.() ?? 0;
    return words.buffer;
  };
  const pass = {
    setPipeline: () => undefined,
    setBindGroup: () => undefined,
    dispatchWorkgroups: (groups: number) => hears.dispatch?.(groups),
    end: () => undefined,
  };
  const device = {
    createBindGroupLayout: () => ({}),
    createPipelineLayout: () => ({}),
    createBindGroup: () => ({}),
    createSampler: () => ({}),
    createShaderModule: () => ({
      getCompilationInfo: () => Promise.resolve({ messages: [] }),
    }),
    createComputePipelineAsync: () => Promise.resolve({}),
    createBuffer: ({ size }: GPUBufferDescriptor) =>
      owned({
        size,
        mapAsync: done,
        getMappedRange: (_: number, bytes = size) => answer(bytes),
        unmap: () => undefined,
      }),
    createTexture: () => owned({ createView: () => ({}) }),
    createCommandEncoder: () => ({
      beginComputePass: () => pass,
      copyBufferToBuffer: () => undefined,
      finish: () => ({}),
    }),
    queue: {
      writeBuffer: (_: unknown, __: number, data: unknown) =>
        hears.write?.(data),
      submit: () => hears.submit?.(),
      onSubmittedWorkDone: done,
    },
  };
  return { device: device as unknown as GPUDevice, live };
}

/** The same device on a clock. A job takes as long as the work in it or as its
 * slowest ray, one step of which takes `slow.rayMs`, and every ray needs a
 * hundred steps. Its browser hears of a finished job at once or, like Firefox,
 * every 100 ms and whenever something is submitted. */
function workingDevice(
  msPerStep: number,
  { slow = { rayMs: 0 }, firefox = false } = {},
): GPUDevice {
  let free = 0;
  let groups = 0;
  let steps = 0;
  let traced = 0;
  let unnoticed: { at: number; tell: () => void }[] = [];
  const look = (): void => {
    const now = performance.now();
    const over = unnoticed.filter(({ at }) => at <= now);
    unnoticed = unnoticed.filter(({ at }) => at > now);
    for (const { tell } of over) tell();
  };
  const lookEvery100 = (): void => {
    look();
    if (unnoticed.length > 0) setTimeout(lookEvery100, 100);
  };
  const done = (): Promise<undefined> =>
    new Promise((resolve) => {
      const tell = (): void => resolve(undefined);
      if (!firefox) {
        setTimeout(tell, Math.max(0, free - performance.now()));
        return;
      }
      if (unnoticed.length === 0)
        setTimeout(lookEvery100, 100 - (performance.now() % 100));
      unnoticed.push({ at: free, tell });
    });
  return idleDevice(done, {
    write: (data) => {
      if (!(data instanceof Uint32Array) || data.length !== 8) return;
      const [first, , asked, flags] = data;
      steps = asked;
      if (first !== 0 || asked === 0) return;
      traced = (flags & REAL_LIGHT_JOB_FRESH ? 0 : traced) + asked;
    },
    dispatch: (count) => {
      groups = count;
    },
    submit: () => {
      const work =
        Math.max(1, steps) * Math.max(groups * msPerStep, slow.rayMs);
      if (groups > 0) free = Math.max(free, performance.now()) + 2 + work;
      groups = 0;
      if (firefox) look();
    },
    raysLeft: () => (traced < 100 ? 1 : 0),
  }).device;
}

const nothing: RealLightShape = {
  code: "",
  maps: {} as GPUBuffer,
  shadeMaps: {} as GPUBuffer,
  lut: { createView: () => ({}) } as unknown as GPUTexture,
  sampler: {} as GPUSampler,
  balloonLut: null,
  mesh: null,
  backdrop: null,
  params: new ArrayBuffer(16),
  copyParams: () => new ArrayBuffer(16),
  shade: new ArrayBuffer(16),
  radius: 1,
  leaps: false,
  pieces: 1,
  key: "nothing",
};
const picture: RealLightPicture = {
  width: 16,
  height: 8,
  imageOffset: [0, 0],
  imageExtent: [16, 8],
  invProjView: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
  eye: [0, 0, 3],
  pixelAngle: 0.1,
  rig: resolveRealLightRig([0, 1, 0], undefined),
  behind: REAL_LIGHT_BEHIND.sky,
  floor: null,
  radius: 1,
  views: 1,
  jitter: () => [0.5, 0.5],
  passesPerView: 1,
  paths: 1,
};

describe("the engine", () => {
  beforeAll(() => {
    const flags = {
      get: (_: object, name: string) => (name === "then" ? undefined : 1),
    };
    for (const name of [
      "GPUBufferUsage",
      "GPUTextureUsage",
      "GPUShaderStage",
      "GPUMapMode",
    ])
      vi.stubGlobal(name, new Proxy({}, flags));
  });
  afterAll(() => vi.unstubAllGlobals());

  it("gives its memory back when told to, and still draws the next picture", async () => {
    const { device, live } = idleDevice(() => Promise.resolve(undefined));
    const engine = new RealLightCompute(device, {
      balloon: false,
      mesh: false,
    });
    const alive = (): boolean => true;

    expect(await engine.render(nothing, picture, { alive })).not.toBeNull();
    expect(live.size).toBeGreaterThan(0);
    engine.release();
    expect(live.size).toBe(0);

    expect(await engine.render(nothing, picture, { alive })).not.toBeNull();
  });

  it("keeps its jobs short whatever a ray costs, and however many it has", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "performance"] });
    const long: string[] = [];
    try {
      for (const [width, height, rayMs] of [
        [480, 304, 0],
        [2560, 1440, 0],
        [800, 504, 2],
      ])
        // One step of every ray: from next to nothing to a quarter of a second.
        for (let ms = 0.05; ms < 250; ms *= 2) {
          const engine = new RealLightCompute(
            workingDevice((64 * ms) / (width * height), { slow: { rayMs } }),
            { balloon: false, mesh: false },
          );
          const drawn = engine.render(
            nothing,
            { ...picture, width, height, imageExtent: [width, height] },
            { alive: () => true },
          );
          await vi.runAllTimersAsync();
          expect(await drawn).not.toBeNull();
          const { worstMs, worstJob } = engine.timings;
          if (worstMs > 2 * JOB_TARGET_MS)
            long.push(
              `${width} wide, ${ms.toFixed(2)} ms a step, ${rayMs} the slowest ray: ${worstJob} ${worstMs.toFixed(0)} ms`,
            );
        }
    } finally {
      vi.useRealTimers();
    }
    expect(long).toEqual([]);
  }, 30_000);

  it("asks less of a ray at a time once it meets slow ones", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "performance"] });
    try {
      const [width, height] = [800, 504];
      const slow = { rayMs: 0 };
      const engine = new RealLightCompute(
        workingDevice(16 / (width * height), { slow }),
        { balloon: false, mesh: false },
      );
      const drawn = engine.render(
        nothing,
        {
          ...picture,
          width,
          height,
          imageExtent: [width, height],
          views: 16,
          jitter: (view) => {
            slow.rayMs = view < 6 ? 0 : 2;
            return [0.5, 0.5];
          },
        },
        { alive: () => true },
      );
      await vi.runAllTimersAsync();
      await drawn;
      const { ms, count } = engine.timings.jobs.view;
      expect(ms / count).toBeLessThan(2 * JOB_TARGET_MS);
    } finally {
      vi.useRealTimers();
    }
  });

  it("is as quick in a browser that looks for finished jobs every 100 ms", async () => {
    vi.useFakeTimers({ loopLimit: 1e6 });
    const time = async (ms: number, firefox: boolean): Promise<number> => {
      const [width, height] = [1200, 752];
      const engine = new RealLightCompute(
        workingDevice((64 * ms) / (width * height), { firefox }),
        { balloon: false, mesh: false },
      );
      const start = performance.now();
      let end = Infinity;
      void engine
        .render(
          nothing,
          { ...picture, width, height, imageExtent: [width, height] },
          { alive: () => true },
        )
        .then(() => {
          end = performance.now();
        });
      await vi.runAllTimersAsync();
      return end - start;
    };
    try {
      // One step of every ray.
      for (const ms of [0.2, 2, 20])
        expect(await time(ms, true)).toBeLessThan(
          1.5 * (await time(ms, false)) + 200,
        );
    } finally {
      vi.useRealTimers();
    }
  }, 30_000);

  // Vitest fails a run that leaves a rejection unhandled, as the app shows one
  // to its user.
  it("fails once, not once per waiting job, when the device is lost", async () => {
    let jobs = 0;
    const { device } = idleDevice(() =>
      ++jobs > 3
        ? Promise.reject(new Error("device lost"))
        : Promise.resolve(undefined),
    );
    const engine = new RealLightCompute(device, {
      balloon: false,
      mesh: false,
    });

    await expect(
      engine.render(nothing, picture, { alive: () => true }),
    ).rejects.toThrow("device lost");
  });
});

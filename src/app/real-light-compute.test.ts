import { resolveRealLightRig } from "../fractal/real-light";
import { REAL_LIGHT_LIT_SLOTS } from "../fractal/real-light-cells";
import {
  REAL_LIGHT_BEHIND,
  REAL_LIGHT_JOB_FRESH,
  REAL_LIGHT_TALLY,
} from "../fractal/real-light-gpu";
import { JOB_TARGET_MS } from "./job-pacer";
import { RealLightCompute, type RealLightPicture } from "./real-light-compute";
import type { RealLightShape } from "./real-light-copy";
import type { Vec3 } from "../fractal/types";

/** A device that does no work, for an engine that draws a scene with nothing
 * in it. Counts what it handed out and did not get back. */
function idleDevice(
  done: () => Promise<undefined>,
  hears: {
    write?: (data: unknown) => void;
    dispatch?: (groups: number) => void;
    submit?: () => void;
    clear?: (buffer: string) => void;
    raysLeft?: () => number;
    /** How many lit cells are in use, halfway through a picture or once it is
     * done. */
    cells?: (done: boolean) => number;
    /** There is a shape after all, as large as can be, and its lowest point is
     * this far above the lowest there could be. */
    lowest?: () => number;
    /** How far off the thing in the only pixel is; null for the backdrop. */
    distance?: () => number | null;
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
    if (hears.distance && size === 16) {
      const far = hears.distance();
      words[3] = far === null ? 0 : 1 << 30;
      new Float32Array(words.buffer)[0] = far ?? 0;
      return words.buffer;
    }
    words.fill(0xffffffff, REAL_LIGHT_TALLY.box, REAL_LIGHT_TALLY.box + 6);
    words[REAL_LIGHT_TALLY.active] = hears.raysLeft?.() ?? 0;
    words[REAL_LIGHT_TALLY.asked] =
      hears.cells?.(words.length > REAL_LIGHT_TALLY.slots) ?? 0;
    if (hears.lowest && words.length === REAL_LIGHT_TALLY.slots) {
      const numbers = new Float32Array(words.buffer);
      numbers.set([0, 0, 0, 1], REAL_LIGHT_TALLY.region);
      words.fill(0, REAL_LIGHT_TALLY.box, REAL_LIGHT_TALLY.box + 6);
      numbers[REAL_LIGHT_TALLY.floor] = hears.lowest();
    }
    return words.buffer;
  };
  const pass = {
    setPipeline: () => undefined,
    setBindGroup: () => undefined,
    dispatchWorkgroups: (groups: number) => hears.dispatch?.(groups),
    end: () => undefined,
  };
  const device = {
    limits: { maxBufferSize: 2 ** 28 },
    createBindGroupLayout: () => ({}),
    createPipelineLayout: () => ({}),
    // Like WebGPU, it does not bind a buffer that was never made.
    createBindGroup: ({ entries }: GPUBindGroupDescriptor) => {
      for (const { binding, resource } of entries)
        if ("buffer" in resource && !(resource.buffer as GPUBuffer | undefined))
          throw new TypeError(`Nothing to bind at ${String(binding)}`);
      return {};
    },
    createSampler: () => ({}),
    createShaderModule: () => ({
      getCompilationInfo: () => Promise.resolve({ messages: [] }),
    }),
    createComputePipelineAsync: () => Promise.resolve({}),
    createBuffer: ({ size, label }: GPUBufferDescriptor) =>
      owned({
        size,
        label,
        mapAsync: done,
        getMappedRange: (_: number, bytes = size) => answer(bytes),
        unmap: () => undefined,
      }),
    createTexture: () => owned({ createView: () => ({}) }),
    createCommandEncoder: () => ({
      beginComputePass: () => pass,
      copyBufferToBuffer: () => undefined,
      copyBufferToTexture: () => undefined,
      clearBuffer: ({ label }: GPUBuffer) => hears.clear?.(label),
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
  blocks: new ArrayBuffer(16),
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
  kin: "nothing",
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

/** Takes a place in the picture to one on the view along -z. */
const AHEAD = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1];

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

  it("shows a view that came to rest before its picture is finished", async () => {
    const { device } = idleDevice(() => Promise.resolve(undefined));
    const engine = new RealLightCompute(device, {
      balloon: false,
      mesh: false,
    });
    const order: string[] = [];
    await engine
      .render(nothing, picture, {
        alive: () => true,
        onSharp: ({ light }) =>
          order.push(`sharp, ${String(light.length)} numbers`),
      })
      .then(() => order.push("finished"));
    expect(order).toEqual([
      `sharp, ${String(picture.width * picture.height * 4)} numbers`,
      "finished",
    ]);
  });

  it("does no work for mist in clear air", async () => {
    const work = async (mist?: number): Promise<number> => {
      let groups = 0;
      const { device } = idleDevice(() => Promise.resolve(undefined), {
        dispatch: (count) => {
          groups += count;
        },
      });
      const engine = new RealLightCompute(device, {
        balloon: false,
        mesh: false,
      });
      const alive = (): boolean => true;
      await engine.render(nothing, { ...picture, mist }, { alive });
      return groups;
    };
    const clear = await work();
    expect(await work(0)).toBe(clear);
    expect(await work(0.3)).toBeGreaterThan(clear);
  });

  it("draws a finished picture in mist that no quick one came before", async () => {
    const { device } = idleDevice(() => Promise.resolve(undefined));
    const engine = new RealLightCompute(device, {
      balloon: false,
      mesh: false,
    });
    const misty = { ...picture, mist: 0.3 };
    const frame = await engine.render(nothing, misty, { alive: () => true });
    expect(frame).not.toBeNull();
  });

  it("puts what a lens sees together only where there is something to blur", async () => {
    const lens = { ahead: [0, 0, -1] as Vec3, focus: 3, blur: 0.05 };
    const work = async (view: Partial<RealLightPicture>): Promise<number> => {
      let groups = 0;
      const { device } = idleDevice(() => Promise.resolve(undefined), {
        dispatch: (count) => {
          groups += count;
        },
      });
      const engine = new RealLightCompute(device, {
        balloon: false,
        mesh: false,
      });
      const alive = (): boolean => true;
      await engine.render(
        nothing,
        { ...picture, views: 8, ...view },
        { alive },
      );
      return groups;
    };
    const sharp = await work({});

    expect(await work({ lens })).toBeGreaterThan(sharp);
    // Its sharp plane is behind the camera, or nothing blurs.
    expect(await work({ lens: { ...lens, focus: -1 } })).toBe(sharp);
    expect(await work({ lens: { ...lens, blur: 0 } })).toBe(sharp);
    // Exact light has a camera position for every light path.
    const exact = await work({ exact: true });
    expect(await work({ exact: true, lens })).toBe(exact);
  });

  it("tells where the thing in a pixel is, and nothing of the backdrop", async () => {
    const look = (far: number | null): Promise<Vec3 | null> => {
      const { device } = idleDevice(() => Promise.resolve(undefined), {
        distance: () => far,
      });
      const engine = new RealLightCompute(device, {
        balloon: false,
        mesh: false,
      });
      // The pixel in the middle of a picture that looks along -z.
      const pixel = { ...picture, width: 1, height: 1, invProjView: AHEAD };
      const at = { imageOffset: [7, 3], imageExtent: [15, 7] } as const;
      return engine.look(nothing, { ...pixel, ...at }, () => true);
    };

    expect(await look(null)).toBeNull();
    const place = await look(2.5);
    place!.forEach((x, a) => expect(x).toBeCloseTo([0, 0, 0.5][a], 6));
  });

  it("tells how far a picture is, at rest or moving", async () => {
    const { device } = idleDevice(() => Promise.resolve(undefined));
    const engine = new RealLightCompute(device, {
      balloon: false,
      mesh: false,
    });
    const told: number[] = [];
    const watch = {
      alive: () => true,
      onWork: (fraction: number) => told.push(fraction),
    };
    for (const draw of [
      () => engine.move(nothing, picture, watch, { index: 0, count: 1 }),
      () =>
        engine.render(
          nothing,
          { ...picture, views: 3, passesPerView: 2 },
          { ...watch, onSharp: () => undefined },
        ),
    ]) {
      told.length = 0;
      await draw();
      expect(new Set(told).size).toBeGreaterThan(2);
      expect(told).toEqual([...told].sort((a, b) => a - b));
      expect(told[0]).toBe(0);
      expect(told.at(-1)).toBeLessThanOrEqual(1);
    }
    expect(told.at(-1)).toBeCloseTo(1, 9);
  });

  it("finds the floor of a faded shape once, and goes on with all of it there", async () => {
    const lowest = { all: 0.25, less: 0.5 };
    const chosen: (keyof typeof lowest)[] = [];
    const { device } = idleDevice(() => Promise.resolve(undefined), {
      lowest: () => lowest[chosen.at(-1) ?? "all"],
    });
    const engine = new RealLightCompute(device, {
      balloon: false,
      mesh: false,
    });
    const heightOf = async (opacity: number): Promise<number> => {
      const of = (["all", "less"] as const).map((which) => ({
        weight: which === "all" ? opacity : 1 - opacity,
        choose: () => void chosen.push(which),
      }));
      const frame = await engine.move(
        nothing,
        {
          ...picture,
          floor: {
            fadeStart: 1,
            fadeEnd: 2,
            center: [0, 0],
            glow: 0,
            key: "tiles",
            shapes: { key: String(opacity), of },
          },
        },
        { alive: () => true },
        { index: 0, count: 2 },
      );
      return frame?.floorY ?? NaN;
    };

    const under = await heightOf(0.5);
    expect(chosen).toEqual(["less", "all"]);
    expect(await heightOf(0.5)).toBe(under);
    expect(chosen).toHaveLength(2);
    // Once the piece is gone, the floor is under what is left.
    expect((await heightOf(0)) - under).toBeCloseTo(0.25, 6);
  });

  it("leaves the maps alone once told to stop in the middle of a floor", async () => {
    // Another scene's may be in their place by then. The first answer after a
    // choice says that no ray is left, and the second where the floor is.
    let answers = 0;
    const chosen: string[] = [];
    const { device } = idleDevice(() => Promise.resolve(undefined), {
      lowest: () => {
        if (chosen.length > 0) answers++;
        return 0.5;
      },
    });
    const engine = new RealLightCompute(device, {
      balloon: false,
      mesh: false,
    });
    const of = ["all", "less"].map((name) => ({
      weight: 0.5,
      choose: () => chosen.push(name),
    }));
    const floor = {
      fadeStart: 1,
      fadeEnd: 2,
      center: [0, 0] as const,
      glow: 0,
      key: "tiles",
      shapes: { key: "both", of },
    };

    const frame = await engine.move(
      nothing,
      { ...picture, floor },
      { alive: () => answers < 2 },
      { index: 0, count: 2 },
    );

    expect(frame).toBeNull();
    expect(chosen).toEqual(["less"]);
  });

  it("films a clip the same whatever was on screen before it", async () => {
    let tables = 0;
    const { device } = idleDevice(() => Promise.resolve(undefined), {
      clear: (buffer) => {
        if (buffer.includes("lit keys")) tables++;
      },
    });
    const engine = new RealLightCompute(device, {
      balloon: false,
      mesh: false,
    });
    const alive = (): boolean => true;
    const move = (): Promise<unknown> =>
      engine.move(nothing, picture, { alive }, { index: 0, count: 1 });
    const film = (): Promise<unknown> =>
      engine.film(nothing, picture, picture, alive);

    // A row of pictures keeps its light,
    await move();
    await move();
    expect(tables).toBe(1);
    // but a clip starts from none, and leaves none behind.
    await film();
    await film();
    expect(tables).toBe(2);
    await move();
    expect(tables).toBe(3);
  });

  it("films a frame that needs all the cells there are", async () => {
    let tables = 0;
    const { device } = idleDevice(() => Promise.resolve(undefined), {
      clear: (buffer) => {
        if (buffer.includes("lit keys")) tables++;
      },
      // The second camera position asks for more than the first lets expect.
      cells: (done) => REAL_LIGHT_LIT_SLOTS / (done ? 1 : 2),
    });
    const engine = new RealLightCompute(device, {
      balloon: false,
      mesh: false,
    });
    const clip = { ...picture, views: 2 };

    const frame = await engine.film(nothing, picture, clip, () => tables < 9);

    expect(frame).not.toBeNull();
    expect(tables).toBe(1);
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
  }, 20_000);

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

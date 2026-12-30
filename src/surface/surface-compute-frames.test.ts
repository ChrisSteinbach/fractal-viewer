import type { ExportRun } from "../browser/export-progress";
import type { ExportImage } from "../browser/scene-image";
import type {
  SurfaceComputeFrame,
  SurfaceComputeFrameOptions,
  SurfaceComputeFrameSpec,
} from "./surface-compute-types";
import type { SurfaceComputeRenderer } from "./surface-compute";
import {
  SurfaceComputeFrames,
  type SurfaceComputeFramesDeps,
} from "./surface-compute-frames";
import { SurfaceSettle } from "./surface-settle";

/** One picture that the renderer was asked for, and has not answered yet. */
interface Asked {
  spec: SurfaceComputeFrameSpec;
  options: SurfaceComputeFrameOptions;
  answer: (frame: Partial<SurfaceComputeFrame> | null) => Promise<void>;
}

/** A renderer that answers when the test says so. Calling it off answers null
 * at once. */
function fakeRenderer() {
  const asked: Asked[] = [];
  let open: ((frame: SurfaceComputeFrame | null) => void) | null = null;
  const renderer = {
    targetRevision: 0,
    lost: false,
    renderFrame: (
      spec: SurfaceComputeFrameSpec,
      options: SurfaceComputeFrameOptions,
    ) =>
      new Promise<SurfaceComputeFrame | null>((resolve) => {
        open = resolve;
        asked.push({
          spec,
          options,
          answer: async (frame) => {
            resolve(
              frame === null
                ? null
                : ({
                    pixels: new Uint8Array(4),
                    layers: new Uint8Array(4),
                    width: 10,
                    height: 10,
                    wallMs: 5,
                    passes: 1,
                    truncated: false,
                    counts: {
                      hit: 50,
                      miss: 50,
                      exhausted: 0,
                      active: 0,
                      plane: 0,
                    },
                    exhaustedIndices: [],
                    ...frame,
                  } as unknown as SurfaceComputeFrame),
            );
            await turn();
          },
        });
      }),
    cancel: vi.fn(() => {
      open?.(null);
      open = null;
    }),
    destroy: vi.fn(() => {
      open?.(null);
      open = null;
    }),
  };
  return {
    renderer: renderer as unknown as SurfaceComputeRenderer,
    asked,
    revise: () => renderer.targetRevision++,
    lose: () => (renderer.lost = true),
    cancel: renderer.cancel,
  };
}

const turn = () => new Promise<void>((resolve) => setTimeout(resolve));

const PREVIEW_DEPTH = 4;
/** What the scene asks the renderer for, with the camera at `view`. */
const request = (
  tier: "preview" | "full",
  view: number,
): SurfaceComputeFrameSpec => ({
  width: 10,
  height: 10,
  invProjView: new Float32Array(16),
  camPos: [0, 0, view],
  camForward: [0, 0, -1],
  focusDepth: 3,
  acceptPixelEps: 1e-3,
  tracePixelEps: 1e-3,
  maxDepth: tier === "preview" ? PREVIEW_DEPTH : 8,
  marchSteps: 32,
  shadowSteps: 0,
  aoTaps: 0,
  hitFloor: 1e-4,
  lightDir: [0, 1, 0],
  ambient: 0.2,
  bgTop: [0, 0, 0],
  bgBottom: [0, 0, 0],
  colorSource: 0,
  colorSpeed: 0.5,
  lut: null,
  lutVersion: 0,
  dither: false,
});

function setUp(over: Partial<SurfaceComputeFramesDeps> = {}) {
  let view = 0;
  const shown: string[] = [];
  const onEmpty = vi.fn();
  const settle = new SurfaceSettle(onEmpty);
  const facts = { sphereInversion: null, sphairahedron: null };
  const scene = {
    surface: {
      surfaceExposed: false,
      surfaceComputeFrameSpec: (tier: "preview" | "full") =>
        request(tier, view),
      presentSurfaceComputeFrame: vi.fn(
        (
          _pixels: Uint8Array,
          _width: number,
          _height: number,
          _layers: Uint8Array | undefined,
          spec: SurfaceComputeFrameSpec | null,
        ) => {
          const [, , of] = spec?.camPos ?? [];
          const tier = spec?.maxDepth === PREVIEW_DEPTH ? "preview" : "full";
          shown.push(`${tier} of view ${String(of)}`);
        },
      ),
      /** The size of the next preview, or null where there is no smaller. */
      sampleSurfaceComputeCost: vi.fn((): number | null => null),
      captureSurfaceComputeFrame: vi.fn(),
    },
  };
  const app = {
    settle,
    facts: () => facts,
    active: () => true,
    held: () => false,
    samples: () => 4,
    swapDue: () => false,
    nextFrame: turn,
    onPresented: vi.fn(),
    onFinished: vi.fn(),
    onBroken: vi.fn(),
    ...over,
  };
  const frames = new SurfaceComputeFrames({
    ...app,
    scene: scene as unknown as SurfaceComputeFramesDeps["scene"],
  });
  return {
    frames,
    scene,
    settle,
    facts,
    onEmpty,
    app,
    shown,
    move: () => {
      view++;
      frames.preview();
    },
  };
}

beforeEach(() => {
  vi.spyOn(console, "debug").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("previews while the view moves", () => {
  it("finishes each one, then draws the newest view", async () => {
    const { frames, move, shown } = setUp();
    const { renderer, asked } = fakeRenderer();
    frames.begin(renderer);
    move();
    move();
    move();
    await asked[0].answer({});
    await asked[1].answer({});
    expect(asked).toHaveLength(2);
    expect(shown).toEqual(["preview of view 1", "preview of view 3"]);
  });

  it("draws a smaller one again when the first did not fit its time", async () => {
    const { scene, asked } = await cutShort(2);
    expect(scene.surface.sampleSurfaceComputeCost).toHaveBeenCalledTimes(1);
    expect(asked[1].options.budgetMs).toBe(asked[0].options.budgetMs);
  });

  it("runs without a limit where none smaller is left, and tells how far", async () => {
    const { frames, asked, shown } = await cutShort(null);
    expect(asked[1].options.budgetMs).toBeUndefined();
    asked[1].options.onProgress?.(new Uint8Array(4), new Uint8Array(4), 1, 4);
    expect(frames.progress.preview).toBe(0.25);
    expect(shown).toHaveLength(2);
  });

  it("keeps the unlimited one's minutes out of the next preview's size", async () => {
    const { asked, scene } = await cutShort(null);
    await asked[1].answer({ wallMs: 60_000 });
    expect(scene.surface.sampleSurfaceComputeCost).toHaveBeenCalledTimes(1);
  });

  it("calls the unlimited one off when the view moves", async () => {
    const { asked, move, shown } = await cutShort(null);
    move();
    await turn();
    expect(asked).toHaveLength(3);
    expect(asked[2].options.budgetMs).toBeDefined();
    await asked[2].answer({});
    expect(shown.at(-1)).toBe("preview of view 2");
  });

  it("lets a quick one finish when the view moves, for its measurement", async () => {
    const { frames, move, shown } = setUp();
    const { renderer, asked, cancel } = fakeRenderer();
    frames.begin(renderer);
    move();
    cancel.mockClear();
    move();
    expect(cancel).not.toHaveBeenCalled();
    await asked[0].answer({});
    expect(shown).toEqual(["preview of view 1"]);
  });

  it("does not blame the size for glass that waits for its slowest rays", async () => {
    const { frames, move, scene } = setUp();
    const { renderer, asked } = fakeRenderer();
    frames.begin(renderer);
    move();
    await asked[0].answer(tail("budget"));
    expect(scene.surface.sampleSurfaceComputeCost).not.toHaveBeenCalled();
    expect(asked[1].options.budgetMs).toBeUndefined();
  });

  it("measures glass that gave way to a newer view as a whole picture", async () => {
    const { frames, move, scene } = setUp();
    const { renderer, asked } = fakeRenderer();
    frames.begin(renderer);
    move();
    move();
    expect(asked[0].options.endTail?.()).toBe(true);
    await asked[0].answer(tail("yielded"));
    expect(
      scene.surface.sampleSurfaceComputeCost,
    ).toHaveBeenCalledExactlyOnceWith(expect.any(Number), false);
  });

  it("judges a faded scene on one of its frames", async () => {
    const { frames, move, scene } = setUp();
    const { renderer, asked } = fakeRenderer();
    const now = vi.spyOn(performance, "now").mockReturnValue(1000);
    frames.begin(renderer);
    move();
    now.mockReturnValue(1300);
    await asked[0].answer({ opacityStates: 3 });
    expect(scene.surface.sampleSurfaceComputeCost).toHaveBeenCalledWith(
      100,
      false,
      undefined,
    );
  });

  it("waits while something else has the renderer", async () => {
    let held = true;
    const { frames, move } = setUp({ held: () => held });
    const { renderer, asked } = fakeRenderer();
    frames.begin(renderer);
    move();
    await turn();
    expect(asked).toHaveLength(0);
    held = false;
    frames.preview();
    expect(asked).toHaveLength(1);
  });

  it("waits for the next step of a timeline leg that is about to come", async () => {
    let due = true;
    const { frames, move } = setUp({ swapDue: () => due });
    const { renderer, asked } = fakeRenderer();
    frames.begin(renderer);
    move();
    await turn();
    expect(asked).toHaveLength(0);
    due = false;
    await turn();
    expect(asked).toHaveLength(1);
  });

  it("knows whether the session's newest system has been shown", async () => {
    const { frames, move } = setUp();
    const { renderer, asked, revise } = fakeRenderer();
    frames.begin(renderer);
    move();
    await asked[0].answer({});
    expect(frames.showsTarget).toBe(true);
    revise();
    expect(frames.showsTarget).toBe(false);
  });

  it("starts the next session's first one though the last still winds down", async () => {
    const { frames, move, shown } = setUp();
    const first = fakeRenderer();
    const second = fakeRenderer();
    frames.begin(first.renderer);
    move();
    frames.end();
    frames.begin(second.renderer);
    move();
    await turn();
    await second.asked[0].answer({});
    expect(shown).toEqual(["preview of view 2"]);
  });

  const tail = (tailCut: "budget" | "yielded") =>
    ({
      truncated: true,
      transport: { tailCut },
    }) as unknown as Partial<SurfaceComputeFrame>;

  /** A first preview that did not fit, where the next smaller size is this. */
  async function cutShort(smaller: number | null) {
    const all = setUp();
    all.scene.surface.sampleSurfaceComputeCost.mockReturnValue(smaller);
    const { renderer, asked } = fakeRenderer();
    all.frames.begin(renderer);
    all.move();
    await asked[0].answer({ truncated: true });
    return { ...all, asked };
  }
});

describe("the finished picture", () => {
  it("shows itself as it grows, and says which pass it is on", async () => {
    const { frames, settle, shown, app } = setUp();
    const { renderer, asked } = fakeRenderer();
    frames.begin(renderer);
    void frames.finish();
    expect(asked[0].options.samples).toBe(4);
    asked[0].options.onProgress?.(
      new Uint8Array(4),
      new Uint8Array(4),
      60,
      100,
    );
    expect(frames.progress).toMatchObject({
      finished: 0.6,
      pass: 3,
      passes: 4,
    });
    expect(settle.done).toBe(false);
    await asked[0].answer({});
    expect(shown).toEqual(["full of view 0", "full of view 0"]);
    expect(settle.done).toBe(true);
    expect(settle.census?.rays).toBe(100);
    expect(app.onFinished).toHaveBeenCalledTimes(1);
    expect(frames.progress.finished).toBeNull();
  });

  it("says that a formula drew next to nothing", async () => {
    const { frames, onEmpty } = setUp();
    const { renderer, asked } = fakeRenderer();
    frames.begin(renderer);
    void frames.finish();
    await asked[0].answer({
      counts: { hit: 0, plane: 0, miss: 100, exhausted: 0, active: 0 },
    });
    expect(onEmpty).toHaveBeenCalledTimes(1);
  });

  it("is not shown once the session that asked for it is gone", async () => {
    const { frames, settle, shown } = setUp();
    const old = fakeRenderer();
    frames.begin(old.renderer);
    void frames.finish();
    frames.end();
    frames.begin(fakeRenderer().renderer);
    await old.asked[0].answer({});
    old.asked[0].options.onProgress?.(
      new Uint8Array(4),
      new Uint8Array(4),
      1,
      2,
    );
    expect(shown).toEqual([]);
    expect(settle.done).toBe(false);
  });

  it("goes on without WebGPU when showing it breaks down", async () => {
    const { frames, scene, app } = setUp();
    const { renderer, asked } = fakeRenderer();
    scene.surface.presentSurfaceComputeFrame.mockImplementation(() => {
      throw new Error("no");
    });
    frames.begin(renderer);
    void frames.finish();
    await asked[0].answer({});
    expect(app.onBroken).toHaveBeenCalledTimes(1);
    expect(frames.finishInFlight).toBe(false);
  });

  it("leaves a lost graphics card to the session, which hears of it itself", async () => {
    const { frames, scene, app } = setUp();
    const { renderer, asked, lose } = fakeRenderer();
    scene.surface.presentSurfaceComputeFrame.mockImplementation(() => {
      throw new Error("no");
    });
    frames.begin(renderer);
    void frames.finish();
    lose();
    await asked[0].answer({});
    expect(app.onBroken).not.toHaveBeenCalled();
  });
});

describe("the frames of a clip", () => {
  const drawn = async (
    frames: SurfaceComputeFrames,
    asked: Asked[],
  ): Promise<number> => {
    const before = asked.length;
    const drawing = frames.drawClipFrame();
    if (asked.length > before) await asked.at(-1)?.answer({});
    await drawing;
    return asked.length;
  };

  it("shows the last picture again while the view rests", async () => {
    const { frames } = setUp();
    const { renderer, asked } = fakeRenderer();
    frames.begin(renderer);
    expect(await drawn(frames, asked)).toBe(1);
    expect(await drawn(frames, asked)).toBe(1);
  });

  it("draws anew once the scene has changed, or its system", async () => {
    const { frames } = setUp();
    const { renderer, asked, revise } = fakeRenderer();
    frames.begin(renderer);
    await drawn(frames, asked);
    frames.forgetClipFrame();
    expect(await drawn(frames, asked)).toBe(2);
    revise();
    expect(await drawn(frames, asked)).toBe(3);
  });
});

describe("a saved PNG", () => {
  const run = () => {
    const reports: (number | null)[] = [];
    return {
      cancelled: false,
      reports,
      report: (fraction: number | null) => void reports.push(fraction),
    } as unknown as ExportRun & { cancelled: boolean; reports: number[] };
  };
  type Trace = Parameters<
    SurfaceComputeFramesDeps["scene"]["surface"]["captureSurfaceComputeFrame"]
  >[1];
  const spec = request("full", 0);

  it("counts its progress over all of its bands", async () => {
    const { frames, scene } = setUp();
    const { renderer, asked } = fakeRenderer();
    const export_ = run();
    scene.surface.captureSurfaceComputeFrame.mockImplementation(
      async (_scale: number, trace: Trace) => {
        await trace(spec, { index: 1, count: 2, lightOnly: false });
        return null;
      },
    );
    const saving = frames.savePng(renderer, 1, export_);
    asked[0].options.onHeldProgress?.(1, 2);
    asked[0].options.onHeldProgress?.(0, 0);
    await asked[0].answer({});
    await saving;
    expect(export_.reports).toEqual([0.75, null]);
    expect(asked[0].options).toMatchObject({ capture: true, samples: 4 });
  });

  it("draws no further band once it is called off", async () => {
    const { frames, scene } = setUp();
    const { renderer, asked } = fakeRenderer();
    const export_ = run();
    scene.surface.captureSurfaceComputeFrame.mockImplementation(
      async (_scale: number, trace: Trace): Promise<ExportImage | null> => {
        await trace(spec, { index: 0, count: 2, lightOnly: false });
        export_.cancelled = true;
        await trace(spec, { index: 1, count: 2, lightOnly: false });
        return null;
      },
    );
    const saving = frames.savePng(renderer, 1, export_);
    await asked[0].answer({});
    expect(await saving).toBeNull();
    expect(asked).toHaveLength(1);
  });
});

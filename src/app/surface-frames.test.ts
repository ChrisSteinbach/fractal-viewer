import type { Vec3 } from "../shape/vec";
import type { ExportRun } from "../browser/export-progress";
import { TIER_SETTLE_MS } from "../surface/render-tier";
import type {
  SurfaceComputeFrame,
  SurfaceComputeFrameSpec,
} from "../surface/surface-compute-types";
import type { SurfaceComputeRenderer } from "../surface/surface-compute";
import { SurfaceFrames, type SurfaceFramesDeps } from "./surface-frames";
import { noSurfaceSession } from "./surface-session-facts";
import type { SurfaceParams } from "../surface/surface-params";

const turn = () => new Promise<void>((resolve) => setTimeout(resolve));

/**
 * A session with a scene that keeps the two things the clock asks for: whether
 * anything changed, and how many steps a WebGL picture still takes. What was
 * drawn is written down in `did`.
 */
function setUp(over: Partial<SurfaceFramesDeps> = {}) {
  const did: string[] = [];
  const note = (what: string) => () => void did.push(what);
  const gl = {
    changed: false,
    preview: 0,
    finished: 0,
    /** How many steps the next one takes. */
    steps: 0,
    covered: 0.5 as number | null,
    lost: false,
    veiled: false,
  };
  const scene = {
    get needsRender() {
      return gl.changed;
    },
    veil: {
      get opaque() {
        return gl.veiled;
      },
    },
    invalidate: () => {
      gl.changed = true;
    },
    clearRenderNeeded: () => {
      gl.changed = false;
    },
    surface: {
      get surfacePreviewActive() {
        return gl.preview > 0;
      },
      get surfaceSettleActive() {
        return gl.finished > 0;
      },
      get surfaceCoveredFraction() {
        return gl.covered;
      },
      surfaceExposed: false,
      surfaceRealLight: false,
      renderSurface: (tier: "preview" | "full") => {
        did.push(tier);
        gl.changed = false;
        if (tier === "preview") gl.preview = gl.steps;
      },
      stepSurfacePreview: () => {
        did.push("preview goes on");
        gl.preview--;
      },
      abandonSurfacePreview: () => {
        gl.preview = 0;
      },
      beginSurfaceSettle: (from: "preview" | "hold") => {
        did.push(`finished, over the ${from}`);
        gl.finished = 1;
      },
      stepSurfaceSettle: () => --gl.finished === 0,
      abandonSurfaceSettle: () => {
        gl.finished = 0;
      },
      takeSurfaceSettleContextLost: () => gl.lost,
      presentSettledSurface: note("finished again"),
      presentSurfaceComposite: () => {
        did.push("last one again");
        return true;
      },
      representSurfaceComputeFrame: note("last one again"),
      surfaceRenderProgress: () => null,
      captureSurfaceFrame: vi.fn(() => Promise.resolve(null)),
      surfacePlaceAt: vi.fn((): Promise<Vec3 | null> =>
        Promise.resolve([1, 2, 3]),
      ),
      setSurfaceParams: note("new light"),
      surfaceComputeFrameSpec: (tier: "preview" | "full") => {
        did.push(tier);
        return {
          width: 200,
          height: 100,
          tier,
        } as unknown as SurfaceComputeFrameSpec;
      },
      presentSurfaceComputeFrame: () => {},
      sampleSurfaceComputeCost: () => null,
      captureSurfaceComputeFrame: vi.fn(),
    },
  };
  const ui = {
    flashToast: vi.fn(),
    setSurfaceProgress: vi.fn(),
    glass: { setProgress: vi.fn() },
  };
  let facts = noSurfaceSession();
  const app = {
    facts: () => facts,
    active: () => true,
    inGlass: () => false,
    canDraw: () => true,
    samples: () => 1,
    recording: () => false,
    fadingIn: () => false,
    viewMovedAside: () => false,
    swapDue: () => false,
    nextFrame: turn,
    onFinished: () => {},
    onBroken: () => {},
    showError: vi.fn(),
    ...over,
  };
  const frames = new SurfaceFrames({
    ...app,
    // The clock reads these as they are now, so the getters have to stay.
    scene: scene as unknown as SurfaceFramesDeps["scene"],
    ui,
  });
  let now = 0;
  return {
    frames,
    scene,
    ui,
    gl,
    did,
    app,
    facts: () => facts,
    move: () => scene.invalidate(),
    /** One frame of the page, 16 ms later. */
    tick: (force = false) => frames.tick((now += 16), force),
    /** Let the view rest until the finished picture is due, and land it. */
    rest: async () => {
      frames.tick((now += TIER_SETTLE_MS), false);
      await turn();
    },
    nextSession: () => {
      facts = noSurfaceSession();
    },
  };
}

/** A renderer on WebGPU whose pictures are `answer()`ed, or called off. */
function fakeRenderer() {
  let open: ((frame: SurfaceComputeFrame | null) => void) | null = null;
  const close = (frame: SurfaceComputeFrame | null) => {
    open?.(frame);
    open = null;
  };
  const renderer = {
    targetRevision: 0,
    lost: false,
    software: false,
    renderFrame: () =>
      new Promise<SurfaceComputeFrame | null>((resolve) => {
        open = resolve;
      }),
    placeAt: vi.fn((): Promise<Vec3 | null> => Promise.resolve(null)),
    cancel: vi.fn(() => close(null)),
    destroy: () => close(null),
  };
  return {
    renderer: renderer as unknown as SurfaceComputeRenderer,
    cancel: renderer.cancel,
    placeAt: renderer.placeAt,
    drawing: () => open !== null,
    answer: async () => {
      close({
        width: 1,
        height: 1,
        wallMs: 1,
        passes: 1,
        truncated: false,
        counts: { hit: 1, miss: 0, exhausted: 0, active: 0, plane: 0 },
        exhaustedIndices: [],
      } as unknown as SurfaceComputeFrame);
      await turn();
    },
  };
}

beforeEach(() => {
  vi.spyOn(console, "debug").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("a session on WebGL", () => {
  it("previews every move, finishes the view at rest once, then draws nothing", async () => {
    const { move, tick, rest, did, frames } = setUp();
    move();
    tick();
    move();
    tick();
    await rest();
    expect(frames.settle.done).toBe(true);
    await rest();
    expect(did).toEqual(["preview", "preview", "finished, over the preview"]);
  });

  it("finishes a slow preview during a drag instead of starting over", () => {
    const { move, tick, did, gl } = setUp();
    gl.steps = 2;
    for (let i = 0; i < 4; i++) {
      move();
      tick();
    }
    expect(did).toEqual([
      "preview",
      "preview goes on",
      "preview goes on",
      "preview",
    ]);
  });

  it("lets a preview land before it starts the finished picture", async () => {
    const { move, tick, rest, did, gl } = setUp();
    gl.steps = 2;
    move();
    tick();
    await rest();
    expect(did).toEqual(["preview", "preview goes on"]);
    tick();
    expect(did.slice(2)).toEqual([
      "preview goes on",
      "finished, over the preview",
    ]);
  });

  it("holds the last picture while the view moves, with previews off", async () => {
    const { frames, move, tick, rest, did } = setUp();
    frames.previews = false;
    move();
    tick();
    expect(did).toEqual([]);
    await rest();
    expect(did).toEqual(["finished, over the hold"]);
  });

  it.each([false, true])(
    "reuses a WebGL mean only when it landed, lost context %s",
    async (lost) => {
      const { frames, gl, tick, rest } = setUp();
      gl.lost = lost;
      const presented = vi.fn();
      frames.drawFirst(presented);
      tick();
      expect(presented).not.toHaveBeenCalled();
      await rest();
      expect(presented).toHaveBeenCalledTimes(lost ? 0 : 1);
    },
  );

  it("draws its first picture though something else used up the note", () => {
    const { frames, scene, tick, did } = setUp();
    frames.drawFirst();
    scene.clearRenderNeeded();
    tick();
    expect(did).toEqual(["preview"]);
  });

  it("starts the finished picture at once when the preview is skipped", () => {
    const { frames, move, tick, did, gl } = setUp();
    gl.steps = 50;
    move();
    tick();
    frames.skipPreview();
    tick();
    expect(did).toEqual(["preview", "finished, over the preview"]);
  });

  it("does not start a finished picture over that is being drawn", async () => {
    const { frames, move, tick, rest, scene, did } = setUp();
    scene.surface.stepSurfaceSettle = () => false;
    move();
    tick();
    frames.skipPreview();
    await rest();
    await rest();
    expect(did).toEqual(["preview", "finished, over the preview"]);
  });

  it("paints the picture at rest again for a recording", async () => {
    const { move, tick, rest, did } = setUp({ recording: () => true });
    move();
    tick();
    await rest();
    did.length = 0;
    tick();
    expect(did).toEqual(["finished again"]);
  });

  it("says what the session has to say of an empty first picture", async () => {
    const { move, tick, rest, gl, ui, facts } = setUp();
    facts().blankNotice = "Nothing is there.";
    gl.covered = 0;
    move();
    tick();
    await rest();
    expect(ui.flashToast).toHaveBeenCalledWith("Nothing is there.");
  });

  it("says so when the graphics context was lost under the picture", async () => {
    const { move, tick, rest, gl, app } = setUp();
    gl.lost = true;
    move();
    tick();
    await rest();
    expect(app.showError).toHaveBeenCalledTimes(1);
  });

  it("draws every frame of a clip in full", () => {
    const { tick, did } = setUp();
    tick(true);
    tick(true);
    expect(did).toEqual(["full", "full"]);
  });

  it("shows a clip's last picture again while a leg fades in over it", () => {
    const { tick, did } = setUp({ fadingIn: () => true });
    tick(true);
    expect(did).toEqual(["last one again"]);
  });

  it("draws nothing for a clip under a veil that hides it all", () => {
    const { tick, did, gl } = setUp();
    gl.veiled = true;
    tick(true);
    expect(did).toEqual([]);
  });
});

describe("a session on WebGPU", () => {
  const begin = (over: Partial<SurfaceFramesDeps> = {}) => {
    const all = setUp(over);
    const gpu = fakeRenderer();
    all.frames.compute.begin(gpu.renderer);
    return { ...all, gpu };
  };

  it.each([true, false])(
    "publishes the first reusable frame after the blit with previews %s",
    async (previews) => {
      const { frames, gpu, tick, scene, rest } = begin();
      const blit = vi.spyOn(scene.surface, "presentSurfaceComputeFrame");
      const presented = vi.fn();
      frames.previews = previews;
      frames.drawFirst(presented);
      if (!previews) tick();
      expect(presented).not.toHaveBeenCalled();
      await gpu.answer();
      expect(blit).toHaveBeenCalledBefore(presented);
      await rest();
      await gpu.answer();
      expect(presented).toHaveBeenCalledOnce();
    },
  );

  it("finishes the view at rest once its preview has landed", async () => {
    const { frames, move, tick, rest, gpu, did } = begin();
    move();
    tick();
    await rest();
    expect(did).toEqual(["preview"]);
    await gpu.answer();
    tick();
    await gpu.answer();
    expect(did).toEqual(["preview", "full"]);
    expect(frames.settle.done).toBe(true);
  });

  it("calls the old picture off when the view moves, with previews off", () => {
    const { frames, move, tick, gpu, did } = begin();
    frames.previews = false;
    frames.drawFirst();
    tick();
    expect(did).toEqual(["full"]);
    move();
    tick();
    expect(gpu.drawing()).toBe(false);
    expect(did).toEqual(["full"]);
  });

  it("starts the finished picture at once when the preview is skipped", async () => {
    const { frames, move, tick, did } = begin();
    move();
    tick();
    frames.skipPreview();
    await turn();
    tick();
    expect(did).toEqual(["preview", "full"]);
  });

  it("leaves the finished picture alone when there is no preview to skip", async () => {
    const { frames, tick, gpu } = begin();
    frames.previews = false;
    frames.drawFirst();
    tick();
    gpu.cancel.mockClear();
    frames.skipPreview();
    await turn();
    expect(gpu.cancel).not.toHaveBeenCalled();
    expect(gpu.drawing()).toBe(true);
  });

  it("shows a clip's picture, which is drawn by then, in the frame's own task", () => {
    const { tick, did } = begin();
    tick(true);
    expect(did).toEqual(["last one again"]);
  });

  it("tells Glass how far it is in the panel's own row", () => {
    const { tick, ui } = begin({ inGlass: () => true });
    tick();
    expect(ui.glass.setProgress).toHaveBeenCalledWith("Preparing Glass…", 0);
    expect(ui.setSurfaceProgress).not.toHaveBeenCalled();
  });
});

describe("while something else has the tracer", () => {
  it("draws nothing on screen, and still tells how far it is", () => {
    const { frames, move, tick, did, ui } = setUp();
    frames.captureHeld = true;
    move();
    tick();
    tick(true);
    expect(did).toEqual([]);
    expect(ui.setSurfaceProgress).toHaveBeenCalledWith(null);
  });

  it("draws a clip's frame when the clip itself asks", async () => {
    const { frames, did } = setUp();
    frames.captureHeld = true;
    await frames.drawClipFrame();
    expect(did).toEqual(["full"]);
  });
});

describe("a saved PNG", () => {
  const run = { cancelled: false } as ExportRun;

  it("draws the screen again when it was called off halfway", async () => {
    const { frames, gl } = setUp();
    expect(await frames.savePng(1, run)).toBeNull();
    expect(gl.changed).toBe(true);
  });

  it("leaves a finished screen alone", async () => {
    const { frames, gl } = setUp();
    frames.settle.done = true;
    await frames.savePng(1, run);
    expect(gl.changed).toBe(false);
  });

  it("stands in for the screen's picture where it shows the same view", async () => {
    const image = {} as never;
    const same = setUp();
    same.scene.surface.captureSurfaceFrame.mockResolvedValue(image);
    await same.frames.savePng(1, run);
    expect(same.gl.changed).toBe(false);

    const beside = setUp({ viewMovedAside: () => true });
    beside.scene.surface.captureSurfaceFrame.mockResolvedValue(image);
    await beside.frames.savePng(1, run);
    expect(beside.gl.changed).toBe(true);
  });
});

describe("the place under a click", () => {
  it("asks the engine that draws, and draws on where it stopped", async () => {
    const { frames, scene, gl } = setUp();
    expect(await frames.placeAt(0.5, 1)).toEqual([1, 2, 3]);
    expect(scene.surface.surfacePlaceAt).toHaveBeenCalledWith([0, 1]);
    expect(gl.changed).toBe(true);
  });

  it("stays inside the picture on WebGPU, whose places are its pixels", async () => {
    const { frames } = setUp();
    const { renderer, placeAt } = fakeRenderer();
    frames.compute.begin(renderer);
    expect(await frames.placeAt(1, 0.25)).toBeNull();
    expect(placeAt).toHaveBeenCalledWith(expect.anything(), [199, 25]);
  });

  it("says nothing of a session that is over by the time it knows", async () => {
    const { frames, nextSession } = setUp();
    const asking = frames.placeAt(0.5, 0.5);
    nextSession();
    expect(await asking).toBeUndefined();
  });

  it("says nothing while a clip or a PNG is being drawn", async () => {
    const { frames, scene } = setUp();
    frames.captureHeld = true;
    expect(await frames.placeAt(0.5, 0.5)).toBeUndefined();
    expect(scene.surface.surfacePlaceAt).not.toHaveBeenCalled();
  });
});

it("draws the view again in a new light", async () => {
  const { frames, move, tick, rest, did } = setUp();
  move();
  tick();
  await rest();
  frames.relight({} as SurfaceParams);
  expect(frames.settle.done).toBe(false);
  tick();
  expect(did.slice(-2)).toEqual(["new light", "preview"]);
});

it("starts a session with nothing of the last one's", () => {
  const { frames, tick, did } = setUp();
  frames.drawFirst();
  frames.settle.due = true;
  frames.reset();
  tick();
  expect(did).toEqual([]);
});

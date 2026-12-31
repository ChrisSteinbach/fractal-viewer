import { createThumbnails } from "./thumbnail-patch";
import type { Preset } from "../examples/presets-catalog";
import { presetLoadState } from "./preset-load";
import { initialState } from "./state-initial";
import { setRenderMode } from "./state-view";
import type { RenderMode } from "./state-model";
import { SurfaceComputeUnavailableError } from "../surface/surface-compute-setup";
import type { SurfaceComputeRenderer } from "../surface/surface-compute";
import { parseSurfaceQuery } from "../surface/surface-query";
import { SurfaceSession, type SurfaceSessionDeps } from "./surface-session";
import { drawsBlocksOf, noSurfaceSession } from "./surface-session-facts";
import { WebgpuAccess } from "../browser/webgpu-access";

const turn = () => new Promise<void>((resolve) => setTimeout(resolve));

/** Everything the session calls is written down in `did`, by name. */
function setUp(preset: Preset = "mandelboxClassic", webgpuAnswers = true) {
  const did: string[] = [];
  const writeDown = <T extends object>(where: string, known: T): T =>
    new Proxy(known, {
      get: (target, name: string & keyof T) =>
        name in target ? target[name] : () => void did.push(where + name),
    });
  let state = presetLoadState(initialState(true), preset);
  const asked: {
    answer: (renderer: SurfaceComputeRenderer) => void;
    fail: (error: Error) => void;
  }[] = [];
  let programLinks = true;
  const compile = vi.fn(() => Promise.resolve());
  const waitForContextLoss = vi.fn(() => Promise.resolve(false));
  const pictures: (() => void)[] = [];
  const frames = {
    reset: () => {},
    drawFirst: (present?: () => void) => {
      did.push("draws");
      if (present) pictures.push(present);
    },
    compute: {
      renderer: null as SurfaceComputeRenderer | null,
      begin(renderer: SurfaceComputeRenderer) {
        this.renderer = renderer;
      },
      end() {
        this.renderer = null;
      },
    },
  };
  const webgpu = new WebgpuAccess(
    {
      supported: () => webgpuAnswers,
      askCard: () => Promise.resolve(webgpuAnswers),
      now: () => 0,
      onSurfaceChanged: () => {},
      onGlassChanged: () => {},
    },
    false,
  );
  const app = {
    fitCamera: vi.fn(),
    refuse: vi.fn(),
    showError: vi.fn(),
    onReady: vi.fn(),
    onLeft: vi.fn((replaced: boolean) => {
      if (!replaced) state = setRenderMode(state, "points");
    }),
    onFirstPicture: vi.fn((_mode: "glass" | "surface"): void => {
      did.push("first picture");
    }),
    onRendererChanged: vi.fn(),
  };
  const session = new SurfaceSession({
    ...writeDown("", app as unknown as SurfaceSessionDeps),
    ...app,
    scene: writeDown("scene ", {
      surface: writeDown("scene ", {
        surfaceRealLight: false,
        compileSurfaceMaterial: compile,
        probeSurfaceProgram: () => programLinks,
        waitForSurfaceProgramContextLoss: waitForContextLoss,
      }),
    }) as unknown as SurfaceSessionDeps["scene"],
    ui: writeDown("ui ", {
      glass: { setProgress: () => {} },
      flashReason: (tip: string) => void did.push(tip),
    }) as unknown as SurfaceSessionDeps["ui"],
    webgpu,
    frames,
    grid: {
      request: () => did.push("grid"),
      cancel: () => did.push("no grid"),
    },
    createRenderer: () =>
      new Promise((answer, fail) => void asked.push({ answer, fail })),
    query: parseSurfaceQuery(""),
    doc: () => state,
    renderMode: () => state.renderMode,
    samples: () => 4,
    placeSlice: () => {},
    sliceIsThick: () => false,
    refreshLightGuides: () => {},
    refreshBalloonPalette: () => {},
    refreshUi: () => {},
    onEntered: (mode) => {
      state = setRenderMode(state, mode);
    },
    onWaitOver: () => {},
  });
  return {
    session,
    pictures,
    did,
    app,
    asked,
    frames,
    webgpu,
    shown: () => state.renderMode,
    doc: () => state,
    choose: (mode: RenderMode) => {
      state = setRenderMode(state, mode);
    },
    open: (next: Preset) => {
      state = setRenderMode(presetLoadState(state, next), state.renderMode);
    },
    breakLink: () => {
      programLinks = false;
    },
    compile,
    waitForContextLoss,
    /** WebGPU is ready for the latest start. */
    ready: async () => {
      const renderer = fakeRenderer();
      asked.at(-1)!.answer(renderer);
      await turn();
      return renderer;
    },
  };
}

const fakeRenderer = () =>
  ({
    destroy: vi.fn(),
    prepareRealLight: vi.fn(),
    maxFrameRays: 1e6,
    adapterLabel: null,
  }) as unknown as SurfaceComputeRenderer;

beforeEach(() => {
  for (const level of ["info", "warn", "error"] as const)
    vi.spyOn(console, level).mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("a session that starts", () => {
  it("has the canvas at once, and draws when WebGPU is ready", async () => {
    const { session, shown, ready, did, frames, pictures } = setUp();
    session.enter();
    expect(shown()).toBe("surface");
    expect(session.hasFirstFrame).toBe(false);
    expect(did).not.toContain("draws");
    const renderer = await ready();
    expect(session.canDraw).toBe(true);
    expect(frames.compute.renderer).toBe(renderer);
    expect(did.slice(-2)).toEqual(["scene invalidate", "draws"]);
    expect(session.hasFirstFrame).toBe(false);
    pictures[0]();
    expect(session.hasFirstFrame).toBe(true);
    expect(did.at(-1)).toBe("first picture");
  });

  it("draws on WebGL when the program is linked, with a grid", async () => {
    const { session, asked, did } = setUp("menger");
    session.enter();
    await turn();
    expect(asked).toHaveLength(0);
    expect(did).toContain("grid");
    expect(session.canDraw).toBe(true);
  });

  it("does not start with what an earlier one decided", async () => {
    const { session, ready, open } = setUp("mandelboxBrick");
    session.enter();
    await ready();
    expect(session.facts.is4D).toBe(true);
    open("menger");
    session.enter();
    expect(session.facts).toMatchObject({ is4D: false, slabAvailable: true });
  });

  it("says a ready-made scene's tip with the first picture, once", async () => {
    const { session, ready, did, pictures } = setUp();
    session.enter({ opener: { by: "readyMade", tip: "Look around." } });
    expect(did).not.toContain("Look around.");
    const renderer = await ready();
    expect(did).not.toContain("Look around.");
    pictures[0]();
    renderer.onLost!();
    await turn();
    expect(did.filter((what) => what === "Look around.")).toHaveLength(1);
  });
});

describe("the empty-space grid", () => {
  it("is given up when the session goes on with WebGPU", async () => {
    const { session, ready, did, open } = setUp("menger");
    session.enter();
    open("mandelboxClassic");
    did.length = 0;
    session.enter();
    await ready();
    expect(did).toContain("no grid");
    expect(did).not.toContain("grid");
  });
});

describe("an answer that comes too late", () => {
  it("is thrown away when the session is over", async () => {
    const { session, asked, frames } = setUp();
    session.enter();
    session.exit();
    const renderer = fakeRenderer();
    asked[0].answer(renderer);
    await turn();
    expect(renderer.destroy).toHaveBeenCalledTimes(1);
    expect(frames.compute.renderer).toBeNull();
  });

  it("does not take the place of the next session's", async () => {
    const { session, asked, frames } = setUp();
    session.enter();
    session.enter();
    const [late, own] = [fakeRenderer(), fakeRenderer()];
    asked[1].answer(own);
    asked[0].answer(late);
    await turn();
    expect(late.destroy).toHaveBeenCalledTimes(1);
    expect(frames.compute.renderer).toBe(own);
  });

  it("that WebGPU failed does not disturb the next session", async () => {
    const { session, asked, webgpu } = setUp();
    session.enter();
    session.enter();
    asked[0].fail(new Error("broken"));
    await turn();
    expect(webgpu.available).toBe(true);
  });
});

describe("WebGPU that fails", () => {
  it.each([
    ["unavailable", new SurfaceComputeUnavailableError("no card")],
    ["failed", new Error("a pipeline is broken")],
  ] as const)("at the start (%s) leaves WebGL", async (why, error) => {
    const { session, asked, webgpu, shown } = setUp();
    session.enter();
    asked[0].fail(error);
    await turn();
    expect(webgpu.refusal).toBe(why);
    expect(shown()).toBe("surface");
    expect(session.canDraw).toBe(true);
    expect(asked).toHaveLength(1);
  });

  it("later leaves WebGL too", async () => {
    const { session, ready, asked, webgpu } = setUp();
    session.enter();
    const renderer = await ready();
    renderer.onLost!();
    await turn();
    expect(webgpu.refusal).toBe("failed");
    expect(session.canDraw).toBe(true);
    expect(asked).toHaveLength(1);
  });

  it("in a session that is over does not matter", async () => {
    const { session, ready, webgpu, asked } = setUp();
    session.enter();
    const old = await ready();
    session.enter();
    await ready();
    old.onLost!();
    expect(webgpu.available).toBe(true);
    expect(asked).toHaveLength(2);
  });

  it("only at real light leaves the session its ordinary light", async () => {
    const { session, ready, did } = setUp();
    session.enter();
    const renderer = await ready();
    renderer.onRealLightFailed!();
    expect(session.facts.realLightFailed).toBe(true);
    expect(did).toContain("scene failSurfaceRealLight");
  });
});

describe("a session that cannot start", () => {
  it("tells whoever opened the scene, and the points are back", async () => {
    const { session, app, shown } = setUp("barnsley");
    const opener = { by: "link", tip: null } as const;
    session.enter({ opener });
    await turn();
    expect(app.refuse).toHaveBeenCalledWith(
      expect.stringMatching(/^Surface is unavailable/),
      opener,
    );
    expect(shown()).toBe("points");
  });

  it("says so when the WebGL program does not link", async () => {
    const { session, app, breakLink, shown } = setUp("menger");
    breakLink();
    session.enter();
    await turn();
    expect(app.showError).toHaveBeenCalledWith(
      "Surface could not start — its WebGL program failed.",
    );
    expect(shown()).toBe("points");
  });

  it.each(["menger", "pentatope"] as const)(
    "names a graphics context lost on the first tracer draw for %s",
    async (preset) => {
      const { session, app, breakLink, shown, waitForContextLoss } = setUp(
        preset,
        false,
      );
      breakLink();
      waitForContextLoss.mockResolvedValueOnce(true);
      session.enter();
      await turn();
      expect(app.showError).toHaveBeenCalledWith(
        "WebGL context lost — Surface could not start.",
      );
      expect(shown()).toBe("points");
    },
  );

  it("checks for graphics loss when compile rejects before the probe", async () => {
    const { session, app, compile, waitForContextLoss } = setUp("menger");
    compile.mockRejectedValueOnce(new Error("compilation interrupted"));
    waitForContextLoss.mockResolvedValueOnce(true);
    session.enter();
    await turn();
    expect(app.showError).toHaveBeenCalledWith(
      "WebGL context lost — Surface could not start.",
    );
  });

  it("ignores a loss report that arrives after the failing session was replaced", async () => {
    const { session, app, compile, waitForContextLoss, shown } =
      setUp("menger");
    compile.mockRejectedValueOnce(new Error("compilation interrupted"));
    let report!: (lost: boolean) => void;
    waitForContextLoss.mockReturnValueOnce(
      new Promise((resolve) => {
        report = resolve;
      }),
    );
    session.enter();
    await turn();
    session.enter();
    await turn();
    report(true);
    await turn();
    expect(app.showError).not.toHaveBeenCalled();
    expect(session.canDraw).toBe(true);
    expect(shown()).toBe("surface");
  });

  it("knows the new blocks by then, so no refresh starts it again", async () => {
    const { session, ready, open, doc, app } = setUp("inversionPearls");
    session.enter();
    await ready();
    open("barnsley");
    let knows = false;
    app.refuse.mockImplementation(() => {
      knows = drawsBlocksOf(session.facts, doc());
    });
    session.enter();
    expect(knows).toBe(true);
  });

  it("does not end the next one in its place", async () => {
    const { session, open, shown } = setUp("barnsley");
    session.enter();
    open("menger");
    session.enter();
    await turn();
    expect(shown()).toBe("surface");
    expect(session.canDraw).toBe(true);
  });
});

describe("the camera", () => {
  it("moves to a formula once, when its scene has just been opened", () => {
    const { session, app } = setUp();
    session.enter();
    session.enter();
    expect(app.fitCamera).toHaveBeenCalledTimes(1);
    session.fitOwed = true;
    session.enter({ keepCamera: true });
    expect(app.fitCamera).toHaveBeenCalledTimes(1);
  });

  it("stays in Glass, which shows the scene as Surface left it", () => {
    const { session, app } = setUp();
    session.enter({ mode: "glass" });
    expect(app.fitCamera).not.toHaveBeenCalled();
  });

  it("stays where the cloud framed the object already", () => {
    const { session, app } = setUp("menger");
    session.enter();
    expect(app.fitCamera).not.toHaveBeenCalled();
    expect(session.fitOwed).toBe(true);
  });
});

describe("a session that ends", () => {
  it("leaves nothing of itself behind", async () => {
    const { session, ready, app, did } = setUp();
    session.enter();
    await ready();
    did.length = 0;
    session.exit();
    expect(session.facts).toEqual(noSurfaceSession());
    expect(app.onLeft).toHaveBeenLastCalledWith(false);
    expect(did).toEqual(
      expect.arrayContaining([
        "scene exitSurfaceComputeSession",
        "scene abandonSurfaceSettle",
        "scene abandonSurfacePreview",
        "ui setSurfaceProgress",
        "no grid",
      ]),
    );
  });

  it("leaves the renderer alone that was chosen in its place", async () => {
    const { session, ready, app, choose, shown } = setUp();
    session.enter();
    await ready();
    choose("flame");
    session.exit();
    expect(app.onLeft).toHaveBeenLastCalledWith(true);
    expect(shown()).toBe("flame");
  });

  it("gives the Glass button back to Glass", async () => {
    const { session, ready } = setUp("glassPearls");
    session.enter({ mode: "glass" });
    await ready();
    expect(session.mode).toBe("glass");
    session.exit();
    expect(session.mode).toBe("surface");
  });
});

describe("photographing a session during startup", () => {
  it.each([
    ["mandelboxClassic", "surface", true],
    ["mandelboxBrick", "surface", true],
    ["menger", "surface", false],
    ["pentatope", "surface", false],
    ["glassPearls", "glass", true],
    ["glassPearls4", "glass", true],
  ] as const)(
    "repairs the collection and timeline only after %s presents",
    async (preset, mode, compute) => {
      const { session, ready, app, pictures, shown } = setUp(preset, compute);
      const collection = { setThumbnail: vi.fn(() => true) };
      const timeline = { setThumbnail: vi.fn(() => true) };
      const photos = createThumbnails({
        mode: shown,
        hasFirstFrame: () => session.hasFirstFrame,
        surfaceActive: () => session.active,
        encoded: () => "same document",
        capture: (source) => source,
        collection,
        timeline,
        refreshGallery: vi.fn(),
        refreshTimeline: vi.fn(),
      });
      app.onFirstPicture.mockImplementation(photos.firstFrame);
      session.enter({ mode });
      expect(photos.picture()).toEqual({ gapMode: mode, thumbnail: "points" });
      photos.note("collection", "early", mode, "same document");
      if (compute) await ready();
      else await turn();
      expect(session.canDraw).toBe(true);
      expect(collection.setThumbnail).not.toHaveBeenCalled();
      expect(photos.picture()).toEqual({ gapMode: mode, thumbnail: "points" });
      photos.note("timeline", "later", mode, "same document");
      pictures[0]();
      expect(collection.setThumbnail).toHaveBeenCalledWith("early", "surface");
      expect(timeline.setThumbnail).toHaveBeenCalledWith(
        "later",
        "surface",
        "same document",
      );
      expect(photos.picture()).toEqual({ gapMode: null, thumbnail: "surface" });
    },
  );
  it("ignores presentation after exit or after a replacement is ready", async () => {
    const { session, ready, app, pictures } = setUp();
    session.enter();
    await ready();
    session.exit();
    pictures[0]();
    expect(session.canDraw).toBe(false);
    session.enter();
    await ready();
    session.enter();
    await ready();
    pictures[1]();
    expect(session.hasFirstFrame).toBe(false);
    expect(app.onFirstPicture).not.toHaveBeenCalled();
    pictures[2]();
    expect(app.onFirstPicture).toHaveBeenCalledOnce();
  });
});

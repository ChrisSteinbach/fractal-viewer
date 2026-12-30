import { createDocumentEdits } from "./document-edits";
import { PendingLoadHints } from "./load-hints";
import { initialState } from "./state-initial";
import type { AppState } from "./state-model";

/** Every call the choreography makes, in order. */
function setup(
  start: AppState = initialState(false),
  hints?: PendingLoadHints,
) {
  let state = start;
  const calls: string[] = [];
  const said =
    (name: string) =>
    (...args: unknown[]) => {
      calls.push(args.length ? `${name}:${args.map(String).join(",")}` : name);
    };
  const scene = {
    setRenderStyle: said("style"),
    setGlowExposure: said("glowExposure"),
    setPointSize: vi.fn(),
    setFourDDepthFade: vi.fn(),
    setSolidParams: vi.fn(),
    setBalloonEchoEnabled: vi.fn(),
    setBalloonEchoRadius: vi.fn(),
    setBalloonTint: vi.fn(),
    setFogDensity: vi.fn(),
    setFogTint: vi.fn(),
    surface: { setSurfaceBalloonRadius: vi.fn() },
  };
  const edits = createDocumentEdits({
    state: () => state,
    replace: (next) => {
      state = next;
    },
    scene,
    syncBalloonPalette: said("balloonPalette"),
    generation: () => ({
      snapMorph: said("snapMorph"),
      currentMorphSystem: () => null as never,
      regenerate: said("regenerate"),
      regenerateReplaced: () => calls.push("regenerateReplaced"),
    }),
    loadHints: () =>
      hints ?? { clearAll: said("clearHints"), willLand: said("willLand") },
    openedLink: () => ({ close: said("closeLink") }),
    clearPendingTransformEdits: said("clearEdits"),
    stopShows: () => calls.push("stopShows"),
    beginEdit: (kind) => {
      calls.push(`beginEdit:${kind}`);
      if (hints) calls.push(`framesOnLanding:${hints.framesOnLanding}`);
    },
    applyBackgroundNow: said("background"),
    markStale: said("markStale"),
    refreshGuides: said("guides"),
    refreshUi: said("refreshUi"),
  });
  return { edits, calls, state: () => state, scene };
}

describe("an ordinary edit", () => {
  it("checkpoints before it applies, and redraws after", () => {
    const { edits, calls } = setup();

    edits.applyEdit(() => calls.push("apply"));

    expect(calls).toEqual([
      "clearEdits",
      "stopShows",
      "beginEdit:tweak",
      "clearHints",
      "snapMorph",
      "apply",
      "markStale",
      "regenerate",
      "guides",
      "refreshUi",
    ]);
  });

  it("leaves the cloud alone with Auto update off", () => {
    const { edits, calls } = setup({
      ...initialState(false),
      autoUpdate: false,
    });

    edits.applyEdit(() => {});

    expect(calls).not.toContain("regenerate");
  });
});

describe("a replaced system", () => {
  it("regenerates whatever Auto update says, and closes the opened link", () => {
    const { edits, calls } = setup({
      ...initialState(false),
      autoUpdate: false,
    });

    edits.applyEdit(() => {}, "always");

    expect(calls).toContain("regenerateReplaced");
    expect(calls).toContain("closeLink");
    expect(calls).toContain("beginEdit:replace");
    expect(calls).not.toContain("snapMorph");
  });

  it("cuts the step back with the view of the scene being left", () => {
    const hints = new PendingLoadHints(() => 0);
    const { edits, calls } = setup(initialState(false), hints);

    edits.applyEdit(() => {}, "always");
    expect(calls).toContain("framesOnLanding:false");

    // The first one has not landed when the next is chosen: it has no view yet.
    calls.length = 0;
    edits.applyEdit(() => {}, "always");
    expect(calls).toContain("framesOnLanding:true");
  });

  it("hands the new look to the scene", () => {
    const { edits, calls } = setup();

    edits.applyEdit(() => {}, "always");

    expect(calls).toContain(`style:${initialState(false).renderStyle}`);
  });

  it("puts up a backdrop only when the edit brought one", () => {
    const { edits, calls } = setup();

    edits.applyEdit(() => {}, "always");

    expect(calls).not.toContain("background");
  });
});

describe("a selection", () => {
  it("is cleared when its map is gone", () => {
    const { edits, state } = setup({
      ...initialState(false),
      selectedTransform: 99,
    });

    edits.dropStaleSelection();

    expect(state().selectedTransform).toBeNull();
  });

  it("is cleared when the final lens it names is gone", () => {
    const { edits, state } = setup({
      ...initialState(false),
      finalTransform: undefined,
      selectedTransform: "final",
    });

    edits.dropStaleSelection();

    expect(state().selectedTransform).toBeNull();
  });

  it("is kept while its map is there", () => {
    const { edits, state } = setup({
      ...initialState(false),
      selectedTransform: 0,
    });

    edits.dropStaleSelection();

    expect(state().selectedTransform).toBe(0);
  });
});

describe("the look", () => {
  it("resets the glow exposure for a style that does not glow", () => {
    const { edits, calls } = setup({
      ...initialState(false),
      renderStyle: "depthFade",
    });

    edits.pushDocumentLook();

    expect(calls).toContain("glowExposure:1");
  });

  it("refreshes the balloon's colours only while it is on", () => {
    const { edits, calls } = setup({
      ...initialState(false),
      balloonEcho: false,
    });

    edits.pushDocumentLook();

    expect(calls).not.toContain("balloonPalette");
  });
});

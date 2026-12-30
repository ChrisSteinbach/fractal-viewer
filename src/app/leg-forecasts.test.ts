import { LegForecasts } from "./leg-forecasts";
import { encodeScene } from "./persist";
import { presetMenuArrival } from "./preset-morph-marks";
import { initialState } from "./state-initial";
import { setRenderMode } from "./state-view";
import type { AppState } from "./state-model";
import type { SurfaceLegVerdictAsk } from "./surface-leg-verdict-client";
import type { TimelineStep } from "./timeline";
import type { TimelineLegVerdict } from "./timeline-view";

const MORPHS: TimelineLegVerdict = { tone: "ok", text: "Morphs in Surface." };
const DIPS: TimelineLegVerdict = { tone: "warn", text: "Dips to black." };

/** A Surface keyframe with continuous motion, whose scene is its own id. */
const moving = (id: string): TimelineStep => ({
  id,
  encoded: id,
  thumbnail: "",
  morphMs: 1000,
  holdMs: 1000,
  mode: "surface",
  motionSpeed: 1,
});
const inFlame = (id: string): TimelineStep => ({
  ...moving(id),
  mode: "flame",
});
const still = (id: string): TimelineStep => {
  const { motionSpeed: _none, ...step } = moving(id);
  return step;
};

function setUp(steps: TimelineStep[]) {
  const kept = new Map<string, TimelineLegVerdict | null>();
  const asked: {
    ask: SurfaceLegVerdictAsk;
    answer: (verdict: TimelineLegVerdict | null) => Promise<void>;
  }[] = [];
  const leg = ({ from, to }: SurfaceLegVerdictAsk) => `${from} to ${to}`;
  const shown = {
    rows: {} as Record<string, string>,
    line: null as string | null,
    marks: null as string[] | null,
    hint: null as string | null,
  };
  const app = {
    steps,
    state: setRenderMode(initialState(false), "surface"),
    scene: "scene",
    webgpu: { available: true },
    busy: false,
    menu: ["sierpinski", "menger", "pentatope"],
    menuOpen: false,
  };
  const forecasts = new LegForecasts({
    verdicts: {
      kept: (ask) => kept.get(leg(ask)),
      judge: (ask) =>
        new Promise((resolve) => {
          asked.push({
            ask,
            answer: async (verdict) => {
              resolve(verdict);
              await vi.advanceTimersByTimeAsync(0);
            },
          });
        }),
    },
    steps: () => app.steps,
    doc: () => app.state,
    encoded: () => app.scene,
    webgpu: app.webgpu,
    computeForced: false,
    busy: () => app.busy,
    panel: {
      setTimelineLegVerdicts: (verdicts) => {
        shown.rows = Object.fromEntries(
          [...verdicts].map(([id, { text }]) => [id, text]),
        );
      },
      setTimelineNextLegVerdict: (verdict) => {
        shown.line = verdict?.text ?? null;
      },
      setPresetMorphMarks: (marks, hint) => {
        shown.marks =
          marks && [...marks].filter(([, on]) => on).map(([value]) => value);
        shown.hint = hint;
      },
      presetSectionOpen: () => app.menuOpen,
      presetMenuValues: () => app.menu,
    },
  });
  return {
    app,
    forecasts,
    kept,
    shown,
    /** Which legs were asked for so far, oldest first. */
    legs: () => asked.map(({ ask }) => leg(ask)),
    asked,
    /** Answer the newest question. */
    answer: async (verdict: TimelineLegVerdict | null) => {
      await asked[asked.length - 1].answer(verdict);
    },
  };
}

/** What an entry of the preset menu would load over the scene. */
const arrival = (preset: string, over: AppState) =>
  encodeScene(presetMenuArrival(preset, over)!);

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("the rows of the timeline", () => {
  it("get the verdict of the leg that arrives there", async () => {
    const { forecasts, legs, shown, answer } = setUp([
      moving("a"),
      moving("b"),
    ]);

    forecasts.timelineChanged();
    await vi.advanceTimersByTimeAsync(0);
    expect(legs()).toEqual(["a to b"]);
    await answer(MORPHS);

    expect(shown.rows).toEqual({ b: MORPHS.text });
  });

  it("are asked for one after another", async () => {
    const { forecasts, legs, shown, answer } = setUp([
      moving("a"),
      moving("b"),
      moving("c"),
    ]);
    forecasts.timelineChanged();
    await vi.advanceTimersByTimeAsync(0);
    expect(legs()).toEqual(["a to b"]);

    await answer(MORPHS);
    expect(legs()).toEqual(["a to b", "b to c"]);
    await answer(DIPS);

    expect(shown.rows).toEqual({ b: MORPHS.text, c: DIPS.text });
  });

  it.each([
    ["the first of a run", [still("a"), moving("b")]],
    ["the one after a run", [moving("a"), still("b")]],
    ["a run of Flame keyframes", [inFlame("a"), inFlame("b")]],
  ])("have none on %s", async (_, steps) => {
    const { forecasts, legs, shown } = setUp(steps);

    forecasts.timelineChanged();
    await vi.advanceTimersByTimeAsync(0);

    expect(legs()).toEqual([]);
    expect(shown.rows).toEqual({});
  });

  it("show a verdict that is known already at once", () => {
    const { forecasts, kept, legs, shown } = setUp([moving("a"), moving("b")]);
    kept.set("a to b", DIPS);

    forecasts.timelineChanged();

    expect(shown.rows).toEqual({ b: DIPS.text });
    expect(legs()).toEqual([]);
  });

  it("stay empty where there is nothing to say", async () => {
    const { forecasts, shown, answer } = setUp([moving("a"), moving("b")]);
    forecasts.timelineChanged();
    await vi.advanceTimersByTimeAsync(0);

    await answer(null);

    expect(shown.rows).toEqual({});
  });

  it("let go of an answer that comes after the next change", async () => {
    const { app, asked, forecasts, shown } = setUp([moving("a"), moving("b")]);
    forecasts.timelineChanged();
    await vi.advanceTimersByTimeAsync(0);

    app.steps = [moving("a"), moving("x")];
    forecasts.timelineChanged();
    await vi.advanceTimersByTimeAsync(0);
    await asked[0].answer(MORPHS);
    expect(shown.rows).toEqual({});
    await asked[1].answer(DIPS);

    expect(shown.rows).toEqual({ x: DIPS.text });
  });

  it("wait until a show is over, and ask for the timeline of then", async () => {
    const { app, forecasts, legs } = setUp([moving("a"), moving("b")]);
    app.busy = true;
    forecasts.timelineChanged();
    await vi.advanceTimersByTimeAsync(5000);
    expect(legs()).toEqual([]);

    app.steps = [moving("a"), moving("x")];
    forecasts.timelineChanged();
    app.busy = false;
    await vi.advanceTimersByTimeAsync(1000);

    expect(legs()).toContain("a to x");
    expect(legs()).not.toContain("a to b");
  });
});

describe("the line for the scene on screen", () => {
  it("says how a leg from the last keyframe would play", async () => {
    const { forecasts, legs, shown, answer } = setUp([moving("a")]);

    forecasts.sceneSettled();
    await vi.advanceTimersByTimeAsync(50);
    expect(legs()).toEqual(["a to scene"]);
    await answer(MORPHS);

    expect(shown.line).toBe(MORPHS.text);
  });

  it("is judged again from another last keyframe", async () => {
    const { app, forecasts, legs } = setUp([moving("a")]);

    app.steps = [moving("b")];
    forecasts.timelineChanged();
    await vi.advanceTimersByTimeAsync(50);

    expect(legs()).toEqual(["b to scene"]);
  });

  it("asks once for several changes in a row", async () => {
    const { app, forecasts, legs } = setUp([moving("a")]);

    forecasts.sceneSettled();
    await vi.advanceTimersByTimeAsync(30);
    app.scene = "newer";
    forecasts.sceneSettled();
    await vi.advanceTimersByTimeAsync(50);

    expect(legs()).toEqual(["a to newer"]);
  });

  it("keeps what it said until it knows better", async () => {
    const { app, forecasts, shown, answer } = setUp([moving("a")]);
    forecasts.sceneSettled();
    await vi.advanceTimersByTimeAsync(50);
    await answer(MORPHS);

    app.scene = "edited";
    forecasts.sceneSettled();
    await vi.advanceTimersByTimeAsync(50);
    expect(shown.line).toBe(MORPHS.text);
    await answer(DIPS);

    expect(shown.line).toBe(DIPS.text);
  });

  it("lets go of an answer that comes after the next change", async () => {
    const { app, asked, forecasts, shown } = setUp([moving("a")]);
    forecasts.sceneSettled();
    await vi.advanceTimersByTimeAsync(50);
    app.scene = "edited";
    forecasts.sceneSettled();
    await vi.advanceTimersByTimeAsync(50);

    await asked[1].answer(DIPS);
    await asked[0].answer(MORPHS);

    expect(shown.line).toBe(DIPS.text);
  });

  it("comes and goes with the renderer", async () => {
    const { app, forecasts, legs, shown, answer } = setUp([moving("a")]);
    forecasts.followRenderer();
    await vi.advanceTimersByTimeAsync(50);
    await answer(MORPHS);
    expect(shown.line).toBe(MORPHS.text);

    app.state = setRenderMode(app.state, "points");
    forecasts.followRenderer();
    await vi.advanceTimersByTimeAsync(50);

    expect(shown.line).toBeNull();
    expect(legs()).toHaveLength(1);
  });

  it("is not judged again while the renderer stays the same", async () => {
    const { forecasts, legs } = setUp([moving("a")]);
    forecasts.followRenderer();
    await vi.advanceTimersByTimeAsync(50);

    forecasts.followRenderer();
    await vi.advanceTimersByTimeAsync(50);

    expect(legs()).toHaveLength(1);
  });

  it.each([
    ["the timeline is empty", []],
    ["the last keyframe stands still", [still("a")]],
    ["the last keyframe is in Flame", [inFlame("a")]],
  ])("is empty while %s", async (_, steps) => {
    const { forecasts, legs, shown } = setUp(steps);
    shown.line = "something old";

    forecasts.sceneSettled();
    await vi.advanceTimersByTimeAsync(50);

    expect(shown.line).toBeNull();
    expect(legs()).toEqual([]);
  });

  it("waits until a clip is made, and asks for the scene of then", async () => {
    const { app, forecasts, legs } = setUp([moving("a")]);
    app.busy = true;
    forecasts.sceneSettled();
    await vi.advanceTimersByTimeAsync(3000);
    expect(legs()).toEqual([]);

    app.scene = "later";
    app.busy = false;
    await vi.advanceTimersByTimeAsync(1000);

    expect(legs()).toEqual(["a to later"]);
  });
});

describe("the marks in the preset menu", () => {
  it("are given to the entries that would morph", async () => {
    const { app, forecasts, shown, answer } = setUp([moving("a")]);
    app.state = setRenderMode(app.state, "points");
    app.menu = ["menger", "", "pentatope"];
    app.menuOpen = true;

    forecasts.menuToggled();
    await vi.advanceTimersByTimeAsync(0);
    expect(shown.marks).toEqual([]);
    expect(shown.hint).toMatch(/^Checking/);
    await answer(MORPHS);
    expect(shown.marks).toEqual(["menger"]);
    expect(shown.hint).toMatch(/^Checking/);
    await answer(DIPS);

    expect(shown.marks).toEqual(["menger"]);
    expect(shown.hint).toMatch(/1 preset/);
  });

  it("ask for what each entry would load over the scene", async () => {
    const { app, forecasts, legs, answer } = setUp([moving("a")]);
    app.state = setRenderMode(app.state, "points");
    app.menu = ["menger", "pentatope"];
    app.menuOpen = true;

    forecasts.menuToggled();
    await vi.advanceTimersByTimeAsync(0);
    await answer(null);

    expect(legs()).toEqual([
      `a to ${arrival("menger", app.state)}`,
      `a to ${arrival("pentatope", app.state)}`,
    ]);
  });

  it("show those that are known already before the others are judged", async () => {
    const { app, forecasts, kept, shown } = setUp([moving("a")]);
    app.menuOpen = true;
    kept.set(`a to ${arrival("pentatope", app.state)}`, MORPHS);

    forecasts.menuToggled();
    await vi.advanceTimersByTimeAsync(0);

    expect(shown.marks).toEqual(["pentatope"]);
    expect(shown.hint).toMatch(/^Checking/);
  });

  it.each<[string, (forecasts: LegForecasts) => void]>([
    ["the timeline", (forecasts) => forecasts.timelineChanged()],
    ["the scene", (forecasts) => forecasts.sceneSettled()],
  ])("are judged again after a change of %s", async (_, change) => {
    const { app, forecasts, legs, answer } = setUp([moving("a")]);
    app.state = setRenderMode(app.state, "points");
    app.menu = ["menger"];
    app.menuOpen = true;
    forecasts.menuToggled();
    await vi.advanceTimersByTimeAsync(0);
    await answer(MORPHS);

    app.steps = [moving("b")];
    change(forecasts);
    await vi.advanceTimersByTimeAsync(50);

    expect(legs()).toEqual([
      `a to ${arrival("menger", app.state)}`,
      `b to ${arrival("menger", app.state)}`,
    ]);
  });

  it("cost nothing while the menu is closed", async () => {
    const { forecasts, legs, shown } = setUp([moving("a")]);
    shown.marks = ["old"];

    forecasts.menuToggled();
    await vi.advanceTimersByTimeAsync(0);

    expect(shown).toMatchObject({ marks: null, hint: null });
    expect(legs()).toEqual([]);
  });

  it("go when the menu closes before all are judged", async () => {
    const { app, forecasts, legs, shown, answer } = setUp([moving("a")]);
    app.menuOpen = true;
    forecasts.menuToggled();
    await vi.advanceTimersByTimeAsync(0);

    app.menuOpen = false;
    forecasts.menuToggled();
    await vi.advanceTimersByTimeAsync(0);
    await answer(MORPHS);

    expect(shown).toMatchObject({ marks: null, hint: null });
    expect(legs()).toHaveLength(1);
  });

  it("wait until a show is over", async () => {
    const { app, forecasts, legs } = setUp([moving("a")]);
    app.menuOpen = true;
    app.busy = true;
    forecasts.menuToggled();
    await vi.advanceTimersByTimeAsync(3000);
    expect(legs()).toEqual([]);

    app.busy = false;
    await vi.advanceTimersByTimeAsync(1000);

    expect(legs()).toHaveLength(1);
  });
});

describe("a change of engine", () => {
  it("has the rows judged again", async () => {
    const { app, asked, forecasts } = setUp([moving("a"), moving("b")]);
    forecasts.timelineChanged();
    await vi.advanceTimersByTimeAsync(0);

    app.webgpu.available = false;
    forecasts.followEngine();
    await vi.advanceTimersByTimeAsync(0);

    expect(asked.map(({ ask }) => ask.computeAvailable)).toEqual([true, false]);
  });

  it("has the marks judged again", async () => {
    const { app, asked, forecasts } = setUp([moving("a")]);
    app.menu = ["menger"];
    app.menuOpen = true;
    forecasts.menuToggled();
    await vi.advanceTimersByTimeAsync(0);

    app.webgpu.available = false;
    forecasts.followEngine();
    await vi.advanceTimersByTimeAsync(0);

    expect(asked.map(({ ask }) => ask.computeAvailable)).toEqual([true, false]);
  });

  it.each([
    ["nothing was judged yet", false],
    ["it is the same as before", true],
  ])("asks for nothing while %s", async (_, judged) => {
    const { app, forecasts, legs } = setUp([moving("a"), moving("b")]);
    if (judged) forecasts.timelineChanged();
    else app.webgpu.available = false;
    await vi.advanceTimersByTimeAsync(0);
    const before = legs().length;

    forecasts.followEngine();
    await vi.advanceTimersByTimeAsync(0);

    expect(legs()).toHaveLength(before);
  });
});

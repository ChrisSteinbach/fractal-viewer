import type { SavedSceneMode } from "./collection";
import type { LegDipVeil } from "./leg-dip";
import { encodeScene } from "./persist";
import { toSnapshot, type SceneSnapshot } from "./scene-snapshot";
import { presetLoadState } from "./preset-load";
import { initialState } from "./state-initial";
import { setRenderMode } from "./state-view";
import type { AppState } from "./state-model";
import type { TimelineStep } from "./timeline";
import { TimelinePlayback } from "./timeline-playback";
import { TimelinePlayer } from "./timeline-player";

const CAMERA: NonNullable<SceneSnapshot["camera"]> = {
  target: [0, 0, 0],
  radius: 5,
  theta: 1,
  phi: 1,
};

/** A keyframe that a leg of a second goes to, held for two. */
const step = (
  id: string,
  change: Partial<TimelineStep> = {},
  scene: Partial<SceneSnapshot> = { camera: CAMERA },
): TimelineStep => ({
  id,
  encoded: encodeScene({
    ...toSnapshot(presetLoadState(initialState(false), "sierpinski")),
    ...scene,
  }),
  thumbnail: "",
  morphMs: 1000,
  holdMs: 2000,
  ...change,
});
const still = (id: string, mode?: SavedSceneMode) => step(id, { mode });
const moving = (id: string, mode: "flame" | "surface") =>
  step(id, { mode, motionSpeed: 1 });

function setUp(steps: TimelineStep[]) {
  let t = 0;
  const said: string[] = [];
  const note =
    (what: string) =>
    (...args: unknown[]) => {
      said.push([what, ...args].join(" "));
    };
  const app = {
    steps,
    state: initialState(false),
    reducedMotion: false,
    exporting: false,
    opening: false,
    /** Why a leg inside a block cannot morph. */
    refusal: null as string | null,
    /** Whether Surface says that its picture is the one waited for. */
    drew: true,
    picture: true,
    meshes: vi.fn<() => Promise<(() => void) | null>>(() =>
      Promise.resolve(release),
    ),
  };
  const release = vi.fn();
  const hints = {
    mode: null as string | null,
    seeds: [] as number[],
    armMode(mode: string | null) {
      this.mode = mode;
    },
    armSeed(seed: number) {
      this.seeds.push(seed);
    },
    armPose: vi.fn(),
  };
  const loads: { ms: number; fit: boolean; seed: number; at: number }[] = [];
  const glides = { camera: [] as number[], fourD: [] as number[] };
  let veil: LegDipVeil | null = null;
  const ends = vi.fn<(name: string) => void>();
  const ticks = vi.fn<(name: string, now: number) => void>();
  const block = (name: string) => ({
    start: (_: unknown, first: number, now: number) =>
      note(`${name} starts`)(first, "at", now),
    end: () => ends(name),
    land: note(`${name} lands`),
    tick: (now: number) => ticks(name, now),
    launch: (_: AppState, leg: { ms: number; index?: number }) => {
      if (app.refusal === null) note(`${name} morphs`)("in", leg.ms);
      return app.refusal;
    },
  });
  const player = new TimelinePlayer(() => t);
  const playback = new TimelinePlayback({
    timeline: {
      all: () => app.steps,
      seed: 7,
      get size() {
        return app.steps.length;
      },
    },
    player,
    now: () => t,
    reducedMotion: () => app.reducedMotion,
    doc: () => app.state,
    exporting: () => app.exporting,
    holdMeshes: app.meshes,
    load: (_, leg) => {
      loads.push({ ...leg, at: t });
      app.state = setRenderMode(app.state, "points");
      // Every load ends a show, but for the show's own.
      playback.stop({ notify: true });
    },
    hints: hints as never,
    surfaceOpening: () => app.opening,
    cameraTween: { glideToPose: (_, ms) => glides.camera.push(ms) },
    fourDTween: { glideToPose: (_, ms) => glides.fourD.push(ms) },
    flame: block("flame"),
    surface: { ...block("surface"), sessionDrew: () => app.drew },
    veil: {
      holdStill: () => app.picture,
      show: (next) => {
        veil = next;
      },
    },
    onStart: note("starts"),
    onFinished: note("finished"),
    onStopped: note("stopped"),
  });
  return {
    app,
    ends,
    glides,
    hints,
    loads,
    playback,
    player,
    release,
    said,
    ticks,
    /** The veil's still and its opacity, rounded. */
    veil: () =>
      veil && [veil.still, veil.alpha].map((v) => Number(v.toFixed(2))),
    /** Frames of the page, ten a second, up to `ms`. */
    until(ms: number) {
      for (; t < ms;) {
        t = Math.min(ms, t + 100);
        playback.tick(t);
      }
    },
    /** The cloud of a keyframe lands, and its renderer opens. */
    enter() {
      app.state = setRenderMode(app.state, hints.mode as SavedSceneMode);
      hints.mode = null;
    },
    play() {
      playback.start();
      playback.tick(t);
    },
  };
}

describe("a run", () => {
  it("cuts to the first keyframe and morphs to the others in their own time", () => {
    const { loads, play, until } = setUp([still("a"), still("b"), still("c")]);

    play();
    until(9000);

    expect(loads.map(({ at, ms }) => [at, ms])).toEqual([
      [0, 0],
      [2000, 1000],
      [5000, 1000],
    ]);
  });

  it("is over when the last one has been held", () => {
    const { play, player, said, until } = setUp([still("a"), still("b")]);
    play();

    until(4900);
    expect(player.active).toBe(true);
    until(5000);

    expect(player.active).toBe(false);
    expect(said).toEqual([
      "starts",
      "flame lands",
      "surface lands",
      "finished",
    ]);
  });

  it("draws the same points every time", () => {
    const seeds = [0, 1].map(() => {
      const { loads, play, until } = setUp([still("a"), still("b")]);
      play();
      until(3000);
      return loads.map(({ seed }) => seed);
    });

    expect(seeds[0]).toEqual(seeds[1]);
    expect(seeds[0][0]).not.toBe(seeds[0][1]);
  });

  it("glides to the saved view, and frames a scene that has none", () => {
    const { glides, loads, play, until } = setUp([
      still("a"),
      step("b", {}, {}),
      still("c"),
    ]);

    play();
    until(6000);

    expect(loads.map(({ fit }) => fit)).toEqual([false, true, false]);
    expect(glides.camera).toEqual([0, 1000]);
  });

  it("glides to a saved 4D view as well, and has it ready for the landing", () => {
    const fourD = {
      pair: {
        p: [1, 0, 0, 0] as [number, number, number, number],
        q: [1, 0, 0, 0] as [number, number, number, number],
      },
      sliceOn: false,
      sliceCenter: 0,
    };
    const { glides, hints, play, until } = setUp([
      still("a"),
      step("b", {}, { camera: CAMERA, fourD } as never),
    ]);

    play();
    until(2500);

    expect(glides.fourD).toEqual([1000]);
    expect(hints.armPose.mock.calls).toEqual([
      [null],
      [expect.objectContaining({ sliceCenter: 0 })],
    ]);
  });

  it("ends where a keyframe cannot be read", () => {
    const { play, player, said, until } = setUp([
      still("a"),
      step("b", { encoded: "damaged" }),
    ]);

    play();
    until(2500);

    expect(player.active).toBe(false);
    // Nobody did anything: no word about it.
    expect(said.at(-1)).toBe("stopped false");
  });

  it("ends when the user stops it, or wishes for less motion", () => {
    const stopped = setUp([still("a"), still("b")]);
    stopped.play();
    stopped.playback.stop({ notify: true });
    expect(stopped.said.at(-1)).toBe("stopped true");
    expect(stopped.player.active).toBe(false);

    const calmed = setUp([still("a"), still("b")]);
    calmed.play();
    calmed.app.reducedMotion = true;
    calmed.until(2100);
    expect(calmed.said.at(-1)).toBe("stopped false");
    expect(calmed.loads).toHaveLength(1);
  });
});

describe("a keyframe in a renderer", () => {
  it("is held from when its picture is finished", () => {
    const { enter, hints, loads, play, playback, until } = setUp([
      still("a", "solid"),
      still("b"),
    ]);
    play();
    expect(hints.mode).toBe("solid");
    enter();

    until(30_000);
    expect(loads).toHaveLength(1);
    playback.pictureFinished("solid");
    until(31_900);
    expect(loads).toHaveLength(1);
    until(32_000);

    expect(loads).toHaveLength(2);
  });

  it("draws the same noise every time: its seed is the leg's", () => {
    const { hints, loads, play } = setUp([still("a", "flame")]);
    play();
    expect(hints.seeds).toEqual([loads[0].seed]);
  });

  it("opens its renderer, where one that the user opens ends the show", () => {
    const { enter, play, playback, player, said } = setUp([
      still("a", "flame"),
      still("b"),
    ]);
    play();
    playback.rendererOpens();
    enter();
    expect(player.active).toBe(true);
    playback.pictureFinished("flame");

    playback.rendererOpens();

    expect(player.active).toBe(false);
    // The user looks at the button that opened it.
    expect(said.at(-1)).toBe("stopped false");
  });

  it("is not waited for any longer when its renderer has gone", () => {
    const { app, enter, loads, play, playback, until } = setUp([
      still("a", "flame"),
      still("b"),
    ]);
    play();
    enter();
    until(5000);
    app.state = setRenderMode(app.state, "points");

    playback.pointsShown();
    until(7000);

    expect(loads).toHaveLength(2);
  });

  it.each<[string, (s: ReturnType<typeof setUp>) => void]>([
    ["its cloud has not landed yet", () => undefined],
    [
      "Surface still asks for the graphics card",
      ({ app, hints }) => {
        hints.mode = null;
        app.opening = true;
      },
    ],
  ])("is waited for in Points while %s", (_, meanwhile) => {
    const run = setUp([still("a", "surface"), still("b")]);
    run.play();
    meanwhile(run);

    run.playback.pointsShown();
    run.until(9000);

    expect(run.loads).toHaveLength(1);
  });
});

describe("continuous motion", () => {
  it.each(["flame", "surface"] as const)(
    "starts in %s when the first keyframe has been drawn",
    (mode) => {
      const { enter, play, playback, said, until } = setUp([
        moving("a", mode),
        moving("b", mode),
      ]);
      play();
      enter();
      until(700);
      expect(said).toEqual(["starts"]);

      playback.pictureFinished(mode);

      expect(said).toEqual(["starts", `${mode} starts 0 at 700`]);
    },
  );

  it.each(["flame", "surface"] as const)(
    "morphs in %s from one keyframe of the block to the next",
    (mode) => {
      const { enter, loads, play, playback, said, until } = setUp([
        moving("a", mode),
        moving("b", mode),
      ]);
      play();
      enter();
      playback.pictureFinished(mode);

      until(2000);

      expect(said.at(-1)).toBe(`${mode} morphs in 1000`);
      // Nothing is loaded, and nothing waited for.
      expect(loads).toHaveLength(1);
      until(4900);
      expect(said.at(-1)).toBe(`${mode} morphs in 1000`);
      until(5000);
      expect(said.at(-1)).toBe("finished");
    },
  );

  it("gives both renderers every frame, after the legs that are due", () => {
    const { enter, play, playback, said, ticks, until } = setUp([
      moving("a", "flame"),
      moving("b", "flame"),
    ]);
    play();
    enter();
    playback.pictureFinished("flame");
    until(1900);
    ticks.mockImplementation((name, now) => {
      said.push(`${name} at ${now}`);
    });

    until(2000);

    expect(said.slice(-3)).toEqual([
      "flame morphs in 1000",
      "flame at 2000",
      "surface at 2000",
    ]);
  });

  it("is only for marked keyframes", () => {
    const { enter, play, playback, said } = setUp([still("a", "flame")]);
    play();
    enter();

    playback.pictureFinished("flame");

    expect(said).toEqual(["starts"]);
  });

  it("is over with the block's last keyframe, and with the show", () => {
    const { ends, enter, play, playback, until } = setUp([
      moving("a", "flame"),
      still("b"),
      still("c"),
    ]);
    play();
    enter();
    playback.pictureFinished("flame");
    ends.mockClear();

    until(2000);
    expect(ends.mock.calls).toEqual([["flame"], ["surface"]]);
    ends.mockClear();
    playback.stop();

    expect(ends.mock.calls).toEqual([["flame"], ["surface"]]);
  });

  it("does not start any more once it was ended", () => {
    const { enter, play, playback, said } = setUp([moving("a", "flame")]);
    play();
    enter();
    playback.endMotion();

    playback.pictureFinished("flame");

    expect(said).toEqual(["starts"]);
  });

  it("does not start over when the schedule waits for another picture of it", () => {
    const { enter, play, playback, player, said } = setUp([
      moving("a", "surface"),
    ]);
    play();
    enter();
    playback.pictureFinished("surface");
    player.hold();

    playback.pictureFinished("surface");

    expect(said).toEqual(["starts", "surface starts 0 at 0"]);
  });

  it("goes on only with the picture that Surface was waited for", () => {
    const { app, enter, play, playback, player } = setUp([
      still("a", "surface"),
    ]);
    play();
    enter();
    app.drew = false;

    playback.pictureFinished("surface");
    expect(player.holding).toBe(true);
    app.drew = true;
    playback.pictureFinished("surface");

    expect(player.holding).toBe(false);
  });

  it("does not start for a keyframe that nobody waits for any more", () => {
    const { enter, play, playback, player, said } = setUp([
      moving("a", "flame"),
    ]);
    play();
    enter();
    player.resume();

    playback.pictureFinished("flame");

    expect(said).toEqual(["starts"]);
  });

  it("starts again from a keyframe where a leg broke off", () => {
    const { enter, play, playback, player, said, until } = setUp([
      moving("a", "surface"),
      moving("b", "surface"),
    ]);
    play();
    enter();
    playback.pictureFinished("surface");
    until(2500);
    playback.restartMotion(1);
    player.hold();
    until(2600);

    playback.pictureFinished("surface");

    expect(said.at(-1)).toBe("surface starts 1 at 2600");
  });
});

describe("a leg inside a block that cannot morph", () => {
  /** Two moving keyframes, up to the leg between them, which dips. */
  const dipping = (
    b: Partial<TimelineStep> = {},
    more: TimelineStep[] = [],
  ) => {
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    const run = setUp([
      moving("a", "surface"),
      { ...moving("b", "surface"), ...b },
      ...more,
    ]);
    run.play();
    run.enter();
    run.playback.pictureFinished("surface");
    run.app.refusal = "another floor";
    return run;
  };
  afterEach(() => vi.restoreAllMocks());

  it("fades out while the scene cuts in behind, and fades in when that is drawn", () => {
    const { app, enter, hints, loads, playback, until, veil } = dipping();
    until(2000);
    expect(loads.at(-1)).toMatchObject({ at: 2000, ms: 0 });
    until(2200);
    expect(veil()).toEqual([0.65, 1]);
    // Nothing to see while the cloud is on its way, nor while Surface asks for
    // the graphics card, nor while it draws.
    until(3500);
    expect(veil()).toEqual([0, 1]);
    hints.mode = null;
    app.opening = true;
    until(5000);
    expect(veil()).toEqual([0, 1]);
    app.opening = false;
    hints.mode = "surface";
    enter();
    until(6000);
    expect(veil()).toEqual([0, 1]);

    playback.pictureFinished("surface");
    until(6300);
    expect(veil()).toEqual([0, 0.35]);
    until(6500);

    expect(veil()).toBeNull();
    expect(playback.dips).toBe(false);
  });

  it("is held, and moves, from the dip's end", () => {
    const { enter, playback, player, said, until } = dipping({ morphMs: 1050 });
    until(2000);
    enter();
    until(2200);

    playback.pictureFinished("surface");
    until(3100);

    // The end of its time, however early it was drawn, and whichever frame
    // comes next.
    expect(said.at(-1)).toBe("surface starts 1 at 3050");
    until(5000);
    expect(player.active).toBe(true);
    until(5050);
    expect(player.active).toBe(false);
  });

  it("moves before the next leg sets out from it at the same instant", () => {
    const { app, enter, playback, said, until } = dipping({ holdMs: 0 }, [
      moving("c", "surface"),
    ]);
    until(2000);
    enter();
    app.refusal = null;

    playback.pictureFinished("surface");
    until(3000);

    expect(said.slice(-2)).toEqual([
      "surface starts 1 at 3000",
      "surface morphs in 1000",
    ]);
  });

  it("is not ready when a renderer is that the user has opened meanwhile", () => {
    const { app, hints, playback, player, until, veil } = dipping();
    until(2000);
    hints.mode = null;
    app.state = setRenderMode(app.state, "flame");
    until(2100);

    playback.pictureFinished("flame");

    // The schedule goes on with what is there.
    expect(player.holding).toBe(false);
    until(3000);
    expect(veil()).toBeNull();
    until(4100);
    expect(player.active).toBe(false);
  });

  it("starts from the bare backdrop where no picture is there to fade", () => {
    const { app, until, veil } = dipping();
    app.picture = false;
    until(2000);
    expect(veil()).toEqual([0, 1]);
    until(2050);
    expect(veil()).toEqual([0, 1]);
  });

  it("fades in on what is there when its renderer has gone", () => {
    const { app, enter, said, until, veil } = dipping();
    until(2000);
    enter();
    until(3000);
    app.state = setRenderMode(app.state, "points");

    until(3200);
    expect(veil()).toEqual([0, 0.9]);
    until(3700);

    expect(veil()).toBeNull();
    // Nothing is there to move.
    expect(said.at(-1)).toBe("surface starts 0 at 0");
  });

  it("does not leave the veil behind when the show stops", () => {
    const { playback, until, veil } = dipping();
    until(2300);
    playback.stop();
    expect(veil()).toBeNull();
  });
});

describe("getting ready for a run", () => {
  it("keeps what the keyframes need until the run is over", async () => {
    const { playback, player, release, until } = setUp([still("a")]);

    await playback.toggle();
    expect(player.active).toBe(true);
    until(1000);
    expect(release).not.toHaveBeenCalled();
    until(2100);

    expect(release).toHaveBeenCalledTimes(1);
  });

  it.each<[string, (s: ReturnType<typeof setUp>) => void]>([
    ["the timeline is empty", ({ app }) => (app.steps = [])],
    ["less motion is wished for", ({ app }) => (app.reducedMotion = true)],
    ["a clip is being made", ({ app }) => (app.exporting = true)],
  ])("asks for nothing while %s", async (_, set) => {
    const run = setUp([still("a")]);
    set(run);

    expect(await run.playback.prepare()).toBe(false);

    expect(run.app.meshes).not.toHaveBeenCalled();
  });

  it.each<[string, (s: ReturnType<typeof setUp>) => void]>([
    ["has another keyframe", ({ app }) => (app.steps = [still("b")])],
    ["is empty", ({ app }) => (app.steps = [])],
    ["plays already", ({ playback }) => playback.start()],
    ["becomes a clip", ({ app }) => (app.exporting = true)],
  ])("gives it up when the timeline %s by then", async (_, meanwhile) => {
    const run = setUp([still("a")]);
    const ready = run.playback.prepare();
    meanwhile(run);

    expect(await ready).toBe(false);

    expect(run.release).toHaveBeenCalledTimes(1);
  });

  it("gives it up when something is missing", async () => {
    const { app, playback, player } = setUp([still("a")]);
    app.meshes.mockResolvedValue(null);
    await playback.toggle();
    expect(player.active).toBe(false);
  });

  it("lets go of it when nothing plays after all, but not under a run", async () => {
    const { playback, release } = setUp([still("a")]);
    await playback.prepare();
    playback.letGo();
    expect(release).toHaveBeenCalledTimes(1);

    await playback.toggle();
    playback.letGo();
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("is what the button does, which stops a run as well", async () => {
    const { playback, player, said } = setUp([still("a")]);
    await playback.toggle();
    await playback.toggle();
    expect(player.active).toBe(false);
    // The user looks at that button.
    expect(said.at(-1)).toBe("stopped false");
  });
});

describe("what a run plays", () => {
  it("is another one after any change that shows", () => {
    const { app, playback } = setUp([still("a")]);
    const before = playback.signature();
    const after = [
      step("a", { holdMs: 1 }),
      step("a", { morphMs: 1 }),
      step("a", { mode: "flame" }),
      step("a", {}, {}),
    ].map((changed) => {
      app.steps = [changed];
      return playback.signature();
    });

    expect(new Set([before, ...after]).size).toBe(5);
    app.steps = [step("a", { thumbnail: "new" })];
    expect(playback.signature()).toBe(before);
  });
});

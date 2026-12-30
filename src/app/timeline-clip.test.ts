import type { ClipSource } from "./offline-export";
import type { RenderMode } from "./state-model";
import { TimelineClip } from "./timeline-clip";
import type { TimelineStep } from "./timeline";

const step = (change: Partial<TimelineStep> = {}): TimelineStep => ({
  id: "a",
  encoded: "a scene",
  thumbnail: "",
  holdMs: 1000,
  morphMs: 2000,
  ...change,
});

/** An app with a timeline of two keyframes, 4 s long: a hold, a leg, a hold. */
function setUp({ makes = true } = {}) {
  const app = {
    canEncode: true,
    canPrepare: true,
    /** What happened, in order. */
    log: [] as string[],
    mode: "points" as RenderMode,
    opening: false,
    player: { active: false, holding: false },
    recording: false,
    signature: "as planned",
    source: null as ClipSource | null,
    steps: [step(), step()],
    tookStep: false,
    toasts: [] as string[],
    /** Ends the clip that is being made. */
    finish: () => {},
  };
  const note = (what: string) => () => void app.log.push(what);
  const later = (what: string) => async () => {
    await Promise.resolve();
    app.log.push(what);
  };
  const clip: TimelineClip = new TimelineClip({
    clips: {
      make: (source) => {
        app.source = source;
        if (!makes) return Promise.resolve(false);
        return new Promise((resolve) => {
          app.finish = () => {
            source.end();
            resolve(true);
          };
        });
      },
    },
    playback: {
      prepare: () => Promise.resolve(app.canPrepare),
      signature: () => app.signature,
      start: () => {
        app.player.active = true;
        app.log.push("the show starts");
      },
      stop: () => {
        app.log.push("the show is told to stop");
        if (!app.player.active) return;
        app.player.active = false;
        clip.showStopped();
      },
      letGo: note("the scenes are let go"),
    },
    player: app.player,
    timeline: {
      all: () => app.steps,
      get size() {
        return app.steps.length;
      },
    },
    recorder: {
      get recording() {
        return app.recording;
      },
      stop: () => {
        app.recording = false;
        app.log.push("the recorder stops");
      },
      toggle: () => {
        app.recording = !app.recording;
        app.log.push("the recorder is switched");
      },
    },
    renderProgress: {
      changed: note("whoever waits is woken"),
      redrawn: async (mode, gone) => {
        await Promise.resolve();
        app.log.push(`${mode} is redrawn, ${gone() ? "gone" : "still there"}`);
        return true;
      },
    },
    flame: { tookStep: () => app.tookStep },
    ui: {
      flashToast: (text) => app.toasts.push(text),
      setTimelineExportProgress: (text) =>
        app.log.push(`the button: ${text ?? "as ever"}`),
    },
    canEncode: () => app.canEncode,
    mode: () => app.mode,
    surfaceOpening: () => app.opening,
    move: (now) => app.log.push(`move to ${String(now)}`),
    cloudLanded: later("the cloud has landed"),
    applyCamera: note("the camera is applied"),
    settle: async (now) => {
      await Promise.resolve();
      app.log.push(`all is ready for ${String(now)}`);
    },
    draw: async (now) => {
      await Promise.resolve();
      app.log.push(`draw ${String(now)}`);
    },
    solidStatus: () => "a third of the samples",
  });
  /** Press the button, and get to where the clip is being made. */
  const begin = async () => {
    void clip.toggle();
    await settled();
    const { source } = app;
    if (source === null) throw new Error("no clip is being made");
    expect(source.wanted()).toBe(true);
    source.begin();
    return source;
  };
  return { app, begin, clip };
}
const settled = () => new Promise((resolve) => setTimeout(resolve));

describe("a clip of the timeline, frame by frame", () => {
  it("is as long as the timeline, at the rate that was chosen", async () => {
    const { app, begin, clip } = setUp();
    expect(clip.rate).toBe(30);
    clip.rate = 24;
    expect(await begin()).toMatchObject({
      fps: 24,
      maxFrames: 120 * 24,
      seconds: 4,
      totalFrames: 4 * 24,
    });
    expect(app.toasts).toEqual(["Exporting frame-exact clip…"]);
    expect(app.log).toEqual(["the show starts"]);
  });

  it("plans a frame for the last part of a second as well", async () => {
    const { app, begin, clip } = setUp();
    app.steps = [step({ holdMs: 1001 })];
    clip.rate = 10;
    expect((await begin()).totalFrames).toBe(11);
  });

  it("has one frame at least", async () => {
    const { app, begin } = setUp();
    app.steps = [step({ holdMs: 0 })];
    expect((await begin()).totalFrames).toBe(1);
  });

  it("says before it that the end of a long one will be missing", async () => {
    const { app, begin } = setUp();
    app.steps = [step({ holdMs: 60_000 }), step({ holdMs: 60_000 })];
    expect(await begin()).toMatchObject({
      maxFrames: 3600,
      seconds: 120,
      totalFrames: 3600,
    });
    expect(app.toasts[0]).toBe("Clips cap at 2:00 — the end will be cut off");
  });

  it("does not say so of one that just fits", async () => {
    const { app, begin } = setUp();
    app.steps = [step({ holdMs: 60_000 }), step({ holdMs: 58_000 })];
    expect((await begin()).totalFrames).toBe(3600);
    expect(app.toasts).toEqual(["Exporting frame-exact clip…"]);
  });

  it("keeps the rate within what the slider has", () => {
    const { clip } = setUp();
    clip.rate = 0;
    expect(clip.rate).toBe(1);
    clip.rate = 24.6;
    expect(clip.rate).toBe(25);
    clip.rate = 1000;
    expect(clip.rate).toBe(60);
  });

  it("is not begun when the show has no leg to play", async () => {
    const { app, clip } = setUp();
    app.canPrepare = false;
    await clip.toggle();
    expect(clip.busy).toBe(false);
    expect([app.source, app.log, app.toasts]).toEqual([null, [], []]);
  });

  it("is busy from the button to the file, and drives the page in between", async () => {
    const { app, begin, clip } = setUp();
    void clip.toggle();
    await settled();
    expect([clip.busy, clip.drives]).toEqual([true, false]);
    app.source?.begin();
    expect([clip.busy, clip.drives]).toEqual([true, true]);

    app.finish();
    await settled();

    expect([clip.busy, clip.drives]).toEqual([false, false]);
    expect(app.log.at(-1)).toBe("the scenes are let go");
    // And another one can be made.
    app.player.active = false;
    await begin();
    expect(clip.busy).toBe(true);
  });

  it("ends when the button is pressed again", async () => {
    const { app, begin, clip } = setUp();
    const source = await begin();
    expect(source.running()).toBe(true);
    await clip.toggle();
    expect(source.running()).toBe(false);
    // It may be waiting for a picture, which it does not need any more.
    expect(app.log).toContain("whoever waits is woken");
    expect(source.complete(20)).toBe(false);
  });

  it("ends the show when something else ends it", async () => {
    const { app, begin } = setUp();
    const source = await begin();
    source.stop();
    expect(app.player.active).toBe(false);
  });

  it("is complete only when the show came to its end", async () => {
    const { app, begin, clip } = setUp();
    const source = await begin();
    expect(source.complete(120)).toBe(false);
    clip.showFinished();
    expect(source.complete(119)).toBe(true);
    // The file says it, once it is there.
    expect(app.toasts).toEqual(["Exporting frame-exact clip…"]);
  });

  it.each([
    [
      "a show began meanwhile",
      { player: { active: true, holding: false } },
      "Export abandoned — playback already started",
    ],
    [
      "the last keyframe was removed",
      { steps: [], signature: "nothing" },
      "Export abandoned — the timeline is empty",
    ],
    [
      "a keyframe was changed",
      { signature: "another" },
      "Export abandoned — the timeline changed",
    ],
  ])("is given up, and says so, if %s", async (_, change, says) => {
    const { app, clip } = setUp();
    void clip.toggle();
    await settled();
    if ("player" in change) app.player.active = true;
    if ("steps" in change) app.steps = [];
    if ("signature" in change) app.signature = change.signature;
    expect(app.source?.wanted()).toBe(false);
    expect(app.toasts).toEqual([says]);
  });

  it("gets each frame ready before it is drawn", async () => {
    const { app, begin } = setUp();
    const source = await begin();
    app.log.length = 0;
    await source.stepFrame(500);
    await source.renderFrame(500);
    expect(app.log).toEqual([
      "move to 500",
      "the cloud has landed",
      "the camera is applied",
      "all is ready for 500",
      "draw 500",
    ]);
  });

  it("leaves a Flame its camera, and waits for the picture of a block that moved", async () => {
    const { app, begin } = setUp();
    const source = await begin();
    app.mode = "flame";
    app.log.length = 0;
    await source.stepFrame(500);
    expect(app.log).not.toContain("the camera is applied");
    expect(app.log).not.toContain("flame is redrawn, still there");

    app.tookStep = true;
    await source.stepFrame(533);
    expect(app.log.at(-1)).toBe("flame is redrawn, still there");
    app.mode = "points";
    await source.stepFrame(566);
    expect(app.log.at(-1)).toBe("flame is redrawn, gone");
    app.mode = "flame";
    app.player.active = false;
    await source.stepFrame(600);
    expect(app.log.at(-1)).toBe("flame is redrawn, gone");
  });

  it("stands still while a keyframe's picture is drawn, not while its cloud comes", async () => {
    const { app, begin } = setUp();
    const source = await begin();
    expect(source.renderParked()).toBe(false);
    app.player.holding = true;
    // The morph to it is part of the clip.
    expect(source.renderParked()).toBe(false);
    // Surface asks for the graphics card, and shows points until it knows.
    app.opening = true;
    expect(source.renderParked()).toBe(true);
    app.opening = false;
    app.mode = "surface";
    expect(source.renderParked()).toBe(true);
    app.player.holding = false;
    expect(source.renderParked()).toBe(false);
  });

  it("says how far Solid is with its picture, and only then", async () => {
    const { app, begin, clip } = setUp();
    app.mode = "solid";
    clip.solidWorks();
    expect(app.log).toEqual([]);

    const source = await begin();
    app.log.length = 0;
    clip.solidWorks();
    expect(app.log).toEqual(["the button: waiting · a third of the samples"]);
    expect(source.detail?.()).toBe("a third of the samples");

    app.mode = "flame";
    clip.solidWorks();
    expect(app.log).toHaveLength(1);
    expect(source.detail?.()).toBeUndefined();
  });
});

describe("a clip of the timeline, filmed as it plays", () => {
  const filmed = async (change: object = { canEncode: false }) => {
    const it = setUp();
    Object.assign(it.app, change);
    await it.clip.toggle();
    return it;
  };

  it("ends with the show", async () => {
    const { app, clip } = await filmed();
    expect(app.source).toBeNull();
    expect(app.log).toEqual(["the show starts", "the recorder is switched"]);
    // The page goes on by itself.
    expect([clip.busy, clip.drives]).toEqual([false, false]);
    clip.showFinished();
    expect(app.recording).toBe(false);
    expect(app.toasts).toEqual(["Timeline finished — saving clip"]);
  });

  it("ends with a show that is stopped", async () => {
    const { app, clip } = await filmed();
    clip.showStopped();
    expect(app.recording).toBe(false);
    clip.showStopped();
    expect(
      app.log.filter((what) => what === "the recorder stops"),
    ).toHaveLength(1);
  });

  it("is what a recording becomes that runs already", async () => {
    const { app, clip } = await filmed({ recording: true });
    expect(app.source).toBeNull();
    expect(app.log).toEqual(["the show starts"]);
    clip.showFinished();
    expect(app.recording).toBe(false);
  });

  it("is only a show again when the recording has ended by itself", async () => {
    const { app, clip } = await filmed();
    app.recording = false;
    clip.recordingEnded();
    clip.showFinished();
    expect(app.log).not.toContain("the recorder stops");
    expect(app.toasts).toEqual(["Timeline finished"]);
  });

  it("is the way out where no encoder takes the canvas", async () => {
    const { app, clip } = setUp({ makes: false });
    await clip.toggle();
    expect(app.toasts).toEqual([
      "Frame-exact export unavailable — recording live",
    ]);
    expect(app.recording).toBe(true);
    expect(clip.busy).toBe(false);
  });
});

describe("a show without a clip", () => {
  it("says when it is over, and touches no recording", () => {
    const { app, clip } = setUp();
    app.recording = true;
    clip.showStopped();
    clip.showFinished();
    expect(app.recording).toBe(true);
    expect(app.toasts).toEqual(["Timeline finished"]);
  });
});

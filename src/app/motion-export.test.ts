import {
  clipRate,
  fixedClipRate,
  MOTION_CLIP_DEFAULT_SECONDS,
  MOTION_CLIP_MAX_SECONDS,
  MOTION_CLIP_MIN_SECONDS,
  MOTION_EXPORT_FPS,
  MotionClip,
  motionClipFrameCount,
  resolveMotionClip,
} from "./motion-export";
import type { ClipSource } from "./offline-export";
import type { RenderMode } from "./state";

describe("clipRate", () => {
  it("is what the slider can have, whatever the page says", () => {
    expect([-1, 0, 1, 24.4, 24.6, 60, 1000].map(clipRate)).toEqual([
      1, 1, 1, 24, 25, 60, 60,
    ]);
  });
});

describe("the rate that the page's address asks for", () => {
  it("is one that the slider could have", () => {
    expect(["1", "2", "60"].map(fixedClipRate)).toEqual([1, 2, 60]);
  });

  it("is none if there is no rate in it", () => {
    for (const raw of [null, "", "abc", "0", "61", "-2"])
      expect(fixedClipRate(raw)).toBeNull();
  });
});

describe("resolveMotionClip", () => {
  it("records the tumble in a non-flat Flame session", () => {
    expect(resolveMotionClip("flame", true)).toEqual({
      ok: true,
      kind: "tumble",
    });
  });

  it("records the tumble in a non-flat Surface session", () => {
    expect(resolveMotionClip("surface", true)).toEqual({
      ok: true,
      kind: "tumble",
    });
  });

  it("records the auto-orbit turntable in a flat Flame session", () => {
    expect(resolveMotionClip("flame", false)).toEqual({
      ok: true,
      kind: "orbit",
    });
  });

  it("records the auto-orbit turntable in a flat Surface session", () => {
    expect(resolveMotionClip("surface", false)).toEqual({
      ok: true,
      kind: "orbit",
    });
  });

  it("records the auto-orbit turntable in a flat Solid session", () => {
    expect(resolveMotionClip("solid", false)).toEqual({
      ok: true,
      kind: "orbit",
    });
  });

  it("records the tumble in a non-flat Solid session", () => {
    expect(resolveMotionClip("solid", true)).toEqual({
      ok: true,
      kind: "tumble",
    });
  });

  it("refuses Points with the enter-a-render-mode reason", () => {
    const plan = resolveMotionClip("points", true);
    expect(plan.ok).toBe(false);
    if (!plan.ok) expect(plan.reason).toMatch(/Flame, Solid or Surface/);
  });

  it("refuses Points symmetrically in both dimensions", () => {
    expect(resolveMotionClip("points", false).ok).toBe(false);
  });
});

describe("motionClipFrameCount", () => {
  it("ceil-rounds the authored duration × fps", () => {
    // 2.1s at 30fps is 63 frames exactly; a fractional duration rounds up
    // so the clip is never SHORTER than authored.
    expect(motionClipFrameCount(2.1, 30, 1000)).toBe(63);
    expect(motionClipFrameCount(1.01, 30, 1000)).toBe(31);
  });

  it("caps at the recorder-parity frame budget", () => {
    expect(motionClipFrameCount(MOTION_CLIP_MAX_SECONDS, 30, 900)).toBe(900);
  });

  it("never underflows or returns negative on a degenerate duration", () => {
    expect(motionClipFrameCount(0, 30, 900)).toBe(0);
    expect(motionClipFrameCount(-5, 30, 900)).toBe(0);
  });

  it("fits the default clip inside the slider domain at 30fps", () => {
    const frames = motionClipFrameCount(
      MOTION_CLIP_DEFAULT_SECONDS,
      MOTION_EXPORT_FPS,
      Number.MAX_SAFE_INTEGER,
    );
    expect(frames).toBe(MOTION_CLIP_DEFAULT_SECONDS * MOTION_EXPORT_FPS);
    expect(MOTION_CLIP_MIN_SECONDS).toBeLessThan(MOTION_CLIP_DEFAULT_SECONDS);
    expect(MOTION_CLIP_DEFAULT_SECONDS).toBeLessThan(MOTION_CLIP_MAX_SECONDS);
  });
});

describe("MotionClip", () => {
  /** An app that draws `mode`, with a view that is only an angle. */
  function setUp({
    fixedRate = null,
    fourD = false,
    makes = true,
    mode = "flame",
  }: {
    fixedRate?: number | null;
    fourD?: boolean;
    makes?: boolean;
    mode?: RenderMode;
  } = {}) {
    const app = {
      angle: 0,
      canEncode: true,
      drawn: true,
      fourD,
      grabbed: false,
      held: false,
      /** What happened, in order. */
      log: [] as string[],
      mode,
      source: null as ClipSource | null,
      timelineBusy: false,
      toasts: [] as string[],
      /** The picture that a frame waits for comes, or never does. */
      redrawn: true,
      /** Ends the clip that is being made. */
      finish: () => {},
    };
    const note = (what: string) => () => void app.log.push(what);
    const clip = new MotionClip({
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
      renderProgress: {
        changed: note("whoever waits is woken"),
        redrawn: async (of, gone) => {
          await Promise.resolve();
          app.log.push(`${of} is redrawn${gone() ? ", or gone" : ""}`);
          return app.redrawn;
        },
      },
      ui: {
        flashToast: (text) => app.toasts.push(text),
        setRecordMotionState: () => {},
      },
      canEncode: () => app.canEncode,
      fixedRate,
      mode: () => app.mode,
      fourD: () => app.fourD,
      scale: () => 2,
      timelineBusy: () => app.timelineBusy,
      takeView: note("the view is the clip's"),
      holdSurface: (held) => {
        app.held = held;
      },
      grabbed: () => app.grabbed,
      circle: (seconds) => {
        app.angle += seconds;
        app.log.push(`circle for ${seconds.toFixed(3)} s`);
      },
      tumble: (seconds) => {
        app.angle += seconds;
        app.log.push(`tumble for ${seconds.toFixed(3)} s`);
      },
      applyCamera: () => {},
      view: (kind) => ({ angle: app.angle, kind }),
      sendView: (kind) => app.log.push(`the ${kind}'s view is sent`),
      placeSlice: note("the slice is placed"),
      settle: async () => {
        await Promise.resolve();
        app.log.push("the background is drawn");
      },
      surfaceDrawn: () => app.drawn,
      drawSurface: async () => {
        await Promise.resolve();
        app.log.push("Surface draws");
      },
      paint: note("paint"),
    });
    /** Press the button, and get to the first frame. */
    const begin = () => {
      void clip.toggle();
      const { source } = app;
      if (source === null) throw new Error("no clip is being made");
      expect(source.wanted()).toBe(true);
      source.begin();
      app.log.length = 0;
      return source;
    };
    /** Make the frame at `now`: what was done for it. */
    const frame = async (source: ClipSource, now = 0) => {
      app.log.length = 0;
      await source.stepFrame(now);
      if (source.running()) await source.renderFrame(now);
      return [...app.log];
    };
    return { app, begin, clip, frame };
  }

  it("has the length, the rate and the size that were chosen", () => {
    const { begin, clip } = setUp();
    clip.seconds = 5;
    clip.rate = 24;
    expect([clip.seconds, clip.rate, clip.frames]).toEqual([5, 24, 120]);
    expect(begin()).toMatchObject({
      fps: 24,
      maxFrames: 120,
      scale: 2,
      seconds: 5,
      totalFrames: 120,
    });
  });

  it("obeys the rate in the page's address, whatever the slider says", () => {
    const { begin, clip } = setUp({ fixedRate: 2 });
    clip.rate = 24;
    expect(clip.frames).toBe(MOTION_CLIP_DEFAULT_SECONDS * 2);
    expect(begin().fps).toBe(2);
    // The slider still shows its own.
    expect(clip.rate).toBe(24);
  });

  it("takes the view from whatever else moves it", () => {
    const { app, clip } = setUp();
    void clip.toggle();
    expect(app.log).toEqual([]);
    app.source?.begin();
    expect(app.log).toEqual(["the view is the clip's"]);
  });

  it("circles a flat scene in Flame, a new picture for each frame", async () => {
    const { begin, frame } = setUp();
    const source = begin();
    const all = [
      "circle for 0.033 s",
      "the orbit's view is sent",
      "the background is drawn",
      "flame is redrawn",
      "paint",
    ];
    expect(await frame(source)).toEqual(all);
    expect(await frame(source)).toEqual(all);
  });

  it("turns a 4D scene in Flame and in Solid", async () => {
    for (const mode of ["flame", "solid"] as const) {
      const { begin, frame } = setUp({ fourD: true, mode });
      expect(await frame(begin())).toEqual([
        "tumble for 0.033 s",
        "the tumble's view is sent",
        "the background is drawn",
        `${mode} is redrawn`,
        "paint",
      ]);
    }
  });

  it("only paints a flat Solid again, whose picture is good from everywhere", async () => {
    const { begin, frame } = setUp({ mode: "solid" });
    expect(await frame(begin())).toEqual([
      "circle for 0.033 s",
      "the background is drawn",
      "paint",
    ]);
  });

  it("has Surface draw for each frame, and holds it meanwhile", async () => {
    const { app, begin, frame } = setUp({ mode: "surface" });
    const source = begin();
    expect(app.held).toBe(true);
    expect(await frame(source)).toEqual([
      "circle for 0.033 s",
      "the background is drawn",
      "Surface draws",
    ]);
    app.finish();
    expect(app.held).toBe(false);
  });

  it("moves the slice of a 4D Surface before it draws", async () => {
    const { begin, frame } = setUp({ fourD: true, mode: "surface" });
    expect(await frame(begin())).toEqual([
      "tumble for 0.033 s",
      "the slice is placed",
      "the background is drawn",
      "Surface draws",
    ]);
  });

  it("shows the points until Surface has drawn for the first time", async () => {
    const { app, begin, frame } = setUp({ mode: "surface" });
    app.drawn = false;
    expect((await frame(begin())).at(-1)).toBe("paint");
  });

  it("does not hold Surface for a clip of another renderer", () => {
    const { app, begin } = setUp();
    begin();
    expect(app.held).toBe(false);
  });

  it("does not wait for a picture of the view that it has", async () => {
    const { app, begin, frame } = setUp();
    const source = begin();
    await frame(source);
    app.angle -= 1 / 30;
    expect(await frame(source)).toEqual([
      "circle for 0.033 s",
      "the background is drawn",
      "paint",
    ]);
  });

  it("ends when the button is pressed again, and knows that it is not whole", async () => {
    const { app, begin, clip } = setUp();
    const source = begin();
    expect(source.running()).toBe(true);
    expect(source.complete(239)).toBe(false);
    expect(source.complete(240)).toBe(true);
    await clip.toggle();
    expect(source.running()).toBe(false);
    expect(source.complete(240)).toBe(false);
    // It may be waiting for a picture.
    expect(app.log).toEqual(["whoever waits is woken"]);
    expect(app.toasts).toEqual([]);
  });

  it("ends when something else ends it", () => {
    const { begin } = setUp();
    const source = begin();
    // Each frame waits for its picture itself, so it never stands still.
    expect(source.renderParked()).toBe(false);
    source.stop();
    expect(source.running()).toBe(false);
  });

  it("lets something else have the canvas once its file is written", async () => {
    const { app, begin, clip } = setUp();
    const source = begin();
    const free = vi.fn();
    void clip.giveWay().then(free);
    expect(source.running()).toBe(false);
    await new Promise((resolve) => setTimeout(resolve));
    expect(free).not.toHaveBeenCalled();
    app.finish();
    await new Promise((resolve) => setTimeout(resolve));
    expect(free).toHaveBeenCalled();
    // There is nothing to wait for without a clip.
    await clip.giveWay();
  });

  it("ends when a hand is on the scene, before it moves the view further", async () => {
    const { app, begin, frame } = setUp();
    const source = begin();
    app.grabbed = true;
    expect(await frame(source)).toEqual(["whoever waits is woken"]);
    expect(source.running()).toBe(false);
  });

  it("ends when the picture that it waits for will not come", async () => {
    const { app, begin, frame } = setUp();
    const source = begin();
    app.redrawn = false;
    expect(await frame(source)).not.toContain("paint");
    expect(source.running()).toBe(false);
  });

  it("knows that no picture comes once it is stopped, or its renderer has gone", async () => {
    const { app, begin, clip } = setUp();
    const source = begin();
    await source.stepFrame(0);
    app.mode = "points";
    await source.renderFrame(0);
    expect(app.log).toContain("flame is redrawn, or gone");

    app.mode = "flame";
    app.log.length = 0;
    await source.stepFrame(0);
    clip.stop();
    await source.renderFrame(0);
    expect(app.log).toContain("flame is redrawn, or gone");
  });

  it("is not begun when something stops it before", async () => {
    const { app, clip } = setUp();
    void clip.toggle();
    clip.stop();
    expect(app.source?.wanted()).toBe(false);
    expect(app.toasts).toEqual(["Recording stopped — no frame was finished"]);
    // That was for this one only.
    app.finish();
    await new Promise((resolve) => setTimeout(resolve));
    void clip.toggle();
    expect(app.source?.wanted()).toBe(true);
  });

  it("is begun once when the button is pressed twice", () => {
    const { app, clip } = setUp();
    void clip.toggle();
    const { source } = app;
    void clip.toggle();
    expect(app.source).toBe(source);
    expect(source?.wanted()).toBe(true);
    expect(clip.busy).toBe(true);
  });

  it("is busy until its file is written", async () => {
    const { app, begin, clip } = setUp();
    expect(clip.busy).toBe(false);
    begin();
    expect(clip.busy).toBe(true);
    app.finish();
    await new Promise((resolve) => setTimeout(resolve));
    expect(clip.busy).toBe(false);
    // And the button makes the next one.
    expect(begin().running()).toBe(true);
  });

  it.each([
    [
      "a timeline plays",
      { timelineBusy: true },
      "Another export or playback is running",
    ],
    [
      "there is nothing but points",
      { mode: "points" },
      "Motion clips record a Flame, Solid or Surface render — enter one of those modes first",
    ],
    [
      "this browser cannot encode",
      { canEncode: false },
      "Frame-exact export unavailable in this browser",
    ],
  ])("says why there is none while %s", async (_, change, says) => {
    const { app, clip } = setUp();
    Object.assign(app, change);
    await clip.toggle();
    expect(app.toasts).toEqual([says]);
    expect([app.source, clip.busy]).toEqual([null, false]);
  });

  it("says so when no encoder takes a canvas of this size", async () => {
    const { app, clip } = setUp({ makes: false });
    await clip.toggle();
    expect(app.toasts).toEqual(["No frame-exact encoder for this canvas size"]);
    expect(clip.busy).toBe(false);
  });
});

import {
  ClipNotes,
  realLightClipNote,
  realLightTimelineFrames,
} from "./clip-notes";
import type { MotionKind } from "./motion-export";
import { encodeScene } from "./persist";
import { toSnapshot } from "./scene-snapshot";
import { initialState } from "./state-initial";
import { setSurfaceRealLight } from "./state-renderers";
import type { TimelineStep } from "./timeline";

describe("realLightClipNote", () => {
  it("says how many frames there are and how long they take together", () => {
    expect(realLightClipNote(240, 500)).toBe(
      "240 frames in real light: about 2 min.",
    );
  });

  it("says only how many while no picture has shown what one takes", () => {
    expect(realLightClipNote(240, null)).toBe(
      "240 frames in real light, each one drawn in full.",
    );
  });

  it("speaks of a single frame as one", () => {
    expect(realLightClipNote(1, null)).toBe(
      "1 frame in real light, drawn in full.",
    );
  });
});

describe("realLightTimelineFrames", () => {
  const moving = {
    morphMs: 2000,
    holdMs: 1000,
    mode: "surface",
    motionSpeed: 1,
  } as const;

  it("counts the holds and the legs of a block that moves", () => {
    // The first keyframe is cut to: a hold, then a leg and a hold.
    expect(realLightTimelineFrames([moving, moving], [true, true], 30)).toBe(
      30 + 60 + 30,
    );
  });

  it("counts a leg between the two lights, but not the hold without", () => {
    expect(realLightTimelineFrames([moving, moving], [true, false], 30)).toBe(
      30 + 60,
    );
  });

  it("counts a keyframe that stands still once", () => {
    const still = { morphMs: 2000, holdMs: 1000, mode: "surface" } as const;
    expect(realLightTimelineFrames([still, still], [true, true], 30)).toBe(2);
  });

  it("counts nothing where no keyframe is in Surface", () => {
    const flame = { ...moving, mode: "flame" } as const;
    expect(realLightTimelineFrames([flame, flame], [true, true], 30)).toBe(0);
  });
});

describe("ClipNotes", () => {
  /** A keyframe in Surface that moves on while it is held. */
  const keyframe = (lit: boolean, over: Partial<TimelineStep> = {}) => {
    const state = setSurfaceRealLight(
      initialState(false),
      lit ? {} : undefined,
    );
    const step: TimelineStep = {
      id: "a",
      encoded: encodeScene(toSnapshot(state)),
      thumbnail: "",
      morphMs: 0,
      holdMs: 1000,
      mode: "surface",
      motionSpeed: 1,
      ...over,
    };
    return step;
  };
  function setUp() {
    const app = {
      canvas: { height: 100, width: 200 },
      frames: 240,
      motion: "orbit" as MotionKind,
      motionNote: "?" as string | null,
      rate: 30,
      realLight: true,
      scale: 1,
      steps: [] as TimelineStep[],
      timelineNote: "?" as string | null,
    };
    const notes = new ClipNotes({
      canvas: app.canvas,
      timeline: { all: () => app.steps },
      timelineClip: {
        get rate() {
          return app.rate;
        },
      },
      motionClip: {
        get frames() {
          return app.frames;
        },
      },
      motion: () => app.motion,
      scale: () => app.scale,
      realLight: () => app.realLight,
      show: (motion, timeline) => {
        app.motionNote = motion;
        app.timelineNote = timeline;
      },
    });
    return { app, notes };
  }
  /** A picture of the canvas's size that took so long. */
  const picture = (wallMs: number, realLight = true) => ({
    height: 100,
    realLight: realLight
      ? {
          copyMs: 0,
          viewMs: 0,
          lightMs: 0,
          worstMs: 0,
          worstJob: "",
          fixedMs: 0,
          floorY: null,
        }
      : undefined,
    wallMs,
    width: 200,
  });

  it("says nothing before Surface has drawn in real light", () => {
    const { app, notes } = setUp();
    notes.refresh();
    expect([app.motionNote, app.timelineNote]).toEqual([null, null]);
    notes.pictureDrawn(picture(1000, false));
    expect([app.motionNote, app.timelineNote]).toEqual([null, null]);
  });

  it("goes by what the last picture took", () => {
    const { app, notes } = setUp();
    notes.pictureDrawn(picture(1000));
    // 240 frames of 0.3 s each.
    expect(app.motionNote).toBe("240 frames in real light: about 70 s.");
    app.motion = "tumble";
    notes.refresh();
    expect(app.motionNote).toBe("240 frames in real light: about 2 min.");
    // In the ordinary light there is nothing to say, and none in Points.
    notes.pictureDrawn(picture(1000, false));
    expect(app.motionNote).toBeNull();
    notes.pictureDrawn(picture(1000));
    notes.sessionChanged();
    expect(app.motionNote).toBeNull();
  });

  it("an orbit reuses the expensive lighting of a room, a turn does not", () => {
    const { app, notes } = setUp();
    const still = picture(2928);
    notes.pictureDrawn({
      ...still,
      realLight: {
        ...still.realLight!,
        copyMs: 194,
        viewMs: 222,
        lightMs: 2229,
      },
    });
    expect(app.motionNote).toBe(realLightClipNote(240, 416));
    app.motion = "tumble";
    notes.refresh();
    expect(app.motionNote).toBe(realLightClipNote(240, 1464));
  });
  it("keeps the ordinary orbit estimate when lighting costs little", () => {
    const { app, notes } = setUp();
    const still = picture(1140);
    notes.pictureDrawn({
      ...still,
      realLight: {
        ...still.realLight!,
        copyMs: 192,
        viewMs: 466,
        lightMs: 144,
      },
    });
    expect(app.motionNote).toBe(realLightClipNote(240, 342));
  });

  it("counts with another size of the canvas, and of the clip", () => {
    const { app, notes } = setUp();
    notes.pictureDrawn(picture(1000));
    app.canvas.width = 1000;
    notes.refresh();
    expect(app.motionNote).toBe("240 frames in real light: about 6 min.");
    app.scale = 2;
    notes.refresh();
    expect(app.motionNote).toBe("240 frames in real light: about 24 min.");
  });

  it("counts a timeline's frames, at the screen's own size", () => {
    const { app, notes } = setUp();
    app.steps = [keyframe(true)];
    notes.timelineChanged();
    expect(app.timelineNote).toBe(
      "30 frames in real light, each one drawn in full.",
    );
    app.rate = 60;
    app.scale = 4;
    notes.pictureDrawn(picture(4000));
    // 60 frames of 2 s each.
    expect(app.timelineNote).toBe("60 frames in real light: about 2 min.");
  });

  it("says nothing of a timeline that has none, or cannot have it here", () => {
    const { app, notes } = setUp();
    app.steps = [keyframe(false), keyframe(true, { mode: "flame" })];
    notes.timelineChanged();
    expect(app.timelineNote).toBeNull();

    app.steps = [keyframe(true)];
    notes.timelineChanged();
    expect(app.timelineNote).not.toBeNull();
    app.realLight = false;
    notes.refresh();
    expect(app.timelineNote).toBeNull();
  });
});

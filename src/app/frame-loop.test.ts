import { createFrameLoop, type FrameLoopDeps } from "./frame-loop";
import { OrbitCamera } from "../view/orbit";
import type { AppState, RenderMode } from "./state-model";
import { initialState } from "./state-initial";

interface Options {
  mode?: RenderMode;
  /** The session of `mode` has its first picture. */
  firstFrame?: boolean;
  clipDrives?: boolean;
  captureHeld?: boolean;
  handOnCanvas?: boolean;
  dirty?: boolean;
  glassFails?: boolean;
}

/** A frame loop over fakes that record what each frame did. */
function harness(options: Options = {}) {
  const state: AppState = {
    ...initialState(true),
    renderMode: options.mode ?? "points",
  };
  const calls: string[] = [];
  const note = (call: string) => () => void calls.push(call);
  const frames: (() => void)[] = [];
  const show = { tick: () => {}, pointsShown: () => {} };
  const deps: FrameLoopDeps = {
    requestFrame: (frame) => void frames.push(frame),
    now: () => 16,
    state: () => state,
    scene: {
      applyCamera: () => {},
      updateFog: () => {},
      render: note("paint explorer"),
      renderSolid: note("paint solid"),
      renderFlame: note("paint flame"),
      needsRender: options.dirty ?? true,
      veil: { finishFrame: () => {} },
      setRot4: () => {},
      setGlowExposure: () => {},
      camera: { fov: 60 } as never,
      renderer: { domElement: { clientHeight: 600 } } as never,
      surface: {
        surfaceCompositeNeeded: false,
        presentSurfaceComposite: () => false,
      },
    },
    ui: { setSurfaceFocusInView: () => {}, mutationsOpen: () => false },
    orbit: new OrbitCamera([0, 0, 5]),
    points: { fourD: false, projected: null, flat: null },
    cameraTween: { advance: note("advance camera"), poseGliding: false },
    syncContinuousZoomUi: () => {},
    openedLink: { holdsView: false, look: () => {} },
    cameraPose: () => ({}) as never,
    panelInset: { tick: () => {} },
    generation: { advance: () => {} },
    backdrop: { tick: () => {}, followView: note("backdrop follows") },
    drift: show,
    timelinePlayback: show,
    balloonInflate: { tick: () => {} },
    addressView: { tick: note("look at the view") },
    timelineClip: { drives: options.clipDrives ?? false },
    focusPicker: { waiting: false, stop: () => {} },
    focusView: () => null,
    clips: { making: false },
    surfaceFrames: {
      captureHeld: options.captureHeld ?? false,
      tick: note("trace surface"),
    },
    lightGuides: { followClip: () => {} },
    motionGap: { next: () => 0.016 },
    roundedGlassActive: () => state.renderMode === "glass",
    tickGlass: () => {
      if (options.glassFails) throw new Error("device lost");
      calls.push("paint glass");
    },
    failGlass: note("fail glass"),
    liveView: { orbitOn: true },
    still: { holdsBackdrop: false },
    viewWaits: () => false,
    gestures: { gestureActive: () => options.handOnCanvas ?? false },
    circleCamera: note("turntable"),
    recorder: { recording: false },
    solidSession: { hasFirstFrame: options.firstFrame ?? false },
    flameSession: { hasFirstFrame: options.firstFrame ?? false },
    flameMotion: { active: false },
    surfaceActive: () => state.renderMode === "surface",
    surfaceSession: { facts: { is4D: false }, canDraw: true },
    surfaceGrid: { release: note("release grid") },
    fourDTween: { active: false },
    fourDView: { matrix: () => [] as never },
    advanceFourDPose: () => {},
    pushSurface4View: () => {},
    showcase: { tick: () => {} },
    adaptiveResolution: { frame: note("govern") },
  };
  return { loop: createFrameLoop(deps), calls, frames };
}

describe("createFrameLoop", () => {
  it("asks for the next frame and leaves this one to a timeline clip", () => {
    const { loop, calls, frames } = harness({ clipDrives: true });
    loop.run();
    expect(frames).toHaveLength(1);
    expect(calls).toEqual([]);
  });

  it("decides the frame before it paints it", () => {
    const { loop, calls } = harness();
    loop.run();
    expect(calls.indexOf("advance camera")).toBeLessThan(
      calls.indexOf("paint explorer"),
    );
  });

  it("looks at the view it has shown, and at none that a clip is made of", () => {
    const { loop, calls } = harness();
    loop.run();
    expect(calls.indexOf("look at the view")).toBeGreaterThan(
      calls.indexOf("paint explorer"),
    );
    calls.length = 0;
    loop.logic(16);
    loop.render(16, true);
    expect(calls).not.toContain("look at the view");
  });

  it("paints nothing when nothing changed", () => {
    const { loop, calls } = harness({ dirty: false });
    loop.render(16, false);
    expect(calls).not.toContain("paint explorer");
  });

  it("paints a forced frame and keeps the governor out of it", () => {
    const { loop, calls } = harness({ dirty: false });
    loop.render(16, true);
    expect(calls).toContain("paint explorer");
    expect(calls).not.toContain("govern");
    expect(calls).not.toContain("backdrop follows");
  });

  it.each(["flame", "solid"] as const)(
    "shows the explorer until %s has its first picture",
    (mode) => {
      const waiting = harness({ mode });
      waiting.loop.render(16, false);
      expect(waiting.calls).toContain("paint explorer");

      const ready = harness({ mode, firstFrame: true });
      ready.loop.render(16, false);
      expect(ready.calls).toContain(`paint ${mode}`);
      expect(ready.calls).not.toContain("paint explorer");
    },
  );

  it("turns the turntable only while no hand is on the canvas", () => {
    const free = harness();
    free.loop.render(16, false);
    expect(free.calls).toContain("turntable");

    const held = harness({ handOnCanvas: true });
    held.loop.render(16, false);
    expect(held.calls).not.toContain("turntable");
  });

  it("leaves the grid and the backdrop alone while a capture holds", () => {
    const { loop, calls } = harness({ mode: "surface", captureHeld: true });
    loop.render(16, false);
    expect(calls).toContain("trace surface");
    expect(calls).not.toContain("release grid");
    expect(calls).not.toContain("backdrop follows");
  });

  it("reports a glass frame that throws", () => {
    const { loop, calls } = harness({ mode: "glass", glassFails: true });
    loop.render(16, false);
    expect(calls).toContain("fail glass");
  });
});

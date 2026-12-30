import type { Ball, Bounds } from "../fractal/types";
import { DEFAULT_SURFACE_LIGHTING } from "../fractal/surface-lighting";
import { LightGuides, type LightGuidesDeps } from "./light-guides";
import { initialState } from "./state-initial";
import { setRenderMode } from "./state-view";
import { setSurfaceLighting } from "./state-renderers";
import type { AppState, RenderMode } from "./state-model";

type Drawn = Parameters<LightGuidesDeps["scene"]["setSurfaceLightGuides"]>;

const box = (min: number, max: number): Bounds => ({
  minX: min,
  maxX: max,
  minY: min,
  maxY: max,
  minZ: min,
  maxZ: max,
  minR: 0,
  maxR: Math.max(Math.abs(min), Math.abs(max)),
});

function setUp({ overRenders = false } = {}) {
  const app = {
    state: initialState(true),
    editorOpen: false,
    clipRuns: false,
    escapeRadius: null as number | null,
    cloudBounds: box(-1, 3) as Bounds | null,
    subjectBall: null as Ball | null,
  };
  let drawn: Drawn[] = [];
  let leftOut = false;
  const guides = new LightGuides(
    {
      scene: {
        setSurfaceLightGuides: (...args) => void drawn.push(args),
        setLightGuidesSuppressed: (out) => void (leftOut = out),
      },
      doc: () => app.state,
      editorOpen: () => app.editorOpen,
      clipRuns: () => app.clipRuns,
      escapeRadius: () => app.escapeRadius,
      cloudBounds: () => app.cloudBounds,
      subjectBall: () => app.subjectBall,
    },
    overRenders,
  );
  return {
    app,
    guides,
    inMode: (mode: RenderMode) => {
      app.state = setRenderMode(app.state, mode);
    },
    edit: (change: (state: AppState) => AppState) => {
      app.state = change(app.state);
    },
    /** What the scene is asked to draw now. */
    draw: () => {
      drawn = [];
      guides.refresh();
      const [[lighting, visible, { center, radius, azimuth, elevation }]] =
        drawn;
      return { lighting, visible, center, radius, azimuth, elevation };
    },
    leftOut: () => leftOut,
  };
}

describe("when the light's markers show", () => {
  it("in Points while the section for the lights is open", () => {
    const { app, draw } = setUp({ overRenders: true });
    expect(draw().visible).toBe(false);
    app.editorOpen = true;
    expect(draw().visible).toBe(true);
  });

  it.each([
    ["surface", true],
    ["solid", true],
    ["flame", false],
    ["glass", false],
  ] as const)("over a %s picture if wanted: %s", (mode, possible) => {
    const { app, guides, inMode, draw } = setUp();
    inMode(mode);
    // The open section says nothing about a finished picture.
    app.editorOpen = true;
    expect(draw().visible).toBe(false);

    guides.setOverRenders(true);
    expect(draw().visible).toBe(possible);

    guides.setOverRenders(false);
    expect(draw().visible).toBe(false);
  });

  it("starts with what this browser chose before", () => {
    const { inMode, draw } = setUp({ overRenders: true });
    inMode("surface");
    expect(draw().visible).toBe(true);
  });

  it("never in a clip", () => {
    const { app, guides, leftOut } = setUp();
    app.clipRuns = true;
    guides.followClip();
    expect(leftOut()).toBe(true);
    app.clipRuns = false;
    guides.followClip();
    expect(leftOut()).toBe(false);
  });
});

describe("whose light they mark", () => {
  it("the scene's placed lights, and in Solid its own ordinary light", () => {
    const { edit, inMode, draw } = setUp();
    edit((state) => setSurfaceLighting(state, DEFAULT_SURFACE_LIGHTING));
    edit((state) => ({
      ...state,
      surface: { ...state.surface, lightAzimuth: 10, lightElevation: 20 },
      solid: { ...state.solid, lightAzimuth: 30, lightElevation: 40 },
    }));

    for (const mode of ["points", "surface"] as const) {
      inMode(mode);
      expect(draw()).toMatchObject({ azimuth: 10, elevation: 20 });
      expect(draw().lighting?.lights).toHaveLength(2);
    }
    inMode("solid");
    expect(draw()).toMatchObject({ azimuth: 30, elevation: 40 });
    expect(draw().lighting).toBeUndefined();
  });
});

describe("where the sun stands", () => {
  it("outside the cloud on screen", () => {
    const { draw } = setUp();
    expect(draw()).toMatchObject({
      center: [1, 1, 1],
      radius: 2 * Math.sqrt(3),
    });
  });

  it("outside the shape itself where the points have escaped from it", () => {
    const { app, draw } = setUp();
    app.escapeRadius = 2.5;
    expect(draw()).toMatchObject({ center: [0, 0, 0], radius: 2.5 });
  });

  it.each([
    ["an empty cloud", box(0, 0)],
    ["no cloud yet", null],
  ])("outside the construction with %s", (_, bounds) => {
    const { app, draw } = setUp();
    app.cloudBounds = bounds;
    app.subjectBall = { center: [1, 2, 3], radius: 4 };
    expect(draw()).toMatchObject({ center: [1, 2, 3], radius: 4 });
  });

  it("outside a ball of radius 1 with nothing on screen at all", () => {
    const { app, draw } = setUp();
    app.cloudBounds = null;
    expect(draw()).toMatchObject({ center: [0, 0, 0], radius: 1 });
  });
});

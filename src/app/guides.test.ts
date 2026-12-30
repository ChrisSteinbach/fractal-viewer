import {
  DUOPRISM,
  PENTATOPE,
  SIXTEEN_CELL,
  TESSERACT,
  TWENTY_FOUR_CELL,
} from "../fractal/polytopes";
import type { Preset } from "../fractal/presets-catalog";
import type { Vec4 } from "../fractal/vec";
import { Guides, type GuidesDeps } from "./guides";
import { decodeScene, encodeScene } from "./persist";
import { fromSnapshot, toSnapshot } from "./scene-snapshot";
import { presetLoadState } from "./preset-load";
import { withSphairahedronField } from "./sphairahedron-controls";
import { initialState } from "./state-initial";
import { selectTransform, setRenderMode, setShowGuides } from "./state-view";
import {
  setDepthLift,
  setFinalTransform,
  setSchedule,
  setSymmetryOrder,
  setTransforms,
  updateTransform,
} from "./state-composition";
import { setSphairahedron, setTiling } from "./state-subjects";
import type { AppState } from "./state-model";
import type { SubjectGuideSpec } from "./subject-guides";

/** The scene with its guides, which keeps them the way `scene.ts` does: each
 * is there or not, and seen or hidden. */
function fakeScene() {
  let grid = true;
  let boxes = { count: 0, selected: null as number | null, visible: true };
  let solids: { spec: SubjectGuideSpec; visible: boolean } | null = null;
  let lines: { edges: [Vec4, Vec4][]; visible: boolean } | null = null;
  /** What was built since a test last looked. */
  let built: ("boxes" | "solids" | "lines")[] = [];
  const scene: GuidesDeps["scene"] = {
    updateGuides(transforms, selected, visible) {
      built.push("boxes");
      boxes = { count: transforms.length, selected, visible };
    },
    setGuidesVisible(visible) {
      grid = visible;
      boxes.visible = visible;
      if (solids) solids.visible = visible;
      if (lines) lines.visible = visible;
    },
    updateSubjectGuides(spec, visible) {
      built.push("solids");
      solids = spec?.dim === 3 ? { spec, visible } : null;
    },
    setFourDScaffold(edges) {
      built.push("lines");
      lines = edges ? { edges, visible: grid } : null;
    },
  };
  return {
    scene,
    /** What somebody sees around the cloud. */
    seen: () => ({
      grid,
      boxes: boxes.visible ? boxes.count : 0,
      selected: boxes.visible ? boxes.selected : null,
      solids: solids?.visible ? solids.spec : null,
      lines: lines?.visible ? lines.edges : null,
    }),
    built: () => {
      const since = built;
      built = [];
      return since;
    },
  };
}

function setUp(preset: Preset, { fourD = false } = {}) {
  const { scene, seen, built } = fakeScene();
  const app = {
    state: presetLoadState(initialState(true), preset),
    fourD,
    buildWatched: false,
  };
  const guides = new Guides({
    scene,
    doc: () => app.state,
    fourD: () => app.fourD,
    buildWatched: () => app.buildWatched,
  });
  const edit = (change: (state: AppState) => AppState) => {
    app.state = change(app.state);
  };
  guides.refresh();
  built();
  return { seen, built, app, guides, edit };
}

const NOTHING = {
  grid: false,
  boxes: 0,
  selected: null,
  solids: null,
  lines: null,
};

describe("the maps' boxes", () => {
  it("are drawn in the flat view, with the one being edited marked", () => {
    const { seen, guides, edit } = setUp("menger");
    expect(seen()).toMatchObject({ boxes: 20, selected: null, grid: true });

    edit((state) => selectTransform(state, 3));
    guides.refresh();

    expect(seen()).toMatchObject({ boxes: 20, selected: 3 });
    expect(guides.selectedBox()).toBe(3);
  });

  it("leave the 4D view and come back with the flat one, with the same one marked", () => {
    const { seen, app, guides, edit } = setUp("tesseract", { fourD: true });
    edit((state) => selectTransform(state, 3));
    guides.refresh();
    expect(seen()).toMatchObject({ boxes: 0, selected: null, grid: true });
    expect(guides.selectedBox()).toBeNull();

    app.fourD = false;
    guides.refresh();

    expect(seen()).toMatchObject({ boxes: 16, selected: 3, grid: true });
  });

  it.each(["final", null] as const)(
    "have none for the selection %s",
    (selected) => {
      const { guides, edit } = setUp("menger");
      edit((state) => ({ ...state, selectedTransform: selected }));
      expect(guides.selectedBox()).toBeNull();
    },
  );

  it.each(["glassPearls", "mengerCarve", "sphairaOrb"] as const)(
    "are left out of %s, which does not draw its maps",
    (preset) => {
      const { seen, guides, edit } = setUp(preset);
      edit((state) => selectTransform(state, 0));
      guides.refresh();
      expect(seen()).toMatchObject({ boxes: 0, selected: null, grid: true });
      expect(guides.selectedBox()).toBeNull();
    },
  );
});

describe("Show guides", () => {
  it.each([
    ["menger", false],
    ["sphairaOrb", false],
    ["sphairaOrb4", true],
    ["tesseract", true],
  ] as const)(
    "off takes every guide of %s away, and on brings them back",
    (preset, fourD) => {
      const { seen, guides, edit } = setUp(preset, { fourD });
      const before = seen();
      edit((state) => setShowGuides(state, false));
      guides.refresh();
      expect(seen()).toEqual(NOTHING);

      edit((state) => setShowGuides(state, true));
      guides.refresh();

      expect(seen()).toEqual(before);
    },
  );

  it("gives way while the build-up is watched, and is untouched after it", () => {
    const { seen, app, guides, edit } = setUp("menger");
    edit((state) => setShowGuides(state, false));
    app.buildWatched = true;
    guides.refresh();
    expect(seen()).toMatchObject({ boxes: 20, grid: true });

    app.buildWatched = false;
    guides.refresh();

    expect(seen()).toMatchObject({ boxes: 0, grid: false });
    expect(app.state.showGuides).toBe(false);
  });

  it.each(
    (["flame", "solid", "surface", "glass"] as const).flatMap((mode) => [
      { mode, preset: "menger" as const, fourD: false },
      { mode, preset: "sphairaOrb" as const, fourD: false },
      { mode, preset: "tesseract" as const, fourD: true },
    ]),
  )(
    "shows nothing of $preset in $mode, and everything again in Points",
    ({ mode, preset, fourD }) => {
      const { seen, guides, edit } = setUp(preset, { fourD });
      const before = seen();
      edit((state) => setRenderMode(state, mode));
      guides.refresh();
      expect(seen()).toEqual(NOTHING);

      edit((state) => setRenderMode(state, "points"));
      guides.refresh();

      expect(seen()).toEqual(before);
    },
  );
});

describe("a construction's own spheres and walls", () => {
  it("are solid in the flat view", () => {
    const { seen } = setUp("sphairaOrb");
    expect(seen().solids?.dim).toBe(3);
    expect(seen().lines).toBeNull();
  });

  it("are lines in the 4D view", () => {
    const { seen } = setUp("sphairaOrb4", { fourD: true });
    expect(seen().solids).toBeNull();
    expect(seen().lines?.length).toBeGreaterThan(100);
  });

  it("wait for the view that can draw them when the dimension changes", () => {
    const { seen, app, guides, edit } = setUp("sphairaOrb");
    // The new scene is 4D, and the cloud on screen still the old one.
    edit((state) => presetLoadState(state, "sphairaOrb4"));
    guides.refresh();
    expect(seen().lines).toBeNull();

    app.fourD = true;
    guides.refresh();
    expect(seen().lines?.length).toBeGreaterThan(100);

    edit((state) => presetLoadState(state, "sphairaOrb"));
    guides.refresh();
    expect(seen()).toMatchObject({ lines: null, solids: null });

    app.fourD = false;
    guides.refresh();
    expect(seen().solids?.dim).toBe(3);
  });

  it("leave with the construction, and the boxes return", () => {
    const { seen, guides, edit } = setUp("sphairaOrb");
    edit((state) => setSphairahedron(state, null));
    guides.refreshChanged();
    expect(seen()).toMatchObject({ boxes: 4, solids: null });
  });

  it("have nothing to draw where the construction is refused", () => {
    const { seen, guides, edit } = setUp("sphairaOrb");
    // Two moduli that no such shape has.
    edit((state) =>
      setSphairahedron(state, { family: "cube1", za: 0.65, zb: 1.3 }),
    );
    guides.refreshChanged();
    expect(seen()).toMatchObject({ boxes: 0, solids: null });
    expect(guides.subjectBall()).toBeNull();
  });
});

describe("a polytope's wireframe", () => {
  it.each([
    ["pentatope", PENTATOPE],
    ["tesseract", TESSERACT],
    ["sixteenCell", SIXTEEN_CELL],
    ["twentyFourCell", TWENTY_FOUR_CELL],
    ["duoprism", DUOPRISM],
  ] as const)("is there with a fresh %s", (preset, { edges }) => {
    const { seen } = setUp(preset, { fourD: true });
    expect(seen()).toMatchObject({
      grid: true,
      boxes: 0,
      solids: null,
      lines: edges,
    });
  });

  it("comes with the 4D view, when the cloud on screen was a flat one", () => {
    const { seen, app, guides, edit } = setUp("menger");
    edit((state) => presetLoadState(state, "tesseract"));
    guides.refresh();
    expect(seen().lines).toBeNull();

    app.fourD = true;
    guides.refresh();

    expect(seen().lines).toBe(TESSERACT.edges);
  });

  it("goes with the scene, for a flat one and for a 4D one without corners", () => {
    for (const next of ["menger", "doubleRotation"] as const) {
      const { seen, guides, edit } = setUp("tesseract", { fourD: true });
      edit((state) => presetLoadState(state, next));
      guides.refresh();
      expect(seen().lines).toBeNull();
    }
  });

  it("makes way for the next one's", () => {
    const { seen, guides, edit } = setUp("tesseract", { fourD: true });
    edit((state) => presetLoadState(state, "pentatope"));
    guides.refresh();
    expect(seen().lines).toBe(PENTATOPE.edges);
  });

  it("is back when its scene is, after one with spheres and walls", () => {
    const { seen, guides, edit } = setUp("tesseract", { fourD: true });
    edit((state) => presetLoadState(state, "sphairaOrb4"));
    guides.refresh();
    expect(seen().lines).not.toBe(TESSERACT.edges);

    edit((state) => presetLoadState(state, "tesseract"));
    guides.refresh();

    expect(seen().lines).toBe(TESSERACT.edges);
  });

  it("makes way for a construction that is switched on, and returns with the maps", () => {
    const { seen, guides, edit } = setUp("tesseract", { fourD: true });
    const orb = presetLoadState(
      initialState(true),
      "sphairaOrb4",
    ).sphairahedron;
    edit((state) => setSphairahedron(state, orb ?? null));
    guides.refreshChanged();
    expect(seen().lines?.length).toBeGreaterThan(100);

    edit((state) => setSphairahedron(state, null));
    guides.refreshChanged();

    expect(seen().lines).toBe(TESSERACT.edges);
  });

  it.each([
    "swirlPentatope",
    "pentatopePinwheel",
    "tiledPentatope",
    "tiledTwentyFourCell",
    "mirroredLattice4",
  ] as const)("is left out of %s, whose cloud has another form", (preset) => {
    const { seen } = setUp(preset, { fourD: true });
    expect(seen()).toMatchObject({ grid: true, lines: null });
  });

  it.each<[string, (state: AppState) => AppState]>([
    ["a lens", (s) => setFinalTransform(s, s.transforms[0])],
    ["a kaleidoscope", (s) => setSymmetryOrder(s, 3)],
    ["a tiling", (s) => setTiling(s, { group: "a4" })],
    [
      "maps of another scene in between",
      (s) => setSchedule(s, { transforms: s.transforms, depth: 2 }),
    ],
    ["a depth lift", (s) => setDepthLift(s, { z: 0.5 })],
    [
      "a shape of its own",
      (s) => ({
        ...s,
        mengerTwist: presetLoadState(s, "mengerCarve4").mengerTwist,
      }),
    ],
  ])("goes when %s is put on the scene, and returns without it", (_, put) => {
    const { seen, app, guides, edit } = setUp("tesseract", { fourD: true });
    const before = app.state;
    edit(put);
    guides.refreshChanged();
    expect(seen()).toMatchObject({ grid: true, lines: null });

    app.state = before;
    guides.refreshChanged();

    expect(seen().lines).toBe(TESSERACT.edges);
  });

  it("stays through a small edit and its Undo", () => {
    const { seen, built, app, guides, edit } = setUp("pentatope", {
      fourD: true,
    });
    const before = app.state;
    edit((state) => movedMap(state, 0));
    guides.refreshChanged();
    expect(seen().lines).toBe(PENTATOPE.edges);

    app.state = fromSnapshot(toSnapshot(before), app.state);
    guides.refresh();

    expect(seen().lines).toBe(PENTATOPE.edges);
    expect(built()).not.toContain("lines");
  });

  it("goes when the shape has become another one, and Undo brings it back", () => {
    const { seen, app, guides, edit } = setUp("pentatope", { fourD: true });
    const before = app.state;
    for (const i of [0, 1, 2]) edit((state) => movedMap(state, i));
    guides.refreshChanged();
    expect(seen().lines).toBeNull();

    app.state = fromSnapshot(toSnapshot(before), app.state);
    guides.refresh();

    expect(seen().lines).toBe(PENTATOPE.edges);
  });

  it("is there for whoever opens the scene from a link", () => {
    const { seen, app, guides, edit } = setUp("menger");
    const sent = encodeScene(
      toSnapshot(presetLoadState(initialState(true), "twentyFourCell")),
    );
    const opened = decodeScene(sent);
    if (!opened) throw new Error("The link does not open");
    edit((state) => fromSnapshot(opened, state));
    app.fourD = true;
    guides.refresh();
    expect(seen().lines).toBe(TWENTY_FOUR_CELL.edges);
  });
});

describe("after an edit in place", () => {
  it.each([
    ["sphairaQuasisphere", false],
    ["sphairaOrb4", true],
  ] as const)("%s follows its own sliders", (preset, fourD) => {
    const { seen, built, guides, edit } = setUp(preset, { fourD });
    const before = seen().solids ?? seen().lines;
    edit((state) =>
      setSphairahedron(
        state,
        withSphairahedronField(
          state.sphairahedron!,
          "inversion.r",
          0.5 * inversionRadius(state),
        ),
      ),
    );
    guides.refreshChanged();
    const after = seen().solids ?? seen().lines;
    expect(after).not.toBeNull();
    expect(after).not.toEqual(before);
    expect(built()).not.toContain("boxes");
  });

  it.each(["sphairaOrb4", "tesseract"] as const)(
    "nothing of %s is built again when the edit changed no guide",
    (preset) => {
      const { built, guides, edit } = setUp(preset, { fourD: true });
      edit((state) => ({
        ...state,
        pointSize: 2,
        transforms: state.transforms.map((map) => ({ ...map, weight: 2 })),
      }));
      guides.refreshChanged();
      expect(built()).toEqual([]);
    },
  );

  it("a refresh leaves the shapes alone that are still the right ones", () => {
    const { built, guides } = setUp("sphairaOrb4", { fourD: true });
    guides.refresh();
    expect(built()).toEqual(["boxes"]);
  });
});

describe("the ball around a construction", () => {
  it("is where an infinite one is, which draws no points", () => {
    const { guides, edit } = setUp("sphairaOrb");
    edit((state) => setSphairahedron(state, { family: "tetra333" }));
    const ball = guides.subjectBall();
    expect(ball?.radius).toBeGreaterThan(0.1);
    expect(ball?.center).toHaveLength(3);
  });

  it("is the 4D one's, seen in three dimensions", () => {
    const { guides } = setUp("sphairaOrb4", { fourD: true });
    expect(guides.subjectBall()?.center).toHaveLength(3);
  });

  it("is not there for a scene of maps", () => {
    const { guides, edit } = setUp("menger");
    expect(guides.subjectBall()).toBeNull();
    edit((state) => setTransforms(state, []));
    expect(guides.subjectBall()).toBeNull();
  });
});

function movedMap(state: AppState, index: number): AppState {
  const { position, rotation, scale } = state.transforms[index];
  return updateTransform(state, index, {
    position: [position[0] + 0.2, position[1], position[2]],
    rotation,
    scale,
  });
}

function inversionRadius({ sphairahedron }: AppState): number {
  const radius = sphairahedron?.inversion?.r;
  if (radius === undefined) throw new Error("No inversion sphere here");
  return radius;
}

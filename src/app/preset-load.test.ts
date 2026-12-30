import { PRESET_RENDER_HINTS } from "../fractal/presets-tables";
import { presetTransforms } from "../fractal/presets-catalog";
import { DEFAULT_SURFACE_LIGHTING } from "../fractal/surface-lighting";
import { fromSnapshot, toSnapshot } from "./scene-snapshot";
import {
  clearCompositionBlocks,
  presetLoadState,
  rolledSystemState,
} from "./preset-load";
import { initialState } from "./state-initial";
import { setChainTwist } from "./state-subjects";
import { setDepthLift } from "./state-composition";
import {
  setNumPoints,
  setSurfaceDepthOfField,
  setSurfaceFocus,
  setSurfaceRealLight,
} from "./state-renderers";
import { systemIsNonFlat } from "./state-view";
import {
  createSurfaceLightingStarter,
  SURFACE_LIGHTING_STARTERS,
} from "./surface-lighting-starters";

describe("presetLoadState", () => {
  it.each([
    ["glassSwirl", { look: "colored" }],
    ["glassMenger", { look: "sealed" }],
    ["glassMenger4", undefined],
    ["glassPearls", undefined],
    ["glassPearls4", undefined],
  ] as const)("opens %s in Glass with its own look", (preset, settings) => {
    const previous = initialState(true);
    previous.glass = { look: "colored", surroundings: "scene" };

    const loaded = presetLoadState(previous, preset);

    expect(PRESET_RENDER_HINTS[preset]).toBe("glass");
    expect(loaded.glass).toEqual(settings);
  });

  it("installs the preset's own transforms", () => {
    const loaded = presetLoadState(initialState(true), "menger");

    expect(loaded.transforms.map((t) => t.scale)).toEqual(
      presetTransforms("menger").map((t) => t.scale),
    );
  });

  it("clears a tiling block the previous preset installed", () => {
    const tiled = presetLoadState(initialState(true), "tiledOctahedron");
    expect(tiled.tiling).toEqual({ group: "b3" });

    const loaded = presetLoadState(tiled, "sierpinski");

    expect(loaded.tiling ?? null).toBeNull();
  });

  it("clears a subject block the previous preset installed", () => {
    const pearls = presetLoadState(initialState(true), "inversionPearls");
    expect(pearls.sphereInversion).toBeDefined();

    const loaded = presetLoadState(pearls, "menger");

    expect(loaded.sphereInversion).toBeUndefined();
  });

  it("clears a chain twist the user authored", () => {
    const twisted = setChainTwist(initialState(true), {
      rotation: [0, 0.6, 0],
    });

    const loaded = presetLoadState(twisted, "mandelboxPeace");

    expect(loaded.chainTwist).toBeUndefined();
  });

  it("clears a depth lift the user authored", () => {
    const lifted = setDepthLift(initialState(true), { z: 0.5, inflateZ: 0.3 });

    const loaded = presetLoadState(lifted, "sierpinski");

    expect(loaded.depthLift).toBeUndefined();
  });

  it("loads a flat preset as 3D over a scene with a 4D depth lift", () => {
    const lifted = setDepthLift(initialState(true), { w: 1 });
    expect(systemIsNonFlat(lifted)).toBe(true);

    const loaded = presetLoadState(lifted, "sierpinski");

    expect(systemIsNonFlat(loaded)).toBe(false);
  });

  it("keeps the user's balloon echo and Surface lighting", () => {
    const state = initialState(true);
    state.balloonEcho = true;
    state.surface = {
      ...state.surface,
      lighting: DEFAULT_SURFACE_LIGHTING,
      realLight: { exposure: 1.5 },
    };

    const loaded = presetLoadState(state, "menger");

    expect(loaded.balloonEcho).toBe(true);
    expect(loaded.surface.lighting).toEqual(state.surface.lighting);
    expect(loaded.surface.realLight).toEqual({ exposure: 1.5 });
  });

  it("lands a trap preset's color source on its trap", () => {
    const loaded = presetLoadState(initialState(true), "mandelboxPeace");

    expect(loaded.shapeTrap).toBeDefined();
    expect(loaded.surface.colorSource).toBe("shapeTrap");
  });

  it("lays a room preset's floor", () => {
    const loaded = presetLoadState(initialState(true), "glassPearls");

    expect(loaded.groundPlane).toBe(true);
    expect(loaded.surface.floorPattern).toBe("checker");
  });

  it("leaves the state it was given untouched", () => {
    const state = initialState(true);
    const before = JSON.stringify(state);

    presetLoadState(state, "glassMenger");

    expect(JSON.stringify(state)).toBe(before);
  });
});

describe("after a ready-made scene", () => {
  const readyMade = (id: Parameters<typeof createSurfaceLightingStarter>[0]) =>
    fromSnapshot(createSurfaceLightingStarter(id), initialState(true));

  it.each(SURFACE_LIGHTING_STARTERS.map(({ id }) => id))(
    "a preset chosen after %s arrives as on a fresh visit",
    (id) => {
      const loaded = presetLoadState(readyMade(id), "mandelbulbClassic");

      expect(toSnapshot(loaded)).toEqual(
        toSnapshot(presetLoadState(initialState(true), "mandelbulbClassic")),
      );
    },
  );

  it("keeps the point count, which is this device's choice", () => {
    const state = setNumPoints(readyMade("cathedral"), 500_000);

    expect(presetLoadState(state, "menger").numPoints).toBe(500_000);
  });

  it("still brings a preset's own room and backdrop", () => {
    const loaded = presetLoadState(readyMade("cathedral"), "glassPearls");

    expect(loaded.surface.floorPattern).toBe("checker");
    expect(loaded.background).toEqual(
      presetLoadState(initialState(true), "glassPearls").background,
    );
  });

  it("clears its lamps and backdrop for a Surprise Me roll too", () => {
    const cleared = clearCompositionBlocks(readyMade("balloon-cavern"));

    expect(cleared.surface).toEqual(initialState(true).surface);
    expect(cleared.background).toEqual({ mode: "dark" });
    expect(cleared.balloonEcho).toBe(false);
  });

  it("does so once: a look chosen for the next fractal is kept again", () => {
    const next = presetLoadState(readyMade("metal-studio"), "menger");
    const lit = setSurfaceRealLight(next, { exposure: 1 });

    const loaded = presetLoadState(lit, "sierpinski");

    expect(loaded.surface.realLight).toEqual({ exposure: 1 });
  });
});

describe("clearCompositionBlocks", () => {
  it.each([
    "foldChainFlower",
    "mandelboxPeace",
    "tiledOctahedron",
    "inversionPearls",
    "glassMenger",
    "mengerCarve",
    "sphairaQuasisphere",
    "spongeOfFerns",
    "juliaPinwheel",
  ] as const)("returns the blocks %s installs to classic", (preset) => {
    const loaded = presetLoadState(initialState(true), preset);
    const bare = initialState(true);

    const cleared = clearCompositionBlocks(loaded);

    expect({
      finalTransform: cleared.finalTransform,
      symmetry: cleared.symmetry,
      schedule: cleared.schedule,
      shapeTrap: cleared.shapeTrap,
      tiling: cleared.tiling,
      sphereInversion: cleared.sphereInversion,
      glass: cleared.glass,
      mengerTwist: cleared.mengerTwist,
      sphairahedron: cleared.sphairahedron,
    }).toEqual({ symmetry: bare.symmetry });
  });

  it("forgets the place that was picked to be sharp on the last system", () => {
    const picked = setSurfaceDepthOfField(
      setSurfaceFocus(initialState(true), [1, 2, 3]),
      true,
    );

    const { surface } = clearCompositionBlocks(picked);

    expect(surface).not.toHaveProperty("focus");
    expect(surface.depthOfField).toBe(true);
  });

  it("drops a depth lift, so a Surprise Me roll arrives unlifted", () => {
    const lifted = setDepthLift(initialState(true), { z: 0.5, w: 1 });

    expect(clearCompositionBlocks(lifted).depthLift).toBeUndefined();
  });
});

it("a flat roll clears an old 4D lift and schedule", () => {
  const previous = setDepthLift(
    presetLoadState(initialState(false), "spongeOfFerns"),
    { w: 0.4 },
  );
  expect(previous.schedule).toBeDefined();
  const next = rolledSystemState(previous, {
    transforms: presetTransforms("sierpinski"),
    finalTransform: null,
    symmetry: null,
  });
  expect(next.schedule).toBeUndefined();
  expect(next.depthLift).toBeUndefined();
  expect(systemIsNonFlat(next)).toBe(false);
});
it("a non-flat roll installs its own final lens and twisted symmetry", () => {
  const lens = presetTransforms("pentatope")[0];
  const next = rolledSystemState(initialState(false), {
    transforms: presetTransforms("pentatope"),
    finalTransform: lens,
    symmetry: { order: 5, plane: "xy", twist: 3 },
  });
  expect(systemIsNonFlat(next)).toBe(true);
  expect(next.finalTransform).toEqual(lens);
  expect(next.symmetry).toMatchObject({ order: 5, twist: 3 });
});

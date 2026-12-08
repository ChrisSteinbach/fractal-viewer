import { presetTransforms } from "../fractal/presets";
import { DEFAULT_SURFACE_LIGHTING } from "../fractal/surface-lighting";
import { presetLoadState } from "./preset-load";
import { initialState } from "./state";

describe("presetLoadState", () => {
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

  it("keeps the user's balloon echo and Surface lighting", () => {
    const state = initialState(true);
    state.balloonEcho = true;
    state.surface = { ...state.surface, lighting: DEFAULT_SURFACE_LIGHTING };

    const loaded = presetLoadState(state, "menger");

    expect(loaded.balloonEcho).toBe(true);
    expect(loaded.surface.lighting).toEqual(state.surface.lighting);
  });

  it("lands a trap preset's color source on its trap", () => {
    const loaded = presetLoadState(initialState(true), "mandelboxPeace");

    expect(loaded.shapeTrap).toBeDefined();
    expect(loaded.surface.colorSource).toBe("shapeTrap");
  });

  it("lays a room preset's floor", () => {
    const loaded = presetLoadState(initialState(true), "metalStudio");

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

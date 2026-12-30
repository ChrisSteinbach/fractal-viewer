import type { GlassColorSource } from "../look/glass-settings";
import { presetTransforms, type Preset } from "../examples/presets-catalog";
import {
  autoBackground,
  autoFloorAlbedo,
  DARK_GRADIENT,
  HAZE_GRADIENT,
  resolveBackground,
  stopFloorAlbedo,
} from "../look/background";
import type { BackgroundGradient } from "../look/background";
import {
  activeScenePalette,
  displayedIsNonFlat,
  resolveFloorPaletteAlbedo,
  resolveSceneBackground,
  setBackgroundMode,
} from "./on-screen";
import { presetLoadState } from "./preset-load";
import { initialState } from "./state-initial";
import {
  setBackgroundCustom,
  setBackgroundFlamePaletteId,
  setBackgroundShape,
  setFlamePaletteId,
  setRampPaletteId,
  setSolidPaletteId,
  setSurfacePaletteId,
} from "./state-look";
import { setGlass, setSurfaceColorSource } from "./state-renderers";
import { setRenderMode } from "./state-view";
import { setSceneFloor } from "./state-floor";
import { setSphereInversion } from "./state-subjects";
import type { AppState } from "./state-model";
import type { SurfaceColorSource } from "../surface/surface-params";

describe("displayedIsNonFlat", () => {
  it("uses the scene dimension in Surface, Points and Glass", () => {
    const state = setSphereInversion(initialState(true), {
      arrangement: "tess16",
    });
    for (const renderMode of ["surface", "points", "glass"] as const) {
      expect(displayedIsNonFlat({ ...state, renderMode })).toBe(true);
    }
  });

  it.each<[Preset, boolean]>([
    ["foldChain", false],
    ["hybridChainShells", true],
  ])(
    "takes the dimension of the formula that Glass draws %s from, not of the points' lift",
    (preset, is4D) => {
      const state: AppState = {
        ...initialState(true),
        transforms: presetTransforms(preset),
        depthLift: { w: 0.5 },
      };

      expect(displayedIsNonFlat({ ...state, renderMode: "glass" })).toBe(is4D);
      expect(displayedIsNonFlat({ ...state, renderMode: "points" })).toBe(true);
    },
  );

  it("describes the preserved transforms in Flame and Solid, which refuse the block", () => {
    const state = setSphereInversion(initialState(true), {
      arrangement: "tess16",
    });
    for (const renderMode of ["flame", "solid"] as const) {
      expect(displayedIsNonFlat({ ...state, renderMode })).toBe(false);
    }
  });
});

describe("activeScenePalette", () => {
  it("returns the ramp palette id in points mode", () => {
    expect(activeScenePalette(initialState(true))).toBe("legacy");
  });

  it("returns the flame palette id in flame mode", () => {
    const state = setRenderMode(
      setFlamePaletteId(initialState(true), "aurora"),
      "flame",
    );
    expect(activeScenePalette(state)).toBe("aurora");
  });

  it("returns the solid palette id in solid mode", () => {
    const state = setRenderMode(
      setSolidPaletteId(initialState(true), "ember"),
      "solid",
    );
    expect(activeScenePalette(state)).toBe("ember");
  });

  it("returns the surface palette id in surface mode", () => {
    const state = setRenderMode(
      setSurfacePaletteId(initialState(true), "moss"),
      "surface",
    );
    expect(activeScenePalette(state)).toBe("moss");
  });

  /** A Glass scene with a palette of its own on each side. */
  const glassScene = (preset: Preset): AppState => ({
    ...setRenderMode(
      setSurfacePaletteId(
        setRampPaletteId(presetLoadState(initialState(true), preset), "ember"),
        "moss",
      ),
      "glass",
    ),
  });

  it.each<[string, Preset]>([
    ["3D", "menger"],
    ["4D", "tesseract"],
  ])(
    "follows the palette of the color source in %s Glass grown on points",
    (_, preset) => {
      const state = glassScene(preset);
      const palette = (colorSource: GlassColorSource) =>
        activeScenePalette(setGlass(state, { look: "colored", colorSource }));
      expect(palette("transform")).toBe("ember");
      expect(palette("height")).toBe("ember");
      expect(palette("radius")).toBe("ember");
      expect(palette("palette")).toBe("moss");
      expect(palette("rings")).toBe("moss");
      expect(palette("sheets")).toBe("moss");
    },
  );

  it.each<[string, Preset]>([
    ["a chain in 3D", "mandelboxClassic"],
    ["a chain in 4D", "mandelboxBrick"],
    ["a carved sponge in 4D", "mengerCarve4"],
  ])("follows Surface's color source in Glass made of %s", (_, preset) => {
    const state = glassScene(preset);
    const palette = (colorSource: SurfaceColorSource) =>
      activeScenePalette(setSurfaceColorSource(state, colorSource));
    expect(palette("transform")).toBe("ember");
    expect(palette("rings")).toBe("moss");
    expect(palette("shapeTrap")).toBe("moss");
  });

  it("keeps the sky when Clear glass turns Colored", () => {
    const state = glassScene("menger");
    const palettes = (["clear", "colored", "sealed"] as const).map((look) =>
      activeScenePalette(setGlass(state, { look, colorSource: "rings" })),
    );
    expect(palettes).toEqual(["moss", "moss", "moss"]);
  });

  it("resolves a custom selection to the customPalette payload object", () => {
    const flameMode = setRenderMode(initialState(true), "flame");
    const state = setFlamePaletteId(flameMode, "custom");
    expect(activeScenePalette(state)).toBe(state.customPalette);
  });
});

describe("resolveSceneBackground", () => {
  it("resolves the dark stops for the initial state", () => {
    expect(resolveSceneBackground(initialState(true))).toEqual(
      resolveBackground({ mode: "dark" }),
    );
  });

  it("derives from the active render's palette when the background mode is auto", () => {
    const state = setBackgroundMode(
      setFlamePaletteId(setRenderMode(initialState(true), "flame"), "sunset"),
      "auto",
    );
    expect(resolveSceneBackground(state)).toEqual(autoBackground("sunset"));
  });

  // The fresh-scene case: points mode's rampPaletteId defaults to "legacy",
  // which has no gradient to derive from, so auto mode falls back to dark —
  // a brand-new scene never opens on a backdrop that hasn't rendered yet.
  it("falls back to the dark stops for a fresh scene's auto mode (legacy ramp palette)", () => {
    const state = setBackgroundMode(initialState(true), "auto");
    expect(resolveSceneBackground(state)).toEqual(
      resolveBackground({ mode: "dark" }),
    );
  });
});

describe("resolveFloorPaletteAlbedo", () => {
  it("ties every backdrop's own bottom stop while the floor's intent is authored", () => {
    for (const mode of ["dark", "haze"] as const) {
      const state = setBackgroundMode(
        setSceneFloor(initialState(true), { paletteTie: true }),
        mode,
      );
      const expected = stopFloorAlbedo(
        mode === "dark" ? DARK_GRADIENT.bottom : HAZE_GRADIENT.bottom,
      );
      expect(resolveFloorPaletteAlbedo(state, "gradient", "solid")).toEqual(
        expected,
      );
      expect(resolveFloorPaletteAlbedo(state, "gradient", "surface")).toEqual(
        expected,
      );
    }
  });

  it("ties a custom backdrop's authored bottom stop", () => {
    const custom: BackgroundGradient = {
      top: [1, 0, 0],
      bottom: [0, 0, 1],
    };
    const state = setBackgroundCustom(
      setBackgroundMode(
        setSceneFloor(initialState(true), { paletteTie: true }),
        "custom",
      ),
      custom,
    );
    expect(resolveFloorPaletteAlbedo(state, "gradient", "solid")).toEqual(
      stopFloorAlbedo([0, 0, 1]),
    );
  });

  it("stays neutral while the floor's tie intent is not authored, every mode", () => {
    for (const mode of ["dark", "haze", "auto"] as const) {
      const state = setBackgroundMode(initialState(true), mode);
      expect(resolveFloorPaletteAlbedo(state, "gradient", "solid")).toBeNull();
      expect(
        resolveFloorPaletteAlbedo(state, "gradient", "surface"),
      ).toBeNull();
      expect(resolveFloorPaletteAlbedo(state, "flame", "solid")).toBeNull();
      expect(resolveFloorPaletteAlbedo(state, "flame", "surface")).toBeNull();
    }
  });

  it("stays neutral for a custom mode with no authored payload", () => {
    // The reducer seeds a payload before the mode, so this shape is only
    // reachable by hand — the defensive null keeps it honest anyway.
    const state = setSceneFloor(
      { ...initialState(true), background: { mode: "custom" } },
      { paletteTie: true },
    );
    expect(resolveFloorPaletteAlbedo(state, "gradient", "solid")).toBeNull();
  });

  it("ties a saved scene's floor whose own intent is authored, and only that floor", () => {
    const base = setBackgroundMode(
      setRampPaletteId(initialState(true), "sunset"),
      "auto",
    );
    // Scenes saved before the floors were joined may tie one block alone.
    const solidOnly: AppState = {
      ...base,
      solid: { ...base.solid, floorPaletteTie: true },
    };
    expect(resolveFloorPaletteAlbedo(solidOnly, "gradient", "solid")).toEqual(
      autoFloorAlbedo("sunset"),
    );
    expect(
      resolveFloorPaletteAlbedo(solidOnly, "gradient", "surface"),
    ).toBeNull();
    const surfaceOnly: AppState = {
      ...base,
      surface: { ...base.surface, floorPaletteTie: true },
    };
    expect(
      resolveFloorPaletteAlbedo(surfaceOnly, "gradient", "surface"),
    ).toEqual(autoFloorAlbedo("sunset"));
    expect(
      resolveFloorPaletteAlbedo(surfaceOnly, "gradient", "solid"),
    ).toBeNull();
  });

  it("follows the active render mode's own palette select under auto", () => {
    const state = setSceneFloor(
      setBackgroundMode(
        setRenderMode(setSolidPaletteId(initialState(true), "ember"), "solid"),
        "auto",
      ),
      { paletteTie: true },
    );
    expect(resolveFloorPaletteAlbedo(state, "gradient", "solid")).toEqual(
      autoFloorAlbedo("ember"),
    );
  });

  it("ties to the Flame echo's own palette only while that image is the backdrop", () => {
    const state = setSceneFloor(
      setBackgroundMode(
        setBackgroundFlamePaletteId(initialState(true), "aurora"),
        "flame",
      ),
      { paletteTie: true },
    );
    expect(resolveFloorPaletteAlbedo(state, "flame", "surface")).toEqual(
      autoFloorAlbedo("aurora"),
    );
    // The same state under the gradient source is the dark placeholder the
    // subjects' suppression keeps — a loading state, not an authored
    // choice, so the tie waits for the real echo.
    expect(resolveFloorPaletteAlbedo(state, "gradient", "surface")).toBeNull();
  });

  it("resolves the echo's Custom selection through the shared authored stops", () => {
    const state = setSceneFloor(
      setBackgroundMode(
        setBackgroundFlamePaletteId(initialState(true), "custom"),
        "flame",
      ),
      { paletteTie: true },
    );
    expect(resolveFloorPaletteAlbedo(state, "flame", "solid")).toEqual(
      autoFloorAlbedo(state.customPalette!),
    );
  });
});

describe("setBackgroundMode", () => {
  it("switches the mode immutably", () => {
    const state = initialState(true);
    const next = setBackgroundMode(state, "haze");
    expect(next.background.mode).toBe("haze");
    expect(state.background.mode).toBe("dark");
  });

  it("selects the generated flame mode without adding image state", () => {
    const next = setBackgroundMode(initialState(true), "flame");

    expect(next.background).toEqual({ mode: "flame" });
  });

  it("seeds the custom slot from the dark backdrop's resolved stops on first switch to custom", () => {
    const state = initialState(true);
    const next = setBackgroundMode(state, "custom");
    expect(next.background.mode).toBe("custom");
    expect(next.background.custom).toEqual(resolveBackground({ mode: "dark" }));
  });

  it("seeds the custom slot from the haze backdrop's resolved stops on first switch to custom", () => {
    const state = setBackgroundMode(initialState(true), "haze");
    const next = setBackgroundMode(state, "custom");
    expect(next.background.custom).toEqual(resolveBackground({ mode: "haze" }));
  });

  // An "auto" predecessor's seed is the DERIVED stops (the palette
  // the scene was actually showing), not a flat built-in gradient — "sunset",
  // not a default palette, so a wrong (e.g. always-spectrum) derivation would
  // fail this rather than accidentally matching.
  it("seeds the custom slot from the auto-derived stops on first switch to custom", () => {
    const state = setBackgroundMode(
      setFlamePaletteId(setRenderMode(initialState(true), "flame"), "sunset"),
      "auto",
    );
    const next = setBackgroundMode(state, "custom");
    expect(next.background.custom).toEqual(autoBackground("sunset"));
  });

  it("keeps the existing custom stops instead of re-seeding when selecting custom again", () => {
    const seeded = setBackgroundMode(initialState(true), "custom");
    const authored = {
      top: [0.1, 0.2, 0.3],
      bottom: [0.9, 0.8, 0.7],
    } as const;
    const withCustom = setBackgroundCustom(seeded, authored);
    const next = setBackgroundMode(withCustom, "custom");
    expect(next.background.custom).toEqual(authored);
  });

  it("keeps the authored custom payload when switching away to haze", () => {
    const seeded = setBackgroundMode(initialState(true), "custom");
    const authored = {
      top: [0.1, 0.2, 0.3],
      bottom: [0.9, 0.8, 0.7],
    } as const;
    const withCustom = setBackgroundCustom(seeded, authored);
    const next = setBackgroundMode(withCustom, "haze");
    expect(next.background.mode).toBe("haze");
    expect(next.background.custom).toEqual(authored);
  });

  it("keeps authored custom colors and shape dormant while flame is selected", () => {
    const state = setBackgroundShape(
      setBackgroundCustom(setBackgroundMode(initialState(true), "custom"), {
        top: [0.1, 0.2, 0.3],
        bottom: [0.9, 0.8, 0.7],
      }),
      "radial",
    );

    const next = setBackgroundMode(state, "flame");

    expect(next.background).toEqual({
      mode: "flame",
      custom: {
        top: [0.1, 0.2, 0.3],
        bottom: [0.9, 0.8, 0.7],
      },
      shape: "radial",
    });
  });

  it("seeds a never-authored custom slot from flame mode's dark placeholder", () => {
    const flame = setBackgroundMode(initialState(true), "flame");

    const next = setBackgroundMode(flame, "custom");

    expect(next.background.custom).toEqual(resolveBackground({ mode: "dark" }));
  });

  it("keeps the palette dormant when another backdrop mode is selected", () => {
    const authored = setBackgroundFlamePaletteId(initialState(true), "ember");
    const next = setBackgroundMode(authored, "haze");

    expect(next.background).toEqual({
      mode: "haze",
      flamePaletteId: "ember",
    });
  });
});

// @vitest-environment jsdom
import { Ui } from "./ui";
import type { UiHandlers } from "./ui-handlers";
import { initialState } from "./state-initial";
import { setGlass } from "./state-renderers";
import { setRenderMode } from "./state-view";
import type { AppState } from "./state-model";
import { presetLoadState } from "./preset-load";
import type { Preset } from "../fractal/presets-catalog";
import type { GlassSettings } from "../fractal/glass-settings";
import indexHtml from "./index.html?raw";

/** Glass's part of the panel, driven through the real markup
 * (docs/panel-ia.md). */
const parsed = new DOMParser().parseFromString(indexHtml, "text/html");

afterEach(async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
});

function panel(state: AppState): Ui {
  document.body.replaceChildren();
  for (const node of Array.from(parsed.body.children)) {
    if (node.tagName === "SCRIPT") continue;
    document.body.appendChild(document.importNode(node, true));
  }
  const ui = new Ui(document);
  ui.bind(new Proxy({} as UiHandlers, { get: () => vi.fn() }));
  ui.updateLabels(state);
  return ui;
}

function glass(preset: Preset, settings: GlassSettings = {}): AppState {
  return setGlass(
    setRenderMode(presetLoadState(initialState(true), preset), "glass"),
    settings,
  );
}

const byId = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const hidden = (id: string) => byId(id).classList.contains("hidden");

describe("Glass Scene color panel", () => {
  it("shows Glass's own section for a scene made of maps", () => {
    panel(glass("swirl", { look: "colored" }));
    expect(hidden("glassColorSection")).toBe(false);
    expect(hidden("surfaceColorSection")).toBe(true);
    expect(byId<HTMLSelectElement>("glassColorSource").disabled).toBe(false);
    expect(hidden("glassColorNote")).toBe(true);
  });

  it("shows Surface's section for a formula scene, without Color speed", () => {
    const state = glass("mandelboxClassic", { look: "sealed" });
    panel({
      ...state,
      surface: { ...state.surface, colorSource: "palette" },
    });
    expect(hidden("glassColorSection")).toBe(true);
    expect(hidden("surfaceColorSection")).toBe(false);
    expect(hidden("surfacePaletteRow")).toBe(false);
    expect(hidden("surfaceColorSpeedRow")).toBe(true);
    expect(hidden("surfaceColorGlassNote")).toBe(true);
  });

  const shapeTrapOption = () =>
    byId<HTMLSelectElement>("surfaceColorSource").querySelector(
      'option[value="shapeTrap"]',
    ) as HTMLOptionElement;

  it("offers Shape trap in Glass for an escape-time chain", () => {
    panel(glass("mandelboxPeace", { look: "colored" }));
    expect(shapeTrapOption().disabled).toBe(false);
  });

  it("disables Shape trap in Glass for a Menger carve, which cannot evaluate it", () => {
    panel(glass("mengerCarve", { look: "colored" }));
    expect(shapeTrapOption().disabled).toBe(true);
  });

  it("keeps Shape trap enabled for the same Menger carve in Surface", () => {
    panel(setRenderMode(glass("mengerCarve"), "surface"));
    expect(shapeTrapOption().disabled).toBe(false);
  });

  it("keeps a map scene's Clear colors visible but disabled beside the reason", () => {
    panel(glass("swirl", { colorSource: "height" }));
    expect(hidden("glassColorSection")).toBe(false);
    expect(hidden("glassColorNote")).toBe(false);
    for (const id of [
      "glassColorSource",
      "glassRampPalette",
      "glassColorGammaSlider",
      "glassOrbitPalette",
      "glassColorSpeedSlider",
    ]) {
      expect(byId<HTMLInputElement>(id).disabled, id).toBe(true);
    }
  });

  it("disables a formula scene's Clear colors and describes them by the reason", () => {
    panel(glass("mandelboxClassic"));
    expect(byId<HTMLSelectElement>("surfaceColorSource").disabled).toBe(true);
    expect(byId("surfaceColorGlassNote").textContent).toMatch(/Clear glass/);
    expect(byId("surfaceColorSource").getAttribute("aria-describedby")).toBe(
      "surfaceColorGlassNote",
    );
  });

  it("disables Surface's colors for exact sphere inversion with a stale Colored look", () => {
    panel(glass("glassPearls", { look: "colored" }));
    expect(hidden("glassColorSection")).toBe(true);
    expect(hidden("surfaceColorSection")).toBe(false);
    expect(byId<HTMLSelectElement>("surfaceColorSource").disabled).toBe(true);
    expect(byId("surfaceColorGlassNote").textContent).toMatch(/always clear/);
  });

  it("re-enables Surface's colors in Surface after a dormant Glass view", () => {
    const ui = panel(glass("mandelboxClassic"));
    ui.updateLabels(setRenderMode(glass("mandelboxClassic"), "surface"));
    expect(byId<HTMLSelectElement>("surfaceColorSource").disabled).toBe(false);
    expect(hidden("surfaceColorGlassNote")).toBe(true);
  });

  it("hides the ramp rows for By Transform", () => {
    panel(glass("swirl", { look: "colored" }));
    expect(hidden("glassRampPaletteRow")).toBe(true);
    expect(hidden("glassColorGammaRow")).toBe(true);
  });

  it("shows the ramp rows for Radius and names it 4D Radius in 4D", () => {
    panel(glass("tesseract", { look: "colored", colorSource: "radius" }));
    expect(hidden("glassRampPaletteRow")).toBe(false);
    expect(hidden("glassColorGammaRow")).toBe(false);
    const radius = byId("glassColorSource").querySelector(
      'option[value="radius"]',
    );
    expect(radius?.textContent).toBe("By 4D Radius (warm→cool)");
  });

  it("shows Surface's palette and Color speed for a map scene's orbit trap", () => {
    panel(glass("menger", { look: "colored", colorSource: "palette" }));
    expect(hidden("glassOrbitPaletteRow")).toBe(false);
    expect(hidden("glassColorSpeedRow")).toBe(false);
    expect(hidden("glassRampPaletteRow")).toBe(true);
    expect(hidden("glassColorGammaRow")).toBe(true);
  });

  it("shows Surface's palette without Color speed for 4D orbit rings", () => {
    panel(glass("tesseract", { look: "sealed", colorSource: "rings" }));
    expect(hidden("glassOrbitPaletteRow")).toBe(false);
    expect(hidden("glassColorSpeedRow")).toBe(true);
  });

  it("presents the document's Surface palette and Color speed", () => {
    const state = glass("menger", { look: "colored", colorSource: "palette" });
    panel({
      ...state,
      surface: { ...state.surface, paletteId: "ember", colorSpeed: 0.25 },
    });
    expect(byId<HTMLSelectElement>("glassOrbitPalette").value).toBe("ember");
    expect(byId("glassColorSpeedLabel").textContent).toBe("25%");
  });
});

describe("Glass in the panel", () => {
  it("shows its section and status line in Glass only", () => {
    const ui = panel(glass("swirl"));
    expect(hidden("glassSection")).toBe(false);
    expect(hidden("glassStatus")).toBe(false);
    ui.updateLabels(setRenderMode(glass("swirl"), "points"));
    expect(hidden("glassSection")).toBe(true);
    expect(hidden("glassStatus")).toBe(true);
  });

  it("offers touch turning for a 4D scene and not for a flat one", () => {
    const ui = panel(glass("tesseract"));
    expect(hidden("glassTouchTurnRow")).toBe(false);
    ui.updateLabels(glass("swirl"));
    expect(hidden("glassTouchTurnRow")).toBe(true);
  });

  it("shows exact glass as Clear, whatever look a rounded scene left", () => {
    const ui = panel(glass("glassPearls", { look: "sealed" }));
    const look = byId<HTMLSelectElement>("glassLook");
    expect(look.value).toBe("clear");
    expect(look.disabled).toBe(true);
    expect(look.getAttribute("aria-describedby")).toBe("glassExactNote");
    expect(hidden("glassExactNote")).toBe(false);
    expect(hidden("roundedGlassControls")).toBe(true);
    ui.updateLabels(glass("swirl", { look: "sealed" }));
    expect(look.value).toBe("sealed");
    expect(look.disabled).toBe(false);
    expect(hidden("roundedGlassControls")).toBe(false);
  });

  it("keeps a refused mode button in reach, with its reason", () => {
    const ui = panel(initialState(true));
    ui.glass.setEligibility("Glass needs WebGPU.");
    const button = byId<HTMLButtonElement>("modeGlassBtn");
    expect(button.disabled).toBe(false);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.title).toBe("Glass needs WebGPU.");
    ui.glass.setEligibility(null);
    expect(button.getAttribute("aria-disabled")).toBe("false");
    expect(button.title).toBe("Render the fractal in glass");
  });

  it.each<[string, Preset]>([
    ["3D", "menger"],
    ["4D", "tesseract"],
  ])(
    "rests the scene's backdrop and light in the studio of a %s scene",
    (_, preset) => {
      const backdrop = ["background", "backgroundShape"];
      const light = [
        "surfaceLightAzimuthSlider",
        "surfaceLightElevationSlider",
        "surfaceAmbientSlider",
        "surfaceEnvLightSlider",
      ];
      const rests = (ids: string[]) =>
        ids.map((id) => byId<HTMLInputElement>(id).disabled);
      const ui = panel(glass(preset));
      const fog = ["fogSlider", "fogTintColor", "fogTintStrength"];
      expect(rests(backdrop)).toEqual([true, true]);
      expect(rests(fog)).toEqual([true, true, true]);
      expect(byId("backgroundNote").textContent).toContain("its own sky");
      // One reason for both, said once.
      expect(hidden("fogNote")).toBe(true);
      for (const id of fog)
        expect(byId(id).getAttribute("aria-describedby")).toContain(
          "backgroundNote",
        );
      expect(hidden("surfaceRendererLightingGroup")).toBe(false);
      expect(rests(light)).toEqual([true, true, true, true]);
      expect(byId("surfaceLightingDisclosure").textContent).toContain(
        "its own light",
      );
      for (const id of light)
        expect(byId(id).getAttribute("aria-describedby")).toContain(
          "surfaceLightingDisclosure",
        );

      ui.updateLabels({
        ...glass(preset, { surroundings: "scene" }),
        groundPlane: true,
      });
      expect(rests(backdrop)).toEqual([false, false]);
      expect(rests(fog)).toEqual([false, false, false]);
      expect(hidden("backgroundNote")).toBe(true);
      expect(rests(light)).toEqual([false, false, false, false]);
    },
  );

  it.each<[string, Preset, Preset]>([
    ["3D", "menger", "glassPearls"],
    ["4D", "tesseract", "glassPearls4"],
  ])(
    "offers Surface's samples to exact glass and the skin's own to rounded glass in %s",
    (_, rounded, exact) => {
      const ui = panel(glass(rounded));
      expect(hidden("rendererQualitySection")).toBe(false);
      expect(hidden("surfaceQualityControls")).toBe(false);
      expect(hidden("glassSamplesRow")).toBe(false);
      expect(hidden("surfaceAntialiasRow")).toBe(true);
      ui.updateLabels(glass(exact));
      expect(hidden("glassSamplesRow")).toBe(true);
      expect(hidden("surfaceAntialiasRow")).toBe(false);
      expect(byId<HTMLInputElement>("fogSlider").disabled).toBe(false);
      ui.updateLabels(setRenderMode(glass(rounded), "surface"));
      expect(hidden("glassSamplesRow")).toBe(true);
      expect(hidden("surfaceAntialiasRow")).toBe(false);
    },
  );

  it("gives the backdrop back to a scene that leaves the studio for Solid", () => {
    const ui = panel(glass("menger"));
    ui.updateLabels(setRenderMode(glass("menger"), "solid"));
    expect(byId<HTMLSelectElement>("background").disabled).toBe(false);
    expect(hidden("backgroundNote")).toBe(true);
  });

  it("keeps the exact glass of the pearls in the scene's backdrop and light", () => {
    panel(glass("glassPearls4"));
    expect(byId<HTMLSelectElement>("background").disabled).toBe(false);
    expect(byId<HTMLInputElement>("surfaceLightAzimuthSlider").disabled).toBe(
      false,
    );
  });

  it("keeps the floor's Glass timing when the exact session reports its kind", () => {
    const ui = panel(glass("glassPearls4"));
    ui.setSurfaceSessionKind("sphereInversion");
    expect(byId("floorViewHint").textContent).toBe(
      "Turning the floor on or off restarts the glass.",
    );
  });
});

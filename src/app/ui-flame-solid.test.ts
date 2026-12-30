// @vitest-environment jsdom
import { Ui } from "./ui";
import {
  beginSampledSolidStatus,
  endSampledSolidStatus,
  progressSampledSolidStatus,
  resolveSampledSolidResolution,
} from "./solid-render-status";
import {
  FLAME_ITERATION_DETENTS,
  MAX_COLOR_GAMMA,
  SOLID_ITERATION_DETENTS,
} from "./state-params";
import { initialState } from "./state-initial";
import { defaultTransforms } from "../fractal/presets-flakes";
import { CUSTOM_PALETTE_ID, FLAME_PALETTE_IDS } from "../fractal/palette";
import {
  usePanelMarkup,
  nonFlatTransforms,
  noopHandlers,
  scalarHandlers,
} from "./ui-panel.fixture";

usePanelMarkup();

describe("Ui flame render controls", () => {
  it("names the render mode in the help box while active", () => {
    const ui = new Ui(document);
    ui.updateLabels({ ...initialState(true), renderMode: "flame" });
    expect(document.getElementById("helpTitle")?.textContent).toBe(
      "Flame Render",
    );
  });

  it("reflects exposure and iterations into their sliders and labels", () => {
    const ui = new Ui(document);
    ui.updateLabels({
      ...initialState(true),
      flame: {
        ...initialState(true).flame,
        exposure: 2.5,
        iterations: 42_000_000,
      },
    });

    const exposureSlider = document.getElementById(
      "flameExposureSlider",
    ) as HTMLInputElement;
    expect(exposureSlider.value).toBe("2.5");
    expect(document.getElementById("flameExposureLabel")?.textContent).toBe(
      "2.50×",
    );

    // 42M is not itself a detent: its nearest in log space is the 5e7 detent
    // (index 5), so the slider thumb snaps there for display while the label
    // keeps showing the exact stored value.
    const iterationsSlider = document.getElementById(
      "flameIterationsSlider",
    ) as HTMLInputElement;
    expect(iterationsSlider.value).toBe("5");
    expect(document.getElementById("flameIterationsLabel")?.textContent).toBe(
      "42.0M",
    );
  });

  it("reflects a GPU-scale iteration budget in billions in the Quality label", () => {
    const ui = new Ui(document);
    ui.updateLabels({
      ...initialState(true),
      flame: {
        ...initialState(true).flame,
        iterations: 2_000_000_000,
      },
    });

    expect(
      (document.getElementById("flameIterationsSlider") as HTMLInputElement)
        .value,
    ).toBe("10");
    expect(document.getElementById("flameIterationsLabel")?.textContent).toBe(
      "2B",
    );
  });

  it("applies the exposure slider's value to state.flame.exposure on input", () => {
    const { handlers, current } = scalarHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);

    const slider = document.getElementById(
      "flameExposureSlider",
    ) as HTMLInputElement;
    slider.value = "1.75";
    slider.dispatchEvent(new Event("input"));

    expect(current().flame.exposure).toBe(1.75);
  });

  it("applies the slider's detent index to state.flame.iterations on input", () => {
    const { handlers, current } = scalarHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);

    const slider = document.getElementById(
      "flameIterationsSlider",
    ) as HTMLInputElement;
    slider.value = "3"; // detent index 3 -> FLAME_ITERATION_DETENTS[3]
    slider.dispatchEvent(new Event("input"));

    expect(current().flame.iterations).toBe(FLAME_ITERATION_DETENTS[3]);
  });

  it("reflects gamma, vibrancy, and supersample into their sliders and labels", () => {
    const ui = new Ui(document);
    ui.updateLabels({
      ...initialState(true),
      flame: {
        ...initialState(true).flame,
        gamma: 3.5,
        vibrancy: 0.6,
        supersample: 3,
      },
    });

    expect(
      (document.getElementById("flameGammaSlider") as HTMLInputElement).value,
    ).toBe("3.5");
    expect(document.getElementById("flameGammaLabel")?.textContent).toBe(
      "3.50",
    );

    expect(
      (document.getElementById("flameVibrancySlider") as HTMLInputElement)
        .value,
    ).toBe("0.6");
    expect(document.getElementById("flameVibrancyLabel")?.textContent).toBe(
      "60%",
    );

    expect(
      (document.getElementById("flameSupersampleSlider") as HTMLInputElement)
        .value,
    ).toBe("3");
    expect(
      document.getElementById("flameSupersampleLabel")?.textContent,
    ).toContain("3×");
  });

  it("applies the gamma slider's value to state.flame.gamma on input", () => {
    const { handlers, current } = scalarHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);

    const slider = document.getElementById(
      "flameGammaSlider",
    ) as HTMLInputElement;
    slider.value = "4.5";
    slider.dispatchEvent(new Event("input"));

    expect(current().flame.gamma).toBe(4.5);
  });

  it("applies the vibrancy slider's value to state.flame.vibrancy on input", () => {
    const { handlers, current } = scalarHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);

    const slider = document.getElementById(
      "flameVibrancySlider",
    ) as HTMLInputElement;
    slider.value = "0.25";
    slider.dispatchEvent(new Event("input"));

    expect(current().flame.vibrancy).toBe(0.25);
  });

  it("applies the supersample slider's value to state.flame.supersample on input", () => {
    const { handlers, current } = scalarHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);

    const slider = document.getElementById(
      "flameSupersampleSlider",
    ) as HTMLInputElement;
    slider.value = "3";
    slider.dispatchEvent(new Event("input"));

    expect(current().flame.supersample).toBe(3);
  });

  it("reflects the estimator params into their sliders and labels", () => {
    const ui = new Ui(document);
    ui.updateLabels({
      ...initialState(true),
      flame: {
        ...initialState(true).flame,
        estimatorRadius: 9,
        estimatorMinimumRadius: 1.5,
        estimatorCurve: 1.2,
      },
    });

    expect(
      (
        document.getElementById(
          "flameEstimatorRadiusSlider",
        ) as HTMLInputElement
      ).value,
    ).toBe("9");
    expect(
      document.getElementById("flameEstimatorRadiusLabel")?.textContent,
    ).toBe("9.0px");

    expect(
      (
        document.getElementById(
          "flameEstimatorMinimumRadiusSlider",
        ) as HTMLInputElement
      ).value,
    ).toBe("1.5");
    expect(
      document.getElementById("flameEstimatorMinimumRadiusLabel")?.textContent,
    ).toBe("1.5px");

    expect(
      (document.getElementById("flameEstimatorCurveSlider") as HTMLInputElement)
        .value,
    ).toBe("1.2");
    expect(
      document.getElementById("flameEstimatorCurveLabel")?.textContent,
    ).toBe("1.20");
  });

  it("applies the estimator radius slider's value to state.flame.estimatorRadius on input", () => {
    const { handlers, current } = scalarHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);

    const slider = document.getElementById(
      "flameEstimatorRadiusSlider",
    ) as HTMLInputElement;
    slider.value = "7.5";
    slider.dispatchEvent(new Event("input"));

    expect(current().flame.estimatorRadius).toBe(7.5);
  });

  it("applies the estimator minimum radius slider's value to state.flame.estimatorMinimumRadius on input", () => {
    const { handlers, current } = scalarHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);

    const slider = document.getElementById(
      "flameEstimatorMinimumRadiusSlider",
    ) as HTMLInputElement;
    slider.value = "2.5";
    slider.dispatchEvent(new Event("input"));

    expect(current().flame.estimatorMinimumRadius).toBe(2.5);
  });

  it("applies the estimator curve slider's value to state.flame.estimatorCurve on input", () => {
    const { handlers, current } = scalarHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);

    const slider = document.getElementById(
      "flameEstimatorCurveSlider",
    ) as HTMLInputElement;
    slider.value = "0.8";
    slider.dispatchEvent(new Event("input"));

    expect(current().flame.estimatorCurve).toBe(0.8);
  });

  // Guards against the dropdown and the palette registry drifting apart — the
  // options must match FLAME_PALETTES exactly, in order (legacy first),
  // followed by the Custom sentinel last.
  it("offers exactly the registered flame palettes plus Custom, in order", () => {
    const values = Array.from(
      document.querySelectorAll<HTMLOptionElement>("#flamePalette option"),
    ).map((o) => o.value);
    expect(values).toEqual([...FLAME_PALETTE_IDS, CUSTOM_PALETTE_ID]);
  });

  it("reflects the palette id into the select", () => {
    const ui = new Ui(document);
    ui.updateLabels({
      ...initialState(true),
      flame: { ...initialState(true).flame, paletteId: "aurora" },
    });
    expect(
      (document.getElementById("flamePalette") as HTMLSelectElement).value,
    ).toBe("aurora");
  });

  it("applies the selected palette id to state.flame.paletteId on change", () => {
    const { handlers, current } = scalarHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);

    const select = document.getElementById("flamePalette") as HTMLSelectElement;
    // Not "spectrum": that's the default, so setting it wouldn't prove the
    // change handler actually applies a new value.
    select.value = "sunset";
    select.dispatchEvent(new Event("change"));

    expect(current().flame.paletteId).toBe("sunset");
  });
});

describe("Ui.setFlameProgress", () => {
  it("formats done/budget in millions with a percentage", () => {
    const ui = new Ui(document);
    ui.setFlameProgress(12_345_000, 20_000_000);
    expect(document.getElementById("flameProgress")?.textContent).toBe(
      "12.3M / 20.0M iterations (61%)",
    );
  });

  it("never exceeds 100%, even if done overshoots the budget", () => {
    const ui = new Ui(document);
    ui.setFlameProgress(25_000_000, 20_000_000);
    expect(document.getElementById("flameProgress")?.textContent).toContain(
      "(100%)",
    );
  });

  it("does not claim 100% for a nearly-done progressive frame", () => {
    const ui = new Ui(document);
    ui.setFlameProgress(19_950_000, 20_000_000); // 99.75% — would round to 100.
    expect(document.getElementById("flameProgress")?.textContent).toContain(
      "(99%)",
    );
  });

  it("formats a >= 1e9 budget in billions, done still in millions", () => {
    const ui = new Ui(document);
    ui.setFlameProgress(843_200_000, 2_000_000_000);
    expect(document.getElementById("flameProgress")?.textContent).toBe(
      "843.2M / 2B iterations (42%)",
    );
  });

  it("clears the estimating busy state set by setFlameEstimating", () => {
    const ui = new Ui(document);
    ui.setFlameEstimating();

    ui.setFlameProgress(20_000_000, 20_000_000);

    const progress = document.getElementById("flameProgress");
    expect(progress?.classList.contains("flame-progress-estimating")).toBe(
      false,
    );
    expect(progress?.textContent).toBe("20.0M / 20.0M iterations (100%)");
  });

  it("writes the percentage to the --progress custom property", () => {
    const ui = new Ui(document);
    ui.setFlameProgress(12_345_000, 20_000_000);
    const progress = document.getElementById("flameProgress");
    expect(progress?.style.getPropertyValue("--progress")).toBe("61%");
  });

  it("resets --progress to 0% when called with no iterations done", () => {
    const ui = new Ui(document);
    ui.setFlameProgress(20_000_000, 20_000_000);
    ui.setFlameProgress(0, 20_000_000);
    const progress = document.getElementById("flameProgress");
    expect(progress?.style.getPropertyValue("--progress")).toBe("0%");
  });
});

describe("Ui.setFlameEstimating", () => {
  it("shows the busy label and adds the estimating modifier class", () => {
    const ui = new Ui(document);
    ui.setFlameEstimating();

    const progress = document.getElementById("flameProgress");
    expect(progress?.textContent).toBe("applying density estimate…");
    expect(progress?.classList.contains("flame-progress-estimating")).toBe(
      true,
    );
  });
});

describe("Ui.setFlameEstimateProgress", () => {
  it("renders the determinate percentage, moves the bar, and ends the pulse", () => {
    const ui = new Ui(document);
    ui.setFlameEstimating();
    ui.setFlameEstimateProgress(42, 100);

    const progress = document.getElementById("flameProgress");
    expect(progress?.textContent).toBe("applying density estimate… 42%");
    expect(progress?.style.getPropertyValue("--progress")).toBe("42%");
    expect(progress?.classList.contains("flame-progress-estimating")).toBe(
      false,
    );
  });

  it("floors the percentage, never rounding a nearly-done pass up to 100%", () => {
    const ui = new Ui(document);
    ui.setFlameEstimateProgress(997, 1000);
    expect(document.getElementById("flameProgress")?.textContent).toBe(
      "applying density estimate… 99%",
    );
    expect(
      document
        .getElementById("flameProgress")
        ?.style.getPropertyValue("--progress"),
    ).toBe("99%");
  });

  it("holds the iteration readout until the frame event replaces it", () => {
    const ui = new Ui(document);
    ui.setFlameProgress(20_000_000, 20_000_000);
    ui.setFlameEstimateProgress(500, 1000);
    expect(document.getElementById("flameProgress")?.textContent).toBe(
      "applying density estimate… 50%",
    );

    ui.setFlameProgress(20_000_000, 20_000_000);
    expect(document.getElementById("flameProgress")?.textContent).toBe(
      "20.0M / 20.0M iterations (100%)",
    );
    expect(
      document
        .getElementById("flameProgress")
        ?.style.getPropertyValue("--progress"),
    ).toBe("100%");
  });
});

describe("Ui.setFlameSupersampleNote", () => {
  function note(): HTMLElement | null {
    return document.getElementById("flameSupersampleNote");
  }

  it("starts empty, rendered (never .hidden)", () => {
    new Ui(document);
    expect(note()?.textContent).toBe("");
    expect(note()?.classList.contains("hidden")).toBe(false);
  });

  it("shows a reduced-from message when passed an effective value", () => {
    const ui = new Ui(document);
    ui.setFlameSupersampleNote(1, 3);
    expect(note()?.textContent).toBe(
      "Reduced to 1× (from 3×) to fit available memory.",
    );
  });

  it("clears back to empty text on null, the element staying rendered", () => {
    const ui = new Ui(document);
    ui.setFlameSupersampleNote(1, 3);
    ui.setFlameSupersampleNote(null);
    expect(note()?.textContent).toBe("");
    // Visibility is text-driven: the live region must stay in the
    // accessibility tree so the NEXT clamp message actually announces.
    expect(note()?.classList.contains("hidden")).toBe(false);
  });
});

describe("Ui.setFlameBackendNote", () => {
  function note(): HTMLElement | null {
    return document.getElementById("flameBackendNote");
  }

  it("starts empty, rendered (never .hidden)", () => {
    new Ui(document);
    expect(note()?.textContent).toBe("");
    expect(note()?.classList.contains("hidden")).toBe(false);
  });

  it("shows a GPU accumulation message with the adapter label", () => {
    const ui = new Ui(document);
    ui.setFlameBackendNote("gpu", "Apple M2");
    expect(note()?.textContent).toBe("GPU accumulation (Apple M2)");
    expect(note()?.classList.contains("hidden")).toBe(false);
  });

  it("omits the parenthetical when no adapter label is given", () => {
    const ui = new Ui(document);
    ui.setFlameBackendNote("gpu");
    expect(note()?.textContent).toBe("GPU accumulation");
  });

  it("shows a CPU accumulation message, ignoring any adapter label", () => {
    const ui = new Ui(document);
    ui.setFlameBackendNote("cpu");
    expect(note()?.textContent).toBe("CPU accumulation");
  });

  it("clears back to empty text on null, the element staying rendered", () => {
    const ui = new Ui(document);
    ui.setFlameBackendNote("gpu", "Apple M2");
    ui.setFlameBackendNote(null);
    expect(note()?.textContent).toBe("");
    // Text-driven visibility: the restart-time clear must leave the
    // live region in the accessibility tree, or the fresh worker's
    // backend report announces unreliably.
    expect(note()?.classList.contains("hidden")).toBe(false);
  });

  it("escalates to the warning tier for a software adapter", () => {
    const ui = new Ui(document);
    ui.setFlameBackendNote(
      "gpu",
      "fallback adapter (software)",
      undefined,
      true,
    );
    expect(note()?.textContent).toBe(
      "GPU accumulation (fallback adapter (software))",
    );
    expect(note()?.classList.contains("flame-note")).toBe(true);
    expect(note()?.classList.contains("flame-note-info")).toBe(false);
  });

  it("returns to the info tier when a later backend is hardware", () => {
    const ui = new Ui(document);
    ui.setFlameBackendNote(
      "gpu",
      "fallback adapter (software)",
      undefined,
      true,
    );
    ui.setFlameBackendNote("gpu", "Apple M2");
    expect(note()?.classList.contains("flame-note-info")).toBe(true);
    expect(note()?.classList.contains("flame-note")).toBe(false);
  });
});

describe("Ui solid render controls", () => {
  const byId = (id: string): HTMLElement =>
    document.getElementById(id) as HTMLElement;

  it("names the render mode in the help box while active", () => {
    const ui = new Ui(document);
    ui.updateLabels({ ...initialState(true), renderMode: "solid" });
    expect(document.getElementById("helpTitle")?.textContent).toBe(
      "Solid Render",
    );
  });

  it("reflects threshold, lighting, and floor presentation into their controls", () => {
    const ui = new Ui(document);
    ui.updateLabels({
      ...initialState(true),
      renderMode: "solid",
      solid: {
        ...initialState(true).solid,
        threshold: 0.6,
        lightAzimuth: -45,
        lightElevation: 70,
        ambient: 0.5,
        envLight: 0.65,
        floorEnabled: true,
        floorPattern: "checker",
        floorTileScale: 1.2,
        floorEmission: 1.5,
      },
    });

    expect(
      (document.getElementById("solidThresholdSlider") as HTMLInputElement)
        .value,
    ).toBe("0.6");
    expect(document.getElementById("solidThresholdLabel")?.textContent).toBe(
      "0.60",
    );

    expect(
      (document.getElementById("solidLightAzimuthSlider") as HTMLInputElement)
        .value,
    ).toBe("-45");
    expect(document.getElementById("solidLightAzimuthLabel")?.textContent).toBe(
      "-45°",
    );

    expect(
      (document.getElementById("solidLightElevationSlider") as HTMLInputElement)
        .value,
    ).toBe("70");
    expect(
      document.getElementById("solidLightElevationLabel")?.textContent,
    ).toBe("70°");

    expect(
      (document.getElementById("solidAmbientSlider") as HTMLInputElement).value,
    ).toBe("0.5");
    expect(document.getElementById("solidAmbientLabel")?.textContent).toBe(
      "50%",
    );
    expect(
      (document.getElementById("solidEnvLightSlider") as HTMLInputElement)
        .value,
    ).toBe("0.65");
    expect(document.getElementById("solidEnvLightLabel")?.textContent).toBe(
      "65%",
    );
    expect(
      (document.getElementById("floorEnabledCheckbox") as HTMLInputElement)
        .checked,
    ).toBe(true);
    expect(
      (document.getElementById("floorPatternSelect") as HTMLSelectElement)
        .value,
    ).toBe("checker");
    expect(
      (document.getElementById("floorTileScaleSlider") as HTMLInputElement)
        .value,
    ).toBe("1.2");
    expect(
      (document.getElementById("floorEmissionSlider") as HTMLInputElement)
        .value,
    ).toBe("1.5");
    expect(byId("floorPatternRow").classList.contains("hidden")).toBe(false);
  });

  it("applies the threshold slider's value to state.solid.threshold on input", () => {
    const { handlers, current } = scalarHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);

    const slider = document.getElementById(
      "solidThresholdSlider",
    ) as HTMLInputElement;
    slider.value = "0.45";
    slider.dispatchEvent(new Event("input"));

    expect(current().solid.threshold).toBe(0.45);
  });

  it("applies the light azimuth slider's value to state.solid.lightAzimuth on input", () => {
    const { handlers, current } = scalarHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);

    const slider = document.getElementById(
      "solidLightAzimuthSlider",
    ) as HTMLInputElement;
    slider.value = "-90";
    slider.dispatchEvent(new Event("input"));

    expect(current().solid.lightAzimuth).toBe(-90);
  });

  it("applies the light elevation slider's value to state.solid.lightElevation on input", () => {
    const { handlers, current } = scalarHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);

    const slider = document.getElementById(
      "solidLightElevationSlider",
    ) as HTMLInputElement;
    slider.value = "35";
    slider.dispatchEvent(new Event("input"));

    expect(current().solid.lightElevation).toBe(35);
  });

  it("applies the ambient slider's value to state.solid.ambient on input", () => {
    const { handlers, current } = scalarHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);

    const slider = document.getElementById(
      "solidAmbientSlider",
    ) as HTMLInputElement;
    slider.value = "0.4";
    slider.dispatchEvent(new Event("input"));

    expect(current().solid.ambient).toBe(0.4);
  });

  it.each([
    ["solidEnvLightSlider", "0.8", "envLight", 0.8],
    ["floorPatternSelect", "checker", "floorPattern", "checker"],
    ["floorTileScaleSlider", "1.4", "floorTileScale", 1.4],
    ["floorEmissionSlider", "2", "floorEmission", 2],
  ] as const)(
    "applies %s to Solid presentation",
    (id, value, key, expected) => {
      const { handlers, current } = scalarHandlers({
        ...initialState(true),
        renderMode: "solid",
      });
      const ui = new Ui(document);
      ui.bind(handlers);
      const input = document.getElementById(id) as HTMLInputElement;
      input.value = value;
      input.dispatchEvent(
        new Event(id.endsWith("Select") ? "change" : "input"),
      );
      expect(current().solid[key]).toBe(expected);
    },
  );

  it("turns the scene floor on from Solid for every view, and Balloon gates no row", () => {
    const { handlers, current } = scalarHandlers({
      ...initialState(true),
      renderMode: "solid",
    });
    const ui = new Ui(document);
    ui.bind(handlers);
    const checkbox = document.getElementById(
      "floorEnabledCheckbox",
    ) as HTMLInputElement;
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event("change"));
    expect(current().solid.floorEnabled).toBe(true);
    expect(current().groundPlane).toBe(true);

    ui.updateLabels({ ...current(), balloonEcho: true });
    expect(checkbox.disabled).toBe(false);
    expect(byId("floorPatternRow").classList.contains("hidden")).toBe(false);
  });

  it("reflects iterations and resolution into their sliders and labels", () => {
    const ui = new Ui(document);
    ui.updateLabels({
      ...initialState(true),
      solid: {
        ...initialState(true).solid,
        iterations: 42_000_000,
        resolution: 224,
      },
    });

    expect(
      (document.getElementById("solidIterationsSlider") as HTMLInputElement)
        .value,
    ).toBe("5");
    expect(document.getElementById("solidIterationsLabel")?.textContent).toBe(
      "42.0M",
    );

    expect(
      (document.getElementById("solidResolutionSlider") as HTMLInputElement)
        .value,
    ).toBe("224");
    expect(
      document.getElementById("solidResolutionLabel")?.textContent,
    ).toContain("224³");
  });

  it("applies the iterations slider's value to state.solid.iterations on input", () => {
    const { handlers, current } = scalarHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);

    const slider = document.getElementById(
      "solidIterationsSlider",
    ) as HTMLInputElement;
    slider.value = "2";
    slider.dispatchEvent(new Event("input"));

    expect(current().solid.iterations).toBe(SOLID_ITERATION_DETENTS[2]);
  });

  it("applies the resolution slider's value to state.solid.resolution on input", () => {
    const { handlers, current } = scalarHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);

    const slider = document.getElementById(
      "solidResolutionSlider",
    ) as HTMLInputElement;
    slider.value = "224";
    slider.dispatchEvent(new Event("input"));

    expect(current().solid.resolution).toBe(224);
  });

  // Orbit palettes exclude the legacy wire sentinel: ordinary coloring is
  // selected from Solid's leading Color Mode control instead.
  it("offers exactly the registered orbit palettes plus Custom, in order", () => {
    const values = Array.from(
      document.querySelectorAll<HTMLOptionElement>("#solidPalette option"),
    ).map((o) => o.value);
    expect(values).toEqual([
      ...FLAME_PALETTE_IDS.filter((id) => id !== "legacy"),
      CUSTOM_PALETTE_ID,
    ]);
  });

  it("reflects the palette id into the select", () => {
    const ui = new Ui(document);
    ui.updateLabels({
      ...initialState(true),
      solid: { ...initialState(true).solid, paletteId: "aurora" },
    });
    expect(
      (document.getElementById("solidPalette") as HTMLSelectElement).value,
    ).toBe("aurora");
  });

  it("applies the selected palette id to state.solid.paletteId on change", () => {
    const { handlers, current } = scalarHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);

    const select = document.getElementById("solidPalette") as HTMLSelectElement;
    // Not "spectrum": that's the default, so setting it wouldn't prove the
    // change handler actually applies a new value.
    select.value = "sunset";
    select.dispatchEvent(new Event("change"));

    expect(current().solid.paletteId).toBe("sunset");
  });

  it.each([
    ["flat", defaultTransforms(), "solidColorModeRow", "solidFourDColorRow"],
    [
      "non-flat",
      nonFlatTransforms(),
      "solidFourDColorRow",
      "solidColorModeRow",
    ],
  ] as const)(
    "shows the %s dimensional Color selector first inside Solid",
    (_dimension, transforms, visibleRow, hiddenRow) => {
      const base = initialState(true);
      const ui = new Ui(document);
      ui.updateLabels({
        ...base,
        renderMode: "solid",
        transforms: [...transforms],
        solid: { ...base.solid, paletteId: "legacy" },
      });

      expect(byId("colorSection").classList.contains("hidden")).toBe(true);
      expect(byId("solidColorSection").classList.contains("hidden")).toBe(
        false,
      );
      expect(byId(visibleRow).classList.contains("hidden")).toBe(false);
      expect(byId(hiddenRow).classList.contains("hidden")).toBe(true);
      expect(byId("solidOrbitPaletteRow").classList.contains("hidden")).toBe(
        true,
      );
    },
  );

  it("presents Orbit palette as the additional flat mode and reveals Palette", () => {
    const ui = new Ui(document);
    ui.updateLabels({ ...initialState(true), renderMode: "solid" });

    expect(byId("solidColorModeRow").classList.contains("hidden")).toBe(false);
    expect((byId("solidColorMode") as HTMLSelectElement).value).toBe("orbit");
    expect(byId("solidFourDColorRow").classList.contains("hidden")).toBe(true);
    expect(byId("solidOrbitPaletteRow").classList.contains("hidden")).toBe(
      false,
    );
    for (const id of [
      "solidRampPaletteRow",
      "solidPositionColorsRow",
      "solidColorGammaRow",
    ]) {
      expect(byId(id).classList.contains("hidden"), id).toBe(true);
    }
  });

  it("presents Orbit palette as the additional 4D mode", () => {
    const ui = new Ui(document);
    ui.updateLabels({
      ...initialState(true),
      renderMode: "solid",
      transforms: nonFlatTransforms(),
    });

    expect(byId("solidColorModeRow").classList.contains("hidden")).toBe(true);
    expect(byId("solidFourDColorRow").classList.contains("hidden")).toBe(false);
    expect((byId("solidFourDColor") as HTMLSelectElement).value).toBe("orbit");
    expect(byId("solidOrbitPaletteRow").classList.contains("hidden")).toBe(
      false,
    );
  });

  it("maps Solid's flattened mode selector onto mode and orbit-palette state", () => {
    const { handlers, current } = scalarHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    const mode = byId("solidColorMode") as HTMLSelectElement;

    mode.value = "height";
    mode.dispatchEvent(new Event("change"));
    expect(current().colorMode).toBe("height");
    expect(current().solid.paletteId).toBe("legacy");

    mode.value = "orbit";
    mode.dispatchEvent(new Event("change"));
    expect(current().solid.paletteId).toBe("spectrum");
  });

  it.each([
    ["transform", true, true, true],
    ["height", false, true, false],
    ["radius", false, true, false],
    ["position", true, false, false],
    ["uniform", true, true, true],
  ] as const)(
    "gates Solid flat %s dependent controls",
    (colorMode, rampHidden, positionHidden, gammaHidden) => {
      const base = initialState(true);
      const ui = new Ui(document);
      ui.updateLabels({
        ...base,
        renderMode: "solid",
        colorMode,
        solid: { ...base.solid, paletteId: "legacy" },
      });

      expect(byId("solidRampPaletteRow").classList.contains("hidden")).toBe(
        rampHidden,
      );
      expect(byId("solidPositionColorsRow").classList.contains("hidden")).toBe(
        positionHidden,
      );
      expect(byId("solidColorGammaRow").classList.contains("hidden")).toBe(
        gammaHidden,
      );
    },
  );

  it("applies Solid's mirror controls to the existing authored color definition", () => {
    const base = initialState(true);
    const { handlers, current } = scalarHandlers({
      ...base,
      renderMode: "solid",
      solid: { ...base.solid, paletteId: "legacy" },
    });
    const ui = new Ui(document);
    ui.bind(handlers);

    const mode = byId("solidColorMode") as HTMLSelectElement;
    mode.value = "height";
    mode.dispatchEvent(new Event("change"));
    const ramp = byId("solidRampPalette") as HTMLSelectElement;
    ramp.value = "ember";
    ramp.dispatchEvent(new Event("change"));
    const gamma = byId("solidColorGammaSlider") as HTMLInputElement;
    gamma.value = "1";
    gamma.dispatchEvent(new Event("input"));

    expect(current().colorMode).toBe("height");
    expect(current().rampPaletteId).toBe("ember");
    expect(current().colorGamma).toBe(MAX_COLOR_GAMMA);
  });

  it("reports Solid position-axis edits through the shared authored triple", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    const x = byId("solidPositionAxisX") as HTMLInputElement;
    const y = byId("solidPositionAxisY") as HTMLInputElement;
    const z = byId("solidPositionAxisZ") as HTMLInputElement;
    x.value = "#ff0000";
    y.value = "#008000";
    z.value = "#0000ff";

    y.dispatchEvent(new Event("input", { bubbles: true }));

    expect(handlers.onPositionAxisColors).toHaveBeenCalledWith({
      x: [1, 0, 0],
      y: [0, 128 / 255, 0],
      z: [0, 0, 1],
    });
  });

  it("shows Solid's ramp Custom editor for a mode-driven custom ramp", () => {
    const base = initialState(true);
    const ui = new Ui(document);
    ui.updateLabels({
      ...base,
      renderMode: "solid",
      colorMode: "height",
      rampPaletteId: "custom",
      solid: { ...base.solid, paletteId: "legacy" },
      customPalette: {
        stops: [
          [1, 0, 0],
          [0, 1, 0],
        ],
      },
    });

    expect(byId("solidRampCustomPaletteRow").classList.contains("hidden")).toBe(
      false,
    );
    expect(byId("solidRampCustomPaletteInfo").textContent).toBe(
      "2-stop gradient; an edit makes it a 256-color ramp",
    );
  });
});

describe("Ui.setSolidProgress", () => {
  const sampled = (done: number, budget: number, effective = 192) =>
    progressSampledSolidStatus(
      resolveSampledSolidResolution(
        beginSampledSolidStatus(192, budget),
        effective,
      ),
      done,
      budget,
    );

  it("uses one sampled identity/resolution/convergence label while active and complete", () => {
    const ui = new Ui(document);
    ui.setSampledSolidStatus(sampled(5, 10, 128));
    const progress = document.getElementById("solidProgress");
    const fallback = document.getElementById("solidResolutionNote");
    expect(progress?.textContent).toContain(
      "Solid · 128³ voxels (requested 192³) · converging 50%",
    );
    expect(fallback?.textContent).toBe(
      "Memory fallback active: requested 192³, rendering 128³ voxels.",
    );
    expect(fallback?.getAttribute("role")).toBe("status");
    expect(fallback?.getAttribute("aria-live")).toBe("polite");

    ui.setSampledSolidStatus(sampled(10, 10));
    expect(progress?.textContent).toContain("Solid · 192³ voxels · converged");
    expect(fallback?.textContent).toBe("");
  });

  it.each(["cancelled", "failed"] as const)(
    "discloses an incomplete %s session",
    (phase) => {
      const ui = new Ui(document);
      ui.setSampledSolidStatus(endSampledSolidStatus(sampled(4, 10), phase));
      expect(document.getElementById("solidProgress")?.textContent).toContain(
        `${phase} · incomplete at 40%`,
      );
    },
  );

  it("formats done/budget in millions with a percentage", () => {
    const ui = new Ui(document);
    ui.setSolidProgress(12_345_000, 20_000_000);
    expect(document.getElementById("solidProgress")?.textContent).toBe(
      "Solid · requested 192³ voxels · effective resolution pending · converging 61% · 12.3M / 20.0M iterations",
    );
  });

  it("never exceeds 100%, even if done overshoots the budget", () => {
    const ui = new Ui(document);
    ui.setSolidProgress(25_000_000, 20_000_000);
    expect(document.getElementById("solidProgress")?.textContent).toContain(
      "converged",
    );
  });

  it("writes the percentage to the --progress custom property", () => {
    const ui = new Ui(document);
    ui.setSolidProgress(12_345_000, 20_000_000);
    const progress = document.getElementById("solidProgress");
    expect(progress?.style.getPropertyValue("--progress")).toBe("61%");
  });

  it("resets --progress to 0% when called with no iterations done", () => {
    const ui = new Ui(document);
    ui.setSolidProgress(20_000_000, 20_000_000);
    ui.setSolidProgress(0, 20_000_000);
    const progress = document.getElementById("solidProgress");
    expect(progress?.style.getPropertyValue("--progress")).toBe("0%");
  });
});

describe("Ui.setSolidResolutionNote", () => {
  function note(): HTMLElement | null {
    return document.getElementById("solidResolutionNote");
  }

  it("starts empty, rendered (never .hidden)", () => {
    new Ui(document);
    expect(note()?.textContent).toBe("");
    expect(note()?.classList.contains("hidden")).toBe(false);
  });

  it("shows a reduced-from message when passed an effective value", () => {
    const ui = new Ui(document);
    ui.setSolidResolutionNote(128, 192);
    expect(note()?.textContent).toBe(
      "Memory fallback active: requested 192³, rendering 128³ voxels.",
    );
  });

  it("clears back to empty text on null, the element staying rendered", () => {
    const ui = new Ui(document);
    ui.setSolidResolutionNote(128, 192);
    ui.setSolidResolutionNote(null);
    expect(note()?.textContent).toBe("");
    expect(note()?.classList.contains("hidden")).toBe(false);
  });
});

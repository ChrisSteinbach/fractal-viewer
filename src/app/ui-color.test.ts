// @vitest-environment jsdom
import { Ui } from "./ui";
import { BALLOON_PALETTE_IDS } from "./state-model";
import { initialState } from "./state-initial";
import { MAX_COLOR_GAMMA } from "./state-params";
import {
  setFlamePaletteId,
  setSolidPaletteId,
  setSurfacePaletteId,
} from "./state-look";
import { setSurfaceColorSource } from "./state-renderers";
import { SURFACE_COLOR_SOURCES } from "./surface-params";
import type { AppState } from "./state-model";
import { defaultTransforms } from "../fractal/presets-flakes";
import { CUSTOM_PALETTE_ID, FLAME_PALETTE_IDS } from "../fractal/palette";
import type { RampPalette, RgbStop } from "../fractal/palette";
import { adjustRamp, NO_RAMP_ADJUST, seedRamp } from "../fractal/palette-ramp";
import {
  buildColorModeLUT,
  LEGACY_POSITION_AXIS_COLORS,
} from "../fractal/color";
import { to255 } from "../fractal/vec";
import { FOUR_D_COLOR_MODES } from "../fractal/types";
import {
  usePanelMarkup,
  nonFlatTransforms,
  noopHandlers,
  scalarHandlers,
} from "./ui-panel.fixture";

usePanelMarkup();

describe("palette field vocabulary", () => {
  const fields = [
    {
      id: "rampPalette",
      label: "Color ramp palette",
      firstValue: "legacy",
      firstLabel: "Classic",
    },
    {
      id: "flamePalette",
      label: "Palette (restarts render)",
      firstValue: "legacy",
      firstLabel: "Classic",
    },
    {
      id: "solidPalette",
      label: "Palette (restarts render)",
      firstValue: "spectrum",
      firstLabel: "Spectrum",
    },
    {
      id: "solidRampPalette",
      label: "Color ramp palette",
      firstValue: "legacy",
      firstLabel: "Classic",
    },
    {
      id: "surfacePalette",
      label: "Palette",
      firstValue: "spectrum",
      firstLabel: "Spectrum",
    },
    {
      id: "backgroundFlamePalette",
      label: "Backdrop flame palette",
      firstValue: "legacy",
      firstLabel: "Classic",
    },
    {
      id: "balloonPalette",
      label: "Balloon palette",
      firstValue: "inherit",
      firstLabel: "Inherit renderer color",
    },
  ] as const;

  function directLabelText(select: HTMLSelectElement): string {
    const label = select.closest("label");
    if (!label) throw new Error(`No label for #${select.id}`);
    return Array.from(label.childNodes)
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent ?? "")
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
  }

  it.each(fields)(
    "$id has its contextual label and first option",
    ({ id, label, firstValue, firstLabel }) => {
      const select = document.getElementById(id) as HTMLSelectElement;
      expect(directLabelText(select)).toBe(label);
      expect(select.options[0]?.value).toBe(firstValue);
      expect(select.options[0]?.textContent).toBe(firstLabel);
    },
  );

  it("homes each renderer's controls in its own Scene color section", () => {
    const homes = {
      colorMode: "colorSection",
      fourDColor: "colorSection",
      flameExposureSlider: "flameToneSection",
      flameGammaSlider: "flameToneSection",
      flameVibrancySlider: "flameToneSection",
      flamePalette: "flameToneSection",
      solidPalette: "solidColorSection",
      solidColorMode: "solidColorSection",
      solidFourDColor: "solidColorSection",
      solidRampPalette: "solidColorSection",
      solidColorGammaSlider: "solidColorSection",
      solidPositionAxisX: "solidColorSection",
      surfaceColorSource: "surfaceColorSection",
      surfacePalette: "surfaceColorSection",
      surfaceColorSpeedSlider: "surfaceColorSection",
    } as const;

    for (const [controlId, sectionId] of Object.entries(homes)) {
      expect(
        document.getElementById(controlId)?.closest("details.panel-section")
          ?.id,
        controlId,
      ).toBe(sectionId);
    }
    expect(
      document.getElementById("solidPalette")?.closest("details")?.id,
    ).not.toBe("solidSurfaceSection");
  });

  it("keeps Solid's color registries aligned with Points plus Orbit palette", () => {
    const entries = (id: string): [string, string][] =>
      Array.from(
        document.querySelectorAll<HTMLOptionElement>(`#${id} option`),
      ).map((option) => [option.value, option.textContent ?? ""]);

    expect(entries("solidColorMode")).toEqual([
      ...entries("colorMode"),
      ["orbit", "Orbit palette"],
    ]);
    expect(entries("solidFourDColor")).toEqual([
      ...entries("fourDColor"),
      ["orbit", "Orbit palette"],
    ]);
    expect(entries("solidRampPalette")).toEqual(entries("rampPalette"));
  });

  it("labels each legacy wire sentinel for its local meaning", () => {
    const legacyOptions = Array.from(
      document.querySelectorAll<HTMLOptionElement>('option[value="legacy"]'),
    );
    expect(legacyOptions.map((option) => option.closest("select")?.id)).toEqual(
      [
        "rampPalette",
        "backgroundFlamePalette",
        "flamePalette",
        "solidRampPalette",
        "glassRampPalette",
      ],
    );
    expect(legacyOptions.map((option) => option.textContent)).toEqual([
      "Classic",
      "Classic",
      "Classic",
      "Classic",
      "Classic",
    ]);
  });

  it("offers Glass's orbit palette exactly Surface's palette choices", () => {
    const entries = (id: string): [string, string][] =>
      Array.from(
        document.querySelectorAll<HTMLOptionElement>(`#${id} option`),
      ).map((option) => [option.value, option.textContent ?? ""]);

    expect(entries("glassOrbitPalette")).toEqual(entries("surfacePalette"));
  });

  it("keeps Surface gradient-only and in registry order", () => {
    const values = Array.from(
      document.querySelectorAll<HTMLOptionElement>("#surfacePalette option"),
    ).map((option) => option.value);
    expect(values).toEqual([
      ...FLAME_PALETTE_IDS.filter((id) => id !== "legacy"),
      CUSTOM_PALETTE_ID,
    ]);
    expect(values).not.toContain("legacy");
  });

  it("keeps Balloon's independent inherit wire value and no legacy option", () => {
    const values = Array.from(
      document.querySelectorAll<HTMLOptionElement>("#balloonPalette option"),
    ).map((option) => option.value);
    expect(values).toEqual(BALLOON_PALETTE_IDS);
    expect(values[0]).toBe("inherit");
    expect(values).not.toContain("legacy");
  });
});

describe("Ui color contrast slider", () => {
  function colorGammaRow(): HTMLElement {
    return document.getElementById("colorGammaRow") as HTMLElement;
  }

  it("is hidden while the color mode is transform", () => {
    const ui = new Ui(document);
    ui.updateLabels({ ...initialState(true), colorMode: "transform" });
    expect(colorGammaRow().classList.contains("hidden")).toBe(true);
  });

  it("is hidden while the color mode is uniform", () => {
    const ui = new Ui(document);
    ui.updateLabels({ ...initialState(true), colorMode: "uniform" });
    expect(colorGammaRow().classList.contains("hidden")).toBe(true);
  });

  it("is shown while the color mode is height", () => {
    const ui = new Ui(document);
    ui.updateLabels({ ...initialState(true), colorMode: "height" });
    expect(colorGammaRow().classList.contains("hidden")).toBe(false);
  });

  // The slider element holds a log-scale POSITION in [-1, 1], not the gamma —
  // these pin the two ends of that contract: full right is MAX_COLOR_GAMMA,
  // dead center is exactly neutral 1 (no float fuzz — 5 ** 0 === 1), so the
  // default slider state can never drift the persisted gamma off its
  // neutral value.
  it("state.colorGamma reaches MAX_COLOR_GAMMA at the far right", () => {
    const { handlers, current } = scalarHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);

    const slider = document.getElementById(
      "colorGammaSlider",
    ) as HTMLInputElement;
    slider.value = "1";
    slider.dispatchEvent(new Event("input"));

    expect(current().colorGamma).toBe(MAX_COLOR_GAMMA);
  });

  it("state.colorGamma is exactly neutral 1 at the center", () => {
    const { handlers, current } = scalarHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);

    const slider = document.getElementById(
      "colorGammaSlider",
    ) as HTMLInputElement;
    slider.value = "0";
    slider.dispatchEvent(new Event("input"));

    expect(current().colorGamma).toBe(1);
  });
});

describe("Ui color legend painting", () => {
  // WHICH legend a state calls for — the family, the gradient, the labels —
  // is `legend-spec.ts`'s `deriveLegend`, covered without a DOM at all in
  // legend-spec.test.ts. What is left here is the PAINTING: that the panel
  // shows the spec it was handed, that the palette captions come from
  // index.html's own option labels, and that a repaint leaves nothing stale.
  function legend(): HTMLElement {
    return document.getElementById("legend") as HTMLElement;
  }
  function legendBar(): HTMLElement {
    return document.getElementById("legendBar") as HTMLElement;
  }
  function legendLabelLow(): HTMLElement {
    return document.getElementById("legendLabelLow") as HTMLElement;
  }
  function legendLabelMid(): HTMLElement {
    return document.getElementById("legendLabelMid") as HTMLElement;
  }
  function legendLabelHigh(): HTMLElement {
    return document.getElementById("legendLabelHigh") as HTMLElement;
  }
  function legendSwatches(): HTMLElement {
    return document.getElementById("legendSwatches") as HTMLElement;
  }
  /** The CSS `rgb()` string for LUT entry `index` (0-255) — the same
   * byte-conversion the legend itself uses (color management is disabled,
   * so these bytes match the rendered cloud exactly). */
  function lutRgb(lut: Float32Array, index: number): string {
    return `rgb(${to255(lut[index * 3])}, ${to255(lut[index * 3 + 1])}, ${to255(
      lut[index * 3 + 2],
    )})`;
  }
  /** A state whose first transform carries a non-trivial `w` block, making
   * the system non-flat (affine4.ts's isFlatTransform) and routing the view
   * to the 4D projection. */
  function fourDState(): AppState {
    const state = initialState(true);
    const [first, ...rest] = state.transforms;
    return {
      ...state,
      transforms: [{ ...first, w: { position: 0.5 } }, ...rest],
    };
  }

  it("paints a gradient bar with its three labels, hiding the swatch strip", () => {
    const ui = new Ui(document);
    ui.updateLabels({ ...initialState(true), colorMode: "height" });

    expect(legend().classList.contains("hidden")).toBe(false);
    expect(legendBar().classList.contains("hidden")).toBe(false);
    expect(legendSwatches().classList.contains("hidden")).toBe(true);
    expect(legendLabelLow().textContent).toBe("low");
    expect(legendLabelMid().textContent).toBe("");
    expect(legendLabelHigh().textContent).toBe("high");

    // The bar carries the derived gradient itself, endpoints derived from
    // the shared ramp (buildColorModeLUT) rather than hardcoded.
    const lut = buildColorModeLUT("height", 1);
    const background = legendBar().style.backgroundImage;
    expect(background).toContain(lutRgb(lut, 0));
    expect(background).toContain(lutRgb(lut, 255));
  });

  it("paints a swatch strip as labeled spans, hiding the bar", () => {
    const ui = new Ui(document);
    ui.updateLabels({ ...initialState(true), colorMode: "position" });

    expect(legend().classList.contains("hidden")).toBe(false);
    expect(legendBar().classList.contains("hidden")).toBe(true);
    expect(legendSwatches().classList.contains("hidden")).toBe(false);
    const letters = Array.from(
      legendSwatches().querySelectorAll(".legend-more"),
    ).map((el) => el.textContent);
    expect(letters).toEqual(["X", "Y", "Z"]);
    const swatches = Array.from(
      legendSwatches().querySelectorAll<HTMLElement>(".legend-swatch"),
    ).map((el) => el.style.backgroundColor);
    expect(swatches).toEqual([
      "rgb(255, 0, 0)",
      "rgb(0, 255, 0)",
      "rgb(0, 0, 255)",
    ]);
  });

  it("hides the legend entirely for uniform coloring", () => {
    const ui = new Ui(document);
    ui.updateLabels({ ...initialState(true), colorMode: "uniform" });
    expect(legend().classList.contains("hidden")).toBe(true);
  });

  it("captions a palette bar with index.html's own option label", () => {
    // index.html's option text is the app's single source of palette display
    // names — the one input `deriveLegend` cannot derive, so this is where
    // the `<select>` lookup is pinned.
    const ui = new Ui(document);
    ui.updateLabels({
      ...initialState(true),
      colorMode: "uniform",
      renderMode: "flame" as const,
      flame: { ...initialState(true).flame, paletteId: "ember" },
    });

    expect(legend().classList.contains("hidden")).toBe(false);
    expect(legendLabelMid().textContent).toBe("Ember palette");
  });

  it("clears the previous family's labels when the legend family changes", () => {
    const ui = new Ui(document);
    ui.updateLabels(fourDState());
    ui.updateLabels({ ...initialState(true), colorMode: "height" });
    expect(legendLabelLow().textContent).toBe("low");
    expect(legendLabelMid().textContent).toBe("");
    expect(legendLabelHigh().textContent).toBe("high");
  });

  it("shows the legend again after returning from a flame render", () => {
    const ui = new Ui(document);
    ui.updateLabels({
      ...initialState(true),
      colorMode: "height",
      renderMode: "flame" as const,
    });
    ui.updateLabels({
      ...initialState(true),
      colorMode: "height",
    });
    expect(legend().classList.contains("hidden")).toBe(false);
  });

  it("shows the legend again after returning from a solid render", () => {
    const ui = new Ui(document);
    ui.updateLabels({
      ...initialState(true),
      colorMode: "height",
      renderMode: "solid" as const,
      solid: { ...initialState(true).solid, paletteId: "aurora" },
    });
    ui.updateLabels({
      ...initialState(true),
      colorMode: "height",
      solid: { ...initialState(true).solid, paletteId: "aurora" },
    });
    expect(legend().classList.contains("hidden")).toBe(false);
  });

  // Guards against the dropdown and FOUR_D_COLOR_MODES drifting apart
  // — the options must match exactly, in order.
  it("offers exactly FOUR_D_COLOR_MODES, in order", () => {
    const values = Array.from(
      document.querySelectorAll<HTMLOptionElement>("#fourDColor option"),
    ).map((o) => o.value);
    expect(values).toEqual([...FOUR_D_COLOR_MODES]);
  });
});

describe("custom palette editor", () => {
  const primaryKinds = [
    "ramp",
    "background",
    "flame",
    "solid",
    "surface",
  ] as const;
  const sharedDisclosure = "Shared custom gradient; Balloon has its own.";

  function allPrimaryPalettesCustom(): AppState {
    const base = initialState(true);
    return {
      ...base,
      colorMode: "height",
      rampPaletteId: "custom",
      background: { mode: "flame", flamePaletteId: "custom" },
      flame: { ...base.flame, paletteId: "custom" },
      solid: { ...base.solid, paletteId: "custom" },
      surface: {
        ...base.surface,
        colorSource: "palette",
        paletteId: "custom",
      },
      customPalette: {
        stops: [
          [1, 0, 0],
          [0, 1, 0],
        ],
      },
    };
  }

  it("mirrors one shared gradient with identical visible scope disclosure and ARIA associations", () => {
    const ui = new Ui(document);
    ui.updateLabels(allPrimaryPalettesCustom());

    for (const kind of primaryKinds) {
      const disclosure = document.getElementById(
        `${kind}CustomPaletteDisclosure`,
      ) as HTMLElement;
      expect(disclosure.textContent?.replace(/\s+/g, " ").trim()).toBe(
        sharedDisclosure,
      );
      for (const control of document.querySelectorAll<HTMLElement>(
        `#${kind}CustomPaletteEditor :is(select, input, button, textarea)`,
      )) {
        expect(
          control.getAttribute("aria-describedby")?.split(/\s+/),
        ).toContain(disclosure.id);
      }
    }
  });

  it.each(primaryKinds)(
    "%s mirror dispatches the one primary callback and never the Balloon callback",
    (kind) => {
      const handlers = noopHandlers();
      const ui = new Ui(document);
      ui.bind(handlers);
      ui.updateLabels(allPrimaryPalettesCustom());

      document.getElementById(`${kind}CustomPaletteReverse`)?.click();

      expect(handlers.onCustomPalette).toHaveBeenCalledTimes(1);
      expect(handlers.onBalloonCustomPalette).not.toHaveBeenCalled();
    },
  );

  it("hides the flame custom-palette row while the palette is a preset id", () => {
    const ui = new Ui(document);
    ui.updateLabels(initialState(true));
    expect(
      document
        .getElementById("flameCustomPaletteRow")
        ?.classList.contains("hidden"),
    ).toBe(true);
  });

  it("shows the flame custom-palette row once flame.paletteId is custom", () => {
    const ui = new Ui(document);
    ui.updateLabels(setFlamePaletteId(initialState(true), "custom"));
    expect(
      document
        .getElementById("flameCustomPaletteRow")
        ?.classList.contains("hidden"),
    ).toBe(false);
  });

  it("shows the surface custom-palette editor once surface.paletteId is custom", () => {
    const ui = new Ui(document);
    ui.updateLabels(setSurfacePaletteId(initialState(true), "custom"));
    expect(
      document
        .getElementById("surfaceCustomPaletteRow")
        ?.classList.contains("hidden"),
    ).toBe(false);
  });

  it("keeps the surface editor's CONTAINER gated on the orbit-trap colorSource", () => {
    // The editor row itself keys on paletteId, but it sits inside
    // #surfacePaletteRow, which updateLabels hides unless the colorSource is
    // "palette" — both gates must hold for the editor to actually show.
    const ui = new Ui(document);
    const custom = setSurfacePaletteId(initialState(true), "custom");
    ui.updateLabels(setSurfaceColorSource(custom, "palette"));
    expect(
      document
        .getElementById("surfacePaletteRow")
        ?.classList.contains("hidden"),
    ).toBe(false);
    ui.updateLabels(setSurfaceColorSource(custom, "transform"));
    expect(
      document
        .getElementById("surfacePaletteRow")
        ?.classList.contains("hidden"),
    ).toBe(true);
  });

  it("shows the solid custom-palette row keyed on solid.paletteId, independent of flame", () => {
    const ui = new Ui(document);
    ui.updateLabels(setSolidPaletteId(initialState(true), "custom"));
    expect(
      document
        .getElementById("solidCustomPaletteRow")
        ?.classList.contains("hidden"),
    ).toBe(false);
    expect(
      document
        .getElementById("flameCustomPaletteRow")
        ?.classList.contains("hidden"),
    ).toBe(true);
  });
});

describe("ramp palette editor operations", () => {
  /** A 256-entry imported linear ramp: black, a one-entry white band at
   * 100, red at 200, blue at 201. */
  function importedRamp(): RampPalette {
    return {
      kind: "ramp",
      blend: "linear",
      entries: Array.from({ length: 256 }, (_, i): RgbStop => {
        if (i === 100) return [1, 1, 1];
        if (i === 200) return [1, 0, 0];
        if (i === 201) return [0, 0, 1];
        return [0, 0, 0];
      }),
    };
  }

  function flameCustom(palette: AppState["customPalette"]): AppState {
    const base = initialState(true);
    return {
      ...base,
      flame: { ...base.flame, paletteId: "custom" },
      customPalette: palette,
    };
  }

  function mounted(palette: AppState["customPalette"]) {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.updateLabels(flameCustom(palette));
    const el = <T extends HTMLElement>(suffix: string) =>
      document.getElementById(`flameCustomPalette${suffix}`) as T;
    const sent = () =>
      vi.mocked(handlers.onCustomPalette).mock.calls.at(-1)?.[0];
    return { handlers, el, sent };
  }

  it("paints the strip with one hard-edged band per entry", () => {
    // A short ramp: jsdom's CSS parser drops a gradient of a few hundred
    // stops (Chromium takes all 256 bands; checked in the browser).
    const { el } = mounted({
      kind: "ramp",
      entries: Array.from({ length: 256 }, (_, i): RgbStop =>
        i < 128 ? [1, 0, 0] : [0, 0, 1],
      ),
    });
    expect(el("Strip").style.background).toBe(
      "linear-gradient(to right, rgb(255, 0, 0) 0%, rgb(255, 0, 0) 50%, rgb(0, 0, 255) 50%, rgb(0, 0, 255) 100%)",
    );
  });

  it("shows an imported ramp at its own entry count and blend", () => {
    const { el } = mounted(importedRamp());
    expect(el("Info").textContent).toBe("256 colors");
    expect(el<HTMLSelectElement>("Blend").value).toBe("linear");
  });

  it("keeps an imported ramp's every entry and blend through a range edit", () => {
    const { el, sent } = mounted(importedRamp());
    el<HTMLInputElement>("From").value = "10";
    el<HTMLInputElement>("To").value = "10";
    el<HTMLInputElement>("ColorA").value = "#ff0000";
    el<HTMLInputElement>("ColorA").dispatchEvent(new Event("input"));
    el("Fill").click();

    const out = sent()!;
    const source = importedRamp();
    expect(out.blend).toBe("linear");
    expect(out.entries).toHaveLength(256);
    expect(out.entries[10]).toEqual([1, 0, 0]);
    out.entries.forEach((entry, i) => {
      if (i !== 10) expect(entry).toEqual(source.entries[i]);
    });
  });

  it("names a legacy stops payload and converts it only when an edit lands", () => {
    const { el, sent, handlers } = mounted({
      stops: [
        [0, 0, 0],
        [1, 1, 1],
      ],
    });
    expect(el("Info").textContent).toBe(
      "2-stop gradient; an edit makes it a 256-color ramp",
    );
    expect(handlers.onCustomPalette).not.toHaveBeenCalled();

    el("Reverse").click();

    const out = sent()!;
    expect(out.kind).toBe("ramp");
    expect(out.entries).toHaveLength(256);
    expect(out.entries[0]).toEqual([1, 1, 1]);
    expect(out.entries[255]).toEqual([0, 0, 0]);
  });

  it("seeds a 256-entry ramp from a named palette and keeps the current blend", () => {
    const { el, sent } = mounted(importedRamp());
    const seed = el<HTMLSelectElement>("Seed");
    seed.value = "ember";
    seed.dispatchEvent(new Event("change"));

    expect(sent()).toEqual({ ...seedRamp("ember"), blend: "linear" });
    expect(seed.value).toBe("");
  });

  it("switches blend back to step by removing the flag", () => {
    const { el, sent } = mounted(importedRamp());
    const blend = el<HTMLSelectElement>("Blend");
    blend.value = "step";
    blend.dispatchEvent(new Event("change"));

    expect(sent()).not.toHaveProperty("blend");
    expect(sent()!.entries).toEqual(importedRamp().entries);
  });

  it("applies an Adjust drag to the ramp captured when it began, then resets on release", () => {
    const { el, sent } = mounted(importedRamp());
    const offset = el<HTMLInputElement>("Offset");
    offset.value = "1";
    offset.dispatchEvent(new Event("input"));
    offset.value = "2";
    offset.dispatchEvent(new Event("input"));

    // Two input events, one base: offset 2 from the original, not 1 + 2.
    expect(sent()!.entries[102]).toEqual([1, 1, 1]);

    offset.dispatchEvent(new Event("change"));
    expect(offset.value).toBe("0");
    expect(el("OffsetLabel").textContent).toBe("0");
  });

  it("loads a pasted Apophysis hex block", () => {
    const { el, sent } = mounted(importedRamp());
    el<HTMLTextAreaElement>("Paste").value = "ff0000 00ff00\n0000ff";
    el("Load").click();

    expect(sent()).toEqual({
      kind: "ramp",
      blend: "linear",
      entries: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
    });
    expect(el("PasteNote").textContent).toBe("Loaded 3 colors.");
  });

  it("refuses text that is not a palette, saying so, without an edit", () => {
    const { el, handlers } = mounted(importedRamp());
    el<HTMLTextAreaElement>("Paste").value = "not a palette";
    el("Load").click();

    expect(handlers.onCustomPalette).not.toHaveBeenCalled();
    expect(el("PasteNote").classList.contains("hidden")).toBe(false);
  });
});

describe("Ui ramp palette", () => {
  function el(id: string): HTMLElement {
    return document.getElementById(id) as HTMLElement;
  }

  // Mirrors ui-flame-solid.test.ts's palette select coverage: the options must
  // match FLAME_PALETTE_IDS exactly, in order, followed by the Custom
  // sentinel — the ramp select shares the same registry.
  it("offers exactly the registered flame palettes plus Custom, in order", () => {
    const values = Array.from(
      document.querySelectorAll<HTMLOptionElement>("#rampPalette option"),
    ).map((o) => o.value);
    expect(values).toEqual([...FLAME_PALETTE_IDS, CUSTOM_PALETTE_ID]);
  });

  // The vocabulary is shared with the other legacy-wire choices even though
  // this one resolves to the hand-tuned built-in ramps rather than another
  // color source.
  it("labels the legacy wire option 'Classic'", () => {
    const legacyOption = document.querySelector<HTMLOptionElement>(
      '#rampPalette option[value="legacy"]',
    );
    expect(legacyOption?.textContent).toBe("Classic");
  });

  it("is hidden while the color mode is transform", () => {
    const ui = new Ui(document);
    ui.updateLabels({ ...initialState(true), colorMode: "transform" });
    expect(el("rampPaletteRow").classList.contains("hidden")).toBe(true);
  });

  it("is shown while the color mode is height", () => {
    const ui = new Ui(document);
    ui.updateLabels({ ...initialState(true), colorMode: "height" });
    expect(el("rampPaletteRow").classList.contains("hidden")).toBe(false);
  });

  it("is shown while the color mode is radius", () => {
    const ui = new Ui(document);
    ui.updateLabels({ ...initialState(true), colorMode: "radius" });
    expect(el("rampPaletteRow").classList.contains("hidden")).toBe(false);
  });

  it("is hidden while the color mode is position", () => {
    const ui = new Ui(document);
    ui.updateLabels({ ...initialState(true), colorMode: "position" });
    expect(el("rampPaletteRow").classList.contains("hidden")).toBe(true);
  });

  it("is hidden while the color mode is uniform", () => {
    const ui = new Ui(document);
    ui.updateLabels({ ...initialState(true), colorMode: "uniform" });
    expect(el("rampPaletteRow").classList.contains("hidden")).toBe(true);
  });

  // Non-flat visibility keys on the active 4D ramp mode, not on
  // colorMode — the default fourDColor ("wBlueOrange") still hides here.
  it("is hidden while non-flat with a w-depth 4D color mode, even with colorMode height", () => {
    const ui = new Ui(document);
    ui.updateLabels({
      ...initialState(true),
      colorMode: "height",
      transforms: nonFlatTransforms(),
    });
    expect(el("rampPaletteRow").classList.contains("hidden")).toBe(true);
  });

  it("is shown while non-flat once fourDColor is radius, whatever colorMode says", () => {
    const ui = new Ui(document);
    ui.updateLabels({
      ...initialState(true),
      colorMode: "transform",
      transforms: nonFlatTransforms(),
      fourDColor: "radius",
    });
    // colorMode "transform" would hide the row in flat view (see the
    // "is hidden while the color mode is transform" test above) — showing
    // here proves the non-flat gate reads fourDColor instead of colorMode.
    expect(el("rampPaletteRow").classList.contains("hidden")).toBe(false);
  });

  it("is shown while non-flat once fourDColor is height", () => {
    const ui = new Ui(document);
    ui.updateLabels({
      ...initialState(true),
      transforms: nonFlatTransforms(),
      fourDColor: "height",
    });
    expect(el("rampPaletteRow").classList.contains("hidden")).toBe(false);
  });

  it("sits statically beneath the flat/4D color-select pair — no re-homing", () => {
    const ui = new Ui(document);
    // Flat: Color Mode shows, 4D Color hides; the ramp row sits after the
    // pair, inside Color.
    ui.updateLabels({ ...initialState(true), colorMode: "height" });
    expect(el("rampPaletteRow").previousElementSibling).toBe(
      el("colorDimensionalRefusal"),
    );
    expect(el("rampPaletteRow").closest("details")?.id).toBe("colorSection");
    expect(el("fourDColorRow").classList.contains("hidden")).toBe(true);

    // Non-flat: the visible select flips; the ramp row itself never moves.
    // Its dependent relationship with the select — not top-level accordion
    // exclusivity — keeps both in the Scene color section.
    ui.updateLabels({
      ...initialState(true),
      transforms: nonFlatTransforms(),
      fourDColor: "radius",
    });
    expect(el("rampPaletteRow").previousElementSibling).toBe(
      el("colorDimensionalRefusal"),
    );
    expect(el("fourDColorRow").classList.contains("hidden")).toBe(false);
    expect(el("colorModeRow").classList.contains("hidden")).toBe(false);
    expect((el("colorMode") as HTMLSelectElement).disabled).toBe(true);
  });

  it("shows the ramp custom-palette row once rampPaletteId is custom, naming the payload in state.customPalette", () => {
    const ui = new Ui(document);
    ui.updateLabels({
      ...initialState(true),
      colorMode: "height",
      rampPaletteId: "custom",
      customPalette: {
        stops: [
          [1, 0, 0],
          [0, 1, 0],
        ],
      },
    });

    expect(el("rampCustomPaletteRow").classList.contains("hidden")).toBe(false);
    expect(el("rampCustomPaletteInfo").textContent).toBe(
      "2-stop gradient; an edit makes it a 256-color ramp",
    );
  });

  describe("ramp Adjust exact amounts", () => {
    const rampState = () => ({
      ...initialState(true),
      colorMode: "height" as const,
      rampPaletteId: "custom" as const,
      customPalette: seedRamp("spectrum"),
    });

    it("applies a typed amount once to the current ramp, then returns the pair to zero", () => {
      const handlers = noopHandlers();
      const ui = new Ui(document);
      ui.bind(handlers);
      ui.updateLabels(rampState());

      const hue = el("rampCustomPaletteHueNumber") as HTMLInputElement;
      hue.value = "180";
      hue.dispatchEvent(new Event("change", { bubbles: true }));

      expect(handlers.onCustomPalette).toHaveBeenCalledOnce();
      expect(vi.mocked(handlers.onCustomPalette).mock.calls[0][0]).toEqual(
        adjustRamp(seedRamp("spectrum"), { ...NO_RAMP_ADJUST, hue: 180 }),
      );
      expect(hue.value).toBe("0");
      expect((el("rampCustomPaletteHue") as HTMLInputElement).value).toBe("0");
    });

    it("refuses an amount outside the slider's span without editing the ramp", () => {
      const handlers = noopHandlers();
      const ui = new Ui(document);
      ui.bind(handlers);
      ui.updateLabels(rampState());

      const offset = el("rampCustomPaletteOffsetNumber") as HTMLInputElement;
      offset.value = "300";
      offset.dispatchEvent(new Event("change", { bubbles: true }));

      expect(offset.getAttribute("aria-invalid")).toBe("true");
      expect(handlers.onCustomPalette).not.toHaveBeenCalled();
    });

    it("adjusts live from one base on Arrow repeats and settles to zero on keyup", () => {
      const handlers = noopHandlers();
      const ui = new Ui(document);
      ui.bind(handlers);
      ui.updateLabels(rampState());

      const saturation = el(
        "rampCustomPaletteSaturationNumber",
      ) as HTMLInputElement;
      const down = () =>
        saturation.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "ArrowDown",
            bubbles: true,
            cancelable: true,
          }),
        );
      down();
      down();

      const calls = vi.mocked(handlers.onCustomPalette).mock.calls;
      expect(calls).toHaveLength(2);
      expect(calls[1][0]).toEqual(
        adjustRamp(seedRamp("spectrum"), {
          ...NO_RAMP_ADJUST,
          saturation: -0.02,
        }),
      );

      saturation.dispatchEvent(
        new KeyboardEvent("keyup", { key: "ArrowDown", bubbles: true }),
      );
      expect(saturation.value).toBe("0.00");
    });

    it("keeps the row's shared description beside the companion's own message", () => {
      const ui = new Ui(document);
      ui.updateLabels(rampState());

      const ids = (
        el("rampCustomPaletteBrightnessNumber").getAttribute(
          "aria-describedby",
        ) ?? ""
      ).split(/\s+/);
      expect(ids).toContain("rampCustomPaletteBrightness-number-error");
      expect(ids.length).toBeGreaterThan(1);
    });
  });

  it("keeps the ramp custom-palette row hidden while rampPaletteId is a preset id", () => {
    const ui = new Ui(document);
    ui.updateLabels({
      ...initialState(true),
      colorMode: "height",
      rampPaletteId: "spectrum",
    });
    expect(el("rampCustomPaletteRow").classList.contains("hidden")).toBe(true);
  });

  it("shows the ramp custom-stop editor in the 4D view when fourDColor is radius and rampPaletteId is custom", () => {
    const ui = new Ui(document);
    ui.updateLabels({
      ...initialState(true),
      transforms: nonFlatTransforms(),
      fourDColor: "radius",
      rampPaletteId: "custom",
      customPalette: {
        stops: [
          [1, 0, 0],
          [0, 1, 0],
        ],
      },
    });

    expect(el("rampCustomPaletteRow").classList.contains("hidden")).toBe(false);
  });

  it.each(
    (["points", "flame", "solid", "surface"] as const).flatMap((renderMode) =>
      (["flat", "non-flat"] as const).flatMap((dimension) =>
        SURFACE_COLOR_SOURCES.map(
          (colorSource) => [renderMode, dimension, colorSource] as const,
        ),
      ),
    ),
  )(
    "gates the shared Surface ramp/contrast for %s, %s, source %s",
    (renderMode, dimension, colorSource) => {
      const ui = new Ui(document);
      const base = initialState(true);
      ui.updateLabels({
        ...base,
        renderMode,
        transforms:
          dimension === "non-flat" ? nonFlatTransforms() : defaultTransforms(),
        colorMode: "transform",
        fourDColor: "wBlueOrange",
        surface: { ...base.surface, colorSource },
      });

      const surfaceRamp =
        renderMode === "surface" &&
        (colorSource === "height" || colorSource === "radius");
      expect(el("rampPaletteRow").classList.contains("hidden")).toBe(
        !surfaceRamp,
      );
      expect(el("colorGammaRow").classList.contains("hidden")).toBe(
        !surfaceRamp,
      );
    },
  );

  it("does not show the flame/solid custom-palette rows just because rampPaletteId is custom", () => {
    const ui = new Ui(document);
    ui.updateLabels({
      ...initialState(true),
      colorMode: "height",
      rampPaletteId: "custom",
      customPalette: {
        stops: [
          [1, 0, 0],
          [0, 1, 0],
        ],
      },
    });

    expect(el("flameCustomPaletteRow").classList.contains("hidden")).toBe(true);
    expect(el("solidCustomPaletteRow").classList.contains("hidden")).toBe(true);
  });
});

describe("Points Scene color scope disclosure", () => {
  it("is visible and ARIA-associated with every Color editor control", () => {
    const base = initialState(true);
    const ui = new Ui(document);
    ui.updateLabels({
      ...base,
      colorMode: "height",
      rampPaletteId: "custom",
      customPalette: {
        stops: [
          [1, 0, 0],
          [0, 0, 1],
        ],
      },
    });

    const hint = document.getElementById("colorTimingHint") as HTMLElement;
    expect(hint.classList.contains("hidden")).toBe(false);
    expect(hint.textContent?.replace(/\s+/g, " ").trim()).toBe(
      "Changes apply immediately in Points.",
    );
    expect(
      document
        .querySelector("#colorSection .panel-explainer")
        ?.textContent?.replace(/\s+/g, " "),
    ).toMatch(
      /controls color the Points view.*other renderer.*own Scene color/i,
    );
    for (const control of document.querySelectorAll<HTMLElement>(
      "#colorSection input, #colorSection select, #colorSection button",
    )) {
      expect(
        control.getAttribute("aria-describedby")?.split(/\s+/),
        control.id,
      ).toContain(hint.id);
    }
  });
});

describe("position axis colors row", () => {
  function el(id: string): HTMLElement {
    return document.getElementById(id) as HTMLElement;
  }

  it("shows the row only for the position color mode", () => {
    const ui = new Ui(document);
    ui.updateLabels({ ...initialState(true), colorMode: "height" });
    expect(el("positionColorsRow").classList.contains("hidden")).toBe(true);

    ui.updateLabels({ ...initialState(true), colorMode: "position" });
    expect(el("positionColorsRow").classList.contains("hidden")).toBe(false);
  });

  it("keeps the stored row visible-disabled while the system is non-flat", () => {
    const ui = new Ui(document);
    ui.updateLabels({
      ...initialState(true),
      colorMode: "position",
      transforms: nonFlatTransforms(),
    });
    expect(el("positionColorsRow").classList.contains("hidden")).toBe(false);
    for (const id of [
      "positionAxisX",
      "positionAxisY",
      "positionAxisZ",
      "positionColorsReset",
    ]) {
      expect((el(id) as HTMLInputElement | HTMLButtonElement).disabled).toBe(
        true,
      );
    }
  });

  it("reflects the state's axis colors into the pickers", () => {
    const ui = new Ui(document);
    ui.updateLabels({
      ...initialState(true),
      colorMode: "position",
      positionAxisColors: {
        x: [1, 0.5, 0],
        y: [0, 0.5, 1],
        z: [0.2, 0.4, 0.6],
      },
    });

    expect((el("positionAxisX") as HTMLInputElement).value).toBe("#ff8000");
    expect((el("positionAxisY") as HTMLInputElement).value).toBe("#0080ff");
    expect((el("positionAxisZ") as HTMLInputElement).value).toBe("#336699");
  });

  it("reports an axis-picker edit as the full parsed triple", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.updateLabels({ ...initialState(true), colorMode: "position" });

    const y = el("positionAxisY") as HTMLInputElement;
    y.value = "#123456";
    // The listener is delegated on the row, so the event must bubble.
    y.dispatchEvent(new Event("input", { bubbles: true }));

    expect(handlers.onPositionAxisColors).toHaveBeenCalledWith({
      x: [1, 0, 0],
      y: [0x12 / 255, 0x34 / 255, 0x56 / 255],
      z: [0, 0, 1],
    });
  });

  it("reset reports the exact legacy identity", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.updateLabels({
      ...initialState(true),
      colorMode: "position",
      positionAxisColors: {
        x: [1, 0.5, 0],
        y: [0, 0.5, 1],
        z: [0.2, 0.4, 0.6],
      },
    });

    el("positionColorsReset").click();

    expect(handlers.onPositionAxisColors).toHaveBeenCalledWith(
      LEGACY_POSITION_AXIS_COLORS,
    );
  });
});

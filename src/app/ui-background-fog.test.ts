// @vitest-environment jsdom
import { Ui } from "./ui";
import { initialState } from "./state-initial";
import { setBackgroundFlamePaletteId, setBackgroundShape } from "./state-look";
import { setBackgroundMode } from "./on-screen";
import type { AppState } from "./state-model";
import { BACKGROUND_MODES } from "./background";
import { BACKGROUND_SHAPES } from "../fractal/background-shape";
import { CUSTOM_PALETTE_ID, FLAME_PALETTE_IDS } from "../fractal/palette";
import type { RampPalette } from "../fractal/palette";
import {
  usePanelMarkup,
  nonFlatTransforms,
  noopHandlers,
  scalarHandlers,
} from "./ui-panel.fixture";

usePanelMarkup();

describe("background select menu", () => {
  // Guards against the <option> list and BACKGROUND_MODES drifting apart —
  // the same discipline as ui-surface.test.ts's color source menu.
  // background.ts documents this array as the single source of truth for
  // the select's options, built-ins before the authored Custom slot, so the
  // pin is order-sensitive rather than a sorted set-equality check.
  it("offers exactly the registered background modes, in order", () => {
    const values = Array.from(
      document.querySelectorAll<HTMLOptionElement>("#background option"),
    ).map((o) => o.value);
    expect(values).toEqual([...BACKGROUND_MODES]);
  });
});

describe("background shape select menu", () => {
  // Same discipline as the background mode menu above, pinned against
  // BACKGROUND_SHAPES (fractal/background-shape.ts) rather than
  // BACKGROUND_MODES — the shape is a separate, orthogonal vocabulary.
  it("offers exactly the registered background shapes, in order", () => {
    const values = Array.from(
      document.querySelectorAll<HTMLOptionElement>("#backgroundShape option"),
    ).map((o) => o.value);
    expect(values).toEqual([...BACKGROUND_SHAPES]);
  });
});

describe("background Flame palette select menu", () => {
  it("offers exactly the registered Flame palettes plus Custom, in order", () => {
    const values = Array.from(
      document.querySelectorAll<HTMLOptionElement>(
        "#backgroundFlamePalette option",
      ),
    ).map((o) => o.value);

    expect(values).toEqual([...FLAME_PALETTE_IDS, CUSTOM_PALETTE_ID]);
  });

  it("applies the selected palette to the backdrop-owned state field", () => {
    const { handlers, current } = scalarHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    const select = document.getElementById(
      "backgroundFlamePalette",
    ) as HTMLSelectElement;

    select.value = "lagoon";
    select.dispatchEvent(new Event("change"));

    expect(current().background.flamePaletteId).toBe("lagoon");
  });
});

describe("Ui background backdrop row", () => {
  function backgroundShapeRow(): HTMLElement {
    return document.getElementById("backgroundShapeRow") as HTMLElement;
  }
  function backgroundCustomRow(): HTMLElement {
    return document.getElementById("backgroundCustomRow") as HTMLElement;
  }
  function backgroundFlamePaletteRow(): HTMLElement {
    return document.getElementById("backgroundFlamePaletteRow") as HTMLElement;
  }
  function backgroundCustomPaletteRow(): HTMLElement {
    return document.getElementById("backgroundCustomPaletteRow") as HTMLElement;
  }
  function el(id: string): HTMLInputElement {
    return document.getElementById(id) as HTMLInputElement;
  }

  function stopNames(): string[] {
    return Array.from(
      document.querySelectorAll("#backgroundStopInputs > label"),
    ).map((label) => label.querySelector("span")?.textContent ?? "");
  }

  it("names a linear custom backdrop's stops Top then Bottom", () => {
    const ui = new Ui(document);
    ui.updateLabels(setBackgroundMode(initialState(true), "custom"));
    expect(stopNames()).toEqual(["Top", "Bottom"]);
  });

  it("names a radial custom backdrop's stops Centre then Edge, centre on the bottom stop", () => {
    const ui = new Ui(document);
    ui.updateLabels(
      setBackgroundShape(
        setBackgroundMode(initialState(true), "custom"),
        "radial",
      ),
    );
    expect(stopNames()).toEqual(["Centre", "Edge"]);
    expect(
      document
        .querySelector("#backgroundStopInputs > label")
        ?.querySelector("input")?.id,
    ).toBe("backgroundBottom");
  });

  it("restores Top then Bottom when a radial backdrop returns to linear", () => {
    const ui = new Ui(document);
    const custom = setBackgroundMode(initialState(true), "custom");
    ui.updateLabels(setBackgroundShape(custom, "radial"));
    ui.updateLabels(setBackgroundShape(custom, "linear"));
    expect(stopNames()).toEqual(["Top", "Bottom"]);
  });

  it("is hidden for a default (dark) background", () => {
    const ui = new Ui(document);
    ui.updateLabels(initialState(true));
    expect(backgroundCustomRow().classList.contains("hidden")).toBe(true);
    expect(backgroundFlamePaletteRow().classList.contains("hidden")).toBe(true);
  });

  it('stays hidden once the background mode is "auto"', () => {
    const ui = new Ui(document);
    ui.updateLabels(setBackgroundMode(initialState(true), "auto"));
    expect(backgroundCustomRow().classList.contains("hidden")).toBe(true);
  });

  it('replaces the gradient-only rows with the palette control in "flame" mode', () => {
    const ui = new Ui(document);
    ui.updateLabels(setBackgroundMode(initialState(true), "flame"));

    expect(backgroundShapeRow().classList.contains("hidden")).toBe(true);
    expect(backgroundCustomRow().classList.contains("hidden")).toBe(true);
    expect(backgroundFlamePaletteRow().classList.contains("hidden")).toBe(
      false,
    );
    expect(
      (document.getElementById("backgroundFlamePalette") as HTMLSelectElement)
        .value,
    ).toBe("spectrum");
  });

  it("shows the shared gradient editor for a Custom Flame backdrop palette", () => {
    const ui = new Ui(document);
    const state = setBackgroundMode(
      setBackgroundFlamePaletteId(initialState(true), "custom"),
      "flame",
    );

    ui.updateLabels(state);

    expect(backgroundCustomPaletteRow().classList.contains("hidden")).toBe(
      false,
    );
    expect(
      document.getElementById("backgroundCustomPaletteInfo")?.textContent,
    ).toBe("256 colors");
  });

  it("reports edits from the Flame backdrop's Custom gradient editor", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    const state = setBackgroundMode(
      setBackgroundFlamePaletteId(initialState(true), "custom"),
      "flame",
    );
    ui.bind(handlers);
    ui.updateLabels(state);
    document.getElementById("backgroundCustomPaletteReverse")?.click();

    const seeded = state.customPalette as RampPalette;
    expect(handlers.onCustomPalette).toHaveBeenCalledWith({
      kind: "ramp",
      entries: [...seeded.entries].reverse(),
    });
  });

  it("keeps the Flame palette dormant and hides its editor outside Flame mode", () => {
    const ui = new Ui(document);
    const custom = setBackgroundMode(
      setBackgroundFlamePaletteId(initialState(true), "custom"),
      "haze",
    );

    ui.updateLabels(custom);

    expect(backgroundFlamePaletteRow().classList.contains("hidden")).toBe(true);
    expect(backgroundCustomPaletteRow().classList.contains("hidden")).toBe(
      true,
    );
    expect(
      (document.getElementById("backgroundFlamePalette") as HTMLSelectElement)
        .value,
    ).toBe("custom");
  });

  it("restores the dormant authored shape when leaving flame mode", () => {
    const ui = new Ui(document);
    const flame = setBackgroundShape(
      setBackgroundMode(initialState(true), "flame"),
      "radial",
    );
    ui.updateLabels(flame);

    expect(backgroundShapeRow().classList.contains("hidden")).toBe(true);
    expect(
      (document.getElementById("backgroundShape") as HTMLSelectElement).value,
    ).toBe("radial");

    ui.updateLabels(setBackgroundMode(flame, "haze"));

    expect(backgroundShapeRow().classList.contains("hidden")).toBe(false);
    expect(
      (document.getElementById("backgroundShape") as HTMLSelectElement).value,
    ).toBe("radial");
  });

  it('is shown once the background mode is "custom"', () => {
    const ui = new Ui(document);
    ui.updateLabels(setBackgroundMode(initialState(true), "custom"));
    expect(backgroundCustomRow().classList.contains("hidden")).toBe(false);
  });

  it("reflects a custom background's stops into the pickers", () => {
    const ui = new Ui(document);
    ui.updateLabels({
      ...initialState(true),
      background: {
        mode: "custom",
        custom: { top: [0.2, 0.4, 0.6], bottom: [1, 0.5, 0] },
      },
    });

    expect(el("backgroundTop").value).toBe("#336699");
    expect(el("backgroundBottom").value).toBe("#ff8000");
  });

  it("reports a picker edit as the full parsed top/bottom pair", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.updateLabels({
      ...initialState(true),
      background: {
        mode: "custom",
        custom: { top: [0, 0, 0], bottom: [1, 1, 1] },
      },
    });

    const top = el("backgroundTop");
    top.value = "#336699";
    // The listener is delegated on the row, so the event must bubble — the
    // positionColorsRow discipline, one row over.
    top.dispatchEvent(new Event("input", { bubbles: true }));

    expect(handlers.onBackgroundCustom).toHaveBeenCalledWith({
      top: [0x33 / 255, 0x66 / 255, 0x99 / 255],
      bottom: [1, 1, 1],
    });
  });
});

describe("Ui Fog/Tint consumer applicability", () => {
  const FLAME_REASON = "Fog and Tint are kept; Flame has no depth-fog pass.";
  const FOUR_D_DORMANT_REASON =
    "Fog and Tint are kept; 4D Points dim with Depth fade instead.";
  const FOUR_D_BALLOON_REASON =
    "Fog changes Balloon’s fade horizon only; Tint does not color Balloon.";
  const styleName: Record<AppState["renderStyle"], string> = {
    depthFade: "Depth Fade",
    aerial: "Aerial Haze",
    glow: "Glow + Bloom",
    dof: "Depth of Field",
    edl: "Eye-Dome Lighting",
  };

  function el(id: string): HTMLInputElement {
    return document.getElementById(id) as HTMLInputElement;
  }

  function note(): HTMLElement {
    return document.getElementById("fogNote") as HTMLElement;
  }

  function stateFor(options: {
    renderMode?: AppState["renderMode"];
    renderStyle?: AppState["renderStyle"];
    nonFlat?: boolean;
    balloon?: boolean;
  }): AppState {
    const base = initialState(true);
    return {
      ...base,
      renderMode: options.renderMode ?? "points",
      renderStyle: options.renderStyle ?? "depthFade",
      transforms: options.nonFlat ? nonFlatTransforms() : base.transforms,
      balloonEcho: options.balloon ?? false,
    };
  }

  type FogCase = {
    name: string;
    state: AppState;
    densityEnabled: boolean;
    tintEnabled: boolean;
    reason: string;
  };

  const cases: FogCase[] = [];
  for (const renderStyle of ["depthFade", "aerial"] as const) {
    for (const balloon of [false, true]) {
      cases.push({
        name: `flat Points ${styleName[renderStyle]}, Balloon ${balloon ? "on" : "off"}`,
        state: stateFor({ renderStyle, balloon }),
        densityEnabled: true,
        tintEnabled: true,
        reason: "",
      });
    }
  }
  for (const renderStyle of ["glow", "dof", "edl"] as const) {
    cases.push({
      name: `flat Points ${styleName[renderStyle]}, Balloon off`,
      state: stateFor({ renderStyle }),
      densityEnabled: false,
      tintEnabled: false,
      reason:
        `Fog and Tint are kept for other renderers; ` +
        `${styleName[renderStyle]} has no depth-fog pass.`,
    });
    cases.push({
      name: `flat Points ${styleName[renderStyle]}, Balloon on`,
      state: stateFor({ renderStyle, balloon: true }),
      densityEnabled: true,
      tintEnabled: false,
      reason:
        `Fog affects Balloon’s fade horizon; ${styleName[renderStyle]} ` +
        `has no fog pass, and Tint ignores Balloon.`,
    });
  }
  cases.push(
    {
      name: "non-flat Points, Balloon off",
      state: stateFor({ nonFlat: true }),
      densityEnabled: false,
      tintEnabled: false,
      reason: FOUR_D_DORMANT_REASON,
    },
    {
      name: "non-flat Points, Balloon on",
      state: stateFor({ nonFlat: true, balloon: true }),
      densityEnabled: true,
      tintEnabled: false,
      reason: FOUR_D_BALLOON_REASON,
    },
  );
  for (const nonFlat of [false, true]) {
    for (const balloon of [false, true]) {
      cases.push({
        name: `${nonFlat ? "non-flat" : "flat"} Flame, Balloon ${balloon ? "on" : "off"}`,
        state: stateFor({
          renderMode: "flame",
          nonFlat,
          balloon,
        }),
        densityEnabled: false,
        tintEnabled: false,
        reason: FLAME_REASON,
      });
      for (const renderMode of ["solid", "surface"] as const) {
        cases.push({
          name: `${nonFlat ? "non-flat" : "flat"} ${renderMode}, Balloon ${balloon ? "on" : "off"}`,
          state: stateFor({ renderMode, nonFlat, balloon }),
          densityEnabled: true,
          tintEnabled: true,
          reason: "",
        });
      }
    }
  }

  it.each(cases)("$name", ({ state, densityEnabled, tintEnabled, reason }) => {
    const ui = new Ui(document);
    ui.updateLabels(state);

    expect(
      document.getElementById("fogControls")?.classList.contains("hidden"),
    ).toBe(false);
    expect(el("fogSlider").disabled).toBe(!densityEnabled);
    expect(el("fogTintColor").disabled).toBe(!tintEnabled);
    expect(el("fogTintStrength").disabled).toBe(!tintEnabled);
    expect(note().textContent).toBe(reason);
    expect(note().classList.contains("hidden")).toBe(reason === "");
  });

  it.each(
    (["flat", "nonFlat"] as const).flatMap((dimension) =>
      ([null, "ifs", "escape", "bulb"] as const).map(
        (kind) => [dimension, kind] as const,
      ),
    ),
  )(
    "keeps Surface fog live for %s × %s even when Balloon is off or refused",
    (dimension, kind) => {
      const ui = new Ui(document);
      ui.setSurfaceSessionKind(kind);
      ui.updateLabels(
        stateFor({
          renderMode: "surface",
          nonFlat: dimension === "nonFlat",
          balloon: true,
        }),
      );

      expect(el("fogSlider").disabled).toBe(false);
      expect(el("fogTintColor").disabled).toBe(false);
      expect(el("fogTintStrength").disabled).toBe(false);
      expect(note().classList.contains("hidden")).toBe(true);
    },
  );

  it("keeps Solid fog live when the centre-density probe refuses Balloon", () => {
    const ui = new Ui(document);
    ui.setSolidBalloonAvailable(false);
    ui.updateLabels(stateFor({ renderMode: "solid", balloon: true }));

    expect(el("fogSlider").disabled).toBe(false);
    expect(el("fogTintColor").disabled).toBe(false);
    expect(el("fogTintStrength").disabled).toBe(false);
    expect(note().classList.contains("hidden")).toBe(true);
  });

  it("retains dormant authored values and restores editing when a consumer returns", () => {
    const ui = new Ui(document);
    const authored = {
      ...stateFor({ renderMode: "flame" }),
      fogDensity: 0.35,
      fogTint: "#336699",
      fogTintStrength: 0.65,
    };

    ui.updateLabels(authored);
    expect(el("fogSlider").disabled).toBe(true);
    expect(el("fogSlider").value).toBe("0.35");
    expect(el("fogTintColor").value).toBe("#336699");
    expect(el("fogTintStrength").value).toBe("0.65");

    ui.updateLabels({ ...authored, renderMode: "solid" });
    expect(el("fogSlider").disabled).toBe(false);
    expect(el("fogTintColor").disabled).toBe(false);
    expect(el("fogTintStrength").disabled).toBe(false);
    expect(el("fogSlider").value).toBe("0.35");
    expect(el("fogTintColor").value).toBe("#336699");
    expect(el("fogTintStrength").value).toBe("0.65");
    expect(note().textContent).toBe("");
    expect(note().classList.contains("hidden")).toBe(true);
  });

  it("associates every Fog/Tint input with a polite live scope note", () => {
    new Ui(document);
    for (const id of ["fogSlider", "fogTintColor", "fogTintStrength"]) {
      expect(el(id).getAttribute("aria-describedby")?.split(/\s+/)).toContain(
        "fogNote",
      );
    }
    expect(note().getAttribute("role")).toBe("status");
    expect(note().getAttribute("aria-live")).toBe("polite");
  });
});

describe("Ui fog tint row", () => {
  function el(id: string): HTMLInputElement {
    return document.getElementById(id) as HTMLInputElement;
  }

  it("defaults the color picker to white", () => {
    const ui = new Ui(document);
    ui.updateLabels(initialState(true));
    expect(el("fogTintColor").value).toBe("#ffffff");
  });

  it("reflects a non-default fogTint into the picker (gallery loads/undo move the swatch)", () => {
    const ui = new Ui(document);
    ui.updateLabels({ ...initialState(true), fogTint: "#336699" });
    expect(el("fogTintColor").value).toBe("#336699");
  });

  it("reports a picker edit as the raw hex value", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.updateLabels(initialState(true));

    const input = el("fogTintColor");
    input.value = "#336699";
    input.dispatchEvent(new Event("input", { bubbles: true }));

    expect(handlers.onFogTint).toHaveBeenCalledWith("#336699");
  });

  it("never hides the row (unlike the gated backdrop custom row)", () => {
    const ui = new Ui(document);
    ui.updateLabels(initialState(true));
    expect(
      document.getElementById("fogTintRow")?.classList.contains("hidden"),
    ).toBe(false);
  });

  // The wrapping <label>s carry no text (the row's "Tint 0%" title is a
  // sibling span outside both), so without these the inputs are unnamed
  // color/slider controls to a screen reader.
  it("names both inputs for assistive tech (their labels carry no text)", () => {
    new Ui(document);
    expect(el("fogTintColor").getAttribute("aria-label")).toBe(
      "Fog tint color",
    );
    expect(el("fogTintStrength").getAttribute("aria-label")).toBe(
      "Fog tint strength",
    );
  });
});

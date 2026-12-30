// @vitest-environment jsdom
import { Ui } from "./ui";
import { BALLOON_PALETTE_IDS } from "./state-model";
import { initialState } from "./state-initial";
import { setBalloonCustomPalette, setBalloonPaletteId } from "./state-look";
import type { AppState } from "./state-model";
import { SCALAR_CONTROLS } from "./control-spec";
import type { RangeControlSpec } from "./control-spec-core";
import {
  PENTAGRID_COLOR_RULES,
  PENTAGRID_PALETTES,
} from "../fractal/pentagrid-floor";
import indexHtml from "./index.html?raw";
import {
  usePanelMarkup,
  nonFlatTransforms,
  noopHandlers,
  scalarHandlers,
} from "./ui-panel.fixture";

usePanelMarkup();

describe("Ui shared Balloon presentation", () => {
  const checkbox = (): HTMLInputElement =>
    document.getElementById("balloonEchoCheckbox") as HTMLInputElement;
  const rowHidden = (id: string): boolean =>
    (document.getElementById(id) as HTMLElement).classList.contains("hidden");

  it("renders exactly one canonical editor and no mode mirrors", () => {
    new Ui(document);
    expect(document.querySelectorAll("#balloonSection")).toHaveLength(1);
    expect(document.querySelectorAll("#balloonEchoCheckbox")).toHaveLength(1);
    expect(document.querySelectorAll("#balloonPalette")).toHaveLength(1);
    expect(
      document.querySelectorAll("#balloonCustomPaletteEditor"),
    ).toHaveLength(1);
    for (const id of [
      "flameBalloonCheckbox",
      "solidBalloonCheckbox",
      "surfaceBalloonCheckbox",
    ]) {
      expect(document.getElementById(id)).toBeNull();
    }
  });

  it.each(["points", "flame", "solid", "surface"] as const)(
    "keeps the same editor available in %s across both dimensions",
    (renderMode) => {
      const ui = new Ui(document);
      if (renderMode === "surface") ui.setSurfaceSessionKind("ifs");
      for (const transforms of [
        initialState(true).transforms,
        nonFlatTransforms(),
      ]) {
        ui.updateLabels({
          ...initialState(true),
          renderMode,
          transforms,
          balloonEcho: true,
        });
        expect(rowHidden("balloonSection")).toBe(false);
        expect(rowHidden("balloonRadiusRow")).toBe(false);
        expect(rowHidden("balloonTintRow")).toBe(false);
      }
    },
  );

  it("keeps palette pre-authorable while off and hides size/tint", () => {
    const ui = new Ui(document);
    ui.updateLabels({ ...initialState(true), balloonEcho: false });
    expect(
      (document.getElementById("balloonPalette") as HTMLSelectElement).disabled,
    ).toBe(false);
    expect(rowHidden("balloonPaletteRow")).toBe(false);
    expect(rowHidden("balloonRadiusRow")).toBe(true);
    expect(rowHidden("balloonTintRow")).toBe(true);
  });

  it("binds exactly one Inflate event path", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    (
      document.getElementById("balloonInflateButton") as HTMLButtonElement
    ).click();
    expect(handlers.onBalloonInflate).toHaveBeenCalledTimes(1);
  });

  it("preserves authored state through Solid refusal and recovery", () => {
    const ui = new Ui(document);
    ui.updateLabels({
      ...initialState(true),
      renderMode: "solid",
      balloonEcho: true,
    });
    ui.setSolidBalloonAvailable(false);
    expect(checkbox().checked).toBe(true);
    expect(checkbox().disabled).toBe(true);
    expect(rowHidden("balloonRadiusRow")).toBe(true);
    expect(document.getElementById("balloonNote")?.textContent).toContain(
      "enclosing-ball centre",
    );
    ui.setSolidBalloonAvailable(true);
    expect(checkbox().checked).toBe(true);
    expect(checkbox().disabled).toBe(false);
    expect(rowHidden("balloonRadiusRow")).toBe(false);
  });

  it.each(["escape", "bulb"] as const)(
    "disables authored controls for Surface %s and recovers for IFS",
    (kind) => {
      const ui = new Ui(document);
      ui.setSurfaceSessionKind(kind);
      ui.updateLabels({
        ...setBalloonPaletteId(initialState(true), "custom"),
        renderMode: "surface",
        balloonEcho: true,
      });
      expect(checkbox().checked).toBe(true);
      expect(checkbox().disabled).toBe(true);
      expect(
        (document.getElementById("balloonPalette") as HTMLSelectElement)
          .disabled,
      ).toBe(true);
      expect(rowHidden("balloonPaletteRow")).toBe(false);
      expect(rowHidden("balloonCustomPaletteRow")).toBe(false);
      for (const id of [
        "balloonPalette",
        "balloonCustomPaletteReverse",
        "balloonCustomPaletteHue",
        "balloonCustomPaletteSeed",
      ]) {
        const control = document.getElementById(id) as HTMLInputElement;
        expect(control.disabled).toBe(true);
        expect(control.getAttribute("aria-describedby")).toContain(
          "balloonNote",
        );
      }
      expect(rowHidden("balloonRadiusRow")).toBe(true);
      expect(checkbox().getAttribute("aria-describedby")).toContain(
        "balloonNote",
      );
      ui.setSurfaceSessionKind("ifs");
      expect(checkbox().disabled).toBe(false);
      expect(rowHidden("balloonRadiusRow")).toBe(false);
    },
  );
});

describe("Ui balloon palette", () => {
  const selectIds = ["balloonPalette"] as const;

  it.each(selectIds)(
    "%s offers exactly the shared balloon vocabulary in order",
    (id) => {
      const values = Array.from(
        document.querySelectorAll<HTMLOptionElement>(`#${id} option`),
      ).map((option) => option.value);
      expect(values).toEqual(BALLOON_PALETTE_IDS);
      expect(values).not.toContain("legacy");
    },
  );

  it("reflects one state selection into the canonical select", () => {
    const ui = new Ui(document);
    ui.updateLabels(setBalloonPaletteId(initialState(true), "aurora"));

    for (const id of selectIds) {
      expect((document.getElementById(id) as HTMLSelectElement).value).toBe(
        "aurora",
      );
    }
  });

  it.each(selectIds)("%s edits the same shared state field", (id) => {
    const { handlers, current } = scalarHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    const select = document.getElementById(id) as HTMLSelectElement;

    select.value = "lagoon";
    select.dispatchEvent(new Event("change"));

    expect(current().balloonPaletteId).toBe("lagoon");
  });

  it("keeps the palette row visible while Balloon is off", () => {
    const ui = new Ui(document);
    ui.setSurfaceSessionKind("ifs");
    ui.updateLabels({ ...initialState(true), balloonEcho: false });

    expect(
      document
        .getElementById("balloonPaletteRow")
        ?.classList.contains("hidden"),
    ).toBe(false);
  });

  it.each(["escape", "bulb"] as const)(
    "keeps but disables the authored palette for a refused Surface %s session",
    (kind) => {
      const ui = new Ui(document);
      ui.setSurfaceSessionKind(kind);
      ui.updateLabels({
        ...setBalloonPaletteId(initialState(true), "custom"),
        renderMode: "surface" as const,
        balloonEcho: false,
      });

      expect(
        document
          .getElementById("balloonPaletteRow")
          ?.classList.contains("hidden"),
      ).toBe(false);
      expect(
        (document.getElementById("balloonPalette") as HTMLSelectElement)
          .disabled,
      ).toBe(true);
    },
  );
});

describe("balloon custom palette editors", () => {
  function authoredBalloonState(): AppState {
    return setBalloonCustomPalette(
      setBalloonPaletteId(initialState(true), "custom"),
      {
        kind: "ramp",
        entries: [
          [1, 0, 0],
          [0, 0, 1],
        ],
      },
    );
  }

  it("shows one editor while Custom is selected, even with Balloon off", () => {
    const ui = new Ui(document);
    const state = authoredBalloonState();
    expect(state.balloonEcho).toBe(false);
    ui.updateLabels(state);

    expect(
      document
        .getElementById("balloonCustomPaletteRow")
        ?.classList.contains("hidden"),
    ).toBe(false);
    expect(
      document.getElementById("balloonCustomPaletteInfo")?.textContent,
    ).toBe("2 colors");
  });

  it("discloses Balloon-only scope and associates every editor control", () => {
    const ui = new Ui(document);
    ui.updateLabels(authoredBalloonState());
    const disclosure = document.getElementById(
      "balloonCustomPaletteDisclosure",
    ) as HTMLElement;

    expect(disclosure.textContent?.replace(/\s+/g, " ").trim()).toBe(
      "Balloon has its own custom gradient.",
    );
    const controls = document.querySelectorAll<HTMLElement>(
      "#balloonCustomPaletteEditor :is(select, input, button, textarea)",
    );
    expect(controls.length).toBeGreaterThan(0);
    for (const control of controls) {
      expect(control.getAttribute("aria-describedby")?.split(/\s+/)).toContain(
        disclosure.id,
      );
    }
  });

  it("dispatches only onBalloonCustomPalette", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.updateLabels(authoredBalloonState());

    document.getElementById("balloonCustomPaletteReverse")?.click();

    expect(handlers.onBalloonCustomPalette).toHaveBeenCalledWith({
      kind: "ramp",
      entries: [
        [0, 0, 1],
        [1, 0, 0],
      ],
    });
    expect(handlers.onCustomPalette).not.toHaveBeenCalled();
  });

  it("hides the editor when a built-in is selected", () => {
    const ui = new Ui(document);
    ui.updateLabels(setBalloonPaletteId(authoredBalloonState(), "ember"));

    expect(
      document
        .getElementById("balloonCustomPaletteRow")
        ?.classList.contains("hidden"),
    ).toBe(true);
  });
});

describe("Ui balloon tint", () => {
  function balloonTintRow(): HTMLElement {
    return document.getElementById("balloonTintRow") as HTMLElement;
  }
  function el(id: string): HTMLInputElement {
    return document.getElementById(id) as HTMLInputElement;
  }

  it("hides the dependent tint row while Balloon is off", () => {
    const ui = new Ui(document);
    ui.updateLabels({ ...initialState(true), balloonEcho: false });
    expect(balloonTintRow().classList.contains("hidden")).toBe(true);
  });

  it("shows the dependent tint row while Balloon is on", () => {
    const ui = new Ui(document);
    ui.updateLabels({ ...initialState(true), balloonEcho: true });
    expect(balloonTintRow().classList.contains("hidden")).toBe(false);
  });

  it("hides the Surface tint row while the balloon is off", () => {
    const ui = new Ui(document);
    ui.updateLabels({
      ...initialState(true),
      renderMode: "surface" as const,
      balloonEcho: false,
    });
    expect(balloonTintRow().classList.contains("hidden")).toBe(true);
  });

  it("shows the Surface tint row while the balloon is on", () => {
    const ui = new Ui(document);
    ui.updateLabels({
      ...initialState(true),
      renderMode: "surface" as const,
      balloonEcho: true,
    });
    expect(balloonTintRow().classList.contains("hidden")).toBe(false);
  });

  it("hides the Surface tint row for an escape surface session even with the balloon on", () => {
    // The balloon is permanently inert for the escape solid, and the tint
    // row rides the same Surface-refusal gate as the radius row.
    const ui = new Ui(document);
    ui.setSurfaceSessionKind("escape");
    ui.updateLabels({
      ...initialState(true),
      renderMode: "surface" as const,
      balloonEcho: true,
    });
    expect(balloonTintRow().classList.contains("hidden")).toBe(true);
  });

  it("hides the Surface tint row for a Mandelbulb surface session even with the balloon on", () => {
    const ui = new Ui(document);
    ui.setSurfaceSessionKind("bulb");
    ui.updateLabels({
      ...initialState(true),
      renderMode: "surface" as const,
      balloonEcho: true,
    });
    expect(balloonTintRow().classList.contains("hidden")).toBe(true);
  });

  it("reports a Points picker edit as the raw hex value", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.updateLabels(initialState(true));

    const input = el("balloonTintColor");
    input.value = "#336699";
    input.dispatchEvent(new Event("input", { bubbles: true }));

    expect(handlers.onBalloonTint).toHaveBeenCalledWith("#336699");
  });

  it("reports the shared picker in Surface through the same handler", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.updateLabels({ ...initialState(true), renderMode: "surface" });

    const input = el("balloonTintColor");
    input.value = "#996633";
    input.dispatchEvent(new Event("input", { bubbles: true }));

    expect(handlers.onBalloonTint).toHaveBeenCalledWith("#996633");
  });

  it("reports the shared picker in Flame through the same handler", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.updateLabels({ ...initialState(true), renderMode: "flame" });

    const input = el("balloonTintColor");
    input.value = "#663399";
    input.dispatchEvent(new Event("input", { bubbles: true }));

    expect(handlers.onBalloonTint).toHaveBeenCalledWith("#663399");
  });

  it("reports the shared picker in Solid through the same handler", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.updateLabels({ ...initialState(true), renderMode: "solid" });

    const input = el("balloonTintColor");
    input.value = "#339966";
    input.dispatchEvent(new Event("input", { bubbles: true }));

    expect(handlers.onBalloonTint).toHaveBeenCalledWith("#339966");
  });

  it("reflects a non-default balloonTint into the shared picker", () => {
    const ui = new Ui(document);
    ui.updateLabels({ ...initialState(true), balloonTint: "#336699" });
    expect(el("balloonTintColor").value).toBe("#336699");
  });

  it("names the color input for assistive tech", () => {
    new Ui(document);
    expect(el("balloonTintColor").getAttribute("aria-label")).toBe(
      "Balloon echo tint color",
    );
  });
});

describe("Ui floor section (Surface Balloon)", () => {
  function floorEnabledRow(): HTMLElement {
    return document.getElementById("floorEnabledRow") as HTMLElement;
  }
  function floorEnabledCheckbox(): HTMLInputElement {
    return document.getElementById("floorEnabledCheckbox") as HTMLInputElement;
  }
  function floorEnabledNote(): HTMLElement {
    return document.getElementById("floorEnabledNote") as HTMLElement;
  }
  function floorDependentRows(): HTMLElement[] {
    return [
      document.getElementById("floorPatternRow") as HTMLElement,
      document.getElementById("floorTileScaleRow") as HTMLElement,
      document.getElementById("floorEmissionRow") as HTMLElement,
    ];
  }

  const FLOOR_BALLOON_REASON =
    "Floor unavailable while Balloon encloses this Surface. Its saved setting is preserved; turn Balloon off to edit or show it.";

  it.each(
    (["flat", "nonFlat"] as const).flatMap((dimension) =>
      ([null, "ifs", "escape", "bulb"] as const).map(
        (kind) => [dimension, kind] as const,
      ),
    ),
  )(
    "composes %s × %s Balloon applicability before gating Floor",
    (dimension, kind) => {
      const ui = new Ui(document);
      ui.setSurfaceSessionKind(kind);
      ui.updateLabels({
        ...initialState(true),
        renderMode: "surface",
        transforms:
          dimension === "nonFlat"
            ? nonFlatTransforms()
            : initialState(true).transforms,
        balloonEcho: true,
        groundPlane: true,
      });

      const blocked = kind === null || kind === "ifs";
      expect(floorEnabledRow().classList.contains("hidden")).toBe(false);
      expect(floorEnabledCheckbox().checked).toBe(true);
      expect(floorEnabledCheckbox().disabled).toBe(blocked);
      expect(floorEnabledNote().textContent).toBe(
        blocked ? FLOOR_BALLOON_REASON : "",
      );
      expect(floorEnabledNote().classList.contains("hidden")).toBe(!blocked);
      for (const row of floorDependentRows()) {
        expect(row.classList.contains("hidden")).toBe(blocked);
      }
    },
  );

  it.each([
    [false, false, false, true],
    [false, true, false, false],
    [true, false, true, true],
    [true, true, true, true],
  ] as const)(
    "keeps Balloon=%s and Floor=%s independent (disabled=%s, settings hidden=%s)",
    (balloonEcho, groundPlane, disabled, settingsHidden) => {
      const ui = new Ui(document);
      ui.setSurfaceSessionKind("ifs");
      ui.updateLabels({
        ...initialState(true),
        renderMode: "surface",
        balloonEcho,
        groundPlane,
      });

      expect(floorEnabledCheckbox().checked).toBe(groundPlane);
      expect(floorEnabledCheckbox().disabled).toBe(disabled);
      for (const row of floorDependentRows()) {
        expect(row.classList.contains("hidden")).toBe(settingsHidden);
      }
    },
  );

  it("preserves Floor through applicability and Balloon recovery", () => {
    const ui = new Ui(document);
    const bothOn = {
      ...initialState(true),
      renderMode: "surface" as const,
      balloonEcho: true,
      groundPlane: true,
    };
    ui.setSurfaceSessionKind("ifs");
    ui.updateLabels(bothOn);
    expect(floorEnabledCheckbox().checked).toBe(true);
    expect(floorEnabledCheckbox().disabled).toBe(true);

    ui.setSurfaceSessionKind("escape");
    expect(floorEnabledCheckbox().checked).toBe(true);
    expect(floorEnabledCheckbox().disabled).toBe(false);
    expect(
      floorDependentRows().every((row) => !row.classList.contains("hidden")),
    ).toBe(true);

    ui.setSurfaceSessionKind("ifs");
    expect(floorEnabledCheckbox().checked).toBe(true);
    expect(floorEnabledCheckbox().disabled).toBe(true);

    ui.updateLabels({ ...bothOn, balloonEcho: false });
    expect(floorEnabledCheckbox().checked).toBe(true);
    expect(floorEnabledCheckbox().disabled).toBe(false);
    expect(floorEnabledNote().textContent).toBe("");
  });

  it("keeps Floor usable in Solid despite a Balloon and a stale eligible kind", () => {
    const ui = new Ui(document);
    ui.setSurfaceSessionKind("ifs");
    ui.updateLabels({
      ...initialState(true),
      renderMode: "solid",
      balloonEcho: true,
      solid: { ...initialState(true).solid, floorEnabled: true },
    });
    expect(floorEnabledCheckbox().disabled).toBe(false);
    expect(floorEnabledCheckbox().checked).toBe(true);
  });

  it("exposes the adjacent refusal reason accessibly", () => {
    const ui = new Ui(document);
    ui.setSurfaceSessionKind("ifs");
    ui.updateLabels({
      ...initialState(true),
      renderMode: "surface",
      balloonEcho: true,
    });
    expect(floorEnabledCheckbox().getAttribute("aria-describedby")).toBe(
      "floorEnabledNote",
    );
    expect(floorEnabledNote().getAttribute("role")).toBe("status");
    expect(floorEnabledNote().getAttribute("aria-live")).toBe("polite");
  });
});

describe("Ui floor section (one floor, three views)", () => {
  const byId = (id: string): HTMLElement =>
    document.getElementById(id) as HTMLElement;
  const isHidden = (id: string): boolean =>
    byId(id).classList.contains("hidden");
  const inputOf = (id: string): HTMLInputElement =>
    byId(id) as HTMLInputElement;

  it.each([
    ["points", true],
    ["flame", true],
    ["solid", false],
    ["surface", false],
    ["glass", false],
  ] as const)("in %s, hides the section: %s", (renderMode, hidden) => {
    const ui = new Ui(document);
    ui.updateLabels({ ...initialState(true), renderMode });
    expect(isHidden("floorSection")).toBe(hidden);
  });

  it("lists Floor after each view's own sections, just before Quality", () => {
    const sections = Array.from(
      document.querySelectorAll<HTMLDetailsElement>("details.panel-section"),
    ).map((section) => section.id);
    const floor = sections.indexOf("floorSection");
    expect(sections[floor + 1]).toBe("rendererQualitySection");
    for (const id of [
      "solidLightingSection",
      "surfaceDepthSection",
      "glassSection",
    ]) {
      expect(sections.indexOf(id)).toBeLessThan(floor);
    }
  });

  it("shows the floor each view draws", () => {
    const ui = new Ui(document);
    const base = initialState(true);
    const saved = {
      ...base,
      solid: { ...base.solid, floorEnabled: true, floorTileScale: 1.5 },
      surface: { ...base.surface, floorTileScale: 0.4 },
    };
    ui.updateLabels({ ...saved, renderMode: "solid" });
    expect(inputOf("floorEnabledCheckbox").checked).toBe(true);
    expect(byId("floorTileScaleLabel").textContent).toBe("1.50×");
    ui.updateLabels({ ...saved, renderMode: "glass" });
    expect(inputOf("floorEnabledCheckbox").checked).toBe(false);
    expect(byId("floorTileScaleLabel").textContent).toBe("0.40×");
  });

  it("says when a saved scene's Solid floor differs, and only then", () => {
    const ui = new Ui(document);
    const base = { ...initialState(true), renderMode: "solid" as const };
    ui.updateLabels(base);
    expect(isHidden("floorDifferNote")).toBe(true);
    ui.updateLabels({
      ...base,
      solid: { ...base.solid, floorEnabled: true },
    });
    expect(isHidden("floorDifferNote")).toBe(false);
  });

  it("joins a saved scene's floors when a control moves", () => {
    const base = initialState(true);
    const { handlers, current } = scalarHandlers({
      ...base,
      renderMode: "solid",
      solid: { ...base.solid, floorEnabled: true, floorPattern: "checker" },
    });
    new Ui(document).bind(handlers);

    inputOf("floorEmissionSlider").value = "1.5";
    byId("floorEmissionSlider").dispatchEvent(new Event("input"));

    expect(current().groundPlane).toBe(true);
    expect(current().surface.floorPattern).toBe("checker");
    expect(current().surface.floorEmission).toBe(1.5);
  });

  it.each([
    ["solid", "Balloon temporarily hides the floor without clearing settings."],
    ["surface", "Turning the floor on or off restarts Surface."],
    ["glass", "Floor changes redraw the glass."],
  ] as const)("states %s's edit timing", (renderMode, hint) => {
    const ui = new Ui(document);
    ui.setSurfaceSessionKind(renderMode === "surface" ? "ifs" : null);
    ui.updateLabels({
      ...initialState(true),
      renderMode,
      glass: { surroundings: "scene" },
    });
    expect(byId("floorViewHint").textContent).toBe(hint);
    expect(isHidden("floorViewHint")).toBe(false);
  });

  it("sets the floor aside beside the reason under Glass's studio surroundings", () => {
    const ui = new Ui(document);
    ui.updateLabels({
      ...initialState(true),
      renderMode: "glass",
      groundPlane: true,
    });
    expect(isHidden("floorStudioNote")).toBe(false);
    expect(isHidden("floorViewHint")).toBe(true);
    for (const id of [
      "floorEnabledCheckbox",
      "floorPatternSelect",
      "floorTileScaleSlider",
      "floorEmissionSlider",
      "floorPaletteTieCheckbox",
    ]) {
      expect((byId(id) as HTMLInputElement).disabled).toBe(true);
    }
    // The dormant floor still shows what This scene's own would draw.
    expect(isHidden("floorPatternRow")).toBe(false);
  });

  it("enables the floor again with This scene's own surroundings", () => {
    const ui = new Ui(document);
    const studio = {
      ...initialState(true),
      renderMode: "glass" as const,
      groundPlane: true,
    };
    ui.updateLabels(studio);
    ui.updateLabels({ ...studio, glass: { surroundings: "scene" } });
    expect(isHidden("floorStudioNote")).toBe(true);
    expect(inputOf("floorEnabledCheckbox").disabled).toBe(false);
    expect(inputOf("floorTileScaleSlider").disabled).toBe(false);
  });
});

describe("Ui pentagrid floor details", () => {
  const byId = (id: string): HTMLElement =>
    document.getElementById(id) as HTMLElement;
  const inputOf = (id: string): HTMLInputElement =>
    byId(id) as HTMLInputElement;
  const selectOf = (id: string): HTMLSelectElement =>
    byId(id) as HTMLSelectElement;

  const PENTAGRID_TAILS = [
    "Shift0",
    "Shift1",
    "Shift2",
    "Shift3",
    "Shift4",
    "Rotation",
    "Rule",
    "Palette",
    "Grout",
  ] as const;
  const rows = (): string[] =>
    PENTAGRID_TAILS.map((tail) => `floorPentagrid${tail}Row`);

  const hidden = (ids: string[]): boolean[] =>
    ids.map((id) => byId(id).classList.contains("hidden"));

  it("reveals the pentagrid details in Solid only while the floor is on and the pattern is pentagrid", () => {
    const ui = new Ui(document);
    const base = { ...initialState(true), renderMode: "solid" as const };

    // Floor off (the default): every detail row collapsed.
    ui.updateLabels(base);
    expect(hidden(rows())).toEqual(rows().map(() => true));

    // Floor on, pattern pentagrid: all nine revealed together.
    ui.updateLabels({
      ...base,
      solid: { ...base.solid, floorEnabled: true, floorPattern: "pentagrid" },
    });
    expect(hidden(rows())).toEqual(rows().map(() => false));

    // Floor on, another pattern: collapsed again — the details belong to
    // the pattern, not to the floor toggle.
    ui.updateLabels({
      ...base,
      solid: { ...base.solid, floorEnabled: true, floorPattern: "checker" },
    });
    expect(hidden(rows())).toEqual(rows().map(() => true));
  });

  it("reveals the pentagrid details in Surface under the same conditions", () => {
    const ui = new Ui(document);
    ui.setSurfaceSessionKind("ifs");
    const base = {
      ...initialState(true),
      renderMode: "surface" as const,
      groundPlane: true,
    };

    // Plane on, pattern still its default: collapsed.
    ui.updateLabels(base);
    expect(hidden(rows())).toEqual(rows().map(() => true));

    // Pattern pentagrid: revealed.
    ui.updateLabels({
      ...base,
      surface: { ...base.surface, floorPattern: "pentagrid" },
    });
    expect(hidden(rows())).toEqual(rows().map(() => false));

    // An applicable, enabled Balloon owns the enclosure — every dependent
    // row collapses with it, pentagrid details included.
    ui.updateLabels({ ...base, balloonEcho: true });
    expect(hidden(rows())).toEqual(rows().map(() => true));
  });

  it("displays the resolved block while the pattern is pentagrid", () => {
    const ui = new Ui(document);
    ui.updateLabels({
      ...initialState(true),
      renderMode: "solid",
      solid: {
        ...initialState(true).solid,
        floorEnabled: true,
        floorPattern: "pentagrid",
        floorPentagrid: {
          shifts: [0.1, 0.2, 0.3, 0.4, 0.5],
          rotationDeg: 30,
          grout: 2.5,
        },
      },
    });

    // Authored fields read their values; absent fields read the resolver's
    // defaults, so the sliders always display the effective pattern.
    expect(inputOf("floorPentagridShift0Slider").value).toBe("0.1");
    expect(inputOf("floorPentagridShift4Slider").value).toBe("0.5");
    expect(inputOf("floorPentagridRotationSlider").value).toBe("30");
    expect(byId("floorPentagridRotationLabel").textContent).toBe("30°");
    expect(inputOf("floorPentagridGroutSlider").value).toBe("2.5");
    expect(byId("floorPentagridGroutLabel").textContent).toBe("2.50");
    expect(selectOf("floorPentagridRuleSelect").value).toBe("grey");
    expect(selectOf("floorPentagridPaletteSelect").value).toBe("sunset");
  });

  it("authors a sparse shifts tuple from one phason slider", () => {
    const { handlers, current } = scalarHandlers();
    new Ui(document).bind(handlers);

    inputOf("floorPentagridShift2Slider").value = "0.5";
    byId("floorPentagridShift2Slider").dispatchEvent(new Event("input"));

    // Untouched slots ride their resolved defaults; no other field appears.
    expect(current().surface.floorPentagrid).toEqual({
      shifts: [0.13, 0.62, 0.5, 0.81, 0.47],
    });
  });

  it("keeps authored siblings when another phason returns to its default", () => {
    const { handlers, current } = scalarHandlers();
    new Ui(document).bind(handlers);

    inputOf("floorPentagridShift0Slider").value = "0.5";
    byId("floorPentagridShift0Slider").dispatchEvent(new Event("input"));
    inputOf("floorPentagridShift2Slider").value = "0.35";
    byId("floorPentagridShift2Slider").dispatchEvent(new Event("input"));

    expect(current().surface.floorPentagrid).toEqual({
      shifts: [0.5, 0.62, 0.35, 0.81, 0.47],
    });
  });

  it("drops the shifts tuple once every phason sits at its default", () => {
    const { handlers, current } = scalarHandlers();
    new Ui(document).bind(handlers);

    inputOf("floorPentagridShift0Slider").value = "0.5";
    byId("floorPentagridShift0Slider").dispatchEvent(new Event("input"));
    expect(current().surface.floorPentagrid).toBeDefined();

    inputOf("floorPentagridShift0Slider").value = "0.13";
    byId("floorPentagridShift0Slider").dispatchEvent(new Event("input"));
    expect(current().surface.floorPentagrid).toBeUndefined();
  });

  it.each([
    ["floorPentagridRotationSlider", "30", { rotationDeg: 30 }],
    ["floorPentagridGroutSlider", "2.5", { grout: 2.5 }],
  ] as const)("authors %s's field sparsely", (id, raw, expected) => {
    const { handlers, current } = scalarHandlers();
    new Ui(document).bind(handlers);

    inputOf(id).value = raw;
    byId(id).dispatchEvent(new Event("input"));
    expect(current().surface.floorPentagrid).toEqual(expected);

    // Back at the default the field drops, the block going with it.
    const dflt = id === "floorPentagridRotationSlider" ? "0" : "1";
    inputOf(id).value = dflt;
    byId(id).dispatchEvent(new Event("input"));
    expect(current().surface.floorPentagrid).toBeUndefined();
  });

  it.each([
    ["floorPentagridRuleSelect", "pair", { colorRule: "pair" }, "grey"],
    ["floorPentagridPaletteSelect", "marine", { palette: "marine" }, "sunset"],
  ] as const)("authors and clears %s", (id, raw, expected, dflt) => {
    const { handlers, current } = scalarHandlers();
    new Ui(document).bind(handlers);

    selectOf(id).value = raw;
    byId(id).dispatchEvent(new Event("change"));
    expect(current().surface.floorPentagrid).toEqual(expected);

    selectOf(id).value = dflt;
    byId(id).dispatchEvent(new Event("change"));
    expect(current().surface.floorPentagrid).toBeUndefined();
  });

  it("authors Solid's and Surface's blocks together", () => {
    const { handlers, current } = scalarHandlers();
    new Ui(document).bind(handlers);

    inputOf("floorPentagridGroutSlider").value = "2.5";
    byId("floorPentagridGroutSlider").dispatchEvent(new Event("input"));

    expect(current().solid.floorPentagrid).toEqual({ grout: 2.5 });
    expect(current().surface.floorPentagrid).toEqual({ grout: 2.5 });
  });
});

// The pentagrid sliders' HTML ranges present the resolver's own domains (the
// spec entries read them from fractal/pentagrid-floor.ts), so this pin is
// spec-vs-markup: editing one side without the other fails here. Deliberately
// NOT ui.test.ts's PARAM pin — the pentagrid setters do not clamp through PARAM;
// the resolver owns the domains.
describe("pentagrid floor markup pins", () => {
  const doc = new DOMParser().parseFromString(indexHtml, "text/html");
  const pentagridRanges = SCALAR_CONTROLS.filter(
    (spec): spec is RangeControlSpec =>
      spec.kind === "range" && spec.id.startsWith("floorPentagrid"),
  );

  it("has one markup slider per pentagrid range spec", () => {
    expect(pentagridRanges).toHaveLength(7);
  });

  it.each(pentagridRanges.map((spec) => [spec.id, spec] as const))(
    "%s min/max/step match its spec",
    (id, spec) => {
      const el = doc.getElementById(id);
      if (!el) throw new Error(`No #${id} in index.html`);
      expect(el.getAttribute("min")).toBe(String(spec.numeric.min));
      expect(el.getAttribute("max")).toBe(String(spec.numeric.max));
      expect(el.getAttribute("step")).toBe(String(spec.numeric.step));
    },
  );

  it("offers the pentagrid pattern in the floor pattern select", () => {
    const values = Array.from(
      (doc.getElementById("floorPatternSelect") as HTMLSelectElement).options,
    ).map((o) => o.value);
    expect(values).toContain("pentagrid");
  });

  it("offers exactly the resolver's color rules and palettes", () => {
    for (const [id, vocabulary] of [
      ["floorPentagridRuleSelect", PENTAGRID_COLOR_RULES],
      ["floorPentagridPaletteSelect", PENTAGRID_PALETTES],
    ] as const) {
      const values = Array.from(
        (doc.getElementById(id) as HTMLSelectElement).options,
      ).map((o) => o.value);
      expect(values).toEqual([...vocabulary]);
    }
  });
});

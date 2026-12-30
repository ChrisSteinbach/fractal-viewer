// @vitest-environment jsdom
import { Ui } from "./ui";
import { initialState } from "./state-initial";
import { SURFACE_ANTIALIAS_DETENTS } from "../surface/surface-sampling";
import { SURFACE_COLOR_SOURCES } from "../surface/surface-params";
import { SURFACE_LIGHTING_STARTERS } from "./surface-lighting-starters";
import {
  usePanelMarkup,
  nonFlatTransforms,
  noopHandlers,
  scalarHandlers,
} from "./ui-panel.fixture";

usePanelMarkup();

describe("surface color source menu", () => {
  // Guards against the <option> list and SURFACE_COLOR_SOURCES drifting
  // apart — nothing previously pinned this select, so a new source added to
  // one but not the other would go unnoticed. Order matters here (unlike the
  // preset menu's check in ui-library.test.ts): surface-material.ts's GLSL uColorSource
  // dispatch depends on SURFACE_COLOR_SOURCES' exact index order.
  it("offers exactly the registered surface color sources, in order", () => {
    const values = Array.from(
      document.querySelectorAll<HTMLOptionElement>(
        "#surfaceColorSource option",
      ),
    ).map((o) => o.value);
    expect(values).toEqual([...SURFACE_COLOR_SOURCES]);
  });
});

describe("Ui surface palette row", () => {
  function surfacePaletteRow(): HTMLElement {
    return document.getElementById("surfacePaletteRow") as HTMLElement;
  }

  it('is hidden while the surface colorSource is not "palette"', () => {
    const ui = new Ui(document);
    ui.updateLabels({
      ...initialState(true),
      surface: { ...initialState(true).surface, colorSource: "height" },
    });
    expect(surfacePaletteRow().classList.contains("hidden")).toBe(true);
  });

  it('is shown while the surface colorSource is "palette"', () => {
    const ui = new Ui(document);
    ui.updateLabels({
      ...initialState(true),
      surface: { ...initialState(true).surface, colorSource: "palette" },
    });
    expect(surfacePaletteRow().classList.contains("hidden")).toBe(false);
  });

  it('is shown while the surface colorSource is "rings"', () => {
    // rings/sheets ride the same user-selected palette as "palette" — just a
    // different orbit-trap coordinate off the same descent — so the palette
    // picker must stay reachable for all three.
    const ui = new Ui(document);
    ui.updateLabels({
      ...initialState(true),
      surface: { ...initialState(true).surface, colorSource: "rings" },
    });
    expect(surfacePaletteRow().classList.contains("hidden")).toBe(false);
  });

  it('is shown while the surface colorSource is "sheets"', () => {
    const ui = new Ui(document);
    ui.updateLabels({
      ...initialState(true),
      surface: { ...initialState(true).surface, colorSource: "sheets" },
    });
    expect(surfacePaletteRow().classList.contains("hidden")).toBe(false);
  });
});

describe("Ui surface color speed row", () => {
  function surfaceColorSpeedRow(): HTMLElement {
    return document.getElementById("surfaceColorSpeedRow") as HTMLElement;
  }

  it('is shown while the surface colorSource is "palette"', () => {
    const ui = new Ui(document);
    ui.updateLabels({
      ...initialState(true),
      surface: { ...initialState(true).surface, colorSource: "palette" },
    });
    expect(surfaceColorSpeedRow().classList.contains("hidden")).toBe(false);
  });

  it('is hidden while the surface colorSource is "rings"', () => {
    // Unlike surfacePaletteRow, the color-speed slider shapes only the
    // "palette" source's own orbit-trap blend weight — inert for rings/sheets
    // (a different coordinate off the same descent), so it hides for them.
    const ui = new Ui(document);
    ui.updateLabels({
      ...initialState(true),
      surface: { ...initialState(true).surface, colorSource: "rings" },
    });
    expect(surfaceColorSpeedRow().classList.contains("hidden")).toBe(true);
  });
});

describe("Ui authored Surface lighting", () => {
  it("offers complete scene replacements in the preset menu and resets after selection", () => {
    const handlers = { ...noopHandlers(), onSurfaceLightingStarter: vi.fn() };
    const ui = new Ui(document);
    ui.bind(handlers);
    const select = document.getElementById("presetSelect") as HTMLSelectElement;
    const group = document.getElementById(
      "surfaceLightingStarterGroup",
    ) as HTMLOptGroupElement;
    expect(select.closest("details")?.id).toBe("presetSection");
    expect(group.closest("select")).toBe(select);
    expect(
      Array.from(group.querySelectorAll("option")).map(
        (option) => option.value,
      ),
    ).toEqual(SURFACE_LIGHTING_STARTERS.map(({ id }) => `starter:${id}`));
    select.value = "starter:balloon-cavern";
    select.dispatchEvent(new Event("change"));
    expect(handlers.onSurfaceLightingStarter).toHaveBeenCalledWith(
      "balloon-cavern",
    );
    expect(select.value).toBe("");
    // A starter shares the door, not the load path.
    expect(handlers.onPreset).not.toHaveBeenCalled();
  });

  it("still routes an ordinary preset from the shared menu", () => {
    const handlers = { ...noopHandlers(), onSurfaceLightingStarter: vi.fn() };
    const ui = new Ui(document);
    ui.bind(handlers);
    const select = document.getElementById("presetSelect") as HTMLSelectElement;
    select.value = "menger";
    select.dispatchEvent(new Event("change"));

    expect(handlers.onPreset).toHaveBeenCalledWith("menger");
    expect(handlers.onSurfaceLightingStarter).not.toHaveBeenCalled();
  });

  it("routes Points lighting edits while preserving dormant state visibility in Solid", () => {
    const handlers = { ...noopHandlers(), onSurfaceLighting: vi.fn() };
    const ui = new Ui(document);
    ui.bind(handlers);
    const state = initialState(false);
    ui.updateLabels({ ...state, renderMode: "solid" });
    const enable = document.getElementById(
      "surfaceRigEnabled",
    ) as HTMLInputElement;
    const section = document.getElementById("surfaceAuthoredLightingSection")!;
    expect(section.classList.contains("hidden")).toBe(false);
    expect(enable.disabled).toBe(true);
    ui.updateLabels(state);
    expect(enable.disabled).toBe(false);
    enable.checked = true;
    enable.dispatchEvent(new Event("change"));
    expect(handlers.onSurfaceLighting).toHaveBeenCalledWith(
      expect.objectContaining({ lights: expect.any(Array) }),
      "commit",
    );
  });

  it("reports editor visibility without changing the rig and keeps it open across renderer switches", async () => {
    const handlers = {
      ...noopHandlers(),
      onSurfaceLighting: vi.fn(),
      onSurfaceLightingGuides: vi.fn(),
    };
    const ui = new Ui(document);
    ui.bind(handlers);
    const state = initialState(false);
    ui.updateLabels(state);
    const section = document.getElementById(
      "surfaceAuthoredLightingSection",
    ) as HTMLDetailsElement;
    section.open = true;
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(ui.surfaceLightingEditorOpen()).toBe(true);
    expect(handlers.onSurfaceLightingGuides).toHaveBeenCalled();
    ui.updateLabels({ ...state, renderMode: "surface" });
    expect(ui.surfaceLightingEditorOpen()).toBe(true);
    ui.updateLabels(state);
    expect(ui.surfaceLightingEditorOpen()).toBe(true);
    section.open = false;
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(ui.surfaceLightingEditorOpen()).toBe(false);
    expect(handlers.onSurfaceLighting).not.toHaveBeenCalled();
  });
});

describe("Ui Surface Depth of Field", () => {
  const checkbox = (): HTMLInputElement =>
    document.getElementById("surfaceDepthOfFieldCheckbox") as HTMLInputElement;

  it("owns a separate Surface Depth section and reflects the saved default-off choice", () => {
    const ui = new Ui(document);
    const base = initialState(true);

    ui.updateLabels({ ...base, renderMode: "surface" });
    expect(checkbox().checked).toBe(false);
    expect(checkbox().closest("details")?.id).toBe("surfaceDepthSection");
    expect(checkbox().closest("details")?.id).not.toBe("pointsDepthSection");

    ui.updateLabels({
      ...base,
      renderMode: "surface",
      surface: { ...base.surface, depthOfField: true },
    });
    expect(checkbox().checked).toBe(true);
  });

  it("is visible for every flat and non-flat Surface session kind and hidden in other render modes", () => {
    const ui = new Ui(document);
    const base = initialState(true);
    const section = document.getElementById("surfaceDepthSection")!;

    for (const renderMode of ["points", "flame", "solid"] as const) {
      ui.updateLabels({ ...base, renderMode });
      expect(section.classList.contains("hidden"), renderMode).toBe(true);
    }

    for (const transforms of [base.transforms, nonFlatTransforms()]) {
      for (const kind of [null, "ifs", "escape", "bulb"] as const) {
        ui.setSurfaceSessionKind(kind);
        ui.updateLabels({ ...base, transforms, renderMode: "surface" });
        expect(
          section.classList.contains("hidden"),
          `${kind ?? "unrouted"} ${transforms === base.transforms ? "flat" : "non-flat"}`,
        ).toBe(false);
      }
    }
  });

  it("routes checkbox changes through the persisted scalar state", () => {
    const { handlers, current } = scalarHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);

    checkbox().checked = true;
    checkbox().dispatchEvent(new Event("change"));

    expect(current().surface.depthOfField).toBe(true);
  });
});

describe("Ui.setSurfaceProgress", () => {
  function progress(): HTMLElement | null {
    return document.getElementById("surfaceProgress");
  }

  it("is hidden by default (index.html ships it hidden)", () => {
    new Ui(document);
    expect(progress()?.classList.contains("hidden")).toBe(true);
  });

  it("shows the label and percentage and un-hides", () => {
    const ui = new Ui(document);
    ui.setSurfaceProgress({ label: "Full detail · WebGPU", pct: 51 });
    expect(progress()?.classList.contains("hidden")).toBe(false);
    expect(progress()?.textContent).toBe("Full detail · WebGPU 51%");
    expect(progress()?.style.getPropertyValue("--progress")).toBe("51%");
  });

  it("appends a trailing fallback-reason detail after the percentage", () => {
    const ui = new Ui(document);
    ui.setSurfaceProgress({
      label: "Full detail · WebGL",
      pct: 12,
      detail: "compute failed",
    });
    expect(progress()?.textContent).toBe(
      "Full detail · WebGL 12% — compute failed",
    );
    expect(progress()?.style.getPropertyValue("--progress")).toBe("12%");
  });

  it("passes a fractional percentage through unrounded", () => {
    const ui = new Ui(document);
    ui.setSurfaceProgress({ label: "Preview · WebGL", pct: 0.4 });
    expect(progress()?.textContent).toBe("Preview · WebGL 0.4%");
  });

  it("hides again and resets --progress to 0% when passed null", () => {
    const ui = new Ui(document);
    ui.setSurfaceProgress({ label: "Full detail · WebGPU", pct: 51 });
    ui.setSurfaceProgress(null);
    expect(progress()?.classList.contains("hidden")).toBe(true);
    expect(progress()?.style.getPropertyValue("--progress")).toBe("0%");
  });

  it("clears textContent when passed null, not just hiding", () => {
    const ui = new Ui(document);
    ui.setSurfaceProgress({ label: "Full detail · WebGPU", pct: 99 });
    ui.setSurfaceProgress(null);
    expect(progress()?.textContent).toBe("");
  });

  function skipButton(): HTMLElement | null {
    return document.getElementById("surfaceSkipPreviewBtn");
  }

  it("shows the Skip button only for a skippable phase", () => {
    const ui = new Ui(document);
    ui.setSurfaceProgress({
      label: "Preview · WebGL",
      pct: 3,
      skippable: true,
    });
    expect(skipButton()?.classList.contains("hidden")).toBe(false);
    ui.setSurfaceProgress({ label: "Full detail · WebGL", pct: 3 });
    expect(skipButton()?.classList.contains("hidden")).toBe(true);
  });

  it("hides the Skip button when the row hides", () => {
    const ui = new Ui(document);
    ui.setSurfaceProgress({
      label: "Preview · WebGL",
      pct: 3,
      skippable: true,
    });
    ui.setSurfaceProgress(null);
    expect(skipButton()?.classList.contains("hidden")).toBe(true);
  });

  it("treats a repeated identical call as a no-op, and a changed call still lands", () => {
    const ui = new Ui(document);
    const row = progress() as HTMLElement;
    ui.setSurfaceProgress({
      label: "Preview · WebGL",
      pct: 3,
      skippable: true,
    });
    const setProperty = row.style.setProperty.bind(row.style);
    let writes = 0;
    row.style.setProperty = (...args: Parameters<typeof setProperty>) => {
      writes += 1;
      setProperty(...args);
    };
    ui.setSurfaceProgress({
      label: "Preview · WebGL",
      pct: 3,
      skippable: true,
    });
    expect(writes).toBe(0);
    expect(progress()?.textContent).toBe("Preview · WebGL 3%");
    // Same percentage, but the skip affordance flipped: must still land.
    ui.setSurfaceProgress({ label: "Preview · WebGL", pct: 3 });
    expect(writes).toBe(1);
    expect(skipButton()?.classList.contains("hidden")).toBe(true);
  });

  it("fires onSurfaceSkipPreview when the Skip button is clicked", () => {
    const ui = new Ui(document);
    const handlers = noopHandlers();
    ui.bind(handlers);
    ui.setSurfaceProgress({
      label: "Preview · WebGL",
      pct: 3,
      skippable: true,
    });
    (skipButton() as HTMLButtonElement).click();
    expect(handlers.onSurfaceSkipPreview).toHaveBeenCalledTimes(1);
  });
});

describe("Ui surface quick-previews toggle", () => {
  function toggle(): HTMLInputElement {
    return document.getElementById("surfacePreviewToggle") as HTMLInputElement;
  }

  it("ships checked (previews on) in the markup", () => {
    new Ui(document);
    expect(toggle().checked).toBe(true);
  });

  it("fires onSurfacePreviewToggle with the new checked state", () => {
    const ui = new Ui(document);
    const handlers = noopHandlers();
    ui.bind(handlers);
    toggle().checked = false;
    toggle().dispatchEvent(new Event("change"));
    expect(handlers.onSurfacePreviewToggle).toHaveBeenCalledWith(false);
  });

  it("setSurfacePreviewToggle seeds the checkbox without firing the handler", () => {
    const ui = new Ui(document);
    const handlers = noopHandlers();
    ui.bind(handlers);
    ui.setSurfacePreviewToggle(false);
    expect(toggle().checked).toBe(false);
    expect(handlers.onSurfacePreviewToggle).not.toHaveBeenCalled();
  });
});

describe("Ui Surface Quality antialiasing", () => {
  it("reflects the saved sample count as a detent index and readable label", () => {
    const ui = new Ui(document);
    const base = initialState(true);
    ui.updateLabels({
      ...base,
      renderMode: "surface",
      surface: { ...base.surface, antialiasSamples: 16 },
    });

    expect(
      (document.getElementById("surfaceAntialiasSlider") as HTMLInputElement)
        .value,
    ).toBe("4");
    expect(document.getElementById("surfaceAntialiasLabel")?.textContent).toBe(
      "16 samples/pixel",
    );
  });

  it("applies the selected samples-per-pixel detent on input", () => {
    const { handlers, current } = scalarHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    const slider = document.getElementById(
      "surfaceAntialiasSlider",
    ) as HTMLInputElement;

    slider.value = "0";
    slider.dispatchEvent(new Event("input"));

    expect(current().surface.antialiasSamples).toBe(
      SURFACE_ANTIALIAS_DETENTS[0],
    );
  });
});

// @vitest-environment jsdom
import { Ui } from "./ui";
import {
  FLAME_ITERATION_DETENTS,
  MAX_COLOR_GAMMA,
  PARAM,
  POINT_COUNT_DETENTS,
  SOLID_ITERATION_DETENTS,
} from "./state-params";
import { initialState } from "./state-initial";
import { setShapeTrap } from "./state-subjects";
import { SURFACE_ANTIALIAS_DETENTS } from "../surface/surface-sampling";
import type { AppState } from "./state-model";
import type { ParamSpec } from "./state-params";
import { SCALAR_CONTROLS } from "./control-spec";
import { defaultTransforms } from "../examples/presets-flakes";
import { foldChain } from "../examples/presets-escape";
import { gearworks } from "../examples/presets-compositions";
import type { Transform } from "../shape/types";
import { GEAR_SHAPE } from "../shape/shapes";
import indexHtml from "./index.html?raw";
import {
  usePanelMarkup,
  exactInput,
  nonFlatTransforms,
  noopHandlers,
  scalarHandlers,
} from "./ui-panel.fixture";

usePanelMarkup();

describe("Ui construction", () => {
  it("binds to every element the real index.html provides", () => {
    expect(() => new Ui(document)).not.toThrow();
  });
});

describe("Ui.updateLabels", () => {
  it("shows the transform count and disables remove at the minimum", () => {
    const ui = new Ui(document);
    const single = initialState(true);
    ui.updateLabels({
      ...single,
      transforms: [single.transforms[0]],
      selectedTransform: null,
    });

    expect(document.getElementById("transformCount")?.textContent).toBe("1");
    const remove = document.getElementById("removeBtn") as HTMLButtonElement;
    expect(remove.disabled).toBe(true);
  });

  it("names the selected transform in the help box", () => {
    const ui = new Ui(document);
    ui.updateLabels({ ...initialState(true), selectedTransform: 1 });
    expect(document.getElementById("helpTitle")?.textContent).toBe(
      "Transform 2",
    );
  });

  it("reflects the point size as a multiplier and into the slider", () => {
    const ui = new Ui(document);
    ui.updateLabels({ ...initialState(true), pointSize: 2.5 });

    expect(document.getElementById("pointSizeLabel")?.textContent).toBe(
      "2.50×",
    );
    const slider = document.getElementById(
      "pointSizeSlider",
    ) as HTMLInputElement;
    expect(slider.value).toBe("2.5");
  });
});

describe("Ui table-driven exact numeric controls", () => {
  it("creates one accessible numeric companion for every table-driven range", () => {
    new Ui(document);
    const ranges = SCALAR_CONTROLS.filter((spec) => spec.kind === "range");

    // 45 plus the six sphere-inversion sliders (radius, seed size,
    // half-thickness, cut radius, cut offset, depth), the ten chain-twist
    // sliders (rotation XYZ, offset XYZ, the three w-plane turns, the w
    // offset), the eleven Menger-carve sliders (levels, rotation XYZ,
    // offset XYZ, the three w-plane turns, the w offset), the eight
    // sphairahedron sliders (za, zb, z2, the inversion sphere's cx/cy/cz/
    // cw/r), and the seven pentagrid floor sliders (five phason shifts,
    // rotation and grout, in the one Floor section), Flame's highlight power,
    // and the shape trap's three rotation angles.
    // Glass adds Thickness, Smoothness, Color strength, its samples and its
    // own presentation of the shared Color Contrast. Real light adds its lens.
    expect(ranges).toHaveLength(98);
    for (const spec of ranges) {
      const slider = document.getElementById(spec.id);
      const number = exactInput(spec.id);
      expect(slider?.closest(".range-number-pair")).toBe(
        number.closest(".range-number-pair"),
      );
      expect(number.getAttribute("aria-label")).toBe(
        `${spec.numeric.accessibleLabel} exact value`,
      );
    }
  });

  it("keeps a mapped slider and its semantic numeric value synchronized", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.updateLabels({ ...initialState(true), colorGamma: 1 });
    const slider = document.getElementById(
      "colorGammaSlider",
    ) as HTMLInputElement;

    slider.value = String(Math.log(2) / Math.log(MAX_COLOR_GAMMA));
    slider.dispatchEvent(new Event("input"));

    const number = exactInput("colorGammaSlider");
    expect(Number(number.value)).toBeCloseTo(2);
    // Direct entry is exact model data, not restricted to the thumb's
    // convenience increment. Arrow keys still use the declared increment.
    expect(number.step).toBe("any");
  });

  it("accepts an exact off-detent point budget and reports apply then commit", () => {
    const onScalarControl = vi.fn();
    const ui = new Ui(document);
    ui.bind({ ...noopHandlers(), onScalarControl });
    const number = exactInput("numPointsSlider");

    number.value = "37000";
    number.dispatchEvent(new Event("change"));

    expect(onScalarControl).toHaveBeenCalledTimes(2);
    expect(onScalarControl).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ id: "numPointsSlider" }),
      37_000,
      "input",
      "number",
    );
    expect(onScalarControl).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ id: "numPointsSlider" }),
      37_000,
      "commit",
      "number",
    );
  });

  it("rejects a fractional point budget instead of silently storing it", () => {
    const { handlers, current } = scalarHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    const number = exactInput("numPointsSlider");

    number.value = "37000.5";
    number.dispatchEvent(new Event("change"));

    expect(current().numPoints).toBe(initialState(true).numPoints);
    expect(number.value).toBe("37000.5");
    expect(number.validationMessage).toBe("Enter a whole number.");
  });

  it("applies exact model-domain values instead of mapped slider positions", () => {
    const { handlers, current } = scalarHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    const number = exactInput("colorGammaSlider");

    number.value = "1.3";
    number.dispatchEvent(new Event("change"));

    expect(current().colorGamma).toBe(1.3);
  });

  it("keeps an invalid draft visible without mutating state", () => {
    const { handlers, current } = scalarHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    const number = exactInput("pointSizeSlider");

    number.value = "9";
    number.dispatchEvent(new Event("change"));
    ui.updateLabels(current());

    expect(current().pointSize).toBe(initialState(true).pointSize);
    expect(number.value).toBe("9");
    expect(number.getAttribute("aria-invalid")).toBe("true");
    const errorId = number
      .getAttribute("aria-describedby")
      ?.split(/\s+/)
      .at(-1);
    expect(document.getElementById(errorId ?? "")?.textContent).toContain(
      "0.25 to 4",
    );
  });

  it("routes each bespoke static exact value through its existing callback contract", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);

    const change = (rangeId: string, value: number) => {
      const number = exactInput(rangeId);
      number.value = String(value);
      number.dispatchEvent(new Event("change"));
    };
    change("scheduleDepthSlider", 4);
    change("autoOrbitSpeedSlider", 1.7);
    change("fourDTumbleSpeedSlider", 2.3);
    change("fourDSliceSlider", -0.37);
    change("fourDSliceThicknessSlider", 0.23);

    expect(handlers.onScheduleDepth).toHaveBeenNthCalledWith(1, 4, "input");
    expect(handlers.onScheduleDepth).toHaveBeenNthCalledWith(2, 4, "commit");
    expect(handlers.onAutoOrbitSpeedInput).toHaveBeenCalledOnce();
    expect(handlers.onAutoOrbitSpeedInput).toHaveBeenCalledWith(1.7);
    expect(handlers.onFourDTumbleSpeedInput).toHaveBeenCalledWith(2.3);
    expect(handlers.onFourDSliceInput).toHaveBeenCalledWith(-0.37);
    expect(handlers.onFourDSliceCommit).toHaveBeenCalledOnce();
    expect(handlers.onFourDSliceThicknessInput).toHaveBeenCalledWith(0.23);
  });
});

describe("Ui scalar control commit phase", () => {
  it("a range with a declared commit reports the commit phase on change, on top of input", () => {
    const onScalarControl = vi.fn();
    const ui = new Ui(document);
    ui.bind({ ...noopHandlers(), onScalarControl });
    const slider = document.getElementById(
      "numPointsSlider",
    ) as HTMLInputElement;

    slider.value = "8";
    slider.dispatchEvent(new Event("input"));
    slider.dispatchEvent(new Event("change"));

    expect(onScalarControl).toHaveBeenCalledTimes(2);
    expect(onScalarControl).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ id: "numPointsSlider" }),
      "8",
    );
    expect(onScalarControl).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ id: "numPointsSlider" }),
      "8",
      "commit",
    );
  });

  it("a range with no declared commit reports nothing extra on change", () => {
    const onScalarControl = vi.fn();
    const ui = new Ui(document);
    ui.bind({ ...noopHandlers(), onScalarControl });
    const slider = document.getElementById(
      "pointSizeSlider",
    ) as HTMLInputElement;
    slider.value = "1.5";
    slider.dispatchEvent(new Event("input"));
    onScalarControl.mockClear();

    slider.dispatchEvent(new Event("change"));

    expect(onScalarControl).not.toHaveBeenCalled();
  });
});

describe("Ui three-axis panel applicability", () => {
  const hidden = (id: string): boolean =>
    (document.getElementById(id) as HTMLElement).classList.contains("hidden");
  const balloon = (): HTMLInputElement =>
    document.getElementById("balloonEchoCheckbox") as HTMLInputElement;
  const transformsFor = (dimension: "flat" | "nonFlat"): Transform[] =>
    gearworks().map((transform, index) =>
      dimension === "nonFlat" && index === 0
        ? { ...transform, w: { position: 0.5 } }
        : transform,
    );

  it.each(["flat", "nonFlat"] as const)(
    "composes renderer, %s dimension, session kind and emitter weight once per row",
    (dimension) => {
      const ui = new Ui(document);
      const transforms = transformsFor(dimension);
      const state = {
        ...initialState(true),
        renderMode: "surface" as const,
        transforms,
        balloonEcho: true,
      };

      ui.setSurfaceSessionKind("ifs");
      ui.updateLabels(state);
      expect(balloon().disabled).toBe(false);
      expect(hidden("surfaceTrapSection")).toBe(true);
      expect(hidden("surfaceCondensationSection")).toBe(false);

      ui.updateLabels({
        ...state,
        transforms: transforms.map((transform) =>
          transform.emitter === undefined
            ? transform
            : { ...transform, weight: 0 },
        ),
      });
      expect(hidden("surfaceCondensationSection")).toBe(true);

      ui.setSurfaceSessionKind("escape");
      ui.updateLabels(state);
      expect(balloon().disabled).toBe(true);
      expect(hidden("surfaceTrapSection")).toBe(false);
      expect(hidden("surfaceCondensationSection")).toBe(true);

      ui.setSurfaceSessionKind("bulb");
      ui.updateLabels(state);
      expect(balloon().disabled).toBe(true);
      expect(hidden("surfaceTrapSection")).toBe(false);

      // A stale Surface kind is not a wildcard outside Surface: the Points
      // consumer owns Balloon and does not expose the Surface trap inspector.
      ui.updateLabels({ ...state, renderMode: "points" });
      expect(balloon().disabled).toBe(false);
      expect(hidden("surfaceTrapSection")).toBe(true);
    },
  );
});

// index.html's slider min/max are single-sourced from state-params.ts's PARAM table.
// This pins every DIRECTLY-mapped slider (HTML range == the parameter's value
// range) against its spec, so editing a range in one place without the other
// fails here. Excluded on purpose (their HTML range is a mapping DOMAIN, not
// the parameter's value range — see control-spec.ts): colorGammaSlider carries
// a log-scale position; the Points, Flame and Solid budget sliders and Surface
// antialiasing carry detent indexes. symmetryOrderSlider joined the direct set once its max stopped
// being capped below its spec (which silently rewrote shared 10-12 links), and
// symmetryTwistSlider's static range IS its spec — the tighter order-dependent
// cap lives in setSymmetryTwist alone.
describe("index.html slider ranges match PARAM", () => {
  const doc = new DOMParser().parseFromString(indexHtml, "text/html");
  const attr = (id: string, name: string): string => {
    const el = doc.getElementById(id);
    if (!el) throw new Error(`No #${id} in index.html`);
    const value = el.getAttribute(name);
    if (value === null) throw new Error(`#${id} has no ${name} attribute`);
    return value;
  };

  const DIRECT: ReadonlyArray<[string, ParamSpec]> = [
    ["pointSizeSlider", PARAM.pointSize],
    ["glowBrightnessSlider", PARAM.glowBrightness],
    ["balloonRadiusSlider", PARAM.balloonRadius],
    ["fogSlider", PARAM.fogDensity],
    ["fogTintStrength", PARAM.fogTintStrength],
    ["flameExposureSlider", PARAM.flameExposure],
    ["flameGammaSlider", PARAM.flameGamma],
    ["flameVibrancySlider", PARAM.flameVibrancy],
    ["flameEstimatorRadiusSlider", PARAM.estimatorRadius],
    ["flameEstimatorMinimumRadiusSlider", PARAM.estimatorMinimumRadius],
    ["flameEstimatorCurveSlider", PARAM.estimatorCurve],
    ["flameSupersampleSlider", PARAM.flameSupersample],
    ["solidThresholdSlider", PARAM.solidThreshold],
    ["solidLightAzimuthSlider", PARAM.solidLightAzimuth],
    ["solidLightElevationSlider", PARAM.solidLightElevation],
    ["solidAmbientSlider", PARAM.solidAmbient],
    ["solidResolutionSlider", PARAM.solidResolution],
    ["surfaceLightAzimuthSlider", PARAM.surfaceLightAzimuth],
    ["surfaceLightElevationSlider", PARAM.surfaceLightElevation],
    ["surfaceAmbientSlider", PARAM.surfaceAmbient],
    ["surfaceEnvLightSlider", PARAM.surfaceEnvLight],
    ["surfaceColorSpeedSlider", PARAM.surfaceColorSpeed],
    ["symmetryOrderSlider", PARAM.symmetryOrder],
    ["symmetryTwistSlider", PARAM.symmetryTwist],
  ];

  it.each(DIRECT)("%s min/max match its ParamSpec", (id, spec) => {
    expect(attr(id, "min")).toBe(String(spec.min));
    expect(attr(id, "max")).toBe(String(spec.max));
  });

  it("solidResolutionSlider step matches PARAM.solidResolution.snap", () => {
    expect(attr("solidResolutionSlider", "step")).toBe(
      String(PARAM.solidResolution.snap),
    );
  });

  it.each([
    ["numPointsSlider", POINT_COUNT_DETENTS.length, 6],
    ["flameIterationsSlider", FLAME_ITERATION_DETENTS.length, 4],
    ["solidIterationsSlider", SOLID_ITERATION_DETENTS.length, 4],
    ["surfaceAntialiasSlider", SURFACE_ANTIALIAS_DETENTS.length, 3],
  ] as const)(
    "%s uses the full zero-based detent domain with the expected default",
    (id, length, defaultIndex) => {
      expect(attr(id, "min")).toBe("0");
      expect(attr(id, "max")).toBe(String(length - 1));
      expect(attr(id, "step")).toBe("1");
      expect(attr(id, "value")).toBe(String(defaultIndex));
    },
  );
});

describe("visible control lifetimes", () => {
  const normalizedText = (node: Element | null): string =>
    node?.textContent?.replace(/\s+/g, " ").trim() ?? "";

  it("names the render-mode switch without a visible heading or legend", () => {
    // The scope legend paragraph and the "Render mode / This session"
    // heading row were removed from the panel header; the switch keeps its
    // accessible name and no dangling aria reference to the removed nodes.
    expect(document.getElementById("controlScopeKey")).toBeNull();
    expect(document.getElementById("renderModeLabel")).toBeNull();
    const modeSwitch = document.getElementById("renderModeSwitch");
    expect(modeSwitch?.getAttribute("aria-label")).toBe("Render mode");
    expect(modeSwitch?.getAttribute("aria-labelledby")).toBeNull();
    expect(modeSwitch?.getAttribute("aria-describedby")).toBeNull();
  });

  it("discloses Capture size timing for every renderer before the control is used", () => {
    const select = document.getElementById("exportScale");
    const hint = document.getElementById("captureSizeTimingHint");

    expect(select?.getAttribute("aria-describedby")).toContain(
      "captureSizeTimingHint",
    );
    expect(normalizedText(hint)).toBe(
      "Used by the next capture. Changing it during Flame restarts the render.",
    );
  });

  it("discloses Capture size's motion-clip role in the modes that record one", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());

    // Flame: the size change's own restart consequence leads.
    ui.updateLabels({ ...initialState(true), renderMode: "flame" });
    expect(document.getElementById("captureSizeTimingHint")?.textContent).toBe(
      "Changing size restarts Flame at the new dimensions; motion clips use it too.",
    );

    // Surface records a clip; Solid and Points refuse one, so the hint
    // stays about captures only.
    ui.updateLabels({ ...initialState(true), renderMode: "surface" });
    expect(document.getElementById("captureSizeTimingHint")?.textContent).toBe(
      "Used by the next capture or motion clip.",
    );
    ui.updateLabels({ ...initialState(true), renderMode: "solid" });
    expect(document.getElementById("captureSizeTimingHint")?.textContent).toBe(
      "Used by the next capture.",
    );
  });

  it("associates every 4D slice field with Saved-view framing", () => {
    const note = document.getElementById("fourDSavedViewScope");
    expect(normalizedText(note)).toContain("restored on reload");
    expect(
      normalizedText(document.getElementById("threeDSavedViewScope")),
    ).toContain("restored on reload");
    for (const id of [
      "fourDSliceToggle",
      "fourDSliceSlider",
      "fourDSliceThicknessSlider",
      "fourDSliceRelColorToggle",
    ]) {
      expect(
        document.getElementById(id)?.getAttribute("aria-describedby"),
        id,
      ).toContain("fourDSavedViewScope");
    }
  });

  it("keeps authored 4D look outside Saved view and adds no Preferences section", () => {
    for (const id of ["fourDColor", "fourDDepthFadeToggle"]) {
      const control = document.getElementById(id);
      expect(control?.getAttribute("aria-describedby") ?? "", id).not.toContain(
        "fourDSavedViewScope",
      );
    }
    const summaries = Array.from(
      document.querySelectorAll("#panelSections > details > summary"),
      normalizedText,
    );
    expect(summaries).not.toContain("Preferences");
  });
});

// The panel's categories are an exclusive-open accordion of native <details
// name="panel-section"> — one shared name, so the browser closes the rest
// when one opens. These pin the markup contract that behavior rides on; jsdom
// doesn't enforce the exclusivity itself, real browsers do.
describe("panel accordion sections", () => {
  const sections = (): HTMLDetailsElement[] =>
    Array.from(
      document.querySelectorAll<HTMLDetailsElement>(
        "#panelSections > details.panel-section",
      ),
    );

  it("every top-level section directly joins the one exclusive name group", () => {
    const strip = document.getElementById("panelSections");
    expect(sections().length).toBeGreaterThanOrEqual(7);
    for (const section of sections()) {
      expect(section.parentElement).toBe(strip);
      expect(section.getAttribute("name")).toBe("panel-section");
      expect(section.firstElementChild?.tagName).toBe("SUMMARY");
    }
  });

  it("keeps output and library workflow after active editing in DOM order", () => {
    const ids = sections().map((section) => section.id);
    const workflowIds = [
      "presetSection",
      "collectionSection",
      "timelineSection",
      "captureSection",
      "shareSection",
    ];
    const surfaceIds = [
      "surfaceColorSection",
      "surfaceCondensationSection",
      "surfaceTrapSection",
      "surfaceDepthSection",
      "floorSection",
    ];

    expect(ids.slice(-workflowIds.length)).toEqual(workflowIds);
    expect(ids.indexOf("transformsSection")).toBeLessThan(
      ids.indexOf("captureSection"),
    );
    expect(ids.indexOf("floorSection")).toBeLessThan(
      ids.indexOf("rendererQualitySection"),
    );
    expect(ids.indexOf("rendererQualitySection")).toBeLessThan(
      ids.indexOf("performanceSection"),
    );
    expect(ids.indexOf("performanceSection")).toBeLessThan(
      ids.indexOf("viewControls"),
    );
    expect(ids.indexOf("viewControls")).toBeLessThan(
      ids.indexOf("presetSection"),
    );
    expect(ids.indexOf("colorSection")).toBeLessThan(
      ids.indexOf("balloonSection"),
    );
    expect(ids.indexOf("balloonSection")).toBeLessThan(
      ids.indexOf("atmosphereSection"),
    );
    expect(ids.indexOf("scheduleSection")).toBeLessThan(
      ids.indexOf("pointsDepthSection"),
    );
    expect(ids.indexOf("pointsDepthSection")).toBeLessThan(
      ids.indexOf("flameToneSection"),
    );
    const surfaceIndices = surfaceIds.map((id) => ids.indexOf(id));
    expect(surfaceIndices).toEqual([...surfaceIndices].sort((a, b) => a - b));
    for (const id of surfaceIds) {
      expect(document.querySelectorAll(`#${id}`), id).toHaveLength(1);
    }
    // Symmetry is authored Scene composition, so its single shared editor
    // stays in the Scene / Look run before every contextual render inspector,
    // View / Device, and Workflow — it does not move with the active mode.
    for (const later of [
      "flameToneSection",
      "solidSurfaceSection",
      "surfaceColorSection",
      "viewControls",
      "collectionSection",
    ]) {
      expect(ids.indexOf("symmetrySection"), later).toBeLessThan(
        ids.indexOf(later),
      );
    }
  });

  it("boots with exactly one section open — Systems", () => {
    const open = sections().filter((section) => section.open);
    expect(open.map((section) => section.id)).toEqual(["presetSection"]);
  });

  // The vocabulary pin: each mutually exclusive renderer uses the same
  // Scene color concept, while unrelated visible sections remain distinct.
  it("keeps top-level section names distinct from the render-mode vocabulary", () => {
    const titles = sections().map(
      (section) => section.querySelector("summary")?.textContent ?? "",
    );
    // Renderer-owned Scene color sections and contextual Lighting sections
    // are mutually exclusive, so their shared names are deliberate.
    const duplicates = titles.filter(
      (title, index) => titles.indexOf(title) !== index,
    );
    expect(duplicates).toEqual([
      "Scene color",
      "Scene color",
      "Lighting",
      "Scene color",
      "Depth",
      "Scene color",
    ]);
    const solidLighting = sections().find(
      (section) => section.id === "solidLightingSection",
    );
    const surfaceLighting = sections().find(
      (section) => section.id === "surfaceAuthoredLightingSection",
    );
    expect(solidLighting?.querySelector("summary")?.textContent).toBe(
      "Lighting",
    );
    expect(surfaceLighting?.querySelector("summary")?.textContent).toBe(
      "Lighting",
    );
    for (const id of [
      "colorSection",
      "flameToneSection",
      "solidColorSection",
      "surfaceColorSection",
      "glassColorSection",
    ]) {
      expect(details(id).querySelector("summary")?.textContent, id).toBe(
        "Scene color",
      );
    }
    // Solid keeps geometry level separate from its color home.
    expect(
      details("solidSurfaceSection").querySelector("summary")?.textContent,
    ).toBe("Level");
    // The Atmosphere backdrop's geometry is "Gradient shape", never a bare
    // "Shape" beside the Surface inspector's shape sections.
    const gradientShapeRow = document.getElementById("backgroundShapeRow");
    expect(gradientShapeRow?.textContent).toContain("Gradient shape");
    // The generated-backdrop option is named, not just the render mode.
    const flameOption = Array.from(
      document.querySelectorAll<HTMLOptionElement>("#background option"),
    ).find((option) => option.value === "flame");
    expect(flameOption?.textContent).toBe("Flame backdrop");
  });

  it("names quality and copy-level controls by their effect", () => {
    const pointCountLabel = document
      .getElementById("numPointsLabel")
      ?.closest("label")?.textContent;
    expect(pointCountLabel).toMatch(/Point count/);
    const resolutionLabel = document
      .getElementById("solidResolutionLabel")
      ?.closest("label")?.textContent;
    expect(resolutionLabel).toMatch(/Resolution/);
    const band = document
      .getElementById("surfaceCondensationBandMode")
      ?.closest("label")?.textContent;
    expect(band).toMatch(/Levels/);
  });

  // Each render mode remembers its contextual section; switching modes uses
  // that fallback when the outgoing section becomes hidden. A still-visible
  // open section instead survives the switch. jsdom doesn't enforce the
  // name-group exclusivity — real browsers close the others — so tests below
  // simulate that close when opening a different section by hand.
  const details = (id: string): HTMLDetailsElement => {
    const el = document.getElementById(id);
    if (!(el instanceof HTMLDetailsElement))
      throw new Error(`No <details> #${id}`);
    return el;
  };

  it("entering flame mode opens its Scene color section", () => {
    const ui = new Ui(document);
    details("presetSection").open = false;
    ui.updateLabels({ ...initialState(true), renderMode: "flame" });
    expect(details("flameToneSection").open).toBe(true);
  });

  it("entering solid mode opens its Scene color section", () => {
    const ui = new Ui(document);
    details("presetSection").open = false;
    ui.updateLabels({ ...initialState(true), renderMode: "solid" });
    expect(details("solidColorSection").open).toBe(true);
  });

  it("entering surface mode opens its Scene color section", () => {
    const ui = new Ui(document);
    details("presetSection").open = false;
    ui.updateLabels({ ...initialState(true), renderMode: "surface" });
    expect(details("surfaceColorSection").open).toBe(true);
  });

  const hiddenOpenSections = (): string[] =>
    sections()
      .filter((section) => section.open && section.classList.contains("hidden"))
      .map((section) => section.id);

  it("keeps an open shared section through Points → Surface → Points", () => {
    const ui = new Ui(document);
    const points = initialState(true);
    const surface = { ...points, renderMode: "surface" as const };

    // Simulate the native exclusive-name exchange when the user opens shared
    // Atmosphere in Points mode.
    details("presetSection").open = false;
    const atmosphere = details("atmosphereSection");
    atmosphere.open = true;
    atmosphere.dispatchEvent(new Event("toggle"));

    ui.updateLabels(surface);
    expect(atmosphere.open).toBe(true);
    expect(details("surfaceColorSection").open).toBe(false);
    expect(hiddenOpenSections()).toEqual([]);

    ui.updateLabels(points);
    expect(atmosphere.open).toBe(true);
    expect(details("presetSection").open).toBe(false);
    expect(hiddenOpenSections()).toEqual([]);
  });

  it("keeps the one Quality section open while its contextual group changes", () => {
    const ui = new Ui(document);
    const state = initialState(true);
    const quality = details("rendererQualitySection");
    details("presetSection").open = false;
    quality.open = true;
    quality.dispatchEvent(new Event("toggle"));

    const groups = {
      points: "pointsQualityControls",
      flame: "flameQualityControls",
      solid: "solidQualityControls",
      surface: "surfaceQualityControls",
    } as const;
    for (const renderMode of ["points", "flame", "solid", "surface"] as const) {
      ui.updateLabels({ ...state, renderMode });
      expect(quality.classList.contains("hidden"), renderMode).toBe(false);
      expect(quality.open, renderMode).toBe(true);
      for (const [mode, id] of Object.entries(groups)) {
        expect(
          document.getElementById(id)?.classList.contains("hidden"),
          id,
        ).toBe(mode !== renderMode);
      }
      expect(hiddenOpenSections(), renderMode).toEqual([]);
    }
  });

  it("keeps Atmosphere open while Fog moves through live, dormant, and Balloon-only scope", () => {
    const ui = new Ui(document);
    const flat = initialState(true);
    const atmosphere = details("atmosphereSection");
    details("presetSection").open = false;
    atmosphere.open = true;
    atmosphere.dispatchEvent(new Event("toggle"));

    const states: AppState[] = [
      { ...flat, renderMode: "flame" },
      { ...flat, transforms: nonFlatTransforms() },
      {
        ...flat,
        transforms: nonFlatTransforms(),
        balloonEcho: true,
      },
      { ...flat, renderMode: "solid" },
      flat,
    ];
    for (const state of states) {
      ui.updateLabels(state);
      expect(atmosphere.classList.contains("hidden")).toBe(false);
      expect(atmosphere.open).toBe(true);
      expect(hiddenOpenSections()).toEqual([]);
    }
  });

  it("keeps an open Symmetry editor through Points → Flame → Solid → Surface → Points", () => {
    const ui = new Ui(document);
    const state = initialState(true);
    const symmetry = details("symmetrySection");

    // Simulate the native exclusive-name exchange when Symmetry is opened.
    details("presetSection").open = false;
    symmetry.open = true;
    symmetry.dispatchEvent(new Event("toggle"));

    for (const renderMode of ["flame", "solid", "surface", "points"] as const) {
      ui.updateLabels({ ...state, renderMode });
      expect(symmetry.classList.contains("hidden"), renderMode).toBe(false);
      expect(symmetry.open, renderMode).toBe(true);
      expect(hiddenOpenSections(), renderMode).toEqual([]);
    }
  });

  it("keeps Presets open through every renderer and document dimension", () => {
    const ui = new Ui(document);
    const flat = initialState(true);
    const presets = details("presetSection");

    for (const transforms of [flat.transforms, nonFlatTransforms()]) {
      for (const renderMode of [
        "points",
        "flame",
        "solid",
        "surface",
      ] as const) {
        if (renderMode === "surface") ui.setSurfaceSessionKind("ifs");
        ui.updateLabels({ ...flat, transforms, renderMode });
        expect(presets.classList.contains("hidden"), renderMode).toBe(false);
        expect(presets.open, renderMode).toBe(true);
        expect(hiddenOpenSections(), renderMode).toEqual([]);
      }
    }
  });

  it.each(["xaosSection", "scheduleSection"])(
    "keeps the shared Scene editor #%s open through every renderer and dimension",
    (sectionId) => {
      const ui = new Ui(document);
      const flat = initialState(true);
      details("presetSection").open = false;
      const editor = details(sectionId);
      editor.open = true;
      editor.dispatchEvent(new Event("toggle"));
      if (sectionId === "xaosSection") details("xaosMatrixSection").open = true;

      for (const transforms of [flat.transforms, nonFlatTransforms()]) {
        for (const renderMode of [
          "points",
          "flame",
          "solid",
          "surface",
        ] as const) {
          if (renderMode === "surface") ui.setSurfaceSessionKind("ifs");
          ui.updateLabels({ ...flat, transforms, renderMode });
          expect(editor.classList.contains("hidden"), renderMode).toBe(false);
          expect(editor.open, renderMode).toBe(true);
          if (sectionId === "xaosSection") {
            expect(details("xaosMatrixSection").open, renderMode).toBe(true);
          }
          expect(hiddenOpenSections(), renderMode).toEqual([]);
        }
      }
    },
  );

  it("keeps the shared Balloon editor open through every mode and dimension", () => {
    const ui = new Ui(document);
    const state = initialState(true);
    const balloon = details("balloonSection");
    details("presetSection").open = false;
    balloon.open = true;
    balloon.dispatchEvent(new Event("toggle"));

    for (const transforms of [state.transforms, nonFlatTransforms()]) {
      for (const renderMode of [
        "points",
        "flame",
        "solid",
        "surface",
      ] as const) {
        if (renderMode === "surface") ui.setSurfaceSessionKind("ifs");
        ui.updateLabels({ ...state, transforms, renderMode });
        expect(balloon.classList.contains("hidden"), renderMode).toBe(false);
        expect(balloon.open, renderMode).toBe(true);
        expect(hiddenOpenSections(), renderMode).toEqual([]);
      }
    }
  });

  it("restores contextual per-mode memory when the open section becomes hidden", () => {
    const ui = new Ui(document);
    const points = initialState(true);
    const flame = { ...points, renderMode: "flame" as const };

    details("presetSection").open = false;
    ui.updateLabels(flame);
    details("flameToneSection").open = false;
    details("flameBlurSection").open = true;
    details("flameBlurSection").dispatchEvent(new Event("toggle"));

    ui.updateLabels({ ...points, renderMode: "solid" });
    expect(details("solidColorSection").open).toBe(true);
    expect(hiddenOpenSections()).toEqual([]);

    ui.updateLabels(flame);
    expect(details("flameBlurSection").open).toBe(true);
    expect(hiddenOpenSections()).toEqual([]);
  });

  it("returning to points restores the explorer's section", () => {
    const ui = new Ui(document);
    const state = initialState(true);
    details("presetSection").open = false;
    ui.updateLabels({ ...state, renderMode: "flame" });
    // In a real browser the name group closes Presets when Scene color opens;
    // simulate that half of the exchange.
    details("presetSection").open = false;
    ui.updateLabels(state);
    expect(details("presetSection").open).toBe(true);
  });

  it("does not treat authored trap geometry as a shared Surface section in Points", () => {
    const ui = new Ui(document);
    const surface = setShapeTrap(
      {
        ...initialState(true),
        renderMode: "surface",
        transforms: foldChain(),
      },
      { shape: GEAR_SHAPE, geometry: true },
    );
    ui.setSurfaceSessionKind("escape");
    ui.updateLabels(surface);
    details("surfaceColorSection").open = false;
    const trap = details("surfaceTrapSection");
    trap.open = true;
    trap.dispatchEvent(new Event("toggle"));
    expect(trap.classList.contains("hidden")).toBe(false);

    // Simulate the native name-group exchange on Surface entry.
    details("presetSection").open = false;
    ui.updateLabels({ ...surface, renderMode: "points" });

    expect(trap.classList.contains("hidden")).toBe(true);
    expect(trap.open).toBe(false);
    expect(details("presetSection").open).toBe(true);
    expect(hiddenOpenSections()).toEqual([]);
  });

  it("closes a route-specific Surface section when the session kind changes", () => {
    const ui = new Ui(document);
    const state = {
      ...initialState(true),
      renderMode: "surface" as const,
      transforms: gearworks(),
    };
    ui.setSurfaceSessionKind("ifs");
    ui.updateLabels(state);
    details("surfaceColorSection").open = false;
    const copies = details("surfaceCondensationSection");
    copies.open = true;
    copies.dispatchEvent(new Event("toggle"));
    expect(copies.classList.contains("hidden")).toBe(false);

    ui.setSurfaceSessionKind("escape");
    ui.updateLabels(state);

    expect(copies.classList.contains("hidden")).toBe(true);
    expect(copies.open).toBe(false);
    expect(details("surfaceTrapSection").classList.contains("hidden")).toBe(
      false,
    );
    expect(hiddenOpenSections()).toEqual([]);
  });

  it("does not force a section back open while the mode is unchanged", () => {
    const ui = new Ui(document);
    const flame = { ...initialState(true), renderMode: "flame" as const };
    ui.updateLabels(flame);
    details("flameToneSection").open = false; // user collapses it
    ui.updateLabels({ ...flame });
    expect(details("flameToneSection").open).toBe(false);
  });

  it("closes the outgoing mode's section when the new mode has nothing to restore", () => {
    const ui = new Ui(document);
    const state = initialState(true);
    // Deliberately collapse the explorer's open section. jsdom doesn't fire
    // toggle on .open changes, so dispatch it as a browser would.
    const presets = details("presetSection");
    presets.open = false;
    presets.dispatchEvent(new Event("toggle"));

    ui.updateLabels({ ...state, renderMode: "flame" }); // Scene color opens
    expect(details("flameToneSection").open).toBe(true);
    ui.updateLabels(state); // points remembers "collapsed everything"

    expect(details("flameToneSection").open).toBe(false);
    expect(presets.open).toBe(false);
    expect(hiddenOpenSections()).toEqual([]);
  });

  it("closes a hidden-open Points section even without another mode change", () => {
    const ui = new Ui(document);
    const flame = { ...initialState(true), renderMode: "flame" as const };
    ui.updateLabels(flame);

    const cloud = details("cloudSection");
    cloud.open = true;
    expect(cloud.classList.contains("hidden")).toBe(true);

    ui.updateLabels({ ...flame });
    expect(cloud.open).toBe(false);
    expect(hiddenOpenSections()).toEqual([]);
  });

  it("keeps nested disclosures out of their ancestor's accordion group", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformEditor(
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0.5],
      },
      0,
      1,
    );

    const editorDetails = [
      ...document.querySelectorAll<HTMLDetailsElement>(
        "#transformEditor > details.editor-group",
      ),
    ];
    expect(editorDetails.length).toBeGreaterThan(0);
    expect(
      new Set(editorDetails.map((details) => details.getAttribute("name"))),
    ).toEqual(new Set(["transform-editor-group"]));

    const xaosMatrix = details("xaosMatrixSection");
    expect(xaosMatrix.getAttribute("name")).toBeNull();

    // A nested detail may be independent (Xaos matrix: no name) or form a
    // nested exclusive sibling group (transform editor: a different name),
    // but it must never join the top-level/ancestor group.
    const nestedDetails = [
      ...document.querySelectorAll<HTMLDetailsElement>(
        "#panelSections details:not(.panel-section)",
      ),
    ];
    expect(nestedDetails).toContain(xaosMatrix);
    for (const nested of nestedDetails) {
      const name = nested.getAttribute("name");
      expect(name).not.toBe("panel-section");
      if (name === null) continue;
      const clash = nested.parentElement?.closest(`details[name="${name}"]`);
      expect(clash).toBeFalsy();
    }
  });

  it("keeps optional explanation closed, independent, and out of automatic control descriptions", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformEditor(defaultTransforms()[0], 0, 4);

    const explainers = [
      ...document.querySelectorAll<HTMLDetailsElement>(".panel-explainer"),
    ];
    expect(explainers.length).toBeGreaterThan(0);

    const describedIds = new Set(
      Array.from(
        document.querySelectorAll<HTMLElement>("[aria-describedby]"),
      ).flatMap((control) =>
        (control.getAttribute("aria-describedby") ?? "")
          .split(/\s+/)
          .filter(Boolean),
      ),
    );
    for (const explainer of explainers) {
      expect(explainer.open).toBe(false);
      expect(explainer.getAttribute("name")).toBeNull();
      expect(
        explainer.querySelector(":scope > summary")?.textContent?.trim().length,
      ).toBeGreaterThan(0);
      for (const described of explainer.querySelectorAll<HTMLElement>("[id]")) {
        expect(describedIds.has(described.id), described.id).toBe(false);
      }
    }
  });
});

describe("Ui panel accordion re-anchor", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /**
   * Programmatically open a closed section and fire its toggle — the same
   * event chain updateLabels' per-mode accordion restore produces — with the
   * panel's open class set or not. jsdom implements neither
   * requestAnimationFrame nor scrollIntoView, so both are stubbed (the rAF
   * synchronously, so the re-anchor callback has run by the return).
   */
  function toggleSectionWithPanel(
    panelOpen: boolean,
  ): ReturnType<typeof vi.fn> {
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(0);
      return 0;
    });
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    document.getElementById("panel")?.classList.toggle("open", panelOpen);
    const section = document.getElementById(
      "collectionSection",
    ) as HTMLDetailsElement;
    const summary = section.querySelector("summary") as HTMLElement;
    const scrolled = vi.fn();
    (summary as { scrollIntoView?: unknown }).scrollIntoView = scrolled;
    section.open = true;
    section.dispatchEvent(new Event("toggle"));
    return scrolled;
  }

  it("re-anchors the opened section's summary while the panel is open", () => {
    expect(toggleSectionWithPanel(true)).toHaveBeenCalledTimes(1);
  });

  it("never scrolls while the panel is closed — a phone would pan the page toward the off-screen panel", () => {
    expect(toggleSectionWithPanel(false)).not.toHaveBeenCalled();
  });
});

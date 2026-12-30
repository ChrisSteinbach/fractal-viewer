// @vitest-environment jsdom
import { Ui } from "./ui";
import type {
  FlameTilingOutcome,
  PointTilingOutcome,
} from "../chaos/point-tiling-outcome";
import { initialState } from "./state-initial";
import { setShapeTrap, setTiling } from "./state-subjects";
import { setSymmetryOrder } from "./state-composition";
import type { AppState } from "./state-model";
import { applyScalarControl } from "./control-spec-core";
import type { ControlEffects, ScalarControlSpec } from "./control-spec-core";
import { deriveSurfaceEligibility } from "./surface-eligibility";
import { defaultTransforms } from "../examples/presets-flakes";
import {
  foldChain,
  hybridChainCube,
  mandelbulbClassic,
} from "../examples/presets-escape";
import { gearworks } from "../examples/presets-compositions";
import { SYMMETRY_PLANES } from "../shape/types";
import { GEAR_SHAPE, STAR_PRISM_SHAPE } from "../shape/shapes";
import { resolveTiling } from "../shape/tiling";
import type { TilingSpec } from "../shape/tiling";
import {
  BUNDLED_TILING_CLIP_SHAPES,
  BUNDLED_EMITTER_SHAPES,
  BUNDLED_TRAP_SHAPES,
  bundledShapeOptionLabel,
} from "./bundled-shapes";
import {
  usePanelMarkup,
  nonFlatTransforms,
  noopHandlers,
  scalarHandlers,
} from "./ui-panel.fixture";

usePanelMarkup();

describe("shared Shape catalog roles", () => {
  it("derives today's emitter and trap doors from the same catalog vocabulary", () => {
    expect(BUNDLED_EMITTER_SHAPES.map(({ kind }) => kind)).toEqual(
      BUNDLED_TRAP_SHAPES.map(({ kind }) => kind),
    );
    expect(BUNDLED_EMITTER_SHAPES.map(bundledShapeOptionLabel)).toEqual(
      BUNDLED_TRAP_SHAPES.map(bundledShapeOptionLabel),
    );
  });

  it("offers every registered emitter exactly once and resets after choosing", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    const select = document.getElementById(
      "addEmitterSelect",
    ) as HTMLSelectElement;

    expect(select.closest("label")?.firstChild?.textContent?.trim()).toBe(
      "Add emitter shape",
    );
    expect(select.getAttribute("aria-describedby")).toBe(
      "transformTimingHint emitterShapeCatalogHint",
    );
    expect(
      document
        .getElementById("emitterShapeCatalogHint")
        ?.textContent?.replace(/\s+/g, " "),
    ).toContain("Adds and selects a new emitter transform");
    expect(
      document
        .querySelector("#transformsSection .panel-explainer")
        ?.parentElement?.textContent?.replace(/\s+/g, " "),
    ).toContain("Surface → Shape trap");

    expect(Array.from(select.options).map((option) => option.value)).toEqual([
      "",
      ...BUNDLED_EMITTER_SHAPES.map((entry) => entry.kind),
      "custom",
    ]);
    expect(
      Array.from(select.options)
        .slice(1, -1)
        .map((option) => option.textContent),
    ).toEqual(BUNDLED_EMITTER_SHAPES.map(bundledShapeOptionLabel));

    for (const entry of BUNDLED_EMITTER_SHAPES) {
      select.value = entry.kind;
      select.dispatchEvent(new Event("change"));
      expect(handlers.onAddEmitter).toHaveBeenLastCalledWith(entry.kind);
      expect(select.value).toBe("");
    }
    expect(handlers.onAddEmitter).toHaveBeenCalledTimes(
      BUNDLED_EMITTER_SHAPES.length,
    );
    select.value = "custom";
    select.dispatchEvent(new Event("change"));
    expect(handlers.onAddEmitter).toHaveBeenLastCalledWith("custom");
    expect(select.value).toBe("");
  });

  it("offers every registered trap exactly once before the authored sentinel", () => {
    new Ui(document);
    const select = document.getElementById(
      "surfaceTrapShape",
    ) as HTMLSelectElement;

    expect(select.closest("label")?.firstChild?.textContent?.trim()).toBe(
      "Trap shape",
    );
    expect(select.getAttribute("aria-describedby")).toBe(
      "trapShapeCatalogHint surfaceTrapNote",
    );
    expect(
      document
        .querySelector("#surfaceTrapSection .panel-explainer")
        ?.textContent?.replace(/\s+/g, " "),
    ).toContain("Transforms → Add emitter shape");

    expect(Array.from(select.options).map((option) => option.value)).toEqual([
      "",
      ...BUNDLED_TRAP_SHAPES.map((entry) => entry.kind),
      "custom",
      "authored",
    ]);
    expect(
      Array.from(select.options)
        .slice(1, -2)
        .map((option) => option.textContent),
    ).toEqual(BUNDLED_TRAP_SHAPES.map(bundledShapeOptionLabel));
    expect(select.options[select.options.length - 1].hidden).toBe(true);
    expect(select.options[select.options.length - 2].hidden).toBe(false);
  });

  it("refuses the Depth lift in Surface beside its reason", () => {
    const ui = new Ui(document);
    ui.updateLabels({ ...initialState(true), renderMode: "surface" });

    const z = document.getElementById("depthLiftZSlider") as HTMLInputElement;
    const note = document.getElementById("depthLiftDormantNote")!;
    expect([z.disabled, note.classList.contains("hidden")]).toEqual([
      true,
      false,
    ]);
  });

  it("shows the document's Depth lift amounts on its sliders", () => {
    const ui = new Ui(document);
    ui.updateLabels({
      ...initialState(true),
      depthLift: { z: 0.75, w: -1.5 },
    });

    expect([
      (document.getElementById("depthLiftZSlider") as HTMLInputElement).value,
      (document.getElementById("depthLiftWSlider") as HTMLInputElement).value,
    ]).toEqual(["0.75", "-1.5"]);
  });

  it("keeps both role doors discoverable in an applicable Surface session", () => {
    const ui = new Ui(document);
    ui.setSurfaceSessionKind("escape");
    ui.updateLabels({
      ...initialState(true),
      renderMode: "surface",
      transforms: foldChain(),
    });

    expect(
      document
        .getElementById("transformsSection")
        ?.classList.contains("hidden"),
    ).toBe(false);
    expect(
      document
        .getElementById("surfaceTrapSection")
        ?.classList.contains("hidden"),
    ).toBe(false);
  });

  it("uses the shared release-time shape composer for a custom trap", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.setSurfaceSessionKind("escape");
    ui.updateLabels({
      ...setShapeTrap(initialState(true), {
        shape: {
          parts: [
            {
              primitive: { kind: "torus", major: 0.8, minor: 0.3 },
              combine: "union",
            },
          ],
        },
      }),
      renderMode: "surface",
      transforms: foldChain(),
    });

    const select = document.getElementById(
      "surfaceTrapShape",
    ) as HTMLSelectElement;
    expect(select.value).toBe("custom");
    const major = document.querySelector<HTMLInputElement>(
      '#surfaceTrapPrimitiveEditor input[aria-label="Shape torus major radius"]',
    )!;
    const minor = document.querySelector<HTMLInputElement>(
      '#surfaceTrapPrimitiveEditor input[aria-label="Shape torus minor radius"]',
    )!;
    major.value = "0.25";
    major.dispatchEvent(new Event("input", { bubbles: true }));
    expect(minor.value).toBe("0.25");
    major.value = "0.7";
    major.dispatchEvent(new Event("input", { bubbles: true }));
    major.value = "0.6";
    major.dispatchEvent(new Event("input", { bubbles: true }));
    expect(handlers.onShapeTrapShape).not.toHaveBeenCalled();
    major.dispatchEvent(new Event("change", { bubbles: true }));
    expect(handlers.onShapeTrapShape).toHaveBeenCalledTimes(1);
    expect(handlers.onShapeTrapShape).toHaveBeenCalledWith({
      parts: [
        {
          primitive: { kind: "torus", major: 0.6, minor: 0.25 },
          combine: "union",
        },
      ],
    });
  });

  it("keeps an imported mesh composition read-only until explicitly replaced", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.setSurfaceSessionKind("escape");
    ui.updateLabels({
      ...setShapeTrap(initialState(true), { shape: STAR_PRISM_SHAPE }),
      renderMode: "surface",
      transforms: foldChain(),
    });

    // Star alone is a known catalog shape. A mesh composition is still valid
    // shape data, but its asset semantics stay opaque to the analytic editor.
    const imported = setShapeTrap(initialState(true), {
      shape: {
        parts: [
          {
            primitive: STAR_PRISM_SHAPE.parts[0].primitive,
            combine: "union",
          },
          {
            primitive: { kind: "box", half: [0.2, 0.3, 0.4] },
            combine: "union",
          },
        ],
      },
    });
    ui.updateLabels({
      ...imported,
      renderMode: "surface",
      transforms: foldChain(),
    });
    const select = document.getElementById(
      "surfaceTrapShape",
    ) as HTMLSelectElement;
    expect(select.value).toBe("authored");
    expect(select.selectedOptions[0].hidden).toBe(true);
    expect(
      document.querySelector("#surfaceTrapPrimitiveEditor")?.textContent,
    ).toContain("preserved exactly");
    expect(handlers.onShapeTrapShape).not.toHaveBeenCalled();
  });

  it("edits flat trap intersections and discloses their Surface-only capability", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.setSurfaceSessionKind("escape");
    ui.updateLabels({
      ...setShapeTrap(initialState(true), {
        shape: {
          parts: [
            {
              primitive: { kind: "sphere", radius: 1 },
              combine: "union",
            },
            {
              primitive: { kind: "box", half: [0.2, 0.3, 0.4] },
              combine: "intersect",
              pose: { offset: [0.1, 0.2, 0.3] },
            },
          ],
        },
      }),
      renderMode: "surface",
      transforms: foldChain(),
    });

    const select = document.getElementById(
      "surfaceTrapShape",
    ) as HTMLSelectElement;
    expect(select.value).toBe("custom");
    expect(
      document.querySelectorAll("#surfaceTrapPrimitiveEditor .shape-part-card"),
    ).toHaveLength(2);
    const operation = document.querySelector<HTMLSelectElement>(
      '#surfaceTrapPrimitiveEditor select[aria-label="Shape part 2 operation"]',
    )!;
    expect([...operation.options].map((option) => option.value)).toEqual([
      "union",
      "intersect",
    ]);
    expect(operation.value).toBe("intersect");
    expect(
      document.querySelector(
        "#surfaceTrapPrimitiveEditor .shape-capability-note",
      )?.textContent,
    ).toContain("no emitter sampler");

    operation.value = "union";
    operation.dispatchEvent(new Event("change", { bubbles: true }));
    expect(handlers.onShapeTrapShape).toHaveBeenCalledWith({
      parts: [
        {
          primitive: { kind: "sphere", radius: 1 },
          combine: "union",
        },
        {
          primitive: { kind: "box", half: [0.2, 0.3, 0.4] },
          combine: "union",
          pose: { offset: [0.1, 0.2, 0.3] },
        },
      ],
    });
  });
});

describe("Ui escape chain twist on a Mandelbulb session", () => {
  // The bulb core applies the twist's 3D rows, so a lone Mandelbulb is
  // twistable from the panel; only the w rows are refused there (the gate's
  // note says to clear them), which makes them the rows that must stay
  // editable.
  const THREE_D_ROW_IDS = [
    "chainTwistRotationXSlider",
    "chainTwistRotationYSlider",
    "chainTwistRotationZSlider",
    "chainTwistOffsetXSlider",
    "chainTwistOffsetYSlider",
    "chainTwistOffsetZSlider",
  ] as const;
  const W_ROW_IDS = [
    "chainTwistXWSlider",
    "chainTwistYWSlider",
    "chainTwistZWSlider",
    "chainTwistWOffsetSlider",
  ] as const;
  const hidden = (id: string): boolean =>
    (document.getElementById(id) as HTMLElement).classList.contains("hidden");
  /** The slider and its exact-number companion, both of which must agree. */
  const controlsDisabled = (id: string): [boolean, boolean] => {
    const slider = document.getElementById(id) as HTMLInputElement;
    const number = slider
      .closest(".range-number-pair")
      ?.querySelector(".range-number-input") as HTMLInputElement;
    return [slider.disabled, number.disabled];
  };
  const bulbState = (): AppState => ({
    ...initialState(true),
    renderMode: "surface" as const,
    transforms: [
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        variations: [{ type: "bulb", weight: 1 }],
      },
    ],
  });

  it("keeps the section visible with its 3D rows editable", () => {
    const ui = new Ui(document);
    ui.setSurfaceSessionKind("bulb");
    ui.updateLabels(bulbState());

    expect(hidden("chainTwistSection")).toBe(false);
    for (const id of THREE_D_ROW_IDS) {
      expect(controlsDisabled(id), id).toEqual([false, false]);
    }
  });

  it("says what an edit does instead of refusing it", () => {
    const ui = new Ui(document);
    ui.setSurfaceSessionKind("bulb");
    ui.updateLabels(bulbState());

    expect(document.getElementById("chainTwistHint")?.textContent).toBe(
      "Edits restart Surface.",
    );
    expect(hidden("chainTwistNote")).toBe(true);
  });

  it("keeps an authored w row editable so it can be cleared", () => {
    const ui = new Ui(document);
    ui.setSurfaceSessionKind("bulb");
    ui.updateLabels({
      ...bulbState(),
      chainTwist: { w: { rotation: { xw: 0.3 }, offset: 0.1 } },
    });

    expect(hidden("chainTwist4DRows")).toBe(false);
    for (const id of W_ROW_IDS) {
      expect(controlsDisabled(id), id).toEqual([false, false]);
    }
  });

  it("matches an escape session's enabled rows", () => {
    const ui = new Ui(document);
    ui.setSurfaceSessionKind("escape");
    ui.updateLabels(bulbState());

    for (const id of THREE_D_ROW_IDS) {
      expect(controlsDisabled(id), id).toEqual([false, false]);
    }
  });
});

describe("Ui condensation level band", () => {
  const row = (): HTMLElement =>
    document.getElementById("surfaceCondensationSection") as HTMLElement;
  const custom = (): HTMLElement =>
    document.getElementById("surfaceCondensationCustom") as HTMLElement;

  it("shows only for an emitter-backed inverse-descent session", () => {
    const ui = new Ui(document);
    ui.setSurfaceSessionKind("ifs");
    ui.updateLabels({
      ...initialState(true),
      renderMode: "surface",
      transforms: gearworks(),
    });
    expect(row().classList.contains("hidden")).toBe(false);
    expect(custom().classList.contains("hidden")).toBe(true);

    ui.updateLabels({
      ...initialState(true),
      renderMode: "surface",
      transforms: defaultTransforms(),
    });
    expect(row().classList.contains("hidden")).toBe(true);

    ui.setSurfaceSessionKind("escape");
    ui.updateLabels({
      ...initialState(true),
      renderMode: "surface",
      transforms: gearworks(),
    });
    expect(row().classList.contains("hidden")).toBe(true);
  });

  it("opens endpoint sliders only for a custom finite band", () => {
    const ui = new Ui(document);
    ui.setSurfaceSessionKind("ifs");
    const state = {
      ...initialState(true),
      renderMode: "surface" as const,
      transforms: gearworks(),
    };

    ui.updateLabels({
      ...state,
      condensationDepthBand: { minDepth: 2, maxDepth: 5 },
    });
    expect(custom().classList.contains("hidden")).toBe(false);

    ui.updateLabels({ ...state, condensationDepthBand: { maxDepth: 0 } });
    expect(custom().classList.contains("hidden")).toBe(true);
  });
});

describe("Ui shape-trap geometry", () => {
  const row = (): HTMLElement =>
    document.getElementById("surfaceTrapGeometryRow") as HTMLElement;
  const levels = (): HTMLElement =>
    document.getElementById("surfaceTrapGeometryLevels") as HTMLElement;
  const custom = (): HTMLElement =>
    document.getElementById("surfaceTrapGeometryCustom") as HTMLElement;
  const foldState = (): AppState =>
    setShapeTrap(
      {
        ...initialState(true),
        renderMode: "surface",
        transforms: foldChain(),
      },
      { shape: GEAR_SHAPE },
    );

  it("offers Geometry only on a conformal fold-only escape session", () => {
    const ui = new Ui(document);
    ui.setSurfaceSessionKind("escape");
    ui.updateLabels(foldState());
    expect(row().classList.contains("hidden")).toBe(false);
    expect(levels().classList.contains("hidden")).toBe(true);

    ui.updateLabels({ ...foldState(), transforms: hybridChainCube() });
    expect(row().classList.contains("hidden")).toBe(true);

    ui.setSurfaceSessionKind("bulb");
    ui.updateLabels(foldState());
    expect(row().classList.contains("hidden")).toBe(true);
  });

  it("shows level mode only while Geometry is on and endpoints only for Custom", () => {
    const ui = new Ui(document);
    ui.setSurfaceSessionKind("escape");
    const enabled = setShapeTrap(foldState(), {
      ...foldState().shapeTrap!,
      geometry: true,
    });

    ui.updateLabels(enabled);
    expect(levels().classList.contains("hidden")).toBe(false);
    expect(custom().classList.contains("hidden")).toBe(true);

    ui.updateLabels(
      setShapeTrap(enabled, {
        ...enabled.shapeTrap!,
        geometryLevelMin: 2,
        geometryLevelMax: 5,
      }),
    );
    expect(custom().classList.contains("hidden")).toBe(false);
  });

  it("discloses the fold-only restriction next to the checkbox", () => {
    const text = row().textContent?.replace(/\s+/g, " ");
    expect(text).toContain("Geometry requires conformal folds");
    expect(text).toContain("color trapping works on other systems");
  });

  it.each([
    ["valid conformal fold chain", foldChain()],
    ["power chain", hybridChainCube()],
    ["Mandelbulb", mandelbulbClassic()],
    ["inverse descent", defaultTransforms()],
    [
      "anisotropic fold chain",
      foldChain().map((transform, i) =>
        i === 0
          ? {
              ...transform,
              scale: [1.2, 1, 1] as [number, number, number],
            }
          : transform,
      ),
    ],
  ] as const)(
    "keeps the Surface inspector hidden in Points for loaded %s geometry",
    (_label, transforms) => {
      const state = setShapeTrap(
        { ...initialState(true), transforms: [...transforms] },
        { shape: GEAR_SHAPE, geometry: true },
      );
      const ui = new Ui(document);
      ui.updateLabels(state);

      expect(
        document
          .getElementById("surfaceColorSection")
          ?.classList.contains("hidden"),
      ).toBe(true);
      expect(
        document
          .getElementById("surfaceTrapSection")
          ?.classList.contains("hidden"),
      ).toBe(true);
      expect(row().classList.contains("hidden")).toBe(true);
    },
  );

  it("offers a structured gate-level recovery, its label self-describing and its title carrying the refusal", () => {
    const ui = new Ui(document);
    const button = document.getElementById(
      "surfaceEligibilityRecoveryBtn",
    ) as HTMLButtonElement;

    expect(button.closest("#panelSections")).toBeNull();
    expect(button.textContent?.trim()).toBe("Turn trap geometry off");

    ui.setSurfaceEligibility(
      "ineligible",
      "Shape-trap geometry is unsupported here.",
      null,
      "disableShapeTrapGeometry",
    );
    expect(button.classList.contains("hidden")).toBe(false);
    expect(button.title).toBe(
      "Surface render unavailable: Shape-trap geometry is unsupported here.",
    );

    ui.setSurfaceEligibility("ineligible", "an unrelated refusal", null);
    expect(button.classList.contains("hidden")).toBe(true);

    ui.setSurfaceEligibility("eligible", null, "ifs");
    expect(button.classList.contains("hidden")).toBe(true);
  });

  it("routes recovery through the authored scalar edit, then focuses Surface", () => {
    const state = setShapeTrap(
      { ...initialState(true), transforms: hybridChainCube() },
      {
        shape: GEAR_SHAPE,
        mode: "threshold",
        threshold: 0.4,
        geometry: true,
        geometryLevelMin: 2,
        geometryLevelMax: 5,
      },
    );
    let current = state;
    const ui = new Ui(document);
    const onScalarControl = vi.fn(
      (spec: ScalarControlSpec, raw: string | boolean | number) => {
        current = applyScalarControl(current, spec, raw);
        ui.updateLabels(current);
        // The real main.ts effect synchronously refreshes the analyzer before
        // the click handler transfers focus.
        ui.setSurfaceEligibility("degraded", "Escape-time render.", "escape");
      },
    );
    const handlers = { ...noopHandlers(), onScalarControl };
    ui.bind(handlers);
    ui.updateLabels(state);
    ui.setSurfaceEligibility(
      "ineligible",
      "Shape-trap geometry is unsupported here.",
      null,
      "disableShapeTrapGeometry",
    );

    (
      document.getElementById(
        "surfaceEligibilityRecoveryBtn",
      ) as HTMLButtonElement
    ).click();

    expect(onScalarControl).toHaveBeenCalledWith(
      expect.objectContaining({ id: "surfaceTrapGeometryCheckbox" }),
      false,
    );
    expect(current.shapeTrap).toMatchObject({
      shape: GEAR_SHAPE,
      mode: "threshold",
      threshold: 0.4,
    });
    expect(current.shapeTrap?.geometry).toBeUndefined();
    expect(current.shapeTrap?.geometryLevelMin).toBeUndefined();
    expect(current.shapeTrap?.geometryLevelMax).toBeUndefined();
    expect(
      document
        .getElementById("surfaceEligibilityRecoveryBtn")
        ?.classList.contains("hidden"),
    ).toBe(true);
    expect(
      (document.getElementById("modeSurfaceBtn") as HTMLButtonElement).disabled,
    ).toBe(false);
    expect(document.activeElement).toBe(
      document.getElementById("modeSurfaceBtn"),
    );
  });
});

describe("Ui symmetry controls", () => {
  /** The symmetry spec touches only these four capabilities. Keeping this
   * focused lets the UI tests exercise the real spec effect after a real DOM
   * event without cloning control-spec.test.ts's exhaustive scene mock. */
  function symmetryEffects(refresh: () => void = () => undefined): {
    fx: ControlEffects;
    postFlame: ReturnType<typeof vi.fn>;
    postVoxel: ReturnType<typeof vi.fn>;
    refreshSurfaceEligibility: ReturnType<typeof vi.fn>;
  } {
    const postFlame = vi.fn();
    const postVoxel = vi.fn();
    const refreshSurfaceEligibility = vi.fn(refresh);
    const fx = {
      postFlame,
      postVoxel,
      activeRendererAcceptsSymmetryEdit: vi.fn(() => true),
      regenerateIfAutoUpdate: vi.fn(),
      refreshSurfaceEligibility,
      syncSolidTiling: vi.fn(),
    } as unknown as ControlEffects;
    return { fx, postFlame, postVoxel, refreshSurfaceEligibility };
  }

  it("reflects order and plane into the slider, label, and select", () => {
    const ui = new Ui(document);
    ui.updateLabels({
      ...initialState(true),
      symmetry: { order: 5, plane: "xy" },
    });

    expect(
      (document.getElementById("symmetryOrderSlider") as HTMLInputElement)
        .value,
    ).toBe("5");
    expect(document.getElementById("symmetryOrderLabel")?.textContent).toBe(
      "5-fold",
    );
    expect(
      (document.getElementById("symmetryPlane") as HTMLSelectElement).value,
    ).toBe("xy");
  });

  it("offers all six coordinate planes in the plane select, w-planes included", () => {
    const select = document.getElementById(
      "symmetryPlane",
    ) as HTMLSelectElement;

    expect(Array.from(select.options).map((o) => o.value)).toEqual([
      ...SYMMETRY_PLANES,
    ]);
    expect(
      Array.from(select.options)
        .filter((option) => option.value.includes("w"))
        .map((option) => option.textContent),
    ).toEqual(["XW (4D)", "YW (4D)", "ZW (4D)"]);
  });

  it("associates every Symmetry input with the renderer timing note", () => {
    const section = document.getElementById("symmetrySection");
    const hint = document.getElementById("symmetryEditHint");

    expect(hint?.closest("details")).toBe(section);
    for (const id of [
      "symmetryOrderSlider",
      "symmetryPlane",
      "symmetryTwistSlider",
    ]) {
      expect(
        document.getElementById(id)?.getAttribute("aria-describedby"),
      ).toBe("symmetryEditHint");
    }
    const text = (hint?.textContent ?? "").replace(/\s+/g, " ");
    expect(section?.querySelector("summary")?.textContent).toBe(
      "Symmetry · 4D",
    );
    expect(text).toContain("Changes apply immediately in Points");
    const explainer = section
      ?.querySelector(".panel-explainer")
      ?.textContent?.replace(/\s+/g, " ");
    expect(explainer).toMatch(/Order.*2-fold.*XW.*YW.*ZW.*Twist/i);
    expect(explainer).toMatch(/between 3D and 4D.*regenerates Points/i);
  });

  it("offers a visible flat-to-4D route through Order and a W plane", () => {
    const { handlers, current } = scalarHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.updateLabels(current());

    const order = document.getElementById(
      "symmetryOrderSlider",
    ) as HTMLInputElement;
    order.value = "2";
    order.dispatchEvent(new Event("input"));
    const plane = document.getElementById("symmetryPlane") as HTMLSelectElement;
    plane.value = "xw";
    plane.dispatchEvent(new Event("change"));
    ui.updateLabels(current());

    expect(current().symmetry).toMatchObject({ order: 2, plane: "xw" });
    expect(document.getElementById("panelTitle")?.textContent).toBe(
      "4D IFS Fractal",
    );
    expect(
      document.getElementById("viewControls")?.classList.contains("hidden"),
    ).toBe(false);
  });

  it("reflects the twist into its slider and label, showing 0 for an absent twist", () => {
    const ui = new Ui(document);
    const slider = document.getElementById(
      "symmetryTwistSlider",
    ) as HTMLInputElement;
    const label = document.getElementById("symmetryTwistLabel");

    ui.updateLabels({
      ...initialState(true),
      symmetry: { order: 6, plane: "xy", twist: 2 },
    });
    expect(slider.value).toBe("2");
    expect(label?.textContent).toBe("2");

    // An absent twist is the stored form of 0 (see setSymmetryTwist).
    ui.updateLabels({
      ...initialState(true),
      symmetry: { order: 6, plane: "xy" },
    });
    expect(slider.value).toBe("0");
    expect(label?.textContent).toBe("0");
  });

  it("applies the order slider's value to state.symmetry.order on input", () => {
    const { handlers, current } = scalarHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);

    const slider = document.getElementById(
      "symmetryOrderSlider",
    ) as HTMLInputElement;
    slider.value = "6";
    slider.dispatchEvent(new Event("input"));

    expect(current().symmetry.order).toBe(6);
  });

  it("applies the selected plane to state.symmetry.plane on change", () => {
    const { handlers, current } = scalarHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);

    const select = document.getElementById(
      "symmetryPlane",
    ) as HTMLSelectElement;
    select.value = "yz";
    select.dispatchEvent(new Event("change"));

    expect(current().symmetry.plane).toBe("yz");
  });

  it("applies the twist slider's value to state.symmetry.twist through its clamping reducer", () => {
    // Order 4 first, so the reducer's own order-1 cap is what the assertion
    // exercises: the slider's static 0..11 range never clamps for it.
    const { handlers, current } = scalarHandlers(
      setSymmetryOrder(initialState(true), 4),
    );
    const ui = new Ui(document);
    ui.bind(handlers);

    const slider = document.getElementById(
      "symmetryTwistSlider",
    ) as HTMLInputElement;
    slider.value = "2";
    slider.dispatchEvent(new Event("input"));
    expect(current().symmetry.twist).toBe(2);

    // Out of range for the CURRENT order: setSymmetryTwist caps at
    // order - 1, the single source of twist clamping (the slider max stays
    // static at MAX_SYMMETRY_ORDER - 1).
    slider.value = "9";
    slider.dispatchEvent(new Event("input"));
    expect(current().symmetry.twist).toBe(3);
  });

  it.each([
    ["flame", "postFlame"],
    ["solid", "postVoxel"],
  ] as const)(
    "routes a live Symmetry edit from the visible %s inspector to its worker channel",
    (renderMode, worker) => {
      let state: AppState = { ...initialState(true), renderMode };
      const ui = new Ui(document);
      const effects = symmetryEffects();
      const onScalarControl = vi.fn(
        (spec: ScalarControlSpec, raw: string | boolean | number) => {
          const previous = state;
          state = applyScalarControl(state, spec, raw);
          ui.updateLabels(state);
          spec.effect?.(state, effects.fx, previous);
        },
      );
      ui.bind({ ...noopHandlers(), onScalarControl });
      ui.updateLabels(state);

      expect(
        document
          .getElementById("symmetrySection")
          ?.classList.contains("hidden"),
      ).toBe(false);
      const slider = document.getElementById(
        "symmetryOrderSlider",
      ) as HTMLInputElement;
      slider.value = "4";
      slider.dispatchEvent(new Event("input"));

      const command = { type: "setSymmetry", order: 4, plane: "xz", twist: 0 };
      expect(onScalarControl).toHaveBeenCalledWith(
        expect.objectContaining({ id: "symmetryOrderSlider" }),
        "4",
      );
      expect(state.symmetry.order).toBe(4);
      expect(effects[worker]).toHaveBeenCalledWith(command);
      expect(effects.refreshSurfaceEligibility).toHaveBeenCalledTimes(1);
    },
  );

  it("refreshes a visible Surface refusal immediately when a Symmetry edit crosses the eligibility gate", () => {
    let state: AppState = {
      ...initialState(true),
      renderMode: "surface",
      transforms: mandelbulbClassic(),
      symmetry: { order: 1, plane: "xz" },
    };
    const ui = new Ui(document);
    const refreshEligibility = (): void => {
      const result = deriveSurfaceEligibility(
        state.transforms,
        state.finalTransform ?? null,
        state.symmetry,
        { computeAvailable: true },
        state.schedule ?? null,
        state.shapeTrap ?? null,
      );
      ui.setSurfaceEligibility(
        result.status,
        result.note,
        result.kind,
        result.recovery ?? null,
      );
    };
    const effects = symmetryEffects(refreshEligibility);
    ui.bind({
      ...noopHandlers(),
      onScalarControl: (spec, raw) => {
        const previous = state;
        state = applyScalarControl(state, spec, raw);
        ui.updateLabels(state);
        spec.effect?.(state, effects.fx, previous);
      },
    });
    ui.updateLabels(state);
    refreshEligibility();

    const surfaceButton = document.getElementById(
      "modeSurfaceBtn",
    ) as HTMLButtonElement;
    const symmetrySection = document.getElementById(
      "symmetrySection",
    ) as HTMLDetailsElement;
    // Surface is the inspected renderer, but the shared scene editor is the
    // section the user opened to make the live edit.
    (
      document.getElementById("surfaceColorSection") as HTMLDetailsElement
    ).open = false;
    symmetrySection.open = true;
    symmetrySection.dispatchEvent(new Event("toggle"));
    expect(surfaceButton.disabled).toBe(false);
    expect(surfaceButton.title).toContain("Mandelbulb render");

    const slider = document.getElementById(
      "symmetryOrderSlider",
    ) as HTMLInputElement;
    slider.value = "2";
    slider.dispatchEvent(new Event("input"));

    expect(state.renderMode).toBe("surface");
    expect(symmetrySection.open).toBe(true);
    expect(symmetrySection.classList.contains("hidden")).toBe(false);
    expect(effects.refreshSurfaceEligibility).toHaveBeenCalledTimes(1);
    expect(surfaceButton.disabled).toBe(true);
    expect(surfaceButton.title).toMatch(/^Surface render unavailable: /);
    expect(surfaceButton.title).not.toContain("Mandelbulb render");
  });
});

describe("Ui finite tiling controls", () => {
  function el(id: string): HTMLElement {
    return document.getElementById(id) as HTMLElement;
  }

  it("keeps authored status and explicit timing visible in every render mode", () => {
    const ui = new Ui(document);
    const tiled = setTiling(initialState(true), { group: "b3" });
    const section = el("tilingSection");
    ui.setPointCount(100, {
      availability: "active",
      kind: "finite",
      fill: "complete",
      requested: 100,
      attempts: 1,
      accepted: 1,
      candidateTests: 0,
    });
    ui.setFlameTilingOutcome({ availability: "active", kind: "finite" });
    ui.setSolidTilingStatus({
      status: "active",
      application: "material-live",
      resolved: resolveTiling({ group: "a3" })!,
      originVisibleRadius: 1,
      note: null,
    });

    for (const renderMode of ["points", "flame", "solid", "surface"] as const) {
      ui.updateLabels({ ...tiled, renderMode });
      expect(section.classList.contains("hidden"), renderMode).toBe(false);
      expect(el("tilingTimingHint").textContent, renderMode).toContain(
        renderMode === "points"
          ? "regenerate Points automatically"
          : renderMode === "flame"
            ? "restart Flame from the same seed and frozen view"
            : renderMode === "surface"
              ? "restart Surface"
              : "Tiling edits are live in 3D Solid",
      );
      expect(el("tilingNote").textContent, renderMode).toContain(
        renderMode === "surface"
          ? "Active in Surface"
          : renderMode === "points"
            ? "Active in Points"
            : renderMode === "flame"
              ? "Active in Flame"
              : "Active in 3D Solid",
      );
    }
  });

  it("reads the Solid status for active, refused, off, and 4D resolutions", () => {
    const ui = new Ui(document);
    const solid = (tiling: TilingSpec) =>
      ({
        ...setTiling(initialState(true), tiling),
        renderMode: "solid",
      }) as const;
    const active = {
      status: "active" as const,
      application: "material-live" as const,
      resolved: resolveTiling({ group: "a3" })!,
      originVisibleRadius: 1,
      note: null,
    };

    ui.setSolidTilingStatus(active);
    ui.updateLabels(solid({ group: "a3" }));
    expect(el("tilingNote").textContent).toMatch(
      /Active in 3D Solid.*reflected copies render through the canonical density volume/i,
    );
    expect(el("tilingTimingHint").textContent).toMatch(
      /edits are live in 3D Solid/i,
    );

    ui.setSolidTilingStatus({
      ...active,
      resolved: resolveTiling({ kind: "lattice", cellScale: 1.5 }, 1),
    });
    ui.updateLabels(solid({ kind: "lattice", cellScale: 1.5 }));
    expect(el("tilingNote").textContent).toMatch(
      /Active in 3D Solid.*mirrors in x and z at the cell scale above/i,
    );

    ui.setSolidTilingStatus({
      status: "refused",
      application: "material-live",
      resolved: null,
      originVisibleRadius: null,
      note: "Solid tiling is unavailable with Balloon; turn Balloon off.",
    });
    ui.updateLabels(solid({ group: "a3" }));
    expect(el("tilingNote").textContent).toMatch(
      /Unavailable in Solid.*turn Balloon off/i,
    );

    ui.setSolidTilingStatus({
      status: "off",
      application: "material-live",
      resolved: null,
      originVisibleRadius: null,
      note: null,
    });
    ui.updateLabels(solid({ group: "a3" }));
    expect(el("tilingNote").textContent).toMatch(
      /Solid renders the original attractor.*tiling is off/i,
    );

    // A 4D document with a matching group uses worker-baked pre-projection
    // images and discloses its restart timing.
    ui.setSolidTilingStatus({
      status: "active",
      application: "worker-baked",
      resolved: resolveTiling({ group: "a4" })!,
      originVisibleRadius: 1,
      note: null,
    });
    ui.updateLabels({
      ...setTiling(
        { ...initialState(true), transforms: nonFlatTransforms() },
        { group: "a4" },
      ),
      renderMode: "solid",
    });
    expect(el("tilingNote").textContent).toMatch(
      /Active in 4D Solid.*baked into density before projection/i,
    );
    expect(el("tilingTimingHint").textContent).toMatch(
      /restart the 4D Solid worker/i,
    );

    // The 4D lattice arm discloses its measured copy-detail cost: the volume
    // spans the same 10R presentation window every renderer draws, so each
    // copy resolves coarser here than in Points, Flame or Surface.
    ui.setSolidTilingStatus({
      status: "active",
      application: "worker-baked",
      resolved: resolveTiling({ kind: "lattice", cellScale: 1.5 }, 1),
      originVisibleRadius: 1,
      note: null,
    });
    ui.updateLabels({
      ...setTiling(
        { ...initialState(true), transforms: nonFlatTransforms() },
        { kind: "lattice", cellScale: 1.5 },
      ),
      renderMode: "solid",
    });
    expect(el("tilingNote").textContent).toMatch(
      /Active in 4D Solid.*baked into density before projection.*copies resolve coarser than in the other renderers/i,
    );

    // A dimensionality-changing symmetry edit is authored while the active
    // Solid session deliberately keeps its entry worker/frame. Timing must
    // describe that session arm, not the newer document dimensionality.
    ui.setSolidTilingStatus(active);
    ui.updateLabels({
      ...setTiling(
        { ...initialState(true), transforms: nonFlatTransforms() },
        { group: "a4" },
      ),
      renderMode: "solid",
    });
    expect(el("tilingTimingHint").textContent).toMatch(
      /keeps its entry dimension.*after Points regeneration and renderer re-entry/i,
    );
    expect(el("tilingNote").textContent).toMatch(
      /Held in 3D Solid.*authored changes apply after Points regeneration and renderer re-entry/i,
    );

    ui.setSolidTilingStatus({
      status: "active",
      application: "worker-baked",
      resolved: resolveTiling({ group: "a4" })!,
      originVisibleRadius: 1,
      note: null,
    });
    ui.updateLabels(solid({ group: "a3" }));
    expect(el("tilingTimingHint").textContent).toMatch(
      /keeps its entry dimension.*after Points regeneration and renderer re-entry/i,
    );
    expect(el("tilingNote").textContent).toMatch(
      /Held in 4D Solid.*authored changes apply after Points regeneration and renderer re-entry/i,
    );

    ui.setSolidTilingStatus({
      status: "refused",
      application: "material-live",
      resolved: null,
      originVisibleRadius: null,
      note: "Solid tiling is unavailable with Balloon; turn Balloon off.",
    });
    ui.updateLabels({
      ...setTiling(
        { ...initialState(true), transforms: nonFlatTransforms() },
        { group: "a4" },
      ),
      renderMode: "solid",
    });
    expect(el("tilingNote").textContent).toMatch(/Held in 3D Solid/i);
  });

  it("distinguishes Flame preparation, applying edits, refusal, and active results", () => {
    const ui = new Ui(document);
    const flame = {
      ...setTiling(initialState(true), { group: "a3" }),
      renderMode: "flame" as const,
    };

    ui.updateLabels(flame);
    expect(el("tilingNote").textContent).toMatch(/Preparing in Flame/i);

    ui.setFlameTilingOutcome(undefined, true);
    ui.updateLabels(flame);
    expect(el("tilingNote").textContent).toMatch(
      /Preparing in Flame.*same seed and frozen view/i,
    );

    ui.setFlameTilingOutcome({ availability: "active", kind: "finite" });
    ui.updateLabels(flame);
    expect(el("tilingNote").textContent).toMatch(
      /Active in Flame.*multiplicity-correct weighted density/i,
    );

    // An omitted outcome on a pending edit retains the landed result only as
    // the association needed to say this is an application, not first prep.
    ui.setFlameTilingOutcome(undefined, true);
    ui.updateLabels(flame);
    expect(el("tilingNote").textContent).toMatch(
      /Applying in Flame.*same seed and frozen view/i,
    );

    ui.setFlameTilingOutcome({
      availability: "refused",
      note: "Forward escape debris is not the rendered set.",
    });
    ui.updateLabels(flame);
    expect(el("tilingNote").textContent).toMatch(
      /Unavailable in Flame.*Forward escape debris/i,
    );

    ui.setFlameTilingOutcome({ availability: "off" });
    ui.updateLabels(flame);
    expect(el("tilingNote").textContent).toMatch(
      /Applying in Flame.*worker's untiled result.*same seed and frozen view/i,
    );
  });

  it.each([
    [
      setTiling(
        { ...initialState(true), transforms: nonFlatTransforms() },
        { group: "a4" },
      ),
      { availability: "active", kind: "finite" },
      /raw reflected images.*frozen rotor and soft slice/i,
    ],
    [
      setTiling(
        { ...initialState(true), transforms: nonFlatTransforms() },
        { kind: "lattice", cellScale: 1.5 },
      ),
      { availability: "active", kind: "lattice" },
      /raw lattice images.*frozen rotor and soft slice/i,
    ],
  ] satisfies ReadonlyArray<[AppState, FlameTilingOutcome, RegExp]>)(
    "describes 4D Flame tiling as raw-image rotor and soft-slice reduction %#",
    (state, outcome, wording) => {
      const ui = new Ui(document);
      ui.setFlameTilingOutcome(outcome);
      ui.updateLabels({ ...state, renderMode: "flame" });

      expect(el("tilingNote").textContent).toContain("Active in Flame");
      expect(el("tilingNote").textContent).toMatch(wording);
      expect(el("tilingNote").textContent).not.toMatch(/zero-thickness/i);
    },
  );

  it("names every consumer of the Off state", () => {
    const ui = new Ui(document);
    ui.updateLabels(initialState(true));

    expect(el("tilingNote").textContent).toBe(
      "Off — Points, Flame, Solid, and Surface render the original attractor once.",
    );
  });

  it("offers exactly the fixed finite groups and the analytic clip subset", () => {
    const ui = new Ui(document);
    ui.updateLabels(setTiling(initialState(true), { group: "a3" }));
    const group = el("tilingGroup") as HTMLSelectElement;
    const clip = el("tilingClip") as HTMLSelectElement;

    expect(Array.from(group.options).map((option) => option.value)).toEqual([
      "a3",
      "b3",
      "h3",
      "a4",
      "b4",
      "f4",
    ]);
    // Only the analytic catalog entries are offered: the mesh-backed ones
    // would be selectable-but-always-ineligible (the tiling clip path
    // refuses mesh clips), so every offered value can actually enter
    // Surface.
    expect(Array.from(clip.options).map((option) => option.value)).toEqual([
      "",
      ...BUNDLED_TILING_CLIP_SHAPES.map((entry) => entry.kind),
      "authored",
    ]);
    expect(document.getElementById("tilingCellScale")).toBeNull();

    const explainer =
      el("tilingSection")
        .querySelector(".panel-explainer")
        ?.textContent?.replace(/\s+/g, " ") ?? "";
    expect(explainer).toMatch(/group.*fixed chamber/i);
    expect(explainer).toMatch(/clip.*without reshaping.*chamber/i);
  });

  it("shows the lattice arm rows and hides the group row for a lattice block", () => {
    const ui = new Ui(document);
    const latticeState = setTiling(initialState(true), {
      kind: "lattice",
      cellScale: 1.8,
    });
    ui.setPointCount(80, {
      availability: "active",
      kind: "lattice",
      fill: "complete",
      requested: 80,
      attempts: 97,
      accepted: 97,
      candidateTests: 97,
    });
    ui.updateLabels(latticeState);
    expect(el("tilingControls").classList.contains("hidden")).toBe(false);
    expect(el("tilingGroupRow").classList.contains("hidden")).toBe(true);
    expect(el("tilingCellScaleRow").classList.contains("hidden")).toBe(false);
    expect((el("tilingKind") as HTMLSelectElement).value).toBe("lattice");
    expect(el("tilingNote").textContent).toContain("Active in Points");
    // In a live Surface session the lattice hint discloses the live edit.
    ui.updateLabels({ ...latticeState, renderMode: "surface" });
    expect(el("tilingTimingHint").textContent).toContain("live");
    // The finite arm's rows come back with a finite block.
    ui.updateLabels(setTiling(initialState(true), { group: "b3" }));
    expect(el("tilingGroupRow").classList.contains("hidden")).toBe(false);
    expect(el("tilingCellScaleRow").classList.contains("hidden")).toBe(true);
    expect((el("tilingKind") as HTMLSelectElement).value).toBe("reflection");
    // Off hides everything and restores the off note.
    ui.updateLabels(initialState(true));
    expect(el("tilingControls").classList.contains("hidden")).toBe(true);
    expect(el("tilingNote").textContent).toContain("Off");
  });

  it("repaints Points fill, refusal, and stale outcomes after each landed result", () => {
    const ui = new Ui(document);
    const points = {
      ...setTiling(initialState(true), { group: "b3" }),
      renderMode: "points" as const,
    };
    const active = (fill: "complete" | "underfilled" | "empty") =>
      ({
        availability: "active",
        kind: "finite",
        fill,
        requested: 100,
        attempts: fill === "complete" ? 1 : 800,
        accepted: fill === "empty" ? 0 : 2,
        candidateTests: 0,
      }) satisfies PointTilingOutcome;

    // updateLabels may run before a worker result lands; the later main call
    // stores the outcome, and the next label sync must repaint this note.
    ui.updateLabels(points);
    expect(el("tilingNote").textContent).toMatch(/Awaiting regeneration/i);

    for (const [fill, count] of [
      ["complete", 100],
      ["underfilled", 73],
      ["empty", 0],
    ] as const) {
      ui.setPointCount(count, active(fill));
      ui.updateLabels(points);
      expect(el("tilingNote").textContent).toContain("Active in Points");
      expect(el("tilingNote").textContent).toContain(fill);
      if (fill === "underfilled") {
        expect(el("tilingNote").textContent).toMatch(/budget was exhausted/i);
      }
      if (fill === "empty") {
        expect(el("tilingNote").textContent).toMatch(/no canonical source/i);
      }
    }

    ui.setPointCount(73, {
      availability: "refused",
      note: "Forward escape debris is not the rendered set.",
    });
    ui.updateLabels(points);
    expect(el("tilingNote").textContent).toMatch(
      /Unavailable in Points.*Forward escape debris/i,
    );

    ui.setPointCount(100, active("complete"), false);
    ui.updateLabels(points);
    expect(el("tilingNote").textContent).toMatch(
      /Awaiting regeneration.*earlier point-cloud result.*latest request runs/i,
    );

    ui.updateLabels({ ...points, autoUpdate: false });
    expect(el("tilingTimingHint").textContent).toMatch(
      /Auto-update is off.*use Regenerate/i,
    );
    expect(el("tilingNote").textContent).toMatch(
      /Stale Points result.*use Regenerate/i,
    );
  });

  it("discloses a manually removed tiling while the old tiled cloud remains", () => {
    const ui = new Ui(document);
    ui.setPointCount(100, {
      availability: "active",
      kind: "finite",
      fill: "complete",
      requested: 100,
      attempts: 1,
      accepted: 1,
      candidateTests: 0,
    });
    // Preserve the actually displayed active outcome while only changing its
    // association bit, as main.ts does when an authored edit occurs.
    ui.setPointCount(
      100,
      {
        availability: "active",
        kind: "finite",
        fill: "complete",
        requested: 100,
        attempts: 1,
        accepted: 1,
        candidateTests: 0,
      },
      false,
    );

    ui.updateLabels({ ...initialState(true), autoUpdate: false });

    expect(el("tilingNote").textContent).toMatch(
      /Off is authored.*still shows the earlier tiled cloud.*use Regenerate/i,
    );
  });

  it("disables the other dimension's groups without deleting a mismatched authored choice", () => {
    const ui = new Ui(document);
    const group = el("tilingGroup") as HTMLSelectElement;

    ui.updateLabels(setTiling(initialState(true), { group: "a3" }));
    expect(
      Array.from(group.options)
        .filter((option) => option.disabled)
        .map((option) => option.value),
    ).toEqual(["a4", "b4", "f4"]);

    ui.updateLabels(
      setTiling(
        { ...initialState(true), transforms: nonFlatTransforms() },
        { group: "a3" },
      ),
    );
    expect(group.value).toBe("a3");
    expect(group.disabled).toBe(false);
    expect((el("tilingClip") as HTMLSelectElement).disabled).toBe(false);
    expect(el("tilingNote").textContent).toMatch(
      /A3 is a 3D group.*document is 4D.*Choose a group under 4D/,
    );
    expect(
      Array.from(group.options)
        .filter((option) => option.disabled)
        .map((option) => option.value),
    ).toEqual(["a3", "b3", "h3"]);
  });

  it("places adjacent recovery reasons for illegal combinations", () => {
    const ui = new Ui(document);
    const lattice = setTiling(initialState(true), {
      kind: "lattice",
      cellScale: 1.5,
    });
    const states: ReadonlyArray<[AppState, RegExp, boolean]> = [
      [
        { ...lattice, balloonEcho: true },
        /Unavailable with Balloon.*turn Balloon off/i,
        true,
      ],
      [
        setTiling(initialState(true), {
          group: "a3",
          clip: {
            parts: [
              {
                primitive: { kind: "mesh", meshId: "star-prism-v1" },
                combine: "union",
              },
            ],
          },
        }),
        /clips must be analytic.*Choose None/i,
        false,
      ],
    ];

    for (const [state, reason, detailsDisabled] of states) {
      ui.updateLabels(state);
      expect(el("tilingNote").textContent).toMatch(reason);
      expect((el("tilingGroup") as HTMLSelectElement).disabled).toBe(
        detailsDisabled,
      );
      expect((el("tilingClip") as HTMLSelectElement).disabled).toBe(
        detailsDisabled,
      );
      expect((el("tilingEnabledCheckbox") as HTMLInputElement).disabled).toBe(
        false,
      );
    }
  });

  it("keeps every lattice detail dormant across a Balloon conflict", () => {
    const ui = new Ui(document);
    const base = setTiling(initialState(true), {
      kind: "lattice",
      cellScale: 1.5,
    });
    const outcome: PointTilingOutcome = {
      availability: "active",
      kind: "lattice",
      fill: "complete",
      requested: 100,
      attempts: 1,
      accepted: 1,
      candidateTests: 1,
    };

    ui.setPointCount(100, outcome, false);
    ui.updateLabels({ ...base, balloonEcho: true });
    expect((el("tilingKind") as HTMLSelectElement).disabled).toBe(false);
    expect((el("tilingCellScaleSlider") as HTMLInputElement).disabled).toBe(
      true,
    );
    expect((el("tilingClip") as HTMLSelectElement).disabled).toBe(true);
    expect((el("tilingEnabledCheckbox") as HTMLInputElement).disabled).toBe(
      false,
    );
    expect(el("tilingNote").textContent).toContain("Balloon");
    expect(el("tilingNote").textContent).toMatch(/earlier tiled cloud/i);
    expect(el("tilingNote").textContent).toMatch(/stays dormant/i);
  });

  it("discloses Balloon waiting on a held lattice when finite reflections are authored", () => {
    const ui = new Ui(document);
    ui.setPointCount(
      100,
      {
        availability: "active",
        kind: "lattice",
        fill: "complete",
        requested: 100,
        attempts: 100,
        accepted: 100,
        candidateTests: 100,
      },
      false,
    );
    const state = {
      ...setTiling(initialState(true), { group: "a3" }),
      autoUpdate: false,
      balloonEcho: true,
    };
    ui.updateLabels(state);
    expect(el("balloonNote").textContent).toMatch(
      /Balloon stays dormant.*lattice.*Regenerate/,
    );
    expect(el("balloonNote").classList.contains("hidden")).toBe(false);
    expect((el("balloonEchoCheckbox") as HTMLInputElement).disabled).toBe(
      false,
    );
    ui.setPointCount(100, {
      availability: "active",
      kind: "finite",
      fill: "complete",
      requested: 100,
      attempts: 100,
      accepted: 100,
      candidateTests: 100,
    });
    ui.updateLabels(state);
    expect(el("balloonNote").classList.contains("hidden")).toBe(true);
  });

  it("announces the refusal that actually disables details in combined invalid states", () => {
    const ui = new Ui(document);
    const wrongDimensionWithBalloon = setTiling(
      {
        ...initialState(true),
        transforms: nonFlatTransforms(),
        balloonEcho: true,
      },
      { group: "a3" },
    );
    ui.updateLabels(wrongDimensionWithBalloon);
    expect((el("tilingGroup") as HTMLSelectElement).disabled).toBe(false);
    expect((el("tilingClip") as HTMLSelectElement).disabled).toBe(false);
    expect(el("tilingNote").textContent).toMatch(
      /A3 is a 3D group.*document is 4D.*Choose a group under 4D/,
    );

    const meshWithSymmetry = setTiling(
      { ...initialState(true), symmetry: { order: 2, plane: "xz" } },
      {
        group: "a3",
        clip: {
          parts: [
            {
              primitive: { kind: "mesh", meshId: "star-prism-v1" },
              combine: "union",
            },
          ],
        },
      },
    );
    ui.updateLabels(meshWithSymmetry);
    expect((el("tilingGroup") as HTMLSelectElement).disabled).toBe(false);
    expect((el("tilingClip") as HTMLSelectElement).disabled).toBe(false);
    expect(el("tilingNote").textContent).toMatch(
      /clips must be analytic.*Choose None/i,
    );
  });

  it("keeps finite and lattice tiling editable alongside 3D and w-plane symmetry", () => {
    const ui = new Ui(document);
    for (const fourD of [false, true]) {
      for (const lattice of [false, true]) {
        const tiling: TilingSpec = lattice
          ? { kind: "lattice", cellScale: 1.5 }
          : { group: fourD ? "a4" : "a3" };
        const state = setTiling(
          {
            ...initialState(true),
            symmetry: fourD
              ? { order: 3, plane: "xw", twist: 1 }
              : { order: 3, plane: "xz" },
          },
          tiling,
        );
        for (const renderMode of [
          "points",
          "flame",
          "solid",
          "surface",
        ] as const) {
          ui.updateLabels({ ...state, renderMode });
          for (const id of [
            "tilingKind",
            "tilingGroup",
            "tilingClip",
            "tilingCellScaleSlider",
          ]) {
            expect(
              (el(id) as HTMLInputElement).disabled,
              `${renderMode}: ${id}`,
            ).toBe(false);
          }
          expect(el("tilingNote").textContent).not.toMatch(
            /Unavailable with Symmetry/i,
          );
          const group = el("tilingGroup") as HTMLSelectElement;
          expect(
            Array.from(group.options).find(
              (option) => option.value === (fourD ? "a4" : "a3"),
            )?.disabled,
          ).toBe(false);
        }
      }
    }
  });

  it("announces the adjacent status and timing from every tiling input", () => {
    new Ui(document);
    const section = el("tilingSection");
    expect(section.querySelector(":scope > summary")?.textContent).toBe(
      "Space tiling",
    );
    expect(el("tilingNote").getAttribute("role")).toBe("status");
    expect(el("tilingNote").getAttribute("aria-live")).toBe("polite");
    for (const id of [
      "tilingEnabledCheckbox",
      "tilingKind",
      "tilingGroup",
      "tilingCellScaleSlider",
      "tilingClip",
    ]) {
      const describedby = el(id).getAttribute("aria-describedby");
      // The exact-numeric companion appends its own error id to the
      // slider's description; every other row carries exactly the hint +
      // the note.
      expect(describedby).toContain("tilingTimingHint tilingNote");
      if (id !== "tilingCellScaleSlider") {
        expect(describedby).toBe("tilingTimingHint tilingNote");
      }
    }
  });
});

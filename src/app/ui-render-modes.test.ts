// @vitest-environment jsdom
import { Ui } from "./ui";
import type { PointTilingOutcome } from "../chaos/point-tiling-outcome";
import { initialState } from "./state-initial";
import { POINT_COUNT_DETENTS } from "./state-params";
import { setSurfaceLighting } from "./state-renderers";
import { setTiling } from "./state-subjects";
import { DEFAULT_SURFACE_LIGHTING } from "../look/surface-lighting";
import { defaultTransforms } from "../examples/presets-flakes";
import {
  usePanelMarkup,
  nonFlatTransforms,
  noopHandlers,
  scalarHandlers,
} from "./ui-panel.fixture";

usePanelMarkup();

describe("Ui point size slider", () => {
  it("applies the slider's value to state.pointSize on input", () => {
    const { handlers, current } = scalarHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);

    const slider = document.getElementById(
      "pointSizeSlider",
    ) as HTMLInputElement;
    slider.value = "1.75";
    slider.dispatchEvent(new Event("input"));

    expect(current().pointSize).toBe(1.75);
  });
});

describe("Ui Points Quality budget", () => {
  it("keeps a non-detent saved count in the label while snapping only the thumb", () => {
    const ui = new Ui(document);
    ui.updateLabels({ ...initialState(true), numPoints: 37_000 });

    expect(document.getElementById("numPointsLabel")?.textContent).toBe(
      "37,000",
    );
    expect(
      (document.getElementById("numPointsSlider") as HTMLInputElement).value,
    ).toBe("5");
  });

  it("applies a point-count detent index on input", () => {
    const { handlers, current } = scalarHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    const slider = document.getElementById(
      "numPointsSlider",
    ) as HTMLInputElement;

    slider.value = "8";
    slider.dispatchEvent(new Event("input"));

    expect(current().numPoints).toBe(POINT_COUNT_DETENTS[8]);
  });
});

describe("Ui glow brightness slider", () => {
  function glowBrightnessRow(): HTMLElement {
    return document.getElementById("glowBrightnessRow") as HTMLElement;
  }

  it("is hidden while the render style is not glow", () => {
    const ui = new Ui(document);
    ui.updateLabels({ ...initialState(true), renderStyle: "depthFade" });
    expect(glowBrightnessRow().classList.contains("hidden")).toBe(true);
  });

  it("is shown while the render style is glow", () => {
    const ui = new Ui(document);
    ui.updateLabels({ ...initialState(true), renderStyle: "glow" });
    expect(glowBrightnessRow().classList.contains("hidden")).toBe(false);
  });
});

describe("Ui.setPointCount", () => {
  it("formats the count with a 'pts' suffix", () => {
    const ui = new Ui(document);
    ui.setPointCount(100000);
    expect(document.getElementById("pointCount")?.textContent).toBe(
      `${(100000).toLocaleString()} pts`,
    );
  });

  it.each([
    ["complete", 100],
    ["underfilled", 73],
    ["empty", 0],
  ] as const)(
    "formats an active %s tiled result as displayed/requested",
    (fill, count) => {
      const ui = new Ui(document);
      const outcome: PointTilingOutcome = {
        availability: "active",
        kind: "finite",
        fill,
        requested: 100,
        attempts: 8,
        accepted: 3,
        candidateTests: 0,
      };
      ui.setPointCount(count, outcome);
      expect(document.getElementById("pointCount")?.textContent).toBe(
        `${count.toLocaleString()} / ${(100).toLocaleString()} pts · ${fill}`,
      );
    },
  );

  it("keeps a refused result on the historical count label", () => {
    const ui = new Ui(document);
    ui.setPointCount(73, {
      availability: "refused",
      note: "This document is not a point-sampled IFS.",
    });
    expect(document.getElementById("pointCount")?.textContent).toBe(
      `${(73).toLocaleString()} pts`,
    );
  });

  it("shows replay progress without replacing the landed tiling outcome", () => {
    const ui = new Ui(document);
    const state = setTiling(initialState(true), { group: "a3" });
    ui.setPointCount(73, {
      availability: "active",
      kind: "finite",
      fill: "underfilled",
      requested: 100,
      attempts: 800,
      accepted: 73,
      candidateTests: 0,
    });

    ui.setReplayPointCount(12);
    expect(document.getElementById("pointCount")?.textContent).toBe("12 pts");
    ui.updateLabels(state);

    expect(document.getElementById("tilingNote")?.textContent).toMatch(
      /Active in Points.*73 \/ 100 pts.*underfilled/i,
    );
  });
});

describe("Ui render mode switch", () => {
  function modeBtn(
    mode: "points" | "flame" | "solid" | "surface",
  ): HTMLButtonElement {
    const id = {
      points: "modePointsBtn",
      flame: "modeFlameBtn",
      solid: "modeSolidBtn",
      surface: "modeSurfaceBtn",
    }[mode];
    return document.getElementById(id) as HTMLButtonElement;
  }
  function renderModeSwitch(): HTMLElement {
    return document.getElementById("renderModeSwitch") as HTMLElement;
  }

  it("switches the session-only Points layout and exposes four labeled panes", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.updateLabels(initialState(true));

    const single = document.getElementById(
      "pointsSingleViewBtn",
    ) as HTMLButtonElement;
    const four = document.getElementById(
      "pointsFourViewBtn",
    ) as HTMLButtonElement;
    const grid = document.getElementById("pointsViewGrid") as HTMLElement;
    const parallelControls = document.getElementById(
      "pointsParallelViewsControls",
    ) as HTMLElement;
    const parallel = document.getElementById(
      "pointsParallelViewsToggle",
    ) as HTMLInputElement;
    expect(single.getAttribute("aria-pressed")).toBe("true");
    expect(grid.classList.contains("hidden")).toBe(true);
    expect(parallelControls.classList.contains("hidden")).toBe(true);

    four.click();

    expect(handlers.onPointsViewLayout).toHaveBeenCalledWith("four");
    expect(four.getAttribute("aria-pressed")).toBe("true");
    expect(single.getAttribute("aria-pressed")).toBe("false");
    expect(grid.classList.contains("hidden")).toBe(false);
    expect(parallelControls.classList.contains("hidden")).toBe(false);
    expect(document.body.classList.contains("points-four-view")).toBe(true);
    expect(
      Array.from(grid.querySelectorAll(".points-view-label"), (label) =>
        label.textContent?.trim(),
      ),
    ).toEqual(["+X · YZ", "+Y · XZ", "+Z · XY", "Current · adjustable"]);

    parallel.click();
    expect(parallel.checked).toBe(true);
    expect(handlers.onPointsAxisProjection).toHaveBeenCalledWith("parallel");

    parallel.click();
    expect(parallel.checked).toBe(false);
    expect(handlers.onPointsAxisProjection).toHaveBeenLastCalledWith(
      "perspective",
    );

    single.click();
    expect(handlers.onPointsViewLayout).toHaveBeenLastCalledWith("single");
    expect(grid.classList.contains("hidden")).toBe(true);
    expect(parallelControls.classList.contains("hidden")).toBe(true);
    expect(document.body.classList.contains("points-four-view")).toBe(false);
  });

  it("keeps the four-view choice dormant through another renderer", () => {
    const ui = new Ui(document);
    ui.setPointsViewLayout("four");
    ui.setPointsAxisProjection("parallel");
    const grid = document.getElementById("pointsViewGrid") as HTMLElement;
    const row = document.getElementById("pointsLayoutRow") as HTMLElement;
    const controls = document.getElementById(
      "pointsParallelViewsControls",
    ) as HTMLElement;
    const toggle = document.getElementById(
      "pointsParallelViewsToggle",
    ) as HTMLInputElement;

    ui.updateLabels({ ...initialState(true), renderMode: "flame" });
    expect(row.classList.contains("hidden")).toBe(true);
    expect(grid.classList.contains("hidden")).toBe(true);
    expect(controls.classList.contains("hidden")).toBe(true);

    ui.updateLabels(initialState(true));
    expect(row.classList.contains("hidden")).toBe(false);
    expect(grid.classList.contains("hidden")).toBe(false);
    expect(controls.classList.contains("hidden")).toBe(false);
    expect(toggle.checked).toBe(true);
    expect(document.getElementById("helpText")?.textContent).toContain(
      "Axis views: fixed · parallel",
    );
    expect(
      document
        .getElementById("pointsFourViewBtn")
        ?.getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("keeps four-view inspection in 4D while disclosing panel-only transform editing", () => {
    const ui = new Ui(document);
    ui.setPointsViewLayout("four");
    ui.updateLabels({
      ...initialState(true),
      transforms: nonFlatTransforms(),
      selectedTransform: 0,
    });

    expect(
      document.getElementById("pointsLayoutRow")?.classList.contains("hidden"),
    ).toBe(false);
    expect(
      document.getElementById("pointsViewGrid")?.classList.contains("hidden"),
    ).toBe(false);
    expect(
      document.getElementById("pointsParallelViewsNote")?.textContent,
    ).toContain("projected 4D scene");
    expect(document.getElementById("helpText")?.textContent).toContain(
      "Axis views: fixed",
    );
    expect(document.getElementById("helpText")?.textContent).toContain(
      "Current:",
    );
    expect(document.getElementById("helpText")?.textContent).not.toContain(
      "Any pane",
    );
  });

  it("describes transform gestures as available in every flat placement pane", () => {
    const ui = new Ui(document);
    ui.setPointsViewLayout("four");
    ui.updateLabels({ ...initialState(true), selectedTransform: 0 });

    expect(document.getElementById("helpText")?.textContent).toContain(
      "Any pane: drag to move",
    );
  });
  const POINT_CONTEXTUAL_SECTION_IDS = [
    "cloudSection",
    "colorSection",
    "pointsDepthSection",
  ] as const;
  const SHARED_SCENE_WORKFLOW_SECTION_IDS = [
    "transformsSection",
    "xaosSection",
    "scheduleSection",
    "presetSection",
  ] as const;
  const FLAME_SECTION_IDS = ["flameToneSection", "flameBlurSection"] as const;
  const SOLID_SECTION_IDS = [
    "solidColorSection",
    "solidSurfaceSection",
    "solidLightingSection",
  ] as const;
  const SURFACE_SECTION_IDS = [
    "surfaceColorSection",
    "surfaceCondensationSection",
    "surfaceTrapSection",
    "surfaceDepthSection",
  ] as const;
  const SURFACE_ALWAYS_SECTION_IDS = [
    "surfaceColorSection",
    "surfaceDepthSection",
  ] as const;
  const QUALITY_CONTROL_IDS = {
    points: "pointsQualityControls",
    flame: "flameQualityControls",
    solid: "solidQualityControls",
    surface: "surfaceQualityControls",
  } as const;

  function expectSectionsHidden(ids: readonly string[], hidden: boolean): void {
    for (const id of ids) {
      expect(byId(id).classList.contains("hidden"), id).toBe(hidden);
    }
  }

  function expectQualityMode(active: keyof typeof QUALITY_CONTROL_IDS): void {
    expect(byId("rendererQualitySection").classList.contains("hidden")).toBe(
      false,
    );
    for (const [mode, id] of Object.entries(QUALITY_CONTROL_IDS)) {
      expect(byId(id).classList.contains("hidden"), id).toBe(mode !== active);
    }
    expect(byId("performanceSection").classList.contains("hidden")).toBe(false);
    expect(byId("adaptiveResolutionRow").classList.contains("hidden")).toBe(
      active !== "points" && active !== "solid",
    );
  }

  it("fires onRenderMode with the flame mode when the flame segment is clicked", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    modeBtn("flame").click();
    expect(handlers.onRenderMode).toHaveBeenCalledWith("flame");
  });

  it("toasts the gate reason when a disabled Surface segment is tapped", () => {
    // The adjacent note is persistent; pointer events are still dispatched
    // for disabled controls, so touch gets the reason as a supplemental toast.
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.setSurfaceEligibility("ineligible", "map 1 uses variations");
    modeBtn("surface").dispatchEvent(
      new Event("pointerdown", { bubbles: true }),
    );
    const toast = document.getElementById("toast") as HTMLElement;
    expect(toast.classList.contains("hidden")).toBe(false);
    expect(toast.textContent).toContain("map 1 uses variations");
  });

  it("stays silent on pointerdown while the Surface segment is enabled", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.setSurfaceEligibility("eligible", null);
    modeBtn("surface").dispatchEvent(
      new Event("pointerdown", { bubbles: true }),
    );
    const toast = document.getElementById("toast") as HTMLElement;
    expect(toast.classList.contains("hidden")).toBe(true);
  });

  // The owner's red line: the strip between the mode switch and Undo/Redo
  // carries no prose. The one permitted resident is the recovery button —
  // a labeled control, revealed only for a remediable refusal.
  it("keeps the red line: no prose between the mode switch and Undo/Redo", () => {
    const stop = document.getElementById("undoRedoRow")!;
    const between: Element[] = [];
    let node = document.getElementById("renderModeSwitch")!.nextElementSibling;
    while (node && node !== stop) {
      between.push(node);
      node = node.nextElementSibling;
    }
    expect(
      between.map((el) => el.id || el.tagName),
      "only the recovery button may live between the mode switch and Undo/Redo",
    ).toEqual(["surfaceEligibilityRecoveryBtn"]);
  });

  it("discloses ineligible and degraded Surface routes on the button tooltip, then clears", () => {
    const ui = new Ui(document);
    ui.updateLabels(initialState(true));
    const surfaceStatus = document.getElementById(
      "surfaceStatus",
    ) as HTMLElement;
    const normalTitle = "Sphere-traced surface of the attractor";

    expect(surfaceStatus.classList.contains("hidden")).toBe(true);

    ui.setSurfaceEligibility("ineligible", "map 1 uses variations");
    expect(modeBtn("surface").disabled).toBe(true);
    expect(modeBtn("surface").title).toBe(
      "Surface render unavailable: map 1 uses variations",
    );

    const degraded =
      "Mandelbulb render: Surface will march the forward-orbit object.";
    ui.setSurfaceEligibility("degraded", degraded);
    expect(modeBtn("surface").disabled).toBe(false);
    expect(modeBtn("surface").title).toBe(degraded);

    ui.setSurfaceEligibility("eligible", null);
    expect(modeBtn("surface").disabled).toBe(false);
    expect(modeBtn("surface").title).toBe(normalTitle);
  });

  it("keeps the ineligible refusal persistent across a render-mode round-trip, not only as a toast", () => {
    // The refused-entry bounce's trace: the transient toast names the reason
    // once, and the PERSISTENT tooltip — re-derived from the same document on
    // every refresh, whatever render mode the app returns to — must still
    // carry the refusal after the mode has left and come back. The owner's
    // 'the edit is silently ignored' reading is what this pin exists to
    // keep impossible: a bounce always leaves its reason on the button.
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.updateLabels(initialState(true));
    ui.updateLabels({ ...initialState(true), renderMode: "surface" });

    ui.setSurfaceEligibility(
      "ineligible",
      "Sphere inversion: glass uses a zero-thickness slice",
    );
    expect(modeBtn("surface").title).toContain("zero-thickness slice");

    // The bounce's own path: exit to points, then refresh in the returned
    // mode (deactivate → refreshUi → refreshSurfaceEligibility), then a
    // Surface re-entry attempt. The refusal rides every refresh because it
    // is document-derived, not session-derived.
    ui.updateLabels(initialState(true));
    ui.setSurfaceEligibility(
      "ineligible",
      "Sphere inversion: glass uses a zero-thickness slice",
    );
    expect(modeBtn("surface").title).toBe(
      "Surface render unavailable: Sphere inversion: glass uses a zero-thickness slice",
    );
    expect(modeBtn("surface").disabled).toBe(true);

    // And the toast — the transient channel — still names it for touch.
    modeBtn("surface").dispatchEvent(
      new Event("pointerdown", { bubbles: true }),
    );
    const toast = document.getElementById("toast") as HTMLElement;
    expect(toast.textContent).toContain("zero-thickness slice");
  });

  it.each([
    ["ineligible", "map 1 uses variations"],
    ["degraded", "marched conservatively"],
  ] as const)(
    "does not rewrite an unchanged %s Surface tooltip",
    (status, detail) => {
      const ui = new Ui(document);
      const button = modeBtn("surface");
      ui.setSurfaceEligibility(status, detail);
      const observer = new MutationObserver(() => undefined);
      observer.observe(button, {
        attributes: true,
        attributeFilter: ["title"],
      });

      ui.setSurfaceEligibility(status, detail);

      expect(observer.takeRecords()).toHaveLength(0);
      observer.disconnect();
    },
  );

  it("fires onRenderMode with the solid mode when the solid segment is clicked", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    modeBtn("solid").click();
    expect(handlers.onRenderMode).toHaveBeenCalledWith("solid");
  });

  it("fires onRenderMode with the surface mode when the surface segment is clicked", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    modeBtn("surface").click();
    expect(handlers.onRenderMode).toHaveBeenCalledWith("surface");
  });

  // Fires even for the segment that's already active (index.html boots with
  // Points pressed) — the click listener carries no active-mode guard.
  it("fires onRenderMode with the points mode when the points segment is clicked", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    modeBtn("points").click();
    expect(handlers.onRenderMode).toHaveBeenCalledWith("points");
  });

  function byId(id: string): HTMLElement {
    return document.getElementById(id) as HTMLElement;
  }

  it("shows the flame controls and marks the flame segment active", () => {
    const ui = new Ui(document);
    ui.updateLabels({ ...initialState(true), renderMode: "flame" });

    expectSectionsHidden(POINT_CONTEXTUAL_SECTION_IDS, true);
    expectSectionsHidden(SHARED_SCENE_WORKFLOW_SECTION_IDS, false);
    expectSectionsHidden(FLAME_SECTION_IDS, false);
    expectSectionsHidden(SOLID_SECTION_IDS, true);
    expectSectionsHidden(SURFACE_SECTION_IDS, true);
    expectQualityMode("flame");
    expect(byId("undoRedoRow").classList.contains("hidden")).toBe(false);
    expect(byId("flameStatus").classList.contains("hidden")).toBe(false);
    expect(byId("solidStatus").classList.contains("hidden")).toBe(true);
    expect(modeBtn("flame").classList.contains("active")).toBe(true);
    expect(modeBtn("flame").getAttribute("aria-pressed")).toBe("true");
    expect(modeBtn("points").getAttribute("aria-pressed")).toBe("false");
  });

  it("shows the solid controls and marks the solid segment active", () => {
    const ui = new Ui(document);
    ui.updateLabels({ ...initialState(true), renderMode: "solid" });

    expectSectionsHidden(POINT_CONTEXTUAL_SECTION_IDS, true);
    expectSectionsHidden(SHARED_SCENE_WORKFLOW_SECTION_IDS, false);
    expectSectionsHidden(SOLID_SECTION_IDS, false);
    expectSectionsHidden(FLAME_SECTION_IDS, true);
    expectSectionsHidden(SURFACE_SECTION_IDS, true);
    expectQualityMode("solid");
    expect(byId("undoRedoRow").classList.contains("hidden")).toBe(false);
    expect(byId("solidStatus").classList.contains("hidden")).toBe(false);
    expect(byId("flameStatus").classList.contains("hidden")).toBe(true);
    expect(modeBtn("solid").classList.contains("active")).toBe(true);
    expect(modeBtn("solid").getAttribute("aria-pressed")).toBe("true");
  });

  it("shows the surface controls and marks the surface segment active", () => {
    const ui = new Ui(document);
    ui.updateLabels({ ...initialState(true), renderMode: "surface" });

    expectSectionsHidden(POINT_CONTEXTUAL_SECTION_IDS, true);
    expectSectionsHidden(SHARED_SCENE_WORKFLOW_SECTION_IDS, false);
    expectSectionsHidden(SURFACE_ALWAYS_SECTION_IDS, false);
    expect(
      byId("surfaceCondensationSection").classList.contains("hidden"),
    ).toBe(true);
    expect(byId("surfaceTrapSection").classList.contains("hidden")).toBe(true);
    expectSectionsHidden(FLAME_SECTION_IDS, true);
    expectSectionsHidden(SOLID_SECTION_IDS, true);
    expectQualityMode("surface");
    expect(byId("undoRedoRow").classList.contains("hidden")).toBe(false);
    expect(byId("surfaceStatus").classList.contains("hidden")).toBe(false);
    expect(byId("flameStatus").classList.contains("hidden")).toBe(true);
    expect(byId("solidStatus").classList.contains("hidden")).toBe(true);
    expect(modeBtn("surface").classList.contains("active")).toBe(true);
    expect(modeBtn("surface").getAttribute("aria-pressed")).toBe("true");
  });

  it("describes only the active renderer's immediate editing consequences", () => {
    const ui = new Ui(document);

    ui.updateLabels({ ...initialState(true), renderMode: "flame" });
    expect(byId("transformTimingHint").textContent).toBe(
      "Flame restarts after geometry changes settle.",
    );
    expect(byId("colorSection").classList.contains("hidden")).toBe(true);
    expect(byId("flameToneSection").querySelector("summary")?.textContent).toBe(
      "Scene color",
    );
    expect(byId("balloonTimingHint").textContent).toBe(
      "Changes restart Flame.",
    );
    expect(byId("captureSizeTimingHint").textContent).toBe(
      "Changing size restarts Flame at the new dimensions; motion clips use it too.",
    );

    ui.updateLabels({
      ...initialState(true),
      transforms: nonFlatTransforms(),
      renderMode: "solid",
    });
    expect(byId("transformTimingHint").textContent).toBe(
      "Geometry changes apply next time you enter Solid.",
    );
    expect(byId("scheduleEditHint").textContent).toContain(
      "Changes apply next time you enter Solid.",
    );

    const surface = initialState(true);
    ui.updateLabels({
      ...surface,
      renderMode: "surface",
      surface: { ...surface.surface, colorSource: "height" },
    });
    expect(byId("transformTimingHint").textContent).toContain(
      "restart Surface",
    );
    expect(byId("colorSection").classList.contains("hidden")).toBe(true);
    expect(byId("surfaceColorSection").classList.contains("hidden")).toBe(
      false,
    );
    expect(byId("balloonTimingHint").textContent).toContain(
      "size and tint stay live",
    );
  });

  it.each([
    ["flat", defaultTransforms()],
    ["non-flat", nonFlatTransforms()],
  ] as const)(
    "preserves the shared Transforms selection and both accordion levels through every renderer for a %s document",
    (_dimension, transforms) => {
      const ui = new Ui(document);
      ui.bind(noopHandlers());
      const selected = Math.min(1, transforms.length - 1);
      const section = byId("transformsSection") as HTMLDetailsElement;
      (byId("presetSection") as HTMLDetailsElement).open = false;
      section.open = true;
      section.dispatchEvent(new Event("toggle"));
      ui.renderTransformList([...transforms], selected, null);
      ui.renderTransformEditor(
        transforms[selected],
        selected,
        transforms.length,
      );

      const finish = Array.from(
        document.querySelectorAll<HTMLDetailsElement>(
          "#transformEditor details.editor-group",
        ),
      ).find(
        (group) => group.querySelector("summary")?.textContent === "Finish",
      );
      if (!finish) throw new Error("No Finish editor group");
      finish.open = true;
      finish.dispatchEvent(new Event("toggle"));

      for (const renderMode of [
        "points",
        "flame",
        "solid",
        "surface",
      ] as const) {
        ui.updateLabels({
          ...initialState(true),
          transforms: [...transforms],
          selectedTransform: selected,
          renderMode,
        });
        // Mirrors main.ts's refreshUi: neither rebuilding the list nor syncing
        // a stable editor target may erase either disclosure choice.
        ui.renderTransformList([...transforms], selected, null);
        ui.renderTransformEditor(
          transforms[selected],
          selected,
          transforms.length,
        );

        expect(section.classList.contains("hidden"), renderMode).toBe(false);
        expect(section.open, renderMode).toBe(true);
        expect(
          document.querySelector(
            "#transformList .transform-btn[aria-pressed='true'] .name",
          )?.textContent,
          renderMode,
        ).toBe(`Transform ${selected + 1}`);
        expect(
          document.querySelector("#transformEditor .editor-title")?.textContent,
          renderMode,
        ).toBe(`Edit Transform ${selected + 1}`);
        expect(finish.open, renderMode).toBe(true);
      }

      expect(byId("transformTimingHint").textContent).toMatch(
        /restart Surface/,
      );
    },
  );

  it.each([
    ["flat", defaultTransforms()],
    ["non-flat", nonFlatTransforms()],
  ] as const)(
    "shows exactly one renderer-owned Scene color section for a %s document",
    (_dimension, transforms) => {
      const ui = new Ui(document);
      const colorSectionByMode = {
        points: "colorSection",
        flame: "flameToneSection",
        solid: "solidColorSection",
        surface: "surfaceColorSection",
      } as const;

      for (const renderMode of [
        "points",
        "flame",
        "solid",
        "surface",
      ] as const) {
        ui.updateLabels({
          ...initialState(true),
          renderMode,
          transforms: [...transforms],
        });

        for (const [owner, sectionId] of Object.entries(colorSectionByMode)) {
          const section = byId(sectionId);
          expect(
            section.classList.contains("hidden"),
            `${renderMode} must ${owner === renderMode ? "show" : "hide"} #${sectionId}`,
          ).toBe(owner !== renderMode);
          expect(section.querySelector("summary")?.textContent).toBe(
            "Scene color",
          );
        }
        expect(
          Array.from(
            document.querySelectorAll<HTMLDetailsElement>(
              "details.panel-section:not(.hidden)",
            ),
          ).filter(
            (section) =>
              section.querySelector(":scope > summary")?.textContent ===
              "Scene color",
          ),
          renderMode,
        ).toHaveLength(1);
        expect(
          document.querySelectorAll("details.panel-section.hidden[open]"),
          renderMode,
        ).toHaveLength(0);
      }
    },
  );

  it.each([
    ["flat", defaultTransforms()],
    ["non-flat", nonFlatTransforms()],
  ] as const)(
    "shows the active %s Color selector in Points",
    (dimension, transforms) => {
      const ui = new Ui(document);
      ui.updateLabels({
        ...initialState(true),
        transforms: [...transforms],
      });
      expect(byId("colorSection").classList.contains("hidden")).toBe(false);
      expect(byId("colorModeRow").classList.contains("hidden")).toBe(false);
      expect((byId("colorMode") as HTMLSelectElement).disabled).toBe(
        dimension === "non-flat",
      );
      expect(byId("fourDColorRow").classList.contains("hidden")).toBe(
        dimension === "flat",
      );
    },
  );

  it.each([
    ["flat", defaultTransforms()],
    ["non-flat", nonFlatTransforms()],
  ] as const)(
    "keeps the one shared Symmetry editor visible in every renderer for a %s document",
    (_dimension, transforms) => {
      const ui = new Ui(document);
      const symmetry = byId("symmetrySection");
      const inputs = Array.from(
        symmetry.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
          "input, select",
        ),
      );

      expect(document.querySelectorAll("#symmetrySection")).toHaveLength(1);
      expect(symmetry.parentElement).toBe(byId("panelSections"));
      for (const renderMode of [
        "points",
        "flame",
        "solid",
        "surface",
      ] as const) {
        ui.updateLabels({
          ...initialState(true),
          renderMode,
          transforms: [...transforms],
        });

        expect(
          symmetry.classList.contains("hidden"),
          `${renderMode} must expose Symmetry`,
        ).toBe(false);
        expect(
          inputs.every((input) => !input.disabled),
          `${renderMode} must keep Symmetry editable`,
        ).toBe(true);
      }
    },
  );

  it("keeps shared Atmosphere stable and gates the separate Points Depth section", () => {
    const ui = new Ui(document);
    const state = initialState(true);
    const atmosphere = byId("atmosphereSection");
    const depth = byId("pointsDepthSection");

    expect(atmosphere.parentElement).toBe(byId("panelSections"));
    expect(depth.parentElement).toBe(byId("panelSections"));
    expect(document.querySelectorAll("#pointsDepthSection")).toHaveLength(1);
    expect(document.querySelectorAll("#renderStyleRow")).toHaveLength(1);
    expect(document.querySelectorAll("#fourDDepthFadeRow")).toHaveLength(1);
    expect(document.querySelectorAll("#glowBrightnessRow")).toHaveLength(1);
    expect(
      atmosphere.querySelector(":scope > summary")?.nextElementSibling,
    ).toBe(byId("backgroundRow"));

    ui.updateLabels({ ...state, renderMode: "surface" });
    expect(atmosphere.classList.contains("hidden")).toBe(false);
    expect(byId("scheduleSection").classList.contains("hidden")).toBe(false);
    expect(depth.classList.contains("hidden")).toBe(true);
    expect(byId("backgroundRow").classList.contains("hidden")).toBe(false);
    expect(byId("fogControls").classList.contains("hidden")).toBe(false);

    ui.updateLabels({ ...state, renderMode: "solid" });
    expect(atmosphere.classList.contains("hidden")).toBe(false);
    expect(depth.classList.contains("hidden")).toBe(true);
    expect(byId("fogControls").classList.contains("hidden")).toBe(false);

    ui.updateLabels({ ...state, renderMode: "flame" });
    expect(atmosphere.classList.contains("hidden")).toBe(false);
    expect(depth.classList.contains("hidden")).toBe(true);
    expect(byId("backgroundRow").classList.contains("hidden")).toBe(false);
    expect(byId("fogControls").classList.contains("hidden")).toBe(false);

    ui.updateLabels(state);
    expect(byId("scheduleSection").classList.contains("hidden")).toBe(false);
    expect(depth.classList.contains("hidden")).toBe(false);
    expect(byId("fogControls").classList.contains("hidden")).toBe(false);
  });

  it("shows the explorer and marks the points segment active by default", () => {
    const ui = new Ui(document);
    ui.updateLabels(initialState(true));

    expectSectionsHidden(POINT_CONTEXTUAL_SECTION_IDS, false);
    expectSectionsHidden(FLAME_SECTION_IDS, true);
    expectSectionsHidden(SOLID_SECTION_IDS, true);
    expectSectionsHidden(SURFACE_SECTION_IDS, true);
    expectQualityMode("points");
    expect(byId("undoRedoRow").classList.contains("hidden")).toBe(false);
    expect(byId("flameStatus").classList.contains("hidden")).toBe(true);
    expect(byId("solidStatus").classList.contains("hidden")).toBe(true);
    expect(modeBtn("points").classList.contains("active")).toBe(true);
    expect(modeBtn("points").getAttribute("aria-pressed")).toBe("true");
  });

  // The accordion reads correctly only if nothing floats between section
  // headers: content wedged between two collapsed <summary> rows looks like
  // the open content of the section above it. So one semantic strip owns all
  // top-level sections and nothing else — shared Undo/Redo and each mode's
  // status text live above it, right after the render-mode switch.
  it("keeps every top-level section in one strip after all floating blocks", () => {
    expect(document.querySelectorAll("#panel > .section-strip")).toHaveLength(
      1,
    );
    const strip = byId("panelSections");
    const children = Array.from(strip.children);
    expect(children).toEqual([
      ...document.querySelectorAll("#panel details.panel-section"),
    ]);
    for (const child of children) {
      expect(
        child.matches("details.panel-section"),
        `#panelSections > ${child.tagName.toLowerCase()} is not a panel section`,
      ).toBe(true);
    }

    for (const floatingId of [
      "undoRedoRow",
      "flameStatus",
      "solidStatus",
      "surfaceStatus",
    ]) {
      const position = byId(floatingId).compareDocumentPosition(strip);
      expect(
        position & Node.DOCUMENT_POSITION_FOLLOWING,
        `#${floatingId} must precede the accordion`,
      ).toBeTruthy();
    }
    expect(byId("surfaceStatus").contains(byId("surfacePreviewToggle"))).toBe(
      false,
    );
    expect(
      byId("rendererQualitySection").contains(byId("surfacePreviewToggle")),
    ).toBe(true);
  });

  // The refactor's whole point: the segmented control itself is never hidden
  // by updateLabels, so flame<->solid is a direct switch rather than a
  // round-trip through Points.
  it("keeps the segmented control usable during a render, for a direct flame<->solid switch", () => {
    const ui = new Ui(document);
    ui.updateLabels({ ...initialState(true), renderMode: "flame" });

    expect(renderModeSwitch().classList.contains("hidden")).toBe(false);
    expect(document.body.contains(modeBtn("solid"))).toBe(true);
    expect(modeBtn("solid").disabled).toBe(false);
  });
});

describe("Ui continuous zoom", () => {
  it("arms the saved-view mode, reveals its status, and routes reset", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    const toggle = document.getElementById(
      "continuousZoomToggle",
    ) as HTMLInputElement;

    toggle.click();
    expect(handlers.onContinuousZoomToggle).toHaveBeenCalledWith(true);
    expect(
      document
        .getElementById("continuousZoomControls")!
        .classList.contains("hidden"),
    ).toBe(false);

    ui.setContinuousZoom(true, "Zoom 128× · detail depth 42/256");
    expect(document.getElementById("continuousZoomStatus")!.textContent).toBe(
      "Zoom 128× · detail depth 42/256",
    );
    (
      document.getElementById("continuousZoomResetBtn") as HTMLButtonElement
    ).click();
    expect(handlers.onContinuousZoomReset).toHaveBeenCalledTimes(1);
  });

  it("refuses a fresh start in frozen Flame but keeps an active mode exit-capable", () => {
    const ui = new Ui(document);
    const toggle = document.getElementById(
      "continuousZoomToggle",
    ) as HTMLInputElement;
    const flame = { ...initialState(true), renderMode: "flame" as const };

    ui.updateLabels(flame);
    expect(toggle.disabled).toBe(true);
    expect(
      document
        .getElementById("continuousZoomUnavailableNote")!
        .classList.contains("hidden"),
    ).toBe(false);

    ui.setContinuousZoom(true, "Zoom 32× · camera frozen");
    expect(toggle.disabled).toBe(false);
    ui.updateLabels(flame);
    expect(
      document.getElementById("viewControls")!.classList.contains("hidden"),
    ).toBe(false);
    ui.setContinuousZoom(false, "Zoom 1× · camera frozen");
    expect(
      document.getElementById("viewControls")!.classList.contains("hidden"),
    ).toBe(true);
  });
});

describe("Ui.setSoftwareRendererNote", () => {
  function note(): HTMLElement | null {
    return document.getElementById("softwareRendererNote");
  }

  it("starts empty, rendered (never .hidden)", () => {
    new Ui(document);
    expect(note()?.textContent).toBe("");
    expect(note()?.classList.contains("hidden")).toBe(false);
  });

  it("shows the text, keeping the warning-tier class", () => {
    const ui = new Ui(document);
    ui.setSoftwareRendererNote(
      "Software rendering (SwiftShader) — expect low performance.",
    );
    expect(note()?.classList.contains("flame-note")).toBe(true);
    expect(note()?.textContent).toBe(
      "Software rendering (SwiftShader) — expect low performance.",
    );
  });

  it("clears back to empty text on null, the element staying rendered", () => {
    const ui = new Ui(document);
    ui.setSoftwareRendererNote("Software rendering (SwiftShader).");
    ui.setSoftwareRendererNote(null);
    expect(note()?.textContent).toBe("");
    expect(note()?.classList.contains("hidden")).toBe(false);
  });
});

describe("Ui independent renderer lighting", () => {
  it.each([
    [
      "solid",
      "solidLightingSection",
      "solidLightingDisclosure",
      ["only Solid", "apply immediately"],
    ],
  ] as const)(
    "puts the %s disclosure first in its contextual Lighting section",
    (renderMode, sectionId, disclosureId, phrases) => {
      const ui = new Ui(document);
      ui.updateLabels({ ...initialState(true), renderMode });
      const section = document.getElementById(sectionId) as HTMLDetailsElement;
      const disclosure = document.getElementById(disclosureId) as HTMLElement;

      expect(section.classList.contains("hidden")).toBe(false);
      expect(section.querySelector("summary")?.nextElementSibling).toBe(
        disclosure,
      );
      expect(disclosure.classList.contains("hidden")).toBe(false);
      const disclosureText = disclosure.textContent?.replace(/\s+/g, " ");
      for (const phrase of phrases) {
        expect(disclosureText).toContain(phrase);
      }
    },
  );

  it("shows the Surface renderer lighting group inside the merged Lighting section", () => {
    const ui = new Ui(document);
    ui.updateLabels({ ...initialState(true), renderMode: "surface" });
    const group = document.getElementById(
      "surfaceRendererLightingGroup",
    ) as HTMLElement;
    const disclosure = document.getElementById(
      "surfaceLightingDisclosure",
    ) as HTMLElement;
    expect(group.classList.contains("hidden")).toBe(false);
    expect(group.contains(disclosure)).toBe(true);
    const disclosureText = disclosure.textContent?.replace(/\s+/g, " ");
    expect(disclosureText).toContain("apply immediately");
  });

  it("shows the classic light's rows in Points only while no lights are placed", () => {
    const ui = new Ui(document);
    const group = document.getElementById(
      "surfaceRendererLightingGroup",
    ) as HTMLElement;
    const classic = { ...initialState(true), renderMode: "points" as const };

    ui.updateLabels(classic);
    expect(group.classList.contains("hidden")).toBe(false);
    expect(
      document.getElementById("surfaceLightingDisclosure")?.textContent,
    ).toBe("Surface uses this light until you place your own.");

    ui.updateLabels(setSurfaceLighting(classic, DEFAULT_SURFACE_LIGHTING));
    expect(group.classList.contains("hidden")).toBe(true);
  });

  it("restores divergent Solid and Surface lighting across mode switches", () => {
    const ui = new Ui(document);
    const state = {
      ...initialState(true),
      solid: {
        ...initialState(true).solid,
        lightAzimuth: -45,
        lightElevation: 70,
        ambient: 0.2,
      },
      surface: {
        ...initialState(true).surface,
        lightAzimuth: 95,
        lightElevation: 30,
        ambient: 0.65,
        envLight: 0.8,
      },
    };
    const value = (id: string): string =>
      (document.getElementById(id) as HTMLInputElement).value;

    ui.updateLabels({ ...state, renderMode: "solid" });
    expect(value("solidLightAzimuthSlider")).toBe("-45");
    expect(value("solidLightElevationSlider")).toBe("70");
    expect(value("solidAmbientSlider")).toBe("0.2");
    expect(
      document
        .getElementById("surfaceRendererLightingGroup")
        ?.classList.contains("hidden"),
    ).toBe(true);

    ui.updateLabels({ ...state, renderMode: "surface" });
    expect(value("surfaceLightAzimuthSlider")).toBe("95");
    expect(value("surfaceLightElevationSlider")).toBe("30");
    expect(value("surfaceAmbientSlider")).toBe("0.65");
    expect(value("surfaceEnvLightSlider")).toBe("0.8");
    expect(
      document
        .getElementById("solidLightingSection")
        ?.classList.contains("hidden"),
    ).toBe(true);

    ui.updateLabels({ ...state, renderMode: "solid" });
    expect(value("solidLightAzimuthSlider")).toBe("-45");
    expect(value("solidAmbientSlider")).toBe("0.2");
  });
});

describe("Ui automatic-motion controls", () => {
  function el(id: string): HTMLElement {
    return document.getElementById(id) as HTMLElement;
  }

  it("hides the contextual speed row and fires the one handler when automatic motion is toggled off", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    const toggle = el("autoMotionToggle") as HTMLInputElement;

    toggle.checked = false;
    toggle.dispatchEvent(new Event("change"));

    expect(handlers.onAutoMotionToggle).toHaveBeenCalledWith(false);
    expect(el("autoOrbitRow").classList.contains("hidden")).toBe(true);
  });

  it("fires onAutoOrbitSpeedInput with the slider's numeric value and updates the label", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    const slider = el("autoOrbitSpeedSlider") as HTMLInputElement;

    slider.value = "2.5";
    slider.dispatchEvent(new Event("input"));

    expect(handlers.onAutoOrbitSpeedInput).toHaveBeenCalledWith(2.5);
    expect(el("autoOrbitSpeedLabel").textContent).toBe("2.5×");
  });

  it("resetAutoOrbitSpeed resets only the orbit slider to 1.0×", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    const slider = el("autoOrbitSpeedSlider") as HTMLInputElement;
    slider.value = "2.5";
    slider.dispatchEvent(new Event("input"));

    ui.resetAutoOrbitSpeed();

    expect(slider.value).toBe("1");
    expect(el("autoOrbitSpeedLabel").textContent).toBe("1.0×");
  });

  it("keeps one checkbox while switching the contextual speed row between 3D and 4D", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    const toggle = el("autoMotionToggle") as HTMLInputElement;

    ui.updateLabels(initialState(true));
    expect(toggle.checked).toBe(true);
    expect(el("autoOrbitRow").classList.contains("hidden")).toBe(false);
    expect(el("fourDTumbleRow").classList.contains("hidden")).toBe(true);

    ui.updateLabels({ ...initialState(true), transforms: nonFlatTransforms() });
    expect(document.querySelectorAll("#autoMotionToggle")).toHaveLength(1);
    expect(toggle.checked).toBe(true);
    expect(el("autoOrbitRow").classList.contains("hidden")).toBe(true);
    expect(el("fourDTumbleRow").classList.contains("hidden")).toBe(false);
  });

  it("uses the same checkbox and handler in 4D", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.updateLabels({ ...initialState(true), transforms: nonFlatTransforms() });
    const toggle = el("autoMotionToggle") as HTMLInputElement;

    toggle.checked = false;
    toggle.dispatchEvent(new Event("change"));

    expect(handlers.onAutoMotionToggle).toHaveBeenCalledWith(false);
    expect(el("fourDTumbleRow").classList.contains("hidden")).toBe(true);
  });

  it("fires onFourDTumbleSpeedInput with the slider's numeric value and updates the label", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    const slider = el("fourDTumbleSpeedSlider") as HTMLInputElement;

    slider.value = "2.5";
    slider.dispatchEvent(new Event("input"));

    expect(handlers.onFourDTumbleSpeedInput).toHaveBeenCalledWith(2.5);
    expect(el("fourDTumbleSpeedLabel").textContent).toBe("2.5×");
  });

  it("resetFourDTumbleSpeed resets only the tumble slider and active help state", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    const slider = el("fourDTumbleSpeedSlider") as HTMLInputElement;
    slider.value = "2.5";
    slider.dispatchEvent(new Event("input"));

    ui.resetFourDTumbleSpeed(true);

    expect(slider.value).toBe("1");
    expect(el("fourDTumbleSpeedLabel").textContent).toBe("1.0×");
  });

  it("setAutoMotionToggle changes the shared checkbox without resetting either speed", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    const toggle = el("autoMotionToggle") as HTMLInputElement;
    const orbit = el("autoOrbitSpeedSlider") as HTMLInputElement;
    const tumble = el("fourDTumbleSpeedSlider") as HTMLInputElement;
    orbit.value = "2.5";
    tumble.value = "2.5";

    ui.setAutoMotionToggle(false);

    expect(toggle.checked).toBe(false);
    expect(orbit.value).toBe("2.5");
    expect(tumble.value).toBe("2.5");
  });
});

describe("Ui light markers switch", () => {
  const byId = (id: string) => document.getElementById(id) as HTMLInputElement;

  it.each([
    ["points", true],
    ["flame", true],
    ["solid", false],
    ["surface", false],
  ] as const)("in %s mode its row is hidden: %s", (renderMode, hidden) => {
    const ui = new Ui(document);

    ui.updateLabels({ ...initialState(true), renderMode });

    expect(byId("lightMarkersRow").classList.contains("hidden")).toBe(hidden);
  });

  it("ships off, and reports the checkbox as it moves", () => {
    const ui = new Ui(document);
    const handlers = noopHandlers();
    ui.bind(handlers);
    expect(byId("lightMarkersToggle").checked).toBe(false);

    byId("lightMarkersToggle").click();

    expect(handlers.onLightMarkersToggle).toHaveBeenCalledWith(true);
  });
});

describe("Ui choice of the renderer a link opens in", () => {
  const byId = (id: string) => document.getElementById(id) as HTMLInputElement;
  const row = () => byId("linkRendererRow");

  it.each([
    ["flame", "Link opens in Flame"],
    ["solid", "Link opens in Solid"],
    ["surface", "Link opens in Surface"],
    ["glass", "Link opens in Glass"],
  ] as const)("names the renderer on screen (%s)", (renderMode, label) => {
    const ui = new Ui(document);

    ui.updateLabels({ ...initialState(true), renderMode });

    expect(row().classList.contains("hidden")).toBe(false);
    expect(byId("linkRendererLabel").textContent).toBe(label);
  });

  it("is no choice in Points, where every link opens", () => {
    const ui = new Ui(document);

    ui.updateLabels(initialState(true));

    expect(row().classList.contains("hidden")).toBe(true);
  });

  it("ships off, and reports the checkbox as it moves", () => {
    const ui = new Ui(document);
    const handlers = noopHandlers();
    ui.bind(handlers);
    expect(byId("linkRendererToggle").checked).toBe(false);

    byId("linkRendererToggle").click();

    expect(handlers.onLinkRendererToggle).toHaveBeenCalledWith(true);
  });

  it("takes the stored choice without reporting it", () => {
    const ui = new Ui(document);
    const handlers = noopHandlers();
    ui.bind(handlers);

    ui.setLinkRendererToggle(true);

    expect(byId("linkRendererToggle").checked).toBe(true);
    expect(handlers.onLinkRendererToggle).not.toHaveBeenCalled();
  });

  it("is off limits with the link itself", () => {
    const ui = new Ui(document);

    ui.setPortableLinkSharingAvailable(false);
    expect(byId("linkRendererToggle").disabled).toBe(true);

    ui.setPortableLinkSharingAvailable(true);
    expect(byId("linkRendererToggle").disabled).toBe(false);
  });
});

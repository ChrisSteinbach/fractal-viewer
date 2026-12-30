// @vitest-environment jsdom
import { Ui } from "./ui";
import { initialState } from "./state-initial";
import { defaultTransforms } from "../fractal/presets-flakes";
import type { Transform } from "../fractal/types";
import {
  usePanelMarkup,
  editorReadout,
  editorSlider,
  mirrorButton,
  nonFlatTransforms,
  noopHandlers,
  scalarHandlers,
} from "./ui-panel.fixture";

usePanelMarkup();

// The collapsed "4D" group: the single UI that can create or edit a
// transform's optional `w` extension (see fractal/types.ts's WExtension).
describe("Ui 4D group", () => {
  const flat: Transform = {
    id: 0,
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [0.5, 0.5, 0.5],
  };

  function fourDDetails(): HTMLDetailsElement {
    // Every editor group is a <details>, so this has to name the one it
    // wants rather than take the first.
    const details = [
      ...document.querySelectorAll<HTMLDetailsElement>(
        "#transformEditor details",
      ),
    ].find((d) => d.querySelector("summary")?.textContent === "4D");
    if (!details) throw new Error("No 4D <details> group in the editor");
    return details;
  }

  it("renders closed for a transform with no w block", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformEditor(flat, 0, 1);
    expect(fourDDetails().open).toBe(false);
  });

  it("renders open for a transform that already has a w block", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformEditor({ ...flat, w: { position: 0.5 } }, 0, 1);
    expect(fourDDetails().open).toBe(true);
  });

  it("gives the final transform's editor the 4D group too", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformEditor(flat, "final", 1);
    expect(document.querySelector("#transformEditor details")).not.toBeNull();
  });

  it("emits a w of exactly { position } when Position W moves, with no other fields materialized", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(flat, 0, 1);

    const positionW = editorSlider("Position W");
    positionW.value = "0.75";
    positionW.dispatchEvent(new Event("input"));

    const geometry = vi.mocked(handlers.onTransformGeometry).mock.calls[0][1];
    expect(geometry.w).toStrictEqual({ position: 0.75 });
  });

  it("keeps an explicit zero present rather than pruning it", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor({ ...flat, w: { position: 0.5 } }, 0, 1);

    const positionW = editorSlider("Position W");
    positionW.value = "0";
    positionW.dispatchEvent(new Event("input"));

    const geometry = vi.mocked(handlers.onTransformGeometry).mock.calls[0][1];
    expect(geometry.w).toStrictEqual({ position: 0 });
  });

  it("converts a Rotation W slider from degrees to radians and leaves w.scale absent", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(flat, 0, 1);

    const rotationXW = editorSlider("Rotation XW");
    rotationXW.value = "90";
    rotationXW.dispatchEvent(new Event("input"));

    const geometry = vi.mocked(handlers.onTransformGeometry).mock.calls[0][1];
    expect(geometry.w?.rotation?.xw).toBeCloseTo(Math.PI / 2);
    expect(geometry.w?.rotation?.yw).toBeUndefined();
    expect(geometry.w?.scale).toBeUndefined();
  });

  it("writes an explicit Shear W field sparsely, alongside no rotation", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(flat, 0, 1);

    const shearXW = editorSlider("Shear XW");
    shearXW.value = "1.2";
    shearXW.dispatchEvent(new Event("input"));

    const geometry = vi.mocked(handlers.onTransformGeometry).mock.calls[0][1];
    expect(geometry.w).toStrictEqual({ shear: { xw: 1.2 } });
  });

  it("shows the derived mean scale with an auto marker until Scale W is moved", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformEditor({ ...flat, scale: [0.2, 0.5, 0.8] }, 0, 1);

    // (0.2 + 0.5 + 0.8) / 3 = 0.5
    expect(editorSlider("Scale W").value).toBe("0.5");
    expect(editorReadout("Scale W").textContent).toBe("0.50 (auto)");
  });

  it.each([{ auto: 1.8, refused: 1.7, accepted: 1.5, arrow: "ArrowDown" }])(
    "keeps automatic W=$auto sparse through refused edits and permits an explicit endpoint",
    ({ auto, refused, accepted, arrow }) => {
      const handlers = noopHandlers();
      const ui = new Ui(document);
      ui.bind(handlers);
      ui.renderTransformEditor(
        {
          ...flat,
          scale: [auto, auto, auto],
          w: { rotation: { xw: 0.23 } },
          variations: [{ type: "swirl", weight: 3 }],
        },
        "final",
        1,
      );
      const slider = editorSlider("Scale W");
      const number = document.querySelector<HTMLInputElement>(
        '[aria-label="Scale W exact value"]',
      )!;
      const mirror = mirrorButton("Mirror Scale W");
      const note = document.getElementById("transformScaleWNote")!;
      expect(number.value).toBe(auto.toFixed(2));
      expect(number.disabled).toBe(false);
      expect(slider.disabled).toBe(false);
      expect(mirror.disabled).toBe(true);
      expect(note.textContent).toContain("0 to 1.50");
      expect(note.textContent).toContain("automatic");
      for (const control of [slider, number, mirror]) {
        expect(control.getAttribute("aria-describedby")).toContain(note.id);
      }
      mirror.click();
      number.focus();
      number.value = String(refused);
      number.dispatchEvent(new Event("change", { bubbles: true }));
      expect(document.activeElement).toBe(number);
      expect(number.isConnected).toBe(true);
      expect(number.value).toBe(auto.toFixed(2));
      expect(editorReadout("Scale W").textContent).toBe(
        `${auto.toFixed(2)} (auto)`,
      );
      expect(note.textContent).toContain("Scale W was not changed");

      slider.value = String(refused);
      slider.dispatchEvent(new Event("input", { bubbles: true }));
      slider.dispatchEvent(new Event("change", { bubbles: true }));
      number.dispatchEvent(
        new KeyboardEvent("keydown", { key: arrow, bubbles: true }),
      );
      number.dispatchEvent(
        new KeyboardEvent("keyup", { key: arrow, bubbles: true }),
      );
      expect(number.value).toBe(auto.toFixed(2));
      expect(handlers.onFinalTransformGeometry).not.toHaveBeenCalled();
      expect(handlers.onTransformCommit).not.toHaveBeenCalled();

      // An unrelated edit exposes the retained working copy, not just the
      // displayed refusal. No rejected W scale may ride that next mutation.
      const position = editorSlider("Position X");
      position.value = "0.1";
      position.dispatchEvent(new Event("input", { bubbles: true }));
      const unchanged = vi.mocked(handlers.onFinalTransformGeometry).mock
        .calls[0][0];
      expect(unchanged.w).toEqual({ rotation: { xw: 0.23 } });
      expect(unchanged.scale).toEqual([auto, auto, auto]);
      vi.mocked(handlers.onFinalTransformGeometry).mockClear();

      number.value = String(accepted);
      number.dispatchEvent(new Event("change", { bubbles: true }));
      expect(document.activeElement).toBe(number);
      expect(handlers.onFinalTransformGeometry).toHaveBeenCalledOnce();
      const explicit = vi.mocked(handlers.onFinalTransformGeometry).mock
        .calls[0][0];
      expect(explicit.w).toEqual({ rotation: { xw: 0.23 }, scale: accepted });
      expect(number.value).toBe(accepted.toFixed(2));
      expect(mirror.disabled).toBe(false);
      expect(note.textContent).toBe("");
      mirror.click();
      const mirrored = vi.mocked(handlers.onFinalTransformGeometry).mock
        .calls[1][0];
      expect(mirrored.w).toEqual({ rotation: { xw: 0.23 }, scale: -accepted });
    },
  );

  it("refreshes automatic W materialization availability after radius, XYZ and undo updates", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformEditor(flat, "final", 1);
    const mirror = mirrorButton("Mirror Scale W");
    expect(mirror.disabled).toBe(false);

    ui.renderTransformEditor({ ...flat, scale: [1.8, 1.8, 1.8] }, "final", 1);
    expect(mirrorButton("Mirror Scale W")).toBe(mirror);
    expect(mirror.disabled).toBe(true);
    expect(editorReadout("Scale W").textContent).toBe("1.80 (auto)");

    const scaleX = editorSlider("Scale X");
    scaleX.value = "0.6";
    scaleX.dispatchEvent(new Event("input", { bubbles: true }));
    expect(mirror.disabled).toBe(false);
    expect(editorReadout("Scale W").textContent).toBe("1.40 (auto)");
    expect(document.getElementById("transformScaleWNote")!.textContent).toBe(
      "",
    );

    ui.renderTransformEditor({ ...flat, scale: [1.8, 1.8, 1.8] }, "final", 1);
    expect(mirror.disabled).toBe(true);
    expect(
      document.getElementById("transformScaleWNote")!.textContent,
    ).toContain("To mirror W");
    ui.renderTransformEditor({ ...flat, w: { scale: -0.6 } }, "final", 1);
    expect(mirror.disabled).toBe(false);
    expect(mirror.getAttribute("aria-pressed")).toBe("true");
    expect(editorReadout("Scale W").textContent).toBe("-0.60");
  });

  it("drops the auto marker and reports the explicit value once Scale W moves", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor({ ...flat, scale: [0.2, 0.5, 0.8] }, 0, 1);

    const scaleW = editorSlider("Scale W");
    scaleW.value = "0.9";
    scaleW.dispatchEvent(new Event("input"));

    expect(editorReadout("Scale W").textContent).toBe("0.90");
    const geometry = vi.mocked(handlers.onTransformGeometry).mock.calls[0][1];
    expect(geometry.w).toStrictEqual({ scale: 0.9 });
  });

  it("tracks the derived Scale W live as the 3D scale changes while still auto", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformEditor({ ...flat, scale: [0.5, 0.5, 0.5] }, 0, 1);

    const scaleX = editorSlider("Scale X");
    scaleX.value = "1"; // mean now (1 + 0.5 + 0.5) / 3 = 0.6667
    scaleX.dispatchEvent(new Event("input"));

    expect(Number(editorSlider("Scale W").value)).toBeCloseTo(2 / 3);
    expect(editorReadout("Scale W").textContent).toBe("0.67 (auto)");
  });

  it("stops tracking the derived scale once Scale W has been set explicitly", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor({ ...flat, scale: [0.5, 0.5, 0.5] }, 0, 1);

    const scaleW = editorSlider("Scale W");
    scaleW.value = "0.9";
    scaleW.dispatchEvent(new Event("input"));

    const scaleX = editorSlider("Scale X");
    scaleX.value = "1";
    scaleX.dispatchEvent(new Event("input"));

    expect(editorReadout("Scale W").textContent).toBe("0.90");
    const geometry = vi.mocked(handlers.onTransformGeometry).mock.calls[1][1];
    expect(geometry.w).toStrictEqual({ scale: 0.9 });
  });

  it("renders a mirrored (negative) Scale W as a magnitude slider with the Mirror W toggle pressed", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformEditor({ ...flat, w: { scale: -0.5 } }, 0, 1);

    expect(editorSlider("Scale W").value).toBe("0.5");
    expect(editorReadout("Scale W").textContent).toBe("-0.50");
    expect(mirrorButton("Mirror Scale W").getAttribute("aria-pressed")).toBe(
      "true",
    );
  });

  it("preserves the 4D mirror when dragging the Scale W slider", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor({ ...flat, w: { scale: -0.5 } }, 0, 1);

    const scaleW = editorSlider("Scale W");
    scaleW.value = "0.9";
    scaleW.dispatchEvent(new Event("input"));

    const geometry = vi.mocked(handlers.onTransformGeometry).mock.calls[0][1];
    expect(geometry.w).toStrictEqual({ scale: -0.9 });
    expect(editorReadout("Scale W").textContent).toBe("-0.90");
  });

  it("flips Scale W's sign without touching its magnitude when Mirror W is clicked", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor({ ...flat, w: { scale: 0.9 } }, 0, 1);

    mirrorButton("Mirror Scale W").click();

    const geometry = vi.mocked(handlers.onTransformGeometry).mock.calls[0][1];
    expect(geometry.w).toStrictEqual({ scale: -0.9 });
    expect(mirrorButton("Mirror Scale W").getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(editorReadout("Scale W").textContent).toBe("-0.90");
    expect(editorSlider("Scale W").value).toBe("0.9");
    expect(handlers.onTransformCommit).toHaveBeenCalledOnce();
    expect(handlers.onTransformCommit).toHaveBeenCalledWith(0);
  });

  it("materializes the negated derived mean as an explicit Scale W when Mirror W is clicked while auto", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    // (0.2 + 0.5 + 0.8) / 3 = 0.5, shown as "0.50 (auto)" until touched.
    ui.renderTransformEditor({ ...flat, scale: [0.2, 0.5, 0.8] }, 0, 1);

    mirrorButton("Mirror Scale W").click();

    const geometry = vi.mocked(handlers.onTransformGeometry).mock.calls[0][1];
    expect(geometry.w).toStrictEqual({ scale: -0.5 });
    expect(editorReadout("Scale W").textContent).toBe("-0.50");
    expect(mirrorButton("Mirror Scale W").getAttribute("aria-pressed")).toBe(
      "true",
    );
  });

  it("clears the 4D mirror when the pressed Mirror W toggle is clicked again", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor({ ...flat, w: { scale: -0.5 } }, 0, 1);

    mirrorButton("Mirror Scale W").click();

    const geometry = vi.mocked(handlers.onTransformGeometry).mock.calls[0][1];
    expect(geometry.w).toStrictEqual({ scale: 0.5 });
    expect(mirrorButton("Mirror Scale W").getAttribute("aria-pressed")).toBe(
      "false",
    );
  });

  it("re-syncs the Mirror W toggle when the selection's w.scale changes externally", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformEditor({ ...flat, w: { scale: 0.5 } }, 0, 1);
    // Same index → no rebuild, just a re-sync (undo / external edit path).
    ui.renderTransformEditor({ ...flat, w: { scale: -0.5 } }, 0, 1);

    expect(mirrorButton("Mirror Scale W").getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(editorSlider("Scale W").value).toBe("0.5");
    expect(editorReadout("Scale W").textContent).toBe("-0.50");
  });

  it("emits no w key at all for an ordinary position edit on a w-less transform", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(flat, 0, 1);

    const positionX = editorSlider("Position X");
    positionX.value = "1";
    positionX.dispatchEvent(new Event("input"));

    const geometry = vi.mocked(handlers.onTransformGeometry).mock.calls[0][1];
    expect("w" in geometry).toBe(false);
  });

  it("re-syncs the 4D sliders when the transform changes under the same selection", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformEditor({ ...flat, w: { position: 0.2 } }, 0, 1);
    // Same index → no rebuild; reflects an external change to w (e.g. a
    // preset swap wouldn't hit this path, but a stable-selection re-render
    // should still pick up whatever the current transform carries).
    ui.renderTransformEditor({ ...flat, w: { position: 0.9 } }, 0, 1);

    expect(editorSlider("Position W").value).toBe("0.9");
  });
});

describe("Ui 4D view gating", () => {
  function el(id: string): HTMLElement {
    return document.getElementById(id) as HTMLElement;
  }

  it("shows the stable View section with only flat-camera framing for a flat system", () => {
    const ui = new Ui(document);
    ui.updateLabels(initialState(true));

    expect(el("viewControls").classList.contains("hidden")).toBe(false);
    expect(el("threeDSavedViewScope").classList.contains("hidden")).toBe(false);
    expect(el("fourDSavedViewScope").classList.contains("hidden")).toBe(true);
    expect(el("fourDSliceToggleRow").classList.contains("hidden")).toBe(true);
  });

  // The panel's own heading tells the truth per generation: the
  // system's dimensionality is a live property, not a fixed claim
  // about the app.
  it("titles the panel by the system's dimensionality", () => {
    const ui = new Ui(document);

    ui.updateLabels(initialState(true));
    expect(el("panelTitle").textContent).toBe("3D IFS Fractal");

    ui.updateLabels({ ...initialState(true), transforms: nonFlatTransforms() });
    expect(el("panelTitle").textContent).toBe("4D IFS Fractal");

    ui.updateLabels(initialState(true));
    expect(el("panelTitle").textContent).toBe("3D IFS Fractal");
  });

  it("shows 4D controls, parks flat color, and exposes supported depth styles for a non-flat system", () => {
    const ui = new Ui(document);
    ui.updateLabels({ ...initialState(true), transforms: nonFlatTransforms() });

    expect(el("viewControls").classList.contains("hidden")).toBe(false);
    // All three render modes stay reachable on a non-flat system — the
    // segmented control is a view-independent switch, unlike the retired
    // flame/solid entry islands it replaced.
    expect(el("renderModeSwitch").classList.contains("hidden")).toBe(false);
    expect(el("colorModeRow").classList.contains("hidden")).toBe(false);
    expect((el("colorMode") as HTMLSelectElement).disabled).toBe(true);
    expect(el("renderStyleRow").classList.contains("hidden")).toBe(false);
    const renderStyle = el("renderStyle") as HTMLSelectElement;
    expect(renderStyle.disabled).toBe(false);
    expect(
      renderStyle.querySelector<HTMLOptionElement>('option[value="glow"]')
        ?.disabled,
    ).toBe(false);
    expect(
      renderStyle.querySelector<HTMLOptionElement>('option[value="dof"]')
        ?.disabled,
    ).toBe(false);
    expect(
      renderStyle.querySelector<HTMLOptionElement>('option[value="aerial"]')
        ?.disabled,
    ).toBe(true);
    expect(
      renderStyle.querySelector<HTMLOptionElement>('option[value="edl"]')
        ?.disabled,
    ).toBe(true);
    expect(el("colorDimensionalRefusal").classList.contains("hidden")).toBe(
      false,
    );
    expect(el("depthDimensionalRefusal").classList.contains("hidden")).toBe(
      false,
    );
    // The Symmetry section used to hide here too; every render path sweeps
    // or expands the kaleidoscope for a 4D system, so its controls stay
    // editable.
    expect(el("symmetrySection").classList.contains("hidden")).toBe(false);
  });

  // The 4D look controls live beside their flat siblings in Scene color and Depth;
  // the 4D View section keeps only the spatial tumble/slice
  // controls.
  it("gates 4D Color in Scene color and depth-fade in Depth on non-flat", () => {
    const ui = new Ui(document);

    ui.updateLabels(initialState(true));
    expect(el("fourDColorRow").classList.contains("hidden")).toBe(true);
    expect(el("fourDDepthFadeRow").classList.contains("hidden")).toBe(true);

    ui.updateLabels({ ...initialState(true), transforms: nonFlatTransforms() });
    expect(el("fourDColorRow").classList.contains("hidden")).toBe(false);
    expect(el("fourDDepthFadeRow").classList.contains("hidden")).toBe(false);
    expect(el("fourDColorRow").closest("details")?.id).toBe("colorSection");
    expect(el("fourDDepthFadeRow").closest("details")?.id).toBe(
      "pointsDepthSection",
    );
    expect(el("viewControls").contains(el("fourDColorRow"))).toBe(false);
  });

  it("retains dormant flat Axis Colors while making 4D Glow Brightness live", () => {
    const ui = new Ui(document);
    const nonFlat = {
      ...initialState(true),
      transforms: nonFlatTransforms(),
      colorMode: "position" as const,
      renderStyle: "glow" as const,
    };

    ui.updateLabels(nonFlat);
    expect(el("positionColorsRow").classList.contains("hidden")).toBe(false);
    expect(el("glowBrightnessRow").classList.contains("hidden")).toBe(false);
    expect((el("positionAxisX") as HTMLInputElement).disabled).toBe(true);
    expect((el("glowBrightnessSlider") as HTMLInputElement).disabled).toBe(
      false,
    );
    expect(el("colorDimensionalRefusal").textContent).toContain(
      "Flat Color Mode stays saved",
    );
    expect(
      el("depthDimensionalRefusal").textContent?.replace(/\s+/g, " "),
    ).toContain("unavailable in 4D; those choices stay saved");

    ui.updateLabels({
      ...nonFlat,
      transforms: defaultTransforms(),
    });
    expect((el("colorMode") as HTMLSelectElement).disabled).toBe(false);
    expect((el("renderStyle") as HTMLSelectElement).disabled).toBe(false);
    expect((el("positionAxisX") as HTMLInputElement).disabled).toBe(false);
    expect((el("glowBrightnessSlider") as HTMLInputElement).disabled).toBe(
      false,
    );
  });

  it("enables shared contrast and Axis Colors for their active 4D color modes", () => {
    const ui = new Ui(document);
    const nonFlat = {
      ...initialState(true),
      transforms: nonFlatTransforms(),
    };

    ui.updateLabels({ ...nonFlat, fourDColor: "radius" as const });
    expect(el("colorGammaRow").classList.contains("hidden")).toBe(false);
    expect((el("colorGammaSlider") as HTMLInputElement).disabled).toBe(false);

    ui.updateLabels({ ...nonFlat, fourDColor: "position" as const });
    expect(el("positionColorsRow").classList.contains("hidden")).toBe(false);
    expect((el("positionAxisX") as HTMLInputElement).disabled).toBe(false);
    expect((el("positionColorsReset") as HTMLButtonElement).disabled).toBe(
      false,
    );
  });

  it("keeps Contrast enabled for a non-flat Surface Height consumer", () => {
    const ui = new Ui(document);
    const base = initialState(true);
    ui.updateLabels({
      ...base,
      transforms: nonFlatTransforms(),
      colorMode: "height",
      renderMode: "surface",
      surface: { ...base.surface, colorSource: "height" },
    });

    expect(el("colorGammaRow").classList.contains("hidden")).toBe(false);
    expect((el("colorGammaSlider") as HTMLInputElement).disabled).toBe(false);
  });

  it("keeps one View shell across dimensions and hides it under frozen renders", () => {
    const ui = new Ui(document);
    const flat = initialState(true);

    ui.updateLabels(flat);
    expect(el("viewControls").classList.contains("hidden")).toBe(false);

    ui.updateLabels({ ...flat, transforms: nonFlatTransforms() });
    expect(el("viewControls").classList.contains("hidden")).toBe(false);

    ui.updateLabels({ ...flat, renderMode: "flame" as const });
    expect(el("viewControls").classList.contains("hidden")).toBe(true);

    ui.updateLabels({ ...flat, renderMode: "solid" as const });
    expect(el("viewControls").classList.contains("hidden")).toBe(false);
    expect(el("autoOrbitRow").classList.contains("hidden")).toBe(false);
  });

  // Non-flat Flame/Solid retain their entry geometry but accept a settled
  // rotor/slice endpoint by restarting the active accumulation. Automatic
  // tumble remains parked so the worker can converge between edits.
  it.each(["flame", "solid"] as const)(
    "keeps non-flat View reachable in %s with parked motion and restart-on-release copy",
    (renderMode) => {
      const ui = new Ui(document);
      const nonFlat = {
        ...initialState(true),
        transforms: nonFlatTransforms(),
        renderMode,
      };

      ui.updateLabels(nonFlat);

      expect(el("viewControls").classList.contains("hidden")).toBe(false);
      expect(el("autoMotionToggleRow").classList.contains("hidden")).toBe(
        false,
      );
      expect(el("fourDTumbleRow").classList.contains("hidden")).toBe(true);
      expect(el("fourDSliceToggleRow").classList.contains("hidden")).toBe(
        false,
      );
      expect(el("automaticMotionParkedHint").classList.contains("hidden")).toBe(
        false,
      );
      const copy = el("automaticMotionParkedHint").textContent ?? "";
      expect(copy).toContain("Manual 4D turns and W-slice changes restart it");
      expect(copy).toContain("Automatic motion pauses");
      expect(
        el(
          renderMode === "flame" ? "flameToneSection" : "solidSurfaceSection",
        ).classList.contains("hidden"),
      ).toBe(false);
    },
  );

  // The crucial inversion from the old 4D MODE: unlike the retired
  // fourDActive flag, which hid the whole editing surface, a non-flat system
  // keeps its presets/transform-list/editor exactly as live and visible as a
  // flat one — only the controls that are genuinely inert while viewing the
  // 4D shader path hide (see the previous test).
  it("keeps the presets block, transform list, and editor visible for a non-flat system", () => {
    const ui = new Ui(document);
    ui.updateLabels({ ...initialState(true), transforms: nonFlatTransforms() });

    expect(el("presetSection").classList.contains("hidden")).toBe(false);
    // The list and editor live inside the Transforms accordion section, so
    // its visibility is theirs.
    expect(el("transformsSection").classList.contains("hidden")).toBe(false);
    expect(el("transformList").closest("details")?.id).toBe(
      "transformsSection",
    );
  });

  it("keeps the point-size, regenerate, and guides controls live for a non-flat system", () => {
    const ui = new Ui(document);
    ui.updateLabels({ ...initialState(true), transforms: nonFlatTransforms() });

    // Each owning section stays visible, so the kept-live controls inside it
    // remain interactive without relying on a wrapper gate.
    expect(el("cloudSection").classList.contains("hidden")).toBe(false);
    expect(el("pointSizeSlider").classList.contains("hidden")).toBe(false);
    expect(el("regenerateBtn").classList.contains("hidden")).toBe(false);
    expect(el("showGuides").classList.contains("hidden")).toBe(false);
  });

  it("restores flame/solid/color/style controls once the system is flat again", () => {
    const ui = new Ui(document);
    ui.updateLabels({ ...initialState(true), transforms: nonFlatTransforms() });
    ui.updateLabels(initialState(true));

    expect(el("viewControls").classList.contains("hidden")).toBe(false);
    expect(el("renderModeSwitch").classList.contains("hidden")).toBe(false);
    expect(el("colorModeRow").classList.contains("hidden")).toBe(false);
    expect(el("renderStyleRow").classList.contains("hidden")).toBe(false);
    expect(el("symmetrySection").classList.contains("hidden")).toBe(false);
  });

  it("shows the color legend's diverging w ramp for a non-flat system", () => {
    const ui = new Ui(document);
    ui.updateLabels({
      ...initialState(true),
      colorMode: "height",
      transforms: nonFlatTransforms(),
    });
    // A non-flat system routes the legend to the 4D projection's diverging
    // w ramp instead of hiding it — colorMode is irrelevant here (color
    // comes from the rotated w in-shader). See the full w-ramp assertions
    // in the "Ui color legend" describe block.
    expect(el("legend").classList.contains("hidden")).toBe(false);
    expect(el("legendLabelMid").textContent).toBe("in our 3-space");
  });

  it("names the 4D projection in the help box for a non-flat system", () => {
    const ui = new Ui(document);
    ui.updateLabels({ ...initialState(true), transforms: nonFlatTransforms() });
    expect(document.getElementById("helpTitle")?.textContent).toBe(
      "4D Projection",
    );
  });

  // The opening help-box line names the tumble motion instead of asserting
  // it unconditionally, so it has to track fourDTumbleActive (default true,
  // mirroring main.ts's fourDView.tumbleOn) rather than being a fixed
  // string.
  it("opens the help box on the auto-tumbling line by default", () => {
    const ui = new Ui(document);
    ui.updateLabels({ ...initialState(true), transforms: nonFlatTransforms() });

    expect(el("helpText").firstElementChild?.textContent).toBe(
      "Auto-tumbling 4D IFS",
    );
  });

  it("switches the help box to the paused line after resetFourDTumbleSpeed(false)", () => {
    const ui = new Ui(document);
    const nonFlat = { ...initialState(true), transforms: nonFlatTransforms() };

    ui.resetFourDTumbleSpeed(false);
    ui.updateLabels(nonFlat);

    expect(el("helpText").firstElementChild?.textContent).toBe(
      "4D IFS (tumble paused)",
    );
    // The rest of the canvas hint has to survive the wording change
    // untouched, so a future rewrite can't silently drop the gesture lines.
    expect(
      Array.from(el("helpText").children).map((line) => line.textContent),
    ).toEqual([
      "4D IFS (tumble paused)",
      "1 finger: Rotate",
      "2 fingers: Pan/Zoom",
    ]);
  });

  // Regression test for the real user path: unchecking the panel's own
  // toggle has to repaint the help box, not just flip fourDTumbleActive
  // silently.
  it("re-words the help box when the tumble checkbox is unchecked", () => {
    const ui = new Ui(document);
    const nonFlat = { ...initialState(true), transforms: nonFlatTransforms() };
    ui.bind({
      ...noopHandlers(),
      onAutoMotionToggle: () => ui.updateLabels(nonFlat),
    });
    ui.updateLabels(nonFlat);

    (el("autoMotionToggle") as HTMLInputElement).checked = false;
    el("autoMotionToggle").dispatchEvent(new Event("change"));

    expect(el("helpText").firstElementChild?.textContent).toBe(
      "4D IFS (tumble paused)",
    );
  });

  // The build-replay showcase forces the tumble on for its duration via
  // setFourDTumbleActive without ever touching the user's checkbox, so the
  // help box has to believe the override, not the untouched control.
  it("words the help box as auto-tumbling when setFourDTumbleActive(true) overrides an unchecked checkbox", () => {
    const ui = new Ui(document);
    const nonFlat = { ...initialState(true), transforms: nonFlatTransforms() };

    ui.resetFourDTumbleSpeed(false);
    ui.setFourDTumbleActive(true);
    ui.updateLabels(nonFlat);

    expect(el("helpText").firstElementChild?.textContent).toBe(
      "Auto-tumbling 4D IFS",
    );
    expect((el("autoMotionToggle") as HTMLInputElement).checked).toBe(true);
  });

  // Unlike the old 4D mode (which forced selectedTransform back to camera
  // mode on entry), a non-flat system's transform list stays selectable — but
  // there is still no draggable guide box in the projection, so the canvas
  // help text stays the 4D one regardless of which transform is selected.
  it("keeps the 4D projection help text even with a transform selected", () => {
    const ui = new Ui(document);
    ui.updateLabels({
      ...initialState(true),
      transforms: nonFlatTransforms(),
      selectedTransform: 0,
    });
    expect(document.getElementById("helpTitle")?.textContent).toBe(
      "4D Projection",
    );
  });
});

// A live 4D surface session is the one case where the 4D View block's slice
// controls stay meaningful DURING a render: unlike flame/solid, which freeze
// the rotor/slice into a worker snapshot, the surface tracer re-poses the
// rotor and re-marches the w slice every frame (surface-scene-systems.ts's setSurface4View),
// so the sliders are the only controls that reach it. The cross-section
// itself is unconditional in that mode — `sliceOn` never reaches the tracer
// (main.ts pushes only `sliceCenter` into setSurface4View) — so the on/off
// toggle would be a lie there, while the position slider is the mode's
// defining control; slice-relative color only remaps the w-depth palette the
// tracer doesn't have, so it hides too. Ambient motion parks in surface mode
// so the speed row hides, while the one browser preference stays visible with
// an associated next-Points disclosure.
describe("Ui 4D surface session controls", () => {
  function el(id: string): HTMLElement {
    return document.getElementById(id) as HTMLElement;
  }

  it("keeps the 4D View block visible for a non-flat system in surface mode", () => {
    const ui = new Ui(document);
    const nonFlat = { ...initialState(true), transforms: nonFlatTransforms() };

    ui.updateLabels({ ...nonFlat, renderMode: "surface" as const });

    expect(el("viewControls").classList.contains("hidden")).toBe(false);
  });

  it("hides the W-slice on/off toggle in a live 4D surface session", () => {
    const ui = new Ui(document);
    const nonFlat = { ...initialState(true), transforms: nonFlatTransforms() };

    ui.updateLabels({ ...nonFlat, renderMode: "surface" as const });

    expect(el("fourDSliceToggleRow").classList.contains("hidden")).toBe(true);
  });

  it("shows the slice position slider in a live 4D surface session even with the toggle unchecked", () => {
    const ui = new Ui(document);
    const nonFlat = { ...initialState(true), transforms: nonFlatTransforms() };
    (el("fourDSliceToggle") as HTMLInputElement).checked = false;

    ui.updateLabels({ ...nonFlat, renderMode: "surface" as const });

    expect(el("fourDSliceRow").classList.contains("hidden")).toBe(false);
  });

  // fourDColorNeedsAttribute (color.ts) is false for the w-depth modes, so
  // "wBlueOrange" is a value the baked-mode gate alone would SHOW — asserting
  // it in both modes here makes the surface-only hide the visible contrast,
  // not a restatement of the baked-mode gate covered above.
  it("hides slice-relative color in a live 4D surface session", () => {
    const ui = new Ui(document);
    const nonFlat = {
      ...initialState(true),
      transforms: nonFlatTransforms(),
      fourDColor: "wBlueOrange" as const,
    };

    ui.updateLabels(nonFlat);
    expect(el("fourDSliceRelColorRow").classList.contains("hidden")).toBe(
      false,
    );

    ui.updateLabels({ ...nonFlat, renderMode: "surface" as const });
    expect(el("fourDSliceRelColorRow").classList.contains("hidden")).toBe(true);
  });

  // main.ts's syncFourDSliceUi path: a timeline pose glide can land while the
  // panel is already showing a live surface session, calling setFourDSlice
  // directly rather than going through updateLabels. It must not re-hide the
  // position slider out from under that session.
  it("keeps the slice position slider visible when a pose glide lands mid-surface-session", () => {
    const ui = new Ui(document);
    const nonFlat = { ...initialState(true), transforms: nonFlatTransforms() };
    ui.updateLabels({ ...nonFlat, renderMode: "surface" as const });

    ui.setFourDSlice(false, 0.4, false, 0);

    expect(el("fourDSliceRow").classList.contains("hidden")).toBe(false);
    expect((el("fourDSliceSlider") as HTMLInputElement).value).toBe("0.4");
  });

  // The slice-thickness slider is the exact complement of the W-slice on/off
  // toggle above: the slab it widens is a property of the tracer's own
  // distance estimator, so it appears only where that tracer runs. Points'
  // slice is a fixed-width Gaussian this control never touches.
  it("shows the slice thickness slider in a live 4D surface session", () => {
    const ui = new Ui(document);
    const nonFlat = { ...initialState(true), transforms: nonFlatTransforms() };

    ui.updateLabels({ ...nonFlat, renderMode: "surface" as const });

    expect(el("fourDSliceThicknessRow").classList.contains("hidden")).toBe(
      false,
    );
  });

  it("hides the slice thickness slider for a 4D point-cloud view with the slice on", () => {
    const ui = new Ui(document);
    const nonFlat = { ...initialState(true), transforms: nonFlatTransforms() };
    (el("fourDSliceToggle") as HTMLInputElement).checked = true;

    ui.updateLabels(nonFlat);

    // The slice row itself is open here — only the thickness sub-row hides,
    // so this can't pass by the whole block being hidden.
    expect(el("fourDSliceRow").classList.contains("hidden")).toBe(false);
    expect(el("fourDSliceThicknessRow").classList.contains("hidden")).toBe(
      true,
    );
  });

  it("re-hides the slice thickness slider after leaving surface mode", () => {
    const ui = new Ui(document);
    const nonFlat = { ...initialState(true), transforms: nonFlatTransforms() };
    ui.updateLabels({ ...nonFlat, renderMode: "surface" as const });

    ui.updateLabels(nonFlat);

    expect(el("fourDSliceThicknessRow").classList.contains("hidden")).toBe(
      true,
    );
  });

  it("keeps the slice thickness slider visible when a pose glide lands mid-surface-session", () => {
    const ui = new Ui(document);
    const nonFlat = { ...initialState(true), transforms: nonFlatTransforms() };
    ui.updateLabels({ ...nonFlat, renderMode: "surface" as const });

    ui.setFourDSlice(false, 0, false, 0.25);

    expect(el("fourDSliceThicknessRow").classList.contains("hidden")).toBe(
      false,
    );
  });

  // A 4D IFS session's nonlinear fold set no longer refuses the slab (the
  // bounded midpoint cover answers it), so the only unnamed-for-a-shape
  // refusals are named by the branch that refused them: swirl,
  // condensation, tiling. The escape-time session keeps its own wording.
  it("gives an escape-time session its own slab reason, not a shape one", () => {
    const ui = new Ui(document);
    const nonFlat = { ...initialState(true), transforms: nonFlatTransforms() };
    ui.setSurfaceSessionKind("escape");
    ui.setFourDSlabAvailable(false);
    ui.updateLabels({ ...nonFlat, renderMode: "surface" as const });

    const title = el("fourDSliceThicknessRow").title;
    expect(title).toContain("escape-time render");
    expect(title).toContain("FORWARD");
    expect(title).not.toContain("condensation");
  });

  it("names a condensation shape as its own slab reason", () => {
    const ui = new Ui(document);
    const nonFlat = { ...initialState(true), transforms: nonFlatTransforms() };
    ui.setSurfaceSessionKind("ifs");
    ui.setFourDSlabAvailable(false, "condensation");
    ui.updateLabels({ ...nonFlat, renderMode: "surface" as const });

    const title = el("fourDSliceThicknessRow").title;
    expect(title).toContain("condensation");
    expect(title).not.toContain("escape-time render");
  });

  it("discloses why a swirl final transform disables slab thickness", () => {
    const ui = new Ui(document);
    const nonFlat = { ...initialState(true), transforms: nonFlatTransforms() };
    ui.setSurfaceSessionKind("ifs");
    ui.setFourDSlabAvailable(false, "swirl");
    ui.updateLabels({ ...nonFlat, renderMode: "surface" as const });

    expect(el("fourDSliceThicknessRow").title).toContain("swirl final");
    expect(el("fourDSliceThicknessUnavailableNote").textContent).toContain(
      "swirl final",
    );
    expect(
      el("fourDSliceThicknessUnavailableNote").classList.contains("hidden"),
    ).toBe(false);
    expect(el("fourDSliceThicknessRow").title).not.toContain("sphere folds");
    expect((el("fourDSliceThicknessSlider") as HTMLInputElement).disabled).toBe(
      true,
    );

    ui.setFourDSlabAvailable(false, "condensation");
    expect(el("fourDSliceThicknessRow").title).toContain("condensation");
  });

  it("clears the slab reason once a session can take one", () => {
    const ui = new Ui(document);
    const nonFlat = { ...initialState(true), transforms: nonFlatTransforms() };
    ui.setSurfaceSessionKind("ifs");
    ui.setFourDSlabAvailable(true);
    ui.updateLabels({ ...nonFlat, renderMode: "surface" as const });

    expect(el("fourDSliceThicknessRow").title).toBe("");
    expect((el("fourDSliceThicknessSlider") as HTMLInputElement).disabled).toBe(
      false,
    );
  });

  it("names the lattice tiling arm as its own slab reason", () => {
    const ui = new Ui(document);
    const nonFlat = { ...initialState(true), transforms: nonFlatTransforms() };
    ui.setSurfaceSessionKind("ifs");
    ui.setFourDSlabAvailable(false, "tiling");
    ui.updateLabels({ ...nonFlat, renderMode: "surface" as const });

    const title = el("fourDSliceThicknessRow").title;
    expect(title).toContain("lattice Space tiling");
    expect(title).toContain("zero-thickness slice remains available");
    expect(title).not.toContain("segment-exact fold set");
    expect(
      el("fourDSliceThicknessUnavailableNote").classList.contains("hidden"),
    ).toBe(false);
    expect((el("fourDSliceThicknessSlider") as HTMLInputElement).disabled).toBe(
      true,
    );
  });

  it("restores the normal points-mode slice behavior after leaving surface mode", () => {
    const ui = new Ui(document);
    const nonFlat = { ...initialState(true), transforms: nonFlatTransforms() };
    (el("fourDSliceToggle") as HTMLInputElement).checked = false;
    ui.updateLabels({ ...nonFlat, renderMode: "surface" as const });

    ui.updateLabels(nonFlat);

    expect(el("fourDSliceToggleRow").classList.contains("hidden")).toBe(false);
    expect(el("fourDSliceRow").classList.contains("hidden")).toBe(true);
  });

  it("keeps the shared preference visible with a parked hint while hiding tumble speed", () => {
    const ui = new Ui(document);
    const nonFlat = { ...initialState(true), transforms: nonFlatTransforms() };
    (el("autoMotionToggle") as HTMLInputElement).checked = true;

    ui.updateLabels({ ...nonFlat, renderMode: "surface" as const });

    expect(el("autoMotionToggleRow").classList.contains("hidden")).toBe(false);
    expect(el("fourDTumbleRow").classList.contains("hidden")).toBe(true);
    expect(el("automaticMotionParkedHint").classList.contains("hidden")).toBe(
      false,
    );
    expect(el("automaticMotionParkedHint").textContent).toContain(
      "Surface pauses automatic motion while rendering settles",
    );
    expect(
      (el("autoMotionToggle") as HTMLInputElement).getAttribute(
        "aria-describedby",
      ),
    ).toContain("automaticMotionParkedHint");
  });

  it("restores tumble speed — shared checkbox state untouched — after leaving surface mode", () => {
    const ui = new Ui(document);
    const nonFlat = { ...initialState(true), transforms: nonFlatTransforms() };
    (el("autoMotionToggle") as HTMLInputElement).checked = true;
    ui.updateLabels({ ...nonFlat, renderMode: "surface" as const });

    ui.updateLabels(nonFlat);

    expect(el("fourDTumbleRow").classList.contains("hidden")).toBe(false);
    expect(el("automaticMotionParkedHint").classList.contains("hidden")).toBe(
      true,
    );
    expect((el("autoMotionToggle") as HTMLInputElement).checked).toBe(true);
  });

  it("keeps the speed row hidden after surface mode when the user's tumble toggle was off", () => {
    const ui = new Ui(document);
    const nonFlat = { ...initialState(true), transforms: nonFlatTransforms() };
    (el("autoMotionToggle") as HTMLInputElement).checked = false;
    ui.updateLabels({ ...nonFlat, renderMode: "surface" as const });

    ui.updateLabels(nonFlat);

    expect(el("fourDTumbleRow").classList.contains("hidden")).toBe(true);
  });

  // A link's view stands still until somebody moves it; motion is not off.
  it.each([
    ["flat", {}, "autoOrbitRow"],
    ["4D", { transforms: nonFlatTransforms() }, "fourDTumbleRow"],
  ])(
    "says why a view that a link brought stands still (%s)",
    (_name, scene, speedRow) => {
      const ui = new Ui(document);
      const state = { ...initialState(true), ...scene };
      (el("autoMotionToggle") as HTMLInputElement).checked = true;

      ui.setMotionHeld(true);
      ui.updateLabels(state);

      const hint = el("automaticMotionParkedHint");
      expect(hint.classList.contains("hidden")).toBe(false);
      expect(hint.textContent).toBe(
        "Paused to keep the view you opened. Move it to start.",
      );
      expect((el("autoMotionToggle") as HTMLInputElement).checked).toBe(true);
      expect(el(speedRow).classList.contains("hidden")).toBe(true);

      ui.setMotionHeld(false);
      ui.updateLabels(state);

      expect(hint.classList.contains("hidden")).toBe(true);
      expect(el(speedRow).classList.contains("hidden")).toBe(false);
    },
  );

  it("does not say a view is held where the user keeps motion off", () => {
    const ui = new Ui(document);
    (el("autoMotionToggle") as HTMLInputElement).checked = false;

    ui.setMotionHeld(true);
    ui.updateLabels(initialState(true));

    expect(el("automaticMotionParkedHint").classList.contains("hidden")).toBe(
      true,
    );
  });

  it("gives a renderer's own reason first while a view is held", () => {
    const ui = new Ui(document);

    ui.setMotionHeld(true);
    ui.updateLabels({ ...initialState(true), renderMode: "surface" as const });

    expect(el("automaticMotionParkedHint").textContent).toContain(
      "Surface pauses automatic motion",
    );
  });

  it("does not claim that a held 4D view is tumbling", () => {
    const ui = new Ui(document);

    ui.setMotionHeld(true);
    ui.updateLabels({
      ...initialState(true),
      transforms: nonFlatTransforms(),
    });

    expect(el("helpText").firstElementChild?.textContent).toBe(
      "4D IFS (tumble paused)",
    );
  });

  // Guards against the gate keying on render mode alone rather than the
  // non-flat predicate main.ts actually routes a surface session on.
  it("keeps flat Surface View visible but parks its automatic orbit", () => {
    const ui = new Ui(document);

    ui.updateLabels({ ...initialState(true), renderMode: "surface" as const });

    expect(el("viewControls").classList.contains("hidden")).toBe(false);
    expect(el("autoMotionToggleRow").classList.contains("hidden")).toBe(false);
    expect(el("autoOrbitRow").classList.contains("hidden")).toBe(true);
    expect(el("automaticMotionParkedHint").classList.contains("hidden")).toBe(
      false,
    );
  });
});

describe("Ui 4D slice controls", () => {
  function el(id: string): HTMLElement {
    return document.getElementById(id) as HTMLElement;
  }

  it("reveals the slice-position row and fires the handler when the w-slice is toggled on", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.updateLabels({ ...initialState(true), transforms: nonFlatTransforms() });
    const toggle = el("fourDSliceToggle") as HTMLInputElement;

    toggle.checked = true;
    toggle.dispatchEvent(new Event("change"));

    expect(handlers.onFourDSliceToggle).toHaveBeenCalledWith(true);
    expect(el("fourDSliceRow").classList.contains("hidden")).toBe(false);
  });

  it("updates the slice live on input and commits the settled endpoint only on change", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    const slider = el("fourDSliceSlider") as HTMLInputElement;

    slider.value = "-0.35";
    slider.dispatchEvent(new Event("input"));

    expect(handlers.onFourDSliceInput).toHaveBeenCalledWith(-0.35);
    expect(el("fourDSliceLabel").textContent).toBe("-0.35");
    expect(handlers.onFourDSliceCommit).not.toHaveBeenCalled();

    slider.dispatchEvent(new Event("change"));

    expect(handlers.onFourDSliceInput).toHaveBeenCalledTimes(1);
    expect(handlers.onFourDSliceCommit).toHaveBeenCalledTimes(1);
  });

  it("fires onFourDSliceThicknessInput with the slider's numeric value and updates the label", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    const slider = el("fourDSliceThicknessSlider") as HTMLInputElement;

    slider.value = "0.25";
    slider.dispatchEvent(new Event("input"));

    expect(handlers.onFourDSliceThicknessInput).toHaveBeenCalledWith(0.25);
    expect(el("fourDSliceThicknessLabel").textContent).toBe("0.25");
  });

  it("setFourDSlice syncs the thickness slider and its label to a restored pose", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());

    ui.setFourDSlice(false, 0, false, 0.3);

    expect((el("fourDSliceThicknessSlider") as HTMLInputElement).value).toBe(
      "0.3",
    );
    expect(el("fourDSliceThicknessLabel").textContent).toBe("0.30");
  });

  it("resetFourDSlice returns the thickness slider to a zero-thickness slice", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    const slider = el("fourDSliceThicknessSlider") as HTMLInputElement;
    slider.value = "0.4";
    slider.dispatchEvent(new Event("input"));

    ui.resetFourDSlice();

    expect(slider.value).toBe("0");
    expect(el("fourDSliceThicknessLabel").textContent).toBe("0.00");
  });

  it("resetFourDSlice unchecks the toggle, hides the row, and recenters the slider", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    const toggle = el("fourDSliceToggle") as HTMLInputElement;
    const slider = el("fourDSliceSlider") as HTMLInputElement;
    toggle.checked = true;
    toggle.dispatchEvent(new Event("change"));
    slider.value = "0.8";
    slider.dispatchEvent(new Event("input"));

    ui.resetFourDSlice();

    expect(toggle.checked).toBe(false);
    expect(el("fourDSliceRow").classList.contains("hidden")).toBe(true);
    expect(slider.value).toBe("0");
    expect(el("fourDSliceLabel").textContent).toBe("0.00");
  });

  it("fires onFourDSliceRelColorToggle with the checkbox state", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    const toggle = el("fourDSliceRelColorToggle") as HTMLInputElement;

    toggle.checked = true;
    toggle.dispatchEvent(new Event("change"));

    expect(handlers.onFourDSliceRelColorToggle).toHaveBeenCalledWith(true);
  });

  it("resetFourDSlice unchecks the slice-relative color option", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    const toggle = el("fourDSliceRelColorToggle") as HTMLInputElement;
    toggle.checked = true;
    toggle.dispatchEvent(new Event("change"));

    ui.resetFourDSlice();

    expect(toggle.checked).toBe(false);
  });

  it("updateLabels hides the slice-relative color row for the baked 4D color modes and shows it for the w-depth modes", () => {
    const ui = new Ui(document);

    ui.updateLabels({ ...initialState(true), fourDColor: "transform" });
    expect(el("fourDSliceRelColorRow").classList.contains("hidden")).toBe(true);

    ui.updateLabels({ ...initialState(true), fourDColor: "radius" });
    expect(el("fourDSliceRelColorRow").classList.contains("hidden")).toBe(true);

    ui.updateLabels({ ...initialState(true), fourDColor: "wBlueOrange" });
    expect(el("fourDSliceRelColorRow").classList.contains("hidden")).toBe(
      false,
    );
  });
});

describe("Ui 4D depth-fade control", () => {
  function toggle(): HTMLInputElement {
    return document.getElementById("fourDDepthFadeToggle") as HTMLInputElement;
  }

  it("applies the checkbox state to state.fourDDepthFade on change", () => {
    const { handlers, current } = scalarHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);

    toggle().checked = true;
    toggle().dispatchEvent(new Event("change"));

    expect(current().fourDDepthFade).toBe(true);
  });

  // Unlike optional Saved-view slice framing and browser/session-owned motion,
  // the fade is authored scene look — so updateLabels must reflect a restored
  // state (boot from a shared link, undo/redo) back into the checkbox.
  it("syncs the checkbox from state via updateLabels", () => {
    const ui = new Ui(document);

    ui.updateLabels({ ...initialState(true), fourDDepthFade: true });
    expect(toggle().checked).toBe(true);

    ui.updateLabels(initialState(true));
    expect(toggle().checked).toBe(false);
  });
});

// @vitest-environment jsdom
import { glassContext } from "./glass-panel";
import type { PanelContext } from "./panel-applicability";
import { fromSnapshot } from "./scene-snapshot";
import { presetLoadState } from "./preset-load";
import {
  sceneLightRows,
  SurfaceLightingControls,
} from "./surface-lighting-controls";
import { initialState } from "./state-initial";
import {
  setGlass,
  setSurfaceLighting,
  setSurfaceRealLight,
} from "./state-renderers";
import { setRenderMode } from "./state-view";
import type { AppState } from "./state-model";
import { displayedIsNonFlat } from "./on-screen";
import { createSurfaceLightingStarter } from "./surface-lighting-starters";
import type { GlassSettings } from "../fractal/glass-settings";
import { pentatope } from "../fractal/presets-flakes";
import type { Preset } from "../fractal/presets-catalog";
import {
  DEFAULT_SURFACE_LIGHTING,
  type SurfaceLighting,
} from "../fractal/surface-lighting";

afterEach(async () => {
  document.body.replaceChildren();
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
});

const contextOf = (state: AppState): PanelContext => ({
  renderMode: state.renderMode,
  dimension: displayedIsNonFlat(state) ? "nonFlat" : "flat",
  surfaceKind: null,
  glass: glassContext(state),
});

function sync(controls: SurfaceLightingControls, state: AppState): void {
  controls.sync(state, contextOf(state));
}

function mount(
  lighting = createSurfaceLightingStarter("cathedral").surface.lighting,
) {
  const host = document.createElement("div");
  const note = document.createElement("p");
  note.id = "surfaceAuthoredLightingNote";
  document.body.append(note, host);
  const onEdit = vi.fn();
  const onRealLight = vi.fn();
  const controls = new SurfaceLightingControls(host, note, onEdit, onRealLight);
  // The cathedral's lamps, in the ordinary light.
  const state = setSurfaceRealLight(
    setSurfaceLighting(
      fromSnapshot(
        createSurfaceLightingStarter("cathedral"),
        initialState(false),
      ),
      lighting,
    ),
    undefined,
  );
  state.renderMode = "surface";
  sync(controls, state);
  const input = (id: string) => document.getElementById(id) as HTMLInputElement;
  return { controls, state, host, note, onEdit, onRealLight, input };
}

describe("Surface lighting authoring controls", () => {
  it("pairs every numeric slider and disables the complete dormant editor", () => {
    const { controls, state, host, note } = mount();
    const ranges = host.querySelectorAll<HTMLInputElement>(
      'input[type="range"]',
    );
    expect(ranges.length).toBeGreaterThan(15);
    expect(host.querySelectorAll('input[type="number"]')).toHaveLength(
      ranges.length,
    );
    for (const range of ranges) {
      const number = document.getElementById(
        `${range.id}Number`,
      ) as HTMLInputElement;
      expect(number.disabled).toBe(range.disabled);
      expect(number.getAttribute("aria-label")).toContain("exact value");
      expect(number.getAttribute("aria-describedby")).toContain(note.id);
    }
    sync(controls, {
      ...setSurfaceRealLight(state, {}),
      renderMode: "solid",
    });
    expect(note.textContent).toContain("Switch to Points");
    for (const control of host.querySelectorAll<
      HTMLInputElement | HTMLSelectElement
    >("input, select")) {
      expect(control.disabled).toBe(true);
    }
    sync(controls, state);
    // Nothing about the rig is sampled down during motion any more: the
    // medium's 8-vs-32 cells were the whole of that claim.
    expect(note.textContent).toContain("restart Surface convergence");
    expect(note.textContent).not.toContain("reduced sampling");
  });

  it.each([3, 4])(
    "authors exact light placement in %iD Points for the next Surface entry",
    (dimension) => {
      const { controls, state, note, onEdit, input } = mount();
      state.renderMode = "points";
      if (dimension === 4) state.transforms = pentatope();
      sync(controls, state);
      expect(input("surfaceRigEnabled").disabled).toBe(false);
      expect(input("surfaceRigKeyPositionXNumber").disabled).toBe(false);
      expect(note.textContent).toContain("next Surface render");
      const before = structuredClone(state.surface.lighting);
      input("surfaceRigKeyPositionXNumber").value = "1.23456789";
      input("surfaceRigKeyPositionXNumber").dispatchEvent(
        new Event("change", { bubbles: true }),
      );
      expect(onEdit).toHaveBeenLastCalledWith(
        expect.objectContaining({
          lights: expect.arrayContaining([
            expect.objectContaining({ position: [1.23456789, 0.2, -1.05] }),
          ]),
        }),
        "commit",
      );
      expect(state.surface.lighting).toEqual(before);
    },
  );

  it("enables a new rig from a legacy Points scene", () => {
    const { controls, onEdit, input } = mount();
    sync(controls, initialState(false));
    input("surfaceRigEnabled").checked = true;
    input("surfaceRigEnabled").dispatchEvent(
      new Event("change", { bubbles: true }),
    );
    expect(onEdit).toHaveBeenLastCalledWith(
      expect.objectContaining({ lights: expect.any(Array) }),
      "commit",
    );
    expect(input("surfaceRigRimPositionYNumber").disabled).toBe(false);
  });

  it("commits exact numeric values in fresh rigs without mutating the source", () => {
    const { state, onEdit, input } = mount();
    const before = structuredClone(state.surface.lighting);
    const numeric = input("surfaceRigKeyIntensityNumber");
    numeric.value = "12.345678901";
    numeric.dispatchEvent(new Event("change", { bubbles: true }));
    expect(onEdit).toHaveBeenLastCalledWith(
      expect.objectContaining({
        lights: expect.arrayContaining([
          expect.objectContaining({ intensity: 12.345678901 }),
        ]),
      }),
      "commit",
    );
    expect(state.surface.lighting).toEqual(before);
    const first = onEdit.mock.calls[0][0];
    const live = input("surfaceRigKeyIntensity");
    live.value = "15";
    live.dispatchEvent(new Event("input", { bubbles: true }));
    expect(first.lights[0].intensity).toBe(12.345678901);
  });

  it("refuses invalid typed values without sending a document edit", () => {
    const { onEdit, input } = mount();
    const numeric = input("surfaceRigRoughnessNumber");
    numeric.value = "-1";
    numeric.dispatchEvent(new Event("change", { bubbles: true }));
    expect(onEdit).not.toHaveBeenCalled();
    expect(numeric.getAttribute("aria-invalid")).toBe("true");
    numeric.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    expect(Number(numeric.value)).toBe(0.52);
  });

  it("reflects imported values and non-unit normals without rewriting them", () => {
    const { controls, state, onEdit, input } = mount();
    state.surface.lighting!.lights[0].position[0] = 42.123456789;
    state.surface.lighting!.lights[0].normal = [0, 3, 0];
    state.surface.lighting!.lights[0].color = [5, 0.2, 0.1];
    sync(controls, state);
    expect(onEdit).not.toHaveBeenCalled();
    expect(Number(input("surfaceRigKeyPositionXNumber").value)).toBe(
      42.123456789,
    );
    expect(Number(input("surfaceRigKeyElevationNumber").value)).toBe(90);
    input("surfaceRigRoughness").value = "0.5";
    input("surfaceRigRoughness").dispatchEvent(
      new Event("input", { bubbles: true }),
    );
    expect(onEdit.mock.lastCall![0].lights[0].normal).toEqual([0, 3, 0]);
    expect(onEdit.mock.lastCall![0].lights[0].color).toEqual([5, 0.2, 0.1]);
  });

  it("authors an emitting-face direction and linear RGB color", () => {
    const { onEdit, input } = mount();
    input("surfaceRigKeyAzimuth").value = "90";
    input("surfaceRigKeyAzimuth").dispatchEvent(
      new Event("input", { bubbles: true }),
    );
    const normal = onEdit.mock.lastCall![0].lights[0].normal as number[];
    expect(Math.hypot(...normal)).toBeCloseTo(1, 12);
    expect(normal[0]).toBeGreaterThan(0.9);
    expect(normal[2]).toBeCloseTo(0, 12);
    input("surfaceRigKeyColor").value = "#804020";
    input("surfaceRigKeyColor").dispatchEvent(
      new Event("change", { bubbles: true }),
    );
    expect(onEdit.mock.lastCall![0].lights[0].color[0]).toBeCloseTo(
      (128 / 255) ** 2.2,
      12,
    );
  });

  it("shows millidegree aim values without changing the authored normal", () => {
    const { state, controls, onEdit, input } = mount();
    const normal = [...state.surface.lighting!.lights[0].normal];
    expect(input("surfaceRigKeyAzimuthNumber").value).toBe("2.617");
    expect(input("surfaceRigKeyElevationNumber").value).toBe("-9.718");
    sync(controls, state);
    expect(state.surface.lighting!.lights[0].normal).toEqual(normal);
    expect(onEdit).not.toHaveBeenCalled();
    input("surfaceRigKeyAzimuthNumber").value = "3.1234";
    input("surfaceRigKeyAzimuthNumber").dispatchEvent(
      new Event("change", { bubbles: true }),
    );
    expect(onEdit).not.toHaveBeenCalled();
    expect(
      input("surfaceRigKeyAzimuthNumber").getAttribute("aria-invalid"),
    ).toBe("true");
  });

  it("adds a camera exposure only once it is switched on, and removes it when off", () => {
    const { controls, state, onEdit, input } = mount(DEFAULT_SURFACE_LIGHTING);
    const change = (id: string, edit: (el: HTMLInputElement) => void) => {
      edit(input(id));
      input(id).dispatchEvent(new Event("change", { bubbles: true }));
      const lighting = onEdit.mock.lastCall![0] as SurfaceLighting;
      sync(controls, setSurfaceLighting(state, lighting));
      return lighting;
    };
    const rows = input("surfaceRigExposure").closest("div.hidden");
    expect(rows).not.toBeNull();

    const on = change("surfaceRigExposureEnabled", (el) => {
      el.checked = true;
    });
    expect(on.exposure).toBe(1);
    expect(rows!.classList.contains("hidden")).toBe(false);

    const brighter = change("surfaceRigExposureNumber", (el) => {
      el.value = "1.5";
    });
    expect(brighter).toEqual({ ...state.surface.lighting, exposure: 1.5 });

    const off = change("surfaceRigExposureEnabled", (el) => {
      el.checked = false;
    });
    expect(off).toEqual(state.surface.lighting);
    expect(off).not.toHaveProperty("exposure");

    const again = change("surfaceRigExposureEnabled", (el) => {
      el.checked = true;
    });
    expect(again.exposure).toBe(1.5);
  });

  it("does not carry one scene's exposure to another scene's lights", () => {
    const { controls, state, onEdit, input } = mount();
    expect(input("surfaceRigExposure").value).toBe("1.8");
    sync(controls, setSurfaceLighting(state, DEFAULT_SURFACE_LIGHTING));

    input("surfaceRigExposureEnabled").checked = true;
    input("surfaceRigExposureEnabled").dispatchEvent(
      new Event("change", { bubbles: true }),
    );

    expect(onEdit.mock.lastCall![0].exposure).toBe(1);
  });

  it("removes the optional rig when the master control is switched off", () => {
    const { controls, state, onEdit, input, host } = mount();
    input("surfaceRigEnabled").checked = false;
    input("surfaceRigEnabled").dispatchEvent(
      new Event("change", { bubbles: true }),
    );
    expect(onEdit).toHaveBeenLastCalledWith(undefined, "commit");
    sync(controls, setSurfaceLighting(state, undefined));
    expect(input("surfaceRigEnabled").checked).toBe(false);
    for (const range of host.querySelectorAll('input[type="range"]')) {
      expect(range.closest(".hidden")).not.toBeNull();
    }
  });

  it("does not emit edits from dormant controls", () => {
    const { controls, state, onEdit, input } = mount();
    sync(controls, { ...state, renderMode: "flame" });
    input("surfaceRigKeyIntensity").value = "50";
    input("surfaceRigKeyIntensity").dispatchEvent(
      new Event("input", { bubbles: true }),
    );
    expect(onEdit).not.toHaveBeenCalled();
    expect(state.surface.lighting!.lights[0].intensity).toBe(7);
  });
});

describe("the Real light switch", () => {
  /** A scene without a rig of its own, so the sun lights it. */
  function mountSunlit(edit: (state: AppState) => AppState = (state) => state) {
    const mounted = mount();
    const state = {
      ...edit(initialState(false)),
      renderMode: "surface" as const,
    };
    sync(mounted.controls, state);
    return { ...mounted, state };
  }
  const change = (el: HTMLInputElement, edit: Partial<HTMLInputElement>) => {
    Object.assign(el, edit);
    el.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const shown = (el: Element) => el.closest(".hidden") === null;

  it("switches on with an empty block and off by removing it", () => {
    const { controls, state, onRealLight, input } = mountSunlit();
    expect(input("surfaceRealLight").checked).toBe(false);

    change(input("surfaceRealLight"), { checked: true });
    expect(onRealLight).toHaveBeenLastCalledWith({}, "commit");

    sync(controls, setSurfaceRealLight(state, { exposure: 1.5 }));
    expect(input("surfaceRealLight").checked).toBe(true);
    change(input("surfaceRealLight"), { checked: false });
    expect(onRealLight).toHaveBeenLastCalledWith(undefined, "commit");
  });

  it("writes an exposure once its slider moves, and drops it back at 0", () => {
    const { controls, state, onRealLight, input } = mountSunlit();
    expect(shown(input("surfaceRealLightExposure"))).toBe(false);
    sync(controls, setSurfaceRealLight(state, {}));
    expect(shown(input("surfaceRealLightExposure"))).toBe(true);

    change(input("surfaceRealLightExposureNumber"), { value: "0.7" });
    expect(onRealLight).toHaveBeenLastCalledWith({ exposure: 0.7 }, "commit");

    sync(controls, setSurfaceRealLight(state, { exposure: 0.7 }));
    change(input("surfaceRealLightExposureNumber"), { value: "0" });
    expect(onRealLight).toHaveBeenLastCalledWith({}, "commit");
  });

  it("keeps the exposure when the mist moves, and the mist when the exposure does", () => {
    const { controls, state, onRealLight, input } = mountSunlit();
    sync(controls, setSurfaceRealLight(state, { exposure: 0.7 }));

    change(input("surfaceRealLightMistNumber"), { value: "0.3" });
    const both = { exposure: 0.7, mist: 0.3 };
    expect(onRealLight).toHaveBeenLastCalledWith(both, "commit");

    sync(controls, setSurfaceRealLight(state, both));
    change(input("surfaceRealLightExposureNumber"), { value: "0" });
    expect(onRealLight).toHaveBeenLastCalledWith({ mist: 0.3 }, "commit");

    sync(controls, setSurfaceRealLight(state, { mist: 0.3 }));
    change(input("surfaceRealLightMistNumber"), { value: "0" });
    expect(onRealLight).toHaveBeenLastCalledWith({}, "commit");
  });

  it("offers mist to sun-lit and lamp-lit scenes alike, in real light only", () => {
    const { controls, state, input } = mount(DEFAULT_SURFACE_LIGHTING);
    expect(shown(input("surfaceRealLightMist"))).toBe(false);

    sync(controls, setSurfaceRealLight(state, { mist: 0.25 }));
    expect(shown(input("surfaceRealLightMist"))).toBe(true);
    expect(input("surfaceRealLightMist").value).toBe("0.25");

    controls.setRealLightRefusal("webgpu");
    sync(controls, setSurfaceRealLight(state, { mist: 0.25 }));
    expect(shown(input("surfaceRealLightMist"))).toBe(false);
  });

  it("leaves the blur of the lens alone, also a blur of 0", () => {
    const { controls, state, input, onRealLight } = mount(undefined);
    for (const blur of [0, 0.03]) {
      sync(controls, setSurfaceRealLight(state, { blur, mist: 0.3 }));
      input("surfaceRealLightMist").value = "0";
      input("surfaceRealLightMist").dispatchEvent(new Event("input"));
      expect(onRealLight.mock.lastCall![0]).toEqual({ blur });
    }
  });

  it("shows a lamp-lit scene its own exposure, at the one the picture uses", () => {
    const { controls, state, onEdit, input } = mount(DEFAULT_SURFACE_LIGHTING);
    sync(controls, setSurfaceRealLight(state, {}));

    expect(shown(input("surfaceRealLightExposure"))).toBe(false);
    expect(shown(input("surfaceRigExposureEnabled"))).toBe(false);
    expect(shown(input("surfaceRigExposure"))).toBe(true);
    expect(input("surfaceRigExposure").value).toBe("1");

    change(input("surfaceRigExposureNumber"), { value: "2" });
    expect(onEdit.mock.lastCall![0].exposure).toBe(2);
  });

  it("rests the classic material defaults, which bounced light has no use for", () => {
    const { controls, state, host, input } = mount();
    expect(input("surfaceRigSpecular").disabled).toBe(false);

    sync(controls, setSurfaceRealLight(state, {}));

    for (const id of ["AmbientRed", "Specular", "Roughness"]) {
      expect(input(`surfaceRig${id}`).disabled).toBe(true);
      expect(input(`surfaceRig${id}Number`).disabled).toBe(true);
    }
    expect(input("surfaceRigKeyIntensity").disabled).toBe(false);
    expect(host.textContent).toContain(
      "Real light uses bounced light and each transform's finish instead.",
    );
  });

  it.each([
    ["webgpu", "needs WebGPU"],
    ["glass", "glass keeps its own light"],
    ["failed", "could not run"],
  ] as const)(
    "greys out beside its reason when refused (%s)",
    (refusal, says) => {
      const { controls, state, onRealLight, input } = mountSunlit((s) =>
        setSurfaceRealLight(s, {}),
      );
      expect(controls.real).toBe(true);

      controls.setRealLightRefusal(refusal);
      sync(controls, state);

      const reason = document.getElementById("surfaceRealLightReason")!;
      expect(reason.textContent).toContain(says);
      expect(shown(reason)).toBe(true);
      expect(input("surfaceRealLight").disabled).toBe(true);
      // The scene still asks for it, and gets it where it can run.
      expect(input("surfaceRealLight").checked).toBe(true);
      expect(controls.real).toBe(false);
      expect(shown(input("surfaceRealLightExposure"))).toBe(false);
      change(input("surfaceRealLight"), { checked: false });
      expect(onRealLight).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["points", false],
    ["surface", false],
    ["flame", true],
    ["solid", true],
  ] as const)("in %s mode its switch is disabled: %s", (mode, disabled) => {
    const { controls, state, input } = mountSunlit();
    sync(controls, { ...state, renderMode: mode });
    expect(input("surfaceRealLight").disabled).toBe(disabled);
  });
});

describe("the rows of a scene's one light", () => {
  const rows = (state: AppState, real = false) =>
    sceneLightRows(state, contextOf(state), real);
  const glass = (
    preset: Preset,
    settings: GlassSettings,
    groundPlane = true,
  ): AppState => ({
    ...setGlass(
      setRenderMode(presetLoadState(initialState(true), preset), "glass"),
      settings,
    ),
    groundPlane,
  });
  const allRest = { turn: true, ambient: true, environment: true };
  const noneRest = { turn: false, ambient: false, environment: false };

  it.each<[string, Preset]>([
    ["maps in 3D", "menger"],
    ["maps in 4D", "tesseract"],
    ["a formula in 3D", "mandelbulbClassic"],
    ["a formula in 4D", "mandelboxBrick"],
  ])("light Glass made of %s in the scene's own surroundings", (_, preset) => {
    expect(rows(glass(preset, { surroundings: "scene" }))).toEqual({
      text: "Changes apply immediately.",
      rest: noneRest,
    });
    const studio = rows(glass(preset, {}))!;
    expect(studio.rest).toEqual(allRest);
    expect(studio.text).toContain("The studio has its own light.");
  });

  it.each<Preset>(["glassPearls", "glassPearls4"])(
    "light the exact glass of %s, whatever surroundings the scene kept",
    (preset) => {
      expect(rows(glass(preset, {}))?.rest).toEqual(noneRest);
    },
  );

  it("rest in Glass when nothing there catches the light", () => {
    const own = { surroundings: "scene" } as const;
    expect(rows(glass("menger", own, false))?.rest).toEqual(allRest);
    expect(rows(glass("menger", own, false))?.text).toContain("Sealed");
    expect(
      rows(glass("menger", { ...own, look: "sealed" }, false))?.rest,
    ).toEqual(noneRest);
    // Exact glass is always clear.
    const pearls = rows(glass("glassPearls", { look: "sealed" }, false));
    expect(pearls?.rest).toEqual(allRest);
    expect(pearls?.text).not.toContain("Sealed");
  });

  it("stay live in Glass beside placed lights and Real light, which only Surface draws", () => {
    const state = setSurfaceRealLight(
      setSurfaceLighting(
        glass("menger", { surroundings: "scene" }),
        DEFAULT_SURFACE_LIGHTING,
      ),
      {},
    );
    expect(rows(state, true)?.rest).toEqual(noneRest);
    const surface = setRenderMode(state, "surface");
    expect(rows(surface, true)?.rest).toEqual({
      turn: false,
      ambient: true,
      environment: true,
    });
  });

  it("leave Points once lights are placed, and never show in Solid or Flame", () => {
    const points = initialState(true);
    expect(rows(points)?.rest).toEqual(noneRest);
    expect(
      rows(setSurfaceLighting(points, DEFAULT_SURFACE_LIGHTING)),
    ).toBeNull();
    for (const mode of ["solid", "flame"] as const)
      expect(rows(setRenderMode(points, mode))).toBeNull();
  });
});

it("keeps placed lights and Real light out of reach in Glass, with the reason", () => {
  const { controls, state, host, note } = mount();
  sync(controls, setRenderMode(state, "glass"));
  expect(note.textContent).toBe(
    "Real light and placed lights are for Surface.",
  );
  for (const control of host.querySelectorAll<HTMLInputElement>("input"))
    expect(control.disabled).toBe(true);
});

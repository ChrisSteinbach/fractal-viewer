// @vitest-environment jsdom
import { pentatope } from "../examples/presets-flakes";
import indexHtml from "./index.html?raw";
import { presetLoadState } from "./preset-load";
import { initialState } from "./state-initial";
import { setRenderMode } from "./state-view";
import type { AppState } from "./state-model";
import type { SurfaceParams } from "../surface/surface-params";
import { FOCUS_HINTS, FOCUS_TIMING } from "./surface-focus-controls";
import { Ui } from "./ui";
import type { UiHandlers } from "./ui-handlers";

const parsed = new DOMParser().parseFromString(indexHtml, "text/html");

beforeEach(() => {
  document.body.replaceChildren();
  for (const node of Array.from(parsed.body.children)) {
    if (node.tagName === "SCRIPT") continue;
    document.body.appendChild(document.importNode(node, true));
  }
});

// One macrotask per test drains jsdom's queued <details> toggle tasks
// (docs/test-suite-memory.md); without it every panel tree stays pinned.
afterEach(async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
});

const input = (id: string): HTMLInputElement =>
  document.getElementById(id) as HTMLInputElement;
const button = (id: string): HTMLButtonElement =>
  document.getElementById(id) as HTMLButtonElement;
const text = (id: string): string =>
  document.getElementById(id)?.textContent?.trim() ?? "";
const hidden = (id: string): boolean =>
  document.getElementById(id)!.classList.contains("hidden");

/** The distance slider is dragged here and not let go yet. */
function drag(to: string): void {
  const slider = input("surfaceFocusDistanceSlider");
  slider.value = to;
  slider.dispatchEvent(new Event("input"));
}

/** A blurred Surface scene, unless `surface` says otherwise. */
function scene(
  surface: Partial<SurfaceParams> = {},
  patch: Partial<AppState> = {},
): AppState {
  const base = initialState(true);
  return {
    ...base,
    renderMode: "surface",
    ...patch,
    surface: { ...base.surface, depthOfField: true, ...surface },
  };
}

/** The panel with its Depth section open, and what it asks for. */
function panel() {
  const ui = new Ui(document);
  const asked = {
    onSurfaceFocusDistance: vi.fn(),
    onSurfaceFocusSettled: vi.fn(),
    onSurfaceFocusCentre: vi.fn(),
    onSurfaceFocusPick: vi.fn(),
  };
  // Every other handler does nothing.
  ui.bind(
    new Proxy(asked, {
      get: (target, name) =>
        name in target ? target[name as keyof typeof asked] : () => undefined,
    }) as unknown as UiHandlers,
  );
  (document.getElementById("surfaceDepthSection") as HTMLDetailsElement).open =
    true;
  return { ui, ...asked };
}

describe("the panel's focus controls", () => {
  it("come up with Depth of Field and go with it", () => {
    const { ui } = panel();

    ui.updateLabels(scene({ depthOfField: false }));
    expect(hidden("surfaceFocusControls")).toBe(true);

    ui.updateLabels(scene());
    expect(hidden("surfaceFocusControls")).toBe(false);
  });

  it("offer the strength of the blur in real light only", () => {
    const { ui } = panel();

    ui.updateLabels(scene());
    expect(hidden("surfaceLensBlurRow")).toBe(true);
    expect(text("surfaceDepthTiming")).toBe(FOCUS_TIMING.ordinary);

    ui.updateLabels(scene({ realLight: { blur: 0.04 } }));
    expect(hidden("surfaceLensBlurRow")).toBe(false);
    expect(input("surfaceLensBlurSliderNumber").value).toBe("4.00");
    expect(text("surfaceLensBlurLabel")).toBe("4%");
    expect(text("surfaceDepthTiming")).toBe(FOCUS_TIMING.real);
  });

  it.each([
    ["3D", "menger", "glassPearls"],
    ["4D", "tesseract", "glassPearls4"],
  ] as const)(
    "tell of rounded glass that it has a lens, and of exact glass that it has none, in %s",
    (_, rounded, exact) => {
      const { ui } = panel();
      const glass = (preset: typeof rounded | typeof exact, blur?: number) => {
        const state = presetLoadState(initialState(true), preset);
        ui.updateLabels({
          ...setRenderMode(state, "glass"),
          surface: {
            ...state.surface,
            depthOfField: true,
            realLight: blur === undefined ? undefined : { blur },
          },
        });
        expect(hidden("surfaceDepthSection")).toBe(false);
        expect(hidden("surfaceFocusControls")).toBe(false);
      };

      glass(rounded);
      expect(text("surfaceDepthTiming")).toBe(FOCUS_TIMING.glass);
      expect(hidden("surfaceLensBlurRow")).toBe(true);
      // The strength that the scene's Real light has.
      glass(rounded, 0.03);
      expect(hidden("surfaceLensBlurRow")).toBe(false);
      expect(text("surfaceDepthTiming")).toBe(FOCUS_TIMING.glass);

      glass(exact, 0.03);
      expect(text("surfaceDepthTiming")).toBe(FOCUS_TIMING.ordinary);
      expect(hidden("surfaceLensBlurRow")).toBe(true);
    },
  );

  it("say what is sharp, in 3D and in 4D", () => {
    const { ui } = panel();

    ui.updateLabels(scene());
    expect(text("surfaceFocusHint")).toBe(FOCUS_HINTS.centre);
    expect(button("surfaceFocusCentreBtn").disabled).toBe(true);

    ui.updateLabels(scene({ focus: [1, 2, 3] }));
    expect(text("surfaceFocusHint")).toBe(FOCUS_HINTS.picked);
    expect(button("surfaceFocusCentreBtn").disabled).toBe(false);

    ui.updateLabels(scene({ focus: [1, 2, 3] }, { transforms: pentatope() }));
    expect(text("surfaceFocusHint")).toBe(FOCUS_HINTS.picked4D);
  });

  it("go back to the centre of the shape", () => {
    const { ui, onSurfaceFocusCentre } = panel();
    ui.updateLabels(scene({ focus: [1, 2, 3] }));

    button("surfaceFocusCentreBtn").click();

    expect(onSurfaceFocusCentre).toHaveBeenCalledOnce();
  });

  it("start and give up the wait for a click on the picture", () => {
    const { ui, onSurfaceFocusPick } = panel();
    ui.updateLabels(scene());
    const pick = button("surfaceFocusPickBtn");

    pick.click();
    expect(onSurfaceFocusPick).toHaveBeenLastCalledWith(true);

    ui.setSurfaceFocusPicking("waiting");
    expect(pick.getAttribute("aria-pressed")).toBe("true");
    expect(text("surfaceFocusHint")).toBe(FOCUS_HINTS.waiting);

    pick.click();
    expect(onSurfaceFocusPick).toHaveBeenLastCalledWith(false);
  });

  it("say when a click found only the backdrop, and go on waiting", () => {
    const { ui, onSurfaceFocusPick } = panel();
    ui.updateLabels(scene());

    ui.setSurfaceFocusPicking("missed");
    expect(text("surfaceFocusHint")).toBe(FOCUS_HINTS.missed);

    button("surfaceFocusPickBtn").click();
    expect(onSurfaceFocusPick).toHaveBeenLastCalledWith(false);
  });

  it("show how far off the sharp place is as the camera moves", () => {
    const { ui, onSurfaceFocusDistance } = panel();
    ui.updateLabels(scene());

    ui.setSurfaceFocusInView({ distance: 2.84567, radius: 1 });
    expect(input("surfaceFocusDistanceSliderNumber").value).toBe("2.846");
    const near = Number(input("surfaceFocusDistanceSlider").value);

    ui.setSurfaceFocusInView({ distance: 5, radius: 1 });
    expect(Number(input("surfaceFocusDistanceSlider").value)).toBeGreaterThan(
      near,
    );
    // Looking is not an edit.
    expect(onSurfaceFocusDistance).not.toHaveBeenCalled();
  });

  it("ask for the distance that the slider is dragged to", () => {
    const { ui, onSurfaceFocusDistance, onSurfaceFocusSettled } = panel();
    ui.updateLabels(scene());
    ui.setSurfaceFocusInView({ distance: 3, radius: 1 });

    drag("0.5");

    // Halfway between 0.02 and 10 radii, in equal steps of times so much.
    const [[distance]] = onSurfaceFocusDistance.mock.calls as [[number]];
    expect(distance).toBeCloseTo(Math.sqrt(0.02 * 10), 9);
    expect(onSurfaceFocusSettled).not.toHaveBeenCalled();

    input("surfaceFocusDistanceSlider").dispatchEvent(new Event("change"));
    expect(onSurfaceFocusSettled).toHaveBeenCalledOnce();
  });

  it("keep the slider under the pointer from a place beyond its ends", () => {
    const { ui, onSurfaceFocusDistance } = panel();
    ui.updateLabels(scene());
    ui.setSurfaceFocusInView({ distance: 0.0002, radius: 1 });

    drag("0.4");
    const [[distance]] = onSurfaceFocusDistance.mock.calls as [[number]];
    ui.setSurfaceFocusInView({ distance, radius: 1 });

    expect(input("surfaceFocusDistanceSlider").value).toBe("0.4");
  });

  it("take a typed distance nearer than the slider goes", () => {
    const { ui, onSurfaceFocusDistance, onSurfaceFocusSettled } = panel();
    ui.updateLabels(scene());
    ui.setSurfaceFocusInView({ distance: 3, radius: 1 });
    const number = input("surfaceFocusDistanceSliderNumber");

    number.value = "0.0004";
    number.dispatchEvent(new Event("change", { bubbles: true }));
    expect(onSurfaceFocusDistance).toHaveBeenLastCalledWith(0.0004);
    expect(onSurfaceFocusSettled).toHaveBeenCalledOnce();

    // The slider's nearest end is there from then on.
    ui.setSurfaceFocusInView({ distance: 0.0004, radius: 1 });
    const { min, value } = input("surfaceFocusDistanceSlider");
    expect([min, value]).toEqual(["0", "0"]);
  });

  it("show a place that is nearer than the slider goes as it is", () => {
    const { ui } = panel();
    ui.updateLabels(scene());

    ui.setSurfaceFocusInView({ distance: 0.00031, radius: 1 });

    expect(input("surfaceFocusDistanceSliderNumber").value).toBe("0.00031");
    expect(input("surfaceFocusDistanceSlider").value).toBe("0");
  });

  it("say when the camera has passed the sharp place", () => {
    const { ui } = panel();
    ui.updateLabels(scene({ focus: [1, 2, 3] }));

    ui.setSurfaceFocusInView({ distance: -0.4, radius: 1 });

    expect(text("surfaceFocusHint")).toBe(FOCUS_HINTS.behind);
  });

  it("keep to short sentences", () => {
    for (const hint of [
      ...Object.values(FOCUS_HINTS),
      ...Object.values(FOCUS_TIMING),
    ])
      expect(hint.split(/\s+/).length, hint).toBeLessThanOrEqual(16);
  });
});

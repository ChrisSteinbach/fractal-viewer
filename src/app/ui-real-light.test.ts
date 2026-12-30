// @vitest-environment jsdom
import { DEFAULT_SURFACE_LIGHTING } from "../look/surface-lighting";
import type { SurfaceFinish } from "../shape/types";
import indexHtml from "./index.html?raw";
import { initialState } from "./state-initial";
import type { AppState } from "./state-model";
import type { SurfaceParams } from "../surface/surface-params";
import { Ui } from "./ui";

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
const text = (id: string): string =>
  document.getElementById(id)?.textContent?.trim() ?? "";

/** A Surface scene with real light on, unless `surface` says otherwise. */
function scene(
  surface: Partial<SurfaceParams> = {},
  patch: Partial<AppState> = {},
): AppState {
  const base = initialState(true);
  return {
    ...base,
    renderMode: "surface",
    ...patch,
    surface: { ...base.surface, realLight: {}, ...surface },
  };
}

/** The rows real light replaces. */
const dormant = (): boolean[] =>
  ["fogSlider", "surfaceAmbientSlider", "surfaceEnvLightSlider"].map(
    (id) => input(id).disabled,
  );

describe("the panel around the Real light switch", () => {
  it("rests the rows a sunlit picture has no use for, and says why", () => {
    const ui = new Ui(document);

    ui.updateLabels(scene());

    expect(dormant()).toEqual([true, true, true]);
    expect(text("fogNote")).toContain("its own sky");
    expect(text("surfaceLightingDisclosure")).toContain("turn the sun");
  });

  it("promises no sky to a scene with its own lamps", () => {
    const ui = new Ui(document);

    ui.updateLabels(scene({ lighting: DEFAULT_SURFACE_LIGHTING }));

    expect(input("fogSlider").disabled).toBe(true);
    expect(text("fogNote")).toContain("Mist instead of Fog");
    expect(text("fogNote")).not.toContain("sky");
  });

  it("gives the rows back when it is switched off", () => {
    const ui = new Ui(document);
    ui.updateLabels(scene());

    ui.updateLabels(scene({ realLight: undefined }));

    expect(dormant()).toEqual([false, false, false]);
  });

  it("leaves another renderer's fog alone", () => {
    const ui = new Ui(document);

    ui.updateLabels(scene({}, { renderMode: "solid" }));

    expect(input("fogSlider").disabled).toBe(false);
  });

  it("keeps every row working where real light cannot run, and says why", () => {
    const ui = new Ui(document);
    ui.setRealLightRefusal("webgpu");

    ui.updateLabels(scene());

    expect(dormant()).toEqual([false, false, false]);
    expect(input("surfaceRealLight").disabled).toBe(true);
    expect(text("surfaceRealLightReason")).toContain("WebGPU");
  });

  it("says beside a mirror finish that it comes out nearly polished", () => {
    const ui = new Ui(document);
    const state = scene();
    const [map] = state.transforms;
    const showNote = (finish: SurfaceFinish, surface = {}): boolean => {
      ui.renderTransformEditor({ ...map, finish }, 0, state.transforms.length);
      ui.updateLabels(scene(surface));
      const note = document.getElementById("finishApplicabilityNote")!;
      return !note.classList.contains("hidden");
    };
    const metal = { shininess: 24, metalness: 1 };
    const chrome = { shininess: 96, metalness: 1, reflectionTint: 0 };

    expect(showNote(chrome)).toBe(true);
    expect(text("finishApplicabilityNote")).toContain("nearly polished");
    expect(showNote(metal)).toBe(false);
    expect(showNote(chrome, { realLight: undefined })).toBe(false);
  });
});

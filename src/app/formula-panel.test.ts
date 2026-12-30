// @vitest-environment jsdom
import type { Preset } from "../examples/presets-catalog";
import { GEAR_SHAPE } from "../shape/shapes";
import type { TwistAuthored } from "../shape/twist";
import { CHAIN_TWIST_CONTROL_IDS } from "./formula-panel";
import indexHtml from "./index.html?raw";
import { presetLoadState } from "./preset-load";
import { initialState } from "./state-initial";
import { setChainTwist, setShapeTrap } from "./state-subjects";
import { setGlass } from "./state-renderers";
import { setRenderMode } from "./state-view";
import type { AppState, RenderMode } from "./state-model";
import { type SurfaceColorSource } from "../surface/surface-params";
import { Ui } from "./ui";
import type { UiHandlers } from "./ui-handlers";

/** Chain twist, Shape trap and the Depth lift in the real markup
 * (docs/panel-ia.md). */
const parsed = new DOMParser().parseFromString(indexHtml, "text/html");

afterEach(async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
});

function panel(state: AppState): void {
  document.body.replaceChildren();
  for (const node of Array.from(parsed.body.children)) {
    if (node.tagName === "SCRIPT") continue;
    document.body.appendChild(document.importNode(node, true));
  }
  const ui = new Ui(document);
  ui.bind(new Proxy({} as UiHandlers, { get: () => vi.fn() }));
  if (state.renderMode === "surface") ui.setSurfaceSessionKind("escape");
  ui.updateLabels(state);
}

const scene = (preset: Preset, mode: RenderMode = "glass"): AppState =>
  setRenderMode(presetLoadState(initialState(true), preset), mode);
const withTwist = (state: AppState, twist: TwistAuthored): AppState =>
  setChainTwist(state, twist);
const withTrap = (state: AppState, geometry = false): AppState =>
  setShapeTrap(state, { shape: GEAR_SHAPE, geometry });
const colored = (state: AppState, colorSource: SurfaceColorSource): AppState =>
  setGlass(
    { ...state, surface: { ...state.surface, colorSource } },
    {
      look: "colored",
    },
  );

const byId = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const hidden = (id: string) => byId(id).classList.contains("hidden");
const note = (id: string) => (hidden(id) ? null : byId(id).textContent);
const disabled = (id: string) => byId<HTMLInputElement>(id).disabled;
const sections = () => [
  !hidden("chainTwistSection"),
  !hidden("surfaceTrapSection"),
];

const TURN: TwistAuthored = { rotation: [0.4, 0, 0] };

describe("Chain twist and Shape trap in Glass", () => {
  it.each([
    ["mandelboxClassic", [true, true]],
    ["mandelboxBrick", [true, true]],
    ["mandelbulbClassic", [true, true]],
    ["sierpinski", [false, false]],
    ["pentatope", [false, false]],
    ["mengerCarve", [false, false]],
    ["glassPearls", [false, false]],
  ] as const)("shows them for %s: %s", (preset, shown) => {
    panel(scene(preset));
    expect(sections()).toEqual(shown);
  });

  it("offers the turns through W on a 4D chain only", () => {
    panel(scene("mandelboxBrick"));
    expect(hidden("chainTwist4DRows")).toBe(false);
    panel(scene("mandelboxClassic"));
    expect(hidden("chainTwist4DRows")).toBe(true);
  });

  it.each([
    ["mandelboxClassic", true],
    ["mandelboxBrick", true],
    ["mandelbulbClassic", false],
  ] as const)("offers the trap as geometry on %s: %s", (preset, offered) => {
    panel(withTrap(scene(preset)));
    expect(!hidden("surfaceTrapGeometryRow")).toBe(offered);
  });
});

describe("a scene has either a chain twist or a shape trap", () => {
  it.each(["glass", "surface"] as const)(
    "rests the trap beside a live twist in %s",
    (mode) => {
      panel(withTwist(scene("mandelboxClassic", mode), TURN));
      expect(disabled("surfaceTrapShape")).toBe(true);
      expect(note("surfaceTrapNote")).toMatch(/Set the twist to zero/);
      expect(byId("surfaceTrapShape").getAttribute("aria-describedby")).toMatch(
        /\bsurfaceTrapNote\b/,
      );
      expect(disabled("chainTwistRotationXSlider")).toBe(false);
      expect(note("chainTwistNote")).toBeNull();
    },
  );

  it.each(["glass", "surface"] as const)(
    "rests every twist row, with its number, beside a trap in %s",
    (mode) => {
      panel(withTrap(scene("mandelboxClassic", mode)));
      for (const id of CHAIN_TWIST_CONTROL_IDS) {
        const row = byId(id).closest(".range-number-pair");
        const number = row?.querySelector<HTMLInputElement>(
          ".range-number-input",
        );
        expect([disabled(id), number?.disabled], id).toEqual([true, true]);
        expect(byId(id).getAttribute("aria-describedby"), id).toMatch(
          /\bchainTwistNote\b/,
        );
      }
      expect(note("chainTwistNote")).toMatch(/Choose None/);
      expect(disabled("surfaceTrapShape")).toBe(false);
    },
  );

  // A range starts at its minimum and goes on in steps, so ±π misses zero.
  it("can bring every twist slider back to zero exactly", () => {
    const sliders = Array.from(
      parsed.querySelectorAll<HTMLInputElement>('input[id*="Twist"]'),
    ).filter((input) => Number(input.min) < 0);
    expect(sliders).toHaveLength(20);
    for (const { id, min, step } of sliders) {
      const steps = -Number(min) / Number(step);
      expect(Math.abs(steps - Math.round(steps)), id).toBeLessThan(1e-9);
    }
  });

  it("frees the trap again when the twist is back at zero", () => {
    panel(withTwist(scene("mandelboxClassic"), { rotation: [0, 0, 0] }));
    expect(disabled("surfaceTrapShape")).toBe(false);
    expect(note("surfaceTrapNote")).toBeNull();
  });

  it("leaves the trap free, so that None can end a loaded scene with both", () => {
    panel(withTwist(withTrap(scene("mandelboxClassic", "surface")), TURN));
    expect(disabled("surfaceTrapShape")).toBe(false);
    expect(disabled("chainTwistRotationXSlider")).toBe(true);
  });
});

describe("a shape trap that nothing shows", () => {
  it("names the color source that shows it", () => {
    panel(withTrap(colored(scene("mandelboxClassic"), "transform")));
    expect(note("surfaceTrapNote")).toMatch(
      /^Nothing shows this trap yet\..+or use it as geometry\.$/,
    );
  });

  it("offers no geometry on the Mandelbulb, where it cannot be used", () => {
    panel(withTrap(colored(scene("mandelbulbClassic"), "palette")));
    expect(note("surfaceTrapNote")).toMatch(/in Scene color\.$/);
  });

  it("says in Clear glass that it has no color", () => {
    panel(withTrap(scene("mandelboxClassic")));
    expect(note("surfaceTrapNote")).toMatch(/^Clear glass has no color/);
  });

  it("says nothing once the trap is the chosen color", () => {
    panel(withTrap(colored(scene("mandelboxBrick"), "shapeTrap")));
    expect(note("surfaceTrapNote")).toBeNull();
  });

  it("says nothing once the trap is part of the object, Clear glass included", () => {
    panel(withTrap(scene("mandelboxClassic"), true));
    expect(note("surfaceTrapNote")).toBeNull();
  });
});

describe("the Depth lift in Glass", () => {
  it.each(["sierpinski", "pentatope"] as const)(
    "stays live on %s, a skin grown on points",
    (preset) => {
      panel(scene(preset));
      expect(disabled("depthLiftZSlider")).toBe(false);
      expect(note("depthLiftDormantNote")).toBeNull();
      expect(byId("depthLiftEditHint").textContent).toMatch(/new Glass skin/);
    },
  );

  it.each([
    "mandelboxClassic",
    "mandelboxBrick",
    "mengerCarve",
    "glassPearls",
    "glassPearls4",
  ] as const)("rests beside its reason on %s", (preset) => {
    panel(scene(preset));
    for (const id of ["depthLiftZSlider", "depthLiftWSlider"]) {
      expect(disabled(id), id).toBe(true);
    }
    expect(note("depthLiftDormantNote")).toMatch(/drawn from a formula/);
    expect(byId("depthLiftEditHint").textContent).not.toMatch(/Glass skin/);
  });
});

// @vitest-environment jsdom
/**
 * A PAINT DOES NOT DEPEND ON THE ONE BEFORE IT. The panel is painted onto the same
 * controls again and again, so a part that only ever switches something on, or that
 * paints under a condition, leaves behind what an earlier scene put there. A test
 * that looks at one row after one step finds such a fault only where somebody
 * thought of it. This compares everything a used panel shows with a fresh one.
 */
import { Ui } from "./ui";
import { mountPanel, panelPainter, usePanelMarkup } from "./ui-panel.fixture";
import { pentatope } from "../examples/presets-flakes";
import {
  PRESET_MENGER_TWISTS,
  PRESET_SPHAIRAHEDRONS,
  PRESET_SPHERE_INVERSIONS,
} from "../examples/presets-tables";
import { initialState } from "./state-initial";
import { RENDER_MODES } from "./state-model";
import type { AppState } from "./state-model";

usePanelMarkup();

const base: AppState = { ...initialState(true), selectedTransform: 0 };
/** Those that differ most in what the panel shows of them. */
const SCENES: Record<string, AppState> = {
  "a plain scene": base,
  "a scene of one map": { ...base, transforms: base.transforms.slice(0, 1) },
  "a 4D scene with a final lens": {
    ...base,
    transforms: pentatope(),
    finalTransform: { ...base.transforms[0], id: 99 },
    selectedTransform: "final",
  },
  "a Sphere inversion": {
    ...base,
    sphereInversion: PRESET_SPHERE_INVERSIONS.inversionPearls!(),
  },
  "a Menger carve": {
    ...base,
    mengerTwist: PRESET_MENGER_TWISTS.mengerCarve!(),
  },
  "a 4D Menger carve": {
    ...base,
    mengerTwist: PRESET_MENGER_TWISTS.mengerCarve4!(),
  },
  "a Sphairahedron": {
    ...base,
    sphairahedron: PRESET_SPHAIRAHEDRONS.sphairaQuasisphere!(),
  },
};

/** What a person finds in the panel, line by line: every element that is not
 * hidden, with its text, its value and its state. Which groups of the map editor
 * stand open is left out, because the panel remembers that on purpose. */
function whatThePanelShows(): string[] {
  const lines: string[] = [];
  const numbered = new Map<string, string>();
  /** Ids that the panel hands out by counting mean the same with any number. */
  const plain = (text: string): string =>
    text.replace(/\b(range-number-\w+-|dynamicRangeReadout)\d+/g, (id) => {
      if (!numbered.has(id)) numbered.set(id, `id#${String(numbered.size)}`);
      return numbered.get(id)!;
    });
  const visit = (element: Element, depth: number): void => {
    if (element.classList.contains("hidden")) return;
    const parts = [element.tagName.toLowerCase()];
    for (const { name, value } of element.attributes)
      if (name !== "open" && value !== "")
        parts.push(`${name}="${plain(value)}"`);
    if (
      element instanceof HTMLInputElement ||
      element instanceof HTMLSelectElement ||
      element instanceof HTMLButtonElement ||
      element instanceof HTMLOptionElement
    ) {
      parts.push(element.disabled ? "off" : "on", element.value);
      if (element instanceof HTMLInputElement && element.checked)
        parts.push("checked");
    }
    for (const node of element.childNodes)
      if (node.nodeType === Node.TEXT_NODE && node.textContent!.trim())
        parts.push(node.textContent!.trim());
    lines.push(" ".repeat(depth) + parts.join(" "));
    for (const child of element.children) visit(child, depth + 1);
  };
  visit(document.getElementById("panel")!, 0);
  return lines;
}

function freshly(state: AppState): string[] {
  mountPanel();
  panelPainter(new Ui(document))(state);
  return whatThePanelShows();
}

describe.each(Object.keys(SCENES))("%s", (name) => {
  it("looks the same after every other scene as on a fresh panel", () => {
    const drawnBy = (mode: number, scene = SCENES[name]): AppState => ({
      ...scene,
      renderMode: RENDER_MODES[mode % RENDER_MODES.length],
    });
    const fresh = RENDER_MODES.map((_, mode) => freshly(drawnBy(mode)));
    mountPanel();
    const paint = panelPainter(new Ui(document));

    // Every other scene comes before this one, each in another renderer.
    for (const [i, [before, other]] of Object.entries(SCENES).entries()) {
      paint(drawnBy(i + 2, other));
      paint(drawnBy(i));

      expect(whatThePanelShows(), `after ${before}`).toEqual(
        fresh[i % RENDER_MODES.length],
      );
    }
  });

  it("does not change when it is painted a second time", () => {
    const paint = panelPainter(new Ui(document));
    paint(SCENES[name]);
    const once = whatThePanelShows();

    paint(SCENES[name]);

    expect(whatThePanelShows()).toEqual(once);
  });
});

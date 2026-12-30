// @vitest-environment jsdom
import { Ui } from "./ui";
import { initialState } from "./state-initial";
import { setMengerTwist } from "./state-subjects";
import type { AppState } from "./state-model";
import indexHtml from "./index.html?raw";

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

function wRowsHidden(): boolean | undefined {
  return document
    .getElementById("mengerTwist4DRows")
    ?.classList.contains("hidden");
}

function carve3D(renderMode: AppState["renderMode"]): AppState {
  return setMengerTwist({ ...initialState(true), renderMode }, { levels: 3 });
}

function carve4D(renderMode: AppState["renderMode"]): AppState {
  return setMengerTwist(
    { ...initialState(true), renderMode },
    { levels: 3, w: { rotation: { xw: 0.3 } } },
  );
}

describe("Menger carve section", () => {
  it.each(["points", "surface", "flame", "solid"] as const)(
    "shows the W rows of a 4D carve in %s",
    (mode) => {
      const ui = new Ui(document);

      ui.updateLabels(carve4D(mode));

      expect(wRowsHidden()).toBe(false);
    },
  );

  it.each(["points", "surface", "flame", "solid"] as const)(
    "hides the W rows of a 3D carve in %s",
    (mode) => {
      const ui = new Ui(document);

      ui.updateLabels(carve3D(mode));

      expect(wRowsHidden()).toBe(true);
    },
  );

  it("hides the W rows again when a 3D carve follows a 4D one", () => {
    const ui = new Ui(document);
    ui.updateLabels(carve4D("flame"));

    ui.updateLabels(carve3D("points"));

    expect(wRowsHidden()).toBe(true);
  });
});

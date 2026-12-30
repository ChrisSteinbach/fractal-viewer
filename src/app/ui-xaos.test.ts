// @vitest-environment jsdom
import { Ui } from "./ui";
import { defaultTransforms } from "../examples/presets-flakes";
import { fernSpongeIsolated } from "../examples/presets-compositions";
import { PRESET_NAMES } from "../examples/presets-catalog";
import type { Transform } from "../shape/types";
import { usePanelMarkup, noopHandlers } from "./ui-panel.fixture";

usePanelMarkup();

/** One matrix cell's `<input>`, by its `Chi from transform N to transform M`
 * aria-label — 1-indexed like the on-screen headers. */
function xaosCell(from: number, to: number): HTMLInputElement {
  const input = document.querySelector<HTMLInputElement>(
    `#xaosMatrixContainer input[aria-label="Chi from transform ${from} to transform ${to}"]`,
  );
  if (!input) throw new Error(`No Xaos cell for ${from} -> ${to}`);
  return input;
}

describe("Ui.renderXaosSection — the matrix", () => {
  it("reads block-diagonal for the xaos reachability preset: within-block 1s, cross-block 0s", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderXaosSection(fernSpongeIsolated());

    expect(xaosCell(1, 2).value).toBe("1"); // fern -> fern
    expect(xaosCell(1, 5).value).toBe("0"); // fern -> sponge
    expect(xaosCell(5, 6).value).toBe("1"); // sponge -> sponge
    expect(xaosCell(5, 1).value).toBe("0"); // sponge -> fern
  });

  it("reads a hand-authored leak value on the cell it lives on", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0.5],
        chaos: [1, 0.4],
      },
      {
        id: 1,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0.5],
      },
    ];
    ui.renderXaosSection(transforms);
    expect(xaosCell(1, 2).value).toBe("0.4");
    expect(xaosCell(2, 1).value).toBe("1"); // absent row reads classic 1
  });

  it("shows the degenerate all-zero row's warning inline on that row, not elsewhere", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0.5],
        chaos: [0, 0],
      },
      {
        id: 1,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0.5],
      },
    ];
    ui.renderXaosSection(transforms);
    const rows = document.querySelectorAll("#xaosMatrixContainer tbody tr");
    expect(rows[0].textContent).toContain("falls back to the global table");
    expect(rows[1].textContent).not.toContain("falls back");
  });

  it("commits a cell edit through onXaosCell, and restores on a bad value without calling it", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderXaosSection([
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0.5],
      },
      {
        id: 1,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0.5],
      },
    ]);

    const cell = xaosCell(1, 2);
    expect(cell.value).toBe("1"); // classic default at render time
    expect(cell.getAttribute("aria-describedby")).toBe("xaosEditHint");
    cell.value = "0.3";
    cell.dispatchEvent(new Event("change"));
    expect(handlers.onXaosCell).toHaveBeenCalledWith(0, 1, 0.3);

    // A bad commit restores the value that was on screen when THIS cell was
    // built (main.ts's onXaosCell resyncs the whole section on every good
    // commit — see renderXaosSection's own doc — so in the running app the
    // next cell's "previous" is always fresh; this handler is a noop mock,
    // so no resync happens here and the snapshot stays the render-time one).
    cell.value = "";
    cell.dispatchEvent(new Event("change"));
    expect(handlers.onXaosCell).toHaveBeenCalledTimes(1);
    expect(cell.value).toBe("1");
  });

  it("shows a helper note instead of a matrix for a single transform", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderXaosSection([
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0.5],
      },
    ]);
    expect(document.getElementById("xaosMatrixContainer")?.textContent).toBe(
      "",
    );
    expect(
      document.getElementById("xaosMatrixNote")?.classList.contains("hidden"),
    ).toBe(false);
  });
});

function xaosLeakSliders(): HTMLInputElement[] {
  return Array.from(
    document.querySelectorAll<HTMLInputElement>(
      '#xaosLeakRows input[type="range"]',
    ),
  );
}

describe("Ui.renderXaosSection — the leak dial", () => {
  it("shows exactly one dial for the xaos reachability preset's one block pair, reading 0", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderXaosSection(fernSpongeIsolated());
    const sliders = xaosLeakSliders();
    expect(sliders).toHaveLength(1);
    expect(sliders[0].value).toBe("0");
  });

  it("hides the leak rows entirely for a single-block (untouched) system", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderXaosSection(defaultTransforms());
    expect(
      document.getElementById("xaosLeakRows")?.classList.contains("hidden"),
    ).toBe(true);
    expect(xaosLeakSliders()).toHaveLength(0);
  });

  it("drives onXaosLeak with the block indices and phase, input live and change once", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderXaosSection(fernSpongeIsolated());

    const slider = xaosLeakSliders()[0];
    expect(slider.getAttribute("aria-describedby")?.split(/\s+/)).toContain(
      "xaosEditHint",
    );
    slider.value = "0.02";
    slider.dispatchEvent(new Event("input"));
    expect(handlers.onXaosLeak).toHaveBeenCalledWith(
      [0, 1, 2, 3],
      Array.from({ length: 20 }, (_, i) => i + 4),
      0.02,
      "input",
    );
    slider.dispatchEvent(new Event("change"));
    expect(handlers.onXaosLeak).toHaveBeenLastCalledWith(
      [0, 1, 2, 3],
      Array.from({ length: 20 }, (_, i) => i + 4),
      0.02,
      "commit",
    );
  });
});

describe("Ui Hybrid schedule controls", () => {
  it("installs a selected source immediately and snapshots only on button press", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    const source = document.getElementById(
      "scheduleSource",
    ) as HTMLSelectElement;

    source.value = "preset:menger";
    source.dispatchEvent(new Event("change"));
    expect(handlers.onScheduleSource).toHaveBeenCalledWith("preset:menger");
    expect(handlers.onScheduleSnapshot).not.toHaveBeenCalled();

    document.getElementById("scheduleSnapshotBtn")?.click();
    expect(handlers.onScheduleSnapshot).toHaveBeenCalledTimes(1);
  });

  it("authors depth on input and settles once on change", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    const slider = document.getElementById(
      "scheduleDepthSlider",
    ) as HTMLInputElement;

    slider.value = "3";
    slider.dispatchEvent(new Event("input"));
    slider.dispatchEvent(new Event("change"));

    expect(handlers.onScheduleDepth).toHaveBeenNthCalledWith(1, 3, "input");
    expect(handlers.onScheduleDepth).toHaveBeenNthCalledWith(2, 3, "commit");
    expect(handlers.onScheduleDepth).toHaveBeenCalledTimes(2);
  });

  it("associates every schedule editor with its settlement timing", () => {
    for (const id of [
      "scheduleSource",
      "scheduleSnapshotBtn",
      "scheduleDepthSlider",
    ]) {
      expect(
        document.getElementById(id)?.getAttribute("aria-describedby"),
        id,
      ).toBe("scheduleEditHint");
    }
    expect(
      document
        .getElementById("scheduleEditHint")
        ?.textContent?.replace(/\s+/g, " "),
    ).toMatch(/copies it\. Changes update Points/i);
  });
});

describe("Ui Xaos add-as-block gesture", () => {
  it("applies on select and resets the picker to its placeholder", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);

    const source = document.getElementById(
      "xaosAddSource",
    ) as HTMLSelectElement;
    expect(source.closest("#presetSection")).not.toBeNull();
    expect(source.closest("#xaosSection")).toBeNull();
    for (const id of ["xaosAddSource", "xaosBalanceWeights"]) {
      expect(
        document.getElementById(id)?.getAttribute("aria-describedby"),
      ).toBe("xaosAddHint");
    }
    (
      document.getElementById("xaosBalanceWeights") as HTMLInputElement
    ).checked = false;
    source.value = "__duplicate";
    source.dispatchEvent(new Event("change"));
    expect(handlers.onXaosAddBlock).toHaveBeenCalledWith("__duplicate", false);
    expect(source.value).toBe("");
  });

  it("ignores placeholder selection", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);

    const source = document.getElementById(
      "xaosAddSource",
    ) as HTMLSelectElement;
    source.value = "";
    source.dispatchEvent(new Event("change"));
    expect(handlers.onXaosAddBlock).not.toHaveBeenCalled();
  });

  it("labels the separate Workflow action and points back to Scene Xaos editing", () => {
    new Ui(document);
    const systems = document.getElementById("presetSection");
    expect(systems?.querySelector(":scope > summary")?.textContent).toBe(
      "Systems",
    );
    expect(
      Array.from(systems?.querySelectorAll(".editor-group-title") ?? []).map(
        (heading) => heading.textContent,
      ),
    ).toEqual(["Replace or explore"]);
    expect(
      document.getElementById("xaosAddHint")?.textContent?.replace(/\s+/g, " "),
    ).toMatch(/separate copy.*Edit its links in Xaos/i);
    expect(
      document
        .querySelector("#xaosSection .panel-explainer")
        ?.textContent?.replace(/\s+/g, " "),
    ).toContain("Enable Combine systems under Systems");
  });

  it("hides the combine-systems group behind an enabling checkbox", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    const group = document.getElementById("combineSystemsGroup")!;
    const checkbox = document.getElementById(
      "combineSystemsCheckbox",
    ) as HTMLInputElement;
    expect(group.classList.contains("hidden")).toBe(true);
    expect(checkbox.checked).toBe(false);
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event("change", { bubbles: true }));
    expect(group.classList.contains("hidden")).toBe(false);
    checkbox.checked = false;
    checkbox.dispatchEvent(new Event("change", { bubbles: true }));
    expect(group.classList.contains("hidden")).toBe(true);
  });

  it("clones the preset menu's options with a preset: prefix, exactly like the schedule picker", () => {
    new Ui(document);
    const values = Array.from(
      document.querySelectorAll<HTMLOptionElement>(
        "#xaosAddSourcePresets option",
      ),
    ).map((o) => o.value);
    // DOM order (index.html's menu groups presets under optgroups like
    // "Escape-time"/"Flame"/"4D"), not PRESETS' object-key order — same
    // set-equality check as the "preset menu" group in ui-library.test.ts.
    expect(values.sort()).toEqual(
      PRESET_NAMES.map((p) => `preset:${p}`).sort(),
    );
  });

  it("leaves the preset menu's ready-made scenes out of the clone", () => {
    // They share that menu but are whole scene documents, not systems a
    // composition can take as its source: main.ts's resolver reads
    // `preset:`/`saved:` keys, so a cloned `preset:starter:…` would resolve
    // to nothing and toast.
    new Ui(document);
    for (const id of ["xaosAddSourcePresets", "scheduleSourcePresets"]) {
      const values = Array.from(
        document.querySelectorAll<HTMLOptionElement>(`#${id} option`),
      ).map((o) => o.value);
      expect(values.some((value) => value.includes("starter:"))).toBe(false);
    }
  });

  it("setXaosAddSourceSavedScenes populates the saved-scenes optgroup", () => {
    const ui = new Ui(document);
    ui.setXaosAddSourceSavedScenes([{ id: "abc", createdAt: 0 }]);
    const options = Array.from(
      document.querySelectorAll<HTMLOptionElement>(
        "#xaosAddSourceSaved option",
      ),
    );
    expect(options).toHaveLength(1);
    expect(options[0].value).toBe("saved:abc");
  });

  it("resetXaosAddSource snaps the picker back to its placeholder", () => {
    const ui = new Ui(document);
    const source = document.getElementById(
      "xaosAddSource",
    ) as HTMLSelectElement;
    source.value = "__duplicate";
    ui.resetXaosAddSource();
    expect(source.value).toBe("");
  });
});

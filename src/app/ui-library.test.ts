// @vitest-environment jsdom
import { Ui } from "./ui";
import {
  beginSampledSolidStatus,
  progressSampledSolidStatus,
  resolveSampledSolidResolution,
} from "./solid-render-status";
import { PRESET_NAMES } from "../examples/presets-catalog";
import { SURFACE_LIGHTING_STARTERS } from "./surface-lighting-starters";
import { usePanelMarkup, noopHandlers } from "./ui-panel.fixture";

usePanelMarkup();

describe("preset menu", () => {
  // Guards against the menu and the preset registry drifting apart — e.g. a
  // startup or new system that has no <option> and so can never be selected.
  it("offers exactly the registered presets", () => {
    const select = document.getElementById("presetSelect") as HTMLSelectElement;
    expect(select.closest("label")?.firstChild?.textContent?.trim()).toBe(
      "Replace with preset",
    );
    expect(select.getAttribute("aria-label")).toBe(
      "Replace system with preset",
    );
    const values = Array.from(
      document.querySelectorAll<HTMLOptionElement>("#presetSelect option"),
    )
      .map((o) => o.value)
      .filter((v) => v !== "");
    expect(values.sort()).toEqual([...PRESET_NAMES].sort());
  });
});

describe("preset menu morph marks", () => {
  const option = (value: string): HTMLOptionElement =>
    document.querySelector<HTMLOptionElement>(
      `#presetSelect option[value="${value}"]`,
    )!;

  it("marks the entries that morph and shows the hint under the menu", () => {
    const ui = new Ui(document);
    const hint = document.getElementById("presetMorphHint")!;

    ui.setPresetMorphMarks(
      new Map([
        ["menger", true],
        ["sierpinski", false],
      ]),
      "Marked “morphs”: 1 preset that morphs in Surface from the timeline's last keyframe.",
    );

    expect(option("menger").textContent).toBe("Menger Sponge · morphs");
    expect(option("sierpinski").textContent).toBe("Sierpinski Tetrahedron");
    expect(hint.classList.contains("hidden")).toBe(false);
    expect(hint.textContent).toContain("1 preset");
  });

  it("marks a starter entry by its value", () => {
    const ui = new Ui(document);

    ui.setPresetMorphMarks(new Map([["starter:cathedral", true]]), "");

    expect(option("starter:cathedral").textContent).toBe(
      "Menger Cathedral · morphs",
    );
  });

  it("restores every name and hides the hint when marks no longer apply", () => {
    const ui = new Ui(document);
    const hint = document.getElementById("presetMorphHint")!;
    ui.setPresetMorphMarks(new Map([["menger", true]]), "Checking…");

    ui.setPresetMorphMarks(null, null);

    expect(option("menger").textContent).toBe("Menger Sponge");
    expect(hint.classList.contains("hidden")).toBe(true);
    expect(hint.textContent).toBe("");
  });

  it("names a multi-line entry as the menu shows it", () => {
    const ui = new Ui(document);

    ui.setPresetMorphMarks(new Map([["hybridChainQuaternion", true]]), "");

    expect(option("hybridChainQuaternion").textContent).toBe(
      "Hybrid Chain Quaternion · morphs",
    );
  });

  it("describes the menu by the hint", () => {
    new Ui(document);

    expect(
      document.getElementById("presetSelect")!.getAttribute("aria-describedby"),
    ).toBe("presetMorphHint");
  });

  it("lists every entry the menu loads, starters included, in menu order", () => {
    const ui = new Ui(document);

    const values = ui.presetMenuValues();

    expect(values.slice(0, SURFACE_LIGHTING_STARTERS.length)).toEqual(
      SURFACE_LIGHTING_STARTERS.map(({ id }) => `starter:${id}`),
    );
    expect(values[SURFACE_LIGHTING_STARTERS.length]).toBe("default");
    expect(values).not.toContain("");
  });
});

describe("Ui preset menu", () => {
  it("fires onPreset for the chosen value, then resets to the placeholder", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);

    const select = document.getElementById("presetSelect") as HTMLSelectElement;
    select.value = "dodecahedron";
    select.dispatchEvent(new Event("change"));

    expect(handlers.onPreset).toHaveBeenCalledWith("dodecahedron");
    // Snaps back so the menu reads as an action, not a persistent mode.
    expect(select.value).toBe("");
  });

  it("ignores reselecting the placeholder", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);

    const select = document.getElementById("presetSelect") as HTMLSelectElement;
    select.value = "";
    select.dispatchEvent(new Event("change"));

    expect(handlers.onPreset).not.toHaveBeenCalled();
  });
});

describe("Ui surprise button", () => {
  function surpriseBtn(): HTMLButtonElement {
    return document.getElementById("surpriseBtn") as HTMLButtonElement;
  }

  it("fires onSurprise when Surprise Me is clicked", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    surpriseBtn().click();
    expect(handlers.onSurprise).toHaveBeenCalledOnce();
  });
});

describe("Ui drift button", () => {
  function driftBtn(): HTMLButtonElement {
    return document.getElementById("driftBtn") as HTMLButtonElement;
  }

  it("fires onDriftToggle when Drift is clicked", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    driftBtn().click();
    expect(handlers.onDriftToggle).toHaveBeenCalledOnce();
  });

  it("swaps the drift button between idle and stop states", () => {
    const ui = new Ui(document);

    ui.setDriftActive(true);
    expect(driftBtn().textContent).toBe("■ Stop drifting");
    expect(driftBtn().getAttribute("aria-pressed")).toBe("true");
    expect(driftBtn().classList.contains("btn-blue")).toBe(true);
    expect(driftBtn().classList.contains("btn-ghost")).toBe(false);

    ui.setDriftActive(false);
    expect(driftBtn().textContent).toBe("▶ Drift");
    expect(driftBtn().getAttribute("aria-pressed")).toBe("false");
    expect(driftBtn().classList.contains("btn-ghost")).toBe(true);
    expect(driftBtn().classList.contains("btn-blue")).toBe(false);
  });

  it("disables the drift button with an explanation under reduced motion, and restores the authored title when available", () => {
    const ui = new Ui(document);
    const authoredTitle = driftBtn().title;

    ui.setDriftAvailable(false);
    expect(driftBtn().disabled).toBe(true);
    expect(driftBtn().title).toBe(
      "Unavailable: your system asks for reduced motion",
    );

    ui.setDriftAvailable(true);
    expect(driftBtn().disabled).toBe(false);
    expect(driftBtn().title).toBe(authoredTitle);
  });
});

describe("Ui undo/redo controls", () => {
  function undoBtn(): HTMLButtonElement {
    return document.getElementById("undoBtn") as HTMLButtonElement;
  }
  function redoBtn(): HTMLButtonElement {
    return document.getElementById("redoBtn") as HTMLButtonElement;
  }

  it("starts with both buttons disabled, from the markup", () => {
    new Ui(document);
    expect(undoBtn().disabled).toBe(true);
    expect(redoBtn().disabled).toBe(true);
  });

  it("enables undo and leaves redo disabled when only undo is available", () => {
    const ui = new Ui(document);
    ui.setUndoRedo(true, false);
    expect(undoBtn().disabled).toBe(false);
    expect(redoBtn().disabled).toBe(true);
  });

  it("enables redo and leaves undo disabled when only redo is available", () => {
    const ui = new Ui(document);
    ui.setUndoRedo(false, true);
    expect(undoBtn().disabled).toBe(true);
    expect(redoBtn().disabled).toBe(false);
  });

  it("fires onUndo when Undo is clicked", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    // Disabled buttons (the markup's starting state) don't dispatch clicks.
    ui.setUndoRedo(true, true);
    undoBtn().click();
    expect(handlers.onUndo).toHaveBeenCalledOnce();
  });

  it("fires onRedo when Redo is clicked", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.setUndoRedo(true, true);
    redoBtn().click();
    expect(handlers.onRedo).toHaveBeenCalledOnce();
  });

  // The row is position: sticky (style.css). jsdom lays nothing out, so this
  // reports what a browser would: the panel at the viewport top with the
  // stylesheet's 20px top padding, scrolled to `scrollTop`, and the row's
  // top at `rowTop`. A pinned row sits exactly at the content edge (20).
  function scrollPanel(rowTop: number, scrollTop: number): HTMLElement {
    const panel = document.getElementById("panel")!;
    const row = document.getElementById("undoRedoRow")!;
    panel.style.paddingTop = "20px";
    Object.defineProperty(panel, "scrollTop", {
      configurable: true,
      value: scrollTop,
    });
    panel.getBoundingClientRect = () => ({ top: 0 }) as DOMRect;
    row.getBoundingClientRect = () => ({ top: rowTop }) as DOMRect;
    panel.dispatchEvent(new Event("scroll"));
    return row;
  }

  it("marks Undo/Redo pinned once the panel scrolls it to the content edge", () => {
    new Ui(document);
    const row = scrollPanel(20, 400);
    expect(row.classList.contains("pinned")).toBe(true);
  });

  it("leaves Undo/Redo unpinned while it still scrolls with the content", () => {
    new Ui(document);
    const row = scrollPanel(60, 77);
    expect(row.classList.contains("pinned")).toBe(false);
  });

  it("unpins Undo/Redo when the panel scrolls back to the top", () => {
    new Ui(document);
    scrollPanel(20, 400);
    const row = scrollPanel(137, 0);
    expect(row.classList.contains("pinned")).toBe(false);
  });
});

describe("Ui collection gallery", () => {
  const saved = (
    id: string,
    thumbnail = "data:image/jpeg;base64,x",
    createdAt = 1_700_000_000_000,
  ) => ({ id, encoded: `v1=${id}`, thumbnail, createdAt });

  const cards = () => document.querySelectorAll("#galleryGrid .gallery-card");

  it("opens the modal with one card per saved scene", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.openGallery([saved("a"), saved("b")]);
    expect(
      document.getElementById("galleryModal")?.classList.contains("hidden"),
    ).toBe(false);
    expect(cards()).toHaveLength(2);
  });

  it("shows the empty-state and no cards for an empty collection", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.openGallery([]);
    expect(
      document.getElementById("galleryEmpty")?.classList.contains("hidden"),
    ).toBe(false);
    expect(cards()).toHaveLength(0);
  });

  it("renders a thumbnail img when present and a placeholder when blank", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.openGallery([
      saved("withThumb", "data:image/jpeg;base64,abc"),
      saved("noThumb", ""),
    ]);
    const [first, second] = cards();
    expect(first.querySelector("img")?.getAttribute("src")).toBe(
      "data:image/jpeg;base64,abc",
    );
    expect(second.querySelector("img")).toBeNull();
    expect(second.querySelector(".gallery-card-noimg")).not.toBeNull();
  });

  it("captions a saved-from-a-renderer entry with its mode glyph", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.openGallery([
      { ...saved("flameScene"), mode: "flame" as const },
      { ...saved("solidScene"), mode: "solid" as const },
      saved("pointsScene"),
    ]);
    const captions = Array.from(
      document.querySelectorAll("#galleryGrid .gallery-card-caption"),
    ).map((el) => el.textContent ?? "");
    expect(captions[0]).toMatch(/^✺ /);
    expect(captions[1]).toMatch(/^◆ /);
    expect(captions[2]).not.toMatch(/^[✺◆]/);
  });

  it("discloses a saved sampled Solid's resolution/convergence visibly and accessibly", () => {
    const ui = new Ui(document);
    const solidStatus = progressSampledSolidStatus(
      resolveSampledSolidResolution(beginSampledSolidStatus(192, 10), 128),
      10,
      10,
    );
    ui.openGallery([
      { ...saved("solidScene"), mode: "solid" as const, solidStatus },
    ]);
    expect(
      document.querySelector("#galleryGrid .gallery-card-caption")?.textContent,
    ).toContain("Solid · 128³ voxels (requested 192³) · converged");
    expect(
      document
        .querySelector("#galleryGrid .gallery-card-caption")
        ?.classList.contains("sampled-solid"),
    ).toBe(true);
    expect(
      document
        .querySelector("#galleryGrid .gallery-card-load")
        ?.getAttribute("aria-label"),
    ).toContain("Solid · 128³ voxels (requested 192³) · converged");
  });

  it("fires onLoadFromCollection with the scene id when a card is clicked", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.openGallery([saved("target")]);
    document
      .querySelector<HTMLButtonElement>("#galleryGrid .gallery-card-load")
      ?.click();
    expect(handlers.onLoadFromCollection).toHaveBeenCalledWith("target");
  });

  it("fires onDeleteFromCollection, not onLoadFromCollection, when a card's ✕ is clicked", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.openGallery([saved("doomed")]);
    document
      .querySelector<HTMLButtonElement>("#galleryGrid .gallery-card-delete")
      ?.click();
    expect(handlers.onDeleteFromCollection).toHaveBeenCalledWith("doomed");
    expect(handlers.onLoadFromCollection).not.toHaveBeenCalled();
  });

  it("reflects the saved count on the gallery button", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.setCollectionCount(7);
    expect(document.getElementById("collectionCount")?.textContent).toBe("7");
  });

  it("closeGallery hides the modal again", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.openGallery([saved("a")]);
    ui.closeGallery();
    expect(
      document.getElementById("galleryModal")?.classList.contains("hidden"),
    ).toBe(true);
  });
});

describe("Ui file import/export", () => {
  it("disables local-mesh links while keeping portable scene bundles available", () => {
    const ui = new Ui(document);
    const copy = document.getElementById("copyLinkBtn") as HTMLButtonElement;
    const save = document.getElementById(
      "saveSceneFileBtn",
    ) as HTMLButtonElement;
    const note = document.getElementById("localAssetShareNote") as HTMLElement;

    ui.setPortableLinkSharingAvailable(false);

    expect(copy.disabled).toBe(true);
    expect(save.disabled).toBe(false);
    expect(note.textContent).toContain("Save a scene file");

    ui.setPortableLinkSharingAvailable(true);
    expect(copy.disabled).toBe(false);
    expect(save.disabled).toBe(false);
    expect(note.textContent).toBe("");
  });

  it("fires onSaveSceneFile when ⤓ Save scene file is clicked", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    document.getElementById("saveSceneFileBtn")?.click();
    expect(handlers.onSaveSceneFile).toHaveBeenCalledTimes(1);
  });

  it("fires onSaveFlameFile when ⤓ Export .flame is clicked", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    document.getElementById("saveFlameFileBtn")?.click();
    expect(handlers.onSaveFlameFile).toHaveBeenCalledTimes(1);
  });

  it("accepts .flame files in the import picker", () => {
    new Ui(document);
    const accept =
      document.getElementById("importFileInput")?.getAttribute("accept") ?? "";
    expect(accept).toContain(".json");
    expect(accept).toContain(".flame");
    expect(accept).toContain(".flam3");
  });

  it("fires onExportCollection when ⬇ Back up collection is clicked", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.setCollectionCount(1);
    document.getElementById("exportCollectionBtn")?.click();
    expect(handlers.onExportCollection).toHaveBeenCalledTimes(1);
  });

  it("disables ⬇ Back up collection at count zero with an explanatory title, re-enabling on a save", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    const btn = document.getElementById(
      "exportCollectionBtn",
    ) as HTMLButtonElement;
    const authoredTitle = btn.title;

    ui.setCollectionCount(0);
    expect(btn.disabled).toBe(true);
    expect(btn.title).not.toBe(authoredTitle);

    ui.setCollectionCount(3);
    expect(btn.disabled).toBe(false);
    expect(btn.title).toBe(authoredTitle);
  });

  it("⬆ Import file opens the hidden picker", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    const input = document.getElementById(
      "importFileInput",
    ) as HTMLInputElement;
    const clickSpy = vi.spyOn(input, "click");
    document.getElementById("importFileBtn")?.click();
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });

  it("hands the picked file to onImportFile and resets the input so the same file can be re-picked", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    const input = document.getElementById(
      "importFileInput",
    ) as HTMLInputElement;
    const file = new File(["{}"], "backup.json", { type: "application/json" });
    Object.defineProperty(input, "files", {
      value: [file],
      configurable: true,
    });

    input.dispatchEvent(new Event("change"));

    expect(handlers.onImportFile).toHaveBeenCalledWith(file);
    expect(input.value).toBe("");
  });

  it("does not fire onImportFile when the picker is dismissed with no file", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    const input = document.getElementById(
      "importFileInput",
    ) as HTMLInputElement;
    Object.defineProperty(input, "files", { value: [], configurable: true });

    input.dispatchEvent(new Event("change"));

    expect(handlers.onImportFile).not.toHaveBeenCalled();
  });
});

// @vitest-environment jsdom
import { Ui } from "./ui";
import type { UiHandlers } from "./ui-handlers";
import type { Transform } from "../fractal/types";
import {
  usePanelMarkup,
  editorGroup,
  editorGroupTitles,
  editorNumber,
  editorReadout,
  editorSlider,
  noopHandlers,
} from "./ui-panel.fixture";

usePanelMarkup();

describe("Ui transform color editor", () => {
  /** A map that authors neither optional color field — the overwhelmingly
   * common case, and the one whose absence has to survive every round trip. */
  const unauthored: Transform = {
    id: 1,
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [0.5, 0.5, 0.5],
  };

  it("shows the derived palette slot for a map that authors none", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    // Map 1 of a four-map system: chaos-game.ts spreads the slots evenly, so
    // this one falls on 1/3 — the value the flame kernels themselves use.
    ui.renderTransformEditor(unauthored, 1, 4);

    expect(editorReadout("Color index").textContent).toBe("0.33");
    expect(Number(editorSlider("Color index").value)).toBeCloseTo(1 / 3, 2);
    expect(
      editorGroup("Color").querySelector(".flame-hint")?.textContent,
    ).toContain("Index recolors Points immediately");
    expect(
      editorSlider("Color index")
        .getAttribute("aria-describedby")
        ?.split(/\s+/),
    ).toContain("transformColorTimingHint");
  });

  it("shows the default color speed for a map that authors none", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformEditor(unauthored, 1, 4);

    expect(editorReadout("Color speed").textContent).toBe("0.50");
  });

  it("shows an authored palette slot instead of the derived one", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformEditor({ ...unauthored, colorIndex: 0.8 }, 1, 4);

    expect(editorReadout("Color index").textContent).toBe("0.80");
  });

  it("shows the final transform's Color group at its no-recolor defaults", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    // The lens recolors what it plots (flam3's finalxform color pair); a lens
    // that authors none reads index 0, speed 0 — no recolor.
    ui.renderTransformEditor({ ...unauthored, id: 0 }, "final", 4);

    expect(editorGroupTitles()).toContain("Color");
    expect(editorReadout("Color index").textContent).toBe("0.00");
    expect(editorReadout("Color speed").textContent).toBe("0.00");
  });

  it("authors the final transform's color pair through onFinalTransformGeometry", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor({ ...unauthored, id: 0 }, "final", 4);

    const speed = editorSlider("Color speed");
    speed.value = "0.6";
    speed.dispatchEvent(new Event("input"));

    const calls = vi.mocked(handlers.onFinalTransformGeometry).mock.calls;
    expect(calls.at(-1)![0].colorSpeed).toBe(0.6);
    expect(calls.at(-1)![0]).not.toHaveProperty("colorIndex");
  });

  it("drops the final transform's color speed when its slider returns to 0", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(
      { ...unauthored, id: 0, colorIndex: 0.3, colorSpeed: 0.6 },
      "final",
      4,
    );

    const speed = editorSlider("Color speed");
    speed.value = "0";
    speed.dispatchEvent(new Event("input"));

    const geometry = vi.mocked(handlers.onFinalTransformGeometry).mock
      .calls[0][0];
    expect(geometry).not.toHaveProperty("colorSpeed");
    expect(geometry.colorIndex).toBe(0.3);
  });

  it("keeps an imported lens's color pair through an unrelated final edit", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(
      { ...unauthored, id: 0, colorIndex: 0.3, colorSpeed: 0.6 },
      "final",
      4,
    );

    const positionX = editorSlider("Position X");
    positionX.value = "0.4";
    positionX.dispatchEvent(new Event("input"));

    const geometry = vi.mocked(handlers.onFinalTransformGeometry).mock
      .calls[0][0];
    expect(geometry.colorIndex).toBe(0.3);
    expect(geometry.colorSpeed).toBe(0.6);
  });

  it("authors colorIndex on the transform when the Index slider moves", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(unauthored, 1, 4);

    const index = editorSlider("Color index");
    index.value = "0.75";
    index.dispatchEvent(new Event("input"));

    const geometry = vi.mocked(handlers.onTransformGeometry).mock.calls[0][1];
    expect(geometry.colorIndex).toBe(0.75);
    expect(editorReadout("Color index").textContent).toBe("0.75");
  });

  it("authors colorSpeed independently of the palette slot", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(unauthored, 1, 4);

    const speed = editorSlider("Color speed");
    speed.value = "0";
    speed.dispatchEvent(new Event("input"));

    // Pinning the coordinate (flam3's "symmetry" xform) must not drag the
    // still-derived slot along into the document.
    const geometry = vi.mocked(handlers.onTransformGeometry).mock.calls[0][1];
    expect(geometry.colorSpeed).toBe(0);
    expect(geometry).not.toHaveProperty("colorIndex");
  });

  it("leaves both color keys absent when an unrelated axis is edited", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(unauthored, 1, 4);

    const positionX = editorSlider("Position X");
    positionX.value = "0.4";
    positionX.dispatchEvent(new Event("input"));

    // Absence is load-bearing (types.ts): displaying the derived slot must
    // never materialize it, or every edited scene would start carrying color
    // fields it never authored — and would stop tracking the derived spread.
    const geometry = vi.mocked(handlers.onTransformGeometry).mock.calls[0][1];
    expect(geometry).not.toHaveProperty("colorIndex");
    expect(geometry).not.toHaveProperty("colorSpeed");
  });

  it("shows a map's Opacity row at 1.00 when it authors none, and none on the final", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformEditor(unauthored, 1, 4);
    expect(editorReadout("Plot opacity").textContent).toBe("1.00");

    ui.renderTransformEditor({ ...unauthored, id: 0 }, "final", 4);
    expect(
      document.querySelector('#transformEditor [aria-label="Plot opacity"]'),
    ).toBeNull();
  });

  it("authors opacity when its row moves, and leaves it absent through other edits", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(unauthored, 1, 4);

    const positionX = editorSlider("Position X");
    positionX.value = "0.4";
    positionX.dispatchEvent(new Event("input"));
    const opacity = editorSlider("Plot opacity");
    opacity.value = "0.25";
    opacity.dispatchEvent(new Event("input"));

    const calls = vi.mocked(handlers.onTransformGeometry).mock.calls;
    expect(calls[0][1]).not.toHaveProperty("opacity");
    expect(calls.at(-1)![1].opacity).toBe(0.25);
    expect(calls.at(-1)![1]).not.toHaveProperty("colorIndex");
  });

  it("removes an authored opacity when its row returns to 1", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor({ ...unauthored, opacity: 0 }, 1, 4);
    expect(editorReadout("Plot opacity").textContent).toBe("0.00");

    const opacity = editorSlider("Plot opacity");
    opacity.value = "1";
    opacity.dispatchEvent(new Event("input"));

    const geometry = vi.mocked(handlers.onTransformGeometry).mock.calls[0][1];
    expect(geometry).toHaveProperty("opacity");
    expect(geometry.opacity).toBeUndefined();
  });

  it("emits nothing when a transform is merely selected and deselected", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(unauthored, 1, 4);
    ui.renderTransformEditor(null, null, 4);

    expect(handlers.onTransformGeometry).not.toHaveBeenCalled();
  });

  it("returns the Index row to the derived slot when an undo drops the key", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformEditor({ ...unauthored, colorIndex: 0.8 }, 1, 4);
    // Same index → no rebuild, just a re-sync (the undo / guide-drag path).
    ui.renderTransformEditor(unauthored, 1, 4);

    expect(editorReadout("Color index").textContent).toBe("0.33");
  });

  it("re-resolves the derived slot when the system's map count changes", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformEditor(unauthored, 1, 4);
    // A map was removed elsewhere in the system: the selection didn't move,
    // but map 1 of 3 now sits halfway along the ramp instead of a third.
    ui.renderTransformEditor(unauthored, 1, 3);

    expect(editorReadout("Color index").textContent).toBe("0.50");
  });
});

describe("Ui variation editor", () => {
  const plain: Transform = {
    id: 0,
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [0.5, 0.5, 0.5],
  };

  function pickerToggle(): HTMLButtonElement {
    const toggle = document.querySelector<HTMLButtonElement>(
      "#transformEditor .variation-add",
    );
    if (!toggle) throw new Error("No variation picker toggle");
    return toggle;
  }

  function tile(type: string): HTMLButtonElement {
    const button = document.querySelector<HTMLButtonElement>(
      `#transformEditor .variation-tile[data-variation="${type}"]`,
    );
    if (!button) throw new Error(`No ${type} tile`);
    return button;
  }

  function lastGeometry(handlers: UiHandlers) {
    const calls = vi.mocked(handlers.onTransformGeometry).mock.calls;
    return calls[calls.length - 1][1];
  }

  it("adds a variation from the picker at the default weight, then closes it", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(plain, 0, 1);

    pickerToggle().click();
    expect(pickerToggle().getAttribute("aria-expanded")).toBe("true");
    tile("spherical").click();

    // A weighted row appears at the default weight of 1.
    expect(editorSlider("Variation spherical").value).toBe("1");
    expect(lastGeometry(handlers).variations).toEqual([
      { type: "spherical", weight: 1 },
    ]);
    expect(pickerToggle().getAttribute("aria-expanded")).toBe("false");
    expect(handlers.onTransformCommit).toHaveBeenCalledOnce();
    expect(handlers.onTransformCommit).toHaveBeenCalledWith(0);
  });

  it("shows an already-added variation inert rather than adding it twice", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(
      { ...plain, variations: [{ type: "spherical", weight: 1 }] },
      0,
      1,
    );

    pickerToggle().click();
    expect(tile("spherical").getAttribute("aria-disabled")).toBe("true");
    tile("spherical").click();
    expect(handlers.onTransformGeometry).not.toHaveBeenCalled();
    expect(tile("swirl").getAttribute("aria-disabled")).toBe("false");
  });

  it("filters tiles by name or description and hides emptied groups", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformEditor(plain, 0, 1);
    pickerToggle().click();

    const filter = document.querySelector<HTMLInputElement>(
      "#transformEditor .variation-filter",
    )!;
    filter.value = "heart";
    filter.dispatchEvent(new Event("input"));

    const shown = Array.from(
      document.querySelectorAll<HTMLButtonElement>(
        "#transformEditor .variation-tile:not(.hidden)",
      ),
    ).map((b) => b.dataset.variation);
    expect(shown).toEqual(["heart"]);
    const groups = document.querySelectorAll(
      "#transformEditor .variation-group:not(.hidden)",
    );
    expect(groups).toHaveLength(1);
  });

  it("badges the candidates the host says keep Surface, and offers the filter", () => {
    const handlers = noopHandlers();
    vi.mocked(handlers.onProbeVariationSurface).mockReturnValue({
      eligibleNow: true,
      reason: null,
      keeps: new Map([
        ["boxfold", { kind: "asAdded" }],
        ["spherefold", { kind: "atWeight", weight: 0.45 }],
      ] as const),
    });
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(plain, 0, 1);
    pickerToggle().click();

    expect(handlers.onProbeVariationSurface).toHaveBeenCalledWith(
      0,
      expect.arrayContaining(["boxfold", "swirl"]),
      1,
    );
    const mark = (type: string) =>
      tile(type).querySelector(".variation-surface-mark")!;
    expect(mark("boxfold").textContent).toBe("◆");
    expect(mark("spherefold").textContent).toBe("◇ 0.45");
    expect(mark("swirl").classList.contains("hidden")).toBe(true);
    // The checkbox stands alone: no legend sentence beside it.
    const status = document.querySelector(
      "#transformEditor .variation-surface-status",
    )!;
    expect(status.classList.contains("hidden")).toBe(true);
    expect(status.textContent).toBe("");

    const onlySurface = document.querySelector<HTMLInputElement>(
      "#transformEditor .variation-surface-filter input",
    )!;
    onlySurface.checked = true;
    onlySurface.dispatchEvent(new Event("change"));
    const shown = Array.from(
      document.querySelectorAll<HTMLButtonElement>(
        "#transformEditor .variation-tile:not(.hidden)",
      ),
    ).map((b) => b.dataset.variation);
    expect(shown).toEqual(["boxfold", "spherefold"]);
  });

  it("re-marks the open picker from the scene as it stands after a removal", () => {
    const handlers = noopHandlers();
    // The host answers from the document it holds: a map that already
    // carries a variation keeps nothing; a bare map keeps the box fold.
    let held: Transform = {
      ...plain,
      variations: [{ type: "mandelbox", weight: 1 }],
    };
    vi.mocked(handlers.onTransformGeometry).mockImplementation((_, g) => {
      held = { ...held, ...g };
    });
    vi.mocked(handlers.onProbeVariationSurface).mockImplementation(() => ({
      eligibleNow: true,
      reason: null,
      keeps: new Map(
        (held.variations ?? []).length === 0
          ? [["boxfold", { kind: "asAdded" }] as const]
          : [],
      ),
    }));
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(held, 0, 1);
    pickerToggle().click();
    const mark = () =>
      tile("boxfold").querySelector(".variation-surface-mark")!;
    expect(mark().classList.contains("hidden")).toBe(true);

    document
      .querySelector<HTMLButtonElement>("#transformEditor .variation-remove")!
      .click();

    expect(mark().classList.contains("hidden")).toBe(false);
  });

  it("adds a weight-limited candidate at the weight that keeps Surface", () => {
    const handlers = noopHandlers();
    vi.mocked(handlers.onProbeVariationSurface).mockReturnValue({
      eligibleNow: true,
      reason: null,
      keeps: new Map([["spherefold", { kind: "atWeight", weight: 0.45 }]]),
    });
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(plain, 0, 1);
    pickerToggle().click();
    tile("spherefold").click();

    expect(lastGeometry(handlers).variations).toEqual([
      { type: "spherefold", weight: 0.45 },
    ]);
  });

  it("says so once, with no filter, when every addition turns Surface off", () => {
    const handlers = noopHandlers();
    vi.mocked(handlers.onProbeVariationSurface).mockReturnValue({
      eligibleNow: true,
      reason: null,
      keeps: new Map(),
    });
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(plain, 0, 1);
    pickerToggle().click();

    expect(
      document.querySelector("#transformEditor .variation-surface-status")!
        .textContent,
    ).toBe("Any variation added to this map turns Surface off.");
    expect(
      document
        .querySelector("#transformEditor .variation-surface-filter")!
        .classList.contains("hidden"),
    ).toBe(true);
  });

  it("closes on Escape and returns focus to the toggle", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformEditor(plain, 0, 1);
    pickerToggle().click();
    const filter = document.querySelector<HTMLInputElement>(
      "#transformEditor .variation-filter",
    )!;
    filter.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    expect(pickerToggle().getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(pickerToggle());
  });
});

// The "Finish" group: the single UI that can create or edit a transform's
// optional surface `finish` (see fractal/types.ts's SurfaceFinish). The
// contract under test is the fold-length rows' one level up: a field is
// written only once its own slider moves, a slider back on classic REMOVES
// it, and the document a user explored and returned from is byte-identical
// to one that never carried a finish.
describe("Ui finish editor", () => {
  const plain: Transform = {
    id: 0,
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [0.5, 0.5, 0.5],
  };

  function bundleSelect(): HTMLSelectElement {
    const select = document.querySelector<HTMLSelectElement>(
      "#transformEditor .finish-bundle",
    );
    if (!select) throw new Error("No finish-bundle select");
    return select;
  }

  function materialSelect(): HTMLSelectElement {
    const select = document.querySelector<HTMLSelectElement>(
      "#transformEditor .finish-material",
    );
    if (!select) throw new Error("No finish-material select");
    return select;
  }

  function finishNote(): HTMLElement {
    const note = document.querySelector<HTMLElement>(
      "#transformEditor .finish-note",
    );
    if (!note) throw new Error("No finish-note");
    return note;
  }

  function lastGeometry(handlers: UiHandlers) {
    const calls = vi.mocked(handlers.onTransformGeometry).mock.calls;
    return calls[calls.length - 1][1];
  }

  function drag(label: string, value: string): void {
    const slider = editorSlider(label);
    slider.value = value;
    slider.dispatchEvent(new Event("input"));
  }

  function pickBundle(id: string): void {
    const select = bundleSelect();
    select.value = id;
    select.dispatchEvent(new Event("change"));
  }

  it("offers the six fields at their classic values for a map that authors none, reading Classic", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformEditor(plain, 0, 1);

    // The rows DISPLAY the classic numbers the resolver would use (the
    // Color rows' derived-slot idiom); only the working copy is empty.
    expect(editorSlider("Finish specular").value).toBe("0.4");
    expect(editorSlider("Finish shininess").value).toBe("32");
    expect(editorSlider("Finish metalness").value).toBe("0");
    expect(editorSlider("Finish reflect").value).toBe("0");
    expect(editorSlider("Finish transmit").value).toBe("0");
    expect(editorReadout("Finish shininess").textContent).toBe("32");
    expect(bundleSelect().value).toBe("classic");
    expect(
      editorGroup("Finish").querySelector(".flame-hint")?.textContent,
    ).toContain("next time you enter an eligible Surface");
  });

  it("seeds each row from the document, and from the classic value where the document is silent", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformEditor(
      { ...plain, finish: { metalness: 1, reflect: 0.45 } },
      0,
      1,
    );
    expect(editorSlider("Finish metalness").value).toBe("1");
    expect(editorSlider("Finish reflect").value).toBe("0.45");
    expect(editorSlider("Finish specular").value).toBe("0.4");
    expect(editorSlider("Finish shininess").value).toBe("32");
  });

  it("emits no finish key at all for an unrelated edit on a map that authors none", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(plain, 0, 1);

    const scaleX = editorSlider("Scale X");
    scaleX.value = "0.7";
    scaleX.dispatchEvent(new Event("input"));

    // Not `undefined`, not `{}`: NO key — building the group and displaying
    // the classic numbers materializes nothing.
    expect(lastGeometry(handlers)).not.toHaveProperty("finish");
  });

  it("writes a field into the document only once its own slider moves", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(plain, 0, 1);

    drag("Finish metalness", "0.6");

    // Only the field that moved: the other four stay ABSENT, which is what
    // keeps "absent means the classic values byte-identically" true.
    expect(lastGeometry(handlers).finish).toEqual({ metalness: 0.6 });
    expect(editorReadout("Finish metalness").textContent).toBe("0.60");
  });

  it("carries an authored field through an unrelated edit, untouched and un-materialized beyond itself", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor({ ...plain, finish: { reflect: 0.3 } }, 0, 1);

    drag("Finish specular", "1.2");
    const scaleX = editorSlider("Scale X");
    scaleX.value = "0.7";
    scaleX.dispatchEvent(new Event("input"));

    expect(lastGeometry(handlers).finish).toEqual({
      reflect: 0.3,
      specular: 1.2,
    });
  });

  it("removes a field dragged back to its classic value", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(
      { ...plain, finish: { specular: 1, metalness: 0.5 } },
      0,
      1,
    );

    drag("Finish specular", "0.4");

    expect(lastGeometry(handlers).finish).toEqual({ metalness: 0.5 });
  });

  it("removes the whole finish when its last field returns to classic, emitting the removal explicitly", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor({ ...plain, finish: { shininess: 96 } }, 0, 1);

    drag("Finish shininess", "32");

    // The key is PRESENT and undefined, not omitted: state-composition.ts's
    // updateTransform merges the emitted geometry over the transform, so an
    // omitted key would leave the document's `{shininess: 96}` in place.
    // persist writes nothing for an undefined finish, so the saved scene is
    // byte-identical to one that never authored a finish.
    const geometry = lastGeometry(handlers);
    expect(geometry).toHaveProperty("finish");
    expect(geometry.finish).toBeUndefined();
    expect(bundleSelect().value).toBe("classic");
  });

  it("never leaves the document's own finish object mutated", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    const finish = { metalness: 0.5 };
    ui.renderTransformEditor({ ...plain, finish }, 0, 1);

    drag("Finish metalness", "0.9");
    drag("Finish reflect", "0.2");

    // The editor edits a CLONE and hands back another: the document's own
    // object is untouched by the drag, and the emitted one is not aliased
    // to the working copy either.
    expect(finish).toEqual({ metalness: 0.5 });
    const emitted = lastGeometry(handlers).finish;
    drag("Finish reflect", "0.7");
    expect(emitted).toEqual({ metalness: 0.9, reflect: 0.2 });
  });

  it("sets all six sliders from a bundle, storing only the fields that differ from classic", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(plain, 0, 1);

    pickBundle("chrome");

    // Chrome is (1, 96, 1, 0.9, 0): four fields away from classic and
    // transmit on it — which the per-field write rule stores as ABSENCE, so
    // the document resolves to the bundle's six numbers exactly while
    // carrying no classic-valued key.
    expect(lastGeometry(handlers).finish).toEqual({
      specular: 1,
      shininess: 96,
      metalness: 1,
      reflect: 0.9,
      reflectionTint: 0,
    });
    expect(editorSlider("Finish specular").value).toBe("1");
    expect(editorSlider("Finish shininess").value).toBe("96");
    expect(editorSlider("Finish metalness").value).toBe("1");
    expect(editorSlider("Finish reflect").value).toBe("0.9");
    expect(editorSlider("Finish transmit").value).toBe("0");
    expect(editorReadout("Finish reflect").textContent).toBe("0.90");
    expect(bundleSelect().value).toBe("chrome");
    expect(vi.mocked(handlers.onTransformGeometry)).toHaveBeenCalledTimes(1);
  });

  it("replaces a custom finish wholesale when a bundle is picked", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(
      { ...plain, finish: { transmit: 0.9, metalness: 0.2 } },
      0,
      1,
    );

    pickBundle("matte");

    // Matte is specular 0 and the rest classic: the stray transmit and
    // metalness go, not merely the fields Matte happens to differ on.
    expect(lastGeometry(handlers).finish).toEqual({ specular: 0 });
    expect(bundleSelect().value).toBe("matte");
  });

  it("removes the finish entirely when Classic is picked", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(
      {
        ...plain,
        finish: {
          specular: 0.9,
          shininess: 96,
          reflect: 0.35,
          transmit: 0.75,
        },
      },
      0,
      1,
    );

    pickBundle("classic");

    const geometry = lastGeometry(handlers);
    expect(geometry).toHaveProperty("finish");
    expect(geometry.finish).toBeUndefined();
    expect(editorSlider("Finish specular").value).toBe("0.4");
    expect(editorSlider("Finish transmit").value).toBe("0");
    expect(bundleSelect().value).toBe("classic");
  });

  it("reads the bundle a document's numbers are, on build and after a drag, and Custom otherwise", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    // Translucent stored minimally (transmit, reflect, specular and
    // shininess differ from classic; metalness does not) still reads as
    // Translucent.
    ui.renderTransformEditor(
      {
        ...plain,
        finish: {
          specular: 1,
          shininess: 128,
          reflect: 0.5,
          transmit: 0.35,
        },
      },
      0,
      1,
    );
    expect(bundleSelect().value).toBe("translucent");

    drag("Finish reflect", "0.35");
    expect(bundleSelect().value).toBe("custom");
    // The synthetic entry can be shown but never chosen.
    const custom = bundleSelect().querySelector<HTMLOptionElement>(
      "option[value='custom']",
    );
    expect(custom?.disabled).toBe(true);

    drag("Finish reflect", "0.5");
    expect(bundleSelect().value).toBe("translucent");
  });

  it("keeps every bundle and every classic value on its slider's step, so a pick is exactly reversible", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(plain, 0, 1);

    const ids = [...bundleSelect().options]
      .filter((o) => !o.disabled)
      .map((o) => o.value);
    expect(ids).toEqual([
      "classic",
      "matte",
      "satin",
      "plastic",
      "metal",
      "chrome",
      "translucent",
    ]);
    for (const id of ids) {
      pickBundle(id);
      expect(bundleSelect().value).toBe(id);
      // Each slider's value survives the round trip through the slider's own
      // step (jsdom does not quantize, but the app's sliders do): every
      // bundle number is a multiple of its row's step.
      for (const label of [
        "Finish specular",
        "Finish metalness",
        "Finish reflect",
        "Finish transmit",
      ]) {
        const v = Number(editorSlider(label).value);
        expect(Math.abs(v * 100 - Math.round(v * 100))).toBeLessThan(1e-9);
      }
      expect(
        Number.isInteger(Number(editorSlider("Finish shininess").value)),
      ).toBe(true);
    }
    pickBundle("classic");
    expect(lastGeometry(handlers).finish).toBeUndefined();
  });

  it("omits the Finish group for the final transform", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    // The lens is not a shading slot: the tracers shade a hit by the base
    // map that produced it, so nothing would ever read a finish authored
    // on the final transform.
    ui.renderTransformEditor(plain, "final", 1);

    expect(editorGroupTitles()).not.toContain("Finish");
    expect(
      document.querySelector("#transformEditor .finish-bundle"),
    ).toBeNull();
  });

  it("picks up a finish that changed under a stable selection, instead of writing the stale one back", () => {
    // An undo back past the first finish edit returns a transform with the
    // key gone; the working copy has to forget it too, or the next unrelated
    // edit would write it back.
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor({ ...plain, finish: { metalness: 1 } }, 0, 1);
    ui.renderTransformEditor(plain, 0, 1);

    expect(editorSlider("Finish metalness").value).toBe("0");
    expect(bundleSelect().value).toBe("classic");
    const scaleX = editorSlider("Scale X");
    scaleX.value = "0.7";
    scaleX.dispatchEvent(new Event("input"));
    expect(lastGeometry(handlers)).not.toHaveProperty("finish");
  });

  it("names an authored finish on the transform list row, by bundle where it is one", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformList(
      [
        plain,
        { ...plain, id: 1, finish: { specular: 0 } },
        { ...plain, id: 2, finish: { reflect: 0.5 } },
        // Authored AT classic: real data, but renders nothing different,
        // so the row says nothing.
        { ...plain, id: 3, finish: { specular: 0.4 } },
      ],
      null,
      null,
    );
    const rows = [
      ...document.querySelectorAll<HTMLElement>(
        "#transformList .transform-btn",
      ),
    ].map((b) => b.textContent ?? "");
    // Row 0 is the camera card.
    expect(rows[1]).not.toContain("Finish");
    expect(rows[2]).toContain("Finish: Matte");
    expect(rows[3]).toContain("Finish: custom");
    expect(rows[4]).not.toContain("Finish");
  });

  describe("forward-orbit disclosure", () => {
    // An escape-time or Mandelbulb surface shades the WHOLE object with the
    // first active transform's finish (surfaceForwardSlot, the
    // kernels' firstChoice 0). The gate's route kind reaches the panel with
    // every eligibility refresh, and the rows it would skip say so.
    const two: Transform[] = [plain, { ...plain, id: 1, position: [1, 0, 0] }];

    function finishInputsDisabled(): boolean[] {
      return [
        materialSelect().disabled,
        bundleSelect().disabled,
        ...[
          "Finish specular",
          "Finish shininess",
          "Finish metalness",
          "Finish reflect",
          "Finish transmit",
          "Finish metal tint",
        ].map((label) => editorSlider(label).disabled),
      ];
    }

    function finishInputs(): Array<HTMLInputElement | HTMLSelectElement> {
      return [
        materialSelect(),
        bundleSelect(),
        ...[
          "Finish specular",
          "Finish shininess",
          "Finish metalness",
          "Finish reflect",
          "Finish transmit",
          "Finish metal tint",
        ].map(editorSlider),
      ];
    }

    it("disables a non-head transform's finish rows on an escape-shaped document, with the reason shown", () => {
      const ui = new Ui(document);
      ui.bind(noopHandlers());
      ui.renderTransformList(two, 1, null);
      ui.renderTransformEditor(two[1], 1, 2);
      ui.setSurfaceEligibility("eligible", null, "escape");

      expect(finishInputsDisabled()).toEqual([
        true,
        true,
        true,
        true,
        true,
        true,
        true,
        true,
      ]);
      expect(finishNote().classList.contains("hidden")).toBe(false);
      expect(finishNote().textContent).toMatch(/first active transform/);
      expect(finishNote().id).toBe("finishApplicabilityNote");
      for (const input of finishInputs()) {
        expect(input.getAttribute("aria-describedby")?.split(/\s+/)).toEqual(
          expect.arrayContaining([
            "transformFinishTimingHint",
            finishNote().id,
          ]),
        );
      }
    });

    it("keeps the head transform's rows live on the same document", () => {
      const ui = new Ui(document);
      ui.bind(noopHandlers());
      ui.renderTransformList(two, 0, null);
      ui.renderTransformEditor(two[0], 0, 2);
      ui.setSurfaceEligibility("eligible", null, "bulb");

      expect(finishInputsDisabled()).toEqual([
        false,
        false,
        false,
        false,
        false,
        false,
        false,
        false,
      ]);
      expect(finishNote().classList.contains("hidden")).toBe(true);
    });

    it("treats the first POSITIVELY weighted transform as the head, as the session does", () => {
      const ui = new Ui(document);
      ui.bind(noopHandlers());
      const weighted: Transform[] = [{ ...two[0], weight: 0 }, two[1]];
      ui.renderTransformList(weighted, 1, null);
      ui.renderTransformEditor(weighted[1], 1, 2);
      ui.setSurfaceEligibility("eligible", null, "escape4");

      expect(finishInputsDisabled()).toEqual([
        false,
        false,
        false,
        false,
        false,
        false,
        false,
        false,
      ]);
    });

    it("stores a full Surface refusal for a later-built editor without changing authored values", () => {
      const handlers = noopHandlers();
      const ui = new Ui(document);
      ui.bind(handlers);
      const authored: Transform = {
        ...two[0],
        finish: { metalness: 0.7, reflectionTint: 0.25 },
        surfacePattern: { kind: "wood", axis: "z", strength: 0.4 },
      };

      ui.setSurfaceEligibility(
        "ineligible",
        "map 1 uses variations and cannot be marched",
        null,
      );
      ui.renderTransformList([authored], 0, null);
      ui.renderTransformEditor(authored, 0, 1);

      expect(finishInputsDisabled()).toEqual(Array(8).fill(true));
      expect(materialSelect().value).toBe("custom");
      expect(bundleSelect().value).toBe("custom");
      expect(editorSlider("Finish metalness").value).toBe("0.7");
      expect(editorSlider("Finish metal tint").value).toBe("0.25");
      expect(finishNote().textContent).toContain(
        "map 1 uses variations and cannot be marched",
      );
      expect(finishNote().textContent).toContain("stays authored");
      expect(handlers.onTransformGeometry).not.toHaveBeenCalled();
    });

    it.each(["ifs", "ifs4"] as const)(
      "disables every finish input for a Weight-0 %s map, then restores it when the map becomes active",
      (kind) => {
        const ui = new Ui(document);
        ui.bind(noopHandlers());
        const inactive: Transform = {
          ...two[0],
          weight: 0,
          finish: { reflect: 0.45, reflectionTint: 0.2 },
        };
        ui.setSurfaceEligibility("eligible", null, kind);
        ui.renderTransformList([inactive], 0, null);
        ui.renderTransformEditor(inactive, 0, 1);

        expect(finishInputsDisabled()).toEqual(Array(8).fill(true));
        expect(finishNote().textContent).toMatch(/Weight is 0/);
        expect(editorSlider("Finish reflect").value).toBe("0.45");
        expect(editorSlider("Finish metal tint").value).toBe("0.2");

        const active = { ...inactive, weight: 0.5 };
        ui.renderTransformList([active], 0, null);
        ui.renderTransformEditor(active, 0, 1);
        expect(finishInputsDisabled()).toEqual(Array(8).fill(false));
        expect(finishNote().classList.contains("hidden")).toBe(true);
      },
    );

    it("re-enables the rows when the document routes back to an IFS surface, and applies to a later-built editor", () => {
      const ui = new Ui(document);
      ui.bind(noopHandlers());
      ui.renderTransformList(two, 1, null);
      ui.setSurfaceEligibility("eligible", null, "escape");
      // Built AFTER the gate pushed its kind: the disclosure applies at
      // build, not only on the next refresh.
      ui.renderTransformEditor(two[1], 1, 2);
      expect(bundleSelect().disabled).toBe(true);

      ui.setSurfaceEligibility("eligible", null, "ifs");
      expect(finishInputsDisabled()).toEqual([
        false,
        false,
        false,
        false,
        false,
        false,
        false,
        false,
      ]);
      expect(finishNote().classList.contains("hidden")).toBe(true);

      // A whole-document refusal supersedes the route-specific disclosure.
      ui.setSurfaceEligibility("ineligible", "not marchable", null);
      expect(finishInputsDisabled()).toEqual(Array(8).fill(true));
      expect(finishNote().textContent).toContain("not marchable");
    });
  });
});

// The "Pattern" group: the single UI that can create or edit a transform's
// optional `surfacePattern` (see fractal/types.ts's SurfacePattern), the
// finish group's sibling one feature over. The contract under test is the
// finish's own: nothing is written until a control moves, a family pick
// materializes the object, returning the family to none removes it, and
// the document a user explored and returned from is byte-identical to one
// that never carried a pattern.
describe("Ui pattern editor", () => {
  const plain: Transform = {
    id: 0,
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [0.5, 0.5, 0.5],
  };

  function patternFamilySelect(): HTMLSelectElement {
    const select = document.querySelector<HTMLSelectElement>(
      "#transformEditor .pattern-family",
    );
    if (!select) throw new Error("No pattern-family select");
    return select;
  }

  function patternAxisSelect(): HTMLSelectElement {
    const select = document.querySelector<HTMLSelectElement>(
      "#transformEditor .pattern-axis",
    );
    if (!select) throw new Error("No pattern-axis select");
    return select;
  }

  function patternNote(): HTMLElement {
    const note = document.querySelector<HTMLElement>(
      "#transformEditor .pattern-note",
    );
    if (!note) throw new Error("No pattern-note");
    return note;
  }

  function lastGeometry(handlers: UiHandlers) {
    const calls = vi.mocked(handlers.onTransformGeometry).mock.calls;
    return calls[calls.length - 1][1];
  }

  function drag(label: string, value: string): void {
    const slider = editorSlider(label);
    slider.value = value;
    slider.dispatchEvent(new Event("input"));
  }

  function pickFamily(id: string): void {
    const select = patternFamilySelect();
    select.value = id;
    select.dispatchEvent(new Event("change"));
  }

  function pickAxis(id: string): void {
    const select = patternAxisSelect();
    select.value = id;
    select.dispatchEvent(new Event("change"));
  }

  // The log grid's position for a scale value — the same construction the
  // slider uses, so tests can drive positions without importing the
  // private helper.
  function scalePosition(scale: number): number {
    const grid = Array.from({ length: 97 }, (_, k) => 0.5 * 2 ** (k / 16));
    const oct = (s: number) => Math.log2(s / 0.5);
    let best = 0;
    for (let i = 1; i < grid.length; i++) {
      if (
        Math.abs(oct(grid[i]) - oct(scale)) <
        Math.abs(oct(grid[best]) - oct(scale))
      ) {
        best = i;
      }
    }
    return best;
  }

  it("offers a Pattern group with family None, and disables the axis/scale/strength rows until a family is picked", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformEditor(plain, 0, 1);

    expect(editorGroupTitles()).toContain("Pattern");
    expect(patternFamilySelect().value).toBe("none");
    // With no family there is no pattern to orient or scale: the rows are
    // disabled (the family select stays live), while still displaying the
    // values the resolver would use.
    expect(patternAxisSelect().disabled).toBe(true);
    expect(editorSlider("Pattern scale").disabled).toBe(true);
    expect(editorSlider("Pattern strength").disabled).toBe(true);
    expect(editorReadout("Pattern scale").textContent).toBe("1.00");
    expect(editorReadout("Pattern strength").textContent).toBe("0.00");
  });

  it("seeds the rows from the document, and from the family defaults where the document is silent", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformEditor(
      {
        ...plain,
        surfacePattern: { kind: "wood", axis: "z", scale: 4, strength: 0.5 },
      },
      0,
      1,
    );
    expect(patternFamilySelect().value).toBe("wood");
    expect(patternAxisSelect().value).toBe("z");
    expect(patternAxisSelect().disabled).toBe(false);
    expect(editorSlider("Pattern scale").disabled).toBe(false);
    expect(editorSlider("Pattern scale").value).toBe(String(scalePosition(4)));
    expect(editorReadout("Pattern scale").textContent).toBe("4.00");
    expect(editorSlider("Pattern strength").value).toBe("0.5");
    expect(editorReadout("Pattern strength").textContent).toBe("0.50");

    // A sparse document resolves to its family's own defaults.
    ui.renderTransformEditor(
      { ...plain, surfacePattern: { kind: "marble", axis: "y" } },
      0,
      1,
    );
    expect(patternFamilySelect().value).toBe("marble");
    expect(editorReadout("Pattern scale").textContent).toBe("1.35");
    expect(editorReadout("Pattern strength").textContent).toBe("1.00");
  });

  it("emits no surfacePattern key at all for an unrelated edit on a map that authors none", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(plain, 0, 1);

    const scaleX = editorSlider("Scale X");
    scaleX.value = "0.7";
    scaleX.dispatchEvent(new Event("input"));

    // Not `undefined`, not `{}`: NO key — building the group and displaying
    // the resolved values materializes nothing.
    expect(lastGeometry(handlers)).not.toHaveProperty("surfacePattern");
  });

  it("materializes exactly {kind, axis} when a family is picked, leaving the defaults absent", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(plain, 0, 1);

    pickFamily("wood");

    // The family defaults (axis y, scale 3, strength 1) are ABSENT: the
    // resolver supplies them, which is what keeps the stored document
    // minimal.
    expect(lastGeometry(handlers).surfacePattern).toEqual({
      kind: "wood",
      axis: "y",
    });
    expect(editorSlider("Pattern scale").disabled).toBe(false);
    expect(editorSlider("Pattern strength").disabled).toBe(false);
    expect(patternAxisSelect().disabled).toBe(false);
    expect(editorReadout("Pattern scale").textContent).toBe("3.00");
    expect(editorReadout("Pattern strength").textContent).toBe("1.00");
    expect(handlers.onTransformCommit).toHaveBeenCalledOnce();
    expect(handlers.onTransformCommit).toHaveBeenCalledWith(0);
  });

  it("carries authored scale and strength through a family switch, with the defaults staying absent", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(
      { ...plain, surfacePattern: { kind: "wood", axis: "x", scale: 2.2 } },
      0,
      1,
    );

    pickFamily("marble");

    // The authored axis and scale survive the family switch untouched; only
    // the family leaf changes. The displayed scale stays the authored 2.2,
    // not marble's 1.35 — the rows show the RESOLVED value.
    expect(lastGeometry(handlers).surfacePattern).toEqual({
      kind: "marble",
      axis: "x",
      scale: 2.2,
    });
    expect(editorReadout("Pattern scale").textContent).toBe("2.20");

    // A sparse pattern instead follows the NEW family's default on the rows.
    ui.renderTransformEditor(
      { ...plain, surfacePattern: { kind: "wood", axis: "y" } },
      0,
      1,
    );
    expect(editorReadout("Pattern scale").textContent).toBe("3.00");
    pickFamily("strata");
    expect(editorReadout("Pattern scale").textContent).toBe("2.60");
    expect(lastGeometry(handlers).surfacePattern).toEqual({
      kind: "strata",
      axis: "y",
    });
  });

  it("writes scale sparsely and removes it when it returns to the family default", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(
      { ...plain, surfacePattern: { kind: "wood", axis: "y", scale: 4 } },
      0,
      1,
    );

    // Position 50 is the grid value 0.5·2^(50/16) ≈ 4.36 (no default
    // displaced it), off wood's default 3.
    drag("Pattern scale", "50");
    expect(lastGeometry(handlers).surfacePattern).toEqual({
      kind: "wood",
      axis: "y",
      scale: 0.5 * 2 ** (50 / 16),
    });

    // Position 41 IS wood's default scale 3 (the grid's nearest point was
    // replaced by the default): landing on it removes the leaf.
    drag("Pattern scale", "41");
    expect(lastGeometry(handlers).surfacePattern).toEqual({
      kind: "wood",
      axis: "y",
    });
  });

  it("authors an exact pattern scale, then deletes it at the family default", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(
      { ...plain, surfacePattern: { kind: "wood", axis: "y", scale: 4 } },
      0,
      1,
    );

    const scale = editorNumber("Pattern scale");
    scale.value = "1.37";
    scale.dispatchEvent(new Event("change", { bubbles: true }));
    expect(lastGeometry(handlers).surfacePattern).toEqual({
      kind: "wood",
      axis: "y",
      scale: 1.37,
    });
    expect(Number(editorSlider("Pattern scale").value)).toBeCloseTo(
      scalePosition(1.37),
    );

    scale.value = "3";
    scale.dispatchEvent(new Event("change", { bubbles: true }));
    expect(lastGeometry(handlers).surfacePattern).toEqual({
      kind: "wood",
      axis: "y",
    });
  });

  it("writes strength sparsely and removes it at the default 1", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(
      {
        ...plain,
        surfacePattern: { kind: "strata", axis: "y", strength: 0.5 },
      },
      0,
      1,
    );

    drag("Pattern strength", "0.8");
    expect(lastGeometry(handlers).surfacePattern).toEqual({
      kind: "strata",
      axis: "y",
      strength: 0.8,
    });
    expect(editorReadout("Pattern strength").textContent).toBe("0.80");

    drag("Pattern strength", "1");
    expect(lastGeometry(handlers).surfacePattern).toEqual({
      kind: "strata",
      axis: "y",
    });
  });

  it("writes the axis through its select, keeping it present even at the default y", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(
      { ...plain, surfacePattern: { kind: "marble", axis: "y" } },
      0,
      1,
    );

    pickAxis("z");
    expect(lastGeometry(handlers).surfacePattern).toEqual({
      kind: "marble",
      axis: "z",
    });

    // Axis is a REQUIRED leaf of the document model — unlike scale and
    // strength there is no absent state to return to, so y is stored.
    pickAxis("y");
    expect(lastGeometry(handlers).surfacePattern).toEqual({
      kind: "marble",
      axis: "y",
    });
    expect(handlers.onTransformCommit).toHaveBeenCalledTimes(2);
    expect(handlers.onTransformCommit).toHaveBeenNthCalledWith(1, 0);
    expect(handlers.onTransformCommit).toHaveBeenNthCalledWith(2, 0);
  });

  it("removes the whole surfacePattern when the family returns to none, emitting the removal explicitly", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(
      {
        ...plain,
        surfacePattern: { kind: "wood", axis: "z", scale: 4, strength: 0.5 },
      },
      0,
      1,
    );

    pickFamily("none");

    // The key is PRESENT and undefined, not omitted: state-composition.ts's
    // updateTransform merges the emitted geometry over the transform, so an
    // omitted key would leave the document's old pattern in place. persist
    // writes nothing for an undefined surfacePattern, so the saved scene is
    // byte-identical to one that never authored a pattern.
    const geometry = lastGeometry(handlers);
    expect(geometry).toHaveProperty("surfacePattern");
    expect(geometry.surfacePattern).toBeUndefined();
    expect(patternFamilySelect().value).toBe("none");
    expect(patternAxisSelect().disabled).toBe(true);
    expect(editorSlider("Pattern scale").disabled).toBe(true);
  });

  it("never leaves the document's own surfacePattern object mutated", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    const pattern = { kind: "wood" as const, axis: "y" as const, scale: 4 };
    ui.renderTransformEditor({ ...plain, surfacePattern: pattern }, 0, 1);

    drag("Pattern scale", "50");

    // The editor edits a CLONE and hands back another: the document's own
    // object is untouched by the drag, and the already-emitted object is
    // not aliased to the working copy either — the second drag changes the
    // working copy, not the clone the first drag handed out.
    expect(pattern).toEqual({ kind: "wood", axis: "y", scale: 4 });
    const emitted = lastGeometry(handlers).surfacePattern;
    drag("Pattern scale", "55");
    expect(emitted).toEqual({
      kind: "wood",
      axis: "y",
      scale: 0.5 * 2 ** (50 / 16),
    });
    expect(lastGeometry(handlers).surfacePattern).toEqual({
      kind: "wood",
      axis: "y",
      scale: 0.5 * 2 ** (55 / 16),
    });
  });

  it("omits the Pattern group for the final transform", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    // The lens is not a shading slot: the tracers pattern a hit by the base
    // map that produced it, so nothing would ever read a pattern authored
    // on the final transform.
    ui.renderTransformEditor(plain, "final", 1);

    expect(editorGroupTitles()).not.toContain("Pattern");
    expect(
      document.querySelector("#transformEditor .pattern-family"),
    ).toBeNull();
    expect(
      document.querySelector("#transformEditor .finish-material"),
    ).toBeNull();
  });

  it("builds the Pattern group for a 4D transform too", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    // A 4D transform is an ordinary transform with a `w` block — the same
    // single editor serves both dimensions, so the block must exist there.
    ui.renderTransformEditor({ ...plain, w: { position: 0.5 } }, 0, 1);

    expect(editorGroupTitles()).toContain("Pattern");
    expect(patternFamilySelect()).not.toBeNull();
    expect(
      editorGroup("Pattern").querySelector(".flame-hint")?.textContent,
    ).toContain("next time you enter an eligible Surface");
  });

  it("picks up a pattern that changed under a stable selection, instead of writing the stale one back", () => {
    // An undo back past the first pattern edit returns a transform with the
    // key gone; the working copy has to forget it too, or the next unrelated
    // edit would write it back.
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(
      { ...plain, surfacePattern: { kind: "wood", axis: "y" } },
      0,
      1,
    );
    ui.renderTransformEditor(plain, 0, 1);

    expect(patternFamilySelect().value).toBe("none");
    const scaleX = editorSlider("Scale X");
    scaleX.value = "0.7";
    scaleX.dispatchEvent(new Event("input"));
    expect(lastGeometry(handlers)).not.toHaveProperty("surfacePattern");
  });

  it("names an authored pattern on the transform list row, by family at the family defaults and custom otherwise", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformList(
      [
        plain,
        // At the family's defaults — exactly what a family pick or a
        // material starting point stores.
        { ...plain, id: 1, surfacePattern: { kind: "wood", axis: "y" } },
        // Axis off the default: no starting point's numbers.
        { ...plain, id: 2, surfacePattern: { kind: "marble", axis: "z" } },
        // Strength explicitly at the default still names the family.
        {
          ...plain,
          id: 3,
          surfacePattern: { kind: "strata", axis: "y", strength: 1 },
        },
        // Scale tuned away from the family default.
        {
          ...plain,
          id: 4,
          surfacePattern: { kind: "wood", axis: "y", scale: 4 },
        },
      ],
      null,
      null,
    );
    const rows = [
      ...document.querySelectorAll<HTMLElement>(
        "#transformList .transform-btn",
      ),
    ].map((b) => b.textContent ?? "");
    // Row 0 is the camera card.
    expect(rows[1]).not.toContain("Pattern");
    expect(rows[2]).toContain("Pattern: Wood");
    expect(rows[3]).toContain("Pattern: custom");
    expect(rows[4]).toContain("Pattern: Strata");
    expect(rows[5]).toContain("Pattern: custom");
  });

  describe("forward-orbit disclosure", () => {
    // An escape-time or Mandelbulb surface shades AND patterns the WHOLE
    // object with the first active transform's material
    // (surfaceForwardSlot, the kernels' firstChoice 0). The gate's route
    // kind reaches the panel with every eligibility refresh, and the rows
    // it would skip say so — the Finish group's own disclosure, one feature
    // over.
    const two: Transform[] = [
      { ...plain, surfacePattern: { kind: "wood", axis: "y" } },
      {
        ...plain,
        id: 1,
        position: [1, 0, 0],
        surfacePattern: { kind: "wood", axis: "y" },
      },
    ];

    function patternInputsDisabled(): boolean[] {
      return [
        patternFamilySelect().disabled,
        patternAxisSelect().disabled,
        editorSlider("Pattern scale").disabled,
        editorSlider("Pattern strength").disabled,
      ];
    }

    function patternInputs(): Array<HTMLInputElement | HTMLSelectElement> {
      return [
        patternFamilySelect(),
        patternAxisSelect(),
        editorSlider("Pattern scale"),
        editorSlider("Pattern strength"),
      ];
    }

    it("disables a non-head transform's pattern rows on an escape-shaped document, with the reason shown", () => {
      const ui = new Ui(document);
      ui.bind(noopHandlers());
      ui.renderTransformList(two, 1, null);
      ui.renderTransformEditor(two[1], 1, 2);
      ui.setSurfaceEligibility("eligible", null, "escape");

      expect(patternInputsDisabled()).toEqual([true, true, true, true]);
      expect(patternNote().classList.contains("hidden")).toBe(false);
      expect(patternNote().textContent).toMatch(/first active transform/);
      expect(patternNote().id).toBe("patternApplicabilityNote");
      for (const input of patternInputs()) {
        expect(input.getAttribute("aria-describedby")?.split(/\s+/)).toEqual(
          expect.arrayContaining([
            "transformPatternTimingHint",
            patternNote().id,
          ]),
        );
      }
    });

    it("keeps the head transform's rows live on the same document", () => {
      const ui = new Ui(document);
      ui.bind(noopHandlers());
      ui.renderTransformList(two, 0, null);
      ui.renderTransformEditor(two[0], 0, 2);
      ui.setSurfaceEligibility("eligible", null, "bulb");

      expect(patternInputsDisabled()).toEqual([false, false, false, false]);
      expect(patternNote().classList.contains("hidden")).toBe(true);
    });

    it("stores a full Surface refusal for a later-built editor without changing authored values", () => {
      const handlers = noopHandlers();
      const ui = new Ui(document);
      ui.bind(handlers);
      ui.setSurfaceEligibility(
        "ineligible",
        "map 1 uses variations and cannot be marched",
        null,
      );
      ui.renderTransformList([two[0]], 0, null);
      ui.renderTransformEditor(two[0], 0, 1);

      expect(patternInputsDisabled()).toEqual([true, true, true, true]);
      expect(patternFamilySelect().value).toBe("wood");
      expect(patternAxisSelect().value).toBe("y");
      expect(patternNote().textContent).toContain(
        "map 1 uses variations and cannot be marched",
      );
      expect(patternNote().textContent).toContain("stays authored");
      expect(handlers.onTransformGeometry).not.toHaveBeenCalled();
    });

    it.each(["ifs", "ifs4"] as const)(
      "disables every pattern input for a Weight-0 %s map, then restores it when the map becomes active",
      (kind) => {
        const ui = new Ui(document);
        ui.bind(noopHandlers());
        const inactive = { ...two[0], weight: 0 };
        ui.setSurfaceEligibility("eligible", null, kind);
        ui.renderTransformList([inactive], 0, null);
        ui.renderTransformEditor(inactive, 0, 1);

        expect(patternInputsDisabled()).toEqual([true, true, true, true]);
        expect(patternNote().textContent).toMatch(/Weight is 0/);
        expect(patternFamilySelect().value).toBe("wood");

        const active = { ...inactive, weight: 0.5 };
        ui.renderTransformList([active], 0, null);
        ui.renderTransformEditor(active, 0, 1);
        expect(patternInputsDisabled()).toEqual([false, false, false, false]);
        expect(patternNote().classList.contains("hidden")).toBe(true);
      },
    );

    it("re-enables the rows when the document routes back to an IFS surface, and applies to a later-built editor", () => {
      const ui = new Ui(document);
      ui.bind(noopHandlers());
      ui.renderTransformList(two, 1, null);
      ui.setSurfaceEligibility("eligible", null, "escape");
      // Built AFTER the gate pushed its kind: the disclosure applies at
      // build, not only on the next refresh.
      ui.renderTransformEditor(two[1], 1, 2);
      expect(patternFamilySelect().disabled).toBe(true);

      ui.setSurfaceEligibility("eligible", null, "ifs");
      expect(patternInputsDisabled()).toEqual([false, false, false, false]);
      expect(patternNote().classList.contains("hidden")).toBe(true);

      // A whole-document refusal supersedes the route-specific disclosure.
      ui.setSurfaceEligibility("ineligible", "not marchable", null);
      expect(patternInputsDisabled()).toEqual([true, true, true, true]);
      expect(patternNote().textContent).toContain("not marchable");
    });
  });
});

// The material starting points (Wood/Marble/Strata): a second select in the
// Finish group that sets the finish AND the pattern family together — the
// document stores only the numbers, never the name, and the two concepts
// (material preset, pattern family) stay deliberately distinct.
describe("Ui material starting points", () => {
  const plain: Transform = {
    id: 0,
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [0.5, 0.5, 0.5],
  };

  function materialSelect(): HTMLSelectElement {
    const select = document.querySelector<HTMLSelectElement>(
      "#transformEditor .finish-material",
    );
    if (!select) throw new Error("No finish-material select");
    return select;
  }

  function patternFamilySelect(): HTMLSelectElement {
    const select = document.querySelector<HTMLSelectElement>(
      "#transformEditor .pattern-family",
    );
    if (!select) throw new Error("No pattern-family select");
    return select;
  }

  function lastGeometry(handlers: UiHandlers) {
    const calls = vi.mocked(handlers.onTransformGeometry).mock.calls;
    return calls[calls.length - 1][1];
  }

  function pickMaterial(id: string): void {
    const select = materialSelect();
    select.value = id;
    select.dispatchEvent(new Event("change"));
  }

  function pickFamily(id: string): void {
    const select = patternFamilySelect();
    select.value = id;
    select.dispatchEvent(new Event("change"));
  }

  function drag(label: string, value: string): void {
    const slider = editorSlider(label);
    slider.value = value;
    slider.dispatchEvent(new Event("input"));
  }

  it("reads None for the all-clear state and Custom whenever either side deviates", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformEditor(plain, 0, 1);
    expect(materialSelect().value).toBe("none");

    // A finish alone is nobody's material.
    ui.renderTransformEditor({ ...plain, finish: { specular: 0.9 } }, 0, 1);
    expect(materialSelect().value).toBe("custom");

    // A pattern alone is nobody's material either (the strata preset pairs
    // the family with a matte finish, and this finish is classic).
    ui.renderTransformEditor(
      { ...plain, surfacePattern: { kind: "strata", axis: "y" } },
      0,
      1,
    );
    expect(materialSelect().value).toBe("custom");
  });

  it("picking Wood sets the documented finish and pattern, storing values only", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(plain, 0, 1);

    pickMaterial("wood");

    // Wood = the Satin finish (the three fields that differ from classic)
    // + the wood pattern at its own defaults (so only kind and axis are
    // stored). One emit for the whole pick.
    const geometry = lastGeometry(handlers);
    expect(geometry.finish).toEqual({
      specular: 0.25,
      shininess: 8,
      reflect: 0.08,
    });
    expect(geometry.surfacePattern).toEqual({ kind: "wood", axis: "y" });
    expect(materialSelect().value).toBe("wood");
    // The finish half reads as its own bundle, and the pattern half as its
    // family.
    expect(
      document.querySelector<HTMLSelectElement>(
        "#transformEditor .finish-bundle",
      )?.value,
    ).toBe("satin");
    expect(patternFamilySelect().value).toBe("wood");
    expect(editorReadout("Pattern scale").textContent).toBe("3.00");
    expect(vi.mocked(handlers.onTransformGeometry)).toHaveBeenCalledTimes(1);
    expect(handlers.onTransformCommit).toHaveBeenCalledOnce();
    expect(handlers.onTransformCommit).toHaveBeenCalledWith(0);
  });

  it("replaces a custom finish and pattern wholesale when a material is picked", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(
      {
        ...plain,
        finish: { transmit: 0.9, metalness: 0.2 },
        surfacePattern: { kind: "marble", axis: "z", scale: 7, strength: 0.4 },
      },
      0,
      1,
    );

    pickMaterial("strata");

    // Strata = the Matte finish (specular 0 is its only non-classic field)
    // + the strata pattern at its defaults: the stray marble axis, scale
    // and strength go, not merely the fields the preset happens to differ
    // on.
    const geometry = lastGeometry(handlers);
    expect(geometry.finish).toEqual({ specular: 0 });
    expect(geometry.surfacePattern).toEqual({ kind: "strata", axis: "y" });
    expect(materialSelect().value).toBe("strata");
  });

  it("None clears both the finish and the surfacePattern, emitting both removals explicitly", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(
      {
        ...plain,
        finish: { specular: 0.9 },
        surfacePattern: { kind: "wood", axis: "y" },
      },
      0,
      1,
    );

    pickMaterial("none");

    const geometry = lastGeometry(handlers);
    expect(geometry).toHaveProperty("finish");
    expect(geometry.finish).toBeUndefined();
    expect(geometry).toHaveProperty("surfacePattern");
    expect(geometry.surfacePattern).toBeUndefined();
    expect(materialSelect().value).toBe("none");
    expect(
      document.querySelector<HTMLSelectElement>(
        "#transformEditor .finish-bundle",
      )?.value,
    ).toBe("classic");
    expect(patternFamilySelect().value).toBe("none");
  });

  it("reads Custom when a material's constants change on either side, and the preset again when restored", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(plain, 0, 1);
    pickMaterial("wood");
    expect(materialSelect().value).toBe("wood");

    // Tune the pattern scale off wood's default 3: nobody's preset now.
    drag("Pattern scale", "50");
    expect(materialSelect().value).toBe("custom");
    expect(patternFamilySelect().value).toBe("wood");

    // Back to the default 3 (position 41 IS the wood default): wood again.
    drag("Pattern scale", "41");
    expect(materialSelect().value).toBe("wood");

    // Tune the finish half instead: custom again.
    drag("Finish specular", "0.7");
    expect(materialSelect().value).toBe("custom");
    drag("Finish specular", "0.25");
    expect(materialSelect().value).toBe("wood");
  });

  it("keeps a pattern family distinct from the material preset", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformEditor(plain, 0, 1);
    pickMaterial("wood");

    // Swap the family under a wood material: the material menu reads
    // Custom (marble pattern + satin finish is nobody's preset) while the
    // family menu names Marble and the finish half keeps reading Satin —
    // a preset may pair any family with any finish.
    pickFamily("marble");
    expect(materialSelect().value).toBe("custom");
    expect(patternFamilySelect().value).toBe("marble");
    expect(
      document.querySelector<HTMLSelectElement>(
        "#transformEditor .finish-bundle",
      )?.value,
    ).toBe("satin");
  });

  it("keeps the finish bundles working alongside the material menu", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(plain, 0, 1);
    pickMaterial("wood");
    vi.mocked(handlers.onTransformGeometry).mockClear();
    vi.mocked(handlers.onTransformCommit).mockClear();

    // Picking a bundle only touches the finish half: the pattern survives,
    // and the material menu reads Custom (chrome + wood pattern is
    // nobody's preset).
    const bundle = document.querySelector<HTMLSelectElement>(
      "#transformEditor .finish-bundle",
    );
    bundle!.value = "chrome";
    bundle!.dispatchEvent(new Event("change"));
    expect(materialSelect().value).toBe("custom");
    expect(patternFamilySelect().value).toBe("wood");
    expect(handlers.onTransformGeometry).toHaveBeenCalledOnce();
    expect(handlers.onTransformCommit).toHaveBeenCalledOnce();
    expect(handlers.onTransformCommit).toHaveBeenCalledWith(0);
  });
});

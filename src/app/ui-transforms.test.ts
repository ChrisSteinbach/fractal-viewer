// @vitest-environment jsdom
import { Ui } from "./ui";
import type { UiHandlers } from "./ui-handlers";
import { initialState } from "./state-initial";
import { updateTransform } from "./state-composition";
import type { AppState } from "./state-model";
import { decodeScene, encodeScene } from "./persist";
import { toSnapshot } from "./scene-snapshot";
import { barnsleyFern } from "../examples/presets-fern";
import { defaultTransforms } from "../examples/presets-flakes";
import { fernSpongeIsolated } from "../examples/presets-compositions";
import { juliaSet } from "../examples/presets-flame";
import { mandelboxRings } from "../examples/presets-escape";
import {
  swirlPentatopeLens,
  swirlTetrahedronLens,
  woodGrain,
} from "../examples/presets-surface";
import type { Transform } from "../shape/types";
import type { Vec3 } from "../shape/vec";
import { bundledEmitterShape, BUNDLED_EMITTER_SHAPES } from "./bundled-shapes";
import { GEAR_SHAPE, STAR_PRISM_SHAPE } from "../shape/shapes";
import {
  usePanelMarkup,
  editorGroup,
  editorGroupTitles,
  editorNumber,
  editorReadout,
  editorSlider,
  mirrorButton,
  noopHandlers,
} from "./ui-panel.fixture";

usePanelMarkup();

function transformButtons(): HTMLButtonElement[] {
  return Array.from(
    document.querySelectorAll<HTMLButtonElement>(
      "#transformList .transform-btn",
    ),
  );
}

describe("Ui.renderTransformList", () => {
  it("renders a camera row plus one row per transform", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformList(defaultTransforms(), null, null);

    const buttons = transformButtons();
    expect(buttons).toHaveLength(5);
    expect(buttons[0].textContent).toContain("Camera View");
    expect(buttons[0].classList.contains("selected")).toBe(true);
  });

  it("uses every registered emitter label in transform summaries", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    const base = defaultTransforms()[0];
    const transforms = BUNDLED_EMITTER_SHAPES.map((entry, index) => ({
      ...base,
      id: index,
      emitter: entry.shape,
    }));
    ui.renderTransformList(transforms, null, null);

    for (const [index, entry] of BUNDLED_EMITTER_SHAPES.entries()) {
      expect(transformButtons()[index + 1].textContent).toContain(
        `Shape: ${entry.label}`,
      );
    }
  });

  it("marks the selected transform and no others", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformList(defaultTransforms(), 2, null);

    const selected = transformButtons().filter((b) =>
      b.classList.contains("selected"),
    );
    expect(selected).toHaveLength(1);
    // Index 2 → third transform → fourth button (after the camera row).
    expect(transformButtons()[3].classList.contains("selected")).toBe(true);
  });

  it("invokes onSelect with the row's index (null for camera)", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformList(defaultTransforms(), null, null);

    transformButtons()[1].click();
    expect(handlers.onSelect).toHaveBeenCalledWith(0);
    transformButtons()[0].click();
    expect(handlers.onSelect).toHaveBeenCalledWith(null);
  });

  it("shows the full scale triple once any axis differs", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        // chiralLace's actual (mirrored, anisotropic) scale (presets-flakes.ts).
        scale: [0.54, -0.5, 0.46],
      },
      {
        id: 1,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0.5],
      },
    ];
    ui.renderTransformList(transforms, null, null);

    // Index 0 after the camera row is the first transform, index 1 the second.
    const buttons = transformButtons();
    expect(buttons[1].textContent).toContain("Scale: [0.54, -0.50, 0.46]");
    expect(buttons[2].textContent).toContain("Scale: 0.50");
  });

  it("lists the structural-color fields only for a map that authors them", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0.5],
        colorIndex: 0.25,
        colorSpeed: 0,
      },
      {
        id: 1,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0.5],
      },
    ];
    ui.renderTransformList(transforms, null, null);

    const buttons = transformButtons();
    expect(buttons[1].textContent).toContain("Color: 0.25");
    expect(buttons[1].textContent).toContain("Color speed: 0.00");
    // The second map rides the derived slot and the default speed, which are
    // not authoring — nothing to report, exactly like an omitted weight.
    expect(buttons[2].textContent).not.toContain("Color");
  });

  // The selection used to live in className alone — a screen reader heard
  // five identical unnamed-state buttons. aria-pressed is the render-mode
  // switch's pattern, kept live by the full rebuild per change.
  it("exposes the selection to ARIA via aria-pressed on every row", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformList(defaultTransforms(), 2, null);

    const pressed = transformButtons().map((b) =>
      b.getAttribute("aria-pressed"),
    );
    // Camera row, then transforms 1–4: index 2 → the fourth button.
    expect(pressed).toEqual(["false", "false", "false", "true", "false"]);
  });

  it("marks the selected final-transform row pressed too", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    const lens: Transform = {
      id: 99,
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    };
    ui.renderTransformList(defaultTransforms(), "final", lens);

    const buttons = transformButtons();
    const last = buttons[buttons.length - 1];
    expect(last.textContent).toContain("Final Transform");
    expect(last.getAttribute("aria-pressed")).toBe("true");
    expect(
      buttons.filter((b) => b.getAttribute("aria-pressed") === "true"),
    ).toHaveLength(1);
  });

  it("the list container is a labelled group", () => {
    const list = document.getElementById("transformList");
    expect(list?.getAttribute("role")).toBe("group");
    const title = document.getElementById(
      list?.getAttribute("aria-labelledby") ?? "",
    );
    expect(title?.textContent?.trim()).toBe("Select to edit");
  });
});

function editorSliders(): HTMLInputElement[] {
  return Array.from(
    document.querySelectorAll<HTMLInputElement>(
      "#transformEditor input[type='range']",
    ),
  );
}

describe("Ui.renderTransformEditor", () => {
  it("builds geometry, weight, shape, color, finish, and variation controls for the selection", () => {
    const transforms = defaultTransforms();
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformEditor(transforms[0], 0, transforms.length);

    expect(editorGroupTitles()).toEqual([
      "Position",
      "Rotation",
      "Scale",
      "Shear",
      "Weight",
      "Shape",
      "Color",
      "Finish",
      "Pattern",
      "Variations",
      "Post",
      "Position",
      "Rotation",
      "Scale",
      "Shear",
      "4D",
      "Position W",
      "Scale W",
      "Rotation W",
      "Shear W",
      "Post Position W",
      "Post Scale W",
      "Post Rotation W",
      "Post Shear W",
    ]);
    // 12 axis sliders (4 channels × 3) + 1 weight slider + 3 color sliders
    // (Index, Speed, Opacity) + 6 finish sliders + 2 pattern sliders (Scale,
    // Strength) + 8 in the 4D group (Position W, Scale W, 3 Rotation W,
    // 3 Shear W — always built, just collapsed for a w-less transform like
    // this one); a plain transform has no variations, so the Variations
    // group adds no range sliders (just a menu).
    // The Post group adds 12 channel rows and 8 Post W rows.
    expect(editorSliders()).toHaveLength(52);
  });

  it("pairs every rendered dynamic range and retains formatted/unit readouts", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformEditor(
      {
        ...defaultTransforms()[0],
        emitter: {
          parts: [
            {
              primitive: { kind: "torus", major: 0.8, minor: 0.3 },
              combine: "union",
            },
          ],
        },
        variations: [{ type: "mandelbox", weight: 1 }],
      },
      0,
      1,
    );
    ui.renderXaosSection(fernSpongeIsolated());

    const ranges = Array.from(
      document.querySelectorAll<HTMLInputElement>(
        "#transformEditor input[type='range'], #xaosLeakRows input[type='range']",
      ),
    );
    expect(ranges.length).toBeGreaterThan(31);
    for (const slider of ranges) {
      const pair = slider.closest(".range-number-pair");
      expect(pair).not.toBeNull();
      expect(pair?.querySelectorAll(".range-number-input")).toHaveLength(1);
      const readout =
        pair?.parentElement?.querySelector<HTMLElement>(":scope > .value");
      if (readout) {
        expect(readout.hidden).toBe(false);
        expect(slider.getAttribute("aria-describedby")?.split(/\s+/)).toContain(
          readout.id,
        );
        expect(
          pair
            ?.querySelector<HTMLInputElement>(".range-number-input")
            ?.getAttribute("aria-describedby")
            ?.split(/\s+/),
        ).toContain(readout.id);
      }
    }
  });

  it("opens only Position for a flat transform", () => {
    const transforms = defaultTransforms();
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformEditor(transforms[0], 0, transforms.length);

    const open = [
      ...document.querySelectorAll<HTMLDetailsElement>(
        "#transformEditor details[open]",
      ),
    ].map((d) => d.querySelector("summary")?.textContent);
    expect(open).toEqual(["Position"]);
  });

  it("sets, switches, and clears a selected transform's shape emitter", () => {
    const transforms = defaultTransforms();
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(transforms[1], 1, transforms.length);
    const select = document.querySelector<HTMLSelectElement>(
      '#transformEditor select[aria-label="Emitter shape"]',
    )!;

    expect(select.getAttribute("aria-describedby")).toBe(
      "transformTimingHint transformEmitterShapeCatalogHint",
    );
    expect(
      document.getElementById("transformEmitterShapeCatalogHint")?.textContent,
    ).toContain("Weight sets how often it appears");
    expect(
      editorGroup("Shape")
        .querySelector(".panel-explainer")
        ?.textContent?.replace(/\s+/g, " "),
    ).toContain("Surface Shape trap uses the same library");

    expect(select.value).toBe("");
    expect(Array.from(select.options).map((option) => option.value)).toEqual([
      "",
      ...BUNDLED_EMITTER_SHAPES.map((entry) => entry.kind),
      "custom",
      "authored",
    ]);
    for (const entry of BUNDLED_EMITTER_SHAPES) {
      select.value = entry.kind;
      select.dispatchEvent(new Event("change"));
      expect(handlers.onTransformEmitter).toHaveBeenLastCalledWith(
        1,
        entry.kind,
      );
    }

    select.value = "";
    select.dispatchEvent(new Event("change"));
    expect(handlers.onTransformEmitter).toHaveBeenLastCalledWith(1, null);
  });

  it("opens the shared composer for a valid imported analytic shape", () => {
    const transforms = defaultTransforms();
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(
      {
        ...transforms[1],
        emitter: {
          parts: [
            {
              primitive: { kind: "sphere", radius: 0.7312 },
              combine: "union",
            },
          ],
        },
      },
      1,
      transforms.length,
    );
    const select = document.querySelector<HTMLSelectElement>(
      '#transformEditor select[aria-label="Emitter shape"]',
    )!;

    expect(select.value).toBe("custom");
    expect(select.selectedOptions[0].hidden).toBe(false);
    expect(
      document.querySelector<HTMLInputElement>(
        'input[aria-label="Shape sphere radius"]',
      )?.value,
    ).toBe("0.7312");
  });

  it("expands custom ranges to preserve valid imported values", () => {
    const transforms = defaultTransforms();
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformEditor(
      {
        ...transforms[1],
        emitter: {
          parts: [
            {
              primitive: { kind: "sphere", radius: 10 },
              combine: "union",
              pose: { offset: [20, 0, 0], scale: 5 },
            },
          ],
        },
      },
      1,
      transforms.length,
    );

    const radius = document.querySelector<HTMLInputElement>(
      'input[aria-label="Shape sphere radius"]',
    )!;
    const offset = document.querySelector<HTMLInputElement>(
      'input[aria-label="Shape part offset X"]',
    )!;
    const scale = document.querySelector<HTMLInputElement>(
      'input[aria-label="Shape part scale"]',
    )!;
    expect([radius.value, radius.max]).toEqual(["10", "10"]);
    expect([offset.value, offset.max]).toEqual(["20", "20"]);
    expect([scale.value, scale.max]).toEqual(["5", "5"]);
  });

  it("edits flat union emitters with whole-shape structural commits", () => {
    const transforms = defaultTransforms();
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(
      {
        ...transforms[1],
        emitter: {
          parts: [
            {
              primitive: { kind: "sphere", radius: 0.7 },
              combine: "union",
            },
            {
              primitive: { kind: "box", half: [0.2, 0.2, 0.2] },
              combine: "union",
            },
          ],
        },
      },
      1,
      transforms.length,
    );
    const select = document.querySelector<HTMLSelectElement>(
      '#transformEditor select[aria-label="Emitter shape"]',
    )!;

    expect(select.value).toBe("custom");
    expect(
      document.querySelector("#transformEditor .shape-capability-note")
        ?.textContent,
    ).toContain("Available as an emitter and a Surface shape");
    expect(
      document.querySelectorAll("#transformEditor .shape-part-card"),
    ).toHaveLength(2);
    expect(
      document
        .querySelector("#transformEditor .shape-part-card")
        ?.getAttribute("aria-label"),
    ).toBe("Shape part 1");
    const operation = document.querySelector<HTMLSelectElement>(
      '#transformEditor select[aria-label="Shape part 2 operation"]',
    )!;
    expect([...operation.options].map((option) => option.value)).toEqual([
      "union",
    ]);
    document
      .querySelector<HTMLButtonElement>(
        '#transformEditor button[aria-label="Move shape part 2 up"]',
      )!
      .click();
    expect(handlers.onTransformEmitter).not.toHaveBeenCalled();
    expect(handlers.onTransformEmitterShape).toHaveBeenCalledWith(1, {
      parts: [
        {
          primitive: { kind: "box", half: [0.2, 0.2, 0.2] },
          combine: "union",
        },
        {
          primitive: { kind: "sphere", radius: 0.7 },
          combine: "union",
        },
      ],
    });
  });

  it("preserves an intersection emitter and prominently discloses its Surface-only fallback", () => {
    const transforms = defaultTransforms();
    const handlers = noopHandlers();
    const imported: Transform = {
      ...transforms[1],
      emitter: {
        parts: [
          {
            primitive: { kind: "sphere", radius: 0.7 },
            combine: "union",
          },
          {
            primitive: { kind: "box", half: [0.2, 0.2, 0.2] },
            combine: "intersect",
          },
        ],
      },
    };
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformList([imported], 0, null);
    ui.renderTransformEditor(imported, 0, 1);

    const select = document.querySelector<HTMLSelectElement>(
      '#transformEditor select[aria-label="Emitter shape"]',
    )!;
    expect(select.value).toBe("authored");
    expect(select.selectedOptions[0].hidden).toBe(true);
    expect(transformButtons()[1].textContent).toContain(
      "Shape: Authored (Surface only)",
    );
    expect(
      document.querySelector("#transformEditor .shape-capability-note")
        ?.textContent,
    ).toContain(
      "Surface can use this shape; other renderers use the transform normally",
    );
    expect(handlers.onTransformEmitterShape).not.toHaveBeenCalled();
  });

  it("enforces the eight-part composer cap in the UI", () => {
    const transforms = defaultTransforms();
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(
      {
        ...transforms[0],
        emitter: {
          parts: Array.from({ length: 8 }, (_, index) => ({
            primitive: { kind: "sphere" as const, radius: index + 1 },
            combine: "union" as const,
          })),
        },
      },
      0,
      transforms.length,
    );

    const add = document.querySelector<HTMLButtonElement>(
      '#transformEditor button[aria-label="Add shape part"]',
    )!;
    expect(add.disabled).toBe(true);
    expect(add.textContent).toContain("8/8");
    const removes = document.querySelectorAll<HTMLButtonElement>(
      '#transformEditor button[aria-label^="Remove shape part"]',
    );
    expect(removes).toHaveLength(8);
    expect([...removes].every((button) => !button.disabled)).toBe(true);
    removes[7].click();
    expect(handlers.onTransformEmitterShape).toHaveBeenCalledTimes(1);
    expect(
      vi.mocked(handlers.onTransformEmitterShape).mock.calls[0][1].parts,
    ).toHaveLength(7);
  });

  it("wires Add part and protects the one-part minimum", () => {
    const transforms = defaultTransforms();
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(
      {
        ...transforms[0],
        emitter: {
          parts: [
            {
              primitive: { kind: "sphere", radius: 0.7 },
              combine: "union",
            },
          ],
        },
      },
      0,
      transforms.length,
    );

    expect(
      document.querySelector<HTMLButtonElement>(
        '#transformEditor button[aria-label="Remove shape part 1"]',
      )?.disabled,
    ).toBe(true);
    const shapeActions = document.querySelectorAll<HTMLButtonElement>(
      "#transformEditor .shape-action-btn",
    );
    expect(shapeActions).toHaveLength(4);
    expect(
      [...shapeActions].every((button) =>
        button.classList.contains("btn-ghost"),
      ),
    ).toBe(true);
    document
      .querySelector<HTMLButtonElement>(
        '#transformEditor button[aria-label="Add shape part"]',
      )!
      .click();
    expect(handlers.onTransformEmitterShape).toHaveBeenCalledWith(0, {
      parts: [
        {
          primitive: { kind: "sphere", radius: 0.7 },
          combine: "union",
        },
        {
          primitive: { kind: "sphere", radius: 1 },
          combine: "union",
        },
      ],
    });
  });

  it("discloses ordinary-transform fallback for a structurally invalid imported emitter", () => {
    const transforms = defaultTransforms();
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformEditor(
      {
        ...transforms[0],
        emitter: {
          parts: [
            {
              primitive: { kind: "sphere", radius: 0.7 },
              combine: "intersect",
            },
          ],
        },
      },
      0,
      transforms.length,
    );

    expect(
      document.querySelector("#transformEditor .shape-capability-note")
        ?.textContent,
    ).toContain("remains an ordinary transform");
    expect(
      document.querySelector("#transformEditor .shape-capability-note")
        ?.textContent,
    ).toContain("Surface unavailable");
  });

  it("refuses over-budget generated shape source with an explicit per-mode status", () => {
    const transforms = defaultTransforms();
    const handlers = noopHandlers();
    const gear = {
      kind: "gear" as const,
      teeth: 13,
      radius: 0.9123456789012345,
      tooth: [0.1123456789012345, 0.0123456789012345] as [number, number],
      hole: 0.2123456789012345,
      halfHeight: 0.3123456789012345,
    };
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(
      {
        ...transforms[0],
        emitter: {
          parts: Array.from({ length: 8 }, (_, index) => ({
            primitive: gear,
            combine: "union" as const,
            pose: {
              offset: [
                Number.MAX_VALUE,
                -Number.MAX_VALUE,
                Number.MAX_VALUE,
              ] as [number, number, number],
              rotate: [
                index + 0.456789012345678,
                index + 0.567890123456789,
                index + 0.67890123456789,
              ] as [number, number, number],
              scale: index + 1.123456789012345,
            },
          })),
        },
      },
      0,
      transforms.length,
    );

    const select = document.querySelector<HTMLSelectElement>(
      '#transformEditor select[aria-label="Emitter shape"]',
    )!;
    expect(select.value).toBe("authored");
    const capability = document.querySelector(
      "#transformEditor .shape-capability-note",
    )?.textContent;
    expect(capability).toContain("Surface unavailable");
    expect(
      document.querySelector("#transformEditor .shape-authored-note:last-child")
        ?.textContent,
    ).toContain("8192");
    expect(
      document.querySelectorAll("#transformEditor .shape-part-card"),
    ).toHaveLength(0);
    expect(handlers.onTransformEmitterShape).not.toHaveBeenCalled();
  });

  it("commits custom emitter parameters once on release and exposes part pose in degrees", () => {
    const transforms = defaultTransforms();
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(
      {
        ...transforms[0],
        emitter: {
          parts: [
            {
              primitive: { kind: "sphere", radius: 1 },
              combine: "union",
            },
          ],
        },
      },
      0,
      transforms.length,
    );

    const radius = document.querySelector<HTMLInputElement>(
      'input[aria-label="Shape sphere radius"]',
    )!;
    for (const value of ["0.8", "0.65", "0.5"]) {
      radius.value = value;
      radius.dispatchEvent(new Event("input", { bubbles: true }));
    }
    expect(handlers.onTransformEmitterShape).not.toHaveBeenCalled();
    radius.dispatchEvent(new Event("change", { bubbles: true }));
    expect(handlers.onTransformEmitterShape).toHaveBeenCalledTimes(1);
    expect(handlers.onTransformEmitterShape).toHaveBeenLastCalledWith(0, {
      parts: [
        {
          primitive: { kind: "sphere", radius: 0.5 },
          combine: "union",
        },
      ],
    });

    const rotate = document.querySelector<HTMLInputElement>(
      'input[aria-label="Shape part rotation X"]',
    )!;
    rotate.value = "90";
    rotate.dispatchEvent(new Event("input", { bubbles: true }));
    rotate.dispatchEvent(new Event("change", { bubbles: true }));
    const rotated = vi.mocked(handlers.onTransformEmitterShape).mock
      .calls[1][1];
    expect(rotated.parts[0].pose?.rotate?.[0]).toBeCloseTo(Math.PI / 2);

    const kind = document.querySelector<HTMLSelectElement>(
      'select[aria-label="Shape part primitive kind"]',
    )!;
    kind.value = "gear";
    kind.dispatchEvent(new Event("change"));
    expect(
      document.querySelector('input[aria-label="Shape gear teeth"]'),
    ).not.toBeNull();
    expect(
      vi.mocked(handlers.onTransformEmitterShape).mock.calls[2][1].parts[0].pose
        ?.rotate?.[0],
    ).toBeCloseTo(Math.PI / 2);

    const teeth = document.querySelector<HTMLInputElement>(
      'input[aria-label="Shape gear teeth"]',
    )!;
    const body = document.querySelector<HTMLInputElement>(
      'input[aria-label="Shape gear body radius"]',
    )!;
    const tangential = document.querySelector<HTMLInputElement>(
      'input[aria-label="Shape gear tangential tooth half size"]',
    )!;
    const hole = document.querySelector<HTMLInputElement>(
      'input[aria-label="Shape gear hole radius"]',
    )!;
    teeth.value = "64";
    teeth.dispatchEvent(new Event("input", { bubbles: true }));
    expect(Number(tangential.value)).toBeLessThanOrEqual(
      Math.sin(Math.PI / 64),
    );
    body.value = "0.2";
    body.dispatchEvent(new Event("input", { bubbles: true }));
    expect(Number(hole.value)).toBeLessThan(0.2);
    expect(handlers.onTransformEmitterShape).toHaveBeenCalledTimes(3);
    body.dispatchEvent(new Event("change", { bubbles: true }));
    expect(handlers.onTransformEmitterShape).toHaveBeenCalledTimes(4);
  });

  it("opens Shape for an emitter and re-syncs the choice after an external edit", () => {
    const transforms = defaultTransforms();
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformEditor(
      { ...transforms[0], emitter: STAR_PRISM_SHAPE },
      0,
      transforms.length,
    );

    const open = document.querySelector<HTMLDetailsElement>(
      "#transformEditor details[open]",
    );
    const select = document.querySelector<HTMLSelectElement>(
      '#transformEditor select[aria-label="Emitter shape"]',
    )!;
    expect(open?.querySelector("summary")?.textContent).toBe("Shape");
    expect(select.value).toBe("star");

    ui.renderTransformEditor(
      { ...transforms[0], emitter: GEAR_SHAPE },
      0,
      transforms.length,
    );
    expect(select.value).toBe("gear");
  });

  it("groups every editor section under one exclusive disclosure name", () => {
    const transforms = defaultTransforms();
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformEditor(transforms[0], 0, transforms.length);

    // The twelve top-level groups; the 4D and Post sub-groups stay plain
    // divs, since a second level of exclusivity inside 4D would close
    // Position W to read Rotation W.
    const names = [
      ...document.querySelectorAll<HTMLDetailsElement>(
        "#transformEditor > details",
      ),
    ].map((d) => d.getAttribute("name"));
    expect(names).toHaveLength(12);
    expect(new Set(names).size).toBe(1);
  });

  it("keeps the group the user opened when the selection changes", () => {
    const transforms = defaultTransforms();
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformEditor(transforms[0], 0, transforms.length);

    // jsdom implements neither the exclusive-name behaviour nor the implicit
    // toggle event, so opening a group by hand is spelled out: the browser
    // would close Position itself and fire both events.
    const rotation = [
      ...document.querySelectorAll<HTMLDetailsElement>(
        "#transformEditor > details",
      ),
    ].find((d) => d.querySelector("summary")?.textContent === "Rotation");
    rotation!.open = true;
    rotation!.dispatchEvent(new Event("toggle"));

    ui.renderTransformEditor(transforms[1], 1, transforms.length);

    const open = [
      ...document.querySelectorAll<HTMLDetailsElement>(
        "#transformEditor details[open]",
      ),
    ].map((d) => d.querySelector("summary")?.textContent);
    expect(open).toEqual(["Rotation"]);
  });

  it("falls back to Position when the remembered group has no final-transform counterpart", () => {
    const transforms = defaultTransforms();
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformEditor(transforms[0], 0, transforms.length);

    const color = [
      ...document.querySelectorAll<HTMLDetailsElement>(
        "#transformEditor > details",
      ),
    ].find((d) => d.querySelector("summary")?.textContent === "Color");
    color!.open = true;
    color!.dispatchEvent(new Event("toggle"));

    // The final transform builds no Color group — a lens applied to every
    // point has no per-map color — so the remembered choice cannot be honored.
    ui.renderTransformEditor(transforms[0], "final", transforms.length);

    const open = [
      ...document.querySelectorAll<HTMLDetailsElement>(
        "#transformEditor details[open]",
      ),
    ].map((d) => d.querySelector("summary")?.textContent);
    expect(open).toEqual(["Position"]);
  });

  it("shows the stored rotation radians as degrees", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformEditor(
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, Math.PI / 4, 0],
        scale: [0.5, 0.5, 0.5],
      },
      0,
      1,
    );

    expect(editorSlider("Rotation Y").value).toBe("45");
  });

  it("reports an edited rotation axis back in radians, preserving the rest", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(
      {
        id: 0,
        position: [0.5, 0.5, 0.5],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0.5],
      },
      0,
      1,
    );

    const rotationY = editorSlider("Rotation Y");
    rotationY.value = "90";
    rotationY.dispatchEvent(new Event("input"));

    const calls = vi.mocked(handlers.onTransformGeometry).mock.calls;
    expect(calls).toHaveLength(1);
    const [index, geometry] = calls[0];
    expect(index).toBe(0);
    expect(geometry.rotation[1]).toBeCloseTo(Math.PI / 2);
    expect(geometry.rotation[0]).toBe(0);
    expect(geometry.position).toEqual([0.5, 0.5, 0.5]);
    expect(geometry.scale).toEqual([0.5, 0.5, 0.5]);
  });

  it("accepts exact degrees and settles one numeric transform change once", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(defaultTransforms()[0], 2, 3);

    const rotationY = editorNumber("Rotation Y");
    rotationY.value = "90";
    rotationY.dispatchEvent(new Event("change", { bubbles: true }));

    expect(editorSlider("Rotation Y").value).toBe("90");
    const geometry = vi.mocked(handlers.onTransformGeometry).mock.calls[0][1];
    expect(geometry.rotation[1]).toBeCloseTo(Math.PI / 2);
    expect(handlers.onTransformGeometry).toHaveBeenCalledOnce();
    expect(handlers.onTransformCommit).toHaveBeenCalledOnce();
    expect(handlers.onTransformCommit).toHaveBeenCalledWith(2);
  });

  it("applies an exact-number Arrow step live and settles it on keyup", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(defaultTransforms()[0], 2, 3);

    const positionX = editorNumber("Position X");
    positionX.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "ArrowUp",
        bubbles: true,
        cancelable: true,
      }),
    );

    expect(positionX.value).toBe("0.51");
    expect(editorSlider("Position X").value).toBe("0.51");
    expect(handlers.onTransformGeometry).toHaveBeenCalledOnce();
    expect(handlers.onTransformCommit).not.toHaveBeenCalled();

    positionX.dispatchEvent(
      new KeyboardEvent("keyup", { key: "ArrowUp", bubbles: true }),
    );
    expect(handlers.onTransformCommit).toHaveBeenCalledOnce();
    expect(handlers.onTransformCommit).toHaveBeenCalledWith(2);
  });

  it("accepts actual exact weights while keeping the range logarithmic", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor({ ...defaultTransforms()[0], weight: 1 }, 0, 1);

    const weight = editorNumber("Weight");
    weight.value = "3.25";
    weight.dispatchEvent(new Event("change", { bubbles: true }));

    const geometry = vi.mocked(handlers.onTransformGeometry).mock.calls[0][1];
    expect(geometry.weight).toBe(3.25);
    expect(Number(editorSlider("Weight").value)).toBeCloseTo(Math.log10(3.25));
    expect(handlers.onTransformCommit).toHaveBeenCalledOnce();
  });

  describe("exact values at flam3 precision", () => {
    // electricsheep.247.26977 imports with these values; whole degrees and
    // two decimals could not type any of them.
    it("accepts a fractional rotation and stores it in radians", () => {
      const handlers = noopHandlers();
      const ui = new Ui(document);
      ui.bind(handlers);
      ui.renderTransformEditor(defaultTransforms()[0], 0, 1);

      const rotationZ = editorNumber("Rotation Z");
      rotationZ.value = "79.01";
      rotationZ.dispatchEvent(new Event("change", { bubbles: true }));

      const geometry = vi.mocked(handlers.onTransformGeometry).mock.calls[0][1];
      expect(geometry.rotation[2]).toBeCloseTo((79.01 * Math.PI) / 180, 12);
      expect(rotationZ.getAttribute("aria-invalid")).toBeNull();
    });

    it("shows an imported fractional rotation to two decimals", () => {
      const ui = new Ui(document);
      ui.bind(noopHandlers());
      ui.renderTransformEditor(
        {
          id: 0,
          position: [0, 0, 0],
          rotation: [0, 0, (170.75 * Math.PI) / 180],
          scale: [0.5, 0.5, 0.5],
        },
        0,
        1,
      );

      expect(editorNumber("Rotation Z").value).toBe("170.75");
    });

    it("accepts four decimals on position, scale and shear", () => {
      const handlers = noopHandlers();
      const ui = new Ui(document);
      ui.bind(handlers);
      ui.renderTransformEditor(defaultTransforms()[0], 0, 1);

      for (const [label, value] of [
        ["Position X", "-0.0305"],
        ["Scale Y", "0.3705"],
        ["Shear XY", "-0.2436"],
      ] as const) {
        const input = editorNumber(label);
        input.value = value;
        input.dispatchEvent(new Event("change", { bubbles: true }));
        expect(input.value).toBe(value);
      }

      const calls = vi.mocked(handlers.onTransformGeometry).mock.calls;
      const geometry = calls[calls.length - 1][1];
      expect(geometry.position[0]).toBe(-0.0305);
      expect(geometry.scale[1]).toBe(0.3705);
      expect(geometry.shear![0]).toBe(-0.2436);
    });

    it("refuses a fifth decimal on position", () => {
      const handlers = noopHandlers();
      const ui = new Ui(document);
      ui.bind(handlers);
      ui.renderTransformEditor(defaultTransforms()[0], 0, 1);

      const positionX = editorNumber("Position X");
      positionX.value = "0.03051";
      positionX.dispatchEvent(new Event("change", { bubbles: true }));

      expect(positionX.getAttribute("aria-invalid")).toBe("true");
      expect(handlers.onTransformGeometry).not.toHaveBeenCalled();
    });

    it("keeps ordinary values at two displayed decimals", () => {
      const ui = new Ui(document);
      ui.bind(noopHandlers());
      ui.renderTransformEditor(defaultTransforms()[0], 0, 1);

      expect(editorNumber("Scale X").value).toMatch(/^\d+\.\d{2,4}$/);
      expect(editorNumber("Rotation X").value).toBe("0");
    });

    it("opens an imported weight above 20 at its value with the range widened", () => {
      const ui = new Ui(document);
      ui.bind(noopHandlers());
      ui.renderTransformEditor({ ...defaultTransforms()[0], weight: 25 }, 0, 1);

      expect(editorNumber("Weight").value).toBe("25.00");
      expect(Number(editorSlider("Weight").max)).toBeCloseTo(Math.log10(25));
    });

    it("accepts a typed weight above 20 instead of refusing it", () => {
      const handlers = noopHandlers();
      const ui = new Ui(document);
      ui.bind(handlers);
      ui.renderTransformEditor({ ...defaultTransforms()[0], weight: 1 }, 0, 1);

      const weight = editorNumber("Weight");
      weight.value = "37.125";
      weight.dispatchEvent(new Event("change", { bubbles: true }));

      const geometry = vi.mocked(handlers.onTransformGeometry).mock.calls[0][1];
      expect(geometry.weight).toBe(37.125);
      expect(Number(editorSlider("Weight").max)).toBeCloseTo(
        Math.log10(37.125),
      );
      expect(handlers.onTransformCommit).toHaveBeenCalledOnce();
    });

    it("re-widens the weight range when a sync lands a larger weight", () => {
      const ui = new Ui(document);
      ui.bind(noopHandlers());
      const transform = { ...defaultTransforms()[0], weight: 1 };
      ui.renderTransformEditor(transform, 0, 1);

      ui.renderTransformEditor({ ...transform, weight: 250 }, 0, 1);

      expect(editorNumber("Weight").value).toBe("250.00");
      expect(Number(editorSlider("Weight").max)).toBeCloseTo(Math.log10(250));
    });

    it("gives the W channels the same precision (the 4D twin)", () => {
      const handlers = noopHandlers();
      const ui = new Ui(document);
      ui.bind(handlers);
      ui.renderTransformEditor(defaultTransforms()[0], 0, 1);

      const rotationXW = editorNumber("Rotation XW");
      rotationXW.value = "12.34";
      rotationXW.dispatchEvent(new Event("change", { bubbles: true }));
      const positionW = editorNumber("Position W");
      positionW.value = "0.1234";
      positionW.dispatchEvent(new Event("change", { bubbles: true }));
      const shearYW = editorNumber("Shear YW");
      shearYW.value = "-0.0101";
      shearYW.dispatchEvent(new Event("change", { bubbles: true }));

      const calls = vi.mocked(handlers.onTransformGeometry).mock.calls;
      const w = calls[calls.length - 1][1].w!;
      expect(w.rotation!.xw).toBeCloseTo((12.34 * Math.PI) / 180, 12);
      expect(w.position).toBe(0.1234);
      expect(w.shear!.yw).toBe(-0.0101);
    });
  });

  it("keeps an invalid numeric draft from mutating or settling the transform", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(defaultTransforms()[0], 0, 1);

    const rotationX = editorNumber("Rotation X");
    rotationX.value = "999";
    rotationX.dispatchEvent(new Event("change", { bubbles: true }));

    expect(rotationX.value).toBe("999");
    expect(rotationX.getAttribute("aria-invalid")).toBe("true");
    expect(handlers.onTransformGeometry).not.toHaveBeenCalled();
    expect(handlers.onTransformCommit).not.toHaveBeenCalled();
  });

  it("keeps range inputs mutation-only until one bubbling change commits the current target", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0.5],
      },
      2,
      3,
    );

    const positionX = editorSlider("Position X");
    positionX.value = "0.25";
    positionX.dispatchEvent(new Event("input"));
    positionX.value = "0.5";
    positionX.dispatchEvent(new Event("input"));

    expect(handlers.onTransformGeometry).toHaveBeenCalledTimes(2);
    expect(handlers.onTransformCommit).not.toHaveBeenCalled();

    positionX.dispatchEvent(new Event("change", { bubbles: true }));
    expect(handlers.onTransformCommit).toHaveBeenCalledOnce();
    expect(handlers.onTransformCommit).toHaveBeenCalledWith(2);
  });

  it("ignores bubbling changes from connected non-range inputs", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(defaultTransforms()[0], 0, 1);

    const number = document.createElement("input");
    number.type = "number";
    document.getElementById("transformEditor")!.appendChild(number);
    number.dispatchEvent(new Event("change", { bubbles: true }));

    expect(handlers.onTransformCommit).not.toHaveBeenCalled();
  });

  it("supports non-uniform scale", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0.5],
      },
      0,
      1,
    );

    const scaleX = editorSlider("Scale X");
    scaleX.value = "1.2";
    scaleX.dispatchEvent(new Event("input"));

    const geometry = vi.mocked(handlers.onTransformGeometry).mock.calls[0][1];
    expect(geometry.scale).toEqual([1.2, 0.5, 0.5]);
  });

  it("renders a mirrored (negative) scale as a magnitude slider with its mirror toggle pressed", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformEditor(
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        // chiralLace's actual scale (presets-flakes.ts): a mirrored Y with unequal
        // magnitudes on the other two axes.
        scale: [0.54, -0.5, 0.46],
      },
      0,
      1,
    );

    expect(editorSlider("Scale Y").value).toBe("0.5");
    expect(editorReadout("Scale Y").textContent).toBe("-0.50");
    expect(mirrorButton("Mirror Scale Y").getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(mirrorButton("Mirror Scale X").getAttribute("aria-pressed")).toBe(
      "false",
    );
  });

  it("preserves the mirror when dragging a mirrored axis's scale slider", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.54, -0.5, 0.46],
      },
      0,
      1,
    );

    const scaleY = editorSlider("Scale Y");
    scaleY.value = "0.6";
    scaleY.dispatchEvent(new Event("input"));

    const geometry = vi.mocked(handlers.onTransformGeometry).mock.calls[0][1];
    expect(geometry.scale).toEqual([0.54, -0.6, 0.46]);
  });

  it("flips one axis's scale sign when its mirror toggle is clicked", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0.5],
      },
      0,
      1,
    );

    mirrorButton("Mirror Scale X").click();

    const geometry = vi.mocked(handlers.onTransformGeometry).mock.calls[0][1];
    expect(geometry.scale).toEqual([-0.5, 0.5, 0.5]);
    expect(mirrorButton("Mirror Scale X").getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(editorReadout("Scale X").textContent).toBe("-0.50");
    expect(editorSlider("Scale X").value).toBe("0.5");
    expect(handlers.onTransformCommit).toHaveBeenCalledOnce();
    expect(handlers.onTransformCommit).toHaveBeenCalledWith(0);
    expect(
      vi.mocked(handlers.onTransformGeometry).mock.invocationCallOrder[0],
    ).toBeLessThan(
      vi.mocked(handlers.onTransformCommit).mock.invocationCallOrder[0],
    );
  });

  it("clears the mirror when a pressed toggle is clicked again", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [-0.5, 0.5, 0.5],
      },
      0,
      1,
    );

    mirrorButton("Mirror Scale X").click();

    const geometry = vi.mocked(handlers.onTransformGeometry).mock.calls[0][1];
    expect(geometry.scale).toEqual([0.5, 0.5, 0.5]);
    expect(mirrorButton("Mirror Scale X").getAttribute("aria-pressed")).toBe(
      "false",
    );
  });

  it("re-syncs the mirror toggles when the selection's scale sign changes externally", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    const base: Transform = {
      id: 0,
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [0.5, 0.5, 0.5],
    };
    ui.renderTransformEditor(base, 0, 1);
    // Same index → no rebuild, just a re-sync (guide-box drag / undo path).
    ui.renderTransformEditor({ ...base, scale: [0.5, -0.5, 0.5] }, 0, 1);

    expect(mirrorButton("Mirror Scale Y").getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(editorSlider("Scale Y").value).toBe("0.5");
    expect(editorReadout("Scale Y").textContent).toBe("-0.50");
  });

  it("labels shear rows XY/XZ/YZ and reports an edit back, preserving the rest", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0.5],
      },
      0,
      1,
    );

    const shearXY = editorSlider("Shear XY");
    shearXY.value = "0.5";
    shearXY.dispatchEvent(new Event("input"));

    const geometry = vi.mocked(handlers.onTransformGeometry).mock.calls[0][1];
    expect(geometry.shear).toEqual([0.5, 0, 0]);
    expect(geometry.scale).toEqual([0.5, 0.5, 0.5]);
  });

  it("shows the stored weight and reports an edit back as a multiplier", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0.5],
        weight: 1,
      },
      0,
      1,
    );

    const weight = editorSlider("Weight");
    // Log-scaled: the default weight of 1 sits at slider value 0.
    expect(weight.value).toBe("0");

    weight.value = "1"; // 10^1 = 10×
    weight.dispatchEvent(new Event("input"));

    const geometry = vi.mocked(handlers.onTransformGeometry).mock.calls[0][1];
    expect(geometry.weight).toBeCloseTo(10);
  });

  it("re-syncs the sliders when the transform changes under the same selection", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    const base: Transform = {
      id: 0,
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [0.5, 0.5, 0.5],
    };
    ui.renderTransformEditor(base, 0, 1);
    // Same index → no rebuild; a drag moved X, so that slider should follow.
    ui.renderTransformEditor({ ...base, position: [1, 0, 0] }, 0, 1);

    expect(editorSlider("Position X").value).toBe("1");
  });

  it("clears the editor in camera mode", () => {
    const transforms = defaultTransforms();
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformEditor(transforms[0], 0, transforms.length);
    // 32 classic rows (Opacity among them) + the three optics rows (glass
    // index, distortion, optical scale) + the Post group's 12 channel rows +
    // the 4D group's 8 Post W rows.
    expect(editorSliders()).toHaveLength(52);

    ui.renderTransformEditor(null, null, 1);
    expect(document.getElementById("transformEditor")?.children).toHaveLength(
      0,
    );
  });
});

describe("Ui final transform", () => {
  const lens: Transform = {
    id: 0,
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
  };

  function finalRow(): HTMLButtonElement | undefined {
    return transformButtons().find((b) =>
      b.textContent?.includes("Final Transform"),
    );
  }

  it("reports the lens toggle state on change", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);

    const toggle = document.getElementById(
      "finalTransformToggle",
    ) as HTMLInputElement;
    toggle.checked = true;
    toggle.dispatchEvent(new Event("change"));

    expect(handlers.onToggleFinalTransform).toHaveBeenCalledWith(true);
  });

  it("reflects an enabled lens into the toggle checkbox", () => {
    const ui = new Ui(document);
    ui.updateLabels({ ...initialState(true), finalTransform: lens });
    expect(
      (document.getElementById("finalTransformToggle") as HTMLInputElement)
        .checked,
    ).toBe(true);
  });

  it("adds a selectable lens row only when a final transform exists", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());

    ui.renderTransformList(defaultTransforms(), null, null);
    expect(finalRow()).toBeUndefined();

    ui.renderTransformList(defaultTransforms(), null, lens);
    expect(finalRow()).toBeDefined();
  });

  it("selects the final transform when its row is clicked", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformList(defaultTransforms(), null, lens);

    finalRow()!.click();
    expect(handlers.onSelect).toHaveBeenCalledWith("final");
  });

  it("edits the final transform without a selection-weight control", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformEditor(lens, "final", 1);

    // Same channels as a transform, but no Weight or Shape group — neither a
    // selection probability nor an emitter means anything for a lens applied
    // to every point. The 4D group is still there: both editors get it, and
    // so is Color (the lens recolors what it plots).
    expect(editorGroupTitles()).toEqual([
      "Position",
      "Rotation",
      "Scale",
      "Shear",
      "Color",
      "Variations",
      "Post",
      "Position",
      "Rotation",
      "Scale",
      "Shear",
      "4D",
      "Position W",
      "Scale W",
      "Rotation W",
      "Shear W",
      "Post Position W",
      "Post Scale W",
      "Post Rotation W",
      "Post Shear W",
    ]);
  });

  it("reports final-transform edits through onFinalTransformGeometry, with no weight", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(lens, "final", 1);

    const scaleX = editorSlider("Scale X");
    scaleX.value = "1.5";
    scaleX.dispatchEvent(new Event("input"));

    expect(handlers.onTransformGeometry).not.toHaveBeenCalled();
    const calls = vi.mocked(handlers.onFinalTransformGeometry).mock.calls;
    expect(calls).toHaveLength(1);
    const geometry = calls[0][0];
    expect(geometry.scale).toEqual([1.5, 1, 1]);
    expect(geometry).not.toHaveProperty("weight");
  });

  it("commits a settled final-transform range to the final target", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(lens, "final", 1);

    const positionZ = editorSlider("Position Z");
    positionZ.value = "0.4";
    positionZ.dispatchEvent(new Event("input"));
    expect(handlers.onTransformCommit).not.toHaveBeenCalled();

    positionZ.dispatchEvent(new Event("change", { bubbles: true }));
    expect(handlers.onTransformCommit).toHaveBeenCalledOnce();
    expect(handlers.onTransformCommit).toHaveBeenCalledWith("final");
  });

  it.each([swirlTetrahedronLens, swirlPentatopeLens])(
    "opens a swirl showcase's final editor with its full compensated weight (%#)",
    (makeLens) => {
      const ui = new Ui(document);
      ui.bind(noopHandlers());
      const final = makeLens();
      ui.renderTransformEditor(final, "final", 4);
      expect(Number(editorSlider("Variation swirl").max)).toBeGreaterThan(2);
      const exact = document.querySelector<HTMLInputElement>(
        '[aria-label="Variation swirl exact value"]',
      )!;
      expect(Number(exact.value)).toBeCloseTo(final.variations![0].weight, 2);
      expect(document.getElementById("finalSwirlRadiusSlider")).not.toBeNull();
    },
  );

  it("retains radius focus and commits once through a synchronous compensated edit", () => {
    const ui = new Ui(document);
    const handlers = noopHandlers();
    const final = swirlPentatopeLens();
    ui.bind(handlers);
    ui.renderTransformEditor(final, "final", 5);
    ui.setFinalSwirlRadius({
      available: true,
      radius: 0.485,
      min: 0.02,
      max: 2,
      fitAvailable: true,
    });
    handlers.onFinalSwirlRadius = vi.fn((radius) => {
      // An app refresh adjusts several coupled fields at once, including a
      // Scale below the ordinary guide span and its implicit Scale W.
      ui.renderTransformEditor(
        {
          ...final,
          scale: [0.03, 0.03, 0.03],
          variations: [{ type: "swirl", weight: 1 / 0.03 }],
        },
        "final",
        5,
      );
      ui.setFinalSwirlRadius({
        available: true,
        radius,
        min: 0.02,
        max: 2,
        fitAvailable: true,
      });
    });
    const input = document.getElementById(
      "finalSwirlRadiusSliderNumber",
    ) as HTMLInputElement;
    input.focus();
    input.value = "0.03";
    input.dispatchEvent(new Event("change", { bubbles: true }));
    expect(document.activeElement).toBe(input);
    expect(input.isConnected).toBe(true);
    expect(handlers.onFinalSwirlRadius).toHaveBeenCalledExactlyOnceWith(0.03);
    expect(handlers.onTransformCommit).toHaveBeenCalledExactlyOnceWith("final");
    expect(editorSlider("Scale X").value).toBe("0.03");
    expect(editorSlider("Scale W").value).toBe("0.03");
  });

  it("keeps an unavailable authored swirl radius disabled with its adjacent reason", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformEditor(swirlTetrahedronLens(), "final", 4);
    ui.setFinalSwirlRadius({
      available: false,
      reason: "Use Swirl without another active variation.",
    });
    expect(editorSlider("Swirl radius").disabled).toBe(true);
    expect(
      (
        document.getElementById(
          "finalSwirlRadiusSliderNumber",
        ) as HTMLInputElement
      ).disabled,
    ).toBe(true);
    expect(
      document.getElementById("finalSwirlRadiusNote")!.textContent,
    ).toContain("without another active variation");
  });
});

describe("Ui transform editor — Post group", () => {
  // electricsheep.247.26977's dominant waves2 xform carries this post=
  // ("1.01425 0.0222738 -0.0222738 1.01425 -0.235982 -0.00124673"), lifted
  // into our row-major 3x3 as flame-file-import.ts lifts it.
  const waves2Post = {
    m: [1.01425, -0.0222738, 0, 0.0222738, 1.01425, 0, 0, 0, 1],
    t: [-0.235982, -0.00124673, 0] as Vec3,
  };

  function waves2Map(): Transform {
    return {
      id: 0,
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [0.5, 0.5, 0.5],
      variations: [{ type: "waves2", weight: 1 }],
      post: { m: [...waves2Post.m], t: [...waves2Post.t] as Vec3 },
    };
  }

  function moveSlider(label: string, value: number): void {
    const slider = editorSlider(label);
    slider.value = String(value);
    slider.dispatchEvent(new Event("input"));
  }

  function lastGeometry(handlers: UiHandlers) {
    const calls = vi.mocked(handlers.onTransformGeometry).mock.calls;
    return calls[calls.length - 1][1];
  }

  it("shows an imported post through the pre-affine's channels", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformEditor(waves2Map(), 0, 1);

    expect(Number(editorNumber("Post Scale X").value)).toBeCloseTo(1.0145, 4);
    expect(Number(editorNumber("Post Position X").value)).toBe(-0.236);
    expect(Number(editorNumber("Post Rotation Z").value)).toBeCloseTo(1.26, 2);
  });

  it("carries an imported post verbatim through an unrelated edit", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(waves2Map(), 0, 1);

    moveSlider("Position X", 0.25);

    expect(lastGeometry(handlers).post).toEqual(waves2Post);
  });

  it("authors a post on a map that had none once a Post row moves", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor({ ...waves2Map(), post: undefined }, 0, 1);

    moveSlider("Post Position Y", 0.5);

    expect(lastGeometry(handlers).post).toEqual({
      m: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      t: [0, 0.5, 0],
    });
  });

  it("emits no post key for an unauthored map's unrelated edits", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    const { post: _omitted, ...plainMap } = waves2Map();
    ui.renderTransformEditor(plainMap, 0, 1);

    moveSlider("Position X", 0.25);

    expect("post" in lastGeometry(handlers)).toBe(false);
  });

  it("removes the post when its rows return to the identity", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor({ ...waves2Map(), post: undefined }, 0, 1);

    moveSlider("Post Shear XY", 0.4);
    moveSlider("Post Shear XY", 0);

    const geometry = lastGeometry(handlers);
    expect("post" in geometry).toBe(true);
    expect(geometry.post).toBeUndefined();
  });

  it("disables Reset post on a map with no post", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformEditor({ ...waves2Map(), post: undefined }, 0, 1);

    const reset = document.querySelector<HTMLButtonElement>(
      '#transformEditor button[aria-label="Reset post to identity"]',
    );
    expect(reset?.disabled).toBe(true);
  });

  it("resets a post to the identity and settles the edit", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(waves2Map(), 0, 1);

    const reset = document.querySelector<HTMLButtonElement>(
      '#transformEditor button[aria-label="Reset post to identity"]',
    );
    reset?.click();

    const geometry = lastGeometry(handlers);
    expect("post" in geometry).toBe(true);
    expect(geometry.post).toBeUndefined();
    expect(handlers.onTransformCommit).toHaveBeenCalledWith(0);
    expect(editorNumber("Post Scale X").value).toBe("1.00");
  });

  it("keeps a Mirror X on X when its own edit syncs back", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    const map = { ...waves2Map(), post: undefined };
    ui.renderTransformEditor(map, 0, 1);

    document
      .querySelector<HTMLButtonElement>(
        '#transformEditor button[aria-label="Mirror Post Scale X"]',
      )
      ?.click();
    ui.renderTransformEditor(
      { ...map, post: lastGeometry(handlers).post },
      0,
      1,
    );

    const mirrorX = document.querySelector(
      '#transformEditor button[aria-label="Mirror Post Scale X"]',
    );
    expect(mirrorX?.getAttribute("aria-pressed")).toBe("true");
  });

  it("re-derives the rows when the post changes from outside", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformEditor({ ...waves2Map(), post: undefined }, 0, 1);

    ui.renderTransformEditor(waves2Map(), 0, 1);

    expect(Number(editorNumber("Post Scale X").value)).toBeCloseTo(1.0145, 4);
  });

  it("says a post on a map without variations composes into the affine", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformEditor({ ...waves2Map(), variations: [] }, 0, 1);

    expect(document.getElementById("transformPostNote")?.textContent).toMatch(
      /composes into the affine/,
    );
  });

  it("says a shape emitter skips the post", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.renderTransformEditor(
      { ...waves2Map(), emitter: bundledEmitterShape("gear") },
      0,
      1,
    );

    expect(document.getElementById("transformPostNote")?.textContent).toMatch(
      /skip the post/,
    );
  });

  it("authors the post's w-plane terms from the 4D group's Post W rows", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(waves2Map(), 0, 1);

    moveSlider("Post Rotation XW", 30);

    const geometry = lastGeometry(handlers);
    expect(geometry.w).toEqual({ post: { rotation: { xw: Math.PI / 6 } } });
    expect(geometry.post).toEqual(waves2Post);
  });

  it("offers the Post group on the final transform too", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(waves2Map(), "final", 1);

    moveSlider("Post Position Z", 0.5);

    const calls = vi.mocked(handlers.onFinalTransformGeometry).mock.calls;
    expect(calls[calls.length - 1][0].post?.t).toEqual([
      expect.closeTo(-0.235982, 10),
      expect.closeTo(-0.00124673, 10),
      0.5,
    ]);
  });
});

// Shipped values the sliders' spans do not reach: a flat axis, a far anchor,
// a fold scale past the variation span. Each is typed into the exact boxes of
// a plain map and must save as the preset does.
describe("Ui: preset values typed into the exact boxes", () => {
  const BLANK: Transform = {
    id: 0,
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [0.5, 0.5, 0.5],
  };

  const document_ = (t: Transform): string =>
    encodeScene(
      toSnapshot({ ...initialState(false), transforms: [{ ...t, id: 0 }] }),
    );

  function type(label: string, value: number): void {
    const input = editorNumber(label);
    input.value = String(Number(value.toFixed(4)));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    expect(input.getAttribute("aria-invalid")).toBeNull();
  }

  /** Render `start`, run `edit`, and return what the document then holds. */
  function authored(start: Transform, edit: () => void): Transform {
    let state: AppState = { ...initialState(false), transforms: [start] };
    const handlers = noopHandlers();
    handlers.onTransformGeometry = (index, geometry) => {
      state = updateTransform(state, index, geometry);
    };
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.renderTransformEditor(start, 0, 1);
    edit();
    return state.transforms[0];
  }

  function typeAffine(t: Transform): void {
    (["X", "Y", "Z"] as const).forEach((axis, i) => {
      type(`Position ${axis}`, t.position[i]);
      type(`Rotation ${axis}`, (t.rotation[i] * 180) / Math.PI);
      type(`Scale ${axis}`, t.scale[i]);
    });
    (["XY", "XZ", "YZ"] as const).forEach((plane, i) => {
      type(`Shear ${plane}`, t.shear?.[i] ?? 0);
    });
  }

  it("builds the Julia Set's flat sheet as the preset saves it", () => {
    const preset = juliaSet()[0];
    const built = authored(
      { ...BLANK, variations: [{ type: "julia", weight: 1 }] },
      () => typeAffine(preset),
    );
    expect(built.scale[2]).toBe(0);
    expect(document_(built)).toBe(document_(preset));
  });

  it("builds Barnsley's singular stem as the preset saves it", () => {
    const preset = barnsleyFern()[0];
    const built = authored(BLANK, () => {
      typeAffine(preset);
      type("Weight", preset.weight!);
    });
    expect(built.scale[0]).toBe(0);
    expect(document_(built)).toBe(document_(preset));
  });

  it.each(woodGrain().map((map, i) => [i, map] as const))(
    "builds Wood Grain's map %d, its far anchor included",
    (_, preset) => {
      const built = authored(
        { ...BLANK, surfacePattern: preset.surfacePattern },
        () => {
          typeAffine(preset);
          type("Position W", preset.w!.position!);
          type("Scale W", preset.w!.scale!);
        },
      );
      expect(document_(built)).toBe(document_(preset));
    },
  );

  it("types Mandelbox Rings' fold scale of 3 on a fresh variation row", () => {
    const preset = mandelboxRings()[0];
    const built = authored(
      {
        ...preset,
        variations: preset.variations!.map((v) => ({ ...v, weight: 1 })),
      },
      () => type("Variation mandelbox", 3),
    );
    expect(document_(built)).toBe(document_(preset));
  });

  it("authors a flat W axis, and Mirror on flat axes does nothing", () => {
    const built = authored(BLANK, () => {
      type("Scale X", 0);
      type("Scale W", 0);
      mirrorButton("Mirror Scale X").click();
      expect(mirrorButton("Mirror Scale W").disabled).toBe(true);
    });
    expect(built.w).toStrictEqual({ scale: 0 });
    const reloaded = decodeScene(document_(built))!.transforms[0];
    expect(reloaded.scale[0]).toBe(0);
    expect(reloaded.w).toStrictEqual({ scale: 0 });
  });

  it("carries a Position W past the slider's span through a reload", () => {
    const built = authored(BLANK, () => type("Position W", 4));
    expect(decodeScene(document_(built))!.transforms[0].w).toStrictEqual({
      position: 4,
    });
  });

  it.each([
    ["Scale X", -0.5, "Enter a value from 0 to 2."],
    ["Variation julia", 101, "Enter a value from -100 to 100."],
  ])(
    "refuses %s = %d, which a saved file would change",
    (label, value, why) => {
      const built = authored(
        { ...BLANK, variations: [{ type: "julia", weight: 1 }] },
        () => {
          const input = editorNumber(label);
          input.value = String(value);
          input.dispatchEvent(new Event("change", { bubbles: true }));
          expect(input.validationMessage).toBe(why);
        },
      );
      expect(built.scale).toEqual(BLANK.scale);
      expect(built.variations).toEqual([{ type: "julia", weight: 1 }]);
    },
  );
});

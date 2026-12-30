/** Per-map shape, color and opacity, plus color for the final lens. */
import { type TransformDraft } from "./editor-draft";
import type { AxisRows } from "./editor-axis";

import type { ShapeComposerPanel } from "./shape-composer-panel";
import { AUTHORED_SHAPE_LABELS } from "./shape-composer-panel";

import {
  DEFAULT_COLOR_SPEED,
  derivedColorIndex,
  resolveFinalColor,
} from "../fractal/chaos-game-prepare";
import { type AxisControl } from "./editor-range";
import type { ShapeSpec, Transform } from "../fractal/types";

import {
  BUNDLED_EMITTER_SHAPES,
  bundledEmitterForShape,
  bundledShapeEntry,
  bundledShapeOptionLabel,
  type BundledEmitterKind,
} from "./bundled-shapes";
import {
  analyzeAuthoredShapeCapabilities,
  authoredShapeComposerDraft,
} from "./authored-shape";
type EmitterSelectValue = "" | BundledEmitterKind | "custom" | "authored";

/** Resolve a document emitter to the editor's built-in or analytic-composer
 * vocabulary. `authored` preserves meshes and unsamplable imported specs
 * without pretending the composer can reproduce them. */
function emitterSelectValue(
  emitter: ShapeSpec | undefined,
): EmitterSelectValue {
  if (!emitter) return "";
  return (
    bundledEmitterForShape(emitter)?.kind ??
    (authoredShapeComposerDraft(emitter, "emitter") ? "custom" : "authored")
  );
}

/** One concise shape line for a transform-list row. */
export function emitterSummary(t: Transform): string[] {
  if (!t.emitter) return [];
  const bundled = bundledEmitterForShape(t.emitter);
  const draft = authoredShapeComposerDraft(t.emitter, "emitter");
  const capabilities = analyzeAuthoredShapeCapabilities(t.emitter);
  return [
    `Shape: ${bundled?.label ?? (draft ? (draft.parts.length === 1 ? `Custom ${AUTHORED_SHAPE_LABELS[draft.parts[0].primitive.kind]}` : `Custom · ${draft.parts.length} parts`) : capabilities.modes.emitter.eligible ? "Authored" : capabilities.modes.trap.eligible ? "Authored (Surface only)" : "Authored (unsupported)")}`,
  ];
}

/**
 * The list row's structural-color lines — one per field this map
 * actually AUTHORS (`Transform.colorIndex` / `Transform.colorSpeed`), none for
 * the overwhelmingly common map that authors neither.
 *
 * Presence alone is the test, where the weight line above also excludes the
 * default value: an absent color field's default is not a constant but is
 * DERIVED (`chaos-game-prepare.ts`'s `derivedColorIndex` spreads the map by its
 * position in the system), so there is no fixed value to compare against —
 * and an authored index that happens to equal today's derived slot is still
 * authored, pinning that slot against a later add/remove that would move it.
 */
export function colorSummary(t: Transform): string[] {
  const lines: string[] = [];
  if (t.colorIndex !== undefined) {
    lines.push(`Color: ${t.colorIndex.toFixed(2)}`);
  }
  if (t.colorSpeed !== undefined) {
    lines.push(`Color speed: ${t.colorSpeed.toFixed(2)}`);
  }
  // Opacity's absent default IS a constant (1), and the document never
  // stores it, so presence is the test here too.
  if (t.opacity !== undefined) {
    lines.push(`Opacity: ${t.opacity.toFixed(2)}`);
  }
  return lines;
}
/**
 * Live handles into the "Color" group's two rows, plus the optional opacity row.
 */
interface ColorControls {
  /** The palette-slot row — `Transform.colorIndex`. */
  index: AxisControl;
  /** The blend-fraction row — `Transform.colorSpeed`. */
  speed: AxisControl;
  /** The plot-opacity row — `Transform.opacity` — or `null` for the final
   * transform, whose flam3 opacity means something else (see
   * `docs/flame-interop.md`) and which this document does not carry. */
  opacity: AxisControl | null;
}

export interface EmitterHandlers {
  /** Set or clear the selected transform's condensation shape. */
  onTransformEmitter: (
    index: number,
    kind: BundledEmitterKind | "custom" | null,
  ) => void;
  /** Commit a valid parameter/part-pose edit to a custom shape emitter. */
  onTransformEmitterShape: (index: number, shape: ShapeSpec) => void;
}

export class AppearanceEditor {
  private readonly emitter: {
    select: HTMLSelectElement;
    editor: HTMLElement;
  } | null;
  private readonly colorControls: ColorControls;
  constructor(
    private readonly rows: AxisRows,
    private readonly draft: TransformDraft,
    private readonly target: number | "final",
    transform: Transform,
    transformCount: number,
    private readonly shapeComposer: ShapeComposerPanel,
    private readonly handlers: () => EmitterHandlers | null,
  ) {
    this.emitter =
      target === "final"
        ? null
        : this.buildEmitterGroup(transform.emitter, target);
    this.colorControls = this.buildColorControls(transformCount);
  }

  /** A map's implicit palette index changes when the map count changes.
   * Keep the displayed defaults out of the authored geometry. */
  private displayColor(transformCount: number) {
    const {
      target,
      draft: { geometry },
    } = this;
    const final = resolveFinalColor(null);
    return {
      index:
        geometry.colorIndex ??
        (target === "final"
          ? final.index
          : derivedColorIndex(target, transformCount)),
      speed:
        geometry.colorSpeed ??
        (target === "final" ? final.speed : DEFAULT_COLOR_SPEED),
      opacity: geometry.opacity ?? 1,
    };
  }

  sync(transform: Transform, transformCount: number): void {
    const { target, emitter } = this;
    if (emitter && target !== "final") {
      const choice = emitterSelectValue(transform.emitter);
      emitter.select.value = choice;
      this.shapeComposer.sync(
        emitter.editor,
        transform.emitter,
        choice,
        "emitter",
        (shape) => this.handlers()?.onTransformEmitterShape(target, shape),
      );
    }

    const values = this.displayColor(transformCount);
    for (const key of ["index", "speed", "opacity"] as const) {
      const row = this.colorControls[key];
      if (!row) continue;
      row.numeric.setValue(values[key]);
      row.readout.textContent = values[key].toFixed(2);
    }
  }

  /** Build the selected map's condensation-shape picker. Choosing a shape
   * turns this map into a fixed-shape emitter; the existing TRS controls pose
   * it and Weight controls its selection probability. */
  private buildEmitterGroup(
    emitter: ShapeSpec | undefined,
    target: number,
  ): { select: HTMLSelectElement; editor: HTMLElement } {
    const group = this.rows.host.group("Shape");

    const hint = this.rows.doc.createElement("p");
    hint.className = "flame-hint";
    hint.id = "transformEmitterShapeCatalogHint";
    hint.textContent =
      "Position, Rotation, and Scale place the emitter; Weight sets how often it appears.";

    const label = this.rows.doc.createElement("label");
    label.className = "select-label";
    label.textContent = "Emitter shape";

    const select = this.rows.doc.createElement("select");
    select.setAttribute("aria-label", "Emitter shape");
    select.setAttribute(
      "aria-describedby",
      "transformTimingHint transformEmitterShapeCatalogHint",
    );
    const choices: readonly (readonly [EmitterSelectValue, string])[] = [
      ["", "None (ordinary transform)"],
      ...BUNDLED_EMITTER_SHAPES.map(
        (entry) => [entry.kind, bundledShapeOptionLabel(entry)] as const,
      ),
      ["custom", "Custom shape…"],
      ["authored", "Authored shape"],
    ];
    for (const [value, text] of choices) {
      const option = this.rows.doc.createElement("option");
      option.value = value;
      option.textContent = text;
      if (value === "authored") option.hidden = true;
      select.appendChild(option);
    }
    select.value = emitterSelectValue(emitter);
    select.addEventListener("change", () => {
      const value = select.value;
      if (!value) {
        this.handlers()?.onTransformEmitter(target, null);
        return;
      }
      if (value === "authored") return;
      if (value === "custom") {
        this.handlers()?.onTransformEmitter(target, "custom");
        return;
      }
      const entry = bundledShapeEntry(value);
      if (entry?.emitter) {
        this.handlers()?.onTransformEmitter(target, entry.kind);
      }
    });

    const editor = this.rows.doc.createElement("div");
    editor.className = "shape-primitive-editor hidden";
    label.appendChild(select);
    group.appendChild(hint);
    this.rows.host.explain(
      group,
      "How emitter shapes work",
      `The transform stamps ${BUNDLED_EMITTER_SHAPES.map((entry) => entry.label).join(", ")}, or a Custom shape, whenever it is picked. Surface Shape trap uses the same library for a different purpose.`,
    );
    group.append(label, editor);
    this.rows.root.appendChild(group);
    this.shapeComposer.sync(
      editor,
      emitter,
      emitterSelectValue(emitter),
      "emitter",
      (shape) => this.handlers()?.onTransformEmitterShape(target, shape),
    );
    return { select, editor };
  }

  /**
   * Build the "Color" group: the two per-map structural-color
   * fields — the palette slot this map pulls the color coordinate toward
   * (`Transform.colorIndex`, flam3's per-xform `color`) and how far each pick
   * moves it (`Transform.colorSpeed`, flam3's `color_speed`). Both the flame
   * and the solid render walk that coordinate when a gradient palette is
   * active (`flame.ts` / `voxel.ts` and their 4D twins); the surface render
   * reads the same `colorIndex` slot too, under its orbit-trap "Palette"
   * color source, but `colorSpeed` never reaches it — the surface descends a
   * map rather than picking one, so it has nothing to walk with. A system
   * authored here colors identically in all three, wherever a gradient
   * palette applies.
   *
   * Both rows show the RESOLVED value, so the user reads what the renderer
   * actually uses rather than a blank: the authored number when there is one,
   * else the fallback the kernels themselves apply — `chaos-game-prepare.ts`'s
   * {@link derivedColorIndex} and {@link DEFAULT_COLOR_SPEED}, called here
   * rather than re-derived, so the editor cannot drift from the CPU oracle,
   * the WGSL kernels, `morph.ts` or `.flame` export. Displaying a value is
   * NOT authoring one: the transform keeps neither key until a slider
   * actually moves (see `publishTransform`), because `types.ts` makes
   * absence load-bearing — it is what keeps existing saved scenes
   * byte-identical and keeps morph/mutate/persist on their documented absent
   * paths.
   *
   * Linear sliders, unlike the log-scaled weight above: both fields are
   * positions in `[0, 1]` — a slot on the gradient and a blend fraction — not
   * magnitudes spanning orders of magnitude. The `0.01` step matches the
   * two-decimal readouts exactly, so the thumb never sits somewhere the
   * number doesn't say.
   *
   * The final transform gets the same pair with its own reading: it is never
   * PICKED, so it never moves the orbit's coordinate, but it recolors each
   * point it plots (flam3's `<finalxform>` `color`/`color_speed`). Its rows
   * resolve through `chaos-game-prepare.ts`'s {@link resolveFinalColor} — absent is
   * speed 0, no recolor — and Surface never reads it (a lens is not a slot).
   *
   * A base map also gets an Opacity row (`Transform.opacity`, flam3's
   * per-xform `opacity`): how strongly the points this map plots are
   * deposited, through flam3's own curve (`chaos-game-prepare.ts`'s
   * resolvePlotWeight). It lives here because it is the same kind of thing
   * — how the map LOOKS, never where its points go — and, unlike
   * Index/Speed, it applies under every Flame or Solid color mode, not just
   * a gradient palette. Points reads it too, drawing that fraction of the
   * map's dots (`cloud-worker-core.ts`'s cullHiddenPoints). Absent displays
   * as 1.00.
   */
  private buildColorControls(transformCount: number): ColorControls {
    const { target } = this;
    const values = this.displayColor(transformCount);
    const group = this.rows.host.group("Color");

    // The two fields do not share one reach, and nothing else on screen would
    // say so. The group is not hidden by render mode: it is document data that
    // also arrives by `.flame` import, so it stays visible and editable
    // wherever the user is, and a short note says what it does here.
    const isFinal = target === "final";
    const hint = this.rows.host.hint("transformColorTimingHint", isFinal);
    group.appendChild(hint);
    if (isFinal) {
      this.rows.host.explain(
        group,
        "How final color works",
        "The final transform recolors each point as it is plotted, without changing the orbit. Speed 0 keeps each point's own color; 1 paints every point at Index. Flame and Solid use it with a gradient palette.",
      );
    } else {
      this.rows.host.explain(
        group,
        "How transform color works",
        "Index sets this map's hue and palette position. Speed controls how far each Flame or Solid pick moves toward it. Opacity dims this map's own points; at 0 it still shapes the fractal but never shows. Surface uses Index and draws Opacity as see-through: 0.5 covers half of what is behind.",
      );
    }

    const index = this.buildColorRow(
      group,
      "Index",
      "Color index",
      isFinal
        ? "Palette slot the final transform pulls plotted colors toward."
        : "Palette slot this map pulls the color toward. Unset ⇒ spread evenly by map order.",
      values.index,
      (value) => this.onColorIndexInput(value),
    );
    const speed = this.buildColorRow(
      group,
      "Speed",
      "Color speed",
      isFinal
        ? "How far plotted colors move toward Index: 0 keeps them (the default), 1 snaps to it."
        : "How far each pick moves the color toward this map's slot: 0 keeps the incoming color, 1 snaps to the slot.",
      values.speed,
      (value) => this.onColorSpeedInput(value),
    );
    const opacityRow = isFinal
      ? null
      : this.buildColorRow(
          group,
          "Opacity",
          "Plot opacity",
          "How strongly this map's own points show; Points draws fewer. 0 hides them; the fractal keeps its shape.",
          values.opacity,
          (value) => this.onOpacityInput(value),
        );

    this.rows.root.appendChild(group);
    return { index, speed, opacity: opacityRow };
  }

  /**
   * One row of the {@link buildColorControls} group — the same shape as the
   * per-axis rows and {@link buildWeightControl} (label, slider, live
   * readout), with two differences the Color rows need: a `title` tooltip
   * (each field's meaning is not guessable from a one-word label), and the
   * `color-row` class that widens the label column, which is sized for
   * single-letter axis names.
   *
   * Slider units ARE model units here (no `toSlider`/`fromSlider` pair like
   * the weight and 4D rows carry) — both fields are already the `[0, 1]`
   * numbers `Transform` stores.
   */
  private buildColorRow(
    group: HTMLElement,
    label: string,
    ariaLabel: string,
    title: string,
    initial: number,
    onInput: (value: number) => void,
  ): AxisControl {
    const row = this.rows.doc.createElement("div");
    row.className = "editor-row color-row";

    const name = this.rows.doc.createElement("span");
    name.className = "axis";
    name.textContent = label;

    const slider = this.rows.doc.createElement("input");
    slider.type = "range";
    slider.min = "0";
    slider.max = "1";
    slider.step = "0.01";
    slider.value = String(initial);
    slider.setAttribute("aria-label", ariaLabel);
    slider.setAttribute("aria-describedby", "transformColorTimingHint");
    slider.title = title;

    const readout = this.rows.doc.createElement("span");
    readout.className = "value";
    readout.textContent = initial.toFixed(2);

    slider.addEventListener("input", () => onInput(Number(slider.value)));

    row.append(name, slider, readout);
    const numeric = this.rows.host.pair({
      slider,
      readout,
      min: 0,
      max: 1,
      step: 0.01,
      value: initial,
      ariaLabel,
      onNumberInput: onInput,
    });
    group.appendChild(row);
    return { slider, readout, numeric };
  }
  /**
   * Author this map's palette slot. Writing the working copy is exactly what
   * MATERIALIZES the optional field: until a slider fires this, the row has
   * only been displaying `chaos-game.ts`'s derived slot and the transform
   * carries no `colorIndex` key at all (see {@link buildColorControls} and
   * `publishTransform`).
   */
  private onColorIndexInput(value: number): void {
    this.draft.geometry.colorIndex = value;
    this.colorControls.index.readout.textContent = value.toFixed(2);
    this.rows.host.input();
  }

  /** Author this map's color speed — {@link onColorIndexInput}'s twin, and
   * likewise the only path that materializes the key. */
  private onColorSpeedInput(value: number): void {
    this.draft.geometry.colorSpeed = value;
    this.colorControls.speed.readout.textContent = value.toFixed(2);
    this.rows.host.input();
  }

  /** Author this map's plot opacity. Like the pair above, moving the row is
   * what materializes the key; returning it to 1 (fully visible) clears the
   * working copy, and `publishTransform` then REMOVES the document's key
   * (see TransformDraft.opacityTouched). */
  private onOpacityInput(value: number): void {
    this.draft.geometry.opacity = value < 1 ? value : undefined;
    this.draft.opacityTouched = true;
    if (this.colorControls.opacity)
      this.colorControls.opacity.readout.textContent = value.toFixed(2);
    this.rows.host.input();
  }
}

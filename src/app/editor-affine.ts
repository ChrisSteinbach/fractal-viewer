/** The same four channels before and after the variation blend. */
import {
  composeAffine,
  decomposeAffine,
  isIdentityAffine,
} from "../fractal/affine";
import type { AffineParts } from "../fractal/affine";

import { type AxisControl, syncLinearEditorValue } from "./editor-range";

import type { Affine } from "../fractal/types";

import { MIN_GUIDE_SCALE, MAX_GUIDE_SCALE } from "./constants";
import {
  type AxisRows,
  EXACT_LINEAR_PRECISION,
  EXACT_DEGREE_PRECISION,
  exactFormatter,
  exactDegrees,
  displayDegrees,
  degToRad,
  type Widen,
} from "./editor-axis";
import type { TransformDraft } from "./editor-draft";
/** Axis labels for the three rows in every editor group. */
const AXES = ["X", "Y", "Z"] as const;
/** Which geometry channel a group of editor sliders edits. */
type Channel = "position" | "rotation" | "scale" | "shear";

/**
 * Per-channel slider config. The model is stored in `Transform` units
 * (radians for rotation), but the sliders and readouts work in friendlier
 * display units (degrees) — `toSlider`/`fromSlider` convert between them and
 * `format` renders the readout.
 */
interface ChannelSpec {
  title: string;
  min: number;
  max: number;
  step: number;
  /** The exact-value box's fractional digits — the domain, not the step. */
  precision: number;
  toSlider: (model: number) => number;
  /**
   * Convert a slider reading back to a model value. `current` is the axis's
   * model value before this drag: the scale channel needs it to re-apply the
   * model's existing sign to the slider's magnitude-only reading (see the
   * Scale entry in {@link CHANNELS}), since otherwise every drag would
   * silently clear a mirror. Every other channel's slider already carries
   * the signed (or angular) model value directly, so their `fromSlider`
   * ignores the second parameter — fewer parameters than the type declares
   * is valid TypeScript.
   */
  fromSlider: (slider: number, current: number) => number;
  format: (model: number) => string;
  /** Row labels; defaults to the X/Y/Z axes when omitted (shear uses XY/XZ/YZ). */
  axisLabels?: readonly [string, string, string];
  /** Set where `min`..`max` is only the slider's convenience span. */
  widen?: Widen;
}
// Scale bounds share the guide-box clamp (MIN/MAX_GUIDE_SCALE) used in
// interactions.ts. The scale sliders are magnitude-only; the sign lives on the
// Mirror toggles. A channel's span is a convenience where `widen` is set: the
// exact box accepts values past it and stretches the slider.
const CHANNELS: Record<Channel, ChannelSpec> = {
  position: {
    title: "Position",
    min: -3,
    max: 3,
    step: 0.01,
    precision: EXACT_LINEAR_PRECISION,
    toSlider: (v) => v,
    fromSlider: (v) => v,
    format: (v) => v.toFixed(2),
    widen: {},
  },
  rotation: {
    title: "Rotation",
    min: -180,
    max: 180,
    step: 1,
    precision: EXACT_DEGREE_PRECISION,
    toSlider: exactDegrees,
    fromSlider: degToRad,
    format: (v) => `${displayDegrees(v)}°`,
  },
  scale: {
    title: "Scale",
    min: MIN_GUIDE_SCALE,
    max: MAX_GUIDE_SCALE,
    step: 0.01,
    precision: EXACT_LINEAR_PRECISION,
    toSlider: (v) => Math.abs(v),
    fromSlider: (v, current) => (current < 0 ? -v : v),
    format: (v) => v.toFixed(2),
    // Down to 0, a flat axis (Julia sheets, fern stems). Not up: the sign
    // lives on Mirror, and the preset sizes sit inside the span.
    widen: { limit: { min: 0, max: MAX_GUIDE_SCALE } },
  },
  shear: {
    title: "Shear",
    min: -2,
    max: 2,
    step: 0.01,
    precision: EXACT_LINEAR_PRECISION,
    toSlider: (v) => v,
    fromSlider: (v) => v,
    format: (v) => v.toFixed(2),
    axisLabels: ["XY", "XZ", "YZ"],
  },
};

const CHANNEL_ORDER: Channel[] = ["position", "rotation", "scale", "shear"];
/** The Post rows' channels for a post (identity channels when absent):
 * `affine.ts`'s {@link decomposeAffine}, the exact inverse of the
 * `composeAffine` the rows recompose through. */
function postPartsOf(post: Affine | undefined): AffineParts {
  return post
    ? decomposeAffine(post)
    : {
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        shear: [0, 0, 0],
      };
}

/** Whether two posts (absent = identity) are the same map, exactly. */
function samePost(a: Affine | undefined, b: Affine | undefined): boolean {
  const x = a && !isIdentityAffine(a) ? a : undefined;
  const y = b && !isIdentityAffine(b) ? b : undefined;
  if (!x || !y) return x === y;
  return x.m.every((v, i) => v === y.m[i]) && x.t.every((v, i) => v === y.t[i]);
}
/**
 * The weight editor is log-scaled, so the slider sits at centre for the default
 * weight of 1 and reaches both rare (~0.05) and dominant (~20) maps without
 * crowding the low end. Stored as a plain multiplier on `Transform`.
 */
const WEIGHT_MIN = 0.05;
const WEIGHT_MAX = 20;
/** Only the floor clamps: weight 0 is a real inactive map the log scale
 * cannot place. Above {@link WEIGHT_MAX} the span WIDENS to the value (an
 * imported or typed flam3 weight of 25), the variation rows' rule. */
function weightToSlider(weight: number): number {
  return Math.log10(Math.max(WEIGHT_MIN, weight));
}
/** The weight row's semantic span: the convenience span widened to `weight`. */
function weightSpan(weight: number): { min: number; max: number } {
  return { min: 0, max: Math.max(WEIGHT_MAX, weight) };
}
function sliderToWeight(slider: number): number {
  return 10 ** slider;
}

type Channels = Pick<AffineParts, Channel>;

class ChannelRows {
  private readonly controls: Record<Channel, AxisControl[]> = {
    position: [],
    rotation: [],
    scale: [],
    shear: [],
  };
  private mirror: HTMLButtonElement[] = [];

  constructor(
    rows: AxisRows,
    private readonly read: () => Channels,
    changed: (channel: Channel) => void,
    post?: { group: HTMLElement; note: HTMLElement },
  ) {
    for (const channel of CHANNEL_ORDER) {
      const spec = CHANNELS[channel];
      const group = post
        ? rows.subgroup(post.group, spec.title)
        : rows.host.group(spec.title);
      const prefix = post ? "Post " : "";
      // Only the pre-affine scale can widen below the guide-box floor.
      const widen = post && channel !== "position" ? undefined : spec.widen;
      (spec.axisLabels ?? AXES).forEach((label, axis) => {
        const control = rows.axis(
          group,
          label,
          `${prefix}${spec.title} ${label}`,
          spec.min,
          spec.max,
          spec.step,
          read()[channel][axis],
          spec.toSlider,
          (slider) => spec.fromSlider(slider, read()[channel][axis]),
          spec.format,
          (model) => {
            read()[channel][axis] = model;
            changed(channel);
            rows.host.input();
          },
          spec.precision,
          widen,
        );
        if (post) {
          for (const input of [control.slider, control.numeric.numberInput]) {
            input.setAttribute(
              "aria-describedby",
              [input.getAttribute("aria-describedby"), post.note.id]
                .filter(Boolean)
                .join(" "),
            );
          }
        }
        this.controls[channel].push(control);
      });
      if (channel === "scale") {
        this.mirror = rows.mirror(
          group,
          AXES.map((label, axis) => ({
            label,
            ariaLabel: `Mirror ${prefix}Scale ${label}`,
            pressed: read().scale[axis] < 0,
            onToggle: () => {
              const scale = read().scale;
              scale[axis] = -scale[axis];
              this.controls.scale[axis].readout.textContent = spec.format(
                scale[axis],
              );
              this.mirror[axis].setAttribute(
                "aria-pressed",
                String(scale[axis] < 0),
              );
              changed(channel);
              rows.host.publishAndCommit();
            },
          })),
        );
      }
      if (!post) rows.root.appendChild(group);
    }
  }

  sync(): void {
    const parts = this.read();
    for (const channel of CHANNEL_ORDER) {
      const spec = CHANNELS[channel];
      this.controls[channel].forEach((control, axis) => {
        const model = parts[channel][axis];
        syncLinearEditorValue(control, spec.toSlider(model), spec);
        control.readout.textContent = spec.format(model);
      });
    }
    this.mirror.forEach((button, axis) =>
      button.setAttribute("aria-pressed", String(parts.scale[axis] < 0)),
    );
  }
}

export class AffineEditor {
  private readonly channels: ChannelRows;
  private readonly weightControl: AxisControl | null;
  constructor(
    private readonly rows: AxisRows,
    private readonly draft: TransformDraft,
    final: boolean,
    refreshScaleW: () => void,
  ) {
    this.channels = new ChannelRows(
      rows,
      () => draft.geometry,
      (channel) => {
        if (channel === "scale") refreshScaleW();
      },
    );
    this.weightControl = final
      ? null
      : this.buildWeightControl(draft.geometry.weight);
  }
  sync(): void {
    this.channels.sync();
    const control = this.weightControl;
    if (!control) return;
    const { weight } = this.draft.geometry;
    const span = weightSpan(weight);
    control.slider.max = String(weightToSlider(span.max));
    control.numeric.setBounds({ ...span, step: 0.01 });
    control.numeric.setValue(weight);
    control.readout.textContent = weight.toFixed(2);
  }
  private onWeightValueInput(weight: number): void {
    this.draft.geometry.weight = weight;
    if (this.weightControl)
      this.weightControl.readout.textContent = weight.toFixed(2);
    this.rows.host.input();
  }
  /** Build the single-value weight control in its own group below the axes. */
  private buildWeightControl(weight: number): AxisControl {
    const group = this.rows.host.group("Weight");

    const row = this.rows.doc.createElement("div");
    row.className = "editor-row";

    const name = this.rows.doc.createElement("span");
    name.className = "axis";
    name.textContent = "×";

    const slider = this.rows.doc.createElement("input");
    slider.type = "range";
    slider.min = String(weightToSlider(WEIGHT_MIN));
    slider.max = String(weightToSlider(weightSpan(weight).max));
    slider.step = "0.01";
    slider.value = String(weightToSlider(weight));
    slider.setAttribute("aria-label", "Weight");

    const readout = this.rows.doc.createElement("span");
    readout.className = "value";
    readout.textContent = weight.toFixed(2);

    slider.addEventListener("input", () =>
      this.onWeightValueInput(sliderToWeight(Number(slider.value))),
    );

    row.append(name, slider, readout);
    const numeric = this.rows.host.pair({
      slider,
      readout,
      // Weight 0 is a meaningful imported/authored inactive transform even
      // though the logarithmic range itself bottoms out at WEIGHT_MIN.
      ...weightSpan(weight),
      step: 0.01,
      precision: EXACT_LINEAR_PRECISION,
      formatValue: exactFormatter(EXACT_LINEAR_PRECISION, 2),
      // WEIGHT_MAX is a convenience span, not the domain: persist.ts
      // accepts up to 10000, and flam3 genomes author weights above 20.
      widenToDraft: true,
      value: weight,
      ariaLabel: "Weight",
      adapter: {
        rangeToNumber: sliderToWeight,
        numberToRange: weightToSlider,
      },
      onNumberInput: (value) => this.onWeightValueInput(value),
    });
    group.appendChild(row);
    this.rows.root.appendChild(group);

    return { slider, readout, numeric };
  }
}

/**
 * Live handles into the "Post" group: the post-affine's
 * Position/Rotation/Scale/Shear rows (the pre-affine's channels, decomposed
 * by `affine.ts`'s `decomposeAffine`), its Scale mirror toggles, the
 * identity reset and the applicability note.
 *
 * Panel IA record (docs/panel-ia.md): Scene / Look. Consumers: every
 * renderer (Points, Flame, Solid, Surface IFS/escape) in 3D and on every 4D
 * route through the w-identity lift; shape-emitter steps skip it.
 * Lifetime: document (`Transform.post`). Edit behavior: live, exactly as
 * the pre-affine rows beside it.
 */

export class PostEditor {
  private postParts: AffineParts;
  private readonly channels: ChannelRows;
  private readonly reset: HTMLButtonElement;
  private readonly note: HTMLElement;
  constructor(
    private readonly rows: AxisRows,
    private readonly draft: TransformDraft,
  ) {
    this.postParts = postPartsOf(draft.geometry.post);
    const group = this.rows.host.group("Post");
    const note = this.rows.doc.createElement("p");
    note.id = "transformPostNote";
    note.className = "flame-hint";
    note.setAttribute("aria-live", "polite");
    group.appendChild(note);

    this.note = note;
    this.channels = new ChannelRows(
      rows,
      () => this.postParts,
      () => this.recomposePost(),
      { group, note },
    );
    const reset = this.rows.doc.createElement("button");
    reset.type = "button";
    reset.className = "btn btn-ghost post-reset";
    reset.textContent = "Reset post";
    reset.setAttribute("aria-label", "Reset post to identity");
    reset.addEventListener("click", () => this.onPostReset());
    group.appendChild(reset);

    this.rows.root.appendChild(group);

    this.reset = reset;
    this.reset.disabled = draft.geometry.post === undefined;
  }
  /** Recompose the working post from `postParts`; an
   * exact identity becomes absence. */
  private recomposePost(): void {
    // `+ 0` folds the -0 a zero angle leaves in rotationMatrixXYZ.
    const composed = composeAffine(this.postParts);
    const post: Affine = {
      m: composed.m.map((v) => v + 0),
      t: [composed.t[0] + 0, composed.t[1] + 0, composed.t[2] + 0],
    };
    this.draft.geometry.post = isIdentityAffine(post) ? undefined : post;
    this.draft.postTouched = true;
    this.reset.disabled = this.draft.geometry.post === undefined;
  }
  /** Return the post to the identity: the key leaves the document. */
  private onPostReset(): void {
    this.postParts = postPartsOf(undefined);
    this.recomposePost();
    this.syncPostControls();
    this.rows.host.publishAndCommit();
  }

  /**
   * Re-derive the Post rows after a sync — but only when the document's
   * post is no longer what the rows compose to. The editor's own edits
   * come back through here as the very matrix the rows composed, and
   * re-decomposing that would re-express a 100° rotation as its 80° Euler
   * twin or move a Mirror X onto Y while the user is mid-drag.
   */
  sync(): void {
    if (!samePost(composeAffine(this.postParts), this.draft.geometry.post)) {
      this.postParts = postPartsOf(this.draft.geometry.post);
    }
    this.syncPostControls();
  }

  private syncPostControls(): void {
    this.channels.sync();
    this.reset.disabled = this.draft.geometry.post === undefined;
  }
  updateNote(count: number): void {
    this.note.textContent = this.draft.postEmitter
      ? "Shape emitters skip the post. Set Shape to None to use it."
      : count === 0
        ? "Without variations, the post just composes into the affine above."
        : "Applied after the variations.";
  }
}

/** Finish and Pattern share a draft and one applicability decision. */
import { type TransformDraft } from "./editor-draft";
import type { AxisRows } from "./editor-axis";

import { type AxisControl } from "./editor-range";

import {
  CLASSIC_SURFACE_FINISH,
  resolveSurfaceFinish,
} from "../fractal/surface-finish";
import {
  resolveSurfacePattern,
  SURFACE_PATTERN_DEFAULT_AXIS,
  SURFACE_PATTERN_DEFAULT_STRENGTH,
  SURFACE_PATTERN_SCALE_MAX,
  SURFACE_PATTERN_SCALE_MIN,
} from "../fractal/surface-pattern";
import { SURFACE_PATTERN_AXES, SURFACE_PATTERN_KINDS } from "../fractal/types";
import type {
  SurfacePattern,
  SurfacePatternAxis,
  SurfacePatternKind,
} from "../fractal/types";
import type { SurfaceFinish } from "../fractal/types";
import { REAL_LIGHT_SMOOTHEST, realLightGloss } from "../fractal/real-light";

import {
  type SurfaceEligibilityResult,
  type SurfaceRouteKind,
} from "./surface-eligibility";
import {
  type FinishKey,
  FINISH_FIELDS,
  FINISH_LABELS,
  FINISH_TITLES,
  FINISH_RANGES,
  formatFinishValue,
  finishFieldIsClassic,
  FINISH_BUNDLES,
  FINISH_CUSTOM_ID,
  finishBundleOf,
  PATTERN_FAMILY_NONE,
  PATTERN_KIND_LABELS,
  PATTERN_AXIS_LABELS,
  PATTERN_STRENGTH_MIN,
  PATTERN_STRENGTH_MAX,
  PATTERN_STRENGTH_STEP,
  PATTERN_STRENGTH_TOLERANCE,
  PATTERN_SCALE_GRID,
  patternScaleToSlider,
  patternScaleFromSlider,
  patternScaleIsDefault,
  MATERIAL_NONE_ID,
  MATERIAL_CUSTOM_ID,
  MATERIAL_PRESETS,
  materialPresetOf,
} from "./editor-material-values";
/** The forward-orbit routes — the escape-time chain in either dimension and
 * the Mandelbulb — which shade the WHOLE object with ONE finish, the first
 * active transform's (`surfaceForwardSlot`, the kernels'
 * `firstChoice` 0). Every other route shades each hit by the slot that
 * produced it, so every transform's finish reaches the frame. */
function routeShadesHeadOnly(kind: SurfaceRouteKind | null): boolean {
  return kind === "escape" || kind === "bulb" || kind === "escape4";
}

const FINISH_APPLICABILITY_NOTE_ID = "finishApplicabilityNote";
const FINISH_REAL_LIGHT_NOTE =
  "Real light shows this finish nearly polished, without sharp mirror images.";
const PATTERN_APPLICABILITY_NOTE_ID = "patternApplicabilityNote";
/**
 * Live handles into the "Finish" group: the material starting-point menu,
 * the bundle select, the six rows, and the stable applicability disclosure.
 */
interface FinishControls {
  /** The `<details>` group itself — the disclosure dims it as a whole. */
  group: HTMLElement;
  /** The material starting-point select: a material preset id,
   * {@link MATERIAL_NONE_ID} for the all-clear state, or
   * {@link MATERIAL_CUSTOM_ID} (a disabled option, so it can be shown but
   * never picked). */
  material: HTMLSelectElement;
  /** The named-bundle select: a bundle id, or {@link FINISH_CUSTOM_ID}
   * (a disabled option, so it can be shown but never picked). */
  bundle: HTMLSelectElement;
  rows: Record<FinishKey, AxisControl>;
  /** Adjacent reason for any Surface refusal affecting this map's finish. */
  note: HTMLElement;
}

/**
 * Live handles into the "Pattern" group: the family and axis selects, the
 * scale/strength rows, and the applicability disclosure — the Finish group's
 * shape one feature over.
 */
interface PatternControls {
  /** The `<details>` group itself — the disclosure dims it as a whole. */
  group: HTMLElement;
  /** The family select: {@link PATTERN_FAMILY_NONE}, or a family id. */
  family: HTMLSelectElement;
  /** The axis select: `x`, `y` or `z`. */
  axis: HTMLSelectElement;
  /** The logarithmic scale row (periods across one normalized
   * object-space unit). */
  scale: AxisControl;
  /** The strength row (patterned-albedo blend, `0..1`). */
  strength: AxisControl;
  /** Adjacent reason for any Surface refusal affecting this map's pattern. */
  note: HTMLElement;
}

export interface MaterialContext {
  eligibility: SurfaceEligibilityResult;
  forwardHead: number;
  sphereInversionPresent: boolean;
  sphairahedronPresent: boolean;
  realLight: boolean;
}

export class MaterialEditor {
  private readonly finishControls: FinishControls;
  private readonly patternControls: PatternControls;
  constructor(
    private readonly rows: AxisRows,
    private readonly draft: TransformDraft,
    private readonly target: number,
    private readonly context: () => MaterialContext,
    private readonly setReasonNote: (note: HTMLElement, text: string) => void,
  ) {
    this.finishControls = this.buildFinishControls(
      draft.geometry.finish,
      draft.geometry.surfacePattern,
    );
    this.patternControls = this.buildPatternControls(
      draft.geometry.surfacePattern,
    );
    this.applyMaterialDisclosure();
  }
  sync(): void {
    this.syncFinishControls();
    this.syncPatternControls();
  }
  /**
   * Build the "Finish" group: a scope hint, the material starting-point
   * select, the named-bundle select, and one row per field of the
   * transform's optional surface finish (`types.ts`'s `SurfaceFinish`) —
   * the fold's authored lengths' construction
   * ({@link appendFoldRadiusRows}) one level up, on the transform rather
   * than a variation, because a finish is a property of the MAP's part of
   * the surface, not of a warp it applies.
   *
   * The same two rules keep "absent means classic BYTE-IDENTICALLY" true
   * through an editing session: a field is written into the document ONLY
   * once its own slider moves (opening the group, picking the transform, or
   * moving a neighbouring slider materializes nothing), and a slider dragged
   * back to its classic value REMOVES the field again — the whole `finish`
   * object with it once the last field goes. The bundle select is UI
   * vocabulary over the same six sliders: picking one sets all six through
   * the very same write rule, so "Classic" clears the finish outright and
   * every other bundle stores only the fields that differ from classic.
   *
   * The MATERIAL select sits above the bundles: a material starting point
   * (Wood/Marble/Strata, see {@link MATERIAL_PRESETS}) sets the six finish
   * sliders AND the pattern group below through the same per-field rule,
   * "None" clears both, and it reads back whichever starting point the
   * current finish+pattern IS — "Custom" (disabled, so it can be shown but
   * never chosen) when they are nobody's, exactly like the bundle select
   * one row down.
   *
   * The rows display the RESOLVED value while a field is absent (the classic
   * number `surface-finish.ts`'s resolver would use), exactly as the Color
   * rows display the derived palette slot — only the working copy is empty.
   */
  private buildFinishControls(
    finish: SurfaceFinish | undefined,
    pattern: SurfacePattern | undefined,
  ): FinishControls {
    const group = this.rows.host.group("Finish");

    // The scope note, in the Color group's hint idiom: every other render
    // mode ignores a finish, while an applicable active Surface re-enters
    // once at the editor's settlement boundary.
    const hint = this.rows.host.hint("transformFinishTimingHint");
    group.appendChild(hint);
    this.rows.host.explain(
      group,
      "How Finish works",
      "Material sets Finish and Pattern together. A bundle sets all six finish controls. Classic clears them. Metal keeps the transform tint, while Chrome stays neutral. Bright surroundings make reflections easier to see.",
    );

    // One stable adjacent applicability disclosure for every refusal class:
    // whole-document Surface refusal, a forward route's non-head map, or an
    // inactive IFS map. Hidden while the group is applicable.
    const note = this.rows.doc.createElement("p");
    note.className = "flame-note-info finish-note hidden";
    note.id = FINISH_APPLICABILITY_NOTE_ID;
    group.appendChild(note);

    // The material select acts like a preset menu over the finish AND the
    // pattern group: a pick sets both, and it REFLECTS them — reading
    // "None" (the all-clear state, pickable to clear both) when nothing is
    // authored, a starting point's name when the current finish+pattern is
    // one, and the disabled "Custom" whenever the two are nobody's preset
    // (see materialPresetOf). The pattern family and the material preset
    // are deliberately DIFFERENT concepts: the preset ties a family to a
    // finish, and the two come apart the moment either side is retuned.
    const material = this.rows.doc.createElement("select");
    material.className = "finish-material";
    material.setAttribute("aria-label", "Material");
    material.setAttribute("aria-describedby", `${hint.id} ${note.id}`);
    material.title =
      "Material starting points that set the finish and the pattern family together — the scene stores the numbers, never the name.";
    const materialNone = this.rows.doc.createElement("option");
    materialNone.value = MATERIAL_NONE_ID;
    materialNone.textContent = "None";
    material.appendChild(materialNone);
    for (const preset of MATERIAL_PRESETS) {
      const option = this.rows.doc.createElement("option");
      option.value = preset.id;
      option.textContent = preset.label;
      material.appendChild(option);
    }
    const materialCustom = this.rows.doc.createElement("option");
    materialCustom.value = MATERIAL_CUSTOM_ID;
    materialCustom.textContent = "Custom";
    materialCustom.disabled = true;
    material.appendChild(materialCustom);
    material.addEventListener("change", () =>
      this.onMaterialChange(material.value),
    );
    group.appendChild(material);

    // The bundle select acts like the Presets menu over these six rows: a
    // pick sets them all. Unlike the variation-add menu it does NOT snap
    // back to a placeholder — it REFLECTS the rows, reading "Custom"
    // (disabled, so it can be shown but never chosen) whenever the six
    // values are nobody's bundle.
    const bundle = this.rows.doc.createElement("select");
    bundle.className = "finish-bundle";
    bundle.setAttribute("aria-label", "Finish bundle");
    bundle.setAttribute("aria-describedby", `${hint.id} ${note.id}`);
    bundle.title =
      "Named starting points for the six controls below — the scene stores the numbers, never the name.";
    for (const entry of FINISH_BUNDLES) {
      const option = this.rows.doc.createElement("option");
      option.value = entry.id;
      option.textContent = entry.label;
      bundle.appendChild(option);
    }
    const custom = this.rows.doc.createElement("option");
    custom.value = FINISH_CUSTOM_ID;
    custom.textContent = "Custom";
    custom.disabled = true;
    bundle.appendChild(custom);
    bundle.addEventListener("change", () =>
      this.onFinishBundleChange(bundle.value),
    );
    group.appendChild(bundle);

    const resolved = resolveSurfaceFinish(finish);
    const rows = {} as Record<FinishKey, AxisControl>;
    for (const key of FINISH_FIELDS) {
      const range = FINISH_RANGES[key];
      const row = this.rows.doc.createElement("div");
      row.className = "editor-row finish-row";

      const name = this.rows.doc.createElement("span");
      name.className = "axis";
      name.textContent = FINISH_LABELS[key];

      const slider = this.rows.doc.createElement("input");
      slider.type = "range";
      slider.min = String(range.min);
      slider.max = String(range.max);
      slider.step = String(range.step);
      slider.value = String(resolved[key]);
      slider.setAttribute(
        "aria-label",
        `Finish ${FINISH_LABELS[key].toLowerCase()}`,
      );
      slider.setAttribute("aria-describedby", `${hint.id} ${note.id}`);
      slider.title = FINISH_TITLES[key];

      const readout = this.rows.doc.createElement("span");
      readout.className = "value";
      readout.textContent = formatFinishValue(key, resolved[key]);

      slider.addEventListener("input", () =>
        this.onFinishInput(key, Number(slider.value)),
      );

      row.append(name, slider, readout);
      const numeric = this.rows.host.pair({
        slider,
        readout,
        min: range.min,
        max: range.max,
        step: range.step,
        value: resolved[key],
        ariaLabel: `Finish ${FINISH_LABELS[key].toLowerCase()}`,
        onNumberInput: (value) => this.onFinishInput(key, value),
      });
      group.appendChild(row);
      rows[key] = { slider, readout, numeric };
    }

    this.syncFinishBundleSelect(bundle, finish);
    material.value =
      materialPresetOf(finish, pattern)?.id ?? MATERIAL_CUSTOM_ID;

    this.rows.root.appendChild(group);
    return { group, material, bundle, rows, note };
  }

  /** Point the bundle select at whichever bundle the working copy IS, or at
   * the disabled Custom entry for an unnamed combination. */
  private syncFinishBundleSelect(
    bundle: HTMLSelectElement,
    finish: SurfaceFinish | undefined,
  ): void {
    bundle.value = finishBundleOf(finish)?.id ?? FINISH_CUSTOM_ID;
  }

  /** Point the material select at whichever starting point the current
   * finish+pattern working copies ARE — "None" for the all-clear state,
   * a preset's id, or the disabled "Custom" when the pair is nobody's. */
  private syncMaterialSelect(): void {
    this.finishControls.material.value =
      materialPresetOf(
        this.draft.geometry.finish,
        this.draft.geometry.surfacePattern,
      )?.id ?? MATERIAL_CUSTOM_ID;
  }

  /** Re-sync the Finish group's rows and selects to the working copy — the
   * finish counterpart to the Color rows' re-sync in {@link syncEditor}. */
  private syncFinishControls(): void {
    const { rows, bundle } = this.finishControls;
    const resolved = resolveSurfaceFinish(this.draft.geometry.finish);
    for (const key of FINISH_FIELDS) {
      rows[key].numeric.setValue(resolved[key]);
      rows[key].readout.textContent = formatFinishValue(key, resolved[key]);
    }
    this.syncFinishBundleSelect(bundle, this.draft.geometry.finish);
    this.syncMaterialSelect();
    this.applyMaterialDisclosure();
  }

  /**
   * Apply material CONSUMER eligibility without changing authored state.
   * Three refusal classes, in precedence order: a document Surface cannot
   * render at all; a non-head map on a forward route that shades/patterns the
   * whole object from one head material; and a Weight-0 map an IFS descent
   * never visits. Each keeps its values visible, disables every input, and
   * exposes the exact reason through the stable adjacent note referenced by
   * aria-describedby. Pattern's axis/scale/strength remain additionally
   * disabled while its family is None when no refusal applies.
   */
  applyMaterialDisclosure(): void {
    const {
      eligibility,
      forwardHead,
      sphereInversionPresent,
      sphairahedronPresent,
      realLight,
    } = this.context();
    const fullyIneligible = eligibility.status === "ineligible";
    const headOnly =
      routeShadesHeadOnly(eligibility.kind) && this.target !== forwardHead;
    const inactiveIfs =
      (eligibility.kind === "ifs" || eligibility.kind === "ifs4") &&
      this.draft.geometry.weight <= 0;
    // A sphere-inversion block replaces the transform system as the
    // subject: every transform's material is kept but not read (the
    // ownership split, surface-eligibility.ts). The sphairahedron block is
    // the third subject — same ownership split, its own reason wording.
    const dormantUnderBlock =
      sphereInversionPresent ||
      sphairahedronPresent ||
      eligibility.kind === "sphereInversion" ||
      eligibility.kind === "sphereInversion4" ||
      eligibility.kind === "sphairahedron" ||
      eligibility.kind === "sphairahedron4";
    const refused =
      fullyIneligible || headOnly || inactiveIfs || dormantUnderBlock;
    const reason = (feature: "finish" | "pattern"): string => {
      if (
        sphairahedronPresent ||
        eligibility.kind === "sphairahedron" ||
        eligibility.kind === "sphairahedron4"
      ) {
        return `Sphairahedron replaces the transforms; this ${feature} stays authored, unread. Turn it off to edit.`;
      }
      if (dormantUnderBlock) {
        return `Sphere inversion replaces the transforms; this ${feature} stays authored, unread. Turn it off to edit.`;
      }
      if (fullyIneligible) {
        const detail = eligibility.note ?? "not marchable";
        const sentence = /[.!?]$/.test(detail) ? detail : `${detail}.`;
        return `Surface render unavailable: ${sentence} The ${feature} stays authored.`;
      }
      if (headOnly) {
        return `Escape-time and Mandelbulb surfaces use the first active transform’s ${feature}. This one needs an IFS surface.`;
      }
      if (inactiveIfs) {
        return `IFS surfaces do not read a transform while its Weight is 0. This ${feature} stays authored and applies when the map is active.`;
      }
      return "";
    };
    {
      const { group, material, bundle, rows, note } = this.finishControls;
      material.disabled = refused;
      bundle.disabled = refused;
      for (const key of FINISH_FIELDS) rows[key].numeric.setDisabled(refused);
      const { shininess, metalness } = resolveSurfaceFinish(
        this.draft.geometry.finish,
      );
      const dulled =
        !refused &&
        realLight &&
        realLightGloss(shininess, metalness) === REAL_LIGHT_SMOOTHEST;
      this.setReasonNote(
        note,
        dulled ? FINISH_REAL_LIGHT_NOTE : reason("finish"),
      );
      note.classList.toggle("hidden", !refused && !dulled);
      group.classList.toggle("material-inert", refused);
    }
    {
      const { group, family, axis, scale, strength, note } =
        this.patternControls;
      const hasFamily = family.value !== PATTERN_FAMILY_NONE;
      family.disabled = refused;
      axis.disabled = refused || !hasFamily;
      scale.numeric.setDisabled(refused || !hasFamily);
      strength.numeric.setDisabled(refused || !hasFamily);
      this.setReasonNote(note, reason("pattern"));
      note.classList.toggle("hidden", !refused);
      group.classList.toggle("material-inert", refused);
    }
  }

  /**
   * The ONE write into the finish working copy — {@link appendFoldRadiusRows}'
   * `write` one level up: a value on the field's classic number (within half
   * a slider step, see {@link finishFieldIsClassic}) DELETES the field, and
   * deleting the last field drops the whole object, so a finish explored and
   * returned from leaves the transform exactly as it found it. Any other
   * value materializes the field (and the object, if this is its first).
   * Marks the group touched either way — see TransformDraft.finishTouched for
   * why a removal has to be emitted rather than merely omitted.
   */
  private writeFinishField(key: FinishKey, value: number): void {
    this.draft.finishTouched = true;
    if (finishFieldIsClassic(key, value)) {
      const finish = this.draft.geometry.finish;
      if (!finish) return;
      delete finish[key];
      if (Object.keys(finish).length === 0)
        this.draft.geometry.finish = undefined;
    } else {
      (this.draft.geometry.finish ??= {})[key] = value;
    }
  }

  /** One finish slider moved: write exactly its field, refresh its readout
   * and the bundle and material selects (the six — and the pattern beside
   * them — may now be, or no longer be, a bundle or a starting point),
   * and emit. */
  private onFinishInput(key: FinishKey, value: number): void {
    this.writeFinishField(key, value);
    this.finishControls.rows[key].readout.textContent = formatFinishValue(
      key,
      value,
    );
    this.syncFinishBundleSelect(
      this.finishControls.bundle,
      this.draft.geometry.finish,
    );
    this.syncMaterialSelect();
    this.applyMaterialDisclosure();
    this.rows.host.input();
  }

  /** A bundle was picked: set all six sliders through the per-field write
   * rule (so Classic removes everything and no bundle stores a classic-valued
   * field), refresh the rows, and emit once. The disabled Custom option can
   * never arrive here; an unknown id is ignored rather than guessed at. */
  private onFinishBundleChange(id: string): void {
    const entry = FINISH_BUNDLES.find((bundle) => bundle.id === id);
    if (!entry) return;
    for (const key of FINISH_FIELDS) {
      this.writeFinishField(key, entry.finish[key]);
    }
    this.syncFinishControls();
    this.rows.host.publishAndCommit();
  }

  /** A material starting point was picked: set the finish fields and the
   * pattern through the SAME per-field/object write rules the sliders use
   * (so a wood starting point stores only `{kind: "wood", axis: "y"}`
   * plus the satin finish's non-classic fields — the family defaults and
   * the classic values stay ABSENT), refresh both groups, and emit once.
   * "None" clears both through the same rules (every finish field back at
   * classic removes the finish, the family back at none removes the
   * pattern). The disabled Custom option can never arrive here; an unknown
   * id is ignored rather than guessed at. */
  private onMaterialChange(id: string): void {
    if (id === MATERIAL_NONE_ID) {
      for (const key of FINISH_FIELDS) {
        this.writeFinishField(key, CLASSIC_SURFACE_FINISH[key]);
      }
      this.writePatternFamily(PATTERN_FAMILY_NONE);
    } else {
      const preset = MATERIAL_PRESETS.find((entry) => entry.id === id);
      if (!preset) return;
      for (const key of FINISH_FIELDS) {
        this.writeFinishField(key, preset.finish[key]);
      }
      this.writePatternFamily(preset.pattern.kind);
      this.writePatternAxis(preset.pattern.axis);
      this.writePatternScale(preset.pattern.scale);
      this.writePatternStrength(preset.pattern.strength);
    }
    this.syncFinishControls();
    this.syncPatternControls();
    this.rows.host.publishAndCommit();
  }

  /**
   * The ONE write into the pattern working copy's FAMILY — the finish's
   * {@link writeFinishField} one feature over, at the object level.
   * Picking a family materializes the object (the document model requires
   * `kind` and `axis` whenever `surfacePattern` exists, so a fresh pick
   * starts at the default axis with both numerics absent — their family
   * defaults resolve). Returning the family to NONE deletes the whole
   * object, so a pattern explored and returned from leaves the transform
   * exactly as it found it. Marks the group touched either way — see
   * TransformDraft.patternTouched for why a removal has to be emitted rather
   * than merely omitted.
   */
  private writePatternFamily(
    kind: SurfacePatternKind | typeof PATTERN_FAMILY_NONE,
  ): void {
    this.draft.patternTouched = true;
    if (kind === PATTERN_FAMILY_NONE) {
      this.draft.geometry.surfacePattern = undefined;
      return;
    }
    const pattern =
      this.draft.geometry.surfacePattern ??
      (this.draft.geometry.surfacePattern = {
        kind,
        axis: SURFACE_PATTERN_DEFAULT_AXIS,
      });
    pattern.kind = kind;
  }

  /** Write the pattern's axis — a REQUIRED leaf of the document model, so
   * it is written whenever it changes (there is no "back to the default
   * removes it" for the object's spine; absence belongs to the whole
   * pattern). Only reachable while a family is active. */
  private writePatternAxis(axis: SurfacePatternAxis): void {
    const pattern = this.draft.geometry.surfacePattern;
    if (!pattern) return;
    this.draft.patternTouched = true;
    pattern.axis = axis;
  }

  /** Write the pattern's scale — the finish rule's per-field discipline:
   * a value on the CURRENT family's default scale (within half a slider
   * step) DELETES the field, so the slider rides the resolver's family
   * defaults exactly. Only reachable while a family is active. */
  private writePatternScale(scale: number): void {
    const pattern = this.draft.geometry.surfacePattern;
    if (!pattern) return;
    this.draft.patternTouched = true;
    if (patternScaleIsDefault(scale, pattern.kind)) {
      delete pattern.scale;
    } else {
      pattern.scale = scale;
    }
  }

  /** Write the pattern's strength — {@link writePatternScale}'s twin: a
   * value on the default strength 1 (within half a slider step) DELETES
   * the field. Only reachable while a family is active. */
  private writePatternStrength(strength: number): void {
    const pattern = this.draft.geometry.surfacePattern;
    if (!pattern) return;
    this.draft.patternTouched = true;
    if (
      Math.abs(strength - SURFACE_PATTERN_DEFAULT_STRENGTH) <=
      PATTERN_STRENGTH_TOLERANCE
    ) {
      delete pattern.strength;
    } else {
      pattern.strength = strength;
    }
  }

  /** The family select changed: write exactly the family (a pick
   * materializes `{kind, axis}`; none removes the whole pattern), refresh
   * the group and the material select (the pick may now be, or no longer
   * be, a starting point's pattern side), and emit. An unknown id is
   * ignored rather than guessed at. */
  private onPatternFamilyInput(value: string): void {
    if (value === PATTERN_FAMILY_NONE) {
      this.writePatternFamily(PATTERN_FAMILY_NONE);
    } else if (SURFACE_PATTERN_KINDS.includes(value as SurfacePatternKind)) {
      this.writePatternFamily(value as SurfacePatternKind);
    } else {
      return;
    }
    this.syncPatternControls();
    this.syncMaterialSelect();
    this.rows.host.publishAndCommit();
  }

  /** The axis select changed: write exactly the axis, refresh the material
   * select, and emit. */
  private onPatternAxisInput(value: string): void {
    if (!SURFACE_PATTERN_AXES.includes(value as SurfacePatternAxis)) return;
    this.writePatternAxis(value as SurfacePatternAxis);
    this.syncMaterialSelect();
    this.rows.host.publishAndCommit();
  }

  /** The scale slider moved (already mapped through the grid): write
   * exactly the scale — removing it when it lands back on the family
   * default — refresh the readout and the material select, and emit. */
  private onPatternScaleInput(scale: number): void {
    this.writePatternScale(scale);
    this.patternControls.scale.readout.textContent = scale.toFixed(2);
    this.syncMaterialSelect();
    this.rows.host.input();
  }

  /** The strength slider moved — {@link onPatternScaleInput}'s twin. */
  private onPatternStrengthInput(strength: number): void {
    this.writePatternStrength(strength);
    this.patternControls.strength.readout.textContent = strength.toFixed(2);
    this.syncMaterialSelect();
    this.rows.host.input();
  }

  /**
   * Build the "Pattern" group: a scope hint, the family and axis selects,
   * and the scale/strength rows — the Finish group's structure one feature
   * over (the sibling `surfacePattern` block of `types.ts`'s
   * `SurfaceFinish`, see surface-pattern.ts). The family select is the
   * block's spine: picking one materializes the pattern object, and
   * returning it to none removes the pattern outright (see
   * {@link writePatternFamily}); the axis select and both sliders disable
   * until a family is active (there is no pattern to orient or scale yet),
   * and the scale slider is the LOGARITHMIC one the resolver's domain
   * needs — its position grid (see {@link PATTERN_SCALE_GRID}) is exactly
   * representable for every family default.
   *
   * The rows display the RESOLVED value while a leaf is absent (the family
   * default `surface-pattern.ts`'s resolver would use) — the Finish rows'
   * classic-number idiom — and the family/axis selects display the
   * resolved kind/axis the same way; only the working copy is empty.
   */
  private buildPatternControls(
    pattern: SurfacePattern | undefined,
  ): PatternControls {
    const group = this.rows.host.group("Pattern");

    // The scope note, in the Finish hint's idiom: every other render mode
    // ignores a pattern, and a control that moves nothing on screen would
    // otherwise teach that the group is broken. An applicable active Surface
    // re-enters once at the editor's settlement boundary.
    const hint = this.rows.host.hint("transformPatternTimingHint");
    group.appendChild(hint);
    this.rows.host.explain(
      group,
      "How Pattern works",
      "A family chooses the surface pattern; None clears it. Finish → Material can set a Pattern and Finish together.",
    );

    // Stable adjacent applicability disclosure; see the Finish twin above.
    const note = this.rows.doc.createElement("p");
    note.className = "flame-note-info pattern-note hidden";
    note.id = PATTERN_APPLICABILITY_NOTE_ID;
    group.appendChild(note);

    // The family select is the block's spine: it reflects the resolved
    // kind, and picking one is what materializes the pattern (see
    // writePatternFamily). Unlike the Finish group's selects it has a
    // pickable "None" — the family's absent state, the exact analogue of
    // the bundle select's "Classic".
    const family = this.rows.doc.createElement("select");
    family.className = "pattern-family";
    family.setAttribute("aria-label", "Pattern family");
    family.setAttribute("aria-describedby", `${hint.id} ${note.id}`);
    family.title =
      "Which pattern covers this map's part of the surface: wood, marble or strata. None removes the pattern.";
    const familyNone = this.rows.doc.createElement("option");
    familyNone.value = PATTERN_FAMILY_NONE;
    familyNone.textContent = "None";
    family.appendChild(familyNone);
    for (const kind of SURFACE_PATTERN_KINDS) {
      const option = this.rows.doc.createElement("option");
      option.value = kind;
      option.textContent = PATTERN_KIND_LABELS[kind];
      family.appendChild(option);
    }
    family.addEventListener("change", () =>
      this.onPatternFamilyInput(family.value),
    );
    group.appendChild(family);

    // The axis select — a required leaf of the document model (see
    // writePatternAxis), disabled until a family is active.
    const axis = this.rows.doc.createElement("select");
    axis.className = "pattern-axis";
    axis.setAttribute("aria-label", "Pattern axis");
    axis.setAttribute("aria-describedby", `${hint.id} ${note.id}`);
    axis.title =
      "Which object-space axis the pattern's structure runs along. Y is the default.";
    for (const value of SURFACE_PATTERN_AXES) {
      const option = this.rows.doc.createElement("option");
      option.value = value;
      option.textContent = PATTERN_AXIS_LABELS[value];
      axis.appendChild(option);
    }
    axis.addEventListener("change", () => this.onPatternAxisInput(axis.value));
    group.appendChild(axis);

    const resolved = resolveSurfacePattern(pattern);
    // Seed the two selects from the resolved document (the sliders below
    // are already seeded from the same `resolved`) — the Finish group's
    // syncFinishBundleSelect at build, so the family-none enablement and
    // the disclosure read the right state before the first sync.
    family.value = resolved.kind;
    axis.value = resolved.axis;

    // The scale row: periods across one normalized object-space unit, on
    // the logarithmic position grid (see PATTERN_SCALE_GRID). The slider
    // carries a POSITION while the readout carries the MODEL value, the
    // 4D rows' toSlider/fromSlider shape — so an authored value that is
    // not a grid point (a morph's, say) still reads honestly, and snaps
    // to the grid the moment the user drags.
    const scaleRow = this.rows.doc.createElement("div");
    scaleRow.className = "editor-row pattern-row";
    const scaleName = this.rows.doc.createElement("span");
    scaleName.className = "axis";
    scaleName.textContent = "Scale";
    const scaleSlider = this.rows.doc.createElement("input");
    scaleSlider.type = "range";
    scaleSlider.min = "0";
    scaleSlider.max = String(PATTERN_SCALE_GRID.length - 1);
    scaleSlider.step = "1";
    scaleSlider.value = String(patternScaleToSlider(resolved.scale));
    scaleSlider.setAttribute("aria-label", "Pattern scale");
    scaleSlider.setAttribute("aria-describedby", `${hint.id} ${note.id}`);
    scaleSlider.title =
      "Periods across one normalized object-space unit, on a logarithmic slider. Wood 3, Marble 1.35, Strata 2.6 by default.";
    const scaleReadout = this.rows.doc.createElement("span");
    scaleReadout.className = "value";
    scaleReadout.textContent = resolved.scale.toFixed(2);
    scaleSlider.addEventListener("input", () =>
      this.onPatternScaleInput(
        patternScaleFromSlider(Number(scaleSlider.value)),
      ),
    );
    scaleRow.append(scaleName, scaleSlider, scaleReadout);
    const scaleNumeric = this.rows.host.pair({
      slider: scaleSlider,
      readout: scaleReadout,
      min: SURFACE_PATTERN_SCALE_MIN,
      max: SURFACE_PATTERN_SCALE_MAX,
      step: 0.01,
      value: resolved.scale,
      ariaLabel: "Pattern scale",
      adapter: {
        rangeToNumber: patternScaleFromSlider,
        numberToRange: patternScaleToSlider,
      },
      onNumberInput: (value) => this.onPatternScaleInput(value),
    });
    group.appendChild(scaleRow);
    const scale: AxisControl = {
      slider: scaleSlider,
      readout: scaleReadout,
      numeric: scaleNumeric,
    };

    // The strength row: the patterned-albedo blend, `0..1` at the wire's
    // own 0.01 UI step (see PATTERN_STRENGTH_STEP), default 1.
    const strengthRow = this.rows.doc.createElement("div");
    strengthRow.className = "editor-row pattern-row";
    const strengthName = this.rows.doc.createElement("span");
    strengthName.className = "axis";
    strengthName.textContent = "Strength";
    const strengthSlider = this.rows.doc.createElement("input");
    strengthSlider.type = "range";
    strengthSlider.min = String(PATTERN_STRENGTH_MIN);
    strengthSlider.max = String(PATTERN_STRENGTH_MAX);
    strengthSlider.step = String(PATTERN_STRENGTH_STEP);
    strengthSlider.value = String(resolved.strength);
    strengthSlider.setAttribute("aria-label", "Pattern strength");
    strengthSlider.setAttribute("aria-describedby", `${hint.id} ${note.id}`);
    strengthSlider.title =
      "How much the pattern replaces the surface's own albedo: 0 leaves it unchanged, 1 is the full pattern. Default 1.";
    const strengthReadout = this.rows.doc.createElement("span");
    strengthReadout.className = "value";
    strengthReadout.textContent = resolved.strength.toFixed(2);
    strengthSlider.addEventListener("input", () =>
      this.onPatternStrengthInput(Number(strengthSlider.value)),
    );
    strengthRow.append(strengthName, strengthSlider, strengthReadout);
    const strengthNumeric = this.rows.host.pair({
      slider: strengthSlider,
      readout: strengthReadout,
      min: PATTERN_STRENGTH_MIN,
      max: PATTERN_STRENGTH_MAX,
      step: PATTERN_STRENGTH_STEP,
      value: resolved.strength,
      ariaLabel: "Pattern strength",
      onNumberInput: (value) => this.onPatternStrengthInput(value),
    });
    group.appendChild(strengthRow);
    const strength: AxisControl = {
      slider: strengthSlider,
      readout: strengthReadout,
      numeric: strengthNumeric,
    };

    this.rows.root.appendChild(group);
    return { group, family, axis, scale, strength, note };
  }

  /** Re-sync the Pattern group's selects and rows to the working copy —
   * the Finish group's {@link syncFinishControls} one feature over, and
   * the row-refresh half of {@link applyMaterialDisclosure}'s enablement
   * (which this calls). */
  private syncPatternControls(): void {
    const { family, axis, scale, strength } = this.patternControls;
    const resolved = resolveSurfacePattern(this.draft.geometry.surfacePattern);
    family.value = resolved.kind;
    axis.value = resolved.axis;
    scale.numeric.setValue(resolved.scale);
    scale.readout.textContent = resolved.scale.toFixed(2);
    strength.numeric.setValue(resolved.strength);
    strength.readout.textContent = resolved.strength.toFixed(2);
    this.applyMaterialDisclosure();
  }
}

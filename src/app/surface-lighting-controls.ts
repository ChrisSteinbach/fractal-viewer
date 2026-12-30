/** Scene / Look authoring for real light and the displayed-space lighting rig.
 * Document lifetime; Surface consumes them in 3D/4D (all session kinds).
 * Points edits update placement guides live and apply on next Surface entry;
 * Surface edits restart convergence, except the camera exposure, which
 * recolors the finished picture; Flame/Solid/Glass refuse edits. The one light
 * above a scene is {@link sceneLightRows}, which Glass reads too. See
 * docs/panel-ia.md. Guides are session-only View / Device aids, shown while
 * this editor is open in Points, independently of transform guide visibility.
 * Convenience ranges expand around imported values; only an explicit edit
 * changes the document. Every range uses the panel's exact-number companion. */
import { hexToRgb, rgbToHex } from "../fractal/palette";
import {
  REAL_LIGHT_LAMP_STOPS,
  type SurfaceRealLight,
} from "../fractal/real-light";
import { resolveGlass } from "../fractal/glass-settings";
import {
  cloneSurfaceLighting,
  DEFAULT_SURFACE_LIGHTING,
  surfaceLightingEqual,
  type SurfaceLighting,
} from "../fractal/surface-lighting";
import type { Vec3 } from "../fractal/vec";
import {
  resolvePanelApplicability,
  type PanelContext,
} from "./panel-applicability";
import { enhanceRangeWithNumber } from "./range-number-control";
import { sceneFloor } from "./state-floor";
import type { AppState } from "./state-model";

type Phase = "input" | "commit";
/** Lowest, highest, step. */
type Bounds = [number, number, number];
type RigEdit = (rig: SurfaceLighting, value: number) => void;

const colorToHex = (rgb: Vec3): string =>
  rgbToHex(
    rgb.map((v) => Math.pow(Math.max(0, Math.min(1, v)), 1 / 2.2)) as Vec3,
  );
const colorFromHex = (hex: string): Vec3 => {
  const rgb = hexToRgb(hex) ?? [1, 1, 1];
  return [Math.pow(rgb[0], 2.2), Math.pow(rgb[1], 2.2), Math.pow(rgb[2], 2.2)];
};

function directionAngles(normal: Vec3): [number, number] {
  const length = Math.hypot(...normal);
  return length > 1e-10
    ? [
        (180 * Math.atan2(normal[0], normal[2])) / Math.PI,
        (180 * Math.asin(Math.max(-1, Math.min(1, normal[1] / length)))) /
          Math.PI,
      ]
    : [0, -90];
}

function aimedNormal(azimuth: number, elevation: number): Vec3 {
  const a = (azimuth * Math.PI) / 180;
  const e = (elevation * Math.PI) / 180;
  return [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)];
}

/** Why real light cannot draw the scene here. */
export type RealLightRefusal = "webgpu" | "glass" | "failed";
const REAL_LIGHT_REASONS: Record<RealLightRefusal, string> = {
  webgpu: "Real light needs WebGPU, which this browser does not provide.",
  glass: "This scene's glass keeps its own light.",
  failed: "Real light could not run here, so the ordinary light stays.",
};
const MATERIAL_HINT =
  "These material defaults affect Classic finishes. Authored per-transform finishes keep their own appearance.";
const REAL_MATERIAL_HINT =
  "Real light uses bounced light and each transform's finish instead.";

/** Where the camera exposure starts when it is first switched on. The curve
 * deepens shadows, so at 0 stops a dim room gets darker instead: Menger
 * cathedral goes from 20% near black to 31%. One stop makes that 15%. */
const FIRST_STOPS = 1;

/** Every camera exposure slider's range. */
const STOPS: Bounds = [-3, 5, 0.1];
const MIST: Bounds = [0, 1, 0.01];

/** What the rows of the scene's one light do here: a line beside them, and
 * which of them rest. */
export interface SceneLightRows {
  text: string;
  rest: { turn: boolean; ambient: boolean; environment: boolean };
}
const ALL_REST = { turn: true, ambient: true, environment: true };
const NONE_REST = { turn: false, ambient: false, environment: false };

/** Null where the rows do not show. `real` is whether real light draws the
 * scene in Surface. */
export function sceneLightRows(
  state: AppState,
  context: PanelContext,
  real: boolean,
): SceneLightRows | null {
  const applies = resolvePanelApplicability("sceneLight", context);
  if (applies.kind === "hidden") return null;
  if (applies.kind === "disabled") {
    return { text: applies.reason, rest: ALL_REST };
  }
  const { renderMode, glass } = context;
  if (glass) {
    // Glass has no shade of its own. The light falls on the floor, and on what
    // Sealed encloses.
    const sealed =
      glass.subject !== "exact" && resolveGlass(state.glass).look === "sealed";
    if (!sealed && !sceneFloor(state, "surface").enabled) {
      return {
        text:
          glass.subject === "exact"
            ? "Nothing here catches the light. Turn on the floor."
            : "Nothing here catches the light. Turn on the floor or choose Sealed.",
        rest: ALL_REST,
      };
    }
    return { text: "Changes apply immediately.", rest: NONE_REST };
  }
  const placed = state.surface.lighting !== undefined;
  // Placed lights override this one, so Points drops its rows then.
  if (placed && renderMode === "points") return null;
  return {
    text: placed
      ? "Authored lights override; changes restart Surface."
      : real
        ? "Light Angle and Height turn the sun. Real light's own sky replaces Ambient and Environment."
        : renderMode === "points"
          ? "Surface uses this light until you place your own."
          : "Changes apply immediately.",
    rest: { turn: false, ambient: real, environment: placed || real },
  };
}

export class SurfaceLightingControls {
  private readonly doc: Document;
  private draft = cloneSurfaceLighting(DEFAULT_SURFACE_LIGHTING);
  /** The exposure last set here. Switching it off removes the field from the
   * document, and switching it back on returns to this. */
  private stops = FIRST_STOPS;
  private enabled = false;
  private active = false;
  /** What the document asks for; {@link real} is whether it gets it. */
  private realLight: SurfaceRealLight | undefined;
  private refusal: RealLightRefusal | null = null;
  private readonly enable: HTMLInputElement;
  private readonly body: HTMLElement;
  private readonly syncers: (() => void)[] = [];

  constructor(
    private readonly host: HTMLElement,
    private readonly note: HTMLElement,
    private readonly onEdit: (
      value: SurfaceLighting | undefined,
      phase: Phase,
    ) => void,
    private readonly onRealLight: (
      value: SurfaceRealLight | undefined,
      phase: Phase,
    ) => void,
  ) {
    this.doc = host.ownerDocument;
    this.addRealLight();
    this.enable = this.checkbox(host, "surfaceRigEnabled", "Authored lights");
    this.enable.addEventListener("change", () => {
      if (!this.active) return;
      this.enabled = this.enable.checked;
      this.emit("commit");
      this.refresh();
    });
    this.body = this.doc.createElement("div");
    host.appendChild(this.body);

    const lightCountLabel = this.doc.createElement("label");
    lightCountLabel.className = "select-label";
    lightCountLabel.textContent = "Light sources";
    const lightCount = this.doc.createElement("select");
    lightCount.id = "surfaceRigLightCount";
    for (const [value, label] of [
      [0, "Ambient only"],
      [1, "Key"],
      [2, "Key and rim"],
    ] as const) {
      const option = this.doc.createElement("option");
      option.value = String(value);
      option.textContent = label;
      lightCount.appendChild(option);
    }
    lightCountLabel.appendChild(lightCount);
    this.body.appendChild(lightCountLabel);
    lightCount.addEventListener("change", () => {
      if (!this.canEdit()) return;
      const count = Number(lightCount.value);
      const defaults = cloneSurfaceLighting(DEFAULT_SURFACE_LIGHTING);
      this.draft.lights = Array.from(
        { length: count },
        (_, i) => this.draft.lights[i] ?? defaults.lights[i],
      );
      this.emit("commit");
      this.refresh();
    });
    this.syncers.push(() => {
      lightCount.value = String(this.draft.lights.length);
      lightCount.disabled = !this.canEdit();
    });

    const exposed = this.checkbox(
      this.body,
      "surfaceRigExposureEnabled",
      "Camera exposure",
    );
    const exposure = this.doc.createElement("div");
    this.body.appendChild(exposure);
    exposed.addEventListener("change", () => {
      if (!this.canEdit()) return;
      if (exposed.checked) this.draft.exposure = this.stops;
      else delete this.draft.exposure;
      this.emit("commit");
      this.refresh();
    });
    this.numeric(
      exposure,
      "surfaceRigExposure",
      "Exposure (stops)",
      STOPS,
      () =>
        this.draft.exposure ?? (this.real ? REAL_LIGHT_LAMP_STOPS : this.stops),
      (rig, value) => {
        rig.exposure = value;
        this.stops = value;
      },
    );
    this.hint(
      exposure,
      "Brightens dark rooms while bright spots fade softly instead of burning out.",
    );
    this.syncers.push(() => {
      exposed.checked = this.draft.exposure !== undefined;
      exposed.disabled = !this.canEdit();
      // Real light has no other last step to offer.
      exposed.parentElement?.classList.toggle("hidden", this.real);
      exposure.classList.toggle("hidden", !this.real && !exposed.checked);
    });

    for (const [index, name] of ["Key", "Rim"].entries()) {
      const detail = this.detail(this.body, `${name} light`);
      detail.open = index === 0;
      const read = () =>
        this.draft.lights[index] ?? DEFAULT_SURFACE_LIGHTING.lights[index];
      this.syncers.push(() => {
        detail.classList.toggle("hidden", index >= this.draft.lights.length);
      });
      for (const [axis, label] of ["X", "Y", "Z"].entries()) {
        this.numeric(
          detail,
          `surfaceRig${name}Position${label}`,
          `${name} position ${label}`,
          [-10, 10, 0.01],
          () => read().position[axis],
          (rig, value) => {
            rig.lights[index].position[axis] = value;
          },
        );
      }
      for (const [axis, label] of ["Azimuth", "Elevation"].entries()) {
        this.numeric(
          detail,
          `surfaceRig${name}${label}`,
          `${name} aim ${label.toLowerCase()} (°)`,
          axis === 0 ? [-180, 180, 1] : [-90, 90, 1],
          // Angles are a derived editor coordinate, not authored normal
          // components. Millidegrees stay useful and legible on a phone;
          // synchronizing this view never rewrites the stored normal.
          () => Number(directionAngles(read().normal)[axis].toFixed(3)),
          (rig, value) => {
            const angles = directionAngles(rig.lights[index].normal);
            angles[axis] = value;
            rig.lights[index].normal = aimedNormal(angles[0], angles[1]);
          },
          undefined,
          3,
        );
      }
      this.color(
        detail,
        `surfaceRig${name}Color`,
        `${name} color`,
        () => read().color,
        (rig, value) => {
          rig.lights[index].color = value;
        },
      );
      this.numeric(
        detail,
        `surfaceRig${name}Radius`,
        `${name} disk radius`,
        [0.001, 2, 0.001],
        () => read().radius,
        (rig, value) => {
          rig.lights[index].radius = value;
        },
      );
      this.numeric(
        detail,
        `surfaceRig${name}Intensity`,
        `${name} flux`,
        [0, 1000, 0.1],
        () => read().intensity,
        (rig, value) => {
          rig.lights[index].intensity = value;
        },
      );
      this.hint(
        detail,
        "Aim points out of the emitting face. A larger disk softens shadows while keeping total flux fixed. Positions and radii use scene world units.",
      );
    }

    const material = this.detail(this.body, "Ambient fill and material");
    const classic = (): boolean => this.canEdit() && !this.real;
    for (const [axis, label] of ["Red", "Green", "Blue"].entries()) {
      this.numeric(
        material,
        `surfaceRigAmbient${label}`,
        `Ambient ${label.toLowerCase()}`,
        [0, 1, 0.005],
        () => this.draft.ambient[axis],
        (rig, value) => {
          rig.ambient[axis] = value;
        },
        classic,
      );
    }
    this.numeric(
      material,
      "surfaceRigSpecular",
      "Classic specular",
      [0, 1, 0.01],
      () => this.draft.specular,
      (rig, value) => {
        rig.specular = value;
      },
      classic,
    );
    this.numeric(
      material,
      "surfaceRigRoughness",
      "Classic roughness",
      [0.03, 1, 0.01],
      () => this.draft.roughness,
      (rig, value) => {
        rig.roughness = value;
      },
      classic,
    );
    const materialHint = this.hint(material, MATERIAL_HINT);
    this.syncers.push(() => {
      materialHint.textContent = this.real ? REAL_MATERIAL_HINT : MATERIAL_HINT;
    });

    this.refresh();
  }

  /** Whether real light draws this scene in Surface. */
  get real(): boolean {
    return this.realLight !== undefined && this.refusal === null;
  }

  /** Shown at the next {@link sync}. */
  setRealLightRefusal(refusal: RealLightRefusal | null): void {
    this.refusal = refusal;
  }

  private addRealLight(): void {
    const enable = this.checkbox(this.host, "surfaceRealLight", "Real light");
    const reason = this.hint(this.host, "");
    reason.id = "surfaceRealLightReason";
    enable.setAttribute(
      "aria-describedby",
      `${reason.id} surfaceRealLightHint`,
    );
    const hint = this.hint(
      this.host,
      "Sunlight, sky and bounced light, as in a photograph, also while the view moves.",
    );
    hint.id = "surfaceRealLightHint";
    enable.addEventListener("change", () => {
      if (!this.active || this.refusal !== null) return;
      // Off drops the block, and with it all that is set in it.
      this.realLight = enable.checked ? {} : undefined;
      this.onRealLight(this.realLight, "commit");
      this.refresh();
    });
    const canEdit = (): boolean => this.active && this.real;
    const exposure = this.doc.createElement("div");
    this.host.appendChild(exposure);
    this.range(
      exposure,
      "surfaceRealLightExposure",
      "Exposure (stops)",
      STOPS,
      () => this.realLight?.exposure ?? 0,
      (value, phase) => {
        this.editRealLight({ exposure: value }, phase);
      },
      canEdit,
    );
    const mist = this.doc.createElement("div");
    this.host.appendChild(mist);
    this.range(
      mist,
      "surfaceRealLightMist",
      "Mist",
      MIST,
      () => this.realLight?.mist ?? 0,
      (value, phase) => {
        this.editRealLight({ mist: value }, phase);
      },
      canEdit,
    );
    this.hint(
      mist,
      "Halos around lamps, beams through openings, and far parts that fade.",
    );
    this.syncers.push(() => {
      enable.checked = this.realLight !== undefined;
      enable.disabled = !this.active || this.refusal !== null;
      reason.textContent =
        this.refusal === null ? "" : REAL_LIGHT_REASONS[this.refusal];
      reason.classList.toggle("hidden", this.refusal === null);
      // A scene with its own lamps keeps its exposure beside them.
      exposure.classList.toggle("hidden", !this.real || this.enabled);
      mist.classList.toggle("hidden", !this.real);
    });
  }

  /** Real light's other settings stay, the blur of its lens too. An exposure or
   * mist of 0 is as good as absent, and is left out. */
  private editRealLight(edit: SurfaceRealLight, phase: Phase): void {
    const next = { ...this.realLight, ...edit };
    if (!next.exposure) delete next.exposure;
    if (!next.mist) delete next.mist;
    this.realLight = next;
    this.onRealLight({ ...next }, phase);
  }

  sync(state: AppState, context: PanelContext): void {
    const applies = resolvePanelApplicability("placedLight", context);
    this.active = applies.kind === "enabled";
    this.enabled = state.surface.lighting !== undefined;
    this.realLight = state.surface.realLight;
    if (state.surface.lighting) {
      const shown = this.draft;
      this.draft = cloneSurfaceLighting(state.surface.lighting);
      if (this.draft.exposure !== undefined) this.stops = this.draft.exposure;
      // Another scene's lights: its exposure is not this one's.
      else if (!surfaceLightingEqual(shown, this.draft))
        this.stops = FIRST_STOPS;
    }
    this.note.textContent =
      applies.kind === "disabled"
        ? applies.reason
        : state.renderMode === "surface"
          ? "Edits restart Surface convergence. Exposure recolors the finished picture at once."
          : "Edits apply on the next Surface render.";
    this.refresh();
  }

  private canEdit(): boolean {
    return this.active && this.enabled;
  }

  private refresh(): void {
    this.enable.checked = this.enabled;
    this.enable.disabled = !this.active;
    this.body.classList.toggle("hidden", !this.enabled);
    for (const sync of this.syncers) sync();
  }

  private emit(phase: Phase): void {
    this.onEdit(
      this.enabled ? cloneSurfaceLighting(this.draft) : undefined,
      phase,
    );
  }

  private detail(parent: HTMLElement, title: string): HTMLDetailsElement {
    const detail = this.doc.createElement("details");
    detail.className = "editor-group";
    const summary = this.doc.createElement("summary");
    summary.className = "editor-group-title";
    summary.textContent = title;
    detail.appendChild(summary);
    parent.appendChild(detail);
    return detail;
  }

  private hint(parent: HTMLElement, text: string): HTMLElement {
    const hint = this.doc.createElement("p");
    hint.className = "flame-hint";
    hint.textContent = text;
    parent.appendChild(hint);
    return hint;
  }

  private checkbox(
    parent: HTMLElement,
    id: string,
    text: string,
  ): HTMLInputElement {
    const label = this.doc.createElement("label");
    label.className = "checkbox-label";
    const input = this.doc.createElement("input");
    input.type = "checkbox";
    input.id = id;
    input.setAttribute("aria-describedby", this.note.id);
    label.append(input, this.doc.createTextNode(text));
    parent.appendChild(label);
    return input;
  }

  /** One number of the rig. */
  private numeric(
    parent: HTMLElement,
    id: string,
    title: string,
    bounds: Bounds,
    read: () => number,
    edit: RigEdit,
    canEdit = (): boolean => this.canEdit(),
    precision = 12,
  ): void {
    this.range(
      parent,
      id,
      title,
      bounds,
      read,
      (value, phase) => {
        edit(this.draft, value);
        this.emit(phase);
      },
      canEdit,
      precision,
    );
  }

  private range(
    parent: HTMLElement,
    id: string,
    title: string,
    bounds: Bounds,
    read: () => number,
    write: (value: number, phase: Phase) => void,
    canEdit: () => boolean,
    precision = 12,
  ): void {
    const row = this.doc.createElement("div");
    row.className = "select-label";
    const label = this.doc.createElement("label");
    label.htmlFor = id;
    label.textContent = title;
    const range = this.doc.createElement("input");
    range.type = "range";
    range.id = id;
    range.min = String(Math.min(bounds[0], read()));
    range.max = String(Math.max(bounds[1], read()));
    range.step = String(bounds[2]);
    range.value = String(read());
    range.setAttribute("aria-describedby", this.note.id);
    row.append(label, range);
    parent.appendChild(row);
    const update = (value: number, phase: Phase): void => {
      if (canEdit()) write(value, phase);
    };
    const numeric = enhanceRangeWithNumber(range, {
      min: Number(range.min),
      max: Number(range.max),
      step: bounds[2],
      precision,
      ariaLabel: `${title} exact value`,
      formatValue: String,
      onInput: (value) => {
        update(value, "input");
      },
      onCommit: (value) => {
        update(value, "commit");
      },
    });
    range.addEventListener("change", () => {
      update(Number(range.value), "commit");
    });
    this.syncers.push(() => {
      const value = read();
      numeric.setBounds({
        min: Math.min(bounds[0], value),
        max: Math.max(bounds[1], value),
        step: bounds[2],
      });
      numeric.setValue(value);
      numeric.setDisabled(!canEdit());
      // Keep direct authored values exact. Longer imported/typed values
      // receive a full-width field instead of scrolling inside an 88px slot.
      const decimals = (String(value).split(".")[1] ?? "").length;
      const widest = [
        String(value),
        Math.min(bounds[0], value).toFixed(decimals),
        Math.max(bounds[1], value).toFixed(decimals),
      ];
      numeric.pair.classList.toggle(
        "surface-lighting-number-wide",
        widest.some((text) => text.length > 8),
      );
    });
  }

  private color(
    parent: HTMLElement,
    id: string,
    title: string,
    read: () => Vec3,
    edit: (rig: SurfaceLighting, value: Vec3) => void,
  ): void {
    const label = this.doc.createElement("label");
    label.className = "select-label";
    label.textContent = title;
    const color = this.doc.createElement("input");
    color.type = "color";
    color.id = id;
    color.setAttribute("aria-label", title);
    color.setAttribute("aria-describedby", this.note.id);
    label.appendChild(color);
    parent.appendChild(label);
    for (const event of ["input", "change"] as const) {
      color.addEventListener(event, () => {
        if (!this.canEdit()) return;
        edit(this.draft, colorFromHex(color.value));
        this.emit(event === "input" ? "input" : "commit");
      });
    }
    this.syncers.push(() => {
      color.value = colorToHex(read());
      color.disabled = !this.canEdit();
    });
  }
}

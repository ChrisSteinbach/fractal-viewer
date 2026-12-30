/**
 * The one "Replace with preset" menu: its entries, the Real light scenes
 * among them, and the marks for entries that would morph in Surface.
 */
import type { SurfaceLightingStarterId } from "./surface-lighting-starters";
import type { Preset } from "../examples/presets-catalog";
import {
  SURFACE_LIGHTING_STARTER_PREFIX,
  SURFACE_LIGHTING_STARTERS,
  surfaceLightingStarterFromValue,
  surfaceLightingStarterValue,
} from "./surface-lighting-starters";
import { presetMorphMarkLabel } from "./preset-morph-marks";

export interface PresetMenuHandlers {
  onPreset: (preset: Preset) => void;
  /** Replace with a complete saved camera/look composition and enter Surface. */
  onSurfaceLightingStarter?: (id: SurfaceLightingStarterId) => void;
  /** The Systems section opened or closed: its preset morph marks are
   * judged only while it is open (`setPresetMorphMarks`). */
  onPresetSectionToggle?: () => void;
}

export class PresetMenu {
  private readonly presetSelect: HTMLSelectElement;
  private readonly surfaceLightingStarterGroup: HTMLOptGroupElement;
  /** The preset menu's entries and their names, for the morph marks
   * ({@link setPresetMorphMarks}). */
  private readonly presetEntries: { option: HTMLOptionElement; name: string }[];
  private readonly presetSection: HTMLDetailsElement;
  private readonly presetMorphHint: HTMLElement;

  constructor(
    private readonly doc: Document,
    byId: <T extends HTMLElement>(id: string) => T,
    handlers: () => PresetMenuHandlers | null,
  ) {
    this.presetSelect = byId("presetSelect");
    // The Real light group rides the preset menu itself: one
    // "Replace with preset" door rather than a second select beside it. The
    // entries are minted here so SURFACE_LIGHTING_STARTERS stays the single
    // source of their ids and labels (index.html owns the PRESET names the
    // same way, one list each).
    this.surfaceLightingStarterGroup = byId<HTMLOptGroupElement>(
      "surfaceLightingStarterGroup",
    );
    for (const entry of SURFACE_LIGHTING_STARTERS) {
      const option = doc.createElement("option");
      option.value = surfaceLightingStarterValue(entry.id);
      option.textContent = entry.label;
      this.surfaceLightingStarterGroup.appendChild(option);
    }
    // Every entry the menu loads, starters included, with its name as
    // shown (the markup's line breaks collapsed), so a mark comes and goes
    // without touching the name.
    this.presetEntries = Array.from(
      this.presetSelect.querySelectorAll("option"),
    )
      .filter((option) => option.value !== "")
      .map((option) => ({
        option,
        name: (option.textContent ?? "").replace(/\s+/g, " ").trim(),
      }));
    this.presetSection = byId<HTMLDetailsElement>("presetSection");
    this.presetMorphHint = byId("presetMorphHint");
    this.presetSection.addEventListener("toggle", () =>
      handlers()?.onPresetSectionToggle?.(),
    );
  }

  bind(handlers: PresetMenuHandlers): void {
    // The preset menu acts as a one-shot action list: fire the chosen preset,
    // then snap back to the placeholder so it never implies a persistent mode.
    this.presetSelect.addEventListener("change", () => {
      const value = this.presetSelect.value;
      this.presetSelect.value = "";
      if (!value) return;
      // The Real light group shares the door, not the load path: a starter
      // is a whole scene snapshot (camera, backdrop, palette, rig), so it
      // routes to its own handler and never reaches onPreset.
      const starter = surfaceLightingStarterFromValue(value);
      if (starter) {
        handlers.onSurfaceLightingStarter?.(starter);
        return;
      }
      handlers.onPreset(value as Preset);
    });
  }

  /** Copy the menu's systems into a composition picker. */
  // Both composition pickers use independent DOM options and handlers, but
  // share this one clone operation and source vocabulary. The preset menu
  // remains the source of display names; main.ts's resolver reads the same
  // `preset:<key>` values from either picker.
  appendSources(group: HTMLOptGroupElement): void {
    for (const option of Array.from(
      this.presetSelect.querySelectorAll("option"),
    )) {
      if (!option.value) continue;
      // The Real light entries live in that menu but are not systems a
      // composition can take as a source — they are whole scene documents,
      // and the source resolver reads `preset:`/`saved:` keys
      // only, so a cloned `preset:starter:…` would resolve to nothing.
      if (option.value.startsWith(SURFACE_LIGHTING_STARTER_PREFIX)) continue;
      const clone = this.doc.createElement("option");
      clone.value = `preset:${option.value}`;
      clone.textContent = option.textContent;
      group.appendChild(clone);
    }
  }

  /** Whether the Systems section, home of the preset menu, is open. */
  presetSectionOpen(): boolean {
    return this.presetSection.open;
  }

  /** The values of the preset menu's entries, in menu order. */
  presetMenuValues(): string[] {
    return this.presetEntries.map((entry) => entry.option.value);
  }

  /**
   * Mark the preset menu's entries that would morph in Surface from the
   * timeline's last keyframe (`preset-morph-marks.ts`): an entry `marks`
   * maps to true carries the mark after its name, every other entry its
   * name alone. `hint` is the line under the menu, which the menu names as
   * its description; null marks nothing and hides the line.
   */
  setPresetMorphMarks(
    marks: ReadonlyMap<string, boolean> | null,
    hint: string | null,
  ): void {
    for (const { option, name } of this.presetEntries) {
      const label = presetMorphMarkLabel(
        name,
        marks?.get(option.value) === true,
      );
      if (option.textContent !== label) option.textContent = label;
    }
    const text = hint ?? "";
    if (this.presetMorphHint.textContent !== text) {
      this.presetMorphHint.textContent = text;
    }
    this.presetMorphHint.classList.toggle("hidden", hint === null);
  }
}

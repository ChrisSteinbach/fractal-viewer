/**
 * THE PRESET MENU'S MORPH MARKS: which "Replace with preset" entries would
 * morph in Surface from the timeline's last keyframe, a flagged Surface
 * one, if loaded and added as the next flagged keyframe. Picking a partner
 * keyframe is otherwise trial and error: of the preset pairs the
 * surface-morph-path sheet judges, about one in ten morphs in place
 * (`docs/harness-sheets.md`).
 *
 * Each entry is judged by the Timeline's live-line verdict (`main.ts`,
 * `surface-leg-verdict.ts`: the block player's own launch admission) on
 * the document its load would author, {@link presetMenuArrival}: a
 * preset's is `presetLoadState`'s, the load's own reducer; a Lit
 * interiors or Glass transmission starter's is its scene snapshot,
 * applied as a scene load applies one. This module owns that mapping and
 * the marks' words; `main.ts` schedules the judging and `ui.ts` shows it.
 */
import { PRESET_NAMES } from "../fractal/presets";
import type { Preset } from "../fractal/presets";
import { fromSnapshot, toSnapshot } from "./persist";
import type { SceneSnapshot } from "./persist";
import { presetLoadState } from "./preset-load";
import type { AppState } from "./state";
import {
  createSurfaceLightingStarter,
  surfaceLightingStarterFromValue,
} from "./surface-lighting-starters";
import {
  createSurfaceTransmissionStarter,
  surfaceTransmissionStarterFromValue,
} from "./surface-transmission-starters";

const PRESETS: ReadonlySet<string> = new Set<string>(PRESET_NAMES);

/**
 * The document the preset menu entry `value` would author over `state`,
 * without the view (no leg reads it), or null for a value that loads
 * nothing (the placeholder). The menu's own routing: a starter value loads
 * its whole scene; any other value is a preset key.
 */
export function presetMenuArrival(
  value: string,
  state: AppState,
): SceneSnapshot | null {
  const lit = surfaceLightingStarterFromValue(value);
  if (lit !== undefined) {
    return toSnapshot(fromSnapshot(createSurfaceLightingStarter(lit), state));
  }
  const glass = surfaceTransmissionStarterFromValue(value);
  if (glass !== undefined) {
    return toSnapshot(
      fromSnapshot(createSurfaceTransmissionStarter(glass), state),
    );
  }
  if (!PRESETS.has(value)) return null;
  return toSnapshot(presetLoadState(state, value as Preset));
}

/** The word a marked entry carries after its name. */
export const PRESET_MORPH_MARK = "morphs";

/** A menu entry's label: its name, marked when it morphs. */
export function presetMorphMarkLabel(name: string, morphs: boolean): string {
  return morphs ? `${name} · ${PRESET_MORPH_MARK}` : name;
}

/**
 * The hint under the menu while marks apply: the count once every entry is
 * judged (`morphs`), or null while some are still being judged. One hint
 * sentence, within the panel's 16-word budget.
 */
export function presetMorphHintCopy(morphs: number | null): string {
  if (morphs === null) {
    return "Checking which presets morph in Surface from the timeline's last keyframe…";
  }
  if (morphs === 0) {
    return "No preset morphs in Surface from the timeline's last keyframe.";
  }
  return morphs === 1
    ? `Marked “${PRESET_MORPH_MARK}”: 1 preset that morphs in Surface from the timeline's last keyframe.`
    : `Marked “${PRESET_MORPH_MARK}”: ${morphs} presets that morph in Surface from the timeline's last keyframe.`;
}

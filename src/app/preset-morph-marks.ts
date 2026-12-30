/**
 * THE PRESET MENU'S MORPH MARKS: which "Replace with preset" entries would
 * morph in Surface from the timeline's last keyframe, a flagged Surface
 * one, if loaded and added as the next flagged keyframe. Picking a partner
 * keyframe is otherwise trial and error: of the preset pairs the
 * surface-morph-path sheet judges, about one in ten morphs in place
 * (`docs/harness-sheets.md`).
 *
 * Each entry is judged by the Timeline's live-line verdict
 * (`surface-leg-verdict.ts`: the block player's own launch admission) on
 * the document its load would author, {@link presetMenuArrival}: a
 * preset's is `presetLoadState`'s, the load's own reducer; a Lit
 * interiors starter uses its saved scene, applied as a scene load applies
 * one. This module owns that mapping and the marks' words;
 * `leg-forecasts.ts` has them judged and `ui.ts` shows them.
 */
import { PRESET_NAMES } from "../examples/presets-catalog";
import type { Preset } from "../examples/presets-catalog";
import { fromSnapshot, toSnapshot } from "./scene-snapshot";
import type { SceneSnapshot } from "./scene-snapshot";
import { presetLoadState } from "./preset-load";
import type { AppState } from "./state-model";
import {
  createSurfaceLightingStarter,
  surfaceLightingStarterFromValue,
} from "./surface-lighting-starters";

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

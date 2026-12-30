/** The two composition controls share source keys. A schedule strips maps
 * immediately. An isolated block needs the saved snapshot for mesh leases. */
import {
  PRESET_NAMES,
  presetTransforms,
  type Preset,
} from "../fractal/presets-catalog";
import type { Transform } from "../fractal/types";
import { decodeScene } from "./persist";
import type { SceneSnapshot } from "./scene-snapshot";

export interface CompositionSources {
  saved(id: string): SceneSnapshot | null;
  preset(source: string): Transform[] | null;
}

export function compositionSources(
  entries: () => readonly { id: string; encoded: string }[],
): CompositionSources {
  return {
    saved(id) {
      const entry = entries().find((candidate) => candidate.id === id);
      return entry ? decodeScene(entry.encoded) : null;
    },
    preset(source) {
      if (!source.startsWith("preset:")) return null;
      const key = source.slice("preset:".length);
      return (PRESET_NAMES as readonly string[]).includes(key)
        ? presetTransforms(key as Preset)
        : null;
    },
  };
}

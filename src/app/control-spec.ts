import { GLASS_CONTROLS, GLASS_SAMPLES } from "./control-spec-glass";
import { SCENE_FLOOR_CONTROLS } from "./control-spec-floor";
import {
  POINTS_CONTROLS,
  VIEW_CONTROLS,
  EXPORT_SCALE,
} from "./control-spec-view";
import {
  APPEARANCE_CONTROLS,
  BALLOON_CONTROLS,
  FOUR_D_LOOK_CONTROLS,
} from "./control-spec-look";
import { COMPOSITION_CONTROLS, TILING_CLIP } from "./control-spec-composition";
import {
  SPHERE_INVERSION_CONTROLS,
  SPHAIRAHEDRON_CONTROLS,
} from "./control-spec-subjects";
import { TWIST_CONTROLS } from "./control-spec-twist";
import { FLAME_CONTROLS } from "./control-spec-flame";
import {
  SOLID_LIGHT_CONTROLS,
  SOLID_VOLUME_CONTROLS,
} from "./control-spec-solid";
import { SURFACE_ANTIALIAS, SURFACE_CONTROLS } from "./control-spec-surface";
import { SURFACE_SHAPE_CONTROLS } from "./control-spec-trap";
import type { ScalarControlSpec } from "./control-spec-core";

export {
  type ControlSceneEffects,
  type ControlEffects,
  type ControlEffect,
  type NumericControlSpec,
  type SelectControlSpec,
  type RangeControlSpec,
  type ValueControlSpec,
  type ToggleControlSpec,
  type ScalarControlSpec,
  formatIterationCount,
  applyScalarControl,
} from "./control-spec-core";
export {
  surfaceColorSourceUsesOwnPalette,
  surfaceColorLUT,
  surfaceColorLUTFor,
  renderColorInputs,
  type ColorEffects,
  applyRenderColorInputEffects,
  applyPrimaryCustomPaletteEffects,
  applyBalloonPaletteEffects,
} from "./control-spec-color";
export { SCENE_FLOOR_CONTROL_IDS } from "./control-spec-floor";
export { SOLID_ORBIT_COLOR_MODE } from "./control-spec-look";
export { tilingClipSelectValue } from "./control-spec-composition";
export {
  shapeTrapSelectValue,
  condensationBandMode,
  shapeTrapGeometryBandMode,
} from "./control-spec-trap";

/**
 * One binding order for element lookup, listeners and label updates in Ui.
 * Related controls can appear at different points in that order. Glass
 * sampling, for example, sits beside Surface antialiasing.
 *
 * Add a scalar to its family and a row to index.html. Follow docs/panel-ia.md
 * for placement and applicability. main.ts checks the view, checkpoints
 * persisted edits, applies the input and dispatches live or release effects.
 * Dynamic editors and saved camera and slice controls have their own bindings.
 */
export const SCALAR_CONTROLS: readonly ScalarControlSpec[] = [
  ...GLASS_CONTROLS,
  ...POINTS_CONTROLS,
  ...APPEARANCE_CONTROLS,
  ...VIEW_CONTROLS,
  ...BALLOON_CONTROLS,
  EXPORT_SCALE,
  ...COMPOSITION_CONTROLS,
  ...SPHERE_INVERSION_CONTROLS,
  TILING_CLIP,
  ...FOUR_D_LOOK_CONTROLS,
  ...FLAME_CONTROLS,
  ...SOLID_LIGHT_CONTROLS,
  ...SCENE_FLOOR_CONTROLS,
  ...SOLID_VOLUME_CONTROLS,
  SURFACE_ANTIALIAS,
  GLASS_SAMPLES,
  ...SURFACE_CONTROLS,
  ...SURFACE_SHAPE_CONTROLS,
  ...TWIST_CONTROLS,
  ...SPHAIRAHEDRON_CONTROLS,
];

/** Solid volume sampling, color and live lighting. */
import { resolvePalette } from "../fractal/palette";
import type { PaletteSelection } from "../fractal/palette";
import {
  PARAM,
  nearestLogDetentIndex,
  SOLID_ITERATION_DETENTS,
} from "./state-params";
import {
  setSolidAmbient,
  setSolidEnvLight,
  setSolidIterations,
  setSolidLightAzimuth,
  setSolidLightElevation,
  setSolidResolution,
  setSolidThreshold,
} from "./state-renderers";
import { setSolidPaletteId } from "./state-look";
import {
  detentValue,
  type ControlEffect,
  type ScalarControlSpec,
  formatIterationCount,
  numericControl,
} from "./control-spec-core";

/** Surface/lighting sliders — pure GPU uniforms, live at full frame rate. */
const solidParamsEffect: ControlEffect = (state, fx) => {
  fx.scene.setSolidParams(state.solid);
};

export const SOLID_LIGHT_CONTROLS: readonly ScalarControlSpec[] = [
  // ——— Solid render ———
  {
    kind: "range",
    id: "solidThresholdSlider",
    label: {
      id: "solidThresholdLabel",
      text: (s) => s.solid.threshold.toFixed(2),
    },
    numeric: numericControl(
      "Solid surface level",
      PARAM.solidThreshold.min,
      PARAM.solidThreshold.max,
      0.01,
      (s) => s.solid.threshold,
      setSolidThreshold,
    ),
    read: (s) => String(s.solid.threshold),
    apply: (s, raw) => setSolidThreshold(s, Number(raw)),
    effect: solidParamsEffect,
  },
  {
    kind: "range",
    id: "solidLightAzimuthSlider",
    label: {
      id: "solidLightAzimuthLabel",
      text: (s) => `${Math.round(s.solid.lightAzimuth)}°`,
    },
    numeric: numericControl(
      "Solid light angle",
      PARAM.solidLightAzimuth.min,
      PARAM.solidLightAzimuth.max,
      5,
      (s) => s.solid.lightAzimuth,
      setSolidLightAzimuth,
    ),
    read: (s) => String(s.solid.lightAzimuth),
    apply: (s, raw) => setSolidLightAzimuth(s, Number(raw)),
    effect: solidParamsEffect,
  },
  {
    kind: "range",
    id: "solidLightElevationSlider",
    label: {
      id: "solidLightElevationLabel",
      text: (s) => `${Math.round(s.solid.lightElevation)}°`,
    },
    numeric: numericControl(
      "Solid light height",
      PARAM.solidLightElevation.min,
      PARAM.solidLightElevation.max,
      5,
      (s) => s.solid.lightElevation,
      setSolidLightElevation,
    ),
    read: (s) => String(s.solid.lightElevation),
    apply: (s, raw) => setSolidLightElevation(s, Number(raw)),
    effect: solidParamsEffect,
  },
  {
    kind: "range",
    id: "solidAmbientSlider",
    label: {
      id: "solidAmbientLabel",
      text: (s) => `${Math.round(s.solid.ambient * 100)}%`,
    },
    numeric: numericControl(
      "Solid ambient light",
      PARAM.solidAmbient.min,
      PARAM.solidAmbient.max,
      0.05,
      (s) => s.solid.ambient,
      setSolidAmbient,
    ),
    read: (s) => String(s.solid.ambient),
    apply: (s, raw) => setSolidAmbient(s, Number(raw)),
    effect: solidParamsEffect,
  },
  {
    kind: "range",
    id: "solidEnvLightSlider",
    label: {
      id: "solidEnvLightLabel",
      text: (s) => `${Math.round(s.solid.envLight * 100)}%`,
    },
    numeric: numericControl(
      "Solid environment light",
      PARAM.solidEnvLight.min,
      PARAM.solidEnvLight.max,
      0.05,
      (s) => s.solid.envLight,
      setSolidEnvLight,
    ),
    read: (s) => String(s.solid.envLight),
    apply: (s, raw) => setSolidEnvLight(s, Number(raw)),
    effect: solidParamsEffect,
  },
];

export const SOLID_VOLUME_CONTROLS: readonly ScalarControlSpec[] = [
  {
    // Like the flame palette: restarts accumulation in the worker (the
    // colors bake into avgRGB); the worker owns that restart.
    kind: "select",
    id: "solidPalette",
    read: (s) => s.solid.paletteId,
    apply: (s, raw) => setSolidPaletteId(s, raw as PaletteSelection),
    effect: (s, fx) => {
      fx.postVoxel({
        type: "setPalette",
        palette: resolvePalette(s.solid.paletteId, s.customPalette),
      });
      fx.trackAutoBackground();
    },
  },
  {
    kind: "range",
    id: "solidIterationsSlider",
    label: {
      id: "solidIterationsLabel",
      text: (s) => formatIterationCount(s.solid.iterations),
    },
    numeric: numericControl(
      "Solid iterations",
      PARAM.solidIterations.min,
      PARAM.solidIterations.max,
      1,
      (s) => s.solid.iterations,
      setSolidIterations,
      {
        rangeToNumber: (raw) =>
          detentValue(String(raw), SOLID_ITERATION_DETENTS),
        numberToRange: (value) =>
          nearestLogDetentIndex(value, SOLID_ITERATION_DETENTS),
      },
    ),
    read: (s) =>
      String(
        nearestLogDetentIndex(s.solid.iterations, SOLID_ITERATION_DETENTS),
      ),
    apply: (s, raw) =>
      setSolidIterations(s, detentValue(raw, SOLID_ITERATION_DETENTS)),
    effect: (s, fx) =>
      fx.postVoxel({
        type: "setIterationsBudget",
        iterations: s.solid.iterations,
      }),
  },
  {
    // The reducer clamps/snaps to the voxel step; unlike the flame's
    // supersample the worker has no live "change resolution" command (a
    // grid's dimensions are fixed at allocation), so a genuine change while
    // active restarts the whole session — hence the previous-state compare.
    kind: "range",
    id: "solidResolutionSlider",
    label: {
      id: "solidResolutionLabel",
      text: (s) => `${s.solid.resolution}³`,
    },
    numeric: numericControl(
      "Solid resolution",
      PARAM.solidResolution.min,
      PARAM.solidResolution.max,
      PARAM.solidResolution.snap ?? 1,
      (s) => s.solid.resolution,
      setSolidResolution,
      { enforceStep: true },
    ),
    read: (s) => String(s.solid.resolution),
    apply: (s, raw) => setSolidResolution(s, Number(raw)),
    effect: (s, fx, previous) => {
      if (
        s.renderMode === "solid" &&
        s.solid.resolution !== previous.solid.resolution
      ) {
        fx.restartSolidRender();
      }
    },
  },
];

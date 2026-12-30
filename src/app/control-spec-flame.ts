/** Flame accumulation, tone mapping and adaptive display. */
import { resolvePalette } from "../look/palette";
import type { PaletteSelection } from "../look/palette";
import type { FlameWorkerCommand } from "../flame/flame-worker-protocol";
import {
  FLAME_ITERATION_DETENTS,
  PARAM,
  nearestFlameIterationDetentIndex,
} from "./state-params";
import {
  setFlameEstimatorCurve,
  setFlameEstimatorMinimumRadius,
  setFlameEstimatorRadius,
  setFlameExposure,
  setFlameGamma,
  setFlameIterations,
  setFlameSupersample,
  setFlameVibrancy,
  setFlameHighlight,
  setFlameHighlightPower,
} from "./state-renderers";
import { setFlamePaletteId } from "./state-look";
import type { AppState } from "./state-model";
import {
  detentValue,
  type ControlEffect,
  type ScalarControlSpec,
  formatIterationCount,
  numericControl,
} from "./control-spec-core";

/** Live-reactive flame tone-map params (exposure/gamma/vibrancy): tone-map
 * locally over the shared buckets when the session is shared-memory,
 * otherwise forward the command so the worker re-tone-maps. */
function liveTonemapEffect(
  command: (state: AppState) => FlameWorkerCommand,
): ControlEffect {
  return (state, fx) => {
    if (!fx.presentSharedFlameFrame()) fx.postFlame(command(state));
  };
}

/** The worker command carrying the document's highlight power; absent
 * `highlightPower` is the classic clip. */
function highlightPowerCommand(state: AppState): FlameWorkerCommand {
  return {
    type: "setHighlightPower",
    ...(state.flame.highlightPower !== undefined
      ? { highlightPower: state.flame.highlightPower }
      : {}),
  };
}

/** What the (hidden-while-off) power slider shows: the authored power, or
 * the value switching the highlight on would start at. */
function shownHighlightPower(state: AppState): number {
  return state.flame.highlightPower ?? PARAM.flameHighlightPower.default;
}

export const FLAME_CONTROLS: readonly ScalarControlSpec[] = [
  // ——— Flame render ———
  {
    kind: "range",
    id: "flameExposureSlider",
    label: {
      id: "flameExposureLabel",
      text: (s) => `${s.flame.exposure.toFixed(2)}×`,
    },
    numeric: numericControl(
      "Flame exposure",
      PARAM.flameExposure.min,
      PARAM.flameExposure.max,
      0.05,
      (s) => s.flame.exposure,
      setFlameExposure,
    ),
    read: (s) => String(s.flame.exposure),
    apply: (s, raw) => setFlameExposure(s, Number(raw)),
    effect: liveTonemapEffect((s) => ({
      type: "setExposure",
      exposure: s.flame.exposure,
    })),
  },
  {
    // The Quality slider carries a detent INDEX, not the raw count: a
    // persisted/shared scene can hold a non-detent value (e.g. an old
    // scene's 37M), so `read` snaps the thumb to the nearest detent for
    // display while state keeps the exact value until the user actually
    // moves the slider.
    kind: "range",
    id: "flameIterationsSlider",
    label: {
      id: "flameIterationsLabel",
      text: (s) => formatIterationCount(s.flame.iterations),
    },
    numeric: numericControl(
      "Flame iterations",
      PARAM.flameIterations.min,
      PARAM.flameIterations.max,
      1,
      (s) => s.flame.iterations,
      setFlameIterations,
      {
        rangeToNumber: (raw) =>
          detentValue(String(raw), FLAME_ITERATION_DETENTS),
        numberToRange: nearestFlameIterationDetentIndex,
      },
    ),
    read: (s) => String(nearestFlameIterationDetentIndex(s.flame.iterations)),
    apply: (s, raw) =>
      setFlameIterations(s, detentValue(raw, FLAME_ITERATION_DETENTS)),
    effect: (s, fx) =>
      fx.postFlame({
        type: "setIterationsBudget",
        iterations: s.flame.iterations,
      }),
  },
  {
    kind: "range",
    id: "flameGammaSlider",
    label: { id: "flameGammaLabel", text: (s) => s.flame.gamma.toFixed(2) },
    numeric: numericControl(
      "Flame gamma",
      PARAM.flameGamma.min,
      PARAM.flameGamma.max,
      0.1,
      (s) => s.flame.gamma,
      setFlameGamma,
    ),
    read: (s) => String(s.flame.gamma),
    apply: (s, raw) => setFlameGamma(s, Number(raw)),
    effect: liveTonemapEffect((s) => ({
      type: "setGamma",
      gamma: s.flame.gamma,
    })),
  },
  {
    kind: "range",
    id: "flameVibrancySlider",
    label: {
      id: "flameVibrancyLabel",
      text: (s) => `${Math.round(s.flame.vibrancy * 100)}%`,
    },
    numeric: numericControl(
      "Flame vibrancy",
      PARAM.flameVibrancy.min,
      PARAM.flameVibrancy.max,
      0.05,
      (s) => s.flame.vibrancy,
      setFlameVibrancy,
    ),
    read: (s) => String(s.flame.vibrancy),
    apply: (s, raw) => setFlameVibrancy(s, Number(raw)),
    effect: liveTonemapEffect((s) => ({
      type: "setVibrancy",
      vibrancy: s.flame.vibrancy,
    })),
  },
  {
    // flam3's highlight_power, as a switch plus its dependent power slider.
    // Panel-IA record (docs/panel-ia.md): Renderer (Flame tone); consumed by
    // Flame only, 3D and 4D alike (one CPU tone-map); document lifetime
    // (off removes the field, so a classic scene's link is unchanged); live
    // — it re-tone-maps the current accumulation, never restarts it.
    kind: "checkbox",
    id: "flameHighlightCheckbox",
    read: (s) => s.flame.highlightPower !== undefined,
    apply: (s, checked) => setFlameHighlight(s, checked),
    effect: liveTonemapEffect(highlightPowerCommand),
  },
  {
    // Dependent detail of flameHighlightCheckbox: hidden while it is off
    // (ui.ts syncFlameHighlightRow). Reads the default while off so the
    // hidden slider never shows NaN; its reducer refuses to switch it on.
    kind: "range",
    id: "flameHighlightPowerSlider",
    label: {
      id: "flameHighlightPowerLabel",
      text: (s) => shownHighlightPower(s).toFixed(2),
    },
    numeric: numericControl(
      "Flame highlight power",
      PARAM.flameHighlightPower.min,
      PARAM.flameHighlightPower.max,
      0.05,
      shownHighlightPower,
      setFlameHighlightPower,
    ),
    read: (s) => String(shownHighlightPower(s)),
    apply: (s, raw) => setFlameHighlightPower(s, Number(raw)),
    effect: liveTonemapEffect(highlightPowerCommand),
  },
  {
    // The supersample slider restarts accumulation: the reducer clamps/
    // rounds, and the worker compares the settled value against its own
    // effective supersample and restarts for us if it actually changed — no
    // need to restart here directly (and regenerate would be premature: the
    // display size hasn't changed, only the accumulator's).
    kind: "range",
    id: "flameSupersampleSlider",
    label: {
      id: "flameSupersampleLabel",
      text: (s) => `${s.flame.supersample}×`,
    },
    numeric: numericControl(
      "Flame supersample",
      PARAM.flameSupersample.min,
      PARAM.flameSupersample.max,
      1,
      (s) => s.flame.supersample,
      setFlameSupersample,
    ),
    read: (s) => String(s.flame.supersample),
    apply: (s, raw) => setFlameSupersample(s, Number(raw)),
    effect: (s, fx) =>
      fx.postFlame({
        type: "setSupersample",
        supersample: s.flame.supersample,
      }),
  },
  {
    // The palette restarts accumulation in the worker (the accumulated color
    // sums bake in the palette); the worker owns that restart, so this just
    // forwards the new palette.
    kind: "select",
    id: "flamePalette",
    read: (s) => s.flame.paletteId,
    apply: (s, raw) => setFlamePaletteId(s, raw as PaletteSelection),
    effect: (s, fx) => {
      fx.postFlame({
        type: "setPalette",
        palette: resolvePalette(s.flame.paletteId, s.customPalette),
      });
      fx.trackAutoBackground();
    },
  },
  // Adaptive density-estimation blur sliders — live-reactive like
  // gamma/vibrancy: the worker re-runs just the finished-frame adaptive
  // pass, never a re-accumulate.
  {
    kind: "range",
    id: "flameEstimatorRadiusSlider",
    label: {
      id: "flameEstimatorRadiusLabel",
      text: (s) => `${s.flame.estimatorRadius.toFixed(1)}px`,
    },
    numeric: numericControl(
      "Flame blur radius",
      PARAM.estimatorRadius.min,
      PARAM.estimatorRadius.max,
      0.5,
      (s) => s.flame.estimatorRadius,
      setFlameEstimatorRadius,
    ),
    read: (s) => String(s.flame.estimatorRadius),
    apply: (s, raw) => setFlameEstimatorRadius(s, Number(raw)),
    effect: (s, fx) =>
      fx.postFlame({
        type: "setEstimatorRadius",
        estimatorRadius: s.flame.estimatorRadius,
      }),
  },
  {
    kind: "range",
    id: "flameEstimatorMinimumRadiusSlider",
    label: {
      id: "flameEstimatorMinimumRadiusLabel",
      text: (s) => `${s.flame.estimatorMinimumRadius.toFixed(1)}px`,
    },
    numeric: numericControl(
      "Flame sharp radius",
      PARAM.estimatorMinimumRadius.min,
      PARAM.estimatorMinimumRadius.max,
      0.5,
      (s) => s.flame.estimatorMinimumRadius,
      setFlameEstimatorMinimumRadius,
    ),
    read: (s) => String(s.flame.estimatorMinimumRadius),
    apply: (s, raw) => setFlameEstimatorMinimumRadius(s, Number(raw)),
    effect: (s, fx) =>
      fx.postFlame({
        type: "setEstimatorMinimumRadius",
        estimatorMinimumRadius: s.flame.estimatorMinimumRadius,
      }),
  },
  {
    kind: "range",
    id: "flameEstimatorCurveSlider",
    label: {
      id: "flameEstimatorCurveLabel",
      text: (s) => s.flame.estimatorCurve.toFixed(2),
    },
    numeric: numericControl(
      "Flame blur falloff",
      PARAM.estimatorCurve.min,
      PARAM.estimatorCurve.max,
      0.05,
      (s) => s.flame.estimatorCurve,
      setFlameEstimatorCurve,
    ),
    read: (s) => String(s.flame.estimatorCurve),
    apply: (s, raw) => setFlameEstimatorCurve(s, Number(raw)),
    effect: (s, fx) =>
      fx.postFlame({
        type: "setEstimatorCurve",
        estimatorCurve: s.flame.estimatorCurve,
      }),
  },
];

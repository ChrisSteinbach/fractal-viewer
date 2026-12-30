/** Surface quality, camera, light and color. */
import type { PaletteSelection } from "../look/palette";
import { PARAM } from "./state-params";
import {
  setSurfaceAmbient,
  setSurfaceAntialiasSamples,
  setSurfaceColorSource,
  setSurfaceColorSpeed,
  setSurfaceDepthOfField,
  setSurfaceLensBlur,
  setSurfaceEnvLight,
  setSurfaceLightAzimuth,
  setSurfaceLightElevation,
} from "./state-renderers";
import { setSurfacePaletteId } from "./state-look";
import { SURFACE_ANTIALIAS_DETENTS } from "../surface/surface-sampling";
import type { AppState } from "./state-model";
import type { SurfaceColorSource } from "../surface/surface-params";
import {
  detentValue,
  surfaceParamsEffect,
  type RangeControlSpec,
  type ScalarControlSpec,
  numericControl,
} from "./control-spec-core";
import { surfaceColorLUT } from "./control-spec-color";

/** The blur of real light's lens in percent of the picture's height. */
const lensBlurPercent = (state: AppState): number =>
  Number(
    (
      100 * (state.surface.realLight?.blur ?? PARAM.surfaceLensBlur.default)
    ).toFixed(3),
  );

const setLensBlurPercent = (state: AppState, percent: number): AppState =>
  setSurfaceLensBlur(state, Number((percent / 100).toFixed(5)));

// ——— Surface render ———
// Surface appearance controls are live without rebuilding the DE. Lighting
// fields push uniforms, DOF re-presents retained metadata, and the
// antialiasing budget alone restarts the parked-view settle.
export const SURFACE_ANTIALIAS: RangeControlSpec = {
  kind: "range",
  id: "surfaceAntialiasSlider",
  label: {
    id: "surfaceAntialiasLabel",
    text: (s) => `${String(s.surface.antialiasSamples)} samples/pixel`,
  },
  numeric: numericControl(
    "Surface antialiasing samples",
    SURFACE_ANTIALIAS_DETENTS[0],
    SURFACE_ANTIALIAS_DETENTS[SURFACE_ANTIALIAS_DETENTS.length - 1],
    1,
    (s) => s.surface.antialiasSamples,
    setSurfaceAntialiasSamples,
    {
      allowedValues: SURFACE_ANTIALIAS_DETENTS,
      rangeToNumber: (raw) =>
        detentValue(String(raw), SURFACE_ANTIALIAS_DETENTS),
      numberToRange: (value) =>
        SURFACE_ANTIALIAS_DETENTS.indexOf(
          value as (typeof SURFACE_ANTIALIAS_DETENTS)[number],
        ),
    },
  ),
  read: (s) =>
    String(
      SURFACE_ANTIALIAS_DETENTS.indexOf(
        s.surface
          .antialiasSamples as (typeof SURFACE_ANTIALIAS_DETENTS)[number],
      ),
    ),
  apply: (s, raw) =>
    setSurfaceAntialiasSamples(s, detentValue(raw, SURFACE_ANTIALIAS_DETENTS)),
  effect: (s, fx, previous) => {
    // Exact glass is a Surface session too. Nothing restarts without one.
    if (
      (s.renderMode === "surface" || s.renderMode === "glass") &&
      s.surface.antialiasSamples !== previous.surface.antialiasSamples
    ) {
      fx.restartSurfaceRender();
    }
  },
};

export const SURFACE_CONTROLS: readonly ScalarControlSpec[] = [
  {
    // Surface owns its own optical treatment instead of borrowing Points'
    // RenderStyle. Metadata is retained regardless of this choice, so in
    // ordinary light the checkbox only re-presents the current frame. In real
    // light the scene traces it again, through the lens.
    kind: "checkbox",
    id: "surfaceDepthOfFieldCheckbox",
    read: (s) => s.surface.depthOfField,
    apply: (s, checked) => setSurfaceDepthOfField(s, checked),
    effect: (s, fx) =>
      fx.scene.surface.setSurfaceDepthOfField(s.surface.depthOfField),
  },
  {
    // The lens of real light, shown only there: ordinary light has one
    // strength of blur. In percent of the picture's height.
    kind: "range",
    id: "surfaceLensBlurSlider",
    label: {
      id: "surfaceLensBlurLabel",
      text: (s) => `${lensBlurPercent(s)}%`,
    },
    numeric: numericControl(
      "Lens blur",
      PARAM.surfaceLensBlur.min * 100,
      PARAM.surfaceLensBlur.max * 100,
      0.1,
      lensBlurPercent,
      setLensBlurPercent,
      { precision: 2 },
    ),
    read: (s) => String(lensBlurPercent(s)),
    apply: (s, raw) => setLensBlurPercent(s, Number(raw)),
    effect: surfaceParamsEffect,
  },
  {
    kind: "range",
    id: "surfaceLightAzimuthSlider",
    label: {
      id: "surfaceLightAzimuthLabel",
      text: (s) => `${Math.round(s.surface.lightAzimuth)}°`,
    },
    numeric: numericControl(
      "Surface light angle",
      PARAM.surfaceLightAzimuth.min,
      PARAM.surfaceLightAzimuth.max,
      5,
      (s) => s.surface.lightAzimuth,
      setSurfaceLightAzimuth,
    ),
    read: (s) => String(s.surface.lightAzimuth),
    apply: (s, raw) => setSurfaceLightAzimuth(s, Number(raw)),
    effect: surfaceParamsEffect,
  },
  {
    kind: "range",
    id: "surfaceLightElevationSlider",
    label: {
      id: "surfaceLightElevationLabel",
      text: (s) => `${Math.round(s.surface.lightElevation)}°`,
    },
    numeric: numericControl(
      "Surface light height",
      PARAM.surfaceLightElevation.min,
      PARAM.surfaceLightElevation.max,
      5,
      (s) => s.surface.lightElevation,
      setSurfaceLightElevation,
    ),
    read: (s) => String(s.surface.lightElevation),
    apply: (s, raw) => setSurfaceLightElevation(s, Number(raw)),
    effect: surfaceParamsEffect,
  },
  {
    kind: "range",
    id: "surfaceAmbientSlider",
    label: {
      id: "surfaceAmbientLabel",
      text: (s) => `${Math.round(s.surface.ambient * 100)}%`,
    },
    numeric: numericControl(
      "Surface ambient light",
      PARAM.surfaceAmbient.min,
      PARAM.surfaceAmbient.max,
      0.05,
      (s) => s.surface.ambient,
      setSurfaceAmbient,
    ),
    read: (s) => String(s.surface.ambient),
    apply: (s, raw) => setSurfaceAmbient(s, Number(raw)),
    effect: surfaceParamsEffect,
  },
  {
    kind: "range",
    id: "surfaceEnvLightSlider",
    label: {
      id: "surfaceEnvLightLabel",
      text: (s) => `${Math.round(s.surface.envLight * 100)}%`,
    },
    numeric: numericControl(
      "Surface environment light",
      PARAM.surfaceEnvLight.min,
      PARAM.surfaceEnvLight.max,
      0.05,
      (s) => s.surface.envLight,
      setSurfaceEnvLight,
    ),
    read: (s) => String(s.surface.envLight),
    apply: (s, raw) => setSurfaceEnvLight(s, Number(raw)),
    effect: surfaceParamsEffect,
  },
  {
    // Color speed: per-level decay of the "palette" source's orbit-trap
    // blend weight — flam3's "color speed" one render over. Only shown
    // while colorSource === "palette" (see ui.ts's surfaceColorSpeedRow
    // gating); inert for every other source, but a plain GPU uniform like
    // its surface siblings, so the effect is the same surfaceParamsEffect
    // push regardless.
    kind: "range",
    id: "surfaceColorSpeedSlider",
    label: {
      id: "surfaceColorSpeedLabel",
      text: (s) => `${Math.round(s.surface.colorSpeed * 100)}%`,
    },
    numeric: numericControl(
      "Surface color speed",
      PARAM.surfaceColorSpeed.min,
      PARAM.surfaceColorSpeed.max,
      0.05,
      (s) => s.surface.colorSpeed,
      setSurfaceColorSpeed,
    ),
    read: (s) => String(s.surface.colorSpeed),
    apply: (s, raw) => setSurfaceColorSpeed(s, Number(raw)),
    effect: surfaceParamsEffect,
  },
  {
    // Re-points the tracer's base-color dispatch. Unlike the flame/solid
    // palette selects, nothing restarts — there is no accumulation to bake
    // the old source into — so the effect just pushes the settled params
    // AND the LUT the new source needs (surfaceColorLUT returns null for
    // "transform", which has none).
    kind: "select",
    id: "surfaceColorSource",
    read: (s) => s.surface.colorSource,
    apply: (s, raw) => setSurfaceColorSource(s, raw as SurfaceColorSource),
    effect: (s, fx) => {
      fx.scene.surface.setSurfaceParams(s.surface);
      const lut = surfaceColorLUT(s);
      if (lut) fx.scene.surface.setSurfaceColorLUT(lut);
    },
  },
  {
    // Same params+LUT effect as surfaceColorSource above — live-reactive,
    // unlike the flame/solid palette selects, which restart their worker's
    // accumulation because the old palette is baked into it.
    kind: "select",
    id: "surfacePalette",
    read: (s) => s.surface.paletteId,
    apply: (s, raw) => setSurfacePaletteId(s, raw as PaletteSelection),
    effect: (s, fx) => {
      fx.scene.surface.setSurfaceParams(s.surface);
      const lut = surfaceColorLUT(s);
      if (lut) fx.scene.surface.setSurfaceColorLUT(lut);
      fx.trackAutoBackground();
    },
  },
];

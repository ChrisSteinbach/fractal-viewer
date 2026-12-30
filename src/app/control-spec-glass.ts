/** Rounded Glass appearance and sampling controls for both dimensions. */
import {
  GLASS_COLOR_SOURCES,
  GLASS_LOOKS,
  GLASS_RANGES,
  GLASS_SAMPLE_CHOICES,
  GLASS_SURROUNDINGS,
  resolveGlass,
} from "../fractal/glass-settings";
import type { PaletteSelection } from "../fractal/palette";
import { PARAM } from "./state-params";
import { setGlass, setSurfaceColorSpeed } from "./state-renderers";
import {
  setColorGamma,
  setRampPaletteId,
  setSurfacePaletteId,
} from "./state-look";
import type { AppState } from "./state-model";
import {
  surfaceParamsEffect,
  sliderToColorGamma,
  colorGammaToSlider,
  detentValue,
  type RangeControlSpec,
  type ScalarControlSpec,
  numericControl,
} from "./control-spec-core";
import {
  surfaceColorLUT,
  applyRenderColorInputEffects,
} from "./control-spec-color";

/** Renderer, 3D and 4D Glass, document lifetime. Coating geometry grows a
 * new skin, and tint and surroundings redraw the current skin live. */
function glassRange(
  key: keyof typeof GLASS_RANGES,
  id: string,
  caption: string,
): RangeControlSpec {
  const [min, max] = GLASS_RANGES[key];
  const read = (state: AppState) => resolveGlass(state.glass)[key];
  const apply = (state: AppState, value: number) =>
    setGlass(state, { ...state.glass, [key]: value });
  return {
    kind: "range",
    id: id + "Slider",
    label: { id: id + "Label", text: (state) => `${String(read(state))}%` },
    numeric: numericControl(caption, min, max, 1, read, apply),
    read: (state) => String(read(state)),
    apply: (state, raw) => apply(state, Number(raw)),
  };
}

const glassSamples = (state: AppState): number =>
  resolveGlass(state.glass).samples;

const setGlassSamples = (state: AppState, samples: number): AppState =>
  setGlass(state, { ...state.glass, samples });

const glassSampleDetent = (samples: number): number =>
  GLASS_SAMPLE_CHOICES.findIndex((choice) => choice === samples);

export const GLASS_CONTROLS: readonly ScalarControlSpec[] = [
  {
    kind: "select",
    id: "glassLook",
    read: (state) => resolveGlass(state.glass).look,
    apply: (state, raw) => {
      const look = GLASS_LOOKS.find((look) => look === raw);
      return look ? setGlass(state, { ...state.glass, look }) : state;
    },
  },
  glassRange("thickness", "glassThickness", "Thickness (%)"),
  glassRange("smoothness", "glassSmoothness", "Smoothness (%)"),
  glassRange("colorStrength", "glassColorStrength", "Color strength (%)"),
  {
    kind: "select",
    id: "glassSurroundings",
    read: (state) => resolveGlass(state.glass).surroundings,
    apply: (state, raw) => {
      const surroundings = GLASS_SURROUNDINGS.find((room) => room === raw);
      return surroundings
        ? setGlass(state, { ...state.glass, surroundings })
        : state;
    },
  },
  {
    // Scene / Look for point-backed Glass, 3D and 4D. The skin regrows with
    // the new labels; formula scenes use Surface's color source instead.
    kind: "select",
    id: "glassColorSource",
    read: (state) => resolveGlass(state.glass).colorSource,
    apply: (state, raw) => {
      const colorSource = GLASS_COLOR_SOURCES.find((source) => source === raw);
      return colorSource
        ? setGlass(state, { ...state.glass, colorSource })
        : state;
    },
  },
  {
    // Glass's presentation of the one authored ramp Points and Solid share.
    kind: "select",
    id: "glassRampPalette",
    read: (s) => s.rampPaletteId,
    apply: (s, raw) => setRampPaletteId(s, raw as PaletteSelection),
    effect: (s, fx) =>
      applyRenderColorInputEffects(s, fx, {
        points: "both",
        surfaceRamp: true,
        trackAutoBackground: true,
      }),
  },
  {
    // Glass's presentation of Surface's palette, which the orbit sources
    // sample in both renderers. The effect is surfacePalette's own.
    kind: "select",
    id: "glassOrbitPalette",
    read: (s) => s.surface.paletteId,
    apply: (s, raw) => setSurfacePaletteId(s, raw as PaletteSelection),
    effect: (s, fx) => {
      fx.scene.surface.setSurfaceParams(s.surface);
      const lut = surfaceColorLUT(s);
      if (lut) fx.scene.surface.setSurfaceColorLUT(lut);
      fx.trackAutoBackground();
    },
  },
  {
    // Glass's presentation of Surface's Color speed: the orbit trap's
    // per-step decay in both renderers.
    kind: "range",
    id: "glassColorSpeedSlider",
    label: {
      id: "glassColorSpeedLabel",
      text: (s) => `${Math.round(s.surface.colorSpeed * 100)}%`,
    },
    numeric: numericControl(
      "Glass color speed",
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
    kind: "range",
    id: "glassColorGammaSlider",
    label: {
      id: "glassColorGammaLabel",
      text: (s) => s.colorGamma.toFixed(2),
    },
    numeric: numericControl(
      "Glass color contrast",
      PARAM.colorGamma.min,
      PARAM.colorGamma.max,
      0.01,
      (s) => s.colorGamma,
      setColorGamma,
      {
        rangeToNumber: sliderToColorGamma,
        numberToRange: colorGammaToSlider,
      },
    ),
    read: (s) => String(colorGammaToSlider(s.colorGamma)),
    apply: (s, raw) => setColorGamma(s, sliderToColorGamma(Number(raw))),
    effect: (s, fx) =>
      applyRenderColorInputEffects(s, fx, {
        points: "both",
        surfaceRamp: true,
      }),
  },
];

export const GLASS_SAMPLES: RangeControlSpec = {
  // Sample count for the rounded skin, 3D and 4D. Its picture goes on from the
  // samples it has, or starts anew with fewer.
  kind: "range",
  id: "glassSamplesSlider",
  label: {
    id: "glassSamplesLabel",
    text: (s) => `${String(glassSamples(s))} samples/pixel`,
  },
  numeric: numericControl(
    "Glass samples",
    GLASS_SAMPLE_CHOICES[0],
    GLASS_SAMPLE_CHOICES[GLASS_SAMPLE_CHOICES.length - 1],
    1,
    glassSamples,
    setGlassSamples,
    {
      allowedValues: GLASS_SAMPLE_CHOICES,
      rangeToNumber: (raw) => detentValue(String(raw), GLASS_SAMPLE_CHOICES),
      numberToRange: glassSampleDetent,
    },
  ),
  read: (s) => String(glassSampleDetent(glassSamples(s))),
  apply: (s, raw) => setGlassSamples(s, detentValue(raw, GLASS_SAMPLE_CHOICES)),
};

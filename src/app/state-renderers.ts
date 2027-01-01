/** Points sampling, Flame, Solid, Surface and Glass renderer settings. */
import { DEFAULT_FLAME_HIGHLIGHT_POWER } from "../flame/flame-params";
import type { AppState } from "./state-model";
import type {
  SurfaceParams,
  SurfaceColorSource,
} from "../surface/surface-params";
import { clampToSpec, PARAM } from "./state-params";
import { type GlassSettings, compactGlass } from "../look/glass-settings";
import { cloneFloorPentagridBlock } from "../look/pentagrid-floor";
import {
  cloneSurfaceLighting,
  type SurfaceLighting,
} from "../look/surface-lighting";
import type { SurfaceRealLight } from "../surface/real-light";
import { nearestSurfaceAntialiasSamples } from "../surface/surface-sampling";
import type { Vec3 } from "../shape/vec";

export function setNumPoints(state: AppState, numPoints: number): AppState {
  return { ...state, numPoints: clampToSpec(PARAM.numPoints, numPoints) };
}

export function setPointSize(state: AppState, pointSize: number): AppState {
  return { ...state, pointSize: clampToSpec(PARAM.pointSize, pointSize) };
}

/** Set the flame render's brightness multiplier, clamped to a sane range. */
export function setFlameExposure(state: AppState, exposure: number): AppState {
  return {
    ...state,
    flame: {
      ...state.flame,
      exposure: clampToSpec(PARAM.flameExposure, exposure),
    },
  };
}

/**
 * Set the flame render's iteration budget, clamped to a sane range. Live-
 * reactive: raising it while a render is in progress lets accumulation
 * continue past what had looked "done" (see `main.ts`'s render loop).
 */
export function setFlameIterations(
  state: AppState,
  iterations: number,
): AppState {
  return {
    ...state,
    flame: {
      ...state.flame,
      iterations: clampToSpec(PARAM.flameIterations, iterations),
    },
  };
}

/** Set the flame render's gamma curve, clamped to a sane range. Live-reactive
 * (re-tonemaps the existing accumulation, never re-accumulates). */
export function setFlameGamma(state: AppState, gamma: number): AppState {
  return {
    ...state,
    flame: {
      ...state.flame,
      gamma: clampToSpec(PARAM.flameGamma, gamma),
    },
  };
}

/** Set the flame render's vibrancy blend, clamped to [0, 1]. Live-reactive,
 * like {@link setFlameGamma}. */
export function setFlameVibrancy(state: AppState, vibrancy: number): AppState {
  return {
    ...state,
    flame: {
      ...state.flame,
      vibrancy: clampToSpec(PARAM.flameVibrancy, vibrancy),
    },
  };
}

/**
 * Switch flam3's hue-keeping highlight on or off (`FlameParams.
 * highlightPower`). Off REMOVES the field — absent is the classic
 * per-channel clip (ABSENT MEANS CLASSIC). On keeps an existing power and
 * otherwise starts at `DEFAULT_FLAME_HIGHLIGHT_POWER`. Live-reactive,
 * like {@link setFlameGamma}.
 */
export function setFlameHighlight(state: AppState, on: boolean): AppState {
  const { highlightPower, ...rest } = state.flame;
  if (!on) {
    return highlightPower === undefined ? state : { ...state, flame: rest };
  }
  if (highlightPower !== undefined) return state;
  return {
    ...state,
    flame: { ...rest, highlightPower: DEFAULT_FLAME_HIGHLIGHT_POWER },
  };
}

/**
 * Set the hue-keeping highlight's power, clamped to the slider's span. Only
 * meaningful while the highlight is on: with it off this is a no-op, so a
 * stray edit can never switch it on behind the checkbox's back.
 */
export function setFlameHighlightPower(
  state: AppState,
  power: number,
): AppState {
  if (state.flame.highlightPower === undefined) return state;
  return {
    ...state,
    flame: {
      ...state.flame,
      highlightPower: clampToSpec(PARAM.flameHighlightPower, power),
    },
  };
}

/**
 * Set the flame render's supersample factor, rounded to the nearest integer
 * and clamped to a sane range. Unlike gamma/vibrancy/exposure this is NOT
 * live-reactive: it changes the accumulated histogram's dimensions, so
 * `main.ts` restarts accumulation from scratch when this actually changes.
 */
export function setFlameSupersample(
  state: AppState,
  supersample: number,
): AppState {
  return {
    ...state,
    flame: {
      ...state.flame,
      supersample: clampToSpec(PARAM.flameSupersample, supersample),
    },
  };
}

/**
 * Set the flame render's widest adaptive-blur radius, clamped to a sane
 * range. Live-reactive, but only in the sense `main.ts` re-runs the
 * (done-frame-only) adaptive pass against the existing accumulation when the
 * render has already finished — like gamma/vibrancy it never re-accumulates.
 */
export function setFlameEstimatorRadius(
  state: AppState,
  estimatorRadius: number,
): AppState {
  return {
    ...state,
    flame: {
      ...state.flame,
      estimatorRadius: clampToSpec(PARAM.estimatorRadius, estimatorRadius),
    },
  };
}

/** Set the flame render's narrowest adaptive-blur radius, clamped to a sane
 * range. Live-reactive like {@link setFlameEstimatorRadius}. */
export function setFlameEstimatorMinimumRadius(
  state: AppState,
  estimatorMinimumRadius: number,
): AppState {
  return {
    ...state,
    flame: {
      ...state.flame,
      estimatorMinimumRadius: clampToSpec(
        PARAM.estimatorMinimumRadius,
        estimatorMinimumRadius,
      ),
    },
  };
}

/** Set the flame render's adaptive-blur falloff curve, clamped to a sane
 * range. Live-reactive like {@link setFlameEstimatorRadius}. */
export function setFlameEstimatorCurve(
  state: AppState,
  estimatorCurve: number,
): AppState {
  return {
    ...state,
    flame: {
      ...state.flame,
      estimatorCurve: clampToSpec(PARAM.estimatorCurve, estimatorCurve),
    },
  };
}

export function setGlass(state: AppState, settings: GlassSettings): AppState {
  const next = { ...state };
  const glass = compactGlass(settings);
  if (glass) next.glass = glass;
  else delete next.glass;
  return next;
}

/**
 * Set the solid render's grid resolution, snapped to the voxel step and
 * clamped to a sane range. Like {@link setFlameSupersample} this is NOT
 * live-reactive: it changes the grid's dimensions, so `main.ts` restarts
 * accumulation when it actually changes.
 */
export function setSolidResolution(
  state: AppState,
  resolution: number,
): AppState {
  return {
    ...state,
    solid: {
      ...state.solid,
      resolution: clampToSpec(PARAM.solidResolution, resolution),
    },
  };
}

/**
 * Set the solid render's iteration budget, clamped to a sane range. Live-
 * reactive exactly like {@link setFlameIterations}: raising it mid-render
 * lets accumulation continue past what had looked "done".
 */
export function setSolidIterations(
  state: AppState,
  iterations: number,
): AppState {
  return {
    ...state,
    solid: {
      ...state.solid,
      iterations: clampToSpec(PARAM.solidIterations, iterations),
    },
  };
}

/** Set the solid render's isosurface level, clamped to a sane range. A GPU
 * uniform — live-reactive at full frame rate, never re-accumulates. */
export function setSolidThreshold(
  state: AppState,
  threshold: number,
): AppState {
  return {
    ...state,
    solid: {
      ...state.solid,
      threshold: clampToSpec(PARAM.solidThreshold, threshold),
    },
  };
}

/** Set the light's horizontal angle (degrees), clamped. Live-reactive like
 * {@link setSolidThreshold}. */
export function setSolidLightAzimuth(
  state: AppState,
  lightAzimuth: number,
): AppState {
  return {
    ...state,
    solid: {
      ...state.solid,
      lightAzimuth: clampToSpec(PARAM.solidLightAzimuth, lightAzimuth),
    },
  };
}

/** Set the light's height above the horizon (degrees), clamped. Live-reactive
 * like {@link setSolidThreshold}. */
export function setSolidLightElevation(
  state: AppState,
  lightElevation: number,
): AppState {
  return {
    ...state,
    solid: {
      ...state.solid,
      lightElevation: clampToSpec(PARAM.solidLightElevation, lightElevation),
    },
  };
}

/** Set the solid render's fill-light floor, clamped. Live-reactive like
 * {@link setSolidThreshold}. */
export function setSolidAmbient(state: AppState, ambient: number): AppState {
  return {
    ...state,
    solid: {
      ...state.solid,
      ambient: clampToSpec(PARAM.solidAmbient, ambient),
    },
  };
}

/** Set Solid's independent environment-light strength. */
export function setSolidEnvLight(state: AppState, envLight: number): AppState {
  return {
    ...state,
    solid: {
      ...state.solid,
      envLight: clampToSpec(PARAM.solidEnvLight, envLight),
    },
  };
}

/** Set the surface render's light horizontal angle (degrees), clamped.
 * Live-reactive — see `SurfaceParams`'s doc: unlike the solid render's
 * identically-named setter, the surface tracer has no accumulation to
 * restart at all. */
export function setSurfaceLightAzimuth(
  state: AppState,
  lightAzimuth: number,
): AppState {
  return {
    ...state,
    surface: {
      ...state.surface,
      lightAzimuth: clampToSpec(PARAM.surfaceLightAzimuth, lightAzimuth),
    },
  };
}

/** Own the nested rig when crossing a document, history or render boundary. */
export function cloneSurfaceParams(surface: SurfaceParams): SurfaceParams {
  const { lighting, realLight, floorPentagrid, focus, ...rest } = surface;
  return {
    ...rest,
    ...(focus === undefined ? {} : { focus: [...focus] }),
    // The sparse pentagrid block is a plain data tree — own a fresh copy so
    // two params objects never alias one shifts array.
    ...(floorPentagrid === undefined
      ? {}
      : { floorPentagrid: cloneFloorPentagridBlock(floorPentagrid) }),
    ...(lighting === undefined
      ? {}
      : { lighting: cloneSurfaceLighting(lighting) }),
    ...(realLight === undefined ? {} : { realLight: { ...realLight } }),
  };
}

/** Install an independently owned rig, or explicitly restore legacy lighting. */
export function setSurfaceLighting(
  state: AppState,
  lighting: SurfaceLighting | undefined,
): AppState {
  const { lighting: _previous, ...surface } = state.surface;
  return {
    ...state,
    surface: {
      ...surface,
      ...(lighting === undefined
        ? {}
        : { lighting: cloneSurfaceLighting(lighting) }),
    },
  };
}

/** Switch real light on with its settings, or off. */
export function setSurfaceRealLight(
  state: AppState,
  realLight: SurfaceRealLight | undefined,
): AppState {
  const { realLight: _previous, ...surface } = state.surface;
  return {
    ...state,
    surface: {
      ...surface,
      ...(realLight === undefined ? {} : { realLight: { ...realLight } }),
    },
  };
}

/** Set how strongly real light's lens blurs, as a share of the picture's
 * height. The ordinary light has no such lens. */
export function setSurfaceLensBlur(state: AppState, blur: number): AppState {
  if (state.surface.realLight === undefined) return state;
  const { blur: _previous, ...rest } = state.surface.realLight;
  const next = clampToSpec(PARAM.surfaceLensBlur, blur);
  return setSurfaceRealLight(
    state,
    next === PARAM.surfaceLensBlur.default ? rest : { ...rest, blur: next },
  );
}

/** Set the authored settle/capture sample count to a supported detent. */
export function setSurfaceAntialiasSamples(
  state: AppState,
  antialiasSamples: number,
): AppState {
  return {
    ...state,
    surface: {
      ...state.surface,
      antialiasSamples: nearestSurfaceAntialiasSamples(antialiasSamples),
    },
  };
}

/** Toggle the Surface renderer's retained-frame depth-of-field treatment. */
export function setSurfaceDepthOfField(
  state: AppState,
  depthOfField: boolean,
): AppState {
  return { ...state, surface: { ...state.surface, depthOfField } };
}

/** Set the place that is sharp, or go back to the centre of the shape. */
export function setSurfaceFocus(
  state: AppState,
  focus: Vec3 | undefined,
): AppState {
  const { focus: _previous, ...surface } = state.surface;
  return {
    ...state,
    surface: { ...surface, ...(focus === undefined ? {} : { focus }) },
  };
}

/** Set the surface render's light height above the horizon (degrees),
 * clamped. Live-reactive like {@link setSurfaceLightAzimuth}. */
export function setSurfaceLightElevation(
  state: AppState,
  lightElevation: number,
): AppState {
  return {
    ...state,
    surface: {
      ...state.surface,
      lightElevation: clampToSpec(PARAM.surfaceLightElevation, lightElevation),
    },
  };
}

/** Set the surface render's fill-light floor, clamped. Live-reactive like
 * {@link setSurfaceLightAzimuth}. */
export function setSurfaceAmbient(state: AppState, ambient: number): AppState {
  return {
    ...state,
    surface: {
      ...state.surface,
      ambient: clampToSpec(PARAM.surfaceAmbient, ambient),
    },
  };
}

/** Set the surface render's orbit-trap color speed, clamped.
 * Live-reactive like {@link setSurfaceLightAzimuth}. */
export function setSurfaceColorSpeed(
  state: AppState,
  colorSpeed: number,
): AppState {
  return {
    ...state,
    surface: {
      ...state.surface,
      colorSpeed: clampToSpec(PARAM.surfaceColorSpeed, colorSpeed),
    },
  };
}

/** Set the surface render's environment-light strength, clamped.
 * Live-reactive like {@link setSurfaceLightAzimuth}. */
export function setSurfaceEnvLight(
  state: AppState,
  envLight: number,
): AppState {
  return {
    ...state,
    surface: {
      ...state.surface,
      envLight: clampToSpec(PARAM.surfaceEnvLight, envLight),
    },
  };
}

/**
 * Set the surface render's base-color source — see
 * `SurfaceColorSource`. Not clamped — it is an enum, and the UI only
 * offers valid values (persistence validates untrusted input in
 * `decodeScene`), like `setFourDColor`'s sibling enum field. Unlike a
 * flame/solid palette switch, there is no accumulation for the old source to
 * be baked into, so this is live-reactive: nothing restarts.
 */
export function setSurfaceColorSource(
  state: AppState,
  colorSource: SurfaceColorSource,
): AppState {
  return { ...state, surface: { ...state.surface, colorSource } };
}

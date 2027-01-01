/** Exact crossover checks for each renderer's saved settings: Flame, Solid,
 * Surface with its lighting and floor, and Glass. */
import { type FlameParams } from "../flame/flame-params";
import {
  GLASS_COLOR_SOURCES,
  GLASS_LOOKS,
  GLASS_RANGES,
  GLASS_SURROUNDINGS,
  type GlassSettings,
} from "../look/glass-settings";
import {
  SURFACE_LIGHTING_MAX_LIGHTS,
  type SurfaceDiskLight,
  type SurfaceLighting,
} from "../look/surface-lighting";
import type { SurfaceRealLight } from "../surface/real-light";
import {
  PENTAGRID_COLOR_RULES,
  PENTAGRID_PALETTES,
  type FloorPentagrid,
} from "../look/pentagrid-floor";
import { PARAM } from "./state-params";

import {
  SURFACE_COLOR_SOURCES,
  type SurfaceParams,
} from "../surface/surface-params";
import { type SolidParams } from "../solid/solid-params";
import { PRESENTATION_FLOOR_PATTERNS } from "../look/presentation-floor";
import { SURFACE_ANTIALIAS_DETENTS } from "../surface/surface-sampling";
import { palette } from "./evolution-exact-look";
import {
  array,
  boolean,
  enumeration,
  finite,
  object,
  param,
  required,
  tuple,
  type Fields,
} from "./evolution-exact-wire";

const FLAME_FIELDS = {
  exposure: true,
  iterations: true,
  gamma: true,
  vibrancy: true,
  supersample: true,
  estimatorRadius: true,
  estimatorMinimumRadius: true,
  estimatorCurve: true,
  paletteId: true,
  highlightPower: true,
} satisfies Fields<FlameParams>;
const SOLID_FIELDS = {
  resolution: true,
  iterations: true,
  threshold: true,
  lightAzimuth: true,
  lightElevation: true,
  ambient: true,
  envLight: true,
  floorEnabled: true,
  floorPattern: true,
  floorTileScale: true,
  floorEmission: true,
  floorPentagrid: true,
  floorPaletteTie: true,
  paletteId: true,
} satisfies Fields<SolidParams>;
const SURFACE_FIELDS = {
  lighting: true,
  realLight: true,
  antialiasSamples: true,
  depthOfField: true,
  focus: true,
  lightAzimuth: true,
  lightElevation: true,
  ambient: true,
  colorSource: true,
  paletteId: true,
  colorSpeed: true,
  envLight: true,
  floorPattern: true,
  floorTileScale: true,
  floorEmission: true,
  floorPentagrid: true,
  floorPaletteTie: true,
} satisfies Fields<SurfaceParams>;
/** The pentagrid floor's sparse authored block — every field optional (the
 * defaults own absence), each validated only when present. */
const FLOOR_PENTAGRID_FIELDS = {
  shifts: true,
  rotationDeg: true,
  colorRule: true,
  palette: true,
  grout: true,
} satisfies Fields<FloorPentagrid>;
const SURFACE_LIGHTING_FIELDS = {
  lights: true,
  ambient: true,
  specular: true,
  roughness: true,
  exposure: true,
} satisfies Fields<SurfaceLighting>;
const SURFACE_DISK_LIGHT_FIELDS = {
  position: true,
  normal: true,
  radius: true,
  color: true,
  intensity: true,
} satisfies Fields<SurfaceDiskLight>;

const GLASS_FIELDS = {
  look: true,
  thickness: true,
  smoothness: true,
  colorStrength: true,
  surroundings: true,
  colorSource: true,
  samples: true,
} satisfies Fields<GlassSettings>;

export function flame(
  value: unknown,
  path: string,
  hasCustomPalette: boolean,
): void {
  const entry = object(value, path, FLAME_FIELDS);
  param(
    required(entry, "exposure", path),
    PARAM.flameExposure,
    `${path}.exposure`,
  );
  param(
    required(entry, "iterations", path),
    PARAM.flameIterations,
    `${path}.iterations`,
  );
  param(required(entry, "gamma", path), PARAM.flameGamma, `${path}.gamma`);
  param(
    required(entry, "vibrancy", path),
    PARAM.flameVibrancy,
    `${path}.vibrancy`,
  );
  param(
    required(entry, "supersample", path),
    PARAM.flameSupersample,
    `${path}.supersample`,
  );
  param(
    required(entry, "estimatorRadius", path),
    PARAM.estimatorRadius,
    `${path}.estimatorRadius`,
  );
  param(
    required(entry, "estimatorMinimumRadius", path),
    PARAM.estimatorMinimumRadius,
    `${path}.estimatorMinimumRadius`,
  );
  param(
    required(entry, "estimatorCurve", path),
    PARAM.estimatorCurve,
    `${path}.estimatorCurve`,
  );
  palette(
    required(entry, "paletteId", path),
    `${path}.paletteId`,
    hasCustomPalette,
  );
  // Optional (absent = the classic clip); when present it is the stored
  // form resolveHighlightPower guarantees: finite and >= 0.
  if (entry.highlightPower !== undefined) {
    const power = finite(entry.highlightPower, `${path}.highlightPower`);
    if (power < 0) {
      throw new RangeError(
        `${path}.highlightPower is outside its authored domain`,
      );
    }
  }
}

export function solid(
  value: unknown,
  path: string,
  hasCustomPalette: boolean,
): void {
  const entry = object(value, path, SOLID_FIELDS);
  param(
    required(entry, "resolution", path),
    PARAM.solidResolution,
    `${path}.resolution`,
  );
  param(
    required(entry, "iterations", path),
    PARAM.solidIterations,
    `${path}.iterations`,
  );
  param(
    required(entry, "threshold", path),
    PARAM.solidThreshold,
    `${path}.threshold`,
  );
  param(
    required(entry, "lightAzimuth", path),
    PARAM.solidLightAzimuth,
    `${path}.lightAzimuth`,
  );
  param(
    required(entry, "lightElevation", path),
    PARAM.solidLightElevation,
    `${path}.lightElevation`,
  );
  param(
    required(entry, "ambient", path),
    PARAM.solidAmbient,
    `${path}.ambient`,
  );
  param(
    required(entry, "envLight", path),
    PARAM.solidEnvLight,
    `${path}.envLight`,
  );
  boolean(required(entry, "floorEnabled", path), `${path}.floorEnabled`);
  enumeration(
    required(entry, "floorPattern", path),
    PRESENTATION_FLOOR_PATTERNS,
    `${path}.floorPattern`,
  );
  param(
    required(entry, "floorTileScale", path),
    PARAM.solidFloorTileScale,
    `${path}.floorTileScale`,
  );
  param(
    required(entry, "floorEmission", path),
    PARAM.solidFloorEmission,
    `${path}.floorEmission`,
  );
  if (entry.floorPentagrid !== undefined) {
    floorPentagrid(entry.floorPentagrid, `${path}.floorPentagrid`);
  }
  if (entry.floorPaletteTie !== undefined) {
    boolean(entry.floorPaletteTie, `${path}.floorPaletteTie`);
  }
  palette(
    required(entry, "paletteId", path),
    `${path}.paletteId`,
    hasCustomPalette,
  );
}

/** The pentagrid floor's sparse authored block: every field optional (the
 * defaults own absence), each validated for SHAPE only when present — the
 * resolver (resolveFloorPentagrid) owns the domains, wrapping shifts and
 * rotation, clamping grout, and falling back on unknown rule/palette ids. */
function floorPentagrid(value: unknown, path: string): void {
  const entry = object(value, path, FLOOR_PENTAGRID_FIELDS);
  if (entry.shifts !== undefined) {
    const shifts = array(entry.shifts, `${path}.shifts`);
    if (shifts.length !== 5) {
      throw new TypeError(`${path}.shifts must have exactly 5 entries`);
    }
    for (let index = 0; index < shifts.length; index += 1) {
      finite(shifts[index], `${path}.shifts[${index}]`);
    }
  }
  if (entry.rotationDeg !== undefined) {
    finite(entry.rotationDeg, `${path}.rotationDeg`);
  }
  if (entry.colorRule !== undefined) {
    enumeration(entry.colorRule, PENTAGRID_COLOR_RULES, `${path}.colorRule`);
  }
  if (entry.palette !== undefined) {
    enumeration(entry.palette, PENTAGRID_PALETTES, `${path}.palette`);
  }
  if (entry.grout !== undefined) {
    finite(entry.grout, `${path}.grout`);
  }
}

function surfaceLighting(value: unknown, path: string): void {
  const entry = object(value, path, SURFACE_LIGHTING_FIELDS);
  const lights = array(required(entry, "lights", path), `${path}.lights`);
  if (lights.length > SURFACE_LIGHTING_MAX_LIGHTS) {
    throw new RangeError(`${path}.lights exceeds the authored light cap`);
  }
  lights.forEach((value, index) => {
    const lightPath = `${path}.lights[${index}]`;
    const light = object(value, lightPath, SURFACE_DISK_LIGHT_FIELDS);
    for (const key of ["position", "normal", "color"] as const) {
      tuple(required(light, key, lightPath), 3, `${lightPath}.${key}`);
    }
    for (const key of ["radius", "intensity"] as const) {
      finite(required(light, key, lightPath), `${lightPath}.${key}`);
    }
  });
  tuple(required(entry, "ambient", path), 3, `${path}.ambient`);
  for (const key of ["specular", "roughness"] as const) {
    finite(required(entry, key, path), `${path}.${key}`);
  }
  if (entry.exposure !== undefined) {
    finite(entry.exposure, `${path}.exposure`);
  }
}

export function surface(
  value: unknown,
  path: string,
  hasCustomPalette: boolean,
): void {
  const entry = object(value, path, SURFACE_FIELDS);
  if (entry.lighting !== undefined)
    surfaceLighting(entry.lighting, `${path}.lighting`);
  if (entry.realLight !== undefined) {
    const real = object(entry.realLight, `${path}.realLight`, {
      exposure: true,
      mist: true,
      blur: true,
    } satisfies Fields<SurfaceRealLight>);
    if (real.exposure !== undefined)
      finite(real.exposure, `${path}.realLight.exposure`);
    if (real.mist !== undefined) finite(real.mist, `${path}.realLight.mist`);
    if (real.blur !== undefined) finite(real.blur, `${path}.realLight.blur`);
  }
  const samples = finite(
    required(entry, "antialiasSamples", path),
    `${path}.antialiasSamples`,
  );
  if (!(SURFACE_ANTIALIAS_DETENTS as readonly number[]).includes(samples)) {
    throw new RangeError(`${path}.antialiasSamples is not an authored detent`);
  }
  boolean(required(entry, "depthOfField", path), `${path}.depthOfField`);
  if (entry.focus !== undefined) tuple(entry.focus, 3, `${path}.focus`);
  param(
    required(entry, "lightAzimuth", path),
    PARAM.surfaceLightAzimuth,
    `${path}.lightAzimuth`,
  );
  param(
    required(entry, "lightElevation", path),
    PARAM.surfaceLightElevation,
    `${path}.lightElevation`,
  );
  param(
    required(entry, "ambient", path),
    PARAM.surfaceAmbient,
    `${path}.ambient`,
  );
  enumeration(
    required(entry, "colorSource", path),
    SURFACE_COLOR_SOURCES,
    `${path}.colorSource`,
  );
  palette(
    required(entry, "paletteId", path),
    `${path}.paletteId`,
    hasCustomPalette,
  );
  param(
    required(entry, "colorSpeed", path),
    PARAM.surfaceColorSpeed,
    `${path}.colorSpeed`,
  );
  param(
    required(entry, "envLight", path),
    PARAM.surfaceEnvLight,
    `${path}.envLight`,
  );
  enumeration(
    required(entry, "floorPattern", path),
    PRESENTATION_FLOOR_PATTERNS,
    `${path}.floorPattern`,
  );
  param(
    required(entry, "floorTileScale", path),
    PARAM.surfaceFloorTileScale,
    `${path}.floorTileScale`,
  );
  param(
    required(entry, "floorEmission", path),
    PARAM.surfaceFloorEmission,
    `${path}.floorEmission`,
  );
  if (entry.floorPentagrid !== undefined) {
    floorPentagrid(entry.floorPentagrid, `${path}.floorPentagrid`);
  }
  if (entry.floorPaletteTie !== undefined) {
    boolean(entry.floorPaletteTie, `${path}.floorPaletteTie`);
  }
}

export function glass(value: unknown, path: string): void {
  const entry = object(value, path, GLASS_FIELDS);
  if (entry.look !== undefined)
    enumeration(entry.look, GLASS_LOOKS, `${path}.look`);
  if (entry.surroundings !== undefined)
    enumeration(entry.surroundings, GLASS_SURROUNDINGS, `${path}.surroundings`);
  if (entry.colorSource !== undefined)
    enumeration(entry.colorSource, GLASS_COLOR_SOURCES, `${path}.colorSource`);
  for (const [key, [min, max]] of Object.entries(GLASS_RANGES)) {
    if (entry[key] !== undefined) {
      const keyPath = `${path}.${key}`;
      const value = finite(entry[key], keyPath);
      if (value < min || value > max)
        throw new RangeError(`${keyPath} is out of range`);
    }
  }
}

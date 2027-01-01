/** Wire form of the Flame, Solid and Surface settings blocks, floor and
 * lighting included. */

import { DEFAULT_FLAME_PALETTE, type FlameParams } from "../flame/flame-params";
import { resolveHighlightPower } from "../flame/flame-tonemap";
import {
  cloneSurfaceLighting,
  SURFACE_LIGHTING_MAX_LIGHTS,
} from "../look/surface-lighting";
import type {
  SurfaceDiskLight,
  SurfaceLighting,
} from "../look/surface-lighting";
import {
  REAL_LIGHT_LENS_MOST_BLUR,
  type SurfaceRealLight,
} from "../surface/real-light";
import { CUSTOM_PALETTE_ID } from "../look/palette";
import type { PaletteSelection } from "../look/palette";
import type { Vec3 } from "../shape/vec";
import {
  DEFAULT_SOLID_ENV_LIGHT,
  DEFAULT_SOLID_FLOOR_EMISSION,
  DEFAULT_SOLID_FLOOR_ENABLED,
  DEFAULT_SOLID_FLOOR_PATTERN,
  DEFAULT_SOLID_FLOOR_TILE_SCALE,
  DEFAULT_SOLID_PALETTE,
  DEFAULT_SURFACE_DEPTH_OF_FIELD,
  PARAM,
  clampToSpec,
} from "./state-params";
import { SURFACE_COLOR_SOURCES } from "../surface/surface-params";
import { PRESENTATION_FLOOR_PATTERNS } from "../look/presentation-floor";

import type {
  SurfaceColorSource,
  SurfaceParams,
} from "../surface/surface-params";
import type { SolidParams } from "../solid/solid-params";
import type { PresentationFloorPattern } from "../look/presentation-floor";
import {
  PENTAGRID_COLOR_RULES,
  PENTAGRID_PALETTES,
  type FloorPentagrid,
  type PentagridColorRule,
  type PentagridPalette,
} from "../look/pentagrid-floor";
import {
  DEFAULT_SURFACE_ANTIALIAS_SAMPLES,
  nearestSurfaceAntialiasSamples,
} from "../surface/surface-sampling";
import { isVec3, round4 } from "./persist-wire";
import { VALID_PALETTE_IDS } from "./persist-look";

/** Exact set of valid SurfaceColorSource values. */
const VALID_SURFACE_COLOR_SOURCES = new Set<string>(SURFACE_COLOR_SOURCES);

/**
 * Encode the pentagrid floor's sparse authored block, or nothing at all: a
 * field is written only once its own control moves (the fold-radii rule —
 * absence = the defaults), so a document that never touched the pentagrid
 * keeps its short link byte-identical. Numeric leaves round4 like every
 * other float in this payload.
 */
function encodeFloorPentagrid(
  floorPentagrid: Partial<FloorPentagrid> | undefined,
): { floorPentagrid?: FloorPentagridWire } {
  if (!floorPentagrid || Object.keys(floorPentagrid).length === 0) return {};
  const out: FloorPentagridWire = {};
  if (floorPentagrid.shifts !== undefined) {
    const s = floorPentagrid.shifts;
    out.shifts = [
      round4(s[0]),
      round4(s[1]),
      round4(s[2]),
      round4(s[3]),
      round4(s[4]),
    ];
  }
  if (floorPentagrid.rotationDeg !== undefined) {
    out.rotationDeg = round4(floorPentagrid.rotationDeg);
  }
  if (floorPentagrid.colorRule !== undefined) {
    out.colorRule = floorPentagrid.colorRule;
  }
  if (floorPentagrid.palette !== undefined) {
    out.palette = floorPentagrid.palette;
  }
  if (floorPentagrid.grout !== undefined) {
    out.grout = round4(floorPentagrid.grout);
  }
  return { floorPentagrid: out };
}

/** The encoded pentagrid floor block's wire shape (sparse authored form). */
type FloorPentagridWire = {
  shifts?: [number, number, number, number, number];
  rotationDeg?: number;
  colorRule?: PentagridColorRule;
  palette?: PentagridPalette;
  grout?: number;
};

/**
 * Decode the pentagrid floor's sparse authored block without coercion.
 * Every field is optional (the defaults own absence); a malformed leaf is
 * omitted, never a rejection — the block is cosmetic geometry a link is
 * still valid without — and an unknown rule/palette id is omitted the same
 * way (the resolver would fall back to the default anyway; omitting keeps
 * the encoded round-trip byte-stable). A block that decodes empty is
 * absent: the encode side never writes an empty block, so this can only
 * come from a hand-built document. Runtime domains belong to
 * `resolveFloorPentagrid`, not persistence.
 */
function decodeFloorPentagrid(
  raw: unknown,
): Partial<FloorPentagrid> | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return undefined;
  }
  const p = raw as Record<string, unknown>;
  const out: Partial<FloorPentagrid> = {};
  if (
    Array.isArray(p.shifts) &&
    p.shifts.length === 5 &&
    p.shifts.every((v) => typeof v === "number" && Number.isFinite(v))
  ) {
    out.shifts = [
      p.shifts[0],
      p.shifts[1],
      p.shifts[2],
      p.shifts[3],
      p.shifts[4],
    ];
  }
  if (typeof p.rotationDeg === "number" && Number.isFinite(p.rotationDeg)) {
    out.rotationDeg = p.rotationDeg;
  }
  if (
    typeof p.colorRule === "string" &&
    (PENTAGRID_COLOR_RULES as readonly string[]).includes(p.colorRule)
  ) {
    out.colorRule = p.colorRule as PentagridColorRule;
  }
  if (
    typeof p.palette === "string" &&
    (PENTAGRID_PALETTES as readonly string[]).includes(p.palette)
  ) {
    out.palette = p.palette as PentagridPalette;
  }
  if (typeof p.grout === "number" && Number.isFinite(p.grout)) {
    out.grout = p.grout;
  }
  return Object.keys(out).length === 0 ? undefined : out;
}

/**
 * Validate the untrusted `flame` render-settings block: like `finalTransform`,
 * an absent block, or an absent field within a present block, decodes
 * quietly to its default rather than rejecting the scene; but once a field
 * IS present, a malformed value rejects the whole scene, matching
 * `weight`/`shear`/`variations`. Finite values are clamped into range rather
 * than rejected, matching `weight`. `supersample` is additionally rounded to
 * an integer, matching `setFlameSupersample`; the estimator radii/curve are
 * NOT (continuous like gamma/vibrancy, matching their own setters).
 *
 * `paletteId` is the one exception to the reject-on-malformed rule:
 * an unknown OR missing id decodes to {@link DEFAULT_FLAME_PALETTE} rather
 * than rejecting the scene, so a link carrying a palette this build doesn't
 * know keeps the rest of its scene instead of being thrown away over one
 * cosmetic field — the enum equivalent of the finite-but-out-of-range clamp
 * the numeric fields already use.
 *
 * `hasCustomPalette` is the caller's answer to "did a valid
 * `customPalette` payload actually decode alongside this block" (see
 * {@link decodeCustomPalette}, called BEFORE this function in `decodeScene`).
 * {@link CUSTOM_PALETTE_ID} is deliberately absent from `VALID_PALETTE_IDS`
 * (see its own doc), so a `"custom"` id is accepted ONLY when
 * `hasCustomPalette` is true; a `"custom"` selection with no stop data to
 * back it can't be honored, so it takes the exact same quiet
 * {@link DEFAULT_FLAME_PALETTE} fallback an unrecognized id takes, rather
 * than rejecting the scene.
 */
export function decodeFlameParams(
  raw: unknown,
  hasCustomPalette: boolean,
): FlameParams | null {
  if (raw === undefined) {
    return {
      exposure: PARAM.flameExposure.default,
      iterations: PARAM.flameIterations.default,
      gamma: PARAM.flameGamma.default,
      vibrancy: PARAM.flameVibrancy.default,
      supersample: PARAM.flameSupersample.default,
      estimatorRadius: PARAM.estimatorRadius.default,
      estimatorMinimumRadius: PARAM.estimatorMinimumRadius.default,
      estimatorCurve: PARAM.estimatorCurve.default,
      paletteId: DEFAULT_FLAME_PALETTE,
    };
  }
  if (typeof raw !== "object" || raw === null) return null;
  const f = raw as Record<string, unknown>;

  const exposure = Number(f.exposure);
  const iterations = Number(f.iterations);
  if (!Number.isFinite(exposure) || !Number.isFinite(iterations)) return null;

  // gamma/vibrancy/supersample/estimatorRadius/estimatorMinimumRadius/
  // estimatorCurve: each optional independently, so an absent field defaults
  // quietly while a present-but-malformed one rejects the whole scene, same
  // as exposure just above — the fields share one block but not one
  // presence rule.
  let gamma = PARAM.flameGamma.default;
  if (f.gamma !== undefined) {
    gamma = Number(f.gamma);
    if (!Number.isFinite(gamma)) return null;
  }
  let vibrancy = PARAM.flameVibrancy.default;
  if (f.vibrancy !== undefined) {
    vibrancy = Number(f.vibrancy);
    if (!Number.isFinite(vibrancy)) return null;
  }
  let supersample = PARAM.flameSupersample.default;
  if (f.supersample !== undefined) {
    supersample = Number(f.supersample);
    if (!Number.isFinite(supersample)) return null;
  }
  let estimatorRadius = PARAM.estimatorRadius.default;
  if (f.estimatorRadius !== undefined) {
    estimatorRadius = Number(f.estimatorRadius);
    if (!Number.isFinite(estimatorRadius)) return null;
  }
  let estimatorMinimumRadius = PARAM.estimatorMinimumRadius.default;
  if (f.estimatorMinimumRadius !== undefined) {
    estimatorMinimumRadius = Number(f.estimatorMinimumRadius);
    if (!Number.isFinite(estimatorMinimumRadius)) return null;
  }
  let estimatorCurve = PARAM.estimatorCurve.default;
  if (f.estimatorCurve !== undefined) {
    estimatorCurve = Number(f.estimatorCurve);
    if (!Number.isFinite(estimatorCurve)) return null;
  }
  // highlightPower: absent stays absent (the classic clip); present but
  // non-finite rejects like every other field; a negative value is flam3's
  // own "off" and reads as absent (resolveHighlightPower).
  let highlightPower: number | undefined;
  if (f.highlightPower !== undefined) {
    const raw = Number(f.highlightPower);
    if (!Number.isFinite(raw)) return null;
    highlightPower = resolveHighlightPower(raw);
  }
  // paletteId: unknown or missing quietly becomes the default (see the doc
  // above) rather than rejecting the scene. "custom" is accepted
  // only alongside a valid decoded customPalette payload.
  const paletteId: PaletteSelection =
    typeof f.paletteId === "string" &&
    (VALID_PALETTE_IDS.has(f.paletteId) ||
      (f.paletteId === CUSTOM_PALETTE_ID && hasCustomPalette))
      ? (f.paletteId as PaletteSelection)
      : DEFAULT_FLAME_PALETTE;

  return {
    exposure: clampToSpec(PARAM.flameExposure, exposure),
    iterations: clampToSpec(PARAM.flameIterations, iterations),
    gamma: clampToSpec(PARAM.flameGamma, gamma),
    vibrancy: clampToSpec(PARAM.flameVibrancy, vibrancy),
    supersample: clampToSpec(PARAM.flameSupersample, supersample),
    estimatorRadius: clampToSpec(PARAM.estimatorRadius, estimatorRadius),
    estimatorMinimumRadius: clampToSpec(
      PARAM.estimatorMinimumRadius,
      estimatorMinimumRadius,
    ),
    estimatorCurve: clampToSpec(PARAM.estimatorCurve, estimatorCurve),
    paletteId,
    ...(highlightPower !== undefined ? { highlightPower } : {}),
  };
}

/**
 * Validate the untrusted `solid` render-settings block, following
 * `decodeFlameParams`' presence rules exactly: an absent block — or an
 * absent field within a present block — decodes quietly to its default,
 * while a present-but-malformed (non-finite) value rejects the whole scene.
 * Finite values are clamped into range; `resolution` is additionally
 * snapped to the voxel step and `iterations` rounded, matching their
 * setters.
 *
 * `paletteId` is the one exception to the reject-on-malformed rule,
 * mirroring `flame.paletteId`: an unknown or missing id decodes to
 * {@link DEFAULT_SOLID_PALETTE} rather than rejecting the scene.
 * `hasCustomPalette` extends that mirror exactly like
 * `decodeFlameParams`'s own parameter: a `"custom"` id is accepted only when
 * a valid `customPalette` payload actually decoded alongside it (see
 * {@link decodeCustomPalette}), otherwise it takes the same quiet fallback
 * an unrecognized id takes.
 */
export function decodeSolidParams(
  raw: unknown,
  hasCustomPalette: boolean,
): SolidParams | null {
  const defaults: SolidParams = {
    resolution: PARAM.solidResolution.default,
    iterations: PARAM.solidIterations.default,
    threshold: PARAM.solidThreshold.default,
    lightAzimuth: PARAM.solidLightAzimuth.default,
    lightElevation: PARAM.solidLightElevation.default,
    ambient: PARAM.solidAmbient.default,
    envLight: DEFAULT_SOLID_ENV_LIGHT,
    floorEnabled: DEFAULT_SOLID_FLOOR_ENABLED,
    floorPattern: DEFAULT_SOLID_FLOOR_PATTERN,
    floorTileScale: DEFAULT_SOLID_FLOOR_TILE_SCALE,
    floorEmission: DEFAULT_SOLID_FLOOR_EMISSION,
    paletteId: DEFAULT_SOLID_PALETTE,
  };
  if (raw === undefined) return defaults;
  if (typeof raw !== "object" || raw === null) return null;
  const s = raw as Record<string, unknown>;

  const out = { ...defaults };
  const numeric: Exclude<
    keyof SolidParams,
    | "paletteId"
    | "floorEnabled"
    | "floorPattern"
    | "floorPentagrid"
    | "floorPaletteTie"
  >[] = [
    "resolution",
    "iterations",
    "threshold",
    "lightAzimuth",
    "lightElevation",
    "ambient",
    "envLight",
    "floorTileScale",
    "floorEmission",
  ];
  for (const key of numeric) {
    if (s[key] === undefined) continue;
    const value = Number(s[key]);
    if (!Number.isFinite(value)) return null;
    out[key] = value;
  }

  // paletteId: unknown or missing quietly becomes the default —
  // same quiet-fallback contract as flame.paletteId (see decodeFlameParams).
  // "custom" is accepted only alongside a valid decoded
  // customPalette payload.
  const paletteId: PaletteSelection =
    typeof s.paletteId === "string" &&
    (VALID_PALETTE_IDS.has(s.paletteId) ||
      (s.paletteId === CUSTOM_PALETTE_ID && hasCustomPalette))
      ? (s.paletteId as PaletteSelection)
      : DEFAULT_SOLID_PALETTE;
  const floorPattern: PresentationFloorPattern =
    typeof s.floorPattern === "string" &&
    (PRESENTATION_FLOOR_PATTERNS as readonly string[]).includes(s.floorPattern)
      ? (s.floorPattern as PresentationFloorPattern)
      : DEFAULT_SOLID_FLOOR_PATTERN;

  // The pentagrid floor's sparse authored block: written only when a field
  // decodes, absent = the defaults (the resolver's total resolution).
  const floorPentagrid = decodeFloorPentagrid(s.floorPentagrid);

  return {
    resolution: clampToSpec(PARAM.solidResolution, out.resolution),
    iterations: clampToSpec(PARAM.solidIterations, out.iterations),
    threshold: clampToSpec(PARAM.solidThreshold, out.threshold),
    lightAzimuth: clampToSpec(PARAM.solidLightAzimuth, out.lightAzimuth),
    lightElevation: clampToSpec(PARAM.solidLightElevation, out.lightElevation),
    ambient: clampToSpec(PARAM.solidAmbient, out.ambient),
    envLight: clampToSpec(PARAM.solidEnvLight, out.envLight),
    floorEnabled:
      typeof s.floorEnabled === "boolean"
        ? s.floorEnabled
        : DEFAULT_SOLID_FLOOR_ENABLED,
    floorPattern,
    floorTileScale: clampToSpec(PARAM.solidFloorTileScale, out.floorTileScale),
    floorEmission: clampToSpec(PARAM.solidFloorEmission, out.floorEmission),
    ...(floorPentagrid ? { floorPentagrid } : {}),
    // The scene-palette tie's sparse intent: written only when authored
    // (true), absent = off — a document that never checked the box keeps
    // its short link byte-identical.
    ...(s.floorPaletteTie === true ? { floorPaletteTie: true } : {}),
    paletteId,
  };
}

/** Real light's switch: the block itself is the switch, and its fields are the
 * camera exposure of a sun-lit scene, its mist and the blur of its lens. */
function decodeRealLight(raw: unknown): SurfaceRealLight | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw))
    return null;
  const { exposure, mist, blur } = raw as Record<string, unknown>;
  const out: SurfaceRealLight = {};
  if (exposure !== undefined) {
    if (typeof exposure !== "number" || !Number.isFinite(exposure)) return null;
    out.exposure = exposure;
  }
  if (mist !== undefined) {
    if (typeof mist !== "number" || !Number.isFinite(mist)) return null;
    const some = Math.min(Math.max(mist, 0), 1);
    if (some > 0) out.mist = some;
  }
  if (blur !== undefined) {
    if (typeof blur !== "number" || !Number.isFinite(blur)) return null;
    out.blur = Math.min(Math.max(blur, 0), REAL_LIGHT_LENS_MOST_BLUR);
  }
  return out;
}

/** Validate structure without quantizing or normalizing authored world values.
 * Domain resolution belongs to the renderer; a saved rig must retain exactly
 * the finite values its author supplied, including a non-unit disk normal. */
function decodeSurfaceLighting(raw: unknown): SurfaceLighting | null {
  const record = (value: unknown): Record<string, unknown> | null =>
    typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  const finite = (value: unknown): value is number =>
    typeof value === "number" && Number.isFinite(value);
  const vector = (value: unknown): Vec3 | null =>
    Array.isArray(value) && value.length === 3 && value.every(finite)
      ? [value[0], value[1], value[2]]
      : null;
  const value = record(raw);
  if (
    !value ||
    !Array.isArray(value.lights) ||
    value.lights.length > SURFACE_LIGHTING_MAX_LIGHTS
  )
    return null;
  const lights: SurfaceDiskLight[] = [];
  for (const entry of value.lights) {
    const light = record(entry);
    if (!light) return null;
    const position = vector(light.position);
    const normal = vector(light.normal);
    const color = vector(light.color);
    if (
      !position ||
      !normal ||
      !color ||
      !finite(light.radius) ||
      !finite(light.intensity)
    )
      return null;
    lights.push({
      position,
      normal,
      color,
      radius: light.radius,
      intensity: light.intensity,
    });
  }
  const ambient = vector(value.ambient);
  if (!ambient || !finite(value.specular) || !finite(value.roughness))
    return null;
  // Absent is the classic picture, and stays absent.
  if (value.exposure !== undefined && !finite(value.exposure)) return null;
  // A `medium` block is IGNORED rather than rejected. The participating
  // medium was removed on its measured cost, and a link or saved scene
  // written while it existed must still open — with its lights intact and
  // its mist simply gone, which is what the renderer would draw anyway.
  return {
    lights,
    ambient,
    specular: value.specular,
    roughness: value.roughness,
    ...(value.exposure === undefined ? {} : { exposure: value.exposure }),
  };
}

/**
 * Validate the untrusted `surface` render-settings block,
 * following `decodeSolidParams`'s presence rules exactly: an absent block —
 * or an absent field within a present block — decodes quietly to its
 * default, while a present-but-malformed (non-finite) value rejects the
 * whole scene. Legacy scalar values are clamped into range; the optional
 * authored lighting block preserves finite values for renderer resolution.
 *
 * `colorSource` is a QUIET-fallback enum, like `symmetry.plane` (see
 * {@link decodeSymmetry}): an unrecognized or missing value decodes to
 * `"transform"` rather than rejecting the scene — a base-color choice is
 * cosmetic, not worth losing an otherwise-valid shared link over.
 *
 * `paletteId` mirrors `flame.paletteId`/`solid.paletteId` exactly:
 * an unknown or missing id decodes to {@link DEFAULT_SOLID_PALETTE} — the
 * surface render's own default, reused from the solid render rather than
 * redeclared, see `surface-params.ts`'s `SurfaceParams` — rather than rejecting the
 * scene. `hasCustomPalette` extends that mirror exactly like the
 * other two blocks' own parameter: a `"custom"` id is accepted only when a
 * valid `customPalette` payload actually decoded alongside it (see
 * {@link decodeCustomPalette}), otherwise it takes the same quiet fallback an
 * unrecognized id takes.
 */
export function decodeSurfaceParams(
  raw: unknown,
  hasCustomPalette: boolean,
): SurfaceParams | null {
  const defaults: SurfaceParams = {
    antialiasSamples: DEFAULT_SURFACE_ANTIALIAS_SAMPLES,
    depthOfField: DEFAULT_SURFACE_DEPTH_OF_FIELD,
    lightAzimuth: PARAM.surfaceLightAzimuth.default,
    lightElevation: PARAM.surfaceLightElevation.default,
    ambient: PARAM.surfaceAmbient.default,
    colorSource: "transform",
    paletteId: DEFAULT_SOLID_PALETTE,
    colorSpeed: PARAM.surfaceColorSpeed.default,
    // envLight: absent (every document predating the environment light)
    // decodes to the default, which is the intended on-by-default
    // behaviour — those links render slightly differently now, on purpose.
    envLight: PARAM.surfaceEnvLight.default,
    floorPattern: "solid",
    floorTileScale: PARAM.surfaceFloorTileScale.default,
    floorEmission: PARAM.surfaceFloorEmission.default,
  };
  if (raw === undefined) return defaults;
  if (typeof raw !== "object" || raw === null) return null;
  const s = raw as Record<string, unknown>;

  const out = { ...defaults };
  const numeric: Exclude<
    keyof SurfaceParams,
    | "antialiasSamples"
    | "depthOfField"
    | "focus"
    | "colorSource"
    | "paletteId"
    | "floorPattern"
    | "floorPentagrid"
    | "floorPaletteTie"
    | "lighting"
    | "realLight"
  >[] = [
    "lightAzimuth",
    "lightElevation",
    "ambient",
    "colorSpeed",
    "envLight",
    "floorTileScale",
    "floorEmission",
  ];
  for (const key of numeric) {
    if (s[key] === undefined) continue;
    const value = Number(s[key]);
    if (!Number.isFinite(value)) return null;
    out[key] = value;
  }

  if (s.antialiasSamples !== undefined) {
    const samples = Number(s.antialiasSamples);
    if (!Number.isFinite(samples)) return null;
    out.antialiasSamples = nearestSurfaceAntialiasSamples(samples);
  }

  // colorSource: unknown or missing quietly becomes "transform" —
  // the same quiet-fallback contract as symmetry.plane just below.
  const colorSource: SurfaceColorSource =
    typeof s.colorSource === "string" &&
    VALID_SURFACE_COLOR_SOURCES.has(s.colorSource)
      ? (s.colorSource as SurfaceColorSource)
      : "transform";
  const floorPattern: PresentationFloorPattern =
    typeof s.floorPattern === "string" &&
    (PRESENTATION_FLOOR_PATTERNS as readonly string[]).includes(s.floorPattern)
      ? (s.floorPattern as PresentationFloorPattern)
      : "solid";

  // paletteId: unknown or missing quietly becomes the default —
  // same quiet-fallback contract as flame.paletteId/solid.paletteId (see
  // decodeFlameParams). "custom" is accepted only alongside a valid
  // decoded customPalette payload.
  const paletteId: PaletteSelection =
    typeof s.paletteId === "string" &&
    (VALID_PALETTE_IDS.has(s.paletteId) ||
      (s.paletteId === CUSTOM_PALETTE_ID && hasCustomPalette))
      ? (s.paletteId as PaletteSelection)
      : DEFAULT_SOLID_PALETTE;

  const lighting =
    s.lighting === undefined ? undefined : decodeSurfaceLighting(s.lighting);
  if (lighting === null) return null;
  const realLight =
    s.realLight === undefined ? undefined : decodeRealLight(s.realLight);
  if (realLight === null) return null;
  // A focus that names no place goes back to the centre of the shape.
  const { focus } = s;
  const place = isVec3(focus) ? focus : undefined;

  // The pentagrid floor's sparse authored block: written only when a field
  // decodes, absent = the defaults (the Solid side's discipline).
  const floorPentagrid = decodeFloorPentagrid(s.floorPentagrid);

  return {
    antialiasSamples: out.antialiasSamples,
    depthOfField:
      typeof s.depthOfField === "boolean"
        ? s.depthOfField
        : DEFAULT_SURFACE_DEPTH_OF_FIELD,
    ...(place === undefined ? {} : { focus: place }),
    lightAzimuth: clampToSpec(PARAM.surfaceLightAzimuth, out.lightAzimuth),
    lightElevation: clampToSpec(
      PARAM.surfaceLightElevation,
      out.lightElevation,
    ),
    ambient: clampToSpec(PARAM.surfaceAmbient, out.ambient),
    colorSource,
    paletteId,
    colorSpeed: clampToSpec(PARAM.surfaceColorSpeed, out.colorSpeed),
    envLight: clampToSpec(PARAM.surfaceEnvLight, out.envLight),
    floorPattern,
    floorTileScale: clampToSpec(
      PARAM.surfaceFloorTileScale,
      out.floorTileScale,
    ),
    floorEmission: clampToSpec(PARAM.surfaceFloorEmission, out.floorEmission),
    ...(floorPentagrid ? { floorPentagrid } : {}),
    ...(s.floorPaletteTie === true ? { floorPaletteTie: true } : {}),
    ...(lighting === undefined ? {} : { lighting }),
    ...(realLight === undefined ? {} : { realLight }),
  };
}

export function encodeFlameParams(flame: FlameParams) {
  return {
    exposure: round4(flame.exposure),
    iterations: Math.round(flame.iterations),
    gamma: round4(flame.gamma),
    vibrancy: round4(flame.vibrancy),
    supersample: Math.round(flame.supersample),
    estimatorRadius: round4(flame.estimatorRadius),
    estimatorMinimumRadius: round4(flame.estimatorMinimumRadius),
    estimatorCurve: round4(flame.estimatorCurve),
    paletteId: flame.paletteId,
    // Written only when present (ABSENT MEANS CLASSIC): a document that
    // never imported a highlight_power keeps its link byte-identical.
    ...(flame.highlightPower !== undefined
      ? { highlightPower: round4(flame.highlightPower) }
      : {}),
  };
}

export function encodeSolidParams(solid: SolidParams) {
  return {
    resolution: Math.round(solid.resolution),
    iterations: Math.round(solid.iterations),
    threshold: round4(solid.threshold),
    lightAzimuth: round4(solid.lightAzimuth),
    lightElevation: round4(solid.lightElevation),
    ambient: round4(solid.ambient),
    envLight: round4(solid.envLight),
    floorEnabled: solid.floorEnabled,
    floorPattern: solid.floorPattern,
    floorTileScale: round4(solid.floorTileScale),
    floorEmission: round4(solid.floorEmission),
    // The pentagrid floor's sparse authored block, written only once a
    // field is authored (the fold-radii rule: absence = the defaults), so
    // a document that never touched the controls keeps its short link
    // byte-identical. Numeric leaves round4 like every other float.
    ...encodeFloorPentagrid(solid.floorPentagrid),
    // The scene-palette tie's sparse intent, same rule: written only when
    // authored (true), absent = the neutral floor.
    ...(solid.floorPaletteTie ? { floorPaletteTie: true as const } : {}),
    paletteId: solid.paletteId,
  };
}

export function encodeSurfaceParams(surface: SurfaceParams) {
  return {
    // Added after the Surface block shipped: omit the default so pristine
    // and legacy documents keep their byte-identical short links.
    ...(surface.antialiasSamples !== DEFAULT_SURFACE_ANTIALIAS_SAMPLES
      ? { antialiasSamples: Math.round(surface.antialiasSamples) }
      : {}),
    // Optional and off by default: legacy/default documents keep their
    // compact wire while an enabled treatment round-trips explicitly.
    ...(surface.depthOfField ? { depthOfField: true as const } : {}),
    // As exact as the camera's own place, which can be very near it.
    ...(surface.focus === undefined
      ? {}
      : { focus: [...surface.focus] as Vec3 }),
    lightAzimuth: round4(surface.lightAzimuth),
    lightElevation: round4(surface.lightElevation),
    ambient: round4(surface.ambient),
    colorSource: surface.colorSource,
    paletteId: surface.paletteId,
    colorSpeed: round4(surface.colorSpeed),
    envLight: round4(surface.envLight),
    floorPattern: surface.floorPattern,
    floorTileScale: round4(surface.floorTileScale),
    floorEmission: round4(surface.floorEmission),
    ...encodeFloorPentagrid(surface.floorPentagrid),
    ...(surface.floorPaletteTie ? { floorPaletteTie: true as const } : {}),
    ...(surface.lighting === undefined
      ? {}
      : { lighting: cloneSurfaceLighting(surface.lighting) }),
    ...(surface.realLight === undefined
      ? {}
      : { realLight: { ...surface.realLight } }),
  };
}

/** Shared and balloon palettes, background, position colors, fog and glow. */
import { DEFAULT_FLAME_PALETTE } from "../flame/flame-params";
import {
  type AppState,
  type BalloonPaletteSelection,
  BALLOON_PALETTE_INHERIT,
} from "./state-model";
import { type RenderStyle } from "../points/points-style";
import type { ColorMode, FourDColorMode } from "../shape/types";
import { clampToSpec, PARAM } from "./state-params";
import {
  type PaletteSelection,
  CUSTOM_PALETTE_ID,
  type RampPalette,
  MIN_CUSTOM_PALETTE_STOPS,
  MAX_RAMP_ENTRIES,
  type RgbStop,
  type PaletteSpec,
  resolvePalette,
} from "../look/palette";
import { seedRamp } from "../look/palette-ramp";
import {
  type PositionAxisColors,
  isLegacyPositionAxisColors,
} from "../look/color";
import { clamp } from "../shape/vec";
import type { BackgroundGradient } from "../look/background";
import type { BackgroundShape } from "../look/background-shape";

export function setColorMode(state: AppState, colorMode: ColorMode): AppState {
  return { ...state, colorMode };
}

/**
 * Set how the 4D projection colors points. Not clamped — it is an
 * enum (see `shape/types.ts`'s `FourDColorMode`), and the UI only offers
 * valid values (persistence validates untrusted input in `decodeScene`), like
 * `setSymmetryPlane`.
 */
export function setFourDColor(
  state: AppState,
  fourDColor: FourDColorMode,
): AppState {
  return { ...state, fourDColor };
}

/** Toggle the 4D projection's camera-depth fade — see
 * `AppState.fourDDepthFade`. */
export function setFourDDepthFade(
  state: AppState,
  fourDDepthFade: boolean,
): AppState {
  return { ...state, fourDDepthFade };
}

/**
 * Set the color-contrast exponent, clamped to a sane range. Reshapes the
 * height/radius/position color modes' normalized-coordinate mapping (see
 * `color.ts`'s `buildColors`); meaningless for `"transform"`/`"uniform"`, but
 * stored regardless so it's ready the moment the user switches back to a
 * mode it applies to.
 */
export function setColorGamma(state: AppState, colorGamma: number): AppState {
  return { ...state, colorGamma: clampToSpec(PARAM.colorGamma, colorGamma) };
}

/** The first primary Custom selection seeds the ramp shared by all renderers.
 * Leave dormant stops and absent fields untouched on every other switch. */
function primaryPaletteSeed(
  state: AppState,
  selected: PaletteSelection,
  previous: PaletteSelection,
): Pick<AppState, "customPalette"> {
  return selected === CUSTOM_PALETTE_ID && state.customPalette === undefined
    ? { customPalette: seedRamp(previous) }
    : {};
}

/**
 * Set the height/radius ramps' gradient palette. Not clamped — it
 * is an enum (see `palette.ts`), and the UI only offers valid ids
 * (persistence validates untrusted input in `decodeScene`). Recolors the
 * live cloud over the cached run — never a regenerate (see `main.ts`).
 *
 * A fresh switch TO {@link CUSTOM_PALETTE_ID} — `customPalette` not yet set
 * — seeds it from the palette being REPLACED (the previous `rampPaletteId`),
 * via `palette-ramp.ts`'s {@link seedRamp}, exactly like
 * {@link setFlamePaletteId} / {@link setSolidPaletteId}. Picking a preset
 * id, or re-picking Custom when a payload already exists, leaves
 * `customPalette` untouched.
 */
export function setRampPaletteId(
  state: AppState,
  paletteId: PaletteSelection,
): AppState {
  return {
    ...state,
    rampPaletteId: paletteId,
    ...primaryPaletteSeed(state, paletteId, state.rampPaletteId),
  };
}

/**
 * Set the position color mode's axis colors. Setting the exact
 * legacy identity (see `color.ts`'s `LEGACY_POSITION_AXIS_COLORS`)
 * normalizes back to `undefined` — "absent = legacy" stays the one
 * discriminator, the encoded scene keeps its short URL, and the legacy
 * render path stays byte-identical (the custom blend at the identity is
 * numerically identical anyway). Like `setColorMode`, never clamped:
 * the UI's `<input type="color">` can only produce valid channels, and
 * persistence validates untrusted input in `decodeScene`.
 */
export function setPositionAxisColors(
  state: AppState,
  colors: PositionAxisColors,
): AppState {
  return {
    ...state,
    positionAxisColors: isLegacyPositionAxisColors(colors) ? undefined : colors,
  };
}

export function setRenderStyle(
  state: AppState,
  renderStyle: RenderStyle,
): AppState {
  return { ...state, renderStyle };
}

/** Toggle the balloon echo. Session-only, like
 * `setAdaptiveResolution`. */
export function setBalloonEcho(
  state: AppState,
  balloonEcho: boolean,
): AppState {
  return { ...state, balloonEcho };
}

/** Set the balloon echo's normalized radius, clamped to
 * `PARAM`.balloonRadius's range. */
export function setBalloonRadius(
  state: AppState,
  balloonRadius: number,
): AppState {
  return {
    ...state,
    balloonRadius: clampToSpec(PARAM.balloonRadius, balloonRadius),
  };
}

/**
 * Select the shared balloon palette without touching any primary-fractal
 * palette selection or its `AppState.customPalette` payload. A first
 * switch to Custom seeds the balloon's own slot from the built-in gradient
 * being replaced. Inherit has no single gradient to sample — its color source
 * differs by renderer — so that transition deliberately seeds Spectrum, the
 * app's established total-function fallback for a palette with no LUT.
 */
export function setBalloonPaletteId(
  state: AppState,
  balloonPaletteId: BalloonPaletteSelection,
): AppState {
  const seedFrom: PaletteSelection =
    state.balloonPaletteId === BALLOON_PALETTE_INHERIT
      ? DEFAULT_FLAME_PALETTE
      : state.balloonPaletteId;
  return {
    ...state,
    balloonPaletteId,
    ...(balloonPaletteId === CUSTOM_PALETTE_ID &&
    state.balloonCustomPalette === undefined
      ? { balloonCustomPalette: seedRamp(seedFrom) }
      : {}),
  };
}

/**
 * Replace only the balloon's Custom gradient, applying the same validation
 * as the primary {@link setCustomPalette}. Invalid input is a no-op.
 */
export function setBalloonCustomPalette(
  state: AppState,
  ramp: RampPalette,
): AppState {
  const cleaned = sanitizeRamp(ramp);
  return cleaned === null ? state : { ...state, balloonCustomPalette: cleaned };
}

/**
 * Set the balloon tint color — see `AppState.balloonTint`.
 * Strict, like {@link setFogTint}: this reducer's own input IS the raw
 * string, so it is the validation boundary rather than a caller upstream of
 * it. Normalizes to lowercase; a string that doesn't match `#rrggbb`
 * (case-insensitive) leaves state unchanged, mirroring `decodeScene`'s own
 * quiet-reject contract for a malformed value one layer out.
 */
export function setBalloonTint(state: AppState, balloonTint: string): AppState {
  if (!/^#[0-9a-f]{6}$/i.test(balloonTint)) return state;
  return { ...state, balloonTint: balloonTint.toLowerCase() };
}

/**
 * Set the balloon tint's blend strength, clamped to
 * `PARAM`.balloonTintStrength's range — see
 * `AppState.balloonTintStrength` for what `0`/`1` mean.
 */
export function setBalloonTintStrength(
  state: AppState,
  balloonTintStrength: number,
): AppState {
  return {
    ...state,
    balloonTintStrength: clampToSpec(
      PARAM.balloonTintStrength,
      balloonTintStrength,
    ),
  };
}

/**
 * Set the flame render's structural-coloring palette. Not clamped — it is an
 * enum (see `palette.ts`), and the UI only offers valid ids (persistence
 * validates untrusted input in `decodeScene`). Restarts accumulation in the
 * worker when it changes; see `main.ts`.
 *
 * A fresh switch TO {@link CUSTOM_PALETTE_ID} — `customPalette` not
 * yet set — seeds it from the palette being REPLACED (the previous
 * `flame.paletteId`), via `palette-ramp.ts`'s {@link seedRamp}, so Custom
 * starts as a tweakable copy of the look the user was just seeing. Picking a
 * preset id, or re-picking Custom when a payload already exists, leaves
 * `customPalette` untouched — selecting a palette must never clear the one
 * authored-gradient slot.
 */
export function setFlamePaletteId(
  state: AppState,
  paletteId: PaletteSelection,
): AppState {
  return {
    ...state,
    flame: { ...state.flame, paletteId },
    ...primaryPaletteSeed(state, paletteId, state.flame.paletteId),
  };
}

/**
 * Set the solid render's structural-coloring palette. Not clamped — it is an
 * enum (see `palette.ts`), and the UI only offers valid ids (persistence
 * validates untrusted input in `decodeScene`). Restarts accumulation in the
 * worker when it changes; see `main.ts`.
 *
 * A fresh switch TO {@link CUSTOM_PALETTE_ID} — `customPalette` not
 * yet set — seeds it from the palette being REPLACED (the previous
 * `solid.paletteId`), via `palette-ramp.ts`'s {@link seedRamp}, exactly like
 * {@link setFlamePaletteId}. Picking a preset id, or re-picking Custom when a
 * payload already exists, leaves `customPalette` untouched.
 */
export function setSolidPaletteId(
  state: AppState,
  paletteId: PaletteSelection,
): AppState {
  return {
    ...state,
    solid: { ...state.solid, paletteId },
    ...primaryPaletteSeed(state, paletteId, state.solid.paletteId),
  };
}

/**
 * Set the surface render's structural-coloring palette (shares
 * the flame render's `PaletteSelection` union — see `palette.ts`). Not
 * clamped — it is an enum, and the UI only offers valid ids (persistence
 * validates untrusted input in `decodeScene`). Live-reactive, unlike
 * {@link setFlamePaletteId}/{@link setSolidPaletteId}: the surface tracer
 * has no accumulation for the old palette to be baked into, so nothing
 * restarts.
 *
 * A fresh switch TO {@link CUSTOM_PALETTE_ID} — `customPalette` not
 * yet set — seeds it from the palette being REPLACED (the previous
 * `surface.paletteId`), via `palette-ramp.ts`'s {@link seedRamp}, exactly
 * like {@link setFlamePaletteId}/{@link setSolidPaletteId}. Picking a preset
 * id, or re-picking Custom when a payload already exists, leaves
 * `customPalette` untouched.
 */
export function setSurfacePaletteId(
  state: AppState,
  paletteId: PaletteSelection,
): AppState {
  return {
    ...state,
    surface: { ...state.surface, paletteId },
    ...primaryPaletteSeed(state, paletteId, state.surface.paletteId),
  };
}

/**
 * Replace the user-authored gradient with a ramp — every editor operation
 * (seed, paste, image sample, adjust, reverse, range fill, blend) funnels
 * through this one reducer with its whole new ramp. Never throws: an entry
 * count outside [2, MAX_RAMP_ENTRIES] or a non-finite channel returns
 * `state` unchanged (the editor never sends either); every channel is
 * clamped to `[0, 1]`. Deliberately leaves all five primary palette
 * selections untouched — editing the shared slot is live only for consumers
 * currently set to Custom and remains dormant for the others. `persist.ts`
 * re-validates untrusted (URL-hash-decoded) data separately.
 */
export function setCustomPalette(state: AppState, ramp: RampPalette): AppState {
  const cleaned = sanitizeRamp(ramp);
  return cleaned === null ? state : { ...state, customPalette: cleaned };
}

/** Shared live-editor validation for the primary and balloon custom slots:
 * the entry count within [2, MAX_RAMP_ENTRIES] (the wire's own bounds),
 * every channel finite and clamped to [0, 1], the entries copied, and the
 * blend flag kept only when it is the one non-classic value. `null` rejects. */
function sanitizeRamp(ramp: RampPalette): RampPalette | null {
  const { entries } = ramp;
  if (entries.length < MIN_CUSTOM_PALETTE_STOPS) return null;
  if (entries.length > MAX_RAMP_ENTRIES) return null;
  if (entries.some((stop) => stop.some((channel) => !Number.isFinite(channel))))
    return null;
  const cleaned: RgbStop[] = entries.map(([r, g, b]): RgbStop => [
    clamp(r, 0, 1),
    clamp(g, 0, 1),
    clamp(b, 0, 1),
  ]);
  return ramp.blend === "linear"
    ? { kind: "ramp", entries: cleaned, blend: "linear" }
    : { kind: "ramp", entries: cleaned };
}

/**
 * Resolve the balloon-only gradient for renderer consumers. `null` is the
 * explicit Inherit signal; every concrete selection resolves through the
 * balloon's independent Custom slot and can be passed directly to the shared
 * palette LUT builders.
 */
export function resolveBalloonPalette(state: AppState): PaletteSpec | null {
  return state.balloonPaletteId === BALLOON_PALETTE_INHERIT
    ? null
    : resolvePalette(state.balloonPaletteId, state.balloonCustomPalette);
}

/**
 * Resolve the generated Flame backdrop's own authored palette. Unlike
 * `on-screen.ts`'s `activeScenePalette`, this never follows the renderer in
 * front of the backdrop: a points renderer whose ramp is `"legacy"` must not
 * force the decorative flame back to per-transform coloring. An absent field
 * is the persisted-default shorthand for `DEFAULT_FLAME_PALETTE`.
 */
export function resolveFlameBackdropPalette(state: AppState): PaletteSpec {
  return resolvePalette(
    state.background.flamePaletteId ?? DEFAULT_FLAME_PALETTE,
    state.customPalette,
  );
}

/**
 * Replace the custom backdrop's authored gradient — both color
 * pickers funnel through this one reducer with the whole new stop pair.
 * Never clamped: the UI's `<input type="color">` → `hexToRgb` path can only
 * produce valid 0..1 channels (the {@link setPositionAxisColors} contract),
 * and persistence re-validates untrusted input in `decodeScene`. Leaves
 * `mode` untouched — the pickers are only reachable while Custom is
 * selected, and an edit to the slot while it isn't selected is inert but
 * stored, like any other render-settings edit.
 */
export function setBackgroundCustom(
  state: AppState,
  custom: BackgroundGradient,
): AppState {
  return { ...state, background: { ...state.background, custom } };
}

/**
 * Set the backdrop's gradient SHAPE — orthogonal to `mode` (see
 * {@link BackgroundParams.shape}). Not clamped, same enum discipline as
 * `on-screen.ts`'s `setBackgroundMode` (`background-shape.ts`'s `BACKGROUND_SHAPES`;
 * persistence validates untrusted input). Leaves `mode`/`custom` untouched.
 */
export function setBackgroundShape(
  state: AppState,
  shape: BackgroundShape,
): AppState {
  return { ...state, background: { ...state.background, shape } };
}

/**
 * Set the generated Flame backdrop's structural-coloring palette. The value
 * remains authored when another background mode is selected. A first switch
 * to Custom seeds the app's shared custom-gradient slot from the backdrop
 * palette being replaced, matching the full Flame/Solid palette controls.
 */
export function setBackgroundFlamePaletteId(
  state: AppState,
  flamePaletteId: PaletteSelection,
): AppState {
  const previous = state.background.flamePaletteId ?? DEFAULT_FLAME_PALETTE;
  return {
    ...state,
    background: { ...state.background, flamePaletteId },
    ...primaryPaletteSeed(state, flamePaletteId, previous),
  };
}

/**
 * Set the glow render's manual brightness override, clamped to a sane range.
 * Multiplies the density-adaptive auto-exposure every frame (see
 * `main.ts`'s `animate` and `exposure.ts`'s `glowExposure`) rather than
 * replacing it, so the auto-exposure's coarse density compensation and this
 * slider's fine manual control combine.
 */
export function setGlowBrightness(
  state: AppState,
  glowBrightness: number,
): AppState {
  return {
    ...state,
    glowBrightness: clampToSpec(PARAM.glowBrightness, glowBrightness),
  };
}

/**
 * Set the depth-fog density multiplier, clamped to
 * `PARAM`.fogDensity's range — see `AppState.fogDensity` for
 * what `0`/`1` mean.
 */
export function setFogDensity(state: AppState, fogDensity: number): AppState {
  return {
    ...state,
    fogDensity: clampToSpec(PARAM.fogDensity, fogDensity),
  };
}

/**
 * Set the fog tint color — see `AppState.fogTint`. Strict,
 * unlike `setPositionAxisColors`/`setBackgroundCustom` (which trust an
 * already-parsed `<input type="color">` → `hexToRgb` value): this reducer's
 * own input IS the raw string, so it is the validation boundary rather than
 * a caller upstream of it. Normalizes to lowercase; a string that doesn't
 * match `#rrggbb` (case-insensitive) leaves state unchanged, mirroring
 * `decodeScene`'s own quiet-reject contract for a malformed value one layer
 * out.
 */
export function setFogTint(state: AppState, fogTint: string): AppState {
  if (!/^#[0-9a-f]{6}$/i.test(fogTint)) return state;
  return { ...state, fogTint: fogTint.toLowerCase() };
}

/**
 * Set the fog tint's blend strength, clamped to
 * `PARAM`.fogTintStrength's range — see `AppState.fogTintStrength`
 * for what `0`/`1` mean.
 */
export function setFogTintStrength(
  state: AppState,
  fogTintStrength: number,
): AppState {
  return {
    ...state,
    fogTintStrength: clampToSpec(PARAM.fogTintStrength, fogTintStrength),
  };
}

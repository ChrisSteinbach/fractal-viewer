/** Shared and balloon palettes, background, position colors, fog and glow. */
import {
  type AppState,
  type RenderStyle,
  type BalloonPaletteSelection,
  BALLOON_PALETTE_INHERIT,
} from "./state-model";
import type { ColorMode, FourDColorMode, Vec3 } from "../fractal/types";
import { clampToSpec, PARAM, DEFAULT_FLAME_PALETTE } from "./state-params";
import {
  type PaletteSelection,
  CUSTOM_PALETTE_ID,
  type RampPalette,
  MIN_CUSTOM_PALETTE_STOPS,
  MAX_RAMP_ENTRIES,
  type RgbStop,
  type PaletteSpec,
  resolvePalette,
} from "../fractal/palette";
import { seedRamp } from "../fractal/palette-ramp";
import {
  type PositionAxisColors,
  isLegacyPositionAxisColors,
} from "../fractal/color";
import { clamp } from "../fractal/vec";
import { glassForwardCore } from "./surface-eligibility";
import {
  type BackgroundGradient,
  resolveBackground,
  autoFloorAlbedo,
  stopFloorAlbedo,
  DARK_GRADIENT,
  HAZE_GRADIENT,
  type BackgroundMode,
  type BackgroundShape,
} from "./background";

export function setColorMode(state: AppState, colorMode: ColorMode): AppState {
  return { ...state, colorMode };
}

/**
 * Set how the 4D projection colors points. Not clamped — it is an
 * enum (see `fractal/types.ts`'s `FourDColorMode`), and the UI only offers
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
 * The palette the `"auto"` backdrop tracks: the ACTIVE render's
 * own palette select — the flame/solid/surface `paletteId` while that
 * render is showing, else the explorer's `AppState.rampPaletteId`.
 * Deliberately COARSE: it reads only `AppState.renderMode`, never the
 * color mode / color source that decides whether the palette is visible in
 * the current frame, so the backdrop has one stable answer per render mode
 * instead of re-deriving on every color-mode flip. (The explorer's default
 * ramp is `"legacy"` — no gradient — so a fresh scene's auto backdrop is
 * the dark ground until a palette actually enters the picture.)
 *
 * Glass shows two of those selects, so there the color source decides: one
 * that samples Surface's palette brings that palette, and every other keeps
 * the explorer's ramp. The look decides nothing, so the sky stays as it is
 * when Clear glass turns Colored.
 */
export function activeScenePalette(state: AppState): PaletteSpec {
  const id =
    state.renderMode === "flame"
      ? state.flame.paletteId
      : state.renderMode === "solid"
        ? state.solid.paletteId
        : state.renderMode === "surface" || glassSamplesSurfacePalette(state)
          ? state.surface.paletteId
          : state.rampPaletteId;
  return resolvePalette(id, state.customPalette);
}

/** Whether Surface's palette colors the glass, in 3D and 4D: a formula takes
 * Surface's own color source, and points may take one of its orbit sources. */
function glassSamplesSurfacePalette(state: AppState): boolean {
  if (state.renderMode !== "glass") return false;
  const formula =
    state.sphereInversion ??
    state.mengerTwist ??
    state.sphairahedron ??
    glassForwardCore(state);
  const source = formula ? state.surface.colorSource : state.glass?.colorSource;
  return (
    source === "palette" ||
    source === "rings" ||
    source === "sheets" ||
    source === "shapeTrap"
  );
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
 * {@link activeScenePalette}, this never follows the renderer currently in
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
 * The one state-aware gradient/placeholder backdrop resolution:
 * `resolveBackground`
 * with the {@link activeScenePalette} supplied, so `"auto"` derives from
 * what the scene is actually showing. Every consumer that holds an
 * `AppState` resolves through THIS (main.ts's pushes, the
 * custom-slot seeding below); the palette-less `resolveBackground` overload
 * stays only for callers with no state in hand. In `"flame"` mode this is the
 * dark placeholder, not the generated bitmap (which is transient render
 * state).
 */
export function resolveSceneBackground(state: AppState): BackgroundGradient {
  return resolveBackground(state.background, activeScenePalette(state));
}

/**
 * The presentation floor's palette tie — the albedo the floor's neutral
 * grey takes while the backdrop ON SCREEN can supply one, `null` (stay
 * neutral) otherwise. The tie is OPT-IN per floor: `mode`'s own
 * `floorPaletteTie` flag must be authored (`true`), so a document that
 * never checked the box renders the neutral grey under every backdrop.
 * WHAT TIES FOLLOWS WHAT IS ACTUALLY ON SCREEN, `source` being main.ts's
 * `liveBackgroundSource`: in `"flame"` mode a delivered Flame echo image
 * ties to its own authored palette ({@link resolveFlameBackdropPalette}),
 * an `"auto"` gradient ties to the active render's palette
 * ({@link activeScenePalette}), and the STATIC backdrops tie to the bottom
 * stop they themselves render — `"dark"`/`"haze"`'s authored pair
 * (a subtle cool cast; the stops are near-neutral) and `"custom"`'s
 * authored gradient. The one state that stays neutral is a `"flame"` mode
 * still showing its dark placeholder (`source === "gradient"`): a loading
 * state, not an authored choice, so the tie waits for the real echo rather
 * than flashing a dark-tinted floor before the palette-tinted one. The
 * curve is `background.ts`'s {@link autoFloorAlbedo} / {@link stopFloorAlbedo};
 * the derived value is session-only, never persisted — the document keeps
 * the mode, the flag and the palette ids it already carries, and the tie
 * re-derives from them on every load exactly like the `"auto"` backdrop's
 * own stops.
 */
export function resolveFloorPaletteAlbedo(
  state: AppState,
  source: "gradient" | "flame",
  mode: "solid" | "surface",
): Vec3 | null {
  const tie = mode === "solid" ? state.solid : state.surface;
  if (!tie.floorPaletteTie) return null;
  if (state.background.mode === "flame" && source === "flame") {
    return autoFloorAlbedo(resolveFlameBackdropPalette(state));
  }
  if (state.background.mode === "auto") {
    return autoFloorAlbedo(activeScenePalette(state));
  }
  if (state.background.mode === "dark") {
    return stopFloorAlbedo(DARK_GRADIENT.bottom);
  }
  if (state.background.mode === "haze") {
    return stopFloorAlbedo(HAZE_GRADIENT.bottom);
  }
  if (state.background.mode === "custom" && state.background.custom) {
    return stopFloorAlbedo(state.background.custom.bottom);
  }
  return null;
}

/**
 * Set which backdrop the scene renders — see
 * `AppState.background`. Not clamped — it is an enum (see
 * `background.ts`'s `BACKGROUND_MODES`), and the UI only offers valid values
 * (persistence validates untrusted input in `decodeScene`), like
 * {@link setRenderStyle}.
 *
 * A fresh switch TO `"custom"` — no authored gradient yet — seeds the custom
 * slot from the backdrop being REPLACED (the resolved stops of the previous
 * mode, an `"auto"` predecessor's derived stops included), so
 * Custom starts as a tweakable copy of the current look: the exact
 * {@link setFlamePaletteId}/`seedRamp` discipline, applied to the
 * backdrop. Picking a built-in or generated mode, or re-picking Custom when a
 * payload already exists, leaves the authored slot untouched — selecting a
 * backdrop must never clear authored colors. Since a generated image is not a
 * two-stop gradient, switching from Flame to a never-authored Custom slot
 * seeds the dark placeholder returned by {@link resolveSceneBackground}.
 */
export function setBackgroundMode(
  state: AppState,
  mode: BackgroundMode,
): AppState {
  const seed =
    mode === "custom" && state.background.custom === undefined
      ? { custom: resolveSceneBackground(state) }
      : {};
  return { ...state, background: { ...state.background, mode, ...seed } };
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
 * {@link setBackgroundMode} (`background-shape.ts`'s `BACKGROUND_SHAPES`;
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

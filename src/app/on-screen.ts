/**
 * What the renderer in front shows of the document: which palette, which
 * backdrop, and whether it is a 4D scene.
 *
 * This stands above the settings (`state-*.ts`), because the answer depends on what
 * a renderer can draw: Glass takes Surface's palette and dimension for a scene
 * that it draws from its formula. The settings themselves know no renderer.
 */
import { resolvePalette } from "../look/palette";
import type { PaletteSpec } from "../look/palette";
import { scenePartsAreNonFlat } from "../shape/scene-dimension";
import type { Vec3 } from "../shape/vec";
import {
  autoFloorAlbedo,
  DARK_GRADIENT,
  HAZE_GRADIENT,
  resolveBackground,
  stopFloorAlbedo,
} from "../look/background";
import type { BackgroundGradient, BackgroundMode } from "../look/background";
import { resolveFlameBackdropPalette } from "./state-look";
import { sceneIsNonFlat, systemIsNonFlat } from "./state-view";
import type { AppState } from "./state-model";
import { glassForwardCore } from "./surface-eligibility";

/** The active renderer's dimensionality for View controls and the legend.
 * Surface, Points and Glass all read the scene's subject. Points and rounded
 * Glass also draw the point lift when the subject is a transform system. */
export function displayedIsNonFlat(state: AppState): boolean {
  if (state.renderMode === "surface") return sceneIsNonFlat(state);
  if (
    state.renderMode === "glass" &&
    !state.sphereInversion &&
    !state.mengerTwist &&
    !state.sphairahedron
  ) {
    const formula = glassForwardCore(state);
    if (formula) return formula === "escape4";
  }
  if (state.renderMode === "points" || state.renderMode === "glass") {
    return scenePartsAreNonFlat(
      state.transforms,
      state.finalTransform ?? null,
      state.symmetry,
      state.depthLift,
      state.sphereInversion,
      state.mengerTwist,
      state.sphairahedron,
    );
  }
  return systemIsNonFlat(state);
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
 * `setRenderStyle`.
 *
 * A fresh switch TO `"custom"` — no authored gradient yet — seeds the custom
 * slot from the backdrop being REPLACED (the resolved stops of the previous
 * mode, an `"auto"` predecessor's derived stops included), so
 * Custom starts as a tweakable copy of the current look: the exact
 * `setFlamePaletteId`/`seedRamp` discipline, applied to the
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

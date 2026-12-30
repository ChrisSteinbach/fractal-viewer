/** Shared palette resolution, renderer color inputs and live color effects. */
import {
  buildColorModeLUT,
  colorModeUsesRampPalette,
  fourDColorModeUsesRampPalette,
} from "../fractal/color";
import type { RenderColorInputs } from "../fractal/color";
import {
  buildPaletteLUT,
  CUSTOM_PALETTE_ID,
  resolvePalette,
} from "../fractal/palette";
import { DEFAULT_SOLID_PALETTE } from "./state-params";
import { resolveBalloonPalette } from "./state-look";
import type { AppState } from "./state-model";
import type { SurfaceColorSource } from "./surface-params";
import type { ControlSceneEffects, ControlEffects } from "./control-spec-core";

/** One definition of the Surface sources that sample `surface.paletteId`.
 * Shared by LUT construction and the bespoke Custom-stop effect in main.ts so
 * adding a source cannot leave a live Surface session with a stale LUT. */
export function surfaceColorSourceUsesOwnPalette(
  source: SurfaceColorSource,
): boolean {
  return (
    source === "palette" ||
    source === "rings" ||
    source === "sheets" ||
    source === "shapeTrap"
  );
}

/**
 * The surface tracer's color LUT for whichever `colorSource` needs
 * one — pure so a starting session (surface-session.ts) and the
 * `surfaceColorSource`/`surfacePalette` effects can rebuild it without
 * touching Three.js. `null` for `"transform"`, which has no LUT at all: the
 * tracer reads each slot's own `uMapColor` instead (see
 * `surface-material.ts`).
 *
 * `"palette"`, `"rings"`, `"sheets"`, and `"shapeTrap"` are the Surface
 * sources that sample its own palette selection. The trap-derived sources
 * read different coordinates off the same descent/forward-orbit hit info, but
 * all resolve
 * `state.surface.paletteId` through the shared custom-palette bridge
 * ({@link resolvePalette}), exactly like the flame/solid palette effects. {@link buildPaletteLUT} returns `null` only for the `"legacy"`
 * sentinel (see `palette.ts`) — a value the surface palette `<select>` never
 * actually offers (its options mirror `solidPalette`'s minus `"legacy"`),
 * but a decoded/shared scene could still carry one; falling back to
 * {@link DEFAULT_SOLID_PALETTE} (the surface render's own default, reused
 * from the solid render rather than redeclared) keeps this function honest
 * for that case, and a hard-coded white LUT is the last-resort guarantee
 * this never returns `null` for a source that needs one.
 *
 * `"height"`/`"radius"` reuse the explorer's ONE ramp definition
 * ({@link buildColorModeLUT}), gamma included — the same ramp the panel
 * legend and the solid render's `"legacy"`-palette path already share.
 */
export function surfaceColorLUT(state: AppState): Float32Array | null {
  return surfaceColorLUTFor(state, state.surface.colorSource);
}

/** {@link surfaceColorLUT} for a named source: the table Surface would use
 * if that source were selected. Glass's map scenes name their own. */
export function surfaceColorLUTFor(
  state: AppState,
  colorSource: SurfaceColorSource,
): Float32Array | null {
  if (colorSource === "transform") return null;
  if (colorSource === "height" || colorSource === "radius") {
    return buildColorModeLUT(
      colorSource,
      state.colorGamma,
      resolvePalette(state.rampPaletteId, state.customPalette),
    );
  }
  if (!surfaceColorSourceUsesOwnPalette(colorSource)) return null;
  // Own-palette sources: an orbit/shape-trap-derived coordinate through the
  // Surface renderer's user-selected palette.
  const lut =
    buildPaletteLUT(
      resolvePalette(state.surface.paletteId, state.customPalette),
    ) ??
    buildPaletteLUT(resolvePalette(DEFAULT_SOLID_PALETTE, state.customPalette));
  if (lut) return lut;
  // Unreachable in practice (DEFAULT_SOLID_PALETTE names a real gradient,
  // never "legacy"), but buildPaletteLUT's own signature admits null, so
  // this keeps the function total: never null for a LUT-needing source.
  return new Float32Array(256 * 3).fill(1);
}

/** Resolve the one document-level color-input object sent atomically to both
 * accumulation workers. Palette ids never cross the protocol: Custom carries
 * its stops, matching the start-command contract. */
export function renderColorInputs(state: AppState): RenderColorInputs {
  const rampPalette = resolvePalette(state.rampPaletteId, state.customPalette);
  return {
    flat: {
      colorMode: state.colorMode,
      colorGamma: state.colorGamma,
      rampPalette,
      positionAxisColors: state.positionAxisColors,
    },
    fourD: {
      colorMode: state.fourDColor,
      colorGamma: state.colorGamma,
      rampPalette,
      positionAxisColors: state.positionAxisColors,
    },
  };
}

/** Which cached Points color path an authored edit changes. Each method is a
 * cheap no-op outside its own dimension, so `"both"` safely handles the one
 * shared ramp selection. */
/** Shared capabilities of the scalar and whole-value color controls. */
export type ColorEffects = Pick<
  ControlEffects,
  | "postFlame"
  | "postVoxel"
  | "recolor"
  | "applyFourDColor"
  | "trackAutoBackground"
  | "restartSurfaceRender"
  | "restartFlameRender"
  | "applyBackground"
> & {
  scene: Pick<
    ControlSceneEffects,
    "setBalloonPalette" | "setFogTint" | "setBalloonTint"
  > & {
    surface: Pick<ControlSceneEffects["surface"], "setSurfaceColorLUT">;
  };
};

type PointsColorEffect = "flat" | "fourD" | "both" | "none";

/**
 * One coordinator for the shared Scene / Look color inputs. It keeps the
 * cached Points color buffers current, atomically stages both workers (their
 * handlers own effective-legacy restart decisions), optionally refreshes the
 * Surface height/radius LUT, and preserves the ramp palette's backdrop link.
 * Bespoke axis/custom editors call this same function from color-editor.ts so they
 * cannot drift from the table-driven scalar controls.
 */
export function applyRenderColorInputEffects(
  state: AppState,
  fx: ColorEffects,
  options: {
    readonly points?: PointsColorEffect;
    readonly surfaceRamp?: boolean;
    readonly trackAutoBackground?: boolean;
  } = {},
): void {
  const points = options.points ?? "none";
  if (points === "flat" || points === "both") fx.recolor();
  if (points === "fourD" || points === "both") fx.applyFourDColor();

  const inputs = renderColorInputs(state);
  fx.postFlame({ type: "setColorInputs", inputs });
  fx.postVoxel({ type: "setColorInputs", inputs });

  if (
    options.surfaceRamp === true &&
    (state.surface.colorSource === "height" ||
      state.surface.colorSource === "radius")
  ) {
    const lut = surfaceColorLUT(state);
    if (lut) fx.scene.surface.setSurfaceColorLUT(lut);
  }
  if (options.trackAutoBackground === true) fx.trackAutoBackground();
}

/** Apply one edit to the shared Custom slot in command order. Structural
 * palette consumers restart first; the atomic ramp command then stages under
 * that override instead of causing a duplicate accumulation restart. */
export function applyPrimaryCustomPaletteEffects(
  state: AppState,
  fx: ColorEffects,
): void {
  const palette = resolvePalette(CUSTOM_PALETTE_ID, state.customPalette);
  if (state.flame.paletteId === CUSTOM_PALETTE_ID)
    fx.postFlame({ type: "setPalette", palette });
  if (state.solid.paletteId === CUSTOM_PALETTE_ID)
    fx.postVoxel({ type: "setPalette", palette });

  if (
    surfaceColorSourceUsesOwnPalette(state.surface.colorSource) &&
    state.surface.paletteId === CUSTOM_PALETTE_ID
  ) {
    const lut = surfaceColorLUT(state);
    if (lut) fx.scene.surface.setSurfaceColorLUT(lut);
  }

  if (state.rampPaletteId === CUSTOM_PALETTE_ID) {
    const flat = colorModeUsesRampPalette(state.colorMode);
    const fourD = fourDColorModeUsesRampPalette(state.fourDColor);
    applyRenderColorInputEffects(state, fx, {
      points: flat && fourD ? "both" : flat ? "flat" : fourD ? "fourD" : "none",
      surfaceRamp: true,
    });
  }
  fx.trackAutoBackground();
}

/**
 * Push the settled balloon palette to the active renderer that consumes it.
 * The document remains editable while the balloon is off, but that state is
 * inert until a later enable rebuilds the active arm from current state.
 * Points/Solid update live, Flame owns its accumulation restart inside the
 * worker command, and Surface re-enters its progressive session.
 *
 * Exported for the bespoke balloon Custom editor in color-editor.ts, whose stop-list
 * callback uses the same effect as the one scalar palette select.
 */
export function applyBalloonPaletteEffects(
  state: AppState,
  fx: ColorEffects,
  // An exact Glass session also uses Surface. The editor knows which is live.
  surfaceActive = state.renderMode === "surface",
): void {
  if (!state.balloonEcho) return;

  const palette = applyBalloonPaletteToScene(state, fx);
  if (state.renderMode === "flame") {
    fx.postFlame(
      palette === null
        ? { type: "setBalloonPalette" }
        : { type: "setBalloonPalette", palette },
    );
  } else if (surfaceActive) fx.restartSurfaceRender();
}

/** Install the document choice in the persistent Points/Solid/Surface scene.
 * Also used when enabling a palette authored while Balloon was off. */
export function applyBalloonPaletteToScene(
  state: AppState,
  fx: ColorEffects,
): ReturnType<typeof resolveBalloonPalette> {
  const palette = resolveBalloonPalette(state);
  fx.scene.setBalloonPalette(
    palette === null ? null : buildPaletteLUT(palette),
  );
  return palette;
}

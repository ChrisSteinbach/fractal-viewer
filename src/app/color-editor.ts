/** Whole-value color inputs share the scalar controls' renderer effects.
 * EditSession owns burst history. The primary and Balloon ramps stay independent. */
import type { PositionAxisColors } from "../fractal/color";
import { CUSTOM_PALETTE_ID, type RampPalette } from "../fractal/palette";
import type { BackgroundGradient } from "./background";
import { hexToRgb01 } from "../fractal/color";
import {
  applyPrimaryCustomPaletteEffects,
  applyRenderColorInputEffects,
  applyBalloonPaletteEffects,
  type ColorEffects,
} from "./control-spec-color";
import {
  setBalloonTint,
  setBackgroundCustom,
  setBalloonCustomPalette,
  setCustomPalette,
  setPositionAxisColors,
  setFogTint,
} from "./state-look";
import type { AppState } from "./state-model";

export interface ColorHandlers {
  /** The ramp editor changed the shared custom palette — `ramp` is the
   * whole new ramp, ready for `setCustomPalette`. */
  onCustomPalette: (ramp: RampPalette) => void;
  /** The Balloon ramp editor changed its independent ramp. This must never
   * route through {@link onCustomPalette}: the primary and balloon Custom
   * slots are separate document content. */
  onBalloonCustomPalette: (ramp: RampPalette) => void;
  /** The position mode's axis-color pickers changed — `colors` is the full
   * x/y/z triple as parsed from the three inputs; the Reset button sends the
   * exact legacy identity (the reducer normalizes it to absent). */
  onPositionAxisColors: (colors: PositionAxisColors) => void;
  /** The custom backdrop's top/bottom pickers changed — `custom` is the
   * full stop pair as parsed from the two inputs, ready for
   * `setBackgroundCustom`. Only reachable while the Background select sits
   * on Custom (the row is hidden otherwise). */
  onBackgroundCustom: (custom: BackgroundGradient) => void;
  /** The fog tint color picker changed — `hex` is the input's raw
   * `#rrggbb` value, ready for `setFogTint` (the reducer, not this
   * callback, is the validation boundary). The strength half of the pair
   * is table-driven (see control-spec.ts's `fogTintStrength` entry); this
   * callback only carries the bespoke color picker, like
   * `onBackgroundCustom` above. */
  onFogTint: (hex: string) => void;
  /** A balloon tint color picker changed — `hex` is the input's raw
   * `#rrggbb` value, ready for `setBalloonTint` (the reducer, not this
   * callback, is the validation boundary). ONE handler serves the Points,
   * Flame, Solid, and Surface pickers — one state field seen from four render modes,
   * exactly like `onFogTint` above. The strength half of the pair is
   * table-driven by each panel's scalar entry in control-spec.ts. */
  onBalloonTint: (hex: string) => void;
}
export interface ColorEditorDeps {
  state(): AppState;
  replace(next: AppState): void;
  stopShows(): void;
  beginEdit(): void;
  ui: { updateLabels(state: AppState): void };
  effects: ColorEffects;
  surfaceActive(): boolean;
}

export function createColorEditor(app: ColorEditorDeps): ColorHandlers {
  const fx = app.effects;
  function edit(reduce: (state: AppState) => AppState) {
    app.stopShows();
    app.beginEdit();
    const state = reduce(app.state());
    app.replace(state);
    app.ui.updateLabels(state);
    return state;
  }
  return {
    onCustomPalette(ramp) {
      applyPrimaryCustomPaletteEffects(
        edit((s) => setCustomPalette(s, ramp)),
        fx,
      );
    },
    onBalloonCustomPalette(ramp) {
      const state = edit((s) => setBalloonCustomPalette(s, ramp));
      if (state.balloonPaletteId === CUSTOM_PALETTE_ID)
        applyBalloonPaletteEffects(state, fx, app.surfaceActive());
    },
    onPositionAxisColors(colors) {
      const state = edit((s) => setPositionAxisColors(s, colors));
      const flat = state.colorMode === "position";
      const fourD = state.fourDColor === "position";
      applyRenderColorInputEffects(state, fx, {
        points:
          flat && fourD ? "both" : flat ? "flat" : fourD ? "fourD" : "none",
      });
    },
    onBackgroundCustom(custom) {
      edit((s) => setBackgroundCustom(s, custom));
      fx.applyBackground();
    },
    onFogTint(hex) {
      const state = edit((s) => setFogTint(s, hex));
      fx.scene.setFogTint(hexToRgb01(state.fogTint), state.fogTintStrength);
    },
    onBalloonTint(hex) {
      const state = edit((s) => setBalloonTint(s, hex));
      fx.scene.setBalloonTint(
        hexToRgb01(state.balloonTint),
        state.balloonTintStrength,
      );
      // Echo color is baked into Flame's histogram. Other modes read live uniforms.
      if (state.renderMode === "flame") fx.restartFlameRender();
    },
  };
}

/** Scene color, background, fog and balloon appearance, including their 4D controls. */
import { DEFAULT_FLAME_PALETTE } from "../flame/flame-params";
import type { ColorMode, FourDColorMode } from "../shape/types";
import { resolvePalette } from "../look/palette";
import type { PaletteSelection } from "../look/palette";
import { hexToRgb01 } from "../look/color";
import { isLatticeTilingSpec } from "../shape/tiling";
import { DEFAULT_SOLID_PALETTE, PARAM } from "./state-params";
import {
  setBackgroundFlamePaletteId,
  setBackgroundShape,
  setBalloonEcho,
  setBalloonPaletteId,
  setBalloonRadius,
  setBalloonTintStrength,
  setColorGamma,
  setColorMode,
  setFogDensity,
  setFogTintStrength,
  setFourDColor,
  setFourDDepthFade,
  setRampPaletteId,
  setRenderStyle,
  setSolidPaletteId,
} from "./state-look";
import { systemIsNonFlat } from "./state-view";
import { setBackgroundMode } from "./on-screen";
import type { AppState, BalloonPaletteSelection } from "./state-model";
import type { RenderStyle } from "../points/points-style";
import type { BackgroundMode } from "../look/background";
import type { BackgroundShape } from "../look/background-shape";
import {
  sliderToColorGamma,
  colorGammaToSlider,
  type ControlEffect,
  type ScalarControlSpec,
  numericControl,
} from "./control-spec-core";
import {
  applyRenderColorInputEffects,
  applyBalloonPaletteEffects,
  applyBalloonPaletteToScene,
} from "./control-spec-color";

/** A select `change` that did not change the settled id is renderer-inert. */
const balloonPaletteEffect: ControlEffect = (state, fx, previous) => {
  if (state.balloonPaletteId === previous.balloonPaletteId) return;
  applyBalloonPaletteEffects(state, fx);
};

/** UI-only sentinel that folds Solid's structural palette override into its
 * Color Mode selector. It never enters AppState or the scene wire. */
export const SOLID_ORBIT_COLOR_MODE = "orbit" as const;

function solidColorModeValue(
  state: AppState,
  dimension: "flat" | "fourD",
): string {
  if (state.solid.paletteId !== "legacy") return SOLID_ORBIT_COLOR_MODE;
  return dimension === "flat" ? state.colorMode : state.fourDColor;
}

function setSolidColorModeValue(
  state: AppState,
  raw: string,
  dimension: "flat" | "fourD",
): AppState {
  if (raw === SOLID_ORBIT_COLOR_MODE) {
    return state.solid.paletteId === "legacy"
      ? setSolidPaletteId(state, DEFAULT_SOLID_PALETTE)
      : state;
  }
  const withMode =
    dimension === "flat"
      ? setColorMode(state, raw as ColorMode)
      : setFourDColor(state, raw as FourDColorMode);
  return setSolidPaletteId(withMode, "legacy");
}

function solidColorModeEffect(dimension: "flat" | "fourD"): ControlEffect {
  return (state, fx, previous) => {
    const modeChanged =
      dimension === "flat"
        ? state.colorMode !== previous.colorMode
        : state.fourDColor !== previous.fourDColor;
    // Stage a newly selected mode while the old orbit palette still owns the
    // worker. The following palette command then restarts exactly once with
    // those staged inputs when it switches the worker back to mode coloring.
    if (modeChanged) {
      applyRenderColorInputEffects(state, fx, {
        points: dimension === "flat" ? "flat" : "fourD",
      });
    }
    if (state.solid.paletteId !== previous.solid.paletteId) {
      fx.postVoxel({
        type: "setPalette",
        palette: resolvePalette(state.solid.paletteId, state.customPalette),
      });
      fx.trackAutoBackground();
    }
  };
}

export const APPEARANCE_CONTROLS: readonly ScalarControlSpec[] = [
  {
    kind: "select",
    id: "colorMode",
    // colorModeRow stays visible-disabled while non-flat (the shader colors
    // from the rotated w instead); this guard is the mutation backstop.
    view: "flat",
    read: (s) => s.colorMode,
    apply: (s, raw) => setColorMode(s, raw as ColorMode),
    effect: (s, fx) => applyRenderColorInputEffects(s, fx, { points: "flat" }),
  },
  {
    // Solid presents the same flat modes as Points plus one UI-only Orbit
    // palette branch. That branch maps to solid.paletteId; every ordinary
    // mode maps back to the existing legacy sentinel and shared definition.
    kind: "select",
    id: "solidColorMode",
    view: "flat",
    read: (s) => solidColorModeValue(s, "flat"),
    apply: (s, raw) => setSolidColorModeValue(s, raw, "flat"),
    effect: solidColorModeEffect("flat"),
  },
  {
    // The ramp-palette select: swaps the height/radius color-mode ramps'
    // built-in colors for a gradient palette (see color.ts's
    // buildColorModeLUT). Live in BOTH views (no `view` guard): the 4D
    // projection's By Height and By 4D Radius modes follow the same selection, so the
    // one row sits statically beneath the flat/4D color-select pair in the
    // Color section (see ui.ts's rampPaletteRow gating). Recolors the
    // live cloud over the cached run — like colorMode/colorGamma, never a
    // regenerate; recolor/applyFourDColor each no-op in the other view, so
    // exactly the displayed cloud re-bakes. The atomic worker forward below
    // also re-accumulates an effective legacy Flame/Solid render without
    // rebuilding its geometry, while staging under a structural palette.
    kind: "select",
    id: "rampPalette",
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
    // Solid's renderer-owned presentation of the same authored ramp. It is
    // shown only when the leading Color Mode consumes a one-dimensional ramp;
    // the worker command decides whether to restart.
    kind: "select",
    id: "solidRampPalette",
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
    // The color-contrast slider — `apply` converts the slider's log-scale
    // position to the actual gamma. Only shown while the active flat or 4D
    // color mode is height/radius/position (see ui.ts's colorGammaRow).
    kind: "range",
    id: "colorGammaSlider",
    label: { id: "colorGammaLabel", text: (s) => s.colorGamma.toFixed(2) },
    numeric: numericControl(
      "Color contrast",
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
  {
    kind: "range",
    id: "solidColorGammaSlider",
    label: {
      id: "solidColorGammaLabel",
      text: (s) => s.colorGamma.toFixed(2),
    },
    numeric: numericControl(
      "Solid color contrast",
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
  {
    kind: "select",
    id: "renderStyle",
    // Glow/Bloom and DOF have dedicated 4D paths. Aerial/EDL remain disabled
    // in the non-flat UI; keep this mutation backstop for synthetic events.
    read: (s) => s.renderStyle,
    apply: (s, raw) =>
      systemIsNonFlat(s) &&
      raw !== "depthFade" &&
      raw !== "glow" &&
      raw !== "dof"
        ? s
        : setRenderStyle(s, raw as RenderStyle),
    effect: (s, fx) => {
      fx.scene.setRenderStyle(s.renderStyle);
      // Reset glow exposure so no stale factor sticks when switching away.
      if (s.renderStyle !== "glow") fx.scene.setGlowExposure(1);
    },
  },
  {
    // The Background select: which gradient or transient image source every
    // renderer shows — see background.ts. No `view` guard: the backdrop
    // applies to the 4D projection exactly like the 3D explorer. Landing on
    // Custom seeds the authored slot from the backdrop being replaced (see
    // setBackgroundMode); the custom color pickers themselves are a bespoke
    // ui.ts row (onBackgroundCustom), like the position axis colors.
    kind: "select",
    id: "background",
    read: (s) => s.background.mode,
    apply: (s, raw) => setBackgroundMode(s, raw as BackgroundMode),
    effect: (s, fx) => fx.applyBackground(),
  },
  {
    // The Shape select: the backdrop's gradient SHAPE — linear ramp or radial
    // vignette — orthogonal to the Background select's gradient choices (see
    // background.ts's BackgroundParams doc), and hidden while Flame selects a
    // per-pixel image. Same no-`view`-guard, same fx.applyBackground() push:
    // one shared effect moves both mode and shape edits through the app's
    // backdrop coordinator, which reads the shape off state itself.
    kind: "select",
    id: "backgroundShape",
    read: (s) => s.background.shape ?? "linear",
    apply: (s, raw) => setBackgroundShape(s, raw as BackgroundShape),
    effect: (s, fx) => fx.applyBackground(),
  },
  {
    // The generated backdrop owns its palette instead of borrowing whichever
    // renderer happens to be active. The row is visible only in Flame
    // background mode (ui.ts), but the authored value persists dormantly.
    // trackAutoBackground is also the app's guarded decorative-Flame refresh
    // coordinator, despite its historical name.
    kind: "select",
    id: "backgroundFlamePalette",
    read: (s) => s.background.flamePaletteId ?? DEFAULT_FLAME_PALETTE,
    apply: (s, raw) => setBackgroundFlamePaletteId(s, raw as PaletteSelection),
    effect: (s, fx) => fx.trackAutoBackground(),
  },
  {
    // The Fog slider's four-property record (docs/panel-ia.md): authored
    // Scene / Look document state, consumed live by flat Points Depth Fade /
    // Aerial Haze, Solid, every Surface tracer, and the Points Balloon's
    // bounded fade horizon. Flame, non-flat Points, and the other flat Points
    // styles have no main-cloud fog consumer; ui.ts keeps the authored row
    // visible but disables it beside its scope reason, except that an enabled
    // Points Balloon keeps density live for its horizon.
    kind: "range",
    id: "fogSlider",
    label: { id: "fogLabel", text: (s) => `${s.fogDensity.toFixed(2)}×` },
    numeric: numericControl(
      "Fog density",
      PARAM.fogDensity.min,
      PARAM.fogDensity.max,
      0.05,
      (s) => s.fogDensity,
      setFogDensity,
    ),
    read: (s) => String(s.fogDensity),
    apply: (s, raw) => setFogDensity(s, Number(raw)),
    effect: (s, fx) => fx.scene.setFogDensity(s.fogDensity),
  },
  {
    // The fog TINT strength: the blend-weight half of the same authored Look
    // pair, live for the main fog consumers above but NOT for Balloon's
    // brightness-only horizon. ui.ts therefore gates it independently of
    // fogSlider. The color half is a bespoke picker (ui.ts's onFogTint), like
    // the backdrop stops — this entry only carries the 0..1 strength slider,
    // converting the paired hex color to rgb01 at the point of use rather
    // than storing it twice.
    kind: "range",
    id: "fogTintStrength",
    label: {
      id: "fogTintLabel",
      text: (s) => `${Math.round(s.fogTintStrength * 100)}%`,
    },
    numeric: numericControl(
      "Fog tint strength",
      PARAM.fogTintStrength.min,
      PARAM.fogTintStrength.max,
      0.01,
      (s) => s.fogTintStrength,
      setFogTintStrength,
    ),
    read: (s) => String(s.fogTintStrength),
    apply: (s, raw) => setFogTintStrength(s, Number(raw)),
    effect: (s, fx) =>
      fx.scene.setFogTint(hexToRgb01(s.fogTint), s.fogTintStrength),
  },
];

export const BALLOON_CONTROLS: readonly ScalarControlSpec[] = [
  {
    // The balloon echo checkbox: PERSISTED — the balloon graduates from
    // session-only view toggle to scene content, so a checkbox edit now
    // cuts an undo checkpoint and a debounced save like any other
    // appearance control. Applies both the enabled flag AND the current
    // radius so switching on shows the echo at the slider's authored size,
    // not whatever the scene's last (or never-set) radius happened to be.
    // cancelBalloonSweep takes over from an in-flight Inflate replay — see
    // its doc; this only ever runs from the DOM checkbox's own "change"
    // event — the sweep's own per-tick reducer calls write state/scene
    // directly and so never reach (or persist through) this table-driven
    // pipeline at all.
    kind: "checkbox",
    id: "balloonEchoCheckbox",
    read: (s) => s.balloonEcho,
    apply: (s, checked) => setBalloonEcho(s, checked),
    effect: (s, fx) => {
      if (s.balloonEcho) applyBalloonPaletteToScene(s, fx);
      fx.syncPointBalloonEcho(s.balloonEcho);
      fx.scene.setBalloonEchoRadius(s.balloonRadius);
      fx.cancelBalloonSweep();
      const lattice = s.tiling && isLatticeTilingSpec(s.tiling);
      if (lattice) fx.regenerateIfAutoUpdate();
      if (s.renderMode === "flame") fx.restartFlameRender();
      if (s.renderMode === "surface") fx.restartSurfaceRender();
      // Lattice tiling changes availability with Balloon. The router updates
      // the live 3D material or replaces 4D density while preserving a held
      // frame whose dimension no longer matches the document.
      if (s.renderMode === "solid") {
        if (lattice) fx.applySolidTilingEdit();
        else fx.syncSolidTiling();
      }
    },
  },
  {
    // One shared editor owns this selection. Unlike radius/tint, the row
    // stays reachable while the balloon is off so a look can be prepared
    // before enabling it; the shared effect's off guard keeps that authoring
    // renderer-inert until then.
    kind: "select",
    id: "balloonPalette",
    read: (s) => s.balloonPaletteId,
    apply: (s, raw) => setBalloonPaletteId(s, raw as BalloonPaletteSelection),
    effect: balloonPaletteEffect,
  },
  {
    // The balloon echo's radius slider — a plain 1:1 numeric mapping like
    // pointSizeSlider, persisted like the checkbox above. Live effect
    // (unlike numPointsSlider's deferred commit): re-inverting the shared
    // point buffer through the shader is a uniform write, not a
    // regenerate, so every drag tick can push it — each tick coalesces
    // into the drag's one undo checkpoint exactly like pointSizeSlider's
    // own live effect. The Inflate sweep (balloon-inflate.ts)
    // moves this same field every frame via its own direct reducer + scene
    // calls, bypassing this table entirely — the sweep itself is never an
    // undoable/saved edit, only wherever it settles rides the next
    // ordinary debounced save.
    kind: "range",
    id: "balloonRadiusSlider",
    label: {
      id: "balloonRadiusLabel",
      text: (s) => `${s.balloonRadius.toFixed(2)}×`,
    },
    numeric: numericControl(
      "Balloon size",
      PARAM.balloonRadius.min,
      PARAM.balloonRadius.max,
      0.01,
      (s) => s.balloonRadius,
      setBalloonRadius,
    ),
    read: (s) => String(s.balloonRadius),
    apply: (s, raw) => setBalloonRadius(s, Number(raw)),
    effect: (s, fx) => {
      fx.scene.setBalloonEchoRadius(s.balloonRadius);
      fx.scene.surface.setSurfaceBalloonRadius(s.balloonRadius);
      fx.cancelBalloonSweep();
      if (s.renderMode === "flame") fx.restartFlameRender();
    },
  },
  {
    // Independent balloon color: the blend-weight half of the echo's own
    // tint pair, next to balloonRadiusSlider above. The color half is a
    // bespoke picker (ui.ts's onBalloonTint),
    // like fogTintStrength's onFogTint above — this entry only carries the
    // 0..1 strength slider, converting the paired hex color to rgb01 at the
    // point of use rather than storing it twice.
    kind: "range",
    id: "balloonTintStrength",
    label: {
      id: "balloonTintLabel",
      text: (s) => `${Math.round(s.balloonTintStrength * 100)}%`,
    },
    numeric: numericControl(
      "Balloon tint strength",
      PARAM.balloonTintStrength.min,
      PARAM.balloonTintStrength.max,
      0.01,
      (s) => s.balloonTintStrength,
      setBalloonTintStrength,
    ),
    read: (s) => String(s.balloonTintStrength),
    apply: (s, raw) => setBalloonTintStrength(s, Number(raw)),
    effect: (s, fx) => {
      fx.scene.setBalloonTint(hexToRgb01(s.balloonTint), s.balloonTintStrength);
      if (s.renderMode === "flame") fx.restartFlameRender();
    },
  },
];

export const FOUR_D_LOOK_CONTROLS: readonly ScalarControlSpec[] = [
  // ——— 4D look (non-flat systems only; each row lives beside its flat
  // sibling in the Color or Depth section) ———
  {
    // The 4D color select — re-points the 4D shader's color source (and
    // re-bakes the attribute for the baked modes) without re-running the
    // chaos game.
    kind: "select",
    id: "fourDColor",
    view: "nonFlat",
    read: (s) => s.fourDColor,
    apply: (s, raw) => setFourDColor(s, raw as FourDColorMode),
    effect: (s, fx) => applyRenderColorInputEffects(s, fx, { points: "fourD" }),
  },
  {
    // Non-flat twin of Solid's flattened selector: the Points 4D choices plus
    // Orbit palette, with the same wire mapping as the flat control above.
    kind: "select",
    id: "solidFourDColor",
    view: "nonFlat",
    read: (s) => solidColorModeValue(s, "fourD"),
    apply: (s, raw) => setSolidColorModeValue(s, raw, "fourD"),
    effect: solidColorModeEffect("fourD"),
  },
  {
    // The 4D camera-depth fade edits the persisted scene document — authored
    // look like fourDColor, distinct from the optional Saved-view rotor/slice
    // pose and the browser/session-owned automatic-motion controls, which stay
    // hand-built in ui.ts.
    kind: "checkbox",
    id: "fourDDepthFadeToggle",
    view: "nonFlat",
    read: (s) => s.fourDDepthFade,
    apply: (s, checked) => setFourDDepthFade(s, checked),
    effect: (s, fx) => fx.scene.setFourDDepthFade(s.fourDDepthFade),
  },
];

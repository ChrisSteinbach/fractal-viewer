/** Selection, session preferences, renderer choice and dimensionality of the displayed scene. */
import type {
  AppState,
  MorphDetail,
  ExportScale,
  RenderMode,
} from "./state-model";
import { systemPartsAreNonFlat } from "../fractal/affine4";
import { scenePartsAreNonFlat } from "../fractal/scene-dimension";
import { glassForwardCore } from "./surface-eligibility";

export function selectTransform(
  state: AppState,
  index: number | "final" | null,
): AppState {
  return { ...state, selectedTransform: index };
}

export function setShowGuides(state: AppState, showGuides: boolean): AppState {
  return { ...state, showGuides };
}

export function setAutoUpdate(state: AppState, autoUpdate: boolean): AppState {
  return { ...state, autoUpdate };
}

export function setMorphDetail(
  state: AppState,
  morphDetail: MorphDetail,
): AppState {
  return { ...state, morphDetail };
}

export function setAdaptiveResolution(
  state: AppState,
  adaptiveResolution: boolean,
): AppState {
  return { ...state, adaptiveResolution };
}

export function setExportScale(
  state: AppState,
  exportScale: ExportScale,
): AppState {
  return { ...state, exportScale };
}

export function setPanelOpen(state: AppState, panelOpen: boolean): AppState {
  return { ...state, panelOpen };
}

/**
 * Switch which renderer displays the attractor — see
 * `AppState.renderMode`. Session-only, like {@link selectTransform}:
 * never an undoable/persisted edit. The enter/exit choreography around a
 * change (spinning render workers up and down) lives in main.ts's
 * `RenderSession`s; this only records the mode.
 */
export function setRenderMode(
  state: AppState,
  renderMode: RenderMode,
): AppState {
  return { ...state, renderMode };
}

/**
 * Whether the CURRENT system needs the 4D projection view — the derived
 * condition that makes "4D" a property of `state.transforms` /
 * `state.finalTransform` rather than a separate mode the user enters/exits
 * (see `affine4.ts`'s `systemIsFlat`/`isFlatTransform`, the underlying
 * flatness predicates). The final transform counts only per its own enabled
 * semantics: a disabled lens (`finalTransform` undefined) never makes an
 * otherwise-flat system non-flat, but an enabled one is checked exactly like
 * any numbered transform.
 *
 * `main.ts`'s `cloudParams` stamps this decision onto each generation
 * request (through {@link systemPartsAreNonFlat}, so a morph sample can
 * route on its own flatness) and caches the arrived result's flag (its
 * `viewIs4D`) rather than re-deriving it in every per-frame or
 * per-pointer-move read; `ui.ts`'s `updateLabels` calls it directly instead
 * (it runs far less often), then passes the one result on to `updateLegend`.
 * Either way there is exactly one formula, so the routing decision, the
 * panel's gating, and the legend can never drift apart.
 */
export function systemIsNonFlat(state: AppState): boolean {
  return systemPartsAreNonFlat(
    state.transforms,
    state.finalTransform ?? null,
    state.symmetry,
    state.depthLift,
  );
}

/**
 * Whether the SCENE's Surface subject is native 4D — `scene-dimension.ts`'s
 * {@link scenePartsAreNonFlat} over this state: a present sphere-inversion
 * block's arrangement decides, then a present Menger-carve block's `w`
 * extension, otherwise {@link systemIsNonFlat}. The Surface gate and the
 * Surface session door read the parts form directly.
 */
export function sceneIsNonFlat(state: AppState): boolean {
  return scenePartsAreNonFlat(
    state.transforms,
    state.finalTransform ?? null,
    state.symmetry,
    // The Surface subject's dimension: Surface never draws the
    // plotted-point lift (scene-dimension.ts), so it is not an input here.
    null,
    state.sphereInversion,
    state.mengerTwist,
    state.sphairahedron,
  );
}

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

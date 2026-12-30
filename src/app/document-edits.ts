/**
 * What an edit of the document does, and what a replaced document owes the
 * picture: the choreography every edit goes through, the look handed to the
 * scene, and the selection and mesh pins that must not outlive their maps.
 */
import { setPinnedCustomMeshAssets } from "../shape/mesh-registry";
import { hexToRgb01 } from "../look/color";
import type { PendingLoadHints } from "./load-hints";
import type { OpenedLink } from "./opened-link";
import { toSnapshot } from "./scene-snapshot";
import type { createPointsGeneration } from "./points-generation";
import type { FractalScene } from "./scene";
import { sceneCustomMeshIds } from "./scene-mesh-assets";
import { selectTransform } from "./state-view";
import type { AppState } from "./state-model";
import type { SurfaceCalls } from "../surface/surface-scene";

type Generation = ReturnType<typeof createPointsGeneration>;

export interface DocumentEditsDeps {
  state: () => AppState;
  replace: (next: AppState) => void;
  scene: Pick<
    FractalScene,
    | "setRenderStyle"
    | "setGlowExposure"
    | "setPointSize"
    | "setFourDDepthFade"
    | "setSolidParams"
    | "setBalloonEchoEnabled"
    | "setBalloonEchoRadius"
    | "setBalloonTint"
    | "setFogDensity"
    | "setFogTint"
  > & { readonly surface: SurfaceCalls<"setSurfaceBalloonRadius"> };
  syncBalloonPalette: () => void;
  // Built after this is, so asked for.
  generation: () => Pick<
    Generation,
    "snapMorph" | "currentMorphSystem" | "regenerate" | "regenerateReplaced"
  >;
  loadHints: () => Pick<PendingLoadHints, "clearAll" | "willLand">;
  openedLink: () => Pick<OpenedLink, "close">;
  clearPendingTransformEdits: () => void;
  stopShows: (options: { notify: boolean }) => void;
  beginEdit: (kind: "replace" | "tweak") => void;
  applyBackgroundNow: () => void;
  markStale: () => void;
  refreshGuides: () => void;
  refreshUi: () => void;
}

export function createDocumentEdits(deps: DocumentEditsDeps) {
  const { scene } = deps;

  function pinCurrentCustomMeshes(): void {
    setPinnedCustomMeshAssets(sceneCustomMeshIds(toSnapshot(deps.state())));
  }

  /** A just-replaced document may have fewer maps (or no final lens) than
   * the selection points at: clear a selection that no longer exists. */
  function dropStaleSelection(): void {
    const state = deps.state();
    const gone =
      (typeof state.selectedTransform === "number" &&
        state.selectedTransform >= state.transforms.length) ||
      (state.selectedTransform === "final" && !state.finalTransform);
    if (gone) deps.replace(selectTransform(state, null));
  }

  /**
   * Hand the document's whole look to the scene, whose materials keep the last
   * value pushed until its own control moves: the start-up, a loaded scene and
   * a replaced system all owe it. Uniform writes only, inert for a renderer
   * that is not on screen. Two parts are left to the caller: the backdrop,
   * which a load may fade (applyBackgroundNow / startBackgroundMorph), and the
   * floor and balloon of a live Surface session, which need a re-enter.
   */
  function pushDocumentLook(): void {
    const state = deps.state();
    scene.setRenderStyle(state.renderStyle);
    // Mirror onRenderStyle: never leave a stale glow exposure on a non-glow style.
    if (state.renderStyle !== "glow") scene.setGlowExposure(1);
    scene.setPointSize(state.pointSize);
    scene.setFourDDepthFade(state.fourDDepthFade);
    scene.setSolidParams(state.solid);
    scene.setBalloonEchoEnabled(state.balloonEcho);
    scene.setBalloonEchoRadius(state.balloonRadius);
    scene.surface.setSurfaceBalloonRadius(state.balloonRadius);
    if (state.balloonEcho) deps.syncBalloonPalette();
    scene.setBalloonTint(
      hexToRgb01(state.balloonTint),
      state.balloonTintStrength,
    );
    scene.setFogDensity(state.fogDensity);
    scene.setFogTint(hexToRgb01(state.fogTint), state.fogTintStrength);
  }

  /**
   * Shared choreography for edits that replace or modify the transform set.
   *
   * Centralises the autoUpdate policy in one place:
   *   "auto"   — regenerate only when autoUpdate is on (add/remove/drag edits)
   *   "always" — always regenerate regardless of autoUpdate (preset loads must
   *               rebuild because the entire transform set is replaced)
   *
   * "always" also marks the regenerate() call as a whole-system replacement
   * (its `replaced` flag — see regenerate()'s doc), so a freshly loaded
   * non-flat preset always gets resetFourDView()'s "fresh visit" treatment,
   * even switching directly between two non-flat presets — and asks the
   * arrival handler to auto-frame the camera on the fresh cloud,
   * which is why onPreset/onSurprise no longer call fitCameraToAttractor
   * themselves.
   *
   * regenerate() is asynchronous: the new cloud — and with it the
   * `points.fourD` flip, the fresh-visit resets, and the camera fit — lands in
   * applyCloudResult when the generation completes. The guides.refresh()/
   * refreshUi() here therefore render the CURRENT (pre-arrival) view, which
   * is correct — the old cloud is still on screen — and applyCloudResult
   * re-refreshes both when an arriving result flips flatness.
   *
   * "always" is also the system-morph trigger: instead of the plain
   * `regenerate(true, true)` snap, the display tweens from the pre-load
   * system (captured before the reducer runs) to the freshly loaded one —
   * see regenerateReplaced. An ordinary ("auto") edit instead snaps any
   * in-flight morph to its target first: the document the edit applies to IS
   * that target, so the display must stop tweening somewhere the edit never
   * happened.
   *
   * The undo step is cut first of all: it is the way back to the scene being
   * left, and its view is asked for by what the hints say of that one, not of the
   * scene to come. After the reducer, every geometry edit refreshes the guide
   * boxes and the UI, then schedules a debounced save (see
   * `editSession.beginEdit`).
   *
   * Every edit through here also ends the ambient drift show — except the
   * show's own leg, which is this exact path with `morphMs` set to its
   * slower glide (see the own-leg guard in drift-policy.ts).
   */
  function applyEdit(
    applyReducer: () => void,
    effect: "auto" | "always" = "auto",
    morphMs?: number,
  ): void {
    const generation = deps.generation();
    const loadHints = deps.loadHints();
    deps.clearPendingTransformEdits();
    // Notify: every ordinary document edit (add/remove transform,
    // preset load, Surprise Me, toggles) flows through here. The show's own
    // roll (drift-playback.ts → navigation.roll) takes this exact path
    // too, but under the policy's own-leg guard the stop no-ops before the
    // toast — only a genuine user edit actually stops (and announces)
    // anything.
    deps.stopShows({ notify: true });
    deps.beginEdit(effect === "always" ? "replace" : "tweak");
    // Any fresh edit supersedes a preset hint still waiting for its cloud —
    // onPreset re-arms it right after this returns — and a 4D pose still
    // waiting for its load's cloud, same staleness.
    loadHints.clearAll();
    if (effect === "auto") generation.snapMorph();
    else {
      loadHints.willLand("load", true);
      deps.openedLink().close();
    }
    const morphFrom = generation.currentMorphSystem();
    const previousBackground = deps.state().background;
    applyReducer();
    if (effect === "always") {
      // A new system may bring a backdrop of its own, and one that replaces a
      // ready-made scene arrives in a fresh look (preset-load.ts).
      pushDocumentLook();
      if (deps.state().background !== previousBackground) {
        deps.applyBackgroundNow();
      }
    }
    pinCurrentCustomMeshes();
    deps.markStale();
    if (effect === "always") {
      generation.regenerateReplaced(morphFrom, true, morphMs);
    } else if (deps.state().autoUpdate) {
      generation.regenerate();
    }
    deps.refreshGuides();
    deps.refreshUi();
  }

  return {
    applyEdit,
    pushDocumentLook,
    dropStaleSelection,
    pinCurrentCustomMeshes,
  };
}

/** Shared document arrival for explicit loads, shows, Undo and Redo.
 * A pending load owns its mesh pins until it lands or is superseded. */
import type { Ui } from "./ui";
import type { AppState, RenderMode } from "./state-model";
import type { SceneSnapshot } from "./scene-snapshot";
import type { PendingLoadHints, HistoryStep } from "./load-hints";
import type { OpenedLink } from "./opened-link";
import type { CameraPose } from "../view/orbit";
import type { ViewPose } from "./history";

import type { EvolutionLab } from "./evolution-lab";
import type { MorphSystem } from "../remix/morph";
import { cloudIsNonFlat } from "./cloud-request";
import {
  assertSceneCustomMeshBudget,
  sceneCustomMeshIds,
  sceneHasCustomMeshes,
} from "./scene-mesh-assets";
import {
  setPinnedCustomMeshAssets,
  type pinCustomMeshAssets,
} from "../shape/mesh-registry";
import { toSnapshot, fromSnapshot } from "./scene-snapshot";
import { decodeScene, encodeScene } from "./persist";
export interface RestoreDeps {
  state: () => AppState;
  replace: (next: AppState) => void;
  ui: Pick<Ui, "flashToast">;
  evolutionLab: Pick<
    EvolutionLab,
    "sceneForHistory" | "pauseReconciling" | "reconcile"
  >;
  loadHints: PendingLoadHints;
  openedLink: Pick<OpenedLink, "close">;
  clearPendingTransformEdits: () => void;
  stopShows: (opts: { notify: boolean }) => void;
  switchRenderMode: (mode: RenderMode) => void;
  cancelGlide: () => void;
  stopBalloon: () => void;
  currentMorphSystem: () => MorphSystem;
  dropStaleSelection: () => void;
  regenerateReplaced: (
    from: MorphSystem,
    fit: boolean,
    ms?: number,
    seed?: number,
  ) => void;
  startBackgroundMorph: (ms?: number) => void;
  finishMorph: () => void;
  regenerate: (replaced: boolean, fit: boolean) => void;
  applyBackgroundNow: () => void;
  pushDocumentLook: () => void;
  surfaceActive: () => boolean;
  restartSurface: () => void;
  refreshGuides: () => void;
  refreshUi: () => void;
  flameSeed: () => number | null;
  solidSeed: () => number | null;
  applyCameraPose: (pose: CameraPose) => void;
  pin: typeof pinCustomMeshAssets;
  hydrate: (snap: SceneSnapshot) => Promise<void>;
  checkpoint: () => void;
}
export function createSceneRestore(app: RestoreDeps) {
  const {
    ui,
    evolutionLab,
    loadHints,
    openedLink,
    clearPendingTransformEdits,
    stopShows,
    switchRenderMode,
    currentMorphSystem,
    dropStaleSelection,
    regenerateReplaced,
    startBackgroundMorph,
    regenerate,
    applyBackgroundNow,
    pushDocumentLook,
    surfaceActive,
    refreshUi,
    applyCameraPose,
  } = app;
  /** How a decoded document arrives: tweened into the picture on screen, at
   * once, or as a step back or forward, at once too. */
  type DocumentArrival = "morph" | "snap" | HistoryStep;

  /**
   * Apply an already-decoded snapshot to the live app with
   * whole-system-replacement semantics, the same path a boot-time
   * hash/localStorage load takes. Any active flame/solid render is exited
   * first (they are session-only overlays OF the document; the app "boots
   * into the explorer" and so does a gallery load). Time travel exits too,
   * but {@link restoreSnapshot} re-arms the mode it left so undo/redo lands
   * back in the same renderer once the restored cloud arrives. View
   * state stays live except where the restored document invalidates it: the
   * selection is clamped/cleared exactly like removeTransform does. `refit`
   * re-frames the camera when the load is a whole-system
   * replacement — symmetric with how the camera moved when that replacement
   * was first applied; it rides the generation request so the fit happens
   * when the restored cloud actually arrives.
   *
   * Cutting (or not) an undo checkpoint is the CALLER's business, not this
   * function's: {@link restoreSnapshot} (EditSession's `restore`) must not
   * checkpoint, while {@link loadEncodedScene} (a gallery load, a genuine
   * user edit) checkpoints via `beginEdit("replace")` before calling in.
   *
   * So is the arrival: a gallery load tweens the display to the
   * restored system like a preset load does (regenerateReplaced), while
   * time travel deliberately snaps — undo/redo should feel mechanical, and
   * it avoids edit-session re-entrancy. The snap DISCARDS any in-flight
   * morph rather than sending its terminal request: the request
   * below already covers the display with the restored document, and the
   * terminal request's remembered `fit` could otherwise glide the camera
   * away from a pose the caller is about to restore. `morphMs` stretches
   * that tween for a collection drift leg, exactly like applyEdit's own
   * `morphMs`; omitted, the click-feedback default governs. `morphSeed`
   * pins the morph's generation seed for a timeline playback leg (see
   * regenerateReplaced).
   */
  function applyDecodedSnapshot({
    snap,
    refit,
    arrival,
    morphMs,
    morphSeed,
  }: {
    snap: SceneSnapshot;
    refit: boolean;
    arrival: DocumentArrival;
    morphMs?: number;
    morphSeed?: number;
  }): void {
    clearPendingTransformEdits();
    // Undo/redo and a gallery load are the user reaching in: both end the
    // drift show — this is the one chokepoint on their shared path. Notify:
    // the show's own collection legs also pass through here, but under the
    // policy's own-leg guard the stop no-ops before ever reaching the toast —
    // only a genuine undo/redo or manual load actually stops (and announces)
    // anything.
    stopShows({ notify: true });
    switchRenderMode("points");
    // A restored document must not trigger a preset hint armed just before
    // the time travel / gallery load — nor inherit a 4D pose armed for a load
    // it just superseded (callers that WANT a pose re-arm it right after this
    // returns, mirroring the mode hint). The pose GLIDE is superseded the
    // same way: left alive, a leg's still-flying glide would freeze when this
    // load lands flat (animate()'s 4D block stops advancing it) and then snap
    // its stale pose onto the NEXT non-flat visit. A timeline leg re-arms its
    // own glide right after.
    loadHints.clearAll();
    loadHints.willLand(
      arrival === "morph" || arrival === "snap" ? "load" : arrival,
      refit,
    );
    if (arrival !== "inPlace") openedLink.close();
    app.cancelGlide();
    // The balloon "Inflate" sweep is session-only replay motion over a
    // now-superseded document — the user just jumped states, so any in-flight
    // sweep is cancelled exactly like a genuine control edit would
    // (control-spec.ts's cancelBalloonSweep effect), rather than continuing
    // to animate a radius the restored document didn't author.
    app.stopBalloon();
    // The pre-load display target — the morph's `from` endpoint (a chained
    // restart ignores it and resumes from the live sample; see
    // MorphTween.start). Captured before fromSnapshot replaces the document.
    const morphFrom = currentMorphSystem();
    // Captured for the balloon re-entry check below — fromSnapshot is about
    // to overwrite app.state().balloonEcho with the restored document's value.
    const previousBalloonEcho = app.state().balloonEcho;
    // Captured for the ground plane re-entry check below, the balloon's own
    // precedent — fromSnapshot is about to overwrite app.state().groundPlane with
    // the restored document's value.
    const previousGroundPlane = app.state().groundPlane;
    app.replace(fromSnapshot(snap, app.state()));
    // Publish the authored target's residency at the same moment as its state.
    // The display morph may not post its first request until the next rAF; the
    // target must still survive that gap after a load/undo lease is released.
    setPinnedCustomMeshAssets(sceneCustomMeshIds(toSnapshot(app.state())));
    dropStaleSelection();
    if (arrival === "morph") {
      regenerateReplaced(morphFrom, refit, morphMs, morphSeed);
      // The backdrop crossfade: fade from the on-screen backdrop to the
      // restored document's over the same duration as the system morph — a
      // timeline/drift leg or gallery load moves the background like
      // everything else. Reduced motion snaps, exactly as regenerateReplaced
      // itself does for the system. An `"auto"` target resolves from the
      // restored document's palette — the morph adopts the target's palette
      // instantly, so the crossfade IS the smooth re-derivation between the
      // two scenes' derived backdrops; a leg that also switches render mode
      // re-derives when that mode lands (trackAutoBackground via the
      // session's activate).
      startBackgroundMorph(morphMs);
    } else {
      app.finishMorph();
      // A step over an edit in place is no fresh visit: unmarked, its landing
      // leaves the turn, the slice and the speed of motion as they are.
      regenerate(arrival !== "inPlace", refit);
      // Time travel snaps the backdrop with everything else (mechanical,
      // like the system snap just above).
      applyBackgroundNow();
    }
    pushDocumentLook();
    // No unconditional scene push for the restored ground plane here,
    // unlike the balloon/fog pairs in pushDocumentLook: it has no explorer-mode
    // presence to keep in sync while renderMode is "points" (switchRenderMode
    // above already left it there) — a live surface session's flip is
    // instead covered by the restart condition right below, and a session
    // entered afterward re-derives the floor fresh from state regardless
    // (surfaceSession's own start()), the same balloon precedent noted above.
    if (
      surfaceActive() &&
      (app.state().balloonEcho !== previousBalloonEcho ||
        app.state().groundPlane !== previousGroundPlane)
    ) {
      app.restartSurface();
    }
    app.refreshGuides();
    refreshUi();
  }

  /**
   * Apply a history snapshot — `EditSession`'s injected `restore`. Decodes
   * the entry and hands it to {@link applyDecodedSnapshot}. It must NOT cut an
   * undo checkpoint (an undo/redo is not itself an edit) — the session arms the
   * restored document's checkpoint-free debounced save on its own once this
   * returns (see edit-session.ts).
   *
   * The view follows what the step's edit did to it when it was first applied.
   * An ordinary edit (`replaced` false) left it alone, and so does the step:
   * camera, 4D turn, slice and the speed of automatic motion stay as they are.
   * Only an edit that made a 4D scene flat has no 4D view left to keep, so
   * undoing it brings back the one that scene was last seen with. A step that
   * crosses a whole-system replacement restores
   * the exact pre-replace `pose` the checkpoint captured out of band — the
   * same applyDecodedSnapshot-then-applyCameraPose shape as {@link
   * loadEncodedScene}. When that captured pose carries a 4D half (the
   * checkpointed system was non-flat), the rotor/slice come back the same
   * way the gallery load's saved 4D pose does: armed as the pending pose
   * hint, so applyCloudResult lands it with the restored cloud where the
   * fresh-visit reset would otherwise fire — an immediate applyFourDPose
   * here would just be stomped at arrival. A `replaced` step with no
   * captured pose (defensive — the app always supplies one via the
   * EditSession `pose` dep) falls back to auto-fitting the restored
   * attractor.
   */
  let preparedHistoryRestore:
    { snapshot: string; authority?: string; release: () => void } | undefined;

  async function prepareHistoryRestore(
    snapshot: string,
    signal: AbortSignal,
    authority?: string,
  ): Promise<boolean> {
    const snap =
      evolutionLab.sceneForHistory(authority) ?? decodeScene(snapshot);
    if (!snap) return false; // can't happen: entries are encodeScene output
    let release = (): void => {};
    try {
      release = app.pin(sceneCustomMeshIds(snap));
      signal.addEventListener(
        "abort",
        () => {
          release();
          if (preparedHistoryRestore?.release === release) {
            preparedHistoryRestore = undefined;
          }
        },
        { once: true },
      );
      assertSceneCustomMeshBudget(snap);
      if (sceneHasCustomMeshes(snap)) await app.hydrate(snap);
      if (signal.aborted) {
        release();
        return false;
      }
      preparedHistoryRestore?.release();
      preparedHistoryRestore = { snapshot, authority, release };
      return true;
    } catch (error) {
      release();
      if (!signal.aborted) {
        ui.flashToast(
          `Undo/redo not applied: ${
            error instanceof Error ? error.message : "local mesh asset failed"
          }`,
        );
      }
      return false;
    }
  }

  function restoreSnapshot(
    snapshot: string,
    replaced: boolean,
    pose?: ViewPose,
    authority?: string,
  ): void {
    const pendingPrepared = preparedHistoryRestore;
    const prepared =
      pendingPrepared?.snapshot === snapshot &&
      pendingPrepared.authority === authority
        ? pendingPrepared
        : undefined;
    preparedHistoryRestore = undefined;
    if (pendingPrepared && !prepared) pendingPrepared.release();
    const snap =
      evolutionLab.sceneForHistory(authority) ?? decodeScene(snapshot);
    const resumeReconciling = evolutionLab.pauseReconciling();
    // Undo/redo is an edit to the document, not a change of where the user
    // is: come back to the renderer they were in. applyDecodedSnapshot drops
    // to Points (every load's opening), so the mode is captured first and
    // re-entered when the restored cloud lands, through the same hint a
    // preset or .flame import uses. A Flame/Solid resume also reuses the
    // active seed, so stepping back to a document re-renders exactly the
    // image it had rather than a resampled one. A load that has not landed yet
    // (a held Ctrl+Z, a scene still morphing in) left Points on screen and owes
    // all of this still; the step supersedes its landing and takes the debt
    // over. Not when it takes the user back out of that very load, though: they
    // have never been in the renderer it asked for.
    const owed = loadHints.owed;
    const resume = replaced && owed?.landing === "load" ? null : owed;
    const resumeMode = resume?.mode ?? app.state().renderMode;
    const resumeSeed =
      resume?.seed ??
      (resumeMode === "flame"
        ? app.flameSeed()
        : resumeMode === "solid"
          ? app.solidSeed()
          : null);
    try {
      if (!snap) return; // can't happen: entries are encodeScene output
      // Poses are armed AFTER applyDecodedSnapshot, which clears the hint on
      // every load's behalf (the render-mode-hint pattern).
      if (replaced) {
        applyDecodedSnapshot({
          snap,
          refit: pose === undefined,
          arrival: "step",
        });
        if (pose) applyCameraPose(pose.camera);
        loadHints.armPose(pose?.fourD ?? null);
      } else if (owed && owed.landing !== "inPlace") {
        // The scene this edit was made in has not landed itself: the step
        // brings it, with all it was to bring.
        applyDecodedSnapshot({
          snap,
          refit: owed.fit,
          arrival: owed.landing === "load" ? "snap" : "step",
        });
        if (owed.pose !== undefined) {
          loadHints.armPose(owed.pose ?? pose?.fourD ?? null);
        }
        loadHints.armView(owed.view);
      } else if (pose?.fourD && !cloudIsNonFlat(app.state())) {
        // The edit made the scene flat and ended its 4D view, whatever cloud
        // is still on screen.
        applyDecodedSnapshot({ snap, refit: false, arrival: "step" });
        loadHints.armPose(pose.fourD);
      } else {
        applyDecodedSnapshot({ snap, refit: false, arrival: "inPlace" });
      }
      // Armed after the apply for the same reason as the pose above.
      if (resumeMode !== "points") {
        loadHints.armMode(resumeMode);
        if (resumeSeed !== null) loadHints.armSeed(resumeSeed);
      }
    } finally {
      resumeReconciling();
      prepared?.release();
    }
    evolutionLab.reconcile();
  }
  /**
   * Load a saved (encoded) scene from the collection gallery as a
   * whole-system replacement — the same treatment a preset load / Surprise
   * Me gets. Unlike {@link restoreSnapshot} (EditSession's checkpoint-free
   * `restore`), a gallery load IS a genuine user edit, so it cuts its own
   * "replace" undo checkpoint (making the load undoable and arming the
   * debounced save) via `beginEdit("replace")` before applying, and
   * restores the framing: the pose saved with the scene when there is one,
   * an auto-fit for entries with no stored pose — and the saved 4D view
   * pose when the document carries one, armed as the pose hint so it lands
   * with the restored cloud (the fresh-visit reset at arrival would stomp
   * an immediate apply; see applyCloudResult). A corrupt entry (decode
   * returns null — can't happen for our own encodeScene output, but the
   * collection is untrusted localStorage) is ignored rather than blanking
   * the current scene; the boolean return says whether the load actually
   * applied, so onLoadFromCollection never arms a render-mode hint for a
   * load that never happened.
   */
  let sceneLoadTicket = 0;
  let pendingSceneLoadRelease: (() => void) | null = null;

  async function loadSceneSnapshot(
    snap: SceneSnapshot,
    reconcileAfter = true,
    arrival: DocumentArrival = "morph",
  ): Promise<boolean> {
    const ticket = ++sceneLoadTicket;
    const baseline = encodeScene(toSnapshot(app.state()));
    pendingSceneLoadRelease?.();
    let releasePinnedTarget: () => void;
    try {
      releasePinnedTarget = app.pin(sceneCustomMeshIds(snap));
    } catch (error) {
      ui.flashToast(
        `Scene not loaded: ${
          error instanceof Error ? error.message : "asset cache is busy"
        }`,
      );
      return false;
    }
    let targetPinned = true;
    const releaseTarget = (): void => {
      if (!targetPinned) return;
      targetPinned = false;
      releasePinnedTarget();
      if (pendingSceneLoadRelease === releaseTarget) {
        pendingSceneLoadRelease = null;
      }
    };
    pendingSceneLoadRelease = releaseTarget;
    try {
      assertSceneCustomMeshBudget(snap);
      if (sceneHasCustomMeshes(snap)) await app.hydrate(snap);
    } catch (error) {
      releaseTarget();
      if (ticket === sceneLoadTicket) {
        ui.flashToast(
          `Scene not loaded: ${
            error instanceof Error ? error.message : "local mesh asset failed"
          }`,
        );
      }
      return false;
    }
    if (ticket !== sceneLoadTicket) {
      releaseTarget();
      return false;
    }
    if (encodeScene(toSnapshot(app.state())) !== baseline) {
      releaseTarget();
      ui.flashToast("Scene changed while local assets were loading");
      return false;
    }
    app.checkpoint();
    const resumeReconciling = evolutionLab.pauseReconciling();
    try {
      applyDecodedSnapshot({ snap, refit: snap.camera === undefined, arrival });
      if (snap.camera) applyCameraPose(snap.camera);
      // Armed AFTER applyDecodedSnapshot, which clears the pose hint on
      // every load's behalf (the render-mode-hint pattern).
      loadHints.armPose(snap.fourD ?? null);
    } finally {
      resumeReconciling();
      releaseTarget();
    }
    if (reconcileAfter) evolutionLab.reconcile();
    return true;
  }

  async function loadEncodedScene(encoded: string): Promise<boolean> {
    const snap = decodeScene(encoded);
    return snap ? loadSceneSnapshot(snap) : false;
  }

  function cancelSceneLoad(): void {
    sceneLoadTicket++;
    pendingSceneLoadRelease?.();
  }
  return {
    cancelSceneLoad,
    applyDecodedSnapshot,
    prepareHistoryRestore,
    restoreSnapshot,
    loadSceneSnapshot,
    loadEncodedScene,
  };
}

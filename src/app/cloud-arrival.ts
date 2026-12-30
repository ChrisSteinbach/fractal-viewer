/**
 * What a generated cloud owes when it lands: the upload, the view it resets
 * or restores, the framing, and the renderer a load asked for.
 */
import { ballFramingBounds } from "../view/camera-tween";
import {
  cloudHalfExtents4,
  cloudResultBalloonBall,
  type CloudRequest,
  type CloudResult,
} from "../points/cloud-worker-core";
import {
  viewTransition,
  type FourDTween,
  type FourDView,
} from "../view/four-d-view";
import type { Guides } from "./guides";
import type { LightGuides } from "./light-guides";
import type { createLiveCamera } from "./live-camera";
import type { createLiveView } from "./live-view";
import type { PendingLoadHints } from "./load-hints";
import type { createPointsCloud } from "./points-cloud";
import type { FractalScene } from "./scene";
import type { createSceneNavigation } from "./scene-navigation";
import type { AppState } from "./state-model";
import type { Ui } from "./ui";

type PointsCloud = ReturnType<typeof createPointsCloud>;
type LiveCamera = ReturnType<typeof createLiveCamera>;
type LiveView = ReturnType<typeof createLiveView>;
type Navigation = ReturnType<typeof createSceneNavigation>;

export interface CloudArrivalDeps {
  state: () => AppState;
  points: Pick<PointsCloud, "land" | "refreshStaleColors" | "matchesAuthored">;
  scene: Pick<
    FractalScene,
    | "setFourDActive"
    | "setPoints4"
    | "setPoints"
    | "fourDSliceMiddle"
    | "setLandedSphereInversionCloud"
    | "setBalloonEchoEnabled"
  >;
  ui: Pick<Ui, "updateLabels" | "setPointCount">;
  guides: Pick<Guides, "refresh" | "refreshChanged" | "subjectBall">;
  lightGuides: Pick<LightGuides, "refresh">;
  loadHints: Pick<
    PendingLoadHints,
    | "poseFor"
    | "releasePose"
    | "takeView"
    | "takeMode"
    | "takeReadyMade"
    | "view"
  >;
  fourDView: Pick<FourDView, "landMiddle" | "sliceAnchor">;
  fourDTween: Pick<FourDTween, "active">;
  camera: Pick<LiveCamera, "frameArrival">;
  cancelShowcase: () => void;
  applyFourDPose: LiveView["applyFourDPose"];
  resetFourDView: () => void;
  resetAutoOrbitView: () => void;
  applyFourDColor: () => void;
  /** The cloud on screen holds the whole slice again. */
  sliceFitsCloud: () => void;
  gestureActive: () => boolean;
  /** Whether a morph that means to be framed is in flight. */
  fitMorphing: () => boolean;
  /** A forward Surface entry owes its own fit of the object. */
  oweSurfaceFit: () => void;
  applyPresetView: Navigation["applyPresetView"];
  enterLoadedRenderMode: Navigation["enterLoadedRenderMode"];
  backdropHeld: () => boolean;
  finishBackgroundMorphHold: () => void;
  requestFlameBackdrop: () => void;
}

// Land a finished generation on the scene — everything that happens once
// the chaos game result is in hand. Runs on the worker's reply, or inline
// for the boot/fallback synchronous paths, so every step keys off the
// RESULT (and the request that produced it), never off "whatever the
// document looks like now" — except where reading live state is the point:
// the stale-color guard and applyFourDColor's mode dispatch, which
// deliberately let an edit that landed mid-flight win.
export function createCloudArrival(deps: CloudArrivalDeps) {
  const {
    points,
    scene,
    ui,
    guides,
    lightGuides,
    loadHints,
    fourDView,
    fourDTween,
    camera,
  } = deps;
  return (result: CloudResult, request: CloudRequest): void => {
    deps.cancelShowcase();
    const { wasNonFlat, reshaped, pointTilingDisclosureWasStale } = points.land(
      request,
      result,
    );
    const nonFlat = result.fourD;
    if (nonFlat !== wasNonFlat) {
      scene.setFourDActive(nonFlat);
      // Re-gate the panel and the guide boxes on the flip. The edit that
      // requested this generation refreshed both at REQUEST time — against
      // the then-displayed (old) dimensionality, correctly matching the old
      // cloud still on screen — so the arrival that actually swaps the cloud
      // must refresh them again. Harmlessly idempotent for the paths that
      // refresh anyway (applyEdit); essential for the per-slider geometry
      // path (onTransformGeometry / onFinalTransformGeometry), where a
      // w-slider drag is a geometry edit that CAN flip flatness.
      ui.updateLabels(deps.state());
      guides.refresh();
    }

    // Decide what this flatness/replacement change resets (four-d-view.ts):
    // a fresh visit to the 4D view, or the mirrored fresh visit to the 3D
    // auto-orbit.
    const transition = viewTransition(nonFlat, wasNonFlat, request.replaced);
    // The awaited load's pending pose, or null — null too for an arrival
    // still in flight from a PREVIOUS load, which must not apply (nor, via
    // releasePose below, discard) a pose the NEXT load is waiting to land
    // (load-hints.ts).
    const pendingPose = loadHints.poseFor(request);
    let poseLanded = false;
    if (transition.resetFourD) {
      if (fourDTween.active) {
        // A timeline leg's rotor glide owns the view: the fresh-visit reset
        // would stomp it mid-flight (and the glide's next advance would
        // overwrite the reset anyway — a pointless flicker). The glide lands
        // the saved pose itself; nothing to do here.
      } else if (pendingPose) {
        // The loaded document carries its own 4D framing: apply it where the
        // fresh-visit baseline would otherwise land — the first non-flat
        // arrival of a morphing load shows the destination orientation
        // immediately, and the terminal replaced arrival re-applies it rather
        // than resetting a pose the load (or a just-finished timeline glide)
        // put there. Not consumed here: the release below keys off the
        // replaced request itself, so a morph's in-between arrivals can't
        // strand the terminal one pose-less.
        deps.applyFourDPose(pendingPose);
        poseLanded = true;
      } else {
        deps.resetFourDView();
      }
    }
    // The pending pose is armed for exactly one load; that load's own
    // replaced request IS its landing (even when it lands flat — a corrupt
    // document could pair a 4D pose with flat transforms), so release it
    // here rather than inside the nonFlat-gated branch above.
    loadHints.releasePose(request);
    if (transition.resetAutoOrbit) deps.resetAutoOrbitView();

    if (result.fourD) {
      // 4D projection path: upload raw xyz + separate w; the shader applies
      // the live rotor/projection. Color likewise lives in the shader (or is
      // rebaked just below), so the result carries no color buffer.
      deps.sliceFitsCloud();
      scene.setPoints4(
        result.positions,
        result.w,
        result.pivot,
        result.radius,
        result.originRadius,
        cloudHalfExtents4(result),
        result.center,
        result.tilingOriginRadius,
        result.pointTiling?.availability === "active"
          ? result.pointTiling.kind
          : undefined,
        () => cloudResultBalloonBall(request, result),
      );
      // A replaced landing brought (or will land) its own pose, or the
      // fresh-visit reset: only an edit in place, or a step over one, can
      // outdate a saved anchor.
      fourDView.landMiddle(
        scene.fourDSliceMiddle(
          request.replaced ? undefined : fourDView.sliceAnchor,
        ),
        reshaped && !request.replaced && !poseLanded,
      );
      // setPoints4 dropped the previous cloud's color attribute; re-point the
      // shader at the CURRENT mode's source (re-baking for the baked modes).
      deps.applyFourDColor();
    } else {
      scene.setPoints(
        result.positions,
        result.colors,
        result.tilingOriginRadius,
        result.pointTiling?.availability === "active"
          ? result.pointTiling.kind
          : undefined,
        () => cloudResultBalloonBall(request, result),
      );
      points.refreshStaleColors(request);
    }
    ui.setPointCount(result.count, result.pointTiling, points.matchesAuthored);

    // The scene gates lattice echoes against LANDED geometry, and the upload
    // above installs the finite origin ball before making its echo visible.
    // A sphere-inversion sample refuses the echo the same way.
    scene.setLandedSphereInversionCloud(result.generationCount !== undefined);
    scene.setBalloonEchoEnabled(deps.state().balloonEcho);
    if (
      result.pointTiling ||
      deps.state().tiling ||
      pointTilingDisclosureWasStale
    ) {
      ui.updateLabels(deps.state());
    }

    // Auto-frame the camera on a whole-system load's fresh attractor —
    // deferred to arrival with everything else, so it frames the cloud
    // actually going on screen. While a fit-intent morph is still in
    // flight, its intermediates instead TRACK the camera onto the
    // morphing attractor's live bounds — the terminal sample's fit then
    // settles from an already-following pose instead of yanking across
    // however far the shape wandered during the tween. Deliberately reads
    // live state (morphTween/morphFinalFit/gestures): tracking is a
    // display-follow concern — "is a fit-morph showing RIGHT NOW, and is the
    // user's hand off the camera" — not a property of the request. The
    // gesture guard keeps an arrival from re-arming the chase the user's
    // grab just cancelled (cancelTween); once the hand lifts, the next
    // arrival resumes the follow, which is the same fit intent the terminal
    // sample lands anyway.
    // A preset's authored view (PRESET_VIEWS) takes the fit's place on its
    // own replaced landing, and the chase stands down while one waits: the
    // morph would otherwise follow the attractor toward a framing the
    // landing is about to replace.
    // A slider that shapes a construction moves its guides with every landing,
    // and one that bends or repeats the cloud takes a polytope's wireframe away.
    guides.refreshChanged();
    // The classic light's marker sits outside the cloud that just landed.
    lightGuides.refresh();
    // Whatever this arrival frames, a fit-intent landing leaves the camera on
    // the explorer's cloud (or a preset's view over it): a forward Surface
    // entry owes its own fit of the object (SurfaceSession.fitOwed).
    const held = deps.gestureActive();
    const fit = request.fit && !held;
    if (fit) deps.oweSurfaceFit();
    const presetView = loadHints.takeView(request);
    const subjectBall = guides.subjectBall();
    camera.frameArrival({
      held,
      fit,
      count: result.count,
      preset: presetView ? () => deps.applyPresetView(presetView) : null,
      emptyBounds: subjectBall ? ballFramingBounds(subjectBall) : null,
      track: deps.fitMorphing() && loadHints.view === null,
    });

    // A preset that declares a render-mode hint enters its renderer
    // HERE, when its whole-system replacement actually lands — not at click
    // time, when the camera still framed the previous attractor.
    // enterLoadedRenderMode carries the camera discipline that entry needs.
    // takeMode only yields for the awaited load's own replaced landing — a
    // stale replaced arrival leaves the hint armed.
    // A landing that did NOT fit the camera carries its own: a timeline
    // keyframe's saved pose, a gallery entry's or a restored document's
    // camera. That framing was authored in the renderer the hint re-enters,
    // so the entry keeps it rather than refitting over the top (a Surface
    // entry's bailout-ball fit used to cancel the pose glide this load
    // armed, on every playback).
    const target = loadHints.takeMode(request);
    const readyMade = loadHints.takeReadyMade(request);
    if (target !== null) {
      deps.enterLoadedRenderMode(target, !fit, readyMade);
    }
    if (deps.backdropHeld() && request.replaced) {
      deps.finishBackgroundMorphHold();
    } else if (
      !deps.backdropHeld() &&
      deps.state().background.mode === "flame"
    ) {
      // Ordinary geometry regeneration: the image follows the cloud only
      // after that cloud actually lands, never at slider-request time.
      deps.requestFlameBackdrop();
    }
  };
}

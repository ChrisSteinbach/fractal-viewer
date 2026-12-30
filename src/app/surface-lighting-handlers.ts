/**
 * The panel's lighting edits for Surface: the authored rig, Real light, the
 * ready-made starters, the light markers and the preview tier.
 */
import type { SurfaceCalls } from "../surface/surface-scene";
import { surfaceExposureStops } from "../surface/real-light";
import { resolveSurfaceExposure } from "../surface/surface-exposure";
import { surfaceLightingEqual } from "../look/surface-lighting";
import { setSurfaceLighting, setSurfaceRealLight } from "./state-renderers";
import type { AppState } from "./state-model";
import {
  createSurfaceLightingStarter,
  surfaceLightingStarterTip,
} from "./surface-lighting-starters";
import type { LightGuides } from "./light-guides";
import type { PendingLoadHints } from "./load-hints";
import type { FractalScene } from "./scene";
import type { createSceneRestore } from "./scene-restore";
import type { SurfaceFrames } from "./surface-frames";
import type { SurfaceSession } from "./surface-session";
import type { Ui } from "./ui";
import type { UiHandlers } from "./ui-handlers";
import type { ViewerPrefs } from "./viewer-prefs";

export interface SurfaceLightingDeps {
  state: () => AppState;
  replace: (next: AppState) => void;
  scene: Pick<FractalScene, "camera" | "invalidate"> & {
    readonly surface: SurfaceCalls<
      "setSurfaceExposure" | "setSurfaceParams" | "surfaceRealLight"
    >;
  };
  ui: Pick<Ui, "updateLabels">;
  surfaceActive: () => boolean;
  surfaceSession: Pick<SurfaceSession, "enter" | "facts">;
  surfaceFrames: Pick<
    SurfaceFrames,
    "relight" | "compute" | "previews" | "skipPreview"
  >;
  webgpuAvailable: () => boolean;
  lightGuides: Pick<LightGuides, "refresh" | "setOverRenders">;
  loadHints: Pick<PendingLoadHints, "armMode" | "armReadyMade">;
  loadSceneSnapshot: ReturnType<typeof createSceneRestore>["loadSceneSnapshot"];
  updateViewerPrefs: (patch: Partial<ViewerPrefs>) => void;
  stopShows: () => void;
  beginEdit: () => void;
  flush: () => void;
}

export function createSurfaceLightingHandlers(deps: SurfaceLightingDeps) {
  const { scene, ui, surfaceFrames, lightGuides } = deps;

  /** The exposure alone changed: the picture on screen is developed again. */
  function develop(): void {
    scene.surface.setSurfaceExposure(
      resolveSurfaceExposure(
        surfaceExposureStops(
          deps.state().surface,
          scene.surface.surfaceRealLight,
        ),
      ),
    );
  }

  return {
    onSurfaceLightingGuides: () => lightGuides.refresh(),
    // Points authors the next Surface entry and updates its placement guides.
    // An active Surface rig edit owns a fresh convergence; presence also
    // changes the compiled program and its HDR output resources.
    onSurfaceLighting: (lighting, phase) => {
      deps.stopShows();
      deps.beginEdit();
      const before = deps.state().surface.lighting;
      const changedVariant =
        (before !== undefined) !== (lighting !== undefined);
      deps.replace(setSurfaceLighting(deps.state(), lighting));
      if (deps.surfaceActive()) {
        if (changedVariant) deps.surfaceSession.enter();
        else if (before && lighting && surfaceLightingEqual(before, lighting)) {
          develop();
        } else surfaceFrames.relight(deps.state().surface);
      }
      if (phase === "commit") deps.flush();
      ui.updateLabels(deps.state());
      lightGuides.refresh();
    },
    // Real light is what the finished picture is drawn with; the previews and
    // everything compiled for them stay. A session it moves to the other
    // engine starts over there.
    onSurfaceRealLight: (realLight, phase) => {
      deps.stopShows();
      deps.beginEdit();
      const before = deps.state().surface.realLight;
      deps.replace(setSurfaceRealLight(deps.state(), realLight));
      if (deps.surfaceActive()) {
        const engineMoves = realLight
          ? surfaceFrames.compute.renderer === null && deps.webgpuAvailable()
          : deps.surfaceSession.facts.computeForRealLight;
        if (before && realLight && before.mist !== realLight.mist) {
          // Like the sun's sliders: quick pictures first.
          scene.surface.setSurfaceParams(deps.state().surface);
        } else if (before && realLight) {
          develop();
        } else if (engineMoves) deps.surfaceSession.enter();
        else surfaceFrames.relight(deps.state().surface);
      }
      if (phase === "commit") deps.flush();
      ui.updateLabels(deps.state());
    },
    onSurfaceLightingStarter: (id) => {
      // The aspect of the part of the canvas the panel leaves free.
      const portrait = scene.camera.aspect < 1;
      void deps
        .loadSceneSnapshot(
          createSurfaceLightingStarter(id, portrait),
          true,
          "snap",
        )
        .then((loaded) => {
          if (!loaded) return;
          deps.loadHints.armMode("surface");
          deps.loadHints.armReadyMade(surfaceLightingStarterTip(id));
        });
    },
    onLightMarkersToggle: (checked) => {
      deps.updateViewerPrefs({ lightMarkers: checked });
      lightGuides.setOverRenders(checked);
    },
    // The surface preview tier under user control. Off abandons an active
    // preview and starts the full render; On invalidates the parked view.
    onSurfacePreviewToggle: (checked) => {
      surfaceFrames.previews = checked;
      deps.updateViewerPrefs({ surfacePreview: checked });
      if (!checked) surfaceFrames.skipPreview();
      else scene.invalidate();
    },
    onSurfaceSkipPreview: () => surfaceFrames.skipPreview(),
  } satisfies Partial<UiHandlers>;
}

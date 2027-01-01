/**
 * The Surface renderer: how many samples it settles at, its quick and finished
 * pictures, its empty-space grid and the session that owns them. Wiring only;
 * each part decides for itself, in its own module.
 */
import { createWorkerHost } from "./worker-host";
import type { createSceneAssets } from "./scene-assets";
import type { RenderProgress } from "./render-progress";
import type { FourDView } from "../view/four-d-view";
import { SurfaceComputeRenderer } from "../surface/surface-compute";
import { SurfaceFrames } from "./surface-frames";
import type { Guides } from "./guides";
import type { LightGuides } from "./light-guides";
import { SurfaceGridRequests } from "./surface-grid-requests";
import type { parseSurfaceQuery } from "../surface/surface-query";
import { SurfaceSession } from "./surface-session";
import type { createRendererModes } from "./renderer-switch";
import type { WebgpuAccess } from "../browser/webgpu-access";
import {
  type SurfaceGridRequest,
  type SurfaceGridResult,
} from "../surface/surface-grid-worker-core";
import type { createBalloonSnapshots } from "./flame-balloon-snapshot";
import type { composeShows } from "./compose-shows";
import type { FractalScene } from "./scene";
import type { Ui } from "./ui";
import {
  effectiveSurfaceSamples,
  parseSurfaceSamplesOverride,
} from "../surface/surface-sampling";
import { parseSurfaceGridOverride } from "../surface/surface-grid-pin";
import type { createCanvasRecorder } from "./recorder";
import type { PanelInset } from "./panel-inset";
import type { AppState } from "./state-model";
import type { CameraTween } from "../view/camera-tween";
import type { composeRenderers } from "./compose-renderers";
import type { createSoftwareRendererNote } from "./software-renderer-note";
import { showRenderError } from "./page-notices";
import type { SceneSnapshot } from "./scene-snapshot";

export interface SurfaceDeps {
  /** The page's query, read for the diagnostics levers. */
  search: string;
  state: () => AppState;
  scene: FractalScene;
  ui: Ui;
  webgpu: WebgpuAccess;
  surfaceQuery: ReturnType<typeof parseSurfaceQuery>;
  surfaceActive: () => boolean;
  rendererModes: ReturnType<typeof createRendererModes>;
  rendererNote: ReturnType<typeof createSoftwareRendererNote>;
  renderProgress: RenderProgress;
  balloonSnapshots: ReturnType<typeof createBalloonSnapshots>;
  customMeshWires: ReturnType<typeof createSceneAssets>["customMeshWires"];
  customMeshBakeWires: ReturnType<
    typeof createSceneAssets
  >["customMeshBakeWires"];
  currentDocument: () => SceneSnapshot;
  refreshUi: () => void;
  // Built after this is, so asked for.
  shows: () => ReturnType<typeof composeShows>;
  recorder: () => ReturnType<typeof createCanvasRecorder>;
  panelInset: () => Pick<PanelInset, "px">;
  cameraTween: () => Pick<CameraTween, "fitToBounds">;
  fourDView: () => Pick<FourDView, "sliceThickness">;
  lightGuides: () => Pick<LightGuides, "refresh">;
  guides: () => Pick<Guides, "refresh">;
  placeSlice: () => void;
  refuseRenderer: ReturnType<typeof composeRenderers>["refuseRenderer"];
}

export function composeSurface(deps: SurfaceDeps) {
  const {
    state,
    scene,
    ui,
    webgpu,
    surfaceQuery,
    surfaceActive,
    rendererModes,
    rendererNote,
    renderProgress,
    balloonSnapshots,
    customMeshWires,
    customMeshBakeWires,
    refreshUi,
  } = deps;

  const surfaceSamplesOverride = parseSurfaceSamplesOverride(deps.search);
  // The empty-space grid's diagnostics levers (?surfacegrid=0 refuses the
  // grid; ?surfacegridres=N pins the build's resolution explicit), consumed
  // at the one request site below.
  const surfaceGridOverride = parseSurfaceGridOverride(deps.search);
  const effectiveSurfaceSettleSamples = (): number =>
    effectiveSurfaceSamples(
      state().surface.antialiasSamples,
      surfaceSamplesOverride,
    );
  const syncSurfaceSettleSamples = (): void => {
    scene.surface.setSurfaceSettleSamples(effectiveSurfaceSettleSamples());
  };
  syncSurfaceSettleSamples();
  ui.setSurfaceSamplesOverride(surfaceSamplesOverride);
  // Surface's pictures: a quick one while the view moves, the finished one once
  // it rests. That sees to what they cost.
  const surfaceFrames: SurfaceFrames = new SurfaceFrames({
    scene,
    ui,
    facts: () => surfaceSession.facts,
    active: surfaceActive,
    inGlass: () => surfaceSession.mode === "glass",
    canDraw: () => surfaceSession.canDraw,
    samples: effectiveSurfaceSettleSamples,
    recording: () => deps.recorder().recording,
    fadingIn: () => deps.shows().timelinePlayback.dips,
    viewMovedAside: () => deps.panelInset().px > 0,
    swapDue: () => deps.shows().surfaceMotion.swapDue,
    nextFrame: () => new Promise(requestAnimationFrame),
    onFinished: (picture) => {
      if (surfaceSession.mode === "glass")
        deps.shows().noteRenderProgress("glass", 1, 1);
      deps.shows().clipNotes.pictureDrawn(picture);
    },
    onBroken: () => surfaceSession.enterWithoutWebgpu("failed"),
    showError: showRenderError,
  });
  const surfaceGrid = new SurfaceGridRequests({
    scene,
    createWorker: (onResult, onError) => {
      if (typeof Worker === "undefined") return null;
      const worker = new Worker(
        new URL("../surface/surface-grid-worker.ts", import.meta.url),
        { type: "module" },
      );
      return createWorkerHost<SurfaceGridRequest, SurfaceGridResult>(
        worker,
        onResult,
        onError,
        onError,
      );
    },
    meshes: () => {
      const document = deps.currentDocument();
      return {
        assets: customMeshWires(document),
        bakes: customMeshBakeWires(document),
      };
    },
    override: surfaceGridOverride,
  });
  const surfaceSession: SurfaceSession = new SurfaceSession({
    scene,
    ui,
    webgpu,
    frames: surfaceFrames,
    grid: surfaceGrid,
    createRenderer: (...ask) => SurfaceComputeRenderer.create(...ask),
    query: surfaceQuery,
    doc: () => deps.shows().surfaceMotion.entryDocument(),
    renderMode: () => state().renderMode,
    samples: effectiveSurfaceSettleSamples,
    fitCamera: (bounds) => {
      deps.cameraTween().fitToBounds(bounds, {
        fov: scene.canonicalFov,
        aspect: scene.camera.aspect,
      });
    },
    placeSlice: () => deps.placeSlice(),
    sliceIsThick: () => deps.fourDView().sliceThickness > 0,
    refreshLightGuides: () => deps.lightGuides().refresh(),
    refreshBalloonPalette: () => balloonSnapshots.syncPalette(),
    refuse: (reason, opener) => deps.refuseRenderer(reason, opener),
    showError: showRenderError,
    refreshUi,
    onEntered: (mode) => {
      renderProgress.restart(mode);
      rendererModes.surface.activate(mode);
      refreshUi();
    },
    onRendererChanged: () => {
      if (surfaceFrames.compute.renderer === null) {
        deps.shows().clipNotes.sessionChanged();
      }
      rendererNote.update();
    },
    onReady: () => {
      deps.guides().refresh();
      refreshUi();
      // A capture can drive the tracer itself. Waiting for presentation
      // here would strand a clip that holds the live frame loop.
      if (surfaceSession.mode === "surface")
        deps.shows().noteRenderProgress("surface", 1, 1);
      else renderProgress.changed();
    },
    onFirstPicture: (mode) => {
      rendererModes.surface.ready();
      deps.shows().thumbnails.firstFrame(mode);
    },
    onLeft: (replaced) => {
      if (!replaced) rendererModes.surface.leave();
      deps.shows().thumbnails.dropStale();
      deps.guides().refresh();
      refreshUi();
      // A show or an export may have waited for this session.
      renderProgress.changed();
    },
    onWaitOver: () => renderProgress.changed(),
  });

  return {
    surfaceFrames,
    surfaceGrid,
    surfaceSession,
    syncSurfaceSettleSamples,
  };
}

/** Glass owns its device and arbitrates preview, final draws, focus and PNG. */
import type { GlassCompute } from "../glass/glass-compute";
import {
  glassQuality,
  glassShapeKey,
  type GlassPicture,
  type GlassResult,
} from "../glass/glass-compute";
import { glassGrid, type GlassPose } from "../glass/glass";
import { glassCamera, type GlassCamera } from "../glass/glass-optics";
import { glassCoreZoom, GLASS_FOCUS_LIMIT } from "../glass/glass-core";
import {
  GLASS_WEBGPU_REASON,
  GlassView,
  glassDocumentRefusal,
  glassRaster,
} from "./glass-view";
import { rotatedW } from "../view/rotor4";
import type { BlockViews } from "./block-views";
import type { FourDTween, FourDView } from "../view/four-d-view";
import type { SurfaceFrames } from "./surface-frames";
import { nextGlassPicture, nextGlassRung } from "../glass/glass-schedule";
import { glassUsesExactSpheres } from "./surface-optics-backend";
import type { SurfaceSession } from "./surface-session";
import type { WebgpuAccess } from "../browser/webgpu-access";
import type { OrbitCamera } from "../view/orbit";
import type { FractalScene } from "./scene";
import type { Ui } from "./ui";
import { type PngExportPlan } from "./still-export";
import { RenderSession } from "./render-session";
import type { createCanvasRecorder } from "./recorder";

import type { PanelInset } from "./panel-inset";
import type { AdaptiveResolution } from "./resolution-governor";
import { systemIsNonFlat } from "./state-view";
import { resolveFloorPaletteAlbedo } from "./on-screen";
import type { AppState } from "./state-model";
import type { Vec3 } from "../shape/vec";
import type { CameraTween } from "../view/camera-tween";
import { type SessionHost } from "./worker-host";

export interface GlassFlight {
  ready: Promise<GlassCompute>;
  device?: GlassCompute;
  drawing?: Promise<void>;
  /** Save PNG or a click that picks what is sharp has the device. */
  held: boolean;
  input?: {
    state: AppState;
    view: string;
    /** The scene in this view. */
    key: string;
    /** And with how many samples. */
    goal: string;
    picture: GlassPicture;
  };
  /** The `key` of the picture on screen and the samples it has, and its
   * `goal` once it is there. */
  shown: string;
  shownSamples: number;
  settled: string;
  changedAt: number;
  rung: number;
  revision: number;
  previewCount: number;
  timing?: Omit<GlassResult, "pixels">;
}

export interface GlassSessionDeps extends SessionHost {
  trackAutoBackground: () => void;
  ui: Pick<Ui, "flashToast" | "glass">;
  scene: Pick<
    FractalScene,
    | "applyCamera"
    | "camera"
    | "canvas"
    | "centeredGlassBackdropImage"
    | "exitFlameSession"
    | "exportSize"
    | "fourDWSupport"
    | "glassBackdropImage"
    | "invalidate"
    | "needsRender"
    | "render"
    | "renderGlass"
    | "setFlameImage"
    | "setRot4"
  >;
  webgpu: Pick<WebgpuAccess, "askForGlass" | "available" | "card">;
  fourDView: Pick<FourDView, "effectiveSliceCenter" | "matrix" | "sliceAnchor">;
  orbit: OrbitCamera;
  recorder: Pick<ReturnType<typeof createCanvasRecorder>, "recording">;
  surfaceFrames: Pick<SurfaceFrames, "previews">;
  surfaceSession: Pick<SurfaceSession, "fitOwed">;
  blockViews: Pick<BlockViews, "sliceOutgrewCloud">;
  cameraTween: Pick<CameraTween, "fitToBounds">;
  adaptiveResolution: Pick<AdaptiveResolution, "rest">;
  fourDTween: Pick<FourDTween, "active">;
  panelInset: Pick<PanelInset, "px">;
  liveBackgroundSource: "flame" | "gradient";
  advanceFourDPose: (dt: number) => void;
  goOnWithoutPicture: () => void;
  createDevice: () => Promise<GlassCompute>;
  innerWidth: () => number;
}
export function createGlassSession(app: GlassSessionDeps) {
  const {
    ui,
    scene,
    webgpu,
    fourDView,
    orbit,
    recorder,
    surfaceFrames,
    surfaceSession,
    blockViews,
    cameraTween,
    adaptiveResolution,
    fourDTween,
    panelInset,
    advanceFourDPose,
    goOnWithoutPicture,
    refreshUi,
    guides,
    thumbnails,
    renderProgress,
    noteRenderProgress,
    trackAutoBackground,
  } = app;
  let glassDoorState: AppState | undefined;
  let glassDoorReason: string | null = null;

  function refreshGlassEligibility(): string | null {
    if (glassDoorState !== app.state) {
      glassDoorState = app.state;
      glassDoorReason = glassDocumentRefusal(app.state);
    }
    const exact = glassUsesExactSpheres(app.state.sphereInversion);
    const available = webgpu.card && (!exact || webgpu.available);
    const reason = available ? glassDoorReason : GLASS_WEBGPU_REASON;
    ui.glass.setEligibility(reason);
    return reason;
  }
  /** Glass has what it needs to draw this frame of a clip, and has drawn it. */
  async function settleGlass(now: number): Promise<void> {
    const flight = glassFlight;
    if (!flight) return;
    await flight.ready.catch(() => undefined);
    await flight.drawing;
    if (flight !== glassFlight) return;
    tickGlass(now, false, true);
    await flight.drawing;
  }
  // Glass shares the staged first-frame gate, with one owner of its GPU
  // queue. Preview work finishes so a continuous drag always gets pictures.
  // A stale full-detail render yields at the engine's next submission.
  const glassView = new GlassView();
  let glassFlight: GlassFlight | undefined;

  function failGlass(error: unknown): void {
    console.error(error);
    ui.flashToast(
      error instanceof Error ? error.message : "Glass render failed.",
    );
    glassSession.exit();
  }

  const glassSession = new RenderSession<never>({
    start: () => {
      const flight: GlassFlight = {
        ready: app.createDevice(),
        held: false,
        shown: "",
        shownSamples: 0,
        settled: "",
        changedAt: 0,
        rung: 1,
        revision: 0,
        previewCount: 0,
      };
      glassFlight = flight;
      void flight.ready.then(
        (device) => {
          if (glassFlight !== flight) {
            device.destroy();
            return;
          }
          flight.device = device;
          scene.invalidate();
        },
        (error: unknown) => {
          if (glassFlight !== flight) return;
          failGlass(error);
          void webgpu.askForGlass();
        },
      );
      return {
        post: () => {},
        terminate: () => {
          glassFlight = undefined;
          flight.device?.destroy();
          scene.exitFlameSession();
        },
      };
    },
    activate: () => {
      app.mode.activate();
      if (surfaceSession.fitOwed) {
        const formula = glassView.formulaFor(app.state);
        if (formula) {
          const fit = glassGrid(formula.ball, glassPose(), app.state.glass);
          const [x, y, z] = fit.center;
          const radius = fit.bound;
          surfaceSession.fitOwed = false;
          cameraTween.fitToBounds(
            {
              minX: x - radius,
              maxX: x + radius,
              minY: y - radius,
              maxY: y + radius,
              minZ: z - radius,
              maxZ: z + radius,
              minR: 0,
              maxR: radius,
            },
            { fov: orbit.fov, aspect: scene.camera.aspect },
          );
        }
      }

      // Finish the preview from an ungoverned raster before Glass starts
      // applying its own moving resolution.
      adaptiveResolution.rest();
      guides.refresh();
      refreshUi();
      scene.invalidate();
    },
    deactivate: () => {
      if (!app.mode.leave()) return;
      guides.refresh();
      refreshUi();
      scene.invalidate();
      goOnWithoutPicture();
    },
    clearNotes: () => {
      ui.glass.setProgress("");
      ui.glass.setZoomLimited(false);
    },
    resetProgress: () => {
      renderProgress.restart("glass");
      ui.glass.setProgress("Preparing Glass…");
    },
    onFirstFrame: () => {
      app.mode.ready();
      thumbnails.firstFrame("glass");
    },
  });

  function glassIsNonFlat(): boolean {
    return glassView.formulaFor(app.state)?.fourD ?? systemIsNonFlat(app.state);
  }

  function glassPose(): GlassPose | null {
    if (!glassIsNonFlat()) return null;
    const rotor = fourDView.matrix();
    const support = scene.fourDWSupport(rotor);
    return {
      rotor,
      slice:
        rotatedW(rotor, fourDView.sliceAnchor) +
        fourDView.effectiveSliceCenter(support, !blockViews.sliceOutgrewCloud) *
          support,
    };
  }

  function glassCameraForView(centered: boolean) {
    const camera = glassCamera(
      orbit.position(),
      orbit.target,
      orbit.up(),
      scene.camera.fov,
    );
    if (!centered) {
      camera.shiftX =
        -Math.min(0.5, panelInset.px / Math.max(1, app.innerWidth())) / 2;
    }
    return camera;
  }

  function glassPictureForView(
    pose: GlassPose | null,
    camera: GlassCamera,
    width: number,
    height: number,
    software: boolean,
    backgroundImage = scene.glassBackdropImage(),
  ): GlassPicture {
    const picture = glassView.picture(
      app.state,
      pose,
      camera,
      width,
      height,
      software,
    );
    if (picture.settings.surroundings === "scene") {
      picture.frame.backgroundImage = backgroundImage;
      const albedo = resolveFloorPaletteAlbedo(
        app.state,
        app.liveBackgroundSource,
        "surface",
      );
      if (albedo) picture.frame.room.floorAlbedo = albedo;
    }
    return picture;
  }

  function tickGlass(
    now: number,
    force: boolean,
    settleImmediately = false,
  ): void {
    const flight = glassFlight;
    if (!flight) return;
    if (glassDoorState !== app.state) {
      const reason = refreshGlassEligibility();
      if (reason) {
        ui.flashToast(reason);
        glassSession.exit();
        return;
      }
      // The color source decides which palette an Auto backdrop follows.
      if (app.state.background.mode === "auto") trackAutoBackground();
    }
    if (glassIsNonFlat()) {
      if (fourDTween.active) advanceFourDPose(0);
      scene.setRot4(fourDView.matrix());
    }
    // Glass traces its own camera, but the backdrop is drawn from the
    // scene's, so the two must stay the same view.
    scene.applyCamera(orbit);
    if (force || scene.needsRender || recorder.recording) {
      if (glassSession.hasFirstFrame) scene.renderGlass();
      else scene.render();
    }

    const device = flight.device;
    if (!device || flight.held) return;
    const { width, height } = scene.canvas;
    if (width === 0 || height === 0) return;
    const pose = glassPose();
    const camera = glassCameraForView(false);
    const backgroundImage = scene.glassBackdropImage();
    const view = JSON.stringify([
      pose,
      camera,
      width,
      height,
      backgroundImage?.revision,
    ]);
    if (flight.input?.state !== app.state || flight.input.view !== view) {
      const picture = glassPictureForView(
        pose,
        camera,
        width,
        height,
        device.gpu.software,
        backgroundImage,
      );
      const { backgroundImage: image, ...frameSettings } = picture.frame;
      ui.glass.setZoomLimited(
        !picture.formula &&
          picture.settings.look === "sealed" &&
          glassCoreZoom(picture.ball.extent, orbit.target, camera) >
            GLASS_FOCUS_LIMIT,
      );
      const key = JSON.stringify([
        glassShapeKey(picture),
        frameSettings,
        image?.revision,
      ]);
      const goal = JSON.stringify([key, picture.settings.samples]);
      if (flight.input?.goal !== goal) {
        flight.changedAt = now;
        flight.revision++;
        renderProgress.restart("glass");
        if (flight.settled === goal) noteRenderProgress("glass", 1, 1);
      }
      flight.input = { state: app.state, view, picture, key, goal };
    }
    if (flight.drawing) return;
    const { picture, key, goal } = flight.input;
    const next = nextGlassPicture({
      current: settleImmediately || flight.shown === key,
      finished: flight.settled === goal,
      restedMs: settleImmediately ? Infinity : now - flight.changedAt,
      previews: surfaceFrames.previews,
      started: glassSession.hasFirstFrame,
    });
    if (next === null) return;
    const moving = next === "quick";

    const rung = moving ? flight.rung : 0;
    const size = glassRaster(
      width,
      height,
      device.gpu.maxPixels,
      device.gpu.software,
      rung,
    );
    const render = {
      ...picture,
      frame: { ...picture.frame, ...size },
      quality: glassQuality(
        picture.formula?.fourD ?? picture.system.fourD,
        device.gpu.software,
        rung,
        moving,
      ),
      preview: moving,
    };
    if (moving && picture.formula?.fourD) {
      // A 4D turn fills the entire field. Keep that work at the moving
      // rung while the stationary frame returns to the full 160³ grid.
      render.quality.size = Math.min(96, render.quality.size);
    }
    const cancelled = () =>
      glassFlight !== flight ||
      flight.held ||
      (!moving && flight.input?.goal !== goal);
    const show = ({ pixels, width, height, samples }: GlassResult) => {
      scene.setFlameImage(pixels, width, height);
      scene.renderGlass();
      flight.shown = key;
      flight.shownSamples = samples;
      glassSession.markFirstFrame();
    };
    const start = performance.now();
    const label = device.gpu.software
      ? "Glass · WebGPU (software)"
      : "Glass · WebGPU";
    if (moving) ui.glass.setProgress(`${label} · preview`);
    flight.drawing = device
      .render(render, {
        samples: moving ? 1 : picture.settings.samples,
        resume: !moving,
        // An exported frame is only ever the finished picture, and grain that
        // is gone does not come back when the samples start anew.
        refined: (image) => {
          const better =
            flight.shown !== key || image.samples > flight.shownSamples;
          if (better && !settleImmediately && !cancelled()) show(image);
        },
        cancelled,
        progress: (done, total) => {
          if (!moving && !cancelled())
            ui.glass.setProgress(
              `${label} · ${String(done)}/${String(total)} samples`,
              done / total,
            );
        },
      })
      .then((image) => {
        if (cancelled()) return;
        show(image);
        const { pixels: _, ...timing } = image;
        flight.timing = { ...timing, totalMs: performance.now() - start };
        flight.settled = moving ? "" : goal;
        if (moving) {
          flight.previewCount++;
          if (flight.previewCount === 1) return;
          flight.rung = nextGlassRung(rung, flight.timing.totalMs);
        } else {
          noteRenderProgress("glass", 1, 1);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled()) failGlass(error);
      })
      .finally(() => {
        flight.drawing = undefined;
      });
  }

  function glassPngPlan(scale: number): PngExportPlan {
    const flight = glassFlight;
    const { width, height } = scene.exportSize(scale);
    // Freeze the scene, camera, slice and backdrop before the export modal
    // starts yielding. Band coordinates remain in the full centered frame.
    scene.applyCamera(orbit);
    const picture = glassPictureForView(
      glassPose(),
      glassCameraForView(true),
      width,
      height,
      false,
    );
    return {
      detail: `${String(width)} × ${String(height)} · Glass`,
      predictedMs: null,
      cancellable: true,
      holdsSurfaceTracer: false,
      capture: async (run) => {
        if (!flight || glassFlight !== flight || flight.held || run.cancelled)
          return null;
        flight.held = true;
        try {
          const device = await flight.ready;
          await flight.drawing;
          if (glassFlight !== flight || run.cancelled) return null;
          // savePng has just waited for the background drawn for this view.
          if (picture.settings.surroundings === "scene") {
            picture.frame.backgroundImage = scene.centeredGlassBackdropImage();
          }
          picture.quality = glassQuality(
            picture.formula?.fourD ?? picture.system.fourD,
            device.gpu.software,
          );
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          if (!ctx) throw new Error("Glass export canvas unavailable");
          await device.capture(
            picture,
            (band, y) => {
              ctx.putImageData(
                new ImageData(band.pixels, band.width, band.height),
                0,
                y,
              );
            },
            {
              samples: picture.settings.samples,
              cancelled: () => run.cancelled || glassFlight !== flight,
              progress: (done, total) => run.report(done / total),
            },
          );
          const blob = await new Promise<Blob | null>((resolve) =>
            canvas.toBlob(resolve),
          );
          return blob ? { width, height, blob } : null;
        } catch (error) {
          if (run.cancelled || glassFlight !== flight) return null;
          throw error;
        } finally {
          flight.held = false;
        }
      },
    };
  }

  /** What rounded Glass shows at a click. A picture in progress gives way, and
   * starts again. */
  async function glassPlaceAt(
    across: number,
    up: number,
  ): Promise<Vec3 | null | undefined> {
    const flight = glassFlight;
    if (!flight?.device || !flight.input || flight.held) return undefined;
    const { picture } = flight.input;
    const { width, height } = picture.frame;
    const at = (share: number, pixels: number) =>
      Math.min(Math.floor(share * pixels), pixels - 1);
    flight.held = true;
    try {
      await flight.drawing;
      if (glassFlight !== flight) return undefined;
      const place = await flight.device.placeAt(picture, [
        at(across, width),
        at(1 - up, height),
      ]);
      return glassFlight === flight ? place : undefined;
    } catch (error) {
      if (glassFlight === flight) failGlass(error);
      return undefined;
    } finally {
      flight.held = false;
    }
  }

  return {
    glassSession,
    failGlass,
    refreshGlassEligibility,
    glassIsNonFlat,
    glassPlaceAt,
    glassPngPlan,
    tickGlass,
    settleGlass,
    get flight(): Readonly<GlassFlight> | undefined {
      return glassFlight;
    },
  };
}

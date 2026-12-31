/**
 * A Surface session, from its start to its end.
 *
 * A start plans what to draw (surface-plan.ts), hands it to the scene and waits
 * for the tracer: for the WebGPU renderer, or for the WebGL program to be
 * linked, which takes up to half a minute with folds. The points stay on screen
 * until then, although Surface has the canvas already, and nothing blocks the
 * page. The pictures after that are surface-frames.ts.
 *
 * WebGPU that fails, at the start or later, is not the end: the session enters
 * again and draws on WebGL. A WebGL tracer that fails is, and the points come
 * back. The Glass button's exact spheres are such a session too, with rows of
 * their own in the panel.
 */
import type { SurfaceCalls } from "../surface/surface-scene";
import { latticeCameraFitBounds } from "../shape/lattice-march";
import type { SurfaceMaterialSlots } from "../distance/surface-material-wire";
import type { Bounds } from "../shape/types";
import { surfaceColorLUT } from "./control-spec-color";
import type { GlassPanel } from "./glass-panel";
import type { SurfaceComputeBlock } from "../browser/render-backend";
import { RenderSession, type RenderSessionHandle } from "./render-session";
import type { FractalScene } from "./scene";
import type { AppState, RenderMode } from "./state-model";
import { SurfaceComputeUnavailableError } from "../surface/surface-compute-setup";
import type { SurfaceComputeRenderer } from "../surface/surface-compute";
import {
  SurfaceDoor,
  type Opener,
  type SurfaceEntry,
  type SurfaceSessionMode,
} from "./surface-door";
import type { SurfaceFrames } from "./surface-frames";
import type { SurfaceGridRequests } from "./surface-grid-requests";
import { sessionLight } from "../surface/surface-params";
import {
  planSurface,
  type SurfaceFraming,
  type SurfaceInstaller,
  type SurfacePlan,
} from "./surface-plan";
import {
  newSurfaceSession,
  noSurfaceSession,
  type SurfaceSessionFacts,
} from "./surface-session-facts";
import type { SurfaceQuery } from "../surface/surface-query";
import type { Ui } from "./ui";
import type { WebgpuAccess } from "../browser/webgpu-access";

export interface SurfaceSessionDeps {
  readonly scene: SurfaceInstaller &
    Pick<FractalScene, "invalidate" | "setGuidesVisible"> & {
      readonly surface: SurfaceCalls<
        | "abandonSurfacePreview"
        | "abandonSurfaceSettle"
        | "compileSurfaceMaterial"
        | "exitSurfaceComputeSession"
        | "failSurfaceRealLight"
        | "probeSurfaceProgram"
        | "setSurfaceBalloon"
        | "setSurfaceColorLUT"
        | "setSurfaceComputeRayCap"
        | "setSurfaceDisplayActive"
        | "setSurfaceGroundPlane"
        | "setSurfaceMaterials"
        | "setSurfaceParams"
        | "setSurfaceSettleSamples"
        | "surfaceRealLight"
        | "waitForSurfaceProgramContextLoss"
      >;
    };
  readonly ui: Pick<
    Ui,
    | "flashReason"
    | "flashToast"
    | "setFourDSlabAvailable"
    | "setSurfaceProgress"
    | "setSurfaceSessionKind"
  > & { readonly glass: Pick<GlassPanel, "setProgress"> };
  readonly webgpu: WebgpuAccess;
  readonly frames: Pick<SurfaceFrames, "drawFirst" | "reset"> & {
    readonly compute: Pick<
      SurfaceFrames["compute"],
      "begin" | "end" | "renderer"
    >;
  };
  readonly grid: Pick<SurfaceGridRequests, "cancel" | "request">;
  readonly createRenderer: typeof SurfaceComputeRenderer.create;
  /** The scene as the session draws it. A timeline leg that enters a session
   * draws its departure while the document holds its arrival. */
  readonly doc: () => AppState;
  readonly renderMode: () => RenderMode;
  /** Samples a pixel of the finished picture. */
  readonly samples: () => number;
  readonly query: SurfaceQuery;
  readonly fitCamera: (bounds: Bounds) => void;
  /** Give the scene the 4D view as it stands. */
  readonly placeSlice: () => void;
  readonly sliceIsThick: () => boolean;
  readonly refreshLightGuides: () => void;
  readonly refreshBalloonPalette: () => void;
  /** Say why no session starts, to whoever opened the scene. */
  readonly refuse: (reason: string, opener: Opener | null) => void;
  readonly showError: (message?: string) => void;
  readonly refreshUi: () => void;

  /** The session has the canvas and the panel. Its first picture is on the way,
   * and the points stay on screen until then. */
  readonly onEntered: (mode: SurfaceSessionMode) => void;
  /** Its WebGPU renderer has come, or it has none any more. */
  readonly onRendererChanged: () => void;
  /** The tracer is ready. */
  readonly onReady: () => void;
  /** The current generation has a picture a thumbnail can use. */
  readonly onFirstPicture: (mode: SurfaceSessionMode) => void;
  /** The session is over: by itself, or because another renderer (`replaced`)
   * was chosen. */
  readonly onLeft: (replaced: boolean) => void;
  /** An entry that waited for the graphics card has happened, or never will. */
  readonly onWaitOver: () => void;
}

export class SurfaceSession {
  /** What the session on screen decided when it started. */
  facts: SurfaceSessionFacts = noSurfaceSession();
  /** Whose button the session on screen belongs to. */
  mode: SurfaceSessionMode = "surface";
  /** The camera still shows the scene as its cloud needed it, for the scene has
   * just been opened. The next session whose object is not that cloud moves it
   * once. Every later one leaves the view that the user has found: moving it
   * each time reset a zoom with the next switch of renderers, and a keyframe's
   * saved view with every playback. */
  fitOwed = true;
  /** Which session it is. Each has its own number, so an answer that comes late,
   * or a timeline leg, can tell whether its session is still the one. */
  serial = 0;
  private entry: SurfaceEntry | null = null;
  private readonly door: SurfaceDoor;
  private drawable = false;
  private readonly shell: RenderSession<never>;

  constructor(private readonly app: SurfaceSessionDeps) {
    this.door = new SurfaceDoor({
      webgpu: app.webgpu,
      renderMode: app.renderMode,
      start: (entry) => {
        this.entry = entry;
        this.mode = entry.mode;
        this.shell.enter();
      },
      onWaitOver: app.onWaitOver,
    });
    this.shell = new RenderSession<never>({
      start: () => this.start(),
      // The note beside the button is about the scene and outlives a session.
      clearNotes: () => {},
      resetProgress: () => {},
      activate: () => this.activate(),
      deactivate: () => this.deactivate(),
      onFirstFrame: () => {
        const { opener } = this;
        const notice = [opener?.tip, this.facts.webglFinishNotice]
          .filter(Boolean)
          .join(" ");
        if (notice) app.ui.flashReason(notice);
        if (opener) opener.tip = null;
        app.onFirstPicture(this.mode);
      },
    });
  }

  /** Whether the app shows this session's renderer. */
  get active(): boolean {
    return this.app.renderMode() === this.mode;
  }

  /** Whether its tracer can draw yet. */
  get canDraw(): boolean {
    return this.drawable;
  }

  /** A completed picture has been presented by this generation. */
  get hasFirstFrame(): boolean {
    return this.shell.hasFirstFrame;
  }

  /** An entry waits for the graphics card's answer, so Surface is about to
   * open. */
  get opening(): boolean {
    return this.door.waiting;
  }

  get pendingMode(): SurfaceSessionMode | null {
    return this.door.pendingMode;
  }

  /** Start a session, in place of one that runs. Unless told otherwise it
   * belongs to the same button, and somebody pressed that or changed the
   * scene. */
  enter(entry: Partial<SurfaceEntry> = {}): void {
    const { mode } = this;
    this.door.enter({ mode, opener: null, keepCamera: false, ...entry });
  }

  /** Who opened the session on screen, or the last one. */
  private get opener(): Opener | null {
    return this.entry?.opener ?? null;
  }

  /** Another renderer was chosen, so an entry that waits must not happen. */
  supersede(): void {
    this.door.supersede();
  }

  /** WebGPU failed it: enter again and draw on WebGL. */
  enterWithoutWebgpu(why: SurfaceComputeBlock): void {
    this.app.webgpu.failed(why);
    // A scene that opened by itself still does, so the start may refuse a
    // wait of many minutes.
    this.enter({ opener: this.opener });
  }

  exit(): void {
    this.shell.exit();
  }

  private start(): RenderSessionHandle<never> {
    const { app, opener, mode } = this;
    const { webgpu, query } = app;
    const doc = app.doc();
    this.serial++;
    this.facts = newSurfaceSession(doc);
    try {
      const plan = planSurface({
        doc,
        glass: mode === "glass",
        unasked: opener !== null,
        means: {
          compute: webgpu.available,
          computeForced: query.computeForced,
          computeSupported: webgpu.supported,
          computeRefusal: webgpu.refusal,
        },
        latticeFade: query.latticeFade,
      });
      if ("refusal" in plan) {
        if (plan.inPassing) app.ui.flashToast(plan.refusal);
        else app.refuse(plan.refusal, opener);
        this.exitSoon();
      } else {
        this.install(plan, doc);
        void (plan.compute
          ? this.awaitRenderer(plan.compute, plan.materials, doc)
          : this.awaitProgram());
      }
    } catch (error) {
      console.error(
        "Surface render failed to build; returning to explorer.",
        error,
      );
      app.showError();
      this.exitSoon();
    }
    return { post: () => {}, terminate: () => this.endRenderer() };
  }

  /** The shell takes hold of a session only when its start returns, so the end
   * waits for that. */
  private exitSoon(): void {
    const { serial } = this;
    queueMicrotask(() => {
      if (serial === this.serial) this.exit();
    });
  }

  /** Put the planned object, its materials and its light into the scene. */
  private install(plan: SurfacePlan, doc: AppState): void {
    const { app } = this;
    const { scene, ui, grid } = app;
    const glass = this.mode === "glass";
    this.facts = plan.facts;
    ui.setSurfaceSessionKind(plan.panel);
    if (plan.facts.is4D)
      ui.setFourDSlabAvailable(plan.facts.slabAvailable, plan.slabReason);
    // The scene may still hold the last session's balloon, and its installers
    // refuse a tiled system beside one.
    if (doc.tiling && !glass)
      scene.surface.setSurfaceBalloon(false, doc.balloonRadius);
    plan.install(scene);
    if (plan.facts.is4D) app.placeSlice();
    if (plan.facts.forwardRadius !== null) app.refreshLightGuides();
    this.aimCamera(plan.framing);
    if (plan.grid) {
      grid.request(plan.grid.de, {
        tiled: plan.grid.tiled,
        balloon: doc.balloonEcho ? doc.balloonRadius : null,
      });
    } else grid.cancel();
    const balloon = doc.balloonEcho && !glass;
    if (balloon) app.refreshBalloonPalette();
    scene.surface.setSurfaceBalloon(balloon, doc.balloonRadius);
    scene.surface.setSurfaceMaterials(plan.materials);
    // The scene leaves the floor out itself where a balloon takes its place.
    scene.surface.setSurfaceGroundPlane(doc.groundPlane);
    scene.surface.setSurfaceSettleSamples(app.samples());
    scene.surface.setSurfaceParams(doc.surface);
    const ramp = surfaceColorLUT(doc);
    if (ramp) scene.surface.setSurfaceColorLUT(ramp);
  }

  private aimCamera(framing: SurfaceFraming | null): void {
    if (
      framing === null ||
      !this.fitOwed ||
      this.entry?.keepCamera ||
      this.mode === "glass"
    ) {
      return;
    }
    this.fitOwed = false;
    this.app.fitCamera(framingBounds(framing));
  }

  /** WebGPU: the device and its pipelines. Compiling never blocks the page. */
  private async awaitRenderer(
    { target, colors, traps }: NonNullable<SurfacePlan["compute"]>,
    materials: SurfaceMaterialSlots | null,
    doc: AppState,
  ): Promise<void> {
    const { app, serial } = this;
    const { opticsBackend } = this.facts;
    try {
      const renderer = await app.createRenderer(target, colors, traps, {
        materials,
        lighting:
          sessionLight(doc.surface, opticsBackend !== undefined).lighting !==
          undefined,
        opticsBackend,
      });
      if (!this.live(serial)) {
        renderer.destroy();
        return;
      }
      this.begin(renderer);
      this.ready();
    } catch (error) {
      if (!this.live(serial)) return;
      console.warn(
        "Surface compute unavailable; falling back to the WebGL tracer.",
        error,
      );
      // No card for this page may be over in a moment. A device or a pipeline
      // that failed does not recover.
      this.enterWithoutWebgpu(
        error instanceof SurfaceComputeUnavailableError
          ? "unavailable"
          : "failed",
      );
    }
  }

  private begin(renderer: SurfaceComputeRenderer): void {
    const { app } = this;
    const { scene } = app;
    app.frames.compute.begin(renderer);
    const mine = (): boolean => app.frames.compute.renderer === renderer;
    // What one frame may ask of this device: the view stays below it, and a
    // saved picture is drawn in tiles that do.
    scene.surface.setSurfaceComputeRayCap(
      app.query.maxRays ?? renderer.maxFrameRays,
    );
    console.info(
      `Surface render: WebGPU compute tracer active${
        renderer.adapterLabel ? ` (${renderer.adapterLabel})` : ""
      }.`,
    );
    app.onRendererChanged();
    renderer.onRealLightFailed = () => {
      if (!mine()) return;
      this.facts.realLightFailed = true;
      scene.surface.failSurfaceRealLight();
      app.refreshUi();
    };
    if (scene.surface.surfaceRealLight)
      renderer.prepareRealLight(app.sliceIsThick());
    renderer.onLost = () => {
      if (!mine()) return;
      console.warn(
        "Surface compute device lost; re-entering via the WebGL tracer.",
      );
      this.enterWithoutWebgpu("failed");
    };
  }

  /** WebGL: the link of the tracer's program. Drawing before it is done would
   * spend all of its time inside one frame, with the page blocked. */
  private async awaitProgram(): Promise<void> {
    const { app, serial } = this;
    try {
      await app.scene.surface.compileSurfaceMaterial();
      if (!this.live(serial)) return;
      // Done is not good: a driver whose compiler crashed says so only when the
      // program is used.
      if (!app.scene.surface.probeSurfaceProgram())
        throw new Error("surface tracer program failed to link");
      this.ready();
    } catch (error) {
      if (!this.live(serial)) return;
      console.error(
        "Surface tracer failed to compile; returning to explorer.",
        error,
      );
      const lost = await app.scene.surface.waitForSurfaceProgramContextLoss();
      if (!this.live(serial)) return;
      app.showError(
        lost
          ? "WebGL context lost — Surface could not start."
          : "Surface could not start — its WebGL program failed.",
      );
      this.exit();
    }
  }

  /** Whether the session that asked is still the one on screen. */
  private live(serial: number): boolean {
    return serial === this.serial && this.active;
  }

  private ready(): void {
    const { app } = this;
    const { serial } = this;
    this.drawable = true;
    app.onReady();
    if (!this.live(serial)) return;
    app.scene.invalidate();
    app.frames.drawFirst(() => {
      if (this.live(serial)) this.shell.markFirstFrame();
    });
  }

  private endRenderer(): void {
    const { app } = this;
    this.drawable = false;
    app.frames.compute.end();
    this.facts.realLightFailed = false;
    app.scene.surface.exitSurfaceComputeSession();
    app.onRendererChanged();
  }

  private activate(): void {
    const { scene, frames, onEntered } = this.app;
    frames.reset();
    scene.surface.setSurfaceDisplayActive(true);
    // The guides are only hidden here. Taking them down links their materials
    // anew, and a driver that links one program after another would put that
    // behind the tracer's. They go when the tracer is ready.
    scene.setGuidesVisible(false);
    onEntered(this.mode);
  }

  private deactivate(): void {
    const { scene, ui, grid, onLeft } = this.app;
    const { active, mode } = this;
    scene.surface.setSurfaceDisplayActive(false);
    // Nothing steps these outside a session, and the next one must not go on
    // with them.
    scene.surface.abandonSurfaceSettle();
    scene.surface.abandonSurfacePreview();
    ui.setSurfaceProgress(null);
    if (mode === "glass") ui.glass.setProgress("");
    grid.cancel();
    this.facts = noSurfaceSession();
    ui.setFourDSlabAvailable(true);
    ui.setSurfaceSessionKind(null);
    if (active) {
      this.mode = "surface";
      // The points come back onto the canvas that the tracer had.
      scene.invalidate();
    }
    onLeft(!active);
  }
}

function framingBounds(framing: SurfaceFraming): Bounds {
  if ("cell" in framing) {
    // One cell, never the whole lattice: the cloud is of the untiled object,
    // and the view that fits it starts in the middle of the floor.
    const { h, radius } = framing.cell;
    return latticeCameraFitBounds(h, radius, framing.fourD);
  }
  const r = framing.ball;
  return {
    minX: -r,
    maxX: r,
    minY: -r,
    maxY: r,
    minZ: -r,
    maxZ: r,
    minR: 0,
    maxR: r,
  };
}

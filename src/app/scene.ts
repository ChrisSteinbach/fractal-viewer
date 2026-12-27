import {
  packSurfaceBalloonPalette,
  packSurfaceBalloonTint,
} from "./surface-material";
import { PointsScene, type PointsHost } from "./points-scene";
import { PointsSceneViews, type ViewHost } from "./points-scene-views";
import { GuideScene } from "./guide-scene";
import { PictureScene, type PictureHost } from "./picture-scene";
import { SolidScene } from "./solid-scene";
import { SurfaceScene } from "./surface-scene";
import { exportImageFrom, type ExportImage } from "./scene-image";
import * as THREE from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import { buildBalloonFromBall } from "../fractal/balloon-de";
import type { Balloon } from "../fractal/balloon-de";
import { clamp } from "../fractal/vec";
import type { Vec3 } from "../fractal/types";
import type { Mat4 } from "../fractal/flame";
import { type PresentationFloorSpec } from "../fractal/presentation-floor";
export type { ClassicLightGuideSpec } from "./guide-scene";
export { SURFACE_CAPTURE_PREDICT_CEILING_MS } from "./surface-scene-job";

import { DEFAULT_CAMERA_FOV, type OrbitCamera } from "./orbit";
import type { LegDipVeil } from "./leg-dip";
import { contextAntialias } from "./constants";
import { SurfaceCaptureCostError } from "./capture-cost";
import type { BackgroundGradient, BackgroundShape } from "./background";
import type { SolidParams } from "./state";
import type { SurfaceGroundPlaneSpec } from "./surface-material";
import type { SurfaceLight } from "../fractal/surface-exposure";
import { unmaskedWebglRenderer } from "./render-backend";
import { type TraceBackgroundImage } from "../fractal/surface-background-layer";
import type { FlameBackdropImage } from "./flame-backdrop-generator";

// Authored point/guide colors are already sRGB, so render them verbatim
// instead of running Three.js's sRGB<->linear conversions.
THREE.ColorManagement.enabled = false;

export {
  FOUR_D_VERTEX,
  FOUR_D_FRAGMENT,
  BALLOON_ECHO_VERTEX,
} from "./points-scene-materials";
/**
 * Hard cap on an export's drawing-buffer long side, on top of the
 * device's own `maxTextureSize`: the glow composer chain re-allocates
 * half-float targets at the export size, so an unbounded multiple could
 * transiently demand gigabytes of GPU memory and lose the WebGL context.
 * 8192 px still covers a ~27-inch print at 300 dpi.
 */
const EXPORT_MAX_LONG_SIDE = 8192;

export type { ExportImage } from "./scene-image";

export type { PointsInteractionView } from "./points-scene-views";
/** One compute-export band. `layers` is Surface's retained background
 * sidecar; when present the scene composes it against the capture-frozen live
 * source before bands are assembled. */
export interface SurfaceComputeCaptureBand {
  pixels: Uint8Array;
  layers?: Uint8Array;
  /** A lit band's averaged light, which a camera exposure develops. */
  light?: SurfaceLight;
}

/** Owns the live camera, renderer and capture overrides. Each drawing
 * owner sees those same objects even while a save centers the projection.
 * The application talks to this facade to coordinate the active renderer. */
export class FractalScene {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;

  private readonly points: PointsScene;
  private readonly views: PointsSceneViews;
  private readonly pointsViewGrid: HTMLElement | null;

  private readonly guides: GuideScene;
  private readonly picture: PictureScene;
  // The timeline dip's veil (leg-dip.ts): while a leg that cannot morph
  // plays, every canvas paint ends by laying the backdrop, with the
  // departure's held frame mixed over it, across the whole canvas. Null
  // while no dip runs. The quads share the backdrop texture and the held
  // frame; both blend, so one draw path serves the opaque and the
  // translucent phases.
  private veil: LegDipVeil | null = null;
  private veilStill: THREE.FramebufferTexture | null = null;
  private readonly veilBackdropQuad: FullScreenQuad;
  private readonly veilStillQuad: FullScreenQuad;
  /** A paint laid the veil since the last {@link finishVeilFrame}. */
  private veilPainted = false;

  /** The canvas, which Glass shares, came back empty and needs its picture once
   * more. A copy kept for that would cost as much memory as the largest export. */
  onFlameImageLost: (() => void) | null = null;
  private readonly solid: SolidScene;

  /** Live viewport size, kept for {@link syncProjection}. */
  private viewportWidth: number;
  private viewportHeight: number;

  /**
   * Horizontal strip (CSS px) on the right edge covered by the control-panel
   * overlay. While non-zero, {@link syncProjection} designs the
   * projection for the UNCOVERED region — the camera's `aspect` (which the
   * fit math in orbit.ts/camera-tween.ts reads) describes that visible
   * region, and a `setViewOffset` extension keeps rendering the full canvas
   * so the strip under the panel still shows scene rather than a void. World
   * center then projects to the visible region's center, and every auto-fit
   * frames the attractor clear of the panel.
   */
  private rightInsetPx = 0;

  /**
   * Whether anything visible changed since the last render. Set by
   * every mutating method — the per-frame setters (applyCamera, setRot4,
   * setGlowExposure, setDrawCount, setReplayCursor) compare first, so a frame
   * where nothing moved marks nothing — and cleared by the render methods.
   * main.ts's animate loop skips rendering while this is false, dropping GPU
   * work to zero for a static scene.
   */
  private renderNeeded = true;

  /**
   * Last camera pose {@link applyCamera} applied (position then target), for
   * its no-change fast path. `null` until the first apply ever runs.
   */
  private lastCameraPose:
    | [number, number, number, number, number, number, number, number, number]
    | null = null;

  /**
   * Adaptive-resolution scale multiplied into the base pixel ratio:
   * 1 = native (capped) resolution, lower = fewer pixels for slow hardware.
   * Driven by main.ts's resolution governor via {@link setResolutionScale};
   * exports and the flame render target deliberately ignore it (see
   * {@link withFullResolution} / {@link flameRenderSize}).
   */
  private resolutionScale = 1;

  private readonly surface: SurfaceScene;
  constructor(container: HTMLElement) {
    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    this.viewportWidth = width;
    this.viewportHeight = height;
    this.pointsViewGrid = container.querySelector("#pointsViewGrid");

    this.scene = new THREE.Scene();
    this.picture = new PictureScene(FractalScene.pictureHost(this));
    this.scene.background = this.picture.backdropTexture;
    this.veilBackdropQuad = new FullScreenQuad(
      new THREE.MeshBasicMaterial({
        map: this.picture.backdropTexture,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      }),
    );
    this.veilStillQuad = new FullScreenQuad(
      new THREE.MeshBasicMaterial({
        transparent: true,
        depthTest: false,
        depthWrite: false,
      }),
    );

    this.camera = new THREE.PerspectiveCamera(
      DEFAULT_CAMERA_FOV,
      width / height,
      0.1,
      1000,
    );
    this.camera.position.set(5, 4, 5);
    this.camera.lookAt(0, 0, 0);
    // MSAA is a context-creation-time choice: on at low DPR where
    // aliasing shows, off at DPR >= 2 where the buffer already oversamples
    // and the samples would quadruple fill/memory. `?msaa=0|1` overrides for
    // on-device profiling.
    this.renderer = new THREE.WebGLRenderer({
      antialias: contextAntialias(
        window.devicePixelRatio,
        new URLSearchParams(window.location.search).get("msaa"),
      ),
    });
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(this.basePixelRatio());
    // Colors are authored as verbatim sRGB (ColorManagement is off), so the
    // output must pass through unconverted. Without this the post-processing
    // (glow) path re-applies an sRGB encode and lifts the blacks to grey.
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    container.appendChild(this.renderer.domElement);
    // The canvas is a focus target: interactions.ts binds the
    // camera keys to it, and element-scoped keydown is what keeps arrows/
    // Space from ever shadowing the panel's own controls. The accessible
    // identity lives HERE, on the widget — index.html's container div
    // carries no role since this feature (its old role="img"
    // would prune this focusable canvas from the accessibility tree) — and
    // the label doubles as the discoverability channel: a screen reader
    // teaches the keys on focus. role="application" is what makes those
    // keys REACHABLE for that audience at all (wave-5 review finding):
    // without a widget role, NVDA/JAWS stay in browse mode on focus and
    // the virtual cursor swallows the very arrows the label teaches. The
    // role is scoped to the leaf canvas — it contains no other content to
    // trap a browse-mode user inside. Sighted keyboard users get the focus
    // ring style.css draws on :focus-visible.
    this.renderer.domElement.tabIndex = 0;
    this.renderer.domElement.setAttribute("role", "application");
    // A restored WebGL context comes back with an undefined drawing buffer;
    // make sure the render-on-demand gate repaints it even if the
    // scene is otherwise static.
    this.renderer.domElement.addEventListener("webglcontextrestored", () => {
      this.invalidate();
    });
    this.guides = FractalScene.createGuides(this);
    this.points = new PointsScene(FractalScene.pointsHost(this));
    this.views = new PointsSceneViews(FractalScene.viewsHost(this));
    this.views.syncPointsCanvasLabel();
    this.solid = FractalScene.createSolid(this);
    this.surface = FractalScene.createSurface(this);
  }

  get canvas(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  /**
   * Whether the next animation frame must actually render — true
   * whenever something visible changed since the last render. main.ts's
   * animate loop is the consumer; the render methods clear it.
   */
  get needsRender(): boolean {
    return this.renderNeeded;
  }

  /**
   * Force the next animation frame to repaint even if none of the per-frame
   * setters detect a change. The public form of the internal dirty
   * flag, for the callers whose visible change is NOT expressed through one of
   * this scene's own mutators: returning to the live explorer from a
   * flame/solid render — all three modes paint the one canvas, so
   * the point cloud must repaint over the lingering render image, which with
   * auto-orbit off no camera motion would otherwise trigger — and a restored
   * WebGL context (below).
   */
  invalidate(): void {
    this.renderNeeded = true;
  }

  setPoints(...args: Parameters<PointsScene["setPoints"]>) {
    return this.points.setPoints(...args);
  }
  setPoints4(...args: Parameters<PointsScene["setPoints4"]>) {
    return this.points.setPoints4(...args);
  }
  setColors(...args: Parameters<PointsScene["setColors"]>) {
    return this.points.setColors(...args);
  }
  setDrawCount(...args: Parameters<PointsScene["setDrawCount"]>) {
    return this.points.setDrawCount(...args);
  }
  setReplayCursor(...args: Parameters<PointsScene["setReplayCursor"]>) {
    return this.points.setReplayCursor(...args);
  }
  setFourDColorSource(...args: Parameters<PointsScene["setFourDColorSource"]>) {
    return this.points.setFourDColorSource(...args);
  }
  updateGuides(...args: Parameters<GuideScene["updateGuides"]>) {
    return this.guides.updateGuides(...args);
  }
  setGuidesVisible(...args: Parameters<GuideScene["setGuidesVisible"]>) {
    return this.guides.setGuidesVisible(...args);
  }
  updateSubjectGuides(...args: Parameters<GuideScene["updateSubjectGuides"]>) {
    return this.guides.updateSubjectGuides(...args);
  }
  setSurfaceLightGuides(
    ...args: Parameters<GuideScene["setSurfaceLightGuides"]>
  ) {
    return this.guides.setSurfaceLightGuides(...args);
  }
  /** A change to an overlay alone (the light guides, a dip's veil) repaints
   * the canvas. In a Surface session that is a re-present of the retained
   * frame, never a re-trace: `renderNeeded` is the trace's dirty bit there. */
  private repaintOverlay(): void {
    if (this.surface.surfaceDisplayActive)
      this.surface.surfaceCompositePending = true;
    else this.renderNeeded = true;
  }

  setLightGuidesSuppressed(
    ...args: Parameters<GuideScene["setLightGuidesSuppressed"]>
  ) {
    return this.guides.setLightGuidesSuppressed(...args);
  }
  setGuideHighlight(...args: Parameters<GuideScene["setGuideHighlight"]>) {
    return this.guides.setGuideHighlight(...args);
  }
  guideCube(...args: Parameters<GuideScene["guideCube"]>) {
    return this.guides.guideCube(...args);
  }
  setGuideGeometry(...args: Parameters<GuideScene["setGuideGeometry"]>) {
    return this.guides.setGuideGeometry(...args);
  }
  /** Place the camera from the orbit state. */
  applyCamera(orbit: OrbitCamera): void {
    const [x, y, z] = orbit.position();
    const tx = orbit.target[0];
    const ty = orbit.target[1];
    const tz = orbit.target[2];
    // Keep the near plane proportional to physical camera distance while
    // retaining a conservative floor. Continuous zoom narrows the lens at a
    // safe radius instead of driving through the focus, so this modest
    // 0.01..0.1 range is enough to avoid clipping foreground detail without
    // sacrificing the depth precision EDL and the raymarchers consume.
    const near = clamp(orbit.spherical.radius * 0.01, 0.01, 0.1);
    // Per-frame caller: a static orbit hands back the identical pose every
    // frame — don't mark the frame dirty for it. Every camera
    // motion source (gesture, wheel, tween, auto-orbit) mutates the orbit,
    // so this one compare covers them all.
    const last = this.lastCameraPose;
    if (
      last !== null &&
      last[0] === x &&
      last[1] === y &&
      last[2] === z &&
      last[3] === tx &&
      last[4] === ty &&
      last[5] === tz &&
      last[6] === orbit.fov &&
      last[7] === near &&
      last[8] === orbit.roll
    ) {
      return;
    }
    this.lastCameraPose = [x, y, z, tx, ty, tz, orbit.fov, near, orbit.roll];
    this.renderNeeded = true;
    // NOTE a pose change deliberately does NOT clear
    // {@link solidCapturePxCostMs} — the argument is at that field.
    this.camera.position.set(x, y, z);
    // The roll rides Three's own up vector through lookAt, so every
    // renderer that reads the camera's matrices (points, flame projection,
    // both Surface tracers, picking, pan) sees it with no per-path work.
    const [upX, upY, upZ] = orbit.up();
    this.camera.up.set(upX, upY, upZ);
    this.camera.lookAt(tx, ty, tz);
    if (this.camera.fov !== orbit.fov || this.camera.near !== near) {
      this.camera.fov = orbit.fov;
      this.camera.near = near;
      this.camera.updateProjectionMatrix();
    }
  }

  setRenderStyle(...args: Parameters<PointsScene["setRenderStyle"]>) {
    return this.points.setRenderStyle(...args);
  }
  setBackground(
    stops: BackgroundGradient,
    shape: BackgroundShape = "linear",
  ): void {
    this.picture.setBackground(stops, shape);
  }
  setFlameBackdropImage(image: FlameBackdropImage): void {
    this.picture.setFlameBackdropImage(image);
  }
  flameBackdropPlacement() {
    return this.picture.flameBackdropPlacement();
  }
  setFourDActive(...args: Parameters<PointsScene["setFourDActive"]>) {
    return this.points.setFourDActive(...args);
  }
  setBalloonEchoEnabled(
    ...args: Parameters<PointsScene["setBalloonEchoEnabled"]>
  ) {
    return this.points.setBalloonEchoEnabled(...args);
  }
  setLandedSphereInversionCloud(
    ...args: Parameters<PointsScene["setLandedSphereInversionCloud"]>
  ) {
    return this.points.setLandedSphereInversionCloud(...args);
  }
  setBalloonEchoRadius(
    ...args: Parameters<PointsScene["setBalloonEchoRadius"]>
  ) {
    return this.points.setBalloonEchoRadius(...args);
  }
  setBalloonPalette(...args: Parameters<PointsScene["setBalloonPalette"]>) {
    return this.points.setBalloonPalette(...args);
  }
  solidBalloonAvailable(): boolean {
    return this.solid.solidBalloonAvailable();
  }

  setRot4(...args: Parameters<PointsScene["setRot4"]>) {
    return this.points.setRot4(...args);
  }
  setFourDScaffold(...args: Parameters<GuideScene["setFourDScaffold"]>) {
    return this.guides.setFourDScaffold(...args);
  }
  fourDSliceMiddle(...args: Parameters<PointsScene["fourDSliceMiddle"]>) {
    return this.points.fourDSliceMiddle(...args);
  }
  fourDWSupport(...args: Parameters<PointsScene["fourDWSupport"]>) {
    return this.points.fourDWSupport(...args);
  }
  setFourDSlice(...args: Parameters<PointsScene["setFourDSlice"]>) {
    return this.points.setFourDSlice(...args);
  }
  setFourDDepthFade(...args: Parameters<PointsScene["setFourDDepthFade"]>) {
    return this.points.setFourDDepthFade(...args);
  }
  setPointSize(...args: Parameters<PointsScene["setPointSize"]>) {
    return this.points.setPointSize(...args);
  }
  setGlowExposure(...args: Parameters<PointsScene["setGlowExposure"]>) {
    return this.points.setGlowExposure(...args);
  }
  setFogDensity(...args: Parameters<PointsScene["setFogDensity"]>) {
    return this.points.setFogDensity(...args);
  }
  setFogTint(...args: Parameters<PointsScene["setFogTint"]>) {
    return this.points.setFogTint(...args);
  }
  setBalloonTint(...args: Parameters<PointsScene["setBalloonTint"]>) {
    return this.points.setBalloonTint(...args);
  }
  updateFog(...args: Parameters<PointsScene["updateFog"]>) {
    return this.points.updateFog(...args);
  }
  setPointsViewLayout(
    ...args: Parameters<PointsSceneViews["setPointsViewLayout"]>
  ) {
    return this.views.setPointsViewLayout(...args);
  }
  setPointsAxisProjection(
    ...args: Parameters<PointsSceneViews["setPointsAxisProjection"]>
  ) {
    return this.views.setPointsAxisProjection(...args);
  }
  pointsInteractionView(
    ...args: Parameters<PointsSceneViews["pointsInteractionView"]>
  ) {
    return this.views.pointsInteractionView(...args);
  }
  pointsInteractionViewForKind(
    ...args: Parameters<PointsSceneViews["pointsInteractionViewForKind"]>
  ) {
    return this.views.pointsInteractionViewForKind(...args);
  }
  /**
   * Reserve `px` of the right edge for the panel overlay — see
   * {@link rightInsetPx}. Values are clamped so at least half the viewport
   * stays visible; 0 restores the plain full-canvas projection.
   */
  setRightInset(px: number): void {
    const clamped = Math.max(0, Math.min(px, this.viewportWidth * 0.5));
    if (clamped === this.rightInsetPx) return;
    this.rightInsetPx = clamped;
    if (this.pointsViewGrid) {
      this.pointsViewGrid.style.right = `${String(Math.floor(clamped))}px`;
    }
    this.renderNeeded = true;
    this.syncProjection();
  }

  /**
   * Point the projection at the visible (non-panel) region: `aspect` is the
   * visible region's, and the view offset extends the render across the full
   * canvas (a sub-view wider than the "full" image is exactly how Three.js
   * expresses that). With no inset this is the ordinary full-canvas
   * projection.
   */
  private syncProjection(): void {
    const width = this.viewportWidth;
    const height = this.viewportHeight;
    const visible = width - this.rightInsetPx;
    if (this.views.pointsViewLayout === "four") {
      const current = this.views
        .livePointsViewports()
        .find((view) => view.kind === "current");
      this.camera.aspect = current
        ? current.width / Math.max(current.height, 1)
        : visible / height;
      this.camera.clearViewOffset();
    } else if (this.rightInsetPx > 0) {
      this.camera.aspect = visible / height;
      this.camera.setViewOffset(visible, height, 0, 0, width, height);
    } else {
      this.camera.aspect = visible / height;
      this.camera.clearViewOffset();
    }
    this.camera.updateProjectionMatrix();
    this.picture.placeFlameBackdrop();
  }

  resize(width: number, height: number): void {
    this.renderNeeded = true;
    this.viewportWidth = width;
    this.viewportHeight = height;
    // A radial vignette's SCALE is derived from the viewport's own
    // aspect (backgroundRadialScale), so a resize that changes that aspect
    // must repaint the backdrop canvas and re-push uBgScale even though
    // neither the stops nor the shape KIND moved — linear has no such
    // dependency and this is a no-op for it.
    this.picture.refreshBackgroundShapeForViewport();
    // A resize deliberately does NOT clear {@link solidCapturePxCostMs}:
    // the field is per-PIXEL, so the pixel count is already the
    // prediction's own multiplier, and the aspect's re-apportioning of
    // rays between the volume and the background is second order beside
    // it. Same argument as the pose site.
    this.syncProjection();
    this.renderer.setSize(width, height);
    this.points.resize(width, height);
    // Re-read the LIVE devicePixelRatio: browser zoom and a
    // monitor move change it and fire this resize, but three derives the
    // drawing buffer from its STORED ratio — without this the app renders
    // persistently soft on a denser display (or wastefully oversampled on
    // a sparser one) until a Save-PNG or governor rung change happens to
    // re-apply it. Equality-guarded: three's setPixelRatio
    // re-runs setSize unconditionally, so an unguarded re-apply paid the
    // whole renderer+composer resize path twice per event through every
    // ordinary drag-resize where the ratio never moved.
    const ratio = this.basePixelRatio() * this.resolutionScale;
    if (ratio !== this.renderer.getPixelRatio()) {
      this.applyPixelRatio(ratio);
    } else {
      this.points.syncBufferDependents();
    }
  }

  /**
   * The pixel ratio before adaptive scaling: the device's, capped at 2 —
   * beyond that the extra pixels cost more than the sharpness they add.
   */
  private basePixelRatio(): number {
    return Math.min(window.devicePixelRatio, 2);
  }

  /**
   * Scale the rendering resolution: the effective pixel ratio
   * becomes `basePixelRatio() * scale`, shrinking the drawing buffer, the
   * glow composer chain, and the EDL target together — the point sizes'
   * buffer-height uniforms follow, so points keep their on-screen size and
   * the frame just softens. Clamped to [0.25, 1]; 1 restores native
   * resolution. Exports and the flame render target are NOT scaled — see
   * {@link withFullResolution} and {@link flameRenderSize}.
   */
  setResolutionScale(scale: number): void {
    const clamped = Math.max(0.25, Math.min(1, scale));
    if (clamped === this.resolutionScale) return;
    this.resolutionScale = clamped;
    this.applyPixelRatio(this.basePixelRatio() * clamped);
  }

  /**
   * Point the renderer, composer chain, and buffer-sized dependents (EDL
   * target, point-size uniforms) at a new effective pixel ratio — the shared
   * tail of {@link setResolutionScale} and {@link withPixelRatio}. Marks the
   * frame dirty so the next live frame repaints at whatever ratio is left in
   * effect.
   */
  private applyPixelRatio(ratio: number): void {
    this.renderNeeded = true;
    this.renderer.setPixelRatio(ratio);
    this.points.setPixelRatio(ratio);
    this.points.syncBufferDependents();
  }

  /**
   * A multi-frame export's held ratio (the motion clip), or null while the
   * buffer runs at the live ratio. Only one holder exists at a time — a
   * motion clip and the synchronous captures cannot overlap (the clip
   * refuses while another export runs) — so one nullable scalar is the whole
   * state.
   */
  private exportFramesRatio: number | null = null;

  /**
   * Raise the drawing buffer to a still export's pixel ratio and HOLD it
   * there across a multi-frame capture (the motion-clip export), so every
   * frame the encoder reads is rendered at the chosen Capture size —
   * {@link withPixelRatio}'s export discipline stretched over a run instead
   * of one synchronous readback. The encoder is created from the canvas
   * AFTER this returns, so its dimensions are the elevated buffer's; the
   * ratio is the same one {@link exportSize} names, clamped to the device
   * ceilings. A run whose live ratio already matches is a no-op held at
   * null. End with {@link endExportFrames}; the live buffer must not stay
   * elevated past the run.
   */
  beginExportFrames(exportScale: number): void {
    if (this.exportFramesRatio !== null) return;
    const ratio = this.exportPixelRatio(exportScale);
    const live = this.basePixelRatio() * this.resolutionScale;
    if (ratio === live) return;
    this.exportFramesRatio = ratio;
    this.applyPixelRatio(ratio);
  }

  /**
   * Restore the live pixel ratio after {@link beginExportFrames}. Reads the
   * CURRENT resolution scale, so a run that ended through any exit path
   * (stop, error, the run's own finally) lands the buffer back where the
   * adaptive governor left it.
   */
  endExportFrames(): void {
    if (this.exportFramesRatio === null) return;
    this.exportFramesRatio = null;
    this.applyPixelRatio(this.basePixelRatio() * this.resolutionScale);
  }

  /**
   * Run a synchronous render-and-read at an explicit pixel ratio: exports
   * are keepsakes, and they shouldn't inherit whatever transient downscale
   * the adaptive governor happens to be at — and a hi-res export
   * renders ABOVE the live ratio the same way. No-op when the live
   * ratio already matches; the next live frame re-renders at the restored
   * ratio, so nothing soft (or giant) ever reaches the screen.
   */
  private withPixelRatio<T>(ratio: number, readback: () => T): T {
    return this.guides.withoutLightGuides(() => {
      const live = this.basePixelRatio() * this.resolutionScale;
      if (ratio === live) return readback();
      this.applyPixelRatio(ratio);
      try {
        return readback();
      } finally {
        this.applyPixelRatio(live);
      }
    });
  }

  /**
   * The effective pixel ratio for a still export at `exportScale` × the
   * screen resolution: the base ratio times the requested
   * multiple, clamped so the resulting drawing buffer's long side fits both
   * the device's texture ceiling (the EDL/composer targets and the flame
   * display texture are all textures) and {@link EXPORT_MAX_LONG_SIDE} —
   * and never below the base ratio, so an export is never softer than the
   * screen.
   */
  private exportPixelRatio(exportScale: number): number {
    const base = this.basePixelRatio();
    const longSide = Math.max(this.viewportWidth, this.viewportHeight) * base;
    const maxSide = Math.min(
      this.renderer.capabilities.maxTextureSize,
      EXPORT_MAX_LONG_SIDE,
    );
    return base * Math.max(1, Math.min(exportScale, maxSide / longSide));
  }

  render(): void {
    this.points.renderExplorer();
    this.paintVeil();
  }

  /**
   * Render one frame at the export resolution (`exportScale` × the
   * screen buffer, device-clamped — see {@link exportPixelRatio}) and read it
   * back as an encoded PNG. Renders synchronously right before the read so
   * the drawing buffer is still intact (the renderer runs without
   * `preserveDrawingBuffer`, so a frame from the rAF loop would already be
   * gone); `canvas.toBlob` snapshots the bitmap synchronously at call time
   * and only ENCODES async, so neither the cleared buffer nor the restored
   * live ratio can race the result. Works for every render style since each
   * paints the canvas. Resolves `null` if the browser refuses the encode.
   */
  captureFrame(exportScale = 1): Promise<ExportImage | null> {
    return this.withPixelRatio(this.exportPixelRatio(exportScale), () =>
      this.withCenteredProjection(() => {
        this.render();
        return exportImageFrom(this.renderer.domElement);
      }),
    );
  }

  /**
   * Run a synchronous render-and-read with the panel inset lifted:
   * exports and thumbnails should compose the fractal centered in the full
   * frame, not shifted for an overlay the image doesn't contain. Restores
   * the inset projection afterwards AND, by default, marks the frame dirty:
   * the render paths clear {@link renderNeeded} before painting, so a
   * centered frame a readback painted onto the canvas would otherwise STAY
   * on screen for a parked camera — render-on-demand only repaints on an
   * invalidation, and a capture must supply its own. `invalidate: false` is
   * for readbacks that only ASSEMBLE capture state under the centered
   * camera and never paint the live canvas (the compute export's band
   * specs, the WebGL capture's job arm): for those the latch is a phantom
   * pose change that hands the surface tier a full re-settle for a
   * byte-identical canvas.
   */
  private withCenteredProjection<T>(readback: () => T, invalidate = true): T {
    const inset = this.rightInsetPx;
    const layout = this.views.pointsViewLayout;
    const lightGuides = this.guides.lightMarkersVisible;
    if (inset === 0 && layout === "single" && !lightGuides) return readback();
    this.rightInsetPx = 0;
    try {
      return this.views.withSingleView(() =>
        this.guides.withoutLightGuides(() => {
          this.syncProjection();
          return readback();
        }, false),
      );
    } finally {
      this.rightInsetPx = inset;
      this.syncProjection();
      if (invalidate) this.renderNeeded = true;
    }
  }

  /**
   * Read the current display back as a small JPEG data URL — the thumbnail
   * source for the saved-scene collection. `mode` picks the source
   * the way the Save-PNG export does: `"points"` renders the live
   * explorer scene, `"solid"` re-marches the voxel volume, both with the
   * same synchronous-render-then-read trick as {@link captureFrame} (the
   * renderer runs without `preserveDrawingBuffer`); `"flame"` reads the
   * flame canvas, whose zero-hit pixels are transparent — the unconditional
   * black underlay in the downscale is what {@link captureFlameFrame}'s
   * composite does, a no-op for the opaque WebGL canvas. Downsamples to at
   * most `maxDim` px on the long side and JPEG-compresses, so a whole
   * collection of thumbnails stays well within the localStorage budget.
   *
   * CENTERED IN EVERY MODE, whatever the panel covers. An arm that draws for
   * the thumbnail draws the centered view; one that keeps the frame already
   * on screen (Glass, a finished Surface) takes the part beside the panel,
   * which has the subject in its middle.
   * Returns `""` when a 2D context is unavailable — the collection treats an
   * empty thumbnail as "no image" and renders a placeholder card.
   */
  captureThumbnail(
    mode: "points" | "flame" | "solid" | "surface" | "glass" = "points",
    maxDim = 160,
  ): string {
    return this.guides.withoutLightGuides(() =>
      this.readThumbnail(mode, maxDim),
    );
  }

  private readThumbnail(
    mode: "points" | "flame" | "solid" | "surface" | "glass",
    maxDim: number,
  ): string {
    if (mode === "flame") {
      return this.withCenteredProjection(
        () => this.picture.flameThumbnail(maxDim),
        false,
      );
    }
    /** A frame drawn for the screen, without the part behind the panel. */
    const besidePanel = (frame: HTMLCanvasElement | "glass"): string =>
      this.picture.thumbnail(
        frame,
        maxDim,
        1 - this.rightInsetPx / this.viewportWidth,
      );
    if (mode === "glass") return besidePanel("glass");
    if (mode === "surface" && this.surface.surfaceComputeActive) {
      // A compute session's thumbnail re-presents the last traced frame —
      // a projection-independent blit, so the centered wrapper has nothing
      // to lift and its capture invalidation would only hand
      // the surface tier a phantom pose change: a full preview plus
      // supersampled settle re-run for a byte-identical canvas after every
      // ★ save. Tracing here would be renderSurface's
      // fold-GLSL path, which a compute session deliberately never
      // compiles. Only the not-yet-presented fallback paints the
      // (projection-dependent) explorer cloud, and that path takes the
      // wrapper like every other painting arm.
      if (this.surface.representSurfaceComputeFrame()) {
        return besidePanel(this.renderer.domElement);
      }
      return this.withCenteredProjection(() => {
        this.render();
        return this.picture.thumbnail(this.renderer.domElement, maxDim);
      });
    }
    if (
      mode === "surface" &&
      !this.surface.surfaceCaptureBusy &&
      this.surface.surfaceRayCensus !== null
    ) {
      // A settled WebGL session's thumbnail is the SETTLED MEAN
      // re-presented, never a fresh one-pass drain. The synchronous
      // re-trace below predates the supersampled settle: it re-presents a
      // 1-sample frame over the pane's N-sample mean — visibly grainier,
      // with no invalidation to heal it when the centered wrapper is a
      // no-op (inset 0) — and its begin-frame abandon trio would kill an
      // in-flight settle outright. This is the compute arm's own
      // discipline one engine over (see its branch above): a
      // projection-independent blit of the frame the pane already shows,
      // so the canvas stays byte-identical across a ★ save and no phantom
      // re-settle is handed to the tier. The census is the currency gate:
      // non-null exactly while the pane's settled evidence is current
      // (every superseding invalidation lands in abandonSurfaceSettle),
      // so a stale mean — a save taken mid-preview or before pass 0 has
      // folded — falls through to the trace, which still draws the pose
      // the mean doesn't cover.
      this.surface.presentSettledSurface();
      return besidePanel(this.renderer.domElement);
    }
    return this.withCenteredProjection(() => {
      if (mode === "solid") this.renderSolid();
      else if (mode === "surface") {
        // Tracing is the WebGL session's own full-tier drain, blitted
        // centered onto the live canvas — a painting arm, so the wrapper's
        // invalidation is load-bearing here.
        try {
          this.surface.renderSurface();
        } catch (err) {
          // A save-to-collection must never freeze the tab for a
          // monster pose's full-tier trace: when the cost
          // ceiling refuses, the explorer render is the honest
          // fallback — the compute branch's own stance — and the
          // dirty flag makes the next live tick re-preview the
          // surface over it.
          if (!(err instanceof SurfaceCaptureCostError)) throw err;
          this.renderNeeded = true;
          this.render();
        }
      } else this.render();
      return this.picture.thumbnail(this.renderer.domElement, maxDim);
    });
  }

  /**
   * Physical pixel size of the drawing buffer (accounts for
   * `devicePixelRatio`) — the resolution a flame render should target so it
   * matches what is currently on screen 1:1. A hi-res export session passes
   * its `exportScale` so the WHOLE flame accumulation runs at the export
   * size (the converging on-screen image IS the export);
   * clamped like every export (see {@link exportPixelRatio}) so the display
   * texture stays under the device ceiling — main.ts additionally clamps
   * to the flame accumulation-memory budget.
   */
  flameRenderSize(exportScale = 1): { width: number; height: number } {
    // Deliberately NOT the live drawing buffer: the adaptive governor may
    // have that scaled down under load, but a flame render is a converging
    // still — its quality shouldn't inherit a transient live-cloud
    // slowdown. Floor matches how the renderer itself derives the buffer
    // from a pixel ratio.
    const ratio = this.exportPixelRatio(exportScale);
    return {
      width: Math.floor(this.viewportWidth * ratio),
      height: Math.floor(this.viewportHeight * ratio),
    };
  }

  flameBackdropRenderSize(maxSide?: number) {
    return this.picture.flameBackdropRenderSize(maxSide);
  }

  /**
   * The current camera's combined `projection * view` matrix, row-major and
   * flattened to plain numbers (see `flame.ts`'s `Mat4`) — the boundary
   * across which the camera crosses from the Three.js layer into the
   * dependency-free `src/fractal/` core. Snapshotting this once and not
   * calling {@link applyCamera} again is what "freezes the camera" for a
   * flame render.
   *
   * ALWAYS THE CENTERED FULL-CANVAS VIEW, never the panel's or a four-up
   * pane's: Save PNG, the Collection and a motion clip keep the very image
   * this draws. The panel only slides it on screen ({@link renderFlame}).
   * The generated backdrop is drawn from the same matrix and placed the same
   * way (`flameBackdropWindow`).
   *
   * `updateMatrixWorld` is called explicitly first so this is correct
   * regardless of whether a normal render has already happened this frame
   * (Three.js otherwise only refreshes a camera's world/inverse matrices as
   * a side effect of rendering).
   */
  flameProjectionMatrix(): Mat4 {
    const { fov, near, far, zoom } = this.camera;
    // Three's own arithmetic, so this equals the live projection to the last
    // bit whenever nothing is inset.
    const centered = new THREE.PerspectiveCamera(
      fov,
      this.viewportWidth / this.viewportHeight,
      near,
      far,
    );
    centered.zoom = zoom;
    centered.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    const combined = centered.projectionMatrix.multiply(
      this.camera.matrixWorldInverse,
    );
    // Matrix4.elements is column-major (WebGL convention); .transpose() before
    // reading it sequentially gives the row-major flattening flame.ts expects.
    return Array.from(combined.transpose().elements);
  }

  /**
   * Snapshot the Points balloon echo's sphere for a flame accumulation, at
   * the current 4D pose (the worker re-poses it as the rotor moves).
   * Returning the already-built {@link Balloon} keeps
   * the histogram backend on the same raw-radius / margined-rho convention
   * as every other balloon arm without exposing Three.js objects across the
   * worker boundary. `null` only before the first cloud has landed.
   */
  flameBalloon(radiusMultiple: number): Balloon | null {
    const sphere = this.points.balloonSphere();
    return sphere && buildBalloonFromBall(sphere, radiusMultiple);
  }

  setFlameImage(...args: Parameters<PictureScene["setFlameImage"]>): void {
    this.picture.setFlameImage(...args);
  }
  renderFlame(): void {
    this.picture.renderFlame();
  }
  renderGlass(): void {
    this.picture.renderGlass();
  }
  /**
   * Lay the timeline dip's veil ({@link LegDipVeil}, leg-dip.ts) over every
   * canvas paint from now on, or lift it (`null`, which also frees the held
   * frame). Takes effect on the next paint.
   */
  setVeil(veil: LegDipVeil | null): void {
    const was = this.veil;
    this.veil = veil;
    // A translucent veil shows the frame under it, so each new mix needs
    // that frame presented again; an opaque one is laid on its own
    // ({@link finishVeilFrame}). Lifting it repaints what it covered.
    if ((veil !== null && veil.alpha < 1) || (veil === null && was !== null)) {
      this.repaintOverlay();
    }
    if (veil === null) {
      this.veilStill?.dispose();
      this.veilStill = null;
      (this.veilStillQuad.material as THREE.MeshBasicMaterial).map = null;
    }
  }

  /** The dip's veil the next paint lays, or null (the gate's probe). */
  get veilShown(): LegDipVeil | null {
    return this.veil === null ? null : { ...this.veil };
  }

  /** Whether a dip's veil hides the whole canvas: nothing under it shows. */
  get veilOpaque(): boolean {
    return this.veil !== null && this.veil.alpha >= 1;
  }

  /**
   * Hold what the canvas shows now as the dip's still. The caller has just
   * re-presented the departure's frame in this same task
   * ({@link presentSurfaceComposite}, {@link renderFlame}): the renderer
   * runs without `preserveDrawingBuffer`, so only a paint made in this task
   * is still there to copy. False when the copy could not be sized.
   */
  captureVeilStill(): boolean {
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const width = Math.floor(size.x);
    const height = Math.floor(size.y);
    if (width < 1 || height < 1) return false;
    const material = this.veilStillQuad.material as THREE.MeshBasicMaterial;
    let still = this.veilStill;
    if (
      still === null ||
      still.image.width !== width ||
      still.image.height !== height
    ) {
      still?.dispose();
      still = new THREE.FramebufferTexture(width, height);
      // A buffer the resolution governor resizes mid-dip stretches the
      // still; linear keeps that smooth.
      still.minFilter = THREE.LinearFilter;
      still.magFilter = THREE.LinearFilter;
      this.veilStill = still;
      material.map = still;
      material.needsUpdate = true;
    }
    this.renderer.setRenderTarget(null);
    this.renderer.copyFramebufferToTexture(still);
    return true;
  }

  /**
   * The end of a frame's paints. A frame that painted nothing leaves the
   * canvas as it was, so an OPAQUE veil (fading out, or waiting) is laid
   * here on its own: the frame shows its new mix whatever is underneath.
   * A translucent veil (fading in) needs the frame under it repainted, so
   * it waits for the next paint rather than darkening a cleared buffer.
   */
  finishVeilFrame(): void {
    const veil = this.veil;
    if (veil && !this.veilPainted && veil.alpha >= 1) {
      this.paintVeil();
    }
    this.veilPainted = false;
  }

  /** Lay the veil over what the canvas holds now. Every canvas paint ends
   * here, so a frame presented by any engine, at any time, carries it. */
  private paintVeil(): void {
    const veil = this.veil;
    // Falsy, not null: a scene some tests assemble without the constructor
    // has no veil field at all.
    if (!veil) return;
    const renderer = this.renderer;
    renderer.setRenderTarget(null);
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    try {
      (this.veilBackdropQuad.material as THREE.MeshBasicMaterial).opacity =
        veil.alpha;
      this.veilBackdropQuad.render(renderer);
      // The still only ever mixes in while the veil is opaque (leg-dip.ts).
      if (veil.still > 0 && this.veilStill !== null) {
        (this.veilStillQuad.material as THREE.MeshBasicMaterial).opacity =
          veil.still * veil.alpha;
        this.veilStillQuad.render(renderer);
      }
    } finally {
      renderer.autoClear = autoClear;
    }
    this.veilPainted = true;
  }

  captureFlameFrame(): Promise<ExportImage | null> {
    return this.withCenteredProjection(
      () => this.picture.captureFlameFrame(),
      false,
    );
  }
  exitFlameSession(): void {
    this.picture.exitFlameSession();
  }
  setVoxelGrid(...args: Parameters<SolidScene["setVoxelGrid"]>): void {
    this.solid.setVoxelGrid(...args);
  }
  setSolidParams(params: SolidParams): void {
    this.solid.setSolidParams(params);
  }

  /** The floors Solid and Surface are handed right now, for the
   * `?surfacestate` diagnostics probe only. Surface's is the compute
   * session's block while one is live and the WebGL arm's otherwise; null
   * where that renderer draws no floor (off, no ball yet, or a Balloon
   * variant). Solid's ignores Balloon, which hides the floor in-shader. */
  presentationFloors(): {
    solid: PresentationFloorSpec | null;
    surface: SurfaceGroundPlaneSpec | null;
  } {
    return {
      solid: this.solid.solidFloorSpec(),
      surface: this.surface.surfaceComputeActive
        ? this.surface.surfaceComputeGroundPlane
          ? this.surface.surfaceGroundPlaneSpec()
          : null
        : this.surface.surfaceWebglFloorSpec(),
    };
  }

  setVoxelTiling(...args: Parameters<SolidScene["setVoxelTiling"]>): void {
    this.solid.setVoxelTiling(...args);
  }
  renderSolid(): void {
    this.solid.renderSolid();
  }
  captureSolidFrame(exportScale = 1): Promise<ExportImage | null> {
    return this.solid.captureSolidFrame(exportScale);
  }
  predictSolidCaptureMs(exportScale = 1): number | null {
    return this.solid.predictSolidCaptureMs(exportScale);
  }

  /** Push the scene-palette tie for ONE presentation floor — main.ts's
   * `syncFloorPaletteTie` beside every background push and re-derive, each
   * floor gated by its own authored `floorPaletteTie` intent. Value-guarded
   * (a no-op while the tuple is unchanged, so the per-frame crossfade pushes
   * cost nothing); a change re-asserts that floor's consumer — Solid's spec
   * is rebuilt, Surface's plane uniforms re-packed — and marks the frame
   * dirty so a parked still and the compute path's next spec assembly pick
   * the new albedo up. A mid-settle change is the same disclosed live-edit
   * class as a floor-pattern edit: the force-frame memo keys the albedo. */
  setFloorPaletteAlbedo(mode: "solid" | "surface", albedo: Vec3 | null): void {
    const current =
      mode === "solid"
        ? this.solid.solidFloorPaletteAlbedo
        : this.surface.surfaceFloorPaletteAlbedo;
    const same =
      albedo === null
        ? current === null
        : current !== null &&
          current[0] === albedo[0] &&
          current[1] === albedo[1] &&
          current[2] === albedo[2];
    if (same) return;
    if (mode === "solid") {
      this.solid.solidFloorPaletteAlbedo = albedo === null ? null : [...albedo];
    } else {
      this.surface.surfaceFloorPaletteAlbedo =
        albedo === null ? null : [...albedo];
    }
    this.renderNeeded = true;
    if (mode === "solid") {
      this.solid.applySolidPresentation();
    } else {
      this.surface.applySurfaceGroundPlane();
    }
  }

  /** Consume the dirty flag when the compute path kicks a frame for it —
   * the role {@link renderSurface}'s own clear plays on the GLSL path. */
  clearRenderNeeded(): void {
    this.renderNeeded = false;
  }

  /** The unmasked WebGL renderer string: WEBGL_debug_renderer_info where the
   * browser exposes it, else the masked RENDERER. main.ts matches it against
   * the software-rasterizer tells ONCE at boot — the incident behind it was a
   * browser that silently blocklisted the GPU, so every mode rendered on
   * SwiftShader for a day with nothing on screen saying so. Lives here
   * because raw-GL access stays inside FractalScene. */
  unmaskedRendererLabel(): string | null {
    return unmaskedWebglRenderer(this.renderer.getContext());
  }

  /** Immutable generated backdrop pixels for a Glass preview or capture. */
  glassBackdropImage(): TraceBackgroundImage | undefined {
    return this.picture.backdropImage ?? undefined;
  }

  /** {@link glassBackdropImage} placed for a capture's centered camera. */
  centeredGlassBackdropImage(): TraceBackgroundImage | undefined {
    return this.withCenteredProjection(() => this.glassBackdropImage(), false);
  }

  /**
   * The pixel dimensions a still export at `exportScale` will produce —
   * what the export progress modal names so the user can see what they
   * asked for. Matches the arithmetic three.js applies when it
   * derives a drawing buffer from a pixel ratio.
   */
  exportSize(exportScale = 1): { width: number; height: number } {
    const ratio = this.exportPixelRatio(exportScale);
    return {
      width: Math.floor(this.viewportWidth * ratio),
      height: Math.floor(this.viewportHeight * ratio),
    };
  }

  private static pointsHost(scene: FractalScene): PointsHost {
    return {
      get scene() {
        return scene.scene;
      },
      get camera() {
        return scene.camera;
      },
      get renderer() {
        return scene.renderer;
      },
      get viewportWidth() {
        return scene.viewportWidth;
      },
      get viewportHeight() {
        return scene.viewportHeight;
      },
      get views() {
        return scene.views;
      },
      landCloud: (...args) => scene.solid.landCloud(...args),
      echoChanged: () => scene.solid.echoChanged(),
      // These edits describe one scene. Points owns the live values and
      // the shared texture. Forward them to the installed tracer materials.
      publishPalette(texture) {
        packSurfaceBalloonPalette(scene.surface.surfaceMaterial, texture);
        packSurfaceBalloonPalette(scene.surface.surfaceMaterial4, texture);
        scene.solid.palette(texture);
      },
      publishBalloonTint(tint, strength) {
        packSurfaceBalloonTint(scene.surface.surfaceMaterial, tint, strength);
        packSurfaceBalloonTint(scene.surface.surfaceMaterial4, tint, strength);
        scene.solid.tint(tint, strength);
      },
      publishFogTint(tint, strength) {
        scene.solid.fogTint(tint, strength);
        for (const material of [
          scene.surface.surfaceMaterial,
          scene.surface.surfaceMaterial4,
        ]) {
          const u = material.uniforms;
          (u.uFogTint.value as THREE.Vector3).set(...tint);
          u.uFogTintStrength.value = strength;
        }
      },
      publishFogDensity(density) {
        scene.solid.fogDensity(density);
        for (const material of [
          scene.surface.surfaceMaterial,
          scene.surface.surfaceMaterial4,
        ]) {
          material.uniforms.uFogDensity.value = density;
        }
      },
      get guides() {
        return scene.guides;
      },
      get picture() {
        return scene.picture;
      },
      get surfaceBalloonOn() {
        return scene.surface.surfaceBalloonOn;
      },
      set renderNeeded(value: boolean) {
        scene.renderNeeded = value;
      },
    };
  }
  private static viewsHost(scene: FractalScene): ViewHost {
    return {
      get camera() {
        return scene.camera;
      },
      get lastCameraPose() {
        return scene.lastCameraPose;
      },
      get viewportWidth() {
        return scene.viewportWidth;
      },
      get viewportHeight() {
        return scene.viewportHeight;
      },
      get rightInsetPx() {
        return scene.rightInsetPx;
      },
      get canvas() {
        return scene.canvas;
      },
      set renderNeeded(value: boolean) {
        scene.renderNeeded = value;
      },

      get fourDActive() {
        return scene.points.fourDActive;
      },
      syncProjection: () => scene.syncProjection(),
    };
  }
  private static createGuides(scene: FractalScene): GuideScene {
    return new GuideScene({
      get scene() {
        return scene.scene;
      },
      get renderer() {
        return scene.renderer;
      },
      get rotor() {
        return scene.points.fourDRot;
      },
      get center() {
        return scene.points.center;
      },
      invalidate() {
        scene.renderNeeded = true;
      },
      repaintOverlay: () => scene.repaintOverlay(),
    });
  }
  private static pictureHost(scene: FractalScene): PictureHost {
    return {
      get camera() {
        return scene.camera;
      },
      get renderer() {
        return scene.renderer;
      },
      get viewportWidth() {
        return scene.viewportWidth;
      },
      get viewportHeight() {
        return scene.viewportHeight;
      },
      get solid() {
        return scene.solid;
      },
      set renderNeeded(value: boolean) {
        scene.renderNeeded = value;
      },
      backgroundChanged() {
        scene.surface.backgroundChanged();
        scene.points.applyFogColor();
      },
      paintVeil: () => scene.paintVeil(),
      invalidate: () => scene.invalidate(),
      imageLost: () => scene.onFlameImageLost?.(),
    };
  }
  private static createSolid(scene: FractalScene): SolidScene {
    return new SolidScene(
      {
        get camera() {
          return scene.camera;
        },
        get renderer() {
          return scene.renderer;
        },
        set renderNeeded(value: boolean) {
          scene.renderNeeded = value;
        },
        get balloonEchoEnabled() {
          return scene.points.balloonEchoEnabled;
        },
        get balloonEchoRadius() {
          return scene.points.balloonEchoRadius;
        },
        get balloonBallIs4D() {
          return scene.points.balloonBallIs4D;
        },
        balloonSphere: () => scene.points.balloonSphere(),
        overlay() {
          scene.guides.renderSurfaceLightGuides(
            scene.camera,
            scene.viewportHeight,
          );
          scene.paintVeil();
        },
        capture: (scale, draw) =>
          scene.withPixelRatio(scene.exportPixelRatio(scale), () =>
            scene.withCenteredProjection(draw),
          ),
        exportSize: (scale) => scene.exportSize(scale),
      },
      scene.picture.backdropTexture,
    );
  }

  private static createSurface(scene: FractalScene): SurfaceScene {
    return new SurfaceScene({
      get camera() {
        return scene.camera;
      },
      get renderer() {
        return scene.renderer;
      },
      get balloonPaletteEnabled() {
        return scene.points.balloonPaletteEnabled;
      },
      get balloonPaletteLUTVersion() {
        return scene.points.balloonPaletteLUTVersion;
      },
      get balloonEchoPaletteTexture() {
        return scene.points.balloonEchoPaletteTexture;
      },
      get balloonTint() {
        return scene.points.balloonTint;
      },
      get balloonTintStrength() {
        return scene.points.balloonTintStrength;
      },
      get fourDHalfExtents() {
        return scene.points.fourDHalfExtents;
      },
      get fogTint() {
        return scene.points.fogTint;
      },
      get fogTintStrength() {
        return scene.points.fogTintStrength;
      },
      get fogDensity() {
        return scene.points.fogDensity;
      },
      get renderNeeded() {
        return scene.renderNeeded;
      },
      get rightInsetPx() {
        return scene.rightInsetPx;
      },
      get viewportHeight() {
        return scene.viewportHeight;
      },
      get viewportWidth() {
        return scene.viewportWidth;
      },
      get backdrop() {
        return scene.picture.backdrop;
      },
      get backdropImage() {
        return scene.picture.backdropImage;
      },
      get backdropImageMean() {
        return scene.picture.backdropImageMean;
      },
      get backdropTexture() {
        return scene.picture.backdropTexture;
      },
      get backdropImageActive() {
        return scene.picture.backdropImageActive;
      },
      set renderNeeded(value) {
        scene.renderNeeded = value;
      },
      paintVeil: (...args) => scene.paintVeil(...args),
      withCenteredProjection: (...args) =>
        scene.withCenteredProjection(...args),
      withPixelRatio: (...args) => scene.withPixelRatio(...args),
      exportPixelRatio: (...args) => scene.exportPixelRatio(...args),
      exportSize: (...args) => scene.exportSize(...args),
      backgroundShapeSpecForImage: (...args) =>
        scene.picture.backgroundShapeSpecForImage(...args),
      renderSurfaceLightGuides: (...args) =>
        scene.guides.renderSurfaceLightGuides(...args),
    });
  }

  // The scene API used by the app and renderer controllers.
  setSurfaceZoomMagnification(
    ...args: Parameters<SurfaceScene["setSurfaceZoomMagnification"]>
  ) {
    return this.surface.setSurfaceZoomMagnification(...args);
  }
  setSurfaceDisplayActive(
    ...args: Parameters<SurfaceScene["setSurfaceDisplayActive"]>
  ) {
    return this.surface.setSurfaceDisplayActive(...args);
  }
  get surfaceCompositeNeeded() {
    return this.surface.surfaceCompositeNeeded;
  }
  presentSurfaceComposite(
    ...args: Parameters<SurfaceScene["presentSurfaceComposite"]>
  ) {
    return this.surface.presentSurfaceComposite(...args);
  }
  setSurfaceSystem(...args: Parameters<SurfaceScene["setSurfaceSystem"]>) {
    return this.surface.setSurfaceSystem(...args);
  }
  retargetSurfaceSystem(
    ...args: Parameters<SurfaceScene["retargetSurfaceSystem"]>
  ) {
    return this.surface.retargetSurfaceSystem(...args);
  }
  retargetSurfaceSystem4(
    ...args: Parameters<SurfaceScene["retargetSurfaceSystem4"]>
  ) {
    return this.surface.retargetSurfaceSystem4(...args);
  }
  retargetEscapeSystem(
    ...args: Parameters<SurfaceScene["retargetEscapeSystem"]>
  ) {
    return this.surface.retargetEscapeSystem(...args);
  }
  retargetBulbSystem(...args: Parameters<SurfaceScene["retargetBulbSystem"]>) {
    return this.surface.retargetBulbSystem(...args);
  }
  retargetMengerSystem(
    ...args: Parameters<SurfaceScene["retargetMengerSystem"]>
  ) {
    return this.surface.retargetMengerSystem(...args);
  }
  surfaceRetargetMismatch(
    ...args: Parameters<SurfaceScene["surfaceRetargetMismatch"]>
  ) {
    return this.surface.surfaceRetargetMismatch(...args);
  }
  setSurfaceMaterials(
    ...args: Parameters<SurfaceScene["setSurfaceMaterials"]>
  ) {
    return this.surface.setSurfaceMaterials(...args);
  }
  setEscapeSystem(...args: Parameters<SurfaceScene["setEscapeSystem"]>) {
    return this.surface.setEscapeSystem(...args);
  }
  setSphereInversionSystem(
    ...args: Parameters<SurfaceScene["setSphereInversionSystem"]>
  ) {
    return this.surface.setSphereInversionSystem(...args);
  }
  setBulbSystem(...args: Parameters<SurfaceScene["setBulbSystem"]>) {
    return this.surface.setBulbSystem(...args);
  }
  setMengerSystem(...args: Parameters<SurfaceScene["setMengerSystem"]>) {
    return this.surface.setMengerSystem(...args);
  }
  setSphairahedronSystem(
    ...args: Parameters<SurfaceScene["setSphairahedronSystem"]>
  ) {
    return this.surface.setSphairahedronSystem(...args);
  }
  setSurfaceBalloon(...args: Parameters<SurfaceScene["setSurfaceBalloon"]>) {
    return this.surface.setSurfaceBalloon(...args);
  }
  setSurfaceBalloonRadius(
    ...args: Parameters<SurfaceScene["setSurfaceBalloonRadius"]>
  ) {
    return this.surface.setSurfaceBalloonRadius(...args);
  }
  setSurfaceShapeTrap(
    ...args: Parameters<SurfaceScene["setSurfaceShapeTrap"]>
  ) {
    return this.surface.setSurfaceShapeTrap(...args);
  }
  setSurfaceLatticeScale(
    ...args: Parameters<SurfaceScene["setSurfaceLatticeScale"]>
  ) {
    return this.surface.setSurfaceLatticeScale(...args);
  }
  setSurfaceGroundPlane(
    ...args: Parameters<SurfaceScene["setSurfaceGroundPlane"]>
  ) {
    return this.surface.setSurfaceGroundPlane(...args);
  }
  setSurfaceGrid(...args: Parameters<SurfaceScene["setSurfaceGrid"]>) {
    return this.surface.setSurfaceGrid(...args);
  }
  get surfaceGridTicket() {
    return this.surface.surfaceGridTicket;
  }
  get surfaceGridInfo() {
    return this.surface.surfaceGridInfo;
  }
  setSurfaceSystem4(...args: Parameters<SurfaceScene["setSurfaceSystem4"]>) {
    return this.surface.setSurfaceSystem4(...args);
  }
  setSurface4View(...args: Parameters<SurfaceScene["setSurface4View"]>) {
    return this.surface.setSurface4View(...args);
  }
  get surfaceSliceW() {
    return this.surface.surfaceSliceW;
  }
  setSurfaceParams(...args: Parameters<SurfaceScene["setSurfaceParams"]>) {
    return this.surface.setSurfaceParams(...args);
  }
  get surfaceRealLight() {
    return this.surface.surfaceRealLight;
  }
  setSurfaceRealLightShare(
    ...args: Parameters<SurfaceScene["setSurfaceRealLightShare"]>
  ) {
    return this.surface.setSurfaceRealLightShare(...args);
  }
  get surfaceRealLightShown() {
    return this.surface.surfaceRealLightShown;
  }
  failSurfaceRealLight(
    ...args: Parameters<SurfaceScene["failSurfaceRealLight"]>
  ) {
    return this.surface.failSurfaceRealLight(...args);
  }
  setSurfaceDepthOfField(
    ...args: Parameters<SurfaceScene["setSurfaceDepthOfField"]>
  ) {
    return this.surface.setSurfaceDepthOfField(...args);
  }
  setSurfaceExposure(...args: Parameters<SurfaceScene["setSurfaceExposure"]>) {
    return this.surface.setSurfaceExposure(...args);
  }
  get surfaceExposed() {
    return this.surface.surfaceExposed;
  }
  setSurfaceSettleSamples(
    ...args: Parameters<SurfaceScene["setSurfaceSettleSamples"]>
  ) {
    return this.surface.setSurfaceSettleSamples(...args);
  }
  setSurfaceColorLUT(...args: Parameters<SurfaceScene["setSurfaceColorLUT"]>) {
    return this.surface.setSurfaceColorLUT(...args);
  }
  enterSurfaceComputeSession(
    ...args: Parameters<SurfaceScene["enterSurfaceComputeSession"]>
  ) {
    return this.surface.enterSurfaceComputeSession(...args);
  }
  enterSurfaceComputeEscapeSession(
    ...args: Parameters<SurfaceScene["enterSurfaceComputeEscapeSession"]>
  ) {
    return this.surface.enterSurfaceComputeEscapeSession(...args);
  }
  enterSurfaceComputeBulbSession(
    ...args: Parameters<SurfaceScene["enterSurfaceComputeBulbSession"]>
  ) {
    return this.surface.enterSurfaceComputeBulbSession(...args);
  }
  enterSurfaceCompute4Session(
    ...args: Parameters<SurfaceScene["enterSurfaceCompute4Session"]>
  ) {
    return this.surface.enterSurfaceCompute4Session(...args);
  }
  enterSurfaceComputeEscape4Session(
    ...args: Parameters<SurfaceScene["enterSurfaceComputeEscape4Session"]>
  ) {
    return this.surface.enterSurfaceComputeEscape4Session(...args);
  }
  retargetSurfaceComputeSystem(
    ...args: Parameters<SurfaceScene["retargetSurfaceComputeSystem"]>
  ) {
    return this.surface.retargetSurfaceComputeSystem(...args);
  }
  setSurfaceLegPlacement(
    ...args: Parameters<SurfaceScene["setSurfaceLegPlacement"]>
  ) {
    return this.surface.setSurfaceLegPlacement(...args);
  }
  get surfaceSessionMaterials() {
    return this.surface.surfaceSessionMaterials;
  }
  enterSurfaceComputeSphereInversionSession(
    ...args: Parameters<
      SurfaceScene["enterSurfaceComputeSphereInversionSession"]
    >
  ) {
    return this.surface.enterSurfaceComputeSphereInversionSession(...args);
  }
  enterSurfaceComputeMengerSession(
    ...args: Parameters<SurfaceScene["enterSurfaceComputeMengerSession"]>
  ) {
    return this.surface.enterSurfaceComputeMengerSession(...args);
  }
  enterSurfaceComputeSphairahedronSession(
    ...args: Parameters<SurfaceScene["enterSurfaceComputeSphairahedronSession"]>
  ) {
    return this.surface.enterSurfaceComputeSphairahedronSession(...args);
  }
  setSurfaceComputeRayCap(
    ...args: Parameters<SurfaceScene["setSurfaceComputeRayCap"]>
  ) {
    return this.surface.setSurfaceComputeRayCap(...args);
  }
  exitSurfaceComputeSession(
    ...args: Parameters<SurfaceScene["exitSurfaceComputeSession"]>
  ) {
    return this.surface.exitSurfaceComputeSession(...args);
  }
  get surfaceComputeSessionActive() {
    return this.surface.surfaceComputeSessionActive;
  }
  surfaceComputeFrameSpec(
    ...args: Parameters<SurfaceScene["surfaceComputeFrameSpec"]>
  ) {
    return this.surface.surfaceComputeFrameSpec(...args);
  }
  get surfaceFocusInView() {
    return this.surface.surfaceFocusInView;
  }
  surfaceFocusMovedTo(
    ...args: Parameters<SurfaceScene["surfaceFocusMovedTo"]>
  ) {
    return this.surface.surfaceFocusMovedTo(...args);
  }
  surfacePlaceAt(...args: Parameters<SurfaceScene["surfacePlaceAt"]>) {
    return this.surface.surfacePlaceAt(...args);
  }
  presentSurfaceComputeFrame(
    ...args: Parameters<SurfaceScene["presentSurfaceComputeFrame"]>
  ) {
    return this.surface.presentSurfaceComputeFrame(...args);
  }
  representSurfaceComputeFrame(
    ...args: Parameters<SurfaceScene["representSurfaceComputeFrame"]>
  ) {
    return this.surface.representSurfaceComputeFrame(...args);
  }
  sampleSurfaceComputeCost(
    ...args: Parameters<SurfaceScene["sampleSurfaceComputeCost"]>
  ) {
    return this.surface.sampleSurfaceComputeCost(...args);
  }
  captureSurfaceComputeFrame(
    ...args: Parameters<SurfaceScene["captureSurfaceComputeFrame"]>
  ) {
    return this.surface.captureSurfaceComputeFrame(...args);
  }
  renderSurface(...args: Parameters<SurfaceScene["renderSurface"]>) {
    return this.surface.renderSurface(...args);
  }
  stepSurfacePreview(...args: Parameters<SurfaceScene["stepSurfacePreview"]>) {
    return this.surface.stepSurfacePreview(...args);
  }
  abandonSurfacePreview(
    ...args: Parameters<SurfaceScene["abandonSurfacePreview"]>
  ) {
    return this.surface.abandonSurfacePreview(...args);
  }
  get surfacePreviewActive() {
    return this.surface.surfacePreviewActive;
  }
  surfaceRenderProgress(
    ...args: Parameters<SurfaceScene["surfaceRenderProgress"]>
  ) {
    return this.surface.surfaceRenderProgress(...args);
  }
  surfaceStripDiagnostics(
    ...args: Parameters<SurfaceScene["surfaceStripDiagnostics"]>
  ) {
    return this.surface.surfaceStripDiagnostics(...args);
  }
  compileSurfaceMaterial(
    ...args: Parameters<SurfaceScene["compileSurfaceMaterial"]>
  ) {
    return this.surface.compileSurfaceMaterial(...args);
  }
  probeSurfaceProgram(
    ...args: Parameters<SurfaceScene["probeSurfaceProgram"]>
  ) {
    return this.surface.probeSurfaceProgram(...args);
  }
  get surfaceRayCensus() {
    return this.surface.surfaceRayCensus;
  }
  takeSurfaceSettleContextLost(
    ...args: Parameters<SurfaceScene["takeSurfaceSettleContextLost"]>
  ) {
    return this.surface.takeSurfaceSettleContextLost(...args);
  }
  get surfaceCoveredFraction() {
    return this.surface.surfaceCoveredFraction;
  }
  beginSurfaceSettle(...args: Parameters<SurfaceScene["beginSurfaceSettle"]>) {
    return this.surface.beginSurfaceSettle(...args);
  }
  stepSurfaceSettle(...args: Parameters<SurfaceScene["stepSurfaceSettle"]>) {
    return this.surface.stepSurfaceSettle(...args);
  }
  abandonSurfaceSettle(
    ...args: Parameters<SurfaceScene["abandonSurfaceSettle"]>
  ) {
    return this.surface.abandonSurfaceSettle(...args);
  }
  get surfaceSettleActive() {
    return this.surface.surfaceSettleActive;
  }
  presentSettledSurface(
    ...args: Parameters<SurfaceScene["presentSettledSurface"]>
  ) {
    return this.surface.presentSettledSurface(...args);
  }
  captureSurfaceFrame(
    ...args: Parameters<SurfaceScene["captureSurfaceFrame"]>
  ) {
    return this.surface.captureSurfaceFrame(...args);
  }
  predictSurfaceCaptureMs(
    ...args: Parameters<SurfaceScene["predictSurfaceCaptureMs"]>
  ) {
    return this.surface.predictSurfaceCaptureMs(...args);
  }
  get surfaceCaptureBusy() {
    return this.surface.surfaceCaptureBusy;
  }
}

/** Solid's installed grid, presentation and capture price. Camera, renderer
 * and the projected origin are live inputs. The grid retains its own pose. */
import { exportImageFrom, type ExportImage } from "./scene-image";
import * as THREE from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import {
  backgroundShapeCode,
  DEFAULT_BACKGROUND_SHAPE_CENTER,
} from "../fractal/background-shape";
import type { BackgroundShapeSpec } from "../fractal/background-shape";
import { buildBalloonFromBall } from "../fractal/balloon-de";
import type { Vec3 } from "../fractal/types";
import {
  presentationFloorSpec,
  type PresentationFloorSpec,
} from "../fractal/presentation-floor";

import type { VoxelMaxHierarchy } from "../fractal/voxel-max-hierarchy";
import { predictCaptureMs, solidCaptureMsPerPx } from "./capture-cost";
import type { BackgroundGradient } from "./background";
import type { SolidParams } from "./state";
import {
  configureVoxelTexture,
  createVoxelMaterial,
  emptyVoxelTexture,
  finiteTilingPresentationRadius,
  installVoxelTiling,
  lightDirection,
  marchStepsForGrid,
  materialVoxelTiling,
  packVoxelBalloonPalette,
  packVoxelBalloonTint,
  packVoxelPresentation,
  setVoxelBalloon,
  solidBalloonCenterIsEmpty,
  updateVoxelMaxHierarchyTexture,
} from "./voxel-material";
import type { SurfaceBall } from "../fractal/surface-de";
import { sampleSolidTiledVoxelAlpha } from "../fractal/solid-tiling-density";
import {
  isResolvedLatticeTiling,
  type ResolvedTiling,
} from "../fractal/tiling";
import { solidEchoBall, solidFloorBall } from "./solid-placement";

interface SolidHost {
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  set renderNeeded(value: boolean);
  readonly balloonEchoEnabled: boolean;
  readonly balloonEchoRadius: number;
  readonly balloonBallIs4D: boolean;
  balloonSphere(): SurfaceBall | null;
  overlay(): void;
  capture(
    scale: number,
    draw: () => Promise<ExportImage | null>,
  ): Promise<ExportImage | null>;
  exportSize(scale: number): { width: number; height: number };
}

export class SolidScene {
  private floorBall: SurfaceBall | null = null;
  /** Where the INSTALLED 4D grid displays the 4D origin. It arrives with the
   * grid, because the grid keeps the pose it was accumulated at while the
   * live rotor moves on. Null for a 3D grid. */
  private solidOrigin4: Vec3 | null = null;
  /** Finite Solid content keeps its certified origin ball across live clip
   * edits and 4D slice/rotor rebuilds, independently of the Points request. */
  private solidTilingOriginRadius: number | null = null;
  /** Latest authored Solid look. Null only before boot's first settings push;
   * cloud uploads re-derive presentation from it without consulting the
   * camera-independent voxel grid. */
  private solidParams: SolidParams | null = null;
  /** Latest trilinear packed-alpha sample at the Solid ball centre. A filled
   * centre makes the inverted isosurface unbounded and refuses the echo. */
  private solidBalloonCenterAlpha = 0;
  private solidThreshold = 0.3;
  // The solid render: the chaos game's density volume raymarched on
  // the GPU with lighting/shadows/AO (see voxel-material.ts). The volume is
  // world-space and camera-independent, so — unlike the flame's frozen view —
  // renderSolid reads the LIVE camera every frame and the user keeps orbiting.
  private voxelTexture: THREE.Data3DTexture;
  // GPU-side half of the exact progressive snapshot that produced
  // `voxelTexture`. Null is an explicit unaccelerated fallback and,
  // importantly, clears the preceding grid's hierarchy rather than pairing
  // stale bounds with a newer density texture.
  private voxelMaxHierarchyTexture: THREE.Data3DTexture | null = null;
  private readonly voxelMaterial: THREE.ShaderMaterial;
  private readonly voxelQuad: FullScreenQuad;
  /**
   * Measured per-pixel cost (ms) of the last COMPLETED
   * {@link captureSolidFrame} — the solid twin of
   * {@link surfaceFullPxCostMs}, and the only evidence
   * {@link predictSolidCaptureMs} answers from. Null until an export has
   * run, and again the moment anything below makes the last one a lie.
   *
   * SIMPLER than the surface twin, not merely analogous, and a reader
   * should not go looking for the missing subtraction: a solid capture is
   * ONE synchronous raymarch, so its wall IS its cost — no batch
   * attribution over strips, no `SURFACE_STRIP_SYNC_TAX_MS` to take back
   * out, and nothing partial to discard, because the draw either happened
   * whole or the export produced no image at all. The wall covers the
   * WHOLE export — buffer resize, march, readback, PNG encode — which is
   * exactly the duration the export modal is deciding about.
   *
   * STALE WHEN THE MARCH'S OWN WORK CHANGES, which is two things and not
   * the solid render's whole settings surface:
   *  - {@link setVoxelGrid}: the grid's resolution sets `uMarchSteps`
   *    (the stride count deliberately scales with it) and its density
   *    field decides where each ray breaks out of that loop. A new volume
   *    is a new cost, in both factors at once.
   *  - {@link setSolidParams}: `uThreshold` IS the break condition of the
   *    primary march and the shadow march both — raise it and every ray
   *    travels further before anything stops it. Ambient and the light
   *    direction ride the same setter while changing no loop count;
   *    splitting them out would only buy a stale reading the right to
   *    survive an edit nobody makes on its own.
   *  - {@link setBalloonEchoEnabled}/{@link setBalloonEchoRadius}: the Solid
   *    balloon replaces the box interval with the ten-radius horizon and
   *    preserves the voxel stride by increasing the loop count. A toggle or
   *    radius therefore invalidates the old price without rebuilding a grid.
   * SURVIVES A POSE CHANGE, and that is the load-bearing decision here
   * rather than an omission. The pose genuinely re-prices a solid ray —
   * the span runs from "off screen, every ray a miss" to "filling the
   * frame, every ray running the full loop" — so clearing on
   * {@link applyCamera} is defensible on accuracy grounds, and was the
   * first thing tried. It is wrong anyway, for two reasons.
   *
   * First, it is accuracy this decision cannot spend. The reading feeds
   * ONE coarse question — is this export longer than the modal's grace
   * period — and the measured span between a 320x240 scale-2 export and a
   * 1920x1080 one is 3ms against 4482ms, about 1500x. A pose that
   * re-prices a ray by 2x or 5x still lands the same side of that
   * threshold nearly always.
   *
   * Second, clearing costs the very case this field exists for. Open a
   * scene, ORBIT to frame the shot, Save PNG — the ordinary sequence —
   * would then arrive with no evidence every single time, fall back to the
   * `scale > 1` heuristic, and flash the modal on a 274ms export exactly
   * as before.
   * The win would narrow to "two exports from a pixel-identical pose",
   * which is not how anyone uses it.
   *
   * The precedent agrees. The surface path keeps BOTH kinds and
   * distinguishes them by role: `surfacePreviewPxCostMs` is a PRIOR that
   * deliberately SURVIVES pose moves, while the strip evidence CHAIN
   * deliberately dies on them, because a superseded job means the pose
   * moved on. This field is a prior — there is no chain behind it — so it
   * survives.
   *
   * And the risk is far smaller than it looks, which is what turns this
   * from a gamble into the plainly right answer: AN UNDER-PREDICTION
   * CANNOT LOSE THE MODAL. `predictedMs` decides one thing — whether to
   * SKIP the grace period — and a value below the threshold, null
   * included, still arms `export-progress.ts`'s grace timer, which still
   * shows the modal {@link EXPORT_MODAL_GRACE_MS} in. So a pose change
   * into much heavier geometry costs exactly one grace period of extra
   * silence on an export that then discloses itself normally, and
   * self-corrects at the next capture. OVER-prediction is the direction
   * with teeth — a modal flashed over a 274ms export — and an absent
   * reading falling back to `scale > 1` produces it every time. The two
   * errors are not symmetric, so the field should survive everything it
   * plausibly can.
   *
   * MEASURED, on the sequence the argument is about — export, ORBIT,
   * export — at a 600x400 viewport sized so the export straddles the
   * grace period but stays under the skip threshold, which makes the
   * modal's show OFFSET the readout (~0ms = the scale heuristic answered,
   * several hundred = a measured prediction let the grace period run):
   *
   *                          this build      pose-clearing build
   *   first export here      +4ms            +3ms   (no evidence yet)
   *   same pose again        +679ms          +596ms (evidence)
   *   AFTER ORBITING         +645ms          +1ms   <- the whole point
   *   same new pose again    +678ms          +618ms
   *
   * At the reported 320x240 the same result reads as modal vs no modal:
   * the first export flashes at 273ms (the recorded 274ms, reproduced) and
   * every export after it is silent, ORBIT INCLUDED.
   *
   * {@link resize} survives for the same reason and a stronger one, which
   * is measured rather than argued: at one fixed pose the per-pixel cost
   * came out 7.5e-4 at 640x480 (4:3) and 7.2e-4 at 3840x2160 (16:9) — a
   * 27x change in pixel count and a change of aspect moving ms/px by ~4%.
   * The field is per-PIXEL, so the count is already the prediction's own
   * multiplier, and clearing here was discarding a predictor that
   * transfers across viewports almost exactly in order to dodge a 4%
   * error.
   *
   * Deliberately NOT cleared either by the adaptive resolution scale or the
   * panel inset — a capture overrides both ({@link withPixelRatio},
   * {@link withCenteredProjection}), so neither can reach it — nor by
   * fog, backdrop or lighting colour, which are per-pixel arithmetic at a
   * fixed instruction count. And deliberately not FED by
   * {@link captureThumbnail}'s solid arm: that marches at the live ratio
   * and spends most of its wall in the downscale and the JPEG encode, so
   * its ms/px is a different quantity wearing the same units.
   */
  private solidCapturePxCostMs: number | null = null;
  /** The scene-palette tie's pushed albedo for each presentation floor —
   * `resolveFloorPaletteAlbedo`'s value (null = untied neutral), gated by
   * each mode's own authored `floorPaletteTie` intent. Session state
   * derived from the document's own backdrop/palette fields, never
   * persisted; read at {@link applySolidPresentation}'s and
   * {@link surfaceGroundPlaneSpec}'s spec builds, so every consumer
   * (uGroundAlbedo, the WGSL `params.groundAlbedo`, the force-frame key's
   * albedo field) moves through the spec's one albedo. */
  solidFloorPaletteAlbedo: Vec3 | null = null;

  constructor(
    private readonly host: SolidHost,
    backdropTexture?: THREE.Texture,
  ) {
    // 1x1x1 transparent placeholder until the first setVoxelGrid call.
    this.voxelTexture = emptyVoxelTexture();
    this.voxelMaterial = createVoxelMaterial(
      this.voxelTexture,
      backdropTexture,
    );
    this.voxelQuad = new FullScreenQuad(this.voxelMaterial);
  }
  landCloud(ball: SurfaceBall | null, finiteRadius?: number) {
    this.floorBall = solidFloorBall(ball, finiteRadius);
    this.applySolidPresentation();
    // The old grid's center density says nothing about the incoming subject.
    this.solidBalloonCenterAlpha = 0;
    this.syncSolidBalloonUniforms();
  }
  echoChanged() {
    this.syncSolidBalloonUniforms();
    this.solidCapturePxCostMs = null;
  }
  palette(texture: THREE.DataTexture | null) {
    packVoxelBalloonPalette(this.voxelMaterial, texture);
  }
  tint(color: Vec3, strength: number) {
    packVoxelBalloonTint(this.voxelMaterial, color, strength);
  }
  fogDensity(value: number) {
    this.voxelMaterial.uniforms.uFogDensity.value = value;
  }
  fogTint(tint: Vec3, strength: number) {
    const u = this.voxelMaterial.uniforms;
    (u.uFogTint.value as THREE.Vector3).set(...tint);
    u.uFogTintStrength.value = strength;
  }
  backgroundImage() {
    this.voxelMaterial.uniforms.uBgImageOn.value = 1;
  }
  background(stops: BackgroundGradient, spec: BackgroundShapeSpec) {
    const u = this.voxelMaterial.uniforms;
    (u.uBgTop.value as THREE.Vector3).set(...stops.top);
    (u.uBgBottom.value as THREE.Vector3).set(...stops.bottom);
    u.uBgShape.value = backgroundShapeCode(spec.kind);
    this.backgroundShape(spec);
    u.uBgImageOn.value = 0;
  }
  backgroundShape(spec: BackgroundShapeSpec) {
    const u = this.voxelMaterial.uniforms;
    (u.uBgCenter.value as THREE.Vector2).set(
      ...(spec.center ?? DEFAULT_BACKGROUND_SHAPE_CENTER),
    );
    (u.uBgScale.value as THREE.Vector2).set(...(spec.scale ?? [1, 1]));
  }
  /**
   * Re-resolve Solid's shader variant from the shared balloon state, the
   * shared sphere at the installed grid's pose, and the latest installed grid's centre-density
   * refusal. The density texture itself is never duplicated or enlarged:
   * {@link setVoxelBalloon} only changes the query program/uniforms.
   */
  private syncSolidBalloonUniforms(): void {
    const available = this.solidBalloonAvailable();
    const tiling = materialVoxelTiling(this.voxelMaterial);
    const ball = this.host.balloonEchoEnabled ? this.solidBalloonBall() : null;
    if (
      ball === null ||
      !available ||
      (tiling !== null && isResolvedLatticeTiling(tiling))
    ) {
      setVoxelBalloon(this.voxelMaterial, null);
      return;
    }
    const balloon = buildBalloonFromBall(ball, this.host.balloonEchoRadius);
    setVoxelBalloon(this.voxelMaterial, {
      center: balloon.center,
      radius: ball.radius,
      rho: balloon.rho,
      R: balloon.R,
    });
  }

  /** The sphere Solid inverts through: a live finite clip's own certified
   * origin ball, else the shared one placed where the grid displays it. */
  private solidBalloonBall(): SurfaceBall | null {
    return solidEchoBall(
      this.solidTilingOriginRadius,
      () => this.host.balloonSphere(),
      this.host.balloonBallIs4D ? this.solidOrigin4 : null,
    );
  }

  /** Whether the installed Solid grid may be inverted without turning an
   * occupied centre neighbourhood into above-threshold density at infinity. */
  solidBalloonAvailable(): boolean {
    return solidBalloonCenterIsEmpty(
      this.solidBalloonCenterAlpha,
      this.solidThreshold,
    );
  }

  /**
   * Upload a freshly packed density volume (RGBA8 bytes from
   * `voxelTextureData`, `size ** 3 * 4` long, x-fastest) so the next
   * {@link renderSolid} call marches it. Re-uses the existing 3D texture
   * when the resolution is unchanged (the common progressive-update case) and
   * rebuilds it otherwise — a `Data3DTexture`'s dimensions are fixed at
   * construction. `maxHierarchy` is transferred with these exact packed bytes;
   * installing both in this one synchronous call keeps progressive snapshots
   * matched. Null deliberately replaces, rather than preserves, an older
   * hierarchy when construction or allocation fell back in the worker.
   * `origin4` is where this grid's pose displays the 4D origin, null in 3D.
   */
  setVoxelGrid(
    data: Uint8Array<ArrayBuffer>,
    size: number,
    boundsMin: Vec3,
    boundsMax: Vec3,
    maxHierarchy: VoxelMaxHierarchy | null,
    origin4: Vec3 | null = null,
  ): void {
    this.host.renderNeeded = true;
    this.solidOrigin4 = origin4;
    if (this.voxelTexture.image.width !== size) {
      this.voxelTexture.dispose();
      this.voxelTexture = new THREE.Data3DTexture(data, size, size, size);
      configureVoxelTexture(this.voxelTexture);
      this.voxelMaterial.uniforms.uVolume.value = this.voxelTexture;
    } else {
      this.voxelTexture.image.data = data;
      this.voxelTexture.needsUpdate = true;
    }
    this.voxelMaxHierarchyTexture = updateVoxelMaxHierarchyTexture(
      this.voxelMaterial,
      this.voxelMaxHierarchyTexture,
      maxHierarchy?.sourceSize === size ? maxHierarchy : null,
    );
    const u = this.voxelMaterial.uniforms;
    (u.uBoundsMin.value as THREE.Vector3).set(...boundsMin);
    (u.uBoundsSize.value as THREE.Vector3).set(
      boundsMax[0] - boundsMin[0],
      boundsMax[1] - boundsMin[1],
      boundsMax[2] - boundsMin[2],
    );
    u.uTexel.value = 1 / size;
    u.uMarchSteps.value = marchStepsForGrid(size);
    // The finite arm's presentation carrier radius derives from THIS grid's
    // AABB; a grid event moves the bounds (and the reflected copies with
    // them), so re-derive it after every upload while a finite arm is live.
    this.syncVoxelTilingPresentationRadius();
    this.syncSolidBalloonCenterAlpha();
    // A progressive upload can cross (or clear) the centre-density refusal
    // as log normalization converges, so re-answer it on every grid event.
    this.syncSolidBalloonUniforms();
    // Both factors of a solid capture's per-pixel cost just moved: the
    // step count above, and the density that decides where a ray leaves
    // the loop. See {@link solidCapturePxCostMs}.
    this.solidCapturePxCostMs = null;
  }

  /**
   * Push the solid render's lighting/surface settings to the raymarcher.
   * Pure GPU uniforms — live-reactive at full frame rate, no worker restart
   * or re-accumulation for any of them (`resolution`/`iterations`, the
   * accumulation-side params, are the worker's business, not this one's).
   */
  setSolidParams(params: SolidParams): void {
    this.host.renderNeeded = true;
    this.solidParams = params;
    const u = this.voxelMaterial.uniforms;
    u.uThreshold.value = params.threshold;
    this.solidThreshold = params.threshold;
    u.uAmbient.value = params.ambient;
    (u.uLightDir.value as THREE.Vector3).copy(
      lightDirection(params.lightAzimuth, params.lightElevation),
    );
    this.applySolidPresentation();
    // Threshold is also the centre-density refusal boundary. Raising it can
    // make a previously filled-centre grid safe to invert, and lowering it
    // can refuse one, without any worker round-trip.
    this.syncSolidBalloonUniforms();
    // uThreshold is where both marches stop, so an edit here re-prices
    // every ray. See {@link solidCapturePxCostMs} for why the
    // whole setter clears rather than the threshold alone.
    this.solidCapturePxCostMs = null;
  }

  /** Derive Solid's environment/floor payload from authored look and the
   * neutral presentation sphere retained by the cloud upload. In 3D that is
   * the cloud sphere; in 4D it is the origin/full-radius sphere installed by
   * {@link setPoints4}, stable across rotor and slice edits. */
  applySolidPresentation(): void {
    const params = this.solidParams;
    if (!params) return;
    packVoxelPresentation(this.voxelMaterial, {
      envLight: params.envLight,
      floor: this.solidFloorSpec(),
    });
  }

  /** Solid's floor payload, null while the floor is off or the cloud has
   * not yet installed its presentation sphere. */
  solidFloorSpec(): PresentationFloorSpec | null {
    const params = this.solidParams;
    if (!params) return null;
    const ball = params.floorEnabled ? this.floorBall : null;
    return presentationFloorSpec(ball, {
      pattern: params.floorPattern,
      tileScale: params.floorTileScale,
      emission: params.floorEmission,
      pentagrid: params.floorPentagrid,
      ...(this.solidFloorPaletteAlbedo !== null
        ? { albedo: this.solidFloorPaletteAlbedo }
        : {}),
    });
  }

  /**
   * Install or clear the Solid query-space tiling arm. The density volume and
   * the worker are never touched: tiling is pure material state, so edits are
   * live. A finite origin radius also accompanies worker-baked 4D tiling,
   * whose material deliberately has no query fold. Infinite lattices retain
   * their Balloon refusal.
   */
  setVoxelTiling(
    tiling: ResolvedTiling | null,
    finiteOriginRadius: number | null = null,
  ): void {
    this.host.renderNeeded = true;
    if (tiling && isResolvedLatticeTiling(tiling)) {
      setVoxelBalloon(this.voxelMaterial, null);
    }
    this.solidTilingOriginRadius = finiteOriginRadius;
    installVoxelTiling(this.voxelMaterial, tiling);
    this.syncVoxelTilingPresentationRadius();
    this.syncSolidBalloonCenterAlpha();
    this.syncSolidBalloonUniforms();
  }

  /** Probe the same displayed density the material inverts. A live finite
   * clip can remove an occupied centre without rebuilding its source grid. */
  private syncSolidBalloonCenterAlpha(): void {
    // Resolved with the echo off too: a filled centre disables the checkbox
    // before it is ticked.
    const ball = this.solidBalloonBall();
    if (ball === null) {
      this.solidBalloonCenterAlpha = 0;
      return;
    }
    const u = this.voxelMaterial.uniforms;
    const min = u.uBoundsMin.value as THREE.Vector3;
    const size = u.uBoundsSize.value as THREE.Vector3;
    const tiling = materialVoxelTiling(this.voxelMaterial);
    const image = this.voxelTexture.image;
    this.solidBalloonCenterAlpha = sampleSolidTiledVoxelAlpha(
      image.data as Uint8Array,
      image.width,
      [min.x, min.y, min.z],
      [min.x + size.x, min.y + size.y, min.z + size.z],
      ball.center,
      tiling && !isResolvedLatticeTiling(tiling) ? tiling : null,
    );
  }

  /** Re-derive the finite arm's presentation carrier radius from the CURRENT
   * grid's AABB — the fold's isometry confines every reflected copy to the
   * ball of the farthest corner norm, and the AABB moves per grid event. */
  private syncVoxelTilingPresentationRadius(): void {
    const tiling = materialVoxelTiling(this.voxelMaterial);
    if (!tiling || isResolvedLatticeTiling(tiling)) return;
    const u = this.voxelMaterial.uniforms;
    const boundsMin = u.uBoundsMin.value as THREE.Vector3;
    const boundsSize = u.uBoundsSize.value as THREE.Vector3;
    u.uTilingPresentationR.value = finiteTilingPresentationRadius(
      [boundsMin.x, boundsMin.y, boundsMin.z],
      [boundsSize.x, boundsSize.y, boundsSize.z],
    );
  }

  /**
   * Raymarch the density volume from the CURRENT camera, filling the canvas —
   * used in place of {@link render} while the solid render is active. Reads
   * the live camera each call, so orbit/zoom keep working mid-render.
   */
  renderSolid(): void {
    this.host.renderNeeded = false;
    this.host.camera.updateMatrixWorld();
    const u = this.voxelMaterial.uniforms;
    (u.uCamPos.value as THREE.Vector3).copy(this.host.camera.position);
    (u.uInvProjView.value as THREE.Matrix4)
      .multiplyMatrices(
        this.host.camera.projectionMatrix,
        this.host.camera.matrixWorldInverse,
      )
      .invert();
    // The frame's angular pixel footprint at THIS render's buffer — the
    // Solid path has no tier, so the live buffer IS the full-resolution
    // frame and the pentagrid floor's grout reads this directly.
    const drawingBuffer = this.host.renderer.getDrawingBufferSize(
      new THREE.Vector2(),
    );
    u.uPixelEps.value =
      (2 * Math.tan((this.host.camera.fov * Math.PI) / 360)) /
      Math.max(drawingBuffer.y, 1);
    this.host.renderer.setRenderTarget(null);
    this.voxelQuad.render(this.host.renderer);
    this.host.overlay();
  }

  /**
   * Save-PNG source while the solid render is active: render synchronously
   * right before the read so the drawing buffer is intact, exactly like
   * {@link captureFrame} (the renderer runs without `preserveDrawingBuffer`)
   * — including its export-resolution raymarch (the volume is
   * camera-independent, so one bigger frame is just more rays).
   *
   * Times itself into {@link solidCapturePxCostMs}, so the NEXT
   * export's modal decides from evidence instead of from export scale. The
   * clock spans the whole promise — a capture's wall is what the modal is
   * about, and the readback and PNG encode are part of the wait whether or
   * not they are part of the march. A capture that produced no image
   * teaches nothing and leaves the previous reading standing.
   */
  captureSolidFrame(exportScale = 1): Promise<ExportImage | null> {
    const started = performance.now();
    return this.host
      .capture(exportScale, () => {
        this.renderSolid();
        return exportImageFrom(this.host.renderer.domElement);
      })
      .then((image) => {
        if (image !== null) {
          // Null from a poisoned reading leaves the field null, which is
          // the "no evidence" state the fallback already handles — see
          // capture-cost.ts for why that beats keeping a defensible-looking
          // number nobody can defend.
          this.solidCapturePxCostMs = solidCaptureMsPerPx(
            performance.now() - started,
            image.width * image.height,
          );
        }
        return image;
      });
  }

  /**
   * Measured evidence for what a solid capture at `exportScale` would
   * cost, or null when none survives (nothing exported yet against this
   * volume and isosurface — the POSE is deliberately not an invalidator,
   * see {@link solidCapturePxCostMs}) — the solid twin of
   * {@link predictSurfaceCaptureMs}, feeding the same ONE
   * decision: whether the export modal skips its grace period and shows
   * at once. Never displayed, for the same reason its surface sibling
   * isn't — coverage and elapsed are measured, a predicted total is a
   * guess at the user's patience.
   *
   * Linear in the pixel count, which is what the march is: the same rays,
   * more of them. A capture's FIXED part — the drawing-buffer resize, the
   * encoder's own setup — rides inside the measured ms/px and is
   * therefore charged per pixel, so a 1x measurement predicting a 4x
   * export reads slightly high. Both directions are mild: reading high
   * opens a modal the grace period would have opened a third of a second
   * later anyway, and reading low merely declines to skip that grace
   * period, after which the modal appears on its own.
   */
  predictSolidCaptureMs(exportScale = 1): number | null {
    const { width, height } = this.host.exportSize(exportScale);
    return predictCaptureMs(this.solidCapturePxCostMs, width * height);
  }
}

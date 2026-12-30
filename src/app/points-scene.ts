import * as THREE from "three";
import { projectedOrigin4, sliceColorRemap } from "../fractal/project4";
import { clamp } from "../fractal/vec";
import type { Ball } from "../fractal/types";
import type { Vec3, Vec4 } from "../fractal/vec";

import { wSupport } from "./rotor4";
import { sliceMiddle } from "./four-d-view";
import {
  balloonEcho,
  BASE_POINT_SIZE,
  DISC_POINT_SIZE,
  DOF_POINT_SIZE,
  fogBand,
  FOUR_D_SLICE_WIDTH,
  GLOW_BASE_OPACITY,
  GLOW_POINT_SIZE,
  pointsFogColor,
} from "./points-look";
import type { RenderStyle } from "./points-style";

import { PointsSceneMaterials } from "./points-scene-materials";
import type { PointsSceneViews } from "./points-scene-views";
export interface PointsHost {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly views: PointsSceneViews;
  /** New points have landed in this ball. Finite tiles reach out to a radius
   * of their own. */
  landCloud(ball: Ball | null, finiteRadius?: number): void;
  echoChanged(): void;
  publishPalette(texture: THREE.DataTexture | null): void;
  publishBalloonTint(tint: Vec3, strength: number): void;
  publishFogTint(tint: Vec3, strength: number): void;
  publishFogDensity(density: number): void;
  readonly surfaceBalloonOn: boolean;
  /** The lines and markers around the points. */
  readonly guides: {
    updateFourDScaffoldPositions(): void;
    renderSurfaceLightGuides(camera: THREE.Camera, cssHeight: number): void;
  };
  /** The picture behind them. */
  readonly picture: {
    meanColor(): readonly [number, number, number];
    renderBackdrop(): void;
  };
  set renderNeeded(value: boolean);
}
/** The landed Points buffer and its display state. Frame and projection
 * changes use the live renderer and camera owned by FractalScene. */
export class PointsScene {
  constructor(
    private readonly host: PointsHost,
    private readonly graphics = new PointsSceneMaterials(
      host.scene,
      host.camera,
      host.renderer,
      host.viewportWidth,
      host.viewportHeight,
      host.picture.meanColor(),
    ),
  ) {}
  get center() {
    return this.graphics.fourDMaterial.uniforms.uCenter4.value as THREE.Vector4;
  }
  resize(width: number, height: number): void {
    this.graphics.composer.setSize(width, height);
  }
  setPixelRatio(ratio: number): void {
    this.graphics.composer.setPixelRatio(ratio);
  }
  syncBufferDependents(): void {
    this.graphics.syncBufferDependents(
      this.host.renderer.getDrawingBufferSize(new THREE.Vector2()),
    );
  }
  private _balloonEchoEnabled = false;
  /** Lazily allocated echo-only palette ramp. The primary cloud never binds
   * this texture and continues to read pointGeometry's `color` attribute.
   * Null is the explicit inherit state and allocates/uploads nothing. */
  private _balloonEchoPaletteTexture: THREE.DataTexture | null = null;
  /** Shared selection gate for Points and both Surface engines. */
  private _balloonPaletteEnabled = false;
  /** Independent compute upload revision; never aliases surfaceLUTVersion. */
  private _balloonPaletteLUTVersion = 0;
  // THE ONE BALLOON SPHERE (fractal/balloon-ball.ts): Surface's own ball for
  // the landed cloud's system, which Points, Flame and Solid all invert
  // through. The upload hands over a source rather than a ball because the
  // build is only worth paying for while an echo can draw: the worker bakes
  // the ball when the request had the echo on, and switching it on later
  // resolves it here, once. A 4D ball is centred on the 4D origin; see
  // balloonSphere for where that sits on screen.
  private balloonBallSource: (() => Ball | null) | null = null;
  private balloonBall: Ball | null = null;
  private _balloonBallIs4D = false;
  private landedPointTilingKind: "finite" | "lattice" | undefined;
  /** Whether the landed cloud is a sphere-inversion boundary sample. Balloon
   * is refused for that family (`surface-eligibility.ts`'s combination
   * policy), so the echo stays hidden over it while the authored flag keeps
   * the user's intent. */
  private landedSphereInversionCloud = false;
  // Normalized multiple of the cloud's enclosing-ball radius (see
  // fractal/balloon-ball.ts's buildBalloon). Mirrors state-params.ts's
  // DEFAULT_BALLOON_RADIUS as a plain literal rather than an import — the
  // balloon echo is off by default (this value is inert until
  // setBalloonEchoEnabled(true)), and control-spec.ts's checkbox effect
  // pushes the real slider value the moment it turns on.
  private _balloonEchoRadius = 1.6;
  // Depth-fog density multiplier: scales the fog distance unit
  // for this.fog (updateFog), the balloon echo's radial fade
  // (syncBalloonEchoUniforms), and both surface tracers' uFogDensity — see
  // setFogDensity. Mirrors state-params.ts's DEFAULT_FOG_DENSITY as a plain
  // literal rather than an import, exactly like balloonEchoRadius above;
  // main.ts pushes the real (possibly-restored) value at boot and on
  // every snapshot load regardless, so this default only matters for the
  // instant before that first push.
  private _fogDensity = 1;
  // Fog tint: rgb01 color + 0..1 strength shifting what depth
  // fog blends toward, applied AFTER the backdrop-derived midpoint
  // (applyFogColor) and pushed to the three fog-bearing materials — see
  // setFogTint. Mirrors state-params.ts's defaults as plain literals exactly
  // like fogDensity above; strength 0 is the untinted identity.
  private _fogTint: [number, number, number] = [1, 1, 1];
  private _fogTintStrength = 0;
  // Balloon tint: rgb01 color + 0..1 strength blended onto the
  // shell's BASE ALBEDO — the explorer echo (BALLOON_ECHO_VERTEX's
  // uEchoTint/uEchoTintStrength) AND both surface tracers
  // (packSurfaceBalloonTint on surfaceMaterial/surfaceMaterial4) — ONE
  // setting across all three, see setBalloonTint. Mirrors state-params.ts's
  // defaults as plain literals exactly like fogTint above; strength 0 is
  // the untinted identity in every arm and both dimensions.
  private _balloonTint: [number, number, number] = [0, 0, 0];
  private _balloonTintStrength = 0;
  private renderStyle: RenderStyle = "depthFade";

  // True while the 4D projection owns the point cloud, so setRenderStyle records
  // the requested style without clobbering fourDMaterial (see setFourDActive).
  private _fourDActive = false;
  // prettier-ignore
  private _fourDRot: number[] = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  // Half-extents of the current 4D cloud's bounds box, the other input (with
  // fourDRot) to the w-color amplitude — see updateWAmp4.
  private _fourDHalfExtents: Vec4 = [0, 0, 0, 0];
  /** 4D distance between the tumble pivot and the midpoint of the box
   * {@link fourDHalfExtents} describes: what a ball around the pivot needs on
   * top of the box's own to cover the cloud at every tumble angle. */
  private fourDPivotOffset = 0;

  get fourDRot() {
    return this._fourDRot;
  }
  get fourDHalfExtents() {
    return this._fourDHalfExtents;
  }
  get balloonBallIs4D() {
    return this._balloonBallIs4D;
  }
  get balloonEchoEnabled() {
    return this._balloonEchoEnabled;
  }
  get balloonEchoRadius() {
    return this._balloonEchoRadius;
  }
  get balloonPaletteEnabled() {
    return this._balloonPaletteEnabled;
  }
  get balloonPaletteLUTVersion() {
    return this._balloonPaletteLUTVersion;
  }
  get balloonEchoPaletteTexture() {
    return this._balloonEchoPaletteTexture;
  }
  get balloonTint() {
    return this._balloonTint;
  }
  get balloonTintStrength() {
    return this._balloonTintStrength;
  }
  get fogTint() {
    return this._fogTint;
  }
  get fogTintStrength() {
    return this._fogTintStrength;
  }
  get fogDensity() {
    return this._fogDensity;
  }
  get fourDActive() {
    return this._fourDActive;
  }
  /** Upload a freshly generated point cloud (interleaved xyz + rgb buffers). */
  setPoints(
    positions: Float32Array,
    colors: Float32Array,
    tilingOriginRadius?: number,
    tilingKind?: "finite" | "lattice",
    balloonSource: (() => Ball | null) | null = null,
  ): void {
    this.host.renderNeeded = true;
    this.landedPointTilingKind = tilingKind;
    this.graphics.pointGeometry.setAttribute(
      "position",
      new THREE.BufferAttribute(positions, 3),
    );
    this.graphics.pointGeometry.setAttribute(
      "color",
      new THREE.BufferAttribute(colors, 3),
    );
    // Drop any 4D `w` attribute left over from the projection view, so a stale
    // (possibly shorter) w buffer never lingers on the 3D cloud.
    this.graphics.pointGeometry.deleteAttribute("w");
    // A fresh cloud always shows whole: clear any "Watch it build" prefix
    // limit a replay left on the shared geometry. main.ts cancels
    // the replay on arrival too — this keeps the upload self-consistent even
    // if a future caller forgets.
    this.setDrawCount(null);
    this.setReplayCursor(null);
    if (positions.length === 0) {
      // A legal tiled request may deterministically produce no accepted
      // images. Install that empty geometry as-is: Three's empty-position
      // warning is not an error condition here, and no stale source ball may
      // keep Balloon/Solid presentation alive over the vanished cloud.
      this.graphics.pointGeometry.boundingSphere = new THREE.Sphere(
        new THREE.Vector3(),
        0,
      );
    } else {
      this.graphics.pointGeometry.computeBoundingSphere();
    }
    const sphere = this.graphics.pointGeometry.boundingSphere;
    this.balloonBallSource = positions.length > 0 ? balloonSource : null;
    this.balloonBall = null;
    this._balloonBallIs4D = false;
    this.host.landCloud(
      positions.length > 0 && sphere
        ? {
            center: [sphere.center.x, sphere.center.y, sphere.center.z],
            radius: sphere.radius,
          }
        : null,
      tilingKind === "finite" ? tilingOriginRadius : undefined,
    );
    // The balloon echo's uEcho* uniforms are all derived from the balloon
    // sphere, which just moved. Off, this is a no-op: enabling re-derives
    // them before the echo becomes visible.
    this.syncBalloonEchoUniforms();
    this.syncBalloonEchoVisibility();
  }

  /**
   * Upload a freshly generated 4D cloud: the projected-to-3D
   * `xyz` positions plus the separate `w` coordinate the shader colors by, and
   * the 4D `pivot` the shader rotates about and the bounds box
   * (`halfExtents` around `boxCenter`) its signed-w signal is measured in.
   * `radius` is the exact rotation-invariant ball around `boxCenter` the
   * frustum-culling sphere is built from, while `originRadius` is Solid's
   * exact full-cloud origin-relative ball. Any
   * `color` attribute is dropped: it belonged to the previous cloud (possibly
   * a different length),
   * and main.ts re-points the color source — re-baking the attribute when the
   * current 4D color mode needs one — via {@link setFourDColorSource} right
   * after every upload.
   */
  setPoints4(
    positions: Float32Array,
    w: Float32Array,
    pivot: Vec4,
    radius: number,
    originRadius: number,
    halfExtents: Vec4,
    boxCenter: Vec4,
    tilingOriginRadius?: number,
    tilingKind?: "finite" | "lattice",
    balloonSource: (() => Ball | null) | null = null,
  ): void {
    this.host.renderNeeded = true;
    this.landedPointTilingKind = tilingKind;
    this.graphics.pointGeometry.setAttribute(
      "position",
      new THREE.BufferAttribute(positions, 3),
    );
    this.graphics.pointGeometry.setAttribute(
      "w",
      new THREE.BufferAttribute(w, 1),
    );
    this.graphics.pointGeometry.deleteAttribute("color");
    // Same replay-reset as setPoints: a fresh upload shows whole.
    this.setDrawCount(null);
    this.setReplayCursor(null);

    const u = this.graphics.fourDMaterial.uniforms;
    (u.uCenter4.value as THREE.Vector4).set(
      pivot[0],
      pivot[1],
      pivot[2],
      pivot[3],
    );
    (u.uBoxCenter4.value as THREE.Vector4).set(
      boxCenter[0],
      boxCenter[1],
      boxCenter[2],
      boxCenter[3],
    );
    this.fourDPivotOffset = Math.hypot(
      pivot[0] - boxCenter[0],
      pivot[1] - boxCenter[1],
      pivot[2] - boxCenter[2],
      pivot[3] - boxCenter[3],
    );
    this._fourDHalfExtents = halfExtents;
    this.updateWAmp4();

    // Set the bounding sphere MANUALLY rather than computeBoundingSphere(): the
    // raw xyz attribute only bounds the un-rotated projection and underestimates
    // where the shader moves points as the cloud tumbles. But a 4D ball around
    // the pivot is rotation-invariant, and its orthographic projection always
    // sits inside the SAME xyz sphere, so a sphere there bounds the projection
    // at EVERY tumble angle — frustum culling stays correct throughout. The
    // ball reaches every point once `radius`, measured from the box's midpoint,
    // is widened by how far the pivot sits from it. (1.001 is a hair of slack
    // against Float32 round.)
    this.graphics.pointGeometry.boundingSphere = new THREE.Sphere(
      new THREE.Vector3(pivot[0], pivot[1], pivot[2]),
      (radius + this.fourDPivotOffset) * 1.001,
    );

    this.balloonBallSource = positions.length > 0 ? balloonSource : null;
    this.balloonBall = null;
    this._balloonBallIs4D = true;
    this.host.landCloud(
      positions.length > 0 ? { center: [0, 0, 0], radius: originRadius } : null,
      tilingKind === "finite" ? tilingOriginRadius : undefined,
    );
    this.syncBalloonEchoUniforms();
    this.syncBalloonEchoVisibility();

    // The scaffold turns about the same pivot, which a fresh generation may
    // have moved — re-pose it.
    this.host.guides.updateFourDScaffoldPositions();
  }

  /**
   * Replace only the per-point colors, leaving positions (and the bounding
   * sphere) untouched. Lets a color-mode switch recolor the existing cloud
   * without re-running the chaos game.
   */
  setColors(colors: Float32Array): void {
    this.host.renderNeeded = true;
    this.graphics.pointGeometry.setAttribute(
      "color",
      new THREE.BufferAttribute(colors, 3),
    );
  }

  /**
   * Draw only the first `count` points of the cloud — the "Watch it build"
   * replay. The buffers arrive in chaos-game generation order (one
   * point per orbit step, for the 3D and 4D paths alike), so the growing
   * prefix IS a faithful replay of how the attractor was drawn. `null`
   * restores the full cloud. Positions, colors, and the bounding sphere are
   * untouched: the full-cloud sphere is a superset of every prefix, so
   * frustum culling stays correct throughout.
   */
  setDrawCount(count: number | null): void {
    // Per-frame caller (the replay's done-linger repeats `null`): skip the
    // dirty mark when the range is already what's asked for.
    const target = count ?? Infinity;
    if (this.graphics.pointGeometry.drawRange.count === target) return;
    this.graphics.pointGeometry.setDrawRange(0, target);
    this.host.renderNeeded = true;
  }

  /**
   * Pin the replay cursor — a bright, depth-test-free spark — onto the cloud
   * point at `index`, or hide it with `null`. In the 4D projection the stored
   * xyz is the UN-rotated projection, so the cursor applies the same
   * rotate-about-center the vertex shader does (the CPU twin in
   * {@link updateFourDScaffoldPositions}); called once per frame during a
   * replay, it rides the tumble exactly like the points themselves.
   */
  setReplayCursor(index: number | null): void {
    const position = this.graphics.pointGeometry.getAttribute("position") as
      THREE.BufferAttribute | undefined;
    if (index === null || !position || index < 0 || index >= position.count) {
      if (this.graphics.replayCursor.visible) {
        this.graphics.replayCursor.visible = false;
        this.host.renderNeeded = true;
      }
      return;
    }
    let x = position.getX(index);
    let y = position.getY(index);
    let z = position.getZ(index);
    if (this._fourDActive) {
      const wAttr = this.graphics.pointGeometry.getAttribute("w") as
        THREE.BufferAttribute | undefined;
      const w = wAttr ? wAttr.getX(index) : 0;
      const m = this._fourDRot;
      const c = this.graphics.fourDMaterial.uniforms.uCenter4
        .value as THREE.Vector4;
      const dx = x - c.x;
      const dy = y - c.y;
      const dz = z - c.z;
      const dw = w - c.w;
      x = m[0] * dx + m[1] * dy + m[2] * dz + m[3] * dw + c.x;
      y = m[4] * dx + m[5] * dy + m[6] * dz + m[7] * dw + c.y;
      z = m[8] * dx + m[9] * dy + m[10] * dz + m[11] * dw + c.z;
    }
    // Per-frame caller: an idle replay (paused phase) re-pins the same spot —
    // don't mark the frame dirty for it.
    if (
      this.graphics.replayCursor.visible &&
      this.graphics.replayCursor.position.x === x &&
      this.graphics.replayCursor.position.y === y &&
      this.graphics.replayCursor.position.z === z
    ) {
      return;
    }
    this.graphics.replayCursor.position.set(x, y, z);
    this.graphics.replayCursor.visible = true;
    this.host.renderNeeded = true;
  }

  /**
   * Point the 4D shader's color at its source: either a diverging
   * side-color pair (the "w depth" modes — pure shader work on the signed
   * rotated w; see `color.ts`'s `W_SIDE_PALETTES`) or a baked per-point
   * attribute (`buildColors4`'s rotation-invariant transform / 4D-radius
   * modes). The gray-notch magnitude modulation applies either way — see
   * FOUR_D_VERTEX. Passing sides drops any baked attribute so a stale buffer
   * from a previous mode never lingers; the shader's `color` attribute then
   * falls back to ShaderMaterial's default (white), which `uUseAttrColor = 0`
   * multiplies out entirely.
   */
  setFourDColorSource(
    source: { sides: { neg: Vec3; pos: Vec3 } } | { colors: Float32Array },
  ): void {
    this.host.renderNeeded = true;
    const u = this.graphics.fourDMaterial.uniforms;
    if ("sides" in source) {
      (u.uSideNeg.value as THREE.Vector3).set(...source.sides.neg);
      (u.uSidePos.value as THREE.Vector3).set(...source.sides.pos);
      u.uUseAttrColor.value = 0;
      this.graphics.pointGeometry.deleteAttribute("color");
    } else {
      this.graphics.pointGeometry.setAttribute(
        "color",
        new THREE.BufferAttribute(source.colors, 3),
      );
      u.uUseAttrColor.value = 1;
    }
  }

  /**
   * Select how the point cloud conveys depth. Swaps the point material and
   * configures fog/background/post-processing for the chosen style.
   */
  setRenderStyle(style: RenderStyle): void {
    this.host.renderNeeded = true;
    this.renderStyle = style;
    // The 4D projection never swaps away from its dedicated additive
    // material. Only the two depth mechanisms whose representation survives
    // stacked w-layers select shader modes; Aerial's coloured fog and EDL's
    // single depth sample remain reasoned refusals and therefore resolve to
    // the plain projected-points path.
    this.graphics.fourDMaterial.uniforms.uDepthStyle.value =
      style === "glow" ? 1 : style === "dof" ? 2 : 0;
    // While the 4D projection owns the point cloud, record the requested style
    // (so exiting 4D can restore it) and configure that material's shader mode,
    // but don't overwrite fourDMaterial. The scene must not be corruptible
    // even if a caller changes style while the 4D view is live.
    if (this._fourDActive) return;
    // The backdrop itself no longer varies by style: every style
    // shows the one Background-control gradient (`this.host.picture.backdropTexture`,
    // already installed as scene.background), and the fog color tracks its
    // midpoint via setBackground. A style only picks its material and
    // whether fog applies — "aerial" used to force the haze backdrop, and
    // documents predating the persisted backdrop still get it, via
    // persist.ts's decode migration rather than anything here.
    switch (style) {
      case "depthFade":
        this.graphics.pointCloud.material = this.graphics.baseMaterial;
        this.host.scene.fog = this.graphics.fog;
        break;
      case "aerial":
        this.graphics.pointCloud.material = this.graphics.baseMaterial;
        this.host.scene.fog = this.graphics.fog;
        break;
      case "glow":
        this.graphics.pointCloud.material = this.graphics.glowMaterial;
        this.host.scene.fog = null;
        break;
      case "dof":
        this.graphics.pointCloud.material = this.graphics.dofMaterial;
        this.host.scene.fog = null;
        break;
      case "edl":
        this.graphics.pointCloud.material = this.graphics.discMaterial;
        this.host.scene.fog = null;
        break;
    }
  }

  /**
   * Enter or exit the 4D projection view. Swaps the point cloud
   * to fourDMaterial on entry; on exit, restores the current render style's
   * material by re-running {@link setRenderStyle} (which owns the style→material
   * mapping) rather than duplicating it here.
   */
  setFourDActive(active: boolean): void {
    this.host.renderNeeded = true;
    this._fourDActive = active;
    this.host.views.syncPointsCanvasLabel();
    // The echo remains visible across the dimensional flip. This uniform
    // chooses direct 3D inversion or project-then-invert inside its one shader.
    this.graphics.balloonEchoMaterial.uniforms.uFourDActive.value = active
      ? 1
      : 0;
    if (active) {
      this.graphics.pointCloud.material = this.graphics.fourDMaterial;
    } else {
      // fourDActive is now false, so this restores the recorded style's
      // material (and its fog/background) instead of being guarded out.
      this.setRenderStyle(this.renderStyle);
    }
  }

  /**
   * Toggle the balloon echo: a second point cloud sharing the
   * explorer's own geometry, sphere-inverted about its enclosing ball — see
   * {@link syncBalloonEchoUniforms} and fractal/balloon.ts.
   * Visible when `on` and finite/ordinary geometry has landed; the shader
   * selects direct 3D inversion or 4D project-then-invert.
   */
  setBalloonEchoEnabled(on: boolean): void {
    if (this._balloonEchoEnabled === on) return;
    this._balloonEchoEnabled = on;
    this.host.renderNeeded = true;
    this.syncBalloonEchoUniforms();
    this.host.echoChanged();
    this.syncBalloonEchoVisibility();
  }

  /** Mark whether the landed cloud is a sphere-inversion boundary sample,
   * over which the Points echo stays hidden (the family refuses Balloon).
   * Keyed on LANDED geometry, like the lattice gate, so a delayed result
   * never shows an echo of a cloud that is not on screen. */
  setLandedSphereInversionCloud(on: boolean): void {
    if (this.landedSphereInversionCloud === on) return;
    this.landedSphereInversionCloud = on;
    this.syncBalloonEchoVisibility();
  }

  /**
   * Set the balloon echo's radius as a NORMALIZED multiple of the cloud's
   * own enclosing-ball radius (`rMult = 1` touches the attractor's extent —
   * see fractal/balloon-ball.ts's `buildBalloon`, whose `rMult` carries the
   * same meaning). Live per-frame-updatable: the "Inflate" replay
   * (main.ts's `onBalloonInflate`) pushes it every tick of its sweep, and
   * this equality guard is what keeps that render-on-demand-correct.
   */
  setBalloonEchoRadius(rMult: number): void {
    if (this._balloonEchoRadius === rMult) return;
    this._balloonEchoRadius = rMult;
    this.host.renderNeeded = true;
    this.syncBalloonEchoUniforms();
    this.host.echoChanged();
    this.syncBalloonEchoVisibility();
  }

  /**
   * Set the Points echo's independent 256x3 palette LUT. `null` is explicit
   * inherit: the echo keeps the main point's sourceColor exactly, including
   * the shared 4D projection/color path. A real LUT is uploaded into one
   * echo-only RGBA8 texture and sampled in the vertex shader before the
   * existing tint/dim/fade/magnification operations. Nothing here mutates the
   * shared geometry or its primary `color` attribute.
   *
   * The echo Points object is absent from rendering while disabled, and a
   * palette edit in that state deliberately does not dirty the live frame.
   * Enabling it later already marks the frame dirty through
   * {@link setBalloonEchoEnabled}.
   */
  setBalloonPalette(lut: Float32Array | null): void {
    const u = this.graphics.balloonEchoMaterial.uniforms;
    if (lut === null) {
      if (!this._balloonPaletteEnabled) return;
      this._balloonPaletteEnabled = false;
      u.uEchoUsePalette.value = 0;
      this.host.publishPalette(null);
      if (this._balloonEchoEnabled || this.host.surfaceBalloonOn) {
        this.host.renderNeeded = true;
      }
      return;
    }
    if (lut.length !== 256 * 3) {
      throw new RangeError(
        `Balloon palette LUT must contain 768 channels; received ${lut.length}`,
      );
    }

    if (!this._balloonEchoPaletteTexture) {
      this._balloonEchoPaletteTexture = new THREE.DataTexture(
        new Uint8Array(256 * 4),
        256,
        1,
      );
      // Lookups explicitly address texel centres after applying the shared
      // floor(t*256) bucketing rule, so nearest filtering is the honest state.
      this._balloonEchoPaletteTexture.minFilter = THREE.NearestFilter;
      this._balloonEchoPaletteTexture.magFilter = THREE.NearestFilter;
      this._balloonEchoPaletteTexture.wrapS = THREE.ClampToEdgeWrapping;
      this._balloonEchoPaletteTexture.wrapT = THREE.ClampToEdgeWrapping;
      u.uEchoPalette.value = this._balloonEchoPaletteTexture;
    }

    const data = this._balloonEchoPaletteTexture.image.data as Uint8Array;
    let changed = false;
    for (let i = 0; i < 256; i++) {
      const o = i * 4;
      const r = Math.round(clamp(lut[i * 3], 0, 1) * 255);
      const g = Math.round(clamp(lut[i * 3 + 1], 0, 1) * 255);
      const b = Math.round(clamp(lut[i * 3 + 2], 0, 1) * 255);
      if (
        data[o] !== r ||
        data[o + 1] !== g ||
        data[o + 2] !== b ||
        data[o + 3] !== 255
      ) {
        data[o] = r;
        data[o + 1] = g;
        data[o + 2] = b;
        data[o + 3] = 255;
        changed = true;
      }
    }
    if (changed) this._balloonEchoPaletteTexture.needsUpdate = true;
    const enabling = !this._balloonPaletteEnabled;
    this._balloonPaletteEnabled = true;
    u.uEchoUsePalette.value = 1;
    this.host.publishPalette(this._balloonEchoPaletteTexture);
    if (changed) this._balloonPaletteLUTVersion++;
    if (
      (changed || enabling) &&
      (this._balloonEchoEnabled || this.host.surfaceBalloonOn)
    ) {
      this.host.renderNeeded = true;
    }
  }

  /**
   * The balloon sphere as the landed cloud DISPLAYS it, or null when no echo
   * can draw. A 4D ball is centred on the 4D origin, which the tumble's
   * pivot about the cloud's centre carries to `projectedOrigin4`; a 3D ball
   * is already in display space.
   */
  balloonSphere(): Ball | null {
    if (this.balloonBallSource) {
      this.balloonBall = this.balloonBallSource();
      this.balloonBallSource = null;
    }
    const ball = this.balloonBall;
    if (!ball || !(ball.radius > 0)) return null;
    if (!this._balloonBallIs4D) return ball;
    const c = this.graphics.fourDMaterial.uniforms.uCenter4
      .value as THREE.Vector4;
    return {
      center: projectedOrigin4(this._fourDRot, [c.x, c.y, c.z, c.w]),
      radius: ball.radius,
    };
  }

  /**
   * Re-derive every uEcho* uniform from {@link balloonEchoRadius} and the
   * shared {@link balloonSphere}. A no-op while the echo is off or no sphere
   * exists. Called from both upload paths, both balloon-echo setters and the
   * 4D tumble, which carries the sphere's centre — cheap enough to re-run
   * unconditionally rather than tracking which input changed.
   */
  private syncBalloonEchoUniforms(): void {
    if (!this._balloonEchoEnabled) return;
    const sphere = this.balloonSphere();
    if (!sphere) return;
    const echo = balloonEcho(sphere, this._balloonEchoRadius, this._fogDensity);
    const u = this.graphics.balloonEchoMaterial.uniforms;
    (u.uEchoCenter.value as THREE.Vector3).set(...echo.center);
    u.uEchoR.value = echo.R;
    // The echo's own palette divides a point's distance from the centre by
    // this, as it was before the inversion. In 4D that point is
    // projectPoint4's result, so both dimensions meet at the same formula in
    // BALLOON_ECHO_VERTEX.
    u.uEchoRho.value = echo.rho;
    u.uEchoFloor2.value = echo.floor2;
    u.uEchoFadeStart.value = echo.fadeStart;
    u.uEchoFadeEnd.value = echo.fadeEnd;
  }

  /**
   * Recompute {@link balloonEchoPoints}'s visibility from
   * {@link balloonEchoEnabled}, equality-guarded like every other per-frame
   * setter. Dimensionality changes the echo shader's source mapping,
   * not whether the authored echo exists.
   */
  private syncBalloonEchoVisibility(): void {
    const visible =
      this._balloonEchoEnabled &&
      this.landedPointTilingKind !== "lattice" &&
      !this.landedSphereInversionCloud &&
      this.balloonSphere() !== null;
    if (this.graphics.balloonEchoPoints.visible === visible) return;
    this.graphics.balloonEchoPoints.visible = visible;
    this.host.renderNeeded = true;
  }

  /**
   * Set the 4D rotation uniform. `m` is a row-major 16-entry
   * array — the format affine4.ts's `rotationMatrix4` produces.
   * `THREE.Matrix4.set()` takes its arguments in row-major order and stores them
   * column-major internally (exactly the WebGL layout the shader's `mat4 uRot4`
   * expects), so handing the row-major array straight to `set()` is the correct
   * pairing.
   */
  setRot4(m: number[]): void {
    // Per-frame caller (the 4D tumble tick): a paused tumble hands back the
    // same matrix — don't mark the frame dirty for it.
    const prev = this._fourDRot;
    let changed = false;
    for (let i = 0; i < 16; i++) {
      if (prev[i] !== m[i]) {
        changed = true;
        break;
      }
    }
    if (!changed) return;
    this.host.renderNeeded = true;
    const uRot4 = this.graphics.fourDMaterial.uniforms.uRot4
      .value as THREE.Matrix4;
    // prettier-ignore
    uRot4.set(
      m[0],  m[1],  m[2],  m[3],
      m[4],  m[5],  m[6],  m[7],
      m[8],  m[9],  m[10], m[11],
      m[12], m[13], m[14], m[15],
    );
    // The scaffold rides the exact same rotation, applied on the CPU (see the
    // field comment). `rotationMatrix4` hands us a fresh array every call, so
    // keeping the reference is safe.
    this._fourDRot = m;
    this.updateWAmp4();
    this.host.guides.updateFourDScaffoldPositions();
    this.syncBalloonEchoUniforms();
  }

  /** Re-aim the w-color normalization at the current rotation: 1 / (the 4D
   * bounds box's support in the rotated-w direction) — the exact max
   * |rotated w| any stored point can reach at this tumble angle.
   * Called on every rotation change and cloud upload; four |m_wi|*h_i terms,
   * so the per-frame cost is noise next to the scaffold re-pose that shares
   * the trigger. The 1e-6 floor covers empty or w-flat clouds, whose q.w is
   * 0 anyway (s = 0, the palette's neutral gray). */
  private updateWAmp4(): void {
    this.graphics.fourDMaterial.uniforms.uInvWAmp4.value =
      1 / Math.max(wSupport(this._fourDRot, this._fourDHalfExtents), 1e-6);
  }

  /** The landed 4D cloud's slice zero (`four-d-view.ts`'s `sliceMiddle`),
   * read off the same box the cloud shader measures signed w in. A tiled
   * cloud's box is the origin's own. `inUse` is the zero to keep if the cloud
   * still agrees with it. */
  fourDSliceMiddle(inUse?: Vec4): Vec4 {
    const b = this.graphics.fourDMaterial.uniforms.uBoxCenter4
      .value as THREE.Vector4;
    return sliceMiddle([b.x, b.y, b.z, b.w], this._fourDHalfExtents, inUse);
  }

  /** The landed cloud's support in the rotated-w direction at the current
   * rotor — the factor {@link setSurface4View} multiplies a normalized slice
   * centre by to reach the tracer's world `uW0`. Exposed so main.ts can
   * convert a document's WORLD hyperplane (`FourDPose.sliceW`) into this
   * cloud's normalized reading and back, through the one definition both
   * directions share. 0 before any 4D cloud has landed, which the caller
   * reads as "no conversion available yet". `m` asks for another rotor's
   * support on the same cloud. */
  fourDWSupport(m: number[] = this._fourDRot): number {
    return wSupport(m, this._fourDHalfExtents);
  }

  /**
   * Configure the soft w-slice: a Gaussian opacity window around
   * `center` in SIGNED normalized rotated-w units (the [-1, 1] range the
   * shader's diverging palette uses), with a fixed width and a visibility floor
   * so the unsliced projection stays as ghost context. The normalization
   * tracks the cloud's w-amplitude at the current rotation, so
   * [-1, 1] always spans the occupied w-range — the slider has no dead zones
   * on anisotropic clouds. A handful of uniform writes, so sweeping the
   * slider costs nothing per frame.
   *
   * `relativeColor` recenters the w-ramp color modes' diverging
   * palette on the slice window — `sliceColorRemap` owns the gate and the
   * mapping (identity uniforms when the slice is off or the option unchosen),
   * so the shader's remap can't drift from the flame/solid renders'.
   */
  setFourDSlice(on: boolean, center: number, relativeColor: boolean): void {
    this.host.renderNeeded = true;
    this.graphics.fourDMaterial.uniforms.uSliceOn.value = on ? 1 : 0;
    this.graphics.fourDMaterial.uniforms.uSliceCenter.value = center;
    const { shift, invScale } = sliceColorRemap({
      sliceOn: on,
      sliceRelativeColor: relativeColor,
      sliceCenter: center,
      sliceWidth: FOUR_D_SLICE_WIDTH,
    });
    this.graphics.fourDMaterial.uniforms.uSliceColorShift.value = shift;
    this.graphics.fourDMaterial.uniforms.uSliceColorInvScale.value = invScale;
  }

  /**
   * Enable/disable the 4D projection's camera-depth fade: dim each
   * point's additive contribution with camera distance — see FOUR_D_VERTEX's
   * header for why fade-to-black is the only 3D depth style that survives
   * additive blending. One uniform write; the near/far band itself follows
   * the camera per rendered frame via {@link updateFourDFade}.
   */
  setFourDDepthFade(on: boolean): void {
    this.host.renderNeeded = true;
    this.graphics.fourDMaterial.uniforms.uFadeOn.value = on ? 1 : 0;
  }

  /**
   * Scale every render style's points by `multiplier` (1 = authored size).
   * Applied to all materials at once so switching styles preserves the choice.
   */
  setPointSize(multiplier: number): void {
    this.host.renderNeeded = true;
    this.graphics.baseMaterial.size = BASE_POINT_SIZE * multiplier;
    this.graphics.discMaterial.size = DISC_POINT_SIZE * multiplier;
    this.graphics.glowMaterial.size = GLOW_POINT_SIZE * multiplier;
    this.graphics.dofMaterial.uniforms.uSize.value =
      DOF_POINT_SIZE * multiplier;
    this.graphics.fourDMaterial.uniforms.uSize.value =
      DOF_POINT_SIZE * multiplier;
    this.graphics.fourDMaterial.uniforms.uGlowSize.value =
      GLOW_POINT_SIZE * multiplier;
  }

  /**
   * Scale the glow material's opacity by a density-adaptive exposure factor.
   * Called per frame while the glow style is active; pass 1 to reset.
   */
  setGlowExposure(factor: number): void {
    // Per-frame caller: static inputs produce the identical factor every
    // frame — don't mark the frame dirty for it.
    const opacity = GLOW_BASE_OPACITY * factor;
    const uGlowExposure = this.graphics.fourDMaterial.uniforms.uGlowExposure;
    if (
      this.graphics.glowMaterial.opacity === opacity &&
      uGlowExposure.value === factor
    ) {
      return;
    }
    this.graphics.glowMaterial.opacity = opacity;
    uGlowExposure.value = factor;
    this.host.renderNeeded = true;
  }

  /**
   * Set the depth-fog density multiplier — see state-model.ts's
   * `AppState.fogDensity` for what `0`/`1` mean. Pushes `uFogDensity` to
   * both surface tracers and the solid render's voxel raymarcher (the
   * {@link setSurfaceParams} push-to-both pattern: whichever the next
   * session activates is already current), then re-derives the two OTHER
   * fog-bearing renderers this one control reaches from the new value —
   * the points explorer's own fog band ({@link updateFog}) and the
   * balloon echo's radial fade ({@link syncBalloonEchoUniforms}).
   */
  setFogDensity(v: number): void {
    if (this._fogDensity === v) return;
    this._fogDensity = v;
    this.host.publishFogDensity(v);
    this.host.renderNeeded = true;
    this.updateFog();
    this.syncBalloonEchoUniforms();
  }

  /**
   * Set the fog tint — `tint` an rgb01 tuple, `strength` its
   * 0..1 blend weight; see state-model.ts's `AppState` fields for what they
   * mean. Pushes `uFogTint`/`uFogTintStrength` to both surface tracers
   * and the solid render's voxel raymarcher (the {@link setSurfaceParams}
   * push-to-both pattern, exactly like {@link setFogDensity}), then
   * re-derives the points explorer's fog color ({@link applyFogColor}) —
   * the tint applies AFTER the backdrop-midpoint derivation, so changing
   * background keeps the atmosphere setting meaningful. Strength 0 (the
   * default) is the bit-exact identity in every renderer; the WebGPU
   * compute path reads the stored pair at spec assembly instead.
   */
  setFogTint(tint: [number, number, number], strength: number): void {
    if (
      this._fogTintStrength === strength &&
      this._fogTint[0] === tint[0] &&
      this._fogTint[1] === tint[1] &&
      this._fogTint[2] === tint[2]
    ) {
      return;
    }
    this._fogTint = [tint[0], tint[1], tint[2]];
    this._fogTintStrength = strength;
    this.host.publishFogTint(tint, strength);
    this.host.renderNeeded = true;
    this.applyFogColor();
  }

  /**
   * Re-derive the points explorer's fog color: the backdrop midpoint
   * (fogged points veil toward what's actually behind them),
   * then the fog tint lerped on top — the tint applies AFTER
   * the midpoint derivation, so changing background keeps the atmosphere
   * setting meaningful. Strength 0 leaves the midpoint untouched.
   */
  applyFogColor(): void {
    const mean = this.host.picture.meanColor();
    this.graphics.fog.color.setRGB(
      ...pointsFogColor(mean, this._fogTint, this._fogTintStrength),
    );
  }

  /**
   * Set the balloon tint — `tint` an rgb01 tuple, `strength` its
   * 0..1 blend weight; see state-model.ts's `AppState` fields for what they mean.
   * ONE setter feeds every balloon renderer: the explorer echo
   * (balloonEchoMaterial's uEchoTint/uEchoTintStrength) and the surface
   * balloon (packSurfaceBalloonTint on BOTH surfaceMaterial and
   * surfaceMaterial4) plus Solid's query-space volume arm
   * (packVoxelBalloonTint), unconditionally — the uniform objects exist on
   * every material regardless of which arm is compiled —
   * the {@link setBalloonEchoRadius}/{@link setSurfaceBalloonRadius}
   * "one balloon, two renderers" precedent applied to color instead of
   * size. The compute path needs nothing beyond the field update +
   * renderNeeded: frame specs re-derive the pair from these stored fields
   * at every assembly, exactly {@link setSurfaceBalloonRadius}'s own
   * live-pose discipline ("frame specs re-derive the balloon block from
   * the stored rMult at every assembly"). Strength 0 (the default) is the
   * bit-exact identity in every renderer and both dimensions.
   */
  setBalloonTint(tint: [number, number, number], strength: number): void {
    if (
      this._balloonTintStrength === strength &&
      this._balloonTint[0] === tint[0] &&
      this._balloonTint[1] === tint[1] &&
      this._balloonTint[2] === tint[2]
    ) {
      return;
    }
    this._balloonTint = [tint[0], tint[1], tint[2]];
    this._balloonTintStrength = strength;
    this.host.renderNeeded = true;
    const u = this.graphics.balloonEchoMaterial.uniforms;
    (u.uEchoTint.value as THREE.Vector3).set(...tint);
    u.uEchoTintStrength.value = strength;
    this.host.publishBalloonTint(this._balloonTint, strength);
  }

  /**
   * Tighten the fog band to bracket the point cloud at the current distance.
   * No-op unless a depth-fading style (depthFade/aerial) is active.
   */
  updateFog(): void {
    this.updateFogFor(this.host.camera);
  }

  /** Camera-parameterized fog band used by each synchronized Points pane. */
  private updateFogFor(camera: THREE.Camera): void {
    const bounds = this.graphics.pointGeometry.boundingSphere;
    const fog = this.host.scene.fog;
    if (!bounds || bounds.radius === 0 || !(fog instanceof THREE.Fog)) return;

    const { near, far } = fogBand(
      camera.position.distanceTo(bounds.center),
      bounds.radius,
      this._fogDensity,
    );
    fog.near = near;
    fog.far = far;
  }

  /**
   * Re-bracket the camera-depth fade band around the projected 4D cloud — the
   * 4D sibling of {@link updateFog}, sharing its margin and minimum band.
   * Called from {@link render} on every 4D frame (the camera is final by
   * then), so the band is already current whenever the toggle switches the
   * fade on. The radius must be a 4D bounding ball's around uCenter4.xyz —
   * the length of the halfExtents 4-vector plus the pivot's distance from
   * that box's midpoint — because the stored xyz
   * attribute only bounds the UN-rotated projection: once w-extent rotates
   * into view the cloud projects wider, while the 4D ball bounds it at every
   * tumble angle (the same argument as setPoints4's bounding-sphere comment).
   */
  private updateFourDFade(camera: THREE.Camera = this.host.camera): void {
    const u = this.graphics.fourDMaterial.uniforms;
    if (u.uFadeOn.value === 0) return;
    const [hx, hy, hz, hw] = this._fourDHalfExtents;
    const radius = Math.hypot(hx, hy, hz, hw) + this.fourDPivotOffset;
    const c = u.uCenter4.value as THREE.Vector4;
    const camDist = Math.hypot(
      camera.position.x - c.x,
      camera.position.y - c.y,
      camera.position.z - c.z,
    );
    const { near, far } = fogBand(camDist, radius);
    u.uFadeNear.value = near;
    u.uFadeFar.value = far;
  }

  renderExplorer(): void {
    this.host.renderNeeded = false;
    if (this.host.views.pointsViewLayout === "four") {
      this.renderFourPointsViews();
      return;
    }
    // The 4D projection always keeps its dedicated additive material. Glow
    // adds the same bloom composer the flat glow uses after the material has
    // drawn its soft HDR sprites; DOF derives focus and camera-depth blur in
    // that material itself. Aerial and EDL intentionally fall through to a
    // plain render: coloured haze is not additive-layer-safe, and an EDL
    // depth target cannot retain several w-layers at one projected pixel.
    // The independent camera-depth fade is also part of the 4D material.
    if (this._fourDActive) {
      this.updateFourDFade();
      if (this.renderStyle === "glow") {
        this.graphics.composer.render();
      } else {
        if (this.renderStyle === "dof") this.focusDof(true);
        this.host.renderer.render(this.host.scene, this.host.camera);
      }
      this.host.guides.renderSurfaceLightGuides(
        this.host.camera,
        this.host.viewportHeight,
      );
      return;
    }
    switch (this.renderStyle) {
      case "glow":
        this.graphics.composer.render();
        break;
      case "dof":
        this.focusDof(false);
        this.host.renderer.render(this.host.scene, this.host.camera);
        break;
      case "edl":
        this.renderEdl();
        break;
      default:
        this.host.renderer.render(this.host.scene, this.host.camera);
    }
    this.host.guides.renderSurfaceLightGuides(
      this.host.camera,
      this.host.viewportHeight,
    );
  }

  /**
   * Render the shared scene graph through X/Y/Z fixed cameras and the normal
   * user camera. Full-screen post-processors (Bloom and EDL) intentionally do
   * not run here: their render targets and screen-space kernels span the
   * whole canvas and would bleed across pane boundaries. Their underlying
   * point materials remain active, yielding a stable placement preview; the
   * unchanged single view and saved-image captures retain the authored full
   * effect.
   */
  private renderFourPointsViews(): void {
    const viewports = this.host.views.livePointsViewports();
    this.host.views.syncAxisCameras(viewports);
    const renderer = this.host.renderer;

    // Paint the authored backdrop across the whole canvas first, including
    // the strip beneath the translucent desktop panel. Each subsequent
    // render clears only its own scissored cell with that same scene backdrop
    // before drawing the one shared set of points/guides.
    renderer.setScissorTest(false);
    renderer.setViewport(
      0,
      0,
      this.host.viewportWidth,
      this.host.viewportHeight,
    );
    this.host.picture.renderBackdrop();
    renderer.setScissorTest(true);
    const nativePointMaterials = [
      this.graphics.baseMaterial,
      this.graphics.discMaterial,
      this.graphics.glowMaterial,
      this.graphics.replayCursor.material as THREE.PointsMaterial,
    ];
    const nativePointSizes = nativePointMaterials.map(
      (material) => material.size,
    );
    try {
      for (const view of viewports) {
        if (view.width <= 0 || view.height <= 0) continue;
        const camera =
          view.kind === "current"
            ? this.host.camera
            : this.host.views.axisCamera(view.kind);
        const bottom = this.host.viewportHeight - view.top - view.height;
        renderer.setViewport(view.left, bottom, view.width, view.height);
        renderer.setScissor(view.left, bottom, view.width, view.height);
        // Three's built-in perspective attenuation uses the full render
        // target height, not the active viewport height. Counter-scale its
        // authored CSS-pixel size so half-height panes match Single exactly.
        // Orthographic projection skips Three's attenuation entirely, so its
        // separate factor reproduces that same target-plane pixel size.
        const pointScale =
          camera instanceof THREE.OrthographicCamera
            ? view.height /
              (2 * this.host.views.pointsCameraDistanceToTarget(camera))
            : view.height / Math.max(this.host.viewportHeight, 1);
        nativePointMaterials.forEach((material, index) => {
          material.size = nativePointSizes[index] * pointScale;
        });
        this.preparePointsCamera(camera, view.height);
        renderer.render(this.host.scene, camera);
        this.host.guides.renderSurfaceLightGuides(camera, view.height);
      }
    } finally {
      nativePointMaterials.forEach((material, index) => {
        material.size = nativePointSizes[index];
      });
      renderer.setScissorTest(false);
      renderer.setViewport(
        0,
        0,
        this.host.viewportWidth,
        this.host.viewportHeight,
      );
      this.preparePointsCamera(this.host.camera, this.host.viewportHeight);
    }
  }

  /** Push the camera-dependent shared fog/point uniforms before one pane. */
  private preparePointsCamera(camera: THREE.Camera, cssHeight: number): void {
    this.updateFogFor(camera);
    if (this._fourDActive) this.updateFourDFade(camera);
    if (this.renderStyle === "dof") this.focusDof(this._fourDActive, camera);
    const halfHeight = cssHeight * this.host.renderer.getPixelRatio() * 0.5;
    const orthographic = camera instanceof THREE.OrthographicCamera ? 1 : 0;
    const parallelPointScale =
      halfHeight / this.host.views.pointsCameraDistanceToTarget(camera);
    for (const material of [
      this.graphics.dofMaterial,
      this.graphics.fourDMaterial,
      this.graphics.balloonEchoMaterial,
    ]) {
      material.uniforms.uHalfHeight.value = halfHeight;
      material.uniforms.uOrthographic.value = orthographic;
      material.uniforms.uParallelPointScale.value = parallelPointScale;
    }
  }

  /** Park either depth-of-field material's focal plane on the cloud centre. */
  private focusDof(
    fourD: boolean,
    camera: THREE.Camera = this.host.camera,
  ): void {
    const bounds = this.graphics.pointGeometry.boundingSphere;
    const center = bounds ? bounds.center : ZERO;
    const focus = camera.position.distanceTo(center);
    const material = fourD
      ? this.graphics.fourDMaterial
      : this.graphics.dofMaterial;
    material.uniforms.uFocus.value = focus;
  }

  private renderEdl(): void {
    this.host.renderer.setRenderTarget(this.graphics.edlTarget);
    this.host.renderer.clear();
    this.host.renderer.render(this.host.scene, this.host.camera);
    this.host.renderer.setRenderTarget(null);

    const u = this.graphics.edlMaterial.uniforms;
    u.tColor.value = this.graphics.edlTarget.texture;
    u.tDepth.value = this.graphics.edlTarget.depthTexture;
    u.cameraNear.value = this.host.camera.near;
    u.cameraFar.value = this.host.camera.far;
    this.graphics.edlQuad.render(this.host.renderer);
  }
}
const ZERO = new THREE.Vector3();

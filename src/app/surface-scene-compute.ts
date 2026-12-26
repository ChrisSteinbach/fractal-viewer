/** Compute placement, focus and camera inputs. Keep the 3D and 4D view in the same frame spec. */
import * as THREE from "three";
import {
  surfaceLightingAmbientLevel,
  surfaceLightingRuntime,
} from "../fractal/surface-lighting";
import { balloonBall, balloonBall4 } from "../fractal/balloon-de";
import type { ShapeTrap, Vec3 } from "../fractal/types";

import { lightDirection } from "./voxel-material";
import {
  SURFACE_FULL_AO_TAPS,
  SURFACE_FULL_MARCH_STEPS,
  SURFACE_FULL_SHADOW_STEPS,
  SURFACE_PREVIEW_AO_TAPS,
  SURFACE_PREVIEW_HIT_FLOOR,
  SURFACE_PREVIEW_MARCH_STEPS,
  SURFACE_PREVIEW_SHADOW_STEPS,
} from "./surface-material";
import { previewMaxDepth, type RenderTier } from "./render-tier";
import { ESCAPE_TIME_ITERATIONS } from "../fractal/escape-de";
import { BULB_ITERATIONS } from "../fractal/bulb-de";
import type { SurfaceDE } from "../fractal/surface-de";
import { realLightLensBlur, realLightLensOpen } from "../fractal/real-light";
import { condensationTraversalDepth } from "../fractal/condensation-de";
import {
  surfaceDescentCostWeight,
  surfaceOriginVisibleRadius,
} from "../fractal/surface-de";
import type { SurfaceDE4 } from "../fractal/surface-de-4d";
import {
  isResolvedLatticeTiling,
  type ResolvedTiling,
} from "../fractal/tiling";
import {
  surfaceMaterialsNeedAo,
  surfaceMaterialsNeedShadow,
  type SurfaceMaterialSlots,
} from "../fractal/surface-material-wire";
import type { SurfaceComputeFrameSpec } from "./surface-compute";
import {
  depthInOrdinaryLight,
  focusMovedTo,
  placeAtDepth,
  type FocusCamera,
  type FocusInView,
} from "./surface-focus";
import { fitSurfaceComputeRaster } from "./surface-compute";
import {
  SURFACE_CAMERA_FORWARD,
  SURFACE_FOCUS_AWAY,
  DRAW_SIZE,
} from "./surface-scene-job";
import type { SurfaceScene } from "./surface-scene";

/**
 * Enter the WebGPU compute presentation for the surface session being
 * started: the same session-entry resets as {@link setSurfaceSystem} —
 * cost-weighted governor entry rung, the DE's own full depth for the
 * preview clamp — without touching the GLSL material, whose fold variant
 * must never compile on this path (the ~25s Mesa link and the
 * kernel-confirmed i915 preemption hang at entry are the point of the
 * mode).
 *
 * `balloon` records whether this session's kernels carry
 * the inverted-union wrapper — pass exactly the create-target's flag —
 * and re-derives the ball from the DE (the WebGL install path's
 * {@link setSurfaceSystem} move, which never runs here), so every
 * frame spec can attach the live center/rho/R/far block the 320-byte
 * params struct expects.
 */
export function enterSurfaceComputeSession(
  this: SurfaceScene,
  de: SurfaceDE,
  balloon: boolean,
  groundPlane = false,
  tiling: ResolvedTiling | null = null,
): void {
  this.host.renderNeeded = true;
  this.surfaceComputeActive = true;
  this.surfaceCompute4 = false;
  // An IFS compute session's kernels never carry the trap channel.
  this.surfaceComputeShapeTrap = false;
  this.surfaceShapeTrapLive = false;
  this.surfaceComputeBalloon = balloon;
  // The floor flag records the create-target's choice exactly
  // like `balloon` above; the ball it drops under is re-derived from
  // the DE so every frame spec can attach the live floor block the
  // 336-byte params struct expects.
  this.surfaceComputeGroundPlane = groundPlane;
  this.placeSurfaceComputeSystem(de, tiling);
  this.resetSurfaceComputePreviews(surfaceDescentCostWeight(de));
  this.surfacePreviewPxCostMs = null;
  // A previous strip session's pooled fences must not linger into (or
  // past) a compute session — the strip machinery never arms here, so
  // nothing would ever adopt them.
  this.flushStripBacklog();
}

/**
 * {@link enterSurfaceComputeSession}'s FORWARD-ORBIT twin — escape-time
 * chains and the Mandelbulb alike: the same session-entry resets
 * {@link setEscapeSystem}/{@link setBulbSystem} make — the orbit's
 * iteration budget as the preview depth clamp, a plain governor reset
 * (both forward loops are phone-cheap; no descent cost weight exists) —
 * without touching the GLSL material.
 *
 * `maxDepth` is the only thing that differs between the two objects
 * here, which is why they share one method behind the two named
 * wrappers below rather than one copy each.
 * `ballRadius` is the marching ball the floor drops under — the escape
 * DE's origin bailout ball, the bulb DE's query-space bounding ball.
 */
export function enterSurfaceComputeForwardSession(
  this: SurfaceScene,
  maxDepth: number,
  groundPlane: boolean,
  ballRadius: number,
  shapeTrap: ShapeTrap | null,
): void {
  this.host.renderNeeded = true;
  this.surfaceComputeActive = true;
  this.surfaceCompute4 = false;
  // The trap is create-time kernel state exactly like the floor below:
  // record the SESSION's choice (the trap-grown params struct needs the
  // live block on every frame) and store the document block the frame
  // specs re-derive from.
  this.surfaceComputeShapeTrap = shapeTrap !== null;
  this.surfaceShapeTrapLive = shapeTrap !== null;
  this.surfaceShapeTrap = shapeTrap;
  // Forward-orbit sessions never balloon (the escape solid's measured
  // degeneracy, re-measured on the Mandelbulb — see setEscapeSystem's
  // and setBulbSystem's comments) — the placement nulls the ball
  // exactly like the WebGL install path, and the session flag goes with it.
  this.surfaceComputeBalloon = false;
  // The floor survives where the balloon degenerates — the
  // WebGL path's setEscapeSystem/setBulbSystem move.
  this.surfaceComputeGroundPlane = groundPlane;
  this.placeSurfaceComputeForward(maxDepth, ballRadius);
  this.resetSurfaceComputePreviews();
  this.surfacePreviewPxCostMs = null;
  this.flushStripBacklog();
}

/** The escape-time forward orbit's compute entry — see
 * {@link enterSurfaceComputeForwardSession}. */
export function enterSurfaceComputeEscapeSession(
  this: SurfaceScene,
  groundPlane = false,
  ballRadius = 1,
  shapeTrap: ShapeTrap | null = null,
): void {
  this.enterSurfaceComputeForwardSession(
    ESCAPE_TIME_ITERATIONS,
    groundPlane,
    ballRadius,
    shapeTrap,
  );
}

/** The Mandelbulb forward orbit's compute entry — see
 * {@link enterSurfaceComputeForwardSession}. */
export function enterSurfaceComputeBulbSession(
  this: SurfaceScene,
  groundPlane = false,
  ballRadius = 1,
  shapeTrap: ShapeTrap | null = null,
): void {
  this.enterSurfaceComputeForwardSession(
    BULB_ITERATIONS,
    groundPlane,
    ballRadius,
    shapeTrap,
  );
}

/**
 * {@link enterSurfaceComputeSession}'s 4D twin: the
 * same session-entry resets {@link setSurfaceSystem4} makes — the 4D
 * DE's own full depth for the preview clamp, a plain governor reset
 * (no 4D descent cost weight exists yet; the governor's EMA re-prices
 * within a few frames) — without touching either GLSL material. While
 * active, every frame spec carries the live rotor/slice view
 * ({@link setSurface4View} keeps feeding the scene state exactly as in
 * the fragment path — one funnel, both tracers).
 */
export function enterSurfaceCompute4Session(
  this: SurfaceScene,
  de: SurfaceDE4,
  balloon = false,
  groundPlane = false,
): void {
  this.host.renderNeeded = true;
  this.surfaceComputeActive = true;
  this.surfaceCompute4 = true;
  // A 4D IFS session never carries the trap channel (the 3D entry's
  // clear, one dimension up).
  this.surfaceComputeShapeTrap = false;
  this.surfaceShapeTrapLive = false;
  // Both wrappers are lifted to 4D. The flags record the create-target's
  // choice exactly as the 3D entry's do, so every frame spec can attach
  // the live block the grown params struct expects.
  this.surfaceComputeBalloon = balloon;
  this.surfaceComputeGroundPlane = groundPlane;
  this.placeSurfaceComputeSystem4(de);
  this.resetSurfaceComputePreviews();
  this.surfacePreviewPxCostMs = null;
  this.flushStripBacklog();
}

/**
 * {@link enterSurfaceCompute4Session}'s FORWARD-ORBIT sibling — the 4D
 * escape chain, which is compute-only (the fragment 4D tracer carries no
 * escape GLSL, the same verdict fold-shaped 4D sessions took one family
 * over). Structurally {@link enterSurfaceComputeForwardSession} with the 4D
 * preview clamp: the orbit's PASS budget, no balloon ever (a forward
 * solid's echo swallows the camera), and the floor dropping under the
 * bailout ball.
 */
export function enterSurfaceComputeEscape4Session(
  this: SurfaceScene,
  groundPlane = false,
  ballRadius = 1,
  shapeTrap: ShapeTrap | null = null,
): void {
  this.host.renderNeeded = true;
  this.surfaceComputeActive = true;
  this.surfaceCompute4 = true;
  // The 3D forward entries' trap record, one dimension up.
  this.surfaceComputeShapeTrap = shapeTrap !== null;
  this.surfaceShapeTrapLive = shapeTrap !== null;
  this.surfaceShapeTrap = shapeTrap;
  this.surfaceComputeBalloon = false;
  this.surfaceComputeGroundPlane = groundPlane;
  this.placeSurfaceComputeForward(ESCAPE_TIME_ITERATIONS, ballRadius);
  this.resetSurfaceComputePreviews();
  this.surfacePreviewPxCostMs = null;
  this.flushStripBacklog();
}

/**
 * A 3D IFS compute session's DE-derived state: ONE definition for the
 * entry ({@link enterSurfaceComputeSession}) and the in-place retarget
 * ({@link retargetSurfaceComputeSystem}). The balls the focus, the
 * balloon and the floor derive from, the lighting bound, the depth
 * budget. The fragment tracers are not this session's, so nothing is
 * packed into them.
 */
export function placeSurfaceComputeSystem(
  this: SurfaceScene,
  de: SurfaceDE,
  tiling: ResolvedTiling | null,
): void {
  const focusBall = balloonBall(de);
  this.surfaceFocusBall = focusBall;
  this.surfaceLightingBoundRadius = de.boundingRadius;
  this.surfaceBalloonBall =
    tiling && !isResolvedLatticeTiling(tiling)
      ? { center: [0, 0, 0], radius: surfaceOriginVisibleRadius(de) }
      : focusBall;
  this.surfaceGroundBall = focusBall;
  this.installSurfaceDepth(
    de.maxDepth,
    de.slowestSigma,
    condensationTraversalDepth(de, 0),
  );
}

/** {@link placeSurfaceComputeSystem}'s 4D twin: both balls are the 4D
 * ball projected into the sliced world space (`balloonBall4`), and a
 * floorless session's floor ball stays null. Reads the session's stored
 * floor flag, so the entry records it first. */
export function placeSurfaceComputeSystem4(
  this: SurfaceScene,
  de: SurfaceDE4,
): void {
  const focusBall = balloonBall4(de);
  this.surfaceFocusBall = focusBall;
  this.surfaceLightingBoundRadius = de.boundingRadius;
  this.surfaceBalloonBall = focusBall;
  this.surfaceGroundBall = this.surfaceComputeGroundPlane ? focusBall : null;
  this.installSurfaceDepth(
    de.maxDepth,
    de.slowestSigma,
    condensationTraversalDepth(de, 0),
  );
}

/** The forward orbits' compute placement, both dimensions: an origin
 * ball of the marching radius for the focus, the lighting bound and (when
 * the session has one) the floor; never a balloon ball; the orbit's
 * iteration budget as the depth. Reads the stored floor flag. */
export function placeSurfaceComputeForward(
  this: SurfaceScene,
  maxDepth: number,
  radius: number,
): void {
  this.surfaceLightingBoundRadius = radius;
  this.surfaceFocusBall = { center: [0, 0, 0], radius };
  this.surfaceBalloonBall = null;
  this.surfaceGroundBall = this.surfaceComputeGroundPlane
    ? { center: [0, 0, 0], radius }
    : null;
  this.installSurfaceDepth(maxDepth, null);
}

/**
 * Keep the scene in step with a compute session's in-place system swap
 * (`SurfaceComputeRenderer.setSystem`): the placement the matching
 * `enterSurfaceCompute*Session` derives from its DE, and none of the
 * entry's resets (the governor, the strip evidence, the backlog, the
 * session flags). That is the WebGL retarget family's split, for the
 * compute route. Returns why not, or null: off a compute session, or for
 * a system of the other dimension.
 */
export function retargetSurfaceComputeSystem(
  this: SurfaceScene,
  target:
    | { kind: "ifs"; de: SurfaceDE }
    | { kind: "ifs4"; de: SurfaceDE4 }
    | { kind: "escape" | "escape4" | "bulb"; de: { boundingRadius: number } }
    | {
        kind: "menger" | "menger4";
        de: { boundingRadius: number; maxDepth: number };
      },
  tiling: ResolvedTiling | null = null,
): string | null {
  if (!this.surfaceComputeActive) {
    return "the session is not on the compute renderer";
  }
  const fourD =
    target.kind === "ifs4" ||
    target.kind === "escape4" ||
    target.kind === "menger4";
  if (fourD !== this.surfaceCompute4) {
    return "the system changes dimension";
  }
  switch (target.kind) {
    case "ifs":
      this.placeSurfaceComputeSystem(target.de, tiling);
      break;
    case "ifs4":
      this.placeSurfaceComputeSystem4(target.de);
      break;
    case "bulb":
      this.placeSurfaceComputeForward(
        BULB_ITERATIONS,
        target.de.boundingRadius,
      );
      break;
    case "menger":
    case "menger4":
      this.placeSurfaceComputeForward(
        target.de.maxDepth,
        target.de.boundingRadius,
      );
      break;
    default:
      this.placeSurfaceComputeForward(
        ESCAPE_TIME_ITERATIONS,
        target.de.boundingRadius,
      );
  }
  this.host.renderNeeded = true;
  return null;
}

/**
 * A continuous-motion block leg's placement for this frame
 * (`surface-block-leg.ts`'s `surfaceLegPlacementBall`): the ONE ball the
 * focus, the balloon and the floor take. It replaces the swap's own
 * placement, which derives each ball from the frame's DE alone and so
 * jumps between frames. A ball the session does not carry (a forward
 * orbit's balloon, a floorless compute session's floor) stays absent. The
 * lighting bound stays the frame's own: it only scales the shadow ray's
 * offset. Both engines: the compute frame spec reads these balls at
 * assembly, and the fragment tracers re-pack them here.
 */
export function setSurfaceLegPlacement(
  this: SurfaceScene,
  ball: { center: Vec3; radius: number },
): void {
  this.surfaceFocusBall = ball;
  if (this.surfaceBalloonBall !== null) this.surfaceBalloonBall = ball;
  if (this.surfaceGroundBall !== null) this.surfaceGroundBall = ball;
  this.applySurfaceBalloon();
  this.applySurfaceGroundPlane();
  this.host.renderNeeded = true;
}

/** The session's installed material wire ({@link setSurfaceMaterials}):
 * what a continuous-motion block's frames must keep the gates of. */
export function surfaceSessionMaterials(
  this: SurfaceScene,
): SurfaceMaterialSlots | null {
  return this.surfaceMaterials;
}

/**
 * The SPHERE-INVERSION compute entry, both dimensions — a construction
 * fixed at create, marched by `core: "sphereInv"` / `"sphereInv4"`. Shaped
 * like the forward entries because its session facts are theirs: one
 * origin-centred ball (`tables.boundingRadius`, the FULL 4D radius in 4D,
 * so the floor does not slide as the slice scrubs), no balloon ever (the
 * session door refuses it), no trap channel (the gate refuses it), and a
 * plain governor reset. The preview depth clamp is the construction's own
 * inversion budget `D`, which is what the kernel packs regardless of the
 * run's depth; a 4D session's rotor/slice rides every frame spec exactly
 * as the other 4D kinds' do.
 */
export function enterSurfaceComputeSphereInversionSession(
  this: SurfaceScene,
  fourD: boolean,
  groundPlane: boolean,
  ballRadius: number,
  depth: number,
): void {
  this.host.renderNeeded = true;
  this.surfaceComputeActive = true;
  this.surfaceCompute4 = fourD;
  this.surfaceComputeShapeTrap = false;
  this.surfaceShapeTrapLive = false;
  this.surfaceLightingBoundRadius = ballRadius;
  this.surfaceFocusBall = { center: [0, 0, 0], radius: ballRadius };
  this.surfaceBalloonBall = null;
  this.surfaceComputeBalloon = false;
  this.surfaceGroundBall = groundPlane
    ? { center: [0, 0, 0], radius: ballRadius }
    : null;
  this.surfaceComputeGroundPlane = groundPlane;
  this.installSurfaceDepth(depth, null);
  this.resetSurfaceComputePreviews();
  this.surfacePreviewPxCostMs = null;
  this.flushStripBacklog();
}

/**
 * The MENGER compute entry, both dimensions — the twisted mod-Menger
 * carve, its construction packed into every frame's params and marched
 * by `core: "menger"` / `"menger4"`. The sphere-inversion entry's
 * sibling: one origin-centred
 * ball (the construction's own box ball — sqrt(3) in 3D, 2 in 4D, the
 * FULL 4D radius in 4D so the floor does not slide as the slice
 * scrubs), no balloon ever (the session door refuses it), no trap
 * channel (the gate refuses it), and a plain governor reset. The depth
 * clamp is the construction's own LEVEL BUDGET (`de.maxDepth`), which is
 * what the kernel packs regardless of the run's depth; a 4D session's
 * rotor/slice rides every frame spec exactly as the other 4D kinds' do.
 */
export function enterSurfaceComputeMengerSession(
  this: SurfaceScene,
  fourD: boolean,
  groundPlane: boolean,
  ballRadius: number,
  depth: number,
): void {
  this.host.renderNeeded = true;
  this.surfaceComputeActive = true;
  this.surfaceCompute4 = fourD;
  this.surfaceComputeShapeTrap = false;
  this.surfaceShapeTrapLive = false;
  this.surfaceLightingBoundRadius = ballRadius;
  this.surfaceFocusBall = { center: [0, 0, 0], radius: ballRadius };
  this.surfaceBalloonBall = null;
  this.surfaceComputeBalloon = false;
  this.surfaceGroundBall = groundPlane
    ? { center: [0, 0, 0], radius: ballRadius }
    : null;
  this.surfaceComputeGroundPlane = groundPlane;
  this.installSurfaceDepth(depth, null);
  this.resetSurfaceComputePreviews();
  this.surfacePreviewPxCostMs = null;
  this.flushStripBacklog();
}

/**
 * The SPHAIRAHEDRON compute entry, both dimensions — the Menger entry's
 * sibling one family over (core:"sphaira"/"sphaira4"): the construction
 * fixed at create, marched by the fold cores. One difference: the
 * framing ball has a CENTRE (the construction's own `bound`), so the
 * focus and floor balls anchor there — the carve's origin-centred box
 * does not — and the preview depth clamp is the FOLD CAP (a numerical
 * guard the kernels never read; the value only shapes the preview
 * tier's depth rung). No balloon ever (the session door refuses it), no
 * trap channel (the gate refuses it), and a plain governor reset. A 4D
 * session's rotor/slice rides every frame spec exactly as the other 4D
 * kinds' do, with the slab held at zero (the packer throws on any other
 * value).
 */
export function enterSurfaceComputeSphairahedronSession(
  this: SurfaceScene,
  fourD: boolean,
  groundPlane: boolean,
  ballCenter: readonly number[],
  ballRadius: number,
  depth: number,
): void {
  this.host.renderNeeded = true;
  this.surfaceComputeActive = true;
  this.surfaceCompute4 = fourD;
  this.surfaceComputeShapeTrap = false;
  this.surfaceShapeTrapLive = false;
  this.surfaceLightingBoundRadius = ballRadius;
  this.surfaceFocusBall = {
    center: [...ballCenter.slice(0, 3)] as Vec3,
    radius: ballRadius,
  };
  this.surfaceBalloonBall = null;
  this.surfaceComputeBalloon = false;
  this.surfaceGroundBall = groundPlane
    ? {
        center: [...ballCenter.slice(0, 3)] as Vec3,
        radius: ballRadius,
      }
    : null;
  this.surfaceComputeGroundPlane = groundPlane;
  this.installSurfaceDepth(depth, null);
  this.resetSurfaceComputePreviews();
  this.surfacePreviewPxCostMs = null;
  this.flushStripBacklog();
}

/**
 * Record what the session's device can allocate for ONE frame:
 * `SurfaceComputeRenderer.maxFrameRays`, set once the renderer exists —
 * the enters above all run while `create()` is still in flight. Frames
 * are sized against it from here on: the live pane fits under it, a
 * capture tiles under it.
 */
export function setSurfaceComputeRayCap(
  this: SurfaceScene,
  rays: number,
): void {
  this.surfaceComputeRayCap = rays;
  this.surfaceComputeFitNoted = false;
}

/** Leave the compute presentation (session exit or fallback re-enter):
 * drop the flag and free the frame texture — a settled full-resolution
 * frame holds megabytes of GPU memory nothing will re-present. */
export function exitSurfaceComputeSession(this: SurfaceScene): void {
  this.surfaceComputeActive = false;
  this.surfaceRealLightFailed = false;
  this.surfaceComputeShapeTrap = false;
  this.surfaceComputeGroundPlane = false;
  this.surfaceCompute4 = false;
  this.surfaceComputeBalloon = false;
  this.surfaceComputeRayCap = Number.POSITIVE_INFINITY;
  this.surfaceComputeFitNoted = false;
  this.surfaceComputeTexture?.dispose();
  this.surfaceComputeTexture = null;
  this.surfaceComputeLayerTexture?.dispose();
  this.surfaceComputeLayerTexture = null;
  this.surfaceComputeBackground = null;
  this.surfaceComputeMetadataInSourceAlpha = false;
  this.surfaceComputeBlurOwed = 1;
  this.surfaceComputeLight = null;
  this.surfaceComputeBytesOwed = false;
  this.releaseSurfaceLightTexture();
}

export function surfaceComputeSessionActive(this: SurfaceScene): boolean {
  return this.surfaceComputeActive;
}

/**
 * Assemble one compute frame's inputs from the live camera, the tier
 * knobs, and the SurfaceParams snapshot — the exact quantities
 * {@link setSurfaceFrameUniforms} writes as uniforms, handed across the
 * WebGPU seam as plain data. Preview frames raster at the governor's
 * rung of the drawing buffer and clamp depth via previewMaxDepth, the
 * adaptive rung's scale/depth coupling; acceptance eps ALWAYS derives
 * from the native buffer height (a tier coarsens sampling, never
 * acceptance).
 */
export function surfaceComputeFrameSpec(
  this: SurfaceScene,
  tier: RenderTier,
): SurfaceComputeFrameSpec {
  const size = this.host.renderer.getDrawingBufferSize(DRAW_SIZE);
  const scale =
    tier === "preview" ? this.surfaceComputePreviewGovernor.scale : 1;
  // A live frame IS the image — it cannot tile the way a
  // capture does — so an enormous drawing buffer traces at the largest
  // raster the device can allocate for and blits up (the preview tier's
  // own mechanism) rather than failing to allocate. A no-op on every
  // ordinary display; acceptance eps stays native-height either way.
  const w = Math.max(1, Math.round(size.x * scale));
  const h = Math.max(1, Math.round(size.y * scale));
  const fit = fitSurfaceComputeRaster(w, h, this.surfaceComputeRayCap);
  if (fit.width !== w && !this.surfaceComputeFitNoted) {
    this.surfaceComputeFitNoted = true;
    console.info(
      `Surface compute: tracing ${String(fit.width)}x${String(fit.height)} for a ` +
        `${String(w)}x${String(h)} raster — this device allocates at most ` +
        `${String(this.surfaceComputeRayCap)} rays per frame.`,
    );
  }
  return this.surfaceComputeFrameSpecAt(tier, fit.width, fit.height, size.y);
}

/** The plane that is sharp, square to the camera's view: through the place the
 * document names, or else through the centre of the active Surface. Both
 * renderer backends receive this same projected depth so the focal region
 * cannot drift when the camera or 4D view moves. */
export function surfaceFocusPlane(this: SurfaceScene): {
  forward: THREE.Vector3;
  depth: number;
  /** Cosine of the angle between the view and that place. */
  ahead: number;
} {
  const forward = this.host.camera.getWorldDirection(SURFACE_CAMERA_FORWARD);
  const place =
    this.surfaceComputeParams?.focus ?? this.surfaceFocusBall?.center;
  if (!place) return { forward, depth: 1, ahead: 1 };
  const away = SURFACE_FOCUS_AWAY.set(...place).sub(this.host.camera.position);
  const depth = away.dot(forward);
  return { forward, depth, ahead: depth / Math.max(away.length(), 1e-30) };
}

/** How far off the sharp place is from here, or null in no Surface session. */
export function surfaceFocusInView(this: SurfaceScene): FocusInView | null {
  const ball = this.surfaceFocusBall;
  if (!this.surfaceDisplayActive || !ball) return null;
  return {
    distance: this.surfaceFocusPlane().depth,
    radius: ball.radius,
  };
}

/** The place that is sharp once the focus is moved to `distance`. */
export function surfaceFocusMovedTo(
  this: SurfaceScene,
  distance: number,
): Vec3 {
  const { forward } = this.surfaceFocusPlane();
  const place = this.surfaceComputeParams?.focus ??
    this.surfaceFocusBall?.center ?? [0, 0, 0];
  return focusMovedTo(distance, place, {
    camPos: this.host.camera.position.toArray(),
    camForward: forward.toArray(),
  });
}

/**
 * The place that a point of a WebGL session's picture shows, or null for the
 * backdrop. The point is from -1 to 1 across and up. One pixel is traced for
 * it, more often where that is far from the focus (`surface-focus.ts`).
 */
export async function surfacePlaceAt(
  this: SurfaceScene,
  at: readonly [number, number],
): Promise<Vec3 | null> {
  // A picture in progress has its numbers where this pixel's go.
  if (this.surfacePreviewActive) this.abandonSurfacePreview();
  if (this.surfaceSettleActive) this.abandonSurfaceSettle();
  const states = this.activeSurfaceOpacityStates;
  this.installSurfaceOpacityState(
    states,
    states.findIndex(({ leads }) => leads),
  );
  const { y: height } = this.host.renderer.getDrawingBufferSize(DRAW_SIZE);
  this.setSurfaceFrameUniforms("full", height, height);
  const u = this.activeSurfaceMaterial.uniforms;
  const toWorld = u.uInvProjView.value as THREE.Matrix4;
  const plane = u.uFocusPlane.value as THREE.Vector4;
  const camera: FocusCamera = {
    invProjView: toWorld.toArray(),
    camPos: this.host.camera.position.toArray(),
    camForward: [plane.x, plane.y, plane.z],
  };
  // The only pixel of a picture looks through its middle.
  toWorld.multiply(new THREE.Matrix4().makeTranslation(at[0], at[1], 0));
  const target = new THREE.WebGLRenderTarget(1, 1, {
    count: 2,
    depthBuffer: false,
  });
  const layer = new Uint8Array(4);
  try {
    const depth = await depthInOrdinaryLight(
      plane.w,
      u.uVisibleRadius.value as number,
      (focus) => {
        plane.w = focus;
        this.host.renderer.setRenderTarget(target);
        this.surfaceQuad.render(this.host.renderer);
        this.host.renderer.setRenderTarget(null);
        this.host.renderer.readRenderTargetPixels(
          target,
          0,
          0,
          1,
          1,
          layer,
          0,
          1,
        );
        return layer;
      },
    );
    return depth === null ? null : placeAtDepth(camera, at, depth);
  } finally {
    target.dispose();
  }
}

export function surfaceComputeFrameSpecAt(
  this: SurfaceScene,
  tier: RenderTier,
  width: number,
  height: number,
  acceptHeight: number,
  /** The horizontal BAND of a taller image this raster covers, when it
   * is one capture tile of several: `bottom` rows above the
   * full image's bottom row, out of `fullHeight`. The projection stays
   * the WHOLE image's — no sub-frustum — and `bgOffset`/`bgExtent`
   * carry the band's place in that image, which is what every
   * full-image quantity in the kernels is derived from: the backdrop
   * shape (see `fractal/background-shape.ts` — this retired
   * `surfaceComputeBandStops`, which existed only because a LINEAR ramp
   * restricted to a sub-rectangle is still linear), the transport's
   * per-pixel seed, the march-start dither, AND the ray's own NDC. A
   * sub-frustum against the band's own raster is the same ray in exact
   * arithmetic and NOT in f32, and the difference lands on a march
   * start that a chaotic DE amplifies. The band also changes the trace
   * eps: a tile's pixels are the full image's pixels, so its cone
   * footprint is the full image's. */
  band?: { bottom: number; fullHeight: number },
): SurfaceComputeFrameSpec {
  const params = this.surfaceComputeParams;
  if (!params) {
    throw new Error("surface compute frame spec requested before params");
  }
  this.host.camera.updateMatrixWorld();
  const inv = new THREE.Matrix4()
    .multiplyMatrices(
      this.host.camera.projectionMatrix,
      this.host.camera.matrixWorldInverse,
    )
    .invert();
  const angularPerPixel = 2 * Math.tan((this.host.camera.fov * Math.PI) / 360);
  const preview = tier === "preview";
  const light = lightDirection(params.lightAzimuth, params.lightElevation);
  const focus = this.surfaceFocusPlane();
  const realLight = this.surfaceRealLightShown;
  // A band traces the full image's pixels through a sub-frustum, so its
  // per-pixel cone footprint is the full image's, not its own raster's.
  const traceHeight = band ? band.fullHeight : height;
  // This raster's place in the full image the shared shape is
  // evaluated over — (0, 0)/(width, height) for an ordinary frame,
  // (0, band.bottom)/(width, band.fullHeight) for one capture tile of
  // several (bands are always full-width — surfaceComputeTileRows).
  const bgOffset: [number, number] = [0, band ? band.bottom : 0];
  const bgExtent: [number, number] = [width, band ? band.fullHeight : height];
  const traceBackground = this.surfaceTraceBackground(bgExtent[0], bgExtent[1]);
  return {
    width,
    height,
    invProjView: new Float32Array(inv.elements),
    camPos: [
      this.host.camera.position.x,
      this.host.camera.position.y,
      this.host.camera.position.z,
    ],
    camForward: [focus.forward.x, focus.forward.y, focus.forward.z],
    focusDepth: focus.depth,
    acceptPixelEps: angularPerPixel / Math.max(acceptHeight, 1),
    tracePixelEps: angularPerPixel / Math.max(traceHeight, 1),
    // In real light only camera rays ask the exact shape, so a preview shows
    // all of it.
    maxDepth: Math.max(
      this.surfaceMinimumDepth,
      preview && realLight === 0
        ? previewMaxDepth(
            this.surfaceFullMaxDepth,
            this.surfacePreviewGovernor.scale,
          )
        : this.surfaceFullMaxDepth,
    ),
    marchSteps: preview
      ? SURFACE_PREVIEW_MARCH_STEPS
      : SURFACE_FULL_MARCH_STEPS,
    shadowSteps:
      this.surfaceComputeGroundPlane ||
      surfaceMaterialsNeedShadow(params.ambient, this.surfaceMaterials)
        ? preview
          ? SURFACE_PREVIEW_SHADOW_STEPS
          : SURFACE_FULL_SHADOW_STEPS
        : 0,
    aoTaps:
      this.surfaceComputeGroundPlane ||
      surfaceMaterialsNeedAo(
        params.lighting
          ? surfaceLightingAmbientLevel(params.lighting)
          : params.ambient,
        this.surfaceMaterials,
      )
        ? preview
          ? SURFACE_PREVIEW_AO_TAPS
          : SURFACE_FULL_AO_TAPS
        : 0,
    hitFloor:
      preview && realLight === 0
        ? SURFACE_PREVIEW_HIT_FLOOR
        : this.surfaceFullHitFloor(),
    lightDir: [light.x, light.y, light.z],
    ...(params.lighting
      ? {
          lighting: structuredClone(params.lighting),
          lightingRuntime: surfaceLightingRuntime({
            dimension: this.surfaceCompute4 ? 4 : 3,
            boundingRadius: this.surfaceLightingBoundRadius,
          }),
          ...(traceBackground.image
            ? { lightingBackground: traceBackground.image }
            : {}),
        }
      : {}),
    ...(realLight > 0
      ? {
          realLight,
          mist: params.realLight?.mist,
          lensBlur:
            realLightLensBlur({
              ...params,
              depthOfField: this.surfaceDepthOfField,
            }) * realLightLensOpen(focus.ahead),
          blurOwed: (1 - realLight) * this.surfaceOrdinaryBlur,
        }
      : {}),
    ambient: params.ambient,
    // The environment-light strength, mirroring uEnvLight.
    envLight: params.envLight,
    // The live fog density — re-read at every spec assembly
    // exactly like the lighting/backdrop fields around it, so a live
    // Fog slider drag tracks the compute path the same frame the GLSL
    // uniform does.
    // Real light has Mist instead.
    fogDensity: realLight === 1 ? 0 : this.host.fogDensity,
    // The live fog tint — re-read at every spec assembly
    // exactly like fogDensity above; strength 0 keeps the shade
    // kernel's fog toward the pixel's own backdrop alone.
    fogTint: [this.host.fogTint[0], this.host.fogTint[1], this.host.fogTint[2]],
    fogTintStrength: this.host.fogTintStrength,
    // The live balloon tint — re-read at every spec assembly
    // like the fog pair above, and unconditional like it: the kernel
    // reads balloonTint/balloonTintStrength only under the balloon
    // wrapper, where hi.shell gates the mix, so a non-balloon session is
    // unaffected at any value.
    balloonTint: [
      this.host.balloonTint[0],
      this.host.balloonTint[1],
      this.host.balloonTint[2],
    ],
    balloonTintStrength: this.host.balloonTintStrength,
    // The session's authored materials — create-time renderer state
    // (its shadeMaps buffer), disclosed on the spec purely so the
    // offline force-frame memo key changes when a timeline leg's
    // document authors different finish/pattern fields under a parked camera; see
    // the field's doc on SurfaceComputeFrameSpec. Absent for a classic
    // document, matching the packer's absent default.
    materials: this.surfaceMaterials ?? undefined,
    // The live backdrop stops — the same pair the GLSL tracers
    // carry as uBgTop/uBgBottom, read fresh at every spec assembly so the
    // compute frames track a background change/crossfade exactly like a
    // lighting change. ALWAYS the full-image stops — a
    // capture tile's own place in the image rides bgOffset/bgExtent
    // below instead of a remapped pair.
    bgTop: [...traceBackground.stops.top],
    bgBottom: [...traceBackground.stops.bottom],
    bgOffset,
    bgExtent,
    // The live backdrop SHAPE, mirroring the GLSL tracers'
    // uBgShape/uBgCenter/uBgScale push in setBackground. Radial's scale
    // is backgroundRadialScale of bgExtent — the FULL image bgOffset/
    // bgExtent already name above — and deliberately NOT of `width`/
    // `height`: a capture band's own raster is a slice of that full
    // image, and scaling by the slice's own dimensions would draw a
    // different ellipse per band instead of one consistent vignette
    // across the whole tiled export (the same reason
    // `surfaceComputeBandStops` had to go — see this method's own doc).
    bgShape: traceBackground.shape,
    colorSource: this.surfaceColorSourceIndex(params),
    colorSpeed: params.colorSpeed,
    lut: (this.surfaceLUTTexture?.image.data as Uint8Array | undefined) ?? null,
    lutVersion: this.surfaceLUTVersion,
    // Independent balloon bytes/revision: never overwrite or version-bump
    // the primary surface LUT. Explicit inherit carries null.
    balloonLut:
      this.host.balloonPaletteEnabled && this.host.balloonEchoPaletteTexture
        ? (this.host.balloonEchoPaletteTexture.image.data as Uint8Array)
        : null,
    balloonLutVersion: this.host.balloonPaletteLUTVersion,
    dither: true,
    // The 4D session's live pose: the same (rotor, w0, halfW) state
    // setSurface4View maintains — already CONVERTED to literal world w
    // (that happens at the setter), re-read at every spec assembly so the
    // compute frames track the tumble/slider exactly as the fragment
    // tracer's uniforms would.
    ...(this.surfaceCompute4
      ? {
          view4: {
            rotor: [...this.surface4Rot],
            w0: this.surface4W0,
            sliceHalfW: this.surface4HalfW,
          },
        }
      : {}),
    // The balloon session's live block: keyed on the
    // SESSION flag — the kernels were compiled with the wrapper and
    // their 320-byte params struct — with values re-derived from the
    // stored ball + rMult at every assembly, so the R slider is live
    // per frame exactly like the rotor/slice above.
    ...(() => {
      if (!this.surfaceComputeBalloon) return {};
      const balloon = this.surfaceBalloonSpec();
      return balloon ? { balloon } : {};
    })(),
    // The floor session's live block: keyed on the SESSION
    // flag — the kernels were compiled with the plane arm and their
    // 336-byte params struct — with values re-derived from the stored
    // ball at every assembly, the balloon block's discipline above.
    ...(() => {
      if (!this.surfaceComputeGroundPlane) return {};
      const groundPlane = this.surfaceGroundPlaneSpec();
      return groundPlane ? { groundPlane } : {};
    })(),
    // The shape-trap session's live block: keyed on the SESSION flag —
    // the kernels were compiled with the trap and their trap-grown
    // params struct — carrying the stored DOCUMENT block re-read at
    // every assembly, so pose/threshold/fade edits are live per frame
    // (the balloon's discipline; the shape inside it is create-time and
    // rides along for the force-frame memo key).
    ...(this.surfaceComputeShapeTrap && this.surfaceShapeTrap
      ? { shapeTrap: this.surfaceShapeTrap }
      : {}),
  };
}

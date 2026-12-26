/** Install and retarget both dimensions. The grid epoch belongs to its installed system. */
import * as THREE from "three";
import { balloonBall, balloonBall4, balloonMarch } from "../fractal/balloon-de";
import { clamp } from "../fractal/vec";
import type { ShapeTrap, Vec3, Vec4 } from "../fractal/types";
import type { SphereInversionTables } from "../fractal/sphere-inversion";
import { presentationFloorSpec } from "../fractal/presentation-floor";

import { rotatedW, wSupport } from "./rotor4";
import { lightDirection } from "./voxel-material";
import {
  configureSurfaceGridTexture,
  configureSurfaceLUTTexture,
  setSurfaceGrid as packSurfaceGrid,
  setSurfaceGridEnabled as packSurfaceGridEnabled,
  setBulbSystem as packBulbSystem,
  retargetBulbSystem as packBulbRetarget,
  retargetEscapeSystem as packEscapeRetarget,
  retargetMengerSystem as packMengerRetarget,
  retargetSurfaceSystem as packSurfaceRetarget,
  surfaceSystemVariant,
  setMengerSystem as packMengerSystem,
  setSphereInversionSystem as packSphereInversionSystem,
  setSphairahedronSystem as packSphairahedronSystem,
  setEscapeSystem as packEscapeSystem,
  setSurfaceShapeTrapUniforms as packSurfaceShapeTrapUniforms,
  setSurfaceBalloon as packSurfaceBalloon,
  setSurfaceMaterials as packSurfaceMaterials,
  setSurfaceLighting as packSurfaceLighting,
  setSurfaceGroundPlane as packSurfaceGroundPlane,
  installSurfaceTiling,
  materialSurfaceTiling,
  setSurfaceSystem as packSurfaceSystem,
} from "./surface-material";
import type { SurfaceGroundPlaneSpec } from "./surface-material";
import {
  setSurface4Lighting as packSurface4Lighting,
  setSurface4Balloon as packSurface4Balloon,
  setSurface4Materials as packSurface4Materials,
  setSurface4GroundPlane as packSurface4GroundPlane,
  retargetSurfaceSystem4 as packSurface4Retarget,
  surface4SystemVariant,
  setSurfaceSystem4 as packSurfaceSystem4,
  setSurfaceView4 as packSurfaceView4,
} from "./surface-material-4d";
import { SURFACE_MAX_MAPS } from "./surface-system-program";
import { SURFACE4_MAX_MAPS } from "./surface-system-program-4d";
import { surfaceMaterialsWithin } from "./surface-slots";
import type { EscapeDE } from "../fractal/escape-de";
import { ESCAPE_TIME_ITERATIONS } from "../fractal/escape-de";
import { resolveShapeTrap } from "../fractal/shape-trap";
import type { BulbDE } from "../fractal/bulb-de";
import type { MengerDE } from "../fractal/menger-de";
import type { SphairahedronDE } from "../fractal/sphairahedron-de";
import { BULB_ITERATIONS } from "../fractal/bulb-de";
import type { SurfaceDE } from "../fractal/surface-de";
import {
  boundSurfaceLight,
  resolveSurfaceExposure,
  surfaceExposuresEqual,
} from "../fractal/surface-exposure";
import type {
  SurfaceExposure,
  SurfaceLight,
} from "../fractal/surface-exposure";
import { surfaceExposureStops } from "../fractal/real-light";
import { condensationTraversalDepth } from "../fractal/condensation-de";
import {
  surfaceDescentCostWeight,
  surfaceOriginVisibleRadius,
} from "../fractal/surface-de";
import type { SurfaceDE4 } from "../fractal/surface-de-4d";
import { latticePresentationPolicyOf } from "../fractal/lattice-march";
import {
  isResolvedLatticeTiling,
  resolveTiling,
  type ResolvedTiling,
} from "../fractal/tiling";
import { type SurfaceMaterialSlots } from "../fractal/surface-material-wire";
import { balloonClearsGridBox } from "../fractal/surface-grid";
import type { SurfaceGrid } from "../fractal/surface-grid";
import { SURFACE_COLOR_SOURCES } from "./state";
import type { SurfaceParams } from "./state";
import { sessionLight } from "./surface-optics-backend";
import { SURFPERF, fitSurfaceTarget } from "./surface-scene-job";
import type { SurfaceScene } from "./surface-scene";

/**
 * Upload a freshly built surface distance estimator so the
 * next {@link renderSurface} call sphere-traces it. `colors[j]` is the
 * sRGB base color and `trapIndices[j]` the orbit-trap palette coordinate
 * for `de.maps[j]` — main.ts keys both by each slot's `baseIndex`, so
 * kaleidoscope copies inherit their base map's color exactly like the
 * explorer's "By Transform" mode.
 */
export function setSurfaceSystem(
  this: SurfaceScene,
  de: SurfaceDE,
  colors: Vec3[],
  trapIndices: number[],
  tiling: ResolvedTiling | null = null,
): void {
  this.host.renderNeeded = true;
  // packSurfaceSystem resets the material's grid uniforms; the texture
  // itself is ours to free. This install is what the session requests a grid
  // for, under the ticket issued here.
  this.dropSurfaceGridTexture();
  this.surfaceGridEpoch++;
  // A descent session never carries the shape-trap channel — the color
  // source's fallback resolution keys on this (the stored document block
  // survives for the next forward session).
  this.surfaceShapeTrapLive = false;
  // A preceding session can leave its Balloon compile gate on. Clear it
  // while replacing tiling, then apply the new ball and stored intent.
  if (tiling) packSurfaceBalloon(this.surfaceMaterial, null);
  packSurfaceSystem(this.surfaceMaterial, de, colors, trapIndices, tiling);
  // Active first: the balloon and floor applies dispatch on the active
  // tracer, which a 4D session may still hold.
  this.activeSurfaceMaterial = this.surfaceMaterial;
  this.surfaceQuad.material = this.surfaceMaterial;
  this.placeSurfaceSystem(de, tiling);
  // Cost-weighted ladder entry: a fold-frontier DE's per-pixel
  // cost is a known static multiple of an affine system's, and the FIRST
  // trace has no measurement for the panic path to act on — the entry
  // rung must absorb what is known up front (the same number marks the
  // fold class, in placeSurfaceSystem).
  this.surfacePreviewGovernor.reset(surfaceDescentCostWeight(de));
  this.surfacePreviewPxCostMs = null;
  this.surfaceFullPxCostMs = null;
  this.stripEvidence.reset();
  // A new DE is a new cost class: a predecessor system's pooled fences
  // must not seed this evidence chain (the fence pool declines
  // cross-system inheritance — the backlog still drains FIFO, unpriced,
  // as before the pool existed).
  this.flushStripBacklog();
}

/**
 * The 3D IFS system's DE-derived session state — ONE definition for the
 * install ({@link setSurfaceSystem}) and the in-place retarget
 * ({@link retargetSurfaceSystem}): the balls the focus, the balloon and
 * the floor derive from, the lighting bound, the depth budget and the
 * fold class strip pricing keys on. Needs the 3D tracer active: the
 * balloon and floor applies dispatch on it.
 */
export function placeSurfaceSystem(
  this: SurfaceScene,
  de: SurfaceDE,
  tiling: ResolvedTiling | null,
): void {
  // The balloon certifies against the DE's OWN ball, so a
  // new system re-derives it and re-applies the stored on/rMult — a
  // session entered with the balloon already on wraps the new system's
  // ball, not the previous one's.
  const focusBall = balloonBall(de);
  this.surfaceFocusBall = focusBall;
  this.surfaceLightingBoundRadius = de.boundingRadius;
  this.surfaceBalloonBall =
    tiling && !isResolvedLatticeTiling(tiling)
      ? { center: [0, 0, 0], radius: surfaceOriginVisibleRadius(de) }
      : focusBall;
  this.applySurfaceBalloon();
  // The ground plane drops under the same ball, re-derived
  // and re-asserted per install exactly like the balloon above — AFTER
  // it, so the eligibility gate reads the final balloon define.
  this.surfaceGroundBall = focusBall;
  this.applySurfaceGroundPlane();
  this.installSurfaceDepth(
    de.maxDepth,
    de.slowestSigma,
    condensationTraversalDepth(de, 0),
  );
  // What is known up front about a fold-frontier DE's cost marks it
  // fold-class for strip-probe sizing.
  this.surfaceDeFoldClass = surfaceDescentCostWeight(de) > 1;
}

/**
 * Retarget the installed 3D IFS system IN PLACE — a continuous-motion
 * block's next system, which must not pay a session entry. The material
 * packs exactly what {@link setSurfaceSystem} would and refuses whatever
 * would regenerate the program (surface-material.ts's
 * `retargetSurfaceSystem`, one predicate for both); the placement is the
 * install's own {@link placeSurfaceSystem}.
 *
 * What it does NOT reset is the point. The preview governor, the preview
 * cost estimate, the strip evidence chain and the fence backlog survive:
 * consecutive block systems are as close as consecutive drag poses, and
 * the invalidation raised here takes the app's motion path — the settle
 * abandoned and its fences pooled, the preview superseded under the
 * evidence chain's superseded rule — so mid-motion strips price at the
 * class floor plus the partial ratchet exactly as a drag's do. An
 * install's flush would instead drop the backlog every frame: the
 * mispriced probes stacking behind a grinding queue that the pool exists
 * to stop.
 *
 * The empty-space grid is dropped, and a build requested before the
 * retarget is refused ({@link surfaceGridTicket}). surface-motion-block.ts
 * requests one for the retargeted system when the block ends.
 *
 * Returns null when retargeted, else why not — the scene and the material
 * are then untouched.
 */
export function retargetSurfaceSystem(
  this: SurfaceScene,
  de: SurfaceDE,
  colors: Vec3[],
  trapIndices: number[],
  tiling: ResolvedTiling | null = null,
): string | null {
  const refused =
    this.surfaceRetargetRefusal(this.surfaceMaterial) ??
    packSurfaceRetarget(this.surfaceMaterial, de, colors, trapIndices, tiling);
  if (refused !== null) return refused;
  this.retargetedSurfaceSystem();
  this.placeSurfaceSystem(de, tiling);
  return null;
}

/** {@link retargetSurfaceSystem}'s 4D twin: the material packs exactly
 * what {@link setSurfaceSystem4} would or refuses, and the placement is
 * the install's own {@link placeSurfaceSystem4}. */
export function retargetSurfaceSystem4(
  this: SurfaceScene,
  de: SurfaceDE4,
  colors: Vec3[],
  trapIndices: number[],
  tiling: ResolvedTiling | null = null,
): string | null {
  const refused =
    this.surfaceRetargetRefusal(this.surfaceMaterial4) ??
    packSurface4Retarget(
      this.surfaceMaterial4,
      de,
      colors,
      trapIndices,
      tiling,
    );
  if (refused !== null) return refused;
  this.retargetedSurfaceSystem();
  this.placeSurfaceSystem4(de);
  return null;
}

/** {@link retargetSurfaceSystem}'s escape-time twin. The trap block is
 * stored as the install stores it: its spec cannot change here (that
 * re-bakes the program, so the material refuses), but its live pose can. */
export function retargetEscapeSystem(
  this: SurfaceScene,
  de: EscapeDE,
  color: Vec3,
  trap: ShapeTrap | null = null,
  tiling: ResolvedTiling | null = null,
): string | null {
  const refused =
    this.surfaceRetargetRefusal(this.surfaceMaterial) ??
    packEscapeRetarget(this.surfaceMaterial, de, color, trap, tiling);
  if (refused !== null) return refused;
  this.retargetedSurfaceSystem();
  this.surfaceShapeTrap = trap;
  this.surfaceShapeTrapLive = trap !== null;
  this.placeForwardSystem(de.boundingRadius, ESCAPE_TIME_ITERATIONS);
  return null;
}

/** {@link retargetEscapeSystem}'s Mandelbulb twin. */
export function retargetBulbSystem(
  this: SurfaceScene,
  de: BulbDE,
  color: Vec3,
  trap: ShapeTrap | null = null,
  tiling: ResolvedTiling | null = null,
): string | null {
  const refused =
    this.surfaceRetargetRefusal(this.surfaceMaterial) ??
    packBulbRetarget(this.surfaceMaterial, de, color, trap, tiling);
  if (refused !== null) return refused;
  this.retargetedSurfaceSystem();
  this.surfaceShapeTrap = trap;
  this.surfaceShapeTrapLive = trap !== null;
  this.placeForwardSystem(de.boundingRadius, BULB_ITERATIONS);
  return null;
}

/** {@link retargetEscapeSystem}'s Menger-carve twin, 3D only: the 4D
 * carve has no WebGL tracer. No trap is stored, because the carve refuses
 * one at its gate and its install cleared the channel. */
export function retargetMengerSystem(
  this: SurfaceScene,
  de: MengerDE,
  color: Vec3,
): string | null {
  const refused =
    this.surfaceRetargetRefusal(this.surfaceMaterial) ??
    packMengerRetarget(this.surfaceMaterial, de, color);
  if (refused !== null) return refused;
  this.retargetedSurfaceSystem();
  this.placeForwardSystem(de.boundingRadius, de.levels);
  return null;
}

/**
 * Why {@link retargetSurfaceSystem} (or its 4D twin, for a 4D `de`) would
 * refuse `de` now, or null when it would retarget: the same refusal and
 * the tracer's own variant predicate, touching nothing. A
 * continuous-motion block asks before a leg whose set path changes the
 * descent's program, so that leg plays classically rather than
 * re-entering the render at its first frame.
 */
export function surfaceRetargetMismatch(
  this: SurfaceScene,
  built: { kind: "ifs"; de: SurfaceDE } | { kind: "ifs4"; de: SurfaceDE4 },
): string | null {
  if (built.kind === "ifs") {
    return (
      this.surfaceRetargetRefusal(this.surfaceMaterial) ??
      surfaceSystemVariant(this.surfaceMaterial, built.de, null).rebuild
    );
  }
  return (
    this.surfaceRetargetRefusal(this.surfaceMaterial4) ??
    surface4SystemVariant(this.surfaceMaterial4, built.de, null).rebuild
  );
}

/** Why the scene cannot retarget `material`'s system in place, or null:
 * a compute session moves its system through its renderer's `setSystem`,
 * and only the tracer on screen holds the installed system. */
export function surfaceRetargetRefusal(
  this: SurfaceScene,
  material: THREE.ShaderMaterial,
): string | null {
  if (this.surfaceComputeActive) {
    return "a compute session retargets through its renderer";
  }
  if (this.activeSurfaceMaterial !== material) {
    return "the system is not installed on this tracer";
  }
  return null;
}

/** The bookkeeping every in-place retarget shares, once its material has
 * packed: dirty the frame, drop the grid and void its ticket, and forget
 * the completed full frame's cost (it priced a system that is gone). */
export function retargetedSurfaceSystem(this: SurfaceScene): void {
  this.host.renderNeeded = true;
  this.surfaceGridEpoch++;
  this.dropSurfaceGridTexture();
  this.surfaceFullPxCostMs = null;
}

/**
 * Install the surface session's per-slot authored materials — or clear
 * them with `null`, the classic+none document's value. ONE call serves every
 * session shape and both engines: the two fragment materials take their
 * uniform lanes and independent finish/pattern gates here (inert until a session
 * actually draws one of them — on the compute route the materials stay
 * out of the scene graph, so the define flip costs no compile), and the
 * stored list rides every compute frame spec for the offline
 * force-frame memo key. A session calls this once as it starts,
 * beside {@link setSurfaceBalloon}/{@link setSurfaceGroundPlane}, with
 * `surface-slots.ts`'s gate already applied — a classic-resolving
 * document passes `null` and both engines compile literally today's
 * programs. Forward-orbit sessions pass ONE slot, selected by the shared
 * first-positive-weight rule in `surface-slots.ts`.
 */
export function setSurfaceMaterials(
  this: SurfaceScene,
  materials: SurfaceMaterialSlots | null,
): void {
  this.host.renderNeeded = true;
  this.surfaceMaterials = materials;
  packSurfaceMaterials(
    this.surfaceMaterial,
    surfaceMaterialsWithin(materials, SURFACE_MAX_MAPS),
  );
  packSurface4Materials(
    this.surfaceMaterial4,
    surfaceMaterialsWithin(materials, SURFACE4_MAX_MAPS),
  );
}

/**
 * Escape-time sibling of {@link setSurfaceSystem}: upload the
 * fold CHAIN's forward affines + fold params (one slot per
 * link, the document's transform list being the formula sequence) and
 * flip the material onto the SURFACE_ESCAPE variant. Everything else
 * about the mode — tiers, strips, compile gate, capture — runs unchanged
 * on the same material; the iteration budget rides
 * {@link surfaceFullMaxDepth} as PASSES, so the preview depth clamp
 * trades boundary detail for speed exactly as the IFS descent trades
 * levels, at any chain length. No grid exists for this mode.
 */
export function setEscapeSystem(
  this: SurfaceScene,
  de: EscapeDE,
  color: Vec3,
  trap: ShapeTrap | null = null,
  tiling: ResolvedTiling | null = null,
): void {
  this.host.renderNeeded = true;
  this.dropSurfaceGridTexture();
  // The trap is session state on BOTH engines: store the block (the live
  // wire's source) and mark the channel live so the "shapeTrap" color
  // source stops resolving to its fallback.
  this.surfaceShapeTrap = trap;
  this.surfaceShapeTrapLive = trap !== null;
  if (tiling) packSurfaceBalloon(this.surfaceMaterial, null);
  packEscapeSystem(this.surfaceMaterial, de, color, trap, tiling);
  // Active first: the balloon and floor applies dispatch on the active
  // tracer, which a 4D session may still hold.
  this.activeSurfaceMaterial = this.surfaceMaterial;
  this.surfaceQuad.material = this.surfaceMaterial;
  // NO balloon ball for escape sessions (measured): the
  // escape set is a FILLED solid whose interior reaches the ball
  // center (never-escaping orbits return DE ~ 0 throughout), and the
  // sphere-inverted echo of a solid containing its own center is a
  // solid containing INFINITY — the camera sits inside the echo, the
  // union DE is legitimately ~0 everywhere, and every ray "hits" at
  // t ~ 0 with degenerate normals (observed: a black frame at every
  // R). The balloon narrative needs a thin set whose center sits in a
  // void — exactly the IFS attractors the spike certified. Nulling the
  // ball keeps applySurfaceBalloon packing the variant OFF however the
  // shared toggle is set, so escape sessions render plain. The floor
  // survives where the balloon degenerates: the escape solid is bounded
  // by its origin bailout ball, and a plane under a Mandelbox is the
  // mode's classic look.
  this.placeForwardSystem(de.boundingRadius, ESCAPE_TIME_ITERATIONS);
  // The escape loop is phone-cheap (~30 branchless folds per eval):
  // the plain anchor entry is right, and so is the legacy strip probe.
  this.surfacePreviewGovernor.reset();
  this.surfacePreviewPxCostMs = null;
  this.surfaceFullPxCostMs = null;
  this.stripEvidence.reset();
  this.flushStripBacklog();
}

/**
 * The sphere-inversion seed orbit's WebGL fallback (`?surfacegl`, no
 * adapter, device loss): {@link setBulbSystem}'s install with the
 * construction's tables and one colour per generation, flipping the
 * material onto the SURFACE_SPHERE_INVERSION arm. No grid (gridless by
 * decision, like the compute route), no balloon (refused for this
 * family), the origin ball as focus, lighting and floor ball — the
 * compute entry's choices — and the construction depth as the preview
 * clamp the arm itself does not read.
 */
export function setSphereInversionSystem(
  this: SurfaceScene,
  tables: SphereInversionTables,
  colors: readonly Vec3[],
): void {
  this.host.renderNeeded = true;
  this.dropSurfaceGridTexture();
  this.surfaceShapeTrap = null;
  this.surfaceShapeTrapLive = false;
  packSphereInversionSystem(this.surfaceMaterial, tables, colors);
  // Active first: the balloon and floor applies dispatch on the active
  // tracer, which a 4D session may still hold.
  this.activeSurfaceMaterial = this.surfaceMaterial;
  this.surfaceQuad.material = this.surfaceMaterial;
  const R = tables.boundingRadius;
  this.surfaceLightingBoundRadius = R;
  this.surfaceFocusBall = { center: [0, 0, 0], radius: R };
  this.surfaceBalloonBall = null;
  this.applySurfaceBalloon();
  this.surfaceGroundBall = { center: [0, 0, 0], radius: R };
  this.applySurfaceGroundPlane();
  this.installSurfaceDepth(tables.depth, null);
  this.surfacePreviewGovernor.reset();
  this.surfacePreviewPxCostMs = null;
  this.surfaceFullPxCostMs = null;
  this.surfaceDeFoldClass = false;
  this.stripEvidence.reset();
  this.flushStripBacklog();
}

/**
 * Mandelbulb sibling of {@link setEscapeSystem}: upload the
 * single triplex-power map's forward affine and flip the material onto
 * the SURFACE_BULB variant. Everything else about the mode — tiers,
 * strips, compile gate, capture — runs unchanged on the same material,
 * and the orbit's iteration budget rides {@link surfaceFullMaxDepth}
 * exactly like the escape arm's. No grid for this mode either (the
 * empty-space chain's validity argument is IFS-specific).
 *
 * ONE asymmetry against the escape twin, and it is the same one the
 * packers carry: the orbit's bailout ball and the QUERY-space marching
 * ball are different numbers here, so the balls below take
 * `de.boundingRadius` — the marching one.
 */
export function setBulbSystem(
  this: SurfaceScene,
  de: BulbDE,
  color: Vec3,
  trap: ShapeTrap | null = null,
  tiling: ResolvedTiling | null = null,
): void {
  this.host.renderNeeded = true;
  this.dropSurfaceGridTexture();
  // The escape twin's trap store, verbatim.
  this.surfaceShapeTrap = trap;
  this.surfaceShapeTrapLive = trap !== null;
  if (tiling) packSurfaceBalloon(this.surfaceMaterial, null);
  packBulbSystem(this.surfaceMaterial, de, color, trap, tiling);
  // Active first: the balloon and floor applies dispatch on the active
  // tracer, which a 4D session may still hold.
  this.activeSurfaceMaterial = this.surfaceMaterial;
  this.surfaceQuad.material = this.surfaceMaterial;
  // NO balloon ball, for the escape solid's reason re-measured on this
  // object: the Mandelbulb is a FILLED solid whose interior
  // reaches the ball centre — DE(0) = 0 and 100% of a 0.1R neighbourhood
  // of the centre is interior, against 0.1% for the Mandelbox at its own
  // (much larger) bailout ball — so the sphere-inverted echo contains
  // infinity, the camera sits inside it (measured union DE at the
  // session's own opening eye: exactly 0 at R = 0.35 and 0.9 raw-ball
  // radii), and every ray hits at t ~ 0 with degenerate normals: a flat,
  // featureless frame at every R, exactly what the escape solid showed
  // one object over. Nulling the ball keeps applySurfaceBalloon packing the
  // variant OFF however the shared toggle is set, so bulb sessions
  // render plain. The floor survives where the balloon degenerates,
  // exactly as it does for the escape solid — and a plane under a
  // Mandelbulb is the mode's classic look too.
  this.placeForwardSystem(de.boundingRadius, BULB_ITERATIONS);
  // Cheaper per eval than the fold mode that already ships (0.29 us
  // against 1.04, bulb-de.ts's measured verdict), so the plain anchor
  // entry and the legacy strip probe are right here too.
  this.surfacePreviewGovernor.reset();
  this.surfacePreviewPxCostMs = null;
  this.surfaceFullPxCostMs = null;
  this.stripEvidence.reset();
  this.flushStripBacklog();
}

/**
 * The forward-orbit families' DE-derived session state — escape chains
 * and the Mandelbulb alike, and the Menger carve, which is shaped like
 * them — ONE definition for their installs and in-place retargets: an
 * origin ball of the marching radius for the focus, the lighting bound
 * and the floor; NO balloon ball, ever (each install records its measured
 * reason); the orbit's iteration budget, or the carve's levels, as the
 * depth; and never fold-class (every loop is phone-cheap). Needs the 3D
 * tracer active, as {@link placeSurfaceSystem} does.
 */
export function placeForwardSystem(
  this: SurfaceScene,
  radius: number,
  iterations: number,
): void {
  this.surfaceLightingBoundRadius = radius;
  this.surfaceFocusBall = { center: [0, 0, 0], radius };
  this.surfaceBalloonBall = null;
  this.applySurfaceBalloon();
  this.surfaceGroundBall = { center: [0, 0, 0], radius };
  this.applySurfaceGroundPlane();
  this.installSurfaceDepth(iterations, null);
  this.surfaceDeFoldClass = false;
}

/**
 * The MENGER carve's WebGL entry — the WebGL fallback arm's installer
 * ({@link setBulbSystem}'s twin one family over). The carve is a FILLED
 * solid like the escape families, so no balloon ball here either (the
 * route refuses balloon outright); the floor composes, the depth clamp
 * is the level budget, and the strip evidence resets (a non-fold class —
 * the carve is bounded work, cheaper per eval than the fold mode).
 */
export function setMengerSystem(
  this: SurfaceScene,
  de: MengerDE,
  color: Vec3,
): void {
  this.host.renderNeeded = true;
  this.dropSurfaceGridTexture();
  // The trap is refused at the route; the installer forces the channel
  // off — this line keeps the stored block from resurrecting it.
  this.surfaceShapeTrap = null;
  this.surfaceShapeTrapLive = false;
  packMengerSystem(this.surfaceMaterial, de, color);
  // Active first: the balloon and floor applies dispatch on the active
  // tracer, which a 4D session may still hold.
  this.activeSurfaceMaterial = this.surfaceMaterial;
  this.surfaceQuad.material = this.surfaceMaterial;
  this.placeForwardSystem(de.boundingRadius, de.levels);
  // Bounded work per eval (a carve chain, no orbit) — the plain anchor
  // entry and the legacy strip probe are right here too.
  this.surfacePreviewGovernor.reset();
  this.surfacePreviewPxCostMs = null;
  this.surfaceFullPxCostMs = null;
  this.stripEvidence.reset();
  this.flushStripBacklog();
}

/**
 * The sphairahedron limit set's WebGL fallback (`?surfacegl`, no adapter,
 * device loss) — {@link setSphereInversionSystem}'s twin two families
 * over: the construction's tables and one colour per FOLD FACE, flipping
 * the material onto the SURFACE_SPHAIRA arm. No grid (gridless by
 * decision, like the compute route), no balloon (refused for this
 * family), the construction's OWN framing ball as focus (it has a
 * centre — the carve's origin box does not), lighting and floor ball —
 * the compute entry's choices — and the fold cap as the preview clamp
 * the kernels themselves never read.
 */
export function setSphairahedronSystem(
  this: SurfaceScene,
  de: SphairahedronDE,
  colors: readonly Vec3[],
): void {
  this.host.renderNeeded = true;
  this.dropSurfaceGridTexture();
  // The trap is refused at the route; the installer forces the channel
  // off — this line keeps the stored block from resurrecting it.
  this.surfaceShapeTrap = null;
  this.surfaceShapeTrapLive = false;
  packSphairahedronSystem(this.surfaceMaterial, de, colors);
  // Active first: the balloon and floor applies dispatch on the active
  // tracer, which a 4D session may still hold.
  this.activeSurfaceMaterial = this.surfaceMaterial;
  this.surfaceQuad.material = this.surfaceMaterial;
  const R = de.boundingRadius;
  this.surfaceLightingBoundRadius = R;
  this.surfaceFocusBall = {
    center: [...de.boundCenter.slice(0, 3)] as Vec3,
    radius: R,
  };
  this.surfaceBalloonBall = null;
  this.applySurfaceBalloon();
  this.surfaceGroundBall = {
    center: [...de.boundCenter.slice(0, 3)] as Vec3,
    radius: R,
  };
  this.applySurfaceGroundPlane();
  this.installSurfaceDepth(de.foldCap, null);
  // Bounded work per eval (the pass-restart scan, the baked cap) — the
  // plain anchor entry and the legacy strip probe are right here too.
  this.surfacePreviewGovernor.reset();
  this.surfacePreviewPxCostMs = null;
  this.surfaceFullPxCostMs = null;
  this.surfaceDeFoldClass = false;
  this.stripEvidence.reset();
  this.flushStripBacklog();
}

/**
 * Turn the surface balloon on or off at a normalized radius
 * `rMult` (multiples of the raw DE-ball radius — buildBalloon's rMult,
 * the same continuous parameter as the explorer echo's slider). Applies
 * immediately when a 3D surface system is installed; the stored pair
 * also re-applies whenever a NEW system lands (see
 * {@link setSurfaceSystem}/{@link setEscapeSystem}). Equality-guarded
 * with a dirty mark on change, the {@link setSurface4View} discipline.
 */
export function setSurfaceBalloon(
  this: SurfaceScene,
  on: boolean,
  rMult: number,
): void {
  if (this.surfaceBalloonOn === on && this.surfaceBalloonRMult === rMult) {
    return;
  }
  this.surfaceBalloonOn = on;
  this.surfaceBalloonRMult = rMult;
  this.host.renderNeeded = true;
  this.applySurfaceBalloon();
  // A balloon flip changes the floor's eligibility (the two never
  // compile together; packSurfaceBalloon force-drops the plane define
  // when the balloon lands) — re-assert the stored floor intent under
  // the new define state.
  this.applySurfaceGroundPlane();
}

/**
 * The radius slider's cheap path: recompute R and rewrite
 * uniforms only — packSurfaceBalloon guarantees a no-shader-touch when
 * the flag doesn't flip, so every drag tick may call this. Equality
 * guard keeps render-on-demand honest, like {@link setBalloonEchoRadius}.
 * The compute path needs nothing more than the field update
 * + renderNeeded: frame specs re-derive the balloon block from the
 * stored rMult at every assembly, exactly {@link setSurface4View}'s
 * live-pose discipline.
 */
export function setSurfaceBalloonRadius(
  this: SurfaceScene,
  rMult: number,
): void {
  if (this.surfaceBalloonRMult === rMult) return;
  this.surfaceBalloonRMult = rMult;
  if (!this.surfaceBalloonOn) return;
  this.host.renderNeeded = true;
  this.applySurfaceBalloon();
}

/**
 * Store the document's shape-trap block — the LIVE half of the trap's
 * wire ({@link setSurfaceBalloonRadius}'s cheap-path discipline): pose/
 * mode/threshold/fade edits rewrite uniforms (GLSL) or ride the next
 * frame spec (compute) with no shader touch, while SHAPE and mode-CLASS
 * changes re-enter the session (main.ts's effect owns that split). Every
 * call may be a drag tick, so equality-guard by content. Stored even
 * while no trap session is live, so the next session enter reads the
 * settled document.
 */
export function setSurfaceShapeTrap(
  this: SurfaceScene,
  trap: ShapeTrap | null,
): void {
  const next = trap ? JSON.stringify(trap) : null;
  const prev = this.surfaceShapeTrap
    ? JSON.stringify(this.surfaceShapeTrap)
    : null;
  if (next === prev) return;
  this.surfaceShapeTrap = trap;
  if (!this.surfaceShapeTrapLive) return;
  this.host.renderNeeded = true;
  // The GLSL fallback sessions read uniforms; the compute sessions
  // re-derive from the stored block at every frame-spec assembly, so the
  // field update above IS their push.
  if (!this.surfaceComputeActive && trap) {
    packSurfaceShapeTrapUniforms(this.surfaceMaterial, resolveShapeTrap(trap));
  }
}

/** Push the lattice arm's only live authored field. The GLSL path updates
 * its existing canonical material record and `uTilingH`; compute owns the
 * matching target update in `SurfaceComputeRenderer`, so here it only
 * marks the next frame dirty. Kind/clip edits still re-enter the session. */
export function setSurfaceLatticeScale(
  this: SurfaceScene,
  cellScale: number,
): void {
  if (this.surfaceComputeActive) {
    this.host.renderNeeded = true;
    return;
  }
  const fourD = this.activeSurfaceMaterial === this.surfaceMaterial4;
  const material = fourD ? this.surfaceMaterial4 : this.surfaceMaterial;
  const current = materialSurfaceTiling(material, fourD);
  if (!current || !isResolvedLatticeTiling(current)) return;
  const next = resolveTiling(
    {
      kind: "lattice",
      cellScale,
      ...(current.clip ? { clip: current.clip } : {}),
    },
    current.radius,
    latticePresentationPolicyOf(current.presentation),
  );
  if (!next || !isResolvedLatticeTiling(next)) {
    throw new Error("Surface WebGL: failed to resolve live lattice scale");
  }
  if (next.h === current.h) return;
  if (installSurfaceTiling(material, next, fourD, current.radius)) {
    throw new Error("Surface lattice scale unexpectedly changed shader source");
  }
  this.host.renderNeeded = true;
}

/** The live balloon parameter block derived from the stored ball + rMult
 * (`balloon-de.ts`'s `balloonMarch`), for both the GLSL uniforms and the
 * compute frame spec. Null without an installed ball. */
export function surfaceBalloonSpec(
  this: SurfaceScene,
): ReturnType<typeof balloonMarch> | null {
  const ball = this.surfaceBalloonBall;
  return ball && balloonMarch(ball, this.surfaceBalloonRMult);
}

/** Re-derive the balloon uniform spec from the stored on/rMult and the
 * installed system's ball (null clears) and pack it into the ACTIVE
 * fragment material, clearing the other (the 4D tracer has its
 * own arm, so the stored intent must not leave a stale one compiled
 * into the material underneath — `setSurfaceSystem4`'s original move,
 * now needed in both directions). */
export function applySurfaceBalloon(this: SurfaceScene): void {
  // Compute owns its Balloon compile gate and re-derives the live payload
  // from surfaceBalloonSpec at every frame. Dormant GLSL materials may
  // still carry a previous lattice session, so do not rebuild them using
  // this session's intent. A fallback installs its actual system first.
  if (this.surfaceComputeActive) return;
  const spec = this.surfaceBalloonOn ? this.surfaceBalloonSpec() : null;
  const on4 = this.activeSurfaceMaterial === this.surfaceMaterial4;
  packSurfaceBalloon(this.surfaceMaterial, on4 ? null : spec);
  packSurface4Balloon(this.surfaceMaterial4, on4 ? spec : null);
  // The balloon is the only live input to the grid's validity gate, so
  // every path that moves it — the toggle, a radius drag, a system
  // install re-asserting the stored pair — re-answers it here.
  this.applySurfaceGridEnable();
}

/**
 * Re-answer the balloon's grid-validity predicate for the INSTALLED grid
 * and write the march's enable flag — a uniform write, never a rebuild:
 * the cube and its floors are frozen with the session's DE, and only the
 * balloon radius moves.
 *
 * The grid's floors bound the FRACTAL alone, so they are a valid bound
 * on the balloon's UNION exactly while the inverted shell clears the
 * cube ({@link balloonClearsGridBox}, whose module doc carries the
 * derivation, the six-system measurement and the per-cell soundness
 * check). A compiled balloon that fails the predicate marches gridless —
 * the balloon's original state — and one that passes gets its floors
 * back.
 *
 * `spec === null` is the no-balloon case in both directions: either the
 * toggle is off, or the installed system has no ball to certify against
 * (a forward-orbit session), and {@link applySurfaceBalloon} packs the
 * wrapper OFF in both — a plain march, where the floors were always
 * valid.
 */
export function applySurfaceGridEnable(this: SurfaceScene): void {
  if (this.surfaceGridHalfExtent === null) return;
  const spec = this.surfaceBalloonOn ? this.surfaceBalloonSpec() : null;
  packSurfaceGridEnabled(
    this.surfaceMaterial,
    spec === null || balloonClearsGridBox(spec, this.surfaceGridHalfExtent),
  );
}

/**
 * Turn the ground plane on or off — the persisted Floor
 * toggle's scene entry, {@link setSurfaceBalloon}'s discipline: store
 * the intent, then re-assert it against whatever system is installed.
 * The WebGL material only compiles the plane arm where it is eligible
 * (see {@link applySurfaceGroundPlane}); the compute path carries the
 * floor through its own session flag instead
 * ({@link enterSurfaceComputeSession}).
 */
export function setSurfaceGroundPlane(this: SurfaceScene, on: boolean): void {
  if (this.surfaceGroundPlaneOn === on) return;
  this.surfaceGroundPlaneOn = on;
  this.host.renderNeeded = true;
  this.applySurfaceGroundPlane();
}

/** The live ground-plane parameter block derived from the stored
 * session ball — ONE definition (the {@link surfaceBalloonSpec}
 * discipline) for both the GLSL uniforms and the compute frame spec:
 * floor height, fade band and albedo all in world units, the
 * GROUND_PLANE_* constants applied to the ball. Null without an
 * installed 3D ball. */
export function surfaceGroundPlaneSpec(
  this: SurfaceScene,
): SurfaceGroundPlaneSpec | null {
  const ball = this.surfaceGroundBall;
  if (!ball) return null;
  const room = this.surfaceComputeParams;
  return presentationFloorSpec(ball, {
    pattern: room?.floorPattern ?? "solid",
    tileScale: room?.floorTileScale ?? 0.64,
    emission: room?.floorEmission ?? 0,
    pentagrid: room?.floorPentagrid,
    ...(this.surfaceFloorPaletteAlbedo !== null
      ? { albedo: this.surfaceFloorPaletteAlbedo }
      : {}),
  });
}

/** The WebGL arm's floor: the stored intent where it is eligible — a
 * ball exists and the active material is not the balloon variant. */
export function surfaceWebglFloorSpec(
  this: SurfaceScene,
): SurfaceGroundPlaneSpec | null {
  const on4 = this.activeSurfaceMaterial === this.surfaceMaterial4;
  const material = on4 ? this.surfaceMaterial4 : this.surfaceMaterial;
  const balloonDefine = on4
    ? material.defines.SURFACE4_BALLOON
    : material.defines.SURFACE_BALLOON;
  const eligible = this.surfaceGroundPlaneOn && balloonDefine !== 1;
  return eligible ? this.surfaceGroundPlaneSpec() : null;
}

/** Re-assert the stored floor intent against the installed
 * system: packs the plane arm into the 3D material exactly where it is
 * eligible — a ball exists and the balloon variant is not compiled
 * (no horizon inside the shell; every other variant carries the plane
 * arm, its programs stripped far under the Mesa cliff by
 * surfaceFragmentFor). Reading the define makes the gate
 * ordering-proof against the install sequence. */
export function applySurfaceGroundPlane(this: SurfaceScene): void {
  const on4 = this.activeSurfaceMaterial === this.surfaceMaterial4;
  const spec = this.surfaceWebglFloorSpec();
  // Clear the inactive material's arm for the reason applySurfaceBalloon
  // does: a stale floor must not survive a 3D <-> 4D swap.
  packSurfaceGroundPlane(this.surfaceMaterial, on4 ? null : spec);
  packSurface4GroundPlane(this.surfaceMaterial4, on4 ? spec : null);
}

/**
 * Upload a finished empty-space-skipping grid for the
 * CURRENT 3D surface system — the async worker build asked for
 * alongside {@link setSurfaceSystem}. Marks the frame dirty so the tier
 * loop re-previews and re-settles with the faster march; an in-flight
 * settle job keeps tracing gridless strips until that invalidation lands
 * (the uniforms flip here, but the caller's invalidate supersedes the job
 * the same frame, so no mixed-grid seam survives to the screen).
 *
 * Returns whether the grid was installed: one whose `ticket` an install
 * or in-place retarget has since replaced is refused, since it was built
 * for a system that is no longer installed.
 */
export function setSurfaceGrid(
  this: SurfaceScene,
  grid: SurfaceGrid,
  ticket: number,
): boolean {
  if (ticket !== this.surfaceGridEpoch) return false;
  if (SURFPERF) {
    console.log(
      `[surfperf] grid arrived res=${String(grid.resolution)}` +
        ` halfExtent=${grid.halfExtent.toFixed(3)}`,
    );
  }
  this.dropSurfaceGridTexture();
  const texture = new THREE.Data3DTexture(
    grid.values,
    grid.resolution,
    grid.resolution,
    grid.resolution,
  );
  configureSurfaceGridTexture(texture);
  this.surfaceGridTexture = texture;
  this.surfaceGridHalfExtent = grid.halfExtent;
  this.surfaceGridResolution = grid.resolution;
  packSurfaceGrid(this.surfaceMaterial, texture, grid.halfExtent);
  // packSurfaceGrid enables the reads; the balloon gate may take them
  // straight back off — a grid that arrives mid-inflation is
  // installed and inert until the radius clears the box.
  this.applySurfaceGridEnable();
  this.host.renderNeeded = true;
  return true;
}

/** The ticket a grid requested NOW must carry to land: it names the
 * installed 3D system, as last installed or retargeted. */
export function surfaceGridTicket(this: SurfaceScene): number {
  return this.surfaceGridEpoch;
}

/** Dispose and forget the grid texture, and unhook the 3D material's grid
 * uniforms — every system change lands here before new state goes up. */
export function dropSurfaceGridTexture(this: SurfaceScene): void {
  packSurfaceGrid(this.surfaceMaterial, null);
  this.surfaceGridTexture?.dispose();
  this.surfaceGridTexture = null;
  // No grid installed, so nothing for the balloon gate to re-enable —
  // packSurfaceGrid already dropped the flag.
  this.surfaceGridHalfExtent = null;
  this.surfaceGridResolution = null;
}

/**
 * The installed empty-space grid's identity for the `?surfacestate`
 * diagnostics probe, or null while none is installed. `enabled` is the
 * march's LIVE answer — a balloon session whose shell does not clear the
 * cube (or a balloon grid refused at entry) marches gridless over an
 * installed grid, so `resolution` alone would lie about which regime the
 * settled frame actually traced.
 */
export function surfaceGridInfo(this: SurfaceScene): {
  resolution: number;
  halfExtent: number;
  enabled: boolean;
} | null {
  if (
    !this.surfaceGridTexture ||
    this.surfaceGridResolution === null ||
    this.surfaceGridHalfExtent === null
  )
    return null;
  return {
    resolution: this.surfaceGridResolution,
    halfExtent: this.surfaceGridHalfExtent,
    enabled: (this.surfaceMaterial.uniforms.uGridEnabled.value as number) > 0.5,
  };
}

/**
 * 4D twin of {@link setSurfaceSystem}: upload the 4D DE and
 * point the shared quad at the 4D tracer. The rotor/slice VIEW state
 * arrives separately ({@link setSurface4View}) — the DE is
 * pose-independent, exactly as the 3D DE is camera-independent.
 */
export function setSurfaceSystem4(
  this: SurfaceScene,
  de: SurfaceDE4,
  colors: Vec3[],
  trapIndices: number[],
  tiling: ResolvedTiling | null = null,
): void {
  this.host.renderNeeded = true;
  // A stale 3D grid must not outlive its system just because the next
  // session is 4D (no grid there — the live rotor/slice would invalidate
  // one every frame).
  this.dropSurfaceGridTexture();
  // The 4D fragment tracer carries no trap arm (escape4 is
  // compute-only), so the channel is never live here.
  this.surfaceShapeTrapLive = false;
  // The 3D install's session-replacement clear, one dimension up.
  if (tiling) packSurface4Balloon(this.surfaceMaterial4, null);
  packSurfaceSystem4(this.surfaceMaterial4, de, colors, trapIndices, tiling);
  // The apply methods inside the placement dispatch on the active
  // material, which is why it is set first.
  this.activeSurfaceMaterial = this.surfaceMaterial4;
  this.surfaceQuad.material = this.surfaceMaterial4;
  this.placeSurfaceSystem4(de);
  this.surfacePreviewGovernor.reset();
  this.surfacePreviewPxCostMs = null;
  this.surfaceFullPxCostMs = null;
  this.stripEvidence.reset();
  this.flushStripBacklog();
}

/**
 * The 4D IFS system's DE-derived session state — {@link
 * placeSurfaceSystem} one dimension up, ONE definition for the install
 * and {@link retargetSurfaceSystem4}. The floor and the balloon install
 * exactly as they do for a 3D system — both live in the SLICED 3D world
 * space, so their balls are the 4D ball projected (`balloonBall4`: the
 * origin, and the FULL 4D visible radius, so neither slides as the slice
 * slider scrubs). Needs the 4D tracer active: the apply methods dispatch
 * on it.
 */
export function placeSurfaceSystem4(this: SurfaceScene, de: SurfaceDE4): void {
  const focusBall = balloonBall4(de);
  this.surfaceFocusBall = focusBall;
  this.surfaceLightingBoundRadius = de.boundingRadius;
  this.surfaceBalloonBall = focusBall;
  this.surfaceGroundBall = focusBall;
  this.applySurfaceBalloon();
  this.applySurfaceGroundPlane();
  this.installSurfaceDepth(
    de.maxDepth,
    de.slowestSigma,
    condensationTraversalDepth(de, 0),
  );
  // 4D surface DEs have no fold vocabulary (affine-class throughout).
  this.surfaceDeFoldClass = false;
}

/**
 * Per-frame rotor + w-slice for the 4D surface tracer — the live-pose
 * analogue of {@link setRot4}, with the same "same matrix, don't dirty
 * the frame" guard: main.ts pushes every 4D-surface frame,
 * paused tumble included, and equality keeps render-on-demand honest.
 * `m` is the row-major world rotor from `fourDView.matrix()`; the packer
 * transposes it into the tracer's inverse-rotor uniform.
 *
 * `sliceCenter` arrives in the SIGNED NORMALIZED rotated-w units the slice
 * slider spans — the same [-1, 1] the cloud shader compares against
 * `q.w * uInvWAmp4` and the flame/solid slice windows share — while the
 * tracer's `uW0` is a LITERAL world w (it marches `vec4(p, uW0)` and gates
 * the visible ball against the attractor's own 4D radius). Those two
 * readings would otherwise put one slider position on two different
 * hyperplanes, so the conversion happens HERE, through
 * {@link updateWAmp4}'s own `wSupport` — one expression defines the
 * convention and there is nothing left to drift.
 *
 * `sliceAnchor` is the 4D point that slider's zero passes through
 * (`four-d-view.ts`'s `FourDView.sliceAnchor`). The other renderers
 * measure signed w from the cloud's box midpoint (`uBoxCenter4`); the
 * tracer works about the 4D origin, so the anchor's rotated w is added
 * here. It turns with the rotor, as the midpoint does.
 *
 * `sliceThickness` is the slab's HALF-thickness and rides the
 * identical normalized→world conversion — one `wSupport` call feeds both —
 * so the slab's two edges land on real hyperplanes the position slider
 * could itself have selected, rather than on a plane pair whose spacing
 * drifts with the rotation. A thickness change dirties the frame exactly
 * like a centre change does (it is in the same equality guard below).
 *
 * Before the first 4D cloud upload the half-extents are still zero, so the
 * amplitude is 0 and the tracer marches `w = 0` — the centered slice a
 * fresh visit means anyway, with a zero-thickness slab, which is the
 * cross-section every 4D surface render was before the slab — and the
 * cloud's arrival re-packs by itself, since the guard below compares the
 * CONVERTED w0/half-thickness (a half-extent change that moves the plane
 * is a change).
 */
export function setSurface4View(
  this: SurfaceScene,
  m: number[],
  sliceCenter: number,
  sliceThickness: number,
  sliceAnchor: Vec4,
): void {
  const support = wSupport(m, this.host.fourDHalfExtents);
  const w0 = rotatedW(m, sliceAnchor) + sliceCenter * support;
  const halfW = sliceThickness * support;
  const prev = this.surface4Rot;
  let changed = this.surface4W0 !== w0 || this.surface4HalfW !== halfW;
  for (let i = 0; i < 16 && !changed; i++) {
    if (prev[i] !== m[i]) changed = true;
  }
  if (!changed) return;
  for (let i = 0; i < 16; i++) prev[i] = m[i];
  this.surface4W0 = w0;
  this.surface4HalfW = halfW;
  this.host.renderNeeded = true;
  packSurfaceView4(this.surfaceMaterial4, m, w0, halfW);
}

/** The world rotated-w plane the 4D tracer draws, as last pushed. */
export function surfaceSliceW(this: SurfaceScene): number {
  return this.surface4W0;
}

/**
 * Push the surface render's lighting + color-source settings to the
 * tracer. Pure GPU uniforms — live-reactive at full frame rate, nothing
 * to restart (the tracer has no accumulation at all). The colorSource
 * string maps to the shader's integer dispatch via its position in
 * `SURFACE_COLOR_SOURCES` — the single source of truth both sides key on.
 */
export function setSurfaceParams(
  this: SurfaceScene,
  authored: SurfaceParams,
): void {
  // Materials are installed first, so they say whether this is glass.
  const params = sessionLight(authored, this.surfaceMaterials?.optics === true);
  this.host.renderNeeded = true;
  // The compute path reads the same document at frame-spec assembly —
  // snapshot it beside the uniform writes.
  this.surfaceComputeParams = params;
  this.setSurfaceRealLightShare(1);
  packSurfaceLighting(this.surfaceMaterial, params.lighting);
  packSurface4Lighting(this.surfaceMaterial4, params.lighting);
  if (
    params.lighting &&
    !this.surfaceComputeActive &&
    !this.host.renderer.extensions.has("EXT_color_buffer_float")
  ) {
    throw new Error(
      "Cinematic Surface lighting needs floating-point render targets on this WebGL device.",
    );
  }
  const lit = params.lighting !== undefined;
  fitSurfaceTarget(this.surfacePreviewTarget, lit);
  fitSurfaceTarget(this.surfaceSettleTarget, lit);
  // Both tracers share the one SurfaceParams document — push to both so
  // whichever the next session activates is already current.
  for (const material of [this.surfaceMaterial, this.surfaceMaterial4]) {
    const u = material.uniforms;
    u.uAmbient.value = params.ambient;
    u.uEnvLight.value = params.envLight;
    (u.uLightDir.value as THREE.Vector3).copy(
      lightDirection(params.lightAzimuth, params.lightElevation),
    );
    u.uColorSource.value = this.surfaceColorSourceIndex(params);
    u.uColorSpeed.value = params.colorSpeed;
  }
  // Pattern/scale/emission are part of the already-installed floor's
  // uniform payload. Re-pack live; this never changes the shader variant.
  this.applySurfaceGroundPlane();
  // Kept out of the tracer uniforms: metadata is always written, and the
  // saved switch controls only the retained-frame presentation pass.
  this.setSurfaceDepthOfField(params.depthOfField);
  this.setSurfaceExposure(
    resolveSurfaceExposure(surfaceExposureStops(params, this.surfaceRealLight)),
  );
}

/** Whether this session draws its pictures with real light. */
export function surfaceRealLight(this: SurfaceScene): boolean {
  return (
    this.surfaceComputeActive &&
    this.surfaceComputeParams?.realLight !== undefined &&
    !this.surfaceRealLightFailed &&
    this.surfaceMaterials?.optics !== true
  );
}

/** How much of the picture is in real light where the document asks for it,
 * 0 to 1: less than all of it on a Timeline leg to or from a scene that does
 * not. `ordinaryBlur` is 0 where that scene has no Depth of Field: then the
 * rest of the picture, in ordinary light, is sharp whatever the lens does.
 * Setting the document's own parameters makes it whole again. */
export function setSurfaceRealLightShare(
  this: SurfaceScene,
  share: number,
  ordinaryBlur = 1,
): void {
  this.surfaceRealLightShare = share;
  this.surfaceOrdinaryBlur = ordinaryBlur;
}

/** How much of the session's picture is in real light, 0 to 1. */
export function surfaceRealLightShown(this: SurfaceScene): number {
  return this.surfaceRealLight ? this.surfaceRealLightShare : 0;
}

/** Real light could not run on this session's device: from here on it draws
 * ordinary light. */
export function failSurfaceRealLight(this: SurfaceScene): void {
  this.surfaceRealLightFailed = true;
  this.setSurfaceExposure(
    resolveSurfaceExposure(
      surfaceExposureStops(this.surfaceComputeParams ?? {}, false),
    ),
  );
  this.host.renderNeeded = true;
}

/** Toggle Surface's depth-aware presentation without invalidating the
 * expensive trace. The next presentation of an in-flight frame reads the
 * field directly; an already retained frame is re-blitted immediately by
 * the normal composite latch consumed from the animation loop. In real light
 * the blur is a lens's, and part of the picture: that one is traced again. */
export function setSurfaceDepthOfField(this: SurfaceScene, on: boolean): void {
  if (this.surfaceDepthOfField === on) return;
  this.surfaceDepthOfField = on;
  if (this.surfaceDisplayActive && this.surfaceRealLightShown > 0)
    this.host.renderNeeded = true;
  const presentation = this.surfacePresentation;
  if (
    this.surfaceDisplayActive &&
    presentation !== null &&
    (presentation.layer !== null || presentation.metadataInSourceAlpha)
  ) {
    this.surfaceCompositePending = true;
  }
}

/** Set the camera exposure a lit picture is shown under, or null for the
 * classic clip. The picture on screen is developed again from its light, so
 * a slider drag never traces. A picture whose light is gone, which is one
 * left by a WebGL Save PNG, has to be traced again. */
export function setSurfaceExposure(
  this: SurfaceScene,
  exposure: SurfaceExposure | null,
): void {
  if (surfaceExposuresEqual(this.surfaceExposure, exposure)) return;
  this.surfaceExposure = exposure;
  if (!this.surfaceDisplayActive) return;
  const shown = this.surfacePresentation;
  if (shown !== null && this.surfaceLightOf(shown.color) !== null) {
    this.surfaceCompositePending = true;
  } else {
    this.host.renderNeeded = true;
  }
}

/** Whether a lit picture is currently shown under a camera exposure, so a
 * trace may leave out its classic bytes. */
export function surfaceExposed(this: SurfaceScene): boolean {
  return this.surfaceExposure !== null;
}

/** The light behind a picture: the array a finished one was averaged into,
 * the texture itself for a lit WebGL trace (gamma-encoded, unclipped), or
 * null where there is none. */
export function surfaceLightOf(
  this: SurfaceScene,
  picture: THREE.Texture,
): SurfaceLight | THREE.Texture | null {
  if (picture === this.surfaceComputeTexture) return this.surfaceComputeLight;
  if (picture === this.surfaceSampleTexture) return this.surfaceSampleLight;
  return picture.type === THREE.FloatType ? picture : null;
}

/** The GPU copy of `light`, uploaded only when its content changed. */
export function uploadSurfaceLight(
  this: SurfaceScene,
  light: SurfaceLight,
  width: number,
  height: number,
): THREE.DataTexture {
  const type =
    light instanceof Float32Array ? THREE.FloatType : THREE.HalfFloatType;
  let tex = this.surfaceLightTexture;
  if (
    !tex ||
    tex.type !== type ||
    tex.image.width !== width ||
    tex.image.height !== height
  ) {
    tex?.dispose();
    tex = new THREE.DataTexture(light, width, height, THREE.RGBAFormat, type);
    // Half floats filter linearly on every WebGL2 device, where 32-bit ones
    // need an extension; previews stretch over the canvas like the bytes.
    tex.internalFormat = "RGBA16F";
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    this.surfaceLightTexture = tex;
    this.surfaceLightStale = true;
  }
  if (this.surfaceLightStale || tex.image.data !== light) {
    if (light instanceof Float32Array) boundSurfaceLight(light);
    tex.image.data = light;
    tex.needsUpdate = true;
    this.surfaceLightStale = false;
  }
  return tex;
}

export function releaseSurfaceLightTexture(this: SurfaceScene): void {
  this.surfaceLightTexture?.dispose();
  this.surfaceLightTexture = null;
}

export function setSurfaceSettleSamples(
  this: SurfaceScene,
  samples: number,
): void {
  this.surfaceSettleSamples = Math.max(1, Math.min(64, Math.round(samples)));
}

/**
 * The color-source integer BOTH engines dispatch on — the ONE resolution
 * site of the `"shapeTrap"` source's pinned fallback: selected without a
 * live trap session (the document has no block, or the session is not an
 * escape-family one — the only kind whose shaders carry the channel), it
 * READS AS `"transform"`, the default source, rather than aliasing onto
 * whatever the dispatch's final else happens to hold. `SURFACE_COLOR_SOURCES`
 * stays the single source of truth for the index mapping.
 */
export function surfaceColorSourceIndex(
  this: SurfaceScene,
  params: SurfaceParams,
): number {
  const source =
    params.colorSource === "shapeTrap" && !this.surfaceShapeTrapLive
      ? "transform"
      : params.colorSource;
  return SURFACE_COLOR_SOURCES.indexOf(source);
}

/**
 * Upload a 256x3 color ramp (0..1 floats from `surfaceColorLUT` — built
 * by color.ts/palette.ts's ONE ramp definitions) for the surface tracer's
 * palette/height/radius color sources. Quantized to RGBA8 here: byte
 * textures filter linearly everywhere, and the ramp was authored in
 * 8-bit-per-stop terms to begin with. The texture is allocated once and
 * mutated in place — its 256x1 dimensions never change.
 */
export function setSurfaceColorLUT(
  this: SurfaceScene,
  lut: Float32Array,
): void {
  this.host.renderNeeded = true;
  if (!this.surfaceLUTTexture) {
    this.surfaceLUTTexture = new THREE.DataTexture(
      new Uint8Array(256 * 4),
      256,
      1,
    );
    configureSurfaceLUTTexture(this.surfaceLUTTexture);
    // One texture, both tracers — the ramp is a property of the document's
    // SurfaceParams, not of the system's dimensionality.
    this.surfaceMaterial.uniforms.uColorLUT.value = this.surfaceLUTTexture;
    this.surfaceMaterial4.uniforms.uColorLUT.value = this.surfaceLUTTexture;
  }
  const data = this.surfaceLUTTexture.image.data as Uint8Array;
  for (let i = 0; i < 256; i++) {
    data[i * 4] = Math.round(clamp(lut[i * 3], 0, 1) * 255);
    data[i * 4 + 1] = Math.round(clamp(lut[i * 3 + 1], 0, 1) * 255);
    data[i * 4 + 2] = Math.round(clamp(lut[i * 3 + 2], 0, 1) * 255);
    data[i * 4 + 3] = 255;
  }
  this.surfaceLUTTexture.needsUpdate = true;
  // The compute renderer shares these exact quantized bytes —
  // one ramp definition, bit-identical on both tracers.
  this.surfaceLUTVersion++;
}

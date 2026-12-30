/**
 * Installing and retargeting the two forward-orbit arms a chain or a bulb
 * selects: the escape-time chain and the Mandelbulb.
 */
import {
  BULB_ITERATIONS,
  BULB_STEP_SCALE,
  type BulbDE,
} from "../fractal/bulb-de";
import {
  ESCAPE_STEP_SCALE,
  ESCAPE_TIME_ITERATIONS,
  ESCAPE_TIME_RADIUS,
  type EscapeDE,
} from "../fractal/escape-de";
import type { ResolvedTiling } from "../fractal/tiling";
import { SURFACE_MAX_MAPS } from "./surface-system-program";
import { SYM_PLANE_CODE } from "../fractal/surface-de-state";
import type { ShapeSpec, ShapeTrap } from "../fractal/types";
import type { Vec3 } from "../fractal/vec";
import type * as THREE from "three";
import {
  applyShapeTrapInstall,
  resolveShapeTrapInstall,
} from "./surface-material-shape-install";
import {
  bulbSystemRebuild,
  escapeSystemRebuild,
  forwardSystemRebuild,
} from "./surface-material-rebuild";
import {
  installSphereInversionBlock,
  installSurfacePostBlock,
  surfacePostBuffers,
  writeSurfacePostSlot,
} from "./surface-material-blocks";
import { installSurfaceTiling } from "./surface-material-tiling-install";
import {
  setSurfaceGrid,
  setSurfaceShapeMeshSdf,
} from "./surface-material-textures";
import { surfaceFragmentFor } from "./surface-material-assembler";

/** {@link retargetSurfaceSystem}'s escape-time twin: exactly
 * {@link setEscapeSystem} when the chain keeps the installed program, else
 * why not, with the material untouched. */
export function retargetEscapeSystem(
  material: THREE.ShaderMaterial,
  de: EscapeDE,
  color: Vec3,
  trap: ShapeTrap | null = null,
  tiling: ResolvedTiling | null = null,
): string | null {
  const refused = escapeSystemRebuild(material, de, trap, tiling);
  if (refused !== null) return refused;
  setEscapeSystem(material, de, color, trap, tiling);
  return null;
}

/** {@link retargetSurfaceSystem}'s Mandelbulb twin: exactly
 * {@link setBulbSystem} when the bulb keeps the installed program, else
 * why not, with the material untouched. */
export function retargetBulbSystem(
  material: THREE.ShaderMaterial,
  de: BulbDE,
  color: Vec3,
  trap: ShapeTrap | null = null,
  tiling: ResolvedTiling | null = null,
): string | null {
  const refused = bulbSystemRebuild(material, trap, tiling);
  if (refused !== null) return refused;
  setBulbSystem(material, de, color, trap, tiling);
  return null;
}

/**
 * Pack an {@link EscapeDE} — its whole formula CHAIN — and flip the
 * material onto the escape-time variant. The IFS-side uniforms the shared
 * marcher still reads — bounding/visible radii, uMaxDepth (the iteration
 * budget the preview tier clamps through previewMaxDepth), step scale,
 * slot-0 color for the by-transform source — are packed to the escape
 * set's values; everything descent-specific (inverse maps, sector sweep,
 * lenses, grid) is reset to inert, and no grid is ever uploaded for this
 * mode (the empty-space chain's validity argument is IFS-specific).
 *
 * TWO frozen slots carry escape meanings rather than inert ones, both
 * because they mean exactly the same thing here as they do for a descent:
 * `uMapCount` is the LINK COUNT the cycle wraps at, and
 * `uSymOrder`/`uSymPlane` are the query-space wedge fold's own order and
 * plane (never the descent's sector sweep, whose `uSymStep` pair stays
 * inert). Throws past {@link SURFACE_MAX_MAPS} links — the caller gates on
 * the active-map count first (the Surface gate), exactly as the
 * IFS packer's cap is gated, so reaching the throw is a bug.
 */
export function setEscapeSystem(
  material: THREE.ShaderMaterial,
  de: EscapeDE,
  color: Vec3,
  trap: ShapeTrap | null = null,
  tiling: ResolvedTiling | null = null,
): void {
  if (de.links.length > SURFACE_MAX_MAPS) {
    throw new RangeError(
      `escape DE has ${de.links.length} links, but the material carries at most ${SURFACE_MAX_MAPS}`,
    );
  }
  // Decide BEFORE anything installs: the rule reads the tiling key, the
  // post attachment and the trap key, which the installs below overwrite.
  const wantPost = de.links.some((link) => link.postM !== null) ? 1 : 0;
  const trapInstall = resolveShapeTrapInstall(material, trap);
  const rebuild = forwardSystemRebuild(
    material,
    "escape",
    wantPost,
    trapInstall,
    tiling,
  );
  installSurfaceTiling(material, tiling, false, de.boundingRadius);
  setSurfaceGrid(material, null);
  const u = material.uniforms;
  const posts = surfacePostBuffers.get(material);
  if (!posts) {
    throw new TypeError(
      "surface material has no post block — build it with createSurfaceMaterial",
    );
  }
  const escM = u.uEscM.value as THREE.Matrix3[];
  const escT = u.uEscT.value as THREE.Vector3[];
  const escParams = u.uEscParams.value as THREE.Vector4[];
  const escRadii = u.uEscRadii.value as THREE.Vector4[];
  de.links.forEach((link, i) => {
    const m = link.m;
    escM[i].set(m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8]);
    escT[i].set(...link.t);
    escParams[i].set(link.kind, link.w, link.derivGrowth, 0);
    // This LINK's own fold lengths — the squares EscapeLink already keeps,
    // so the wire transfers the oracle's numbers rather than recomputing
    // them. A chain may hold a different apparatus per link, which is why
    // this is per-slot.
    escRadii[i].set(link.minRadius2, link.fixedRadius2, link.boxLimit, 0);
    // The link's own POST-AFFINE, read FORWARD. The homogeneous UBO slot
    // carries matrix and translation without consuming default uniforms.
    writeSurfacePostSlot(posts, i, link.postM, link.postT);
  });
  installSurfacePostBlock(material, wantPost === 1);
  (u.uMapColor.value as THREE.Vector3[])[0].set(...color);
  (u.uTrapIndex.value as number[])[0] = 0;
  u.uMapCount.value = de.links.length;
  // The chain's estimate form — one number per CHAIN, resolved by the
  // oracle so the six mirrors cannot each decide it differently.
  u.uEscLogForm.value = de.logEstimate ? 1 : 0;
  // The chain twist — rows + offset + on-flag, one set per CHAIN. Null
  // fills identity/zero rows with flag 0 (never an uninitialized word);
  // flag 0 runs the bodies' untwisted lines verbatim.
  u.uEscTwist.value = de.twistM !== null ? 1 : 0;
  const twistM = de.twistM;
  const twistRows =
    twistM !== null
      ? [
          twistM[0],
          twistM[1],
          twistM[2],
          twistM[3],
          twistM[4],
          twistM[5],
          twistM[6],
          twistM[7],
          twistM[8],
        ]
      : [1, 0, 0, 0, 1, 0, 0, 0, 1];
  (u.uEscTwistM.value as THREE.Matrix3).set(
    twistRows[0],
    twistRows[1],
    twistRows[2],
    twistRows[3],
    twistRows[4],
    twistRows[5],
    twistRows[6],
    twistRows[7],
    twistRows[8],
  );
  const twistB = de.twistB;
  (u.uEscTwistB.value as THREE.Vector3).set(
    twistB !== null ? twistB[0] : 0,
    twistB !== null ? twistB[1] : 0,
    twistB !== null ? twistB[2] : 0,
  );
  u.uSymOrder.value = de.symmetryOrder;
  u.uSymPlane.value = SYM_PLANE_CODE[de.symmetryPlane];
  (u.uSymStep.value as THREE.Vector2).set(1, 0);
  u.uBoundingRadius.value = de.boundingRadius;
  // Escape's pattern frame is origin-anchored. Reset the shared IFS center
  // now so a later pattern-enabled shade variant cannot inherit the previous
  // system's fitted ball center when render families switch in place.
  (u.uBoundCenter.value as THREE.Vector3).set(0, 0, 0);
  // The per-step ORBIT BAILOUT — ESCAPE_TIME_RADIUS, the constant the
  // set is defined by. The descent uploaders pack their own outer-sphere
  // 2R into this same slot; the escape session's value body reads it as
  // the bailout, which must NOT be the twist-grown marching ball
  // (escape-de.ts's MARCHING BALL paragraph — the WGSL escape packer's
  // identical decision).
  u.uEscapeRadius.value = ESCAPE_TIME_RADIUS;
  u.uMaxDepth.value = ESCAPE_TIME_ITERATIONS;
  u.uStepScale.value = ESCAPE_STEP_SCALE;
  u.uVisibleRadius.value = de.boundingRadius;
  (u.uFinalInvM.value as THREE.Matrix3).identity();
  (u.uFinalInvT.value as THREE.Vector3).set(0, 0, 0);
  u.uFinalSigmaMin.value = 1;
  (u.uLensParams.value as THREE.Vector4).set(0, 1, 1, 1);
  (u.uLensInvM.value as THREE.Matrix3).identity();
  (u.uLensInvT.value as THREE.Vector3).set(0, 0, 0);
  // Preserve the balloon flag exactly like setSurfaceSystem:
  // balloon-over-escape is a supported wrap. The ground plane is
  // preserved the same way — the classic Mandelbox floor is exactly an
  // escape session's look — and so is the finish (the head link's, here).
  const balloon = material.defines.SURFACE_BALLOON === 1 ? 1 : 0;
  const plane = material.defines.SURFACE_GROUND_PLANE === 1 ? 1 : 0;
  const finish = material.defines.SURFACE_FINISH === 1 ? 1 : 0;
  const pattern = material.defines.SURFACE_PATTERN === 1 ? 1 : 0;
  applyShapeTrapInstall(material, trapInstall);
  setSurfaceShapeMeshSdf(material, trapInstall.spec ? [trapInstall.spec] : []);
  if (rebuild !== null) {
    material.defines.SURFACE_ESCAPE = 1;
    // The two forward-orbit variants are exclusive: a previous Mandelbulb
    // session must hand the bodies back here too.
    material.defines.SURFACE_BULB = 0;
    // A previous subject-family session hands its arm back with the rest.
    material.defines.SURFACE_MENGER = 0;
    material.defines.SURFACE_SPHAIRA = 0;
    // A previous sphere-inversion session hands the bodies back too.
    delete material.defines.SURFACE_SPHERE_INVERSION;
    installSphereInversionBlock(material, false);
    if (wantPost) material.defines.SURFACE_POST = 1;
    else delete material.defines.SURFACE_POST;
    material.defines.SURFACE_FOLDS = 0;
    material.defines.SURFACE_FOLD_LENS = 0;
    delete material.defines.SURFACE_SCHEDULE;
    delete material.defines.SURFACE_CHAOS;
    delete material.defines.SURFACE_HIDDEN;
    u.uScheduleCount.value = 0;
    u.uScheduleDepth.value = 0;
    material.defines.SURFACE_SHAPE_TRAP = trapInstall.wantTrap;
    if (trapInstall.wantGeometry) material.defines.SURFACE_TRAP_GEOMETRY = 1;
    else delete material.defines.SURFACE_TRAP_GEOMETRY;
    material.defines.SURFACE_CONDENSATION = 0;
    u.uCondCount.value = 0;
    (
      material.userData as {
        surfaceCondensationShapeKey?: string | null;
        surfaceCondensationShapes?: ShapeSpec[] | null;
      }
    ).surfaceCondensationShapeKey = null;
    (
      material.userData as { surfaceCondensationShapes?: ShapeSpec[] | null }
    ).surfaceCondensationShapes = null;
    material.fragmentShader = surfaceFragmentFor(
      1,
      0,
      balloon,
      plane,
      0,
      finish,
      pattern,
      undefined,
      trapInstall.spec,
      null,
      false,
      trapInstall.wantGeometry,
      0,
      0,
      tiling,
      wantPost,
      material.defines.SURFACE_LIGHTING === 1 ? 1 : 0,
      0, // sphereInversion — handed back above (forward arms refuse it)
    );
    material.needsUpdate = true;
  }
}

/**
 * Pack a {@link BulbDE} and flip the material onto the Mandelbulb variant
 * — {@link setEscapeSystem}'s twin one formula over. The IFS-side uniforms
 * the shared marcher still reads — bounding/visible radii, uMaxDepth (the
 * iteration budget the preview tier clamps through previewMaxDepth), step
 * scale, slot-0 color for the by-transform source — are packed to the bulb
 * set's values; everything descent-specific (maps, symmetry, lenses, grid)
 * is reset to inert, and no grid is ever uploaded for this mode (the
 * empty-space chain's validity argument is IFS-specific). Note the ONE
 * asymmetry against the escape packer: the ORBIT's bailout ball and the
 * QUERY-space marching ball are different numbers here, so uBoundingRadius
 * takes the latter and the bailout rides uBulbParams.y.
 */
export function setBulbSystem(
  material: THREE.ShaderMaterial,
  de: BulbDE,
  color: Vec3,
  trap: ShapeTrap | null = null,
  tiling: ResolvedTiling | null = null,
): void {
  // Decide BEFORE anything installs (setEscapeSystem's order).
  const trapInstall = resolveShapeTrapInstall(material, trap);
  const rebuild = forwardSystemRebuild(
    material,
    "bulb",
    0,
    trapInstall,
    tiling,
  );
  installSurfaceTiling(material, tiling, false, de.boundingRadius);
  installSurfacePostBlock(material, false);
  setSurfaceGrid(material, null);
  const u = material.uniforms;
  const m = de.m;
  (u.uBulbM.value as THREE.Matrix3).set(
    m[0],
    m[1],
    m[2],
    m[3],
    m[4],
    m[5],
    m[6],
    m[7],
    m[8],
  );
  (u.uBulbT.value as THREE.Vector3).set(...de.t);
  (u.uBulbParams.value as THREE.Vector4).set(
    de.sigmaMax,
    de.bailout,
    de.twistStepM !== null && de.twistStepC !== null ? 1 : 0,
    0,
  );
  // The chain twist's composed step affine (bulb-de.ts's CHAIN TWIST
  // paragraph), uploaded and RESET like the escape arm's uEscTwist trio —
  // a live twist must never outlive its system.
  if (de.twistStepM !== null && de.twistStepC !== null) {
    (u.uBulbTwistM.value as THREE.Matrix3).set(
      de.twistStepM[0],
      de.twistStepM[1],
      de.twistStepM[2],
      de.twistStepM[3],
      de.twistStepM[4],
      de.twistStepM[5],
      de.twistStepM[6],
      de.twistStepM[7],
      de.twistStepM[8],
    );
    (u.uBulbTwistC.value as THREE.Vector3).set(...de.twistStepC);
  } else {
    (u.uBulbTwistM.value as THREE.Matrix3).identity();
    (u.uBulbTwistC.value as THREE.Vector3).set(0, 0, 0);
  }
  (u.uMapColor.value as THREE.Vector3[])[0].set(...color);
  (u.uTrapIndex.value as number[])[0] = 0;
  u.uMapCount.value = 1;
  u.uSymOrder.value = 1;
  u.uSymPlane.value = 1;
  (u.uSymStep.value as THREE.Vector2).set(1, 0);
  u.uBoundingRadius.value = de.boundingRadius;
  // Bulb query/object space is origin-anchored; see the escape twin above.
  (u.uBoundCenter.value as THREE.Vector3).set(0, 0, 0);
  u.uEscapeRadius.value = de.boundingRadius * 2;
  u.uMaxDepth.value = BULB_ITERATIONS;
  u.uStepScale.value = BULB_STEP_SCALE;
  u.uVisibleRadius.value = de.boundingRadius;
  (u.uFinalInvM.value as THREE.Matrix3).identity();
  (u.uFinalInvT.value as THREE.Vector3).set(0, 0, 0);
  u.uFinalSigmaMin.value = 1;
  (u.uLensParams.value as THREE.Vector4).set(0, 1, 1, 1);
  (u.uLensInvM.value as THREE.Matrix3).identity();
  (u.uLensInvT.value as THREE.Vector3).set(0, 0, 0);
  // Preserve the balloon, ground-plane and finish flags exactly like
  // setEscapeSystem — orthogonal session state their own setters own.
  const balloon = material.defines.SURFACE_BALLOON === 1 ? 1 : 0;
  const plane = material.defines.SURFACE_GROUND_PLANE === 1 ? 1 : 0;
  const finish = material.defines.SURFACE_FINISH === 1 ? 1 : 0;
  const pattern = material.defines.SURFACE_PATTERN === 1 ? 1 : 0;
  applyShapeTrapInstall(material, trapInstall);
  setSurfaceShapeMeshSdf(material, trapInstall.spec ? [trapInstall.spec] : []);
  if (rebuild !== null) {
    material.defines.SURFACE_BULB = 1;
    material.defines.SURFACE_ESCAPE = 0;
    // A previous subject-family session hands its arm back with the rest.
    material.defines.SURFACE_MENGER = 0;
    material.defines.SURFACE_SPHAIRA = 0;
    // A previous sphere-inversion session hands the bodies back too.
    delete material.defines.SURFACE_SPHERE_INVERSION;
    installSphereInversionBlock(material, false);
    delete material.defines.SURFACE_POST;
    material.defines.SURFACE_FOLDS = 0;
    material.defines.SURFACE_FOLD_LENS = 0;
    delete material.defines.SURFACE_SCHEDULE;
    delete material.defines.SURFACE_CHAOS;
    delete material.defines.SURFACE_HIDDEN;
    u.uScheduleCount.value = 0;
    u.uScheduleDepth.value = 0;
    material.defines.SURFACE_SHAPE_TRAP = trapInstall.wantTrap;
    // Shape geometry is escape-only. A direct bulb install can still carry
    // the color trap, but never compiles or preserves the geometry arm.
    delete material.defines.SURFACE_TRAP_GEOMETRY;
    material.defines.SURFACE_CONDENSATION = 0;
    u.uCondCount.value = 0;
    (
      material.userData as {
        surfaceCondensationShapeKey?: string | null;
        surfaceCondensationShapes?: ShapeSpec[] | null;
      }
    ).surfaceCondensationShapeKey = null;
    (
      material.userData as { surfaceCondensationShapes?: ShapeSpec[] | null }
    ).surfaceCondensationShapes = null;
    material.fragmentShader = surfaceFragmentFor(
      0,
      0,
      balloon,
      plane,
      1,
      finish,
      pattern,
      undefined,
      trapInstall.spec,
      null,
      false,
      0,
      0,
      0,
      tiling,
      0,
      material.defines.SURFACE_LIGHTING === 1 ? 1 : 0,
      0, // sphereInversion — handed back above (forward arms refuse it)
    );
    material.needsUpdate = true;
  }
}

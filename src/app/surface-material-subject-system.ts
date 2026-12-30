/**
 * Installing the subject-family arms: the Menger carve, the sphairahedron
 * fold and the sphere-inversion seed orbit.
 */
import { MENGER_STEP_SCALE, type MengerDE } from "../fractal/menger-de";
import { SPHAIRAHEDRON_FOLD_CAP } from "../fractal/sphairahedron-fold";
import { SPHAIRAHEDRON_STEP_SCALE } from "../fractal/sphairahedron";
import {
  SPHERE_INVERSION_GPU_POLE_FLOOR,
  SPHERE_INVERSION_GPU_SLACK,
  packSphereInversionGpuTables,
  sphereInversionFitsFragmentArm,
} from "../fractal/surface-sphere-inversion-gpu";
import {
  SPHERE_INVERSION_STEP_SCALE,
  type SphereInversionTables,
  sphereInversionGenerationSlots,
} from "../fractal/sphere-inversion";
import {
  SURFACE_SPHAIRA_MAX_FACES,
  SURFACE_SPHAIRA_MAX_PIECES,
  SURFACE_SPHAIRA_MAX_TERMS,
} from "./surface-material-limits";
import type { ShapeSpec } from "../fractal/types";
import type { SphairahedronDE } from "../fractal/sphairahedron-de";
import type * as THREE from "three";
import type { Vec3 } from "../fractal/vec";
import {
  applyShapeTrapInstall,
  materialTrapGeometry,
  resolveShapeTrapInstall,
} from "./surface-material-shape-install";
import {
  installSphereInversionBlock,
  installSurfacePostBlock,
  surfaceSphereInversionBuffers,
} from "./surface-material-blocks";
import { installSurfaceTiling } from "./surface-material-tiling-install";
import { mengerSystemRebuild } from "./surface-material-rebuild";
import { packSphairaGpuTables } from "../fractal/surface-de-gpu-pack-subjects";
import { setSurfaceBalloon } from "./surface-material-scene";
import {
  setSurfaceGrid,
  setSurfaceShapeMeshSdf,
} from "./surface-material-textures";
import { surfaceFragmentFor } from "./surface-material-assembler";

/** The WGSL kernel's acceptance clamp (`packSphereInversionGpuParams`'
 * `max(R·hitFloor, slack)`) in the fragment tracer's form: the hit floor is
 * a multiple of `uBoundingRadius`, so it may never read below
 * `slack / R`, or a zoomed-in ray stalls where the slack zeroes the bound. */
export function sphereInversionHitFloor(
  hitFloor: number,
  boundingRadius: number,
): number {
  return Math.max(hitFloor, SPHERE_INVERSION_GPU_SLACK / boundingRadius);
}

/** {@link retargetSurfaceSystem}'s Menger-carve twin: exactly
 * {@link setMengerSystem} when the material is already on the carve's
 * program, else why not, with the material untouched. */
export function retargetMengerSystem(
  material: THREE.ShaderMaterial,
  de: MengerDE,
  color: Vec3,
): string | null {
  const refused = mengerSystemRebuild(material);
  if (refused !== null) return refused;
  setMengerSystem(material, de, color);
  return null;
}

/**
 * Pack a {@link MengerDE} and flip the material onto the MENGER variant —
 * the forward packers' twin one family over. The IFS-side uniforms the
 * shared marcher still reads — bounding/visible radii, uMaxDepth (the LEVEL
 * budget the preview tier clamps through previewMaxDepth), step scale, slot-0
 * color — are packed to the menger set's values; everything descent-specific
 * (maps, symmetry, lenses, grid) is reset to inert, and no grid is ever
 * uploaded for this mode (the empty-space chain's validity argument is
 * IFS-specific). The construction's twist rides uMenM/uMenB; the flag lane
 * reads 0 exactly when the resolved twist is trivial (the classic sponge) —
 * the packer's own rule one render mode over. The shape trap is REFUSED
 * (no accumulator covers the carve) and forced off; the menger route's own
 * trap channel is the hit-info's winning-level fraction, a color only.
 */
export function setMengerSystem(
  material: THREE.ShaderMaterial,
  de: MengerDE,
  color: Vec3,
): void {
  // Decide BEFORE anything installs: the rule reads the post attachment,
  // which the installs below overwrite.
  const rebuild = mengerSystemRebuild(material);
  installSurfaceTiling(material, null, false, de.boundingRadius);
  installSurfacePostBlock(material, false);
  setSurfaceGrid(material, null);
  const u = material.uniforms;
  const m = de.twistM;
  (u.uMenM.value as THREE.Matrix3).set(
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
  (u.uMenB.value as THREE.Vector3).set(...de.twistB);
  // The flag lane, 0 exactly when the twist is trivial (the classic
  // sponge) — the WGSL packer's own trivialTwist rule.
  const trivialTwist =
    m[0] === 1 &&
    m[1] === 0 &&
    m[2] === 0 &&
    m[3] === 0 &&
    m[4] === 1 &&
    m[5] === 0 &&
    m[6] === 0 &&
    m[7] === 0 &&
    m[8] === 1 &&
    de.twistB[0] === 0 &&
    de.twistB[1] === 0 &&
    de.twistB[2] === 0;
  (u.uMenParams.value as THREE.Vector4).set(
    de.levels,
    trivialTwist ? 0 : 1,
    0,
    0,
  );
  (u.uMapColor.value as THREE.Vector3[])[0].set(...color);
  (u.uTrapIndex.value as number[])[0] = 0;
  u.uMapCount.value = 1;
  u.uSymOrder.value = 1;
  u.uSymPlane.value = 1;
  (u.uSymStep.value as THREE.Vector2).set(1, 0);
  u.uBoundingRadius.value = de.boundingRadius;
  // Carve space is origin-anchored; see the escape twin above.
  (u.uBoundCenter.value as THREE.Vector3).set(0, 0, 0);
  u.uEscapeRadius.value = de.boundingRadius * 2;
  u.uMaxDepth.value = de.levels;
  u.uStepScale.value = MENGER_STEP_SCALE;
  u.uVisibleRadius.value = de.visibleBoundingRadius;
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
  setSurfaceShapeMeshSdf(material, []);
  if (rebuild !== null) {
    material.defines.SURFACE_MENGER = 1;
    material.defines.SURFACE_ESCAPE = 0;
    material.defines.SURFACE_BULB = 0;
    // A previous sphairahedron session hands its arm back — the sibling
    // subject define this setter's condition cannot see (MENGER is already
    // 1 there, so the condition must not depend on it).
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
    // The trap is refused: forced off whatever the document carries — the
    // call site's route already refused it at the gate.
    material.defines.SURFACE_SHAPE_TRAP = 0;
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
      0,
      finish,
      pattern,
      undefined,
      null,
      null,
      false,
      0,
      0,
      0,
      null,
      0,
      material.defines.SURFACE_LIGHTING === 1 ? 1 : 0,
      0, // sphereInversion — handed back above
      false, // slabCapable
      1, // menger
    );
    material.needsUpdate = true;
  }
}

/**
 * The cap that keeps the WebGL tracer from drawing this construction, or null.
 * Every shipped family fits, which a test holds, so neither the gate nor a
 * session's plan asks: a family that did not fit would have to be refused
 * there, before a render is promised that {@link setSphairahedronSystem}
 * refuses.
 */
export function sphairahedronFragmentArmLimit(de: {
  faceCount: number;
  termCount: number;
  pieceCount: number;
}): "faces" | "terms" | "pieces" | null {
  if (de.faceCount > SURFACE_SPHAIRA_MAX_FACES) return "faces";
  if (de.termCount > SURFACE_SPHAIRA_MAX_TERMS) return "terms";
  if (de.pieceCount > SURFACE_SPHAIRA_MAX_PIECES) return "pieces";
  return null;
}

/**
 * Pack a {@link SphairahedronDE} and flip the material onto the SPHAIRA
 * variant — {@link setMengerSystem}'s twin one family over. The tables
 * are `packSphairaGpuTables`' wire unchanged (the WGSL core's binding 1,
 * which the bench legs pin to the CPU oracle), the counts word mirrors
 * the WGSL params variant block, and `colors` is one sRGB colour per
 * FOLD FACE — the hit-info's last-move-face attribution (the compute
 * wire's slot rule; each slot's trap coordinate is its face index over
 * faceCount − 1, computed here so the two tracers cannot drift). The
 * descent's shared uniforms are packed inert with the construction's
 * framing ball as both marching and visible sphere and step scale 1 (the
 * fudge IS the damping). Throws past the block's caps
 * ({@link sphairahedronFragmentArmLimit}) and for a colour count that is
 * not one per face.
 *
 * Ground plane and finish defines are preserved. The fold refuses balloon
 * and pattern, so their defines are dropped.
 */
export function setSphairahedronSystem(
  material: THREE.ShaderMaterial,
  de: SphairahedronDE,
  colors: readonly Vec3[],
): void {
  const limit = sphairahedronFragmentArmLimit({
    faceCount: de.faceCount,
    termCount: de.termCount,
    pieceCount: de.pieceCount,
  });
  if (limit !== null) {
    throw new RangeError(
      `sphairahedron construction (${de.faceCount} faces, ${de.termCount} terms, ${de.pieceCount} pieces) does not fit the 3D fragment arm: past the ${limit} cap`,
    );
  }
  if (colors.length !== de.faceCount) {
    throw new RangeError(
      `sphairahedron fold needs ${de.faceCount} face colours, got ${colors.length}`,
    );
  }
  installSurfaceTiling(material, null, false, de.boundingRadius);
  const postBlockChanged = installSurfacePostBlock(material, false);
  setSurfaceGrid(material, null);
  const u = material.uniforms;
  // The tables: packSphairaGpuTables' wire, vec4 pair per face/term and
  // the piece table at the tail — the kernel's binding 1, one layout
  // contract.
  const table = packSphairaGpuTables(de);
  const faceUniforms = u.uSphFaces.value as THREE.Vector4[];
  const termUniforms = u.uSphTerms.value as THREE.Vector4[];
  const pieceUniforms = u.uSphPieces.value as THREE.Vector4[];
  const facesVec4s = de.faceCount * 2;
  for (let i = 0; i < faceUniforms.length; i++) {
    const o = i * 4;
    if (i < facesVec4s) {
      faceUniforms[i].set(table[o], table[o + 1], table[o + 2], table[o + 3]);
    } else {
      faceUniforms[i].set(0, 0, 0, 0);
    }
  }
  const termsVec4s = de.termCount * 2;
  for (let i = 0; i < termUniforms.length; i++) {
    const o = (facesVec4s + i) * 4;
    if (i < termsVec4s) {
      termUniforms[i].set(table[o], table[o + 1], table[o + 2], table[o + 3]);
    } else {
      termUniforms[i].set(0, 0, 0, 0);
    }
  }
  for (let pi = 0; pi < pieceUniforms.length; pi++) {
    const o = (facesVec4s + termsVec4s + pi) * 4;
    if (pi < de.pieceCount) {
      pieceUniforms[pi].set(table[o], table[o + 1], table[o + 2], table[o + 3]);
    } else {
      pieceUniforms[pi].set(0, 0, 0, 0);
    }
  }
  (u.uSphParams.value as THREE.Vector4).set(
    de.faceCount,
    de.termCount,
    de.pieceCount,
    0,
  );
  const colorsArray = u.uMapColor.value as THREE.Vector3[];
  colors.forEach((c, i) => colorsArray[i].set(c[0], c[1], c[2]));
  const denom = Math.max(1, de.faceCount - 1);
  const trapArray = u.uTrapIndex.value as number[];
  for (let i = 0; i < de.faceCount; i++) trapArray[i] = i / denom;
  u.uMapCount.value = de.faceCount;
  u.uSymOrder.value = 1;
  u.uSymPlane.value = 1;
  (u.uSymStep.value as THREE.Vector2).set(1, 0);
  u.uBoundingRadius.value = de.boundingRadius;
  (u.uBoundCenter.value as THREE.Vector3).set(
    de.boundCenter[0],
    de.boundCenter[1],
    de.boundCenter[2],
  );
  u.uEscapeRadius.value = de.boundingRadius * 2;
  // Inert: the fold's pass cap is BAKED (a numerical guard, never an
  // object parameter — the preview tier's clamp would make far queries
  // decision-unreliable), so the slot carries the full cap for display
  // consistency and the body never reads it.
  u.uMaxDepth.value = SPHAIRAHEDRON_FOLD_CAP;
  u.uStepScale.value = SPHAIRAHEDRON_STEP_SCALE;
  u.uVisibleRadius.value = de.visibleBoundingRadius;
  (u.uFinalInvM.value as THREE.Matrix3).identity();
  (u.uFinalInvT.value as THREE.Vector3).set(0, 0, 0);
  u.uFinalSigmaMin.value = 1;
  (u.uLensParams.value as THREE.Vector4).set(0, 1, 1, 1);
  (u.uLensInvM.value as THREE.Matrix3).identity();
  (u.uLensInvT.value as THREE.Vector3).set(0, 0, 0);
  // Preserve the balloon, ground-plane and finish flags exactly like
  // setMengerSystem — orthogonal session state their own setters own.
  const balloon = material.defines.SURFACE_BALLOON === 1 ? 1 : 0;
  const plane = material.defines.SURFACE_GROUND_PLANE === 1 ? 1 : 0;
  const finish = material.defines.SURFACE_FINISH === 1 ? 1 : 0;
  const pattern = material.defines.SURFACE_PATTERN === 1 ? 1 : 0;
  setSurfaceShapeMeshSdf(material, []);
  if (
    material.defines.SURFACE_SPHAIRA !== 1 ||
    material.defines.SURFACE_ESCAPE !== 0 ||
    material.defines.SURFACE_BULB !== 0 ||
    material.defines.SURFACE_MENGER === 1 ||
    material.defines.SURFACE_FOLDS !== 0 ||
    material.defines.SURFACE_SPHERE_INVERSION === 1 ||
    material.defines.SURFACE_FOLD_LENS !== 0 ||
    material.defines.SURFACE_SCHEDULE === 1 ||
    material.defines.SURFACE_CHAOS === 1 ||
    material.defines.SURFACE_HIDDEN === 1 ||
    material.defines.SURFACE_CONDENSATION !== 0 ||
    material.defines.SURFACE_POST === 1 ||
    material.defines.SURFACE_SHAPE_TRAP !== 0 ||
    materialTrapGeometry(material) !== 0 ||
    postBlockChanged
  ) {
    material.defines.SURFACE_SPHAIRA = 1;
    material.defines.SURFACE_ESCAPE = 0;
    material.defines.SURFACE_BULB = 0;
    material.defines.SURFACE_MENGER = 0;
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
    // The trap is refused: forced off whatever the document carries — the
    // call site's route already refused it at the gate.
    material.defines.SURFACE_SHAPE_TRAP = 0;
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
      0,
      finish,
      pattern,
      undefined,
      null,
      null,
      false,
      0,
      0,
      0,
      null,
      0,
      material.defines.SURFACE_LIGHTING === 1 ? 1 : 0,
      0, // sphereInversion — handed back above
      false, // slabCapable
      0, // menger
      1, // sphaira
    );
    material.needsUpdate = true;
  }
}

/**
 * Pack a 3D sphere-inversion estimator (`buildSphereInversionDE`, or any
 * `buildSphereInversionTables` output) and flip the material onto the
 * SURFACE_SPHERE_INVERSION arm — {@link setBulbSystem}'s shape. The tables
 * are `packSphereInversionGpuTables`' wire unchanged (the WGSL core's
 * binding, which the f32 twin's tests pin to the CPU oracle), the header
 * mirrors the WGSL params header (`(n, s, D, stride)`, `(r, r², pole
 * floor², slack)`, the unit flag), and `colors` is one sRGB colour per
 * generation (`sphereInversionGenerationSlots(D)`). The descent's shared
 * uniforms are packed inert with the origin ball as both marching and
 * visible sphere and step scale 1. Throws for 4D tables, tables past the
 * block's caps ({@link sphereInversionFitsFragmentArm}) and a colour count
 * that is not one per generation.
 *
 * Ground plane, finish and lighting defines are preserved; the balloon is
 * dropped (it never composes with this family) and the pattern define is
 * cleared (refused for this family). Neither is session state this arm can
 * carry.
 */
export function setSphereInversionSystem(
  material: THREE.ShaderMaterial,
  tables: SphereInversionTables,
  colors: readonly Vec3[],
): void {
  if (!sphereInversionFitsFragmentArm(tables)) {
    throw new RangeError(
      `sphere-inversion tables (${tables.dim}D, ${tables.generatorCount} generators, ${tables.seedCount} seed members) do not fit the 3D fragment arm`,
    );
  }
  const slots = sphereInversionGenerationSlots(tables.depth);
  if (colors.length !== slots) {
    throw new RangeError(
      `sphere-inversion depth ${tables.depth} needs ${slots} generation colours, got ${colors.length}`,
    );
  }
  const buffers = surfaceSphereInversionBuffers.get(material);
  if (!buffers) {
    throw new TypeError(
      "surface material has no sphere-inversion block — build it with createSurfaceMaterial",
    );
  }
  if (material.defines.SURFACE_BALLOON === 1) setSurfaceBalloon(material, null);
  const gpu = packSphereInversionGpuTables(tables);
  buffers.table.fill(0);
  buffers.table.set(gpu.data);
  buffers.colors.fill(0);
  colors.forEach((c, g) => buffers.colors.set([c[0], c[1], c[2], 1], g * 4));
  const tilingChanged = installSurfaceTiling(
    material,
    null,
    false,
    tables.boundingRadius,
  );
  const postBlockChanged = installSurfacePostBlock(material, false);
  const blockChanged = installSphereInversionBlock(material, true);
  setSurfaceGrid(material, null);
  const u = material.uniforms;
  const counts = u.uSiCounts.value as number[];
  counts[0] = gpu.generatorCount;
  counts[1] = gpu.seedCount;
  counts[2] = gpu.depth;
  counts[3] = gpu.termStride;
  (u.uSiRadii.value as THREE.Vector4).set(
    gpu.uniformRadius,
    gpu.uniformRadius * gpu.uniformRadius,
    SPHERE_INVERSION_GPU_POLE_FLOOR ** 2,
    SPHERE_INVERSION_GPU_SLACK,
  );
  u.uSiUnit.value = gpu.uniformUnit ? 1 : 0;
  const R = tables.boundingRadius;
  (u.uMapColor.value as THREE.Vector3[])[0].set(...colors[0]);
  (u.uTrapIndex.value as number[])[0] = 0;
  // One slot for the shared lanes: the finish fetch clamps firstChoice to
  // uMapCount - 1, so every generation reads slot 0 — the ONE material.
  u.uMapCount.value = 1;
  u.uSymOrder.value = 1;
  u.uSymPlane.value = 1;
  (u.uSymStep.value as THREE.Vector2).set(1, 0);
  u.uBoundingRadius.value = R;
  (u.uBoundCenter.value as THREE.Vector3).set(0, 0, 0);
  u.uEscapeRadius.value = R * 2;
  u.uMaxDepth.value = tables.depth;
  u.uStepScale.value = SPHERE_INVERSION_STEP_SCALE;
  u.uVisibleRadius.value = R;
  (u.uFinalInvM.value as THREE.Matrix3).identity();
  (u.uFinalInvT.value as THREE.Vector3).set(0, 0, 0);
  u.uFinalSigmaMin.value = 1;
  (u.uLensParams.value as THREE.Vector4).set(0, 1, 1, 1);
  (u.uLensInvM.value as THREE.Matrix3).identity();
  (u.uLensInvT.value as THREE.Vector3).set(0, 0, 0);
  const plane = material.defines.SURFACE_GROUND_PLANE === 1 ? 1 : 0;
  const finish = material.defines.SURFACE_FINISH === 1 ? 1 : 0;
  const trapInstall = resolveShapeTrapInstall(material, null);
  applyShapeTrapInstall(material, trapInstall);
  setSurfaceShapeMeshSdf(material, []);
  if (
    material.defines.SURFACE_SPHERE_INVERSION !== 1 ||
    material.defines.SURFACE_ESCAPE !== 0 ||
    material.defines.SURFACE_BULB !== 0 ||
    material.defines.SURFACE_FOLDS !== 0 ||
    material.defines.SURFACE_MENGER !== 0 ||
    material.defines.SURFACE_SPHAIRA !== 0 ||
    material.defines.SURFACE_FOLD_LENS !== 0 ||
    material.defines.SURFACE_SCHEDULE === 1 ||
    material.defines.SURFACE_CHAOS === 1 ||
    material.defines.SURFACE_HIDDEN === 1 ||
    material.defines.SURFACE_CONDENSATION !== 0 ||
    material.defines.SURFACE_POST === 1 ||
    material.defines.SURFACE_PATTERN === 1 ||
    material.defines.SURFACE_SHAPE_TRAP !== 0 ||
    materialTrapGeometry(material) !== 0 ||
    trapInstall.changed ||
    postBlockChanged ||
    blockChanged ||
    tilingChanged
  ) {
    material.defines.SURFACE_SPHERE_INVERSION = 1;
    material.defines.SURFACE_ESCAPE = 0;
    material.defines.SURFACE_BULB = 0;
    // A previous subject-family session hands its arm back — the same
    // rule the sphere-inversion define itself enjoys in every setter.
    material.defines.SURFACE_MENGER = 0;
    material.defines.SURFACE_SPHAIRA = 0;
    delete material.defines.SURFACE_POST;
    delete material.defines.SURFACE_PATTERN;
    material.defines.SURFACE_FOLDS = 0;
    material.defines.SURFACE_FOLD_LENS = 0;
    delete material.defines.SURFACE_SCHEDULE;
    delete material.defines.SURFACE_CHAOS;
    delete material.defines.SURFACE_HIDDEN;
    u.uScheduleCount.value = 0;
    u.uScheduleDepth.value = 0;
    material.defines.SURFACE_SHAPE_TRAP = 0;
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
      0,
      plane,
      0,
      finish,
      0,
      undefined,
      null,
      null,
      false,
      0,
      0,
      0,
      null,
      0,
      material.defines.SURFACE_LIGHTING === 1 ? 1 : 0,
      1, // sphereInversion — this install's own arm
      false, // slabCapable
      0, // menger
      0, // sphaira
    );
    material.needsUpdate = true;
  }
}

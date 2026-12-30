/**
 * Packing a SurfaceDE (inverse maps, folds, lenses, schedules, chaos,
 * condensation) into a 3D material, installing its variant, and the
 * in-place retarget that never relinks.
 */
import type { ResolvedTiling } from "../fractal/tiling";
import {
  SURFACE_CONDENSATION_GLSL_DEPTH_MAX,
  SURFACE_SHADE_WIDTH_DEFINE,
} from "./surface-material-limits";
import {
  SURFACE_FOLD_NONE,
  SYM_PLANE_CODE,
  type SurfaceDE,
} from "../fractal/surface-de-state";
import {
  SURFACE_LENS_SWIRL,
  validatedSwirlLensLipschitz,
  validatedSwirlLensRadius,
} from "../fractal/swirl-lens";
import { SURFACE_FRAGMENT } from "./surface-material-fragment";
import {
  SURFACE_MAX_MAPS,
  SURFACE_MAX_RECORDS,
} from "./surface-system-program";
import type { ShapeSpec } from "../fractal/types";
import type * as THREE from "three";
import type { Vec3 } from "../fractal/vec";
import { condensationTraversalDepth } from "../fractal/condensation-de";
import {
  installSphereInversionBlock,
  installSurfacePostBlock,
  surfacePostBuffers,
  writeSurfaceLensPost,
  writeSurfacePostSlot,
} from "./surface-material-blocks";
import {
  installSurfaceOpacityStates,
  setSurfaceRootHidden,
} from "./surface-material-present";
import { installSurfaceTiling } from "./surface-material-tiling-install";
import {
  setSurfaceGrid,
  setSurfaceShapeMeshSdf,
} from "./surface-material-textures";
import { surfaceFragmentFor } from "./surface-material-assembler";
import { surfaceSystemVariant } from "./surface-material-rebuild";

/**
 * A continuous-motion block's in-place retarget of a 3D IFS material:
 * exactly {@link setSurfaceSystem} — the same uniforms, the same grid reset
 * — when `de` keeps the installed program, else the reason it would not,
 * with the material untouched. One predicate decides for both
 * ({@link surfaceSystemVariant}), so a retarget writes what an install
 * writes and can never relink by surprise.
 */
export function retargetSurfaceSystem(
  material: THREE.ShaderMaterial,
  de: SurfaceDE,
  colors: Vec3[],
  trapIndices?: number[],
  tiling: ResolvedTiling | null = null,
): string | null {
  const refused = surfaceSystemVariant(material, de, tiling).rebuild;
  if (refused !== null) return refused;
  setSurfaceSystem(material, de, colors, trapIndices, tiling);
  return null;
}

/** Pack a {@link SurfaceDE} + per-slot shading inputs into the material's
 * uniforms. `colors[j]` is the sRGB 0..1 color for shade slot j: recursive
 * maps first, then one slot per unique condensation emitter. `trapIndices`
 * remains map-keyed because its structural blend follows recursive choices.
 * `trapIndices` is optional for callers that predate the color sources:
 * omitting it zero-fills the live slots — an explicit reset, like the
 * final lens, so a previous system's traps never leak. Slots past the live
 * count keep stale values by design. `de.maps` is BASE maps, while
 * symmetry-expanded emitter inverse records append after them; uMapCount
 * guards recursive loops and uCondCount guards that suffix. Throws when
 * either the total record wire or unique shade wire exceeds 24. */
export function setSurfaceSystem(
  material: THREE.ShaderMaterial,
  de: SurfaceDE,
  colors: Vec3[],
  trapIndices?: number[],
  tiling: ResolvedTiling | null = null,
): void {
  const swirlRadius =
    de.foldFinal?.foldKind === SURFACE_LENS_SWIRL
      ? validatedSwirlLensRadius(de.foldFinal.swirlRadius)
      : null;
  const swirlLipschitz =
    swirlRadius === null
      ? null
      : validatedSwirlLensLipschitz(swirlRadius, de.foldFinal!.swirlLipschitz);
  const schedule = de.schedule && de.schedule.depth > 0 ? de.schedule : null;
  const scheduleMaps = schedule?.maps ?? [];
  const emitters = de.condensation?.emitters ?? [];
  const recordCount = de.maps.length + scheduleMaps.length + emitters.length;
  const shadeCount = emitters.reduce(
    (count, emitter) => Math.max(count, emitter.shadeIndex + 1),
    de.maps.length,
  );
  if (recordCount > SURFACE_MAX_RECORDS) {
    throw new RangeError(
      `surface DE has ${de.maps.length} maps + ${scheduleMaps.length} schedule maps + ${emitters.length} condensation records, but the material carries at most ${SURFACE_MAX_RECORDS}`,
    );
  }
  if (shadeCount > SURFACE_MAX_MAPS) {
    throw new RangeError(
      `surface DE needs ${shadeCount} unique shade slots, but the material carries at most ${SURFACE_MAX_MAPS}`,
    );
  }
  if (colors.length < shadeCount) {
    throw new RangeError(
      `surface DE needs ${shadeCount} map/emitter colors, but received ${colors.length}`,
    );
  }
  // Decide the variant BEFORE anything installs: the decision reads the
  // material's tiling key and post attachment, which the installs below
  // overwrite.
  const variant = surfaceSystemVariant(material, de, tiling);
  installSurfaceTiling(material, tiling, false, de.visibleBoundingRadius);
  // A new system invalidates every floor of the old system's grid — march
  // gridless until the fresh build lands. The caller owns the old
  // texture's disposal.
  setSurfaceGrid(material, null);
  const u = material.uniforms;
  const posts = surfacePostBuffers.get(material);
  if (!posts) {
    throw new TypeError(
      "surface material has no post block — build it with createSurfaceMaterial",
    );
  }
  writeSurfaceLensPost(
    posts,
    de.foldFinal?.postInvM ?? null,
    de.foldFinal?.postInvT ?? null,
  );
  const invM = u.uInvM.value as THREE.Matrix3[];
  const invT = u.uInvT.value as THREE.Vector3[];
  const sigmaMin = u.uSigmaMin.value as number[];
  const stateCenters = u.uStateCenter.value as THREE.Vector3[];
  const stateRadii = u.uStateRadius.value as number[];
  const mapColor = u.uMapColor.value as THREE.Vector3[];
  const trapIndex = u.uTrapIndex.value as number[];
  const foldParams = u.uFoldParams.value as THREE.Vector4[];
  const foldRadii = u.uFoldRadii.value as THREE.Vector4[];
  const condShape = u.uCondShape.value as number[];
  const condShade = u.uCondShade.value as number[];
  const condState = u.uCondState.value as number[];
  const chaosMasks = u.uChaosPredecessorMasks.value as THREE.Vector4[];
  setSurfaceRootHidden(material, installSurfaceOpacityStates(material, de));
  const chaos = de.chaos ?? null;
  if (chaos) {
    if (
      chaos.activeStateCount !== shadeCount ||
      chaos.activeStateCount > SURFACE_MAX_MAPS ||
      chaos.predecessorMasks.length < chaos.activeStateCount ||
      chaos.emitterStateIndices.length !== emitters.length ||
      de.maps.some((map, j) => map.stateIndex !== j)
    ) {
      throw new RangeError("surface DE carries an invalid graph-state wire");
    }
  }
  for (let j = 0; j < SURFACE_MAX_MAPS; j++) {
    stateCenters[j].set(...de.boundCenter);
    stateRadii[j] = de.boundingRadius;
  }
  de.maps.forEach((map, j) => {
    if (map.stateBoundCenter !== undefined) {
      stateCenters[j].set(...map.stateBoundCenter);
    }
    if (map.stateBoundRadius !== undefined) {
      stateRadii[j] = map.stateBoundRadius;
    }
    const m = map.invM;
    // SurfaceDEMap.invM is ROW-major; Matrix3.set takes row-major arguments
    // and stores column-major internally — exactly the layout the GLSL
    // `mat3 * vec3` product expects, so this is a straight pass-through.
    invM[j].set(m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8]);
    invT[j].set(...map.invT);
    writeSurfacePostSlot(posts, j, map.postInvM, map.postInvT);
    sigmaMin[j] = map.sigmaMin;
    mapColor[j].set(...colors[j]);
    const trap = trapIndices ? trapIndices[j] : 0;
    trapIndex[j] = trap;
    // The fold-variant vec4 carries the trap coordinate in .w so swapping
    // uTrapIndex out keeps the swap uniform-budget neutral.
    foldParams[j].set(map.foldKind, map.foldInvW, map.foldSigma, trap);
    // The map's three AUTHORED lengths plus the post-region sigma; the
    // shader's foldRadiiOf
    // re-derives the branch algebra from them, so this ships
    // resolveFoldRadii's output rather than surfaceFoldRadii's eight
    // combinations.
    foldRadii[j].set(
      map.foldRadii.minR,
      map.foldRadii.fixedR,
      map.foldRadii.wall,
      map.postSigmaMin,
    );
  });
  scheduleMaps.forEach((map, b) => {
    const slot = de.maps.length + b;
    const m = map.invM;
    invM[slot].set(m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8]);
    invT[slot].set(...map.invT);
    // B is affine-only by the document rule: its post slot stays identity.
    writeSurfacePostSlot(posts, slot, null, null);
    sigmaMin[slot] = map.sigmaMin;
    trapIndex[slot] = 0;
    // B is a finite affine plot-stage word: it never inherits A's fold,
    // material, color or trap attribution even in a fold-capable program.
    foldParams[slot].set(SURFACE_FOLD_NONE, 1, map.sigmaMin, 0);
    foldRadii[slot].set(0.5, 1, 1, 1);
  });
  const shapeSlots = new Map<string, number>();
  emitters.forEach((emitter, e) => {
    const slot = de.maps.length + scheduleMaps.length + e;
    const m = emitter.invM;
    invM[slot].set(m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8]);
    invT[slot].set(...emitter.invT);
    // Emitter steps skip the map's own post-affine (the emitter rule): the
    // slot's un-post stays identity.
    writeSurfacePostSlot(posts, slot, null, null);
    sigmaMin[slot] = emitter.sigmaMin;
    const key = JSON.stringify(emitter.shape);
    let shape = shapeSlots.get(key);
    if (shape === undefined) {
      shape = shapeSlots.size;
      shapeSlots.set(key, shape);
    }
    condShape[e] = shape;
    condShade[e] = emitter.shadeIndex;
    condState[e] = chaos?.emitterStateIndices[e] ?? 0;
    mapColor[emitter.shadeIndex].set(...colors[emitter.shadeIndex]);
    trapIndex[emitter.shadeIndex] = trapIndices?.[emitter.shadeIndex] ?? 0;
  });
  for (let group = 0; group < chaosMasks.length; group++) {
    const at = group * 4;
    chaosMasks[group].set(
      chaos?.predecessorMasks[at] ?? 0,
      chaos?.predecessorMasks[at + 1] ?? 0,
      chaos?.predecessorMasks[at + 2] ?? 0,
      chaos?.predecessorMasks[at + 3] ?? 0,
    );
  }
  // The compiled descent pair and its arms (surfaceSystemVariant's doc).
  const {
    wantFolds,
    wantShadeWidth,
    wantLens,
    wantSchedule,
    wantCondensation,
    wantChaos,
    wantHidden,
    wantPost,
    condensationShapes,
    condensationKey,
  } = variant;
  installSurfacePostBlock(material, variant.hasPosts);
  setSurfaceShapeMeshSdf(material, condensationShapes ?? []);
  // The balloon flag is orthogonal session state owned by
  // setSurfaceBalloon — a system swap preserves whatever it last set.
  const balloon = material.defines.SURFACE_BALLOON === 1 ? 1 : 0;
  // The ground plane is likewise orthogonal session state owned by
  // setSurfaceGroundPlane — a system swap preserves it (every variant
  // carries the plane arm: its programs resolve through stripGlslSource,
  // far under the Mesa cliff).
  const plane = material.defines.SURFACE_GROUND_PLANE === 1 ? 1 : 0;
  // Finish and pattern are orthogonal session state owned together by
  // setSurfaceMaterials — a system swap preserves both, so a rebuild here
  // cannot silently drop either independent gate.
  const finish = material.defines.SURFACE_FINISH === 1 ? 1 : 0;
  const pattern = material.defines.SURFACE_PATTERN === 1 ? 1 : 0;
  if (variant.rebuild !== null) {
    material.defines.SURFACE_FOLDS = wantFolds;
    if (wantShadeWidth > 0) {
      material.defines[SURFACE_SHADE_WIDTH_DEFINE] = wantShadeWidth;
    } else {
      delete material.defines[SURFACE_SHADE_WIDTH_DEFINE];
    }
    material.defines.SURFACE_FOLD_LENS = wantLens;
    // A previous escape-time or Mandelbulb session must hand the descent
    // bodies back — its shape trap with them (only the forward arms carry
    // one, so the ESCAPE/BULB flip above always accompanies this).
    material.defines.SURFACE_ESCAPE = 0;
    material.defines.SURFACE_BULB = 0;
    // A previous subject-family session (menger carve, sphairahedron fold)
    // hands its arm back too — these defines must read 0 for every
    // non-subject re-resolve, or a finish or pattern flip here would
    // either drop the subject arm it claims or resolve a clash.
    material.defines.SURFACE_MENGER = 0;
    material.defines.SURFACE_SPHAIRA = 0;
    // A previous sphere-inversion session hands the bodies back too.
    delete material.defines.SURFACE_SPHERE_INVERSION;
    installSphereInversionBlock(material, false);
    if (wantPost) material.defines.SURFACE_POST = 1;
    else delete material.defines.SURFACE_POST;
    material.defines.SURFACE_SHAPE_TRAP = 0;
    delete material.defines.SURFACE_TRAP_GEOMETRY;
    material.defines.SURFACE_CONDENSATION = wantCondensation;
    if (wantChaos) material.defines.SURFACE_CHAOS = 1;
    else delete material.defines.SURFACE_CHAOS;
    if (wantHidden) material.defines.SURFACE_HIDDEN = 1;
    else delete material.defines.SURFACE_HIDDEN;
    if (wantSchedule) material.defines.SURFACE_SCHEDULE = 1;
    else delete material.defines.SURFACE_SCHEDULE;
    (
      material.userData as { surfaceTrapShapeKey?: string | null }
    ).surfaceTrapShapeKey = null;
    (
      material.userData as {
        surfaceCondensationShapeKey?: string | null;
        surfaceCondensationShapes?: ShapeSpec[] | null;
      }
    ).surfaceCondensationShapeKey = condensationKey;
    (
      material.userData as { surfaceCondensationShapes?: ShapeSpec[] | null }
    ).surfaceCondensationShapes = condensationShapes;
    material.defines.SURFACE_GROUND_PLANE = plane;
    material.fragmentShader = surfaceFragmentFor(
      0,
      wantLens,
      balloon,
      plane,
      0,
      finish,
      pattern,
      SURFACE_FRAGMENT,
      null,
      condensationShapes,
      false,
      0,
      wantSchedule,
      wantChaos,
      tiling,
      wantPost,
      material.defines.SURFACE_LIGHTING === 1 ? 1 : 0,
      0, // sphereInversion — handed back above in this rebuild path
      false, // slabCapable
      0, // menger
      0, // sphaira
      wantHidden,
    );
    material.needsUpdate = true;
  }
  u.uMapCount.value = de.maps.length;
  u.uScheduleCount.value = scheduleMaps.length;
  u.uScheduleDepth.value = schedule?.depth ?? 0;
  if (schedule) {
    const scheduleBounds = u.uScheduleBounds.value as THREE.Vector4[];
    const scheduleEscape = u.uScheduleEscapeRadius.value as number[];
    for (let depth = 1; depth <= schedule.depth; depth++) {
      const bound = schedule.bounds[depth];
      scheduleBounds[depth - 1].set(...bound.center, bound.radius);
      scheduleEscape[depth - 1] = bound.escapeRadius;
    }
  }
  u.uCondCount.value = emitters.length;
  u.uCondMapCount.value = de.maps.length + scheduleMaps.length;
  u.uShadeCount.value = shadeCount;
  u.uCondMinDepth.value = Math.min(
    SURFACE_CONDENSATION_GLSL_DEPTH_MAX,
    de.condensation?.depthBand.minDepth ?? 0,
  );
  u.uCondMaxDepth.value = Math.min(
    SURFACE_CONDENSATION_GLSL_DEPTH_MAX,
    de.condensation?.depthBand.maxDepth ?? 0,
  );
  // The kaleidoscope the descent sweeps instead of expanding: three
  // scalars where every extra order used to cost `maps.length` slots.
  u.uSymOrder.value = de.symmetry.order;
  u.uSymPlane.value = SYM_PLANE_CODE[de.symmetry.plane];
  (u.uSymStep.value as THREE.Vector2).set(
    de.symmetry.stepCos,
    de.symmetry.stepSin,
  );
  u.uBoundingRadius.value = de.boundingRadius;
  (u.uBoundCenter.value as THREE.Vector3).set(
    de.boundCenter[0],
    de.boundCenter[1],
    de.boundCenter[2],
  );
  u.uEscapeRadius.value = de.escapeRadius;
  u.uMaxDepth.value = condensationTraversalDepth(de, de.maxDepth);
  u.uStepScale.value = de.stepScale;
  u.uVisibleRadius.value = de.visibleBoundingRadius;
  // The final lens must be RESET when absent — the previous system may
  // have had one, and identity / zero / 1 is the shader's "no lens"
  // encoding. With a FOLD lens the identity encoding is deliberate and
  // load-bearing: the descent cores must run their no-lens arithmetic
  // (the oracle keeps final null whenever foldFinal is set), and the
  // wrapper compiled by SURFACE_FOLD_LENS applies the real lens from
  // uLens* instead.
  const finalM = u.uFinalInvM.value as THREE.Matrix3;
  const finalT = u.uFinalInvT.value as THREE.Vector3;
  if (de.final) {
    const f = de.final.invM;
    finalM.set(f[0], f[1], f[2], f[3], f[4], f[5], f[6], f[7], f[8]);
    finalT.set(...de.final.invT);
    u.uFinalSigmaMin.value = de.final.sigmaMin;
  } else {
    finalM.identity();
    finalT.set(0, 0, 0);
    u.uFinalSigmaMin.value = 1;
  }
  const lensM = u.uLensInvM.value as THREE.Matrix3;
  const lensT = u.uLensInvT.value as THREE.Vector3;
  if (de.foldFinal) {
    const lens = de.foldFinal;
    (u.uLensParams.value as THREE.Vector4).set(
      lens.foldKind,
      lens.invW,
      lens.absW,
      lens.sigmaMin,
    );
    const m = lens.invM;
    lensM.set(m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8]);
    lensT.set(...lens.invT);
    (u.uLensRadii.value as THREE.Vector4).set(
      swirlRadius ?? lens.foldRadii.minR,
      swirlLipschitz ?? lens.foldRadii.fixedR,
      lens.foldKind === SURFACE_LENS_SWIRL ? 0 : lens.foldRadii.wall,
      lens.postSigmaMin,
    );
  } else {
    (u.uLensParams.value as THREE.Vector4).set(0, 1, 1, 1);
    lensM.identity();
    lensT.set(0, 0, 0);
    // Reset to the CLASSIC set, not to zero: the no-lens encoding has to be
    // a fold this arithmetic could actually run, and 0 would divide by it.
    (u.uLensRadii.value as THREE.Vector4).set(0.5, 1, 1, 1);
  }
}

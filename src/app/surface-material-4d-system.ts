/**
 * Packing a SurfaceDE4 into a 4D material, installing its variant, and the
 * in-place retarget that never relinks.
 */
import { IDENTITY4, mapBuffers } from "./surface-material-4d";
import type { ResolvedTiling } from "../fractal/tiling";
import { SURFACE4_MAX_MAPS } from "./surface-system-program-4d";
import { SURFACE_CONDENSATION_GLSL_DEPTH_MAX } from "./surface-material-limits";
import {
  SURFACE_LENS_SWIRL,
  validatedSwirlLensLipschitz,
  validatedSwirlLensRadius,
} from "../fractal/swirl-lens";
import type { ShapeSpec } from "../fractal/types";
import type { SurfaceDE4 } from "../fractal/surface-de-state-4d";
import { radiusBandInvRange } from "../fractal/surface-de-4d";
import type * as THREE from "three";
import type { Vec3 } from "../fractal/vec";
import { condensationTraversalDepth } from "../fractal/condensation-de";
import { installSurfaceOpacityStates } from "./surface-material-present";
import { installSurfaceTiling } from "./surface-material-tiling-install";
import {
  material4SlabCapable,
  surface4SystemVariant,
} from "./surface-material-4d-rebuild";
import { setSurfaceShapeMeshSdf } from "./surface-material-textures";
import { surface4FragmentFor } from "./surface-material-4d-assembler";

/**
 * {@link setSurfaceSystem4}'s in-place retarget for a continuous-motion
 * block — the 3D `retargetSurfaceSystem`, one dimension up: exactly the
 * install when `de` keeps the installed program, else the reason it would
 * not, with the material untouched ({@link surface4SystemVariant} decides
 * for both).
 */
export function retargetSurfaceSystem4(
  material: THREE.ShaderMaterial,
  de: SurfaceDE4,
  colors: Vec3[],
  trapIndices?: number[],
  tiling: ResolvedTiling | null = null,
): string | null {
  const refused = surface4SystemVariant(material, de, tiling).rebuild;
  if (refused !== null) return refused;
  setSurfaceSystem4(material, de, colors, trapIndices, tiling);
  return null;
}

/** Which physical slots the next 4D frame hides at the root: the `y` lane of
 * the map block's trap member, re-uploaded with the block on every draw. */
export function setSurfaceRootHidden4(
  material: THREE.ShaderMaterial,
  hidden: readonly boolean[],
): void {
  const maps = mapBuffers.get(material);
  if (!maps) return;
  for (let slot = 0; slot < SURFACE4_MAX_MAPS; slot++)
    maps.trap[slot * 4 + 1] = hidden[slot] === true ? 1 : 0;
}

/** Pack a {@link SurfaceDE4} + per-slot shading inputs into the material's
 * uniforms. `colors[j]` is the sRGB color for shade slot j: recursive maps
 * first, then one slot per unique condensation emitter. `trapIndices`
 * remains recursive-map keyed.
 * `trapIndices` is optional for callers that predate the color sources:
 * omitting it zero-fills the live slots — an explicit reset, like the final
 * lens, so a previous system's traps never leak. Slots past the live count
 * keep stale values by design — `uMapCount` guards every shader loop.
 * Symmetry-expanded emitter inverses append after the map prefix in the same
 * std140 arrays while uMapCount remains recursive. Throws when either total
 * record or unique shade count exceeds the fixed 24-slot wire. */
export function setSurfaceSystem4(
  material: THREE.ShaderMaterial,
  de: SurfaceDE4,
  colors: Vec3[],
  trapIndices?: number[],
  tiling: ResolvedTiling | null = null,
): void {
  const lens = de.foldFinal;
  if (lens && lens.foldKind !== SURFACE_LENS_SWIRL) {
    throw new RangeError("4D fold-final lenses require the compute renderer");
  }
  const lensRadius = lens ? validatedSwirlLensRadius(lens.swirlRadius) : 0;
  const lensLipschitz = lens
    ? validatedSwirlLensLipschitz(lens.swirlRadius, lens.swirlLipschitz)
    : 1;
  const schedule = de.schedule && de.schedule.depth > 0 ? de.schedule : null;
  const scheduleMaps = schedule?.maps ?? [];
  const emitters = de.condensation?.emitters ?? [];
  const recordCount = de.maps.length + scheduleMaps.length + emitters.length;
  const shadeCount = emitters.reduce(
    (count, emitter) => Math.max(count, emitter.shadeIndex + 1),
    de.maps.length,
  );
  if (recordCount > SURFACE4_MAX_MAPS) {
    throw new RangeError(
      `surface DE has ${de.maps.length} maps + ${scheduleMaps.length} schedule maps + ${emitters.length} condensation records, but the material carries at most ${SURFACE4_MAX_MAPS}`,
    );
  }
  if (shadeCount > SURFACE4_MAX_MAPS) {
    throw new RangeError(
      `surface DE needs ${shadeCount} unique shade slots, but the material carries at most ${SURFACE4_MAX_MAPS}`,
    );
  }
  if (colors.length < shadeCount) {
    throw new RangeError(
      `surface DE needs ${shadeCount} map/emitter colors, but received ${colors.length}`,
    );
  }
  // Decide the variant BEFORE the tiling installs over the key it reads.
  const variant = surface4SystemVariant(material, de, tiling);
  installSurfaceTiling(material, tiling, true, de.visibleBoundingRadius);
  const maps = mapBuffers.get(material);
  if (!maps) {
    throw new TypeError(
      "surface material 4D has no map block — build it with createSurfaceMaterial4",
    );
  }
  const u = material.uniforms;
  // System upload precedes the new view upload. A previous affine session's
  // slab is dormant state, so installing the point-only lens clears it;
  // setSurfaceView4 still refuses a new nonzero slab request explicitly.
  if (lens) u.uSliceHalfW.value = 0;
  const chaos = de.chaos ?? null;
  if (chaos) {
    if (
      chaos.activeStateCount !== shadeCount ||
      chaos.activeStateCount > SURFACE4_MAX_MAPS ||
      chaos.predecessorMasks.length < chaos.activeStateCount ||
      chaos.emitterStateIndices.length !== emitters.length ||
      de.maps.some((map, j) => map.stateIndex !== j)
    ) {
      throw new RangeError("surface DE carries an invalid graph-state wire");
    }
  }
  de.maps.forEach((map, j) => {
    const m = map.invM;
    // SurfaceDE4Map.invM is ROW-major (m[row * 4 + col]); a std140 mat4 is
    // four COLUMN vec4s, which is also what the GLSL `mat4 * vec4` product
    // expects — so the write transposes: column c, row r lands at
    // c * 4 + r. These are the same 16 numbers in the same order the old
    // THREE.Matrix4 path uploaded (Matrix4.set takes row-major arguments and
    // stores column-major internally).
    const base = j * 16;
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        maps.invM[base + c * 4 + r] = m[r * 4 + c];
      }
    }
    maps.invT.set(map.invT, j * 4);
    // The map's own post inverse, COLUMN-major like invM; identity/zero
    // when the map authors none (the value-exact "no post" apply).
    if (map.postInvM !== null && map.postInvT !== null) {
      const pm = map.postInvM;
      for (let c = 0; c < 4; c++) {
        for (let r = 0; r < 4; r++) {
          maps.invPostM[base + c * 4 + r] = pm[r * 4 + c];
        }
      }
      maps.invPostT.set(map.postInvT, j * 4);
    } else {
      maps.invPostM.set(IDENTITY4, base);
      maps.invPostT.fill(0, j * 4, j * 4 + 4);
    }
    // Lane w of the color slot, not an array of its own: see the std140
    // block's member list in SURFACE4_FRAGMENT.
    maps.colorSigma.set(colors[j], j * 4);
    maps.colorSigma[j * 4 + 3] = map.sigmaMin;
    maps.trap[j * 4] = trapIndices ? trapIndices[j] : 0;
  });
  scheduleMaps.forEach((map, b) => {
    const slot = de.maps.length + b;
    const base = slot * 16;
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        maps.invM[base + c * 4 + r] = map.invM[r * 4 + c];
      }
    }
    maps.invT.set(map.invT, slot * 4);
    // B is affine-only by the document rule: its post slot stays identity.
    maps.invPostM.set(IDENTITY4, base);
    maps.invPostT.fill(0, slot * 4, slot * 4 + 4);
    maps.colorSigma.fill(0, slot * 4, slot * 4 + 3);
    maps.colorSigma[slot * 4 + 3] = map.sigmaMin;
    maps.trap.fill(0, slot * 4, slot * 4 + 4);
  });
  const condShape = u.uCondShape.value as number[];
  const condShade = u.uCondShade.value as number[];
  const condState = u.uCondState.value as number[];
  const shapeSlots = new Map<string, number>();
  emitters.forEach((emitter, e) => {
    const slot = de.maps.length + scheduleMaps.length + e;
    const base = slot * 16;
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        maps.invM[base + c * 4 + r] = emitter.invM[r * 4 + c];
      }
    }
    maps.invT.set(emitter.invT, slot * 4);
    // Emitter steps skip the map's own post-affine (the emitter rule): the
    // slot's un-post stays identity.
    maps.invPostM.set(IDENTITY4, base);
    maps.invPostT.fill(0, slot * 4, slot * 4 + 4);
    maps.colorSigma[slot * 4 + 3] = emitter.sigmaMin;
    const key = JSON.stringify(emitter.shape);
    let shape = shapeSlots.get(key);
    if (shape === undefined) {
      shape = shapeSlots.size;
      shapeSlots.set(key, shape);
    }
    condShape[e] = shape;
    condShade[e] = emitter.shadeIndex;
    condState[e] = chaos?.emitterStateIndices[e] ?? 0;
    maps.colorSigma.set(colors[emitter.shadeIndex], emitter.shadeIndex * 4);
    maps.trap[emitter.shadeIndex * 4] = trapIndices?.[emitter.shadeIndex] ?? 0;
  });
  setSurfaceRootHidden4(material, installSurfaceOpacityStates(material, de));
  const chaosMasks = u.uChaosPredecessorMasks.value as THREE.Vector4[];
  for (let group = 0; group < chaosMasks.length; group++) {
    const at = group * 4;
    chaosMasks[group].set(
      chaos?.predecessorMasks[at] ?? 0,
      chaos?.predecessorMasks[at + 1] ?? 0,
      chaos?.predecessorMasks[at + 2] ?? 0,
      chaos?.predecessorMasks[at + 3] ?? 0,
    );
  }
  u.uMapCount.value = de.maps.length;
  u.uScheduleCount.value = scheduleMaps.length;
  u.uScheduleDepth.value = schedule?.depth ?? 0;
  if (schedule) {
    const scheduleBounds = u.uScheduleBounds.value as THREE.Vector2[];
    for (let depth = 1; depth <= schedule.depth; depth++) {
      const bound = schedule.bounds[depth];
      scheduleBounds[depth - 1].set(bound.radius, bound.escapeRadius);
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
  // The compiled arms and the wall split's gate (surface4SystemVariant).
  const {
    condensationShapes,
    condensationKey,
    wantCondensation,
    wantSchedule,
    wantChaos,
    wantHidden,
    wantSwirlLens,
    slabCapable,
  } = variant;
  setSurfaceShapeMeshSdf(material, condensationShapes ?? []);
  const data = material.userData as {
    surfaceCondensationShapeKey4?: string | null;
    surfaceCondensationShapes4?: ShapeSpec[] | null;
    surface4SlabCapable?: boolean;
  };
  if (variant.rebuild !== null) {
    material.defines.SURFACE4_CONDENSATION = wantCondensation;
    if (wantChaos) material.defines.SURFACE4_CHAOS = 1;
    else delete material.defines.SURFACE4_CHAOS;
    if (wantHidden) material.defines.SURFACE4_HIDDEN = 1;
    else delete material.defines.SURFACE4_HIDDEN;
    if (wantSchedule) material.defines.SURFACE4_SCHEDULE = 1;
    else delete material.defines.SURFACE4_SCHEDULE;
    if (wantSwirlLens) material.defines.SURFACE4_SWIRL_LENS = 1;
    else delete material.defines.SURFACE4_SWIRL_LENS;
    data.surfaceCondensationShapeKey4 = condensationKey;
    data.surfaceCondensationShapes4 = condensationShapes;
    data.surface4SlabCapable = slabCapable;
    material.fragmentShader = surface4FragmentFor(
      material.defines.SURFACE4_BALLOON === 1 ? 1 : 0,
      material.defines.SURFACE4_GROUND_PLANE === 1 ? 1 : 0,
      material.defines.SURFACE4_FINISH === 1 ? 1 : 0,
      material.defines.SURFACE4_PATTERN === 1 ? 1 : 0,
      condensationShapes,
      wantSchedule,
      wantChaos,
      tiling,
      wantSwirlLens,
      material.defines.SURFACE_LIGHTING === 1 ? 1 : 0,
      material4SlabCapable(material),
      wantHidden,
    );
    material.needsUpdate = true;
  }
  // The kaleidoscope sweep: always written, like the lens reset below —
  // order 1 (whose matrix the sweep never reads) is the "no kaleidoscope"
  // encoding, so a previous system's sectors never leak. Matrix4.set takes
  // row-major arguments and stores column-major internally, exactly the
  // uFinalInvM convention above.
  u.uSymOrder.value = de.symmetry.order;
  const sb = de.symmetry.stepBack;
  (u.uSymStepBack.value as THREE.Matrix4).set(
    sb[0],
    sb[1],
    sb[2],
    sb[3],
    sb[4],
    sb[5],
    sb[6],
    sb[7],
    sb[8],
    sb[9],
    sb[10],
    sb[11],
    sb[12],
    sb[13],
    sb[14],
    sb[15],
  );
  u.uBoundingRadius.value = de.boundingRadius;
  u.uEscapeRadius.value = de.escapeRadius;
  // Per-state local frames, slot j == state j (the graph-state wire check
  // above). Slots without per-component bounds keep the origin ball.
  const stateCenters4 = u.uStateCenter.value as THREE.Vector4[];
  const stateRadii4 = u.uStateRadius.value as number[];
  for (let j = 0; j < SURFACE4_MAX_MAPS; j++) {
    stateCenters4[j].set(0, 0, 0, 0);
    stateRadii4[j] = de.boundingRadius;
  }
  de.maps.forEach((map, j) => {
    if (map.stateBoundCenter !== undefined) {
      stateCenters4[j].set(...map.stateBoundCenter);
    }
    if (map.stateBoundRadius !== undefined) {
      stateRadii4[j] = map.stateBoundRadius;
    }
  });
  u.uMaxDepth.value = condensationTraversalDepth(de, de.maxDepth);
  u.uStepScale.value = de.stepScale;
  u.uVisibleRadius.value = de.visibleBoundingRadius;
  // Radius-ramp band: minD + 1/range via the core's ONE inverse-range
  // definition, shared with the WGSL packer so the two tracers map the band
  // identically.
  const band = de.radiusBand;
  (u.uRadiusCenter4.value as THREE.Vector4).set(
    band.center[0],
    band.center[1],
    band.center[2],
    band.center[3],
  );
  u.uRadiusMinD.value = band.minD;
  u.uRadiusInvRange.value = radiusBandInvRange(band);
  // The final lens must be RESET when absent — the previous system may have
  // had one, and identity / zero / 1 is the shader's "no lens" encoding.
  const finalM = u.uFinalInvM.value as THREE.Matrix4;
  const finalT = u.uFinalInvT.value as THREE.Vector4;
  const lensM = u.uLensInvM.value as THREE.Matrix4;
  const lensT = u.uLensInvT.value as THREE.Vector4;
  const lensPostM = u.uLensPostInvM.value as THREE.Matrix4;
  const lensPostT = u.uLensPostInvT.value as THREE.Vector4;
  if (lens) {
    (u.uLensParams.value as THREE.Vector4).set(
      lens.foldKind,
      lens.invW,
      lens.absW,
      lens.sigmaMin,
    );
    lensM.fromArray(lens.invM).transpose();
    lensT.set(...lens.invT);
    if (lens.postInvM && lens.postInvT) {
      lensPostM.fromArray(lens.postInvM).transpose();
      lensPostT.set(...lens.postInvT);
    } else {
      lensPostM.identity();
      lensPostT.set(0, 0, 0, 0);
    }
  } else {
    (u.uLensParams.value as THREE.Vector4).set(0, 1, 1, 1);
    lensM.identity();
    lensT.set(0, 0, 0, 0);
    lensPostM.identity();
    lensPostT.set(0, 0, 0, 0);
  }
  u.uLensRadius.value = lensRadius;
  u.uLensLipschitz.value = lensLipschitz;
  if (de.final) {
    const f = de.final.invM;
    finalM.set(
      f[0],
      f[1],
      f[2],
      f[3],
      f[4],
      f[5],
      f[6],
      f[7],
      f[8],
      f[9],
      f[10],
      f[11],
      f[12],
      f[13],
      f[14],
      f[15],
    );
    finalT.set(...de.final.invT);
    u.uFinalSigmaMin.value = de.final.sigmaMin;
  } else {
    finalM.identity();
    finalT.set(0, 0, 0, 0);
    u.uFinalSigmaMin.value = 1;
  }
}

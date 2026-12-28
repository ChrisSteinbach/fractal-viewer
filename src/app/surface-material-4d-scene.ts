/**
 * The 4D view (rotor and slice) and the scene arms layered over the
 * installed system: balloon, ground plane, materials and lighting.
 */
import {
  CLASSIC_MATERIAL_LANES,
  mapBuffers,
} from "./surface-material-4d-create";
import { SURFACE4_MAX_MAPS } from "./surface-system-program-4d";
import {
  type SurfaceBalloonSpec,
  type SurfaceGroundPlaneSpec,
  packSurfacePentagridUniforms,
} from "./surface-material-scene";
import type { SurfaceLighting } from "../fractal/surface-lighting";
import {
  type SurfaceMaterialSlots,
  surfaceMaterialLanes,
} from "../fractal/surface-material-wire";
import type * as THREE from "three";
import { installSurfaceLightingUniforms } from "./surface-lighting-material";
import { isResolvedLatticeTiling } from "../fractal/tiling";
import {
  material4SlabCapable,
  materialCondensationSpecs4,
} from "./surface-material-4d-rebuild";
import { materialSurfaceTiling } from "./surface-material-tiling-install";
import { surface4FragmentFor } from "./surface-material-4d-assembler";

/** Push the current 4D view — world rotor + marched w-slice — into the
 * material's uniforms. NEW: 3D has no view uniforms, because there is
 * nothing to un-rotate — its query is already in the attractor's frame.
 * `rotor` is the ROW-MAJOR world rotor matrix exactly as
 * `four-d-view.ts`'s `matrix()` produces and `scene.ts`'s `setRot4`
 * consumes — it rotates attractor space INTO view space (the cloud shader
 * computes `uRot4 * position`). The tracer needs the opposite direction,
 * view space back into the attractor frame, and a rotation matrix's
 * inverse is exactly its transpose — so `uInvRotor` is set from the SAME
 * 16 numbers with rows and columns swapped (a column-reordered
 * `Matrix4.set`, since `set` itself always fills row-major). `w0` is the
 * marched slice's w-coordinate, uploaded verbatim, and `sliceHalfW` its
 * HALF-THICKNESS in the same units and the same frame: 0 marches the
 * zero-thickness hyperplane this tracer shipped with, value for value, and
 * anything above turns every descent query into the segment the slab cuts
 * over its point (see `uSliceHalfW`'s declaration). Both ride the same
 * call because they describe one hyperslab and `scene.ts` derives them
 * from one slider position. No dirty-check here: like
 * {@link setSurfaceSystem4}, this is a
 * pure packer — `scene.ts` owns render-needed bookkeeping. */
export function setSurfaceView4(
  material: THREE.ShaderMaterial,
  rotor: number[],
  w0: number,
  sliceHalfW: number,
): void {
  if (sliceHalfW > 0) {
    if (material.defines.SURFACE4_SWIRL_LENS === 1) {
      throw new RangeError("A swirl final lens cannot carry a nonzero 4D slab");
    }
    const tiling = materialSurfaceTiling(material, true);
    if (tiling && isResolvedLatticeTiling(tiling)) {
      throw new RangeError(
        "Lattice Space tiling cannot compose with a 4D slab: the affine-A1 " +
          "product's walls need their own crossing enumeration and bounded " +
          "work",
      );
    }
    if (material.defines.SURFACE4_CONDENSATION === 1) {
      throw new RangeError(
        "A condensation shape cannot carry a nonzero 4D slab: its carried " +
          "solid needs its own segment evaluator",
      );
    }
    // A finite reflection group with a segment-exact fold set composes:
    // the compiled program is the composed wall split, which answers the
    // slab soundly. Anything else that somehow reached here with a live
    // slab still meets the compiled guard's conservative 0.
  }
  const u = material.uniforms;
  const invRotor = u.uInvRotor.value as THREE.Matrix4;
  invRotor.set(
    rotor[0],
    rotor[4],
    rotor[8],
    rotor[12],
    rotor[1],
    rotor[5],
    rotor[9],
    rotor[13],
    rotor[2],
    rotor[6],
    rotor[10],
    rotor[14],
    rotor[3],
    rotor[7],
    rotor[11],
    rotor[15],
  );
  u.uW0.value = w0;
  u.uSliceHalfW.value = sliceHalfW;
}

/**
 * Enable (`spec`) or disable (`null`) the balloon inverted-union wrapper
 * (the 4D half of the 3D balloon arm): the scene becomes `min(DE(p),
 * (|p−c|/rho) · DE(I(p)))` over this tracer's beam descent, mirroring
 * `fractal/balloon-de.ts`'s `estimateBalloonDistance`.
 *
 * The payload is the 3D {@link SurfaceBalloonSpec}, IMPORTED rather than
 * restated: `I` is a plain 3D inversion of the marched point (the module
 * doc's slice-then-invert decision), so `center`, `rho`, `R` and `far` mean
 * exactly what they mean one dimension down, and a second copy of that
 * vocabulary is how one renderer starts drawing a different shell from the
 * same document. What the CALLER owes 4D is the ball those numbers come
 * from: the ORIGIN and the FULL 4D visible radius, not a probe-fit centre
 * (there is none in 4D) and not the slice-adjusted radius (which would move
 * the shell under the slice slider) — see the module doc.
 *
 * Flipping the flag reassembles the fragment source through
 * {@link surface4FragmentFor}; a call that changes only the uniforms — the
 * radius slider's per-drag-tick path — never touches the shader. The
 * balloon is SENIOR to the ground plane: turning it on drops the plane arm
 * here (no horizon inside the shell), and the caller re-asserts its stored
 * floor intent after the toggle, exactly as 3D's does.
 */
export function setSurface4Balloon(
  material: THREE.ShaderMaterial,
  spec: SurfaceBalloonSpec | null,
): void {
  const tiling = materialSurfaceTiling(material, true);
  if (spec && tiling && isResolvedLatticeTiling(tiling)) {
    throw new RangeError(
      "Lattice tiling cannot compose with balloon: the infinite set has no finite enclosing ball for inversion",
    );
  }
  const u = material.uniforms;
  const center = u.uBalloonCenter.value as THREE.Vector3;
  if (spec) {
    center.set(...spec.center);
    u.uBalloonR.value = spec.R;
    u.uBalloonRho.value = spec.rho;
    u.uBalloonFar.value = spec.far;
  } else {
    // Zeros are fine while the arm is off (the compiled program has no
    // balloon code to read them) — except rho, whose 1 keeps even a stray
    // enabled read divide-by-zero-free, matching createSurfaceMaterial4's
    // inert defaults.
    center.set(0, 0, 0);
    u.uBalloonR.value = 0;
    u.uBalloonRho.value = 1;
    u.uBalloonFar.value = 0;
  }
  const want = spec ? 1 : 0;
  if (material.defines.SURFACE4_BALLOON !== want) {
    const plane =
      want === 1 ? 0 : material.defines.SURFACE4_GROUND_PLANE === 1 ? 1 : 0;
    material.defines.SURFACE4_BALLOON = want;
    material.defines.SURFACE4_GROUND_PLANE = plane;
    // The finish is orthogonal state its own setter owns — preserved
    // through the rebuild, as in 3D.
    material.fragmentShader = surface4FragmentFor(
      want,
      plane,
      material.defines.SURFACE4_FINISH === 1 ? 1 : 0,
      material.defines.SURFACE4_PATTERN === 1 ? 1 : 0,
      materialCondensationSpecs4(material),
      material.defines.SURFACE4_SCHEDULE === 1 ? 1 : 0,
      material.defines.SURFACE4_CHAOS === 1 ? 1 : 0,
      tiling,
      material.defines.SURFACE4_SWIRL_LENS === 1 ? 1 : 0,
      material.defines.SURFACE_LIGHTING === 1 ? 1 : 0,
      material4SlabCapable(material),
      material.defines.SURFACE4_HIDDEN === 1 ? 1 : 0,
    );
    material.needsUpdate = true;
  }
}

/**
 * Enable (`spec`) or disable (`null`) the ground plane (the 4D half of the
 * 3D floor arm): an infinite one-sided floor below the session ball that
 * rays MISSING the fractal intersect analytically and shade with the hit
 * path's penumbra shadow + AO + fog, fading radially into the backdrop.
 * Budget-EXHAUSTED rays never reach it — their geometry is unresolved, so
 * they stay backdrop (the WGSL march kernel's status split, which the 4D
 * `main()` grew for this arm).
 *
 * The payload is the 3D {@link SurfaceGroundPlaneSpec}, imported for the
 * same reason the balloon's is: the floor lives in the sliced 3D world
 * space, so every quantity in it is dimension-free. Flipping the flag
 * reassembles the source through {@link surface4FragmentFor}, which strips
 * comments and indentation from every plane variant.
 *
 * THROWS if asked to enable over the balloon — there is no horizon inside
 * the shell — and it throws BEFORE any state moves, so a caller that gets
 * the gate wrong is left with the material it had rather than a define and
 * a shader that disagree.
 */
export function setSurface4GroundPlane(
  material: THREE.ShaderMaterial,
  spec: SurfaceGroundPlaneSpec | null,
): void {
  const want = spec ? 1 : 0;
  // Assembled first, and only when the arm actually moves: this is where
  // the plane-over-balloon refusal lives (surfaceFragmentFor's own
  // RangeError), and nothing below it may run if it fires.
  const fragment =
    material.defines.SURFACE4_GROUND_PLANE === want
      ? null
      : surface4FragmentFor(
          material.defines.SURFACE4_BALLOON === 1 ? 1 : 0,
          want,
          material.defines.SURFACE4_FINISH === 1 ? 1 : 0,
          material.defines.SURFACE4_PATTERN === 1 ? 1 : 0,
          materialCondensationSpecs4(material),
          material.defines.SURFACE4_SCHEDULE === 1 ? 1 : 0,
          material.defines.SURFACE4_CHAOS === 1 ? 1 : 0,
          materialSurfaceTiling(material, true),
          material.defines.SURFACE4_SWIRL_LENS === 1 ? 1 : 0,
          material.defines.SURFACE_LIGHTING === 1 ? 1 : 0,
          material4SlabCapable(material),
          material.defines.SURFACE4_HIDDEN === 1 ? 1 : 0,
        );
  const u = material.uniforms;
  if (spec) {
    u.uGroundY.value = spec.y;
    u.uGroundFadeStart.value = spec.fadeStart;
    u.uGroundFadeEnd.value = spec.fadeEnd;
    u.uGroundBallR.value = spec.ballRadius;
    (u.uGroundBallC.value as THREE.Vector3).set(...spec.ballCenter);
    (u.uGroundAlbedo.value as THREE.Vector3).set(...spec.albedo);
    u.uGroundPattern.value = spec.pattern ?? 0;
    u.uGroundTileScale.value = spec.tileScale ?? 0.64;
    u.uGroundEmission.value = spec.emission ?? 0;
    packSurfacePentagridUniforms(material, spec);
  } else {
    // Zeros are fine while the arm is off — except the ball radius, whose
    // 1 keeps even a stray enabled read divide-by-zero-free, matching
    // createSurfaceMaterial4's inert defaults.
    u.uGroundY.value = 0;
    u.uGroundFadeStart.value = 0;
    u.uGroundFadeEnd.value = 0;
    u.uGroundBallR.value = 1;
    (u.uGroundBallC.value as THREE.Vector3).set(0, 0, 0);
    (u.uGroundAlbedo.value as THREE.Vector3).set(1, 1, 1);
    u.uGroundPattern.value = 0;
    u.uGroundTileScale.value = 0.64;
    u.uGroundEmission.value = 0;
    packSurfacePentagridUniforms(material, null);
  }
  if (fragment !== null) {
    material.defines.SURFACE4_GROUND_PLANE = want;
    material.fragmentShader = fragment;
    material.needsUpdate = true;
  }
}

/**
 * Install the unified per-map A/B material wire, keyed exactly as
 * `setSurfaceSystem4`'s `colors[j]`, or clear it with `null`. The 3D
 * `setSurfaceMaterials` contract one dimension up: THE CALLER OWNS THE
 * BYTE-IDENTITY GATE and passes `null` for classic+none. A patterned wire
 * carries its one per-DE calibration quartet; finish and pattern compile
 * independently, so pattern-only retains the fixed lighting formula.
 *
 * The lanes land in the std140 block's two trailing members — written
 * through the group's backing arrays like every other per-map quantity,
 * every slot on every call (listed ones to their lanes, the rest and all
 * of them on `null` back to the CLASSIC lanes), so no previous system's
 * material can leak into an unfilled slot. The block members exist whether
 * or not either arm is compiled (see the block and group comments), so
 * writing them never touches the layout; only a define flip reassembles
 * the source, through {@link surface4FragmentFor} with the material's
 * CURRENT scene arms — a session-set-scale rebuild, and a lanes-only call
 * (a finish or pattern slider's per-drag tick) never touches the shader. Throws past
 * {@link SURFACE4_MAX_MAPS} slots.
 */
export function setSurface4Materials(
  material: THREE.ShaderMaterial,
  materials: SurfaceMaterialSlots | null,
): void {
  if (materials && materials.slots.length > SURFACE4_MAX_MAPS) {
    throw new RangeError(
      `${materials.slots.length} surface materials, but the material carries at most ${SURFACE4_MAX_MAPS}`,
    );
  }
  const maps = mapBuffers.get(material);
  if (!maps) {
    throw new TypeError(
      "surface material 4D has no map block — build it with createSurfaceMaterial4",
    );
  }
  for (let j = 0; j < SURFACE4_MAX_MAPS; j++) {
    const lanes =
      materials && j < materials.slots.length
        ? surfaceMaterialLanes(materials.slots[j])
        : CLASSIC_MATERIAL_LANES;
    maps.finishA.set(lanes.a, j * 4);
    maps.finishB.set(lanes.b, j * 4);
  }
  const calibration = material.uniforms.uPatternCalibration
    .value as THREE.Vector4;
  if (materials?.pattern) {
    const c = materials.patternCalibration;
    calibration.set(c.ringsLow, c.ringsInvSpan, c.sheetsLow, c.sheetsInvSpan);
  } else {
    calibration.set(0, 0, 0, 0);
  }
  const wantFinish = materials?.finish ? 1 : 0;
  const wantPattern = materials?.pattern ? 1 : 0;
  const currentPattern = material.defines.SURFACE4_PATTERN === 1 ? 1 : 0;
  if (
    material.defines.SURFACE4_FINISH !== wantFinish ||
    currentPattern !== wantPattern
  ) {
    material.defines.SURFACE4_FINISH = wantFinish;
    if (wantPattern) material.defines.SURFACE4_PATTERN = 1;
    else delete material.defines.SURFACE4_PATTERN;
    material.fragmentShader = surface4FragmentFor(
      material.defines.SURFACE4_BALLOON === 1 ? 1 : 0,
      material.defines.SURFACE4_GROUND_PLANE === 1 ? 1 : 0,
      wantFinish,
      wantPattern,
      materialCondensationSpecs4(material),
      material.defines.SURFACE4_SCHEDULE === 1 ? 1 : 0,
      material.defines.SURFACE4_CHAOS === 1 ? 1 : 0,
      materialSurfaceTiling(material, true),
      material.defines.SURFACE4_SWIRL_LENS === 1 ? 1 : 0,
      material.defines.SURFACE_LIGHTING === 1 ? 1 : 0,
      material4SlabCapable(material),
      material.defines.SURFACE4_HIDDEN === 1 ? 1 : 0,
    );
    material.needsUpdate = true;
  }
}

/** The displayed slice shares the 3D rig and uniform layout. */
export function setSurface4Lighting(
  material: THREE.ShaderMaterial,
  lighting: SurfaceLighting | undefined,
): void {
  installSurfaceLightingUniforms(material, lighting);
  const enabled = lighting !== undefined;
  if ((material.defines.SURFACE_LIGHTING === 1) === enabled) return;
  if (enabled) material.defines.SURFACE_LIGHTING = 1;
  else delete material.defines.SURFACE_LIGHTING;
  material.fragmentShader = surface4FragmentFor(
    material.defines.SURFACE4_BALLOON === 1 ? 1 : 0,
    material.defines.SURFACE4_GROUND_PLANE === 1 ? 1 : 0,
    material.defines.SURFACE4_FINISH === 1 ? 1 : 0,
    material.defines.SURFACE4_PATTERN === 1 ? 1 : 0,
    materialCondensationSpecs4(material),
    material.defines.SURFACE4_SCHEDULE === 1 ? 1 : 0,
    material.defines.SURFACE4_CHAOS === 1 ? 1 : 0,
    materialSurfaceTiling(material, true),
    material.defines.SURFACE4_SWIRL_LENS === 1 ? 1 : 0,
    enabled ? 1 : 0,
    material4SlabCapable(material),
    material.defines.SURFACE4_HIDDEN === 1 ? 1 : 0,
  );
  material.needsUpdate = true;
}

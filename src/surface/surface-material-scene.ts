/**
 * The scene arms layered over whatever system is installed: balloon,
 * ground plane, per-map materials and authored lighting. Each reassembles
 * the program only when its define flips.
 */
import { CLASSIC_MATERIAL_LANES } from "./surface-material";
import {
  DEFAULT_FLOOR_PENTAGRID,
  type FloorPentagrid,
  packFloorPentagridUniforms,
  pentagridDerived,
} from "../look/pentagrid-floor";
import { SURFACE_MAX_MAPS } from "./surface-system-program";
import type { SurfaceLighting } from "../look/surface-lighting";
import {
  type SurfaceMaterialSlots,
  surfaceMaterialLanes,
} from "../distance/surface-material-wire";
import type * as THREE from "three";
import type { Vec3 } from "../shape/vec";
import { installSurfaceLightingUniforms } from "./surface-lighting-material";
import { isResolvedLatticeTiling } from "../shape/tiling";
import {
  materialCondensationSpecs,
  materialTrapGeometry,
  materialTrapSpec,
} from "./surface-material-shape-install";
import { materialSurfaceTiling } from "./surface-material-tiling-install";
import { surfaceFragmentFor } from "./surface-material-assembler";

export interface SurfaceBalloonSpec {
  /** The DE ball's center (balloon-ball.ts's balloonBall). */
  center: Vec3;
  /** MARGINED radius — buildBalloon's divisor
   * (`ball.radius * BALLOON_RHO_MARGIN`). */
  rho: number;
  /** Balloon radius R, in world units (`rMult * ball.radius`). */
  R: number;
  /** March far cap: `BALLOON_FAR_CAP_RHO * raw ball radius`. */
  far: number;
}

/**
 * Enable (`spec`) or disable (`null`) the balloon inverted-union wrapper:
 * the scene becomes `min(DE(p), (|p-c|/rho) * DE(I(p)))` over whichever
 * variant is compiled — affine, folds, fold lens or escape — mirroring
 * distance/balloon-de.ts's `estimateBalloonDistance`. Flipping the flag
 * reassembles the fragment source through {@link surfaceFragmentFor} with
 * the material's CURRENT escape/lens flags (a session-set-scale program
 * rebuild, like the other variant defines); a call that changes only the
 * uniforms — the radius slider's per-drag-tick path — never touches the
 * shader.
 */
export function setSurfaceBalloon(
  material: THREE.ShaderMaterial,
  spec: SurfaceBalloonSpec | null,
): void {
  const tiling = materialSurfaceTiling(material);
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
    // Zeros are fine while the define is off (the compiled program has no
    // balloon code to read them) — except rho, whose 1 keeps even a stray
    // enabled read divide-by-zero-free, matching createSurfaceMaterial's
    // inert defaults.
    center.set(0, 0, 0);
    u.uBalloonR.value = 0;
    u.uBalloonRho.value = 1;
    u.uBalloonFar.value = 0;
  }
  const want = spec ? 1 : 0;
  if (material.defines.SURFACE_BALLOON !== want) {
    // Balloon and ground plane never compile together — the enclosing
    // shell has no horizon for a floor to sit on — and the balloon is
    // senior: turning it on drops the plane define here, and the scene
    // re-asserts its stored floor intent (which its own balloon gate keeps
    // off) after every toggle.
    const plane =
      want === 1 ? 0 : material.defines.SURFACE_GROUND_PLANE === 1 ? 1 : 0;
    material.defines.SURFACE_BALLOON = want;
    material.defines.SURFACE_GROUND_PLANE = plane;
    material.fragmentShader = surfaceFragmentFor(
      material.defines.SURFACE_ESCAPE === 1 ? 1 : 0,
      material.defines.SURFACE_FOLD_LENS === 1 ? 1 : 0,
      want,
      plane,
      material.defines.SURFACE_BULB === 1 ? 1 : 0,
      material.defines.SURFACE_FINISH === 1 ? 1 : 0,
      material.defines.SURFACE_PATTERN === 1 ? 1 : 0,
      undefined,
      materialTrapSpec(material),
      materialCondensationSpecs(material),
      false,
      materialTrapGeometry(material),
      material.defines.SURFACE_SCHEDULE === 1 ? 1 : 0,
      material.defines.SURFACE_CHAOS === 1 ? 1 : 0,
      tiling,
      material.defines.SURFACE_POST === 1 ? 1 : 0,
      material.defines.SURFACE_LIGHTING === 1 ? 1 : 0,
      material.defines.SURFACE_SPHERE_INVERSION === 1 ? 1 : 0,
      // The subject arms, read like every other define — see
      // setSurfaceMaterials's note (a balloon flip drops them otherwise).
      false,
      material.defines.SURFACE_MENGER === 1 ? 1 : 0,
      material.defines.SURFACE_SPHAIRA === 1 ? 1 : 0,
      material.defines.SURFACE_HIDDEN === 1 ? 1 : 0,
    );
    material.needsUpdate = true;
  }
}

/**
 * Pack the balloon echo's independent tint: the shell-hit mix `mix(base,
 * uBalloonTint, uBalloonTintStrength * shell)` both tracers' `main()`
 * applies before lighting, gated on `surfaceDEBalloonHitInfo`'s own argmin
 * attribution. ONE helper serves BOTH dimensions — this module and
 * `surface-material-4d.ts` declare the identical `uBalloonTint`/
 * `uBalloonTintStrength` uniform names, the established direction of reuse
 * this module already carries the other way (the 4D material imports
 * {@link surfaceFragmentFor} and {@link SurfaceBalloonSpec} from here).
 * Unlike {@link setSurfaceBalloon} this never touches `defines` or
 * `fragmentShader`: the tint lives inside the existing `SURFACE_BALLOON`
 * arm, so there is no recompile to guard against — every call is the
 * radius slider's own per-drag-tick shape. Strength 0 (the default) is a
 * bit-exact identity, matching `createSurfaceMaterial`'s inert uniform.
 */
export function packSurfaceBalloonTint(
  material: THREE.ShaderMaterial,
  tint: Vec3,
  strength: number,
): void {
  const u = material.uniforms;
  (u.uBalloonTint.value as THREE.Vector3).set(...tint);
  u.uBalloonTintStrength.value = strength;
}

/**
 * Select an independent balloon gradient for either GLSL surface material.
 * `null` is explicit inherit: the shader retains its already-resolved base
 * colour and skips the lookup. This is a uniform-only live path; callers own
 * the texture's allocation/upload and render invalidation.
 */
export function packSurfaceBalloonPalette(
  material: THREE.ShaderMaterial,
  texture: THREE.DataTexture | null,
): void {
  const u = material.uniforms;
  if (texture) u.uBalloonColorLUT.value = texture;
  u.uBalloonPaletteEnabled.value = texture ? 1 : 0;
}

/** The ground plane's uniform payload, built by scene.ts from the session
 * ball (bounds/balloon-ball.ts's balloonBall for IFS systems,
 * the origin bailout ball for escape) — see
 * {@link setSurfaceGroundPlane}. All quantities in world units. */
export interface SurfaceGroundPlaneSpec {
  /** Floor height: ball bottom with a small drop (scene.ts owns the
   * multipliers; the shadow gates' certificates assume >= 1.02 R below
   * the ball CENTER, which any drop below the ball bottom satisfies). */
  y: number;
  /** Radial fade band (from the ball center's xz): fully shaded inside
   * `fadeStart`, pure background past `fadeEnd`. */
  fadeStart: number;
  fadeEnd: number;
  /** The session ball the floor drops under — the shadow corridor and AO
   * reach gates certify against it. */
  ballCenter: Vec3;
  ballRadius: number;
  /** sRGB floor albedo (lit in linear space like every hit). */
  albedo: Vec3;
  /** 0 solid, 1 checker, 2 pentagrid (the uGroundPattern dispatch). */
  pattern?: 0 | 1 | 2;
  tileScale?: number;
  emission?: number;
  /** The pentagrid block, RESOLVED (presentationFloorSpec fills defaults).
   * Absent with pattern 2 packs the default block's wire — a stray read
   * stays sane, exactly the inert-defaults discipline the other fields
   * keep. */
  pentagrid?: FloorPentagrid;
}

/**
 * Write the pentagrid floor's 32-float wire into a tracer material's
 * `uPentagridData` uniform — in place, the value bound by identity. Pattern
 * 2 packs the spec's resolved block (absent → the default block, so a stray
 * enabled read stays divide-by-zero-free like the other inert defaults);
 * every other pattern zeroes it, the branch never reading it. ONE writer
 * for both GLSL tracers; the WGSL compute path packs the same wire into its
 * gated ShadeParams tail.
 */
export function packSurfacePentagridUniforms(
  material: THREE.ShaderMaterial,
  spec: SurfaceGroundPlaneSpec | null,
): void {
  const arr = material.uniforms.uPentagridData.value as Float32Array;
  if (spec !== null && spec.pattern === 2) {
    const block = spec.pentagrid ?? DEFAULT_FLOOR_PENTAGRID;
    arr.set(
      packFloorPentagridUniforms(
        pentagridDerived(block, spec.ballRadius, spec.tileScale ?? 0.64),
        block,
      ),
    );
  } else {
    arr.fill(0);
  }
}

/**
 * Enable (`spec`) or disable (`null`) the ground plane: an infinite
 * one-sided floor below the session ball that rays MISSING the fractal
 * intersect analytically and shade with the hit path's penumbra shadow +
 * AO + fog, fading radially into the backdrop. Flipping the flag
 * reassembles the fragment source through {@link surfaceFragmentFor} with
 * the material's CURRENT escape/lens flags (a session-set-scale program
 * rebuild, exactly {@link setSurfaceBalloon}'s contract; plane programs
 * resolve through {@link stripGlslSource}, so even the lens variant stays
 * far under the Mesa cliff). Throws if asked to enable over the balloon
 * variant — callers gate eligibility first (surface-scene-systems.ts's
 * applySurfaceGroundPlane), so reaching the refusal is a bug.
 */
export function setSurfaceGroundPlane(
  material: THREE.ShaderMaterial,
  spec: SurfaceGroundPlaneSpec | null,
): void {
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
    // Zeros are fine while the define is off — except the ball radius,
    // whose 1 keeps even a stray enabled read divide-by-zero-free,
    // matching createSurfaceMaterial's inert defaults.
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
  const want = spec ? 1 : 0;
  if (material.defines.SURFACE_GROUND_PLANE !== want) {
    material.defines.SURFACE_GROUND_PLANE = want;
    // surfaceFragmentFor refuses plane-over-lens and plane-over-balloon;
    // passing the current defines through makes those caller bugs loud.
    material.fragmentShader = surfaceFragmentFor(
      material.defines.SURFACE_ESCAPE === 1 ? 1 : 0,
      material.defines.SURFACE_FOLD_LENS === 1 ? 1 : 0,
      material.defines.SURFACE_BALLOON === 1 ? 1 : 0,
      want,
      material.defines.SURFACE_BULB === 1 ? 1 : 0,
      material.defines.SURFACE_FINISH === 1 ? 1 : 0,
      material.defines.SURFACE_PATTERN === 1 ? 1 : 0,
      undefined,
      materialTrapSpec(material),
      materialCondensationSpecs(material),
      false,
      materialTrapGeometry(material),
      material.defines.SURFACE_SCHEDULE === 1 ? 1 : 0,
      material.defines.SURFACE_CHAOS === 1 ? 1 : 0,
      materialSurfaceTiling(material),
      material.defines.SURFACE_POST === 1 ? 1 : 0,
      material.defines.SURFACE_LIGHTING === 1 ? 1 : 0,
      material.defines.SURFACE_SPHERE_INVERSION === 1 ? 1 : 0,
      // The subject arms, read like every other define — see
      // setSurfaceMaterials's note (a plane flip drops them otherwise).
      false,
      material.defines.SURFACE_MENGER === 1 ? 1 : 0,
      material.defines.SURFACE_SPHAIRA === 1 ? 1 : 0,
      material.defines.SURFACE_HIDDEN === 1 ? 1 : 0,
    );
    material.needsUpdate = true;
  }
}

/** Install the unified per-map A/B material wire and its independent compile
 * gates. `null` is exactly classic+none: every lane resets to the historical
 * classic values and both gated sources disappear. Pattern-only sessions keep
 * SURFACE_FINISH off (the fixed lighting literal remains) while the composite
 * declaration gate exposes A/B and SURFACE_PATTERN exposes the one per-DE
 * calibration quartet. Every slot is rewritten so no previous session leaks.
 * A lane-only edit with unchanged gates never rebuilds the shader. */
export function setSurfaceMaterials(
  material: THREE.ShaderMaterial,
  materials: SurfaceMaterialSlots | null,
): void {
  if (materials && materials.slots.length > SURFACE_MAX_MAPS) {
    throw new RangeError(
      `${materials.slots.length} surface materials, but the material carries at most ${SURFACE_MAX_MAPS}`,
    );
  }
  const u = material.uniforms;
  if (material.defines.SURFACE_SPHERE_INVERSION === 1) {
    // The generation's colour comes from uSiColor. The finish clamps to
    // the last available slot in the shared finish arrays.
    u.uMapCount.value = Math.max(1, materials?.slots.length ?? 0);
  }
  const laneA = u.uMapFinishA.value as THREE.Vector4[];
  const laneB = u.uMapFinishB.value as THREE.Vector4[];
  for (let j = 0; j < SURFACE_MAX_MAPS; j++) {
    const lanes =
      materials && j < materials.slots.length
        ? surfaceMaterialLanes(materials.slots[j])
        : CLASSIC_MATERIAL_LANES;
    laneA[j].set(...lanes.a);
    laneB[j].set(...lanes.b);
  }
  const calibration = u.uPatternCalibration.value as THREE.Vector4;
  if (materials?.pattern) {
    const c = materials.patternCalibration;
    calibration.set(c.ringsLow, c.ringsInvSpan, c.sheetsLow, c.sheetsInvSpan);
  } else {
    calibration.set(0, 0, 0, 0);
  }
  const wantFinish = materials?.finish ? 1 : 0;
  const wantPattern = materials?.pattern ? 1 : 0;
  const currentPattern = material.defines.SURFACE_PATTERN === 1 ? 1 : 0;
  if (
    material.defines.SURFACE_FINISH !== wantFinish ||
    currentPattern !== wantPattern
  ) {
    material.defines.SURFACE_FINISH = wantFinish;
    // Keep the classic material's define set byte-identical: the new key only
    // exists while the independent pattern gate is actually on.
    if (wantPattern) material.defines.SURFACE_PATTERN = 1;
    else delete material.defines.SURFACE_PATTERN;
    material.fragmentShader = surfaceFragmentFor(
      material.defines.SURFACE_ESCAPE === 1 ? 1 : 0,
      material.defines.SURFACE_FOLD_LENS === 1 ? 1 : 0,
      material.defines.SURFACE_BALLOON === 1 ? 1 : 0,
      material.defines.SURFACE_GROUND_PLANE === 1 ? 1 : 0,
      material.defines.SURFACE_BULB === 1 ? 1 : 0,
      wantFinish,
      wantPattern,
      undefined,
      materialTrapSpec(material),
      materialCondensationSpecs(material),
      false,
      materialTrapGeometry(material),
      material.defines.SURFACE_SCHEDULE === 1 ? 1 : 0,
      material.defines.SURFACE_CHAOS === 1 ? 1 : 0,
      materialSurfaceTiling(material),
      material.defines.SURFACE_POST === 1 ? 1 : 0,
      material.defines.SURFACE_LIGHTING === 1 ? 1 : 0,
      material.defines.SURFACE_SPHERE_INVERSION === 1 ? 1 : 0,
      // The subject-family arms ride the defines like every other flag:
      // a finish-gate flip inside a menger or sphairahedron GLSL session
      // must re-resolve WITH that arm, or the program loses the core the
      // tables on the material still describe. Every non-subject setter
      // hands these defines back on rebuild (the SPHERE_INVERSION
      // precedent), so what the defines carry here is the session's own
      // arm, nothing stale.
      false,
      material.defines.SURFACE_MENGER === 1 ? 1 : 0,
      material.defines.SURFACE_SPHAIRA === 1 ? 1 : 0,
      material.defines.SURFACE_HIDDEN === 1 ? 1 : 0,
    );
    material.needsUpdate = true;
  }
}

/** Install the authored rig. Values are live uniforms; presence selects the shader. */
export function setSurfaceLighting(
  material: THREE.ShaderMaterial,
  lighting: SurfaceLighting | undefined,
): void {
  installSurfaceLightingUniforms(material, lighting);
  const enabled = lighting !== undefined;
  if ((material.defines.SURFACE_LIGHTING === 1) === enabled) return;
  if (enabled) material.defines.SURFACE_LIGHTING = 1;
  else delete material.defines.SURFACE_LIGHTING;
  material.fragmentShader = surfaceFragmentFor(
    material.defines.SURFACE_ESCAPE === 1 ? 1 : 0,
    material.defines.SURFACE_FOLD_LENS === 1 ? 1 : 0,
    material.defines.SURFACE_BALLOON === 1 ? 1 : 0,
    material.defines.SURFACE_GROUND_PLANE === 1 ? 1 : 0,
    material.defines.SURFACE_BULB === 1 ? 1 : 0,
    material.defines.SURFACE_FINISH === 1 ? 1 : 0,
    material.defines.SURFACE_PATTERN === 1 ? 1 : 0,
    undefined,
    materialTrapSpec(material),
    materialCondensationSpecs(material),
    false,
    materialTrapGeometry(material),
    material.defines.SURFACE_SCHEDULE === 1 ? 1 : 0,
    material.defines.SURFACE_CHAOS === 1 ? 1 : 0,
    materialSurfaceTiling(material),
    material.defines.SURFACE_POST === 1 ? 1 : 0,
    enabled ? 1 : 0,
    material.defines.SURFACE_SPHERE_INVERSION === 1 ? 1 : 0,
    // The subject arms, read like every other define — see
    // setSurfaceMaterials's note (a lighting flip drops them otherwise).
    false,
    material.defines.SURFACE_MENGER === 1 ? 1 : 0,
    material.defines.SURFACE_SPHAIRA === 1 ? 1 : 0,
    material.defines.SURFACE_HIDDEN === 1 ? 1 : 0,
  );
  material.needsUpdate = true;
}

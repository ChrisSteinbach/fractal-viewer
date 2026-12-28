import * as THREE from "three";
import { BALLOON_FAR_CAP_RHO } from "../fractal/balloon-de";
import { LATTICE_PRESENTATION_RADIUS_MULT } from "../fractal/lattice-march";
import { shapeMeshIds } from "../fractal/shapes";
import {
  isCanonicalResolvedLatticeTiling,
  isResolvedLatticeTiling,
  LATTICE_TILING_CODE,
  tilingGroupCode,
  TILING_GROUP_INFO,
  type ResolvedTiling,
} from "../fractal/tiling";
import type { PresentationFloorSpec } from "../fractal/presentation-floor";
import type { Vec3 } from "../fractal/types";
import { lightFrom } from "../fractal/vec";
import {
  VOXEL_MAX_HIERARCHY_TRAVERSAL_CELL_SPAN,
  type VoxelMaxHierarchy,
} from "../fractal/voxel-max-hierarchy";
export { sampleVoxelAlpha } from "../fractal/voxel-raymarch";
import { DARK_BACKDROP, hexToRgb01 } from "./constants";
import { VOXEL_VERTEX } from "./voxel-shader-base";
import { SOLID_BALLOON_ECHO_WEIGHT } from "./voxel-shader-balloon";
import { voxelFragmentFor } from "./voxel-shader";

/**
 * The solid render's material: a full-screen-quad ShaderMaterial over the
 * chaos game's packed density volume (`voxelTextureData` → `Data3DTexture`),
 * with its textures, uniforms and feature setters. The programs it compiles
 * are built by voxel-shader.ts and its `voxel-shader-*` siblings.
 *
 * Kept in its own module so `scene.ts` stays the wiring layer: textures and
 * uniforms live here, camera and renderer there. Scalar look edits stay
 * uniform-only; only crossing one of the program's feature axes selects
 * another cached program.
 */

/** Screen-space gradient the raymarcher paints on a miss — the same authored
 * sRGB stops as `scene.ts`'s `darkBackground` (both read `DARK_BACKDROP`), so
 * entering the mode doesn't visibly swap backdrops. Parsed with the pure
 * helper, not `new THREE.Color(hex)`: this module evaluates before scene.ts
 * disables ColorManagement, and the string constructor would linearize. */
const BG_TOP = new THREE.Vector3(...hexToRgb01(DARK_BACKDROP.top));
const BG_BOTTOM = new THREE.Vector3(...hexToRgb01(DARK_BACKDROP.bottom));

/** The exact norm of the farthest AABB corner — the finite arm's presentation
 * carrier radius. Every chamber wall passes through the origin and the fold
 * is an exact isometry, so every reflected copy of the source box lies within
 * `ball(0, maxCornerNorm)`, and the box's convex hull does too: the carrier
 * is exact, never an artificial window. */
export function finiteTilingPresentationRadius(
  boundsMin: Vec3,
  boundsSize: Vec3,
): number {
  let maxNorm = 0;
  for (let x = 0; x < 2; x++) {
    for (let y = 0; y < 2; y++) {
      for (let z = 0; z < 2; z++) {
        const dx = boundsMin[0] + x * boundsSize[0];
        const dy = boundsMin[1] + y * boundsSize[1];
        const dz = boundsMin[2] + z * boundsSize[2];
        const norm = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (norm > maxNorm) maxNorm = norm;
      }
    }
  }
  return maxNorm;
}

/** The live uniform block for the Solid query-space balloon. */
export interface VoxelBalloonSpec {
  center: Vec3;
  /** Raw, unmargined enclosing-ball radius. */
  radius: number;
  /** Margined source radius used by the palette coordinate/f32 floor. */
  rho: number;
  /** Authored inversion radius in world units. */
  R: number;
}

/** A 1x1x1 fully-transparent placeholder volume, so the material is complete
 * (and compiled) before the worker's first real grid arrives. */
export function emptyVoxelTexture(): THREE.Data3DTexture {
  const texture = new THREE.Data3DTexture(new Uint8Array(4), 1, 1, 1);
  configureVoxelTexture(texture);
  return texture;
}

/** The one worker level uploaded to the GPU as a tiny cubic R8 texture. */
export interface VoxelMaxHierarchyLevelTexture {
  data: Uint8Array<ArrayBuffer>;
  size: number;
  cellSpan: number;
}

/**
 * Select the fixed coarse level from the worker's concatenated x-fastest R8
 * payload. Every supported stepped resolution (>=32) contains this level;
 * returning its exact subarray avoids a second hierarchy representation.
 */
export function voxelMaxHierarchyLevelTexture(
  hierarchy: VoxelMaxHierarchy,
): VoxelMaxHierarchyLevelTexture {
  const { sourceSize, byteLength } = hierarchy;
  if (!Number.isInteger(sourceSize) || sourceSize <= 0) {
    throw new RangeError("voxel hierarchy source size must be positive");
  }
  if (byteLength !== hierarchy.data.byteLength) {
    throw new RangeError("voxel hierarchy byte length does not match its data");
  }
  const level = hierarchy.levels.find(
    ({ cellSpan }) => cellSpan === VOXEL_MAX_HIERARCHY_TRAVERSAL_CELL_SPAN,
  );
  if (
    !level ||
    !Number.isInteger(level.size) ||
    level.size <= 0 ||
    !Number.isInteger(level.offset) ||
    level.offset < 0 ||
    !Number.isInteger(level.length) ||
    level.length !== level.size ** 3 ||
    level.offset + level.length > byteLength
  ) {
    throw new RangeError("voxel hierarchy has no valid coarse GPU level");
  }
  return {
    data: hierarchy.data.subarray(level.offset, level.offset + level.length),
    size: level.size,
    cellSpan: level.cellSpan,
  };
}

/** A complete R8 sampler binding for the hierarchy-disabled program state. */
export function emptyVoxelMaxHierarchyTexture(): THREE.Data3DTexture {
  const texture = new THREE.Data3DTexture(new Uint8Array(1), 1, 1, 1);
  configureVoxelMaxHierarchyTexture(texture);
  return texture;
}

/** Exact integer hierarchy lookups require R8 nearest-neighbour sampling. */
export function configureVoxelMaxHierarchyTexture(
  texture: THREE.Data3DTexture,
): void {
  texture.format = THREE.RedFormat;
  texture.type = THREE.UnsignedByteType;
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.wrapR = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = false;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
}

const HIERARCHY_FALLBACK_KEY = "voxelMaxHierarchyFallback";
const BALLOON_ENABLED_KEY = "voxelBalloonEnabled";
const ENVIRONMENT_ENABLED_KEY = "voxelEnvironmentEnabled";
const FLOOR_REQUESTED_KEY = "voxelFloorRequested";
const TILING_KEY = "voxelTiling";

/** Read the resolved tiling block currently installed on a Solid material.
 * Kept in userData because the group's roots and the optional clip are baked
 * source; the selector, lattice half-cell and presentation radii are live
 * uniforms. */
export function materialVoxelTiling(
  material: THREE.ShaderMaterial,
): ResolvedTiling | null {
  return (material.userData[TILING_KEY] as ResolvedTiling | null) ?? null;
}

/** Validate a resolved tiling for the Solid material, mirroring
 * `installSurfaceTiling`'s canonical-record checks: the frozen group info by
 * identity, the 3D-only domain (the 4D lift is a separate decision), the
 * analytic-only clip, and the canonical lattice geometry. */
function validateVoxelTiling(tiling: ResolvedTiling): void {
  if (isResolvedLatticeTiling(tiling)) {
    if (!isCanonicalResolvedLatticeTiling(tiling)) {
      throw new RangeError(
        "Solid lattice tiling must use resolveTiling's canonical resolved geometry",
      );
    }
  } else {
    if (tiling.info !== TILING_GROUP_INFO[tiling.group]) {
      throw new RangeError(
        "Solid tiling must use resolveTiling's canonical frozen group info",
      );
    }
    if (tiling.info.dim !== 3) {
      throw new RangeError(
        `${tiling.group} is ${tiling.info.dim}D and cannot install on a 3D Solid material`,
      );
    }
  }
  if (tiling.clip && shapeMeshIds(tiling.clip).length > 0) {
    throw new RangeError(
      "Solid tiling clips support analytic ShapeSpec parts only; mesh clips are refused",
    );
  }
}

/**
 * Validate and install the material-side compile gate for the Solid
 * query-space tiling arm. Absent clears the arm and restores the literal
 * untiled program (and, with it, the max-density hierarchy's program
 * selection — the hierarchy texture itself is untouched). Finite tiling
 * composes beneath Balloon; the infinite lattice remains refused.
 */
export function installVoxelTiling(
  material: THREE.ShaderMaterial,
  tiling: ResolvedTiling | null,
): void {
  if (
    tiling &&
    isResolvedLatticeTiling(tiling) &&
    material.userData[BALLOON_ENABLED_KEY] === true
  ) {
    throw new RangeError(
      "Voxel infinite lattice tiling cannot compose with balloon: the repeated set has no finite enclosing ball",
    );
  }
  if (tiling) validateVoxelTiling(tiling);
  const lattice = tiling && isResolvedLatticeTiling(tiling) ? tiling : null;
  const finite = tiling && !isResolvedLatticeTiling(tiling) ? tiling : null;
  const u = material.uniforms;
  u.uTilingGroup.value = lattice
    ? LATTICE_TILING_CODE
    : finite
      ? tilingGroupCode(finite.group)
      : 0;
  u.uTilingH.value = lattice ? lattice.h : 1;
  u.uTilingContentR.value = lattice ? lattice.radius : 0;
  // The lattice's presentation window; the finite arm's carrier radius is
  // derived from the current grid's AABB at every setVoxelGrid
  // (finiteTilingPresentationRadius) and starts at this placeholder.
  u.uTilingPresentationR.value = lattice
    ? lattice.presentation.outerRadius
    : LATTICE_PRESENTATION_RADIUS_MULT;
  material.userData[TILING_KEY] = tiling;
  syncVoxelFragment(material);
}

function syncVoxelFragment(material: THREE.ShaderMaterial): void {
  const balloon = material.userData[BALLOON_ENABLED_KEY] === true;
  const tiling = materialVoxelTiling(material);
  const next = voxelFragmentFor(
    balloon,
    material.uniforms.uMaxHierarchyEnabled.value === 1 && tiling === null,
    material.userData[ENVIRONMENT_ENABLED_KEY] === true,
    material.userData[FLOOR_REQUESTED_KEY] === true && !balloon,
    tiling,
  );
  if (material.fragmentShader !== next) {
    material.fragmentShader = next;
    material.needsUpdate = true;
  }
}

function hierarchyFallbackTexture(
  material: THREE.ShaderMaterial,
): THREE.Data3DTexture {
  const texture = material.userData[HIERARCHY_FALLBACK_KEY] as
    THREE.Data3DTexture | undefined;
  if (!texture) {
    throw new Error("voxel material has no hierarchy fallback texture");
  }
  return texture;
}

function disableVoxelMaxHierarchy(material: THREE.ShaderMaterial): void {
  const u = material.uniforms;
  u.uMaxHierarchy.value = hierarchyFallbackTexture(material);
  u.uMaxHierarchyEnabled.value = 0;
  u.uMaxHierarchyLevelSize.value = 1;
  u.uMaxHierarchyCellSpan.value = VOXEL_MAX_HIERARCHY_TRAVERSAL_CELL_SPAN;
  syncVoxelFragment(material);
}

/**
 * Upload or explicitly clear the hierarchy paired with the current density
 * snapshot. Same-sized progressive updates reuse immutable GPU dimensions;
 * size changes and fallback dispose the previous allocation immediately.
 * Invalid/allocation-failed payloads take the same honest disabled path.
 */
export function updateVoxelMaxHierarchyTexture(
  material: THREE.ShaderMaterial,
  current: THREE.Data3DTexture | null,
  hierarchy: VoxelMaxHierarchy | null,
): THREE.Data3DTexture | null {
  if (!hierarchy) {
    current?.dispose();
    disableVoxelMaxHierarchy(material);
    return null;
  }

  let level: VoxelMaxHierarchyLevelTexture;
  try {
    level = voxelMaxHierarchyLevelTexture(hierarchy);
  } catch {
    current?.dispose();
    disableVoxelMaxHierarchy(material);
    return null;
  }

  let texture = current;
  if (
    !texture ||
    texture.image.width !== level.size ||
    texture.image.height !== level.size ||
    texture.image.depth !== level.size
  ) {
    texture?.dispose();
    texture = new THREE.Data3DTexture(
      level.data,
      level.size,
      level.size,
      level.size,
    );
    configureVoxelMaxHierarchyTexture(texture);
  } else {
    texture.image.data = level.data;
    texture.needsUpdate = true;
  }

  const u = material.uniforms;
  u.uMaxHierarchy.value = texture;
  u.uMaxHierarchyEnabled.value = 1;
  u.uMaxHierarchyLevelSize.value = level.size;
  u.uMaxHierarchyCellSpan.value = level.cellSpan;
  syncVoxelFragment(material);
  return texture;
}

/** The sampler state every uploaded volume needs: trilinear filtering (the
 * raymarcher's refinement and gradients rely on smooth interpolation) and
 * edge clamping (ordinary in-box taps must not wrap to the far side). The
 * balloon arm explicitly returns zero BEFORE sampling an out-of-box query;
 * ClampToEdge by itself would smear boundary voxels across the echo. */
export function configureVoxelTexture(texture: THREE.Data3DTexture): void {
  texture.format = THREE.RGBAFormat;
  texture.type = THREE.UnsignedByteType;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.wrapR = THREE.ClampToEdgeWrapping;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
}

/** Unit vector toward a light at the given horizontal angle and height above
 * the horizon (both degrees) — the app-facing parametrization of uLightDir. */
export function lightDirection(
  azimuthDeg: number,
  elevationDeg: number,
): THREE.Vector3 {
  return new THREE.Vector3(...lightFrom(azimuthDeg, elevationDeg)).normalize();
}

/**
 * Primary march step count for a `gridSize`³ density volume. 220 steps was
 * tuned for 256³ (≈1.16 voxels per stride on a face-on ray, 256/220);
 * scaling with the grid keeps that stride at larger grids (512³ → 440 steps
 * ≈ 1.16 voxels/stride) so shells thinner than a stride aren't skipped
 * between refine hits. The 220 floor means grids at or below 256³ render
 * exactly as before — never coarser than the tuned baseline. The cost is
 * deliberate: per-pixel march work scales with resolution exactly on the
 * machines that opted into big grids.
 */
export function marchStepsForGrid(gridSize: number): number {
  return Math.max(220, Math.ceil((gridSize * 220) / 256));
}

/** True exactly while the inverted density at infinity stays below the live
 * isosurface. Equality is safe because the shader's hit test is strict `>`. */
export function solidBalloonCenterIsEmpty(
  centerAlpha: number,
  threshold: number,
): boolean {
  return SOLID_BALLOON_ECHO_WEIGHT * centerAlpha <= threshold;
}

/** Install/clear the query-space variant. Only an on/off transition rebuilds
 * the program; radius animation is uniform-only. */
export function setVoxelBalloon(
  material: THREE.ShaderMaterial,
  spec: VoxelBalloonSpec | null,
): void {
  const tiling = materialVoxelTiling(material);
  if (spec && tiling && isResolvedLatticeTiling(tiling)) {
    throw new RangeError(
      "Voxel infinite lattice tiling cannot compose with balloon: the repeated set has no finite enclosing ball",
    );
  }
  const u = material.uniforms;
  const center = u.uBalloonCenter.value as THREE.Vector3;
  if (spec) {
    center.set(...spec.center);
    u.uBalloonRawRadius.value = spec.radius;
    u.uBalloonR.value = spec.R;
    u.uBalloonRho.value = spec.rho;
    u.uBalloonFar.value = BALLOON_FAR_CAP_RHO * spec.rho;
  } else {
    center.set(0, 0, 0);
    u.uBalloonRawRadius.value = 1;
    u.uBalloonR.value = 0;
    u.uBalloonRho.value = 1;
    u.uBalloonFar.value = 0;
  }
  material.userData[BALLOON_ENABLED_KEY] = spec !== null;
  syncVoxelFragment(material);
}

/** Uniform-only shell tint; strength 0 is the authored-color identity. */
export function packVoxelBalloonTint(
  material: THREE.ShaderMaterial,
  tint: Vec3,
  strength: number,
): void {
  (material.uniforms.uBalloonTint.value as THREE.Vector3).set(...tint);
  material.uniforms.uBalloonTintStrength.value = strength;
}

/** Uniform-only independent balloon gradient. Null means inherit the sampled
 * source voxel's RGB exactly. */
export function packVoxelBalloonPalette(
  material: THREE.ShaderMaterial,
  texture: THREE.DataTexture | null,
): void {
  if (texture) material.uniforms.uBalloonColorLUT.value = texture;
  material.uniforms.uBalloonPaletteEnabled.value = texture ? 1 : 0;
}

/** Solid's complete opt-in presentation block. */
export interface VoxelPresentationSpec {
  /** Surface-parity environment hue strength. Zero selects the exact legacy
   * geometry program; nonzero edits remain uniforms until returning to zero. */
  envLight: number;
  /** Shared world-space floor, or null for no requested horizon. */
  floor: PresentationFloorSpec | null;
}

/**
 * Pack Solid's environment and floor presentation without touching the
 * camera-independent volume. Program selection changes only when the
 * environment's zero/nonzero axis or the floor's effective off/on axis
 * changes. Balloon has no horizon, so it suppresses the floor program while
 * retaining both the request flag and its uniforms; clearing Balloon restores
 * the requested floor automatically.
 */
export function packVoxelPresentation(
  material: THREE.ShaderMaterial,
  spec: VoxelPresentationSpec,
): void {
  const u = material.uniforms;
  u.uEnvLight.value = spec.envLight;
  if (spec.floor) {
    const floor = spec.floor;
    u.uGroundY.value = floor.y;
    u.uGroundFadeStart.value = floor.fadeStart;
    u.uGroundFadeEnd.value = floor.fadeEnd;
    u.uGroundBallR.value = floor.ballRadius;
    (u.uGroundBallC.value as THREE.Vector3).set(...floor.ballCenter);
    (u.uGroundAlbedo.value as THREE.Vector3).set(...floor.albedo);
    u.uGroundPattern.value = floor.pattern;
    u.uGroundTileScale.value = floor.tileScale;
    u.uGroundEmission.value = floor.emission;
    // The pentagrid wire lands f32-packed from the spec's once-per-build
    // wire (pattern 2); every other pattern zeroes it — the branch never
    // reads it. In place: Three binds uniform values by object identity.
    const data = u.uPentagridData.value as Float32Array;
    if (floor.pattern === 2 && floor.pentagridWire !== undefined) {
      data.set(floor.pentagridWire);
    } else {
      data.fill(0);
    }
  } else {
    u.uGroundY.value = 0;
    u.uGroundFadeStart.value = 0;
    u.uGroundFadeEnd.value = 0;
    u.uGroundBallR.value = 1;
    (u.uGroundBallC.value as THREE.Vector3).set(0, 0, 0);
    (u.uGroundAlbedo.value as THREE.Vector3).set(1, 1, 1);
    u.uGroundPattern.value = 0;
    u.uGroundTileScale.value = 0.64;
    u.uGroundEmission.value = 0;
    (u.uPentagridData.value as Float32Array).fill(0);
  }
  material.userData[ENVIRONMENT_ENABLED_KEY] = spec.envLight !== 0;
  material.userData[FLOOR_REQUESTED_KEY] = spec.floor !== null;
  syncVoxelFragment(material);
}

export function createVoxelMaterial(
  volume: THREE.Data3DTexture,
  backgroundImage?: THREE.Texture,
): THREE.ShaderMaterial {
  const hierarchyFallback = emptyVoxelMaxHierarchyTexture();
  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      uVolume: { value: volume },
      uBoundsMin: { value: new THREE.Vector3(-1, -1, -1) },
      uBoundsSize: { value: new THREE.Vector3(2, 2, 2) },
      uTexel: { value: 1 },
      uThreshold: { value: 0.3 },
      uLightDir: { value: lightDirection(135, 50) },
      uAmbient: { value: 0.25 },
      uCamPos: { value: new THREE.Vector3() },
      uInvProjView: { value: new THREE.Matrix4() },
      uBgTop: { value: BG_TOP.clone() },
      uBgBottom: { value: BG_BOTTOM.clone() },
      // Linear defaults, matching the surface tracers.
      uBgShape: { value: 0 },
      uBgCenter: { value: new THREE.Vector2(0.5, 0.5) },
      uBgScale: { value: new THREE.Vector2(1, 1) },
      // Bound from construction so switching sources is one integer write;
      // scene.ts owns and repaints the CanvasTexture without replacing it.
      uBgImage: { value: backgroundImage ?? new THREE.Texture() },
      uBgImageOn: { value: 0 },
      // Matches the placeholder 1³ texture era; a real value arrives with
      // the first uploaded volume (setVoxelGrid → marchStepsForGrid).
      uMarchSteps: { value: 220 },
      uFogDensity: { value: 1 }, // scene.setFogDensity keeps it current.
      uFogTint: { value: new THREE.Vector3(1, 1, 1) },
      uFogTintStrength: { value: 0 }, // scene.setFogTint keeps both current.
      // Presentation uniforms are bound even while the exact compatibility
      // source omits them, so toggles are allocation-free and scalar edits do
      // not reconstruct the material.
      uEnvLight: { value: 0 },
      uGroundY: { value: 0 },
      uGroundFadeStart: { value: 0 },
      uGroundFadeEnd: { value: 0 },
      uGroundBallR: { value: 1 },
      uGroundBallC: { value: new THREE.Vector3() },
      uGroundAlbedo: { value: new THREE.Vector3(1, 1, 1) },
      uGroundPattern: { value: 0 },
      uGroundTileScale: { value: 0.64 },
      uGroundEmission: { value: 0 },
      // The pentagrid floor's 32-float wire, zeroed until
      // packVoxelPresentation writes it (mutated in place — Three binds
      // uniform values by object identity), plus the frame's pixel
      // footprint the pattern-2 branch reads (renderSolid rewrites it per
      // frame at the render's own resolution).
      uPentagridData: { value: new Float32Array(32) },
      uPixelEps: { value: 0.002 },
      // Acceleration is opt-in per exact worker snapshot. These uniforms stay
      // inert (and the fragment source stays unchanged) until its traversal
      // program is selected; the 1x1x1 R8 binding makes absence explicit.
      uMaxHierarchy: { value: hierarchyFallback },
      uMaxHierarchyEnabled: { value: 0 },
      uMaxHierarchyLevelSize: { value: 1 },
      uMaxHierarchyCellSpan: {
        value: VOXEL_MAX_HIERARCHY_TRAVERSAL_CELL_SPAN,
      },
      // Balloon uniforms are inert while the exact off source is installed.
      uBalloonCenter: { value: new THREE.Vector3() },
      uBalloonRawRadius: { value: 1 },
      uBalloonR: { value: 0 },
      uBalloonRho: { value: 1 },
      uBalloonFar: { value: 0 },
      uBalloonTint: { value: new THREE.Vector3() },
      uBalloonTintStrength: { value: 0 },
      uBalloonColorLUT: { value: new THREE.Texture() },
      uBalloonPaletteEnabled: { value: 0 },
      // Tiling uniforms are inert while the exact off source is installed
      // (and bound from construction so installs are allocation-free). The
      // finite arm's presentation radius is re-derived from every grid's
      // AABB; the lattice's rides the resolved presentation policy.
      uTilingGroup: { value: 0 },
      uTilingH: { value: 1 },
      uTilingContentR: { value: 1 },
      uTilingPresentationR: { value: LATTICE_PRESENTATION_RADIUS_MULT },
    },
    vertexShader: VOXEL_VERTEX,
    fragmentShader: voxelFragmentFor(false),
    depthTest: false,
    depthWrite: false,
  });
  material.userData[HIERARCHY_FALLBACK_KEY] = hierarchyFallback;
  material.userData[BALLOON_ENABLED_KEY] = false;
  material.userData[ENVIRONMENT_ENABLED_KEY] = false;
  material.userData[FLOOR_REQUESTED_KEY] = false;
  material.userData[TILING_KEY] = null;
  material.addEventListener("dispose", () => hierarchyFallback.dispose());
  return material;
}

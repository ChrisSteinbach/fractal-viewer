/**
 * The textures a tracer samples and the calls that replace them: colour
 * LUTs, the empty-space grid and the baked mesh atlas. The 4D material
 * shares the LUT and mesh setters.
 */
import type { MeshAssetId } from "../fractal/mesh-asset";
import type { MeshSdfAtlas } from "../fractal/mesh-bake";
import type { ShapeSpec } from "../fractal/types";
import { shapeSpecsMeshIds } from "../fractal/shapes";
import * as THREE from "three";
import { activeMeshSdfAtlas } from "../fractal/mesh-sdf-atlas-cache";

/** The sampler state every uploaded color LUT needs: linear filtering (ramp
 * lookups interpolate between the 256 stops) and edge clamping (u = 0 and
 * u = 1 must read the end stops, never wrap to the ramp's other end).
 * Mirrors configureVoxelTexture's pattern so scene.ts applies the exact
 * same state to every real LUT it uploads. */
export function configureSurfaceLUTTexture(texture: THREE.DataTexture): void {
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
}

/** The sampler state every uploaded empty-space grid needs: NEAREST both
 * ways (a texel's floor is valid only for its OWN cell — interpolating
 * neighbors' floors is not a bound, see surface-grid.ts), edge clamping
 * (the march never leaves the cube, but a clamped read of a border cell is
 * at worst that cell's own valid floor), single-channel float. */
export function configureSurfaceGridTexture(
  texture: THREE.Data3DTexture,
): void {
  texture.format = THREE.RedFormat;
  texture.type = THREE.FloatType;
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.wrapR = THREE.ClampToEdgeWrapping;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
}

/** A 1x1x1 zero-floor placeholder so the material compiles complete before
 * (and independently of) any real grid upload — a zero floor never skips,
 * so even a stray enabled read would fall through to the analytic DE. */
export function emptySurfaceGridTexture(): THREE.Data3DTexture {
  const texture = new THREE.Data3DTexture(new Float32Array(1), 1, 1, 1);
  configureSurfaceGridTexture(texture);
  return texture;
}

/** The mesh-shape SDF atlas is a node lattice, not an image: each shader
 * lookup performs the same explicit eight-node interpolation as the CPU
 * oracle, so hardware filtering must stay disabled. */
function configureShapeMeshSdfTexture(texture: THREE.Data3DTexture): void {
  texture.format = THREE.RedFormat;
  texture.type = THREE.FloatType;
  texture.internalFormat = "R32F";
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.wrapR = THREE.ClampToEdgeWrapping;
  texture.unpackAlignment = 1;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
}

/** A complete, inert sampler binding for analytic-only programs. A fresh
 * placeholder per material avoids sharing disposal ownership; the expensive
 * active-set textures below are the ones deliberately cached. */
function emptyShapeMeshSdfTexture(): THREE.Data3DTexture {
  const texture = new THREE.Data3DTexture(new Float32Array(1), 1, 1, 1);
  configureShapeMeshSdfTexture(texture);
  return texture;
}

const cachedShapeMeshTextures = new WeakMap<
  MeshSdfAtlas,
  THREE.Data3DTexture
>();

function shapeMeshSdfTexture(
  activeIds: readonly MeshAssetId[],
): THREE.Data3DTexture {
  const atlas = activeMeshSdfAtlas(activeIds);
  const cached = cachedShapeMeshTextures.get(atlas);
  if (cached) return cached;
  const texture = new THREE.Data3DTexture(
    atlas.values,
    atlas.width,
    atlas.height,
    atlas.depth,
  );
  configureShapeMeshSdfTexture(texture);
  cachedShapeMeshTextures.set(atlas, texture);
  return texture;
}

/** Unconditional sampler uniform shared by the 3D/4D material constructors.
 * Three ignores it in analytic programs, while keeping every material
 * complete before any mesh-bearing system is installed. */
export function surfaceShapeMeshSdfUniform(): THREE.IUniform {
  const placeholder = emptyShapeMeshSdfTexture();
  const uniform: THREE.IUniform & { placeholder: THREE.Data3DTexture } = {
    value: placeholder,
    placeholder,
  };
  return uniform;
}

/** Select the cached atlas for exactly the installed specs' active assets,
 * otherwise restore this material's cheap 1^3 placeholder. */
export function setSurfaceShapeMeshSdf(
  material: THREE.ShaderMaterial,
  specs: readonly ShapeSpec[],
): void {
  const uniform = material.uniforms.uShapeMeshSdf as THREE.IUniform & {
    placeholder?: THREE.Data3DTexture;
  };
  // Constructors seed this private companion value. Keep the fallback for
  // foreign/test materials that install only `{ value }` before calling us.
  uniform.placeholder ??= emptyShapeMeshSdfTexture();
  const activeIds = shapeSpecsMeshIds(specs);
  uniform.value =
    activeIds.length > 0 ? shapeMeshSdfTexture(activeIds) : uniform.placeholder;
}

/** The grid uniform trio {@link createSurfaceMaterial} seeds and
 * {@link setSurfaceGrid} / {@link setSurfaceSystem} maintain. */
export function surfaceGridUniforms(): Record<string, THREE.IUniform> {
  return {
    uGridTex: { value: emptySurfaceGridTexture() },
    uGridInvSpan: { value: 1 },
    uGridEnabled: { value: 0 },
  };
}

/**
 * Point the march at a freshly uploaded empty-space grid — or back at
 * nothing (`null`, the {@link setSurfaceSystem} reset: a new system's DE
 * invalidates every floor of the old one's grid, so the march must run
 * gridless until the new build lands). `halfExtent` is the grid cube's
 * half side (surface-grid.ts's `SurfaceGridSpec`); the caller owns the
 * texture's lifecycle, this only wires uniforms.
 */
export function setSurfaceGrid(
  material: THREE.ShaderMaterial,
  texture: THREE.Data3DTexture | null,
  halfExtent = 1,
): void {
  const u = material.uniforms;
  if (texture) {
    u.uGridTex.value = texture;
    u.uGridInvSpan.value = 1 / (2 * halfExtent);
    u.uGridEnabled.value = 1;
  } else {
    // Back to a fresh zero placeholder rather than leaving the old texture
    // referenced: the sampler binds whatever the uniform holds even with
    // the enable flag down, and a disposed texture would be silently
    // re-uploaded on the next bind.
    u.uGridTex.value = emptySurfaceGridTexture();
    u.uGridInvSpan.value = 1;
    u.uGridEnabled.value = 0;
  }
}

/**
 * Flip the march's grid reads on or off WITHOUT touching the texture: the
 * balloon's validity gate, `surface-grid.ts`'s
 * {@link balloonClearsGridBox}, is a per-frame answer about a grid the
 * session already built. `R` is the only live term in it, so a radius
 * sweep may cross the threshold in either direction many times over a
 * session — re-uploading (or re-requesting) a grid for that would cost
 * seconds where a uniform write costs nothing, which is why the REQUEST
 * and the ENABLE are two decisions.
 *
 * Enabling here is only meaningful while {@link setSurfaceGrid} has a
 * real texture installed; the caller (scene.ts) owns that invariant, and
 * the placeholder's zero floor never skips anyway.
 */
export function setSurfaceGridEnabled(
  material: THREE.ShaderMaterial,
  enabled: boolean,
): void {
  material.uniforms.uGridEnabled.value = enabled ? 1 : 0;
}

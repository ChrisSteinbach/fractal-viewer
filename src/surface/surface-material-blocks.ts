/**
 * The uniform blocks a 3D material carries beside its uniforms: the
 * post-affine inverses and the sphere-inversion seed orbit's tables.
 */
import type * as THREE from "three";

export interface SurfacePostBuffers {
  group: THREE.UniformsGroup;
  matrices: Float32Array;
  lens: Float32Array;
}

export const surfacePostBuffers = new WeakMap<
  THREE.ShaderMaterial,
  SurfacePostBuffers
>();

/** Write one row-major 3x3+t affine as a column-major homogeneous mat4. */
function writeSurfacePostMatrix(
  target: Float32Array,
  at: number,
  m: readonly number[] | null,
  t: readonly number[] | null,
): void {
  if (m === null || t === null) {
    target.fill(0, at, at + 16);
    for (let d = 0; d < 4; d++) target[at + d * 4 + d] = 1;
    return;
  }
  target.set(
    [
      m[0],
      m[3],
      m[6],
      0,
      m[1],
      m[4],
      m[7],
      0,
      m[2],
      m[5],
      m[8],
      0,
      t[0],
      t[1],
      t[2],
      1,
    ],
    at,
  );
}

export function writeSurfacePostSlot(
  buffers: SurfacePostBuffers,
  slot: number,
  m: readonly number[] | null,
  t: readonly number[] | null,
): void {
  writeSurfacePostMatrix(buffers.matrices, slot * 16, m, t);
}

export function writeSurfaceLensPost(
  buffers: SurfacePostBuffers,
  m: readonly number[] | null,
  t: readonly number[] | null,
): void {
  writeSurfacePostMatrix(buffers.lens, 0, m, t);
}

/** Whether the post UBO is attached — the state
 * {@link installSurfacePostBlock} compares against, read-only. */
export function surfacePostBlockAttached(
  material: THREE.ShaderMaterial,
): boolean {
  const buffers = surfacePostBuffers.get(material);
  if (!buffers) {
    throw new TypeError(
      "surface material has no post block — build it with createSurfaceMaterial",
    );
  }
  return material.uniformsGroups.includes(buffers.group);
}

/** Attach the post UBO exactly while the resolved shader declares it. */
export function installSurfacePostBlock(
  material: THREE.ShaderMaterial,
  enabled: boolean,
): boolean {
  const buffers = surfacePostBuffers.get(material);
  if (!buffers) {
    throw new TypeError(
      "surface material has no post block — build it with createSurfaceMaterial",
    );
  }
  if (surfacePostBlockAttached(material) === enabled) return false;
  material.uniformsGroups = enabled
    ? [...material.uniformsGroups, buffers.group]
    : material.uniformsGroups.filter((group) => group !== buffers.group);
  return true;
}

interface SurfaceSphereInversionBuffers {
  group: THREE.UniformsGroup;
  table: Float32Array;
  colors: Float32Array;
}

export const surfaceSphereInversionBuffers = new WeakMap<
  THREE.ShaderMaterial,
  SurfaceSphereInversionBuffers
>();

/** Attach the sphere-inversion block exactly while the resolved shader
 * declares it — the post block's rule. */
export function installSphereInversionBlock(
  material: THREE.ShaderMaterial,
  enabled: boolean,
): boolean {
  const buffers = surfaceSphereInversionBuffers.get(material);
  if (!buffers) {
    throw new TypeError(
      "surface material has no sphere-inversion block — build it with createSurfaceMaterial",
    );
  }
  const attached = material.uniformsGroups.includes(buffers.group);
  if (attached === enabled) return false;
  material.uniformsGroups = enabled
    ? [...material.uniformsGroups, buffers.group]
    : material.uniformsGroups.filter((group) => group !== buffers.group);
  return true;
}

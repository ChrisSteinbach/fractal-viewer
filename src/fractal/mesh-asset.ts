/**
 * What a mesh reference IS: the stable ids, the input budgets and the one
 * immutable {@link PreparedMeshAsset} that sampling and baking share.
 */
import type { Vec3 } from "./types";

/** Authored documents stay small; runtime caches hold two disjoint scenes so
 * a load or morph can overlap its current and target dependencies. */
export const MAX_CUSTOM_MESHES_PER_SCENE = 4;
export const MAX_CUSTOM_MESH_RUNTIME_ASSETS = 2 * MAX_CUSTOM_MESHES_PER_SCENE;

export const MESH_ASSET_IDS = [
  "star-prism-v1",
  "faceted-crystal-v1",
  "heart-prism-v1",
  "crescent-moon-v1",
  "snowflake-prism-v1",
  "trefoil-knot-v1",
] as const;
export type CatalogMeshAssetId = (typeof MESH_ASSET_IDS)[number];

/** Content-addressed local asset reference. Geometry bytes live in the
 * browser's asset store; the document carries only this stable digest. */
export type CustomMeshAssetId = `mesh-sha256-${string}`;

/** One mesh reference in ShapeSpec: bundled catalog id or local content id. */
export type MeshAssetId = CatalogMeshAssetId | CustomMeshAssetId;

export const CUSTOM_MESH_ASSET_ID_PATTERN = /^mesh-sha256-[0-9a-f]{64}$/;
export const MAX_LOCAL_MESH_VERTICES = 25_000;
export const MAX_LOCAL_MESH_TRIANGLES = 50_000;

/** A syntactically valid document reference whose durable source has not
 * passed the scene hydration barrier. Consumers must surface this instead of
 * treating the authored shape as an unsupported optional emitter. */
export class MissingMeshAssetError extends RangeError {
  readonly meshId: CustomMeshAssetId;

  constructor(meshId: CustomMeshAssetId) {
    super(`missing local mesh asset: ${meshId}`);
    this.name = "MissingMeshAssetError";
    this.meshId = meshId;
  }
}

export function isMeshAssetId(value: unknown): value is MeshAssetId {
  return (
    typeof value === "string" &&
    ((MESH_ASSET_IDS as readonly string[]).includes(value) ||
      CUSTOM_MESH_ASSET_ID_PATTERN.test(value))
  );
}

export function isCatalogMeshAssetId(
  value: unknown,
): value is CatalogMeshAssetId {
  return (
    typeof value === "string" &&
    (MESH_ASSET_IDS as readonly string[]).includes(value)
  );
}

export function isCustomMeshAssetId(
  value: unknown,
): value is CustomMeshAssetId {
  return typeof value === "string" && CUSTOM_MESH_ASSET_ID_PATTERN.test(value);
}

export interface PreparedMeshAsset {
  readonly id: MeshAssetId;
  /** Local display label. It is metadata only and never enters the content id. */
  readonly name?: string;
  /** Canonical local-space vertices. */
  readonly vertices: readonly Vec3[];
  /** Outward-oriented indexed triangles. */
  readonly triangles: readonly (readonly [number, number, number])[];
  /** Inclusive cumulative surface areas, one entry per triangle. */
  readonly triangleCumulativeAreas: readonly number[];
  readonly totalArea: number;
  readonly bounds: {
    readonly min: Vec3;
    readonly max: Vec3;
    readonly center: Vec3;
    /** Radius about the mesh's local origin, matching shapeBoundingRadius. */
    readonly radius: number;
  };
}

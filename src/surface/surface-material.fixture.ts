import {
  type SurfaceDEMap,
  CLASSIC_SURFACE_FOLD_RADII,
  type SurfaceDE,
} from "../bounds/surface-de-state";
import type { Vec3 } from "../shape/vec";
import type { ShapeSpec } from "../shape/types";
import type { MeshAssetId } from "../shape/mesh-asset";
import { createHash } from "node:crypto";

/**
 * The tracer itself is verified by running the app, but its kaleidoscope
 * PACKER is pinned here. The descent sweeps symmetry sectors instead of
 * expanding them into map slots, so the whole kaleidoscope crosses into
 * GLSL as three scalars — an order, a PLANE CODE, and one (cos, sin)
 * step. A plane mapped to the wrong int, or a step of the wrong sign,
 * rotates the estimator's sectors away from the plotted attractor and is
 * invisible until someone loads a kaleidoscope in a browser. These are
 * pure uniform reads: no GL context involved.
 */

/** A minimal contracting inverse-map slot, merged with each test's
 * overrides (identity inverse unless a test cares about the matrix). */
export function map3(overrides: Partial<SurfaceDEMap> = {}): SurfaceDEMap {
  return {
    invM: [1, 0, 0, 0, 1, 0, 0, 0, 1],
    invT: [0, 0, 0],
    postInvM: null,
    postInvT: null,
    postSigmaMin: 1,
    sigmaMin: 0.5,
    foldKind: 0,
    foldInvW: 1,
    foldSigma: 0.5,
    foldRadii: CLASSIC_SURFACE_FOLD_RADII,
    baseIndex: 0,
    invMSigmaMin: 1,
    invTNorm: 0,
    bnbDir: [0, 0, 0],
    ...overrides,
  };
}

/** The smallest DE the packer accepts, wrapped around the given slots. */
export function de3(
  maps: SurfaceDEMap[],
  symmetry: SurfaceDE["symmetry"] = {
    order: 1,
    plane: "xz",
    stepCos: 1,
    stepSin: 0,
  },
): SurfaceDE {
  return {
    maps,
    symmetry,
    boundingRadius: 1,
    boundCenter: [0, 0, 0],
    visibleBoundingRadius: 1,
    escapeRadius: 2,
    maxDepth: 8,
    slowestSigma: 0.5,
    beamWidth: 4,
    stepScale: 1,
    patternCalibration: {
      ringsLow: 0,
      ringsInvSpan: 0,
      sheetsLow: 0,
      sheetsInvSpan: 0,
    },
    final: null,
    foldFinal: null,
  };
}

export const black: Vec3 = [0, 0, 0];

export const COND_SPHERE: ShapeSpec = {
  parts: [
    {
      primitive: { kind: "sphere", radius: 0.4 },
      combine: "union",
    },
  ],
};

export function meshShape(meshId: MeshAssetId): ShapeSpec {
  return {
    parts: [
      {
        primitive: { kind: "mesh", meshId },
        combine: "union",
      },
    ],
  };
}

export const MESH_SHAPE: ShapeSpec = meshShape("star-prism-v1");

/** Counts non-overlapping occurrences of a literal substring. */
export function countOccurrences(source: string, needle: string): number {
  return source.split(needle).length - 1;
}

/** SHA-256 of a source string (the baseline fixture's hash function). */
export function sha256(source: string): string {
  return createHash("sha256").update(source).digest("hex");
}

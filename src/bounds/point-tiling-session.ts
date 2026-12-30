import {
  chamberContentFit,
  poseTilingForContent,
} from "../chaos/chamber-content";
import {
  resolvePointTilingPlan,
  type PointTilingPlan,
} from "../chaos/point-tiling-plan";
import { shapeMeshIds } from "../shape/shapes";
import { analyzeSurfaceSystem, prepareSurface } from "./surface-de-prepare";
import {
  analyzeSurfaceSystem4,
  prepareSurface4,
} from "./surface-de-prepare-4d";
import { surfaceOriginVisibleRadius } from "./surface-de-state";
import {
  isLatticeTilingSpec,
  resolveTiling,
  TILING_GROUP_INFO,
  type ResolvedTiling,
  type TilingSpec,
} from "../shape/tiling";
import type { HybridSchedule, SymmetryParams, Transform } from "../shape/types";

export interface PointTilingSessionOff {
  status: "off";
  plan: null;
  resolved: null;
  note: null;
}

export interface PointTilingSessionRefused {
  status: "refused";
  plan: null;
  resolved: null;
  note: string;
}

export interface PointTilingSessionActive {
  status: "active";
  plan: PointTilingPlan;
  resolved: ResolvedTiling;
  note: null;
  originVisibleRadius: number;
}

export type PointTilingSessionResolution =
  PointTilingSessionOff | PointTilingSessionRefused | PointTilingSessionActive;

const OFF: PointTilingSessionOff = {
  status: "off",
  plan: null,
  resolved: null,
  note: null,
};

function refused(note: string): PointTilingSessionRefused {
  return { status: "refused", plan: null, resolved: null, note };
}

/**
 * Resolve the worker-local legality and runtime state for one Points request.
 * The result is intentionally an in-process contract: callers keep the typed
 * arrays and cached matrix references in the worker and never clone a
 * resolved plan through a message boundary. Tiling resolves before the
 * caller constructs its chaos-game RNG, so the classic stream stays
 * byte-identical when the document has no tiling block or is refused.
 *
 * Kaleidoscope copies belong to the source attractor before chamber
 * membership and image selection. Its existing bound and content probe both
 * read that symmetry, so tiling needs no commutation rule between the two.
 * Document incompatibilities are classified before the system is prepared.
 * Throws after those gates are programming-invariant failures (for example a
 * malformed lattice scalar or an impossible plan closure), not user-facing
 * refusal transitions.
 */
export function resolvePointTilingSession(
  transforms: Transform[],
  finalTransform: Transform | null,
  symmetry: SymmetryParams,
  schedule: HybridSchedule | null,
  tiling: TilingSpec | null,
  balloonEcho: boolean,
  fourD: boolean,
): PointTilingSessionResolution {
  if (!tiling) return OFF;

  if (balloonEcho && isLatticeTilingSpec(tiling)) {
    return refused(
      "Lattice tiling is unavailable with Balloon: the infinite set has no finite enclosing ball. Turn Balloon off or choose finite reflections.",
    );
  }
  if (tiling.clip && shapeMeshIds(tiling.clip).length > 0) {
    return refused(
      "Point tiling clips must use analytic shapes; remove the mesh-backed clip.",
    );
  }
  if (!isLatticeTilingSpec(tiling)) {
    const info = TILING_GROUP_INFO[tiling.group];
    const dimension = fourD ? 4 : 3;
    if (info.dim !== dimension) {
      return refused(
        `${info.id.toUpperCase()} point tiling is ${info.dim}D, but the active point cloud is ${dimension}D.`,
      );
    }
  }

  const analysis = fourD
    ? analyzeSurfaceSystem4(transforms, finalTransform, schedule, symmetry)
    : analyzeSurfaceSystem(transforms, finalTransform, schedule, symmetry);
  if (analysis.status === "ineligible") {
    return refused(
      `Point tiling requires an inverse-IFS attractor; ${analysis.reasons.join(
        "; ",
      )}. Forward escape-time and Mandelbulb point clouds are reset debris, not tileable set samples.`,
    );
  }

  const surface = fourD
    ? prepareSurface4(transforms, finalTransform, symmetry, { schedule })
    : prepareSurface(transforms, finalTransform, symmetry, { schedule });
  const originVisibleRadius = surfaceOriginVisibleRadius(surface);
  const rawResolved = resolveTiling(tiling, originVisibleRadius);
  if (!rawResolved) {
    throw new Error("point tiling session: live tiling resolved to null");
  }
  const fit = chamberContentFit(
    transforms,
    finalTransform,
    rawResolved,
    fourD,
    symmetry,
    schedule,
  );
  const resolved = poseTilingForContent(rawResolved, fit);
  const plan = resolvePointTilingPlan(resolved, fourD ? 4 : 3);
  if (!plan) {
    throw new Error("point tiling session: live tiling produced no point plan");
  }
  return {
    status: "active",
    plan,
    resolved,
    note: null,
    originVisibleRadius,
  };
}

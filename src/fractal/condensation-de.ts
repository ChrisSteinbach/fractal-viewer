/** CPU-side condensation shape terms shared by the 3D and 4D surface DEs. */
import { SHAPE_MARCH_SAFETY, resolvePoseScale, shapeSdf } from "./shapes";
import type { ShapeSpec } from "./shapes";
import { bakeMeshSdf } from "./mesh-shapes";

/** Inclusive word-depth band. Root is 0; ordinary-map children are 1. */
export interface CondensationDepthBand {
  minDepth?: number;
  maxDepth?: number;
}

export interface ResolvedCondensationDepthBand {
  minDepth: number;
  maxDepth: number;
}

export function resolveCondensationDepthBand(
  band?: CondensationDepthBand,
): ResolvedCondensationDepthBand {
  const minDepth =
    Number.isFinite(band?.minDepth) && (band?.minDepth as number) > 0
      ? Math.floor(band?.minDepth as number)
      : 0;
  const maxDepth = Number.isFinite(band?.maxDepth)
    ? Math.max(0, Math.floor(band?.maxDepth as number))
    : Number.MAX_SAFE_INTEGER;
  return minDepth <= maxDepth
    ? { minDepth, maxDepth }
    : { minDepth: maxDepth, maxDepth: minDepth };
}

export function condensationDepthEnabled(
  band: ResolvedCondensationDepthBand,
  depth: number,
): boolean {
  return depth >= band.minDepth && depth <= band.maxDepth;
}

/** Whether a strict descendant of `depth` can still contain an enabled C0. */
export function condensationHasFutureDepth(
  band: ResolvedCondensationDepthBand,
  depth: number,
): boolean {
  return Math.max(depth + 1, band.minDepth) <= band.maxDepth;
}

/**
 * An emitter-only set has no recursive depth to approximate. Traverse its
 * entire scheduled prefix and the root's zero-child exit even at a preview
 * budget of zero: a depth-cap ball terminal would otherwise replace C0.
 * Shared by the CPU estimators and the renderer's depth-budget producers.
 */
export function condensationTraversalDepth(
  de: {
    maps: readonly unknown[];
    condensation?: { emitters: readonly unknown[] };
    schedule?: { depth: number };
  },
  requested: number,
): number {
  return de.maps.length === 0 && (de.condensation?.emitters.length ?? 0) > 0
    ? Math.max(requested, (de.schedule?.depth ?? 0) + 1)
    : requested;
}

interface CondensationEmitterBase {
  shape: ShapeSpec;
  /** Input transform index, retained although emitters are not maps. */
  baseIndex: number;
  /** Material attribution; every symmetry copy keeps its base shade. */
  shadeIndex: number;
  sigmaMin: number;
  center: number[];
  /** Conservative forward-image radius about `center`. */
  radius: number;
  /** The emitter's own C0 piece is never drawn (`Transform.opacity` 0;
   * `surface-de.ts`'s `surfaceRootHides`): its term is skipped at word depth
   * 0 alone, and its images under the maps keep theirs. */
  rootHidden?: true;
  /** An authored opacity above 0: `surface-de.ts`'s
   * `SurfaceDEMap.rootOpacity`. */
  rootOpacity?: number;
}

export interface CondensationEmitter3 extends CondensationEmitterBase {
  invM: number[];
  invT: [number, number, number];
  center: [number, number, number];
}

export interface CondensationDE3 {
  emitters: CondensationEmitter3[];
  depthBand: ResolvedCondensationDepthBand;
}

/** C0's 3D union distance: inverse shape SDF times emitter sigma-min.
 * `atRoot` is word depth 0, where a hidden emitter is skipped. */
export function condensationDistance3(
  de: CondensationDE3,
  x: number,
  y: number,
  z: number,
  atRoot = false,
): number {
  let best = Infinity;
  for (const emitter of de.emitters) {
    if (atRoot && emitter.rootHidden === true) continue;
    const m = emitter.invM;
    const t = emitter.invT;
    const qx = m[0] * x + m[1] * y + m[2] * z + t[0];
    const qy = m[3] * x + m[4] * y + m[5] * z + t[1];
    const qz = m[6] * x + m[7] * y + m[8] * z + t[2];
    const d = emitter.sigmaMin * shapeSdf(emitter.shape, qx, qy, qz);
    if (d < best) best = d;
  }
  return best;
}

export function condensationTerm3(
  de: CondensationDE3,
  depth: number,
  sigmaAcc: number,
  x: number,
  y: number,
  z: number,
): number {
  return condensationDepthEnabled(de.depthBand, depth)
    ? sigmaAcc *
        SHAPE_MARCH_SAFETY *
        condensationDistance3(de, x, y, z, depth === 0)
    : Infinity;
}

/** Conservative C0 radius about an arbitrary center. */
export function condensationBoundingRadius3(
  de: CondensationDE3,
  center: readonly [number, number, number] = [0, 0, 0],
): number {
  let radius = 0;
  for (const emitter of de.emitters) {
    radius = Math.max(
      radius,
      Math.hypot(
        emitter.center[0] - center[0],
        emitter.center[1] - center[1],
        emitter.center[2] - center[2],
      ) + emitter.radius,
    );
  }
  return radius;
}

export interface CondensationEmitter4 extends CondensationEmitterBase {
  invM: number[];
  invT: [number, number, number, number];
  center: [number, number, number, number];
}

export interface CondensationDE4 {
  emitters: CondensationEmitter4[];
  depthBand: ResolvedCondensationDepthBand;
}

/**
 * C0's 4D union distance. The authored solid is embedded at local w=0, so
 * the local distance is hypot(max(sdShape(xyz), 0), w), not an extrusion.
 * `atRoot` is word depth 0, where a hidden emitter is skipped.
 */
export function condensationDistance4(
  de: CondensationDE4,
  x: number,
  y: number,
  z: number,
  w: number,
  atRoot = false,
): number {
  let best = Infinity;
  for (const emitter of de.emitters) {
    if (atRoot && emitter.rootHidden === true) continue;
    const m = emitter.invM;
    const t = emitter.invT;
    const qx = m[0] * x + m[1] * y + m[2] * z + m[3] * w + t[0];
    const qy = m[4] * x + m[5] * y + m[6] * z + m[7] * w + t[1];
    const qz = m[8] * x + m[9] * y + m[10] * z + m[11] * w + t[2];
    const qw = m[12] * x + m[13] * y + m[14] * z + m[15] * w + t[3];
    const sd = shapeSdf(emitter.shape, qx, qy, qz);
    const d = emitter.sigmaMin * Math.hypot(Math.max(sd, 0), qw);
    if (d < best) best = d;
  }
  return best;
}

export function condensationTerm4(
  de: CondensationDE4,
  depth: number,
  sigmaAcc: number,
  x: number,
  y: number,
  z: number,
  w: number,
): number {
  return condensationDepthEnabled(de.depthBand, depth)
    ? sigmaAcc *
        SHAPE_MARCH_SAFETY *
        condensationDistance4(de, x, y, z, w, depth === 0)
    : Infinity;
}

/**
 * The transport's SIGNED 4D closed-solid field. The hypot estimator above
 * is a distance to the flat {sd ≤ 0, w = 0} — ZERO throughout that
 * interior — so it has no negative region for a signed inside traversal
 * to read (the measured 4D envelope arm resolved nothing off it; both
 * engines crawled identically and the agreement was vacuous). The signed
 * field is the intrinsic solid's field plus the flat's distance as a
 * penalty: `sigmaMin · sdShape(xyz) + |w|`, union min over emitters.
 * Where the displayed slice carries the flat (the canonical composition:
 * w-untouched lifts, w0 = 0, a w-preserving rotor) the penalty vanishes
 * IDENTICALLY and the field is exactly the 3D solid field. Off it the
 * penalty forms a lens-shaped slab around the flat whose failures are
 * honest refusals — never the invented interior the bare 3D form would
 * have traversed. The CPU oracle for `surface-de-gpu.ts`'s core4
 * `transportSolidField`.
 */
export function condensationSignedDistance4(
  de: CondensationDE4,
  x: number,
  y: number,
  z: number,
  w: number,
): number {
  let best = Infinity;
  for (const emitter of de.emitters) {
    const m = emitter.invM;
    const t = emitter.invT;
    const qx = m[0] * x + m[1] * y + m[2] * z + m[3] * w + t[0];
    const qy = m[4] * x + m[5] * y + m[6] * z + m[7] * w + t[1];
    const qz = m[8] * x + m[9] * y + m[10] * z + m[11] * w + t[2];
    const qw = m[12] * x + m[13] * y + m[14] * z + m[15] * w + t[3];
    const sd = shapeSdf(emitter.shape, qx, qy, qz);
    const d = emitter.sigmaMin * sd + Math.abs(qw);
    if (d < best) best = d;
  }
  return best;
}

export function condensationBoundingRadius4(de: CondensationDE4): number {
  let radius = 0;
  for (const emitter of de.emitters) {
    radius = Math.max(radius, Math.hypot(...emitter.center) + emitter.radius);
  }
  return radius;
}

/**
 * The mesh emitter's DECLARED-RESOLUTION interior treatment (the transport
 * contract's closed-solid section): the world-unit cap on the closed-solid
 * boundary query's interior stride over a mesh-bearing union's declared
 * field, or `null` when no emitter carries a mesh — the query unchanged,
 * byte-identically.
 *
 * The mesh lattice's interior is not a certified stepping bound: nodes
 * within a cell radius of the surface store the blanket `-2r`, so the
 * field's magnitude overstates the interior clearance (deep nodes store
 * `sd − r`, also more negative than the clearance). The declared treatment
 * owns that: the optical solid IS the lattice's own negative region — the
 * same declared wall the display's primary march draws — and the interior
 * march steps at most one declared cell (`r · the part's own pose scale ·
 * the emitter affine's σ_min`, the cell's smallest world extent) per stride,
 * so no declared wall is crossed by more than the declared resolution
 * between samples. The tightest mesh member's cap is the session's (a cap
 * can only slow, never unsound). The source generators bake the cap as a
 * literal and the fixture's CPU twin takes it from this one definition, so
 * every realization clamps identically.
 */
export function condensationMeshDeclaredStrideCap(
  emitters: readonly { shape: ShapeSpec; sigmaMin: number }[],
): number | null {
  let cap: number | null = null;
  for (const emitter of emitters) {
    for (const part of emitter.shape.parts) {
      const prim = part.primitive;
      if (prim.kind !== "mesh") continue;
      const world =
        bakeMeshSdf(prim.meshId).cellRadius *
        resolvePoseScale(part.pose) *
        emitter.sigmaMin;
      if (cap === null || world < cap) cap = world;
    }
  }
  return cap;
}

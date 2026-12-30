import {
  condensationHasFutureDepth,
  condensationTerm3,
  condensationTraversalDepth,
} from "../shape/condensation-de";
import {
  FOOTPRINT_DEPTH_FLOOR,
  SURFACE_FOLD_BOXFOLD,
  SURFACE_FOLD_NONE,
  SURFACE_FOLD_SPHEREFOLD,
} from "../bounds/surface-de-state";
import type {
  SurfaceChaosDE,
  SurfaceDE,
  SurfaceFoldKind,
} from "../bounds/surface-de-state";
import { SHAPE_MARCH_SAFETY, shapeSdf } from "../shape/shapes";
import type { SymmetryPlane } from "../shape/types";

/**
 * The small rules every 3D descent kernel asks while it walks: which
 * root pieces are hidden and which predecessor a chain admits.
 */

/**
 * ROOT VISIBILITY: whether a descent skips `map` at global level `depth`.
 *
 * `Transform.opacity` weighs the deposit of a point by the map that made it,
 * so opacity 0 on map `k` removes exactly the top-level piece `F_k(A)` from
 * the picture. The attractor `A` is unchanged: images of that piece under the
 * other maps still show, and so does any place a visible map also covers. The
 * descent inverts maps OUTERMOST FIRST, so the first A map of a chain is the
 * one that would have deposited the point, and the whole rule is "do not
 * admit a hidden map there, admit it at every level below". That is why
 * dropping the map from the system (what weight 0 means) is wrong: it changes
 * the shape at every scale.
 *
 * Every live chain sits at the same global depth, so the gate reads the loop
 * depth and carries no chain state. Under a hybrid schedule the first A level
 * is the one past the B prefix, which is the map `flame.ts` weighs a
 * scheduled deposit by. `map` may equally be a condensation emitter: C0 at
 * the A root is the emitter's own top-level piece.
 *
 * THE BOUNDS ARE UNCHANGED AND STAY SOUND. Every ball in the build encloses
 * the whole of `A`, so it encloses the visible part. Dropping root
 * candidates drops only lower bounds on pieces nobody draws, certificates
 * included, so no hidden piece shortens the march.
 */
export function surfaceRootHides(
  map: { rootHidden?: true },
  depth: number,
  rootDepth: number,
): boolean {
  return map.rootHidden === true && depth === rootDepth;
}

/** Wildcard chain state used at the reverse root and through scheduled B. */
export const SURFACE_CHAOS_WILDCARD = 0xffffffff;

/** Whether reverse candidate `predecessorState` is admitted beneath a chain
 * whose current outer state is `currentState`. Exported for CPU mirrors and
 * focused oracle tests; shaders use the identical bit test. */
export function surfaceChaosAllows(
  chaos: SurfaceChaosDE | undefined,
  currentState: number,
  predecessorState: number,
): boolean {
  return (
    chaos === undefined ||
    currentState === SURFACE_CHAOS_WILDCARD ||
    (chaos.predecessorMasks[currentState] & (1 << predecessorState)) !== 0
  );
}

/**
 * One sector step of the kaleidoscope sweep: turn `(x, y, z)`
 * BACKWARD by `2*pi/order` in `plane`, writing into `out` so the descent's
 * hot loop never allocates.
 *
 * This is the TRANSPOSE of `affine.ts`'s `symmetryRotation(plane, +step)`
 * — copy `k` rotates forward after its base map, so descending through that
 * copy un-rotates first — and `symmetryRotation` is `rotationMatrixXYZ` with
 * a single nonzero Euler angle, i.e. the plain right-handed rotation fixing
 * the plane's complementary axis. Transposing flips the sign of `sin` alone,
 * which is why one `(cos, sin)` pair of the FORWARD step drives every sector.
 *
 * The three branches are the plane-vocabulary rename of the legacy
 * `x`/`y`/`z` axis branches — `yz`/`xz`/`xy` in that same order, same
 * arithmetic — so the swept group is bit-identically the one this always
 * swept. A `w`-plane never reaches here (the 3D surface descent is only
 * built for flat systems); the `else` keeps the legacy branchless shape
 * rather than paying a throw in the descent's hot loop, and
 * {@link buildSurfaceDE} rejects one up front.
 */
export function stepSector(
  plane: SymmetryPlane,
  c: number,
  s: number,
  x: number,
  y: number,
  z: number,
  out: number[],
): void {
  if (plane === "yz") {
    out[0] = x;
    out[1] = c * y + s * z;
    out[2] = -s * y + c * z;
  } else if (plane === "xz") {
    out[0] = c * x - s * z;
    out[1] = y;
    out[2] = s * x + c * z;
  } else {
    out[0] = c * x + s * y;
    out[1] = -s * x + c * y;
    out[2] = z;
  }
}

/** Whether any map expands into fold branches — such systems descend via
 * {@link descendFold}'s wide frontier instead of the affine ladder body
 * (which `beamWidth` parameterizes; the fold frontier has one measured
 * width, {@link SURFACE_FOLD_BEAM_WIDTH}). Exported for
 * `surface-grid.ts`'s estimator choice: fold systems price
 * their empty-space floors with the plain descent — the estimator the
 * fold GLSL actually marches — instead of the refined one. */
export function deHasFolds(de: SurfaceDE): boolean {
  for (const m of de.maps) {
    if (m.foldKind !== SURFACE_FOLD_NONE) return true;
  }
  return false;
}

/** Inverse-branch count of a fold family — 1 for a plain affine map. */
export function foldBranchCount(kind: SurfaceFoldKind): number {
  return kind === SURFACE_FOLD_NONE
    ? 1
    : kind === SURFACE_FOLD_BOXFOLD
      ? 27
      : kind === SURFACE_FOLD_SPHEREFOLD
        ? 3
        : 81;
}

export function scheduledCondensationTerm3(
  de: SurfaceDE,
  depth: number,
  scale: number,
  x: number,
  y: number,
  z: number,
  currentState = SURFACE_CHAOS_WILDCARD,
): number {
  if (!de.condensation) return Infinity;
  const aDepth = depth - (de.schedule?.depth ?? 0);
  if (aDepth < 0) return Infinity;
  // The A root carries the wildcard, so word depth 0, where a hidden emitter
  // is skipped, always takes this branch.
  if (!de.chaos || currentState === SURFACE_CHAOS_WILDCARD) {
    return condensationTerm3(de.condensation, aDepth, scale, x, y, z);
  }
  const band = de.condensation.depthBand;
  if (aDepth < band.minDepth || aDepth > band.maxDepth) return Infinity;
  let best = Infinity;
  for (let i = 0; i < de.condensation.emitters.length; i++) {
    const state = de.chaos.emitterStateIndices[i];
    if (!surfaceChaosAllows(de.chaos, currentState, state)) continue;
    const emitter = de.condensation.emitters[i];
    const m = emitter.invM;
    const t = emitter.invT;
    const qx = m[0] * x + m[1] * y + m[2] * z + t[0];
    const qy = m[3] * x + m[4] * y + m[5] * z + t[1];
    const qz = m[6] * x + m[7] * y + m[8] * z + t[2];
    const value = emitter.sigmaMin * shapeSdf(emitter.shape, qx, qy, qz);
    if (value < best) best = value;
  }
  return scale * SHAPE_MARCH_SAFETY * best;
}

export function scheduledCondensationHasFutureDepth(
  de: SurfaceDE,
  nextDepth: number,
): boolean {
  if (!de.condensation) return false;
  const aDepth = nextDepth - (de.schedule?.depth ?? 0);
  return (
    aDepth < 0 ||
    (de.maps.length > 0 &&
      condensationHasFutureDepth(de.condensation.depthBand, aDepth))
  );
}

/** The descend bodies' `stateBallRadius` closure, shared with
 * {@link expandPreBandStamps} so the expansion's escape test reads the same
 * ball the walk's own eviction test does. */
export function stateRadiusOf(
  de: SurfaceDE,
  state: number,
  levelR: number,
): number {
  return state >= 0 &&
    de.maps[state] !== undefined &&
    de.maps[state].stateBoundRadius !== undefined
    ? de.maps[state].stateBoundRadius
    : levelR;
}

/**
 * Is this the finite band's LAST level: recursive maps present and no
 * descendant of the level's children can hold an enabled C0? Every child's
 * own C0 term is folded as it is generated, so the subtree below holds
 * nothing, and a child's ball certificate would bound the plain attractor
 * instead of the band's union: marched, those certificates drew a finite
 * band's phantom attractor surfaces, content past the levels the band
 * names (the unbounded default keeps the limit set, rightly). So at the
 * last level the affine descent family folds no certificate, stops after
 * the level and skips the chains' ball terminals, in both dimensions and
 * every mirror (CPU, GLSL value and hit-info, WGSL affine/affine4). The
 * fold frontier ports the same rule with its own term inventory: the
 * candidate's ball certificate, the spherefold mid branch's shell bound,
 * the evicted chain's drop floor and the depth-cap ball terminal are all
 * gated, the loop ends with the level, and the terminal section keeps only
 * the condensation terms (CPU descendFold/descendFold4, GLSL
 * SURFACE_FOLDS value form, WGSL fold/fold4). Emitter-only systems (no
 * recursive maps) and unbounded bands never reach this state, which keeps
 * them value-identical.
 */
export function condensationLastLevel(
  de: { maps: readonly unknown[]; condensation?: unknown },
  futureCondensation: boolean,
): boolean {
  return (
    de.condensation !== undefined && de.maps.length > 0 && !futureCondensation
  );
}

/**
 * Depth needed before every chain's tracked piece is smaller than the
 * caller's own resolution (brief §3.3): a chain at depth `d`
 * tracks a piece of diameter `<= 2R·slowestSigma^d`, so once that is
 * under `footprint` — the marcher's cone width `eps·t` at the current
 * step — deeper levels resolve sub-footprint detail and an in-sphere cap
 * terminal is a hit AT THAT RESOLUTION (`previewMaxDepth`'s own
 * argument, made per-query instead of per-frame). `footprint <= 0` (and
 * NaN) disables the cap: today's frame-wide depth, bit-identical.
 * Validity is depth-independent — every cap terminal is a certified
 * bound for its chain's piece at ANY depth — so a capped estimate is
 * still a true lower bound, merely coarser.
 */
export function footprintDepthCap(de: SurfaceDE, footprint: number): number {
  if (de.maps.length === 0) {
    return condensationTraversalDepth(de, de.maxDepth);
  }
  // A finite prefix has a non-stationary alphabet/bound sequence; the
  // classic logarithmic exponent prices repeated A levels only.
  if (de.schedule) return de.maxDepth;
  if (!(footprint > 0)) return de.maxDepth;
  const cap = Math.ceil(
    Math.log(footprint / (2 * de.boundingRadius)) / Math.log(de.slowestSigma),
  );
  return Math.min(de.maxDepth, Math.max(FOOTPRINT_DEPTH_FLOOR, cap));
}

/** The descent's return value for a running min: the folded terms' min
 * floored by the depth-0 sphere bound, then un-scaled by the final lens.
 * The loop's own tail and every {@link estimateDistanceRefined} cutoff exit
 * land here, as do the 4D twin's, so an early exit cannot drift from the full result it stands
 * in for. */
export function descentValue(
  best: number,
  sphereBound: number,
  finalScale: number,
): number {
  let d = best;
  if (sphereBound > d) d = sphereBound;
  return d * finalScale;
}

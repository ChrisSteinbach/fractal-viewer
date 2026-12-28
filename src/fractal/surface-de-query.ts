import type { SurfaceChaosDE } from "./surface-de-state";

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

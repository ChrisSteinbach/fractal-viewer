import type {
  CondensationDE4,
  CondensationDepthBand,
} from "../shape/condensation-de";
import type {
  SurfaceChaosDE,
  SurfaceEligibilityStatus,
  SurfaceFoldKind,
  SurfaceFoldRadii,
  SurfaceLensKind,
} from "./surface-de-state";
import type { MapSigmas } from "./surface-de-transforms";
import type { SurfaceNativeCalibration } from "../look/surface-pattern";
import type { HybridSchedule, SymmetryParams } from "../shape/types";
import type { Vec4 } from "../shape/vec";

/**
 * The 4D Surface estimator's prepared state: the descriptor
 * `buildSurfaceDE4` returns and what it is made of. What a fold, a
 * schedule or a chaos graph means is `surface-de-state.ts`'s, imported.
 *
 * "The module doc" in a comment here is the header of `surface-de-4d.ts`.
 */

/** `prepareChaosGame4`'s no-symmetry default, duplicated here because it is
 * private there (exactly `surface-de-state.ts`'s `NO_SYMMETRY` situation); order 1
 * is the identity expansion for any plane and any twist. */
export const NO_SYMMETRY4: SymmetryParams = { order: 1, plane: "xz" };

/** What {@link analyzeSurfaceSystem4} feeds the 4D DE build. Same shape as
 * 3D's `SurfaceEligibility` — final-transform bookkeeping included (see
 * {@link analyzeSurfaceSystem4}'s doc for the one place its gate
 * deliberately diverges from 3D's). */
export interface SurfaceEligibility4 {
  /** See 3D's `SurfaceEligibility.status`. */
  status: SurfaceEligibilityStatus;
  /** Human-readable blockers; non-empty exactly when `ineligible`. */
  reasons: string[];
  /** Worst per-map `sigma_max / sigma_min` over active maps, `1` = perfectly
   * conformal. */
  anisotropy: number;
  /** Suggested march step multiplier in (0, 1]; meaningful only when not
   * `ineligible`. */
  stepScale: number;
  /** Sigmas of the LIFTED (`toTransform4`) maps, indexed like `transforms`. */
  sigmas: MapSigmas[];
}

/** One origin-centred global-depth bound in a scheduled 4D descent. */
export interface SurfaceLevelBound4 {
  radius: number;
  escapeRadius: number;
}

/** One BASE (un-rotated) inverted map of the 4D DE — the direct analogue of
 * 3D's `SurfaceDEMap`. Kaleidoscope copies are not slots: the
 * descent sweeps sectors around these — see the module doc's SYMMETRY
 * section. */
export interface SurfaceDE4Map {
  /** Row-major 4x4 `inv(M_i)` — the base map's inverse linear part. The
   * sector sweep un-rotates the chain point (and, under a slab query, its
   * half-extent) by {@link SurfaceSymmetry4.stepBack} BEFORE applying this
   * (kaleidoscope copies rotate AFTER the base map, so their inverses
   * un-rotate first). */
  invM: number[];
  /** `-inv(M_i) . t_i`. */
  invT: Vec4;
  /**
   * The map's own POST-AFFINE inverse ({@link Transform4.post4}), or
   * `null` when the map authors none — 3D's `SurfaceDEMap.postInvM` one
   * dimension up. The forward per-copy map is `Rot_k ∘ P ∘ V ∘ A`, so the
   * descent un-rotates (the sector sweep), un-posts (THIS — per map, the
   * sweep carrying the copy dependence), then runs the branch/affine
   * inverse machinery. `null` skips, byte-identically.
   */
  postInvM: number[] | null;
  /** The post's inverse translation `−P⁻¹.m · P.t` — `null` with
   * {@link postInvM}. */
  postInvT: Vec4 | null;
  /** Smallest singular value of the authored post-affine, or 1 when it is
   * absent/identity. Fold region floors are measured after un-post and use
   * this to return to outer space; {@link foldSigma} already prices it in
   * the branch/core factor. */
  postSigmaMin: number;
  /** Smallest singular value of the FORWARD map — the certified contraction
   * factor multiplied into the running `dr` product. */
  sigmaMin: number;
  /** Which input transform this slot inverts — the index into the caller's
   * `transforms`, for per-transform coloring. The sector sweep
   * replaced what would have been a symmetry expansion, so this array stays
   * base-sized at any order and no two slots ever share a base map. */
  baseIndex: number;
  /** Compact graph-directed state; absent on chi-free and scheduled B maps. */
  stateIndex?: number;
  /** The map's top-level piece is never drawn: `SurfaceDEMap.rootHidden`,
   * read through the same `surfaceRootHides`. */
  rootHidden?: true;
  /** An authored opacity above 0: `SurfaceDEMap.rootOpacity`. */
  rootOpacity?: number;
  /** Per-component certified ball for the DESCENT's local frame, the 3D
   * `SurfaceDEMap.stateBoundCenter`/`stateBoundRadius` twins (`Vec4`
   * because this module's points are 4D). The centre is the component's
   * fitted one projected onto the kaleidoscope generator's fixed subspace
   * (see the build's projection note); present only when the selection
   * graph has more than one component, absent keeps the origin ball. */
  stateBoundCenter?: Vec4;
  stateBoundRadius?: number;
  /** The slot's fold family (3D's fold fields one dimension
   * up), `SURFACE_FOLD_NONE` for a plain affine slot. A fold slot iterates
   * `w·V(Mp + t)`, so the descent expands its inverse into
   * {@link foldBranchCount4} branch preimages per application. */
  foldKind: SurfaceFoldKind;
  /** `1/w` of the fold variation (`1` when none) — the descent divides the
   * chain point by the weight before un-folding. */
  foldInvW: number;
  /** `|w| · sigmaMin` for a fold slot (`sigmaMin` when none) — the
   * certified per-branch contraction floor the chain scale multiplies. */
  foldSigma: number;
  /** The fold's authored lengths in branch-algebra form — the
   * classic set at foldKind `SURFACE_FOLD_NONE`, where nothing reads it.
   * Same field 3D's `SurfaceDEMap` carries. */
  foldRadii: SurfaceFoldRadii;
  /** Smallest singular value of `inv(M)` = `1 / sigma_max(M)` —
   * branch-and-bound stage-2 data (the sigma-form skip's constant). */
  invMSigmaMin: number;
  /** `|invT|` — stage-2's translation norm (origin-centered here:
   * this module never adopted 3D's probe-fit centred ball, so the stage-2
   * bounds price the plain `invT` forms — see the build's bounding-radius
   * comment for why a centred port must NOT mirror 3D blindly). */
  invTNorm: number;
  /** `invM^T · invT / |invT|` — the directional child-radius skip's
   * direction (zero vector when `invT` is zero). */
  bnbDir: Vec4;
}

/** The kaleidoscope the 4D descent sweeps instead of expanding — 3D's
 * `SurfaceSymmetry` one dimension up. */
export interface SurfaceSymmetry4 {
  /** Effective sector count — `effectiveSymmetryOrder` against the FULL
   * transform list, exactly as `prepareChaosGame4` clamps it. `1` = no
   * kaleidoscope, and the descent then skips sector rotation entirely. */
  order: number;
  /** Row-major 4x4 of ONE BACKWARD sector step: the TRANSPOSE of the forward
   * copy rotation `symmetryRotation4(plane, 2π/order, twist)` — the exact
   * call `prepareChaosGame4` rotates copy 1 by, so the PLANE_SIGN convention
   * rides in instead of being re-derived, and the transpose is the exact
   * inverse because the generator is orthogonal. One whole MATRIX where 3D
   * ships a `(cos, sin)` pair: transposing a single-plane rotation flips the
   * sign of sin alone, but a double rotation carries two angles, so the
   * matrix is the honest step. The descent walks sectors incrementally off
   * it — no per-sector transcendentals — and the GLSL mirror gets it as a
   * single `mat4` uniform. Only ~identity at order 1 (cos 2π rounds), so —
   * exactly as in 3D — the descent's order-1 short circuit is what actually
   * guarantees bit-identical non-kaleidoscope behavior, not these entries. */
  stepBack: number[];
}

/** Everything {@link estimateDistance4} needs, precomputed — the 4D
 * analogue of 3D's `SurfaceDE`, final-transform lens included
 * (post-verdict — see the module doc's landing note). */
export interface SurfaceDE4 {
  /** One inverse map per ACTIVE input transform (weight-0 maps contribute no
   * slot — they are never selected, so they add nothing to the attractor),
   * and kaleidoscope copies contribute none either: {@link symmetry} is
   * swept around every entry, so this array is base-sized at any
   * order. */
  maps: SurfaceDE4Map[];
  /** Reverse graph support, omitted for absent/all-one chi. */
  chaos?: SurfaceChaosDE;
  /** Finite B-prefix inverse maps and global-depth bounds. */
  schedule?: SurfaceScheduleDE4;
  /** Condensation set C0, omitted completely on emitter-free systems. */
  condensation?: CondensationDE4;
  /** Kaleidoscope sectors swept around every {@link maps} entry. */
  symmetry: SurfaceSymmetry4;
  /** Bounding-hypersphere radius of the RAW attractor (pre-final-transform),
   * probed by a seeded 4D chaos game and padded. */
  boundingRadius: number;
  /** Radius bounding the VISIBLE set `F(attractor)` — equals
   * `boundingRadius` when there is no final transform. */
  visibleBoundingRadius: number;
  /** Radial color band of the VISIBLE set: the seeded probe's 4D
   * bounds-center — final transform applied, so this is the PLOTTED set —
   * and the [minD, maxD] range of the probe points' distances from it: the
   * exact quantities `buildColors4`'s `"radius"` mode normalizes with. The
   * surface radius ramp maps this band onto [0, 1] so the full palette is
   * in play the way the cloud's is; the old `|q| / visibleBoundingRadius`
   * normalizer compressed every hit into the narrow sub-band
   * `[minD, maxD] / visR4` of the ramp — in 4D a slice's content spans a
   * thin radial shell of the whole ball, so entire frames rendered in one
   * near-uniform hue and read as "the palette is incorrect". Probe-seeded
   * attractor-frame constants: deterministic per system, invariant under
   * rotor spins and slice moves, so coloring still never swims as the pose
   * changes (the property the old denominator was chosen for). */
  radiusBand: { center: Vec4; minD: number; maxD: number };
  /** `ESCAPE_FACTOR * boundingRadius` — descent past this cannot help. */
  escapeRadius: number;
  /** Camera-independent p03/p97 calibration of the native rings/sheets
   * carriers. Derived from 256 evenly-strided points of the RAW seeded probe;
   * final lenses and the live rotor/slice never enter this compact wire. */
  patternCalibration: SurfaceNativeCalibration;
  /** Descent depth cap, sized so the SLOWEST contraction chain resolves
   * features below `DEPTH_RESOLUTION`. */
  maxDepth: number;
  /** 4D twin of SurfaceDE.slowestSigma: the largest certified per-level
   * shrink, retained so camera-dependent deep zoom can extend maxDepth by
   * exactly the number of levels its smaller footprint needs. */
  slowestSigma: number;
  /** How many descent chains {@link estimateDistance4} refines in
   * parallel. Widths 1/2 are the classic greedy chain and the paired A/B
   * chains; widths 3/4 add the rank-3/4 VALIDITY slots — extra chains that
   * hold the level's rank-3/4 candidates ONLY while their points are
   * in-sphere (an escaped rank-3/4 candidate folds its refined certificate
   * instead, exactly as it would without the slots), so levels with three
   * or four simultaneous in-sphere branches no longer drop the excess
   * uncounted.
   * {@link buildSurfaceDE4} always emits 4 (see the 3D twin's module doc
   * for the measured verdict); 1 and 2 exist so tests can pin each
   * mechanism. */
  beamWidth: 1 | 2 | 3 | 4;
  /** March step multiplier from {@link analyzeSurfaceSystem4}. */
  stepScale: number;
  /** Pre-inverted final-transform lens (the plotted set is `F(attractor)`),
   * or `null`. Applied ONCE to the query point; the result is un-scaled by
   * its `sigmaMin`. Validity transfers dimension-free:
   * `dist(q, F(A)) >= sigma_min(F) * dist(F^-1(q), A)` holds in any
   * dimension (see the module doc's VALIDITY TRANSFERS VERBATIM section), so
   * the slice lower-bound argument is unaffected by the lens. Mutually
   * exclusive with {@link foldFinal}. The lens's own post-affine folds
   * INTO these rows (inv(P∘A) composed at build time), exactly 3D's
   * affine-lens treatment. */
  final: { invM: number[]; invT: Vec4; sigmaMin: number } | null;
  /** Pure-fold or supported swirl FINAL lens (3D's `foldFinal` one
   * dimension up), or `null`. When set, {@link final} is `null` and the
   * public estimators route through `descendLens4`: the lens fold expands
   * into ONE round of branch root descents around the untouched cores.
   * `invM`/`invT` invert the lens's AFFINE part; `invW`/`absW` carry the
   * variation weight; `sigmaMin` is the product of the separated affine minima
   * (the per-branch descent factor is `absW · sigma_branch · sigmaMin`).
   * A lens post-affine rides as its own factor (`postInvM`/`postInvT`,
   * un-applied by descendLens4 BEFORE its branch sweep) — the branch
   * enumeration sits between P⁻¹ and the affine inverse. Its
   * `postSigmaMin` prices branch-region floors in outer space. `null` plus
   * a unit factor skips. A swirl uses the shared dimension-free certificate
   * and the FULL four-coordinate radius for its inverse angle, preserving
   * z/w. `swirlRadius` bounds its pre-variation affine ball, and the stored
   * `swirlLipschitz` divides both distance and primary-hit epsilon. It admits only
   * point queries: inverse swirl bends a slab segment ({@link slabExact4}). */
  foldFinal: {
    invM: number[];
    invT: Vec4;
    sigmaMin: number;
    foldKind: SurfaceLensKind;
    invW: number;
    absW: number;
    /** The lens fold's authored lengths, in the same branch-algebra form
     * the base maps carry. */
    foldRadii: SurfaceFoldRadii;
    /** Origin radius before a swirl lens; unused by fold lenses. */
    swirlRadius?: number;
    /** Certified global inverse bound, stored as an upward-rounded f32. */
    swirlLipschitz?: number;
    /** The lens's own post-affine inverse, or `null`. */
    postInvM: number[] | null;
    postInvT: Vec4 | null;
    postSigmaMin: number;
  } | null;
}

/** `SurfacePrepareOptions`' 4D twin. The ball is the origin's, so there is no
 * other centre to ask for. */
export interface SurfacePrepareOptions4 {
  condensationDepthBand?: CondensationDepthBand;
  schedule?: HybridSchedule | null;
}

export interface SurfaceDE4BuildOptions extends SurfacePrepareOptions4 {
  /** `SurfaceDEBuildOptions.patternless`'s 4D twin. */
  patternless?: boolean;
}

export interface SurfaceScheduleDE4 {
  maps: SurfaceDE4Map[];
  depth: number;
  bounds: SurfaceLevelBound4[];
}

/** The two fractal-native carrier values produced by the 4D surface shade
 * descent. They are normalized against the RAW attractor's origin-centred
 * bounding radius, exactly like the GLSL/WGSL `rings` and `sheets` extras. */
export interface SurfaceNativeCarriers4 {
  rings: number;
  sheets: number;
}

import {
  condensationHasFutureDepth,
  condensationTerm3,
  condensationTraversalDepth,
} from "./condensation-de";
import { SHAPE_MARCH_SAFETY, shapeSdf } from "./shapes";
import {
  SURFACE_CHAOS_WILDCARD,
  surfaceChaosAllows,
  surfaceRootHides,
} from "./surface-de-query";
import {
  ESCAPE_FACTOR,
  FOOTPRINT_DEPTH_FLOOR,
  SURFACE_FOLD_BOXFOLD,
  SURFACE_FOLD_MANDELBOX,
  SURFACE_FOLD_NONE,
  SURFACE_FOLD_SPHEREFOLD,
} from "./surface-de-state";
import type { SurfaceDE, SurfaceFoldKind } from "./surface-de-state";
import type { SurfaceNativeCarrierSample } from "./surface-pattern";
import {
  SURFACE_LENS_SWIRL,
  inverseSwirlInto,
  swirlMarchInverseLipschitz,
} from "./swirl-lens";
import type { SymmetryPlane, Vec3 } from "./types";

export { SURFACE_LENS_SWIRL } from "./swirl-lens";
export {
  fitEnclosingBall,
  chaosComponentIds,
  coverageProbeWindows,
  rootVisibleProbeIndices,
} from "./surface-de-bounds";
export { analyzeSurfaceSystem, buildSurfaceDE } from "./surface-de-build";
export {
  MAX_SURFACE_CHAOS_STATES,
  buildSurfaceChaosDE,
} from "./surface-de-inverses";
export {
  surfaceRootHides,
  SURFACE_CHAOS_WILDCARD,
  surfaceChaosAllows,
} from "./surface-de-query";
export {
  CONFORMAL_RATIO,
  CONTRACTION_LIMIT,
  NEAR_SINGULAR_SIGMA,
  NEAR_ZERO_FOLD_WEIGHT,
  PROBE_POINTS,
  PROBE_SEED,
  RADIUS_PAD,
  ESCAPE_FACTOR,
  FOOTPRINT_DEPTH_FLOOR,
  DEPTH_RESOLUTION,
  MAX_DESCENT_DEPTH,
  SPHEREFOLD_LIPSCHITZ,
  SPHEREFOLD_MID_MIN_R,
  CLASSIC_SURFACE_FOLD_RADII,
  surfaceFoldRadii,
  SURFACE_FOLD_NONE,
  SURFACE_FOLD_BOXFOLD,
  SURFACE_FOLD_SPHEREFOLD,
  SURFACE_FOLD_MANDELBOX,
  SYM_PLANE_CODE,
  surfaceOriginVisibleRadius,
} from "./surface-de-state";
export type {
  SurfaceFoldRadii,
  SurfaceFoldKind,
  SurfaceLensKind,
  SurfaceEligibilityStatus,
  SurfaceEligibility,
  SurfaceLevelBound,
  SurfaceDEMap,
  SurfaceSymmetry,
  SurfaceBall,
  SurfaceDE,
  SurfaceDEBuildOptions,
  SurfaceScheduleDE,
  SurfaceChaosDE,
} from "./surface-de-state";
export {
  hasActiveVariations,
  pureFoldVariation,
  foldLipschitz,
  singularValues3,
  transformStageSigmas,
  transformSeparatedSigmas,
  transformSigmas,
  emitterOnlySurfaceBandRefusal,
  surfaceAllHiddenRefusal,
  condensationDeepBandRefusal,
  dedupeScheduleTransforms,
  emitterOnlySurfaceScheduleRefusal,
} from "./surface-de-transforms";
export type { MapSigmas } from "./surface-de-transforms";

/**
 * Surface distance estimation for an affine IFS.
 *
 * The chaos game applies maps FORWARD to a moving point; a distance
 * estimator (DE) applies INVERSE maps to an arbitrary query point, tracking
 * accumulated contraction so the final distance can be un-scaled — the KIFS
 * "dr *= scale" bookkeeping generalised to maps that are not folds of each
 * other. This module is the dependency-free CPU oracle the GLSL sphere-tracer
 * mirrors (`src/app/surface-material.ts`), the same oracle discipline as
 * `flame.ts` <-> `flame-gpu.ts`.
 *
 * VALIDITY. For an invertible affine `f` with linear part `M`,
 *
 *     dist(p, f(A)) >= sigma_min(M) * dist(f^-1(p), A)
 *
 * where `sigma_min` is the smallest singular value — equality only for
 * conformal maps (rotation/reflection + uniform scale), which is why
 * conformality determines eligibility quality. Using `sigma_min` (never the
 * mean or `sigma_max`) keeps the bound a true LOWER bound for anisotropic
 * maps: conservative = slower march, never overshoot artifacts. Combined with
 * the base case `dist(q, A) >= |q| - R` (the attractor sits inside the
 * bounding sphere of radius `R`), every branch of inverse-map descent yields
 * a certified bound for ITS piece of the attractor:
 *
 *     dist(p, f_j(A)) >= sigma_min_j * (|f_j^-1(p)| - R)
 *
 * A FULL bound on `dist(p, A) = min_j dist(p, f_j(A))` would need the whole
 * exponential branch tree, so {@link estimateDistance} descends a BEAM of
 * {@link SurfaceDE.beamWidth} chains (width 1 = the classic greedy descent
 * into the branch whose inverse image lands nearest the origin), unrolling
 * the recursion
 *
 *     dist(q, A) >= min( certificates of the NON-descended siblings,
 *                        sigma_min_g * dist(inv_g(q), A) )
 *
 * into: the min over every level's non-descended escaped-sibling
 * certificates, terminated by each descended chain's own final bound. A
 * descended candidate's shallow certificate is deliberately NOT folded in —
 * the next level refines that chain deeper, which is what keeps the
 * estimate tight near the surface (the classic KIFS last-value formula,
 * plus a sibling safety net so surfaces reachable through a shallower
 * branch are not overshot). Every term folded into the min is a valid lower
 * bound for ITS piece, so beam selection can never break validity — it only
 * decides which branches get REFINED instead of frozen (or, for in-sphere
 * branches, covered at all).
 *
 * Branches whose images stay INSIDE the sphere carry no positive
 * certificate; a level with more simultaneous in-sphere branches than the
 * beam has slots drops the excess uncounted, and the residual risk of that
 * drop is what the eligibility analysis' `stepScale` fudge (and the
 * marcher's hit epsilon) absorbs. Width 1 drops ANY second in-sphere
 * branch, and the beam harness (`scripts/surface-beam.harness.ts`)
 * measured that overshooting for real across the board — worst on the
 * doubleRotation profile (2 maps, sigma 0.93/0.22: max excess ~19% of R),
 * but also on plain shipped presets (default 10.8%R, spiral 8.6%R,
 * pyramid 6.2%R), with no per-map sigma threshold separating the clean
 * systems from the overshooting ones — so the paired chains are
 * unconditional (~1.7-1.8x width 1's inverse applications, violations
 * collapse to the fp-noise floor on every measured 2-map system AND every
 * preset, and tightness IMPROVES since the second chain refines the
 * barely-escaped sibling certificates the 4D DE spike measured every
 * ghost back to); width 1 remains only as the tests' pin of the
 * single-chain mechanism. Width 2's own measured residual — levels with
 * 3+ SIMULTANEOUS in-sphere branches still dropped the excess (jerusalem
 * 3.6%R, m >= 3 slow maps ~2%R, sigma >= 0.96 ~2%R) — is
 * closed by the two VALIDITY SLOTS production builds add (width 4): a
 * second insert-shift ladder tracks each level's rank-3/4 candidates
 * exactly (fed by everything the top-2 ladder evicts), and those continue
 * as extra chains ONLY while in-sphere — the branches that carry no
 * positive certificate, whose silent drop was the invalidity — folding
 * the ordinary guarded certificate the moment they escape and no cap
 * terminal at all (see descend's terminal note). In-sphere keys are
 * negative and escaped keys positive, so the four slots hold EVERY
 * in-sphere branch until they run out — exhaustive coverage for m <= 2
 * (at most 4 candidates a level). Measured (harness rerun, CLOUD=300k,
 * refined estimator, at the 128-level depth ceiling): jerusalem
 * 38 violations @3.6%R -> 4 @0.003%R, default/spiral/pyramid/dodecahedron
 * -> 0, sigma-0.96 sweep real excess 2.3e-2 -> 0 (the surviving counts
 * are sub-5e-7 deep-descent fp noise), repro3 109 @2.1%R -> 85 @1.2%R
 * (m = 3 keeps dropping past four slots at its 127-level depth, and
 * wanderer terminals tick its void false hits 0 -> 2/435 — see descend's
 * terminal note), preset void false hits stay 0 everywhere, and cost
 * lands within +/-5% of width 2 on clean presets (validity slots only
 * occupy when a 3rd in-sphere branch EXISTS at a level) and +28% worst
 * (menger). The one profile no finite width can repair stays disclosed:
 * kaleidoscope copies of a ZERO-TRANSLATION near-isometric map tie their
 * image norms exactly, every chain re-spawns all `order` tied copies each
 * level (an order^depth tie tree), and rank selection cannot split exact
 * ties — repro2+sym4y holds ~9.8%R refined.
 *
 * Escaped-sibling certificates fold REFINED on the production path
 * (the 4D spike's ghost-eliminator carried back down): before a
 * non-descended escaped candidate freezes, one more Hutchinson level is
 * applied to its own inverse image ({@link estimateDistanceRefined}),
 * lifting the barely-escaped near-zero certificates that width 2 alone
 * still let false-hit in genuine voids (the beam harness record, w2 base:
 * voidFalseHit default 3/271, sierpinski 6/307, pyramid 6/251,
 * jerusalem 2/318 — rendered as smooth "balloon" membranes across
 * attractor voids). Measured after the port (same harness, CLOUD=300k):
 * width-2 refined voidFalseHits drop to 0 on EVERY system measured
 * (kaleidoscope stress profile included), tightness improves (sierpinski
 * DE/D p10 0.451 -> 0.646), validity is unchanged on every shipped preset
 * (jerusalem's residual stayed 3.6%R until the width-4 validity
 * slots above closed it), and cost lands at ~2-4x inverse applications
 * over base thanks to the fold-time laziness guard.
 * Disclosed interaction, noted with those slots: kaleidoscope orders >= 3
 * multiply every branch, so the >= 3 simultaneous in-sphere drops that
 * break strict validity get COMMON there, and refinement — by raising
 * certificates elsewhere — exposes more of the invalid min the dropped
 * branches leave behind. Measured: the slow-map stress profile
 * (repro2+sym4y) deepens from 5.1%R to 9.8%R max excess; a fast-map
 * kaleidoscope (sierpinski x order-3 z) goes from 0 measured violations
 * (but 3/140 void probes ghosting) to 2/200 probes overshooting <= 2.6%R
 * (and 0 ghosts) — opposite-signed errors from the same dropped
 * branches, and the refined direction is the visually benign one. The
 * GLSL tracer marches the refined estimator; plain
 * {@link estimateDistance} remains the tests' mechanism seam alongside
 * width 1. Two properties worth noting:
 *
 * - A query point ON the attractor can never yield a positive bound: its
 *   true ancestor branch keeps the greedy image inside the sphere at every
 *   depth, so the estimate falls through to `<= 0` (a hit).
 * - Deep in a VOID, every image escapes within a few levels and the positive
 *   certificates measure the void's depth — the march crosses voids instead
 *   of stalling on the (useless, negative) bounding-sphere bound.
 *
 * SYMMETRY: SECTOR SWEEP, NOT A WEDGE FOLD. A kaleidoscope of
 * order `n` replicates every base map `f_i` into `n` copies `g_k . f_i`,
 * where `g_k` is the rotation by `2*pi*k/n` in `symmetry.plane` applied
 * AFTER the base map (`chaos-game.ts`'s `postRotations`). Those copies used
 * to be MATERIALISED: {@link buildSurfaceDE} emitted `n * m` composed
 * inverse maps and the GLSL mirror carried them in fixed 24-slot uniform
 * arrays, so high orders on multi-map systems were gated out of the mode
 * entirely by a slot budget. {@link SurfaceDE.maps} now holds the `m` BASE
 * inverses only, and the descent walks the `n` sectors by rotating each
 * chain point ONE step (`Rot_plane(-2*pi/n)`, the copy rotation's transpose)
 * per sector — `inv(M_i) . Rot_k^T . q` re-associated as
 * `inv(M_i) . (Rot_k^T . q)`. The uniform arrays are base-sized for ANY
 * order, while the candidate set, its enumeration ORDER (sector-major,
 * exactly the old slot order, so the insert-shift ladders break ties
 * identically), every key, every certificate and every terminal are the
 * ones the expansion produced. The beam, the validity slots and the
 * march-epsilon cutoff exits are therefore untouched — this is a
 * repacking, and the validity argument above carries over verbatim
 * instead of needing a new one. Order 1 skips the rotation entirely, so
 * every non-kaleidoscope system (every shipped preset) stays bit-for-bit
 * on its old numbers.
 *
 * WHY NOT THE KIFS FOLD. The tempting move is to fold the query into the
 * fundamental wedge by its own angle and scan the base maps once — O(m)
 * instead of O(n*m). It is UNSOUND here, and not marginally. The DE must
 * LOWER-bound the true distance, and `dist(p, A) = min over group
 * elements g of dist(g^-1 p, .)`; a fold commits to ONE `g` chosen by `p`'s
 * angle, so it minimises over a SUBSET and can only come out too HIGH — the
 * march steps through the surface. The argument that makes classic KIFS
 * mirror folds legitimate does not transfer: for a reflection across a
 * plane bounding a half-space `H` that CONTAINS the piece `S`,
 * `|q' - s|^2 - |q - s|^2 = 4 (q.n)(s.n) >= 0` for every `q, s` in `H`, so
 * folding provably cannot lose the argmin. Rotations admit no such
 * inequality, and this composition's pieces `f_i(A)` are not wedge-contained
 * in the first place — `g_k` is applied AFTER `f_i`, so a base map may land
 * its image at any angle whatsoever. Concretely at order 4 with `f_i(A)` a
 * blob at angle 5 deg: a query at 85 deg already sits INSIDE the fold's own
 * wedge [0, 90), so the fold keeps `k = 0` and certifies `2 sin 40 = 1.29`,
 * while the copy at 95 deg is `2 sin 5 = 0.17` away — a 7x over-estimate at
 * a point the fold does not even treat as a boundary case. Scanning the
 * fold's sector plus its two NEIGHBOURS repairs exactly what the inequality
 * `cos(wrap(d - k*alpha)) <= cos(wrap(d))` covers — with `q` and the piece
 * both inside ONE closed wedge, `|d| <= alpha` forces every `|k| >= 2`
 * sector to be no closer, so three sectors suffice — but its hypothesis is
 * precisely the wedge containment this composition does not give. A per-map
 * fold (choose `k` from the angle of `t_i` rather than of `p`) does recover
 * the exact per-map certificate MINIMUM in O(1), because the key and the
 * certificate are both monotone in the image radius — but only for
 * CONFORMAL maps, and the mode deliberately admits anisotropic ("degraded")
 * systems where that argmin has no closed form. It would be a fold that
 * stops being a lower bound exactly where the eligibility ladder is already
 * weakest. The sweep keeps the whole candidate set and pays O(n*m) inverse
 * applications, the same count the expansion paid; the SLOT budget, which
 * is what actually gated the mode, is what this change removes.
 *
 * BLEND. `SymmetryParams.blend` fades the rotated copies' SELECTION WEIGHTS
 * (`prepareChaosGame`), never their geometry, and the expansion never read
 * it: every copy sat in the DE's support at any blend, `0` included. The
 * sweep matches that inclusion rule exactly — `order` is the only symmetry
 * field it reads — so no blend value moves the estimated surface, just as
 * none did before.
 *
 * PURE-FOLD MAPS: THE FOLD-BRANCH SWEEP. Maps whose variation
 * list is exactly ONE active fold-family entry (`boxfold`, `spherefold`,
 * `mandelbox`) are the one variation class with a sound descent
 * extension: `T = w·V(M p + t)` is a genuine COMPOSITION (a blended list
 * is a weighted SUM of maps — no branch decomposition exists, so blends
 * stay ineligible forever), and each fold `V` is piecewise
 * affine-or-conformal, so `V(Y) = union over cells c of B_c(Y ∩ cell_c)`
 * and
 *
 *     dist(u, V(Y)) = min_c dist(u, B_c(Y ∩ cell_c))
 *                  >= min_c sigma_c · dist(B_c^-1(u), Y)
 *
 * — dropping each cell intersection only SHRINKS a term (distance to a
 * subset is >= distance to the set), so enumerating every branch
 * UNCONDITIONALLY — no validity-region tests; a branch whose cell the
 * attractor never occupies just contributes a loose-but-true term — keeps
 * the whole estimate a lower bound. `dist(q, w·X) = |w|·dist(q/w, X)`
 * absorbs the weight (negative `w` included: both folds are odd). Every
 * branch child enters the SAME candidate stream as an affine map's single
 * child — same key `pScale·(r − R)`, same certificate, same ladders,
 * validity slots, refinement and cutoff exits — so the beam's validity
 * argument above is branch-source agnostic and carries over verbatim.
 * The branches, in enumeration order (`b` ascending; the GLSL mirrors the
 * order exactly):
 *
 * - `boxfold` (27 = 3^3): per axis, output `u_a` has affine preimages
 *   `u_a` (in-box), `2 − u_a` (folded from above), `−2 − u_a` (folded
 *   from below) — each branch a reflection + translation ISOMETRY,
 *   sigma_c = 1 exactly. Axis selectors nest x-fastest:
 *   `b = selX + 3·selY + 9·selZ`.
 * - `spherefold` (3): with `mR² = 0.25`, `fR² = 1` fixed
 *   (`variations.ts`'s `sphereFoldFactor`): OUTER identity `v = u`
 *   (sigma 1), INNER `v = u/4` (the forward ×4 inflation is conformal,
 *   sigma exactly 4), MID unit-sphere inversion `v = u/|u|²` (an
 *   involution). The mid branch is conformal with LOCAL scale, not one
 *   sigma; for cell points `|x| <= 1`,
 *   `|u − Inv(x)| = |u' − x| / (|u'||x|) >= |u|·|u' − x|`, so the branch
 *   descends with the query-dependent certified factor `|u|`. Below
 *   `|u| = SPHEREFOLD_MID_MIN_R` the inversion image would overflow the
 *   GLSL mirror's f32, so the descent folds the shell bound
 *   `pScale·|w|·(1 − |u|)` instead — the mid piece lives in the u-space
 *   shell `1 <= |·| <= 2`, so that bound is ~`pScale·|w|`, never a
 *   near-zero ghost term.
 * - `mandelbox` (81 = 3·27): `V = sphereFold ∘ boxFold`, so the inverse
 *   chains each spherefold branch (order as above) through the box
 *   expansion of ITS output: `b = boxIndex + 27·sphereIndex`.
 *
 * Unconditional enumeration alone is VALID but measurably useless for the
 * spherefold family: the mid branch's inversion is the one inverse map
 * that DEFEATS the "inverse maps expand, so wanderers escape" dichotomy
 * the affine descent's terminals rest on, and spurious never-escaping
 * chains fold vacuous negative cap terminals across genuine voids
 * (measured: ~2/3 of void probes false-hitting). The repair is the REGION
 * FLOOR: every branch's OUTPUT region is known exactly (box id [−1,1]
 * per axis, up/down half-lines; spherefold outer outside the unit ball,
 * inner inside radius 2, mid the shell between — composites max the two
 * transported bounds), `regionDist(u)` is a certified lower bound on the
 * distance to that branch's piece, and each chain carries the strongest
 * `scale·|w|·regionDist` certificate its branch history ever earned.
 * Selection keys, folded certificates and cap terminals are all raised
 * to the chain's floor; a chain whose floor is still 0 took an exact
 * preimage at every level and is therefore ON the attractor up to the
 * telescoped contraction — the full mechanism, its measured numbers and
 * the width-{@link SURFACE_FOLD_BEAM_WIDTH} frontier that replaces the
 * four ladder slots live on {@link descendFold}.
 *
 * Bookkeeping: the child is `inv(M)·(branch preimage of q/w) + invT` —
 * the SAME `invM`/`invT` an affine map descends through — and the
 * branch's certified factor is `|w|·sigma_c·sigma_min(M)`, i.e.
 * {@link SurfaceDEMap.foldSigma} (`|w|·sigma_min`) times the branch's own
 * conformal sigma. ELIGIBILITY gates the composite's contraction on the
 * Lipschitz bound `|w|·L_V·sigma_max(M) < CONTRACTION_LIMIT` with
 * `L_boxfold = 1` and `L_spherefold = L_mandelbox = 4` (the ×4 inner
 * region is the worst branch) — which also caps every certified branch
 * factor below 1, since `|w|·L_V·sigma_min <= 0.999·sigma_min/sigma_max`
 * — and floors `|w|` itself at {@link NEAR_ZERO_FOLD_WEIGHT}: the
 * contraction bound only ever IMPROVES as `w -> 0`, but the descent
 * divides by `w`, so a near-zero weight must be refused rather than
 * admitted. Anisotropy stays `sigma_max/sigma_min` of `M` alone: every
 * branch is conformal, so the fold contributes ratio 1. Consequences
 * worth naming: the shipped Mandelbox preset (`mandelbox 1.2` blended
 * with `linear 0.25`) still reads "uses variations". A pure-fold FINAL
 * transform is eligible: the lens is applied ONCE to the
 * query point, so its branches expand into one round of root descents —
 * {@link descendLens} lifts this exact branch/sigma/region-floor
 * vocabulary to the query level and leaves the descent cores untouched
 * (`final` stays null when `foldFinal` is set). No contraction gate
 * applies to the lens: an un-iterated map needs none, exactly like the
 * affine lens.
 * A supported pure SWIRL final uses the same outer wrapper with one exact
 * inverse and a global inverse-Lipschitz certificate from `swirl-lens.ts`.
 * The pre-swirl radius cap is qualified in `docs/swirl-surface-lens.md`;
 * weight/post resizing cannot evade it. The inverse order is un-post,
 * un-weight, inverse-swirl, inverse-affine. Recursive swirl and blends stay
 * refused, and the 4D twin keeps nonzero slab segments refused.
 *
 * MEASURED VERDICT (scripts/surface-beam.harness.ts section 4,
 * CLOUD=300k, both estimators): on the two-map stress pairs — boxfold,
 * boxfold(-w)+affine, spherefold, mandelbox, boxfold x order-3 — jittered
 * and uniform violations are 0 everywhere, DEEP void false hits
 * (> 0.15R, the refinement work's ghost proxy) are 0 everywhere, the cutoff
 * contract is exact, and the only exact-class reading is the spherefold
 * pair's 6/100 at 5.5e-5 = 0.0024%R — deep-descent fp noise, two orders
 * under a marcher epsilon. The shipped mandelboxKifs preset (12 maps,
 * 8x81 + 4x27 branches) carries the one real disclosed residual: an
 * EXACT-class erosion tail of 77 probes at 4.4e-3 = 0.22%R — the fold
 * edition of the more-in-sphere-branches-than-slots drop, width-
 * bound (frontier 24 measures 0.06%R at 3x the applications) and far
 * inside the affine precedent (repro3's disclosed 1.2%R, jittered) —
 * with every off-attractor and void column at 0 at that density; the
 * 60k probe set reaches the refined tail OFF-attractor (j1@7.7e-4 =
 * 0.039%R) and erodes it to 1.66%R (base 0.92%R), so the harness gates
 * the production estimator per class — base for folds, whose
 * off-attractor and void columns are 0 at both densities — and
 * discloses the refined fold rows. Inverse applications:
 * ~13/call on the boxfold pairs, ~175-232 on the spherefold/mandelbox
 * pairs, ~1400-2040 on the preset (map visits; each visit expands the
 * map's branches). The 0.05R-0.15R "shallow void" band reads high on the
 * dust-like sphere-family pairs — that band measures the fold bounds'
 * LOOSENESS (median DE/D 0.13-0.20 vs the affine presets' 0.61-0.84),
 * not fabricated hits; the harness's DEEP_VOID_FACTOR doc carries the
 * argument.
 *
 * BRANCH-AND-BOUND / PROBE-FIT-BALL ADDENDUM (same harness, re-measured): the
 * branch-and-bound skip cut the per-branch transforms behind those visit
 * counts ~75x on the preset (fine counter, fold-cost-split harness:
 * 18,252 -> 243.5 transforms/call) at byte-identical estimates, and the
 * probe-fit ball then moved every fold pair's R (boxfold 0.78 -> 0.69,
 * boxfold-w+affine 0.84 -> 0.48, spherefold 2.31 -> 1.71, mandelbox
 * 2.30 -> 1.88; the preset's near-origin-symmetric attractor keeps
 * ~R 1.98), lifting DE/D medians (boxfold pair 0.630 -> 0.701,
 * -w+affine 0.613 -> 0.777) and dropping visit counts (spherefold pair
 * 182 -> 135). Values on centered systems are unchanged (origin ball
 * kept). One disclosure moved WITH the probe set, not the estimator: the
 * mandelbox pair's smaller ball re-scales the R-relative uniform probe
 * cloud, which now samples a pre-existing weak spot at
 * p ~ [0.99, 1.93, 0.05] — trueD 0.646 (0.34R) but estimate 0.0123,
 * reading 1/200 in the deep-void column. Verified BIT-IDENTICAL under
 * the origin ball at the old radius (the old probe set just never landed
 * there), and above the marcher's real acceptance epsilon at typical hit
 * distances (~0.006) — a slow-march spot of the known in-sphere
 * floor-0-drop residual class, not a rendered ghost and not a
 * probe-fit-ball regression.
 */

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
function footprintDepthCap(de: SurfaceDE, footprint: number): number {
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

export type SurfaceNativeCarrierContext = Pick<
  SurfaceDE,
  | "maps"
  | "schedule"
  | "chaos"
  | "symmetry"
  | "boundingRadius"
  | "boundCenter"
  | "escapeRadius"
  | "maxDepth"
>;

/** Scratch triple for the native-carrier sector sweep. Calibration runs only
 * during the synchronous DE build, and the public evaluator never re-enters
 * itself, so one module-owned tuple keeps its inner loop allocation-free. */
const NATIVE_CARRIER_SWEEP = [0, 0, 0];

/**
 * Production CPU oracle for the surface shaders' native-trap trajectories.
 * `sourcePoint` is already in the RAW attractor frame: final-transform lenses
 * are deliberately absent from this evaluator. Affine systems mirror the
 * shader's width-4 ladder trajectory; any fold base map selects the fold
 * shader's deliberately greedy width-1 shading path.
 */
export function evaluateSurfaceNativeCarriers(
  de: SurfaceDE,
  sourcePoint: Vec3,
): SurfaceNativeCarrierSample {
  return evaluateSurfaceNativeCarriersRaw(
    de,
    sourcePoint[0],
    sourcePoint[1],
    sourcePoint[2],
  );
}

export function evaluateSurfaceNativeCarriersRaw(
  de: SurfaceNativeCarrierContext,
  sourceX: number,
  sourceY: number,
  sourceZ: number,
): SurfaceNativeCarrierSample {
  for (const map of de.maps) {
    if (map.foldKind !== SURFACE_FOLD_NONE) {
      return evaluateFoldSurfaceNativeCarriersRaw(
        de,
        sourceX,
        sourceY,
        sourceZ,
      );
    }
  }
  return evaluateAffineSurfaceNativeCarriersRaw(de, sourceX, sourceY, sourceZ);
}

/** Width-4 affine shading trajectory: the primary chain's rings/sheets see
 * every candidate carried by the top-2 plus rank-3/4 spill ladders. */
function evaluateAffineSurfaceNativeCarriersRaw(
  de: SurfaceNativeCarrierContext,
  sourceX: number,
  sourceY: number,
  sourceZ: number,
): SurfaceNativeCarrierSample {
  const { order, plane, stepCos, stepSin } = de.symmetry;
  const rootDepth = de.schedule?.depth ?? 0;
  let rings = 1;
  let sheets = 1;
  const chainX = [sourceX, 0, 0, 0];
  const chainY = [sourceY, 0, 0, 0];
  const chainZ = [sourceZ, 0, 0, 0];
  const chainScale = [1, 1, 1, 1];
  const chainState = [
    SURFACE_CHAOS_WILDCARD,
    SURFACE_CHAOS_WILDCARD,
    SURFACE_CHAOS_WILDCARD,
    SURFACE_CHAOS_WILDCARD,
  ];
  const chainLive = [true, false, false, false];
  const key = [1e30, 1e30, 1e30, 1e30];
  const pointX = [0, 0, 0, 0];
  const pointY = [0, 0, 0, 0];
  const pointZ = [0, 0, 0, 0];
  const scale = [1, 1, 1, 1];
  const radius = [0, 0, 0, 0];
  const pointState = [
    SURFACE_CHAOS_WILDCARD,
    SURFACE_CHAOS_WILDCARD,
    SURFACE_CHAOS_WILDCARD,
    SURFACE_CHAOS_WILDCARD,
  ];

  for (let depth = 0; depth < de.maxDepth; depth++) {
    if (!chainLive[0] && !chainLive[1] && !chainLive[2] && !chainLive[3]) {
      break;
    }
    key.fill(1e30);
    pointX.fill(0);
    pointY.fill(0);
    pointZ.fill(0);
    scale.fill(1);
    radius.fill(0);

    const inB = de.schedule !== undefined && depth < de.schedule.depth;
    const levelMaps = inB ? de.schedule!.maps : de.maps;
    const sectorOrder = inB ? 1 : order;
    const childBound = de.schedule
      ? de.schedule.bounds[Math.min(depth + 1, de.schedule.depth)]
      : null;
    const R = childBound ? childBound.radius : de.boundingRadius;
    const bcX = childBound ? childBound.center[0] : de.boundCenter[0];
    const bcY = childBound ? childBound.center[1] : de.boundCenter[1];
    const bcZ = childBound ? childBound.center[2] : de.boundCenter[2];
    const escapeRadius = childBound ? childBound.escapeRadius : de.escapeRadius;

    for (let chain = 0; chain < 4; chain++) {
      if (!chainLive[chain]) continue;
      const parentScale = chainScale[chain];
      const parentState = chainState[chain];
      let sectorX = chainX[chain];
      let sectorY = chainY[chain];
      let sectorZ = chainZ[chain];
      for (let k = 0; k < sectorOrder; k++) {
        if (k > 0) {
          stepSector(
            plane,
            stepCos,
            stepSin,
            sectorX,
            sectorY,
            sectorZ,
            NATIVE_CARRIER_SWEEP,
          );
          sectorX = NATIVE_CARRIER_SWEEP[0];
          sectorY = NATIVE_CARRIER_SWEEP[1];
          sectorZ = NATIVE_CARRIER_SWEEP[2];
        }
        for (const map of levelMaps) {
          if (surfaceRootHides(map, depth, rootDepth)) continue;
          if (
            !inB &&
            !surfaceChaosAllows(de.chaos, parentState, map.stateIndex!)
          ) {
            continue;
          }
          const childState = inB
            ? SURFACE_CHAOS_WILDCARD
            : (map.stateIndex ?? SURFACE_CHAOS_WILDCARD);
          const im = map.invM;
          const it = map.invT;
          // The map's own post-affine inverse — the descent's un-post
          // stage, mirrored so the carrier calibration samples the same
          // geometry the descent estimates.
          let pX = sectorX;
          let pY = sectorY;
          let pZ = sectorZ;
          if (map.postInvM !== null && map.postInvT !== null) {
            const pm = map.postInvM;
            const pt = map.postInvT;
            pX = pm[0] * sectorX + pm[1] * sectorY + pm[2] * sectorZ + pt[0];
            pY = pm[3] * sectorX + pm[4] * sectorY + pm[5] * sectorZ + pt[1];
            pZ = pm[6] * sectorX + pm[7] * sectorY + pm[8] * sectorZ + pt[2];
          }
          const imageX = im[0] * pX + im[1] * pY + im[2] * pZ + it[0];
          const imageY = im[3] * pX + im[4] * pY + im[5] * pZ + it[1];
          const imageZ = im[6] * pX + im[7] * pY + im[8] * pZ + it[2];
          const r = Math.hypot(imageX - bcX, imageY - bcY, imageZ - bcZ);
          const candidateKey = parentScale * (r - R);
          const childScale = parentScale * map.sigmaMin;
          let evictedKey = candidateKey;
          let evictedX = imageX;
          let evictedY = imageY;
          let evictedZ = imageZ;
          let evictedScale = childScale;
          let evictedR = r;
          let evictedState = childState;

          if (candidateKey < key[0]) {
            evictedKey = key[1];
            evictedX = pointX[1];
            evictedY = pointY[1];
            evictedZ = pointZ[1];
            evictedScale = scale[1];
            evictedR = radius[1];
            evictedState = pointState[1];
            key[1] = key[0];
            pointX[1] = pointX[0];
            pointY[1] = pointY[0];
            pointZ[1] = pointZ[0];
            scale[1] = scale[0];
            radius[1] = radius[0];
            pointState[1] = pointState[0];
            key[0] = candidateKey;
            pointX[0] = imageX;
            pointY[0] = imageY;
            pointZ[0] = imageZ;
            scale[0] = childScale;
            radius[0] = r;
            pointState[0] = childState;
          } else if (candidateKey < key[1]) {
            evictedKey = key[1];
            evictedX = pointX[1];
            evictedY = pointY[1];
            evictedZ = pointZ[1];
            evictedScale = scale[1];
            evictedR = radius[1];
            evictedState = pointState[1];
            key[1] = candidateKey;
            pointX[1] = imageX;
            pointY[1] = imageY;
            pointZ[1] = imageZ;
            scale[1] = childScale;
            radius[1] = r;
            pointState[1] = childState;
          }

          if (evictedKey < key[2]) {
            key[3] = key[2];
            pointX[3] = pointX[2];
            pointY[3] = pointY[2];
            pointZ[3] = pointZ[2];
            scale[3] = scale[2];
            radius[3] = radius[2];
            pointState[3] = pointState[2];
            key[2] = evictedKey;
            pointX[2] = evictedX;
            pointY[2] = evictedY;
            pointZ[2] = evictedZ;
            scale[2] = evictedScale;
            radius[2] = evictedR;
            pointState[2] = evictedState;
          } else if (evictedKey < key[3]) {
            key[3] = evictedKey;
            pointX[3] = evictedX;
            pointY[3] = evictedY;
            pointZ[3] = evictedZ;
            scale[3] = evictedScale;
            radius[3] = evictedR;
            pointState[3] = evictedState;
          }
        }
      }
    }

    rings = Math.min(rings, radius[0] / R);
    sheets = Math.min(sheets, Math.abs(pointY[0]) / R);
    for (let chain = 0; chain < 4; chain++) chainLive[chain] = false;
    if (key[0] < 1e29 && radius[0] <= escapeRadius) {
      chainX[0] = pointX[0];
      chainY[0] = pointY[0];
      chainZ[0] = pointZ[0];
      chainScale[0] = scale[0];
      chainState[0] = pointState[0];
      chainLive[0] = true;
    }
    if (key[1] < 1e29 && radius[1] <= escapeRadius) {
      chainX[1] = pointX[1];
      chainY[1] = pointY[1];
      chainZ[1] = pointZ[1];
      chainScale[1] = scale[1];
      chainState[1] = pointState[1];
      chainLive[1] = true;
    }
    if (key[2] < 1e29 && radius[2] <= R) {
      chainX[2] = pointX[2];
      chainY[2] = pointY[2];
      chainZ[2] = pointZ[2];
      chainScale[2] = scale[2];
      chainState[2] = pointState[2];
      chainLive[2] = true;
    }
    if (key[3] < 1e29 && radius[3] <= R) {
      chainX[3] = pointX[3];
      chainY[3] = pointY[3];
      chainZ[3] = pointZ[3];
      chainScale[3] = scale[3];
      chainState[3] = pointState[3];
      chainLive[3] = true;
    }
  }

  return {
    rings: Math.min(1, Math.max(0, rings)),
    sheets: Math.min(1, Math.max(0, sheets)),
  };
}

/** Width-1 fold shading trajectory: strict lowest floored candidate over the
 * complete sector/base-map/fold-branch stream at every level. */
function evaluateFoldSurfaceNativeCarriersRaw(
  de: SurfaceNativeCarrierContext,
  sourceX: number,
  sourceY: number,
  sourceZ: number,
): SurfaceNativeCarrierSample {
  const { order, plane, stepCos, stepSin } = de.symmetry;
  const rootDepth = de.schedule?.depth ?? 0;
  let rings = 1;
  let sheets = 1;
  let chX = sourceX;
  let chY = sourceY;
  let chZ = sourceZ;
  let chScale = 1;
  let chFloor = 0;
  let chState = SURFACE_CHAOS_WILDCARD;

  for (let depth = 0; depth < de.maxDepth; depth++) {
    const inB = de.schedule !== undefined && depth < de.schedule.depth;
    const levelMaps = inB ? de.schedule!.maps : de.maps;
    const sectorOrder = inB ? 1 : order;
    const childBound = de.schedule
      ? de.schedule.bounds[Math.min(depth + 1, de.schedule.depth)]
      : null;
    const R = childBound ? childBound.radius : de.boundingRadius;
    const bcX = childBound ? childBound.center[0] : de.boundCenter[0];
    const bcY = childBound ? childBound.center[1] : de.boundCenter[1];
    const bcZ = childBound ? childBound.center[2] : de.boundCenter[2];
    const escapeRadius = childBound ? childBound.escapeRadius : de.escapeRadius;
    let lowestKey = Infinity;
    let lowestR = 0;
    let lowestAbsY = 0;
    let lowestX = 0;
    let lowestY = 0;
    let lowestZ = 0;
    let lowestScale = 1;
    let lowestFloor = 0;
    let lowestState = SURFACE_CHAOS_WILDCARD;
    const parentScale = chScale;
    const parentFloor = chFloor;
    let sectorX = chX;
    let sectorY = chY;
    let sectorZ = chZ;

    for (let k = 0; k < sectorOrder; k++) {
      if (k > 0) {
        stepSector(
          plane,
          stepCos,
          stepSin,
          sectorX,
          sectorY,
          sectorZ,
          NATIVE_CARRIER_SWEEP,
        );
        sectorX = NATIVE_CARRIER_SWEEP[0];
        sectorY = NATIVE_CARRIER_SWEEP[1];
        sectorZ = NATIVE_CARRIER_SWEEP[2];
      }

      for (const map of levelMaps) {
        if (surfaceRootHides(map, depth, rootDepth)) continue;
        if (!inB && !surfaceChaosAllows(de.chaos, chState, map.stateIndex!)) {
          continue;
        }
        const im = map.invM;
        const it = map.invT;
        // The map's own post-affine inverse — the descent's un-post stage,
        // mirrored so the fold-carrier calibration samples the same
        // geometry the fold frontier estimates (applied BEFORE the
        // un-weighted u-space point below, exactly the forward map's
        // affine -> variations -> post order read backwards).
        let postX = sectorX;
        let postY = sectorY;
        let postZ = sectorZ;
        if (map.postInvM !== null && map.postInvT !== null) {
          const pm = map.postInvM;
          const pt = map.postInvT;
          postX = pm[0] * sectorX + pm[1] * sectorY + pm[2] * sectorZ + pt[0];
          postY = pm[3] * sectorX + pm[4] * sectorY + pm[5] * sectorZ + pt[1];
          postZ = pm[6] * sectorX + pm[7] * sectorY + pm[8] * sectorZ + pt[2];
        }
        const kind = map.foldKind;
        const branchCount = foldBranchCount(kind);
        const absW = map.foldSigma / map.sigmaMin;
        const regionAbsW =
          map.postInvM === null ? absW : absW * map.postSigmaMin;
        const fr = map.foldRadii;
        const wall = fr.wall;
        const wall2 = 2 * wall;

        let ux = 0;
        let uy = 0;
        let uz = 0;
        let ru = 0;
        let px0 = 0;
        let px1 = 0;
        let px2 = 0;
        let py0 = 0;
        let py1 = 0;
        let py2 = 0;
        let pz0 = 0;
        let pz1 = 0;
        let pz2 = 0;
        let dxUp = 0;
        let dxDn = 0;
        let dyUp = 0;
        let dyDn = 0;
        let dzUp = 0;
        let dzDn = 0;
        let vx = 0;
        let vy = 0;
        let vz = 0;
        let sphereSigma = 1;
        let sphereRegionDistance = 0;

        if (kind !== SURFACE_FOLD_NONE) {
          ux = postX * map.foldInvW;
          uy = postY * map.foldInvW;
          uz = postZ * map.foldInvW;
          if (kind === SURFACE_FOLD_BOXFOLD) {
            px0 = ux;
            px1 = wall2 - ux;
            px2 = -wall2 - ux;
            py0 = uy;
            py1 = wall2 - uy;
            py2 = -wall2 - uy;
            pz0 = uz;
            pz1 = wall2 - uz;
            pz2 = -wall2 - uz;
            dxUp = Math.max(ux - wall, 0);
            dxDn = Math.max(-wall - ux, 0);
            dyUp = Math.max(uy - wall, 0);
            dyDn = Math.max(-wall - uy, 0);
            dzUp = Math.max(uz - wall, 0);
            dzDn = Math.max(-wall - uz, 0);
          } else {
            ru = Math.hypot(ux, uy, uz);
          }
        }

        for (let branch = 0; branch < branchCount; branch++) {
          let preX: number;
          let preY: number;
          let preZ: number;
          let branchSigma: number;
          let branchRegionDistance = 0;

          if (kind === SURFACE_FOLD_NONE) {
            preX = postX;
            preY = postY;
            preZ = postZ;
            branchSigma = map.sigmaMin;
          } else {
            if (
              kind === SURFACE_FOLD_SPHEREFOLD ||
              (kind === SURFACE_FOLD_MANDELBOX && branch % 27 === 0)
            ) {
              const piece =
                kind === SURFACE_FOLD_SPHEREFOLD
                  ? branch
                  : Math.floor(branch / 27);
              if (piece === 0) {
                vx = ux;
                vy = uy;
                vz = uz;
                sphereSigma = 1;
                sphereRegionDistance = Math.max(fr.fixedR - ru, 0);
              } else if (piece === 1) {
                vx = fr.innerScale * ux;
                vy = fr.innerScale * uy;
                vz = fr.innerScale * uz;
                sphereSigma = fr.innerSigma;
                sphereRegionDistance = Math.max(ru - fr.outputR, 0);
              } else {
                if (ru < fr.midMinR) {
                  if (kind === SURFACE_FOLD_MANDELBOX) branch += 26;
                  continue;
                }
                const invR2 = fr.fixedR2 / (ru * ru);
                vx = ux * invR2;
                vy = uy * invR2;
                vz = uz * invR2;
                sphereSigma = ru * fr.invFixedR;
                sphereRegionDistance = Math.max(
                  Math.max(fr.fixedR - ru, ru - fr.outputR),
                  0,
                );
              }

              if (kind === SURFACE_FOLD_MANDELBOX) {
                px0 = vx;
                px1 = wall2 - vx;
                px2 = -wall2 - vx;
                py0 = vy;
                py1 = wall2 - vy;
                py2 = -wall2 - vy;
                pz0 = vz;
                pz1 = wall2 - vz;
                pz2 = -wall2 - vz;
                dxUp = Math.max(vx - wall, 0);
                dxDn = Math.max(-wall - vx, 0);
                dyUp = Math.max(vy - wall, 0);
                dyDn = Math.max(-wall - vy, 0);
                dzUp = Math.max(vz - wall, 0);
                dzDn = Math.max(-wall - vz, 0);
              }
            }

            if (kind === SURFACE_FOLD_SPHEREFOLD) {
              preX = vx;
              preY = vy;
              preZ = vz;
              branchRegionDistance = sphereRegionDistance;
            } else {
              const boxBranch =
                kind === SURFACE_FOLD_BOXFOLD ? branch : branch % 27;
              const selectX = boxBranch % 3;
              const selectY = Math.floor(boxBranch / 3) % 3;
              const selectZ = Math.floor(boxBranch / 9);
              preX = selectX === 0 ? px0 : selectX === 1 ? px1 : px2;
              preY = selectY === 0 ? py0 : selectY === 1 ? py1 : py2;
              preZ = selectZ === 0 ? pz0 : selectZ === 1 ? pz1 : pz2;
              const distX =
                selectX === 0
                  ? Math.max(dxUp, dxDn)
                  : selectX === 1
                    ? dxUp
                    : dxDn;
              const distY =
                selectY === 0
                  ? Math.max(dyUp, dyDn)
                  : selectY === 1
                    ? dyUp
                    : dyDn;
              const distZ =
                selectZ === 0
                  ? Math.max(dzUp, dzDn)
                  : selectZ === 1
                    ? dzUp
                    : dzDn;
              // Hot calibration path: the inputs are finite fold-region
              // distances, so mirror shader `length` directly instead of
              // paying Math.hypot's general-purpose rescaling cost.
              const boxRegionDistance = Math.sqrt(
                distX * distX + distY * distY + distZ * distZ,
              );
              branchRegionDistance =
                kind === SURFACE_FOLD_BOXFOLD
                  ? boxRegionDistance
                  : Math.max(
                      sphereRegionDistance,
                      sphereSigma * boxRegionDistance,
                    );
            }
            branchSigma = map.foldSigma * sphereSigma;
          }

          const imageX = im[0] * preX + im[1] * preY + im[2] * preZ + it[0];
          const imageY = im[3] * preX + im[4] * preY + im[5] * preZ + it[1];
          const imageZ = im[6] * preX + im[7] * preY + im[8] * preZ + it[2];
          const dx = imageX - bcX;
          const dy = imageY - bcY;
          const dz = imageZ - bcZ;
          const r = Math.sqrt(dx * dx + dy * dy + dz * dz);
          let candidateFloor = parentFloor;
          if (branchRegionDistance > 0) {
            candidateFloor = Math.max(
              candidateFloor,
              parentScale * regionAbsW * branchRegionDistance,
            );
          }
          let key = parentScale * (r - R);
          if (candidateFloor > 0 && candidateFloor > key) key = candidateFloor;
          if (key < lowestKey) {
            lowestKey = key;
            lowestR = r;
            lowestAbsY = Math.abs(imageY);
            lowestX = imageX;
            lowestY = imageY;
            lowestZ = imageZ;
            lowestScale = parentScale * branchSigma;
            lowestFloor = candidateFloor;
            lowestState = inB
              ? SURFACE_CHAOS_WILDCARD
              : (map.stateIndex ?? SURFACE_CHAOS_WILDCARD);
          }
        }
      }
    }

    if (lowestKey === Infinity) break;
    rings = Math.min(rings, lowestR / R);
    sheets = Math.min(sheets, lowestAbsY / R);
    if (lowestR > escapeRadius) break;
    chX = lowestX;
    chY = lowestY;
    chZ = lowestZ;
    chScale = lowestScale;
    chFloor = lowestFloor;
    chState = lowestState;
  }

  return {
    rings: Math.min(1, Math.max(0, rings)),
    sheets: Math.min(1, Math.max(0, sheets)),
  };
}

/**
 * One sector step of the kaleidoscope sweep: turn `(x, y, z)`
 * BACKWARD by `2*pi/order` in `plane`, writing into `out` so the descent's
 * hot loop never allocates.
 *
 * This is the TRANSPOSE of `chaos-game.ts`'s `symmetryRotation(plane, +step)`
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
function stepSector(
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

/**
 * Reference DE the GLSL marcher mirrors: beam inverse-map descent with
 * sibling-certificate tracking (see the module doc for the validity
 * argument). Width 1 is the classic greedy descent, value-equivalent to the
 * estimator that predated the paired chains; width 2 keeps a second chain
 * alive so a second simultaneous in-sphere branch is refined instead of
 * dropped; widths 3/4 add the validity slots — rank-3/4 chains that live only
 * while in-sphere, closing the 3-and-4-simultaneous drops.
 *
 * At each level every live chain's inverse images are computed and ranked
 * by the selection key `chainScale · (r - R)` — within one chain that is
 * the classic nearest-the-origin greedy order, and across chains it weighs
 * each branch by the contraction already accumulated, so the beam always
 * refines the candidates whose pieces could still hide the nearest
 * surface. The best candidate continues as chain A, the runner-up as chain
 * B (width 2 up); ranks 3/4 continue as validity chains V1/V2 while
 * in-sphere (widths 3/4); every OTHER candidate that escaped the bounding
 * sphere folds its frozen certificate `chainScale · sigma_min_j · (r - R)`
 * — a certified lower bound on the distance to THAT piece — into the
 * running min. A chain dies once its point escapes past `escapeRadius`
 * (deeper refinement cannot improve the min), folding its terminal
 * `chainScale' · (r - R)` bound; chains A/B still alive at the depth cap
 * fold the same terminal (the KIFS last-value formula; validity chains
 * fold none — see the terminal note in descend). The estimate is the min
 * over all folded terms, never beaten by the depth-0 sphere bound
 * `|p| - R`. A point tracking the attractor's occupied region the whole
 * way down ends `<= 0`; the MARCHER floors at its epsilon, not this
 * function, so callers see the raw (possibly negative) bound.
 *
 * `cutoff` is {@link estimateDistanceRefined}'s early-out contract,
 * verbatim: `<= 0` (the default) is the full descent
 * bit-for-bit; `> 0` lets the descent stop once its return is pinned under
 * the cutoff — a returned value `>= cutoff` equals the full result exactly,
 * a value `< cutoff` guarantees the full result is `< cutoff` too. The
 * contract's monotone/finalized argument is refine-agnostic: both paths
 * share the descent bodies' exits, and the plain path folds only settled
 * plain certificates, so the running min never tests a term the full
 * computation lacks (the parameter is exposed here so the empty-space
 * grid can price fold floors with the estimator the fold GLSL actually
 * marches).
 */
export function estimateDistance(
  de: SurfaceDE,
  p: Vec3,
  cutoff = 0,
  footprint = 0,
): number {
  if (de.foldFinal) return descendLens(de, p, false, cutoff, footprint);
  return deHasFolds(de)
    ? descendFold(de, p, false, cutoff, footprint)
    : descend(de, p, false, cutoff, footprint);
}

/** A primary march query separates hit acceptance from certified travel.
 * `d` preserves the scalar estimator's hit predicate, including its
 * global-G compensation and floors. On a miss (`d >= cutoff`), `stride`
 * is a certified result (possibly damped near a Balloon hit); on an early
 * accepted query it falls back to
 * `d`, so any later rejecting clip floor dominates both components safely.
 * Scalar value/probe callers retain their existing estimator unchanged. */
export interface SurfaceDistanceSample {
  d: number;
  stride: number;
}

/** Paired primary-query form of {@link estimateDistance}. Only a swirl
 * lens separates the quantities; all other systems retain their scalar
 * result in both fields. A swirl samples its raw core exactly once. */
export function estimateDistanceSample(
  de: SurfaceDE,
  p: Vec3,
  cutoff = 0,
  footprint = 0,
): SurfaceDistanceSample {
  if (de.foldFinal?.foldKind === SURFACE_LENS_SWIRL) {
    const sample = { d: 0, stride: 0 };
    sample.d = descendLens(de, p, false, cutoff, footprint, sample);
    return sample;
  }
  const d = estimateDistance(de, p, cutoff, footprint);
  return { d, stride: d };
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

/**
 * Static per-level cost multiple of {@link descendFold}'s frontier over the
 * affine ladder descent: the mean fold-branch count per map (an affine map
 * contributes one candidate where a fold map contributes 27/3/81) times the
 * frontier-over-ladder width ratio. Exactly `1` for fold-free systems.
 *
 * This is the number the preview ladder's cost-weighted entry
 * (`render-tier.ts`) consumes: the ladder's mid-ladder start rung assumes a
 * session's first frames cost what the shipped anchor rung costs, and fold
 * systems break that assumption by two to four orders of magnitude — enough
 * to wedge a weak GPU on the very first trace, before the governor has a
 * single sample to act on.
 */
export function surfaceDescentCostWeight(de: SurfaceDE): number {
  let weight = 1;
  if (de.maps.length > 0 && deHasFolds(de)) {
    let branches = 0;
    for (const m of de.maps) {
      branches += foldBranchCount(m.foldKind);
    }
    weight = (branches / de.maps.length) * (SURFACE_FOLD_BEAM_WIDTH / 4);
  }
  if (de.schedule && de.maps.length > 0 && de.maxDepth > 0) {
    const prefixDepth = Math.min(de.schedule.depth, de.maxDepth);
    const widthFactor = deHasFolds(de) ? SURFACE_FOLD_BEAM_WIDTH / 4 : 1;
    const prefixWeight =
      (de.schedule.maps.length / de.maps.length) * widthFactor;
    weight =
      (prefixDepth * prefixWeight + (de.maxDepth - prefixDepth) * weight) /
      de.maxDepth;
  }
  if (de.foldFinal && de.foldFinal.foldKind !== SURFACE_LENS_SWIRL) {
    // A fold LENS multiplies the whole trace by its root-descent count.
    // Statically that is the branch count, but the sphere/floor prunes
    // (descendLens) kill the branches whose preimages fall outside the
    // bounding sphere — most of them, for typical attractors well inside
    // the fold's cell lattice — so weight by a measured-typical /8. The
    // preview governor's ladder corrects the residual either way.
    weight *= Math.max(1, foldBranchCount(de.foldFinal.foldKind) / 8);
  }
  return weight;
}

/** Frontier width of the shading taps (normal, shadow, contact) on a fold
 * system cheap enough to afford it. Width 1 follows one chain and answers
 * with the evicted siblings' bounds, which are far too short on a sparse
 * system: whole faces get a wrong normal and a shadow nothing casts.
 * MEASURED in `docs/fold-de-performance-brief.md`. */
export const SURFACE_SHADE_DE_WIDTH_WIDE = 4;

/** Most candidates per level a system may expand and still get
 * {@link SURFACE_SHADE_DE_WIDTH_WIDE}: `mandelboxKifs`' twelve 81-branch
 * maps, whose lighting was visibly dark at width 1 and is worth 1.7 times
 * the frame. `hyperkifs` (2592) stays narrow: width 1 already draws it to
 * within 0.4% of the full-width frame. */
export const SURFACE_SHADE_DE_FAN_LIMIT = 972;

/** {@link SURFACE_SHADE_DE_FAN_LIMIT} on the WebGL tracer. Four chains of 243
 * are what one chain of `mandelboxKifs` costs, which that engine survives;
 * width 4 on `mandelboxKifs` itself LOST THE CONTEXT (RX 7900 XTX). */
export const SURFACE_SHADE_DE_FAN_LIMIT_WEBGL = 243;

/** The shading taps' frontier width for a system expanding `fan` candidates
 * per chain and level. ONE rule, for both dimensions; the engines differ in
 * `limit`. */
export function surfaceShadeDeWidthForFan(
  fan: number,
  limit = SURFACE_SHADE_DE_FAN_LIMIT,
): number {
  return fan <= limit ? SURFACE_SHADE_DE_WIDTH_WIDE : 1;
}

/** The shading taps' frontier width for a 3D system. Read only where fold
 * maps route to the frontier; the affine ladder has no shading width. */
export function surfaceShadeDeWidth(
  de: Pick<SurfaceDE, "maps" | "schedule" | "foldFinal" | "symmetry">,
  limit = SURFACE_SHADE_DE_FAN_LIMIT,
): number {
  const fan = (maps: readonly { foldKind: SurfaceFoldKind }[]): number =>
    maps.reduce((sum, m) => sum + foldBranchCount(m.foldKind), 0);
  const lens =
    de.foldFinal && de.foldFinal.foldKind !== SURFACE_LENS_SWIRL
      ? foldBranchCount(de.foldFinal.foldKind)
      : 1;
  return surfaceShadeDeWidthForFan(
    lens *
      Math.max(fan(de.maps) * de.symmetry.order, fan(de.schedule?.maps ?? [])),
    limit,
  );
}

/** Inverse-branch count of a fold family — 1 for a plain affine map. */
function foldBranchCount(kind: SurfaceFoldKind): number {
  return kind === SURFACE_FOLD_NONE
    ? 1
    : kind === SURFACE_FOLD_BOXFOLD
      ? 27
      : kind === SURFACE_FOLD_SPHEREFOLD
        ? 3
        : 81;
}

/**
 * Certificate-refinement variant of {@link estimateDistance} — the 4D
 * spike's ghost-eliminator (`estimateDistance4Refined`) ported back down
 * to 3D: identical beam descent, terminal KIFS bound, depth-0 sphere
 * floor, and final-transform lens prologue/epilogue — the only change is
 * what certificate an ESCAPED sibling (`r_j > R`) earns. The base version
 * stops at one Hutchinson level (`sigmaMin_j * (r_j - R)`); this variant
 * applies one MORE level before settling:
 *
 *     inner_j = min over ALL maps k of [ sigmaMin_k * (|invMap_k(q'_j)| - R) ]
 *     cert_j  = sigmaMin_j * max( r_j - R, inner_j )
 *
 * Validity is the 4D twin's argument verbatim (dimension-free): each
 * `inner_j` term lower-bounds `dist(q'_j, f_k(A))` regardless of sign, so
 * their min lower-bounds `dist(q'_j, A)`, and `max`ing against the
 * untouched base case can only RAISE the certificate — never below the
 * base estimate, pinned by the test suite.
 *
 * WHY 3D NEEDS IT TOO. The beam harness record showed the shipped width-2 BASE
 * estimator still false-hitting in genuine voids on plain presets
 * (voidFalseHit default 3/271, sierpinski 6/307, pyramid 6/251,
 * jerusalem 2/318) — rendered as smooth "balloon" membranes spanning
 * attractor voids, the same barely-escaped-sibling mechanism the 4D spike
 * measured every 4D ghost back to. The beam refines only the per-level
 * runner-up; every OTHER barely-escaped sibling still froze a near-zero
 * plain certificate. Refinement closes those: measured on the same
 * harness, 3D voidFalseHits drop to 0 on every preset (the validity
 * slots' kaleidoscope-tie/slow-map residuals excepted) with validity
 * unchanged.
 *
 * COST. Refinement is paid lazily at FOLD time, and — new over the 4D
 * original, backported there in the same change — only when the fold could
 * matter: refinement can only RAISE a certificate, so a fold whose PLAIN
 * certificate already fails to beat the running min folds nothing either
 * way (`min(best, refined) === best` whenever `plain >= best`). Skipping
 * those is bit-exact and caps the extra inverse sweeps at the folds that
 * actually advance the min — the barely-escaped ghosts among them —
 * instead of every escaped sibling (the unguarded 4D shape measured
 * 95 -> 1504 apps/call on 16-map tesseract; 3D's symmetry expansion goes
 * to 24 slots).
 *
 * EARLY-OUT CUTOFF. A sphere-tracing march does not need the
 * distance at every step — it needs to know whether the bound has dropped
 * under its acceptance epsilon. `cutoff` is that epsilon (the marcher's
 * per-step hit threshold at the query point); the descent may then stop the
 * moment the value it would return is already below it. Contract:
 *
 * - `cutoff <= 0` (the default) — the full descent, bit-for-bit. Every
 *   caller that needs the VALUE rather than a hit decision passes it:
 *   normal probes, ambient-occlusion taps, shadow rays, every test.
 * - `cutoff > 0` — if the returned value is `>= cutoff` it EQUALS the
 *   `cutoff = 0` result bit-for-bit (an early exit only ever returns a
 *   value below the cutoff, so march step sizes above the hit threshold
 *   never drift); if it is `< cutoff`, the `cutoff = 0` result is `< cutoff`
 *   too (the hit decision is identical — no false hit, no lost hit).
 *
 * Both properties rest on the descent being MONOTONE and on the exit test
 * reading only FINALIZED terms. Monotone: the returned value is
 * `max(best, sphereBound) * finalScale`, `best` only ever falls as terms
 * fold, and the other two are fixed by the prologue — so a value already
 * under the cutoff can never climb back. Finalized: `best` is only ever
 * ASSIGNED a settled term — on this refined path the fold sites write the
 * REFINED certificate, never the plain key that gates it — so the running
 * min is at all times a min over terms the full computation also contains.
 * Testing a raw pre-refinement certificate instead would re-open exactly
 * the ghost class refinement exists to kill: a barely-escaped sibling dips
 * under the cutoff, the full descent lifts it back above, and the march
 * paints a balloon membrane across a void.
 *
 * SPHERE FLOOR. Once `best` falls to or below the depth-0 sphere
 * bound, the eventual return is already pinned: `descentValue` clamps
 * through `max(best, sphereBound)`, and `best` is a monotone min, so no
 * later fold can lift the clamp back off `sphereBound`. The descent
 * therefore exits the instant `best <= sphereBound`, unconditionally — no
 * cutoff involved. Unlike the cutoff exit above, this one is value-exact
 * for EVERY caller, including the cutoff-0 value taps (normal probes,
 * ambient-occlusion taps, shadow rays): the value it returns equals the
 * full descent's, bit-for-bit, always — not just at or above a cutoff.
 * Where it pays: ANISOTROPIC maps, whose certificates lose a
 * sigmaMin/sigmaMax factor per level and so dip under the floor (~30% of
 * probes pinned on an anisotropic sierpinski variant); an isotropic map
 * that keeps the bounding ball invariant (|t| <= R(1 - sigma)) provably
 * never dips — `|p - t| - sigma R >= |p| - R` inducts down every chain —
 * so on the isotropic presets the exit never fires and costs one dead
 * comparison per fold.
 */
export function estimateDistanceRefined(
  de: SurfaceDE,
  p: Vec3,
  cutoff = 0,
  footprint = 0,
): number {
  if (de.foldFinal) return descendLens(de, p, true, cutoff, footprint);
  return deHasFolds(de)
    ? descendFold(de, p, true, cutoff, footprint)
    : descend(de, p, true, cutoff, footprint);
}

/** {@link estimateDistanceSample} with the refined core used by the
 * production affine marcher. Cutoff and footprint keep scalar units. */
export function estimateDistanceRefinedSample(
  de: SurfaceDE,
  p: Vec3,
  cutoff = 0,
  footprint = 0,
): SurfaceDistanceSample {
  if (de.foldFinal?.foldKind === SURFACE_LENS_SWIRL) {
    const sample = { d: 0, stride: 0 };
    sample.d = descendLens(de, p, true, cutoff, footprint, sample);
    return sample;
  }
  const d = estimateDistanceRefined(de, p, cutoff, footprint);
  return { d, stride: d };
}

/** The descent's return value for a running min: the folded terms' min
 * floored by the depth-0 sphere bound, then un-scaled by the final lens.
 * The loop's own tail and every {@link estimateDistanceRefined} cutoff exit
 * land here, so an early exit cannot drift from the full result it stands
 * in for. */
function descentValue(
  best: number,
  sphereBound: number,
  finalScale: number,
): number {
  let d = best;
  if (sphereBound > d) d = sphereBound;
  return d * finalScale;
}

/** Scratch triple for {@link refinedCertValue}'s sector sweep — module
 * scope so the hot path never allocates. Distinct from the descent
 * bodies' own sweep scratch: refinement sweeps from inside their
 * candidate loops. Single-threaded by construction (each worker owns its
 * module instance). */
const CERT_SWEEP = [0, 0, 0];

function scheduledCondensationTerm3(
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

function scheduledCondensationHasFutureDepth(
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

/** Module-scope sweep scratch for {@link expandPreBandStamps}, distinct from
 * the descents' own sweep triples. Single-threaded by construction (each
 * worker owns its module instance) and never re-entrant: every call site
 * runs to completion inside its own candidate-loop iteration. */
const EXPANSION_SWEEP = [0, 0, 0];

/**
 * The pre-band stamp expansion: one Hutchinson level past an evicted
 * in-ball candidate whose level is still below the condensation band, when
 * the band opens exactly at the level below it (`depth + 2 ===
 * firstCondensationDepth`). The evicted-subtree ball terminal
 * (`scale * (radius - R)`) is a sound lower bound — the invariant ball
 * encloses the whole attractor — but not a hit signal: on a ball loose
 * against its content (multi-cluster bounds) it folds negative over every
 * query inside the ball and the march reads the whole enclosure as surface
 * (measured -0.828 plain/refined at a point whose sampled clearance is
 * +0.176). Where the band opens one level below the candidate, the
 * expansion replaces that terminal with what the walk itself would have
 * folded for the subtree's first enabled stamps: each (sector, map)
 * grandchild folds its escape certificate when it leaves its ball — a
 * positive bound covering everything below it, REFINED wherever the caller
 * refines its own — and the C0 term at the band's first enabled level
 * otherwise, the same term the beam's own children fold at generation. The
 * refinement is what lets the sweep cover every sector: the plain
 * `scale * (r - R)` is zero at the ball's edge, so it marches the grandchild's
 * bounding ball as a shell. On the band's last level there is no certificate
 * and every grandchild folds its C0 term. A stamp reached through an in-ball chain
 * lands in that C0 term and folds negative (the adversary's hit signal is
 * preserved); the subtree's deeper levels fall to the accepted
 * residual-drop class, exactly as they already do behind evictions at
 * band-open levels. Deeper pre-band levels — a band opening three or more
 * levels below a pre-band candidate — keep the bare ball terminal: the
 * expansion is one level deep and a full tree to the band is exponential.
 *
 * Returns the updated `best`; the caller owns the cutoff exits. The
 * arithmetic mirrors the caller's own child computation (post inverse, then
 * base inverse, then the map's state ball) so the two cannot drift.
 */
function expandPreBandStamps(
  de: SurfaceDE,
  depth: number,
  eX: number,
  eY: number,
  eZ: number,
  eScale: number,
  eState: number,
  refine: boolean,
  best: number,
): number {
  let acc = best;
  const { order, plane, stepCos, stepSin } = de.symmetry;
  const schedDepth = de.schedule?.depth ?? 0;
  // The maps the expansion applies are the evicted candidate's own level's
  // (depth + 1), not the caller depth's: in a scheduled hybrid the candidate
  // can sit in the B prefix while the caller depth is still above it.
  const inB = de.schedule !== undefined && depth + 1 < schedDepth;
  const levelMaps = inB ? de.schedule!.maps : de.maps;
  const sectorOrder = inB ? 1 : order;
  const childBound = de.schedule
    ? de.schedule.bounds[Math.min(depth + 2, schedDepth)]
    : null;
  const Rg = childBound ? childBound.radius : de.boundingRadius;
  const gcX = childBound ? childBound.center[0] : de.boundCenter[0];
  const gcY = childBound ? childBound.center[1] : de.boundCenter[1];
  const gcZ = childBound ? childBound.center[2] : de.boundCenter[2];
  // The grandchild's certificate carries the same last-level gate the
  // caller's own certificates do: a level past which no enabled C0 exists
  // must not fold the plain attractor's ball bound (the phantom the
  // last-level rule removes). Its own C0 term is then all it has, so there it
  // folds that one outside its ball too, as the walk does for every child.
  const gLast = condensationLastLevel(
    de,
    scheduledCondensationHasFutureDepth(de, depth + 3),
  );
  // The swept point carries from sector to sector: one step each.
  let sX = eX;
  let sY = eY;
  let sZ = eZ;
  for (let k = 0; k < sectorOrder; k++) {
    if (k > 0) {
      stepSector(plane, stepCos, stepSin, sX, sY, sZ, EXPANSION_SWEEP);
      sX = EXPANSION_SWEEP[0];
      sY = EXPANSION_SWEEP[1];
      sZ = EXPANSION_SWEEP[2];
    }
    for (let j = 0; j < levelMaps.length; j++) {
      const map = levelMaps[j];
      if (surfaceRootHides(map, depth + 1, schedDepth)) continue;
      if (!inB && !surfaceChaosAllows(de.chaos, eState, map.stateIndex!)) {
        continue;
      }
      const childState = inB
        ? SURFACE_CHAOS_WILDCARD
        : (map.stateIndex ?? SURFACE_CHAOS_WILDCARD);
      const im = map.invM;
      const it = map.invT;
      let pX = sX;
      let pY = sY;
      let pZ = sZ;
      if (map.postInvM !== null && map.postInvT !== null) {
        const pm = map.postInvM;
        const pt = map.postInvT;
        pX = pm[0] * sX + pm[1] * sY + pm[2] * sZ + pt[0];
        pY = pm[3] * sX + pm[4] * sY + pm[5] * sZ + pt[1];
        pZ = pm[6] * sX + pm[7] * sY + pm[8] * sZ + pt[2];
      }
      const ix = im[0] * pX + im[1] * pY + im[2] * pZ + it[0];
      const iy = im[3] * pX + im[4] * pY + im[5] * pZ + it[1];
      const iz = im[6] * pX + im[7] * pY + im[8] * pZ + it[2];
      const mapBoundR = map.stateBoundRadius ?? Rg;
      const mapBoundC = map.stateBoundCenter;
      const icx = mapBoundC === undefined ? ix - gcX : ix - mapBoundC[0];
      const icy = mapBoundC === undefined ? iy - gcY : iy - mapBoundC[1];
      const icz = mapBoundC === undefined ? iz - gcZ : iz - mapBoundC[2];
      const r = Math.sqrt(icx * icx + icy * icy + icz * icz);
      const gScale = eScale * map.sigmaMin;
      if (!gLast && r > stateRadiusOf(de, childState, Rg)) {
        const gcert = gScale * (r - mapBoundR);
        if (gcert < acc) {
          const folded = refine
            ? refinedCertValue(de, ix, iy, iz, r, gScale, depth + 2, childState)
            : gcert;
          if (folded < acc) acc = folded;
        }
      } else {
        const shapeTerm = scheduledCondensationTerm3(
          de,
          depth + 2,
          gScale,
          ix,
          iy,
          iz,
          childState,
        );
        if (shapeTerm < acc) acc = shapeTerm;
      }
    }
  }
  return acc;
}

/** The descend bodies' `stateBallRadius` closure, shared with
 * {@link expandPreBandStamps} so the expansion's escape test reads the same
 * ball the walk's own eviction test does. */
function stateRadiusOf(de: SurfaceDE, state: number, levelR: number): number {
  return state >= 0 &&
    de.maps[state] !== undefined &&
    de.maps[state].stateBoundRadius !== undefined
    ? de.maps[state].stateBoundRadius
    : levelR;
}

/**
 * {@link expandPreBandStamps} for the fold frontier ({@link descendFold}): the
 * same one-level stamp expansion, through the maps' fold-BRANCH enumeration
 * instead of a single inverse application — 27 (boxfold), 3 (spherefold), 81
 * (mandelbox), 1 (affine map in a mixed system), decoded exactly as the
 * frontier's own candidate loop decodes them (u-space un-weight, the
 * sphere-branch recompute at boxfold-group boundaries, the per-axis box
 * preimage selectors) but WITHOUT the frontier bookkeeping. It keeps the
 * frontier's floor-vs-best skip: a branch whose region floor already reaches
 * the running min cannot lower it, and without the skip one evicted piece can
 * cost tens of thousands of inverses. The frontier measures its candidates
 * against the LEVEL ball only (no per-state bounds), so the escape test reads
 * `Rg`; the branch's region floor raises the escaped grandchild's certificate
 * exactly as the frontier raises its own, and the spherefold mid-shell guard
 * folds its shell bound (floor-raised, last-level-gated) instead of producing a
 * candidate, with the mandelbox group skip. The certificate stays PLAIN on
 * both paths: the shaders' fold arms define no refinement, and here it moves
 * nothing, the region floors already holding the shells down. Returns the
 * updated `best`; the caller owns the cutoff exits.
 */
function expandPreBandStampsFold(
  de: SurfaceDE,
  depth: number,
  eX: number,
  eY: number,
  eZ: number,
  eScale: number,
  eState: number,
  eFloor: number,
  best: number,
): number {
  let acc = best;
  const { order, plane, stepCos, stepSin } = de.symmetry;
  const schedDepth = de.schedule?.depth ?? 0;
  const inB = de.schedule !== undefined && depth + 1 < schedDepth;
  const levelMaps = inB ? de.schedule!.maps : de.maps;
  const sectorOrder = inB ? 1 : order;
  const childBound = de.schedule
    ? de.schedule.bounds[Math.min(depth + 2, schedDepth)]
    : null;
  const Rg = childBound ? childBound.radius : de.boundingRadius;
  const gcX = childBound ? childBound.center[0] : de.boundCenter[0];
  const gcY = childBound ? childBound.center[1] : de.boundCenter[1];
  const gcZ = childBound ? childBound.center[2] : de.boundCenter[2];
  const gLast = condensationLastLevel(
    de,
    scheduledCondensationHasFutureDepth(de, depth + 3),
  );
  // The swept point carries from sector to sector: one step each.
  let sX = eX;
  let sY = eY;
  let sZ = eZ;
  for (let k = 0; k < sectorOrder; k++) {
    if (k > 0) {
      stepSector(plane, stepCos, stepSin, sX, sY, sZ, EXPANSION_SWEEP);
      sX = EXPANSION_SWEEP[0];
      sY = EXPANSION_SWEEP[1];
      sZ = EXPANSION_SWEEP[2];
    }
    for (let j = 0; j < levelMaps.length; j++) {
      const map = levelMaps[j];
      if (surfaceRootHides(map, depth + 1, schedDepth)) continue;
      if (!inB && !surfaceChaosAllows(de.chaos, eState, map.stateIndex!)) {
        continue;
      }
      const childState = inB
        ? SURFACE_CHAOS_WILDCARD
        : (map.stateIndex ?? SURFACE_CHAOS_WILDCARD);
      const im = map.invM;
      const it = map.invT;
      let pX = sX;
      let pY = sY;
      let pZ = sZ;
      if (map.postInvM !== null && map.postInvT !== null) {
        const pm = map.postInvM;
        const pt = map.postInvT;
        pX = pm[0] * sX + pm[1] * sY + pm[2] * sZ + pt[0];
        pY = pm[3] * sX + pm[4] * sY + pm[5] * sZ + pt[1];
        pZ = pm[6] * sX + pm[7] * sY + pm[8] * sZ + pt[2];
      }
      const kind = map.foldKind;
      const branchCount =
        kind === SURFACE_FOLD_NONE
          ? 1
          : kind === SURFACE_FOLD_BOXFOLD
            ? 27
            : kind === SURFACE_FOLD_SPHEREFOLD
              ? 3
              : 81;
      const absW = map.foldSigma / map.sigmaMin;
      const regionAbsW = map.postInvM === null ? absW : absW * map.postSigmaMin;
      const fr = map.foldRadii;
      const wall = fr.wall;
      const wall2 = 2 * wall;
      let ux = 0;
      let uy = 0;
      let uz = 0;
      let ru = 0;
      let px0 = 0;
      let px1 = 0;
      let px2 = 0;
      let py0 = 0;
      let py1 = 0;
      let py2 = 0;
      let pz0 = 0;
      let pz1 = 0;
      let pz2 = 0;
      let dxUp = 0;
      let dxDn = 0;
      let dyUp = 0;
      let dyDn = 0;
      let dzUp = 0;
      let dzDn = 0;
      let vx = 0;
      let vy = 0;
      let vz = 0;
      let sfSigma = 1;
      let sfRd = 0;
      if (kind !== SURFACE_FOLD_NONE) {
        ux = pX * map.foldInvW;
        uy = pY * map.foldInvW;
        uz = pZ * map.foldInvW;
        if (kind === SURFACE_FOLD_BOXFOLD) {
          px0 = ux;
          px1 = wall2 - ux;
          px2 = -wall2 - ux;
          py0 = uy;
          py1 = wall2 - uy;
          py2 = -wall2 - uy;
          pz0 = uz;
          pz1 = wall2 - uz;
          pz2 = -wall2 - uz;
          dxUp = ux > wall ? ux - wall : 0;
          dxDn = ux < -wall ? -wall - ux : 0;
          dyUp = uy > wall ? uy - wall : 0;
          dyDn = uy < -wall ? -wall - uy : 0;
          dzUp = uz > wall ? uz - wall : 0;
          dzDn = uz < -wall ? -wall - uz : 0;
        } else {
          ru = Math.sqrt(ux * ux + uy * uy + uz * uz);
        }
      }
      for (let b = 0; b < branchCount; b++) {
        let ix: number;
        let iy: number;
        let iz: number;
        let branchSigma: number;
        let branchRd: number;
        // The branch's region floor, raised by the evicted chain's own, and
        // the frontier's floor-vs-best prune on it: whatever lies in the
        // branch is at least that far, so it cannot advance the min.
        let floor = eFloor;
        if (kind === SURFACE_FOLD_NONE) {
          if (floor > 0 && floor >= acc) continue;
          ix = im[0] * pX + im[1] * pY + im[2] * pZ + it[0];
          iy = im[3] * pX + im[4] * pY + im[5] * pZ + it[1];
          iz = im[6] * pX + im[7] * pY + im[8] * pZ + it[2];
          branchSigma = map.sigmaMin;
        } else {
          if (
            kind === SURFACE_FOLD_SPHEREFOLD ||
            (kind === SURFACE_FOLD_MANDELBOX && b % 27 === 0)
          ) {
            const s = kind === SURFACE_FOLD_SPHEREFOLD ? b : b / 27;
            if (s === 0) {
              vx = ux;
              vy = uy;
              vz = uz;
              sfSigma = 1;
              sfRd = ru < fr.fixedR ? fr.fixedR - ru : 0;
            } else if (s === 1) {
              vx = fr.innerScale * ux;
              vy = fr.innerScale * uy;
              vz = fr.innerScale * uz;
              sfSigma = fr.innerSigma;
              sfRd = ru > fr.outputR ? ru - fr.outputR : 0;
            } else {
              if (ru < fr.midMinR) {
                if (!gLast) {
                  let shellCert = eScale * regionAbsW * (fr.fixedR - ru);
                  if (eFloor > shellCert) shellCert = eFloor;
                  if (shellCert < acc) acc = shellCert;
                }
                if (kind === SURFACE_FOLD_MANDELBOX) b += 26;
                continue;
              }
              const invR2 = fr.fixedR2 / (ru * ru);
              vx = ux * invR2;
              vy = uy * invR2;
              vz = uz * invR2;
              sfSigma = ru * fr.invFixedR;
              sfRd =
                ru < fr.fixedR
                  ? fr.fixedR - ru
                  : ru > fr.outputR
                    ? ru - fr.outputR
                    : 0;
            }
            if (kind === SURFACE_FOLD_MANDELBOX) {
              px0 = vx;
              px1 = wall2 - vx;
              px2 = -wall2 - vx;
              py0 = vy;
              py1 = wall2 - vy;
              py2 = -wall2 - vy;
              pz0 = vz;
              pz1 = wall2 - vz;
              pz2 = -wall2 - vz;
              dxUp = vx > wall ? vx - wall : 0;
              dxDn = vx < -wall ? -wall - vx : 0;
              dyUp = vy > wall ? vy - wall : 0;
              dyDn = vy < -wall ? -wall - vy : 0;
              dzUp = vz > wall ? vz - wall : 0;
              dzDn = vz < -wall ? -wall - vz : 0;
            }
          }
          let cx: number;
          let cy: number;
          let cz: number;
          if (kind === SURFACE_FOLD_SPHEREFOLD) {
            cx = vx;
            cy = vy;
            cz = vz;
            branchRd = sfRd;
          } else {
            const bb = kind === SURFACE_FOLD_BOXFOLD ? b : b % 27;
            const selX = bb % 3;
            const selY = ((bb / 3) | 0) % 3;
            const selZ = (bb / 9) | 0;
            cx = selX === 0 ? px0 : selX === 1 ? px1 : px2;
            cy = selY === 0 ? py0 : selY === 1 ? py1 : py2;
            cz = selZ === 0 ? pz0 : selZ === 1 ? pz1 : pz2;
            const ddx =
              selX === 0
                ? dxUp > dxDn
                  ? dxUp
                  : dxDn
                : selX === 1
                  ? dxUp
                  : dxDn;
            const ddy =
              selY === 0
                ? dyUp > dyDn
                  ? dyUp
                  : dyDn
                : selY === 1
                  ? dyUp
                  : dyDn;
            const ddz =
              selZ === 0
                ? dzUp > dzDn
                  ? dzUp
                  : dzDn
                : selZ === 1
                  ? dzUp
                  : dzDn;
            const boxRd2 = ddx * ddx + ddy * ddy + ddz * ddz;
            const boxRd = boxRd2 > 0 ? Math.sqrt(boxRd2) : 0;
            branchRd =
              kind === SURFACE_FOLD_BOXFOLD
                ? boxRd
                : sfRd > sfSigma * boxRd
                  ? sfRd
                  : sfSigma * boxRd;
          }
          floor = Math.max(floor, eScale * regionAbsW * branchRd);
          if (floor > 0 && floor >= acc) continue;
          ix = im[0] * cx + im[1] * cy + im[2] * cz + it[0];
          iy = im[3] * cx + im[4] * cy + im[5] * cz + it[1];
          iz = im[6] * cx + im[7] * cy + im[8] * cz + it[2];
          branchSigma = map.foldSigma * sfSigma;
        }
        const icx = ix - gcX;
        const icy = iy - gcY;
        const icz = iz - gcZ;
        const r = Math.sqrt(icx * icx + icy * icy + icz * icz);
        const gScale = eScale * branchSigma;
        if (!gLast && r > Rg) {
          const gcert = gScale * (r - Rg);
          const raised = floor > gcert ? floor : gcert;
          if (raised < acc) acc = raised;
        } else {
          const shapeTerm = scheduledCondensationTerm3(
            de,
            depth + 2,
            gScale,
            ix,
            iy,
            iz,
            childState,
          );
          if (shapeTerm < acc) acc = shapeTerm;
        }
      }
    }
  }
  return acc;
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
 * One extra Hutchinson level on a frozen escaped candidate's own inverse
 * image, over every (sector, base map, fold branch) triple (see
 * {@link estimateDistanceRefined}'s doc): the certificate becomes
 * `childScale * max(r - R, inner)` — never below the plain
 * `childScale * (r - R)`. Only called on the refined paths, and only for
 * folds whose plain certificate beats the running min. Shared by the
 * affine descent and the fold frontier ({@link descendFold}); fold-free
 * systems run the pre-fold-sweep arithmetic bit for bit (every branch loop
 * below collapses to the single affine child).
 */
function refinedCertValue(
  de: SurfaceDE,
  ix: number,
  iy: number,
  iz: number,
  r: number,
  childScale: number,
  depth: number,
  currentState = SURFACE_CHAOS_WILDCARD,
): number {
  const { order, plane, stepCos, stepSin } = de.symmetry;
  const rootDepth = de.schedule?.depth ?? 0;
  const inB = de.schedule !== undefined && depth < de.schedule.depth;
  const levelMaps = inB ? de.schedule!.maps : de.maps;
  const sectorOrder = inB ? 1 : order;
  const childBound = de.schedule
    ? de.schedule.bounds[Math.min(depth + 1, de.schedule.depth)]
    : null;
  const currentBound = de.schedule
    ? de.schedule.bounds[Math.min(depth, de.schedule.depth)]
    : null;
  // The radius the candidate was selected in: its own component's ball
  // when one is carried (the caller's `r` is measured against that same
  // centre), the global ball otherwise.
  const currentStateRadius =
    currentState >= 0 ? de.maps[currentState]?.stateBoundRadius : undefined;
  const currentR = currentBound
    ? currentBound.radius
    : (currentStateRadius ?? de.boundingRadius);
  const R = childBound ? childBound.radius : de.boundingRadius;
  const bcX = childBound ? childBound.center[0] : de.boundCenter[0];
  const bcY = childBound ? childBound.center[1] : de.boundCenter[1];
  const bcZ = childBound ? childBound.center[2] : de.boundCenter[2];
  let inner = scheduledCondensationTerm3(
    de,
    depth,
    1,
    ix,
    iy,
    iz,
    currentState,
  );
  let sx = ix;
  let sy = iy;
  let sz = iz;
  for (let k = 0; k < sectorOrder; k++) {
    if (k > 0) {
      stepSector(plane, stepCos, stepSin, sx, sy, sz, CERT_SWEEP);
      sx = CERT_SWEEP[0];
      sy = CERT_SWEEP[1];
      sz = CERT_SWEEP[2];
    }
    for (let j = 0; j < levelMaps.length; j++) {
      const mapJ = levelMaps[j];
      if (surfaceRootHides(mapJ, depth, rootDepth)) continue;
      if (
        !inB &&
        !surfaceChaosAllows(de.chaos, currentState, mapJ.stateIndex!)
      ) {
        continue;
      }
      const imJ = mapJ.invM;
      const itJ = mapJ.invT;
      // Fold-branch sweep, one Hutchinson level deep: the inner min must
      // cover the same candidate set the fold frontier expands, or a fold
      // map's certificate would skip pieces. Each term carries the same
      // REGION strengthening the frontier's certificates do:
      // max(branchSigma·(r − R), |w|·regionDist).
      const kindJ = mapJ.foldKind;
      const branchCountJ =
        kindJ === SURFACE_FOLD_NONE
          ? 1
          : kindJ === SURFACE_FOLD_BOXFOLD
            ? 27
            : kindJ === SURFACE_FOLD_SPHEREFOLD
              ? 3
              : 81;
      const absWJ = mapJ.foldSigma / mapJ.sigmaMin;
      const regionAbsWJ =
        mapJ.postInvM === null ? absWJ : absWJ * mapJ.postSigmaMin;
      let ux = 0;
      let uy = 0;
      let uz = 0;
      let ru = 0;
      let px0 = 0;
      let px1 = 0;
      let px2 = 0;
      let py0 = 0;
      let py1 = 0;
      let py2 = 0;
      let pz0 = 0;
      let pz1 = 0;
      let pz2 = 0;
      let dxUp = 0;
      let dxDn = 0;
      let dyUp = 0;
      let dyDn = 0;
      let dzUp = 0;
      let dzDn = 0;
      let vx = 0;
      let vy = 0;
      let vz = 0;
      let sfSigma = 1;
      let sfRd = 0;
      // The map's authored fold lengths, hoisted out of the branch
      // loop. At the classic set every expression below reduces to the
      // literal that shipped — `wall` 1, `innerScale` 0.25, `innerSigma` 4,
      // `fixedR`/`invFixedR`/`fixedR2` 1, `outputR` 2 — so an unparameterized
      // document descends bit-identically.
      const fr = mapJ.foldRadii;
      const wall = fr.wall;
      const wall2 = 2 * wall;
      // The map's own POST-AFFINE inverse — the un-post stage, applied
      // before both the un-weighted u-space point and the affine inverse
      // below (null: every map predating posts, untouched).
      let pX = sx;
      let pY = sy;
      let pZ = sz;
      if (mapJ.postInvM !== null && mapJ.postInvT !== null) {
        const pm = mapJ.postInvM;
        const pt = mapJ.postInvT;
        pX = pm[0] * sx + pm[1] * sy + pm[2] * sz + pt[0];
        pY = pm[3] * sx + pm[4] * sy + pm[5] * sz + pt[1];
        pZ = pm[6] * sx + pm[7] * sy + pm[8] * sz + pt[2];
      }
      if (kindJ !== SURFACE_FOLD_NONE) {
        ux = pX * mapJ.foldInvW;
        uy = pY * mapJ.foldInvW;
        uz = pZ * mapJ.foldInvW;
        if (kindJ === SURFACE_FOLD_BOXFOLD) {
          px0 = ux;
          px1 = wall2 - ux;
          px2 = -wall2 - ux;
          py0 = uy;
          py1 = wall2 - uy;
          py2 = -wall2 - uy;
          pz0 = uz;
          pz1 = wall2 - uz;
          pz2 = -wall2 - uz;
          dxUp = ux > wall ? ux - wall : 0;
          dxDn = ux < -wall ? -wall - ux : 0;
          dyUp = uy > wall ? uy - wall : 0;
          dyDn = uy < -wall ? -wall - uy : 0;
          dzUp = uz > wall ? uz - wall : 0;
          dzDn = uz < -wall ? -wall - uz : 0;
        } else {
          ru = Math.sqrt(ux * ux + uy * uy + uz * uz);
        }
      }
      for (let b = 0; b < branchCountJ; b++) {
        let jx: number;
        let jy: number;
        let jz: number;
        let branchSigma: number;
        let branchRd = 0;
        if (kindJ === SURFACE_FOLD_NONE) {
          jx = imJ[0] * pX + imJ[1] * pY + imJ[2] * pZ + itJ[0];
          jy = imJ[3] * pX + imJ[4] * pY + imJ[5] * pZ + itJ[1];
          jz = imJ[6] * pX + imJ[7] * pY + imJ[8] * pZ + itJ[2];
          branchSigma = mapJ.sigmaMin;
        } else {
          if (
            kindJ === SURFACE_FOLD_SPHEREFOLD ||
            (kindJ === SURFACE_FOLD_MANDELBOX && b % 27 === 0)
          ) {
            const s = kindJ === SURFACE_FOLD_SPHEREFOLD ? b : b / 27;
            if (s === 0) {
              vx = ux;
              vy = uy;
              vz = uz;
              sfSigma = 1;
              sfRd = ru < fr.fixedR ? fr.fixedR - ru : 0;
            } else if (s === 1) {
              vx = fr.innerScale * ux;
              vy = fr.innerScale * uy;
              vz = fr.innerScale * uz;
              sfSigma = fr.innerSigma;
              sfRd = ru > fr.outputR ? ru - fr.outputR : 0;
            } else {
              if (ru < fr.midMinR) {
                // Same shell stand-in the frontier folds, in the frozen
                // child's own frame.
                const shellTerm = regionAbsWJ * (fr.fixedR - ru);
                if (shellTerm < inner) inner = shellTerm;
                if (kindJ === SURFACE_FOLD_MANDELBOX) b += 26;
                continue;
              }
              const invR2 = fr.fixedR2 / (ru * ru);
              vx = ux * invR2;
              vy = uy * invR2;
              vz = uz * invR2;
              sfSigma = ru * fr.invFixedR;
              sfRd =
                ru < fr.fixedR
                  ? fr.fixedR - ru
                  : ru > fr.outputR
                    ? ru - fr.outputR
                    : 0;
            }
            if (kindJ === SURFACE_FOLD_MANDELBOX) {
              px0 = vx;
              px1 = wall2 - vx;
              px2 = -wall2 - vx;
              py0 = vy;
              py1 = wall2 - vy;
              py2 = -wall2 - vy;
              pz0 = vz;
              pz1 = wall2 - vz;
              pz2 = -wall2 - vz;
              dxUp = vx > wall ? vx - wall : 0;
              dxDn = vx < -wall ? -wall - vx : 0;
              dyUp = vy > wall ? vy - wall : 0;
              dyDn = vy < -wall ? -wall - vy : 0;
              dzUp = vz > wall ? vz - wall : 0;
              dzDn = vz < -wall ? -wall - vz : 0;
            }
          }
          let cx: number;
          let cy: number;
          let cz: number;
          if (kindJ === SURFACE_FOLD_SPHEREFOLD) {
            cx = vx;
            cy = vy;
            cz = vz;
            branchRd = sfRd;
          } else {
            const bb = kindJ === SURFACE_FOLD_BOXFOLD ? b : b % 27;
            const selX = bb % 3;
            const selY = ((bb / 3) | 0) % 3;
            const selZ = (bb / 9) | 0;
            cx = selX === 0 ? px0 : selX === 1 ? px1 : px2;
            cy = selY === 0 ? py0 : selY === 1 ? py1 : py2;
            cz = selZ === 0 ? pz0 : selZ === 1 ? pz1 : pz2;
            const ddx =
              selX === 0
                ? dxUp > dxDn
                  ? dxUp
                  : dxDn
                : selX === 1
                  ? dxUp
                  : dxDn;
            const ddy =
              selY === 0
                ? dyUp > dyDn
                  ? dyUp
                  : dyDn
                : selY === 1
                  ? dyUp
                  : dyDn;
            const ddz =
              selZ === 0
                ? dzUp > dzDn
                  ? dzUp
                  : dzDn
                : selZ === 1
                  ? dzUp
                  : dzDn;
            const boxRd2 = ddx * ddx + ddy * ddy + ddz * ddz;
            const boxRd = boxRd2 > 0 ? Math.sqrt(boxRd2) : 0;
            branchRd =
              kindJ === SURFACE_FOLD_BOXFOLD
                ? boxRd
                : sfRd > sfSigma * boxRd
                  ? sfRd
                  : sfSigma * boxRd;
          }
          jx = imJ[0] * cx + imJ[1] * cy + imJ[2] * cz + itJ[0];
          jy = imJ[3] * cx + imJ[4] * cy + imJ[5] * cz + itJ[1];
          jz = imJ[6] * cx + imJ[7] * cy + imJ[8] * cz + itJ[2];
          branchSigma = mapJ.foldSigma * sfSigma;
        }
        // A state-bound image measures to its own component's ball
        // (absent on scheduled/fold builds, where the level bound stands).
        const imageBoundR = mapJ.stateBoundRadius ?? R;
        const imageBoundC = mapJ.stateBoundCenter;
        const jcx = imageBoundC === undefined ? jx - bcX : jx - imageBoundC[0];
        const jcy = imageBoundC === undefined ? jy - bcY : jy - imageBoundC[1];
        const jcz = imageBoundC === undefined ? jz - bcZ : jz - imageBoundC[2];
        const rj = Math.sqrt(jcx * jcx + jcy * jcy + jcz * jcz);
        let innerTerm = branchSigma * (rj - imageBoundR);
        if (branchRd > 0) {
          const regionTerm = regionAbsWJ * branchRd;
          if (regionTerm > innerTerm) innerTerm = regionTerm;
        }
        if (innerTerm < inner) inner = innerTerm;
      }
    }
  }
  return childScale * Math.max(r - currentR, inner);
}

/**
 * Shared beam-descent body for the FOLD-FREE {@link estimateDistance}
 * (`refine` false: plain frozen certificates) and
 * {@link estimateDistanceRefined} (`refine` true: one extra Hutchinson
 * level on the folds that beat the running min). One body, not two:
 * unlike the 4D twin (whose two estimators predate the guard and stay
 * self-contained), the refined 3D descent IS the plain descent with three
 * fold sites upgraded, and duplicating the ~100-line skeleton would leave
 * the mirrors to drift. The GLSL tracer mirrors the `refine === true`
 * path line for line. Systems with pure-fold maps route to
 * {@link descendFold} instead — a different frontier structure entirely
 * (see its doc) — so this body stays the affine mode's arithmetic,
 * untouched by the fold-branch sweep.
 *
 * `cutoff` is {@link estimateDistanceRefined}'s early-out threshold (see its
 * doc for the contract and why the exits sit where they sit); `0` — what
 * {@link estimateDistance} always passes — disables it entirely.
 */
function descend(
  de: SurfaceDE,
  p: Vec3,
  refine: boolean,
  cutoff = 0,
  footprint = 0,
): number {
  const maxDepth = footprintDepthCap(de, footprint);
  let x = p[0];
  let y = p[1];
  let z = p[2];
  let finalScale = 1;
  if (de.final) {
    const f = de.final;
    const qx = f.invM[0] * x + f.invM[1] * y + f.invM[2] * z + f.invT[0];
    const qy = f.invM[3] * x + f.invM[4] * y + f.invM[5] * z + f.invT[1];
    const qz = f.invM[6] * x + f.invM[7] * y + f.invM[8] * z + f.invT[2];
    x = qx;
    y = qy;
    z = qz;
    finalScale = f.sigmaMin;
  }

  // Kaleidoscope sectors swept around the base maps — `order` 1
  // leaves every `k > 0` branch below dead, so a system without symmetry
  // runs the pre-sweep arithmetic unchanged.
  const { order, plane, stepCos, stepSin } = de.symmetry;
  const sweep = [0, 0, 0];

  const R = de.boundingRadius;
  const [bcX, bcY, bcZ] = de.boundCenter;
  const condensation = de.condensation;
  // The first A level, where a hidden map is not admitted (surfaceRootHides).
  const rootDepth = de.schedule?.depth ?? 0;
  // Absolute depth of the band's FIRST enabled level. An evicted in-ball
  // candidate whose own level is already enabled had its C0 term folded at
  // generation (the candidate loop's `shapeTerm`), so the invariant-ball
  // terminal the eviction would add is redundant there — and, because the
  // ball encloses the whole attractor, it is a HIT over every query inside
  // it, fabricating a surface across voids whenever the ball is loose
  // (multi-cluster bounds). It survives only for the pre-band levels, where
  // no C0 term can speak for the subtree at all.
  const firstCondensationDepth = condensation
    ? condensation.depthBand.minDepth + rootDepth
    : Infinity;
  const startR = Math.hypot(x - bcX, y - bcY, z - bcZ);
  const sphereBound = startR - R;
  const wide = de.beamWidth > 1;
  // A chain's own component ball selects its escape / in-ball thresholds;
  // with no per-state bounds (single component, or a scheduled level) the
  // level's constants apply, bit for bit — so the fallback is the CALLER'S
  // own level radius, passed at each site (the depth loop's R is the
  // schedule level's bound when one exists; a single shared fallback would
  // read the global ball inside scheduled levels and shift the descent
  // there — the measured schedule-agreement drift).
  const stateBallRadius = (state: number, levelR: number): number =>
    stateRadiusOf(de, state, levelR);
  let best = Infinity;

  // Early-out threshold: the value below which the descent may
  // stop and hand the caller what it has. `-Infinity` disables the test —
  // for `cutoff <= 0` (callers that need the distance itself), and for a
  // depth-0 sphere floor that already holds the answer at or above the
  // cutoff no matter how far `best` falls, since the floor is what the
  // return would clamp to. Both exits below test `best * finalScale`
  // against it AFTER a fold, never a raw pre-refinement key. (That sphere
  // floor case now has its own unconditional exit — the sphere-floor pin
  // below — that fires the moment `best` reaches it, cutoff or not.)
  const bailBelow =
    cutoff > 0 && sphereBound * finalScale < cutoff ? cutoff : -Infinity;

  // Chain slot A starts at the (lensed) query; slot B idles until beam
  // selection fills it (width-2 systems only). Each chain carries the
  // contraction accumulated INCLUDING its own map and the radius its point
  // was selected at — `scale · (r - R)` is its terminal bound. V1/V2 are
  // the validity slots (widths 3/4): they hold the level's rank-3/4
  // candidates ONLY while those are in-sphere — branches that carry no
  // positive certificate, so dropping them was the measured invalidity —
  // and fold the ordinary refined certificate the moment they escape.
  const extra = de.beamWidth - 2;
  let aX = x;
  let aY = y;
  let aZ = z;
  let aScale = 1;
  let aR = startR;
  let aState = SURFACE_CHAOS_WILDCARD;
  let aLive = true;
  let bX = 0;
  let bY = 0;
  let bZ = 0;
  let bScale = 1;
  let bR = 0;
  let bState = SURFACE_CHAOS_WILDCARD;
  let bLive = false;
  // Validity chains carry no R field: unlike A/B they never fold a
  // terminal (see the note past the loop), and expansion re-derives every
  // child radius, so the selection radius is dead weight once occupancy
  // is decided.
  let v1X = 0;
  let v1Y = 0;
  let v1Z = 0;
  let v1Scale = 1;
  let v1State = SURFACE_CHAOS_WILDCARD;
  let v1Live = false;
  let v2X = 0;
  let v2Y = 0;
  let v2Z = 0;
  let v2Scale = 1;
  let v2State = SURFACE_CHAOS_WILDCARD;
  let v2Live = false;
  // Set when the finite band's last level ends the loop (see lastLevel).
  let bandEnded = false;

  for (let depth = 0; depth < maxDepth; depth++) {
    if (!aLive && !bLive && !v1Live && !v2Live) break;
    const inB = de.schedule !== undefined && depth < de.schedule.depth;
    const levelMaps = inB ? de.schedule!.maps : de.maps;
    const sectorOrder = inB ? 1 : order;
    const childBound = de.schedule
      ? de.schedule.bounds[Math.min(depth + 1, de.schedule.depth)]
      : null;
    const R = childBound ? childBound.radius : de.boundingRadius;
    const bcX = childBound ? childBound.center[0] : de.boundCenter[0];
    const bcY = childBound ? childBound.center[1] : de.boundCenter[1];
    const bcZ = childBound ? childBound.center[2] : de.boundCenter[2];
    const escapeRadius = childBound ? childBound.escapeRadius : de.escapeRadius;
    if (condensation) {
      if (aLive) {
        best = Math.min(
          best,
          scheduledCondensationTerm3(de, depth, aScale, aX, aY, aZ, aState),
        );
      }
      if (bLive) {
        best = Math.min(
          best,
          scheduledCondensationTerm3(de, depth, bScale, bX, bY, bZ, bState),
        );
      }
      if (v1Live) {
        best = Math.min(
          best,
          scheduledCondensationTerm3(
            de,
            depth,
            v1Scale,
            v1X,
            v1Y,
            v1Z,
            v1State,
          ),
        );
      }
      if (v2Live) {
        best = Math.min(
          best,
          scheduledCondensationTerm3(
            de,
            depth,
            v2Scale,
            v2X,
            v2Y,
            v2Z,
            v2State,
          ),
        );
      }
      if (best <= sphereBound || best * finalScale < bailBelow) {
        return descentValue(best, sphereBound, finalScale);
      }
    }
    const futureCondensation = scheduledCondensationHasFutureDepth(
      de,
      depth + 1,
    );
    // THE BAND'S LAST LEVEL: no descendant of this level's children can hold
    // an enabled C0, and each child's own C0 is folded as it is generated.
    // Its ball certificate would bound the plain attractor instead, which
    // drew a finite band's phantom attractor surfaces, so it is +Infinity
    // and the descent ends with this level ({@link condensationLastLevel}).
    const lastLevel = condensationLastLevel(de, futureCondensation);
    // The two smallest-key candidates this level, key-ascending. The
    // sentinel r = 0 keeps empty slots out of every escaped-candidate fold
    // below (their certificates are meaningless until occupied).
    let c1Key = Infinity;
    let c1X = 0;
    let c1Y = 0;
    let c1Z = 0;
    let c1Scale = 1;
    let c1R = 0;
    let c1Cert = 0;
    let c1State = SURFACE_CHAOS_WILDCARD;
    let c2Key = Infinity;
    let c2X = 0;
    let c2Y = 0;
    let c2Z = 0;
    let c2Scale = 1;
    let c2R = 0;
    let c2Cert = 0;
    let c2State = SURFACE_CHAOS_WILDCARD;
    // Ranks 3/4, tracked the same way on widths 3/4 (a second insert-shift
    // ladder fed by everything the top-2 ladder evicts, so the pair holds
    // exactly the level's third- and fourth-smallest keys).
    let c3Key = Infinity;
    let c3X = 0;
    let c3Y = 0;
    let c3Z = 0;
    let c3Scale = 1;
    let c3R = 0;
    let c3Cert = 0;
    let c3State = SURFACE_CHAOS_WILDCARD;
    let c4Key = Infinity;
    let c4X = 0;
    let c4Y = 0;
    let c4Z = 0;
    let c4Scale = 1;
    let c4R = 0;
    let c4Cert = 0;
    let c4State = SURFACE_CHAOS_WILDCARD;
    for (let c = 0; c < 4; c++) {
      let pX: number;
      let pY: number;
      let pZ: number;
      let pScale: number;
      let pState: number;
      if (c === 0) {
        if (!aLive) continue;
        pX = aX;
        pY = aY;
        pZ = aZ;
        pScale = aScale;
        pState = aState;
      } else if (c === 1) {
        if (!bLive) continue;
        pX = bX;
        pY = bY;
        pZ = bZ;
        pScale = bScale;
        pState = bState;
      } else if (c === 2) {
        if (!v1Live) continue;
        pX = v1X;
        pY = v1Y;
        pZ = v1Z;
        pScale = v1Scale;
        pState = v1State;
      } else {
        if (!v2Live) continue;
        pX = v2X;
        pY = v2Y;
        pZ = v2Z;
        pScale = v2Scale;
        pState = v2State;
      }
      // Sector sweep: the chain point turns one step per
      // kaleidoscope sector and every BASE map is applied to it there, so
      // the candidates — and their SECTOR-MAJOR enumeration order, which is
      // exactly the order the expanded map list was built in — are the ones
      // the expansion produced. The ladders below therefore break ties the
      // same way, and the beam, the validity slots and the cutoff exits see
      // an unchanged stream.
      let sX = pX;
      let sY = pY;
      let sZ = pZ;
      for (let k = 0; k < sectorOrder; k++) {
        if (k > 0) {
          stepSector(plane, stepCos, stepSin, sX, sY, sZ, sweep);
          sX = sweep[0];
          sY = sweep[1];
          sZ = sweep[2];
        }
        for (let j = 0; j < levelMaps.length; j++) {
          const map = levelMaps[j];
          if (surfaceRootHides(map, depth, rootDepth)) continue;
          if (!inB && !surfaceChaosAllows(de.chaos, pState, map.stateIndex!)) {
            continue;
          }
          const childState = inB
            ? SURFACE_CHAOS_WILDCARD
            : (map.stateIndex ?? SURFACE_CHAOS_WILDCARD);
          const im = map.invM;
          const it = map.invT;
          // The map's own POST-AFFINE inverse, between the sector sweep and
          // the base inverse — the un-post stage the forward map's P
          // inserts (null: every map predating posts, untouched). The sweep
          // carries the copy dependence (Rot_kᵀ), so this factor is
          // per-MAP, not per-copy.
          let pX = sX;
          let pY = sY;
          let pZ = sZ;
          if (map.postInvM !== null && map.postInvT !== null) {
            const pm = map.postInvM;
            const pt = map.postInvT;
            pX = pm[0] * sX + pm[1] * sY + pm[2] * sZ + pt[0];
            pY = pm[3] * sX + pm[4] * sY + pm[5] * sZ + pt[1];
            pZ = pm[6] * sX + pm[7] * sY + pm[8] * sZ + pt[2];
          }
          const ix = im[0] * pX + im[1] * pY + im[2] * pZ + it[0];
          const iy = im[3] * pX + im[4] * pY + im[5] * pZ + it[1];
          const iz = im[6] * pX + im[7] * pY + im[8] * pZ + it[2];
          // Per-component local frame when this map carries one (see
          // SurfaceDEMap.stateBoundCenter); the global ball otherwise, so
          // single-component builds are bit-identical.
          const mapBoundR = map.stateBoundRadius ?? R;
          const mapBoundC = map.stateBoundCenter;
          const icx = mapBoundC === undefined ? ix - bcX : ix - mapBoundC[0];
          const icy = mapBoundC === undefined ? iy - bcY : iy - mapBoundC[1];
          const icz = mapBoundC === undefined ? iz - bcZ : iz - mapBoundC[2];
          const r = Math.sqrt(icx * icx + icy * icy + icz * icz);
          const key = pScale * (r - mapBoundR);
          const childScale = pScale * map.sigmaMin;
          const cert = lastLevel ? Infinity : childScale * (r - mapBoundR);
          if (condensation) {
            const shapeTerm = scheduledCondensationTerm3(
              de,
              depth + 1,
              childScale,
              ix,
              iy,
              iz,
              childState,
            );
            if (shapeTerm < best) best = shapeTerm;
          }
          // Exactly one tuple leaves the top-2 ladder per candidate — the
          // displaced runner-up, or the candidate itself. It spills to the
          // rank-3/4 ladder (widths 3/4) or folds below; empty-slot
          // sentinels flow through both harmlessly (key Infinity never
          // inserts, r = 0 never folds).
          let eKey = key;
          let eX = ix;
          let eY = iy;
          let eZ = iz;
          let eScale = childScale;
          let eR = r;
          let eCert = cert;
          let eState = childState;
          if (key < c1Key) {
            eKey = c2Key;
            eX = c2X;
            eY = c2Y;
            eZ = c2Z;
            eScale = c2Scale;
            eR = c2R;
            eCert = c2Cert;
            eState = c2State;
            c2Key = c1Key;
            c2X = c1X;
            c2Y = c1Y;
            c2Z = c1Z;
            c2Scale = c1Scale;
            c2R = c1R;
            c2Cert = c1Cert;
            c2State = c1State;
            c1Key = key;
            c1X = ix;
            c1Y = iy;
            c1Z = iz;
            c1Scale = childScale;
            c1R = r;
            c1Cert = cert;
            c1State = childState;
          } else if (key < c2Key) {
            eKey = c2Key;
            eX = c2X;
            eY = c2Y;
            eZ = c2Z;
            eScale = c2Scale;
            eR = c2R;
            eCert = c2Cert;
            eState = c2State;
            c2Key = key;
            c2X = ix;
            c2Y = iy;
            c2Z = iz;
            c2Scale = childScale;
            c2R = r;
            c2Cert = cert;
            c2State = childState;
          }
          if (extra > 0) {
            // Spill into the rank-3/4 ladder; what THAT evicts (or the
            // spilled tuple itself, when it beats neither slot) falls
            // through to the fold below.
            if (eKey < c3Key) {
              // Keep the key paired with the evicted tuple. Condensation's
              // future-subtree fold distinguishes an actual in-ball eviction
              // from the empty Infinity/r=0 sentinel; dropping only this lane
              // turns that sentinel into a false whole-ball hit.
              const tKey = extra > 1 ? c4Key : c3Key;
              const tX = extra > 1 ? c4X : c3X;
              const tY = extra > 1 ? c4Y : c3Y;
              const tZ = extra > 1 ? c4Z : c3Z;
              const tScale = extra > 1 ? c4Scale : c3Scale;
              const tR = extra > 1 ? c4R : c3R;
              const tCert = extra > 1 ? c4Cert : c3Cert;
              const tState = extra > 1 ? c4State : c3State;
              if (extra > 1) {
                c4Key = c3Key;
                c4X = c3X;
                c4Y = c3Y;
                c4Z = c3Z;
                c4Scale = c3Scale;
                c4R = c3R;
                c4Cert = c3Cert;
                c4State = c3State;
              }
              c3Key = eKey;
              c3X = eX;
              c3Y = eY;
              c3Z = eZ;
              c3Scale = eScale;
              c3R = eR;
              c3Cert = eCert;
              c3State = eState;
              eKey = tKey;
              eX = tX;
              eY = tY;
              eZ = tZ;
              eScale = tScale;
              eR = tR;
              eCert = tCert;
              eState = tState;
            } else if (extra > 1 && eKey < c4Key) {
              const tKey = c4Key;
              const tX = c4X;
              const tY = c4Y;
              const tZ = c4Z;
              const tScale = c4Scale;
              const tR = c4R;
              const tCert = c4Cert;
              const tState = c4State;
              c4Key = eKey;
              c4X = eX;
              c4Y = eY;
              c4Z = eZ;
              c4Scale = eScale;
              c4R = eR;
              c4Cert = eCert;
              c4State = eState;
              eKey = tKey;
              eX = tX;
              eY = tY;
              eZ = tZ;
              eScale = tScale;
              eR = tR;
              eCert = tCert;
              eState = tState;
            }
          }
          // The tuple leaving the beam frontier: escaped candidates fold
          // their certificate (REFINED on the refined path, where the guard
          // already knows the plain certificate would have advanced the
          // min); an in-sphere tuple carries no positive certificate — on
          // widths 3/4 it can only get here past FOUR smaller keys, the
          // (shrunken) residual drop the slots exist for.
          if (eR > stateBallRadius(eState, R) && eCert < best) {
            const folded = refine
              ? refinedCertValue(de, eX, eY, eZ, eR, eScale, depth + 1, eState)
              : eCert;
            if (folded < best) {
              best = folded;
              // Cutoff exit plus the sphere-floor pin.
              // `folded` is FINALIZED — already refined on the refined
              // path, so no later level can lift it — and `best` only
              // falls from here. Once `best` sits at or below the depth-0
              // sphere bound the return is pinned at `sphereBound *
              // finalScale` no matter how much further `best` still
              // falls, so that case exits unconditionally; short of it,
              // once the value this would return sits under the caller's
              // acceptance epsilon the remaining descent cannot change
              // its verdict either.
              if (best <= sphereBound || best * finalScale < bailBelow) {
                return descentValue(best, sphereBound, finalScale);
              }
            }
          } else if (
            eKey < Infinity &&
            futureCondensation &&
            eR <= stateBallRadius(eState, R) &&
            depth + 1 < firstCondensationDepth
          ) {
            // Pre-band eviction: no C0 term can speak for this subtree yet
            // (its own level is disabled). One level short of the band's
            // opening the stamp expansion folds the first enabled stamps'
            // real terms instead of the invariant-ball terminal (see
            // {@link expandPreBandStamps}); deeper pre-band levels keep
            // the ball terminal.
            if (depth + 2 === firstCondensationDepth) {
              best = expandPreBandStamps(
                de,
                depth,
                eX,
                eY,
                eZ,
                eScale,
                eState,
                refine,
                best,
              );
              if (best <= sphereBound || best * finalScale < bailBelow) {
                return descentValue(best, sphereBound, finalScale);
              }
            } else {
              const subtree = eScale * (eR - stateBallRadius(eState, R));
              if (subtree < best) best = subtree;
            }
          }
        }
      }
    }
    // Promote: the best candidate always continues as chain A (or, past
    // the escape radius, folds its terminal and dies); the runner-up
    // becomes chain B only on width-2+ systems — width 1 folds it frozen,
    // exactly the classic sibling certificate. An in-sphere runner-up on a
    // width-1 system folds nothing: that is the documented residual drop.
    // Ranks 3/4 (widths 3/4) continue as validity chains ONLY while
    // in-sphere; escaped they fold the same refined certificate they would
    // have folded without the slots.
    aLive = false;
    bLive = false;
    v1Live = false;
    v2Live = false;
    if (c1Key < Infinity) {
      if (
        c1R >
        (childBound
          ? escapeRadius
          : ESCAPE_FACTOR * stateBallRadius(c1State, R))
      ) {
        if (c1Cert < best) best = c1Cert;
      } else {
        aX = c1X;
        aY = c1Y;
        aZ = c1Z;
        aScale = c1Scale;
        aR = c1R;
        aState = c1State;
        aLive = true;
      }
    }
    if (c2Key < Infinity) {
      if (!wide) {
        // Width-1 runner-up: the classic frozen sibling — the exact
        // certificate the 4D DE spike measured every ghost back to, so
        // the refined path refines it; the escape-radius fold below stays
        // PLAIN on both paths (matching estimateDistance4Refined: a
        // candidate past 2R folds a bound already >= childScale * R —
        // comfortably positive, so it can never read as a ghost and
        // refining it buys nothing a marcher could see).
        if (c2R > stateBallRadius(c2State, R) && c2Cert < best) {
          const folded = refine
            ? refinedCertValue(
                de,
                c2X,
                c2Y,
                c2Z,
                c2R,
                c2Scale,
                depth + 1,
                c2State,
              )
            : c2Cert;
          if (folded < best) best = folded;
        } else if (
          futureCondensation &&
          c2R <= stateBallRadius(c2State, R) &&
          depth + 1 < firstCondensationDepth
        ) {
          if (depth + 2 === firstCondensationDepth) {
            best = expandPreBandStamps(
              de,
              depth,
              c2X,
              c2Y,
              c2Z,
              c2Scale,
              c2State,
              refine,
              best,
            );
            if (best <= sphereBound || best * finalScale < bailBelow) {
              return descentValue(best, sphereBound, finalScale);
            }
          } else {
            const subtree = c2Scale * (c2R - stateBallRadius(c2State, R));
            if (subtree < best) best = subtree;
          }
        }
      } else if (
        c2R >
        (childBound
          ? escapeRadius
          : ESCAPE_FACTOR * stateBallRadius(c2State, R))
      ) {
        if (c2Cert < best) best = c2Cert;
      } else {
        bX = c2X;
        bY = c2Y;
        bZ = c2Z;
        bScale = c2Scale;
        bR = c2R;
        bState = c2State;
        bLive = true;
      }
    }
    if (extra > 0 && c3Key < Infinity) {
      if (c3R > stateBallRadius(c3State, R)) {
        if (c3Cert < best) {
          const folded = refine
            ? refinedCertValue(
                de,
                c3X,
                c3Y,
                c3Z,
                c3R,
                c3Scale,
                depth + 1,
                c3State,
              )
            : c3Cert;
          if (folded < best) best = folded;
        }
      } else {
        v1X = c3X;
        v1Y = c3Y;
        v1Z = c3Z;
        v1Scale = c3Scale;
        v1State = c3State;
        v1Live = true;
      }
    }
    if (extra > 1 && c4Key < Infinity) {
      if (c4R > stateBallRadius(c4State, R)) {
        if (c4Cert < best) {
          const folded = refine
            ? refinedCertValue(
                de,
                c4X,
                c4Y,
                c4Z,
                c4R,
                c4Scale,
                depth + 1,
                c4State,
              )
            : c4Cert;
          if (folded < best) best = folded;
        }
      } else {
        v2X = c4X;
        v2Y = c4Y;
        v2Z = c4Z;
        v2Scale = c4Scale;
        v2State = c4State;
        v2Live = true;
      }
    }
    // Cutoff exit plus the sphere-floor pin, covering
    // the four promote folds above in one test: each of them either wrote
    // a SETTLED bound into `best` — the certificate this path folds
    // (refined for the caller that can pass a cutoff at all) at the three
    // refinable sites, the deliberately plain escape-radius bound at the
    // other two — or continued a chain, and neither the rest of this
    // level nor any deeper one can raise the running min back. Once
    // `best` is at or below the depth-0 sphere bound the eventual return
    // is already pinned at `sphereBound * finalScale`, so that case exits
    // unconditionally. Deliberately NOT a `break`: the
    // terminal bounds past the loop are folds the FULL descent only makes
    // at the depth cap, and folding one here could drop `best` below a
    // value the full computation never reaches.
    if (best <= sphereBound || best * finalScale < bailBelow) {
      return descentValue(best, sphereBound, finalScale);
    }
    if (lastLevel) {
      bandEnded = true;
      break;
    }
  }

  // Terminal bound of chains alive at the depth cap (the KIFS last-value
  // formula): non-positive when the chain tracked the attractor all the
  // way down.
  if (condensation) {
    if (aLive) {
      best = Math.min(
        best,
        scheduledCondensationTerm3(de, maxDepth, aScale, aX, aY, aZ, aState),
      );
    }
    if (bLive) {
      best = Math.min(
        best,
        scheduledCondensationTerm3(de, maxDepth, bScale, bX, bY, bZ, bState),
      );
    }
    if (v1Live) {
      best = Math.min(
        best,
        scheduledCondensationTerm3(
          de,
          maxDepth,
          v1Scale,
          v1X,
          v1Y,
          v1Z,
          v1State,
        ),
      );
    }
    if (v2Live) {
      best = Math.min(
        best,
        scheduledCondensationTerm3(
          de,
          maxDepth,
          v2Scale,
          v2X,
          v2Y,
          v2Z,
          v2State,
        ),
      );
    }
  }
  const terminalRadius = (state: number): number =>
    de.schedule
      ? de.schedule.bounds[Math.min(maxDepth, de.schedule.depth)].radius
      : stateBallRadius(state, R);
  // A band that ENDED the descent leaves nothing below its chains: their
  // ball terminal would be the plain attractor's hit signal (the phantom
  // the last-level rule removes), so it folds only at a real depth cap.
  if (aLive && !bandEnded) {
    const terminal = aScale * (aR - terminalRadius(aState));
    if (terminal < best) best = terminal;
  }
  if (bLive && !bandEnded) {
    const terminal = bScale * (bR - terminalRadius(bState));
    if (terminal < best) best = terminal;
  }
  // Validity chains fold NO cap terminal — deliberately asymmetric with
  // A/B. In-sphere means inside the bounding SPHERE, not near the
  // attractor, so a validity chain's cap terminal is a vacuous negative
  // bound that can only ever pull the estimate toward a fabricated hit
  // (the membrane direction the beam record calls the visually harmful
  // one), never fix a real one — the piece it tracks sits within
  // sigmaMax_chain * 2R of the query, sub-resolution wherever the depth
  // cap is not clamped. Measured (beam harness, all systems, both
  // estimators, widths 3/4): folding them changes NOTHING — whenever a
  // validity chain survives to the cap, chain A holds an equal-or-deeper
  // branch whose terminal already dominates — so the fold is omitted on
  // principle, not cost. (The disclosed repro3 void-false-hit uptick,
  // 0 -> 2/435 refined at width 4, comes from A's OWN terminal on
  // wanderer branches the validity slots keep alive in-sphere to the
  // depth cap — and in-sphere is not near-attractor, so the KIFS
  // last-value bound is vacuous for them at ANY cap size: re-measured
  // unchanged after the ceiling was raised from 48 to 128.)
  return descentValue(best, sphereBound, finalScale);
}

/** How many chains the fold frontier ({@link descendFold}) keeps alive.
 * Sized by measurement (the fold probe's exhaustive-reference sweep):
 * with region floors, floored keys, the drop-fold rule and the
 * floor-vs-best prune, the exhaustive frontier peaks at 10 (mandelbox
 * stress pair) to 33 (spherefold stress pair) live chains, and width 12
 * already reproduces the exhaustive values on every probe class
 * (on-attractor max 1.7e-8R vs width 8's 1.5e-3R erosion); widths past 12
 * buy nothing measurable. Fixed — the GLSL mirror sizes its arrays with
 * the same constant. */
export const SURFACE_FOLD_BEAM_WIDTH = 12;

// Module-scope scratch for descendFold — the current frontier, the
// next-level kept tuples (key-ascending), and the sector-sweep triple.
// Zero-allocation hot path; single-threaded by construction (each worker
// owns its module instance, and refinedCertValue never re-enters
// descendFold).
const FOLD_W = SURFACE_FOLD_BEAM_WIDTH;

const fcX = new Float64Array(FOLD_W);

const fcY = new Float64Array(FOLD_W);

const fcZ = new Float64Array(FOLD_W);

const fcScale = new Float64Array(FOLD_W);

const fcFloor = new Float64Array(FOLD_W);

const fcR = new Float64Array(FOLD_W);

const fcState = new Uint32Array(FOLD_W);

const fnKey = new Float64Array(FOLD_W);

const fnX = new Float64Array(FOLD_W);

const fnY = new Float64Array(FOLD_W);

const fnZ = new Float64Array(FOLD_W);

const fnScale = new Float64Array(FOLD_W);

const fnFloor = new Float64Array(FOLD_W);

const fnR = new Float64Array(FOLD_W);

const fnCert = new Float64Array(FOLD_W);

const fnState = new Uint32Array(FOLD_W);

const FOLD_SWEEP = [0, 0, 0];

/** One frontier-insertion candidate as {@link FoldFrontierTap} reports it:
 * the floored selection key and the chain state the slot would carry. */
export interface FoldFrontierCandidate {
  key: number;
  x: number;
  y: number;
  z: number;
  scale: number;
  floor: number;
  r: number;
}

/**
 * Test-only observation tap on {@link descendFold}'s frontier.
 * When installed, every candidate that reaches frontier INSERTION (i.e.
 * survived the floor-vs-best prune and the B&B skips and did not fold as
 * an escape) is reported in arrival order, and every level that completes
 * its sweep reports the kept slots in slot order — levels truncated by a
 * value-exact early exit report nothing. The contract this exists to pin:
 * the kept set is exactly the level's FOLD_W smallest floored keys, a
 * full frontier replacing its first-scanned worst slot only when a
 * STRICTLY smaller key arrives (ties evict the newcomer). The cross-check
 * lives in surface-de.test.ts as a brute-force replay of the candidate
 * stream. Production never installs a tap: the null path costs one
 * pointer check per inserted candidate and per level, and the GLSL/WGSL
 * mirrors carry no counterpart — the tap reads state, never perturbs it.
 */
export interface FoldFrontierTap {
  candidate(depth: number, c: FoldFrontierCandidate): void;
  level(depth: number, kept: FoldFrontierCandidate[]): void;
}

let foldFrontierTap: FoldFrontierTap | null = null;

/** Install (or clear, with `null`) the {@link FoldFrontierTap}. Tests
 * only; callers must clear the tap in a `finally`. */
export function setFoldFrontierTap(tap: FoldFrontierTap | null): void {
  foldFrontierTap = tap;
}

/**
 * Fold-system descent: a width-{@link SURFACE_FOLD_BEAM_WIDTH}
 * FRONTIER of chains replaces {@link descend}'s two-plus-two ladder
 * slots. The shape is forced by measurement, not preference: fold maps
 * spawn up to 81 branch candidates each, whole SETS of them stay
 * in-sphere simultaneously (exhaustive reference peaks of 30-50 live
 * chains against the affine mode's at-most-m), and a four-slot beam
 * measurably erodes the surface (exact on-attractor queries read up to
 * ~2e-2R positive). Three mechanisms make the wide frontier both correct
 * and affordable:
 *
 * - REGION FLOORS. Every candidate inherits its chain's floor — the
 *   strongest `scale · |w| · regionDist` certificate collected along its
 *   branch history (module doc, fold section) — and every value the
 *   candidate ever folds (escape certificate, drop, cap terminal) is
 *   raised to it. A chain whose floor is still 0 at the cap took every
 *   fold branch inside that branch's output region, so an exact preimage
 *   exists at every level (affine steps always are one): the query is
 *   within the chain's telescoped Lipschitz product of the attractor,
 *   and its negative cap terminal is the legitimate hit signal — while a
 *   spurious "wanderer" (the inversion-riding chains that otherwise
 *   never escape) strays by construction, earns a positive floor, and
 *   can no longer fabricate a hit. This is what turns the mid branch's
 *   escape-defeating inversion from unsound to merely expensive.
 * - FLOORED KEYS + THE DROP-FOLD RULE. Selection ranks by
 *   `max(pScale·(r − R), floor)`, so strayed branches never outrank a
 *   floor-0 (possibly true) tracker, and a tuple dropped off the
 *   frontier folds its floor when it has one — the subtree's every fold
 *   is >= its floor (floors only grow), so the drop loses tightness,
 *   never validity. Measured: violations are 0 at EVERY width with the
 *   rule active, width included only buys tracking accuracy.
 * - FLOOR-VS-BEST PRUNE. A candidate whose floor already reaches the
 *   running min cannot advance it (every deeper fold is >= the floor),
 *   so it is skipped outright — this is what collapses the frontier from
 *   branch-count blowup to the measured 10-33 peak.
 * - BRANCH-AND-BOUND SKIP (stage 2). Both the floor prune and
 *   the transform reorder above it still pay the branch decode; this
 *   skip prices the CHILD before the inverse application, from
 *   `r >= invMSigmaMin·|pre| − invTNorm`. A candidate provably past the
 *   escape radius with certificate >= best, or — frontier full — provably
 *   both non-displacing (key >= worst kept) and fold-no-op, is a state
 *   no-op and is skipped BIT-IDENTICALLY (the in-loop comment carries
 *   the case analysis; measured byte-identical on the harness's full
 *   probe gauntlet, transforms/call sharply down).
 *
 * Everything else mirrors {@link descend}: same prologue/lens, same
 * selection-key semantics otherwise, same escape-radius folds (plain on
 * both paths), same guarded refinement of escaped folds
 * ({@link refinedCertValue} — the certificate keeps its floor via max:
 * refinement examines the child's own neighbourhood, the floor its
 * branch history, so the pair's max is the strongest settled term), same
 * cutoff/sphere-floor exits after every settled fold (the cutoff and
 * sphere-floor contract carries verbatim: `best` is monotone and every folded
 * term is finalized), and the same KIFS cap terminals — floor-raised,
 * for every live chain alike (the affine body's A/B-vs-validity-slot
 * asymmetry exists to starve affine wanderers, which floors handle
 * better here). In-sphere floor-0 drops past the frontier width remain
 * the one silent residual, overshoot-direction only — measured zero at
 * this width on the probe set.
 *
 * MIRROR NOTE: the GLSL fold tracer marches this body's refine=FALSE
 * path — and refine=false IS the fold production estimator everywhere
 * (the SURFACE_FOLDS GLSL variant, the WGSL fold core, the empty-space grid
 * floors priced "plain"; refined-on-folds is harness/test-only). Region
 * floors, not refinement, carry the ghost-killing on fold systems
 * (deep-void false hits are 0 for both estimators), and
 * {@link refinedCertValue}'s branch sweep inlined into the frontier's
 * innermost GLSL loop is part of what Mesa's compiler died on (see
 * surface-material.ts's fold notes). Refinement is NOT a bit-level
 * no-op here: it carries the disclosed width-bound tail, so the
 * surface-beam harness gates the base row.
 */
function descendFold(
  de: SurfaceDE,
  p: Vec3,
  refine: boolean,
  cutoff = 0,
  footprint = 0,
): number {
  const maxDepth = footprintDepthCap(de, footprint);
  let x = p[0];
  let y = p[1];
  let z = p[2];
  let finalScale = 1;
  if (de.final) {
    const f = de.final;
    const qx = f.invM[0] * x + f.invM[1] * y + f.invM[2] * z + f.invT[0];
    const qy = f.invM[3] * x + f.invM[4] * y + f.invM[5] * z + f.invT[1];
    const qz = f.invM[6] * x + f.invM[7] * y + f.invM[8] * z + f.invT[2];
    x = qx;
    y = qy;
    z = qz;
    finalScale = f.sigmaMin;
  }

  const { order, plane, stepCos, stepSin } = de.symmetry;
  const R = de.boundingRadius;
  const [bcX, bcY, bcZ] = de.boundCenter;
  const condensation = de.condensation;
  // The first A level, where a hidden map is not admitted (surfaceRootHides).
  const rootDepth = de.schedule?.depth ?? 0;
  // The affine body's `firstCondensationDepth` gate, verbatim: the in-ball
  // eviction terminal is suppressed once the band is open at the
  // candidate's own level (its C0 term already spoke), where the enclosing
  // ball would otherwise read as a hit across its whole interior.
  const firstCondensationDepth = condensation
    ? condensation.depthBand.minDepth + rootDepth
    : Infinity;
  const startR = Math.hypot(x - bcX, y - bcY, z - bcZ);
  const sphereBound = startR - R;
  let best = Infinity;
  const bailBelow =
    cutoff > 0 && sphereBound * finalScale < cutoff ? cutoff : -Infinity;

  let chainCount = 1;
  fcX[0] = x;
  fcY[0] = y;
  fcZ[0] = z;
  fcScale[0] = 1;
  fcFloor[0] = 0;
  fcR[0] = startR;
  fcState[0] = SURFACE_CHAOS_WILDCARD;
  // Set when the finite band's last level ends the loop (see lastLevel).
  let bandEnded = false;

  for (let depth = 0; depth < maxDepth && chainCount > 0; depth++) {
    const inB = de.schedule !== undefined && depth < de.schedule.depth;
    const levelMaps = inB ? de.schedule!.maps : de.maps;
    const sectorOrder = inB ? 1 : order;
    const stage2 = !inB && !condensation;
    const childBound = de.schedule
      ? de.schedule.bounds[Math.min(depth + 1, de.schedule.depth)]
      : null;
    const R = childBound ? childBound.radius : de.boundingRadius;
    const bcX = childBound ? childBound.center[0] : de.boundCenter[0];
    const bcY = childBound ? childBound.center[1] : de.boundCenter[1];
    const bcZ = childBound ? childBound.center[2] : de.boundCenter[2];
    const escapeRadius = childBound ? childBound.escapeRadius : de.escapeRadius;
    if (condensation) {
      for (let c = 0; c < chainCount; c++) {
        const term = scheduledCondensationTerm3(
          de,
          depth,
          fcScale[c],
          fcX[c],
          fcY[c],
          fcZ[c],
          fcState[c],
        );
        if (term < best) best = term;
      }
      if (best <= sphereBound || best * finalScale < bailBelow) {
        return descentValue(best, sphereBound, finalScale);
      }
    }
    const futureCondensation = scheduledCondensationHasFutureDepth(
      de,
      depth + 1,
    );
    // THE BAND'S LAST LEVEL ({@link condensationLastLevel}): no descendant
    // of this level's children can hold an enabled C0, and each child's own
    // C0 is folded as it is generated below. Every other term this level
    // could fold — the candidate's ball certificate, the mid branch's shell
    // bound, an evicted chain's drop floor, the depth-cap ball terminal —
    // speaks for the PLAIN attractor (ball and region certificates alike
    // bound where pieces of EVERY level live), which drew a finite band's
    // phantom attractor surfaces. They are gated, the frontier swap still
    // runs, and the loop ends with this level; the terminals past it are
    // skipped (bandEnded).
    const lastLevel = condensationLastLevel(de, futureCondensation);
    let keptCount = 0;
    // Worst kept slot, maintained by a fixed-bound rescan whenever the
    // frontier is full (see the insertion comment below for why the
    // storage is deliberately UNSORTED).
    let fnWorstKey = -Infinity;
    let fnWorstIdx = 0;
    for (let c = 0; c < chainCount; c++) {
      const pScale = fcScale[c];
      const pFloor = fcFloor[c];
      const pState = fcState[c];
      let sX = fcX[c];
      let sY = fcY[c];
      let sZ = fcZ[c];
      // Stage-2 hoists: the chain-point norm is sector-invariant
      // (sectors rotate about an axis through the origin), so the affine
      // arm's |pre|² is one number per chain; 1/pScale prices the skip's
      // frontier-key condition.
      // Off under condensation. R still encloses every nested C0, so the
      // skip stays sound there, but not a no-op: a candidate's own C0 term
      // is damped to 0.9 of its distance, which can read below best when the
      // ball certificate does not. The GPU mirrors run without the skips and
      // fold that term, so skipping it here read up to 0.057 above them.
      const chainNormSq = sX * sX + sY * sY + sZ * sZ;
      const invPScale = 1 / pScale;
      for (let k = 0; k < sectorOrder; k++) {
        if (k > 0) {
          stepSector(plane, stepCos, stepSin, sX, sY, sZ, FOLD_SWEEP);
          sX = FOLD_SWEEP[0];
          sY = FOLD_SWEEP[1];
          sZ = FOLD_SWEEP[2];
        }
        for (let j = 0; j < levelMaps.length; j++) {
          const map = levelMaps[j];
          if (surfaceRootHides(map, depth, rootDepth)) continue;
          if (!inB && !surfaceChaosAllows(de.chaos, pState, map.stateIndex!)) {
            continue;
          }
          const childState = inB
            ? SURFACE_CHAOS_WILDCARD
            : (map.stateIndex ?? SURFACE_CHAOS_WILDCARD);
          const im = map.invM;
          const it = map.invT;
          // Fold-branch sweep (module doc): one candidate per inverse
          // BRANCH — 27 (boxfold), 3 (spherefold), 81 (mandelbox), 1
          // (affine map in a mixed system) — enumerated unconditionally;
          // validity never depends on which fold cell the attractor
          // actually occupies.
          const kind = map.foldKind;
          const branchCount =
            kind === SURFACE_FOLD_NONE
              ? 1
              : kind === SURFACE_FOLD_BOXFOLD
                ? 27
                : kind === SURFACE_FOLD_SPHEREFOLD
                  ? 3
                  : 81;
          const absW = map.foldSigma / map.sigmaMin;
          const regionAbsW =
            map.postInvM === null ? absW : absW * map.postSigmaMin;
          // The map's own POST-AFFINE inverse, between the sector sweep and
          // the branch machinery (the un-post stage — applied BEFORE the
          // un-weighted u-space point below, since the forward order is
          // affine -> variations -> post). `null` skips.
          let pX = sX;
          let pY = sY;
          let pZ = sZ;
          if (map.postInvM !== null && map.postInvT !== null) {
            const pm = map.postInvM;
            const pt = map.postInvT;
            pX = pm[0] * sX + pm[1] * sY + pm[2] * sZ + pt[0];
            pY = pm[3] * sX + pm[4] * sY + pm[5] * sZ + pt[1];
            pZ = pm[6] * sX + pm[7] * sY + pm[8] * sZ + pt[2];
          }
          // Stage 2 (branch-and-bound skip): a candidate whose
          // processing is provably a STATE no-op — nothing folded below
          // best, nothing displaced in the frontier — can be skipped
          // bit-identically, not merely validly. The child radius is
          // lower-bounded from `pre` alone, by the LARGER of two forms:
          //
          //     r = |invM·pre + invT| >= invMSigmaMin·|pre| − invTNorm
          //     r                     >= dot(bnbDir, pre) + invTNorm
          //
          // (the sigma form; and the directional form — project onto the
          // unit direction of invT: |x| >= dot(d, x) for unit d, so
          // r >= dot(d, invM·pre) + |invT|. The first survives invT = 0,
          // the second stays tight when the inverse translation
          // dominates the child radius — the measured fold case, where
          // the sigma form's −|invT| slack made it fire never.) The
          // directional form is radical-free and tested directly; the
          // sigma form is tested squared (both sides nonnegative by
          // construction). Two no-op classes:
          //
          // - ESCAPE skip: rLower STRICTLY > escapeRadius forces the
          //   plain escape fold, which is a no-op when also
          //   childScale·(rLower − R) >= best (the folded certificate is
          //   >= its own lower bound; a cert >= best never updates best,
          //   so the early exits cannot fire either). No frontier state
          //   involved, so this arm works at ANY keptCount.
          // - FRONTIER skip, only with the frontier FULL: (a)
          //   rLower >= R and childScale·(rLower − R) >= best — the
          //   eviction fold cannot advance the min (refinement only
          //   raises folded certificates, and at rLower = R exactly,
          //   possible only with best <= 0, the in-sphere eviction folds
          //   a positive floor or nothing — either way a no-op) — AND
          //   (b) pScale·(rLower − R) >= fnWorstKey, so key >= fnWorstKey
          //   and ties-evict-the-newcomer takes the eviction path for
          //   certain. Encoded via qReq = R + max(0, best/childScale,
          //   fnWorstKey/pScale): skip iff
          //   |pre|²·invMSigmaMin² >= (qReq + invTNorm)².
          //
          // best/fnWorstKey only DECREASE within a level, so a skip
          // decided now would also be decided at any later state;
          // enumeration order (and thus every tie-break) is untouched.
          const bnbSigma = map.invMSigmaMin;
          const bnbSigmaSq = bnbSigma * bnbSigma;
          const bnbT = map.invTNorm;
          const needE = escapeRadius + bnbT;
          const needESq = needE * needE;
          const bnbDir = map.bnbDir;
          const gX = bnbDir[0];
          const gY = bnbDir[1];
          const gZ = bnbDir[2];
          let invChildScale =
            1 /
            (pScale *
              (kind === SURFACE_FOLD_NONE ? map.sigmaMin : map.foldSigma));
          // u-space chain point (q/w), the per-axis box preimage triple
          // {u, 2−u, −2−u} with the matching per-axis output-interval
          // distances (boxfold reads them off u once; mandelbox refreshes
          // them from each spherefold branch output), and the current
          // spherefold branch output + conformal sigma + region distance.
          let ux = 0;
          let uy = 0;
          let uz = 0;
          let ru = 0;
          let px0 = 0;
          let px1 = 0;
          let px2 = 0;
          let py0 = 0;
          let py1 = 0;
          let py2 = 0;
          let pz0 = 0;
          let pz1 = 0;
          let pz2 = 0;
          let dxUp = 0;
          let dxDn = 0;
          let dyUp = 0;
          let dyDn = 0;
          let dzUp = 0;
          let dzDn = 0;
          let vx = 0;
          let vy = 0;
          let vz = 0;
          let sfSigma = 1;
          let sfRd = 0;
          // The map's authored fold lengths, hoisted out of the
          // branch loop; classic values reduce every expression to the
          // literal that shipped.
          const fr = map.foldRadii;
          const wall = fr.wall;
          const wall2 = 2 * wall;
          if (kind !== SURFACE_FOLD_NONE) {
            // The un-posted chain point (the post inverse applied to the
            // swept sX/sY/sZ above), then un-weighted into u-space — the
            // forward order affine -> variations -> post read backwards.
            ux = pX * map.foldInvW;
            uy = pY * map.foldInvW;
            uz = pZ * map.foldInvW;
            if (kind === SURFACE_FOLD_BOXFOLD) {
              px0 = ux;
              px1 = wall2 - ux;
              px2 = -wall2 - ux;
              py0 = uy;
              py1 = wall2 - uy;
              py2 = -wall2 - uy;
              pz0 = uz;
              pz1 = wall2 - uz;
              pz2 = -wall2 - uz;
              dxUp = ux > wall ? ux - wall : 0;
              dxDn = ux < -wall ? -wall - ux : 0;
              dyUp = uy > wall ? uy - wall : 0;
              dyDn = uy < -wall ? -wall - uy : 0;
              dzUp = uz > wall ? uz - wall : 0;
              dzDn = uz < -wall ? -wall - uz : 0;
            } else {
              ru = Math.sqrt(ux * ux + uy * uy + uz * uz);
            }
          }
          for (let b = 0; b < branchCount; b++) {
            let ix: number;
            let iy: number;
            let iz: number;
            let branchSigma: number;
            // The candidate's floor — its chain's floor, raised below by
            // the branch's own region certificate — is knowable BEFORE the
            // child transform (stage 1: branchRd needs only the
            // branch decode), so the floor-vs-best prune runs first and
            // only surviving branches pay the inverse application.
            let candFloor = pFloor;
            if (kind === SURFACE_FOLD_NONE) {
              if (candFloor > 0 && candFloor >= best) continue;
              // Stage-2 B&B skips (see the hoist comment above). A map with
              // its own post prices `pre` = the UN-POSTED point (pX) — the
              // chain-point hoist is sector-invariant, not post-invariant —
              // so its two bounds read pX directly; post-free maps keep the
              // hoisted chain-point forms bit for bit.
              const preNormSq =
                map.postInvM !== null
                  ? pX * pX + pY * pY + pZ * pZ
                  : chainNormSq;
              const rDir =
                (map.postInvM !== null
                  ? gX * pX + gY * pY + gZ * pZ
                  : gX * sX + gY * sY + gZ * sZ) + bnbT;
              const rEsc = R + best * invChildScale;
              if (stage2 && rDir > escapeRadius && rDir >= rEsc) continue;
              const sTerm = preNormSq * bnbSigmaSq;
              if (stage2 && sTerm > needESq) {
                const needC = rEsc + bnbT;
                if (needC <= 0 || sTerm >= needC * needC) continue;
              }
              if (stage2 && keptCount === FOLD_W) {
                const qReq =
                  R +
                  Math.max(
                    0,
                    Math.max(best * invChildScale, fnWorstKey * invPScale),
                  );
                if (rDir >= qReq) continue;
                const need = qReq + bnbT;
                if (sTerm >= need * need) continue;
              }
              ix = im[0] * pX + im[1] * pY + im[2] * pZ + it[0];
              iy = im[3] * pX + im[4] * pY + im[5] * pZ + it[1];
              iz = im[6] * pX + im[7] * pY + im[8] * pZ + it[2];
              branchSigma = map.sigmaMin;
            } else {
              let branchRd: number;
              if (
                kind === SURFACE_FOLD_SPHEREFOLD ||
                (kind === SURFACE_FOLD_MANDELBOX && b % 27 === 0)
              ) {
                // (Re)compute the spherefold branch this b enters: outer
                // identity, inner ×mR²/fR² (conformal sigma fR²/mR²), mid
                // inversion in the sphere of radius fR (query-dependent
                // sigma |u|/fR — module doc), each with its distance to the
                // branch's OUTPUT region (outer outside radius fR, inner
                // inside fR²/mR, mid the shell between).
                const s = kind === SURFACE_FOLD_SPHEREFOLD ? b : b / 27;
                if (s === 0) {
                  vx = ux;
                  vy = uy;
                  vz = uz;
                  sfSigma = 1;
                  sfRd = ru < fr.fixedR ? fr.fixedR - ru : 0;
                } else if (s === 1) {
                  vx = fr.innerScale * ux;
                  vy = fr.innerScale * uy;
                  vz = fr.innerScale * uz;
                  sfSigma = fr.innerSigma;
                  sfRd = ru > fr.outputR ? ru - fr.outputR : 0;
                } else {
                  if (ru < fr.midMinR) {
                    // Inverting a chain point this close to the sector
                    // origin would overflow the GLSL mirror's f32; the mid
                    // piece lives in the u-space shell fR <= |·| <= fR²/mR,
                    // so fold the shell bound |w|·(fR − |u|) — ~pScale·|w|·fR,
                    // never a near-zero ghost term — and skip the branch
                    // (box expansion included). A settled fold, so the
                    // standard exits apply. At the band's last level the
                    // shell bound speaks for out-of-band content only (the
                    // branch produces no candidate, and one it would is at
                    // radius fR²/|u| — far outside every C0's ball), so the
                    // fold is skipped with it.
                    if (!lastLevel) {
                      let shellCert = pScale * regionAbsW * (fr.fixedR - ru);
                      if (pFloor > shellCert) shellCert = pFloor;
                      if (shellCert < best) {
                        best = shellCert;
                        if (
                          best <= sphereBound ||
                          best * finalScale < bailBelow
                        ) {
                          return descentValue(best, sphereBound, finalScale);
                        }
                      }
                    }
                    if (kind === SURFACE_FOLD_MANDELBOX) b += 26;
                    continue;
                  }
                  const invR2 = fr.fixedR2 / (ru * ru);
                  vx = ux * invR2;
                  vy = uy * invR2;
                  vz = uz * invR2;
                  sfSigma = ru * fr.invFixedR;
                  sfRd =
                    ru < fr.fixedR
                      ? fr.fixedR - ru
                      : ru > fr.outputR
                        ? ru - fr.outputR
                        : 0;
                }
                // This sphere branch's childScale reciprocal for the
                // stage-2 skip (sfSigma just changed).
                invChildScale = 1 / (pScale * map.foldSigma * sfSigma);
                if (kind === SURFACE_FOLD_MANDELBOX) {
                  px0 = vx;
                  px1 = wall2 - vx;
                  px2 = -wall2 - vx;
                  py0 = vy;
                  py1 = wall2 - vy;
                  py2 = -wall2 - vy;
                  pz0 = vz;
                  pz1 = wall2 - vz;
                  pz2 = -wall2 - vz;
                  dxUp = vx > wall ? vx - wall : 0;
                  dxDn = vx < -wall ? -wall - vx : 0;
                  dyUp = vy > wall ? vy - wall : 0;
                  dyDn = vy < -wall ? -wall - vy : 0;
                  dzUp = vz > wall ? vz - wall : 0;
                  dzDn = vz < -wall ? -wall - vz : 0;
                }
              }
              let cx: number;
              let cy: number;
              let cz: number;
              if (kind === SURFACE_FOLD_SPHEREFOLD) {
                cx = vx;
                cy = vy;
                cz = vz;
                branchRd = sfRd;
              } else {
                // Box branch decode: per-axis preimage selectors, x
                // fastest (b = selX + 3·selY + 9·selZ), each selector
                // paired with the distance from the source point to that
                // branch's output interval (id [−1,1], up (−inf,1],
                // down [−1,inf)).
                const bb = kind === SURFACE_FOLD_BOXFOLD ? b : b % 27;
                const selX = bb % 3;
                const selY = ((bb / 3) | 0) % 3;
                const selZ = (bb / 9) | 0;
                cx = selX === 0 ? px0 : selX === 1 ? px1 : px2;
                cy = selY === 0 ? py0 : selY === 1 ? py1 : py2;
                cz = selZ === 0 ? pz0 : selZ === 1 ? pz1 : pz2;
                const ddx =
                  selX === 0
                    ? dxUp > dxDn
                      ? dxUp
                      : dxDn
                    : selX === 1
                      ? dxUp
                      : dxDn;
                const ddy =
                  selY === 0
                    ? dyUp > dyDn
                      ? dyUp
                      : dyDn
                    : selY === 1
                      ? dyUp
                      : dyDn;
                const ddz =
                  selZ === 0
                    ? dzUp > dzDn
                      ? dzUp
                      : dzDn
                    : selZ === 1
                      ? dzUp
                      : dzDn;
                const boxRd2 = ddx * ddx + ddy * ddy + ddz * ddz;
                const boxRd = boxRd2 > 0 ? Math.sqrt(boxRd2) : 0;
                branchRd =
                  kind === SURFACE_FOLD_BOXFOLD
                    ? boxRd
                    : sfRd > sfSigma * boxRd
                      ? sfRd
                      : sfSigma * boxRd;
              }
              if (branchRd > 0) {
                const flr = pScale * regionAbsW * branchRd;
                if (flr > candFloor) candFloor = flr;
              }
              // Floor-vs-best prune: every fold the candidate's subtree
              // could ever contribute is >= its floor, which already
              // cannot advance the min. Pruned branches never reach the
              // inverse application below.
              if (candFloor > 0 && candFloor >= best) continue;
              // Stage-2 B&B skips (see the hoist comment above); the
              // bounds read the branch preimage exactly, after the shell
              // guard.
              const rDir = gX * cx + gY * cy + gZ * cz + bnbT;
              const rEsc = R + best * invChildScale;
              if (stage2 && rDir > escapeRadius && rDir >= rEsc) continue;
              const sTerm = (cx * cx + cy * cy + cz * cz) * bnbSigmaSq;
              if (stage2 && sTerm > needESq) {
                const needC = rEsc + bnbT;
                if (needC <= 0 || sTerm >= needC * needC) continue;
              }
              if (stage2 && keptCount === FOLD_W) {
                const qReq =
                  R +
                  Math.max(
                    0,
                    Math.max(best * invChildScale, fnWorstKey * invPScale),
                  );
                if (rDir >= qReq) continue;
                const need = qReq + bnbT;
                if (sTerm >= need * need) continue;
              }
              ix = im[0] * cx + im[1] * cy + im[2] * cz + it[0];
              iy = im[3] * cx + im[4] * cy + im[5] * cz + it[1];
              iz = im[6] * cx + im[7] * cy + im[8] * cz + it[2];
              branchSigma = map.foldSigma * sfSigma;
            }
            const icx = ix - bcX;
            const icy = iy - bcY;
            const icz = iz - bcZ;
            const r = Math.sqrt(icx * icx + icy * icy + icz * icz);
            const childScale = pScale * branchSigma;
            if (condensation) {
              const shapeTerm = scheduledCondensationTerm3(
                de,
                depth + 1,
                childScale,
                ix,
                iy,
                iz,
                childState,
              );
              if (shapeTerm < best) best = shapeTerm;
            }
            let key = pScale * (r - R);
            if (candFloor > 0 && candFloor > key) key = candFloor;
            // The candidate's ball certificate — the affine body's
            // last-level rule: at the band's last level it would bound the
            // plain attractor, so it folds nothing (the escape fold below
            // and the out-of-sphere eviction fold become no-ops).
            let cert = lastLevel ? Infinity : childScale * (r - R);
            if (candFloor > 0 && candFloor > cert) cert = candFloor;
            // Past the escape radius deeper refinement cannot improve the
            // min: fold the (floor-raised) certificate plain, exactly as
            // the affine body's escape-radius folds stay plain.
            if (r > escapeRadius) {
              if (cert < best) {
                best = cert;
                if (best <= sphereBound || best * finalScale < bailBelow) {
                  return descentValue(best, sphereBound, finalScale);
                }
              }
              continue;
            }
            if (foldFrontierTap !== null) {
              foldFrontierTap.candidate(depth, {
                key,
                x: ix,
                y: iy,
                z: iz,
                scale: childScale,
                floor: candFloor,
                r,
              });
            }
            // Frontier insertion: UNSORTED storage with a tracked worst
            // slot. The kept set is still exactly the level's FOLD_W
            // smallest floored keys — a full frontier replaces its worst
            // slot whenever a smaller key arrives, ties evicting the
            // newcomer — only the storage ORDER differs from the sorted
            // insert-shift this replaces. The shape is forced by the GLSL
            // mirror: Mesa's compiler dies outright on the data-dependent
            // shift chains (measured on Iris Xe: seconds of linkProgram
            // stall, then VALIDATE_STATUS false with an empty info log and
            // a lost GL context — the driver-reset signature), while one
            // indexed write plus a fixed-bound read-only rescan compiles
            // fine; the oracle keeps the identical structure so the two
            // stay in lockstep term for term. Whatever leaves the kept set
            // — this candidate, or the displaced worst slot — folds:
            // escaped tuples their certificate, in-sphere tuples their
            // floor (the drop-fold rule; a floor-0 in-sphere drop stays
            // the silent overshoot-direction residual, measured zero at
            // this width).
            let evX = 0;
            let evY = 0;
            let evZ = 0;
            let evScale = 0;
            let evR = 0;
            let evCert = 0;
            let evFloor = 0;
            let evState = SURFACE_CHAOS_WILDCARD;
            let evHas = false;
            if (keptCount === FOLD_W && key >= fnWorstKey) {
              evX = ix;
              evY = iy;
              evZ = iz;
              evScale = childScale;
              evR = r;
              evCert = cert;
              evFloor = candFloor;
              evState = childState;
              evHas = true;
            } else {
              let slot: number;
              if (keptCount === FOLD_W) {
                slot = fnWorstIdx;
                evX = fnX[slot];
                evY = fnY[slot];
                evZ = fnZ[slot];
                evScale = fnScale[slot];
                evR = fnR[slot];
                evCert = fnCert[slot];
                evFloor = fnFloor[slot];
                evState = fnState[slot];
                evHas = true;
              } else {
                slot = keptCount;
                keptCount++;
              }
              fnKey[slot] = key;
              fnX[slot] = ix;
              fnY[slot] = iy;
              fnZ[slot] = iz;
              fnScale[slot] = childScale;
              fnFloor[slot] = candFloor;
              fnR[slot] = r;
              fnCert[slot] = cert;
              fnState[slot] = childState;
              // Recompute the worst kept key once the frontier is full —
              // a fixed-bound scan of reads, first max wins.
              if (keptCount === FOLD_W) {
                fnWorstKey = -Infinity;
                fnWorstIdx = 0;
                for (let s = 0; s < FOLD_W; s++) {
                  if (fnKey[s] > fnWorstKey) {
                    fnWorstKey = fnKey[s];
                    fnWorstIdx = s;
                  }
                }
              }
            }
            if (evHas) {
              if (evR > R) {
                if (evCert < best) {
                  let folded = evCert;
                  if (refine) {
                    const rc = refinedCertValue(
                      de,
                      evX,
                      evY,
                      evZ,
                      evR,
                      evScale,
                      depth + 1,
                      evState,
                    );
                    if (rc > folded) folded = rc;
                  }
                  if (folded < best) {
                    best = folded;
                    if (best <= sphereBound || best * finalScale < bailBelow) {
                      return descentValue(best, sphereBound, finalScale);
                    }
                  }
                }
              } else if (
                futureCondensation &&
                depth + 1 < firstCondensationDepth
              ) {
                if (depth + 2 === firstCondensationDepth) {
                  best = expandPreBandStampsFold(
                    de,
                    depth,
                    evX,
                    evY,
                    evZ,
                    evScale,
                    evState,
                    evFloor,
                    best,
                  );
                  if (best <= sphereBound || best * finalScale < bailBelow) {
                    return descentValue(best, sphereBound, finalScale);
                  }
                } else {
                  const subtree = evScale * (evR - R);
                  if (subtree < best) best = subtree;
                  if (best <= sphereBound || best * finalScale < bailBelow) {
                    return descentValue(best, sphereBound, finalScale);
                  }
                }
              } else if (!lastLevel && evFloor > 0 && evFloor < best) {
                // The drop-fold rule — gated at the band's last level like
                // every other non-C0 term: the floor is a valid bound for
                // the subtree's pieces at ANY level, so near out-of-band
                // content it reads small and fabricates the phantom the
                // last-level rule removes. The band's own signal is already
                // folded per candidate above.
                best = evFloor;
                if (best <= sphereBound || best * finalScale < bailBelow) {
                  return descentValue(best, sphereBound, finalScale);
                }
              }
            }
          }
        }
      }
    }
    // The kept tuples become the next frontier (key/cert are selection
    // artifacts; the chains carry point, scale, floor and radius).
    for (let i = 0; i < keptCount; i++) {
      fcX[i] = fnX[i];
      fcY[i] = fnY[i];
      fcZ[i] = fnZ[i];
      fcScale[i] = fnScale[i];
      fcFloor[i] = fnFloor[i];
      fcR[i] = fnR[i];
      fcState[i] = fnState[i];
    }
    chainCount = keptCount;
    if (foldFrontierTap !== null) {
      const kept: FoldFrontierCandidate[] = [];
      for (let i = 0; i < keptCount; i++) {
        kept.push({
          key: fnKey[i],
          x: fnX[i],
          y: fnY[i],
          z: fnZ[i],
          scale: fnScale[i],
          floor: fnFloor[i],
          r: fnR[i],
        });
      }
      foldFrontierTap.level(depth, kept);
    }
    // THE BAND ENDS HERE (the affine body's break): every level below this
    // one holds out-of-band content only, so the kept frontier would never
    // reach a term the band displays.
    if (lastLevel) {
      bandEnded = true;
      break;
    }
  }

  // Floor-raised KIFS terminals for every chain alive at the depth cap: a
  // floor-0 chain is a true preimage orbit (its negative terminal is the
  // hit signal), a strayed chain folds its certified positive floor.
  // A band that ENDED the descent leaves nothing below its chains: their
  // ball terminal would be the plain attractor's hit signal (the phantom
  // the last-level rule removes), so it folds only at a real depth cap —
  // the affine body's !bandEnded asymmetry, with the condensation terms
  // kept (they are +Infinity outside the band, no-ops either way).
  const terminalR = de.schedule
    ? de.schedule.bounds[Math.min(maxDepth, de.schedule.depth)].radius
    : R;
  for (let c = 0; c < chainCount; c++) {
    if (condensation) {
      const shapeTerm = scheduledCondensationTerm3(
        de,
        maxDepth,
        fcScale[c],
        fcX[c],
        fcY[c],
        fcZ[c],
        fcState[c],
      );
      if (shapeTerm < best) best = shapeTerm;
    }
    if (!bandEnded) {
      let terminal = fcScale[c] * (fcR[c] - terminalR);
      if (fcFloor[c] > 0 && fcFloor[c] > terminal) terminal = fcFloor[c];
      if (terminal < best) best = terminal;
    }
  }
  return descentValue(best, sphereBound, finalScale);
}

/**
 * Pure-fold FINAL-transform lens descent: the visible set is
 * `F(A)` with `F = w·V(M p + t)` and `V` a fold family, so
 *
 *     dist(p, F(A)) = |w| · dist(p/w, V(Y))          (odd folds; Y = M·A + t)
 *                   >= |w| · min_c max( regionDist_c(p/w),
 *                                       sigma_c · dist(B_c^-1(p/w), Y) )
 *                   >= min_c max( |w|·regionDist_c(p/w),
 *                                 |w|·sigma_c·sigmaMin(M) · dist(q_c, A) )
 *
 * — exactly the fold-branch sweep vocabulary (branch preimages,
 * conformal sigmas, region floors) lifted ONE level, to the query itself:
 * each fold branch seeds a root descent at `q_c = invM·B_c^-1(p/w) + invT`
 * through the UNTOUCHED descent cores ({@link descend}/{@link descendFold}
 * — `de.final` is null whenever `de.foldFinal` is set, so the cores run
 * their no-lens arithmetic verbatim), and the estimate is the min over
 * branch terms, floored by the visible-set sphere bound
 * `|p| − visibleBoundingRadius`.
 *
 * Three prunes keep the branch loop from costing its worst case, each
 * VALUE-EXACT (a pruned branch's term is proven `>= best`, so the min is
 * untouched):
 *
 * - REGION FLOOR vs best: `|w|·regionDist_c >= best` — every value the
 *   branch could contribute is at least its floor.
 * - SPHERE CERTIFICATE vs best: `factor_c·(|q_c| − R) >= best` — the
 *   core's return never undercuts its own depth-0 sphere bound.
 * - VISIBLE-SPHERE PIN (the sphere-floor argument, outer edition): once
 *   `best <= |p| − visibleR` the eventual `max(best, visBound)` is pinned;
 *   return it immediately, bit-exact for every caller.
 *
 * The spherefold MID branch keeps its {@link SPHEREFOLD_MID_MIN_R} shell
 * guard: a query that close to the origin in u-space folds the settled
 * shell bound `|w|·(1 − ru)` instead of inverting (and, for the mandelbox,
 * skips that sphere branch's whole box expansion), exactly as the iterated
 * sweep does.
 *
 * BRANCH ORDER IS DELIBERATELY THE INDEX ORDER (measured 2026-07-30 — do
 * not "fix" this without re-measuring). The prunes all
 * test against the running `best`, so visiting a near-argmin branch first
 * would strengthen every later one, and best-FIRST ordering (seed the
 * sweep with the argmin of each branch's exact depth-0 lower bound
 * `max(floor_c, factor_c·(rq_c − R))`, kept in six scalars, then sweep
 * skipping it) was implemented in all of this function, its WGSL mirror
 * and their tests, and REVERTED. It works as designed and still loses:
 * core descents per call fell 4.46 -> 2.26 on the `lensMandelboxOverTetra`
 * archetype and 6.83 -> 5.94 on the identity-lens field class (9-15% of CPU
 * wall, `scripts/lens-branch-cost.harness.ts`), but the real Iris Xe driver
 * measured 1.46-1.54x SLOWER end to end (frame-lens 3425 -> 4986ms,
 * unproj-lens 184 -> 283ms), because pricing all 81 branch preimages a
 * second time costs the GPU more than the ~16% of descent transforms it
 * saves — the branch-and-bound's stage-2 verdict, one level up. The
 * survivors that remain after seeding are branches whose preimages land
 * INSIDE the bounding ball, where the depth-0 sphere certificate is vacuous
 * at ANY visit order, so ordering had already reached its ceiling. Cutting
 * the sweep's remaining ~4.3x tax over the un-lensed system needs a
 * stronger in-ball certificate, not a cheaper route to this one.
 *
 * AND THE STRONGER IN-BALL CERTIFICATE IS AT ITS CEILING TOO (measured
 * 2026-07-30 — the sentence above sends a reader here, so read
 * this before building one). The strongest in-ball certificate that
 * exists is a conservative distance floor over the BASE attractor,
 * sampled at each branch preimage: `surface-grid.ts` prices its cells
 * with a FULL descent at the cell center, so nothing short of an exact
 * `dist(q_c, A)` beats one by more than a cell radius. Wired in as a
 * fourth prune (`factor_c · floor_grid(q_c) >= best`, NEAREST fetch, the
 * grid built over the same transforms with no final) and measured on the
 * three systems of `scripts/lens-branch-cost.harness.ts` — core descents
 * per call, then transforms per call, at the harness pose and at the 0.6x
 * framing where the class costs 2-3x more per ray:
 *
 *   lensMandelboxIdentityOverDefault  6.83 -> 3.71 (262 -> 170)
 *     at 0.6x                         7.57 -> 2.97 (356 -> 211), 1.68x wall
 *   lensMandelboxOverTetra            4.46 -> 4.33 (195 -> 190)
 *     at 0.6x                         3.68 -> 3.33 (158 -> 145), 1.12x wall
 *   lensBoxfoldOverTetra              2.34 -> 2.31 ( 44 ->  43)
 *     at 0.6x                         1.15 -> 1.10 ( 91 ->  91), 0.98x wall
 *
 * ONE system pays — the identity-lens field class — and it pays MORE the
 * closer the camera gets: gridless survivors RISE across that sweep (6.83
 * -> 7.57) while pruned ones FALL (3.71 -> 2.97). The
 * `lensMandelboxOverTetra` archetype and the boxfold lens get 3-12% and
 * nothing, and would still pay the fetch. Neither grid resolution nor cube
 * reach is the limit: 32 and 64 agree within 0.1 descents, and inflating
 * the cover to 2x/4x the descent ball moves nothing monotonically (4.27 ->
 * 4.12 -> 4.26). What the floors cannot kill are branches whose preimages
 * sit genuinely NEAR the base attractor, where a floor is zero by
 * construction — real candidates for the min, not waste. So most of the
 * ~4.3x tax is what a lens with several preimages near its own attractor
 * simply COSTS.
 *
 * NOT LANDED, and the shape of the refusal matters as much as the numbers.
 * Unlike the three prunes above, this one is SOUND BUT NOT VALUE-EXACT: a
 * floor bounds the TRUE distance, which the core's return only
 * under-estimates, so a pruned branch's exact term can sit below `best` and
 * a grid-carrying DE returns `>=` the gridless one (measured 0 deviation
 * over 12,000 points at cutoff 0 — the inexactness is structural, not
 * frequent). Every mirror not sampling the same floors is therefore a
 * DIFFERENT estimator, which is a fourth mirror's worth of obligation for a
 * win one system in three can spend — against a lineage where the
 * branch-and-bound's stage 2 and the ordering pass above were both
 * CPU-positive and measured NET NEGATIVE on the real Iris driver, and where
 * this trade adds divergent memory traffic where those two added ALU. If it
 * is ever revisited: the field class is where the prize is, the tables
 * above are what a fresh attempt has to beat, and the real-driver
 * `bench:surface` verdict has to be green first or the GPU A/B that would
 * decide it cannot be read.
 *
 * CUTOFF CONTRACT (the march-epsilon one, honored verbatim): inner descents
 * receive `min(best, cutoff)/factor_c` when `cutoff > 0` — an inner value
 * below that line certifies its term below `min(best, cutoff)`, so any
 * inexact (early-exited) term forces the final return under the cutoff, and
 * every return at or above the cutoff is a min over EXACT terms. With
 * `cutoff <= 0` the inner descents run full (`0`), keeping the value
 * callers (normals, AO taps, the grid's floor build) bit-exact — the prunes
 * above carry the cost saving instead.
 */
function descendLens(
  de: SurfaceDE,
  p: Vec3,
  refine: boolean,
  cutoff = 0,
  footprint = 0,
  sample?: SurfaceDistanceSample,
): number {
  const lens = de.foldFinal!;
  const R = de.boundingRadius;
  const [bcX, bcY, bcZ] = de.boundCenter;
  const hasFolds = deHasFolds(de);
  // The VISIBLE ball stays origin-centered (its own bound, its own
  // radius); only the raw attractor's descent ball carries the probe-fit
  // center.
  const visBound =
    Math.sqrt(p[0] * p[0] + p[1] * p[1] + p[2] * p[2]) -
    de.visibleBoundingRadius;
  const kind = lens.foldKind;
  const absW = lens.absW;
  const im = lens.invM;
  const it = lens.invT;
  const sigmaMinM = lens.sigmaMin;
  const regionAbsW = lens.postInvM === null ? absW : absW * lens.postSigmaMin;
  // The lens's own post-affine inverse, un-applied FIRST (the lens's map is
  // affine -> variations -> post, so its inverse starts with the un-post).
  // `null` — every lens predating posts — skips with the query untouched.
  let pqx = p[0];
  let pqy = p[1];
  let pqz = p[2];
  if (lens.postInvM !== null && lens.postInvT !== null) {
    const pm = lens.postInvM;
    const pt = lens.postInvT;
    const ux0 = pm[0] * pqx + pm[1] * pqy + pm[2] * pqz + pt[0];
    const uy0 = pm[3] * pqx + pm[4] * pqy + pm[5] * pqz + pt[1];
    const uz0 = pm[6] * pqx + pm[7] * pqy + pm[8] * pqz + pt[2];
    pqx = ux0;
    pqy = uy0;
    pqz = uz0;
  }

  const ux = pqx * lens.invW;
  const uy = pqy * lens.invW;
  const uz = pqz * lens.invW;
  if (kind === SURFACE_LENS_SWIRL) {
    LENS_QUERY[0] = ux;
    LENS_QUERY[1] = uy;
    LENS_QUERY[2] = uz;
    inverseSwirlInto(LENS_QUERY, LENS_QUERY);
    const vx = LENS_QUERY[0];
    const vy = LENS_QUERY[1];
    const vz = LENS_QUERY[2];
    LENS_QUERY[0] = im[0] * vx + im[1] * vy + im[2] * vz + it[0];
    LENS_QUERY[1] = im[3] * vx + im[4] * vy + im[5] * vz + it[1];
    LENS_QUERY[2] = im[6] * vx + im[7] * vy + im[8] * vz + it[2];
    // sigmaMin already includes the separate post-affine minimum.
    const affineFactor = absW * sigmaMinM;
    const factor = affineFactor / lens.swirlLipschitz!;
    // A visible floor that already rejects the hit must not let an early,
    // inexact raw result become a larger stride after division by L<G.
    // Scalar calls retain their original cutoff and exact value behavior.
    const innerCutoff =
      cutoff > 0 && (!sample || visBound < cutoff) ? cutoff / factor : 0;
    // G compensates stride and acceptance, never the core's chosen LOD.
    // Dividing the footprint by factor would enlarge it by G and silently
    // coarsen the raw geometry under the otherwise compensated hit test.
    const innerFootprint = footprint > 0 ? footprint / affineFactor : 0;
    const inner = hasFolds
      ? descendFold(de, LENS_QUERY, refine, innerCutoff, innerFootprint)
      : descend(de, LENS_QUERY, refine, innerCutoff, innerFootprint);
    const d = Math.max(visBound, factor * inner);
    if (sample) {
      const lipschitz = swirlMarchInverseLipschitz(
        Math.sqrt(ux * ux + uy * uy + uz * uz),
        lens.swirlRadius!,
        lens.swirlLipschitz!,
      );
      sample.stride =
        cutoff > 0 && d < cutoff
          ? d
          : Math.max(visBound, (affineFactor / lipschitz) * inner);
    }
    return d;
  }
  let best = Infinity;

  // Per-axis box preimage triples + output-interval distances (boxfold
  // reads them off u once; the mandelbox refreshes them from each
  // spherefold branch output) — the iterated sweep's locals, one level up.
  let px0 = 0;
  let px1 = 0;
  let px2 = 0;
  let py0 = 0;
  let py1 = 0;
  let py2 = 0;
  let pz0 = 0;
  let pz1 = 0;
  let pz2 = 0;
  let dxUp = 0;
  let dxDn = 0;
  let dyUp = 0;
  let dyDn = 0;
  let dzUp = 0;
  let dzDn = 0;
  let vx = 0;
  let vy = 0;
  let vz = 0;
  let sfSigma = 1;
  let sfRd = 0;
  let ru = 0;
  // The LENS fold's own authored lengths — a final transform
  // carries its three fields exactly like a base map, and the classic set
  // reduces every expression below to the literal that shipped.
  const fr = lens.foldRadii;
  const wall = fr.wall;
  const wall2 = 2 * wall;
  if (kind === SURFACE_FOLD_BOXFOLD) {
    px0 = ux;
    px1 = wall2 - ux;
    px2 = -wall2 - ux;
    py0 = uy;
    py1 = wall2 - uy;
    py2 = -wall2 - uy;
    pz0 = uz;
    pz1 = wall2 - uz;
    pz2 = -wall2 - uz;
    dxUp = ux > wall ? ux - wall : 0;
    dxDn = ux < -wall ? -wall - ux : 0;
    dyUp = uy > wall ? uy - wall : 0;
    dyDn = uy < -wall ? -wall - uy : 0;
    dzUp = uz > wall ? uz - wall : 0;
    dzDn = uz < -wall ? -wall - uz : 0;
  } else {
    ru = Math.sqrt(ux * ux + uy * uy + uz * uz);
  }

  const branchCount = foldBranchCount(kind);
  for (let b = 0; b < branchCount; b++) {
    if (
      kind === SURFACE_FOLD_SPHEREFOLD ||
      (kind === SURFACE_FOLD_MANDELBOX && b % 27 === 0)
    ) {
      const s = kind === SURFACE_FOLD_SPHEREFOLD ? b : b / 27;
      if (s === 0) {
        vx = ux;
        vy = uy;
        vz = uz;
        sfSigma = 1;
        sfRd = ru < fr.fixedR ? fr.fixedR - ru : 0;
      } else if (s === 1) {
        vx = fr.innerScale * ux;
        vy = fr.innerScale * uy;
        vz = fr.innerScale * uz;
        sfSigma = fr.innerSigma;
        sfRd = ru > fr.outputR ? ru - fr.outputR : 0;
      } else {
        if (ru < fr.midMinR) {
          // Shell guard (see doc): fold the settled shell bound and skip
          // the branch, box expansion included.
          const shellCert = regionAbsW * (fr.fixedR - ru);
          if (shellCert < best) {
            best = shellCert;
            if (best <= visBound) return visBound;
            if (cutoff > 0 && best < cutoff) {
              return best > visBound ? best : visBound;
            }
          }
          if (kind === SURFACE_FOLD_MANDELBOX) b += 26;
          continue;
        }
        const invR2 = fr.fixedR2 / (ru * ru);
        vx = ux * invR2;
        vy = uy * invR2;
        vz = uz * invR2;
        sfSigma = ru * fr.invFixedR;
        sfRd =
          ru < fr.fixedR
            ? fr.fixedR - ru
            : ru > fr.outputR
              ? ru - fr.outputR
              : 0;
      }
      if (kind === SURFACE_FOLD_MANDELBOX) {
        px0 = vx;
        px1 = wall2 - vx;
        px2 = -wall2 - vx;
        py0 = vy;
        py1 = wall2 - vy;
        py2 = -wall2 - vy;
        pz0 = vz;
        pz1 = wall2 - vz;
        pz2 = -wall2 - vz;
        dxUp = vx > wall ? vx - wall : 0;
        dxDn = vx < -wall ? -wall - vx : 0;
        dyUp = vy > wall ? vy - wall : 0;
        dyDn = vy < -wall ? -wall - vy : 0;
        dzUp = vz > wall ? vz - wall : 0;
        dzDn = vz < -wall ? -wall - vz : 0;
      }
    }
    let cx: number;
    let cy: number;
    let cz: number;
    let branchRd: number;
    if (kind === SURFACE_FOLD_SPHEREFOLD) {
      cx = vx;
      cy = vy;
      cz = vz;
      branchRd = sfRd;
    } else {
      const bb = kind === SURFACE_FOLD_BOXFOLD ? b : b % 27;
      const selX = bb % 3;
      const selY = ((bb / 3) | 0) % 3;
      const selZ = (bb / 9) | 0;
      cx = selX === 0 ? px0 : selX === 1 ? px1 : px2;
      cy = selY === 0 ? py0 : selY === 1 ? py1 : py2;
      cz = selZ === 0 ? pz0 : selZ === 1 ? pz1 : pz2;
      const ddx =
        selX === 0 ? (dxUp > dxDn ? dxUp : dxDn) : selX === 1 ? dxUp : dxDn;
      const ddy =
        selY === 0 ? (dyUp > dyDn ? dyUp : dyDn) : selY === 1 ? dyUp : dyDn;
      const ddz =
        selZ === 0 ? (dzUp > dzDn ? dzUp : dzDn) : selZ === 1 ? dzUp : dzDn;
      const boxRd2 = ddx * ddx + ddy * ddy + ddz * ddz;
      const boxRd = boxRd2 > 0 ? Math.sqrt(boxRd2) : 0;
      branchRd =
        kind === SURFACE_FOLD_BOXFOLD
          ? boxRd
          : sfRd > sfSigma * boxRd
            ? sfRd
            : sfSigma * boxRd;
    }
    const floor = regionAbsW * branchRd;
    if (floor > 0 && floor >= best) continue;
    const qx = im[0] * cx + im[1] * cy + im[2] * cz + it[0];
    const qy = im[3] * cx + im[4] * cy + im[5] * cz + it[1];
    const qz = im[6] * cx + im[7] * cy + im[8] * cz + it[2];
    const factor = absW * sfSigma * sigmaMinM;
    const qcx = qx - bcX;
    const qcy = qy - bcY;
    const qcz = qz - bcZ;
    const rq = Math.sqrt(qcx * qcx + qcy * qcy + qcz * qcz);
    // The core's return never undercuts its own depth-0 sphere bound
    // (|q − boundCenter| − R against the probe-fit ball), so a branch
    // whose scaled sphere certificate already reaches the running min
    // cannot advance it — skip the whole descent, exactly.
    if (factor * (rq - R) >= best) continue;
    const innerCutoff =
      cutoff > 0 ? (best < cutoff ? best : cutoff) / factor : 0;
    // The footprint scales like the cutoff: a world feature of
    // size f is an inner-space feature of size f / factor — a lens with
    // |w| > 1 SHRINKS inner features in world terms, so dividing keeps
    // the cap resolving exactly to the caller's resolution either way.
    const innerFootprint = footprint > 0 ? footprint / factor : 0;
    LENS_QUERY[0] = qx;
    LENS_QUERY[1] = qy;
    LENS_QUERY[2] = qz;
    const inner = hasFolds
      ? descendFold(de, LENS_QUERY, refine, innerCutoff, innerFootprint)
      : descend(de, LENS_QUERY, refine, innerCutoff, innerFootprint);
    let term = factor * inner;
    if (floor > term) term = floor;
    if (term < best) {
      best = term;
      if (best <= visBound) return visBound;
      if (cutoff > 0 && best < cutoff) {
        return best > visBound ? best : visBound;
      }
    }
  }
  return best > visBound ? best : visBound;
}

/** Scratch query triple for {@link descendLens}' root descents — module
 * scope so the branch loop never allocates. Single-threaded by
 * construction, like the descent scratch above. */
const LENS_QUERY: Vec3 = [0, 0, 0];

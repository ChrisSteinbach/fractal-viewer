import { descend } from "./surface-de-descent";
import { descendFold } from "./surface-de-fold";
import { descendLens } from "./surface-de-lens";
import { deHasFolds, foldBranchCount } from "./surface-de-query";
import { SURFACE_FOLD_BEAM_WIDTH } from "./surface-de-state";
import type {
  SurfaceDE,
  SurfaceDistanceSample,
  SurfaceFoldKind,
} from "./surface-de-state";
import { SURFACE_LENS_SWIRL } from "./swirl-lens";
import type { Vec3 } from "./types";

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
  deHasFolds,
  condensationLastLevel,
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
  SURFACE_FOLD_BEAM_WIDTH,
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
  SurfaceDistanceSample,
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
export { evaluateSurfaceNativeCarriers } from "./surface-de-carriers";
export { setFoldFrontierTap } from "./surface-de-fold";
export type { FoldFrontierCandidate, FoldFrontierTap } from "./surface-de-fold";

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

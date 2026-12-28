import { surfaceShadeDeWidthForFan } from "./surface-de";
import { descend4 } from "./surface-de-descent-4d";
import { descendFold4 } from "./surface-de-fold-4d";
import { descendLens4 } from "./surface-de-lens-4d";
import {
  deHasFolds4,
  foldBranchCount4,
  isSegment,
} from "./surface-de-query-4d";
import { descend4Refined } from "./surface-de-refined-4d";
import { SURFACE_FOLD_BOXFOLD, SURFACE_FOLD_NONE } from "./surface-de-state";
import type {
  SurfaceDistanceSample,
  SurfaceFoldKind,
} from "./surface-de-state";
import type { SurfaceDE4 } from "./surface-de-state-4d";
import { SURFACE_LENS_SWIRL } from "./swirl-lens";
import type { Vec4 } from "./types";

export { analyzeSurfaceSystem4, buildSurfaceDE4 } from "./surface-de-build-4d";
export type {
  SurfaceEligibility4,
  SurfaceLevelBound4,
  SurfaceDE4Map,
  SurfaceSymmetry4,
  SurfaceDE4,
  SurfaceDE4BuildOptions,
  SurfaceScheduleDE4,
  SurfaceNativeCarriers4,
} from "./surface-de-state-4d";
export {
  singularValues4,
  transformSigmas4,
  transformStageSigmas4,
  transformSeparatedSigmas4,
  inverse4,
  systemFoldShaped4,
} from "./surface-de-transforms-4d";
export { surfaceNativeCarriers4 } from "./surface-de-carriers-4d";
export { deHasFolds4, foldBranchCount4 } from "./surface-de-query-4d";
export { setFoldFrontierTap4 } from "./surface-de-fold-4d";
export type {
  FoldFrontierCandidate4,
  FoldFrontierTap4,
} from "./surface-de-fold-4d";

/**
 * 4D surface distance estimation for an affine IFS — the feasibility
 * spike, `surface-de.ts`'s distance estimator (DE) carried one dimension up.
 * See that module's doc for the full validity argument and the KIFS-descent
 * picture it builds on; this doc covers only what changes (or does not)
 * crossing into 4D.
 *
 * VALIDITY TRANSFERS VERBATIM. The core inequality
 *
 *     dist(p, f(A)) >= sigma_min(M) * dist(f^-1(p), A)
 *
 * holds for an invertible linear map `M` in ANY dimension: the proof only
 * needs `sigma_min` to be the worst-case contraction `M` applies to any unit
 * direction, never the dimension of the space `M` acts on. So everything 3D
 * builds on top of it — the width-2 descent beam refining the
 * branches whose inverse images land nearest the origin, escaped-sibling
 * certificates folded in at every level, the terminal KIFS bound closing
 * off each descended chain — carries over unchanged.
 * {@link estimateDistance4} is a structural port of `estimateDistance`:
 * four coordinates instead of three, and nothing else different in shape.
 *
 * WHY THE SINGULAR VALUES NEED AN EIGEN-SOLVE HERE. 3D's `singularValues3`
 * is closed-form because the characteristic CUBIC of the symmetric `M^T M`
 * has a trigonometric solution (a Viete substitution collapses it to
 * `cos(acos(x)/3)`). The 4x4 case's characteristic polynomial is a quartic:
 * quartics do have a closed form (Ferrari's method), but it is a numerically
 * fragile tower of nested radicals with no analogue of the cubic's clean
 * trig substitution. {@link singularValues4} instead runs a deterministic
 * CYCLIC JACOBI eigen-solve on `M^T M` — repeatedly zero each off-diagonal
 * pair with a rotation, in the same fixed order every call, until the
 * off-diagonal energy is negligible. A FIXED sweep order (not "largest
 * pivot first", the classical variant) is what keeps it deterministic: a
 * given matrix always converges to bit-identical sigmas.
 *
 * WHAT THIS SPIKE DELIBERATELY LEAVES OUT.
 * - No kaleidoscope symmetry — at the time true of the whole 4D chaos-game
 *   pipeline by design. BOTH halves have SINCE landed: `chaos-game-4d.ts`
 *   grew its kaleidoscope (`postRotations`, copy-major slots `k*n + i`),
 *   and the 3D tracer's sector sweep was lifted up here —
 *   see the SYMMETRY section below. {@link SurfaceDE4.maps} STAYS the input
 *   maps 1:1 at any order, exactly like 3D's swept `SurfaceDEMap[]`.
 * - The final-transform lens is no longer on this list. It was originally
 *   deferred here as 3D's `SurfaceDE.final` "waiting to happen" until this
 *   spike's verdict landed; it has SINCE landed (post-verdict), a
 *   straight port one dimension up — {@link SurfaceDE4.final}, matching
 *   `analyzeSurfaceSystem4`/`buildSurfaceDE4` bookkeeping, and the lens
 *   prologue/epilogue {@link estimateDistance4} and
 *   {@link estimateDistance4Refined} apply in lockstep.
 * - Folds are no longer on this list either: the fold-branch
 *   sweep — 3D's pure-fold base maps and its fold FINAL lens —
 *   is ported one dimension up. The validity argument transfers verbatim
 *   (each fold branch is affine-or-conformal in ANY dimension;
 *   `V(Y) = ∪_c B_c(Y ∩ cell_c)` and unconditional branch enumeration keep
 *   the estimate a lower bound); the only structural charge is the branch
 *   fan — the boxfold folds FOUR axes, so 27 -> 81 and the mandelbox
 *   81 -> 243 ({@link foldBranchCount4}), while the spherefold stays 3
 *   (radial structure is dimension-free). `variations4.ts` folds `w`
 *   exactly like every spatial axis, so no new fold math exists — the maps
 *   are the same three families the 4D chaos game already iterates.
 *
 * SLAB × FOLD (the one place the slab query and the fold sweep interact).
 * The slab query's segment threading rests on "affine maps take segments
 * to segments". Boxfold branch inverses are per-axis reflections ±
 * translation (linear part diag(±1)) — affine, so a boxfold-only system
 * keeps exact slab queries with the segment machinery untouched. The
 * spherefold MID branch is an inversion: it takes a segment to a circular
 * ARC, and bounding the arc by its chord is unsound in BOTH directions —
 * so systems whose fold set includes spherefold or mandelbox REFUSE
 * `halfExtent` queries outright ({@link slabExact4}; the public estimators
 * throw, and the app clamps sliceHalfW to 0 for such sessions). Refusal
 * over degradation is deliberate: `h` defaults to 0, folds are the
 * feature, and a silently inflated "slab" would be exactly the kind of
 * wrong image this project never ships. The segment+ball-slack chain state
 * that would admit spherefold slabs (inversion maps balls to balls
 * exactly) is recorded on {@link slabExact4} — MEASURED and not built
 * (`scripts/slab-ball-slack.harness.ts`): its advantage lives exactly
 * where it is not needed. See that constant's doc.
 *
 * THE SLICE CAVEAT — why this spike exists in the first place. The app would
 * never march the full 4D attractor `A` for display; it marches a `w = w0`
 * SLICE. The visible slice `A ∩ {w = w0}` is a SUBSET of `A`, and distance to
 * a subset can only be greater-or-equal to distance to the superset, so for
 * a query `(p, w0)`:
 *
 *     dist4((p, w0), A) <= dist3(p, A ∩ {w = w0})
 *
 * A certified 4D DE (which never overshoots `dist4(·, A)`, by the validity
 * argument above) is therefore ALSO a certified lower bound on distance to
 * the slice — safe to march the slice with. What it does NOT promise is
 * TIGHTNESS: near off-slice structure (part of `A` close in 4D but not on
 * the `w = w0` slice), the bound can fall well short of the true slice
 * distance, stalling the march or reading as ghostly, oversized bulges in
 * the rendered surface. Measuring exactly how loose — is the gap small
 * enough for a real render, or does it need slice-aware tightening — is the
 * experiment this module exists to support; the verdict below
 * answers the GO/NO-GO half, and HOW LOOSE, MEASURED below that
 * answers the tightness half — measured at ~10%, and flat in `w0`.
 *
 * SPIKE VERDICT (measured 2026-07): GO for a slice-mode render.
 * {@link estimateDistance4}'s validity held on every conformal, >=3-map
 * preset measured (pentatope, sixteenCellFlake, tesseract): 0 violations
 * across 2100 queries (700 each — jittered/uniform/exact). But the slice
 * march itself was dominated by ghosts on those same three systems: measured
 * ghost-of-marcher-hits ran 53.5-84.6% on pentatope's two measured slices,
 * 13.7% on tesseract, 4.7% on sixteenCellFlake — and every measured ghost
 * point traced to ONE mechanism: 100% attributed to a shallow, barely-
 * escaped sibling certificate (median recording depth 0-1 of a 14-level
 * cap), never to the terminal bound or the depth-0 sphere floor. Shrinking
 * the march hit-epsilon 4x (0.01R -> 0.0025R) barely moved it (pentatope's
 * two slices: 53.5%/84.6% -> 50.0%/83.3%) — a bound-tightness problem, not a
 * march-discretization one. {@link estimateDistance4Refined} — one extra
 * Hutchinson level applied to exactly that certificate — measurably
 * ELIMINATES it: 0.0% ghost-of-hits on every slice measured across all
 * three systems, slice DE/d3 median tightness improves from 0.48-0.59 to
 * 0.68-0.73 (pentatope), slice-tightness stalling drops to exactly 0%, and
 * base validity is preserved (0 violations, unchanged). Measured exclusion:
 * doubleRotation-profile systems (2 maps, 6:1 selection weight, sigma
 * 0.93/0.22) overshoot `dist4(., A)` via a DIFFERENT mechanism — greedy
 * BRANCH-SELECTION risk inherited from 3D `estimateDistance` (confirmed
 * reproduced on the shipped, unmodified 3D module during this spike) —
 * which the certificate refinement never touches: its violations measurably
 * WORSEN under refinement (39 -> 49 over the same 700-query mix) and its
 * march stays majority-ghost even refined (91.5% -> 52.9% of hits). An
 * eligibility-side guard for that profile was the planned follow-up;
 * the paragraph below is what landed instead.
 *
 * THAT EXCLUSION'S RESOLUTION (measured 2026-07, after the verdict above):
 * the exclusion is repaired — not by an eligibility guard but by the
 * width-2 descent BEAM both estimators now run (see `estimateDistance` in
 * the 3D twin for the mechanics): the second chain refines the
 * second-nearest in-sphere branch instead of dropping it, which is exactly
 * the branch-selection risk doubleRotation exposed. Measured on the beam
 * harness (`scripts/surface-beam.harness.ts`): doubleRotation's
 * jittered/uniform violations drop to 0 for BOTH estimators (max excess
 * 19.4%R base / 20.8%R refined -> fp-noise ~3e-8), and the refined
 * estimator's void-false-hit proxy reads 0/514 — the march-ghost mechanism
 * and the overshoot mechanism are both closed, at ~1.5x
 * inverse-application cost on this system. Residual, disclosed with it: 3+
 * simultaneous in-sphere branches still drop (m >= 3 slow-map systems,
 * sigma_max >= 0.96, and kaleidoscope-tied copies in 3D) at ~2-5%R.
 *
 * HOW LOOSE, MEASURED — the SLICE CAVEAT's own closing question,
 * answered. "Is the gap small enough for a real render, or does it need
 * slice-aware tightening" was left open by the spike and is settled here
 * against a chaos-game GROUND TRUTH rather than against another bound. The
 * quantity is the slice PENALTY
 *
 *     dist4((p, w0), A) / dist3(p, A ∩ slab)
 *
 * — the caveat with the estimator's own conservativeness divided out — and on
 * BOTH of the app's affine 4D scenes it sits at 0.82-0.94 at the median and
 * DOES NOT degrade as `w0` moves off centre (`plain4` 0.91 at `w0 = 0`, 0.94
 * at `0.3R`; `kaleido4` 0.94 and 0.88; p10 0.58-0.83 throughout, and
 * shrinking the ground-truth slab 4x moves the medians by at most 0.03). The
 * 4D structure nearest a point in a slice is, at the median, structure that
 * slice itself cuts. The estimator's OWN conservativeness is three times
 * larger and just as flat: `DE / dist4` reads 0.66-0.72 on both scenes.
 *
 * SO SLICE-AWARE CERTIFICATES ARE A WON'T-DO, not an unbuilt idea. They
 * were written and measured: each chain carries the pulled-back slice
 * normal beside its point (a plane's normal moves by `M^T` where its
 * points move by `inv(M)`), a branch whose bounding ball cannot reach the
 * marched slab is DROPPED — it holds no part of the drawn set — and the
 * rest price against the disc the slab cuts rather than the whole ball,
 * `sqrt(r^2 - dHi^2) - sqrt(R^2 - dLo^2)`, whose depth-0 instance IS the
 * tracer's own `sliceVisR`. Sound (pinned against slab members of a
 * chaos-game cloud, final-transform lens and twisted kaleidoscope
 * included) and not worth it: ~10% fewer march steps for 1.4-2.2x the work
 * per evaluation, on top of a caveat worth ~10%. The measurement lives in
 * `scripts/slice-cost.harness.ts`, and the app-level half — the 20-40x
 * cost cliff that motivated the whole thing, and which does not reproduce
 * on either engine — in `scripts/slice-cliff.probe.mjs`.
 *
 * SLAB QUERIES. The SLICE CAVEAT above marches a zero-thickness
 * hyperplane: the query is the single 4D point `(p, w0)`, so the rendered
 * object is the cross-section `A ∩ {w = w0}`. Both estimators now take an
 * optional half-extent `e` that turns the query into the SEGMENT
 * `S = {(p, w0) + s·e : s ∈ [-1, 1]}`, and with `e` the slab's w-direction
 * scaled by a half-thickness `h`, `S` is exactly the part of the slab
 * `{|w - w0| <= h}` sitting over `p`. The contract generalizes term for term:
 *
 *     dist4(S, A) <= dist3(p, proj(A ∩ slab))
 *
 * with the zero sets EQUAL — `S` meets `A` exactly where `p` lies in the
 * slab's shadow — so a certified lower bound on `dist4(S, A)` is a certified
 * lower bound for marching that shadow, the same "conservative bound, exact
 * zero set" the `h = 0` instance already had, just looser. Nothing new can go
 * unsound.
 *
 * Every piece of the descent carries over because AFFINE MAPS TAKE SEGMENTS
 * TO SEGMENTS. The core inequality holds for a SET query verbatim —
 * `dist(S, f(A)) >= sigma_min(M) · dist(f^-1(S), A)`, since every `s ∈ S` has
 * `|s - f(a)| = |M(f^-1(s) - a)| >= sigma_min · dist(f^-1(S), A)` — and
 * `f^-1(S)` is the segment centred at `f^-1(q)` with half-extent `M^-1 e`.
 * So the descent carries one extra 4-vector alongside each chain's and
 * candidate's point, transformed by the inverse map's LINEAR part alone, and
 * every `|q| - R` ball certificate becomes {@link segmentRadius}` - R`. The
 * beam, the validity slots, the spike's refined certificates, the
 * terminal KIFS bound, the depth-0 sphere floor, the final-transform lens and
 * both early exits are structurally untouched.
 *
 * HOW MUCH THE BOUND CAN LOSE. `e` GROWS down the descent (inverse maps
 * expand), but only as fast as the chain's contraction shrinks:
 * `|e_chain| <= h / chainScale`, so `chainScale · |e_chain| <= h` at every
 * level. A slab certificate therefore sits within `h` of the point
 * certificate it replaces — the trivial `dist(S, A) >= dist(q, A) - h` bound,
 * recovered level by level. (That trivial bound is also why `min` over N
 * discrete `w` samples is NOT what this does: subtracting `h` outright is
 * valid and needs no new math, but it fattens the zero set ISOTROPICALLY —
 * dilating the rendered object in x/y/z too — where the segment fattens it in
 * `w` alone, which is the whole point.)
 *
 * SYMMETRY: THE SECTOR SWEEP, ONE DIMENSION UP. A 4D kaleidoscope
 * of order `n` replicates every base map into `n` copies
 * `g_k . f_i`, `g_k` the rotation for copy `k` applied AFTER the base map —
 * `chaos-game-4d.ts`'s `postRotations`, built by `affine4.ts`'s
 * `symmetryRotation4(plane, 2πk/n, twist)`: a rotation in a PLANE, plus an
 * optional `twist` turning the COMPLEMENT plane in lockstep (a double
 * rotation, which has no 3D counterpart). The DE never materialises those
 * copies: exactly like 3D's own repacking, {@link SurfaceDE4.maps} holds
 * the base inverses only and the descent walks the `n` sectors by turning
 * each chain point ONE step backward per sector — `inv(M_i) . g_k^T . q`
 * re-associated as `inv(M_i) . (g_k^T . q)` — enumerated sector-major
 * (sector `k` outer, base map `i` inner), the expansion's own `k*n + i` slot
 * order, so the insert-shift ladders break ties identically and the beam,
 * the validity slots, the refined certificates and the cutoff exits
 * see an unchanged candidate stream. The validity argument (and the whole
 * WHY-NOT-THE-KIFS-FOLD case against folding the query into one wedge — a
 * fold minimises over a SUBSET of group elements and can only come out too
 * HIGH) is `surface-de.ts`'s symmetry section verbatim; every word of it is
 * dimension-independent. Order 1 skips the rotation entirely, so every
 * non-kaleidoscope system stays bit-for-bit on its old numbers.
 *
 * Two places the lift is NOT a blind mirror of the 3D code:
 *
 * - ONE MATRIX, NOT A (cos, sin) PAIR. 3D's backward step rides a single
 *   (cos, sin) pair because transposing a single-plane rotation flips the
 *   sign of sin alone. A double rotation carries TWO angles, so
 *   {@link SurfaceSymmetry4.stepBack} is the whole 4x4 backward step: the
 *   TRANSPOSE of the same `symmetryRotation4` call the chaos game rotates
 *   copy 1 by (the generator is orthogonal, so its transpose is its exact
 *   inverse, bit-derived from the same entries) — which also means the
 *   PLANE_SIGN convention buried in that call is inherited rather than
 *   re-derived. Under a slab query the carried half-extent takes the same
 *   multiply per sector: an isometry maps segments to segments, so the swept
 *   segment is `{g_k^T q + s · g_k^T e}`.
 *
 * - THE FIXED SUBSPACE. 3D projects its probe-fit ball centre onto the
 *   rotation AXIS — the group-fixed subspace — so one centred ball serves
 *   every sector. In 4D the cyclic group's fixed subspace is the fixed
 *   subspace of the GENERATOR: at `twist = 0` the COMPLEMENT plane of the
 *   rotation plane (projection = zero the two in-plane coordinates), and at
 *   `twist != 0` the ORIGIN alone — both angles are nonzero multiples of
 *   `2π/order` strictly inside `(0, 2π)`, so neither block of the generator
 *   fixes a direction. This module's bounding ball is ORIGIN-anchored by
 *   construction (3D's probe-fit centred ball was never ported up), and the
 *   origin is fixed by EVERY generator, twist included, so the ball is
 *   sector-invariant for free and there is nothing to project — see the
 *   comment in {@link buildSurfaceDE4} for what a future centred-ball port
 *   must do instead of copying 3D's in-plane zeroing. The same
 *   norm-invariance (`|g^T q| = |q|` for any orthogonal `g` fixing the
 *   origin) is why every origin-anchored gate — the depth-0 sphere bound,
 *   the escape test, the tracer's visible-ball gate (its slab form
 *   `max(0, |w0| - h)` included) — needs no per-sector adjustment, the very
 *   fact 3D's fold frontier leans on for its `chainNormSq` hoist
 *   (no fold frontier exists here for the hoist itself to land in).
 */

/** The shading taps' frontier width for a 4D system: 3D's
 * `surfaceShadeDeWidth` over the 4D fans, under the same limit. */
export function surfaceShadeDeWidth4(
  de: Pick<SurfaceDE4, "maps" | "schedule" | "foldFinal" | "symmetry">,
): number {
  const fan = (maps: readonly { foldKind: SurfaceFoldKind }[]): number =>
    maps.reduce((sum, m) => sum + foldBranchCount4(m.foldKind), 0);
  const lens =
    de.foldFinal && de.foldFinal.foldKind !== SURFACE_LENS_SWIRL
      ? foldBranchCount4(de.foldFinal.foldKind)
      : 1;
  return surfaceShadeDeWidthForFan(
    lens *
      Math.max(fan(de.maps) * de.symmetry.order, fan(de.schedule?.maps ?? [])),
  );
}

/** True when every fold branch in the system (base maps AND a fold final
 * lens) is AFFINE — i.e. the fold set is at most {boxfold} — and there is
 * no condensation shape, so the
 * slab query's segment threading stays exact (affine maps take
 * segments to segments; a boxfold branch inverse is a per-axis reflection
 * ± translation). The spherefold MID branch is an inversion, which takes a
 * segment to a circular ARC: min-radius-over-chord and min-radius-over-arc
 * differ in BOTH directions, so a segment certificate there is unsound —
 * not merely loose — and a system whose fold set includes spherefold or
 * mandelbox routes to the bounded midpoint cover instead
 * ({@link slabSupported4} / {@link SLAB_COVER_PIECES}).
 * Condensation also refuses a nonzero segment: the 4D C0 term is defined for
 * the point query as a transformed 3D solid at local w=0; minimizing that
 * shaped term over a carried segment needs a separate exact set-distance
 * evaluator. Refusal keeps the point and cloud geometries aligned.
 *
 * THE REFUSAL IS NOW MEASURED RATHER THAN MERELY REASONED
 * (`scripts/slab-ball-slack.harness.ts`), and BOTH candidate lifts lost.
 *
 * The cheap one — `max(0, DE(p) − h)` over the point estimator, sound by
 * the triangle inequality alone — DOES NOT RENDER A SLAB. It is a
 * DILATION: on `sixteenCellFlake` it degrades from the exact slab's crisp
 * fractal to a featureless ball by the slider's own ceiling (44.4% of rays
 * at 0.0 steps/px — every ray hits on entry). On two of the four controls
 * it lands FURTHER from the exact slab than doing nothing at all, and in
 * marched depth the point query beats it on all four (mean |dt| 16.9-68.8%
 * of the marching ball against 0.8-15.2%): it floats the whole surface
 * toward the camera rather than adding a rind. As a bound it overcharges
 * by one to two orders of magnitude, and the mechanism is
 * DIRECTION-BLINDNESS — the segment reaches only in `w`, a ball has to
 * assume every direction, so a true slab costs the bound 0.3-15% where
 * the ball costs 29-100%. Soundness settles nothing: 0 violations in 9600
 * checks, for BOTH forms.
 *
 * The finer one — the spherefold's outer (identity) and inner (×4)
 * branches ARE linear, so a segment+ball-slack chain state (enclose the
 * segment in a ball at each mid-branch crossing, inversion maps balls to
 * balls exactly — `inversion.ts`'s `inversionBallScale`, which shipped
 * with this verdict — degrade the slack by sigma_max per subsequent map)
 * would admit spherefold slabs at the cost of one extra scalar per chain
 * tuple — CANNOT BE JUSTIFIED FROM OUTSIDE THE DESCENT. The two arms
 * above BRACKET it: the exact segment IS that design with no mid crossing
 * ever, the ball form IS it with the crossing at depth 0. Its ceiling is
 * excellent and is reached only where no crossing happens — i.e. on the
 * systems that already have the exact slab. Every system the lift is FOR
 * crosses the mid branch, and each crossing drops it toward the ball
 * form.
 *
 * THE ENCLOSURE LIFT WAS WRITTEN AND MEASURED, and it does not ship: a
 * chord-plus-slack state carried through the crossing keeps direction on
 * paper, but the slack compounds across a recursive fold's many crossings
 * and the certificate collapses to zero over a large share of the bounding
 * ball — hit masks land at 97-100% of the BALL arm's and adaptive IoU
 * reads 0.33 (recursive spherefold) to 0.69 (mandelbox final). Numbers in
 * `docs/surface-slice-thickness.md`.
 *
 * WHAT SHIPS FOR THOSE SYSTEMS is a BOUNDED MIDPOINT COVER: the segment is
 * split into {@link SLAB_COVER_PIECES} equal pieces, the POINT estimator
 * runs at each piece's midpoint, and the answer is
 * `min_i max(0, DE(mid_i) − pieceHalfLength)`. Every piece's certificate is
 * the triangle-inequality bound the adaptive reference uses, so a complete
 * cover is a valid lower bound for ANY piece count without assuming a
 * Lipschitz field; the count is an accuracy/cost knob, never a soundness
 * one. Zero thickness bypasses the cover entirely, and boxfold/affine
 * systems keep the exact segment path (this predicate).
 *
 * The refusals that remain have no cover either: condensation (the C0 term
 * is a shaped solid whose set distance needs its own evaluator) and a swirl
 * final lens (its inverse bends the segment with no point cover in this
 * coordinate frame). */
export function slabExact4(de: SurfaceDE4): boolean {
  return (
    de.condensation === undefined &&
    de.maps.every(
      (m) =>
        m.foldKind === SURFACE_FOLD_NONE || m.foldKind === SURFACE_FOLD_BOXFOLD,
    ) &&
    (de.foldFinal === null || de.foldFinal.foldKind === SURFACE_FOLD_BOXFOLD)
  );
}

/** True when a slab query may be ASKED of `de` — the public entries' gate,
 * one step wider than {@link slabExact4}. Spherefold and mandelbox branches
 * (in base maps or in the final lens) are answered by the bounded midpoint
 * cover ({@link SLAB_COVER_PIECES}); boxfold/affine systems stay on their
 * exact segment arithmetic. Only condensation and a swirl final lens
 * refuse, and a forward escape-time chain refuses separately at its own
 * entry (a forward orbit has no branch enumeration to thread a segment
 * through). */
export function slabSupported4(de: SurfaceDE4): boolean {
  return (
    de.condensation === undefined &&
    (de.foldFinal === null || de.foldFinal.foldKind !== SURFACE_LENS_SWIRL)
  );
}

/** Pieces in a nonlinear slab query's bounded midpoint cover. Sixteen is a
 * measured working point, not a correctness constant: the cover is a
 * complete partition, so any count returns a valid lower bound, and this
 * one reads adaptive-reference IoU 0.84-0.90 on the harness fixtures at
 * 16 point evaluations per query (`docs/surface-slice-thickness.md`).
 * The GPU mirrors share this number so both engines answer one document
 * with one object. */
export const SLAB_COVER_PIECES = 16;

/** The bounded midpoint cover's certificate for one nonlinear slab query:
 * `min_i max(0, DE(mid_i) − halfPiece)`, each piece covered at its
 * midpoint. Sound by the triangle inequality over the point estimator's
 * own distance-bound contract — the SAME argument
 * `scripts/slab-adaptive.harness.ts`'s adaptive reference uses, with the
 * subdivision fixed instead of tolerance-driven, so the work is bounded
 * and suspension-free. */
function estimateDistance4SlabCover(
  de: SurfaceDE4,
  p: Vec4,
  halfExtent: Vec4,
  refine: boolean,
  cutoff: number,
): number {
  const halfPiece =
    Math.hypot(halfExtent[0], halfExtent[1], halfExtent[2], halfExtent[3]) /
    SLAB_COVER_PIECES;
  // Each piece's own early-out: clearing `cutoff + halfPiece` implies the
  // piece's certificate clears `cutoff`, and a dip implies the full cover
  // dips too — so the public cutoff contract survives the cover exactly.
  const innerCutoff = cutoff > 0 ? cutoff + halfPiece : 0;
  const query: Vec4 = [0, 0, 0, 0];
  let bound = Infinity;
  for (let i = 0; i < SLAB_COVER_PIECES; i++) {
    const s = -1 + (2 * i + 1) / SLAB_COVER_PIECES;
    query[0] = p[0] + s * halfExtent[0];
    query[1] = p[1] + s * halfExtent[1];
    query[2] = p[2] + s * halfExtent[2];
    query[3] = p[3] + s * halfExtent[3];
    const d = refine
      ? estimateDistance4Refined(de, query, innerCutoff)
      : estimateDistance4(de, query);
    if (d - halfPiece < bound) bound = d - halfPiece;
  }
  return bound > 0 ? bound : 0;
}

/**
 * `1 / (maxD - minD)` with `buildColors4`'s degenerate-range `|| 1` guard —
 * the ONE inverse-range definition the GLSL and WGSL packers share, so the
 * two tracers cannot drift on how {@link SurfaceDE4.radiusBand} maps onto
 * the ramp: `u = clamp((|q - center| - minD) * invRange, 0, 1)`.
 */
export function radiusBandInvRange(band: SurfaceDE4["radiusBand"]): number {
  const range = band.maxD - band.minD;
  return range > 0 ? 1 / range : 1;
}

/**
 * Reference DE the module's validity argument certifies: beam inverse-map
 * descent with sibling-certificate tracking, a structural port of 3D's
 * `estimateDistance` (see the module doc for why the validity argument
 * transfers) with every coordinate step unrolled to four terms instead of
 * three, and the same final-transform lens prologue/epilogue as the 3D twin
 * (applied once to the query, un-scaled by its `sigmaMin` on the way out —
 * see the module doc's landing note and `SurfaceDE4.final`). See the 3D
 * twin's doc for the beam mechanics: the selection key
 * `chainScale · (r - R)`, the frozen certificates every non-descended
 * escaped candidate folds, the terminal bound a chain folds at escape or
 * the depth cap, and the width-1 equivalence to the classic greedy descent.
 * Width 2 is what repairs the branch-selection overshoot
 * (doubleRotation's profile) that certificate refinement provably cannot
 * touch; widths 3/4 add the validity slots — rank-3/4 chains that
 * live only while in-sphere, closing the 3-and-4-simultaneous drops.
 *
 * `halfExtent` turns the query into the SEGMENT `p ± halfExtent` — the slab
 * query — see the module doc's SLAB QUERIES section. The default
 * `null` is the point query, value for value.
 *
 * Kaleidoscope sectors are SWEPT around the base maps (the module
 * doc's SYMMETRY section): each chain point (and its half-extent) turns one
 * backward step per sector and every base map is applied to it there,
 * sector-major, so the candidate stream is exactly the expansion's. Order 1
 * leaves every `k > 0` branch dead — a system without symmetry runs the
 * pre-sweep arithmetic unchanged.
 *
 * Routing (mirroring 3D's `estimateDistance`): a fold or supported swirl FINAL
 * wraps the cores in `descendLens4`, fold base maps descend
 * `descendFold4`'s frontier, and the plain affine ladder below serves the
 * rest. Slab queries (`halfExtent`) route three ways: exact segment
 * arithmetic for the boxfold/affine systems ({@link slabExact4}), the
 * bounded midpoint cover for the nonlinear folds and lenses
 * ({@link SLAB_COVER_PIECES}), and a thrown refusal only where neither
 * exists — condensation or a swirl final lens ({@link slabSupported4};
 * swirl qualification: `docs/swirl-surface-lens.md`).
 */
export function estimateDistance4(
  de: SurfaceDE4,
  p: Vec4,
  halfExtent: Vec4 | null = null,
): number {
  if (halfExtent && isSegment(halfExtent)) {
    if (!slabSupported4(de)) {
      throw new Error(
        "surface-de-4d: slab queries are unsound for this system's nonlinear " +
          "final lens (swirl) or condensation shape — clamp sliceHalfW to 0 " +
          "for this system (slabSupported4)",
      );
    }
    if (!slabExact4(de)) {
      return estimateDistance4SlabCover(de, p, halfExtent, false, 0);
    }
  }
  if (de.foldFinal) return descendLens4(de, p, false, 0, halfExtent);
  if (deHasFolds4(de)) return descendFold4(de, p, false, 0, halfExtent);
  return descend4(de, p, halfExtent);
}

/** Paired primary-query twin of 3D's `estimateDistanceSample`. The plain
 * 4D entry has no cutoff, matching {@link estimateDistance4}. Nonzero slab
 * queries retain the public scalar refusal before a swirl is evaluated. */
export function estimateDistance4Sample(
  de: SurfaceDE4,
  p: Vec4,
  halfExtent: Vec4 | null = null,
): SurfaceDistanceSample {
  if (de.foldFinal?.foldKind === SURFACE_LENS_SWIRL) {
    if (halfExtent && isSegment(halfExtent)) {
      // Reuse the public refusal and its exact diagnostic.
      estimateDistance4(de, p, halfExtent);
    }
    const sample = { d: 0, stride: 0 };
    sample.d = descendLens4(de, p, false, 0, halfExtent, sample);
    return sample;
  }
  const d = estimateDistance4(de, p, halfExtent);
  return { d, stride: d };
}

/**
 * Certificate-refinement variant of {@link estimateDistance4}: identical
 * greedy descent, terminal KIFS bound, depth-0 sphere floor, and
 * final-transform lens prologue/epilogue — the only change is what
 * certificate an ESCAPED sibling (`r_j > R`) earns. The base
 * version stops at one Hutchinson level (`sigmaMin_j * (r_j - R)`, the base
 * case `dist(q, A) >= |q| - R` applied directly to the sibling's own inverse
 * image `q'_j`); this variant applies one MORE level before settling:
 *
 *     inner_j = min over ALL (sector, map k) pairs of
 *               [ sigmaMin_k * (|invMap_k(g_sector^T q'_j)| - R) ]
 *     cert_j  = sigmaMin_j * max( r_j - R, inner_j )
 *
 * (the sector sweep — at order 1 exactly the historical
 * min-over-maps)
 *
 * Widths 3/4 add the validity slots exactly as the base estimator
 * does (rank-3/4 chains that live only while in-sphere, closing the
 * 3-and-4-simultaneous drops); their escaped rank-3/4 candidates fold
 * through this same guarded refined path, indistinguishable from the
 * width-2 runner-up's fold site.
 *
 * VALIDITY. Each `inner_j` term lower-bounds `dist(q'_j, f_k(A))` regardless
 * of sign — an inner image landing inside the bounding sphere gives a `<= 0`
 * term, trivially a valid (if useless) lower bound — so the `min` over every
 * `k` lower-bounds `dist(q'_j, A)` itself (the same "min of per-branch lower
 * bounds lower-bounds the overall min" argument the module doc's VALIDITY
 * section already leans on). `max`ing that in against the untouched base
 * case can only RAISE the certificate, never lower it:
 * `estimateDistance4Refined(de, p) >= estimateDistance4(de, p)` at every
 * `p` — pinned by `surface-de-4d.test.ts`'s "never falls below the base
 * estimate" test.
 *
 * WHY THIS EXISTS. The spike measured WHICH term of
 * {@link estimateDistance4}'s `min(best, terminal)` (floored by the depth-0
 * sphere bound) produces
 * every false-hit ("ghost") a `w = w0` slice march would register: on every
 * system measured, 100% of measured ghost points traced to the
 * sibling-certificate term (`best`), NEVER the terminal bound or the sphere
 * floor — and the winning certificate was fixed almost immediately (median
 * recording depth 0-1 of a 14-level cap on pentatope). That is exactly a
 * barely-escaped sibling (`r_j` just past `R`) whose certificate never gets
 * refined again, because the base case is the ENTIRE Hutchinson
 * decomposition it receives — one more level closes most of that gap. See
 * the module doc's SPIKE VERDICT section for the measured numbers this
 * conclusion rests on.
 *
 * COST. Refinement is paid lazily, at FOLD time: only candidates actually
 * frozen into the running min (evicted from or rejected by the beam, or
 * the width-1 runner-up) run the extra inner level — beam-selected
 * candidates are refined by their own deeper descent instead, and a
 * chain's terminal fold (escape or depth cap) stays the plain KIFS bound,
 * exactly like the base estimator's. That folds the same set of values the
 * spike's exhaustive variant minimized (every escaped non-descended
 * sibling), at strictly less work than the measured 5.65x exhaustive
 * ceiling — the shape the SPIKE VERDICT's cost note said a GPU port
 * should take. On top of that, every refined fold site carries the
 * fold-time laziness guard (backported alongside the 3D
 * `estimateDistanceRefined`): refinement can only RAISE a certificate, so
 * a fold whose PLAIN certificate already fails to beat the running min
 * folds nothing either way (`min(best, refined) === best` whenever
 * `plain >= best`) and the inner sweep is skipped. Bit-exact — every
 * number in the SPIKE VERDICT above is unchanged — while the extra
 * sweeps collapse to the folds that actually advance the min.
 *
 * EARLY-OUT CUTOFF, the 3D twin's `estimateDistanceRefined`
 * contract verbatim. A sphere-tracing march needs a hit DECISION, not a
 * distance: `cutoff` is its acceptance epsilon at the query point, and the
 * descent may stop the moment the value it would return is already below
 * it. `cutoff <= 0` (the default) is the full descent, bit-for-bit — what
 * normal probes, occlusion taps, shadow rays and every test pass. For
 * `cutoff > 0`: a returned value `>= cutoff` EQUALS the `cutoff = 0` result
 * bit-for-bit (early exits only ever return below the cutoff, so march
 * steps above the hit threshold never drift), and a returned value
 * `< cutoff` guarantees the `cutoff = 0` result is `< cutoff` too.
 *
 * Both rest on the descent being MONOTONE — the returned value is
 * `max(best, sphereBound) * finalScale`, and `best` only ever falls while
 * the other two are fixed by the prologue — and on the exits reading only
 * FINALIZED terms: `best` is only ever ASSIGNED a settled bound (the
 * REFINED certificate at every refined fold site, never the plain key that
 * gates it), so the running min is at all times a min over terms the full
 * computation also contains. Exiting on a raw pre-refinement certificate
 * instead would re-open the exact ghost class refinement exists to kill —
 * a barely-escaped sibling dips under the cutoff, the full descent lifts it
 * back above, and the march paints a membrane across a void.
 *
 * SPHERE FLOOR, the 3D twin's contract one dimension up (see
 * estimateDistanceRefined's paragraph for where the exit pays — live on
 * anisotropic maps, provably dead on isotropic invariant-ball ones, since
 * `|p - t| - sigma R >= |p| - R` inducts down every chain). Once `best`
 * falls to or below the depth-0 sphere bound, the eventual return is
 * already pinned: `descentValue` clamps through `max(best, sphereBound)`,
 * and `best` is a monotone min, so no later fold can lift the clamp back
 * off `sphereBound`. The descent therefore exits the instant
 * `best <= sphereBound`, unconditionally — no cutoff involved — and the
 * value it returns equals the full descent's, bit-for-bit, always, unlike
 * the cutoff exit above which is exact only at or above a cutoff. Plain
 * `estimateDistance4` does NOT carry this exit: unlike 3D, where both
 * estimators share `descend` and the plain one picks the exit up
 * structurally, the two 4D estimators predate the cutoff machinery and
 * stay self-contained (see the module doc) — this exit is deliberately
 * scoped to the refined estimator only.
 *
 * Routing: same three-way split as `estimateDistance4` — lens
 * sweep, fold frontier, affine ladder — with `refine: true` and the cutoff
 * threaded through. Slab routing identical
 * ({@link slabExact4} / {@link SLAB_COVER_PIECES} / {@link slabSupported4}).
 */
export function estimateDistance4Refined(
  de: SurfaceDE4,
  p: Vec4,
  cutoff = 0,
  halfExtent: Vec4 | null = null,
): number {
  if (halfExtent && isSegment(halfExtent)) {
    if (!slabSupported4(de)) {
      throw new Error(
        "surface-de-4d: slab queries are unsound for this system's nonlinear " +
          "final lens (swirl) or condensation shape — clamp sliceHalfW to 0 " +
          "for this system (slabSupported4)",
      );
    }
    if (!slabExact4(de)) {
      return estimateDistance4SlabCover(de, p, halfExtent, true, cutoff);
    }
  }
  if (de.foldFinal) return descendLens4(de, p, true, cutoff, halfExtent);
  if (deHasFolds4(de)) return descendFold4(de, p, true, cutoff, halfExtent);
  return descend4Refined(de, p, cutoff, halfExtent);
}

/** Refined primary-query pair, preserving {@link estimateDistance4Refined}
 * acceptance, the complete epsilon/G cutoff and every slab refusal. */
export function estimateDistance4RefinedSample(
  de: SurfaceDE4,
  p: Vec4,
  cutoff = 0,
  halfExtent: Vec4 | null = null,
): SurfaceDistanceSample {
  if (de.foldFinal?.foldKind === SURFACE_LENS_SWIRL) {
    if (halfExtent && isSegment(halfExtent)) {
      estimateDistance4Refined(de, p, cutoff, halfExtent);
    }
    const sample = { d: 0, stride: 0 };
    sample.d = descendLens4(de, p, true, cutoff, halfExtent, sample);
    return sample;
  }
  const d = estimateDistance4Refined(de, p, cutoff, halfExtent);
  return { d, stride: d };
}

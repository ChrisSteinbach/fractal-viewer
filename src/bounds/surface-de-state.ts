import type {
  CondensationDE3,
  CondensationDepthBand,
} from "../shape/condensation-de";
import type { MapSigmas } from "./surface-de-transforms";
import type { SurfaceNativeCalibration } from "../look/surface-pattern";
import type { SURFACE_LENS_SWIRL } from "../shape/swirl-lens";
import type {
  Ball,
  HybridSchedule,
  SymmetryParams,
  SymmetryPlane,
  Variation,
} from "../shape/types";
import type { Vec3 } from "../shape/vec";
import {
  CLASSIC_FOLD_RADII,
  resolveFoldRadii,
  sphereFoldLipschitz,
} from "../shape/variation-folds";

/**
 * The 3D Surface estimator's prepared state: the descriptor a build
 * returns (`SurfaceDE` and what it is made of), the fold radii the branch
 * algebra reads, and the constants of eligibility, bounds and depth that
 * the 4D twin imports. The estimator itself is described in
 * `surface-de.ts`.
 *
 * "The module doc" in a comment here is the header of `surface-de.ts`.
 */

/** Per-map anisotropy ratio `sigma_max / sigma_min` at or below which the
 * system counts as conformal-enough to march at full speed. Shared with the
 * 4D twin (`surface-de-4d.ts`) — like `chaos-game-4d.ts` importing
 * `chaos-game.ts`'s constants, this keeps the two eligibility ladders from
 * ever drifting apart. */
export const CONFORMAL_RATIO = 1.05;

/** A map whose largest singular value reaches this stops counting as a
 * contraction (Hutchinson's condition for the IFS attractor to exist — and
 * for greedy inverse descent to terminate). */
export const CONTRACTION_LIMIT = 0.999;

/** Smallest singular value below which a map is treated as non-invertible
 * (a flat/degenerate map has no inverse to descend through). */
export const NEAR_SINGULAR_SIGMA = 1e-4;

/**
 * Eligibility floor on a pure-fold variation's |weight|. The
 * descent works in u-space `u = p/w` (`foldInvW = 1/w`, an f32 uniform in
 * the GLSL/WGSL mirrors), and `w -> 0+` slides THROUGH the composite
 * Lipschitz gate — `|w|·L_V·sigma_max` only improves as the weight
 * shrinks — while the mirrors degrade: the ±2 fold-cell lattice loses f32
 * resolution against `|u| ~ |p|/w` long before `1/w` literally overflows
 * to Inf (where the map's branch terms would silently leave the min and
 * the estimator would march through its own surface). At 1e-4 the lattice
 * stays resolved with orders of margin. The UI's 0–2 weight slider cannot
 * land in `(0, 1e-4)` — only a hand-edited hash/import payload can, which
 * is exactly what an eligibility reason (rather than a clamp) is for.
 */
export const NEAR_ZERO_FOLD_WEIGHT = 1e-4;

/** Points drawn by the seeded bounding-radius probe. */
export const PROBE_POINTS = 8192;

/** Fixed seed for the bounding-radius probe: the DE for a given system must
 * be deterministic (tests, GLSL uniforms, and repeated builds all agree). */
export const PROBE_SEED = 0x5eedf00d;

/** Pad factor applied to the probe's sampled `maxR` — the probe sees a
 * finite sample of the attractor, whose true supremum sits slightly beyond. */
export const RADIUS_PAD = 1.05;

/** Descent stops once the tracked point escapes this multiple of `R`:
 * beyond it, deeper certificates cannot improve the min. */
export const ESCAPE_FACTOR = 2;

/** Depth floor for the footprint-capped descent — the same 4-level floor
 * `render-tier.ts`'s `previewMaxDepth` keeps, for the same reason (the
 * solid-ball artifact at the slowest map's fixed point is what an
 * unfloored cap regrows). */
export const FOOTPRINT_DEPTH_FLOOR = 4;

/** Accumulated-contraction floor that sizes {@link SurfaceDE.maxDepth}:
 * descend until the slowest map chain has shrunk features below ~1e-4. */
export const DEPTH_RESOLUTION = 1e-4;

/** Hard ceiling on {@link SurfaceDE.maxDepth}. Sized so every shipped
 * preset reaches {@link DEPTH_RESOLUTION} in full: the slowest preset map
 * (doubleRotation's sigma 0.93) needs ceil(ln 1e-4 / ln 0.93) = 127
 * levels. The previous ceiling of 48 clamped that to 0.93^48 ~ 0.031 —
 * rendered as a smooth SOLID BALL of radius ~0.047R at the slow map's
 * fixed point, the unresolved image of the bounding sphere under the
 * all-slow-map chain (doubleRotation's surface render grew a fat
 * featureless ball at the spiral core; measured est = |p| - 0.0466 along
 * a ray into the origin at cap 48, properly resolved at 127). Maps with
 * sigma above 10^(-4/128) ~ 0.931 still clamp — their residual blobs
 * shrink 26x against the old ceiling (0.96: 0.141R -> 0.0054R) and stay
 * disclosed. Cost: the descent loop only runs deep while chains survive
 * (near the attractor, slow maps only — sigma below 0.825 never reaches
 * the old ceiling, let alone this one), the GLSL loop bound is already
 * the uMaxDepth uniform, and the render tier's march budgets + adaptive
 * strips bound every GPU submission regardless. Shared with the 4D twin
 * like the eligibility constants above. */
export const MAX_DESCENT_DEPTH = 128;

/** Forward Lipschitz bound of the spherefold's worst branch AT THE CLASSIC
 * RADII: the ×4 inflation inside the minimum-radius ball (the mid
 * inversion's local scale also peaks at 4, at `|x| = 0.5`). The boxfold's
 * branches are isometries (L = 1). The fold's radii are authorable, and
 * the bound a map actually gates on is `variation-folds.ts`'s
 * {@link sphereFoldLipschitz} — the magnification `fR²/mR²`, of which this
 * is the value at the classic lengths. Kept as the classic constant
 * because that is what the fold-family DOCS and tests quote; nothing
 * derives a live bound from it. */
export const SPHEREFOLD_LIPSCHITZ = sphereFoldLipschitz(CLASSIC_FOLD_RADII);

/** u-space query radius below which the spherefold MID branch folds the
 * shell bound instead of descending: inverting a point this close to the
 * origin would overflow the GLSL mirror's f32 arithmetic (`|u|⁻¹` up to 1e3
 * here — comfortably finite — but unbounded without the floor).
 *
 * RELATIVE TO `fR`, not absolute: the mid branch inverts in the sphere of
 * radius `fR`, so the image radius is `fR²/|u|` and holding it to `1e3·fR`
 * — equivalently holding the DIMENSIONLESS `fR²/|u|²` to 1e6 — means the
 * threshold is `SPHEREFOLD_MID_MIN_R · fR`. A threshold scaling with `fR²`
 * (as the original sketch for authored lengths proposed) would be a length²
 * where a length belongs, and would break the uniform-rescale equivariance
 * the whole fold family has: a system and its 2x-scaled twin would guard at
 * different relative radii and stop being the same shape. The two are
 * indistinguishable at the classic `fR = 1`, which is why the sketch could
 * not see the difference. */
export const SPHEREFOLD_MID_MIN_R = 1e-3;

/**
 * The fold's three lengths as the INVERSE branch algebra wants them —
 * derived once per map at build time, because every one of these appears
 * inside a per-candidate, per-branch loop that runs ~1e7 times a frame.
 *
 * Each field is named for the role it plays in the branch enumeration
 * (fold-branch sweep, module doc), and each carries its value at the classic
 * lengths, because "absent means classic" has to be checkable by eye at
 * every site: at the classic radii the expressions below reduce to the
 * literals that shipped, multiplication by exactly 1 and 2*1 included, so a
 * document that predates the fields descends BIT-IDENTICALLY.
 */
export interface SurfaceFoldRadii {
  /** `boxLimit` — the box fold's reflection plane. Its per-axis preimages
   * are `u`, `2·wall − u`, `−2·wall − u` and its in-box region is
   * `[−wall, wall]`. Classic 1. */
  wall: number;
  /** `mR` — the sphere fold's minimum radius, the one AUTHORED length no
   * branch below reads on its own (every CPU site wants it already combined
   * with `fR`). It rides here for the GPU mirrors, which pack the three
   * authored lengths and re-derive the rest of this struct in the shader:
   * a wire of three numbers is checkable against `resolveFoldRadii` by eye,
   * where a wire of eight derived ones would be eight chances to disagree.
   * Classic 0.5. */
  minR: number;
  /** `fR` — the outer branch's region radius, the mid shell's INNER edge,
   * and the divisor of the mid branch's certified factor `|u|/fR`.
   * Classic 1. */
  fixedR: number;
  /** `1/fR`, so that certified factor costs a multiply rather than a divide
   * inside the branch loop. Classic 1. */
  invFixedR: number;
  /** `fR²` — the mid branch's inversion numerator (`v = fR²·u/|u|²`).
   * Classic 1. */
  fixedR2: number;
  /** `mR²/fR²` — the INNER branch's inverse scaling (the forward branch
   * inflates by the reciprocal). Classic 0.25. */
  innerScale: number;
  /** `fR²/mR²` — the inner branch's conformal sigma, which is also the
   * fold's forward Lipschitz bound. Classic 4. */
  innerSigma: number;
  /** `fR²/mR` — the largest radius the sphere fold can output, hence both
   * the INNER branch's region radius and the mid shell's OUTER edge.
   * Classic 2. */
  outputR: number;
  /** {@link SPHEREFOLD_MID_MIN_R}`·fR` — the mid branch's inversion floor.
   * Classic 1e-3. */
  midMinR: number;
}

/** The classic lengths, shared by every map that has no fold to speak of
 * (plain affine slots never read these) and by every fold left at the
 * defaults — one frozen object rather than an allocation per map. */
export const CLASSIC_SURFACE_FOLD_RADII: SurfaceFoldRadii =
  surfaceFoldRadii(null);

/** {@link SurfaceFoldRadii} for a pure-fold variation, or the classic set
 * for `null`. The domain rules live in `variation-folds.ts`'s
 * {@link resolveFoldRadii}; this only re-expresses the resolved lengths in
 * the branch algebra's own terms. */
export function surfaceFoldRadii(fold: Variation | null): SurfaceFoldRadii {
  const {
    minRadius: mR,
    fixedRadius: fR,
    boxLimit: wall,
  } = fold ? resolveFoldRadii(fold) : CLASSIC_FOLD_RADII;
  const fixedR2 = fR * fR;
  return {
    wall,
    minR: mR,
    fixedR: fR,
    invFixedR: 1 / fR,
    fixedR2,
    innerScale: (mR * mR) / fixedR2,
    innerSigma: fixedR2 / (mR * mR),
    outputR: fixedR2 / mR,
    midMinR: SPHEREFOLD_MID_MIN_R * fR,
  };
}

/** {@link SurfaceDEMap.foldKind} vocabulary. Numeric, not a string union:
 * the GLSL mirror carries the kind inside a packed per-map `vec4` uniform,
 * and the descent's hot loop dispatches on it per candidate. */
export const SURFACE_FOLD_NONE = 0;

export const SURFACE_FOLD_BOXFOLD = 1;

export const SURFACE_FOLD_SPHEREFOLD = 2;

export const SURFACE_FOLD_MANDELBOX = 3;

export type SurfaceFoldKind = 0 | 1 | 2 | 3;

/** A swirl is a one-shot lens, never an admitted recursive map. */
export type SurfaceLensKind = SurfaceFoldKind | typeof SURFACE_LENS_SWIRL;

/** `prepareChaosGame`'s no-symmetry default, duplicated here because it is
 * private there; order 1 is the identity expansion for any axis. */
export const NO_SYMMETRY: SymmetryParams = { order: 1, plane: "xz" };

export type SurfaceEligibilityStatus = "eligible" | "degraded" | "ineligible";

/** What {@link analyzeSurfaceSystem} feeds the DE build and the UI gate. */
export interface SurfaceEligibility {
  /**
   * `eligible`: every active map is conformal (to {@link CONFORMAL_RATIO})
   * — march at full step. `degraded`: anisotropic but marchable with
   * `stepScale` applied. `ineligible`: no valid distance estimator exists;
   * see `reasons`.
   */
  status: SurfaceEligibilityStatus;
  /** Human-readable blockers; non-empty exactly when `ineligible`. */
  reasons: string[];
  /** Worst per-map `sigma_max / sigma_min` over active maps (and the final
   * transform), `1` = perfectly conformal. */
  anisotropy: number;
  /** Suggested march step multiplier in (0, 1]: `1` when eligible, smaller
   * as anisotropy grows. Meaningful only when not `ineligible`. */
  stepScale: number;
  /** Singular values per INPUT transform (every map, weight-0 included),
   * indexed like `transforms`. */
  sigmas: MapSigmas[];
}

/** One global-depth bounding ball for a scheduled Surface descent. */
export interface SurfaceLevelBound {
  center: Vec3;
  radius: number;
  escapeRadius: number;
}

/** One BASE (un-rotated) inverse map of the DE. Kaleidoscope copies are not
 * slots any more — the descent sweeps sectors around these (see the module
 * doc's symmetry section). */
export interface SurfaceDEMap {
  /** Row-major 3x3 `inv(M_i)` — the base map's inverse linear part. The
   * sector sweep un-rotates the chain point by `Rot_k^T` BEFORE applying
   * this (kaleidoscope copies rotate AFTER the base map, so their inverses
   * un-rotate first). */
  invM: number[];
  /** `-inv(M_i) . t_i` — shared by every sector of base map `i`. */
  invT: Vec3;
  /**
   * The map's own POST-AFFINE inverse ({@link Transform.post}), or `null`
   * when the map authors none — the common case, every map predating the
   * field. The forward per-copy map is `Rot_k ∘ P ∘ V ∘ A`, so its inverse
   * is `A⁻¹ ∘ V⁻¹_branch ∘ P⁻¹ ∘ Rot_kᵀ`: the descent applies THIS
   * (linear `postInvM`, translation `postInvT`) to the swept chain point
   * AFTER the sector un-rotation and BEFORE the fold-branch/base-inverse
   * machinery — the one stage whose position the old transpose shortcut
   * (valid only because the symmetry rotation is orthogonal) could not
   * cover. `P⁻¹` is per-MAP, not per-copy: the sector sweep already carries
   * the `Rot_kᵀ` dependence, so one inverse serves every copy of the map.
   */
  postInvM: number[] | null;
  /** The post's inverse translation `−P⁻¹.m · P.t` — `null` with
   * {@link postInvM}. */
  postInvT: Vec3 | null;
  /** Smallest singular value of the authored post-affine. This stays 1
   * when the post is absent or identity. Fold region floors are measured
   * after the descent un-posts the query, so they multiply this factor to
   * return to the outer space; the ordinary chain factor in
   * {@link foldSigma} already includes it. */
  postSigmaMin: number;
  /** Smallest singular value of the FORWARD map — the certified contraction
   * factor multiplied into the running `dr` product. */
  sigmaMin: number;
  /** Which fold family (if any) the map's single pure-fold variation
   * applies after its affine part — {@link SURFACE_FOLD_NONE} for a plain
   * affine map. Non-none maps expand into the fold's inverse BRANCHES
   * (27/3/81 candidates; fold-branch sweep, module doc). */
  foldKind: SurfaceFoldKind;
  /** `1/w` — signed reciprocal of the pure-fold weight (`1` at foldKind 0).
   * The descent divides the chain point into u-space with it. */
  foldInvW: number;
  /** `|w| · sigmaMin` — the certified contraction of the fold's ISOMETRIC
   * branches (box reflections, spherefold outer); the spherefold inner/mid
   * branches multiply their own conformal sigma on top. Equal to `sigmaMin`
   * (and unused) at foldKind 0. */
  foldSigma: number;
  /** The fold's authored lengths in branch-algebra form — the classic set
   * at foldKind 0, where nothing reads it. */
  foldRadii: SurfaceFoldRadii;
  /** Which input transform this slot inverts — the index into the caller's
   * `transforms`, for per-transform coloring. */
  baseIndex: number;
  /** Compact graph-directed state. Present only when chi is non-trivial;
   * scheduled B maps deliberately omit it because B carries wildcard. */
  stateIndex?: number;
  /** The map's top-level piece `F_i(A)` is never drawn
   * ({@link surfaceRootHides}): `Transform.opacity` 0. */
  rootHidden?: true;
  /** An authored opacity above 0 (`surface-opacity.ts`). No descent reads
   * it: a faded piece is the mean of frames that hide it and frames that do
   * not. */
  rootOpacity?: number;
  /**
   * Per-component bounding ball for the DESCENT's local frame (the build's
   * PER-COMPONENT LOCAL FRAMES note): the enclosing ball of this map's
   * selection component, present only when the graph has more than one
   * component. A chain never leaves its component, so every radius this
   * chain measures — candidate keys, the escape test, validity-slot
   * holding, refined image certificates and the cap terminal — can use its
   * component's own tight ball instead of the union's looser one. Absent
   * keeps the single global ball, byte for byte.
   */
  stateBoundCenter?: Vec3;
  /** See {@link stateBoundCenter}. */
  stateBoundRadius?: number;
  /** Smallest singular value of `invM` — exactly `1 / sigma_max(M)`, where
   * `M` is the base map's OWN (PRE-post) linear part: the stage-2 bound
   * prices `|invM·pre|` with `pre` the fold-branch preimage AFTER the post
   * inverse has been applied, so the post's sigma must not enter here. With
   * {@link invTNorm} it gives the branch-and-bound's child-radius lower
   * bound `|invM·pre + t'| >= invMSigmaMin·|pre| − invTNorm` (the
   * branch-and-bound's stage 2), knowable from `|pre|` alone, BEFORE the
   * transform. `t'` is `invT − boundCenter` throughout: the skips price the
   * CENTERED child radius the descent actually compares. */
  invMSigmaMin: number;
  /** `|invT − boundCenter|` — the subtracted slack of the sigma-form
   * bound above, and the ADDED term of the directional bound below. */
  invTNorm: number;
  /** `invM^T · t' / |t'|` for `t' = invT − boundCenter` (zero vector when
   * `t'` is): for unit `d = t'/|t'|`, `|invM·pre + t'| >=
   * dot(d, invM·pre) + |t'| = dot(bnbDir, pre) + invTNorm` — the other
   * stage-2 bound, the one that stays TIGHT when the inverse translation
   * dominates the child radius (the common fold case; the sigma-form
   * above loses 2·|t'| of range there, but survives `t' = 0` where this
   * one is vacuous). */
  bnbDir: Vec3;
}

/** The kaleidoscope the descent sweeps instead of expanding. */
export interface SurfaceSymmetry {
  /** Effective sector count — `effectiveSymmetryOrder` against the FULL
   * transform list, exactly as `prepareChaosGame` clamps it. `1` = no
   * kaleidoscope, and the descent then skips sector rotation entirely. */
  order: number;
  /** Coordinate plane the sectors turn in — one of the three w-free planes
   * (`xy`/`xz`/`yz`), the only ones this 3D descent has a rotation for. */
  plane: SymmetryPlane;
  /** `cos`/`sin` of ONE forward sector step `2*pi/order`. The descent walks
   * sectors incrementally off these — no per-sector transcendental, and the
   * GLSL mirror gets the pair as a single `vec2` uniform instead of an
   * order-sized table it could not afford. `1`/`0` at order 1. */
  stepCos: number;
  stepSin: number;
}

/**
 * {@link SurfaceSymmetry.plane} as the shader int both surface backends
 * branch on — the GLSL `uSymPlane` uniform (`surface-material-glsl-query.ts`) and the
 * WGSL `params.symPlane` word (`surface-de-gpu.ts`), which is why it lives
 * here rather than in either of them: one numeric contract, one definition,
 * no drift.
 *
 * The three codes are FROZEN at the values the LEGACY axis codes had
 * (`x = 0`, `y = 1`, `z = 2`), which is the same statement one vocabulary
 * over — "about x" is "in the yz plane" — so a migrated document packs the
 * identical byte and neither shader body's branch order moved.
 *
 * The `w`-plane entries exist only because ORDER 1 is the identity for any
 * plane, so a document may legitimately REMEMBER a `w`-plane while its
 * kaleidoscope is off and still be flat (`affine4.ts`'s `symmetryIsNonFlat`);
 * such a `SurfaceDE` reaches the shaders with `order: 1`, where the sweep is
 * a single unrotated pass and this code is never read. At any order that
 * would read it, {@link buildSurfaceDE} has already thrown.
 */
export const SYM_PLANE_CODE: Readonly<
  Record<SurfaceSymmetry["plane"], number>
> = {
  yz: 0,
  xz: 1,
  xy: 2,
  xw: 0,
  yw: 1,
  zw: 2,
};

/** Everything the marcher needs, precomputed: the wire format the GLSL
 * uniforms are packed from. */
export interface SurfaceDE {
  /** BASE inverse maps — weight-0 maps contribute no slots (they are never
   * selected, so they add nothing to the attractor), and kaleidoscope copies
   * contribute none either: {@link symmetry} replaces the old expansion, so
   * this array is base-sized at any order. */
  maps: SurfaceDEMap[];
  /** Reverse graph-directed support, omitted for absent/all-one chi so the
   * classic object and hot paths remain untouched. */
  chaos?: SurfaceChaosDE;
  /** Finite B-prefix inverse maps and per-global-depth bounds. Absent keeps
   * the classic stationary A alphabet and root ball byte-for-byte. */
  schedule?: SurfaceScheduleDE;
  /** Condensation set C0. Absent on emitter-free systems so their built DE
   * and every estimator arithmetic path stay unchanged. */
  condensation?: CondensationDE3;
  /** Kaleidoscope sectors swept around every {@link maps} entry. */
  symmetry: SurfaceSymmetry;
  /** Bounding-sphere radius of the RAW attractor (pre-final-transform),
   * probed by a seeded chaos game and padded. */
  boundingRadius: number;
  /** Center of that bounding sphere: a Ritter-fit near-smallest
   * enclosing ball of the probe cloud, kept only when its padded radius
   * beats the origin ball's — `[0, 0, 0]` otherwise, which reproduces the
   * historical origin-centered bound exactly. Every descent sphere term
   * (`|q| − R` keys/certs/terminals, the escape test, the depth-0 sphere
   * floor) reads `|q − boundCenter| − boundingRadius` instead; a tighter
   * enclosing ball is still an enclosing ball, so the validity argument
   * is unchanged while off-center attractors stop paying their offset as
   * slack through every level (brief §3.2, factor B). */
  boundCenter: Vec3;
  /**
   * The ball about {@link SurfaceDEBuildOptions.enclosureCenter} that the
   * bound's own certification gives the RAW attractor (a schedule's level-0
   * set when one is present): the probe's farthest point from that centre,
   * padded as both bound candidates are, raised to the analytic closure
   * there. Present only when the build was asked for it. A Surface block
   * leg places its floor and balloon about a lerped centre, and this is the
   * frame's own certified radius there. It moves continuously with the
   * frame, while the bound itself can switch between its fitted and origin
   * balls from one frame to the next (`balloonEnclosure`,
   * `surfaceLegPlacementBall`).
   */
  enclosure?: Ball;
  /** Origin-centred radius bounding the VISIBLE set `F(attractor)`. Without a
   * final transform this is `|boundCenter| + boundingRadius`; a final lens
   * replaces it with the corresponding origin-visible image bound. */
  visibleBoundingRadius: number;
  /** Camera-independent p03/p97 calibration of the greedy native rings and
   * sheets carriers. Derived from the RAW pre-final probe, so neither an
   * affine nor a pure-fold final lens can move these four wire values. */
  patternCalibration: SurfaceNativeCalibration;
  /** `ESCAPE_FACTOR * boundingRadius` — descent past this cannot help. */
  escapeRadius: number;
  /** Descent depth cap, sized so the SLOWEST contraction chain resolves
   * features below {@link DEPTH_RESOLUTION}. */
  maxDepth: number;
  /** The largest per-level certified shrink factor over the maps (the
   * factor {@link maxDepth} is sized from): a chain at depth `d` tracks a
   * piece of the attractor of diameter `<= 2R·slowestSigma^d`, which is
   * what lets a caller cap depth at ITS OWN resolution (the marcher's
   * per-step cone footprint) instead of the frame-wide cap. */
  slowestSigma: number;
  /** How many descent chains {@link estimateDistance} refines in parallel.
   * Widths 1/2 are the classic greedy chain and the paired A/B chains;
   * widths 3/4 add the rank-3/4 VALIDITY slots — extra chains that hold
   * the level's rank-3/4 candidates ONLY while their points are in-sphere
   * (an escaped rank-3/4 candidate folds its refined certificate instead,
   * exactly as it would without the slots), so levels with three or four
   * simultaneous in-sphere branches no longer drop the excess uncounted.
   * {@link buildSurfaceDE} always emits 4 (see the module doc for the
   * measured verdict); 1 and 2 exist so tests can pin each mechanism. The
   * GLSL tracer hardcodes the production width. */
  beamWidth: 1 | 2 | 3 | 4;
  /** March step multiplier from {@link analyzeSurfaceSystem}. */
  stepScale: number;
  /** Pre-inverted AFFINE final-transform lens (the plotted set is
   * `F(attractor)`), or `null`. Applied ONCE to the query point; the result
   * is un-scaled by its `sigmaMin`. Always `null` when {@link foldFinal}
   * is set — the two lens shapes are mutually exclusive, and the descent
   * cores only ever see this one (the fold lens wraps them from outside).
   * The lens's own post-affine (`Transform.post`) is folded INTO these
   * rows: `inv(F) = inv(P∘A)`, composed at build time, so the descent
   * prologue applies one inverse exactly as it always did. */
  final: { invM: number[]; invT: Vec3; sigmaMin: number } | null;
  /** Pure-fold or supported swirl final-transform lens `F = P∘(w·V(M p + t))`, or
   * `null`. Handled by {@link descendLens}: the fold's inverse branches
   * are enumerated ONCE at the query — each an affine-lensed root descent
   * with certified factor `|w|·sigma_branch·sigmaMin` and a region floor
   * `|w|·regionDist` (the fold-branch sweep's vocabulary, lifted one level) —
   * and the descent cores run their no-lens path untouched. `invW`/`absW` are
   * `1/w` and `|w|`; `invM`/`invT` invert the lens's pre-variation AFFINE
   * part. `sigmaMin` includes both separated affine minima when a post is
   * live. A lens post-affine CANNOT
   * fold into them (the branch enumeration sits between `P⁻¹` and the
   * affine inverse), so it rides as its own factor: the lens applies
   * `postInvM`/`postInvT` to the query BEFORE its branch sweep — the same
   * un-post stage the base maps carry, one lens over. `postSigmaMin` prices
   * the region floors measured after that un-post. `null` fields and a
   * unit factor (the common case, every lens predating posts) skip.
   *
   * The lens-only {@link SURFACE_LENS_SWIRL} tag has one exact inverse.
   * `swirlRadius` bounds the pre-variation affine image of the raw ball;
   * {@link swirlGlobalInverseLipschitz} divides the affine distance factor;
   * the marcher divides its complete acceptance epsilon by the same stored
   * bound, removing the added acceptance region. The radius gate bounds the
   * qualified march cost. Weight and post change output size, never the
   * supported twist radius. The historical
   * `foldFinal` container keeps routing and every older wire offset stable. */
  foldFinal: {
    invM: number[];
    invT: Vec3;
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
    postInvT: Vec3 | null;
    postSigmaMin: number;
  } | null;
}

/** What of a scene, besides its maps, decides its inverted maps and its ball.
 * CPU/build-only controls for condensation geometry: persistence and UI
 * wiring deliberately land with the integration stage. */
export interface SurfacePrepareOptions {
  condensationDepthBand?: CondensationDepthBand;
  schedule?: HybridSchedule | null;
  /** Also certify the raw attractor about this centre
   * ({@link SurfaceDE.enclosure}). Absent builds no enclosure and leaves
   * every other field as it was. */
  enclosureCenter?: Vec3;
}

export interface SurfaceDEBuildOptions extends SurfacePrepareOptions {
  /** Skip the native-pattern pilot, nearly all of a build's cost, for a
   * caller that shades without patterns (`surface-block-frame.ts`). The
   * descriptor's `patternCalibration` is then the disabled one, so no pattern
   * may be rendered from it. A caller that needs only the ball asks
   * `prepareSurface`. */
  patternless?: boolean;
}

/** Minimal shared shape accepted by {@link surfaceOriginVisibleRadius}. The
 * 4D descriptor deliberately has no `boundCenter`: its raw and visible balls
 * are already origin-centred. */
interface SurfaceOriginVisibleBounds {
  boundingRadius: number;
  visibleBoundingRadius: number;
  boundCenter?: readonly number[];
  final: object | null;
  foldFinal: object | null;
}

/** Certified radius of the rendered set about the origin. A plain 3D inverse
 * IFS may use a tighter off-origin descent ball, so its origin-visible radius
 * restores the centre offset. Affine/fold final lenses already bake that
 * offset into `visibleBoundingRadius`, as do all 4D descriptors. */
export function surfaceOriginVisibleRadius(
  de: SurfaceOriginVisibleBounds,
): number {
  const center = de.boundCenter;
  if (center && de.final === null && de.foldFinal === null) {
    return Math.hypot(center[0], center[1], center[2]) + de.boundingRadius;
  }
  return de.visibleBoundingRadius;
}

/** Prepared CPU form of a scheduled hybrid. `bounds[d]` encloses
 * `B^(depth-d)(A)` and `bounds[depth]` is A's ordinary bound. */
export interface SurfaceScheduleDE {
  maps: SurfaceDEMap[];
  depth: number;
  bounds: SurfaceLevelBound[];
}

/** Surface's compact graph-directed representation. Recursive maps occupy
 * the first states in `maps` order; unique emitter bases follow. Mask `j`
 * contains every predecessor state `i` for which the point sampler can take
 * the forward edge i -> j. Symmetry copies share their base state. */
export interface SurfaceChaosDE {
  predecessorMasks: Uint32Array;
  emitterStateIndices: Uint8Array;
  activeStateCount: number;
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

import {
  composeAffine,
  inverse3x3,
  isIdentityAffine,
  symmetryRotation,
} from "../shape/affine";
import {
  buildChaosSelection,
  effectiveSymmetryOrder,
  prepareSchedule,
  systemHasChaos,
} from "../chaos/chaos-game-prepare";
import { transformHasEmitter } from "../chaos/chaos-game-emitters";
import { resolveCondensationDepthBand } from "../shape/condensation-de";
import type {
  CondensationDE3,
  CondensationDepthBand,
  CondensationEmitter3,
} from "../shape/condensation-de";
import { shapeBoundingRadius } from "../shape/shapes";
import {
  NO_SYMMETRY,
  SURFACE_FOLD_BOXFOLD,
  SURFACE_FOLD_MANDELBOX,
  SURFACE_FOLD_NONE,
  SURFACE_FOLD_SPHEREFOLD,
  surfaceFoldRadii,
} from "./surface-de-state";
import type {
  SurfaceChaosDE,
  SurfaceDE,
  SurfaceDEMap,
  SurfaceFoldKind,
  SurfaceLensKind,
} from "./surface-de-state";
import {
  dedupeScheduleTransforms,
  isActive,
  pureFoldVariation,
  singularValues3,
  transformSeparatedSigmas,
  transformSigmas,
  transformStageSigmas,
} from "./surface-de-transforms";
import type { MapSigmas } from "./surface-de-transforms";
import { surfaceRootOpacityOf } from "../look/surface-opacity";
import {
  SURFACE_LENS_SWIRL,
  pureSwirlFinal,
  swirlGlobalInverseLipschitz,
  swirlPreRadius,
  swirlRadiusRefusal,
} from "../shape/swirl-lens";
import type {
  HybridSchedule,
  SymmetryParams,
  Transform,
  Affine,
} from "../shape/types";
import type { Vec3 } from "../shape/vec";

/**
 * The inverse records a 3D Surface build prepares from the document: the
 * recursive maps, a schedule's B maps, the condensation emitters, the
 * graph-directed masks and the final-transform lens.
 *
 * "The module doc" in a comment here is the header of `surface-de.ts`.
 */

export const MAX_SURFACE_CHAOS_STATES = 24;

/** Build binary reverse support from the point picker's exact chi domain.
 * Positive authored magnitudes affect probability, never geometry. A row
 * with no positive active destination falls back to global active support,
 * exactly like `pickIndex`'s degenerate-row branch. */
export function buildSurfaceChaosDE(
  transforms: readonly Transform[],
  recursiveBaseIndices: readonly number[],
  emitterBaseIndices: readonly number[],
  emitterCopyBaseIndices: readonly number[] = [],
  symmetry: SymmetryParams = NO_SYMMETRY,
): SurfaceChaosDE | undefined {
  if (!systemHasChaos(transforms)) return undefined;
  const activeBases = [...recursiveBaseIndices, ...emitterBaseIndices];
  if (activeBases.length > MAX_SURFACE_CHAOS_STATES) {
    throw new RangeError(
      `Surface graph supports at most ${MAX_SURFACE_CHAOS_STATES} active states, got ${activeBases.length}`,
    );
  }
  const stateByBase = new Map<number, number>();
  activeBases.forEach((base, state) => stateByBase.set(base, state));
  const order = effectiveSymmetryOrder(symmetry.order, transforms.length);
  const blend = Math.min(1, Math.max(0, symmetry.blend ?? 1));
  const slotWeights = new Array<number>(order * transforms.length);
  for (let slot = 0; slot < slotWeights.length; slot++) {
    const base = transforms[slot % transforms.length].weight ?? 1;
    slotWeights[slot] = slot < transforms.length ? base : base * blend;
  }
  const selection = buildChaosSelection(
    transforms,
    slotWeights,
    transforms.length,
  )!;
  const fallbackRows = new Set(selection.chaosFallbackRows);
  const predecessorMasks = new Uint32Array(activeBases.length);
  for (
    let predecessorState = 0;
    predecessorState < activeBases.length;
    predecessorState++
  ) {
    const predecessorBase = activeBases[predecessorState];
    const fallback = fallbackRows.has(predecessorBase);
    for (
      let destinationState = 0;
      destinationState < activeBases.length;
      destinationState++
    ) {
      const destinationBase = activeBases[destinationState];
      let supported = fallback;
      if (!supported) {
        const row = selection.chaosRows[predecessorBase];
        for (
          let slot = destinationBase;
          slot < row.length;
          slot += transforms.length
        ) {
          const previous = slot === 0 ? 0 : row[slot - 1];
          if (row[slot] > previous) {
            supported = true;
            break;
          }
        }
      }
      if (supported) {
        predecessorMasks[destinationState] |= 1 << predecessorState;
      }
    }
  }
  return {
    predecessorMasks,
    emitterStateIndices: Uint8Array.from(
      emitterCopyBaseIndices.map((base) => stateByBase.get(base)!),
    ),
    activeStateCount: activeBases.length,
  };
}

// The base-inverse arithmetic is `affine.ts`'s shared `inverse3x3` — the
// adjugate form imported at the top of this module, so the descent, the
// per-map post inverses and any future inverse consumer cannot drift. (The
// eligibility gate guarantees `|det| >= sigma_min^3 > 0` for every map it
// is called on.)

/** The active recursive maps' inverses, in the caller's order, with their
 * authored post, fold family and branch-and-bound slots (the last two filled
 * by the builder once the bounding ball is known). Emitters are not maps. */
export function invertSurfaceMaps(
  transforms: readonly Transform[],
  sigmas: readonly MapSigmas[],
  hasChaos: boolean,
): SurfaceDEMap[] {
  // Base inverses, one per ACTIVE map — the whole array, at any symmetry
  // order. The kaleidoscope copy k applies its rotation AFTER the
  // base map's own post-affine (chaos-game.ts postRotations/posts), so copy
  // (k, i) is p -> Rot_k · P_i · V_i · (M_i p + t_i), whose inverse is
  // q -> inv(M_i) ∘ V_i,branch⁻¹ ∘ P_i⁻¹ ∘ (Rot_k^T · q): the sector sweep
  // un-rotates, the map's own POST INVERSE (postInvM/postInvT below, built
  // once per map — the sweep already carries the copy dependence) un-posts,
  // and then the branch/base inverse machinery runs exactly as it did. The
  // old comment's transpose shortcut — inv(P·M) = inv(M)·Pᵀ — was sound
  // only while the post stage was the SYMMETRY rotation alone (orthogonal,
  // so the transpose IS the inverse); a general user post-affine is neither
  // orthogonal nor translation-free, which is why the un-post step exists
  // as its own stage instead of folding into the base inverse.
  const maps: SurfaceDEMap[] = [];
  transforms.forEach((t, i) => {
    if (!isActive(t)) return;
    if (transformHasEmitter(t)) return;
    const affine = composeAffine(t);
    const invM = inverse3x3(affine.m);
    const [tx, ty, tz] = affine.t;
    const invT: Vec3 = [
      -(invM[0] * tx + invM[1] * ty + invM[2] * tz),
      -(invM[3] * tx + invM[4] * ty + invM[5] * tz),
      -(invM[6] * tx + invM[7] * ty + invM[8] * tz),
    ];
    // The map's own post inverse, when it authors a non-identity one:
    // P⁻¹(x) = inv(post.m)·x − inv(post.m)·post.t.
    const postLive = t.post !== undefined && !isIdentityAffine(t.post);
    const post = t.post;
    const postInvM = postLive ? inverse3x3(post!.m) : null;
    const postInvT: Vec3 | null = postLive
      ? [
          -(
            postInvM![0] * post!.t[0] +
            postInvM![1] * post!.t[1] +
            postInvM![2] * post!.t[2]
          ),
          -(
            postInvM![3] * post!.t[0] +
            postInvM![4] * post!.t[1] +
            postInvM![5] * post!.t[2]
          ),
          -(
            postInvM![6] * post!.t[0] +
            postInvM![7] * post!.t[1] +
            postInvM![8] * post!.t[2]
          ),
        ]
      : null;
    const postSigmaMin = postLive ? singularValues3(post!.m).min : 1;
    // The chain's contraction factor prices the FULL forward map including
    // the post. A pure fold separates A and P with nonlinear V, so its
    // conservative factor is sigmaMin(P)*sigmaMin(A); an affine-only map
    // retains the exact sigmaMin(P*A).
    // The stage-2 bound data stays PRE-post: it prices |invM·pre| directly,
    // with `pre` the branch preimage AFTER the un-post step.
    const sigmaMin = sigmas[i].min;
    const prePostSigmaMax = singularValues3(affine.m).max;
    // Pure-fold maps carry their fold family + weight into the descent's
    // branch expansion (fold-branch sweep, module doc); plain affine maps
    // get the inert defaults the GLSL packs the same way.
    const fold = pureFoldVariation(t);
    const foldKind: SurfaceFoldKind = !fold
      ? SURFACE_FOLD_NONE
      : fold.type === "boxfold"
        ? SURFACE_FOLD_BOXFOLD
        : fold.type === "spherefold"
          ? SURFACE_FOLD_SPHEREFOLD
          : SURFACE_FOLD_MANDELBOX;
    maps.push({
      invM,
      invT,
      postInvM,
      postInvT,
      postSigmaMin,
      sigmaMin,
      foldKind,
      foldInvW: fold ? 1 / fold.weight : 1,
      foldSigma: fold ? Math.abs(fold.weight) * sigmaMin : sigmaMin,
      foldRadii: surfaceFoldRadii(fold),
      baseIndex: i,
      ...(hasChaos ? { stateIndex: maps.length } : {}),
      ...surfaceRootOpacityOf(t),
      // Reciprocal singular values: sigma(inv(M)) = 1/sigma(M), so the
      // smallest of the inverse is exactly one over the largest of the
      // forward map's OWN linear part — PRE-post when a post exists (the
      // stage-2 bound prices invM directly; see the field's doc).
      invMSigmaMin: postLive ? 1 / prePostSigmaMax : 1 / sigmas[i].max,
      // Filled below, once the bounding ball's center is known — the
      // stage-2 bounds must price the CENTERED child radius.
      invTNorm: 0,
      bnbDir: [0, 0, 0],
    });
  });
  return maps;
}

/** A hybrid schedule's B maps as affine-only inverses, over the picker's
 * exact support. Null without a schedule. */
export function invertScheduleMaps(
  schedule: HybridSchedule | null | undefined,
) {
  // B's support is the picker's exact support: a genuinely weighted table
  // can select only positive-weight entries; the uniform path includes every
  // entry, including prepareSchedule's all-zero fallback.
  const preparedSchedule = prepareSchedule(schedule);
  let scheduleMaps: SurfaceDEMap[] | null = null;
  let scheduleTransforms: Transform[] | null = null;
  if (preparedSchedule && schedule) {
    scheduleTransforms = dedupeScheduleTransforms(
      schedule.transforms.filter(
        (t) => !preparedSchedule.weighted || (t.weight ?? 1) > 0,
      ),
    );
    scheduleMaps = scheduleTransforms.map((t, i) => {
      const affine = composeAffine(t);
      const invM = inverse3x3(affine.m);
      const [tx, ty, tz] = affine.t;
      // B is affine-only by the document rule and the post-word stage
      // applies B's own composed affines with no post stage of its own, so
      // a stray post on a B entry is INERT — priced as absent here (the
      // eligibility gate's schedule branch reads the same stripped form),
      // never as live geometry the engine would not draw.
      const sigmas = transformSigmas({ ...t, post: undefined });
      return {
        invM,
        invT: [
          -(invM[0] * tx + invM[1] * ty + invM[2] * tz),
          -(invM[3] * tx + invM[4] * ty + invM[5] * tz),
          -(invM[6] * tx + invM[7] * ty + invM[8] * tz),
        ],
        postInvM: null,
        postInvT: null,
        postSigmaMin: 1,
        sigmaMin: sigmas.min,
        foldKind: SURFACE_FOLD_NONE,
        foldInvW: 1,
        foldSigma: sigmas.min,
        foldRadii: surfaceFoldRadii(null),
        baseIndex: i,
        invMSigmaMin: 1 / sigmas.max,
        // B stage 2 is disabled: its child center changes with global depth.
        invTNorm: 0,
        bnbDir: [0, 0, 0],
      } satisfies SurfaceDEMap;
    });
  }
  return { preparedSchedule, scheduleMaps, scheduleTransforms };
}

/** The condensation set C0: one posed copy of every active emitter per
 * kaleidoscope sector. Emitters shade from the slots after the recursive
 * maps', once per base transform. */
export function prepareSurfaceCondensation(
  transforms: readonly Transform[],
  hasEmitter: boolean,
  recursiveMapCount: number,
  symmetry: SymmetryParams,
  order: number,
  step: number,
  condensationDepthBand: CondensationDepthBand | undefined,
) {
  let condensation: CondensationDE3 | undefined;
  const emitterBaseIndices: number[] = [];
  const emitterCopyBaseIndices: number[] = [];
  if (hasEmitter) {
    const emitters: CondensationEmitter3[] = [];
    const shadeIndices = new Map<number, number>();
    let nextShadeIndex = recursiveMapCount;
    for (let i = 0; i < transforms.length; i++) {
      if (isActive(transforms[i]) && transformHasEmitter(transforms[i])) {
        shadeIndices.set(i, nextShadeIndex++);
        emitterBaseIndices.push(i);
      }
    }
    for (let k = 0; k < order; k++) {
      const post = k === 0 ? null : symmetryRotation(symmetry.plane, step * k);
      for (let i = 0; i < transforms.length; i++) {
        if (!isActive(transforms[i]) || !transformHasEmitter(transforms[i])) {
          continue;
        }
        const t = transforms[i];
        const affine = composeAffine(t);
        const baseInv = inverse3x3(affine.m);
        const [tx, ty, tz] = affine.t;
        const invT: Vec3 = [
          -(baseInv[0] * tx + baseInv[1] * ty + baseInv[2] * tz),
          -(baseInv[3] * tx + baseInv[4] * ty + baseInv[5] * tz),
          -(baseInv[6] * tx + baseInv[7] * ty + baseInv[8] * tz),
        ];
        let invM = baseInv;
        let center: Vec3 = [tx, ty, tz];
        if (post !== null) {
          // inv(P·M) = inv(M)·P^T; the copy rotates the translated affine
          // output too, exactly as the point stepper's postRotations slot.
          // STILL SOUND WITH POSTS: an emitter step skips its transform's
          // own post-affine (chaos-game.ts's emitter rule — a condensation
          // set is fixed, and the post is part of the warp pipeline the
          // emitter branch replaces), so the emitter copy's forward map is
          // the affine alone under the orthogonal symmetry rotation, and
          // the transpose shortcut stays exact here.
          invM = new Array<number>(9);
          for (let r = 0; r < 3; r++) {
            for (let c = 0; c < 3; c++) {
              invM[r * 3 + c] =
                baseInv[r * 3] * post[c * 3] +
                baseInv[r * 3 + 1] * post[c * 3 + 1] +
                baseInv[r * 3 + 2] * post[c * 3 + 2];
            }
          }
          center = [
            post[0] * tx + post[1] * ty + post[2] * tz,
            post[3] * tx + post[4] * ty + post[5] * tz,
            post[6] * tx + post[7] * ty + post[8] * tz,
          ];
        }
        // The emitter's sigmas price the map WITHOUT its post (the emitter
        // step skips it — see above), so the pre-post linear part is what
        // scales the shape SDF and its bounding ball.
        const emitterSigmas = singularValues3(affine.m);
        emitters.push({
          shape: t.emitter!,
          invM,
          invT,
          sigmaMin: emitterSigmas.min,
          center,
          radius: emitterSigmas.max * shapeBoundingRadius(t.emitter!),
          baseIndex: i,
          // Recursive-map slots occupy [0, maps.length); unique emitters are
          // appended once and every symmetry copy points at that shade slot.
          shadeIndex: shadeIndices.get(i)!,
          ...surfaceRootOpacityOf(t),
        });
        emitterCopyBaseIndices.push(i);
      }
    }
    if (emitters.length > 0) {
      condensation = {
        emitters,
        depthBand: resolveCondensationDepthBand(condensationDepthBand),
      };
    }
  }
  return { condensation, emitterBaseIndices, emitterCopyBaseIndices };
}

/** The final transform as a lens applied once to the query: an affine
 * inverse, or one pure fold or swirl with its own post stage, and the origin
 * radius of the set as the lens draws it. */
export function prepareSurfaceLens(
  finalTransform: Transform | null,
  boundingRadius: number,
  boundCenter: Vec3,
) {
  let final: SurfaceDE["final"] = null;
  let foldFinal: SurfaceDE["foldFinal"] = null;
  let visibleBoundingRadius =
    Math.hypot(boundCenter[0], boundCenter[1], boundCenter[2]) + boundingRadius;
  if (finalTransform) {
    const affine = composeAffine(finalTransform);
    const postLive =
      finalTransform.post !== undefined &&
      !isIdentityAffine(finalTransform.post);
    const lensPost = finalTransform.post;
    const invM = inverse3x3(affine.m);
    const [tx, ty, tz] = affine.t;
    const invT: Vec3 = [
      -(invM[0] * tx + invM[1] * ty + invM[2] * tz),
      -(invM[3] * tx + invM[4] * ty + invM[5] * tz),
      -(invM[6] * tx + invM[7] * ty + invM[8] * tz),
    ];
    const stages = transformStageSigmas(finalTransform);
    const s = transformSigmas(finalTransform);
    const fold = pureFoldVariation(finalTransform);
    const swirl = pureSwirlFinal(finalTransform);
    const nonlinear = fold ?? swirl;
    // The PRE-VARIATION affine image of ball(boundCenter, R) is inside the
    // ball at `M·boundCenter + t` of radius `sigma_max(M)·R`. A fold post
    // is not adjacent to M and is therefore applied to the folded radius
    // below; an affine lens may use the tighter composite sigma(P·M), but
    // its center still has to pass through P as well.
    const [bx, by, bz] = boundCenter;
    const affineCenter: Vec3 = [
      affine.m[0] * bx + affine.m[1] * by + affine.m[2] * bz + tx,
      affine.m[3] * bx + affine.m[4] * by + affine.m[5] * bz + ty,
      affine.m[6] * bx + affine.m[7] * by + affine.m[8] * bz + tz,
    ];
    if (nonlinear) {
      const kind: SurfaceLensKind = swirl
        ? SURFACE_LENS_SWIRL
        : nonlinear.type === "boxfold"
          ? SURFACE_FOLD_BOXFOLD
          : nonlinear.type === "spherefold"
            ? SURFACE_FOLD_SPHEREFOLD
            : SURFACE_FOLD_MANDELBOX;
      const radii = surfaceFoldRadii(nonlinear);
      // A fold lens's own post CANNOT fold into invM/invT — the branch
      // enumeration sits between P⁻¹ and the affine inverse — so it rides
      // as its own factor and descendLens un-applies it first.
      const postInvM = postLive ? inverse3x3(lensPost!.m) : null;
      const postInvT: Vec3 | null = postLive
        ? [
            -(
              postInvM![0] * lensPost!.t[0] +
              postInvM![1] * lensPost!.t[1] +
              postInvM![2] * lensPost!.t[2]
            ),
            -(
              postInvM![3] * lensPost!.t[0] +
              postInvM![4] * lensPost!.t[1] +
              postInvM![5] * lensPost!.t[2]
            ),
            -(
              postInvM![6] * lensPost!.t[0] +
              postInvM![7] * lensPost!.t[1] +
              postInvM![8] * lensPost!.t[2]
            ),
          ]
        : null;
      foldFinal = {
        invM,
        invT,
        sigmaMin: transformSeparatedSigmas(finalTransform).min,
        foldKind: kind,
        invW: 1 / nonlinear.weight,
        absW: Math.abs(nonlinear.weight),
        foldRadii: radii,
        postInvM,
        postInvT,
        postSigmaMin: stages.post?.min ?? 1,
      };
      // Bound the visible set w·V(M·A + t). Per axis the boxfold obeys
      // |fold(t)| <= max(|t|, wall), so |boxfold(y)|² <= Σ max(y_a², wall²)
      // <= |y|² + 3·wall²; the spherefold's clamp caps every branch's output
      // at max(|y|, fR²/mR) (identity keeps |y|, the shell inverts into
      // (fR, fR²/mR], the inner region tops out at (fR²/mR²)·mR = fR²/mR);
      // the mandelbox chains the two. At the classic lengths those are the
      // `+ 3` and the `2` that shipped before the lengths were authorable.
      const preFoldR = swirl
        ? swirlPreRadius(
            affine.m,
            affine.t,
            stages.base.max,
            boundingRadius,
            boundCenter,
          )
        : stages.base.max * boundingRadius + Math.hypot(...affineCenter);
      if (swirl) {
        const refusal = swirlRadiusRefusal(preFoldR);
        if (refusal)
          throw new Error(
            `system has no surface distance estimator: ${refusal}`,
          );
        foldFinal.swirlRadius = preFoldR;
        foldFinal.swirlLipschitz = swirlGlobalInverseLipschitz(preFoldR);
      }
      const boxR = Math.sqrt(preFoldR * preFoldR + 3 * radii.wall * radii.wall);
      const foldedR =
        foldFinal.absW *
        (kind === SURFACE_LENS_SWIRL
          ? preFoldR
          : kind === SURFACE_FOLD_BOXFOLD
            ? boxR
            : kind === SURFACE_FOLD_SPHEREFOLD
              ? Math.max(preFoldR, radii.outputR)
              : Math.max(boxR, radii.outputR));
      visibleBoundingRadius = postLive
        ? stages.post!.max * foldedR + Math.hypot(...lensPost!.t)
        : foldedR;
    } else {
      // An AFFINE lens's own post folds into the stored inverse exactly:
      // inv(P∘A)(x) = invM·(inv(post.m)·x + inv(post).t') + invT — one
      // composed affine inverse, applied by the descent prologue unchanged.
      if (postLive) {
        const livePost = lensPost as Affine;
        const pm = inverse3x3(livePost.m);
        const pt = livePost.t;
        const invPt: Vec3 = [
          -(pm[0] * pt[0] + pm[1] * pt[1] + pm[2] * pt[2]),
          -(pm[3] * pt[0] + pm[4] * pt[1] + pm[5] * pt[2]),
          -(pm[6] * pt[0] + pm[7] * pt[1] + pm[8] * pt[2]),
        ];
        // Composed linear part invM·pm; composed translation
        // invM·invPt + invT.
        final = {
          invM: [
            invM[0] * pm[0] + invM[1] * pm[3] + invM[2] * pm[6],
            invM[0] * pm[1] + invM[1] * pm[4] + invM[2] * pm[7],
            invM[0] * pm[2] + invM[1] * pm[5] + invM[2] * pm[8],
            invM[3] * pm[0] + invM[4] * pm[3] + invM[5] * pm[6],
            invM[3] * pm[1] + invM[4] * pm[4] + invM[5] * pm[7],
            invM[3] * pm[2] + invM[4] * pm[5] + invM[5] * pm[8],
            invM[6] * pm[0] + invM[7] * pm[3] + invM[8] * pm[6],
            invM[6] * pm[1] + invM[7] * pm[4] + invM[8] * pm[7],
            invM[6] * pm[2] + invM[7] * pm[5] + invM[8] * pm[8],
          ],
          invT: [
            invM[0] * invPt[0] +
              invM[1] * invPt[1] +
              invM[2] * invPt[2] +
              invT[0],
            invM[3] * invPt[0] +
              invM[4] * invPt[1] +
              invM[5] * invPt[2] +
              invT[1],
            invM[6] * invPt[0] +
              invM[7] * invPt[1] +
              invM[8] * invPt[2] +
              invT[2],
          ],
          sigmaMin: s.min,
        };
      } else {
        final = { invM, invT, sigmaMin: s.min };
      }
      const visibleCenter = postLive
        ? ([
            lensPost!.m[0] * affineCenter[0] +
              lensPost!.m[1] * affineCenter[1] +
              lensPost!.m[2] * affineCenter[2] +
              lensPost!.t[0],
            lensPost!.m[3] * affineCenter[0] +
              lensPost!.m[4] * affineCenter[1] +
              lensPost!.m[5] * affineCenter[2] +
              lensPost!.t[1],
            lensPost!.m[6] * affineCenter[0] +
              lensPost!.m[7] * affineCenter[1] +
              lensPost!.m[8] * affineCenter[2] +
              lensPost!.t[2],
          ] as Vec3)
        : affineCenter;
      visibleBoundingRadius =
        s.max * boundingRadius + Math.hypot(...visibleCenter);
    }
  }
  return { final, foldFinal, visibleBoundingRadius };
}

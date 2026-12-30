import {
  composeAffine4,
  symmetryRotation4,
  toTransform4,
} from "../shape/affine4";
import { prepareSchedule } from "../chaos/chaos-game-prepare";
import { transformHasEmitter } from "../chaos/chaos-game-emitters";
import { resolveCondensationDepthBand } from "../shape/condensation-de";
import type {
  CondensationDE4,
  CondensationDepthBand,
  CondensationEmitter4,
} from "../shape/condensation-de";
import { shapeBoundingRadius } from "../shape/shapes";
import {
  SURFACE_FOLD_BOXFOLD,
  SURFACE_FOLD_MANDELBOX,
  SURFACE_FOLD_NONE,
  SURFACE_FOLD_SPHEREFOLD,
  surfaceFoldRadii,
} from "./surface-de-state";
import type { SurfaceFoldKind, SurfaceLensKind } from "./surface-de-state";
import type { SurfaceDE4, SurfaceDE4Map } from "./surface-de-state-4d";
import {
  dedupeScheduleTransforms,
  pureFoldVariation,
  isActive,
} from "./surface-de-transforms";
import type { MapSigmas } from "./surface-de-transforms";
import {
  inverse4,
  isIdentityAffine4,
  singularValues4,
  transformSeparatedSigmas4,
  transformSigmas4,
  transformStageSigmas4,
} from "./surface-de-transforms-4d";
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
  Transform4,
} from "../shape/types";
import type { Vec4 } from "../shape/vec";

/**
 * The inverse records a 4D Surface build prepares from the document: the
 * lifted recursive maps, a schedule's B maps, the condensation emitters
 * and the final-transform lens. The 3D twin is `surface-de-inverses.ts`,
 * whose chaos masks this build shares.
 */

/** The active recursive maps' inverses, lifted, in the caller's order, with
 * their authored post, fold family and branch-and-bound slots. Origin-centred,
 * so those slots are priced here. Emitters are not maps. */
export function invertSurfaceMaps4(
  transforms: readonly Transform[],
  lifted: readonly Transform4[],
  sigmas: readonly MapSigmas[],
  hasChaos: boolean,
): SurfaceDE4Map[] {
  const maps: SurfaceDE4Map[] = [];
  transforms.forEach((t, i) => {
    if (!isActive(t)) return;
    if (transformHasEmitter(t)) return;
    const affine = composeAffine4(lifted[i]);
    const invM = inverse4(affine.m);
    const [tx, ty, tz, tw] = affine.t;
    const invT: Vec4 = [
      -(invM[0] * tx + invM[1] * ty + invM[2] * tz + invM[3] * tw),
      -(invM[4] * tx + invM[5] * ty + invM[6] * tz + invM[7] * tw),
      -(invM[8] * tx + invM[9] * ty + invM[10] * tz + invM[11] * tw),
      -(invM[12] * tx + invM[13] * ty + invM[14] * tz + invM[15] * tw),
    ];
    // The map's own post inverse (the 3D descent's un-post stage one
    // dimension up), read off the LIFTED transform — a 3D post arrives as
    // post4 through the lift's w-identity embedding: P⁻¹(x) =
    // inv(post4.m)·x − inv(post4.m)·post4.t.
    const postLive =
      lifted[i].post4 !== undefined && !isIdentityAffine4(lifted[i].post4);
    const post = lifted[i].post4;
    const postInvM = postLive ? inverse4(post!.m) : null;
    const postInvT: Vec4 | null = postLive
      ? [
          -(
            postInvM![0] * post!.t[0] +
            postInvM![1] * post!.t[1] +
            postInvM![2] * post!.t[2] +
            postInvM![3] * post!.t[3]
          ),
          -(
            postInvM![4] * post!.t[0] +
            postInvM![5] * post!.t[1] +
            postInvM![6] * post!.t[2] +
            postInvM![7] * post!.t[3]
          ),
          -(
            postInvM![8] * post!.t[0] +
            postInvM![9] * post!.t[1] +
            postInvM![10] * post!.t[2] +
            postInvM![11] * post!.t[3]
          ),
          -(
            postInvM![12] * post!.t[0] +
            postInvM![13] * post!.t[1] +
            postInvM![14] * post!.t[2] +
            postInvM![15] * post!.t[3]
          ),
        ]
      : null;
    const postSigmaMin = postLive ? singularValues4(post!.m).min : 1;
    const sigmaMin = sigmas[i].min;
    // Pure-fold maps carry their fold family + weight into the descent's
    // branch expansion (3D's fold-branch sweep one dimension up);
    // plain affine maps get the inert defaults.
    const fold = pureFoldVariation(t);
    const foldKind: SurfaceFoldKind = !fold
      ? SURFACE_FOLD_NONE
      : fold.type === "boxfold"
        ? SURFACE_FOLD_BOXFOLD
        : fold.type === "spherefold"
          ? SURFACE_FOLD_SPHEREFOLD
          : SURFACE_FOLD_MANDELBOX;
    const invTNorm = Math.hypot(invT[0], invT[1], invT[2], invT[3]);
    maps.push({
      invM,
      invT,
      postInvM,
      postInvT,
      postSigmaMin,
      sigmaMin,
      baseIndex: i,
      ...(hasChaos ? { stateIndex: maps.length } : {}),
      ...surfaceRootOpacityOf(t),
      foldKind,
      foldInvW: fold ? 1 / fold.weight : 1,
      foldSigma: fold ? Math.abs(fold.weight) * sigmaMin : sigmaMin,
      foldRadii: surfaceFoldRadii(fold),
      // Reciprocal singular values: sigma(inv(M)) = 1/sigma(M), so the
      // smallest of the inverse is exactly one over the largest of the
      // forward map's OWN linear part — PRE-post when a post exists (the
      // stage-2 bound prices invM directly, the un-post already applied).
      // Origin-centered — this
      // module has no probe-fit ball, so the plain invT forms are exact.
      invMSigmaMin: postLive
        ? 1 / singularValues4(affine.m).max
        : 1 / sigmas[i].max,
      invTNorm,
      bnbDir:
        invTNorm > 0
          ? [
              (invM[0] * invT[0] +
                invM[4] * invT[1] +
                invM[8] * invT[2] +
                invM[12] * invT[3]) /
                invTNorm,
              (invM[1] * invT[0] +
                invM[5] * invT[1] +
                invM[9] * invT[2] +
                invM[13] * invT[3]) /
                invTNorm,
              (invM[2] * invT[0] +
                invM[6] * invT[1] +
                invM[10] * invT[2] +
                invM[14] * invT[3]) /
                invTNorm,
              (invM[3] * invT[0] +
                invM[7] * invT[1] +
                invM[11] * invT[2] +
                invM[15] * invT[3]) /
                invTNorm,
            ]
          : [0, 0, 0, 0],
    });
  });
  return maps;
}

/** A hybrid schedule's B maps as affine-only inverses, over the picker's
 * exact support. Null without a schedule. */
export function invertScheduleMaps4(
  schedule: HybridSchedule | null | undefined,
) {
  const preparedSchedule = prepareSchedule(schedule);
  let scheduleMaps: SurfaceDE4Map[] | null = null;
  let scheduleTransforms: Transform[] | null = null;
  if (preparedSchedule && schedule) {
    scheduleTransforms = dedupeScheduleTransforms(
      schedule.transforms.filter(
        (t) => !preparedSchedule.weighted || (t.weight ?? 1) > 0,
      ),
    );
    scheduleMaps = scheduleTransforms.map((t, i) => {
      const liftedB = toTransform4(t);
      const affine = composeAffine4(liftedB);
      const invM = inverse4(affine.m);
      const [tx, ty, tz, tw] = affine.t;
      const invT: Vec4 = [
        -(invM[0] * tx + invM[1] * ty + invM[2] * tz + invM[3] * tw),
        -(invM[4] * tx + invM[5] * ty + invM[6] * tz + invM[7] * tw),
        -(invM[8] * tx + invM[9] * ty + invM[10] * tz + invM[11] * tw),
        -(invM[12] * tx + invM[13] * ty + invM[14] * tz + invM[15] * tw),
      ];
      const sigmas = transformSigmas4({ ...liftedB, post4: undefined });
      return {
        invM,
        invT,
        // B is affine-only by the document rule and the post-word stage
        // applies B's composed affines with no post stage, so a stray post4
        // on a B entry is INERT — priced as absent, never as live geometry.
        postInvM: null,
        postInvT: null,
        postSigmaMin: 1,
        sigmaMin: sigmas.min,
        baseIndex: i,
        foldKind: SURFACE_FOLD_NONE,
        foldInvW: 1,
        foldSigma: sigmas.min,
        foldRadii: surfaceFoldRadii(null),
        invMSigmaMin: 1 / sigmas.max,
        // Disabled in B levels: the child bound changes with global depth.
        invTNorm: 0,
        bnbDir: [0, 0, 0, 0],
      } satisfies SurfaceDE4Map;
    });
  }
  return { preparedSchedule, scheduleMaps, scheduleTransforms };
}

/** The condensation set C0: one posed copy of every active emitter per
 * kaleidoscope sector. Emitters shade from the slots after the recursive
 * maps', once per base transform. */
export function prepareSurfaceCondensation4(
  transforms: readonly Transform[],
  lifted: readonly Transform4[],
  hasEmitter: boolean,
  recursiveMapCount: number,
  symmetry: SymmetryParams,
  order: number,
  condensationDepthBand: CondensationDepthBand | undefined,
) {
  let condensation: CondensationDE4 | undefined;
  const emitterBaseIndices: number[] = [];
  const emitterCopyBaseIndices: number[] = [];
  if (hasEmitter) {
    const emitters: CondensationEmitter4[] = [];
    const shadeIndices = new Map<number, number>();
    let nextShadeIndex = recursiveMapCount;
    for (let i = 0; i < transforms.length; i++) {
      if (isActive(transforms[i]) && transformHasEmitter(transforms[i])) {
        shadeIndices.set(i, nextShadeIndex++);
        emitterBaseIndices.push(i);
      }
    }
    for (let k = 0; k < order; k++) {
      const post =
        k === 0
          ? null
          : symmetryRotation4(
              symmetry.plane,
              (2 * Math.PI * k) / order,
              symmetry.twist ?? 0,
            );
      for (let i = 0; i < transforms.length; i++) {
        if (!isActive(transforms[i]) || !transformHasEmitter(transforms[i])) {
          continue;
        }
        const t = transforms[i];
        const affine = composeAffine4(lifted[i]);
        const baseInv = inverse4(affine.m);
        const [tx, ty, tz, tw] = affine.t;
        const invT: Vec4 = [
          -(
            baseInv[0] * tx +
            baseInv[1] * ty +
            baseInv[2] * tz +
            baseInv[3] * tw
          ),
          -(
            baseInv[4] * tx +
            baseInv[5] * ty +
            baseInv[6] * tz +
            baseInv[7] * tw
          ),
          -(
            baseInv[8] * tx +
            baseInv[9] * ty +
            baseInv[10] * tz +
            baseInv[11] * tw
          ),
          -(
            baseInv[12] * tx +
            baseInv[13] * ty +
            baseInv[14] * tz +
            baseInv[15] * tw
          ),
        ];
        let invM = baseInv;
        let center: Vec4 = [tx, ty, tz, tw];
        if (post !== null) {
          // inv(P·M) = inv(M)·P^T — STILL SOUND WITH POSTS: an emitter step
          // skips its transform's own post-affine (the emitter rule), so the
          // copy's forward map is the affine alone under the orthogonal
          // symmetry rotation, and the transpose shortcut stays exact here.
          invM = new Array<number>(16);
          for (let r = 0; r < 4; r++) {
            for (let c = 0; c < 4; c++) {
              let value = 0;
              for (let a = 0; a < 4; a++) {
                value += baseInv[r * 4 + a] * post[c * 4 + a];
              }
              invM[r * 4 + c] = value;
            }
          }
          center = [
            post[0] * tx + post[1] * ty + post[2] * tz + post[3] * tw,
            post[4] * tx + post[5] * ty + post[6] * tz + post[7] * tw,
            post[8] * tx + post[9] * ty + post[10] * tz + post[11] * tw,
            post[12] * tx + post[13] * ty + post[14] * tz + post[15] * tw,
          ];
        }
        // The emitter's sigmas price the map WITHOUT its post (the emitter
        // step skips it), so the pre-post linear part scales the SDF/ball.
        const emitterSigmas = singularValues4(affine.m);
        emitters.push({
          shape: t.emitter!,
          invM,
          invT,
          sigmaMin: emitterSigmas.min,
          center,
          radius: emitterSigmas.max * shapeBoundingRadius(t.emitter!),
          baseIndex: i,
          shadeIndex: shadeIndices.get(i)!,
          ...surfaceRootOpacityOf(transforms[i]),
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
export function prepareSurfaceLens4(
  finalTransform: Transform | null,
  boundingRadius: number,
) {
  // Final-transform lens, mirroring 3D's buildSurfaceDE lines 485-500: lift,
  // invert the composed 4x4, and derive invT with the same row-major
  // pattern as the per-map inversion above. The probe above never applies
  // this — it measures the RAW attractor, and the DE descends the raw
  // attractor and applies the lens to the query instead (see
  // estimateDistance4's prologue).
  let final: SurfaceDE4["final"] = null;
  let foldFinal: SurfaceDE4["foldFinal"] = null;
  let visibleBoundingRadius = boundingRadius;
  if (finalTransform) {
    const liftedFinal = toTransform4(finalTransform);
    const affine = composeAffine4(liftedFinal);
    const postLive =
      liftedFinal.post4 !== undefined && !isIdentityAffine4(liftedFinal.post4);
    const lensPost = liftedFinal.post4;
    const invM = inverse4(affine.m);
    const [tx, ty, tz, tw] = affine.t;
    const invT: Vec4 = [
      -(invM[0] * tx + invM[1] * ty + invM[2] * tz + invM[3] * tw),
      -(invM[4] * tx + invM[5] * ty + invM[6] * tz + invM[7] * tw),
      -(invM[8] * tx + invM[9] * ty + invM[10] * tz + invM[11] * tw),
      -(invM[12] * tx + invM[13] * ty + invM[14] * tz + invM[15] * tw),
    ];
    const stages = transformStageSigmas4(liftedFinal);
    const s = transformSigmas4(liftedFinal);
    const affineCenter: Vec4 = [tx, ty, tz, tw];
    const fold = pureFoldVariation(finalTransform);
    const swirl = pureSwirlFinal(finalTransform);
    const nonlinear = fold ?? swirl;
    if (nonlinear) {
      const kind: SurfaceLensKind = swirl
        ? SURFACE_LENS_SWIRL
        : nonlinear.type === "boxfold"
          ? SURFACE_FOLD_BOXFOLD
          : nonlinear.type === "spherefold"
            ? SURFACE_FOLD_SPHEREFOLD
            : SURFACE_FOLD_MANDELBOX;
      const radii = surfaceFoldRadii(nonlinear);
      // A fold lens's own post rides as its own factor (3D's rule one
      // dimension up) — the branch enumeration sits between P⁻¹ and the
      // affine inverse.
      const postInvM = postLive ? inverse4(lensPost!.m) : null;
      const postInvT: Vec4 | null = postLive
        ? [
            -(
              postInvM![0] * lensPost!.t[0] +
              postInvM![1] * lensPost!.t[1] +
              postInvM![2] * lensPost!.t[2] +
              postInvM![3] * lensPost!.t[3]
            ),
            -(
              postInvM![4] * lensPost!.t[0] +
              postInvM![5] * lensPost!.t[1] +
              postInvM![6] * lensPost!.t[2] +
              postInvM![7] * lensPost!.t[3]
            ),
            -(
              postInvM![8] * lensPost!.t[0] +
              postInvM![9] * lensPost!.t[1] +
              postInvM![10] * lensPost!.t[2] +
              postInvM![11] * lensPost!.t[3]
            ),
            -(
              postInvM![12] * lensPost!.t[0] +
              postInvM![13] * lensPost!.t[1] +
              postInvM![14] * lensPost!.t[2] +
              postInvM![15] * lensPost!.t[3]
            ),
          ]
        : null;
      foldFinal = {
        invM,
        invT,
        sigmaMin: transformSeparatedSigmas4(liftedFinal).min,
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
      // <= |y|² + 4·wall² — the axis COUNT (4, not 3D's 3: the boxfold
      // folds w like every spatial axis, variations4.ts). The spherefold's
      // clamp caps every branch's output at max(|y|, fR²/mR) (identity
      // keeps |y|, the shell inverts into (fR, fR²/mR], the inner region
      // tops out at (fR²/mR²)·mR = fR²/mR — all radial statements,
      // dimension-free); the mandelbox chains the two. At the classic
      // lengths those are the `+ 4` and the `2` that shipped.
      const preFoldR = swirl
        ? swirlPreRadius(affine.m, affine.t, stages.base.max, boundingRadius)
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
      const boxR = Math.sqrt(preFoldR * preFoldR + 4 * radii.wall * radii.wall);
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
      // An AFFINE lens's own post folds into the stored inverse exactly
      // (inv(P∘A) composed at build time), 3D's treatment one dimension up.
      if (postLive) {
        const pm = inverse4(lensPost!.m);
        const pt = lensPost!.t;
        const invPt: Vec4 = [
          -(pm[0] * pt[0] + pm[1] * pt[1] + pm[2] * pt[2] + pm[3] * pt[3]),
          -(pm[4] * pt[0] + pm[5] * pt[1] + pm[6] * pt[2] + pm[7] * pt[3]),
          -(pm[8] * pt[0] + pm[9] * pt[1] + pm[10] * pt[2] + pm[11] * pt[3]),
          -(pm[12] * pt[0] + pm[13] * pt[1] + pm[14] * pt[2] + pm[15] * pt[3]),
        ];
        // Composed linear part invM·pm; composed translation
        // invM·invPt + invT — the 3x3 compose's 4D form.
        const cm = new Array<number>(16);
        for (let r = 0; r < 4; r++) {
          for (let c = 0; c < 4; c++) {
            let value = 0;
            for (let a = 0; a < 4; a++) {
              value += invM[r * 4 + a] * pm[a * 4 + c];
            }
            cm[r * 4 + c] = value;
          }
        }
        final = {
          invM: cm,
          invT: [
            invM[0] * invPt[0] +
              invM[1] * invPt[1] +
              invM[2] * invPt[2] +
              invM[3] * invPt[3] +
              invT[0],
            invM[4] * invPt[0] +
              invM[5] * invPt[1] +
              invM[6] * invPt[2] +
              invM[7] * invPt[3] +
              invT[1],
            invM[8] * invPt[0] +
              invM[9] * invPt[1] +
              invM[10] * invPt[2] +
              invM[11] * invPt[3] +
              invT[2],
            invM[12] * invPt[0] +
              invM[13] * invPt[1] +
              invM[14] * invPt[2] +
              invM[15] * invPt[3] +
              invT[3],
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
              lensPost!.m[3] * affineCenter[3] +
              lensPost!.t[0],
            lensPost!.m[4] * affineCenter[0] +
              lensPost!.m[5] * affineCenter[1] +
              lensPost!.m[6] * affineCenter[2] +
              lensPost!.m[7] * affineCenter[3] +
              lensPost!.t[1],
            lensPost!.m[8] * affineCenter[0] +
              lensPost!.m[9] * affineCenter[1] +
              lensPost!.m[10] * affineCenter[2] +
              lensPost!.m[11] * affineCenter[3] +
              lensPost!.t[2],
            lensPost!.m[12] * affineCenter[0] +
              lensPost!.m[13] * affineCenter[1] +
              lensPost!.m[14] * affineCenter[2] +
              lensPost!.m[15] * affineCenter[3] +
              lensPost!.t[3],
          ] as Vec4)
        : affineCenter;
      visibleBoundingRadius =
        s.max * boundingRadius + Math.hypot(...visibleCenter);
    }
  }
  return { final, foldFinal, visibleBoundingRadius };
}

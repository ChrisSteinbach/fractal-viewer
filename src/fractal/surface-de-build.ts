import { composeAffine } from "./affine";
import { isFlatTransform, symmetryIsNonFlat } from "./affine4";
import {
  effectiveSymmetryOrder,
  prepareSchedule,
  systemHasChaos,
  transformHasEmitter,
} from "./chaos-game";
import type { CondensationDepthBand } from "./condensation-de";
import { evaluateSurfaceNativeCarriersRaw } from "./surface-de-carriers";
import type { SurfaceNativeCarrierContext } from "./surface-de-carriers";
import {
  boundSurfaceSystem,
  rootVisibleProbeIndices,
} from "./surface-de-bounds";
import {
  buildSurfaceChaosDE,
  invertScheduleMaps,
  invertSurfaceMaps,
  prepareSurfaceCondensation,
  prepareSurfaceLens,
} from "./surface-de-inverses";
import {
  CONFORMAL_RATIO,
  CONTRACTION_LIMIT,
  DEPTH_RESOLUTION,
  ESCAPE_FACTOR,
  MAX_DESCENT_DEPTH,
  NEAR_SINGULAR_SIGMA,
  NEAR_ZERO_FOLD_WEIGHT,
  NO_SYMMETRY,
  SURFACE_FOLD_BOXFOLD,
  SURFACE_FOLD_NONE,
} from "./surface-de-state";
import type {
  SurfaceDE,
  SurfaceDEBuildOptions,
  SurfaceEligibility,
  SurfaceEligibilityStatus,
} from "./surface-de-state";
import {
  condensationDeepBandRefusal,
  dedupeScheduleTransforms,
  emitterOnlySurfaceBandRefusal,
  emitterOnlySurfaceScheduleRefusal,
  exactFlam3Refusal,
  foldLipschitz,
  hasActiveVariations,
  isActive,
  pureFoldVariation,
  transformSeparatedSigmas,
  transformSigmas,
  transformStageSigmas,
} from "./surface-de-transforms";
import {
  SURFACE_NATIVE_CALIBRATION_SAMPLE_COUNT,
  calibrateSurfaceNativeCarriers,
} from "./surface-pattern";
import type { SurfaceNativeCarrierSample } from "./surface-pattern";
import {
  pureSwirlFinal,
  swirlPreRadius,
  swirlRadiusRefusal,
} from "./swirl-lens";
import type { HybridSchedule, SymmetryParams, Transform } from "./types";

/**
 * Eligibility and preparation of the 3D Surface estimator. The two sit
 * together because each needs the other: the builder refuses what the
 * analysis refuses, and the analysis builds a raw descriptor to price a
 * swirl lens's radius.
 *
 * "The module doc" in a comment here is the header of `surface-de.ts`.
 */

/**
 * Classify a system for the surface render mode: does a valid distance
 * estimator exist, and how fast can it be marched? Weight-0 maps are ignored
 * (they are never selected, so they add nothing to the attractor); the final
 * transform is held to invertibility but NOT contraction (it is a lens
 * applied once, not an iterated map). Symmetry never affects eligibility —
 * kaleidoscope copies are rotations of maps already analyzed.
 */
export function analyzeSurfaceSystem(
  transforms: Transform[],
  finalTransform: Transform | null = null,
  schedule: HybridSchedule | null = null,
  symmetry: SymmetryParams = NO_SYMMETRY,
  condensationDepthBand?: CondensationDepthBand,
): SurfaceEligibility {
  const reasons: string[] = [];
  const stageSigmas = transforms.map(transformStageSigmas);
  const sigmas = transforms.map((t) =>
    pureFoldVariation(t) ? transformSeparatedSigmas(t) : transformSigmas(t),
  );
  const active = transforms.filter(isActive);
  let anisotropy = 1;

  if (transforms.length === 0) {
    reasons.push("no transforms");
  } else if (active.length === 0) {
    reasons.push("every transform has weight 0");
  }

  // B's finite post-word moves A = C0 but never creates an A descendant.
  const bandRefusal = emitterOnlySurfaceBandRefusal(
    transforms,
    condensationDepthBand,
  );
  if (bandRefusal) reasons.push(bandRefusal);
  const deepBandRefusal = condensationDeepBandRefusal(
    transforms,
    symmetry,
    schedule,
    condensationDepthBand,
  );
  if (deepBandRefusal) reasons.push(deepBandRefusal);

  transforms.forEach((t, i) => {
    if (!isActive(t)) return;
    const label = `map ${i + 1}`;
    if (transformHasEmitter(t)) {
      // Surface consumes the emitter's SDF directly, so even an intersection
      // that has no point sampler remains a condensation shape here. Only
      // the full affine pose matters and the transform is not recursive.
      // The pose prices WITHOUT the post: an emitter step skips its
      // transform's own post-affine (chaos-game.ts's emitter rule), so the
      // post is inert geometry here — buildSurfaceDE's emitter balls price
      // the same stripped form.
      if (!isFlatTransform(t)) {
        reasons.push(`${label} extends into 4D`);
      }
      const emitterSig = transformSigmas({ ...t, post: undefined });
      if (emitterSig.min < NEAR_SINGULAR_SIGMA) {
        reasons.push(`${label} emitter is nearly flat (scale ≈ 0)`);
      }
      return;
    }
    // Pure-fold maps (exactly one active fold-family variation) descend via
    // the fold-branch sweep (module doc); every other active
    // variation list has no tractable inverse and gates the mode out.
    const fold = pureFoldVariation(t);
    if (!fold && hasActiveVariations(t)) {
      reasons.push(`${label} uses variations`);
      const clause = exactFlam3Refusal(label, t);
      if (clause) reasons.push(clause);
    }
    // The composite gate below cannot catch w ≈ 0 — a smaller weight only
    // ever helps contraction — but the descent divides by w. See
    // NEAR_ZERO_FOLD_WEIGHT.
    if (fold && Math.abs(fold.weight) < NEAR_ZERO_FOLD_WEIGHT) {
      reasons.push(`${label} fold weight ≈ 0`);
    }
    if (!isFlatTransform(t)) {
      reasons.push(`${label} extends into 4D`);
    }
    const s = sigmas[i];
    const stageMin = Math.min(
      stageSigmas[i].base.min,
      stageSigmas[i].post?.min ?? Infinity,
    );
    // A pure-fold map iterates w·V(Mp + t), so contraction is gated on the
    // composite Lipschitz bound |w|·L_V·sigma_max — the affine part alone
    // may even expand when the fold weight compensates. Invertibility
    // (near-flat) stays on M: every fold branch descends through inv(M).
    const lip = fold ? foldLipschitz(fold) * s.max : s.max;
    if (stageMin < NEAR_SINGULAR_SIGMA) {
      reasons.push(`${label} is nearly flat (scale ≈ 0)`);
    } else if (lip >= CONTRACTION_LIMIT) {
      reasons.push(`${label} does not contract`);
    } else {
      anisotropy = Math.max(anisotropy, s.max / s.min);
    }
  });

  if (finalTransform) {
    if (transformHasEmitter(finalTransform)) {
      reasons.push("final transform has a shape emitter");
    }
    // A pure-fold or supported swirl FINAL is eligible: the lens applies
    // ONCE to the query, so its inverse expands into one round of branch root
    // descents — {@link descendLens} — with no contraction requirement (an
    // un-iterated map needs none, exactly like the affine lens). Blended
    // final variation lists stay out for the iterated maps' reason: a
    // weighted sum has no branch decomposition.
    const foldFinal = pureFoldVariation(finalTransform);
    const swirlFinal = pureSwirlFinal(finalTransform);
    const nonlinearFinal = foldFinal ?? swirlFinal;
    if (!nonlinearFinal && hasActiveVariations(finalTransform)) {
      reasons.push("final transform uses variations");
      const clause = exactFlam3Refusal("final transform", finalTransform);
      if (clause) reasons.push(clause);
    }
    // The lens has no contraction gate at all, so the weight floor is the
    // ONLY thing standing between a hand-edited w ≈ 0 and descendLens's
    // 1/w (see NEAR_ZERO_FOLD_WEIGHT).
    if (
      nonlinearFinal &&
      Math.abs(nonlinearFinal.weight) < NEAR_ZERO_FOLD_WEIGHT
    ) {
      reasons.push(
        `final transform ${swirlFinal ? "swirl" : "fold"} weight ≈ 0`,
      );
    }
    if (!isFlatTransform(finalTransform)) {
      reasons.push("final transform extends into 4D");
    }
    const stages = transformStageSigmas(finalTransform);
    const s = nonlinearFinal
      ? transformSeparatedSigmas(finalTransform)
      : transformSigmas(finalTransform);
    const stageMin = Math.min(stages.base.min, stages.post?.min ?? Infinity);
    if (stageMin < NEAR_SINGULAR_SIGMA) {
      reasons.push("final transform is nearly flat (scale ≈ 0)");
    } else {
      anisotropy = Math.max(anisotropy, s.max / s.min);
    }
  }

  const preparedSchedule = prepareSchedule(schedule);
  const scheduleRefusal = emitterOnlySurfaceScheduleRefusal(
    transforms,
    schedule,
  );
  if (scheduleRefusal) reasons.push(scheduleRefusal);
  if (preparedSchedule) {
    const supported = dedupeScheduleTransforms(
      schedule!.transforms.filter(
        (t) => !preparedSchedule.weighted || (t.weight ?? 1) > 0,
      ),
    );
    supported.forEach((t, i) => {
      const label = `schedule map ${i + 1}`;
      if (!isFlatTransform(t)) {
        reasons.push(`${label} extends into 4D`);
      }
      // B is affine-only and its authored post is stripped by
      // prepareSchedule, so price the same stripped map the engine applies.
      const s = transformSigmas({ ...t, post: undefined });
      if (s.min < NEAR_SINGULAR_SIGMA) {
        reasons.push(`${label} is nearly flat (scale ≈ 0)`);
      } else {
        // B is finite, so it has no contraction gate; anisotropy still
        // determines the conservative world-space march factor.
        anisotropy = Math.max(anisotropy, s.max / s.min);
      }
    });
  }

  // The qualification cap belongs to the SAME raw ball the actual descent
  // uses, including symmetry and schedule. A raw build has no final lens,
  // so its own analysis never re-enters this branch.
  if (
    reasons.length === 0 &&
    finalTransform &&
    pureSwirlFinal(finalTransform) &&
    !symmetryIsNonFlat(symmetry)
  ) {
    const raw = buildSurfaceDE(transforms, null, symmetry, { schedule });
    const affine = composeAffine(finalTransform);
    const radius = swirlPreRadius(
      affine.m,
      affine.t,
      transformStageSigmas(finalTransform).base.max,
      raw.boundingRadius,
      raw.boundCenter,
    );
    const refusal = swirlRadiusRefusal(radius);
    if (refusal) reasons.push(refusal);
  }

  const status: SurfaceEligibilityStatus =
    reasons.length > 0
      ? "ineligible"
      : anisotropy <= CONFORMAL_RATIO
        ? "eligible"
        : "degraded";
  const stepScale =
    status === "eligible"
      ? 1
      : Math.min(0.9, Math.max(0.55, 0.95 / anisotropy));
  return { status, reasons, anisotropy, stepScale, sigmas };
}

/**
 * Precompute the {@link SurfaceDE} for a system: analytically inverted BASE
 * maps, the kaleidoscope the descent sweeps around them (same
 * `effectiveSymmetryOrder` clamp against the FULL transform list
 * `prepareChaosGame` applies, so the swept set is the plotted set),
 * per-map `sigma_min`, a probed bounding radius, and the pre-inverted
 * final-transform lens.
 *
 * Throws when the system is ineligible ({@link analyzeSurfaceSystem}) — the
 * app gates on the analysis first, so reaching the throw is a bug.
 */
export function buildSurfaceDE(
  transforms: Transform[],
  finalTransform: Transform | null = null,
  symmetry: SymmetryParams = NO_SYMMETRY,
  options: SurfaceDEBuildOptions = {},
): SurfaceDE {
  const analysis = analyzeSurfaceSystem(
    transforms,
    finalTransform,
    options.schedule,
    symmetry,
    options.condensationDepthBand,
  );
  if (analysis.status === "ineligible") {
    throw new Error(
      `system has no surface distance estimator: ${analysis.reasons.join("; ")}`,
    );
  }
  // A w-plane (or a twist) makes the SYSTEM 4D — `affine4.ts`'s
  // `symmetryIsNonFlat` — so it routes to `surface-de-4d.ts`, never here.
  // Loud, like the over-cap map count the material refuses: reaching this
  // 3D builder with a 4D kaleidoscope is a routing bug, not a degrade.
  if (symmetryIsNonFlat(symmetry)) {
    throw new Error(
      `surface-de: a 4D kaleidoscope (plane "${symmetry.plane}", twist ` +
        `${symmetry.twist ?? 0}) has no 3D descent — route to the 4D tracer`,
    );
  }

  const hasEmitter = transforms.some(
    (transform) => isActive(transform) && transformHasEmitter(transform),
  );
  const hasChaos = systemHasChaos(transforms);
  const maps = invertSurfaceMaps(transforms, analysis.sigmas, hasChaos);

  const { preparedSchedule, scheduleMaps, scheduleTransforms } =
    invertScheduleMaps(options.schedule);

  // Sector count mirroring prepareChaosGame: the effective order is clamped
  // against the FULL list length (weight-0 slots included), so the swept set
  // is the plotted set. `blend` is deliberately not read — it fades copy
  // WEIGHTS, never geometry, and the expansion this replaces ignored it too
  // (module doc, BLEND).
  const order = effectiveSymmetryOrder(symmetry.order, transforms.length);
  const step = (2 * Math.PI) / order;

  const { condensation, emitterBaseIndices, emitterCopyBaseIndices } =
    prepareSurfaceCondensation(
      transforms,
      hasEmitter,
      maps.length,
      symmetry,
      order,
      step,
      options.condensationDepthBand,
    );

  const chaos = buildSurfaceChaosDE(
    transforms,
    maps.map((map) => map.baseIndex),
    emitterBaseIndices,
    emitterCopyBaseIndices,
    symmetry,
  );

  const {
    probe,
    boundingRadius,
    boundCenter,
    aBoundCenter,
    scheduleDE,
    enclosure,
  } = boundSurfaceSystem({
    transforms,
    symmetry,
    order,
    step,
    sigmas: analysis.sigmas,
    condensation,
    chaos,
    maps,
    schedule: options.schedule,
    preparedSchedule,
    scheduleMaps,
    scheduleTransforms,
    enclosureCenter: options.enclosureCenter,
  });

  // Stage-2 bound data, centered on that fitted ball: the skips must
  // lower-bound `|invM·pre + invT − boundCenter|`, i.e. the sigma and
  // directional forms with `t' = invT − boundCenter`. With the origin
  // center this computes the plain `invT` forms exactly.
  for (const m of maps) {
    const tpx = m.invT[0] - aBoundCenter[0];
    const tpy = m.invT[1] - aBoundCenter[1];
    const tpz = m.invT[2] - aBoundCenter[2];
    const tn = Math.hypot(tpx, tpy, tpz);
    m.invTNorm = tn;
    m.bnbDir =
      tn > 0
        ? [
            (m.invM[0] * tpx + m.invM[3] * tpy + m.invM[6] * tpz) / tn,
            (m.invM[1] * tpx + m.invM[4] * tpy + m.invM[7] * tpz) / tn,
            (m.invM[2] * tpx + m.invM[5] * tpy + m.invM[8] * tpz) / tn,
          ]
        : [0, 0, 0];
  }

  // Depth cap from the SLOWEST contraction: the largest per-level shrink
  // factor bounds how many levels matter before features drop below
  // resolution (ceiling: see MAX_DESCENT_DEPTH's sizing note). For
  // fold maps the slowest certified branch is |w|·L_V·sigma_min — the
  // spherefold's ×4 branches shrink features slowest — and eligibility
  // keeps even that below CONTRACTION_LIMIT.
  const slowest = maps.reduce((acc, b) => {
    const factor =
      b.foldKind === SURFACE_FOLD_NONE
        ? b.sigmaMin
        : b.foldKind === SURFACE_FOLD_BOXFOLD
          ? b.foldSigma
          : b.foldSigma * b.foldRadii.innerSigma;
    return Math.max(acc, factor);
  }, 0);
  const aMaxDepth = Math.max(
    8,
    Math.ceil(Math.log(DEPTH_RESOLUTION) / Math.log(slowest)),
  );
  const maxDepth = Math.min(
    MAX_DESCENT_DEPTH,
    aMaxDepth + (scheduleDE?.depth ?? 0),
  );

  // Camera-independent native-trap calibration from exactly 256 evenly
  // strided points of the EXISTING seeded 8192-point RAW probe. 8192 / 256
  // is exactly 32, so the pilot reads point indices 0, 32, ..., 8160 without
  // running another chaos game or consulting the final lens below.
  const nativeCarrierContext: SurfaceNativeCarrierContext = {
    maps,
    ...(chaos ? { chaos } : {}),
    ...(scheduleDE ? { schedule: scheduleDE } : {}),
    symmetry: {
      order,
      plane: symmetry.plane,
      stepCos: Math.cos(step),
      stepSin: Math.sin(step),
    },
    boundingRadius,
    boundCenter,
    escapeRadius: ESCAPE_FACTOR * boundingRadius,
    maxDepth,
  };
  const nativeSampleCount = options.boundsOnly
    ? 0
    : SURFACE_NATIVE_CALIBRATION_SAMPLE_COUNT;
  const nativeCarrierSamples = new Array<SurfaceNativeCarrierSample>(
    nativeSampleCount,
  );
  // One evenly strided sample per calibration slot from whatever cloud the
  // bounds build settled on (a merged multi-window cloud keeps the stride
  // integral: every window is PROBE_POINTS, itself a whole multiple).
  const nativeProbeStride = Math.max(
    1,
    Math.floor(
      probe.positions.length / 3 / SURFACE_NATIVE_CALIBRATION_SAMPLE_COUNT,
    ),
  );
  const nativeVisible = rootVisibleProbeIndices(
    transforms,
    probe.transformIndices,
    probe.count,
  );
  for (let sample = 0; sample < nativeSampleCount; sample++) {
    const offset =
      (nativeVisible === null
        ? sample * nativeProbeStride
        : nativeVisible[
            Math.floor((sample * nativeVisible.length) / nativeSampleCount)
          ]) * 3;
    nativeCarrierSamples[sample] = evaluateSurfaceNativeCarriersRaw(
      nativeCarrierContext,
      probe.positions[offset],
      probe.positions[offset + 1],
      probe.positions[offset + 2],
    );
  }
  const patternCalibration =
    calibrateSurfaceNativeCarriers(nativeCarrierSamples);

  const { final, foldFinal, visibleBoundingRadius } = prepareSurfaceLens(
    finalTransform,
    boundingRadius,
    boundCenter,
  );

  return {
    maps,
    ...(chaos ? { chaos } : {}),
    ...(scheduleDE ? { schedule: scheduleDE } : {}),
    ...(condensation ? { condensation } : {}),
    symmetry: {
      order,
      plane: symmetry.plane,
      // Exact at order 1 (cos 2pi = 1, sin 2pi = 0 only up to rounding), so
      // the descent's order-1 short circuit is what actually guarantees
      // bit-identical non-kaleidoscope behavior, not these two numbers.
      stepCos: Math.cos(step),
      stepSin: Math.sin(step),
    },
    boundingRadius,
    boundCenter,
    ...(enclosure ? { enclosure } : {}),
    visibleBoundingRadius,
    patternCalibration,
    escapeRadius: ESCAPE_FACTOR * boundingRadius,
    maxDepth,
    slowestSigma: slowest,
    beamWidth: 4,
    stepScale: analysis.stepScale,
    final,
    foldFinal,
  };
}

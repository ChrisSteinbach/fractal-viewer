import { composeAffine4, symmetryRotation4, toTransform4 } from "./affine4";
import {
  effectiveSymmetryOrder,
  prepareSchedule,
  systemHasChaos,
  transformHasEmitter,
} from "./chaos-game";
import type { CondensationDepthBand } from "./condensation-de";
import { surfaceNativeCarriers4Raw } from "./surface-de-carriers-4d";
import type { SurfaceNativeCarrierFrame4 } from "./surface-de-carriers-4d";
import { rootVisibleProbeIndices } from "./surface-de-bounds";
import {
  boundSurfaceSystem4,
  visibleRadiusBand4,
} from "./surface-de-bounds-4d";
import { buildSurfaceChaosDE } from "./surface-de-inverses";
import {
  invertScheduleMaps4,
  invertSurfaceMaps4,
  prepareSurfaceCondensation4,
  prepareSurfaceLens4,
} from "./surface-de-inverses-4d";
import {
  CONFORMAL_RATIO,
  CONTRACTION_LIMIT,
  DEPTH_RESOLUTION,
  ESCAPE_FACTOR,
  MAX_DESCENT_DEPTH,
  NEAR_SINGULAR_SIGMA,
  NEAR_ZERO_FOLD_WEIGHT,
  PROBE_POINTS,
  SURFACE_FOLD_BOXFOLD,
  SURFACE_FOLD_NONE,
} from "./surface-de-state";
import type { SurfaceEligibilityStatus } from "./surface-de-state";
import { NO_SYMMETRY4 } from "./surface-de-state-4d";
import type {
  SurfaceDE4,
  SurfaceDE4BuildOptions,
  SurfaceEligibility4,
  SurfaceNativeCarriers4,
} from "./surface-de-state-4d";
import {
  condensationDeepBandRefusal,
  dedupeScheduleTransforms,
  emitterOnlySurfaceBandRefusal,
  emitterOnlySurfaceScheduleRefusal,
  pureFoldVariation,
} from "./surface-de-transforms";
import {
  exactFlam3Refusal4,
  foldLipschitz,
  hasActiveVariations,
  isActive,
  transformSeparatedSigmas4,
  transformSigmas4,
  transformStageSigmas4,
  transpose4,
} from "./surface-de-transforms-4d";
import {
  SURFACE_NATIVE_CALIBRATION_SAMPLE_COUNT,
  calibrateSurfaceNativeCarriers,
} from "./surface-pattern";
import {
  pureSwirlFinal,
  swirlPreRadius,
  swirlRadiusRefusal,
} from "./swirl-lens";
import type { HybridSchedule, SymmetryParams, Transform } from "./types";

/**
 * Eligibility and preparation of the 4D Surface estimator, paired for the
 * reason `surface-de-build.ts` gives: the analysis builds a raw
 * descriptor to price a swirl lens's radius.
 *
 * "The module doc" in a comment here is the header of `surface-de-4d.ts`.
 */

/**
 * Classify a system for a 4D surface render mode. Mirrors 3D's
 * `analyzeSurfaceSystem` — the pure-fold base-map carve-out and the pure-fold
 * FINAL included (exactly one active fold-family variation is admitted per
 * map with the composite `|w|·L_V·sigma_max` contraction bound and the
 * NEAR_ZERO_FOLD_WEIGHT floor; blends refuse; the fold FINAL needs only the
 * weight floor) — with two deliberate differences: every transform is lifted
 * with `toTransform4` before its sigmas are measured (so a map's `w`
 * extension is what gets checked for contraction, not ignored — fold maps
 * included: their composite bound prices the lifted sigma), and there is no
 * `isFlatTransform` gate — a system extending into 4D is the entire point of
 * this module, not a disqualifier. Weight-0 maps are still ignored (never
 * selected, so they add nothing to the attractor). Symmetry never affects
 * eligibility — kaleidoscope copies are rotations of maps already analyzed
 * (the 3D `analyzeSurfaceSystem` stance, twist included: a double rotation is
 * still an isometry).
 *
 * The optional `finalTransform` mirrors 3D's final-transform gate (blended
 * variations disqualify, near-zero scale disqualifies, anisotropy folds into
 * the reported worst case) with the SAME 4D-specific carve-out as the
 * per-map loop above: no `isFlatTransform` gate and no "extends into 4D"
 * reason for the final transform either — lifting the visible set out of
 * the `w = 0` slice via the final transform is exactly this module's point,
 * not a disqualifier.
 *
 * Eligibility says nothing about SLAB queries: the `halfExtent` is
 * VIEW state, not a system property, so the segment-soundness rule lives on
 * the built DE instead ({@link slabExact4} — boxfold-only fold sets keep
 * the slab, spherefold/mandelbox refuse it at the estimator entries).
 */
export function analyzeSurfaceSystem4(
  transforms: Transform[],
  finalTransform: Transform | null = null,
  schedule: HybridSchedule | null = null,
  symmetry: SymmetryParams = NO_SYMMETRY4,
  condensationDepthBand?: CondensationDepthBand,
): SurfaceEligibility4 {
  const reasons: string[] = [];
  const liftedTransforms = transforms.map(toTransform4);
  const stageSigmas = liftedTransforms.map(transformStageSigmas4);
  const sigmas = transforms.map((t, i) =>
    pureFoldVariation(t)
      ? transformSeparatedSigmas4(liftedTransforms[i])
      : transformSigmas4(liftedTransforms[i]),
  );
  const active = transforms.filter(isActive);
  let anisotropy = 1;

  if (transforms.length === 0) {
    reasons.push("no transforms");
  } else if (active.length === 0) {
    reasons.push("every transform has weight 0");
  }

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
      // Surface consumes the emitter's SDF directly, so an intersection is
      // still a condensation shape even though point modes cannot sample it.
      // The reset event uses the lifted affine only and is not iterated.
      // The pose prices WITHOUT the post (the emitter step skips it — the
      // 3D gate's own rule one dimension up).
      const emitterSig = transformSigmas4({
        ...toTransform4(t),
        post4: undefined,
      });
      if (emitterSig.min < NEAR_SINGULAR_SIGMA) {
        reasons.push(`${label} emitter is nearly flat (scale ≈ 0)`);
      }
      return;
    }
    // Pure-fold maps (exactly one active fold-family variation) descend via
    // the fold-branch sweep (3D's carve-out one dimension
    // up); every other active variation list has no tractable inverse and
    // gates the mode out.
    const fold = pureFoldVariation(t);
    if (!fold && hasActiveVariations(t)) {
      reasons.push(`${label} uses variations`);
      const clause = exactFlam3Refusal4(label, t);
      if (clause) reasons.push(clause);
    }
    // The composite gate below cannot catch w ≈ 0 — a smaller weight only
    // ever helps contraction — but the descent divides by w. See
    // NEAR_ZERO_FOLD_WEIGHT (surface-de.ts).
    if (fold && Math.abs(fold.weight) < NEAR_ZERO_FOLD_WEIGHT) {
      reasons.push(`${label} fold weight ≈ 0`);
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
    // The sigmas here are the LIFTED map's, so a `w` extension is priced
    // into the same composite exactly as it is into the affine-only gate.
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
    // A pure-fold or supported swirl FINAL is eligible (3D's lens one
    // dimension up): the lens applies ONCE, so its inverse expands into a round of
    // branch root descents with no contraction requirement (an un-iterated
    // map needs none, exactly like the affine lens). Blended final variation
    // lists stay out for the iterated maps' reason: a weighted sum has no
    // branch decomposition.
    const foldFinal = pureFoldVariation(finalTransform);
    const swirlFinal = pureSwirlFinal(finalTransform);
    const nonlinearFinal = foldFinal ?? swirlFinal;
    if (!nonlinearFinal && hasActiveVariations(finalTransform)) {
      reasons.push("final transform uses variations");
      const clause = exactFlam3Refusal4("final transform", finalTransform);
      if (clause) reasons.push(clause);
    }
    // The lens has no contraction gate at all, so the weight floor is the
    // ONLY thing standing between a hand-edited w ≈ 0 and the lens's 1/w
    // (see NEAR_ZERO_FOLD_WEIGHT).
    if (
      nonlinearFinal &&
      Math.abs(nonlinearFinal.weight) < NEAR_ZERO_FOLD_WEIGHT
    ) {
      reasons.push(
        `final transform ${swirlFinal ? "swirl" : "fold"} weight ≈ 0`,
      );
    }
    // Unlike the per-map loop's isFlatTransform check in 3D's
    // analyzeSurfaceSystem, there is no isFlatTransform gate and no "extends
    // into 4D" reason for the final transform here: a final transform
    // extending into 4D is fine — that is this module's entire point.
    const liftedFinal = toTransform4(finalTransform);
    const stages = transformStageSigmas4(liftedFinal);
    const s = nonlinearFinal
      ? transformSeparatedSigmas4(liftedFinal)
      : transformSigmas4(liftedFinal);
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
      // B is affine-only and prepareSchedule strips its post stage.
      const s = transformSigmas4({ ...toTransform4(t), post4: undefined });
      if (s.min < NEAR_SINGULAR_SIGMA) {
        reasons.push(`schedule map ${i + 1} is nearly flat (scale ≈ 0)`);
      } else {
        anisotropy = Math.max(anisotropy, s.max / s.min);
      }
    });
  }

  // Qualify against exactly the raw origin ball the 4D descent uses.
  // No final lens reaches the nested raw build, so this does not recurse.
  if (
    reasons.length === 0 &&
    finalTransform &&
    pureSwirlFinal(finalTransform)
  ) {
    const raw = buildSurfaceDE4(transforms, null, symmetry, { schedule });
    const liftedFinal = toTransform4(finalTransform);
    const affine = composeAffine4(liftedFinal);
    const radius = swirlPreRadius(
      affine.m,
      affine.t,
      transformStageSigmas4(liftedFinal).base.max,
      raw.boundingRadius,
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
 * Precompute the {@link SurfaceDE4} for a system: every active map lifted
 * (`toTransform4`) and analytically inverted, the kaleidoscope the descent
 * sweeps around them (same `effectiveSymmetryOrder` clamp against the FULL
 * transform list `prepareChaosGame4` applies, so the swept set is the
 * plotted set), a probed bounding-hypersphere radius, a depth cap
 * sized off the slowest contraction, and the pre-inverted final-transform
 * lens. Mirrors 3D's `buildSurfaceDE`; every plane (w-planes included) and
 * any twist is admissible here — this module is exactly where 3D's
 * `symmetryIsNonFlat` throw routes them.
 *
 * Throws when the system is ineligible ({@link analyzeSurfaceSystem4}) — the
 * app would gate on the analysis first, so reaching the throw is a bug.
 */
export function buildSurfaceDE4(
  transforms: Transform[],
  finalTransform: Transform | null = null,
  symmetry: SymmetryParams = NO_SYMMETRY4,
  options: SurfaceDE4BuildOptions = {},
): SurfaceDE4 {
  const analysis = analyzeSurfaceSystem4(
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

  // Lift every transform once, up front: the probe below needs the FULL
  // list (weight-0 slots included, so they occupy the right slot even
  // though they are never drawn), and the per-map inversion loop needs the
  // same lift.
  const lifted = transforms.map(toTransform4);
  const hasEmitter = transforms.some(
    (transform) => isActive(transform) && transformHasEmitter(transform),
  );
  const hasChaos = systemHasChaos(transforms);

  const maps = invertSurfaceMaps4(
    transforms,
    lifted,
    analysis.sigmas,
    hasChaos,
  );

  const { preparedSchedule, scheduleMaps, scheduleTransforms } =
    invertScheduleMaps4(options.schedule);

  // Sector count mirroring prepareChaosGame4: the effective order is clamped
  // against the FULL list length (weight-0 slots included), so the swept set
  // is the plotted set. `blend` is deliberately not read — it fades copy
  // WEIGHTS, never geometry, exactly the 3D module doc's BLEND rule (the
  // probe below still receives it, so a faded copy shifts the sampled
  // extent there just as it always shifted the plotted one).
  const order = effectiveSymmetryOrder(symmetry.order, transforms.length);
  // The BACKWARD one-step generator: build the FORWARD step with the exact
  // symmetryRotation4 call prepareChaosGame4 rotates copy 1 by (k = 1 — the
  // PLANE_SIGN convention lives inside that call, so reusing it is how this
  // module stays out of the sign trap), then transpose it: the generator is
  // orthogonal (block-diagonal over the plane and its complement), so the
  // transpose is the exact inverse, bit-derived from the same entries —
  // never a numerically composed g^(order-1).
  const stepBack = transpose4(
    symmetryRotation4(
      symmetry.plane,
      (2 * Math.PI) / order,
      symmetry.twist ?? 0,
    ),
  );

  const { condensation, emitterBaseIndices, emitterCopyBaseIndices } =
    prepareSurfaceCondensation4(
      transforms,
      lifted,
      hasEmitter,
      maps.length,
      symmetry,
      order,
      options.condensationDepthBand,
    );

  const chaos = buildSurfaceChaosDE(
    transforms,
    maps.map((map) => map.baseIndex),
    emitterBaseIndices,
    emitterCopyBaseIndices,
    symmetry,
  );

  const { probe, boundingRadius, scheduleDE } = boundSurfaceSystem4({
    transforms,
    lifted,
    symmetry,
    order,
    sigmas: analysis.sigmas,
    condensation,
    chaos,
    maps,
    schedule: options.schedule,
    preparedSchedule,
    scheduleMaps,
    scheduleTransforms,
  });

  // Depth cap from the SLOWEST contraction, identical formula to 3D
  // (ceiling: see MAX_DESCENT_DEPTH's sizing note — doubleRotation
  // is the preset the old 48 ceiling clamped into a solid core ball). For
  // fold maps the slowest certified branch is |w|·L_V·sigma_min — the
  // spherefold's ×4 branches shrink features slowest — and eligibility
  // keeps even that below CONTRACTION_LIMIT.
  const slowest = maps.reduce((acc, map) => {
    const factor =
      map.foldKind === SURFACE_FOLD_NONE
        ? map.sigmaMin
        : map.foldKind === SURFACE_FOLD_BOXFOLD
          ? map.foldSigma
          : map.foldSigma * map.foldRadii.innerSigma;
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

  // Native pattern calibration samples the RAW attractor in its production
  // carrier frame: origin-centred radius, no view rotor/slice, and no final
  // lens. The seeded probe is already paid for by the DE build; take exactly
  // 256 evenly-strided entries rather than launching another orbit or
  // letting camera coverage bias the span. A coverage-merged cloud is a
  // whole number of PROBE_POINTS windows, so the stride stays integral.
  const patternSamples: SurfaceNativeCarriers4[] = [];
  const patternStride = probe.count / SURFACE_NATIVE_CALIBRATION_SAMPLE_COUNT;
  if (
    !Number.isInteger(patternStride) ||
    patternStride < 1 ||
    probe.count % PROBE_POINTS !== 0
  ) {
    throw new Error(
      "surface-de-4d: native calibration requires the complete evenly-divisible raw probe",
    );
  }
  const carrierFrame: SurfaceNativeCarrierFrame4 = {
    maps,
    ...(chaos ? { chaos } : {}),
    ...(scheduleDE ? { schedule: scheduleDE } : {}),
    symmetry: { order, stepBack },
    boundingRadius,
    escapeRadius: ESCAPE_FACTOR * boundingRadius,
    maxDepth,
  };
  const patternSampleCount = options.boundsOnly
    ? 0
    : SURFACE_NATIVE_CALIBRATION_SAMPLE_COUNT;
  const patternVisible = rootVisibleProbeIndices(
    transforms,
    probe.transformIndices,
    probe.count,
  );
  for (let i = 0; i < patternSampleCount; i++) {
    const at =
      patternVisible === null
        ? i * patternStride
        : patternVisible[
            Math.floor((i * patternVisible.length) / patternSampleCount)
          ];
    patternSamples.push(
      surfaceNativeCarriers4Raw(carrierFrame, [
        probe.positions[at * 3],
        probe.positions[at * 3 + 1],
        probe.positions[at * 3 + 2],
        probe.w[at],
      ]),
    );
  }
  const patternCalibration = calibrateSurfaceNativeCarriers(patternSamples);

  const { final, foldFinal, visibleBoundingRadius } = prepareSurfaceLens4(
    finalTransform,
    boundingRadius,
  );

  const radiusBand = visibleRadiusBand4(
    lifted,
    finalTransform,
    symmetry,
    options.schedule,
    probe,
  );

  return {
    maps,
    ...(chaos ? { chaos } : {}),
    ...(scheduleDE ? { schedule: scheduleDE } : {}),
    ...(condensation ? { condensation } : {}),
    symmetry: { order, stepBack },
    boundingRadius,
    visibleBoundingRadius,
    radiusBand,
    escapeRadius: ESCAPE_FACTOR * boundingRadius,
    patternCalibration,
    maxDepth,
    slowestSigma: slowest,
    beamWidth: 4,
    stepScale: analysis.stepScale,
    final,
    foldFinal,
  };
}

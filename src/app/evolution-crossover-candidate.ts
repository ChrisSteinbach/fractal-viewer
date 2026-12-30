/** Strict exact-document candidate gate layered over evolution-crossover.ts. */
import { mulberry32, type Rng } from "../fractal/rng";
import {
  evaluateEvolutionCandidateQuality,
  judgeEvolutionChild,
  type EvolutionCandidateQuality,
  type EvolutionChildRefusal,
} from "./evolution-candidate";
import type { ImmutableSceneSnapshot } from "./scene-snapshot";
import {
  CROSSOVER_ALGORITHM_VERSION,
  createEvolutionCrossoverAttempt,
  evolutionCrossoverStreamSeed,
  prepareEvolutionCrossover,
  type EvolutionCrossoverAttempt,
  type EvolutionCrossoverCoordinates,
  type EvolutionCrossoverParentInput,
  type EvolutionCrossoverPairingKind,
  type EvolutionCrossoverPreflightOptions,
  type EvolutionCrossoverRefusal,
  type EvolutionTopologyV1,
  type PreparedEvolutionCrossover,
} from "./evolution-crossover";
import type { SceneContentDigest } from "./evolution-identity";
import {
  evaluateEvolutionSurfaceAdmission,
  type EvolutionSurfaceAdmission,
} from "./evolution-surface-constraint";
import type { SurfaceEligibilityResult } from "./surface-eligibility-types";
import type { CustomMeshAssetId } from "../fractal/mesh-asset";

/** Fixed reproduction budget, not a caller preference. */
export const CROSSOVER_MAX_ATTEMPTS = 8 as const;

export interface EvolutionCrossoverCandidateRequest {
  readonly algorithmVersion: typeof CROSSOVER_ALGORITHM_VERSION;
  readonly nodeSeed: number;
  readonly childOrdinal: number;
  readonly surfaceRequired: boolean;
}

/** Exact JSON-shaped neutral Surface result retained in lineage provenance. */
export type EvolutionCrossoverProfileSurfaceEligibility = Readonly<{
  status: SurfaceEligibilityResult["status"];
  note: string | null;
  kind: SurfaceEligibilityResult["kind"];
  recovery?: SurfaceEligibilityResult["recovery"];
}>;

export interface EvolutionCrossoverProfileV1 {
  readonly algorithmVersion: typeof CROSSOVER_ALGORITHM_VERSION;
  readonly primaryContentDigest: SceneContentDigest;
  readonly secondaryContentDigest: SceneContentDigest;
  readonly nodeSeed: number;
  readonly childOrdinal: number;
  readonly acceptedAttempt: number;
  readonly pairingKind: EvolutionCrossoverPairingKind;
  readonly topologyToken: string;
  readonly topologySlotKeys: readonly string[];
  readonly qualityProbeVersion: number;
  readonly qualityScores: readonly [number, number];
  readonly surfaceRequired: boolean;
  readonly surfaceEligibility: EvolutionCrossoverProfileSurfaceEligibility | null;
}

export interface EvolutionCrossoverCandidate {
  readonly snapshot: ImmutableSceneSnapshot;
  readonly topology: EvolutionTopologyV1;
  readonly resourceIds: readonly CustomMeshAssetId[];
  readonly quality: EvolutionCandidateQuality;
  readonly surfaceEligibility: EvolutionCrossoverProfileSurfaceEligibility | null;
  readonly profile: EvolutionCrossoverProfileV1;
}

export type EvolutionCrossoverAttemptFailure =
  | {
      readonly attempt: number;
      readonly reason: "kernel-refusal";
      readonly refusal: EvolutionCrossoverRefusal;
    }
  | {
      readonly attempt: number;
      readonly reason: EvolutionChildRefusal;
      readonly quality: EvolutionCandidateQuality;
    }
  | {
      readonly attempt: number;
      readonly reason: "quality-error";
      readonly detail: string;
    }
  | {
      readonly attempt: number;
      readonly reason: "surface-incompatible";
      readonly eligibility: SurfaceEligibilityResult;
    }
  | {
      readonly attempt: number;
      readonly reason: "refused-by-caller";
      readonly detail: string;
    };

export type EvolutionCrossoverCandidateRejection =
  | {
      readonly reason: "preflight-refusal";
      readonly refusal: EvolutionCrossoverRefusal;
    }
  | {
      readonly reason: "attempts-exhausted";
      readonly algorithmVersion: typeof CROSSOVER_ALGORITHM_VERSION;
      readonly nodeSeed: number;
      readonly childOrdinal: number;
      readonly surfaceRequired: boolean;
      readonly attempts: readonly EvolutionCrossoverAttemptFailure[];
    };

export type EvolutionCrossoverCandidateResult =
  | { readonly accepted: true; readonly candidate: EvolutionCrossoverCandidate }
  | {
      readonly accepted: false;
      readonly rejection: EvolutionCrossoverCandidateRejection;
    };

function detail(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function coordinates(
  request: EvolutionCrossoverCandidateRequest,
  attempt: number,
): EvolutionCrossoverCoordinates {
  return Object.freeze({
    algorithmVersion: request.algorithmVersion,
    nodeSeed: request.nodeSeed,
    childOrdinal: request.childOrdinal,
    attempt,
  });
}

/** Judge a bred child as a mutated one is, against both of its parents. */
function judgeAttempt(
  { snapshot, coordinates }: EvolutionCrossoverAttempt,
  prepared: PreparedEvolutionCrossover,
): {
  readonly quality: EvolutionCandidateQuality;
  readonly refusal: EvolutionChildRefusal | null;
} {
  const rngForProbe = (probe: 0 | 1): Rng =>
    mulberry32(
      evolutionCrossoverStreamSeed(prepared, coordinates, `quality:${probe}`),
    );
  const quality = evaluateEvolutionCandidateQuality(snapshot, rngForProbe);
  const parents = [prepared.primary.snapshot, prepared.secondary.snapshot];
  return {
    quality,
    refusal: judgeEvolutionChild(snapshot, parents, quality, rngForProbe),
  };
}

function ownEligibility(
  admission: EvolutionSurfaceAdmission,
): EvolutionCrossoverProfileSurfaceEligibility | null {
  if (admission.eligibility === null) return null;
  return Object.freeze({ ...admission.eligibility });
}

function validateRequest(
  request: EvolutionCrossoverCandidateRequest,
): EvolutionCrossoverRefusal | null {
  if (request.algorithmVersion !== CROSSOVER_ALGORITHM_VERSION) {
    return Object.freeze({
      code: "invalid-coordinates",
      detail: "unsupported crossover algorithm version",
    });
  }
  if (
    !Number.isInteger(request.nodeSeed) ||
    request.nodeSeed < 0 ||
    request.nodeSeed > 0xffff_ffff
  ) {
    return Object.freeze({
      code: "invalid-coordinates",
      detail: "nodeSeed must be a uint32",
    });
  }
  if (
    !Number.isSafeInteger(request.childOrdinal) ||
    request.childOrdinal < 0 ||
    Object.is(request.childOrdinal, -0)
  ) {
    return Object.freeze({
      code: "invalid-coordinates",
      detail: "childOrdinal must be a canonical non-negative safe integer",
    });
  }
  if (typeof request.surfaceRequired !== "boolean") {
    return Object.freeze({
      code: "invalid-coordinates",
      detail: "surfaceRequired must be boolean",
    });
  }
  return null;
}

/**
 * Build attempts in ascending order and offer each document that is a good
 * child of its parents ({@link judgeEvolutionChild}) and passes the optional
 * capability-neutral Surface gate. A caller that cannot use the child says why
 * and gets the next one; what this returns once the attempts are used up tells
 * what was wrong with each. No other rejected snapshot escapes this function,
 * and no graph/resource side effect occurs.
 */
export function* evolutionCrossoverCandidates(
  primary: EvolutionCrossoverParentInput,
  secondary: EvolutionCrossoverParentInput,
  request: EvolutionCrossoverCandidateRequest,
  preflightOptions: EvolutionCrossoverPreflightOptions = {},
): Generator<
  EvolutionCrossoverCandidate,
  EvolutionCrossoverCandidateRejection,
  string
> {
  const requestRefusal = validateRequest(request);
  if (requestRefusal) {
    return Object.freeze({
      reason: "preflight-refusal",
      refusal: requestRefusal,
    });
  }
  const preflight = prepareEvolutionCrossover(
    primary,
    secondary,
    preflightOptions,
  );
  if (!preflight.accepted) {
    return Object.freeze({
      reason: "preflight-refusal",
      refusal: preflight.refusal,
    });
  }
  const failures: EvolutionCrossoverAttemptFailure[] = [];
  for (let attempt = 0; attempt < CROSSOVER_MAX_ATTEMPTS; attempt += 1) {
    const built = buildAttempt(preflight.prepared, request, attempt);
    if (!("snapshot" in built)) {
      failures.push(Object.freeze(built));
      continue;
    }
    const detail = yield built;
    failures.push(
      Object.freeze({ attempt, reason: "refused-by-caller", detail }),
    );
  }
  return Object.freeze({
    reason: "attempts-exhausted",
    algorithmVersion: CROSSOVER_ALGORITHM_VERSION,
    nodeSeed: request.nodeSeed >>> 0,
    childOrdinal: request.childOrdinal,
    surfaceRequired: request.surfaceRequired,
    attempts: Object.freeze(failures),
  });
}

/** One attempt: a child worth offering, or why it is none. */
function buildAttempt(
  prepared: PreparedEvolutionCrossover,
  request: EvolutionCrossoverCandidateRequest,
  attempt: number,
): EvolutionCrossoverCandidate | EvolutionCrossoverAttemptFailure {
  const built = createEvolutionCrossoverAttempt(
    prepared,
    coordinates(request, attempt),
  );
  if (!built.accepted) {
    return { attempt, reason: "kernel-refusal", refusal: built.refusal };
  }
  const { snapshot, topology, resourceIds } = built.attempt;
  let judged: ReturnType<typeof judgeAttempt>;
  try {
    judged = judgeAttempt(built.attempt, prepared);
  } catch (error) {
    return { attempt, reason: "quality-error", detail: detail(error) };
  }
  const { quality, refusal } = judged;
  if (refusal !== null) return { attempt, reason: refusal, quality };
  const admission = evaluateEvolutionSurfaceAdmission(
    snapshot as unknown as Parameters<
      typeof evaluateEvolutionSurfaceAdmission
    >[0],
    request.surfaceRequired,
  );
  if (!admission.admitted) {
    return {
      attempt,
      reason: "surface-incompatible",
      eligibility: Object.freeze({ ...admission.eligibility }),
    };
  }
  const surfaceEligibility = ownEligibility(admission);
  const profile: EvolutionCrossoverProfileV1 = Object.freeze({
    algorithmVersion: CROSSOVER_ALGORITHM_VERSION,
    primaryContentDigest: built.attempt.primaryContentDigest,
    secondaryContentDigest: built.attempt.secondaryContentDigest,
    nodeSeed: request.nodeSeed >>> 0,
    childOrdinal: request.childOrdinal,
    acceptedAttempt: attempt,
    pairingKind: built.attempt.pairing.kind,
    topologyToken: topology.token,
    topologySlotKeys: topology.slotKeys,
    qualityProbeVersion: quality.probeVersion,
    qualityScores: quality.scores,
    surfaceRequired: request.surfaceRequired,
    surfaceEligibility,
  });
  return Object.freeze({
    snapshot,
    topology,
    resourceIds,
    quality,
    surfaceEligibility,
    profile,
  });
}

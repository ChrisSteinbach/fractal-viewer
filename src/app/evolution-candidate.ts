/**
 * Pure exact-document mutation candidate pipeline for Evolution Lab.
 *
 * The low-level mutation kernel owns only MorphSystem fields. This layer owns
 * the full persisted SceneSnapshot: it defensively clones the parent before
 * mutation, carries every non-kernel field forward, freezes the resulting
 * candidate recursively, and quality-scores that exact frozen authority.
 * Rejected documents are diagnostics only and can never be mistaken for a
 * lineage node.
 *
 * A CHILD IS JUDGED BY THE PICTURE IT GETS ({@link judgeEvolutionChild}). The
 * score counts a point cloud and says nothing of a shape that only Surface can
 * show, such as a Mandelbox or a Mandelbulb: there Surface decides, and a child
 * has to be such a shape again. Nor does it say anything of a family whose own
 * cloud is out of the probe's range (Wood Grain reaches past the chaos game's
 * escape limit), or of a Menger carve and a sphairahedron, which are not made
 * of the maps it scores. And a child that looks like a parent of its own is
 * none.
 */
import {
  MUTATION_DOMAINS,
  mutateSystemSeeded,
  type MutationDomain,
  type SeededMutationAlgorithmVersion,
  type SeededMutationProfile,
  type SeededMutationRequest,
} from "../fractal/mutate-system";
import {
  MIN_OCCUPIED_CELLS,
  UNACCEPTABLE_BOUNDS_SCORE,
  scoreSystem,
} from "../fractal/random-system";
import { mulberry32 } from "../fractal/rng";
import type { Rng } from "../fractal/rng";
import { subjectIsWhole, subjectOf } from "../fractal/subject-variation";
import { SWIRL_LENS_MAX_RADIUS } from "../fractal/swirl-lens";
import {
  analyzeSwirlLensRadius,
  setSwirlLensRadius,
} from "../fractal/swirl-lens-edit";
import type { MorphSystem } from "../fractal/morph";
import type { HybridSchedule, Transform } from "../fractal/types";
import { sceneCustomMeshIds } from "./scene-mesh-assets";
import type { CustomMeshAssetId } from "../fractal/mesh-shapes";
import { evolutionSceneLooks } from "./evolution-identity";
import { deriveEvolutionSeed } from "./evolution-seed";
import { evaluateEvolutionSurfaceAdmission } from "./evolution-surface-constraint";
import type { SceneSnapshot } from "./persist";
import { surfaceShows } from "./surface-picture-frame";

/** Version boundary for the app-layer probe derivation and acceptance rule.
 * Version 2 let Surface judge families whose cloud is out of range. Version 3
 * lets it judge every shape that it alone can show, keeps children in their
 * parents' kind, and refuses copies of a parent. */
export const EVOLUTION_CANDIDATE_QUALITY_VERSION = 3 as const;
export const EVOLUTION_CANDIDATE_QUALITY_PROBES = 2 as const;

export type DeepReadonly<T> = T extends (...args: never[]) => unknown
  ? T
  : T extends readonly (infer Entry)[]
    ? readonly DeepReadonly<Entry>[]
    : T extends object
      ? { readonly [Key in keyof T]: DeepReadonly<T[Key]> }
      : T;

export type ImmutableSceneSnapshot = DeepReadonly<SceneSnapshot>;

/** Canonical profile metadata: defaults made explicit and locks in domain
 * declaration order, independent of caller array ordering or duplicates. */
export interface OwnedSeededMutationProfile {
  readonly wildcard: boolean;
  readonly lockedDomains: readonly MutationDomain[];
}

export interface EvolutionCandidateQuality {
  readonly scores: readonly [number, number];
  readonly minimum: number;
  readonly threshold: number;
  readonly probeVersion: typeof EVOLUTION_CANDIDATE_QUALITY_VERSION;
}

export interface EvolutionMutationCandidate {
  /** Exact authority to preview, encode, add, load, and restore. */
  readonly snapshot: ImmutableSceneSnapshot;
  readonly nodeSeed: number;
  readonly childOrdinal: number;
  readonly algorithmVersion: SeededMutationAlgorithmVersion;
  readonly profile: OwnedSeededMutationProfile;
  readonly quality: EvolutionCandidateQuality;
  /** Sorted content IDs only. The integration layer acquires/releases its
   * bounded runtime leases when the candidate becomes a retained node. */
  readonly resourceIds: readonly CustomMeshAssetId[];
}

/** Why a child is none: too few points to be a shape, a scene that is shown in
 * another way than its parents, or one that looks like one of them. */
export type EvolutionChildRefusal =
  "quality-below-threshold" | "other-kind" | "copy";

export interface EvolutionMutationRejection {
  readonly reason: EvolutionChildRefusal;
  readonly nodeSeed: number;
  readonly childOrdinal: number;
  readonly algorithmVersion: SeededMutationAlgorithmVersion;
  readonly profile: OwnedSeededMutationProfile;
  readonly quality: EvolutionCandidateQuality;
}

export type EvolutionMutationCandidateResult =
  | {
      readonly accepted: true;
      readonly candidate: EvolutionMutationCandidate;
    }
  | {
      readonly accepted: false;
      readonly rejection: EvolutionMutationRejection;
    };

function freezeRecursively(value: unknown, seen: Set<object>): void {
  if (
    (typeof value !== "object" && typeof value !== "function") ||
    value === null
  ) {
    return;
  }
  const object = value;
  if (seen.has(object)) return;
  seen.add(object);
  for (const key of Reflect.ownKeys(object)) {
    freezeRecursively((object as Record<PropertyKey, unknown>)[key], seen);
  }
  Object.freeze(object);
}

/** Clone and recursively freeze a complete document, preserving sparse
 * property absence. Exported so lineage roots can use the same ownership
 * boundary as generated candidates. */
export function ownEvolutionSceneSnapshot(
  snapshot: SceneSnapshot,
): ImmutableSceneSnapshot {
  const owned = structuredClone(snapshot);
  freezeRecursively(owned, new Set());
  return owned;
}

function ownProfile(
  profile: SeededMutationProfile | undefined,
): OwnedSeededMutationProfile {
  const requested = new Set(profile?.lockedDomains ?? []);
  const lockedDomains = MUTATION_DOMAINS.filter((domain) =>
    requested.has(domain),
  );
  return Object.freeze({
    wildcard: profile?.wildcard ?? false,
    lockedDomains: Object.freeze(lockedDomains),
  });
}

function validateCoordinates(request: SeededMutationRequest): void {
  if (
    !Number.isInteger(request.nodeSeed) ||
    request.nodeSeed < 0 ||
    request.nodeSeed > 0xffff_ffff
  ) {
    throw new RangeError("Evolution mutation nodeSeed must be a uint32");
  }
  if (!Number.isSafeInteger(request.childOrdinal) || request.childOrdinal < 0) {
    throw new RangeError(
      "Evolution mutation childOrdinal must be a non-negative safe integer",
    );
  }
}

function qualityRng(request: SeededMutationRequest, probe: number) {
  return mulberry32(
    deriveEvolutionSeed([
      "evolution-candidate-quality",
      EVOLUTION_CANDIDATE_QUALITY_VERSION,
      request.algorithmVersion,
      request.nodeSeed,
      request.childOrdinal,
      probe,
    ]),
  );
}

/** The shape of a scene: its maps, as the chaos game takes them, or the block
 * that is drawn instead of them. */
export function morphSystemFromSnapshot(
  snapshot: ImmutableSceneSnapshot,
): MorphSystem {
  return {
    transforms: snapshot.transforms as Transform[],
    finalTransform: (snapshot.finalTransform as Transform | undefined) ?? null,
    symmetry: snapshot.symmetry,
    shapeTrap: snapshot.shapeTrap as MorphSystem["shapeTrap"],
    condensationDepthBand: snapshot.condensationDepthBand,
    mengerTwist: snapshot.mengerTwist as MorphSystem["mengerTwist"],
    sphairahedron: snapshot.sphairahedron,
  };
}

/** Surface draws a swirl up to a radius. A child whose maps grew past it swirls
 * as far as it may, at its own size, if its parent was within. */
function withinSwirlLimit(
  parent: ImmutableSceneSnapshot,
  child: MorphSystem,
): MorphSystem {
  const radiusOf = (system: MorphSystem): number | null => {
    const swirl = analyzeSwirlLensRadius(
      system.transforms,
      system.finalTransform,
      system.symmetry,
      (parent.schedule as HybridSchedule | undefined) ?? null,
    );
    return swirl.available ? swirl.radius : null;
  };
  const radius = radiusOf(child);
  if (radius === null || radius <= SWIRL_LENS_MAX_RADIUS) return child;
  const before = radiusOf(morphSystemFromSnapshot(parent));
  if (before === null || before > SWIRL_LENS_MAX_RADIUS) return child;
  const fitted = setSwirlLensRadius(
    child.finalTransform!,
    radius,
    SWIRL_LENS_MAX_RADIUS,
  );
  return fitted.ok ? { ...child, finalTransform: fitted.transform } : child;
}

function candidateSnapshot(
  parent: ImmutableSceneSnapshot,
  mutated: MorphSystem,
): ImmutableSceneSnapshot {
  const draft = structuredClone(parent) as SceneSnapshot;
  draft.transforms = mutated.transforms;
  draft.symmetry = mutated.symmetry;
  if (mutated.mengerTwist) draft.mengerTwist = mutated.mengerTwist;
  if (mutated.sphairahedron) draft.sphairahedron = mutated.sphairahedron;
  if (parent.finalTransform === undefined) {
    // Preserve both forms of document absence rather than materializing the
    // kernel's null: a truly missing key stays missing, while a caller's own
    // explicitly-undefined key remains explicitly present.
    if (Object.hasOwn(parent, "finalTransform")) {
      draft.finalTransform = undefined;
    } else {
      delete draft.finalTransform;
    }
  } else {
    if (mutated.finalTransform === null) {
      throw new Error("Seeded mutation unexpectedly removed a final transform");
    }
    draft.finalTransform = mutated.finalTransform;
  }
  return ownEvolutionSceneSnapshot(draft);
}

/** Score one exact, owned document through the shared strict two-probe gate.
 * The caller owns probe-stream derivation so mutation and crossover can keep
 * their reproduction coordinates isolated while sharing one acceptance rule. */
export function evaluateEvolutionCandidateQuality(
  snapshot: ImmutableSceneSnapshot,
  rngForProbe: (probe: 0 | 1) => Rng,
): EvolutionCandidateQuality {
  const system = morphSystemFromSnapshot(snapshot);
  const schedule = snapshot.schedule ?? null;
  const effectiveSchedule = schedule as unknown as HybridSchedule | null;
  const first = scoreSystem(system, rngForProbe(0), effectiveSchedule);
  const second = scoreSystem(system, rngForProbe(1), effectiveSchedule);
  const scores: readonly [number, number] = Object.freeze([first, second]);
  return Object.freeze({
    scores,
    minimum: Math.min(first, second),
    threshold: MIN_OCCUPIED_CELLS,
    probeVersion: EVOLUTION_CANDIDATE_QUALITY_VERSION,
  });
}

const onlyInSurface = (scene: ImmutableSceneSnapshot): boolean =>
  surfaceShows(scene as SceneSnapshot) === "alone";

/** How likely a map is to be picked cannot be seen where nothing is picked: with
 * a single map, and in a shape whose maps take turns. */
const looksOf = (scene: ImmutableSceneSnapshot): string =>
  evolutionSceneLooks(
    scene,
    scene.transforms.length === 1 || onlyInSurface(scene),
  );

/**
 * Judge a child by what will be seen of it, or return null when it is a good
 * one. `quality` is its own score, `rngForProbe` what that was made with: the
 * score of the parents is asked for only when it can make a difference.
 */
export function judgeEvolutionChild(
  child: ImmutableSceneSnapshot,
  parents: readonly ImmutableSceneSnapshot[],
  quality: EvolutionCandidateQuality,
  rngForProbe: (probe: 0 | 1) => Rng,
): EvolutionChildRefusal | null {
  const looks = looksOf(child);
  if (parents.some((parent) => looksOf(parent) === looks)) return "copy";
  if (subjectOf(child))
    return subjectIsWhole(child as SceneSnapshot) ? null : "other-kind";
  const alone = onlyInSurface(child);
  if (!parents.some((parent) => onlyInSurface(parent) === alone))
    return "other-kind";
  if (alone || quality.minimum >= quality.threshold) return null;
  const outOfRange = parents.some((parent) =>
    evaluateEvolutionCandidateQuality(parent, rngForProbe).scores.every(
      (score) => score === UNACCEPTABLE_BOUNDS_SCORE,
    ),
  );
  return outOfRange &&
    evaluateEvolutionSurfaceAdmission(child as unknown as SceneSnapshot, true)
      .admitted
    ? null
    : "quality-below-threshold";
}

/**
 * Create one deterministic full-document child. `mutateSystemSeeded` is
 * invoked exactly once for this child ordinal. Schedule, condensation band,
 * shape trap, scene-level appearance/render settings, camera, FourDPose, and
 * every other non-kernel field are carried unchanged into a fresh owned
 * document. Transform appearance follows the kernel's `appearance` lock.
 *
 * Both strict probes score that exact owned document with its effective
 * schedule, and {@link judgeEvolutionChild} decides. A failure returns no
 * snapshot and therefore cannot be admitted as a lineage node. The function
 * does not pin custom meshes or mutate any
 * runtime cache; accepted resource IDs are handed to the caller for bounded
 * lease management on admission.
 */
export function createEvolutionMutationCandidate(
  parentSnapshot: SceneSnapshot,
  request: SeededMutationRequest,
): EvolutionMutationCandidateResult {
  validateCoordinates(request);
  const profile = ownProfile(request.profile);
  const ownedParent = ownEvolutionSceneSnapshot(parentSnapshot);
  const normalizedRequest: SeededMutationRequest = {
    algorithmVersion: request.algorithmVersion,
    nodeSeed: request.nodeSeed,
    childOrdinal: request.childOrdinal,
    profile,
  };
  const mutated = mutateSystemSeeded(
    morphSystemFromSnapshot(ownedParent),
    normalizedRequest,
  );
  const snapshot = candidateSnapshot(
    ownedParent,
    profile.lockedDomains.includes("finalLens")
      ? mutated
      : withinSwirlLimit(ownedParent, mutated),
  );
  const rngForProbe = (probe: 0 | 1): Rng =>
    qualityRng(normalizedRequest, probe);
  const quality = evaluateEvolutionCandidateQuality(snapshot, rngForProbe);
  const refusal = judgeEvolutionChild(
    snapshot,
    [ownedParent],
    quality,
    rngForProbe,
  );
  if (refusal !== null) {
    return Object.freeze({
      accepted: false,
      rejection: Object.freeze({
        reason: refusal,
        nodeSeed: request.nodeSeed,
        childOrdinal: request.childOrdinal,
        algorithmVersion: request.algorithmVersion,
        profile,
        quality,
      }),
    });
  }

  const resourceIds = Object.freeze(
    sceneCustomMeshIds(snapshot as unknown as SceneSnapshot),
  );
  return Object.freeze({
    accepted: true,
    candidate: Object.freeze({
      snapshot,
      nodeSeed: request.nodeSeed,
      childOrdinal: request.childOrdinal,
      algorithmVersion: request.algorithmVersion,
      profile,
      quality,
      resourceIds,
    }),
  });
}

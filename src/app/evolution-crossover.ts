/**
 * Pure, versioned selective-breeding kernel for Evolution Lab.
 *
 * Parent order is semantic: the primary owns document-level presentation and
 * child slot order, while independently-derived named streams choose whole
 * genetic blocks from the paired transforms. Of a Menger carve and of a
 * sphairahedron it is the block that is bred, setting by setting
 * (subject-variation.ts); the maps behind it are not seen, so they stay the
 * primary's, and need not be as many. Nothing in this module consults
 * runtime capability, mutates an input, pins an asset, or adds a lineage node.
 */
import { scenePartsAreNonFlat } from "../fractal/scene-dimension";
import { mulberry32 } from "../fractal/rng";
import {
  crossSubjects,
  kindOfShape,
  subjectOf,
} from "../fractal/subject-variation";
import {
  type HybridSchedule,
  type SymmetryParams,
  type Transform,
} from "../fractal/types";
import type { CustomMeshAssetId } from "../fractal/mesh-shapes";
import {
  assertSceneCustomMeshBudget,
  sceneCustomMeshIds,
} from "./scene-mesh-assets";
import {
  ownEvolutionSceneSnapshot,
  type ImmutableSceneSnapshot,
} from "./evolution-candidate";
import type { SceneSnapshot } from "./persist";
import {
  canonical,
  evolutionSceneContentDigest,
  sha256Hex,
  type SceneContentDigest,
} from "./evolution-identity";
import { deriveEvolutionSeed } from "./evolution-seed";
import { assertValidEvolutionSceneSnapshot } from "./evolution-snapshot-validation";

/** Version 2 mixes the geometry of a single map trait by trait, and the
 * settings of a Menger carve and a sphairahedron, and no longer loses a map's
 * post-affine. */
export const CROSSOVER_ALGORITHM_VERSION = "crossover-v2" as const;

export interface EvolutionTopologyV1 {
  readonly version: 1;
  readonly token: string;
  readonly slotKeys: readonly string[];
}

export interface EvolutionCrossoverParentInput {
  readonly snapshot: SceneSnapshot | ImmutableSceneSnapshot;
  /** Absent for an unrelated Collection authority. */
  readonly topology?: EvolutionTopologyV1;
}

export type EvolutionCrossoverPairingKind =
  "related-slot-v1" | "unrelated-role-order-v1" | "primary-maps-v1";

export interface EvolutionCrossoverPairing {
  readonly kind: EvolutionCrossoverPairingKind;
  /** For child/primary slot i, the corresponding secondary document index. */
  readonly secondaryIndexByChildSlot: readonly number[];
}

export interface PreparedEvolutionCrossoverParent {
  readonly snapshot: ImmutableSceneSnapshot;
  readonly contentDigest: SceneContentDigest;
  readonly topology?: EvolutionTopologyV1;
  readonly resourceIds: readonly CustomMeshAssetId[];
}

export interface PreparedEvolutionCrossover {
  readonly algorithmVersion: typeof CROSSOVER_ALGORITHM_VERSION;
  readonly primary: PreparedEvolutionCrossoverParent;
  readonly secondary: PreparedEvolutionCrossoverParent;
  readonly pairing: EvolutionCrossoverPairing;
}

export type EvolutionCrossoverRefusalCode =
  | "invalid-primary"
  | "invalid-secondary"
  | "invalid-coordinates"
  | "sphere-inversion"
  | "different-kinds"
  | "lost-shape"
  | "invalid-related-topology"
  | "transform-count-mismatch"
  | "emitter-count-mismatch"
  | "emitter-role-mismatch"
  | "missing-resource"
  | "invalid-chaos-permutation"
  | "invalid-chaos-value"
  | "child-resource-budget-exceeded"
  | "invalid-child";

export interface EvolutionCrossoverRefusal {
  readonly code: EvolutionCrossoverRefusalCode;
  readonly detail: string;
  readonly resourceId?: CustomMeshAssetId;
}

export type PrepareEvolutionCrossoverResult =
  | { readonly accepted: true; readonly prepared: PreparedEvolutionCrossover }
  | { readonly accepted: false; readonly refusal: EvolutionCrossoverRefusal };

export interface EvolutionCrossoverCoordinates {
  readonly algorithmVersion: typeof CROSSOVER_ALGORITHM_VERSION;
  readonly nodeSeed: number;
  readonly childOrdinal: number;
  readonly attempt: number;
}

export interface EvolutionCrossoverAttempt {
  readonly snapshot: ImmutableSceneSnapshot;
  readonly topology: EvolutionTopologyV1;
  readonly pairing: EvolutionCrossoverPairing;
  readonly resourceIds: readonly CustomMeshAssetId[];
  readonly primaryContentDigest: SceneContentDigest;
  readonly secondaryContentDigest: SceneContentDigest;
  readonly coordinates: Readonly<EvolutionCrossoverCoordinates>;
}

export type EvolutionCrossoverAttemptResult =
  | { readonly accepted: true; readonly attempt: EvolutionCrossoverAttempt }
  | { readonly accepted: false; readonly refusal: EvolutionCrossoverRefusal };

export interface EvolutionCrossoverPreflightOptions {
  /** If supplied, every custom mesh referenced by either parent must exist. */
  readonly availableResourceIds?: ReadonlySet<CustomMeshAssetId>;
}

const TRANSFORM_FIELDS = {
  id: "fresh-id",
  position: "geometry",
  rotation: "geometry",
  scale: "geometry",
  weight: "selectionWeight",
  colorIndex: "appearance",
  colorSpeed: "appearance",
  opacity: "appearance",
  shear: "geometry",
  variations: "variations",
  post: "geometry",
  w: "w",
  chaos: "chaosMatrix",
  finish: "appearance",
  surfacePattern: "appearance",
  emitter: "emitter",
} satisfies Record<keyof Transform, string>;

const SCENE_FIELDS = {
  transforms: "base-blocks",
  finalTransform: "finalTransform",
  schedule: "schedule",
  condensationDepthBand: "condensationDepthBand",
  // The depth lift is one presentation of the whole scene, never mixed:
  // it rides whole from the primary parent.
  depthLift: "primary",
  shapeTrap: "shapeTrap",
  tiling: "tiling",
  sphereInversion: "refused",
  glass: "primary",
  chainTwist: "primary",
  mengerTwist: "crossSubjects",
  sphairahedron: "crossSubjects",
  numPoints: "primary",
  pointSize: "primary",
  colorMode: "primary",
  colorGamma: "primary",
  rampPaletteId: "primary",
  fourDColor: "primary",
  fourDDepthFade: "primary",
  renderStyle: "primary",
  showGuides: "primary",
  flame: "primary",
  solid: "primary",
  surface: "primary",
  symmetry: "symmetry",
  glowBrightness: "primary",
  background: "primary",
  customPalette: "primary",
  positionAxisColors: "primary",
  camera: "primary",
  fourD: "derived-dimensionality",
  balloonEcho: "primary",
  balloonRadius: "primary",
  balloonPaletteId: "primary",
  balloonCustomPalette: "primary",
  balloonTint: "primary",
  balloonTintStrength: "primary",
  fogDensity: "primary",
  fogTint: "primary",
  fogTintStrength: "primary",
  groundPlane: "primary",
  // The look it describes comes whole from the primary parent.
  composedLook: "primary",
} satisfies Record<keyof SceneSnapshot, string>;

// These values are compile-time tripwires: a newly-added document field must
// be deliberately assigned to a crossover block before TypeScript will pass.
void TRANSFORM_FIELDS;
void SCENE_FIELDS;

function refusal(
  code: EvolutionCrossoverRefusalCode,
  detail: string,
  resourceId?: CustomMeshAssetId,
): EvolutionCrossoverRefusal {
  return Object.freeze({ code, detail, ...(resourceId ? { resourceId } : {}) });
}

function errorDetail(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function ownTopology(
  topology: EvolutionTopologyV1 | undefined,
  transformCount: number,
): EvolutionTopologyV1 | undefined {
  if (topology === undefined) return undefined;
  if (
    topology.version !== 1 ||
    typeof topology.token !== "string" ||
    topology.token.length === 0 ||
    topology.slotKeys.length !== transformCount ||
    topology.slotKeys.some(
      (key) => typeof key !== "string" || key.length === 0,
    ) ||
    new Set(topology.slotKeys).size !== transformCount
  ) {
    throw new TypeError("topology certificate is malformed");
  }
  return Object.freeze({
    version: 1,
    token: topology.token,
    slotKeys: Object.freeze([...topology.slotKeys]),
  });
}

function prepareParent(
  input: EvolutionCrossoverParentInput,
): PreparedEvolutionCrossoverParent {
  assertValidEvolutionSceneSnapshot(input.snapshot);
  const snapshot = ownEvolutionSceneSnapshot(input.snapshot);
  const topology = ownTopology(input.topology, snapshot.transforms.length);
  const resourceIds = Object.freeze(
    sceneCustomMeshIds(snapshot as unknown as SceneSnapshot),
  );
  return Object.freeze({
    snapshot,
    contentDigest: evolutionSceneContentDigest(snapshot),
    ...(topology ? { topology } : {}),
    resourceIds,
  });
}

function role(transform: Transform): "emitter" | "ordinary" {
  return transform.emitter === undefined ? "ordinary" : "emitter";
}

function relatedPairing(
  primary: PreparedEvolutionCrossoverParent,
  secondary: PreparedEvolutionCrossoverParent,
): EvolutionCrossoverPairing | EvolutionCrossoverRefusal | null {
  if (!primary.topology || !secondary.topology) return null;
  if (primary.topology.token !== secondary.topology.token) return null;
  if (
    primary.snapshot.transforms.length !==
      secondary.snapshot.transforms.length ||
    primary.topology.slotKeys.length !== secondary.topology.slotKeys.length
  ) {
    return refusal(
      "invalid-related-topology",
      "related parents must carry equal transform counts and slot-key sets",
    );
  }
  const primaryKeys = new Set(primary.topology.slotKeys);
  const secondaryKeys = new Set(secondary.topology.slotKeys);
  if (
    primaryKeys.size !== secondaryKeys.size ||
    primary.topology.slotKeys.some((key) => !secondaryKeys.has(key)) ||
    secondary.topology.slotKeys.some((key) => !primaryKeys.has(key))
  ) {
    return refusal(
      "invalid-related-topology",
      "related parents do not carry the same slot-key set",
    );
  }
  const secondaryByKey = new Map<string, number>();
  secondary.topology.slotKeys.forEach((key, index) =>
    secondaryByKey.set(key, index),
  );
  const permutation: number[] = [];
  for (let index = 0; index < primary.topology.slotKeys.length; index += 1) {
    const key = primary.topology.slotKeys[index];
    const secondaryIndex = secondaryByKey.get(key);
    if (secondaryIndex === undefined) {
      return refusal(
        "invalid-related-topology",
        "related parents do not carry the same slot-key set",
      );
    }
    if (
      role(primary.snapshot.transforms[index] as Transform) !==
      role(secondary.snapshot.transforms[secondaryIndex] as Transform)
    ) {
      return refusal(
        "emitter-role-mismatch",
        `related slot ${key} changes emitter role`,
      );
    }
    permutation.push(secondaryIndex);
  }
  return Object.freeze({
    kind: "related-slot-v1",
    secondaryIndexByChildSlot: Object.freeze(permutation),
  });
}

function unrelatedPairing(
  primary: PreparedEvolutionCrossoverParent,
  secondary: PreparedEvolutionCrossoverParent,
): EvolutionCrossoverPairing | EvolutionCrossoverRefusal {
  const count = primary.snapshot.transforms.length;
  if (count !== secondary.snapshot.transforms.length) {
    return refusal(
      "transform-count-mismatch",
      `primary has ${count} transforms; secondary has ${secondary.snapshot.transforms.length}`,
    );
  }
  const secondaryByRole = {
    ordinary: [] as number[],
    emitter: [] as number[],
  };
  secondary.snapshot.transforms.forEach((transform, index) =>
    secondaryByRole[role(transform as Transform)].push(index),
  );
  const primaryCounts = { ordinary: 0, emitter: 0 };
  primary.snapshot.transforms.forEach((transform) => {
    primaryCounts[role(transform as Transform)] += 1;
  });
  if (
    primaryCounts.ordinary !== secondaryByRole.ordinary.length ||
    primaryCounts.emitter !== secondaryByRole.emitter.length
  ) {
    return refusal(
      "emitter-count-mismatch",
      `emitter roles differ (${primaryCounts.emitter} vs ${secondaryByRole.emitter.length})`,
    );
  }
  const cursors = { ordinary: 0, emitter: 0 };
  const permutation = primary.snapshot.transforms.map((transform) => {
    const transformRole = role(transform as Transform);
    return secondaryByRole[transformRole][cursors[transformRole]++];
  });
  return Object.freeze({
    kind: "unrelated-role-order-v1",
    secondaryIndexByChildSlot: Object.freeze(permutation),
  });
}

/** The maps are not seen, and not mixed either. */
function primaryMaps({
  snapshot,
}: PreparedEvolutionCrossoverParent): EvolutionCrossoverPairing {
  return Object.freeze({
    kind: "primary-maps-v1",
    secondaryIndexByChildSlot: Object.freeze(
      snapshot.transforms.map((_, index) => index),
    ),
  });
}

/** Whether what the two are made of can be mixed at all. */
function refuseKinds(
  primary: ImmutableSceneSnapshot,
  secondary: ImmutableSceneSnapshot,
): EvolutionCrossoverRefusal | null {
  if (primary.sphereInversion || secondary.sphereInversion) {
    return refusal("sphere-inversion", "a sphere inversion has no children");
  }
  const [one, other] = [primary, secondary].map((snapshot) =>
    kindOfShape(snapshot as SceneSnapshot),
  );
  return one === other
    ? null
    : refusal("different-kinds", "they are different kinds of shape");
}

export function prepareEvolutionCrossover(
  primaryInput: EvolutionCrossoverParentInput,
  secondaryInput: EvolutionCrossoverParentInput,
  options: EvolutionCrossoverPreflightOptions = {},
): PrepareEvolutionCrossoverResult {
  let primary: PreparedEvolutionCrossoverParent;
  let secondary: PreparedEvolutionCrossoverParent;
  try {
    primary = prepareParent(primaryInput);
  } catch (error) {
    return Object.freeze({
      accepted: false,
      refusal: refusal("invalid-primary", errorDetail(error)),
    });
  }
  try {
    secondary = prepareParent(secondaryInput);
  } catch (error) {
    return Object.freeze({
      accepted: false,
      refusal: refusal("invalid-secondary", errorDetail(error)),
    });
  }
  if (options.availableResourceIds) {
    for (const resourceId of [
      ...primary.resourceIds,
      ...secondary.resourceIds,
    ]) {
      if (!options.availableResourceIds.has(resourceId)) {
        return Object.freeze({
          accepted: false,
          refusal: refusal(
            "missing-resource",
            `required custom mesh ${resourceId} is unavailable`,
            resourceId,
          ),
        });
      }
    }
  }
  const kindRefusal = refuseKinds(primary.snapshot, secondary.snapshot);
  if (kindRefusal) {
    return Object.freeze({ accepted: false, refusal: kindRefusal });
  }
  let pairing = relatedPairing(primary, secondary);
  if (pairing === null) {
    pairing = subjectOf(primary.snapshot)
      ? primaryMaps(primary)
      : unrelatedPairing(primary, secondary);
  }
  if ("code" in pairing) {
    return Object.freeze({ accepted: false, refusal: pairing });
  }
  return Object.freeze({
    accepted: true,
    prepared: Object.freeze({
      algorithmVersion: CROSSOVER_ALGORITHM_VERSION,
      primary,
      secondary,
      pairing,
    }),
  });
}

function validateCoordinates(
  coordinates: EvolutionCrossoverCoordinates,
): EvolutionCrossoverRefusal | null {
  if (coordinates.algorithmVersion !== CROSSOVER_ALGORITHM_VERSION) {
    return refusal(
      "invalid-coordinates",
      "unsupported crossover algorithm version",
    );
  }
  if (
    !Number.isInteger(coordinates.nodeSeed) ||
    coordinates.nodeSeed < 0 ||
    coordinates.nodeSeed > 0xffff_ffff
  ) {
    return refusal("invalid-coordinates", "nodeSeed must be a uint32");
  }
  if (
    !Number.isSafeInteger(coordinates.childOrdinal) ||
    coordinates.childOrdinal < 0 ||
    Object.is(coordinates.childOrdinal, -0) ||
    !Number.isSafeInteger(coordinates.attempt) ||
    coordinates.attempt < 0 ||
    Object.is(coordinates.attempt, -0)
  ) {
    return refusal(
      "invalid-coordinates",
      "childOrdinal and attempt must be canonical non-negative safe integers",
    );
  }
  return null;
}

function streamParts(
  prepared: PreparedEvolutionCrossover,
  coordinates: EvolutionCrossoverCoordinates,
  block: string,
  slot: string,
): readonly (number | string)[] {
  return [
    CROSSOVER_ALGORITHM_VERSION,
    prepared.primary.contentDigest,
    prepared.secondary.contentDigest,
    coordinates.nodeSeed >>> 0,
    coordinates.childOrdinal,
    coordinates.attempt,
    block,
    slot,
  ];
}

/** Exported for the quality wrapper and golden stream tests. */
export function evolutionCrossoverStreamSeed(
  prepared: PreparedEvolutionCrossover,
  coordinates: EvolutionCrossoverCoordinates,
  block: string,
  slot = "global",
): number {
  return deriveEvolutionSeed(streamParts(prepared, coordinates, block, slot));
}

function secondaryWins(
  prepared: PreparedEvolutionCrossover,
  coordinates: EvolutionCrossoverCoordinates,
  block: string,
  slot = "global",
): boolean {
  return (
    mulberry32(
      evolutionCrossoverStreamSeed(prepared, coordinates, block, slot),
    )() < 0.5
  );
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function childSlotKey(
  prepared: PreparedEvolutionCrossover,
  index: number,
): string {
  return prepared.pairing.kind === "related-slot-v1"
    ? prepared.primary.topology!.slotKeys[index]
    : `slot:${index}`;
}

function pairedTransforms(
  prepared: PreparedEvolutionCrossover,
  index: number,
): readonly [Transform, Transform] {
  return [
    prepared.primary.snapshot.transforms[index] as Transform,
    prepared.secondary.snapshot.transforms[
      prepared.pairing.secondaryIndexByChildSlot[index]
    ] as Transform,
  ];
}

function donor(
  prepared: PreparedEvolutionCrossover,
  coordinates: EvolutionCrossoverCoordinates,
  block: string,
  index?: number,
): Transform {
  if (index === undefined) throw new TypeError("transform donor needs a slot");
  const pair = pairedTransforms(prepared, index);
  return pair[
    secondaryWins(prepared, coordinates, block, childSlotKey(prepared, index))
      ? 1
      : 0
  ];
}

function copyOptionalTransformField<K extends keyof Transform>(
  target: Transform,
  source: Transform,
  key: K,
): void {
  if (Object.hasOwn(source, key)) {
    (target as unknown as Record<PropertyKey, unknown>)[key] = clone(
      source[key],
    );
  }
}

function buildBaseTransform(
  prepared: PreparedEvolutionCrossover,
  coordinates: EvolutionCrossoverCoordinates,
  index: number,
): Transform {
  // Among several maps, where one stands, how it is turned and how large it is
  // belong together. A shape of a single map has little else to mix, and two
  // Mandelbulbs nothing at all: there each may come from either parent.
  const single = prepared.primary.snapshot.transforms.length === 1;
  const geometry = (trait: "position" | "rotation" | "scale"): Transform =>
    donor(
      prepared,
      coordinates,
      single ? `geometry:${trait}` : "geometry",
      index,
    );
  const sized = geometry("scale");
  const result: Transform = {
    id: index,
    position: clone(geometry("position").position),
    rotation: clone(geometry("rotation").rotation),
    scale: clone(sized.scale),
  };
  copyOptionalTransformField(result, sized, "shear");
  copyOptionalTransformField(result, sized, "post");
  const variations = donor(prepared, coordinates, "variations", index);
  copyOptionalTransformField(result, variations, "variations");
  const w = donor(prepared, coordinates, "w", index);
  copyOptionalTransformField(result, w, "w");
  const selectionWeight = donor(
    prepared,
    coordinates,
    "selectionWeight",
    index,
  );
  copyOptionalTransformField(result, selectionWeight, "weight");
  const appearance = donor(prepared, coordinates, "appearance", index);
  copyOptionalTransformField(result, appearance, "colorIndex");
  copyOptionalTransformField(result, appearance, "colorSpeed");
  copyOptionalTransformField(result, appearance, "opacity");
  copyOptionalTransformField(result, appearance, "finish");
  copyOptionalTransformField(result, appearance, "surfacePattern");
  const emitter = donor(prepared, coordinates, "emitter", index);
  copyOptionalTransformField(result, emitter, "emitter");
  return result;
}

/** Densify, permute both axes, then restore the document's sparse row form. */
export function rebuildCrossoverChaos(
  donorTransforms: readonly Transform[],
  childToDonorIndex: readonly number[],
): readonly (readonly number[] | undefined)[] {
  const count = donorTransforms.length;
  if (
    childToDonorIndex.length !== count ||
    new Set(childToDonorIndex).size !== count ||
    childToDonorIndex.some(
      (index) => !Number.isInteger(index) || index < 0 || index >= count,
    )
  ) {
    throw new RangeError(
      "chaos permutation must contain every donor index once",
    );
  }
  const dense = donorTransforms.map((transform, row) =>
    Array.from({ length: count }, (_, column) => {
      const entry = transform.chaos?.[column] ?? 1;
      if (!Number.isFinite(entry)) {
        throw new TypeError(`chaos[${row}][${column}] must be finite`);
      }
      return entry;
    }),
  );
  const remapped = childToDonorIndex.map((donorRow) =>
    childToDonorIndex.map((donorColumn) => dense[donorRow][donorColumn]),
  );
  if (remapped.every((row) => row.every((entry) => entry === 1))) {
    return Object.freeze(remapped.map(() => undefined));
  }
  return Object.freeze(
    remapped.map((row) =>
      row.every((entry) => entry === 1) ? undefined : Object.freeze(row),
    ),
  );
}

function applyChaos(
  transforms: Transform[],
  prepared: PreparedEvolutionCrossover,
  coordinates: EvolutionCrossoverCoordinates,
): void {
  const useSecondary = secondaryWins(prepared, coordinates, "chaosMatrix");
  const donorTransforms = useSecondary
    ? (prepared.secondary.snapshot.transforms as readonly Transform[])
    : (prepared.primary.snapshot.transforms as readonly Transform[]);
  const permutation = useSecondary
    ? prepared.pairing.secondaryIndexByChildSlot
    : transforms.map((_, index) => index);
  const chaos = rebuildCrossoverChaos(donorTransforms, permutation);
  transforms.forEach((transform, index) => {
    const row = chaos[index];
    if (row !== undefined) transform.chaos = [...row];
  });
}

function chosenParent(
  prepared: PreparedEvolutionCrossover,
  coordinates: EvolutionCrossoverCoordinates,
  block: string,
): PreparedEvolutionCrossoverParent {
  return secondaryWins(prepared, coordinates, block)
    ? prepared.secondary
    : prepared.primary;
}

function cloneFinalTransform(
  prepared: PreparedEvolutionCrossover,
  coordinates: EvolutionCrossoverCoordinates,
): Transform | undefined {
  const selected = chosenParent(prepared, coordinates, "finalTransform")
    .snapshot.finalTransform;
  if (selected === undefined) return undefined;
  const result = clone(selected) as Transform;
  result.id = 0;
  return result;
}

function cloneSchedule(
  prepared: PreparedEvolutionCrossover,
  coordinates: EvolutionCrossoverCoordinates,
): HybridSchedule | undefined {
  const selected = chosenParent(prepared, coordinates, "schedule").snapshot
    .schedule;
  if (selected === undefined) return undefined;
  const result = clone(selected) as HybridSchedule;
  result.transforms.forEach((transform, index) => {
    transform.id = index;
  });
  return result;
}

function cloneSymmetry(
  prepared: PreparedEvolutionCrossover,
  coordinates: EvolutionCrossoverCoordinates,
): SymmetryParams {
  const selected = chosenParent(prepared, coordinates, "symmetry").snapshot
    .symmetry;
  const result: SymmetryParams = {
    order: selected.order,
    plane: selected.plane,
  };
  if (Object.hasOwn(selected, "twist")) result.twist = selected.twist;
  return result;
}

function copyOptionalSceneField<K extends keyof SceneSnapshot>(
  target: SceneSnapshot,
  source: ImmutableSceneSnapshot,
  key: K,
): void {
  if (Object.hasOwn(source, key)) {
    (target as unknown as Record<PropertyKey, unknown>)[key] = clone(
      source[key],
    );
  }
}

function childTopology(
  prepared: PreparedEvolutionCrossover,
  coordinates: EvolutionCrossoverCoordinates,
): EvolutionTopologyV1 {
  if (prepared.pairing.kind === "related-slot-v1") {
    return prepared.primary.topology!;
  }
  const tokenDigest = sha256Hex(
    canonical([
      CROSSOVER_ALGORITHM_VERSION,
      prepared.primary.contentDigest,
      prepared.secondary.contentDigest,
      coordinates.nodeSeed >>> 0,
      coordinates.childOrdinal,
      coordinates.attempt,
      "topology",
    ]),
  );
  const token = `topology-${CROSSOVER_ALGORITHM_VERSION}-${tokenDigest}`;
  return Object.freeze({
    version: 1,
    token,
    slotKeys: Object.freeze(
      prepared.primary.snapshot.transforms.map(
        (_, index) => `${token}:slot:${index}`,
      ),
    ),
  });
}

/** The 4D pose is Saved-view framing for the SCENE's dimension, which the child
 * decides (scene-dimension.ts), and not its parents: the primary's, or the
 * secondary's where the primary has none. */
function takePose(
  child: SceneSnapshot,
  { primary, secondary }: PreparedEvolutionCrossover,
): SceneSnapshot {
  delete child.fourD;
  const nonFlat = scenePartsAreNonFlat(
    child.transforms,
    child.finalTransform ?? null,
    child.symmetry,
    child.depthLift,
    child.sphereInversion,
    child.mengerTwist,
    child.sphairahedron,
  );
  const pose = primary.snapshot.fourD ?? secondary.snapshot.fourD;
  if (nonFlat && pose) child.fourD = clone(pose) as SceneSnapshot["fourD"];
  return child;
}

/** Null when the shape was lost. */
function buildSubjectSnapshot(
  prepared: PreparedEvolutionCrossover,
  coordinates: EvolutionCrossoverCoordinates,
): SceneSnapshot | null {
  const [primary, secondary] = [prepared.primary, prepared.secondary].map(
    (parent) => parent.snapshot as SceneSnapshot,
  );
  const subject = crossSubjects(primary, secondary, (trait) =>
    secondaryWins(prepared, coordinates, "subject", trait),
  );
  return (
    subject && takePose(Object.assign(clone(primary), clone(subject)), prepared)
  );
}

function buildSnapshot(
  prepared: PreparedEvolutionCrossover,
  coordinates: EvolutionCrossoverCoordinates,
): SceneSnapshot {
  const primary = prepared.primary.snapshot;
  const transforms = primary.transforms.map((_, index) =>
    buildBaseTransform(prepared, coordinates, index),
  );
  applyChaos(transforms, prepared, coordinates);
  const finalParent = chosenParent(prepared, coordinates, "finalTransform");
  const finalTransform = cloneFinalTransform(prepared, coordinates);
  const scheduleParent = chosenParent(prepared, coordinates, "schedule");
  const schedule = cloneSchedule(prepared, coordinates);
  const symmetry = cloneSymmetry(prepared, coordinates);
  const snapshot: SceneSnapshot = {
    transforms,
    numPoints: primary.numPoints,
    pointSize: primary.pointSize,
    colorMode: primary.colorMode,
    colorGamma: primary.colorGamma,
    rampPaletteId: primary.rampPaletteId,
    fourDColor: primary.fourDColor,
    fourDDepthFade: primary.fourDDepthFade,
    renderStyle: primary.renderStyle,
    showGuides: primary.showGuides,
    flame: clone(primary.flame),
    // structuredClone owns the nested rig and restores mutability just as it
    // does for the background's readonly tuples below; the DeepReadonly
    // view of the params blocks loosens their tuples (the pentagrid's
    // 5-shift row among them), so the casts are the same bridge the
    // surface clone one line down documents.
    solid: clone(primary.solid) as SceneSnapshot["solid"],
    // structuredClone owns the nested rig and restores mutability just as it
    // does for the background's readonly tuples below — the DeepReadonly
    // view of the params blocks loosens their tuples (the pentagrid's
    // 5-shift row among them), so the casts are that bridge.
    surface: clone(primary.surface) as SceneSnapshot["surface"],
    symmetry,
    glowBrightness: primary.glowBrightness,
    background: clone(primary.background) as SceneSnapshot["background"],
  };
  if (Object.hasOwn(finalParent.snapshot, "finalTransform")) {
    snapshot.finalTransform = finalTransform;
  }
  if (Object.hasOwn(scheduleParent.snapshot, "schedule")) {
    snapshot.schedule = schedule;
  }

  const bandParent = chosenParent(
    prepared,
    coordinates,
    "condensationDepthBand",
  ).snapshot;
  copyOptionalSceneField(snapshot, bandParent, "condensationDepthBand");
  const trapParent = chosenParent(prepared, coordinates, "shapeTrap").snapshot;
  copyOptionalSceneField(snapshot, trapParent, "shapeTrap");
  const tilingParent = chosenParent(prepared, coordinates, "tiling").snapshot;
  copyOptionalSceneField(snapshot, tilingParent, "tiling");

  copyOptionalSceneField(snapshot, primary, "depthLift");
  copyOptionalSceneField(snapshot, primary, "glass");
  copyOptionalSceneField(snapshot, primary, "chainTwist");
  copyOptionalSceneField(snapshot, primary, "customPalette");
  copyOptionalSceneField(snapshot, primary, "positionAxisColors");
  copyOptionalSceneField(snapshot, primary, "camera");
  copyOptionalSceneField(snapshot, primary, "balloonEcho");
  copyOptionalSceneField(snapshot, primary, "balloonRadius");
  copyOptionalSceneField(snapshot, primary, "balloonPaletteId");
  copyOptionalSceneField(snapshot, primary, "balloonCustomPalette");
  copyOptionalSceneField(snapshot, primary, "balloonTint");
  copyOptionalSceneField(snapshot, primary, "balloonTintStrength");
  copyOptionalSceneField(snapshot, primary, "fogDensity");
  copyOptionalSceneField(snapshot, primary, "fogTint");
  copyOptionalSceneField(snapshot, primary, "fogTintStrength");
  copyOptionalSceneField(snapshot, primary, "groundPlane");
  copyOptionalSceneField(snapshot, primary, "composedLook");

  return takePose(snapshot, prepared);
}

export function createEvolutionCrossoverAttempt(
  prepared: PreparedEvolutionCrossover,
  coordinates: EvolutionCrossoverCoordinates,
): EvolutionCrossoverAttemptResult {
  const coordinateRefusal = validateCoordinates(coordinates);
  if (coordinateRefusal) {
    return Object.freeze({ accepted: false, refusal: coordinateRefusal });
  }
  let snapshot: SceneSnapshot | null;
  try {
    snapshot = subjectOf(prepared.primary.snapshot)
      ? buildSubjectSnapshot(prepared, coordinates)
      : buildSnapshot(prepared, coordinates);
  } catch (error) {
    const detail = errorDetail(error);
    const code = detail.includes("chaos permutation")
      ? "invalid-chaos-permutation"
      : detail.includes("chaos")
        ? "invalid-chaos-value"
        : "invalid-child";
    return Object.freeze({ accepted: false, refusal: refusal(code, detail) });
  }
  if (snapshot === null) {
    return Object.freeze({
      accepted: false,
      refusal: refusal("lost-shape", "the shape was lost"),
    });
  }
  try {
    assertSceneCustomMeshBudget(snapshot);
  } catch (error) {
    return Object.freeze({
      accepted: false,
      refusal: refusal("child-resource-budget-exceeded", errorDetail(error)),
    });
  }
  try {
    assertValidEvolutionSceneSnapshot(snapshot);
  } catch (error) {
    return Object.freeze({
      accepted: false,
      refusal: refusal("invalid-child", errorDetail(error)),
    });
  }
  const ownedSnapshot = ownEvolutionSceneSnapshot(snapshot);
  const topology = childTopology(prepared, coordinates);
  const resourceIds = Object.freeze(sceneCustomMeshIds(snapshot));
  return Object.freeze({
    accepted: true,
    attempt: Object.freeze({
      snapshot: ownedSnapshot,
      topology,
      pairing: prepared.pairing,
      resourceIds,
      primaryContentDigest: prepared.primary.contentDigest,
      secondaryContentDigest: prepared.secondary.contentDigest,
      coordinates: Object.freeze({ ...coordinates }),
    }),
  });
}

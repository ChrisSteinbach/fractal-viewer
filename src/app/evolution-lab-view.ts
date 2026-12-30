/** What the Evolution Lab's dialog shows and says, out of the Lab's state. */
import {
  MUTATION_DOMAINS,
  type MutationDomain,
} from "../fractal/mutate-streams";
import { breedingObstacle } from "./evolution-breeding";
import type { EvolutionChildRefusal } from "./evolution-candidate";
import type {
  EvolutionComparisonEndpoint,
  EvolutionComparisonLoadResult,
  EvolutionComparisonSession,
  EvolutionComparisonSlot,
} from "./evolution-comparison";
import type { EvolutionLineage, LineageNode } from "./evolution-lineage";
import { surfaceEligibilityHasRoute } from "./surface-eligibility";
import type { SurfaceEligibilityResult } from "./surface-eligibility-types";
import type { EvolutionWorkspaceView } from "./evolution-panel";

export const EVOLUTION_SLOTS = ["A", "B"] as const;

export interface EvolutionLabState {
  readonly lineage: EvolutionLineage;
  readonly comparison: EvolutionComparisonSession;
  /** The scene on screen is none of the family's. */
  readonly detached: boolean;
  readonly busy: boolean;
  /** The branch that Forward follows. */
  readonly branch: string | null;
  readonly lockedDomains: ReadonlySet<MutationDomain>;
  readonly surfaceOnly: boolean;
  readonly rootSurface: SurfaceEligibilityResult;
  readonly morphOnly: boolean;
  /** There is a keyframe that new children can be asked to morph from. */
  readonly morphKeyframe: boolean;
  readonly comparisonPending: boolean;
  readonly comparisonAnimate: boolean;
  readonly comparisonStatus: string;
  readonly breedStatus: string;
  readonly collection: readonly {
    readonly id: string;
    readonly createdAt: number;
  }[];
}

/** `index` numbers a child that does not know its own number. */
export function evolutionNodeLabel(node: LineageNode, index: number): string {
  const { childOrdinal, wildcard } = node.profile;
  const number = typeof childOrdinal === "number" ? childOrdinal : index;
  return `${wildcard === true ? "Wildcard child" : "Child"} ${String(number + 1)}`;
}

export function collectionSceneLabel(createdAt: number): string {
  return `Saved ${new Date(createdAt).toLocaleString()}`;
}

function endpointLabel(
  slot: EvolutionComparisonSlot,
  endpoint: EvolutionComparisonEndpoint,
): string {
  if (endpoint.kind === "external") {
    return `${slot} · ${endpoint.label} · Collection`;
  }
  const { node } = endpoint;
  return `${slot} · ${node.id} · ${
    node.kind === "root" ? "Root" : evolutionNodeLabel(node, 0)
  }`;
}

function pinView(
  comparison: EvolutionComparisonSession,
  slot: EvolutionComparisonSlot,
): EvolutionWorkspaceView["comparisonPins"][number] {
  const pin = comparison.resolve(slot);
  switch (pin.state) {
    case "empty":
      return { slot, state: "empty", label: `${slot} · empty` };
    case "missing":
      return {
        slot,
        state: "missing",
        label: `${slot} · ${pin.nodeId} · missing/pruned`,
      };
    case "available":
      return {
        slot,
        state: "available",
        label: endpointLabel(slot, pin.endpoint),
      };
  }
}

function comparisonStatus(
  { comparison, comparisonPending, comparisonStatus }: EvolutionLabState,
  selected: LineageNode,
): string {
  const active = comparison.active();
  if (comparisonPending || !active) return comparisonStatus;
  return active.pin.state === "available"
    ? `Full canvas displays ${endpointLabel(active.slot, active.pin.endpoint)}; lineage selection remains ${selected.id}. Comparison only.`
    : `Full canvas displays former ${active.slot}, but that pin is missing/pruned. Exit comparison to restore selected ${selected.id}.`;
}

function backLabel(selected: LineageNode): string {
  if (selected.kind !== "crossover") return "← Parent";
  return selected.geneticParents.every(({ kind }) => kind === "external")
    ? "← Workspace anchor"
    : "← Retained parent";
}

/** `status` is what just happened; without it the dialog says where it is. */
export function evolutionWorkspaceView(
  state: EvolutionLabState,
  selected: LineageNode,
  status?: string,
): EvolutionWorkspaceView {
  const { lineage, comparison, rootSurface, detached } = state;
  const hasSurface = surfaceEligibilityHasRoute(rootSurface);
  const obstacle = breedingObstacle(lineage, comparison);
  return {
    detached,
    busy: state.busy,
    nodeCount: lineage.size,
    nodeCap: lineage.nodeCap,
    currentLabel:
      selected.kind === "root" ? "current root" : `current ${selected.id}`,
    backLabel: backLabel(selected),
    canBack: selected.parentIds.length > 0,
    canForward: state.branch !== null,
    branches: selected.childIds.flatMap((id, index) => {
      const node = lineage.node(id);
      return node ? [{ id, label: evolutionNodeLabel(node, index) }] : [];
    }),
    selectedBranchId: state.branch,
    lockedDomains: MUTATION_DOMAINS.filter((domain) =>
      state.lockedDomains.has(domain),
    ),
    surfaceConstraintChecked: state.surfaceOnly,
    surfaceConstraintAvailable: hasSurface,
    surfaceConstraintNote: hasSurface
      ? "Future children must have a supported Surface route; degraded routes are allowed."
      : (rootSurface.note ?? "This root has no supported Surface route."),
    morphConstraintChecked: state.morphOnly && state.morphKeyframe,
    morphConstraintAvailable: state.morphKeyframe,
    morphConstraintNote: state.morphKeyframe
      ? "Each new child then goes on from your Timeline in Surface, without a fade or a jump."
      : "Needs a Surface keyframe with continuous motion at the end of the Timeline.",
    comparisonPins: EVOLUTION_SLOTS.map((slot) => pinView(comparison, slot)),
    comparisonActive: comparison.activeSlot,
    comparisonPending: state.comparisonPending,
    comparisonAnimate: state.comparisonAnimate,
    comparisonStatus: comparisonStatus(state, selected),
    collectionScenes: state.collection.map(({ id, createdAt }) => ({
      id,
      label: collectionSceneLabel(createdAt),
    })),
    breedReady: obstacle === null,
    breedStatus: obstacle ?? state.breedStatus,
    status:
      status ??
      (detached
        ? "Displayed scene is outside this lineage. Start a new root to continue."
        : `Selected ${selected.kind === "root" ? "root" : selected.id}. Automatic view motion is paused while this dialog is open.`),
  };
}

/** Why a try gave no child to show: it was not worth it, or one of the two
 * Surface options turned it down. */
export type EmptyTileRefusal =
  EvolutionChildRefusal | "surface-incompatible" | "no-morph";

/** What a tile says when none of its tries gave a child to show. An option
 * that turned one down has the word, since it can be switched off; otherwise
 * the last try has it. `someLocked`: there are traits that had to stay as they
 * are. */
export function emptyTileReason(
  refusals: readonly EmptyTileRefusal[],
  someLocked: boolean,
): string {
  const said = (["no-morph", "surface-incompatible"] as const).find((option) =>
    refusals.includes(option),
  );
  switch (said ?? refusals.at(-1)) {
    case "copy":
      return someLocked
        ? "Nothing left to change. Unlock a trait."
        : "Nothing here to change.";
    case "quality-below-threshold":
      return "Only loose dust came out. Generate again.";
    case "other-kind":
      return "The shape was lost every time. Generate again.";
    case "surface-incompatible":
      return "Surface can draw none of these. Generate again.";
    case "no-morph":
      return "None of these morphs from the last keyframe.";
    case undefined:
      return "No child came out. Generate again.";
  }
}

/** What the dialog says when no child at all morphs from the last keyframe.
 * `verdict` is the Timeline's line on one of them. */
export function noMorphStatus(verdict: string): string {
  return `No child morphs from the last keyframe. ${verdict}`.trim();
}

/** Why a pinned scene did not come on screen. */
export function comparisonFailure(
  slot: EvolutionComparisonSlot,
  reason: Exclude<
    EvolutionComparisonLoadResult,
    { readonly displayed: true }
  >["reason"],
): string {
  switch (reason) {
    case "empty":
      return `${slot} is empty. Pin the selected node first.`;
    case "missing":
      return `${slot} is missing or was pruned. Pin the selected node to replace it.`;
    case "pruned-after-load":
      return `${slot} changed or was pruned while loading. The displayed scene is detached; start a new root or exit recovery.`;
    case "load-failed":
      return `${slot} was not displayed; the previous canvas and lineage selection are unchanged.`;
    case "superseded":
      return "A newer comparison request replaced that switch.";
  }
}

/**
 * The Evolution Lab, the dialog behind "Evolve": eight variations around the
 * scene on screen, any of which can become the next centre, with a family
 * tree to walk back through, an A/B comparison and breeding.
 *
 * This class decides what happens and in which order. The rules are the pure
 * modules beside it: what a variation is (evolution-candidate.ts), how the
 * family is kept (evolution-lineage.ts), what is selected
 * (evolution-workspace.ts) or compared (evolution-comparison.ts), who can
 * breed (evolution-breeding.ts) and what the dialog says
 * (evolution-lab-view.ts). `Ui` draws the dialog. What the Lab needs of the
 * rest of the app is handed in as {@link EvolutionLabDeps}, so all of it runs
 * in a test without a browser.
 *
 * The family answers at once, but a scene that is to be shown may first have
 * to fetch its shapes. Everything that waits therefore holds a ticket, and
 * what comes back after a newer request is dropped.
 */
import {
  pinCustomMeshAssets,
  type CustomMeshAssetId,
} from "../fractal/mesh-shapes";
import {
  MUTATION_DOMAINS,
  SEEDED_MUTATION_ALGORITHM_VERSION,
  type MutationDomain,
} from "../fractal/mutate-system";
import { mulberry32 } from "../fractal/rng";
import type { HybridSchedule } from "../fractal/types";
import type { SceneCollection } from "./collection";
import {
  breedChild,
  breedingFailure,
  breedingObstacle,
  lineageParents,
  pinnedParents,
  planBreeding,
  type EvolutionBreeding,
} from "./evolution-breeding";
import {
  createEvolutionMutationCandidate,
  morphSystemFromSnapshot,
  type EvolutionMutationCandidateResult,
  type ImmutableSceneSnapshot,
} from "./evolution-candidate";
import { acquireEvolutionCollectionParent } from "./evolution-collection-parent";
import {
  EvolutionComparisonSession,
  evolutionComparisonEndpointMatchesSnapshot,
  sameEvolutionEndpoint,
  type EvolutionComparisonLoadResult,
  type EvolutionComparisonSlot,
} from "./evolution-comparison";
import {
  CROSSOVER_ALGORITHM_VERSION,
  evolutionSceneContentDigest,
} from "./evolution-crossover";
import {
  decideEvolutionMutationAttempt,
  evolutionChildOrdinal,
  evolutionNextPassOrdinal,
  pruneEvolutionNodeBookkeeping,
} from "./evolution-generation";
import {
  evolutionHistoryAuthority,
  evolutionSnapshotForHistoryAuthority,
} from "./evolution-history";
import {
  collectionSceneLabel,
  comparisonFailure,
  EVOLUTION_SLOTS,
  evolutionNodeLabel,
  evolutionWorkspaceView,
} from "./evolution-lab-view";
import {
  EvolutionLineage,
  type AddLineageNodeResult,
  type LineageNode,
} from "./evolution-lineage";
import { mutationProvenance, rootProvenance } from "./evolution-provenance";
import { deriveEvolutionSeed } from "./evolution-seed";
import { evaluateEvolutionSurfaceAdmission } from "./evolution-surface-constraint";
import {
  EvolutionWorkspaceSelection,
  promoteEvolutionSelection,
  type EvolutionSelectionResult,
} from "./evolution-workspace";
import { renderSystemThumb } from "./mutation-thumbs";
import { encodeScene, type SceneSnapshot } from "./persist";
import { sceneCustomMeshIds } from "./scene-mesh-assets";
import {
  deriveSurfaceDocumentEligibility,
  surfaceEligibilityHasRoute,
  type SurfaceEligibilityResult,
} from "./surface-eligibility";
import type { Ui, UiHandlers } from "./ui";

const TILES = 8;
const ATTEMPTS_PER_TILE = 8;
/** Canvas pixels per preview: about twice the dialog's tiles, so that they
 * stay crisp on a dense screen. */
const PREVIEW_SIZE = 220;

const FAMILY_FULL = "Lineage cap reached. Prune a branch or start a new root.";
const NOTHING_PINNED =
  "Pin the selected node as A or B to compare it full-canvas.";
const NOTHING_BRED =
  "Pin two compatible endpoints, choose their order, then breed a quality-gated child.";
const READY_TO_BREED =
  "Choose which pinned endpoint is primary, then breed a quality-gated child.";
const NOT_RESTORED =
  "Selected node could not be restored. The displayed scene is detached; start a new root to continue.";

/** What the Lab needs of the rest of the app. */
export interface EvolutionLabDeps {
  readonly ui: Pick<
    Ui,
    | "closeMutations"
    | "flashToast"
    | "mutationsOpen"
    | "openMutations"
    | "resetMutationCells"
    | "setEvolutionWorkspace"
    | "setMutationCell"
    | "setMutationCellUnavailable"
    | "setMutationCurrent"
  >;
  /** The scene on screen, with its view. */
  readonly currentDocument: () => SceneSnapshot;
  /** Bring a scene on screen as a step that can be undone; false when it did
   * not arrive. The Lab knows what it asked for, so the app does not
   * {@link EvolutionLab.reconcile} after this one. */
  readonly loadScene: (
    scene: SceneSnapshot,
    arrival: "morph" | "snap",
  ) => Promise<boolean>;
  /** Give up on a scene that is still on its way. */
  readonly cancelSceneLoad: () => void;
  readonly collection: Pick<SceneCollection, "all">;
  readonly saveToCollection: (encodedScene: string) => void;
  readonly hydrateMeshes: (ids: readonly CustomMeshAssetId[]) => Promise<void>;
  /** End what still moves the view: a root keeps the one it is opened on. */
  readonly settleView: () => void;
  readonly rollSeed: () => number;
  /** Run the next piece of work after the page has had a frame to itself. */
  readonly nextFrame: (run: () => void) => void;
}

type EvolutionLabHandlers = Pick<
  UiHandlers,
  | "onOpenMutations"
  | "onMutationPick"
  | "onMutateAgain"
  | "onEvolutionBack"
  | "onEvolutionForward"
  | "onEvolutionBranch"
  | "onEvolutionPrune"
  | "onEvolutionReset"
  | "onEvolutionSave"
  | "onEvolutionComparePin"
  | "onEvolutionCompareCollectionPin"
  | "onEvolutionCompareShow"
  | "onEvolutionCompareClear"
  | "onEvolutionCompareExit"
  | "onEvolutionCompareAnimate"
  | "onEvolutionBreed"
  | "onEvolutionClose"
  | "onEvolutionLock"
  | "onEvolutionSurfaceConstraint"
>;

/** What there is once a first root was made. */
interface Family {
  readonly lineage: EvolutionLineage;
  readonly workspace: EvolutionWorkspaceSelection;
  readonly comparison: EvolutionComparisonSession;
  /** How Surface judges the root: it decides what the family may ask for. */
  rootSurface: SurfaceEligibilityResult;
}

const messageOf = (error: unknown, otherwise: string): string =>
  error instanceof Error ? error.message : otherwise;

export class EvolutionLab {
  /** The dialog's controls, for `Ui.bind`. */
  readonly handlers: EvolutionLabHandlers = {
    onOpenMutations: () => this.open(),
    onMutationPick: (index) => {
      const nodeId = this.tileNodeIds.at(index);
      if (nodeId !== undefined) void this.select(nodeId);
    },
    onMutateAgain: () => this.fillTiles(),
    onEvolutionBack: () => {
      const parentId = this.selectedUnlessComparing()?.parentIds[0];
      if (parentId !== undefined) void this.select(parentId);
    },
    onEvolutionForward: () => {
      const selected = this.selectedUnlessComparing();
      const branch = selected ? this.branchOf(selected) : null;
      if (branch !== null) void this.select(branch);
    },
    onEvolutionBranch: (nodeId) => {
      const selected = this.selectedUnlessComparing();
      if (!selected?.childIds.includes(nodeId)) return;
      this.chosenBranches.set(selected.id, nodeId);
      this.sync();
    },
    onEvolutionPrune: (nodeId) => this.prune(nodeId),
    onEvolutionReset: () => this.reset(),
    onEvolutionSave: () => this.save(),
    onEvolutionComparePin: (slot) => this.pin(slot),
    onEvolutionCompareCollectionPin: (slot, collectionId) => {
      void this.pinCollectionScene(slot, collectionId);
    },
    onEvolutionCompareShow: (slot) => {
      void this.showPinned(slot);
    },
    onEvolutionCompareClear: (slot) => {
      void this.restoreSelection(slot);
    },
    onEvolutionCompareExit: () => {
      void this.restoreSelection();
    },
    onEvolutionCompareAnimate: (enabled) => {
      this.comparisonAnimate = enabled;
      this.comparisonStatus = enabled
        ? "Comparison switches will use the existing reduced-motion-aware morph feedback."
        : "Comparison switches will snap to exact endpoints.";
      this.sync();
    },
    onEvolutionBreed: (primarySlot) => this.breed(primarySlot),
    onEvolutionClose: () => {
      this.pinTicket += 1;
      this.stopWork();
    },
    onEvolutionLock: (domain, locked) => this.lock(domain, locked),
    onEvolutionSurfaceConstraint: (enabled) => this.constrainToSurface(enabled),
  };

  private family: Family | null = null;
  /** What the dialog is busy with. Loading a scene survives a change of the
   * locks; making tiles and breeding start over with the new ones. */
  private work: "tiles" | "breeding" | "scene" | null = null;
  /** Making tiles and breeding end when this moves on, as it does with every
   * other selection, an edit, and closing the dialog. */
  private workTicket = 0;
  private selectionTicket = 0;
  private pinTicket = 0;
  private reconcilingPaused = false;

  /** The retained scene behind each tile. */
  private tileNodeIds: (string | undefined)[] = [];
  private readonly nextOrdinals = new Map<string, number>();
  private readonly nextBreedOrdinals = new Map<string, number>();
  private readonly chosenBranches = new Map<string, string>();
  /** Custom shapes stay loaded for as long as a scene of the family, or one
   * pinned out of the collection, needs them. */
  private readonly nodeReleases = new Map<string, () => void>();
  private readonly pinReleases = new Map<string, () => void>();
  private rootsMade = 0;
  private scenesPinned = 0;

  private readonly lockedDomains = new Set<MutationDomain>();
  private surfaceOnly = false;
  private comparisonPending = false;
  private comparisonAnimate = true;
  private comparisonStatus = NOTHING_PINNED;
  private breedStatus = NOTHING_BRED;

  constructor(private readonly deps: EvolutionLabDeps) {}

  /** What the undo history remembers beside a scene's text, which is rounded:
   * the retained scene that is on screen exactly as it is kept. */
  historyAuthority(): string | undefined {
    if (!this.family) return undefined;
    const { lineage, workspace, comparison } = this.family;
    const shown = comparison.active()?.pin;
    return evolutionHistoryAuthority(
      lineage,
      workspace,
      this.deps.currentDocument(),
      shown?.state === "available" ? shown.endpoint : null,
    );
  }

  /** The exact scene behind {@link historyAuthority}, while it is kept. */
  sceneForHistory(authority: string | undefined): SceneSnapshot | null {
    if (!this.family) return null;
    const { lineage, comparison } = this.family;
    const pinned = EVOLUTION_SLOTS.flatMap((slot) => {
      const pin = comparison.resolve(slot);
      return pin.state === "available" ? [pin.endpoint] : [];
    });
    return evolutionSnapshotForHistoryAuthority(
      lineage,
      pinned,
      authority,
    ) as SceneSnapshot | null;
  }

  /** A whole scene is about to come on screen in several steps: do not
   * {@link reconcile} with any of them. Ends by calling what this returns. */
  pauseReconciling(): () => void {
    this.reconcilingPaused = true;
    return () => {
      this.reconcilingPaused = false;
    };
  }

  /** The scene on screen changed without the Lab: an edit, Undo, a load. Find
   * it in the family, or say that it is none of it. */
  reconcile(): void {
    if (!this.family || this.reconcilingPaused) return;
    const { workspace, comparison } = this.family;
    this.pinTicket += 1;
    this.stopWork();
    if (this.comparisonPending) {
      // The edit wins over a pinned scene that is still loading. Landing late
      // it would replace what the edit just made.
      this.deps.cancelSceneLoad();
      comparison.cancelPending();
      this.comparisonPending = false;
    }
    const shown = comparison.active();
    if (shown) {
      if (
        shown.pin.state !== "available" ||
        !evolutionComparisonEndpointMatchesSnapshot(
          shown.pin.endpoint,
          this.deps.currentDocument(),
        )
      ) {
        comparison.invalidateDisplay();
        workspace.noteOutsideEdit();
        this.comparisonStatus =
          "Comparison ended because the displayed scene changed outside A/B. The lineage selection stayed unchanged and is now detached.";
      }
    } else {
      try {
        workspace.reconcile(
          evolutionSceneContentDigest(this.deps.currentDocument()),
        );
      } catch {
        workspace.noteOutsideEdit();
      }
    }
    if (this.deps.ui.mutationsOpen()) this.render();
  }

  private open(): void {
    const { ui } = this.deps;
    if (this.deps.currentDocument().sphereInversion !== undefined) {
      // Its maps are only a stand-in for the construction it shows: every
      // tile would be the same picture.
      ui.flashToast(
        "Evolution Lab is not available for a sphere-inversion scene: it mutates the transform system the scene replaces",
      );
      return;
    }
    this.deps.settleView();
    ui.openMutations();
    if (this.family) {
      this.reconcile();
    } else if (this.startRoot()) {
      this.render();
    } else {
      ui.closeMutations();
      return;
    }
    if (this.selected()?.childIds.length === 0) this.fillTiles();
  }

  /** The scene on screen becomes a new root; false when it cannot. */
  private startRoot(): boolean {
    const scene = this.deps.currentDocument();
    const rootSurface = deriveSurfaceDocumentEligibility(scene);
    let release = (): void => {};
    try {
      release = pinCustomMeshAssets(sceneCustomMeshIds(scene));
      const seed = this.deps.rollSeed();
      const token = `topology-${String(this.rootsMade++)}-${this.deps.rollSeed().toString(16).padStart(8, "0")}`;
      const root = {
        encodedScene: encodeScene(scene),
        snapshot: scene,
        thumbnail: previewOf(scene, seed, "root"),
        seed,
        profile: rootProvenance(token, scene.transforms.length),
        resourceIds: sceneCustomMeshIds(scene),
      };
      if (this.family) {
        const { lineage, workspace, comparison } = this.family;
        workspace.cancelPending();
        comparison.invalidateDisplay();
        lineage.reset(root);
        workspace.noteReset();
        this.family.rootSurface = rootSurface;
        this.comparisonStatus = EVOLUTION_SLOTS.some((slot) => {
          const pin = comparison.resolve(slot);
          return pin.state === "available" && pin.endpoint.kind === "external";
        })
          ? "Collection pins remain available; retained pins from the previous root now resolve as missing."
          : "Retained pins from the previous root now resolve as missing; pin this selected root to replace them.";
      } else {
        const lineage = new EvolutionLineage(root, {
          onRelease: ({ id }) => releaseFrom(this.nodeReleases, id),
        });
        this.family = {
          lineage,
          workspace: new EvolutionWorkspaceSelection(lineage),
          comparison: new EvolutionComparisonSession(lineage, {
            onExternalRelease: ({ authorityId }) =>
              releaseFrom(this.pinReleases, authorityId),
          }),
          rootSurface,
        };
        this.comparisonStatus = NOTHING_PINNED;
      }
      this.nodeReleases.set(this.family.lineage.currentId!, release);
    } catch (error) {
      release();
      this.deps.ui.flashToast(
        `Evolution root not created: ${messageOf(error, "asset cache is busy")}`,
      );
      return false;
    }
    this.nextOrdinals.clear();
    this.nextBreedOrdinals.clear();
    this.chosenBranches.clear();
    // The choice belongs to the root it was made for.
    this.surfaceOnly = false;
    this.breedStatus = NOTHING_BRED;
    this.workTicket += 1;
    return true;
  }

  private selected(): LineageNode | null {
    return this.family?.lineage.current() ?? null;
  }

  /** The selected scene, unless a comparison covers it. */
  private selectedUnlessComparing(): LineageNode | null {
    return this.family?.comparison.activeSlot === null ? this.selected() : null;
  }

  private branchOf(node: LineageNode): string | null {
    const kept = (id: string | null | undefined): id is string =>
      id !== null && id !== undefined && node.childIds.includes(id);
    const chosen = this.chosenBranches.get(node.id);
    if (kept(chosen)) return chosen;
    const preferred = this.family?.lineage.preferredChildId(node.id);
    return kept(preferred) ? preferred : (node.childIds[0] ?? null);
  }

  private stopWork(): void {
    this.workTicket += 1;
    this.work = null;
  }

  private sync(status?: string): void {
    const selected = this.selected();
    if (!this.family || !selected) return;
    const { lineage, workspace, comparison, rootSurface } = this.family;
    this.deps.ui.setEvolutionWorkspace(
      evolutionWorkspaceView(
        {
          lineage,
          comparison,
          rootSurface,
          detached: workspace.detached,
          busy: this.work !== null,
          branch: this.branchOf(selected),
          lockedDomains: this.lockedDomains,
          surfaceOnly: this.surfaceOnly,
          comparisonPending: this.comparisonPending,
          comparisonAnimate: this.comparisonAnimate,
          comparisonStatus: this.comparisonStatus,
          breedStatus: this.breedStatus,
          collection: this.deps.collection.all(),
        },
        selected,
        status,
      ),
    );
  }

  /** Draw the selected scene and the children it has. */
  private render(): void {
    const { ui } = this.deps;
    if (this.work === "scene") this.workTicket += 1;
    else this.stopWork();
    this.tileNodeIds = [];
    ui.resetMutationCells();
    const selected = this.selected();
    if (!this.family || !selected) return;
    const { lineage, workspace } = this.family;
    if (workspace.detached) {
      ui.setMutationCurrent(
        previewOf(
          this.deps.currentDocument(),
          this.deps.rollSeed(),
          "detached",
        ),
        PREVIEW_SIZE,
        "displayed",
      );
    } else {
      ui.setMutationCurrent(selected.thumbnail, PREVIEW_SIZE, "current");
      selected.childIds.slice(-TILES).forEach((id, tile) => {
        const child = lineage.node(id);
        if (child) this.showTile(tile, child);
      });
    }
    this.sync();
  }

  private showTile(tile: number, child: LineageNode): void {
    this.tileNodeIds[tile] = child.id;
    this.deps.ui.setMutationCell(
      tile,
      child.thumbnail,
      PREVIEW_SIZE,
      child.profile.wildcard === true,
      `Load retained ${evolutionNodeLabel(child, tile).toLowerCase()}`,
    );
  }

  /** Make eight new children of the selected scene, one per frame. */
  private fillTiles(): void {
    const { ui, nextFrame } = this.deps;
    const parent = this.selected();
    if (!this.family || !parent || this.family.workspace.detached) return;
    const { lineage } = this.family;
    if (lineage.size >= lineage.nodeCap) {
      this.sync(FAMILY_FULL);
      return;
    }
    const ticket = ++this.workTicket;
    const base = this.nextOrdinals.get(parent.id) ?? 0;
    this.nextOrdinals.set(
      parent.id,
      evolutionNextPassOrdinal(base, TILES, ATTEMPTS_PER_TILE),
    );
    const lockedDomains = MUTATION_DOMAINS.filter((domain) =>
      this.lockedDomains.has(domain),
    );
    this.tileNodeIds = [];
    ui.resetMutationCells();
    ui.setMutationCurrent(parent.thumbnail, PREVIEW_SIZE, "current");
    this.work = "tiles";
    this.sync("Generating retained children…");

    let tile = 0;
    let attempt = 0;
    const finish = (status: string): void => {
      this.work = null;
      this.sync(status);
    };
    const step = (): void => {
      if (ticket !== this.workTicket) return;
      const made = createEvolutionMutationCandidate(
        parent.snapshot as SceneSnapshot,
        {
          algorithmVersion: SEEDED_MUTATION_ALGORITHM_VERSION,
          nodeSeed: parent.seed,
          childOrdinal: evolutionChildOrdinal(
            base,
            tile,
            attempt,
            ATTEMPTS_PER_TILE,
          ),
          profile: { wildcard: tile === TILES - 1, lockedDomains },
        },
      );
      const surface = made.accepted
        ? evaluateEvolutionSurfaceAdmission(
            made.candidate.snapshot as unknown as SceneSnapshot,
            this.surfaceOnly,
          )
        : null;
      const decision = decideEvolutionMutationAttempt(
        attempt,
        ATTEMPTS_PER_TILE,
        made.accepted ? made : null,
        surface?.admitted === true,
      );
      if (decision.kind === "retry") {
        attempt = decision.nextAttempt;
        nextFrame(step);
        return;
      }
      if (decision.kind === "admit") {
        const refusal = this.addTile(tile, parent, decision.candidate);
        if (refusal !== null) {
          finish(refusal);
          return;
        }
      } else {
        const slot = `for slot ${String(tile + 1)}`;
        ui.setMutationCellUnavailable(
          tile,
          surface === null
            ? `No quality-gated child found ${slot}`
            : (surface.eligibility?.note ??
                `No Surface-compatible child found ${slot}`),
        );
      }
      tile += 1;
      attempt = 0;
      if (tile < TILES) nextFrame(step);
      else finish("Eight-child generation pass complete.");
    };
    nextFrame(step);
  }

  /** Keep a child and show it. Returns why no further one can be kept. */
  private addTile(
    tile: number,
    parent: LineageNode,
    made: EvolutionMutationCandidateResult & { accepted: true },
  ): string | null {
    const { candidate } = made;
    const { nodeSeed, childOrdinal } = candidate;
    let added: AddLineageNodeResult;
    try {
      added = this.keep(candidate, (input) =>
        this.family!.lineage.addMutation(parent.id, {
          ...input,
          thumbnail: previewOf(candidate.snapshot, nodeSeed, childOrdinal),
          seed: nodeSeed,
          profile: mutationProvenance(parent, made),
        }),
      );
    } catch (error) {
      const reason = messageOf(error, "asset cache is busy");
      this.deps.ui.setMutationCellUnavailable(tile, reason);
      return `Generation paused: ${reason}`;
    }
    if (!added.added) {
      this.deps.ui.setMutationCellUnavailable(
        tile,
        `Lineage ${added.reason.replaceAll("-", " ")} reached`,
      );
      return FAMILY_FULL;
    }
    this.showTile(tile, added.node);
    return null;
  }

  /** Add a scene to the family and hold on to its custom shapes for as long
   * as it stays there. Throws when they cannot be held. */
  private keep(
    child: {
      readonly snapshot: ImmutableSceneSnapshot;
      readonly resourceIds: readonly CustomMeshAssetId[];
    },
    add: (input: {
      encodedScene: string;
      snapshot: SceneSnapshot;
      resourceIds: readonly CustomMeshAssetId[];
    }) => AddLineageNodeResult,
  ): AddLineageNodeResult {
    const snapshot = child.snapshot as unknown as SceneSnapshot;
    const { resourceIds } = child;
    const release = pinCustomMeshAssets(resourceIds);
    let added: AddLineageNodeResult | null = null;
    try {
      added = add({
        encodedScene: encodeScene(snapshot),
        snapshot,
        resourceIds,
      });
    } finally {
      if (added?.added) this.nodeReleases.set(added.node.id, release);
      else release();
    }
    return added;
  }

  /** Show a retained scene and, once it is there, make it the selected one. */
  private async select(nodeId: string): Promise<void> {
    if (
      !this.family ||
      !this.selectedUnlessComparing() ||
      this.comparisonPending
    )
      return;
    const { lineage, workspace } = this.family;
    const sourceId = lineage.currentId;
    const ticket = ++this.selectionTicket;
    this.workTicket += 1;
    this.work = "scene";
    this.sync("Loading exact retained scene…");
    let result: EvolutionSelectionResult;
    try {
      result = await workspace.select(nodeId, (node) =>
        this.deps.loadScene(node.snapshot as SceneSnapshot, "morph"),
      );
    } catch (error) {
      console.warn("Evolution selection failed unexpectedly.", error);
      result = { selected: false, reason: "load-failed" };
    }
    if (ticket !== this.selectionTicket) return;
    this.work = null;
    if (!result.selected) {
      const superseded = result.reason === "superseded";
      if (superseded) this.reconcile();
      this.sync(
        superseded
          ? "A newer lineage selection replaced that request."
          : "Retained scene was not loaded; selection stayed unchanged.",
      );
      return;
    }
    if (
      sourceId !== null &&
      lineage.node(sourceId)?.childIds.includes(nodeId)
    ) {
      this.chosenBranches.set(sourceId, nodeId);
    }
    this.render();
    if (result.node.childIds.length === 0) this.fillTiles();
  }

  private prune(nodeId: string): void {
    const selected = this.selectedUnlessComparing();
    if (!this.family || !selected?.childIds.includes(nodeId)) return;
    this.stopWork();
    const result = this.family.lineage.prune(nodeId, selected.id);
    if (!result.pruned) return;
    pruneEvolutionNodeBookkeeping(
      result.removedIds,
      this.nextOrdinals,
      this.chosenBranches,
    );
    this.chosenBranches.delete(selected.id);
    this.render();
    this.deps.ui.flashToast(
      result.removedIds.length === 1
        ? "Branch pruned"
        : `${String(result.removedIds.length)} lineage nodes pruned`,
    );
  }

  private reset(): void {
    if (!this.selectedUnlessComparing() || this.comparisonPending) return;
    this.work = null;
    if (!this.startRoot()) return;
    this.render();
    this.fillTiles();
    this.deps.ui.flashToast("Displayed scene is the new Evolution root");
  }

  private save(): void {
    if (
      !this.family ||
      !this.selectedUnlessComparing() ||
      this.comparisonPending
    )
      return;
    const { lineage, workspace } = this.family;
    if (
      promoteEvolutionSelection(lineage, workspace, this.deps.saveToCollection)
    ) {
      this.sync(
        "Saved the selected scene to Collection without lineage or ancestry.",
      );
    }
  }

  private pin(slot: EvolutionComparisonSlot): void {
    const selected = this.selectedUnlessComparing();
    if (
      !this.family ||
      !selected ||
      this.family.workspace.detached ||
      this.work !== null
    ) {
      return;
    }
    if (!this.family.comparison.pin(slot, selected.id)) return;
    this.comparisonStatus = `${slot} pinned to selected ${selected.id}.`;
    this.breedStatus = READY_TO_BREED;
    this.sync();
  }

  /** Pin a scene of the collection: a copy, which later changes to the
   * collection do not reach. */
  private async pinCollectionScene(
    slot: EvolutionComparisonSlot,
    collectionId: string,
  ): Promise<void> {
    const { family } = this;
    const entry = this.deps.collection
      .all()
      .find(({ id }) => id === collectionId);
    if (
      !family ||
      !this.selectedUnlessComparing() ||
      family.workspace.detached ||
      this.comparisonPending ||
      this.work !== null ||
      !entry
    ) {
      return;
    }
    const ticket = ++this.pinTicket;
    const authorityId = `collection-authority-${String(this.scenesPinned++)}`;
    const label = collectionSceneLabel(entry.createdAt);
    this.work = "scene";
    this.comparisonStatus = `Acquiring ${label} as exact endpoint ${slot}…`;
    this.sync();
    const result = await acquireEvolutionCollectionParent(
      { encoded: entry.encoded },
      { authorityId, label },
      { pin: pinCustomMeshAssets, hydrate: this.deps.hydrateMeshes },
    );
    if (ticket !== this.pinTicket) {
      if (result.acquired) result.parent.release();
      return;
    }
    this.work = null;
    if (!result.acquired) {
      this.comparisonStatus = `Collection endpoint ${slot} was not acquired: ${result.detail}.`;
      this.sync();
      return;
    }
    this.pinReleases.set(authorityId, result.parent.release);
    try {
      family.comparison.pinExternal(slot, result.parent.endpoint);
      this.comparisonStatus = `${slot} pinned to ${label}; the Collection entry may now change without altering this exact authority.`;
      this.breedStatus = READY_TO_BREED;
    } catch (error) {
      releaseFrom(this.pinReleases, authorityId);
      this.comparisonStatus = `Collection endpoint ${slot} was not pinned: ${messageOf(error, "invalid authority")}.`;
    }
    this.sync();
  }

  /** How a compared scene arrives. */
  private arrival(): "morph" | "snap" {
    return this.comparisonAnimate ? "morph" : "snap";
  }

  private async showPinned(slot: EvolutionComparisonSlot): Promise<void> {
    if (!this.family || this.family.workspace.detached) return;
    const { comparison, workspace } = this.family;
    this.pinTicket += 1;
    this.workTicket += 1;
    this.work = "scene";
    this.comparisonPending = true;
    this.comparisonStatus =
      comparison.activeSlot === null
        ? `The selected node remains on canvas while pinned ${slot} loads through the exact scene path.`
        : `Full canvas remains ${comparison.activeSlot} while pinned ${slot} loads; lineage selection is unchanged.`;
    this.sync();
    let result: EvolutionComparisonLoadResult;
    try {
      result = await comparison.show(slot, (endpoint) => {
        const { snapshot } =
          endpoint.kind === "lineage" ? endpoint.node : endpoint;
        return this.deps.loadScene(
          snapshot as unknown as SceneSnapshot,
          this.arrival(),
        );
      });
    } catch (error) {
      console.warn("Evolution comparison load failed unexpectedly.", error);
      result = { displayed: false, reason: "load-failed" };
    }
    if (!result.displayed && result.reason === "superseded") return;
    this.work = null;
    this.comparisonPending = false;
    if (result.displayed) {
      this.comparisonStatus = `Displaying ${slot} for comparison only.`;
      this.render();
      return;
    }
    this.comparisonStatus = comparisonFailure(slot, result.reason);
    if (result.reason !== "pruned-after-load") {
      this.sync();
      return;
    }
    comparison.invalidateDisplay();
    workspace.noteOutsideEdit();
    this.render();
  }

  /** End the comparison: the selected scene comes back on screen, and then
   * the pin to be cleared goes. */
  private async restoreSelection(
    clear?: EvolutionComparisonSlot,
  ): Promise<void> {
    const selected = this.selected();
    if (!this.family || !selected) return;
    const { comparison, workspace } = this.family;
    if (comparison.activeSlot === null && !this.comparisonPending) {
      if (clear === undefined) return;
      comparison.clear(clear);
      this.comparisonStatus = `${clear} cleared.`;
      this.sync();
      return;
    }
    this.workTicket += 1;
    this.work = "scene";
    this.comparisonPending = true;
    this.comparisonStatus = `Full canvas remains ${comparison.activeSlot ?? "on its current scene"} while selected ${selected.id} is restored.`;
    this.sync();
    let restored = false;
    try {
      const result = await comparison.restore(selected, (node) =>
        this.deps.loadScene(node.snapshot as SceneSnapshot, this.arrival()),
      );
      if (!result.restored && result.reason === "superseded") return;
      restored = result.restored;
    } catch (error) {
      console.warn("Evolution restore failed unexpectedly.", error);
    }
    this.work = null;
    this.comparisonPending = false;
    if (clear !== undefined) comparison.clear(clear);
    if (restored) {
      workspace.noteSelectionDisplayed();
      this.comparisonStatus = `${
        clear === undefined ? "Comparison ended" : `${clear} cleared`
      }; selected ${selected.id} restored.`;
    } else {
      workspace.noteOutsideEdit();
      this.comparisonStatus = NOT_RESTORED;
    }
    this.render();
  }

  private breed(primarySlot: EvolutionComparisonSlot): void {
    if (
      !this.family ||
      !this.selectedUnlessComparing() ||
      this.family.workspace.detached ||
      this.comparisonPending ||
      this.work !== null
    ) {
      return;
    }
    const { lineage, comparison } = this.family;
    if (breedingObstacle(lineage, comparison) !== null) return;
    const plan = planBreeding(
      lineage,
      comparison,
      primarySlot,
      this.nextBreedOrdinals,
    );
    if (!plan) return;
    const ticket = ++this.workTicket;
    this.work = "breeding";
    this.breedStatus = `Breeding ${primarySlot} primary with ${primarySlot === "A" ? "B" : "A"} secondary through deterministic quality gates…`;
    this.sync();
    this.deps.nextFrame(() => {
      if (ticket !== this.workTicket) return;
      this.breedStatus = READY_TO_BREED;
      const childId = this.stillPinned(plan) ? this.addBred(plan) : null;
      this.work = null;
      if (childId === null) this.sync();
      else void this.select(childId);
    });
  }

  private stillPinned({
    primarySlot,
    primary,
    secondary,
  }: EvolutionBreeding): boolean {
    const parents = pinnedParents(this.family!.comparison);
    if (!parents) return false;
    const [a, b] =
      primarySlot === "A" ? [primary, secondary] : [secondary, primary];
    return (
      sameEvolutionEndpoint(parents[0], a) &&
      sameEvolutionEndpoint(parents[1], b)
    );
  }

  /** Breed the planned child and keep it. Says what became of it, and returns
   * its id when it was kept. */
  private addBred(plan: EvolutionBreeding): string | null {
    const { lineage } = this.family!;
    const { primarySlot, primary, secondary, nodeSeed, childOrdinal } = plan;
    const bred = breedChild(plan, this.surfaceOnly);
    if (!bred.accepted) {
      this.breedStatus = `Breed refused: ${breedingFailure(bred)}.`;
      return null;
    }
    const { candidate } = bred;
    let added: AddLineageNodeResult;
    try {
      added = this.keep(candidate, (input) =>
        lineage.addCrossover(
          lineageParents(plan),
          {
            ...input,
            thumbnail: previewOf(
              candidate.snapshot,
              nodeSeed,
              `breed:${String(childOrdinal)}`,
            ),
            seed: nodeSeed,
            profile: {
              algorithm: CROSSOVER_ALGORITHM_VERSION,
              ...candidate.profile,
            },
          },
          primary.kind === "external" && secondary.kind === "external"
            ? { navigationAnchorId: lineage.currentId! }
            : {},
        ),
      );
    } catch (error) {
      this.breedStatus = `Breed was not retained: ${messageOf(error, "invalid lineage state")}.`;
      return null;
    }
    if (!added.added) {
      this.breedStatus = `Breed was not retained: lineage ${added.reason.replaceAll("-", " ")} reached.`;
      return null;
    }
    this.breedStatus = `Created ${added.node.id} from ordered ${primarySlot}/${primarySlot === "A" ? "B" : "A"} parents.`;
    return added.node.id;
  }

  private constrainToSurface(enabled: boolean): void {
    if (!this.family || !this.selectedUnlessComparing()) return;
    const { rootSurface } = this.family;
    const available = surfaceEligibilityHasRoute(rootSurface);
    this.surfaceOnly = enabled && available;
    if (this.work === "breeding") {
      this.stopWork();
      this.breedStatus =
        "Breed cancelled because the Surface-compatible policy changed.";
    }
    if (this.work === "tiles") this.render();
    // A scene that is loading goes on, and the dialog goes on saying so.
    if (this.work === "scene") return;
    this.sync(
      available
        ? `Surface-compatible generation ${this.surfaceOnly ? "enabled" : "disabled"}. Generate variations to use the new policy.`
        : (rootSurface.note ?? "This root has no supported Surface route."),
    );
  }

  private lock(domain: MutationDomain, locked: boolean): void {
    if (!this.selectedUnlessComparing() || !MUTATION_DOMAINS.includes(domain))
      return;
    if (locked) this.lockedDomains.add(domain);
    else this.lockedDomains.delete(domain);
    if (this.work === "tiles") {
      this.render();
      this.sync(
        "Trait locks changed. Generate variations to use the new profile.",
      );
    } else if (this.work === null) {
      this.sync("Trait locks updated for the next generated children.");
    }
  }
}

function releaseFrom(releases: Map<string, () => void>, id: string): void {
  const release = releases.get(id);
  releases.delete(id);
  release?.();
}

/** A scene's picture for a tile. */
function previewOf(
  scene: ImmutableSceneSnapshot,
  seed: number,
  name: number | string,
): Uint8ClampedArray<ArrayBuffer> {
  // Its maps are a stand-in for the construction: nothing rather than a
  // picture of something else.
  if (scene.sphereInversion !== undefined) {
    return new Uint8ClampedArray(PREVIEW_SIZE * PREVIEW_SIZE * 4);
  }
  return renderSystemThumb(
    morphSystemFromSnapshot(scene),
    PREVIEW_SIZE,
    mulberry32(
      deriveEvolutionSeed(["evolution-thumbnail-v1", seed, name, PREVIEW_SIZE]),
    ),
    (scene.schedule as HybridSchedule | undefined) ?? null,
  );
}

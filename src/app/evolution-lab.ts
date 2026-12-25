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
  type EvolutionMutationCandidateResult,
  type ImmutableSceneSnapshot,
} from "./evolution-candidate";
import { acquireEvolutionCollectionParent } from "./evolution-collection-parent";
import {
  EvolutionComparisonSession,
  evolutionComparisonEndpointMatchesSnapshot,
  type EvolutionComparisonEndpoint,
  sameEvolutionEndpoint,
  type EvolutionComparisonLoadResult,
  type EvolutionComparisonSlot,
} from "./evolution-comparison";
import { CROSSOVER_ALGORITHM_VERSION } from "./evolution-crossover";
import type { EvolutionCrossoverCandidateResult } from "./evolution-crossover-candidate";
import { evolutionSceneContentDigest } from "./evolution-identity";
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
  emptyTileReason,
  EVOLUTION_SLOTS,
  evolutionNodeLabel,
  evolutionWorkspaceView,
  noMorphStatus,
  type EmptyTileRefusal,
} from "./evolution-lab-view";
import {
  EvolutionLineage,
  type AddLineageNodeResult,
  type LineageNode,
} from "./evolution-lineage";
import {
  EvolutionPictures,
  type EvolutionPicturesDeps,
} from "./evolution-pictures";
import { mutationProvenance, rootProvenance } from "./evolution-provenance";
import { evaluateEvolutionSurfaceAdmission } from "./evolution-surface-constraint";
import {
  EvolutionWorkspaceSelection,
  promoteEvolutionSelection,
  type EvolutionSelectionResult,
} from "./evolution-workspace";
import { encodeScene, type SceneSnapshot } from "./persist";
import { sceneCustomMeshIds } from "./scene-mesh-assets";
import {
  deriveSurfaceDocumentEligibility,
  surfaceEligibilityHasRoute,
  type SurfaceEligibilityResult,
} from "./surface-eligibility";
import type { SurfaceLegForecastCopy } from "./surface-leg-verdict";
import type { Ui, UiHandlers } from "./ui";

const TILES = 8;
const ATTEMPTS_PER_TILE = 8;
/** Names the picture of a scene on screen that is none of the family's. */
const DISPLAYED = "displayed";

const FAMILY_FULL = "Lineage cap reached. Prune a branch or start a new root.";
const NOTHING_PINNED =
  "Pin the selected node as A or B to compare it full-canvas.";
const NOTHING_BRED =
  "Pin two scenes as A and B, choose which comes first, then breed a child.";
const READY_TO_BREED = "Choose which of A and B comes first, then breed.";
const NOT_RESTORED =
  "Selected node could not be restored. The displayed scene is detached; start a new root to continue.";

/** What the Lab needs of the rest of the app. */
export interface EvolutionLabDeps extends EvolutionPicturesDeps {
  readonly ui: Pick<
    Ui,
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
  /** Bring a scene on screen as a step that can be undone, in Surface or in
   * Points; false when it did not arrive. The Lab knows what it asked for, so
   * the app does not {@link EvolutionLab.reconcile} after this one. */
  readonly loadScene: (
    scene: SceneSnapshot,
    arrival: "morph" | "snap",
    renderer: "points" | "surface",
  ) => Promise<boolean>;
  /** Give up on a scene that is still on its way. */
  readonly cancelSceneLoad: () => void;
  readonly collection: Pick<SceneCollection, "all">;
  readonly saveToCollection: (encodedScene: string) => void;
  readonly hydrateMeshes: (ids: readonly CustomMeshAssetId[]) => Promise<void>;
  /** End what still moves the view: a root keeps the one it is opened on. */
  readonly settleView: () => void;
  /** The Timeline's keyframe from which the next one would morph in Surface,
   * encoded; null while there is none. */
  readonly morphKeyframe: () => string | null;
  /** The Timeline's word on the way from that keyframe to another scene. Takes
   * its time; a question that is no longer `current` need not be answered. */
  readonly morphVerdict: (
    from: string,
    to: string,
    current: () => boolean,
  ) => Promise<SurfaceLegForecastCopy | null>;
  readonly rollSeed: () => number;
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
  | "onEvolutionMorphConstraint"
>;

/** What there is once a first root was made. */
interface Family {
  readonly lineage: EvolutionLineage;
  readonly workspace: EvolutionWorkspaceSelection;
  readonly comparison: EvolutionComparisonSession;
  /** How Surface judges the root: it decides what the family may ask for. */
  rootSurface: SurfaceEligibilityResult;
}

/** Whether two cameras, or two 4D poses, are the same one. */
const same = (a: unknown, b: unknown): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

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
      this.pictures.rest();
    },
    onEvolutionLock: (domain, locked) => this.lock(domain, locked),
    onEvolutionSurfaceConstraint: (enabled) => this.constrainToSurface(enabled),
    onEvolutionMorphConstraint: (enabled) => this.constrainToMorphs(enabled),
  };

  private family: Family | null = null;
  private readonly pictures: EvolutionPictures;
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
  /** Holds only while there is a keyframe to morph from. */
  private morphOnly = false;
  private comparisonPending = false;
  private comparisonAnimate = true;
  private comparisonStatus = NOTHING_PINNED;
  private breedStatus = NOTHING_BRED;

  constructor(private readonly deps: EvolutionLabDeps) {
    this.pictures = new EvolutionPictures(deps);
  }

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

  /** The scene on screen may have changed without the Lab: an edit, Undo, a
   * load. Find it in the family, or say that it is none of it. The panel also
   * redraws for other reasons, as when Surface opens; the Lab then goes on with
   * what it is doing. */
  reconcile(): void {
    if (!this.family || this.reconcilingPaused || this.showsOwnScene()) return;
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
    if (comparison.active()) {
      comparison.invalidateDisplay();
      workspace.noteOutsideEdit();
      this.comparisonStatus =
        "Comparison ended because the displayed scene changed outside A/B. The lineage selection stayed unchanged and is now detached.";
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

  /** Whether the scene on screen is still the one that the Lab put there. */
  private showsOwnScene(): boolean {
    const { lineage, workspace, comparison } = this.family!;
    const pin = comparison.active()?.pin;
    const node = lineage.current();
    let shown: EvolutionComparisonEndpoint | null = null;
    if (pin) shown = pin.state === "available" ? pin.endpoint : null;
    else if (node && !workspace.detached)
      shown = { kind: "lineage", nodeId: node.id, node };
    return (
      shown !== null &&
      evolutionComparisonEndpointMatchesSnapshot(
        shown,
        this.deps.currentDocument(),
      )
    );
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
    this.reconcile();
    if (this.family) this.followView();
    else if (!this.startRoot()) return;
    ui.openMutations();
    this.render();
    if (this.selected()?.childIds.length === 0) this.fillTiles();
  }

  /** The view may have moved while the dialog was closed. Every scene that was
   * kept on the view of the selected one moves along, so that the tiles show the
   * scene as it is seen now and a pick does not turn it back. A scene that was
   * bred out of the collection keeps the view it brought. */
  private followView(): void {
    const { lineage, workspace, comparison } = this.family!;
    const selected = lineage.current();
    if (!selected || workspace.detached || comparison.active()) return;
    const { camera, fourD } = this.deps.currentDocument();
    const before = selected.snapshot;
    for (const { id, snapshot } of lineage.all()) {
      const goesAlong = (part: "camera" | "fourD"): boolean =>
        id === selected.id ||
        (snapshot[part] !== undefined && same(snapshot[part], before[part]));
      const scene = { ...snapshot } as SceneSnapshot;
      if (camera && goesAlong("camera")) scene.camera = camera;
      if (fourD && goesAlong("fourD")) scene.fourD = fourD;
      if (
        same(scene.camera, snapshot.camera) &&
        same(scene.fourD, snapshot.fourD)
      )
        continue;
      lineage.reframe(id, {
        snapshot: scene,
        encodedScene: encodeScene(scene),
      });
      this.pictures.forget(id);
    }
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
          onRelease: ({ id }) => {
            releaseFrom(this.nodeReleases, id);
            this.pictures.forget(id);
          },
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
          morphOnly: this.morphOnly,
          morphKeyframe: this.deps.morphKeyframe() !== null,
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
    this.emptyTiles();
    const selected = this.selected();
    if (!this.family || !selected) return;
    const { lineage, workspace } = this.family;
    if (workspace.detached) {
      this.pictures.forget(DISPLAYED);
      this.pictures.show(DISPLAYED, this.deps.currentDocument(), (picture) =>
        ui.setMutationCurrent(picture, "displayed"),
      );
    } else {
      this.showCurrent(selected);
      selected.childIds.slice(-TILES).forEach((id, tile) => {
        const child = lineage.node(id);
        if (child) this.showTile(tile, child);
      });
    }
    this.sync();
  }

  private emptyTiles(): void {
    this.tileNodeIds = [];
    this.pictures.clear();
    this.deps.ui.resetMutationCells();
  }

  private showCurrent(node: LineageNode): void {
    this.pictures.show(node.id, node.snapshot as SceneSnapshot, (picture) =>
      this.deps.ui.setMutationCurrent(picture, "current"),
    );
  }

  private showTile(tile: number, child: LineageNode): void {
    this.tileNodeIds[tile] = child.id;
    const label = `Load retained ${evolutionNodeLabel(child, tile).toLowerCase()}`;
    this.pictures.show(child.id, child.snapshot as SceneSnapshot, (picture) =>
      this.deps.ui.setMutationCell(
        tile,
        picture,
        child.profile.wildcard === true,
        label,
      ),
    );
  }

  /** Bring a scene of the family on screen the way its picture shows it. */
  private load(
    snapshot: ImmutableSceneSnapshot,
    arrival: "morph" | "snap",
  ): Promise<boolean> {
    const scene = snapshot as SceneSnapshot;
    return this.deps.loadScene(
      scene,
      arrival,
      this.pictures.rendererFor(scene),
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
    const morphFrom = this.morphFrom();
    this.emptyTiles();
    this.showCurrent(parent);
    this.work = "tiles";
    this.sync("Generating retained children…");

    let tile = 0;
    /** What was wrong with each try for the tile so far. */
    let refusals: EmptyTileRefusal[] = [];
    let unmorphed: string | null = null;
    const finish = (status: string): void => {
      this.work = null;
      this.sync(status);
    };
    const step = async (): Promise<void> => {
      if (ticket !== this.workTicket) return;
      const attempt = refusals.length;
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
      let refusal: EmptyTileRefusal | null = null;
      if (!made.accepted) {
        refusal = made.rejection.reason;
      } else if (
        !evaluateEvolutionSurfaceAdmission(
          made.candidate.snapshot as unknown as SceneSnapshot,
          this.surfaceOnly,
        ).admitted
      ) {
        refusal = "surface-incompatible";
      } else if (morphFrom !== null) {
        const why = await this.whyNoMorph(
          morphFrom,
          made.candidate.snapshot,
          ticket,
        );
        if (ticket !== this.workTicket) return;
        if (why !== null) {
          refusal = "no-morph";
          unmorphed = why;
        }
      }
      if (refusal !== null) refusals.push(refusal);
      const decision = decideEvolutionMutationAttempt(
        attempt,
        ATTEMPTS_PER_TILE,
        made.accepted ? made : null,
        refusal === null,
      );
      if (decision.kind === "retry") {
        nextFrame(() => void step());
        return;
      }
      if (decision.kind === "admit") {
        const full = this.addTile(tile, parent, decision.candidate);
        if (full !== null) {
          finish(full);
          return;
        }
      } else {
        ui.setMutationCellUnavailable(
          tile,
          emptyTileReason(refusals, lockedDomains.length > 0),
        );
      }
      tile += 1;
      refusals = [];
      if (tile < TILES) nextFrame(() => void step());
      else
        finish(
          unmorphed !== null && this.tileNodeIds.length === 0
            ? unmorphed
            : "Eight-child generation pass complete.",
        );
    };
    nextFrame(() => void step());
  }

  /** The keyframe that new children have to morph from, while they have to. */
  private morphFrom(): string | null {
    return this.morphOnly ? this.deps.morphKeyframe() : null;
  }

  /** Why a scene does not morph from the keyframe, for the dialog to say, or
   * null when it does. */
  private async whyNoMorph(
    keyframe: string,
    scene: ImmutableSceneSnapshot,
    ticket: number,
  ): Promise<string | null> {
    const verdict = await this.deps.morphVerdict(
      keyframe,
      encodeScene(scene as unknown as SceneSnapshot),
      () => ticket === this.workTicket,
    );
    return verdict?.tone === "ok" ? null : noMorphStatus(verdict?.text ?? "");
  }

  /** Keep a child and show it. Returns why no further one can be kept. */
  private addTile(
    tile: number,
    parent: LineageNode,
    made: EvolutionMutationCandidateResult & { accepted: true },
  ): string | null {
    const { candidate } = made;
    let added: AddLineageNodeResult;
    try {
      added = this.keep(candidate, (input) =>
        this.family!.lineage.addMutation(parent.id, {
          ...input,
          seed: candidate.nodeSeed,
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
        this.load(node.snapshot, "morph"),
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
    // Closed in the meantime, the dialog draws its tiles when it opens again.
    if (!this.deps.ui.mutationsOpen()) return;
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
        return this.load(snapshot, this.arrival());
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
        this.load(node.snapshot, this.arrival()),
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
    this.breedStatus = `Breeding ${primarySlot} with ${primarySlot === "A" ? "B" : "A"}…`;
    this.sync();
    this.deps.nextFrame(() => void this.breedPlanned(plan, ticket));
  }

  private async breedPlanned(
    plan: EvolutionBreeding,
    ticket: number,
  ): Promise<void> {
    if (ticket !== this.workTicket) return;
    const morphFrom = this.morphFrom();
    const bred = this.stillPinned(plan)
      ? await breedChild(
          plan,
          this.surfaceOnly,
          morphFrom === null
            ? undefined
            : (child) => this.whyNoMorph(morphFrom, child, ticket),
        )
      : null;
    if (ticket !== this.workTicket) return;
    this.breedStatus = READY_TO_BREED;
    // A pin can be cleared while its child is still looked at.
    const childId =
      bred && this.stillPinned(plan) ? this.addBred(plan, bred) : null;
    this.work = null;
    if (childId === null) this.sync();
    else void this.select(childId);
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

  /** Keep the child of the pair. Says what became of it, and returns its id
   * when it was kept. */
  private addBred(
    plan: EvolutionBreeding,
    bred: EvolutionCrossoverCandidateResult,
  ): string | null {
    const { lineage } = this.family!;
    const { primarySlot, primary, secondary, nodeSeed } = plan;
    if (!bred.accepted) {
      this.breedStatus = breedingFailure(bred);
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
    this.startOver(
      !available
        ? (rootSurface.note ?? "This root has no supported Surface route.")
        : this.surfaceOnly
          ? "New children will be ones that Surface can draw. Generate variations to see them."
          : "New children no longer have to be ones that Surface can draw.",
    );
  }

  private constrainToMorphs(enabled: boolean): void {
    if (!this.selectedUnlessComparing()) return;
    this.morphOnly = enabled;
    this.startOver(
      enabled
        ? "New children will morph from the last keyframe. Generate variations to see them."
        : "New children no longer have to morph from the last keyframe.",
    );
  }

  /** What new children have to be has changed: the ones in the making are
   * dropped. */
  private startOver(status: string): void {
    if (this.work === "breeding") {
      this.stopWork();
      this.breedStatus =
        "Breeding stopped: what a child has to be has changed.";
    }
    if (this.work === "tiles") this.render();
    // A scene that is loading goes on, and the dialog goes on saying so.
    if (this.work !== "scene") this.sync(status);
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

/** Evolution workspace and its nine preview cells. EvolutionLab owns
 * history, generation and the tickets that invalidate stale previews. */
import {
  EvolutionSweepPanel,
  type EvolutionSweepHandlers,
} from "./evolution-sweep-panel";
import { repaintWhenEmptied } from "../browser/scene-image";
import type { DialogFocus } from "./dialog-focus";

import type { MutationDomain } from "../remix/mutate-streams";
import type { EvolutionComparisonSlot } from "./evolution-comparison";
import type { EvolutionPicture } from "./evolution-pictures";

export interface EvolutionBranchOption {
  readonly id: string;
  readonly label: string;
}

export interface EvolutionWorkspaceView {
  readonly detached: boolean;
  readonly busy: boolean;
  readonly nodeCount: number;
  readonly nodeCap: number;
  readonly currentLabel: string;
  readonly backLabel: string;
  readonly canBack: boolean;
  readonly canForward: boolean;
  readonly branches: readonly EvolutionBranchOption[];
  readonly selectedBranchId: string | null;
  readonly lockedDomains: readonly MutationDomain[];
  readonly surfaceConstraintChecked: boolean;
  readonly surfaceConstraintAvailable: boolean;
  readonly surfaceConstraintNote: string;
  readonly morphConstraintChecked: boolean;
  readonly morphConstraintAvailable: boolean;
  readonly morphConstraintNote: string;
  readonly comparisonPins: readonly {
    readonly slot: EvolutionComparisonSlot;
    readonly state: "empty" | "available" | "missing";
    readonly label: string;
  }[];
  readonly comparisonActive: EvolutionComparisonSlot | null;
  readonly comparisonPending: boolean;
  readonly comparisonAnimate: boolean;
  readonly comparisonStatus: string;
  readonly collectionScenes: readonly {
    readonly id: string;
    readonly label: string;
  }[];
  readonly breedReady: boolean;
  readonly breedStatus: string;
  readonly status: string;
}

export interface EvolutionHandlers extends EvolutionSweepHandlers {
  /** "🧬 Mutate" was clicked: open the mutation-grid modal. The app builds
   * the candidates and fills the cells via `openMutations` /
   * `setMutationCell`. */
  onOpenMutations: () => void;
  /** A mutation cell was clicked: load candidate `index` (0..7) — a normal
   * undoable replace-load, morphing in like Surprise Me — after which the
   * app re-seeds the grid around the pick. */
  onMutationPick: (index: number) => void;
  /** The mutation modal's "↻ Mutate again" was clicked: roll eight fresh
   * candidates from the same current system. */
  onMutateAgain: () => void;
  /** Navigate to the selected node's first parent through the exact async
   * scene-load transaction. */
  onEvolutionBack: () => void;
  /** Follow the selected node's remembered or chosen child branch. */
  onEvolutionForward: () => void;
  /** Choose one retained direct-child branch. */
  onEvolutionBranch: (nodeId: string) => void;
  /** Prune the branch currently chosen in the retained-child picker. */
  onEvolutionPrune: (nodeId: string) => void;
  /** Replace the graph with the displayed document as a new session root. */
  onEvolutionReset: () => void;
  /** Explicitly promote the exact selected node into Collection. */
  onEvolutionSave: () => void;
  /** Pin/replace one comparison endpoint with the graph-selected node. */
  onEvolutionComparePin: (slot: EvolutionComparisonSlot) => void;
  /** Pin/replace one comparison endpoint with an exact Collection scene. */
  onEvolutionCompareCollectionPin: (
    slot: EvolutionComparisonSlot,
    collectionId: string,
  ) => void;
  /** Load one pinned endpoint as an explicit full-canvas display override. */
  onEvolutionCompareShow: (slot: EvolutionComparisonSlot) => void;
  /** Clear one comparison pin, restoring selection first when needed. */
  onEvolutionCompareClear: (slot: EvolutionComparisonSlot) => void;
  /** Exit the display override by restoring the graph-selected node. */
  onEvolutionCompareExit: () => void;
  /** Enable existing system morph feedback for comparison loads only. */
  onEvolutionCompareAnimate: (enabled: boolean) => void;
  /** Breed the ordered A/B endpoints, naming which slot is the primary. */
  onEvolutionBreed: (primarySlot: EvolutionComparisonSlot) => void;
  /** The Evolution Lab modal closed; ambient view motion may resume without
   * changing the user's stored preference. */
  onEvolutionClose: () => void;
  /** Lock one seeded mutation domain for future generated children. */
  onEvolutionLock: (domain: MutationDomain, locked: boolean) => void;
  /** Require future mutation/crossover children to retain a capability-neutral
   * Surface route. */
  onEvolutionSurfaceConstraint: (enabled: boolean) => void;
  onEvolutionMorphConstraint: (enabled: boolean) => void;
}

export class EvolutionPanel {
  readonly sweep: EvolutionSweepPanel;
  private handlers: EvolutionHandlers | null = null;
  // Mutation grid: the Presets section's "🧬 Mutate" button and the 3×3 modal
  // it opens — the gallery modal's chrome with a fixed grid of candidate
  // cells the app fills progressively (setMutationCell). DOM order is 0..8
  // with the CENTER (4) an inert current-system cell; candidate index i
  // (0..7) maps around it.
  private readonly mutateBtn: HTMLButtonElement;
  private readonly mutationModal: HTMLElement;
  private readonly mutationBackdrop: HTMLElement;
  private readonly mutationCloseBtn: HTMLButtonElement;
  private readonly mutationAgainBtn: HTMLButtonElement;
  private readonly mutationGrid: HTMLElement;
  private readonly evolutionBackBtn: HTMLButtonElement;
  private readonly evolutionForwardBtn: HTMLButtonElement;
  private readonly evolutionBranchSelect: HTMLSelectElement;
  private readonly evolutionPruneBtn: HTMLButtonElement;
  private readonly evolutionResetBtn: HTMLButtonElement;
  private readonly evolutionSaveBtn: HTMLButtonElement;
  private readonly evolutionStatus: HTMLElement;
  private readonly evolutionCount: HTMLElement;
  private readonly evolutionLockInputs: readonly HTMLInputElement[];
  private readonly evolutionSurfaceCompatible: HTMLInputElement;
  private readonly evolutionSurfaceCompatibilityNote: HTMLElement;
  private readonly evolutionMorphs: HTMLInputElement;
  private readonly evolutionMorphsNote: HTMLElement;
  private readonly evolutionComparePinA: HTMLButtonElement;
  private readonly evolutionComparePinB: HTMLButtonElement;
  private readonly evolutionCompareShowA: HTMLButtonElement;
  private readonly evolutionCompareShowB: HTMLButtonElement;
  private readonly evolutionCompareClearA: HTMLButtonElement;
  private readonly evolutionCompareClearB: HTMLButtonElement;
  private readonly evolutionCompareLabelA: HTMLElement;
  private readonly evolutionCompareLabelB: HTMLElement;
  private readonly evolutionCompareCollectionSelect: HTMLSelectElement;
  private readonly evolutionCompareCollectionPinA: HTMLButtonElement;
  private readonly evolutionCompareCollectionPinB: HTMLButtonElement;
  private readonly evolutionCompareExit: HTMLButtonElement;
  private readonly evolutionCompareAnimate: HTMLInputElement;
  private readonly evolutionCompare: HTMLDetailsElement;
  private readonly evolutionCompareSummary: HTMLElement;
  private readonly evolutionCompareStatus: HTMLElement;
  private readonly evolutionBreedOrder: HTMLSelectElement;
  private readonly evolutionBreedBtn: HTMLButtonElement;
  private readonly evolutionBreedStatus: HTMLElement;
  private evolutionComparisonActive: EvolutionComparisonSlot | null = null;
  private evolutionComparisonPending = false;
  /** The eight candidate cell buttons, by candidate index; rebuilt by
   * {@link resetMutationCells}. */
  private mutationCells: HTMLButtonElement[] = [];
  /** The inert center cell showing the system being mutated. */
  private mutationCenter: HTMLElement | null = null;

  constructor(
    private readonly doc: Document,
    private readonly focus: DialogFocus,
    byId: <T extends HTMLElement>(id: string) => T,
  ) {
    this.sweep = new EvolutionSweepPanel(
      doc,
      byId,
      (picture) => this.mutationPicture(picture),
      () => this.handlers,
    );
    this.mutateBtn = byId("mutateBtn");
    this.mutationModal = byId("mutationModal");
    this.mutationBackdrop = byId("mutationBackdrop");
    this.mutationCloseBtn = byId("mutationCloseBtn");
    this.mutationAgainBtn = byId("mutationAgainBtn");
    this.mutationGrid = byId("mutationGrid");
    this.evolutionBackBtn = byId("evolutionBackBtn");
    this.evolutionForwardBtn = byId("evolutionForwardBtn");
    this.evolutionBranchSelect = byId("evolutionBranchSelect");
    this.evolutionPruneBtn = byId("evolutionPruneBtn");
    this.evolutionResetBtn = byId("evolutionResetBtn");
    this.evolutionSaveBtn = byId("evolutionSaveBtn");
    this.evolutionStatus = byId("evolutionStatus");
    this.evolutionCount = byId("evolutionCount");
    this.evolutionSurfaceCompatible = byId("evolutionSurfaceCompatible");
    this.evolutionSurfaceCompatibilityNote = byId(
      "evolutionSurfaceCompatibilityNote",
    );
    this.evolutionMorphs = byId("evolutionMorphs");
    this.evolutionMorphsNote = byId("evolutionMorphsNote");
    this.evolutionComparePinA = byId("evolutionComparePinA");
    this.evolutionComparePinB = byId("evolutionComparePinB");
    this.evolutionCompareShowA = byId("evolutionCompareShowA");
    this.evolutionCompareShowB = byId("evolutionCompareShowB");
    this.evolutionCompareClearA = byId("evolutionCompareClearA");
    this.evolutionCompareClearB = byId("evolutionCompareClearB");
    this.evolutionCompareLabelA = byId("evolutionCompareLabelA");
    this.evolutionCompareLabelB = byId("evolutionCompareLabelB");
    this.evolutionCompareCollectionSelect = byId(
      "evolutionCompareCollectionSelect",
    );
    this.evolutionCompareCollectionPinA = byId(
      "evolutionCompareCollectionPinA",
    );
    this.evolutionCompareCollectionPinB = byId(
      "evolutionCompareCollectionPinB",
    );
    this.evolutionCompareExit = byId("evolutionCompareExit");
    this.evolutionCompareAnimate = byId("evolutionCompareAnimate");
    this.evolutionCompare = byId("evolutionCompare");
    this.evolutionCompareSummary = byId("evolutionCompareTitle");
    this.evolutionCompareStatus = byId("evolutionCompareStatus");
    this.evolutionBreedOrder = byId("evolutionBreedOrder");
    this.evolutionBreedBtn = byId("evolutionBreedBtn");
    this.evolutionBreedStatus = byId("evolutionBreedStatus");
    this.evolutionLockInputs = Array.from(
      this.doc.querySelectorAll<HTMLInputElement>(
        "#evolutionLocks input[data-evolution-domain]",
      ),
    );
  }
  bind(handlers: EvolutionHandlers): void {
    this.handlers = handlers;
    this.mutateBtn.addEventListener("click", () => handlers.onOpenMutations());
    this.mutationAgainBtn.addEventListener("click", () =>
      handlers.onMutateAgain(),
    );
    this.evolutionBackBtn.addEventListener("click", () =>
      handlers.onEvolutionBack(),
    );
    this.evolutionForwardBtn.addEventListener("click", () =>
      handlers.onEvolutionForward(),
    );
    this.evolutionBranchSelect.addEventListener("change", () => {
      const id = this.evolutionBranchSelect.value;
      if (id !== "") handlers.onEvolutionBranch(id);
    });
    this.evolutionPruneBtn.addEventListener("click", () => {
      const id = this.evolutionBranchSelect.value;
      if (id !== "") handlers.onEvolutionPrune(id);
    });
    this.evolutionResetBtn.addEventListener("click", () =>
      handlers.onEvolutionReset(),
    );
    this.evolutionSaveBtn.addEventListener("click", () =>
      handlers.onEvolutionSave(),
    );
    this.evolutionComparePinA.addEventListener("click", () =>
      handlers.onEvolutionComparePin("A"),
    );
    this.evolutionComparePinB.addEventListener("click", () =>
      handlers.onEvolutionComparePin("B"),
    );
    this.evolutionCompareCollectionPinA.addEventListener("click", () => {
      const id = this.evolutionCompareCollectionSelect.value;
      if (id !== "") handlers.onEvolutionCompareCollectionPin("A", id);
    });
    this.evolutionCompareCollectionPinB.addEventListener("click", () => {
      const id = this.evolutionCompareCollectionSelect.value;
      if (id !== "") handlers.onEvolutionCompareCollectionPin("B", id);
    });
    this.evolutionCompareShowA.addEventListener("click", () =>
      handlers.onEvolutionCompareShow("A"),
    );
    this.evolutionCompareShowB.addEventListener("click", () =>
      handlers.onEvolutionCompareShow("B"),
    );
    this.evolutionCompareClearA.addEventListener("click", () =>
      handlers.onEvolutionCompareClear("A"),
    );
    this.evolutionCompareClearB.addEventListener("click", () =>
      handlers.onEvolutionCompareClear("B"),
    );
    this.evolutionCompareExit.addEventListener("click", () =>
      handlers.onEvolutionCompareExit(),
    );
    this.evolutionCompareAnimate.addEventListener("change", () =>
      handlers.onEvolutionCompareAnimate(this.evolutionCompareAnimate.checked),
    );
    this.evolutionCompareSummary.addEventListener("click", (event) => {
      if (
        this.evolutionComparisonActive !== null ||
        this.evolutionComparisonPending
      ) {
        event.preventDefault();
      }
    });
    this.evolutionBreedBtn.addEventListener("click", () =>
      handlers.onEvolutionBreed(
        this.evolutionBreedOrder.value as EvolutionComparisonSlot,
      ),
    );
    this.evolutionSurfaceCompatible.addEventListener("change", () =>
      handlers.onEvolutionSurfaceConstraint(
        this.evolutionSurfaceCompatible.checked,
      ),
    );
    this.evolutionMorphs.addEventListener("change", () =>
      handlers.onEvolutionMorphConstraint(this.evolutionMorphs.checked),
    );
    for (const input of this.evolutionLockInputs) {
      input.addEventListener("change", () => {
        const domain = input.dataset.evolutionDomain as MutationDomain;
        handlers.onEvolutionLock(domain, input.checked);
      });
    }
    this.mutationCloseBtn.addEventListener("click", () =>
      this.closeMutations(),
    );
    this.mutationBackdrop.addEventListener("click", () =>
      this.closeMutations(),
    );
  }
  /** Open the mutation-grid modal with all nine cells reset to placeholders,
   * arm Escape-to-close and trap focus. The app fills the cells as it builds
   * candidates — {@link setMutationCurrent} / {@link setMutationCell} — and
   * the ring is recomputed per keystroke, so a cell enabled after open is
   * tabbable. */
  openMutations(): void {
    this.resetMutationCells();
    this.evolutionCompare.open = false;
    this.mutationModal.classList.remove("hidden");
    this.focus.trap(this.mutationModal, this.mutationCloseBtn, () =>
      this.closeMutations(),
    );
  }

  /** Hide the mutation modal, drop its focus stack entry and restore
   * focus to whatever opened it — skipped while the export modal still
   * stands above (see `DialogFocus.release`). Idempotent. */
  closeMutations(): void {
    if (this.mutationModal.classList.contains("hidden")) return;
    // A display override must stay explicit. Escape, backdrop, and close all
    // become "exit comparison" first; a second dismissal can close the Lab
    // after the selected node has been restored or detachment is visible.
    if (
      this.evolutionComparisonActive !== null ||
      this.evolutionComparisonPending
    ) {
      this.handlers?.onEvolutionCompareExit();
      return;
    }
    this.mutationModal.classList.add("hidden");
    this.focus.release(this.mutationModal);
    this.handlers?.onEvolutionClose();
  }

  /** Whether the mutation modal is on screen. The app's progressive cell
   * builder checks this each step so closing the modal ends the build. */
  mutationsOpen(): boolean {
    return !this.mutationModal.classList.contains("hidden");
  }

  /** Reflect the retained lineage controls without rebuilding thumbnail
   * cells. All controls remain native buttons/selects/checkboxes, so touch,
   * keyboard activation, and the modal's dynamic focus ring share one path. */
  setEvolutionWorkspace(view: EvolutionWorkspaceView): void {
    // A successful endpoint switch disables the button that initiated it.
    // Capture that focus before updating `disabled`: browsers otherwise move
    // it to BODY, temporarily breaking this aria-modal dialog's focus
    // continuity until the user presses Tab again.
    const focusedComparisonSwitch =
      this.doc.activeElement === this.evolutionCompareShowA
        ? this.evolutionCompareShowA
        : this.doc.activeElement === this.evolutionCompareShowB
          ? this.evolutionCompareShowB
          : null;
    const comparing = view.comparisonActive !== null;
    const comparisonOccupied = comparing || view.comparisonPending;
    this.sweep.setToggleDisabled(view.busy || comparisonOccupied);
    this.evolutionComparisonActive = view.comparisonActive;
    this.evolutionComparisonPending = view.comparisonPending;
    this.evolutionCompareSummary.setAttribute(
      "aria-disabled",
      String(comparisonOccupied),
    );
    if (comparisonOccupied) this.evolutionCompare.open = true;
    this.mutationModal.classList.toggle("mutation-modal-comparing", comparing);
    this.evolutionBackBtn.textContent = view.backLabel;
    this.evolutionBackBtn.disabled =
      view.detached || view.busy || comparing || !view.canBack;
    this.evolutionForwardBtn.disabled =
      view.detached || view.busy || comparing || !view.canForward;
    this.evolutionAgainBtnState(view);
    this.evolutionSaveBtn.disabled = view.detached || view.busy || comparing;
    this.evolutionResetBtn.disabled = view.busy || comparing;
    this.evolutionCount.textContent = `${String(view.nodeCount)} / ${String(view.nodeCap)} nodes`;
    this.evolutionStatus.textContent = view.status;

    const selected = view.selectedBranchId;
    this.evolutionBranchSelect.replaceChildren();
    if (view.branches.length === 0) {
      const empty = this.doc.createElement("option");
      empty.value = "";
      empty.textContent = "No retained children";
      this.evolutionBranchSelect.appendChild(empty);
    } else {
      for (const branch of view.branches) {
        const option = this.doc.createElement("option");
        option.value = branch.id;
        option.textContent = branch.label;
        this.evolutionBranchSelect.appendChild(option);
      }
      this.evolutionBranchSelect.value =
        selected !== null &&
        view.branches.some((entry) => entry.id === selected)
          ? selected
          : view.branches[0].id;
    }
    const branchUnavailable =
      view.detached || view.busy || comparing || view.branches.length === 0;
    this.evolutionBranchSelect.disabled = branchUnavailable;
    this.evolutionPruneBtn.disabled = branchUnavailable;

    const locks = new Set(view.lockedDomains);
    for (const input of this.evolutionLockInputs) {
      input.checked = locks.has(
        input.dataset.evolutionDomain as MutationDomain,
      );
      input.disabled = view.detached || comparing;
    }
    this.evolutionSurfaceCompatible.checked =
      view.surfaceConstraintAvailable && view.surfaceConstraintChecked;
    // Like the trait locks, this and the next stay operable during a progressive
    // build: their handlers invalidate the build token before stale work can
    // commit.
    this.evolutionSurfaceCompatible.disabled =
      view.detached || comparing || !view.surfaceConstraintAvailable;
    this.evolutionSurfaceCompatibilityNote.textContent =
      view.surfaceConstraintNote;
    this.evolutionMorphs.checked =
      view.morphConstraintAvailable && view.morphConstraintChecked;
    this.evolutionMorphs.disabled =
      view.detached || comparing || !view.morphConstraintAvailable;
    this.evolutionMorphsNote.textContent = view.morphConstraintNote;

    const pins = new Map(view.comparisonPins.map((pin) => [pin.slot, pin]));
    const pinA = pins.get("A");
    const pinB = pins.get("B");
    if (!pinA || !pinB)
      throw new Error("Evolution comparison requires A and B");
    this.evolutionCompareLabelA.textContent = pinA.label;
    this.evolutionCompareLabelB.textContent = pinB.label;

    const selectedCollectionId = this.evolutionCompareCollectionSelect.value;
    this.evolutionCompareCollectionSelect.replaceChildren();
    if (view.collectionScenes.length === 0) {
      const empty = this.doc.createElement("option");
      empty.value = "";
      empty.textContent = "No Collection scenes";
      this.evolutionCompareCollectionSelect.appendChild(empty);
    } else {
      for (const scene of view.collectionScenes) {
        const option = this.doc.createElement("option");
        option.value = scene.id;
        option.textContent = scene.label;
        this.evolutionCompareCollectionSelect.appendChild(option);
      }
      this.evolutionCompareCollectionSelect.value = view.collectionScenes.some(
        (scene) => scene.id === selectedCollectionId,
      )
        ? selectedCollectionId
        : view.collectionScenes[0].id;
    }
    const collectionUnavailable =
      view.detached ||
      view.busy ||
      comparisonOccupied ||
      view.collectionScenes.length === 0;
    this.evolutionCompareCollectionSelect.disabled = collectionUnavailable;
    this.evolutionCompareCollectionPinA.disabled = collectionUnavailable;
    this.evolutionCompareCollectionPinB.disabled = collectionUnavailable;
    this.evolutionComparePinA.disabled =
      view.detached || view.busy || comparing;
    this.evolutionComparePinB.disabled =
      view.detached || view.busy || comparing;
    // Endpoint switches and Exit deliberately stay available during a load;
    // the app's independent request tickets make rapid input latest-wins.
    this.evolutionCompareShowA.disabled =
      view.detached ||
      pinA.state !== "available" ||
      (view.comparisonActive === "A" && !view.comparisonPending);
    this.evolutionCompareShowB.disabled =
      view.detached ||
      pinB.state !== "available" ||
      (view.comparisonActive === "B" && !view.comparisonPending);
    this.evolutionCompareClearA.disabled = view.busy || pinA.state === "empty";
    this.evolutionCompareClearB.disabled = view.busy || pinB.state === "empty";
    this.evolutionCompareExit.disabled =
      view.comparisonActive === null && !view.comparisonPending;
    if (comparing && focusedComparisonSwitch?.disabled) {
      const otherSwitch =
        focusedComparisonSwitch === this.evolutionCompareShowA
          ? this.evolutionCompareShowB
          : this.evolutionCompareShowA;
      (otherSwitch.disabled ? this.evolutionCompareExit : otherSwitch).focus();
    }
    this.evolutionCompareAnimate.checked = view.comparisonAnimate;
    this.evolutionCompareAnimate.disabled = view.detached;
    this.evolutionCompareStatus.textContent = view.comparisonStatus;
    const hasBreedParents =
      pinA.state === "available" && pinB.state === "available";
    const breedUnavailable =
      view.detached ||
      view.busy ||
      comparisonOccupied ||
      !view.breedReady ||
      !hasBreedParents;
    this.evolutionBreedOrder.disabled = breedUnavailable;
    this.evolutionBreedBtn.disabled = breedUnavailable;
    this.evolutionBreedStatus.textContent = view.breedStatus;
    this.mutationCloseBtn.setAttribute(
      "aria-label",
      comparing || view.comparisonPending
        ? "Exit comparison and restore selected node"
        : "Close Evolution Lab",
    );
    this.mutationModal.setAttribute(
      "aria-label",
      comparing
        ? `Evolution Lab comparison, displaying ${view.comparisonActive}`
        : view.comparisonPending
          ? "Evolution Lab, loading comparison endpoint"
          : view.detached
            ? "Evolution Lab detached from the displayed scene"
            : `Evolution Lab, ${view.currentLabel}`,
    );
  }

  private evolutionAgainBtnState(view: EvolutionWorkspaceView): void {
    this.mutationAgainBtn.disabled =
      view.detached ||
      view.busy ||
      view.comparisonActive !== null ||
      view.nodeCount >= view.nodeCap;
  }
  /**
   * Rebuild the 3×3 mutation grid as placeholders: an inert "current" center
   * (DOM position 4) plus eight disabled candidate buttons, enabled as their
   * thumbnails land ({@link setMutationCell}). Called on open and again on
   * every re-seed (a pick or "↻ Mutate again"). All DOM via createElement,
   * like {@link renderGallery}.
   */
  resetMutationCells(): void {
    this.mutationCells = [];
    this.mutationGrid.replaceChildren();
    for (let dom = 0; dom < 9; dom++) {
      if (dom === 4) {
        const center = this.doc.createElement("div");
        center.className = "mutation-cell mutation-cell-current";
        center.append(this.mutationPlaceholder(), this.mutationTag("current"));
        this.mutationCenter = center;
        this.mutationGrid.appendChild(center);
        continue;
      }
      const index = dom < 4 ? dom : dom - 1;
      const cell = this.doc.createElement("button");
      cell.type = "button";
      cell.className = "mutation-cell";
      cell.disabled = true;
      cell.setAttribute("aria-label", `Load mutation ${index + 1}`);
      cell.appendChild(this.mutationPlaceholder());
      cell.addEventListener("click", () =>
        this.handlers?.onMutationPick(index),
      );
      this.mutationCells[index] = cell;
      this.mutationGrid.appendChild(cell);
    }
  }

  /** Fill the center cell with the current system's picture, or a word. */
  setMutationCurrent(picture: EvolutionPicture, tag = "current"): void {
    this.mutationCenter?.replaceChildren(
      this.mutationPicture(picture),
      this.mutationTag(tag),
    );
  }

  /** Fill candidate cell `index` (0..7) with its picture, or a word until it
   * has one, and enable its button; `wild` tags the grid's one bolder wildcard
   * mutation. */
  setMutationCell(
    index: number,
    picture: EvolutionPicture,
    wild: boolean,
    retainedLabel?: string,
  ): void {
    const cell = this.mutationCells[index];
    if (!cell) return;
    cell.replaceChildren(this.mutationPicture(picture));
    if (wild) {
      cell.appendChild(this.mutationTag("wild"));
      cell.setAttribute(
        "aria-label",
        retainedLabel ?? `Load wildcard mutation ${index + 1}`,
      );
    } else if (retainedLabel) {
      cell.setAttribute("aria-label", retainedLabel);
    }
    cell.disabled = false;
  }

  /** Leave a failed progressive slot inert while explaining why it did not
   * become a retained node. */
  setMutationCellUnavailable(index: number, reason: string): void {
    const cell = this.mutationCells[index];
    if (!cell) return;
    cell.replaceChildren(this.mutationPlaceholder(reason));
    cell.setAttribute("aria-label", reason);
    cell.title = reason;
    cell.disabled = true;
  }

  private mutationPlaceholder(text = "…"): HTMLElement {
    const empty = this.doc.createElement("div");
    empty.className = "mutation-cell-empty";
    empty.textContent = text;
    return empty;
  }

  private mutationTag(text: string): HTMLElement {
    const tag = this.doc.createElement("span");
    tag.className = "mutation-cell-tag";
    tag.textContent = text;
    return tag;
  }

  /** jsdom — the DOM test environment — has no 2d context, so the canvas
   * simply stays blank there. */
  private mutationPicture(picture: EvolutionPicture): HTMLElement {
    if (typeof picture === "string") return this.mutationPlaceholder(picture);
    const size = Math.sqrt(picture.pixels.length / 4);
    const canvas = this.doc.createElement("canvas");
    canvas.classList.toggle("is-rough", picture.rough);
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      const pixels = new ImageData(
        new Uint8ClampedArray(picture.pixels),
        size,
        size,
      );
      const repaint = () => ctx.putImageData(pixels, 0, 0);
      repaint();
      repaintWhenEmptied(canvas, repaint);
    }
    return canvas;
  }
}

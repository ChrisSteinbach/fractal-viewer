// @vitest-environment jsdom
import { Ui } from "./ui";
import { usePanelMarkup, noopHandlers } from "./ui-panel.fixture";

usePanelMarkup();

describe("Ui mutation grid", () => {
  const SIZE = 4;
  const picture = (rough = false) => ({
    pixels: new Uint8ClampedArray(SIZE * SIZE * 4),
    rough,
  });
  const cells = () =>
    Array.from(document.querySelectorAll("#mutationGrid .mutation-cell"));
  const workspace = (
    overrides: Partial<Parameters<Ui["setEvolutionWorkspace"]>[0]> = {},
  ): Parameters<Ui["setEvolutionWorkspace"]>[0] => ({
    detached: false,
    busy: false,
    nodeCount: 3,
    nodeCap: 64,
    currentLabel: "current lineage-1",
    backLabel: "\u2190 Parent",
    canBack: true,
    canForward: true,
    branches: [
      { id: "lineage-2", label: "Child 1" },
      { id: "lineage-3", label: "Wildcard child 8" },
    ],
    selectedBranchId: "lineage-3",
    lockedDomains: ["appearance"],
    surfaceConstraintChecked: false,
    surfaceConstraintAvailable: true,
    surfaceConstraintNote:
      "Future children must have a supported Surface route; degraded routes are allowed.",
    morphConstraintChecked: false,
    morphConstraintAvailable: true,
    morphConstraintNote: "New children go on from your Timeline.",
    comparisonPins: [
      { slot: "A", state: "empty", label: "A · empty" },
      {
        slot: "B",
        state: "available",
        label: "B · lineage-2 · Child 1",
      },
    ],
    comparisonActive: null,
    comparisonPending: false,
    comparisonAnimate: true,
    comparisonStatus: "Pin the selected node as A or B.",
    collectionScenes: [
      { id: "saved-1", label: "Saved nebula" },
      { id: "saved-2", label: "Saved fern" },
    ],
    breedReady: true,
    breedStatus: "A and B are compatible.",
    status: "Selected lineage-1.",
    ...overrides,
  });

  it("opens with nine placeholder cells: eight disabled buttons around an inert 'current' center", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.openMutations();
    expect(
      document.getElementById("mutationModal")?.classList.contains("hidden"),
    ).toBe(false);
    const all = cells();
    expect(all).toHaveLength(9);
    const buttons = all.filter((el) => el instanceof HTMLButtonElement);
    expect(buttons).toHaveLength(8);
    expect(buttons.every((b) => b.disabled)).toBe(true);
    const center = all[4];
    expect(center).not.toBeInstanceOf(HTMLButtonElement);
    expect(center.querySelector(".mutation-cell-tag")?.textContent).toBe(
      "current",
    );
  });

  it("setMutationCell enables the cell and a click fires onMutationPick with the candidate index", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.openMutations();
    ui.setMutationCell(4, picture(), false);
    // Candidate 4 sits AFTER the center, at DOM position 5.
    const cell = cells()[5] as HTMLButtonElement;
    expect(cell.disabled).toBe(false);
    expect(cell.querySelector("canvas")).not.toBeNull();
    cell.click();
    expect(handlers.onMutationPick).toHaveBeenCalledWith(4);
  });

  it("a cell whose picture is still being drawn says so and can be picked", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.openMutations();
    ui.setMutationCell(4, "Drawing…", false);
    const cell = cells()[5] as HTMLButtonElement;
    expect(cell.textContent).toBe("Drawing…");
    cell.click();
    expect(handlers.onMutationPick).toHaveBeenCalledWith(4);
  });

  it("marks a picture that a better one will replace", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.openMutations();
    const canvas = () => cells()[0].querySelector("canvas");
    ui.setMutationCell(0, picture(true), false);
    expect(canvas()?.classList.contains("is-rough")).toBe(true);
    ui.setMutationCell(0, picture(), false);
    expect(canvas()?.classList.contains("is-rough")).toBe(false);
  });

  it("a still-unfilled cell stays disabled and never fires a pick", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.openMutations();
    const cell = cells()[0] as HTMLButtonElement;
    cell.click();
    expect(handlers.onMutationPick).not.toHaveBeenCalled();
  });

  it("tags the wildcard cell", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.openMutations();
    ui.setMutationCell(7, picture(), true);
    const cell = cells()[8];
    expect(cell.querySelector(".mutation-cell-tag")?.textContent).toBe("wild");
  });

  it("renders retained navigation, cap, status, and lock state", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.openMutations();

    ui.setEvolutionWorkspace(workspace());

    expect(document.getElementById("evolutionCount")?.textContent).toBe(
      "3 / 64 nodes",
    );
    expect(document.getElementById("evolutionStatus")?.textContent).toBe(
      "Selected lineage-1.",
    );
    const branch = document.getElementById(
      "evolutionBranchSelect",
    ) as HTMLSelectElement;
    expect(Array.from(branch.options).map((option) => option.value)).toEqual([
      "lineage-2",
      "lineage-3",
    ]);
    expect(branch.value).toBe("lineage-3");
    expect(
      document.querySelector<HTMLInputElement>(
        '[data-evolution-domain="appearance"]',
      )?.checked,
    ).toBe(true);
    expect(
      document.querySelectorAll("#evolutionLocks input[data-evolution-domain]"),
    ).toHaveLength(6);
  });

  it("states the page-lifetime boundary and plain-scene Collection promotion exactly", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.openMutations();

    const normalizedText = (id: string): string =>
      document.getElementById(id)?.textContent?.replace(/\s+/g, " ").trim() ??
      "";
    expect(normalizedText("evolutionLifetimeHint")).toBe(
      "Pick a surrounding preview to make it the new center and generate eight variations. Previews appear one at a time. Your exploration history and A/B choices last only in this tab; reloading or closing discards them.",
    );
    expect(normalizedText("evolutionSaveBtn")).toBe(
      "★ Save current scene to Collection",
    );
    expect(normalizedText("evolutionSaveScopeNote")).toBe(
      "Collection saves only the current scene, not its branches or ancestry.",
    );
  });

  it("puts the thumbnail neighborhood before secondary controls and collapses comparison by default", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.openMutations();

    const grid = document.getElementById("mutationGrid")!;
    const navigation = document.querySelector(".evolution-nav")!;
    const comparison = document.getElementById(
      "evolutionCompare",
    ) as HTMLDetailsElement;
    expect(
      grid.compareDocumentPosition(navigation) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);
    expect(
      grid.compareDocumentPosition(comparison) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);
    expect(comparison.open).toBe(false);
    expect(
      (
        document.querySelector(
          ".mutation-preview-details",
        ) as HTMLDetailsElement
      ).open,
    ).toBe(false);
    expect(grid.getAttribute("aria-label")).toBe("Evolution candidates");
  });

  it("opens comparison controls while a comparison endpoint is loading or displayed", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.openMutations();
    const comparison = document.getElementById(
      "evolutionCompare",
    ) as HTMLDetailsElement;

    ui.setEvolutionWorkspace(workspace({ comparisonPending: true }));
    expect(comparison.open).toBe(true);

    comparison.open = false;
    ui.setEvolutionWorkspace(workspace({ comparisonActive: "A" }));
    expect(comparison.open).toBe(true);
  });

  it("keeps active comparison controls expanded until the comparison exits", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.openMutations();
    const comparison = document.getElementById(
      "evolutionCompare",
    ) as HTMLDetailsElement;
    const summary = document.getElementById("evolutionCompareTitle")!;

    ui.setEvolutionWorkspace(workspace({ comparisonActive: "A" }));
    expect(summary.getAttribute("aria-disabled")).toBe("true");
    summary.click();
    expect(comparison.open).toBe(true);

    ui.setEvolutionWorkspace(workspace({ comparisonActive: null }));
    expect(summary.getAttribute("aria-disabled")).toBe("false");
    summary.click();
    expect(comparison.open).toBe(false);
  });

  it("routes retained navigation, prune, reset, save, lock, and both Surface constraint controls", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.openMutations();
    ui.setEvolutionWorkspace(workspace());

    document.getElementById("evolutionBackBtn")?.click();
    document.getElementById("evolutionForwardBtn")?.click();
    const branch = document.getElementById(
      "evolutionBranchSelect",
    ) as HTMLSelectElement;
    branch.value = "lineage-2";
    branch.dispatchEvent(new Event("change"));
    document.getElementById("evolutionPruneBtn")?.click();
    document.getElementById("evolutionResetBtn")?.click();
    document.getElementById("evolutionSaveBtn")?.click();
    const lock = document.querySelector<HTMLInputElement>(
      '[data-evolution-domain="spatialGeometry"]',
    )!;
    lock.checked = true;
    lock.dispatchEvent(new Event("change"));
    const surfaceConstraint = document.getElementById(
      "evolutionSurfaceCompatible",
    ) as HTMLInputElement;
    surfaceConstraint.checked = true;
    surfaceConstraint.dispatchEvent(new Event("change"));
    document.getElementById("evolutionMorphs")?.click();

    expect(handlers.onEvolutionBack).toHaveBeenCalledOnce();
    expect(handlers.onEvolutionForward).toHaveBeenCalledOnce();
    expect(handlers.onEvolutionBranch).toHaveBeenCalledWith("lineage-2");
    expect(handlers.onEvolutionPrune).toHaveBeenCalledWith("lineage-2");
    expect(handlers.onEvolutionReset).toHaveBeenCalledOnce();
    expect(handlers.onEvolutionSave).toHaveBeenCalledOnce();
    expect(handlers.onEvolutionLock).toHaveBeenCalledWith(
      "spatialGeometry",
      true,
    );
    expect(handlers.onEvolutionSurfaceConstraint).toHaveBeenCalledWith(true);
    expect(handlers.onEvolutionMorphConstraint).toHaveBeenCalledWith(true);
  });

  it("renders and routes keyboard/touch-sized A/B pin, show, clear, animation, and exit controls", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.openMutations();
    ui.setEvolutionWorkspace(workspace());

    document.getElementById("evolutionComparePinA")?.click();
    document.getElementById("evolutionCompareShowB")?.click();
    document.getElementById("evolutionCompareClearB")?.click();
    const animate = document.getElementById(
      "evolutionCompareAnimate",
    ) as HTMLInputElement;
    animate.checked = false;
    animate.dispatchEvent(new Event("change"));
    ui.setEvolutionWorkspace(workspace({ comparisonActive: "B" }));
    document.getElementById("evolutionCompareExit")?.click();

    expect(handlers.onEvolutionComparePin).toHaveBeenCalledWith("A");
    expect(handlers.onEvolutionCompareShow).toHaveBeenCalledWith("B");
    expect(handlers.onEvolutionCompareClear).toHaveBeenCalledWith("B");
    expect(handlers.onEvolutionCompareAnimate).toHaveBeenCalledWith(false);
    expect(handlers.onEvolutionCompareExit).toHaveBeenCalledOnce();
    expect(document.getElementById("evolutionCompareLabelB")?.textContent).toBe(
      "B · lineage-2 · Child 1",
    );
    for (const button of document.querySelectorAll<HTMLButtonElement>(
      ".evolution-compare-actions button",
    )) {
      expect(button.type).toBe("button");
    }
  });

  it("keeps focus inside the dialog when the active comparison switch disables itself", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.openMutations();
    const comparisonPins = [
      { slot: "A" as const, state: "available" as const, label: "A · root" },
      {
        slot: "B" as const,
        state: "available" as const,
        label: "B · lineage-2 · Child 1",
      },
    ];
    ui.setEvolutionWorkspace(workspace({ comparisonPins }));
    const showA = document.getElementById(
      "evolutionCompareShowA",
    ) as HTMLButtonElement;
    showA.focus();

    ui.setEvolutionWorkspace(
      workspace({ comparisonPins, comparisonActive: "A" }),
    );

    expect(showA.disabled).toBe(true);
    expect(document.activeElement).toBe(
      document.getElementById("evolutionCompareShowB"),
    );
    expect(
      document
        .getElementById("mutationModal")
        ?.contains(document.activeElement),
    ).toBe(true);
  });

  it("acquires the selected Collection scene as either explicit endpoint and preserves the selection on refresh", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.openMutations();
    ui.setEvolutionWorkspace(workspace());

    expect(
      document
        .getElementById("evolutionCompareTitle")
        ?.textContent?.replace(/\s+/g, " ")
        .trim(),
    ).toBe("Compare and breed");
    const collection = document.getElementById(
      "evolutionCompareCollectionSelect",
    ) as HTMLSelectElement;
    collection.value = "saved-2";
    document.getElementById("evolutionCompareCollectionPinA")?.click();
    document.getElementById("evolutionCompareCollectionPinB")?.click();

    expect(handlers.onEvolutionCompareCollectionPin).toHaveBeenNthCalledWith(
      1,
      "A",
      "saved-2",
    );
    expect(handlers.onEvolutionCompareCollectionPin).toHaveBeenNthCalledWith(
      2,
      "B",
      "saved-2",
    );

    ui.setEvolutionWorkspace(
      workspace({
        collectionScenes: [
          { id: "saved-2", label: "Renamed fern" },
          { id: "saved-3", label: "Saved cloud" },
        ],
      }),
    );
    expect(collection.value).toBe("saved-2");
    expect(collection.selectedOptions[0]?.textContent).toBe("Renamed fern");

    ui.setEvolutionWorkspace(
      workspace({
        collectionScenes: [{ id: "saved-3", label: "Saved cloud" }],
      }),
    );
    expect(collection.value).toBe("saved-3");
  });

  it("routes the explicit ordered parent choice and exposes polite breed feedback", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.openMutations();
    ui.setEvolutionWorkspace(
      workspace({
        comparisonPins: [
          { slot: "A", state: "available", label: "A · lineage-1" },
          { slot: "B", state: "available", label: "B · Saved fern" },
        ],
        breedStatus: "Parents are compatible. Ready to breed.",
      }),
    );

    const order = document.getElementById(
      "evolutionBreedOrder",
    ) as HTMLSelectElement;
    expect(
      Array.from(order.options).map((option) => option.textContent),
    ).toEqual(["A primary · B secondary", "B primary · A secondary"]);
    order.value = "B";
    document.getElementById("evolutionBreedBtn")?.click();

    expect(handlers.onEvolutionBreed).toHaveBeenCalledWith("B");
    expect(
      document
        .getElementById("evolutionBreedStatus")
        ?.getAttribute("aria-live"),
    ).toBe("polite");
    expect(document.getElementById("evolutionBreedStatus")?.textContent).toBe(
      "Parents are compatible. Ready to breed.",
    );
  });

  it("uses the truthful workspace-anchor back label", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.openMutations();
    ui.setEvolutionWorkspace(workspace({ backLabel: "← Workspace anchor" }));

    expect(document.getElementById("evolutionBackBtn")?.textContent).toBe(
      "← Workspace anchor",
    );
  });

  it.each([
    ["detached", { detached: true }],
    ["busy", { busy: true }],
    ["active comparison", { comparisonActive: "A" as const }],
    ["pending comparison", { comparisonPending: true }],
  ])(
    "disables Collection acquisition and breeding while %s",
    (_label, state) => {
      const ui = new Ui(document);
      ui.bind(noopHandlers());
      ui.openMutations();
      ui.setEvolutionWorkspace(
        workspace({
          ...state,
          comparisonPins: [
            { slot: "A", state: "available", label: "A · lineage-1" },
            { slot: "B", state: "available", label: "B · lineage-2" },
          ],
        }),
      );

      expect(
        (
          document.getElementById(
            "evolutionCompareCollectionSelect",
          ) as HTMLSelectElement
        ).disabled,
      ).toBe(true);
      expect(
        (
          document.getElementById(
            "evolutionCompareCollectionPinA",
          ) as HTMLButtonElement
        ).disabled,
      ).toBe(true);
      expect(
        (document.getElementById("evolutionBreedBtn") as HTMLButtonElement)
          .disabled,
      ).toBe(true);
    },
  );

  it("requires a Collection selection, two available pins, and a ready crossover before enabling Breed", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.openMutations();
    ui.setEvolutionWorkspace(
      workspace({ collectionScenes: [], breedReady: false }),
    );

    const collection = document.getElementById(
      "evolutionCompareCollectionSelect",
    ) as HTMLSelectElement;
    expect(collection.value).toBe("");
    expect(collection.disabled).toBe(true);
    expect(
      (
        document.getElementById(
          "evolutionCompareCollectionPinB",
        ) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(
      (document.getElementById("evolutionBreedBtn") as HTMLButtonElement)
        .disabled,
    ).toBe(true);

    ui.setEvolutionWorkspace(
      workspace({
        breedReady: true,
        comparisonPins: [
          { slot: "A", state: "available", label: "A · lineage-1" },
          { slot: "B", state: "missing", label: "B · missing" },
        ],
      }),
    );
    expect(
      (document.getElementById("evolutionBreedBtn") as HTMLButtonElement)
        .disabled,
    ).toBe(true);

    ui.setEvolutionWorkspace(
      workspace({
        breedReady: true,
        comparisonPins: [
          { slot: "A", state: "available", label: "A · lineage-1" },
          { slot: "B", state: "available", label: "B · lineage-2" },
        ],
      }),
    );
    expect(
      (document.getElementById("evolutionBreedOrder") as HTMLSelectElement)
        .disabled,
    ).toBe(false);
    expect(
      (document.getElementById("evolutionBreedBtn") as HTMLButtonElement)
        .disabled,
    ).toBe(false);
  });

  it("keeps the canvas override explicit and turns every close route into Exit first", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.openMutations();
    ui.setEvolutionWorkspace(
      workspace({
        comparisonActive: "A",
        comparisonStatus:
          "Displaying A over selected lineage-1. Comparison only.",
      }),
    );

    document.getElementById("evolutionSaveBtn")?.click();

    ui.closeMutations();

    expect(handlers.onEvolutionSave).not.toHaveBeenCalled();
    expect(handlers.onEvolutionCompareExit).toHaveBeenCalledOnce();
    expect(ui.mutationsOpen()).toBe(true);
    expect(document.getElementById("mutationModal")?.classList).toContain(
      "mutation-modal-comparing",
    );
    expect(
      document.getElementById("mutationModal")?.getAttribute("aria-label"),
    ).toBe("Evolution Lab comparison, displaying A");
  });

  it("turns dismissal during an initial endpoint load into Exit instead of hiding the controller", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.openMutations();
    ui.setEvolutionWorkspace(
      workspace({
        busy: true,
        comparisonPending: true,
        comparisonStatus: "Loading pinned A through the exact scene path…",
      }),
    );

    ui.closeMutations();

    expect(handlers.onEvolutionCompareExit).toHaveBeenCalledOnce();
    expect(ui.mutationsOpen()).toBe(true);
    expect(
      (document.getElementById("evolutionCompareExit") as HTMLButtonElement)
        .disabled,
    ).toBe(false);
  });

  it("keeps both available switches operable while a newer comparison load is pending", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.openMutations();
    ui.setEvolutionWorkspace(
      workspace({
        busy: true,
        comparisonActive: "A",
        comparisonPending: true,
        comparisonPins: [
          { slot: "A", state: "available", label: "A · lineage-1" },
          { slot: "B", state: "available", label: "B · lineage-2" },
        ],
      }),
    );

    expect(
      (document.getElementById("evolutionCompareShowA") as HTMLButtonElement)
        .disabled,
    ).toBe(false);
    expect(
      (document.getElementById("evolutionCompareShowB") as HTMLButtonElement)
        .disabled,
    ).toBe(false);
  });

  it("identifies missing/pruned pins and disables their display action", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.openMutations();
    ui.setEvolutionWorkspace(
      workspace({
        comparisonPins: [
          {
            slot: "A",
            state: "missing",
            label: "A · lineage-8 · missing/pruned",
          },
          { slot: "B", state: "empty", label: "B · empty" },
        ],
      }),
    );

    expect(document.getElementById("evolutionCompareLabelA")?.textContent).toBe(
      "A · lineage-8 · missing/pruned",
    );
    expect(
      (document.getElementById("evolutionCompareShowA") as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it("keeps eligible and degraded Surface constraints available during generation", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.openMutations();

    ui.setEvolutionWorkspace(
      workspace({
        busy: true,
        surfaceConstraintChecked: true,
        surfaceConstraintAvailable: true,
        surfaceConstraintNote:
          "Future children must have a supported Surface route; degraded routes are allowed.",
      }),
    );

    const surfaceConstraint = document.getElementById(
      "evolutionSurfaceCompatible",
    ) as HTMLInputElement;
    expect(surfaceConstraint.disabled).toBe(false);
    expect(surfaceConstraint.checked).toBe(true);
    expect(
      document.getElementById("evolutionSurfaceCompatibilityNote")?.textContent,
    ).toContain("degraded routes are allowed");
    expect(
      document.querySelector<HTMLInputElement>(
        '[data-evolution-domain="appearance"]',
      )?.disabled,
    ).toBe(false);
  });

  it("disables and unchecks the Surface constraint with the shared root refusal note", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.openMutations();
    const refusal =
      "QJulia nonlinear maps do not have a supported Surface estimator";

    ui.setEvolutionWorkspace(
      workspace({
        surfaceConstraintChecked: true,
        surfaceConstraintAvailable: false,
        surfaceConstraintNote: refusal,
      }),
    );

    const surfaceConstraint = document.getElementById(
      "evolutionSurfaceCompatible",
    ) as HTMLInputElement;
    expect(surfaceConstraint.disabled).toBe(true);
    expect(surfaceConstraint.checked).toBe(false);
    expect(
      document.getElementById("evolutionSurfaceCompatibilityNote")?.textContent,
    ).toBe(refusal);
  });

  it.each([
    [{ morphConstraintAvailable: true }, { checked: true, disabled: false }],
    [{ morphConstraintAvailable: false }, { checked: false, disabled: true }],
    [{ comparisonActive: "A" as const }, { checked: true, disabled: true }],
    [{ detached: true }, { checked: true, disabled: true }],
  ])("shows the morph option and its note with %j", (state, shown) => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.openMutations();
    ui.setEvolutionWorkspace(
      workspace({
        busy: true,
        morphConstraintChecked: true,
        morphConstraintNote: "What it needs.",
        ...state,
      }),
    );
    expect(document.getElementById("evolutionMorphs")).toMatchObject(shown);
    expect(document.getElementById("evolutionMorphsNote")?.textContent).toBe(
      "What it needs.",
    );
  });

  it("visibly detaches and leaves only new-root recovery enabled", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.openMutations();

    ui.setEvolutionWorkspace(
      workspace({
        detached: true,
        status: "Displayed scene is outside this lineage.",
      }),
    );

    expect(
      (document.getElementById("mutationAgainBtn") as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(
      (document.getElementById("evolutionSaveBtn") as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(
      (document.getElementById("evolutionBranchSelect") as HTMLSelectElement)
        .disabled,
    ).toBe(true);
    expect(
      (document.getElementById("evolutionResetBtn") as HTMLButtonElement)
        .disabled,
    ).toBe(false);
    expect(
      (
        document.getElementById(
          "evolutionSurfaceCompatible",
        ) as HTMLInputElement
      ).disabled,
    ).toBe(true);
    expect(
      document.getElementById("mutationModal")?.getAttribute("aria-label"),
    ).toBe("Evolution Lab detached from the displayed scene");
  });

  it("marks a rejected progressive slot as unavailable", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.openMutations();

    ui.setMutationCellUnavailable(2, "No quality-gated child found");

    const cell = cells()[2] as HTMLButtonElement;
    expect(cell.disabled).toBe(true);
    expect(cell.textContent).toBe("No quality-gated child found");
    expect(cell.title).toBe("No quality-gated child found");
    expect(cell.getAttribute("aria-label")).toBe(
      "No quality-gated child found",
    );
  });

  it("resetMutationCells returns every cell to a disabled placeholder", () => {
    const ui = new Ui(document);
    ui.bind(noopHandlers());
    ui.openMutations();
    ui.setMutationCell(0, picture(), false);
    ui.resetMutationCells();
    const cell = cells()[0] as HTMLButtonElement;
    expect(cell.disabled).toBe(true);
    expect(cell.querySelector("canvas")).toBeNull();
  });

  it("the Mutate button fires onOpenMutations and 'Mutate again' fires onMutateAgain", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    document.getElementById("mutateBtn")?.click();
    expect(handlers.onOpenMutations).toHaveBeenCalledTimes(1);
    document.getElementById("mutationAgainBtn")?.click();
    expect(handlers.onMutateAgain).toHaveBeenCalledTimes(1);
  });

  it("closeMutations hides the modal and mutationsOpen reflects it", () => {
    const handlers = noopHandlers();
    const ui = new Ui(document);
    ui.bind(handlers);
    ui.openMutations();
    expect(ui.mutationsOpen()).toBe(true);
    ui.closeMutations();
    expect(ui.mutationsOpen()).toBe(false);
    expect(
      document.getElementById("mutationModal")?.classList.contains("hidden"),
    ).toBe(true);
    expect(handlers.onEvolutionClose).toHaveBeenCalledOnce();
  });
});

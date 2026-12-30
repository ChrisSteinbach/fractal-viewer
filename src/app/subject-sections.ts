/**
 * The three sections that author a subject block (Menger carve,
 * Sphairahedron and Sphere inversion): their rows and refusals, and the
 * dormant state a block puts on the sections whose maps it replaces.
 */
import {
  FINISH_BUNDLES,
  FINISH_CUSTOM_ID,
  finishBundleOf,
} from "./editor-material-values";
import { twistWIsNonTrivial } from "../fractal/twist";
import { type SurfaceFinish } from "../fractal/types";
import type { AppState } from "./state-model";
import {
  SPHERE_INVERSION_AUTHORED_OPTION,
  SPHERE_INVERSION_CONTROLS_MODE_REASON,
  SPHERE_INVERSION_DORMANT_REASON,
  sphereInversionControlNotes,
  sphereInversionSeedKind,
  sphereInversionVisibleRows,
  type SphereInversionNoteRow,
} from "./sphere-inversion-controls";
import {
  sphairahedronControlNotes,
  sphairahedronFaceLabels,
  sphairahedronIsFinite,
  sphairahedronVisibleRows,
  SPHAIRAHEDRON_AUTHORED_OPTION,
  SPHAIRAHEDRON_CONTROLS_MODE_REASON,
  SPHAIRAHEDRON_DORMANT_REASON,
  type SphairahedronNoteRow,
} from "./sphairahedron-controls";

/** The Sphairahedron section's slider ids (the menger list's shape; the
 * enable checkbox is driven by its spec, the Pick button and the per-face
 * finish selects by their handlers). */
const SPHAIRAHEDRON_ROW_CONTROL_IDS: readonly string[] = [
  "sphairahedronFamily",
  "sphairahedronZaSlider",
  "sphairahedronZbSlider",
  "sphairahedronZ2Slider",
  "sphairahedronFiniteCheckbox",
  "sphairahedronCxSlider",
  "sphairahedronCySlider",
  "sphairahedronCzSlider",
  "sphairahedronCwSlider",
  "sphairahedronRSlider",
  "sphairahedronPickButton",
  "sphairahedronFaceFinish0",
  "sphairahedronFaceFinish1",
  "sphairahedronFaceFinish2",
  "sphairahedronFaceFinish3",
  "sphairahedronFaceFinish4",
  "sphairahedronFaceFinish5",
];
/** The row-control ids with NO control-spec entry (the scalar disable pass
 * throws on them): the handler-driven Pick button and the six hand-built
 * finish selects, disabled directly beside it. */
const SPHAIRAHEDRON_DIRECT_CONTROL_IDS: readonly string[] = [
  "sphairahedronPickButton",
  "sphairahedronFaceFinish0",
  "sphairahedronFaceFinish1",
  "sphairahedronFaceFinish2",
  "sphairahedronFaceFinish3",
  "sphairahedronFaceFinish4",
  "sphairahedronFaceFinish5",
];
/** The Menger-carve section's shared wordings — the Flame/Solid mode
 * refusal and the dormancy pass's canonical reason (the sphere-inversion
 * pair's shape, one subject over). */
const MENGER_CONTROLS_MODE_REASON =
  "Flame and Solid cannot draw a Menger carve. Use Points or Surface.";
const MENGER_DORMANT_REASON = "Turn off Menger carve to edit.";
const MENGER_TWIST_CONTROL_IDS: readonly string[] = [
  "mengerTwistEnabledCheckbox",
  "mengerLevelsSlider",
  "mengerTwistRotationXSlider",
  "mengerTwistRotationYSlider",
  "mengerTwistRotationZSlider",
  "mengerTwistOffsetXSlider",
  "mengerTwistOffsetYSlider",
  "mengerTwistOffsetZSlider",
  "mengerTwistXWSlider",
  "mengerTwistYWSlider",
  "mengerTwistZWSlider",
  "mengerTwistWOffsetSlider",
];

export interface SubjectHandlers {
  /**
   * The Sphairahedron section's "Choose sphere" button was clicked: run the
   * deterministic J picker (`sphairahedron-authoring.ts`) and author its
   * first accepted sphere as the block's inversion sphere — an ordinary
   * undoable document edit. main.ts reports a picker refusal as a toast.
   */
  onSphairahedronPick?: () => void;
  /**
   * The Sphairahedron section's per-face finish select changed: `face` is
   * the construction's scan position, `finish` the picked bundle's values
   * (null = Classic). main.ts applies the write rule
   * (`withSphairahedronFaceFinish`) as an ordinary undoable document edit.
   */
  onSphairahedronFaceFinish?: (
    face: number,
    finish: SurfaceFinish | null,
  ) => void;
}

/** What the sections borrow from the panel that hosts them. */
export interface SubjectHost {
  setDisabled(id: string, disabled: boolean): void;
  select(id: string): HTMLSelectElement;
  reason(note: HTMLElement, text: string): void;
}

export class SubjectSections {
  // The Menger carve section (the second subject block): the owner's
  // checkbox + field sliders, the Flame/Solid refusal note, and the 4D rows
  // the block's own w extension reaches.
  private readonly mengerTwistSection: HTMLDetailsElement;
  private readonly mengerTwistControls: HTMLElement;
  private readonly mengerTwistNote: HTMLElement;
  private readonly mengerTwist4DRows: HTMLElement;
  /** Whether the DOCUMENT carries a Menger-carve block — keys the transform
   * sections' dormancy (the sphereInversion pass's shape, one subject over)
   * and the Points/Surface dimension. */
  private mengerTwistPresent = false;
  /** Whether {@link applyMengerDormancy} has disabled anything the release
   * pass must restore. */
  private mengerDormancyApplied = false;
  /** Whether the document carries a sphere-inversion block (set with the
   * Flame/Solid refusal): Points draws its boundary sample, over which the
   * Balloon echo stays dormant. */
  private sphereInversionScene = false;
  /** Whether the DOCUMENT carries a sphere-inversion block, read straight
   * off the state updateLabels last synced (the Flame/Solid refusal above is
   * pushed later in refreshUi). Keys every dormant-section disclosure. */
  private sphereInversionPresentNow = false;
  // The Sphere inversion section (sphere-inversion-controls.ts's record):
  // the row containers its seed kind shows or hides, the kind-dependent size
  // caption, the selects' authored-value options, and one disclosure per row.
  private readonly sphereInversionControls: HTMLElement;
  private readonly sphereInversionNote: HTMLElement;
  private readonly sphereInversionSizeRow: HTMLElement;
  private readonly sphereInversionSizeCaption: HTMLElement;
  private readonly sphereInversionRows: Record<
    "thickness" | "cutRadius" | "cutOffset",
    HTMLElement
  >;
  private readonly sphereInversionNotes: Record<
    Exclude<SphereInversionNoteRow, "block">,
    HTMLElement
  >;
  /** The replaced transform system's sections, disabled while a
   * sphere-inversion block is the subject (docs/panel-ia.md: a dormant
   * authored capability stays visible but disabled beside its reason). */
  private readonly sphereInversionDormantSections: readonly {
    section: HTMLElement;
    note: HTMLElement;
  }[];
  /** Whether {@link applySphereInversionDormancy} has disabled anything the
   * release pass must restore. */
  private sphereInversionDormancyApplied = false;
  // The Sphairahedron section (sphairahedron-controls.ts's record): the
  // third subject block, the sphere-inversion section's shape one family
  // over — the row containers its family shows or hides, and one
  // disclosure per row.
  private readonly sphairahedronSection: HTMLDetailsElement;
  private readonly sphairahedronControls: HTMLElement;
  private readonly sphairahedronNote: HTMLElement;
  private readonly sphairahedronRows: Record<
    "za" | "zb" | "z2" | "inversion" | "cw",
    HTMLElement
  >;
  private readonly sphairahedronNotes: Record<
    Exclude<SphairahedronNoteRow, "block">,
    HTMLElement
  >;
  private readonly sphairahedronPickButton: HTMLButtonElement;
  /** The per-face finish rows: the selects, their row divs and the label
   * spans, indexed by scan position (six static rows in index.html; the
   * sync shows as many as the construction folds). */
  private readonly sphairahedronFaceFinishSelects: HTMLSelectElement[] = [];
  private readonly sphairahedronFaceFinishRows: HTMLElement[] = [];
  private readonly sphairahedronFaceFinishLabels: HTMLElement[] = [];
  /** Whether the DOCUMENT carries a sphairahedron block — keys the
   * transform sections' dormancy (the sphereInversionPresent twin). */
  private sphairahedronPresentNow = false;
  /** Whether the document carries a sphairahedron block (set with the
   * Flame/Solid refusal): the Balloon echo stays dormant over the family. */
  private sphairahedronScene = false;
  /** Whether {@link applySphairahedronDormancy} has disabled anything the
   * release pass must restore. */
  private sphairahedronDormancyApplied = false;

  constructor(
    byId: <T extends HTMLElement>(id: string) => T,
    private readonly host: SubjectHost,
  ) {
    this.mengerTwistSection = byId<HTMLDetailsElement>("mengerTwistSection");
    this.mengerTwistControls = byId("mengerTwistControls");
    this.mengerTwistNote = byId("mengerTwistNote");
    this.mengerTwist4DRows = byId("mengerTwist4DRows");
    this.sphereInversionControls = byId("sphereInversionControls");
    this.sphereInversionNote = byId("sphereInversionNote");
    this.sphereInversionSizeRow = byId("sphereInversionSizeRow");
    this.sphereInversionSizeCaption = byId("sphereInversionSizeCaption");
    this.sphereInversionRows = {
      thickness: byId("sphereInversionThicknessRow"),
      cutRadius: byId("sphereInversionCutRadiusRow"),
      cutOffset: byId("sphereInversionCutOffsetRow"),
    };
    this.sphereInversionNotes = {
      arrangement: byId("sphereInversionArrangementNote"),
      radiusFraction: byId("sphereInversionRadiusNote"),
      kind: byId("sphereInversionKindNote"),
      size: byId("sphereInversionSizeNote"),
      thickness: byId("sphereInversionThicknessNote"),
      cutRadius: byId("sphereInversionCutRadiusNote"),
      cutOffset: byId("sphereInversionCutOffsetNote"),
      seed: byId("sphereInversionSeedNote"),
      depth: byId("sphereInversionDepthNote"),
    };
    this.sphereInversionDormantSections = [
      ["transformsSection", "transformsDormantNote"],
      ["xaosSection", "xaosDormantNote"],
      ["symmetrySection", "symmetryDormantNote"],
      ["scheduleSection", "scheduleDormantNote"],
    ].map(([section, note]) => ({
      section: byId(section),
      note: byId(note),
    }));
    this.sphairahedronSection = byId<HTMLDetailsElement>(
      "sphairahedronSection",
    );
    this.sphairahedronControls = byId("sphairahedronControls");
    this.sphairahedronNote = byId("sphairahedronNote");
    this.sphairahedronPickButton = byId<HTMLButtonElement>(
      "sphairahedronPickButton",
    );
    for (let face = 0; face < 6; face++) {
      const select = byId<HTMLSelectElement>(`sphairahedronFaceFinish${face}`);
      for (const entry of FINISH_BUNDLES) {
        const option = select.ownerDocument.createElement("option");
        option.value = entry.id;
        option.textContent = entry.label;
        select.appendChild(option);
      }
      const custom = select.ownerDocument.createElement("option");
      custom.value = FINISH_CUSTOM_ID;
      custom.textContent = "Custom";
      custom.disabled = true;
      select.appendChild(custom);
      this.sphairahedronFaceFinishSelects.push(select);
      this.sphairahedronFaceFinishRows.push(
        byId(`sphairahedronFaceFinishRow${face}`),
      );
      this.sphairahedronFaceFinishLabels.push(
        byId(`sphairahedronFaceFinishLabel${face}`),
      );
    }
    this.sphairahedronRows = {
      za: byId("sphairahedronZaRow"),
      zb: byId("sphairahedronZbRow"),
      z2: byId("sphairahedronZ2Row"),
      inversion: byId("sphairahedronInversionRows"),
      cw: byId("sphairahedronCwRow"),
    };
    this.sphairahedronNotes = {
      family: byId("sphairahedronFamilyNote"),
      za: byId("sphairahedronZaNote"),
      zb: byId("sphairahedronZbNote"),
      z2: byId("sphairahedronZ2Note"),
      finite: byId("sphairahedronFiniteNote"),
      pick: byId("sphairahedronPickNote"),
      finishes: byId("sphairahedronFaceFinishNote"),
      "inversion.cx": byId("sphairahedronCxNote"),
      "inversion.cy": byId("sphairahedronCyNote"),
      "inversion.cz": byId("sphairahedronCzNote"),
      "inversion.cw": byId("sphairahedronCwNote"),
      "inversion.r": byId("sphairahedronRNote"),
    };
  }

  bind(handlers: SubjectHandlers): void {
    this.sphairahedronPickButton.addEventListener("click", () =>
      handlers.onSphairahedronPick?.(),
    );
    for (
      let face = 0;
      face < this.sphairahedronFaceFinishSelects.length;
      face++
    ) {
      const select = this.sphairahedronFaceFinishSelects[face];
      select.addEventListener("change", () => {
        // Classic is the explicit null — the write rule's clearing entry —
        // never the classic record itself (the document stays minimal).
        if (select.value === "classic") {
          handlers.onSphairahedronFaceFinish?.(face, null);
          return;
        }
        const bundle = FINISH_BUNDLES.find(
          (entry) => entry.id === select.value,
        );
        handlers.onSphairahedronFaceFinish?.(
          face,
          bundle ? bundle.finish : null,
        );
      });
    }
  }

  /** Whether the document carries a sphere-inversion block. */
  get sphereInversionPresent(): boolean {
    return this.sphereInversionPresentNow;
  }

  get sphairahedronPresent(): boolean {
    return this.sphairahedronPresentNow;
  }

  /** Whether the scene on screen came from a block with no balloon echo. */
  get holdsSubjectScene(): boolean {
    return this.sphereInversionScene || this.sphairahedronScene;
  }

  setSphereInversionScenePresent(present: boolean): void {
    this.sphereInversionScene = present;
  }

  setSphairahedronScenePresent(present: boolean): void {
    this.sphairahedronScene = present;
  }

  /** Release a replaced system's sections before their owners re-sync. */
  releaseReplaced(state: AppState): void {
    this.sphereInversionPresentNow = state.sphereInversion !== undefined;
    if (!this.sphereInversionPresentNow) this.releaseSphereInversionDormancy();
  }

  /**
   * Disable the replaced transform system's sections while a sphere-inversion
   * block is the subject (refused blocks included): every control stays
   * visible, is disabled, and is described by its section's one shared
   * canonical reason, which names the action that re-enables it. Auto-update
   * is exempt — it is a session preference that also governs the block's own
   * Points regeneration. Controls this pass disabled are MARKED, so the
   * release pass restores exactly those and never an owner's own refusal.
   * Runs after every owner (the end of updateLabels, and after each section
   * re-render).
   */
  applySphereInversionDormancy(): void {
    if (!this.sphereInversionPresentNow) return;
    for (const { section, note } of this.sphereInversionDormantSections) {
      this.host.reason(note, SPHERE_INVERSION_DORMANT_REASON);
      note.classList.remove("hidden");
      for (const control of this.dormantSectionControls(section)) {
        if (!control.disabled) {
          control.disabled = true;
          control.dataset.sphereInversionDormant = "true";
        }
        const ids = (control.getAttribute("aria-describedby") ?? "")
          .split(/\s+/)
          .filter(Boolean);
        if (!ids.includes(note.id)) {
          control.setAttribute("aria-describedby", [...ids, note.id].join(" "));
        }
      }
    }
    this.sphereInversionDormancyApplied = true;
  }

  /** Undo {@link applySphereInversionDormancy}: re-enable what it marked and
   * drop its reason from every description. */
  private releaseSphereInversionDormancy(): void {
    if (!this.sphereInversionDormancyApplied) return;
    for (const { section, note } of this.sphereInversionDormantSections) {
      this.host.reason(note, "");
      note.classList.add("hidden");
      for (const control of this.dormantSectionControls(section)) {
        if (control.dataset.sphereInversionDormant !== undefined) {
          control.disabled = false;
          delete control.dataset.sphereInversionDormant;
        }
        const ids = (control.getAttribute("aria-describedby") ?? "")
          .split(/\s+/)
          .filter((id) => id && id !== note.id);
        if (ids.length > 0) {
          control.setAttribute("aria-describedby", ids.join(" "));
        } else {
          control.removeAttribute("aria-describedby");
        }
      }
    }
    this.sphereInversionDormancyApplied = false;
  }

  private dormantSectionControls(
    section: HTMLElement,
  ): (
    | HTMLInputElement
    | HTMLSelectElement
    | HTMLButtonElement
    | HTMLTextAreaElement
  )[] {
    return Array.from(
      section.querySelectorAll<
        | HTMLInputElement
        | HTMLSelectElement
        | HTMLButtonElement
        | HTMLTextAreaElement
      >("input, select, button, textarea"),
    ).filter((control) => control.id !== "autoUpdate");
  }

  /**
   * Paint the Menger carve section from the document. The table-driven sync
   * has already put every value on its control; this adds the checkbox's
   * and sliders' Flame/Solid refusal (the family renders in neither — the
   * sphere-inversion section's own refusal, one family over) and the
   * controls' visibility behind the checkbox.
   */
  syncMengerTwist(state: AppState, nonFlat: boolean): void {
    const block = state.mengerTwist;
    const refusedMode =
      state.renderMode === "flame" || state.renderMode === "solid";
    this.host.setDisabled("mengerTwistEnabledCheckbox", refusedMode);
    this.mengerTwistControls.classList.toggle("hidden", !block);
    for (const id of MENGER_TWIST_CONTROL_IDS) {
      if (id !== "mengerTwistEnabledCheckbox") {
        this.host.setDisabled(id, refusedMode || !block);
      }
    }
    this.host.reason(
      this.mengerTwistNote,
      refusedMode ? MENGER_CONTROLS_MODE_REASON : "",
    );
    this.mengerTwistPresent = block !== undefined;
    // The transform sections' dormancy rides the same pass the
    // sphere-inversion subject runs — the two subject blocks share it.
    if (this.mengerTwistPresent) this.applyMengerDormancy();
    else this.releaseMengerDormancy();
    if (!refusedMode) return;
    // In Flame/Solid the whole section is inert beside its reason — the
    // panel-ia disable-with-adjacent-reason contract.
    for (const id of MENGER_TWIST_CONTROL_IDS) {
      this.host.setDisabled(id, true);
    }
    if (nonFlat) {
      // A 4D block in a transforms-following renderer: the refusal note
      // already names the mode's inability, nothing more to say.
    }
    this.mengerTwist4DRows.classList.toggle(
      "hidden",
      !nonFlat && !twistWIsNonTrivial(state.mengerTwist ?? {}),
    );
  }

  /**
   * Disable the replaced transform system's sections while a Menger-carve
   * block is the subject (refused blocks included) — {@link
   * applySphereInversionDormancy}'s pass, one subject over: every control
   * stays visible, is disabled, and is described by the section's one
   * shared canonical reason naming the action that re-enables it.
   */
  private applyMengerDormancy(): void {
    if (!this.mengerTwistPresent) return;
    for (const { section, note } of this.sphereInversionDormantSections) {
      this.host.reason(note, MENGER_DORMANT_REASON);
      note.classList.remove("hidden");
      for (const control of this.dormantSectionControls(section)) {
        if (!control.disabled) {
          control.disabled = true;
          control.dataset.mengerDormant = "true";
        }
        const ids = (control.getAttribute("aria-describedby") ?? "")
          .split(/\s+/)
          .filter(Boolean);
        if (!ids.includes(note.id)) {
          control.setAttribute("aria-describedby", [...ids, note.id].join(" "));
        }
      }
    }
    this.mengerDormancyApplied = true;
  }

  /** Undo {@link applyMengerDormancy}: re-enable what it marked and drop
   * its reason from every description. */
  private releaseMengerDormancy(): void {
    if (!this.mengerDormancyApplied) return;
    for (const { section, note } of this.sphereInversionDormantSections) {
      this.host.reason(note, "");
      note.classList.add("hidden");
      for (const control of this.dormantSectionControls(section)) {
        if (control.dataset.mengerDormant !== undefined) {
          control.disabled = false;
          delete control.dataset.mengerDormant;
        }
        const ids = (control.getAttribute("aria-describedby") ?? "")
          .split(/\s+/)
          .filter((id) => id && id !== note.id);
        if (ids.length > 0) {
          control.setAttribute("aria-describedby", ids.join(" "));
        } else {
          control.removeAttribute("aria-describedby");
        }
      }
    }
    this.mengerDormancyApplied = false;
  }

  /**
   * Paint the Sphairahedron section from the document
   * (sphairahedron-controls.ts decides; this only writes the DOM) — the
   * sphere-inversion sync's shape one subject over: the Flame/Solid
   * refusal, the controls' visibility behind the checkbox, the family's
   * own modulus rows, the finite rows' visibility, and the per-row
   * disclosures.
   */
  syncSphairahedron(state: AppState): void {
    const block = state.sphairahedron;
    const refusedMode =
      state.renderMode === "flame" || state.renderMode === "solid";
    this.host.setDisabled("sphairahedronEnabledCheckbox", refusedMode);
    this.sphairahedronControls.classList.toggle("hidden", !block);
    const notes = block ? sphairahedronControlNotes(block) : null;
    const sectionNote = refusedMode
      ? SPHAIRAHEDRON_CONTROLS_MODE_REASON
      : (notes?.block ?? "");
    this.host.reason(this.sphairahedronNote, sectionNote);
    if (!block || !notes) {
      for (const id of SPHAIRAHEDRON_ROW_CONTROL_IDS) {
        if (SPHAIRAHEDRON_DIRECT_CONTROL_IDS.includes(id)) continue;
        this.host.setDisabled(id, true);
      }
      this.sphairahedronPickButton.disabled = true;
      for (const select of this.sphairahedronFaceFinishSelects) {
        select.disabled = true;
      }
      for (const note of Object.values(this.sphairahedronNotes)) {
        this.host.reason(note, "");
      }
      this.sphairahedronPresentNow = false;
      this.applySphairahedronDormancy();
      return;
    }
    const visible = sphairahedronVisibleRows(block);
    this.sphairahedronRows.za.classList.toggle("hidden", !visible.za);
    this.sphairahedronRows.zb.classList.toggle("hidden", !visible.zb);
    this.sphairahedronRows.z2.classList.toggle("hidden", !visible.z2);
    this.sphairahedronRows.cw.classList.toggle("hidden", !visible.cw);
    const finite = sphairahedronIsFinite(block);
    this.sphairahedronRows.inversion.classList.toggle("hidden", !finite);
    for (const id of SPHAIRAHEDRON_ROW_CONTROL_IDS) {
      // The handler-driven controls (the Pick button, the finish selects)
      // are not scalar controls — their availability is set directly.
      if (SPHAIRAHEDRON_DIRECT_CONTROL_IDS.includes(id)) continue;
      this.host.setDisabled(id, refusedMode);
    }
    for (const select of this.sphairahedronFaceFinishSelects) {
      select.disabled = refusedMode;
    }
    this.sphairahedronPickButton.disabled = refusedMode || !finite;
    // The family select's authored-value option names the raw block (the
    // sphere-inversion select's discipline).
    const familyOption = Array.from(
      this.host.select("sphairahedronFamily").options,
    ).find((o) => o.value === SPHAIRAHEDRON_AUTHORED_OPTION);
    if (familyOption) {
      familyOption.textContent = `Authored: ${JSON.stringify(
        (block as Record<string, unknown>).family ?? null,
      )}`;
    }
    // The per-face finish rows: labels from the resolved construction's
    // scan order (the face colors' attribution), one select per face, rows
    // past the construction's face count hidden. The select reflects the
    // block's authored entry — a bundle match names it, a non-bundle
    // authored value shows the disabled Custom option.
    const faceLabels = sphairahedronFaceLabels(block);
    for (let face = 0; face < this.sphairahedronFaceFinishRows.length; face++) {
      const known = faceLabels !== null && face < faceLabels.length;
      this.sphairahedronFaceFinishRows[face].classList.toggle("hidden", !known);
      if (!known) continue;
      this.sphairahedronFaceFinishLabels[face].textContent = faceLabels[face];
      const entry = block.finishes?.[face];
      const bundle = finishBundleOf(entry ?? undefined);
      this.sphairahedronFaceFinishSelects[face].value = bundle
        ? bundle.id
        : FINISH_CUSTOM_ID;
    }
    for (const [row, note] of Object.entries(this.sphairahedronNotes) as [
      Exclude<SphairahedronNoteRow, "block">,
      HTMLElement,
    ][]) {
      this.host.reason(note, notes[row]);
      note.classList.toggle("hidden", notes[row] === "");
    }
    this.sphairahedronPresentNow = true;
    this.applySphairahedronDormancy();
    if (!refusedMode) return;
    // In Flame/Solid the whole section is inert beside its reason — the
    // panel-ia disable-with-adjacent-reason contract.
    for (const id of SPHAIRAHEDRON_ROW_CONTROL_IDS) {
      if (SPHAIRAHEDRON_DIRECT_CONTROL_IDS.includes(id)) continue;
      this.host.setDisabled(id, true);
    }
    for (const select of this.sphairahedronFaceFinishSelects) {
      select.disabled = true;
    }
    this.sphairahedronPickButton.disabled = true;
  }

  /**
   * Disable the replaced transform system's sections while a
   * sphairahedron block is the subject (refused blocks included) —
   * {@link applyMengerDormancy}'s pass, one subject over.
   */
  private applySphairahedronDormancy(): void {
    if (!this.sphairahedronPresentNow) {
      this.releaseSphairahedronDormancy();
      return;
    }
    for (const { section, note } of this.sphereInversionDormantSections) {
      this.host.reason(note, SPHAIRAHEDRON_DORMANT_REASON);
      note.classList.remove("hidden");
      for (const control of this.dormantSectionControls(section)) {
        if (!control.disabled) {
          control.disabled = true;
          control.dataset.sphairahedronDormant = "true";
        }
        const ids = (control.getAttribute("aria-describedby") ?? "")
          .split(/\s+/)
          .filter(Boolean);
        if (!ids.includes(note.id)) {
          control.setAttribute("aria-describedby", [...ids, note.id].join(" "));
        }
      }
    }
    this.sphairahedronDormancyApplied = true;
  }

  /** Undo {@link applySphairahedronDormancy}: re-enable what it marked and
   * drop its reason from every description. */
  private releaseSphairahedronDormancy(): void {
    if (!this.sphairahedronDormancyApplied) return;
    for (const { section, note } of this.sphereInversionDormantSections) {
      this.host.reason(note, "");
      note.classList.add("hidden");
      for (const control of this.dormantSectionControls(section)) {
        if (control.dataset.sphairahedronDormant !== undefined) {
          control.disabled = false;
          delete control.dataset.sphairahedronDormant;
        }
        const ids = (control.getAttribute("aria-describedby") ?? "")
          .split(/\s+/)
          .filter((id) => id && id !== note.id);
        if (ids.length > 0) {
          control.setAttribute("aria-describedby", ids.join(" "));
        } else {
          control.removeAttribute("aria-describedby");
        }
      }
    }
    this.sphairahedronDormancyApplied = false;
  }

  /**
   * Paint the Sphere inversion section from the document
   * (sphere-inversion-controls.ts decides; this only writes the DOM). The
   * table-driven sync has already put every value on its control; this adds
   * which rows the seed kind reads, the selects' authored-value options, the
   * per-row disclosures, and the Flame/Solid refusal.
   */
  syncSphereInversion(state: AppState): void {
    this.sphereInversionPresentNow = state.sphereInversion !== undefined;
    const block = state.sphereInversion;
    const refusedMode =
      state.renderMode === "flame" || state.renderMode === "solid";
    for (const id of [
      "sphereInversionEnabledCheckbox",
      "sphereInversionArrangement",
      "sphereInversionRadiusSlider",
      "sphereInversionSeedKind",
      "sphereInversionSizeSlider",
      "sphereInversionThicknessSlider",
      "sphereInversionCutRadiusSlider",
      "sphereInversionCutOffsetSlider",
      "sphereInversionDepthSlider",
    ]) {
      this.host.setDisabled(id, refusedMode);
    }
    this.sphereInversionControls.classList.toggle("hidden", !block);
    const notes = block ? sphereInversionControlNotes(block) : null;
    const sectionNote = refusedMode
      ? SPHERE_INVERSION_CONTROLS_MODE_REASON
      : (notes?.block ?? "");
    this.host.reason(this.sphereInversionNote, sectionNote);
    if (!block || !notes) {
      for (const note of Object.values(this.sphereInversionNotes)) {
        this.host.reason(note, "");
        note.classList.add("hidden");
      }
      return;
    }
    const visible = sphereInversionVisibleRows(block);
    this.sphereInversionSizeRow.classList.toggle("hidden", !visible.size);
    for (const key of ["thickness", "cutRadius", "cutOffset"] as const) {
      this.sphereInversionRows[key].classList.toggle("hidden", !visible[key]);
    }
    const kind = sphereInversionSeedKind(block);
    this.sphereInversionSizeCaption.textContent =
      kind === "shell" || kind === "cutShell" ? "Shell radius" : "Ball radius";
    const authored = block as Record<string, unknown>;
    const seed = authored.seed;
    const authoredOption = (id: string, text: string): void => {
      const option = Array.from(this.host.select(id).options).find(
        (o) => o.value === SPHERE_INVERSION_AUTHORED_OPTION,
      );
      if (option) option.textContent = text;
    };
    authoredOption(
      "sphereInversionArrangement",
      `Authored: ${JSON.stringify(authored.arrangement ?? null)}`,
    );
    authoredOption(
      "sphereInversionSeedKind",
      `Authored: ${JSON.stringify(
        typeof seed === "object" && seed !== null && !Array.isArray(seed)
          ? ((seed as Record<string, unknown>).kind ?? null)
          : null,
      )}`,
    );
    for (const [row, note] of Object.entries(this.sphereInversionNotes) as [
      Exclude<SphereInversionNoteRow, "block">,
      HTMLElement,
    ][]) {
      this.host.reason(note, notes[row]);
      note.classList.toggle("hidden", notes[row] === "");
    }
  }
}

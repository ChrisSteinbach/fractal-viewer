import { DialogFocus } from "./dialog-focus";
import type { UiHandlers } from "./ui-handlers";
export type { UiHandlers } from "./ui-handlers";
import { OutputPanel, type ClipExportStatus } from "./output-panel";
import { TimelineView, type TimelineLegVerdict } from "./timeline-view";
import { LegendView } from "./legend-view";
import { Toast, type ToastAction } from "./toast";
import { TransformList, type EditTarget } from "./transform-list";
import { HelpBox } from "./help-box";
import { ViewRows } from "./view-rows";
import { appendBundledShapeOptions, ScalarControls } from "./scalar-controls";
import { ColorRows } from "./color-rows";
import { PanelDialogs } from "./panel-dialogs";
import { ModeSwitch } from "./mode-switch";
import { RendererSections } from "./renderer-sections";
import { PresetMenu } from "./preset-menu";
import { SceneFileActions } from "./scene-file-actions";
import { SceneRows } from "./scene-rows";
import { TilingSection } from "./tiling-section";
import { SubjectSections } from "./subject-sections";
import { ProgressView, type SurfaceProgress } from "./progress-view";
export type { ClipExportStatus } from "./output-panel";
export type { TimelineLegVerdict } from "./timeline-view";
import { GalleryPanel, galleryTimestamp } from "./gallery-panel";
import { EvolutionPanel, type EvolutionWorkspaceView } from "./evolution-panel";
import {
  TransformEditor,
  type FinalSwirlRadiusState,
} from "./transform-editor";
import { surfaceForwardSlot } from "./surface-slots";
export type {
  EvolutionBranchOption,
  EvolutionWorkspaceView,
} from "./evolution-panel";
export type { FinalSwirlRadiusState } from "./transform-editor";

import { ColorPanel } from "./color-panel";
import { ShapeComposerPanel } from "./shape-composer-panel";
import { editHints, type EditHintId } from "./edit-hints";
import { FormulaPanel } from "./formula-panel";
import { glassContext, GlassPanel } from "./glass-panel";
import { SchedulePanel } from "./schedule-panel";

import { MAX_TRANSFORMS } from "../fractal/chaos-game";
import type { PaletteSelection } from "../fractal/palette";
import { type EditorRangeOptions } from "./editor-range";

import type { Transform } from "../fractal/types";
import type { Preset } from "../fractal/presets";
import type { EvolutionPicture } from "./evolution-pictures";
import type { SavedScene } from "./collection";
import type { TimelineStep } from "./timeline";
import { type SampledSolidStatus } from "./solid-render-status";
import type { AppState } from "./state";
import type { FocusInView } from "./surface-focus";
import {
  SurfaceFocusControls,
  type FocusPicking,
} from "./surface-focus-controls";
import {
  sceneLightRows,
  SurfaceLightingControls,
  type RealLightRefusal,
} from "./surface-lighting-controls";
import type {
  PointsAxisProjection,
  PointsViewLayout,
} from "./points-view-layout";
import { displayedIsNonFlat } from "./state";
import { XaosPanel } from "./xaos-panel";

import { shapeTrapSelectValue } from "./control-spec";
import { SPHERE_INVERSION_DORMANT_REASON } from "./sphere-inversion-controls";
import {
  type SurfaceEligibilityRecovery,
  type SurfaceRouteKind,
} from "./surface-eligibility";
import {
  type PanelContext,
  type SurfaceSessionKind,
} from "./panel-applicability";
import type { LegendPaletteControl } from "./legend-spec";
import { MOBILE_BREAKPOINT } from "./constants";
import { type ExportProgressInit } from "./export-progress";
import {
  type FlameTilingOutcome,
  type PointTilingOutcome,
} from "./point-tiling-outcome";
import type { SolidTilingSessionResolution } from "../fractal/solid-tiling-session";
import { installSliderScrollGuard } from "./slider-scroll-guard";
import {
  enhanceRangeWithNumber,
  normalizeRangeWrappingLabel,
  type RangeNumberControl,
} from "./range-number-control";
import {
  BUNDLED_EMITTER_SHAPES,
  BUNDLED_TILING_CLIP_SHAPES,
  BUNDLED_TRAP_SHAPES,
  bundledShapeEntry,
} from "./bundled-shapes";

export type { Preset };
export type { SurfaceSessionKind } from "./panel-applicability";

/**
 * Whether the primary input is a mouse, so the help box can show mouse verbs
 * ("Drag", "Scroll") instead of "1 finger / 2 fingers". Guarded for jsdom and
 * any environment without `matchMedia`, where it falls back to touch wording.
 */
function usesMouse(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia?.("(hover: hover) and (pointer: fine)")?.matches === true
  );
}

/**
 * The human-readable name for a palette id, read from the panel `<select>`
 * that picked it — index.html's option labels are the app's single source of
 * palette display names (ui-color.test.ts pins the option values to
 * `FLAME_PALETTE_IDS`), so the legend reuses them instead of introducing a
 * second copy that could drift. Falls back to the raw id if an option is ever
 * missing.
 */
function paletteDisplayName(
  select: HTMLSelectElement,
  id: PaletteSelection,
): string {
  for (const option of Array.from(select.options)) {
    if (option.value === id) return (option.textContent ?? "").trim() || id;
  }
  return id;
}

/**
 * Owns the control panel and the dynamic transform list. All DOM is built with
 * `createElement`/`textContent` (never `innerHTML`) so user-influenced strings
 * can never be interpreted as markup.
 *
 * `index.html` owns each control's conceptual home and order; this class owns
 * runtime applicability and disclosure across renderer, dimension, and
 * session-kind consumers. Keep those concerns aligned with the control's
 * lifetime and live/restart/next-entry/refused behavior as specified in
 * `docs/panel-ia.md`.
 */

export class Ui {
  private readonly doc: Document;
  private readonly mouse = usesMouse();
  private handlers: UiHandlers | null = null;

  /** The panel's own heading. The system's dimensionality is a live
   * property, so the title tells the truth per generation — "3D IFS
   * Fractal" for a flat system, "4D IFS Fractal" once any map's `w`
   * extension is in play. */
  private readonly panelTitle: HTMLElement;
  private readonly menuToggle: HTMLElement;
  private readonly backdrop: HTMLElement;
  private readonly panel: HTMLElement;
  private readonly transformCount: HTMLElement;
  private readonly addBtn: HTMLButtonElement;
  private readonly addEmitterSelect: HTMLSelectElement;
  private readonly removeBtn: HTMLButtonElement;
  private readonly undoBtn: HTMLButtonElement;
  private readonly redoBtn: HTMLButtonElement;
  private readonly surfaceLightingControls: SurfaceLightingControls;
  private readonly surfaceFocusControls: SurfaceFocusControls;
  private readonly surfaceLightingDisclosure: HTMLElement;
  private readonly surfaceRendererLightingGroup: HTMLElement;
  private readonly surpriseBtn: HTMLButtonElement;
  private readonly driftBtn: HTMLButtonElement;
  private readonly driftTitle: string;
  private readonly regenerateBtn: HTMLButtonElement;

  private readonly watchBuildBtn: HTMLButtonElement;
  private readonly replayCaption: HTMLElement;

  private readonly focus: DialogFocus;
  private readonly output: OutputPanel;
  private readonly timeline: TimelineView;
  private readonly progress: ProgressView;
  private readonly sceneRows: SceneRows;
  private readonly presets: PresetMenu;
  private readonly files: SceneFileActions;
  private readonly modeSwitch: ModeSwitch;
  private readonly sections: RendererSections;
  private readonly dialogs: PanelDialogs;
  private readonly colorRows: ColorRows;
  private readonly scalars: ScalarControls;
  private readonly viewRows: ViewRows;
  private readonly helpBox: HelpBox;
  private readonly transforms: TransformList;
  private readonly legend: LegendView;
  private readonly toasts: Toast;
  private readonly subjects: SubjectSections;
  private readonly tiling: TilingSection;
  private readonly gallery: GalleryPanel;
  private readonly evolution: EvolutionPanel;
  private dynamicRangeSequence = 0;

  private readonly shapeComposer: ShapeComposerPanel;
  private readonly schedule: SchedulePanel;
  private readonly xaos: XaosPanel;
  private readonly finalTransformToggle: HTMLInputElement;
  private readonly transformEditor: TransformEditor;

  private readonly finalLensNote: HTMLElement;

  /** Glass's own section and colors, its mode button and its status line. */
  readonly glass: GlassPanel;
  private readonly formula: FormulaPanel;

  // The preview tier under user control: the quick-previews checkbox is a
  // per-BROWSER viewer pref main.ts seeds at boot
  // (setSurfacePreviewToggle), and the skip button is the one-shot escape
  // from a grinding preview — shown exactly while setSurfaceProgress
  // reports a skippable phase, hidden with the row.
  private readonly surfacePreviewToggle: HTMLInputElement;
  private readonly lightMarkersToggle: HTMLInputElement;
  private readonly surfaceAntialiasNote: HTMLElement;
  private readonly surfaceTrapPrimitiveEditor: HTMLElement;

  /**
   * The ACTIVE surface session's shape: `"escape"` for the escape-time fold
   * render and `"bulb"` for the Mandelbulb — the two FORWARD-ORBIT objects,
   * filled solids whose interior reaches the ball centre, so scene.ts nulls
   * the ball (the measured degeneracy, re-measured on the bulb) and the
   * balloon is permanently inert for both — `"ifs"` for every ordinary IFS or
   * live 4D session, `null` outside a surface session (or before the routing
   * decision lands). Session-scoped like {@link fourDSlabAvailable}, set by
   * the session as it starts and reset as it ends —
   * NOT document-derived like {@link fourDSurfaceLive} above, since "would
   * this document route to escape" needs the same analysis the session's plan
   * already ran; read by updateLabels alongside fourDSurfaceLive to gate the
   * balloon rows.
   */
  private surfaceSessionKind: SurfaceSessionKind | null = null;
  /** Last document context reflected by updateLabels. Session routing can
   * update the shared Balloon editor immediately between refreshes. */
  private panelContext: PanelContext = {
    renderMode: "points",
    dimension: "flat",
    surfaceKind: null,
    glass: null,
  };
  /** The first positively-weighted transform — the one finish a
   * forward-orbit session reads (see {@link surfaceForwardSlot}); refreshed
   * with every transform-list render, the panel's feed of the whole set. */
  private forwardHead = 0;

  private readonly colors: ColorPanel;

  constructor(doc: Document = document) {
    this.doc = doc;
    // Normalize every static wrapping <label> before retaining row references.
    // The numeric companion makes each range a two-input control, which needs
    // an explicit caption label; doing this first also keeps all later byId()
    // fields pointed at the live replacement row rather than its old wrapper.
    for (const range of doc.querySelectorAll<HTMLInputElement>(
      'input[type="range"]',
    )) {
      normalizeRangeWrappingLabel(range);
    }
    this.panelTitle = this.byId("panelTitle");
    this.menuToggle = this.byId("menuToggle");
    this.backdrop = this.byId("backdrop");
    this.panel = this.byId("panel");
    this.transformCount = this.byId("transformCount");
    this.addBtn = this.byId("addBtn");
    this.addEmitterSelect = this.byId("addEmitterSelect");
    appendBundledShapeOptions(
      doc,
      this.addEmitterSelect,
      BUNDLED_EMITTER_SHAPES,
      "custom",
    );
    this.removeBtn = this.byId("removeBtn");
    this.undoBtn = this.byId("undoBtn");
    this.redoBtn = this.byId("redoBtn");
    this.presets = new PresetMenu(
      doc,
      (id) => this.byId(id),
      () => this.handlers,
    );
    this.surfaceLightingControls = new SurfaceLightingControls(
      this.byId("surfaceAuthoredLightingControls"),
      this.byId("surfaceAuthoredLightingNote"),
      (lighting, phase) => this.handlers?.onSurfaceLighting?.(lighting, phase),
      (realLight, phase) =>
        this.handlers?.onSurfaceRealLight?.(realLight, phase),
    );
    this.surfaceFocusControls = new SurfaceFocusControls(
      this.byId<HTMLDetailsElement>("surfaceDepthSection"),
      {
        onDistance: (distance) =>
          this.handlers?.onSurfaceFocusDistance?.(distance),
        onDistanceSettled: () => this.handlers?.onSurfaceFocusSettled?.(),
        onCentre: () => this.handlers?.onSurfaceFocusCentre?.(),
        onPick: (on) => this.handlers?.onSurfaceFocusPick?.(on),
      },
    );
    this.byId("surfaceAuthoredLightingSection").addEventListener("toggle", () =>
      this.handlers?.onSurfaceLightingGuides?.(),
    );
    this.surfaceLightingDisclosure = this.byId("surfaceLightingDisclosure");
    this.surpriseBtn = this.byId("surpriseBtn");
    this.driftBtn = this.byId("driftBtn");
    this.driftTitle = this.driftBtn.title;
    this.regenerateBtn = this.byId("regenerateBtn");

    this.watchBuildBtn = this.byId("watchBuildBtn");
    this.replayCaption = this.byId("replayCaption");
    this.focus = new DialogFocus(this.byId("exportModal"));
    const byId = <T extends HTMLElement>(id: string): T => this.byId<T>(id);
    const reason = (note: HTMLElement, text: string): void =>
      this.setReasonNote(note, text);
    this.dialogs = new PanelDialogs(byId, this.focus);
    this.files = new SceneFileActions(byId, (note, text) =>
      this.setReasonNote(note, text),
    );
    this.output = new OutputPanel(this.focus, byId, reason);
    this.timeline = new TimelineView(doc, byId, reason);
    this.progress = new ProgressView(byId);
    this.helpBox = new HelpBox(doc, byId, this.mouse);
    this.viewRows = new ViewRows(doc, byId, {
      panelContext: () => this.panelContext,
      surfaceSessionKind: () => this.surfaceSessionKind,
    });
    this.colorRows = new ColorRows(byId, {
      scalars: () => this.scalars,
      colors: () => this.colors,
    });
    this.modeSwitch = new ModeSwitch(byId, {
      select: (id) => this.scalars.select(id),
      input: (id) => this.scalars.input(id),
      toast: (message) => this.flashToast(message),
      eligibilityChanged: () => this.transformEditor.applyMaterialDisclosure(),
    });
    this.sections = new RendererSections(doc, byId, this.panel);
    this.sceneRows = new SceneRows(byId, {
      setDisabled: (id, disabled) => this.scalars.setDisabled(id, disabled),
      select: (id) => this.scalars.select(id),
      realLight: () => this.surfaceLightingControls.real,
      colors: () => this.colors,
      landedLatticeCloud: () => this.tiling.landedLatticeCloud,
      holdsSubjectScene: () => this.subjects.holdsSubjectScene,
    });
    this.transforms = new TransformList(doc, byId("transformList"), this.mouse);
    this.legend = new LegendView(doc, byId);
    this.toasts = new Toast(doc, byId("toast"));
    this.subjects = new SubjectSections(byId, {
      setDisabled: (id, disabled) => this.scalars.setDisabled(id, disabled),
      select: (id) => this.scalars.select(id),
      reason,
    });
    this.gallery = new GalleryPanel(
      doc,
      this.focus,
      (id) => this.byId(id),
      (note, text) => this.setReasonNote(note, text),
    );
    this.evolution = new EvolutionPanel(doc, this.focus, (id) => this.byId(id));
    this.shapeComposer = new ShapeComposerPanel(doc, (options) =>
      this.pairDynamicRange(options),
    );
    this.schedule = new SchedulePanel((id) => this.byId(id));
    this.xaos = new XaosPanel(
      this.doc,
      (id) => this.byId(id),
      (options) => this.pairDynamicRange(options),
    );
    this.presets.appendSources(this.schedule.presets);
    this.presets.appendSources(this.xaos.presets);
    this.finalTransformToggle = this.byId("finalTransformToggle");
    this.transformEditor = new TransformEditor(this.byId("transformEditor"), {
      handlers: () => this.handlers,
      shapeComposer: this.shapeComposer,
      pair: (options) => this.pairDynamicRange(options),
      hint: (id, final) => this.editHint(id, final),
      reason: (note, text) => this.setReasonNote(note, text),
      material: () => ({
        eligibility: this.modeSwitch.eligibility,
        forwardHead: this.forwardHead,
        sphereInversionPresent: this.subjects.sphereInversionPresent,
        sphairahedronPresent: this.subjects.sphairahedronPresent,
        realLight: this.surfaceLightingControls.real,
      }),
    });
    this.surfaceRendererLightingGroup = this.byId(
      "surfaceRendererLightingGroup",
    );
    this.glass = new GlassPanel(doc, {
      setDisabled: (id, disabled) => {
        this.scalars.setDisabled(id, disabled);
      },
      setRampDisabled: (kind, disabled) => {
        this.colors.setRampDisabled(kind, disabled);
      },
    });
    this.formula = new FormulaPanel(doc, (id, disabled) => {
      this.scalars.setDisabled(id, disabled);
    });
    this.finalLensNote = this.byId("finalLensNote");
    this.surfacePreviewToggle = this.byId("surfacePreviewToggle");
    this.lightMarkersToggle = this.byId("lightMarkersToggle");
    this.surfaceAntialiasNote = this.byId("surfaceAntialiasNote");
    this.surfaceTrapPrimitiveEditor = this.byId("surfaceTrapPrimitiveEditor");
    this.scalars = new ScalarControls(doc, byId, () => this.handlers);
    appendBundledShapeOptions(
      doc,
      this.scalars.select("surfaceTrapShape"),
      BUNDLED_TRAP_SHAPES,
      "custom",
    );
    appendBundledShapeOptions(
      doc,
      this.scalars.select("tilingClip"),
      BUNDLED_TILING_CLIP_SHAPES,
      "authored",
    );
    this.tiling = new TilingSection((id) => this.byId(id), {
      setDisabled: (id, disabled) => this.scalars.setDisabled(id, disabled),
      select: (id) => this.scalars.select(id),
    });
    this.colors = new ColorPanel(doc, (id) => this.byId(id));

    // A vertical scroll swipe that lands on a slider must not edit it, and it
    // does not even try: the guard PREVENTS the tap-jump rather than undoing
    // it afterwards, and drives the touch drag itself as the price. See
    // slider-scroll-guard.ts for the full story, including why the obvious
    // preventDefault does not work.
    installSliderScrollGuard(this.panel);

    // Undo/Redo sticks to the top of the scrolling panel (style.css,
    // "Undo/Redo, pinned"); its pinned look hangs on a class CSS cannot set.
    this.trackUndoRedoPin();
  }

  /** Mark `#undoRedoRow` `.pinned` while it is stuck: the panel is scrolled
   * and the row's top sits at its sticky inset from the panel's content
   * edge, which is where both engines pin it. Read on each panel scroll, the
   * event that pins and unpins it (a layout change above the row is picked
   * up by the next one). The class is a look only: no app code reads it
   * (the panel contrast gate does, to find the pinned state). */
  private trackUndoRedoPin(): void {
    const view = this.doc.defaultView;
    if (view === null) return;
    const panel = this.panel;
    const row = this.byId("undoRedoRow");
    panel.addEventListener(
      "scroll",
      () => {
        const pinTop =
          panel.getBoundingClientRect().top +
          panel.clientTop +
          (Number.parseFloat(view.getComputedStyle(panel).paddingTop) || 0) +
          (Number.parseFloat(view.getComputedStyle(row).top) || 0);
        row.classList.toggle(
          "pinned",
          panel.scrollTop > 0 &&
            row.getBoundingClientRect().top <= pinTop + 0.5,
        );
      },
      { passive: true },
    );
  }

  private byId<T extends HTMLElement>(id: string): T {
    const el = this.doc.getElementById(id);
    if (!el) throw new Error(`Missing required element #${id}`);
    return el as T;
  }

  /** Pair one hand-built range with a semantic numeric editor. Existing range
   * listeners remain the sole range mutation path; the companion callback
   * forwards only number-originated edits, preventing duplicate live updates.
   * The formatted readout remains visible and is an accessible description:
   * it carries units (%, °, ×) and derived state such as Scale W's “auto”. */
  private pairDynamicRange(options: EditorRangeOptions): RangeNumberControl {
    if (!options.readout.id) {
      let candidate: string;
      do {
        this.dynamicRangeSequence += 1;
        candidate = `dynamicRangeReadout${String(this.dynamicRangeSequence)}`;
      } while (this.doc.getElementById(candidate) !== null);
      options.readout.id = candidate;
    }
    const descriptions =
      options.slider
        .getAttribute("aria-describedby")
        ?.trim()
        .split(/\s+/)
        .filter(Boolean) ?? [];
    if (!descriptions.includes(options.readout.id)) {
      descriptions.push(options.readout.id);
    }
    options.slider.setAttribute("aria-describedby", descriptions.join(" "));
    const control = enhanceRangeWithNumber(options.slider, {
      min: options.min,
      max: options.max,
      step: options.step,
      adapter: options.adapter,
      precision: options.precision,
      widenToDraft: options.widenToDraft,
      widenLimit: options.widenLimit,
      ariaLabel: `${options.ariaLabel} exact value`,
      formatValue: options.formatValue,
      onInput: (value, source) => {
        if (source === "number") options.onNumberInput(value);
      },
      onCommit: options.onNumberCommit,
    });
    control.setValue(options.value);
    return control;
  }

  surfaceLightingEditorOpen(): boolean {
    return this.byId<HTMLDetailsElement>("surfaceAuthoredLightingSection").open;
  }

  bind(handlers: UiHandlers): void {
    this.handlers = handlers;

    this.menuToggle.addEventListener("click", () => handlers.onTogglePanel());
    this.backdrop.addEventListener("click", () => handlers.onClosePanel());
    this.addBtn.addEventListener("click", () => handlers.onAdd());
    this.addEmitterSelect.addEventListener("change", () => {
      const value = this.addEmitterSelect.value;
      const entry = bundledShapeEntry(value);
      this.addEmitterSelect.value = "";
      if (value === "custom") handlers.onAddEmitter("custom");
      else if (entry?.emitter) handlers.onAddEmitter(entry.kind);
    });
    this.removeBtn.addEventListener("click", () => handlers.onRemove());
    this.undoBtn.addEventListener("click", () => handlers.onUndo());
    this.redoBtn.addEventListener("click", () => handlers.onRedo());
    this.schedule.bind(handlers);
    this.xaos.bind(handlers);
    this.surpriseBtn.addEventListener("click", () => handlers.onSurprise());
    this.driftBtn.addEventListener("click", () => handlers.onDriftToggle());
    this.regenerateBtn.addEventListener("click", () => handlers.onRegenerate());
    this.gallery.bind(handlers);

    this.evolution.bind(handlers);
    this.output.bind(handlers);
    this.timeline.bind(handlers);
    this.progress.bind(handlers);
    this.sceneRows.bind(handlers);
    this.presets.bind(handlers);
    this.files.bind(handlers);
    this.modeSwitch.bind(handlers);
    this.dialogs.bind(handlers);
    this.viewRows.bind(handlers);
    this.subjects.bind(handlers);
    this.watchBuildBtn.addEventListener("click", () => handlers.onWatchBuild());
    this.scalars.bind(handlers);
    this.finalTransformToggle.addEventListener("change", () =>
      handlers.onToggleFinalTransform(this.finalTransformToggle.checked),
    );
    this.surfacePreviewToggle.addEventListener("change", () => {
      handlers.onSurfacePreviewToggle(this.surfacePreviewToggle.checked);
    });
    this.lightMarkersToggle.addEventListener("change", () => {
      handlers.onLightMarkersToggle(this.lightMarkersToggle.checked);
    });
    this.colors.bind(handlers);
  }

  /** Which shape the active surface session actually routed to (see
   * {@link surfaceSessionKind}) — the session sets it once as it starts
   * and resets it to `null` as it ends,
   * mirroring {@link setFourDSlabAvailable}'s own routing-pushed pattern.
   * The checkbox already carries the last state reflected by updateLabels,
   * so the refusal can update immediately; the caller's established refreshUi
   * after routing then reconciles it with the newest document state. */
  setSurfaceSessionKind(kind: SurfaceSessionKind | null): void {
    this.surfaceSessionKind = kind;
    this.panelContext = { ...this.panelContext, surfaceKind: kind };
    const context: PanelContext = {
      ...this.panelContext,
      // A non-null kind arrives from an active Surface session, or from exact
      // Glass. Use that renderer immediately; updateLabels will reconcile the
      // full context.
      renderMode:
        kind === null || this.panelContext.glass
          ? this.panelContext.renderMode
          : "surface",
    };
    this.sceneRows.syncBalloon(context);
    this.sceneRows.refreshFloor(context);
  }

  /** Why real light cannot draw this scene here, or null when it can. The
   * panel shows it at the next {@link updateLabels}. */
  setRealLightRefusal(refusal: RealLightRefusal | null): void {
    this.surfaceLightingControls.setRealLightRefusal(refusal);
  }

  /** Whether the next click on the picture picks what is sharp. */
  setSurfaceFocusPicking(picking: FocusPicking): void {
    this.surfaceFocusControls.setPicking(picking);
  }

  /** How far off the sharp place is, as the camera moves. */
  setSurfaceFocusInView(seen: FocusInView | null): void {
    this.surfaceFocusControls.follow(seen);
  }

  /** Apply the active Solid session's centre-density refusal result. The
   * authored balloon flag remains checked while refused so switching to an
   * eligible system restores the user's intent rather than erasing it. */
  setSolidBalloonAvailable(available: boolean): void {
    this.sceneRows.setSolidBalloonAvailable(available);
    this.sceneRows.syncBalloon(this.panelContext);
  }

  /**
   * Reflect the sphairahedron family's mode refusal: disable both mode
   * buttons with the reason on their tooltips and key the Balloon rows'
   * dormancy — the sphere-inversion setter's twin.
   */
  /**
   * Record a sphairahedron scene's PRESENCE (the balloon-echo dormancy
   * note's input; the mode buttons' refusal state is the composite's —
   * `setSubjectModeRefusal`, one writer for the shared buttons).
   */
  setSphairahedronScenePresent(present: boolean): void {
    this.subjects.setSphairahedronScenePresent(present);
    this.sceneRows.syncBalloon(this.panelContext);
  }

  /** A map editor's own line of the same table, which exists only while the
   * editor does. */
  private editHint(id: EditHintId, final = false): HTMLElement {
    const hint = this.doc.createElement("p");
    hint.className = "flame-hint";
    hint.id = id;
    hint.textContent = editHints(this.panelContext, { final })[id];
    return hint;
  }

  /** Say in each section what a change does in the renderer that draws now
   * (edit-hints.ts). */
  private syncEditHints(state: AppState, nonFlat: boolean): void {
    const hints = editHints(this.panelContext, {
      deferred: nonFlat || state.balloonEcho,
      final: state.selectedTransform === "final",
    });
    for (const [id, text] of Object.entries(hints)) {
      const hint = this.doc.getElementById(id);
      if (hint) hint.textContent = text;
    }
  }

  /** Reflect scalar state into labels, inputs, the help box, and the panel. */
  updateLabels(state: AppState): void {
    // Release the replaced system's sections BEFORE their owners re-sync, so
    // an owner's own disabled state (a one-transform Remove) wins afterwards.
    this.subjects.releaseReplaced(state);
    // What the ACTIVE mode draws: a sphere-inversion block's dimension in
    // Surface, the preserved transforms' in Points/Flame/Solid (state.ts).
    const nonFlat = displayedIsNonFlat(state);
    const panelContext: PanelContext = {
      renderMode: state.renderMode,
      dimension: nonFlat ? "nonFlat" : "flat",
      surfaceKind: this.surfaceSessionKind,
      glass: glassContext(state),
    };
    this.panelContext = panelContext;
    this.transformCount.textContent = String(state.transforms.length);
    const transformLimitReached = state.transforms.length >= MAX_TRANSFORMS;
    this.addBtn.disabled = transformLimitReached;
    this.addEmitterSelect.disabled = transformLimitReached;
    this.removeBtn.disabled = state.transforms.length <= 1;
    this.scalars.sync(state);
    this.colors.syncRamps(state);
    this.surfaceLightingControls.sync(state, panelContext);
    this.transformEditor.applyMaterialDisclosure();
    const realLight = this.surfaceLightingControls.real;
    this.surfaceFocusControls.sync(state, panelContext, realLight);
    const light = sceneLightRows(state, panelContext, realLight);
    this.surfaceRendererLightingGroup.classList.toggle("hidden", !light);
    if (light) {
      const { text, rest } = light;
      this.setReasonNote(this.surfaceLightingDisclosure, text);
      this.scalars.setDisabled("surfaceLightAzimuthSlider", rest.turn);
      this.scalars.setDisabled("surfaceLightElevationSlider", rest.turn);
      this.scalars.setDisabled("surfaceAmbientSlider", rest.ambient);
      this.scalars.setDisabled("surfaceEnvLightSlider", rest.environment);
    }

    this.schedule.sync(state, panelContext);

    this.finalTransformToggle.checked = state.finalTransform !== undefined;
    const dormantLens =
      state.sphereInversion !== undefined && state.finalTransform !== undefined;
    this.setReasonNote(
      this.finalLensNote,
      dormantLens ? SPHERE_INVERSION_DORMANT_REASON : "",
    );
    this.finalLensNote.classList.toggle("hidden", !dormantLens);
    this.subjects.syncSphereInversion(state);

    this.modeSwitch.sync(state.renderMode);
    this.files.sync(state.renderMode);
    this.tiling.sync(state, nonFlat, this.panelContext);
    this.syncEditHints(state, nonFlat);
    this.panelTitle.textContent = nonFlat ? "4D IFS Fractal" : "3D IFS Fractal";
    this.sections.sync(state, panelContext);
    this.sceneRows.syncFog(state, panelContext);
    // Glass decides after these: it hides rows the color source would show.
    this.colorRows.sync(state, nonFlat);
    this.glass.sync(state, panelContext);
    // One shared Balloon presentation stays in place across renderer and
    // dimension changes. Surface route and Solid centre refusals disable that
    // authored editor in place without clearing its document state.
    this.sceneRows.syncBalloon(panelContext);
    this.sceneRows.syncFlameHighlight(state);
    this.sceneRows.syncFloor(state, panelContext);
    this.formula.sync(state, panelContext);
    // The Menger carve's section — always reachable (it AUTHORS the second
    // subject block), its controls disabled beside the mode reason in
    // Flame/Solid, whose renders refuse the family. Its 4D rows show when
    // the block already carries a w extension (the same both-ways rule the
    // chain twist's 4D rows read; the block IS the scene's dimension, so
    // nonFlat alone would be circular with it).
    this.subjects.syncMengerTwist(state, nonFlat);
    // The Sphairahedron section — always reachable (it AUTHORS the third
    // subject block), its controls disabled beside the mode reason in
    // Flame/Solid, whose renders refuse the family. Its moduli rows show
    // what the block's family reads; the sphere-inversion sync's shape.
    this.subjects.syncSphairahedron(state);
    this.shapeComposer.sync(
      this.surfaceTrapPrimitiveEditor,
      state.shapeTrap?.shape,
      shapeTrapSelectValue(state),
      "trap",
      (shape) => this.handlers?.onShapeTrapShape(shape),
    );
    this.output.setMotionRecordingRefused(state.renderMode === "glass");
    this.viewRows.sync(state, nonFlat, panelContext.glass);
    this.sections.settle(state.renderMode);
    this.legend.update(state, nonFlat, (control, id) =>
      this.paletteNameFor(control, id),
    );
    this.helpBox.sync(state, {
      nonFlat,
      ...this.viewRows.helpView,
    });

    this.panel.classList.toggle("open", state.panelOpen);
    this.backdrop.classList.toggle(
      "visible",
      state.panelOpen && window.innerWidth <= MOBILE_BREAKPOINT,
    );
    this.menuToggle.textContent = state.panelOpen ? "✕" : "☰";
    this.menuToggle.setAttribute(
      "aria-label",
      state.panelOpen ? "Close controls" : "Open controls",
    );
    // Last, after every owner above has synced its own availability.
    this.subjects.applySphereInversionDormancy();
  }

  setPointCount(
    count: number,
    outcome?: PointTilingOutcome,
    matchesAuthored = true,
  ): void {
    this.tiling.setPointCount(count, outcome, matchesAuthored);
  }

  setFlameTilingOutcome(outcome?: FlameTilingOutcome, pending = false): void {
    this.tiling.setFlameTilingOutcome(outcome, pending);
  }

  setSolidTilingStatus(status: SolidTilingSessionResolution | null): void {
    this.tiling.setSolidTilingStatus(status);
  }

  setReplayPointCount(count: number): void {
    this.tiling.setReplayPointCount(count);
  }

  /**
   * Reflect undo/redo availability (disabled ⇔ nothing to step to). Driven by
   * main.ts's history stacks rather than AppState — the stacks are session-only
   * and live outside the state object, like the 4D tumble clock.
   */
  setUndoRedo(canUndo: boolean, canRedo: boolean): void {
    this.undoBtn.disabled = !canUndo;
    this.redoBtn.disabled = !canRedo;
  }

  setRecordingState(elapsedLabel: string | null): void {
    this.output.setRecordingState(elapsedLabel);
  }

  setRecordMotionState(progress: string | null): void {
    this.output.setRecordMotionState(progress);
  }

  setMotionClipDuration(seconds: number): void {
    this.output.setMotionClipDuration(seconds);
  }

  setMotionClipFps(fps: number): void {
    this.output.setMotionClipFps(fps);
  }

  setClipNotes(motion: string | null, timeline: string | null): void {
    this.output.setClipNotes(motion, timeline);
  }

  setTimelineExportFps(fps: number): void {
    this.output.setTimelineExportFps(fps);
  }

  /**
   * Write `text` into a frequently refreshed live region only when it differs
   * from what the note already shows. Shared by {@link galleryDriftNote},
   * {@link exportCollectionNote} and {@link timelineNote}: their setters can
   * re-run on every document drag/panel refresh/timeline edit/collection
   * change whether or not the reason changed. A plain
   * textContent write would re-announce unchanged prose to a screen reader.
   *
   * Honest scope note (wave-5 review): two of the latter notes live inside
   * collapsible accordion sections, and a closed `<details>`' content is
   * not exposed to AT — a reason written while its section is closed is
   * not announced, and this guard means opening the section does not
   * re-write it either. That matches the file's existing in-section notes
   * (flameSupersampleNote, solidResolutionNote), and the note is ordinary
   * VISIBLE prose beside the button whenever the section is open — the
   * discoverability half of the fix, which is the half a hover-only
   * title never had. Announce-on-change is the bonus for the open case,
   * not the load-bearing channel.
   */
  private setReasonNote(note: HTMLElement, text: string): void {
    if (note.textContent !== text) note.textContent = text;
  }

  /**
   * Repopulate the Hybrid schedule picker's Saved scenes group — one
   * option per collection entry, value `saved:<id>` (the same id
   * `onLoadFromCollection` addresses). main.ts calls this at boot and
   * after every collection mutation, so the picker tracks the gallery
   * without rebuilding on every updateLabels tick (an open dropdown must
   * not have its options replaced under the pointer).
   */
  setScheduleSavedScenes(entries: { id: string; createdAt: number }[]): void {
    this.replaceSavedSceneOptions(this.schedule.saved, entries);
  }

  /** Each picker owns its own option elements. */
  setXaosAddSourceSavedScenes(
    entries: { id: string; createdAt: number }[],
  ): void {
    this.replaceSavedSceneOptions(this.xaos.saved, entries);
  }

  private replaceSavedSceneOptions(
    group: HTMLOptGroupElement,
    entries: { id: string; createdAt: number }[],
  ): void {
    group.textContent = "";
    for (const entry of entries) {
      const option = this.doc.createElement("option");
      option.value = `saved:${entry.id}`;
      // A saved scene has no name; use the gallery card's own timestamp as
      // its identity in both independent composition pickers.
      option.textContent = galleryTimestamp(entry.createdAt);
      group.appendChild(option);
    }
  }

  resetXaosAddSource(): void {
    this.xaos.resetSource();
  }

  /** Reflect whether the ambient drift show is running on the Drift
   * toggle: lit + "stop" affordance while active, ghost otherwise. */
  setDriftActive(on: boolean): void {
    this.driftBtn.textContent = on ? "■ Stop drifting" : "▶ Drift";
    this.driftBtn.setAttribute("aria-pressed", String(on));
    this.driftBtn.classList.toggle("btn-ghost", !on);
    this.driftBtn.classList.toggle("btn-blue", on);
  }

  /** Enable/disable the Drift toggle for the OS reduced-motion
   * preference: no motion means no drift, so the button explains itself
   * instead of silently doing nothing with a swapped-in title. */
  setDriftAvailable(available: boolean): void {
    this.gallery.setDriftAvailable(available);
    this.driftBtn.disabled = !available;
    this.driftBtn.title = available
      ? this.driftTitle
      : "Unavailable: your system asks for reduced motion";
  }

  openGallery(scenes: SavedScene[]): void {
    this.gallery.openGallery(scenes);
  }
  closeGallery(): void {
    this.gallery.closeGallery();
  }
  renderGallery(scenes: SavedScene[]): void {
    this.gallery.renderGallery(scenes);
  }

  /** The display name of a palette id, read off the panel `<select>` that
   * picked it — the legend's own lookup, exposed so the scene description
   * names palettes the same words the legend captions them with. */
  paletteNameFor(control: LegendPaletteControl, id: PaletteSelection): string {
    return paletteDisplayName(this.scalars.select(control), id);
  }

  openMutations(): void {
    this.evolution.openMutations();
  }
  closeMutations(): void {
    this.evolution.closeMutations();
  }
  mutationsOpen(): boolean {
    return this.evolution.mutationsOpen();
  }
  setEvolutionWorkspace(view: EvolutionWorkspaceView): void {
    this.evolution.setEvolutionWorkspace(view);
  }
  resetMutationCells(): void {
    this.evolution.resetMutationCells();
  }
  setMutationCurrent(picture: EvolutionPicture, tag = "current"): void {
    this.evolution.setMutationCurrent(picture, tag);
  }
  setMutationCell(
    index: number,
    picture: EvolutionPicture,
    wild: boolean,
    retainedLabel?: string,
  ): void {
    this.evolution.setMutationCell(index, picture, wild, retainedLabel);
  }
  setMutationCellUnavailable(index: number, reason: string): void {
    this.evolution.setMutationCellUnavailable(index, reason);
  }

  showExportProgress(init: ExportProgressInit): void {
    this.output.showExportProgress(init);
  }

  setExportProgress(status: { pct: number | null; note: string }): void {
    this.output.setExportProgress(status);
  }

  hideExportProgress(): void {
    this.output.hideExportProgress();
  }

  setSavePngBusy(busy: boolean): void {
    this.output.setSavePngBusy(busy);
  }

  setClipExportStatus(status: ClipExportStatus | null): void {
    this.output.setClipExportStatus(status);
  }

  /** Show the "Watch it build" narration pill, or hide it with null. */
  setReplayCaption(text: string | null): void {
    if (text === null) {
      this.replayCaption.classList.add("hidden");
      return;
    }
    this.replayCaption.textContent = text;
    this.replayCaption.classList.remove("hidden");
  }

  renderTimeline(steps: TimelineStep[], durationLabel: string): void {
    this.timeline.renderTimeline(steps, durationLabel);
  }

  setTimelineLegVerdicts(
    verdicts: ReadonlyMap<string, TimelineLegVerdict>,
  ): void {
    this.timeline.setTimelineLegVerdicts(verdicts);
  }

  setTimelineLoaded(id: string | null): void {
    this.timeline.setTimelineLoaded(id);
  }

  setTimelineNextLegVerdict(verdict: TimelineLegVerdict | null): void {
    this.timeline.setTimelineNextLegVerdict(verdict);
  }

  setTimelineActive(on: boolean): void {
    this.timeline.setTimelineActive(on);
  }

  setTimelineAvailable(available: boolean): void {
    this.timeline.setTimelineAvailable(available);
  }

  setTimelineExportProgress(progress: string | null): void {
    this.timeline.setTimelineExportProgress(progress);
  }

  flashToast(message: string, action?: ToastAction): void {
    this.toasts.flashToast(message, action);
  }

  flashReason(reason: string): void {
    this.toasts.flashReason(reason);
  }

  setReplayShowcaseLegend(on: boolean): void {
    this.legend.setReplayShowcaseLegend(on);
  }

  setFlameProgress(iterationsDone: number, iterationsBudget: number): void {
    this.progress.setFlameProgress(iterationsDone, iterationsBudget);
  }

  setFlameEstimating(): void {
    this.progress.setFlameEstimating();
  }

  setFlameEstimateProgress(done: number, total: number): void {
    this.progress.setFlameEstimateProgress(done, total);
  }

  setSampledSolidStatus(status: SampledSolidStatus): void {
    this.progress.setSampledSolidStatus(status);
  }

  setSolidProgress(iterationsDone: number, iterationsBudget: number): void {
    this.progress.setSolidProgress(iterationsDone, iterationsBudget);
  }

  setSolidResolutionNote(effective: number | null, requested?: number): void {
    this.progress.setSolidResolutionNote(effective, requested);
  }

  /**
   * Record a sphere-inversion scene's PRESENCE (the balloon-echo dormancy
   * note's input; the mode buttons' refusal state is the composite's —
   * `setSubjectModeRefusal`, one writer for the shared buttons).
   */
  setSphereInversionScenePresent(present: boolean): void {
    this.subjects.setSphereInversionScenePresent(present);
    this.sceneRows.syncBalloon(this.panelContext);
  }

  setSurfaceProgress(progress: SurfaceProgress | null): void {
    this.progress.setSurfaceProgress(progress);
  }

  /** Seed the "Quick previews" checkbox from the stored viewer pref at boot
   * — the checkbox itself is the live source of truth afterward, so this is
   * a one-time write, not a sync. */
  setSurfacePreviewToggle(on: boolean): void {
    this.surfacePreviewToggle.checked = on;
  }

  /** Seed "Show light markers" from the stored viewer pref at boot, the
   * {@link setSurfacePreviewToggle} discipline. */
  setLightMarkersToggle(on: boolean): void {
    this.lightMarkersToggle.checked = on;
  }

  /** Disclose a diagnostic query override beside the authored choice; no
   * override carries no prose (the owner's red line for ambient copy — the
   * element collapses via style.css's :empty rule). */
  setSurfaceSamplesOverride(samples: number | null): void {
    this.surfaceAntialiasNote.textContent =
      samples === null
        ? ""
        : `Diagnostic override active: ${String(samples)} samples/pixel is used for settles and Save PNG; the saved choice remains unchanged.`;
  }

  /**
   * Rebuild the "select to edit" list: a camera row, one row per transform,
   * and — when a final transform is enabled — a lens row at the bottom.
   */
  renderTransformList(
    transforms: Transform[],
    selected: EditTarget,
    finalTransform: Transform | null,
  ): void {
    // The list render is the panel's feed of the WHOLE transform set, so
    // it is where the forward-orbit head is read off (a weight edit can move
    // it); the finish disclosure re-applies in case the editor is live.
    this.forwardHead = surfaceForwardSlot(transforms).baseIndex;
    this.transformEditor.applyMaterialDisclosure();
    this.transforms.render(transforms, selected, finalTransform, (target) =>
      this.handlers?.onSelect(target),
    );
    this.subjects.applySphereInversionDormancy();
  }

  /**
   * Rebuild the Xaos section's document-driven half — the leak-dial rows
   * and the matrix table — from the current transform list. Called from
   * `refreshUi()` (add/remove/preset/undo-redo/select — the discrete
   * edits, exactly like {@link renderTransformList}), NEVER from
   * `updateLabels()` alone: that runs on every scalar-slider "input" tick
   * across the WHOLE panel (`onScalarControl`'s own doc), and rebuilding a
   * 24-square matrix on every tick of an unrelated fog/glow/exposure drag
   * would be wasted work on every one of them. Cell commits and leak-dial
   * drags call this themselves (via `onXaosCell`/`onXaosLeak`'s editor
   * wiring) exactly when a rebuild is safe — see the Advanced matrix's own
   * `change`-not-`input` choice below.
   */
  renderXaosSection(transforms: Transform[]): void {
    this.xaos.render(transforms);
    this.subjects.applySphereInversionDormancy();
  }

  /**
   * Show per-axis sliders for the selected transform, or clear them in camera
   * mode. Rebuilds when the selection changes; otherwise re-syncs the existing
   * sliders so drag edits and slider edits stay in step.
   *
   * `transformCount` is how many base maps the system holds — everything else
   * the editor shows is a property of the transform itself, but the Color
   * group's derived palette slot is a property of the map's
   * position among ALL of them (`chaos-game.ts`'s `derivedColorIndex`), so it
   * has to be passed in rather than inferred here. Required, not defaulted:
   * a silently-assumed count would render a plausible but wrong slot.
   */
  renderTransformEditor(
    transform: Transform | null,
    target: EditTarget,
    transformCount: number,
  ): void {
    this.transformEditor.render(transform, target, transformCount);
    this.subjects.applySphereInversionDormancy();
  }

  setFinalSwirlRadius(state: FinalSwirlRadiusState | null): void {
    this.transformEditor.setFinalSwirlRadius(state);
  }

  setFourDSlice(
    on: boolean,
    center: number,
    relColor: boolean,
    thickness: number,
  ): void {
    this.viewRows.setFourDSlice(on, center, relColor, thickness);
  }

  setContinuousZoom(enabled: boolean, status: string): void {
    this.viewRows.setContinuousZoom(enabled, status);
  }

  setFourDSlabAvailable(
    available: boolean,
    reason:
      | "swirl"
      | "tiling"
      | "condensation"
      | "sphereInversion"
      | "menger"
      | "sphairahedron"
      | null = null,
  ): void {
    this.viewRows.setFourDSlabAvailable(available, reason);
  }

  resetFourDSlice(): void {
    this.viewRows.resetFourDSlice();
  }

  resetAutoOrbitSpeed(): void {
    this.viewRows.resetAutoOrbitSpeed();
  }

  resetFourDTumbleSpeed(on: boolean): void {
    this.viewRows.resetFourDTumbleSpeed(on);
  }

  setFourDTumbleActive(on: boolean): void {
    this.viewRows.setFourDTumbleActive(on);
  }

  setMotionHeld(held: boolean): void {
    this.viewRows.setMotionHeld(held);
  }

  setAutoMotionToggle(on: boolean): void {
    this.viewRows.setAutoMotionToggle(on);
  }

  setPointsViewLayout(layout: PointsViewLayout): void {
    this.viewRows.setPointsViewLayout(layout);
  }

  setPointsAxisProjection(projection: PointsAxisProjection): void {
    this.viewRows.setPointsAxisProjection(projection);
  }

  openAbout(): void {
    this.dialogs.openAbout();
  }

  closeAbout(): void {
    this.dialogs.closeAbout();
  }

  openDescribe(): void {
    this.dialogs.openDescribe();
  }

  closeDescribe(): void {
    this.dialogs.closeDescribe();
  }

  setDescribeText(text: string, linkNote?: string): void {
    this.dialogs.setDescribeText(text, linkNote);
  }

  describeTextValue(): string {
    return this.dialogs.describeTextValue();
  }

  setDescribeLinkAvailability(available: boolean): void {
    this.dialogs.setDescribeLinkAvailability(available);
  }

  describeIncludesLink(): boolean {
    return this.dialogs.describeIncludesLink();
  }

  setFlameSupersampleNote(effective: number | null, requested?: number): void {
    this.progress.setFlameSupersampleNote(effective, requested);
  }

  setFlameBackendNote(
    backend: "gpu" | "cpu" | null,
    adapter?: string,
    detail?: string,
    software = false,
  ): void {
    this.progress.setFlameBackendNote(backend, adapter, detail, software);
  }

  setSoftwareRendererNote(text: string | null): void {
    this.progress.setSoftwareRendererNote(text);
  }

  setSubjectModeRefusal(note: string | null): void {
    this.modeSwitch.setSubjectModeRefusal(note);
  }

  setSurfaceEligibility(
    status: "eligible" | "degraded" | "ineligible",
    detail: string | null,
    kind: SurfaceRouteKind | null = null,
    recovery: SurfaceEligibilityRecovery | null = null,
  ): void {
    this.modeSwitch.setSurfaceEligibility(status, detail, kind, recovery);
  }

  presetSectionOpen(): boolean {
    return this.presets.presetSectionOpen();
  }

  presetMenuValues(): string[] {
    return this.presets.presetMenuValues();
  }

  setPresetMorphMarks(
    marks: ReadonlyMap<string, boolean> | null,
    hint: string | null,
  ): void {
    this.presets.setPresetMorphMarks(marks, hint);
  }

  /** Reflect the saved-scene count on the "▦ Gallery (N)" button — and on
   * "⬇ Back up collection"'s enabled state: an empty collection has
   * nothing to back up, and the swapped-in title says so instead of
   * leaving a dead button unexplained, the same self-explaining pattern as
   * {@link syncGalleryDriftBtn}. {@link exportCollectionNote} mirrors the
   * same reason in prose beside the button — see
   * {@link setDriftAvailable}'s doc comment for why. */
  setCollectionCount(count: number): void {
    this.files.setCollectionCount(count);
  }

  setPortableLinkSharingAvailable(available: boolean): void {
    this.files.setPortableLinkSharingAvailable(available);
  }

  setLinkRendererToggle(on: boolean): void {
    this.files.setLinkRendererToggle(on);
  }
}

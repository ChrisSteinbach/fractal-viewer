/** What the control panel's tests share (`ui.test.ts` and its `ui-*.test.ts`
 * siblings, one per panel section): the production markup, mounted fresh for
 * every test, a full set of silent handlers, and ways to find a control. */

import type { Ui } from "./ui";
import type { UiHandlers } from "./ui-handlers";
import { createPanelRefresh } from "./panel-refresh";
import { createRendererEligibility } from "./renderer-eligibility";
import { toSnapshot } from "./scene-snapshot";
import { initialState } from "./state-initial";
import type { AppState } from "./state-model";
import { applyScalarControl } from "./control-spec-core";
import type { ScalarControlSpec } from "./control-spec-core";
import { defaultTransforms } from "../examples/presets-flakes";
import type { Transform } from "../shape/types";
import indexHtml from "./index.html?raw";

// Load the production markup itself so the Ui↔DOM contract has one source of
// truth: the constructor throws on any missing element, so renaming or removing
// one in index.html fails these tests instead of silently breaking the app.
//
// Parsed once per file instead of once per test: importNode below always
// deep-clones, so this template is never changed by a test.
const parsed = new DOMParser().parseFromString(indexHtml, "text/html");

/** Put a new copy of the panel's markup in the place of the old one. A `Ui`
 * needs one to itself: it rearranges what it binds. */
export function mountPanel(): void {
  document.body.replaceChildren();
  for (const node of Array.from(parsed.body.children)) {
    // Skip the module script tag — we exercise Ui, not the app bootstrap.
    if (node.tagName === "SCRIPT") continue;
    document.body.appendChild(document.importNode(node, true));
  }
}

/** Give every test in the calling file its own copy of the panel's markup. */
export function usePanelMarkup(): void {
  beforeEach(mountPanel);

  // One real macrotask turn per test, which is what drains jsdom's queued
  // <details> toggle tasks. jsdom schedules one of those as a 0ms setTimeout
  // BOUND TO THE ELEMENT whenever `open` is added or removed — index.html
  // carries exactly one open section, so the importNode above queues a task
  // per test, and the accordion tests queue more. Between synchronous tests
  // the runner awaits only MICROtasks, so the loop never reaches its timer
  // phase: every task stays pending and its bound element pins the whole panel
  // tree it sits in (docs/test-suite-memory.md: 4 GB, then an abort).
  afterEach(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

/** Paint the panel as the app does after every edit: the real order of the real
 * parts (`panel-refresh.ts`, `renderer-eligibility.ts`), on a machine with
 * WebGPU, with nothing behind them that draws. */
export function panelPainter(ui: Ui): (state: AppState) => void {
  let state = initialState(true);
  const quiet = (): void => {};
  const eligibility = createRendererEligibility({
    state: () => state,
    computeAvailable: () => true,
    ui,
    switchRenderMode: quiet,
    refreshGlass: quiet,
    refreshFinalSwirlRadius: quiet,
    followLegEngine: quiet,
    syncBackdrop: quiet,
    surfaceActive: () => false,
    surfaceDrawsBlocks: () => true,
    restartSurface: quiet,
    roundedGlassActive: () => false,
  });
  const { refreshUi } = createPanelRefresh({
    state: () => state,
    ui,
    scene: {
      setPointsAxisProjection: quiet,
      solidBalloonAvailable: () => true,
      surface: {},
    },
    layout: { points: "single", show: quiet },
    surfaceSession: () => ({
      pendingMode: null,
      facts: { realLightFailed: false } as never,
    }),
    surfaceActive: () => false,
    webgpuAvailable: () => true,
    document: () => toSnapshot(state),
    followRenderer: quiet,
    refreshClipNotes: quiet,
    refreshLightGuides: quiet,
    syncContinuousZoomUi: quiet,
    refreshEligibility: () => {
      eligibility.refreshSurface();
      eligibility.refreshSubjects();
    },
    refreshGuides: quiet,
    reconcileEvolution: quiet,
  });
  return (next) => {
    state = next;
    refreshUi();
  };
}

export function noopHandlers(): UiHandlers {
  return {
    onAdd: vi.fn(),
    onAddEmitter: vi.fn(),
    onRemove: vi.fn(),
    onUndo: vi.fn(),
    onDescribeOpen: vi.fn(),
    onDescribeReroll: vi.fn(),
    onDescribeCopy: vi.fn(),
    onDescribeLinkChange: vi.fn(),
    onRedo: vi.fn(),
    onPreset: vi.fn(),
    onScheduleSource: vi.fn(),
    onScheduleSnapshot: vi.fn(),
    onScheduleDepth: vi.fn(),
    onDepthLift: vi.fn(),
    onXaosAddBlock: vi.fn(),
    onXaosCell: vi.fn(),
    onXaosLeak: vi.fn(),
    onSurprise: vi.fn(),
    onOpenMutations: vi.fn(),
    onMutationPick: vi.fn(),
    onMutateAgain: vi.fn(),
    onEvolutionBack: vi.fn(),
    onEvolutionForward: vi.fn(),
    onEvolutionBranch: vi.fn(),
    onEvolutionPrune: vi.fn(),
    onEvolutionReset: vi.fn(),
    onEvolutionSave: vi.fn(),
    onEvolutionComparePin: vi.fn(),
    onEvolutionCompareCollectionPin: vi.fn(),
    onEvolutionCompareShow: vi.fn(),
    onEvolutionCompareClear: vi.fn(),
    onEvolutionCompareExit: vi.fn(),
    onEvolutionCompareAnimate: vi.fn(),
    onEvolutionBreed: vi.fn(),
    onEvolutionSweepToggle: vi.fn(),
    onEvolutionSweepParameter: vi.fn(),
    onEvolutionSweepStep: vi.fn(),
    onEvolutionSweepPick: vi.fn(),
    onEvolutionClose: vi.fn(),
    onEvolutionLock: vi.fn(),
    onEvolutionSurfaceConstraint: vi.fn(),
    onEvolutionMorphConstraint: vi.fn(),
    onDriftToggle: vi.fn(),
    onScalarControl: vi.fn(),
    onRegenerate: vi.fn(),
    onSavePng: vi.fn(),
    onRecordVideoToggle: vi.fn(),
    onRecordMotionToggle: vi.fn(),
    onMotionClipDurationInput: vi.fn(),
    onMotionClipFpsInput: vi.fn(),
    onTimelineExportFpsInput: vi.fn(),
    onSaveSceneFile: vi.fn(),
    onSaveFlameFile: vi.fn(),
    onSaveToCollection: vi.fn(),
    onOpenGallery: vi.fn(),
    onDriftCollection: vi.fn(),
    onLoadFromCollection: vi.fn(),
    onDeleteFromCollection: vi.fn(),
    onTimelineAddKeyframe: vi.fn(),
    onTimelinePlayToggle: vi.fn(),
    onTimelineExport: vi.fn(),
    onExportCancel: vi.fn(),
    onClipExportStop: vi.fn(),
    onExportDeliverEarly: vi.fn(),
    onExportTimeline: vi.fn(),
    onTimelineLoadStep: vi.fn(),
    onTimelineReplaceStep: vi.fn(),
    onTimelineRemoveStep: vi.fn(),
    onTimelineMoveStep: vi.fn(),
    onTimelineStepTiming: vi.fn(),
    onTimelineStepMotion: vi.fn(),
    onCopyLink: vi.fn(),
    onExportCollection: vi.fn(),
    onImportFile: vi.fn(),
    onSelect: vi.fn(),
    onTransformGeometry: vi.fn(),
    onTransformEmitter: vi.fn(),
    onTransformEmitterShape: vi.fn(),
    onShapeTrapShape: vi.fn(),
    onToggleFinalTransform: vi.fn(),
    onFinalTransformGeometry: vi.fn(),
    onFinalSwirlRadius: vi.fn(),
    onTransformCommit: vi.fn(),
    onProbeVariationSurface: vi.fn(() => null),
    onTogglePanel: vi.fn(),
    onClosePanel: vi.fn(),
    onRenderMode: vi.fn(),
    onPointsViewLayout: vi.fn(),
    onPointsAxisProjection: vi.fn(),
    onAutoMotionToggle: vi.fn(),
    onContinuousZoomToggle: vi.fn(),
    onContinuousZoomReset: vi.fn(),
    onAutoOrbitSpeedInput: vi.fn(),
    onSurfacePreviewToggle: vi.fn(),
    onLightMarkersToggle: vi.fn(),
    onLinkRendererToggle: vi.fn(),
    onSurfaceSkipPreview: vi.fn(),
    onFourDSliceToggle: vi.fn(),
    onFourDSliceInput: vi.fn(),
    onFourDSliceCommit: vi.fn(),
    onFourDSliceThicknessInput: vi.fn(),
    onFourDSliceRelColorToggle: vi.fn(),
    onFourDTumbleSpeedInput: vi.fn(),
    onWatchBuild: vi.fn(),
    onBalloonInflate: vi.fn(),
    onCustomPalette: vi.fn(),
    onBalloonCustomPalette: vi.fn(),
    onPositionAxisColors: vi.fn(),
    onBackgroundCustom: vi.fn(),
    onFogTint: vi.fn(),
    onBalloonTint: vi.fn(),
  };
}

/** noopHandlers plus a live scalar pipeline: onScalarControl threads each
 * table-driven edit through applyScalarControl into a local AppState, so
 * tests assert on the state outcome (the behavior), not on which callback
 * carried which value. */
export function scalarHandlers(initial: AppState = initialState(true)): {
  handlers: UiHandlers;
  current: () => AppState;
} {
  let state = initial;
  const handlers: UiHandlers = {
    ...noopHandlers(),
    onScalarControl: (
      spec: ScalarControlSpec,
      raw: string | boolean | number,
      _phase,
      source,
    ) => {
      state = applyScalarControl(state, spec, raw, source);
    },
  };
  return { handlers, current: () => state };
}

export function exactInput(rangeId: string): HTMLInputElement {
  const input = document.getElementById(`${rangeId}Number`);
  if (!(input instanceof HTMLInputElement)) {
    throw new Error(`No exact numeric companion for #${rangeId}`);
  }
  return input;
}

/** Grab one editor slider by its aria-label, e.g. "Rotation Y" — stable across
 * group reordering, unlike a positional index. */
export function editorSlider(label: string): HTMLInputElement {
  const slider = document.querySelector<HTMLInputElement>(
    `#transformEditor input[aria-label="${label}"]`,
  );
  if (!slider) throw new Error(`No editor slider labelled "${label}"`);
  return slider;
}

/** Grab the retained formatted/unit readout in the slider's editor row. */
export function editorReadout(label: string): HTMLElement {
  const readout = editorSlider(label)
    .closest(".editor-row")
    ?.querySelector(".value");
  if (!(readout instanceof HTMLElement)) {
    throw new Error(`No readout in the row labelled "${label}"`);
  }
  return readout;
}

/** Grab the semantic exact-number companion for a dynamic editor slider. */
export function editorNumber(label: string): HTMLInputElement {
  const input = editorSlider(label)
    .closest(".range-number-pair")
    ?.querySelector(".range-number-input");
  if (!(input instanceof HTMLInputElement)) {
    throw new Error(`No exact number input for the slider labelled "${label}"`);
  }
  return input;
}

/** Grab one Scale mirror toggle by its aria-label, e.g. "Mirror Scale Y". */
export function mirrorButton(label: string): HTMLButtonElement {
  const button = document.querySelector<HTMLButtonElement>(
    `#transformEditor button[aria-label="${label}"]`,
  );
  if (!button) throw new Error(`No mirror toggle labelled "${label}"`);
  return button;
}

export function editorGroupTitles(): string[] {
  return Array.from(
    document.querySelectorAll("#transformEditor .editor-group-title"),
  ).map((el) => el.textContent ?? "");
}

export function editorGroup(title: string): HTMLDetailsElement {
  const group = Array.from(
    document.querySelectorAll<HTMLDetailsElement>(
      "#transformEditor details.editor-group",
    ),
  ).find(
    (candidate) => candidate.querySelector("summary")?.textContent === title,
  );
  if (!group) throw new Error(`No editor group titled "${title}"`);
  return group;
}

// "4D" is a DERIVED property of the system: there is no fourDActive flag
// to flip in AppState anymore, so these tests build a state whose
// transform list actually carries a non-trivial `w` block — exactly what
// systemIsNonFlat (and so the panel gating) reads.
export function nonFlatTransforms(): Transform[] {
  return [{ ...defaultTransforms()[0], w: { position: 0.5 } }];
}

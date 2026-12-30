/**
 * Everything the control panel asks of the application.
 */
import type { SceneFileActionsHandlers } from "./scene-file-actions";
import type { PresetMenuHandlers } from "./preset-menu";
import type { ModeSwitchHandlers } from "./mode-switch";
import type { PanelDialogsHandlers } from "./panel-dialogs";
import type { ViewRowsHandlers } from "./view-rows";
import type { SceneRowsHandlers } from "./scene-rows";
import type { OutputHandlers } from "./output-panel";
import type { TimelineHandlers } from "./timeline-view";
import type { EditTarget } from "./transform-list";
import type { SubjectHandlers } from "./subject-sections";
import type { ProgressHandlers } from "./progress-view";
import type { GalleryHandlers } from "./gallery-panel";
import type { EvolutionHandlers } from "./evolution-panel";
import type { TransformHandlers } from "./transform-editor";
import type { ColorHandlers } from "./color-editor";
import type { ScheduleHandlers } from "./schedule-editor";
import type { ShapeSpec } from "../fractal/types";
import type { SurfaceRealLight } from "../fractal/real-light";
import type { SurfaceLighting } from "../fractal/surface-lighting";
import type { XaosHandlers } from "./xaos-editor";
import type { ScalarControlSpec } from "./control-spec-core";
import type { BundledEmitterKind } from "./bundled-shapes";

export interface UiHandlers
  extends
    SceneFileActionsHandlers,
    PresetMenuHandlers,
    ModeSwitchHandlers,
    PanelDialogsHandlers,
    ViewRowsHandlers,
    SceneRowsHandlers,
    SubjectHandlers,
    OutputHandlers,
    TimelineHandlers,
    ProgressHandlers,
    GalleryHandlers,
    EvolutionHandlers,
    XaosHandlers,
    ScheduleHandlers,
    ColorHandlers,
    TransformHandlers {
  onAdd: () => void;
  /** Add and select a new transform carrying the chosen built-in shape. */
  onAddEmitter: (kind: BundledEmitterKind | "custom") => void;
  onRemove: () => void;
  /** Step the scene document back one edit burst. */
  onUndo: () => void;
  /** Step the scene document forward one edit burst. */
  onRedo: () => void;
  /** Complete authored rig edit; absence restores the legacy light path.
   * Input is live; commit closes the undo burst and restarts convergence. */
  onSurfaceLighting?: (
    lighting: SurfaceLighting | undefined,
    phase: "input" | "commit",
  ) => void;
  /** Real light switched on or off, or one of its sliders moved; absence is
   * the ordinary light. Phases as {@link onSurfaceLighting}'s. */
  onSurfaceRealLight?: (
    realLight: SurfaceRealLight | undefined,
    phase: "input" | "commit",
  ) => void;
  /** The place that Surface's Depth of Field is sharp at moves to a distance
   * along the view, which settles once the slider is let go, */
  onSurfaceFocusDistance?: (distance: number) => void;
  onSurfaceFocusSettled?: () => void;
  /** goes back to the centre of the shape, */
  onSurfaceFocusCentre?: () => void;
  /** or is picked by the next click on the picture, which this waits for or
   * gives up. */
  onSurfaceFocusPick?: (on: boolean) => void;
  /** Opening/closing the authored editor changes Points placement aids only. */
  onSurfaceLightingGuides?: () => void;
  /** "Surprise Me" was clicked: roll a fresh random IFS and load it like a preset. */
  onSurprise: () => void;

  /** "▶ Drift" was clicked: toggle the ambient drift show — session-only, like
   * the auto-orbit/tumble motion; main.ts owns the policy. */
  onDriftToggle: () => void;
  /**
   * A table-driven scalar control changed (see control-spec.ts's
   * SCALAR_CONTROLS): `raw` is the element's `value` string (range/select)
   * or `checked` flag (checkbox), applied via `applyScalarControl`. Exact
   * companions submit a semantic number with `source: "number"`; retained
   * sliders keep submitting their presentation-domain string.
   * Per-control semantics — which edits restart accumulation, which are
   * live-reactive, which forward to a render worker — are documented on the
   * spec entries themselves.
   *
   * `phase` distinguishes the live "input" stream (fired on every
   * tick while a range drags, or once for a select/checkbox's own change)
   * from a range spec's trailing "commit" — fired once on release for specs
   * that declare `ValueControlSpec.commit`, alongside (not instead of) the
   * ordinary input events the drag already sent. Defaults to "input" so
   * every other call site is unaffected. `source` defaults to the retained
   * range/select path for the same compatibility reason.
   */
  onScalarControl: (
    spec: ScalarControlSpec,
    raw: string | boolean | number,
    phase?: "input" | "commit",
    source?: "range" | "number",
  ) => void;
  onRegenerate: () => void;

  onSelect: (index: EditTarget) => void;

  /** Commit a valid parameter/part-pose edit to the scene's shape trap. */
  onShapeTrapShape: (shape: ShapeSpec) => void;
  /** The lens toggle was flipped: enable a default final transform, or clear it. */
  onToggleFinalTransform: (checked: boolean) => void;

  onTogglePanel: () => void;
  onClosePanel: () => void;
  /** The surface mode's "Quick previews" checkbox was flipped: `false` =
   * invalidations never trace the preview tier — the pane holds its last
   * frame while the view moves and the full render starts on park. A
   * per-browser viewer pref (like the motion toggles' autoMotion), and
   * flipping it off mid-grind takes effect immediately. */
  onSurfacePreviewToggle: (checked: boolean) => void;
  /** The "Show light markers" checkbox moved: a per-browser viewer pref for
   * the light guides over Surface and Solid renders. */
  onLightMarkersToggle: (checked: boolean) => void;
  /** "▶ Watch it build" was clicked (in the About dialog or the panel):
   * replay how the chaos game accretes the current cloud, point by point. */
  onWatchBuild: () => void;
}

/**
 * Everything the control panel asks of the application.
 */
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
import type { ShapeSpec } from "../fractal/shapes";
import type { Preset } from "../fractal/presets";
import type { RenderMode } from "./state";
import type { SurfaceRealLight } from "../fractal/real-light";
import type { SurfaceLighting } from "../fractal/surface-lighting";
import type { SurfaceLightingStarterId } from "./surface-lighting-starters";
import type {
  PointsAxisProjection,
  PointsViewLayout,
} from "./points-view-layout";
import type { XaosHandlers } from "./xaos-editor";
import type { ScalarControlSpec } from "./control-spec";
import type { BundledEmitterKind } from "./bundled-shapes";

export interface UiHandlers
  extends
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
  onPreset: (preset: Preset) => void;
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
  /** The Systems section opened or closed: its preset morph marks are
   * judged only while it is open (`setPresetMorphMarks`). */
  onPresetSectionToggle?: () => void;
  /** Replace with a complete saved camera/look composition and enter Surface. */
  onSurfaceLightingStarter?: (id: SurfaceLightingStarterId) => void;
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
  /** "⤓ Save scene file" was clicked: download the current scene document as
   * a JSON file — the file counterpart of "🔗 Copy link". */
  onSaveSceneFile: () => void;
  /** "⤓ Export .flame" was clicked: download the system's XY shadow as a
   * flam3/Apophysis .flame file (`flame-file.ts`). */
  onSaveFlameFile: () => void;
  /** "★ Save to collection" was clicked: snapshot the current scene into the
   * saved-scene collection. */
  onSaveToCollection: () => void;

  /** "🔗 Copy link" was clicked: copy a shareable URL of the current scene. */
  onCopyLink: () => void;
  /** "✍️ Describe" was clicked: open the scene-description dialog with a
   * freshly composed description (main.ts owns the composing). */
  onDescribeOpen: () => void;
  /** "🎲 Reroll" was clicked: re-word the description over the same facts. */
  onDescribeReroll: () => void;
  /** "⧉ Copy" was clicked: copy the dialog's current text, edits included. */
  onDescribeCopy: () => void;
  /** The "Include scene link" checkbox changed — the text recomposes with
   * or without the link appended. */
  onDescribeLinkChange: (includeLink: boolean) => void;
  /** "⬇ Back up collection" was clicked: download the whole saved-scene
   * collection as a JSON backup file. */
  onExportCollection: () => void;
  /** An import file arrived — picked through "⬆ Import file"'s hidden
   * input, or dropped anywhere on the page (main.ts owns the drop
   * listeners): a scene file to load, a collection backup to merge, or a
   * timeline backup to restore. Reading and validating the untrusted bytes
   * is the app's job (`scene-file.ts`'s `decodeImportFile`), not this
   * layer's. */
  onImportFile: (file: File) => void;
  onSelect: (index: EditTarget) => void;

  /** Commit a valid parameter/part-pose edit to the scene's shape trap. */
  onShapeTrapShape: (shape: ShapeSpec) => void;
  /** The lens toggle was flipped: enable a default final transform, or clear it. */
  onToggleFinalTransform: (checked: boolean) => void;

  onTogglePanel: () => void;
  onClosePanel: () => void;
  /**
   * A render-mode segment was clicked: switch which renderer displays the
   * attractor — `"points"` returns to the live explorer, `"flame"` freezes
   * the camera and starts a flame render, `"solid"` starts accumulating the
   * density volume (camera stays live). Fires for the already-active segment
   * too; the app treats that as a no-op.
   */
  onRenderMode: (mode: RenderMode) => void;
  /** Switch the live Points editing workspace without changing document,
   * selection, generated points, or the authored Current camera. */
  onPointsViewLayout: (layout: PointsViewLayout) => void;
  /** Switch only the fixed X/Y/Z Points panes between perspective and
   * parallel projection; Current remains the authored perspective view. */
  onPointsAxisProjection: (projection: PointsAxisProjection) => void;
  /** The one browser-owned automatic-view-motion choice was changed. In a
   * flat view it drives the camera turntable; in a non-flat view it drives
   * the 4D rotor tumble. */
  onAutoMotionToggle: (checked: boolean) => void;
  /** Continuous zoom is Saved-view camera framing. Surface resolves new
   * analytic detail; sampled renderers retain the stable lens navigation. */
  onContinuousZoomToggle: (checked: boolean) => void;
  /** Restore the ordinary lens and auto-fit the active attractor. */
  onContinuousZoomReset: () => void;
  /** The surface mode's "Quick previews" checkbox was flipped: `false` =
   * invalidations never trace the preview tier — the pane holds its last
   * frame while the view moves and the full render starts on park. A
   * per-browser viewer pref (like the motion toggles' autoMotion), and
   * flipping it off mid-grind takes effect immediately. */
  onSurfacePreviewToggle: (checked: boolean) => void;
  /** The "Show light markers" checkbox moved: a per-browser viewer pref for
   * the light guides over Surface and Solid renders. */
  onLightMarkersToggle: (checked: boolean) => void;
  /** The "Link opens in …" checkbox under Copy link moved: a per-browser
   * viewer pref, and the renderer it names is the one on screen. */
  onLinkRendererToggle: (checked: boolean) => void;
  /** The 3D orbit-speed slider moved: `value` is the rate multiplier (×). */
  onAutoOrbitSpeedInput: (value: number) => void;
  /** The 4D soft w-slice was toggled on or off. */
  onFourDSliceToggle: (checked: boolean) => void;
  /** The 4D slice-position slider moved: `value` is the slice center in
   * signed normalized rotated-w units, [-1, 1]. */
  onFourDSliceInput: (value: number) => void;
  /** The slice-position gesture settled. */
  onFourDSliceCommit: () => void;
  /** The 4D slice-thickness slider moved: `value` is the slab's
   * HALF-thickness in the same normalized rotated-w units as
   * {@link onFourDSliceInput}'s center, [0, 0.5]. Surface-only — the row
   * is shown exactly in a live 4D surface session (see
   * `syncViewRows`), whose tracer renders everything within
   * that much of the slice plane instead of the plane alone. */
  onFourDSliceThicknessInput: (value: number) => void;
  /** The slice-relative color option was toggled — recenter the w-ramp
   * color modes' diverging palette on the slice window. Live FourDView state,
   * exactly like the slice toggle/position above; a FourDPose snapshot carries
   * all three as Saved view framing. */
  onFourDSliceRelColorToggle: (checked: boolean) => void;
  /** The 4D tumble-speed slider moved: `value` is the rate multiplier (×). */
  onFourDTumbleSpeedInput: (value: number) => void;
  /** "▶ Watch it build" was clicked (in the About dialog or the panel):
   * replay how the chaos game accretes the current cloud, point by point. */
  onWatchBuild: () => void;
  /** "Inflate" was clicked: sweep the balloon echo's radius from a
   * crumpled ball out to its rest size, turning the echo on first if it
   * wasn't already. */
  onBalloonInflate: () => void;
}

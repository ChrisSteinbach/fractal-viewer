import { glassUsesExactSpheres } from "./surface-optics-backend";
import {
  composeAffine,
  decomposeAffine,
  isIdentityAffine,
} from "../fractal/affine";
import type { AffineParts } from "../fractal/affine";
import { meanContraction } from "../fractal/affine4";
import { NO_DEPTH_LIFT, resolveDepthLift } from "../fractal/depth-lift";
import type { ResolvedDepthLift } from "../fractal/depth-lift";
import { twistWIsNonTrivial } from "../fractal/twist";
import { SWIRL_LENS_MAX_RADIUS } from "../fractal/swirl-lens";
import type { FinalSwirlRadiusControlAnalysis } from "./swirl-radius-control";
import {
  DEFAULT_COLOR_SPEED,
  derivedColorIndex,
  MAX_TRANSFORMS,
  prepareChaosGame,
  resolveChaosEntry,
  resolveFinalColor,
} from "../fractal/chaos-game";
import {
  colorModeUsesGamma,
  colorModeUsesRampPalette,
  fourDColorModeUsesGamma,
  fourDColorModeUsesRampPalette,
  fourDColorNeedsAttribute,
  LEGACY_POSITION_AXIS_COLORS,
  transformColors,
} from "../fractal/color";
import type { PositionAxisColors } from "../fractal/color";
import {
  CUSTOM_PALETTE_ID,
  hexToRgb,
  resolvePalette,
  rgbToHex,
} from "../fractal/palette";
import type {
  CustomPalette,
  PaletteSelection,
  RampPalette,
} from "../fractal/palette";
import { VARIATION_TYPES } from "../fractal/types";
import {
  buildVariationPicker,
  paintVariationThumbnail,
} from "./variation-picker";
import type { VariationPicker } from "./variation-picker";
import type { VariationSurfaceOutlook } from "./variation-surface-probe";
import {
  MAX_SHAPE_PARTS,
  shapeMeshIds,
  type ShapeSpec,
} from "../fractal/shapes";
import {
  CLASSIC_BIPOLAR_SHIFT,
  CLASSIC_CURL_PARAMS,
  CLASSIC_FOLD_RADII,
  CLASSIC_JULIA_PARAMS,
  CLASSIC_PDJ_PARAMS,
  CLASSIC_PERSPECTIVE_ANGLE,
  CLASSIC_PERSPECTIVE_DIST,
  CLASSIC_RADIAL_BLUR_ANGLE,
  CLASSIC_RECTANGLES_PARAMS,
  CLASSIC_RINGS2_VAL,
  CLASSIC_SUPER_SHAPE_PARAMS,
  CLASSIC_DISC2_ROT,
  CLASSIC_DISC2_TWIST,
  CLASSIC_PARABOLA_PARAMS,
  CLASSIC_WAVES2_PARAMS,
  CLASSIC_FLOWER_PARAMS,
  CLASSIC_BLOB_PARAMS,
  CLASSIC_NGON_PARAMS,
  CLASSIC_FAN2_PARAMS,
  CLASSIC_PIE_PARAMS,
  CLASSIC_BENT2_PARAMS,
  CLASSIC_CONIC_PARAMS,
  CLASSIC_SPLIT_PARAMS,
  CLASSIC_WEDGE_SPH_PARAMS,
  CLASSIC_CELL_PARAMS,
  CLASSIC_ESCHER_PARAMS,
  CLASSIC_MODULUS_PARAMS,
  CLASSIC_SPLITS_PARAMS,
  CLASSIC_STRIPES_PARAMS,
  CLASSIC_WHORL_PARAMS,
  CLASSIC_FLUX_PARAMS,
  CLASSIC_CPOW_PARAMS,
  CLASSIC_CURVE_PARAMS,
  CLASSIC_LAZYSUSAN_PARAMS,
  CLASSIC_OSCILLOSCOPE_PARAMS,
  CLASSIC_POPCORN2_PARAMS,
  CLASSIC_SEPARATION_PARAMS,
  CLASSIC_WEDGE_PARAMS,
  CLASSIC_WEDGE_JULIA_PARAMS,
  CLASSIC_AUGER_PARAMS,
  CLASSIC_MOBIUS_PARAMS,
  isFoldVariationType,
} from "../fractal/variations";
import {
  CLASSIC_SURFACE_FINISH,
  isClassicSurfaceFinish,
  resolveSurfaceFinish,
} from "../fractal/surface-finish";
import type { ResolvedSurfaceFinish } from "../fractal/surface-finish";
import {
  resolveSurfaceOptics,
  SURFACE_OPTICS_DISTORTION_CEILING,
  SURFACE_OPTICS_IOR_CEILING,
  SURFACE_OPTICS_IOR_FLOOR,
  SURFACE_OPTICS_SCALE_CEILING,
  SURFACE_OPTICS_SCALE_FLOOR,
} from "../fractal/surface-optics";
import { DIELECTRIC_IOR } from "../fractal/surface-dielectric";
import {
  PATTERN_DEFAULT_SCALE,
  resolveSurfacePattern,
  SURFACE_PATTERN_AXES,
  SURFACE_PATTERN_DEFAULT_AXIS,
  SURFACE_PATTERN_DEFAULT_STRENGTH,
  SURFACE_PATTERN_KINDS,
  SURFACE_PATTERN_SCALE_MAX,
  SURFACE_PATTERN_SCALE_MIN,
} from "../fractal/surface-pattern";
import type {
  ResolvedSurfacePattern,
  SurfacePattern,
  SurfacePatternAxis,
  SurfacePatternKind,
} from "../fractal/surface-pattern";
import type {
  SurfaceFinish,
  SurfaceOptics,
  Transform,
  Variation,
  VariationType,
  Vec3,
  WExtension,
  WPostExtension,
  Affine,
} from "../fractal/types";
import { clone3, to255 } from "../fractal/vec";
import { FINITE_SOLID_GENERAL_MAX_ENUM_LEAVES } from "../fractal/surface-finite-solid-gpu";
import { SURFACE_GPU_UNIFORM_MAP_SLOTS } from "../fractal/surface-de-gpu";
import type { Preset } from "../fractal/presets";
import {
  isLatticeTilingSpec,
  isResolvedLatticeTiling,
} from "../fractal/tiling";
import type { MutationDomain } from "../fractal/mutate-system";
import type { EvolutionComparisonSlot } from "./evolution-comparison";
import type { SavedScene } from "./collection";
import {
  isMotionBlockMode,
  MOTION_SPEED_MAX,
  MOTION_SPEED_MIN,
} from "./timeline";
import type { TimelineStep } from "./timeline";
import {
  beginSampledSolidStatus,
  progressSampledSolidStatus,
  resolveSampledSolidResolution,
  sampledSolidConvergencePercent,
  sampledSolidIsReduced,
  sampledSolidSnapshotText,
  sampledSolidStatusText,
  type SampledSolidStatus,
} from "./solid-render-status";
import type { AppState, RenderMode } from "./state";
import type { SurfaceLighting } from "../fractal/surface-lighting";
import { SurfaceLightingControls } from "./surface-lighting-controls";
import {
  SURFACE_LIGHTING_STARTER_PREFIX,
  SURFACE_LIGHTING_STARTERS,
  surfaceLightingStarterFromValue,
  surfaceLightingStarterValue,
  type SurfaceLightingStarterId,
} from "./surface-lighting-starters";
import {
  SURFACE_TRANSMISSION_STARTER_PREFIX,
  SURFACE_TRANSMISSION_STARTERS,
  surfaceTransmissionStarterFromValue,
  surfaceTransmissionStarterValue,
  type SurfaceTransmissionStarterId,
} from "./surface-transmission-starters";
import { presetMorphMarkLabel } from "./preset-morph-marks";
import type {
  PointsAxisProjection,
  PointsViewLayout,
} from "./points-view-layout";
import { resolveBackground } from "./background";
import { backgroundStopLabels } from "../fractal/background-shape";
import type { BackgroundGradient } from "./background";
import {
  DEFAULT_FLAME_PALETTE,
  RENDER_MODES,
  MAX_W_ANGLE,
  MAX_W_POSITION,
  MAX_W_SCALE,
  MAX_W_SHEAR,
  MIN_W_ANGLE,
  MIN_W_POSITION,
  MIN_W_SCALE,
  MIN_W_SHEAR,
  detectXaosBlocks,
  detectXaosLeaks,
  resolveBalloonPalette,
  displayedIsNonFlat,
} from "./state";
import type { XaosLeak } from "./state";
import { MAX_VARIATION_WEIGHT } from "./persist";
import {
  formatIterationCount,
  SCALAR_CONTROLS,
  shapeTrapGeometryBandMode,
  shapeTrapSelectValue,
  tilingClipSelectValue,
} from "./control-spec";
import type { ScalarControlSpec } from "./control-spec";
import { isGlassSolidDepth } from "./control-spec";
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
  MENGER_SLAB_REFUSAL,
  SPHERE_INVERSION_SLAB_REFUSAL,
  SPHAIRAHEDRON_SLAB_REFUSAL,
  surfaceTrapGeometryRestriction,
  type SurfaceEligibilityRecovery,
  type SurfaceEligibilityResult,
  type SurfaceRouteKind,
} from "./surface-eligibility";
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
import type { SurfaceOpticsOutlook } from "./surface-optics-backend";
import {
  BALLOON_CENTRE_REFUSAL_REASON,
  resolvePanelApplicability,
  type PanelContext,
  type SurfaceSessionKind,
} from "./panel-applicability";
import { deriveLegend } from "./legend-spec";
import { RampEditor } from "./ramp-editor";
import type { LegendPaletteControl, LegendSpec } from "./legend-spec";
import {
  MOBILE_BREAKPOINT,
  MIN_GUIDE_SCALE,
  MAX_GUIDE_SCALE,
} from "./constants";
import type { ExportProgressInit } from "./export-progress";
import {
  pointCountLabel,
  type FlameTilingOutcome,
  type PointTilingOutcome,
} from "./point-tiling-outcome";
import type { SolidTilingSessionResolution } from "../fractal/solid-tiling-session";
import { videoCaptureSupported } from "./recorder";
import { offlineExportSupported } from "./video-encode";
import { MOTION_CLIP_MAX_FPS, MOTION_CLIP_MIN_FPS } from "./motion-export";
import { installSliderScrollGuard } from "./slider-scroll-guard";
import {
  enhanceRangeWithNumber,
  normalizeRangeWrappingLabel,
  type RangeNumberAdapter,
  type RangeNumberControl,
} from "./range-number-control";
import {
  BUNDLED_EMITTER_SHAPES,
  BUNDLED_TILING_CLIP_SHAPES,
  BUNDLED_TRAP_SHAPES,
  bundledEmitterForShape,
  bundledShapeEntry,
  bundledShapeOptionLabel,
  type BundledEmitterKind,
  type BundledShapeDefinition,
} from "./bundled-shapes";
import {
  AUTHORED_SHAPE_KINDS,
  addAuthoredShapePart,
  analyzeAuthoredShapeCapabilities,
  authoredShapeComposerDraft,
  authoredShapeComposerFromDraft,
  authoredShapeComposerStatus,
  authoredShapeComposerValidation,
  authoredShapeDraft,
  authoredShapeFromDraft,
  authoredShapeValidation,
  defaultAuthoredShape,
  removeAuthoredShapePart,
  reorderAuthoredShapePart,
  type AuthoredShapeComposerDraft,
  type AuthoredShapeDraft,
  type AuthoredShapeKind,
  type ShapeComposerRole,
} from "./authored-shape";

export type { Preset };
export type { SurfaceSessionKind } from "./panel-applicability";

/** The geometry (and weight/variations) a transform editor edits. `w` is the
 * optional 4D extension (see `types.ts`'s `WExtension`) — included here so
 * the single editor can be the one UI that creates/edits it, but see
 * {@link Ui.emitGeometry} for why it's only ever present on the emitted
 * object when the working copy actually has one. */
type Geometry = Pick<
  Transform,
  | "position"
  | "rotation"
  | "scale"
  | "weight"
  | "shear"
  | "variations"
  | "w"
  | "colorIndex"
  | "colorSpeed"
  | "opacity"
  | "finish"
  | "surfacePattern"
  | "optics"
  | "post"
>;

/** The final transform's geometry — the same, minus the fields that only mean
 * something for a map the chaos game PICKS: the selection weight. A lens
 * applied to every plotted point has none — nor a surface finish: the
 * tracers shade a hit by the SLOT that produced it, and a lens is not a slot
 * (it is applied over every slot's output), so nothing would ever read one
 * authored there. The color pair DOES belong here: it recolors the plotted
 * point (flam3's `<finalxform>` `color`/`color_speed`, `chaos-game.ts`'s
 * `resolveFinalColor`), sparse — present only once authored. */
type FinalGeometry = Omit<
  Geometry,
  "weight" | "finish" | "surfacePattern" | "optics"
>;

/** The current edit target: a transform index, the final transform, or none. */
type EditTarget = number | "final" | null;

/** What the clip-export status card shows ({@link Ui.setClipExportStatus}). */
/** One leg verdict line in the Timeline section: what a continuous-motion
 * Surface leg does when it plays, in `surface-leg-verdict.ts`'s words.
 * `warn` when the leg leaves Surface. */
export interface TimelineLegVerdict {
  tone: "ok" | "warn";
  text: string;
}

export type ClipExportStatus =
  | { phase: "running"; done: number; total: number; detail?: string }
  | { phase: "saved"; partial: boolean; frames: number; fileName: string }
  | { phase: "failed"; message: string };

export interface UiHandlers {
  onAdd: () => void;
  /** Add and select a new transform carrying the chosen built-in shape. */
  onAddEmitter: (kind: BundledEmitterKind | "custom") => void;
  onRemove: () => void;
  /** Step the scene document back one edit burst. */
  onUndo: () => void;
  /** Step the scene document forward one edit burst. */
  onRedo: () => void;
  onPreset: (preset: Preset) => void;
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
  /** Complete authored rig edit; absence restores the legacy light path.
   * Input is live; commit closes the undo burst and restarts convergence. */
  onSurfaceLighting?: (
    lighting: SurfaceLighting | undefined,
    phase: "input" | "commit",
  ) => void;
  /** Opening/closing the authored editor changes Points placement aids only. */
  onSurfaceLightingGuides?: () => void;
  /** The Systems section opened or closed: its preset morph marks are
   * judged only while it is open ({@link Ui.setPresetMorphMarks}). */
  onPresetSectionToggle?: () => void;
  /** Replace with a complete saved camera/look composition and enter Surface. */
  onSurfaceLightingStarter?: (id: SurfaceLightingStarterId) => void;
  /** Replace with a complete transmission composition and enter Surface. */
  onSurfaceTransmissionStarter?: (id: SurfaceTransmissionStarterId) => void;
  /**
   * The Hybrid schedule section's System B picker changed: `source` is
   * `""` (None — remove the block), `"preset:<key>"` (a preset menu entry)
   * or `"saved:<id>"` (a saved-scene collection entry). main.ts resolves
   * the source's transforms and installs their stripped affine part via
   * `state.ts`'s `setSchedule` — an ordinary undoable document edit.
   */
  onScheduleSource: (source: string) => void;
  /** The Hybrid schedule's "Use current system as B" button was clicked:
   * snapshot the live transform list (stripped to its affine part) as B. */
  onScheduleSnapshot: () => void;
  /** The Hybrid schedule's depth slider moved: an integer 0..5, where 0
   * removes the block (the classic-removal rule). Input authors live state;
   * commit settles the active renderer exactly once. */
  onScheduleDepth: (depth: number, phase: "input" | "commit") => void;
  /** The Depth lift section's amounts moved (`depth-lift.ts`): both 0
   * removes the block. Input authors live state; commit settles the active
   * renderer exactly once — onScheduleDepth's contract. */
  onDepthLift: (amounts: ResolvedDepthLift, phase: "input" | "commit") => void;
  /**
   * The Xaos section's "+ Add as block" button was clicked: `source` is
   * `"__duplicate"` (clone the current system), `"preset:<key>"`, or
   * `"saved:<id>"` — the Hybrid schedule picker's own vocabulary, read off
   * the same select. `balanceWeights` is the checkbox's checked state. The
   * app resolves the source, measures both systems' extent, and appends
   * the block-structured result through `state.ts`'s `appendXaosBlock` —
   * refusing (a toast, nothing appended) past the transform cap.
   */
  onXaosAddBlock: (source: string, balanceWeights: boolean) => void;
  /** A Xaos matrix cell committed a new chi value — `fromIndex`/`toIndex`
   * are transform indices (row = FROM map, column = TO map, matching
   * `chaos-game.ts`'s `Transform.chaos` convention), `value` the raw typed
   * number (already validated finite and non-negative; a bad edit never
   * reaches here — the cell restores its previous display instead). */
  onXaosCell: (fromIndex: number, toIndex: number, value: number) => void;
  /** The Xaos leak dial for one block pair moved — `blockA`/`blockB` are
   * the transform indices `detectXaosLeaks` grouped, `leak` the dial's
   * value. `phase` mirrors {@link onScalarControl}'s: "input" fires on
   * every drag tick (live, no matrix rebuild), "commit" once on release
   * (when the matrix/leak rows resync). */
  onXaosLeak: (
    blockA: number[],
    blockB: number[],
    leak: number,
    phase: "input" | "commit",
  ) => void;
  /** "Surprise Me" was clicked: roll a fresh random IFS and load it like a preset. */
  onSurprise: () => void;
  /** "🧬 Mutate" was clicked: open the mutation-grid modal. The app builds
   * the candidates and fills the cells via {@link Ui.openMutations} /
   * {@link Ui.setMutationCell}. */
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
  onSavePng: () => void;
  onRecordVideoToggle: () => void;
  /** "🎞 Record motion" was clicked: start (or, while one runs, stop) the
   * frame-exact clip of the active render session's automatic motion. */
  onRecordMotionToggle: () => void;
  /** The motion-clip length slider moved: session-only seconds, never in
   * the document (the tumbleSpeed pattern). */
  onMotionClipDurationInput: (seconds: number) => void;
  /** The motion-clip rate slider moved: session-only frames/second, the
   * same session-only pattern. */
  onMotionClipFpsInput: (fps: number) => void;
  /** The Timeline section's Clip rate slider moved: the frame-exact timeline
   * export's session-only frames/second, its own knob (the motion clip's
   * bounds and units, not its value). */
  onTimelineExportFpsInput: (fps: number) => void;
  /** "⤓ Save scene file" was clicked: download the current scene document as
   * a JSON file — the file counterpart of "🔗 Copy link". */
  onSaveSceneFile: () => void;
  /** "⤓ Export .flame" was clicked: download the system's XY shadow as a
   * flam3/Apophysis .flame file (`flame-file.ts`). */
  onSaveFlameFile: () => void;
  /** "★ Save to collection" was clicked: snapshot the current scene into the
   * saved-scene collection. */
  onSaveToCollection: () => void;
  /** "▦ Gallery" was clicked: open the saved-scene gallery modal. The app
   * hands the current collection back via {@link Ui.openGallery}. */
  onOpenGallery: () => void;
  /** The gallery modal's "▶ Drift collection" was clicked: start the drift
   * show over the saved collection instead of random rolls — main.ts owns
   * the playlist policy, like onDriftToggle. */
  onDriftCollection: () => void;
  /** A gallery thumbnail was clicked: load that saved scene by its id
   * (whole-system replacement, like a preset load). */
  onLoadFromCollection: (id: string) => void;
  /** A gallery card's ✕ was clicked: delete that saved scene by its id. */
  onDeleteFromCollection: (id: string) => void;
  /** "📍 Add keyframe" was clicked: append the current view — scene
   * document + camera pose + non-flat FourDPose + a thumbnail of what's
   * showing — to the animation timeline. */
  onTimelineAddKeyframe: () => void;
  /** "▶ Play timeline" / "■ Stop" was clicked: toggle timeline playback —
   * session-only motion like the drift show; main.ts owns the policy. */
  onTimelinePlayToggle: () => void;
  /** "⏺ Export clip" was clicked: play the timeline while recording the
   * canvas to a downloadable video clip. */
  onTimelineExport: () => void;
  /** The export progress modal's Cancel button was clicked, or Escape was
   * pressed while it was open, cancellable, and the ONLY open modal (a
   * stacked Escape belongs to the dialog beneath): abort the in-flight
   * capture. Both routes land here rather than a bare hideExportProgress() —
   * the modal has no ✕ or backdrop close, since an accidental dismissal must
   * not silently abandon a multi-minute export. */
  onExportCancel: () => void;
  /** The clip-export status card's "Stop and save" was clicked: end the
   * running frame-exact video export; the partial clip still saves. */
  onClipExportStop: () => void;
  /** The export progress modal's second action was clicked: stop waiting for
   * the render to finish and save the picture as it stands. Shown only for a
   * run that offered it — see {@link Ui.showExportProgress}'s `deliverEarly`
   * — and deliberately NOT on the Escape route, which stays cancel-only. */
  onExportDeliverEarly: () => void;
  /** "⬇ Back up timeline" was clicked: download the authored timeline —
   * keyframe steps + the playback determinism seed — as a JSON backup file,
   * the timeline counterpart of {@link onExportCollection}. */
  onExportTimeline: () => void;
  /** A timeline row's thumbnail was clicked: load that keyframe into the
   * editor by its id — a whole-system replacement, like a gallery load —
   * and mark its row ({@link Ui.setTimelineLoaded}). */
  onTimelineLoadStep: (id: string) => void;
  /** The loaded timeline row's Replace was clicked: write the current scene
   * into that keyframe, keeping its id, place, timings and motion flag. */
  onTimelineReplaceStep: (id: string) => void;
  /** A timeline row's ✕ was clicked: remove that keyframe by its id. */
  onTimelineRemoveStep: (id: string) => void;
  /** A timeline row's ↑/↓ was clicked: move that keyframe one slot earlier
   * (-1) or later (+1) in playback order. */
  onTimelineMoveStep: (id: string, delta: -1 | 1) => void;
  /** A timeline row's morph/hold seconds input committed a new value —
   * already parsed and converted to MILLISECONDS; only the edited field is
   * present. Non-numeric input never reaches this (the row restores itself). */
  onTimelineStepTiming: (
    id: string,
    timing: { morphMs?: number; holdMs?: number },
  ) => void;
  /** A Flame or Surface timeline row's continuous-motion toggle or speed changed:
   * `enabled` false unflags the step; true flags it, with `speed` the
   * row's committed speed or undefined for "inherit" (main.ts resolves). */
  onTimelineStepMotion: (id: string, enabled: boolean, speed?: number) => void;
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
  /** A panel control mutated the selected transform's geometry. Range inputs
   * call this for every live `input`; renderer settlement belongs to
   * {@link onTransformCommit}, never this mutation callback itself. */
  onTransformGeometry: (index: number, geometry: Geometry) => void;
  /** Set or clear the selected transform's condensation shape. */
  onTransformEmitter: (
    index: number,
    kind: BundledEmitterKind | "custom" | null,
  ) => void;
  /** Commit a valid parameter/part-pose edit to a custom shape emitter. */
  onTransformEmitterShape: (index: number, shape: ShapeSpec) => void;
  /** Commit a valid parameter/part-pose edit to the scene's shape trap. */
  onShapeTrapShape: (shape: ShapeSpec) => void;
  /** The lens toggle was flipped: enable a default final transform, or clear it. */
  onToggleFinalTransform: (checked: boolean) => void;
  /** The mutation-only final-transform counterpart to
   * {@link onTransformGeometry}. */
  onFinalTransformGeometry: (geometry: FinalGeometry) => void;
  /** Rescale a pure swirl final's pre-affine, compensating its output weight. */
  onFinalSwirlRadius: (radius: number) => void;
  /** A transform-editor gesture settled. Range inputs commit once through the
   * editor's delegated bubbling `change` listener; discrete editor actions
   * emit their one geometry mutation and then call this once directly. */
  onTransformCommit: (target: number | "final") => void;
  /** The variation picker opened or changed: report, per candidate type,
   * whether adding it at `weight` to `target` keeps Surface available
   * (`variation-surface-probe.ts`). `null` when there is no verdict. */
  onProbeVariationSurface: (
    target: number | "final",
    candidates: readonly VariationType[],
    weight: number,
  ) => VariationSurfaceOutlook | null;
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
  /** The progress row's "Skip preview" button was clicked: abandon the
   * in-flight preview and start the full-detail render of this view now.
   * One-shot — the next move previews as usual. */
  onSurfaceSkipPreview: () => void;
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
   * {@link Ui.syncViewRows}), whose tracer renders everything within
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
  /** The ramp editor changed the shared custom palette — `ramp` is the
   * whole new ramp, ready for `setCustomPalette`. */
  onCustomPalette: (ramp: RampPalette) => void;
  /** The Balloon ramp editor changed its independent ramp. This must never
   * route through {@link onCustomPalette}: the primary and balloon Custom
   * slots are separate document content. */
  onBalloonCustomPalette: (ramp: RampPalette) => void;
  /** The position mode's axis-color pickers changed — `colors` is the full
   * x/y/z triple as parsed from the three inputs; the Reset button sends the
   * exact legacy identity (the reducer normalizes it to absent). */
  onPositionAxisColors: (colors: PositionAxisColors) => void;
  /** The custom backdrop's top/bottom pickers changed — `custom` is the
   * full stop pair as parsed from the two inputs, ready for
   * `setBackgroundCustom`. Only reachable while the Background select sits
   * on Custom (the row is hidden otherwise). */
  onBackgroundCustom: (custom: BackgroundGradient) => void;
  /** The fog tint color picker changed — `hex` is the input's raw
   * `#rrggbb` value, ready for `setFogTint` (the reducer, not this
   * callback, is the validation boundary). The strength half of the pair
   * is table-driven (see control-spec.ts's `fogTintStrength` entry); this
   * callback only carries the bespoke color picker, like
   * `onBackgroundCustom` above. */
  onFogTint: (hex: string) => void;
  /** A balloon tint color picker changed — `hex` is the input's raw
   * `#rrggbb` value, ready for `setBalloonTint` (the reducer, not this
   * callback, is the validation boundary). ONE handler serves the Points,
   * Flame, Solid, and Surface pickers — one state field seen from four render modes,
   * exactly like `onFogTint` above. The strength half of the pair is
   * table-driven by each panel's scalar entry in control-spec.ts. */
  onBalloonTint: (hex: string) => void;
}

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

interface TransformButtonOptions {
  selected: boolean;
  accent: string;
  title: string;
  lines: string[];
  onClick: () => void;
}

/** Axis labels for the three rows in every editor group. */
const AXES = ["X", "Y", "Z"] as const;

/** The six rows that edit the shared `customPalette` slot (Balloon's own
 * row is separate). */
const CUSTOM_PALETTE_EDITOR_KINDS = [
  "background",
  "flame",
  "solid",
  "solidRamp",
  "surface",
  "ramp",
] as const;
type CustomPaletteEditorKind = (typeof CUSTOM_PALETTE_EDITOR_KINDS)[number];
const SURFACE_FLOOR_BALLOON_REASON =
  "Floor unavailable while Balloon encloses this Surface. Its saved setting is preserved; turn Balloon off to edit or show it.";
const FOG_FLAME_REASON = "Fog and Tint are kept; Flame has no depth-fog pass.";
const FOG_FOUR_D_DORMANT_REASON =
  "Fog and Tint are kept; 4D Points dim with Depth fade instead.";
const FOG_FOUR_D_BALLOON_REASON =
  "Fog changes Balloon’s fade horizon only; Tint does not color Balloon.";

/** The Glass solid section's two standing disclosures. The general block's
 * note names the admission's structural limits (the per-document refusals
 * flow through the Surface eligibility note); a shaped block is the glass
 * presets' authored construction and stays read-only here. */
/** The general block's note: which maps are glass (the per-map media — a
 * map's Glass finish makes its own subtree glass, every other subtree
 * renders opaque), then the admission's standing limit. */
function glassSolidGeneralNote(transforms: readonly Transform[]): string {
  const active = transforms.filter((t) => (t.weight ?? 1) > 0);
  const glass = active.filter((t) => t.optics?.model === "dielectric").length;
  const limit = "Maps must be plain contracting affines.";
  // The composite route (finite-composite-route.ts): opaque maps render as
  // the attractor, except past the attractor render's map cap.
  const rest =
    active.length > SURFACE_GPU_UNIFORM_MAP_SLOTS
      ? `the rest render as opaque cells (over ${String(SURFACE_GPU_UNIFORM_MAP_SLOTS)} maps)`
      : "the rest render as the fractal itself";
  return glass === 0
    ? `No map is Glass; cells render opaque. Set a map's Finish to Glass. ${limit}`
    : `${String(glass)} of ${String(active.length)} maps are Glass; ${rest}.`;
}
const GLASS_SOLID_SHAPED_NOTE =
  "The glass preset authors this exact construction; the depth control stays read-only.";

/** The depth row's disclosure: the construction's own size, and — for a
 * dense document — the enumeration cap's disclosed refusal shape
 * (`surface-finite-solid-gpu.ts`'s walk refuses past the cap as
 * visit-cap, never truncates). */
function glassSolidDepthNote(level: number, maps: number): string {
  if (level === 0) return "Depth 0 renders the root simplex itself.";
  if (level === 1) return "Depth 1 builds one simplex per map.";
  const cells = maps ** level;
  const cap = FINITE_SOLID_GENERAL_MAX_ENUM_LEAVES;
  return cells > cap
    ? `Depth ${String(level)} builds ${String(cells)} cells; rays crossing more than ${String(cap)} leaves refuse as unresolved.`
    : `Depth ${String(level)} builds ${String(cells)} cells, within the ${String(cap)}-leaf ray cap.`;
}

function foglessPointsStyleName(state: AppState): string {
  switch (state.renderStyle) {
    case "glow":
      return "Glow + Bloom";
    case "dof":
      return "Depth of Field";
    case "edl":
      return "Eye-Dome Lighting";
    case "depthFade":
      return "Depth Fade";
    case "aerial":
      return "Aerial Haze";
  }
}

/** Which geometry channel a group of editor sliders edits. */
type Channel = "position" | "rotation" | "scale" | "shear";

/**
 * Per-channel slider config. The model is stored in {@link Transform} units
 * (radians for rotation), but the sliders and readouts work in friendlier
 * display units (degrees) — `toSlider`/`fromSlider` convert between them and
 * `format` renders the readout.
 */
interface ChannelSpec {
  title: string;
  min: number;
  max: number;
  step: number;
  /** The exact-value box's fractional digits — the domain, not the step. */
  precision: number;
  toSlider: (model: number) => number;
  /**
   * Convert a slider reading back to a model value. `current` is the axis's
   * model value before this drag: the scale channel needs it to re-apply the
   * model's existing sign to the slider's magnitude-only reading (see the
   * Scale entry in {@link CHANNELS}), since otherwise every drag would
   * silently clear a mirror. Every other channel's slider already carries
   * the signed (or angular) model value directly, so their `fromSlider`
   * ignores the second parameter — fewer parameters than the type declares
   * is valid TypeScript.
   */
  fromSlider: (slider: number, current: number) => number;
  format: (model: number) => string;
  /** Row labels; defaults to the X/Y/Z axes when omitted (shear uses XY/XZ/YZ). */
  axisLabels?: readonly [string, string, string];
  /** Set where `min`..`max` is only the slider's convenience span. */
  widen?: Widen;
}

/** A row whose exact box may take values past its slider span, stretching
 * it (`range-number-control.ts`'s `widenToDraft`), no further than `limit`. */
interface Widen {
  limit?: { min: number; max: number };
}

function radToDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

/** Fold an angle into (−180°, 180°] so drag-accumulated values still read sanely. */
function wrapDegrees(deg: number): number {
  return ((((deg + 180) % 360) + 360) % 360) - 180;
}

function displayDegrees(rad: number): number {
  return Math.round(wrapDegrees(radToDeg(rad)));
}

/**
 * Fractional digits the transform editor's exact-value boxes accept. Linear
 * channels and weight match `persist.ts`'s `round4`, so a typed value
 * survives a link exactly. Degrees keep 2, which is COARSER than the
 * document's 4-decimal radians (0.01° against 0.0057°): some stored angles
 * have no typed equivalent, off by at most 0.005°: an accepted limit. flam3
 * coefficients carry about six significant digits, so an imported genome
 * lands on these grids with no visible drift (electricsheep.247.26977:
 * rotation 79.01°, scale 0.3705).
 */
const EXACT_LINEAR_PRECISION = 4;
const EXACT_DEGREE_PRECISION = 2;

/** The exact-value box's angle: {@link displayDegrees} at
 * {@link EXACT_DEGREE_PRECISION} instead of whole degrees. */
function exactDegrees(rad: number): number {
  const degrees = Number(
    wrapDegrees(radToDeg(rad)).toFixed(EXACT_DEGREE_PRECISION),
  );
  return degrees === 0 ? 0 : degrees;
}

/** Show an exact value at its precision without padding: trailing zeros go,
 * down to `minDecimals` (2 for linear rows, so 0.5 still reads "0.50"). */
function exactFormatter(
  precision: number,
  minDecimals: number,
): (value: number) => string {
  return (value) => {
    const text = value.toFixed(precision);
    if (!text.includes(".")) return text;
    const [whole, fraction] = text.split(".");
    let kept = fraction;
    while (kept.length > minDecimals && kept.endsWith("0")) {
      kept = kept.slice(0, -1);
    }
    return kept.length > 0 ? `${whole}.${kept}` : whole;
  };
}

// Scale bounds share the guide-box clamp (MIN/MAX_GUIDE_SCALE) used in
// interactions.ts. The scale sliders are magnitude-only; the sign lives on the
// Mirror toggles. A channel's span is a convenience where `widen` is set: the
// exact box accepts values past it and stretches the slider.
const CHANNELS: Record<Channel, ChannelSpec> = {
  position: {
    title: "Position",
    min: -3,
    max: 3,
    step: 0.01,
    precision: EXACT_LINEAR_PRECISION,
    toSlider: (v) => v,
    fromSlider: (v) => v,
    format: (v) => v.toFixed(2),
    widen: {},
  },
  rotation: {
    title: "Rotation",
    min: -180,
    max: 180,
    step: 1,
    precision: EXACT_DEGREE_PRECISION,
    toSlider: exactDegrees,
    fromSlider: degToRad,
    format: (v) => `${displayDegrees(v)}°`,
  },
  scale: {
    title: "Scale",
    min: MIN_GUIDE_SCALE,
    max: MAX_GUIDE_SCALE,
    step: 0.01,
    precision: EXACT_LINEAR_PRECISION,
    toSlider: (v) => Math.abs(v),
    fromSlider: (v, current) => (current < 0 ? -v : v),
    format: (v) => v.toFixed(2),
    // Down to 0, a flat axis (Julia sheets, fern stems). Not up: the sign
    // lives on Mirror, and the preset sizes sit inside the span.
    widen: { limit: { min: 0, max: MAX_GUIDE_SCALE } },
  },
  shear: {
    title: "Shear",
    min: -2,
    max: 2,
    step: 0.01,
    precision: EXACT_LINEAR_PRECISION,
    toSlider: (v) => v,
    fromSlider: (v) => v,
    format: (v) => v.toFixed(2),
    axisLabels: ["XY", "XZ", "YZ"],
  },
};

const CHANNEL_ORDER: Channel[] = ["position", "rotation", "scale", "shear"];

/** Shared `<details name>` for the transform editor's groups, so opening one
 * closes the rest — the same exclusive-accordion idiom the panel's outer
 * sections use, one level in. */
const EDITOR_GROUP_NAME = "transform-editor-group";

/** The group a fresh selection opens when the user has expressed no
 * preference and the transform is flat. */
const DEFAULT_EDITOR_GROUP = "Position";

/**
 * Deep-copy a transform's optional `w` extension (see `types.ts`'s
 * `WExtension`) so the editor's mutable working copy and the transform's own
 * stored one never alias — the `w`-shaped counterpart to `clone3` for the
 * plain Vec3 channels (position/rotation/scale/shear). `undefined` in,
 * `undefined` out; only fields actually present are copied, so a sparse block
 * stays exactly as sparse in the copy.
 */
function cloneW(w: WExtension | undefined): WExtension | undefined {
  if (!w) return undefined;
  const clone: WExtension = {};
  if (w.position !== undefined) clone.position = w.position;
  if (w.scale !== undefined) clone.scale = w.scale;
  if (w.rotation) clone.rotation = { ...w.rotation };
  if (w.shear) clone.shear = { ...w.shear };
  if (w.post) {
    const post: WPostExtension = { ...w.post };
    if (w.post.rotation) post.rotation = { ...w.post.rotation };
    if (w.post.shear) post.shear = { ...w.post.shear };
    clone.post = post;
  }
  return clone;
}

/** The Post rows' channels for a post (identity channels when absent):
 * `affine.ts`'s {@link decomposeAffine}, the exact inverse of the
 * `composeAffine` the rows recompose through. */
function postPartsOf(post: Affine | undefined): AffineParts {
  return post
    ? decomposeAffine(post)
    : {
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        shear: [0, 0, 0],
      };
}

/** Whether two posts (absent = identity) are the same map, exactly. */
function samePost(a: Affine | undefined, b: Affine | undefined): boolean {
  const x = a && !isIdentityAffine(a) ? a : undefined;
  const y = b && !isIdentityAffine(b) ? b : undefined;
  if (!x || !y) return x === y;
  return x.m.every((v, i) => v === y.m[i]) && x.t.every((v, i) => v === y.t[i]);
}

/** Sparse clone of a transform's optional finish — {@link cloneW}'s
 * shape: `undefined` stays `undefined`, and only the fields actually
 * present are copied (the object is flat, so a spread is exact). */
function cloneFinish(
  finish: SurfaceFinish | undefined,
): SurfaceFinish | undefined {
  return finish === undefined ? undefined : { ...finish };
}

/** Sparse clone of a transform's optional surface pattern —
 * {@link cloneFinish}'s twin (the object is flat, so a spread is exact). */
function cloneSurfacePattern(
  pattern: SurfacePattern | undefined,
): SurfacePattern | undefined {
  return pattern === undefined ? undefined : { ...pattern };
}

/** Sparse clone of a transform's optional optics — {@link cloneFinish}'s
 * twin on the third material sibling (flat object, spread is exact). */
function cloneSurfaceOptics(
  optics: SurfaceOptics | undefined,
): SurfaceOptics | undefined {
  return optics === undefined ? undefined : { ...optics };
}

/** The optics restriction note's copy, keyed on the document's transmission
 * outlook (surface-optics-backend.ts's document mirror) and — on the classic
 * side of the boundary — whether THIS transform authors the optical model.
 * Each sentence is scene-directed — which side of the boundary THIS document
 * sits on — and the classic state still names the resolving families and the
 * Glass door, so the boundary is visible before authoring rather than after
 * entry. An authored model on a non-resolving scene reads the vacuous state
 * AT the pick (the panel-ia dormant-beside-reason rule): the note names that
 * this map's Glass renders classic here, not only where glass resolves. All
 * five sit inside the note word budget. */
function opticsOutlookNoteText(
  outlook: SurfaceOpticsOutlook,
  opticsAuthored = false,
): string {
  if (outlook.resolves === "finite-cells") {
    return "This scene's glass resolves: the finite-cell transport walks the construction's cells exactly.";
  }
  if (outlook.resolves === "closed-solid") {
    return outlook.sliceCoupled
      ? "This emitter scene's glass resolves at the saved slice pose; scrubbing the slice away leaves it unresolved."
      : "This emitter scene's glass resolves on the closed-solid transport at the next Surface entry.";
  }
  if (opticsAuthored) {
    return "Glass is authored but this scene renders it classic: transmission needs a Glass solid (Scene / Look) or emitter-only scene.";
  }
  return "This scene keeps the classic finish: glass resolves inside a Glass solid (Scene / Look) and on emitter-only scenes.";
}

/** The three w-mixing planes shared by `WExtension.rotation`/`.shear` (see
 * `types.ts`'s `Rotation4`/`Shear4`), in the 4D group's row order. One array
 * drives both the Rotation W and Shear W row-builders below since the two
 * genuinely share the same three plane keys. */
const W_PLANES = ["xw", "yw", "zw"] as const;
const W_PLANE_LABELS = ["XW", "YW", "ZW"];

/**
 * The weight editor is log-scaled, so the slider sits at centre for the default
 * weight of 1 and reaches both rare (~0.05) and dominant (~20) maps without
 * crowding the low end. Stored as a plain multiplier on {@link Transform}.
 */
const WEIGHT_MIN = 0.05;
const WEIGHT_MAX = 20;
/** Only the floor clamps: weight 0 is a real inactive map the log scale
 * cannot place. Above {@link WEIGHT_MAX} the span WIDENS to the value (an
 * imported or typed flam3 weight of 25), the variation rows' rule. */
function weightToSlider(weight: number): number {
  return Math.log10(Math.max(WEIGHT_MIN, weight));
}
/** The weight row's semantic span: the convenience span widened to `weight`. */
function weightSpan(weight: number): { min: number; max: number } {
  return { min: 0, max: Math.max(WEIGHT_MAX, weight) };
}
function sliderToWeight(slider: number): number {
  return 10 ** slider;
}

/**
 * Variation blend-weight slider bounds. Linear (not log like selection
 * weight): a variation's strength reads naturally as a `-2…2` coefficient.
 * Negative weights are real objects, not degenerate ones — the classic
 * Mandelbox is `s = -1.5`, and reflection blends need `w < 0` — so the slider
 * reaches them directly instead of leaving them URL/`.flame`-import-only. `0`
 * contributes nothing but keeps the row; removal is the row's × button.
 */
const VARIATION_WEIGHT_MIN = -2;
const VARIATION_WEIGHT_MAX = 2;
/** How far a typed weight stretches that span: what a saved file keeps. */
const VARIATION_WEIGHT_WIDEN = {
  limit: { min: -MAX_VARIATION_WEIGHT, max: MAX_VARIATION_WEIGHT },
};
/** Position W and Post Position W, like the 3D position: any finite value. */
const W_POSITION_WIDEN: Widen = {};
/** Scale W down to a flat 0, up to what a saved file keeps. */
const W_SCALE_WIDEN: Widen = { limit: { min: 0, max: MAX_W_SCALE } };
const DEFAULT_VARIATION_WEIGHT = 1;

/** The fold family's three authored lengths. */
type FoldRadiusKey = "minRadius" | "fixedRadius" | "boxLimit";

/**
 * Which of the three lengths each fold actually READS. A box fold has no
 * sphere and a sphere fold has no wall, and a sweep measured exactly that:
 * "a box-fold link's mR/fR are inert, so a per-variation schema hands
 * boxfold two fields it cannot use". Handing them to the user anyway would
 * be worse than handing them nothing — a control that does not move the
 * picture teaches that the group does not work.
 */
const FOLD_RADIUS_FIELDS: Record<
  "boxfold" | "spherefold" | "mandelbox",
  FoldRadiusKey[]
> = {
  boxfold: ["boxLimit"],
  spherefold: ["minRadius", "fixedRadius"],
  mandelbox: ["minRadius", "fixedRadius", "boxLimit"],
};

const FOLD_RADIUS_LABELS: Record<FoldRadiusKey, string> = {
  minRadius: "Min radius",
  fixedRadius: "Fixed radius",
  boxLimit: "Box limit",
};

/**
 * Fold-length slider bounds. The two SPHERE radii are lengths in the fold's
 * own u-space, floored well above `variations.ts`'s relative domain floor —
 * the magnification is `fR²/mR²`, so the bottom of this range is already a
 * 22500x fold and nothing below it is a picture. The BOX wall floors at 0
 * instead, which is a real authored fold rather than a degenerate one:
 * `2·clamp(t, 0, 0) − t = −t` is a point reflection (`resolveFoldRadii`
 * keeps it deliberately).
 *
 * The min-radius ceiling is NOT `FOLD_RADIUS_MAX`: the fold's domain is
 * `0 < mR <= fR`, so that slider's own max is the current fixed radius and
 * moves with it. Enforced in the row rather than left to
 * `resolveFoldRadii`'s clamp, so the readout never shows a length the
 * renderer is not using.
 */
const FOLD_RADIUS_MIN = 0.01;
const FOLD_RADIUS_MAX = 3;
const BOX_LIMIT_MIN = 0;
const BOX_LIMIT_MAX = 3;
const FOLD_RADIUS_STEP = 0.005;

/**
 * Parameterized variations' authored fields, in row order per type — the
 * fold family's {@link FOLD_RADIUS_FIELDS} one feature over.
 */
type VariationParamKey =
  | "julianPower"
  | "julianDist"
  | "juliascopePower"
  | "juliascopeDist"
  | "curlC1"
  | "curlC2"
  | "bipolarShift"
  | "pdjA"
  | "pdjB"
  | "pdjC"
  | "pdjD"
  | "rectanglesX"
  | "rectanglesY"
  | "rings2Val"
  | "radialBlurAngle"
  | "perspectiveAngle"
  | "perspectiveDist"
  | "superShapeRnd"
  | "superShapeM"
  | "superShapeN1"
  | "superShapeN2"
  | "superShapeN3"
  | "superShapeHoles"
  | "parabolaHeight"
  | "parabolaWidth"
  | "waves2ScaleX"
  | "waves2ScaleY"
  | "waves2FreqX"
  | "waves2FreqY"
  | "disc2Rot"
  | "disc2Twist"
  | "flowerPetals"
  | "flowerHoles"
  | "blobLow"
  | "blobHigh"
  | "blobWaves"
  | "ngonSides"
  | "ngonPower"
  | "ngonCorners"
  | "ngonCircle"
  | "fan2X"
  | "fan2Y"
  | "pieSlices"
  | "pieRotation"
  | "pieThickness"
  | "conicEccentricity"
  | "conicHoles"
  | "splitXSize"
  | "splitYSize"
  | "bent2X"
  | "bent2Y"
  | "wedgeSphAngle"
  | "wedgeSphHole"
  | "wedgeSphCount"
  | "wedgeSphSwirl"
  | "cellSize"
  | "escherBeta"
  | "modulusX"
  | "modulusY"
  | "splitsX"
  | "splitsY"
  | "stripesSpace"
  | "stripesWarp"
  | "whorlInside"
  | "whorlOutside"
  | "fluxSpread"
  | "cpowR"
  | "cpowI"
  | "cpowPower"
  | "curveXAmp"
  | "curveYAmp"
  | "curveXLength"
  | "curveYLength"
  | "lazysusanSpace"
  | "lazysusanTwist"
  | "lazysusanSpin"
  | "lazysusanX"
  | "lazysusanY"
  | "oscilloscopeSeparation"
  | "oscilloscopeFrequency"
  | "oscilloscopeAmplitude"
  | "oscilloscopeDamping"
  | "popcorn2X"
  | "popcorn2Y"
  | "popcorn2C"
  | "separationX"
  | "separationXInside"
  | "separationY"
  | "separationYInside"
  | "wedgeAngle"
  | "wedgeHole"
  | "wedgeCount"
  | "wedgeSwirl"
  | "wedgeJuliaPower"
  | "wedgeJuliaDist"
  | "wedgeJuliaCount"
  | "wedgeJuliaAngle"
  | "augerFreq"
  | "augerWeight"
  | "augerSym"
  | "augerScale"
  | "mobiusReA"
  | "mobiusImA"
  | "mobiusReB"
  | "mobiusImB"
  | "mobiusReC"
  | "mobiusImC"
  | "mobiusReD"
  | "mobiusImD";

type EditorParametricVariationType =
  | "julian"
  | "juliascope"
  | "curl"
  | "bipolar"
  | "pdj"
  | "rectangles"
  | "rings2"
  | "radial_blur"
  | "perspective"
  | "super_shape"
  | "parabola"
  | "waves2"
  | "disc2"
  | "flower"
  | "blob"
  | "ngon"
  | "fan2"
  | "pie"
  | "conic"
  | "split"
  | "bent2"
  | "wedge_sph"
  | "cell"
  | "escher"
  | "modulus"
  | "splits"
  | "stripes"
  | "whorl"
  | "flux"
  | "cpow"
  | "curve"
  | "lazysusan"
  | "oscilloscope"
  | "popcorn2"
  | "separation"
  | "wedge"
  | "wedge_julia"
  | "auger"
  | "mobius";

const PARAMETRIC_PARAM_FIELDS: Record<
  EditorParametricVariationType,
  readonly (readonly [VariationParamKey, string])[]
> = {
  julian: [
    ["julianPower", "Power"],
    ["julianDist", "Dist"],
  ],
  juliascope: [
    ["juliascopePower", "Power"],
    ["juliascopeDist", "Dist"],
  ],
  curl: [
    ["curlC1", "C1"],
    ["curlC2", "C2"],
  ],
  bipolar: [["bipolarShift", "Shift"]],
  pdj: [
    ["pdjA", "A"],
    ["pdjB", "B"],
    ["pdjC", "C"],
    ["pdjD", "D"],
  ],
  rectangles: [
    ["rectanglesX", "Width"],
    ["rectanglesY", "Height"],
  ],
  rings2: [["rings2Val", "Value"]],
  radial_blur: [["radialBlurAngle", "Angle"]],
  perspective: [
    ["perspectiveAngle", "Angle"],
    ["perspectiveDist", "Distance"],
  ],
  super_shape: [
    ["superShapeRnd", "Randomness"],
    ["superShapeM", "Symmetry"],
    ["superShapeN1", "Exponent 1"],
    ["superShapeN2", "Exponent 2"],
    ["superShapeN3", "Exponent 3"],
    ["superShapeHoles", "Holes"],
  ],
  parabola: [
    ["parabolaHeight", "Height"],
    ["parabolaWidth", "Width"],
  ],
  waves2: [
    ["waves2ScaleX", "X scale"],
    ["waves2ScaleY", "Y scale"],
    ["waves2FreqX", "X frequency"],
    ["waves2FreqY", "Y frequency"],
  ],
  disc2: [
    ["disc2Rot", "Rotation"],
    ["disc2Twist", "Twist"],
  ],
  flower: [
    ["flowerPetals", "Petals"],
    ["flowerHoles", "Holes"],
  ],
  blob: [
    ["blobLow", "Low"],
    ["blobHigh", "High"],
    ["blobWaves", "Waves"],
  ],
  ngon: [
    ["ngonSides", "Sides"],
    ["ngonPower", "Power"],
    ["ngonCorners", "Corners"],
    ["ngonCircle", "Circle"],
  ],
  fan2: [
    ["fan2X", "X"],
    ["fan2Y", "Y"],
  ],
  pie: [
    ["pieSlices", "Slices"],
    ["pieRotation", "Rotation"],
    ["pieThickness", "Thickness"],
  ],
  conic: [
    ["conicEccentricity", "Eccentricity"],
    ["conicHoles", "Holes"],
  ],
  split: [
    ["splitXSize", "X size"],
    ["splitYSize", "Y size"],
  ],
  bent2: [
    ["bent2X", "X"],
    ["bent2Y", "Y"],
  ],
  wedge_sph: [
    ["wedgeSphAngle", "Angle"],
    ["wedgeSphHole", "Hole"],
    ["wedgeSphCount", "Count"],
    ["wedgeSphSwirl", "Swirl"],
  ],
  cell: [["cellSize", "Size"]],
  escher: [["escherBeta", "Beta"]],
  modulus: [
    ["modulusX", "X"],
    ["modulusY", "Y"],
  ],
  splits: [
    ["splitsX", "X"],
    ["splitsY", "Y"],
  ],
  stripes: [
    ["stripesSpace", "Space"],
    ["stripesWarp", "Warp"],
  ],
  whorl: [
    ["whorlInside", "Inside"],
    ["whorlOutside", "Outside"],
  ],
  flux: [["fluxSpread", "Spread"]],
  cpow: [
    ["cpowR", "Real"],
    ["cpowI", "Imaginary"],
    ["cpowPower", "Power"],
  ],
  curve: [
    ["curveXAmp", "X amp"],
    ["curveYAmp", "Y amp"],
    ["curveXLength", "X length"],
    ["curveYLength", "Y length"],
  ],
  lazysusan: [
    ["lazysusanSpace", "Space"],
    ["lazysusanTwist", "Twist"],
    ["lazysusanSpin", "Spin"],
    ["lazysusanX", "X"],
    ["lazysusanY", "Y"],
  ],
  oscilloscope: [
    ["oscilloscopeSeparation", "Separation"],
    ["oscilloscopeFrequency", "Frequency"],
    ["oscilloscopeAmplitude", "Amplitude"],
    ["oscilloscopeDamping", "Damping"],
  ],
  popcorn2: [
    ["popcorn2X", "X"],
    ["popcorn2Y", "Y"],
    ["popcorn2C", "C"],
  ],
  separation: [
    ["separationX", "X"],
    ["separationXInside", "X inside"],
    ["separationY", "Y"],
    ["separationYInside", "Y inside"],
  ],
  wedge: [
    ["wedgeAngle", "Angle"],
    ["wedgeHole", "Hole"],
    ["wedgeCount", "Count"],
    ["wedgeSwirl", "Swirl"],
  ],
  wedge_julia: [
    ["wedgeJuliaPower", "Power"],
    ["wedgeJuliaDist", "Dist"],
    ["wedgeJuliaCount", "Count"],
    ["wedgeJuliaAngle", "Angle"],
  ],
  auger: [
    ["augerFreq", "Freq"],
    ["augerWeight", "Weight"],
    ["augerSym", "Sym"],
    ["augerScale", "Scale"],
  ],
  mobius: [
    ["mobiusReA", "Re A"],
    ["mobiusImA", "Im A"],
    ["mobiusReB", "Re B"],
    ["mobiusImB", "Im B"],
    ["mobiusReC", "Re C"],
    ["mobiusImC", "Im C"],
    ["mobiusReD", "Re D"],
    ["mobiusImD", "Im D"],
  ],
};

function isEditorParametricVariationType(
  type: VariationType,
): type is EditorParametricVariationType {
  return type in PARAMETRIC_PARAM_FIELDS;
}

/**
 * Parametric-parameter slider bounds — the classic value each row's
 * write/remove rule compares against lives in
 * {@link PARAMETRIC_PARAM_CLASSIC} below, imported from `variations.ts`
 * (the CLASSIC_JULIA_*, CLASSIC_CURL_*, CLASSIC_BIPOLAR_SHIFT and
 * CLASSIC_PDJ_PARAMS constants), never re-typed. The
 * powers span flam3's real-valued domain with its usual integer sweet spot
 * centered (negative power runs the spiral backwards, a legal flam3
 * authoring); the dist exponent and the curl coefficients span the values
 * that actually move the shape (the classic 1 / 1 / 0 sit inside
 * comfortably). Bipolar spans its one non-duplicated period `[-1, 1]`; PDJ
 * follows flam3's `[-3, 3]` coefficient randomizer; rectangles' cell size
 * spans `[-2, 2]` around flam3's unit default (0 passes the axis through,
 * negative mirrors the cell). Batch 2 follows flam3's randomizers: rings2's
 * value `[-2, 2]` (flam3 rolls `[0, 2]`; the band squares the sign away),
 * the radial-blur and perspective angles `[-1, 1]` quarter turns, and the
 * perspective distance `[-4, 4]` around flam3's rolled `[1, 3]`. Batch 3's
 * super_shape follows the Electric Sheep corpus: rnd `[0, 1]` (flam3's
 * parser clamp), m `[0, 12]`, the three exponents `[-2, 40]` and holes
 * `[-1, 4]`. Batch 5 follows the same corpus: parabola amplitudes and
 * waves2 scales `[-2, 2]`, waves2 frequencies `[-25, 25]`, disc2 rotation
 * `[-5, 5]` and twist `[-7, 7]` (past ±2π, flam3's precalc branch). Batch 4
 * likewise: flower petals `[0, 12]`/holes `[-1, 4]`, blob low/high `[-1, 2]`
 * and waves `[0, 16]`, ngon sides `[-4, 16]`/power `[-2, 4]`/corners
 * `[-6, 9]`/circle `[-1, 5]`, fan2 x `[-2, 2]`/y `[-10, 10]`, pie slices
 * `[-6, 12]`/rotation `[-7, 7]`/thickness `[0, 1]`. Batch 6 likewise:
 * conic eccentricity `[0, 2]` (the corpus spans `[0, 1]`; past 1 the pole
 * line opens)/holes `[-1, 4]`, split sizes `[-3, 3]`, bent2 factors
 * `[-2, 2]`, wedge_sph angle `[-4, 4]`/hole `[-1, 1]`/count `[-8, 8]`/swirl
 * `[-2, 2]`. Batch 9 follows the Electric Sheep corpus (measured
 * 2026-12-05, its observed span in brackets): cell size `[0, 3]`
 * (`[0.53, 2.49]`; 0 is the planar-zero edge), escher beta `[-3.2, 3.2]`
 * (one turn), modulus half-widths `[-1, 1]` (`[-1, 0.99]`), splits offsets
 * `[-2, 2]` (±1 only), stripes space `[0, 1]` and warp `[-5, 5]` (`[0,
 * 5]`), whorl twists `[-1, 1]` (`[0, 1]`), flux spread `[0, 1]` (`[0.5,
 * 1]`). Batch 10 likewise (2026-12-05): cpow real `[-3, 3]` (`[0.03,
 * 2.96]`)/imaginary `[-1, 1]` (±0.49)/power `[-6, 6]` (`[1, 4]`; 0 is the
 * planar-zero pole), curve amps `[-3, 3]` (±2.5)/lengths `[0, 3]` (`[1.01,
 * 3]`), lazysusan space/twist/x/y `[-2, 2]` (±2)/spin `[-3.2, 3.2]`,
 * oscilloscope separation `[0, 2]`/frequency `[-3.2, 3.2]`/amplitude `[0,
 * 3]` (`[1, 2.98]`)/damping `[0, 1]`, popcorn2 x/y `[-0.5, 0.5]` (`[0,
 * 0.2]`)/c `[-5, 5]` (`[0.02, 4.99]`), separation `[-2, 2]` (the corpus
 * writes none), wedge as wedge_sph's span but angle `[-3.2, 3.2]` and hole
 * `[-1, 1]` (±0.49), wedge_julia power/count `[-8, 8]` (`[2, 6]`, `[1,
 * 3]`)/dist `[-3, 3]` (1)/angle `[-3.2, 3.2]`, auger freq `[-6, 6]` (`[1,
 * 5]`)/weight, sym, scale `[-1, 1]`, mobius' eight `[-1, 1]` (±1). `step` is the Arrow
 * increment only — the exact-value companions keep PRECISION the domain,
 * never the step. An imported value outside these authoring bounds widens
 * its own row just far enough to remain visible and editable without clamp.
 */
const PARAMETRIC_PARAM_BOUNDS: Record<
  VariationParamKey,
  { min: number; max: number; step: number }
> = {
  julianPower: { min: -12, max: 12, step: 0.05 },
  julianDist: { min: -3, max: 3, step: 0.005 },
  juliascopePower: { min: -12, max: 12, step: 0.05 },
  juliascopeDist: { min: -3, max: 3, step: 0.005 },
  curlC1: { min: -3, max: 3, step: 0.005 },
  curlC2: { min: -3, max: 3, step: 0.005 },
  bipolarShift: { min: -1, max: 1, step: 0.005 },
  pdjA: { min: -3, max: 3, step: 0.005 },
  pdjB: { min: -3, max: 3, step: 0.005 },
  pdjC: { min: -3, max: 3, step: 0.005 },
  pdjD: { min: -3, max: 3, step: 0.005 },
  rectanglesX: { min: -2, max: 2, step: 0.005 },
  rectanglesY: { min: -2, max: 2, step: 0.005 },
  rings2Val: { min: -2, max: 2, step: 0.005 },
  radialBlurAngle: { min: -1, max: 1, step: 0.005 },
  perspectiveAngle: { min: -1, max: 1, step: 0.005 },
  perspectiveDist: { min: -4, max: 4, step: 0.005 },
  superShapeRnd: { min: 0, max: 1, step: 0.005 },
  superShapeM: { min: 0, max: 12, step: 0.005 },
  superShapeN1: { min: -2, max: 40, step: 0.005 },
  superShapeN2: { min: -2, max: 40, step: 0.005 },
  superShapeN3: { min: -2, max: 40, step: 0.005 },
  superShapeHoles: { min: -1, max: 4, step: 0.005 },
  parabolaHeight: { min: -2, max: 2, step: 0.005 },
  parabolaWidth: { min: -2, max: 2, step: 0.005 },
  waves2ScaleX: { min: -2, max: 2, step: 0.005 },
  waves2ScaleY: { min: -2, max: 2, step: 0.005 },
  waves2FreqX: { min: -25, max: 25, step: 0.005 },
  waves2FreqY: { min: -25, max: 25, step: 0.005 },
  disc2Rot: { min: -5, max: 5, step: 0.005 },
  disc2Twist: { min: -7, max: 7, step: 0.005 },
  flowerPetals: { min: 0, max: 12, step: 0.005 },
  flowerHoles: { min: -1, max: 4, step: 0.005 },
  blobLow: { min: -1, max: 2, step: 0.005 },
  blobHigh: { min: -1, max: 2, step: 0.005 },
  blobWaves: { min: 0, max: 16, step: 0.005 },
  ngonSides: { min: -4, max: 16, step: 0.005 },
  ngonPower: { min: -2, max: 4, step: 0.005 },
  ngonCorners: { min: -6, max: 9, step: 0.005 },
  ngonCircle: { min: -1, max: 5, step: 0.005 },
  fan2X: { min: -2, max: 2, step: 0.005 },
  fan2Y: { min: -10, max: 10, step: 0.005 },
  pieSlices: { min: -6, max: 12, step: 0.005 },
  pieRotation: { min: -7, max: 7, step: 0.005 },
  pieThickness: { min: 0, max: 1, step: 0.005 },
  conicEccentricity: { min: 0, max: 2, step: 0.005 },
  conicHoles: { min: -1, max: 4, step: 0.005 },
  splitXSize: { min: -3, max: 3, step: 0.005 },
  splitYSize: { min: -3, max: 3, step: 0.005 },
  bent2X: { min: -2, max: 2, step: 0.005 },
  bent2Y: { min: -2, max: 2, step: 0.005 },
  wedgeSphAngle: { min: -4, max: 4, step: 0.005 },
  wedgeSphHole: { min: -1, max: 1, step: 0.005 },
  wedgeSphCount: { min: -8, max: 8, step: 0.005 },
  wedgeSphSwirl: { min: -2, max: 2, step: 0.005 },
  cellSize: { min: 0, max: 3, step: 0.005 },
  escherBeta: { min: -3.2, max: 3.2, step: 0.005 },
  modulusX: { min: -1, max: 1, step: 0.005 },
  modulusY: { min: -1, max: 1, step: 0.005 },
  splitsX: { min: -2, max: 2, step: 0.005 },
  splitsY: { min: -2, max: 2, step: 0.005 },
  stripesSpace: { min: 0, max: 1, step: 0.005 },
  stripesWarp: { min: -5, max: 5, step: 0.005 },
  whorlInside: { min: -1, max: 1, step: 0.005 },
  whorlOutside: { min: -1, max: 1, step: 0.005 },
  fluxSpread: { min: 0, max: 1, step: 0.005 },
  cpowR: { min: -3, max: 3, step: 0.005 },
  cpowI: { min: -1, max: 1, step: 0.005 },
  cpowPower: { min: -6, max: 6, step: 0.05 },
  curveXAmp: { min: -3, max: 3, step: 0.005 },
  curveYAmp: { min: -3, max: 3, step: 0.005 },
  curveXLength: { min: 0, max: 3, step: 0.005 },
  curveYLength: { min: 0, max: 3, step: 0.005 },
  lazysusanSpace: { min: -2, max: 2, step: 0.005 },
  lazysusanTwist: { min: -2, max: 2, step: 0.005 },
  lazysusanSpin: { min: -3.2, max: 3.2, step: 0.005 },
  lazysusanX: { min: -2, max: 2, step: 0.005 },
  lazysusanY: { min: -2, max: 2, step: 0.005 },
  oscilloscopeSeparation: { min: 0, max: 2, step: 0.005 },
  oscilloscopeFrequency: { min: -3.2, max: 3.2, step: 0.005 },
  oscilloscopeAmplitude: { min: 0, max: 3, step: 0.005 },
  oscilloscopeDamping: { min: 0, max: 1, step: 0.005 },
  popcorn2X: { min: -0.5, max: 0.5, step: 0.001 },
  popcorn2Y: { min: -0.5, max: 0.5, step: 0.001 },
  popcorn2C: { min: -5, max: 5, step: 0.005 },
  separationX: { min: -2, max: 2, step: 0.005 },
  separationXInside: { min: -2, max: 2, step: 0.005 },
  separationY: { min: -2, max: 2, step: 0.005 },
  separationYInside: { min: -2, max: 2, step: 0.005 },
  wedgeAngle: { min: -3.2, max: 3.2, step: 0.005 },
  wedgeHole: { min: -1, max: 1, step: 0.005 },
  wedgeCount: { min: -8, max: 8, step: 0.05 },
  wedgeSwirl: { min: -2, max: 2, step: 0.005 },
  wedgeJuliaPower: { min: -8, max: 8, step: 0.05 },
  wedgeJuliaDist: { min: -3, max: 3, step: 0.005 },
  wedgeJuliaCount: { min: -8, max: 8, step: 0.05 },
  wedgeJuliaAngle: { min: -3.2, max: 3.2, step: 0.005 },
  augerFreq: { min: -6, max: 6, step: 0.005 },
  augerWeight: { min: -1, max: 1, step: 0.005 },
  augerSym: { min: -1, max: 1, step: 0.005 },
  augerScale: { min: -1, max: 1, step: 0.005 },
  mobiusReA: { min: -1, max: 1, step: 0.005 },
  mobiusImA: { min: -1, max: 1, step: 0.005 },
  mobiusReB: { min: -1, max: 1, step: 0.005 },
  mobiusImB: { min: -1, max: 1, step: 0.005 },
  mobiusReC: { min: -1, max: 1, step: 0.005 },
  mobiusImC: { min: -1, max: 1, step: 0.005 },
  mobiusReD: { min: -1, max: 1, step: 0.005 },
  mobiusImD: { min: -1, max: 1, step: 0.005 },
};

const PARAMETRIC_PARAM_CLASSIC: Record<VariationParamKey, number> = {
  julianPower: CLASSIC_JULIA_PARAMS.power,
  julianDist: CLASSIC_JULIA_PARAMS.dist,
  juliascopePower: CLASSIC_JULIA_PARAMS.power,
  juliascopeDist: CLASSIC_JULIA_PARAMS.dist,
  curlC1: CLASSIC_CURL_PARAMS.c1,
  curlC2: CLASSIC_CURL_PARAMS.c2,
  bipolarShift: CLASSIC_BIPOLAR_SHIFT,
  pdjA: CLASSIC_PDJ_PARAMS.a,
  pdjB: CLASSIC_PDJ_PARAMS.b,
  pdjC: CLASSIC_PDJ_PARAMS.c,
  pdjD: CLASSIC_PDJ_PARAMS.d,
  rectanglesX: CLASSIC_RECTANGLES_PARAMS.x,
  rectanglesY: CLASSIC_RECTANGLES_PARAMS.y,
  rings2Val: CLASSIC_RINGS2_VAL,
  radialBlurAngle: CLASSIC_RADIAL_BLUR_ANGLE,
  perspectiveAngle: CLASSIC_PERSPECTIVE_ANGLE,
  perspectiveDist: CLASSIC_PERSPECTIVE_DIST,
  superShapeRnd: CLASSIC_SUPER_SHAPE_PARAMS.rnd,
  superShapeM: CLASSIC_SUPER_SHAPE_PARAMS.m,
  superShapeN1: CLASSIC_SUPER_SHAPE_PARAMS.n1,
  superShapeN2: CLASSIC_SUPER_SHAPE_PARAMS.n2,
  superShapeN3: CLASSIC_SUPER_SHAPE_PARAMS.n3,
  superShapeHoles: CLASSIC_SUPER_SHAPE_PARAMS.holes,
  parabolaHeight: CLASSIC_PARABOLA_PARAMS.height,
  parabolaWidth: CLASSIC_PARABOLA_PARAMS.width,
  waves2ScaleX: CLASSIC_WAVES2_PARAMS.scaleX,
  waves2ScaleY: CLASSIC_WAVES2_PARAMS.scaleY,
  waves2FreqX: CLASSIC_WAVES2_PARAMS.freqX,
  waves2FreqY: CLASSIC_WAVES2_PARAMS.freqY,
  disc2Rot: CLASSIC_DISC2_ROT,
  disc2Twist: CLASSIC_DISC2_TWIST,
  flowerPetals: CLASSIC_FLOWER_PARAMS.petals,
  flowerHoles: CLASSIC_FLOWER_PARAMS.holes,
  blobLow: CLASSIC_BLOB_PARAMS.low,
  blobHigh: CLASSIC_BLOB_PARAMS.high,
  blobWaves: CLASSIC_BLOB_PARAMS.waves,
  ngonSides: CLASSIC_NGON_PARAMS.sides,
  ngonPower: CLASSIC_NGON_PARAMS.power,
  ngonCorners: CLASSIC_NGON_PARAMS.corners,
  ngonCircle: CLASSIC_NGON_PARAMS.circle,
  fan2X: CLASSIC_FAN2_PARAMS.x,
  fan2Y: CLASSIC_FAN2_PARAMS.y,
  pieSlices: CLASSIC_PIE_PARAMS.slices,
  pieRotation: CLASSIC_PIE_PARAMS.rotation,
  pieThickness: CLASSIC_PIE_PARAMS.thickness,
  conicEccentricity: CLASSIC_CONIC_PARAMS.eccentricity,
  conicHoles: CLASSIC_CONIC_PARAMS.holes,
  splitXSize: CLASSIC_SPLIT_PARAMS.xSize,
  splitYSize: CLASSIC_SPLIT_PARAMS.ySize,
  bent2X: CLASSIC_BENT2_PARAMS.x,
  bent2Y: CLASSIC_BENT2_PARAMS.y,
  wedgeSphAngle: CLASSIC_WEDGE_SPH_PARAMS.angle,
  wedgeSphHole: CLASSIC_WEDGE_SPH_PARAMS.hole,
  wedgeSphCount: CLASSIC_WEDGE_SPH_PARAMS.count,
  wedgeSphSwirl: CLASSIC_WEDGE_SPH_PARAMS.swirl,
  cellSize: CLASSIC_CELL_PARAMS.size,
  escherBeta: CLASSIC_ESCHER_PARAMS.beta,
  modulusX: CLASSIC_MODULUS_PARAMS.x,
  modulusY: CLASSIC_MODULUS_PARAMS.y,
  splitsX: CLASSIC_SPLITS_PARAMS.x,
  splitsY: CLASSIC_SPLITS_PARAMS.y,
  stripesSpace: CLASSIC_STRIPES_PARAMS.space,
  stripesWarp: CLASSIC_STRIPES_PARAMS.warp,
  whorlInside: CLASSIC_WHORL_PARAMS.inside,
  whorlOutside: CLASSIC_WHORL_PARAMS.outside,
  fluxSpread: CLASSIC_FLUX_PARAMS.spread,
  cpowR: CLASSIC_CPOW_PARAMS.r,
  cpowI: CLASSIC_CPOW_PARAMS.i,
  cpowPower: CLASSIC_CPOW_PARAMS.power,
  curveXAmp: CLASSIC_CURVE_PARAMS.xAmp,
  curveYAmp: CLASSIC_CURVE_PARAMS.yAmp,
  curveXLength: CLASSIC_CURVE_PARAMS.xLength,
  curveYLength: CLASSIC_CURVE_PARAMS.yLength,
  lazysusanSpace: CLASSIC_LAZYSUSAN_PARAMS.space,
  lazysusanTwist: CLASSIC_LAZYSUSAN_PARAMS.twist,
  lazysusanSpin: CLASSIC_LAZYSUSAN_PARAMS.spin,
  lazysusanX: CLASSIC_LAZYSUSAN_PARAMS.x,
  lazysusanY: CLASSIC_LAZYSUSAN_PARAMS.y,
  oscilloscopeSeparation: CLASSIC_OSCILLOSCOPE_PARAMS.separation,
  oscilloscopeFrequency: CLASSIC_OSCILLOSCOPE_PARAMS.frequency,
  oscilloscopeAmplitude: CLASSIC_OSCILLOSCOPE_PARAMS.amplitude,
  oscilloscopeDamping: CLASSIC_OSCILLOSCOPE_PARAMS.damping,
  popcorn2X: CLASSIC_POPCORN2_PARAMS.x,
  popcorn2Y: CLASSIC_POPCORN2_PARAMS.y,
  popcorn2C: CLASSIC_POPCORN2_PARAMS.c,
  separationX: CLASSIC_SEPARATION_PARAMS.x,
  separationXInside: CLASSIC_SEPARATION_PARAMS.xInside,
  separationY: CLASSIC_SEPARATION_PARAMS.y,
  separationYInside: CLASSIC_SEPARATION_PARAMS.yInside,
  wedgeAngle: CLASSIC_WEDGE_PARAMS.angle,
  wedgeHole: CLASSIC_WEDGE_PARAMS.hole,
  wedgeCount: CLASSIC_WEDGE_PARAMS.count,
  wedgeSwirl: CLASSIC_WEDGE_PARAMS.swirl,
  wedgeJuliaPower: CLASSIC_WEDGE_JULIA_PARAMS.power,
  wedgeJuliaDist: CLASSIC_WEDGE_JULIA_PARAMS.dist,
  wedgeJuliaCount: CLASSIC_WEDGE_JULIA_PARAMS.count,
  wedgeJuliaAngle: CLASSIC_WEDGE_JULIA_PARAMS.angle,
  augerFreq: CLASSIC_AUGER_PARAMS.freq,
  augerWeight: CLASSIC_AUGER_PARAMS.weight,
  augerSym: CLASSIC_AUGER_PARAMS.sym,
  augerScale: CLASSIC_AUGER_PARAMS.scale,
  mobiusReA: CLASSIC_MOBIUS_PARAMS.reA,
  mobiusImA: CLASSIC_MOBIUS_PARAMS.imA,
  mobiusReB: CLASSIC_MOBIUS_PARAMS.reB,
  mobiusImB: CLASSIC_MOBIUS_PARAMS.imB,
  mobiusReC: CLASSIC_MOBIUS_PARAMS.reC,
  mobiusImC: CLASSIC_MOBIUS_PARAMS.imC,
  mobiusReD: CLASSIC_MOBIUS_PARAMS.reD,
  mobiusImD: CLASSIC_MOBIUS_PARAMS.imD,
};

/** The surface finish's six authored fields, in row order. */
type FinishKey = keyof ResolvedSurfaceFinish;

const FINISH_FIELDS: readonly FinishKey[] = [
  "specular",
  "shininess",
  "metalness",
  "reflect",
  "transmit",
  "reflectionTint",
];

const FINISH_LABELS: Record<FinishKey, string> = {
  specular: "Specular",
  shininess: "Shininess",
  metalness: "Metalness",
  reflect: "Reflect",
  transmit: "Transmit",
  reflectionTint: "Metal tint",
};

const FINISH_TITLES: Record<FinishKey, string> = {
  specular:
    "Highlight brightness — the Blinn-Phong specular strength. Classic 0.4; past it is an overdriven highlight.",
  shininess:
    "Highlight tightness — the Blinn-Phong exponent. Higher is a smaller, sharper highlight. Classic 32.",
  metalness:
    "How much this map's surface reads as metal: its highlight takes on the surface color. Classic 0.",
  reflect:
    "How much of the surroundings the surface mirrors — the environment reflection. Classic 0.",
  transmit:
    "How much light passes through as a thin shell — the transmission. Classic 0.",
  reflectionTint:
    "How much a metal inherits the transform color. Chrome uses 0 for neutral reflections; colored Metal uses 1.",
};

/**
 * Finish slider bounds. Four of the six are the fields' own `[0, 1]`
 * authored span (`surface-finish.ts`'s resolver clamps there too, so the
 * slider never shows a number the tracer is not using). `specular` reaches
 * 2 — five times the classic highlight, already a glare — and `shininess`
 * runs `1..256` in whole steps, a spread wide enough for the broad matte
 * lobe at one end and a pinpoint at the other. STEPS MATTER HERE: every
 * classic value and every bundle value below is exactly representable on
 * its slider's step, which is what lets a drag back to classic REMOVE the
 * field (see {@link Ui.writeFinishField}) rather than leave it authored
 * one quantum off.
 */
const FINISH_RANGES: Record<
  FinishKey,
  { min: number; max: number; step: number }
> = {
  specular: { min: 0, max: 2, step: 0.01 },
  shininess: { min: 1, max: 256, step: 1 },
  metalness: { min: 0, max: 1, step: 0.01 },
  reflect: { min: 0, max: 1, step: 0.01 },
  transmit: { min: 0, max: 1, step: 0.01 },
  reflectionTint: { min: 0, max: 1, step: 0.01 },
};

/** Readout text for one finish field: whole numbers for the exponent, two
 * decimals for the four unit-ish scalars. */
function formatFinishValue(key: FinishKey, value: number): string {
  return key === "shininess" ? value.toFixed(0) : value.toFixed(2);
}

/**
 * Does `value` sit on this field's CLASSIC value, to within half a slider
 * step? Half a step is the widest tolerance that cannot confuse two
 * adjacent slider positions — and the comparison has to tolerate SOMETHING,
 * because a slider's `value` string round-trips through `Number()` and a
 * bundle's value through the persist layer's rounding, and an exact `===`
 * against `0.4` would leave a field authored at the classic value one ULP
 * off, which is not "absent" on the wire.
 */
function finishFieldIsClassic(key: FinishKey, value: number): boolean {
  return (
    Math.abs(value - CLASSIC_SURFACE_FINISH[key]) < FINISH_RANGES[key].step / 2
  );
}

/**
 * A named finish bundle — UI VOCABULARY ONLY. Picking one SETS the six
 * sliders; the document stores the six numbers and never the name, so a
 * bundle can be retuned later without repainting any saved scene (a scene
 * authored under the old tuning keeps the old numbers and simply reads as
 * Custom afterwards). "Classic" is the bundle whose values are the absent
 * state's — applying it through the per-field write rule removes every
 * field, which is how the select returns a document to byte-identity with
 * one that never authored a finish, without a special case.
 */
interface FinishBundle {
  id: string;
  label: string;
  finish: ResolvedSurfaceFinish;
  /** The bundle's optical model, when one exists — GLASS's whole point:
   * picking it materializes `Transform.optics` (the selector IS the
   * field), while its finish values are the classic set and materialize
   * nothing. Every other bundle leaves this absent, and picking one
   * CLEARS the transform's optics through the same rule that keeps no
   * bundle storing a classic-valued finish field. */
  optics?: SurfaceOptics;
}

/**
 * The bundle that names the optical model: GLASS sets `Transform.optics`
 * through the per-field write rule — its own six finish values are the
 * classic set, so picking it materializes the optics ALONE and the
 * document stays minimal (the transport replaces a glass slot's shaded
 * output, so no finish number would be read). A legacy Translucent
 * document keeps its thin-shell meaning: this bundle, not that one, is
 * what selects the dielectric model.
 */
const GLASS_BUNDLE_ID = "glass";

const FINISH_BUNDLES: readonly FinishBundle[] = [
  { id: "classic", label: "Classic", finish: CLASSIC_SURFACE_FINISH },
  {
    id: "matte",
    label: "Matte",
    finish: {
      specular: 0,
      shininess: 32,
      metalness: 0,
      reflect: 0,
      transmit: 0,
      reflectionTint: 1,
    },
  },
  {
    id: "satin",
    label: "Satin",
    finish: {
      specular: 0.25,
      shininess: 8,
      metalness: 0,
      reflect: 0.08,
      transmit: 0,
      reflectionTint: 1,
    },
  },
  {
    id: "plastic",
    label: "Plastic",
    finish: {
      specular: 0.6,
      shininess: 48,
      metalness: 0,
      reflect: 0.12,
      transmit: 0,
      reflectionTint: 1,
    },
  },
  {
    id: "metal",
    label: "Metal",
    finish: {
      specular: 0.8,
      shininess: 24,
      metalness: 1,
      reflect: 0.45,
      transmit: 0,
      reflectionTint: 1,
    },
  },
  {
    id: "chrome",
    label: "Chrome",
    finish: {
      specular: 1,
      shininess: 96,
      metalness: 1,
      reflect: 0.9,
      transmit: 0,
      reflectionTint: 0,
    },
  },
  {
    id: GLASS_BUNDLE_ID,
    label: "Glass",
    finish: CLASSIC_SURFACE_FINISH,
    optics: { model: "dielectric" },
  },
  {
    id: "translucent",
    label: "Translucent",
    finish: {
      specular: 1,
      shininess: 128,
      metalness: 0,
      reflect: 0.5,
      transmit: 0.35,
      reflectionTint: 1,
    },
  },
];

/** The select's value while the six sliders match no bundle. */
const FINISH_CUSTOM_ID = "custom";

/**
 * Which bundle, if any, these six RESOLVED values are — every field within
 * half its slider step of the bundle's (the same tolerance as
 * {@link finishFieldIsClassic}, for the same round-trip reason). Resolved
 * rather than raw on purpose: a document carrying `{specular: 0}` alone
 * resolves to Matte's six numbers exactly, and must read "Matte", not
 * "Custom", because storing classic-valued fields as ABSENCE is how the
 * write rule keeps documents minimal.
 */
/**
 * Which bundle, if any, this finish+optics working copy is — every finish
 * field within half its slider step of the bundle's (the same tolerance as
 * {@link finishFieldIsClassic}, for the same round-trip reason) AND the
 * optics model matching the bundle's ({@link opticsBundleMatches}). Both
 * halves read RESOLVED values on purpose: a document carrying
 * `{specular: 0}` alone resolves to Matte's six numbers exactly, and must
 * read "Matte", not "Custom", because storing classic-valued fields as
 * ABSENCE is how the write rule keeps documents minimal; likewise an
 * optics block is named by its model, with the scale/distortion leaves
 * free to drift.
 */
function finishBundleOf(
  finish: SurfaceFinish | undefined,
  optics?: SurfaceOptics,
): FinishBundle | null {
  const resolved = resolveSurfaceFinish(finish);
  return (
    FINISH_BUNDLES.find(
      (bundle) =>
        opticsBundleMatches(optics, bundle.optics) &&
        FINISH_FIELDS.every(
          (key) =>
            Math.abs(resolved[key] - bundle.finish[key]) <
            FINISH_RANGES[key].step / 2,
        ),
    ) ?? null
  );
}

/**
 * The list row's finish line — present only for a finish that RESOLVES away
 * from classic (the same predicate the tracers' compile gate reads), named
 * by bundle where the six numbers are one, "custom" otherwise. A finish
 * authored at the classic values by hand is real data but renders nothing
 * different, so the row says nothing — it is the frame, not the key, the
 * line describes.
 */
function finishSummary(t: Transform): string[] {
  const lines: string[] = [];
  // The optics line first — the bundle that names the model is the
  // material's headline, and a pure Glass transform's finish is the classic
  // set, so the finish line below correctly says nothing about it.
  if (t.optics) {
    const bundle = finishBundleOf(t.finish, t.optics);
    lines.push(`Optics: ${bundle?.optics ? bundle.label : "custom"}`);
  }
  if (isClassicSurfaceFinish(t.finish)) return lines;
  const bundle = finishBundleOf(t.finish, t.optics);
  lines.push(`Finish: ${bundle && !bundle.optics ? bundle.label : "custom"}`);
  return lines;
}

// --------------------------------------------------------------- the optics

/** The authored optics fields, in row order — `SurfaceOptics`'s leaves
 * under the `model` selector (the spine a bundle names). The index row
 * leads: it is the glass's defining property, and the two-glass interface
 * the per-map media render is the DIFFERENCE of two maps' indices. */
type OpticsKey = "ior" | "distortion" | "scale";

const OPTICS_FIELDS: readonly OpticsKey[] = ["ior", "distortion", "scale"];

const OPTICS_LABELS: Record<OpticsKey, string> = {
  ior: "Glass index",
  distortion: "Distortion",
  scale: "Optical scale",
};

const OPTICS_TITLES: Record<OpticsKey, string> = {
  ior: "How strongly this map's glass bends light. Two Glass maps at different indices bend where they meet; 1.45 is the default.",
  distortion:
    "Bends the view seen through the glass — the frosted look. 0 is straight transmission; the working value is about 0.08.",
  scale:
    "Tint depth against the scene's size. Higher is clearer, lower is denser; 1 is the qualified appearance. Logarithmic slider.",
};

/**
 * Optics slider bounds. `distortion` is exactly the resolver's authored
 * band (`surface-optics.ts`'s ceiling — the resolver clamps there too, so
 * the slider never shows a number the transport is not using) at the same
 * 0.01 step the finish scalars ride, which puts 0 (straight) and the
 * distortion study's working value in easy reach. `scale` runs the
 * resolver's whole `[0.01, 100]` band on the logarithmic position grid
 * below — same "STEPS MATTER" rule as FINISH_RANGES: the default 1 is an
 * exact grid point, so dragging back to it REMOVES the field. `ior` runs
 * the resolver's own `[1.01, 3]` band linearly at the 0.01 step — the
 * default 1.45 is an exact step point (floor + 44 steps), so dragging back
 * to it removes the field the same way. Every band is the resolver's own;
 * the slider never offers a value the resolver would refuse or clamp.
 */
const OPTICS_RANGES: Record<
  OpticsKey,
  { min: number; max: number; step: number }
> = {
  ior: {
    min: SURFACE_OPTICS_IOR_FLOOR,
    max: SURFACE_OPTICS_IOR_CEILING,
    step: 0.01,
  },
  distortion: {
    min: 0,
    max: SURFACE_OPTICS_DISTORTION_CEILING,
    step: 0.01,
  },
  scale: {
    min: SURFACE_OPTICS_SCALE_FLOOR,
    max: SURFACE_OPTICS_SCALE_CEILING,
    step: 0.01,
  },
};

/** Each optics field's CLASSIC (absent-state) value — the number a drag
 * back to removes the field for. The index's is the qualified default
 * `DIELECTRIC_IOR`, distortion's the straight 0, scale's the default 1. */
const OPTICS_CLASSIC: Record<OpticsKey, number> = {
  ior: DIELECTRIC_IOR,
  distortion: 0,
  scale: 1,
};

/**
 * The optical-scale slider's position grid, in scale units — the pattern
 * scale grid's construction one band over: a geometric sequence from the
 * resolver's floor (0.01) to its ceiling (100) with the default 1 landing
 * EXACTLY on the middle position (0.01 · 10000^(k/52) hits 1 at k = 26,
 * since the band spans four decades and 10000^0.5 = 100). Every position is
 * exactly representable, and a value dragged back to the default is an
 * EXACT grid point — the finish fields' "back to classic removes the field"
 * discipline, at logarithmic resolution. Out-of-band positions would show
 * numbers the resolver clamps, so the grid spans exactly the band.
 */
const OPTICS_SCALE_GRID: readonly number[] = Array.from(
  { length: 53 },
  (_, k) =>
    SURFACE_OPTICS_SCALE_FLOOR *
    (SURFACE_OPTICS_SCALE_CEILING / SURFACE_OPTICS_SCALE_FLOOR) ** (k / 52),
);

/** The scale slider's position for a scale value — the nearest grid
 * position, in decades, since the grid is log-spaced. Hostile
 * out-of-domain input clamps into the grid's own span first. */
function opticsScaleToSlider(scale: number): number {
  if (!Number.isFinite(scale)) return 26;
  const clamped = Math.max(
    OPTICS_SCALE_GRID[0],
    Math.min(OPTICS_SCALE_GRID[OPTICS_SCALE_GRID.length - 1], scale),
  );
  const decade = (s: number): number => Math.log10(s / OPTICS_SCALE_GRID[0]);
  const target = decade(clamped);
  let best = 0;
  let bestDistance = Infinity;
  for (let i = 0; i < OPTICS_SCALE_GRID.length; i++) {
    const distance = Math.abs(decade(OPTICS_SCALE_GRID[i]) - target);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = i;
    }
  }
  return best;
}

/** The scale value at a slider position — the grid itself. */
function opticsScaleFromSlider(position: number): number {
  const index = Math.max(
    0,
    Math.min(OPTICS_SCALE_GRID.length - 1, Math.round(position)),
  );
  return OPTICS_SCALE_GRID[index];
}

/** Readout text for one optics field: two decimals for all three — scale's
 * decades are coarse enough that two decimals separate adjacent grid
 * points across the whole band, and the index band is as wide as a slider
 * step on that resolution. */
function formatOpticsValue(key: OpticsKey, value: number): string {
  return value.toFixed(2);
}

/**
 * Does `value` sit on this optics field's CLASSIC value, to within half its
 * slider step? The finish fields' {@link finishFieldIsClassic} tolerance
 * rule, one material sibling over — the comparison has to tolerate
 * SOMETHING because a slider's `value` string round-trips through
 * `Number()` and a persisted value through the persist layer's rounding,
 * and an exact `===` against 1 would leave a field authored at the default
 * one ULP off, which is not "absent" on the wire.
 */
function opticsFieldIsClassic(key: OpticsKey, value: number): boolean {
  return Math.abs(value - OPTICS_CLASSIC[key]) < OPTICS_RANGES[key].step / 2;
}

/** Does the transform's optics working copy carry exactly the model a
 * bundle names? The model is the bundle's spine — the scale/distortion
 * leaves may drift (the pattern family's own rule), and the bundle select
 * keeps naming the bundle while they do. */
function opticsBundleMatches(
  optics: SurfaceOptics | undefined,
  bundle: SurfaceOptics | undefined,
): boolean {
  return (optics?.model ?? undefined) === (bundle?.model ?? undefined);
}

// ------------------------------------------------------------- the pattern

/** The family select's value while the transform authors no pattern. */
const PATTERN_FAMILY_NONE = "none";

const PATTERN_KIND_LABELS: Record<SurfacePatternKind, string> = {
  wood: "Wood",
  marble: "Marble",
  strata: "Strata",
};

const PATTERN_AXIS_LABELS: Record<SurfacePatternAxis, string> = {
  x: "X",
  y: "Y",
  z: "Z",
};

/** Strength slider bounds — the resolver's own `[0, 1]` authored span
 * (surface-pattern.ts clamps there too, so the slider never shows a number
 * the tracer is not using). The 0.01 step sits on the wire's 0.0001
 * strength quantum grid (surface-material-wire.ts's
 * SURFACE_PATTERN_WIRE_STRENGTH_QUANTUM) and makes the default 1 exactly
 * representable — the same "STEPS MATTER" rule FINISH_RANGES documents. */
const PATTERN_STRENGTH_MIN = 0;
const PATTERN_STRENGTH_MAX = 1;
const PATTERN_STRENGTH_STEP = 0.01;
/** Half a strength slider step — the finish's {@link finishFieldIsClassic}
 * tolerance, for the same round-trip reason. */
const PATTERN_STRENGTH_TOLERANCE = PATTERN_STRENGTH_STEP / 2;

/**
 * The scale slider's position grid, in scale units. A logarithmic slider
 * CANNOT be uniform and still land on the accepted prototype defaults — 3,
 * 1.35 and 2.6 (surface-pattern.ts's {@link PATTERN_DEFAULT_SCALE}, the exact
 * values the verifiers author) are not commensurable on any uniform log
 * grid — so the grid is the uniform log2 sequence `0.5 · 2^(k/16)` over the
 * resolver's whole `[0.5, 32]` span (surface-pattern.ts's
 * SURFACE_PATTERN_SCALE_MIN/MAX) with each default REPLACING the grid point
 * nearest it (all three sit within 0.4% of one, so the replacement is
 * imperceptible and the grid stays monotonically sorted). Every position is
 * therefore exactly representable, and a value's returned-to default is an
 * EXACT grid point — the fold radii' own "back to the classic value removes
 * the field" discipline, at log resolution.
 */
const PATTERN_SCALE_GRID: readonly number[] = (() => {
  const grid = Array.from({ length: 97 }, (_, k) => 0.5 * 2 ** (k / 16));
  const oct = (scale: number): number => Math.log2(scale / 0.5);
  for (const defaultScale of Object.values(PATTERN_DEFAULT_SCALE)) {
    let nearest = 0;
    for (let i = 1; i < grid.length; i++) {
      if (
        Math.abs(oct(grid[i]) - oct(defaultScale)) <
        Math.abs(oct(grid[nearest]) - oct(defaultScale))
      ) {
        nearest = i;
      }
    }
    grid[nearest] = defaultScale;
  }
  return grid;
})();

/** The scale slider's position for a scale value — the nearest grid
 * position, in octaves (log2), since the grid is log-spaced. Hostile
 * out-of-domain input clamps into the grid's own span first. */
function patternScaleToSlider(scale: number): number {
  if (!Number.isFinite(scale)) return 0;
  const clamped = Math.max(
    PATTERN_SCALE_GRID[0],
    Math.min(PATTERN_SCALE_GRID[PATTERN_SCALE_GRID.length - 1], scale),
  );
  const oct = (s: number): number => Math.log2(s / 0.5);
  const target = oct(clamped);
  let best = 0;
  let bestDistance = Infinity;
  for (let i = 0; i < PATTERN_SCALE_GRID.length; i++) {
    const distance = Math.abs(oct(PATTERN_SCALE_GRID[i]) - target);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = i;
    }
  }
  return best;
}

/** The scale value at a slider position — the grid itself. */
function patternScaleFromSlider(position: number): number {
  const index = Math.max(
    0,
    Math.min(PATTERN_SCALE_GRID.length - 1, Math.round(position)),
  );
  return PATTERN_SCALE_GRID[index];
}

/** Half a slider step, in octaves, around a family's default scale — the
 * scale analogue of {@link finishFieldIsClassic}'s half-step tolerance
 * (the grid's octave spacing varies because the defaults displaced their
 * nearest grid points, so the tolerance is read off the grid rather than
 * assumed constant). */
function patternScaleToleranceOctaves(kind: SurfacePatternKind): number {
  const oct = (s: number): number => Math.log2(s / 0.5);
  const index = PATTERN_SCALE_GRID.indexOf(PATTERN_DEFAULT_SCALE[kind]);
  if (index < 0) return 0;
  const left =
    index > 0
      ? oct(PATTERN_SCALE_GRID[index]) - oct(PATTERN_SCALE_GRID[index - 1])
      : Infinity;
  const right =
    index < PATTERN_SCALE_GRID.length - 1
      ? oct(PATTERN_SCALE_GRID[index + 1]) - oct(PATTERN_SCALE_GRID[index])
      : Infinity;
  return Math.min(left, right) / 2;
}

/** Is `scale` this family's default, within half a slider step? */
function patternScaleIsDefault(
  scale: number,
  kind: SurfacePatternKind,
): boolean {
  if (!Number.isFinite(scale)) return false;
  return (
    Math.abs(Math.log2(scale / PATTERN_DEFAULT_SCALE[kind])) <=
    patternScaleToleranceOctaves(kind)
  );
}

/** The material menu's value while the current finish+pattern is the
 * all-clear state (classic finish, no pattern) — and what picking it
 * restores. */
const MATERIAL_NONE_ID = "none";

/** The material menu's value while the current finish+pattern matches no
 * starting point — a disabled option, so it can be shown but never picked. */
const MATERIAL_CUSTOM_ID = "custom";

/**
 * A material starting point — UI VOCABULARY ONLY, the pattern sibling of a
 * finish bundle. Picking one SETS the finish fields and the pattern
 * (family + axis + scale + strength); the document stores the numbers and
 * never the name, so a starting point can be retuned later without
 * repainting any saved scene (a scene authored under the old tuning keeps
 * the old numbers and simply reads as Custom afterwards). DISTINCT FROM THE
 * PATTERN FAMILY: "Strata the material" pairs the strata family with a
 * matte finish, and a preset is the only place the two are tied — once
 * picked, any family can pair with any finish, and a pair that is nobody's
 * preset reads Custom in this menu while the family menu still names it.
 */
interface MaterialPreset {
  id: string;
  label: string;
  /** The lighting finish this material starts from — each is one of the
   * Finish group's own named bundles (the lookup keeps the two tables from
   * drifting), so picking a material also reads that bundle in the bundle
   * menu. */
  finish: ResolvedSurfaceFinish;
  /** The pattern this material starts from — each family at its own
   * defaults (axis y, the family's default scale, strength 1), so the
   * stored surfacePattern is exactly `{kind, axis}`. */
  pattern: ResolvedSurfacePattern;
}

/** Look a finish bundle up by id, for the material presets below. */
function finishBundleValue(id: string): ResolvedSurfaceFinish {
  const bundle = FINISH_BUNDLES.find((entry) => entry.id === id);
  if (!bundle) throw new Error(`Unknown finish bundle ${id}`);
  return bundle.finish;
}

/** The three material starting points, in menu order. */
const MATERIAL_PRESETS: readonly MaterialPreset[] = [
  {
    id: "wood",
    label: "Wood",
    finish: finishBundleValue("satin"),
    pattern: {
      kind: "wood",
      axis: SURFACE_PATTERN_DEFAULT_AXIS,
      scale: PATTERN_DEFAULT_SCALE.wood,
      strength: SURFACE_PATTERN_DEFAULT_STRENGTH,
    },
  },
  {
    id: "marble",
    label: "Marble",
    finish: finishBundleValue("plastic"),
    pattern: {
      kind: "marble",
      axis: SURFACE_PATTERN_DEFAULT_AXIS,
      scale: PATTERN_DEFAULT_SCALE.marble,
      strength: SURFACE_PATTERN_DEFAULT_STRENGTH,
    },
  },
  {
    id: "strata",
    label: "Strata",
    finish: finishBundleValue("matte"),
    pattern: {
      kind: "strata",
      axis: SURFACE_PATTERN_DEFAULT_AXIS,
      scale: PATTERN_DEFAULT_SCALE.strata,
      strength: SURFACE_PATTERN_DEFAULT_STRENGTH,
    },
  },
];

/** The all-clear pseudo-preset: classic finish and no pattern. A material
 * preset match returns it rather than `null`, so a caller cannot confuse
 * "nothing is authored" (the menu reads its pickable "None") with
 * "something is authored but it is nobody's preset" (the disabled
 * "Custom"). */
const MATERIAL_NONE: MaterialPreset = {
  id: MATERIAL_NONE_ID,
  label: "None",
  finish: CLASSIC_SURFACE_FINISH,
  pattern: {
    kind: "none",
    axis: SURFACE_PATTERN_DEFAULT_AXIS,
    scale: 1,
    strength: 0,
  },
};

/**
 * Which material starting point, if any, these RESOLVED finish+pattern
 * values are — the finish's {@link finishBundleOf} tolerance on both sides:
 * every finish field within half its slider step of the preset's, the
 * family and axis exact, and the scale/strength within half their slider
 * step of the family defaults (the presets are the families at their own
 * defaults). The all-clear state (classic finish, no pattern) returns the
 * "None" pseudo-preset — the menu's pickable clear option — and `null` is
 * the disabled "Custom" everywhere else. Resolved rather than raw on
 * purpose, exactly like {@link finishBundleOf}: a sparse
 * `{kind: "wood", axis: "y"}` IS the wood preset's pattern, and must read
 * "Wood", not "Custom".
 */
function materialPresetOf(
  finish: SurfaceFinish | undefined,
  pattern: SurfacePattern | undefined,
): MaterialPreset | null {
  const resolvedFinish = resolveSurfaceFinish(finish);
  const resolvedPattern = resolveSurfacePattern(pattern);
  if (
    isClassicSurfaceFinish(resolvedFinish) &&
    resolvedPattern.kind === "none"
  ) {
    return MATERIAL_NONE;
  }
  return (
    MATERIAL_PRESETS.find(
      (preset) =>
        FINISH_FIELDS.every(
          (key) =>
            Math.abs(resolvedFinish[key] - preset.finish[key]) <
            FINISH_RANGES[key].step / 2,
        ) &&
        preset.pattern.kind === resolvedPattern.kind &&
        preset.pattern.axis === resolvedPattern.axis &&
        // The equality above guarantees a real family by the time this
        // runs (no preset is kind none), so the cast only satisfies TS.
        patternScaleIsDefault(
          resolvedPattern.scale,
          preset.pattern.kind as SurfacePatternKind,
        ) &&
        Math.abs(resolvedPattern.strength - preset.pattern.strength) <=
          PATTERN_STRENGTH_TOLERANCE,
    ) ?? null
  );
}

/**
 * The list row's pattern line — present only for a pattern that RESOLVES to
 * a family (the predicate the tracers' compile gate reads), named by the
 * family where the pattern sits at the family's OWN defaults (axis y, the
 * family's default scale, strength 1 — the exact state a material starting
 * point or a fresh family pick produces) and "custom" once any of them is
 * tuned away — the finish row's named-vs-custom shape one feature over. A
 * pattern whose family is tuned is still the family on screen; the row
 * says "custom" because it is no longer any starting point's numbers.
 */
function patternSummary(t: Transform): string[] {
  const resolved = resolveSurfacePattern(t.surfacePattern);
  if (resolved.kind === "none") return [];
  const atDefaults =
    resolved.axis === SURFACE_PATTERN_DEFAULT_AXIS &&
    patternScaleIsDefault(resolved.scale, resolved.kind) &&
    Math.abs(resolved.strength - SURFACE_PATTERN_DEFAULT_STRENGTH) <=
      PATTERN_STRENGTH_TOLERANCE;
  return atDefaults
    ? [`Pattern: ${PATTERN_KIND_LABELS[resolved.kind]}`]
    : ["Pattern: custom"];
}

/** The forward-orbit routes — the escape-time chain in either dimension and
 * the Mandelbulb — which shade the WHOLE object with ONE finish, the first
 * active transform's (main.ts's `escapeSlotFinish`, the kernels'
 * `firstChoice` 0). Every other route shades each hit by the slot that
 * produced it, so every transform's finish reaches the frame. */
function routeShadesHeadOnly(kind: SurfaceRouteKind | null): boolean {
  return (
    kind === "escape" ||
    kind === "bulb" ||
    kind === "escape4" ||
    kind === "finiteSolid" ||
    kind === "finiteSolid4"
  );
}

const FINISH_APPLICABILITY_NOTE_ID = "finishApplicabilityNote";
const PATTERN_APPLICABILITY_NOTE_ID = "patternApplicabilityNote";

/** The HEAD transform of a forward-orbit session — the first with a
 * positive weight, clamped at 0 exactly as main.ts's `escapeSlotFinish` and
 * `escapeSlotColor` clamp it, so the panel disables the rows that session
 * would ignore and no others. */
function forwardHeadIndex(transforms: readonly Transform[]): number {
  return Math.max(
    0,
    transforms.findIndex((t) => (t.weight ?? 1) > 0),
  );
}

/**
 * Display names for variation types whose identifier does not title-case into
 * readable English. Only types that need it appear here; everything else
 * falls through to {@link variationLabel}'s title-case, which is why the
 * existing names are untouched.
 */
const VARIATION_LABELS: Partial<Record<VariationType, string>> = {
  qsquare: "Quaternion square",
  bulb: "Mandelbulb power 8",
  pdj: "PDJ",
  gaussian_blur: "Gaussian blur",
  rings2: "Rings 2",
  radial_blur: "Radial blur",
  super_shape: "Super shape",
  waves2: "Waves 2",
  disc2: "Disc 2",
  secant2: "Secant 2",
  fan2: "Fan 2",
  pre_blur: "Pre blur",
  ngon: "N-gon",
  bent2: "Bent 2",
  wedge_sph: "Wedge sph",
  // flam3 batch 7: "Cos" alone would read as flam3's older `cosine` warp.
  exp: "Complex exp",
  log: "Complex log",
  sin: "Complex sin",
  cos: "Complex cos",
  tan: "Complex tan",
  sec: "Complex sec",
  csc: "Complex csc",
  cot: "Complex cot",
  sinh: "Complex sinh",
  cosh: "Complex cosh",
  tanh: "Complex tanh",
  sech: "Complex sech",
  csch: "Complex csch",
  coth: "Complex coth",
  polar2: "Polar 2",
};

/** Title-case a variation type for display, e.g. "handkerchief" → "Handkerchief". */
function variationLabel(type: VariationType): string {
  return VARIATION_LABELS[type] ?? type.charAt(0).toUpperCase() + type.slice(1);
}

/**
 * Structural equality for a variation list, so the editor only rebuilds on
 * real change.
 *
 * It compares EVERY persisted field, not only the ones the rows render. The
 * fold's three lengths have no row of their own, but this predicate
 * also decides whether the editor's WORKING COPY is refreshed from the
 * document — and the working copy is what the next slider drag emits back. A
 * comparison that ignored them would let a morph, an undo or a timeline leg
 * change a radius under a stable selection, leave the working copy holding
 * the old one, and silently revert the author's value on the next unrelated
 * edit.
 */
function variationsEqual(
  a: Variation[],
  b: Variation[],
  ignoreWeight = false,
): boolean {
  return (
    a.length === b.length &&
    a.every(
      (v, i) =>
        v.type === b[i].type &&
        (ignoreWeight || v.weight === b[i].weight) &&
        v.minRadius === b[i].minRadius &&
        v.fixedRadius === b[i].fixedRadius &&
        v.boxLimit === b[i].boxLimit &&
        v.julianPower === b[i].julianPower &&
        v.julianDist === b[i].julianDist &&
        v.juliascopePower === b[i].juliascopePower &&
        v.juliascopeDist === b[i].juliascopeDist &&
        v.curlC1 === b[i].curlC1 &&
        v.curlC2 === b[i].curlC2 &&
        v.bipolarShift === b[i].bipolarShift &&
        v.pdjA === b[i].pdjA &&
        v.pdjB === b[i].pdjB &&
        v.pdjC === b[i].pdjC &&
        v.pdjD === b[i].pdjD &&
        v.rectanglesX === b[i].rectanglesX &&
        v.rectanglesY === b[i].rectanglesY &&
        v.rings2Val === b[i].rings2Val &&
        v.radialBlurAngle === b[i].radialBlurAngle &&
        v.perspectiveAngle === b[i].perspectiveAngle &&
        v.perspectiveDist === b[i].perspectiveDist &&
        v.superShapeRnd === b[i].superShapeRnd &&
        v.superShapeM === b[i].superShapeM &&
        v.superShapeN1 === b[i].superShapeN1 &&
        v.superShapeN2 === b[i].superShapeN2 &&
        v.superShapeN3 === b[i].superShapeN3 &&
        v.superShapeHoles === b[i].superShapeHoles &&
        v.parabolaHeight === b[i].parabolaHeight &&
        v.parabolaWidth === b[i].parabolaWidth &&
        v.waves2ScaleX === b[i].waves2ScaleX &&
        v.waves2ScaleY === b[i].waves2ScaleY &&
        v.waves2FreqX === b[i].waves2FreqX &&
        v.waves2FreqY === b[i].waves2FreqY &&
        v.disc2Rot === b[i].disc2Rot &&
        v.disc2Twist === b[i].disc2Twist &&
        v.flowerPetals === b[i].flowerPetals &&
        v.flowerHoles === b[i].flowerHoles &&
        v.blobLow === b[i].blobLow &&
        v.blobHigh === b[i].blobHigh &&
        v.blobWaves === b[i].blobWaves &&
        v.ngonSides === b[i].ngonSides &&
        v.ngonPower === b[i].ngonPower &&
        v.ngonCorners === b[i].ngonCorners &&
        v.ngonCircle === b[i].ngonCircle &&
        v.fan2X === b[i].fan2X &&
        v.fan2Y === b[i].fan2Y &&
        v.pieSlices === b[i].pieSlices &&
        v.pieRotation === b[i].pieRotation &&
        v.pieThickness === b[i].pieThickness &&
        v.conicEccentricity === b[i].conicEccentricity &&
        v.conicHoles === b[i].conicHoles &&
        v.splitXSize === b[i].splitXSize &&
        v.splitYSize === b[i].splitYSize &&
        v.bent2X === b[i].bent2X &&
        v.bent2Y === b[i].bent2Y &&
        v.wedgeSphAngle === b[i].wedgeSphAngle &&
        v.wedgeSphHole === b[i].wedgeSphHole &&
        v.wedgeSphCount === b[i].wedgeSphCount &&
        v.wedgeSphSwirl === b[i].wedgeSphSwirl &&
        v.cellSize === b[i].cellSize &&
        v.escherBeta === b[i].escherBeta &&
        v.modulusX === b[i].modulusX &&
        v.modulusY === b[i].modulusY &&
        v.splitsX === b[i].splitsX &&
        v.splitsY === b[i].splitsY &&
        v.stripesSpace === b[i].stripesSpace &&
        v.stripesWarp === b[i].stripesWarp &&
        v.whorlInside === b[i].whorlInside &&
        v.whorlOutside === b[i].whorlOutside &&
        v.fluxSpread === b[i].fluxSpread &&
        v.cpowR === b[i].cpowR &&
        v.cpowI === b[i].cpowI &&
        v.cpowPower === b[i].cpowPower &&
        v.curveXAmp === b[i].curveXAmp &&
        v.curveYAmp === b[i].curveYAmp &&
        v.curveXLength === b[i].curveXLength &&
        v.curveYLength === b[i].curveYLength &&
        v.lazysusanSpace === b[i].lazysusanSpace &&
        v.lazysusanTwist === b[i].lazysusanTwist &&
        v.lazysusanSpin === b[i].lazysusanSpin &&
        v.lazysusanX === b[i].lazysusanX &&
        v.lazysusanY === b[i].lazysusanY &&
        v.oscilloscopeSeparation === b[i].oscilloscopeSeparation &&
        v.oscilloscopeFrequency === b[i].oscilloscopeFrequency &&
        v.oscilloscopeAmplitude === b[i].oscilloscopeAmplitude &&
        v.oscilloscopeDamping === b[i].oscilloscopeDamping &&
        v.popcorn2X === b[i].popcorn2X &&
        v.popcorn2Y === b[i].popcorn2Y &&
        v.popcorn2C === b[i].popcorn2C &&
        v.separationX === b[i].separationX &&
        v.separationXInside === b[i].separationXInside &&
        v.separationY === b[i].separationY &&
        v.separationYInside === b[i].separationYInside &&
        v.wedgeAngle === b[i].wedgeAngle &&
        v.wedgeHole === b[i].wedgeHole &&
        v.wedgeCount === b[i].wedgeCount &&
        v.wedgeSwirl === b[i].wedgeSwirl &&
        v.wedgeJuliaPower === b[i].wedgeJuliaPower &&
        v.wedgeJuliaDist === b[i].wedgeJuliaDist &&
        v.wedgeJuliaCount === b[i].wedgeJuliaCount &&
        v.wedgeJuliaAngle === b[i].wedgeJuliaAngle &&
        v.augerFreq === b[i].augerFreq &&
        v.augerWeight === b[i].augerWeight &&
        v.augerSym === b[i].augerSym &&
        v.augerScale === b[i].augerScale &&
        v.mobiusReA === b[i].mobiusReA &&
        v.mobiusImA === b[i].mobiusImA &&
        v.mobiusReB === b[i].mobiusReB &&
        v.mobiusImB === b[i].mobiusImB &&
        v.mobiusReC === b[i].mobiusReC &&
        v.mobiusImC === b[i].mobiusImC &&
        v.mobiusReD === b[i].mobiusReD &&
        v.mobiusImD === b[i].mobiusImD,
    )
  );
}

/** One "Var: …" line naming a transform's active variations, for the list row. */
function variationSummary(t: Transform): string[] {
  const active = (t.variations ?? []).filter((v) => v.weight !== 0);
  if (active.length === 0) return [];
  return [`Var: ${active.map((v) => v.type).join(", ")}`];
}

type EmitterSelectValue = "" | BundledEmitterKind | "custom" | "authored";

const AUTHORED_SHAPE_LABELS: Record<AuthoredShapeKind, string> = {
  sphere: "Sphere",
  box: "Box",
  torus: "Torus",
  capsule: "Capsule",
  gear: "Gear",
};

/** Resolve a document emitter to the editor's built-in or analytic-composer
 * vocabulary. `authored` preserves meshes and unsamplable imported specs
 * without pretending the composer can reproduce them. */
function emitterSelectValue(
  emitter: ShapeSpec | undefined,
): EmitterSelectValue {
  if (!emitter) return "";
  return (
    bundledEmitterForShape(emitter)?.kind ??
    (authoredShapeComposerDraft(emitter, "emitter") ? "custom" : "authored")
  );
}

/** One concise shape line for a transform-list row. */
function emitterSummary(t: Transform): string[] {
  if (!t.emitter) return [];
  const bundled = bundledEmitterForShape(t.emitter);
  const draft = authoredShapeComposerDraft(t.emitter, "emitter");
  const capabilities = analyzeAuthoredShapeCapabilities(t.emitter);
  return [
    `Shape: ${bundled?.label ?? (draft ? (draft.parts.length === 1 ? `Custom ${AUTHORED_SHAPE_LABELS[draft.parts[0].primitive.kind]}` : `Custom · ${draft.parts.length} parts`) : capabilities.modes.emitter.eligible ? "Authored" : capabilities.modes.trap.eligible ? "Authored (Surface only)" : "Authored (unsupported)")}`,
  ];
}

/**
 * The list row's structural-color lines — one per field this map
 * actually AUTHORS (`Transform.colorIndex` / `Transform.colorSpeed`), none for
 * the overwhelmingly common map that authors neither.
 *
 * Presence alone is the test, where the weight line above also excludes the
 * default value: an absent color field's default is not a constant but is
 * DERIVED (`chaos-game.ts`'s `derivedColorIndex` spreads the map by its
 * position in the system), so there is no fixed value to compare against —
 * and an authored index that happens to equal today's derived slot is still
 * authored, pinning that slot against a later add/remove that would move it.
 */
function colorSummary(t: Transform): string[] {
  const lines: string[] = [];
  if (t.colorIndex !== undefined) {
    lines.push(`Color: ${t.colorIndex.toFixed(2)}`);
  }
  if (t.colorSpeed !== undefined) {
    lines.push(`Color speed: ${t.colorSpeed.toFixed(2)}`);
  }
  // Opacity's absent default IS a constant (1), and the document never
  // stores it, so presence is the test here too.
  if (t.opacity !== undefined) {
    lines.push(`Opacity: ${t.opacity.toFixed(2)}`);
  }
  return lines;
}

/** The list row's scale line: one number while uniform, the full triple
 * once any axis differs — an anisotropic or mirrored scale would
 * otherwise masquerade as a plain uniform contraction. */
function scaleSummary(scale: Vec3): string {
  const [x, y, z] = scale;
  if (x === y && y === z) return x.toFixed(2);
  return `[${scale.map((v) => v.toFixed(2)).join(", ")}]`;
}

/** A Xaos leak dial's readout: a percentage, one decimal only where the
 * whole-percent rounding would hide it (so the fern|sponge presets' own
 * 1% leak reads as "1%", not "1.0%", while a 0.3% hand-tune still shows). */
function formatXaosLeak(value: number): string {
  const pct = value * 100;
  const rounded = Math.round(pct * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1)}%`;
}

/**
 * The human-readable name for a palette id, read from the panel `<select>`
 * that picked it — index.html's option labels are the app's single source of
 * palette display names (ui.test.ts pins the option values to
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

interface AxisControl {
  slider: HTMLInputElement;
  readout: HTMLElement;
  numeric: RangeNumberControl;
}

/** Convenience spans may widen to an authored value. Coupled radius edits
 * can shrink Scale below the guide-box span or grow a variation above it. */
function syncLinearEditorValue(
  control: AxisControl,
  value: number,
  bounds: { min: number; max: number; step: number },
): void {
  const min = Math.min(bounds.min, value);
  const max = Math.max(bounds.max, value);
  control.slider.min = String(min);
  control.slider.max = String(max);
  control.numeric.setBounds({ min, max, step: bounds.step });
  control.numeric.setValue(value);
}

/**
 * Live handles into the collapsed "4D" group's eight rows — one per
 * {@link WExtension} field, since unlike the plain Vec3 channels each
 * binds to an independently-optional field rather than a shared indexed
 * array. Rotation/Shear W hold their XW/YW/ZW rows in that order.
 */
interface FourDControls {
  positionW: AxisControl;
  scaleW: AxisControl;
  /** Explain why an automatic value cannot be authored explicitly. */
  scaleWNote: HTMLElement;
  /** The Scale W group's mirror toggle: pressed ⇔ the explicit `w.scale`
   * is negative. Never pressed while auto — the derived mean is always
   * positive. */
  mirrorW: HTMLButtonElement;
  rotationW: AxisControl[];
  shearW: AxisControl[];
  /** The post's w-plane rows (`WExtension.post`), the same four channels
   * one stage later: Position W, Scale W (+ its mirror), Rotation and
   * Shear XW/YW/ZW. Scale W reads 1 while absent, the post's identity. */
  post: {
    positionW: AxisControl;
    scaleW: AxisControl;
    mirrorW: HTMLButtonElement;
    rotationW: AxisControl[];
    shearW: AxisControl[];
  };
}

/**
 * Live handles into the "Post" group: the post-affine's
 * Position/Rotation/Scale/Shear rows (the pre-affine's channels, decomposed
 * by `affine.ts`'s `decomposeAffine`), its Scale mirror toggles, the
 * identity reset and the applicability note.
 *
 * Panel IA record (docs/panel-ia.md): Scene / Look. Consumers: every
 * renderer (Points, Flame, Solid, Surface IFS/escape) in 3D and on every 4D
 * route through the w-identity lift; shape-emitter steps skip it.
 * Lifetime: document (`Transform.post`). Edit behavior: live, exactly as
 * the pre-affine rows beside it.
 */
interface PostControls {
  channels: Record<Channel, AxisControl[]>;
  mirror: HTMLButtonElement[];
  reset: HTMLButtonElement;
  note: HTMLElement;
}

/** The automatic scale may follow XYZ above the explicit W wire domain. */
function canAuthorScaleW(value: number): boolean {
  return Math.abs(value) <= MAX_W_SCALE;
}

/**
 * Live handles into the "Color" group's two rows, plus the fallback
 * the Index row displays while the transform authors none.
 */
interface ColorControls {
  /** The palette-slot row — `Transform.colorIndex`. */
  index: AxisControl;
  /** The blend-fraction row — `Transform.colorSpeed`. */
  speed: AxisControl;
  /** The plot-opacity row — `Transform.opacity` — or `null` for the final
   * transform, whose flam3 opacity means something else (see
   * `flame-file.ts`) and which this document does not carry. */
  opacity: AxisControl | null;
  /**
   * What the Index row shows while `colorIndex` is absent: `chaos-game.ts`'s
   * {@link derivedColorIndex} for this map's slot in the system. Re-resolved
   * on every sync rather than fixed at build time, because it depends on how
   * many maps the SYSTEM has — an add or remove moves it without the
   * selection moving. (Speed's fallback is the constant
   * {@link DEFAULT_COLOR_SPEED}, so it needs no such slot here.) For the
   * final transform it is `resolveFinalColor`'s fixed absent index.
   */
  derivedIndex: number;
}

/**
 * Live handles into the "Finish" group: the material starting-point menu,
 * the bundle select, the six rows, and the stable applicability disclosure.
 */
interface FinishControls {
  /** The `<details>` group itself — the disclosure dims it as a whole. */
  group: HTMLElement;
  /** The material starting-point select: a material preset id,
   * {@link MATERIAL_NONE_ID} for the all-clear state, or
   * {@link MATERIAL_CUSTOM_ID} (a disabled option, so it can be shown but
   * never picked). */
  material: HTMLSelectElement;
  /** The named-bundle select: a bundle id, or {@link FINISH_CUSTOM_ID}
   * (a disabled option, so it can be shown but never picked). */
  bundle: HTMLSelectElement;
  rows: Record<FinishKey, AxisControl>;
  /** The optics rows (glass index, distortion, optical scale) — dormant
   * until the transform authors an optics model, like the pattern rows
   * under a None family. */
  opticsRows: Record<OpticsKey, AxisControl>;
  /** Adjacent reason for any Surface refusal affecting this map's finish. */
  note: HTMLElement;
  /** The scene-directed transmission note beside the optics rows — the
   * boundary as THIS document sits on it, rewritten by
   * {@link applyMaterialDisclosure} on every eligibility refresh. */
  opticsNote: HTMLElement;
}

/**
 * Live handles into the "Pattern" group: the family and axis selects, the
 * scale/strength rows, and the applicability disclosure — the Finish group's
 * shape one feature over.
 */
interface PatternControls {
  /** The `<details>` group itself — the disclosure dims it as a whole. */
  group: HTMLElement;
  /** The family select: {@link PATTERN_FAMILY_NONE}, or a family id. */
  family: HTMLSelectElement;
  /** The axis select: `x`, `y` or `z`. */
  axis: HTMLSelectElement;
  /** The logarithmic scale row (periods across one normalized
   * object-space unit). */
  scale: AxisControl;
  /** The strength row (patterned-albedo blend, `0..1`). */
  strength: AxisControl;
  /** Adjacent reason for any Surface refusal affecting this map's pattern. */
  note: HTMLElement;
}

/** One toggle in a {@link Ui.buildMirrorRow} "Mirror" row. */
interface MirrorToggleSpec {
  /** Button text, e.g. "X" or "W". */
  label: string;
  /** Accessible name, e.g. "Mirror Scale X" / "Mirror Scale W". */
  ariaLabel: string;
  /** Initial pressed state: whether the component is currently negative. */
  pressed: boolean;
  onToggle: () => void;
}

/** Live handles into a built editor so external edits can re-sync the sliders. */
interface EditorState {
  /** What the editor edits: a transform index or the final transform. */
  target: number | "final";
  geometry: {
    position: Vec3;
    rotation: Vec3;
    scale: Vec3;
    shear: Vec3;
    weight: number;
    /** Working copy of the transform's optional 4D extension; `undefined`
     * exactly when the transform has none AND the user hasn't touched the 4D
     * group yet — see {@link Ui.mutateW}/{@link Ui.emitGeometry}. */
    w: WExtension | undefined;
    /** Working copy of the transform's optional palette slot; `undefined`
     * exactly when the transform authors none AND the user hasn't moved the
     * Index slider yet — the same sparse discipline as `w` above, and for the
     * same reason (see {@link Ui.emitGeometry}). The rows still DISPLAY the
     * derived fallback meanwhile; only this working copy is empty. */
    colorIndex: number | undefined;
    /** Working copy of the transform's optional color speed —
     * {@link colorIndex}'s twin in every respect. */
    colorSpeed: number | undefined;
    /** Working copy of the transform's optional plot opacity — the same
     * sparse discipline; `undefined` also once the row returns to 1. */
    opacity: number | undefined;
    /** Working copy of the transform's optional surface finish — a CLONE
     * of the document's object (the finish rows mutate it in place, and
     * the document's transform must never be), `undefined` exactly when
     * the transform authors no field. The same sparse discipline as
     * `colorIndex`, applied per FIELD: a field exists here only once its
     * own slider moved off classic, and leaves again when it returns
     * there (see {@link Ui.writeFinishField}). */
    finish: SurfaceFinish | undefined;
    /** Working copy of the transform's optional surface pattern — a CLONE
     * of the document's object, `undefined` exactly when the transform
     * authors none AND the user hasn't picked a family yet. The sparse
     * discipline as `finish`, applied at the object level: the object
     * materializes when a family is picked (its `kind` and `axis` leaves
     * are required by the document model) and vanishes again when the
     * family returns to none, while `scale`/`strength` ride the finish
     * fields' per-field rule (see {@link Ui.writePatternFamily}). */
    surfacePattern: SurfacePattern | undefined;
    /** Working copy of the transform's optional OPTICS — a CLONE of the
     * document's object, `undefined` exactly when the transform authors no
     * optics AND the user hasn't picked Glass (or dragged an optics row,
     * which materializes the model). The sparse discipline as `finish`,
     * applied per FIELD under the model spine: a leaf exists here only
     * once its own slider moved off classic, and the object vanishes
     * again when the last leaf returns there (see
     * {@link Ui.writeOpticsField}). */
    optics: SurfaceOptics | undefined;
    /** Working copy of the transform's optional POST-AFFINE (flam3's
     * `post=`) — a CLONE of the document's object, `undefined` exactly
     * when the map authors none (or the Post rows have returned it to the
     * identity). An untouched post rides every emitted edit verbatim; the
     * Post rows recompose it from {@link EditorState.postParts}. */
    post: Affine | undefined;
  };
  /**
   * The Post rows' channel values. Decomposed from the document's post
   * only when that post changes from outside (selection, undo, import);
   * across the editor's own edits they are kept, so a drag past 90° or a
   * Mirror X toggle is not re-expressed as an equivalent Euler branch or a
   * Y mirror mid-gesture (see {@link Ui.syncPostParts}).
   */
  postParts: AffineParts;
  /**
   * The post counterpart of {@link finishTouched}: once a Post row moves,
   * an identity post is emitted as an explicit `post: undefined`, the only
   * way `state.ts`'s merging `updateTransform` can REMOVE the document's
   * key. Reset on sync.
   */
  postTouched: boolean;
  /** Whether the edited map is a shape emitter, which skips the post. */
  postEmitter: boolean;
  postControls: PostControls;
  /**
   * Has the user moved a finish slider or picked a bundle since this
   * editor was built or last synced? Until then the emitted geometry
   * carries NO `finish` key at all, so `state.ts`'s merging
   * `updateTransform` leaves the document's own finish alone through any
   * other edit. Once touched, the working copy is emitted even when EMPTY
   * — as an explicit `finish: undefined`, the `setFinalTransform` clearing
   * idiom — because that merge is the only route by which dragging the last
   * field back to classic can REMOVE the document's key. Reset on sync:
   * after one, the working copy IS the document again.
   */
  finishTouched: boolean;
  /**
   * The pattern counterpart of {@link finishTouched}: until the user picks
   * a family (or a material starting point), the emitted geometry carries
   * NO `surfacePattern` key at all, and once touched the working copy is
   * emitted even when EMPTY — as an explicit `surfacePattern: undefined`
   * — because returning the family to none has to REMOVE the document's
   * own key through the same merge. Reset on sync, exactly like
   * `finishTouched`.
   */
  patternTouched: boolean;
  /**
   * The optics counterpart of {@link finishTouched}: until the user picks
   * Glass (or drags an optics row, which materializes the model), the
   * emitted geometry carries NO `optics` key at all, and once touched the
   * working copy is emitted even when EMPTY — as an explicit
   * `optics: undefined` — because dragging the last optics field back to
   * classic (or picking a non-glass bundle) has to REMOVE the document's
   * own key through the same merge. Reset on sync, exactly like
   * `finishTouched`.
   */
  opticsTouched: boolean;
  /**
   * The opacity counterpart of {@link finishTouched}: once the Opacity row
   * moves, a return to 1 (fully visible, the classic) is emitted as an
   * explicit `opacity: undefined`, the only way the merging
   * `updateTransform` can REMOVE the document's key. Reset on sync.
   */
  opacityTouched: boolean;
  controls: Record<Channel, AxisControl[]>;
  /** The Scale group's per-axis mirror toggles: pressed ⇔ that axis's
   * scale is negative (a reflection). */
  mirror: HTMLButtonElement[];
  /** The selection-weight control, or `null` for the final transform (no weight). */
  weightControl: AxisControl | null;
  /** The condensation-shape picker, or `null` for the final transform. */
  emitterSelect: HTMLSelectElement | null;
  /** Host for the selected emitter's flat custom-shape composer. */
  emitterShapeEditor: HTMLElement | null;
  /** The "Color" group's rows, or `null` for the final transform —
   * which is never PICKED, so it never moves the color coordinate. */
  colorControls: ColorControls | null;
  /** The "Finish" group, or `null` for the final transform — the lens is
   * not a shading slot, so no tracer reads a finish authored on it. */
  finishControls: FinishControls | null;
  /** The "Pattern" group, or `null` for the final transform — the lens is
   * not a shading slot, so no tracer reads a pattern authored on it. */
  patternControls: PatternControls | null;
  /** Working copy of the transform's variation blend, edited in place. */
  variations: Variation[];
  /** Retained across weight-only edits, including compensated swirl edits. */
  variationControls: AxisControl[];
  swirlRadius:
    (AxisControl & { note: HTMLElement; fit: HTMLButtonElement }) | null;
  /** Container the variation rows are (re)built into on add/remove. */
  variationList: HTMLElement;
  /** The "Add variation…" picker: thumbnails, filter and Surface badges. */
  variationPicker: VariationPicker;
  /** The collapsed "4D" group's row controls — always built, whether
   * or not this transform currently carries a `w` block. */
  fourD: FourDControls;
}

/** The final lens's derived bound and its losslessly shareable edit domain. */
export type FinalSwirlRadiusState = FinalSwirlRadiusControlAnalysis;

/** How long a plain {@link Ui.flashToast} confirmation stays on screen. */
const TOAST_DURATION_MS = 1800;

/** The auto-hide countdown for a {@link Ui.flashToast} carrying an
 * {@link ToastAction} — paused while hovered or focused, restarted in
 * full on leave — longer than a plain confirmation's
 * {@link TOAST_DURATION_MS} so there's time to notice the action and
 * react, not just read the message. */
const TOAST_ACTION_DURATION_MS = 6000;

/** An optional call-to-action rendered inside a {@link Ui.flashToast} — e.g.
 * "Undo" after a destructive delete. Clicking it runs `onAction` and hides the
 * toast immediately, without waiting for the auto-hide timer. */
interface ToastAction {
  label: string;
  onAction: () => void;
}

/**
 * Compact "Jul 9, 14:32" label for a saved scene's `createdAt`, used as the
 * gallery card caption and its accessible name. Locale-formatted (the browser's
 * own month names / time format), so no hand-rolled date strings to maintain.
 */
function galleryTimestamp(ms: number): string {
  const date = new Date(ms);
  const day = date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
  const time = date.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${day}, ${time}`;
}

/**
 * What counts as a Tab stop inside a modal: the standard focusable set, with
 * `[tabindex="-1"]` excluded because a programmatic focus target is not one.
 */
const MODAL_FOCUSABLE_SELECTOR =
  'button, a[href], input, select, summary, textarea, [tabindex]:not([tabindex="-1"])';

/**
 * The Tab ring of an open modal, in DOM order: every focusable it
 * currently holds that a user could actually reach.
 *
 * COMPUTED PER CALL, never snapshotted at open, because two of the four modals
 * fill themselves AFTER opening — the gallery renders (and re-renders, after a
 * delete) its cards, and the mutation grid enables its eight cells as
 * thumbnails land — so a ring frozen at trap time would tab around content
 * that is visibly on screen.
 *
 * Visibility is the `hidden` CLASS, this project's one display-toggle idiom
 * (`style.css`'s `.hidden { display: none }`), checked up the ancestor chain
 * to and including the modal itself, plus the `hidden` attribute for
 * completeness. Deliberately NOT `offsetParent`/`getComputedStyle`: jsdom
 * loads no stylesheet and lays nothing out, so a geometric check would read
 * every element invisible and silently empty the ring in the very tests that
 * gate this. An element the document has REMOVED is absent from the query
 * already, which is how the export modal's detached second action
 * stays out of the ring with no flag to consult.
 */
function modalFocusRing(modal: HTMLElement): HTMLElement[] {
  const found = modal.querySelectorAll<HTMLElement>(MODAL_FOCUSABLE_SELECTOR);
  return Array.from(found).filter((el) => {
    // `disabled` is a reflected boolean attribute on every element type that
    // has it, so the attribute and the property cannot disagree.
    if (el.hasAttribute("disabled") || el.hasAttribute("hidden")) return false;
    const closedDetails = el.closest<HTMLDetailsElement>("details:not([open])");
    if (
      closedDetails &&
      !(el.tagName === "SUMMARY" && el.parentElement === closedDetails)
    ) {
      return false;
    }
    for (let node: HTMLElement | null = el; node; node = node.parentElement) {
      if (node.classList.contains("hidden")) return false;
      if (node === modal) break;
    }
    return true;
  });
}

/**
 * One entry in {@link Ui}'s modal stack — what
 * `trapModalFocus`/`releaseModalFocus` push and pop, and what the shared
 * `onModalStackKeydown` listener reads. `onEscape` is the one place a
 * modal's Escape behavior can differ: the three dismissible dialogs close
 * themselves unconditionally, while the export modal — which ships with
 * no ✕ and no bound backdrop by design, so an accidental dismissal can
 * never abandon a multi-minute export — instead defers to whatever
 * `showExportProgress` armed it with.
 */
interface ModalStackEntry {
  modal: HTMLElement;
  onEscape: () => void;
}

/**
 * The four coarse boundaries {@link Ui.setFlameProgress}/
 * {@link Ui.setSolidProgress}/{@link Ui.setSurfaceProgress} announce through
 * the hidden `renderProgressAnnouncer` live region — four utterances per
 * render, not the hundreds a live region wired straight to the visible
 * per-repaint readout would produce.
 */
const PROGRESS_ANNOUNCE_QUARTILES = [25, 50, 75, 100] as const;

/**
 * The highest {@link PROGRESS_ANNOUNCE_QUARTILES} boundary at or below `pct`,
 * or 0 if `pct` hasn't reached 25 yet.
 */
function highestProgressQuartile(pct: number): number {
  let reached = 0;
  for (const q of PROGRESS_ANNOUNCE_QUARTILES) {
    if (pct >= q) reached = q;
  }
  return reached;
}

/**
 * Shared quartile-announce decision for {@link Ui.setFlameProgress}/
 * {@link Ui.setSolidProgress}/{@link Ui.setSurfaceProgress}/
 * {@link Ui.setFlameEstimateProgress}: `armed` is the highest quartile
 * already announced this phase (0 = none), kept on the caller's own field.
 * Returns `armed` unchanged and a null `text` for the common case — a
 * repaint that hasn't crossed a new boundary — or the boundary just crossed
 * plus its speech text, `"<spokenPrefix>, N percent"`. A pct that skips a
 * boundary (20% -> 60%) reports only the HIGHEST one newly crossed (50, not
 * 25 then 50), since `highestProgressQuartile` always returns the top of
 * the ladder at or below `pct`. `spokenPrefix` is the whole spoken clause
 * before the number (e.g. "Flame render", "Density estimate"), so a phase
 * with its own ladder can't accidentally inherit another's wording.
 */
function crossedProgressQuartile(
  spokenPrefix: string,
  pct: number,
  armed: number,
): { armed: number; text: string | null } {
  const reached = highestProgressQuartile(pct);
  if (reached <= armed) return { armed, text: null };
  return { armed: reached, text: `${spokenPrefix}, ${reached} percent` };
}

/**
 * Pulls the engine token ("WebGPU", "WebGPU (software)", "WebGL") out of a
 * surface progress label for {@link Ui.setSurfaceProgress}'s one-shot
 * live-region announcement. main.ts's syncSurfaceProgress always writes
 * "<Preview|Full detail> · <engine>" (see its setSurfaceProgress call
 * sites) — the part after the separator is the engine. Returns null for a
 * label with no " · " (defensive; every real caller includes one).
 */
function surfaceProgressEngine(label: string): string | null {
  const sep = label.indexOf(" · ");
  return sep === -1 ? null : label.slice(sep + 3);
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

export class Ui {
  private readonly doc: Document;
  private readonly mouse = usesMouse();
  private handlers: UiHandlers | null = null;

  private readonly helpTitle: HTMLElement;
  /** The panel's own heading. The system's dimensionality is a live
   * property, so the title tells the truth per generation — "3D IFS
   * Fractal" for a flat system, "4D IFS Fractal" once any map's `w`
   * extension is in play. */
  private readonly panelTitle: HTMLElement;
  private readonly helpText: HTMLElement;
  private readonly pointCount: HTMLElement;
  /** Result-associated Points tiling disclosure. The authored document may
   * move ahead while its worker request is queued; `pointTilingMatchesAuthored`
   * keeps that stale landed result distinct until the matching request lands. */
  private landedPointCount = 0;
  private landedPointTilingOutcome: PointTilingOutcome | undefined;
  private pointTilingMatchesAuthored = true;
  /** Worker-associated Flame tiling disclosure. A pending restart keeps its
   * last outcome so the panel can distinguish first preparation from applying
   * a later edit to an already-resolved session. */
  private flameTilingOutcome: FlameTilingOutcome | undefined;
  private flameTilingPending = false;
  /** Synchronous Solid tiling disclosure: main.ts re-derives the 3D live-
   * material or 4D worker-baked application arm on entry and relevant edits.
   * Null until the first Solid session resolves. */
  private solidTilingStatus: SolidTilingSessionResolution | null = null;
  private readonly legend: HTMLElement;
  private readonly legendBar: HTMLElement;
  private readonly legendLabels: HTMLElement;
  private readonly legendLabelLow: HTMLElement;
  private readonly legendLabelMid: HTMLElement;
  private readonly legendLabelHigh: HTMLElement;
  private readonly legendSwatches: HTMLElement;
  /** While true, {@link updateLegend} shows the by-transform swatch strip
   * regardless of the state's color mode — the "Watch it build" showcase's
   * display-only recolor. Set/cleared by main.ts as the showcase
   * arms/disarms, each followed by an updateLabels sync. */
  private replayShowcaseLegend = false;
  private readonly menuToggle: HTMLElement;
  private readonly backdrop: HTMLElement;
  private readonly panel: HTMLElement;
  private readonly transformCount: HTMLElement;
  /** Short, current-renderer consequence beside the shared transform editor. */
  private readonly transformTimingHint: HTMLElement;
  private readonly transformList: HTMLElement;
  private readonly addBtn: HTMLButtonElement;
  private readonly addEmitterSelect: HTMLSelectElement;
  private readonly removeBtn: HTMLButtonElement;
  private readonly undoBtn: HTMLButtonElement;
  private readonly redoBtn: HTMLButtonElement;
  private readonly presetSelect: HTMLSelectElement;
  /** The preset menu's entries and their names, for the morph marks
   * ({@link setPresetMorphMarks}). */
  private readonly presetEntries: { option: HTMLOptionElement; name: string }[];
  private readonly presetSection: HTMLDetailsElement;
  private readonly presetMorphHint: HTMLElement;
  private readonly surfaceLightingStarterGroup: HTMLOptGroupElement;
  private readonly surfaceTransmissionStarterGroup: HTMLOptGroupElement;
  private readonly surfaceLightingControls: SurfaceLightingControls;
  private readonly surfaceLightingDisclosure: HTMLElement;
  private readonly surfaceRendererLightingGroup: HTMLElement;
  private readonly surpriseBtn: HTMLButtonElement;
  private readonly driftBtn: HTMLButtonElement;
  private readonly driftTitle: string;
  private readonly regenerateBtn: HTMLButtonElement;
  private readonly savePngBtn: HTMLButtonElement;
  /** "⤓ Save PNG"'s authored title, restored once a capture finishes — the
   * disabled-while-busy state swaps in a why-explaining one, the same
   * self-explaining pattern as {@link exportCollectionTitle}. */
  private readonly savePngTitle: string;
  private readonly recordVideoBtn: HTMLButtonElement;
  private readonly recordMotionBtn: HTMLButtonElement;
  private readonly motionClipDurationSlider: HTMLInputElement;
  private readonly motionClipDurationNumeric: RangeNumberControl;
  private readonly motionClipDurationLabel: HTMLElement;
  private readonly motionClipFpsSlider: HTMLInputElement;
  private readonly motionClipFpsNumeric: RangeNumberControl;
  private readonly motionClipFpsLabel: HTMLElement;
  private readonly timelineExportFpsSlider: HTMLInputElement;
  private readonly timelineExportFpsNumeric: RangeNumberControl;
  private readonly timelineExportFpsLabel: HTMLElement;
  private readonly saveSceneFileBtn: HTMLButtonElement;
  private readonly saveSceneFileTitle: string;
  private readonly saveFlameFileBtn: HTMLButtonElement;

  // Saved-scene collection: the panel's Save/Gallery/Copy-link buttons, the
  // gallery-count readout, and the gallery modal + its parts — plus the
  // file backup/restore trio (export, import, and the hidden file input the
  // import button opens).
  private readonly saveCollectionBtn: HTMLButtonElement;
  private readonly galleryBtn: HTMLButtonElement;
  private readonly copyLinkBtn: HTMLButtonElement;
  private readonly copyLinkTitle: string;
  private readonly describeSceneBtn: HTMLButtonElement;
  private readonly describeModal: HTMLElement;
  private readonly describeBackdrop: HTMLElement;
  private readonly describeCloseBtn: HTMLButtonElement;
  private readonly describeText: HTMLTextAreaElement;
  private readonly describeChars: HTMLElement;
  private readonly describeRerollBtn: HTMLButtonElement;
  private readonly describeCopyBtn: HTMLButtonElement;
  private readonly describeIncludeLink: HTMLInputElement;
  private readonly describeLinkOption: HTMLLabelElement;
  private readonly localAssetShareNote: HTMLElement;
  private readonly exportCollectionBtn: HTMLButtonElement;
  /** "⬇ Back up collection"'s authored title, restored whenever the button
   * re-enables — the disabled state swaps in a why-explaining one, the same
   * self-explaining pattern as {@link syncGalleryDriftBtn}. */
  private readonly exportCollectionTitle: string;
  /** The reason-in-prose sibling of {@link exportCollectionTitle}'s
   * disabled swap — see {@link setCollectionCount}. */
  private readonly exportCollectionNote: HTMLElement;
  private readonly importFileBtn: HTMLButtonElement;
  private readonly importFileInput: HTMLInputElement;
  private readonly collectionCount: HTMLElement;
  private readonly galleryModal: HTMLElement;
  private readonly galleryBackdrop: HTMLElement;
  private readonly galleryCloseBtn: HTMLButtonElement;
  private readonly galleryDriftBtn: HTMLButtonElement;
  private readonly galleryDriftTitle: string;
  /** Modal-local disabled reason for {@link galleryDriftBtn}; the page
   * behind an aria-modal dialog is inert, so the reason lives in here. */
  private readonly galleryDriftNote: HTMLElement;
  private readonly galleryGrid: HTMLElement;
  private readonly galleryEmpty: HTMLElement;
  /** Inputs to the "▶ Drift collection" disabled state, remembered so either
   * one changing (reduced motion via {@link setDriftAvailable}, emptiness via
   * {@link renderGallery}) can re-derive it — see syncGalleryDriftBtn. */
  private driftAvailable = true;
  private gallerySceneCount = 0;
  private readonly toast: HTMLElement;

  // Animation timeline: an always-applicable authoring section like
  // Collection/Export (adding a keyframe works from a flame/solid render too).
  // Play/Export mirror the Drift toggle's
  // lit/self-explaining-disabled-title pattern — see syncTimelineButtons.
  private readonly timelineAddBtn: HTMLButtonElement;
  private readonly timelinePlayBtn: HTMLButtonElement;
  private readonly timelinePlayTitle: string;
  private readonly timelineExportBtn: HTMLButtonElement;
  private readonly timelineExportTitle: string;
  /** The reason-in-prose sibling SHARED by {@link timelinePlayTitle}'s and
   * {@link timelineExportTitle}'s disabled swaps — see
   * {@link syncTimelineButtons}. One note is safe because the two buttons
   * are never disabled for different reasons at once. */
  private readonly timelineNote: HTMLElement;
  private readonly exportTimelineBtn: HTMLButtonElement;
  /** "⬇ Back up timeline"'s authored title, restored whenever the button
   * re-enables — the disabled state swaps in a why-explaining one, the same
   * self-explaining pattern as {@link exportCollectionTitle}. */
  private readonly exportTimelineTitle: string;
  private readonly timelineStatus: HTMLElement;
  private readonly timelineList: HTMLElement;
  private readonly timelineEmpty: HTMLElement;
  /** The live verdict on the leg a keyframe of this scene would add
   * ({@link setTimelineNextLegVerdict}). */
  private readonly timelineNextLeg: HTMLElement;
  /** Each inside Surface leg's verdict, by its arriving step's id
   * ({@link setTimelineLegVerdicts}), kept across row rebuilds. */
  private timelineLegVerdicts: ReadonlyMap<string, TimelineLegVerdict> =
    new Map();
  /** The rendered rows, by step id, with each row's 1-based number: the ids
   * ride no markup. */
  private timelineRows = new Map<string, { row: HTMLElement; n: number }>();
  /** The keyframe last loaded into the editor, by step id
   * ({@link setTimelineLoaded}): its row is marked and offers Replace. Kept
   * across row rebuilds; null marks none. */
  private timelineLoadedId: string | null = null;
  /** Inputs to the Play/Export buttons' disabled state (see
   * syncTimelineButtons): reduced-motion availability
   * ({@link setTimelineAvailable}), whether playback is running
   * ({@link setTimelineActive}), and whether there's anything to play
   * ({@link renderTimeline}). */
  private timelineAvailable = true;
  private timelineActive = false;
  private timelineStepCount = 0;
  /** Non-null while the offline frame-exact export runs: the progress
   * fragment the Export button shows — and the signal that the button
   * is currently the run's CANCEL affordance rather than a start
   * ({@link setTimelineExportProgress}). */
  private timelineExportProgress: string | null = null;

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

  // "What is this?" About dialog: mirrors the gallery modal's own shape
  // (open button, backdrop, close button). aboutWatchBtn and watchBuildBtn
  // are the two "▶ Watch it build" entry points — the About dialog and the
  // Cloud section — both firing the same onWatchBuild handler;
  // The clip-export status card (index.html's comment), driven by
  // setClipExportStatus for both frame-exact video exports.
  private readonly clipExportStatus: HTMLElement;
  private readonly clipExportText: HTMLElement;
  private readonly clipExportBar: HTMLElement;
  private readonly clipExportStopBtn: HTMLButtonElement;
  private readonly clipExportDismissBtn: HTMLButtonElement;

  // replayCaption is the narration pill main.ts drives during the replay
  // via setReplayCaption.
  private readonly aboutBtn: HTMLButtonElement;
  private readonly aboutModal: HTMLElement;
  private readonly aboutBackdrop: HTMLElement;
  private readonly aboutCloseBtn: HTMLButtonElement;
  private readonly aboutWatchBtn: HTMLButtonElement;
  private readonly watchBuildBtn: HTMLButtonElement;
  private readonly replayCaption: HTMLElement;

  // Export progress modal: a BLOCKING modal shown for the duration of a
  // Save PNG capture, reusing the gallery modal's chrome. Unlike the three
  // modals above, closing it is not a pure view concern — Cancel has to
  // abort real GPU work — so it has no bare close*() method; see
  // showExportProgress/setExportProgress/hideExportProgress below.
  private readonly exportModal: HTMLElement;
  private readonly exportTitle: HTMLElement;
  private readonly exportDetail: HTMLElement;
  private readonly exportProgress: HTMLElement;
  private readonly exportCancelBtn: HTMLButtonElement;
  /** The optional second action — "stop waiting and save what's there".
   * DETACHED from the document, not merely hidden, whenever the run in
   * flight did not offer it: an action nobody is being offered must not be
   * tabbable, queryable, or readable as a stale label. Held here across
   * those absences, re-inserted by {@link showExportProgress}, whose `init`
   * also writes the label — the app owns the words. `isConnected` is
   * therefore the single source of truth for "is it on offer", with no
   * mirrored flag to drift from it. */
  private readonly exportDeliverBtn: HTMLButtonElement;
  /** Whether the in-flight capture can be cancelled — mirrored from the
   * last {@link showExportProgress} call, since the export modal's Escape
   * action (armed there) needs it after the fact. Cancel has no
   * {@link exportDeliverBtn}-style absence: it is the one button the dialog
   * always has a place for, so it hides in place, which is also what keeps
   * it out of {@link modalFocusRing}'s answer with no flag for the ring to
   * consult. */
  private exportCancellable = false;

  /**
   * Where focus goes when an open modal closes, keyed by the modal it belongs
   * to — see {@link trapModalFocus}/{@link releaseModalFocus}.
   *
   * Per-modal rather than one shared slot because these dialogs can stack: an
   * export starting over an open gallery must restore ITS opener when it
   * closes and leave the gallery's alone, where a single field would have the
   * two overwrite each other and strand focus on the wrong side of a scrim.
   */
  private readonly modalOpeners = new Map<HTMLElement, HTMLElement>();

  /**
   * Every currently open modal, oldest first — pushed by
   * {@link trapModalFocus}, popped by {@link releaseModalFocus}, and read
   * by the shared `onModalStackKeydown` listener below, which is attached
   * to the document only while this is non-empty. Replaces four hand-copied
   * per-modal Escape/Tab handlers (the pairwise `exportModalOpen`/
   * `siblingModalOpen` guards) with one rule a fifth dialog can join by
   * calling {@link trapModalFocus} like the rest, instead of by copying a
   * guard into four places. {@link modalOpeners} is this structure's twin —
   * same key, different lifetime rule (an opener is only recorded from
   * OUTSIDE the modal) — and both are maintained exclusively inside
   * trapModalFocus/releaseModalFocus: edit one there without visiting the
   * other and they drift.
   */
  private readonly modalStack: ModalStackEntry[] = [];
  private dynamicRangeSequence = 0;

  private readonly glowBrightnessRow: HTMLElement;
  // One shared Balloon presentation. The checkbox and scalar inputs are
  // table-driven (see SCALAR_CONTROLS); the palette remains authorable while
  // off, while the radius/tint rows are dependent detail.
  private readonly balloonEchoCheckbox: HTMLInputElement;
  private readonly balloonTimingHint: HTMLElement;
  private readonly balloonNote: HTMLElement;
  private readonly balloonPaletteSelect: HTMLSelectElement;
  private readonly balloonRadiusRow: HTMLElement;
  private readonly balloonInflateButton: HTMLButtonElement;
  /** The balloon echo's tint picker — same shape as fogTintColorInput
   * below: the strength slider beside it is table-driven
   * (SCALAR_CONTROLS's `balloonTintStrength` entry), so only the color
   * input needs its own reference here. balloonTintRow hides/shows exactly
   * with balloonRadiusRow (state.balloonEcho) — see the row toggles in
   * updateLabels. */
  private readonly balloonTintRow: HTMLElement;
  private readonly balloonTintColorInput: HTMLInputElement;
  private readonly colorGammaRow: HTMLElement;
  private readonly colorTimingHint: HTMLElement;
  private readonly rampPaletteRow: HTMLElement;
  private readonly positionColorsRow: HTMLElement;
  private readonly colorDimensionalRefusal: HTMLElement;
  private readonly positionAxisInputs: {
    x: HTMLInputElement;
    y: HTMLInputElement;
    z: HTMLInputElement;
  };
  private readonly positionColorsResetBtn: HTMLElement;
  /** Solid-local presentation of the authored color definition. The
   * dimensional selector always leads its renderer-owned Scene color section;
   * these references gate the dependent orbit/ramp/position branches. */
  private readonly solidColorModeRow: HTMLElement;
  private readonly solidFourDColorRow: HTMLElement;
  private readonly solidOrbitPaletteRow: HTMLElement;
  private readonly solidRampPaletteRow: HTMLElement;
  private readonly solidPositionColorsRow: HTMLElement;
  private readonly solidColorGammaRow: HTMLElement;
  private readonly solidPositionAxisInputs: {
    x: HTMLInputElement;
    y: HTMLInputElement;
    z: HTMLInputElement;
  };
  private readonly solidPositionColorsResetBtn: HTMLElement;
  /** The gradient-shape row is inert for the per-pixel flame backdrop and
   * hides while that image source is selected. Its authored state remains in
   * AppState and returns when a gradient mode is selected again. */
  private readonly backgroundShapeRow: HTMLElement;
  /** The generated Flame backdrop's own palette row. Unlike the gradient
   * shape, it shows only while the image-backed mode is selected. */
  private readonly backgroundFlamePaletteRow: HTMLElement;
  private readonly backgroundCustomRow: HTMLElement;
  private readonly backgroundInputs: {
    top: HTMLInputElement;
    bottom: HTMLInputElement;
  };
  /** The custom stops' name spans and wrapping labels — renamed and
   * reordered by shape (backgroundStopLabels). */
  private readonly backgroundStopInputs: HTMLElement;
  private readonly backgroundStopNames: {
    top: HTMLElement;
    bottom: HTMLElement;
  };
  private readonly backgroundStopLabelEls: {
    top: HTMLElement;
    bottom: HTMLElement;
  };
  /** The Fog/Tint pair stays visible as authored Look state. These references
   * let {@link syncFogRows} disable density and tint independently: a Points
   * Balloon consumes density even when the main cloud has no fog pass, but it
   * never consumes fog tint. The scalar sliders remain table-driven. */
  private readonly fogSlider: HTMLInputElement;
  private readonly fogTintColorInput: HTMLInputElement;
  private readonly fogTintStrengthInput: HTMLInputElement;
  private readonly fogNote: HTMLElement;
  private readonly symmetryEditHint: HTMLElement;
  /** Space tiling is shared authored Scene / Look state. Its editor remains
   * visible in every renderer; these rows disclose the active renderer's
   * next-entry/restart behavior and all composition refusals. The arm
   * chooser (finite groups vs mirrored lattice) drives which parameter rows
   * are visible. */
  private readonly tilingControls: HTMLElement;
  private readonly tilingTimingHint: HTMLElement;
  private readonly tilingNote: HTMLElement;
  private readonly tilingAuthoredClipOption: HTMLOptionElement;
  private readonly tilingGroupRow: HTMLElement;
  private readonly tilingCellScaleRow: HTMLElement;
  /** The Hybrid schedule section's controls — see the UiHandlers schedule
   * trio for the contract each drives. */
  private readonly scheduleSource: HTMLSelectElement;
  private readonly scheduleInstalledOption: HTMLOptionElement;
  private readonly scheduleSourceSaved: HTMLOptGroupElement;
  private readonly scheduleSnapshotBtn: HTMLButtonElement;
  private readonly scheduleDepthSlider: HTMLInputElement;
  private readonly scheduleDepthNumeric: RangeNumberControl;
  private readonly scheduleDepthLabel: HTMLElement;
  /** The Depth lift's four amount rows, keyed like {@link ResolvedDepthLift}:
   * the z/w offsets and the z/w inflate tilts. */
  private readonly depthLiftRows: Record<
    keyof ResolvedDepthLift,
    {
      slider: HTMLInputElement;
      label: HTMLElement;
      numeric: RangeNumberControl;
    }
  >;
  private readonly depthLiftEditHint: HTMLElement;
  private readonly depthLiftDormantNote: HTMLElement;
  private readonly scheduleEditHint: HTMLElement;
  /** The Xaos section's controls — see the UiHandlers Xaos trio for the
   * contract each drives. `xaosAddSource` shares the schedule picker's
   * exact vocabulary (its Presets group is cloned from the same
   * `presetSelect`, one `"__duplicate"` sentinel added on top);
   * `xaosLeakRows`/`xaosMatrixContainer` are rebuilt wholesale by
   * {@link renderXaosSection} rather than diffed — the document (chi rows)
   * drives them, like the transform list. */
  private readonly combineSystemsCheckbox: HTMLInputElement;
  private readonly combineSystemsGroup: HTMLElement;
  private readonly xaosAddSource: HTMLSelectElement;
  private readonly xaosAddSourceSaved: HTMLOptGroupElement;
  private readonly xaosBalanceWeights: HTMLInputElement;
  private readonly xaosEditHint: HTMLElement;
  private readonly xaosLeakRows: HTMLElement;
  private readonly xaosMatrixNote: HTMLElement;
  private readonly xaosMatrixContainer: HTMLElement;
  private readonly finalTransformToggle: HTMLInputElement;
  private readonly transformEditor: HTMLElement;

  /** Renderer-contextual top-level sections whose current behavior is
   * mode-specific. Shared authoring sections such as Transforms and Symmetry
   * deliberately stay out of these lists so their open editor survives
   * renderer changes.
   * All are direct siblings in index.html's one #panelSections strip: each
   * section, rather than a layout wrapper, owns its visibility. This preserves
   * the pre-migration control placement while the panel-ia work rehomes
   * features by conceptual family. */
  private readonly pointsSections: readonly HTMLDetailsElement[];
  private readonly flameSections: readonly HTMLDetailsElement[];
  private readonly solidSections: readonly HTMLDetailsElement[];
  private readonly surfaceSections: readonly HTMLDetailsElement[];
  /** Surface's two session-sensitive sections. Shape copies require an
   * emitter-backed IFS route; Shape trap belongs to forward-orbit routes. */
  private readonly surfaceCondensationSection: HTMLDetailsElement;
  private readonly surfaceTrapSection: HTMLDetailsElement;
  private readonly chainTwistSection: HTMLDetailsElement;
  private readonly chainTwist4DRows: HTMLElement;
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
  /** The render-mode segmented control's three buttons, keyed by the mode
   * each one switches to — the single entry/exit surface that replaced the
   * flame/solid modal islands' four separate buttons. */
  private readonly modeButtons: Record<RenderMode, HTMLButtonElement>;
  /** Device-level software-rasterizer warning (see
   * {@link setSoftwareRendererNote}) — sits OUTSIDE every mode-scoped block
   * below, so it stays visible across a render-mode switch instead of
   * disappearing with whichever status section owned it. */
  private readonly softwareRendererNote: HTMLElement;
  /**
   * Render-progress announcer: ONE shared visually-hidden live region for
   * all three progress-bearing render modes below — flame, solid and surface
   * are mutually exclusive (only one render mode is ever active), so there
   * is no cross-mode collision to arbitrate. The visible
   * flameProgress/solidProgress/surfaceProgress readouts stay bare, non-live
   * text on purpose (see each setter's own doc); this element instead gets
   * text authored FOR SPEECH ("Flame render, 50 percent"), written at coarse
   * quartile boundaries only — see setFlameProgress/setSolidProgress/
   * setSurfaceProgress and {@link crossedProgressQuartile}.
   */
  private readonly renderProgressAnnouncer: HTMLElement;
  /**
   * The highest quartile already announced THIS render (0 = none yet), one
   * per progress-bearing mode — armed back to 0 whenever that mode's setter
   * sees its own reset signal (flame/solid: `iterationsDone` 0; surface:
   * `null`), exactly mirroring how the visible readout itself resets, so a
   * restart re-arms the announcer instead of finding every boundary already
   * "reached" by the render it replaced.
   */
  private flameAnnouncedQuartile = 0;
  private solidAnnouncedQuartile = 0;
  private surfaceAnnouncedQuartile = 0;
  /**
   * The highest quartile already announced for the CURRENT flame
   * density-estimate pass (0 = none). A SEPARATE ladder from
   * {@link flameAnnouncedQuartile} on purpose: the estimate runs after the
   * iterations have already announced "Flame render, 100 percent", so
   * feeding its 0..100 into that same ladder would either stay silent
   * forever (already armed at 100) or speak a nonsensical step backwards.
   * Re-armed by {@link setFlameEstimating} — one pulse per pass — so each
   * long estimate speaks its own "Density estimate, N percent" quartiles.
   */
  private flameEstimateAnnouncedQuartile = 0;
  /**
   * Surface-only one-shots, on a DIFFERENT cadence from the quartile fields
   * above: a cheap system's preview/settle job can complete within a single
   * frame, so re-arming per JOB (as the quartile above does, via
   * setSurfaceProgress's `null` reset) would re-announce the engine dozens of
   * times over one drag. `surfaceAnnouncedEngine` instead remembers the
   * last-announced value and announces again only on an actual change (e.g. a
   * mid-session compute -> WebGL fallback) — never reset by `null`.
   * `surfaceAntialiasingAnnounced` is a rising-edge flag on the OPPOSITE
   * cadence: it clears on every `null` and on every progress update whose
   * detail stops mentioning it (supersampling's cadence is silent through pass
   * 1 of 8), so each new settle's antialiasing phase earns its own one-shot.
   */
  private surfaceAnnouncedEngine: string | null = null;
  private surfaceAntialiasingAnnounced = false;
  /**
   * The progress state {@link setSurfaceProgress} last actually rendered —
   * surface mode's caller re-sends a settled frame's snapshot every RAF tick,
   * so the setter compares before writing. Keyed on the FULL rendered state
   * (text, bar, row visibility, skip visibility), never pct alone: a cheap
   * system's null -> 100% -> null cycle must keep landing.
   */
  private surfaceProgressApplied: {
    text: string;
    progressValue: string;
    rowHidden: boolean;
    skipHidden: boolean;
  } | null = null;
  // The render-mode blocks that are NOT part of any accordion section. They
  // sit above ALL the sections in index.html: floating content wedged between
  // two collapsed headers reads as the open content of the header above it.
  // Undo/Redo is also in that fixed strip, but needs no reference here because
  // it remains available in every mode, matching the always-live shortcuts.
  private readonly flameStatus: HTMLElement;
  private readonly solidStatus: HTMLElement;
  private readonly flameSupersampleNote: HTMLElement;
  private readonly flameBackendNote: HTMLElement;
  private readonly flameProgress: HTMLElement;
  private readonly solidResolutionNote: HTMLElement;
  private readonly solidProgress: HTMLElement;
  /** One model backs the visible row, memory note, and speech cadence. Main
   * supplies complete snapshots; the two legacy narrow setters below merely
   * adapt older call sites/tests into this same model. */
  private sampledSolidStatus = beginSampledSolidStatus(192, 0);
  /** Whether the active Solid session's centre-density probe permits the
   * query-space echo. Session routing owns this transient result; it is not
   * authored AppState and never changes the shared Balloon editor's value. */
  private solidBalloonAvailable = true;
  /** Whether the document carries a sphere-inversion block (set with the
   * Flame/Solid refusal): Points draws its boundary sample, over which the
   * Balloon echo stays dormant. */
  private sphereInversionScene = false;
  /** Whether the DOCUMENT carries a sphere-inversion block, read straight
   * off the state updateLabels last synced (the Flame/Solid refusal above is
   * pushed later in refreshUi). Keys every dormant-section disclosure. */
  private sphereInversionPresent = false;
  // The Sphere inversion section (sphere-inversion-controls.ts's record):
  // the row containers its seed kind shows or hides, the kind-dependent size
  // caption, the selects' authored-value options, and one disclosure per row.
  private readonly sphereInversionControls: HTMLElement;
  private readonly sphereInversionTimingHint: HTMLElement;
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
  private readonly finalLensNote: HTMLElement;
  // The Glass solid section (finite-solid.ts's general admission): the
  // owner's authoring control for the shape-less `{level}` block. A shaped
  // block (the glass presets' vocabulary) reads read-only.
  private readonly glassSolidDepthRow: HTMLElement;
  private readonly glassSolidDepthNote: HTMLElement;
  private readonly glassSolidNote: HTMLElement;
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
  private sphairahedronPresent = false;
  /** Whether the document carries a sphairahedron block (set with the
   * Flame/Solid refusal): the Balloon echo stays dormant over the family. */
  private sphairahedronScene = false;
  /** Whether {@link applySphairahedronDormancy} has disabled anything the
   * release pass must restore. */
  private sphairahedronDormancyApplied = false;

  private readonly glassSection: HTMLDetailsElement;
  private readonly glassStatus: HTMLElement;
  private readonly glassProgress: HTMLElement;
  private readonly glassZoomNote: HTMLElement;
  private readonly glassColorStrengthRow: HTMLElement;

  // The surface render's mode-gated status block contains its trace progress
  // (see setSurfaceProgress). The document-derived eligibility verdict rides
  // the mode button's own title tooltip: the strip between the mode switch
  // and Undo/Redo carries no prose (the owner's red line).
  private readonly surfaceStatus: HTMLElement;
  /** Gate-level escape hatch shown only when the analyzer says disabling the
   * authored trap geometry resolves the refusal. Never part of the contextual
   * Surface inspector sections. */
  private readonly surfaceEligibilityRecoveryBtn: HTMLButtonElement;
  private readonly surfaceProgress: HTMLElement;
  // The preview tier under user control: the quick-previews checkbox is a
  // per-BROWSER viewer pref main.ts seeds at boot
  // (setSurfacePreviewToggle), and the skip button is the one-shot escape
  // from a grinding preview — shown exactly while setSurfaceProgress
  // reports a skippable phase, hidden with the row.
  private readonly surfacePreviewToggle: HTMLInputElement;
  private readonly lightMarkersRow: HTMLElement;
  private readonly lightMarkersToggle: HTMLInputElement;
  private readonly surfaceSkipPreviewBtn: HTMLButtonElement;
  /** One stable Quality accordion with one contextual control group per
   * renderer. The section itself never moves or closes on a mode switch. */
  private readonly rendererQualityControls: Record<
    Exclude<RenderMode, "glass">,
    HTMLElement
  >;
  /** Adaptive resolution currently has implementations in Points and Solid. */
  private readonly adaptiveResolutionRow: HTMLElement;
  private readonly surfaceAntialiasNote: HTMLElement;
  private readonly captureSizeTimingHint: HTMLElement;
  // The surface render's own settings block: lighting sliders plus the
  // base-color source/palette selects, the same mode-section pattern one
  // render mode over. surfacePaletteRow additionally gates on colorSource
  // being "palette", "rings", "sheets", or "shapeTrap" (all four sample the
  // user-selected palette) — like glowBrightnessRow's renderStyle gate.
  // surfaceColorSpeedRow gates more narrowly, on exactly "palette": color
  // speed shapes only that source's orbit-trap blend.
  private readonly surfacePaletteRow: HTMLElement;
  private readonly surfaceColorSpeedRow: HTMLElement;
  /** Condensation level-band detail, visible only for an emitter-backed IFS
   * Surface session whose Shape copies section is applicable. */
  private readonly surfaceCondensationCustom: HTMLElement;
  // The shape trap section is the balloon's COMPLEMENT: visible exactly for
  // the forward-orbit (escape-family) session kinds, where Balloon refuses.
  private readonly surfaceTrapControls: HTMLElement;
  private readonly surfaceTrapPrimitiveEditor: HTMLElement;
  private readonly surfaceTrapThresholdRow: HTMLElement;
  /** Geometry is the trap block's optional distance-union use. Its row is
   * limited to conformal fold-only escape sessions; its level controls wait
   * for the checkbox, and the endpoint pair for Custom. */
  private readonly surfaceTrapGeometryRow: HTMLElement;
  private readonly surfaceTrapGeometryLevels: HTMLElement;
  private readonly surfaceTrapGeometryCustom: HTMLElement;
  // Floor remains independently authored while the effective Surface Balloon
  // temporarily owns the enclosing geometry. The row stays discoverable; its
  // checkbox disables beside the reason and its dependent settings collapse.
  private readonly surfaceGroundPlaneCheckbox: HTMLInputElement;
  private readonly surfaceGroundPlaneNote: HTMLElement;
  private readonly surfaceGroundPlaneDependentRows: readonly HTMLElement[];
  /** The pentagrid pattern's authored details, visible only while the
   * section's pattern select reads "pentagrid" on top of the row's own
   * floor-visibility conditions. */
  private readonly surfaceFloorPentagridRows: readonly HTMLElement[];
  /** Solid's authored floor stays available while its effective Balloon
   * suppresses the horizon; detail rows depend only on authored intent. */
  private readonly solidFloorDependentRows: readonly HTMLElement[];
  private readonly flameHighlightPowerRow: HTMLElement;
  private readonly flameHighlightHint: HTMLElement;
  /** Solid's twin of the pentagrid detail rows. */
  private readonly solidFloorPentagridRows: readonly HTMLElement[];

  // One stable VIEW section owns the browser's single automatic-motion
  // choice. Its contextual rows explain what that choice drives here: the
  // flat camera turntable or the non-flat rotor tumble. Their speeds remain
  // separate This-session mechanisms; Saved-view camera/rotor framing shares
  // the same home without becoming part of the preference.
  private readonly viewControls: HTMLElement;
  private readonly pointsLayoutRow: HTMLElement;
  private readonly pointsParallelViewsControls: HTMLElement;
  private readonly pointsParallelViewsToggle: HTMLInputElement;
  private readonly pointsParallelViewsNote: HTMLElement;
  private readonly pointsViewGrid: HTMLElement;
  private readonly pointsLayoutButtons: Record<
    PointsViewLayout,
    HTMLButtonElement
  >;
  private pointsViewLayout: PointsViewLayout = "single";
  private pointsAxisProjection: PointsAxisProjection = "perspective";
  private readonly threeDSavedViewScope: HTMLElement;
  private readonly fourDSavedViewScope: HTMLElement;
  private readonly autoMotionToggle: HTMLInputElement;
  private readonly continuousZoomRow: HTMLElement;
  private readonly continuousZoomToggle: HTMLInputElement;
  private readonly continuousZoomUnavailableNote: HTMLElement;
  private readonly continuousZoomControls: HTMLElement;
  private readonly continuousZoomStatus: HTMLOutputElement;
  private readonly continuousZoomResetBtn: HTMLButtonElement;
  private readonly autoOrbitRow: HTMLElement;
  private readonly autoOrbitSpeedSlider: HTMLInputElement;
  private readonly autoOrbitSpeedNumeric: RangeNumberControl;
  private readonly autoOrbitSpeedLabel: HTMLElement;

  // 4D VIEW controls. "4D" is a DERIVED property of the system now (see
  // affine4.ts's systemIsFlat/state.ts's systemIsNonFlat) rather than a mode
  // with its own entry/exit button, so only the tumble/slice block remains
  // here; its visibility (and the sub-blocks that hide alongside it — see
  // updateLabels) is a VIEW gate keyed on that same non-flatness, not a
  // separate on/off the user toggles.
  private readonly fourDSliceToggle: HTMLInputElement;
  private readonly fourDSliceToggleRow: HTMLElement;
  private readonly fourDSliceRow: HTMLElement;
  private readonly fourDSliceSlider: HTMLInputElement;
  private readonly fourDSliceNumeric: RangeNumberControl;
  private readonly fourDSliceLabel: HTMLElement;
  // Slice thickness: lives inside fourDSliceRow like the rel-color row
  // below, but with the OPPOSITE surface gate — a slab only means something
  // to the tracer that marches one, so its row shows exactly in a live 4D
  // surface session (see syncViewRows).
  private readonly fourDSliceThicknessRow: HTMLElement;
  private readonly fourDSliceThicknessUnavailableNote: HTMLElement;
  private readonly fourDSliceThicknessSlider: HTMLInputElement;
  private readonly fourDSliceThicknessNumeric: RangeNumberControl;
  private readonly fourDSliceThicknessLabel: HTMLElement;
  // Slice-relative color: lives inside fourDSliceRow (so it hides with the
  // slice), with its own row element hidden for the baked 4D color modes — the
  // remap only touches the w-ramp palettes (see updateLabels).
  private readonly fourDSliceRelColorToggle: HTMLInputElement;
  private readonly fourDSliceRelColorRow: HTMLElement;
  /** True while the panel is showing a LIVE 4D surface session: a non-flat
   * system in Surface mode, where the tracer re-poses the rotor and
   * re-marches the w slice every frame. It changes what the slice block
   * means, so {@link syncViewRows} keys on it — see updateLabels. */
  private fourDSurfaceLive = false;
  /** False while the live 4D surface session cannot take a slab at all,
   * for either of two reasons the row's own tooltip distinguishes: its
   * core has no slab certificate at all (a swirl final lens or a
   * condensation shape — a nonlinear fold set takes the bounded midpoint
   * cover, tiled or not), or it is an ESCAPE-TIME session, whose
   * forward orbit has no branch enumeration to thread a segment through
   * at any fold family. The LATTICE tiling arm refuses the same way (its
   * walls need their own crossing enumeration). Either way the session
   * clamps the slab to 0. The thickness row stays VISIBLE and DISABLES
   * with the reason — a silently vanishing control reads as "impossible,
   * no idea why". Session-scoped, set by main.ts's routing; true outside
   * such sessions. */
  private fourDSlabAvailable = true;
  private fourDSlabRefusal:
    | "swirl"
    | "tiling"
    | "condensation"
    | "sphereInversion"
    | "finiteSolid"
    | "menger"
    | "sphairahedron"
    | null = null;
  /**
   * The ACTIVE surface session's shape: `"escape"` for the escape-time fold
   * render and `"bulb"` for the Mandelbulb — the two FORWARD-ORBIT objects,
   * filled solids whose interior reaches the ball centre, so scene.ts nulls
   * the ball (the measured degeneracy, re-measured on the bulb) and the
   * balloon is permanently inert for both — `"ifs"` for every ordinary IFS or
   * live 4D session, `null` outside a surface session (or before the routing
   * decision lands). Session-scoped like {@link fourDSlabAvailable}, set by
   * main.ts's own routing at surfaceSession.start() and reset on session end —
   * NOT document-derived like {@link fourDSurfaceLive} above, since "would
   * this document route to escape" needs the same analysis main.ts's routing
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
  };
  /** Full DOCUMENT-derived Surface gate result, pushed on every eligibility
   * refresh. The shared transform editor needs all three axes: `status` and
   * `note` disable with the exact full refusal, while `kind` distinguishes an
   * IFS map material from the head-only forward routes. This is deliberately
   * not {@link surfaceSessionKind}: selection and authoring stay reachable
   * before, during, and after a renderer session, and describe what the next
   * Surface entry can consume even while another renderer is active. */
  private surfaceEligibility: SurfaceEligibilityResult = {
    status: "eligible",
    note: null,
    kind: null,
  };
  /** The document's transmission outlook (see surfaceOpticsOutlook) — the
   * scene-directed optics note's text source, refreshed with every
   * eligibility refresh. An eligibility call that does not state one reads
   * classic, so the note never claims resolution the caller did not assert. */
  private surfaceOpticsOutlook: SurfaceOpticsOutlook = { resolves: false };
  /** The first positively-weighted transform — the one finish a
   * forward-orbit session reads (see {@link forwardHeadIndex}); refreshed
   * with every transform-list render, the panel's feed of the whole set. */
  private forwardHead = 0;
  // Auto-tumble speed: the shared autoMotion preference lives above; this
  // contextual speed is This-session only and never enters FourDPose. The
  // row hides in a live 4D surface session, where ambient motion is parked.
  private readonly fourDTumbleRow: HTMLElement;
  private readonly automaticMotionParkedHint: HTMLElement;
  private readonly fourDTumbleSpeedSlider: HTMLInputElement;
  private readonly fourDTumbleSpeedNumeric: RangeNumberControl;
  private readonly fourDTumbleSpeedLabel: HTMLElement;
  /** Is the projection ACTUALLY tumbling right now (main.ts's
   * `fourDView.tumbleOn`, whose default this matches)? Mirrored here because
   * the canvas help box names the motion and would otherwise claim a tumble
   * that is parked. Deliberately not the checkbox — unlike `sliceOn` (see
   * updateLabels' syncViewRows call), the control is not the truth: a
   * build replay's showcase forces the tumble on for its duration WITHOUT
   * touching the user's control (main.ts's replayShowcase), and the help box
   * describes the canvas, not the panel. Kept in step by
   * {@link setFourDTumbleActive}, {@link resetFourDTumbleSpeed}, and the toggle's
   * own change handler. */
  private fourDTumbleActive = true;
  /** Last dimension reflected by updateLabels, used by the stable View
   * section's contextual row sync. */
  private viewIsNonFlat = false;
  /** True where continuous automatic motion is deliberately parked while
   * manual view gestures remain live (currently Surface, so refinement can
   * settle). The shared preference remains editable for the next live home. */
  private automaticMotionParked = false;
  private readonly colorModeRow: HTMLElement;
  /** The 4D Color select's wrapper — {@link colorModeRow}'s non-flat sibling
   * in the Scene color section: exactly one of the pair shows, and
   * `#rampPaletteRow` sits statically beneath them (gate and gated
   * co-located, with no DOM re-homing). */
  private readonly fourDColorRow: HTMLElement;
  /** The 4D depth-fade toggle's wrapper — renderStyleRow's non-flat sibling
   * in the Points Depth section. */
  private readonly fourDDepthFadeRow: HTMLElement;
  private readonly renderStyleRow: HTMLElement;
  private readonly depthDimensionalRefusal: HTMLElement;

  /**
   * The table-driven scalar controls (see control-spec.ts's SCALAR_CONTROLS),
   * bound to their live elements once in the constructor — replacing the old
   * per-control element fields. The constructor loop throws on any missing
   * element (via {@link byId}), so ui.test.ts's index.html coverage test
   * still guards every table id.
   */
  private readonly scalars = new Map<
    string,
    {
      spec: ScalarControlSpec;
      input: HTMLInputElement | HTMLSelectElement;
      label: HTMLElement | null;
      numeric: RangeNumberControl | null;
    }
  >();

  /** The ramp editor rows shown under the background/flame/solid/
   * solid-ramp/surface/ramp palette `<select>`s once set to Custom: the
   * row's strip plus one {@link RampEditor}. All six read/write the SAME
   * shared `AppState.customPalette` slot (see
   * {@link syncCustomPaletteEditors}) — only which row is visible differs,
   * keyed on that palette select's own paletteId (background/flame/solid/
   * surface) or `rampPaletteId` (solid-ramp/ramp). */
  private readonly customPaletteEditors: Record<
    CustomPaletteEditorKind,
    { row: HTMLElement; editor: RampEditor }
  >;

  /** The Balloon's one Custom editor, backed by its independent slot. */
  private readonly balloonCustomPaletteEditor: {
    row: HTMLElement;
    editor: RampEditor;
  };

  /** Per-mode fallback for the accordion when the previously open section is
   * no longer applicable after a renderer switch. A still-visible open
   * section wins and survives the switch; otherwise this restores the mode's
   * last contextual choice/default. `""` = the user deliberately collapsed
   * everything in that mode. Session-only, like `renderMode` itself. */
  private readonly openSectionByMode: Record<RenderMode, string> = {
    points: "presetSection",
    flame: "flameToneSection",
    solid: "solidColorSection",
    surface: "surfaceColorSection",
    glass: "glassSection",
  };

  /** The render mode {@link updateLabels} last saw — its change is what
   * triggers the accordion restore above. */
  private sectionMode: RenderMode = "points";

  private editor: EditorState | null = null;
  private finalSwirlRadiusState: FinalSwirlRadiusState | null = null;

  /**
   * Session memory of which transform-editor group is open. Every
   * fresh selection restores it, so tuning Rotation across several transforms
   * doesn't mean reopening the group at each one.
   *
   * `null` = the user has never chosen, which is where the 4D group's own rule
   * still applies: a transform that already carries a `w` extension opens on
   * "4D", so a system authored by preset or URL hash shows its 4D values
   * instead of hiding them a click away. Once a choice exists it wins — the
   * same "never fight a manual toggle mid-session" line that rule was written
   * on.
   */
  private editorOpenGroup: string | null = null;

  /** Pending {@link flashToast} auto-hide, cleared/rearmed on each toast. */
  private toastTimer: ReturnType<typeof setTimeout> | null = null;

  // The auto-hide pause (WCAG 2.2.1): while the pointer is over the toast
  // or focus is inside it (Tab reaches an action toast's Undo), the
  // countdown holds — the actionable toast is the ONLY recovery path
  // after a collection/keyframe delete, and 6s is not enough to hear the
  // announcement, navigate there and press it. Leaving re-arms a full
  // countdown. Both flags reset on every fresh toast and on hide, so a
  // boundary event a browser drops (an element hidden under a parked
  // pointer fires no mouseleave) can never wedge a later toast open.
  private toastHovered = false;
  private toastFocused = false;

  /**
   * The single document keydown listener behind every modal,
   * attached only while {@link modalStack} is non-empty — armed by
   * {@link trapModalFocus}, dropped by {@link releaseModalFocus} — so it
   * never lingers or double-binds. Replaces four hand-copied per-modal
   * handlers that each restated the stacking rule with a pairwise
   * `exportModalOpen()`/`siblingModalOpen()` guard.
   *
   * Escape and Tab read OPPOSITE ends of {@link modalStack}, which is that
   * same stacking rule generalized rather than flattened. Tab is the
   * shared focus trap ({@link cycleModalFocus}) and always cycles the
   * NEWEST entry's ring: once the export modal stacks over a sibling, it is
   * what the user is actually looking at, and the only one Tab may reach.
   * Escape always goes to the OLDEST entry instead: a sibling's
   * Escape-to-close must survive a multi-minute export stacked above it —
   * the exact accident that rule fixed, where an Escape aimed at the
   * sibling used to also abort the export. Because the export modal can
   * only ever stack OVER an already-open sibling, never under one —
   * opening a sibling needs a button the export modal's own focus trap and
   * full-viewport backdrop (unbound, but still there to catch every click)
   * put out of reach while it is up — the oldest entry is always that
   * sibling when one is open, and the export modal itself otherwise. So the
   * export entry's own Escape action (armed in {@link showExportProgress})
   * needs no sibling check of its own: it is only ever consulted when it IS
   * the oldest entry, i.e. when there is no sibling left to defer to.
   */
  private readonly onModalStackKeydown = (e: KeyboardEvent): void => {
    if (this.modalStack.length === 0) return;
    if (e.key === "Escape") {
      this.modalStack[0].onEscape();
      return;
    }
    if (e.key === "Tab") {
      this.cycleModalFocus(
        this.modalStack[this.modalStack.length - 1].modal,
        e,
      );
    }
  };

  /** Whether the blocking export modal is on screen — read off the
   * `hidden` class, this project's one display idiom, like
   * {@link mutationsOpen}. {@link releaseModalFocus} is its one remaining
   * reader (the shared modal stack retired the keydown handlers' own
   * copies): it still needs to know whether export sits above the modal
   * that is closing, to hand off its opener rather than restore focus
   * behind a scrim. */
  private exportModalOpen(): boolean {
    return !this.exportModal.classList.contains("hidden");
  }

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
    this.helpTitle = this.byId("helpTitle");
    this.panelTitle = this.byId("panelTitle");
    this.helpText = this.byId("helpText");
    this.pointCount = this.byId("pointCount");
    this.legend = this.byId("legend");
    this.legendBar = this.byId("legendBar");
    this.legendLabels = this.byId("legendLabels");
    this.legendLabelLow = this.byId("legendLabelLow");
    this.legendLabelMid = this.byId("legendLabelMid");
    this.legendLabelHigh = this.byId("legendLabelHigh");
    this.legendSwatches = this.byId("legendSwatches");
    this.menuToggle = this.byId("menuToggle");
    this.backdrop = this.byId("backdrop");
    this.panel = this.byId("panel");
    this.transformCount = this.byId("transformCount");
    this.transformTimingHint = this.byId("transformTimingHint");
    this.transformList = this.byId("transformList");
    this.addBtn = this.byId("addBtn");
    this.addEmitterSelect = this.byId("addEmitterSelect");
    this.appendBundledShapeOptions(
      this.addEmitterSelect,
      BUNDLED_EMITTER_SHAPES,
      "custom",
    );
    this.removeBtn = this.byId("removeBtn");
    this.undoBtn = this.byId("undoBtn");
    this.redoBtn = this.byId("redoBtn");
    this.presetSelect = this.byId("presetSelect");
    // The Lit interiors group rides the preset menu itself: one
    // "Replace with preset" door rather than a second select beside it. The
    // entries are minted here so SURFACE_LIGHTING_STARTERS stays the single
    // source of their ids and labels (index.html owns the PRESET names the
    // same way, one list each).
    this.surfaceLightingStarterGroup = this.byId<HTMLOptGroupElement>(
      "surfaceLightingStarterGroup",
    );
    for (const entry of SURFACE_LIGHTING_STARTERS) {
      const option = doc.createElement("option");
      option.value = surfaceLightingStarterValue(entry.id);
      option.textContent = entry.label;
      this.surfaceLightingStarterGroup.appendChild(option);
    }
    // The Glass transmission group: the same door, one group over, minted
    // from SURFACE_TRANSMISSION_STARTERS so ids and labels keep one
    // definition.
    this.surfaceTransmissionStarterGroup = this.byId<HTMLOptGroupElement>(
      "surfaceTransmissionStarterGroup",
    );
    for (const entry of SURFACE_TRANSMISSION_STARTERS) {
      const option = doc.createElement("option");
      option.value = surfaceTransmissionStarterValue(entry.id);
      option.textContent = entry.label;
      this.surfaceTransmissionStarterGroup.appendChild(option);
    }
    // Every entry the menu loads, starters included, with its name as
    // shown (the markup's line breaks collapsed), so a mark comes and goes
    // without touching the name.
    this.presetEntries = Array.from(
      this.presetSelect.querySelectorAll("option"),
    )
      .filter((option) => option.value !== "")
      .map((option) => ({
        option,
        name: (option.textContent ?? "").replace(/\s+/g, " ").trim(),
      }));
    this.presetSection = this.byId<HTMLDetailsElement>("presetSection");
    this.presetMorphHint = this.byId("presetMorphHint");
    this.presetSection.addEventListener("toggle", () =>
      this.handlers?.onPresetSectionToggle?.(),
    );
    this.surfaceLightingControls = new SurfaceLightingControls(
      this.byId("surfaceAuthoredLightingControls"),
      this.byId("surfaceAuthoredLightingNote"),
      (lighting, phase) => this.handlers?.onSurfaceLighting?.(lighting, phase),
    );
    this.byId("surfaceAuthoredLightingSection").addEventListener("toggle", () =>
      this.handlers?.onSurfaceLightingGuides?.(),
    );
    this.surfaceLightingDisclosure = this.byId("surfaceLightingDisclosure");
    this.surpriseBtn = this.byId("surpriseBtn");
    this.driftBtn = this.byId("driftBtn");
    this.driftTitle = this.driftBtn.title;
    this.regenerateBtn = this.byId("regenerateBtn");
    this.savePngBtn = this.byId("savePngBtn");
    this.savePngTitle = this.savePngBtn.title;
    this.recordVideoBtn = this.byId("recordVideoBtn");
    this.recordVideoBtn.classList.toggle("hidden", !videoCaptureSupported());
    this.recordMotionBtn = this.byId("recordMotionBtn");
    this.motionClipDurationSlider = this.byId("motionClipDurationSlider");
    this.motionClipDurationLabel = this.byId("motionClipDurationLabel");
    this.motionClipFpsSlider = this.byId("motionClipFpsSlider");
    this.motionClipFpsLabel = this.byId("motionClipFpsLabel");
    this.timelineExportFpsSlider = this.byId("timelineExportFpsSlider");
    this.timelineExportFpsLabel = this.byId("timelineExportFpsLabel");
    this.saveSceneFileBtn = this.byId("saveSceneFileBtn");
    this.saveSceneFileTitle = this.saveSceneFileBtn.title;
    this.saveFlameFileBtn = this.byId("saveFlameFileBtn");
    this.saveCollectionBtn = this.byId("saveCollectionBtn");
    this.galleryBtn = this.byId("galleryBtn");
    this.copyLinkBtn = this.byId("copyLinkBtn");
    this.copyLinkTitle = this.copyLinkBtn.title;
    this.describeSceneBtn = this.byId("describeSceneBtn");
    this.describeModal = this.byId("describeModal");
    this.describeBackdrop = this.byId("describeBackdrop");
    this.describeCloseBtn = this.byId("describeCloseBtn");
    this.describeText = this.byId("describeText");
    this.describeChars = this.byId("describeChars");
    this.describeRerollBtn = this.byId("describeRerollBtn");
    this.describeCopyBtn = this.byId("describeCopyBtn");
    this.describeIncludeLink = this.byId("describeIncludeLink");
    this.describeLinkOption = this.byId("describeLinkOption");
    this.localAssetShareNote = this.byId("localAssetShareNote");
    this.exportCollectionBtn = this.byId("exportCollectionBtn");
    this.exportCollectionTitle = this.exportCollectionBtn.title;
    this.exportCollectionNote = this.byId("exportCollectionNote");
    this.importFileBtn = this.byId("importFileBtn");
    this.importFileInput = this.byId("importFileInput");
    this.collectionCount = this.byId("collectionCount");
    this.galleryModal = this.byId("galleryModal");
    this.galleryBackdrop = this.byId("galleryBackdrop");
    this.galleryCloseBtn = this.byId("galleryCloseBtn");
    this.galleryDriftBtn = this.byId("galleryDriftBtn");
    this.galleryDriftTitle = this.galleryDriftBtn.title;
    this.galleryDriftNote = this.byId("galleryDriftNote");
    this.galleryGrid = this.byId("galleryGrid");
    this.galleryEmpty = this.byId("galleryEmpty");
    this.timelineAddBtn = this.byId("timelineAddBtn");
    this.timelinePlayBtn = this.byId("timelinePlayBtn");
    this.timelinePlayTitle = this.timelinePlayBtn.title;
    this.timelineExportBtn = this.byId("timelineExportBtn");
    this.timelineExportTitle = this.timelineExportBtn.title;
    this.timelineNote = this.byId("timelineNote");
    this.exportTimelineBtn = this.byId("exportTimelineBtn");
    this.exportTimelineTitle = this.exportTimelineBtn.title;
    // Visible when EITHER capture path exists: the realtime MediaRecorder
    // capture, or the offline frame-exact WebCodecs export — main.ts's
    // onTimelineExport routes between them.
    this.timelineExportBtn.classList.toggle(
      "hidden",
      !videoCaptureSupported() && !offlineExportSupported(),
    );
    this.timelineStatus = this.byId("timelineStatus");
    this.timelineNextLeg = this.byId("timelineNextLeg");
    this.timelineList = this.byId("timelineList");
    this.timelineEmpty = this.byId("timelineEmpty");
    this.mutateBtn = this.byId("mutateBtn");
    this.mutationModal = this.byId("mutationModal");
    this.mutationBackdrop = this.byId("mutationBackdrop");
    this.mutationCloseBtn = this.byId("mutationCloseBtn");
    this.mutationAgainBtn = this.byId("mutationAgainBtn");
    this.mutationGrid = this.byId("mutationGrid");
    this.evolutionBackBtn = this.byId("evolutionBackBtn");
    this.evolutionForwardBtn = this.byId("evolutionForwardBtn");
    this.evolutionBranchSelect = this.byId("evolutionBranchSelect");
    this.evolutionPruneBtn = this.byId("evolutionPruneBtn");
    this.evolutionResetBtn = this.byId("evolutionResetBtn");
    this.evolutionSaveBtn = this.byId("evolutionSaveBtn");
    this.evolutionStatus = this.byId("evolutionStatus");
    this.evolutionCount = this.byId("evolutionCount");
    this.evolutionSurfaceCompatible = this.byId("evolutionSurfaceCompatible");
    this.evolutionSurfaceCompatibilityNote = this.byId(
      "evolutionSurfaceCompatibilityNote",
    );
    this.evolutionComparePinA = this.byId("evolutionComparePinA");
    this.evolutionComparePinB = this.byId("evolutionComparePinB");
    this.evolutionCompareShowA = this.byId("evolutionCompareShowA");
    this.evolutionCompareShowB = this.byId("evolutionCompareShowB");
    this.evolutionCompareClearA = this.byId("evolutionCompareClearA");
    this.evolutionCompareClearB = this.byId("evolutionCompareClearB");
    this.evolutionCompareLabelA = this.byId("evolutionCompareLabelA");
    this.evolutionCompareLabelB = this.byId("evolutionCompareLabelB");
    this.evolutionCompareCollectionSelect = this.byId(
      "evolutionCompareCollectionSelect",
    );
    this.evolutionCompareCollectionPinA = this.byId(
      "evolutionCompareCollectionPinA",
    );
    this.evolutionCompareCollectionPinB = this.byId(
      "evolutionCompareCollectionPinB",
    );
    this.evolutionCompareExit = this.byId("evolutionCompareExit");
    this.evolutionCompareAnimate = this.byId("evolutionCompareAnimate");
    this.evolutionCompare = this.byId("evolutionCompare");
    this.evolutionCompareSummary = this.byId("evolutionCompareTitle");
    this.evolutionCompareStatus = this.byId("evolutionCompareStatus");
    this.evolutionBreedOrder = this.byId("evolutionBreedOrder");
    this.evolutionBreedBtn = this.byId("evolutionBreedBtn");
    this.evolutionBreedStatus = this.byId("evolutionBreedStatus");
    this.evolutionLockInputs = Array.from(
      this.doc.querySelectorAll<HTMLInputElement>(
        "#evolutionLocks input[data-evolution-domain]",
      ),
    );
    this.toast = this.byId("toast");
    // Pause-on-hover/focus: the element is permanent, so the four
    // listeners bind once here rather than per flashToast. mouseenter only
    // ever fires on an actionable toast — the plain one keeps
    // `pointer-events: none` (see .toast/.toast-actionable in style.css) —
    // while focusin covers the keyboard route to the action button.
    this.toast.addEventListener("mouseenter", () => this.holdToast("hover"));
    this.toast.addEventListener("mouseleave", () => this.releaseToast("hover"));
    this.toast.addEventListener("focusin", () => this.holdToast("focus"));
    this.toast.addEventListener("focusout", () => this.releaseToast("focus"));
    this.aboutBtn = this.byId("aboutBtn");
    this.aboutModal = this.byId("aboutModal");
    this.aboutBackdrop = this.byId("aboutBackdrop");
    this.aboutCloseBtn = this.byId("aboutCloseBtn");
    this.aboutWatchBtn = this.byId("aboutWatchBtn");
    this.watchBuildBtn = this.byId("watchBuildBtn");
    this.replayCaption = this.byId("replayCaption");
    this.clipExportStatus = this.byId("clipExportStatus");
    this.clipExportText = this.byId("clipExportText");
    this.clipExportBar = this.byId("clipExportBar");
    this.clipExportStopBtn = this.byId<HTMLButtonElement>("clipExportStopBtn");
    this.clipExportDismissBtn = this.byId<HTMLButtonElement>(
      "clipExportDismissBtn",
    );
    this.exportModal = this.byId("exportModal");
    this.exportTitle = this.byId("exportTitle");
    this.exportDetail = this.byId("exportDetail");
    this.exportProgress = this.byId("exportProgress");
    this.exportCancelBtn = this.byId("exportCancelBtn");
    this.exportDeliverBtn = this.byId("exportDeliverBtn");
    // ...and straight back out. index.html declares the button so the
    // dialog's full vocabulary — both its actions, in their order, with
    // their classes — stays readable in the markup; this makes the DEFAULT
    // state the true one. showExportProgress re-inserts it for a run that
    // offers the action, and takes it out again for one that does not.
    this.exportDeliverBtn.remove();
    this.glowBrightnessRow = this.byId("glowBrightnessRow");
    this.balloonEchoCheckbox = this.byId("balloonEchoCheckbox");
    this.balloonTimingHint = this.byId("balloonTimingHint");
    this.balloonNote = this.byId("balloonNote");
    this.balloonPaletteSelect = this.byId("balloonPalette");
    this.balloonRadiusRow = this.byId("balloonRadiusRow");
    this.balloonInflateButton = this.byId("balloonInflateButton");
    this.balloonTintRow = this.byId("balloonTintRow");
    this.balloonTintColorInput = this.byId("balloonTintColor");
    this.colorGammaRow = this.byId("colorGammaRow");
    this.colorTimingHint = this.byId("colorTimingHint");
    this.rampPaletteRow = this.byId("rampPaletteRow");
    this.positionColorsRow = this.byId("positionColorsRow");
    this.colorDimensionalRefusal = this.byId("colorDimensionalRefusal");
    this.positionAxisInputs = {
      x: this.byId("positionAxisX"),
      y: this.byId("positionAxisY"),
      z: this.byId("positionAxisZ"),
    };
    this.positionColorsResetBtn = this.byId("positionColorsReset");
    this.solidColorModeRow = this.byId("solidColorModeRow");
    this.solidFourDColorRow = this.byId("solidFourDColorRow");
    this.solidOrbitPaletteRow = this.byId("solidOrbitPaletteRow");
    this.solidRampPaletteRow = this.byId("solidRampPaletteRow");
    this.solidPositionColorsRow = this.byId("solidPositionColorsRow");
    this.solidColorGammaRow = this.byId("solidColorGammaRow");
    this.solidPositionAxisInputs = {
      x: this.byId("solidPositionAxisX"),
      y: this.byId("solidPositionAxisY"),
      z: this.byId("solidPositionAxisZ"),
    };
    this.solidPositionColorsResetBtn = this.byId("solidPositionColorsReset");
    this.backgroundShapeRow = this.byId("backgroundShapeRow");
    this.backgroundFlamePaletteRow = this.byId("backgroundFlamePaletteRow");
    this.backgroundCustomRow = this.byId("backgroundCustomRow");
    this.backgroundInputs = {
      top: this.byId("backgroundTop"),
      bottom: this.byId("backgroundBottom"),
    };
    this.backgroundStopInputs = this.byId("backgroundStopInputs");
    this.backgroundStopNames = {
      top: this.byId("backgroundTopName"),
      bottom: this.byId("backgroundBottomName"),
    };
    this.backgroundStopLabelEls = {
      top: this.byId("backgroundTopLabel"),
      bottom: this.byId("backgroundBottomLabel"),
    };
    this.fogSlider = this.byId("fogSlider");
    this.fogTintColorInput = this.byId("fogTintColor");
    this.fogTintStrengthInput = this.byId("fogTintStrength");
    this.fogNote = this.byId("fogNote");
    this.symmetryEditHint = this.byId("symmetryEditHint");
    this.tilingControls = this.byId("tilingControls");
    this.tilingTimingHint = this.byId("tilingTimingHint");
    this.tilingNote = this.byId("tilingNote");
    this.tilingGroupRow = this.byId("tilingGroupRow");
    this.tilingCellScaleRow = this.byId("tilingCellScaleRow");
    this.scheduleSource = this.byId("scheduleSource");
    this.scheduleSourceSaved = this.byId("scheduleSourceSaved");
    this.scheduleSnapshotBtn = this.byId("scheduleSnapshotBtn");
    this.scheduleDepthSlider = this.byId("scheduleDepthSlider");
    this.scheduleDepthLabel = this.byId("scheduleDepthLabel");
    this.depthLiftEditHint = this.byId("depthLiftEditHint");
    this.depthLiftDormantNote = this.byId("depthLiftDormantNote");
    this.scheduleEditHint = this.byId("scheduleEditHint");
    // The sentinel the picker shows while a block is installed (the
    // document stores B's MAPS, not their source, so no source name can be
    // honestly re-selected after a reload/undo).
    const installedOption =
      this.scheduleSource.querySelector<HTMLOptionElement>(
        'option[value="__installed"]',
      );
    if (!installedOption) {
      throw new Error("Missing #scheduleSource option __installed");
    }
    this.scheduleInstalledOption = installedOption;
    // The Presets group clones the preset menu's own entries — index.html's
    // option list stays the single source of preset display names (the
    // same list ui.test.ts pins against PRESET_NAMES) — value-prefixed so
    // main.ts can tell a preset source from a saved-scene one.
    const schedulePresetsGroup = this.byId<HTMLOptGroupElement>(
      "scheduleSourcePresets",
    );
    this.combineSystemsCheckbox = this.byId("combineSystemsCheckbox");
    this.combineSystemsGroup = this.byId("combineSystemsGroup");
    this.xaosAddSource = this.byId("xaosAddSource");
    this.xaosAddSourceSaved = this.byId("xaosAddSourceSaved");
    this.xaosBalanceWeights = this.byId("xaosBalanceWeights");
    this.xaosEditHint = this.byId("xaosEditHint");
    this.xaosLeakRows = this.byId("xaosLeakRows");
    this.xaosMatrixNote = this.byId("xaosMatrixNote");
    this.xaosMatrixContainer = this.byId("xaosMatrixContainer");
    // Both composition pickers use independent DOM options and handlers, but
    // share this one clone operation and source vocabulary. The preset menu
    // remains the source of display names; main.ts's resolver reads the same
    // `preset:<key>` values from either picker.
    const xaosPresetsGroup = this.byId<HTMLOptGroupElement>(
      "xaosAddSourcePresets",
    );
    const appendPresetSources = (group: HTMLOptGroupElement): void => {
      for (const option of Array.from(
        this.presetSelect.querySelectorAll("option"),
      )) {
        if (!option.value) continue;
        // The Lit interiors entries live in that menu but are not systems a
        // composition can take as a source — they are whole scene documents,
        // and `resolveScheduleSourceTransforms` reads `preset:`/`saved:` keys
        // only, so a cloned `preset:starter:…` would resolve to nothing.
        // The Glass transmission starters share the exclusion (same split,
        // one prefix over).
        if (option.value.startsWith(SURFACE_LIGHTING_STARTER_PREFIX)) continue;
        if (option.value.startsWith(SURFACE_TRANSMISSION_STARTER_PREFIX)) {
          continue;
        }
        const clone = this.doc.createElement("option");
        clone.value = `preset:${option.value}`;
        clone.textContent = option.textContent;
        group.appendChild(clone);
      }
    };
    appendPresetSources(schedulePresetsGroup);
    appendPresetSources(xaosPresetsGroup);
    this.finalTransformToggle = this.byId("finalTransformToggle");
    this.transformEditor = this.byId("transformEditor");
    this.pointsSections = [
      this.byId<HTMLDetailsElement>("cloudSection"),
      this.byId<HTMLDetailsElement>("colorSection"),
      this.byId<HTMLDetailsElement>("pointsDepthSection"),
    ];
    this.flameSections = [
      this.byId<HTMLDetailsElement>("flameToneSection"),
      this.byId<HTMLDetailsElement>("flameBlurSection"),
    ];
    this.solidSections = [
      this.byId<HTMLDetailsElement>("solidColorSection"),
      this.byId<HTMLDetailsElement>("solidSurfaceSection"),
      this.byId<HTMLDetailsElement>("solidLightingSection"),
      this.byId<HTMLDetailsElement>("solidFloorSection"),
    ];
    this.surfaceCondensationSection = this.byId<HTMLDetailsElement>(
      "surfaceCondensationSection",
    );
    this.surfaceTrapSection =
      this.byId<HTMLDetailsElement>("surfaceTrapSection");
    this.chainTwistSection = this.byId<HTMLDetailsElement>("chainTwistSection");
    this.chainTwist4DRows = this.byId("chainTwist4DRows");
    this.mengerTwistSection =
      this.byId<HTMLDetailsElement>("mengerTwistSection");
    this.mengerTwistControls = this.byId("mengerTwistControls");
    this.mengerTwistNote = this.byId("mengerTwistNote");
    this.mengerTwist4DRows = this.byId("mengerTwist4DRows");
    this.surfaceRendererLightingGroup = this.byId(
      "surfaceRendererLightingGroup",
    );
    this.surfaceSections = [
      this.byId<HTMLDetailsElement>("surfaceColorSection"),
      this.surfaceCondensationSection,
      this.surfaceTrapSection,
      this.byId<HTMLDetailsElement>("surfaceDepthSection"),
      this.byId<HTMLDetailsElement>("surfaceFloorSection"),
    ];
    this.modeButtons = {
      points: this.byId("modePointsBtn"),
      flame: this.byId("modeFlameBtn"),
      solid: this.byId("modeSolidBtn"),
      surface: this.byId("modeSurfaceBtn"),
      glass: this.byId("modeGlassBtn"),
    };
    this.softwareRendererNote = this.byId("softwareRendererNote");
    this.renderProgressAnnouncer = this.byId("renderProgressAnnouncer");
    this.flameStatus = this.byId("flameStatus");
    this.solidStatus = this.byId("solidStatus");
    this.surfaceStatus = this.byId("surfaceStatus");
    this.glassSection = this.byId("glassSection");
    this.glassStatus = this.byId("glassStatus");
    this.glassProgress = this.byId("glassProgress");
    this.glassZoomNote = this.byId("glassZoomNote");
    this.glassColorStrengthRow = this.byId("glassColorStrengthRow");
    this.sphereInversionControls = this.byId("sphereInversionControls");
    this.sphereInversionTimingHint = this.byId("sphereInversionTimingHint");
    this.sphereInversionNote = this.byId("sphereInversionNote");
    this.glassSolidDepthRow = this.byId("glassSolidDepthRow");
    this.glassSolidDepthNote = this.byId("glassSolidDepthNote");
    this.glassSolidNote = this.byId("glassSolidNote");
    this.sphereInversionSizeRow = this.byId("sphereInversionSizeRow");
    this.sphereInversionSizeCaption = this.byId("sphereInversionSizeCaption");
    this.sphereInversionRows = {
      thickness: this.byId("sphereInversionThicknessRow"),
      cutRadius: this.byId("sphereInversionCutRadiusRow"),
      cutOffset: this.byId("sphereInversionCutOffsetRow"),
    };
    this.sphereInversionNotes = {
      arrangement: this.byId("sphereInversionArrangementNote"),
      radiusFraction: this.byId("sphereInversionRadiusNote"),
      kind: this.byId("sphereInversionKindNote"),
      size: this.byId("sphereInversionSizeNote"),
      thickness: this.byId("sphereInversionThicknessNote"),
      cutRadius: this.byId("sphereInversionCutRadiusNote"),
      cutOffset: this.byId("sphereInversionCutOffsetNote"),
      seed: this.byId("sphereInversionSeedNote"),
      depth: this.byId("sphereInversionDepthNote"),
    };
    this.finalLensNote = this.byId("finalLensNote");
    this.sphereInversionDormantSections = [
      ["transformsSection", "transformsDormantNote"],
      ["xaosSection", "xaosDormantNote"],
      ["symmetrySection", "symmetryDormantNote"],
      ["scheduleSection", "scheduleDormantNote"],
    ].map(([section, note]) => ({
      section: this.byId(section),
      note: this.byId(note),
    }));
    this.sphairahedronSection = this.byId<HTMLDetailsElement>(
      "sphairahedronSection",
    );
    this.sphairahedronControls = this.byId("sphairahedronControls");
    this.sphairahedronNote = this.byId("sphairahedronNote");
    this.sphairahedronPickButton = this.byId<HTMLButtonElement>(
      "sphairahedronPickButton",
    );
    for (let face = 0; face < 6; face++) {
      const select = this.byId<HTMLSelectElement>(
        `sphairahedronFaceFinish${face}`,
      );
      // The options: Classic plus the FINISH-ONLY bundles — Glass excluded,
      // it carries the optics the family refuses. The disabled Custom
      // option names a non-bundle authored value; it can be shown, never
      // chosen (the transform group's pattern).
      for (const entry of FINISH_BUNDLES.filter((bundle) => !bundle.optics)) {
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
        this.byId(`sphairahedronFaceFinishRow${face}`),
      );
      this.sphairahedronFaceFinishLabels.push(
        this.byId(`sphairahedronFaceFinishLabel${face}`),
      );
    }
    this.sphairahedronRows = {
      za: this.byId("sphairahedronZaRow"),
      zb: this.byId("sphairahedronZbRow"),
      z2: this.byId("sphairahedronZ2Row"),
      inversion: this.byId("sphairahedronInversionRows"),
      cw: this.byId("sphairahedronCwRow"),
    };
    this.sphairahedronNotes = {
      family: this.byId("sphairahedronFamilyNote"),
      za: this.byId("sphairahedronZaNote"),
      zb: this.byId("sphairahedronZbNote"),
      z2: this.byId("sphairahedronZ2Note"),
      finite: this.byId("sphairahedronFiniteNote"),
      pick: this.byId("sphairahedronPickNote"),
      finishes: this.byId("sphairahedronFaceFinishNote"),
      "inversion.cx": this.byId("sphairahedronCxNote"),
      "inversion.cy": this.byId("sphairahedronCyNote"),
      "inversion.cz": this.byId("sphairahedronCzNote"),
      "inversion.cw": this.byId("sphairahedronCwNote"),
      "inversion.r": this.byId("sphairahedronRNote"),
    };
    this.surfaceEligibilityRecoveryBtn = this.byId(
      "surfaceEligibilityRecoveryBtn",
    );
    this.surfaceProgress = this.byId("surfaceProgress");
    this.surfacePreviewToggle = this.byId("surfacePreviewToggle");
    this.lightMarkersRow = this.byId("lightMarkersRow");
    this.lightMarkersToggle = this.byId("lightMarkersToggle");
    this.surfaceSkipPreviewBtn = this.byId("surfaceSkipPreviewBtn");
    this.rendererQualityControls = {
      points: this.byId("pointsQualityControls"),
      flame: this.byId("flameQualityControls"),
      solid: this.byId("solidQualityControls"),
      surface: this.byId("surfaceQualityControls"),
    };
    this.adaptiveResolutionRow = this.byId("adaptiveResolutionRow");
    this.surfaceAntialiasNote = this.byId("surfaceAntialiasNote");
    this.captureSizeTimingHint = this.byId("captureSizeTimingHint");
    this.flameSupersampleNote = this.byId("flameSupersampleNote");
    this.flameBackendNote = this.byId("flameBackendNote");
    this.flameProgress = this.byId("flameProgress");
    this.solidResolutionNote = this.byId("solidResolutionNote");
    this.solidProgress = this.byId("solidProgress");
    this.surfacePaletteRow = this.byId("surfacePaletteRow");
    this.surfaceColorSpeedRow = this.byId("surfaceColorSpeedRow");
    this.surfaceCondensationCustom = this.byId("surfaceCondensationCustom");
    this.surfaceTrapControls = this.byId("surfaceTrapControls");
    this.surfaceTrapPrimitiveEditor = this.byId("surfaceTrapPrimitiveEditor");
    this.surfaceTrapThresholdRow = this.byId("surfaceTrapThresholdRow");
    this.surfaceTrapGeometryRow = this.byId("surfaceTrapGeometryRow");
    this.surfaceTrapGeometryLevels = this.byId("surfaceTrapGeometryLevels");
    this.surfaceTrapGeometryCustom = this.byId("surfaceTrapGeometryCustom");
    this.surfaceGroundPlaneCheckbox = this.byId("surfaceGroundPlaneCheckbox");
    this.surfaceGroundPlaneNote = this.byId("surfaceGroundPlaneNote");
    this.surfaceGroundPlaneDependentRows = [
      this.byId("surfaceFloorPaletteTieRow"),
      this.byId("surfaceFloorPatternRow"),
      this.byId("surfaceFloorTileScaleRow"),
      this.byId("surfaceFloorEmissionRow"),
    ];
    this.surfaceFloorPentagridRows = [
      "surfaceFloorPentagridShift0Row",
      "surfaceFloorPentagridShift1Row",
      "surfaceFloorPentagridShift2Row",
      "surfaceFloorPentagridShift3Row",
      "surfaceFloorPentagridShift4Row",
      "surfaceFloorPentagridRotationRow",
      "surfaceFloorPentagridRuleRow",
      "surfaceFloorPentagridPaletteRow",
      "surfaceFloorPentagridGroutRow",
    ].map((id) => this.byId(id));
    this.flameHighlightPowerRow = this.byId("flameHighlightPowerRow");
    this.flameHighlightHint = this.byId("flameHighlightHint");
    this.solidFloorDependentRows = [
      this.byId("solidFloorPaletteTieRow"),
      this.byId("solidFloorPatternRow"),
      this.byId("solidFloorTileScaleRow"),
      this.byId("solidFloorEmissionRow"),
    ];
    this.solidFloorPentagridRows = [
      "solidFloorPentagridShift0Row",
      "solidFloorPentagridShift1Row",
      "solidFloorPentagridShift2Row",
      "solidFloorPentagridShift3Row",
      "solidFloorPentagridShift4Row",
      "solidFloorPentagridRotationRow",
      "solidFloorPentagridRuleRow",
      "solidFloorPentagridPaletteRow",
      "solidFloorPentagridGroutRow",
    ].map((id) => this.byId(id));
    this.viewControls = this.byId("viewControls");
    this.pointsLayoutRow = this.byId("pointsLayoutRow");
    this.pointsParallelViewsControls = this.byId("pointsParallelViewsControls");
    this.pointsParallelViewsToggle = this.byId("pointsParallelViewsToggle");
    this.pointsParallelViewsNote = this.byId("pointsParallelViewsNote");
    this.pointsViewGrid = this.byId("pointsViewGrid");
    this.pointsLayoutButtons = {
      single: this.byId("pointsSingleViewBtn"),
      four: this.byId("pointsFourViewBtn"),
    };
    this.threeDSavedViewScope = this.byId("threeDSavedViewScope");
    this.fourDSavedViewScope = this.byId("fourDSavedViewScope");
    this.continuousZoomRow = this.byId("continuousZoomRow");
    this.continuousZoomToggle = this.byId("continuousZoomToggle");
    this.continuousZoomUnavailableNote = this.byId(
      "continuousZoomUnavailableNote",
    );
    this.continuousZoomControls = this.byId("continuousZoomControls");
    this.continuousZoomStatus = this.byId("continuousZoomStatus");
    this.continuousZoomResetBtn = this.byId("continuousZoomResetBtn");
    this.fourDSliceToggle = this.byId("fourDSliceToggle");
    this.fourDSliceToggleRow = this.byId("fourDSliceToggleRow");
    this.fourDSliceRow = this.byId("fourDSliceRow");
    this.fourDSliceSlider = this.byId("fourDSliceSlider");
    this.fourDSliceLabel = this.byId("fourDSliceLabel");
    this.fourDSliceThicknessRow = this.byId("fourDSliceThicknessRow");
    this.fourDSliceThicknessUnavailableNote = this.byId(
      "fourDSliceThicknessUnavailableNote",
    );
    this.fourDSliceThicknessSlider = this.byId("fourDSliceThicknessSlider");
    this.fourDSliceThicknessLabel = this.byId("fourDSliceThicknessLabel");
    this.fourDSliceRelColorToggle = this.byId("fourDSliceRelColorToggle");
    this.fourDSliceRelColorRow = this.byId("fourDSliceRelColorRow");
    this.autoMotionToggle = this.byId("autoMotionToggle");
    this.autoOrbitRow = this.byId("autoOrbitRow");
    this.autoOrbitSpeedSlider = this.byId("autoOrbitSpeedSlider");
    this.autoOrbitSpeedLabel = this.byId("autoOrbitSpeedLabel");
    this.fourDTumbleRow = this.byId("fourDTumbleRow");
    this.automaticMotionParkedHint = this.byId("automaticMotionParkedHint");
    this.fourDTumbleSpeedSlider = this.byId("fourDTumbleSpeedSlider");
    this.fourDTumbleSpeedLabel = this.byId("fourDTumbleSpeedLabel");
    this.scheduleDepthNumeric = enhanceRangeWithNumber(
      this.scheduleDepthSlider,
      {
        min: 0,
        max: 5,
        step: 1,
        ariaLabel: "Hybrid schedule depth exact value",
        onInput: (value, source) => {
          if (source === "number") {
            this.handlers?.onScheduleDepth(value, "input");
          }
        },
        onCommit: (value) => this.handlers?.onScheduleDepth(value, "commit"),
      },
    );
    const depthLiftRow = (id: string, limit: number, ariaLabel: string) => {
      const slider = this.byId<HTMLInputElement>(`${id}Slider`);
      return {
        slider,
        label: this.byId(`${id}Label`),
        numeric: enhanceRangeWithNumber(slider, {
          min: -limit,
          max: limit,
          step: 0.01,
          ariaLabel,
          onInput: (_value, source) => {
            if (source === "number") this.emitDepthLift("input");
          },
          onCommit: () => this.emitDepthLift("commit"),
        }),
      };
    };
    this.depthLiftRows = {
      z: depthLiftRow("depthLiftZ", 3, "Depth lift relief exact value"),
      w: depthLiftRow("depthLiftW", 3, "Depth lift 4D sheets exact value"),
      inflateZ: depthLiftRow(
        "depthLiftInflateZ",
        1.57,
        "Depth lift inflate exact value",
      ),
      inflateW: depthLiftRow(
        "depthLiftInflateW",
        1.57,
        "Depth lift 4D inflate exact value",
      ),
    };
    this.autoOrbitSpeedNumeric = enhanceRangeWithNumber(
      this.autoOrbitSpeedSlider,
      {
        min: 0.1,
        max: 3,
        step: 0.1,
        ariaLabel: "Orbit speed exact value",
        formatValue: (value) => value.toFixed(1),
        onInput: (value, source) => {
          if (source !== "number") return;
          this.autoOrbitSpeedLabel.textContent = `${value.toFixed(1)}×`;
          this.handlers?.onAutoOrbitSpeedInput(value);
        },
      },
    );
    this.fourDTumbleSpeedNumeric = enhanceRangeWithNumber(
      this.fourDTumbleSpeedSlider,
      {
        min: 0.1,
        max: 3,
        step: 0.1,
        ariaLabel: "Tumble speed exact value",
        formatValue: (value) => value.toFixed(1),
        onInput: (value, source) => {
          if (source !== "number") return;
          this.fourDTumbleSpeedLabel.textContent = `${value.toFixed(1)}×`;
          this.handlers?.onFourDTumbleSpeedInput(value);
        },
      },
    );
    this.fourDSliceNumeric = enhanceRangeWithNumber(this.fourDSliceSlider, {
      min: -1,
      max: 1,
      step: 0.01,
      ariaLabel: "Slice position exact value",
      formatValue: (value) => value.toFixed(2),
      onInput: (value, source) => {
        if (source !== "number") return;
        this.fourDSliceLabel.textContent = value.toFixed(2);
        this.handlers?.onFourDSliceInput(value);
      },
      onCommit: () => this.handlers?.onFourDSliceCommit(),
    });
    this.motionClipDurationNumeric = enhanceRangeWithNumber(
      this.motionClipDurationSlider,
      {
        min: 2,
        max: 60,
        step: 1,
        ariaLabel: "Clip length exact value",
        // The FIELD reads the bare number; the "Ns" unit is the label's.
        formatValue: (value) => String(Math.round(value)),
        onInput: (value, source) => {
          if (source !== "number") return;
          const seconds = Math.round(value);
          this.motionClipDurationLabel.textContent = `${String(seconds)}s`;
          this.handlers?.onMotionClipDurationInput(seconds);
        },
      },
    );
    this.motionClipFpsNumeric = enhanceRangeWithNumber(
      this.motionClipFpsSlider,
      {
        min: MOTION_CLIP_MIN_FPS,
        max: MOTION_CLIP_MAX_FPS,
        step: 1,
        ariaLabel: "Clip rate exact value",
        // The FIELD reads the bare number; the "fps" unit is the label's.
        formatValue: (value) => String(Math.round(value)),
        onInput: (value, source) => {
          if (source !== "number") return;
          const fps = Math.round(value);
          this.motionClipFpsLabel.textContent = `${String(fps)}fps`;
          this.handlers?.onMotionClipFpsInput(fps);
        },
      },
    );
    this.timelineExportFpsNumeric = enhanceRangeWithNumber(
      this.timelineExportFpsSlider,
      {
        min: MOTION_CLIP_MIN_FPS,
        max: MOTION_CLIP_MAX_FPS,
        step: 1,
        ariaLabel: "Timeline clip rate exact value",
        // The FIELD reads the bare number; the "fps" unit is the label's.
        formatValue: (value) => String(Math.round(value)),
        onInput: (value, source) => {
          if (source !== "number") return;
          const fps = Math.round(value);
          this.timelineExportFpsLabel.textContent = `${String(fps)}fps`;
          this.handlers?.onTimelineExportFpsInput(fps);
        },
      },
    );
    this.fourDSliceThicknessNumeric = enhanceRangeWithNumber(
      this.fourDSliceThicknessSlider,
      {
        min: 0,
        max: 0.5,
        step: 0.01,
        ariaLabel: "Slice thickness exact value",
        formatValue: (value) => value.toFixed(2),
        onInput: (value, source) => {
          if (source !== "number") return;
          this.fourDSliceThicknessLabel.textContent = value.toFixed(2);
          this.handlers?.onFourDSliceThicknessInput(value);
        },
      },
    );
    this.colorModeRow = this.byId("colorModeRow");
    this.fourDColorRow = this.byId("fourDColorRow");
    this.fourDDepthFadeRow = this.byId("fourDDepthFadeRow");
    this.renderStyleRow = this.byId("renderStyleRow");
    this.depthDimensionalRefusal = this.byId("depthDimensionalRefusal");
    for (const spec of SCALAR_CONTROLS) {
      const input = this.byId<HTMLInputElement | HTMLSelectElement>(spec.id);
      const numeric =
        spec.kind === "range" && input instanceof HTMLInputElement
          ? enhanceRangeWithNumber(input, {
              min: spec.numeric.min,
              max: spec.numeric.max,
              step: spec.numeric.step,
              allowedValues: spec.numeric.allowedValues,
              enforceStep: spec.numeric.enforceStep,
              widenToDraft: spec.numeric.widenToDraft === true,
              precision: spec.numeric.precision,
              adapter: {
                rangeToNumber: spec.numeric.rangeToNumber ?? ((value) => value),
                numberToRange: spec.numeric.numberToRange ?? ((value) => value),
              },
              ariaLabel: `${spec.numeric.accessibleLabel} exact value`,
              onInput: (value, source) => {
                if (source === "number") {
                  this.handlers?.onScalarControl(
                    spec,
                    value,
                    "input",
                    "number",
                  );
                }
              },
              onCommit: spec.commit
                ? (value) =>
                    this.handlers?.onScalarControl(
                      spec,
                      value,
                      "commit",
                      "number",
                    )
                : undefined,
            })
          : null;
      this.scalars.set(spec.id, {
        spec,
        input,
        label: spec.label ? this.byId(spec.label.id) : null,
        numeric,
      });
    }
    this.appendBundledShapeOptions(
      this.scalarSelect("surfaceTrapShape"),
      BUNDLED_TRAP_SHAPES,
      "custom",
    );
    this.appendBundledShapeOptions(
      this.scalarSelect("tilingClip"),
      BUNDLED_TILING_CLIP_SHAPES,
      "authored",
    );
    const tilingAuthoredClipOption = Array.from(
      this.scalarSelect("tilingClip").options,
    ).find((option) => option.value === "authored");
    if (!tilingAuthoredClipOption) {
      throw new Error("Missing #tilingClip option authored");
    }
    this.tilingAuthoredClipOption = tilingAuthoredClipOption;
    this.customPaletteEditors = {
      background: this.mountRampEditor("background"),
      flame: this.mountRampEditor("flame"),
      solid: this.mountRampEditor("solid"),
      solidRamp: this.mountRampEditor("solidRamp"),
      surface: this.mountRampEditor("surface"),
      ramp: this.mountRampEditor("ramp", "colorTimingHint"),
    };
    this.balloonCustomPaletteEditor = this.mountRampEditor(
      "balloon",
      "balloonTimingHint balloonNote",
    );

    // Panel accordion: the sections are exclusive-open <details
    // name="panel-section"> groups, so the browser owns which one is open
    // (plus the keyboard/AT semantics). Ui adds just two things on top: the
    // per-render-mode memory of the open section (recorded here, restored in
    // updateLabels), and a scroll re-anchor, because when the section that
    // just auto-closed sat ABOVE the tapped one, the collapse shifts the
    // tapped summary up — on a phone, clean out of view.
    for (const section of Array.from(
      this.panel.querySelectorAll<HTMLDetailsElement>("details.panel-section"),
    )) {
      section.addEventListener("toggle", () => {
        if (!section.open) {
          // A deliberate collapse (nothing left open) clears the mode's
          // memory; the auto-close half of an exclusive switch does not,
          // because the newly-opened section is already open in the DOM by
          // the time either element's toggle event fires. Nor does an
          // applicability close: updateLabels leaves .hidden on the section,
          // preserving its contextual memory for when that mode returns.
          if (
            !section.classList.contains("hidden") &&
            this.openSectionByMode[this.sectionMode] === section.id &&
            !this.panel.querySelector("details.panel-section[open]")
          ) {
            this.openSectionByMode[this.sectionMode] = "";
          }
          return;
        }
        this.openSectionByMode[this.sectionMode] = section.id;
        const summary = section.querySelector("summary");
        // jsdom implements neither requestAnimationFrame (without
        // pretendToBeVisual) nor scrollIntoView — and this is polish, not
        // correctness, so skip it quietly where it's unavailable.
        if (typeof summary?.scrollIntoView !== "function") return;
        this.doc.defaultView?.requestAnimationFrame?.(() => {
          // Re-anchor only while the panel is actually on screen. This
          // toggle also fires for PROGRAMMATIC opens — updateLabels'
          // per-mode accordion restore — which the drift show triggers on
          // every flame/solid leg with the panel closed, i.e. parked
          // off-screen at translateX(100%). scrollIntoView would then ask
          // the browser to reveal an off-screen-right element, and phone
          // browsers oblige by panning the viewport toward it (~86vw, the
          // panel's mobile width) — shoving the whole app off-screen until
          // a reload. A tap on a summary, the case this anchor exists for,
          // can only ever happen with the panel open. Checked at rAF time,
          // not toggle time: the panel could close in between.
          if (!this.panel.classList.contains("open")) return;
          summary.scrollIntoView({ block: "nearest" });
        });
      });
    }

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

  /** The live input element behind a table-driven control, for the few spots
   * outside the generic sync that need the element itself (e.g. the legend's
   * palette display names). Throws on an unknown id — a table id typo is a
   * programming error, same contract as {@link byId}. */
  private scalarInput(id: string): HTMLInputElement | HTMLSelectElement {
    const bound = this.scalars.get(id);
    if (!bound) throw new Error(`No scalar control spec for #${id}`);
    return bound.input;
  }

  /** Set an app-owned availability gate on a table control and its exact
   * companion together. Keeping this explicit avoids sampling the range
   * touch guard's one-frame suppression as if it were durable UI state. */
  private setScalarDisabled(id: string, disabled: boolean): void {
    const bound = this.scalars.get(id);
    if (!bound) throw new Error(`No scalar control spec for #${id}`);
    bound.input.disabled = disabled;
    bound.numeric?.setDisabled(disabled);
  }

  /** {@link scalarInput} narrowed to a `<select>` (for `.options` access). */
  private scalarSelect(id: string): HTMLSelectElement {
    const input = this.scalarInput(id);
    if (!(input instanceof HTMLSelectElement)) {
      throw new Error(`Scalar control #${id} is not a <select>`);
    }
    return input;
  }

  /** Insert registry-backed options immediately before an optional sentinel.
   * Static markup owns only classic/custom values, so an obsolete hard-coded
   * bundled option remains visible as a duplicate and fails the exact-option
   * contract tests instead of silently drifting from the registry. */
  private appendBundledShapeOptions(
    select: HTMLSelectElement,
    entries: readonly BundledShapeDefinition[],
    beforeValue?: string,
  ): void {
    const before = beforeValue
      ? Array.from(select.options).find(
          (option) => option.value === beforeValue,
        )
      : undefined;
    for (const entry of entries) {
      const option = this.doc.createElement("option");
      option.value = entry.kind;
      option.textContent = bundledShapeOptionLabel(entry);
      select.insertBefore(option, before ?? null);
    }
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
  private pairDynamicRange(options: {
    slider: HTMLInputElement;
    readout: HTMLElement;
    min: number;
    max: number;
    step: number;
    value: number;
    ariaLabel: string;
    adapter?: RangeNumberAdapter;
    /** Exact-entry precision; defaults to the step's decimals. */
    precision?: number;
    formatValue?: (value: number) => string;
    /** See `range-number-control.ts`: typed values beyond a convenience
     * span widen it instead of being refused. */
    widenToDraft?: boolean;
    widenLimit?: { min: number; max: number };
    onNumberInput(value: number): void;
    onNumberCommit?: (value: number) => void;
  }): RangeNumberControl {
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

  /** Read the three axis-color pickers as a PositionAxisColors, or null if any
   * fails to parse (can't happen for a real <input type="color">, whose
   * value is always a well-formed `#rrggbb`). */
  private readPositionAxisColors(inputs: {
    readonly x: HTMLInputElement;
    readonly y: HTMLInputElement;
    readonly z: HTMLInputElement;
  }): PositionAxisColors | null {
    const x = hexToRgb(inputs.x.value);
    const y = hexToRgb(inputs.y.value);
    const z = hexToRgb(inputs.z.value);
    if (!x || !y || !z) return null;
    return { x, y, z };
  }

  /** Read the two backdrop pickers as a BackgroundGradient, or null if
   * either fails to parse — the readPositionAxisColors contract, one row
   * over. */
  private readBackgroundCustom(): BackgroundGradient | null {
    const top = hexToRgb(this.backgroundInputs.top.value);
    const bottom = hexToRgb(this.backgroundInputs.bottom.value);
    if (!top || !bottom) return null;
    return { top, bottom };
  }

  surfaceLightingEditorOpen(): boolean {
    return this.byId<HTMLDetailsElement>("surfaceAuthoredLightingSection").open;
  }

  bind(handlers: UiHandlers): void {
    this.handlers = handlers;
    // Every editor range is dynamic — variation/fold rows can be rebuilt and
    // the whole editor changes with the selected target — so one bubbling
    // listener owns the settlement seam for all current and future families.
    // `input` listeners remain mutation-only; the native trailing `change`
    // commits exactly once after the gesture finishes.
    const settleTransformInput = (event: Event): void => {
      const input = event.target;
      if (
        !(input instanceof HTMLInputElement) ||
        (input.type !== "range" &&
          !input.classList.contains("range-number-input")) ||
        !input.isConnected ||
        !this.transformEditor.contains(input)
      ) {
        return;
      }
      this.commitGeometry();
    };
    this.transformEditor.addEventListener("change", settleTransformInput);
    // The exact-number primitive owns Arrow stepping so non-linear detents and
    // model-domain increments work consistently. Its keyup is therefore the
    // keyboard counterpart to a range/number `change`: settle the one live
    // geometry sequence exactly once after key repeat ends.
    this.transformEditor.addEventListener("keyup", (event) => {
      if (event.key === "ArrowUp" || event.key === "ArrowDown") {
        settleTransformInput(event);
      }
    });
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
    // The preset menu acts as a one-shot action list: fire the chosen preset,
    // then snap back to the placeholder so it never implies a persistent mode.
    this.presetSelect.addEventListener("change", () => {
      const value = this.presetSelect.value;
      this.presetSelect.value = "";
      if (!value) return;
      // The Lit interiors group shares the door, not the load path: a starter
      // is a whole scene snapshot (camera, backdrop, palette, rig), so it
      // routes to its own handler and never reaches onPreset.
      const starter = surfaceLightingStarterFromValue(value);
      if (starter) {
        handlers.onSurfaceLightingStarter?.(starter);
        return;
      }
      // The Glass transmission group: the same split, one composition
      // family over.
      const glassStarter = surfaceTransmissionStarterFromValue(value);
      if (glassStarter) {
        handlers.onSurfaceTransmissionStarter?.(glassStarter);
        return;
      }
      handlers.onPreset(value as Preset);
    });
    // The Hybrid schedule trio: the picker's value goes to the handler
    // verbatim (updateLabels re-syncs it to the document's own state — the
    // "__installed" sentinel or None — after the edit lands), the snapshot
    // button and depth slider are direct forwards.
    this.scheduleSource.addEventListener("change", () => {
      handlers.onScheduleSource(this.scheduleSource.value);
    });
    this.scheduleSnapshotBtn.addEventListener("click", () =>
      handlers.onScheduleSnapshot(),
    );
    this.scheduleDepthSlider.addEventListener("input", () => {
      handlers.onScheduleDepth(Number(this.scheduleDepthSlider.value), "input");
    });
    for (const { slider } of Object.values(this.depthLiftRows)) {
      slider.addEventListener("input", () => this.emitDepthLift("input"));
      slider.addEventListener("change", () => this.emitDepthLift("commit"));
    }
    this.scheduleDepthSlider.addEventListener("change", () => {
      handlers.onScheduleDepth(
        Number(this.scheduleDepthSlider.value),
        "commit",
      );
    });
    this.combineSystemsCheckbox.addEventListener("change", () => {
      this.combineSystemsGroup.classList.toggle(
        "hidden",
        !this.combineSystemsCheckbox.checked,
      );
    });
    this.xaosAddSource.addEventListener("change", () => {
      if (!this.xaosAddSource.value) return;
      handlers.onXaosAddBlock(
        this.xaosAddSource.value,
        this.xaosBalanceWeights.checked,
      );
      this.xaosAddSource.value = "";
    });
    this.surpriseBtn.addEventListener("click", () => handlers.onSurprise());
    this.driftBtn.addEventListener("click", () => handlers.onDriftToggle());
    this.regenerateBtn.addEventListener("click", () => handlers.onRegenerate());
    this.savePngBtn.addEventListener("click", () => handlers.onSavePng());
    this.recordVideoBtn.addEventListener("click", () =>
      handlers.onRecordVideoToggle(),
    );
    this.recordMotionBtn.addEventListener("click", () =>
      handlers.onRecordMotionToggle(),
    );
    this.motionClipDurationSlider.addEventListener("input", () => {
      const value = Number(this.motionClipDurationSlider.value);
      if (Number.isFinite(value)) {
        handlers.onMotionClipDurationInput(value);
      }
    });
    this.motionClipFpsSlider.addEventListener("input", () => {
      const value = Number(this.motionClipFpsSlider.value);
      if (Number.isFinite(value)) {
        handlers.onMotionClipFpsInput(value);
      }
    });
    this.timelineExportFpsSlider.addEventListener("input", () => {
      const value = Number(this.timelineExportFpsSlider.value);
      if (Number.isFinite(value)) {
        handlers.onTimelineExportFpsInput(value);
      }
    });
    this.saveSceneFileBtn.addEventListener("click", () =>
      handlers.onSaveSceneFile(),
    );
    this.saveFlameFileBtn.addEventListener("click", () =>
      handlers.onSaveFlameFile(),
    );
    this.saveCollectionBtn.addEventListener("click", () =>
      handlers.onSaveToCollection(),
    );
    this.exportCollectionBtn.addEventListener("click", () =>
      handlers.onExportCollection(),
    );
    // "⬆ Import file" just opens the hidden picker; the input's change event
    // is what carries the chosen file to the app. The value reset lets the
    // SAME file be picked twice in a row (change wouldn't re-fire on an
    // unchanged value) — e.g. import a backup, delete an entry, re-import.
    this.importFileBtn.addEventListener("click", () =>
      this.importFileInput.click(),
    );
    this.importFileInput.addEventListener("change", () => {
      const file = this.importFileInput.files?.[0];
      this.importFileInput.value = "";
      if (file) handlers.onImportFile(file);
    });
    this.galleryBtn.addEventListener("click", () => handlers.onOpenGallery());
    this.galleryDriftBtn.addEventListener("click", () =>
      handlers.onDriftCollection(),
    );
    this.copyLinkBtn.addEventListener("click", () => handlers.onCopyLink());
    this.describeSceneBtn.addEventListener("click", () =>
      handlers.onDescribeOpen(),
    );
    // Closing the description dialog is a pure view concern (the text is
    // the caller's; nothing to reset) — the ✕, the backdrop and Escape all
    // just closeDescribe(), the gallery-close pattern.
    this.describeCloseBtn.addEventListener("click", () => this.closeDescribe());
    this.describeBackdrop.addEventListener("click", () => this.closeDescribe());
    this.describeRerollBtn.addEventListener("click", () =>
      handlers.onDescribeReroll(),
    );
    this.describeCopyBtn.addEventListener("click", () =>
      handlers.onDescribeCopy(),
    );
    this.describeIncludeLink.addEventListener("change", () =>
      handlers.onDescribeLinkChange(this.describeIncludeLink.checked),
    );
    // Closing the gallery is a pure view concern (no app state to update), so
    // the Ui owns it directly rather than routing through a handler — the ✕,
    // the backdrop, and Escape (bound only while open) all just closeGallery().
    this.galleryCloseBtn.addEventListener("click", () => this.closeGallery());
    this.galleryBackdrop.addEventListener("click", () => this.closeGallery());
    // Timeline: the three top-level actions are parameterless, like
    // Surprise Me / Drift — row-level actions (remove/move/timing) are
    // wired per-row in renderTimeline instead.
    this.timelineAddBtn.addEventListener("click", () =>
      handlers.onTimelineAddKeyframe(),
    );
    this.timelinePlayBtn.addEventListener("click", () =>
      handlers.onTimelinePlayToggle(),
    );
    this.timelineExportBtn.addEventListener("click", () =>
      handlers.onTimelineExport(),
    );
    this.exportTimelineBtn.addEventListener("click", () =>
      handlers.onExportTimeline(),
    );
    // The mutation grid: opening and re-rolling go through the app (it
    // owns the candidates); closing mirrors the gallery's pure-view
    // ✕/backdrop/Escape trio.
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
    // The About dialog is the same kind of pure view concern: opening
    // it needs no handler (the dialog is static content), and closing
    // it mirrors the gallery's ✕/backdrop/Escape trio exactly.
    this.aboutBtn.addEventListener("click", () => this.openAbout());
    this.aboutCloseBtn.addEventListener("click", () => this.closeAbout());
    this.aboutBackdrop.addEventListener("click", () => this.closeAbout());
    // Two entry points for the same replay — the About dialog's own button
    // and the Cloud section's — both fire the one handler.
    this.aboutWatchBtn.addEventListener("click", () => handlers.onWatchBuild());
    this.watchBuildBtn.addEventListener("click", () => handlers.onWatchBuild());
    // The export progress modal deliberately does NOT mirror the
    // ✕/backdrop/Escape trio above: index.html wires no ✕ and leaves the
    // backdrop unbound (an accidental dismissal must not silently abandon a
    // multi-minute export), and Cancel is not a pure view concern like
    // closeGallery/closeAbout/closeMutations — it has to abort real GPU
    // work, so the click (and the Escape action showExportProgress arms)
    // route through the app via onExportCancel instead of a bare
    // hideExportProgress() call.
    this.exportCancelBtn.addEventListener("click", () =>
      handlers.onExportCancel(),
    );
    // The clip card's Stop ends real work, so it routes through the app;
    // Dismiss only hides a finished card — a pure view concern.
    this.clipExportStopBtn.addEventListener("click", () =>
      handlers.onClipExportStop(),
    );
    this.clipExportDismissBtn.addEventListener("click", () =>
      this.setClipExportStatus(null),
    );
    // Same reasoning for the second action: it ends a real wait and commits
    // to a file, so it routes through the app rather than the view.
    this.exportDeliverBtn.addEventListener("click", () =>
      handlers.onExportDeliverEarly(),
    );
    // The shared balloon echo's one "Inflate" command. The app handler reads
    // the active renderer to choose live motion or Flame's restart path.
    this.balloonInflateButton.addEventListener("click", () =>
      handlers.onBalloonInflate(),
    );
    // Every table-driven scalar control (see control-spec.ts) shares one
    // listener shape: read the element's raw value/checked and hand it, with
    // its spec, to the app's single scalar pipeline. Sliders report "input"
    // (live while dragging); selects and checkboxes report "change".
    for (const { spec, input } of this.scalars.values()) {
      const event = spec.kind === "range" ? "input" : "change";
      input.addEventListener(event, () =>
        handlers.onScalarControl(
          spec,
          spec.kind === "checkbox" && input instanceof HTMLInputElement
            ? input.checked
            : input.value,
        ),
      );
      // Commit-on-release: a range spec that declares `commit` ALSO gets
      // the trailing "change" event a range input fires once the drag ends
      // — reported as the "commit" phase, on top of (not instead of) the
      // "input" listener above, which already covered every tick during
      // the drag itself.
      if (spec.kind === "range" && spec.commit) {
        input.addEventListener("change", () =>
          handlers.onScalarControl(spec, input.value, "commit"),
        );
      }
    }
    // Recovery uses the SAME table-driven control path as a manual edit, so
    // reducer, undo/save, eligibility refresh and renderer effects cannot
    // drift. The app handler runs synchronously; once it re-enables Surface,
    // hand focus to the action's destination.
    this.surfaceEligibilityRecoveryBtn.addEventListener("click", () => {
      if (this.surfaceEligibility.recovery === "includeCondensationRoot") {
        const input = this.scalarSelect("surfaceCondensationBandMode");
        input.value = "root";
        input.dispatchEvent(new Event("change", { bubbles: true }));
      } else if (
        this.surfaceEligibility.recovery === "disableShapeTrapGeometry"
      ) {
        const input = this.scalarInput("surfaceTrapGeometryCheckbox");
        if (!(input instanceof HTMLInputElement)) {
          throw new Error("Surface trap Geometry is not a checkbox");
        }
        if (input.checked) input.click();
      }
      this.modeButtons.surface.focus();
    });
    this.finalTransformToggle.addEventListener("change", () =>
      handlers.onToggleFinalTransform(this.finalTransformToggle.checked),
    );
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
          (entry) => entry.id === select.value && !entry.optics,
        );
        handlers.onSphairahedronFaceFinish?.(
          face,
          bundle ? bundle.finish : null,
        );
      });
    }
    for (const mode of RENDER_MODES) {
      this.modeButtons[mode].addEventListener("click", () =>
        handlers.onRenderMode(mode),
      );
    }
    for (const layout of ["single", "four"] as const) {
      this.pointsLayoutButtons[layout].addEventListener("click", () => {
        this.setPointsViewLayout(layout);
        handlers.onPointsViewLayout(layout);
      });
    }
    this.pointsParallelViewsToggle.addEventListener("change", () => {
      const projection: PointsAxisProjection = this.pointsParallelViewsToggle
        .checked
        ? "parallel"
        : "perspective";
      this.setPointsAxisProjection(projection);
      handlers.onPointsAxisProjection(projection);
    });
    // The adjacent live-region note is the modality-independent refusal path.
    // A disabled segment still swallows clicks, while pointer events ARE
    // dispatched for disabled form controls, so touch also gets a transient
    // toast as a supplement to the persistent note and hover tooltip.
    this.modeButtons.surface.addEventListener("pointerdown", () => {
      const surface = this.modeButtons.surface;
      if (surface.disabled && surface.title) this.flashToast(surface.title);
    });
    this.autoMotionToggle.addEventListener("change", () => {
      const on = this.autoMotionToggle.checked;
      // One control owns the browser preference in both dimensions. The
      // contextual speed reveal and help text still describe the mechanism
      // currently visible on canvas.
      this.syncViewRows();
      if (this.viewIsNonFlat && !this.automaticMotionParked) {
        this.fourDTumbleActive = on;
      }
      handlers.onAutoMotionToggle(on);
    });
    this.continuousZoomToggle.addEventListener("change", () => {
      const on = this.continuousZoomToggle.checked;
      this.continuousZoomControls.classList.toggle("hidden", !on);
      this.syncContinuousZoomAvailability();
      handlers.onContinuousZoomToggle(on);
    });
    this.continuousZoomResetBtn.addEventListener("click", () => {
      handlers.onContinuousZoomReset();
    });
    this.surfacePreviewToggle.addEventListener("change", () => {
      handlers.onSurfacePreviewToggle(this.surfacePreviewToggle.checked);
    });
    this.lightMarkersToggle.addEventListener("change", () => {
      handlers.onLightMarkersToggle(this.lightMarkersToggle.checked);
    });
    this.surfaceSkipPreviewBtn.addEventListener("click", () => {
      handlers.onSurfaceSkipPreview();
    });
    this.autoOrbitSpeedSlider.addEventListener("input", () => {
      const value = Number(this.autoOrbitSpeedSlider.value);
      this.autoOrbitSpeedLabel.textContent = `${value.toFixed(1)}×`;
      handlers.onAutoOrbitSpeedInput(value);
    });
    this.fourDTumbleSpeedSlider.addEventListener("input", () => {
      const value = Number(this.fourDTumbleSpeedSlider.value);
      this.fourDTumbleSpeedLabel.textContent = `${value.toFixed(1)}×`;
      handlers.onFourDTumbleSpeedInput(value);
    });
    this.fourDSliceToggle.addEventListener("change", () => {
      const on = this.fourDSliceToggle.checked;
      // The position slider only means anything while the slice is on — a
      // pure view reveal, so the UI owns it. Slice state never enters AppState,
      // though a FourDPose snapshot carries it as Saved view framing.
      this.syncViewRows();
      handlers.onFourDSliceToggle(on);
    });
    this.fourDSliceSlider.addEventListener("input", () => {
      const value = Number(this.fourDSliceSlider.value);
      this.fourDSliceLabel.textContent = value.toFixed(2);
      handlers.onFourDSliceInput(value);
    });
    this.fourDSliceSlider.addEventListener("change", () => {
      handlers.onFourDSliceCommit();
    });
    this.fourDSliceThicknessSlider.addEventListener("input", () => {
      const value = Number(this.fourDSliceThicknessSlider.value);
      this.fourDSliceThicknessLabel.textContent = value.toFixed(2);
      handlers.onFourDSliceThicknessInput(value);
    });
    this.fourDSliceRelColorToggle.addEventListener("change", () =>
      handlers.onFourDSliceRelColorToggle(
        this.fourDSliceRelColorToggle.checked,
      ),
    );
    // Position axis colors: three pickers report as one triple — the app
    // state is the triple, so a drag in any one picker re-reads all three,
    // so the whole triple is reported together.
    for (const { row, inputs, reset } of [
      {
        row: this.positionColorsRow,
        inputs: this.positionAxisInputs,
        reset: this.positionColorsResetBtn,
      },
      {
        row: this.solidPositionColorsRow,
        inputs: this.solidPositionAxisInputs,
        reset: this.solidPositionColorsResetBtn,
      },
    ]) {
      row.addEventListener("input", () => {
        const colors = this.readPositionAxisColors(inputs);
        if (colors) handlers.onPositionAxisColors(colors);
      });
      reset.addEventListener("click", () =>
        handlers.onPositionAxisColors(LEGACY_POSITION_AXIS_COLORS),
      );
    }
    // Custom backdrop stops: two pickers report as one pair — the app state
    // is the pair, so a drag in either re-reads both, exactly like the
    // position axis row just above.
    this.backgroundCustomRow.addEventListener("input", () => {
      const custom = this.readBackgroundCustom();
      if (custom) handlers.onBackgroundCustom(custom);
    });
    // Fog tint color: bound to the single picker itself, not the row —
    // unlike the pair above, there is no sibling input to jointly
    // re-read, and the row also hosts the table-driven strength slider,
    // whose own "input" events must not re-trigger this handler.
    this.fogTintColorInput.addEventListener("input", () => {
      handlers.onFogTint(this.fogTintColorInput.value);
    });
    // The shared Balloon row hosts a bespoke color picker beside the
    // table-driven strength slider, so bind to the picker rather than the row.
    this.balloonTintColorInput.addEventListener("input", () => {
      handlers.onBalloonTint(this.balloonTintColorInput.value);
    });
  }

  /** Reflect a 4D slice state in the panel controls — how a restored
   * document's saved 4D pose, applied to the view out from under the UI
   * (main.ts's applyFourDPose), keeps the panel truthful. The position row
   * shows/hides with the toggle exactly as its change handler does;
   * `thickness` rides along, since a saved pose carries one whether or not
   * the session it lands in is showing that row. */
  setFourDSlice(
    on: boolean,
    center: number,
    relColor: boolean,
    thickness: number,
  ): void {
    this.fourDSliceToggle.checked = on;
    this.syncViewRows();
    this.fourDSliceNumeric.setValue(center, { force: true });
    this.fourDSliceLabel.textContent = center.toFixed(2);
    this.fourDSliceThicknessNumeric.setValue(thickness, { force: true });
    this.fourDSliceThicknessLabel.textContent = thickness.toFixed(2);
    this.fourDSliceRelColorToggle.checked = relColor;
  }

  /**
   * Show or hide the 4D View rows for the mode the panel is in, reading the
   * toggles' own live `checked` state. Normally the position slider rides
   * the W-slice toggle and the speed slider rides the tumble toggle — pure
   * view reveals the UI owns. Neither enters AppState: a FourDPose snapshots
   * slice framing, auto-motion is browser-owned, and speed is session-only.
   *
   * A LIVE 4D surface session has no slice choice to offer. That
   * tracer marches a `w = w0` cross-section unconditionally — `sliceOn`
   * never reaches it (main.ts pushes only `sliceCenter`/`sliceThickness`
   * into `setSurface4View`) — so the toggle would be a lie, while the
   * position slider is the mode's defining parameter and the one control
   * that makes its continuous family of 3D fractals reachable. Hide the
   * toggle, show the slider regardless.
   *
   * The thickness slider is that toggle's exact complement: the
   * slab it widens is a property of the tracer's own distance estimator, so
   * it shows ONLY in a live surface session. The point cloud's slice has a
   * fixed Gaussian width of its own that this control does not touch.
   *
   * The contextual tumble-speed row hides in that session: ambient motion
   * PARKS there — every tick would invalidate the frame and pin the tier
   * scheduler in preview, so the settle could never arm. The one preference
   * checkbox stays visible beside its parked/next-Points disclosure.
   */
  private syncViewRows(): void {
    const sliceOn = this.fourDSliceToggle.checked;
    this.byId("glassTouchTurnRow").classList.toggle(
      "hidden",
      !this.viewIsNonFlat || this.panelContext.renderMode !== "glass",
    );
    const motionOn = this.autoMotionToggle.checked;
    this.syncContinuousZoomAvailability();
    this.threeDSavedViewScope.classList.toggle("hidden", this.viewIsNonFlat);
    this.fourDSavedViewScope.classList.toggle("hidden", !this.viewIsNonFlat);
    this.autoOrbitRow.classList.toggle(
      "hidden",
      this.viewIsNonFlat || this.automaticMotionParked || !motionOn,
    );
    this.automaticMotionParkedHint.classList.toggle(
      "hidden",
      !this.automaticMotionParked,
    );
    this.fourDTumbleRow.classList.toggle(
      "hidden",
      !this.viewIsNonFlat || this.automaticMotionParked || !motionOn,
    );
    this.fourDSliceToggleRow.classList.toggle(
      "hidden",
      !this.viewIsNonFlat ||
        this.fourDSurfaceLive ||
        this.panelContext.renderMode === "glass",
    );
    this.fourDSliceRow.classList.toggle(
      "hidden",
      !this.viewIsNonFlat ||
        (!this.fourDSurfaceLive &&
          this.panelContext.renderMode !== "glass" &&
          !sliceOn),
    );
    // The thickness row stays VISIBLE in every live 4D surface session
    // and DISABLES with the reason when the session's fold set refuses
    // the slab — a silently vanishing control reads as "impossible, no
    // idea why", where the truth is a per-fold-family soundness rule the
    // user can act on (boxfold keeps the slab).
    this.fourDSliceThicknessRow.classList.toggle(
      "hidden",
      !this.fourDSurfaceLive,
    );
    const slabRefused = this.fourDSurfaceLive && !this.fourDSlabAvailable;
    this.fourDSliceThicknessNumeric.setDisabled(slabRefused);
    if (slabRefused) {
      // The session clamps the slab to 0 whatever the thumb says — show
      // the clamped truth rather than a lying nonzero thumb. (Thickness
      // is session view state; resetFourDSlice zeroes it on every 4D
      // entry anyway, so no user-authored value is being discarded.)
      this.fourDSliceThicknessNumeric.setValue(0, { force: true });
      this.fourDSliceThicknessLabel.textContent = "0.00";
    }
    // TWO SESSIONS REFUSE THE SLAB AND THEY OWE DIFFERENT REASONS, each
    // named by the branch that refused it: a swirl final (its inverse
    // curves the segment with no point cover), a condensation shape (the
    // carried solid's set distance needs its own segment evaluator), and
    // the LATTICE Space tiling arm (its walls need their own crossing
    // enumeration). A 4D escape-time session refuses it at every fold
    // family, because a forward orbit has no branch enumeration at all:
    // the box fold that the IFS descent's cover handles is exactly the one
    // that turns a segment into a bent polyline here. Spherefold/mandelbox
    // IFS sessions no longer appear here at all — their slab is answered
    // by the bounded midpoint cover, a segment-exact fold set under a
    // FINITE group by the wall split, and a nonlinear one by the
    // split-plus-cover composition (each folded piece covered at its own
    // midpoints).
    this.fourDSliceThicknessRow.title = !slabRefused
      ? ""
      : this.fourDSlabRefusal === "swirl"
        ? "A swirl final transform curves a thick slice. Surface currently " +
          "supports its zero-thickness slices."
        : this.fourDSlabRefusal === "sphereInversion"
          ? `Slab thickness is unavailable in a sphere-inversion scene: ${SPHERE_INVERSION_SLAB_REFUSAL}. A zero-thickness slice remains available.`
          : this.fourDSlabRefusal === "menger"
            ? `Slab thickness is unavailable in a Menger-carve scene: ${MENGER_SLAB_REFUSAL}. A zero-thickness slice remains available.`
            : this.fourDSlabRefusal === "sphairahedron"
              ? `Slab thickness is unavailable in a sphairahedron scene: ${SPHAIRAHEDRON_SLAB_REFUSAL}. A zero-thickness slice remains available.`
              : this.fourDSlabRefusal === "finiteSolid"
                ? "Slab thickness is unavailable in a finite-solid scene: the " +
                  "exact cell walk threads one w-plane, and a segment has no " +
                  "cell walk. A zero-thickness slice remains available."
                : this.fourDSlabRefusal === "condensation"
                  ? "Slab thickness is unavailable with a condensation shape: its " +
                    "carried solid needs its own set-distance evaluator for a " +
                    "segment. A zero-thickness slice remains available."
                  : this.fourDSlabRefusal === "tiling"
                    ? "Slab thickness is unavailable with lattice Space tiling: its " +
                      "mirror walls need their own segment enumeration. A " +
                      "zero-thickness slice remains available."
                    : this.surfaceSessionKind === "escape"
                      ? "Slab thickness is unavailable in the escape-time render: its " +
                        "orbit runs the maps FORWARD, with no branches to thread a " +
                        "segment through, so a slab has no certificate at any fold " +
                        "family. The IFS surface render keeps it."
                      : "";
    this.fourDSliceThicknessUnavailableNote.textContent =
      this.fourDSliceThicknessRow.title;
    this.fourDSliceThicknessUnavailableNote.classList.toggle(
      "hidden",
      !slabRefused,
    );
  }

  /** Camera motion is frozen in Flame. An already-active saved deep view keeps
   * its toggle enabled there so it can always be exited/reset; a fresh mode
   * cannot be started until the user returns to a live-camera renderer. */
  private syncContinuousZoomAvailability(): void {
    const frozen = this.panelContext.renderMode === "flame";
    const active = this.continuousZoomToggle.checked;
    // Flat Flame normally hides its frozen View section, but an armed mode
    // keeps the shell reachable until the user exits or resets it.
    this.viewControls.classList.toggle(
      "hidden",
      frozen && this.panelContext.dimension === "flat" && !active,
    );
    this.continuousZoomToggle.disabled = frozen && !active;
    this.continuousZoomRow.title = frozen
      ? active
        ? "Flame freezes the camera; Continuous zoom can still be reset or exited."
        : "Continuous zoom cannot start while Flame freezes the camera."
      : "";
    this.continuousZoomUnavailableNote.classList.toggle("hidden", !frozen);
  }

  /** Reflect Saved-view zoom state and its runtime renderer/detail disclosure.
   * The output is intentionally not aria-live: wheel ticks may be rapid; the
   * app announces only discrete precision/work caps through its toast. */
  setContinuousZoom(enabled: boolean, status: string): void {
    this.continuousZoomToggle.checked = enabled;
    this.continuousZoomControls.classList.toggle("hidden", !enabled);
    if (this.continuousZoomStatus.textContent !== status) {
      this.continuousZoomStatus.textContent = status;
    }
    this.syncContinuousZoomAvailability();
  }

  /** Whether the live 4D surface session can take a slab at all (see
   * {@link fourDSlabAvailable}) — main.ts derives it from the system's
   * `slabSupported4` (a nonlinear fold set is answered by the bounded
   * midpoint cover, under a finite tiling through the split-plus-cover
   * composition; only swirl/condensation/lattice refuse), and resets it
   * true on session end. */
  setFourDSlabAvailable(
    available: boolean,
    reason:
      | "swirl"
      | "tiling"
      | "condensation"
      | "sphereInversion"
      | "finiteSolid"
      | "menger"
      | "sphairahedron"
      | null = null,
  ): void {
    if (
      this.fourDSlabAvailable === available &&
      this.fourDSlabRefusal === reason
    )
      return;
    this.fourDSlabAvailable = available;
    this.fourDSlabRefusal = reason;
    this.syncViewRows();
  }

  /** Which shape the active surface session actually routed to (see
   * {@link surfaceSessionKind}) — main.ts sets it once per
   * surfaceSession.start() branch and resets it to `null` on session end,
   * mirroring {@link setFourDSlabAvailable}'s own routing-pushed pattern.
   * The checkbox already carries the last state reflected by updateLabels,
   * so the refusal can update immediately; the caller's established refreshUi
   * after routing then reconciles it with the newest document state. */
  setSurfaceSessionKind(kind: SurfaceSessionKind | null): void {
    this.surfaceSessionKind = kind;
    this.panelContext = { ...this.panelContext, surfaceKind: kind };
    const context: PanelContext = {
      ...this.panelContext,
      // A non-null kind arrives from an active Surface session. Use that
      // renderer immediately; updateLabels will reconcile the full context.
      renderMode: kind === null ? this.panelContext.renderMode : "surface",
    };
    this.syncBalloonRows(context);
    this.syncSurfaceFloorRows(context);
  }

  /** Apply the active Solid session's centre-density refusal result. The
   * authored balloon flag remains checked while refused so switching to an
   * eligible system restores the user's intent rather than erasing it. */
  setSolidBalloonAvailable(available: boolean): void {
    this.solidBalloonAvailable = available;
    this.syncBalloonRows();
  }

  /** Apply Fog/Tint's exact consumer record from docs/panel-ia.md. Both are
   * authored Scene / Look state and therefore stay visible across renderer
   * changes. The active consumer gate is intentionally feature-owned rather
   * than a panel-applicability registry entry: Points depth style and the
   * authored Balloon flag are document predicates beyond that registry's
   * renderer/dimension/session-kind axes.
   *
   * Density and tint split only in Points: Balloon reuses density for its
   * bounded radial horizon, but has its own independent Balloon Tint. */
  private syncFogRows(state: AppState, nonFlat: boolean): void {
    const pointsMainFog =
      state.renderMode === "points" &&
      !nonFlat &&
      (state.renderStyle === "depthFade" || state.renderStyle === "aerial");
    const mainFog =
      state.renderMode === "solid" ||
      state.renderMode === "surface" ||
      pointsMainFog;
    const balloonHorizon = state.renderMode === "points" && state.balloonEcho;

    this.setScalarDisabled("fogSlider", !mainFog && !balloonHorizon);
    this.fogTintColorInput.disabled = !mainFog;
    this.setScalarDisabled("fogTintStrength", !mainFog);

    let reason = "";
    if (!mainFog) {
      if (state.renderMode === "flame") {
        reason = FOG_FLAME_REASON;
      } else if (nonFlat) {
        reason = balloonHorizon
          ? FOG_FOUR_D_BALLOON_REASON
          : FOG_FOUR_D_DORMANT_REASON;
      } else {
        const style = foglessPointsStyleName(state);
        reason = balloonHorizon
          ? `Fog affects Balloon’s fade horizon; ${style} has no fog pass, and Tint ignores Balloon.`
          : `Fog and Tint are kept for other renderers; ${style} has no depth-fog pass.`;
      }
    }
    this.fogNote.textContent = reason;
    this.fogNote.classList.toggle("hidden", reason === "");
  }

  /** Apply the active consumer's refusal to the one authored presentation.
   * Authored values survive disabled Surface/Solid sessions; palette remains
   * pre-authorable while merely off, and size/tint are dependent detail. */
  private syncBalloonRows(context: PanelContext = this.panelContext): void {
    const applicability = resolvePanelApplicability("balloon", context);
    const solidRefused =
      context.renderMode === "solid" && !this.solidBalloonAvailable;
    const refused = applicability.kind === "disabled" || solidRefused;
    const reason = solidRefused
      ? BALLOON_CENTRE_REFUSAL_REASON
      : context.surfaceKind === "sphereInversion"
        ? SPHERE_INVERSION_DORMANT_REASON
        : context.surfaceKind === "sphairahedron"
          ? SPHAIRAHEDRON_DORMANT_REASON
          : applicability.kind === "disabled"
            ? applicability.reason
            : "";
    const showDependent = !refused && this.balloonEchoCheckbox.checked;
    const heldLattice =
      context.renderMode === "points" &&
      this.balloonEchoCheckbox.checked &&
      this.landedPointTilingOutcome?.availability === "active" &&
      this.landedPointTilingOutcome.kind === "lattice";
    // Not disabled: Surface's session refusal asks the user to turn it off.
    const heldSphereInversion =
      context.renderMode === "points" &&
      this.balloonEchoCheckbox.checked &&
      (this.sphereInversionScene || this.sphairahedronScene);
    const pendingReason = heldLattice
      ? "Balloon stays dormant over the earlier lattice cloud until regeneration installs finite or ordinary Points. Use Regenerate if Auto-update is off."
      : heldSphereInversion
        ? "Balloon stays dormant over this subject block's scene: the family has no echo. The setting is kept for other scenes."
        : "";

    this.balloonEchoCheckbox.disabled = refused;
    this.balloonPaletteSelect.disabled = refused;
    this.balloonRadiusRow.classList.toggle("hidden", !showDependent);
    this.balloonTintRow.classList.toggle("hidden", !showDependent);
    this.balloonNote.textContent = reason || pendingReason;
    this.balloonNote.classList.toggle(
      "hidden",
      !refused && !heldLattice && !heldSphereInversion,
    );

    this.balloonCustomPaletteEditor.editor.setDisabled(refused);
  }

  /** Reflect the renderer's existing Balloon-over-Floor composition without
   * coupling their persisted flags. Only an applicable, enabled Surface
   * Balloon owns the enclosure; refused escape/bulb sessions leave Floor
   * fully usable even when the authored Balloon checkbox remains checked. */
  private syncSurfaceFloorRows(
    context: PanelContext = this.panelContext,
  ): void {
    const balloonOwnsSurface =
      context.renderMode === "surface" &&
      this.balloonEchoCheckbox.checked &&
      resolvePanelApplicability("balloon", context).kind === "enabled";
    this.surfaceGroundPlaneCheckbox.disabled = balloonOwnsSurface;
    this.surfaceGroundPlaneNote.textContent = balloonOwnsSurface
      ? SURFACE_FLOOR_BALLOON_REASON
      : "";
    this.surfaceGroundPlaneNote.classList.toggle("hidden", !balloonOwnsSurface);
    const showDependent =
      !balloonOwnsSurface && this.surfaceGroundPlaneCheckbox.checked;
    for (const row of this.surfaceGroundPlaneDependentRows) {
      row.classList.toggle("hidden", !showDependent);
    }
    // The pentagrid details additionally wait on the pattern itself, read
    // off the select like the Balloon checkbox above — updateLabels syncs
    // the scalars from state before reaching this call, and the other
    // entry (the session-kind setter) runs between state changes where the
    // synced value still is the state's.
    const showPentagrid =
      showDependent &&
      this.scalarSelect("surfaceFloorPatternSelect").value === "pentagrid";
    for (const row of this.surfaceFloorPentagridRows) {
      row.classList.toggle("hidden", !showPentagrid);
    }
  }

  /** Collapse Solid's floor details while the authored toggle is off, and
   * the pentagrid details until the pattern itself is selected. The Balloon
   * precedence is renderer-side, so it never disables or clears the
   * independently persisted editor. */
  /** Flame's highlight power is dependent detail of its switch: hidden
   * while the hue-keeping highlight is off (absent in the document). */
  private syncFlameHighlightRow(state: AppState): void {
    const on = state.flame.highlightPower !== undefined;
    this.flameHighlightPowerRow.classList.toggle("hidden", !on);
    this.flameHighlightHint.classList.toggle("hidden", !on);
  }

  private syncSolidFloorRows(state: AppState): void {
    for (const row of this.solidFloorDependentRows) {
      row.classList.toggle("hidden", !state.solid.floorEnabled);
    }
    // The pattern is read from state — updateLabels syncs the select from
    // the same value before reaching this call.
    const pentagrid =
      state.solid.floorEnabled && state.solid.floorPattern === "pentagrid";
    for (const row of this.solidFloorPentagridRows) {
      row.classList.toggle("hidden", !pentagrid);
    }
  }

  /** Reset the 4D slice controls to off/centered — called on every 4D entry so
   * a slice left behind by the previous visit never silently applies. The
   * slice-relative color option resets with it: it's slice view state, and the
   * fresh-visit default is the faithful whole-cloud ramp. So does the slab
   * thickness, whose fresh-visit default is the zero-thickness
   * cross-section. */
  resetFourDSlice(): void {
    this.setFourDSlice(false, 0, false, 0);
  }

  /** Reset only the contextual 3D speed on a fresh flat-view visit. The
   * browser-owned on/off choice is shared with 4D and must survive the
   * dimension transition untouched. */
  resetAutoOrbitSpeed(): void {
    this.autoOrbitSpeedNumeric.setValue(1, { force: true });
    this.autoOrbitSpeedLabel.textContent = "1.0×";
  }

  /** Reset only the contextual 4D speed and mirror the mechanism's actual
   * activity for help text. The shared preference checkbox is not reset. */
  resetFourDTumbleSpeed(on: boolean): void {
    this.fourDTumbleSpeedNumeric.setValue(1, { force: true });
    this.fourDTumbleSpeedLabel.textContent = "1.0×";
    this.fourDTumbleActive = on;
  }

  /** View / Device. A touch gesture preference for native 4D Glass in this session. */
  glassTouchTurnsFourD(): boolean {
    return this.byId<HTMLInputElement>("glassTouchTurn").checked;
  }

  /** Mirror a tumble on/off that did NOT come from the panel control — today
   * only the build replay's showcase, which forces the projection to tumble
   * for the replay and puts the prior flag back afterwards without ever
   * touching the user's checkbox (see {@link fourDTumbleActive}).
   * Wording-only: callers refresh the help box with the {@link updateLabels}
   * they already run. */
  setFourDTumbleActive(on: boolean): void {
    this.fourDTumbleActive = on;
  }

  /** Reflect the single browser-owned automatic-motion choice. Used at boot
   * and by the canvas Space key; programmatic writes do not dispatch the DOM
   * change handler or persist the preference themselves. */
  setAutoMotionToggle(on: boolean): void {
    this.autoMotionToggle.checked = on;
    this.syncViewRows();
    if (this.viewIsNonFlat && !this.automaticMotionParked) {
      this.fourDTumbleActive = on;
    }
  }

  /** Reflect the session-only Points workspace choice in its control and
   * inert on-canvas labels. Programmatic boot/mode restores dispatch no DOM
   * event and therefore cannot loop back into the app handler. */
  setPointsViewLayout(layout: PointsViewLayout): void {
    this.pointsViewLayout = layout;
    this.syncPointsViewLayout();
  }

  /** Reflect the session-only fixed-pane projection choice. */
  setPointsAxisProjection(projection: PointsAxisProjection): void {
    this.pointsAxisProjection = projection;
    this.pointsParallelViewsToggle.checked = projection === "parallel";
  }

  private syncPointsViewLayout(): void {
    for (const layout of ["single", "four"] as const) {
      const active = layout === this.pointsViewLayout;
      const button = this.pointsLayoutButtons[layout];
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    }
    const visible =
      this.pointsViewLayout === "four" &&
      this.panelContext.renderMode === "points";
    this.pointsViewGrid.classList.toggle("hidden", !visible);
    this.doc.body.classList.toggle("points-four-view", visible);
    this.pointsParallelViewsControls.classList.toggle("hidden", !visible);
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
  private applySphereInversionDormancy(): void {
    if (!this.sphereInversionPresent) return;
    for (const { section, note } of this.sphereInversionDormantSections) {
      this.setReasonNote(note, SPHERE_INVERSION_DORMANT_REASON);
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
      this.setReasonNote(note, "");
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
  private syncMengerTwistSection(state: AppState, nonFlat: boolean): void {
    const block = state.mengerTwist;
    const refusedMode =
      state.renderMode === "flame" || state.renderMode === "solid";
    this.setScalarDisabled("mengerTwistEnabledCheckbox", refusedMode);
    this.mengerTwistControls.classList.toggle("hidden", !block);
    for (const id of MENGER_TWIST_CONTROL_IDS) {
      if (id !== "mengerTwistEnabledCheckbox") {
        this.setScalarDisabled(id, refusedMode || !block);
      }
    }
    this.setReasonNote(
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
      this.setScalarDisabled(id, true);
    }
    if (nonFlat) {
      // A 4D block in a transforms-following renderer: the refusal note
      // already names the mode's inability, nothing more to say.
    }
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
      this.setReasonNote(note, MENGER_DORMANT_REASON);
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
      this.setReasonNote(note, "");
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
  private syncSphairahedronSection(state: AppState): void {
    const block = state.sphairahedron;
    const refusedMode =
      state.renderMode === "flame" || state.renderMode === "solid";
    this.setScalarDisabled("sphairahedronEnabledCheckbox", refusedMode);
    this.sphairahedronControls.classList.toggle("hidden", !block);
    const notes = block ? sphairahedronControlNotes(block) : null;
    const sectionNote = refusedMode
      ? SPHAIRAHEDRON_CONTROLS_MODE_REASON
      : (notes?.block ?? "");
    this.setReasonNote(this.sphairahedronNote, sectionNote);
    if (!block || !notes) {
      for (const id of SPHAIRAHEDRON_ROW_CONTROL_IDS) {
        if (SPHAIRAHEDRON_DIRECT_CONTROL_IDS.includes(id)) continue;
        this.setScalarDisabled(id, true);
      }
      this.sphairahedronPickButton.disabled = true;
      for (const select of this.sphairahedronFaceFinishSelects) {
        select.disabled = true;
      }
      for (const note of Object.values(this.sphairahedronNotes)) {
        this.setReasonNote(note, "");
      }
      this.sphairahedronPresent = false;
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
      this.setScalarDisabled(id, refusedMode);
    }
    for (const select of this.sphairahedronFaceFinishSelects) {
      select.disabled = refusedMode;
    }
    this.sphairahedronPickButton.disabled = refusedMode || !finite;
    // The family select's authored-value option names the raw block (the
    // sphere-inversion select's discipline).
    const familyOption = Array.from(
      this.scalarSelect("sphairahedronFamily").options,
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
      this.sphairahedronFaceFinishSelects[face].value =
        bundle && !bundle.optics ? bundle.id : FINISH_CUSTOM_ID;
    }
    for (const [row, note] of Object.entries(this.sphairahedronNotes) as [
      Exclude<SphairahedronNoteRow, "block">,
      HTMLElement,
    ][]) {
      this.setReasonNote(note, notes[row]);
      note.classList.toggle("hidden", notes[row] === "");
    }
    this.sphairahedronPresent = true;
    this.applySphairahedronDormancy();
    if (!refusedMode) return;
    // In Flame/Solid the whole section is inert beside its reason — the
    // panel-ia disable-with-adjacent-reason contract.
    for (const id of SPHAIRAHEDRON_ROW_CONTROL_IDS) {
      if (SPHAIRAHEDRON_DIRECT_CONTROL_IDS.includes(id)) continue;
      this.setScalarDisabled(id, true);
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
    if (!this.sphairahedronPresent) {
      this.releaseSphairahedronDormancy();
      return;
    }
    for (const { section, note } of this.sphereInversionDormantSections) {
      this.setReasonNote(note, SPHAIRAHEDRON_DORMANT_REASON);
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
      this.setReasonNote(note, "");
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
    this.sphairahedronScene = present;
    this.syncBalloonRows();
  }

  /**
   * Paint the Sphere inversion section from the document
   * (sphere-inversion-controls.ts decides; this only writes the DOM). The
   * table-driven sync has already put every value on its control; this adds
   * which rows the seed kind reads, the selects' authored-value options, the
   * per-row disclosures, and the Flame/Solid refusal.
   */
  private syncSphereInversionSection(state: AppState): void {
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
      this.setScalarDisabled(id, refusedMode);
    }
    this.sphereInversionControls.classList.toggle("hidden", !block);
    const notes = block ? sphereInversionControlNotes(block) : null;
    const sectionNote = refusedMode
      ? SPHERE_INVERSION_CONTROLS_MODE_REASON
      : (notes?.block ?? "");
    this.setReasonNote(this.sphereInversionNote, sectionNote);
    if (!block || !notes) {
      for (const note of Object.values(this.sphereInversionNotes)) {
        this.setReasonNote(note, "");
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
      const option = Array.from(this.scalarSelect(id).options).find(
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
      this.setReasonNote(note, notes[row]);
      note.classList.toggle("hidden", notes[row] === "");
    }
  }

  /**
   * Paint the Glass solid section from the document (the control specs'
   * table-driven sync has already put every value on its controls): the
   * depth row's visibility, the read-only state a shaped block puts the
   * section in, and the two disclosures — the section's admission limits
   * and the depth row's enumeration-cap warning.
   */
  /** Repaint the Glass solid section alone — its glass-map count reads the
   * transforms' optics and weights, which a transform-editor commit
   * changes without the full label pass. */
  refreshGlassSolidSection(state: AppState): void {
    this.syncGlassSolidSection(state);
  }

  private syncGlassSolidSection(state: AppState): void {
    const block = state.finiteSolid;
    const shaped =
      block !== undefined &&
      "shape" in block &&
      typeof (block as Record<string, unknown>).shape === "string";
    const rounded = state.renderMode === "glass";
    this.setScalarDisabled("glassSolidEnabledCheckbox", shaped || rounded);
    this.setScalarDisabled("glassSolidDepthSelect", shaped || rounded);
    this.glassSolidDepthRow.classList.toggle("hidden", block === undefined);
    const level = block?.level;
    const depthSelect = this.scalarSelect("glassSolidDepthSelect");
    const depthValue = isGlassSolidDepth(level) ? String(level) : "";
    if (depthSelect.value !== depthValue) {
      depthSelect.value = depthValue;
    }
    if (block === undefined || shaped) {
      this.setReasonNote(this.glassSolidDepthNote, "");
      this.glassSolidDepthNote.classList.add("hidden");
    } else {
      // The general admission's active-map count, the analyzer's own rule.
      const maps = state.transforms.filter((t) => (t.weight ?? 1) > 0).length;
      const note = glassSolidDepthNote(level as number, maps);
      this.setReasonNote(this.glassSolidDepthNote, note);
      this.glassSolidDepthNote.classList.toggle("hidden", note === "");
    }
    this.setReasonNote(
      this.glassSolidNote,
      rounded
        ? "Glass solid applies in Surface."
        : shaped
          ? GLASS_SOLID_SHAPED_NOTE
          : block !== undefined
            ? glassSolidGeneralNote(state.transforms)
            : "",
    );
  }

  /** Report every Depth lift amount (the sliders are the source of truth;
   * a numeric companion has already written its range on input). */
  private emitDepthLift(phase: "input" | "commit"): void {
    const amounts = { ...NO_DEPTH_LIFT };
    for (const [key, row] of Object.entries(this.depthLiftRows)) {
      const value = Number(row.slider.value);
      amounts[key as keyof ResolvedDepthLift] = value;
      row.label.textContent = value === 0 ? "off" : value.toFixed(2);
    }
    this.handlers?.onDepthLift(amounts, phase);
  }

  /**
   * Keep operational copy about the renderer the user is looking at. The
   * longer cross-renderer explanation lives in optional panel disclosures;
   * controls keep describing these short, visible nodes so keyboard and
   * assistive-technology users hear the consequence before editing.
   */
  private syncContextualGuidance(state: AppState, nonFlat: boolean): void {
    const mode = state.renderMode;
    const deferredGeometry = nonFlat || state.balloonEcho;
    // This node belongs to the Points-only Scene color section. Renderer-
    // specific color sections describe their own controls directly.
    this.colorTimingHint.textContent = "Changes apply immediately in Points.";

    if (mode === "points") {
      this.transformTimingHint.textContent =
        "Geometry follows Auto-update; color changes apply immediately.";
      this.xaosEditHint.textContent = "Changes update Points immediately.";
      this.balloonTimingHint.textContent =
        "Changes apply immediately in Points.";
      this.symmetryEditHint.textContent =
        "Changes update Points; switching between 3D and 4D regenerates them.";
      this.scheduleEditHint.textContent =
        "Choosing a source copies it. Changes update Points immediately.";
      this.depthLiftEditHint.textContent =
        "Changes update Points; switching between 3D and 4D regenerates them.";
      this.captureSizeTimingHint.textContent = "Used by the next capture.";
    } else if (mode === "flame" || mode === "solid") {
      const label = mode === "flame" ? "Flame" : "Solid";
      this.transformTimingHint.textContent = deferredGeometry
        ? `Geometry changes apply next time you enter ${label}.`
        : `${label} restarts after geometry changes settle.`;
      this.xaosEditHint.textContent = deferredGeometry
        ? `Changes apply next time you enter ${label}.`
        : `Changes restart ${label} after editing stops.`;
      this.balloonTimingHint.textContent =
        mode === "solid"
          ? "Changes apply immediately in Solid."
          : "Changes restart Flame.";
      this.symmetryEditHint.textContent = `Changes restart ${label} within the same dimension; 3D/4D changes return to Points.`;
      this.scheduleEditHint.textContent = `Choosing a source copies it. ${
        deferredGeometry
          ? `Changes apply next time you enter ${label}.`
          : `Changes restart ${label} after editing stops.`
      }`;
      this.depthLiftEditHint.textContent = deferredGeometry
        ? `Changes apply next time you enter ${label}.`
        : `Changes restart ${label} after editing stops.`;
      this.captureSizeTimingHint.textContent =
        mode === "flame"
          ? "Changing size restarts Flame at the new dimensions; motion clips use it too."
          : // Solid refuses motion clips; only a capture reads the size.
            "Used by the next capture.";
    } else if (mode === "glass") {
      this.transformTimingHint.textContent = "Map edits grow a new Glass skin.";
      this.xaosEditHint.textContent = "Changes grow a new Glass skin.";
      this.balloonTimingHint.textContent = "";
      this.symmetryEditHint.textContent = "Changes grow a new Glass skin.";
      this.scheduleEditHint.textContent =
        "Choosing a source copies it. Schedule edits grow a new Glass skin.";
      this.depthLiftEditHint.textContent = "Depth lift grows a new Glass skin.";
      this.captureSizeTimingHint.textContent = "Used by the next capture.";
    } else {
      this.transformTimingHint.textContent =
        "Geometry changes restart Surface; unsupported changes return to Points.";
      this.xaosEditHint.textContent = "Changes restart Surface when supported.";
      this.balloonTimingHint.textContent =
        "On/off and palette changes restart Surface; size and tint stay live.";
      this.symmetryEditHint.textContent =
        "Changes apply next time you enter Surface.";
      this.scheduleEditHint.textContent =
        "Choosing a source copies it. Changes restart Surface when supported.";
      this.depthLiftEditHint.textContent = "Used by Points, Flame and Solid.";
      this.captureSizeTimingHint.textContent =
        "Used by the next capture or motion clip.";
    }

    if (mode === "points") {
      this.sphereInversionTimingHint.textContent =
        "Construction edits regenerate Points (following Auto-update).";
    } else if (mode === "surface") {
      this.sphereInversionTimingHint.textContent =
        "Construction edits restart Surface.";
    } else {
      this.sphereInversionTimingHint.textContent =
        "Unavailable in this renderer; the note below says why.";
    }
    const transformColorTiming = this.doc.getElementById(
      "transformColorTimingHint",
    );
    if (transformColorTiming) {
      transformColorTiming.textContent =
        mode === "points"
          ? "Index recolors Points immediately; Speed is used by Flame and Solid."
          : mode === "surface"
            ? "Index restarts an IFS Surface using Palette; Speed is saved for Flame and Solid."
            : `Changes restart ${mode === "flame" ? "Flame" : "Solid"} when its gradient palette uses them.`;
    }
    const materialTiming =
      mode === "surface"
        ? "Changes restart Surface when this map is used."
        : "Used next time you enter an eligible Surface.";
    const finishTiming = this.doc.getElementById("transformFinishTimingHint");
    if (finishTiming) finishTiming.textContent = materialTiming;
    const patternTiming = this.doc.getElementById("transformPatternTimingHint");
    if (patternTiming) patternTiming.textContent = materialTiming;
  }

  /** Keep space tiling's authored status visible across renderer changes.
   * The arm chooser (finite groups vs mirrored lattice) drives which
   * parameter rows are visible; the optional catalog ShapeSpec is only a
   * narrowing clip, so it stays independent of the arm. Options from the
   * other dimension remain named but disabled, while a mismatched imported
   * document retains its selected value and an adjacent recovery reason. */
  private syncTilingRows(state: AppState, nonFlat: boolean): void {
    const applies = resolvePanelApplicability("spaceTiling", this.panelContext);
    this.setScalarDisabled(
      "tilingEnabledCheckbox",
      applies.kind === "disabled",
    );
    if (applies.kind === "disabled") {
      this.tilingTimingHint.classList.add("hidden");
      this.tilingControls.classList.add("hidden");
      this.tilingNote.textContent = applies.reason;
      return;
    }
    this.tilingTimingHint.classList.remove("hidden");
    const tiling = state.tiling;
    const lattice = tiling !== undefined && isLatticeTilingSpec(tiling);
    // A symmetry edit can author a 3D↔4D transition while Solid deliberately
    // keeps its entry worker/frame until Points regenerates and the renderer
    // is re-entered. An active resolution therefore owns the timing label;
    // current document dimensionality is only the pre-entry/refusal fallback.
    const solidWorkerBaked =
      this.solidTilingStatus !== null
        ? this.solidTilingStatus.application === "worker-baked"
        : nonFlat;
    const solidDimensionHeld =
      this.solidTilingStatus !== null && solidWorkerBaked !== nonFlat;
    this.tilingControls.classList.toggle("hidden", !tiling);
    this.tilingGroupRow.classList.toggle("hidden", !tiling || lattice);
    this.tilingCellScaleRow.classList.toggle("hidden", !tiling || !lattice);
    this.tilingTimingHint.textContent =
      state.renderMode === "points"
        ? state.autoUpdate
          ? "Auto-update is on — changes regenerate Points automatically."
          : "Auto-update is off — use Regenerate to apply changes to Points."
        : state.renderMode === "flame"
          ? "Tiling edits restart Flame from the same seed and frozen view."
          : state.renderMode === "surface"
            ? lattice
              ? "Changing cell scale is live; changing kind or clip restarts Surface."
              : "Changes restart Surface without resetting the view."
            : solidDimensionHeld
              ? "This Solid frame keeps its entry dimension; authored tiling applies after Points regeneration and renderer re-entry."
              : solidWorkerBaked
                ? "Tiling edits restart the 4D Solid worker; rotor and W-slice edits restart it on release."
                : "Tiling edits are live in 3D Solid; reflected copies re-fold per frame.";

    const kind = this.scalarSelect("tilingKind");
    const group = this.scalarSelect("tilingGroup");
    const clip = this.scalarSelect("tilingClip");
    // Balloon makes the infinite lattice dormant, so dependent details
    // disable while the kind selector offers finite reflections as recovery.
    // Dimension and clip-shape refusals do NOT disable: those
    // selectors are their adjacent recovery paths.
    const dormant = lattice && state.balloonEcho;
    kind.disabled = false;
    group.disabled = dormant;
    clip.disabled = dormant;
    this.setScalarDisabled("tilingCellScaleSlider", dormant);
    for (const option of Array.from(group.options)) {
      option.disabled = nonFlat
        ? option.value.endsWith("3")
        : option.value.endsWith("4");
    }
    const clipValue = tilingClipSelectValue(state);
    this.tilingAuthoredClipOption.hidden = clipValue !== "authored";

    if (!tiling) {
      const staleTiledPoints =
        state.renderMode === "points" &&
        !this.pointTilingMatchesAuthored &&
        this.landedPointTilingOutcome?.availability === "active";
      this.tilingNote.textContent = staleTiledPoints
        ? state.autoUpdate
          ? "Off is authored — Points still shows the earlier tiled cloud while its untiled replacement runs."
          : "Off is authored, but Points still shows the earlier tiled cloud — Auto-update is off; use Regenerate to apply Off."
        : "Off — Points, Flame, Solid, and Surface render the original attractor once.";
      return;
    }

    if (lattice) {
      let note: string;
      if (state.balloonEcho) {
        note =
          "Unavailable with Balloon — the infinite lattice has no finite enclosing ball. Turn Balloon off or choose finite reflections." +
          this.pointsTilingPendingSuffix(state, "Balloon");
      } else if (tiling.clip && shapeMeshIds(tiling.clip).length > 0) {
        note =
          "Unavailable — tiling clips must be analytic. Choose None or an analytic clip." +
          this.pointsTilingPendingSuffix(state);
      } else if (state.renderMode === "points") {
        note = this.pointsTilingNote(state);
      } else if (state.renderMode === "flame") {
        note = this.flameTilingNote();
      } else if (state.renderMode === "solid") {
        note = this.solidTilingNote(nonFlat);
      } else {
        note =
          "Active in Surface — the attractor repeats in x and z (and w in 4D) at the cell scale above.";
      }
      if (nonFlat && state.renderMode !== "solid") {
        note +=
          state.renderMode === "flame"
            ? " In 4D Flame, raw lattice images are reduced by the frozen rotor and soft slice."
            : " 4D lattice tiling uses the zero-thickness W slice; slab thickness is unavailable while tiled.";
      }
      this.tilingNote.textContent = note;
      return;
    }

    const wants4 = tiling.group.endsWith("4");
    let note: string;
    // Keep refusal precedence identical to the disabled-state decision above:
    // a disabled recovery selector must always be accompanied by the reason
    // that tells the author how to re-enable it.
    if (wants4 !== nonFlat) {
      note =
        `${tiling.group.toUpperCase()} is a ${wants4 ? "4D" : "3D"} group, but this document is ${nonFlat ? "4D" : "3D"}. Choose a group under ${nonFlat ? "4D" : "3D"}.` +
        this.pointsTilingPendingSuffix(state);
    } else if (tiling.clip && shapeMeshIds(tiling.clip).length > 0) {
      note =
        "Unavailable — finite tiling clips must be analytic. Choose None or an analytic clip." +
        this.pointsTilingPendingSuffix(state);
    } else if (state.renderMode === "points") {
      note = this.pointsTilingNote(state);
    } else if (state.renderMode === "flame") {
      note = this.flameTilingNote();
    } else if (state.renderMode === "solid") {
      note = this.solidTilingNote(nonFlat);
    } else {
      note =
        "Active in Surface; edits restart the render and preserve its view.";
    }
    if (nonFlat && state.renderMode !== "solid") {
      note +=
        state.renderMode === "flame"
          ? " In 4D Flame, raw reflected images are reduced by the frozen rotor and soft slice."
          : " 4D finite tiling composes with slab thickness for segment-exact fold sets; other systems keep the zero-thickness slice.";
    }
    this.tilingNote.textContent = note;
  }

  /** Request-associated Points half of the shared tiling disclosure. Static
   * document refusals are handled before this method, so a landed worker
   * outcome can never mask the adjacent Balloon/dimension/mesh
   * recovery reason. */
  private pointsTilingNote(state: AppState): string {
    if (!this.pointTilingMatchesAuthored) {
      return state.autoUpdate
        ? "Awaiting regeneration — Points is still showing an earlier point-cloud result while the latest request runs."
        : "Stale Points result — Auto-update is off; use Regenerate to apply the authored tiling.";
    }
    const outcome = this.landedPointTilingOutcome;
    if (!outcome) {
      return state.autoUpdate
        ? "Awaiting regeneration — the authored tiling has not produced a Points result yet."
        : "Awaiting regeneration — Auto-update is off; use Regenerate to apply the authored tiling.";
    }
    if (outcome.availability === "refused") {
      return `Unavailable in Points — ${outcome.note}`;
    }
    const label = pointCountLabel(this.landedPointCount, outcome);
    if (outcome.fill === "underfilled") {
      return `Active in Points — ${label}; the bounded source-attempt budget was exhausted.`;
    }
    if (outcome.fill === "empty") {
      return `Active in Points — ${label}; no canonical source produced a tiled image.`;
    }
    return `Active in Points — ${label}.`;
  }

  /** Worker-associated Flame half of the shared tiling disclosure. Keeping
   * the last result while a new session is pending lets an authored edit read
   * as "Applying"; the first result, with nothing yet associated, reads as
   * "Preparing" instead. Static document conflicts are handled before this
   * method so their adjacent recovery remains authoritative. */
  private flameTilingNote(): string {
    const outcome = this.flameTilingOutcome;
    if (this.flameTilingPending) {
      return outcome === undefined
        ? "Preparing in Flame — resolving the authored tiling before accumulation; Flame will restart from the same seed and frozen view."
        : "Applying in Flame — restarting with the authored tiling from the same seed and frozen view.";
    }
    if (outcome === undefined) {
      return "Preparing in Flame — waiting for the authored tiling result before accumulation.";
    }
    if (outcome.availability === "off") {
      return "Applying in Flame — waiting for the authored tiling to replace the worker's untiled result from the same seed and frozen view.";
    }
    if (outcome.availability === "refused") {
      return `Unavailable in Flame — ${outcome.note}`;
    }
    return outcome.kind === "lattice"
      ? "Active in Flame — bounded mirrored lattice images accumulate with coverage-weighted density."
      : "Active in Flame — bounded reflected images accumulate with multiplicity-correct weighted density.";
  }

  /** Synchronously-resolved Solid half of the shared tiling disclosure. The
   * application discriminator keeps the 3D material fold distinct from 4D's
   * pre-projection worker deposition. */
  private solidTilingNote(nonFlat: boolean): string {
    const status = this.solidTilingStatus;
    if (!status) {
      return "Preparing in Solid — resolving the authored tiling before accumulation.";
    }
    const workerBaked = status.application === "worker-baked";
    if (workerBaked !== nonFlat) {
      return `Held in ${workerBaked ? "4D" : "3D"} Solid — the current frame keeps its entry tiling; authored changes apply after Points regeneration and renderer re-entry.`;
    }
    if (status.status === "off") {
      return "Solid renders the original attractor — tiling is off.";
    }
    if (status.status === "refused") {
      return `Unavailable in Solid — ${status.note}`;
    }
    const lattice = isResolvedLatticeTiling(status.resolved);
    if (workerBaked) {
      return lattice
        ? "Active in 4D Solid — bounded mirrored x/z/w images are baked into density before projection; copies resolve coarser than in the other renderers because the volume spans the shared lattice window; edits restart accumulation."
        : "Active in 4D Solid — bounded reflected images are baked into density before projection; edits restart accumulation.";
    }
    return lattice
      ? "Active in 3D Solid — the canonical density volume mirrors in x and z at the cell scale above."
      : "Active in 3D Solid — reflected copies render through the canonical density volume.";
  }

  /** Suffix for a document-level refusal while Points is still showing an
   * older result. Balloon stays dormant over a landed lattice until a
   * finite or ordinary replacement lands. */
  private pointsTilingPendingSuffix(
    state: AppState,
    conflict?: "Balloon",
  ): string {
    if (
      state.renderMode !== "points" ||
      this.pointTilingMatchesAuthored ||
      this.landedPointTilingOutcome?.availability !== "active"
    ) {
      return "";
    }
    const replacement = state.autoUpdate
      ? "the replacement request lands"
      : "you use Regenerate";
    if (
      conflict === "Balloon" &&
      this.landedPointTilingOutcome.kind === "lattice"
    ) {
      return ` Points still shows the earlier tiled cloud, so Balloon stays dormant until ${replacement}.`;
    }
    return ` Points still shows the earlier tiled cloud until ${replacement}.`;
  }

  /** Reflect scalar state into labels, inputs, the help box, and the panel. */
  updateLabels(state: AppState): void {
    // Release the replaced system's sections BEFORE their owners re-sync, so
    // an owner's own disabled state (a one-transform Remove) wins afterwards.
    this.sphereInversionPresent = state.sphereInversion !== undefined;
    if (!this.sphereInversionPresent) this.releaseSphereInversionDormancy();
    this.transformCount.textContent = String(state.transforms.length);
    const transformLimitReached = state.transforms.length >= MAX_TRANSFORMS;
    this.addBtn.disabled = transformLimitReached;
    this.addEmitterSelect.disabled = transformLimitReached;
    this.removeBtn.disabled = state.transforms.length <= 1;
    // One table-driven sync for every scalar control (see control-spec.ts's
    // SCALAR_CONTROLS): the element's value/checked from the spec's `read`,
    // the readout text from its `label` — replacing the old per-control
    // lines. Kind discriminates the spec union; the instanceof narrows the
    // element to match (a checkbox spec is always bound to an <input>).
    for (const { spec, input, label, numeric } of this.scalars.values()) {
      if (spec.kind === "checkbox") {
        if (input instanceof HTMLInputElement) input.checked = spec.read(state);
      } else if (spec.kind === "range") {
        const value = spec.numeric.read(state);
        // Most numeric domains are fixed. Imported condensation/trap bands may
        // legitimately exceed the sliders' convenience spans, so expand to
        // the document instead of clamping or throwing during synchronization
        // (the authored-shape editor follows the same rule). Twist is the one
        // genuinely state-dependent bound: a full turn aliases zero, making
        // order - 1 the last distinct value.
        const span = spec.numeric.bounds?.(state) ?? spec.numeric;
        let min = Math.min(span.min, value);
        let max =
          spec.id === "symmetryTwistSlider"
            ? Math.min(spec.numeric.max, state.symmetry.order - 1)
            : Math.max(span.max, value);
        if (spec.numeric.bounds && input instanceof HTMLInputElement) {
          // A state-dependent span also moves the retained range element,
          // BEFORE setValue maps the thumb (a browser sanitizes a range's
          // value into its min/max). While the slider is focused — mid-drag —
          // it only widens, so the track never rescales under the pointer.
          if (this.doc.activeElement === input) {
            min = Math.min(min, Number(input.min));
            max = Math.max(max, Number(input.max));
          }
          input.min = String(min);
          input.max = String(max);
        }
        numeric?.setBounds({ min, max, step: spec.numeric.step });
        numeric?.setAllowedValues(spec.numeric.allowedValues);
        numeric?.setValue(value);
        // setValue also maps the retained thumb. Write the spec's canonical
        // range-domain value last so off-detent/logarithmic controls keep the
        // same nearest-thumb policy as before this feature.
        input.value = spec.read(state);
      } else {
        input.value = spec.read(state);
      }
      if (spec.label && label) label.textContent = spec.label.text(state);
    }
    this.syncCustomPaletteEditors(state);
    this.syncBalloonCustomPaletteEditor(state);
    this.surfaceLightingControls.sync(state);
    const authoredLighting = state.surface.lighting !== undefined;
    this.surfaceLightingDisclosure.textContent = authoredLighting
      ? "Authored lights override; changes restart Surface."
      : state.renderMode === "points"
        ? "Surface uses this light until you place your own."
        : "Changes apply immediately; Environment is Surface-only.";
    const environment = this.scalars.get("surfaceEnvLightSlider");
    if (environment?.input instanceof HTMLInputElement) {
      environment.input.disabled = authoredLighting;
      environment.numeric?.setDisabled(authoredLighting);
    }

    // The Hybrid schedule rows reflect the DOCUMENT's block: the picker
    // shows the installed sentinel (the document stores B's maps, not
    // their source, so no source name can honestly survive a
    // reload/undo) and the depth slider the block's depth (0 = absent).
    const schedule = state.schedule;
    this.scheduleInstalledOption.hidden = schedule === undefined;
    if (schedule) {
      this.scheduleInstalledOption.textContent = `System B (${schedule.transforms.length} maps)`;
      this.scheduleSource.value = "__installed";
      this.scheduleDepthNumeric.setValue(schedule.depth);
      this.scheduleDepthLabel.textContent = String(schedule.depth);
    } else {
      this.scheduleSource.value = "";
      this.scheduleDepthNumeric.setValue(0);
      this.scheduleDepthLabel.textContent = "off";
    }

    // The Depth lift rows reflect the DOCUMENT's block (absent = both 0).
    // Surface traces the estimator and never the plotted points, so the
    // section is refused there with its reason beside the controls.
    const lift = resolveDepthLift(state.depthLift);
    const liftRefused = state.renderMode === "surface";
    for (const [key, row] of Object.entries(this.depthLiftRows)) {
      const value = lift[key as keyof ResolvedDepthLift];
      row.numeric.setValue(value);
      row.label.textContent = value === 0 ? "off" : value.toFixed(2);
      row.numeric.setDisabled(liftRefused);
    }
    this.depthLiftDormantNote.textContent = liftRefused
      ? "Surface traces the estimator, not plotted points, so it ignores the depth lift."
      : "";
    this.depthLiftDormantNote.classList.toggle("hidden", !liftRefused);

    this.finalTransformToggle.checked = state.finalTransform !== undefined;
    this.sphereInversionPresent = state.sphereInversion !== undefined;
    const dormantLens =
      state.sphereInversion !== undefined && state.finalTransform !== undefined;
    this.setReasonNote(
      this.finalLensNote,
      dormantLens ? SPHERE_INVERSION_DORMANT_REASON : "",
    );
    this.finalLensNote.classList.toggle("hidden", !dormantLens);
    this.syncSphereInversionSection(state);
    this.syncGlassSolidSection(state);

    // The render-mode segmented control is the panel's one fixed switch
    // between the three sibling renderers; each mode's own params show
    // beneath it. Reflect the active segment…
    for (const mode of RENDER_MODES) {
      const active = state.renderMode === mode;
      this.modeButtons[mode].classList.toggle("active", active);
      this.modeButtons[mode].setAttribute("aria-pressed", String(active));
    }
    // …and swap in the active mode's contextual inspectors. Each renderer
    // owns one visible Scene color section; Atmosphere remains shared, with
    // Fog/Tint's finer gate owned by syncFogRows.
    const rendering = state.renderMode !== "points";
    this.pointsLayoutRow.classList.toggle("hidden", rendering);
    // "4D" is a DERIVED property of the system (see affine4.ts's systemIsFlat
    // via state.ts's systemIsNonFlat), NOT a fourth render mode — so this is a
    // VIEW gate, orthogonal to the segmented control above. The presets block,
    // transform list, and editor all STAY VISIBLE and live for a non-flat
    // system exactly as for a flat one — only the controls that are genuinely
    // meaningless while viewing the 4D shader path (color mode/contrast, depth
    // style — neither reaches the 4D projection or its own w-driven coloring;
    // symmetry, by contrast, stays put — the 4D chaos game has a kaleidoscope
    // stage of its own) hide; their 4D look siblings (the 4D Color and
    // depth-fade rows) replace them in the corresponding Color and Depth
    // sections, and the 4D View section's tumble/slice block replaces the 3D
    // View block. All four render
    // modes stay available while non-flat: the flame/solid renders snapshot
    // the entry 4D view and restart on settled manual edits, and the surface
    // tracer poses the 4D attractor live. Flame and Solid accept settled
    // manual rotor/slice edits by restarting their active worker; Surface
    // re-poses and re-marches every frame.
    // What the ACTIVE mode draws: a sphere-inversion block's dimension in
    // Surface, the preserved transforms' in Points/Flame/Solid (state.ts).
    const nonFlat = displayedIsNonFlat(state);
    this.viewIsNonFlat = nonFlat;
    this.pointsParallelViewsNote.textContent = nonFlat
      ? "When on, X, Y, and Z use parallel views of the projected 4D scene. Current, 4D rotation, and the W slice are unchanged."
      : "When on, X, Y, and Z keep the same size at every depth. Current stays perspective.";
    this.automaticMotionParked =
      state.renderMode === "surface" ||
      state.renderMode === "glass" ||
      (nonFlat &&
        (state.renderMode === "flame" || state.renderMode === "solid"));
    this.automaticMotionParkedHint.textContent =
      state.renderMode === "glass"
        ? "Glass pauses automatic motion for refinement and keeps manual turns live."
        : state.renderMode === "surface"
          ? "Surface pauses automatic motion while rendering settles; your setting resumes in Points or Solid."
          : "Automatic motion pauses for this 4D render. Manual 4D turns and W-slice changes restart it.";
    const panelContext: PanelContext = {
      renderMode: state.renderMode,
      dimension: nonFlat ? "nonFlat" : "flat",
      surfaceKind: this.surfaceSessionKind,
    };
    this.panelContext = panelContext;
    this.syncTilingRows(state, nonFlat);
    this.syncPointsViewLayout();
    this.syncContextualGuidance(state, nonFlat);
    // A non-flat system in Surface mode is always the 4D tracer: the session
    // routes on this same predicate (main.ts's systemPartsAreNonFlat branch),
    // ahead of the flat-only escape-time and fold/affine paths.
    const exactGlass =
      state.renderMode === "glass" &&
      glassUsesExactSpheres(state.sphereInversion);
    this.fourDSurfaceLive =
      nonFlat && (state.renderMode === "surface" || exactGlass);
    this.panelTitle.textContent = nonFlat ? "4D IFS Fractal" : "3D IFS Fractal";
    for (const section of this.pointsSections) {
      section.classList.toggle("hidden", rendering);
    }
    this.syncFogRows(state, nonFlat);
    for (const section of this.flameSections) {
      section.classList.toggle("hidden", state.renderMode !== "flame");
    }
    for (const section of this.solidSections) {
      section.classList.toggle("hidden", state.renderMode !== "solid");
    }
    for (const [mode, controls] of Object.entries(
      this.rendererQualityControls,
    )) {
      controls.classList.toggle("hidden", mode !== state.renderMode);
    }
    this.byId("rendererQualitySection").classList.toggle(
      "hidden",
      state.renderMode === "glass",
    );
    this.glassSection.classList.toggle(
      "hidden",
      resolvePanelApplicability("glassInspector", panelContext).kind !==
        "enabled",
    );
    this.byId("roundedGlassControls").classList.toggle("hidden", exactGlass);
    this.byId("glassTimingHint").classList.toggle("hidden", exactGlass);
    this.byId("glassExactNote").classList.toggle("hidden", !exactGlass);
    const look = this.scalarSelect("glassLook");
    for (const option of look.options) {
      option.hidden = exactGlass && option.value !== "clear";
    }
    look.disabled = exactGlass;
    if (exactGlass) {
      look.value = "clear";
      look.setAttribute("aria-describedby", "glassExactNote");
    } else {
      look.removeAttribute("aria-describedby");
    }
    this.glassColorStrengthRow.classList.toggle(
      "hidden",
      state.glass?.look !== "colored",
    );
    this.adaptiveResolutionRow.classList.toggle(
      "hidden",
      state.renderMode !== "points" && state.renderMode !== "solid",
    );
    const surfaceInspectorApplicability = resolvePanelApplicability(
      "surfaceInspector",
      panelContext,
    );
    for (const section of this.surfaceSections) {
      section.classList.toggle(
        "hidden",
        surfaceInspectorApplicability.kind !== "enabled",
      );
    }
    // The classic light's rows also show in Points while no lights are
    // placed: they steer the Light marker there, and Surface reads them on its
    // next entry. A placed rig overrides them, so Points drops them then.
    // View / Device, browser lifetime: only Surface and Solid read it. Points
    // shows its guides while the Lighting section is open; Flame is unlit.
    this.lightMarkersRow.classList.toggle(
      "hidden",
      state.renderMode !== "surface" && state.renderMode !== "solid",
    );
    this.surfaceRendererLightingGroup.classList.toggle(
      "hidden",
      surfaceInspectorApplicability.kind !== "enabled" &&
        !(
          state.renderMode === "points" && state.surface.lighting === undefined
        ),
    );
    // The surface palette select means anything for "palette", "rings",
    // "sheets" and "shapeTrap" — all four sample the user-selected palette
    // — like glowBrightnessRow, hidden whenever none of those is active.
    this.surfacePaletteRow.classList.toggle(
      "hidden",
      state.surface.colorSource !== "palette" &&
        state.surface.colorSource !== "rings" &&
        state.surface.colorSource !== "sheets" &&
        state.surface.colorSource !== "shapeTrap",
    );
    // The color-speed slider only shapes the "palette" source's orbit-trap
    // blend weight — inert for rings/sheets (a different coordinate off
    // the same descent) and every other source, so it hides unless
    // "palette" is exactly the active one.
    this.surfaceColorSpeedRow.classList.toggle(
      "hidden",
      state.surface.colorSource !== "palette",
    );
    // One shared Balloon presentation stays in place across renderer and
    // dimension changes. Surface route and Solid centre refusals disable that
    // authored editor in place without clearing its document state.
    this.syncBalloonRows(panelContext);
    this.syncSolidFloorRows(state);
    this.syncFlameHighlightRow(state);
    this.syncSurfaceFloorRows(panelContext);
    // The shape trap independently states the same forward-orbit consumer
    // set; it is not inferred from Balloon's complementary refusal. Sub-rows
    // still wait for authored feature predicates below.
    const surfaceTrapApplicability = resolvePanelApplicability(
      "surfaceTrap",
      panelContext,
    );
    this.surfaceTrapSection.classList.toggle(
      "hidden",
      surfaceTrapApplicability.kind !== "enabled",
    );
    this.surfaceTrapControls.classList.toggle("hidden", !state.shapeTrap);
    // The chain twist's section, one applicability read beside the trap's:
    // visible while an escape-shaped or bulb session marches (escape4
    // reports kind "escape"). Its 4D rows show when the SET is 4D —
    // the document is non-flat, or the authored block already carries a w
    // extension — and hide on a flat 3D chain, where those sliders would
    // silently author an unreachable lift. The eligibility note beside the
    // gate carries the dormant/refused scope. NO control is disabled on a
    // bulb session: the bulb core applies the 3D rows (bulb-de.ts's CHAIN
    // TWIST paragraph), and a w row already authored into the block must
    // stay editable, because clearing it is the way out of the gate's
    // "clear the twist's w rows" refusal.
    this.chainTwistSection.classList.toggle(
      "hidden",
      resolvePanelApplicability("chainTwist", panelContext).kind !== "enabled",
    );
    this.chainTwist4DRows.classList.toggle(
      "hidden",
      !nonFlat && !twistWIsNonTrivial(state.chainTwist ?? {}),
    );
    // The Menger carve's section — always reachable (it AUTHORS the second
    // subject block), its controls disabled beside the mode reason in
    // Flame/Solid, whose renders refuse the family. Its 4D rows show when
    // the block already carries a w extension (the same both-ways rule the
    // chain twist's 4D rows read; the block IS the scene's dimension, so
    // nonFlat alone would be circular with it).
    this.syncMengerTwistSection(state, nonFlat);
    this.mengerTwist4DRows.classList.toggle(
      "hidden",
      !nonFlat && !twistWIsNonTrivial(state.mengerTwist ?? {}),
    );
    // The Sphairahedron section — always reachable (it AUTHORS the third
    // subject block), its controls disabled beside the mode reason in
    // Flame/Solid, whose renders refuse the family. Its moduli rows show
    // what the block's family reads; the sphere-inversion sync's shape.
    this.syncSphairahedronSection(state);
    this.syncAuthoredShapeEditor(
      this.surfaceTrapPrimitiveEditor,
      state.shapeTrap?.shape,
      shapeTrapSelectValue(state),
      "trap",
      (shape) => this.handlers?.onShapeTrapShape(shape),
    );
    this.surfaceTrapThresholdRow.classList.toggle(
      "hidden",
      state.shapeTrap?.mode !== "threshold",
    );
    // Color trapping is valid on every forward-orbit object. Geometry is
    // narrower: only a conformal fold-only escape chain has the derivative
    // contract needed to pull a posed SDF back into the distance union. Keep
    // the color controls reachable on bulbs/power/anisotropic chains while
    // hiding the inapplicable geometry switch itself.
    const trapGeometryRestriction = state.shapeTrap
      ? surfaceTrapGeometryRestriction(state.transforms, nonFlat)
      : null;
    const trapGeometryApplicability = resolvePanelApplicability(
      "surfaceTrapGeometry",
      panelContext,
    );
    const trapGeometryRelevant =
      state.shapeTrap !== undefined &&
      trapGeometryApplicability.kind === "enabled" &&
      trapGeometryRestriction === null;
    this.surfaceTrapGeometryRow.classList.toggle(
      "hidden",
      !trapGeometryRelevant,
    );
    this.surfaceTrapGeometryLevels.classList.toggle(
      "hidden",
      !trapGeometryRelevant || state.shapeTrap?.geometry !== true,
    );
    this.surfaceTrapGeometryCustom.classList.toggle(
      "hidden",
      !trapGeometryRelevant ||
        state.shapeTrap?.geometry !== true ||
        shapeTrapGeometryBandMode(state) !== "custom",
    );
    const condensationApplicability = resolvePanelApplicability(
      "surfaceCondensation",
      panelContext,
    );
    const condensationLive =
      condensationApplicability.kind === "enabled" &&
      state.transforms.some(
        (transform) =>
          (transform.weight ?? 1) > 0 && transform.emitter !== undefined,
      );
    this.surfaceCondensationSection.classList.toggle(
      "hidden",
      !condensationLive,
    );
    this.surfaceCondensationCustom.classList.toggle(
      "hidden",
      !condensationLive ||
        state.condensationDepthBand?.maxDepth === 0 ||
        state.condensationDepthBand === undefined,
    );
    // …including each render's status block above the accordion. Undo/Redo
    // remains visible in the shared strip because both the buttons and their
    // keyboard shortcuts time-travel the document in every mode.
    this.flameStatus.classList.toggle("hidden", state.renderMode !== "flame");
    this.solidStatus.classList.toggle("hidden", state.renderMode !== "solid");
    this.glassStatus.classList.toggle("hidden", state.renderMode !== "glass");
    this.recordMotionBtn.disabled = state.renderMode === "glass";
    this.byId("recordMotionRow").classList.toggle(
      "hidden",
      state.renderMode === "glass",
    );
    this.byId("recordMotionHint").textContent =
      state.renderMode === "glass"
        ? "Automatic motion clips are available in Flame, Solid and Surface."
        : "Records Flame, Solid or Surface automatic motion, one fully rendered frame at a time.";
    this.surfaceStatus.classList.toggle(
      "hidden",
      state.renderMode !== "surface",
    );
    // One stable View section follows every live-camera renderer. Flat Solid
    // keeps its automatic turntable; Surface keeps manual camera/rotor/slice
    // controls but visibly parks continuous motion so refinement can settle.
    // syncContinuousZoomAvailability owns flat Flame's exception so toggling
    // an armed mode off can hide this shell immediately. A non-flat
    // Flame/Solid keeps manual rotor/slice controls through restart-on-settle.
    this.syncViewRows();
    // The slice-relative option only touches the w-ramp palettes, so its row
    // hides under the baked 4D color modes — the same single source of truth
    // (color.ts) the shader's bake-vs-uniform dispatch keys on — and under a
    // live surface session, whose tracer has no w ramp at all (its color
    // sources are by-transform / palette / height / 4D radius / rings /
    // sheets, none of which the remap touches).
    this.fourDSliceRelColorRow.classList.toggle(
      "hidden",
      this.fourDSurfaceLive ||
        state.renderMode === "glass" ||
        fourDColorNeedsAttribute(state.fourDColor),
    );
    // Inside Points, dormant flat look remains visible-disabled beside an
    // accessible reason instead of silently disappearing. Its stored value
    // is untouched and becomes editable again when the document returns to
    // flat. The whole Points Scene color section is mode-gated above.
    this.colorModeRow.classList.remove("hidden");
    this.scalarInput("colorMode").disabled = nonFlat;
    this.colorDimensionalRefusal.classList.toggle("hidden", !nonFlat);
    // The active 4D look sits beside that dormant flat selector in the same
    // authored Color home rather than moving into View.
    this.fourDColorRow.classList.toggle("hidden", !nonFlat);
    this.fourDDepthFadeRow.classList.toggle("hidden", !nonFlat);
    this.renderStyleRow.classList.remove("hidden");
    const renderStyle = this.scalarInput("renderStyle") as HTMLSelectElement;
    renderStyle.disabled = false;
    // The dedicated 4D material/composer carries Glow/Bloom and DOF. Aerial's
    // colored fog and EDL's single-front-depth assumption still do not compose
    // with translucent additive W layers, so disable exactly those choices
    // without erasing a stored flat selection.
    for (const option of renderStyle.options) {
      option.disabled =
        nonFlat && (option.value === "aerial" || option.value === "edl");
    }
    this.depthDimensionalRefusal.classList.toggle("hidden", !nonFlat);
    // The Symmetry section deliberately does NOT gate on `nonFlat`: every
    // render path sweeps or expands the kaleidoscope for a 4D system too, so
    // the controls stay editable — and the old "parked kaleidoscope" note died
    // with the hiding, since no authored symmetry is inert anymore (a w-plane
    // or twist makes the system itself 4D). The manual brightness override
    // only means anything for the glow render style, so — like the flame/solid
    // sub-panels above — it's hidden whenever that style isn't the active one
    // under the stored Glow selection even while non-flat, where it remains
    // visible-disabled with its parent refusal.
    this.glowBrightnessRow.classList.toggle(
      "hidden",
      state.renderStyle !== "glow",
    );
    this.setScalarDisabled("glowBrightnessSlider", false);
    // The shared ramp/contrast inputs also feed Surface Height/Radius. Keep
    // those rows reachable during such a Surface session independently of
    // the Points/4D color selection shown above; otherwise the active
    // dimensional color choice owns their ordinary dependent visibility.
    const activeSurfaceRamp =
      state.renderMode === "surface" &&
      (state.surface.colorSource === "height" ||
        state.surface.colorSource === "radius");
    this.rampPaletteRow.classList.toggle(
      "hidden",
      !activeSurfaceRamp &&
        (nonFlat
          ? !fourDColorModeUsesRampPalette(state.fourDColor)
          : !colorModeUsesRampPalette(state.colorMode)),
    );
    // Contrast is part of Surface's normalized Height/Radius LUT in both
    // dimensions; outside that active consumer it remains flat Points detail.
    const storedFlatGamma = colorModeUsesGamma(state.colorMode);
    const activeFourDGamma = fourDColorModeUsesGamma(state.fourDColor);
    this.colorGammaRow.classList.toggle(
      "hidden",
      !activeSurfaceRamp && !storedFlatGamma && !(nonFlat && activeFourDGamma),
    );
    this.setScalarDisabled(
      "colorGammaSlider",
      nonFlat && !activeSurfaceRamp && !activeFourDGamma,
    );
    // The axis pickers only mean anything for the position mode (and never
    // while non-flat it stays visible-disabled to disclose the retained
    // authored dependency rather than vanishing with its parent.
    this.positionColorsRow.classList.toggle(
      "hidden",
      state.colorMode !== "position" &&
        !(nonFlat && state.fourDColor === "position"),
    );
    const positionColorsActive = nonFlat
      ? state.fourDColor === "position"
      : state.colorMode === "position";
    for (const input of Object.values(this.positionAxisInputs)) {
      input.disabled = nonFlat && !positionColorsActive;
    }
    (this.positionColorsResetBtn as HTMLButtonElement).disabled =
      nonFlat && !positionColorsActive;
    // Solid starts with the same dimensional selector as Points. Its one
    // additional Orbit palette option reveals the palette branch; ordinary
    // modes use the same ramp/position/contrast dependency gates as Points.
    const solidActive = state.renderMode === "solid";
    const solidOrbitActive = solidActive && state.solid.paletteId !== "legacy";
    this.solidColorModeRow.classList.toggle("hidden", !solidActive || nonFlat);
    this.solidFourDColorRow.classList.toggle(
      "hidden",
      !solidActive || !nonFlat,
    );
    this.solidOrbitPaletteRow.classList.toggle("hidden", !solidOrbitActive);
    const solidColorModeActive = solidActive && !solidOrbitActive;
    const solidUsesRamp = nonFlat
      ? fourDColorModeUsesRampPalette(state.fourDColor)
      : colorModeUsesRampPalette(state.colorMode);
    this.solidRampPaletteRow.classList.toggle(
      "hidden",
      !solidColorModeActive || !solidUsesRamp,
    );
    const solidUsesGamma = nonFlat
      ? fourDColorModeUsesGamma(state.fourDColor)
      : colorModeUsesGamma(state.colorMode);
    this.solidColorGammaRow.classList.toggle(
      "hidden",
      !solidColorModeActive || !solidUsesGamma,
    );
    const solidUsesPosition = nonFlat
      ? state.fourDColor === "position"
      : state.colorMode === "position";
    this.solidPositionColorsRow.classList.toggle(
      "hidden",
      !solidColorModeActive || !solidUsesPosition,
    );
    // Sync the pickers to state — only write on change, like
    // syncCustomPaletteEditors' recolor path, so a mid-drag picker isn't
    // clobbered by its own input event's resulting state update.
    const axes = state.positionAxisColors ?? LEGACY_POSITION_AXIS_COLORS;
    for (const axis of ["x", "y", "z"] as const) {
      const hex = rgbToHex(axes[axis]);
      for (const inputs of [
        this.positionAxisInputs,
        this.solidPositionAxisInputs,
      ]) {
        const input = inputs[axis];
        if (input.value !== hex) input.value = hex;
      }
    }
    // The gradient shape has no meaning for the Flame backdrop's per-pixel
    // image. Hide the row while that mode is selected without clearing its
    // authored value — switching back restores the same shape.
    this.backgroundShapeRow.classList.toggle(
      "hidden",
      state.background.mode === "flame",
    );
    this.backgroundFlamePaletteRow.classList.toggle(
      "hidden",
      state.background.mode !== "flame",
    );
    // The generated backdrop runs the chaos game on the transforms, which a
    // sphere-inversion block replaces, so main.ts rests it on the gradient
    // placeholder and the Flame choice disables without prose (the owner's
    // no-ambient-copy rule). Only the Flame choice is refused: every other
    // backdrop still draws.
    const blockPresent = state.sphereInversion !== undefined;
    const flameOption = Array.from(
      this.scalarSelect("background").options,
    ).find((option) => option.value === "flame");
    if (flameOption) flameOption.disabled = blockPresent;
    // The custom backdrop pickers: shown only while the Background select
    // sits on Custom (therefore hidden for Flame too); synced to the resolved
    // stops with the same only-write-on-change guard as the axis pickers above.
    this.backgroundCustomRow.classList.toggle(
      "hidden",
      state.background.mode !== "custom",
    );
    // Radial puts `bottom` at the centre: name and order the stops in the
    // shape's terms, moving nodes only when the order actually changes.
    const stopLabels = backgroundStopLabels(state.background.shape ?? "linear");
    for (const stop of ["top", "bottom"] as const) {
      const name = this.backgroundStopNames[stop];
      if (name.textContent !== stopLabels[stop]) {
        name.textContent = stopLabels[stop];
      }
    }
    const firstStop = this.backgroundStopLabelEls[stopLabels.order[0]];
    if (this.backgroundStopInputs.firstElementChild !== firstStop) {
      this.backgroundStopInputs.prepend(firstStop);
    }
    const backdrop = resolveBackground(state.background);
    for (const stop of ["top", "bottom"] as const) {
      const hex = rgbToHex(backdrop[stop]);
      const input = this.backgroundInputs[stop];
      if (input.value !== hex) input.value = hex;
    }
    // The fog tint picker: synced the same only-write-on-change way as the
    // backdrop pickers just above — state already holds the hex string
    // directly (no rgbToHex conversion needed), so a gallery load or undo
    // moves the swatch instead of leaving it stale.
    if (this.fogTintColorInput.value !== state.fogTint) {
      this.fogTintColorInput.value = state.fogTint;
    }
    // The shared Balloon tint picker follows document loads and undo without
    // mode-specific mirrors.
    if (this.balloonTintColorInput.value !== state.balloonTint) {
      this.balloonTintColorInput.value = state.balloonTint;
    }
    // Accordion applicability/restore runs after every section-level gate
    // above. Close anything now hidden, even when applicability changed
    // without a mode switch; a hidden section must never remain open. On a
    // mode switch, an open section that remains visible survives — sharedness
    // is derived from current applicability, not a hardcoded family/id list.
    // Only when none survives do we restore the destination mode's remembered
    // contextual section/default (see openSectionByMode). A remembered `""`
    // leaves the destination deliberately all-collapsed.
    const openSections = Array.from(
      this.panel.querySelectorAll<HTMLDetailsElement>(
        "details.panel-section[open]",
      ),
    );
    const stillApplicable = openSections.find(
      (section) => !section.classList.contains("hidden"),
    );
    for (const open of openSections) {
      if (open.classList.contains("hidden")) open.open = false;
    }

    if (state.renderMode !== this.sectionMode) {
      this.sectionMode = state.renderMode;
      if (stillApplicable) {
        // It is now the destination mode's active section too. Recording it
        // keeps a later deliberate collapse meaningful: collapsed-all must
        // clear this mode instead of resurrecting its older fallback.
        this.openSectionByMode[state.renderMode] = stillApplicable.id;
      } else {
        const remembered = this.openSectionByMode[state.renderMode];
        const target = remembered ? this.doc.getElementById(remembered) : null;
        if (
          target instanceof HTMLDetailsElement &&
          !target.classList.contains("hidden")
        ) {
          target.open = true;
        }
      }
    }
    this.updateLegend(state, nonFlat);
    const axisViewHelp = `Axis views: fixed · ${this.pointsAxisProjection}`;

    if (state.renderMode === "flame") {
      this.helpTitle.textContent = "Flame Render";
      this.setHelpLines(["Rendering the frozen camera view…"]);
    } else if (state.renderMode === "solid") {
      // Unlike the flame's frozen view, the solid render's volume is
      // world-space: the camera stays fully interactive while it converges.
      this.helpTitle.textContent = "Solid Render";
      this.setHelpLines(
        this.mouse
          ? ["Drag: Orbit", "Right-drag: Pan", "Scroll: Zoom"]
          : ["1 finger: Rotate", "2 fingers: Pan/Zoom"],
      );
    } else if (state.renderMode === "surface") {
      // The surface DE is world-space like the solid volume — same live
      // camera, same gesture lines.
      this.helpTitle.textContent = "Surface Render";
      this.setHelpLines(
        this.mouse
          ? ["Drag: Orbit", "Right-drag: Pan", "Scroll: Zoom"]
          : ["1 finger: Rotate", "2 fingers: Pan/Zoom"],
      );
    } else if (state.renderMode === "glass") {
      this.helpTitle.textContent = "Glass Render";
      this.setHelpLines(
        this.mouse
          ? [
              "Drag: Orbit",
              "Right-drag: Pan",
              "Scroll: Zoom",
              ...(nonFlat ? ["Shift-drag: Turn in 4D"] : []),
            ]
          : ["1 finger: Rotate", "2 fingers: Pan/Zoom"],
      );
    } else if (nonFlat) {
      // The 4D projection tumbles on its own (pause/speed in the panel); the
      // camera orbits the projected cloud exactly like camera mode, and Shift
      // retargets drag/scroll to the hidden w-planes — the help box is the
      // most visible gesture surface, so the Shift line lives here as well as
      // in the panel hint. Touch has no Shift; it keeps the orbit lines only.
      // Takes priority over a transform/final-lens selection (unlike the OLD
      // 4D mode's forced-null selection) — there is no draggable guide box in
      // the projection no matter which transform is selected in the
      // (still-live) list, so the canvas gesture is always this one; only the
      // panel's own editor responds to the selection.
      this.helpTitle.textContent = "4D Projection";
      // The opening line describes the cloud rather than a gesture, so it has
      // to track the tumble: a parked projection that still claimed to be
      // tumbling read as a broken view, and the paused wording points back at
      // the control that parked it just as the running one introduces the
      // motion.
      const subject = this.fourDTumbleActive
        ? "Auto-tumbling 4D IFS"
        : "4D IFS (tumble paused)";
      this.setHelpLines(
        this.pointsViewLayout === "four"
          ? this.mouse
            ? [
                subject,
                axisViewHelp,
                "Current: drag/scroll view",
                "Current + Shift: turn 4D",
              ]
            : [subject, axisViewHelp, "Current: rotate/pan/zoom"]
          : this.mouse
            ? [
                subject,
                "Drag: Orbit",
                "Scroll: Zoom",
                "Shift-drag: Turn XW/YW",
                "Shift-scroll: Turn ZW",
              ]
            : [subject, "1 finger: Rotate", "2 fingers: Pan/Zoom"],
      );
    } else if (state.selectedTransform === null) {
      this.helpTitle.textContent = "Camera Mode";
      this.setHelpLines(
        this.pointsViewLayout === "four"
          ? this.mouse
            ? [axisViewHelp, "Current: drag/pan/scroll view"]
            : [axisViewHelp, "Current: rotate/pan/zoom"]
          : this.mouse
            ? ["Drag: Orbit", "Right-drag: Pan", "Scroll: Zoom"]
            : ["1 finger: Rotate", "2 fingers: Pan/Zoom"],
      );
    } else if (state.selectedTransform === "final") {
      // The lens has no draggable guide box, so the canvas keeps orbiting the
      // camera; the panel sliders do the editing.
      this.helpTitle.textContent = "Final Transform";
      this.setHelpLines(
        this.pointsViewLayout === "four"
          ? this.mouse
            ? [
                "A lens on the whole cloud",
                axisViewHelp,
                "Current: drag/scroll view",
              ]
            : [
                "A lens on the whole cloud",
                axisViewHelp,
                "Current: rotate/pan/zoom",
              ]
          : this.mouse
            ? ["A lens on the whole cloud", "Drag: Orbit", "Scroll: Zoom"]
            : [
                "A lens on the whole cloud",
                "1 finger: Rotate",
                "2 fingers: Pan/Zoom",
              ],
      );
    } else {
      this.helpTitle.textContent = `Transform ${state.selectedTransform + 1}`;
      this.setHelpLines(
        this.pointsViewLayout === "four"
          ? this.mouse
            ? [
                "Any pane: drag to move",
                "Any pane: right-drag to rotate",
                "Any pane: scroll to scale",
              ]
            : [
                "Any pane: drag to move",
                "Any pane: pinch/twist to resize/rotate",
              ]
          : this.mouse
            ? ["Drag: Move", "Right-drag: Rotate", "Scroll: Scale"]
            : ["1 finger: Move", "Pinch: Scale", "Twist: Rotate"],
      );
    }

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
    this.applySphereInversionDormancy();
  }

  /** Build one Custom palette row's {@link RampEditor} into its
   * `…CustomPaletteEditor` mount. Every control is described by the row's
   * scope disclosure plus `extraDescribedBy` (the section's timing hint).
   * The Balloon instance reports through its own callback, never the
   * shared one. */
  private mountRampEditor(
    kind: CustomPaletteEditorKind | "balloon",
    extraDescribedBy = "",
  ): { row: HTMLElement; editor: RampEditor } {
    const p = `${kind}CustomPalette`;
    const disclosure = this.byId(`${p}Disclosure`).id;
    const balloon = kind === "balloon";
    const editor = new RampEditor({
      doc: this.doc,
      mount: this.byId(`${p}Editor`),
      strip: this.byId(`${p}Strip`),
      idPrefix: p,
      describedBy: balloon
        ? `${extraDescribedBy} ${disclosure}`.trim()
        : `${disclosure} ${extraDescribedBy}`.trim(),
      labelPrefix: balloon ? "Balloon " : "",
      onChange: (ramp) =>
        balloon
          ? this.handlers?.onBalloonCustomPalette(ramp)
          : this.handlers?.onCustomPalette(ramp),
    });
    return { row: this.byId(`${p}Row`), editor };
  }

  /**
   * Sync the background/flame/solid/solid-ramp/surface/ramp ramp editors to
   * `state.customPalette`, called from {@link updateLabels} right after the
   * table-driven scalar sync loop. The background editor shows only while
   * the Flame backdrop owns a Custom palette; flame/solid rows show only
   * while their OWN render's palette select is on {@link CUSTOM_PALETTE_ID};
   * the surface and two ramp rows additionally sit INSIDE a gated container
   * (`#surfacePaletteRow`, hidden unless the surface colorSource samples the
   * user palette; `#rampPaletteRow`, the active Points/4D ramp-mode gate or
   * an active Surface Height/Radius override), so {@link updateLabels}'
   * container gating composes on top of the isCustom gating handled here.
   * All six edit the same shared slot (see `state.ts`'s
   * `AppState.customPalette`), so switching which one is "custom" never
   * loses an in-progress edit.
   */
  private syncCustomPaletteEditors(state: AppState): void {
    const paletteIdByKind: Record<CustomPaletteEditorKind, PaletteSelection> = {
      background: state.background.flamePaletteId ?? DEFAULT_FLAME_PALETTE,
      flame: state.flame.paletteId,
      solid: state.solid.paletteId,
      solidRamp: state.rampPaletteId,
      surface: state.surface.paletteId,
      ramp: state.rampPaletteId,
    };
    for (const kind of CUSTOM_PALETTE_EDITOR_KINDS) {
      const { row, editor } = this.customPaletteEditors[kind];
      const isCustom =
        paletteIdByKind[kind] === CUSTOM_PALETTE_ID &&
        (kind !== "background" || state.background.mode === "flame");
      row.classList.toggle("hidden", !isCustom);
      if (!isCustom) continue;
      // Safe: resolvePalette returns a CustomPalette or RampPalette (never a
      // bare FlamePaletteId) when the selection is CUSTOM_PALETTE_ID.
      editor.sync(
        resolvePalette(CUSTOM_PALETTE_ID, state.customPalette) as
          CustomPalette | RampPalette,
      );
    }
  }

  /**
   * Sync the Balloon-only ramp editor. Its visibility follows only the
   * shared palette selection — never `balloonEcho` — so a Custom look can be
   * authored while the Balloon is off.
   */
  private syncBalloonCustomPaletteEditor(state: AppState): void {
    const isCustom = state.balloonPaletteId === CUSTOM_PALETTE_ID;
    const { row, editor } = this.balloonCustomPaletteEditor;
    row.classList.toggle("hidden", !isCustom);
    if (!isCustom) return;
    // The selection check above excludes resolveBalloonPalette's null arm.
    editor.sync(resolveBalloonPalette(state) as CustomPalette | RampPalette);
  }

  setPointCount(
    count: number,
    outcome?: PointTilingOutcome,
    matchesAuthored = true,
  ): void {
    this.landedPointCount = count;
    this.landedPointTilingOutcome = outcome;
    this.pointTilingMatchesAuthored = matchesAuthored;
    this.pointCount.textContent = pointCountLabel(count, outcome);
  }

  /** Associate the latest worker-resolved Flame tiling result with the panel.
   * Starting a pending restart without a replacement outcome retains the last
   * result solely for Preparing-vs-Applying disclosure; passing `pending`
   * false with no outcome clears the association. */
  setFlameTilingOutcome(outcome?: FlameTilingOutcome, pending = false): void {
    if (outcome !== undefined || !pending) {
      this.flameTilingOutcome = outcome;
    }
    this.flameTilingPending = pending;
  }

  /** Associate the latest synchronously-resolved Solid tiling session with the
   * panel. The resolution names the dimension-specific application arm and
   * is re-derived on entry and on every tiling/balloon/symmetry edit. */
  setSolidTilingStatus(status: SolidTilingSessionResolution | null): void {
    this.solidTilingStatus = status;
  }

  /** Display-only count for Watch-it-build. Unlike {@link setPointCount},
   * this must not overwrite the landed tiling outcome or its authored-match
   * bit: a panel refresh during replay still describes the cloud being
   * revealed, and the normal count can be restored from that retained state
   * when replay ends. */
  setReplayPointCount(count: number): void {
    this.pointCount.textContent = `${count.toLocaleString()} pts`;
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

  /** Reflect recorder state on the record button; null label means idle. */
  setRecordingState(elapsedLabel: string | null): void {
    const recording = elapsedLabel !== null;
    this.recordVideoBtn.textContent = recording
      ? `■ Stop ${elapsedLabel}`
      : "● Record video";
    this.recordVideoBtn.classList.toggle("btn-ghost", !recording);
    this.recordVideoBtn.classList.toggle("btn-red", recording);
  }

  /** Reflect the motion-clip export on its button (the export-clip
   * pattern): non-null ("42%") relabels it with the run's progress and
   * keeps it ENABLED as the run's cancel affordance; null restores the
   * idle label. The red style rides with the recorder's recording state
   * for one "these two record" read. */
  setRecordMotionState(progress: string | null): void {
    const recording = progress !== null;
    this.recordMotionBtn.textContent = recording
      ? `⏳ Recording ${progress}`
      : "🎞 Record motion";
    this.recordMotionBtn.classList.toggle("btn-ghost", !recording);
    this.recordMotionBtn.classList.toggle("btn-red", recording);
    this.recordMotionBtn.title = recording
      ? "Stop recording — the partial clip still saves"
      : "Record a frame-exact clip of this render's automatic motion";
  }

  /** Sync the motion-clip length readout (session-only, like the tumble
   * speed's label). */
  setMotionClipDuration(seconds: number): void {
    this.motionClipDurationLabel.textContent = `${String(Math.round(seconds))}s`;
    this.motionClipDurationNumeric.setValue(Math.round(seconds), {
      force: true,
    });
  }

  /** Sync the motion-clip rate readout (session-only, same pattern). */
  setMotionClipFps(fps: number): void {
    this.motionClipFpsLabel.textContent = `${String(Math.round(fps))}fps`;
    this.motionClipFpsNumeric.setValue(Math.round(fps), { force: true });
  }

  /** Sync the timeline export's rate readout (session-only, same pattern). */
  setTimelineExportFps(fps: number): void {
    this.timelineExportFpsLabel.textContent = `${String(Math.round(fps))}fps`;
    this.timelineExportFpsNumeric.setValue(Math.round(fps), { force: true });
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
    this.replaceSavedSceneOptions(this.scheduleSourceSaved, entries);
  }

  /** {@link setScheduleSavedScenes}'s twin for the Xaos "Add system as
   * isolated block" picker — same entries, same `saved:<id>` value shape,
   * kept as a second call rather than one shared option list because the
   * two pickers are independent DOM (a Xaos pick is read on button click,
   * never applied on change). main.ts calls both from the one collection
   * refresh. */
  setXaosAddSourceSavedScenes(
    entries: { id: string; createdAt: number }[],
  ): void {
    this.replaceSavedSceneOptions(this.xaosAddSourceSaved, entries);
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

  /** Snap the Xaos source picker back to its placeholder — called after a
   * successful (or refused) "+ Add as block", the preset picker's own
   * one-shot-action reset. */
  resetXaosAddSource(): void {
    this.xaosAddSource.value = "";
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
    this.driftAvailable = available;
    this.syncGalleryDriftBtn();
    this.driftBtn.disabled = !available;
    this.driftBtn.title = available
      ? this.driftTitle
      : "Unavailable: your system asks for reduced motion";
  }

  /** Reflect the saved-scene count on the "▦ Gallery (N)" button — and on
   * "⬇ Back up collection"'s enabled state: an empty collection has
   * nothing to back up, and the swapped-in title says so instead of
   * leaving a dead button unexplained, the same self-explaining pattern as
   * {@link syncGalleryDriftBtn}. {@link exportCollectionNote} mirrors the
   * same reason in prose beside the button — see
   * {@link setDriftAvailable}'s doc comment for why. */
  setCollectionCount(count: number): void {
    this.collectionCount.textContent = String(count);
    this.exportCollectionBtn.disabled = count === 0;
    this.exportCollectionBtn.title =
      count === 0
        ? "Nothing saved yet — ★ Save to collection first"
        : this.exportCollectionTitle;
    this.setReasonNote(
      this.exportCollectionNote,
      count === 0 ? "Nothing saved yet — ★ Save to collection first." : "",
    );
  }

  /** Local mesh bytes cannot ride the compact URL hash. Keep Copy Link visibly
   * unavailable while leaving scene-file export enabled: its version-2 bundle
   * carries the canonical source geometry to another browser. */
  setPortableLinkSharingAvailable(available: boolean): void {
    const reason = available
      ? ""
      : "This scene uses a local mesh. Save a scene file to share its bundled geometry; compact links cannot carry it.";
    this.copyLinkBtn.disabled = !available;
    this.copyLinkBtn.title = available ? this.copyLinkTitle : reason;
    this.saveSceneFileBtn.disabled = false;
    this.saveSceneFileBtn.title = this.saveSceneFileTitle;
    this.setReasonNote(this.localAssetShareNote, reason);
  }

  /**
   * Arm the focus trap on a modal that has just been un-hidden:
   * remember what the user was on so {@link releaseModalFocus} can hand it
   * back, push it onto {@link modalStack} so the shared
   * `onModalStackKeydown` listener knows it is open — arming the listener
   * itself on the first push — then move focus INSIDE the dialog.
   *
   * All four modals declare `role="dialog" aria-modal="true"`, which tells
   * assistive technology the page behind the scrim is inert. Three of them
   * used to declare it and then do nothing about it — focus stayed on the
   * button that had opened the dialog and Tab walked straight into that
   * supposedly inert page — so this and {@link cycleModalFocus} are the two
   * halves of making the promise true.
   *
   * `dismiss` is the control the caller wants focus to land on, and every
   * modal passes its dismissive one (✕, or the export modal's Cancel) rather
   * than letting the ring's first member decide: Enter on a dialog that just
   * appeared under the user's hands must not commit to anything — a file, a
   * drift show, or a re-roll. It falls back to the first ring member when that
   * control is not on offer this time — or to the dialog box itself
   * (tabindex="-1") when the ring is empty.
   *
   * `onEscape` is this modal's whole Escape behavior (see
   * {@link ModalStackEntry}) — for the export modal, a closure that reads
   * {@link exportCancellable} fresh at Escape time rather than a value
   * snapshotted now, so a run that becomes cancellable mid-flight needs no
   * re-arming.
   *
   * The opener is only recorded from OUTSIDE the modal, so re-showing an
   * already-open dialog (the export modal does exactly this when a run
   * restarts) refreshes nothing and keeps the original opener — and, for the
   * same reason, does not push a second stack entry: a modal already on
   * {@link modalStack} keeps its place instead of gaining a duplicate, which
   * would leave one release call's worth of it still on the stack.
   */
  private trapModalFocus(
    modal: HTMLElement,
    dismiss: HTMLElement | undefined,
    onEscape: () => void,
  ): void {
    const opener = this.doc.activeElement;
    if (opener instanceof HTMLElement && !modal.contains(opener)) {
      this.modalOpeners.set(modal, opener);
    }
    if (!this.modalStack.some((entry) => entry.modal === modal)) {
      if (this.modalStack.length === 0) {
        this.doc.addEventListener("keydown", this.onModalStackKeydown);
      } else if (modal !== this.exportModal) {
        // Tripwire, not a behavior change: onModalStackKeydown's
        // Escape-to-oldest routing rests on the invariant that the export
        // modal is the ONLY one that ever stacks over another (every
        // sibling opener is pointer- and focus-unreachable while any modal
        // is up). Nothing structural enforces that — so if a future dialog
        // breaks it, say so out loud instead of letting Escape silently
        // close an invisible bottom modal.
        console.warn(
          "Modal stacked over an open sibling — Escape routing assumes only the export modal does this; revisit onModalStackKeydown.",
        );
      }
      this.modalStack.push({ modal, onEscape });
    }
    const ring = modalFocusRing(modal);
    const target = dismiss && ring.includes(dismiss) ? dismiss : ring[0];
    // One modal DOES ship with an empty ring: the points-arm export modal
    // — cancellable:false hides Cancel, and no run without a wait offers
    // the early-save action — so fall back to the dialog box itself
    // (tabindex="-1" in index.html) rather than leaving focus outside a
    // dialog that declares the page behind it inert.
    (target ?? this.modalDialog(modal))?.focus();
  }

  /** The modal's dialog box — the empty-ring focus fallback. All four
   * modals share the `.gallery-dialog` chrome; only the export modal's
   * carries the `tabindex="-1"` that makes the focus() land (a plain div's
   * focus() is a no-op), and only it can have an empty ring. */
  private modalDialog(modal: HTMLElement): HTMLElement | null {
    return modal.querySelector<HTMLElement>(".gallery-dialog");
  }

  /**
   * Hand focus back to whatever opened `modal`, completing the trap
   * {@link trapModalFocus} armed — otherwise closing a dialog drops focus on
   * the body and a keyboard user restarts their tab walk from the top of the
   * page. Also pops `modal`'s entry out of {@link modalStack},
   * BY IDENTITY rather than a blind top-pop — releasing a non-top modal (a
   * sibling closing out from under the still-open export modal, exactly the
   * case two paragraphs down) must remove its OWN entry and leave the rest
   * of the stack untouched — and drops the shared `onModalStackKeydown`
   * listener once the stack empties, mirroring the attach in
   * {@link trapModalFocus}.
   *
   * An opener the document no longer holds — a gallery card deleted from under
   * its own modal, a button a render-mode change rebuilt — forfeits the
   * restore rather than throwing. Idempotent and safe on a modal that was
   * never open, so every close path (✕, backdrop, Escape, the export modal's
   * Cancel) can call it unconditionally.
   *
   * A sibling closed UNDER the still-open export modal (an
   * Escape aimed at the gallery while the export runs above it) must not
   * yank focus out to a control behind two scrims; focus stays where the top
   * dialog trapped it. When the export modal's own recorded opener sat
   * inside the modal that just closed, it inherits the closing modal's
   * opener, so the eventual unwind still lands on something visible.
   */
  private releaseModalFocus(modal: HTMLElement): void {
    const opener = this.modalOpeners.get(modal);
    this.modalOpeners.delete(modal);
    const stackIndex = this.modalStack.findIndex(
      (entry) => entry.modal === modal,
    );
    if (stackIndex >= 0) {
      this.modalStack.splice(stackIndex, 1);
      if (this.modalStack.length === 0) {
        this.doc.removeEventListener("keydown", this.onModalStackKeydown);
      }
    }
    if (modal !== this.exportModal && this.exportModalOpen()) {
      const above = this.modalOpeners.get(this.exportModal);
      if (opener && above && modal.contains(above)) {
        this.modalOpeners.set(this.exportModal, opener);
      }
      return;
    }
    if (opener?.isConnected) opener.focus();
  }

  /**
   * Keep Tab inside `modal`'s ring, wrapping at both ends — the Tab
   * half of the trap, shared by the one document keydown handler
   * (`onModalStackKeydown`) on behalf of whichever modal is
   * newest on {@link modalStack}; Escape is that handler's own concern and
   * nothing to do with this method.
   *
   * Focus outside the ring (the modal opened over the page, or the focused
   * element was removed under it — a deleted gallery card) is pulled to the
   * first member rather than stepped from a position it does not have.
   *
   * An EMPTY ring (the points-arm export modal) still owns the
   * Tab: park focus on the dialog box instead of returning the keystroke to
   * the browser, which would walk it into the inert page behind the scrim.
   */
  private cycleModalFocus(modal: HTMLElement, e: KeyboardEvent): void {
    const ring = modalFocusRing(modal);
    if (ring.length === 0) {
      e.preventDefault();
      this.modalDialog(modal)?.focus();
      return;
    }
    e.preventDefault();
    const active = this.doc.activeElement;
    const at = active instanceof HTMLElement ? ring.indexOf(active) : -1;
    if (at < 0) {
      ring[0].focus();
      return;
    }
    const step = e.shiftKey ? -1 : 1;
    ring[(at + step + ring.length) % ring.length].focus();
  }

  /** Open the gallery modal over `scenes` (newest-first), arm Escape-to-close
   * and trap focus in the dialog. */
  openGallery(scenes: SavedScene[]): void {
    this.renderGallery(scenes);
    this.galleryModal.classList.remove("hidden");
    this.trapModalFocus(this.galleryModal, this.galleryCloseBtn, () =>
      this.closeGallery(),
    );
  }

  /** Hide the gallery modal, drop its {@link modalStack} entry and restore
   * focus to whatever opened it — skipped while the export modal still
   * stands above (see releaseModalFocus). Idempotent. */
  closeGallery(): void {
    this.galleryModal.classList.add("hidden");
    this.releaseModalFocus(this.galleryModal);
  }

  /** Open the "What is this?" dialog, arm Escape-to-close and trap focus. */
  openAbout(): void {
    this.aboutModal.classList.remove("hidden");
    this.trapModalFocus(this.aboutModal, this.aboutCloseBtn, () =>
      this.closeAbout(),
    );
  }

  /** Hide the "What is this?" dialog, drop its {@link modalStack} entry and
   * restore focus to whatever opened it — skipped while the export modal
   * still stands above (see releaseModalFocus). Idempotent. */
  closeAbout(): void {
    this.aboutModal.classList.add("hidden");
    this.releaseModalFocus(this.aboutModal);
  }

  /**
   * Open the scene-description dialog, arm Escape-to-close and trap focus.
   * The dialog is pure view: the caller composes the text and paints it
   * through {@link setDescribeText} — the derivation and its reroll live in
   * `describe.ts` + main.ts, and this layer never reads state.
   */
  openDescribe(): void {
    this.describeModal.classList.remove("hidden");
    this.trapModalFocus(this.describeModal, this.describeCloseBtn, () =>
      this.closeDescribe(),
    );
  }

  closeDescribe(): void {
    if (this.describeModal.classList.contains("hidden")) return;
    this.describeModal.classList.add("hidden");
    this.releaseModalFocus(this.describeModal);
  }

  /** Paint the description and its live character count — the one number
   * that tells the user whether their edit still fits the post it is for.
   * The optional note rides the same line ("link shortened via da.gd"),
   * disclosing what got refined while the user was composing. */
  setDescribeText(text: string, linkNote?: string): void {
    this.describeText.value = text;
    this.describeChars.textContent = `${text.length} characters${
      linkNote ? ` · ${linkNote}` : ""
    }`;
  }

  /** The dialog's current text, edits included — the copy button's payload. */
  describeTextValue(): string {
    return this.describeText.value;
  }

  /** Availability of the "Include scene link" option: mesh scenes have no
   * link (the Copy-link button's own rule), so the checkbox disables with
   * its label dimmed, and an availability flip mid-session clears a stale
   * checked state rather than copying a link that cannot be built. */
  setDescribeLinkAvailability(available: boolean): void {
    this.describeIncludeLink.disabled = !available;
    this.describeLinkOption.classList.toggle("disabled", !available);
    if (!available) this.describeIncludeLink.checked = false;
  }

  /** The checkbox's current state — the caller recomposes around it. */
  describeIncludesLink(): boolean {
    return this.describeIncludeLink.checked;
  }

  /** The display name of a palette id, read off the panel `<select>` that
   * picked it — the legend's own lookup, exposed so the scene description
   * names palettes the same words the legend captions them with. */
  paletteNameFor(control: LegendPaletteControl, id: PaletteSelection): string {
    return paletteDisplayName(this.scalarSelect(control), id);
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
    this.trapModalFocus(this.mutationModal, this.mutationCloseBtn, () =>
      this.closeMutations(),
    );
  }

  /** Hide the mutation modal, drop its {@link modalStack} entry and restore
   * focus to whatever opened it — skipped while the export modal still
   * stands above (see releaseModalFocus). Idempotent. */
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
    this.releaseModalFocus(this.mutationModal);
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
    // Like the trait locks, this stays operable during a progressive build:
    // its handler invalidates the build token before stale work can commit.
    this.evolutionSurfaceCompatible.disabled =
      view.detached || comparing || !view.surfaceConstraintAvailable;
    this.evolutionSurfaceCompatibilityNote.textContent =
      view.surfaceConstraintNote;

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

  /** Show the blocking export modal: a Save PNG capture is starting and may
   * run for minutes on a surface render with no other feedback otherwise on
   * screen. `cancellable: false` states honestly that the work cannot be
   * interrupted — a single GPU submission cannot be stopped mid-draw — and
   * HIDES the Cancel button rather than offering a dead one. `deliverEarly`
   * is the second action under the same rule: absent — every caller but the
   * flame Save-PNG's wait — leaves the modal with exactly one button, and
   * its label comes from the app because only the app knows what the early
   * picture will be. Arms the shared focus trap ({@link trapModalFocus},
   * released on {@link hideExportProgress}) with this modal's one
   * non-uniform Escape action: cancel, and ONLY while
   * {@link exportCancellable} — never the early-save action, which a stray
   * Escape must never commit to — and resets the readout to 0% so a new run
   * never opens showing the previous run's number. */
  showExportProgress(init: ExportProgressInit): void {
    this.exportTitle.textContent = init.title;
    this.exportDetail.textContent = init.detail;
    this.exportCancellable = init.cancellable;
    this.exportCancelBtn.classList.toggle("hidden", !init.cancellable);
    // Both branches are idempotent: `before` on an already-placed node is a
    // move to where it already is, `remove` on a detached one does nothing.
    if (init.deliverEarly) {
      this.exportDeliverBtn.textContent = init.deliverEarly.label;
      this.exportCancelBtn.before(this.exportDeliverBtn);
    } else {
      this.exportDeliverBtn.remove();
    }
    this.exportProgress.classList.remove("flame-progress-estimating");
    this.exportProgress.textContent = "0%";
    this.exportProgress.style.setProperty("--progress", "0%");
    this.exportModal.classList.remove("hidden");
    // Cancel keeps the opening focus wherever it exists: Enter on a modal
    // that just appeared under the user's hands must not commit to a file.
    // Off-offer, the shared trap falls back to the ring's first member —
    // the early-save action when that is the only button up — or to the
    // dialog box itself when the run put up none.
    this.trapModalFocus(this.exportModal, this.exportCancelBtn, () => {
      if (this.exportCancellable) this.handlers?.onExportCancel();
    });
  }

  /** Update the readout. `pct: null` is the honest indeterminate state: the
   * bar drops to 0 and the row takes the `.flame-progress-estimating` pulse
   * (the codebase's one busy affordance), showing `note` alone. */
  setExportProgress(status: { pct: number | null; note: string }): void {
    if (status.pct === null) {
      this.exportProgress.classList.add("flame-progress-estimating");
      this.exportProgress.style.setProperty("--progress", "0%");
      this.exportProgress.textContent = status.note;
      return;
    }
    this.exportProgress.classList.remove("flame-progress-estimating");
    this.exportProgress.style.setProperty(
      "--progress",
      `${String(status.pct)}%`,
    );
    this.exportProgress.textContent = `${String(status.pct)}% · ${status.note}`;
  }

  /** Hide the modal, drop its {@link modalStack} entry, restore focus.
   * Idempotent. */
  hideExportProgress(): void {
    if (this.exportModal.classList.contains("hidden")) return;
    this.exportModal.classList.add("hidden");
    // The early-save action belongs to the run that offered it, so it goes
    // out with that run rather than waiting for the next
    // showExportProgress to decide: nothing is offering it in between, and
    // MEASURED — a browser run caught the leftover from a flame export
    // still sitting in the page during a solid one, which is the exact
    // "hidden is not absent" hole this detach discipline exists to close.
    this.exportDeliverBtn.remove();
    // Clear text too, not just hide: a stale percent left in textContent
    // reads as a live render to settle-scraping harnesses.
    this.exportProgress.textContent = "";
    this.exportProgress.style.setProperty("--progress", "0%");
    this.exportProgress.classList.remove("flame-progress-estimating");
    this.releaseModalFocus(this.exportModal);
  }

  /** Reflect a capture in flight on the Save PNG button: the modal's
   * scrim blocks it once shown, but the grace period leaves a window
   * where a second press would start a second capture. */
  setSavePngBusy(busy: boolean): void {
    this.savePngBtn.disabled = busy;
    this.savePngBtn.title = busy
      ? "Already exporting — wait for it to finish"
      : this.savePngTitle;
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

  /** Fill the center cell with the current system's thumbnail. */
  setMutationCurrent(
    pixels: Uint8ClampedArray<ArrayBufferLike>,
    size: number,
    tag = "current",
  ): void {
    this.mutationCenter?.replaceChildren(
      this.thumbCanvas(pixels, size),
      this.mutationTag(tag),
    );
  }

  /** Fill candidate cell `index` (0..7) and enable its button; `wild` tags
   * the grid's one bolder wildcard mutation. */
  setMutationCell(
    index: number,
    pixels: Uint8ClampedArray<ArrayBufferLike>,
    size: number,
    wild: boolean,
    retainedLabel?: string,
  ): void {
    const cell = this.mutationCells[index];
    if (!cell) return;
    cell.replaceChildren(this.thumbCanvas(pixels, size));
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
    cell.replaceChildren(this.mutationPlaceholder());
    cell.setAttribute("aria-label", reason);
    cell.title = reason;
    cell.disabled = true;
  }

  private mutationPlaceholder(): HTMLElement {
    const empty = this.doc.createElement("div");
    empty.className = "mutation-cell-empty";
    empty.textContent = "…";
    return empty;
  }

  private mutationTag(text: string): HTMLElement {
    const tag = this.doc.createElement("span");
    tag.className = "mutation-cell-tag";
    tag.textContent = text;
    return tag;
  }

  /** Paint an RGBA pixel buffer (mutation-thumbs.ts's output) into a fresh
   * square canvas. jsdom — the DOM test environment — has no 2d context, so
   * the canvas simply stays blank there. */
  private thumbCanvas(
    pixels: Uint8ClampedArray<ArrayBufferLike>,
    size: number,
  ): HTMLCanvasElement {
    const canvas = this.doc.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.putImageData(
        new ImageData(new Uint8ClampedArray(pixels), size, size),
        0,
        0,
      );
    }
    return canvas;
  }

  /**
   * Drive the clip-export status card: a running export's frame count and
   * bar (with Stop), a finished one's outcome (with Dismiss), or null to
   * hide it. `detail` rides after the count (a solid keyframe's sampling).
   */
  setClipExportStatus(status: ClipExportStatus | null): void {
    if (status === null) {
      this.clipExportStatus.classList.add("hidden");
      return;
    }
    const running = status.phase === "running";
    let fraction = 1;
    if (status.phase === "running") {
      fraction = status.total > 0 ? Math.min(1, status.done / status.total) : 0;
      this.clipExportText.textContent = `Exporting clip — frame ${String(
        Math.min(status.done, status.total),
      )} of ${String(status.total)} (${String(Math.round(fraction * 100))}%)${
        status.detail === undefined ? "" : ` · ${status.detail}`
      }`;
    } else if (status.phase === "saved") {
      this.clipExportText.textContent = `${
        status.partial ? "Partial clip saved" : "Clip saved"
      } — ${String(status.frames)} frames · ${status.fileName}`;
    } else {
      this.clipExportText.textContent = `Export failed — ${status.message}`;
    }
    this.clipExportBar.style.setProperty(
      "--progress",
      `${String(fraction * 100)}%`,
    );
    this.clipExportStopBtn.hidden = !running;
    this.clipExportDismissBtn.hidden = running;
    this.clipExportStatus.classList.remove("hidden");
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

  /**
   * (Re)build the gallery grid from `scenes` (newest-first). Called by
   * {@link openGallery} and again after a delete so the open modal refreshes
   * in place. Each card is a thumbnail "load" button with a timestamp caption
   * plus a corner ✕ delete; all DOM is built with `createElement`, never
   * `innerHTML`, so a saved `thumbnail`/`id` can never be interpreted as
   * markup (they set `img.src` / drive `textContent` only).
   */
  renderGallery(scenes: SavedScene[]): void {
    this.gallerySceneCount = scenes.length;
    this.syncGalleryDriftBtn();
    this.galleryGrid.replaceChildren();
    this.galleryEmpty.classList.toggle("hidden", scenes.length > 0);
    for (const scene of scenes) {
      this.galleryGrid.appendChild(this.galleryCard(scene));
    }
  }

  /**
   * Derive the "▶ Drift collection" button's disabled state from its two
   * remembered inputs: the drift show's reduced-motion availability (shared
   * with the panel's Drift toggle) and whether there is anything saved to
   * loop over — with a title that says which one is the reason, mirroring
   * how the Drift toggle explains itself. The modal-local adjacent note is
   * load-bearing visible prose because the disabled button leaves the tab ring.
   */
  private syncGalleryDriftBtn(): void {
    const empty = this.gallerySceneCount === 0;
    this.galleryDriftBtn.disabled = !this.driftAvailable || empty;
    this.galleryDriftBtn.title = !this.driftAvailable
      ? "Unavailable: your system asks for reduced motion"
      : empty
        ? "Save a system or two first — the show loops through this collection"
        : this.galleryDriftTitle;
    this.setReasonNote(
      this.galleryDriftNote,
      !this.driftAvailable
        ? "Unavailable: your system asks for reduced motion."
        : empty
          ? "Save a system or two first — the show loops through this collection."
          : "",
    );
  }

  private galleryCard(scene: SavedScene): HTMLElement {
    const label = galleryTimestamp(scene.createdAt);
    // A saved-from-a-renderer entry wears its mode on the caption with the
    // segmented control's own glyphs, so a mixed gallery reads at a glance
    // which cards are flame/solid stills. Points entries stay bare.
    const modeCaption =
      scene.mode === "flame"
        ? "✺ "
        : scene.mode === "solid"
          ? `◆ ${scene.solidStatus ? sampledSolidSnapshotText(scene.solidStatus) : "Solid · resolution and convergence unavailable"} · `
          : scene.mode === "surface"
            ? "◈ "
            : "";
    const modeAria =
      scene.mode === undefined
        ? ""
        : scene.mode === "solid"
          ? ` (${scene.solidStatus ? sampledSolidSnapshotText(scene.solidStatus) : "Solid; resolution and convergence unavailable"})`
          : ` (${scene.mode} render)`;
    const card = this.doc.createElement("div");
    card.className = "gallery-card";

    const load = this.doc.createElement("button");
    load.type = "button";
    load.className = "gallery-card-load";
    load.setAttribute(
      "aria-label",
      `Load saved system from ${label}${modeAria}`,
    );
    load.addEventListener("click", () =>
      this.handlers?.onLoadFromCollection(scene.id),
    );

    if (scene.thumbnail) {
      const img = this.doc.createElement("img");
      img.src = scene.thumbnail;
      img.alt = "";
      img.loading = "lazy";
      load.appendChild(img);
    } else {
      // Capture failed at save time — a neutral placeholder still reads as "a
      // saved system" and stays clickable.
      const placeholder = this.doc.createElement("div");
      placeholder.className = "gallery-card-noimg";
      placeholder.textContent = "◆";
      load.appendChild(placeholder);
    }

    const caption = this.doc.createElement("div");
    caption.className = "gallery-card-caption";
    if (scene.mode === "solid") caption.classList.add("sampled-solid");
    caption.textContent = `${modeCaption}${label}`;
    load.appendChild(caption);
    card.appendChild(load);

    const del = this.doc.createElement("button");
    del.type = "button";
    del.className = "gallery-card-delete";
    del.textContent = "✕";
    del.setAttribute("aria-label", `Delete saved system from ${label}`);
    // A sibling of the load button (not nested), so its click never reaches
    // the load handler — no stopPropagation needed.
    del.addEventListener("click", () =>
      this.handlers?.onDeleteFromCollection(scene.id),
    );
    card.appendChild(del);

    return card;
  }

  /**
   * (Re)build the timeline rows in playback order: called by main.ts at boot
   * and after every timeline edit (add/remove/move/retime/replace).
   * `durationLabel` arrives preformatted (e.g. "0:18") — main.ts owns
   * formatting the summed morph/hold milliseconds into a clock label. All
   * DOM is built with `createElement`, never `innerHTML` — the same stance
   * as {@link renderGallery}: a step's thumbnail only ever sets `img.src`,
   * and its id only ever rides a closure, never markup.
   */
  renderTimeline(steps: TimelineStep[], durationLabel: string): void {
    this.timelineStepCount = steps.length;
    this.timelineEmpty.classList.toggle("hidden", steps.length > 0);
    this.timelineStatus.classList.toggle("hidden", steps.length === 0);
    if (steps.length > 0) {
      const n = steps.length;
      this.timelineStatus.textContent = `${n} keyframe${n === 1 ? "" : "s"} · ${durationLabel}`;
    } else {
      this.timelineStatus.textContent = "";
    }
    this.timelineRows = new Map();
    this.timelineList.replaceChildren(
      ...steps.map((step, i) => this.timelineRow(step, i, steps.length)),
    );
    this.syncTimelineButtons();
  }

  /**
   * Show each inside Surface leg's verdict on its arriving row, by step id
   * (main.ts's forecasts, `surface-leg-verdict.ts`): whether it morphs in
   * Surface or plays as Points, and why. A row absent from `verdicts`
   * shows none: not an inside Surface leg, or not judged yet. Kept for the
   * rows {@link renderTimeline} rebuilds.
   */
  setTimelineLegVerdicts(
    verdicts: ReadonlyMap<string, TimelineLegVerdict>,
  ): void {
    this.timelineLegVerdicts = verdicts;
    for (const [id, { row }] of this.timelineRows) {
      this.applyTimelineLegVerdict(row, verdicts.get(id) ?? null);
    }
  }

  /**
   * Mark the keyframe last loaded into the editor (main.ts's
   * `onTimelineLoadStep`), by step id: its row is outlined, its thumbnail
   * button reads as current, and it offers Replace — the only row that
   * does, since writing the scene into a keyframe nobody opened is the
   * accident the mark exists to rule out. Null marks none. Kept for the rows
   * {@link renderTimeline} rebuilds, like the leg verdicts.
   */
  setTimelineLoaded(id: string | null): void {
    this.timelineLoadedId = id;
    for (const [stepId, { row, n }] of this.timelineRows) {
      this.applyTimelineLoaded(row, stepId, n);
    }
  }

  /** Whether the Systems section, home of the preset menu, is open. */
  presetSectionOpen(): boolean {
    return this.presetSection.open;
  }

  /** The values of the preset menu's entries, in menu order. */
  presetMenuValues(): string[] {
    return this.presetEntries.map((entry) => entry.option.value);
  }

  /**
   * Mark the preset menu's entries that would morph in Surface from the
   * timeline's last keyframe (`preset-morph-marks.ts`): an entry `marks`
   * maps to true carries the mark after its name, every other entry its
   * name alone. `hint` is the line under the menu, which the menu names as
   * its description; null marks nothing and hides the line.
   */
  setPresetMorphMarks(
    marks: ReadonlyMap<string, boolean> | null,
    hint: string | null,
  ): void {
    for (const { option, name } of this.presetEntries) {
      const label = presetMorphMarkLabel(
        name,
        marks?.get(option.value) === true,
      );
      if (option.textContent !== label) option.textContent = label;
    }
    const text = hint ?? "";
    if (this.presetMorphHint.textContent !== text) {
      this.presetMorphHint.textContent = text;
    }
    this.presetMorphHint.classList.toggle("hidden", hint === null);
  }

  /** Show the live verdict on the leg a keyframe of the scene being edited
   * would add after the last one, a flagged Surface keyframe; null clears
   * it. A live region, so only a changed verdict is announced. */
  setTimelineNextLegVerdict(verdict: TimelineLegVerdict | null): void {
    const el = this.timelineNextLeg;
    const text = verdict?.text ?? "";
    if (el.textContent !== text) el.textContent = text;
    const warn = verdict?.tone === "warn";
    el.classList.toggle("flame-note", warn);
    el.classList.toggle("flame-note-info", !warn);
  }

  /** Put `verdict` on `row` as its last line, or take the line away. */
  private applyTimelineLegVerdict(
    row: HTMLElement,
    verdict: TimelineLegVerdict | null,
  ): void {
    let line = row.querySelector<HTMLElement>(
      ":scope > .timeline-step-verdict",
    );
    if (verdict === null) {
      line?.remove();
      return;
    }
    if (line === null) {
      line = this.doc.createElement("p");
      row.appendChild(line);
    }
    line.className = `${verdict.tone === "warn" ? "flame-note" : "flame-note-info"} timeline-step-verdict`;
    if (line.textContent !== verdict.text) line.textContent = verdict.text;
  }

  /** Build one {@link renderTimeline} row for `step` at position `i`
   * (0-based) of `total` rows — the display number, the disabled-arrow
   * ends, and the two timing inputs all key off these. */
  private timelineRow(
    step: TimelineStep,
    i: number,
    total: number,
  ): HTMLElement {
    const n = i + 1;
    const row = this.doc.createElement("div");
    row.className = "timeline-step";

    const index = this.doc.createElement("span");
    index.className = "timeline-step-index";
    index.textContent = String(n);
    row.appendChild(index);

    // The picture is the "load this keyframe into the editor" button — the
    // gallery card's own idiom (galleryCard), one row over.
    const load = this.doc.createElement("button");
    load.type = "button";
    load.className = "timeline-step-load";
    load.setAttribute("aria-label", `Load keyframe ${n} into the editor`);
    load.title = "Load this keyframe into the editor to change it";
    load.addEventListener("click", () =>
      this.handlers?.onTimelineLoadStep(step.id),
    );
    if (step.thumbnail) {
      const img = this.doc.createElement("img");
      img.className = "timeline-step-thumb";
      img.src = step.thumbnail;
      img.alt = "";
      img.loading = "lazy";
      load.appendChild(img);
    } else {
      // Capture failed, or the step predates thumbnails — a neutral
      // placeholder still reads as "a keyframe" and keeps the row's layout,
      // the same stance as renderGallery's card placeholder.
      const placeholder = this.doc.createElement("div");
      placeholder.className = "timeline-step-noimg";
      placeholder.textContent = "◆";
      load.appendChild(placeholder);
    }
    row.appendChild(load);

    if (step.mode !== undefined) {
      // A keyframe captured from a flame/solid/surface render plays back
      // in that renderer and holds until it converges (the surface render
      // converges instantly) — flagged with the same glyph vocabulary as
      // galleryCard's mode caption. A plain (points) step gets no element
      // at all.
      const mode = this.doc.createElement("span");
      mode.className = "timeline-step-mode";
      if (step.mode === "solid") mode.classList.add("sampled-solid");
      mode.textContent =
        step.mode === "flame"
          ? "✺"
          : step.mode === "solid"
            ? `◆ ${step.solidStatus ? sampledSolidSnapshotText(step.solidStatus) : "Solid · resolution and convergence unavailable"}`
            : "◈";
      mode.title =
        step.mode === "solid"
          ? `Plays as ${step.solidStatus ? sampledSolidSnapshotText(step.solidStatus) : "Solid; saved resolution and convergence unavailable"} — playback builds a fresh sampled session and holds until it converges`
          : `Plays as a ${step.mode} render — playback holds until it converges`;
      mode.setAttribute("role", "img");
      mode.setAttribute(
        "aria-label",
        step.mode === "solid"
          ? `${step.solidStatus ? sampledSolidSnapshotText(step.solidStatus) : "Solid; resolution and convergence unavailable"} keyframe`
          : `${step.mode} render keyframe`,
      );
      row.appendChild(mode);
    }

    // The first keyframe is entered by a cut (timeline.ts's playbackTimings):
    // its stored morph is inert, so the field is disabled beside that reason
    // rather than offering a number playback never reads. It keeps its value,
    // which comes back to life if a reorder moves another keyframe first.
    const cut = i === 0;
    row.appendChild(
      this.timelineTimingInput(
        "morph",
        step.morphMs,
        cut
          ? "The first keyframe is a cut, so it has no morph"
          : "Seconds the morph into this keyframe takes",
        cut
          ? `Morph seconds into keyframe ${n}, unused: the first keyframe is a cut`
          : `Morph seconds into keyframe ${n}`,
        (morphMs) => this.handlers?.onTimelineStepTiming(step.id, { morphMs }),
        cut,
      ),
    );
    row.appendChild(
      this.timelineTimingInput(
        "hold",
        step.holdMs,
        "Seconds to hold on this keyframe before moving on",
        `Hold seconds on keyframe ${n}`,
        (holdMs) => this.handlers?.onTimelineStepTiming(step.id, { holdMs }),
      ),
    );

    row.appendChild(this.timelineMotionControl(step, n));
    if (step.motionSpeed !== undefined) row.classList.add("in-motion-block");

    const actions = this.doc.createElement("div");
    actions.className = "timeline-step-actions";

    const up = this.doc.createElement("button");
    up.type = "button";
    up.className = "timeline-step-btn";
    up.textContent = "↑";
    up.setAttribute("aria-label", `Move keyframe ${n} earlier`);
    up.disabled = i === 0;
    up.addEventListener("click", () =>
      this.handlers?.onTimelineMoveStep(step.id, -1),
    );
    actions.appendChild(up);

    const down = this.doc.createElement("button");
    down.type = "button";
    down.className = "timeline-step-btn";
    down.textContent = "↓";
    down.setAttribute("aria-label", `Move keyframe ${n} later`);
    down.disabled = i === total - 1;
    down.addEventListener("click", () =>
      this.handlers?.onTimelineMoveStep(step.id, 1),
    );
    actions.appendChild(down);

    const remove = this.doc.createElement("button");
    remove.type = "button";
    remove.className = "timeline-step-btn timeline-step-delete";
    remove.textContent = "✕";
    remove.setAttribute("aria-label", `Remove keyframe ${n}`);
    remove.addEventListener("click", () =>
      this.handlers?.onTimelineRemoveStep(step.id),
    );
    actions.appendChild(remove);

    row.appendChild(actions);
    this.timelineRows.set(step.id, { row, n });
    this.applyTimelineLoaded(row, step.id, n);
    this.applyTimelineLegVerdict(
      row,
      this.timelineLegVerdicts.get(step.id) ?? null,
    );
    return row;
  }

  /**
   * Mark `row` (step `id`, keyframe `n`) as the one loaded into the editor,
   * or take the mark away: the outline, `aria-current` on its thumbnail
   * button, and the Replace line under its controls (ahead of any leg
   * verdict, which is appended last). Replace is the row's own action, so
   * it lives on the row it writes into, and only there: Add keyframe never
   * changes meaning, and a row that was not opened cannot be overwritten by
   * a stray click.
   */
  private applyTimelineLoaded(row: HTMLElement, id: string, n: number): void {
    const loaded = id === this.timelineLoadedId;
    row.classList.toggle("loaded", loaded);
    const load = row.querySelector<HTMLElement>(":scope > .timeline-step-load");
    if (loaded) load?.setAttribute("aria-current", "true");
    else load?.removeAttribute("aria-current");
    const existing = row.querySelector<HTMLElement>(
      ":scope > .timeline-step-replace",
    );
    if (!loaded) {
      existing?.remove();
      return;
    }
    if (existing !== null) return;
    const line = this.doc.createElement("div");
    line.className = "timeline-step-replace";
    const replace = this.doc.createElement("button");
    replace.type = "button";
    replace.className = "btn btn-blue timeline-step-replace-btn";
    replace.textContent = "⇄ Replace with current scene";
    replace.setAttribute(
      "aria-label",
      `Replace keyframe ${n} with the current scene`,
    );
    replace.title =
      "Write the current scene — system, view and renderer — into this keyframe";
    replace.setAttribute("aria-describedby", "timelineReplaceHint");
    replace.addEventListener("click", () => {
      const focused = this.doc.activeElement === replace;
      this.handlers?.onTimelineReplaceStep(id);
      // The replace rebuilt the rows (renderTimeline), this button with
      // them: hand keyboard focus to its successor rather than the page.
      if (focused && !replace.isConnected) {
        this.timelineRows
          .get(id)
          ?.row.querySelector<HTMLElement>(".timeline-step-replace-btn")
          ?.focus();
      }
    });
    const hint = this.doc.createElement("p");
    hint.id = "timelineReplaceHint";
    hint.className = "flame-hint";
    hint.textContent = "Keeps this keyframe's place, timings and motion.";
    line.append(replace, hint);
    row.querySelector(":scope > .timeline-step-actions")?.after(line);
  }

  /**
   * A row's continuous-motion control: a toggle that makes this keyframe a
   * member of a continuous-motion block (contiguous flagged rows of one
   * renderer play with the orbit/tumble running and morph in place, in
   * Flame or in Surface), and — while on — its speed in the orbit/tumble
   * speed sliders' units. Flame and Surface keyframes only
   * (`isMotionBlockMode`, the store's own rule): any other row shows the
   * toggle disabled beside its reason.
   */
  private timelineMotionControl(step: TimelineStep, n: number): HTMLElement {
    const wrapper = this.doc.createElement("div");
    wrapper.className = "timeline-step-timing timeline-step-motion";
    wrapper.appendChild(this.doc.createTextNode("motion"));

    const controls = this.doc.createElement("div");
    controls.className = "timeline-step-motion-controls";
    const on = step.motionSpeed !== undefined;
    const toggle = this.doc.createElement("button");
    toggle.type = "button";
    toggle.className = "timeline-step-btn timeline-step-motion-toggle";
    toggle.textContent = "↻";
    toggle.setAttribute("aria-pressed", String(on));
    toggle.setAttribute("aria-label", `Continuous motion from keyframe ${n}`);
    if (isMotionBlockMode(step.mode)) {
      const renderer = step.mode === "flame" ? "Flame" : "Surface";
      toggle.title = on
        ? `Continuous motion: orbits while morphing in ${renderer}, gliding between saved views — click to turn off`
        : `Keep orbiting through this keyframe, morphing in ${renderer}`;
      toggle.addEventListener("click", () =>
        this.handlers?.onTimelineStepMotion(step.id, !on),
      );
    } else {
      toggle.disabled = true;
      toggle.title = "Continuous motion needs a Flame or Surface keyframe";
    }
    controls.appendChild(toggle);

    if (on) {
      const speed = this.doc.createElement("input");
      speed.type = "number";
      speed.min = String(MOTION_SPEED_MIN);
      speed.max = String(MOTION_SPEED_MAX);
      speed.step = "0.1";
      speed.value = String(step.motionSpeed);
      speed.title = "Orbit or tumble speed through this keyframe";
      speed.setAttribute("aria-label", `Motion speed at keyframe ${n}`);
      speed.addEventListener("change", () => {
        const value = Number(speed.value);
        if (speed.value === "" || !Number.isFinite(value)) {
          speed.value = String(step.motionSpeed);
          return;
        }
        this.handlers?.onTimelineStepMotion(step.id, true, value);
      });
      controls.appendChild(speed);
    }
    wrapper.appendChild(controls);
    return wrapper;
  }

  /** One morph/hold `<input type="number">`, wrapped in its labeled
   * `label.timeline-step-timing`. Committing an empty or non-finite value
   * restores the input's displayed seconds from `currentMs` instead of
   * calling `onCommit` — the row undoes the bad edit in place rather than
   * ever sending a garbage value on; range clamping is the store's job
   * (`timeline.ts`'s `clampMs`), so the min/max attributes here are just
   * affordance. */
  private timelineTimingInput(
    fieldLabel: "morph" | "hold",
    currentMs: number,
    title: string,
    ariaLabel: string,
    onCommit: (ms: number) => void,
    disabled = false,
  ): HTMLElement {
    const wrapper = this.doc.createElement("label");
    wrapper.className = "timeline-step-timing";
    wrapper.appendChild(this.doc.createTextNode(fieldLabel));

    const input = this.doc.createElement("input");
    input.type = "number";
    input.min = "0";
    input.max = "30";
    input.step = "0.5";
    input.value = String(currentMs / 1000);
    input.title = title;
    input.disabled = disabled;
    input.setAttribute("aria-label", ariaLabel);
    input.addEventListener("change", () => {
      const secs = Number(input.value);
      if (input.value === "" || !Number.isFinite(secs)) {
        input.value = String(currentMs / 1000);
        return;
      }
      onCommit(Math.round(secs * 1000));
    });
    wrapper.appendChild(input);
    return wrapper;
  }

  /** Mirror {@link setDriftActive}'s lit/"stop"-affordance shape for the
   * Play button: "■ Stop" + pressed + blue while playback runs, "▶ Play
   * timeline" + ghost otherwise. */
  setTimelineActive(on: boolean): void {
    this.timelineActive = on;
    this.timelinePlayBtn.textContent = on ? "■ Stop" : "▶ Play timeline";
    this.timelinePlayBtn.setAttribute("aria-pressed", String(on));
    this.timelinePlayBtn.classList.toggle("btn-ghost", !on);
    this.timelinePlayBtn.classList.toggle("btn-blue", on);
    this.syncTimelineButtons();
  }

  /** Enable/disable timeline PLAYBACK for the OS reduced-motion preference —
   * mirrors {@link setDriftAvailable}. "📍 Add keyframe" is unaffected:
   * authoring isn't motion. */
  setTimelineAvailable(available: boolean): void {
    this.timelineAvailable = available;
    this.syncTimelineButtons();
  }

  /** Reflect the offline frame-exact export's progress on the Export
   * button: non-null (e.g. "42%") relabels it "⏳ Exporting 42%" and
   * keeps it ENABLED as the run's cancel affordance (main.ts routes the
   * click to a stop; the partial clip still saves); null restores the
   * ordinary label and disabled-state derivation. */
  setTimelineExportProgress(progress: string | null): void {
    this.timelineExportProgress = progress;
    this.timelineExportBtn.textContent =
      progress === null ? "⏺ Export clip" : `⏳ Exporting ${progress}`;
    this.syncTimelineButtons();
  }

  /** Self-explaining disabled-state derivation for Play/Export — the
   * `syncGalleryDriftBtn` pattern: each button's `disabled` and `title` are
   * re-derived from the remembered availability/active/count flags whenever
   * any of them changes. {@link timelineNote} mirrors the same reason in
   * prose beside the pair, in the SAME priority order as the two title
   * derivations below so it can never disagree with what they show — see
   * {@link setDriftAvailable}'s doc comment for why a note is needed at
   * all, and {@link timelineNote}'s own doc comment for why one shared note
   * is safe for two buttons. */
  private syncTimelineButtons(): void {
    const empty = this.timelineStepCount === 0;
    // "⬇ Back up timeline" only needs something to write: a pure data
    // read, so neither reduced motion nor a running playback disables it —
    // the emptiness-only rule "⬇ Back up collection" follows
    // (setCollectionCount), unlike its Play/Export-clip neighbors below.
    this.exportTimelineBtn.disabled = empty;
    this.exportTimelineBtn.title = empty
      ? "Add a keyframe first — there's nothing to back up yet"
      : this.exportTimelineTitle;

    this.timelinePlayBtn.disabled =
      !this.timelineActive && (!this.timelineAvailable || empty);
    this.timelinePlayBtn.title = !this.timelineAvailable
      ? "Unavailable: your system asks for reduced motion"
      : empty
        ? "Add a keyframe or two first"
        : this.timelinePlayTitle;

    // Mid-offline-export the button is the run's cancel affordance:
    // always enabled, whatever the availability/active flags say (the
    // run being active is exactly why it must stay clickable).
    if (this.timelineExportProgress !== null) {
      this.timelineExportBtn.disabled = false;
      this.timelineExportBtn.title =
        "Stop exporting — the partial clip still saves";
      // Mid-export neither button is stuck-disabled-unexplained: Export is
      // the run's own cancel affordance (forced enabled just above) and
      // Play reads "■ Stop" the whole run (main.ts's startTimelinePlayback
      // sets timelineActive before the first setTimelineExportProgress
      // call, and nothing clears it before the last) — so its own
      // `!timelineActive && …` disabled check above is already false.
      this.setReasonNote(this.timelineNote, "");
      return;
    }
    this.timelineExportBtn.disabled =
      !this.timelineAvailable || empty || this.timelineActive;
    this.timelineExportBtn.title = !this.timelineAvailable
      ? "Unavailable: your system asks for reduced motion"
      : empty
        ? "Add a keyframe or two first"
        : this.timelineActive
          ? "Already playing — stop first"
          : this.timelineExportTitle;
    this.setReasonNote(
      this.timelineNote,
      !this.timelineAvailable
        ? "Unavailable: your system asks for reduced motion."
        : empty
          ? "Add a keyframe or two first."
          : this.timelineActive
            ? "Export is unavailable while the timeline is playing — stop first."
            : "",
    );
  }

  /**
   * Flash a brief bottom-center confirmation ("Saved to collection", "Link
   * copied"), auto-hiding after {@link TOAST_DURATION_MS} — or, given an
   * `action` (e.g. "Undo" after a destructive delete), after the longer
   * {@link TOAST_ACTION_DURATION_MS} instead — unless the pointer or focus
   * is holding it open: hover/focusin pause the countdown and leaving
   * restarts it in full. Re-arming (any fresh call, action or not) cancels
   * the previous hide and rebuilds the toast's content from scratch, so
   * rapid actions don't leave it stuck or flickering and a stale action
   * button from a PRIOR toast can never linger into a plain one. Clicking
   * the action runs `onAction` and hides the toast immediately, ahead of
   * its own timer.
   */
  flashToast(message: string, action?: ToastAction): void {
    this.toast.replaceChildren(this.doc.createTextNode(message));
    if (action) this.toast.appendChild(this.buildToastActionButton(action));
    // An actionable toast opts its whole pill back into pointer events
    // (style.css's .toast-actionable) so mousing toward Undo pauses the
    // countdown; a plain toast stays click-through.
    this.toast.classList.toggle("toast-actionable", action !== undefined);
    this.toast.classList.remove("hidden");
    // A fresh toast starts a fresh countdown — but hover is RE-PROBED from
    // the live hit-test state, never assumed gone: an actionable toast
    // replacing a hovered actionable toast fires no new mouseenter (the
    // pointer never crossed the pill's boundary), and a blind reset dropped
    // the hold and auto-hid the new Undo under the user's own pointer.
    // Focus IS reset: replaceChildren above destroyed any focused action
    // button without a focusout, and a stale focus flag would wedge
    // releaseToast into never re-arming — which is the staleness the old
    // blind reset existed to prevent. A toast born held arms no timer;
    // releaseToast starts the full countdown when the pointer leaves.
    this.toastHovered = this.toast.matches(":hover");
    this.toastFocused = false;
    if (this.toastTimer !== null) clearTimeout(this.toastTimer);
    this.toastTimer = this.toastHovered
      ? null
      : setTimeout(
          () => this.hideToast(),
          action ? TOAST_ACTION_DURATION_MS : TOAST_DURATION_MS,
        );
  }

  /** Hold the toast open: the pointer entered it, or focus landed inside it
   * — reading or reaching for the action must not race the auto-hide.
   * Cancels the pending hide; {@link releaseToast} re-arms it. */
  private holdToast(via: "hover" | "focus"): void {
    if (via === "hover") this.toastHovered = true;
    else this.toastFocused = true;
    if (this.toastTimer !== null) {
      clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
  }

  /** The pointer left the toast, or focus did: once NEITHER holds it and it
   * is still on screen, restart the full countdown ({@link holdToast}'s
   * other half). The timer-already-armed guard keeps a stray boundary event
   * from stacking a second timer. */
  private releaseToast(via: "hover" | "focus"): void {
    if (via === "hover") this.toastHovered = false;
    else this.toastFocused = false;
    if (this.toastHovered || this.toastFocused) return;
    if (this.toast.classList.contains("hidden")) return;
    if (this.toastTimer !== null) return;
    this.toastTimer = setTimeout(
      () => this.hideToast(),
      this.toastIsActionable() ? TOAST_ACTION_DURATION_MS : TOAST_DURATION_MS,
    );
  }

  /** Whether the on-screen toast currently carries an action button — read
   * straight off the rendered DOM rather than a duplicate field: the button's
   * presence IS what makes a toast actionable, so it cannot drift from itself
   * the way a separately-set flag could. The `.toast-actionable` CLASS is not
   * it — that class exists for style.css's pointer-events opt-in and is its
   * own derivation of the same fact, one {@link releaseToast} must not
   * round-trip through. */
  private toastIsActionable(): boolean {
    return this.toast.querySelector(".toast-action") !== null;
  }

  /** The `<button>` inside an action toast (see {@link flashToast}) — a
   * plain `.toast-action` element styled in style.css, built fresh per
   * flashToast call so it never outlives the toast that created it. */
  private buildToastActionButton(action: ToastAction): HTMLButtonElement {
    const button = this.doc.createElement("button");
    button.type = "button";
    button.className = "toast-action";
    button.textContent = action.label;
    button.addEventListener("click", () => {
      this.hideToast();
      action.onAction();
    });
    return button;
  }

  /** Hide the toast now and cancel any pending auto-hide — shared by the
   * timer's own trailing edge and the action button's immediate dismiss.
   * Clears the pause flags too: a hidden toast can fire no leave events, so
   * flags left set would hold the NEXT toast open forever. */
  private hideToast(): void {
    if (this.toastTimer !== null) clearTimeout(this.toastTimer);
    this.toast.classList.add("hidden");
    this.toastTimer = null;
    this.toastHovered = false;
    this.toastFocused = false;
  }

  /**
   * Reflect the color legend: an unobtrusive key for what
   * the current view's colors mean. WHICH key is `legend-spec.ts`'s
   * {@link deriveLegend} — a pure derivation off state, where the three
   * families and their priority order are documented; this method only
   * gathers the two things state cannot answer and paints the result.
   *
   * Takes the caller's already-computed `nonFlat` (see `updateLabels`) rather
   * than recomputing `systemIsNonFlat` here, so the two never risk reading a
   * different answer within the same refresh.
   */
  private updateLegend(state: AppState, nonFlat: boolean): void {
    this.paintLegend(
      deriveLegend({
        state,
        nonFlat,
        replayShowcase: this.replayShowcaseLegend,
        paletteName: (control: LegendPaletteControl, id) =>
          paletteDisplayName(this.scalarSelect(control), id),
      }),
    );
  }

  /** Arm/disarm the replay showcase's legend presentation — see
   * {@link replayShowcaseLegend}. Recorded only; the caller's
   * updateLabels sync repaints. */
  setReplayShowcaseLegend(on: boolean): void {
    this.replayShowcaseLegend = on;
  }

  /**
   * Paint a {@link LegendSpec} — the whole of the panel's legend behavior
   * that touches the DOM. Every decision (which family, which gradient,
   * which labels) was made by {@link deriveLegend}; nothing here reads state.
   *
   * The hidden and swatch cases deliberately leave the bar's gradient and
   * labels alone — only a bar repaints them, and it always writes all three
   * labels, so no stale "in our 3-space" can outlive the ramp it described.
   */
  private paintLegend(spec: LegendSpec): void {
    if (spec.kind === "hidden") {
      this.legend.classList.add("hidden");
      return;
    }
    const isBar = spec.kind === "bar";
    this.legend.classList.remove("hidden");
    this.legendBar.classList.toggle("hidden", !isBar);
    this.legendLabels.classList.toggle("hidden", !isBar);
    this.legendSwatches.classList.toggle("hidden", isBar);
    if (spec.kind === "bar") {
      this.legendBar.style.backgroundImage = spec.gradient;
      this.legendLabelLow.textContent = spec.low;
      this.legendLabelMid.textContent = spec.mid;
      this.legendLabelHigh.textContent = spec.high;
      return;
    }
    this.legendSwatches.replaceChildren();
    for (const item of spec.items) {
      const span = this.doc.createElement("span");
      if (item.kind === "label") {
        span.className = "legend-more";
        span.textContent = item.text;
      } else {
        span.className = "legend-swatch";
        span.style.backgroundColor = item.color;
      }
      this.legendSwatches.appendChild(span);
    }
  }

  /** Reflect flame-render progress as an iteration count and percentage.
   * Also clears the busy state {@link setFlameEstimating} set — every
   * `progress`/`sharedFrame` event from the worker is what ends an
   * "estimating" spell, whichever one arrives next. */
  setFlameProgress(iterationsDone: number, iterationsBudget: number): void {
    // floor, not round: a 99.7%-done progressive frame must not claim
    // "(100%)" — reading 100% while the image is still not final is exactly
    // the ambiguity the busy indicator exists to remove.
    const pct =
      iterationsBudget > 0
        ? Math.min(100, Math.floor((iterationsDone / iterationsBudget) * 100))
        : 100;
    const done = formatIterationCount(iterationsDone);
    const budget = formatIterationCount(iterationsBudget);
    this.flameProgress.classList.remove("flame-progress-estimating");
    this.flameProgress.textContent = `${done} / ${budget} iterations (${pct}%)`;
    this.flameProgress.style.setProperty("--progress", `${pct}%`);
    this.announceFlameProgress(pct);
  }

  /**
   * The live-region half of {@link setFlameProgress}: announces only a
   * newly crossed {@link PROGRESS_ANNOUNCE_QUARTILES} boundary. `pct <= 0`
   * is this readout's own reset signal — a fresh session's
   * `setFlameProgress(0, budget)` (see main.ts's flame `resetProgress`) and
   * the worker's mid-session "restarted" event both call it that way — so
   * it re-arms the quartile rather than being treated as a crossing, and
   * clears the announcer text too: a render that restarts right after
   * reaching (say) 25% and lands on 25% again must still mutate the live
   * region, and an unchanged string is not guaranteed to re-announce.
   */
  private announceFlameProgress(pct: number): void {
    if (pct <= 0) {
      this.flameAnnouncedQuartile = 0;
      this.renderProgressAnnouncer.textContent = "";
      return;
    }
    const { armed, text } = crossedProgressQuartile(
      "Flame render",
      pct,
      this.flameAnnouncedQuartile,
    );
    this.flameAnnouncedQuartile = armed;
    if (text !== null) this.renderProgressAnnouncer.textContent = text;
  }

  /**
   * Busy pulse for the worker's adaptive density-estimation pass: shown right
   * when the worker posts `estimating` (it has just begun planning the pass).
   * The worker's banded pass follows with `estimateProgress` events carrying
   * done/total — {@link setFlameEstimateProgress} replaces this with a
   * determinate percentage — and a pass quick enough to finish in its first
   * band sends no determinate event at all, so on a common quick pass this
   * pulse simply lasts until the frame event replaces it. Cleared by the next
   * {@link setFlameProgress} call, which the following
   * `progress`/`sharedFrame` event always triggers.
   */
  setFlameEstimating(): void {
    // One pulse per pass: re-arm the estimate's own quartile ladder so a
    // re-estimate (after the iterations already spoke their 100%) still gets
    // its "Density estimate, N percent" announcements.
    this.flameEstimateAnnouncedQuartile = 0;
    this.flameProgress.textContent = "applying density estimate…";
    this.flameProgress.classList.add("flame-progress-estimating");
  }

  /**
   * Determinate half of {@link setFlameEstimating}: the worker's banded
   * density-estimate pass reporting work done against its fixed total (see
   * the worker's `estimateProgress` event). Renders the same `--progress`
   * fill the iteration bar uses, with the phase named in the text, and ends
   * the busy pulse. Deliberately a separate setter from
   * {@link setFlameProgress} so the estimate phase can never touch the
   * iteration counters or their text.
   *
   * The live-region announcer COVERS this phase, on its own ladder and
   * wording ("Density estimate, 50 percent"): the estimate is often the
   * longest single wait in a Flame render, and silence there is exactly the
   * accessibility gap the announcer exists to close. The ladder is re-armed
   * once per pass by {@link setFlameEstimating}; a pass that finishes in its
   * first band never reaches this setter at all, so the common quick pass
   * keeps the iteration announcement standing.
   */
  setFlameEstimateProgress(done: number, total: number): void {
    // floor, not round, mirroring setFlameProgress: 99.7% must not read 100.
    const pct =
      total > 0 ? Math.min(100, Math.floor((done / total) * 100)) : 100;
    this.flameProgress.textContent = `applying density estimate… ${pct}%`;
    this.flameProgress.style.setProperty("--progress", `${pct}%`);
    this.flameProgress.classList.remove("flame-progress-estimating");
    const { armed, text } = crossedProgressQuartile(
      "Density estimate",
      pct,
      this.flameEstimateAnnouncedQuartile,
    );
    this.flameEstimateAnnouncedQuartile = armed;
    if (text !== null) this.renderProgressAnnouncer.textContent = text;
  }

  /**
   * Reflect whether the supersample slider's requested value had to be
   * reduced to stay under the accumulation memory budget (see the flame
   * worker's `clampSupersampleToBudget` use in `flame-worker-core.ts`) — a
   * runtime, device-dependent fact that
   * isn't part of AppState, so (like {@link setFlameProgress}) this is a
   * targeted setter main.ts calls directly rather than something
   * `updateLabels` derives from state. Pass `null` when running at the
   * requested value unclamped, to clear the note.
   *
   * TEXT ALONE drives visibility here and in the four sibling status notes:
   * the element stays rendered — never `.hidden` — because a live region
   * entering the accessibility tree already populated announces unreliably,
   * and this note is re-cleared at every render start, so populate-then-unhide
   * was its only path. style.css's `:empty` rule collapses the cleared state.
   */
  setFlameSupersampleNote(effective: number | null, requested?: number): void {
    if (effective === null) {
      this.flameSupersampleNote.textContent = "";
      return;
    }
    this.flameSupersampleNote.textContent =
      requested !== undefined
        ? `Reduced to ${effective}× (from ${requested}×) to fit available memory.`
        : `Reduced to ${effective}× to fit available memory.`;
  }

  /**
   * Which accumulation engine is driving the current flame render — reflects
   * the worker's one-time-per-backend `"backend"` event (see
   * `flame-worker-core.ts`'s `FlameAccumBackend`), so a GPU render (or a
   * mid-session fallback to CPU) is visible rather than silent. `adapter` is
   * whatever label the GPU backend factory discovered (e.g. a `GPUAdapterInfo`
   * description); omitted for the CPU backend, or a GPU one with no better
   * label to offer. `detail` is a short why-am-I-on-CPU annotation ("GPU
   * failed", "WebGPU unavailable") shown when the CPU backend is a FALLBACK
   * rather than the natural choice — the one-word answer that makes a field
   * report of "it says CPU" diagnosable. `software` is the worker backend
   * event's own GPUAdapterInfo fallback/SwiftShader tell, escalating this
   * note's tier: true swaps the note's class from informational
   * `.flame-note-info` to warning `.flame-note` — software rasterization must
   * not pass as a normal backend note. The swap runs on every non-null call
   * (not just the software→hardware transition), so a later hardware backend
   * note un-escalates cleanly. `null` clears the note, mirroring
   * {@link setFlameSupersampleNote}'s contract (cleared at the start of every
   * render, before the fresh worker reports its own) — the tier classes are
   * left alone on that path, since an empty note shows neither way. Text alone
   * drives visibility (see {@link setFlameSupersampleNote}): the element stays
   * rendered so the live region actually announces the restart-time CPU
   * fallback.
   */
  setFlameBackendNote(
    backend: "gpu" | "cpu" | null,
    adapter?: string,
    detail?: string,
    software = false,
  ): void {
    if (backend === null) {
      this.flameBackendNote.textContent = "";
      return;
    }
    this.flameBackendNote.textContent =
      backend === "gpu"
        ? `GPU accumulation${adapter ? ` (${adapter})` : ""}`
        : `CPU accumulation${detail ? ` — ${detail}` : ""}`;
    this.flameBackendNote.classList.toggle("flame-note", software);
    this.flameBackendNote.classList.toggle("flame-note-info", !software);
  }

  /**
   * Device-level software-rasterizer warning: unlike the per-mode notes
   * elsewhere in this file, this one sits OUTSIDE every render mode (see
   * `softwareRendererNote`'s placement in index.html, ahead of `flameStatus`)
   * because a silently software-rendered session — the trigger incident was a
   * browser-blocklisted GPU — is exactly as misleading in Points as it is in
   * Flame or Surface. Warning-tier `.flame-note` (red, `var(--bad)`) per the
   * style.css contract: software rasterization standing in for the real GPU is
   * a "not quite what you asked for" condition, not a routine informational
   * note. A runtime, device-dependent fact that isn't part of `AppState`, so —
   * like {@link setFlameBackendNote} — this is a targeted setter main.ts calls
   * directly rather than something `updateLabels` derives. `null` clears the
   * note; text alone drives visibility (see {@link setFlameSupersampleNote}).
   */
  setSoftwareRendererNote(text: string | null): void {
    this.softwareRendererNote.textContent = text ?? "";
  }

  /** Reflect every disclosed fact about the active sampled Solid session from
   * one model. This is the main-thread entry point used by live progress,
   * memory fallback, restart, cancellation and failure paths. */
  setSampledSolidStatus(status: SampledSolidStatus): void {
    this.sampledSolidStatus = status;
    const pct = sampledSolidConvergencePercent(status);
    const done = (status.iterationsDone / 1_000_000).toFixed(1);
    const budget = (status.iterationsBudget / 1_000_000).toFixed(1);
    this.solidProgress.textContent = `${sampledSolidStatusText(status)} · ${done}M / ${budget}M iterations`;
    this.solidProgress.style.setProperty("--progress", `${pct}%`);
    const resolutionNote = sampledSolidIsReduced(status)
      ? `Memory fallback active: requested ${status.requestedResolution}³, rendering ${String(status.effectiveResolution)}³ voxels.`
      : "";
    if (this.solidResolutionNote.textContent !== resolutionNote) {
      this.solidResolutionNote.textContent = resolutionNote;
    }
    this.announceSolidProgress(pct);
  }

  /** Compatibility adapter for callers that only own convergence counters. */
  setSolidProgress(iterationsDone: number, iterationsBudget: number): void {
    this.setSampledSolidStatus(
      progressSampledSolidStatus(
        this.sampledSolidStatus,
        iterationsDone,
        iterationsBudget,
      ),
    );
  }

  /** The live-region half of {@link setSolidProgress} — see
   * {@link announceFlameProgress}, its mirror. */
  private announceSolidProgress(pct: number): void {
    if (pct <= 0) {
      this.solidAnnouncedQuartile = 0;
      this.renderProgressAnnouncer.textContent = "";
      return;
    }
    const { armed, text } = crossedProgressQuartile(
      "Solid render",
      pct,
      this.solidAnnouncedQuartile,
    );
    this.solidAnnouncedQuartile = armed;
    if (text !== null) this.renderProgressAnnouncer.textContent = text;
  }

  /**
   * Reflect whether the resolution slider's requested value had to be reduced
   * to fit the worker's memory budget — the solid render's counterpart to
   * {@link setFlameSupersampleNote}, with the same `null`-clears contract and
   * the same text-driven visibility.
   */
  setSolidResolutionNote(effective: number | null, requested?: number): void {
    // `null` used to mean "clear". In the worker protocol it means the
    // requested resolution is effective, so preserve that meaning when a
    // requested value accompanies it; the no-argument clear used on session
    // teardown starts a fresh pending model.
    if (effective === null && requested === undefined) {
      this.sampledSolidStatus = beginSampledSolidStatus(
        this.sampledSolidStatus.requestedResolution,
        this.sampledSolidStatus.iterationsBudget,
      );
      this.solidResolutionNote.textContent = "";
      return;
    }
    this.setSampledSolidStatus(
      resolveSampledSolidResolution(
        this.sampledSolidStatus,
        effective,
        requested,
      ),
    );
  }

  /**
   * Record a sphere-inversion scene's PRESENCE (the balloon-echo dormancy
   * note's input; the mode buttons' refusal state is the composite's —
   * `setSubjectModeRefusal`, one writer for the shared buttons).
   */
  setSphereInversionScenePresent(present: boolean): void {
    this.sphereInversionScene = present;
    this.syncBalloonRows();
  }

  /**
   * Reflect a subject families' composite Flame/Solid refusal —
   * `surface-eligibility.ts`'s `subjectRenderModeRefusal`, the first
   * subject family in the derivation's order that refuses the mode: a
   * non-null note disables both mode buttons and rides their `title`
   * tooltips; `null` restores the default affordance. ONE writer for the
   * SHARED buttons: the per-family setters used to each write them, and
   * the last writer's null note re-enabled what the first family's refusal
   * had disabled (the si gate's toast phase caught it). A block arriving
   * under a live Flame/Solid session is main.ts's toast, not panel copy.
   */
  setSubjectModeRefusal(note: string | null): void {
    const { flame, solid } = this.modeButtons;
    flame.disabled = note !== null;
    solid.disabled = note !== null;
    flame.title = note ?? "Fractal-flame exposure of the current view";
    solid.title =
      note ?? "Sampled voxel-density Solid; distinct from analytic Surface";
  }

  setGlassEligibility(reason: string | null): void {
    const button = this.modeButtons.glass;
    // A refused door still exposes its reason to keyboard and touch.
    button.setAttribute("aria-disabled", String(reason !== null));
    const title = reason ?? "Render the fractal in glass";
    if (button.title !== title) button.title = title;
  }

  setGlassZoomLimited(limited: boolean): void {
    this.glassZoomNote.classList.toggle("hidden", !limited);
  }

  setGlassProgress(label: string, fraction = 0): void {
    if (this.glassProgress.textContent !== label)
      this.glassProgress.textContent = label;
    this.glassProgress.style.setProperty(
      "--progress",
      `${String(100 * fraction)}%`,
    );
  }

  /**
   * Reflect the surface render's marchability (from `analyzeSurfaceSystem` +
   * the uniform-array cap): `ineligible` disables the mode button and rides
   * its complete reason on the button's own title tooltip; `degraded` keeps
   * it enabled with the analyzer's exact detail on the tooltip before entry
   * (which may describe an alternate valid object, not merely reduced
   * fidelity); `eligible` restores the default affordance. The strip between
   * the mode switch and Undo/Redo carries no prose (the owner's red line);
   * a refused door's toast (main.ts) names the reason for touch. main.ts
   * recomputes this on every document change, including drag ticks, so the
   * equality-guarded title never chatters when its text is unchanged.
   */
  setSurfaceEligibility(
    status: "eligible" | "degraded" | "ineligible",
    detail: string | null,
    kind: SurfaceRouteKind | null = null,
    recovery: SurfaceEligibilityRecovery | null = null,
    opticsOutlook?: SurfaceOpticsOutlook,
    perMapMaterials = false,
  ): void {
    const button = this.modeButtons.surface;
    const blocked = status === "ineligible";
    const refusal = `Surface render unavailable: ${detail ?? "not marchable"}`;
    const tooltip = blocked
      ? refusal
      : status === "degraded" && detail
        ? detail
        : "Sphere-traced surface of the attractor";
    button.disabled = blocked;
    if (button.title !== tooltip) button.title = tooltip;
    this.surfaceEligibilityRecoveryBtn.classList.toggle(
      "hidden",
      !blocked || recovery === null,
    );
    this.surfaceEligibilityRecoveryBtn.textContent =
      recovery === "includeCondensationRoot"
        ? "Use root shapes"
        : "Turn trap geometry off";
    this.surfaceEligibilityRecoveryBtn.title = refusal;
    // The full verdict reaches the shared transform editor: re-applied to a
    // live editor here because the gate refresh runs AFTER the editor build
    // on every refresh path. Store it rather than only its route so a later
    // editor rebuild cannot lose an ineligibility reason.
    this.surfaceEligibility = { status, note: detail, kind };
    if (recovery !== null) this.surfaceEligibility.recovery = recovery;
    if (perMapMaterials) this.surfaceEligibility.perMapMaterials = true;
    // Absent means UNKNOWN, and unknown reads classic — never a stale
    // resolution claim from an earlier document.
    this.surfaceOpticsOutlook = opticsOutlook ?? { resolves: false };
    this.applyMaterialDisclosure();
  }

  /**
   * Reflect the surface trace's coverage: heavy fold poses grind their
   * preview/settle strip jobs for seconds to MINUTES, and the mode's verdict
   * is to never give up on a frame — this row is what lets the user decide
   * whether the pose is worth the wait. Same text-plus-underline idiom as
   * {@link setFlameProgress}; `null` hides the row (instant renders and
   * settled frames, the common case, never show it). Unlike the flame/solid
   * rows it hides rather than parking at 0%, because most surface renders
   * finish within a frame or two and a permanent "0%" would read as a stuck
   * render. POSE-derived and polled from the render loop — never shares
   * {@link setSurfaceEligibility}'s document-derived button tooltip. `detail`
   * is a fallback-reason token ("compute failed" / "compute unavailable")
   * appended TRAILING after the percentage, so the engine token and
   * percentage stay the prominent read — the render-backend disclosure's
   * legibility lesson: the eye catches leading tokens.
   *
   * `skippable` shows the one-shot "Skip preview" button under the row —
   * main.ts passes it exactly while a preview is grinding (the phase with a
   * full render to skip TO): a WebGL preview strip job, or the compute path's
   * unbudgeted completion pass. The button hides with the row, and settles
   * never show it (there is nothing after a settle to skip to).
   */
  setSurfaceProgress(
    progress: {
      label: string;
      pct: number;
      detail?: string;
      skippable?: boolean;
    } | null,
  ): void {
    const text =
      progress === null
        ? ""
        : `${progress.label} ${String(progress.pct)}%${progress.detail ? ` — ${progress.detail}` : ""}`;
    const progressValue = progress === null ? "0%" : `${String(progress.pct)}%`;
    const rowHidden = progress === null;
    const skipHidden = progress?.skippable !== true;
    const applied = this.surfaceProgressApplied;
    if (
      applied !== null &&
      applied.text === text &&
      applied.progressValue === progressValue &&
      applied.rowHidden === rowHidden &&
      applied.skipHidden === skipHidden
    ) {
      return;
    }
    this.surfaceProgressApplied = {
      text,
      progressValue,
      rowHidden,
      skipHidden,
    };
    this.surfaceSkipPreviewBtn.classList.toggle("hidden", skipHidden);
    if (progress === null) {
      // Clear text too, not just hide: a stale "99%" left in textContent
      // reads as a live percent to settle-scraping harnesses.
      this.surfaceProgress.textContent = "";
      this.surfaceProgress.classList.add("hidden");
      this.surfaceProgress.style.setProperty("--progress", progressValue);
      this.announceSurfaceProgress(null);
      return;
    }
    this.surfaceProgress.textContent = text;
    this.surfaceProgress.style.setProperty("--progress", progressValue);
    this.surfaceProgress.classList.remove("hidden");
    this.announceSurfaceProgress(progress);
  }

  /**
   * The live-region half of {@link setSurfaceProgress}. `null` is
   * this row's own reset signal (mirrors flame/solid's `pct <= 0` — see
   * {@link announceFlameProgress}): re-arms the quartile and the
   * antialiasing one-shot for whichever preview/settle job comes next, and
   * clears the announcer so a re-armed render landing on the same quartile
   * still mutates the live region. The engine one-shot deliberately does
   * NOT reset here — see {@link surfaceAnnouncedEngine}'s field doc: a
   * cheap system can cycle null -> 100% -> null once a frame during a drag,
   * and re-announcing "using WebGPU" on every one of those jobs would be
   * exactly the chatter this feature exists to avoid.
   *
   * A single call can have up to three genuinely new facts to speak (engine
   * first seen or changed, antialiasing just started, a quartile just
   * crossed) — collected and spoken as ONE utterance rather than raced as
   * three separate writes to the shared announcer.
   */
  private announceSurfaceProgress(
    progress: { label: string; pct: number; detail?: string } | null,
  ): void {
    if (progress === null) {
      // Re-arm for the next job — but unlike flame/solid's reset, do NOT
      // clear the announcer text (wave-5 review finding): surface nulls
      // arrive a frame after a settle completes, so a clear here wiped the
      // just-written "100 percent" before a screen reader could dequeue
      // the polite utterance — the one boundary that says the picture is
      // done. The text persists until the next genuinely new utterance
      // overwrites it; the narrow cost is that a later settle crossing the
      // SAME quartile as the last text written is not re-spoken, which is
      // the lesser loss by far.
      this.surfaceAnnouncedQuartile = 0;
      this.surfaceAntialiasingAnnounced = false;
      return;
    }
    const toAnnounce: string[] = [];
    const engine = surfaceProgressEngine(progress.label);
    if (engine !== null && engine !== this.surfaceAnnouncedEngine) {
      this.surfaceAnnouncedEngine = engine;
      toAnnounce.push(`Surface render, using ${engine}`);
    }
    const antialiasing =
      progress.detail?.includes("antialiasing pass") ?? false;
    if (antialiasing && !this.surfaceAntialiasingAnnounced) {
      toAnnounce.push("Surface render, antialiasing passes underway");
    }
    this.surfaceAntialiasingAnnounced = antialiasing;
    // Quartiles speak for FULL-DETAIL jobs only (wave-5 review finding):
    // preview jobs recycle continuously under auto-orbit/auto-tumble — a
    // motion that never parks would otherwise cross 25/50/75/100 per
    // preview, forever, which is the exact chatter this feature exists to
    // prevent. The settle is the render whose progress means something to
    // wait for, and it only runs on a parked view.
    if (progress.label.startsWith("Full detail")) {
      const { armed, text } = crossedProgressQuartile(
        "Surface render",
        progress.pct,
        this.surfaceAnnouncedQuartile,
      );
      this.surfaceAnnouncedQuartile = armed;
      if (text !== null) toAnnounce.push(text);
    }
    if (toAnnounce.length > 0) {
      this.renderProgressAnnouncer.textContent = toAnnounce.join(". ");
    }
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
    this.renderTransformListRows(transforms, selected, finalTransform);
    this.applySphereInversionDormancy();
  }

  private renderTransformListRows(
    transforms: Transform[],
    selected: EditTarget,
    finalTransform: Transform | null,
  ): void {
    this.transformList.replaceChildren();
    this.transformList.appendChild(
      this.transformButton({
        selected: selected === null,
        accent: "#60a5fa",
        title: "🎥 Camera View",
        lines: [
          this.mouse
            ? "Drag to orbit · scroll to zoom"
            : "Drag to orbit · pinch to zoom",
        ],
        onClick: () => this.handlers?.onSelect(null),
      }),
    );

    // The list render is the panel's feed of the WHOLE transform set, so
    // it is where the forward-orbit head is read off (a weight edit can move
    // it); the finish disclosure re-applies in case the editor is live.
    this.forwardHead = forwardHeadIndex(transforms);
    this.applyMaterialDisclosure();

    const palette = transformColors(
      transforms.length,
      transforms.map((t) => t.colorIndex),
    );
    transforms.forEach((t, i) => {
      const [r, g, b] = palette[i];
      const accent = `rgb(${to255(r)}, ${to255(g)}, ${to255(b)})`;
      this.transformList.appendChild(
        this.transformButton({
          selected: selected === i,
          accent,
          title: `Transform ${i + 1}`,
          lines: [
            `Pos: [${t.position.map((v) => v.toFixed(2)).join(", ")}]`,
            `Scale: ${scaleSummary(t.scale)}`,
            ...(t.weight !== undefined && t.weight !== 1
              ? [`Weight: ${t.weight.toFixed(2)}`]
              : []),
            ...emitterSummary(t),
            ...colorSummary(t),
            ...finishSummary(t),
            ...patternSummary(t),
            ...variationSummary(t),
          ],
          onClick: () => this.handlers?.onSelect(i),
        }),
      );
    });

    // The lens is a global effect with no palette slot, so it gets its own
    // distinct accent and sits apart from the numbered maps.
    if (finalTransform) {
      this.transformList.appendChild(
        this.transformButton({
          selected: selected === "final",
          accent: "#c084fc",
          title: "✦ Final Transform",
          lines: [
            "Lens over the whole cloud",
            ...variationSummary(finalTransform),
          ],
          onClick: () => this.handlers?.onSelect("final"),
        }),
      );
    }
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
   * drags call this themselves (via `onXaosCell`/`onXaosLeak`'s main.ts
   * wiring) exactly when a rebuild is safe — see the Advanced matrix's own
   * `change`-not-`input` choice below.
   */
  renderXaosSection(transforms: Transform[]): void {
    this.renderXaosRows(transforms);
    this.applySphereInversionDormancy();
  }

  private renderXaosRows(transforms: Transform[]): void {
    const blocks = detectXaosBlocks(transforms);
    const leaks = detectXaosLeaks(transforms, blocks);
    const palette = transformColors(
      transforms.length,
      transforms.map((t) => t.colorIndex),
    );
    this.renderXaosLeakRows(blocks, leaks, palette);
    this.renderXaosMatrix(transforms, palette);
  }

  /** One small color-coded chip, `legend-spec.ts`'s swatch reused to key a
   * matrix row/column or a leak-row block against the transform list's own
   * accent colors ({@link transformColors}). */
  private xaosChip(rgb: Vec3): HTMLElement {
    const chip = this.doc.createElement("span");
    chip.className = "legend-swatch xaos-chip";
    chip.style.background = `rgb(${to255(rgb[0])}, ${to255(rgb[1])}, ${to255(rgb[2])})`;
    return chip;
  }

  /**
   * The leak-dial rows: one per block pair from {@link detectXaosLeaks}.
   * The design places the isolated → 1% → full-merge continuum as one
   * slider before anyone opens the matrix. Hidden entirely with fewer
   * than two blocks (an untouched, or fully merged, system) — there is no
   * pair to dial. A pair whose cross entries are not a single uniform
   * value (`XaosLeak.value === null`, a hand edit) reads as "Customized"
   * rather than guessing a slider position that isn't really there.
   */
  private renderXaosLeakRows(
    blocks: number[][],
    leaks: XaosLeak[],
    palette: Vec3[],
  ): void {
    this.xaosLeakRows.replaceChildren();
    if (blocks.length < 2) {
      this.xaosLeakRows.classList.add("hidden");
      return;
    }
    this.xaosLeakRows.classList.remove("hidden");
    for (const leak of leaks) {
      const row = this.doc.createElement("div");
      row.className = "editor-row xaos-leak-row";

      const label = this.doc.createElement("span");
      label.className = "xaos-leak-label";
      label.appendChild(this.xaosChip(palette[leak.blockA[0]]));
      label.appendChild(this.doc.createTextNode("↔"));
      label.appendChild(this.xaosChip(palette[leak.blockB[0]]));
      row.appendChild(label);

      if (leak.value === null) {
        const note = this.doc.createElement("span");
        note.className = "xaos-leak-note";
        note.textContent = "Customized — edit the matrix below";
        row.appendChild(note);
      } else {
        const slider = this.doc.createElement("input");
        slider.type = "range";
        slider.min = "0";
        slider.max = "1";
        slider.step = "0.01";
        slider.value = String(Math.min(1, Math.max(0, leak.value)));
        slider.setAttribute(
          "aria-label",
          `Leak between the block starting at transform ${leak.blockA[0] + 1} ` +
            `and the block starting at transform ${leak.blockB[0] + 1}`,
        );
        slider.setAttribute("aria-describedby", "xaosEditHint");
        const readout = this.doc.createElement("span");
        readout.className = "value";
        readout.textContent = formatXaosLeak(leak.value);
        slider.addEventListener("input", () => {
          const value = Number(slider.value);
          readout.textContent = formatXaosLeak(value);
          this.handlers?.onXaosLeak(leak.blockA, leak.blockB, value, "input");
        });
        slider.addEventListener("change", () => {
          this.handlers?.onXaosLeak(
            leak.blockA,
            leak.blockB,
            Number(slider.value),
            "commit",
          );
        });
        row.appendChild(slider);
        row.appendChild(readout);
        this.pairDynamicRange({
          slider,
          readout,
          min: 0,
          max: 1,
          step: 0.01,
          value: leak.value,
          ariaLabel: slider.getAttribute("aria-label") ?? "Xaos leak",
          onNumberInput: (value) => {
            readout.textContent = formatXaosLeak(value);
            this.handlers?.onXaosLeak(leak.blockA, leak.blockB, value, "input");
          },
          onNumberCommit: (value) =>
            this.handlers?.onXaosLeak(
              leak.blockA,
              leak.blockB,
              value,
              "commit",
            ),
        });
      }
      this.xaosLeakRows.appendChild(row);
    }
  }

  /**
   * The n×n chi matrix, behind the Advanced disclosure: rows = FROM map,
   * columns = TO map (`chaos-game.ts`'s `Transform.chaos` convention),
   * every cell a NUMERIC input rather than a slider — a grid of two dozen
   * or more tiny range thumbs is exactly the tap-jump/pan hazard
   * `slider-scroll-guard.ts` exists to police, and a plain number input
   * sidesteps the question outright.
   * Cells commit on `change` (blur/Enter), not `input`: the matrix rebuilds
   * itself on every commit (to refresh the leak rows and the degenerate-row
   * warnings, which a single cell edit can change), and rebuilding on
   * every keystroke would tear the focused input out from under the
   * user's cursor. The diagonal (a map re-selecting itself) is a normal,
   * editable cell — flam3 allows and uses self-transitions — with only a
   * faint background as a reading aid for a big grid.
   *
   * Wrapped in its own horizontal-scroll container: usable at 24+ maps
   * (the shipped fern|sponge presets' size) without pretending an n×n grid
   * scales to the 256-transform cap.
   */
  private renderXaosMatrix(transforms: Transform[], palette: Vec3[]): void {
    const n = transforms.length;
    this.xaosMatrixContainer.replaceChildren();
    if (n < 2) {
      this.xaosMatrixNote.textContent =
        "Add a second transform to author selection rows between maps.";
      this.xaosMatrixNote.classList.remove("hidden");
      return;
    }
    this.xaosMatrixNote.textContent = "";
    this.xaosMatrixNote.classList.add("hidden");

    // The engine's own degenerate-row table (chaosFallbackRows — an
    // all-zero-after-weighting row silently falls back to the global pick
    // table): read off a real prepareChaosGame rather than re-deriving the
    // weighting here, so this warning can never drift from what actually
    // renders.
    const fallbackRows = new Set(
      prepareChaosGame(transforms).chaosFallbackRows ?? [],
    );

    const scroll = this.doc.createElement("div");
    scroll.className = "xaos-matrix-scroll";

    const table = this.doc.createElement("table");
    table.className = "xaos-matrix-table";
    table.setAttribute(
      "aria-label",
      "Xaos matrix: rows are the map just applied, columns are the map picked next",
    );

    const thead = this.doc.createElement("thead");
    const headRow = this.doc.createElement("tr");
    headRow.appendChild(this.doc.createElement("th"));
    for (let j = 0; j < n; j++) {
      const th = this.doc.createElement("th");
      th.className = "xaos-matrix-col-head";
      th.appendChild(this.xaosChip(palette[j]));
      th.appendChild(this.doc.createTextNode(String(j + 1)));
      headRow.appendChild(th);
    }
    headRow.appendChild(this.doc.createElement("th"));
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = this.doc.createElement("tbody");
    for (let i = 0; i < n; i++) {
      const tr = this.doc.createElement("tr");
      const rowHead = this.doc.createElement("th");
      rowHead.className = "xaos-matrix-row-head";
      rowHead.appendChild(this.xaosChip(palette[i]));
      rowHead.appendChild(this.doc.createTextNode(String(i + 1)));
      tr.appendChild(rowHead);

      for (let j = 0; j < n; j++) {
        const td = this.doc.createElement("td");
        td.className =
          i === j ? "xaos-matrix-cell diagonal" : "xaos-matrix-cell";
        const input = this.doc.createElement("input");
        input.type = "number";
        input.className = "xaos-matrix-input";
        input.min = "0";
        input.max = "2";
        input.step = "0.01";
        const previous = resolveChaosEntry(transforms[i].chaos?.[j]);
        input.value = String(previous);
        input.setAttribute(
          "aria-label",
          `Chi from transform ${i + 1} to transform ${j + 1}`,
        );
        input.setAttribute("aria-describedby", "xaosEditHint");
        input.addEventListener("change", () => {
          const raw = Number(input.value);
          if (input.value === "" || !Number.isFinite(raw) || raw < 0) {
            input.value = String(previous);
            return;
          }
          this.handlers?.onXaosCell(i, j, raw);
        });
        td.appendChild(input);
        tr.appendChild(td);
      }

      const warn = this.doc.createElement("td");
      warn.className = "xaos-matrix-warn";
      if (fallbackRows.has(i)) {
        warn.textContent = "⚠ all-zero — falls back to the global table";
      }
      tr.appendChild(warn);
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    scroll.appendChild(table);
    this.xaosMatrixContainer.appendChild(scroll);
  }

  private transformButton(options: TransformButtonOptions): HTMLButtonElement {
    const button = this.doc.createElement("button");
    button.className = options.selected
      ? "transform-btn selected"
      : "transform-btn";
    // The selection state, exposed to assistive tech — the render-mode
    // switch's aria-pressed pattern. Kept live for free: the list is
    // rebuilt from scratch on every selection change.
    button.setAttribute("aria-pressed", String(options.selected));
    button.style.borderLeftColor = options.accent;

    const name = this.doc.createElement("div");
    name.className = "name";
    name.textContent = options.title;
    button.appendChild(name);

    for (const line of options.lines) {
      const div = this.doc.createElement("div");
      div.textContent = line;
      button.appendChild(div);
    }

    button.addEventListener("click", options.onClick);
    return button;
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
    this.renderTransformEditorRows(transform, target, transformCount);
    this.applySphereInversionDormancy();
  }

  private renderTransformEditorRows(
    transform: Transform | null,
    target: EditTarget,
    transformCount: number,
  ): void {
    if (!transform || target === null) {
      this.transformEditor.replaceChildren();
      this.editor = null;
      return;
    }
    if (!this.editor || this.editor.target !== target) {
      this.buildEditor(transform, target, transformCount);
    } else {
      this.syncEditor(transform, transformCount);
    }
  }

  /** Refresh from authored geometry, never from the currently rendered cloud. */
  setFinalSwirlRadius(state: FinalSwirlRadiusState | null): void {
    this.finalSwirlRadiusState = state;
    this.syncSwirlRadiusControl();
  }

  /**
   * Create one collapsible editor group. The editor measured 786px
   * of the Transforms section's 1253px on a 393x727 phone — two and a half
   * screens for one selected transform, and nearly every pixel of it a live
   * slider a thumb has to cross to scroll past. Only one group is ever being
   * edited at a time, so they collapse into an exclusive sub-accordion under
   * one shared `name`.
   *
   * The 4D group was already exactly this shape; the other seven
   * join it. Sharing the `name` is also what folds 4D's bespoke
   * open-when-`w`-is-present rule into a single decision — under exclusivity
   * at most one group can win, so the choice has to be made in one place
   * ({@link buildEditor}) rather than per group.
   */
  private createEditorGroup(title: string, openGroup: string): HTMLElement {
    const group = this.doc.createElement("details");
    group.className = "editor-group";
    // setAttribute, not `.name`: the property reached lib.dom later than the
    // attribute reached browsers, and only the attribute drives exclusivity.
    group.setAttribute("name", EDITOR_GROUP_NAME);
    group.open = title === openGroup;

    const summary = this.doc.createElement("summary");
    summary.className = "editor-group-title";
    summary.textContent = title;
    group.appendChild(summary);

    // Only opens are recorded. The exclusive accordion closes the outgoing
    // group in the same turn, and reacting to that close would race the
    // incoming group's own toggle for the last word.
    group.addEventListener("toggle", () => {
      if (group.open) this.editorOpenGroup = title;
    });
    return group;
  }

  /** Add optional teaching without making it part of a control's automatic
   * description. Unnamed native details stay independent of both accordions. */
  private appendPanelExplainer(
    host: HTMLElement,
    summaryText: string,
    bodyText: string,
  ): void {
    const details = this.doc.createElement("details");
    details.className = "panel-explainer";
    const summary = this.doc.createElement("summary");
    summary.textContent = summaryText;
    const body = this.doc.createElement("p");
    body.textContent = bodyText;
    details.append(summary, body);
    host.appendChild(details);
  }

  private buildEditor(
    transform: Transform,
    target: number | "final",
    transformCount: number,
  ): void {
    this.transformEditor.replaceChildren();

    // The final transform omits Weight, Shape, Color, Finish and Pattern (see
    // below), so a remembered choice of any would build an editor with
    // nothing open at all.
    const remembered =
      target === "final" &&
      (this.editorOpenGroup === "Weight" ||
        this.editorOpenGroup === "Shape" ||
        this.editorOpenGroup === "Color" ||
        this.editorOpenGroup === "Finish" ||
        this.editorOpenGroup === "Pattern")
        ? null
        : this.editorOpenGroup;
    // Resolved per build and deliberately NOT written back to
    // `editorOpenGroup`: leaving the field null until a real user toggle keeps
    // the 4D group's rule alive for every 4D transform selected before then,
    // not just the first one the session happens to build.
    const openGroup =
      remembered ??
      (transform.emitter !== undefined
        ? "Shape"
        : transform.w !== undefined
          ? "4D"
          : DEFAULT_EDITOR_GROUP);

    const heading = this.doc.createElement("h3");
    heading.className = "editor-title";
    heading.textContent =
      target === "final" ? "Final Transform" : `Edit Transform ${target + 1}`;
    this.transformEditor.appendChild(heading);

    const geometry = {
      position: clone3(transform.position),
      rotation: clone3(transform.rotation),
      scale: clone3(transform.scale),
      shear: clone3(transform.shear ?? [0, 0, 0]),
      weight: transform.weight ?? 1,
      w: cloneW(transform.w),
      // Copied RAW, unresolved: `undefined` here is the transform's real
      // state — "authors none, so the renderers derive it" — and keeping it
      // that way is what lets an unrelated edit round-trip a map without
      // materializing either key. The rows resolve for DISPLAY only; see
      // buildColorControls.
      colorIndex: transform.colorIndex,
      colorSpeed: transform.colorSpeed,
      opacity: transform.opacity,
      // Raw presence like the color pair, but CLONED: the finish rows edit
      // this object in place, and the document's own must stay untouched
      // until the edit is emitted through the handler.
      finish: cloneFinish(transform.finish),
      // The pattern's own clone — see {@link cloneSurfacePattern}.
      surfacePattern: cloneSurfacePattern(transform.surfacePattern),
      // The optics' own clone — see {@link cloneSurfaceOptics}. Same raw
      // presence discipline: the rows edit this object in place and the
      // document's own stays untouched until the edit is emitted.
      optics: cloneSurfaceOptics(transform.optics),
      // The per-transform POST-AFFINE (flam3's post=): cloned deep and
      // RAW-presence like the color pair, so an imported post SURVIVES an
      // editing session — every emitted edit carries it back — while a map
      // that authors none emits geometry with no `post` key at all until a
      // Post row moves.
      post: transform.post
        ? { m: [...transform.post.m], t: clone3(transform.post.t) }
        : undefined,
    };
    const controls: Record<Channel, AxisControl[]> = {
      position: [],
      rotation: [],
      scale: [],
      shear: [],
    };
    let mirror: HTMLButtonElement[] = [];

    for (const channel of CHANNEL_ORDER) {
      const spec = CHANNELS[channel];
      const group = this.createEditorGroup(spec.title, openGroup);

      const axisLabels = spec.axisLabels ?? AXES;
      axisLabels.forEach((axisLabel, axis) => {
        const model = geometry[channel][axis];

        const row = this.doc.createElement("div");
        row.className = "editor-row";

        const name = this.doc.createElement("span");
        name.className = "axis";
        name.textContent = axisLabel;

        const slider = this.doc.createElement("input");
        slider.type = "range";
        slider.min = String(Math.min(spec.min, spec.toSlider(model)));
        slider.max = String(Math.max(spec.max, spec.toSlider(model)));
        slider.step = String(spec.step);
        slider.value = String(spec.toSlider(model));
        slider.setAttribute("aria-label", `${spec.title} ${axisLabel}`);

        const readout = this.doc.createElement("span");
        readout.className = "value";
        readout.textContent = spec.format(model);

        slider.addEventListener("input", () =>
          this.onAxisInput(channel, axis, Number(slider.value)),
        );

        row.append(name, slider, readout);
        const numeric = this.pairDynamicRange({
          slider,
          readout,
          min: Number(slider.min),
          max: Number(slider.max),
          step: spec.step,
          precision: spec.precision,
          formatValue: exactFormatter(
            spec.precision,
            spec.precision === EXACT_DEGREE_PRECISION ? 0 : 2,
          ),
          value: spec.toSlider(model),
          ariaLabel: `${spec.title} ${axisLabel}`,
          widenToDraft: spec.widen !== undefined,
          widenLimit: spec.widen?.limit,
          onNumberInput: (value) => this.onAxisInput(channel, axis, value),
        });
        group.appendChild(row);
        controls[channel].push({ slider, readout, numeric });
      });

      if (channel === "scale") {
        mirror = this.buildMirrorRow(
          group,
          AXES.map((axisLabel, axis) => ({
            label: axisLabel,
            ariaLabel: `Mirror Scale ${axisLabel}`,
            pressed: geometry.scale[axis] < 0,
            onToggle: () => this.onMirrorToggle(axis),
          })),
        );
      }

      this.transformEditor.appendChild(group);
    }

    // The selection weight is meaningless for a lens applied to every point, so
    // the final transform's editor omits it.
    const weightControl =
      target === "final"
        ? null
        : this.buildWeightControl(geometry.weight, openGroup);
    // A condensation shape belongs to the picked map, never the final lens.
    // Keep it beside Weight: Weight controls how often this map emits the
    // selected shape, while the ordinary TRS groups above pose it.
    const emitterGroup =
      target === "final"
        ? null
        : this.buildEmitterGroup(transform.emitter, target, openGroup);
    const emitterSelect = emitterGroup?.select ?? null;
    // Color sits directly below Weight and above Variations: the two
    // per-map structural-color fields belong beside the other whole-map
    // property the chaos game reads when it PICKS this map, not among the
    // geometry channels. The final transform has its own reading of the
    // pair (a plot-time recolor) — see buildColorControls.
    const colorControls = this.buildColorControls(
      target,
      transformCount,
      geometry.colorIndex,
      geometry.colorSpeed,
      geometry.opacity,
      openGroup,
    );
    // Finish sits directly below Color: the other whole-map property a
    // RENDERER reads off this map (the surface tracers shade a hit by the
    // slot that produced it), beside the two the chaos game reads when it
    // picks it, and above the per-variation warp parameters. Omitted for
    // the final transform — see FinalGeometry.
    const finishControls =
      target === "final"
        ? null
        : this.buildFinishControls(
            geometry.finish,
            geometry.surfacePattern,
            geometry.optics,
            openGroup,
          );
    // Pattern sits directly below Finish: the other per-map property a
    // RENDERER reads off this map (the surface tracers pattern a hit by the
    // slot that produced it, right where the albedo enters the shade chain),
    // and the group the Finish group's Material menu reaches down into.
    // Omitted for the final transform — see FinalGeometry.
    const patternControls =
      target === "final"
        ? null
        : this.buildPatternControls(geometry.surfacePattern, openGroup);
    const { list, picker } = this.buildVariationsGroup(openGroup, target);
    // Post sits directly below Variations: the pipeline order a step runs
    // (affine -> variations -> POST), and the group whose note depends on
    // whether the Variations above are empty.
    const postParts = postPartsOf(geometry.post);
    const postControls = this.buildPostGroup(postParts, openGroup);
    // Nothing to reset on a map that authors no post.
    postControls.reset.disabled = geometry.post === undefined;
    // Placed last (after Variations): a deliberate choice to leave the
    // existing layout for every ordinary (flat) transform undisturbed — this
    // is purely an opt-in extension appended at the end, always built (never
    // conditionally omitted) so add/remove/selection keep working uniformly
    // whether or not this transform (or system) is currently non-flat.
    const fourD = this.buildFourDGroup(transform, openGroup);

    this.editor = {
      target,
      geometry,
      finishTouched: false,
      patternTouched: false,
      opticsTouched: false,
      opacityTouched: false,
      postParts,
      postTouched: false,
      postEmitter: transform.emitter !== undefined,
      postControls,
      controls,
      mirror,
      weightControl,
      emitterSelect,
      emitterShapeEditor: emitterGroup?.editor ?? null,
      colorControls,
      finishControls,
      patternControls,
      variations: (transform.variations ?? []).map((v) => ({ ...v })),
      variationControls: [],
      swirlRadius: null,
      variationList: list,
      variationPicker: picker,
      fourD,
    };
    this.renderVariationRows();
    this.refreshAddOptions();
    // The rows were built from the working copy already; this applies the
    // head-only disclosure and the family-none enablement, which need
    // `this.editor` to exist.
    this.applyMaterialDisclosure();
  }

  /** Build a Scale group's "Mirror" row of aria-pressed toggle buttons —
   * pressed means the corresponding scale component is negative (a
   * reflection). Shared by the 3D Scale group's X/Y/Z toggles and the 4D
   * group's single Scale W toggle. The scale sliders carry pure magnitude,
   * so these toggles are the editor's only way to create or clear a
   * mirror. */
  private buildMirrorRow(
    group: HTMLElement,
    toggles: MirrorToggleSpec[],
  ): HTMLButtonElement[] {
    const row = this.doc.createElement("div");
    row.className = "editor-row mirror-row";

    const name = this.doc.createElement("span");
    name.className = "axis";
    name.textContent = "Mirror";

    const buttons = toggles.map((spec) => {
      const button = this.doc.createElement("button");
      button.type = "button";
      button.className = "mirror-btn";
      button.textContent = spec.label;
      button.setAttribute("aria-label", spec.ariaLabel);
      button.title = "Reflect this axis (negative scale)";
      button.setAttribute("aria-pressed", String(spec.pressed));
      button.addEventListener("click", spec.onToggle);
      return button;
    });

    row.append(name, ...buttons);
    group.appendChild(row);
    return buttons;
  }

  /** Build the single-value weight control in its own group below the axes. */
  private buildWeightControl(weight: number, openGroup: string): AxisControl {
    const group = this.createEditorGroup("Weight", openGroup);

    const row = this.doc.createElement("div");
    row.className = "editor-row";

    const name = this.doc.createElement("span");
    name.className = "axis";
    name.textContent = "×";

    const slider = this.doc.createElement("input");
    slider.type = "range";
    slider.min = String(weightToSlider(WEIGHT_MIN));
    slider.max = String(weightToSlider(weightSpan(weight).max));
    slider.step = "0.01";
    slider.value = String(weightToSlider(weight));
    slider.setAttribute("aria-label", "Weight");

    const readout = this.doc.createElement("span");
    readout.className = "value";
    readout.textContent = weight.toFixed(2);

    slider.addEventListener("input", () =>
      this.onWeightInput(Number(slider.value)),
    );

    row.append(name, slider, readout);
    const numeric = this.pairDynamicRange({
      slider,
      readout,
      // Weight 0 is a meaningful imported/authored inactive transform even
      // though the logarithmic range itself bottoms out at WEIGHT_MIN.
      ...weightSpan(weight),
      step: 0.01,
      precision: EXACT_LINEAR_PRECISION,
      formatValue: exactFormatter(EXACT_LINEAR_PRECISION, 2),
      // WEIGHT_MAX is a convenience span, not the domain: persist.ts
      // accepts up to 10000, and flam3 genomes author weights above 20.
      widenToDraft: true,
      value: weight,
      ariaLabel: "Weight",
      adapter: {
        rangeToNumber: sliderToWeight,
        numberToRange: weightToSlider,
      },
      onNumberInput: (value) => this.onWeightValueInput(value),
    });
    group.appendChild(row);
    this.transformEditor.appendChild(group);

    return { slider, readout, numeric };
  }

  /** Keep the role-aware flat composer synchronized to one document shape. */
  private syncAuthoredShapeEditor(
    host: HTMLElement,
    shape: ShapeSpec | undefined,
    choice: string,
    role: ShapeComposerRole,
    onCommit: (shape: ShapeSpec) => void,
  ): void {
    const key = `${role}:${choice}:${shape ? JSON.stringify(shape) : ""}`;
    if (host.dataset.shapeKey === key) return;
    host.dataset.shapeKey = key;
    host.replaceChildren();

    if (!shape || (choice !== "custom" && choice !== "authored")) {
      host.classList.add("hidden");
      return;
    }
    host.classList.remove("hidden");

    const status = authoredShapeComposerStatus(shape, role);
    const capability = this.doc.createElement("p");
    capability.className =
      "flame-note-info shape-authored-note shape-capability-note";
    capability.setAttribute("role", "status");
    if (role === "emitter") {
      if (
        !status.capabilities.modes.emitter.eligible &&
        status.capabilities.modes.trap.eligible
      ) {
        capability.textContent =
          "Surface can use this shape; other renderers use the transform normally.";
      } else if (
        status.capabilities.modes.emitter.eligible &&
        status.capabilities.modes.trap.eligible
      ) {
        capability.textContent = "Available as an emitter and a Surface shape.";
      } else if (status.capabilities.modes.emitter.eligible) {
        capability.textContent = `Surface unavailable: ${status.capabilities.modes.trap.reason ?? status.message}`;
      } else {
        capability.textContent = `This remains an ordinary transform. Surface unavailable: ${status.capabilities.modes.trap.reason ?? status.capabilities.modes.emitter.reason ?? status.message}`;
      }
    } else if (status.capabilities.modes.trap.eligible) {
      capability.textContent = status.capabilities.modes.emitter.eligible
        ? "Available here and as an emitter."
        : `Available here; no emitter sampler. ${status.capabilities.modes.emitter.reason ?? ""}`;
    } else {
      capability.textContent = status.capabilities.modes.emitter.eligible
        ? `Unavailable here: ${status.capabilities.modes.trap.reason ?? status.message} Available as an emitter.`
        : `Unavailable here: ${status.capabilities.modes.trap.reason ?? status.message} No emitter sampler.`;
    }
    host.appendChild(capability);

    if (status.status === "opaque" || choice === "authored") {
      const note = this.doc.createElement("p");
      note.className = "flame-note-info shape-authored-note";
      note.textContent = `${status.message} The imported shape is preserved; choose Custom shape to replace it.`;
      host.appendChild(note);
      return;
    }
    const draft: AuthoredShapeComposerDraft = status.draft;

    const timing = this.doc.createElement("p");
    timing.className = "flame-hint shape-editor-timing";
    timing.textContent = "Shape edits apply once after release.";
    host.appendChild(timing);

    const composerValidation = this.doc.createElement("p");
    composerValidation.className = "shape-validation hidden";
    composerValidation.setAttribute("role", "status");
    host.appendChild(composerValidation);

    const commitDraft = (next: AuthoredShapeComposerDraft): void => {
      const message = authoredShapeComposerValidation(next, role);
      composerValidation.classList.toggle("hidden", message === null);
      composerValidation.textContent = message ?? "";
      if (message !== null) return;
      onCommit(authoredShapeComposerFromDraft(next, role));
    };

    draft.parts.forEach((part, index) => {
      const card = this.doc.createElement("section");
      card.className = "shape-part-card";
      card.setAttribute("role", "group");
      card.setAttribute("aria-label", `Shape part ${index + 1}`);

      const header = this.doc.createElement("div");
      header.className = "shape-part-header";
      const title = this.doc.createElement("span");
      title.className = "shape-part-title";
      title.textContent = `Part ${index + 1}`;
      const partActions = this.doc.createElement("span");
      partActions.className = "shape-part-actions";

      const addAction = (
        label: string,
        text: string,
        disabled: boolean,
        action: () => AuthoredShapeComposerDraft,
      ): void => {
        const button = this.doc.createElement("button");
        button.type = "button";
        button.className = "btn btn-ghost shape-action-btn";
        button.textContent = text;
        button.setAttribute("aria-label", label);
        button.disabled = disabled;
        button.addEventListener("click", () => commitDraft(action()));
        partActions.appendChild(button);
      };
      addAction(`Move shape part ${index + 1} up`, "↑", index === 0, () =>
        reorderAuthoredShapePart(draft, index, index - 1),
      );
      addAction(
        `Move shape part ${index + 1} down`,
        "↓",
        index === draft.parts.length - 1,
        () => reorderAuthoredShapePart(draft, index, index + 1),
      );
      addAction(
        `Remove shape part ${index + 1}`,
        "Remove",
        draft.parts.length === 1,
        () => removeAuthoredShapePart(draft, index),
      );
      header.append(title, partActions);
      card.appendChild(header);

      if (index === 0) {
        const operation = this.doc.createElement("p");
        operation.className = "flame-hint shape-part-operation";
        operation.textContent = "Base part · Union";
        card.appendChild(operation);
      } else {
        const combineLabel = this.doc.createElement("label");
        combineLabel.className = "select-label shape-combine-label";
        combineLabel.append("Combine");
        const combine = this.doc.createElement("select");
        combine.setAttribute("aria-label", `Shape part ${index + 1} operation`);
        const operations: readonly (readonly [
          "union" | "intersect",
          string,
        ])[] =
          role === "emitter"
            ? [["union", "Union"]]
            : [
                ["union", "Union"],
                ["intersect", "Intersect"],
              ];
        for (const [value, label] of operations) {
          const option = this.doc.createElement("option");
          option.value = value;
          option.textContent = label;
          combine.appendChild(option);
        }
        combine.value = part.combine;
        combine.addEventListener("change", () => {
          const value = combine.value;
          if (value !== "union" && value !== "intersect") return;
          commitDraft({
            parts: draft.parts.map((candidate, partIndex) =>
              partIndex === index
                ? { ...candidate, combine: value }
                : candidate,
            ),
          });
        });
        combineLabel.appendChild(combine);
        card.appendChild(combineLabel);
      }

      const partEditor = this.doc.createElement("div");
      partEditor.className = "shape-part-editor";
      card.appendChild(partEditor);
      this.syncAuthoredShapePartEditor(
        partEditor,
        authoredShapeFromDraft(part),
        (nextShape) => {
          const replacement = authoredShapeDraft(nextShape);
          if (!replacement) return;
          commitDraft({
            parts: draft.parts.map((candidate, partIndex) =>
              partIndex === index
                ? { ...replacement, combine: candidate.combine }
                : candidate,
            ),
          });
        },
      );
      host.appendChild(card);
    });

    const composerActions = this.doc.createElement("div");
    composerActions.className = "shape-composer-actions";
    const add = this.doc.createElement("button");
    add.type = "button";
    add.className = "btn btn-ghost shape-action-btn";
    add.textContent = `+ Add part (${draft.parts.length}/${MAX_SHAPE_PARTS})`;
    add.setAttribute("aria-label", "Add shape part");
    add.disabled = draft.parts.length >= MAX_SHAPE_PARTS;
    add.addEventListener("click", () =>
      commitDraft(addAuthoredShapePart(draft)),
    );
    composerActions.appendChild(add);
    host.appendChild(composerActions);
  }

  /** Render one analytic part inside a composer card. */
  private syncAuthoredShapePartEditor(
    host: HTMLElement,
    shape: ShapeSpec,
    onCommit: (shape: ShapeSpec) => void,
  ): void {
    const initialDraft = authoredShapeDraft(shape);
    if (!initialDraft) return;
    const draft: AuthoredShapeDraft = initialDraft;

    const kindLabel = this.doc.createElement("label");
    kindLabel.className = "select-label shape-kind-label";
    kindLabel.append("Primitive");
    const kindSelect = this.doc.createElement("select");
    kindSelect.setAttribute("aria-label", "Shape part primitive kind");
    for (const kind of AUTHORED_SHAPE_KINDS) {
      const option = this.doc.createElement("option");
      option.value = kind;
      option.textContent = AUTHORED_SHAPE_LABELS[kind];
      kindSelect.appendChild(option);
    }
    kindSelect.value = draft.primitive.kind;
    kindSelect.addEventListener("change", () => {
      const kind = kindSelect.value as AuthoredShapeKind;
      if (!AUTHORED_SHAPE_KINDS.includes(kind)) return;
      const replacement = authoredShapeDraft(defaultAuthoredShape(kind));
      if (!replacement) return;
      replacement.offset = [...draft.offset];
      replacement.rotate = [...draft.rotate];
      replacement.scale = draft.scale;
      const next = authoredShapeFromDraft(replacement);
      // Update the local widget first. The real app callback synchronously
      // refreshes from document state; letting an after-callback local write
      // win could resurrect the editor beneath a catalog-classified select.
      host.replaceChildren();
      this.syncAuthoredShapePartEditor(host, next, onCommit);
      onCommit(next);
    });
    kindLabel.appendChild(kindSelect);
    host.appendChild(kindLabel);

    const validation = this.doc.createElement("p");
    validation.className = "shape-validation hidden";
    validation.setAttribute("role", "status");

    type RangeBinding = AxisControl & { input(value: number): void };
    const addHeading = (text: string): void => {
      const heading = this.doc.createElement("div");
      heading.className = "shape-editor-heading";
      heading.textContent = text;
      host.appendChild(heading);
    };
    const addRange = (options: {
      label: string;
      aria: string;
      min: number;
      max: number;
      step: number;
      value: number;
      format?: (value: number) => string;
      write: (value: number) => void;
    }): RangeBinding => {
      const row = this.doc.createElement("div");
      row.className = "editor-row shape-parameter-row";
      const name = this.doc.createElement("span");
      name.className = "axis";
      name.textContent = options.label;
      const slider = this.doc.createElement("input");
      slider.type = "range";
      // Imported analytic specs remain editable even when an old/future
      // author chose a value beyond today's convenience span. Expand the
      // range to the document instead of letting the browser clamp its thumb
      // and making the first interaction jump to unrelated geometry.
      slider.min = String(Math.min(options.min, options.value));
      slider.max = String(Math.max(options.max, options.value));
      slider.step = String(options.step);
      slider.value = String(options.value);
      slider.setAttribute("aria-label", options.aria);
      const readout = this.doc.createElement("span");
      readout.className = "value";
      const format = options.format ?? ((value: number) => value.toFixed(2));
      readout.textContent = format(options.value);
      slider.addEventListener("input", () => {
        const value = Number(slider.value);
        options.write(value);
        readout.textContent = format(value);
        syncCoupledDomains();
        refreshValidation();
      });
      slider.addEventListener("change", () => {
        if (authoredShapeValidation(draft) === null) {
          onCommit(authoredShapeFromDraft(draft));
        }
      });
      row.append(name, slider, readout);
      host.appendChild(row);
      const numeric = this.pairDynamicRange({
        slider,
        readout,
        min: Number(slider.min),
        max: Number(slider.max),
        step: options.step,
        value: options.value,
        ariaLabel: options.aria,
        onNumberInput: (value) => {
          options.write(value);
          readout.textContent = format(value);
          syncCoupledDomains();
          refreshValidation();
        },
        onNumberCommit: () => {
          if (authoredShapeValidation(draft) === null) {
            onCommit(authoredShapeFromDraft(draft));
          }
        },
      });
      const input = (value: number): void => {
        slider.value = String(value);
        readout.textContent = format(value);
        numeric.setValue(value);
      };
      return { slider, readout, numeric, input };
    };

    const ranges = new Map<string, RangeBinding>();
    const remember = (key: string, binding: RangeBinding): void => {
      ranges.set(key, binding);
    };

    addHeading("Primitive parameters");
    switch (draft.primitive.kind) {
      case "sphere":
        remember(
          "radius",
          addRange({
            label: "Radius",
            aria: "Shape sphere radius",
            min: 0.01,
            max: 3,
            step: 0.01,
            value: draft.primitive.radius,
            write: (value) => {
              if (draft.primitive.kind === "sphere")
                draft.primitive.radius = value;
            },
          }),
        );
        break;
      case "box":
        (["X", "Y", "Z"] as const).forEach((axis, index) =>
          remember(
            `half${String(index)}`,
            addRange({
              label: `Half ${axis}`,
              aria: `Shape box half ${axis}`,
              min: 0.01,
              max: 3,
              step: 0.01,
              value:
                draft.primitive.kind === "box"
                  ? draft.primitive.half[index]
                  : 1,
              write: (value) => {
                if (draft.primitive.kind === "box")
                  draft.primitive.half[index] = value;
              },
            }),
          ),
        );
        break;
      case "torus":
        remember(
          "major",
          addRange({
            label: "Major",
            aria: "Shape torus major radius",
            min: 0.01,
            max: 3,
            step: 0.01,
            value: draft.primitive.major,
            write: (value) => {
              if (draft.primitive.kind === "torus")
                draft.primitive.major = value;
            },
          }),
        );
        remember(
          "minor",
          addRange({
            label: "Minor",
            aria: "Shape torus minor radius",
            min: 0.01,
            max: draft.primitive.major,
            step: 0.01,
            value: draft.primitive.minor,
            write: (value) => {
              if (draft.primitive.kind === "torus")
                draft.primitive.minor = value;
            },
          }),
        );
        break;
      case "capsule":
        for (const endpoint of ["a", "b"] as const) {
          (["X", "Y", "Z"] as const).forEach((axis, index) =>
            remember(
              `${endpoint}${String(index)}`,
              addRange({
                label: `${endpoint.toUpperCase()} ${axis}`,
                aria: `Shape capsule ${endpoint.toUpperCase()} ${axis}`,
                min: -3,
                max: 3,
                step: 0.05,
                value:
                  draft.primitive.kind === "capsule"
                    ? draft.primitive[endpoint][index]
                    : 0,
                write: (value) => {
                  if (draft.primitive.kind === "capsule") {
                    draft.primitive[endpoint][index] = value;
                  }
                },
              }),
            ),
          );
        }
        remember(
          "radius",
          addRange({
            label: "Radius",
            aria: "Shape capsule radius",
            min: 0.01,
            max: 3,
            step: 0.01,
            value: draft.primitive.radius,
            write: (value) => {
              if (draft.primitive.kind === "capsule")
                draft.primitive.radius = value;
            },
          }),
        );
        break;
      case "gear":
        remember(
          "teeth",
          addRange({
            label: "Teeth",
            aria: "Shape gear teeth",
            min: 3,
            max: 64,
            step: 1,
            value: draft.primitive.teeth,
            format: (value) => String(Math.round(value)),
            write: (value) => {
              if (draft.primitive.kind === "gear")
                draft.primitive.teeth = Math.round(value);
            },
          }),
        );
        remember(
          "radius",
          addRange({
            label: "Body",
            aria: "Shape gear body radius",
            min: 0.05,
            max: 3,
            step: 0.01,
            value: draft.primitive.radius,
            write: (value) => {
              if (draft.primitive.kind === "gear")
                draft.primitive.radius = value;
            },
          }),
        );
        remember(
          "toothRadial",
          addRange({
            label: "Tooth R",
            aria: "Shape gear radial tooth half size",
            min: 0.01,
            max: 1,
            step: 0.01,
            value: draft.primitive.tooth[0],
            write: (value) => {
              if (draft.primitive.kind === "gear")
                draft.primitive.tooth[0] = value;
            },
          }),
        );
        remember(
          "toothTangential",
          addRange({
            label: "Tooth T",
            aria: "Shape gear tangential tooth half size",
            min: 0.001,
            max:
              draft.primitive.radius *
              Math.sin(Math.PI / draft.primitive.teeth),
            step: 0.001,
            value: draft.primitive.tooth[1],
            format: (value) => value.toFixed(3),
            write: (value) => {
              if (draft.primitive.kind === "gear")
                draft.primitive.tooth[1] = value;
            },
          }),
        );
        remember(
          "hole",
          addRange({
            label: "Hole",
            aria: "Shape gear hole radius",
            min: 0,
            max: Math.max(0, draft.primitive.radius - 0.01),
            step: 0.01,
            value: draft.primitive.hole,
            write: (value) => {
              if (draft.primitive.kind === "gear") draft.primitive.hole = value;
            },
          }),
        );
        remember(
          "halfHeight",
          addRange({
            label: "Half Z",
            aria: "Shape gear half height",
            min: 0.01,
            max: 2,
            step: 0.01,
            value: draft.primitive.halfHeight,
            write: (value) => {
              if (draft.primitive.kind === "gear")
                draft.primitive.halfHeight = value;
            },
          }),
        );
        break;
    }

    addHeading("Part pose");
    (["X", "Y", "Z"] as const).forEach((axis, index) =>
      remember(
        `offset${String(index)}`,
        addRange({
          label: `Offset ${axis}`,
          aria: `Shape part offset ${axis}`,
          min: -3,
          max: 3,
          step: 0.05,
          value: draft.offset[index],
          write: (value) => {
            draft.offset[index] = value;
          },
        }),
      ),
    );
    (["X", "Y", "Z"] as const).forEach((axis, index) =>
      remember(
        `rotate${String(index)}`,
        addRange({
          label: `Rotate ${axis}`,
          aria: `Shape part rotation ${axis}`,
          min: -180,
          max: 180,
          step: 1,
          value: (draft.rotate[index] * 180) / Math.PI,
          format: (value) => `${Math.round(value)}°`,
          write: (value) => {
            draft.rotate[index] = (value * Math.PI) / 180;
          },
        }),
      ),
    );
    remember(
      "scale",
      addRange({
        label: "Scale",
        aria: "Shape part scale",
        min: 0.1,
        max: 3,
        step: 0.05,
        value: draft.scale,
        format: (value) => `${value.toFixed(2)}×`,
        write: (value) => {
          draft.scale = value;
        },
      }),
    );

    function syncCoupledDomains(): void {
      if (draft.primitive.kind === "torus") {
        const minor = ranges.get("minor");
        if (minor) {
          minor.slider.max = String(draft.primitive.major);
          minor.numeric.setBounds({
            min: Number(minor.slider.min),
            max: draft.primitive.major,
            step: Number(minor.slider.step),
          });
          if (draft.primitive.minor > draft.primitive.major) {
            draft.primitive.minor = draft.primitive.major;
            minor.input(draft.primitive.minor);
          }
        }
      }
      if (draft.primitive.kind === "gear") {
        const tangential = ranges.get("toothTangential");
        const limit =
          draft.primitive.radius * Math.sin(Math.PI / draft.primitive.teeth);
        if (tangential) {
          tangential.slider.max = String(limit);
          tangential.numeric.setBounds({
            min: Number(tangential.slider.min),
            max: limit,
            step: Number(tangential.slider.step),
          });
          if (draft.primitive.tooth[1] > limit) {
            draft.primitive.tooth[1] = limit;
            tangential.input(limit);
          }
        }
        const hole = ranges.get("hole");
        const holeMax = Math.max(0, draft.primitive.radius - 0.01);
        if (hole) {
          hole.slider.max = String(holeMax);
          hole.numeric.setBounds({
            min: Number(hole.slider.min),
            max: holeMax,
            step: Number(hole.slider.step),
          });
          if (draft.primitive.hole > holeMax) {
            draft.primitive.hole = holeMax;
            hole.input(holeMax);
          }
        }
      }
    }

    function refreshValidation(): void {
      const message = authoredShapeValidation(draft);
      validation.classList.toggle("hidden", message === null);
      validation.textContent = message ?? "";
    }

    syncCoupledDomains();
    refreshValidation();
    host.appendChild(validation);
  }

  /** Build the selected map's condensation-shape picker. Choosing a shape
   * turns this map into a fixed-shape emitter; the existing TRS controls pose
   * it and Weight controls its selection probability. */
  private buildEmitterGroup(
    emitter: ShapeSpec | undefined,
    target: number,
    openGroup: string,
  ): { select: HTMLSelectElement; editor: HTMLElement } {
    const group = this.createEditorGroup("Shape", openGroup);

    const hint = this.doc.createElement("p");
    hint.className = "flame-hint";
    hint.id = "transformEmitterShapeCatalogHint";
    hint.textContent =
      "Position, Rotation, and Scale place the emitter; Weight sets how often it appears.";

    const label = this.doc.createElement("label");
    label.className = "select-label";
    label.textContent = "Emitter shape";

    const select = this.doc.createElement("select");
    select.setAttribute("aria-label", "Emitter shape");
    select.setAttribute(
      "aria-describedby",
      "transformTimingHint transformEmitterShapeCatalogHint",
    );
    const choices: readonly (readonly [EmitterSelectValue, string])[] = [
      ["", "None (ordinary transform)"],
      ...BUNDLED_EMITTER_SHAPES.map(
        (entry) => [entry.kind, bundledShapeOptionLabel(entry)] as const,
      ),
      ["custom", "Custom shape…"],
      ["authored", "Authored shape"],
    ];
    for (const [value, text] of choices) {
      const option = this.doc.createElement("option");
      option.value = value;
      option.textContent = text;
      if (value === "authored") option.hidden = true;
      select.appendChild(option);
    }
    select.value = emitterSelectValue(emitter);
    select.addEventListener("change", () => {
      const value = select.value;
      if (!value) {
        this.handlers?.onTransformEmitter(target, null);
        return;
      }
      if (value === "authored") return;
      if (value === "custom") {
        this.handlers?.onTransformEmitter(target, "custom");
        return;
      }
      const entry = bundledShapeEntry(value);
      if (entry?.emitter) {
        this.handlers?.onTransformEmitter(target, entry.kind);
      }
    });

    const editor = this.doc.createElement("div");
    editor.className = "shape-primitive-editor hidden";
    label.appendChild(select);
    group.appendChild(hint);
    this.appendPanelExplainer(
      group,
      "How emitter shapes work",
      `The transform stamps ${BUNDLED_EMITTER_SHAPES.map((entry) => entry.label).join(", ")}, or a Custom shape, whenever it is picked. Surface Shape trap uses the same library for a different purpose.`,
    );
    group.append(label, editor);
    this.transformEditor.appendChild(group);
    this.syncAuthoredShapeEditor(
      editor,
      emitter,
      emitterSelectValue(emitter),
      "emitter",
      (shape) => this.handlers?.onTransformEmitterShape(target, shape),
    );
    return { select, editor };
  }

  /**
   * Build the "Color" group: the two per-map structural-color
   * fields — the palette slot this map pulls the color coordinate toward
   * (`Transform.colorIndex`, flam3's per-xform `color`) and how far each pick
   * moves it (`Transform.colorSpeed`, flam3's `color_speed`). Both the flame
   * and the solid render walk that coordinate when a gradient palette is
   * active (`flame.ts` / `voxel.ts` and their 4D twins); the surface render
   * reads the same `colorIndex` slot too, under its orbit-trap "Palette"
   * color source, but `colorSpeed` never reaches it — the surface descends a
   * map rather than picking one, so it has nothing to walk with. A system
   * authored here colors identically in all three, wherever a gradient
   * palette applies.
   *
   * Both rows show the RESOLVED value, so the user reads what the renderer
   * actually uses rather than a blank: the authored number when there is one,
   * else the fallback the kernels themselves apply — `chaos-game.ts`'s
   * {@link derivedColorIndex} and {@link DEFAULT_COLOR_SPEED}, called here
   * rather than re-derived, so the editor cannot drift from the CPU oracle,
   * the WGSL kernels, `morph.ts` or `.flame` export. Displaying a value is
   * NOT authoring one: the transform keeps neither key until a slider
   * actually moves (see {@link emitGeometry}), because `types.ts` makes
   * absence load-bearing — it is what keeps existing saved scenes
   * byte-identical and keeps morph/mutate/persist on their documented absent
   * paths.
   *
   * Linear sliders, unlike the log-scaled weight above: both fields are
   * positions in `[0, 1]` — a slot on the gradient and a blend fraction — not
   * magnitudes spanning orders of magnitude. The `0.01` step matches the
   * two-decimal readouts exactly, so the thumb never sits somewhere the
   * number doesn't say.
   *
   * The final transform gets the same pair with its own reading: it is never
   * PICKED, so it never moves the orbit's coordinate, but it recolors each
   * point it plots (flam3's `<finalxform>` `color`/`color_speed`). Its rows
   * resolve through `chaos-game.ts`'s {@link resolveFinalColor} — absent is
   * speed 0, no recolor — and Surface never reads it (a lens is not a slot).
   *
   * A base map also gets an Opacity row (`Transform.opacity`, flam3's
   * per-xform `opacity`): how strongly the points this map plots are
   * deposited, through flam3's own curve (`chaos-game.ts`'s
   * resolvePlotWeight). It lives here because it is the same kind of thing
   * — how the map LOOKS, never where its points go — and, unlike
   * Index/Speed, it applies under every Flame or Solid color mode, not just
   * a gradient palette. Points reads it too, drawing that fraction of the
   * map's dots (`cloud-worker-core.ts`'s cullHiddenPoints). Absent displays
   * as 1.00.
   */
  private buildColorControls(
    target: number | "final",
    transformCount: number,
    colorIndex: number | undefined,
    colorSpeed: number | undefined,
    opacity: number | undefined,
    openGroup: string,
  ): ColorControls {
    const group = this.createEditorGroup("Color", openGroup);

    // The two fields do not share one reach. Index also steers a Surface
    // render, but only under its Palette (orbit-trap) color source —
    // `surface-slots.ts`'s `surfaceTrapIndices` reads the authored slot there
    // without walking it, since the surface descends a map rather than picking
    // one. Speed stays narrower: it only moves the coordinate in a Flame or
    // Solid render with a gradient palette active, the two that actually walk
    // it (`flame.ts`'s accumulateFlame and `voxel.ts`'s accumulateVoxels, plus
    // their 4D twins) — and nothing else on screen would say so. The group is
    // NOT hidden by render mode, though: it is document data that also arrives
    // by `.flame` import, so it stays visible and editable wherever the user
    // is, and a one-line note in the panel's existing hint idiom (the dim
    // `.flame-hint` paragraph index.html uses for the render-mode and 4D
    // notes) carries the caveat instead.
    const hint = this.doc.createElement("p");
    hint.className = "flame-hint";
    hint.id = "transformColorTimingHint";
    const mode = this.panelContext.renderMode;
    const isFinal = target === "final";
    hint.textContent =
      isFinal && (mode === "points" || mode === "surface")
        ? "Final color is used by Flame and Solid gradient palettes."
        : mode === "points"
          ? "Index recolors Points immediately and Opacity regenerates it; Speed is used by Flame and Solid."
          : mode === "surface"
            ? "Opacity fades this map's piece in an IFS Surface; Index recolors Palette; Speed is unused."
            : isFinal
              ? `Changes restart ${mode === "flame" ? "Flame" : "Solid"} when its gradient palette uses them.`
              : `Changes restart ${mode === "flame" ? "Flame" : "Solid"}; Index and Speed need a gradient palette.`;
    group.appendChild(hint);
    if (isFinal) {
      this.appendPanelExplainer(
        group,
        "How final color works",
        "The final transform recolors each point as it is plotted, without changing the orbit. Speed 0 keeps each point's own color; 1 paints every point at Index. Flame and Solid use it with a gradient palette.",
      );
    } else {
      this.appendPanelExplainer(
        group,
        "How transform color works",
        "Index sets this map's hue and palette position. Speed controls how far each Flame or Solid pick moves toward it. Opacity dims this map's own points; at 0 it still shapes the fractal but never shows. Surface uses Index and draws Opacity as see-through: 0.5 covers half of what is behind.",
      );
    }

    const absentFinal = resolveFinalColor(null);
    const derivedIndex = isFinal
      ? absentFinal.index
      : derivedColorIndex(target, transformCount);
    const index = this.buildColorRow(
      group,
      "Index",
      "Color index",
      isFinal
        ? "Palette slot the final transform pulls plotted colors toward."
        : "Palette slot this map pulls the color toward. Unset ⇒ spread evenly by map order.",
      colorIndex ?? derivedIndex,
      (value) => this.onColorIndexInput(value),
    );
    const speed = this.buildColorRow(
      group,
      "Speed",
      "Color speed",
      isFinal
        ? "How far plotted colors move toward Index: 0 keeps them (the default), 1 snaps to it."
        : "How far each pick moves the color toward this map's slot: 0 keeps the incoming color, 1 snaps to the slot.",
      colorSpeed ?? (isFinal ? absentFinal.speed : DEFAULT_COLOR_SPEED),
      (value) => this.onColorSpeedInput(value),
    );
    const opacityRow = isFinal
      ? null
      : this.buildColorRow(
          group,
          "Opacity",
          "Plot opacity",
          "How strongly this map's own points show; Points draws fewer. 0 hides them; the fractal keeps its shape.",
          opacity ?? 1,
          (value) => this.onOpacityInput(value),
        );

    this.transformEditor.appendChild(group);
    return { index, speed, opacity: opacityRow, derivedIndex };
  }

  /**
   * One row of the {@link buildColorControls} group — the same shape as the
   * per-axis rows and {@link buildWeightControl} (label, slider, live
   * readout), with two differences the Color rows need: a `title` tooltip
   * (each field's meaning is not guessable from a one-word label), and the
   * `color-row` class that widens the label column, which is sized for
   * single-letter axis names.
   *
   * Slider units ARE model units here (no `toSlider`/`fromSlider` pair like
   * the weight and 4D rows carry) — both fields are already the `[0, 1]`
   * numbers `Transform` stores.
   */
  private buildColorRow(
    group: HTMLElement,
    label: string,
    ariaLabel: string,
    title: string,
    initial: number,
    onInput: (value: number) => void,
  ): AxisControl {
    const row = this.doc.createElement("div");
    row.className = "editor-row color-row";

    const name = this.doc.createElement("span");
    name.className = "axis";
    name.textContent = label;

    const slider = this.doc.createElement("input");
    slider.type = "range";
    slider.min = "0";
    slider.max = "1";
    slider.step = "0.01";
    slider.value = String(initial);
    slider.setAttribute("aria-label", ariaLabel);
    slider.setAttribute("aria-describedby", "transformColorTimingHint");
    slider.title = title;

    const readout = this.doc.createElement("span");
    readout.className = "value";
    readout.textContent = initial.toFixed(2);

    slider.addEventListener("input", () => onInput(Number(slider.value)));

    row.append(name, slider, readout);
    const numeric = this.pairDynamicRange({
      slider,
      readout,
      min: 0,
      max: 1,
      step: 0.01,
      value: initial,
      ariaLabel,
      onNumberInput: onInput,
    });
    group.appendChild(row);
    return { slider, readout, numeric };
  }

  /**
   * Build the "Finish" group: a scope hint, the material starting-point
   * select, the named-bundle select, and one row per field of the
   * transform's optional surface finish (`types.ts`'s `SurfaceFinish`) —
   * the fold's authored lengths' construction
   * ({@link appendFoldRadiusRows}) one level up, on the transform rather
   * than a variation, because a finish is a property of the MAP's part of
   * the surface, not of a warp it applies.
   *
   * The same two rules keep "absent means classic BYTE-IDENTICALLY" true
   * through an editing session: a field is written into the document ONLY
   * once its own slider moves (opening the group, picking the transform, or
   * moving a neighbouring slider materializes nothing), and a slider dragged
   * back to its classic value REMOVES the field again — the whole `finish`
   * object with it once the last field goes. The bundle select is UI
   * vocabulary over the same six sliders: picking one sets all six through
   * the very same write rule, so "Classic" clears the finish outright and
   * every other bundle stores only the fields that differ from classic.
   *
   * The MATERIAL select sits above the bundles: a material starting point
   * (Wood/Marble/Strata, see {@link MATERIAL_PRESETS}) sets the six finish
   * sliders AND the pattern group below through the same per-field rule,
   * "None" clears both, and it reads back whichever starting point the
   * current finish+pattern IS — "Custom" (disabled, so it can be shown but
   * never chosen) when they are nobody's, exactly like the bundle select
   * one row down.
   *
   * The rows display the RESOLVED value while a field is absent (the classic
   * number `surface-finish.ts`'s resolver would use), exactly as the Color
   * rows display the derived palette slot — only the working copy is empty.
   */
  private buildFinishControls(
    finish: SurfaceFinish | undefined,
    pattern: SurfacePattern | undefined,
    optics: SurfaceOptics | undefined,
    openGroup: string,
  ): FinishControls {
    const group = this.createEditorGroup("Finish", openGroup);

    // The scope note, in the Color group's hint idiom: every other render
    // mode ignores a finish, while an applicable active Surface re-enters
    // once at the editor's settlement boundary.
    const hint = this.doc.createElement("p");
    hint.className = "flame-hint";
    hint.id = "transformFinishTimingHint";
    hint.textContent =
      this.panelContext.renderMode === "surface"
        ? "Changes restart Surface when this map is used."
        : "Used next time you enter an eligible Surface.";
    group.appendChild(hint);
    this.appendPanelExplainer(
      group,
      "How Finish works",
      "Material sets Finish and Pattern together; a bundle sets all six finish controls; Classic clears them. Metal keeps the transform tint, while Chrome stays neutral; bright surroundings make reflections easier to see. Glass transmits the scene behind the map; its rows tune tint and bend.",
    );

    // One stable adjacent applicability disclosure for every refusal class:
    // whole-document Surface refusal, a forward route's non-head map, or an
    // inactive IFS map. Hidden while the group is applicable.
    const note = this.doc.createElement("p");
    note.className = "flame-note-info finish-note hidden";
    note.id = FINISH_APPLICABILITY_NOTE_ID;
    group.appendChild(note);

    // The material select acts like a preset menu over the finish AND the
    // pattern group: a pick sets both, and it REFLECTS them — reading
    // "None" (the all-clear state, pickable to clear both) when nothing is
    // authored, a starting point's name when the current finish+pattern is
    // one, and the disabled "Custom" whenever the two are nobody's preset
    // (see materialPresetOf). The pattern family and the material preset
    // are deliberately DIFFERENT concepts: the preset ties a family to a
    // finish, and the two come apart the moment either side is retuned.
    const material = this.doc.createElement("select");
    material.className = "finish-material";
    material.setAttribute("aria-label", "Material");
    material.setAttribute("aria-describedby", `${hint.id} ${note.id}`);
    material.title =
      "Material starting points that set the finish and the pattern family together — the scene stores the numbers, never the name.";
    const materialNone = this.doc.createElement("option");
    materialNone.value = MATERIAL_NONE_ID;
    materialNone.textContent = "None";
    material.appendChild(materialNone);
    for (const preset of MATERIAL_PRESETS) {
      const option = this.doc.createElement("option");
      option.value = preset.id;
      option.textContent = preset.label;
      material.appendChild(option);
    }
    const materialCustom = this.doc.createElement("option");
    materialCustom.value = MATERIAL_CUSTOM_ID;
    materialCustom.textContent = "Custom";
    materialCustom.disabled = true;
    material.appendChild(materialCustom);
    material.addEventListener("change", () =>
      this.onMaterialChange(material.value),
    );
    group.appendChild(material);

    // The bundle select acts like the Presets menu over these six rows: a
    // pick sets them all. Unlike the variation-add menu it does NOT snap
    // back to a placeholder — it REFLECTS the rows, reading "Custom"
    // (disabled, so it can be shown but never chosen) whenever the six
    // values are nobody's bundle.
    const bundle = this.doc.createElement("select");
    bundle.className = "finish-bundle";
    bundle.setAttribute("aria-label", "Finish bundle");
    bundle.setAttribute("aria-describedby", `${hint.id} ${note.id}`);
    bundle.title =
      "Named starting points for the six controls below — the scene stores the numbers, never the name.";
    for (const entry of FINISH_BUNDLES) {
      const option = this.doc.createElement("option");
      option.value = entry.id;
      option.textContent = entry.label;
      bundle.appendChild(option);
    }
    const custom = this.doc.createElement("option");
    custom.value = FINISH_CUSTOM_ID;
    custom.textContent = "Custom";
    custom.disabled = true;
    bundle.appendChild(custom);
    bundle.addEventListener("change", () =>
      this.onFinishBundleChange(bundle.value),
    );
    group.appendChild(bundle);

    const resolved = resolveSurfaceFinish(finish);
    const rows = {} as Record<FinishKey, AxisControl>;
    for (const key of FINISH_FIELDS) {
      const range = FINISH_RANGES[key];
      const row = this.doc.createElement("div");
      row.className = "editor-row finish-row";

      const name = this.doc.createElement("span");
      name.className = "axis";
      name.textContent = FINISH_LABELS[key];

      const slider = this.doc.createElement("input");
      slider.type = "range";
      slider.min = String(range.min);
      slider.max = String(range.max);
      slider.step = String(range.step);
      slider.value = String(resolved[key]);
      slider.setAttribute(
        "aria-label",
        `Finish ${FINISH_LABELS[key].toLowerCase()}`,
      );
      slider.setAttribute("aria-describedby", `${hint.id} ${note.id}`);
      slider.title = FINISH_TITLES[key];

      const readout = this.doc.createElement("span");
      readout.className = "value";
      readout.textContent = formatFinishValue(key, resolved[key]);

      slider.addEventListener("input", () =>
        this.onFinishInput(key, Number(slider.value)),
      );

      row.append(name, slider, readout);
      const numeric = this.pairDynamicRange({
        slider,
        readout,
        min: range.min,
        max: range.max,
        step: range.step,
        value: resolved[key],
        ariaLabel: `Finish ${FINISH_LABELS[key].toLowerCase()}`,
        onNumberInput: (value) => this.onFinishInput(key, value),
      });
      group.appendChild(row);
      rows[key] = { slider, readout, numeric };
    }

    // The optics rows — the third material sibling's leaves under the
    // model selector a bundle (Glass) sets. Resolved display like the six
    // finish rows: the resolver's clamp is the value the transport reads,
    // so the readout never shows a number the renderer is not using.
    // Dormant until an optics model is authored (the pattern rows' own
    // family gate): the transport contract authoring story is "pick Glass,
    // then tune" — a distortion drag on a non-optics map would otherwise
    // silently OPT IN, so the rows stay disabled and the bundle selects
    // the model.
    const opticsResolved = resolveSurfaceOptics(optics, 1);
    const opticsRows = {} as Record<OpticsKey, AxisControl>;
    for (const key of OPTICS_FIELDS) {
      const range = OPTICS_RANGES[key];
      const value = opticsResolved
        ? key === "scale"
          ? opticsResolved.radius // derived radius 1, so radius IS the scale
          : key === "ior"
            ? opticsResolved.ior
            : opticsResolved.distortion
        : OPTICS_CLASSIC[key];
      const row = this.doc.createElement("div");
      row.className = "editor-row finish-row optics-row";

      const name = this.doc.createElement("span");
      name.className = "axis";
      name.textContent = OPTICS_LABELS[key];

      const slider = this.doc.createElement("input");
      slider.type = "range";
      slider.setAttribute("aria-label", `Optics ${OPTICS_LABELS[key]}`);
      slider.setAttribute("aria-describedby", `${hint.id} ${note.id}`);
      slider.title = OPTICS_TITLES[key];

      const readout = this.doc.createElement("span");
      readout.className = "value";
      readout.textContent = formatOpticsValue(key, value);

      slider.addEventListener("input", () => {
        const raw = Number(slider.value);
        this.onOpticsInput(
          key,
          key === "scale" ? opticsScaleFromSlider(raw) : raw,
        );
      });

      row.append(name, slider, readout);

      const numericOptions = {
        slider,
        readout,
        min: range.min,
        max: range.max,
        step: range.step,
        value,
        ariaLabel: `Optics ${OPTICS_LABELS[key]}`,
        onNumberInput: (numeric: number) => this.onOpticsInput(key, numeric),
      };
      let numeric: RangeNumberControl;
      if (key === "scale") {
        // The logarithmic position grid: the slider carries a POSITION
        // while the readout carries the MODEL value, the pattern scale
        // row's shape — an authored value that is not a grid point still
        // reads honestly, and snaps to the grid the moment the user drags.
        slider.min = "0";
        slider.max = String(OPTICS_SCALE_GRID.length - 1);
        slider.step = "1";
        slider.value = String(opticsScaleToSlider(value));
        numeric = this.pairDynamicRange({
          ...numericOptions,
          adapter: {
            rangeToNumber: opticsScaleFromSlider,
            numberToRange: opticsScaleToSlider,
          },
        });
      } else {
        slider.min = String(range.min);
        slider.max = String(range.max);
        slider.step = String(range.step);
        slider.value = String(value);
        numeric = this.pairDynamicRange(numericOptions);
      }
      group.appendChild(row);
      opticsRows[key] = { slider, readout, numeric };
    }

    // The optics restriction note — SCENE-DIRECTED, one honest sentence
    // beside the rows it qualifies (the panel-ia dormant-disclosure rule):
    // which side of the transmission boundary THIS document sits on, from
    // surfaceOpticsOutlook's document mirror, so a user authoring Glass on
    // an arbitrary system reads the boundary before entering Surface, not
    // after. KEYED TO THE PICK as well: an authored model on a non-resolving
    // scene reads the vacuous state directly, not only the scene-level
    // classic sentence. applyMaterialDisclosure keeps it current on every
    // refresh.
    const opticsNote = this.doc.createElement("p");
    opticsNote.className = "flame-note-info";
    opticsNote.id = "transformOpticsNote";
    opticsNote.textContent = opticsOutlookNoteText(
      this.surfaceOpticsOutlook,
      optics !== undefined,
    );
    group.appendChild(opticsNote);

    this.syncFinishBundleSelect(bundle, finish, optics);
    material.value =
      materialPresetOf(finish, pattern)?.id ?? MATERIAL_CUSTOM_ID;

    this.transformEditor.appendChild(group);
    return { group, material, bundle, rows, opticsRows, note, opticsNote };
  }

  /** Point the bundle select at whichever bundle the working copy IS, or at
   * the disabled "Custom" entry when it is nobody's. The optics model
   * participates in the match (see {@link finishBundleOf}). */
  private syncFinishBundleSelect(
    bundle: HTMLSelectElement,
    finish: SurfaceFinish | undefined,
    optics?: SurfaceOptics,
  ): void {
    bundle.value = finishBundleOf(finish, optics)?.id ?? FINISH_CUSTOM_ID;
  }

  /** Point the material select at whichever starting point the current
   * finish+pattern working copies ARE — "None" for the all-clear state,
   * a preset's id, or the disabled "Custom" when the pair is nobody's. */
  private syncMaterialSelect(): void {
    const editor = this.editor;
    if (!editor || !editor.finishControls) return;
    editor.finishControls.material.value =
      materialPresetOf(editor.geometry.finish, editor.geometry.surfacePattern)
        ?.id ?? MATERIAL_CUSTOM_ID;
  }

  /** Re-sync the Finish group's rows and selects to the working copy — the
   * finish counterpart to the Color rows' re-sync in {@link syncEditor}. */
  private syncFinishControls(): void {
    const editor = this.editor;
    if (!editor || !editor.finishControls) return;
    const { rows, opticsRows, bundle } = editor.finishControls;
    const resolved = resolveSurfaceFinish(editor.geometry.finish);
    for (const key of FINISH_FIELDS) {
      rows[key].numeric.setValue(resolved[key]);
      rows[key].readout.textContent = formatFinishValue(key, resolved[key]);
    }
    const opticsResolved = resolveSurfaceOptics(editor.geometry.optics, 1);
    for (const key of OPTICS_FIELDS) {
      const value = opticsResolved
        ? key === "scale"
          ? opticsResolved.radius // derived radius 1, so radius IS the scale
          : key === "ior"
            ? opticsResolved.ior
            : opticsResolved.distortion
        : OPTICS_CLASSIC[key];
      opticsRows[key].numeric.setValue(value);
      opticsRows[key].readout.textContent = formatOpticsValue(key, value);
    }
    this.syncFinishBundleSelect(
      bundle,
      editor.geometry.finish,
      editor.geometry.optics,
    );
    this.syncMaterialSelect();
    this.applyMaterialDisclosure();
  }

  /**
   * Apply material CONSUMER eligibility without changing authored state.
   * Three refusal classes, in precedence order: a document Surface cannot
   * render at all; a non-head map on a forward route that shades/patterns the
   * whole object from one head material; and a Weight-0 map an IFS descent
   * never visits. Each keeps its values visible, disables every input, and
   * exposes the exact reason through the stable adjacent note referenced by
   * aria-describedby. Pattern's axis/scale/strength remain additionally
   * disabled while its family is None when no refusal applies.
   */
  private applyMaterialDisclosure(): void {
    const editor = this.editor;
    if (!editor) return;
    const eligibility = this.surfaceEligibility;
    const fullyIneligible = eligibility.status === "ineligible";
    // The general Glass solid reads EVERY map's material (per-map media);
    // only a shaped preset grid shades the whole solid from the head map.
    const headOnly =
      routeShadesHeadOnly(eligibility.kind) &&
      eligibility.perMapMaterials !== true &&
      editor.target !== this.forwardHead;
    const inactiveIfs =
      (eligibility.kind === "ifs" || eligibility.kind === "ifs4") &&
      editor.geometry.weight <= 0;
    // A sphere-inversion block replaces the transform system as the
    // subject: every transform's material is kept but not read (the
    // ownership split, surface-eligibility.ts). The sphairahedron block is
    // the third subject — same ownership split, its own reason wording.
    const dormantUnderBlock =
      this.sphereInversionPresent ||
      this.sphairahedronPresent ||
      eligibility.kind === "sphereInversion" ||
      eligibility.kind === "sphereInversion4" ||
      eligibility.kind === "sphairahedron" ||
      eligibility.kind === "sphairahedron4";
    const refused =
      fullyIneligible || headOnly || inactiveIfs || dormantUnderBlock;
    const reason = (feature: "finish" | "pattern"): string => {
      if (
        this.sphairahedronPresent ||
        eligibility.kind === "sphairahedron" ||
        eligibility.kind === "sphairahedron4"
      ) {
        return `Sphairahedron replaces the transforms; this ${feature} stays authored, unread. Turn it off to edit.`;
      }
      if (dormantUnderBlock) {
        return `Sphere inversion replaces the transforms; this ${feature} stays authored, unread. Turn it off to edit.`;
      }
      if (fullyIneligible) {
        const detail = eligibility.note ?? "not marchable";
        const sentence = /[.!?]$/.test(detail) ? detail : `${detail}.`;
        return `Surface render unavailable: ${sentence} The ${feature} stays authored.`;
      }
      if (headOnly) {
        return eligibility.kind === "finiteSolid" ||
          eligibility.kind === "finiteSolid4"
          ? `Glass presets shade every cell with the first transform's ${feature}; a Glass solid from your own maps reads each map's.`
          : `Escape-time and Mandelbulb surfaces use the first active transform's ${feature}; this one needs an IFS surface.`;
      }
      if (inactiveIfs) {
        return `IFS surfaces do not read a transform while its Weight is 0. This ${feature} stays authored and applies when the map is active.`;
      }
      return "";
    };
    if (editor.finishControls) {
      const { group, material, bundle, rows, opticsRows, note, opticsNote } =
        editor.finishControls;
      material.disabled = refused;
      bundle.disabled = refused;
      for (const key of FINISH_FIELDS) rows[key].numeric.setDisabled(refused);
      // The optics rows carry one gate beyond the refusal classes: the
      // dormant-authored state (the pattern rows' hasFamily rule) — no
      // optics model on this map means the leaves have nothing to tune,
      // and the bundle is the visible way to opt in.
      const opticsAuthored = editor.geometry.optics !== undefined;
      for (const key of OPTICS_FIELDS) {
        opticsRows[key].numeric.setDisabled(refused || !opticsAuthored);
      }
      this.setReasonNote(note, reason("finish"));
      note.classList.toggle("hidden", !refused);
      group.classList.toggle("material-inert", refused);
      // The scene-directed transmission boundary, current as of the last
      // eligibility refresh (setSurfaceEligibility re-runs this on every
      // document edit, so the note cannot go stale behind a document) — and
      // keyed to the WORKING COPY's optics, so the moment the Glass bundle
      // materializes the model the note names this map's vacuous state on a
      // non-resolving scene (the same edit already re-runs this through
      // syncFinishControls; the reading stays one refresh behind a document
      // edit at worst, exactly as before).
      opticsNote.textContent = opticsOutlookNoteText(
        this.surfaceOpticsOutlook,
        editor.geometry.optics !== undefined,
      );
    }
    if (editor.patternControls) {
      const { group, family, axis, scale, strength, note } =
        editor.patternControls;
      const hasFamily = family.value !== PATTERN_FAMILY_NONE;
      family.disabled = refused;
      axis.disabled = refused || !hasFamily;
      scale.numeric.setDisabled(refused || !hasFamily);
      strength.numeric.setDisabled(refused || !hasFamily);
      this.setReasonNote(note, reason("pattern"));
      note.classList.toggle("hidden", !refused);
      group.classList.toggle("material-inert", refused);
    }
  }

  /**
   * The ONE write into the finish working copy — {@link appendFoldRadiusRows}'
   * `write` one level up: a value on the field's classic number (within half
   * a slider step, see {@link finishFieldIsClassic}) DELETES the field, and
   * deleting the last field drops the whole object, so a finish explored and
   * returned from leaves the transform exactly as it found it. Any other
   * value materializes the field (and the object, if this is its first).
   * Marks the group touched either way — see EditorState.finishTouched for
   * why a removal has to be emitted rather than merely omitted.
   */
  private writeFinishField(key: FinishKey, value: number): void {
    const editor = this.editor;
    if (!editor) return;
    editor.finishTouched = true;
    if (finishFieldIsClassic(key, value)) {
      const finish = editor.geometry.finish;
      if (!finish) return;
      delete finish[key];
      if (Object.keys(finish).length === 0) editor.geometry.finish = undefined;
    } else {
      (editor.geometry.finish ??= {})[key] = value;
    }
  }

  /** One finish slider moved: write exactly its field, refresh its readout
   * and the bundle and material selects (the six — and the pattern beside
   * them — may now be, or no longer be, a bundle or a starting point),
   * and emit. */
  private onFinishInput(key: FinishKey, value: number): void {
    const editor = this.editor;
    if (!editor || !editor.finishControls) return;
    this.writeFinishField(key, value);
    editor.finishControls.rows[key].readout.textContent = formatFinishValue(
      key,
      value,
    );
    this.syncFinishBundleSelect(
      editor.finishControls.bundle,
      editor.geometry.finish,
      editor.geometry.optics,
    );
    this.syncMaterialSelect();
    this.emitGeometry();
  }

  /**
   * The ONE write into the optics working copy — {@link writeFinishField}'s
   * twin on the third material sibling: a value on the field's classic
   * number ({@link opticsFieldIsClassic}) DELETES the field. The model is
   * the object's spine, never a leaf — a pure `{model: "dielectric"}` is
   * the qualified Glass default and stays — so the object itself drops
   * only through the bundle rule (a non-glass pick clears it), not
   * through a leaf returning to classic. Any other value materializes the
   * field — and the object, whose required `model` spine takes the only
   * shipped model, which is what makes a Distortion or Optical-scale drag
   * OPT IN visibly (the rows are dormant until an optics exists; the
   * first write creates it with the dielectric model and the Glass
   * bundle's own rule).
   */
  private writeOpticsField(key: OpticsKey, value: number): void {
    const editor = this.editor;
    if (!editor) return;
    editor.opticsTouched = true;
    if (opticsFieldIsClassic(key, value)) {
      const optics = editor.geometry.optics;
      if (!optics) return;
      // Deleting the last leaf leaves the model spine — the qualified
      // Glass default — which is real data, not absence.
      delete optics[key];
    } else {
      (editor.geometry.optics ??= { model: "dielectric" })[key] = value;
    }
  }

  /** One optics slider moved: write exactly its field, refresh its readout
   * and the bundle select, and emit. */
  private onOpticsInput(key: OpticsKey, value: number): void {
    const editor = this.editor;
    if (!editor || !editor.finishControls) return;
    this.writeOpticsField(key, value);
    editor.finishControls.opticsRows[key].readout.textContent =
      formatOpticsValue(key, value);
    this.syncFinishBundleSelect(
      editor.finishControls.bundle,
      editor.geometry.finish,
      editor.geometry.optics,
    );
    this.emitGeometry();
  }

  /** A bundle was picked: set all six sliders through the per-field write
   * rule (so Classic removes everything and no bundle stores a classic-valued
   * field), refresh the rows, and emit once. The disabled Custom option can
   * never arrive here; an unknown id is ignored rather than guessed at. */
  private onFinishBundleChange(id: string): void {
    const editor = this.editor;
    if (!editor || !editor.finishControls) return;
    const entry = FINISH_BUNDLES.find((bundle) => bundle.id === id);
    if (!entry) return;
    for (const key of FINISH_FIELDS) {
      this.writeFinishField(key, entry.finish[key]);
    }
    // The optics model rides the same bundle rule one level up: Glass
    // materializes the dielectric selector (its finish fields are the
    // classic set, so nothing else is stored), every other bundle CLEARS
    // the optics — a bundle fully determines the material, so picking
    // Matte off a glass map cannot leave the glass half-live behind it.
    if (entry.optics) {
      editor.opticsTouched = true;
      editor.geometry.optics = { ...entry.optics };
    } else {
      editor.opticsTouched = true;
      editor.geometry.optics = undefined;
    }
    this.syncFinishControls();
    this.emitGeometryAndCommit();
  }

  /** A material starting point was picked: set the finish fields and the
   * pattern through the SAME per-field/object write rules the sliders use
   * (so a wood starting point stores only `{kind: "wood", axis: "y"}`
   * plus the satin finish's non-classic fields — the family defaults and
   * the classic values stay ABSENT), refresh both groups, and emit once.
   * "None" clears both through the same rules (every finish field back at
   * classic removes the finish, the family back at none removes the
   * pattern). The disabled Custom option can never arrive here; an unknown
   * id is ignored rather than guessed at. */
  private onMaterialChange(id: string): void {
    const editor = this.editor;
    if (!editor || !editor.finishControls) return;
    if (id === MATERIAL_NONE_ID) {
      for (const key of FINISH_FIELDS) {
        this.writeFinishField(key, CLASSIC_SURFACE_FINISH[key]);
      }
      this.writePatternFamily(PATTERN_FAMILY_NONE);
    } else {
      const preset = MATERIAL_PRESETS.find((entry) => entry.id === id);
      if (!preset) return;
      for (const key of FINISH_FIELDS) {
        this.writeFinishField(key, preset.finish[key]);
      }
      this.writePatternFamily(preset.pattern.kind);
      this.writePatternAxis(preset.pattern.axis);
      this.writePatternScale(preset.pattern.scale);
      this.writePatternStrength(preset.pattern.strength);
    }
    this.syncFinishControls();
    this.syncPatternControls();
    this.emitGeometryAndCommit();
  }

  /**
   * The ONE write into the pattern working copy's FAMILY — the finish's
   * {@link writeFinishField} one feature over, at the object level.
   * Picking a family materializes the object (the document model requires
   * `kind` and `axis` whenever `surfacePattern` exists, so a fresh pick
   * starts at the default axis with both numerics absent — their family
   * defaults resolve). Returning the family to NONE deletes the whole
   * object, so a pattern explored and returned from leaves the transform
   * exactly as it found it. Marks the group touched either way — see
   * EditorState.patternTouched for why a removal has to be emitted rather
   * than merely omitted.
   */
  private writePatternFamily(
    kind: SurfacePatternKind | typeof PATTERN_FAMILY_NONE,
  ): void {
    const editor = this.editor;
    if (!editor) return;
    editor.patternTouched = true;
    if (kind === PATTERN_FAMILY_NONE) {
      editor.geometry.surfacePattern = undefined;
      return;
    }
    const pattern =
      editor.geometry.surfacePattern ??
      (editor.geometry.surfacePattern = {
        kind,
        axis: SURFACE_PATTERN_DEFAULT_AXIS,
      });
    pattern.kind = kind;
  }

  /** Write the pattern's axis — a REQUIRED leaf of the document model, so
   * it is written whenever it changes (there is no "back to the default
   * removes it" for the object's spine; absence belongs to the whole
   * pattern). Only reachable while a family is active. */
  private writePatternAxis(axis: SurfacePatternAxis): void {
    const editor = this.editor;
    const pattern = editor?.geometry.surfacePattern;
    if (!pattern) return;
    editor.patternTouched = true;
    pattern.axis = axis;
  }

  /** Write the pattern's scale — the finish rule's per-field discipline:
   * a value on the CURRENT family's default scale (within half a slider
   * step) DELETES the field, so the slider rides the resolver's family
   * defaults exactly. Only reachable while a family is active. */
  private writePatternScale(scale: number): void {
    const editor = this.editor;
    const pattern = editor?.geometry.surfacePattern;
    if (!pattern) return;
    editor.patternTouched = true;
    if (patternScaleIsDefault(scale, pattern.kind)) {
      delete pattern.scale;
    } else {
      pattern.scale = scale;
    }
  }

  /** Write the pattern's strength — {@link writePatternScale}'s twin: a
   * value on the default strength 1 (within half a slider step) DELETES
   * the field. Only reachable while a family is active. */
  private writePatternStrength(strength: number): void {
    const editor = this.editor;
    const pattern = editor?.geometry.surfacePattern;
    if (!pattern) return;
    editor.patternTouched = true;
    if (
      Math.abs(strength - SURFACE_PATTERN_DEFAULT_STRENGTH) <=
      PATTERN_STRENGTH_TOLERANCE
    ) {
      delete pattern.strength;
    } else {
      pattern.strength = strength;
    }
  }

  /** The family select changed: write exactly the family (a pick
   * materializes `{kind, axis}`; none removes the whole pattern), refresh
   * the group and the material select (the pick may now be, or no longer
   * be, a starting point's pattern side), and emit. An unknown id is
   * ignored rather than guessed at. */
  private onPatternFamilyInput(value: string): void {
    const editor = this.editor;
    if (!editor || !editor.patternControls) return;
    if (value === PATTERN_FAMILY_NONE) {
      this.writePatternFamily(PATTERN_FAMILY_NONE);
    } else if (SURFACE_PATTERN_KINDS.includes(value as SurfacePatternKind)) {
      this.writePatternFamily(value as SurfacePatternKind);
    } else {
      return;
    }
    this.syncPatternControls();
    this.syncMaterialSelect();
    this.emitGeometryAndCommit();
  }

  /** The axis select changed: write exactly the axis, refresh the material
   * select, and emit. */
  private onPatternAxisInput(value: string): void {
    const editor = this.editor;
    if (!editor || !editor.patternControls) return;
    if (!SURFACE_PATTERN_AXES.includes(value as SurfacePatternAxis)) return;
    this.writePatternAxis(value as SurfacePatternAxis);
    this.syncMaterialSelect();
    this.emitGeometryAndCommit();
  }

  /** The scale slider moved (already mapped through the grid): write
   * exactly the scale — removing it when it lands back on the family
   * default — refresh the readout and the material select, and emit. */
  private onPatternScaleInput(scale: number): void {
    const editor = this.editor;
    if (!editor || !editor.patternControls) return;
    this.writePatternScale(scale);
    editor.patternControls.scale.readout.textContent = scale.toFixed(2);
    this.syncMaterialSelect();
    this.emitGeometry();
  }

  /** The strength slider moved — {@link onPatternScaleInput}'s twin. */
  private onPatternStrengthInput(strength: number): void {
    const editor = this.editor;
    if (!editor || !editor.patternControls) return;
    this.writePatternStrength(strength);
    editor.patternControls.strength.readout.textContent = strength.toFixed(2);
    this.syncMaterialSelect();
    this.emitGeometry();
  }

  /**
   * Build the "Pattern" group: a scope hint, the family and axis selects,
   * and the scale/strength rows — the Finish group's structure one feature
   * over (the sibling `surfacePattern` block of `types.ts`'s
   * `SurfaceFinish`, see surface-pattern.ts). The family select is the
   * block's spine: picking one materializes the pattern object, and
   * returning it to none removes the pattern outright (see
   * {@link writePatternFamily}); the axis select and both sliders disable
   * until a family is active (there is no pattern to orient or scale yet),
   * and the scale slider is the LOGARITHMIC one the resolver's domain
   * needs — its position grid (see {@link PATTERN_SCALE_GRID}) is exactly
   * representable for every family default.
   *
   * The rows display the RESOLVED value while a leaf is absent (the family
   * default `surface-pattern.ts`'s resolver would use) — the Finish rows'
   * classic-number idiom — and the family/axis selects display the
   * resolved kind/axis the same way; only the working copy is empty.
   */
  private buildPatternControls(
    pattern: SurfacePattern | undefined,
    openGroup: string,
  ): PatternControls {
    const group = this.createEditorGroup("Pattern", openGroup);

    // The scope note, in the Finish hint's idiom: every other render mode
    // ignores a pattern, and a control that moves nothing on screen would
    // otherwise teach that the group is broken. An applicable active Surface
    // re-enters once at the editor's settlement boundary.
    const hint = this.doc.createElement("p");
    hint.className = "flame-hint";
    hint.id = "transformPatternTimingHint";
    hint.textContent =
      this.panelContext.renderMode === "surface"
        ? "Changes restart Surface when this map is used."
        : "Used next time you enter an eligible Surface.";
    group.appendChild(hint);
    this.appendPanelExplainer(
      group,
      "How Pattern works",
      "A family chooses the surface pattern; None clears it. Finish → Material can set a Pattern and Finish together.",
    );

    // Stable adjacent applicability disclosure; see the Finish twin above.
    const note = this.doc.createElement("p");
    note.className = "flame-note-info pattern-note hidden";
    note.id = PATTERN_APPLICABILITY_NOTE_ID;
    group.appendChild(note);

    // The family select is the block's spine: it reflects the resolved
    // kind, and picking one is what materializes the pattern (see
    // writePatternFamily). Unlike the Finish group's selects it has a
    // pickable "None" — the family's absent state, the exact analogue of
    // the bundle select's "Classic".
    const family = this.doc.createElement("select");
    family.className = "pattern-family";
    family.setAttribute("aria-label", "Pattern family");
    family.setAttribute("aria-describedby", `${hint.id} ${note.id}`);
    family.title =
      "Which pattern covers this map's part of the surface: wood, marble or strata. None removes the pattern.";
    const familyNone = this.doc.createElement("option");
    familyNone.value = PATTERN_FAMILY_NONE;
    familyNone.textContent = "None";
    family.appendChild(familyNone);
    for (const kind of SURFACE_PATTERN_KINDS) {
      const option = this.doc.createElement("option");
      option.value = kind;
      option.textContent = PATTERN_KIND_LABELS[kind];
      family.appendChild(option);
    }
    family.addEventListener("change", () =>
      this.onPatternFamilyInput(family.value),
    );
    group.appendChild(family);

    // The axis select — a required leaf of the document model (see
    // writePatternAxis), disabled until a family is active.
    const axis = this.doc.createElement("select");
    axis.className = "pattern-axis";
    axis.setAttribute("aria-label", "Pattern axis");
    axis.setAttribute("aria-describedby", `${hint.id} ${note.id}`);
    axis.title =
      "Which object-space axis the pattern's structure runs along. Y is the default.";
    for (const value of SURFACE_PATTERN_AXES) {
      const option = this.doc.createElement("option");
      option.value = value;
      option.textContent = PATTERN_AXIS_LABELS[value];
      axis.appendChild(option);
    }
    axis.addEventListener("change", () => this.onPatternAxisInput(axis.value));
    group.appendChild(axis);

    const resolved = resolveSurfacePattern(pattern);
    // Seed the two selects from the resolved document (the sliders below
    // are already seeded from the same `resolved`) — the Finish group's
    // syncFinishBundleSelect at build, so the family-none enablement and
    // the disclosure read the right state before the first sync.
    family.value = resolved.kind;
    axis.value = resolved.axis;

    // The scale row: periods across one normalized object-space unit, on
    // the logarithmic position grid (see PATTERN_SCALE_GRID). The slider
    // carries a POSITION while the readout carries the MODEL value, the
    // 4D rows' toSlider/fromSlider shape — so an authored value that is
    // not a grid point (a morph's, say) still reads honestly, and snaps
    // to the grid the moment the user drags.
    const scaleRow = this.doc.createElement("div");
    scaleRow.className = "editor-row pattern-row";
    const scaleName = this.doc.createElement("span");
    scaleName.className = "axis";
    scaleName.textContent = "Scale";
    const scaleSlider = this.doc.createElement("input");
    scaleSlider.type = "range";
    scaleSlider.min = "0";
    scaleSlider.max = String(PATTERN_SCALE_GRID.length - 1);
    scaleSlider.step = "1";
    scaleSlider.value = String(patternScaleToSlider(resolved.scale));
    scaleSlider.setAttribute("aria-label", "Pattern scale");
    scaleSlider.setAttribute("aria-describedby", `${hint.id} ${note.id}`);
    scaleSlider.title =
      "Periods across one normalized object-space unit, on a logarithmic slider. Wood 3, Marble 1.35, Strata 2.6 by default.";
    const scaleReadout = this.doc.createElement("span");
    scaleReadout.className = "value";
    scaleReadout.textContent = resolved.scale.toFixed(2);
    scaleSlider.addEventListener("input", () =>
      this.onPatternScaleInput(
        patternScaleFromSlider(Number(scaleSlider.value)),
      ),
    );
    scaleRow.append(scaleName, scaleSlider, scaleReadout);
    const scaleNumeric = this.pairDynamicRange({
      slider: scaleSlider,
      readout: scaleReadout,
      min: SURFACE_PATTERN_SCALE_MIN,
      max: SURFACE_PATTERN_SCALE_MAX,
      step: 0.01,
      value: resolved.scale,
      ariaLabel: "Pattern scale",
      adapter: {
        rangeToNumber: patternScaleFromSlider,
        numberToRange: patternScaleToSlider,
      },
      onNumberInput: (value) => this.onPatternScaleInput(value),
    });
    group.appendChild(scaleRow);
    const scale: AxisControl = {
      slider: scaleSlider,
      readout: scaleReadout,
      numeric: scaleNumeric,
    };

    // The strength row: the patterned-albedo blend, `0..1` at the wire's
    // own 0.01 UI step (see PATTERN_STRENGTH_STEP), default 1.
    const strengthRow = this.doc.createElement("div");
    strengthRow.className = "editor-row pattern-row";
    const strengthName = this.doc.createElement("span");
    strengthName.className = "axis";
    strengthName.textContent = "Strength";
    const strengthSlider = this.doc.createElement("input");
    strengthSlider.type = "range";
    strengthSlider.min = String(PATTERN_STRENGTH_MIN);
    strengthSlider.max = String(PATTERN_STRENGTH_MAX);
    strengthSlider.step = String(PATTERN_STRENGTH_STEP);
    strengthSlider.value = String(resolved.strength);
    strengthSlider.setAttribute("aria-label", "Pattern strength");
    strengthSlider.setAttribute("aria-describedby", `${hint.id} ${note.id}`);
    strengthSlider.title =
      "How much the pattern replaces the surface's own albedo: 0 leaves it unchanged, 1 is the full pattern. Default 1.";
    const strengthReadout = this.doc.createElement("span");
    strengthReadout.className = "value";
    strengthReadout.textContent = resolved.strength.toFixed(2);
    strengthSlider.addEventListener("input", () =>
      this.onPatternStrengthInput(Number(strengthSlider.value)),
    );
    strengthRow.append(strengthName, strengthSlider, strengthReadout);
    const strengthNumeric = this.pairDynamicRange({
      slider: strengthSlider,
      readout: strengthReadout,
      min: PATTERN_STRENGTH_MIN,
      max: PATTERN_STRENGTH_MAX,
      step: PATTERN_STRENGTH_STEP,
      value: resolved.strength,
      ariaLabel: "Pattern strength",
      onNumberInput: (value) => this.onPatternStrengthInput(value),
    });
    group.appendChild(strengthRow);
    const strength: AxisControl = {
      slider: strengthSlider,
      readout: strengthReadout,
      numeric: strengthNumeric,
    };

    this.transformEditor.appendChild(group);
    return { group, family, axis, scale, strength, note };
  }

  /** Re-sync the Pattern group's selects and rows to the working copy —
   * the Finish group's {@link syncFinishControls} one feature over, and
   * the row-refresh half of {@link applyMaterialDisclosure}'s enablement
   * (which this calls). */
  private syncPatternControls(): void {
    const editor = this.editor;
    if (!editor || !editor.patternControls) return;
    const { family, axis, scale, strength } = editor.patternControls;
    const resolved = resolveSurfacePattern(editor.geometry.surfacePattern);
    family.value = resolved.kind;
    axis.value = resolved.axis;
    scale.numeric.setValue(resolved.scale);
    scale.readout.textContent = resolved.scale.toFixed(2);
    strength.numeric.setValue(resolved.strength);
    strength.readout.textContent = resolved.strength.toFixed(2);
    this.applyMaterialDisclosure();
  }

  /**
   * Build the "Variations" group: a title, the (initially empty) row list, and
   * the add-variation dropdown. Rows themselves are filled by
   * {@link renderVariationRows} once the editor state exists.
   */
  private buildVariationsGroup(
    openGroup: string,
    target: number | "final",
  ): {
    list: HTMLElement;
    picker: VariationPicker;
  } {
    const group = this.createEditorGroup("Variations", openGroup);

    const list = this.doc.createElement("div");
    list.className = "variation-list";
    group.appendChild(list);

    // The picker replaced a native select once the catalog outgrew a
    // dropdown (variation-picker.ts). Already-added types stay visible but
    // inert; the Surface outlook is main.ts's, asked fresh on every open.
    const picker = buildVariationPicker({
      doc: this.doc,
      label: variationLabel,
      used: () => new Set(this.editor?.variations.map((v) => v.type) ?? []),
      surfaceOutlook: () =>
        this.handlers?.onProbeVariationSurface(
          target,
          VARIATION_TYPES,
          DEFAULT_VARIATION_WEIGHT,
        ) ?? null,
      pick: (type, weight) => this.addVariation(type, weight),
    });
    group.appendChild(picker.root);

    this.transformEditor.appendChild(group);
    return { list, picker };
  }

  /** Rebuild the variation rows from `editor.variations` (called on add/remove). */
  private renderVariationRows(): void {
    const editor = this.editor;
    if (!editor) return;
    // The Post note reads the variation count; every add/remove/sync
    // lands here.
    this.updatePostNote();
    editor.variationList.replaceChildren();
    editor.variationControls = [];
    editor.swirlRadius = null;
    editor.variations.forEach((variation, i) => {
      const row = this.doc.createElement("div");
      row.className = "editor-row variation-row";

      const name = this.doc.createElement("span");
      name.className = "axis";
      // The picker's thumbnail, small, so applied rows stay recognisable
      // after the picker closes.
      const icon = this.doc.createElement("canvas");
      icon.className = "variation-row-thumb";
      icon.setAttribute("aria-hidden", "true");
      paintVariationThumbnail(icon, variation.type);
      name.append(icon, variationLabel(variation.type));

      const slider = this.doc.createElement("input");
      slider.type = "range";
      // Imported and compensated weights can exceed the convenience span.
      // Keep their actual values editable instead of throwing while opening
      // the editor (the swirl showcases both start above +2).
      slider.min = String(Math.min(VARIATION_WEIGHT_MIN, variation.weight));
      slider.max = String(Math.max(VARIATION_WEIGHT_MAX, variation.weight));
      slider.step = "0.05";
      slider.value = String(variation.weight);
      slider.setAttribute("aria-label", `Variation ${variation.type}`);

      const readout = this.doc.createElement("span");
      readout.className = "value";
      readout.textContent = variation.weight.toFixed(2);

      const remove = this.doc.createElement("button");
      remove.type = "button";
      remove.className = "variation-remove";
      remove.textContent = "×";
      remove.setAttribute("aria-label", `Remove ${variation.type}`);

      slider.addEventListener("input", () => {
        const weight = Number(slider.value);
        editor.variations[i].weight = weight;
        readout.textContent = weight.toFixed(2);
        this.emitGeometry();
      });
      remove.addEventListener("click", () => this.removeVariation(i));

      row.append(name, slider, readout, remove);
      const numeric = this.pairDynamicRange({
        slider,
        readout,
        min: Number(slider.min),
        max: Number(slider.max),
        step: 0.05,
        value: variation.weight,
        ariaLabel: `Variation ${variation.type}`,
        widenToDraft: true,
        widenLimit: VARIATION_WEIGHT_WIDEN.limit,
        onNumberInput: (weight) => {
          editor.variations[i].weight = weight;
          readout.textContent = weight.toFixed(2);
          this.emitGeometry();
        },
      });
      editor.variationControls.push({ slider, readout, numeric });
      editor.variationList.appendChild(row);
      if (variation.type === "swirl" && editor.target === "final") {
        this.appendSwirlRadiusControl();
      } else if (isFoldVariationType(variation.type)) {
        this.appendFoldRadiusRows(variation.type, i);
      } else if (isEditorParametricVariationType(variation.type)) {
        this.appendVariationParamRows(variation.type, i);
      }
    });
  }

  /** Scene / Look; authored pre-affine and variation weight, with no new
   * document field. Points/Flame/Solid consume it in 3D and 4D; Surface IFS
   * consumes a supported pure swirl final (escape/bulb refuse a final).
   * Editing follows transformTimingHint: Points follows Auto-update; flat
   * Flame/Solid restart on release, their non-flat/Balloon sessions apply on
   * next entry; Surface restarts on release or returns to Points if refused.
   * Placement and disclosure: docs/panel-ia.md. */
  private appendSwirlRadiusControl(): void {
    const editor = this.editor;
    if (!editor) return;
    const row = this.doc.createElement("div");
    row.className =
      "editor-row variation-row variation-fold-row swirl-radius-row";
    const name = this.doc.createElement("label");
    name.className = "axis";
    name.textContent = "Radius";
    name.htmlFor = "finalSwirlRadiusSlider";
    const slider = this.doc.createElement("input");
    slider.type = "range";
    slider.id = name.htmlFor;
    slider.min = "0.01";
    slider.max = "2";
    slider.step = "0.001";
    slider.value = String(SWIRL_LENS_MAX_RADIUS);
    slider.setAttribute("aria-label", "Swirl radius");
    slider.setAttribute(
      "aria-describedby",
      "transformTimingHint finalSwirlRadiusNote",
    );
    const readout = this.doc.createElement("span");
    readout.className = "value";
    slider.addEventListener("input", () =>
      this.handlers?.onFinalSwirlRadius(Number(slider.value)),
    );
    row.append(name, slider, readout);
    const numeric = this.pairDynamicRange({
      slider,
      readout,
      min: 0.01,
      max: 2,
      step: 0.001,
      value: SWIRL_LENS_MAX_RADIUS,
      ariaLabel: "Swirl radius",
      onNumberInput: (radius) => this.handlers?.onFinalSwirlRadius(radius),
    });
    const note = this.doc.createElement("p");
    note.id = "finalSwirlRadiusNote";
    note.className = "flame-note-info";
    const fit = this.doc.createElement("button");
    fit.type = "button";
    fit.className = "btn btn-ghost";
    fit.id = "finalSwirlRadiusFit";
    fit.textContent = "Fit for Surface";
    fit.setAttribute(
      "aria-describedby",
      "transformTimingHint finalSwirlRadiusNote",
    );
    fit.addEventListener("click", () => {
      this.handlers?.onFinalSwirlRadius(SWIRL_LENS_MAX_RADIUS);
      this.handlers?.onTransformCommit("final");
    });
    editor.variationList.append(row, note, fit);
    this.appendPanelExplainer(
      editor.variationList,
      "How swirl radius works",
      "A larger radius makes a stronger bend. Radius is derived from the " +
        "fractal and the final transform's Scale and Position. This control " +
        "adjusts both together, including W in 4D, and compensates Swirl's " +
        "weight to retain the output size. Weight alone only resizes the output.",
    );
    editor.swirlRadius = { slider, readout, numeric, note, fit };
    this.syncSwirlRadiusControl();
  }

  private syncSwirlRadiusControl(): void {
    const control = this.editor?.swirlRadius;
    if (!control) return;
    const state = this.finalSwirlRadiusState;
    control.numeric.setDisabled(!state?.available);
    control.fit.disabled = true;
    if (!state?.available) {
      control.readout.textContent = "—";
      control.note.textContent =
        state?.reason ?? "Select a pure Swirl final to set its radius.";
      return;
    }
    control.slider.min = String(state.min);
    control.slider.max = String(state.max);
    control.numeric.setBounds({ min: state.min, max: state.max, step: 0.001 });
    control.numeric.setValue(state.radius);
    control.readout.textContent = state.radius.toFixed(3);
    const overLimit = state.radius > SWIRL_LENS_MAX_RADIUS;
    const canFit = state.fitAvailable;
    control.fit.disabled = !overLimit || !canFit;
    control.note.textContent =
      `Adjusts twist and compensates output size. Surface limit: ${SWIRL_LENS_MAX_RADIUS.toFixed(3)}.` +
      (overLimit
        ? canFit
          ? " Reduce Radius or choose Fit for Surface."
          : " Reduce the Swirl weight or adjust Scale and Position to fit."
        : "");
  }

  /**
   * The fold's three authored lengths, as rows nested under their
   * own variation's weight row — only the ones that fold reads
   * ({@link FOLD_RADIUS_FIELDS}).
   *
   * A length is written into the document ONLY once its slider moves, and
   * dragging one back to its classic value REMOVES it again. That is what
   * keeps `types.ts`'s "absent means the classic Mandelbox values
   * BYTE-IDENTICALLY" true through an editing session: opening the editor
   * on an old scene, or touching a neighbouring control, leaves an
   * unparameterized fold with no keys at all — not three keys that happen
   * to hold the defaults.
   */
  private appendFoldRadiusRows(
    type: "boxfold" | "spherefold" | "mandelbox",
    index: number,
  ): void {
    const editor = this.editor;
    if (!editor) return;
    const valueOf = (key: FoldRadiusKey): number =>
      editor.variations[index][key] ?? CLASSIC_FOLD_RADII[key];
    const write = (key: FoldRadiusKey, value: number): void => {
      if (value === CLASSIC_FOLD_RADII[key]) {
        delete editor.variations[index][key];
      } else {
        editor.variations[index][key] = value;
      }
    };
    const minRow: AxisControl[] = [];
    // The fold's domain is 0 < mR <= fR: lowering the fixed radius past the
    // min radius carries the min radius down with it, rather than leaving a
    // readout the estimator would silently clamp.
    const followFixedRadius = (): void => {
      const row = minRow[0];
      if (!row) return;
      const fR = valueOf("fixedRadius");
      row.slider.max = String(fR);
      row.numeric.setBounds({
        min: FOLD_RADIUS_MIN,
        max: fR,
        step: FOLD_RADIUS_STEP,
      });
      if (valueOf("minRadius") > fR) {
        write("minRadius", fR);
        row.slider.value = String(fR);
        row.readout.textContent = fR.toFixed(3);
        row.numeric.setValue(fR, { force: true });
      }
    };
    for (const key of FOLD_RADIUS_FIELDS[type]) {
      const row = this.doc.createElement("div");
      row.className = "editor-row variation-row variation-fold-row";

      const name = this.doc.createElement("span");
      name.className = "axis";
      name.textContent = FOLD_RADIUS_LABELS[key];

      const slider = this.doc.createElement("input");
      slider.type = "range";
      slider.min = String(key === "boxLimit" ? BOX_LIMIT_MIN : FOLD_RADIUS_MIN);
      slider.max = String(
        key === "boxLimit"
          ? BOX_LIMIT_MAX
          : key === "minRadius"
            ? valueOf("fixedRadius")
            : FOLD_RADIUS_MAX,
      );
      slider.step = String(FOLD_RADIUS_STEP);
      slider.value = String(valueOf(key));
      slider.setAttribute(
        "aria-label",
        `${variationLabel(type)} ${FOLD_RADIUS_LABELS[key].toLowerCase()}`,
      );

      const readout = this.doc.createElement("span");
      readout.className = "value";
      readout.textContent = valueOf(key).toFixed(3);

      slider.addEventListener("input", () => {
        const value = Number(slider.value);
        write(key, value);
        readout.textContent = value.toFixed(3);
        if (key === "fixedRadius") followFixedRadius();
        this.emitGeometry();
      });

      row.append(name, slider, readout);
      const numeric = this.pairDynamicRange({
        slider,
        readout,
        min: Number(slider.min),
        max: Number(slider.max),
        step: FOLD_RADIUS_STEP,
        value: valueOf(key),
        ariaLabel: `${variationLabel(type)} ${FOLD_RADIUS_LABELS[key].toLowerCase()}`,
        onNumberInput: (value) => {
          write(key, value);
          readout.textContent = value.toFixed(3);
          if (key === "fixedRadius") followFixedRadius();
          this.emitGeometry();
        },
      });
      if (key === "minRadius") minRow.push({ slider, readout, numeric });
      editor.variationList.appendChild(row);
    }
  }

  /**
   * Parameterized variations' authored fields, as rows
   * nested under their own variation's weight row — only the ones that type
   * reads ({@link PARAMETRIC_PARAM_FIELDS}), the fold lengths' rows one
   * feature over.
   *
   * The SAME TWO RULES keep `types.ts`'s "absent means classic
   * byte-identically" true through an editing session: a parameter is
   * written into the document ONLY once its own slider moves, and dragging
   * one back to its classic value REMOVES it again (the classic value being
   * flam3's own param default — {@link PARAMETRIC_PARAM_CLASSIC}, imported
   * so the row can never disagree with the resolver about what "classic"
   * is). Opening the editor on an unparameterized import, or touching a
   * neighbouring control, leaves it with no parameter keys at all.
   */
  private appendVariationParamRows(
    type: EditorParametricVariationType,
    index: number,
  ): void {
    const editor = this.editor;
    if (!editor) return;
    const valueOf = (key: VariationParamKey): number =>
      editor.variations[index][key] ?? PARAMETRIC_PARAM_CLASSIC[key];
    const write = (key: VariationParamKey, value: number): void => {
      if (value === PARAMETRIC_PARAM_CLASSIC[key]) {
        delete editor.variations[index][key];
      } else {
        editor.variations[index][key] = value;
      }
    };
    for (const [key, label] of PARAMETRIC_PARAM_FIELDS[type]) {
      const bounds = PARAMETRIC_PARAM_BOUNDS[key];
      const value = valueOf(key);
      // Import/persistence intentionally accept every finite flam3 parameter.
      // Keep that authored value exact instead of letting <input type=range>
      // sanitize it to the ordinary editor domain (or making the numeric
      // companion reject it during initialization).
      const min = Math.min(bounds.min, value);
      const max = Math.max(bounds.max, value);
      const row = this.doc.createElement("div");
      row.className = "editor-row variation-row variation-fold-row";

      const name = this.doc.createElement("span");
      name.className = "axis";
      name.textContent = label;

      const slider = this.doc.createElement("input");
      slider.type = "range";
      slider.min = String(min);
      slider.max = String(max);
      slider.step = String(bounds.step);
      slider.value = String(value);
      slider.setAttribute(
        "aria-label",
        `${variationLabel(type)} ${label.toLowerCase()}`,
      );

      const readout = this.doc.createElement("span");
      readout.className = "value";
      readout.textContent = value.toFixed(3);

      slider.addEventListener("input", () => {
        const value = Number(slider.value);
        write(key, value);
        readout.textContent = value.toFixed(3);
        this.emitGeometry();
      });

      row.append(name, slider, readout);
      this.pairDynamicRange({
        slider,
        readout,
        min,
        max,
        step: bounds.step,
        value,
        ariaLabel: `${variationLabel(type)} ${label.toLowerCase()}`,
        onNumberInput: (value) => {
          write(key, value);
          readout.textContent = value.toFixed(3);
          this.emitGeometry();
        },
      });
      editor.variationList.appendChild(row);
    }
  }

  /** Re-read the picker's used set and Surface outlook. The outlook probes
   * the APP's document, so call this only after an edit has been emitted:
   * called before, it re-reads the pre-edit scene (a removed fold kept the
   * picker's marks hidden). Commits refresh it, so a settled scale or weight
   * edit re-marks too. */
  private refreshAddOptions(): void {
    this.editor?.variationPicker.refresh();
  }

  private addVariation(
    type: VariationType,
    weight: number = DEFAULT_VARIATION_WEIGHT,
  ): void {
    const editor = this.editor;
    if (!editor) return;
    editor.variations.push({ type, weight });
    this.renderVariationRows();
    this.emitGeometryAndCommit();
  }

  private removeVariation(index: number): void {
    const editor = this.editor;
    if (!editor) return;
    editor.variations.splice(index, 1);
    this.renderVariationRows();
    this.emitGeometryAndCommit();
  }

  /**
   * Build the "Post" group: the post-affine (`Transform.post`, flam3's
   * `post=`) through the pre-affine's own Position/Rotation/Scale/Shear
   * channels and ranges, plus a reset to the identity. The rows edit
   * {@link EditorState.postParts}; every move recomposes the matrix, and an
   * identity result removes the key (absent means classic). Record:
   * {@link PostControls}.
   */
  private buildPostGroup(parts: AffineParts, openGroup: string): PostControls {
    const group = this.createEditorGroup("Post", openGroup);
    const note = this.doc.createElement("p");
    note.id = "transformPostNote";
    note.className = "flame-hint";
    note.setAttribute("aria-live", "polite");
    group.appendChild(note);

    const channels: Record<Channel, AxisControl[]> = {
      position: [],
      rotation: [],
      scale: [],
      shear: [],
    };
    let mirror: HTMLButtonElement[] = [];
    for (const channel of CHANNEL_ORDER) {
      const spec = CHANNELS[channel];
      const sub = this.appendFourDSubGroup(group, spec.title);
      (spec.axisLabels ?? AXES).forEach((axisLabel, axis) => {
        const control = this.buildFourDRow(
          sub,
          axisLabel,
          `Post ${spec.title} ${axisLabel}`,
          spec.min,
          spec.max,
          spec.step,
          parts[channel][axis],
          spec.toSlider,
          // Read the CURRENT model at input time: the Scale channel's
          // magnitude-only slider re-applies its sign (CHANNELS.scale).
          (slider) =>
            spec.fromSlider(slider, this.editor?.postParts[channel][axis] ?? 1),
          spec.format,
          (model) => this.onPostInput(channel, axis, model),
          spec.precision,
          channel === "position" ? spec.widen : undefined,
        );
        for (const input of [control.slider, control.numeric.numberInput]) {
          input.setAttribute(
            "aria-describedby",
            [input.getAttribute("aria-describedby"), note.id]
              .filter(Boolean)
              .join(" "),
          );
        }
        channels[channel].push(control);
      });
      if (channel === "scale") {
        mirror = this.buildMirrorRow(
          sub,
          AXES.map((axisLabel, axis) => ({
            label: axisLabel,
            ariaLabel: `Mirror Post Scale ${axisLabel}`,
            pressed: parts.scale[axis] < 0,
            onToggle: () => this.onPostMirrorToggle(axis),
          })),
        );
      }
    }

    const reset = this.doc.createElement("button");
    reset.type = "button";
    reset.className = "btn btn-ghost post-reset";
    reset.textContent = "Reset post";
    reset.setAttribute("aria-label", "Reset post to identity");
    reset.addEventListener("click", () => this.onPostReset());
    group.appendChild(reset);

    this.transformEditor.appendChild(group);
    return { channels, mirror, reset, note };
  }

  /** Recompose the working post from {@link EditorState.postParts}; an
   * exact identity becomes absence. */
  private recomposePost(): void {
    const editor = this.editor;
    if (!editor) return;
    // `+ 0` folds the -0 a zero angle leaves in rotationMatrixXYZ.
    const composed = composeAffine(editor.postParts);
    const post: Affine = {
      m: composed.m.map((v) => v + 0),
      t: [composed.t[0] + 0, composed.t[1] + 0, composed.t[2] + 0],
    };
    editor.geometry.post = isIdentityAffine(post) ? undefined : post;
    editor.postTouched = true;
    editor.postControls.reset.disabled = editor.geometry.post === undefined;
  }

  private onPostInput(channel: Channel, axis: number, model: number): void {
    const editor = this.editor;
    if (!editor) return;
    editor.postParts[channel][axis] = model;
    this.recomposePost();
    this.emitGeometry();
  }

  /** Flip one post scale axis's sign — {@link onMirrorToggle}'s twin. */
  private onPostMirrorToggle(axis: number): void {
    const editor = this.editor;
    if (!editor) return;
    const model = -editor.postParts.scale[axis];
    editor.postParts.scale[axis] = model;
    editor.postControls.channels.scale[axis].readout.textContent =
      CHANNELS.scale.format(model);
    editor.postControls.mirror[axis].setAttribute(
      "aria-pressed",
      String(model < 0),
    );
    this.recomposePost();
    this.emitGeometryAndCommit();
  }

  /** Return the post to the identity: the key leaves the document. */
  private onPostReset(): void {
    const editor = this.editor;
    if (!editor) return;
    editor.postParts = postPartsOf(undefined);
    this.recomposePost();
    this.syncPostControls();
    this.emitGeometryAndCommit();
  }

  /**
   * Re-derive the Post rows after a sync — but only when the document's
   * post is no longer what the rows compose to. The editor's own edits
   * come back through here as the very matrix the rows composed, and
   * re-decomposing that would re-express a 100° rotation as its 80° Euler
   * twin or move a Mirror X onto Y while the user is mid-drag.
   */
  private syncPostParts(): void {
    const editor = this.editor;
    if (!editor) return;
    if (!samePost(composeAffine(editor.postParts), editor.geometry.post)) {
      editor.postParts = postPartsOf(editor.geometry.post);
    }
    this.syncPostControls();
    this.updatePostNote();
  }

  private syncPostControls(): void {
    const editor = this.editor;
    if (!editor) return;
    const { postParts, postControls } = editor;
    for (const channel of CHANNEL_ORDER) {
      const spec = CHANNELS[channel];
      postControls.channels[channel].forEach((control, axis) => {
        const model = postParts[channel][axis];
        syncLinearEditorValue(control, spec.toSlider(model), spec);
        control.readout.textContent = spec.format(model);
      });
    }
    postControls.mirror.forEach((button, axis) => {
      button.setAttribute("aria-pressed", String(postParts.scale[axis] < 0));
    });
    postControls.reset.disabled = editor.geometry.post === undefined;
  }

  /** The Post group's applicability note: a shape emitter skips the post,
   * and with no variations the post only composes into the affine. */
  private updatePostNote(): void {
    const editor = this.editor;
    if (!editor) return;
    editor.postControls.note.textContent = editor.postEmitter
      ? "Shape emitters skip the post. Set Shape to None to use it."
      : editor.variations.length === 0
        ? "Without variations, the post just composes into the affine above."
        : "Applied after the variations.";
  }

  /**
   * Build one row of the 4D group: the same shape as the per-axis rows the
   * Position/Rotation/Scale/Shear loop and {@link buildWeightControl} build
   * (axis label, slider, live readout) — factored out here because each of
   * the eight 4D rows binds to a different, independently-optional field of
   * a transform's `w` block (see `WExtension`) rather than a shared indexed
   * array, so the generic per-channel loop above doesn't fit them directly.
   */
  private buildFourDRow(
    container: HTMLElement,
    axisLabel: string,
    ariaLabel: string,
    min: number,
    max: number,
    step: number,
    initialModel: number,
    toSlider: (model: number) => number,
    fromSlider: (slider: number) => number,
    format: (model: number) => string,
    onModelChange: (model: number) => void,
    precision: number = EXACT_LINEAR_PRECISION,
    widen?: Widen,
  ): AxisControl {
    const row = this.doc.createElement("div");
    row.className = "editor-row";

    const name = this.doc.createElement("span");
    name.className = "axis";
    name.textContent = axisLabel;

    const slider = this.doc.createElement("input");
    slider.type = "range";
    slider.min = String(Math.min(min, toSlider(initialModel)));
    slider.max = String(Math.max(max, toSlider(initialModel)));
    slider.step = String(step);
    slider.value = String(toSlider(initialModel));
    slider.setAttribute("aria-label", ariaLabel);

    const readout = this.doc.createElement("span");
    readout.className = "value";
    readout.textContent = format(initialModel);

    slider.addEventListener("input", () => {
      const model = fromSlider(Number(slider.value));
      readout.textContent = format(model);
      onModelChange(model);
    });

    row.append(name, slider, readout);
    const numeric = this.pairDynamicRange({
      slider,
      readout,
      min: Number(slider.min),
      max: Number(slider.max),
      step,
      precision,
      formatValue: exactFormatter(
        precision,
        precision === EXACT_DEGREE_PRECISION ? 0 : 2,
      ),
      value: toSlider(initialModel),
      ariaLabel,
      widenToDraft: widen !== undefined,
      widenLimit: widen?.limit,
      onNumberInput: (value) => {
        const model = fromSlider(value);
        readout.textContent = format(model);
        onModelChange(model);
      },
    });
    container.appendChild(row);
    return { slider, readout, numeric };
  }

  /** Append a titled sub-group (a plain div, NOT collapsible on its own) to
   * `details` — the 4D group's internal structure mirrors the outer editor's
   * own group-title-then-rows pattern, just nested one level inside the
   * `<details>` so Position W/Scale W/Rotation W/Shear W stay visually
   * distinct from one another. */
  private appendFourDSubGroup(
    details: HTMLElement,
    title: string,
  ): HTMLElement {
    const group = this.doc.createElement("div");
    group.className = "editor-group";
    const heading = this.doc.createElement("div");
    heading.className = "editor-group-title";
    heading.textContent = title;
    group.appendChild(heading);
    details.appendChild(group);
    return group;
  }

  /**
   * Build the collapsed "4D" group: the only UI that can create or
   * edit a transform's optional `w` extension (see `types.ts`'s
   * `WExtension`). Always built — never conditionally omitted — so every
   * other editor interaction keeps working uniformly whether or not this
   * particular transform is currently non-flat.
   *
   * This was the editor's only collapsible group until all eight became
   * collapsible and exclusive, so the open/closed decision moved out to
   * {@link buildEditor} — under one shared `name` only one group can win, and
   * that has to be decided in one place. The rule this group contributed
   * survives there: `transform.w` already present (flat/trivial or not) opens
   * 4D, so a system authored via preset or URL hash shows its 4D values
   * instead of hiding them a click away. Only a fresh selection decides —
   * {@link syncFourDControls} never touches `.open`, so a user's manual
   * toggle is never fought mid-session.
   */
  private buildFourDGroup(
    transform: Transform,
    openGroup: string,
  ): FourDControls {
    const details = this.createEditorGroup("4D", openGroup);

    const w = transform.w;

    const positionGroup = this.appendFourDSubGroup(details, "Position W");
    const positionW = this.buildFourDRow(
      positionGroup,
      "W",
      "Position W",
      MIN_W_POSITION,
      MAX_W_POSITION,
      0.01,
      w?.position ?? 0,
      (v) => v,
      (v) => v,
      (v) => v.toFixed(2),
      (model) => {
        this.mutateW((block) => {
          block.position = model;
        });
        this.emitGeometry();
      },
      EXACT_LINEAR_PRECISION,
      W_POSITION_WIDEN,
    );

    const scaleGroup = this.appendFourDSubGroup(details, "Scale W");
    const scaleWAuto = w?.scale === undefined;
    const scaleWInitial = w?.scale ?? meanContraction(transform.scale);
    const scaleW = this.buildFourDRow(
      scaleGroup,
      "W",
      "Scale W",
      MIN_W_SCALE,
      MAX_W_SCALE,
      0.01,
      scaleWInitial,
      (v) => Math.abs(v),
      // Magnitude-only slider (the Scale group's own channel treatment one
      // dimension up): re-apply the sign of the CURRENT model value, read at
      // input time. buildFourDRow's input listener calls fromSlider BEFORE
      // onModelChange writes the new value, so this sees the pre-drag sign;
      // unset (auto) means the derived mean, which is always positive.
      (v) => ((this.editor?.geometry.w?.scale ?? 1) < 0 ? -v : v),
      (v) => v.toFixed(2),
      (model) => {
        // Number-key Arrow steps also pass here. The display may include a
        // smaller automatic value, but an explicit W must survive reload.
        if (!canAuthorScaleW(model)) {
          this.refuseScaleWEdit();
          return;
        }
        this.mutateW((block) => {
          block.scale = model;
        });
        if (this.editor) {
          this.syncScaleWControl(this.editor.fourD, model, false);
        }
        this.emitGeometry();
      },
      EXACT_LINEAR_PRECISION,
      W_SCALE_WIDEN,
    );

    // The Scale W slider above is magnitude-only, so this single toggle is
    // the editor's only way to create or clear a 4D reflection — the exact
    // counterpart of the 3D Scale group's Mirror row.
    const [mirrorW] = this.buildMirrorRow(scaleGroup, [
      {
        label: "W",
        ariaLabel: "Mirror Scale W",
        pressed: scaleWInitial < 0,
        onToggle: () => this.onMirrorWToggle(),
      },
    ]);
    const scaleWNote = this.doc.createElement("p");
    scaleWNote.id = "transformScaleWNote";
    scaleWNote.className = "flame-hint";
    scaleWNote.setAttribute("aria-live", "polite");
    scaleGroup.appendChild(scaleWNote);
    for (const input of [scaleW.slider, scaleW.numeric.numberInput, mirrorW]) {
      input.setAttribute(
        "aria-describedby",
        [input.getAttribute("aria-describedby"), scaleWNote.id]
          .filter(Boolean)
          .join(" "),
      );
    }
    this.syncScaleWControl(
      { scaleW, scaleWNote, mirrorW },
      scaleWInitial,
      scaleWAuto,
    );
    // Stop refused drafts before the shared numeric primitive accepts them
    // or the editor's delegated change/keyup listener settles them. Capturing
    // range input also prevents its numeric listener from re-accepting a
    // browser-rounded copy of the restored automatic value.
    const guardExplicitScaleW = (event: Event): void => {
      const input = event.currentTarget as HTMLInputElement;
      const value = Number(input.value);
      if (
        input.value.trim() === "" ||
        !Number.isFinite(value) ||
        (value >= 0 && value <= MAX_W_SCALE)
      ) {
        return;
      }
      this.refuseScaleWEdit();
      event.stopImmediatePropagation();
    };
    scaleW.slider.addEventListener("input", guardExplicitScaleW, true);
    scaleW.slider.addEventListener("change", guardExplicitScaleW, true);
    scaleW.numeric.numberInput.addEventListener(
      "change",
      guardExplicitScaleW,
      true,
    );
    scaleW.numeric.numberInput.addEventListener(
      "keyup",
      (event) => {
        if (event.key === "ArrowUp" || event.key === "ArrowDown") {
          guardExplicitScaleW(event);
        }
      },
      true,
    );

    // Rotation/Shear W share the same three plane keys (see W_PLANES) and the
    // same MIN_W_ANGLE/MAX_W_ANGLE range persist.ts clamps against on decode
    // (state.ts's doc) — deriving the slider's degree bounds from those
    // radian constants, rather than repeating -180/180 as a bare literal,
    // keeps the wire format and this widget sharing one source.
    const rotationGroup = this.appendFourDSubGroup(details, "Rotation W");
    const minAngleDeg = radToDeg(MIN_W_ANGLE);
    const maxAngleDeg = radToDeg(MAX_W_ANGLE);
    const rotationW = W_PLANES.map((plane, i) =>
      this.buildFourDRow(
        rotationGroup,
        W_PLANE_LABELS[i],
        `Rotation ${W_PLANE_LABELS[i]}`,
        minAngleDeg,
        maxAngleDeg,
        1,
        w?.rotation?.[plane] ?? 0,
        exactDegrees,
        degToRad,
        (v) => `${displayDegrees(v)}°`,
        (model) => {
          this.mutateW((block) => {
            const rotation: NonNullable<WExtension["rotation"]> =
              block.rotation ?? {};
            rotation[plane] = model;
            block.rotation = rotation;
          });
          this.emitGeometry();
        },
        EXACT_DEGREE_PRECISION,
      ),
    );

    const shearGroup = this.appendFourDSubGroup(details, "Shear W");
    const shearW = W_PLANES.map((plane, i) =>
      this.buildFourDRow(
        shearGroup,
        W_PLANE_LABELS[i],
        `Shear ${W_PLANE_LABELS[i]}`,
        MIN_W_SHEAR,
        MAX_W_SHEAR,
        0.01,
        w?.shear?.[plane] ?? 0,
        (v) => v,
        (v) => v,
        (v) => v.toFixed(2),
        (model) => {
          this.mutateW((block) => {
            const shear: NonNullable<WExtension["shear"]> = block.shear ?? {};
            shear[plane] = model;
            block.shear = shear;
          });
          this.emitGeometry();
        },
      ),
    );

    const post = this.buildPostWRows(details, w?.post);

    this.transformEditor.appendChild(details);
    return { positionW, scaleW, scaleWNote, mirrorW, rotationW, shearW, post };
  }

  /**
   * The 4D group's "Post W" rows: the post-affine's own w-plane terms
   * (`WExtension.post`, see `types.ts`'s `WPostExtension`). They live in
   * the 4D group, the editor's one home for `w` fields, rather than in
   * Post, whose rows are the 3D matrix. Writes are sparse through
   * {@link mutateWPost}; returning a row to its identity leaves an
   * identity entry that persist and the flatness rule both read as absent.
   */
  private buildPostWRows(
    details: HTMLElement,
    wPost: WPostExtension | undefined,
  ): FourDControls["post"] {
    const positionGroup = this.appendFourDSubGroup(details, "Post Position W");
    const positionW = this.buildFourDRow(
      positionGroup,
      "W",
      "Post Position W",
      MIN_W_POSITION,
      MAX_W_POSITION,
      0.01,
      wPost?.position ?? 0,
      (v) => v,
      (v) => v,
      (v) => v.toFixed(2),
      (model) => {
        this.mutateWPost((p) => {
          p.position = model;
        });
        this.emitGeometry();
      },
      EXACT_LINEAR_PRECISION,
      W_POSITION_WIDEN,
    );

    const scaleGroup = this.appendFourDSubGroup(details, "Post Scale W");
    const scaleInitial = wPost?.scale ?? 1;
    const scaleW = this.buildFourDRow(
      scaleGroup,
      "W",
      "Post Scale W",
      MIN_W_SCALE,
      MAX_W_SCALE,
      0.01,
      scaleInitial,
      (v) => Math.abs(v),
      // Magnitude-only, like Scale W: keep the current sign.
      (v) => ((this.editor?.geometry.w?.post?.scale ?? 1) < 0 ? -v : v),
      (v) => v.toFixed(2),
      (model) => {
        this.mutateWPost((p) => {
          p.scale = model;
        });
        this.emitGeometry();
      },
    );
    const [mirrorW] = this.buildMirrorRow(scaleGroup, [
      {
        label: "W",
        ariaLabel: "Mirror Post Scale W",
        pressed: scaleInitial < 0,
        onToggle: () => {
          const model = -(this.editor?.geometry.w?.post?.scale ?? 1);
          this.mutateWPost((p) => {
            p.scale = model;
          });
          this.syncFourDControls();
          this.emitGeometryAndCommit();
        },
      },
    ]);

    const rotationGroup = this.appendFourDSubGroup(details, "Post Rotation W");
    const rotationW = W_PLANES.map((plane, i) =>
      this.buildFourDRow(
        rotationGroup,
        W_PLANE_LABELS[i],
        `Post Rotation ${W_PLANE_LABELS[i]}`,
        radToDeg(MIN_W_ANGLE),
        radToDeg(MAX_W_ANGLE),
        1,
        wPost?.rotation?.[plane] ?? 0,
        exactDegrees,
        degToRad,
        (v) => `${displayDegrees(v)}°`,
        (model) => {
          this.mutateWPost((p) => {
            p.rotation = { ...p.rotation, [plane]: model };
          });
          this.emitGeometry();
        },
        EXACT_DEGREE_PRECISION,
      ),
    );

    const shearGroup = this.appendFourDSubGroup(details, "Post Shear W");
    const shearW = W_PLANES.map((plane, i) =>
      this.buildFourDRow(
        shearGroup,
        W_PLANE_LABELS[i],
        `Post Shear ${W_PLANE_LABELS[i]}`,
        MIN_W_SHEAR,
        MAX_W_SHEAR,
        0.01,
        wPost?.shear?.[plane] ?? 0,
        (v) => v,
        (v) => v,
        (v) => v.toFixed(2),
        (model) => {
          this.mutateWPost((p) => {
            p.shear = { ...p.shear, [plane]: model };
          });
          this.emitGeometry();
        },
      ),
    );
    return { positionW, scaleW, mirrorW, rotationW, shearW };
  }

  /** {@link mutateW} for the post's w-plane block: materializes `w` and
   * `w.post` only as the fired row needs them. */
  private mutateWPost(mutate: (p: WPostExtension) => void): void {
    this.mutateW((block) => {
      const post: WPostExtension = block.post ?? {};
      mutate(post);
      block.post = post;
    });
  }

  /**
   * Ensure the working `w` block exists, then run `mutate` to set exactly the
   * one field the fired slider owns — the sparse-write contract: untouched
   * fields must never be materialized, since their absence is what keeps an
   * unrelated edit from dragging a flat transform's `w` into existence, and
   * what lets `w.scale` keep meaning "derived" until the user actually sets
   * it (see `WExtension.scale`'s doc).
   */
  private mutateW(mutate: (w: WExtension) => void): void {
    const editor = this.editor;
    if (!editor) return;
    const w: WExtension = editor.geometry.w ?? {};
    mutate(w);
    editor.geometry.w = w;
  }

  /**
   * Keep the Scale W row tracking the live mean 3D contraction while
   * `w.scale` is UNSET (see `WExtension.scale`'s doc) — called after every 3D
   * scale slider edit; a no-op once the user has set an explicit Scale W,
   * since then it no longer derives from the 3D scale at all.
   */
  private refreshScaleWIfAuto(): void {
    const editor = this.editor;
    if (!editor || editor.geometry.w?.scale !== undefined) return;
    const derived = meanContraction(editor.geometry.scale);
    this.syncScaleWControl(editor.fourD, derived, true);
  }

  /** Keep the auto readout editable while guarding explicit W materialization. */
  private syncScaleWControl(
    controls: Pick<FourDControls, "scaleW" | "scaleWNote" | "mirrorW">,
    value: number,
    auto: boolean,
    refused = false,
  ): void {
    const { scaleW, scaleWNote, mirrorW } = controls;
    syncLinearEditorValue(scaleW, Math.abs(value), {
      min: MIN_W_SCALE,
      max: MAX_W_SCALE,
      step: 0.01,
    });
    if (refused) scaleW.numeric.setValue(Math.abs(value), { force: true });
    scaleW.readout.textContent = auto
      ? `${value.toFixed(2)} (auto)`
      : value.toFixed(2);
    const flat = value === 0;
    const canMirror = !flat && canAuthorScaleW(value);
    mirrorW.disabled = !canMirror;
    mirrorW.setAttribute("aria-pressed", String(value < 0));
    const domain = `0 to ${MAX_W_SCALE.toFixed(2)}`;
    scaleWNote.textContent =
      (refused
        ? `Scale W was not changed. Enter a magnitude from ${domain}. `
        : "") +
      (flat
        ? "A flat W axis has nothing to mirror."
        : !canMirror
          ? `To mirror W, first enter a Scale W magnitude from ${domain}. The ${auto ? "automatic" : "current"} value is unchanged.`
          : "");
  }

  private refuseScaleWEdit(): void {
    const editor = this.editor;
    if (!editor) return;
    this.syncScaleWControl(
      editor.fourD,
      editor.geometry.w?.scale ?? meanContraction(editor.geometry.scale),
      editor.geometry.w?.scale === undefined,
      true,
    );
  }

  /** Re-sync the 4D group's sliders/readouts to the current working geometry
   * — the 4D counterpart to the Position/Rotation/Scale/Shear loop and the
   * weight control's own re-sync in {@link syncEditor}. Never touches the
   * `<details>` open/closed state — see {@link buildFourDGroup}'s doc. */
  private syncFourDControls(): void {
    const editor = this.editor;
    if (!editor) return;
    const { w } = editor.geometry;
    const { fourD } = editor;

    const posV = w?.position ?? 0;
    syncLinearEditorValue(fourD.positionW, posV, {
      min: MIN_W_POSITION,
      max: MAX_W_POSITION,
      step: 0.01,
    });
    fourD.positionW.readout.textContent = posV.toFixed(2);

    const scaleAuto = w?.scale === undefined;
    const scaleV = w?.scale ?? meanContraction(editor.geometry.scale);
    this.syncScaleWControl(fourD, scaleV, scaleAuto);

    W_PLANES.forEach((plane, i) => {
      const rad = w?.rotation?.[plane] ?? 0;
      fourD.rotationW[i].numeric.setValue(exactDegrees(rad));
      fourD.rotationW[i].readout.textContent = `${displayDegrees(rad)}°`;
    });
    W_PLANES.forEach((plane, i) => {
      const val = w?.shear?.[plane] ?? 0;
      fourD.shearW[i].numeric.setValue(val);
      fourD.shearW[i].readout.textContent = val.toFixed(2);
    });

    const post = w?.post;
    const postPos = post?.position ?? 0;
    syncLinearEditorValue(fourD.post.positionW, postPos, {
      min: MIN_W_POSITION,
      max: MAX_W_POSITION,
      step: 0.01,
    });
    fourD.post.positionW.readout.textContent = postPos.toFixed(2);
    const postScale = post?.scale ?? 1;
    syncLinearEditorValue(fourD.post.scaleW, Math.abs(postScale), {
      min: MIN_W_SCALE,
      max: MAX_W_SCALE,
      step: 0.01,
    });
    fourD.post.scaleW.readout.textContent = postScale.toFixed(2);
    fourD.post.mirrorW.setAttribute("aria-pressed", String(postScale < 0));
    W_PLANES.forEach((plane, i) => {
      const rad = post?.rotation?.[plane] ?? 0;
      fourD.post.rotationW[i].numeric.setValue(exactDegrees(rad));
      fourD.post.rotationW[i].readout.textContent = `${displayDegrees(rad)}°`;
      const val = post?.shear?.[plane] ?? 0;
      fourD.post.shearW[i].numeric.setValue(val);
      fourD.post.shearW[i].readout.textContent = val.toFixed(2);
    });
  }

  private syncEditor(transform: Transform, transformCount: number): void {
    const editor = this.editor;
    if (!editor) return;
    editor.geometry = {
      position: clone3(transform.position),
      rotation: clone3(transform.rotation),
      scale: clone3(transform.scale),
      shear: clone3(transform.shear ?? [0, 0, 0]),
      weight: transform.weight ?? 1,
      w: cloneW(transform.w),
      // The post rides the sync too (raw presence, cloned deep) — an
      // undo/preset landing under a stable selection still carries it; its
      // rows follow in syncPostParts below.
      post: transform.post
        ? { m: [...transform.post.m], t: clone3(transform.post.t) }
        : undefined,
      // Raw again (see buildEditor): an undo back past the first Color edit
      // returns a transform with the keys gone, and the working copy has to
      // forget them too or the next unrelated edit would write them back.
      colorIndex: transform.colorIndex,
      colorSpeed: transform.colorSpeed,
      opacity: transform.opacity,
      finish: cloneFinish(transform.finish),
      surfacePattern: cloneSurfacePattern(transform.surfacePattern),
      optics: cloneSurfaceOptics(transform.optics),
    };
    // The working copy IS the document again, so the finish and pattern
    // keys go back to riding only on presence (see EditorState.finishTouched
    // / patternTouched).
    editor.finishTouched = false;
    editor.patternTouched = false;
    editor.opticsTouched = false;
    editor.opacityTouched = false;
    editor.postTouched = false;
    editor.postEmitter = transform.emitter !== undefined;
    this.syncPostParts();
    for (const channel of CHANNEL_ORDER) {
      const spec = CHANNELS[channel];
      editor.controls[channel].forEach((control, axis) => {
        const model = editor.geometry[channel][axis];
        syncLinearEditorValue(control, spec.toSlider(model), spec);
        control.readout.textContent = spec.format(model);
      });
    }
    editor.mirror.forEach((button, axis) => {
      button.setAttribute(
        "aria-pressed",
        String(editor.geometry.scale[axis] < 0),
      );
    });
    if (editor.weightControl) {
      const { weight } = editor.geometry;
      const span = weightSpan(weight);
      editor.weightControl.slider.max = String(weightToSlider(span.max));
      editor.weightControl.numeric.setBounds({ ...span, step: 0.01 });
      editor.weightControl.numeric.setValue(weight);
      editor.weightControl.readout.textContent = weight.toFixed(2);
    }
    if (editor.emitterSelect) {
      const choice = emitterSelectValue(transform.emitter);
      editor.emitterSelect.value = choice;
      const target = editor.target;
      if (editor.emitterShapeEditor && typeof target === "number") {
        this.syncAuthoredShapeEditor(
          editor.emitterShapeEditor,
          transform.emitter,
          choice,
          "emitter",
          (shape) => this.handlers?.onTransformEmitterShape(target, shape),
        );
      }
    }
    // The `typeof` narrows what the group's existence already guarantees (it
    // is built only for a numbered target) — and the derived slot is
    // re-resolved rather than reused, because adding or removing a map moves
    // every OTHER map's slot without moving the selection.
    if (editor.colorControls && editor.target !== null) {
      const color = editor.colorControls;
      const isFinal = editor.target === "final";
      const absentFinal = resolveFinalColor(null);
      color.derivedIndex = isFinal
        ? absentFinal.index
        : derivedColorIndex(editor.target as number, transformCount);
      const index = editor.geometry.colorIndex ?? color.derivedIndex;
      color.index.numeric.setValue(index);
      color.index.readout.textContent = index.toFixed(2);
      const speed =
        editor.geometry.colorSpeed ??
        (isFinal ? absentFinal.speed : DEFAULT_COLOR_SPEED);
      color.speed.numeric.setValue(speed);
      color.speed.readout.textContent = speed.toFixed(2);
      if (color.opacity !== null) {
        const opacity = editor.geometry.opacity ?? 1;
        color.opacity.numeric.setValue(opacity);
        color.opacity.readout.textContent = opacity.toFixed(2);
      }
    }
    this.syncFinishControls();
    this.syncPatternControls();
    this.syncFourDControls();

    // Radius changes also compensate the swirl weight. Keep weight-only
    // edits in place so a synchronous document refresh cannot replace the
    // focused radius field or interrupt its drag / trailing commit.
    const incoming = transform.variations ?? [];
    if (!variationsEqual(incoming, editor.variations)) {
      const retainRows = variationsEqual(incoming, editor.variations, true);
      editor.variations = incoming.map((v) => ({ ...v }));
      if (retainRows) {
        editor.variationControls.forEach((control, index) => {
          const weight = editor.variations[index].weight;
          syncLinearEditorValue(control, weight, {
            min: VARIATION_WEIGHT_MIN,
            max: VARIATION_WEIGHT_MAX,
            step: 0.05,
          });
          control.readout.textContent = weight.toFixed(2);
        });
      } else {
        this.renderVariationRows();
        this.refreshAddOptions();
      }
    }
  }

  private onAxisInput(
    channel: Channel,
    axis: number,
    sliderValue: number,
  ): void {
    const editor = this.editor;
    if (!editor) return;
    const spec = CHANNELS[channel];
    const model = spec.fromSlider(sliderValue, editor.geometry[channel][axis]);
    editor.geometry[channel][axis] = model;
    editor.controls[channel][axis].readout.textContent = spec.format(model);
    // Scale W tracks the live mean 3D contraction while unset (see
    // WExtension.scale's doc) — keep it in sync with every 3D scale edit.
    if (channel === "scale") this.refreshScaleWIfAuto();
    this.emitGeometry();
  }

  /** Flip one axis's scale sign. No refreshScaleWIfAuto here: the
   * derived Scale W is the MEAN of the |components|, unchanged by a sign
   * flip. */
  private onMirrorToggle(axis: number): void {
    const editor = this.editor;
    if (!editor) return;
    const model = -editor.geometry.scale[axis];
    editor.geometry.scale[axis] = model;
    editor.controls.scale[axis].readout.textContent =
      CHANNELS.scale.format(model);
    editor.mirror[axis].setAttribute("aria-pressed", String(model < 0));
    this.emitGeometryAndCommit();
  }

  /** Flip Scale W's sign — the 4D group's counterpart to
   * {@link onMirrorToggle}. While `w.scale` is unset (auto), this negates
   * the DERIVED mean and materializes it as the explicit value, exactly
   * like a slider nudge would: "derived but mirrored" isn't representable
   * in the sparse model, whose absent-scale state always means the
   * positive mean (see `WExtension.scale`). */
  private onMirrorWToggle(): void {
    const editor = this.editor;
    if (!editor) return;
    const current =
      editor.geometry.w?.scale ?? meanContraction(editor.geometry.scale);
    if (!canAuthorScaleW(current)) {
      this.refuseScaleWEdit();
      return;
    }
    const model = -current;
    this.mutateW((block) => {
      block.scale = model;
    });
    this.syncScaleWControl(editor.fourD, model, false);
    this.emitGeometryAndCommit();
  }

  private onWeightInput(sliderValue: number): void {
    this.onWeightValueInput(sliderToWeight(sliderValue));
  }

  /** Exact-value counterpart to the logarithmic range's position adapter. */
  private onWeightValueInput(weight: number): void {
    const editor = this.editor;
    // The weight slider only exists for a numbered transform, so its control is
    // always present when this fires; the guard just satisfies the nullable type.
    if (!editor || !editor.weightControl) return;
    editor.geometry.weight = weight;
    editor.weightControl.readout.textContent = weight.toFixed(2);
    this.emitGeometry();
  }

  /**
   * Author this map's palette slot. Writing the working copy is exactly what
   * MATERIALIZES the optional field: until a slider fires this, the row has
   * only been displaying `chaos-game.ts`'s derived slot and the transform
   * carries no `colorIndex` key at all (see {@link buildColorControls} and
   * {@link emitGeometry}).
   */
  private onColorIndexInput(value: number): void {
    const editor = this.editor;
    // The Color rows only exist for a numbered transform, so their controls
    // are always present when this fires; the guard satisfies the nullable type.
    if (!editor || !editor.colorControls) return;
    editor.geometry.colorIndex = value;
    editor.colorControls.index.readout.textContent = value.toFixed(2);
    this.emitGeometry();
  }

  /** Author this map's color speed — {@link onColorIndexInput}'s twin, and
   * likewise the only path that materializes the key. */
  private onColorSpeedInput(value: number): void {
    const editor = this.editor;
    if (!editor || !editor.colorControls) return;
    editor.geometry.colorSpeed = value;
    editor.colorControls.speed.readout.textContent = value.toFixed(2);
    this.emitGeometry();
  }

  /** Author this map's plot opacity. Like the pair above, moving the row is
   * what materializes the key; returning it to 1 (fully visible) clears the
   * working copy, and {@link emitGeometry} then REMOVES the document's key
   * (see EditorState.opacityTouched). */
  private onOpacityInput(value: number): void {
    const editor = this.editor;
    if (!editor || !editor.colorControls?.opacity) return;
    editor.geometry.opacity = value < 1 ? value : undefined;
    editor.opacityTouched = true;
    editor.colorControls.opacity.readout.textContent = value.toFixed(2);
    this.emitGeometry();
  }

  /** Emit one discrete editor mutation and then settle the target that owned
   * it. Capture before the mutation callback: an application handler may
   * synchronously refresh or clear the editor after accepting the geometry,
   * but the commit still belongs to the action that just fired. */
  private emitGeometryAndCommit(): void {
    const target = this.editor?.target;
    if (target === undefined) return;
    this.emitGeometry();
    this.handlers?.onTransformCommit(target);
    this.refreshAddOptions();
  }

  /** Commit whichever transform the current editor represents. Used only by
   * the delegated trailing `change` listener for range controls. */
  private commitGeometry(): void {
    const target = this.editor?.target;
    if (target === undefined) return;
    this.handlers?.onTransformCommit(target);
    this.refreshAddOptions();
  }

  /** Push the editor's current geometry back to the matching handler — the final
   * transform gets no selection weight, a regular transform does. */
  private emitGeometry(): void {
    const editor = this.editor;
    if (!editor) return;
    const base = {
      position: clone3(editor.geometry.position),
      rotation: clone3(editor.geometry.rotation),
      scale: clone3(editor.geometry.scale),
      shear: clone3(editor.geometry.shear),
      variations: editor.variations.map((v) => ({ ...v })),
      // Sparse by construction: only include `w` when the working copy
      // actually has one, so a transform the user never touched the 4D group
      // on emits geometry with NO `w` key at all — not `undefined`, not `{}`
      // — keeping it byte-identical through an unrelated edit (see
      // WExtension's docs: absence is the flat/identity state). Cloned again
      // here (like the plain Vec3 channels above) so the emitted object never
      // aliases the editor's own live-mutated working copy.
      ...(editor.geometry.w !== undefined
        ? { w: cloneW(editor.geometry.w) }
        : {}),
      // The post, sparse exactly like `w`: present-only, cloned, so an
      // imported post rides every edit and an unauthored one emits no key
      // (state.ts's updateTransform merges — absence preserves absence).
      // Once a Post row has moved, an identity post is emitted as an
      // explicit `post: undefined` — the finish idiom: omission would
      // leave the document's old post in place under the merge.
      ...(editor.geometry.post !== undefined
        ? {
            post: {
              m: [...editor.geometry.post.m],
              t: clone3(editor.geometry.post.t),
            },
          }
        : editor.postTouched
          ? { post: undefined }
          : {}),
    };
    if (editor.target === "final") {
      // The lens's color pair, sparse like the base map's below: absent until
      // a Color slider moves. Speed returning to 0 — the lens's classic, no
      // recolor (`resolveFinalColor`) — REMOVES the key, since
      // setFinalTransform replaces the lens and omission is removal there.
      const finalSpeed = editor.geometry.colorSpeed;
      this.handlers?.onFinalTransformGeometry({
        ...base,
        ...(editor.geometry.colorIndex !== undefined
          ? { colorIndex: editor.geometry.colorIndex }
          : {}),
        ...(finalSpeed !== undefined && finalSpeed !== 0
          ? { colorSpeed: finalSpeed }
          : {}),
      });
    } else {
      this.handlers?.onTransformGeometry(editor.target, {
        ...base,
        weight: editor.geometry.weight,
        // Sparse exactly like `w` above, and load-bearing for the same
        // reason: these keys are emitted ONLY once the user has moved their
        // slider. Selecting a map, dragging its guide box, or editing any
        // other row leaves an unauthored map with NO colorIndex / colorSpeed
        // key — `state.ts`'s updateTransform merges, so an absent key
        // preserves absence, and absence is what keeps the derived slot (and
        // every scene saved before this field existed) byte-identical
        // through the round trip. See `types.ts`'s field docs.
        ...(editor.geometry.colorIndex !== undefined
          ? { colorIndex: editor.geometry.colorIndex }
          : {}),
        ...(editor.geometry.colorSpeed !== undefined
          ? { colorSpeed: editor.geometry.colorSpeed }
          : {}),
        // Opacity, sparse like the pair, plus the finish idiom's explicit
        // removal once touched: the row back at 1 must DELETE the key.
        ...(editor.geometry.opacity !== undefined
          ? { opacity: editor.geometry.opacity }
          : editor.opacityTouched
            ? { opacity: undefined }
            : {}),
        // Sparse like the pair above while the group is untouched. Once a
        // finish slider or the bundle select has fired, the working copy is
        // the truth — and an EMPTY one is emitted as an explicit
        // `finish: undefined` rather than omitted, because omission would
        // leave the document's old finish in place under updateTransform's
        // merge, and dragging the last field back to classic has to REMOVE
        // the key (persist writes nothing for an undefined finish, so the
        // saved scene is byte-identical to one that never authored it).
        // See EditorState.finishTouched.
        ...(editor.geometry.finish !== undefined
          ? { finish: cloneFinish(editor.geometry.finish) }
          : editor.finishTouched
            ? { finish: undefined }
            : {}),
        // The pattern's twin: the object materializes only once a family
        // (or a material starting point) is picked, and once touched an
        // EMPTY working copy is emitted as an explicit
        // `surfacePattern: undefined` so returning the family to none
        // REMOVES the document's own key through the same merge. See
        // EditorState.patternTouched.
        ...(editor.geometry.surfacePattern !== undefined
          ? {
              surfacePattern: cloneSurfacePattern(
                editor.geometry.surfacePattern,
              ),
            }
          : editor.patternTouched
            ? { surfacePattern: undefined }
            : {}),
        // The optics' twin: the object materializes only once a bundle
        // names the model (or an optics row drags it into being), and once
        // touched an EMPTY working copy is emitted as an explicit
        // `optics: undefined` so returning to classic REMOVES the
        // document's own key through the same merge. See
        // EditorState.opticsTouched.
        ...(editor.geometry.optics !== undefined
          ? { optics: cloneSurfaceOptics(editor.geometry.optics) }
          : editor.opticsTouched
            ? { optics: undefined }
            : {}),
      });
    }
  }

  private setHelpLines(lines: string[]): void {
    this.helpText.replaceChildren();
    for (const line of lines) {
      const div = this.doc.createElement("div");
      div.textContent = line;
      this.helpText.appendChild(div);
    }
  }
}

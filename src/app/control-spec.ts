import {
  GLASS_LOOKS,
  GLASS_RANGES,
  GLASS_SURROUNDINGS,
  resolveGlass,
} from "../fractal/glass";
import { setGlass } from "./state";
import type {
  ColorMode,
  FourDColorMode,
  ShapeTrap,
  ShapeTrapMode,
  SymmetryPlane,
} from "../fractal/types";
import { DEFAULT_SHAPE_TRAP_THRESHOLD } from "../fractal/shape-trap";
import {
  authoredShapeComposerDraft,
  defaultAuthoredShape,
} from "./authored-shape";
import {
  buildColorModeLUT,
  colorModeUsesRampPalette,
  fourDColorModeUsesRampPalette,
} from "../fractal/color";
import type { RenderColorInputs } from "../fractal/color";
import {
  buildPaletteLUT,
  CUSTOM_PALETTE_ID,
  resolvePalette,
} from "../fractal/palette";
import type { PaletteSelection } from "../fractal/palette";
import type { FlameWorkerCommand } from "./flame-worker-core";
import type { VoxelWorkerCommand } from "./voxel-worker-core";
import {
  LATTICE_CELL_SCALE_DEFAULT,
  LATTICE_CELL_SCALE_MAX,
  LATTICE_CELL_SCALE_MIN,
  hexToRgb01,
} from "./constants";
import {
  BUNDLED_TILING_CLIP_SHAPES,
  bundledShapeEntry,
  bundledShapeForShape,
  bundledTrapForShape,
  type BundledShapeKind,
  type BundledTrapKind,
} from "./bundled-shapes";
import { isLatticeTilingSpec, TILING_GROUPS } from "../fractal/tiling";
import { FINITE_SOLID_GENERAL_MAX_LEVEL } from "../fractal/finite-solid";
import {
  MENGER_TWIST_DEFAULTS,
  MENGER_TWIST_MAX_LEVELS,
} from "../fractal/menger-twist";
import { SPHERE_INVERSION_SEED_KINDS } from "../fractal/sphere-inversion";
import {
  DEFAULT_FLOOR_PENTAGRID,
  PENTAGRID_GROUT_MAX,
  PENTAGRID_GROUT_MIN,
  PENTAGRID_ROTATION_PERIOD_DEG,
  resolveFloorPentagrid,
  type FloorPentagrid,
  type PentagridColorRule,
  type PentagridPalette,
} from "../fractal/pentagrid-floor";
import {
  defaultSphairahedronBlock,
  sphairahedronFamilyValue,
  sphairahedronFieldRange,
  sphairahedronFieldValue,
  sphairahedronIsFinite,
  withSphairahedronFamily,
  withSphairahedronField,
  withSphairahedronFinite,
  type SphairahedronNumericField,
} from "./sphairahedron-controls";
import type { SphairahedronAuthored } from "../fractal/sphairahedron";
import {
  defaultSphereInversionBlock,
  sphereInversionArrangementValue,
  sphereInversionFieldRange,
  sphereInversionFieldValue,
  sphereInversionMaterialValue,
  sphereInversionSeedKindValue,
  withSphereInversionMaterial,
  withSphereInversionArrangement,
  withSphereInversionField,
  withSphereInversionSeedKind,
  type SphereInversionNumericField,
} from "./sphere-inversion-controls";
import { clamp } from "../fractal/vec";
import { setChainTwistField } from "./state";
import {
  DEFAULT_FLAME_PALETTE,
  DEFAULT_SOLID_PALETTE,
  FLAME_ITERATION_DETENTS,
  MAX_COLOR_GAMMA,
  PARAM,
  POINT_COUNT_DETENTS,
  nearestFlameIterationDetentIndex,
  nearestLogDetentIndex,
  resolveBalloonPalette,
  setAdaptiveResolution,
  setAutoUpdate,
  setBackgroundFlamePaletteId,
  setBackgroundMode,
  setBackgroundShape,
  setBalloonEcho,
  setBalloonPaletteId,
  setBalloonRadius,
  setBalloonTintStrength,
  setColorGamma,
  setCondensationDepthBand,
  setColorMode,
  setExportScale,
  setFlameEstimatorCurve,
  setFlameEstimatorMinimumRadius,
  setFlameEstimatorRadius,
  setFlameExposure,
  setFlameGamma,
  setFlameIterations,
  setFlamePaletteId,
  setFlameSupersample,
  setFlameVibrancy,
  setFlameHighlight,
  setFlameHighlightPower,
  setFogDensity,
  setFogTintStrength,
  setFourDColor,
  setFourDDepthFade,
  setGlowBrightness,
  setGroundPlane,
  setMorphDetail,
  setNumPoints,
  setPointSize,
  setRampPaletteId,
  setRenderStyle,
  setShowGuides,
  setSolidAmbient,
  setSolidEnvLight,
  setSolidFloorEmission,
  setSolidFloorEnabled,
  setSolidFloorPaletteTie,
  setSolidFloorPentagrid,
  setSolidFloorPattern,
  setSolidFloorTileScale,
  setSolidIterations,
  setSolidLightAzimuth,
  setSolidLightElevation,
  setSolidPaletteId,
  setSolidResolution,
  setSolidThreshold,
  setSurfaceAmbient,
  setSurfaceAntialiasSamples,
  setSurfaceColorSource,
  setSurfaceColorSpeed,
  setSurfaceDepthOfField,
  setSurfaceEnvLight,
  setSurfaceFloorEmission,
  setSurfaceFloorPaletteTie,
  setSurfaceFloorPentagrid,
  setSurfaceFloorPattern,
  setSurfaceFloorTileScale,
  setSurfaceLightAzimuth,
  setSurfaceLightElevation,
  setSurfacePaletteId,
  setFiniteSolid,
  setSphereInversion,
  setSphairahedron,
  setMengerTwist,
  setMengerTwistField,
  setTiling,
  SOLID_ITERATION_DETENTS,
  SURFACE_ANTIALIAS_DETENTS,
  setShapeTrap,
  systemIsNonFlat,
  updateShapeTrap,
  setSymmetryPlane,
  setSymmetryOrder,
  setSymmetryTwist,
} from "./state";
import type {
  AppState,
  BalloonPaletteSelection,
  ExportScale,
  MorphDetail,
  RenderStyle,
  SolidParams,
  SurfaceColorSource,
  SurfaceFloorPattern,
  SurfaceParams,
} from "./state";
import type { BackgroundMode, BackgroundShape } from "./background";

/** One definition of the Surface sources that sample `surface.paletteId`.
 * Shared by LUT construction and the bespoke Custom-stop effect in main.ts so
 * adding a source cannot leave a live Surface session with a stale LUT. */
export function surfaceColorSourceUsesOwnPalette(
  source: SurfaceColorSource,
): boolean {
  return (
    source === "palette" ||
    source === "rings" ||
    source === "sheets" ||
    source === "shapeTrap"
  );
}

/**
 * Declarative specs for the panel's SIMPLE SCALAR controls: every static
 * slider/select/checkbox that binds one `index.html` input to one `AppState`
 * field, with an optional readout label, an optional view guard, and optional
 * post-apply side effects (scene pushes, render-worker forwards). From this
 * one table:
 *
 * - `Ui` derives its element lookups (the constructor still throws on a
 *   missing element, so ui.test.ts's index.html coverage test keeps its
 *   teeth), its listener registrations, and its `updateLabels` sync.
 * - `main.ts` derives the single generic handler: view guard →
 *   `beginSceneEdit` for document edits → {@link applyScalarControl} →
 *   label sync → the spec's {@link ControlEffect}.
 *
 * Adding a new scalar setting is one entry here plus one `index.html` row. The
 * bespoke dynamic widgets — the transform list/editor, variation rows, the 4D
 * editor group, the legend, and the live orbit/tumble/slice view controls
 * (which bind to main.ts closure state, not AppState; their camera/FourDPose
 * snapshots are Saved view framing) — stay
 * hand-built in ui.ts. Slider min/max/step still live on each `index.html`
 * row, but their ranges are now single-sourced by state.ts's `PARAM` table and
 * pinned against it by a ui.test.ts test — the log-scaled point count /
 * color-contrast sliders and the detent-indexed flame quality slider map their
 * own domains onto those ranges via the helpers below.
 *
 * This table owns scalar binding and effects, not panel placement. Before an
 * entry is added or moved, classify its conceptual home, consumers, lifetime,
 * and edit behavior under the four-family contract in `docs/panel-ia.md`.
 */

/**
 * Log-scale mapping for the color-contrast slider: position `v` in `[-1, 1]`
 * maps to gamma in `[MIN_COLOR_GAMMA, MAX_COLOR_GAMMA]` via `MAX_COLOR_GAMMA
 * ** v`. Works because `MIN_COLOR_GAMMA === 1 / MAX_COLOR_GAMMA`, which puts
 * neutral gamma `1.0` exactly at the slider's center (`v = 0`) and mirrors
 * the low/high halves logarithmically, so "spread the low end" and "spread
 * the high end" get equal-feeling ranges of travel either side of neutral.
 */
function sliderToColorGamma(v: number): number {
  return MAX_COLOR_GAMMA ** v;
}
function colorGammaToSlider(gamma: number): number {
  return Math.log(gamma) / Math.log(MAX_COLOR_GAMMA);
}

/**
 * Format an iteration count for display: millions with one decimal below 1e9 —
 * the flame progress line's long-standing look, e.g. "20.0M" — and billions
 * with up to two decimals at 1e9 and above, trailing zeros (and a bare
 * trailing dot) trimmed, e.g. "1.5B", "2B". Without the billions branch a
 * GPU-scale budget would print as an unreadable "2000.0M"; a display concern,
 * not app state, so it lives here rather than state.ts. Shared by the flame
 * Quality label below and ui.ts's `setFlameProgress` — the solid render is
 * CPU-only and out of scope, so `setSolidProgress` keeps its own
 * plain-millions format.
 */
export function formatIterationCount(n: number): string {
  if (n >= 1_000_000_000) {
    const billions = (n / 1_000_000_000).toFixed(2).replace(/\.?0+$/, "");
    return `${billions}B`;
  }
  return `${(n / 1_000_000).toFixed(1)}M`;
}

/** Resolve a range input's integer detent index defensively. */
function detentValue(raw: string, detents: readonly number[]): number {
  const parsed = Number(raw);
  const index = Number.isFinite(parsed)
    ? Math.max(0, Math.min(detents.length - 1, Math.round(parsed)))
    : 0;
  return detents[index];
}

/**
 * The scene methods scalar-control effects may touch — a narrow structural
 * subset of `FractalScene` (scene.ts implements it by shape) so this module
 * never imports Three.js and stays unit-testable with a plain mock.
 */
export interface ControlSceneEffects {
  setPointSize(multiplier: number): void;
  setRenderStyle(style: RenderStyle): void;
  setGlowExposure(factor: number): void;
  setGuidesVisible(showGuides: boolean): void;
  setFourDDepthFade(on: boolean): void;
  setSolidParams(params: SolidParams): void;
  /** The surface tracer's live uniforms — lighting + color-source
   * dispatch, all read every frame; see {@link SurfaceParams}. */
  setSurfaceParams(params: SurfaceParams): void;
  /** Toggle Surface's retained-frame depth-of-field presentation without
   * invalidating or restarting the expensive trace. */
  setSurfaceDepthOfField(on: boolean): void;
  /** The surface tracer's 256x3 color LUT for the palette/height/radius
   * colorSources (see {@link surfaceColorLUT}) — uploaded once per change,
   * unlike `setSurfaceParams`' every-frame uniforms. */
  setSurfaceColorLUT(lut: Float32Array): void;
  /** Toggle the balloon echo — see `scene.ts`'s
   * `setBalloonEchoEnabled`. */
  setBalloonEchoEnabled(on: boolean): void;
  /** Set the balloon echo's normalized radius — see `scene.ts`'s
   * `setBalloonEchoRadius`. Also called every tick of the "Inflate" sweep
   * (`main.ts`'s `onBalloonInflate`), so it must stay cheap when the value
   * hasn't actually changed (the scene method's own equality guard). */
  setBalloonEchoRadius(rMult: number): void;
  /** Set the SURFACE balloon's normalized radius — see `scene.ts`'s
   * `setSurfaceBalloonRadius`, whose uniform-only cheap path makes it
   * safe per drag tick. The on/off TOGGLE has no scene effect here on
   * purpose: it is applied by the surface session re-enter
   * (`restartSurfaceRender`), which re-derives routing + grid + variant +
   * uniforms from state in one sweep. */
  setSurfaceBalloonRadius(rMult: number): void;
  /** Store the document's shape-trap block — the trap sliders' live
   * cheap path (uniforms / next frame spec, no recompile); see
   * `scene.ts`'s `setSurfaceShapeTrap`. */
  setSurfaceShapeTrap(trap: ShapeTrap | null): void;
  /** Set the balloon tint — `tint` an rgb01 tuple, `strength` its 0..1
   * blend weight; see `scene.ts`'s `setBalloonTint`. ONE method for the
   * Points, Solid, and Surface scene renderers; the one shared editor reaches
   * the same state/push. Uniform/spec writes only — unlike Surface's on/off
   * toggle this needs no session re-enter, because tint lives inside the
   * already-compiled SURFACE_BALLOON arm. */
  setBalloonTint(tint: [number, number, number], strength: number): void;
  /** Replace the balloon-only LUT in the Points, Solid, and Surface scene
   * arms. `null` is the explicit Inherit signal. */
  setBalloonPalette(lut: Float32Array | null): void;
  /** Set the depth-fog density multiplier — see `scene.ts`'s
   * `setFogDensity`. Pushes the GLSL/WGSL uniform on both surface tracers
   * and re-derives the points explorer's fog band and the balloon echo's
   * radial fade, all from the one stored value. */
  setFogDensity(v: number): void;
  /** Set the fog tint — `tint` an rgb01 tuple, `strength` its 0..1 blend
   * weight; see `scene.ts`'s `setFogTint`. Pushes
   * `uFogTint`/`uFogTintStrength` to both surface tracers and the solid
   * render's voxel raymarcher, then re-derives the points explorer's fog
   * color — the same push-to-both pattern as {@link setFogDensity}. */
  setFogTint(tint: [number, number, number], strength: number): void;
}

/**
 * The app capabilities a control's post-apply effect may invoke — implemented
 * exactly once in main.ts by closures over the scene, the two render workers,
 * and the regenerate/recolor refreshers. Keeping effects as data here (rather
 * than per-control handler bodies in main.ts) is the point of the table: the
 * per-control worker semantics live next to the control they belong to.
 */
export interface ControlEffects {
  scene: ControlSceneEffects;
  /** Forward a command to the flame render worker (no-op while inactive). */
  postFlame(command: FlameWorkerCommand): void;
  /** Forward a command to the solid render worker (no-op while inactive). */
  postVoxel(command: VoxelWorkerCommand): void;
  /** Whether the active fixed-dimension Flame/Solid session can accept a
   * symmetry command from the current document. False keeps every edit
   * staged after a 3D/4D crossing until Points regeneration and re-entry. */
  activeRendererAcceptsSymmetryEdit(): boolean;
  /**
   * Re-run the tone-map on the main thread over the live shared flame
   * buckets, when the session is shared-memory — the change lands instantly,
   * even mid-chunk, when the worker couldn't service a command anyway.
   * Returns false when the session isn't shared, so the caller falls back to
   * forwarding a worker command instead (the worker owns the tone-map there).
   */
  presentSharedFlameFrame(): boolean;
  /** `regenerate()` gated on `state.autoUpdate` — for controls that reshape
   * the live point cloud, not just a render-only setting. */
  regenerateIfAutoUpdate(): void;
  /** The subject-block edition of the above: the landing also arms the
   * camera fit (the object is replaced wholesale — the preset-load rule).
   * Slider ticks keep the plain form; the fit would fight the authoring
   * hand. */
  regenerateSubjectFitIfAutoUpdate(): void;
  /** Resume a document-true Points request when Auto-update is switched back
   * on after manual edits. Unlike `regenerateIfAutoUpdate`, this preference
   * edit does not itself make a settled cloud stale. */
  resumePointAutoUpdate(): void;
  /** Apply Balloon to the landed Points geometry. A lattice cloud stays
   * dormant until finite or ordinary replacement geometry lands. */
  syncPointBalloonEcho(enabled: boolean): void;
  /**
   * Re-derive the Surface mode button's eligibility gate from the current
   * document — for effects whose edit can move the system across an
   * analyzer seam without passing through main.ts's refreshUi: the
   * symmetry controls flip the document's flatness (a w-plane or a twist)
   * and close the Mandelbulb arm (order > 1). Cheap per input event —
   * `deriveSurfaceEligibility` is the probe-free marchability arithmetic
   * plus a few DOM writes on the mode button.
   */
  refreshSurfaceEligibility(): void;
  /** Rebuild the 3D cloud's color buffer over the cached chaos-game run
   * (never re-runs the game). */
  recolor(): void;
  /** Re-point the 4D shader's color source, re-baking the per-point
   * attribute for the baked modes — the 4D sibling of `recolor`. */
  applyFourDColor(): void;
  /** Restart the whole solid render session (a fresh worker, exactly like a
   * Render click) — the resolution slider's only path to a new grid while
   * active, since a grid's dimensions are fixed at allocation. */
  restartSolidRender(): void;
  /** Apply a Solid tiling edit against the ACTIVE session dimension. A
   * document/session dimension mismatch preserves the existing frame until
   * Points regeneration and renderer re-entry. */
  applySolidTilingEdit(): void;
  /**
   * Re-resolve the authored tiling against the current document and install
   * or clear the dimension-appropriate Solid application arm. Flat Solid is
   * material-only/live; 4D clears material tiling because its replacement
   * worker bakes the images into density.
   */
  syncSolidTiling(): void;
  /** Restart the whole flame render session — the Export-size select's only
   * path to a new accumulation while a flame render is active, since the
   * histogram/shared-frame dimensions are fixed at `start`; the flame twin
   * of {@link restartSolidRender}. */
  restartFlameRender(): void;
  /** Restart Flame for a space-tiling edit while retaining its source seed
   * and any session-learned CPU fallback across the replacement worker. */
  restartFlameTilingRender(): void;
  /** Update the mirrored lattice's resolved half-cell on the active Surface
   * session without rebuilding its baked kind/clip source. Both engines
   * consume the new scale on the next frame. */
  setSurfaceLatticeScale(cellScale: number): void;
  /** Re-enter the surface session for a variant-level change (such as the
   * balloon toggle) or a new settle budget (antialias samples); a no-op
   * outside surface mode. The surface sibling of {@link restartFlameRender}. */
  restartSurfaceRender(): void;
  /**
   * Apply the CURRENT `state.background` source to every renderer: a resolved
   * gradient for the gradient modes, or coordination of the transient image
   * source for Flame. An app-level callback rather than a
   * {@link ControlSceneEffects} method on purpose: main.ts owns the live
   * backdrop value (the crossfade tween interpolates from it), so every push
   * must route through its one owner — a direct scene call here would desync
   * the tween's `from` endpoint.
   */
  applyBackground(): void;
  /**
   * Re-derive the `"auto"` backdrop after an edit that may have moved the
   * palette it tracks — the palette selects call this beside their own
   * forwards. A guarded no-op for every other background mode, and
   * value-guarded in main.ts, so calling it for an INACTIVE render's palette
   * costs nothing; same one-owner routing as {@link applyBackground}.
   */
  trackAutoBackground(): void;
  /**
   * Cancel an in-flight "Inflate" sweep (`main.ts`'s `onBalloonInflate`),
   * if one is running. The balloon echo's checkbox and radius-slider
   * effects call this so a genuine user edit — drag the slider, or turn the
   * echo off — takes over from the replay instead of being overwritten by
   * its next tick. Safe to call with no sweep active (a no-op). The sweep's
   * OWN per-frame push writes state/scene directly rather than through this
   * table's `onScalarControl` pipeline, so it can never reach (and cancel)
   * itself.
   */
  cancelBalloonSweep(): void;
  /**
   * Settle a sphere-inversion block edit everywhere the block reaches
   * outside the panel: the Flame/Solid refusal on the mode buttons'
   * tooltips, the flame-backdrop placeholder, the transform editor's
   * dormant notes, and a live Surface session, which RESTARTS only when
   * the block's authored JSON differs from the one it entered with.
   */
  syncSphereInversion(): void;
  /**
   * Settle a Menger-carve block edit everywhere the block reaches outside
   * the panel: the transform sections' dormancy notes, the 4D rows'
   * visibility, the Flame/Solid refusal, and a live Surface session
   * (which restarts — the block is fixed at session create).
   */
  syncMengerTwist(): void;
  /**
   * Settle a sphairahedron block edit everywhere the block reaches outside
   * the panel: the Flame/Solid refusal on the mode buttons' tooltips, the
   * transform sections' dormancy notes, and a live Surface session, which
   * RESTARTS only when the block's authored JSON differs from the one it
   * entered with (the sphere-inversion restart's comparison; the
   * construction is fixed at create).
   */
  syncSphairahedron(): void;
}

/**
 * A control's post-apply side effects. Runs after the reducer and the label
 * sync, reading the SETTLED state (so a clamping/rounding reducer's value is
 * what gets forwarded, exactly as the hand-written handlers did). `previous`
 * is the pre-edit state, for effects that must fire only on a real change.
 */
export type ControlEffect = (
  state: AppState,
  fx: ControlEffects,
  previous: AppState,
) => void;

interface ScalarControlBase {
  /** id of the control's static input/select element in index.html. */
  id: string;
  /** Optional readout: element id + its text derived from state. */
  label?: { id: string; text(state: AppState): string };
  /**
   * The view whose panel shows this control: its handler no-ops in the other
   * view, belt-and-braces mirroring of the hidden row (see ui.ts's
   * updateLabels gating), so a stray event can't mutate a concern that isn't
   * even on screen. Omitted = live in both views.
   */
  view?: "flat" | "nonFlat";
  /**
   * `false` for AppState fields that never enter the encoded scene document
   * (see persist.ts's SceneSnapshot): no undo checkpoint, no debounced save.
   * Omitted = the edit routes through main.ts's beginSceneEdit.
   */
  persisted?: false;
  /** Post-apply side effects; see {@link ControlEffect}. */
  effect?: ControlEffect;
}

/** The semantic, model-domain companion to one range input. Range inputs may
 * carry a presentation-domain value (a detent index or logarithmic position),
 * while an exact numeric editor must always expose the value the document and
 * reducers actually store. */
export interface NumericControlSpec {
  /** Accessible name for the numeric input; independent of visual units. */
  accessibleLabel: string;
  min: number;
  max: number;
  step: number;
  /** Discrete model values when ordinary `step` arithmetic is insufficient. */
  allowedValues?: readonly number[];
  /** Suggested decimal precision for display/edit synchronization. */
  precision?: number;
  /** Require exact entry to land on the semantic step grid. */
  enforceStep?: boolean;
  /** Typed entry outside the span widens the span instead of refusing —
   * `range-number-control.ts`'s `widenToDraft`. Only where the span is a
   * convenience affordance narrower than the value's real domain (the
   * sphairahedron J rows, the sphere-inversion seed rows): a row whose
   * span IS the resolver's domain (the region-scoped moduli) refuses
   * instead, which is honest there. */
  widenToDraft?: boolean;
  /** Presentation mapping for a retained slider. Omitted means identity. */
  rangeToNumber?: (raw: number) => number;
  numberToRange?: (value: number) => number;
  /** A state-dependent span replacing `min`/`max` in the updateLabels sync
   * direction, which still widens it to the shown value and also moves the
   * range element's own min/max. For controls whose public range depends on
   * the document (a sphere-inversion seed's kind or dimension). */
  bounds?: (state: AppState) => { min: number; max: number };
  read(state: AppState): number;
  apply(state: AppState, value: number): AppState;
}

interface ValueControlBase extends ScalarControlBase {
  /** The element's `value` derived from state (slider mappings included) —
   * the updateLabels sync direction. */
  read(state: AppState): string;
  /** Parse the element's raw `value` and apply the edit through a reducer. */
  apply(state: AppState, raw: string): AppState;
}

/** A select: its option value is already the semantic model value. */
export interface SelectControlSpec extends ValueControlBase {
  kind: "select";
}

/** A range: slider-domain behavior plus a required exact model-domain
 * numeric companion. */
export interface RangeControlSpec extends ValueControlBase {
  kind: "range";
  numeric: NumericControlSpec;
  /**
   * Commit-on-release effect: fired once when a range's drag ENDS — the
   * input's `change` event — unlike `effect`, which fires on every `input`
   * event during the drag itself. For a control whose live `effect` is
   * deliberately absent (or deliberately cheap) because its true cost
   * belongs at the end of the gesture, not on every intermediate tick — e.g.
   * numPointsSlider deferring the actual regenerate to release. Only
   * meaningful for `kind: "range"`: a `select`/checkbox already reports a
   * single settled `change` with nothing to distinguish it from, so they
   * have no equivalent. main.ts's onScalarControl runs `commit` INSTEAD of
   * `apply`/`effect` on the commit phase — the drag's own `input` events
   * already applied the settled value, so commit never re-applies state or
   * cuts a second undo checkpoint.
   */
  commit?: ControlEffect;
}

export type ValueControlSpec = SelectControlSpec | RangeControlSpec;

/** A checkbox: the element's `checked` flag carries the edit. */
export interface ToggleControlSpec extends ScalarControlBase {
  kind: "checkbox";
  read(state: AppState): boolean;
  apply(state: AppState, checked: boolean): AppState;
}

export type ScalarControlSpec = ValueControlSpec | ToggleControlSpec;

/**
 * Apply a control's raw DOM input (`value` string for range/select, `checked`
 * boolean for checkbox) to state through the spec's own parse + reducer.
 * `source: "number"` selects a range's semantic numeric path instead, so a
 * future exact editor can submit a model value without pretending it is the
 * range's detent index/logarithmic position. The default preserves every
 * existing caller's range/select/checkbox behavior.
 */
export function applyScalarControl(
  state: AppState,
  spec: ScalarControlSpec,
  raw: string | boolean | number,
  source: "range" | "number" = "range",
): AppState {
  if (source === "number" && spec.kind === "range") {
    return spec.numeric.apply(state, Number(raw));
  }
  return spec.kind === "checkbox"
    ? spec.apply(state, raw === true)
    : spec.apply(state, String(raw));
}

/** Symmetry's panel-IA record (`docs/panel-ia.md`): Scene / Look; consumed by
 * Points, Flame, Solid and Surface in both dimensions; document lifetime;
 * Points regeneration under auto-update, Flame/Solid accumulation restart
 * within their fixed session dimension, and next-entry Surface with an
 * immediate eligibility refresh. A dimensionality-changing edit is authored
 * now but requires Points regeneration before render re-entry. Shared by
 * order, plane and twist. */
const symmetryEffect: ControlEffect = (state, fx, previous) => {
  fx.regenerateIfAutoUpdate();
  // The kaleidoscope moves the Surface gate: a w-plane or a twist makes
  // the document 4D, and any order above 1 closes the Mandelbulb arm —
  // and this pipeline deliberately never runs a full refreshUi, so the
  // button would otherwise go stale until the next unrelated edit.
  fx.refreshSurfaceEligibility();
  // Render workers snapshot their dimension at entry. A symmetry edit that
  // crosses 3D <-> 4D therefore cannot be represented by setSymmetry: a 3D
  // worker would deliberately fall back to identity, while an immediate full
  // restart would still snapshot the old, not-yet-regenerated Points view.
  // Keep the existing frame intact and let the adjacent panel hint direct the
  // user through Points regeneration before re-entry. Same-dimension edits
  // retain the cheap live accumulation restart below. The capability check
  // also catches every later edit after that first crossing: current and
  // previous documents then agree with each other, but not with the worker
  // dimension still on screen.
  if (systemIsNonFlat(state) !== systemIsNonFlat(previous)) return;
  if (!fx.activeRendererAcceptsSymmetryEdit()) return;
  // Symmetry changes the canonical content and its fitted clip/bound even
  // though tiling remains available. Refresh Solid's material-side plan.
  if (state.renderMode === "solid") fx.syncSolidTiling();
  const command = {
    type: "setSymmetry",
    order: state.symmetry.order,
    plane: state.symmetry.plane,
    // Only a 4D session can express a twist, but the command shape is
    // one wire — a 3D session simply prepares w-free copies from it.
    twist: state.symmetry.twist ?? 0,
  } as const;
  fx.postFlame(command);
  fx.postVoxel(command);
};

/** Live-reactive flame tone-map params (exposure/gamma/vibrancy): tone-map
 * locally over the shared buckets when the session is shared-memory,
 * otherwise forward the command so the worker re-tone-maps. */
function liveTonemapEffect(
  command: (state: AppState) => FlameWorkerCommand,
): ControlEffect {
  return (state, fx) => {
    if (!fx.presentSharedFlameFrame()) fx.postFlame(command(state));
  };
}

/** The worker command carrying the document's highlight power; absent
 * `highlightPower` is the classic clip. */
function highlightPowerCommand(state: AppState): FlameWorkerCommand {
  return {
    type: "setHighlightPower",
    ...(state.flame.highlightPower !== undefined
      ? { highlightPower: state.flame.highlightPower }
      : {}),
  };
}

/** What the (hidden-while-off) power slider shows: the authored power, or
 * the value switching the highlight on would start at. */
function shownHighlightPower(state: AppState): number {
  return state.flame.highlightPower ?? PARAM.flameHighlightPower.default;
}

/** Surface/lighting sliders — pure GPU uniforms, live at full frame rate. */
const solidParamsEffect: ControlEffect = (state, fx) => {
  fx.scene.setSolidParams(state.solid);
};

/** The surface tracer's lighting sliders — pure GPU uniforms, live at full
 * frame rate exactly like {@link solidParamsEffect}'s, but with no
 * accumulation behind them at all (see `SurfaceParams`'s doc). */
const surfaceParamsEffect: ControlEffect = (state, fx) => {
  fx.scene.setSurfaceParams(state.surface);
};

/** The trap's live-half push (scale/position/threshold/fade): rewrite the
 * scene's stored block — uniforms on the GLSL arm, the next frame spec on
 * compute — with no recompile (the shared Balloon radius's cheap path). */
const shapeTrapLiveEffect: ControlEffect = (state, fx) => {
  fx.scene.setSurfaceShapeTrap(state.shapeTrap ?? null);
};

/** Space tiling's panel-IA record (`docs/panel-ia.md`): Scene / Look;
 * consumed by Points, Flame, Solid and Surface in the matching dimension;
 * document
 * lifetime. Points follows the existing Auto-update/manual-Regenerate
 * contract; Flame restarts its in-worker accumulation while preserving the
 * frozen view and fallback state; Surface restarts with its inspection view
 * preserved. Flat Solid updates its material live; 4D Solid replaces its
 * worker because images are baked into density. Eligibility refresh is
 * immediate because group dimension and lattice Balloon are refusals. The
 * generated Flame backdrop is invalidated like an authored edit too — a
 * tiled scene must not keep the untiled echo behind Points — via trackAutoBackground,
 * which fires even when Points' Auto-update is off (the pane shows the
 * stale cloud while the replacement backdrop renders). */
const tilingEffect: ControlEffect = (state, fx) => {
  fx.regenerateIfAutoUpdate();
  fx.refreshSurfaceEligibility();
  if (state.renderMode === "flame") fx.restartFlameTilingRender();
  if (state.renderMode === "surface") fx.restartSurfaceRender();
  if (state.renderMode === "solid") fx.applySolidTilingEdit();
  fx.trackAutoBackground();
};

/** A discrete sphere-inversion edit (the enable gesture, the arrangement,
 * the seed kind): the block replaces the cloud's subject wholesale, so
 * Points follows Auto-update AND arms the landing fit — the object is
 * somewhere else (the sphairahedron discrete edits' rule, one family over;
 * the family's own seeds sit near the origin where the placeholder framing
 * already pointed, so the visible defect there is mild, but the fit is
 * owed for correctness with an off-centre seed). The Surface gate
 * re-derives, and syncSphereInversion settles the rest — including the
 * live Surface session's restart. docs/panel-ia.md's record is in
 * sphere-inversion-controls.ts's module doc. */
const sphereInversionEffect: ControlEffect = (_state, fx) => {
  fx.regenerateSubjectFitIfAutoUpdate();
  fx.refreshSurfaceEligibility();
  fx.syncSphereInversion();
};

/** The Material select: Points draws the set's boundary sample whatever its
 * material, so nothing regenerates; the gate re-derives (glass is a
 * compute-only subject) and a live Surface session restarts, since the
 * backend is decided once per session. */
const sphereInversionMaterialEffect: ControlEffect = (_state, fx) => {
  fx.refreshSurfaceEligibility();
  fx.syncSphereInversion();
};

/** A sphere-inversion slider tick: Points follows Auto-update and the gate
 * re-derives, but Surface waits for the release ({@link
 * sphereInversionCommit}) — a session restart per tick would rebuild the
 * construction's tables (472 KiB for the 600-cell) dozens of times a drag. */
const sphereInversionLiveEffect: ControlEffect = (_state, fx) => {
  fx.regenerateIfAutoUpdate();
  fx.refreshSurfaceEligibility();
};

/** The glass-solid block is Surface-route state: Points, Flame and Solid
 * draw the attractor, so the cloud never regenerates. The gate re-derives
 * (a depth outside the certified band, or maps the general admission
 * refuses, disable the Surface button beside its reason), and a live
 * Surface session restarts — the block is read once per enter, and a
 * general session recompiles its kernels for the new construction
 * (disclosed in the section's timing hint). */
const glassSolidEffect: ControlEffect = (state, fx) => {
  fx.refreshSurfaceEligibility();
  if (state.renderMode === "surface") fx.restartSurfaceRender();
};

/** The depth a freshly enabled Glass solid block authors. */
const GLASS_SOLID_DEFAULT_DEPTH = 1;

/** The depth select's domain: the general word tree's certified band
 * (finite-solid.ts's `FINITE_SOLID_GENERAL_MAX_LEVEL`, the four-slot
 * anchor word), exported for the panel's sync (a refused out-of-band level
 * shows as no selection). A shaped block's own 0..2 band is the resolver's
 * to refuse; its row is read-only. */
export function isGlassSolidDepth(level: unknown): level is 0 | 1 | 2 | 3 | 4 {
  return (
    typeof level === "number" &&
    Number.isInteger(level) &&
    level >= 0 &&
    level <= FINITE_SOLID_GENERAL_MAX_LEVEL
  );
}

const sphereInversionCommit: ControlEffect = (_state, fx) => {
  fx.syncSphereInversion();
};

/** The readout text every sphere-inversion slider shares: the number as
 * authored to three decimals (a depth prints as the integer it is). */
function sphereInversionReadout(value: number): string {
  return String(Number(value.toFixed(3)));
}

/** One table-driven sphere-inversion slider. Reads the block through
 * sphere-inversion-controls.ts (a non-number shows the default beside its
 * refusal note) and writes through its absent-means-default rule; with no
 * block present it reads the default and writes nothing. */
function sphereInversionRange(
  id: string,
  labelId: string,
  accessibleLabel: string,
  field: SphereInversionNumericField,
): RangeControlSpec {
  const probe = { arrangement: "oct6" };
  const range = sphereInversionFieldRange(probe, field);
  const value = (s: AppState): number =>
    sphereInversionFieldValue(s.sphereInversion ?? probe, field);
  const write = (s: AppState, next: number): AppState =>
    s.sphereInversion && Number.isFinite(next)
      ? setSphereInversion(
          s,
          withSphereInversionField(s.sphereInversion, field, next),
        )
      : s;
  return {
    kind: "range",
    id,
    label: { id: labelId, text: (s) => sphereInversionReadout(value(s)) },
    numeric: numericControl(
      accessibleLabel,
      range.min,
      range.max,
      range.step,
      value,
      write,
      {
        precision: range.precision,
        ...(field === "depth" ? { enforceStep: true } : {}),
        // The measured public ranges are affordance spans narrower than
        // the resolver's own domains (radius fraction to 1, depth to 32,
        // any positive length), and a shared link or an authored
        // construction can carry values past them — so typed entry widens
        // the span instead of refusing, the sphairahedron J rows' rule one
        // subject over. The widening does not bypass the step grid: depth
        // still enforces whole numbers, now across its full 0..32 domain.
        widenToDraft: true,
        bounds: (s) =>
          sphereInversionFieldRange(s.sphereInversion ?? probe, field),
      },
    ),
    read: (s) => String(value(s)),
    apply: (s, raw) => write(s, Number(raw)),
    effect: sphereInversionLiveEffect,
    commit: sphereInversionCommit,
  };
}

/** The lattice scale is live inside Surface but changes which bounded raw
 * images Points and Flame contain. Points follows Auto-update, Flame restarts
 * from its source seed, Surface rewrites its params word without re-entry,
 * flat Solid re-folds per frame, 4D Solid replaces its baked worker, and the
 * generated Flame backdrop re-renders (trackAutoBackground). */
const tilingScaleEffect: ControlEffect = (state, fx) => {
  fx.regenerateIfAutoUpdate();
  if (state.renderMode === "flame") fx.restartFlameTilingRender();
  if (
    state.renderMode === "surface" &&
    state.tiling &&
    isLatticeTilingSpec(state.tiling)
  ) {
    fx.setSurfaceLatticeScale(state.tiling.cellScale);
  }
  if (state.renderMode === "solid") fx.applySolidTilingEdit();
  fx.trackAutoBackground();
};

/** Display the optional clip by canonical catalog identity. An imported
 * analytic ShapeSpec that is not a bundled choice stays on the authored
 * sentinel and is never rewritten merely by synchronizing the panel. A
 * MESH-backed bundled shape (the catalog entries the tiling clip select
 * does not offer) also reads as authored: it is preserved in the document
 * but is not a selectable panel choice. */
export function tilingClipSelectValue(
  state: AppState,
): "" | BundledShapeKind | "authored" {
  const clip = state.tiling ? state.tiling.clip : undefined;
  if (!clip) return "";
  const entry = bundledShapeForShape(clip);
  if (!entry) return "authored";
  return BUNDLED_TILING_CLIP_SHAPES.some(
    (offered) => offered.kind === entry.kind,
  )
    ? entry.kind
    : "authored";
}

/** Patch one component of the trap's position through the block's one
 * normalization domain (state.ts's updateShapeTrap). */
function updateShapeTrapPosition(
  state: AppState,
  axis: 0 | 1 | 2,
  value: number,
): AppState {
  if (!state.shapeTrap) return state;
  const position: [number, number, number] = [
    state.shapeTrap.position?.[0] ?? 0,
    state.shapeTrap.position?.[1] ?? 0,
    state.shapeTrap.position?.[2] ?? 0,
  ];
  position[axis] = value;
  return updateShapeTrap(state, { position });
}

/** One of the trap's rotation angles as the panel shows it, in degrees. */
function shapeTrapRotationDeg(state: AppState, axis: 0 | 1 | 2): number {
  return ((state.shapeTrap?.rotation?.[axis] ?? 0) * 180) / Math.PI;
}

/** The rotation twin of {@link updateShapeTrapPosition}: degrees in, the
 * document's radians out. */
function updateShapeTrapRotation(
  state: AppState,
  axis: 0 | 1 | 2,
  degrees: number,
): AppState {
  if (!state.shapeTrap) return state;
  const rotation: [number, number, number] = [
    state.shapeTrap.rotation?.[0] ?? 0,
    state.shapeTrap.rotation?.[1] ?? 0,
    state.shapeTrap.rotation?.[2] ?? 0,
  ];
  rotation[axis] = (degrees * Math.PI) / 180;
  return updateShapeTrap(state, { rotation });
}

/** A trap rotation row. Three decimals of a degree, finer than the transform
 * editor's two: the wire keeps 4 decimals of a radian, and Fold Chain Gear's
 * -0.15 rad has no 2-decimal degree that saves as itself. */
function shapeTrapRotationControl(
  axis: 0 | 1 | 2,
  name: "X" | "Y" | "Z",
): ScalarControlSpec {
  return {
    kind: "range",
    id: `surfaceTrapRot${name}Slider`,
    label: {
      id: `surfaceTrapRot${name}Label`,
      text: (s) => `${Number(shapeTrapRotationDeg(s, axis).toFixed(1))}°`,
    },
    numeric: numericControl(
      `Shape trap rotation ${name}`,
      -180,
      180,
      1,
      (s) => shapeTrapRotationDeg(s, axis),
      (s, value) => updateShapeTrapRotation(s, axis, value),
      { precision: 3 },
    ),
    read: (s) => String(shapeTrapRotationDeg(s, axis)),
    apply: (s, raw) => updateShapeTrapRotation(s, axis, Number(raw)),
    effect: shapeTrapLiveEffect,
  };
}

/**
 * The surface tracer's color LUT for whichever `colorSource` needs
 * one — pure so `main.ts` (at session start) and this module's own
 * `surfaceColorSource`/`surfacePalette` effects below can rebuild it without
 * touching Three.js. `null` for `"transform"`, which has no LUT at all: the
 * tracer reads each slot's own `uMapColor` instead (see
 * `surface-material.ts`).
 *
 * `"palette"`, `"rings"`, `"sheets"`, and `"shapeTrap"` are the Surface
 * sources that sample its own palette selection. The trap-derived sources
 * read different coordinates off the same descent/forward-orbit hit info, but
 * all resolve
 * `state.surface.paletteId` through the shared custom-palette bridge
 * ({@link resolvePalette}), exactly like the flame/solid palette effects
 * below. {@link buildPaletteLUT} returns `null` only for the `"legacy"`
 * sentinel (see `palette.ts`) — a value the surface palette `<select>` never
 * actually offers (its options mirror `solidPalette`'s minus `"legacy"`),
 * but a decoded/shared scene could still carry one; falling back to
 * {@link DEFAULT_SOLID_PALETTE} (the surface render's own default, reused
 * from the solid render rather than redeclared) keeps this function honest
 * for that case, and a hard-coded white LUT is the last-resort guarantee
 * this never returns `null` for a source that needs one.
 *
 * `"height"`/`"radius"` reuse the explorer's ONE ramp definition
 * ({@link buildColorModeLUT}), gamma included — the same ramp the panel
 * legend and the solid render's `"legacy"`-palette path already share.
 */
export function surfaceColorLUT(state: AppState): Float32Array | null {
  const { colorSource } = state.surface;
  if (colorSource === "transform") return null;
  if (colorSource === "height" || colorSource === "radius") {
    return buildColorModeLUT(
      colorSource,
      state.colorGamma,
      resolvePalette(state.rampPaletteId, state.customPalette),
    );
  }
  if (!surfaceColorSourceUsesOwnPalette(colorSource)) return null;
  // Own-palette sources: an orbit/shape-trap-derived coordinate through the
  // Surface renderer's user-selected palette.
  const lut =
    buildPaletteLUT(
      resolvePalette(state.surface.paletteId, state.customPalette),
    ) ??
    buildPaletteLUT(resolvePalette(DEFAULT_SOLID_PALETTE, state.customPalette));
  if (lut) return lut;
  // Unreachable in practice (DEFAULT_SOLID_PALETTE names a real gradient,
  // never "legacy"), but buildPaletteLUT's own signature admits null, so
  // this keeps the function total: never null for a LUT-needing source.
  return new Float32Array(256 * 3).fill(1);
}

/** Resolve the one document-level color-input object sent atomically to both
 * accumulation workers. Palette ids never cross the protocol: Custom carries
 * its stops, matching the start-command contract. */
export function renderColorInputs(state: AppState): RenderColorInputs {
  const rampPalette = resolvePalette(state.rampPaletteId, state.customPalette);
  return {
    flat: {
      colorMode: state.colorMode,
      colorGamma: state.colorGamma,
      rampPalette,
      positionAxisColors: state.positionAxisColors,
    },
    fourD: {
      colorMode: state.fourDColor,
      colorGamma: state.colorGamma,
      rampPalette,
      positionAxisColors: state.positionAxisColors,
    },
  };
}

/** Which cached Points color path an authored edit changes. Each method is a
 * cheap no-op outside its own dimension, so `"both"` safely handles the one
 * shared ramp selection. */
type PointsColorEffect = "flat" | "fourD" | "both" | "none";

/**
 * One coordinator for the shared Scene / Look color inputs. It keeps the
 * cached Points color buffers current, atomically stages both workers (their
 * handlers own effective-legacy restart decisions), optionally refreshes the
 * Surface height/radius LUT, and preserves the ramp palette's backdrop link.
 * Bespoke axis/custom editors call this same function from main.ts so they
 * cannot drift from the table-driven scalar controls.
 */
export function applyRenderColorInputEffects(
  state: AppState,
  fx: ControlEffects,
  options: {
    readonly points?: PointsColorEffect;
    readonly surfaceRamp?: boolean;
    readonly trackAutoBackground?: boolean;
  } = {},
): void {
  const points = options.points ?? "none";
  if (points === "flat" || points === "both") fx.recolor();
  if (points === "fourD" || points === "both") fx.applyFourDColor();

  const inputs = renderColorInputs(state);
  fx.postFlame({ type: "setColorInputs", inputs });
  fx.postVoxel({ type: "setColorInputs", inputs });

  if (
    options.surfaceRamp === true &&
    (state.surface.colorSource === "height" ||
      state.surface.colorSource === "radius")
  ) {
    const lut = surfaceColorLUT(state);
    if (lut) fx.scene.setSurfaceColorLUT(lut);
  }
  if (options.trackAutoBackground === true) fx.trackAutoBackground();
}

/** Apply one edit to the shared Custom slot in command order. Structural
 * palette consumers restart first; the atomic ramp command then stages under
 * that override instead of causing a duplicate accumulation restart. */
export function applyPrimaryCustomPaletteEffects(
  state: AppState,
  fx: ControlEffects,
): void {
  const palette = resolvePalette(CUSTOM_PALETTE_ID, state.customPalette);
  if (state.flame.paletteId === CUSTOM_PALETTE_ID)
    fx.postFlame({ type: "setPalette", palette });
  if (state.solid.paletteId === CUSTOM_PALETTE_ID)
    fx.postVoxel({ type: "setPalette", palette });

  if (
    surfaceColorSourceUsesOwnPalette(state.surface.colorSource) &&
    state.surface.paletteId === CUSTOM_PALETTE_ID
  ) {
    const lut = surfaceColorLUT(state);
    if (lut) fx.scene.setSurfaceColorLUT(lut);
  }

  if (state.rampPaletteId === CUSTOM_PALETTE_ID) {
    const flat = colorModeUsesRampPalette(state.colorMode);
    const fourD = fourDColorModeUsesRampPalette(state.fourDColor);
    applyRenderColorInputEffects(state, fx, {
      points: flat && fourD ? "both" : flat ? "flat" : fourD ? "fourD" : "none",
      surfaceRamp: true,
    });
  }
  fx.trackAutoBackground();
}

/**
 * Push the settled balloon palette to the active renderer that consumes it.
 * The document remains editable while the balloon is off, but that state is
 * inert until a later enable rebuilds the active arm from current state.
 * Points/Solid update live, Flame owns its accumulation restart inside the
 * worker command, and Surface re-enters its progressive session.
 *
 * Exported for the bespoke balloon Custom editor in main.ts, whose stop-list
 * callback uses the same effect as the one scalar palette select.
 */
export function applyBalloonPaletteEffects(
  state: AppState,
  fx: ControlEffects,
): void {
  if (!state.balloonEcho) return;

  const palette = applyBalloonPaletteToScene(state, fx);
  if (state.renderMode === "flame") {
    fx.postFlame(
      palette === null
        ? { type: "setBalloonPalette" }
        : { type: "setBalloonPalette", palette },
    );
  }
  if (state.renderMode === "surface") fx.restartSurfaceRender();
}

/** Install the document choice in the persistent Points/Solid/Surface scene.
 * Also used when enabling a palette authored while Balloon was off. */
function applyBalloonPaletteToScene(
  state: AppState,
  fx: ControlEffects,
): ReturnType<typeof resolveBalloonPalette> {
  const palette = resolveBalloonPalette(state);
  fx.scene.setBalloonPalette(
    palette === null ? null : buildPaletteLUT(palette),
  );
  return palette;
}

/** A select `change` that did not change the settled id is renderer-inert. */
const balloonPaletteEffect: ControlEffect = (state, fx, previous) => {
  if (state.balloonPaletteId === previous.balloonPaletteId) return;
  applyBalloonPaletteEffects(state, fx);
};

/** UI-only sentinel that folds Solid's structural palette override into its
 * Color Mode selector. It never enters AppState or the scene wire. */
export const SOLID_ORBIT_COLOR_MODE = "orbit" as const;

function solidColorModeValue(
  state: AppState,
  dimension: "flat" | "fourD",
): string {
  if (state.solid.paletteId !== "legacy") return SOLID_ORBIT_COLOR_MODE;
  return dimension === "flat" ? state.colorMode : state.fourDColor;
}

function setSolidColorModeValue(
  state: AppState,
  raw: string,
  dimension: "flat" | "fourD",
): AppState {
  if (raw === SOLID_ORBIT_COLOR_MODE) {
    return state.solid.paletteId === "legacy"
      ? setSolidPaletteId(state, DEFAULT_SOLID_PALETTE)
      : state;
  }
  const withMode =
    dimension === "flat"
      ? setColorMode(state, raw as ColorMode)
      : setFourDColor(state, raw as FourDColorMode);
  return setSolidPaletteId(withMode, "legacy");
}

function solidColorModeEffect(dimension: "flat" | "fourD"): ControlEffect {
  return (state, fx, previous) => {
    const modeChanged =
      dimension === "flat"
        ? state.colorMode !== previous.colorMode
        : state.fourDColor !== previous.fourDColor;
    // Stage a newly selected mode while the old orbit palette still owns the
    // worker. The following palette command then restarts exactly once with
    // those staged inputs when it switches the worker back to mode coloring.
    if (modeChanged) {
      applyRenderColorInputEffects(state, fx, {
        points: dimension === "flat" ? "flat" : "fourD",
      });
    }
    if (state.solid.paletteId !== previous.solid.paletteId) {
      fx.postVoxel({
        type: "setPalette",
        palette: resolvePalette(state.solid.paletteId, state.customPalette),
      });
      fx.trackAutoBackground();
    }
  };
}

/** Compact constructor for the required model-domain metadata on range
 * controls. Decimal precision follows the declared numeric step unless a
 * caller overrides it. */
function numericControl(
  accessibleLabel: string,
  min: number,
  max: number,
  step: number,
  read: (state: AppState) => number,
  apply: (state: AppState, value: number) => AppState,
  options: Pick<
    NumericControlSpec,
    | "allowedValues"
    | "enforceStep"
    | "precision"
    | "rangeToNumber"
    | "numberToRange"
    | "bounds"
    | "widenToDraft"
  > = {},
): NumericControlSpec {
  const stepText = String(step);
  const inferredPrecision = stepText.includes(".")
    ? stepText.length - stepText.indexOf(".") - 1
    : 0;
  return {
    accessibleLabel,
    min,
    max,
    step,
    precision: options.precision ?? inferredPrecision,
    read,
    apply,
    ...(options.allowedValues ? { allowedValues: options.allowedValues } : {}),
    ...(options.enforceStep ? { enforceStep: true } : {}),
    ...(options.widenToDraft ? { widenToDraft: true } : {}),
    ...(options.rangeToNumber ? { rangeToNumber: options.rangeToNumber } : {}),
    ...(options.bounds ? { bounds: options.bounds } : {}),
    ...(options.numberToRange ? { numberToRange: options.numberToRange } : {}),
  };
}

/**
 * The chain twist's edit behavior: document state read at Surface entry,
 * so an edit re-derives the route (a twist can lift a flat document to the
 * 4D chain or refuse a combination) and restarts the session — the
 * symmetry section's restart discipline.
 */
function chainTwistEffect(_s: AppState, fx: ControlEffects): void {
  fx.refreshSurfaceEligibility();
  fx.restartSurfaceRender();
}

/**
 * A Menger-carve slider tick's edit behavior: document state read at every
 * render's entry. Points regenerates (following Auto-update — the tick
 * deforms the carve in place, so the plain form: the subject fit would
 * fight the authoring hand); Surface restarts, its construction fixed at
 * create; Flame/Solid refuse outright, so only their refusal note moves —
 * that is refreshUi's job through syncMengerTwist, which this effect calls
 * for the block-authoring edits (one slider per field).
 */
function mengerTwistEffect(_s: AppState, fx: ControlEffects): void {
  fx.regenerateIfAutoUpdate();
  fx.refreshSurfaceEligibility();
  fx.restartSurfaceRender();
  fx.syncMengerTwist();
}

/** The enable gesture: the checkbox replaces the cloud's subject wholesale
 * (from no subject to the reference carve, or back) — the object is
 * somewhere else, so the landing fit frames it. The sphairahedron discrete
 * edits' rule, one family over; {@link mengerTwistEffect}'s other arms are
 * unchanged. */
function mengerTwistEnabledEffect(_s: AppState, fx: ControlEffects): void {
  fx.regenerateSubjectFitIfAutoUpdate();
  fx.refreshSurfaceEligibility();
  fx.restartSurfaceRender();
  fx.syncMengerTwist();
}

/**
 * A discrete sphairahedron edit (the enable gesture, the family, the
 * finite stance, the Pick action): Points follows Auto-update (the block
 * replaces the cloud's subject and decides the scene's dimension); the
 * Surface gate re-derives; a live Surface session restarts on the slider's
 * RELEASE — the construction is fixed at create (the kernel tables pack
 * from it once), the sphere-inversion timing; syncSphairahedron settles
 * the mode refusals and the dormancy pass.
 */
const sphairahedronEffect: ControlEffect = (_s, fx) => {
  // The discrete edits (enable, family, finite stance) replace the subject
  // wholesale — the landing fit frames the new object (the enable gesture
  // seeds a FINITE cube1 whose sphere sits far from the placeholder
  // transforms' cloud; without the fit both Points and Surface inherit a
  // camera that frames nothing).
  fx.regenerateSubjectFitIfAutoUpdate();
  fx.refreshSurfaceEligibility();
  fx.syncSphairahedron();
};

/** A sphairahedron slider tick: Points follows Auto-update and the gate
 * re-derives, but Surface waits for the release — a session restart per
 * tick would rebuild the construction's tables dozens of times a drag. */
const sphairahedronLiveEffect: ControlEffect = (_s, fx) => {
  fx.regenerateIfAutoUpdate();
  fx.refreshSurfaceEligibility();
};

const sphairahedronCommit: ControlEffect = (_s, fx) => {
  fx.syncSphairahedron();
};

/** One table-driven sphairahedron slider — `sphereInversionRange`'s shape,
 * with the region-scoped DYNAMIC span (bounds re-read per state, so a
 * drag of one modulus re-scopes the other's). */
function sphairahedronRange(
  id: string,
  labelId: string,
  accessibleLabel: string,
  field: SphairahedronNumericField,
): RangeControlSpec {
  const probe: SphairahedronAuthored = { family: "cube1", za: 0.5, zb: 1.0 };
  const blockOf = (s: AppState): SphairahedronAuthored =>
    s.sphairahedron ?? probe;
  const value = (s: AppState): number =>
    sphairahedronFieldValue(blockOf(s), field);
  const write = (s: AppState, next: number): AppState =>
    s.sphairahedron && Number.isFinite(next)
      ? setSphairahedron(
          s,
          withSphairahedronField(s.sphairahedron, field, next),
        )
      : s;
  return {
    kind: "range",
    id,
    label: { id: labelId, text: (s) => sphereInversionReadout(value(s)) },
    numeric: numericControl(
      accessibleLabel,
      // The STATIC span is the probe's own range (the
      // sphereInversionRange discipline): it must admit the DOM
      // attributes' initial value at construction time; the DYNAMIC
      // region-scoped span rides `bounds` and takes over at every sync.
      sphairahedronFieldRange(probe, field).min,
      sphairahedronFieldRange(probe, field).max,
      0.005,
      value,
      write,
      {
        precision: 3,
        bounds: (s) => sphairahedronFieldRange(blockOf(s), field),
        // The J rows' spans are convenience spans around the constructions'
        // everyday scale (sphairahedron-controls.ts); the sphere itself is
        // a FREE parameter of the family — any finite centre and positive
        // radius resolve — so typed entry widens the span instead of
        // refusing (the picker's ladder is scale-relative, so the app's
        // own Choose-sphere button authors values past ±2 routinely). The
        // moduli rows above do NOT widen: their span IS the resolver's
        // valid region, and refusal at entry is honest there.
        ...(field.startsWith("inversion.") ? { widenToDraft: true } : {}),
      },
    ),
    read: (s) => String(value(s)),
    apply: (s, raw) => write(s, Number(raw)),
    effect: sphairahedronLiveEffect,
    commit: sphairahedronCommit,
  };
}

/** The twist readout: radians to two decimals (the numeric companion
 * carries the exact value; the label is a glance). */
function twistAngleLabel(value: number): string {
  return `${value.toFixed(2)}`;
}

// ——— The pentagrid floor's authored details ———
//
// Eight controls in EACH Floor section (Solid's and Surface's ground plane),
// revealed only while the section's pattern select reads "pentagrid" (ui.ts's
// sync functions). Every write goes through
// {@link authoredFloorPentagridField}: the sparse-block rule — a field lands
// in the document only once its own control moves, and it drops again when
// dragged back to its default, so absence stays byte-identically the
// resolver's defaults. Domains are never re-clamped here: the resolver
// (fractal/pentagrid-floor.ts's `resolveFloorPentagrid`) owns them, and the
// sliders present exactly those spans so a readout is never a value the
// resolver would silently move. All edits are live-reactive uniform
// rewrites through the section's own params effect — never a restart.

/** The phason sliders' presented domain: the resolver wraps the shift to
 * [0, 1), and the slider offers its two-decimal interior — 0.99 is the last
 * value it can author, so stepping to the top never authors a 1 the resolver
 * would wrap to 0 under the displayed readout. */
const PENTAGRID_SHIFT_SLIDER_MAX = 0.99;

/**
 * Overlay one authored field onto the document's sparse pentagrid block and
 * drop it again when its new value sits at the resolver's default (the
 * fold-length rule). An empty result hands back null — the reducers remove
 * the block outright, keeping absence the resting state.
 */
function authoredFloorPentagridField<F extends keyof FloorPentagrid>(
  current: Partial<FloorPentagrid> | undefined,
  field: F,
  value: FloorPentagrid[F],
  atDefault: (value: FloorPentagrid[F]) => boolean,
): Partial<FloorPentagrid> | null {
  const next: Partial<FloorPentagrid> = { ...current, [field]: value };
  if (atDefault(value)) delete next[field];
  return Object.keys(next).length > 0 ? next : null;
}

/** The shifts tuple drops only when ALL five slots sit at the defaults —
 * half a slider step of slack, since a value round-trips through the
 * slider's string and persist's rounding. */
function shiftsAtDefaults(shifts: FloorPentagrid["shifts"]): boolean {
  return shifts.every(
    (v, i) => Math.abs(v - DEFAULT_FLOOR_PENTAGRID.shifts[i]) <= 0.005,
  );
}

/** One floor section's pentagrid wiring: which block it authors, through
 * which reducer, and which params effect pushes the uniforms. */
interface PentagridSectionWire {
  readonly prefix: "solid" | "surface";
  readonly resolved: (s: AppState) => FloorPentagrid;
  readonly current: (s: AppState) => Partial<FloorPentagrid> | undefined;
  readonly apply: (
    s: AppState,
    block: Partial<FloorPentagrid> | null,
  ) => AppState;
  readonly effect: ControlEffect;
}

const SOLID_PENTAGRID_WIRE: PentagridSectionWire = {
  prefix: "solid",
  resolved: (s) => resolveFloorPentagrid(s.solid.floorPentagrid),
  current: (s) => s.solid.floorPentagrid,
  apply: setSolidFloorPentagrid,
  effect: solidParamsEffect,
};

const SURFACE_PENTAGRID_WIRE: PentagridSectionWire = {
  prefix: "surface",
  resolved: (s) => resolveFloorPentagrid(s.surface.floorPentagrid),
  current: (s) => s.surface.floorPentagrid,
  apply: setSurfaceFloorPentagrid,
  effect: surfaceParamsEffect,
};

/** One phason-shift slider: reads its slot's RESOLVED value (absent =
 * default, so the slider always displays the effective phason), writes the
 * whole shifts tuple — the block's one array field, untouched slots at their
 * resolved values — and the tuple drops once all five slots sit at the
 * defaults. */
function pentagridShiftSlider(
  wire: PentagridSectionWire,
  index: number,
): RangeControlSpec {
  const cap = wire.prefix === "solid" ? "Solid" : "Surface";
  const read = (s: AppState): number => wire.resolved(s).shifts[index];
  const write = (s: AppState, value: number): AppState => {
    // A fresh mutable tuple from the resolved shifts (resolveFloorPentagrid
    // never retains its result), the moved slot overlaid, whole tuple written.
    const shifts: [number, number, number, number, number] = [
      ...wire.resolved(s).shifts,
    ];
    shifts[index] = value;
    return wire.apply(
      s,
      authoredFloorPentagridField(
        wire.current(s),
        "shifts",
        shifts,
        shiftsAtDefaults,
      ),
    );
  };
  return {
    kind: "range",
    id: `${wire.prefix}FloorPentagridShift${index}Slider`,
    label: {
      id: `${wire.prefix}FloorPentagridShift${index}Label`,
      text: (s) => read(s).toFixed(2),
    },
    numeric: numericControl(
      `${cap} floor phason ${index + 1}`,
      0,
      PENTAGRID_SHIFT_SLIDER_MAX,
      0.01,
      read,
      write,
    ),
    read: (s) => String(read(s)),
    apply: (s, raw) => write(s, Number(raw)),
    effect: wire.effect,
  };
}

/** The grid rotation slider: whole degrees across the grid's own 72°
 * symmetry period (71 is the last distinct angle), dropping back out of the
 * block at the 0° default. */
function pentagridRotationSlider(wire: PentagridSectionWire): RangeControlSpec {
  const cap = wire.prefix === "solid" ? "Solid" : "Surface";
  const read = (s: AppState): number => wire.resolved(s).rotationDeg;
  const write = (s: AppState, value: number): AppState =>
    wire.apply(
      s,
      authoredFloorPentagridField(
        wire.current(s),
        "rotationDeg",
        value,
        (v) => Math.abs(v) < 0.5,
      ),
    );
  return {
    kind: "range",
    id: `${wire.prefix}FloorPentagridRotationSlider`,
    label: {
      id: `${wire.prefix}FloorPentagridRotationLabel`,
      text: (s) => `${read(s)}°`,
    },
    numeric: numericControl(
      `${cap} floor rotation`,
      0,
      PENTAGRID_ROTATION_PERIOD_DEG - 1,
      1,
      read,
      write,
    ),
    read: (s) => String(read(s)),
    apply: (s, raw) => write(s, Number(raw)),
    effect: wire.effect,
  };
}

/** The coloring-rule select: writes the rule id verbatim (the resolver
 * falls back on unknown ids), drops it at "grey". */
function pentagridRuleSelect(wire: PentagridSectionWire): SelectControlSpec {
  return {
    kind: "select",
    id: `${wire.prefix}FloorPentagridRuleSelect`,
    read: (s) => wire.resolved(s).colorRule,
    apply: (s, raw) =>
      wire.apply(
        s,
        authoredFloorPentagridField(
          wire.current(s),
          "colorRule",
          raw as PentagridColorRule,
          (v) => v === DEFAULT_FLOOR_PENTAGRID.colorRule,
        ),
      ),
    effect: wire.effect,
  };
}

/** The palette select: one of the four authored cosine palettes, dropped at
 * "sunset". */
function pentagridPaletteSelect(wire: PentagridSectionWire): SelectControlSpec {
  return {
    kind: "select",
    id: `${wire.prefix}FloorPentagridPaletteSelect`,
    read: (s) => wire.resolved(s).palette,
    apply: (s, raw) =>
      wire.apply(
        s,
        authoredFloorPentagridField(
          wire.current(s),
          "palette",
          raw as PentagridPalette,
          (v) => v === DEFAULT_FLOOR_PENTAGRID.palette,
        ),
      ),
    effect: wire.effect,
  };
}

/** The grout slider: the resolver's own clamp range
 * ([PENTAGRID_GROUT_MIN, MAX]) presented exactly, dropped at the 1×
 * default. */
function pentagridGroutSlider(wire: PentagridSectionWire): RangeControlSpec {
  const cap = wire.prefix === "solid" ? "Solid" : "Surface";
  const read = (s: AppState): number => wire.resolved(s).grout;
  const write = (s: AppState, value: number): AppState =>
    wire.apply(
      s,
      authoredFloorPentagridField(
        wire.current(s),
        "grout",
        value,
        (v) => Math.abs(v - DEFAULT_FLOOR_PENTAGRID.grout) <= 0.025,
      ),
    );
  return {
    kind: "range",
    id: `${wire.prefix}FloorPentagridGroutSlider`,
    label: {
      id: `${wire.prefix}FloorPentagridGroutLabel`,
      text: (s) => read(s).toFixed(2),
    },
    numeric: numericControl(
      `${cap} floor grout`,
      PENTAGRID_GROUT_MIN,
      PENTAGRID_GROUT_MAX,
      0.05,
      read,
      write,
    ),
    read: (s) => String(read(s)),
    apply: (s, raw) => write(s, Number(raw)),
    effect: wire.effect,
  };
}

/** One section's eight pentagrid rows in panel order. */
function pentagridSectionControls(
  wire: PentagridSectionWire,
): ScalarControlSpec[] {
  return [
    ...[0, 1, 2, 3, 4].map((index) => pentagridShiftSlider(wire, index)),
    pentagridRotationSlider(wire),
    pentagridRuleSelect(wire),
    pentagridPaletteSelect(wire),
    pentagridGroutSlider(wire),
  ];
}

/** Renderer, 3D and 4D Glass, document lifetime. Coating geometry grows a
 * new skin, and tint and surroundings redraw the current skin live. */
function glassRange(
  key: keyof typeof GLASS_RANGES,
  id: string,
  caption: string,
): RangeControlSpec {
  const [min, max] = GLASS_RANGES[key];
  const read = (state: AppState) => resolveGlass(state.glass)[key];
  const apply = (state: AppState, value: number) =>
    setGlass(state, { ...state.glass, [key]: value });
  return {
    kind: "range",
    id: id + "Slider",
    label: { id: id + "Label", text: (state) => `${String(read(state))}%` },
    numeric: numericControl(caption, min, max, 1, read, apply),
    read: (state) => String(read(state)),
    apply: (state, raw) => apply(state, Number(raw)),
  };
}

export const SCALAR_CONTROLS: readonly ScalarControlSpec[] = [
  {
    kind: "select",
    id: "glassLook",
    read: (state) => resolveGlass(state.glass).look,
    apply: (state, raw) => {
      const look = GLASS_LOOKS.find((look) => look === raw);
      return look ? setGlass(state, { ...state.glass, look }) : state;
    },
  },
  glassRange("thickness", "glassThickness", "Thickness (%)"),
  glassRange("smoothness", "glassSmoothness", "Smoothness (%)"),
  glassRange("colorStrength", "glassColorStrength", "Color strength (%)"),
  {
    kind: "select",
    id: "glassSurroundings",
    read: (state) => resolveGlass(state.glass).surroundings,
    apply: (state, raw) => {
      const surroundings = GLASS_SURROUNDINGS.find((room) => room === raw);
      return surroundings
        ? setGlass(state, { ...state.glass, surroundings })
        : state;
    },
  },
  // ——— Explorer: appearance ———
  {
    kind: "range",
    id: "numPointsSlider",
    label: { id: "numPointsLabel", text: (s) => s.numPoints.toLocaleString() },
    numeric: numericControl(
      "Point count",
      PARAM.numPoints.min,
      PARAM.numPoints.max,
      1,
      (s) => s.numPoints,
      setNumPoints,
      {
        rangeToNumber: (raw) => detentValue(String(raw), POINT_COUNT_DETENTS),
        numberToRange: (value) =>
          nearestLogDetentIndex(value, POINT_COUNT_DETENTS),
      },
    ),
    read: (s) =>
      String(nearestLogDetentIndex(s.numPoints, POINT_COUNT_DETENTS)),
    apply: (s, raw) => setNumPoints(s, detentValue(raw, POINT_COUNT_DETENTS)),
    // No live effect: regenerating on every "input" tick during the drag
    // would run a full chaos game per tick. Deferred to release instead
    // — see `commit`.
    commit: (s, fx) => fx.regenerateIfAutoUpdate(),
  },
  {
    // Morph detail: point density for a system morph's intermediate clouds
    // — see state.ts's MORPH_DETAILS for the vocabulary and morph-budget.ts
    // for the semantics. Session preference like autoUpdate (never enters
    // the scene document). No effect: the next morph intermediate's request
    // reads the settled state (main.ts's cloudParams).
    kind: "select",
    id: "morphDetail",
    persisted: false,
    read: (s) => s.morphDetail,
    apply: (s, raw) => setMorphDetail(s, raw as MorphDetail),
  },
  {
    kind: "range",
    id: "pointSizeSlider",
    label: { id: "pointSizeLabel", text: (s) => `${s.pointSize.toFixed(2)}×` },
    numeric: numericControl(
      "Point size",
      PARAM.pointSize.min,
      PARAM.pointSize.max,
      0.05,
      (s) => s.pointSize,
      setPointSize,
    ),
    read: (s) => String(s.pointSize),
    apply: (s, raw) => setPointSize(s, Number(raw)),
    effect: (s, fx) => fx.scene.setPointSize(s.pointSize),
  },
  {
    // The glow-brightness slider — a manual multiplier on top of the glow
    // render's per-frame auto-exposure. Only shown while `renderStyle ===
    // "glow"` (see ui.ts's glowBrightnessRow gating). No effect needed:
    // main.ts's animate() reads state.glowBrightness as a multiplier
    // every frame.
    kind: "range",
    id: "glowBrightnessSlider",
    label: {
      id: "glowBrightnessLabel",
      text: (s) => `${s.glowBrightness.toFixed(2)}×`,
    },
    numeric: numericControl(
      "Glow brightness",
      PARAM.glowBrightness.min,
      PARAM.glowBrightness.max,
      0.05,
      (s) => s.glowBrightness,
      setGlowBrightness,
    ),
    read: (s) => String(s.glowBrightness),
    apply: (s, raw) => setGlowBrightness(s, Number(raw)),
  },
  {
    kind: "select",
    id: "colorMode",
    // colorModeRow stays visible-disabled while non-flat (the shader colors
    // from the rotated w instead); this guard is the mutation backstop.
    view: "flat",
    read: (s) => s.colorMode,
    apply: (s, raw) => setColorMode(s, raw as ColorMode),
    effect: (s, fx) => applyRenderColorInputEffects(s, fx, { points: "flat" }),
  },
  {
    // Solid presents the same flat modes as Points plus one UI-only Orbit
    // palette branch. That branch maps to solid.paletteId; every ordinary
    // mode maps back to the existing legacy sentinel and shared definition.
    kind: "select",
    id: "solidColorMode",
    view: "flat",
    read: (s) => solidColorModeValue(s, "flat"),
    apply: (s, raw) => setSolidColorModeValue(s, raw, "flat"),
    effect: solidColorModeEffect("flat"),
  },
  {
    // The ramp-palette select: swaps the height/radius color-mode ramps'
    // built-in colors for a gradient palette (see color.ts's
    // buildColorModeLUT). Live in BOTH views (no `view` guard): the 4D
    // projection's By Height and By 4D Radius modes follow the same selection, so the
    // one row sits statically beneath the flat/4D color-select pair in the
    // Color section (see ui.ts's rampPaletteRow gating). Recolors the
    // live cloud over the cached run — like colorMode/colorGamma, never a
    // regenerate; recolor/applyFourDColor each no-op in the other view, so
    // exactly the displayed cloud re-bakes. The atomic worker forward below
    // also re-accumulates an effective legacy Flame/Solid render without
    // rebuilding its geometry, while staging under a structural palette.
    kind: "select",
    id: "rampPalette",
    read: (s) => s.rampPaletteId,
    apply: (s, raw) => setRampPaletteId(s, raw as PaletteSelection),
    effect: (s, fx) =>
      applyRenderColorInputEffects(s, fx, {
        points: "both",
        surfaceRamp: true,
        trackAutoBackground: true,
      }),
  },
  {
    // Solid's renderer-owned presentation of the same authored ramp. It is
    // shown only when the leading Color Mode consumes a one-dimensional ramp;
    // the worker command decides whether to restart.
    kind: "select",
    id: "solidRampPalette",
    read: (s) => s.rampPaletteId,
    apply: (s, raw) => setRampPaletteId(s, raw as PaletteSelection),
    effect: (s, fx) =>
      applyRenderColorInputEffects(s, fx, {
        points: "both",
        surfaceRamp: true,
        trackAutoBackground: true,
      }),
  },
  {
    // The color-contrast slider — `apply` converts the slider's log-scale
    // position to the actual gamma. Only shown while the active flat or 4D
    // color mode is height/radius/position (see ui.ts's colorGammaRow).
    kind: "range",
    id: "colorGammaSlider",
    label: { id: "colorGammaLabel", text: (s) => s.colorGamma.toFixed(2) },
    numeric: numericControl(
      "Color contrast",
      PARAM.colorGamma.min,
      PARAM.colorGamma.max,
      0.01,
      (s) => s.colorGamma,
      setColorGamma,
      {
        rangeToNumber: sliderToColorGamma,
        numberToRange: colorGammaToSlider,
      },
    ),
    read: (s) => String(colorGammaToSlider(s.colorGamma)),
    apply: (s, raw) => setColorGamma(s, sliderToColorGamma(Number(raw))),
    effect: (s, fx) =>
      applyRenderColorInputEffects(s, fx, {
        points: "both",
        surfaceRamp: true,
      }),
  },
  {
    kind: "range",
    id: "solidColorGammaSlider",
    label: {
      id: "solidColorGammaLabel",
      text: (s) => s.colorGamma.toFixed(2),
    },
    numeric: numericControl(
      "Solid color contrast",
      PARAM.colorGamma.min,
      PARAM.colorGamma.max,
      0.01,
      (s) => s.colorGamma,
      setColorGamma,
      {
        rangeToNumber: sliderToColorGamma,
        numberToRange: colorGammaToSlider,
      },
    ),
    read: (s) => String(colorGammaToSlider(s.colorGamma)),
    apply: (s, raw) => setColorGamma(s, sliderToColorGamma(Number(raw))),
    effect: (s, fx) =>
      applyRenderColorInputEffects(s, fx, {
        points: "both",
        surfaceRamp: true,
      }),
  },
  {
    kind: "select",
    id: "renderStyle",
    // Glow/Bloom and DOF have dedicated 4D paths. Aerial/EDL remain disabled
    // in the non-flat UI; keep this mutation backstop for synthetic events.
    read: (s) => s.renderStyle,
    apply: (s, raw) =>
      systemIsNonFlat(s) &&
      raw !== "depthFade" &&
      raw !== "glow" &&
      raw !== "dof"
        ? s
        : setRenderStyle(s, raw as RenderStyle),
    effect: (s, fx) => {
      fx.scene.setRenderStyle(s.renderStyle);
      // Reset glow exposure so no stale factor sticks when switching away.
      if (s.renderStyle !== "glow") fx.scene.setGlowExposure(1);
    },
  },
  {
    // The Background select: which gradient or transient image source every
    // renderer shows — see background.ts. No `view` guard: the backdrop
    // applies to the 4D projection exactly like the 3D explorer. Landing on
    // Custom seeds the authored slot from the backdrop being replaced (see
    // setBackgroundMode); the custom color pickers themselves are a bespoke
    // ui.ts row (onBackgroundCustom), like the position axis colors.
    kind: "select",
    id: "background",
    read: (s) => s.background.mode,
    apply: (s, raw) => setBackgroundMode(s, raw as BackgroundMode),
    effect: (s, fx) => fx.applyBackground(),
  },
  {
    // The Shape select: the backdrop's gradient SHAPE — linear ramp or radial
    // vignette — orthogonal to the Background select's gradient choices (see
    // background.ts's BackgroundParams doc), and hidden while Flame selects a
    // per-pixel image. Same no-`view`-guard, same fx.applyBackground() push:
    // one shared effect moves both mode and shape edits through the app's
    // backdrop coordinator, which reads the shape off state itself.
    kind: "select",
    id: "backgroundShape",
    read: (s) => s.background.shape ?? "linear",
    apply: (s, raw) => setBackgroundShape(s, raw as BackgroundShape),
    effect: (s, fx) => fx.applyBackground(),
  },
  {
    // The generated backdrop owns its palette instead of borrowing whichever
    // renderer happens to be active. The row is visible only in Flame
    // background mode (ui.ts), but the authored value persists dormantly.
    // trackAutoBackground is also the app's guarded decorative-Flame refresh
    // coordinator, despite its historical name.
    kind: "select",
    id: "backgroundFlamePalette",
    read: (s) => s.background.flamePaletteId ?? DEFAULT_FLAME_PALETTE,
    apply: (s, raw) => setBackgroundFlamePaletteId(s, raw as PaletteSelection),
    effect: (s, fx) => fx.trackAutoBackground(),
  },
  {
    // The Fog slider's four-property record (docs/panel-ia.md): authored
    // Scene / Look document state, consumed live by flat Points Depth Fade /
    // Aerial Haze, Solid, every Surface tracer, and the Points Balloon's
    // bounded fade horizon. Flame, non-flat Points, and the other flat Points
    // styles have no main-cloud fog consumer; ui.ts keeps the authored row
    // visible but disables it beside its scope reason, except that an enabled
    // Points Balloon keeps density live for its horizon.
    kind: "range",
    id: "fogSlider",
    label: { id: "fogLabel", text: (s) => `${s.fogDensity.toFixed(2)}×` },
    numeric: numericControl(
      "Fog density",
      PARAM.fogDensity.min,
      PARAM.fogDensity.max,
      0.05,
      (s) => s.fogDensity,
      setFogDensity,
    ),
    read: (s) => String(s.fogDensity),
    apply: (s, raw) => setFogDensity(s, Number(raw)),
    effect: (s, fx) => fx.scene.setFogDensity(s.fogDensity),
  },
  {
    // The fog TINT strength: the blend-weight half of the same authored Look
    // pair, live for the main fog consumers above but NOT for Balloon's
    // brightness-only horizon. ui.ts therefore gates it independently of
    // fogSlider. The color half is a bespoke picker (ui.ts's onFogTint), like
    // the backdrop stops — this entry only carries the 0..1 strength slider,
    // converting the paired hex color to rgb01 at the point of use rather
    // than storing it twice.
    kind: "range",
    id: "fogTintStrength",
    label: {
      id: "fogTintLabel",
      text: (s) => `${Math.round(s.fogTintStrength * 100)}%`,
    },
    numeric: numericControl(
      "Fog tint strength",
      PARAM.fogTintStrength.min,
      PARAM.fogTintStrength.max,
      0.01,
      (s) => s.fogTintStrength,
      setFogTintStrength,
    ),
    read: (s) => String(s.fogTintStrength),
    apply: (s, raw) => setFogTintStrength(s, Number(raw)),
    effect: (s, fx) =>
      fx.scene.setFogTint(hexToRgb01(s.fogTint), s.fogTintStrength),
  },
  {
    kind: "checkbox",
    id: "showGuides",
    read: (s) => s.showGuides,
    apply: (s, checked) => setShowGuides(s, checked),
    effect: (s, fx) => fx.scene.setGuidesVisible(s.showGuides),
  },
  {
    // Session preference: autoUpdate never enters the encoded scene document
    // (persist.ts keeps it from `base` on restore), so flipping it is not an
    // undoable/saved edit.
    kind: "checkbox",
    id: "autoUpdate",
    persisted: false,
    read: (s) => s.autoUpdate,
    apply: (s, checked) => setAutoUpdate(s, checked),
    effect: (s, fx) => {
      if (s.autoUpdate) fx.resumePointAutoUpdate();
    },
  },
  {
    // The adaptive-resolution governor's opt-out: like autoUpdate, a
    // session-only preference describing THIS device's headroom, not the
    // scene, so it never enters the encoded document. No effect: main.ts's
    // animate loop reads state.adaptiveResolution directly every frame
    // (governResolution) — there is nothing to forward or re-render here.
    kind: "checkbox",
    id: "adaptiveResolutionCheckbox",
    persisted: false,
    read: (s) => s.adaptiveResolution,
    apply: (s, checked) => setAdaptiveResolution(s, checked),
  },
  {
    // The balloon echo checkbox: PERSISTED — the balloon graduates from
    // session-only view toggle to scene content, so a checkbox edit now
    // cuts an undo checkpoint and a debounced save like any other
    // appearance control. Applies both the enabled flag AND the current
    // radius so switching on shows the echo at the slider's authored size,
    // not whatever the scene's last (or never-set) radius happened to be.
    // cancelBalloonSweep takes over from an in-flight Inflate replay — see
    // its doc; this only ever runs from the DOM checkbox's own "change"
    // event — the sweep's own per-tick reducer calls write state/scene
    // directly and so never reach (or persist through) this table-driven
    // pipeline at all.
    kind: "checkbox",
    id: "balloonEchoCheckbox",
    read: (s) => s.balloonEcho,
    apply: (s, checked) => setBalloonEcho(s, checked),
    effect: (s, fx) => {
      if (s.balloonEcho) applyBalloonPaletteToScene(s, fx);
      fx.syncPointBalloonEcho(s.balloonEcho);
      fx.scene.setBalloonEchoRadius(s.balloonRadius);
      fx.cancelBalloonSweep();
      const lattice = s.tiling && isLatticeTilingSpec(s.tiling);
      if (lattice) fx.regenerateIfAutoUpdate();
      if (s.renderMode === "flame") fx.restartFlameRender();
      if (s.renderMode === "surface") fx.restartSurfaceRender();
      // Lattice tiling changes availability with Balloon. The router updates
      // the live 3D material or replaces 4D density while preserving a held
      // frame whose dimension no longer matches the document.
      if (s.renderMode === "solid") {
        if (lattice) fx.applySolidTilingEdit();
        else fx.syncSolidTiling();
      }
    },
  },
  {
    // One shared editor owns this selection. Unlike radius/tint, the row
    // stays reachable while the balloon is off so a look can be prepared
    // before enabling it; the shared effect's off guard keeps that authoring
    // renderer-inert until then.
    kind: "select",
    id: "balloonPalette",
    read: (s) => s.balloonPaletteId,
    apply: (s, raw) => setBalloonPaletteId(s, raw as BalloonPaletteSelection),
    effect: balloonPaletteEffect,
  },
  {
    // The balloon echo's radius slider — a plain 1:1 numeric mapping like
    // pointSizeSlider, persisted like the checkbox above. Live effect
    // (unlike numPointsSlider's deferred commit): re-inverting the shared
    // point buffer through the shader is a uniform write, not a
    // regenerate, so every drag tick can push it — each tick coalesces
    // into the drag's one undo checkpoint exactly like pointSizeSlider's
    // own live effect. The Inflate sweep (onBalloonInflate/tickLogic)
    // moves this same field every frame via its own direct reducer + scene
    // calls, bypassing this table entirely — the sweep itself is never an
    // undoable/saved edit, only wherever it settles rides the next
    // ordinary debounced save.
    kind: "range",
    id: "balloonRadiusSlider",
    label: {
      id: "balloonRadiusLabel",
      text: (s) => `${s.balloonRadius.toFixed(2)}×`,
    },
    numeric: numericControl(
      "Balloon size",
      PARAM.balloonRadius.min,
      PARAM.balloonRadius.max,
      0.01,
      (s) => s.balloonRadius,
      setBalloonRadius,
    ),
    read: (s) => String(s.balloonRadius),
    apply: (s, raw) => setBalloonRadius(s, Number(raw)),
    effect: (s, fx) => {
      fx.scene.setBalloonEchoRadius(s.balloonRadius);
      fx.scene.setSurfaceBalloonRadius(s.balloonRadius);
      fx.cancelBalloonSweep();
      if (s.renderMode === "flame") fx.restartFlameRender();
    },
  },
  {
    // Independent balloon color: the blend-weight half of the echo's own
    // tint pair, next to balloonRadiusSlider above. The color half is a
    // bespoke picker (ui.ts's onBalloonTint),
    // like fogTintStrength's onFogTint above — this entry only carries the
    // 0..1 strength slider, converting the paired hex color to rgb01 at the
    // point of use rather than storing it twice.
    kind: "range",
    id: "balloonTintStrength",
    label: {
      id: "balloonTintLabel",
      text: (s) => `${Math.round(s.balloonTintStrength * 100)}%`,
    },
    numeric: numericControl(
      "Balloon tint strength",
      PARAM.balloonTintStrength.min,
      PARAM.balloonTintStrength.max,
      0.01,
      (s) => s.balloonTintStrength,
      setBalloonTintStrength,
    ),
    read: (s) => String(s.balloonTintStrength),
    apply: (s, raw) => setBalloonTintStrength(s, Number(raw)),
    effect: (s, fx) => {
      fx.scene.setBalloonTint(hexToRgb01(s.balloonTint), s.balloonTintStrength);
      if (s.renderMode === "flame") fx.restartFlameRender();
    },
  },
  // ——— Export ———
  {
    // Save-PNG export size: a session preference like autoUpdate /
    // adaptiveResolution (never enters the scene document — and for flame it
    // sets the LIVE render's cost, which a shared link must not carry to
    // another machine). Points/solid read it at capture time (main.ts's
    // onSavePng), so no effect there; an ACTIVE flame render accumulates at
    // the export size and must re-accumulate at the new one — its
    // histogram/shared-frame dims are fixed at start, like the solid grid —
    // hence the restart on a real change, mirroring solidResolutionSlider.
    kind: "select",
    id: "exportScale",
    persisted: false,
    read: (s) => String(s.exportScale),
    apply: (s, raw) => setExportScale(s, Number(raw) as ExportScale),
    effect: (s, fx, previous) => {
      if (s.renderMode === "flame" && s.exportScale !== previous.exportScale) {
        fx.restartFlameRender();
      }
    },
  },
  // ——— Symmetry (live in BOTH views: the 4D chaos game has a post-rotation
  // stage of its own, and a w-plane or nonzero twist makes the system itself
  // 4D, so no authored kaleidoscope is ever inert) ———
  {
    kind: "range",
    id: "symmetryOrderSlider",
    label: {
      id: "symmetryOrderLabel",
      text: (s) => `${s.symmetry.order}-fold`,
    },
    numeric: numericControl(
      "Symmetry order",
      PARAM.symmetryOrder.min,
      PARAM.symmetryOrder.max,
      1,
      (s) => s.symmetry.order,
      setSymmetryOrder,
    ),
    read: (s) => String(s.symmetry.order),
    apply: (s, raw) => setSymmetryOrder(s, Number(raw)),
    effect: symmetryEffect,
  },
  {
    // The plane the kaleidoscope turns in (renamed from the axis it turned
    // about) — all six coordinate planes; picking a w-plane is one of the
    // few edits that flips systemIsNonFlat without touching a transform
    // (`affine4.ts`'s `symmetryIsNonFlat`).
    kind: "select",
    id: "symmetryPlane",
    read: (s) => s.symmetry.plane,
    apply: (s, raw) => setSymmetryPlane(s, raw as SymmetryPlane),
    effect: symmetryEffect,
  },
  {
    // The kaleidoscope's twist: the second angle of a 4D double rotation,
    // in whole sectors — 0 is a simple rotation, anything else makes the
    // system 4D like a w-plane does. The slider's range is the STATIC `[0,
    // MAX_SYMMETRY_ORDER - 1]` span; `setSymmetryTwist` is the single
    // INTERACTIVE clamp (down to the CURRENT order's last distinct value,
    // `order - 1`); a loaded document meets the same `[0, order)` policy
    // in `persist.ts`'s decoder — the mirror of `order`'s own decode-time
    // clamp — so out-of-range values never reach state from either door.
    kind: "range",
    id: "symmetryTwistSlider",
    label: {
      id: "symmetryTwistLabel",
      text: (s) => String(s.symmetry.twist ?? 0),
    },
    numeric: numericControl(
      "Symmetry twist",
      PARAM.symmetryTwist.min,
      PARAM.symmetryTwist.max,
      1,
      (s) => s.symmetry.twist ?? 0,
      setSymmetryTwist,
    ),
    read: (s) => String(s.symmetry.twist ?? 0),
    apply: (s, raw) => setSymmetryTwist(s, Number(raw)),
    effect: symmetryEffect,
  },
  // ——— Space tiling: authored Scene geometry, not a Surface renderer
  // preference. The arm chooser picks the finite reflection vocabulary or
  // the mirrored lattice; the chamber comes from the group and the optional
  // ShapeSpec clip below only NARROWS the content (both arms).
  // Points and Flame consume the bounded image plan; Solid folds its material
  // (3D) or bakes pre-projection images (4D); Surface keeps its query-fold
  // implementation. ———
  {
    kind: "checkbox",
    id: "tilingEnabledCheckbox",
    read: (s) => s.tiling !== undefined,
    apply: (s, checked) =>
      checked
        ? s.tiling
          ? s
          : setTiling(s, { group: systemIsNonFlat(s) ? "a4" : "a3" })
        : setTiling(s, null),
    effect: tilingEffect,
  },
  {
    // The arm chooser: the finite reflection groups or the mirrored
    // lattice. The block's discriminator IS the kind, so converting in
    // either direction preserves the shared clip and loses only the other
    // arm's parameter (the group or the cell scale — the a3/a4 default
    // mirrors the checkbox's own on-default).
    kind: "select",
    id: "tilingKind",
    read: (s) =>
      s.tiling && isLatticeTilingSpec(s.tiling) ? "lattice" : "reflection",
    apply: (s, raw) => {
      if (!s.tiling) return s;
      const lattice = isLatticeTilingSpec(s.tiling);
      if (raw === "lattice" && lattice) return s;
      if (raw === "reflection" && !lattice) return s;
      if (raw === "lattice") {
        return setTiling(s, {
          kind: "lattice",
          cellScale: LATTICE_CELL_SCALE_DEFAULT,
          ...(s.tiling.clip ? { clip: s.tiling.clip } : {}),
        });
      }
      if (raw === "reflection") {
        if (!isLatticeTilingSpec(s.tiling)) return s;
        const { kind: _kind, cellScale: _scale, ...finite } = s.tiling;
        return setTiling(s, {
          group: systemIsNonFlat(s) ? "a4" : "a3",
          ...(finite.clip ? { clip: finite.clip } : {}),
        });
      }
      return s;
    },
    effect: tilingEffect,
  },
  {
    kind: "select",
    id: "tilingGroup",
    read: (s) =>
      s.tiling && !isLatticeTilingSpec(s.tiling)
        ? s.tiling.group
        : systemIsNonFlat(s)
          ? "a4"
          : "a3",
    apply: (s, raw) => {
      if (!s.tiling || isLatticeTilingSpec(s.tiling)) return s;
      const group = TILING_GROUPS.find((candidate) => candidate === raw);
      return group ? setTiling(s, { ...s.tiling, group }) : s;
    },
    effect: tilingEffect,
  },
  {
    // The mirrored lattice's one authored parameter: h = cellScale * R,
    // where R is the estimator's certified radius. Surface consumes it live
    // through the GLSL uniform / WGSL params tail; Points must regenerate
    // because the bounded raw image carrier changes with h.
    kind: "range",
    id: "tilingCellScaleSlider",
    label: {
      id: "tilingCellScaleLabel",
      text: (s) => {
        const cellScale =
          s.tiling && isLatticeTilingSpec(s.tiling)
            ? s.tiling.cellScale
            : LATTICE_CELL_SCALE_DEFAULT;
        return `${cellScale.toFixed(2)}×`;
      },
    },
    numeric: numericControl(
      "Lattice cell scale",
      LATTICE_CELL_SCALE_MIN,
      LATTICE_CELL_SCALE_MAX,
      0.05,
      (s) =>
        s.tiling && isLatticeTilingSpec(s.tiling)
          ? s.tiling.cellScale
          : LATTICE_CELL_SCALE_DEFAULT,
      (s, value) => {
        if (!s.tiling || !isLatticeTilingSpec(s.tiling)) return s;
        return setTiling(s, {
          ...s.tiling,
          cellScale: clamp(
            value,
            LATTICE_CELL_SCALE_MIN,
            LATTICE_CELL_SCALE_MAX,
          ),
        });
      },
      { precision: 2 },
    ),
    read: (s) =>
      String(
        s.tiling && isLatticeTilingSpec(s.tiling)
          ? s.tiling.cellScale
          : LATTICE_CELL_SCALE_DEFAULT,
      ),
    apply: (s, raw) => {
      if (!s.tiling || !isLatticeTilingSpec(s.tiling)) return s;
      const value = clamp(
        Number(raw),
        LATTICE_CELL_SCALE_MIN,
        LATTICE_CELL_SCALE_MAX,
      );
      if (!Number.isFinite(value)) return s;
      return setTiling(s, { ...s.tiling, cellScale: value });
    },
    effect: tilingScaleEffect,
  },
  // ——— Sphere inversion: the optional authored subject that replaces the
  // transform system (sphere-inversion-controls.ts carries the panel-IA
  // record and the public ranges). The checkbox adds a showcase's form in
  // the scene's current dimension and removes the block; the selects and
  // sliders write one field each, absent-means-default. ———
  {
    kind: "checkbox",
    id: "sphereInversionEnabledCheckbox",
    read: (s) => s.sphereInversion !== undefined,
    apply: (s, checked) =>
      checked
        ? s.sphereInversion
          ? s
          : setSphereInversion(
              s,
              defaultSphereInversionBlock(systemIsNonFlat(s)),
            )
        : s.sphereInversion
          ? setSphereInversion(s, null)
          : s,
    effect: sphereInversionEffect,
  },
  {
    kind: "select",
    id: "sphereInversionArrangement",
    read: (s) =>
      s.sphereInversion
        ? sphereInversionArrangementValue(s.sphereInversion)
        : "oct6",
    apply: (s, raw) => {
      if (!s.sphereInversion) return s;
      const next = withSphereInversionArrangement(s.sphereInversion, raw);
      return next === s.sphereInversion ? s : setSphereInversion(s, next);
    },
    effect: sphereInversionEffect,
  },
  sphereInversionRange(
    "sphereInversionRadiusSlider",
    "sphereInversionRadiusLabel",
    "Sphere radius",
    "radiusFraction",
  ),
  {
    kind: "select",
    id: "sphereInversionSeedKind",
    read: (s) =>
      s.sphereInversion
        ? sphereInversionSeedKindValue(s.sphereInversion)
        : "ball",
    apply: (s, raw) => {
      if (!s.sphereInversion) return s;
      const kind = SPHERE_INVERSION_SEED_KINDS.find((k) => k === raw);
      if (!kind) return s;
      const next = withSphereInversionSeedKind(s.sphereInversion, kind);
      return next === s.sphereInversion ? s : setSphereInversion(s, next);
    },
    effect: sphereInversionEffect,
  },
  sphereInversionRange(
    "sphereInversionSizeSlider",
    "sphereInversionSizeLabel",
    "Seed radius",
    "size",
  ),
  sphereInversionRange(
    "sphereInversionThicknessSlider",
    "sphereInversionThicknessLabel",
    "Shell half-thickness",
    "thickness",
  ),
  sphereInversionRange(
    "sphereInversionCutRadiusSlider",
    "sphereInversionCutRadiusLabel",
    "Cut radius",
    "cutRadius",
  ),
  sphereInversionRange(
    "sphereInversionCutOffsetSlider",
    "sphereInversionCutOffsetLabel",
    "Cut offset",
    "cutOffset",
  ),
  sphereInversionRange(
    "sphereInversionDepthSlider",
    "sphereInversionDepthLabel",
    "Depth",
    "depth",
  ),
  {
    kind: "select",
    id: "sphereInversionMaterial",
    read: (s) =>
      s.sphereInversion
        ? sphereInversionMaterialValue(s.sphereInversion)
        : "classic",
    apply: (s, raw) => {
      if (!s.sphereInversion) return s;
      const next = withSphereInversionMaterial(s.sphereInversion, raw);
      return next === s.sphereInversion ? s : setSphereInversion(s, next);
    },
    effect: sphereInversionMaterialEffect,
  },
  // ——— Glass solid: the finite-solid block the OWNER authors on their own
  // documents (finite-solid.ts's general admission). The checkbox installs
  // the shape-less `{level}` block; the depth select rewrites its level.
  // A shaped block (the glass presets' vocabulary) stays read-only here —
  // its exact construction is the showcase's, and the panel edits the
  // general word tree. Surface-route state only: Points, Flame and Solid
  // keep drawing the attractor, so the effect never regenerates the cloud —
  // the gate re-derives and a live Surface session restarts (the block is
  // read once per enter; a general session recompiles its kernels for the
  // new construction). ———
  {
    kind: "checkbox",
    id: "glassSolidEnabledCheckbox",
    read: (s) => s.finiteSolid !== undefined,
    apply: (s, checked) => {
      if (checked) {
        if (s.finiteSolid) return s;
        return setFiniteSolid(s, { level: GLASS_SOLID_DEFAULT_DEPTH });
      }
      return s.finiteSolid ? setFiniteSolid(s, null) : s;
    },
    effect: glassSolidEffect,
  },
  {
    kind: "select",
    id: "glassSolidDepthSelect",
    read: (s) => {
      const level = s.finiteSolid?.level;
      // A refused block's out-of-band level shows as no selection; the
      // refusal disclosure beside the row carries it.
      return level !== undefined && isGlassSolidDepth(level)
        ? String(level)
        : "";
    },
    apply: (s, raw) => {
      const block = s.finiteSolid;
      if (!block) return s;
      // An empty selection (a refused out-of-band level) is not 0: the
      // domain is the select's own option values.
      const level = Number(raw);
      if (raw === "" || !isGlassSolidDepth(level)) return s;
      if (block.level === level) return s;
      // A shaped block keeps its shape through a depth rewrite (the
      // disabled UI is the real gate; this is the belt to its braces).
      return setFiniteSolid(
        s,
        "shape" in block ? { ...block, level } : { level },
      );
    },
    effect: glassSolidEffect,
  },
  {
    kind: "select",
    id: "tilingClip",
    read: tilingClipSelectValue,
    apply: (s, raw) => {
      if (!s.tiling || raw === "authored") return s;
      if (raw === "") {
        const { clip: _clip, ...withoutClip } = s.tiling;
        return setTiling(s, withoutClip);
      }
      const clip = bundledShapeEntry(raw)?.shape;
      return clip ? setTiling(s, { ...s.tiling, clip }) : s;
    },
    effect: tilingEffect,
  },
  // ——— 4D look (non-flat systems only; each row lives beside its flat
  // sibling in the Color or Depth section) ———
  {
    // The 4D color select — re-points the 4D shader's color source (and
    // re-bakes the attribute for the baked modes) without re-running the
    // chaos game.
    kind: "select",
    id: "fourDColor",
    view: "nonFlat",
    read: (s) => s.fourDColor,
    apply: (s, raw) => setFourDColor(s, raw as FourDColorMode),
    effect: (s, fx) => applyRenderColorInputEffects(s, fx, { points: "fourD" }),
  },
  {
    // Non-flat twin of Solid's flattened selector: the Points 4D choices plus
    // Orbit palette, with the same wire mapping as the flat control above.
    kind: "select",
    id: "solidFourDColor",
    view: "nonFlat",
    read: (s) => solidColorModeValue(s, "fourD"),
    apply: (s, raw) => setSolidColorModeValue(s, raw, "fourD"),
    effect: solidColorModeEffect("fourD"),
  },
  {
    // The 4D camera-depth fade edits the persisted scene document — authored
    // look like fourDColor, distinct from the optional Saved-view rotor/slice
    // pose and the browser/session-owned automatic-motion controls, which stay
    // hand-built in ui.ts.
    kind: "checkbox",
    id: "fourDDepthFadeToggle",
    view: "nonFlat",
    read: (s) => s.fourDDepthFade,
    apply: (s, checked) => setFourDDepthFade(s, checked),
    effect: (s, fx) => fx.scene.setFourDDepthFade(s.fourDDepthFade),
  },
  // ——— Flame render ———
  {
    kind: "range",
    id: "flameExposureSlider",
    label: {
      id: "flameExposureLabel",
      text: (s) => `${s.flame.exposure.toFixed(2)}×`,
    },
    numeric: numericControl(
      "Flame exposure",
      PARAM.flameExposure.min,
      PARAM.flameExposure.max,
      0.05,
      (s) => s.flame.exposure,
      setFlameExposure,
    ),
    read: (s) => String(s.flame.exposure),
    apply: (s, raw) => setFlameExposure(s, Number(raw)),
    effect: liveTonemapEffect((s) => ({
      type: "setExposure",
      exposure: s.flame.exposure,
    })),
  },
  {
    // The Quality slider carries a detent INDEX, not the raw count: a
    // persisted/shared scene can hold a non-detent value (e.g. an old
    // scene's 37M), so `read` snaps the thumb to the nearest detent for
    // display while state keeps the exact value until the user actually
    // moves the slider.
    kind: "range",
    id: "flameIterationsSlider",
    label: {
      id: "flameIterationsLabel",
      text: (s) => formatIterationCount(s.flame.iterations),
    },
    numeric: numericControl(
      "Flame iterations",
      PARAM.flameIterations.min,
      PARAM.flameIterations.max,
      1,
      (s) => s.flame.iterations,
      setFlameIterations,
      {
        rangeToNumber: (raw) =>
          detentValue(String(raw), FLAME_ITERATION_DETENTS),
        numberToRange: nearestFlameIterationDetentIndex,
      },
    ),
    read: (s) => String(nearestFlameIterationDetentIndex(s.flame.iterations)),
    apply: (s, raw) =>
      setFlameIterations(s, detentValue(raw, FLAME_ITERATION_DETENTS)),
    effect: (s, fx) =>
      fx.postFlame({
        type: "setIterationsBudget",
        iterations: s.flame.iterations,
      }),
  },
  {
    kind: "range",
    id: "flameGammaSlider",
    label: { id: "flameGammaLabel", text: (s) => s.flame.gamma.toFixed(2) },
    numeric: numericControl(
      "Flame gamma",
      PARAM.flameGamma.min,
      PARAM.flameGamma.max,
      0.1,
      (s) => s.flame.gamma,
      setFlameGamma,
    ),
    read: (s) => String(s.flame.gamma),
    apply: (s, raw) => setFlameGamma(s, Number(raw)),
    effect: liveTonemapEffect((s) => ({
      type: "setGamma",
      gamma: s.flame.gamma,
    })),
  },
  {
    kind: "range",
    id: "flameVibrancySlider",
    label: {
      id: "flameVibrancyLabel",
      text: (s) => `${Math.round(s.flame.vibrancy * 100)}%`,
    },
    numeric: numericControl(
      "Flame vibrancy",
      PARAM.flameVibrancy.min,
      PARAM.flameVibrancy.max,
      0.05,
      (s) => s.flame.vibrancy,
      setFlameVibrancy,
    ),
    read: (s) => String(s.flame.vibrancy),
    apply: (s, raw) => setFlameVibrancy(s, Number(raw)),
    effect: liveTonemapEffect((s) => ({
      type: "setVibrancy",
      vibrancy: s.flame.vibrancy,
    })),
  },
  {
    // flam3's highlight_power, as a switch plus its dependent power slider.
    // Panel-IA record (docs/panel-ia.md): Renderer (Flame tone); consumed by
    // Flame only, 3D and 4D alike (one CPU tone-map); document lifetime
    // (off removes the field, so a classic scene's link is unchanged); live
    // — it re-tone-maps the current accumulation, never restarts it.
    kind: "checkbox",
    id: "flameHighlightCheckbox",
    read: (s) => s.flame.highlightPower !== undefined,
    apply: (s, checked) => setFlameHighlight(s, checked),
    effect: liveTonemapEffect(highlightPowerCommand),
  },
  {
    // Dependent detail of flameHighlightCheckbox: hidden while it is off
    // (ui.ts syncFlameHighlightRow). Reads the default while off so the
    // hidden slider never shows NaN; its reducer refuses to switch it on.
    kind: "range",
    id: "flameHighlightPowerSlider",
    label: {
      id: "flameHighlightPowerLabel",
      text: (s) => shownHighlightPower(s).toFixed(2),
    },
    numeric: numericControl(
      "Flame highlight power",
      PARAM.flameHighlightPower.min,
      PARAM.flameHighlightPower.max,
      0.05,
      shownHighlightPower,
      setFlameHighlightPower,
    ),
    read: (s) => String(shownHighlightPower(s)),
    apply: (s, raw) => setFlameHighlightPower(s, Number(raw)),
    effect: liveTonemapEffect(highlightPowerCommand),
  },
  {
    // The supersample slider restarts accumulation: the reducer clamps/
    // rounds, and the worker compares the settled value against its own
    // effective supersample and restarts for us if it actually changed — no
    // need to restart here directly (and regenerate would be premature: the
    // display size hasn't changed, only the accumulator's).
    kind: "range",
    id: "flameSupersampleSlider",
    label: {
      id: "flameSupersampleLabel",
      text: (s) => `${s.flame.supersample}×`,
    },
    numeric: numericControl(
      "Flame supersample",
      PARAM.flameSupersample.min,
      PARAM.flameSupersample.max,
      1,
      (s) => s.flame.supersample,
      setFlameSupersample,
    ),
    read: (s) => String(s.flame.supersample),
    apply: (s, raw) => setFlameSupersample(s, Number(raw)),
    effect: (s, fx) =>
      fx.postFlame({
        type: "setSupersample",
        supersample: s.flame.supersample,
      }),
  },
  {
    // The palette restarts accumulation in the worker (the accumulated color
    // sums bake in the palette); the worker owns that restart, so this just
    // forwards the new palette.
    kind: "select",
    id: "flamePalette",
    read: (s) => s.flame.paletteId,
    apply: (s, raw) => setFlamePaletteId(s, raw as PaletteSelection),
    effect: (s, fx) => {
      fx.postFlame({
        type: "setPalette",
        palette: resolvePalette(s.flame.paletteId, s.customPalette),
      });
      fx.trackAutoBackground();
    },
  },
  // Adaptive density-estimation blur sliders — live-reactive like
  // gamma/vibrancy: the worker re-runs just the finished-frame adaptive
  // pass, never a re-accumulate.
  {
    kind: "range",
    id: "flameEstimatorRadiusSlider",
    label: {
      id: "flameEstimatorRadiusLabel",
      text: (s) => `${s.flame.estimatorRadius.toFixed(1)}px`,
    },
    numeric: numericControl(
      "Flame blur radius",
      PARAM.estimatorRadius.min,
      PARAM.estimatorRadius.max,
      0.5,
      (s) => s.flame.estimatorRadius,
      setFlameEstimatorRadius,
    ),
    read: (s) => String(s.flame.estimatorRadius),
    apply: (s, raw) => setFlameEstimatorRadius(s, Number(raw)),
    effect: (s, fx) =>
      fx.postFlame({
        type: "setEstimatorRadius",
        estimatorRadius: s.flame.estimatorRadius,
      }),
  },
  {
    kind: "range",
    id: "flameEstimatorMinimumRadiusSlider",
    label: {
      id: "flameEstimatorMinimumRadiusLabel",
      text: (s) => `${s.flame.estimatorMinimumRadius.toFixed(1)}px`,
    },
    numeric: numericControl(
      "Flame sharp radius",
      PARAM.estimatorMinimumRadius.min,
      PARAM.estimatorMinimumRadius.max,
      0.5,
      (s) => s.flame.estimatorMinimumRadius,
      setFlameEstimatorMinimumRadius,
    ),
    read: (s) => String(s.flame.estimatorMinimumRadius),
    apply: (s, raw) => setFlameEstimatorMinimumRadius(s, Number(raw)),
    effect: (s, fx) =>
      fx.postFlame({
        type: "setEstimatorMinimumRadius",
        estimatorMinimumRadius: s.flame.estimatorMinimumRadius,
      }),
  },
  {
    kind: "range",
    id: "flameEstimatorCurveSlider",
    label: {
      id: "flameEstimatorCurveLabel",
      text: (s) => s.flame.estimatorCurve.toFixed(2),
    },
    numeric: numericControl(
      "Flame blur falloff",
      PARAM.estimatorCurve.min,
      PARAM.estimatorCurve.max,
      0.05,
      (s) => s.flame.estimatorCurve,
      setFlameEstimatorCurve,
    ),
    read: (s) => String(s.flame.estimatorCurve),
    apply: (s, raw) => setFlameEstimatorCurve(s, Number(raw)),
    effect: (s, fx) =>
      fx.postFlame({
        type: "setEstimatorCurve",
        estimatorCurve: s.flame.estimatorCurve,
      }),
  },
  // ——— Solid render ———
  {
    kind: "range",
    id: "solidThresholdSlider",
    label: {
      id: "solidThresholdLabel",
      text: (s) => s.solid.threshold.toFixed(2),
    },
    numeric: numericControl(
      "Solid surface level",
      PARAM.solidThreshold.min,
      PARAM.solidThreshold.max,
      0.01,
      (s) => s.solid.threshold,
      setSolidThreshold,
    ),
    read: (s) => String(s.solid.threshold),
    apply: (s, raw) => setSolidThreshold(s, Number(raw)),
    effect: solidParamsEffect,
  },
  {
    kind: "range",
    id: "solidLightAzimuthSlider",
    label: {
      id: "solidLightAzimuthLabel",
      text: (s) => `${Math.round(s.solid.lightAzimuth)}°`,
    },
    numeric: numericControl(
      "Solid light angle",
      PARAM.solidLightAzimuth.min,
      PARAM.solidLightAzimuth.max,
      5,
      (s) => s.solid.lightAzimuth,
      setSolidLightAzimuth,
    ),
    read: (s) => String(s.solid.lightAzimuth),
    apply: (s, raw) => setSolidLightAzimuth(s, Number(raw)),
    effect: solidParamsEffect,
  },
  {
    kind: "range",
    id: "solidLightElevationSlider",
    label: {
      id: "solidLightElevationLabel",
      text: (s) => `${Math.round(s.solid.lightElevation)}°`,
    },
    numeric: numericControl(
      "Solid light height",
      PARAM.solidLightElevation.min,
      PARAM.solidLightElevation.max,
      5,
      (s) => s.solid.lightElevation,
      setSolidLightElevation,
    ),
    read: (s) => String(s.solid.lightElevation),
    apply: (s, raw) => setSolidLightElevation(s, Number(raw)),
    effect: solidParamsEffect,
  },
  {
    kind: "range",
    id: "solidAmbientSlider",
    label: {
      id: "solidAmbientLabel",
      text: (s) => `${Math.round(s.solid.ambient * 100)}%`,
    },
    numeric: numericControl(
      "Solid ambient light",
      PARAM.solidAmbient.min,
      PARAM.solidAmbient.max,
      0.05,
      (s) => s.solid.ambient,
      setSolidAmbient,
    ),
    read: (s) => String(s.solid.ambient),
    apply: (s, raw) => setSolidAmbient(s, Number(raw)),
    effect: solidParamsEffect,
  },
  {
    kind: "range",
    id: "solidEnvLightSlider",
    label: {
      id: "solidEnvLightLabel",
      text: (s) => `${Math.round(s.solid.envLight * 100)}%`,
    },
    numeric: numericControl(
      "Solid environment light",
      PARAM.solidEnvLight.min,
      PARAM.solidEnvLight.max,
      0.05,
      (s) => s.solid.envLight,
      setSolidEnvLight,
    ),
    read: (s) => String(s.solid.envLight),
    apply: (s, raw) => setSolidEnvLight(s, Number(raw)),
    effect: solidParamsEffect,
  },
  {
    kind: "checkbox",
    id: "solidFloorEnabledCheckbox",
    read: (s) => s.solid.floorEnabled,
    apply: (s, checked) => setSolidFloorEnabled(s, checked),
    effect: solidParamsEffect,
  },
  {
    // The scene-palette tie's opt-in: live (the tie is a packed albedo,
    // never a shader variant); the re-derive rides the backdrop pipeline
    // trackAutoBackground already drives, whose first act is the tie push.
    kind: "checkbox",
    id: "solidFloorPaletteTieCheckbox",
    read: (s) => s.solid.floorPaletteTie === true,
    apply: (s, checked) => setSolidFloorPaletteTie(s, checked),
    effect: (s, fx) => fx.trackAutoBackground(),
  },
  {
    kind: "select",
    id: "solidFloorPatternSelect",
    read: (s) => s.solid.floorPattern,
    apply: (s, raw) => setSolidFloorPattern(s, raw as SurfaceFloorPattern),
    effect: solidParamsEffect,
  },
  // The pentagrid floor's authored details (revealed by ui.ts's
  // syncSolidFloorRows while the pattern itself is selected).
  ...pentagridSectionControls(SOLID_PENTAGRID_WIRE),
  {
    kind: "range",
    id: "solidFloorTileScaleSlider",
    label: {
      id: "solidFloorTileScaleLabel",
      text: (s) => `${s.solid.floorTileScale.toFixed(2)}×`,
    },
    numeric: numericControl(
      "Solid floor tile size",
      PARAM.solidFloorTileScale.min,
      PARAM.solidFloorTileScale.max,
      0.01,
      (s) => s.solid.floorTileScale,
      setSolidFloorTileScale,
    ),
    read: (s) => String(s.solid.floorTileScale),
    apply: (s, raw) => setSolidFloorTileScale(s, Number(raw)),
    effect: solidParamsEffect,
  },
  {
    kind: "range",
    id: "solidFloorEmissionSlider",
    label: {
      id: "solidFloorEmissionLabel",
      text: (s) => s.solid.floorEmission.toFixed(2),
    },
    numeric: numericControl(
      "Solid floor light",
      PARAM.solidFloorEmission.min,
      PARAM.solidFloorEmission.max,
      0.05,
      (s) => s.solid.floorEmission,
      setSolidFloorEmission,
    ),
    read: (s) => String(s.solid.floorEmission),
    apply: (s, raw) => setSolidFloorEmission(s, Number(raw)),
    effect: solidParamsEffect,
  },
  {
    // Like the flame palette: restarts accumulation in the worker (the
    // colors bake into avgRGB); the worker owns that restart.
    kind: "select",
    id: "solidPalette",
    read: (s) => s.solid.paletteId,
    apply: (s, raw) => setSolidPaletteId(s, raw as PaletteSelection),
    effect: (s, fx) => {
      fx.postVoxel({
        type: "setPalette",
        palette: resolvePalette(s.solid.paletteId, s.customPalette),
      });
      fx.trackAutoBackground();
    },
  },
  {
    kind: "range",
    id: "solidIterationsSlider",
    label: {
      id: "solidIterationsLabel",
      text: (s) => formatIterationCount(s.solid.iterations),
    },
    numeric: numericControl(
      "Solid iterations",
      PARAM.solidIterations.min,
      PARAM.solidIterations.max,
      1,
      (s) => s.solid.iterations,
      setSolidIterations,
      {
        rangeToNumber: (raw) =>
          detentValue(String(raw), SOLID_ITERATION_DETENTS),
        numberToRange: (value) =>
          nearestLogDetentIndex(value, SOLID_ITERATION_DETENTS),
      },
    ),
    read: (s) =>
      String(
        nearestLogDetentIndex(s.solid.iterations, SOLID_ITERATION_DETENTS),
      ),
    apply: (s, raw) =>
      setSolidIterations(s, detentValue(raw, SOLID_ITERATION_DETENTS)),
    effect: (s, fx) =>
      fx.postVoxel({
        type: "setIterationsBudget",
        iterations: s.solid.iterations,
      }),
  },
  {
    // The reducer clamps/snaps to the voxel step; unlike the flame's
    // supersample the worker has no live "change resolution" command (a
    // grid's dimensions are fixed at allocation), so a genuine change while
    // active restarts the whole session — hence the previous-state compare.
    kind: "range",
    id: "solidResolutionSlider",
    label: {
      id: "solidResolutionLabel",
      text: (s) => `${s.solid.resolution}³`,
    },
    numeric: numericControl(
      "Solid resolution",
      PARAM.solidResolution.min,
      PARAM.solidResolution.max,
      PARAM.solidResolution.snap ?? 1,
      (s) => s.solid.resolution,
      setSolidResolution,
      { enforceStep: true },
    ),
    read: (s) => String(s.solid.resolution),
    apply: (s, raw) => setSolidResolution(s, Number(raw)),
    effect: (s, fx, previous) => {
      if (
        s.renderMode === "solid" &&
        s.solid.resolution !== previous.solid.resolution
      ) {
        fx.restartSolidRender();
      }
    },
  },
  // ——— Surface render ———
  // Surface appearance controls are live without rebuilding the DE. Lighting
  // fields push uniforms, DOF re-presents retained metadata, and the
  // antialiasing budget alone restarts the parked-view settle.
  {
    kind: "range",
    id: "surfaceAntialiasSlider",
    label: {
      id: "surfaceAntialiasLabel",
      text: (s) => `${String(s.surface.antialiasSamples)} samples/pixel`,
    },
    numeric: numericControl(
      "Surface antialiasing samples",
      SURFACE_ANTIALIAS_DETENTS[0],
      SURFACE_ANTIALIAS_DETENTS[SURFACE_ANTIALIAS_DETENTS.length - 1],
      1,
      (s) => s.surface.antialiasSamples,
      setSurfaceAntialiasSamples,
      {
        allowedValues: SURFACE_ANTIALIAS_DETENTS,
        rangeToNumber: (raw) =>
          detentValue(String(raw), SURFACE_ANTIALIAS_DETENTS),
        numberToRange: (value) =>
          SURFACE_ANTIALIAS_DETENTS.indexOf(
            value as (typeof SURFACE_ANTIALIAS_DETENTS)[number],
          ),
      },
    ),
    read: (s) =>
      String(
        SURFACE_ANTIALIAS_DETENTS.indexOf(
          s.surface
            .antialiasSamples as (typeof SURFACE_ANTIALIAS_DETENTS)[number],
        ),
      ),
    apply: (s, raw) =>
      setSurfaceAntialiasSamples(
        s,
        detentValue(raw, SURFACE_ANTIALIAS_DETENTS),
      ),
    effect: (s, fx, previous) => {
      if (
        s.renderMode === "surface" &&
        s.surface.antialiasSamples !== previous.surface.antialiasSamples
      ) {
        fx.restartSurfaceRender();
      }
    },
  },
  {
    // Surface owns its own optical treatment instead of borrowing Points'
    // RenderStyle. Metadata is retained regardless of this choice, so the
    // checkbox only re-presents the current frame and never restarts tracing.
    kind: "checkbox",
    id: "surfaceDepthOfFieldCheckbox",
    read: (s) => s.surface.depthOfField,
    apply: (s, checked) => setSurfaceDepthOfField(s, checked),
    effect: (s, fx) => fx.scene.setSurfaceDepthOfField(s.surface.depthOfField),
  },
  {
    kind: "range",
    id: "surfaceLightAzimuthSlider",
    label: {
      id: "surfaceLightAzimuthLabel",
      text: (s) => `${Math.round(s.surface.lightAzimuth)}°`,
    },
    numeric: numericControl(
      "Surface light angle",
      PARAM.surfaceLightAzimuth.min,
      PARAM.surfaceLightAzimuth.max,
      5,
      (s) => s.surface.lightAzimuth,
      setSurfaceLightAzimuth,
    ),
    read: (s) => String(s.surface.lightAzimuth),
    apply: (s, raw) => setSurfaceLightAzimuth(s, Number(raw)),
    effect: surfaceParamsEffect,
  },
  {
    kind: "range",
    id: "surfaceLightElevationSlider",
    label: {
      id: "surfaceLightElevationLabel",
      text: (s) => `${Math.round(s.surface.lightElevation)}°`,
    },
    numeric: numericControl(
      "Surface light height",
      PARAM.surfaceLightElevation.min,
      PARAM.surfaceLightElevation.max,
      5,
      (s) => s.surface.lightElevation,
      setSurfaceLightElevation,
    ),
    read: (s) => String(s.surface.lightElevation),
    apply: (s, raw) => setSurfaceLightElevation(s, Number(raw)),
    effect: surfaceParamsEffect,
  },
  {
    kind: "range",
    id: "surfaceAmbientSlider",
    label: {
      id: "surfaceAmbientLabel",
      text: (s) => `${Math.round(s.surface.ambient * 100)}%`,
    },
    numeric: numericControl(
      "Surface ambient light",
      PARAM.surfaceAmbient.min,
      PARAM.surfaceAmbient.max,
      0.05,
      (s) => s.surface.ambient,
      setSurfaceAmbient,
    ),
    read: (s) => String(s.surface.ambient),
    apply: (s, raw) => setSurfaceAmbient(s, Number(raw)),
    effect: surfaceParamsEffect,
  },
  {
    kind: "range",
    id: "surfaceEnvLightSlider",
    label: {
      id: "surfaceEnvLightLabel",
      text: (s) => `${Math.round(s.surface.envLight * 100)}%`,
    },
    numeric: numericControl(
      "Surface environment light",
      PARAM.surfaceEnvLight.min,
      PARAM.surfaceEnvLight.max,
      0.05,
      (s) => s.surface.envLight,
      setSurfaceEnvLight,
    ),
    read: (s) => String(s.surface.envLight),
    apply: (s, raw) => setSurfaceEnvLight(s, Number(raw)),
    effect: surfaceParamsEffect,
  },
  {
    kind: "select",
    id: "surfaceFloorPatternSelect",
    read: (s) => s.surface.floorPattern,
    apply: (s, raw) => setSurfaceFloorPattern(s, raw as SurfaceFloorPattern),
    effect: surfaceParamsEffect,
  },
  {
    // The Surface floor's own scene-palette tie opt-in — the Solid twin's
    // live albedo rewrite, no restart.
    kind: "checkbox",
    id: "surfaceFloorPaletteTieCheckbox",
    read: (s) => s.surface.floorPaletteTie === true,
    apply: (s, checked) => setSurfaceFloorPaletteTie(s, checked),
    effect: (s, fx) => fx.trackAutoBackground(),
  },
  // The Surface twin of Solid's pentagrid details above.
  ...pentagridSectionControls(SURFACE_PENTAGRID_WIRE),
  {
    kind: "range",
    id: "surfaceFloorTileScaleSlider",
    label: {
      id: "surfaceFloorTileScaleLabel",
      text: (s) => `${s.surface.floorTileScale.toFixed(2)}×`,
    },
    numeric: numericControl(
      "Surface floor tile size",
      PARAM.surfaceFloorTileScale.min,
      PARAM.surfaceFloorTileScale.max,
      0.01,
      (s) => s.surface.floorTileScale,
      setSurfaceFloorTileScale,
    ),
    read: (s) => String(s.surface.floorTileScale),
    apply: (s, raw) => setSurfaceFloorTileScale(s, Number(raw)),
    effect: surfaceParamsEffect,
  },
  {
    kind: "range",
    id: "surfaceFloorEmissionSlider",
    label: {
      id: "surfaceFloorEmissionLabel",
      text: (s) => s.surface.floorEmission.toFixed(2),
    },
    numeric: numericControl(
      "Surface floor light",
      PARAM.surfaceFloorEmission.min,
      PARAM.surfaceFloorEmission.max,
      0.05,
      (s) => s.surface.floorEmission,
      setSurfaceFloorEmission,
    ),
    read: (s) => String(s.surface.floorEmission),
    apply: (s, raw) => setSurfaceFloorEmission(s, Number(raw)),
    effect: surfaceParamsEffect,
  },
  {
    // Color speed: per-level decay of the "palette" source's orbit-trap
    // blend weight — flam3's "color speed" one render over. Only shown
    // while colorSource === "palette" (see ui.ts's surfaceColorSpeedRow
    // gating); inert for every other source, but a plain GPU uniform like
    // its surface siblings, so the effect is the same surfaceParamsEffect
    // push regardless.
    kind: "range",
    id: "surfaceColorSpeedSlider",
    label: {
      id: "surfaceColorSpeedLabel",
      text: (s) => `${Math.round(s.surface.colorSpeed * 100)}%`,
    },
    numeric: numericControl(
      "Surface color speed",
      PARAM.surfaceColorSpeed.min,
      PARAM.surfaceColorSpeed.max,
      0.05,
      (s) => s.surface.colorSpeed,
      setSurfaceColorSpeed,
    ),
    read: (s) => String(s.surface.colorSpeed),
    apply: (s, raw) => setSurfaceColorSpeed(s, Number(raw)),
    effect: surfaceParamsEffect,
  },
  {
    // The surface ground plane checkbox: a persisted Floor toggle for the
    // surface render alone — unlike the Balloon pair above, there is no
    // explorer-echo counterpart in the points render. Ui only disables this
    // authored checkbox while an applicable Surface Balloon encloses it; the
    // reducer remains independent and never clears either flag. Like the
    // shared Balloon checkbox, this is a VARIANT-level change
    // (SURFACE_GROUND_PLANE recompile / compute params-struct size / shade
    // arm), so the effect re-enters the surface session, which re-derives
    // the floor uniforms/kernel choice from state in one sweep — no direct
    // scene call, and no sweep to cancel (the floor has no Inflate replay).
    kind: "checkbox",
    id: "surfaceGroundPlaneCheckbox",
    read: (s) => s.groundPlane,
    apply: (s, checked) => setGroundPlane(s, checked),
    effect: (s, fx) => {
      fx.restartSurfaceRender();
    },
  },
  {
    // Re-points the tracer's base-color dispatch. Unlike the flame/solid
    // palette selects, nothing restarts — there is no accumulation to bake
    // the old source into — so the effect just pushes the settled params
    // AND the LUT the new source needs (surfaceColorLUT returns null for
    // "transform", which has none).
    kind: "select",
    id: "surfaceColorSource",
    read: (s) => s.surface.colorSource,
    apply: (s, raw) => setSurfaceColorSource(s, raw as SurfaceColorSource),
    effect: (s, fx) => {
      fx.scene.setSurfaceParams(s.surface);
      const lut = surfaceColorLUT(s);
      if (lut) fx.scene.setSurfaceColorLUT(lut);
    },
  },
  {
    // Same params+LUT effect as surfaceColorSource above — live-reactive,
    // unlike the flame/solid palette selects, which restart their worker's
    // accumulation because the old palette is baked into it.
    kind: "select",
    id: "surfacePalette",
    read: (s) => s.surface.paletteId,
    apply: (s, raw) => setSurfacePaletteId(s, raw as PaletteSelection),
    effect: (s, fx) => {
      fx.scene.setSurfaceParams(s.surface);
      const lut = surfaceColorLUT(s);
      if (lut) fx.scene.setSurfaceColorLUT(lut);
      fx.trackAutoBackground();
    },
  },
  {
    // Condensation geometry is a Surface-only interpretation of emitter
    // documents. The preset's default is every word depth (absent on the
    // wire); root-only is the useful one-scale shortcut, and Custom exposes
    // the inclusive endpoints. Renderer family, document lifetime, 3D/4D
    // inverse Surface consumer; changes restart the frozen DE/session.
    // main.ts refuses edits that exclude an emitter-only scene's root before
    // changing the document. See docs/panel-ia.md.
    kind: "select",
    id: "surfaceCondensationBandMode",
    read: (s) => condensationBandMode(s),
    apply: (s, raw) =>
      raw === "all"
        ? setCondensationDepthBand(s, null)
        : raw === "root"
          ? setCondensationDepthBand(s, { maxDepth: 0 })
          : setCondensationDepthBand(
              s,
              s.condensationDepthBand?.maxDepth === 0
                ? { minDepth: 1, maxDepth: 1 }
                : (s.condensationDepthBand ?? {
                    minDepth: 1,
                    maxDepth: 1,
                  }),
            ),
    effect: (_s, fx) => {
      fx.refreshSurfaceEligibility();
      fx.restartSurfaceRender();
    },
  },
  {
    kind: "range",
    id: "surfaceCondensationMinSlider",
    label: {
      id: "surfaceCondensationMinLabel",
      text: (s) => String(condensationFirstLevel(s)),
    },
    numeric: numericControl(
      "First shape-copy level",
      0,
      24,
      1,
      condensationFirstLevel,
      (s, value) =>
        setCondensationDepthBand(s, {
          ...(s.condensationDepthBand ?? { maxDepth: 1 }),
          minDepth: value,
        }),
    ),
    read: (s) => String(condensationFirstLevel(s)),
    apply: (s, raw) =>
      setCondensationDepthBand(s, {
        ...(s.condensationDepthBand ?? { maxDepth: 1 }),
        minDepth: Number(raw),
      }),
    effect: (_s, fx) => {
      fx.refreshSurfaceEligibility();
      fx.restartSurfaceRender();
    },
  },
  {
    kind: "range",
    id: "surfaceCondensationMaxSlider",
    label: {
      id: "surfaceCondensationMaxLabel",
      text: (s) => String(s.condensationDepthBand?.maxDepth ?? 1),
    },
    numeric: numericControl(
      "Last shape-copy level",
      0,
      24,
      1,
      (s) => s.condensationDepthBand?.maxDepth ?? 1,
      (s, value) =>
        setCondensationDepthBand(s, {
          ...(s.condensationDepthBand ?? { minDepth: 1 }),
          maxDepth: value,
        }),
    ),
    read: (s) => String(s.condensationDepthBand?.maxDepth ?? 1),
    apply: (s, raw) =>
      setCondensationDepthBand(s, {
        ...(s.condensationDepthBand ?? { minDepth: 1 }),
        maxDepth: Number(raw),
      }),
    effect: (_s, fx) => {
      fx.refreshSurfaceEligibility();
      fx.restartSurfaceRender();
    },
  },
  {
    // The shape trap's SHAPE — the built-ins by name, "" = no trap (the
    // classic-removal value: the block leaves the document outright). A
    // block whose spec matches no built-in — a preset's authored pose, a
    // shared link — reads as the hidden "(authored)" sentinel, and
    // re-picking it is a no-op so a sync can never destroy an authored
    // spec. VARIANT-LEVEL: the shape bakes into both engines' programs
    // (surfaceFragmentFor's splice, the kernels' codegen), so the effect
    // re-enters the session, the shared Balloon checkbox's discipline.
    kind: "select",
    id: "surfaceTrapShape",
    read: (s) => shapeTrapSelectValue(s),
    apply: (s, raw) => {
      if (raw === "authored") return s;
      const bundled = bundledShapeEntry(raw);
      const shape =
        raw === "custom"
          ? defaultAuthoredShape()
          : bundled?.trap
            ? bundled.shape
            : null;
      return setShapeTrap(s, shape ? { ...s.shapeTrap, shape } : null);
    },
    effect: (s, fx) => {
      fx.scene.setSurfaceShapeTrap(s.shapeTrap ?? null);
      fx.restartSurfaceRender();
    },
  },
  {
    // Geometry is a second use of the SAME posed shape. Shape and enable flag
    // select the compiled march term; WGSL also bakes the inclusive band,
    // while GLSL uploads it. Pose stays live on both paths, and every topology
    // edit restarts the session. Routing eligibility changes with the flag:
    // only conformal fold chains can use the distance union.
    kind: "checkbox",
    id: "surfaceTrapGeometryCheckbox",
    read: (s) => s.shapeTrap?.geometry === true,
    apply: (s, checked) =>
      s.shapeTrap ? setShapeTrap(s, { ...s.shapeTrap, geometry: checked }) : s,
    effect: (s, fx) => {
      fx.scene.setSurfaceShapeTrap(s.shapeTrap ?? null);
      fx.refreshSurfaceEligibility();
      fx.restartSurfaceRender();
    },
  },
  {
    kind: "select",
    id: "surfaceTrapGeometryBandMode",
    read: (s) => shapeTrapGeometryBandMode(s),
    apply: (s, raw) => {
      if (!s.shapeTrap) return s;
      return raw === "all"
        ? setShapeTrap(s, {
            ...s.shapeTrap,
            geometry: true,
            geometryLevelMin: undefined,
            geometryLevelMax: undefined,
          })
        : raw === "root"
          ? setShapeTrap(s, {
              ...s.shapeTrap,
              geometry: true,
              geometryLevelMin: 0,
              geometryLevelMax: 0,
            })
          : setShapeTrap(s, {
              ...s.shapeTrap,
              geometry: true,
              ...(shapeTrapGeometryBandMode(s) === "root" ||
              (s.shapeTrap.geometryLevelMin === undefined &&
                s.shapeTrap.geometryLevelMax === undefined)
                ? { geometryLevelMin: 1, geometryLevelMax: 1 }
                : {}),
            });
    },
    effect: (s, fx) => {
      fx.scene.setSurfaceShapeTrap(s.shapeTrap ?? null);
      fx.restartSurfaceRender();
    },
  },
  {
    kind: "range",
    id: "surfaceTrapGeometryMinSlider",
    label: {
      id: "surfaceTrapGeometryMinLabel",
      text: (s) => String(s.shapeTrap?.geometryLevelMin ?? 1),
    },
    numeric: numericControl(
      "First trap geometry level",
      0,
      24,
      1,
      (s) => s.shapeTrap?.geometryLevelMin ?? 1,
      (s, value) =>
        s.shapeTrap
          ? setShapeTrap(s, {
              ...s.shapeTrap,
              geometry: true,
              geometryLevelMin: value,
              geometryLevelMax: s.shapeTrap.geometryLevelMax ?? 1,
            })
          : s,
    ),
    read: (s) => String(s.shapeTrap?.geometryLevelMin ?? 1),
    apply: (s, raw) =>
      s.shapeTrap
        ? setShapeTrap(s, {
            ...s.shapeTrap,
            geometry: true,
            geometryLevelMin: Number(raw),
            geometryLevelMax: s.shapeTrap.geometryLevelMax ?? 1,
          })
        : s,
    effect: (s, fx) => {
      fx.scene.setSurfaceShapeTrap(s.shapeTrap ?? null);
      fx.restartSurfaceRender();
    },
  },
  {
    kind: "range",
    id: "surfaceTrapGeometryMaxSlider",
    label: {
      id: "surfaceTrapGeometryMaxLabel",
      text: (s) => String(s.shapeTrap?.geometryLevelMax ?? 1),
    },
    numeric: numericControl(
      "Last trap geometry level",
      0,
      24,
      1,
      (s) => s.shapeTrap?.geometryLevelMax ?? 1,
      (s, value) =>
        s.shapeTrap
          ? setShapeTrap(s, {
              ...s.shapeTrap,
              geometry: true,
              geometryLevelMin: s.shapeTrap.geometryLevelMin ?? 1,
              geometryLevelMax: value,
            })
          : s,
    ),
    read: (s) => String(s.shapeTrap?.geometryLevelMax ?? 1),
    apply: (s, raw) =>
      s.shapeTrap
        ? setShapeTrap(s, {
            ...s.shapeTrap,
            geometry: true,
            geometryLevelMin: s.shapeTrap.geometryLevelMin ?? 1,
            geometryLevelMax: Number(raw),
          })
        : s,
    effect: (s, fx) => {
      fx.scene.setSurfaceShapeTrap(s.shapeTrap ?? null);
      fx.restartSurfaceRender();
    },
  },
  {
    // The trap's live pose half: scale/position/threshold/fade rewrite
    // uniforms (GLSL) or ride the next frame spec (compute) with no
    // recompile — the shared Balloon radius's cheap path.
    kind: "range",
    id: "surfaceTrapScaleSlider",
    label: {
      id: "surfaceTrapScaleLabel",
      text: (s) => `${(s.shapeTrap?.scale ?? 1).toFixed(2)}×`,
    },
    numeric: numericControl(
      "Shape trap size",
      0.1,
      3,
      0.05,
      (s) => s.shapeTrap?.scale ?? 1,
      (s, value) => updateShapeTrap(s, { scale: value }),
    ),
    read: (s) => String(s.shapeTrap?.scale ?? 1),
    apply: (s, raw) => updateShapeTrap(s, { scale: Number(raw) }),
    effect: shapeTrapLiveEffect,
  },
  {
    kind: "range",
    id: "surfaceTrapXSlider",
    label: {
      id: "surfaceTrapXLabel",
      text: (s) => (s.shapeTrap?.position?.[0] ?? 0).toFixed(2),
    },
    numeric: numericControl(
      "Shape trap X",
      -3,
      3,
      0.05,
      (s) => s.shapeTrap?.position?.[0] ?? 0,
      (s, value) => updateShapeTrapPosition(s, 0, value),
    ),
    read: (s) => String(s.shapeTrap?.position?.[0] ?? 0),
    apply: (s, raw) => updateShapeTrapPosition(s, 0, Number(raw)),
    effect: shapeTrapLiveEffect,
  },
  {
    kind: "range",
    id: "surfaceTrapYSlider",
    label: {
      id: "surfaceTrapYLabel",
      text: (s) => (s.shapeTrap?.position?.[1] ?? 0).toFixed(2),
    },
    numeric: numericControl(
      "Shape trap Y",
      -3,
      3,
      0.05,
      (s) => s.shapeTrap?.position?.[1] ?? 0,
      (s, value) => updateShapeTrapPosition(s, 1, value),
    ),
    read: (s) => String(s.shapeTrap?.position?.[1] ?? 0),
    apply: (s, raw) => updateShapeTrapPosition(s, 1, Number(raw)),
    effect: shapeTrapLiveEffect,
  },
  {
    kind: "range",
    id: "surfaceTrapZSlider",
    label: {
      id: "surfaceTrapZLabel",
      text: (s) => (s.shapeTrap?.position?.[2] ?? 0).toFixed(2),
    },
    numeric: numericControl(
      "Shape trap Z",
      -3,
      3,
      0.05,
      (s) => s.shapeTrap?.position?.[2] ?? 0,
      (s, value) => updateShapeTrapPosition(s, 2, value),
    ),
    read: (s) => String(s.shapeTrap?.position?.[2] ?? 0),
    apply: (s, raw) => updateShapeTrapPosition(s, 2, Number(raw)),
    effect: shapeTrapLiveEffect,
  },
  shapeTrapRotationControl(0, "X"),
  shapeTrapRotationControl(1, "Y"),
  shapeTrapRotationControl(2, "Z"),
  {
    // Min vs first-crossing. On the wire it is a live flag, but the mode
    // re-enters the session by decision (the create-time treatment the
    // shape gets), so the two-mode split never depends on which engine's
    // uniform push happened to land first.
    kind: "select",
    id: "surfaceTrapMode",
    read: (s) => (s.shapeTrap?.mode === "threshold" ? "threshold" : "min"),
    apply: (s, raw) => updateShapeTrap(s, { mode: raw as ShapeTrapMode }),
    effect: (s, fx) => {
      fx.scene.setSurfaceShapeTrap(s.shapeTrap ?? null);
      fx.restartSurfaceRender();
    },
  },
  {
    kind: "range",
    id: "surfaceTrapThresholdSlider",
    label: {
      id: "surfaceTrapThresholdLabel",
      text: (s) =>
        `${Math.round((s.shapeTrap?.threshold ?? DEFAULT_SHAPE_TRAP_THRESHOLD) * 100)}%`,
    },
    numeric: numericControl(
      "Shape trap crossing bar",
      0.02,
      1,
      0.01,
      (s) => s.shapeTrap?.threshold ?? DEFAULT_SHAPE_TRAP_THRESHOLD,
      (s, value) => updateShapeTrap(s, { threshold: value }),
    ),
    read: (s) => String(s.shapeTrap?.threshold ?? DEFAULT_SHAPE_TRAP_THRESHOLD),
    apply: (s, raw) => updateShapeTrap(s, { threshold: Number(raw) }),
    effect: shapeTrapLiveEffect,
  },
  {
    kind: "range",
    id: "surfaceTrapFadeSlider",
    label: {
      id: "surfaceTrapFadeLabel",
      text: (s) => `${Math.round((s.shapeTrap?.fade ?? 0) * 100)}%`,
    },
    numeric: numericControl(
      "Shape trap fade",
      0,
      0.3,
      0.01,
      (s) => s.shapeTrap?.fade ?? 0,
      (s, value) => updateShapeTrap(s, { fade: value }),
    ),
    read: (s) => String(s.shapeTrap?.fade ?? 0),
    apply: (s, raw) => updateShapeTrap(s, { fade: Number(raw) }),
    effect: shapeTrapLiveEffect,
  },
  {
    // The CHAIN TWIST's authored fields — one slider per number, merged
    // into the document's block through setChainTwistField (which
    // collapses a trivially-valued block to absent, so dragging every
    // value back to neutral is the same edit as clearing). Radians for
    // the rotations, world units for the offsets; the 4D rows live under
    // chainTwist4DRows and show when the set is 4D or the block already
    // carries a w extension.
    kind: "range",
    id: "chainTwistRotationXSlider",
    label: {
      id: "chainTwistRotationXLabel",
      text: (s) => twistAngleLabel(s.chainTwist?.rotation?.[0] ?? 0),
    },
    numeric: numericControl(
      "Chain twist rotation X",
      -Math.PI,
      Math.PI,
      0.01,
      (s) => s.chainTwist?.rotation?.[0] ?? 0,
      (s, value) => setChainTwistField(s, "rotation.x", value),
    ),
    read: (s) => String(s.chainTwist?.rotation?.[0] ?? 0),
    apply: (s, raw) => setChainTwistField(s, "rotation.x", Number(raw)),
    effect: chainTwistEffect,
  },
  {
    kind: "range",
    id: "chainTwistRotationYSlider",
    label: {
      id: "chainTwistRotationYLabel",
      text: (s) => twistAngleLabel(s.chainTwist?.rotation?.[1] ?? 0),
    },
    numeric: numericControl(
      "Chain twist rotation Y",
      -Math.PI,
      Math.PI,
      0.01,
      (s) => s.chainTwist?.rotation?.[1] ?? 0,
      (s, value) => setChainTwistField(s, "rotation.y", value),
    ),
    read: (s) => String(s.chainTwist?.rotation?.[1] ?? 0),
    apply: (s, raw) => setChainTwistField(s, "rotation.y", Number(raw)),
    effect: chainTwistEffect,
  },
  {
    kind: "range",
    id: "chainTwistRotationZSlider",
    label: {
      id: "chainTwistRotationZLabel",
      text: (s) => twistAngleLabel(s.chainTwist?.rotation?.[2] ?? 0),
    },
    numeric: numericControl(
      "Chain twist rotation Z",
      -Math.PI,
      Math.PI,
      0.01,
      (s) => s.chainTwist?.rotation?.[2] ?? 0,
      (s, value) => setChainTwistField(s, "rotation.z", value),
    ),
    read: (s) => String(s.chainTwist?.rotation?.[2] ?? 0),
    apply: (s, raw) => setChainTwistField(s, "rotation.z", Number(raw)),
    effect: chainTwistEffect,
  },
  {
    kind: "range",
    id: "chainTwistOffsetXSlider",
    label: {
      id: "chainTwistOffsetXLabel",
      text: (s) => twistAngleLabel(s.chainTwist?.offset?.[0] ?? 0),
    },
    numeric: numericControl(
      "Chain twist offset X",
      -2,
      2,
      0.01,
      (s) => s.chainTwist?.offset?.[0] ?? 0,
      (s, value) => setChainTwistField(s, "offset.x", value),
    ),
    read: (s) => String(s.chainTwist?.offset?.[0] ?? 0),
    apply: (s, raw) => setChainTwistField(s, "offset.x", Number(raw)),
    effect: chainTwistEffect,
  },
  {
    kind: "range",
    id: "chainTwistOffsetYSlider",
    label: {
      id: "chainTwistOffsetYLabel",
      text: (s) => twistAngleLabel(s.chainTwist?.offset?.[1] ?? 0),
    },
    numeric: numericControl(
      "Chain twist offset Y",
      -2,
      2,
      0.01,
      (s) => s.chainTwist?.offset?.[1] ?? 0,
      (s, value) => setChainTwistField(s, "offset.y", value),
    ),
    read: (s) => String(s.chainTwist?.offset?.[1] ?? 0),
    apply: (s, raw) => setChainTwistField(s, "offset.y", Number(raw)),
    effect: chainTwistEffect,
  },
  {
    kind: "range",
    id: "chainTwistOffsetZSlider",
    label: {
      id: "chainTwistOffsetZLabel",
      text: (s) => twistAngleLabel(s.chainTwist?.offset?.[2] ?? 0),
    },
    numeric: numericControl(
      "Chain twist offset Z",
      -2,
      2,
      0.01,
      (s) => s.chainTwist?.offset?.[2] ?? 0,
      (s, value) => setChainTwistField(s, "offset.z", value),
    ),
    read: (s) => String(s.chainTwist?.offset?.[2] ?? 0),
    apply: (s, raw) => setChainTwistField(s, "offset.z", Number(raw)),
    effect: chainTwistEffect,
  },
  {
    // The twist's SO(4) rows: the w-mixing planes the 4D chain's estimator
    // applies, plus the fourth offset component. A non-trivial value here
    // makes the SET 4D (the eligibility derivation routes the session to
    // the 4D chain); the rows show only when that is reachable.
    kind: "range",
    id: "chainTwistXWSlider",
    label: {
      id: "chainTwistXWLabel",
      text: (s) => twistAngleLabel(s.chainTwist?.w?.rotation?.xw ?? 0),
    },
    numeric: numericControl(
      "Chain twist XW turn",
      -Math.PI,
      Math.PI,
      0.01,
      (s) => s.chainTwist?.w?.rotation?.xw ?? 0,
      (s, value) => setChainTwistField(s, "w.rotation.xw", value),
    ),
    read: (s) => String(s.chainTwist?.w?.rotation?.xw ?? 0),
    apply: (s, raw) => setChainTwistField(s, "w.rotation.xw", Number(raw)),
    effect: chainTwistEffect,
  },
  {
    kind: "range",
    id: "chainTwistYWSlider",
    label: {
      id: "chainTwistYWLabel",
      text: (s) => twistAngleLabel(s.chainTwist?.w?.rotation?.yw ?? 0),
    },
    numeric: numericControl(
      "Chain twist YW turn",
      -Math.PI,
      Math.PI,
      0.01,
      (s) => s.chainTwist?.w?.rotation?.yw ?? 0,
      (s, value) => setChainTwistField(s, "w.rotation.yw", value),
    ),
    read: (s) => String(s.chainTwist?.w?.rotation?.yw ?? 0),
    apply: (s, raw) => setChainTwistField(s, "w.rotation.yw", Number(raw)),
    effect: chainTwistEffect,
  },
  {
    kind: "range",
    id: "chainTwistZWSlider",
    label: {
      id: "chainTwistZWLabel",
      text: (s) => twistAngleLabel(s.chainTwist?.w?.rotation?.zw ?? 0),
    },
    numeric: numericControl(
      "Chain twist ZW turn",
      -Math.PI,
      Math.PI,
      0.01,
      (s) => s.chainTwist?.w?.rotation?.zw ?? 0,
      (s, value) => setChainTwistField(s, "w.rotation.zw", value),
    ),
    read: (s) => String(s.chainTwist?.w?.rotation?.zw ?? 0),
    apply: (s, raw) => setChainTwistField(s, "w.rotation.zw", Number(raw)),
    effect: chainTwistEffect,
  },
  {
    kind: "range",
    id: "chainTwistWOffsetSlider",
    label: {
      id: "chainTwistWOffsetLabel",
      text: (s) => twistAngleLabel(s.chainTwist?.w?.offset ?? 0),
    },
    numeric: numericControl(
      "Chain twist W offset",
      -2,
      2,
      0.01,
      (s) => s.chainTwist?.w?.offset ?? 0,
      (s, value) => setChainTwistField(s, "w.offset", value),
    ),
    read: (s) => String(s.chainTwist?.w?.offset ?? 0),
    apply: (s, raw) => setChainTwistField(s, "w.offset", Number(raw)),
    effect: chainTwistEffect,
  },
  // ——— Menger carve: the second subject block — the sphereInversion
  // checkbox's shape. Checked authors the DEFAULT block ({} — the family
  // resolver's reference construction: 4 levels, the ~53° Y rotation),
  // unchecked clears it; the sliders merge one field each through
  // setMengerTwistField, whose absent-means-DEFAULT fills keep a displayed
  // family default stable while one axis moves. NO collapse-on-trivial
  // (the chain twist's rule): a trivial twist is the classic sponge — a
  // real object — so presence/absence is the checkbox's alone. ———
  {
    kind: "checkbox",
    id: "mengerTwistEnabledCheckbox",
    read: (s) => s.mengerTwist !== undefined,
    apply: (s, checked) =>
      checked
        ? s.mengerTwist
          ? s
          : setMengerTwist(s, {})
        : s.mengerTwist
          ? setMengerTwist(s, null)
          : s,
    effect: mengerTwistEnabledEffect,
  },
  {
    kind: "range",
    id: "mengerLevelsSlider",
    label: {
      id: "mengerLevelsLabel",
      text: (s) =>
        String(s.mengerTwist?.levels ?? MENGER_TWIST_DEFAULTS.levels),
    },
    numeric: numericControl(
      "Menger carve levels",
      1,
      MENGER_TWIST_MAX_LEVELS,
      1,
      (s) => s.mengerTwist?.levels ?? MENGER_TWIST_DEFAULTS.levels,
      (s, value) => setMengerTwistField(s, "levels", Math.round(value)),
      { enforceStep: true },
    ),
    read: (s) => String(s.mengerTwist?.levels ?? MENGER_TWIST_DEFAULTS.levels),
    apply: (s, raw) =>
      setMengerTwistField(s, "levels", Math.round(Number(raw))),
    effect: mengerTwistEffect,
  },
  {
    kind: "range",
    id: "mengerTwistRotationXSlider",
    label: {
      id: "mengerTwistRotationXLabel",
      text: (s) =>
        twistAngleLabel(
          s.mengerTwist?.rotation?.[0] ?? MENGER_TWIST_DEFAULTS.rotation[0],
        ),
    },
    numeric: numericControl(
      "Menger carve rotation X",
      -Math.PI,
      Math.PI,
      0.01,
      (s) => s.mengerTwist?.rotation?.[0] ?? MENGER_TWIST_DEFAULTS.rotation[0],
      (s, value) => setMengerTwistField(s, "rotation.x", value),
    ),
    read: (s) =>
      String(s.mengerTwist?.rotation?.[0] ?? MENGER_TWIST_DEFAULTS.rotation[0]),
    apply: (s, raw) => setMengerTwistField(s, "rotation.x", Number(raw)),
    effect: mengerTwistEffect,
  },
  {
    kind: "range",
    id: "mengerTwistRotationYSlider",
    label: {
      id: "mengerTwistRotationYLabel",
      text: (s) =>
        twistAngleLabel(
          s.mengerTwist?.rotation?.[1] ?? MENGER_TWIST_DEFAULTS.rotation[1],
        ),
    },
    numeric: numericControl(
      "Menger carve rotation Y",
      -Math.PI,
      Math.PI,
      0.01,
      (s) => s.mengerTwist?.rotation?.[1] ?? MENGER_TWIST_DEFAULTS.rotation[1],
      (s, value) => setMengerTwistField(s, "rotation.y", value),
    ),
    read: (s) =>
      String(s.mengerTwist?.rotation?.[1] ?? MENGER_TWIST_DEFAULTS.rotation[1]),
    apply: (s, raw) => setMengerTwistField(s, "rotation.y", Number(raw)),
    effect: mengerTwistEffect,
  },
  {
    kind: "range",
    id: "mengerTwistRotationZSlider",
    label: {
      id: "mengerTwistRotationZLabel",
      text: (s) =>
        twistAngleLabel(
          s.mengerTwist?.rotation?.[2] ?? MENGER_TWIST_DEFAULTS.rotation[2],
        ),
    },
    numeric: numericControl(
      "Menger carve rotation Z",
      -Math.PI,
      Math.PI,
      0.01,
      (s) => s.mengerTwist?.rotation?.[2] ?? MENGER_TWIST_DEFAULTS.rotation[2],
      (s, value) => setMengerTwistField(s, "rotation.z", value),
    ),
    read: (s) =>
      String(s.mengerTwist?.rotation?.[2] ?? MENGER_TWIST_DEFAULTS.rotation[2]),
    apply: (s, raw) => setMengerTwistField(s, "rotation.z", Number(raw)),
    effect: mengerTwistEffect,
  },
  {
    kind: "range",
    id: "mengerTwistOffsetXSlider",
    label: {
      id: "mengerTwistOffsetXLabel",
      text: (s) => twistAngleLabel(s.mengerTwist?.offset?.[0] ?? 0),
    },
    numeric: numericControl(
      "Menger carve offset X",
      -2,
      2,
      0.01,
      (s) => s.mengerTwist?.offset?.[0] ?? 0,
      (s, value) => setMengerTwistField(s, "offset.x", value),
    ),
    read: (s) => String(s.mengerTwist?.offset?.[0] ?? 0),
    apply: (s, raw) => setMengerTwistField(s, "offset.x", Number(raw)),
    effect: mengerTwistEffect,
  },
  {
    kind: "range",
    id: "mengerTwistOffsetYSlider",
    label: {
      id: "mengerTwistOffsetYLabel",
      text: (s) => twistAngleLabel(s.mengerTwist?.offset?.[1] ?? 0),
    },
    numeric: numericControl(
      "Menger carve offset Y",
      -2,
      2,
      0.01,
      (s) => s.mengerTwist?.offset?.[1] ?? 0,
      (s, value) => setMengerTwistField(s, "offset.y", value),
    ),
    read: (s) => String(s.mengerTwist?.offset?.[1] ?? 0),
    apply: (s, raw) => setMengerTwistField(s, "offset.y", Number(raw)),
    effect: mengerTwistEffect,
  },
  {
    kind: "range",
    id: "mengerTwistOffsetZSlider",
    label: {
      id: "mengerTwistOffsetZLabel",
      text: (s) => twistAngleLabel(s.mengerTwist?.offset?.[2] ?? 0),
    },
    numeric: numericControl(
      "Menger carve offset Z",
      -2,
      2,
      0.01,
      (s) => s.mengerTwist?.offset?.[2] ?? 0,
      (s, value) => setMengerTwistField(s, "offset.z", value),
    ),
    read: (s) => String(s.mengerTwist?.offset?.[2] ?? 0),
    apply: (s, raw) => setMengerTwistField(s, "offset.z", Number(raw)),
    effect: mengerTwistEffect,
  },
  {
    // The carve's SO(4) rows: the w-mixing planes the 4D hyper-Menger's
    // estimator applies, plus the fourth offset component. A non-trivial
    // value here makes the SET 4D (mengerTwistAuthoredDimension) — the
    // rows show only when that is reachable.
    kind: "range",
    id: "mengerTwistXWSlider",
    label: {
      id: "mengerTwistXWLabel",
      text: (s) => twistAngleLabel(s.mengerTwist?.w?.rotation?.xw ?? 0),
    },
    numeric: numericControl(
      "Menger carve XW turn",
      -Math.PI,
      Math.PI,
      0.01,
      (s) => s.mengerTwist?.w?.rotation?.xw ?? 0,
      (s, value) => setMengerTwistField(s, "w.rotation.xw", value),
    ),
    read: (s) => String(s.mengerTwist?.w?.rotation?.xw ?? 0),
    apply: (s, raw) => setMengerTwistField(s, "w.rotation.xw", Number(raw)),
    effect: mengerTwistEffect,
  },
  {
    kind: "range",
    id: "mengerTwistYWSlider",
    label: {
      id: "mengerTwistYWLabel",
      text: (s) => twistAngleLabel(s.mengerTwist?.w?.rotation?.yw ?? 0),
    },
    numeric: numericControl(
      "Menger carve YW turn",
      -Math.PI,
      Math.PI,
      0.01,
      (s) => s.mengerTwist?.w?.rotation?.yw ?? 0,
      (s, value) => setMengerTwistField(s, "w.rotation.yw", value),
    ),
    read: (s) => String(s.mengerTwist?.w?.rotation?.yw ?? 0),
    apply: (s, raw) => setMengerTwistField(s, "w.rotation.yw", Number(raw)),
    effect: mengerTwistEffect,
  },
  {
    kind: "range",
    id: "mengerTwistZWSlider",
    label: {
      id: "mengerTwistZWLabel",
      text: (s) => twistAngleLabel(s.mengerTwist?.w?.rotation?.zw ?? 0),
    },
    numeric: numericControl(
      "Menger carve ZW turn",
      -Math.PI,
      Math.PI,
      0.01,
      (s) => s.mengerTwist?.w?.rotation?.zw ?? 0,
      (s, value) => setMengerTwistField(s, "w.rotation.zw", value),
    ),
    read: (s) => String(s.mengerTwist?.w?.rotation?.zw ?? 0),
    apply: (s, raw) => setMengerTwistField(s, "w.rotation.zw", Number(raw)),
    effect: mengerTwistEffect,
  },
  {
    kind: "range",
    id: "mengerTwistWOffsetSlider",
    label: {
      id: "mengerTwistWOffsetLabel",
      text: (s) => twistAngleLabel(s.mengerTwist?.w?.offset ?? 0),
    },
    numeric: numericControl(
      "Menger carve W offset",
      -2,
      2,
      0.01,
      (s) => s.mengerTwist?.w?.offset ?? 0,
      (s, value) => setMengerTwistField(s, "w.offset", value),
    ),
    read: (s) => String(s.mengerTwist?.w?.offset ?? 0),
    apply: (s, raw) => setMengerTwistField(s, "w.offset", Number(raw)),
    effect: mengerTwistEffect,
  },
  // ——— Sphairahedron: the third subject block — the sphereInversion
  // checkbox's shape (the enable gesture authors the canonical cube made
  // finite by the J picker; presence/absence is the checkbox's alone).
  // The selects and sliders write one field each through the pure controls
  // module, whose moduli spans are the family's valid region scoped
  // dynamically to the other modulus (sphairahedron-controls.ts carries
  // the panel-IA record and the region math). ———
  {
    kind: "checkbox",
    id: "sphairahedronEnabledCheckbox",
    read: (s) => s.sphairahedron !== undefined,
    apply: (s, checked) =>
      checked
        ? s.sphairahedron
          ? s
          : setSphairahedron(s, defaultSphairahedronBlock())
        : s.sphairahedron
          ? setSphairahedron(s, null)
          : s,
    effect: sphairahedronEffect,
  },
  {
    kind: "select",
    id: "sphairahedronFamily",
    read: (s) =>
      s.sphairahedron ? sphairahedronFamilyValue(s.sphairahedron) : "cube1",
    apply: (s, raw) => {
      if (!s.sphairahedron) return s;
      const next = withSphairahedronFamily(s.sphairahedron, raw);
      return next === s.sphairahedron ? s : setSphairahedron(s, next);
    },
    effect: sphairahedronEffect,
  },
  sphairahedronRange(
    "sphairahedronZaSlider",
    "sphairahedronZaLabel",
    "Sphairahedron height zA",
    "za",
  ),
  sphairahedronRange(
    "sphairahedronZbSlider",
    "sphairahedronZbLabel",
    "Sphairahedron height zB",
    "zb",
  ),
  sphairahedronRange(
    "sphairahedronZ2Slider",
    "sphairahedronZ2Label",
    "Sphairahedron prism ball height",
    "z2",
  ),
  {
    kind: "checkbox",
    id: "sphairahedronFiniteCheckbox",
    read: (s) =>
      s.sphairahedron ? sphairahedronIsFinite(s.sphairahedron) : true,
    apply: (s, checked) => {
      if (!s.sphairahedron) return s;
      const next = withSphairahedronFinite(s.sphairahedron, checked);
      return next === s.sphairahedron ? s : setSphairahedron(s, next);
    },
    effect: sphairahedronEffect,
  },
  sphairahedronRange(
    "sphairahedronCxSlider",
    "sphairahedronCxLabel",
    "Inversion sphere centre x",
    "inversion.cx",
  ),
  sphairahedronRange(
    "sphairahedronCySlider",
    "sphairahedronCyLabel",
    "Inversion sphere centre y",
    "inversion.cy",
  ),
  sphairahedronRange(
    "sphairahedronCzSlider",
    "sphairahedronCzLabel",
    "Inversion sphere centre z",
    "inversion.cz",
  ),
  sphairahedronRange(
    "sphairahedronCwSlider",
    "sphairahedronCwLabel",
    "Inversion sphere centre w",
    "inversion.cw",
  ),
  sphairahedronRange(
    "sphairahedronRSlider",
    "sphairahedronRLabel",
    "Inversion sphere radius",
    "inversion.r",
  ),
];

/**
 * The trap shape select's display value — which built-in the document's
 * block IS, by deep spec equality ("" without a block, the hidden
 * "(authored)" sentinel for anything else). Exported for `ui.ts`'s row
 * gating and the spec tests.
 */
export function shapeTrapSelectValue(
  state: AppState,
): "" | BundledTrapKind | "custom" | "authored" {
  const trap = state.shapeTrap;
  if (!trap) return "";
  return (
    bundledTrapForShape(trap.shape)?.kind ??
    (authoredShapeComposerDraft(trap.shape, "trap") ? "custom" : "authored")
  );
}

export function condensationBandMode(
  state: AppState,
): "all" | "root" | "custom" {
  const band = state.condensationDepthBand;
  if (!band) return "all";
  return band.minDepth === undefined && band.maxDepth === 0 ? "root" : "custom";
}

/** Normalization omits a zero first level inside a present custom band. */
function condensationFirstLevel(state: AppState): number {
  return state.condensationDepthBand
    ? (state.condensationDepthBand.minDepth ?? 0)
    : 1;
}

/** Display mode for trap geometry's inclusive post-link level band. The
 * all-level default is absent on the normalized wire; 0..0 is the root-only
 * shortcut; every other finite pair uses the endpoint controls. */
export function shapeTrapGeometryBandMode(
  state: AppState,
): "all" | "root" | "custom" {
  const trap = state.shapeTrap;
  if (!trap?.geometry) return "all";
  if (
    trap.geometryLevelMin === undefined &&
    trap.geometryLevelMax === undefined
  ) {
    return "all";
  }
  return (trap.geometryLevelMin ?? 0) === 0 && trap.geometryLevelMax === 0
    ? "root"
    : "custom";
}

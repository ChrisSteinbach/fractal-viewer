/** Scalar binding contract, model-domain numeric adapters and input dispatch. */
import type { ShapeTrap } from "../shape/types";
import type { FlameWorkerCommand } from "../flame/flame-worker-protocol";
import type { VoxelWorkerCommand } from "../solid/voxel-worker-core";
import { MAX_COLOR_GAMMA } from "./state-params";
import type { AppState } from "./state-model";
import type { SurfaceParams } from "../surface/surface-params";
import type { SolidParams } from "../solid/solid-params";
import type { RenderStyle } from "../points/points-style";

/**
 * Log-scale mapping for the color-contrast slider: position `v` in `[-1, 1]`
 * maps to gamma in `[MIN_COLOR_GAMMA, MAX_COLOR_GAMMA]` via `MAX_COLOR_GAMMA
 * ** v`. Works because `MIN_COLOR_GAMMA === 1 / MAX_COLOR_GAMMA`, which puts
 * neutral gamma `1.0` exactly at the slider's center (`v = 0`) and mirrors
 * the low/high halves logarithmically, so "spread the low end" and "spread
 * the high end" get equal-feeling ranges of travel either side of neutral.
 */
export function sliderToColorGamma(v: number): number {
  return MAX_COLOR_GAMMA ** v;
}

export function colorGammaToSlider(gamma: number): number {
  return Math.log(gamma) / Math.log(MAX_COLOR_GAMMA);
}

/** Shared Flame and Solid quality labels, also used by Flame progress. */
export function formatIterationCount(n: number): string {
  if (n >= 1_000_000_000) {
    const billions = (n / 1_000_000_000).toFixed(2).replace(/\.?0+$/, "");
    return `${billions}B`;
  }
  return `${(n / 1_000_000).toFixed(1)}M`;
}

/** Resolve a range input's integer detent index defensively. */
export function detentValue(raw: string, detents: readonly number[]): number {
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
  /** Toggle the balloon echo — see `scene.ts`'s
   * `setBalloonEchoEnabled`. */
  setBalloonEchoEnabled(on: boolean): void;
  /** Set the balloon echo's normalized radius — see `scene.ts`'s
   * `setBalloonEchoRadius`. Also called every tick of the "Inflate" sweep
   * (`balloon-inflate.ts`), so it must stay cheap when the value
   * hasn't actually changed (the scene method's own equality guard). */
  setBalloonEchoRadius(rMult: number): void;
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
   * color — the same push-to-both pattern as `setFogDensity`. */
  setFogTint(tint: [number, number, number], strength: number): void;
  /** The Surface renderer's own half. */
  surface: {
    /** The surface tracer's live uniforms — lighting + color-source
     * dispatch, all read every frame; see {@link SurfaceParams}. */
    setSurfaceParams(params: SurfaceParams): void;
    /** Toggle Surface's retained-frame depth-of-field presentation without
     * invalidating or restarting the expensive trace. */
    setSurfaceDepthOfField(on: boolean): void;
    /** The surface tracer's 256x3 color LUT for the palette/height/radius
     * colorSources (see `surfaceColorLUT` in `control-spec-color.ts`) — uploaded once per change,
     * unlike `setSurfaceParams`' every-frame uniforms. */
    setSurfaceColorLUT(lut: Float32Array): void;
    /** Set the SURFACE balloon's normalized radius — see `surface-scene-systems.ts`'s
     * `setSurfaceBalloonRadius`, whose uniform-only cheap path makes it
     * safe per drag tick. The on/off TOGGLE has no scene effect here on
     * purpose: it is applied by the surface session re-enter
     * (`restartSurfaceRender`), which re-derives routing + grid + variant +
     * uniforms from state in one sweep. */
    setSurfaceBalloonRadius(rMult: number): void;
    /** Store the document's shape-trap block — the trap sliders' live
     * cheap path (uniforms / next frame spec, no recompile); see
     * `surface-scene.ts`'s `setSurfaceShapeTrap`. */
    setSurfaceShapeTrap(trap: ShapeTrap | null): void;
  };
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
   * analyzer seam without passing through panel-refresh.ts's refreshUi: the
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
  /** Say anew how long a clip will take: its frames have another size. */
  refreshClipNotes(): void;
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
   * Cancel an in-flight "Inflate" sweep (`balloon-inflate.ts`),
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
   * (see scene-snapshot.ts's SceneSnapshot): no undo checkpoint, no debounced save.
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

/** Compact constructor for the required model-domain metadata on range
 * controls. Decimal precision follows the declared numeric step unless a
 * caller overrides it. */
export function numericControl(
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

/** Surface lighting and the color speed shared with Glass update live. */
export const surfaceParamsEffect: ControlEffect = (state, fx) => {
  fx.scene.surface.setSurfaceParams(state.surface);
};

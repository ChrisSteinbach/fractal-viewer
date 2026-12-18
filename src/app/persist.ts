/**
 * Scene persistence — URL hash + localStorage.
 *
 * `encodeScene` / `decodeScene` handle a compact `v1=<base64url>` wire format;
 * `loadScene` / `saveScene` bridge that format to the browser's address bar and
 * localStorage so the current scene is always share-ready.
 *
 * All browser globals are accessed through injectable `PersistDeps` so the
 * module stays fully testable without a real DOM.
 */
import { isIdentityAffine } from "../fractal/affine";
import { wPostIsIdentity } from "../fractal/affine4";
import { resolveHighlightPower } from "../fractal/flame";
import { authorDepthLift, resolveDepthLift } from "../fractal/depth-lift";
import {
  cloneSurfaceLighting,
  SURFACE_LIGHTING_MAX_LIGHTS,
} from "../fractal/surface-lighting";
import type {
  SurfaceDiskLight,
  SurfaceLighting,
} from "../fractal/surface-lighting";
import {
  SURFACE_PATTERN_AXES,
  SURFACE_PATTERN_KINDS,
} from "../fractal/surface-pattern";
import type { PositionAxisColors } from "../fractal/color";
import {
  CUSTOM_PALETTE_ID,
  FLAME_PALETTE_IDS,
  MAX_CUSTOM_PALETTE_STOPS,
  MAX_RAMP_ENTRIES,
  MIN_CUSTOM_PALETTE_STOPS,
  hexToRgb,
  rgbToHex,
} from "../fractal/palette";
import type {
  CustomPalette,
  PaletteSelection,
  RampPalette,
  RgbStop,
} from "../fractal/palette";
import {
  COLOR_MODES,
  FOUR_D_COLOR_MODES,
  SURFACE_OPTICS_MODELS,
  SYMMETRY_PLANES,
  VARIATION_TYPES,
} from "../fractal/types";
import {
  SHAPE_TRAP_GEOMETRY_LEVEL_MAX,
  resolveShapeTrap,
} from "../fractal/shape-trap";
import type {
  ColorMode,
  DepthLift,
  FourDColorMode,
  HybridSchedule,
  ShapeTrap,
  SurfaceFinish,
  SurfaceOptics,
  SurfaceOpticsModel,
  SurfacePattern,
  SymmetryParams,
  SymmetryPlane,
  Transform,
  Variation,
  VariationType,
  Vec3,
  Vec4,
  WExtension,
  WPostExtension,
} from "../fractal/types";
import {
  BALLOON_PALETTE_IDS,
  BALLOON_PALETTE_INHERIT,
  DEFAULT_BALLOON_PALETTE,
  DEFAULT_BALLOON_RADIUS,
  DEFAULT_BALLOON_TINT,
  DEFAULT_BALLOON_TINT_STRENGTH,
  DEFAULT_FLAME_PALETTE,
  DEFAULT_FOG_DENSITY,
  DEFAULT_FOG_TINT,
  DEFAULT_FOG_TINT_STRENGTH,
  DEFAULT_FOUR_D_COLOR,
  DEFAULT_RAMP_PALETTE,
  DEFAULT_SOLID_ENV_LIGHT,
  DEFAULT_SOLID_FLOOR_EMISSION,
  DEFAULT_SOLID_FLOOR_ENABLED,
  DEFAULT_SOLID_FLOOR_PATTERN,
  DEFAULT_SOLID_FLOOR_TILE_SCALE,
  DEFAULT_SOLID_PALETTE,
  DEFAULT_SURFACE_DEPTH_OF_FIELD,
  DEFAULT_SYMMETRY_PLANE,
  MAX_W_ANGLE,
  MAX_W_SCALE,
  MAX_W_SHEAR,
  MIN_W_ANGLE,
  MIN_W_SHEAR,
  PARAM,
  RENDER_STYLES,
  SURFACE_COLOR_SOURCES,
  SURFACE_FLOOR_PATTERNS,
  clampToSpec,
  cloneSurfaceParams,
} from "./state";
import type {
  AppState,
  BalloonPaletteSelection,
  FlameParams,
  RenderStyle,
  SolidParams,
  SurfaceColorSource,
  SurfaceFloorPattern,
  SurfaceParams,
} from "./state";
import {
  PENTAGRID_COLOR_RULES,
  PENTAGRID_PALETTES,
  type FloorPentagrid,
  type PentagridColorRule,
  type PentagridPalette,
} from "../fractal/pentagrid-floor";
import {
  DEFAULT_CAMERA_FOV,
  clampCameraFov,
  clampPhi,
  normalizeRoll,
  clampRadius,
  type CameraPose,
} from "./orbit";
import { BACKGROUND_MODES } from "./background";
import type {
  BackgroundGradient,
  BackgroundMode,
  BackgroundParams,
  BackgroundShape,
} from "./background";
import {
  BACKGROUND_SHAPES,
  DEFAULT_BACKGROUND_SHAPE,
} from "../fractal/background-shape";
import type { FourDPose } from "./four-d-view";
import { normalizeRotorPair } from "./rotor4";
import {
  DEFAULT_SURFACE_ANTIALIAS_SAMPLES,
  nearestSurfaceAntialiasSamples,
} from "./surface-sampling";
import {
  DEFAULT_COLOR_SPEED,
  MAX_SCHEDULE_DEPTH,
  MAX_TRANSFORMS,
  chaosRowIsNonTrivial,
  resolveFinalColor,
} from "../fractal/chaos-game";
import { MAX_SHAPE_PARTS } from "../fractal/shapes";
import type { ShapePart, ShapePose, ShapeSpec } from "../fractal/shapes";
import { TILING_GROUPS, isLatticeTilingSpec } from "../fractal/tiling";
import type { SphereInversionAuthored } from "../fractal/sphere-inversion";
import { compactGlass, type GlassSettings } from "../fractal/glass";
import type { FiniteSolidAuthored } from "../fractal/finite-solid";
import type { TwistAuthored } from "../fractal/twist";
import type { MengerTwistAuthored } from "../fractal/menger-twist";
import type { SphairahedronAuthored } from "../fractal/sphairahedron";
import type { TilingGroup, TilingSpec } from "../fractal/tiling";
import { isMeshAssetId } from "../fractal/mesh-shapes";
import { resolveCondensationDepthBand } from "../fractal/condensation-de";
import type { CondensationDepthBand } from "../fractal/condensation-de";
import { clamp } from "../fractal/vec";
import { pureSwirlFinal } from "../fractal/swirl-lens";
import { sceneHasCustomMeshes } from "./scene-mesh-assets";

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/**
 * The persistable scene document: authored AppState plus optional Saved-view
 * camera/FourDPose framing attached by main.ts.
 */
export interface SceneSnapshot {
  transforms: Transform[];
  /** Optional final-transform lens (see {@link AppState.finalTransform}). */
  finalTransform?: Transform;
  /**
   * Optional scheduled-hybrid post-word block (see
   * {@link AppState.schedule}): system B's affine-only maps + the word
   * depth. Optional like `finalTransform` — absent for every unauthored
   * document, and the wire writes it only when live (depth >= 1, non-empty
   * B), so a scene that never authored one encodes byte-identically to one
   * predating the field. Decoded by {@link decodeSchedule}: never-throwing,
   * WHOLE-BLOCK-OR-NOTHING (a malformed block drops to absent rather than
   * rejecting the scene — it is composition data a link is still valid
   * without), entries accepted through a dedicated affine-only leg.
   */
  schedule?: HybridSchedule;
  /** Optional inclusive condensation word-depth band; absence means all. */
  condensationDepthBand?: CondensationDepthBand;
  /** Optional depth lift (`types.ts`'s {@link DepthLift}); absence is the
   * classic unlifted render, and is what a lift with both amounts 0
   * encodes to. */
  depthLift?: DepthLift;
  /**
   * Optional shape-trap color/geometry block (see {@link AppState.shapeTrap}).
   * Optional like {@link schedule}, and on the identical wire discipline:
   * written only when present (a scene that never authored one encodes
   * byte-identically to one predating the field), decoded by
   * {@link decodeShapeTrap} — never-throwing, WHOLE-BLOCK-OR-NOTHING, the
   * shape leg through {@link decodeEmitter}'s spec codec.
   */
  shapeTrap?: ShapeTrap;
  /**
   * Optional space-tiling block (see {@link AppState.tiling}).
   * Optional like {@link schedule}, and on the identical wire discipline:
   * written only when present (a scene that never authored one encodes
   * byte-identically to one predating the field), decoded by
   * {@link decodeTiling} — never-throwing, WHOLE-BLOCK-OR-NOTHING, the
   * group by exact string match against the shipped union and the clip
   * through {@link decodeEmitter}'s spec codec.
   */
  tiling?: TilingSpec;
  /**
   * Optional sphere-inversion block (see {@link AppState.sphereInversion}).
   * Written only when present, so a scene without one encodes
   * byte-identically to one predating the field. Its wire is the authored
   * JSON VERBATIM — no rounding, no normalization, unknown keys kept — and
   * {@link decodeSphereInversion} keeps any plain JSON object as-is, so a
   * block this version's resolver refuses survives decode → encode exactly
   * and surfaces its refusal through the Surface gate instead of vanishing.
   */
  sphereInversion?: SphereInversionAuthored;
  /**
   * Optional finite-solid block (see {@link AppState.finiteSolid}). Same
   * wire discipline as `sphereInversion`: written only when present, the
   * authored JSON VERBATIM, and {@link decodeFiniteSolid} keeps any plain
   * JSON object as-is so a refused block survives decode → encode exactly.
   */
  finiteSolid?: FiniteSolidAuthored;
  glass?: GlassSettings;
  /**
   * Optional chain-twist block (see {@link AppState.chainTwist}). Same
   * wire discipline as `sphereInversion`: written only when present, the
   * authored JSON VERBATIM, and {@link decodeChainTwist} keeps any plain
   * JSON object as-is so a refused block survives decode → encode exactly.
   */
  chainTwist?: TwistAuthored;
  /**
   * Optional Menger-carve block (see {@link AppState.mengerTwist}). Same
   * wire discipline as `sphereInversion`: written only when present, the
   * authored JSON VERBATIM, and {@link decodeMengerTwist} keeps any plain
   * JSON object as-is so a refused block survives decode → encode exactly.
   */
  mengerTwist?: MengerTwistAuthored;
  /**
   * Optional sphairahedron block (see {@link AppState.sphairahedron}). Same
   * wire discipline as `sphereInversion`: written only when present, the
   * authored JSON VERBATIM, and {@link decodeSphairahedron} keeps any plain
   * JSON object as-is so a refused block survives decode → encode exactly.
   */
  sphairahedron?: SphairahedronAuthored;
  numPoints: number;
  pointSize: number;
  colorMode: ColorMode;
  /**
   * Color-contrast exponent (see {@link AppState.colorGamma}).
   * Persists like `colorMode`/`renderStyle`/`glowBrightness` — always
   * present, not session-only.
   */
  colorGamma: number;
  /**
   * Ramp palette for the height/radius color modes (see
   * {@link AppState.rampPaletteId}). Persists like `colorMode`/`colorGamma`
   * — always present in the snapshot; the decoder's quiet fallback for
   * absent/unknown values is `"legacy"` (see decodeScene).
   */
  rampPaletteId: PaletteSelection;
  /**
   * 4D projection color mode (see {@link AppState.fourDColor}).
   * Persists like `colorMode` — always-present authored look. This is distinct
   * from the optional {@link SceneSnapshot.fourD} Saved-view pose and from its
   * browser/session-owned automatic-motion settings.
   */
  fourDColor: FourDColorMode;
  /**
   * 4D camera-depth fade toggle (see {@link AppState.fourDDepthFade}).
   * Persists like `fourDColor` — always-present authored look, rather than the
   * optional {@link SceneSnapshot.fourD} Saved-view framing beside it.
   */
  fourDDepthFade: boolean;
  renderStyle: RenderStyle;
  showGuides: boolean;
  /**
   * Flame render-current-view settings (see {@link AppState.flame}). Note
   * `AppState.renderMode` is intentionally NOT part of this snapshot — the
   * app always boots into the point-cloud explorer, never straight into a
   * flame/solid render.
   */
  flame: FlameParams;
  /** Solid render settings (see {@link AppState.solid}); like `flame`, the
   * session-only `renderMode` is intentionally NOT part of this snapshot. */
  solid: SolidParams;
  /** Surface render settings (see {@link AppState.surface}); like `flame`/
   * `solid`, the session-only `renderMode` is intentionally NOT part of this
   * snapshot. */
  surface: SurfaceParams;
  /**
   * Rotational/mirror symmetry (see {@link AppState.symmetry}).
   * Persists like `colorMode`/`renderStyle` — always present, unlike the
   * optional `finalTransform`.
   */
  symmetry: SymmetryParams;
  /**
   * Manual glow-brightness override (see {@link AppState.glowBrightness}).
   * Persists like `colorMode`/`renderStyle`/`symmetry` — always present, not
   * session-only.
   */
  glowBrightness: number;
  /**
   * The scene backdrop mode and any dormant authored gradient slots (see
   * {@link AppState.background}). Always
   * present in the snapshot like `symmetry`, but the WIRE form omits the
   * pristine default (`{ mode: "dark" }`, nothing authored) so never-touched
   * scenes keep their short URLs — except under the aerial render style,
   * where it is always written: an ABSENT field is what a document
   * predating the persisted backdrop looks like, and the decoder reads that
   * as the LEGACY coupling (aerial forced the haze backdrop), so an aerial
   * scene that genuinely means "dark" must say so explicitly to round-trip.
   * See {@link decodeBackground}.
   */
  background: BackgroundParams;
  /**
   * The one primary user-authored gradient slot shared by the Points ramp,
   * Flame, Solid, Surface, and generated Flame background (see
   * {@link AppState.customPalette}). Optional like `finalTransform` — absent
   * until one of those palette selections first lands on Custom — unlike the
   * always-present settings blocks above. The payload is a full-resolution
   * {@link RampPalette} (authored by the ramp editor or imported from a
   * `.flame`) or, in an older document, a legacy 2–8-stop
   * {@link CustomPalette} (see
   * {@link encodePaletteWire} for the two wire forms). Balloon's independent
   * Custom gradient is {@link balloonCustomPalette} below.
   */
  customPalette?: CustomPalette | RampPalette;
  /**
   * The position mode's custom axis colors (see
   * {@link AppState.positionAxisColors}). Optional like `customPalette` —
   * absent = the legacy XYZ→RGB mapping — and like it never worth rejecting
   * a scene over; see {@link decodePositionAxisColors}.
   */
  positionAxisColors?: PositionAxisColors;
  /**
   * Optional orbit-camera pose: the view a saved/shared/collection
   * scene was framed with (see {@link CameraPose}). Optional like
   * `customPalette` — and DELIBERATELY absent from the ENCODED undo-history
   * snapshot STRING: `history.ts` dedupes checkpoints by comparing
   * `encodeScene` output with `===`, and even tiny camera drift between two
   * otherwise-identical states would defeat that dedup. `main.ts` (not this
   * module) attaches `camera` only when writing a persisted / shared /
   * collection document, never to an in-session undo checkpoint. (Undo/redo
   * across a whole-system replace DOES restore the pre-replace framing,
   * but carries that pose OUT OF BAND on `history.ts`'s
   * `HistoryEntry.pose`, never in this encoded string, precisely so the
   * dedup keeps comparing camera-less bytes.)
   */
  camera?: CameraPose;
  /**
   * Optional 4D view pose: the tumble rotor + soft w-slice window
   * a saved/shared/collection scene was framed with (see {@link FourDPose})
   * — the 4D sibling of `camera` just above. Optional like `camera` — and
   * DELIBERATELY absent from the ENCODED undo-history snapshot STRING for
   * the same reason, only more so: `history.ts` dedupes checkpoints by
   * comparing `encodeScene` output with `===`, and the live rotor drifts
   * every tumble frame, which would defeat that dedup even harder than
   * camera drift would. `main.ts` (not this module) attaches `fourD` only
   * when writing a persisted / shared / collection document, and only while
   * the system is non-flat — never to an in-session undo checkpoint. (Like
   * `camera`, undo/redo across a whole-system replace DOES restore the
   * pre-replace rotor/slice, via the same out-of-band
   * `HistoryEntry.pose` channel, never these encoded bytes.) Tumble on/off +
   * speed are deliberately NOT part of the pose: on/off is a browser viewer
   * preference and speed is session-only; see `FourDPose`'s own doc comment.
   */
  fourD?: FourDPose;
  /**
   * Whether the balloon echo/surface-balloon toggle is on (see
   * `state.ts`'s `AppState.balloonEcho`): scene content, by the balloon's
   * own "mode persists" rule, unlike `camera`/`fourD` above (which have
   * no `AppState` counterpart at all — this field DOES, and `fromSnapshot`
   * merges it in with a real default rather than just excluding it).
   * Optional for the same reason `camera` is optional rather than always
   * present like `background`: `toSnapshot` always WRITES a defined
   * boolean (there is no "pristine" value worth omitting — see
   * `encodeScene`), but a document decoded from a link predating the
   * balloon pair, or from hand-crafted/malformed input, quietly comes back
   * with this field absent (see `decodeScene`) — the CameraPose/FourDPose
   * "malformed drops the field, never the scene" precedent, applied to a
   * field with a real fallback instead of no counterpart at all.
   */
  balloonEcho?: boolean;
  /**
   * The balloon's normalized radius (see
   * `state.ts`'s `AppState.balloonRadius`) — persisted alongside
   * `balloonEcho` exactly the same way, right down to the optionality
   * rationale. Decoded values are clamped through `PARAM.balloonRadius`,
   * like every other PARAM-backed numeric field; absent or malformed
   * quietly decodes to `undefined`, and `fromSnapshot` supplies
   * `DEFAULT_BALLOON_RADIUS` for whichever comes back that way.
   */
  balloonRadius?: number;
  /**
   * Palette used only for balloon-attributed color. Optional at the snapshot
   * boundary so legacy and hand-built documents remain valid; decoded absence,
   * malformed ids, the primary palette's `"legacy"` sentinel, and Custom
   * without a valid independent payload all resolve to Inherit.
   */
  balloonPaletteId?: BalloonPaletteSelection;
  /**
   * Independently-authored balloon Custom gradient. Retained even while a
   * built-in or Inherit is selected so dormant authoring survives save/load.
   * Same payload union as {@link customPalette} above.
   */
  balloonCustomPalette?: CustomPalette | RampPalette;
  /**
   * The balloon shell's tint color (see `state.ts`'s
   * {@link AppState.balloonTint}) — persisted alongside `balloonRadius` the
   * identical way: optional here even though `toSnapshot`/`encodeScene`
   * always WRITE a defined value once `AppState` carries one. Decoded
   * values must match the `#rrggbb` hex pattern (reusing {@link hexToRgb}
   * as the validator, like `fogTint`'s own field just below); absent or
   * malformed decodes to `undefined`, and `fromSnapshot` supplies
   * {@link DEFAULT_BALLOON_TINT} for whichever comes back that way — so a
   * link predating the tint pair decodes with the field absent and still
   * boots with the shell untinted.
   */
  balloonTint?: string;
  /**
   * The balloon tint's blend strength (see `state.ts`'s
   * {@link AppState.balloonTintStrength}) — persisted alongside
   * `balloonTint`, clamping through {@link PARAM}.balloonTintStrength
   * exactly like `fogTintStrength` clamps through `PARAM.fogTintStrength`.
   * Absent or malformed decodes to `undefined`; `fromSnapshot` supplies
   * {@link DEFAULT_BALLOON_TINT_STRENGTH} — `0`, the untinted identity — so
   * the absent pair of a link predating them reproduces today's balloon
   * rendering exactly.
   */
  balloonTintStrength?: number;
  /**
   * Depth-fog density multiplier (see `state.ts`'s
   * {@link AppState.fogDensity}) — persisted alongside `balloonRadius`
   * exactly the same way: optional here (so a hand-built `SceneSnapshot`,
   * or one predating the fog controls, need not supply it) even though
   * `toSnapshot`/`encodeScene` always WRITE a defined value once `AppState`
   * carries one — there is no legacy meaning tied to this field's absence,
   * so the `balloonRadius` "always written, `??` only for hand-built input"
   * shape applies rather than `background`'s omit-while-pristine dance.
   * Decoded values clamp through {@link PARAM}.fogDensity, like every other
   * PARAM-backed numeric field; absent or malformed decodes to `undefined`,
   * and `fromSnapshot` supplies {@link DEFAULT_FOG_DENSITY} for whichever
   * comes back that way — so a link predating the fog controls decodes
   * with the field absent and still boots at density 1, reproducing the
   * fixed fog exactly.
   */
  fogDensity?: number;
  /**
   * Fog tint color (see `state.ts`'s {@link AppState.fogTint}) —
   * persisted alongside `fogDensity` the identical way: optional here even
   * though `toSnapshot`/`encodeScene` always WRITE a defined value once
   * `AppState` carries one. Decoded values must match the `#rrggbb` hex
   * pattern (reusing {@link hexToRgb} as the validator, like `background`'s
   * custom stops); absent or malformed decodes to `undefined`, and
   * `fromSnapshot` supplies {@link DEFAULT_FOG_TINT} for whichever comes
   * back that way — so a link predating the fog controls decodes with the
   * field absent and still boots at the untinted white default.
   */
  fogTint?: string;
  /**
   * Fog tint blend strength (see `state.ts`'s
   * {@link AppState.fogTintStrength}) — persisted alongside `fogTint`,
   * clamping through {@link PARAM}.fogTintStrength exactly like
   * `fogDensity` clamps through `PARAM.fogDensity`. Absent or malformed
   * decodes to `undefined`; `fromSnapshot` supplies
   * {@link DEFAULT_FOG_TINT_STRENGTH} — `0`, the untinted identity — so
   * the absent pair of a link predating them reproduces today's fog exactly.
   */
  fogTintStrength?: number;
  /**
   * Whether the surface ground plane is on (see `state.ts`'s
   * {@link AppState.groundPlane}): scene content, the same treatment as
   * `balloonEcho` above — optional here (so a hand-built `SceneSnapshot`,
   * or one predating the ground plane, need not supply it) even though
   * `toSnapshot`/`encodeScene` always WRITE a defined value once `AppState`
   * carries one; `fromSnapshot` merges it in with a real default (`false`)
   * rather than just excluding it. A malformed value (anything but a real
   * boolean) decodes to `undefined` rather than rejecting the scene,
   * `balloonEcho`'s own no-coercion stance.
   */
  groundPlane?: boolean;
}

/** Injectable browser dependencies; each defaults to its real-global counterpart. */
export interface PersistDeps {
  location?: { hash: string; pathname?: string; search?: string };
  storage?: Pick<Storage, "getItem" | "setItem">;
  history?: Pick<History, "replaceState">;
}

// ---------------------------------------------------------------------------
// AppState <-> SceneSnapshot projection
// ---------------------------------------------------------------------------

/**
 * Project the persistent subset out of full app state. This is the ONE place
 * that lists the persisted fields; both restore (`fromSnapshot`) and save go
 * through here, so a forgotten field can't silently drop out of storage with
 * no compiler complaint.
 */
export function toSnapshot(state: AppState): SceneSnapshot {
  const glass = compactGlass(state.glass);
  return {
    transforms: state.transforms,
    finalTransform: state.finalTransform,
    schedule: state.schedule,
    condensationDepthBand: state.condensationDepthBand,
    shapeTrap: state.shapeTrap,
    tiling: state.tiling,
    // OMITTED, not undefined, while absent: evolution's content digest
    // counts an own undefined key, and a block-less document must stay
    // identical to every document predating the field in every identity it
    // has, not only on the wire.
    ...(state.depthLift !== undefined ? { depthLift: state.depthLift } : {}),
    ...(state.sphereInversion !== undefined
      ? { sphereInversion: state.sphereInversion }
      : {}),
    ...(state.finiteSolid !== undefined
      ? { finiteSolid: state.finiteSolid }
      : {}),
    ...(glass ? { glass } : {}),
    ...(state.chainTwist !== undefined ? { chainTwist: state.chainTwist } : {}),
    ...(state.mengerTwist !== undefined
      ? { mengerTwist: state.mengerTwist }
      : {}),
    ...(state.sphairahedron !== undefined
      ? { sphairahedron: state.sphairahedron }
      : {}),
    numPoints: state.numPoints,
    pointSize: state.pointSize,
    colorMode: state.colorMode,
    colorGamma: state.colorGamma,
    rampPaletteId: state.rampPaletteId,
    fourDColor: state.fourDColor,
    fourDDepthFade: state.fourDDepthFade,
    renderStyle: state.renderStyle,
    showGuides: state.showGuides,
    flame: state.flame,
    solid: state.solid,
    surface: cloneSurfaceParams(state.surface),
    symmetry: state.symmetry,
    glowBrightness: state.glowBrightness,
    background: state.background,
    customPalette: state.customPalette,
    positionAxisColors: state.positionAxisColors,
    // Always written: AppState's own fields are always defined
    // — false/DEFAULT_BALLOON_RADIUS is a perfectly ordinary pair to carry
    // — matching how `background`'s own `state.background` copy above is
    // unconditional here too. Unlike `background`, encodeScene below does
    // NOT then omit a pristine default from the wire payload: there is no
    // legacy document whose meaning depends on this field's absence, so
    // the simpler "always written" rule (`colorGamma`/`glowBrightness`)
    // applies instead of `background`'s omit-while-pristine dance.
    balloonEcho: state.balloonEcho,
    balloonRadius: state.balloonRadius,
    balloonPaletteId: state.balloonPaletteId,
    balloonCustomPalette: state.balloonCustomPalette,
    // Always written, the identical balloonRadius shape just
    // above: AppState.balloonTint/balloonTintStrength are always defined,
    // and there is no legacy document whose meaning depends on either
    // field's absence.
    balloonTint: state.balloonTint,
    balloonTintStrength: state.balloonTintStrength,
    // Always written, the identical balloonRadius shape just
    // above: AppState.fogDensity is always defined, and there is no legacy
    // document whose meaning depends on this field's absence.
    fogDensity: state.fogDensity,
    // Always written, the identical fogDensity shape just above:
    // AppState.fogTint/fogTintStrength are always defined, and there is no
    // legacy document whose meaning depends on either field's absence.
    fogTint: state.fogTint,
    fogTintStrength: state.fogTintStrength,
    // Always written, the identical fogTintStrength shape just
    // above: AppState.groundPlane is always defined, and there is no
    // legacy document whose meaning depends on this field's absence.
    groundPlane: state.groundPlane,
  };
}

/**
 * Merge a restored snapshot over a base AppState (typically `initialState`),
 * overwriting exactly the persisted fields while leaving session-only state
 * (selection, autoUpdate, panel) from `base` intact. `camera` and `fourD`
 * are document-only fields with no `AppState` counterpart (they're
 * applied instead by `main.ts`'s boot/load call sites), so both are
 * explicitly destructured out and never spread. The rest stays the exact
 * inverse of `toSnapshot`, with nothing else to hand-sync.
 * `positionAxisColors` is read explicitly off `snapshot` rather than
 * relying on the `rest` spread, so its absence always clears `base`'s value
 * even when the incoming snapshot object never declares the key at all —
 * unlike `customPalette`, which only clears because `toSnapshot`/
 * `decodeScene` happen to always emit that key.
 *
 * `balloonEcho`/`balloonRadius` are read explicitly off
 * `snapshot` for the same reason, one step further than
 * `positionAxisColors`: both HAVE a real `AppState` default
 * (`false`/`DEFAULT_BALLOON_RADIUS`) to fall back to rather than merely
 * clearing to `undefined`, so a `??` supplies it whenever the decoded (or
 * hand-built) snapshot came back without one. `balloonTint`/
 * `balloonTintStrength` follow the identical shape, falling back
 * to {@link DEFAULT_BALLOON_TINT} / {@link DEFAULT_BALLOON_TINT_STRENGTH} —
 * as does `fogDensity`, falling back to
 * {@link DEFAULT_FOG_DENSITY} — as do `fogTint`/`fogTintStrength`, falling
 * back to {@link DEFAULT_FOG_TINT} / {@link DEFAULT_FOG_TINT_STRENGTH} —
 * and `groundPlane`, falling back to `false`.
 */
export function fromSnapshot(
  snapshot: SceneSnapshot,
  base: AppState,
): AppState {
  const { camera: _camera, fourD: _fourD, ...rest } = snapshot;
  return {
    ...base,
    ...rest,
    surface: cloneSurfaceParams(snapshot.surface),
    positionAxisColors: snapshot.positionAxisColors,
    // Read explicitly for positionAxisColors' reason: restoring a
    // schedule-less snapshot must clear a base session's block even when
    // the incoming object never declares the key at all.
    schedule: snapshot.schedule,
    condensationDepthBand: snapshot.condensationDepthBand,
    // The depth lift, for the schedule's reason exactly.
    depthLift: snapshot.depthLift,
    // The trap block, for the schedule's reason exactly.
    shapeTrap: snapshot.shapeTrap,
    // The tiling block, for the schedule's reason exactly.
    tiling: snapshot.tiling,
    // The sphere-inversion block, for the schedule's reason exactly.
    sphereInversion: snapshot.sphereInversion,
    // The finite-solid block, same scene-content reason.
    finiteSolid: snapshot.finiteSolid,
    glass: snapshot.glass,
    // The chain-twist block, same scene-content reason.
    chainTwist: snapshot.chainTwist,
    // The Menger-carve block, same scene-content reason.
    mengerTwist: snapshot.mengerTwist,
    // The sphairahedron block, same scene-content reason.
    sphairahedron: snapshot.sphairahedron,
    balloonEcho: snapshot.balloonEcho ?? false,
    balloonRadius: snapshot.balloonRadius ?? DEFAULT_BALLOON_RADIUS,
    balloonPaletteId: snapshot.balloonPaletteId ?? DEFAULT_BALLOON_PALETTE,
    // Explicit assignment is intentional: restoring a legacy snapshot must
    // clear a dormant balloon Custom slot left in the base session.
    balloonCustomPalette: snapshot.balloonCustomPalette,
    balloonTint: snapshot.balloonTint ?? DEFAULT_BALLOON_TINT,
    balloonTintStrength:
      snapshot.balloonTintStrength ?? DEFAULT_BALLOON_TINT_STRENGTH,
    fogDensity: snapshot.fogDensity ?? DEFAULT_FOG_DENSITY,
    fogTint: snapshot.fogTint ?? DEFAULT_FOG_TINT,
    fogTintStrength: snapshot.fogTintStrength ?? DEFAULT_FOG_TINT_STRENGTH,
    groundPlane: snapshot.groundPlane ?? false,
  };
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const STORAGE_KEY = "fractal-viewer:scene";

// Built FROM the const-array unions so the runtime guard can never drift from
// the type: adding a value to COLOR_MODES / RENDER_STYLES grows these sets too,
// while a removed value stops compiling everywhere it is referenced. The sets
// still match exactly — unknown values are rejected just as before.

/** Exact set of valid ColorMode values for strict validation of untrusted input. */
const VALID_COLOR_MODES = new Set<string>(COLOR_MODES);

/** Exact set of valid FourDColorMode values. */
const VALID_FOUR_D_COLOR_MODES = new Set<string>(FOUR_D_COLOR_MODES);

/** Exact set of valid RenderStyle values. */
const VALID_RENDER_STYLES = new Set<string>(RENDER_STYLES);

/** Exact set of valid VariationType values. */
const VALID_VARIATION_TYPES = new Set<string>(VARIATION_TYPES);

/**
 * Exact set of valid BUILT-IN palette ids (see `palette.ts`'s
 * `FLAME_PALETTES`), shared by all five primary palette validators.
 * Deliberately excludes {@link CUSTOM_PALETTE_ID}: `"custom"` is only ever
 * valid alongside an actually-decoded `customPalette` payload, a condition
 * this fixed set can't express — the consumer decoders check for that
 * separately via their `hasCustomPalette` parameter.
 */
const VALID_PALETTE_IDS = new Set<string>(FLAME_PALETTE_IDS);

/** Exact balloon vocabulary, including Inherit/Custom but excluding legacy. */
const VALID_BALLOON_PALETTE_IDS = new Set<string>(BALLOON_PALETTE_IDS);

/** Exact set of valid SymmetryPlane values. */
const VALID_SYMMETRY_PLANES = new Set<string>(SYMMETRY_PLANES);

/**
 * The legacy `symmetry.axis` vocabulary, as the plane each axis named
 * from the other side (a simple rotation ABOUT an axis is a rotation IN the
 * orthogonal plane). Every mapping is the SAME matrix, same sign — see
 * `chaos-game.ts`'s `symmetryRotation` — so a legacy document decoded through
 * this table renders bit-identically to what it always rendered.
 */
const LEGACY_AXIS_PLANE: Readonly<Record<string, SymmetryPlane>> = {
  x: "yz",
  y: "xz",
  z: "xy",
};

/** Exact set of valid SurfaceColorSource values. */
const VALID_SURFACE_COLOR_SOURCES = new Set<string>(SURFACE_COLOR_SOURCES);

/**
 * Exact set of valid BackgroundMode values. Unlike
 * {@link VALID_PALETTE_IDS}, `"custom"` IS a member — the "only alongside a
 * payload" condition is checked separately in {@link decodeBackground},
 * where the payload lives inside the same block rather than in a sibling
 * field.
 */
const VALID_BACKGROUND_MODES = new Set<string>(BACKGROUND_MODES);

/** Exact set of valid BackgroundShape values, the same
 * quiet-fallback discipline as {@link VALID_BACKGROUND_MODES}. */
const VALID_BACKGROUND_SHAPES = new Set<string>(BACKGROUND_SHAPES);

/**
 * Cap on variations per transform when decoding untrusted input: one entry per
 * distinct warp. Every producer treats a variation list as a type -> weight map
 * (see `types.ts`'s {@link Variation}), so a longer list is either redundant or
 * hand-crafted. The GPU flame Slot's sparse lanes (`flame-gpu.ts`'s
 * `MAX_SLOT_LANES`) are a separate, smaller budget: a decoded blend wider
 * than they hold renders on the CPU accumulator with a disclosed reason,
 * for that document only.
 */
const MAX_VARIATIONS = VARIATION_TYPES.length;

/** Reject wildly out-of-range blend weights from hand-crafted input; clamp the rest. */
export const MAX_VARIATION_WEIGHT = 100;

/**
 * Sanity bound on each component of an untrusted `camera.target`:
 * real attractor targets sit within a few units of the origin, and
 * `orbit.ts`'s own {@link MAX_RADIUS} (the orbit-distance ceiling) is only
 * 100 — so 1000 is generous headroom while still rejecting a wildly
 * hand-crafted value. See {@link decodeCameraPose}.
 */
export const CAMERA_TARGET_LIMIT = 1000;

// ---------------------------------------------------------------------------
// Codec helpers
// ---------------------------------------------------------------------------

/** Round to 4 decimal places to keep encoded URLs compact. */
function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

/**
 * Encode the pentagrid floor's sparse authored block, or nothing at all: a
 * field is written only once its own control moves (the fold-radii rule —
 * absence = the defaults), so a document that never touched the pentagrid
 * keeps its short link byte-identical. Numeric leaves round4 like every
 * other float in this payload.
 */
function encodeFloorPentagrid(
  floorPentagrid: Partial<FloorPentagrid> | undefined,
): { floorPentagrid?: FloorPentagridWire } {
  if (!floorPentagrid || Object.keys(floorPentagrid).length === 0) return {};
  const out: FloorPentagridWire = {};
  if (floorPentagrid.shifts !== undefined) {
    const s = floorPentagrid.shifts;
    out.shifts = [
      round4(s[0]),
      round4(s[1]),
      round4(s[2]),
      round4(s[3]),
      round4(s[4]),
    ];
  }
  if (floorPentagrid.rotationDeg !== undefined) {
    out.rotationDeg = round4(floorPentagrid.rotationDeg);
  }
  if (floorPentagrid.colorRule !== undefined) {
    out.colorRule = floorPentagrid.colorRule;
  }
  if (floorPentagrid.palette !== undefined) {
    out.palette = floorPentagrid.palette;
  }
  if (floorPentagrid.grout !== undefined) {
    out.grout = round4(floorPentagrid.grout);
  }
  return { floorPentagrid: out };
}

/** The encoded pentagrid floor block's wire shape (sparse authored form). */
type FloorPentagridWire = {
  shifts?: [number, number, number, number, number];
  rotationDeg?: number;
  colorRule?: PentagridColorRule;
  palette?: PentagridPalette;
  grout?: number;
};

/** Encode exactly three coordinates with the caller's geometry precision. */
function encodeGeometryVec3(
  v: Vec3,
  geometryNumber: (value: number) => number = round4,
): Vec3 {
  return [geometryNumber(v[0]), geometryNumber(v[1]), geometryNumber(v[2])];
}

function toBase64url(s: string): string {
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
}

function fromBase64url(s: string): string {
  // Restore the stripped `=` padding before handing to atob.
  const padded = s + "=".repeat((4 - (s.length % 4)) % 4);
  return atob(padded.replace(/-/g, "+").replace(/_/g, "/"));
}

/** Narrow `v` to Vec3: exactly 3 finite numbers. */
function isVec3(v: unknown): v is Vec3 {
  return (
    Array.isArray(v) &&
    v.length === 3 &&
    v.every(
      (n: unknown): n is number => typeof n === "number" && Number.isFinite(n),
    )
  );
}

/**
 * Decode one optional fold-length leaf on an untrusted variation entry —
 * `minRadius`, `fixedRadius`, or `boxLimit` (see `types.ts`'s
 * {@link Variation}). QUIET fallback like {@link decodeTransform}'s
 * `colorIndex`/`colorSpeed`: a malformed value never rejects the whole
 * scene, it just leaves the field absent, exactly as if it had never been
 * supplied. Unlike every other optional-number decoder in this file, this
 * performs NO `Number(x)` coercion: only a genuine, finite `number` survives
 * — a numeric string, a boolean, `null`, `NaN`/`Infinity`, or an object all
 * drop to `undefined` rather than being coerced into one. There is also no
 * clamp — unlike `colorIndex`'s `[0, 1]` range, this field's domain belongs
 * entirely to `variations.ts`'s `resolveFoldRadii`; persist's job here is
 * fidelity, not validation, so an out-of-domain but genuinely finite value
 * (e.g. a negative `fixedRadius`) survives the decode untouched and is
 * resolved at read time exactly as an authored one would be.
 */
function decodeFoldRadius(raw: unknown): number | undefined {
  return typeof raw === "number" && Number.isFinite(raw) ? raw : undefined;
}

/**
 * Decode one optional per-variation parameter leaf on an untrusted variation
 * entry — the julian/juliascope/curl fields, `bipolarShift`, or
 * `pdjA`/`pdjB`/`pdjC`/`pdjD` (see `types.ts`'s {@link Variation}). QUIET fallback
 * exactly like {@link decodeFoldRadius}, one feature over: a malformed value
 * never rejects the whole scene, it just leaves the field absent — and the
 * fold lengths' two deliberate deviations apply verbatim: NO `Number(x)`
 * coercion (only a genuine, finite `number` survives — a numeric string, a
 * boolean, `null`, `NaN`/`Infinity`, or an object all drop) and NO clamp.
 * Each parameter's domain belongs entirely to `variations.ts`'s shared
 * family resolvers; persist's job here is fidelity, so an out-of-domain but
 * genuinely finite value (e.g. a `curlC2` the
 * resolver would keep as-is, or a `julianPower` below its floor) survives
 * the decode untouched and is resolved at read time exactly as an authored
 * one would be.
 */
function decodeVariationParam(raw: unknown): number | undefined {
  return typeof raw === "number" && Number.isFinite(raw) ? raw : undefined;
}

/**
 * Decode one transform's optional chaos row (`types.ts`'s
 * {@link Transform.chaos}). QUIET fallback like {@link decodeFoldRadius}: a
 * malformed row never rejects the whole scene, it just leaves the field
 * absent — and the row is kept ONLY WHOLE: it must be an array, no longer
 * than {@link MAX_TRANSFORMS} (a row can never mean more — the Uint8 cap
 * bounds the base count — and an unbounded untrusted array must not be
 * carried verbatim), with EVERY entry a genuine, finite `number`; anything
 * else drops the entire row rather than salvaging entries, because a row is
 * one distribution, not a bag of independent leaves (a partially-dropped row
 * would silently re-weight the survivors through the pad-with-1s rule).
 * The fold lengths' two deliberate deviations apply here too, documented
 * there: NO `Number(x)` coercion (a numeric string or boolean drops the row
 * rather than becoming a probability scale) and NO clamp — the domain
 * (entries `>= 0`, absent-tail-means-1) belongs to `chaos-game.ts`'s
 * `resolveChaosEntry`; persist's job at this leaf is fidelity.
 */
function decodeChaosRow(raw: unknown): number[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  if (raw.length > MAX_TRANSFORMS) return undefined;
  const row: number[] = [];
  for (const entry of raw) {
    if (typeof entry !== "number" || !Number.isFinite(entry)) return undefined;
    row.push(entry);
  }
  return row;
}

/** One genuine, finite number or `undefined` — the fold lengths'
 * no-coercion/no-clamp leaf rule ({@link decodeFoldRadius}'s own body),
 * shared by every numeric leaf inside an emitter spec. */
function decodeEmitterNumber(raw: unknown): number | undefined {
  return typeof raw === "number" && Number.isFinite(raw) ? raw : undefined;
}

/** The compact single-part wire's optional pose. One-letter keys keep the
 * URL payload small; the decoded document still receives the ordinary
 * descriptive {@link ShapePose} fields. */
interface EncodedShapePose {
  o?: Vec3;
  r?: Vec3;
  s?: number;
}

/**
 * Additive compact v1 representation for the single analytic union part the
 * parameter editor authors. The legacy `{ parts: [...] }` object remains the
 * representation for meshes and compound/intersection shapes, and remains a
 * supported decode form forever.
 */
type EncodedSinglePartShape =
  | ["s", number, EncodedShapePose?]
  | ["b", number, number, number, EncodedShapePose?]
  | ["t", number, number, EncodedShapePose?]
  | [
      "c",
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      EncodedShapePose?,
    ]
  | ["g", number, number, number, number, number, number, EncodedShapePose?];

type EncodedShapeSpec = ShapeSpec | EncodedSinglePartShape;

/** Decode a present compact-pose object, rebuilding only admitted fields.
 * `null` means malformed; an empty object is valid and canonicalizes away. */
function decodeCompactShapePose(raw: unknown): ShapePose | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw))
    return null;
  const encoded = raw as Record<string, unknown>;
  const pose: ShapePose = {};
  if (encoded.o !== undefined) {
    if (!isVec3(encoded.o)) return null;
    pose.offset = encoded.o;
  }
  if (encoded.r !== undefined) {
    if (!isVec3(encoded.r)) return null;
    pose.rotate = encoded.r;
  }
  if (encoded.s !== undefined) {
    const scale = decodeEmitterNumber(encoded.s);
    if (scale === undefined) return null;
    pose.scale = scale;
  }
  return pose;
}

/** Decode the compact single-analytic-part form. Exact arity is part of the
 * discriminator: a trailing value is either the one pose object or invalid,
 * never a silently ignored future leaf. */
function decodeCompactShape(raw: unknown[]): ShapeSpec | undefined {
  const tag = raw[0];
  let primitive: ShapePart["primitive"];
  let primitiveLength: number;

  switch (tag) {
    case "s": {
      primitiveLength = 2;
      const radius = decodeEmitterNumber(raw[1]);
      if (radius === undefined) return undefined;
      primitive = { kind: "sphere", radius };
      break;
    }
    case "b": {
      primitiveLength = 4;
      const x = decodeEmitterNumber(raw[1]);
      const y = decodeEmitterNumber(raw[2]);
      const z = decodeEmitterNumber(raw[3]);
      if (x === undefined || y === undefined || z === undefined)
        return undefined;
      primitive = { kind: "box", half: [x, y, z] };
      break;
    }
    case "t": {
      primitiveLength = 3;
      const major = decodeEmitterNumber(raw[1]);
      const minor = decodeEmitterNumber(raw[2]);
      if (major === undefined || minor === undefined) return undefined;
      primitive = { kind: "torus", major, minor };
      break;
    }
    case "c": {
      primitiveLength = 8;
      const values = raw.slice(1, primitiveLength).map(decodeEmitterNumber);
      if (values.some((value) => value === undefined)) return undefined;
      const [ax, ay, az, bx, by, bz, radius] = values as number[];
      primitive = {
        kind: "capsule",
        a: [ax, ay, az],
        b: [bx, by, bz],
        radius,
      };
      break;
    }
    case "g": {
      primitiveLength = 7;
      const values = raw.slice(1, primitiveLength).map(decodeEmitterNumber);
      if (values.some((value) => value === undefined)) return undefined;
      const [teeth, radius, tooth0, tooth1, hole, halfHeight] =
        values as number[];
      primitive = {
        kind: "gear",
        teeth,
        radius,
        tooth: [tooth0, tooth1],
        hole,
        halfHeight,
      };
      break;
    }
    default:
      return undefined;
  }

  if (raw.length !== primitiveLength && raw.length !== primitiveLength + 1) {
    return undefined;
  }
  const part: ShapePart = { primitive, combine: "union" };
  if (raw.length === primitiveLength + 1) {
    const pose = decodeCompactShapePose(raw[primitiveLength]);
    if (pose === null) return undefined;
    if (Object.keys(pose).length > 0) part.pose = pose;
  }
  return { parts: [part] };
}

/**
 * Decode one transform's optional shape-emitter spec (`types.ts`'s
 * {@link Transform.emitter}). QUIET WHOLE-FIELD fallback,
 * {@link decodeChaosRow}'s discipline at spec scale: a spec is one shape,
 * not a bag of leaves — ANY malformation (a non-object, a bad part list, an
 * unknown primitive kind or combine op, any non-finite numeric leaf) drops
 * the ENTIRE field rather than salvaging parts, and never rejects the
 * scene. Parts are REBUILT from exactly the admitted fields
 * ({@link decodeSchedule}'s discipline), so foreign fields on a
 * hand-crafted payload never reach the document. The fold lengths' two
 * deliberate deviations apply to every numeric leaf: NO `Number(x)`
 * coercion and NO domain clamp — a pose scale's `<= 0`-resolves-to-1 rule
 * and a gear's teeth rounding belong to `shapes.ts` (`resolvePoseScale`/
 * `resolveGearTeeth`); persist's job at this leaf is fidelity. Structural
 * SANITY (the part-count band, known kinds) is checked because the wire
 * must not carry unbounded untrusted arrays — but part 0's combine op is
 * deliberately NOT enforced here: that domain lives in `shapes.ts`'s
 * `validateShapeSpec`, and the engine's prepare-time fallback
 * (`chaos-game.ts`'s `prepareEmitters`) already degrades an unsamplable
 * spec to the plain transform.
 */
function decodeEmitter(raw: unknown): ShapeSpec | undefined {
  if (Array.isArray(raw)) return decodeCompactShape(raw);
  if (typeof raw !== "object" || raw === null) {
    return undefined;
  }
  const spec = raw as Record<string, unknown>;
  if (!Array.isArray(spec.parts)) return undefined;
  if (spec.parts.length < 1 || spec.parts.length > MAX_SHAPE_PARTS) {
    return undefined;
  }
  const parts: ShapePart[] = [];
  for (const entry of spec.parts as unknown[]) {
    if (typeof entry !== "object" || entry === null) return undefined;
    const part = entry as Record<string, unknown>;
    if (part.combine !== "union" && part.combine !== "intersect") {
      return undefined;
    }
    if (typeof part.primitive !== "object" || part.primitive === null) {
      return undefined;
    }
    const prim = part.primitive as Record<string, unknown>;
    let primitive: ShapePart["primitive"];
    switch (prim.kind) {
      case "sphere": {
        const radius = decodeEmitterNumber(prim.radius);
        if (radius === undefined) return undefined;
        primitive = { kind: "sphere", radius };
        break;
      }
      case "box": {
        if (!isVec3(prim.half)) return undefined;
        primitive = { kind: "box", half: prim.half };
        break;
      }
      case "torus": {
        const major = decodeEmitterNumber(prim.major);
        const minor = decodeEmitterNumber(prim.minor);
        if (major === undefined || minor === undefined) return undefined;
        primitive = { kind: "torus", major, minor };
        break;
      }
      case "capsule": {
        const radius = decodeEmitterNumber(prim.radius);
        if (!isVec3(prim.a) || !isVec3(prim.b) || radius === undefined) {
          return undefined;
        }
        primitive = { kind: "capsule", a: prim.a, b: prim.b, radius };
        break;
      }
      case "gear": {
        const teeth = decodeEmitterNumber(prim.teeth);
        const radius = decodeEmitterNumber(prim.radius);
        const hole = decodeEmitterNumber(prim.hole);
        const halfHeight = decodeEmitterNumber(prim.halfHeight);
        const rawTooth: unknown = prim.tooth;
        if (
          teeth === undefined ||
          radius === undefined ||
          hole === undefined ||
          halfHeight === undefined ||
          !Array.isArray(rawTooth) ||
          rawTooth.length !== 2
        ) {
          return undefined;
        }
        const t0 = decodeEmitterNumber(rawTooth[0]);
        const t1 = decodeEmitterNumber(rawTooth[1]);
        if (t0 === undefined || t1 === undefined) return undefined;
        primitive = {
          kind: "gear",
          teeth,
          radius,
          tooth: [t0, t1],
          hole,
          halfHeight,
        };
        break;
      }
      case "mesh": {
        if (typeof prim.meshId !== "string" || !isMeshAssetId(prim.meshId)) {
          return undefined;
        }
        primitive = { kind: "mesh", meshId: prim.meshId };
        break;
      }
      default:
        return undefined;
    }
    const decoded: ShapePart = { primitive, combine: part.combine };
    if (part.pose !== undefined) {
      if (
        typeof part.pose !== "object" ||
        part.pose === null ||
        Array.isArray(part.pose)
      ) {
        return undefined;
      }
      const rawPose = part.pose as Record<string, unknown>;
      const pose: ShapePose = {};
      if (rawPose.offset !== undefined) {
        if (!isVec3(rawPose.offset)) return undefined;
        pose.offset = rawPose.offset;
      }
      if (rawPose.rotate !== undefined) {
        if (!isVec3(rawPose.rotate)) return undefined;
        pose.rotate = rawPose.rotate;
      }
      if (rawPose.scale !== undefined) {
        const scale = decodeEmitterNumber(rawPose.scale);
        if (scale === undefined) return undefined;
        pose.scale = scale;
      }
      if (Object.keys(pose).length > 0) decoded.pose = pose;
    }
    parts.push(decoded);
  }
  return { parts };
}

/**
 * Decode the scene's optional scheduled-hybrid block (`types.ts`'s
 * {@link HybridSchedule}). QUIET WHOLE-BLOCK fallback, {@link decodeChaosRow}'s
 * discipline scaled up: a malformed block — or any malformed entry in it —
 * drops the ENTIRE block to `undefined` rather than rejecting the scene or
 * salvaging entries (B is one system, not a bag of leaves; a
 * partially-dropped list would silently re-weight the survivors), and never
 * throws. NO `Number(x)` coercion anywhere in it: `depth`, `weight` and
 * every vector component must be genuine finite numbers.
 *
 * THE LEG IS AFFINE-ONLY BY CONSTRUCTION, not by stripping after the fact:
 * each entry is REBUILT from exactly the affine fields the document rule
 * admits (position/rotation/scale as strict Vec3s, optional shear as a
 * strict Vec3, optional weight clamped through the main transform list's
 * own [0.0001, 10000] band), so variations/`w`/chaos/finish fields on a
 * hand-crafted payload simply never reach the decoded document. `depth`
 * floors to an integer and clamps into 1..{@link MAX_SCHEDULE_DEPTH} — the
 * `symmetry.order` treatment, since the reducer (`state.ts`'s
 * `setSchedule`) holds "a present block has depth in 1..max" as an
 * invariant the decode must not be the one door around; a depth below 1
 * (the classic-removal value) drops the block whole, absent-means-absent.
 */
function decodeSchedule(raw: unknown): HybridSchedule | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return undefined;
  }
  const o = raw as Record<string, unknown>;
  if (typeof o.depth !== "number" || !Number.isFinite(o.depth)) {
    return undefined;
  }
  const depth = Math.floor(o.depth);
  if (depth < 1) return undefined;
  if (!Array.isArray(o.transforms)) return undefined;
  if (o.transforms.length < 1 || o.transforms.length > MAX_TRANSFORMS) {
    return undefined;
  }
  const transforms: Transform[] = [];
  for (let i = 0; i < o.transforms.length; i++) {
    const entry: unknown = o.transforms[i];
    if (typeof entry !== "object" || entry === null) return undefined;
    const t = entry as Record<string, unknown>;
    if (!isVec3(t.position) || !isVec3(t.rotation) || !isVec3(t.scale)) {
      return undefined;
    }
    const decoded: Transform = {
      id: i,
      position: t.position,
      rotation: t.rotation,
      scale: t.scale,
    };
    if (t.shear !== undefined) {
      if (!isVec3(t.shear)) return undefined;
      decoded.shear = t.shear;
    }
    if (t.weight !== undefined) {
      if (typeof t.weight !== "number" || !Number.isFinite(t.weight)) {
        return undefined;
      }
      decoded.weight = clamp(t.weight, 0.0001, 10000);
    }
    transforms.push(decoded);
  }
  return { transforms, depth: Math.min(depth, MAX_SCHEDULE_DEPTH) };
}

/** Decode the optional inclusive condensation level band. Like the schedule,
 * this is a quiet whole-block fallback with genuine finite-number leaves.
 * Endpoints are normalized by the estimator's one resolver; the classic full
 * range returns absence so a hand-authored redundant block cannot become
 * sticky state. */
function decodeCondensationDepthBand(
  raw: unknown,
): CondensationDepthBand | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return undefined;
  }
  const o = raw as Record<string, unknown>;
  for (const key of ["minDepth", "maxDepth"] as const) {
    if (
      o[key] !== undefined &&
      (typeof o[key] !== "number" || !Number.isFinite(o[key]))
    ) {
      return undefined;
    }
  }
  const resolved = resolveCondensationDepthBand({
    ...(o.minDepth !== undefined ? { minDepth: o.minDepth as number } : {}),
    ...(o.maxDepth !== undefined ? { maxDepth: o.maxDepth as number } : {}),
  });
  const band: CondensationDepthBand = {};
  if (resolved.minDepth > 0) band.minDepth = resolved.minDepth;
  if (resolved.maxDepth < Number.MAX_SAFE_INTEGER) {
    band.maxDepth = resolved.maxDepth;
  }
  return band.minDepth === undefined && band.maxDepth === undefined
    ? undefined
    : band;
}

/** Decode the optional depth lift. QUIET WHOLE-BLOCK fallback: a non-object,
 * or any present amount that is not a finite number, drops the block; an
 * all-zero block decodes to absence (classic), so a redundant hand-authored
 * block cannot become sticky state. */
function decodeDepthLift(raw: unknown): DepthLift | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return undefined;
  }
  const o = raw as Record<string, unknown>;
  const amounts: Record<string, number> = {};
  for (const key of ["z", "w", "inflateZ", "inflateW"] as const) {
    const v = o[key];
    if (v === undefined) continue;
    if (typeof v !== "number" || !Number.isFinite(v)) return undefined;
    amounts[key] = v;
  }
  return authorDepthLift(amounts);
}

/**
 * Decode the scene's optional shape-trap color/geometry block (`types.ts`'s
 * {@link ShapeTrap}). QUIET WHOLE-BLOCK fallback, {@link decodeSchedule}'s
 * discipline: a malformed block — a bad shape, a non-Vec3 pose vector, a
 * non-finite scalar/band endpoint, an unknown mode string, a non-boolean
 * geometry flag — drops the ENTIRE block to
 * `undefined` rather than rejecting the scene or salvaging fields (a trap
 * is one channel, not a bag of leaves), and never throws. The block is
 * REBUILT from exactly the admitted fields, its shape through
 * {@link decodeEmitter}'s spec codec (one spec vocabulary, one codec). The
 * fold lengths' first deliberate deviation applies to every numeric leaf:
 * NO `Number(x)` coercion. Scale/threshold/fade retain wire fidelity and
 * resolve only when used; geometry's integer band is the exception, rebuilt
 * through `shape-trap.ts`'s {@link resolveShapeTrap} so state, wire and the
 * estimator share one sorted nonnegative interval.
 */
function decodeShapeTrap(raw: unknown): ShapeTrap | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return undefined;
  }
  const o = raw as Record<string, unknown>;
  const shape = decodeEmitter(o.shape);
  if (shape === undefined) return undefined;
  const trap: ShapeTrap = { shape };
  if (o.position !== undefined) {
    if (!isVec3(o.position)) return undefined;
    trap.position = o.position;
  }
  if (o.rotation !== undefined) {
    if (!isVec3(o.rotation)) return undefined;
    trap.rotation = o.rotation;
  }
  if (o.scale !== undefined) {
    const scale = decodeEmitterNumber(o.scale);
    if (scale === undefined) return undefined;
    trap.scale = scale;
  }
  if (o.mode !== undefined) {
    if (o.mode !== "min" && o.mode !== "threshold") return undefined;
    if (o.mode === "threshold") trap.mode = o.mode;
  }
  if (o.threshold !== undefined) {
    const threshold = decodeEmitterNumber(o.threshold);
    if (threshold === undefined) return undefined;
    trap.threshold = threshold;
  }
  if (o.fade !== undefined) {
    const fade = decodeEmitterNumber(o.fade);
    if (fade === undefined) return undefined;
    trap.fade = fade;
  }
  if (o.geometry !== undefined) {
    if (typeof o.geometry !== "boolean") return undefined;
    if (o.geometry) trap.geometry = true;
  }
  if (o.geometryLevelMin !== undefined) {
    const level = decodeEmitterNumber(o.geometryLevelMin);
    if (level === undefined) return undefined;
    trap.geometryLevelMin = level;
  }
  if (o.geometryLevelMax !== undefined) {
    const level = decodeEmitterNumber(o.geometryLevelMax);
    if (level === undefined) return undefined;
    trap.geometryLevelMax = level;
  }
  // Off is the classic wire shape: explicitly-false geometry and dormant
  // endpoints normalize away. When live, use the CPU oracle's one domain so
  // crafted/reversed links enter AppState with the same sorted, nonnegative
  // inclusive band as the writer and estimator.
  if (trap.geometry === true) {
    const resolved = resolveShapeTrap(trap);
    if (resolved.geometryLevelMin === 0) {
      delete trap.geometryLevelMin;
    } else {
      trap.geometryLevelMin = resolved.geometryLevelMin;
    }
    if (resolved.geometryLevelMax === SHAPE_TRAP_GEOMETRY_LEVEL_MAX) {
      delete trap.geometryLevelMax;
    } else {
      trap.geometryLevelMax = resolved.geometryLevelMax;
    }
  } else {
    delete trap.geometryLevelMin;
    delete trap.geometryLevelMax;
  }
  return trap;
}

/**
 * Decode the scene's optional space-tiling block (`fractal/tiling.ts`'s
 * {@link TilingSpec}). QUIET WHOLE-BLOCK fallback, {@link decodeShapeTrap}'s
 * discipline: a malformed block — an unknown group string, a non-object
 * block, a clip that fails {@link decodeEmitter}'s spec codec — drops the
 * ENTIRE block to `undefined` rather than rejecting the scene or salvaging
 * fields (tiling is one composition, not a bag of leaves), and never throws.
 * The legacy finite arm keeps its exact `{group,clip?}` wire. The lattice arm
 * is `{kind:"lattice",cellScale,clip?}` and requires an explicit finite
 * `cellScale >= 1`: no provisional default or narrower UI range is frozen in
 * persistence. Cross-arm leaves (group on a lattice, kind/cellScale on a
 * finite block), unknown kinds, and malformed clips drop the whole block.
 */
function decodeTiling(raw: unknown): TilingSpec | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return undefined;
  }
  const o = raw as Record<string, unknown>;
  if (o.kind !== undefined) {
    if (
      o.kind !== "lattice" ||
      o.group !== undefined ||
      typeof o.cellScale !== "number" ||
      !Number.isFinite(o.cellScale) ||
      o.cellScale < 1
    ) {
      return undefined;
    }
    const tiling: TilingSpec = {
      kind: "lattice",
      cellScale: o.cellScale,
    };
    if (o.clip !== undefined) {
      const clip = decodeEmitter(o.clip);
      if (clip === undefined) return undefined;
      tiling.clip = clip;
    }
    return tiling;
  }
  if (
    o.cellScale !== undefined ||
    typeof o.group !== "string" ||
    !TILING_GROUPS.some((g) => g === o.group)
  ) {
    return undefined;
  }
  const tiling: TilingSpec = { group: o.group as TilingGroup };
  if (o.clip !== undefined) {
    const clip = decodeEmitter(o.clip);
    if (clip === undefined) return undefined;
    tiling.clip = clip;
  }
  return tiling;
}

/**
 * Decode the scene's optional sphere-inversion block (`fractal/
 * sphere-inversion.ts`'s authored form). NOT the whole-block-or-nothing
 * fallback the other scene blocks use, by decision: a block this version
 * cannot render — an unknown arrangement, an out-of-domain value, a field a
 * newer version wrote — is PRESERVED so the document stays the one its
 * author wrote and the Surface gate can name the refusal
 * (`resolveSphereInversion` collects the reasons). So the decoder validates
 * only that the value can be a block at all: a plain object (not an array,
 * not null, not a scalar), which drops to absent otherwise — a non-object
 * names no block to preserve. The parsed JSON object is returned as-is:
 * `JSON.parse` output holds only JSON values, key order included, so
 * `encodeScene` re-emits it byte for byte. The resolver is written for such
 * untrusted values (wrong types refuse, never coerce), so nothing here needs
 * to pre-validate a field. Never throws.
 */
function decodeSphereInversion(
  raw: unknown,
): SphereInversionAuthored | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return undefined;
  }
  return raw;
}

/**
 * Keep one untrusted `finiteSolid` wire value as-is when it can be a block
 * at all: a plain JSON object (not an array, not null, not a scalar), which
 * drops to absent otherwise — a non-object names no block to preserve. The
 * resolver (`finite-solid.ts`'s `resolveFiniteSolid`) is written for such
 * untrusted values (wrong types refuse, never coerce), so nothing here
 * pre-validates a field. Never throws.
 */
function decodeFiniteSolid(raw: unknown): FiniteSolidAuthored | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return undefined;
  }
  return raw;
}

/**
 * Keep one untrusted `chainTwist` wire value as-is when it can be a block
 * at all: a plain JSON object (not an array, not null, not a scalar), which
 * drops to absent otherwise — a non-object names no block to preserve.
 * `twist.ts`'s `resolveTwist` is written for such untrusted values (wrong
 * types refuse, never coerce), so nothing here pre-validates a field.
 * Never throws.
 */
function decodeChainTwist(raw: unknown): TwistAuthored | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return undefined;
  }
  return raw;
}

/**
 * Keep one untrusted `mengerTwist` wire value as-is when it can be a block
 * at all — {@link decodeChainTwist}'s contract verbatim: a plain JSON
 * object survives (refused blocks included), everything else drops to
 * absent. `menger-twist.ts`'s `resolveMengerTwist` is written for such
 * untrusted values (wrong types refuse, never coerce), so nothing here
 * pre-validates a field. Never throws.
 */
function decodeMengerTwist(raw: unknown): MengerTwistAuthored | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return undefined;
  }
  return raw;
}

/**
 * Keep one untrusted `sphairahedron` wire value as-is when it can be a block
 * at all — {@link decodeChainTwist}'s contract verbatim: a plain JSON
 * object survives (refused blocks included), everything else drops to
 * absent. `sphairahedron.ts`'s `resolveSphairahedron` is written for such
 * untrusted values (wrong types refuse, never coerce), so nothing here
 * pre-validates a field. Never throws.
 */
function decodeSphairahedron(raw: unknown): SphairahedronAuthored | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return undefined;
  }
  return raw;
}

/**
 * Validate one transform's untrusted `variations` field: an array (capped at
 * {@link MAX_VARIATIONS}) of `{ type, weight }` with a known {@link VariationType}
 * and a finite weight (clamped to ±{@link MAX_VARIATION_WEIGHT}), plus the
 * fold's three optional lengths (`minRadius`/`fixedRadius`/`boxLimit`) and
 * the variation parameter fields, each decoded independently via
 * {@link decodeFoldRadius} or {@link decodeVariationParam} and
 * never gated on `type`, matching how `weight` itself isn't type-checked
 * here either. Returns the parsed list, or `null` when the `type`/`weight`
 * pair is malformed so the caller rejects the whole scene — matching how
 * every other field guards untrusted input; a malformed fold length alone
 * never rejects the scene (see {@link decodeFoldRadius}).
 */
function decodeVariations(raw: unknown): Variation[] | null {
  if (!Array.isArray(raw)) return null;
  if (raw.length > MAX_VARIATIONS) return null;
  const variations: Variation[] = [];
  for (const entry of raw) {
    if (typeof entry !== "object" || entry === null) return null;
    const v = entry as Record<string, unknown>;
    if (typeof v.type !== "string" || !VALID_VARIATION_TYPES.has(v.type))
      return null;
    const weight = Number(v.weight);
    if (!Number.isFinite(weight)) return null;
    const decoded: Variation = {
      type: v.type as VariationType,
      weight: clamp(weight, -MAX_VARIATION_WEIGHT, MAX_VARIATION_WEIGHT),
    };
    const minRadius = decodeFoldRadius(v.minRadius);
    if (minRadius !== undefined) decoded.minRadius = minRadius;
    const fixedRadius = decodeFoldRadius(v.fixedRadius);
    if (fixedRadius !== undefined) decoded.fixedRadius = fixedRadius;
    const boxLimit = decodeFoldRadius(v.boxLimit);
    if (boxLimit !== undefined) decoded.boxLimit = boxLimit;
    const julianPower = decodeVariationParam(v.julianPower);
    if (julianPower !== undefined) decoded.julianPower = julianPower;
    const julianDist = decodeVariationParam(v.julianDist);
    if (julianDist !== undefined) decoded.julianDist = julianDist;
    const juliascopePower = decodeVariationParam(v.juliascopePower);
    if (juliascopePower !== undefined)
      decoded.juliascopePower = juliascopePower;
    const juliascopeDist = decodeVariationParam(v.juliascopeDist);
    if (juliascopeDist !== undefined) decoded.juliascopeDist = juliascopeDist;
    const curlC1 = decodeVariationParam(v.curlC1);
    if (curlC1 !== undefined) decoded.curlC1 = curlC1;
    const curlC2 = decodeVariationParam(v.curlC2);
    if (curlC2 !== undefined) decoded.curlC2 = curlC2;
    const bipolarShift = decodeVariationParam(v.bipolarShift);
    if (bipolarShift !== undefined) decoded.bipolarShift = bipolarShift;
    const pdjA = decodeVariationParam(v.pdjA);
    if (pdjA !== undefined) decoded.pdjA = pdjA;
    const pdjB = decodeVariationParam(v.pdjB);
    if (pdjB !== undefined) decoded.pdjB = pdjB;
    const pdjC = decodeVariationParam(v.pdjC);
    if (pdjC !== undefined) decoded.pdjC = pdjC;
    const pdjD = decodeVariationParam(v.pdjD);
    if (pdjD !== undefined) decoded.pdjD = pdjD;
    const rectanglesX = decodeVariationParam(v.rectanglesX);
    if (rectanglesX !== undefined) decoded.rectanglesX = rectanglesX;
    const rectanglesY = decodeVariationParam(v.rectanglesY);
    if (rectanglesY !== undefined) decoded.rectanglesY = rectanglesY;
    const rings2Val = decodeVariationParam(v.rings2Val);
    if (rings2Val !== undefined) decoded.rings2Val = rings2Val;
    const radialBlurAngle = decodeVariationParam(v.radialBlurAngle);
    if (radialBlurAngle !== undefined)
      decoded.radialBlurAngle = radialBlurAngle;
    const perspectiveAngle = decodeVariationParam(v.perspectiveAngle);
    if (perspectiveAngle !== undefined)
      decoded.perspectiveAngle = perspectiveAngle;
    const perspectiveDist = decodeVariationParam(v.perspectiveDist);
    if (perspectiveDist !== undefined)
      decoded.perspectiveDist = perspectiveDist;
    const superShapeRnd = decodeVariationParam(v.superShapeRnd);
    if (superShapeRnd !== undefined) decoded.superShapeRnd = superShapeRnd;
    const superShapeM = decodeVariationParam(v.superShapeM);
    if (superShapeM !== undefined) decoded.superShapeM = superShapeM;
    const superShapeN1 = decodeVariationParam(v.superShapeN1);
    if (superShapeN1 !== undefined) decoded.superShapeN1 = superShapeN1;
    const superShapeN2 = decodeVariationParam(v.superShapeN2);
    if (superShapeN2 !== undefined) decoded.superShapeN2 = superShapeN2;
    const superShapeN3 = decodeVariationParam(v.superShapeN3);
    if (superShapeN3 !== undefined) decoded.superShapeN3 = superShapeN3;
    const superShapeHoles = decodeVariationParam(v.superShapeHoles);
    if (superShapeHoles !== undefined)
      decoded.superShapeHoles = superShapeHoles;
    const parabolaHeight = decodeVariationParam(v.parabolaHeight);
    if (parabolaHeight !== undefined) decoded.parabolaHeight = parabolaHeight;
    const parabolaWidth = decodeVariationParam(v.parabolaWidth);
    if (parabolaWidth !== undefined) decoded.parabolaWidth = parabolaWidth;
    const waves2ScaleX = decodeVariationParam(v.waves2ScaleX);
    if (waves2ScaleX !== undefined) decoded.waves2ScaleX = waves2ScaleX;
    const waves2ScaleY = decodeVariationParam(v.waves2ScaleY);
    if (waves2ScaleY !== undefined) decoded.waves2ScaleY = waves2ScaleY;
    const waves2FreqX = decodeVariationParam(v.waves2FreqX);
    if (waves2FreqX !== undefined) decoded.waves2FreqX = waves2FreqX;
    const waves2FreqY = decodeVariationParam(v.waves2FreqY);
    if (waves2FreqY !== undefined) decoded.waves2FreqY = waves2FreqY;
    const disc2Rot = decodeVariationParam(v.disc2Rot);
    if (disc2Rot !== undefined) decoded.disc2Rot = disc2Rot;
    const disc2Twist = decodeVariationParam(v.disc2Twist);
    if (disc2Twist !== undefined) decoded.disc2Twist = disc2Twist;
    const flowerPetals = decodeVariationParam(v.flowerPetals);
    if (flowerPetals !== undefined) decoded.flowerPetals = flowerPetals;
    const flowerHoles = decodeVariationParam(v.flowerHoles);
    if (flowerHoles !== undefined) decoded.flowerHoles = flowerHoles;
    const blobLow = decodeVariationParam(v.blobLow);
    if (blobLow !== undefined) decoded.blobLow = blobLow;
    const blobHigh = decodeVariationParam(v.blobHigh);
    if (blobHigh !== undefined) decoded.blobHigh = blobHigh;
    const blobWaves = decodeVariationParam(v.blobWaves);
    if (blobWaves !== undefined) decoded.blobWaves = blobWaves;
    const ngonSides = decodeVariationParam(v.ngonSides);
    if (ngonSides !== undefined) decoded.ngonSides = ngonSides;
    const ngonPower = decodeVariationParam(v.ngonPower);
    if (ngonPower !== undefined) decoded.ngonPower = ngonPower;
    const ngonCorners = decodeVariationParam(v.ngonCorners);
    if (ngonCorners !== undefined) decoded.ngonCorners = ngonCorners;
    const ngonCircle = decodeVariationParam(v.ngonCircle);
    if (ngonCircle !== undefined) decoded.ngonCircle = ngonCircle;
    const fan2X = decodeVariationParam(v.fan2X);
    if (fan2X !== undefined) decoded.fan2X = fan2X;
    const fan2Y = decodeVariationParam(v.fan2Y);
    if (fan2Y !== undefined) decoded.fan2Y = fan2Y;
    const pieSlices = decodeVariationParam(v.pieSlices);
    if (pieSlices !== undefined) decoded.pieSlices = pieSlices;
    const pieRotation = decodeVariationParam(v.pieRotation);
    if (pieRotation !== undefined) decoded.pieRotation = pieRotation;
    const pieThickness = decodeVariationParam(v.pieThickness);
    if (pieThickness !== undefined) decoded.pieThickness = pieThickness;
    const conicEccentricity = decodeVariationParam(v.conicEccentricity);
    if (conicEccentricity !== undefined)
      decoded.conicEccentricity = conicEccentricity;
    const conicHoles = decodeVariationParam(v.conicHoles);
    if (conicHoles !== undefined) decoded.conicHoles = conicHoles;
    const splitXSize = decodeVariationParam(v.splitXSize);
    if (splitXSize !== undefined) decoded.splitXSize = splitXSize;
    const splitYSize = decodeVariationParam(v.splitYSize);
    if (splitYSize !== undefined) decoded.splitYSize = splitYSize;
    const bent2X = decodeVariationParam(v.bent2X);
    if (bent2X !== undefined) decoded.bent2X = bent2X;
    const bent2Y = decodeVariationParam(v.bent2Y);
    if (bent2Y !== undefined) decoded.bent2Y = bent2Y;
    const wedgeSphAngle = decodeVariationParam(v.wedgeSphAngle);
    if (wedgeSphAngle !== undefined) decoded.wedgeSphAngle = wedgeSphAngle;
    const wedgeSphHole = decodeVariationParam(v.wedgeSphHole);
    if (wedgeSphHole !== undefined) decoded.wedgeSphHole = wedgeSphHole;
    const wedgeSphCount = decodeVariationParam(v.wedgeSphCount);
    if (wedgeSphCount !== undefined) decoded.wedgeSphCount = wedgeSphCount;
    const wedgeSphSwirl = decodeVariationParam(v.wedgeSphSwirl);
    if (wedgeSphSwirl !== undefined) decoded.wedgeSphSwirl = wedgeSphSwirl;
    const cellSize = decodeVariationParam(v.cellSize);
    if (cellSize !== undefined) decoded.cellSize = cellSize;
    const escherBeta = decodeVariationParam(v.escherBeta);
    if (escherBeta !== undefined) decoded.escherBeta = escherBeta;
    const modulusX = decodeVariationParam(v.modulusX);
    if (modulusX !== undefined) decoded.modulusX = modulusX;
    const modulusY = decodeVariationParam(v.modulusY);
    if (modulusY !== undefined) decoded.modulusY = modulusY;
    const splitsX = decodeVariationParam(v.splitsX);
    if (splitsX !== undefined) decoded.splitsX = splitsX;
    const splitsY = decodeVariationParam(v.splitsY);
    if (splitsY !== undefined) decoded.splitsY = splitsY;
    const stripesSpace = decodeVariationParam(v.stripesSpace);
    if (stripesSpace !== undefined) decoded.stripesSpace = stripesSpace;
    const stripesWarp = decodeVariationParam(v.stripesWarp);
    if (stripesWarp !== undefined) decoded.stripesWarp = stripesWarp;
    const whorlInside = decodeVariationParam(v.whorlInside);
    if (whorlInside !== undefined) decoded.whorlInside = whorlInside;
    const whorlOutside = decodeVariationParam(v.whorlOutside);
    if (whorlOutside !== undefined) decoded.whorlOutside = whorlOutside;
    const fluxSpread = decodeVariationParam(v.fluxSpread);
    if (fluxSpread !== undefined) decoded.fluxSpread = fluxSpread;
    const cpowR = decodeVariationParam(v.cpowR);
    if (cpowR !== undefined) decoded.cpowR = cpowR;
    const cpowI = decodeVariationParam(v.cpowI);
    if (cpowI !== undefined) decoded.cpowI = cpowI;
    const cpowPower = decodeVariationParam(v.cpowPower);
    if (cpowPower !== undefined) decoded.cpowPower = cpowPower;
    const curveXAmp = decodeVariationParam(v.curveXAmp);
    if (curveXAmp !== undefined) decoded.curveXAmp = curveXAmp;
    const curveYAmp = decodeVariationParam(v.curveYAmp);
    if (curveYAmp !== undefined) decoded.curveYAmp = curveYAmp;
    const curveXLength = decodeVariationParam(v.curveXLength);
    if (curveXLength !== undefined) decoded.curveXLength = curveXLength;
    const curveYLength = decodeVariationParam(v.curveYLength);
    if (curveYLength !== undefined) decoded.curveYLength = curveYLength;
    const lazysusanSpace = decodeVariationParam(v.lazysusanSpace);
    if (lazysusanSpace !== undefined) decoded.lazysusanSpace = lazysusanSpace;
    const lazysusanTwist = decodeVariationParam(v.lazysusanTwist);
    if (lazysusanTwist !== undefined) decoded.lazysusanTwist = lazysusanTwist;
    const lazysusanSpin = decodeVariationParam(v.lazysusanSpin);
    if (lazysusanSpin !== undefined) decoded.lazysusanSpin = lazysusanSpin;
    const lazysusanX = decodeVariationParam(v.lazysusanX);
    if (lazysusanX !== undefined) decoded.lazysusanX = lazysusanX;
    const lazysusanY = decodeVariationParam(v.lazysusanY);
    if (lazysusanY !== undefined) decoded.lazysusanY = lazysusanY;
    const oscilloscopeSeparation = decodeVariationParam(
      v.oscilloscopeSeparation,
    );
    if (oscilloscopeSeparation !== undefined)
      decoded.oscilloscopeSeparation = oscilloscopeSeparation;
    const oscilloscopeFrequency = decodeVariationParam(v.oscilloscopeFrequency);
    if (oscilloscopeFrequency !== undefined)
      decoded.oscilloscopeFrequency = oscilloscopeFrequency;
    const oscilloscopeAmplitude = decodeVariationParam(v.oscilloscopeAmplitude);
    if (oscilloscopeAmplitude !== undefined)
      decoded.oscilloscopeAmplitude = oscilloscopeAmplitude;
    const oscilloscopeDamping = decodeVariationParam(v.oscilloscopeDamping);
    if (oscilloscopeDamping !== undefined)
      decoded.oscilloscopeDamping = oscilloscopeDamping;
    const popcorn2X = decodeVariationParam(v.popcorn2X);
    if (popcorn2X !== undefined) decoded.popcorn2X = popcorn2X;
    const popcorn2Y = decodeVariationParam(v.popcorn2Y);
    if (popcorn2Y !== undefined) decoded.popcorn2Y = popcorn2Y;
    const popcorn2C = decodeVariationParam(v.popcorn2C);
    if (popcorn2C !== undefined) decoded.popcorn2C = popcorn2C;
    const separationX = decodeVariationParam(v.separationX);
    if (separationX !== undefined) decoded.separationX = separationX;
    const separationXInside = decodeVariationParam(v.separationXInside);
    if (separationXInside !== undefined)
      decoded.separationXInside = separationXInside;
    const separationY = decodeVariationParam(v.separationY);
    if (separationY !== undefined) decoded.separationY = separationY;
    const separationYInside = decodeVariationParam(v.separationYInside);
    if (separationYInside !== undefined)
      decoded.separationYInside = separationYInside;
    const wedgeAngle = decodeVariationParam(v.wedgeAngle);
    if (wedgeAngle !== undefined) decoded.wedgeAngle = wedgeAngle;
    const wedgeHole = decodeVariationParam(v.wedgeHole);
    if (wedgeHole !== undefined) decoded.wedgeHole = wedgeHole;
    const wedgeCount = decodeVariationParam(v.wedgeCount);
    if (wedgeCount !== undefined) decoded.wedgeCount = wedgeCount;
    const wedgeSwirl = decodeVariationParam(v.wedgeSwirl);
    if (wedgeSwirl !== undefined) decoded.wedgeSwirl = wedgeSwirl;
    const wedgeJuliaPower = decodeVariationParam(v.wedgeJuliaPower);
    if (wedgeJuliaPower !== undefined)
      decoded.wedgeJuliaPower = wedgeJuliaPower;
    const wedgeJuliaDist = decodeVariationParam(v.wedgeJuliaDist);
    if (wedgeJuliaDist !== undefined) decoded.wedgeJuliaDist = wedgeJuliaDist;
    const wedgeJuliaCount = decodeVariationParam(v.wedgeJuliaCount);
    if (wedgeJuliaCount !== undefined)
      decoded.wedgeJuliaCount = wedgeJuliaCount;
    const wedgeJuliaAngle = decodeVariationParam(v.wedgeJuliaAngle);
    if (wedgeJuliaAngle !== undefined)
      decoded.wedgeJuliaAngle = wedgeJuliaAngle;
    const augerFreq = decodeVariationParam(v.augerFreq);
    if (augerFreq !== undefined) decoded.augerFreq = augerFreq;
    const augerWeight = decodeVariationParam(v.augerWeight);
    if (augerWeight !== undefined) decoded.augerWeight = augerWeight;
    const augerSym = decodeVariationParam(v.augerSym);
    if (augerSym !== undefined) decoded.augerSym = augerSym;
    const augerScale = decodeVariationParam(v.augerScale);
    if (augerScale !== undefined) decoded.augerScale = augerScale;
    const mobiusReA = decodeVariationParam(v.mobiusReA);
    if (mobiusReA !== undefined) decoded.mobiusReA = mobiusReA;
    const mobiusImA = decodeVariationParam(v.mobiusImA);
    if (mobiusImA !== undefined) decoded.mobiusImA = mobiusImA;
    const mobiusReB = decodeVariationParam(v.mobiusReB);
    if (mobiusReB !== undefined) decoded.mobiusReB = mobiusReB;
    const mobiusImB = decodeVariationParam(v.mobiusImB);
    if (mobiusImB !== undefined) decoded.mobiusImB = mobiusImB;
    const mobiusReC = decodeVariationParam(v.mobiusReC);
    if (mobiusReC !== undefined) decoded.mobiusReC = mobiusReC;
    const mobiusImC = decodeVariationParam(v.mobiusImC);
    if (mobiusImC !== undefined) decoded.mobiusImC = mobiusImC;
    const mobiusReD = decodeVariationParam(v.mobiusReD);
    if (mobiusReD !== undefined) decoded.mobiusReD = mobiusReD;
    const mobiusImD = decodeVariationParam(v.mobiusImD);
    if (mobiusImD !== undefined) decoded.mobiusImD = mobiusImD;
    variations.push(decoded);
  }
  return variations;
}

/**
 * Decode one optional finish leaf on an untrusted transform — `specular`,
 * `shininess`, `metalness`, `reflect`, or `transmit` (see `types.ts`'s
 * {@link SurfaceFinish}). QUIET fallback like {@link decodeFoldRadius}: a
 * malformed value never rejects the whole scene, it just leaves the field
 * absent, exactly as if it had never been supplied. Same two deliberate
 * deviations from every other optional-number decoder in this file: NO
 * `Number(x)` coercion (a numeric string or boolean drops rather than
 * becoming a finish value) and NO clamp — this field's domain belongs
 * entirely to `surface-finish.ts`'s `resolveSurfaceFinish`; persist's job
 * here is fidelity, not validation, so an out-of-domain but genuinely
 * finite value (e.g. a negative `specular`) survives the decode untouched
 * and is resolved at read time exactly as an authored one would be.
 */
function decodeFinishField(raw: unknown): number | undefined {
  return typeof raw === "number" && Number.isFinite(raw) ? raw : undefined;
}

/**
 * Decode one transform's untrusted `finish` field (see `types.ts`'s
 * {@link SurfaceFinish}). QUIET fallback like {@link decodeCustomPalette}:
 * a non-object, an array, or `null` drops the WHOLE field to `undefined`
 * rather than rejecting the scene — a finish is cosmetic shading data,
 * never worth losing an otherwise-valid shared link over, the same spirit
 * {@link decodeTransform} already applies per-field to `colorIndex`/
 * `colorSpeed`. Each of the six fields decodes independently via
 * {@link decodeFinishField}; an entry with nothing that survives
 * (`finish: {}`, or every field malformed) decodes to `undefined`, matching
 * how an all-zero-weight `variations` array decodes to `undefined` above.
 */
function decodeFinish(raw: unknown): SurfaceFinish | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return undefined;
  }
  const f = raw as Record<string, unknown>;
  const finish: SurfaceFinish = {};
  const specular = decodeFinishField(f.specular);
  if (specular !== undefined) finish.specular = specular;
  const shininess = decodeFinishField(f.shininess);
  if (shininess !== undefined) finish.shininess = shininess;
  const metalness = decodeFinishField(f.metalness);
  if (metalness !== undefined) finish.metalness = metalness;
  const reflect = decodeFinishField(f.reflect);
  if (reflect !== undefined) finish.reflect = reflect;
  const transmit = decodeFinishField(f.transmit);
  if (transmit !== undefined) finish.transmit = transmit;
  const reflectionTint = decodeFinishField(f.reflectionTint);
  if (reflectionTint !== undefined) finish.reflectionTint = reflectionTint;
  return Object.keys(finish).length > 0 ? finish : undefined;
}

/**
 * Decode one transform's untrusted `optics` field (see `types.ts`'s
 * {@link SurfaceOptics}). QUIET fallback like {@link decodeFinish}: a
 * non-object, an array, or `null` drops the whole field rather than
 * rejecting the scene. The `model` selector is REQUIRED and validated
 * against `SURFACE_OPTICS_MODELS` — an unknown model id (a future document
 * on an old binary, or garbage) drops the WHOLE block, because the scale
 * alone has no meaning without the model that interprets it and absence is
 * the classic state the zero-transmission rule keys on; `scale`,
 * `distortion` and `ior` decode via {@link decodeFinishField} — finite
 * only, no coercion, no clamp (the domain is `surface-optics.ts`'s
 * resolver, not persistence's). A block whose model survives but whose
 * scale does not decodes as `{model}` — the resolver's default scale is 1,
 * so nothing is lost; likewise a dropped `distortion` decodes to the
 * resolver's default 0, the straight state, and a dropped `ior` to the
 * qualified `DIELECTRIC_IOR`. An out-of-band finite `ior` SURVIVES decode
 * (fidelity — the band is the resolver's, and a future version may widen
 * it) and the resolver refuses the block there; persistence never judges
 * the domain.
 */
function decodeSurfaceOptics(raw: unknown): SurfaceOptics | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return undefined;
  }
  const o = raw as Record<string, unknown>;
  const model = o.model;
  if (
    typeof model !== "string" ||
    !SURFACE_OPTICS_MODELS.some((m) => m === model)
  ) {
    return undefined;
  }
  const optics: SurfaceOptics = { model: model as SurfaceOpticsModel };
  const scale = decodeFinishField(o.scale);
  if (scale !== undefined) optics.scale = scale;
  const distortion = decodeFinishField(o.distortion);
  if (distortion !== undefined) optics.distortion = distortion;
  const ior = decodeFinishField(o.ior);
  if (ior !== undefined) optics.ior = ior;
  return optics;
}

/**
 * Decode cosmetic patterned-albedo state without coercion or clamping.
 * `kind` and `axis` are required stable discriminators; malformed structure
 * quietly drops this block, while malformed optional numeric leaves alone are
 * omitted. Runtime domains belong to `surface-pattern.ts`, not persistence.
 */
function decodeSurfacePattern(raw: unknown): SurfacePattern | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return undefined;
  }
  const p = raw as Record<string, unknown>;
  if (
    typeof p.kind !== "string" ||
    !SURFACE_PATTERN_KINDS.includes(
      p.kind as (typeof SURFACE_PATTERN_KINDS)[number],
    ) ||
    typeof p.axis !== "string" ||
    !SURFACE_PATTERN_AXES.includes(
      p.axis as (typeof SURFACE_PATTERN_AXES)[number],
    )
  ) {
    return undefined;
  }
  const pattern: SurfacePattern = {
    kind: p.kind as SurfacePattern["kind"],
    axis: p.axis as SurfacePattern["axis"],
  };
  const scale = decodeFinishField(p.scale);
  if (scale !== undefined) pattern.scale = scale;
  const strength = decodeFinishField(p.strength);
  if (strength !== undefined) pattern.strength = strength;
  return pattern;
}

/**
 * Decode the pentagrid floor's sparse authored block without coercion.
 * Every field is optional (the defaults own absence); a malformed leaf is
 * omitted, never a rejection — the block is cosmetic geometry a link is
 * still valid without — and an unknown rule/palette id is omitted the same
 * way (the resolver would fall back to the default anyway; omitting keeps
 * the encoded round-trip byte-stable). A block that decodes empty is
 * absent: the encode side never writes an empty block, so this can only
 * come from a hand-built document. Runtime domains belong to
 * `resolveFloorPentagrid`, not persistence.
 */
function decodeFloorPentagrid(
  raw: unknown,
): Partial<FloorPentagrid> | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return undefined;
  }
  const p = raw as Record<string, unknown>;
  const out: Partial<FloorPentagrid> = {};
  if (
    Array.isArray(p.shifts) &&
    p.shifts.length === 5 &&
    p.shifts.every((v) => typeof v === "number" && Number.isFinite(v))
  ) {
    out.shifts = [
      p.shifts[0],
      p.shifts[1],
      p.shifts[2],
      p.shifts[3],
      p.shifts[4],
    ];
  }
  if (typeof p.rotationDeg === "number" && Number.isFinite(p.rotationDeg)) {
    out.rotationDeg = p.rotationDeg;
  }
  if (
    typeof p.colorRule === "string" &&
    (PENTAGRID_COLOR_RULES as readonly string[]).includes(p.colorRule)
  ) {
    out.colorRule = p.colorRule as PentagridColorRule;
  }
  if (
    typeof p.palette === "string" &&
    (PENTAGRID_PALETTES as readonly string[]).includes(p.palette)
  ) {
    out.palette = p.palette as PentagridPalette;
  }
  if (typeof p.grout === "number" && Number.isFinite(p.grout)) {
    out.grout = p.grout;
  }
  return Object.keys(out).length === 0 ? undefined : out;
}

/**
 * Decode one optional numeric leaf inside an untrusted `w` block — a
 * position, a scale, or a single rotation/shear w-plane angle. All four kinds
 * share the identical "coerce, reject non-finite, clamp into `[min, max]`"
 * contract (just with different bounds), so {@link decodeTransform}'s `w`
 * handling and {@link decodeWPlanes} both funnel through here.
 *
 * `null` is special-cased to reject rather than falling into the generic
 * finite check: `Number(null)` is `0`, a deceptively finite value that would
 * otherwise silently accept a field a hand-crafted payload explicitly set to
 * `null` instead of omitting. Returns the clamped value, or `null` to tell
 * the caller to reject the whole scene — unambiguous, since a successfully
 * decoded value is always a `number`.
 */
function decodeWField(raw: unknown, min: number, max: number): number | null {
  if (raw === null) return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  return clamp(n, min, max);
}

/**
 * Decode the one SIGNED `w` leaf: `w.scale`, whose sign is a 4D reflection
 * (the editor expresses it as a magnitude slider plus a Mirror W
 * toggle, the 4D counterpart of the 3D scale channel's own treatment).
 * Same coerce/reject contract as {@link decodeWField}, but the clamp applies
 * to the MAGNITUDE with the sign preserved, so a hand-authored negative
 * w.scale survives decode. It has a ceiling ({@link MAX_W_SCALE}) and no
 * floor: 0 is a flat axis the editor can author, as the 3D scales are.
 */
function decodeWScale(raw: unknown): number | null {
  if (raw === null) return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  const magnitude = Math.min(Math.abs(n), MAX_W_SCALE);
  return n < 0 ? -magnitude : magnitude;
}

/**
 * Decode one optional w-plane sub-object — `w.rotation` or `w.shear`, which
 * share the exact `{ xw?, yw?, zw? }` shape (see {@link WExtension}). Must be
 * a non-null object; each of `xw`/`yw`/`zw` is decoded independently via
 * {@link decodeWField} when present (clamped to `[min, max]`), and absent
 * entries stay absent. Returns `null` to reject the whole scene, or the
 * sparse object of whatever entries validated — possibly empty, which
 * {@link decodeTransform} treats as "omit the sub-object", no different from
 * it never having been present at all.
 */
function decodeWPlanes(
  raw: unknown,
  min: number,
  max: number,
): NonNullable<WExtension["rotation"]> | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const planes: NonNullable<WExtension["rotation"]> = {};
  for (const key of ["xw", "yw", "zw"] as const) {
    if (r[key] === undefined) continue;
    const value = decodeWField(r[key], min, max);
    if (value === null) return null;
    planes[key] = value;
  }
  return planes;
}

/**
 * Encode the four channels a `w` block and its post's w-plane block share,
 * dropping zero entries (an explicit scale is always kept: its absence
 * means something different from any value).
 */
function encodeWChannels(
  tw: WPostExtension,
  geometryNumber: (value: number) => number,
): WExtension {
  const w: WExtension = {};
  if (tw.position !== undefined && tw.position !== 0) {
    w.position = geometryNumber(tw.position);
  }
  if (tw.scale !== undefined) w.scale = geometryNumber(tw.scale);
  if (tw.rotation) {
    const { xw, yw, zw } = tw.rotation;
    const rotation: NonNullable<WExtension["rotation"]> = {};
    if (xw !== undefined && xw !== 0) rotation.xw = geometryNumber(xw);
    if (yw !== undefined && yw !== 0) rotation.yw = geometryNumber(yw);
    if (zw !== undefined && zw !== 0) rotation.zw = geometryNumber(zw);
    if (Object.keys(rotation).length > 0) w.rotation = rotation;
  }
  if (tw.shear) {
    const { xw, yw, zw } = tw.shear;
    const shear: NonNullable<WExtension["shear"]> = {};
    if (xw !== undefined && xw !== 0) shear.xw = geometryNumber(xw);
    if (yw !== undefined && yw !== 0) shear.yw = geometryNumber(yw);
    if (zw !== undefined && zw !== 0) shear.zw = geometryNumber(zw);
    if (Object.keys(shear).length > 0) w.shear = shear;
  }
  return w;
}

/**
 * Decode the four channels a `w` block and its post's w-plane block share
 * (position, scale, rotation, shear — see {@link WExtension} and
 * {@link WPostExtension}). `null` rejects the whole scene; absent entries
 * stay absent.
 */
function decodeWChannels(raw: Record<string, unknown>): WExtension | null {
  const wExt: WExtension = {};
  if (raw.position !== undefined) {
    // Unclamped like the 3D position: the slider's ±1.5 is not the domain.
    const position = decodeWField(raw.position, -Infinity, Infinity);
    if (position === null) return null;
    wExt.position = position;
  }
  // scale: absent means DERIVED on the map's own block (see
  // WExtension.scale's doc) and 1 on the post's, so this only
  // fires when the field actually arrived — an explicit value (even one
  // that happens to equal what would have been derived) is preserved. This
  // field is signed (a negative scale is a 4D reflection) and clamped by
  // magnitude, not by range — see decodeWScale.
  if (raw.scale !== undefined) {
    const scale = decodeWScale(raw.scale);
    if (scale === null) return null;
    wExt.scale = scale;
  }
  if (raw.rotation !== undefined) {
    const rotation = decodeWPlanes(raw.rotation, MIN_W_ANGLE, MAX_W_ANGLE);
    if (rotation === null) return null;
    if (Object.keys(rotation).length > 0) wExt.rotation = rotation;
  }
  if (raw.shear !== undefined) {
    const shear = decodeWPlanes(raw.shear, MIN_W_SHEAR, MAX_W_SHEAR);
    if (shear === null) return null;
    if (Object.keys(shear).length > 0) wExt.shear = shear;
  }
  return wExt;
}

/**
 * Decode one untrusted transform's optional `post` (the per-transform
 * POST-AFFINE, `Transform.post`). The wire is the flat 12-number array
 * `[m0..m8, tx, ty, tz]` the encoder writes — `isVec3`'s strict
 * genuine-finite-number rule over all twelve (NO `Number()` coercion, the
 * fold lengths' deviation: a numeric string or boolean is malformed, not a
 * radius a coercion could salvage), so a present-but-invalid post returns
 * `null` and the caller rejects the whole transform. `undefined` in,
 * `undefined` out — absent stays absent.
 */
function decodePostAffine(
  raw: unknown,
): { m: number[]; t: [number, number, number] } | null | undefined {
  if (raw === undefined) return undefined;
  if (
    !Array.isArray(raw) ||
    raw.length !== 12 ||
    !raw.every(
      (n: unknown): n is number => typeof n === "number" && Number.isFinite(n),
    )
  ) {
    return null;
  }
  const m = raw.slice(0, 9);
  const t: [number, number, number] = [raw[9], raw[10], raw[11]];
  return { m, t };
}

/**
 * Validate one untrusted transform into a {@link Transform} with the given `id`,
 * or `null` when anything is malformed so the caller rejects the whole scene.
 * Requires three valid Vec3 fields; `weight` / `shear` / `variations` / `w` are
 * optional and validated exactly as they encode (`w`'s own presence/clamp
 * contract is spelled out inline below, in {@link WExtension}'s terms).
 * `colorIndex` / `colorSpeed` / `finish` are optional too, but — unlike
 * every other field here — a malformed value never rejects the whole scene;
 * see their own block below for why (`finish`'s is {@link decodeFinish}).
 * Shared by the transform list (id = array index) and the final transform
 * (id = 0) so neither can drift — including the `w` (4D lens) support this
 * adds.
 */
function decodeTransform(raw: unknown, id: number): Transform | null {
  if (typeof raw !== "object" || raw === null) return null;
  const tf = raw as Record<string, unknown>;
  if (!isVec3(tf.position) || !isVec3(tf.rotation) || !isVec3(tf.scale))
    return null;
  // Safe: isVec3 verified these are valid Vec3 tuples.
  const decoded: Transform = {
    id,
    position: tf.position,
    rotation: tf.rotation,
    scale: tf.scale,
  };
  // weight: optional. Reject non-finite (malformed), clamp to a positive range
  // otherwise; absent stays undefined ⇒ uniform.
  if (tf.weight !== undefined) {
    const w = Number(tf.weight);
    if (!Number.isFinite(w)) return null;
    decoded.weight = clamp(w, 0.0001, 10000);
  }
  // colorIndex / colorSpeed: optional, [0, 1]. Unlike every other
  // field in this function, a malformed value does NOT reject the whole
  // scene — it just leaves the field absent, exactly as if it had never been
  // supplied. Both are narrowly cosmetic (flame structural coloring only,
  // and only under a gradient palette — see their Transform doc comments in
  // types.ts), the same "never worth losing an otherwise-valid shared link
  // over" spirit as colorGamma/glowBrightness/customPalette elsewhere in
  // this file, just applied per-field here instead of per-block. `null` is
  // special-cased like decodeWField's own guard above: `Number(null)` is
  // `0`, a deceptively finite value that would otherwise silently turn an
  // explicit `null` into a real color slot instead of leaving it absent.
  if (tf.colorIndex !== undefined && tf.colorIndex !== null) {
    const ci = Number(tf.colorIndex);
    if (Number.isFinite(ci)) decoded.colorIndex = clamp(ci, 0, 1);
  }
  if (tf.colorSpeed !== undefined && tf.colorSpeed !== null) {
    const cs = Number(tf.colorSpeed);
    if (Number.isFinite(cs)) decoded.colorSpeed = clamp(cs, 0, 1);
  }
  // opacity: optional, [0, 1], the same quiet per-field fallback — it only
  // weighs the density renders' deposits, never worth losing a link over.
  // An explicit 1 is the absent answer and stays absent.
  if (tf.opacity !== undefined && tf.opacity !== null) {
    const op = Number(tf.opacity);
    if (Number.isFinite(op) && op < 1) decoded.opacity = clamp(op, 0, 1);
  }
  // shear: optional. Present ⇒ must be a valid Vec3; absent stays undefined.
  if (tf.shear !== undefined) {
    if (!isVec3(tf.shear)) return null;
    decoded.shear = tf.shear;
  }
  // variations: optional. Present ⇒ an array (capped) of { type, weight } with a
  // known type and finite weight; weight is clamped, absent stays undefined. Any
  // malformed entry rejects the whole scene.
  if (tf.variations !== undefined) {
    const variations = decodeVariations(tf.variations);
    if (variations === null) return null;
    if (variations.length > 0) decoded.variations = variations;
  }
  // post: optional per-transform POST-AFFINE. Present ⇒ must be the exact
  // 12-number wire shape (see decodePostAffine); a present-but-invalid post
  // REJECTS the whole transform — shear's contract, not colorIndex's quiet
  // fallback: a wrong-shaped post is geometry, and silently rendering a
  // different shape than the authoring document is the one failure this
  // decoder must never cause.
  if (tf.post !== undefined) {
    const post = decodePostAffine(tf.post);
    if (post === null) return null;
    if (post !== undefined) decoded.post = post;
  }
  // chaos: optional graph-directed selection row — quiet whole-row fallback,
  // no coercion, no clamp; see decodeChaosRow.
  if (tf.chaos !== undefined) {
    const chaos = decodeChaosRow(tf.chaos);
    if (chaos !== undefined) decoded.chaos = chaos;
  }
  // emitter: optional condensation shape — quiet whole-field fallback, no
  // coercion, no clamp; see decodeEmitter. Kept wherever it arrives (this
  // decoder is shared with the final transform, where the field is inert —
  // nothing ever builds a sampler for the lens); fidelity over policing.
  if (tf.emitter !== undefined) {
    const emitter = decodeEmitter(tf.emitter);
    if (emitter !== undefined) decoded.emitter = emitter;
  }
  // w: optional 4D extension (see WExtension). Absent ⇒ the decoded transform
  // has no `w` key at all — flat, exactly like a pre-4D link (isFlatTransform
  // agrees: an absent block is always flat). Present ⇒ must be a non-null
  // plain object — beware `typeof null === "object"`, the same explicit check
  // this function's own head uses above — else the whole scene rejects.
  //
  // Each field is validated/clamped independently against the shared
  // MIN_W_*/MAX_W_* range (state.ts — the same constants the upcoming
  // single-editor UI will use for its sliders) and ONLY set when it actually
  // arrived: sparseness is preserved faithfully, so a present-but-exactly-0
  // value is kept rather than treated as absent. It is `encodeTransform`'s
  // isFlatTransform-driven canonicalization that collapses an all-zero block
  // back to fully absent on the NEXT encode — not this decode step, which
  // stays a faithful mirror of whatever arrived. If nothing in the block
  // survives validation (`w: {}`, or every sub-object validates to empty),
  // `w` is omitted from the decoded transform entirely, matching how an
  // all-zero-weight `variations` array decodes to undefined above. Unknown
  // extra keys inside `w` are ignored, exactly like this function already
  // ignores unknown keys on the transform itself.
  if (tf.w !== undefined) {
    if (typeof tf.w !== "object" || tf.w === null) return null;
    const rawW = tf.w as Record<string, unknown>;
    // Named `wExt`, not `w` — this function already uses `w` as the local for
    // the coerced `weight` value a few lines up (a different block scope, so
    // it wouldn't collide, but a distinct name keeps the two unmistakable).
    const wExt = decodeWChannels(rawW);
    if (wExt === null) return null;
    // The post's w-plane block (WExtension.post): the same four channels
    // and domains, one stage later. An empty block is omitted.
    if (rawW.post !== undefined) {
      if (typeof rawW.post !== "object" || rawW.post === null) return null;
      const post = decodeWChannels(rawW.post as Record<string, unknown>);
      if (post === null) return null;
      if (Object.keys(post).length > 0) wExt.post = post;
    }

    if (Object.keys(wExt).length > 0) decoded.w = wExt;
  }
  // finish: optional per-transform surface shading (see SurfaceFinish).
  // QUIET fallback exactly like colorIndex/colorSpeed above — a malformed
  // value never rejects the whole scene, it just leaves the field absent
  // (see decodeFinish).
  if (tf.finish !== undefined) {
    const finish = decodeFinish(tf.finish);
    if (finish !== undefined) decoded.finish = finish;
  }
  if (tf.surfacePattern !== undefined) {
    const pattern = decodeSurfacePattern(tf.surfacePattern);
    if (pattern !== undefined) decoded.surfacePattern = pattern;
  }
  // optics: optional per-transform optical-model selection (see
  // SurfaceOptics). QUIET fallback exactly like finish above — a malformed
  // value never rejects the whole scene, it just leaves the field absent
  // (see decodeSurfaceOptics).
  if (tf.optics !== undefined) {
    const optics = decodeSurfaceOptics(tf.optics);
    if (optics !== undefined) decoded.optics = optics;
  }
  return decoded;
}

/**
 * Validate the untrusted `customPalette` scene field: the one
 * user-authored gradient slot (see `state.ts`'s `AppState.customPalette`).
 * QUIET fallback semantics, like `symmetry`/`glowBrightness` rather than
 * `transforms`'s reject-the-scene rule — a custom gradient is cosmetic, never
 * worth losing an otherwise-valid shared link over. Returns `undefined` for
 * anything malformed (rather than `null`): "absent" and "invalid" collapse to
 * the exact same quiet fallback here, unlike `decodeTransform`, whose `null`
 * distinguishes "reject the scene" from a genuinely absent optional field.
 *
 * The wire form is a discriminated union (see {@link EncodedPaletteWire}):
 * `{ stops: string[] }` for an authored {@link CustomPalette},
 * `{ ramp: string }` for a full-resolution imported {@link RampPalette}.
 * The shapes are tried in that order and an unknown shape drops the whole
 * field; the encoder never writes both keys, and a payload that does is
 * read as the stops form it predates.
 *
 * A hand-crafted stop
 * count outside [{@link MIN_CUSTOM_PALETTE_STOPS}, {@link MAX_CUSTOM_PALETTE_STOPS}]
 * here drops the WHOLE payload — the quiet-fallback contract for a malformed
 * enum-ish field is "drop the field", not "repair it" (see `decodeSymmetry`'s
 * axis or `decodeFlameParams`'s paletteId for the same rule applied to a
 * single value rather than an array). The ramp form validates the same way
 * (see {@link decodeRampPalette}): any failure drops the whole palette, never
 * a truncated version of it.
 *
 * Called before every primary palette selection is decoded in `decodeScene`,
 * so Flame, Solid, Surface, the Points ramp, and the generated Flame background
 * can each tell whether a `"custom"` selection has a payload to back it.
 */
function decodeCustomPalette(
  raw: unknown,
): CustomPalette | RampPalette | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const p = raw as Record<string, unknown>;
  if (Array.isArray(p.stops)) {
    if (
      p.stops.length < MIN_CUSTOM_PALETTE_STOPS ||
      p.stops.length > MAX_CUSTOM_PALETTE_STOPS
    )
      return undefined;

    const stops: RgbStop[] = [];
    for (const entry of p.stops) {
      if (typeof entry !== "string") return undefined;
      const stop = hexToRgb(entry);
      if (stop === null) return undefined;
      stops.push(stop);
    }
    return { stops };
  }
  return decodeRampPalette(p.ramp, p.blend);
}

/**
 * Validate the `{ ramp: string }` wire form (see {@link decodeCustomPalette}
 * for the quiet-fallback contract): ONE concatenated lowercase-hex string,
 * 6 characters per entry in entry order (see {@link encodePaletteWire}'s
 * encoding decision paragraph). STRICT like the stops form's
 * {@link hexToRgb} entries — the string must be present, its length a
 * multiple of 6, the entry count within
 * [2, {@link MAX_RAMP_ENTRIES}] (the shared `.flame` parse cap), and every
 * 6-char chunk must parse as a color — and ANY failure drops the whole
 * palette field rather than keeping a truncated ramp, because a half-decoded
 * gradient is a silently different object, exactly the thing this feature
 * exists to stop rendering.
 */
function decodeRampPalette(
  raw: unknown,
  blend: unknown,
): RampPalette | undefined {
  if (typeof raw !== "string") return undefined;
  // The blend key is absent (classic nearest-entry) or exactly "linear";
  // anything else drops the palette like any other malformed part, rather
  // than rendering the entries under a lookup the author did not choose.
  if (blend !== undefined && blend !== "linear") return undefined;
  if (raw.length === 0 || raw.length % 6 !== 0) return undefined;
  const count = raw.length / 6;
  if (count < MIN_CUSTOM_PALETTE_STOPS || count > MAX_RAMP_ENTRIES)
    return undefined;
  const entries: RgbStop[] = [];
  for (let o = 0; o < raw.length; o += 6) {
    const entry = hexToRgb(`#${raw.slice(o, o + 6)}`);
    if (entry === null) return undefined;
    entries.push(entry);
  }
  return blend === "linear"
    ? { kind: "ramp", entries, blend }
    : { kind: "ramp", entries };
}

/**
 * Validate the untrusted `positionAxisColors` scene field: the
 * position color mode's three axis colors (see `state.ts`'s
 * {@link AppState.positionAxisColors}). QUIET fallback semantics exactly
 * like {@link decodeCustomPalette} — absent, malformed, or any
 * unparseable axis hex collapses the whole field to `undefined` (the
 * legacy XYZ→RGB mapping) rather than rejecting the scene: axis colors
 * are cosmetic, never worth losing an otherwise-valid shared link over.
 */
function decodePositionAxisColors(
  raw: unknown,
): PositionAxisColors | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const p = raw as Record<string, unknown>;
  if (
    typeof p.x !== "string" ||
    typeof p.y !== "string" ||
    typeof p.z !== "string"
  )
    return undefined;
  const x = hexToRgb(p.x);
  const y = hexToRgb(p.y);
  const z = hexToRgb(p.z);
  if (x === null || y === null || z === null) return undefined;
  return { x, y, z };
}

/**
 * Validate the untrusted `background` scene field: which backdrop
 * the scene renders (see `background.ts`). QUIET fallback semantics
 * throughout, like {@link decodeSymmetry} — a backdrop is cosmetic, never
 * worth losing an otherwise-valid shared link over — and this function is
 * also the LEGACY MIGRATION: every document written before the field existed
 * carries no `background` at all, and those documents rendered the haze
 * backdrop exactly when their render style was `"aerial"` (the style used to
 * force it — see scene.ts before the backdrop was persisted). So the
 * fallback for an absent or malformed block is keyed on `legacyAerial` (the
 * already-validated render style), and an aerial link predating the field
 * keeps rendering the haze it always rendered. The same fallback covers an
 * unrecognized mode, so a link from a future build's curated presets
 * degrades to the legacy resolution rather than costing the scene — exactly
 * how builds predating the auto backdrop degrade the now-valid `"auto"`.
 * `"auto"` itself round-trips as the bare mode: the derived colors are never
 * written, so the backdrop keeps tracking palette edits after a link
 * round-trip. `"flame"` follows the same document shape: the generated image,
 * seed, blur and render budget are transient and never enter the scene wire.
 * Its authored flamePaletteId does: absent/unknown quietly means Spectrum,
 * and Custom is honored only when the sibling customPalette decoded, using
 * the same validation rule as the full Flame/Solid palette selects.
 *
 * The custom gradient (`top`/`bottom` hex strings, {@link hexToRgb}-strict
 * like {@link decodePositionAxisColors}) decodes independently of the mode
 * and survives alongside a built-in selection — the authored slot outlives
 * being unselected, exactly like `customPalette`. Both stops must parse or
 * the payload drops whole. A `"custom"` mode with no surviving payload
 * can't be honored and takes the legacy fallback, mirroring the `"custom"`
 * paletteId rule in {@link decodeFlameParams}.
 *
 * `shape` decodes independently of `mode`/`custom` too — it is ORTHOGONAL to
 * the gradient modes and remains a dormant authored slot while Flame is
 * selected, not a fourth thing that can fail alongside them — and falls back
 * QUIETLY to `DEFAULT_BACKGROUND_SHAPE` ("linear") on anything not in
 * {@link VALID_BACKGROUND_SHAPES}: absent (every document predating the shape
 * field), malformed, or a shape id from a future build. Never written when it
 * resolves to the default (see the encoder), so this fallback is also what
 * keeps a linear-only document decoding to exactly the shape it always had.
 */
function decodeBackground(
  raw: unknown,
  legacyAerial: boolean,
  hasCustomPalette: boolean,
): BackgroundParams {
  const fallback: BackgroundMode = legacyAerial ? "haze" : "dark";
  if (typeof raw !== "object" || raw === null) return { mode: fallback };
  const b = raw as Record<string, unknown>;

  let custom: BackgroundGradient | undefined;
  if (typeof b.top === "string" && typeof b.bottom === "string") {
    const top = hexToRgb(b.top);
    const bottom = hexToRgb(b.bottom);
    if (top !== null && bottom !== null) custom = { top, bottom };
  }

  let mode: BackgroundMode =
    typeof b.mode === "string" && VALID_BACKGROUND_MODES.has(b.mode)
      ? (b.mode as BackgroundMode)
      : fallback;
  if (mode === "custom" && custom === undefined) mode = fallback;

  const shape: BackgroundShape =
    typeof b.shape === "string" && VALID_BACKGROUND_SHAPES.has(b.shape)
      ? (b.shape as BackgroundShape)
      : DEFAULT_BACKGROUND_SHAPE;

  const flamePaletteId: PaletteSelection =
    typeof b.flamePaletteId === "string" &&
    (VALID_PALETTE_IDS.has(b.flamePaletteId) ||
      (b.flamePaletteId === CUSTOM_PALETTE_ID && hasCustomPalette))
      ? (b.flamePaletteId as PaletteSelection)
      : DEFAULT_FLAME_PALETTE;

  return {
    mode,
    ...(custom === undefined ? {} : { custom }),
    ...(shape === DEFAULT_BACKGROUND_SHAPE ? {} : { shape }),
    ...(flamePaletteId === DEFAULT_FLAME_PALETTE ? {} : { flamePaletteId }),
  };
}

/**
 * Validate the untrusted `flame` render-settings block: like `finalTransform`,
 * an absent block, or an absent field within a present block, decodes
 * quietly to its default rather than rejecting the scene; but once a field
 * IS present, a malformed value rejects the whole scene, matching
 * `weight`/`shear`/`variations`. Finite values are clamped into range rather
 * than rejected, matching `weight`. `supersample` is additionally rounded to
 * an integer, matching `setFlameSupersample`; the estimator radii/curve are
 * NOT (continuous like gamma/vibrancy, matching their own setters).
 *
 * `paletteId` is the one exception to the reject-on-malformed rule:
 * an unknown OR missing id decodes to {@link DEFAULT_FLAME_PALETTE} rather
 * than rejecting the scene, so a link carrying a palette this build doesn't
 * know keeps the rest of its scene instead of being thrown away over one
 * cosmetic field — the enum equivalent of the finite-but-out-of-range clamp
 * the numeric fields already use.
 *
 * `hasCustomPalette` is the caller's answer to "did a valid
 * `customPalette` payload actually decode alongside this block" (see
 * {@link decodeCustomPalette}, called BEFORE this function in `decodeScene`).
 * {@link CUSTOM_PALETTE_ID} is deliberately absent from `VALID_PALETTE_IDS`
 * (see its own doc), so a `"custom"` id is accepted ONLY when
 * `hasCustomPalette` is true; a `"custom"` selection with no stop data to
 * back it can't be honored, so it takes the exact same quiet
 * {@link DEFAULT_FLAME_PALETTE} fallback an unrecognized id takes, rather
 * than rejecting the scene.
 */
function decodeFlameParams(
  raw: unknown,
  hasCustomPalette: boolean,
): FlameParams | null {
  if (raw === undefined) {
    return {
      exposure: PARAM.flameExposure.default,
      iterations: PARAM.flameIterations.default,
      gamma: PARAM.flameGamma.default,
      vibrancy: PARAM.flameVibrancy.default,
      supersample: PARAM.flameSupersample.default,
      estimatorRadius: PARAM.estimatorRadius.default,
      estimatorMinimumRadius: PARAM.estimatorMinimumRadius.default,
      estimatorCurve: PARAM.estimatorCurve.default,
      paletteId: DEFAULT_FLAME_PALETTE,
    };
  }
  if (typeof raw !== "object" || raw === null) return null;
  const f = raw as Record<string, unknown>;

  const exposure = Number(f.exposure);
  const iterations = Number(f.iterations);
  if (!Number.isFinite(exposure) || !Number.isFinite(iterations)) return null;

  // gamma/vibrancy/supersample/estimatorRadius/estimatorMinimumRadius/
  // estimatorCurve: each optional independently, so an absent field defaults
  // quietly while a present-but-malformed one rejects the whole scene, same
  // as exposure just above — the fields share one block but not one
  // presence rule.
  let gamma = PARAM.flameGamma.default;
  if (f.gamma !== undefined) {
    gamma = Number(f.gamma);
    if (!Number.isFinite(gamma)) return null;
  }
  let vibrancy = PARAM.flameVibrancy.default;
  if (f.vibrancy !== undefined) {
    vibrancy = Number(f.vibrancy);
    if (!Number.isFinite(vibrancy)) return null;
  }
  let supersample = PARAM.flameSupersample.default;
  if (f.supersample !== undefined) {
    supersample = Number(f.supersample);
    if (!Number.isFinite(supersample)) return null;
  }
  let estimatorRadius = PARAM.estimatorRadius.default;
  if (f.estimatorRadius !== undefined) {
    estimatorRadius = Number(f.estimatorRadius);
    if (!Number.isFinite(estimatorRadius)) return null;
  }
  let estimatorMinimumRadius = PARAM.estimatorMinimumRadius.default;
  if (f.estimatorMinimumRadius !== undefined) {
    estimatorMinimumRadius = Number(f.estimatorMinimumRadius);
    if (!Number.isFinite(estimatorMinimumRadius)) return null;
  }
  let estimatorCurve = PARAM.estimatorCurve.default;
  if (f.estimatorCurve !== undefined) {
    estimatorCurve = Number(f.estimatorCurve);
    if (!Number.isFinite(estimatorCurve)) return null;
  }
  // highlightPower: absent stays absent (the classic clip); present but
  // non-finite rejects like every other field; a negative value is flam3's
  // own "off" and reads as absent (resolveHighlightPower).
  let highlightPower: number | undefined;
  if (f.highlightPower !== undefined) {
    const raw = Number(f.highlightPower);
    if (!Number.isFinite(raw)) return null;
    highlightPower = resolveHighlightPower(raw);
  }
  // paletteId: unknown or missing quietly becomes the default (see the doc
  // above) rather than rejecting the scene. "custom" is accepted
  // only alongside a valid decoded customPalette payload.
  const paletteId: PaletteSelection =
    typeof f.paletteId === "string" &&
    (VALID_PALETTE_IDS.has(f.paletteId) ||
      (f.paletteId === CUSTOM_PALETTE_ID && hasCustomPalette))
      ? (f.paletteId as PaletteSelection)
      : DEFAULT_FLAME_PALETTE;

  return {
    exposure: clampToSpec(PARAM.flameExposure, exposure),
    iterations: clampToSpec(PARAM.flameIterations, iterations),
    gamma: clampToSpec(PARAM.flameGamma, gamma),
    vibrancy: clampToSpec(PARAM.flameVibrancy, vibrancy),
    supersample: clampToSpec(PARAM.flameSupersample, supersample),
    estimatorRadius: clampToSpec(PARAM.estimatorRadius, estimatorRadius),
    estimatorMinimumRadius: clampToSpec(
      PARAM.estimatorMinimumRadius,
      estimatorMinimumRadius,
    ),
    estimatorCurve: clampToSpec(PARAM.estimatorCurve, estimatorCurve),
    paletteId,
    ...(highlightPower !== undefined ? { highlightPower } : {}),
  };
}

/**
 * Validate the untrusted `solid` render-settings block, following
 * `decodeFlameParams`' presence rules exactly: an absent block — or an
 * absent field within a present block — decodes quietly to its default,
 * while a present-but-malformed (non-finite) value rejects the whole scene.
 * Finite values are clamped into range; `resolution` is additionally
 * snapped to the voxel step and `iterations` rounded, matching their
 * setters.
 *
 * `paletteId` is the one exception to the reject-on-malformed rule,
 * mirroring `flame.paletteId`: an unknown or missing id decodes to
 * {@link DEFAULT_SOLID_PALETTE} rather than rejecting the scene.
 * `hasCustomPalette` extends that mirror exactly like
 * `decodeFlameParams`'s own parameter: a `"custom"` id is accepted only when
 * a valid `customPalette` payload actually decoded alongside it (see
 * {@link decodeCustomPalette}), otherwise it takes the same quiet fallback
 * an unrecognized id takes.
 */
function decodeSolidParams(
  raw: unknown,
  hasCustomPalette: boolean,
): SolidParams | null {
  const defaults: SolidParams = {
    resolution: PARAM.solidResolution.default,
    iterations: PARAM.solidIterations.default,
    threshold: PARAM.solidThreshold.default,
    lightAzimuth: PARAM.solidLightAzimuth.default,
    lightElevation: PARAM.solidLightElevation.default,
    ambient: PARAM.solidAmbient.default,
    envLight: DEFAULT_SOLID_ENV_LIGHT,
    floorEnabled: DEFAULT_SOLID_FLOOR_ENABLED,
    floorPattern: DEFAULT_SOLID_FLOOR_PATTERN,
    floorTileScale: DEFAULT_SOLID_FLOOR_TILE_SCALE,
    floorEmission: DEFAULT_SOLID_FLOOR_EMISSION,
    paletteId: DEFAULT_SOLID_PALETTE,
  };
  if (raw === undefined) return defaults;
  if (typeof raw !== "object" || raw === null) return null;
  const s = raw as Record<string, unknown>;

  const out = { ...defaults };
  const numeric: Exclude<
    keyof SolidParams,
    | "paletteId"
    | "floorEnabled"
    | "floorPattern"
    | "floorPentagrid"
    | "floorPaletteTie"
  >[] = [
    "resolution",
    "iterations",
    "threshold",
    "lightAzimuth",
    "lightElevation",
    "ambient",
    "envLight",
    "floorTileScale",
    "floorEmission",
  ];
  for (const key of numeric) {
    if (s[key] === undefined) continue;
    const value = Number(s[key]);
    if (!Number.isFinite(value)) return null;
    out[key] = value;
  }

  // paletteId: unknown or missing quietly becomes the default —
  // same quiet-fallback contract as flame.paletteId (see decodeFlameParams).
  // "custom" is accepted only alongside a valid decoded
  // customPalette payload.
  const paletteId: PaletteSelection =
    typeof s.paletteId === "string" &&
    (VALID_PALETTE_IDS.has(s.paletteId) ||
      (s.paletteId === CUSTOM_PALETTE_ID && hasCustomPalette))
      ? (s.paletteId as PaletteSelection)
      : DEFAULT_SOLID_PALETTE;
  const floorPattern: SurfaceFloorPattern =
    typeof s.floorPattern === "string" &&
    (SURFACE_FLOOR_PATTERNS as readonly string[]).includes(s.floorPattern)
      ? (s.floorPattern as SurfaceFloorPattern)
      : DEFAULT_SOLID_FLOOR_PATTERN;

  // The pentagrid floor's sparse authored block: written only when a field
  // decodes, absent = the defaults (the resolver's total resolution).
  const floorPentagrid = decodeFloorPentagrid(s.floorPentagrid);

  return {
    resolution: clampToSpec(PARAM.solidResolution, out.resolution),
    iterations: clampToSpec(PARAM.solidIterations, out.iterations),
    threshold: clampToSpec(PARAM.solidThreshold, out.threshold),
    lightAzimuth: clampToSpec(PARAM.solidLightAzimuth, out.lightAzimuth),
    lightElevation: clampToSpec(PARAM.solidLightElevation, out.lightElevation),
    ambient: clampToSpec(PARAM.solidAmbient, out.ambient),
    envLight: clampToSpec(PARAM.solidEnvLight, out.envLight),
    floorEnabled:
      typeof s.floorEnabled === "boolean"
        ? s.floorEnabled
        : DEFAULT_SOLID_FLOOR_ENABLED,
    floorPattern,
    floorTileScale: clampToSpec(PARAM.solidFloorTileScale, out.floorTileScale),
    floorEmission: clampToSpec(PARAM.solidFloorEmission, out.floorEmission),
    ...(floorPentagrid ? { floorPentagrid } : {}),
    // The scene-palette tie's sparse intent: written only when authored
    // (true), absent = off — a document that never checked the box keeps
    // its short link byte-identical.
    ...(s.floorPaletteTie === true ? { floorPaletteTie: true } : {}),
    paletteId,
  };
}

/** Validate structure without quantizing or normalizing authored world values.
 * Domain resolution belongs to the renderer; a saved rig must retain exactly
 * the finite values its author supplied, including a non-unit disk normal. */
function decodeSurfaceLighting(raw: unknown): SurfaceLighting | null {
  const record = (value: unknown): Record<string, unknown> | null =>
    typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  const finite = (value: unknown): value is number =>
    typeof value === "number" && Number.isFinite(value);
  const vector = (value: unknown): Vec3 | null =>
    Array.isArray(value) && value.length === 3 && value.every(finite)
      ? [value[0], value[1], value[2]]
      : null;
  const value = record(raw);
  if (
    !value ||
    !Array.isArray(value.lights) ||
    value.lights.length > SURFACE_LIGHTING_MAX_LIGHTS
  )
    return null;
  const lights: SurfaceDiskLight[] = [];
  for (const entry of value.lights) {
    const light = record(entry);
    if (!light) return null;
    const position = vector(light.position);
    const normal = vector(light.normal);
    const color = vector(light.color);
    if (
      !position ||
      !normal ||
      !color ||
      !finite(light.radius) ||
      !finite(light.intensity)
    )
      return null;
    lights.push({
      position,
      normal,
      color,
      radius: light.radius,
      intensity: light.intensity,
    });
  }
  const ambient = vector(value.ambient);
  if (!ambient || !finite(value.specular) || !finite(value.roughness))
    return null;
  // A `medium` block is IGNORED rather than rejected. The participating
  // medium was removed on its measured cost, and a link or saved scene
  // written while it existed must still open — with its lights intact and
  // its mist simply gone, which is what the renderer would draw anyway.
  return {
    lights,
    ambient,
    specular: value.specular,
    roughness: value.roughness,
  };
}

/**
 * Validate the untrusted `surface` render-settings block,
 * following `decodeSolidParams`'s presence rules exactly: an absent block —
 * or an absent field within a present block — decodes quietly to its
 * default, while a present-but-malformed (non-finite) value rejects the
 * whole scene. Legacy scalar values are clamped into range; the optional
 * authored lighting block preserves finite values for renderer resolution.
 *
 * `colorSource` is a QUIET-fallback enum, like `symmetry.plane` (see
 * {@link decodeSymmetry}): an unrecognized or missing value decodes to
 * `"transform"` rather than rejecting the scene — a base-color choice is
 * cosmetic, not worth losing an otherwise-valid shared link over.
 *
 * `paletteId` mirrors `flame.paletteId`/`solid.paletteId` exactly:
 * an unknown or missing id decodes to {@link DEFAULT_SOLID_PALETTE} — the
 * surface render's own default, reused from the solid render rather than
 * redeclared, see `state.ts`'s `SurfaceParams` — rather than rejecting the
 * scene. `hasCustomPalette` extends that mirror exactly like the
 * other two blocks' own parameter: a `"custom"` id is accepted only when a
 * valid `customPalette` payload actually decoded alongside it (see
 * {@link decodeCustomPalette}), otherwise it takes the same quiet fallback an
 * unrecognized id takes.
 */
function decodeSurfaceParams(
  raw: unknown,
  hasCustomPalette: boolean,
): SurfaceParams | null {
  const defaults: SurfaceParams = {
    antialiasSamples: DEFAULT_SURFACE_ANTIALIAS_SAMPLES,
    depthOfField: DEFAULT_SURFACE_DEPTH_OF_FIELD,
    lightAzimuth: PARAM.surfaceLightAzimuth.default,
    lightElevation: PARAM.surfaceLightElevation.default,
    ambient: PARAM.surfaceAmbient.default,
    colorSource: "transform",
    paletteId: DEFAULT_SOLID_PALETTE,
    colorSpeed: PARAM.surfaceColorSpeed.default,
    // envLight: absent (every document predating the environment light)
    // decodes to the default, which is the intended on-by-default
    // behaviour — those links render slightly differently now, on purpose.
    envLight: PARAM.surfaceEnvLight.default,
    floorPattern: "solid",
    floorTileScale: PARAM.surfaceFloorTileScale.default,
    floorEmission: PARAM.surfaceFloorEmission.default,
  };
  if (raw === undefined) return defaults;
  if (typeof raw !== "object" || raw === null) return null;
  const s = raw as Record<string, unknown>;

  const out = { ...defaults };
  const numeric: Exclude<
    keyof SurfaceParams,
    | "antialiasSamples"
    | "depthOfField"
    | "colorSource"
    | "paletteId"
    | "floorPattern"
    | "floorPentagrid"
    | "floorPaletteTie"
    | "lighting"
  >[] = [
    "lightAzimuth",
    "lightElevation",
    "ambient",
    "colorSpeed",
    "envLight",
    "floorTileScale",
    "floorEmission",
  ];
  for (const key of numeric) {
    if (s[key] === undefined) continue;
    const value = Number(s[key]);
    if (!Number.isFinite(value)) return null;
    out[key] = value;
  }

  if (s.antialiasSamples !== undefined) {
    const samples = Number(s.antialiasSamples);
    if (!Number.isFinite(samples)) return null;
    out.antialiasSamples = nearestSurfaceAntialiasSamples(samples);
  }

  // colorSource: unknown or missing quietly becomes "transform" —
  // the same quiet-fallback contract as symmetry.plane just below.
  const colorSource: SurfaceColorSource =
    typeof s.colorSource === "string" &&
    VALID_SURFACE_COLOR_SOURCES.has(s.colorSource)
      ? (s.colorSource as SurfaceColorSource)
      : "transform";
  const floorPattern: SurfaceFloorPattern =
    typeof s.floorPattern === "string" &&
    (SURFACE_FLOOR_PATTERNS as readonly string[]).includes(s.floorPattern)
      ? (s.floorPattern as SurfaceFloorPattern)
      : "solid";

  // paletteId: unknown or missing quietly becomes the default —
  // same quiet-fallback contract as flame.paletteId/solid.paletteId (see
  // decodeFlameParams). "custom" is accepted only alongside a valid
  // decoded customPalette payload.
  const paletteId: PaletteSelection =
    typeof s.paletteId === "string" &&
    (VALID_PALETTE_IDS.has(s.paletteId) ||
      (s.paletteId === CUSTOM_PALETTE_ID && hasCustomPalette))
      ? (s.paletteId as PaletteSelection)
      : DEFAULT_SOLID_PALETTE;

  const lighting =
    s.lighting === undefined ? undefined : decodeSurfaceLighting(s.lighting);
  if (lighting === null) return null;

  // The pentagrid floor's sparse authored block: written only when a field
  // decodes, absent = the defaults (the Solid side's discipline).
  const floorPentagrid = decodeFloorPentagrid(s.floorPentagrid);

  return {
    antialiasSamples: out.antialiasSamples,
    depthOfField:
      typeof s.depthOfField === "boolean"
        ? s.depthOfField
        : DEFAULT_SURFACE_DEPTH_OF_FIELD,
    lightAzimuth: clampToSpec(PARAM.surfaceLightAzimuth, out.lightAzimuth),
    lightElevation: clampToSpec(
      PARAM.surfaceLightElevation,
      out.lightElevation,
    ),
    ambient: clampToSpec(PARAM.surfaceAmbient, out.ambient),
    colorSource,
    paletteId,
    colorSpeed: clampToSpec(PARAM.surfaceColorSpeed, out.colorSpeed),
    envLight: clampToSpec(PARAM.surfaceEnvLight, out.envLight),
    floorPattern,
    floorTileScale: clampToSpec(
      PARAM.surfaceFloorTileScale,
      out.floorTileScale,
    ),
    floorEmission: clampToSpec(PARAM.surfaceFloorEmission, out.floorEmission),
    ...(floorPentagrid ? { floorPentagrid } : {}),
    ...(s.floorPaletteTie === true ? { floorPaletteTie: true } : {}),
    ...(lighting === undefined ? {} : { lighting }),
  };
}

/**
 * Validate the untrusted `symmetry` block. Unlike `flame`/`solid`, a
 * malformed field never rejects the whole scene: `order` coerces and clamps
 * (an out-of-range or non-finite request quietly becomes the nearest valid
 * value, the same spirit as `weight`'s clamp) and an unrecognized/missing
 * `plane` quietly becomes `"xz"` (the same quiet-fallback `flame.paletteId`
 * uses for an unknown enum, generalized to this field too) — a kaleidoscope
 * order/plane is cosmetic geometry, not a value worth losing an otherwise-
 * valid shared link over. An absent block, or a block missing a field,
 * defaults quietly to `{ order: 1, plane: "xz" }`; order 1 is the
 * unreplicated system.
 *
 * ## Reading a legacy document
 *
 * The field was `axis: "x" | "y" | "z"` before the 4D kaleidoscope replaced
 * it with `plane`. This decoder is the migration, and it is the ONLY one —
 * nothing downstream ever sees an `axis` again:
 *
 * - a modern `plane` wins whenever it is present and recognized;
 * - otherwise a legacy `axis` maps through {@link LEGACY_AXIS_PLANE}
 *   (`x → yz`, `y → xz`, `z → xy` — the same rotation named the other way,
 *   matrix for matrix, so nothing a legacy document renders moves);
 * - anything else — an unknown plane, an unknown axis, neither field at all
 *   — falls back to `"xz"`, which is exactly what the legacy default axis
 *   `"y"` meant, so the fallback did not change meaning either.
 *
 * `twist` (the second angle of a 4D double rotation) coerces to an
 * integer and clamps into `[0, order)` against the ALREADY-clamped order,
 * defaulting to `0` — a simple rotation, which is what every document
 * written before this field existed decodes to.
 */
function decodeSymmetry(raw: unknown): SymmetryParams {
  if (typeof raw !== "object" || raw === null) {
    return {
      order: PARAM.symmetryOrder.default,
      plane: DEFAULT_SYMMETRY_PLANE,
    };
  }
  const s = raw as Record<string, unknown>;

  let order = PARAM.symmetryOrder.default;
  const rawOrder = Number(s.order);
  if (Number.isFinite(rawOrder)) order = rawOrder;
  order = clampToSpec(PARAM.symmetryOrder, order);

  const plane: SymmetryPlane =
    typeof s.plane === "string" && VALID_SYMMETRY_PLANES.has(s.plane)
      ? (s.plane as SymmetryPlane)
      : typeof s.axis === "string" && s.axis in LEGACY_AXIS_PLANE
        ? LEGACY_AXIS_PLANE[s.axis]
        : DEFAULT_SYMMETRY_PLANE;

  // Copy k's second angle is 2*pi*k*twist/order, so `order` twists is a full
  // turn and the value is only ever meaningful below it; clamped (not
  // reduced) for the same reason `order` is — a nonsense request becomes the
  // nearest sane value rather than costing the scene.
  let twist = PARAM.symmetryTwist.default;
  const rawTwist = Number(s.twist);
  if (Number.isFinite(rawTwist)) twist = rawTwist;
  twist = Math.min(clampToSpec(PARAM.symmetryTwist, twist), order - 1);

  return twist === 0 ? { order, plane } : { order, plane, twist };
}

/**
 * Validate the untrusted `camera` scene field: the orbit-camera
 * pose a save/share/collection document was written with (see
 * {@link CameraPose}). Its validation policy is deliberately DIFFERENT from
 * the core fields above (`transforms`/`colorMode`/`renderStyle`/...): those
 * reject the WHOLE scene on anything malformed, but a camera pose is a view,
 * not structural data — an optional field must never cost the user their
 * scene, and a hash lacking this field (or an undo-history snapshot, which
 * never carries one at all — see {@link SceneSnapshot.camera}'s doc) has to
 * keep decoding. So this returns `undefined` (drop only the camera) rather
 * than `null` (reject the scene) for anything malformed:
 *
 * - not a non-null object;
 * - `target` not exactly 3 finite numbers (via {@link isVec3}), or any
 *   component's absolute value exceeds {@link CAMERA_TARGET_LIMIT};
 * - `radius` / `theta` / `phi` not literally typeof `"number"` and finite —
 *   deliberately NOT the `Number(x)` coercion most other fields in this file
 *   use, so a string like `"7"` is rejected rather than silently accepted.
 *
 * A validated pose clamps `radius` to `orbit.ts`'s [{@link MIN_RADIUS},
 * {@link MAX_RADIUS}] and `phi` to its [{@link MIN_PHI}, {@link MAX_PHI}];
 * `theta` (azimuth) is stored as-is, unbounded, matching `OrbitCamera`'s own
 * contract.
 */
function decodeCameraPose(raw: unknown): CameraPose | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const c = raw as Record<string, unknown>;

  if (!isVec3(c.target)) return undefined;
  if (c.target.some((n) => Math.abs(n) > CAMERA_TARGET_LIMIT)) {
    return undefined;
  }

  const { radius, theta, phi } = c;
  if (typeof radius !== "number" || !Number.isFinite(radius)) return undefined;
  if (typeof theta !== "number" || !Number.isFinite(theta)) return undefined;
  if (typeof phi !== "number" || !Number.isFinite(phi)) return undefined;

  const fov = c.fov;
  if (fov !== undefined && (typeof fov !== "number" || !Number.isFinite(fov))) {
    return undefined;
  }
  const infiniteZoom = c.infiniteZoom;
  if (infiniteZoom !== undefined && typeof infiniteZoom !== "boolean") {
    return undefined;
  }
  const roll = c.roll;
  if (
    roll !== undefined &&
    (typeof roll !== "number" || !Number.isFinite(roll))
  ) {
    return undefined;
  }
  const decodedRoll = roll === undefined ? 0 : normalizeRoll(roll);

  const decodedFov = clampCameraFov(fov ?? DEFAULT_CAMERA_FOV);
  return {
    target: c.target,
    radius: clampRadius(radius),
    theta,
    phi: clampPhi(phi),
    ...(decodedFov !== DEFAULT_CAMERA_FOV ? { fov: decodedFov } : {}),
    ...(infiniteZoom === true || decodedFov < DEFAULT_CAMERA_FOV
      ? { infiniteZoom: true }
      : {}),
    // Absent means upright; a zero roll is never written back.
    ...(decodedRoll !== 0 ? { roll: decodedRoll } : {}),
  };
}

/**
 * Validate the untrusted `fourD` scene field: the 4D view pose a
 * save/share/collection document was written with (see {@link FourDPose}) —
 * the 4D sibling of `camera`/{@link decodeCameraPose} just above, and its
 * validation policy is identical in spirit: a 4D pose is view state, not
 * structural data, so anything malformed drops ONLY the pose — returns
 * `undefined` — rather than rejecting the whole scene (`null`):
 *
 * - not a non-null object;
 * - `p` / `q` not both arrays — once narrowed, they're handed to
 *   `rotor4.ts`'s {@link normalizeRotorPair}, which is the actual trust
 *   boundary: it requires exactly 4 finite `typeof "number"` entries per
 *   half (deliberately NOT the `Number(x)` coercion most other fields in
 *   this file use — the same strictness rationale as `decodeCameraPose`'s
 *   `radius`/`theta`/`phi`) with a norm large enough to normalize, and
 *   returns a fresh unit-normalized pair or `null` — relayed here as
 *   `undefined` without duplicating any of that per-entry logic;
 * - `sliceCenter` not literally typeof `"number"` and finite — same
 *   all-or-nothing stance as `decodeCameraPose`'s scalar fields: the whole
 *   pose drops rather than defaulting just this one field.
 *
 * A validated pose clamps `sliceCenter` to `[-1, 1]` (the slice-position
 * slider's own range — see index.html's `fourDSliceSlider`); `sliceOn` /
 * `sliceRelColor` coerce with `Boolean(...)`, the same contract
 * `showGuides`/`fourDDepthFade` use elsewhere in this file — absent
 * coerces to off.
 *
 * `sliceThickness` is the one field here that DOESN'T follow
 * `sliceCenter`'s all-or-nothing rule, and deliberately so: every document
 * written before that slider existed carries no such key at all, and those
 * poses must keep decoding. So it takes the TOLERANT contract
 * `glowBrightness`/`colorGamma` use — coerce, and fall back to 0 (the
 * zero-thickness cross-section those documents were framed with) for
 * anything absent or non-finite — then clamps to `[0, 0.5]`, the
 * thickness slider's own range (see index.html's
 * `fourDSliceThicknessSlider`).
 */
function decodeFourDPose(raw: unknown): FourDPose | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const f = raw as Record<string, unknown>;

  if (!Array.isArray(f.p) || !Array.isArray(f.q)) return undefined;
  const pair = normalizeRotorPair(f.p, f.q);
  if (pair === null) return undefined;

  const { sliceCenter } = f;
  if (typeof sliceCenter !== "number" || !Number.isFinite(sliceCenter))
    return undefined;

  const rawThickness = Number(f.sliceThickness);
  const sliceThickness = Number.isFinite(rawThickness)
    ? clamp(rawThickness, 0, 0.5)
    : 0;

  // The optional WORLD hyperplane. Its own all-or-nothing rule is narrower
  // than sliceCenter's: a malformed value drops only THIS field, leaving the
  // normalized fallback to frame the scene, because a document predating the
  // field looks exactly like one whose value failed to validate and both must
  // land on the normalized reading. No coercion, matching sliceCenter.
  const { sliceW } = f;
  // The point that plane is measured from, under the same narrow rule: absent
  // or malformed is the 4D origin, what every document meant before it.
  const rawAnchor: unknown[] = Array.isArray(f.sliceAnchor)
    ? f.sliceAnchor
    : [];
  const sliceAnchor = rawAnchor.filter(
    (v): v is number => typeof v === "number" && Number.isFinite(v),
  );
  const anchored = rawAnchor.length === 4 && sliceAnchor.length === 4;
  return {
    pair,
    sliceOn: Boolean(f.sliceOn),
    sliceCenter: clamp(sliceCenter, -1, 1),
    ...(typeof sliceW === "number" && Number.isFinite(sliceW)
      ? { sliceW }
      : {}),
    ...(anchored ? { sliceAnchor: sliceAnchor as Vec4 } : {}),
    sliceThickness,
    sliceRelColor: Boolean(f.sliceRelColor),
  };
}

// ---------------------------------------------------------------------------
// Encode / decode
// ---------------------------------------------------------------------------

/**
 * The compact wire form of one variation entry: `{ type, weight }` plus the
 * fold's three optional lengths and every variation family's optional
 * parameters, each present only when the
 * source field is finite (see `encodeTransform`'s `encodeFoldRadius` and
 * `encodeVariationParam`).
 */
interface EncodedVariation {
  type: VariationType;
  weight: number;
  minRadius?: number;
  fixedRadius?: number;
  boxLimit?: number;
  julianPower?: number;
  julianDist?: number;
  juliascopePower?: number;
  juliascopeDist?: number;
  curlC1?: number;
  curlC2?: number;
  bipolarShift?: number;
  pdjA?: number;
  pdjB?: number;
  pdjC?: number;
  pdjD?: number;
  rectanglesX?: number;
  rectanglesY?: number;
  rings2Val?: number;
  radialBlurAngle?: number;
  perspectiveAngle?: number;
  perspectiveDist?: number;
  superShapeRnd?: number;
  superShapeM?: number;
  superShapeN1?: number;
  superShapeN2?: number;
  superShapeN3?: number;
  superShapeHoles?: number;
  parabolaHeight?: number;
  parabolaWidth?: number;
  waves2ScaleX?: number;
  waves2ScaleY?: number;
  waves2FreqX?: number;
  waves2FreqY?: number;
  disc2Rot?: number;
  disc2Twist?: number;
  flowerPetals?: number;
  flowerHoles?: number;
  blobLow?: number;
  blobHigh?: number;
  blobWaves?: number;
  ngonSides?: number;
  ngonPower?: number;
  ngonCorners?: number;
  ngonCircle?: number;
  fan2X?: number;
  fan2Y?: number;
  pieSlices?: number;
  pieRotation?: number;
  pieThickness?: number;
  conicEccentricity?: number;
  conicHoles?: number;
  splitXSize?: number;
  splitYSize?: number;
  bent2X?: number;
  bent2Y?: number;
  wedgeSphAngle?: number;
  wedgeSphHole?: number;
  wedgeSphCount?: number;
  wedgeSphSwirl?: number;
  cellSize?: number;
  escherBeta?: number;
  modulusX?: number;
  modulusY?: number;
  splitsX?: number;
  splitsY?: number;
  stripesSpace?: number;
  stripesWarp?: number;
  whorlInside?: number;
  whorlOutside?: number;
  fluxSpread?: number;
  cpowR?: number;
  cpowI?: number;
  cpowPower?: number;
  curveXAmp?: number;
  curveYAmp?: number;
  curveXLength?: number;
  curveYLength?: number;
  lazysusanSpace?: number;
  lazysusanTwist?: number;
  lazysusanSpin?: number;
  lazysusanX?: number;
  lazysusanY?: number;
  oscilloscopeSeparation?: number;
  oscilloscopeFrequency?: number;
  oscilloscopeAmplitude?: number;
  oscilloscopeDamping?: number;
  popcorn2X?: number;
  popcorn2Y?: number;
  popcorn2C?: number;
  separationX?: number;
  separationXInside?: number;
  separationY?: number;
  separationYInside?: number;
  wedgeAngle?: number;
  wedgeHole?: number;
  wedgeCount?: number;
  wedgeSwirl?: number;
  wedgeJuliaPower?: number;
  wedgeJuliaDist?: number;
  wedgeJuliaCount?: number;
  wedgeJuliaAngle?: number;
  augerFreq?: number;
  augerWeight?: number;
  augerSym?: number;
  augerScale?: number;
  mobiusReA?: number;
  mobiusImA?: number;
  mobiusReB?: number;
  mobiusImB?: number;
  mobiusReC?: number;
  mobiusImC?: number;
  mobiusReD?: number;
  mobiusImD?: number;
}

/**
 * The compact wire form of one transform: `id` dropped, floats rounded. `w`
 * mirrors {@link WExtension} field-for-field (same optional sub-object
 * shape) — see `encodeTransform`'s canonicalization rule for when it's
 * present at all. `finish` mirrors {@link SurfaceFinish} field-for-field the
 * identical way, but on the fold-length rule instead — see
 * `encodeTransform`'s `encodeFinish`: present only when at least one field
 * survives.
 */
interface EncodedTransform {
  position: number[];
  rotation: number[];
  scale: number[];
  weight?: number;
  colorIndex?: number;
  colorSpeed?: number;
  /** `Transform.opacity`, written only below its absent-default of 1. */
  opacity?: number;
  shear?: number[];
  variations?: EncodedVariation[];
  /** The per-transform POST-AFFINE (`Transform.post`), as one flat
   * 12-number array `[m0..m8, tx, ty, tz]` — the `Affine` shape flattened,
   * matrix entries first, translation last. Written only when present and
   * NOT structurally identity (see {@link isIdentityAffine}), so an
   * unauthored document encodes byte-identically to one predating the
   * field. */
  post?: number[];
  chaos?: number[];
  w?: WExtension;
  finish?: SurfaceFinish;
  surfacePattern?: SurfacePattern;
  optics?: SurfaceOptics;
  emitter?: EncodedShapeSpec;
}

type EncodedShapeTrap = Omit<ShapeTrap, "shape"> & {
  shape: EncodedShapeSpec;
};

/**
 * Encode one of the fold's three lengths for the wire IFF it's
 * present and finite — `encodeTransform`'s counterpart to
 * {@link decodeFoldRadius}: `undefined` in, `undefined` out, so an absent
 * `minRadius`/`fixedRadius`/`boxLimit` writes nothing and a document that
 * never authored these fields encodes byte-identically to one that predates
 * them.
 */
function encodeFoldRadius(
  n: number | undefined,
  geometryNumber: (value: number) => number = round4,
): number | undefined {
  return n !== undefined && Number.isFinite(n) ? geometryNumber(n) : undefined;
}

/**
 * Encode one variation parameter for the
 * wire IFF it's present and finite — the identical shape as
 * {@link encodeFoldRadius} one feature over: `undefined` in, `undefined`
 * out, so an absent julian/juliascope/curl, bipolar, or PDJ field writes
 * nothing and a document that
 * never authored these fields encodes byte-identically to one that predates
 * them.
 */
function encodeVariationParam(
  n: number | undefined,
  geometryNumber: (value: number) => number = round4,
): number | undefined {
  return n !== undefined && Number.isFinite(n) ? geometryNumber(n) : undefined;
}

/**
 * Round one of a finish's six fields for the wire IFF it's present and
 * finite — `encodeFinish`'s counterpart to {@link decodeFinishField}, the
 * identical shape as {@link encodeFoldRadius}: `undefined` in, `undefined`
 * out, so an absent `specular`/`shininess`/`metalness`/`reflect`/`transmit`/
 * `reflectionTint` writes nothing.
 */
function encodeFinishField(n: number | undefined): number | undefined {
  return n !== undefined && Number.isFinite(n) ? round4(n) : undefined;
}

/**
 * Encode a transform's optional `finish` (see `types.ts`'s
 * {@link SurfaceFinish}): each of the six fields written only when present
 * and finite, mirroring {@link encodeFoldRadius}'s per-field omission on
 * `Variation`'s own optional lengths rather than `w`'s single shared
 * predicate — there is no `isFlatTransform`-style test for a finish, so
 * each field stands on its own. Returns `undefined` when nothing survives,
 * so a `finish` whose every field is absent or non-finite encodes with NO
 * `finish` key at all — a document that never meaningfully authored one
 * stays byte-identical to a document that predates the field, exactly like
 * `encodeTransform`'s own `variations` omission just below.
 */
function encodeFinish(
  finish: SurfaceFinish | undefined,
): SurfaceFinish | undefined {
  if (finish === undefined) return undefined;
  const e: SurfaceFinish = {};
  const specular = encodeFinishField(finish.specular);
  if (specular !== undefined) e.specular = specular;
  const shininess = encodeFinishField(finish.shininess);
  if (shininess !== undefined) e.shininess = shininess;
  const metalness = encodeFinishField(finish.metalness);
  if (metalness !== undefined) e.metalness = metalness;
  const reflect = encodeFinishField(finish.reflect);
  if (reflect !== undefined) e.reflect = reflect;
  const transmit = encodeFinishField(finish.transmit);
  if (transmit !== undefined) e.transmit = transmit;
  const reflectionTint = encodeFinishField(finish.reflectionTint);
  if (reflectionTint !== undefined) e.reflectionTint = reflectionTint;
  return Object.keys(e).length > 0 ? e : undefined;
}

/**
 * Encode a transform's optional `optics` (see `types.ts`'s
 * {@link SurfaceOptics}): the model selector always written when the block
 * is present at all, `scale`/`distortion`/`ior` written only when present
 * and finite — the identical per-field omission as {@link encodeFinish},
 * and all three ride the same round4 precision the finish fields do. An
 * absent field writes nothing, so a document that never authored one
 * encodes byte-identically to one that predates it. There is deliberately
 * no "is classic" early return: the model selector has no classic VALUE to
 * compare — its absence IS the classic state, and it is the field's own
 * presence that encodes.
 */
function encodeSurfaceOptics(
  optics: SurfaceOptics | undefined,
): SurfaceOptics | undefined {
  if (optics === undefined) return undefined;
  const e: SurfaceOptics = { model: optics.model };
  const scale = encodeFinishField(optics.scale);
  if (scale !== undefined) e.scale = scale;
  const distortion = encodeFinishField(optics.distortion);
  if (distortion !== undefined) e.distortion = distortion;
  const ior = encodeFinishField(optics.ior);
  if (ior !== undefined) e.ior = ior;
  return e;
}

/** {@link encodeEmitter}'s pose leg: each field written only when present,
 * with the caller's geometry precision (round4 by default; an all-absent
 * pose writes nothing), rebuilt so nothing foreign rides. */
function encodeEmitterPose(
  pose: ShapePose | undefined,
  geometryNumber: (value: number) => number = round4,
): ShapePose | undefined {
  if (pose === undefined) return undefined;
  const encoded: ShapePose = {};
  if (pose.offset !== undefined)
    encoded.offset = encodeGeometryVec3(pose.offset, geometryNumber);
  if (pose.rotate !== undefined)
    encoded.rotate = encodeGeometryVec3(pose.rotate, geometryNumber);
  if (pose.scale !== undefined && Number.isFinite(pose.scale)) {
    encoded.scale = geometryNumber(pose.scale);
  }
  return Object.keys(encoded).length > 0 ? encoded : undefined;
}

/** Compact counterpart to {@link encodeEmitterPose}; pose identity remains
 * absent rather than occupying a trailing tuple slot. */
function encodeCompactShapePose(
  pose: ShapePose | undefined,
  geometryNumber: (value: number) => number = round4,
): EncodedShapePose | undefined {
  const encoded = encodeEmitterPose(pose, geometryNumber);
  if (encoded === undefined) return undefined;
  const compact: EncodedShapePose = {};
  if (encoded.offset !== undefined) compact.o = encoded.offset;
  if (encoded.rotate !== undefined) compact.r = encoded.rotate;
  if (encoded.scale !== undefined) compact.s = encoded.scale;
  return compact;
}

type GearPrimitive = Extract<ShapePart["primitive"], { kind: "gear" }>;

/** Is a gear's sector coupling inside the parameter editor's supported
 * domain before wire quantization? Keep this deliberately narrower than the
 * core resolver: imported out-of-domain numbers are fidelity data and must
 * retain ordinary round4 behavior rather than being repaired by persist. */
function authoredGearFitsSector(gear: GearPrimitive): boolean {
  return (
    Number.isInteger(gear.teeth) &&
    gear.teeth >= 3 &&
    gear.teeth <= 64 &&
    Number.isFinite(gear.radius) &&
    gear.radius > 0 &&
    Number.isFinite(gear.tooth[1]) &&
    gear.tooth[1] > 0 &&
    gear.tooth[1] <= gear.radius * Math.sin(Math.PI / gear.teeth)
  );
}

/** Preserve the gear sector invariant across compact-wire round4. Rounding
 * the body radius down while rounding a boundary tangential half-size up can
 * otherwise turn a valid authored gear into one whose sector fold may
 * overestimate. Only pre-round editor-domain gears receive this conservative
 * floor; already-invalid imported specs keep the codec's no-domain-clamp
 * fidelity rule. */
function compactGearTangential(
  source: GearPrimitive,
  encodedTeeth: number,
  encodedRadius: number,
  encodedTangential: number,
): number {
  if (!authoredGearFitsSector(source)) return encodedTangential;
  const limit = encodedRadius * Math.sin(Math.PI / encodedTeeth);
  if (encodedTangential <= limit) return encodedTangential;
  let safe = Math.floor(limit * 10000) / 10000;
  // Guard the quotient's last binary rounding: the decoded decimal must pass
  // the same direct `<= radius * sin(pi / teeth)` predicate as the editor.
  if (safe > limit) safe = (Math.floor(limit * 10000) - 1) / 10000;
  return safe;
}

/**
 * Encode a transform's optional shape emitter (`types.ts`'s
 * {@link Transform.emitter}): written ONLY when present — an absent field
 * writes nothing, so a document that never authored one encodes
 * byte-identically to one predating the field ({@link encodeFoldRadius}'s
 * rule at spec scale). Parts are REBUILT from exactly the admitted fields
 * (the decoder's own discipline mirrored, so a stray field on a live
 * document object never reaches the wire) with the caller's geometry
 * precision; a spec whose parts are gone (the empty list
 * `transformHasEmitter` already calls absent) writes nothing.
 */
function encodeEmitter(
  spec: ShapeSpec | undefined,
  geometryNumber: (value: number) => number = round4,
): EncodedShapeSpec | undefined {
  if (spec === undefined || spec.parts.length === 0) return undefined;
  // Mesh bytes never ride the v1 wire: the primitive carries only a stable,
  // built-in catalog id. Keep the encoder a trust boundary too (a live
  // object can still arrive through an `as ShapeSpec` cast or foreign app
  // integration) and omit the WHOLE optional shape rather than throw on a
  // future primitive tag or write a link this build cannot resolve.
  if (
    spec.parts.some((part) => {
      const primitive: unknown = part?.primitive;
      if (typeof primitive !== "object" || primitive === null) return true;
      const candidate = primitive as Record<string, unknown>;
      switch (candidate.kind) {
        case "sphere":
        case "box":
        case "torus":
        case "capsule":
        case "gear":
          return false;
        case "mesh":
          return !isMeshAssetId(candidate.meshId);
        default:
          return true;
      }
    })
  ) {
    return undefined;
  }
  const parts = spec.parts.map((part): ShapePart => {
    const prim = part.primitive;
    let primitive: ShapePart["primitive"];
    switch (prim.kind) {
      case "sphere":
        primitive = { kind: "sphere", radius: geometryNumber(prim.radius) };
        break;
      case "box":
        primitive = {
          kind: "box",
          half: encodeGeometryVec3(prim.half, geometryNumber),
        };
        break;
      case "torus":
        primitive = {
          kind: "torus",
          major: geometryNumber(prim.major),
          minor: geometryNumber(prim.minor),
        };
        break;
      case "capsule":
        primitive = {
          kind: "capsule",
          a: encodeGeometryVec3(prim.a, geometryNumber),
          b: encodeGeometryVec3(prim.b, geometryNumber),
          radius: geometryNumber(prim.radius),
        };
        break;
      case "gear":
        primitive = {
          kind: "gear",
          teeth: geometryNumber(prim.teeth),
          radius: geometryNumber(prim.radius),
          tooth: [geometryNumber(prim.tooth[0]), geometryNumber(prim.tooth[1])],
          hole: geometryNumber(prim.hole),
          halfHeight: geometryNumber(prim.halfHeight),
        };
        break;
      case "mesh":
        primitive = { kind: "mesh", meshId: prim.meshId };
        break;
    }
    const encoded: ShapePart = { primitive, combine: part.combine };
    const pose = encodeEmitterPose(part.pose, geometryNumber);
    if (pose !== undefined) encoded.pose = pose;
    return encoded;
  });

  // The custom editor's exact domain gets a compact additive v1 form. Keep
  // meshes and every compound/intersection shape on the legacy object wire so
  // their established representation and full vocabulary remain untouched.
  if (
    parts.length === 1 &&
    parts[0].combine === "union" &&
    parts[0].primitive.kind !== "mesh"
  ) {
    const part = parts[0];
    const pose = encodeCompactShapePose(part.pose, geometryNumber);
    const prim = part.primitive;
    let compact: EncodedSinglePartShape;
    switch (prim.kind) {
      case "sphere":
        compact = ["s", prim.radius];
        break;
      case "box":
        compact = ["b", prim.half[0], prim.half[1], prim.half[2]];
        break;
      case "torus":
        compact = ["t", prim.major, prim.minor];
        break;
      case "capsule":
        compact = [
          "c",
          prim.a[0],
          prim.a[1],
          prim.a[2],
          prim.b[0],
          prim.b[1],
          prim.b[2],
          prim.radius,
        ];
        break;
      case "gear": {
        const source = spec.parts[0].primitive;
        const tangential =
          source.kind === "gear"
            ? compactGearTangential(
                source,
                prim.teeth,
                prim.radius,
                prim.tooth[1],
              )
            : prim.tooth[1];
        compact = [
          "g",
          prim.teeth,
          prim.radius,
          prim.tooth[0],
          tangential,
          prim.hole,
          prim.halfHeight,
        ];
        break;
      }
      case "mesh":
        return { parts };
    }
    if (pose !== undefined) compact.push(pose);
    return compact;
  }
  return { parts };
}

/** Sparse, fidelity-only patterned-albedo encoder. */
function encodeSurfacePattern(
  pattern: SurfacePattern | undefined,
): SurfacePattern | undefined {
  if (
    pattern === undefined ||
    !SURFACE_PATTERN_KINDS.includes(pattern.kind) ||
    !SURFACE_PATTERN_AXES.includes(pattern.axis)
  ) {
    return undefined;
  }
  const encoded: SurfacePattern = {
    kind: pattern.kind,
    axis: pattern.axis,
  };
  const scale = encodeFinishField(pattern.scale);
  if (scale !== undefined) encoded.scale = scale;
  const strength = encodeFinishField(pattern.strength);
  if (strength !== undefined) encoded.strength = strength;
  return encoded;
}

/**
 * Encode one transform's persistent fields, dropping inert data so URLs stay
 * short: `id` (reassigned on decode), a weight of 1, a colorSpeed of
 * {@link DEFAULT_COLOR_SPEED}, an all-zero shear, and zero-weight variations
 * are all omitted. Shared by the transform list and the final transform so
 * their wire forms can't drift.
 *
 * `colorIndex` is the one deliberate exception to the
 * omit-the-default rule: it is written whenever present, regardless of
 * value. Every other optional field here has one fixed default it can
 * compare against (1 for weight, {@link DEFAULT_COLOR_SPEED} for colorSpeed,
 * all-zero for shear); `colorIndex`'s absent-default is not a fixed value
 * but `derivedColorIndex(i, n)` (`chaos-game.ts`) — a function of this map's
 * index `i` AND the system's transform count `n`, neither of which this
 * per-transform function has in hand (it runs once per transform, and is
 * shared with the final transform, which has no index or transform count to
 * speak of at all). With nothing to compare against, there is no default
 * value to omit — an authored `colorIndex` is recorded verbatim, and it is
 * `derivedColorIndex` at the READING end (`prepareChaosGame`) that supplies
 * the fallback for a transform that never set one.
 *
 * `w` (the optional 4D extension — see {@link WExtension}) follows the same
 * "drop the identity" spirit, but keyed on ONE shared predicate rather than a
 * per-field check: {@link isFlatTransform}, the exact test the runtime itself
 * uses to decide whether a system needs the 4D path at all. Omitting `w`
 * whenever the transform is flat means "all-identity ⇒ absent" can never
 * drift from what the app considers flat — a flat system's encoded bytes stay
 * byte-identical to a pre-4D link, canonical down to the byte.
 *
 * For a NON-flat transform, `position` and each rotation/shear w-plane are
 * included only when defined && non-zero — the same omit-the-identity-value
 * convention `weight`/`shear` use above — but `scale` is included whenever
 * DEFINED, regardless of value: its presence is semantic (absent means
 * "derive from the 3D scale at lift time", see `WExtension.scale`'s doc), so
 * an explicitly authored value that happens to equal the derived mean must
 * still survive the round trip rather than silently reverting to "derived".
 *
 * `finish` (see {@link SurfaceFinish}) follows the fold length's PER-FIELD
 * omission instead — see {@link encodeFinish} — because unlike `w` it has no
 * single shared "is this the identity" predicate to key on: each of its five
 * fields is independently classic-or-not, so each is dropped independently.
 *
 * `chaos` is written only when present AND non-trivial at
 * `chaosBaseCount` — `chaos-game.ts`'s `chaosRowIsNonTrivial`, the runtime's
 * own "does this row select any differently than no row" predicate, the
 * exact `isFlatTransform` move applied to selection — so an all-1s (or
 * effectively-all-1s) row encodes as nothing and an unauthored document
 * stays byte-identical to one predating the field. `chaosBaseCount` is the
 * SYSTEM's transform count, which this per-transform function cannot know
 * (the `colorIndex` paragraph's situation, resolved the other way: the
 * caller passes it). The final transform's call site omits it, so a final
 * transform NEVER encodes a row — it sits outside selection entirely
 * (flam3's rule; see `Transform.chaos`).
 */
function encodeTransform(
  t: Transform,
  chaosBaseCount?: number,
  geometryNumber: (value: number) => number = round4,
  colorSpeedDefault: number = DEFAULT_COLOR_SPEED,
): EncodedTransform {
  const e: EncodedTransform = {
    position: t.position.map(geometryNumber),
    rotation: t.rotation.map(geometryNumber),
    scale: t.scale.map(geometryNumber),
  };
  if (t.weight !== undefined && t.weight !== 1)
    e.weight = geometryNumber(t.weight);
  // colorIndex: always written when present — see this function's doc
  // comment for why there is no default value to omit it against.
  if (t.colorIndex !== undefined) e.colorIndex = round4(t.colorIndex);
  // colorSpeed: omitted at its absent-default, mirroring weight's
  // omit-the-default rule above — unlike colorIndex, colorSpeed's
  // absent-default IS one fixed constant, so there IS something to compare
  // against. That constant is DEFAULT_COLOR_SPEED for a base map but 0 for
  // the final lens (`resolveFinalColor`: an absent lens speed is no
  // recolor), so the lens's call passes its own; omitting a lens's 0.5
  // would decode as 0 and silently drop its recolor.
  if (t.colorSpeed !== undefined && t.colorSpeed !== colorSpeedDefault) {
    e.colorSpeed = round4(t.colorSpeed);
  }
  // opacity: omitted at its absent-default of 1 (resolvePlotWeight), so an
  // unauthored document encodes byte-identically to one predating the field.
  if (t.opacity !== undefined && t.opacity !== 1) {
    e.opacity = round4(t.opacity);
  }
  if (t.shear && t.shear.some((v) => v !== 0))
    e.shear = t.shear.map(geometryNumber);
  // The post-affine: written only when present and NOT structurally
  // identity — shear's exact-zero pattern one matrix up (see
  // isIdentityAffine), so an unauthored document encodes byte-identically
  // to one predating the field and an identity post is indistinguishable
  // from an absent one on the wire. Flattened to [m0..m8, tx, ty, tz], with
  // the same precision as the pre-affine geometry.
  if (t.post && !isIdentityAffine(t.post)) {
    e.post = [...t.post.m, ...t.post.t].map(geometryNumber);
  }
  if (t.variations && t.variations.length > 0) {
    const active: EncodedVariation[] = t.variations
      .filter((v) => Number.isFinite(v.weight) && v.weight !== 0)
      .map((v) => {
        const ev: EncodedVariation = {
          type: v.type,
          weight: geometryNumber(v.weight),
        };
        // The fold's three lengths: written ONLY when present and
        // finite, so a document that never authored them encodes
        // byte-identically to one predating the fields entirely — see
        // encodeFoldRadius.
        const minRadius = encodeFoldRadius(v.minRadius, geometryNumber);
        if (minRadius !== undefined) ev.minRadius = minRadius;
        const fixedRadius = encodeFoldRadius(v.fixedRadius, geometryNumber);
        if (fixedRadius !== undefined) ev.fixedRadius = fixedRadius;
        const boxLimit = encodeFoldRadius(v.boxLimit, geometryNumber);
        if (boxLimit !== undefined) ev.boxLimit = boxLimit;
        // Variation parameters use the identical
        // present-and-finite-only rule one feature over — see
        // encodeVariationParam.
        const julianPower = encodeVariationParam(v.julianPower, geometryNumber);
        if (julianPower !== undefined) ev.julianPower = julianPower;
        const julianDist = encodeVariationParam(v.julianDist, geometryNumber);
        if (julianDist !== undefined) ev.julianDist = julianDist;
        const juliascopePower = encodeVariationParam(
          v.juliascopePower,
          geometryNumber,
        );
        if (juliascopePower !== undefined) ev.juliascopePower = juliascopePower;
        const juliascopeDist = encodeVariationParam(
          v.juliascopeDist,
          geometryNumber,
        );
        if (juliascopeDist !== undefined) ev.juliascopeDist = juliascopeDist;
        const curlC1 = encodeVariationParam(v.curlC1, geometryNumber);
        if (curlC1 !== undefined) ev.curlC1 = curlC1;
        const curlC2 = encodeVariationParam(v.curlC2, geometryNumber);
        if (curlC2 !== undefined) ev.curlC2 = curlC2;
        const bipolarShift = encodeVariationParam(
          v.bipolarShift,
          geometryNumber,
        );
        if (bipolarShift !== undefined) ev.bipolarShift = bipolarShift;
        const pdjA = encodeVariationParam(v.pdjA, geometryNumber);
        if (pdjA !== undefined) ev.pdjA = pdjA;
        const pdjB = encodeVariationParam(v.pdjB, geometryNumber);
        if (pdjB !== undefined) ev.pdjB = pdjB;
        const pdjC = encodeVariationParam(v.pdjC, geometryNumber);
        if (pdjC !== undefined) ev.pdjC = pdjC;
        const pdjD = encodeVariationParam(v.pdjD, geometryNumber);
        if (pdjD !== undefined) ev.pdjD = pdjD;
        const rectanglesX = encodeVariationParam(v.rectanglesX, geometryNumber);
        if (rectanglesX !== undefined) ev.rectanglesX = rectanglesX;
        const rectanglesY = encodeVariationParam(v.rectanglesY, geometryNumber);
        if (rectanglesY !== undefined) ev.rectanglesY = rectanglesY;
        const rings2Val = encodeVariationParam(v.rings2Val, geometryNumber);
        if (rings2Val !== undefined) ev.rings2Val = rings2Val;
        const radialBlurAngle = encodeVariationParam(
          v.radialBlurAngle,
          geometryNumber,
        );
        if (radialBlurAngle !== undefined) ev.radialBlurAngle = radialBlurAngle;
        const perspectiveAngle = encodeVariationParam(
          v.perspectiveAngle,
          geometryNumber,
        );
        if (perspectiveAngle !== undefined)
          ev.perspectiveAngle = perspectiveAngle;
        const perspectiveDist = encodeVariationParam(
          v.perspectiveDist,
          geometryNumber,
        );
        if (perspectiveDist !== undefined) ev.perspectiveDist = perspectiveDist;
        const superShapeRnd = encodeVariationParam(
          v.superShapeRnd,
          geometryNumber,
        );
        if (superShapeRnd !== undefined) ev.superShapeRnd = superShapeRnd;
        const superShapeM = encodeVariationParam(v.superShapeM, geometryNumber);
        if (superShapeM !== undefined) ev.superShapeM = superShapeM;
        const superShapeN1 = encodeVariationParam(
          v.superShapeN1,
          geometryNumber,
        );
        if (superShapeN1 !== undefined) ev.superShapeN1 = superShapeN1;
        const superShapeN2 = encodeVariationParam(
          v.superShapeN2,
          geometryNumber,
        );
        if (superShapeN2 !== undefined) ev.superShapeN2 = superShapeN2;
        const superShapeN3 = encodeVariationParam(
          v.superShapeN3,
          geometryNumber,
        );
        if (superShapeN3 !== undefined) ev.superShapeN3 = superShapeN3;
        const superShapeHoles = encodeVariationParam(
          v.superShapeHoles,
          geometryNumber,
        );
        if (superShapeHoles !== undefined) ev.superShapeHoles = superShapeHoles;
        const parabolaHeight = encodeVariationParam(
          v.parabolaHeight,
          geometryNumber,
        );
        if (parabolaHeight !== undefined) ev.parabolaHeight = parabolaHeight;
        const parabolaWidth = encodeVariationParam(
          v.parabolaWidth,
          geometryNumber,
        );
        if (parabolaWidth !== undefined) ev.parabolaWidth = parabolaWidth;
        const waves2ScaleX = encodeVariationParam(
          v.waves2ScaleX,
          geometryNumber,
        );
        if (waves2ScaleX !== undefined) ev.waves2ScaleX = waves2ScaleX;
        const waves2ScaleY = encodeVariationParam(
          v.waves2ScaleY,
          geometryNumber,
        );
        if (waves2ScaleY !== undefined) ev.waves2ScaleY = waves2ScaleY;
        const waves2FreqX = encodeVariationParam(v.waves2FreqX, geometryNumber);
        if (waves2FreqX !== undefined) ev.waves2FreqX = waves2FreqX;
        const waves2FreqY = encodeVariationParam(v.waves2FreqY, geometryNumber);
        if (waves2FreqY !== undefined) ev.waves2FreqY = waves2FreqY;
        const disc2Rot = encodeVariationParam(v.disc2Rot, geometryNumber);
        if (disc2Rot !== undefined) ev.disc2Rot = disc2Rot;
        const disc2Twist = encodeVariationParam(v.disc2Twist, geometryNumber);
        if (disc2Twist !== undefined) ev.disc2Twist = disc2Twist;
        const flowerPetals = encodeVariationParam(
          v.flowerPetals,
          geometryNumber,
        );
        if (flowerPetals !== undefined) ev.flowerPetals = flowerPetals;
        const flowerHoles = encodeVariationParam(v.flowerHoles, geometryNumber);
        if (flowerHoles !== undefined) ev.flowerHoles = flowerHoles;
        const blobLow = encodeVariationParam(v.blobLow, geometryNumber);
        if (blobLow !== undefined) ev.blobLow = blobLow;
        const blobHigh = encodeVariationParam(v.blobHigh, geometryNumber);
        if (blobHigh !== undefined) ev.blobHigh = blobHigh;
        const blobWaves = encodeVariationParam(v.blobWaves, geometryNumber);
        if (blobWaves !== undefined) ev.blobWaves = blobWaves;
        const ngonSides = encodeVariationParam(v.ngonSides, geometryNumber);
        if (ngonSides !== undefined) ev.ngonSides = ngonSides;
        const ngonPower = encodeVariationParam(v.ngonPower, geometryNumber);
        if (ngonPower !== undefined) ev.ngonPower = ngonPower;
        const ngonCorners = encodeVariationParam(v.ngonCorners, geometryNumber);
        if (ngonCorners !== undefined) ev.ngonCorners = ngonCorners;
        const ngonCircle = encodeVariationParam(v.ngonCircle, geometryNumber);
        if (ngonCircle !== undefined) ev.ngonCircle = ngonCircle;
        const fan2X = encodeVariationParam(v.fan2X, geometryNumber);
        if (fan2X !== undefined) ev.fan2X = fan2X;
        const fan2Y = encodeVariationParam(v.fan2Y, geometryNumber);
        if (fan2Y !== undefined) ev.fan2Y = fan2Y;
        const pieSlices = encodeVariationParam(v.pieSlices, geometryNumber);
        if (pieSlices !== undefined) ev.pieSlices = pieSlices;
        const pieRotation = encodeVariationParam(v.pieRotation, geometryNumber);
        if (pieRotation !== undefined) ev.pieRotation = pieRotation;
        const pieThickness = encodeVariationParam(
          v.pieThickness,
          geometryNumber,
        );
        if (pieThickness !== undefined) ev.pieThickness = pieThickness;
        const conicEccentricity = encodeVariationParam(
          v.conicEccentricity,
          geometryNumber,
        );
        if (conicEccentricity !== undefined)
          ev.conicEccentricity = conicEccentricity;
        const conicHoles = encodeVariationParam(v.conicHoles, geometryNumber);
        if (conicHoles !== undefined) ev.conicHoles = conicHoles;
        const splitXSize = encodeVariationParam(v.splitXSize, geometryNumber);
        if (splitXSize !== undefined) ev.splitXSize = splitXSize;
        const splitYSize = encodeVariationParam(v.splitYSize, geometryNumber);
        if (splitYSize !== undefined) ev.splitYSize = splitYSize;
        const bent2X = encodeVariationParam(v.bent2X, geometryNumber);
        if (bent2X !== undefined) ev.bent2X = bent2X;
        const bent2Y = encodeVariationParam(v.bent2Y, geometryNumber);
        if (bent2Y !== undefined) ev.bent2Y = bent2Y;
        const wedgeSphAngle = encodeVariationParam(
          v.wedgeSphAngle,
          geometryNumber,
        );
        if (wedgeSphAngle !== undefined) ev.wedgeSphAngle = wedgeSphAngle;
        const wedgeSphHole = encodeVariationParam(
          v.wedgeSphHole,
          geometryNumber,
        );
        if (wedgeSphHole !== undefined) ev.wedgeSphHole = wedgeSphHole;
        const wedgeSphCount = encodeVariationParam(
          v.wedgeSphCount,
          geometryNumber,
        );
        if (wedgeSphCount !== undefined) ev.wedgeSphCount = wedgeSphCount;
        const wedgeSphSwirl = encodeVariationParam(
          v.wedgeSphSwirl,
          geometryNumber,
        );
        if (wedgeSphSwirl !== undefined) ev.wedgeSphSwirl = wedgeSphSwirl;
        const cellSize = encodeVariationParam(v.cellSize, geometryNumber);
        if (cellSize !== undefined) ev.cellSize = cellSize;
        const escherBeta = encodeVariationParam(v.escherBeta, geometryNumber);
        if (escherBeta !== undefined) ev.escherBeta = escherBeta;
        const modulusX = encodeVariationParam(v.modulusX, geometryNumber);
        if (modulusX !== undefined) ev.modulusX = modulusX;
        const modulusY = encodeVariationParam(v.modulusY, geometryNumber);
        if (modulusY !== undefined) ev.modulusY = modulusY;
        const splitsX = encodeVariationParam(v.splitsX, geometryNumber);
        if (splitsX !== undefined) ev.splitsX = splitsX;
        const splitsY = encodeVariationParam(v.splitsY, geometryNumber);
        if (splitsY !== undefined) ev.splitsY = splitsY;
        const stripesSpace = encodeVariationParam(
          v.stripesSpace,
          geometryNumber,
        );
        if (stripesSpace !== undefined) ev.stripesSpace = stripesSpace;
        const stripesWarp = encodeVariationParam(v.stripesWarp, geometryNumber);
        if (stripesWarp !== undefined) ev.stripesWarp = stripesWarp;
        const whorlInside = encodeVariationParam(v.whorlInside, geometryNumber);
        if (whorlInside !== undefined) ev.whorlInside = whorlInside;
        const whorlOutside = encodeVariationParam(
          v.whorlOutside,
          geometryNumber,
        );
        if (whorlOutside !== undefined) ev.whorlOutside = whorlOutside;
        const fluxSpread = encodeVariationParam(v.fluxSpread, geometryNumber);
        if (fluxSpread !== undefined) ev.fluxSpread = fluxSpread;
        const cpowR = encodeVariationParam(v.cpowR, geometryNumber);
        if (cpowR !== undefined) ev.cpowR = cpowR;
        const cpowI = encodeVariationParam(v.cpowI, geometryNumber);
        if (cpowI !== undefined) ev.cpowI = cpowI;
        const cpowPower = encodeVariationParam(v.cpowPower, geometryNumber);
        if (cpowPower !== undefined) ev.cpowPower = cpowPower;
        const curveXAmp = encodeVariationParam(v.curveXAmp, geometryNumber);
        if (curveXAmp !== undefined) ev.curveXAmp = curveXAmp;
        const curveYAmp = encodeVariationParam(v.curveYAmp, geometryNumber);
        if (curveYAmp !== undefined) ev.curveYAmp = curveYAmp;
        const curveXLength = encodeVariationParam(
          v.curveXLength,
          geometryNumber,
        );
        if (curveXLength !== undefined) ev.curveXLength = curveXLength;
        const curveYLength = encodeVariationParam(
          v.curveYLength,
          geometryNumber,
        );
        if (curveYLength !== undefined) ev.curveYLength = curveYLength;
        const lazysusanSpace = encodeVariationParam(
          v.lazysusanSpace,
          geometryNumber,
        );
        if (lazysusanSpace !== undefined) ev.lazysusanSpace = lazysusanSpace;
        const lazysusanTwist = encodeVariationParam(
          v.lazysusanTwist,
          geometryNumber,
        );
        if (lazysusanTwist !== undefined) ev.lazysusanTwist = lazysusanTwist;
        const lazysusanSpin = encodeVariationParam(
          v.lazysusanSpin,
          geometryNumber,
        );
        if (lazysusanSpin !== undefined) ev.lazysusanSpin = lazysusanSpin;
        const lazysusanX = encodeVariationParam(v.lazysusanX, geometryNumber);
        if (lazysusanX !== undefined) ev.lazysusanX = lazysusanX;
        const lazysusanY = encodeVariationParam(v.lazysusanY, geometryNumber);
        if (lazysusanY !== undefined) ev.lazysusanY = lazysusanY;
        const oscilloscopeSeparation = encodeVariationParam(
          v.oscilloscopeSeparation,
          geometryNumber,
        );
        if (oscilloscopeSeparation !== undefined)
          ev.oscilloscopeSeparation = oscilloscopeSeparation;
        const oscilloscopeFrequency = encodeVariationParam(
          v.oscilloscopeFrequency,
          geometryNumber,
        );
        if (oscilloscopeFrequency !== undefined)
          ev.oscilloscopeFrequency = oscilloscopeFrequency;
        const oscilloscopeAmplitude = encodeVariationParam(
          v.oscilloscopeAmplitude,
          geometryNumber,
        );
        if (oscilloscopeAmplitude !== undefined)
          ev.oscilloscopeAmplitude = oscilloscopeAmplitude;
        const oscilloscopeDamping = encodeVariationParam(
          v.oscilloscopeDamping,
          geometryNumber,
        );
        if (oscilloscopeDamping !== undefined)
          ev.oscilloscopeDamping = oscilloscopeDamping;
        const popcorn2X = encodeVariationParam(v.popcorn2X, geometryNumber);
        if (popcorn2X !== undefined) ev.popcorn2X = popcorn2X;
        const popcorn2Y = encodeVariationParam(v.popcorn2Y, geometryNumber);
        if (popcorn2Y !== undefined) ev.popcorn2Y = popcorn2Y;
        const popcorn2C = encodeVariationParam(v.popcorn2C, geometryNumber);
        if (popcorn2C !== undefined) ev.popcorn2C = popcorn2C;
        const separationX = encodeVariationParam(v.separationX, geometryNumber);
        if (separationX !== undefined) ev.separationX = separationX;
        const separationXInside = encodeVariationParam(
          v.separationXInside,
          geometryNumber,
        );
        if (separationXInside !== undefined)
          ev.separationXInside = separationXInside;
        const separationY = encodeVariationParam(v.separationY, geometryNumber);
        if (separationY !== undefined) ev.separationY = separationY;
        const separationYInside = encodeVariationParam(
          v.separationYInside,
          geometryNumber,
        );
        if (separationYInside !== undefined)
          ev.separationYInside = separationYInside;
        const wedgeAngle = encodeVariationParam(v.wedgeAngle, geometryNumber);
        if (wedgeAngle !== undefined) ev.wedgeAngle = wedgeAngle;
        const wedgeHole = encodeVariationParam(v.wedgeHole, geometryNumber);
        if (wedgeHole !== undefined) ev.wedgeHole = wedgeHole;
        const wedgeCount = encodeVariationParam(v.wedgeCount, geometryNumber);
        if (wedgeCount !== undefined) ev.wedgeCount = wedgeCount;
        const wedgeSwirl = encodeVariationParam(v.wedgeSwirl, geometryNumber);
        if (wedgeSwirl !== undefined) ev.wedgeSwirl = wedgeSwirl;
        const wedgeJuliaPower = encodeVariationParam(
          v.wedgeJuliaPower,
          geometryNumber,
        );
        if (wedgeJuliaPower !== undefined) ev.wedgeJuliaPower = wedgeJuliaPower;
        const wedgeJuliaDist = encodeVariationParam(
          v.wedgeJuliaDist,
          geometryNumber,
        );
        if (wedgeJuliaDist !== undefined) ev.wedgeJuliaDist = wedgeJuliaDist;
        const wedgeJuliaCount = encodeVariationParam(
          v.wedgeJuliaCount,
          geometryNumber,
        );
        if (wedgeJuliaCount !== undefined) ev.wedgeJuliaCount = wedgeJuliaCount;
        const wedgeJuliaAngle = encodeVariationParam(
          v.wedgeJuliaAngle,
          geometryNumber,
        );
        if (wedgeJuliaAngle !== undefined) ev.wedgeJuliaAngle = wedgeJuliaAngle;
        const augerFreq = encodeVariationParam(v.augerFreq, geometryNumber);
        if (augerFreq !== undefined) ev.augerFreq = augerFreq;
        const augerWeight = encodeVariationParam(v.augerWeight, geometryNumber);
        if (augerWeight !== undefined) ev.augerWeight = augerWeight;
        const augerSym = encodeVariationParam(v.augerSym, geometryNumber);
        if (augerSym !== undefined) ev.augerSym = augerSym;
        const augerScale = encodeVariationParam(v.augerScale, geometryNumber);
        if (augerScale !== undefined) ev.augerScale = augerScale;
        const mobiusReA = encodeVariationParam(v.mobiusReA, geometryNumber);
        if (mobiusReA !== undefined) ev.mobiusReA = mobiusReA;
        const mobiusImA = encodeVariationParam(v.mobiusImA, geometryNumber);
        if (mobiusImA !== undefined) ev.mobiusImA = mobiusImA;
        const mobiusReB = encodeVariationParam(v.mobiusReB, geometryNumber);
        if (mobiusReB !== undefined) ev.mobiusReB = mobiusReB;
        const mobiusImB = encodeVariationParam(v.mobiusImB, geometryNumber);
        if (mobiusImB !== undefined) ev.mobiusImB = mobiusImB;
        const mobiusReC = encodeVariationParam(v.mobiusReC, geometryNumber);
        if (mobiusReC !== undefined) ev.mobiusReC = mobiusReC;
        const mobiusImC = encodeVariationParam(v.mobiusImC, geometryNumber);
        if (mobiusImC !== undefined) ev.mobiusImC = mobiusImC;
        const mobiusReD = encodeVariationParam(v.mobiusReD, geometryNumber);
        if (mobiusReD !== undefined) ev.mobiusReD = mobiusReD;
        const mobiusImD = encodeVariationParam(v.mobiusImD, geometryNumber);
        if (mobiusImD !== undefined) ev.mobiusImD = mobiusImD;
        return ev;
      });
    if (active.length > 0) e.variations = active;
  }
  // The chaos row: whole-row presence keyed on non-triviality (see this
  // function's doc); entries round4'd like every other float on the wire.
  if (
    chaosBaseCount !== undefined &&
    chaosRowIsNonTrivial(t.chaos, chaosBaseCount)
  ) {
    // Non-trivial implies present — chaosRowIsNonTrivial is false for an
    // absent row — so t.chaos is an array here.
    e.chaos = (t.chaos as number[]).map(geometryNumber);
  }
  if (t.w) {
    const w = encodeWChannels(t.w, geometryNumber);
    // The post's w-plane block: written only while it is not the identity
    // (wPostIsIdentity), so an untouched block encodes as nothing at all.
    if (t.w.post && !wPostIsIdentity(t.w.post))
      w.post = encodeWChannels(t.w.post, geometryNumber);
    // Written whenever anything survives, NOT only for a non-flat map: an
    // explicit `scale: 0` is flat on its own, yet beside a 4D map it means
    // "collapse w", where an absent scale is derived from the 3D three.
    if (Object.keys(w).length > 0) e.w = w;
  }
  const finish = encodeFinish(t.finish);
  if (finish !== undefined) e.finish = finish;
  const surfacePattern = encodeSurfacePattern(t.surfacePattern);
  if (surfacePattern !== undefined) e.surfacePattern = surfacePattern;
  const optics = encodeSurfaceOptics(t.optics);
  if (optics !== undefined) e.optics = optics;
  const emitter = encodeEmitter(t.emitter, geometryNumber);
  if (emitter !== undefined) e.emitter = emitter;
  return e;
}

/**
 * The wire form of a palette payload slot ({@link SceneSnapshot.customPalette}
 * and {@link SceneSnapshot.balloonCustomPalette}) — a discriminated union on
 * the payload's own shape: an authored {@link CustomPalette} rides as
 * `{ stops: string[] }` (one `#rrggbb` hex string per stop, the file's
 * per-color convention since the slot shipped), an imported
 * {@link RampPalette} rides as `{ ramp: string }` (ONE concatenated
 * lowercase-hex string, 6 characters per entry in entry order), plus
 * `blend: "linear"` only when the ramp carries flam3's linear blend (absent
 * is the classic nearest-entry lookup). The
 * discriminator is the payload shape itself rather than an added `kind` tag,
 * so every existing `{ stops: ... }` document decodes byte-identically.
 */
type EncodedPaletteWire =
  { stops: string[] } | { ramp: string; blend?: "linear" };

/**
 * Encode a palette payload slot for the wire (see {@link EncodedPaletteWire}).
 *
 * WHY ONE CONCATENATED HEX STRING for a ramp, rather than base64-of-bytes:
 * it reuses the file's existing per-color convention — `rgbToHex`'s
 * `Math.round(clamp01(v)·255)` byte rounding and its lowercase 2-digit
 * digits — and validates inline with the existing hex machinery
 * ({@link hexToRgb} on each 6-char chunk), so the decoder needs no second
 * decode path. Base64 would shave ~25% off the wire (a 256-entry ramp is
 * ~1.5KB hex vs ~1KB base64 — noise in a `#v1=` hash that already carries a
 * whole scene) at the cost of a second encoding and a bytes-vs-channels
 * mismatch to keep straight. Byte quantization is LOSSLESS for real flam3
 * palettes: both parse forms (`<palette>` hex and `<color index rgb>`)
 * produce channel/255 values, so nothing rounds on the way out — and an
 * in-memory ramp with non-byte-aligned channels quantizes on encode exactly
 * like every other color in the document (CustomPalette stops are hex
 * strings on this wire today too).
 */
function encodePaletteWire(
  palette: CustomPalette | RampPalette,
): EncodedPaletteWire {
  if ("kind" in palette) {
    const ramp = palette.entries
      .map((stop) => rgbToHex(stop).slice(1))
      .join("");
    // Absent means classic: the blend key is written only for "linear".
    return palette.blend === "linear" ? { ramp, blend: "linear" } : { ramp };
  }
  return { stops: palette.stops.map(rgbToHex) };
}

/**
 * Produce a compact, URL-safe `v1=<base64url>` string for `s`. Floats are
 * rounded to 4 decimal places, except geometry in a scene with a pure swirl
 * final (its radius admission must survive reload) or a finite-solid block
 * (the construction's maps must survive reload: the shipped third-
 * contraction scale is 1/3, which a 4-decimal wire turns into 0.3333 —
 * outside the analyzer's exactness tolerance, so a shared link would refuse
 * the very scene it carries) and the `camera`/`fourD`
 * view framing, which is written at full precision so a reloaded frame
 * reproduces the sender's. Transform ids are omitted
 * and reassigned from the array index on decode.
 */
export function encodeScene(s: SceneSnapshot): string {
  // A swirl lens's admitted radius depends on the final affine AND on the
  // raw ball derived from base maps, fold lengths, emitters and scheduled B.
  // Decimal rounding can push a valid endpoint over the cap after reload.
  // A finite-solid block's admission depends on the maps BEING the shipped
  // construction by value. Keep those existing numeric fields lossless only
  // while the respective block is active; classic scenes and cosmetic
  // fields retain the compact v1 wire. A refused finite block stays
  // lossless too: it is already ineligible, and rounding cannot make it
  // more honest.
  const geometryNumber =
    s.finalTransform && pureSwirlFinal(s.finalTransform)
      ? (value: number): number => value
      : s.finiteSolid
        ? (value: number): number => value
        : round4;
  const payload: {
    transforms: EncodedTransform[];
    finalTransform?: EncodedTransform;
    schedule?: {
      transforms: {
        position: number[];
        rotation: number[];
        scale: number[];
        shear?: number[];
        weight?: number;
      }[];
      depth: number;
    };
    condensationDepthBand?: CondensationDepthBand;
    depthLift?: DepthLift;
    shapeTrap?: EncodedShapeTrap;
    tiling?:
      | {
          group: TilingGroup;
          clip?: EncodedShapeSpec;
        }
      | {
          kind: "lattice";
          cellScale: number;
          clip?: EncodedShapeSpec;
        };
    sphereInversion?: SphereInversionAuthored;
    finiteSolid?: FiniteSolidAuthored;
    glass?: GlassSettings;
    chainTwist?: TwistAuthored;
    mengerTwist?: MengerTwistAuthored;
    sphairahedron?: SphairahedronAuthored;
    numPoints: number;
    pointSize: number;
    colorMode: ColorMode;
    colorGamma: number;
    rampPaletteId: PaletteSelection;
    fourDColor: FourDColorMode;
    fourDDepthFade: boolean;
    renderStyle: RenderStyle;
    showGuides: boolean;
    flame: FlameParams;
    solid: SolidParams;
    surface: Omit<SurfaceParams, "antialiasSamples" | "depthOfField"> & {
      antialiasSamples?: number;
      depthOfField?: true;
    };
    symmetry: SymmetryParams;
    glowBrightness: number;
    balloonEcho: boolean;
    balloonRadius: number;
    balloonPaletteId?: BalloonPaletteSelection;
    balloonCustomPalette?: EncodedPaletteWire;
    balloonTint: string;
    balloonTintStrength: number;
    fogDensity: number;
    fogTint: string;
    fogTintStrength: number;
    groundPlane: boolean;
    background?: {
      mode: BackgroundMode;
      top?: string;
      bottom?: string;
      shape?: BackgroundShape;
      flamePaletteId?: PaletteSelection;
    };
    customPalette?: EncodedPaletteWire;
    positionAxisColors?: { x: string; y: string; z: string };
    camera?: {
      target: number[];
      radius: number;
      theta: number;
      phi: number;
      fov?: number;
      infiniteZoom?: boolean;
      roll?: number;
    };
    fourD?: {
      p: number[];
      q: number[];
      sliceOn: boolean;
      sliceCenter: number;
      sliceW?: number;
      sliceAnchor?: number[];
      sliceThickness: number;
      sliceRelColor: boolean;
    };
  } = {
    // The base count rides along for the chaos row's non-triviality test —
    // see encodeTransform's chaos paragraph. The finalTransform call below
    // deliberately omits it (a lens never carries a row).
    transforms: s.transforms.map((t) =>
      encodeTransform(t, s.transforms.length, geometryNumber),
    ),
    numPoints: s.numPoints,
    pointSize: round4(s.pointSize),
    colorMode: s.colorMode,
    // Always written, like glowBrightness — a small, always-present setting,
    // not a per-transform optional feature like finalTransform/weight/shear.
    colorGamma: round4(s.colorGamma),
    // Always written, like colorGamma above — even while a color
    // mode it doesn't affect is active, where it is inert exactly the way
    // colorGamma is.
    rampPaletteId: s.rampPaletteId,
    // Always written for the same reason — even for a flat system, where it
    // is inert exactly the way colorMode is inert for a non-flat one.
    fourDColor: s.fourDColor,
    // Always written, exactly like fourDColor above.
    fourDDepthFade: s.fourDDepthFade,
    renderStyle: s.renderStyle,
    showGuides: s.showGuides,
    // Always written, like numPoints/pointSize (not conditionally omitted
    // like finalTransform/weight/shear): it is a small, always-present
    // settings block, not a per-transform optional feature.
    flame: {
      exposure: round4(s.flame.exposure),
      iterations: Math.round(s.flame.iterations),
      gamma: round4(s.flame.gamma),
      vibrancy: round4(s.flame.vibrancy),
      supersample: Math.round(s.flame.supersample),
      estimatorRadius: round4(s.flame.estimatorRadius),
      estimatorMinimumRadius: round4(s.flame.estimatorMinimumRadius),
      estimatorCurve: round4(s.flame.estimatorCurve),
      paletteId: s.flame.paletteId,
      // Written only when present (ABSENT MEANS CLASSIC): a document that
      // never imported a highlight_power keeps its link byte-identical.
      ...(s.flame.highlightPower !== undefined
        ? { highlightPower: round4(s.flame.highlightPower) }
        : {}),
    },
    solid: {
      resolution: Math.round(s.solid.resolution),
      iterations: Math.round(s.solid.iterations),
      threshold: round4(s.solid.threshold),
      lightAzimuth: round4(s.solid.lightAzimuth),
      lightElevation: round4(s.solid.lightElevation),
      ambient: round4(s.solid.ambient),
      envLight: round4(s.solid.envLight),
      floorEnabled: s.solid.floorEnabled,
      floorPattern: s.solid.floorPattern,
      floorTileScale: round4(s.solid.floorTileScale),
      floorEmission: round4(s.solid.floorEmission),
      // The pentagrid floor's sparse authored block, written only once a
      // field is authored (the fold-radii rule: absence = the defaults), so
      // a document that never touched the controls keeps its short link
      // byte-identical. Numeric leaves round4 like every other float.
      ...encodeFloorPentagrid(s.solid.floorPentagrid),
      // The scene-palette tie's sparse intent, same rule: written only when
      // authored (true), absent = the neutral floor.
      ...(s.solid.floorPaletteTie ? { floorPaletteTie: true as const } : {}),
      paletteId: s.solid.paletteId,
    },
    surface: {
      // Added after the Surface block shipped: omit the default so pristine
      // and legacy documents keep their byte-identical short links.
      ...(s.surface.antialiasSamples !== DEFAULT_SURFACE_ANTIALIAS_SAMPLES
        ? { antialiasSamples: Math.round(s.surface.antialiasSamples) }
        : {}),
      // Optional and off by default: legacy/default documents keep their
      // compact wire while an enabled treatment round-trips explicitly.
      ...(s.surface.depthOfField ? { depthOfField: true as const } : {}),
      lightAzimuth: round4(s.surface.lightAzimuth),
      lightElevation: round4(s.surface.lightElevation),
      ambient: round4(s.surface.ambient),
      colorSource: s.surface.colorSource,
      paletteId: s.surface.paletteId,
      colorSpeed: round4(s.surface.colorSpeed),
      envLight: round4(s.surface.envLight),
      floorPattern: s.surface.floorPattern,
      floorTileScale: round4(s.surface.floorTileScale),
      floorEmission: round4(s.surface.floorEmission),
      ...encodeFloorPentagrid(s.surface.floorPentagrid),
      ...(s.surface.floorPaletteTie ? { floorPaletteTie: true as const } : {}),
      ...(s.surface.lighting === undefined
        ? {}
        : { lighting: cloneSurfaceLighting(s.surface.lighting) }),
    },
    symmetry: {
      order: Math.round(s.symmetry.order),
      plane: s.symmetry.plane,
      // Written only when nonzero, so an ordinary simple-rotation
      // document's encoded form gains nothing but the renamed field — the
      // same absent-means-identity discipline as finalTransform/weight/shear.
      ...(s.symmetry.twist ? { twist: Math.round(s.symmetry.twist) } : {}),
    },
    // Always written, like symmetry — a small, always-present setting, not a
    // per-transform optional feature like finalTransform/weight/shear.
    glowBrightness: round4(s.glowBrightness),
    // Always written, like glowBrightness just above — NOT
    // conditionally omitted at the pristine default the way `background`
    // is below: there is no document predating the pair whose meaning depends
    // on this field's absence (unlike background's aerial-coupling
    // legacy), so the simpler always-written rule applies and a
    // false/DEFAULT_BALLOON_RADIUS pair costs nothing to carry. The `??`
    // fallbacks only matter for a hand-built SceneSnapshot that skipped
    // toSnapshot (which always supplies both) — see toSnapshot's own note.
    balloonEcho: s.balloonEcho ?? false,
    balloonRadius: round4(s.balloonRadius ?? DEFAULT_BALLOON_RADIUS),
    // Always written, the identical balloonRadius shape just
    // above — the `??` fallbacks only matter for a hand-built SceneSnapshot
    // that skipped toSnapshot. balloonTint is a hex string already (no
    // rounding); balloonTintStrength rounds like every other float in this
    // payload.
    balloonTint: s.balloonTint ?? DEFAULT_BALLOON_TINT,
    balloonTintStrength: round4(
      s.balloonTintStrength ?? DEFAULT_BALLOON_TINT_STRENGTH,
    ),
    // Always written, like balloonRadius just above — the `??`
    // fallback only matters for a hand-built SceneSnapshot that skipped
    // toSnapshot (which always supplies it).
    fogDensity: round4(s.fogDensity ?? DEFAULT_FOG_DENSITY),
    // Always written, the identical fogDensity shape just above —
    // the `??` fallbacks only matter for a hand-built SceneSnapshot that
    // skipped toSnapshot. fogTint is a hex string already (no rounding);
    // fogTintStrength rounds like every other float in this payload.
    fogTint: s.fogTint ?? DEFAULT_FOG_TINT,
    fogTintStrength: round4(s.fogTintStrength ?? DEFAULT_FOG_TINT_STRENGTH),
    // Always written, like fogTintStrength just above — the `??`
    // fallback only matters for a hand-built SceneSnapshot that skipped
    // toSnapshot (which always supplies it). A boolean, so no rounding.
    groundPlane: s.groundPlane ?? false,
  };
  // background: omitted while pristine (`dark`, nothing authored,
  // shape linear, Flame palette Spectrum) so never-touched scenes keep their
  // short URLs AND
  // documents predating the field keep identical encoded bytes — EXCEPT
  // under the aerial render style, where even the pristine default is
  // written out: an absent field is what a legacy document looks like, and
  // the decoder reads legacy-aerial as haze (the backdrop the style used to
  // force), so an aerial scene that means "dark" must say so. The custom
  // gradient is written whenever authored, selected or not — the slot
  // survives like customPalette — as hex strings for URL compactness (see
  // rgbToHex). `shape` is written only when it is NOT the default "linear" —
  // a linear-only document, radial-authored or not, encodes byte-identical
  // to one predating the shape field, the same absent-means-identity
  // discipline as finalTransform/weight/shear. The generated Flame palette
  // follows that same rule: Spectrum is absent, while every non-default
  // authored choice survives even when another background mode is selected.
  if (
    s.background.mode !== "dark" ||
    s.background.custom !== undefined ||
    s.renderStyle === "aerial" ||
    (s.background.shape ?? DEFAULT_BACKGROUND_SHAPE) !==
      DEFAULT_BACKGROUND_SHAPE ||
    (s.background.flamePaletteId ?? DEFAULT_FLAME_PALETTE) !==
      DEFAULT_FLAME_PALETTE
  ) {
    payload.background = {
      mode: s.background.mode,
      ...(s.background.custom
        ? {
            top: rgbToHex(s.background.custom.top),
            bottom: rgbToHex(s.background.custom.bottom),
          }
        : {}),
      ...(s.background.shape && s.background.shape !== DEFAULT_BACKGROUND_SHAPE
        ? { shape: s.background.shape }
        : {}),
      ...(s.background.flamePaletteId &&
      s.background.flamePaletteId !== DEFAULT_FLAME_PALETTE
        ? { flamePaletteId: s.background.flamePaletteId }
        : {}),
    };
  }
  if (s.condensationDepthBand) {
    const band = resolveCondensationDepthBand(s.condensationDepthBand);
    const encodedBand: CondensationDepthBand = {
      ...(band.minDepth > 0 ? { minDepth: band.minDepth } : {}),
      ...(band.maxDepth < Number.MAX_SAFE_INTEGER
        ? { maxDepth: band.maxDepth }
        : {}),
    };
    if (
      encodedBand.minDepth !== undefined ||
      encodedBand.maxDepth !== undefined
    ) {
      payload.condensationDepthBand = encodedBand;
    }
  }
  // The depth lift: written only when it lifts anything, each amount only
  // when nonzero (depth-lift.ts's authorDepthLift — the editor's own rule).
  if (s.depthLift) {
    const lift = resolveDepthLift(s.depthLift);
    const encodedLift = authorDepthLift({
      z: geometryNumber(lift.z),
      w: geometryNumber(lift.w),
      inflateZ: geometryNumber(lift.inflateZ),
      inflateW: geometryNumber(lift.inflateW),
    });
    if (encodedLift) payload.depthLift = encodedLift;
  }
  // Written only when present, so lens-free systems keep their short URLs.
  if (s.finalTransform)
    payload.finalTransform = encodeTransform(
      s.finalTransform,
      undefined,
      geometryNumber,
      resolveFinalColor(null).speed,
    );
  // The scheduled-hybrid block: written only when LIVE (depth >= 1, B
  // non-empty — state.ts's setSchedule invariant, re-checked here so a
  // hand-built snapshot cannot smuggle a dead block onto the wire), through
  // a dedicated AFFINE-ONLY leg rather than encodeTransform: the document
  // rule says B carries nothing else, and a leg that cannot express a
  // variation cannot leak one. Floats round4 like the main list; shear
  // omitted when all-zero and weight when 1, encodeTransform's own
  // omit-the-identity conventions.
  if (
    s.schedule &&
    s.schedule.transforms.length > 0 &&
    Math.floor(s.schedule.depth) >= 1
  ) {
    payload.schedule = {
      transforms: s.schedule.transforms.map((t) => {
        const e: {
          position: number[];
          rotation: number[];
          scale: number[];
          shear?: number[];
          weight?: number;
        } = {
          position: t.position.map(geometryNumber),
          rotation: t.rotation.map(geometryNumber),
          scale: t.scale.map(geometryNumber),
        };
        if (t.shear && t.shear.some((v) => v !== 0))
          e.shear = t.shear.map(geometryNumber);
        if (t.weight !== undefined && t.weight !== 1)
          e.weight = geometryNumber(t.weight);
        return e;
      }),
      depth: Math.floor(s.schedule.depth),
    };
  }
  // The shape-trap color block, written only when its shape survives the
  // spec encoder — the schedule's own discipline one block down: rebuilt
  // from exactly the admitted fields, the shape through the emitter spec's
  // encoder (one spec vocabulary, one codec), every float round4'd, each
  // optional field written only when present.
  if (s.shapeTrap) {
    const shape = encodeEmitter(s.shapeTrap.shape);
    if (shape !== undefined) {
      const trap: EncodedShapeTrap = { shape };
      if (s.shapeTrap.position !== undefined) {
        trap.position = encodeGeometryVec3(s.shapeTrap.position);
      }
      if (s.shapeTrap.rotation !== undefined) {
        trap.rotation = encodeGeometryVec3(s.shapeTrap.rotation);
      }
      if (
        s.shapeTrap.scale !== undefined &&
        Number.isFinite(s.shapeTrap.scale)
      ) {
        trap.scale = round4(s.shapeTrap.scale);
      }
      if (s.shapeTrap.mode === "threshold") trap.mode = "threshold";
      if (
        s.shapeTrap.threshold !== undefined &&
        Number.isFinite(s.shapeTrap.threshold)
      ) {
        trap.threshold = round4(s.shapeTrap.threshold);
      }
      if (s.shapeTrap.fade !== undefined && Number.isFinite(s.shapeTrap.fade)) {
        trap.fade = round4(s.shapeTrap.fade);
      }
      if (s.shapeTrap.geometry === true) {
        const resolved = resolveShapeTrap(s.shapeTrap);
        trap.geometry = true;
        if (resolved.geometryLevelMin !== 0) {
          trap.geometryLevelMin = resolved.geometryLevelMin;
        }
        if (resolved.geometryLevelMax !== SHAPE_TRAP_GEOMETRY_LEVEL_MAX) {
          trap.geometryLevelMax = resolved.geometryLevelMax;
        }
      }
      payload.shapeTrap = trap;
    }
  }
  // The one space-tiling block, written only when present. The finite arm
  // retains its historical `{group,clip?}` bytes. The lattice arm writes its
  // discriminator plus REQUIRED authored cellScale — no implicit default.
  // Both arms share the emitter spec encoder for their optional clip.
  if (s.tiling) {
    const clip =
      s.tiling.clip === undefined ? undefined : encodeEmitter(s.tiling.clip);
    const encoded:
      | { group: TilingGroup; clip?: EncodedShapeSpec }
      | { kind: "lattice"; cellScale: number; clip?: EncodedShapeSpec } =
      isLatticeTilingSpec(s.tiling)
        ? { kind: "lattice", cellScale: s.tiling.cellScale }
        : { group: s.tiling.group };
    if (clip !== undefined) encoded.clip = clip;
    payload.tiling = encoded;
  }
  // The sphere-inversion block, written only when present and VERBATIM:
  // its lengths are never round4'd (a rounded radius fraction or seed size
  // can move a document across a resolver refusal) and a refused block's
  // unknown keys ride along untouched (decodeSphereInversion's contract).
  if (s.sphereInversion !== undefined && s.sphereInversion !== null) {
    payload.sphereInversion = s.sphereInversion;
  }
  // The finite-solid block, written only when present and VERBATIM — same
  // reasoning as the sphere-inversion block above: no rounding, refused
  // blocks' unknown keys ride along untouched (decodeFiniteSolid's
  // contract).
  if (s.finiteSolid !== undefined && s.finiteSolid !== null) {
    payload.finiteSolid = s.finiteSolid;
  }
  const glass = compactGlass(s.glass);
  if (glass) payload.glass = glass;
  // The chain-twist block, written only when present and VERBATIM — the
  // sphere-inversion reasoning again: no rounding, refused blocks' unknown
  // keys ride along untouched (decodeChainTwist's contract).
  if (s.chainTwist !== undefined && s.chainTwist !== null) {
    payload.chainTwist = s.chainTwist;
  }
  // The Menger-carve block, written only when present and VERBATIM — the
  // chain-twist reasoning again (decodeMengerTwist's contract).
  if (s.mengerTwist !== undefined && s.mengerTwist !== null) {
    payload.mengerTwist = s.mengerTwist;
  }
  // The sphairahedron block, written only when present and VERBATIM — the
  // chain-twist reasoning again (decodeSphairahedron's contract).
  if (s.sphairahedron !== undefined && s.sphairahedron !== null) {
    payload.sphairahedron = s.sphairahedron;
  }
  // Written only when present, like finalTransform above — never-authored
  // scenes keep their short URLs. Encoded as hex (per-stop strings for an
  // authored gradient, one concatenated ramp string for an imported one) for
  // URL compactness — see encodePaletteWire for the two forms' rationale.
  if (s.customPalette)
    payload.customPalette = encodePaletteWire(s.customPalette);
  // Inherit is the compact, legacy-preserving default. The independently
  // authored payload is still written whenever valid, even while dormant.
  if (
    (s.balloonPaletteId ?? DEFAULT_BALLOON_PALETTE) !== DEFAULT_BALLOON_PALETTE
  ) {
    payload.balloonPaletteId = s.balloonPaletteId;
  }
  if (s.balloonCustomPalette) {
    payload.balloonCustomPalette = encodePaletteWire(s.balloonCustomPalette);
  }
  // Written only when present, like customPalette above — the legacy
  // identity is expressed by absence (see AppState.positionAxisColors),
  // so never-customized scenes stay byte-identical.
  if (s.positionAxisColors) {
    payload.positionAxisColors = {
      x: rgbToHex(s.positionAxisColors.x),
      y: rgbToHex(s.positionAxisColors.y),
      z: rgbToHex(s.positionAxisColors.z),
    };
  }
  // Written only when present, like finalTransform/customPalette above — an
  // undo-history snapshot (which never carries a camera — see
  // SceneSnapshot.camera's doc) stays byte-identical.
  //
  // Every field is written UNROUNDED, as JSON's shortest round-trip form,
  // like the fourD pose below and unlike the round4 floats elsewhere in this
  // file. A pose rounded here moved the f32 view matrix the frame is traced
  // with, and a 4D preset loaded from the menu then rendered different
  // pixels from its own share link — the two sessions carrying byte-
  // identical documents. The decoder's clamps are idempotent, so
  // decode→encode is a fixed point. Old rounded links still decode.
  if (s.camera) {
    const fov = s.camera.fov ?? DEFAULT_CAMERA_FOV;
    const deep = s.camera.infiniteZoom === true || fov < DEFAULT_CAMERA_FOV;
    const authoredLens = deep || fov !== DEFAULT_CAMERA_FOV;
    payload.camera = {
      target: [...s.camera.target],
      radius: s.camera.radius,
      theta: s.camera.theta,
      phi: s.camera.phi,
      ...(authoredLens
        ? {
            fov,
            ...(deep ? { infiniteZoom: true } : {}),
          }
        : {}),
      // Written only when the view is actually rolled, so every upright
      // document keeps its exact pre-roll bytes.
      ...(s.camera.roll !== undefined && normalizeRoll(s.camera.roll) !== 0
        ? { roll: normalizeRoll(s.camera.roll) }
        : {}),
    };
  }
  // Written only when present, like camera above — an undo-history
  // snapshot (which never carries a 4D pose either — see SceneSnapshot.fourD's
  // doc) stays byte-identical. Wire form flattens the rotor pair to p/q (URL
  // compactness — no nested `pair` object). Quaternion components +
  // sliceCenter/sliceThickness are written UNROUNDED, as JSON's shortest
  // round-trip form, unlike the round4 floats elsewhere in this file: the
  // 4D Surface tracer reads the rotor matrix and the slice's world w0
  // directly, and 4-decimal rounding moved them by up to ~8e-5, enough to
  // change a reloaded 4D frame's pixels (a 3D link reloaded byte-exact).
  // With the decoder's rotor restore copying an already-unit half bit for
  // bit (rotor4.ts's normalizeRotorPair), decode→encode is a fixed point.
  // Old 4-decimal links still decode: their halves are renormalized.
  // sliceThickness is written unconditionally, like the two booleans beside
  // it — its absence is what a document predating the slab looks like, and
  // the decoder already reads that as 0.
  if (s.fourD) {
    payload.fourD = {
      p: [...s.fourD.pair.p],
      q: [...s.fourD.pair.q],
      sliceOn: s.fourD.sliceOn,
      sliceCenter: s.fourD.sliceCenter,
      // The WORLD hyperplane, written only when the pose names one, beside
      // the normalized value rather than instead of it: a document that
      // predates the field keeps decoding, and one that carries it resolves
      // to the same plane whatever cloud the receiver samples. See
      // FourDPose.sliceW.
      ...(s.fourD.sliceW !== undefined && Number.isFinite(s.fourD.sliceW)
        ? { sliceW: s.fourD.sliceW }
        : {}),
      // The point Surface measures that plane from; absent is the origin.
      ...(s.fourD.sliceAnchor?.every(Number.isFinite)
        ? { sliceAnchor: [...s.fourD.sliceAnchor] }
        : {}),
      sliceThickness: s.fourD.sliceThickness,
      sliceRelColor: s.fourD.sliceRelColor,
    };
  }
  return "v1=" + toBase64url(JSON.stringify(payload));
}

/**
 * Decode a raw `v1=<base64url>` string into a SceneSnapshot, or `null` for
 * anything malformed. This is the robustness boundary for untrusted input —
 * it must never throw.
 *
 * Validates strictly: requires the `v1=` prefix; 1..MAX_TRANSFORMS transforms
 * each with valid Vec3 fields; an optional finalTransform validated the same
 * way; exact colorMode / renderStyle matches. Clamps numPoints to
 * [0, {@link MAX_NUM_POINTS}] (the 0 floor is the deliberate data floor,
 * wider than the UI slider — see PARAM.numPoints in state.ts), pointSize to
 * [{@link MIN_POINT_SIZE}, {@link MAX_POINT_SIZE}], flame.exposure to
 * [{@link MIN_FLAME_EXPOSURE},
 * {@link MAX_FLAME_EXPOSURE}], flame.iterations to
 * [{@link MIN_FLAME_ITERATIONS}, {@link MAX_FLAME_ITERATIONS}], flame.gamma to
 * [{@link MIN_FLAME_GAMMA}, {@link MAX_FLAME_GAMMA}], flame.vibrancy to
 * [{@link MIN_FLAME_VIBRANCY}, {@link MAX_FLAME_VIBRANCY}], flame.supersample
 * to [{@link MIN_FLAME_SUPERSAMPLE}, {@link MAX_FLAME_SUPERSAMPLE}],
 * flame.estimatorRadius to [{@link MIN_ESTIMATOR_RADIUS},
 * {@link MAX_ESTIMATOR_RADIUS}], flame.estimatorMinimumRadius to
 * [{@link MIN_ESTIMATOR_MINIMUM_RADIUS}, {@link MAX_ESTIMATOR_MINIMUM_RADIUS}],
 * and flame.estimatorCurve to [{@link MIN_ESTIMATOR_CURVE},
 * {@link MAX_ESTIMATOR_CURVE}]. An unknown/missing flame.paletteId falls back
 * to {@link DEFAULT_FLAME_PALETTE} (see {@link decodeFlameParams});
 * rampPaletteId follows the identical quiet-fallback shape at the
 * top level, falling back to {@link DEFAULT_RAMP_PALETTE} instead. Likewise,
 * symmetry.order clamps to [{@link MIN_SYMMETRY_ORDER},
 * {@link MAX_SYMMETRY_ORDER}] and an
 * unrecognized/missing symmetry.plane falls back to `"xz"` (the plane the
 * legacy default axis `"y"` named), and symmetry.twist clamps into
 * `[0, order)` — none of these ever
 * rejects the scene on malformed input (see {@link decodeSymmetry}). Same
 * spirit for glowBrightness: it clamps to [{@link MIN_GLOW_BRIGHTNESS},
 * {@link MAX_GLOW_BRIGHTNESS}], falling back to
 * {@link DEFAULT_GLOW_BRIGHTNESS} when absent or non-finite rather than
 * rejecting the scene. colorGamma follows the identical contract:
 * clamps to [{@link MIN_COLOR_GAMMA}, {@link MAX_COLOR_GAMMA}], falling back
 * to {@link DEFAULT_COLOR_GAMMA} when absent or non-finite rather than
 * rejecting the scene. fourDColor is enum-shaped like symmetry.plane
 * and shares its quiet fallback: absent or unrecognized values become
 * {@link DEFAULT_FOUR_D_COLOR}, never a rejection. fourDDepthFade
 * follows showGuides's boolean-coercion contract: any truthy value is on,
 * and absent coerces to off — the default.
 *
 * customPalette is the one user-authored gradient slot: optional
 * like finalTransform rather than always-present like flame/solid/symmetry,
 * and never rejects the scene — absent, malformed, or an out-of-range stop
 * count all quietly decode to `undefined` (see {@link decodeCustomPalette}),
 * the same cosmetic-field spirit as glowBrightness/colorGamma. Consequently,
 * all five primary palette selections accept the `"custom"` id only when a
 * valid customPalette payload actually decoded alongside it; a `"custom"`
 * selection with nothing to back it falls back to that consumer's default
 * exactly like any other unrecognized id (see {@link decodeFlameParams},
 * {@link decodeSurfaceParams}, and {@link decodeBackground}).
 *
 * positionAxisColors follows the identical quiet-fallback contract:
 * absent or malformed decodes to `undefined` — the legacy axis mapping —
 * never a rejection.
 *
 * camera is the optional orbit-camera pose (see {@link CameraPose}).
 * Its policy is stricter than customPalette's in one way (no `Number(x)`
 * string coercion — see {@link decodeCameraPose}) but the same in spirit:
 * absent or malformed NEVER rejects the scene, it just decodes to
 * `undefined`, same as customPalette above.
 *
 * fourD is the optional 4D view pose — the tumble rotor plus the
 * soft w-slice window (see {@link FourDPose}), the 4D sibling of `camera`
 * just above. Same policy as `camera`, including its stricter no-coercion
 * stance on the numeric fields (see {@link decodeFourDPose}): absent or
 * malformed never rejects the scene, it just decodes to `undefined`. Its
 * one tolerant field is `sliceThickness`, which defaults to 0
 * rather than dropping the pose — every document written before that
 * slider existed lacks the key entirely.
 *
 * balloonEcho / balloonRadius follow camera/fourD's exact
 * quiet-drop contract — a malformed value (balloonEcho not literally a
 * boolean, balloonRadius not finite) decodes to `undefined` rather than
 * rejecting the scene — with one difference: unlike camera/fourD, both
 * fields DO have a real `AppState` counterpart, so `undefined` here is not
 * the final answer. balloonRadius additionally clamps into
 * {@link PARAM}.balloonRadius's range like any other PARAM-backed numeric
 * field. `fromSnapshot` (not this function) supplies the true defaults —
 * `false` / {@link DEFAULT_BALLOON_RADIUS} — for whichever comes back
 * `undefined`, so a link predating the pair decodes here with both fields
 * absent and still boots with the balloon off, exactly as it always did.
 *
 * balloonTint/balloonTintStrength are `balloonRadius`'s tint-pair
 * siblings, same never-rejects contract: `balloonTintStrength` coerces/
 * clamps into {@link PARAM}.balloonTintStrength's range exactly like
 * `fogTintStrength` clamps into `PARAM.fogTintStrength`; `balloonTint` must
 * be a string matching the `#rrggbb` hex pattern ({@link hexToRgb} is the
 * validator, reused from `fogTint`'s own field below) or it decodes to
 * `undefined`. `fromSnapshot` supplies {@link DEFAULT_BALLOON_TINT} /
 * {@link DEFAULT_BALLOON_TINT_STRENGTH}, so a link predating the tint pair
 * decodes with the pair absent and still boots with the shell untinted,
 * reproducing today's balloon rendering exactly.
 *
 * fogDensity follows the identical quiet-drop/clamp contract as
 * balloonRadius just above: coerce, reject non-finite to `undefined`, clamp
 * a finite value into {@link PARAM}.fogDensity's range, never rejecting the
 * scene. `fromSnapshot` supplies the true default, {@link
 * DEFAULT_FOG_DENSITY}, so a link predating the fog controls decodes here
 * with the field absent and still boots at density 1, reproducing the fixed
 * fog exactly.
 *
 * fogTint/fogTintStrength are `fogDensity`'s atmosphere-pair
 * siblings, same never-rejects contract: `fogTintStrength` coerces/clamps
 * into {@link PARAM}.fogTintStrength's range exactly like `fogDensity`;
 * `fogTint` must be a string matching the `#rrggbb` hex pattern ({@link
 * hexToRgb} is the validator, reused from `background`'s custom stops) or
 * it decodes to `undefined`. `fromSnapshot` supplies {@link DEFAULT_FOG_TINT}
 * / {@link DEFAULT_FOG_TINT_STRENGTH}, so a link predating the fog controls
 * decodes with the pair absent and still boots untinted, reproducing today's
 * fog exactly.
 *
 * groundPlane follows `balloonEcho`'s exact quiet-drop contract:
 * it requires a REAL boolean (no `Boolean(x)` coercion — a stray truthy
 * value must not silently turn the floor on), and a malformed or absent
 * value decodes to `undefined` rather than rejecting the scene.
 * `fromSnapshot` supplies the true default, `false`, so a link predating
 * the ground plane decodes here with the field absent and still boots with
 * the floor off, exactly as it always rendered.
 */
export function decodeScene(raw: string): SceneSnapshot | null {
  if (!raw.startsWith("v1=")) return null;

  try {
    const parsed: unknown = JSON.parse(fromBase64url(raw.slice(3)));
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
      return null;

    const o = parsed as Record<string, unknown>;

    // Transforms: 1..MAX_TRANSFORMS entries, each with three Vec3 fields. ----
    const rawTransforms: unknown = o.transforms;
    if (!Array.isArray(rawTransforms)) return null;
    if (rawTransforms.length < 1 || rawTransforms.length > MAX_TRANSFORMS)
      return null;

    const transforms: Transform[] = [];
    for (let i = 0; i < rawTransforms.length; i++) {
      const decoded = decodeTransform(rawTransforms[i], i);
      if (decoded === null) return null;
      transforms.push(decoded);
    }

    // finalTransform: optional. Present ⇒ must validate like any transform (its
    // id is irrelevant, so 0); a malformed lens rejects the whole scene, exactly
    // as a malformed transform does. Absent/null stays undefined ⇒ no lens.
    let finalTransform: Transform | undefined;
    if (o.finalTransform !== undefined && o.finalTransform !== null) {
      const decoded = decodeTransform(o.finalTransform, 0);
      if (decoded === null) return null;
      finalTransform = decoded;
    }

    // schedule: optional scheduled-hybrid block — quiet whole-block
    // fallback through its dedicated affine-only leg, never rejecting the
    // scene; see decodeSchedule.
    const schedule = decodeSchedule(o.schedule);

    const condensationDepthBand = decodeCondensationDepthBand(
      o.condensationDepthBand,
    );

    // depthLift: optional — quiet whole-block fallback; see decodeDepthLift.
    const depthLift = decodeDepthLift(o.depthLift);

    // shapeTrap: optional shape-trap color block — quiet whole-block
    // fallback, never rejecting the scene; see decodeShapeTrap.
    const shapeTrap = decodeShapeTrap(o.shapeTrap);

    // tiling: optional space-tiling block — quiet whole-block fallback,
    // never rejecting the scene; see decodeTiling.
    const tiling = decodeTiling(o.tiling);

    // sphereInversion: optional block — any plain JSON object is kept
    // verbatim, refused or not; see decodeSphereInversion.
    const sphereInversion = decodeSphereInversion(o.sphereInversion);

    // finiteSolid: optional block — same verbatim discipline; see
    // decodeFiniteSolid.
    const finiteSolid = decodeFiniteSolid(o.finiteSolid);
    const glass = compactGlass(o.glass);

    // chainTwist: optional block — same verbatim discipline; see
    // decodeChainTwist.
    const chainTwist = decodeChainTwist(o.chainTwist);

    // mengerTwist: optional block — same verbatim discipline; see
    // decodeMengerTwist.
    const mengerTwist = decodeMengerTwist(o.mengerTwist);

    // sphairahedron: optional block — same verbatim discipline; see
    // decodeSphairahedron.
    const sphairahedron = decodeSphairahedron(o.sphairahedron);

    // colorMode / renderStyle: exact known-string matches only. ---------------
    const { colorMode, renderStyle } = o;
    if (typeof colorMode !== "string" || !VALID_COLOR_MODES.has(colorMode))
      return null;
    if (
      typeof renderStyle !== "string" ||
      !VALID_RENDER_STYLES.has(renderStyle)
    )
      return null;

    // numPoints: coerce, reject non-finite, clamp into PARAM.numPoints —
    // whose floor is 0 (a shared link may carry an empty-to-huge cloud),
    // deliberately BELOW the UI slider's own MIN_NUM_POINTS (1000) floor, so a
    // crafted sub-1000 count survives decode the way an off-detent iteration
    // count does. See PARAM.numPoints's doc in state.ts. -----------------------
    const rawNumPoints = Number(o.numPoints);
    if (!Number.isFinite(rawNumPoints)) return null;
    const numPoints = clampToSpec(PARAM.numPoints, rawNumPoints);

    // pointSize: coerce, reject non-finite, clamp into PARAM.pointSize
    // ([MIN_POINT_SIZE, MAX_POINT_SIZE]). ------------------------------------
    const rawPointSize = Number(o.pointSize);
    if (!Number.isFinite(rawPointSize)) return null;
    const pointSize = clampToSpec(PARAM.pointSize, rawPointSize);

    // customPalette: decoded BEFORE every primary palette selection so each
    // one's logic can tell whether a "custom" selection actually has a
    // payload to back it. Never rejects the scene — see decodeCustomPalette.
    const customPalette = decodeCustomPalette(o.customPalette);

    // Balloon Custom is an independent authored slot. Decode it regardless of
    // the active selection so valid dormant stops survive a compact round trip.
    const balloonCustomPalette = decodeCustomPalette(o.balloonCustomPalette);
    const balloonPaletteId: BalloonPaletteSelection =
      typeof o.balloonPaletteId === "string" &&
      VALID_BALLOON_PALETTE_IDS.has(o.balloonPaletteId) &&
      (o.balloonPaletteId !== CUSTOM_PALETTE_ID ||
        balloonCustomPalette !== undefined)
        ? (o.balloonPaletteId as BalloonPaletteSelection)
        : BALLOON_PALETTE_INHERIT;

    // positionAxisColors: the position color mode's custom axis
    // colors. Never rejects the scene — see decodePositionAxisColors.
    const positionAxisColors = decodePositionAxisColors(o.positionAxisColors);

    // flame/solid/surface: an absent block defaults quietly;
    // present-but-malformed rejects the whole scene. A "custom" paletteId is
    // honored only when customPalette (above) actually decoded.
    const flame = decodeFlameParams(o.flame, customPalette !== undefined);
    if (flame === null) return null;
    const solid = decodeSolidParams(o.solid, customPalette !== undefined);
    if (solid === null) return null;
    const surface = decodeSurfaceParams(o.surface, customPalette !== undefined);
    if (surface === null) return null;

    // symmetry: never rejects — a missing block or malformed field quietly
    // falls back to its default. See decodeSymmetry.
    const symmetry = decodeSymmetry(o.symmetry);

    // glowBrightness: manual override on top of the glow render's
    // density-adaptive auto-exposure (see exposure.ts's glowExposure). Like
    // symmetry.order, an absent or non-finite value falls back to the
    // neutral default (1) rather than rejecting the scene — a brightness
    // override is a cosmetic tweak, not structural data worth losing an
    // otherwise-valid shared link over. A finite-but-out-of-range value
    // clamps instead.
    let glowBrightness = PARAM.glowBrightness.default;
    const rawGlowBrightness = Number(o.glowBrightness);
    if (Number.isFinite(rawGlowBrightness)) glowBrightness = rawGlowBrightness;
    glowBrightness = clampToSpec(PARAM.glowBrightness, glowBrightness);

    // colorGamma: color-contrast exponent for the height/radius/
    // position color modes (see color.ts's colorModeUsesGamma). Same
    // never-rejects contract as glowBrightness just above — a contrast tweak
    // is cosmetic, not worth losing a shared link over.
    let colorGamma = PARAM.colorGamma.default;
    const rawColorGamma = Number(o.colorGamma);
    if (Number.isFinite(rawColorGamma)) colorGamma = rawColorGamma;
    colorGamma = clampToSpec(PARAM.colorGamma, colorGamma);

    // fourDColor: how the 4D projection colors points. Same quiet-
    // fallback contract as symmetry.plane / flame.paletteId, NOT colorMode's
    // strict reject: an absent or unrecognized value falls back to the
    // default blue/orange ramp — a 4D palette choice is cosmetic, not worth
    // losing an otherwise-valid shared link over.
    const fourDColor: FourDColorMode =
      typeof o.fourDColor === "string" &&
      VALID_FOUR_D_COLOR_MODES.has(o.fourDColor)
        ? (o.fourDColor as FourDColorMode)
        : DEFAULT_FOUR_D_COLOR;

    // rampPaletteId: the height/radius ramps' gradient palette. The
    // same quiet-fallback shape as flame.paletteId / solid.paletteId (see
    // decodeFlameParams): absent or unknown falls back to "legacy" — the
    // built-in ramps — and "custom" is honored only alongside the valid
    // decoded customPalette payload above.
    const rampPaletteId: PaletteSelection =
      typeof o.rampPaletteId === "string" &&
      (VALID_PALETTE_IDS.has(o.rampPaletteId) ||
        (o.rampPaletteId === CUSTOM_PALETTE_ID && customPalette !== undefined))
        ? (o.rampPaletteId as PaletteSelection)
        : DEFAULT_RAMP_PALETTE;

    // background: never rejects — absent, malformed, or unknown
    // falls back to the LEGACY resolution (haze under the aerial style, dark
    // otherwise), which is also the legacy migration. Safe to key on
    // renderStyle here: it was strictly validated above. See
    // decodeBackground.
    const background = decodeBackground(
      o.background,
      renderStyle === "aerial",
      customPalette !== undefined,
    );

    // camera: the optional orbit-camera pose. Never rejects the
    // scene — a malformed or absent value quietly decodes to undefined,
    // exactly like customPalette above. See decodeCameraPose.
    const camera = decodeCameraPose(o.camera);

    // fourD: the optional 4D view pose (tumble rotor + soft
    // w-slice). Never rejects the scene — a malformed or absent value
    // quietly decodes to undefined, exactly like camera above. See
    // decodeFourDPose.
    const fourD = decodeFourDPose(o.fourD);

    // balloonEcho / balloonRadius: the balloon pair, persisted
    // by the balloon's own "mode persists" rule. Same quiet-fallback
    // policy as camera/fourD just above — malformed or absent drops ONLY
    // the field to undefined, never the whole scene — but no sub-object to
    // open, so no dedicated decodeX helper: balloonEcho requires a REAL
    // boolean (camera/fourD's no-coercion stance, not showGuides-style
    // Boolean(x) truthiness — a stray truthy value must not silently turn
    // the balloon on), and balloonRadius coerces and clamps like every
    // other PARAM-backed numeric field (numPoints/pointSize above), never
    // rejecting the scene the way a transform field would. Neither
    // supplies its own true default here — false / DEFAULT_BALLOON_RADIUS
    // is fromSnapshot's job (see its own doc) — so both stay undefined
    // when absent or malformed, exactly like camera/fourD.
    const balloonEcho: boolean | undefined =
      typeof o.balloonEcho === "boolean" ? o.balloonEcho : undefined;
    const rawBalloonRadius = Number(o.balloonRadius);
    const balloonRadius: number | undefined = Number.isFinite(rawBalloonRadius)
      ? clampToSpec(PARAM.balloonRadius, rawBalloonRadius)
      : undefined;

    // balloonTint: a #rrggbb string. Validated with hexToRgb, the
    // same strict validator fogTint uses below — but only its "did this
    // parse" verdict matters here: like fogTint, AppState stores the hex
    // STRING itself (not an RgbStop), so the parsed triple is discarded and
    // the original string survives. Absent or malformed decodes to
    // undefined, never rejecting the scene; fromSnapshot supplies
    // DEFAULT_BALLOON_TINT.
    const balloonTint: string | undefined =
      typeof o.balloonTint === "string" && hexToRgb(o.balloonTint) !== null
        ? o.balloonTint
        : undefined;

    // balloonTintStrength: same coerce/clamp/never-reject
    // contract as balloonRadius just above. fromSnapshot supplies
    // DEFAULT_BALLOON_TINT_STRENGTH when this comes back undefined.
    const rawBalloonTintStrength = Number(o.balloonTintStrength);
    const balloonTintStrength: number | undefined = Number.isFinite(
      rawBalloonTintStrength,
    )
      ? clampToSpec(PARAM.balloonTintStrength, rawBalloonTintStrength)
      : undefined;

    // fogDensity: same coerce/clamp/never-reject contract as
    // balloonRadius just above. fromSnapshot supplies DEFAULT_FOG_DENSITY
    // when this comes back undefined.
    const rawFogDensity = Number(o.fogDensity);
    const fogDensity: number | undefined = Number.isFinite(rawFogDensity)
      ? clampToSpec(PARAM.fogDensity, rawFogDensity)
      : undefined;

    // fogTint: a #rrggbb string. Validated with hexToRgb, the
    // same strict validator background's custom stops use — but only its
    // "did this parse" verdict matters here: unlike background/
    // customPalette/positionAxisColors, AppState stores the hex STRING
    // itself (not an RgbStop), so the parsed triple is discarded and the
    // original string survives. Absent or malformed decodes to undefined,
    // never rejecting the scene; fromSnapshot supplies DEFAULT_FOG_TINT.
    const fogTint: string | undefined =
      typeof o.fogTint === "string" && hexToRgb(o.fogTint) !== null
        ? o.fogTint
        : undefined;

    // fogTintStrength: same coerce/clamp/never-reject contract as
    // fogDensity just above. fromSnapshot supplies
    // DEFAULT_FOG_TINT_STRENGTH when this comes back undefined.
    const rawFogTintStrength = Number(o.fogTintStrength);
    const fogTintStrength: number | undefined = Number.isFinite(
      rawFogTintStrength,
    )
      ? clampToSpec(PARAM.fogTintStrength, rawFogTintStrength)
      : undefined;

    // groundPlane: same quiet-drop contract as balloonEcho above
    // — a real boolean or undefined, never a rejected scene. fromSnapshot
    // supplies `false` when this comes back undefined.
    const groundPlane: boolean | undefined =
      typeof o.groundPlane === "boolean" ? o.groundPlane : undefined;

    return {
      transforms,
      finalTransform,
      schedule,
      condensationDepthBand,
      ...(depthLift ? { depthLift } : {}),
      shapeTrap,
      tiling,
      sphereInversion,
      finiteSolid,
      ...(glass ? { glass } : {}),
      chainTwist,
      mengerTwist,
      sphairahedron,
      numPoints,
      pointSize,
      colorMode: colorMode as ColorMode,
      colorGamma,
      rampPaletteId,
      fourDColor,
      fourDDepthFade: Boolean(o.fourDDepthFade),
      renderStyle: renderStyle as RenderStyle,
      showGuides: Boolean(o.showGuides),
      flame,
      solid,
      surface,
      symmetry,
      glowBrightness,
      background,
      customPalette,
      positionAxisColors,
      camera,
      fourD,
      balloonEcho,
      balloonRadius,
      balloonPaletteId,
      balloonCustomPalette,
      balloonTint,
      balloonTintStrength,
      fogDensity,
      fogTint,
      fogTintStrength,
      groundPlane,
    };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Load / save
// ---------------------------------------------------------------------------

/**
 * Return the stored scene, or `null` if none exists. The URL hash takes
 * priority over localStorage — a pasted shared link beats the last local
 * session. If the hash is absent or invalid, falls back to localStorage.
 */
export function loadScene(deps?: PersistDeps): SceneSnapshot | null {
  const loc =
    deps?.location ??
    (typeof window !== "undefined" ? window.location : undefined);
  const storage =
    deps?.storage ??
    (typeof window !== "undefined" ? safeLocalStorage() : undefined);

  if (loc?.hash) {
    const raw = loc.hash.startsWith("#") ? loc.hash.slice(1) : loc.hash;
    const result = decodeScene(raw);
    if (result !== null) return result;
  }

  if (storage) {
    const saved = storage.getItem(STORAGE_KEY);
    if (saved !== null) return decodeScene(saved);
  }

  return null;
}

/**
 * Persist the snapshot to localStorage and, only when it has no local asset
 * dependency, to the URL hash (silent `replaceState`, no new history entry).
 * A content-addressed local mesh is intentionally non-portable in this
 * release, so retaining an older portable hash would be actively misleading.
 */
export function saveScene(s: SceneSnapshot, deps?: PersistDeps): void {
  const encoded = encodeScene(s);

  // Keep the address bar share-ready without cluttering the back-button stack.
  const hist =
    deps?.history ?? (typeof history !== "undefined" ? history : undefined);
  if (hist) {
    try {
      if (sceneHasCustomMeshes(s)) {
        const loc =
          deps?.location ??
          (typeof window !== "undefined" ? window.location : undefined);
        hist.replaceState(
          null,
          "",
          `${loc?.pathname ?? ""}${loc?.search ?? ""}` || "/",
        );
      } else {
        hist.replaceState(null, "", "#" + encoded);
      }
    } catch {
      // SecurityError in sandboxed / cross-origin iframes — ignore silently.
    }
  }

  const storage =
    deps?.storage ??
    (typeof window !== "undefined" ? safeLocalStorage() : undefined);
  try {
    storage?.setItem(STORAGE_KEY, encoded);
  } catch {
    // QuotaExceededError / private-mode SecurityError — ignore silently,
    // matching viewer-prefs.ts's saveViewerPrefs.
  }
}

/** localStorage access throws in some private-browsing / sandboxed contexts. */
function safeLocalStorage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

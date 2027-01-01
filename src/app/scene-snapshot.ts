/** Shared scene fields for live editing, portable storage and exact snapshots.
 * Projection deals only in typed values. The portable codec and the exact
 * parent validator decide independently which inputs to admit. The wire
 * helpers named below live in `persist-*.ts`. */
import { type FlameParams } from "../flame/flame-params";
import type { PositionAxisColors } from "../look/color";
import type {
  CustomPalette,
  PaletteSelection,
  RampPalette,
} from "../look/palette";
import type {
  ColorMode,
  DepthLift,
  FourDColorMode,
  HybridSchedule,
  ShapeTrap,
  SymmetryParams,
  Transform,
} from "../shape/types";
import { DEFAULT_BALLOON_PALETTE } from "./state-model";
import {
  DEFAULT_BALLOON_RADIUS,
  DEFAULT_BALLOON_TINT,
  DEFAULT_BALLOON_TINT_STRENGTH,
  DEFAULT_FOG_DENSITY,
  DEFAULT_FOG_TINT,
  DEFAULT_FOG_TINT_STRENGTH,
} from "./state-params";
import { cloneSurfaceParams } from "./state-renderers";
import type { AppState, BalloonPaletteSelection } from "./state-model";
import type { SurfaceParams } from "../surface/surface-params";
import type { SolidParams } from "../solid/solid-params";
import type { RenderStyle } from "../points/points-style";
import type { CameraPose } from "../view/orbit";
import type { BackgroundParams } from "../look/background";
import type { FourDPose } from "../view/four-d-view";
import type { SphereInversionAuthored } from "../shape/sphere-inversion";
import { compactGlass, type GlassSettings } from "../look/glass-settings";
import type { TwistAuthored } from "../shape/twist";
import type { MengerTwistAuthored } from "../shape/menger-twist";
import type { SphairahedronAuthored } from "../shape/sphairahedron";
import type { TilingSpec } from "../shape/tiling";
import type { CondensationDepthBand } from "../shape/condensation-de";

/**
 * The persistable scene document carries authored settings and optional
 * saved framing. Only the settings have counterparts in AppState.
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
   * predating the field. Decoded by `decodeSchedule`: never-throwing,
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
   * `decodeShapeTrap` — never-throwing, WHOLE-BLOCK-OR-NOTHING, the
   * shape leg through `decodeEmitter`'s spec codec.
   */
  shapeTrap?: ShapeTrap;
  /**
   * Optional space-tiling block (see {@link AppState.tiling}).
   * Optional like {@link schedule}, and on the identical wire discipline:
   * written only when present (a scene that never authored one encodes
   * byte-identically to one predating the field), decoded by
   * `decodeTiling` — never-throwing, WHOLE-BLOCK-OR-NOTHING, the
   * group by exact string match against the shipped union and the clip
   * through `decodeEmitter`'s spec codec.
   */
  tiling?: TilingSpec;
  /**
   * Optional sphere-inversion block (see {@link AppState.sphereInversion}).
   * Written only when present, so a scene without one encodes
   * byte-identically to one predating the field. Its wire is the authored
   * JSON VERBATIM — no rounding, no normalization, unknown keys kept — and
   * `decodeSphereInversion` keeps any plain JSON object as-is, so a
   * block this version's resolver refuses survives decode → encode exactly
   * and surfaces its refusal through the Surface gate instead of vanishing.
   */
  sphereInversion?: SphereInversionAuthored;
  /** Optional, sparse object-level Glass settings. */
  glass?: GlassSettings;
  /**
   * Optional chain-twist block (see {@link AppState.chainTwist}). Same
   * wire discipline as `sphereInversion`: written only when present, the
   * authored JSON VERBATIM, and `decodeChainTwist` keeps any plain
   * JSON object as-is so a refused block survives decode → encode exactly.
   */
  chainTwist?: TwistAuthored;
  /**
   * Optional Menger-carve block (see {@link AppState.mengerTwist}). Same
   * wire discipline as `sphereInversion`: written only when present, the
   * authored JSON VERBATIM, and `decodeMengerTwist` keeps any plain
   * JSON object as-is so a refused block survives decode → encode exactly.
   */
  mengerTwist?: MengerTwistAuthored;
  /**
   * Optional sphairahedron block (see {@link AppState.sphairahedron}). Same
   * wire discipline as `sphereInversion`: written only when present, the
   * authored JSON VERBATIM, and `decodeSphairahedron` keeps any plain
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
   * `AppState.renderMode` is intentionally NOT part of this snapshot: a scene
   * is the same in every renderer. A link that asks for one says so beside its
   * scene ({@link SceneLink}).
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
   * See `decodeBackground`.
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
   * `encodePaletteWire` for the two wire forms). Balloon's independent
   * Custom gradient is {@link balloonCustomPalette} below.
   */
  customPalette?: CustomPalette | RampPalette;
  /**
   * The position mode's custom axis colors (see
   * {@link AppState.positionAxisColors}). Optional like `customPalette` —
   * absent = the legacy XYZ→RGB mapping — and like it never worth rejecting
   * a scene over; see `decodePositionAxisColors`.
   */
  positionAxisColors?: PositionAxisColors;
  /**
   * Optional orbit-camera pose: the view a saved/shared/collection
   * scene was framed with (see {@link CameraPose}). Optional like
   * `customPalette` — and DELIBERATELY absent from the ENCODED undo-history
   * snapshot STRING: `history.ts` dedupes checkpoints by comparing
   * `encodeScene` output with `===`, and even tiny camera drift between two
   * otherwise-identical states would defeat that dedup. `live-document.ts` (not this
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
   * camera drift would. `live-document.ts` (not this module) attaches `fourD` only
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
   * `state-model.ts`'s `AppState.balloonEcho`): scene content, by the balloon's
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
   * `state-model.ts`'s `AppState.balloonRadius`) — persisted alongside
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
   * The balloon shell's tint color (see `state-model.ts`'s
   * {@link AppState.balloonTint}) — persisted alongside `balloonRadius` the
   * identical way: optional here even though `toSnapshot`/`encodeScene`
   * always WRITE a defined value once `AppState` carries one. Decoded
   * values must match the `#rrggbb` hex pattern (reusing `hexToRgb`
   * as the validator, like `fogTint`'s own field just below); absent or
   * malformed decodes to `undefined`, and `fromSnapshot` supplies
   * {@link DEFAULT_BALLOON_TINT} for whichever comes back that way — so a
   * link predating the tint pair decodes with the field absent and still
   * boots with the shell untinted.
   */
  balloonTint?: string;
  /**
   * The balloon tint's blend strength (see `state-model.ts`'s
   * {@link AppState.balloonTintStrength}) — persisted alongside
   * `balloonTint`, clamping through `PARAM`.balloonTintStrength
   * exactly like `fogTintStrength` clamps through `PARAM.fogTintStrength`.
   * Absent or malformed decodes to `undefined`; `fromSnapshot` supplies
   * {@link DEFAULT_BALLOON_TINT_STRENGTH} — `0`, the untinted identity — so
   * the absent pair of a link predating them reproduces today's balloon
   * rendering exactly.
   */
  balloonTintStrength?: number;
  /**
   * Depth-fog density multiplier (see `state-model.ts`'s
   * {@link AppState.fogDensity}) — persisted alongside `balloonRadius`
   * exactly the same way: optional here (so a hand-built `SceneSnapshot`,
   * or one predating the fog controls, need not supply it) even though
   * `toSnapshot`/`encodeScene` always WRITE a defined value once `AppState`
   * carries one — there is no legacy meaning tied to this field's absence,
   * so the `balloonRadius` "always written, `??` only for hand-built input"
   * shape applies rather than `background`'s omit-while-pristine dance.
   * Decoded values clamp through `PARAM`.fogDensity, like every other
   * PARAM-backed numeric field; absent or malformed decodes to `undefined`,
   * and `fromSnapshot` supplies {@link DEFAULT_FOG_DENSITY} for whichever
   * comes back that way — so a link predating the fog controls decodes
   * with the field absent and still boots at density 1, reproducing the
   * fixed fog exactly.
   */
  fogDensity?: number;
  /**
   * Fog tint color (see `state-model.ts`'s {@link AppState.fogTint}) —
   * persisted alongside `fogDensity` the identical way: optional here even
   * though `toSnapshot`/`encodeScene` always WRITE a defined value once
   * `AppState` carries one. Decoded values must match the `#rrggbb` hex
   * pattern (reusing `hexToRgb` as the validator, like `background`'s
   * custom stops); absent or malformed decodes to `undefined`, and
   * `fromSnapshot` supplies {@link DEFAULT_FOG_TINT} for whichever comes
   * back that way — so a link predating the fog controls decodes with the
   * field absent and still boots at the untinted white default.
   */
  fogTint?: string;
  /**
   * Fog tint blend strength (see `state-model.ts`'s
   * {@link AppState.fogTintStrength}) — persisted alongside `fogTint`,
   * clamping through `PARAM`.fogTintStrength exactly like
   * `fogDensity` clamps through `PARAM.fogDensity`. Absent or malformed
   * decodes to `undefined`; `fromSnapshot` supplies
   * {@link DEFAULT_FOG_TINT_STRENGTH} — `0`, the untinted identity — so
   * the absent pair of a link predating them reproduces today's fog exactly.
   */
  fogTintStrength?: number;
  /**
   * Whether the surface ground plane is on (see `state-model.ts`'s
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
  /** The look belongs to this fractal and leaves with it — see `state-model.ts`'s
   * {@link AppState.composedLook}. Written only while true. */
  composedLook?: true;
}

type DeepReadonly<T> = T extends (...args: never[]) => unknown
  ? T
  : T extends readonly (infer Entry)[]
    ? readonly DeepReadonly<Entry>[]
    : T extends object
      ? { readonly [Key in keyof T]: DeepReadonly<T[Key]> }
      : T;

/** One that nobody may change: what the Evolution Lab keeps. */
export type ImmutableSceneSnapshot = DeepReadonly<SceneSnapshot>;

/**
 * Copy the same fields in both directions. Every authored key must be
 * present here, including absent optionals that clear a previous scene.
 * A legacy snapshot can omit values the live editor needs to have.
 */
function sceneFields(state: SceneSnapshot) {
  return {
    transforms: state.transforms,
    finalTransform: state.finalTransform,
    schedule: state.schedule,
    condensationDepthBand: state.condensationDepthBand,
    shapeTrap: state.shapeTrap,
    tiling: state.tiling,
    depthLift: state.depthLift,
    sphereInversion: state.sphereInversion,
    glass: state.glass,
    chainTwist: state.chainTwist,
    mengerTwist: state.mengerTwist,
    sphairahedron: state.sphairahedron,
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
    balloonEcho: state.balloonEcho ?? false,
    balloonRadius: state.balloonRadius ?? DEFAULT_BALLOON_RADIUS,
    balloonPaletteId: state.balloonPaletteId ?? DEFAULT_BALLOON_PALETTE,
    balloonCustomPalette: state.balloonCustomPalette,
    balloonTint: state.balloonTint ?? DEFAULT_BALLOON_TINT,
    balloonTintStrength:
      state.balloonTintStrength ?? DEFAULT_BALLOON_TINT_STRENGTH,
    fogDensity: state.fogDensity ?? DEFAULT_FOG_DENSITY,
    fogTint: state.fogTint ?? DEFAULT_FOG_TINT,
    fogTintStrength: state.fogTintStrength ?? DEFAULT_FOG_TINT_STRENGTH,
    groundPlane: state.groundPlane ?? false,
    composedLook: state.composedLook,
  } satisfies {
    [K in Exclude<keyof SceneSnapshot, "camera" | "fourD">]: AppState[K];
  };
}

/** Exact evolution digests distinguish omitted blocks from own undefined
 * keys. Keep the historical shape and order even before wire encoding. */
export function toSnapshot(state: AppState): SceneSnapshot {
  const snapshot: SceneSnapshot = sceneFields(state);
  snapshot.glass = compactGlass(snapshot.glass);
  for (const key of [
    "depthLift",
    "sphereInversion",
    "glass",
    "chainTwist",
    "mengerTwist",
    "sphairahedron",
    "composedLook",
  ] as const) {
    if (snapshot[key] === undefined) delete snapshot[key];
  }
  return snapshot;
}

/** Preserve the receiving session, including selection and renderer.
 * The view owner applies saved camera and 4D framing separately. */
export function fromSnapshot(
  snapshot: SceneSnapshot,
  base: AppState,
): AppState {
  return { ...base, ...sceneFields(snapshot) };
}

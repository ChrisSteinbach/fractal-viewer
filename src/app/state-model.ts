/** Live state shape, renderer vocabulary and authored setting types. */
import {
  type PaletteSelection,
  FLAME_PALETTE_IDS,
  type FlamePaletteId,
  CUSTOM_PALETTE_ID,
  type CustomPalette,
  type RampPalette,
} from "../fractal/palette";
import type {
  Transform,
  HybridSchedule,
  DepthLift,
  ShapeTrap,
  ColorMode,
  FourDColorMode,
  SymmetryParams,
} from "../fractal/types";
import type { CondensationDepthBand } from "../fractal/condensation-de";
import type { TilingSpec } from "../fractal/tiling";
import type { SphereInversionAuthored } from "../fractal/sphere-inversion";
import type { GlassSettings } from "../fractal/glass-settings";
import type { TwistAuthored } from "../fractal/twist";
import type { MengerTwistAuthored } from "../fractal/menger-twist";
import type { SphairahedronAuthored } from "../fractal/sphairahedron";
import type { PositionAxisColors } from "../fractal/color";
import type { BackgroundParams } from "./background";
import type { SolidParams } from "./solid-params";
import type { SurfaceParams } from "./surface-params";
import type { MorphDetail } from "./morph-budget";
import type { RenderStyle } from "./points-style";

/**
 * Balloon-only palette sentinel: keep each renderer's existing balloon color
 * path exactly as-is. This is deliberately distinct from the primary
 * palettes' `"legacy"` sentinel — that value names renderer-specific coloring,
 * while the balloon needs one shared, renderer-neutral instruction to inherit
 * whichever base color its current arm already produced.
 */
export const BALLOON_PALETTE_INHERIT = "inherit";

/**
 * What the shared balloon palette controls store. The actual gradient choices
 * are the registered built-ins except `"legacy"` (which has no LUT), plus the
 * independently-authored Custom slot and the balloon-only Inherit sentinel.
 */
export type BalloonPaletteSelection =
  typeof BALLOON_PALETTE_INHERIT | Exclude<PaletteSelection, "legacy">;

/**
 * Every balloon palette choice in UI order. Single source of truth for the
 * shared Balloon select and persistence validation.
 */
export const BALLOON_PALETTE_IDS: readonly BalloonPaletteSelection[] = [
  BALLOON_PALETTE_INHERIT,
  ...FLAME_PALETTE_IDS.filter(
    (id): id is Exclude<FlamePaletteId, "legacy"> => id !== "legacy",
  ),
  CUSTOM_PALETTE_ID,
];

/** The legacy-preserving default for every new or decoded document. */
export const DEFAULT_BALLOON_PALETTE: BalloonPaletteSelection =
  BALLOON_PALETTE_INHERIT;

/**
 * The render-mode switch selects the live point cloud, an accumulation
 * renderer (Flame or Solid), a traced Surface, or the Glass view.
 *
 * Distinct from {@link RenderStyle}, which picks a LOOK of the `"points"`
 * mode (fog, glow, depth of field, …) and persists with the scene. The
 * render mode is session-only, like the transform selection: never persisted,
 * so the app boots into the explorer (see `scene-snapshot.ts`'s `SceneSnapshot`,
 * which omits this field) unless a link asks for a renderer (`SceneLink`).
 */
export const RENDER_MODES = [
  "points",
  "flame",
  "solid",
  "surface",
  "glass",
] as const;

export type RenderMode = (typeof RENDER_MODES)[number];

/** What the panel calls each of them. */
export const RENDERER_NAMES: Readonly<Record<RenderMode, string>> = {
  points: "Points",
  flame: "Flame",
  solid: "Solid",
  surface: "Surface",
  glass: "Glass",
};

/**
 * The Save-PNG export-size multipliers: the drawing-buffer
 * resolution Save PNG renders at, as a multiple of the screen's. The
 * device may clamp the resulting size (texture-size / flame-memory
 * ceilings) — see scene.ts and main.ts's flame session start.
 */
export const EXPORT_SCALES = [1, 2, 4] as const;

/** One of {@link EXPORT_SCALES}. */
export type ExportScale = (typeof EXPORT_SCALES)[number];

/**
 * Render-current-view settings for the flame renderer (`src/fractal/flame.ts`).
 * Persists as a render setting like `colorMode` / `renderStyle`, independent
 * of which render mode is currently active (see {@link AppState.renderMode}).
 */
export interface FlameParams {
  /** Brightness multiplier over the log-density tone-map; 1 = neutral. */
  exposure: number;
  /** Total chaos-game iterations to accumulate before a render is "done". */
  iterations: number;
  /**
   * Gamma-reshapes the log-density curve (see `flame-tonemap.ts`'s `TonemapParams`);
   * 1 = neutral (the original curve, unchanged). Applied live over the
   * current accumulation — never needs a re-accumulate.
   */
  gamma: number;
  /**
   * Blends density-scaled color (1) against a flat gamma-only color that
   * ignores density (0) — see `TonemapParams`. Applied live, like `gamma`.
   */
  vibrancy: number;
  /**
   * flam3's `highlight_power` (see `flame-tonemap.ts`'s
   * `TonemapParams.highlightPower`): ABSENT is the classic per-channel clip;
   * a value `>= 0` brings a clipping bucket back along its hue instead.
   * Written only by the `.flame` importer (no panel control yet), always
   * through `resolveHighlightPower`, so a stored value is finite and `>= 0`.
   */
  highlightPower?: number;
  /**
   * Linear supersample factor: accumulates into a `supersample`x-larger
   * histogram (in each axis), then downfilters it to display resolution
   * every frame for antialiasing (see `flame-downsample.ts`'s `downsampleFlame`).
   * Changing it mid-render restarts accumulation — the histogram's
   * dimensions change, so there is nothing to keep.
   */
  supersample: number;
  /**
   * Widest per-cell blur radius (output pixels), used for near-zero-density
   * cells — see `flame-adaptive.ts`'s `DensityEstimatorParams.estimatorRadius`. Only
   * ever applied to the finished/paused frame (the adaptive pass is too
   * costly to run on every progressive preview); a change while a render is
   * still accumulating takes effect once it finishes, and re-runs just that
   * pass (not a re-accumulate) if it already had.
   */
  estimatorRadius: number;
  /** Narrowest per-cell blur radius, used for fully-sampled cells; 0 leaves
   * them pin-sharp. Live-reactive like `estimatorRadius`. */
  estimatorMinimumRadius: number;
  /** Shapes how quickly the radius narrows as density rises — see
   * `flame-adaptive.ts`'s `DensityEstimatorParams.estimatorCurve`. Live-reactive like
   * `estimatorRadius`. */
  estimatorCurve: number;
  /**
   * Structural-coloring palette (see `palette.ts`). A cosine-gradient
   * id paints continuous color along the orbit; `"legacy"` keeps the original
   * per-transform-hue coloring; `"custom"` selects the user-authored
   * gradient in {@link AppState.customPalette}. Defaults to a gradient
   * (`DEFAULT_FLAME_PALETTE`) — an absent or unrecognized decoded value
   * falls back to the same default (see `persist.ts`). Changing it restarts
   * accumulation — the accumulated color sums bake in the palette, so there
   * is nothing to keep (see `main.ts`).
   */
  paletteId: PaletteSelection;
}

/** Snapshot of everything the UI and renderer need to draw a frame. */
export interface AppState {
  transforms: Transform[];
  /**
   * Optional final transform (fractal-flame "final xform"): an affine +
   * variation lens applied to every point as it is plotted, never fed back into
   * the orbit. Omitted ⇒ no lens. Being a global effect it persists across
   * preset loads, like `colorMode` / `renderStyle`.
   */
  finalTransform?: Transform;
  /**
   * Optional scheduled-hybrid post-word block (`types.ts`'s
   * {@link HybridSchedule}): after each plotted point and BEFORE the lens,
   * `depth` random maps from system B bend the point — "a Menger sponge
   * made of ferns". Omitted ⇒ today's behavior byte-identically, and the
   * one writer (`setSchedule`) stores absent for depth 0 / empty B —
   * the classic-removal rule — with entries stripped to affine-only. Scene
   * content: persists, rides shared links, and a preset load clears it
   * unless the preset's own `PRESET_SCHEDULES` entry says otherwise
   * (`PRESET_FINALS`' absent-means-clear rule). It deliberately does NOT
   * interpolate in a morph (`lerpSystem` never sees it): a replace-load
   * applies the TARGET's block from the leg's first generation, exactly
   * where the background SHAPE pops.
   */
  schedule?: HybridSchedule;
  /**
   * Optional inclusive word-depth band for condensation geometry in Surface.
   * Root is depth 0. Absence is the classic/full construction: C0 is folded
   * at every visited depth. This is scene content (not a renderer preference)
   * because a finite band changes which copies belong to the displayed set.
   */
  condensationDepthBand?: CondensationDepthBand;
  /**
   * Optional depth lift (`types.ts`'s {@link DepthLift}): plot-time z/w
   * offsets that pop a planar flame into 3D/4D exactly. Scene content — it
   * persists, rides shared links and replace-loads — absent is classic.
   * `setDepthLift` removes it when both amounts return to 0. A
   * nonzero `w` is a flatness input (`systemIsNonFlat`).
   */
  depthLift?: DepthLift;
  /**
   * Optional shape-trap block (`types.ts`'s {@link ShapeTrap}):
   * Pickover shape-trapping as the escape family's second palette channel —
   * the forward orbit's accumulated distance to this posed shape, painted
   * by the `"shapeTrap"` surface color source. Omitted ⇒ off
   * byte-identically (no trap arithmetic anywhere, every emitted shader
   * byte-identical to the trap-free build). Scene content beside
   * {@link schedule}: persists, rides shared links, and a preset load
   * clears it unless the preset's own `PRESET_TRAPS` entry says otherwise
   * (`PRESET_FINALS`' absent-means-clear rule). The one writer
   * (`setShapeTrap`) normalizes classic-valued optional fields away,
   * the fold lengths' removal rule at block scope. Color trapping is valid
   * across the escape family; the optional `geometry` use is separately
   * gated to conformal fold-only chains at the renderer seam.
   */
  shapeTrap?: ShapeTrap;
  /**
   * Optional space-tiling block (`fractal/tiling.ts`'s {@link TilingSpec}):
   * either the finite-reflection group or the mirrored affine-A1 lattice
   * whose orbit of the attractor ∩ chamber/ball (∩ optional clip) Surface
   * renders — `docs/tiling-contract.md` is the frozen record. Omitted ⇒ off
   * byte-identically (no block, no wire
   * bytes, every emitted shader byte-identical to the untiled build). Scene
   * content beside {@link shapeTrap} and {@link schedule}: persists, rides
   * shared links, and a preset load clears it unless the preset's own side
   * table authors one (`PRESET_TILINGS` follows `PRESET_FINALS`' exact
   * absent-means-clear rule). The one writer (`setTiling`) stores the spec
   * as authored — lattice cellScale is explicit (no default) and the clip's
   * validation lives in `shapes.ts` — and clearing removes the block. Finite
   * groups and cross-kind changes pop in a morph; two lattice blocks with the
   * same clip interpolate cellScale (`morph-blocks.ts`'s `lerpTiling`).
   */
  tiling?: TilingSpec;
  /**
   * Optional sphere-inversion block (`fractal/sphere-inversion.ts`'s
   * authored form). When present it REPLACES the transform system as the
   * scene's Surface subject, and its arrangement's dimension decides the
   * scene's dimensionality (`fractal/scene-dimension.ts`). The transforms
   * stay untouched, so clearing the block restores the IFS scene. Stored
   * EXACTLY as authored or decoded — a block the resolver refuses (an
   * unknown arrangement, an out-of-domain value, a field from a newer
   * version) is kept verbatim and surfaces its refusal through the Surface
   * gate, never clamped or dropped. Omitted ⇒ byte-identical to every
   * document predating the field. Scene content: persists and rides shared
   * links; morphs never interpolate it (the target's block applies from a
   * replace-load's first push, the schedule's placement).
   */
  sphereInversion?: SphereInversionAuthored;
  /** One coating for the whole subject. Omitted while all controls are at defaults. */
  glass?: GlassSettings;
  /**
   * Optional chain-twist block (`fractal/twist.ts`'s shared authored form).
   * Applies a fixed rigid twist — `v <- R(f(v) + q + off)` at every link —
   * to the escape-time chain Surface renders from this document's
   * transforms, and its `w` extension (a non-trivial one) makes the
   * rendered set 4D, routing the session to the 4D chain. The transform
   * system REMAINS the subject: this is a composition ON the escape
   * family's orbit, not a replacement of it (the sphereInversion
   * block's shape it follows). Stored EXACTLY as authored or decoded — a
   * block the resolver refuses (an unknown key, a non-finite angle) is
   * kept verbatim and surfaces its refusal through the Surface gate,
   * never clamped or dropped. Absent or trivial (identity rotation, zero
   * offset) ⇒ byte-identical to every document predating the field, and
   * every renderer reads the untwisted chain. Scene content: persists and
   * rides shared links; morphs never interpolate it (the target's block
   * applies from a replace-load's first push, the schedule's placement).
   * Only the escape-time Surface routes read it; Points/Flame/Solid draw
   * the transforms' own debris cloud as before and the panel discloses
   * that scope.
   */
  chainTwist?: TwistAuthored;
  /**
   * Optional Menger-carve block (`menger-twist.ts`'s authored form). When
   * present the block REPLACES the transform system as the scene's subject —
   * the sphereInversion block's shape — and Surface renders the twisted
   * mod-Menger carve through its own single-chain estimator (the maps are a
   * flat placeholder, disclosed on the eligibility note); the block's own
   * `w` extension decides the scene's dimension
   * (`mengerTwistAuthoredDimension`), a non-trivial one lifting the set to
   * the 4D hyper-Menger. Stored EXACTLY as authored or decoded — a block
   * the resolver refuses (an unknown key, a non-finite angle) is kept
   * verbatim and surfaces its refusal through the Surface gate, never
   * clamped or dropped. Absent ⇒ byte-identical to every document
   * predating the field, and every renderer reads the plain IFS attractor.
   * Presence/absence is SEMANTIC here, unlike the chain twist's: every
   * present block renders a Menger object (a trivial twist is the classic
   * sponge, not "nothing"), so the panel gates it behind an enabled
   * checkbox and nothing collapses it implicitly. Scene content: persists
   * and rides shared links; morphs never interpolate it (it is read once
   * per render enter). Only the Surface routes read it; Points/Flame/Solid
   * keep the transforms' own render (disclosed beside the checkbox).
   */
  mengerTwist?: MengerTwistAuthored;
  /**
   * Optional sphairahedron block (`fractal/sphairahedron.ts`'s authored
   * form). When present the block REPLACES the transform system as the
   * scene's subject — the sphereInversion/mengerTwist blocks' shape, the
   * third of them — and Surface renders the construction's limit set
   * through its own scan-fold estimator; the block's family field decides
   * the scene's dimension (`sphairahedronAuthoredDimension`), tetra4 the
   * one 4D entry. Stored EXACTLY as authored or decoded — a block the
   * resolver refuses (an unknown family, an out-of-region modulus, a field
   * from a newer version) is kept verbatim and surfaces its refusal through
   * the Surface gate, never clamped or dropped. Absent ⇒ byte-identical to
   * every document predating the field, and every renderer reads the plain
   * IFS attractor. Scene content: persists and rides shared links; the MORPH
   * stance is the family's own (lerp the moduli through
   * `buildSphairahedron`, `morph-blocks.ts`'s `lerpSphairahedron`). Points draws
   * the inverse-iteration boundary sample; Flame/Solid refuse (disclosed
   * beside the checkbox).
   */
  sphairahedron?: SphairahedronAuthored;
  numPoints: number;
  /** Multiplier on each render style's base point size; 1 = as authored. */
  pointSize: number;
  /**
   * The edit target: an index into `transforms`, `"final"` for the final
   * transform, or `null` for camera (orbit) mode.
   */
  selectedTransform: number | "final" | null;
  showGuides: boolean;
  colorMode: ColorMode;
  /**
   * How the 4D projection view colors points: a diverging signed-w
   * palette or a baked structural mode — see `fractal/types.ts`'s
   * {@link FourDColorMode} and `color.ts`'s `buildColors4`. Persists like
   * `colorMode` / `renderStyle` as authored look, distinct from the optional
   * Saved-view FourDPose that carries rotor/slice framing, and is simply inert
   * while the system is flat — exactly as `colorMode` is inert while it is
   * non-flat.
   */
  fourDColor: FourDColorMode;
  /**
   * Camera-depth fade for the 4D projection view: dim each point's
   * additive contribution with camera distance, restoring the camera-z cue
   * the 4D path otherwise lacks (the 3D "Depth Style" never reaches it — see
   * `scene.ts`'s render()/setRenderStyle guards). Opt-in (default off)
   * because the 4D shader already spends luminance on |w| — dim gray means
   * "near our 3-space" — so a distance fade makes dimness ambiguous; its
   * value is stills (PNG capture / paused video), where motion parallax
   * can't disambiguate depth. Authored look, so it persists like `fourDColor`
   * rather than as optional Saved-view framing, and is simply inert while the
   * system is flat.
   */
  fourDDepthFade: boolean;
  /**
   * Contrast exponent applied to the normalized coordinate in the
   * height/radius/position color modes (see `color.ts`'s
   * `colorModeUsesGamma` and its 4D twin): `t' = t ** colorGamma`. `1` =
   * linear (today's mapping, unreshaped). Persists like `colorMode` / `renderStyle` /
   * `glowBrightness` — not session-only.
   */
  colorGamma: number;
  /**
   * Which gradient palette the height/radius color-mode ramps sample —
   * everywhere the ONE ramp definition flows: the explorer's
   * point colors (`buildColors`), the solid render's `"legacy"`-palette
   * colorMode path (`accumulateVoxels`), and the panel legend, all via
   * `color.ts`'s `buildColorModeLUT`. The 4D projection's By Height and
   * By 4D Radius modes follow the same selection — the explorer bake
   * (`buildColors4`), the flame/voxel workers' 4D ramp LUTs, and the 4D
   * legend. `"legacy"` keeps the built-in ramps; `"custom"` selects the
   * user-authored gradient in {@link AppState.customPalette}, exactly like
   * the flame/solid `paletteId`s. Inert for the modes with no 1-D ramp
   * (transform/position/uniform, and the 4D w-depth/transform/position/uniform
   * modes).
   * Persists like `colorMode` / `colorGamma`.
   */
  rampPaletteId: PaletteSelection;
  renderStyle: RenderStyle;
  autoUpdate: boolean;
  /**
   * Point density for a system morph's intermediate clouds — see
   * {@link MORPH_DETAILS} for the vocabulary and why it exists.
   * Session-only, like {@link autoUpdate}: never persisted.
   */
  morphDetail: MorphDetail;
  /**
   * Whether the adaptive-resolution governor may trade render
   * resolution for frame rate under sustained slow frames. Session-only,
   * like {@link autoUpdate}: never persisted — it describes THIS device's
   * headroom, not the scene, and a shared link must not carry one machine's
   * compromise to another.
   */
  adaptiveResolution: boolean;
  /**
   * Whether the explorer's "Balloon echo" is showing: a second
   * point cloud sharing the main cloud's own geometry, sphere-inverted
   * about the one sphere every renderer shares (`fractal/balloon-ball.ts`)
   * — see `scene.ts`'s `syncBalloonEchoUniforms` and `fractal/balloon.ts` for the inversion math.
   * Persisted scene content (the balloon epic's "mode
   * persists" acceptance) — the same treatment as {@link background}/
   * {@link renderStyle}, NOT session-only like {@link adaptiveResolution}:
   * the balloon is part of what a shared link shows. `persist.ts`'s
   * decoder is tolerant, like `background`'s (an absent/malformed value
   * quietly falls back to off), so a link predating the field still opens
   * with the balloon off, exactly as it always rendered.
   */
  balloonEcho: boolean;
  /**
   * The balloon echo's radius, as a NORMALIZED multiple of the cloud's own
   * enclosing-ball radius (`rMult = 1` touches the attractor's extent —
   * see `fractal/balloon-ball.ts`'s `buildBalloon`, whose `rMult` carries the
   * same meaning). Persisted alongside {@link balloonEcho}
   * — a shared link carries the cave at the size it was authored — and
   * still live per-frame-updatable exactly as before: the "Inflate" replay
   * (`balloon-inflate.ts`) sweeps it every tick via direct
   * reducer + scene calls that bypass the persisted control pipeline
   * entirely (no undo checkpoint or debounced save per sweep frame —
   * exactly like a camera drag: the motion itself is unrecorded, and only
   * wherever the value is LEFT rides the next ordinary debounced save, the
   * same "live per-frame, persisted at rest" shape the orbit camera's own
   * saved pose already has). Range/default single-sourced through
   * `PARAM.balloonRadius`; 1.6 sits past the attractor's own extent,
   * the "rest" pose where the echo has fully turned into an enclosing cave.
   */
  balloonRadius: number;
  /**
   * The one palette selection shared by the balloon in Points, Flame, Solid,
   * and Surface. {@link BALLOON_PALETTE_INHERIT} preserves each arm's existing
   * base-color path exactly; a gradient choice recolors only balloon-attributed
   * samples/shell terms before {@link balloonTint} is applied. Solid consumes
   * it live in the query-time voxel material rather than baking it into the
   * worker's density volume. Persisted scene content, with
   * missing/legacy/malformed values decoding back to Inherit.
   */
  balloonPaletteId: BalloonPaletteSelection;
  /**
   * The balloon's independently-authored Custom gradient. It is deliberately
   * separate from {@link customPalette}: editing or selecting one slot must
   * never mutate the other. Optional until the balloon palette first selects
   * Custom, and retained while unselected so an authored gradient survives a
   * round trip through Inherit or a built-in palette. Same payload union as
   * {@link customPalette}, edited by its own instance of the same ramp
   * editor.
   */
  balloonCustomPalette?: CustomPalette | RampPalette;
  /**
   * The balloon echo/surface-balloon shell's tint color, a
   * `#rrggbb` hex string paired with {@link balloonTintStrength} — ONE
   * setting across BOTH balloon arms, the explorer's {@link balloonEcho}
   * Points echo (`points-scene-materials.ts`'s `BALLOON_ECHO_VERTEX`) and the surface
   * inverted-union shell (`fractal/balloon-de.ts`, `surface-material.ts`/
   * `-4d.ts`, `fractal/surface-de-gpu.ts`). Every arm computes
   * `mix(base, balloonTint, balloonTintStrength)` on the shell's BASE
   * COLOUR, before lighting/intensity — see `DEFAULT_BALLOON_TINT` for
   * why black — so the shell still shades as geometry instead of
   * flattening into a flat-lit decal. Persisted scene content, the same
   * treatment as {@link balloonEcho}/{@link fogTint}: authored appearance a
   * shared link carries, never a viewer pref. Range/default single-sourced
   * through `DEFAULT_BALLOON_TINT`; `persist.ts`'s decoder is
   * tolerant like `fogTint`'s (a malformed value quietly drops the field),
   * so a link predating the tint pair still opens with the shell untinted,
   * exactly as it always rendered.
   */
  balloonTint: string;
  /**
   * The balloon tint's blend weight, `[0, 1]` — see
   * {@link balloonTint} for the colour it blends toward. `0` — the default
   * — is the untinted identity: every arm's
   * `mix(base, balloonTint, balloonTintStrength)` collapses to `base`
   * unchanged, so today's balloon rendering is byte-identical in every arm
   * and both dimensions regardless of what `balloonTint` decodes to.
   * Range/default single-sourced through `PARAM`.balloonTintStrength.
   * Persists like {@link balloonRadius} — not session-only.
   */
  balloonTintStrength: number;
  /**
   * Save-PNG export resolution as a multiple of the screen's —
   * see {@link EXPORT_SCALES}. Session-only, like {@link adaptiveResolution}:
   * never persisted — it is a device/workflow preference, not the scene, and
   * while a flame render is active it also sets the resolution the whole
   * session accumulates at (a cost a shared link must not carry to another
   * machine).
   */
  exportScale: ExportScale;
  panelOpen: boolean;
  /** Render-current-view settings; persists independent of {@link renderMode}. */
  flame: FlameParams;
  /** Solid render settings; persists independent of {@link renderMode} and
   * separately from {@link surface}, including its lighting look. */
  solid: SolidParams;
  /** Surface render settings; persists independent of {@link renderMode},
   * and separately from {@link solid}, including its lighting look. */
  surface: SurfaceParams;
  /**
   * Which renderer is displaying the attractor — see
   * {@link RENDER_MODES}. Session-only, like `selectedTransform` /
   * `autoUpdate`: never persisted, so the app boots into the `"points"`
   * explorer (see `scene-snapshot.ts`'s `SceneSnapshot`, which omits this field)
   * unless a link asks for another renderer. The flame/solid/surface render
   * SETTINGS ({@link flame} / {@link solid} / {@link surface}) persist
   * independently of it.
   */
  renderMode: RenderMode;
  /**
   * Rotational/mirror symmetry: replicate `transforms` into rotated
   * copies for every render — see `fractal/types.ts`'s `SymmetryParams`.
   * Unlike {@link renderMode} this is NOT session-only:
   * it persists like `colorMode` / `renderStyle`, and it shapes the live
   * explorer's point cloud too, not just the flame/solid renders — `main.ts`'s
   * `regenerate()` threads it into `runChaosGame`.
   */
  symmetry: SymmetryParams;
  /**
   * Manual brightness multiplier for the glow render style:
   * multiplies the density-adaptive auto-exposure every frame (see
   * `main.ts`'s `animate` and `exposure.ts`'s `glowExposure`). Persists like
   * `colorMode` / `renderStyle` / `symmetry` — not session-only, and not
   * nested under a render-settings block like `flame` / `solid` since it has
   * no other fields.
   */
  glowBrightness: number;
  /**
   * The one primary user-authored gradient slot, shared by five independently
   * selected consumers: the Points ramp, Flame, Solid, Surface, and the
   * generated Flame background. Each opts in with its own palette selection
   * set to `"custom"`; the ordinary two-stop Custom background is a different
   * `background.custom` value, and Balloon deliberately owns
   * {@link balloonCustomPalette}. Absent until one of the five primary selects
   * first lands on Custom, whose setter seeds it from the palette being
   * replaced (see `palette-ramp.ts`'s `seedRamp`, a 256-entry ramp), so Custom starts as a
   * tweakable copy of the current look. It persists as one scene field (see
   * `persist.ts`) and survives while unselected, so switching away and back
   * never loses the authored shared gradient.
   *
   * The payload is a full-resolution {@link RampPalette} — the authored form
   * (seeded at 256 entries, edited by operations in `palette-ramp.ts`) and
   * the shape a `.flame` import lands in — or, in a document written before
   * the ramp editor, a legacy 2–8-stop {@link CustomPalette}, which decodes
   * and renders unchanged. The editor converts legacy stops to a ramp only
   * when an edit lands (`setCustomPalette` accepts ramps alone), and
   * nothing converts a ramp back to stops.
   */
  customPalette?: CustomPalette | RampPalette;
  /**
   * The position color mode's three user-picked axis colors (see
   * `color.ts`'s `writePositionColor`). Absent = the legacy XYZ→RGB identity
   * mapping — kept absent rather than storing the identity explicitly, so
   * "absent = legacy" stays the one discriminator and default scenes keep
   * their short URLs (the reducer normalizes an exact identity back to
   * absent). Persists like `customPalette` — optional, written only when
   * present.
   */
  positionAxisColors?: PositionAxisColors;
  /**
   * The scene backdrop (see `background.ts`): the gradient or generated flame
   * image every renderer draws behind the attractor. Persists like `colorMode`
   * / `renderStyle`; only the mode and the gradient modes' authored slots are
   * document state — a generated flame bitmap is transient and regenerated
   * from the system. `persist.ts` omits the pristine default so never-touched
   * scenes keep their short URLs, and decodes an absent field per the LEGACY
   * coupling (haze for an aerial-style document, dark otherwise) so links
   * predating the field render exactly as they always did. The `custom` and
   * `shape` slots survive while the flame mode is selected, exactly like
   * {@link customPalette} surviving while unselected.
   */
  background: BackgroundParams;
  /**
   * Depth-fog density multiplier: scales the fog DISTANCE UNIT for
   * both the point explorer's depthFade/aerial styles (`scene.ts`'s
   * `updateFog`, a plain `THREE.Fog`), every surface tracer (GLSL
   * `uFogDensity` in `surface-material.ts`/`surface-material-4d.ts`, WGSL
   * `params.fogDensity` in `fractal/surface-de-gpu.ts`), and the solid
   * render's voxel raymarcher (`voxel-material.ts`'s own `uFogDensity`) —
   * plus the balloon echo's own radial fade, which shares the same
   * distance-unit intuition (see `scene.ts`'s `syncBalloonEchoUniforms`).
   * Flame carries no fog term and is unaffected. `1` reproduces the
   * pre-control fog rendering exactly — the fixed band every renderer shipped
   * with before this control existed; `0` disables depth fog for the
   * fog-bearing styles. The Balloon echo deliberately retains its smooth
   * safety fade and stops stretching once density reaches `0.15`: that fade
   * also bounds an inversion that otherwise runs to infinity (see
   * `scene.ts`'s `syncBalloonEchoUniforms`). Top-level rather than nested
   * under {@link AppState.surface} because it spans multiple render modes,
   * the same shape as {@link glowBrightness}. Persists like
   * `glowBrightness` — not session-only.
   */
  fogDensity: number;
  /**
   * Depth-fog tint: a `#rrggbb` color, paired with
   * {@link fogTintStrength}, that shifts what the depth fog blends toward.
   * Every fog-bearing renderer {@link fogDensity} reaches computes
   * `mix(derivedTarget, fogTint, fogTintStrength)` — see `scene.ts`'s
   * `setFogTint` (the points explorer's `applyFogColor`) and the GLSL/WGSL
   * `uFogTint`/`uFogTintStrength` pair in `surface-material.ts`/
   * `surface-material-4d.ts`/`voxel-material.ts`. `derivedTarget` is applied
   * FIRST and stays each renderer's own — the backdrop-midpoint fog color
   * for the points explorer, the sampled per-pixel backdrop
   * gradient for the surface/solid shaders — so the tint applies AFTER that
   * derivation rather than replacing it, and editing the background stays
   * meaningful instead of fighting a baked-in tint target. `#ffffff` is the
   * default — see {@link fogTintStrength} for why the PAIR (not this field
   * alone) is what reproduces the pre-control fog rendering exactly. Top-level
   * rather than nested under {@link AppState.surface}, the same multi-mode
   * reason as {@link fogDensity}. Persists like `fogDensity` — not
   * session-only.
   */
  fogTint: string;
  /**
   * Depth-fog tint blend weight, `[0, 1]` — see {@link fogTint}
   * for the color it blends toward. `0` is the untinted identity: every
   * fog-bearing renderer's `mix(derivedTarget, fogTint, fogTintStrength)`
   * collapses to `derivedTarget` unchanged, bit-exact with the pre-control
   * fog rendering — so an absent document, or one predating these controls,
   * decodes to this default regardless of what `fogTint` decodes to.
   * Range/default single-sourced through `PARAM`.fogTintStrength.
   * Persists like `fogDensity` — not session-only.
   */
  fogTintStrength: number;
  /**
   * Surface's copy of the scene floor's on/off (`SceneFloor`) — the
   * flag Surface and both kinds of Glass read; every floor edit writes it
   * together with Solid's `floorEnabled`. For Surface: an
   * infinite floor beneath the session ball, catching the fractal's
   * penumbra shadow — see `surface-scene.ts`'s `setSurfaceGroundPlane` and
   * `surface-material-scene.ts`'s `SurfaceGroundPlaneSpec`/WGSL `PLANE` arm.
   * Surface-mode only, render-side — unlike {@link balloonEcho} this has no
   * explorer-echo presence in the points render. In an eligible IFS session,
   * {@link balloonEcho} takes precedence while both are on: the two never
   * compile/pack together (`surface-de-gpu.ts`'s `groundPlane`+`balloon`
   * exclusion), so `surfaceBlockSessionOf` resolves the IFS plane flag down to
   * `state.groundPlane && !state.balloonEcho`. Forward-orbit Surface sessions
   * refuse Balloon and retain the independently authored Floor. The UI makes
   * that effective precedence explicit without clearing either flag.
   * Persisted scene content, the same treatment as `balloonEcho`/`fogDensity`
   * — a shared link carries the floor at the state it was authored.
   * `persist.ts`'s decoder is tolerant,
   * like `balloonEcho`'s (an absent/malformed value quietly falls back to
   * off), so a link predating the field still opens with the floor off,
   * exactly as it always rendered.
   */
  groundPlane: boolean;
  /**
   * Present while the look (light, colors, backdrop, floor, balloon, fog) was
   * composed for the fractal on screen, as every ready-made scene's is. A
   * preset, Surprise Me or Drift that replaces the fractal then starts from
   * the look of a fresh visit instead of inheriting lamps and a backdrop
   * placed for a different shape (`preset-load.ts`'s
   * `clearCompositionBlocks`). Absent on every other document, where the look
   * is the visitor's own and is kept.
   */
  composedLook?: true;
}

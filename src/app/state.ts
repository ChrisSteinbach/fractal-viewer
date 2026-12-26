import { glassForwardCore } from "./surface-eligibility";
import { systemPartsAreNonFlat } from "../fractal/affine4";
import {
  appendTransform,
  conjugateApart,
  defaultTransforms,
  nextId,
} from "../fractal/presets";
import { isLegacyPositionAxisColors } from "../fractal/color";
import type { PositionAxisColors } from "../fractal/color";
import {
  CUSTOM_PALETTE_ID,
  FLAME_PALETTE_IDS,
  MAX_RAMP_ENTRIES,
  MIN_CUSTOM_PALETTE_STOPS,
  resolvePalette,
} from "../fractal/palette";
import { seedRamp } from "../fractal/palette-ramp";
import type {
  CustomPalette,
  FlamePaletteId,
  PaletteSelection,
  PaletteSpec,
  RampPalette,
  RgbStop,
} from "../fractal/palette";
import type { MorphSystem } from "../fractal/morph";
import type { Rng } from "../fractal/rng";
import { mulberry32 } from "../fractal/rng";
import type { TilingSpec } from "../fractal/tiling";
import {
  cloneFloorPentagridBlock,
  resolveFloorPentagrid,
  type FloorPentagrid,
} from "../fractal/pentagrid-floor";
import { scenePartsAreNonFlat } from "../fractal/scene-dimension";
import type { SphereInversionAuthored } from "../fractal/sphere-inversion";
import { compactGlass, type GlassSettings } from "../fractal/glass";
import { resolveTwist, twistIsTrivial } from "../fractal/twist";
import type { TwistAuthored } from "../fractal/twist";
import type { MengerTwistAuthored } from "../fractal/menger-twist";
import {
  SPHAIRAHEDRON_INVERSION_FIELDS,
  type SphairahedronAuthored,
} from "../fractal/sphairahedron";
import { MENGER_TWIST_DEFAULTS } from "../fractal/menger-twist";
import {
  SHAPE_TRAP_GEOMETRY_LEVEL_MAX,
  resolveShapeTrap,
} from "../fractal/shape-trap";
import {
  chaosRowIsNonTrivial,
  MAX_SCHEDULE_DEPTH,
  MAX_TRANSFORMS,
  resolveChaosEntry,
  runChaosGame,
} from "../fractal/chaos-game";
import {
  autoFloorAlbedo,
  DARK_GRADIENT,
  HAZE_GRADIENT,
  resolveBackground,
  stopFloorAlbedo,
} from "./background";
import { resolveCondensationDepthBand } from "../fractal/condensation-de";
import { authorDepthLift } from "../fractal/depth-lift";
import type { ResolvedDepthLift } from "../fractal/depth-lift";
import type { CondensationDepthBand } from "../fractal/condensation-de";
import type { ShapeSpec } from "../fractal/shapes";
import { cloneSurfaceLighting } from "../fractal/surface-lighting";
import type { SurfaceLighting } from "../fractal/surface-lighting";
import {
  REAL_LIGHT_LENS_BLUR,
  REAL_LIGHT_LENS_MOST_BLUR,
  type SurfaceRealLight,
} from "../fractal/real-light";
import type {
  BackgroundGradient,
  BackgroundMode,
  BackgroundParams,
  BackgroundShape,
} from "./background";
import type {
  ColorMode,
  FourDColorMode,
  DepthLift,
  HybridSchedule,
  ShapeTrap,
  ShapeTrapMode,
  SymmetryPlane,
  SymmetryParams,
  Transform,
  Vec3,
} from "../fractal/types";
import { clamp } from "../fractal/vec";
import { VOXEL_RESOLUTION_STEP } from "../fractal/voxel";
import {
  DEFAULT_SURFACE_ANTIALIAS_SAMPLES,
  nearestSurfaceAntialiasSamples,
} from "./surface-sampling";

export {
  DEFAULT_SURFACE_ANTIALIAS_SAMPLES,
  SURFACE_ANTIALIAS_DETENTS,
} from "./surface-sampling";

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
 * How the point cloud conveys depth. `depthFade` is the original look (fog to
 * the dark background); the rest are experiments compared via the UI switcher.
 * Kept here (plain strings, no Three.js) so state stays pure and `scene.ts`
 * maps each style to a renderer configuration.
 *
 * This array is the single source of truth for both the {@link RenderStyle}
 * type and the persistence validator (`VALID_RENDER_STYLES` in `persist.ts`),
 * so adding a style is one edit and the runtime guard can never silently drift
 * from the type.
 */
export const RENDER_STYLES = [
  "depthFade",
  "aerial",
  "glow",
  "dof",
  "edl",
] as const;

export type RenderStyle = (typeof RENDER_STYLES)[number];

/**
 * The render-mode switch selects the live point cloud, an accumulation
 * renderer (Flame or Solid), a traced Surface, or the Glass view.
 *
 * Distinct from {@link RenderStyle}, which picks a LOOK of the `"points"`
 * mode (fog, glow, depth of field, …) and persists with the scene. The
 * render mode is session-only, like the transform selection: never persisted,
 * so the app boots into the explorer (see `persist.ts`'s `SceneSnapshot`,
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
 * The user's morph-detail preference: how a system morph's
 * INTERMEDIATE point clouds trade density against shape-update rate. The
 * adaptive budget (`morph-budget.ts`, which implements these semantics)
 * reads fine live, but on a video recording a sparse intermediate cloud
 * encodes to near-black — the glow auto-exposure clamps long before it can
 * compensate a 10×+ density drop, and the solid point style compensates not
 * at all — so the density is user-selectable:
 *
 * - `"adaptive"` — the default: one frame's worth of points per update, the
 *   smoothest motion.
 * - `"dense"` — several frames' worth per update (`MORPH_DENSE_FACTOR`):
 *   markedly brighter, still fluid across a multi-second Drift leg.
 * - `"full"` — every intermediate runs the scene's own point count; the
 *   update rate is whatever full generations cost on this device. What a
 *   recording wants.
 *
 * This array is the single source of truth for the {@link MorphDetail} type,
 * and ui-timeline.test.ts pins the panel select's options against it — the same
 * discipline as {@link RENDER_STYLES}. The preference is session-only, like
 * `autoUpdate` / {@link AppState.renderMode}: a viewing preference for THIS
 * device/sitting, not scene content, so `persist.ts`'s `SceneSnapshot`
 * omits it and the app always boots back to `"adaptive"`.
 */
export const MORPH_DETAILS = ["adaptive", "dense", "full"] as const;

export type MorphDetail = (typeof MORPH_DETAILS)[number];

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
   * Gamma-reshapes the log-density curve (see `flame.ts`'s `TonemapParams`);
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
   * flam3's `highlight_power` (see `flame.ts`'s
   * `TonemapParams.highlightPower`): ABSENT is the classic per-channel clip;
   * a value `>= 0` brings a clipping bucket back along its hue instead.
   * Written only by the `.flame` importer (no panel control yet), always
   * through `resolveHighlightPower`, so a stored value is finite and `>= 0`.
   */
  highlightPower?: number;
  /**
   * Linear supersample factor: accumulates into a `supersample`x-larger
   * histogram (in each axis), then downfilters it to display resolution
   * every frame for antialiasing (see `flame.ts`'s `downsampleFlame`).
   * Changing it mid-render restarts accumulation — the histogram's
   * dimensions change, so there is nothing to keep.
   */
  supersample: number;
  /**
   * Widest per-cell blur radius (output pixels), used for near-zero-density
   * cells — see `flame.ts`'s `DensityEstimatorParams.estimatorRadius`. Only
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
   * `flame.ts`'s `DensityEstimatorParams.estimatorCurve`. Live-reactive like
   * `estimatorRadius`. */
  estimatorCurve: number;
  /**
   * Structural-coloring palette (see `palette.ts`). A cosine-gradient
   * id paints continuous color along the orbit; `"legacy"` keeps the original
   * per-transform-hue coloring; `"custom"` selects the user-authored
   * gradient in {@link AppState.customPalette}. Defaults to a gradient
   * ({@link DEFAULT_FLAME_PALETTE}) — an absent or unrecognized decoded value
   * falls back to the same default (see `persist.ts`). Changing it restarts
   * accumulation — the accumulated color sums bake in the palette, so there
   * is nothing to keep (see `main.ts`).
   */
  paletteId: PaletteSelection;
}

/**
 * Settings for the solid render (`src/fractal/voxel.ts` + the GPU
 * raymarcher in `scene.ts`). Persists as a render-settings block like
 * {@link FlameParams}, independent of whether a render is active.
 * Its lighting fields deliberately remain independent from
 * {@link SurfaceParams}: this look shades an accumulated voxel volume through
 * Solid's own material/effect lane, even where the controls share vocabulary.
 */
export interface SolidParams {
  /**
   * Voxels per axis of the density grid. Memory and detail are O(n^3), so
   * this is stepped in multiples of `VOXEL_RESOLUTION_STEP`; changing it
   * restarts accumulation (the grid's dimensions change, nothing to keep).
   */
  resolution: number;
  /** Total chaos-game iterations to accumulate before the grid is "done". */
  iterations: number;
  /**
   * Isosurface level on the log-normalized density in [0, 1]: lower carves
   * the surface out of fainter density (bulkier, noisier), higher keeps only
   * the hottest structure (thinner, crisper). A GPU uniform — live-reactive
   * at full frame rate, never re-accumulates.
   */
  threshold: number;
  /** Light's horizontal angle in degrees. Live-reactive like `threshold`. */
  lightAzimuth: number;
  /** Light's height above the horizon in degrees. Live-reactive. */
  lightElevation: number;
  /** Fill-light floor in [0, 1]: how bright fully shadowed/occluded surfaces
   * stay. Live-reactive. */
  ambient: number;
  /**
   * Environment-light strength in [0, 1], independent from Surface's
   * identically named setting. Zero preserves Solid's original neutral-light
   * shader exactly. Live-reactive presentation only.
   */
  envLight: number;
  /** Solid's copy of the scene floor's on/off ({@link SceneFloor}); every
   * floor edit writes it together with {@link AppState.groundPlane}. */
  floorEnabled: boolean;
  /** Solid, checker, or pentagrid floor. */
  floorPattern: SurfaceFloorPattern;
  /** Checker cell width as a fraction of the retained cloud sphere radius;
   * the pentagrid reads the same knob as its rhombus edge metric. */
  floorTileScale: number;
  /** Emitted floor radiance in linear light. Zero preserves the neutral floor. */
  floorEmission: number;
  /** The pentagrid floor's sparse authored block (the look's own form —
   * absent fields resolve to the defaults, a field is authored only once
   * its control moves). Absent until authored; presentation-floor.ts's
   * `presentationFloorSpec` is the ONE resolution site. */
  floorPentagrid?: Partial<FloorPentagrid>;
  /** The scene-palette tie's intent: the grey floor tints toward a
   * palette-linked backdrop (`background.ts`'s `autoFloorAlbedo` — an
   * "auto" gradient or a delivered Flame echo). Sparse like the pentagrid
   * block: absent/false = the neutral grey, byte-identical to every
   * document predating the tie. The DERIVED albedo itself is never
   * persisted — the document carries this intent plus the palette ids the
   * tie re-derives from on every load. */
  floorPaletteTie?: boolean;
  /**
   * Structural-coloring palette (shares the flame render's
   * `PaletteSelection` union — see `palette.ts`). A cosine-gradient id
   * paints continuous color along the orbit, overriding colorMode entirely;
   * `"legacy"` keeps the colorMode-driven coloring; `"custom"` selects the
   * user-authored gradient in {@link AppState.customPalette}. Defaults to a
   * gradient ({@link DEFAULT_SOLID_PALETTE}) — an absent or unrecognized
   * decoded value falls back to the same default (see `persist.ts`).
   * Changing it restarts accumulation — the accumulated avgRGB bakes in the
   * palette, so there is nothing to keep (see `main.ts`).
   */
  paletteId: PaletteSelection;
}

/**
 * The surface render's base-color source (see
 * {@link SurfaceParams.colorSource}). `"transform"` keys each map's own
 * By-Transform color, exactly like the explorer's colorMode of the same
 * name; `"palette"` paints an orbit-trap coordinate through a cosine-gradient
 * palette — the flame's structural-coloring idea (`palette.ts`), one
 * dimension over; `"height"`/`"radius"` reuse the explorer's ONE ramp
 * definition (`color.ts`'s `buildColorModeLUT`), the same ramp the solid
 * render's `"legacy"`-palette path and the panel legend already share;
 * `"rings"` is the classic geometric orbit trap — the descent's
 * closest radial approach to the attractor's center, painted through the
 * same palette as `"palette"`, reading as concentric structure-following
 * shells; `"sheets"` is its plane-trap sibling — the descent's closest
 * approach to the attractor frame's y = 0 plane, through the same palette,
 * reading as nested laminar bands cutting across the structure. (An
 * escape-depth source was tried here first and swapped out pre-release:
 * on uniform-contraction systems the escape level is pinned by the hit
 * epsilon, not local structure, and it rendered one flat hue.)
 *
 * This array is the single source of truth for the {@link SurfaceColorSource}
 * type and the persistence validator (`VALID_SURFACE_COLOR_SOURCES` in
 * `persist.ts`) — the same discipline {@link RENDER_STYLES}/
 * {@link MORPH_DETAILS} use above. The surface tracer's GLSL `uColorSource`
 * uniform (`surface-material.ts`) currently dispatches on this exact 0-5
 * order, so keep it append-only unless that shader dispatch moves too.
 */
export const SURFACE_COLOR_SOURCES = [
  "transform",
  "palette",
  "height",
  "radius",
  "rings",
  "sheets",
  // The escape family's SHAPE-TRAP channel (Pickover shape-trapping —
  // `types.ts`'s ShapeTrap block): the orbit's accumulated distance to the
  // document's posed trap shape, through the same palette as
  // "palette"/"rings"/"sheets". Appended per this array's own append-only
  // rule; index 6 in both engines' dispatch. Selected without a live trap
  // (no document block, or a session outside the escape family) it
  // RESOLVES to "transform" at the one packing site per engine
  // (scene.ts's surfaceColorSourceIndex) — the pinned honest fallback.
  "shapeTrap",
] as const;

export type SurfaceColorSource = (typeof SURFACE_COLOR_SOURCES)[number];

/** Authorable floor appearance. The pattern is evaluated in world space,
 * scaled from the surface session's certified visible ball, so resizing the
 * panel never changes the material. `"pentagrid"` — the de Bruijn
 * pentagrid's Penrose-rhombus floor (`fractal/pentagrid-floor.ts`) —
 * dispatches as pattern id 2; the GLSL `uGroundPattern` uniform and the
 * WGSL floor pattern lane both read the id, so the order is append-only. */
export const SURFACE_FLOOR_PATTERNS = [
  "solid",
  "checker",
  "pentagrid",
] as const;
export type SurfaceFloorPattern = (typeof SURFACE_FLOOR_PATTERNS)[number];

/**
 * Settings for the surface render (the sphere-traced implicit
 * surface — `surface-material.ts`'s GLSL tracer over `surface-de.ts`'s
 * analytic distance estimator). Persists as a render-settings block like
 * {@link FlameParams}/{@link SolidParams}, independent of whether the render
 * is active.
 * Its lighting fields deliberately remain independent from Solid's: this look
 * shades an analytic surface through its own material/effect lane, and
 * {@link envLight} has no Solid counterpart.
 *
 * Most appearance fields here are live GPU uniforms. {@link depthOfField} is
 * instead a retained-frame presentation choice, while
 * {@link antialiasSamples} controls the next parked-view settle and capture;
 * neither belongs to the Surface distance estimator itself.
 */
export interface SurfaceParams {
  /**
   * Authored finite lights in displayed world space for both dimensional paths.
   * Absence preserves legacy lighting. Points authors the next Surface entry
   * with live placement guides; Surface edits restart its settle. Flame/Solid
   * retain the block. Sampling quality remains renderer state.
   */
  lighting?: SurfaceLighting;
  /**
   * Light the finished picture for real: sun and sky, or the rig above, with
   * light bouncing between surfaces (`fractal/real-light.ts`). Present means
   * on. WebGPU only; elsewhere the scene keeps its classic light.
   */
  realLight?: SurfaceRealLight;
  /** Samples per pixel used by the parked Surface settle and Save-PNG. */
  antialiasSamples: number;
  /**
   * Blur what is nearer or farther than {@link focus}. In ordinary light this
   * is a bounded blur over the finished picture, and changing it never runs
   * the tracer again; in real light it is the lens of the camera
   * (`realLight.blur`), and part of the picture. Off is the legacy identity
   * path and the default for new and decoded documents.
   */
  depthOfField: boolean;
  /**
   * The place that is sharp under {@link depthOfField}, and with it everything
   * as far off along the camera's view. It is a place in the picture's own
   * space, so it stays put while the camera moves and while a 4D shape turns.
   * Absent is the centre of the shape. Switching the blur off keeps it.
   */
  focus?: Vec3;
  /** Light's horizontal angle in degrees. Same physical meaning as
   * {@link SolidParams.lightAzimuth} — `PARAM.surfaceLightAzimuth` reuses its
   * `MIN_SOLID_LIGHT_AZIMUTH`/`MAX_SOLID_LIGHT_AZIMUTH` range. Live-reactive
   * (see the interface doc). */
  lightAzimuth: number;
  /** Light's height above the horizon in degrees. Same physical meaning as
   * {@link SolidParams.lightElevation} — `PARAM.surfaceLightElevation`
   * reuses its `MIN_SOLID_LIGHT_ELEVATION`/`MAX_SOLID_LIGHT_ELEVATION` range.
   * Live-reactive. */
  lightElevation: number;
  /** Fill-light floor in [0, 1]: how bright fully shadowed/occluded surfaces
   * stay. Same physical meaning as {@link SolidParams.ambient} —
   * `PARAM.surfaceAmbient` reuses its `MIN_SOLID_AMBIENT`/`MAX_SOLID_AMBIENT`
   * range. Live-reactive. */
  ambient: number;
  /**
   * Base-color source — see {@link SurfaceColorSource} for what
   * each value means. Live-reactive, like every field here.
   */
  colorSource: SurfaceColorSource;
  /**
   * Structural-coloring palette for the `"palette"`, `"rings"`, `"sheets"`,
   * and `"shapeTrap"` color sources (shares the flame render's
   * `PaletteSelection` union — see `palette.ts`), sampled along each source's
   * orbit/shape-trap coordinate. `"custom"` selects the user-authored gradient
   * in {@link AppState.customPalette}. Defaults to
   * {@link DEFAULT_SOLID_PALETTE} — the same gradient the solid render
   * defaults to, reused rather than redeclared, so a fresh session's two
   * converging renders share one default look; an absent or unrecognized
   * decoded value falls back to the same default (see `persist.ts`). Inert
   * while `colorSource` does not use Surface's own palette, but stored
   * regardless so it is ready the moment the user switches to one. Live-reactive, unlike
   * {@link FlameParams.paletteId}/{@link SolidParams.paletteId}: there is no
   * accumulation for the old palette to be baked into, so nothing restarts.
   */
  paletteId: PaletteSelection;
  /**
   * Per-level decay of the `"palette"` source's orbit-trap blend weight —
   * flam3's "color speed" one render over; see
   * {@link DEFAULT_SURFACE_COLOR_SPEED} for the endpoints. Inert for every
   * other colorSource, but stored regardless (like {@link paletteId}).
   * Live-reactive.
   */
  colorSpeed: number;
  /**
   * Environment-light strength in [0, 1]: how far the surface
   * render's LIGHT is tinted toward the backdrop sampled along the shading
   * normal, hue only (never brightness) — the render sits IN its background
   * instead of floating in front of it. 0 is the bit-exact identity of the
   * neutral light it replaced. Specular is outside the product on purpose.
   * The default ({@link DEFAULT_SURFACE_ENV_LIGHT}) is deliberately
   * NON-zero, so this is a look change for existing shared links — that
   * is intended, the feature ships on. Live-reactive, like every field
   * here.
   */
  envLight: number;
  /** Solid, checker, or pentagrid floor. */
  floorPattern: SurfaceFloorPattern;
  /** Checker cell width as a fraction of the session ball radius; the
   * pentagrid reads the same knob as its rhombus edge metric. */
  floorTileScale: number;
  /** Emitted floor radiance in linear light. Zero is the legacy floor. */
  floorEmission: number;
  /** The pentagrid floor's sparse authored block. Surface's copy of the
   * scene floor's Penrose details ({@link SceneFloor}): every floor edit
   * writes Solid's copy with it. Absent until authored. */
  floorPentagrid?: Partial<FloorPentagrid>;
  /** Surface's copy of the scene floor's Backdrop tint intent — same
   * sparse rule and same re-derivation as {@link SolidState.floorPaletteTie}. */
  floorPaletteTie?: boolean;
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
   * one writer ({@link setSchedule}) stores absent for depth 0 / empty B —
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
   * {@link setDepthLift} removes it when both amounts return to 0. A
   * nonzero `w` is a flatness input ({@link systemIsNonFlat}).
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
   * ({@link setShapeTrap}) normalizes classic-valued optional fields away,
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
   * absent-means-clear rule). The one writer ({@link setTiling}) stores the spec
   * as authored — lattice cellScale is explicit (no default) and the clip's
   * validation lives in `shapes.ts` — and clearing removes the block. Finite
   * groups and cross-kind changes pop in a morph; two lattice blocks with the
   * same clip interpolate cellScale (`morph.ts`'s `lerpTiling`).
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
   * `buildSphairahedron`, `morph.ts`'s `lerpSphairahedron`). Points draws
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
   * — see `scene.ts`'s `syncBalloonEchoUniforms` and `fractal/balloon-de.ts`'s module doc for the inversion math.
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
   * see `fractal/balloon-de.ts`'s `buildBalloon`, whose `rMult` carries the
   * same meaning). Persisted alongside {@link balloonEcho}
   * — a shared link carries the cave at the size it was authored — and
   * still live per-frame-updatable exactly as before: the "Inflate" replay
   * (`main.ts`'s `onBalloonInflate`) sweeps it every tick via direct
   * reducer + scene calls that bypass the persisted control pipeline
   * entirely (no undo checkpoint or debounced save per sweep frame —
   * exactly like a camera drag: the motion itself is unrecorded, and only
   * wherever the value is LEFT rides the next ordinary debounced save, the
   * same "live per-frame, persisted at rest" shape the orbit camera's own
   * saved pose already has). Range/default single-sourced through
   * {@link PARAM.balloonRadius}; 1.6 sits past the attractor's own extent,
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
   * Points echo (`scene.ts`'s `BALLOON_ECHO_VERTEX`) and the surface
   * inverted-union shell (`fractal/balloon-de.ts`, `surface-material.ts`/
   * `-4d.ts`, `fractal/surface-de-gpu.ts`). Every arm computes
   * `mix(base, balloonTint, balloonTintStrength)` on the shell's BASE
   * COLOUR, before lighting/intensity — see {@link DEFAULT_BALLOON_TINT} for
   * why black — so the shell still shades as geometry instead of
   * flattening into a flat-lit decal. Persisted scene content, the same
   * treatment as {@link balloonEcho}/{@link fogTint}: authored appearance a
   * shared link carries, never a viewer pref. Range/default single-sourced
   * through {@link DEFAULT_BALLOON_TINT}; `persist.ts`'s decoder is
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
   * Range/default single-sourced through {@link PARAM}.balloonTintStrength.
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
   * explorer (see `persist.ts`'s `SceneSnapshot`, which omits this field)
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
   * replaced (see `palette.ts`'s `seedRamp`, a 256-entry ramp), so Custom starts as a
   * tweakable copy of the current look. It persists as one scene field (see
   * `persist.ts`) and survives while unselected, so switching away and back
   * never loses the authored shared gradient.
   *
   * The payload is a full-resolution {@link RampPalette} — the authored form
   * (seeded at 256 entries, edited by operations in `palette-ramp.ts`) and
   * the shape a `.flame` import lands in — or, in a document written before
   * the ramp editor, a legacy 2–8-stop {@link CustomPalette}, which decodes
   * and renders unchanged. The editor converts legacy stops to a ramp only
   * when an edit lands ({@link setCustomPalette} accepts ramps alone), and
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
   * Range/default single-sourced through {@link PARAM}.fogTintStrength.
   * Persists like `fogDensity` — not session-only.
   */
  fogTintStrength: number;
  /**
   * Surface's copy of the scene floor's on/off ({@link SceneFloor}) — the
   * flag Surface and both kinds of Glass read; every floor edit writes it
   * together with Solid's `floorEnabled`. For Surface: an
   * infinite floor beneath the session ball, catching the fractal's
   * penumbra shadow — see `scene.ts`'s `setSurfaceGroundPlane` and
   * `surface-material.ts`'s `SurfaceGroundPlaneSpec`/WGSL `PLANE` arm.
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

/** An IFS needs at least one map. */
export const MIN_TRANSFORMS = 1;
export const DEFAULT_NUM_POINTS = 100_000;
export const MAX_NUM_POINTS = 5_000_000;
export const MIN_NUM_POINTS = 1_000;
/** Preferred-number detents for the renderer Quality slider. */
export const POINT_COUNT_DETENTS = [
  1_000, 2_000, 5_000, 10_000, 20_000, 50_000, 100_000, 200_000, 500_000,
  1_000_000, 2_000_000, 5_000_000,
] as const;
/** Point-size multiplier; 1 renders each style at its authored size. */
export const DEFAULT_POINT_SIZE = 1;
/**
 * Point-size multiplier bounds. `pointSize` scales each render style's
 * authored base size; below the floor points all but vanish, above the
 * ceiling they bloat into a featureless blob. Matches `index.html`'s
 * `pointSizeSlider` range (pinned by ui.test.ts) — the magic 0.25/4 that used
 * to live inline in `persist.ts`'s decoder.
 */
export const MIN_POINT_SIZE = 0.25;
export const MAX_POINT_SIZE = 4;
/** Neutral brightness multiplier for a freshly started flame render. */
export const DEFAULT_FLAME_EXPOSURE = 1;
/**
 * Default iteration budget for a full flame render: enough for a
 * reasonably converged image within a few seconds on typical hardware
 * (chunked across animation frames — see `main.ts`), without the tab
 * stalling on an unbounded accumulation.
 */
export const DEFAULT_FLAME_ITERATIONS = 20_000_000;
export const MIN_FLAME_EXPOSURE = 0.2;
export const MAX_FLAME_EXPOSURE = 4;
export const MIN_FLAME_ITERATIONS = 1_000_000;
/**
 * GPU accumulation measures ~10G iterations/sec on discrete GPUs (the
 * accumulation spike's addendum), so billion-iteration budgets stay
 * interactive. 2B stays under 2^31, so the value is int32-safe everywhere
 * (worker messages, GPU dispatch counts, etc.) without needing a separate
 * "GPU mode" ceiling.
 */
export const MAX_FLAME_ITERATIONS = 2_000_000_000;
/**
 * Detents for the flame Quality slider (`index.html`'s
 * `flameIterationsSlider`), which carries a detent INDEX rather than a raw
 * iteration count — see {@link nearestFlameIterationDetentIndex}. A linear,
 * 1M-step slider spanning [{@link MIN_FLAME_ITERATIONS},
 * {@link MAX_FLAME_ITERATIONS}] would squeeze the entire CPU-practical range
 * (1-100M) into the first ~5% of the slider's travel, since the GPU-practical
 * range now reaches all the way to 2B. A 1-2-5 preferred-number series (the
 * same progression multimeter dials and camera apertures use) instead keeps
 * every decade reachable in the same handful of detents, so both a CPU user
 * dialing in ~20M and a GPU user dialing in ~2B get comparably fine control.
 *
 * First entry equals {@link MIN_FLAME_ITERATIONS}, last equals
 * {@link MAX_FLAME_ITERATIONS}; {@link DEFAULT_FLAME_ITERATIONS} (20M) is
 * `FLAME_ITERATION_DETENTS[4]` — `index.html`'s slider hardcodes that index as
 * its default `value`, guarded by a state.test.ts assertion so the two can
 * never silently drift apart.
 */
export const FLAME_ITERATION_DETENTS = [
  1_000_000, 2_000_000, 5_000_000, 10_000_000, 20_000_000, 50_000_000,
  100_000_000, 200_000_000, 500_000_000, 1_000_000_000, 2_000_000_000,
] as const;

/** Preferred-number detents for the Solid iteration budget. */
export const SOLID_ITERATION_DETENTS = [
  1_000_000, 2_000_000, 5_000_000, 10_000_000, 20_000_000, 50_000_000,
  100_000_000,
] as const;

/**
 * Index of the {@link FLAME_ITERATION_DETENTS} entry closest to `iterations`
 * in LOG space (comparing `|log(iterations) - log(detent)|`, not the raw
 * difference) — log space is what makes a 1-2-5 series feel evenly spaced
 * along the slider, so "nearest" has to be measured the same way an equal
 * step of slider travel is: multiplicatively. Out-of-range input falls out
 * naturally to the first/last index (the nearest detent in log-distance to
 * anything below {@link MIN_FLAME_ITERATIONS} is always the smallest detent,
 * and symmetrically for anything above {@link MAX_FLAME_ITERATIONS}), so
 * there's no separate clamp step.
 *
 * A persisted or shared scene can carry a non-detent value (e.g. an old
 * scene's 37M, from before this slider existed) — `state.flame.iterations`
 * keeps that exact value; only the slider's displayed thumb position snaps to
 * the nearest detent (see `ui.ts`'s `updateLabels`), and the exact value
 * survives until the user actually moves the slider.
 *
 * Non-finite or non-positive input cannot reach this function in practice:
 * every caller clamps through {@link setFlameIterations} first, which pins to
 * [{@link MIN_FLAME_ITERATIONS}, {@link MAX_FLAME_ITERATIONS}] before this
 * ever runs — so, unlike the setters below, this does not defend against
 * `NaN`/`Infinity`/`<= 0`.
 */
export function nearestLogDetentIndex(
  value: number,
  detents: readonly number[],
): number {
  const target = Math.log(value);
  let bestIndex = 0;
  let bestDistance = Infinity;
  for (let i = 0; i < detents.length; i++) {
    const distance = Math.abs(target - Math.log(detents[i]));
    if (distance < bestDistance) {
      bestDistance = distance;
      bestIndex = i;
    }
  }
  return bestIndex;
}

export function nearestFlameIterationDetentIndex(iterations: number): number {
  return nearestLogDetentIndex(iterations, FLAME_ITERATION_DETENTS);
}
/**
 * A moderately "punchy" default — MIN_FLAME_GAMMA (1) is the neutral point
 * that leaves the original log-density curve unreshaped; 2.4 pushes
 * faint/sparse detail brighter, the classic flame look (see TonemapParams.gamma).
 */
export const DEFAULT_FLAME_GAMMA = 2.4;
export const MIN_FLAME_GAMMA = 1;
export const MAX_FLAME_GAMMA = 6;
/** Fully density-scaled color — today's look, before vibrancy existed. */
export const DEFAULT_FLAME_VIBRANCY = 1;
export const MIN_FLAME_VIBRANCY = 0;
export const MAX_FLAME_VIBRANCY = 1;
/**
 * The Highlight power slider's span (`FlameParams.highlightPower`). 1 is
 * what switching the hue-keeping highlight on starts at: the value Electric
 * Sheep genomes commonly carry. 0 keeps a clipping bucket fully saturated;
 * by 4 nearly every clipping bucket reads white, so the slider stops there.
 * An imported value past 4 is kept exactly (flam3 has no cap) — only a
 * slider edit clamps.
 */
export const DEFAULT_FLAME_HIGHLIGHT_POWER = 1;
export const MIN_FLAME_HIGHLIGHT_POWER = 0;
export const MAX_FLAME_HIGHLIGHT_POWER = 4;
/** A modest 2x2 antialiasing oversample — MIN_FLAME_SUPERSAMPLE (1) is what
 * "no supersampling, accumulate straight at display resolution" means. */
export const DEFAULT_FLAME_SUPERSAMPLE = 2;
export const MIN_FLAME_SUPERSAMPLE = 1;
/**
 * Memory is O(supersample^2): a Float64 hits + Float64x3 sumRGB bucket is 32
 * bytes, so 3x at a 1920x1080 accumulation target is already ~597 MB — and
 * that target can be considerably larger than the CSS window size, since
 * `flameRenderSize()` returns the devicePixelRatio-scaled drawing buffer
 * (scene.ts caps the ratio at 2x, so a "1080p" *window* can already mean a
 * ~2160p buffer *before* supersample multiplies it again). This cap alone
 * does not prevent an OOM on a hi-DPI display; the flame worker's
 * device-aware byte-budget guard does that (see `flame-worker-core.ts`'s
 * `flameAccumBudgetBuckets` + `clampSupersampleToBudget`).
 */
export const MAX_FLAME_SUPERSAMPLE = 3;
/**
 * Defaults for the adaptive density-estimation blur (see
 * `flame.ts`'s `DensityEstimatorParams`). estimatorCurve's range and default
 * follow that type's doc ("flam3-ish values sit around 0.3-0.6"); the MIN is
 * a small positive floor, not 0 — `count ** 0` is 1 regardless of count,
 * which would pin every cell at the widest radius and make the whole
 * "adaptive" part of the pass inert.
 */
export const DEFAULT_ESTIMATOR_RADIUS = 6;
export const MIN_ESTIMATOR_RADIUS = 1;
export const MAX_ESTIMATOR_RADIUS = 15;
/** 0 = pin-sharp where well-sampled, flam3's usual choice and this app's default. */
export const DEFAULT_ESTIMATOR_MINIMUM_RADIUS = 0;
export const MIN_ESTIMATOR_MINIMUM_RADIUS = 0;
export const MAX_ESTIMATOR_MINIMUM_RADIUS = 15;
export const DEFAULT_ESTIMATOR_CURVE = 0.4;
export const MIN_ESTIMATOR_CURVE = 0.1;
export const MAX_ESTIMATOR_CURVE = 3;
/**
 * Default flame palette: the classic full-spectrum cosine gradient,
 * so the first flame a user ever renders shows the iridescent structural
 * coloring the feature exists for rather than the flat per-transform hues of
 * `"legacy"`. Both the fresh-session default AND `persist.ts`'s decode
 * fallback for an absent or unrecognized `paletteId`.
 */
export const DEFAULT_FLAME_PALETTE: FlamePaletteId = "spectrum";
/**
 * Solid render defaults and ranges. 192^3 is the detail/memory
 * sweet spot (a 256^3 grid is ~2.4x the memory and allocation risk for a
 * modest sharpness gain); the worker's own byte budget may still clamp the
 * top of this range on constrained devices (see `voxel-worker-core.ts`).
 *
 * The ceiling (512) matches the desktop budget ceiling: the exact peak for
 * retained density/RGB, packed RGBA8, and its conservative max hierarchy
 * (`voxelResolutionMemoryByteLength(512)`, about 2.52 GiB). Thus a desktop
 * reporting (or assumed to have) 8+ GiB can run the slider's full range
 * untouched. Weaker devices asking for more than their own budget are
 * proactively clamped by exact byte accounting and shown the "Reduced to
 * N³" note (`resolutionNote`).
 */
export const DEFAULT_SOLID_RESOLUTION = 192;
export const MIN_SOLID_RESOLUTION = 64;
export const MAX_SOLID_RESOLUTION = 512;
/** Same iteration economics as the flame: the grid has a comparable bucket
 * count to a 2D histogram, so the same default converges similarly fast. */
export const DEFAULT_SOLID_ITERATIONS = 20_000_000;
export const MIN_SOLID_ITERATIONS = 1_000_000;
export const MAX_SOLID_ITERATIONS = 100_000_000;
/** Low enough that mid-density structure survives, high enough that a lone
 * stray hit doesn't read as a solid floating speck. */
export const DEFAULT_SOLID_THRESHOLD = 0.3;
export const MIN_SOLID_THRESHOLD = 0.02;
export const MAX_SOLID_THRESHOLD = 0.95;
export const DEFAULT_SOLID_LIGHT_AZIMUTH = 135;
export const MIN_SOLID_LIGHT_AZIMUTH = -180;
export const MAX_SOLID_LIGHT_AZIMUTH = 180;
/** Elevation floors at 5° (not 0°): a perfectly horizontal light makes the
 * shadow ray graze the whole volume and everything reads as shadowed. */
export const DEFAULT_SOLID_LIGHT_ELEVATION = 50;
export const MIN_SOLID_LIGHT_ELEVATION = 5;
export const MAX_SOLID_LIGHT_ELEVATION = 85;
/** Capped at 0.8, not 1: full ambient would erase the diffuse term (and with
 * it every cue this mode exists to provide). */
export const DEFAULT_SOLID_AMBIENT = 0.25;
export const MIN_SOLID_AMBIENT = 0;
export const MAX_SOLID_AMBIENT = 0.8;
/** Solid's presentation additions are compatibility-off by default. Their
 * numeric spans deliberately reuse Surface's ranges below. */
export const DEFAULT_SOLID_ENV_LIGHT = 0;
export const DEFAULT_SOLID_FLOOR_ENABLED = false;
export const DEFAULT_SOLID_FLOOR_PATTERN: SurfaceFloorPattern = "solid";
export const DEFAULT_SOLID_FLOOR_TILE_SCALE = 0.64;
export const DEFAULT_SOLID_FLOOR_EMISSION = 0;
/** Per-level decay of the surface render's orbit-trap color blend —
 * flam3's "color speed", one render over. 0.5 is the classic
 * halving the blend shipped with; 0 paints each top-level copy a
 * single pure color; 1 weighs every descent level equally (maximum
 * blending). */
export const DEFAULT_SURFACE_COLOR_SPEED = 0.5;
export const MIN_SURFACE_COLOR_SPEED = 0;
export const MAX_SURFACE_COLOR_SPEED = 1;
/** Surface depth-of-field is opt-in; false preserves the legacy image. */
export const DEFAULT_SURFACE_DEPTH_OF_FIELD = false;
/** Environment-light strength: how far the surface render's light
 * is tinted toward the backdrop sampled along the shading normal. 0 is a
 * bit-exact identity — the neutral light it replaced. The default is
 * deliberately NON-zero, so this is a look change for scenes encoded before
 * the control existed: an existing shared link renders slightly differently
 * now, and that is intended — the feature ships on.
 *
 * 0.35 IS A MEASURED VALUE, not a guess. The first cut tinted the AMBIENT
 * term alone and was measured INVISIBLE at strength 1 — the maximum — on
 * both built-in backdrops (headless SwiftShader A/B on mandelboxKifs;
 * docs/surface-glsl-tracers.md carries the numbers). Ambient is a quarter
 * of the light and the dark/haze stop pairs are near the same hue, so
 * restricting the tint to it left nothing to see. Tinting the whole lit
 * term reads at this strength without swamping the albedo. */
export const DEFAULT_SURFACE_ENV_LIGHT = 0.35;
export const MIN_SURFACE_ENV_LIGHT = 0;
export const MAX_SURFACE_ENV_LIGHT = 1;
export const DEFAULT_SURFACE_FLOOR_TILE_SCALE = 0.64;
export const MIN_SURFACE_FLOOR_TILE_SCALE = 0.1;
export const MAX_SURFACE_FLOOR_TILE_SCALE = 2;
export const DEFAULT_SURFACE_FLOOR_EMISSION = 0;
export const MIN_SURFACE_FLOOR_EMISSION = 0;
export const MAX_SURFACE_FLOOR_EMISSION = 4;
/**
 * Default solid-render palette: the same spectrum gradient as
 * {@link DEFAULT_FLAME_PALETTE}, for one coherent default look across both
 * converging renders. Like the flame default, this is both the
 * fresh-session default AND `persist.ts`'s decode fallback for an absent or
 * unrecognized `paletteId`.
 */
export const DEFAULT_SOLID_PALETTE: FlamePaletteId = "spectrum";
/**
 * Default ramp palette for the explorer's height/radius color modes
 * — `"legacy"`, the built-in blue→green→red / warm→cool ramps. Deliberately
 * NOT a gradient, unlike {@link DEFAULT_FLAME_PALETTE} /
 * {@link DEFAULT_SOLID_PALETTE}: the built-in coordinate ramps are a
 * designed default look in their own right, so the gradient override stays
 * opt-in. Both the fresh-session default AND `persist.ts`'s decode fallback
 * for an absent or unrecognized `rampPaletteId`.
 */
export const DEFAULT_RAMP_PALETTE: FlamePaletteId = "legacy";
/** 1 = off: today's unreplicated system, unchanged until symmetry is turned on. */
export const DEFAULT_SYMMETRY_ORDER = 1;
export const MIN_SYMMETRY_ORDER = 1;
/**
 * 12 is the ceiling because `effectiveSymmetryOrder` in `chaos-game.ts`
 * already clamps the actually-used order down to fit `MAX_TRANSFORMS` (256),
 * and 12 is exactly enough for e.g. a 20-map preset's 12-fold symmetry
 * (20*12=240<=256) without silently losing a value a shared URL might carry.
 * The UI slider spans this same range — it used to cap at 9,
 * so a shared link at 10-12 was silently rewritten the moment the slider
 * was touched.
 */
export const MAX_SYMMETRY_ORDER = 12;
/**
 * The plane the kaleidoscope turns in by default. `"xz"` is the
 * legacy default axis `"y"` under the new vocabulary — the SAME rotation
 * (see `chaos-game.ts`'s `symmetryRotation`), so this default did not move
 * when the field was renamed. Both the fresh-session default AND
 * `persist.ts`'s decode fallback for an absent/unrecognized `plane` (and for
 * an unrecognized legacy `axis`).
 */
export const DEFAULT_SYMMETRY_PLANE: SymmetryPlane = "xz";
/**
 * The kaleidoscope's default TWIST: `0`, a simple rotation — what
 * every document written before the field existed means, and the only value
 * the 3D paths ever see. Ranges `[0, MAX_SYMMETRY_ORDER - 1]` because copy
 * `k`'s second angle is `2π·k·twist / order`, so `order` twists is a full
 * turn and only values below the order are distinct; `persist.ts` tightens
 * the ceiling to the DOCUMENT's own order on decode.
 */
export const DEFAULT_SYMMETRY_TWIST = 0;
export const MIN_SYMMETRY_TWIST = 0;
export const MAX_SYMMETRY_TWIST = MAX_SYMMETRY_ORDER - 1;
/**
 * Manual brightness multiplier for the glow render style, applied on
 * top of the density-adaptive auto-exposure computed every frame in
 * `main.ts` (see `exposure.ts`'s `glowExposure`). Local density can vary by
 * orders of magnitude in ways that the coarse, average-density estimate can't
 * see, so this is the user's manual override; 1 = neutral (auto-exposure
 * alone, unchanged).
 */
export const DEFAULT_GLOW_BRIGHTNESS = 1;
export const MIN_GLOW_BRIGHTNESS = 0.1;
export const MAX_GLOW_BRIGHTNESS = 3;
/**
 * Color-contrast exponent defaults and range — see
 * `AppState.colorGamma`. `1` is neutral (today's linear mapping).
 * Log-symmetric around 1 (`MIN_COLOR_GAMMA === 1 / MAX_COLOR_GAMMA`) so the
 * UI's log-scale slider puts neutral exactly at its center; 5 is generous
 * enough to sharply favor either end of a coordinate's range without ever
 * fully collapsing the other end to a single color.
 */
export const DEFAULT_COLOR_GAMMA = 1;
export const MIN_COLOR_GAMMA = 0.2;
export const MAX_COLOR_GAMMA = 5;
/**
 * Default 4D color mode: the original diverging blue/orange w
 * ramp, so pre-existing scenes (whose links never carried the field) render
 * exactly as before this option existed.
 */
export const DEFAULT_FOUR_D_COLOR: FourDColorMode = "wBlueOrange";
/**
 * 4D per-map extension ranges — see `fractal/types.ts`'s
 * `WExtension`. The editor's sliders span these, and `persist.ts` clamps the
 * angles, shears and the scale CEILING to them on decode.
 *
 * POSITION AND THE SCALE FLOOR ARE SLIDER SPANS, NOT THE DOMAIN. The exact
 * box widens past `MIN`/`MAX_W_POSITION` and below `MIN_W_SCALE` (down to 0,
 * a flat axis), as the 3D rows do, so the wire accepts any finite position
 * and any magnitude up to `MAX_W_SCALE`.
 *
 * `MIN`/`MAX_W_POSITION`, `_SCALE`, and `_ANGLE` are the retired 4D per-map
 * editor's slider ranges (`index.html`'s `fourDPosWSlider`/`fourDScaleWSlider`
 * /`fourDRotXWSlider` (`YW`/`ZW`)): position ±1.5, scale 0.05-1.5, and the
 * three w-mixing plane angles ±180° — stored here in radians (±π), matching
 * how every other angle in this codebase is represented once off a slider.
 * `MIN`/`MAX_W_SHEAR` has no retired slider to inherit from, so it instead
 * matches the 3D shear channel's own range (`ui.ts`'s `CHANNELS.shear`, ±2).
 * `w.scale`'s bounds apply to its MAGNITUDE only: the sign is
 * a 4D reflection, expressed in the editor as a magnitude slider plus a
 * Mirror W toggle (the 3D scale channel's pattern one dimension up) and
 * preserved by `persist.ts`'s sign-preserving clamp (`decodeWScale`).
 */
export const MIN_W_POSITION = -1.5;
export const MAX_W_POSITION = 1.5;
export const MIN_W_SCALE = 0.05;
export const MAX_W_SCALE = 1.5;
export const MIN_W_ANGLE = -Math.PI;
export const MAX_W_ANGLE = Math.PI;
export const MIN_W_SHEAR = -2;
export const MAX_W_SHEAR = 2;
/**
 * Balloon echo radius range/default — see
 * {@link AppState.balloonRadius}. Persisted scene content: `persist.ts`
 * clamps a decoded value into this exact range via {@link PARAM}, the same
 * clamp {@link setBalloonRadius} applies to a live edit. The numbers
 * themselves predate persistence and need no revisiting:
 * {@link DEFAULT_BALLOON_RADIUS} (1.6) sits past the attractor's own
 * extent (`rMult = 1` touches it) — the "rest" pose the Inflate replay
 * (`main.ts`) sweeps toward. The floor (0.05) is a visibly crumpled
 * near-center ball; the ceiling (2.5) keeps the echo's shell comfortably
 * inside `BALLOON_FAR_CAP_RHO`'s march cap (`fractal/balloon-de.ts`) at
 * every slider position.
 */
export const DEFAULT_BALLOON_RADIUS = 1.6;
export const MIN_BALLOON_RADIUS = 0.05;
export const MAX_BALLOON_RADIUS = 2.5;
/**
 * Balloon tint default — see {@link AppState.balloonTint}. At
 * {@link DEFAULT_BALLOON_TINT_STRENGTH} (0) the colour is inert whatever it
 * is, exactly as {@link DEFAULT_FOG_TINT}'s own doc says of white, so this
 * value is chosen for what it does at NONZERO strength rather than for the
 * identity: `mix(base, black, s)` is `base * (1 - s)`, so the strength
 * slider ALONE reads as a DIMMER until the user picks a colour. That is the
 * "dimmer" half of the balloon-tint ask, bought from the tint pair instead
 * of a third slider — and it is why promoting `scene.ts`'s
 * `BALLOON_ECHO_DIM` was refused: one shared brightness field would have
 * had to carry two different "today" values (0.5 in the additive-points
 * echo, 1.0 in the lit-surface shell), so no single default could be
 * byte-identical in both arms, where strength 0 is.
 */
export const DEFAULT_BALLOON_TINT = "#000000";
/**
 * Balloon tint blend strength range/default — see
 * {@link AppState.balloonTintStrength}. `0` is the untinted identity:
 * `mix(base, balloonTint, 0)` is exactly `base` in every arm, matching
 * today's balloon rendering bit-exactly regardless of what
 * {@link DEFAULT_BALLOON_TINT} decodes to — the same shape as
 * {@link DEFAULT_FOG_TINT_STRENGTH}. `1` fully replaces the shell's base
 * colour with {@link AppState.balloonTint}.
 */
export const DEFAULT_BALLOON_TINT_STRENGTH = 0;
export const MIN_BALLOON_TINT_STRENGTH = 0;
export const MAX_BALLOON_TINT_STRENGTH = 1;
/**
 * Depth-fog density range/default — see
 * {@link AppState.fogDensity}. `1` is the neutral default: it reproduces the
 * fixed fog band every renderer used before this control existed — the
 * points explorer's `updateFog` arithmetic is unchanged at `d = 1`, and the
 * GLSL/WGSL fog terms multiply the traveled distance by density INSIDE the
 * term, so `1` is an identity multiply there too. `0` disables depth fog
 * outright (see `scene.ts`'s `updateFog` for how the fog-bearing styles
 * honor that without touching `setRenderStyle`'s own fog on/off switching).
 * `2.5` thickens the atmosphere to a still-legible haze rather than a total
 * whiteout.
 */
export const DEFAULT_FOG_DENSITY = 1;
export const MIN_FOG_DENSITY = 0;
export const MAX_FOG_DENSITY = 2.5;
/**
 * Fog tint default — see {@link AppState.fogTint}. White is the
 * identity color: paired with {@link DEFAULT_FOG_TINT_STRENGTH} (0), the
 * `mix` every fog-bearing renderer applies collapses to its own derived
 * target regardless of `fogTint`'s exact value, so this is what an
 * absent document — or one predating these controls — decodes to.
 */
export const DEFAULT_FOG_TINT = "#ffffff";
/**
 * Fog tint strength range/default — see
 * {@link AppState.fogTintStrength}. `0` is the untinted identity: every
 * fog-bearing renderer's blend collapses to its own derived target
 * unchanged, matching the pre-control fog rendering bit-exactly. `1` fully
 * replaces the derived target with {@link AppState.fogTint}.
 */
export const DEFAULT_FOG_TINT_STRENGTH = 0;
export const MIN_FOG_TINT_STRENGTH = 0;
export const MAX_FOG_TINT_STRENGTH = 1;

/**
 * The range knowledge for one tunable numeric parameter, single-sourced so the
 * clamping setters below and `persist.ts`'s strict decode boundary share ONE
 * declaration of each field's bounds (and rounding/snapping behavior) instead
 * of re-inlining `Math.max(MIN, Math.min(MAX, v))` at every site. This extends
 * the codebase's enum single-source discipline (`COLOR_MODES` → type +
 * validator) from strings to numbers: {@link PARAM} is the table, and
 * {@link clampToSpec} is the shared consumer both sides call.
 *
 * The individual `MIN_/MAX_/DEFAULT_` constants above remain the documented,
 * importable home for each literal value (and every existing call site and
 * test keeps using them); {@link PARAM} merely gathers them into the
 * `{ min, max, default, round?, snap? }` shape `clampToSpec` needs, adding the
 * per-field `round`/`snap` behavior that the spec centralizes instead of each
 * setter hard-coding it. No range literal is written twice.
 */
export interface ParamSpec {
  readonly min: number;
  readonly max: number;
  readonly default: number;
  /**
   * Round the clamped result to the nearest integer — for parameters whose
   * state must be whole (iteration budgets, the supersample factor, the
   * symmetry order), matching what those setters did with an outer
   * `Math.round`.
   */
  readonly round?: boolean;
  /**
   * Snap to the nearest multiple of this step BEFORE clamping — the solid
   * grid's voxel step, where memory is O(n³) so only stepped resolutions are
   * offered. Applied first (exactly as `setSolidResolution` did) so the clamp
   * still guarantees the final value lands within `[min, max]`.
   */
  readonly snap?: number;
}

/**
 * Snap (if the spec asks), clamp into `[min, max]`, then round (if the spec
 * asks) — the one clamp implementation every numeric setter and the persist
 * decoders share. Ordering matches the hand-written chains it replaces:
 * `setSolidResolution` snapped to the voxel step and THEN clamped, and the
 * integer setters clamped and THEN rounded.
 */
export function clampToSpec(spec: ParamSpec, value: number): number {
  const snapped =
    spec.snap !== undefined ? Math.round(value / spec.snap) * spec.snap : value;
  const clamped = clamp(snapped, spec.min, spec.max);
  return spec.round ? Math.round(clamped) : clamped;
}

/**
 * Single source of range knowledge for every tunable numeric parameter (see
 * {@link ParamSpec}). Keyed by the parameter name; `state.ts`'s setters and
 * `persist.ts`'s decoders both consume these via {@link clampToSpec}, and
 * `index.html`'s slider `min`/`max` attributes are pinned against the matching
 * entries by a test (see ui.test.ts).
 *
 * `numPoints.min` is `0` — the DATA floor, deliberately below the UI slider's
 * own {@link MIN_NUM_POINTS} (1000) floor: `persist.ts` has always accepted an
 * empty-to-huge cloud from a shared link (pinned by persist.test.ts), and a
 * crafted sub-1000 count survives decode exactly the way an off-detent flame
 * iteration count does — the slider just snaps its thumb for display until the
 * user next drags it. The log-scaled slider needs a positive floor (log 0 is
 * −∞), which is why `MIN_NUM_POINTS` exists as a separate, higher bound.
 */
/**
 * Identity helper that pins each entry's type to {@link ParamSpec} while
 * INFERRING the key set. Typing the values as `ParamSpec` widens `min`/`max`/
 * `default` to plain `number` (the source constants are `const` literals like
 * `2.4`, whose narrow types would otherwise leak through property access and
 * fight ordinary numeric reassignment in the decoders); inferring `K` keeps
 * `PARAM.<name>` typo-checked, unlike a bare `Record<string, ParamSpec>`.
 */
function defineParams<K extends string>(
  specs: Record<K, ParamSpec>,
): Record<K, ParamSpec> {
  return specs;
}

export const PARAM = defineParams({
  numPoints: { min: 0, max: MAX_NUM_POINTS, default: DEFAULT_NUM_POINTS },
  pointSize: {
    min: MIN_POINT_SIZE,
    max: MAX_POINT_SIZE,
    default: DEFAULT_POINT_SIZE,
  },
  colorGamma: {
    min: MIN_COLOR_GAMMA,
    max: MAX_COLOR_GAMMA,
    default: DEFAULT_COLOR_GAMMA,
  },
  flameExposure: {
    min: MIN_FLAME_EXPOSURE,
    max: MAX_FLAME_EXPOSURE,
    default: DEFAULT_FLAME_EXPOSURE,
  },
  flameIterations: {
    min: MIN_FLAME_ITERATIONS,
    max: MAX_FLAME_ITERATIONS,
    default: DEFAULT_FLAME_ITERATIONS,
    round: true,
  },
  flameGamma: {
    min: MIN_FLAME_GAMMA,
    max: MAX_FLAME_GAMMA,
    default: DEFAULT_FLAME_GAMMA,
  },
  flameVibrancy: {
    min: MIN_FLAME_VIBRANCY,
    max: MAX_FLAME_VIBRANCY,
    default: DEFAULT_FLAME_VIBRANCY,
  },
  flameHighlightPower: {
    min: MIN_FLAME_HIGHLIGHT_POWER,
    max: MAX_FLAME_HIGHLIGHT_POWER,
    default: DEFAULT_FLAME_HIGHLIGHT_POWER,
  },
  flameSupersample: {
    min: MIN_FLAME_SUPERSAMPLE,
    max: MAX_FLAME_SUPERSAMPLE,
    default: DEFAULT_FLAME_SUPERSAMPLE,
    round: true,
  },
  estimatorRadius: {
    min: MIN_ESTIMATOR_RADIUS,
    max: MAX_ESTIMATOR_RADIUS,
    default: DEFAULT_ESTIMATOR_RADIUS,
  },
  estimatorMinimumRadius: {
    min: MIN_ESTIMATOR_MINIMUM_RADIUS,
    max: MAX_ESTIMATOR_MINIMUM_RADIUS,
    default: DEFAULT_ESTIMATOR_MINIMUM_RADIUS,
  },
  estimatorCurve: {
    min: MIN_ESTIMATOR_CURVE,
    max: MAX_ESTIMATOR_CURVE,
    default: DEFAULT_ESTIMATOR_CURVE,
  },
  solidResolution: {
    min: MIN_SOLID_RESOLUTION,
    max: MAX_SOLID_RESOLUTION,
    default: DEFAULT_SOLID_RESOLUTION,
    snap: VOXEL_RESOLUTION_STEP,
  },
  solidIterations: {
    min: MIN_SOLID_ITERATIONS,
    max: MAX_SOLID_ITERATIONS,
    default: DEFAULT_SOLID_ITERATIONS,
    round: true,
  },
  solidThreshold: {
    min: MIN_SOLID_THRESHOLD,
    max: MAX_SOLID_THRESHOLD,
    default: DEFAULT_SOLID_THRESHOLD,
  },
  solidLightAzimuth: {
    min: MIN_SOLID_LIGHT_AZIMUTH,
    max: MAX_SOLID_LIGHT_AZIMUTH,
    default: DEFAULT_SOLID_LIGHT_AZIMUTH,
  },
  solidLightElevation: {
    min: MIN_SOLID_LIGHT_ELEVATION,
    max: MAX_SOLID_LIGHT_ELEVATION,
    default: DEFAULT_SOLID_LIGHT_ELEVATION,
  },
  solidAmbient: {
    min: MIN_SOLID_AMBIENT,
    max: MAX_SOLID_AMBIENT,
    default: DEFAULT_SOLID_AMBIENT,
  },
  solidEnvLight: {
    min: MIN_SURFACE_ENV_LIGHT,
    max: MAX_SURFACE_ENV_LIGHT,
    default: DEFAULT_SOLID_ENV_LIGHT,
  },
  solidFloorTileScale: {
    min: MIN_SURFACE_FLOOR_TILE_SCALE,
    max: MAX_SURFACE_FLOOR_TILE_SCALE,
    default: DEFAULT_SOLID_FLOOR_TILE_SCALE,
  },
  solidFloorEmission: {
    min: MIN_SURFACE_FLOOR_EMISSION,
    max: MAX_SURFACE_FLOOR_EMISSION,
    default: DEFAULT_SOLID_FLOOR_EMISSION,
  },
  // Surface render lighting is the SAME physical quantity as the
  // solid render's lighting just above (a horizontal light angle, a height
  // above the horizon, a fill-light floor) — these three reuse the solid
  // MIN_/MAX_/DEFAULT_ constants directly rather than redeclaring identical
  // ranges under a new name.
  surfaceLightAzimuth: {
    min: MIN_SOLID_LIGHT_AZIMUTH,
    max: MAX_SOLID_LIGHT_AZIMUTH,
    default: DEFAULT_SOLID_LIGHT_AZIMUTH,
  },
  surfaceLightElevation: {
    min: MIN_SOLID_LIGHT_ELEVATION,
    max: MAX_SOLID_LIGHT_ELEVATION,
    default: DEFAULT_SOLID_LIGHT_ELEVATION,
  },
  surfaceAmbient: {
    min: MIN_SOLID_AMBIENT,
    max: MAX_SOLID_AMBIENT,
    default: DEFAULT_SOLID_AMBIENT,
  },
  surfaceColorSpeed: {
    min: MIN_SURFACE_COLOR_SPEED,
    max: MAX_SURFACE_COLOR_SPEED,
    default: DEFAULT_SURFACE_COLOR_SPEED,
  },
  surfaceEnvLight: {
    min: MIN_SURFACE_ENV_LIGHT,
    max: MAX_SURFACE_ENV_LIGHT,
    default: DEFAULT_SURFACE_ENV_LIGHT,
  },
  surfaceLensBlur: {
    min: 0,
    max: REAL_LIGHT_LENS_MOST_BLUR,
    default: REAL_LIGHT_LENS_BLUR,
  },
  surfaceFloorTileScale: {
    min: MIN_SURFACE_FLOOR_TILE_SCALE,
    max: MAX_SURFACE_FLOOR_TILE_SCALE,
    default: DEFAULT_SURFACE_FLOOR_TILE_SCALE,
  },
  surfaceFloorEmission: {
    min: MIN_SURFACE_FLOOR_EMISSION,
    max: MAX_SURFACE_FLOOR_EMISSION,
    default: DEFAULT_SURFACE_FLOOR_EMISSION,
  },
  symmetryOrder: {
    min: MIN_SYMMETRY_ORDER,
    max: MAX_SYMMETRY_ORDER,
    default: DEFAULT_SYMMETRY_ORDER,
    round: true,
  },
  symmetryTwist: {
    min: MIN_SYMMETRY_TWIST,
    max: MAX_SYMMETRY_TWIST,
    default: DEFAULT_SYMMETRY_TWIST,
    round: true,
  },
  glowBrightness: {
    min: MIN_GLOW_BRIGHTNESS,
    max: MAX_GLOW_BRIGHTNESS,
    default: DEFAULT_GLOW_BRIGHTNESS,
  },
  balloonRadius: {
    min: MIN_BALLOON_RADIUS,
    max: MAX_BALLOON_RADIUS,
    default: DEFAULT_BALLOON_RADIUS,
  },
  balloonTintStrength: {
    min: MIN_BALLOON_TINT_STRENGTH,
    max: MAX_BALLOON_TINT_STRENGTH,
    default: DEFAULT_BALLOON_TINT_STRENGTH,
  },
  fogDensity: {
    min: MIN_FOG_DENSITY,
    max: MAX_FOG_DENSITY,
    default: DEFAULT_FOG_DENSITY,
  },
  fogTintStrength: {
    min: MIN_FOG_TINT_STRENGTH,
    max: MAX_FOG_TINT_STRENGTH,
    default: DEFAULT_FOG_TINT_STRENGTH,
  },
});

export function initialState(panelOpen: boolean): AppState {
  return {
    transforms: defaultTransforms(),
    numPoints: DEFAULT_NUM_POINTS,
    pointSize: DEFAULT_POINT_SIZE,
    selectedTransform: null,
    showGuides: true,
    colorMode: "transform",
    colorGamma: DEFAULT_COLOR_GAMMA,
    rampPaletteId: DEFAULT_RAMP_PALETTE,
    fourDColor: DEFAULT_FOUR_D_COLOR,
    fourDDepthFade: false,
    renderStyle: "depthFade",
    autoUpdate: true,
    morphDetail: "adaptive",
    adaptiveResolution: true,
    balloonEcho: false,
    balloonRadius: DEFAULT_BALLOON_RADIUS,
    balloonPaletteId: DEFAULT_BALLOON_PALETTE,
    balloonTint: DEFAULT_BALLOON_TINT,
    balloonTintStrength: DEFAULT_BALLOON_TINT_STRENGTH,
    exportScale: 1,
    panelOpen,
    flame: {
      exposure: DEFAULT_FLAME_EXPOSURE,
      iterations: DEFAULT_FLAME_ITERATIONS,
      gamma: DEFAULT_FLAME_GAMMA,
      vibrancy: DEFAULT_FLAME_VIBRANCY,
      supersample: DEFAULT_FLAME_SUPERSAMPLE,
      estimatorRadius: DEFAULT_ESTIMATOR_RADIUS,
      estimatorMinimumRadius: DEFAULT_ESTIMATOR_MINIMUM_RADIUS,
      estimatorCurve: DEFAULT_ESTIMATOR_CURVE,
      paletteId: DEFAULT_FLAME_PALETTE,
    },
    solid: {
      resolution: DEFAULT_SOLID_RESOLUTION,
      iterations: DEFAULT_SOLID_ITERATIONS,
      threshold: DEFAULT_SOLID_THRESHOLD,
      lightAzimuth: DEFAULT_SOLID_LIGHT_AZIMUTH,
      lightElevation: DEFAULT_SOLID_LIGHT_ELEVATION,
      ambient: DEFAULT_SOLID_AMBIENT,
      envLight: DEFAULT_SOLID_ENV_LIGHT,
      floorEnabled: DEFAULT_SOLID_FLOOR_ENABLED,
      floorPattern: DEFAULT_SOLID_FLOOR_PATTERN,
      floorTileScale: DEFAULT_SOLID_FLOOR_TILE_SCALE,
      floorEmission: DEFAULT_SOLID_FLOOR_EMISSION,
      paletteId: DEFAULT_SOLID_PALETTE,
    },
    surface: {
      antialiasSamples: DEFAULT_SURFACE_ANTIALIAS_SAMPLES,
      depthOfField: DEFAULT_SURFACE_DEPTH_OF_FIELD,
      lightAzimuth: DEFAULT_SOLID_LIGHT_AZIMUTH,
      lightElevation: DEFAULT_SOLID_LIGHT_ELEVATION,
      ambient: DEFAULT_SOLID_AMBIENT,
      colorSource: "transform",
      paletteId: DEFAULT_SOLID_PALETTE,
      colorSpeed: DEFAULT_SURFACE_COLOR_SPEED,
      envLight: DEFAULT_SURFACE_ENV_LIGHT,
      floorPattern: "solid",
      floorTileScale: DEFAULT_SURFACE_FLOOR_TILE_SCALE,
      floorEmission: DEFAULT_SURFACE_FLOOR_EMISSION,
    },
    renderMode: "points",
    symmetry: { order: DEFAULT_SYMMETRY_ORDER, plane: DEFAULT_SYMMETRY_PLANE },
    glowBrightness: DEFAULT_GLOW_BRIGHTNESS,
    background: { mode: "dark" },
    fogDensity: DEFAULT_FOG_DENSITY,
    fogTint: DEFAULT_FOG_TINT,
    fogTintStrength: DEFAULT_FOG_TINT_STRENGTH,
    groundPlane: false,
  };
}

export function addTransform(
  state: AppState,
  rng: Rng = Math.random,
): AppState {
  return { ...state, transforms: appendTransform(state.transforms, rng) };
}

export function removeTransform(state: AppState): AppState {
  if (state.transforms.length <= MIN_TRANSFORMS) return state;
  const transforms = state.transforms.slice(0, -1);
  // Drop the selection if it pointed at the transform we just removed.
  const selectedTransform =
    state.selectedTransform === state.transforms.length - 1
      ? null
      : state.selectedTransform;
  return { ...state, transforms, selectedTransform };
}

export function selectTransform(
  state: AppState,
  index: number | "final" | null,
): AppState {
  return { ...state, selectedTransform: index };
}

/** Replace the whole system (presets) and return to camera mode. */
export function setTransforms(
  state: AppState,
  transforms: Transform[],
): AppState {
  return { ...state, transforms, selectedTransform: null };
}

/**
 * Update a single transform's geometry, preserving its id. A plain object
 * spread over the patch: every field genuinely PRESENT on `geometry`
 * replaces the transform's own, including `w` (the optional 4D extension,
 * see `WExtension`'s docs). The single editor (`ui.ts`) always
 * emits every other field but includes `w` only when its own working copy is
 * non-empty, so an ordinary edit that never touched the 4D group carries no
 * `w` key at all — this spread then leaves an existing `w` block untouched.
 * Full replacement, never a field-by-field merge, happens only when the
 * caller actually supplies a `w`.
 *
 * The two optional structural-color fields ride the same discipline: the
 * editor emits `colorIndex`/`colorSpeed` only once their sliders have actually
 * been moved, so this spread preserves absence — which is what keeps an
 * unauthored map on its derived palette slot through any other edit.
 * Finish and surfacePattern use the same whole-field replacement: the editor
 * supplies a cloned authored block, or explicit `undefined` when returning to
 * Classic/None so the old optional block is actually cleared by the spread.
 */
export function updateTransform(
  state: AppState,
  index: number,
  geometry: Pick<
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
    | "post"
  >,
): AppState {
  const transforms = state.transforms.map((t, i) =>
    i === index ? { ...t, ...geometry } : t,
  );
  return { ...state, transforms };
}

/** Set or clear one map's condensation-shape emitter. Clearing deletes the
 * optional field outright (rather than storing `undefined`), preserving the
 * document model's absent-means-classic contract for subsequent edits and
 * persistence. */
export function setTransformEmitter(
  state: AppState,
  index: number,
  emitter: ShapeSpec | null,
): AppState {
  const transforms = state.transforms.map((transform, i): Transform => {
    if (i !== index) return transform;
    if (emitter) return { ...transform, emitter };
    const next = { ...transform };
    delete next.emitter;
    return next;
  });
  return { ...state, transforms };
}

/**
 * Enable/replace the final transform, or clear it with `null`. Stored as
 * `undefined` when cleared so it drops out of the persisted snapshot entirely.
 */
export function setFinalTransform(
  state: AppState,
  finalTransform: Transform | null,
): AppState {
  return { ...state, finalTransform: finalTransform ?? undefined };
}

/**
 * Strip one system-B entry to the affine-only shape the schedule stores
 * (`types.ts`'s {@link HybridSchedule}: position/rotation/scale, shear when
 * non-zero, weight when non-1 — no variations, no `w`, no chaos, no
 * color/finish fields). The one strip definition every B producer funnels
 * through ({@link setSchedule} applies it to whatever source the picker
 * chose), so a preset, a saved scene and a current-system snapshot all
 * store the identical vocabulary and `persist.ts`'s affine-only codec leg
 * never meets a field it would drop.
 */
export function stripScheduleTransform(t: Transform, id: number): Transform {
  const stripped: Transform = {
    id,
    position: [...t.position],
    rotation: [...t.rotation],
    scale: [...t.scale],
  };
  if (t.shear && t.shear.some((v) => v !== 0)) stripped.shear = [...t.shear];
  if (t.weight !== undefined && t.weight !== 1) stripped.weight = t.weight;
  return stripped;
}

/**
 * Install/replace the scheduled-hybrid post-word block, or clear it with
 * `null`. THE DOCUMENT RULE LIVES HERE: entries are stripped to affine-only
 * ({@link stripScheduleTransform}), depth floors to an integer and clamps
 * into 1..{@link MAX_SCHEDULE_DEPTH}, and a depth of 0 or below — or an
 * empty B list — stores ABSENT (`undefined`, the classic-removal rule), so
 * the persisted snapshot of an unauthored scene stays byte-identical and
 * `chaos-game.ts`'s `resolveScheduleDepth` can never see a half-formed
 * block from this app's own state.
 */
export function setSchedule(
  state: AppState,
  schedule: { transforms: Transform[]; depth: number } | null,
): AppState {
  if (!schedule || schedule.transforms.length === 0) {
    return { ...state, schedule: undefined };
  }
  const depth = Math.min(
    Math.floor(Number.isFinite(schedule.depth) ? schedule.depth : 0),
    MAX_SCHEDULE_DEPTH,
  );
  if (depth <= 0) return { ...state, schedule: undefined };
  return {
    ...state,
    schedule: {
      transforms: schedule.transforms.map(stripScheduleTransform),
      depth,
    },
  };
}

/**
 * Move the schedule's depth slider: re-installs the current block at the
 * new depth through {@link setSchedule}'s one domain (so 0 removes the
 * block — the classic-removal rule — and out-of-range clamps). A no-op
 * without a block: depth is a property OF the post-word, and there is
 * nothing for a bare depth to mean before a B system is chosen.
 */
export function setScheduleDepth(state: AppState, depth: number): AppState {
  if (!state.schedule) return state;
  return setSchedule(state, { ...state.schedule, depth });
}

/**
 * Set Surface condensation's inclusive word-depth band. Finite endpoints are
 * floored, clamped nonnegative, and sorted by the shared resolver. The full
 * range (0..unbounded) is stored as absence so documents predating the field
 * and documents whose user never narrowed the levels encode identically.
 */
export function setCondensationDepthBand(
  state: AppState,
  band: CondensationDepthBand | null,
): AppState {
  if (!band) return { ...state, condensationDepthBand: undefined };
  const resolved = resolveCondensationDepthBand(band);
  const normalized: CondensationDepthBand = {};
  if (resolved.minDepth > 0) normalized.minDepth = resolved.minDepth;
  if (resolved.maxDepth < Number.MAX_SAFE_INTEGER) {
    normalized.maxDepth = resolved.maxDepth;
  }
  return {
    ...state,
    condensationDepthBand:
      normalized.minDepth === undefined && normalized.maxDepth === undefined
        ? undefined
        : normalized,
  };
}

/**
 * Set the depth lift's amounts: the `z`/`w` offsets (world units) and the
 * `inflateZ`/`inflateW` tilts (radians); an omitted amount is 0. All 0
 * removes the block (`depth-lift.ts`'s authorDepthLift — the classic-removal
 * rule), so a document whose user never moved the controls encodes
 * identically to one predating the field.
 */
export function setDepthLift(
  state: AppState,
  amounts: Partial<ResolvedDepthLift>,
): AppState {
  return { ...state, depthLift: authorDepthLift(amounts) };
}

/**
 * Partition a transform list into its finest Xaos BLOCKS: the connected
 * components of "i and j pick each other at full weight" — chi(i→j) AND
 * chi(j→i) both resolve to 1 (`chaos-game.ts`'s `resolveChaosEntry`). A
 * system with no chaos rows at all is one block (every entry reads 1, the
 * classic byte-identical case); the "Add system as isolated block"
 * gesture's own output — the old block(s) reading 0 toward the new one,
 * the new block reading 1 within itself and 0 toward the old — is
 * recovered exactly, because "leak dial at 0" IS "entries read 0, not 1",
 * and a leak dragged all the way to 1 (full merge) collapses two blocks
 * into one HONESTLY: nothing distinguishes them any more, in the document
 * or in the render.
 *
 * A hand-edited matrix that is no longer cleanly block-structured (an
 * asymmetric edit, or a leak applied to only some of a pair's cells)
 * degrades safely here: the relation only ever MERGES indices into a
 * block, never invents a split that is not there, so the worst a stray
 * edit does is coarsen the partition (two blocks read as one) rather than
 * report structure that does not exist. {@link detectXaosLeaks} is what
 * actually notices a pair whose cross entries are not uniform.
 *
 * Pure and O(n²) (n <= {@link MAX_TRANSFORMS}, so at most 65536 pair
 * checks) — cheap enough to re-derive on every render of the Xaos panel
 * rather than tracked as its own state.
 */
export function detectXaosBlocks(
  transforms: readonly { chaos?: number[] }[],
): number[][] {
  const n = transforms.length;
  const parent = Array.from({ length: n }, (_, i) => i);
  function find(start: number): number {
    let root = start;
    while (parent[root] !== root) root = parent[root];
    let cursor = start;
    while (parent[cursor] !== root) {
      const next = parent[cursor];
      parent[cursor] = root;
      cursor = next;
    }
    return root;
  }
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const forward = resolveChaosEntry(transforms[i].chaos?.[j]);
      const backward = resolveChaosEntry(transforms[j].chaos?.[i]);
      if (forward === 1 && backward === 1) {
        const ri = find(i);
        const rj = find(j);
        if (ri !== rj) parent[ri] = rj;
      }
    }
  }
  const groups = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const root = find(i);
    let group = groups.get(root);
    if (!group) {
      group = [];
      groups.set(root, group);
    }
    group.push(i);
  }
  // Order blocks by their lowest index, so the same document always lists
  // them the same way — the order the leak rows render in.
  return Array.from(groups.values()).sort((a, b) => a[0] - b[0]);
}

/**
 * One Xaos block-pair's cross-weight reading, from {@link detectXaosLeaks}:
 * `value` is the shared scalar every cross entry between the two blocks
 * resolves to (both directions), or `null` when the matrix carries
 * something other than a single uniform leak between them — a hand edit
 * that touched only some of the pair's cells, or gave the two directions
 * different weights. The leak dial degrades to a "Customized" note exactly
 * on `null`, rather than guessing or silently overwriting a customization
 * it cannot honestly summarize as one number.
 */
export interface XaosLeak {
  blockA: number[];
  blockB: number[];
  value: number | null;
}

/**
 * Every pairwise leak reading between `blocks` ({@link detectXaosBlocks}'s
 * output) — one entry per unordered pair, in block order. Pure, O(pairs *
 * block size²); for the shipped fern|sponge shape (2 blocks, 4 and 20
 * maps) that is 80 cell reads for the one pair that exists.
 */
function xaosPairLeak(
  transforms: readonly { chaos?: number[] }[],
  blockA: readonly number[],
  blockB: readonly number[],
): number | null {
  let value: number | null = null;
  for (const i of blockA) {
    for (const j of blockB) {
      const fwd = resolveChaosEntry(transforms[i].chaos?.[j]);
      const bwd = resolveChaosEntry(transforms[j].chaos?.[i]);
      if (value === null) value = fwd;
      if (fwd !== value || bwd !== value) return null;
    }
  }
  return value;
}

export function detectXaosLeaks(
  transforms: readonly { chaos?: number[] }[],
  blocks: readonly number[][],
): XaosLeak[] {
  const leaks: XaosLeak[] = [];
  for (let a = 0; a < blocks.length; a++) {
    for (let b = a + 1; b < blocks.length; b++) {
      const blockA = blocks[a];
      const blockB = blocks[b];
      leaks.push({
        blockA,
        blockB,
        value: xaosPairLeak(transforms, blockA, blockB),
      });
    }
  }
  return leaks;
}

/**
 * Edit one chaos-matrix cell: row `fromIndex`, column `toIndex`, to
 * `value` — the fold-lengths' editing discipline (types.ts's
 * absent-means-classic convention) applied to a chi row: the row
 * materializes into the document only on THIS first touch (an absent row
 * already reads as all-1s at consumption — `chaos-game.ts`'s
 * `resolveChaosEntry` — so materializing it with literal 1s everywhere
 * else is value-identical to leaving it absent), and a row edited back to
 * functionally-all-1s is REMOVED again (`chaosRowIsNonTrivial` is the ONE
 * predicate — never re-derived here). `value` is stored RAW, exactly like
 * `persist.ts`'s `decodeChaosRow` and `variations.ts`'s fold lengths: the
 * domain (entries `>= 0`) belongs to `resolveChaosEntry` at consumption,
 * not to this writer — a negative or out-of-range `value` is faithfully
 * stored and resolved at read time exactly as an authored one would be.
 * Out-of-range indices no-op (defense only — the UI never offers one).
 */
export function setChaosCell(
  state: AppState,
  fromIndex: number,
  toIndex: number,
  value: number,
): AppState {
  const n = state.transforms.length;
  if (fromIndex < 0 || fromIndex >= n || toIndex < 0 || toIndex >= n) {
    return state;
  }
  const transforms = state.transforms.map((t, i) => {
    if (i !== fromIndex) return t;
    const row: number[] = [];
    for (let j = 0; j < n; j++) {
      row.push(j === toIndex ? value : resolveChaosEntry(t.chaos?.[j]));
    }
    return { ...t, chaos: chaosRowIsNonTrivial(row, n) ? row : undefined };
  });
  return { ...state, transforms };
}

/**
 * Set the leak between two Xaos blocks: every cross entry in BOTH
 * directions (every `blockA[i] → blockB[j]` and every `blockB[j] →
 * blockA[i]`) to `leak` — the one write both the "Add system as isolated
 * block" gesture's initial 0 and the follow-up leak dial funnel through.
 * Within-block entries are untouched, so any FINER structure a block
 * already carries (it may itself be two sub-blocks from an earlier
 * gesture or a leak dragged back to 0) survives a leak edit on the OUTER
 * pair. One pass over the transform list rather than one `setChaosCell`
 * call per cross pair — the leak dial can drag across a large block pair
 * (two 20+-map blocks) many times a second, and re-mapping the whole
 * transform array per cell would make that visibly lag.
 */
export function setChaosLeak(
  state: AppState,
  blockA: readonly number[],
  blockB: readonly number[],
  leak: number,
): AppState {
  const n = state.transforms.length;
  const setA = new Set(blockA);
  const setB = new Set(blockB);
  const transforms = state.transforms.map((t, i) => {
    const inA = setA.has(i);
    const inB = setB.has(i);
    if (!inA && !inB) return t;
    const targets = inA ? setB : setA;
    const row: number[] = [];
    for (let j = 0; j < n; j++) {
      row.push(targets.has(j) ? leak : resolveChaosEntry(t.chaos?.[j]));
    }
    return { ...t, chaos: chaosRowIsNonTrivial(row, n) ? row : undefined };
  });
  return { ...state, transforms };
}

/** Sample size for {@link computeXaosBlockOffset}'s extent probe: enough
 * points to trace a system's rough x-silhouette without paying for a real
 * cloud generation (which runs in a worker; this runs synchronously on
 * the gesture's button click, so it must stay cheap). Warm-up is
 * `runChaosGame`'s own 100 iterations on top. */
const XAOS_BLOCK_EXTENT_SAMPLE_POINTS = 4000;

/** How far past touching the incoming block's own extent
 * {@link computeXaosBlockOffset} seats it — a fixed visual margin rather
 * than a fraction of either system's size, so a tiny system beside a huge
 * one still gets a perceptible gap. */
const XAOS_BLOCK_GAP = 0.4;

/**
 * The x-offset {@link appendXaosBlock} conjugates the incoming block by:
 * enough that its own silhouette clears the EXISTING system's silhouette
 * along +x, plus {@link XAOS_BLOCK_GAP} of daylight — the fern|sponge
 * presets' "the two clear each other with a visible gap" rule
 * (`presets.ts`'s `FERN_SPONGE_OFFSET`), generalized from a constant
 * hand-picked for those two specific systems to any pair, by actually
 * MEASURING both systems' extent instead of assuming one.
 *
 * Measurement runs a short, seeded, synchronous {@link runChaosGame} over
 * each system alone (a fixed seed — this offset is a UI-thread placement
 * affordance, not a document value, so it need not vary run to run) and
 * reads the x-bounds of the resulting cloud. `existing`'s own maxX anchors
 * the incoming block's minX, so a SECOND gesture keeps growing the
 * arrangement along +x from wherever the first one left off, rather than
 * re-measuring from the origin and risking overlap with a block already
 * seated there.
 */
export function computeXaosBlockOffset(
  existing: Transform[],
  incoming: Transform[],
): number {
  const existingBounds = runChaosGame(
    existing,
    XAOS_BLOCK_EXTENT_SAMPLE_POINTS,
    mulberry32(1),
  ).bounds;
  const incomingBounds = runChaosGame(
    incoming,
    XAOS_BLOCK_EXTENT_SAMPLE_POINTS,
    mulberry32(1),
  ).bounds;
  return existingBounds.maxX - incomingBounds.minX + XAOS_BLOCK_GAP;
}

/** {@link appendXaosBlock}'s weight-balance target: the average of the
 * CURRENT blocks' own weight sums ({@link detectXaosBlocks}) — before any
 * append, the whole system is one block, so this is simply its total
 * weight (the fern|sponge presets' own move: the sponge's 20 maps at
 * weight 5 sum to the fern's 100). After a later append, the next block
 * balances toward the AVERAGE of whatever blocks already exist, rather
 * than re-deriving a target from just one of them. */
function xaosBalanceTarget(existing: Transform[]): number {
  const blocks = detectXaosBlocks(existing);
  const sums = blocks.map((block) =>
    block.reduce((sum, i) => sum + (existing[i].weight ?? 1), 0),
  );
  return sums.reduce((a, b) => a + b, 0) / sums.length;
}

/** {@link appendXaosBlock}'s outcome: either the combined transform list,
 * or a refusal reason to show the user. */
export type XaosBlockAppend = { transforms: Transform[] } | { refused: string };

/**
 * "Add system as isolated block" (the xaos matrix editor's construction
 * gesture): append `incoming`'s maps to `existing`, conjugated apart along x by
 * `offsetX` ({@link computeXaosBlockOffset}, via `presets.ts`'s
 * `conjugateApart`), with block-structured chaos rows written
 * automatically — every EXISTING map's row extends with 0s toward the new
 * block (materializing an absent row first: an absent row means "1
 * toward everyone", and left that way it would leak into the very block
 * this gesture exists to isolate), and every NEW map's row carries 0s
 * toward the old blocks and its OWN row verbatim (remapped) within its
 * own — so a source that already carries internal Xaos structure (e.g.
 * appending "Fern | Sponge (isolated)" itself) keeps that structure
 * nested inside the new block rather than being flattened to all-1s.
 *
 * `balanceWeights` scales the incoming block's weights (uniformly, so its
 * OWN internal balance is untouched) to sum to {@link xaosBalanceTarget}
 * — the fern|sponge presets' own move, offered as a choice rather than
 * applied unconditionally because it is a stylistic default, not a
 * correctness rule.
 *
 * Refuses — returns `{refused}`, `existing` and `incoming` untouched —
 * for an empty `incoming`, or past {@link MAX_TRANSFORMS} (the Uint8
 * transform-index cap every chaos-game consumer shares): this never
 * silently truncates the way a blind array concat would.
 */
export function appendXaosBlock(
  existing: Transform[],
  incoming: Transform[],
  offsetX: number,
  balanceWeights: boolean,
): XaosBlockAppend {
  if (incoming.length === 0) {
    return { refused: "That source has no transforms to add." };
  }
  const existingCount = existing.length;
  const newCount = incoming.length;
  const total = existingCount + newCount;
  if (total > MAX_TRANSFORMS) {
    return {
      refused:
        `Adding ${newCount} map${newCount === 1 ? "" : "s"} would need ` +
        `${total} transforms total, over the ${MAX_TRANSFORMS}-transform ` +
        `limit (${existingCount} already authored) — nothing was added.`,
    };
  }

  let factor = 1;
  if (balanceWeights) {
    const incomingSum = incoming.reduce((sum, t) => sum + (t.weight ?? 1), 0);
    const target = xaosBalanceTarget(existing);
    if (incomingSum > 0 && Number.isFinite(incomingSum) && target > 0) {
      factor = target / incomingSum;
    }
  }

  const shifted = conjugateApart(incoming, [offsetX, 0, 0]);
  let id = nextId(existing);
  const newBlock = shifted.map((t): Transform => {
    const row = new Array<number>(total);
    for (let j = 0; j < existingCount; j++) row[j] = 0;
    for (let j = 0; j < newCount; j++) {
      row[existingCount + j] = resolveChaosEntry(t.chaos?.[j]);
    }
    return {
      ...t,
      id: id++,
      weight: factor === 1 ? t.weight : (t.weight ?? 1) * factor,
      chaos: row,
    };
  });

  const updatedExisting = existing.map((t): Transform => {
    const row = new Array<number>(total);
    for (let j = 0; j < existingCount; j++) {
      row[j] = resolveChaosEntry(t.chaos?.[j]);
    }
    for (let j = existingCount; j < total; j++) row[j] = 0;
    return { ...t, chaos: row };
  });

  return { transforms: [...updatedExisting, ...newBlock] };
}

/**
 * Install/replace the shape-trap color/geometry block, or clear it with `null` —
 * {@link setSchedule}'s shape for the trap. THE NORMALIZATION RULE LIVES
 * HERE (the fold lengths' "dragging back to classic REMOVES the field"
 * rule at block scope): every optional field is stored only away from its
 * classic value — position/rotation away from zero, scale away from 1,
 * mode away from `"min"`, fade away from 0, geometry away from false — and
 * `threshold` is stored only under `"threshold"` mode (it is that mode's
 * own knob). Geometry's inclusive level endpoints are stored only while the
 * mode is on, sorted and resolved through {@link resolveShapeTrap}; the
 * classic all-level band (0..unbounded) stays absent. A trap whose shape has
 * no parts stores ABSENT. Other numeric values are stored without domain
 * clamps: their resolution domain is `shape-trap.ts`'s
 * {@link resolveShapeTrap}, and this writer's job is the
 * absent-means-classic byte-identity of an unauthored field.
 */
export function setShapeTrap(
  state: AppState,
  trap: ShapeTrap | null,
): AppState {
  if (!trap || trap.shape.parts.length === 0) {
    return { ...state, shapeTrap: undefined };
  }
  const normalized: ShapeTrap = { shape: trap.shape };
  const p = trap.position;
  if (p && (p[0] !== 0 || p[1] !== 0 || p[2] !== 0)) {
    normalized.position = [...p];
  }
  const r = trap.rotation;
  if (r && (r[0] !== 0 || r[1] !== 0 || r[2] !== 0)) {
    normalized.rotation = [...r];
  }
  if (
    trap.scale !== undefined &&
    Number.isFinite(trap.scale) &&
    trap.scale !== 1
  ) {
    normalized.scale = trap.scale;
  }
  if (trap.mode === "threshold") {
    normalized.mode = "threshold";
    if (trap.threshold !== undefined && Number.isFinite(trap.threshold)) {
      normalized.threshold = trap.threshold;
    }
  }
  if (
    trap.fade !== undefined &&
    Number.isFinite(trap.fade) &&
    trap.fade !== 0
  ) {
    normalized.fade = trap.fade;
  }
  if (trap.geometry === true) {
    const resolved = resolveShapeTrap(trap);
    normalized.geometry = true;
    if (resolved.geometryLevelMin !== 0) {
      normalized.geometryLevelMin = resolved.geometryLevelMin;
    }
    if (resolved.geometryLevelMax !== SHAPE_TRAP_GEOMETRY_LEVEL_MAX) {
      normalized.geometryLevelMax = resolved.geometryLevelMax;
    }
  }
  return { ...state, shapeTrap: normalized };
}

/** Move one trap pose/mode field: re-installs the current block through
 * {@link setShapeTrap}'s one normalization domain. No-ops without a block
 * — each field is a property OF the trap, meaningless before a shape is
 * chosen ({@link setScheduleDepth}'s reasoning). */
export function updateShapeTrap(
  state: AppState,
  patch: Partial<Omit<ShapeTrap, "shape">> & { mode?: ShapeTrapMode },
): AppState {
  if (!state.shapeTrap) return state;
  return setShapeTrap(state, { ...state.shapeTrap, ...patch });
}

/**
 * Install/replace the space-tiling block, or clear it with `null` —
 * {@link setSchedule}'s shape for the tiling block. There is NO
 * normalization domain to own here, unlike {@link setShapeTrap}: finite
 * groups are discrete, lattice cellScale is required rather than defaulted,
 * and a clip's validation lives in `shapes.ts`. A present spec is therefore
 * stored exactly as authored and clearing stores absent.
 */
export function setTiling(
  state: AppState,
  tiling: TilingSpec | null,
): AppState {
  if (!tiling) return { ...state, tiling: undefined };
  return { ...state, tiling };
}

/**
 * Install/replace the sphere-inversion block, or clear it with `null` —
 * {@link setTiling}'s shape. The block is stored AS AUTHORED, with no
 * normalization: the resolver refuses rather than clamps, so a stored block
 * must stay the exact document the refusal note describes.
 */
export function setSphereInversion(
  state: AppState,
  sphereInversion: SphereInversionAuthored | null,
): AppState {
  if (!sphereInversion) return { ...state, sphereInversion: undefined };
  return { ...state, sphereInversion };
}

/**
 * Install/replace the chain-twist block, or clear it with `null` —
 * {@link setSphereInversion}'s shape: stored AS AUTHORED with no
 * normalization, because the resolver refuses rather than clamps and the
 * Surface gate must describe the block the document actually carries. The
 * PANEL's sliders go through `setChainTwistField`, which merges one field
 * into the authored block and collapses the block to absent when the
 * resolved twist is trivial — dragging every value back to neutral is the
 * same edit as clearing, so no document keeps a block that renders
 * nothing.
 */
export function setChainTwist(
  state: AppState,
  chainTwist: TwistAuthored | null,
): AppState {
  if (!chainTwist) return { ...state, chainTwist: undefined };
  return { ...state, chainTwist };
}

/** One twist field's merge-and-collapse edit — the fold-length rows' rule
 * (a length is written once its slider moves; dragging it back to classic
 * removes it) one level up: the field is merged into the authored block
 * (absent fields fill from the shared neutral defaults), and a block whose
 * RESOLVED twist is trivial leaves the document outright. `field` is the
 * dotted path ("rotation.x", "offset.z", "w.rotation.xw",
 * "w.offset"). Refused drafts are kept for the panel to show — the merge
 * never resolves, so a NaN slider value can only keep the block away from
 * the renderer. */
export function setChainTwistField(
  state: AppState,
  field: string,
  value: number,
): AppState {
  if (!Number.isFinite(value)) return state;
  const base: TwistAuthored = { ...(state.chainTwist ?? {}) };
  const [head, mid, leaf] = field.split(".");
  if (head === "w" && mid && leaf === undefined) {
    // w.offset — the fourth offset component.
    const w = { ...base.w, [mid]: value };
    return finishChainTwist(state, { ...base, w });
  }
  if (head === "w" && mid === "rotation" && leaf !== undefined) {
    const rotation = { ...base.w?.rotation, [leaf]: value };
    return finishChainTwist(state, { ...base, w: { ...base.w, rotation } });
  }
  if ((head === "rotation" || head === "offset") && mid !== undefined) {
    const axis = mid;
    const idx = axis === "x" ? 0 : axis === "y" ? 1 : 2;
    const vec = [...(base[head] ?? [0, 0, 0])];
    vec[idx] = value;
    return finishChainTwist(state, { ...base, [head]: vec });
  }
  return state;
}

/** Collapse a trivially-valued block to absent (the shared resolver's own
 * triviality verdict, so the panel's collapse rule and the renderer's
 * absence rule are ONE definition). A refused block stays as authored —
 * the Surface gate discloses the refusal beside it. */
function finishChainTwist(state: AppState, block: TwistAuthored): AppState {
  const resolution = resolveTwist(block);
  if (!resolution.ok) return { ...state, chainTwist: block };
  return twistIsTrivial(resolution.construction)
    ? { ...state, chainTwist: undefined }
    : { ...state, chainTwist: block };
}

/**
 * Install/replace the Menger-carve block, or clear it with `null` —
 * {@link setSphereInversion}'s shape: stored AS AUTHORED with no
 * normalization, because the resolver refuses rather than clamps and the
 * Surface gate must describe the block the document actually carries.
 * DELIBERATELY NO collapse-on-trivial (the chain twist's rule): the block
 * REPLACES the scene's subject, so a trivial twist is the CLASSIC sponge —
 * a real object — and never "renders nothing"; presence/absence belongs
 * to the panel's enabled checkbox alone.
 */
export function setMengerTwist(
  state: AppState,
  mengerTwist: MengerTwistAuthored | null,
): AppState {
  if (!mengerTwist) return { ...state, mengerTwist: undefined };
  return { ...state, mengerTwist };
}

/**
 * Install/replace the sphairahedron block, or clear it with `null` —
 * {@link setMengerTwist}'s shape: stored AS AUTHORED with no normalization,
 * because the resolver refuses rather than clamps and the Surface gate must
 * describe the block the document actually carries. DELIBERATELY NO
 * collapse-on-trivial: the block REPLACES the scene's subject and every
 * present block renders a limit set (an infinite construction is the
 * terrains' presentation, a real object), so presence/absence belongs to
 * the panel's enabled checkbox alone.
 */
export function setSphairahedron(
  state: AppState,
  sphairahedron: SphairahedronAuthored | null,
): AppState {
  if (!sphairahedron) return { ...state, sphairahedron: undefined };
  return { ...state, sphairahedron };
}

/** One sphairahedron field's merge edit — {@link setMengerTwistField}'s
 * dotted-path merge shape. The moduli are SCALARS, so a merge is a plain
 * write: an absent modulus stays absent (still the family default) while
 * another moves, exactly the absent-means-default stability the menger
 * vector fills deliver there. An inversion-sphere component merges into
 * the authored sphere object the block carries, creating it when absent —
 * the sphere is authored explicitly (module doc), so the first component
 * moved authors the object mid-drag; the panel's picker action remains the
 * way a sphere is CHOSEN. Sliders write only when the block is present
 * (the enabled checkbox authors it), so a missing block is a no-op. No
 * collapse: presence is the checkbox's (see {@link setSphairahedron}).
 * `field` is the dotted path ("za", "zb", "z2", "inversion.cx",
 * "inversion.r"). Refused drafts are kept for the panel to show — the
 * merge never resolves, so an out-of-region modulus is still exactly what
 * the gate's note describes. */
export function setSphairahedronField(
  state: AppState,
  field: string,
  value: number,
): AppState {
  if (!Number.isFinite(value)) return state;
  if (!state.sphairahedron) return state;
  const base: SphairahedronAuthored = { ...state.sphairahedron };
  const [head, leaf] = field.split(".");
  if (leaf === undefined) {
    if (head === "za" || head === "zb" || head === "z2") {
      return { ...state, sphairahedron: { ...base, [head]: value } };
    }
    return state;
  }
  if (head === "inversion" && SPHAIRAHEDRON_INVERSION_FIELDS.includes(leaf)) {
    // Copy the sphere object: the reducer contract is immutability, and the
    // block is stored AS AUTHORED — mutating the previous state's inversion
    // in place would corrupt an undo checkpoint's document.
    const raw: unknown = base.inversion;
    const inv: Record<string, unknown> =
      typeof raw === "object" && raw !== null && !Array.isArray(raw)
        ? { ...(raw as Record<string, unknown>) }
        : {};
    inv[leaf] = value;
    return { ...state, sphairahedron: { ...base, inversion: inv } };
  }
  return state;
}

/** One Menger-carve field's merge edit — {@link setChainTwistField}'s
 * dotted-path merge with the family's own absent-means-DEFAULT fills:
 * an absent vector field merges into the family's reference-construction
 * default (the ~53° Y rotation, zero offset), so dragging one axis of a
 * block that displays the family default does not silently zero the axes
 * it did not touch. Sliders write only when the block is present (the
 * enabled checkbox authors it), so a missing block is a no-op. No
 * collapse: presence is the checkbox's (see {@link setMengerTwist}). */
export function setMengerTwistField(
  state: AppState,
  field: string,
  value: number,
): AppState {
  if (!Number.isFinite(value)) return state;
  if (!state.mengerTwist) return state;
  const base: MengerTwistAuthored = { ...state.mengerTwist };
  const [head, mid, leaf] = field.split(".");
  if (head === "levels" && mid === undefined && leaf === undefined) {
    return { ...state, mengerTwist: { ...base, levels: value } };
  }
  if (head === "w" && mid && leaf === undefined) {
    // w.offset — the fourth offset component.
    const w = { ...base.w, [mid]: value };
    return { ...state, mengerTwist: { ...base, w } };
  }
  if (head === "w" && mid === "rotation" && leaf !== undefined) {
    const rotation = { ...base.w?.rotation, [leaf]: value };
    return { ...state, mengerTwist: { ...base, w: { ...base.w, rotation } } };
  }
  if ((head === "rotation" || head === "offset") && mid !== undefined) {
    const axis = mid;
    const idx = axis === "x" ? 0 : axis === "y" ? 1 : 2;
    const vec = [...(base[head] ?? [...MENGER_TWIST_DEFAULTS[head]])];
    vec[idx] = value;
    return { ...state, mengerTwist: { ...base, [head]: vec } };
  }
  return state;
}

export function setNumPoints(state: AppState, numPoints: number): AppState {
  return { ...state, numPoints: clampToSpec(PARAM.numPoints, numPoints) };
}

export function setPointSize(state: AppState, pointSize: number): AppState {
  return { ...state, pointSize: clampToSpec(PARAM.pointSize, pointSize) };
}

export function setColorMode(state: AppState, colorMode: ColorMode): AppState {
  return { ...state, colorMode };
}

/**
 * Set how the 4D projection colors points. Not clamped — it is an
 * enum (see `fractal/types.ts`'s `FourDColorMode`), and the UI only offers
 * valid values (persistence validates untrusted input in `decodeScene`), like
 * {@link setSymmetryPlane}.
 */
export function setFourDColor(
  state: AppState,
  fourDColor: FourDColorMode,
): AppState {
  return { ...state, fourDColor };
}

/** Toggle the 4D projection's camera-depth fade — see
 * {@link AppState.fourDDepthFade}. */
export function setFourDDepthFade(
  state: AppState,
  fourDDepthFade: boolean,
): AppState {
  return { ...state, fourDDepthFade };
}

/**
 * Set the color-contrast exponent, clamped to a sane range. Reshapes the
 * height/radius/position color modes' normalized-coordinate mapping (see
 * `color.ts`'s `buildColors`); meaningless for `"transform"`/`"uniform"`, but
 * stored regardless so it's ready the moment the user switches back to a
 * mode it applies to.
 */
export function setColorGamma(state: AppState, colorGamma: number): AppState {
  return { ...state, colorGamma: clampToSpec(PARAM.colorGamma, colorGamma) };
}

/**
 * Set the height/radius ramps' gradient palette. Not clamped — it
 * is an enum (see `palette.ts`), and the UI only offers valid ids
 * (persistence validates untrusted input in `decodeScene`). Recolors the
 * live cloud over the cached run — never a regenerate (see `main.ts`).
 *
 * A fresh switch TO {@link CUSTOM_PALETTE_ID} — `customPalette` not yet set
 * — seeds it from the palette being REPLACED (the previous `rampPaletteId`),
 * via `palette-ramp.ts`'s {@link seedRamp}, exactly like
 * {@link setFlamePaletteId} / {@link setSolidPaletteId}. Picking a preset
 * id, or re-picking Custom when a payload already exists, leaves
 * `customPalette` untouched.
 */
export function setRampPaletteId(
  state: AppState,
  paletteId: PaletteSelection,
): AppState {
  return {
    ...state,
    rampPaletteId: paletteId,
    ...(paletteId === CUSTOM_PALETTE_ID && state.customPalette === undefined
      ? { customPalette: seedRamp(state.rampPaletteId) }
      : {}),
  };
}

/**
 * Set the position color mode's axis colors. Setting the exact
 * legacy identity (see `color.ts`'s `LEGACY_POSITION_AXIS_COLORS`)
 * normalizes back to `undefined` — "absent = legacy" stays the one
 * discriminator, the encoded scene keeps its short URL, and the legacy
 * render path stays byte-identical (the custom blend at the identity is
 * numerically identical anyway). Like `setColorMode`, never clamped:
 * the UI's `<input type="color">` can only produce valid channels, and
 * persistence validates untrusted input in `decodeScene`.
 */
export function setPositionAxisColors(
  state: AppState,
  colors: PositionAxisColors,
): AppState {
  return {
    ...state,
    positionAxisColors: isLegacyPositionAxisColors(colors) ? undefined : colors,
  };
}

export function setRenderStyle(
  state: AppState,
  renderStyle: RenderStyle,
): AppState {
  return { ...state, renderStyle };
}

export function setShowGuides(state: AppState, showGuides: boolean): AppState {
  return { ...state, showGuides };
}

export function setAutoUpdate(state: AppState, autoUpdate: boolean): AppState {
  return { ...state, autoUpdate };
}

export function setMorphDetail(
  state: AppState,
  morphDetail: MorphDetail,
): AppState {
  return { ...state, morphDetail };
}

export function setAdaptiveResolution(
  state: AppState,
  adaptiveResolution: boolean,
): AppState {
  return { ...state, adaptiveResolution };
}

/** Toggle the balloon echo. Session-only, like
 * {@link setAdaptiveResolution}. */
export function setBalloonEcho(
  state: AppState,
  balloonEcho: boolean,
): AppState {
  return { ...state, balloonEcho };
}

/** Set the balloon echo's normalized radius, clamped to
 * {@link PARAM}.balloonRadius's range. */
export function setBalloonRadius(
  state: AppState,
  balloonRadius: number,
): AppState {
  return {
    ...state,
    balloonRadius: clampToSpec(PARAM.balloonRadius, balloonRadius),
  };
}

/**
 * Select the shared balloon palette without touching any primary-fractal
 * palette selection or its {@link AppState.customPalette} payload. A first
 * switch to Custom seeds the balloon's own slot from the built-in gradient
 * being replaced. Inherit has no single gradient to sample — its color source
 * differs by renderer — so that transition deliberately seeds Spectrum, the
 * app's established total-function fallback for a palette with no LUT.
 */
export function setBalloonPaletteId(
  state: AppState,
  balloonPaletteId: BalloonPaletteSelection,
): AppState {
  const seedFrom: PaletteSelection =
    state.balloonPaletteId === BALLOON_PALETTE_INHERIT
      ? DEFAULT_FLAME_PALETTE
      : state.balloonPaletteId;
  return {
    ...state,
    balloonPaletteId,
    ...(balloonPaletteId === CUSTOM_PALETTE_ID &&
    state.balloonCustomPalette === undefined
      ? { balloonCustomPalette: seedRamp(seedFrom) }
      : {}),
  };
}

/**
 * Replace only the balloon's Custom gradient, applying the same validation
 * as the primary {@link setCustomPalette}. Invalid input is a no-op.
 */
export function setBalloonCustomPalette(
  state: AppState,
  ramp: RampPalette,
): AppState {
  const cleaned = sanitizeRamp(ramp);
  return cleaned === null ? state : { ...state, balloonCustomPalette: cleaned };
}

/**
 * Set the balloon tint color — see {@link AppState.balloonTint}.
 * Strict, like {@link setFogTint}: this reducer's own input IS the raw
 * string, so it is the validation boundary rather than a caller upstream of
 * it. Normalizes to lowercase; a string that doesn't match `#rrggbb`
 * (case-insensitive) leaves state unchanged, mirroring `decodeScene`'s own
 * quiet-reject contract for a malformed value one layer out.
 */
export function setBalloonTint(state: AppState, balloonTint: string): AppState {
  if (!/^#[0-9a-f]{6}$/i.test(balloonTint)) return state;
  return { ...state, balloonTint: balloonTint.toLowerCase() };
}

/**
 * Set the balloon tint's blend strength, clamped to
 * {@link PARAM}.balloonTintStrength's range — see
 * {@link AppState.balloonTintStrength} for what `0`/`1` mean.
 */
export function setBalloonTintStrength(
  state: AppState,
  balloonTintStrength: number,
): AppState {
  return {
    ...state,
    balloonTintStrength: clampToSpec(
      PARAM.balloonTintStrength,
      balloonTintStrength,
    ),
  };
}

export function setExportScale(
  state: AppState,
  exportScale: ExportScale,
): AppState {
  return { ...state, exportScale };
}

export function setPanelOpen(state: AppState, panelOpen: boolean): AppState {
  return { ...state, panelOpen };
}

/** Set the flame render's brightness multiplier, clamped to a sane range. */
export function setFlameExposure(state: AppState, exposure: number): AppState {
  return {
    ...state,
    flame: {
      ...state.flame,
      exposure: clampToSpec(PARAM.flameExposure, exposure),
    },
  };
}

/**
 * Set the flame render's iteration budget, clamped to a sane range. Live-
 * reactive: raising it while a render is in progress lets accumulation
 * continue past what had looked "done" (see `main.ts`'s render loop).
 */
export function setFlameIterations(
  state: AppState,
  iterations: number,
): AppState {
  return {
    ...state,
    flame: {
      ...state.flame,
      iterations: clampToSpec(PARAM.flameIterations, iterations),
    },
  };
}

/** Set the flame render's gamma curve, clamped to a sane range. Live-reactive
 * (re-tonemaps the existing accumulation, never re-accumulates). */
export function setFlameGamma(state: AppState, gamma: number): AppState {
  return {
    ...state,
    flame: {
      ...state.flame,
      gamma: clampToSpec(PARAM.flameGamma, gamma),
    },
  };
}

/** Set the flame render's vibrancy blend, clamped to [0, 1]. Live-reactive,
 * like {@link setFlameGamma}. */
export function setFlameVibrancy(state: AppState, vibrancy: number): AppState {
  return {
    ...state,
    flame: {
      ...state.flame,
      vibrancy: clampToSpec(PARAM.flameVibrancy, vibrancy),
    },
  };
}

/**
 * Switch flam3's hue-keeping highlight on or off (`FlameParams.
 * highlightPower`). Off REMOVES the field — absent is the classic
 * per-channel clip (ABSENT MEANS CLASSIC). On keeps an existing power and
 * otherwise starts at {@link DEFAULT_FLAME_HIGHLIGHT_POWER}. Live-reactive,
 * like {@link setFlameGamma}.
 */
export function setFlameHighlight(state: AppState, on: boolean): AppState {
  const { highlightPower, ...rest } = state.flame;
  if (!on) {
    return highlightPower === undefined ? state : { ...state, flame: rest };
  }
  if (highlightPower !== undefined) return state;
  return {
    ...state,
    flame: { ...rest, highlightPower: DEFAULT_FLAME_HIGHLIGHT_POWER },
  };
}

/**
 * Set the hue-keeping highlight's power, clamped to the slider's span. Only
 * meaningful while the highlight is on: with it off this is a no-op, so a
 * stray edit can never switch it on behind the checkbox's back.
 */
export function setFlameHighlightPower(
  state: AppState,
  power: number,
): AppState {
  if (state.flame.highlightPower === undefined) return state;
  return {
    ...state,
    flame: {
      ...state.flame,
      highlightPower: clampToSpec(PARAM.flameHighlightPower, power),
    },
  };
}

/**
 * Set the flame render's supersample factor, rounded to the nearest integer
 * and clamped to a sane range. Unlike gamma/vibrancy/exposure this is NOT
 * live-reactive: it changes the accumulated histogram's dimensions, so
 * `main.ts` restarts accumulation from scratch when this actually changes.
 */
export function setFlameSupersample(
  state: AppState,
  supersample: number,
): AppState {
  return {
    ...state,
    flame: {
      ...state.flame,
      supersample: clampToSpec(PARAM.flameSupersample, supersample),
    },
  };
}

/**
 * Set the flame render's widest adaptive-blur radius, clamped to a sane
 * range. Live-reactive, but only in the sense `main.ts` re-runs the
 * (done-frame-only) adaptive pass against the existing accumulation when the
 * render has already finished — like gamma/vibrancy it never re-accumulates.
 */
export function setFlameEstimatorRadius(
  state: AppState,
  estimatorRadius: number,
): AppState {
  return {
    ...state,
    flame: {
      ...state.flame,
      estimatorRadius: clampToSpec(PARAM.estimatorRadius, estimatorRadius),
    },
  };
}

/** Set the flame render's narrowest adaptive-blur radius, clamped to a sane
 * range. Live-reactive like {@link setFlameEstimatorRadius}. */
export function setFlameEstimatorMinimumRadius(
  state: AppState,
  estimatorMinimumRadius: number,
): AppState {
  return {
    ...state,
    flame: {
      ...state.flame,
      estimatorMinimumRadius: clampToSpec(
        PARAM.estimatorMinimumRadius,
        estimatorMinimumRadius,
      ),
    },
  };
}

/** Set the flame render's adaptive-blur falloff curve, clamped to a sane
 * range. Live-reactive like {@link setFlameEstimatorRadius}. */
export function setFlameEstimatorCurve(
  state: AppState,
  estimatorCurve: number,
): AppState {
  return {
    ...state,
    flame: {
      ...state.flame,
      estimatorCurve: clampToSpec(PARAM.estimatorCurve, estimatorCurve),
    },
  };
}

/**
 * Set the flame render's structural-coloring palette. Not clamped — it is an
 * enum (see `palette.ts`), and the UI only offers valid ids (persistence
 * validates untrusted input in `decodeScene`). Restarts accumulation in the
 * worker when it changes; see `main.ts`.
 *
 * A fresh switch TO {@link CUSTOM_PALETTE_ID} — `customPalette` not
 * yet set — seeds it from the palette being REPLACED (the previous
 * `flame.paletteId`), via `palette-ramp.ts`'s {@link seedRamp}, so Custom
 * starts as a tweakable copy of the look the user was just seeing. Picking a
 * preset id, or re-picking Custom when a payload already exists, leaves
 * `customPalette` untouched — selecting a palette must never clear the one
 * authored-gradient slot.
 */
export function setFlamePaletteId(
  state: AppState,
  paletteId: PaletteSelection,
): AppState {
  return {
    ...state,
    flame: { ...state.flame, paletteId },
    ...(paletteId === CUSTOM_PALETTE_ID && state.customPalette === undefined
      ? { customPalette: seedRamp(state.flame.paletteId) }
      : {}),
  };
}

export function setGlass(state: AppState, settings: GlassSettings): AppState {
  const next = { ...state };
  const glass = compactGlass(settings);
  if (glass) next.glass = glass;
  else delete next.glass;
  return next;
}

/**
 * Switch which renderer displays the attractor — see
 * {@link AppState.renderMode}. Session-only, like {@link selectTransform}:
 * never an undoable/persisted edit. The enter/exit choreography around a
 * change (spinning render workers up and down) lives in main.ts's
 * `RenderSession`s; this only records the mode.
 */
export function setRenderMode(
  state: AppState,
  renderMode: RenderMode,
): AppState {
  return { ...state, renderMode };
}

/**
 * Set the solid render's grid resolution, snapped to the voxel step and
 * clamped to a sane range. Like {@link setFlameSupersample} this is NOT
 * live-reactive: it changes the grid's dimensions, so `main.ts` restarts
 * accumulation when it actually changes.
 */
export function setSolidResolution(
  state: AppState,
  resolution: number,
): AppState {
  return {
    ...state,
    solid: {
      ...state.solid,
      resolution: clampToSpec(PARAM.solidResolution, resolution),
    },
  };
}

/**
 * Set the solid render's iteration budget, clamped to a sane range. Live-
 * reactive exactly like {@link setFlameIterations}: raising it mid-render
 * lets accumulation continue past what had looked "done".
 */
export function setSolidIterations(
  state: AppState,
  iterations: number,
): AppState {
  return {
    ...state,
    solid: {
      ...state.solid,
      iterations: clampToSpec(PARAM.solidIterations, iterations),
    },
  };
}

/** Set the solid render's isosurface level, clamped to a sane range. A GPU
 * uniform — live-reactive at full frame rate, never re-accumulates. */
export function setSolidThreshold(
  state: AppState,
  threshold: number,
): AppState {
  return {
    ...state,
    solid: {
      ...state.solid,
      threshold: clampToSpec(PARAM.solidThreshold, threshold),
    },
  };
}

/** Set the light's horizontal angle (degrees), clamped. Live-reactive like
 * {@link setSolidThreshold}. */
export function setSolidLightAzimuth(
  state: AppState,
  lightAzimuth: number,
): AppState {
  return {
    ...state,
    solid: {
      ...state.solid,
      lightAzimuth: clampToSpec(PARAM.solidLightAzimuth, lightAzimuth),
    },
  };
}

/** Set the light's height above the horizon (degrees), clamped. Live-reactive
 * like {@link setSolidThreshold}. */
export function setSolidLightElevation(
  state: AppState,
  lightElevation: number,
): AppState {
  return {
    ...state,
    solid: {
      ...state.solid,
      lightElevation: clampToSpec(PARAM.solidLightElevation, lightElevation),
    },
  };
}

/** Set the solid render's fill-light floor, clamped. Live-reactive like
 * {@link setSolidThreshold}. */
export function setSolidAmbient(state: AppState, ambient: number): AppState {
  return {
    ...state,
    solid: {
      ...state.solid,
      ambient: clampToSpec(PARAM.solidAmbient, ambient),
    },
  };
}

/** Set Solid's independent environment-light strength. */
export function setSolidEnvLight(state: AppState, envLight: number): AppState {
  return {
    ...state,
    solid: {
      ...state.solid,
      envLight: clampToSpec(PARAM.solidEnvLight, envLight),
    },
  };
}

/**
 * The scene's ONE floor: Solid, Surface and Glass ("This scene's own"
 * surroundings, and the exact sphere-inversion glass) all draw it. The
 * document keeps the two blocks it has always carried — Solid's
 * `solid.floor*` and Surface's `groundPlane` + `surface.floor*` — so every
 * old link still decodes, and every floor edit ({@link setSceneFloor})
 * writes the same floor into both. A scene saved before the floors were
 * joined may carry two different ones: each view keeps drawing its own
 * (the link keeps its resolved floors) until the next floor edit, which
 * gives both blocks the floor of the view being edited. The record is
 * docs/modules/app-document-ui.md's `state` entry.
 */
export interface SceneFloor {
  /** Solid's `floorEnabled`, Surface's top-level `groundPlane`. */
  enabled: boolean;
  pattern: SurfaceFloorPattern;
  /** Tile width as a fraction of the radius of the ball the viewing
   * renderer frames the object with; the Penrose floor's edge reads it too. */
  tileScale: number;
  /** Emitted floor radiance in linear light ("Floor light"). */
  emission: number;
  /** The Penrose floor's sparse authored details. */
  pentagrid?: Partial<FloorPentagrid>;
  /** The Backdrop tint opt-in. Sparse: absent is off. */
  paletteTie?: boolean;
}

/** Which document block a view draws its floor from. Solid draws its own;
 * Surface and both kinds of Glass draw Surface's. Points and Flame draw no
 * floor and report Surface's. */
export type FloorOwner = "solid" | "surface";

export function floorOwnerFor(renderMode: RenderMode): FloorOwner {
  return renderMode === "solid" ? "solid" : "surface";
}

/** The floor one view draws — by default, the view the document is in. */
export function sceneFloor(
  state: AppState,
  owner: FloorOwner = floorOwnerFor(state.renderMode),
): SceneFloor {
  const block = owner === "solid" ? state.solid : state.surface;
  return {
    enabled: owner === "solid" ? state.solid.floorEnabled : state.groundPlane,
    pattern: block.floorPattern,
    tileScale: block.floorTileScale,
    emission: block.floorEmission,
    ...(block.floorPentagrid ? { pentagrid: block.floorPentagrid } : {}),
    ...(block.floorPaletteTie === true ? { paletteTie: true } : {}),
  };
}

/** What a floor shows, as a comparable key. Settings it cannot show are
 * left out: everything behind a floor that is off, the tile size of a plain
 * floor, and Penrose details under another pattern. */
function sceneFloorLook(floor: SceneFloor): string {
  if (!floor.enabled) return "off";
  return JSON.stringify([
    floor.pattern,
    floor.pattern === "solid" ? null : floor.tileScale,
    floor.emission,
    floor.pattern === "pentagrid"
      ? resolveFloorPentagrid(floor.pentagrid)
      : null,
    floor.paletteTie === true,
  ]);
}

/** Whether Solid would show a different floor from Surface and Glass — only
 * possible in a scene saved before the floors were joined. */
export function sceneFloorsDiffer(state: AppState): boolean {
  return (
    sceneFloorLook(sceneFloor(state, "solid")) !==
    sceneFloorLook(sceneFloor(state, "surface"))
  );
}

/** One floor edit. `pentagrid: null` and `paletteTie: false` remove the
 * sparse fields; an omitted key keeps the viewed floor's value. */
export interface SceneFloorEdit {
  enabled?: boolean;
  pattern?: SurfaceFloorPattern;
  tileScale?: number;
  emission?: number;
  pentagrid?: Partial<FloorPentagrid> | null;
  paletteTie?: boolean;
}

type FloorBlock = Pick<
  SurfaceParams,
  | "floorPattern"
  | "floorTileScale"
  | "floorEmission"
  | "floorPentagrid"
  | "floorPaletteTie"
>;

/** Write one floor's appearance into a block, keeping the sparse rule:
 * an empty Penrose block and an untied floor leave no field behind. Each
 * block gets its own copy of the Penrose details. */
function withSceneFloor<T extends FloorBlock>(block: T, floor: SceneFloor): T {
  const { floorPentagrid: _pentagrid, floorPaletteTie: _tie, ...rest } = block;
  return {
    ...rest,
    floorPattern: floor.pattern,
    floorTileScale: floor.tileScale,
    floorEmission: floor.emission,
    ...(floor.pentagrid && Object.keys(floor.pentagrid).length > 0
      ? { floorPentagrid: cloneFloorPentagridBlock(floor.pentagrid) }
      : {}),
    ...(floor.paletteTie === true ? { floorPaletteTie: true } : {}),
  } as T;
}

/**
 * Edit the scene floor from the view the document is in. The edit starts
 * from the floor that view draws ({@link sceneFloor}) and writes the result
 * into BOTH document blocks, so Solid, Surface and Glass agree afterwards —
 * including a pre-join scene whose saved floors differed, which takes the
 * viewed one. Tile size and floor light clamp to their shared ranges; the
 * Penrose details are not clamped here — `resolveFloorPentagrid` owns their
 * domains, and persistence validates untrusted input in `decodeScene`.
 */
export function setSceneFloor(state: AppState, edit: SceneFloorEdit): AppState {
  const viewed = sceneFloor(state);
  const pentagrid =
    edit.pentagrid === undefined
      ? viewed.pentagrid
      : (edit.pentagrid ?? undefined);
  const paletteTie = edit.paletteTie ?? viewed.paletteTie === true;
  const floor: SceneFloor = {
    enabled: edit.enabled ?? viewed.enabled,
    pattern: edit.pattern ?? viewed.pattern,
    // Solid's ranges are Surface's (PARAM's solidFloor* entries reuse the
    // same bounds), so one clamp serves both blocks.
    tileScale: clampToSpec(
      PARAM.surfaceFloorTileScale,
      edit.tileScale ?? viewed.tileScale,
    ),
    emission: clampToSpec(
      PARAM.surfaceFloorEmission,
      edit.emission ?? viewed.emission,
    ),
    ...(pentagrid ? { pentagrid } : {}),
    ...(paletteTie ? { paletteTie: true } : {}),
  };
  return {
    ...state,
    groundPlane: floor.enabled,
    solid: {
      ...withSceneFloor(state.solid, floor),
      floorEnabled: floor.enabled,
    },
    surface: withSceneFloor(state.surface, floor),
  };
}

/**
 * Set the solid render's structural-coloring palette. Not clamped — it is an
 * enum (see `palette.ts`), and the UI only offers valid ids (persistence
 * validates untrusted input in `decodeScene`). Restarts accumulation in the
 * worker when it changes; see `main.ts`.
 *
 * A fresh switch TO {@link CUSTOM_PALETTE_ID} — `customPalette` not
 * yet set — seeds it from the palette being REPLACED (the previous
 * `solid.paletteId`), via `palette-ramp.ts`'s {@link seedRamp}, exactly like
 * {@link setFlamePaletteId}. Picking a preset id, or re-picking Custom when a
 * payload already exists, leaves `customPalette` untouched.
 */
export function setSolidPaletteId(
  state: AppState,
  paletteId: PaletteSelection,
): AppState {
  return {
    ...state,
    solid: { ...state.solid, paletteId },
    ...(paletteId === CUSTOM_PALETTE_ID && state.customPalette === undefined
      ? { customPalette: seedRamp(state.solid.paletteId) }
      : {}),
  };
}

/** Set the surface render's light horizontal angle (degrees), clamped.
 * Live-reactive — see {@link SurfaceParams}'s doc: unlike the solid render's
 * identically-named setter, the surface tracer has no accumulation to
 * restart at all. */
export function setSurfaceLightAzimuth(
  state: AppState,
  lightAzimuth: number,
): AppState {
  return {
    ...state,
    surface: {
      ...state.surface,
      lightAzimuth: clampToSpec(PARAM.surfaceLightAzimuth, lightAzimuth),
    },
  };
}

/** Own the nested rig when crossing a document, history or render boundary. */
export function cloneSurfaceParams(surface: SurfaceParams): SurfaceParams {
  const { lighting, realLight, floorPentagrid, focus, ...rest } = surface;
  return {
    ...rest,
    ...(focus === undefined ? {} : { focus: [...focus] }),
    // The sparse pentagrid block is a plain data tree — own a fresh copy so
    // two params objects never alias one shifts array.
    ...(floorPentagrid === undefined
      ? {}
      : { floorPentagrid: cloneFloorPentagridBlock(floorPentagrid) }),
    ...(lighting === undefined
      ? {}
      : { lighting: cloneSurfaceLighting(lighting) }),
    ...(realLight === undefined ? {} : { realLight: { ...realLight } }),
  };
}

/** Install an independently owned rig, or explicitly restore legacy lighting. */
export function setSurfaceLighting(
  state: AppState,
  lighting: SurfaceLighting | undefined,
): AppState {
  const { lighting: _previous, ...surface } = state.surface;
  return {
    ...state,
    surface: {
      ...surface,
      ...(lighting === undefined
        ? {}
        : { lighting: cloneSurfaceLighting(lighting) }),
    },
  };
}

/** Switch real light on with its settings, or off. */
export function setSurfaceRealLight(
  state: AppState,
  realLight: SurfaceRealLight | undefined,
): AppState {
  const { realLight: _previous, ...surface } = state.surface;
  return {
    ...state,
    surface: {
      ...surface,
      ...(realLight === undefined ? {} : { realLight: { ...realLight } }),
    },
  };
}

/** Set how strongly real light's lens blurs, as a share of the picture's
 * height. The ordinary light has no such lens. */
export function setSurfaceLensBlur(state: AppState, blur: number): AppState {
  if (state.surface.realLight === undefined) return state;
  const { blur: _previous, ...rest } = state.surface.realLight;
  const next = clampToSpec(PARAM.surfaceLensBlur, blur);
  return setSurfaceRealLight(
    state,
    next === PARAM.surfaceLensBlur.default ? rest : { ...rest, blur: next },
  );
}

/** Set the authored settle/capture sample count to a supported detent. */
export function setSurfaceAntialiasSamples(
  state: AppState,
  antialiasSamples: number,
): AppState {
  return {
    ...state,
    surface: {
      ...state.surface,
      antialiasSamples: nearestSurfaceAntialiasSamples(antialiasSamples),
    },
  };
}

/** Toggle the Surface renderer's retained-frame depth-of-field treatment. */
export function setSurfaceDepthOfField(
  state: AppState,
  depthOfField: boolean,
): AppState {
  return { ...state, surface: { ...state.surface, depthOfField } };
}

/** Set the place that is sharp, or go back to the centre of the shape. */
export function setSurfaceFocus(
  state: AppState,
  focus: Vec3 | undefined,
): AppState {
  const { focus: _previous, ...surface } = state.surface;
  return {
    ...state,
    surface: { ...surface, ...(focus === undefined ? {} : { focus }) },
  };
}

/** Set the surface render's light height above the horizon (degrees),
 * clamped. Live-reactive like {@link setSurfaceLightAzimuth}. */
export function setSurfaceLightElevation(
  state: AppState,
  lightElevation: number,
): AppState {
  return {
    ...state,
    surface: {
      ...state.surface,
      lightElevation: clampToSpec(PARAM.surfaceLightElevation, lightElevation),
    },
  };
}

/** Set the surface render's fill-light floor, clamped. Live-reactive like
 * {@link setSurfaceLightAzimuth}. */
export function setSurfaceAmbient(state: AppState, ambient: number): AppState {
  return {
    ...state,
    surface: {
      ...state.surface,
      ambient: clampToSpec(PARAM.surfaceAmbient, ambient),
    },
  };
}

/** Set the surface render's orbit-trap color speed, clamped.
 * Live-reactive like {@link setSurfaceLightAzimuth}. */
export function setSurfaceColorSpeed(
  state: AppState,
  colorSpeed: number,
): AppState {
  return {
    ...state,
    surface: {
      ...state.surface,
      colorSpeed: clampToSpec(PARAM.surfaceColorSpeed, colorSpeed),
    },
  };
}

/** Set the surface render's environment-light strength, clamped.
 * Live-reactive like {@link setSurfaceLightAzimuth}. */
export function setSurfaceEnvLight(
  state: AppState,
  envLight: number,
): AppState {
  return {
    ...state,
    surface: {
      ...state.surface,
      envLight: clampToSpec(PARAM.surfaceEnvLight, envLight),
    },
  };
}

/**
 * Set the surface render's base-color source — see
 * {@link SurfaceColorSource}. Not clamped — it is an enum, and the UI only
 * offers valid values (persistence validates untrusted input in
 * `decodeScene`), like {@link setFourDColor}'s sibling enum field. Unlike a
 * flame/solid palette switch, there is no accumulation for the old source to
 * be baked into, so this is live-reactive: nothing restarts.
 */
export function setSurfaceColorSource(
  state: AppState,
  colorSource: SurfaceColorSource,
): AppState {
  return { ...state, surface: { ...state.surface, colorSource } };
}

/**
 * Set the surface render's structural-coloring palette (shares
 * the flame render's `PaletteSelection` union — see `palette.ts`). Not
 * clamped — it is an enum, and the UI only offers valid ids (persistence
 * validates untrusted input in `decodeScene`). Live-reactive, unlike
 * {@link setFlamePaletteId}/{@link setSolidPaletteId}: the surface tracer
 * has no accumulation for the old palette to be baked into, so nothing
 * restarts.
 *
 * A fresh switch TO {@link CUSTOM_PALETTE_ID} — `customPalette` not
 * yet set — seeds it from the palette being REPLACED (the previous
 * `surface.paletteId`), via `palette-ramp.ts`'s {@link seedRamp}, exactly
 * like {@link setFlamePaletteId}/{@link setSolidPaletteId}. Picking a preset
 * id, or re-picking Custom when a payload already exists, leaves
 * `customPalette` untouched.
 */
export function setSurfacePaletteId(
  state: AppState,
  paletteId: PaletteSelection,
): AppState {
  return {
    ...state,
    surface: { ...state.surface, paletteId },
    ...(paletteId === CUSTOM_PALETTE_ID && state.customPalette === undefined
      ? { customPalette: seedRamp(state.surface.paletteId) }
      : {}),
  };
}

/**
 * Replace the user-authored gradient with a ramp — every editor operation
 * (seed, paste, image sample, adjust, reverse, range fill, blend) funnels
 * through this one reducer with its whole new ramp. Never throws: an entry
 * count outside [2, MAX_RAMP_ENTRIES] or a non-finite channel returns
 * `state` unchanged (the editor never sends either); every channel is
 * clamped to `[0, 1]`. Deliberately leaves all five primary palette
 * selections untouched — editing the shared slot is live only for consumers
 * currently set to Custom and remains dormant for the others. `persist.ts`
 * re-validates untrusted (URL-hash-decoded) data separately.
 */
export function setCustomPalette(state: AppState, ramp: RampPalette): AppState {
  const cleaned = sanitizeRamp(ramp);
  return cleaned === null ? state : { ...state, customPalette: cleaned };
}

/** Shared live-editor validation for the primary and balloon custom slots:
 * the entry count within [2, MAX_RAMP_ENTRIES] (the wire's own bounds),
 * every channel finite and clamped to [0, 1], the entries copied, and the
 * blend flag kept only when it is the one non-classic value. `null` rejects. */
function sanitizeRamp(ramp: RampPalette): RampPalette | null {
  const { entries } = ramp;
  if (entries.length < MIN_CUSTOM_PALETTE_STOPS) return null;
  if (entries.length > MAX_RAMP_ENTRIES) return null;
  if (entries.some((stop) => stop.some((channel) => !Number.isFinite(channel))))
    return null;
  const cleaned: RgbStop[] = entries.map(([r, g, b]): RgbStop => [
    clamp(r, 0, 1),
    clamp(g, 0, 1),
    clamp(b, 0, 1),
  ]);
  return ramp.blend === "linear"
    ? { kind: "ramp", entries: cleaned, blend: "linear" }
    : { kind: "ramp", entries: cleaned };
}

/**
 * Whether the CURRENT system needs the 4D projection view — the derived
 * condition that makes "4D" a property of `state.transforms` /
 * `state.finalTransform` rather than a separate mode the user enters/exits
 * (see `affine4.ts`'s `systemIsFlat`/`isFlatTransform`, the underlying
 * flatness predicates). The final transform counts only per its own enabled
 * semantics: a disabled lens (`finalTransform` undefined) never makes an
 * otherwise-flat system non-flat, but an enabled one is checked exactly like
 * any numbered transform.
 *
 * `main.ts`'s `cloudParams` stamps this decision onto each generation
 * request (through {@link systemPartsAreNonFlat}, so a morph sample can
 * route on its own flatness) and caches the arrived result's flag (its
 * `viewIs4D`) rather than re-deriving it in every per-frame or
 * per-pointer-move read; `ui.ts`'s `updateLabels` calls it directly instead
 * (it runs far less often), then passes the one result on to `updateLegend`.
 * Either way there is exactly one formula, so the routing decision, the
 * panel's gating, and the legend can never drift apart.
 */
export function systemIsNonFlat(state: AppState): boolean {
  return systemPartsAreNonFlat(
    state.transforms,
    state.finalTransform ?? null,
    state.symmetry,
    state.depthLift,
  );
}

/**
 * Whether the SCENE's Surface subject is native 4D — `scene-dimension.ts`'s
 * {@link scenePartsAreNonFlat} over this state: a present sphere-inversion
 * block's arrangement decides, then a present Menger-carve block's `w`
 * extension, otherwise {@link systemIsNonFlat}. The Surface gate and the
 * Surface session door read the parts form directly.
 */
export function sceneIsNonFlat(state: AppState): boolean {
  return scenePartsAreNonFlat(
    state.transforms,
    state.finalTransform ?? null,
    state.symmetry,
    // The Surface subject's dimension: Surface never draws the
    // plotted-point lift (scene-dimension.ts), so it is not an input here.
    null,
    state.sphereInversion,
    state.mengerTwist,
    state.sphairahedron,
  );
}

/** The active renderer's dimensionality for View controls and the legend.
 * Surface, Points and Glass all read the scene's subject. Points and rounded
 * Glass also draw the point lift when the subject is a transform system. */
export function displayedIsNonFlat(state: AppState): boolean {
  if (state.renderMode === "surface") return sceneIsNonFlat(state);
  if (
    state.renderMode === "glass" &&
    !state.sphereInversion &&
    !state.mengerTwist &&
    !state.sphairahedron
  ) {
    const formula = glassForwardCore(state);
    if (formula) return formula === "escape4";
  }
  if (state.renderMode === "points" || state.renderMode === "glass") {
    return scenePartsAreNonFlat(
      state.transforms,
      state.finalTransform ?? null,
      state.symmetry,
      state.depthLift,
      state.sphereInversion,
      state.mengerTwist,
      state.sphairahedron,
    );
  }
  return systemIsNonFlat(state);
}

/**
 * The twist rule — clamp to the spec, cap at the symmetry block's OWN order's
 * last distinct value (`order` twists is a full turn), and store `0` as an
 * ABSENT field — applied to `symmetry`. ONE definition, shared by both setters
 * that can move it: {@link setSymmetryTwist} sets it, and
 * {@link setSymmetryOrder} re-applies it to the twist already stored, since a
 * cap written against the order at the time of the edit stops holding the
 * moment the order moves.
 */
function withSymmetryTwist(
  symmetry: SymmetryParams,
  twist: number,
): SymmetryParams {
  const clamped = Math.min(
    clampToSpec(PARAM.symmetryTwist, twist),
    symmetry.order - 1,
  );
  const { twist: _dropped, ...rest } = symmetry;
  return clamped === 0 ? rest : { ...rest, twist: clamped };
}

/**
 * Set the kaleidoscope's replica count, rounded to the nearest integer and
 * clamped to a sane range, exactly like {@link setFlameSupersample}. Persists
 * and reshapes the live explorer's point cloud as well as the flame/solid
 * renders — see {@link AppState.symmetry}.
 *
 * LOWERING THE ORDER RE-CAPS THE TWIST it is already carrying, by
 * the same {@link withSymmetryTwist} rule {@link setSymmetryTwist} applies —
 * absent stays absent, and a twist that caps to `0` DROPS to absent exactly as
 * that setter would leave it. Without this, `{order: 12, twist: 7}` lowered to
 * order 3 kept a twist no twist edit could have produced (the slider's own max
 * is a static `MAX_SYMMETRY_ORDER - 1`, so nothing else recomputes it), which
 * the live chaos game rendered while `persist.ts`'s decoder capped it back to
 * `order - 1` on the way in: the scene on screen and the scene that was
 * saved/shared/reloaded/undone were different attractors.
 */
export function setSymmetryOrder(state: AppState, order: number): AppState {
  const symmetry = {
    ...state.symmetry,
    order: clampToSpec(PARAM.symmetryOrder, order),
  };
  return {
    ...state,
    symmetry: withSymmetryTwist(symmetry, symmetry.twist ?? 0),
  };
}

/**
 * Set the plane the kaleidoscope's copies rotate in. Not clamped — it is
 * an enum (see `fractal/types.ts`'s `SymmetryPlane`), and the UI only offers
 * valid values (persistence validates untrusted input in `decodeScene`), like
 * {@link setFlamePaletteId}.
 *
 * A `w`-plane makes the system 4D (`affine4.ts`'s `symmetryIsNonFlat`), so
 * this is one of the few settings that can flip {@link systemIsNonFlat}
 * without touching a transform.
 */
export function setSymmetryPlane(
  state: AppState,
  plane: SymmetryPlane,
): AppState {
  return { ...state, symmetry: { ...state.symmetry, plane } };
}

/**
 * Set the kaleidoscope's twist — the second angle of a 4D double rotation, in
 * sectors (see `SymmetryParams.twist`). Rounded and clamped like
 * {@link setSymmetryOrder}, then additionally capped at the CURRENT order's
 * last distinct value (`order - 1`): `order` twists is a full turn, so higher
 * values only restate lower ones. `0` — a simple rotation — is stored as an
 * ABSENT field, so a system that never twists keeps the exact object shape it
 * had before the field existed.
 *
 * Like {@link setSymmetryPlane}, a nonzero twist makes the system 4D.
 */
export function setSymmetryTwist(state: AppState, twist: number): AppState {
  return { ...state, symmetry: withSymmetryTwist(state.symmetry, twist) };
}

/**
 * The palette the `"auto"` backdrop tracks: the ACTIVE render's
 * own palette select — the flame/solid/surface `paletteId` while that
 * render is showing, else the explorer's {@link AppState.rampPaletteId}.
 * Deliberately COARSE: it reads only {@link AppState.renderMode}, never the
 * color mode / color source that decides whether the palette is visible in
 * the current frame, so the backdrop has one stable answer per render mode
 * instead of re-deriving on every color-mode flip. (The explorer's default
 * ramp is `"legacy"` — no gradient — so a fresh scene's auto backdrop is
 * the dark ground until a palette actually enters the picture.)
 *
 * Glass shows two of those selects, so there the color source decides: one
 * that samples Surface's palette brings that palette, and every other keeps
 * the explorer's ramp. The look decides nothing, so the sky stays as it is
 * when Clear glass turns Colored.
 */
export function activeScenePalette(state: AppState): PaletteSpec {
  const id =
    state.renderMode === "flame"
      ? state.flame.paletteId
      : state.renderMode === "solid"
        ? state.solid.paletteId
        : state.renderMode === "surface" || glassSamplesSurfacePalette(state)
          ? state.surface.paletteId
          : state.rampPaletteId;
  return resolvePalette(id, state.customPalette);
}

/** Whether Surface's palette colors the glass, in 3D and 4D: a formula takes
 * Surface's own color source, and points may take one of its orbit sources. */
function glassSamplesSurfacePalette(state: AppState): boolean {
  if (state.renderMode !== "glass") return false;
  const formula =
    state.sphereInversion ??
    state.mengerTwist ??
    state.sphairahedron ??
    glassForwardCore(state);
  const source = formula ? state.surface.colorSource : state.glass?.colorSource;
  return (
    source === "palette" ||
    source === "rings" ||
    source === "sheets" ||
    source === "shapeTrap"
  );
}

/**
 * Resolve the balloon-only gradient for renderer consumers. `null` is the
 * explicit Inherit signal; every concrete selection resolves through the
 * balloon's independent Custom slot and can be passed directly to the shared
 * palette LUT builders.
 */
export function resolveBalloonPalette(state: AppState): PaletteSpec | null {
  return state.balloonPaletteId === BALLOON_PALETTE_INHERIT
    ? null
    : resolvePalette(state.balloonPaletteId, state.balloonCustomPalette);
}

/**
 * Resolve the generated Flame backdrop's own authored palette. Unlike
 * {@link activeScenePalette}, this never follows the renderer currently in
 * front of the backdrop: a points renderer whose ramp is `"legacy"` must not
 * force the decorative flame back to per-transform coloring. An absent field
 * is the persisted-default shorthand for {@link DEFAULT_FLAME_PALETTE}.
 */
export function resolveFlameBackdropPalette(state: AppState): PaletteSpec {
  return resolvePalette(
    state.background.flamePaletteId ?? DEFAULT_FLAME_PALETTE,
    state.customPalette,
  );
}

/**
 * The one state-aware gradient/placeholder backdrop resolution:
 * `resolveBackground`
 * with the {@link activeScenePalette} supplied, so `"auto"` derives from
 * what the scene is actually showing. Every consumer that holds an
 * {@link AppState} resolves through THIS (main.ts's pushes, the
 * custom-slot seeding below); the palette-less `resolveBackground` overload
 * stays only for callers with no state in hand. In `"flame"` mode this is the
 * dark placeholder, not the generated bitmap (which is transient render
 * state).
 */
export function resolveSceneBackground(state: AppState): BackgroundGradient {
  return resolveBackground(state.background, activeScenePalette(state));
}

/**
 * The presentation floor's palette tie — the albedo the floor's neutral
 * grey takes while the backdrop ON SCREEN can supply one, `null` (stay
 * neutral) otherwise. The tie is OPT-IN per floor: `mode`'s own
 * `floorPaletteTie` flag must be authored (`true`), so a document that
 * never checked the box renders the neutral grey under every backdrop.
 * WHAT TIES FOLLOWS WHAT IS ACTUALLY ON SCREEN, `source` being main.ts's
 * `liveBackgroundSource`: in `"flame"` mode a delivered Flame echo image
 * ties to its own authored palette ({@link resolveFlameBackdropPalette}),
 * an `"auto"` gradient ties to the active render's palette
 * ({@link activeScenePalette}), and the STATIC backdrops tie to the bottom
 * stop they themselves render — `"dark"`/`"haze"`'s authored pair
 * (a subtle cool cast; the stops are near-neutral) and `"custom"`'s
 * authored gradient. The one state that stays neutral is a `"flame"` mode
 * still showing its dark placeholder (`source === "gradient"`): a loading
 * state, not an authored choice, so the tie waits for the real echo rather
 * than flashing a dark-tinted floor before the palette-tinted one. The
 * curve is `background.ts`'s {@link autoFloorAlbedo} / {@link stopFloorAlbedo};
 * the derived value is session-only, never persisted — the document keeps
 * the mode, the flag and the palette ids it already carries, and the tie
 * re-derives from them on every load exactly like the `"auto"` backdrop's
 * own stops.
 */
export function resolveFloorPaletteAlbedo(
  state: AppState,
  source: "gradient" | "flame",
  mode: "solid" | "surface",
): Vec3 | null {
  const tie = mode === "solid" ? state.solid : state.surface;
  if (!tie.floorPaletteTie) return null;
  if (state.background.mode === "flame" && source === "flame") {
    return autoFloorAlbedo(resolveFlameBackdropPalette(state));
  }
  if (state.background.mode === "auto") {
    return autoFloorAlbedo(activeScenePalette(state));
  }
  if (state.background.mode === "dark") {
    return stopFloorAlbedo(DARK_GRADIENT.bottom);
  }
  if (state.background.mode === "haze") {
    return stopFloorAlbedo(HAZE_GRADIENT.bottom);
  }
  if (state.background.mode === "custom" && state.background.custom) {
    return stopFloorAlbedo(state.background.custom.bottom);
  }
  return null;
}

/**
 * Set which backdrop the scene renders — see
 * {@link AppState.background}. Not clamped — it is an enum (see
 * `background.ts`'s `BACKGROUND_MODES`), and the UI only offers valid values
 * (persistence validates untrusted input in `decodeScene`), like
 * {@link setRenderStyle}.
 *
 * A fresh switch TO `"custom"` — no authored gradient yet — seeds the custom
 * slot from the backdrop being REPLACED (the resolved stops of the previous
 * mode, an `"auto"` predecessor's derived stops included), so
 * Custom starts as a tweakable copy of the current look: the exact
 * {@link setFlamePaletteId}/`seedRamp` discipline, applied to the
 * backdrop. Picking a built-in or generated mode, or re-picking Custom when a
 * payload already exists, leaves the authored slot untouched — selecting a
 * backdrop must never clear authored colors. Since a generated image is not a
 * two-stop gradient, switching from Flame to a never-authored Custom slot
 * seeds the dark placeholder returned by {@link resolveSceneBackground}.
 */
export function setBackgroundMode(
  state: AppState,
  mode: BackgroundMode,
): AppState {
  const seed =
    mode === "custom" && state.background.custom === undefined
      ? { custom: resolveSceneBackground(state) }
      : {};
  return { ...state, background: { ...state.background, mode, ...seed } };
}

/**
 * Replace the custom backdrop's authored gradient — both color
 * pickers funnel through this one reducer with the whole new stop pair.
 * Never clamped: the UI's `<input type="color">` → `hexToRgb` path can only
 * produce valid 0..1 channels (the {@link setPositionAxisColors} contract),
 * and persistence re-validates untrusted input in `decodeScene`. Leaves
 * `mode` untouched — the pickers are only reachable while Custom is
 * selected, and an edit to the slot while it isn't selected is inert but
 * stored, like any other render-settings edit.
 */
export function setBackgroundCustom(
  state: AppState,
  custom: BackgroundGradient,
): AppState {
  return { ...state, background: { ...state.background, custom } };
}

/**
 * Set the backdrop's gradient SHAPE — orthogonal to `mode` (see
 * {@link BackgroundParams.shape}). Not clamped, same enum discipline as
 * {@link setBackgroundMode} (`background-shape.ts`'s `BACKGROUND_SHAPES`;
 * persistence validates untrusted input). Leaves `mode`/`custom` untouched.
 */
export function setBackgroundShape(
  state: AppState,
  shape: BackgroundShape,
): AppState {
  return { ...state, background: { ...state.background, shape } };
}

/**
 * Set the generated Flame backdrop's structural-coloring palette. The value
 * remains authored when another background mode is selected. A first switch
 * to Custom seeds the app's shared custom-gradient slot from the backdrop
 * palette being replaced, matching the full Flame/Solid palette controls.
 */
export function setBackgroundFlamePaletteId(
  state: AppState,
  flamePaletteId: PaletteSelection,
): AppState {
  const previous = state.background.flamePaletteId ?? DEFAULT_FLAME_PALETTE;
  return {
    ...state,
    background: { ...state.background, flamePaletteId },
    ...(flamePaletteId === CUSTOM_PALETTE_ID &&
    state.customPalette === undefined
      ? { customPalette: seedRamp(previous) }
      : {}),
  };
}

/**
 * Set the glow render's manual brightness override, clamped to a sane range.
 * Multiplies the density-adaptive auto-exposure every frame (see
 * `main.ts`'s `animate` and `exposure.ts`'s `glowExposure`) rather than
 * replacing it, so the auto-exposure's coarse density compensation and this
 * slider's fine manual control combine.
 */
export function setGlowBrightness(
  state: AppState,
  glowBrightness: number,
): AppState {
  return {
    ...state,
    glowBrightness: clampToSpec(PARAM.glowBrightness, glowBrightness),
  };
}

/**
 * Set the depth-fog density multiplier, clamped to
 * {@link PARAM}.fogDensity's range — see {@link AppState.fogDensity} for
 * what `0`/`1` mean.
 */
export function setFogDensity(state: AppState, fogDensity: number): AppState {
  return {
    ...state,
    fogDensity: clampToSpec(PARAM.fogDensity, fogDensity),
  };
}

/**
 * Set the fog tint color — see {@link AppState.fogTint}. Strict,
 * unlike `setPositionAxisColors`/`setBackgroundCustom` (which trust an
 * already-parsed `<input type="color">` → `hexToRgb` value): this reducer's
 * own input IS the raw string, so it is the validation boundary rather than
 * a caller upstream of it. Normalizes to lowercase; a string that doesn't
 * match `#rrggbb` (case-insensitive) leaves state unchanged, mirroring
 * `decodeScene`'s own quiet-reject contract for a malformed value one layer
 * out.
 */
export function setFogTint(state: AppState, fogTint: string): AppState {
  if (!/^#[0-9a-f]{6}$/i.test(fogTint)) return state;
  return { ...state, fogTint: fogTint.toLowerCase() };
}

/**
 * Set the fog tint's blend strength, clamped to
 * {@link PARAM}.fogTintStrength's range — see {@link AppState.fogTintStrength}
 * for what `0`/`1` mean.
 */
export function setFogTintStrength(
  state: AppState,
  fogTintStrength: number,
): AppState {
  return {
    ...state,
    fogTintStrength: clampToSpec(PARAM.fogTintStrength, fogTintStrength),
  };
}

/** A document's morphable system: what `lerpSystem` interpolates, for
 * every morph of a document (a Points morph, a continuous-motion Surface
 * leg and the Timeline panel's verdict on one alike). */
export function morphSystemOf(
  s: Pick<
    AppState,
    | "transforms"
    | "finalTransform"
    | "symmetry"
    | "shapeTrap"
    | "condensationDepthBand"
    | "tiling"
    | "sphairahedron"
    | "chainTwist"
    | "mengerTwist"
  >,
): MorphSystem {
  return {
    transforms: s.transforms,
    finalTransform: s.finalTransform ?? null,
    symmetry: s.symmetry,
    shapeTrap: s.shapeTrap ?? null,
    condensationDepthBand: s.condensationDepthBand ?? null,
    tiling: s.tiling ?? null,
    sphairahedron: s.sphairahedron ?? null,
    chainTwist: s.chainTwist ?? null,
    mengerTwist: s.mengerTwist ?? null,
  };
}

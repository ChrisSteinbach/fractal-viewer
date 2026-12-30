import type { FloorPentagrid } from "../fractal/pentagrid-floor";
import type { PaletteSelection } from "../fractal/palette";
import type { PresentationFloorPattern } from "../fractal/presentation-floor";
import type { SurfaceRealLight } from "../fractal/real-light";
import type { SurfaceLighting } from "../fractal/surface-lighting";
import type { Vec3 } from "../fractal/vec";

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
 * `persist.ts`) — the same discipline as `RENDER_STYLES`
 * and `MORPH_DETAILS`. The surface tracer's GLSL `uColorSource`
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
  // (surface-scene-systems.ts's surfaceColorSourceIndex) — the pinned honest fallback.
  "shapeTrap",
] as const;

export type SurfaceColorSource = (typeof SURFACE_COLOR_SOURCES)[number];

/**
 * Settings for the surface render (the sphere-traced implicit
 * surface — `surface-material.ts`'s GLSL tracer over `surface-de.ts`'s
 * analytic distance estimator). Persists as a render-settings block like
 * `FlameParams`/`SolidParams`, independent of whether the render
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
   * `SolidParams.lightAzimuth` — `PARAM.surfaceLightAzimuth` reuses its
   * `MIN_SOLID_LIGHT_AZIMUTH`/`MAX_SOLID_LIGHT_AZIMUTH` range. Live-reactive
   * (see the interface doc). */
  lightAzimuth: number;
  /** Light's height above the horizon in degrees. Same physical meaning as
   * `SolidParams.lightElevation` — `PARAM.surfaceLightElevation`
   * reuses its `MIN_SOLID_LIGHT_ELEVATION`/`MAX_SOLID_LIGHT_ELEVATION` range.
   * Live-reactive. */
  lightElevation: number;
  /** Fill-light floor in [0, 1]: how bright fully shadowed/occluded surfaces
   * stay. Same physical meaning as `SolidParams.ambient` —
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
   * in `AppState.customPalette`. Defaults to
   * `DEFAULT_SOLID_PALETTE` — the same gradient the solid render
   * defaults to, reused rather than redeclared, so a fresh session's two
   * converging renders share one default look; an absent or unrecognized
   * decoded value falls back to the same default (see `persist.ts`). Inert
   * while `colorSource` does not use Surface's own palette, but stored
   * regardless so it is ready the moment the user switches to one. Live-reactive, unlike
   * `FlameParams.paletteId`/`SolidParams.paletteId`: there is no
   * accumulation for the old palette to be baked into, so nothing restarts.
   */
  paletteId: PaletteSelection;
  /**
   * Per-level decay of the `"palette"` source's orbit-trap blend weight —
   * flam3's "color speed" one render over; see
   * `DEFAULT_SURFACE_COLOR_SPEED` for the endpoints. Inert for every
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
   * The default (`DEFAULT_SURFACE_ENV_LIGHT`) is deliberately
   * NON-zero, so this is a look change for existing shared links — that
   * is intended, the feature ships on. Live-reactive, like every field
   * here.
   */
  envLight: number;
  /** Solid, checker, or pentagrid floor. */
  floorPattern: PresentationFloorPattern;
  /** Checker cell width as a fraction of the session ball radius; the
   * pentagrid reads the same knob as its rhombus edge metric. */
  floorTileScale: number;
  /** Emitted floor radiance in linear light. Zero is the legacy floor. */
  floorEmission: number;
  /** The pentagrid floor's sparse authored block. Surface's copy of the
   * scene floor's Penrose details (`SceneFloor`): every floor edit
   * writes Solid's copy with it. Absent until authored. */
  floorPentagrid?: Partial<FloorPentagrid>;
  /** Surface's copy of the scene floor's Backdrop tint intent — same
   * sparse rule and same re-derivation as `SolidState.floorPaletteTie`. */
  floorPaletteTie?: boolean;
}

/** The light a session draws. Glass bends light where other sessions shade a
 * hit, so placed lights have nowhere to enter: a glass session draws the plain
 * light the document keeps beside them, without their camera exposure. */
export function sessionLight(
  params: SurfaceParams,
  glass: boolean,
): SurfaceParams {
  if (!glass || !params.lighting) return params;
  const plain = { ...params };
  delete plain.lighting;
  return plain;
}

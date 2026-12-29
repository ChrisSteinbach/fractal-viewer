import type { FloorPentagrid } from "../fractal/pentagrid-floor";
import type { PaletteSelection } from "../fractal/palette";
import type { PresentationFloorPattern } from "../fractal/presentation-floor";

/**
 * Settings for the solid render (`src/fractal/voxel.ts` + the GPU
 * raymarcher in `scene.ts`). Persists as a render-settings block like
 * `FlameParams`, independent of whether a render is active.
 * Its lighting fields deliberately remain independent from
 * `SurfaceParams`: this look shades an accumulated voxel volume through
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
  /** Solid's copy of the scene floor's on/off (`SceneFloor`); every
   * floor edit writes it together with `AppState.groundPlane`. */
  floorEnabled: boolean;
  /** Solid, checker, or pentagrid floor. */
  floorPattern: PresentationFloorPattern;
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
   * user-authored gradient in `AppState.customPalette`. Defaults to a
   * gradient (`DEFAULT_SOLID_PALETTE`) — an absent or unrecognized
   * decoded value falls back to the same default (see `persist.ts`).
   * Changing it restarts accumulation — the accumulated avgRGB bakes in the
   * palette, so there is nothing to keep (see `main.ts`).
   */
  paletteId: PaletteSelection;
}

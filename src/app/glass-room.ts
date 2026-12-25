/** What stands around rounded Glass: the studio it was made for, or the scene's
 * own floor, backdrop, light and fog, by the settings that Surface draws them
 * with. And the lens it is seen through. Exact glass runs a Surface session,
 * which reads the same settings itself. See docs/rounded-glass.md. */
import { resolveGlass, type GlassGrid } from "../fractal/glass";
import {
  GLASS_STUDIO,
  glassAdvance,
  type GlassCamera,
  type GlassLens,
  type GlassRoom,
} from "../fractal/glass-optics";
import {
  pentagridDerived,
  resolveFloorPentagrid,
} from "../fractal/pentagrid-floor";
import { realLightLensBlur, realLightLensOpen } from "../fractal/real-light";
import { lightFrom } from "../fractal/vec";
import { hexToRgb01 } from "./constants";
import { createGlassStudioBackground } from "./preset-background";
import {
  resolveSceneBackground,
  sceneFloor,
  SURFACE_FLOOR_PATTERNS,
  type AppState,
} from "./state";

const studioBackground = createGlassStudioBackground().custom!;

export function glassRoom(
  state: AppState,
  { center, extent: radius }: Pick<GlassGrid, "center" | "extent">,
): GlassRoom {
  if (resolveGlass(state.glass).surroundings === "studio") {
    return { center, radius, ...GLASS_STUDIO, background: studioBackground };
  }
  // The scene's one floor, as Surface's block carries it: Glass and Surface
  // read the same copy (state.ts's SceneFloor), which is what a pre-join link
  // with two different floors showed in Glass before.
  const floor = sceneFloor(state, "surface");
  const pattern = floor.enabled
    ? SURFACE_FLOOR_PATTERNS.indexOf(floor.pattern)
    : -1;
  const block =
    pattern === 2 ? resolveFloorPentagrid(floor.pentagrid) : undefined;
  const { surface } = state;
  return {
    center,
    radius,
    background: resolveSceneBackground(state),
    shape: state.background.shape ?? "linear",
    pattern,
    tileScale: floor.tileScale,
    emission: floor.emission,
    pentagrid: block
      ? { block, derived: pentagridDerived(block, radius, floor.tileScale) }
      : undefined,
    light: {
      direction: lightFrom(surface.lightAzimuth, surface.lightElevation),
      ambient: surface.ambient,
      environment: surface.envLight,
    },
    fog: {
      density: state.fogDensity,
      tint: hexToRgb01(state.fogTint),
      strength: state.fogTintStrength,
    },
  };
}

/** The lens of a scene with Depth of Field, sharp where Surface is: at the
 * picked place, or the middle of the shape. It blurs by the same share of the
 * picture as Real light's does, and closes for a place beside the camera. */
export function glassLens(
  { surface }: AppState,
  { eye, forward, tanHalfFov }: GlassCamera,
  center: GlassRoom["center"],
): GlassLens | undefined {
  const away = glassAdvance(surface.focus ?? center, eye, -1);
  const focus = away.reduce((sum, a, k) => sum + a * forward[k], 0);
  const blur =
    realLightLensBlur(surface) *
    realLightLensOpen(focus / Math.max(Math.hypot(...away), 1e-30));
  return blur > 0
    ? { radius: 2 * blur * tanHalfFov * focus, focus }
    : undefined;
}

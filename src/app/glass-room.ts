/** What stands around rounded Glass: the studio it was made for, or the scene's
 * own floor, backdrop, light and fog, by the settings that Surface draws them
 * with. And the lens it is seen through. Exact glass runs a Surface session,
 * which reads the same settings itself. See docs/rounded-glass.md. */
import { type GlassGrid } from "../fractal/glass";
import { resolveGlass } from "../fractal/glass-settings";
import {
  GLASS_STUDIO,
  glassAdvance,
  type GlassCamera,
  type GlassLens,
  type GlassRoom,
} from "../fractal/glass-optics";
import type { GlassFrame } from "../fractal/glass-gpu";
import {
  pentagridDerived,
  resolveFloorPentagrid,
} from "../fractal/pentagrid-floor";
import { realLightLensBlur, realLightLensOpen } from "../fractal/real-light";
import type { Vec3 } from "../fractal/vec";
import { lightFrom } from "../fractal/vec";
import { hexToRgb01 } from "../fractal/color";
import { createGlassStudioBackground } from "./preset-background";
import { sceneFloor } from "./state-floor";
import type { AppState } from "./state-model";
import { PRESENTATION_FLOOR_PATTERNS } from "../fractal/presentation-floor";
import { resolveSceneBackground } from "./on-screen";
import { focusMovedTo, type FocusInView } from "./surface-focus";

const studioBackground = createGlassStudioBackground().custom!;

export function glassRoom(
  state: AppState,
  { center, extent: radius }: Pick<GlassGrid, "center" | "extent">,
): GlassRoom {
  if (resolveGlass(state.glass).surroundings === "studio") {
    return { center, radius, ...GLASS_STUDIO, background: studioBackground };
  }
  // The scene's one floor, as Surface's block carries it: Glass and Surface
  // read the same copy (state-floor.ts's SceneFloor), which is what a pre-join link
  // with two different floors showed in Glass before.
  const floor = sceneFloor(state, "surface");
  const pattern = floor.enabled
    ? PRESENTATION_FLOOR_PATTERNS.indexOf(floor.pattern)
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

/** The place that is sharp, seen from the camera: at the picked place, or the
 * middle of the shape, as in Surface. */
function sharpPlace(
  { surface }: AppState,
  { eye, forward }: GlassCamera,
  center: Vec3,
): { away: number; depth: number } {
  const to = glassAdvance(surface.focus ?? center, eye, -1);
  return {
    away: Math.hypot(...to),
    depth: to.reduce((sum, a, k) => sum + a * forward[k], 0),
  };
}

/** The lens of a scene with Depth of Field. It blurs by the same share of the
 * picture as Real light's does, and closes for a place beside the camera. */
export function glassLens(
  state: AppState,
  camera: GlassCamera,
  center: Vec3,
): GlassLens | undefined {
  const { away, depth: focus } = sharpPlace(state, camera, center);
  const blur =
    realLightLensBlur(state.surface) *
    realLightLensOpen(focus / Math.max(away, 1e-30));
  return blur > 0
    ? { radius: 2 * blur * camera.tanHalfFov * focus, focus }
    : undefined;
}

/** How far off the sharp place is, for the panel. */
export function glassFocusInView(
  state: AppState,
  { camera, room }: GlassFrame,
): FocusInView {
  const { depth } = sharpPlace(state, camera, room.center);
  return { distance: depth, radius: room.radius };
}

/** The sharp place once the panel moves it to a distance. */
export function glassFocusMovedTo(
  { surface }: AppState,
  { camera, room }: GlassFrame,
  distance: number,
): Vec3 {
  return focusMovedTo(distance, surface.focus ?? room.center, {
    camPos: camera.eye,
    camForward: camera.forward,
  });
}

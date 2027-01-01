/** The comparison page supplies the authored Pearls scenes and app defaults. */
import {
  PRESET_SPHERE_INVERSIONS,
  PRESET_SURFACE_ROOMS,
  PRESET_VIEWS,
} from "../../examples/presets-tables";
import { hexToRgb01 } from "../../look/color";
import { lightDirection } from "../../shape/vec";
import { rotorMatrix } from "../../view/rotor4";
import { createGlassStudioBackground } from "../preset-background";
import { presetCameraPose, presetRotorPair } from "../preset-view";
import {
  DEFAULT_FOG_DENSITY,
  DEFAULT_FOG_TINT,
  DEFAULT_FOG_TINT_STRENGTH,
  DEFAULT_SOLID_AMBIENT,
  DEFAULT_SOLID_LIGHT_AZIMUTH,
  DEFAULT_SOLID_LIGHT_ELEVATION,
  DEFAULT_SURFACE_COLOR_SPEED,
  DEFAULT_SURFACE_ENV_LIGHT,
} from "../state-params";
import { SPHERE_INVERSION_GLASS_MAX_DEPTH } from "../surface-optics-backend";
import type { SurfaceTransportEnvelopeInputs } from "./surface-transport-envelope";

export function surfaceEnvelopeInputs(): SurfaceTransportEnvelopeInputs {
  const scenes = (["glassPearls", "glassPearls4"] as const).map((preset) => {
    const view = PRESET_VIEWS[preset];
    const block = PRESET_SPHERE_INVERSIONS[preset]?.();
    const room = PRESET_SURFACE_ROOMS[preset];
    if (!view || !block || !room)
      throw new Error(`glass envelope: ${preset} lost its view, block or room`);
    const camera = { ...presetCameraPose(view), fov: view.camera.fov };
    const view4 = view.fourD
      ? {
          rotor: rotorMatrix(presetRotorPair(view.fourD)),
          w0: view.fourD.w0,
          sliceHalfW: 0,
        }
      : null;
    return { preset, block, camera, view4, room };
  });
  return {
    scenes,
    background: createGlassStudioBackground().custom!,
    look: {
      lightDir: lightDirection(
        DEFAULT_SOLID_LIGHT_AZIMUTH,
        DEFAULT_SOLID_LIGHT_ELEVATION,
      ),
      ambient: DEFAULT_SOLID_AMBIENT,
      envLight: DEFAULT_SURFACE_ENV_LIGHT,
      fogDensity: DEFAULT_FOG_DENSITY,
      fogTint: hexToRgb01(DEFAULT_FOG_TINT),
      fogTintStrength: DEFAULT_FOG_TINT_STRENGTH,
      colorSpeed: DEFAULT_SURFACE_COLOR_SPEED,
    },
    maxDepth: SPHERE_INVERSION_GLASS_MAX_DEPTH,
  };
}

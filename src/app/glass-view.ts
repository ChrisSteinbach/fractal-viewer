/** The live Glass renderer's document inputs and moving quality policy.
 * Both dimensions share the skin and picture; only the 4D view supplies a
 * rotor and a slice. See docs/rounded-glass.md. */
import { findSlotCapacityOverflow } from "../fractal/flame-gpu";
import { glassFit, glassGrid, glassTint, resolveGlass } from "../fractal/glass";
import type { GlassPose, GlassSystem } from "../fractal/glass";
import {
  GLASS_STUDIO,
  glassAdvance,
  glassInterval,
  type GlassCamera,
  type GlassRoom,
} from "../fractal/glass-optics";
import {
  pentagridDerived,
  resolveFloorPentagrid,
} from "../fractal/pentagrid-floor";
import type { Transform } from "../fractal/types";
import { glassQuality, type GlassPicture } from "./glass-compute";
import { createGlassStudioBackground } from "./preset-background";
import {
  resolveSceneBackground,
  SURFACE_FLOOR_PATTERNS,
  systemIsNonFlat,
  type AppState,
} from "./state";
import { deriveSurfaceEligibility } from "./surface-eligibility";

export const GLASS_WEBGPU_REASON =
  "Glass needs WebGPU. Enable hardware acceleration or try another browser.";

export function glassDocumentRefusal(state: AppState): string | null {
  if (state.sphereInversion)
    return "Glass needs a point attractor. Use Surface for sphere inversion.";
  if (state.sphairahedron)
    return "Glass needs a point attractor. Use Surface for sphairahedra.";
  if (state.mengerTwist)
    return "Glass needs a point attractor. Use Surface for the Menger carve.";
  const final = state.finalTransform ?? null;
  const lists = state.transforms.map((transform) => transform.variations);
  if (final) lists.push(final.variations);
  if (findSlotCapacityOverflow(lists)) {
    return "A map has too many variations for Glass. Remove a variation to continue.";
  }
  // Ask the shared route about the authored maps. Trap geometry, tiling and
  // lighting are independent of whether the maps define a forward set.
  const { kind } = deriveSurfaceEligibility(
    state.transforms,
    final,
    state.symmetry,
    { computeAvailable: true },
    state.schedule,
  );
  if (kind === "bulb" || kind === "escape" || kind === "escape4") {
    return "Glass needs a point attractor. Use Surface for escape-time formulas.";
  }
  return null;
}

function glassMap(transform: Transform): Transform {
  // The reused generators consume the map geometry, selection and plot
  // weight. Glass colors by map identity and ignores Surface materials.
  const map = { ...transform };
  delete map.finish;
  delete map.optics;
  delete map.surfacePattern;
  delete map.colorSpeed;
  return map;
}

export function glassSystem(state: AppState): GlassSystem {
  return {
    transforms: state.transforms.map(glassMap),
    finalTransform: state.finalTransform
      ? glassMap(state.finalTransform)
      : null,
    symmetry: state.symmetry,
    schedule: state.schedule,
    depthLift: state.depthLift,
    fourD: systemIsNonFlat(state),
  };
}

const studioBackground = createGlassStudioBackground().custom!;

/** The fit has no pose, appearance or resolution input. Keep it across
 * camera changes, coating edits and color-only map edits. */
export class GlassView {
  private state?: AppState;
  private system?: GlassSystem;
  private fit?: ReturnType<typeof glassFit>;
  private fitKey = "";

  picture(
    state: AppState,
    pose: GlassPose | null,
    viewCamera: GlassCamera,
    width: number,
    height: number,
    software: boolean,
  ): GlassPicture {
    if (this.state !== state || !this.system || !this.fit) {
      this.state = state;
      this.system = glassSystem(state);
      const geometry = (map: Transform) => {
        const geometry = { ...map };
        delete geometry.colorIndex;
        return geometry;
      };
      const key = JSON.stringify({
        ...this.system,
        transforms: this.system.transforms.map(geometry),
        finalTransform:
          this.system.finalTransform && geometry(this.system.finalTransform),
      });
      if (!this.fit || key !== this.fitKey) {
        this.fit = glassFit(this.system);
        this.fitKey = key;
      }
    }
    const settings = resolveGlass(state.glass);
    const ball = this.fit;
    const quality = glassQuality(this.system.fourD, software);
    const grid = glassGrid(ball, pose, settings, quality.size);
    let camera = viewCamera;
    if (settings.look === "sealed" && camera.target) {
      // Keep magnification continuous when an ordinary dolly would step
      // through the core. The narrower lens keeps the same target footprint.
      const outward = glassAdvance([0, 0, 0], camera.forward, -1);
      const distance = Math.hypot(
        ...glassAdvance(camera.eye, camera.target, -1),
      );
      const [entry, exit] = glassInterval(grid, camera.target, outward);
      // Leave enough distance to see the front of the coating under the
      // narrow lens, including when a corner reaches the fitted boundary.
      const exterior = exit + 0.65 * grid.radius;
      if (exit > 0 && distance >= entry && exterior > distance) {
        camera = {
          ...camera,
          eye: glassAdvance(camera.target, outward, exterior),
          tanHalfFov: camera.tanHalfFov * (distance / exterior),
        };
      }
    }
    const { center, extent: radius } = grid;
    let room: GlassRoom;
    if (settings.surroundings === "studio") {
      room = { center, radius, ...GLASS_STUDIO, background: studioBackground };
    } else {
      const { floorPattern, floorTileScale, floorEmission, floorPentagrid } =
        state.surface;
      const pattern = state.groundPlane
        ? SURFACE_FLOOR_PATTERNS.indexOf(floorPattern)
        : -1;
      const block =
        pattern === 2 ? resolveFloorPentagrid(floorPentagrid) : undefined;
      room = {
        center,
        radius,
        background: resolveSceneBackground(state),
        shape: state.background.shape ?? "linear",
        pattern,
        tileScale: floorTileScale,
        emission: floorEmission,
        pentagrid: block
          ? { block, derived: pentagridDerived(block, radius, floorTileScale) }
          : undefined,
      };
    }
    return {
      system: this.system,
      ball,
      settings,
      pose,
      quality,
      frame: { camera, room, width, height, tint: glassTint(settings) },
    };
  }
}

/** Raster reductions precede grid/point reductions. A parked view gets
 * full device quality, with export using its own storage-bounded bands. */
export function glassRaster(
  width: number,
  height: number,
  maxPixels: number,
  software: boolean,
  rung: number,
) {
  const scale = rung === 0 ? 1 : rung === 1 ? 0.75 : 0.5;
  const budget = software && rung > 0 ? Math.min(maxPixels, 48_000) : maxPixels;
  const ratio = Math.min(scale, Math.sqrt(budget / (width * height)));
  return {
    width: Math.max(1, Math.floor(width * ratio)),
    height: Math.max(1, Math.floor(height * ratio)),
  };
}

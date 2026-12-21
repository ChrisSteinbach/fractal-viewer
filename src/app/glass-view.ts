/** The live Glass renderer's document inputs and moving quality policy.
 * Both dimensions share the skin and picture; only the 4D view supplies a
 * rotor and a slice. See docs/rounded-glass.md. */
import { findSlotCapacityOverflow } from "../fractal/flame-gpu";
import {
  glassGrid,
  glassMeasure,
  glassOrbitFrame,
  glassTint,
  isGlassOrbitSource,
  resolveGlass,
} from "../fractal/glass";
import type { GlassOrbitFrame, GlassPose, GlassSystem } from "../fractal/glass";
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
import { glassColoringPalette, glassPointColoring } from "./glass-color";
import {
  glassQuality,
  type GlassPicture,
  type GlassPointColor,
} from "./glass-compute";
import { glassFamily, glassFormula } from "./glass-source";
import { surfaceTrapIndices } from "./surface-slots";
import { createGlassStudioBackground } from "./preset-background";
import {
  resolveSceneBackground,
  sceneFloor,
  SURFACE_FLOOR_PATTERNS,
  systemIsNonFlat,
  type AppState,
} from "./state";

export const GLASS_WEBGPU_REASON =
  "Glass needs WebGPU. Enable hardware acceleration or try another browser.";

export function glassDocumentRefusal(state: AppState): string | null {
  try {
    if (glassFamily(state)) return null;
  } catch (error) {
    return error instanceof Error ? error.message : "Invalid Glass subject.";
  }
  const final = state.finalTransform ?? null;
  const lists = state.transforms.map((transform) => transform.variations);
  if (final) lists.push(final.variations);
  if (findSlotCapacityOverflow(lists)) {
    return "A map has too many variations for Glass. Remove a variation to continue.";
  }
  return null;
}

function glassMap(transform: Transform): Transform {
  // The reused generators consume the map geometry, selection and plot
  // weight. Glass colors by map identity and ignores Surface materials.
  const map = { ...transform };
  delete map.finish;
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
  private fit?: ReturnType<typeof glassMeasure>;
  /** Measured on first use by an orbit source, then kept with the fit. */
  private orbitFrame?: GlassOrbitFrame;
  private formula?: ReturnType<typeof glassFormula>;
  private fitKey = "";

  formulaFor(state: AppState): ReturnType<typeof glassFormula> | undefined {
    if (this.state !== state || !this.system) {
      const family = glassFamily(state);
      this.formula = family ? glassFormula(state, family) : undefined;
      this.system = glassSystem(state);
      this.state = state;
      if (!this.formula) {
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
          this.fit = glassMeasure(this.system);
          this.orbitFrame = undefined;
          this.fitKey = key;
        }
      }
    }
    return this.formula;
  }

  picture(
    state: AppState,
    pose: GlassPose | null,
    viewCamera: GlassCamera,
    width: number,
    height: number,
    software: boolean,
  ): GlassPicture {
    const formula = this.formulaFor(state);
    const system = this.system!;
    const settings = resolveGlass(state.glass);
    const ball = formula?.ball ?? this.fit!.ball;
    const quality = glassQuality(formula?.fourD ?? system.fourD, software);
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
      // The scene's one floor, as Surface's block carries it: Glass and
      // Surface read the same copy (state.ts's SceneFloor), which is what a
      // pre-join link with two different floors showed in Glass before.
      const floor = sceneFloor(state, "surface");
      const pattern = floor.enabled
        ? SURFACE_FLOOR_PATTERNS.indexOf(floor.pattern)
        : -1;
      const block =
        pattern === 2 ? resolveFloorPentagrid(floor.pentagrid) : undefined;
      room = {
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
      };
    }
    let pointColor: GlassPointColor | undefined;
    if (!formula) {
      const fit = this.fit!;
      pointColor = glassPointColor(
        state,
        system,
        fit,
        () => (this.orbitFrame ??= glassOrbitFrame(system, fit.ball)),
      );
    }
    return {
      system,
      formula,
      pointColor,
      ball,
      settings,
      pose,
      quality,
      frame: { camera, room, width, height, tint: glassTint(settings) },
    };
  }
}

/** A map scene's colors, absent for By Transform. Height and Radius use the
 * ramps measured with the fit; an orbit source measures from Surface's
 * bound over Surface's walk depth, with Surface's per-map trap values and
 * Color speed. */
export function glassPointColor(
  state: AppState,
  system: GlassSystem,
  fit: ReturnType<typeof glassMeasure>,
  orbitFrame: () => GlassOrbitFrame,
): GlassPointColor | undefined {
  const source = resolveGlass(state.glass).colorSource;
  if (source === "transform") return undefined;
  const palette = glassColoringPalette(glassPointColoring(state));
  if (!isGlassOrbitSource(source))
    return { source: fit.ramps[source], palette };
  const frame = orbitFrame();
  return {
    source: {
      mode: source,
      center: frame.center,
      scale: 1 / frame.radius,
      decay: state.surface.colorSpeed,
      steps: frame.steps,
      values: surfaceTrapIndices(
        system.transforms,
        system.transforms.map((_, baseIndex) => ({ baseIndex })),
      ),
    },
    palette,
  };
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

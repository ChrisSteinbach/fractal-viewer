/**
 * The one import path for presets. The ordered list of menu keys is
 * `presets-catalog.ts`, the constructors live in the `presets-*.ts` family
 * modules and the side tables in `presets-tables.ts`. All of them come through
 * here, so none of them may import this file.
 */

import type { Rng } from "./rng";
import type { Transform } from "./types";
export {
  defaultTransforms,
  sierpinskiTetrahedron,
  mengerSponge,
  hyperMengerSpongeTransforms,
  spiral,
  sierpinskiPyramid,
  octahedronFlake,
  icosahedronFlake,
  dodecahedronFlake,
  jerusalemCube,
  chiralLace,
  pentatope,
  doubleRotation,
  tesseract,
  sixteenCellFlake,
  twentyFourCellFlake,
  duoprism,
} from "./presets-flakes";
export { barnsleyFern, curlingFern, hyperfern } from "./presets-fern";
export {
  conjugateApart,
  fernSpongeIsolated,
  fernSpongeLeak,
  gearworks,
  starFoundry,
} from "./presets-compositions";
export {
  radiolarian,
  swirlFlame,
  dyedSpiral,
  juliaSet,
  juliaDust,
  juliaIsland,
  juliaSnowflake,
  juliaSnowflakeLens,
  juliaPinwheel,
  juliaPinwheelLens,
  mandelboxLattice,
  hopfBloom,
  juliaStrata,
  pentatopePinwheel,
} from "./presets-flame";
export {
  mandelboxClassic,
  mandelboxRings,
  mandelboxCube,
  foldChain,
  foldChainBoulder,
  foldChainFlower,
  mandelbulbClassic,
  mandelbulbOffset,
  mandelbulbRotated,
  hybridChainCube,
  hybridChainCraters,
  hybridChainQuaternion,
  mandelboxBrick,
  mandelboxColumn,
  brickRosette,
  hybridChainShells,
  turnedShells,
} from "./presets-escape";
export {
  defaultFinalTransform,
  swirlTetrahedronLens,
  swirlPentatopeLens,
  twistedSpongeMaps,
  twistedSponge4Maps,
  twistedSpongeLens,
  twistedSponge4Lens,
  twistedSpongeBurstLens,
  twistedSponge4BurstLens,
  mandelboxKifs,
  hyperkifs,
  woodGrain,
} from "./presets-surface";
export { christmasTree, snowCrystal } from "./presets-scenes";
export { PRESET_NAMES, presetTransforms, type Preset } from "./presets-catalog";
export {
  PRESET_RENDER_HINTS,
  PRESET_FINALS,
  PRESET_PALETTES,
  PRESET_SYMMETRIES,
  PRESET_SCHEDULES,
  PRESET_TILINGS,
  PRESET_TRAPS,
  PRESET_SURFACE_PALETTES,
  PRESET_SURFACE_ROOMS,
  PRESET_GLASS,
  PRESET_SPHERE_INVERSIONS,
  PRESET_MENGER_TWISTS,
  PRESET_SPHAIRAHEDRONS,
  PRESET_VIEWS,
  type PresetFourDView,
  type PresetView,
} from "./presets-tables";

/** Lowest unused id in a transform list (max existing id + 1, or 0 if empty). */
export function nextId(transforms: Transform[]): number {
  return transforms.reduce((max, t) => Math.max(max, t.id), -1) + 1;
}

/**
 * Append a new transform on a widening spiral, mirroring the viewer's "+ Add"
 * button. Returns a new array — the input is not mutated. Vertical jitter uses
 * the injected RNG so tests can make it deterministic.
 */
export function appendTransform(
  transforms: Transform[],
  rng: Rng = Math.random,
): Transform[] {
  const angle = transforms.length * 2.4;
  const added: Transform = {
    id: nextId(transforms),
    position: [
      Math.cos(angle) * 0.6,
      (rng() - 0.5) * 0.6,
      Math.sin(angle) * 0.6,
    ],
    rotation: [0, 0, 0],
    scale: [0.5, 0.5, 0.5],
  };
  return [...transforms, added];
}

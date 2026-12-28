/**
 * The preset catalog, and the one import path for presets. `PRESETS` is the
 * ordered list of menu keys; the constructors live in the `presets-*.ts` family
 * modules and the side tables in `presets-tables.ts`, all re-exported here.
 */

import {
  fernSpongeIsolated,
  fernSpongeLeak,
  gearworks,
  starFoundry,
} from "./presets-compositions";
import {
  brickRosette,
  foldChain,
  foldChainBoulder,
  foldChainFlower,
  hybridChainCraters,
  hybridChainCube,
  hybridChainQuaternion,
  hybridChainShells,
  mandelboxBrick,
  mandelboxClassic,
  mandelboxColumn,
  mandelboxCube,
  mandelboxRings,
  mandelbulbClassic,
  mandelbulbOffset,
  mandelbulbRotated,
  turnedShells,
} from "./presets-escape";
import {
  barnsleyFern,
  curlingFern,
  hyperfern,
  inverseCompatibleFern,
} from "./presets-fern";
import {
  chiralLace,
  defaultTransforms,
  dodecahedronFlake,
  doubleRotation,
  duoprism,
  hyperMengerSpongeTransforms,
  icosahedronFlake,
  jerusalemCube,
  mengerSponge,
  octahedronFlake,
  pentatope,
  sierpinskiPyramid,
  sierpinskiTetrahedron,
  sixteenCellFlake,
  spiral,
  tesseract,
  twentyFourCellFlake,
} from "./presets-flakes";
import {
  dyedSpiral,
  hopfBloom,
  juliaDust,
  juliaIsland,
  juliaPinwheel,
  juliaSet,
  juliaSnowflake,
  juliaStrata,
  mandelboxLattice,
  pentatopePinwheel,
  radiolarian,
  swirlFlame,
} from "./presets-flame";
import {
  fourFinishes,
  hyperkifs,
  mandelboxKifs,
  twistedSponge4Maps,
  twistedSpongeMaps,
  woodGrain,
} from "./presets-surface";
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
  pentatopePinwheelLens,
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
  fourFinishes,
  fourFinishesLens,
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
  type PresetCameraView,
  type PresetFourDView,
  type PresetView,
} from "./presets-tables";

/**
 * The named systems offered in the preset menu, mapped to their transform
 * factories. `default` is the system the viewer boots with (see
 * {@link defaultTransforms}); listing it here keeps the startup fractal
 * selectable from the menu instead of being an orphan you can never return to.
 *
 * This record is the single source of truth for both the {@link Preset} type
 * and the menu↔factory mapping ({@link presetTransforms}), so adding a preset
 * is one edit and the option list in `index.html` is checked against these keys
 * by `ui-library.test.ts`.
 */
const PRESETS = {
  default: defaultTransforms,
  sierpinski: sierpinskiTetrahedron,
  menger: mengerSponge,
  spiral,
  pyramid: sierpinskiPyramid,
  octahedron: octahedronFlake,
  icosahedron: icosahedronFlake,
  dodecahedron: dodecahedronFlake,
  jerusalem: jerusalemCube,
  chiral: chiralLace,
  barnsley: barnsleyFern,
  curling: curlingFern,
  // The xaos (graph-directed selection) pair — chaos rows' reachability
  // proof: two systems in one space, isolated and 1%-leaked. Points, Flame,
  // solid and inverse Surface render them; chi-blind forward escape routing
  // remains forbidden.
  fernSponge: fernSpongeIsolated,
  fernSpongeLeak,
  // The scheduled-hybrid post-word's reachability proof, third member of
  // the fern-and-sponge family: system A alone here — the schedule block
  // (B = the sponge, depth 2) rides PRESET_SCHEDULES, exactly as a lens
  // rides PRESET_FINALS.
  spongeOfFerns: inverseCompatibleFern,
  // The shape-emitter (condensation) reachability proof, fourth member of
  // the multi-system family: a Sierpinski tetrahedron of gear wheels.
  gearworks,
  // Tier-3's built-in mesh reachability proof: one catalog id supplies both
  // the area-weighted emitter and baked-SDF Surface term.
  starFoundry,
  radiolarian,
  swirl: swirlFlame,
  dyedSpiral,
  julia: juliaSet,
  juliaDust,
  // The julia family's SHOWCASES, beside the two austere
  // proofs above — see `scripts/julia-flame.harness.ts` for the sheet
  // these three were picked off, and {@link juliaSet}'s doc for why the
  // proofs could not simply be prettied up instead.
  juliaIsland,
  juliaSnowflake,
  juliaPinwheel,
  mandelbox: mandelboxLattice,
  mandelboxKifs,
  // The surface FINISH showcase — four maps in four materials, one of
  // them deliberately unauthored (see fourFinishes).
  fourFinishes,
  // The Surface swirl pair uses the original affine attractors unchanged;
  // their bounded plot-time deformation lives in PRESET_FINALS.
  swirlTetrahedron: sierpinskiTetrahedron,
  // The twisted-sponge pair: the SHARED-TWIST Menger (3D) and hyper-Menger
  // (4D) — every map carrying the reference construction's own 53.13° Y
  // rotation (twistedSpongeMaps) — through a strong sphere-fold FINAL lens
  // (PRESET_FINALS): the shipped approximation of the "bent, swollen sponge
  // ball" look whose exact construction (a fixed rotation applied to the
  // SDF's query point between carve levels) no finite IFS can express. The
  // tuned composition measured against the reference image: the twist alone
  // keeps cells but a box outline; the lens alone reads shallow; both give
  // the round crusty ball with curved brick chains (twistedSpongeLens's doc
  // carries the figures). The 4D half is Surface-hinted like its 3D
  // sibling: the compute tracer's 4D record cap (SURFACE4_COMPUTE_MAX_MAPS)
  // carries the hyper-Menger's 48 maps, while the WebGL fallback's 24-map
  // block (SURFACE4_MAX_MAPS) does not — so the routes past 24 maps are
  // compute-only, the same disclosure class every fold-shaped 4D system
  // rides (the fold-final lens makes these fold-shaped), and a machine
  // without compute refuses the load with that reason.
  twistedSponge: twistedSpongeMaps,
  twistedSponge4: twistedSponge4Maps,
  // The burst sibling: the SAME shared-twist sponge maps through the
  // OPPOSITE lens regime — a wide-band origin-centred fold that inverts
  // nearly the whole sponge, curling every brick chain into an arc (the
  // tuned lens keeps most of the sponge outside its narrow band, which is
  // where its remaining straight plates live). twistedSpongeBurstLens's doc
  // carries the regime argument and the from-scratch recipe.
  twistedSpongeBurst: twistedSpongeMaps,
  twistedSponge4Burst: twistedSponge4Maps,
  // The escape-time set's own presets: the mode had none, so the
  // only route in was authoring a lone fold map by hand.
  mandelboxClassic,
  mandelboxRings,
  mandelboxCube,
  // The shape-trap channel's reachability proof: the SAME canonical
  // Mandelbox, composed with the peace-sign trap that rides
  // PRESET_TRAPS exactly as a lens rides PRESET_FINALS — the system is
  // the classic's because the preset's subject is the COLOR channel, and
  // the reference image it reproduces is that object with the icon
  // stamped at every scale.
  mandelboxPeace: mandelboxClassic,
  // The escape-time CHAINS: the transform list became a
  // hybrid formula chain and both shader mirrors learned to cycle it, but
  // every preset above is still ONE map — so the composition had no way in.
  foldChain,
  foldChainBoulder,
  foldChainFlower,
  // Trap-as-geometry's reachability proof: the familiar two-link fold chain
  // unioned with gear copies pulled back from every post-link orbit level.
  // The transform word stays fold-only; the geometry block rides
  // PRESET_TRAPS, beside Mandelbox Peace's color-only block.
  foldChainGear: foldChain,
  // The escape-time family's THIRD object: the Mandelbulb had
  // an estimator, two shader mirrors and no way in at all.
  mandelbulbClassic,
  mandelbulbOffset,
  mandelbulbRotated,
  // The first CROSS-FAMILY chains: a link need not be a fold — the
  // chain also admits the two power maps, so a Mandelbox and a Mandelbulb (or
  // a quaternion square) can ride one formula chain instead of shipping as
  // three separate, uncombinable modes.
  hybridChainCube,
  hybridChainCraters,
  hybridChainQuaternion,
  // The first non-flat presets: systems whose w extension is in play.
  pentatope,
  swirlPentatope: pentatope,
  doubleRotation,
  // The accepted patterned-material showcase. Its deliberately simple
  // affine4 partitions and exact Wood values are documented at woodGrain.
  woodGrain,
  // The second wave of 4D systems: the remaining regular polytopes
  // small enough to converge as flakes (the 120-/600-cell's hundreds of maps
  // are not), a duoprism, and the fern bent through w.
  sixteenCell: sixteenCellFlake,
  duoprism,
  tesseract,
  twentyFourCell: twentyFourCellFlake,
  // Finite-reflection Surface showcases measured by tiling.harness.ts. These
  // keep their familiar base systems as distinct whole-document presets so
  // PRESET_TILINGS can install the authored group without making an ordinary
  // Octahedron/Pentatope/24-Cell load inherit a rendering-only side effect.
  tiledOctahedron: octahedronFlake,
  tiledPentatope: pentatope,
  tiledTwentyFourCell: twentyFourCellFlake,
  // The mirrored-lattice landscape showcases, measured by the 2026-08-31
  // real-Iris lattice gate: the same base systems as the finite trio, the
  // cell scale 1.6 the gate fixtures rendered at (45-75% frame coverage on
  // the verified display). PRESET_TILINGS installs the authored lattice
  // block the same way it installs the finite groups.
  mirroredLattice: sierpinskiTetrahedron,
  mirroredLattice4: pentatope,
  hyperfern,
  // The 4D escape-time trio: every preset above it is
  // flat by gate, so the mode the site is named after had no 4D entry at
  // all. Each of these three is refused by `analyzeEscapeSystem` ("map N
  // extends into 4D") and admitted by `analyzeEscapeSystem4` — objects no 3D
  // document can express, picked off `scripts/escape-4d.harness.ts`.
  mandelboxBrick,
  mandelboxColumn,
  hybridChainShells,
  // The 4D escape-time pair's second wave: the sibling link-turn of
  // hybridChainShells (the head link, the measured opposite of the power
  // link's rotation cost), and mandelboxBrick under the smallest wedge that
  // is not a no-op on its slice.
  turnedShells,
  brickRosette,
  // The contracting 4D fold frontier's preset: mandelboxKifs one dimension
  // up, the shipped way into the 4D fold kernel.
  hyperkifs,
  // The PLAIN hyper-Menger sponge — the menger preset's construction one
  // dimension up (the 48-survivor rule hyperMengerSpongeTransforms encodes),
  // and the plain subject the 4D Menger showcases decorate: twistedSponge4
  // shares its maps under a twist and a lens, mengerCarve4 traces the carve
  // family's twisted construction, and glassMenger4 coats a posed slice.
  // The explorer preset has no twist, lens, render hint or authored
  // view — the explorer preset its 3D sibling is. Its w = 0 cross-section is
  // the 3D Menger itself (the w indicator sits at 2 there, never in a middle
  // third), so the 4D structure is what the other three axes' slabs add.
  hyperMenger: hyperMengerSpongeTransforms,
  // The first 4D FLAME compositions: the 4D flame path (CPU + WGSL, both
  // w-depth colored) shipped with no preset reaching it. Each is a
  // composition no flat document can express — two interlocked rings of
  // maps on a Clifford torus, four Julia universes stacked along w, and
  // the pentatope gasket through a 4D plot-time lens — and each carries
  // its authored view in PRESET_VIEWS because the pose is part of the
  // picture.
  hopfBloom,
  juliaStrata,
  pentatopePinwheel,
  // The sphere-inversion family's showcases. Each one's SUBJECT is its
  // PRESET_SPHERE_INVERSIONS block, which replaces the transform system as
  // the scene's subject in every renderer that draws the family (Points
  // samples the seed orbit, Surface traces it). The transforms underneath
  // are a PLACEHOLDER the document still has to carry: the Sierpinski
  // tetrahedron, the smallest contracting system every renderer and gate
  // admits, and FLAT, so the block's arrangement alone decides whether the
  // scene is 3D or 4D (scene-dimension.ts). Removing the block later (the
  // next preset load clears it) leaves an ordinary, valid scene.
  inversionPearls: sierpinskiTetrahedron,
  inversionCubePearls: sierpinskiTetrahedron,
  inversionVault: sierpinskiTetrahedron,
  inversionLace: sierpinskiTetrahedron,
  inversionTetraFrame: sierpinskiTetrahedron,
  inversionDodecaWindows: sierpinskiTetrahedron,
  inversionRhombiLace: sierpinskiTetrahedron,
  inversionIcosidodecaStar: sierpinskiTetrahedron,
  inversionVault4: sierpinskiTetrahedron,
  inversionMedallions4: sierpinskiTetrahedron,
  glassSwirl: swirlFlame,
  glassMenger: mengerSponge,
  glassMenger4: hyperMengerSpongeTransforms,
  glassPearls: sierpinskiTetrahedron,
  glassPearls4: sierpinskiTetrahedron,
  // The twisted mod-Menger CARVE family's showcases — the exact
  // construction the `twistedSponge` pair approximates with a lens. The
  // SUBJECT is the PRESET_MENGER_TWISTS block, which replaces the transform
  // system as the scene's subject in Surface (the sphere-inversion presets'
  // placeholder shape: the Sierpinski tetrahedron, the smallest contracting
  // system every gate admits, and FLAT, so the block's own w extension
  // alone decides whether the scene is 3D or 4D). Removing the block later
  // (the next preset load clears it) leaves an ordinary, valid scene.
  mengerCarve: sierpinskiTetrahedron,
  mengerCarve4: sierpinskiTetrahedron,
  // The sphairahedron family's showcases — the exact constructions the
  // owner-approved sheets rendered (the SUBJECT is the
  // PRESET_SPHAIRAHEDRONS block, which replaces the transform system as
  // the scene's subject in Points and Surface; the sphere-inversion
  // presets' placeholder shape: the Sierpinski tetrahedron, the smallest
  // contracting system every gate admits, and FLAT, so the block's own
  // family field alone decides the scene's dimension). Removing the block
  // later (the next preset load clears it) leaves an ordinary, valid scene.
  sphairaQuasisphere: sierpinskiTetrahedron,
  sphairaCraters4: sierpinskiTetrahedron,
  sphairaCraters9: sierpinskiTetrahedron,
  sphairaOrb: sierpinskiTetrahedron,
  sphairaTerrain: sierpinskiTetrahedron,
  sphairaOrb4: sierpinskiTetrahedron,
} as const satisfies Record<string, () => Transform[]>;

export type Preset = keyof typeof PRESETS;

/** Build the transform set for a named preset. */
export function presetTransforms(preset: Preset): Transform[] {
  return PRESETS[preset]();
}

/** Every preset key, for menus and exhaustiveness checks. */
export const PRESET_NAMES = Object.keys(PRESETS) as Preset[];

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

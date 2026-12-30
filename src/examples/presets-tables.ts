/**
 * The typed side tables of the preset catalog (`presets-catalog.ts`): what the app
 * installs beside a preset's maps — the renderer it opens in, its lens, palettes,
 * composition blocks, replaced subject and saved view. Each table states what its
 * absence means.
 */

import type { GlassSettings } from "../look/glass-settings";
import type { MengerTwistAuthored } from "../shape/menger-twist";
import type { FlamePaletteId, PaletteSelection } from "../look/palette";
import type { Preset } from "./presets-catalog";
import { spongeOfFernsSchedule } from "./presets-compositions";
import {
  juliaPinwheelLens,
  juliaSnowflakeLens,
  pentatopePinwheelLens,
} from "./presets-flame";
import {
  fourFinishesLens,
  swirlPentatopeLens,
  swirlTetrahedronLens,
  twistedSponge4BurstLens,
  twistedSponge4Lens,
  twistedSpongeBurstLens,
  twistedSpongeLens,
} from "./presets-surface";
import { GEAR_SHAPE, PEACE_SIGN_SHAPE } from "../shape/shapes";
import type { SphairahedronAuthored } from "../shape/sphairahedron";
import type { SphereInversionAuthored } from "../shape/sphere-inversion";
import type { TilingSpec } from "../shape/tiling";
import type {
  HybridSchedule,
  Rotation4,
  ShapeTrap,
  SymmetryParams,
  Transform,
} from "../shape/types";
import type { Vec3 } from "../shape/vec";

/**
 * The render mode a preset was authored to showcase, for presets
 * whose payoff lives in a specific renderer rather than the live point
 * cloud: {@link radiolarian} and {@link swirlFlame} are fractal-FLAME
 * compositions (see their docs — nonlinear variation blends that read as a
 * dull smudge of points but bloom in the flame's log-density exposure), so
 * loading one switches the app into that renderer instead of silently
 * under-delivering as a point cloud. Absent = the point-cloud explorer, the
 * ordinary case. Keyed by {@link Preset} (not a parallel enum) so `main.ts`
 * can look one up by the same name `presetTransforms` just used, and using
 * plain string literals (not the app's `RenderMode` type) so this module stays
 * dependency-free; the preset handler consumes it when the freshly loaded
 * system's cloud lands.
 */
export const PRESET_RENDER_HINTS: Partial<
  Record<Preset, "flame" | "solid" | "surface" | "glass">
> = {
  radiolarian: "flame",
  swirl: "flame",
  dyedSpiral: "flame",
  // The condensation showcase solidifies: a voxelized gear reads as a
  // machined part with lit faces and drilled bores, where the additive
  // point sprite reads as a nebula — and solid/points are exactly the two
  // renders an emitter document can reach (the flame runs too, on its CPU
  // backend; the surface/escape gates refuse until the descent's shape
  // term lands).
  gearworks: "solid",
  // Tier-3's distinctive new consumer is the baked mesh SDF; Points remains
  // one mode switch away on the identical emitter document.
  starFoundry: "surface",
  // Colored Swirl, Sealed Menger, and Clear Hyper-Menger. The Pearls use exact Clear.
  glassSwirl: "glass",
  glassMenger: "glass",
  glassMenger4: "glass",
  glassPearls: "glass",
  glassPearls4: "glass",
  // The carve family's payoff is the twisted sponge Surface renders (the
  // explorer cloud is the placeholder transforms' attractor, disclosed
  // beside the block). mengerCarve4 is compute-only, like every 4D
  // escape-family route.
  mengerCarve: "surface",
  mengerCarve4: "surface",
  // The sphairahedron family's payoff is the Surface render of its limit
  // set (the walker's inverse-iteration cloud under-delivers the same way
  // every non-chaos-game subject does, and the marcher's per-face
  // hexagram shading is the deliverable). sphairaOrb4 is compute-only,
  // like every 4D route without a fragment arm.
  sphairaQuasisphere: "surface",
  sphairaCraters4: "surface",
  sphairaCraters9: "surface",
  sphairaOrb: "surface",
  sphairaTerrain: "surface",
  sphairaOrb4: "surface",
  // Flat 2D sheets in the XY plane: the flame's log-density
  // exposure is what turns an IIM Julia set's tip-heavy point density into
  // a legible curve instead of a faint, mostly-empty sparkle.
  julia: "flame",
  juliaDust: "flame",
  // The julia SHOWCASES, for the same reason one line up —
  // they are flat sheets too, and two of them are the same sheet through
  // a plot-time lens ({@link PRESET_FINALS}).
  juliaIsland: "flame",
  juliaSnowflake: "flame",
  juliaPinwheel: "flame",
  mandelbox: "flame",
  // The pure-fold twin exists to showcase the fold-branch surface descent
  // — as a point cloud it under-delivers the same way the flame presets do.
  mandelboxKifs: "surface",
  // Finishes are read by the surface tracers and by nothing else, so the
  // finish showcase opens where its subject exists.
  fourFinishes: "surface",
  swirlTetrahedron: "surface",
  // The twisted sponge's payoff is the folded surface (as a cloud it reads
  // as a bent dust ball). All four of the family's presets hint it now: the
  // 4D twins' 48 maps ride the compute tracer's record cap
  // (SURFACE4_COMPUTE_MAX_MAPS) past the WebGL fallback's 24 — compute-only
  // routes, the same disclosure class every fold-shaped 4D system rides
  // (their spherefold lens is the fold), so a machine without compute
  // refuses the load with that reason rather than drawing a different
  // object.
  twistedSponge: "surface",
  twistedSpongeBurst: "surface",
  twistedSponge4: "surface",
  twistedSponge4Burst: "surface",
  swirlPentatope: "surface",
  tiledOctahedron: "surface",
  tiledPentatope: "surface",
  tiledTwentyFourCell: "surface",
  mirroredLattice: "surface",
  mirroredLattice4: "surface",
  // Patterned albedo is likewise a Surface-only concern. This one is 4D,
  // which routes it to the affine4 tracer before the hint is consumed.
  woodGrain: "surface",
  // The escape-time trio needs the hint more than any preset
  // here: the chaos-game cloud of a non-contracting map is escape-reset
  // debris, so as a point cloud these look BROKEN rather than merely
  // under-delivered. Surface mode is the only place they are anything at
  // all — and the mode reached this way is the escape-time marcher, not the
  // IFS descent mandelboxKifs above lands in.
  mandelboxClassic: "surface",
  mandelboxRings: "surface",
  mandelboxCube: "surface",
  // The trap preset needs the hint for the trio's own reason — and more:
  // its whole subject is a surface color channel no other mode reads.
  mandelboxPeace: "surface",
  // The chains need the hint for the identical reason —
  // every link is non-contracting, so the chaos-game cloud is escape-reset
  // debris — and the mode reached this way is the same escape-time marcher,
  // now cycling the whole list instead of iterating one map.
  foldChain: "surface",
  foldChainBoulder: "surface",
  foldChainFlower: "surface",
  foldChainGear: "surface",
  // The Mandelbulb trio needs the hint for exactly the same
  // reason — a single non-contracting map's chaos-game cloud is
  // escape-reset debris — and the mode reached this way is the
  // escape-time family's THIRD marcher, the forward triplex-power orbit.
  mandelbulbClassic: "surface",
  mandelbulbOffset: "surface",
  mandelbulbRotated: "surface",
  // The cross-family chains need the hint for the same reason as
  // every escape-time preset above: every link is non-contracting, so the
  // chaos-game cloud is escape-reset debris, and the mode reached this way
  // cycles the same formula chain the fold-only presets do.
  hybridChainCube: "surface",
  hybridChainCraters: "surface",
  hybridChainQuaternion: "surface",
  // The 4D escape-time trio needs the hint for the reason every
  // escape-time preset above it does — a non-contracting map's chaos-game
  // cloud is escape-reset debris, so as a point cloud these look BROKEN
  // rather than merely under-delivered — and the mode reached this way is
  // the same forward orbit, now over 4D points (`escape-de-4d.ts`).
  mandelboxBrick: "surface",
  mandelboxColumn: "surface",
  hybridChainShells: "surface",
  // The 4D pair's second wave routes for the identical reason — and
  // hyperkifs for mandelboxKifs's own reason one dimension up: a pure-fold
  // system's chaos-game cloud under-delivers its surface.
  turnedShells: "surface",
  brickRosette: "surface",
  hyperkifs: "surface",
  // The first 4D flame compositions: a non-contracting system is not the
  // reason here — every map contracts — but the compositions ARE flame
  // pictures: the log-density exposure is what braids the rings, layers
  // the strata and blooms the lens-folded gasket. The point-cloud render
  // of the same systems under-delivers the same way radiolarian does.
  hopfBloom: "flame",
  juliaStrata: "flame",
  pentatopePinwheel: "flame",
  // The sphere-inversion showcases' subject is a lit surface: Points draws
  // the same set as a boundary sample, which reads as a dust ball in 4D (the
  // windows and medallions are a SLICE phenomenon), and Flame/Solid refuse
  // the family outright.
  inversionPearls: "surface",
  inversionCubePearls: "surface",
  inversionVault: "surface",
  inversionLace: "surface",
  inversionTetraFrame: "surface",
  inversionDodecaWindows: "surface",
  inversionRhombiLace: "surface",
  inversionIcosidodecaStar: "surface",
  inversionVault4: "surface",
  inversionMedallions4: "surface",
};

/**
 * The FINAL-TRANSFORM lens a preset was authored around, for the
 * compositions whose subject is the lens rather than the attractor:
 * {@link juliaSnowflake} and {@link juliaPinwheel} are one plot-time map
 * over a system that renders as something else entirely without it, so
 * shipping them as transform lists alone would ship the wrong picture.
 *
 * A second table beside {@link PRESET_RENDER_HINTS} for exactly its reason:
 * `PRESETS` maps a name to
 * `() => Transform[]`, and widening that signature would make every
 * preset declare a lens it does not have. Keyed by {@link Preset} so
 * `main.ts` looks one up by the name `presetTransforms` just used.
 *
 * ABSENT MEANS NONE, not "leave whatever was there": main.ts's preset
 * handler CLEARS the final on every load that carries no entry. A preset
 * is a whole-system replacement, and a lens surviving one would silently
 * re-pose the next preset's attractor — and, for the escape-time and
 * Mandelbulb presets, take their render mode away outright (both gates
 * refuse a final transform).
 */
export const PRESET_FINALS: Partial<Record<Preset, () => Transform>> = {
  juliaSnowflake: juliaSnowflakeLens,
  juliaPinwheel: juliaPinwheelLens,
  fourFinishes: fourFinishesLens,
  swirlTetrahedron: swirlTetrahedronLens,
  swirlPentatope: swirlPentatopeLens,
  pentatopePinwheel: pentatopePinwheelLens,
  twistedSponge: twistedSpongeLens,
  twistedSponge4: twistedSponge4Lens,
  twistedSpongeBurst: twistedSpongeBurstLens,
  twistedSponge4Burst: twistedSponge4BurstLens,
};

/**
 * The flame palette a preset was composed against — the fourth side
 * table, and the one that needed the most justification,
 * since a palette is the user's taste everywhere else in the app.
 *
 * It earns a table because for these compositions the palette is not
 * decoration but part of the authored picture: `scripts/julia-flame.
 * harness.ts` chose `dusk`/`sunset` per composition and reports colour
 * as half a flame's impact, and the sheet the three were picked off is
 * the sheet with those palettes on. Shipping the maps without them
 * delivers a different picture than the one that was reviewed.
 *
 * Scoped deliberately narrow: built-in {@link FlamePaletteId}s only (no
 * custom gradients — every value here is one the palette `<select>`
 * offers), applied to the FLAME palette alone, and only for presets that
 * also carry a `"flame"` {@link PRESET_RENDER_HINTS} entry, so it can
 * never repaint a mode the preset was not authored for. Absent = the
 * user's current palette, untouched — the ordinary case, and every
 * pre-existing preset.
 */
export const PRESET_PALETTES: Partial<Record<Preset, FlamePaletteId>> = {
  juliaIsland: "dusk",
  juliaSnowflake: "sunset",
  juliaPinwheel: "sunset",
  // The 4D flame trio, for the same reason — the palette is half a flame's
  // impact, and each composition's colors were tuned against its ramp:
  // Hopf Bloom's two ring families against sunset's blue/orange poles,
  // Julia Strata's four sheets spread across dusk, the pinwheel against
  // aurora's teal/magenta.
  hopfBloom: "sunset",
  juliaStrata: "dusk",
  pentatopePinwheel: "aurora",
};

/**
 * The KALEIDOSCOPE a preset was composed under — the fifth side
 * table, and the one {@link foldChainFlower} could not exist without: its
 * subject IS the symmetry. `escape-de.ts` folds the query into one sector
 * before the orbit runs, so the five-fold flower is not a decorated
 * {@link foldChain}, it is a different object, and shipping its transform
 * list alone ships the wrong picture — exactly {@link PRESET_FINALS}'s
 * argument one setting over.
 *
 * A fifth table beside the four above for their shared reason: `PRESETS` maps
 * a name to `() => Transform[]`, and widening that signature would make every
 * preset declare a symmetry it does not have. Keyed by {@link Preset} so
 * `main.ts` looks one up by the name `presetTransforms` just used, and held
 * as a plain value like {@link PRESET_PALETTES} rather than a factory —
 * main.ts reads the fields into the state's clamping setters and never
 * stores the object, so there is nothing here to mutate.
 *
 * ABSENT MEANS OFF, not "leave whatever was there" — {@link PRESET_FINALS}'s
 * rule, and load-bearing in BOTH directions. A preset is a whole-system
 * replacement, so a kaleidoscope surviving one would silently replicate the
 * arriving system into copies it was never composed with; and for the
 * escape-time and Mandelbulb presets it would take their render mode away
 * outright, because `analyzeBulbSystem` refuses ANY order above 1 and
 * `analyzeEscapeSystem` refuses one that rotates into 4D. The `twist` a
 * leftover order could carry does exactly that, which is why main.ts clears
 * the twist here too and no entry below may set one: this table is 3D
 * kaleidoscopes only, the shape every gate that reads it admits.
 *
 * AND IT STAYS 3D-ONLY EVEN THOUGH ONE GATE WOULD NOW TAKE A `w`-PLANE.
 * `analyzeEscapeSystem4` admits a kaleidoscope turning in any of
 * the six coordinate planes — `foldQueryIntoSector4` is still 1-Lipschitz and
 * an isometry per sector there — so the 4D escape-time trio ({@link
 * mandelboxBrick}, {@link mandelboxColumn}, {@link hybridChainShells}) COULD
 * have carried one, and deliberately does not. Measured
 * (`scripts/escape-4d.harness.ts`'s shortlist): a `w`-plane wedge is a
 * genuinely different object (IoU 0.673 against order 1) but NOT a visible
 * rosette, because the wedge's symmetry plane CONTAINS `w` and so does not
 * lie in the rendered slice — it reads as the unsymmetrised object with its
 * lobes rearranged. Worse, at EVEN order it is a measurable NO-OP on that
 * slice: 1 point of 262144 changes side at orders 2, 4, 6 and 8, against 3821
 * and 3662 at orders 3 and 5, because the fold's arithmetic is odd axis by
 * axis and the set already carries the symmetry the wedge would impose. (The
 * 1 point is not a rounding coincidence worth chasing: `Math.sin(Math.PI)` is
 * 1.22e-16, so the wedge leaks that much `w` into a query that was exactly on
 * the slice.) A preset authored at order 4 would therefore silently be its 3D
 * twin — {@link foldChainFlower}'s FIVE, SPECIFICALLY paragraph one dimension
 * up, and the reason no entry here turns in a `w` plane.
 */
export const PRESET_SYMMETRIES: Partial<Record<Preset, SymmetryParams>> = {
  foldChainFlower: { order: 5, plane: "xz" },
  // The brick rosette (its doc carries the measured argument for the
  // order): a w-free wedge over the 4D-proportioned brick, the smallest
  // order that is neither the identity nor the set's own mirror.
  brickRosette: { order: 3, plane: "xz" },
};

/**
 * The scheduled-hybrid post-word a preset is a composition OF — the sixth
 * side table, on {@link PRESET_FINALS}' exact both-directions rule: a
 * preset composed around a schedule installs it, and every other preset
 * CLEARS one (ABSENT MEANS CLEAR — a leftover post-word would rearrange
 * the arriving attractor into copies it was never composed with). A factory like
 * `PRESET_FINALS`' entries — main.ts's handler feeds it through
 * `setSchedule`, which strips and clamps, so the table cannot smuggle
 * non-affine fields into the document even if an entry grew some. Surface
 * consumes the same finite B prefix through its level-dependent descent.
 */
export const PRESET_SCHEDULES: Partial<Record<Preset, () => HybridSchedule>> = {
  spongeOfFerns: spongeOfFernsSchedule,
};

/** The finite reflection group a preset is composed WITH, following
 * {@link PRESET_FINALS}' exact absent-means-clear rule. These are the live
 * showcase subset of `scripts/tiling.harness.ts`'s measured fixture matrix:
 * B3 Octahedron (3D), A4 Pentatope and F4 24-Cell (both genuinely 4D).
 * Their no-clip panels differed from the untiled objects at the harness's
 * render resolution; the optional analytic clip remains independently
 * authorable in the panel and is deliberately not confused with the group's
 * fixed chamber. Plain sibling presets stay untiled because main.ts clears
 * this table on every absent lookup. */
export const PRESET_TILINGS: Partial<Record<Preset, TilingSpec>> = {
  tiledOctahedron: { group: "b3" },
  tiledPentatope: { group: "a4" },
  tiledTwentyFourCell: { group: "f4" },
  mirroredLattice: { kind: "lattice", cellScale: 1.6 },
  mirroredLattice4: { kind: "lattice", cellScale: 1.6 },
};

/**
 * The SHAPE TRAP a preset is a composition WITH ({@link ShapeTrap} — the
 * escape family's Pickover color channel): the sixth side table, on
 * {@link PRESET_FINALS}' ABSENT-MEANS-CLEAR rule — a trap preset installs
 * its block, every other preset clears one (a leftover trap would stamp
 * the arriving system with shapes it was never composed with) — and
 * main.ts's handler also lands the surface color source on the channel,
 * because a preset whose subject is the trap must SHOW it (the
 * reachability rule; a trap nothing selects is dead state).
 *
 * `mandelboxPeace` is the reference-image composition: the canonical
 * weight-2 Mandelbox shaded by distance-to-peace-sign, the icon's rings and
 * spokes swept across every scale of the solid — Pickover shape-trapping in
 * 3D. TUNED BY LOOKING AT IT in the browser, three knobs against the
 * settled render: scale 1.5 puts the icon's basin where the fold's
 * first-step images land (a face point's `v₁` sits near ±1.5 on its axis,
 * so the sign's preimages sweep the visible faces rather than saturating
 * the channel — 0.5 rendered a flat far-clamp, 2 washed low); min mode
 * keeps the sweep continuous so the outlines read as bands rather than
 * dust; fade 0.3 biases the channel toward the orbit's EARLY, large stamps
 * (unfaded, deep-iteration chaos speckles the whole body). The Ember
 * surface palette ({@link PRESET_SURFACE_PALETTES}) is part of the tuning:
 * far-from-icon reads gold, the sweeps pale rose, where a full-hue
 * spectrum turned the same channel into confetti.
 *
 * `foldChainGear` is the geometry counterpart, kept distinct so loading it
 * cannot mutate the established Mandelbox Peace composition. Its transform
 * word is {@link foldChain}, hence contains only conformal fold links; its
 * posed gear is the GEAR/FOLD CHAIN/FULL fixture rendered by the trap-geometry
 * contact sheet, now carried as live document geometry instead of a
 * harness-only input.
 */
export const PRESET_TRAPS: Partial<Record<Preset, () => ShapeTrap>> = {
  mandelboxPeace: () => ({
    shape: PEACE_SIGN_SHAPE,
    scale: 1.5,
    fade: 0.3,
  }),
  foldChainGear: () => ({
    shape: GEAR_SHAPE,
    position: [0.15, -0.1, 0.2],
    rotation: [0.55, 0.2, -0.15],
    scale: 0.72,
    geometry: true,
  }),
};

/**
 * The SURFACE palette a trap preset was tuned against —
 * {@link PRESET_PALETTES}' reasoning one render over (the channel and its
 * gradient were chosen together; under another ramp the composition is a
 * different picture), and the same SET-NEVER-CLEAR rule: absent means "the
 * user's palette is fine". Built-in ids only, trap presets only.
 */
export const PRESET_SURFACE_PALETTES: Partial<
  Record<Preset, PaletteSelection>
> = {
  mandelboxPeace: "ember",
};

/** Surface-room state carried by the presets composed around it. Absent
 * leaves the user's room controls alone, matching lighting/palette settings;
 * each entry authors its floor explicitly. The glass backdrop is installed
 * independently through app/preset-background.ts's PRESET_BACKGROUNDS. */
export const PRESET_SURFACE_ROOMS: Partial<
  Record<
    Preset,
    {
      groundPlane: boolean;
      floorPattern: "solid" | "checker";
      floorTileScale: number;
      floorEmission: number;
    }
  >
> = {
  // Exact sphere inversion uses its authored room.
  glassPearls: {
    groundPlane: true,
    floorPattern: "checker",
    floorTileScale: 0.64,
    floorEmission: 1.4,
  },
  glassPearls4: {
    groundPlane: true,
    floorPattern: "checker",
    floorTileScale: 0.64,
    floorEmission: 1.4,
  },
};

/** Sparse settings for presets composed in the Glass view. */
export const PRESET_GLASS: Partial<Record<Preset, GlassSettings>> = {
  glassSwirl: { look: "colored" },
  glassMenger: { look: "sealed" },
};

/**
 * The SPHERE-INVERSION block a preset IS — the family's authored form
 * (`sphere-inversion.ts`), which replaces the transform system as the
 * scene's subject. {@link PRESET_FINALS}' ABSENT-MEANS-CLEAR rule: main.ts
 * installs the entry's block and CLEARS the block on every other preset
 * load, because every other preset names a transform-system subject a
 * leftover block would replace. Factories, like the lens table's, so the
 * document never aliases the table.
 *
 * Every entry authors every field its kind reads, even where the value is
 * the family's default: the block persists verbatim, so the preset document
 * reads as the construction it is. All generators sit at `0.99` of the
 * kissing radius, never `1`: at exact tangency a ray reaching a cusp is
 * estimated at distance 0 without being a member, and stalls. Depths are
 * the subjects' own (the gate sheets' and the 4D search's), bounded by the
 * measured settle cost recorded in the doc's Presets section.
 */
export const PRESET_SPHERE_INVERSIONS: Partial<
  Record<Preset, () => SphereInversionAuthored>
> = {
  // Near-kissing octahedral pearls: a seed ball in the central void,
  // pearled along the six tangency circles into a lace cross.
  inversionPearls: () => ({
    arrangement: "oct6",
    radiusFraction: 0.99,
    seed: { kind: "ball", size: 0.28 },
    depth: 8,
  }),
  // The cube's eight near-kissing generators seen down a four-fold axis:
  // a lace square of pearl chains framing the central ball.
  inversionCubePearls: () => ({
    arrangement: "cube8",
    radiusFraction: 0.99,
    seed: { kind: "ball", size: 0.42 },
    depth: 8,
  }),
  // The octahedral interior vault: a unit shell cut open toward the light,
  // seen from inside, its six generator windows holding nested pearls.
  inversionVault: () => ({
    arrangement: "oct6",
    radiusFraction: 0.99,
    seed: {
      kind: "cutShell",
      size: 1,
      thickness: 0.06,
      cutDirection: [0.35, 1, 0.55],
      cutOffset: 0.25,
      cutRadius: 10,
    },
    depth: 8,
  }),
  // The icosahedral lace shell (secondary subject): a unit shell perforated
  // by twelve near-kissing generators.
  inversionLace: () => ({
    arrangement: "ico12",
    radiusFraction: 0.99,
    seed: { kind: "shell", size: 1, thickness: 0.03 },
    depth: 6,
  }),
  // THE AUTHORED-SETS LOOK STUDY'S FOUR (docs/sphere-inversion-family.md).
  // Each ball seed is the study's sizing rule, 0.93 of the central void
  // `1 − 0.99·tangentRadius` (the rule that reproduces Kissing Pearls' .28),
  // rounded to the panel's hundredths.
  // The tetrahedron's four large generators: a ball in the narrow void,
  // pearled into a triangular Sierpinski frame of lace, the registry's one
  // new silhouette, seen down a vertex axis.
  inversionTetraFrame: () => ({
    arrangement: "tetra4",
    radiusFraction: 0.99,
    seed: { kind: "ball", size: 0.18 },
    depth: 8,
  }),
  // The dodecahedral lace shell: the unit shell cut by twenty near-kissing
  // generators into pentagonal windows, each holding a three-fold rosette.
  inversionDodecaWindows: () => ({
    arrangement: "dodec20",
    radiusFraction: 0.99,
    seed: { kind: "shell", size: 1, thickness: 0.03 },
    depth: 6,
  }),
  // The rhombicuboctahedron's twenty-four generators around a large ball:
  // four-fold lace crosses in the square windows, down a three-fold axis.
  inversionRhombiLace: () => ({
    arrangement: "rhombicuboct24",
    radiusFraction: 0.99,
    seed: { kind: "ball", size: 0.6 },
    depth: 8,
  }),
  // The icosidodecahedron's thirty generators (ico12's edge midpoints): a
  // pentagonal lace frame down a five-fold axis. Thirty is one past the
  // WebGL fragment arm's block ceiling, so this is the family's one 3D
  // showcase that renders on WebGPU compute only.
  inversionIcosidodecaStar: () => ({
    arrangement: "icosidodec30",
    radiusFraction: 0.99,
    seed: { kind: "ball", size: 0.64 },
    depth: 8,
  }),
  // The native 4D subject: the 600-cell's 120 hyperspheres cutting a
  // hypershell, seen from inside at an off-centre slice.
  inversionVault4: () => ({
    arrangement: "cell600",
    radiusFraction: 0.99,
    seed: {
      kind: "cutShell",
      size: 0.9,
      thickness: 0.04,
      cutDirection: [0.35, 1, 0.55],
      cutDirectionW: 0,
      cutOffset: 0.25,
      cutRadius: 10,
    },
    depth: 5,
  }),
  // The 600-cell medallion sphere: a hypershell outside the generators,
  // double-rotated so its slice's medallions hold 2 to 5 pearls.
  inversionMedallions4: () => ({
    arrangement: "cell600",
    radiusFraction: 0.99,
    seed: { kind: "shell", size: 1.1, thickness: 0.03 },
    depth: 5,
  }),
  // The curved-glass starters use the exact sphere-inversion transport.
  // Depth three is where the reviewed ball seeds read as clean pearls.
  glassPearls: () => ({
    arrangement: "oct6",
    radiusFraction: 0.99,
    seed: { kind: "ball", size: 0.28 },
    depth: 3,
    materials: [{ optics: { model: "dielectric" } }],
  }),
  glassPearls4: () => ({
    arrangement: "cross8",
    radiusFraction: 0.99,
    seed: { kind: "ball", size: 0.42 },
    depth: 3,
    materials: [{ optics: { model: "dielectric" } }],
  }),
};

/**
 * The MENGER-CARVE block a preset IS — the family's authored form
 * (`menger-twist.ts`), which replaces the transform system as the scene's
 * subject in Surface. {@link PRESET_FINALS}' ABSENT-MEANS-CLEAR rule: the
 * block is installed by its own preset and CLEARED on every other preset
 * load, because every other preset names a transform-system subject a
 * leftover block would replace. Factories, like the sphere-inversion
 * table's, so the document never aliases the table.
 *
 * Every entry authors every field its kind reads, even where the value is
 * the family's default: the block persists verbatim, so the preset document
 * reads as the construction it is — the reference twist is EXPLICIT, not
 * the resolver's default fill, because an absent rotation is a different
 * document from an authored zero and the panel's sliders display authored
 * values.
 */
export const PRESET_MENGER_TWISTS: Partial<
  Record<Preset, () => MengerTwistAuthored>
> = {
  // The reference construction itself: four levels and the
  // KentaYoshii/Raymarcher `ma` rotation, no offset — the pure twist the
  // family's module doc names.
  mengerCarve: () => ({
    levels: 4,
    rotation: [0, -0.9272952180016122, 0],
    offset: [0, 0, 0],
  }),
  // The 4D hyper-Menger: the same reference twist plus an authored xw
  // plane turn, so the SO(4) degrees of freedom are in play (the w = 0
  // slice alone reduces to the 3D carve — the w axis indicator sits at 2
  // there, never in a middle third).
  mengerCarve4: () => ({
    levels: 4,
    rotation: [0, -0.9272952180016122, 0],
    offset: [0, 0, 0],
    w: { rotation: { xw: 0.3 }, offset: 0 },
  }),
};

/**
 * The sphairahedron family's preset blocks — {@link PRESET_MENGER_TWISTS}'s
 * absent-means-clear rule: the block is installed by its own preset and
 * CLEARED on every other preset load, because every other preset names a
 * transform-system subject a leftover block would replace. Factories, so
 * the document never aliases the table.
 *
 * EVERY ENTRY AUTHORS ITS SPHERE EXPLICITLY — the vocabulary's own rule (a
 * finite request without one refuses) — and the sphere is the DE-sampling
 * picker's J (`sphairahedron-authoring.ts`), run ONCE during authoring and
 * pasted, never called at preset time (its census is 8000 DE evaluations;
 * a preset factory must be pure and instant). The paste is kept honest by
 * `sphairahedron-presets.test.ts`, which asserts each entry equals
 * `authoredPickerInversion`'s output for the same block. The moduli sit
 * inside each family's valid region (the resolver refuses otherwise and the
 * preset's Surface button would go ineligible); the study's past-cusp panel
 * (0.65, 1.3) is deliberately OUT and stays harness-only.
 *
 * The 4D twin's census is a PASSTHROUGH by the vocabulary's own rule (the
 * tetra lift's finite limit set is an analytic 3-sphere — no pocket reading
 * to make), so the picker returns its first ladder candidate there: the
 * construction's bounding ball grown half a radius along the divide's
 * complement normal. `sphairaOrb4` pins that, disclosed in the family doc.
 */
export const PRESET_SPHAIRAHEDRONS: Partial<
  Record<Preset, () => SphairahedronAuthored>
> = {
  // The canonical interior quasi-sphere: cube type 1 at (0.5, 1.0), the
  // owner-approved sheet's reference parameters, with the picker's J.
  sphairaQuasisphere: () => ({
    family: "cube1",
    za: 0.5,
    zb: 1.0,
    inversion: {
      cx: 1.2916666666666667,
      cy: 1.25,
      cz: 0.36084391824351614,
      r: 0.6666666666666666,
    },
  }),
  // The type-4 crater field at (0.4, 0.3).
  sphairaCraters4: () => ({
    family: "cube4",
    za: 0.4,
    zb: 0.3,
    inversion: {
      cx: 0.4816176470588236,
      cy: 0.5403361344537814,
      cz: -0.5430852584656618,
      r: 0.6249999999999999,
    },
  }),
  // The type-9 crater field at (0.3, 0.2).
  sphairaCraters9: () => ({
    family: "cube9",
    za: 0.3,
    zb: 0.2,
    inversion: {
      cx: 0.20328638497652574,
      cy: 0.6131455399061032,
      cz: -0.3806572769953052,
      r: 0.66,
    },
  }),
  // The tetra anchor's finite form: the limit set is the image of the
  // divide plane under J — an exact sphere (the study's measured anchor),
  // hexagram-patterned by the group.
  sphairaOrb: () => ({
    family: "tetra333",
    inversion: { cx: 0, cy: 0.4, cz: 0, r: 0.6 },
  }),
  // The prism terrain at the mid relief z2 = 1.5.
  sphairaTerrain: () => ({
    family: "prism2",
    z2: 1.5,
    inversion: {
      cx: -0.348018261991747,
      cy: 1.3605102081940204,
      cz: 0.2506915642533902,
      r: 1.387953339880059,
    },
  }),
  // The 4D twin: the tetra lift, the same picker rule (its census is a
  // passthrough, so the first ladder candidate — the bounding ball grown
  // half a radius along the divide normal). `cw: 0` is authored because
  // every field a kind reads is authored (the Menger table's rule).
  sphairaOrb4: () => ({
    family: "tetra4",
    inversion: { cx: 0, cy: 3.5, cz: 0, cw: 0, r: 7 },
  }),
};

/** A preset's authored camera: where the eye is, what it looks at, and the
 * vertical field of view in degrees (`orbit.ts`'s `CameraPose.fov`). */
export interface PresetCameraView {
  eye: Vec3;
  target: Vec3;
  fov: number;
}

/** A preset's authored 4D view: plane rotations composed in the order
 * listed (each on top of the previous — `rotor4.ts`'s `rotateInPlane`), and
 * the slice position in WORLD `w`, which the app normalizes against the
 * landed cloud (`preset-view.ts`). */
export interface PresetFourDView {
  rotation: readonly (readonly [keyof Rotation4, number])[];
  w0: number;
}

/** A preset's authored framing. `fourD` only for a 4D scene. */
export interface PresetView {
  camera: PresetCameraView;
  fourD?: PresetFourDView;
}

/**
 * The saved VIEW a preset is composed at — for the compositions whose
 * camera angle and silhouette are part of the deliverable. ABSENT MEANS
 * AUTO-FIT, today's behaviour for every other preset: main.ts frames the
 * arriving attractor. An entry replaces that fit at the same moment (the
 * preset's cloud landing), and for a 4D scene also lands the rotor and the
 * slice, on top of the fresh-visit reset rather than under it. Plain data in
 * reader-checkable units (an eye, a look-at point, a world `w0`);
 * `preset-view.ts` converts them to the app's pose vocabularies.
 */
export const PRESET_VIEWS: Partial<Record<Preset, PresetView>> = {
  inversionPearls: {
    camera: { eye: [0.26, 0.34, 1.42], target: [0, 0, 0], fov: 62 },
  },
  inversionCubePearls: {
    camera: { eye: [0.39, 1.6, 0.52], target: [0, 0, 0], fov: 62 },
  },
  inversionVault: {
    camera: { eye: [0.15, 0.3, 0.1], target: [-0.6, -1, 0.1], fov: 81 },
  },
  inversionLace: {
    camera: { eye: [1.2, 0.87, 1.42], target: [0, 0, 0], fov: 62 },
  },
  // The look study's four, chosen from 32 settled real-driver frames (three
  // symmetry axes and an oblique, two radii each; the family doc's Presets
  // section). Axis views where the symmetry IS the subject, the oblique
  // where it shows more windows.
  inversionTetraFrame: {
    camera: { eye: [0.78, 0.78, 0.78], target: [0, 0, 0], fov: 62 },
  },
  inversionDodecaWindows: {
    camera: { eye: [1.4, 1.02, 1.66], target: [0, 0, 0], fov: 62 },
  },
  inversionRhombiLace: {
    camera: { eye: [1.21, 1.21, 1.21], target: [0, 0, 0], fov: 62 },
  },
  inversionIcosidodecaStar: {
    camera: { eye: [0, 1.1, 1.79], target: [0, 0, 0], fov: 62 },
  },
  inversionVault4: {
    // From outside, obliquely over the cut: the rim, the bowl's curvature
    // and the pearl-window rosettes on the far inner wall all in one
    // silhouette. Interior views read as a flat wall with medallions. A
    // double rotation off the centre slice, never the identity pose: the
    // identity slice holds the most generators and is the costliest (see
    // the doc's cost section), and the xw/yw turn makes the rosettes
    // asymmetric.
    camera: { eye: [1.9, 1.3, 0.2], target: [0, 0, 0], fov: 55 },
    fourD: {
      rotation: [
        ["xw", 0.3],
        ["yw", 0.2],
      ],
      w0: 0.1,
    },
  },
  inversionMedallions4: {
    camera: { eye: [1.32, 0.96, 1.56], target: [0, 0, 0], fov: 62 },
    // A single xw turn off the kiss slice: fuller medallions (pearl rings
    // round a central rosette) than the double rotation at the kiss slice.
    fourD: { rotation: [["xw", 0.3]], w0: 0.1 },
  },
  // The curved-glass starters, framed from above the floor so the checker
  // sits BEHIND the pearls in the frame: the bent tiles are the subject.
  glassPearls: {
    camera: { eye: [0.26, 0.34, 1.42], target: [0, 0, 0], fov: 62 },
  },
  // The look gate's 4D pose: one xw turn off the kiss slice (Medallions'
  // turn), zero slab thickness, which the family holds for every session.
  glassPearls4: {
    camera: { eye: [0.92, 0.67, 1.09], target: [0, 0, 0], fov: 62 },
    fourD: { rotation: [["xw", 0.3]], w0: 0.1 },
  },
  // The carve family's pair, framed outside the construction's own box
  // [-1,1]^dim with the reference twist visible: a three-quarter oblique,
  // the camera distance a little over the circumscribed ball (sqrt(3) in
  // 3D, 2 in 4D). The 4D twin's rotor pose is one xw turn — the same
  // plane its block twists — so the slice shadows the twist instead of
  // reading as the plain sponge.
  mengerCarve: {
    camera: { eye: [1.9, 1.4, 2.4], target: [0, 0, 0], fov: 55 },
  },
  mengerCarve4: {
    camera: { eye: [2.2, 1.6, 2.8], target: [0, 0, 0], fov: 55 },
    fourD: { rotation: [["xw", 0.45]], w0: 0 },
  },
  // The sphairahedron family's framings: the study's own measured rule
  // (the compact side's 92nd-percentile radius × 1.18, camera outside at
  // twice the reach, deterministic seed), computed once per construction
  // during authoring off the same DE the presets carry. The saved camera
  // matters more here than for most presets: a sphairahedron Surface
  // session does NOT refit (the walker's Points cloud is an exact boundary
  // sample), so the preset's camera is the session's.
  sphairaQuasisphere: {
    camera: {
      eye: [1.8661, 1.4385, 1.1331],
      target: [1.3115, 1.0449, 0.4891],
      fov: 57.6216,
    },
  },
  sphairaCraters4: {
    camera: {
      eye: [1.572, 0.7286, 0.4153],
      target: [0.5205, -0.0177, -0.8058],
      fov: 57.6216,
    },
  },
  sphairaCraters9: {
    camera: {
      eye: [0.8809, 0.6006, 0.4525],
      target: [0.157, 0.0869, -0.3881],
      fov: 57.6216,
    },
  },
  sphairaOrb: {
    camera: {
      eye: [0.6035, 0.4005, 0.7099],
      target: [-0.007, -0.0327, 0.001],
      fov: 57.6216,
    },
  },
  sphairaTerrain: {
    camera: {
      eye: [6.1978, 3.6549, 4.3054],
      target: [1.9692, 0.654, -0.6052],
      fov: 57.6216,
    },
  },
  // The 4D twin's rotor: one xw turn off the centre slice (the house's
  // single-plane pose), w0 = 0 holding the 3-sphere's bulk at full slice
  // weight. The block's inversion sphere is large (r = 7), so the framing
  // rides the study's percentile reach around the quasi-sphere's own
  // centroid, not the construction's bounding ball.
  sphairaOrb4: {
    camera: {
      eye: [10.2094, 3.0264, 12.2207],
      target: [-0.4499, -4.5383, -0.1578],
      fov: 57.6216,
    },
    fourD: { rotation: [["xw", 0.3]], w0: 0 },
  },
  // The opening view from the Glass Menger preset review.
  glassMenger: {
    camera: {
      eye: [2.1, 1.4, 3.2],
      target: [0, 0, 0],
      fov: (360 * Math.atan(0.39)) / Math.PI,
    },
  },
  // The 4D flame trio's authored poses. The pose is part of the
  // composition (a preset view lands rotor AND slice — the slice ON at
  // the authored world w0, which is the app's default 4D state): Hopf
  // Bloom's double rotation swings its two great-circle rings out as
  // linked ellipses; the strata's pose sets the sheet stack obliquely so
  // all four Julia universes read; the pinwheel's is the gasket
  // lens-folded at the tilt the design sheet rendered.
  hopfBloom: {
    camera: { eye: [1.71, 1.12, 1.84], target: [0, 0, 0], fov: 55 },
    fourD: {
      rotation: [
        ["xw", 0.6],
        ["yw", 0.5],
      ],
      w0: 0,
    },
  },
  juliaStrata: {
    camera: { eye: [0, 0.96, 4.29], target: [0, 0, 0], fov: 60 },
    fourD: {
      rotation: [
        ["xw", -1.05],
        ["zw", 0.35],
      ],
      w0: 0,
    },
  },
  pentatopePinwheel: {
    camera: { eye: [1.15, 1.09, 1.52], target: [0, 0, 0], fov: 55 },
    fourD: {
      rotation: [
        ["xw", 0.6],
        ["yw", 0.5],
      ],
      w0: 0,
    },
  },
  // The accepted native 4D slice's world→intrinsic matrix is
  // R_xw(0.57) · R_yw(-0.31). The app transposes its view rotor when
  // packing that query, so these ordered view rotations author the INVERSE,
  // R_yw(0.31) · R_xw(-0.57). The nonzero w0 is a world hyperplane.
  glassMenger4: {
    camera: {
      eye: [2.1, 1.4, 3.2],
      target: [0, 0, 0],
      fov: (360 * Math.atan(0.39)) / Math.PI,
    },
    fourD: {
      rotation: [
        ["xw", -0.57],
        ["yw", 0.31],
      ],
      w0: 0.18,
    },
  },
};

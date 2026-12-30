/**
 * The compositions authored for the flame render: nonlinear variation blends,
 * the Julia inverse-iteration family with its lenses, the fold lattice and the
 * 4D flame trio.
 */

import { flake4, icosahedronFlake, pentatope } from "./presets-flakes";
import type { Transform, Variation } from "../shape/types";
import type { Vec3, Vec4 } from "../shape/vec";

/** Attach the same variation blend to every map in a system. */
function withVariations(
  transforms: Transform[],
  variations: Variation[],
): Transform[] {
  return transforms.map((t) => ({ ...t, variations }));
}

/**
 * "Radiolarian" — an {@link icosahedronFlake} bent into an ornate, hollow orb by
 * a partial `spherical` inversion. The twelve vertex maps alone make a crisp,
 * spiky icosahedral gasket; giving each a light `spherical` warp (weight 0.32)
 * blended over a full-weight `linear` everts that gasket through the unit
 * sphere, folding its lobes into the nested, interlocking rings of a
 * fractal-flame "bubble" while the icosahedral symmetry holds it to a rounded
 * shell — a five-fold mandala down one axis, a rounded triangle down another.
 *
 * Keeping `linear` at full weight is the whole trick: unlike the pure `spherical`
 * flame this replaces (a triangular gasket everted into a featureless blob), the
 * geometric skeleton survives the warp, so the attractor reads as an intricate,
 * silica-shelled radiolarian rather than a smudge.
 */
export function radiolarian(): Transform[] {
  return withVariations(icosahedronFlake(), [
    { type: "linear", weight: 1 },
    { type: "spherical", weight: 0.32 },
  ]);
}

/**
 * "Swirl" — a two-map flame that rotates every point by its own squared radius
 * (`swirl`) with a whisper of `linear` to keep the arms coherent. The result is
 * a churning, galaxy-like spiral that the strictly self-similar presets can
 * never produce — the clearest demonstration of what nonlinear variations add.
 */
export function swirlFlame(): Transform[] {
  const base: Transform[] = [
    {
      id: 0,
      position: [0.35, 0.25, 0],
      rotation: [0, 0, 0.5],
      scale: [0.7, 0.7, 0.7],
    },
    {
      id: 1,
      position: [-0.45, -0.2, 0.15],
      rotation: [0.25, 0, 1.3],
      scale: [0.55, 0.55, 0.55],
    },
  ];
  return withVariations(base, [
    { type: "swirl", weight: 1 },
    { type: "linear", weight: 0.2 },
  ]);
}

/** The slot the two {@link dyedSpiral} arm maps SHARE — the whole point of
 * that preset, and the one thing the derived spread cannot express. Named
 * rather than repeated so the two maps cannot drift apart by a typo. */
const DYED_ARM_SLOT = 0.62;

/**
 * "Dyed Spiral" — the showcase for per-transform flame color. A
 * four-map spiral whose palette structure is AUTHORED rather than derived, so
 * color follows where a point CAME FROM instead of where its map happens to
 * sit in the transform list.
 *
 * Every other preset leaves `colorIndex`/`colorSpeed` absent and so gets the
 * even spread `i / (n - 1)` blended halfway on every pick: one hue per map, in
 * list order, and no way to say anything else. This one says three things that
 * spread cannot:
 *
 * - The two ARM maps SHARE {@link DYED_ARM_SLOT}. They are geometrically
 *   distinct — counter-rotating, differently scaled, different tilt — but read
 *   as one color family, so the eye groups them as a single braided structure
 *   instead of two rival hues. Under the derived spread they would be forced
 *   to slots 0 and 1/3.
 * - The CORE map takes a far-off slot at `colorSpeed: 0.9`: a point landing
 *   there SNAPS almost fully to its color rather than drifting toward it, so
 *   the center reads as a hard-edged bloom against the arms rather than a
 *   gradient into them.
 * - The DUST map sits at `colorSpeed: 0` — flam3's "symmetry xform". It never
 *   moves the color coordinate at all, so its wide, low-weight scatter
 *   inherits whatever color the orbit already carried: texture everywhere,
 *   tinting nothing. That is the behaviour the old fixed halfway blend made
 *   impossible, and it is why the map's own `colorIndex` is deliberately left
 *   ABSENT — at speed 0 the slot is never read, so authoring one would be
 *   decoration.
 *
 * The color pair only bites on the structural (gradient-palette) path, so
 * flame is its showcase ({@link PRESET_RENDER_HINTS}); under the `"legacy"`
 * palette it falls back to flat per-map hues like any other system.
 */
export function dyedSpiral(): Transform[] {
  return [
    {
      id: 0,
      position: [0.36, 0.24, 0],
      rotation: [0, 0, 0.55],
      scale: [0.72, 0.72, 0.72],
      colorIndex: DYED_ARM_SLOT,
      variations: [
        { type: "swirl", weight: 1 },
        { type: "linear", weight: 0.25 },
      ],
    },
    {
      id: 1,
      position: [-0.58, -0.34, 0.12],
      rotation: [0.22, 0, -1.5],
      scale: [0.5, 0.5, 0.5],
      colorIndex: DYED_ARM_SLOT,
      variations: [
        { type: "swirl", weight: 1 },
        { type: "linear", weight: 0.25 },
      ],
    },
    {
      id: 2,
      position: [0, -0.04, 0],
      rotation: [0, 0, 0.9],
      scale: [0.42, 0.42, 0.42],
      weight: 0.9,
      colorIndex: 0.05,
      colorSpeed: 0.9,
    },
    {
      id: 3,
      position: [0.02, 0.3, -0.08],
      rotation: [0, 0.4, 0.3],
      scale: [0.56, 0.56, 0.56],
      weight: 0.5,
      colorSpeed: 0,
      variations: [
        { type: "linear", weight: 1 },
        { type: "swirl", weight: 0.3 },
      ],
    },
  ];
}

/** The Julia constant {@link juliaSet} renders: −0.123 + 0.745i, Douady's
 * rabbit — the center of the Mandelbrot set's period-3 hyperbolic
 * component. See {@link juliaSet}'s doc. */
const JULIA_SET_C: [number, number] = [-0.123, 0.745];

/** The Julia constant {@link juliaDust} renders: 0.36 + 0.6i, verified
 * outside the Mandelbrot set with a clean, fast escape (iteration 27 from
 * z = 0 — not a razor's-edge near-boundary crawl). See presets.test.ts. */
const JULIA_DUST_C: [number, number] = [0.36, 0.6];

/**
 * The one-transform recipe shared by {@link juliaSet} and {@link juliaDust}:
 * exact Inverse Iteration (IIM) for the Julia set of z² + c.
 * `variations.ts`'s `julia` IS flam3's `juliaN(power=2, dist=1)` — half the
 * angle, square-root the radius, a random half-turn — which is exactly the
 * pair of inverse branches w±(z) = ±sqrt(z − c) that make
 * J = w+(J) ∪ w−(J), Hutchinson's IFS fixed-point equation with non-affine
 * maps. The chaos game applies a transform's variation to its affine
 * output, V(Mv + t), so translating by −c BEFORE the variation is the one
 * piece of setup IIM needs; `julia`'s own random half-turn already IS the
 * random branch pick. `scale.z = 0` pins the sheet at z = 0 — `julia`
 * carries z through untouched (see `variations.ts`'s file doc), so without
 * it the plane would sit wherever the seed point's z happened to warm up
 * to, not at 0.
 */
function juliaIim(cx: number, cy: number): Transform[] {
  return [
    {
      id: 0,
      position: [-cx, -cy, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 0],
      variations: [{ type: "julia", weight: 1 }],
    },
  ];
}

/** {@link juliaIim}'s single map at an explicit id, so a preset can braid
 * SEVERAL constants into one system ({@link juliaIsland}). Same recipe,
 * same numbers — only the slot differs. */
function juliaBranch(id: number, c: [number, number]): Transform {
  return { ...juliaIim(c[0], c[1])[0], id };
}

/**
 * The Julia set of z² + c at {@link JULIA_SET_C}, by exact
 * Inverse Iteration — see {@link juliaIim}. `−0.123 + 0.745i` is Douady's
 * rabbit, the center of M's period-3 hyperbolic component: the critical
 * orbit of z² + c lands on an attracting 3-cycle (magnitude ~0.869,
 * confirmed identical at iteration 5000 and 50000 — matching residues mod
 * 3) rather than ever escaping, so this Julia set is genuinely, robustly
 * connected — not a near-boundary judgment call (contrast
 * {@link juliaDust}, verified outside M instead; presets.test.ts pins both
 * facts). Measured 93.84% of 50k plotted points straddle the
 * forward-escape boundary within delta 0.01 (91.61% at 0.02, 92.31% at
 * 0.004), against 8.39% for a uniform control over the same disk
 * (2026-08-13 probe, mulberry32(7); presets.test.ts pins the > 0.8 / < 0.3
 * shape of that gap so the recipe cannot silently rot if `julia` or the
 * affine order changes). The bounded cloud's max planar radius (1.4148)
 * sits just under the theoretical escape bailout
 * `(1 + sqrt(1 + 4|c|)) / 2 = 1.5025`, exactly as IIM predicts. See
 * `docs/julia-sets.md` for the harmonic-measure caveat behind the ~6%
 * residual above (it applies to both presets, connected or not).
 *
 * A PROOF, NOT A SHOWCASE — and deliberately still one. A
 * LONE transform parks the flame's color coordinate at
 * `derivedColorIndex(0, 1) = 0.5` forever: there is no second slot for a
 * point's history to move it toward, so this preset is STRUCTURALLY
 * incapable of color variation whatever palette it is handed. That is
 * not a tuning gap, and no palette table can close it — measured hue
 * entropy 0.04, against `radiolarian`'s 0.80 and `swirlFlame`'s 0.94 on
 * the same tone-map (`scripts/julia-flame.harness.ts`). ONE extra map is
 * the entire fix, and {@link juliaIsland} is that fix and nothing else.
 * This pair stays austere anyway, because what it exists to pin is the
 * INVERSE-ITERATION RECIPE (presets.test.ts measures where its points
 * land relative to the escape boundary); a blend or a second constant
 * would render something prettier that those tests could no longer
 * check. Being the demonstration and being the showcase are different
 * jobs; the menu now carries both.
 */
export function juliaSet(): Transform[] {
  return juliaIim(...JULIA_SET_C);
}

/**
 * {@link juliaSet}'s dust twin: the identical IIM recipe at
 * {@link JULIA_DUST_C}, a c verified outside the Mandelbrot set with room
 * to spare (unlike a marginal outside-M c, whose Cantor gaps would be too
 * fine to read as anything but connected — see `docs/julia-sets.md`). For
 * such c the textbook conformal-IFS case holds — both inverse branches
 * w±(z) = ±sqrt(z − c) map a disk containing the Julia set into two
 * genuinely DISJOINT sub-disks — so the attractor is an unambiguous,
 * visibly separated Cantor dust (measured straddle ~11% at delta 0.01,
 * roughly 8x below `juliaSet`'s 93.84%: presets.test.ts checks the
 * constant is outside M directly rather than re-deriving that
 * percentage). See `docs/julia-sets.md`.
 */
export function juliaDust(): Transform[] {
  return juliaIim(...JULIA_DUST_C);
}

/**
 * The second constant the braid presets pair with the rabbit: `−0.4 +
 * 0.6i`, deep inside M's period-2 disc, whose Julia set is the classic
 * many-whorled "spiral". Braided against {@link JULIA_SET_C}'s dendrites
 * the two read as different FAMILIES rather than two views of one, which
 * is what makes the pair worth two transforms.
 *
 * Any c is reachable and no other affine freedom is: a transform applies
 * `V(Mv + t)`, so a `julia` map behind a UNIFORM scale + in-plane
 * rotation is still an exact inverse branch — of `λ(z² + c)`, which is
 * linearly conjugate to some `z² + C`. Scale and rotation therefore only
 * re-coordinate the picture, and the constant is the whole shape
 * freedom, which is why these presets spend it on two constants rather
 * than on affine noise.
 */
const JULIA_SPIRAL_C: [number, number] = [-0.4, 0.6];

/**
 * "Julia Island" — TWO exact IIM maps, at {@link JULIA_SET_C} and
 * {@link JULIA_SPIRAL_C}. Each alone is a genuine Julia
 * set ({@link juliaIim}); both together are the attractor of FOUR
 * inverse branches, which is no polynomial's Julia set — an island whose
 * boundary carries the rabbit's dendrites and the spiral's whorls at
 * once, still built from nothing but exact inverse branches.
 *
 * It is also the cheapest possible fix for what {@link juliaSet}'s doc
 * calls the austere pair's real defect: with two maps the flame's color
 * coordinate tracks WHICH branch the orbit took last, so the palette
 * paints the structure's own history instead of a single flat slot
 * (measured hue entropy 0.28 against `juliaSet`'s 0.04,
 * `scripts/julia-flame.harness.ts`). Flame is its showcase — the
 * log-density exposure is what turns an IIM sheet's tip-heavy density
 * into a legible curve (see {@link PRESET_RENDER_HINTS}) — under the
 * `dusk` palette ({@link PRESET_PALETTES}).
 */
export function juliaIsland(): Transform[] {
  return [juliaBranch(0, JULIA_SET_C), juliaBranch(1, JULIA_SPIRAL_C)];
}

/**
 * "Julia Snowflake" — {@link juliaIsland} seen through a
 * final `julia` LENS ({@link juliaSnowflakeLens}, installed by
 * {@link PRESET_FINALS}). The plot-time map halves every angle and
 * square-roots every radius, so the island folds into a two-fold star and
 * its dendritic boundary wraps the origin.
 *
 * The lens applies at PLOT time only and never feeds back into the orbit,
 * so the attractor under it stays exactly the island's — which is why
 * this is that system plus one table entry rather than a hand-tuned
 * second system, and why the factory below returns the island verbatim.
 * The best panel on `scripts/julia-flame.harness.ts`'s sheet, and made
 * out of nothing but julia maps and a julia lens.
 */
export function juliaSnowflake(): Transform[] {
  return juliaIsland();
}

/** {@link juliaSnowflake}'s plot-time lens. Scale slightly under 1 so the
 * folded star sits inside the frame the island's own auto-fit finds; z
 * pinned to 0 like every map in this family. */
export function juliaSnowflakeLens(): Transform {
  return {
    id: 0,
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [0.9, 0.9, 0],
    variations: [{ type: "julia", weight: 1 }],
  };
}

/**
 * "Julia Pinwheel" — the counter-rotating `swirl` PAIR (the
 * same two arm maps {@link dyedSpiral} braids, without its authored color
 * slots) flattened to the plane, seen through a final `julia` lens turned
 * 1.1 rad ({@link juliaPinwheelLens}). The lens doubles the spiral and
 * pulls its arms around the origin, so the churn reads as a pinwheel
 * rather than a galaxy.
 *
 * Its own ablation already ships beside it: {@link swirlFlame} is this
 * shape without the lens (and without the flattening), which is why the
 * two sit in the same menu group — the fold is the whole difference.
 *
 * Written out rather than derived from that sibling: the two arms are
 * pinned to z = 0 because the `julia` lens carries z through untouched
 * (see `variations.ts`), so an unpinned sheet would sit wherever the seed
 * point's z warmed up to — the same reason {@link juliaIim} pins its own.
 */
export function juliaPinwheel(): Transform[] {
  const swirlPair: Variation[] = [
    { type: "swirl", weight: 1 },
    { type: "linear", weight: 0.25 },
  ];
  return [
    {
      id: 0,
      position: [0.36, 0.24, 0],
      rotation: [0, 0, 0.55],
      scale: [0.72, 0.72, 0],
      variations: swirlPair,
    },
    {
      id: 1,
      position: [-0.58, -0.34, 0],
      rotation: [0, 0, -1.5],
      scale: [0.5, 0.5, 0],
      variations: swirlPair,
    },
  ];
}

/** {@link juliaPinwheel}'s plot-time lens — the 1.1 rad turn is what puts
 * the arms where the sheet's panel has them; z pinned to 0 like the maps
 * it folds. */
export function juliaPinwheelLens(): Transform {
  return {
    id: 0,
    position: [0, 0, 0],
    rotation: [0, 0, 1.1],
    scale: [0.8, 0.8, 0],
    variations: [{ type: "julia", weight: 1 }],
  };
}

/**
 * "Fold Lattice" — an eight-map fold lattice built on the `mandelbox`
 * variation, the box-fold + sphere-fold composite behind the
 * escape-time Mandelbox, here driving an IFS. It carried the menu label
 * "Mandelbox" until the Mandelbrot form made the actual Mandelbox reachable
 * ({@link mandelboxClassic}) and the name had to go to the object that
 * earns it; the preset KEY is untouched, since keys never reach a saved
 * document. Each map runs the classic step
 * `s·sphereFold(boxFold(p̃))` at `s = 1.2` over a contracted, slightly
 * twisted copy of space, with a whisper of `linear` keeping the creases
 * connected. Rendered: a hollow cube of folded plates over vaulted interior
 * arches, wrapped in the sphere fold's inversion glow — flame is its
 * showcase ({@link PRESET_RENDER_HINTS}).
 *
 * The eight maps are exact conjugates under the box's own symmetries —
 * quarter-turns about y and the y-mirror. Both commute with the folds (a
 * quarter-turn/mirror only permutes/negates the folded axes; the sphere fold
 * is rotation- and reflection-invariant), so conjugating one map moves ONLY
 * its translation (rotated / y-negated) and its y-twist's sign (mirror
 * conjugation reverses the turn). Two y-mirrored rings of four y-rotated
 * translations therefore make the IFS genuinely symmetric under the full
 * 4-fold prism group: the boxy Mandelbox facade owned by the transforms
 * themselves rather than the kaleidoscope setting.
 */
export function mandelboxLattice(): Transform[] {
  const twist = 0.08;
  const scale: Vec3 = [0.5, 0.5, 0.5];
  const t: Vec3 = [0.78, 0.42, 0.22];
  const ring = (y: number): Vec3[] => [
    [t[0], y, t[2]],
    [t[2], y, -t[0]],
    [-t[0], y, -t[2]],
    [-t[2], y, t[0]],
  ];
  // Conjugating by the y-mirror flips the y-twist's sign along with the
  // translation's y, so the lower ring twists the other way.
  return [...ring(t[1]), ...ring(-t[1])].map((position, id): Transform => ({
    id,
    position,
    rotation: [0, id < 4 ? twist : -twist, 0],
    scale,
    variations: [
      { type: "mandelbox", weight: 1.2 },
      { type: "linear", weight: 0.25 },
    ],
  }));
}

/**
 * The two orthogonal great circles {@link hopfBloom} seeds its maps on: five
 * vertices on the `xy` circle and five on the `zw` circle of one Clifford
 * torus (every vertex satisfies `|xy| = r` or `|zw| = r`). The two circles are
 * LINKED in 4-space — disjoint, but no continuous motion of one within the
 * torus separates them — which is the picture the preset's pose is chosen to
 * show. In the flat `w = 0` projection the `zw` ring degenerates to a segment
 * along `z`; an `xw`/`yw` view rotation swings it out as a second ring, which
 * is exactly the tesseract-dust trick ({@link tesseract}) applied to circles
 * instead of corners.
 */
function hopfRingVertices(r: number): Vec4[] {
  const out: Vec4[] = [];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * 2 * Math.PI;
    out.push([r * Math.cos(a), r * Math.sin(a), 0, 0]);
  }
  for (let j = 0; j < 5; j++) {
    const b = (j / 5) * 2 * Math.PI;
    out.push([0, 0, r * Math.cos(b), r * Math.sin(b)]);
  }
  return out;
}

/** The two authored palette slots {@link hopfBloom} splits its rings into —
 * one hue family per circle, so the projection reads as two interlocked
 * structures rather than ten. Named beside each other so the split cannot
 * drift apart by a typo ({@link GEARWORKS_STRUCTURE_SLOT}'s reasoning). */
const HOPF_RING_A_SLOT = 0.08;
const HOPF_RING_B_SLOT = 0.62;

/**
 * "Hopf Bloom" — a flame composition on the Clifford torus, and the first
 * preset to open the 4D flame renderer by hint ({@link PRESET_RENDER_HINTS}).
 * Ten {@link flake4} maps sit on {@link hopfRingVertices}' two orthogonal
 * great circles at ratio 0.4, each with a mild `swirl`-over-`linear` blend
 * ({@link swirlFlame}'s trick at half strength), so the flame's log-density
 * exposure turns two dust rings into braided plumes. Each map's `colorIndex`
 * splits the rings into two palette families — the orbit's color coordinate
 * tracks WHICH circle the last pick came from, so the braid reads as two
 * interlocked structures (the whole point of the two named slots above).
 *
 * Why this is a 4D preset and not a prettier Spiral: the second ring lives
 * in the `zw` plane, which no 3D document can express. At the identity rotor
 * it projects onto a line segment through the first ring; the authored view
 * ({@link PRESET_VIEWS}) lands an `xw`+`yw` double rotation that swings both
 * rings out as ellipses linked through each other — a pose on the attractor
 * a flat system cannot even define. Tumbling the rotor passes the rings
 * THROUGH each other without intersecting, which is the Clifford link's
 * party trick. Contraction: 0.4·(0.55 + 0.35) = 0.36 per map (the
 * weighted-sum bound that {@link swirlFlame}'s doc explains), derived `w`
 * scales included, so the chaos game converges from any seed.
 */
export function hopfBloom(): Transform[] {
  return flake4(hopfRingVertices(1.3), 0.4).map((t, i): Transform => ({
    ...t,
    variations: [
      { type: "swirl", weight: 0.55 },
      { type: "linear", weight: 0.35 },
    ],
    colorIndex: i < 5 ? HOPF_RING_A_SLOT : HOPF_RING_B_SLOT,
  }));
}

/**
 * {@link juliaStrata}'s four Julia constants — the three
 * {@link juliaIim}-measured ones (the rabbit, the period-2 spiral, the
 * outside-M dust) plus one more picked by rendering the sheet: `−0.7 + 0.3i`,
 * whose own Julia set is a Cantor dust that braids the stack's far edge.
 * Each map is EXACT Inverse Iteration at its constant — the recipe
 * {@link juliaIim} documents — so every sheet of the stack is a genuine
 * Julia set, not a warp.
 */
const JULIA_STRATA_CONSTANTS: [number, number][] = [
  JULIA_SET_C,
  JULIA_SPIRAL_C,
  JULIA_DUST_C,
  [-0.7, 0.3],
];

/** {@link juliaStrata}'s sheet positions along `w` — symmetric about the
 * slice the authored view lands on, far enough apart that the four sheets
 * read as separate universes at the entry pose. */
const JULIA_STRATA_W: number[] = [-0.9, -0.3, 0.3, 0.9];

/** The palette slots {@link juliaStrata} paints its sheets with, in stack
 * order — the structural flame walk snaps to a sheet's slot at
 * `colorSpeed` 0.9, so the stack reads bottom-to-top along the palette. */
const JULIA_STRATA_SLOTS: number[] = [0.05, 0.35, 0.65, 0.95];

/**
 * "Julia Strata" — four exact Julia inverse-branch maps ({@link
 * JULIA_STRATA_CONSTANTS}), each pinned to its own depth along `w` ({@link
 * JULIA_STRATA_W}), so the attractor is four Julia universes STACKED IN THE
 * FOURTH DIMENSION and one orbit walking between them. Each map is the
 * {@link juliaIim} recipe at its own constant with a `w` translation added:
 * the sheet stays perfectly planar in z (the affine's z scale pins it) while
 * its `w` position parks it at that map's depth, and picking map `i` steps
 * the orbit to sheet `i`'s depth. No 3D document can hold four disjoint
 * Julia sets at four depths of an invisible axis — that stack IS the 4D
 * content.
 *
 * The authored view lands the app's soft w-slice ON at `w0 = 0`, which is
 * the preset's whole composition: the mid sheets render bright, the outer
 * sheets ghost at the 6% floor — "the universe you are inside, with the
 * others faintly around it" — and sweeping the slice slider walks the stack
 * sheet by sheet (each sheet, being planar at its own `w`, flares into
 * full brightness as the plane reaches it). In flame the log-density
 * exposure keeps the ghosted sheets legible as silk; {@link
 * JULIA_STRATA_SLOTS} + `colorSpeed` 0.9 paint each sheet its own band of
 * the {@link PRESET_PALETTES} gradient.
 *
 * Maps contract at the derived `w` scale (0.4 + 0.75 + 0.75)/3 ≈ 0.633 and
 * the planar 0.75, so the game converges; the orbit's `w` walk is a
 * contraction toward the picked sheet's fixed depth, which is what keeps
 * the four layers distinct instead of smearing into one slab.
 */
export function juliaStrata(): Transform[] {
  return JULIA_STRATA_CONSTANTS.map(([cx, cy], i): Transform => ({
    id: i,
    position: [-cx, -cy, 0],
    rotation: [0, 0, 0],
    scale: [0.75, 0.75, 0.4],
    w: { position: JULIA_STRATA_W[i] },
    colorIndex: JULIA_STRATA_SLOTS[i],
    colorSpeed: 0.9,
    variations: [{ type: "julia", weight: 1 }],
  }));
}

/**
 * "Pentatope Pinwheel" — {@link pentatope}'s gasket through a plot-time
 * `julian` LENS ({@link pentatopePinwheelLens}, installed by {@link
 * PRESET_FINALS}): the same construction {@link juliaSnowflake} and
 * {@link juliaPinwheel} are built on — an attractor plus one lens it was
 * composed around — one dimension up, and the first 4D preset to carry a
 * lens. The lens triples every planar angle and pulls the radius to the
 * 2/3 power, folding the gasket's five lobes into a three-fold pinwheel of
 * Sierpinski silk; its `xw` tilt is what makes the LENS four-dimensional
 * (the lens map rotates the sheet it folds out of the `w = 0` hyperplane),
 * so the folded object is a 4D attractor of a 4D map, not a flat decal.
 *
 * The transform factory returns {@link pentatope} verbatim — the preset is
 * that system plus the lens table entry, exactly {@link juliaSnowflake}'s
 * relationship to {@link juliaIsland} — and the flame is its showcase:
 * the lens' log-spiral fold is a density composition, and the flame's
 * exposure is what turns the gasket's dust into the pinwheel's silk
 * (measured on the design sheet this preset was picked off). The authored
 * view carries the `xw`+`yw` rotor pose the composition was framed at.
 */
export function pentatopePinwheel(): Transform[] {
  return pentatope();
}

/**
 * {@link pentatopePinwheel}'s plot-time lens. `julianPower` 3 fans three
 * copies; the 0.8 scale seats the folded star inside the frame the
 * gasket's own auto-fit finds; the `xw` 0.25 tilt tilts the fold's sheet
 * out of the hyperplane so the rendered object carries real `w` extent
 * (the plotted bounds read w ∈ [−0.30, 0.77] against the flat lens's
 * [−0.20, 0.82] — the tilt moves mass across the slice the authored view
 * lands on). z stays pinned at 0 by the scale triple, exactly
 * {@link juliaSnowflakeLens}'s convention.
 */
export function pentatopePinwheelLens(): Transform {
  return {
    id: 0,
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [0.8, 0.8, 0.8],
    w: { rotation: { xw: 0.25 } },
    variations: [{ type: "julian", weight: 1, julianPower: 3, julianDist: 1 }],
  };
}

/**
 * Systems made of more than one thing: two systems side by side under xaos
 * rows, the schedule's post-word, and the two shape-emitter (condensation)
 * showcases.
 */

import { composeAffine } from "../shape/affine";
import { inverseCompatibleFern } from "./presets-fern";
import { mengerSponge, sierpinskiTetrahedron } from "./presets-flakes";
import { GEAR_SHAPE, STAR_PRISM_SHAPE } from "../shape/shapes";
import type { HybridSchedule, Transform } from "../shape/types";
import type { Vec3 } from "../shape/vec";

/**
 * Conjugate every map of a system by the translation `A(p) = p + offset`,
 * moving its attractor RIGIDLY by `offset`: conjugation leaves each map's
 * linear part `M` untouched and rewrites only its translation to
 * `position + (I − M)·offset` (the same identity {@link buildFern}'s
 * re-centring uses, computed here numerically from the COMPOSED affine so it
 * holds for any rotation/scale/shear a map carries). This is how the xaos
 * presets seat two whole systems side by side in one space — each keeps its
 * own internal geometry exactly.
 *
 * Exported for `state-xaos.ts`'s `appendXaosBlock` — the Xaos matrix editor's
 * "Add system as isolated block" gesture reuses this exact
 * algebra to seat an arbitrary picked system beside whatever is already
 * authored, rather than restating it for a general pair.
 */
export function conjugateApart(
  transforms: Transform[],
  offset: Vec3,
): Transform[] {
  const [ox, oy, oz] = offset;
  return transforms.map((t) => {
    const m = composeAffine(t).m;
    const position: Vec3 = [
      t.position[0] + ox - (m[0] * ox + m[1] * oy + m[2] * oz),
      t.position[1] + oy - (m[3] * ox + m[4] * oy + m[5] * oz),
      t.position[2] + oz - (m[6] * ox + m[7] * oy + m[8] * oz),
    ];
    return { ...t, position };
  });
}

/** How far each of the fern|sponge pair's two systems sits from the origin
 * along ±x — chosen so the fern's ~0.75 x half-extent and the sponge's 0.75
 * cube clear each other with a visible gap. */
const FERN_SPONGE_OFFSET = 1.2;

/**
 * Every sponge map's selection weight in the fern|sponge pair: the fern's
 * four maps sum to weight 100 (1 + 85 + 7 + 7, Barnsley's proportions), so
 * 20 sponge maps at 5 sum to 100 too — the ENTRY pick (which draws from the
 * global weighted table; see `chaos-game-orbit.ts`'s `CHAOS_SUB_ORBIT_POINTS`)
 * then lands each sub-orbit in either block with equal probability, and the
 * two objects render at comparable density instead of the sponge getting a
 * sixth of the points. Within the sponge block the uniform 5s stay uniform,
 * so the sponge itself is unchanged.
 */
const FERN_SPONGE_SPONGE_WEIGHT = 5;

/**
 * The xaos reachability pair's shared construction: Barnsley's fern
 * ({@link barnsleyFern}, 4 maps) and the Menger sponge
 * ({@link mengerSponge}, 20 maps) conjugated apart along x
 * ({@link conjugateApart}) into ONE 24-map system, with BLOCK-STRUCTURED
 * chaos rows: every fern map's row carries 1 toward fern columns and
 * `offBlock` toward sponge columns, and vice versa. At `offBlock` 0 the two
 * systems are fully isolated — merging their transform lists WITHOUT rows
 * would bud shrunken sponges along fern fronds and ferns inside every
 * sub-cube (every map applies to everything); the rows are what keep them
 * two neat objects in one space. Small non-zero `offBlock` leaks them into
 * each other in a controlled way.
 */
function fernSpongeSystem(offBlock: number): Transform[] {
  // Use the same imperceptibly widened stem as Sponge of Ferns so the two
  // xaos showcases can enter inverse Surface descent. The standalone
  // Barnsley preset remains the exact singular textbook system.
  const fern = conjugateApart(inverseCompatibleFern(), [
    -FERN_SPONGE_OFFSET,
    0,
    0,
  ]);
  const sponge = conjugateApart(mengerSponge(), [FERN_SPONGE_OFFSET, 0, 0]);
  const fernCount = fern.length;
  const all = [...fern, ...sponge];
  const total = all.length;
  return all.map((t, i): Transform => {
    const inFern = i < fernCount;
    const chaos = new Array<number>(total);
    for (let j = 0; j < total; j++) {
      chaos[j] = inFern === j < fernCount ? 1 : offBlock;
    }
    return {
      ...t,
      id: i,
      weight: inFern ? t.weight : FERN_SPONGE_SPONGE_WEIGHT,
      chaos,
    };
  });
}

/**
 * "Fern | Sponge (isolated)" — the xaos (graph-directed selection) proof:
 * two whole systems sharing one space as SEPARATE objects, which no plain
 * transform-list merge can express (see {@link fernSpongeSystem}). The
 * block-diagonal rows mean an orbit entering either block never leaves it;
 * the engine's sub-orbit re-fusing is what samples both
 * (`chaos-game-orbit.ts`'s `CHAOS_SUB_ORBIT_POINTS`).
 */
export function fernSpongeIsolated(): Transform[] {
  return fernSpongeSystem(0);
}

/**
 * "Fern | Sponge (1% leak)" — {@link fernSpongeIsolated} with 0.01 in every
 * off-block entry: about one transition in ~100 weighted picks crosses
 * systems, so sponges bud tiny ferns and fern fronds sprout sponge dust —
 * the controlled cross-infection that makes xaos a CONTINUOUS dial from
 * "side by side" to the everything-hybrid a plain merge gives.
 */
export function fernSpongeLeak(): Transform[] {
  return fernSpongeSystem(0.01);
}

/**
 * How far apart {@link spongeOfFernsSchedule} spreads the sponge's cells,
 * as a uniform conjugation of {@link mengerSponge}'s maps (`s'(x) =
 * c·s(x/c)`: positions scale by `c`, the 1/3 contractions are untouched, so
 * the arrangement is the SAME sponge at twice the size). The classic sponge
 * fills [-0.75, 0.75]³ — cell edge `1.5/3^k` at depth k — while the
 * re-centred fern stands ~3.0 tall, i.e. `3.0/3^k` after a depth-k word:
 * TWICE a cell, so neighbouring ferns overlapped into fuzz at every depth.
 * At 2 the cell pitch equals the contracted fern's height at every depth
 * alike, and the arrangement reads as distinct whole plants — judged in
 * the browser at depths 1..3 (the K1/K2 grove picture).
 */
const SPONGE_OF_FERNS_SPREAD = 2;

/**
 * "Sponge of Ferns"' schedule block: the Menger sponge as system B — the
 * union of `s_w(Fern)` over all depth-length sponge words, "a Menger sponge
 * MADE OF ferns". A plain-transform-list merge cannot produce this (every
 * map would apply to everything — sponges budding along fronds), and a chi
 * matrix CAN only at the cost of depth-many layered sponge copies; the
 * post-word stage is THE construction for a grove of distinct whole
 * individuals (the forest-composition measurement: K1 renders crisp whole
 * ferns at the arrangement's placements, K2 the second generation). The
 * sponge's maps are pure affine, which is exactly the schedule's
 * affine-only document rule.
 *
 * DEPTH 2, NOT 3, judged by eye in the browser at the default 100k-point
 * budget: depth 2's 400 word-cells leave ~250 points per fern — every copy
 * still reads as a plant AND the sponge's level-2 holes read as a sponge —
 * while depth 3's 8,000 cells leave ~12 points each, dissolving the ferns
 * into strand texture (the brief's own "as k grows the ferns shrink into
 * invisibility"). The slider reaches 3 in one tick for anyone who raises
 * the point budget to match.
 */
export function spongeOfFernsSchedule(): HybridSchedule {
  const c = SPONGE_OF_FERNS_SPREAD;
  return {
    transforms: mengerSponge().map((t) => ({
      ...t,
      position: [
        t.position[0] * c,
        t.position[1] * c,
        t.position[2] * c,
      ] as Vec3,
    })),
    depth: 2,
  };
}

/** {@link gearworks}' two authored palette slots: one STRUCTURE hue shared
 * by all four corner contractions (cool steel) and one COG hue for the
 * emitter (warm brass) — named beside each other so the preset's whole
 * point, cog color vs structure color, cannot drift apart by a typo
 * ({@link DYED_ARM_SLOT}'s reasoning). Both the identity-hue "By Transform"
 * wheel and the structural gradient walk read them. */
const GEARWORKS_STRUCTURE_SLOT = 0.62;
const GEARWORKS_COG_SLOT = 0.08;

/**
 * "Gearworks" — the shape-EMITTER (condensation) proof: Barnsley's
 * IFS-with-condensation `H(S) = C₀ ∪ ⋃ f_j(S)` with the parametric gear
 * ({@link GEAR_SHAPE}) as the fixed shape `C₀`, under the four
 * {@link sierpinskiTetrahedron} corner contractions — so the cloud is the
 * union of every composition's image of one cog: a Sierpinski tetrahedron
 * whose EVERY cell is a gear wheel, "a 3D fractal of cog wheels", which no
 * plain transform list can express (an affine map has no gear to stamp).
 *
 * The fifth transform IS the emitter: its TRS poses the master cog (a
 * half-scale gear tipped off-axis so the teeth read in 3D rather than as a
 * face-on disc), its `weight` is the emission probability — 1.4 against
 * four unit corners puts ~26% of points on the master cog and hands the
 * rest down the geometric word-length ladder, so first-generation corner
 * cogs still resolve their teeth at the default point budget — and its
 * authored `colorIndex` is the COG hue against the corners' shared
 * STRUCTURE hue (see the slots above). Solid-hinted
 * ({@link PRESET_RENDER_HINTS}): a voxelized gear reads as a machined
 * part where an additive point sprite reads as a nebula, and the solid
 * render is the mode the emitter work was shaped for (the surface/escape
 * gates refuse emitter documents until the descent grows a shape term).
 */
export function gearworks(): Transform[] {
  const corners = sierpinskiTetrahedron().map((t): Transform => ({
    ...t,
    colorIndex: GEARWORKS_STRUCTURE_SLOT,
  }));
  return [
    ...corners,
    {
      id: 4,
      position: [0, 0.05, 0],
      rotation: [0.55, 0.2, 0.25],
      scale: [0.55, 0.55, 0.55],
      weight: 1.4,
      colorIndex: GEARWORKS_COG_SLOT,
      emitter: GEAR_SHAPE,
    },
  ];
}

/** The mesh-condensation preset's two authored palette slots: the recursive
 * tetrahedral structure stays cool while every freshly emitted star reads as
 * warm forged metal. Kept distinct for the same reason as Gearworks' pair —
 * both identity color and structural palette walking consume these values. */
const STAR_FOUNDRY_STRUCTURE_SLOT = 0.66;
const STAR_FOUNDRY_MESH_SLOT = 0.1;

/**
 * "Star Foundry" — Tier-3 mesh reachability through the same condensation
 * construction as {@link gearworks}: four Sierpinski contractions stamp
 * recursively smaller copies of one posed star-prism mesh. The shape's ONE
 * catalog entry feeds both consumers — area-weighted triangles for point /
 * Flame / Solid emission and its baked conservative SDF for Surface — so the
 * preset is also the integration proof that the two paths cannot select
 * different assets.
 *
 * The emitter uses Gearworks' balanced 1.4-of-5.4 share and a comparable
 * tipped half-scale pose. Its authored render hint is Surface because the
 * baked 3D texture is Tier 3's new rendering path; returning to Points from
 * the same document exercises the triangle sampler without changing shape.
 */
export function starFoundry(): Transform[] {
  const corners = sierpinskiTetrahedron().map((t): Transform => ({
    ...t,
    colorIndex: STAR_FOUNDRY_STRUCTURE_SLOT,
  }));
  return [
    ...corners,
    {
      id: 4,
      position: [0, 0.04, 0],
      rotation: [0.52, 0.24, 0.2],
      scale: [0.54, 0.54, 0.54],
      weight: 1.4,
      colorIndex: STAR_FOUNDRY_MESH_SLOT,
      emitter: STAR_PRISM_SHAPE,
    },
  ];
}

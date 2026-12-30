/**
 * Barnsley's fern and the systems built from the same four maps: the curled
 * 3D fern, its 4D sibling, and the stem widened for inverse Surface descent.
 */

import type { Transform } from "../shape/types";

/**
 * One Barnsley-fern map: the *exact* 2x2 linear part of his published affine
 * transform plus its translation, in the fern's own tall coordinates (a frond
 * rooted at the origin growing up +y), with its relative selection weight.
 * These are literally Barnsley's numbers — {@link buildFern} decomposes each
 * linear part into the engine's rotation/scale/shear at build time.
 */
interface FernMap {
  /**
   * Barnsley's exact linear part, row-major `[a, b, c, d]` for the planar map
   * `x' = a·x + b·y`, `y' = c·x + d·y`.
   */
  linear: [number, number, number, number];
  /** Native translation, in Barnsley's coordinates. */
  translate: [number, number];
  /** Relative selection weight (see {@link Transform.weight}). */
  weight: number;
}

/** Uniform shrink that brings the ~10-tall frond into the viewer's box. */
const FERN_SCALE = 0.3;
/** Shift (in fern coordinates) that re-centres the frond on the origin. */
const FERN_CENTER: [number, number] = [-0.07, -1.5];
/** z-axis contraction; any magnitude < 1 collapses the leaf onto z = 0. */
const FERN_FLATTEN = 0.3;
/**
 * Curling Fern only: out-of-plane tilt of the frond map per application,
 * radians. Each recursive step up the rachis adds this tilt, so it compounds
 * into a fiddlehead curl toward the tip. Larger ⇒ tighter curl; 0 ⇒ flat.
 */
const FERN_CURL = 0.12;
/**
 * Hyperfern only: out-of-SPACE tilt of the frond map per application, radians
 * — {@link FERN_CURL}'s 4D sibling, rotating the rachis direction `+y` toward
 * `+w` (the `yw` plane) instead of toward `+z`. Compounds up the frond exactly
 * the same way, so the base stays in the `w = 0` slice while the tip rolls
 * into the fourth dimension. Slightly larger than the 3D curl because the
 * projection hides the curled direction — the head-on foreshortening has to
 * read on its own.
 */
const HYPERFERN_CURL = 0.15;

/**
 * Barnsley's four exact maps, with weights proportional to his published
 * probabilities — `1 : 85 : 7 : 7` for stem : frond : left : right. The frond
 * is a pure similarity (rotation + uniform 0.85 scale) run ~85% of the time and
 * accumulates into the signature curl; the two leaflets are near-similarities,
 * each carrying a slight shear, and the right one also reflects (its 2x2 has a
 * negative determinant). The stem is a rank-1 line map that collapses x —
 * Barnsley's `[[0, 0], [0, 0.16]]` — drawn ~1% of the time.
 */
const FERN_MAPS: FernMap[] = [
  { linear: [0, 0, 0, 0.16], translate: [0, 0], weight: 1 }, // f1 stem
  { linear: [0.85, 0.04, -0.04, 0.85], translate: [0, 1.6], weight: 85 }, // f2 frond
  { linear: [0.2, -0.26, 0.23, 0.22], translate: [0, 1.6], weight: 7 }, // f3 left
  { linear: [-0.15, 0.28, 0.26, 0.24], translate: [0, 0.44], weight: 7 }, // f4 right
];

/** A planar 2x2 linear part decomposed into the engine's affine parameters. */
interface PlanarParts {
  /** z-rotation, radians. */
  angle: number;
  /** Native x scale (always ≥ 0). */
  scaleX: number;
  /** Native y scale; negative ⇒ the map reflects. */
  scaleY: number;
  /** The unit upper-triangular factor's xy shear. */
  shear: number;
}

/**
 * QR-decompose a planar 2x2 linear part `[[a, b], [c, d]]` into the engine's
 * `M = R(angle) · diag(scaleX, scaleY) · [[1, shear], [0, 1]]`.
 *
 * The rotation aligns the first column `(a, c)` with +x, so `scaleX` is that
 * column's length and `angle = atan2(c, a)`. The second scale is the signed
 * area `det(M) / scaleX` (negative ⇒ the map reflects), and the shear is the
 * first column's pull on the second, `(a·b + c·d) / scaleX²`. A zero first
 * column — Barnsley's rank-1 stem, which collapses x — has no width to rotate,
 * so it degenerates to `R(0) · diag(0, d)`.
 */
function decomposePlanar(
  a: number,
  b: number,
  c: number,
  d: number,
): PlanarParts {
  const scaleX = Math.hypot(a, c);
  if (scaleX === 0) return { angle: 0, scaleX: 0, scaleY: d, shear: 0 };
  return {
    angle: Math.atan2(c, a),
    scaleX,
    scaleY: (a * d - b * c) / scaleX,
    shear: (a * b + c * d) / (scaleX * scaleX),
  };
}

/**
 * Build a fern from Barnsley's {@link FERN_MAPS}. Each linear part is decomposed
 * into the engine's rotation/scale/shear ({@link decomposePlanar}) — the right
 * leaflet needs all three, which is what shear unlocked — then conjugated by
 * `A(p) = FERN_SCALE·p + FERN_CENTER` so the frond lands centred in the box.
 * Conjugating by a similarity leaves each map's linear part `M` untouched and
 * only rewrites its translation to `FERN_SCALE·t + (I − M)·FERN_CENTER`.
 *
 * With `curl = 0` this is Barnsley's exact, perfectly planar fern. A non-zero
 * `curl` tilts the dominant frond map that many radians out of plane per
 * application: because the frond is the recursive map that climbs the rachis,
 * the tilt compounds, so the base stays flat while the tip curls like an
 * unfurling fiddlehead, and the leaflets ride the curl inside the rotated
 * copies. Only the frond curls — and it keeps its depth (z-scale = its xy
 * scale) so the tilt is a true 3-D rotation, not flattened to `FERN_FLATTEN`
 * like the planar maps.
 *
 * A non-zero `wCurl` is the same construction one dimension up (the
 * {@link hyperfern}): the frond map gains a `w.rotation.yw` tilt of that many
 * radians per application, rotating the rachis direction into `+w` instead of
 * `+z` while the fern stays exactly planar in z. And for the same reason the
 * 3D curl keeps z-depth, the w-curl pins `w.scale` to the frond's planar
 * scale rather than leaving it derived — derived would be the FLATTENED mean
 * `(0.85 + 0.85 + 0.3)/3`, squashing the curl in `w` each recursion instead
 * of truly rotating it.
 */
function buildFern(curl: number, wCurl = 0): Transform[] {
  const [cx, cy] = FERN_CENTER;
  // The frond is Barnsley's dominant, self-similar map (his highest weight); it
  // alone climbs the rachis, so it alone carries the curl.
  const frond = FERN_MAPS.reduce(
    (best, m, i, maps) => (m.weight > maps[best].weight ? i : best),
    0,
  );
  return FERN_MAPS.map(({ linear, translate, weight }, id): Transform => {
    const [a, b, c, d] = linear;
    const { angle, scaleX, scaleY, shear } = decomposePlanar(a, b, c, d);
    // Translation under the re-centring conjugation: FERN_SCALE·t +
    // (I − M)·FERN_CENTER, using Barnsley's exact M = [[a, b], [c, d]].
    const px = FERN_SCALE * translate[0] + cx - (a * cx + b * cy);
    const py = FERN_SCALE * translate[1] + cy - (c * cx + d * cy);
    const curls = curl !== 0 && id === frond;
    const transform: Transform = {
      id,
      position: [px, py, 0],
      rotation: [curls ? curl : 0, 0, angle],
      scale: [scaleX, scaleY, curls ? scaleX : FERN_FLATTEN],
      shear: [shear, 0, 0],
      weight,
    };
    if (wCurl !== 0 && id === frond) {
      transform.w = { rotation: { yw: wCurl }, scale: scaleX };
    }
    return transform;
  });
}

/**
 * Barnsley's fern — the canonical "looks nothing like its equations" fractal.
 *
 * A *weighted* IFS: the self-similar frond map must run the large majority of
 * the time for the rachis to grow tall and the leaflets to recurse into
 * ever-smaller fronds; pick the four maps evenly and you get a smudge, not a
 * fern. Each map carries a {@link Transform.weight} and the chaos game samples
 * in proportion — frond ~85%, each leaflet ~7%, the stem ~1%. The maps are
 * Barnsley's exact, perfectly planar affine transforms ({@link buildFern}).
 */
export function barnsleyFern(): Transform[] {
  return buildFern(0);
}

/**
 * Surface-compatible fern shared by the scheduled and xaos showcases.
 * Barnsley's canonical stem has an exactly zero x column, so no inverse-map
 * descent can represent it. Keep the standalone Barnsley preset exact and
 * widen only these compositions' stem by one visually sub-pixel scale unit:
 * safely above the inverse singularity floor, still 160:1 anisotropic (and
 * therefore truthfully reported as a slow/degraded Surface system).
 */
export function inverseCompatibleFern(): Transform[] {
  const transforms = barnsleyFern();
  const stem = transforms[0];
  transforms[0] = {
    ...stem,
    scale: [1e-3, stem.scale[1], stem.scale[2]],
  };
  return transforms;
}

/**
 * Curling Fern — Barnsley's fern lifted into 3-D. The maps are identical except
 * the frond is tilted {@link FERN_CURL} radians out of plane each time it
 * recurses, so the frond rolls toward its tip like an unfurling fiddlehead and
 * the leaflets fan out along the curl. See {@link buildFern}.
 */
export function curlingFern(): Transform[] {
  return buildFern(FERN_CURL);
}

/**
 * Hyperfern — Barnsley's fern curling through the FOURTH dimension. The four
 * maps are the flat fern's verbatim (planar in z, Barnsley's exact linear
 * parts); the one change is the frond map, whose per-application tilt is a
 * `yw` plane rotation riding the `w` extension instead of {@link curlingFern}'s
 * 3D `yz` tilt — rotating the rachis direction `+y` toward `+w`, an angle per
 * recursion ({@link HYPERFERN_CURL}). Because the frond alone climbs the
 * rachis the tilt compounds: the base of the leaf lies in ordinary 3-space
 * and each step up the stem rotates a little more of it into `w`, so the
 * projection shows the tip foreshortening away into the invisible direction,
 * a yw/zw tumble unrolls the fiddlehead back into view, and the diverging w
 * palettes paint the curl base → tip. See {@link buildFern} for why the
 * frond's `w.scale` is pinned to its planar scale.
 */
export function hyperfern(): Transform[] {
  return buildFern(0, HYPERFERN_CURL);
}

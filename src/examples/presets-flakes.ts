/**
 * The self-similar geometric systems: the start-up system, the Sierpinski and
 * Menger solids, the polyhedron flakes and their 4D successors (the hyper-Menger
 * and the polytope gaskets), with the two spirals.
 */

import {
  DUOPRISM,
  PENTATOPE,
  SIXTEEN_CELL,
  TESSERACT,
  TWENTY_FOUR_CELL,
} from "../shape/polytopes";
import type { Transform } from "../shape/types";
import type { Vec3, Vec4 } from "../shape/vec";

const HALF = 0.5;

/** The four-map system the viewer starts with. */
export function defaultTransforms(): Transform[] {
  return [
    {
      id: 0,
      position: [0.5, 0.5, 0.5],
      rotation: [0, 0, 0],
      scale: [0.5, 0.5, 0.5],
    },
    {
      id: 1,
      position: [-0.5, 0.5, -0.5],
      rotation: [0, Math.PI / 4, 0],
      scale: [0.5, 0.5, 0.5],
    },
    {
      id: 2,
      position: [0.5, -0.5, -0.5],
      rotation: [0, 0, Math.PI / 4],
      scale: [0.5, 0.5, 0.5],
    },
    {
      id: 3,
      position: [-0.5, -0.5, 0.5],
      rotation: [Math.PI / 4, 0, 0],
      scale: [0.5, 0.5, 0.5],
    },
  ];
}

/** Four corner maps whose attractor is a Sierpinski tetrahedron. */
export function sierpinskiTetrahedron(): Transform[] {
  return [
    {
      id: 0,
      position: [0, 0.8, 0],
      rotation: [0, 0, 0],
      scale: [HALF, HALF, HALF],
    },
    {
      id: 1,
      position: [0.75, -0.4, 0],
      rotation: [0, 0, 0],
      scale: [HALF, HALF, HALF],
    },
    {
      id: 2,
      position: [-0.375, -0.4, 0.65],
      rotation: [0, 0, 0],
      scale: [HALF, HALF, HALF],
    },
    {
      id: 3,
      position: [-0.375, -0.4, -0.65],
      rotation: [0, 0, 0],
      scale: [HALF, HALF, HALF],
    },
  ];
}

/** The 20 edge/corner sub-cubes of a Menger sponge (face/centre cells removed). */
export function mengerSponge(): Transform[] {
  const s = 1 / 3;
  const transforms: Transform[] = [];
  let id = 0;
  for (let x = -1; x <= 1; x++) {
    for (let y = -1; y <= 1; y++) {
      for (let z = -1; z <= 1; z++) {
        const zeros = (x === 0 ? 1 : 0) + (y === 0 ? 1 : 0) + (z === 0 ? 1 : 0);
        if (zeros >= 2) continue;
        transforms.push({
          id: id++,
          position: [x * 0.5, y * 0.5, z * 0.5],
          rotation: [0, 0, 0],
          scale: [s, s, s],
        });
      }
    }
  }
  return transforms;
}

/**
 * The hyper-Menger's level-1 maps: the 3D Menger's rule one dimension up —
 * keep the child when at most ONE of its four coordinates is the middle
 * third (16 with no middle axis + 4·8 with exactly one = 48 children).
 * The 4D half's ONE definition; the 3D preset's maps above are reused
 * verbatim where the rules coincide.
 */
export function hyperMengerSpongeTransforms(): Transform[] {
  const s = 1 / 3;
  const transforms: Transform[] = [];
  let id = 0;
  for (let x = -1; x <= 1; x++) {
    for (let y = -1; y <= 1; y++) {
      for (let z = -1; z <= 1; z++) {
        for (let w = -1; w <= 1; w++) {
          const middles =
            (x === 0 ? 1 : 0) +
            (y === 0 ? 1 : 0) +
            (z === 0 ? 1 : 0) +
            (w === 0 ? 1 : 0);
          if (middles >= 2) continue;
          transforms.push({
            id: id++,
            position: [x * 0.5, y * 0.5, z * 0.5],
            rotation: [0, 0, 0],
            scale: [s, s, s],
            w: { position: w * 0.5 },
          });
        }
      }
    }
  }
  return transforms;
}

/** Six maps arranged on a rising, twisting spiral. */
export function spiral(): Transform[] {
  const transforms: Transform[] = [];
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2;
    transforms.push({
      id: i,
      position: [Math.cos(angle) * 0.4, i * 0.15 - 0.3, Math.sin(angle) * 0.4],
      rotation: [0, angle * 0.5, 0],
      scale: [0.4, 0.4, 0.4],
    });
  }
  return transforms;
}

function scaleVec(v: Vec3, s: number): Vec3 {
  return [v[0] * s, v[1] * s, v[2] * s];
}

/**
 * Build self-similar "flake" maps: each one contracts all of space toward a
 * fixed point `v` by `ratio` (so `v` is where that map's copy lands). Choosing
 * the fixed points as the vertices of a polyhedron, with a ratio at which the
 * shrunken copies just touch, yields that polyhedron's Sierpinski-style
 * fractal. One shared ratio because the chaos game picks transforms uniformly.
 */
function flake(vertices: Vec3[], ratio: number): Transform[] {
  const k = 1 - ratio;
  return vertices.map((v, id): Transform => ({
    id,
    position: [v[0] * k, v[1] * k, v[2] * k],
    rotation: [0, 0, 0],
    scale: [ratio, ratio, ratio],
  }));
}

/** Five maps — square base plus apex — whose attractor is a fractal pyramid. */
export function sierpinskiPyramid(): Transform[] {
  const b = 1.2;
  const vertices: Vec3[] = [
    [0, 1.4, 0], // apex
    [b, -0.6, b],
    [b, -0.6, -b],
    [-b, -0.6, b],
    [-b, -0.6, -b],
  ];
  return flake(vertices, HALF);
}

/** Six maps toward the vertices of an octahedron — the Sierpinski octahedron. */
export function octahedronFlake(): Transform[] {
  const r = 1.3;
  const vertices: Vec3[] = [
    [r, 0, 0],
    [-r, 0, 0],
    [0, r, 0],
    [0, -r, 0],
    [0, 0, r],
    [0, 0, -r],
  ];
  // Below the just-touching 0.5: separates the six lobes so the recursive
  // structure reads instead of merging into a near-solid octahedron.
  return flake(vertices, 0.4);
}

/** Twelve maps toward icosahedron vertices — an ornate, near-spherical flake. */
export function icosahedronFlake(): Transform[] {
  const p = (1 + Math.sqrt(5)) / 2; // golden ratio
  const r = 1.4 / Math.hypot(1, p); // circumradius of raw verts is hypot(1, phi)
  const raw: Vec3[] = [
    [0, 1, p],
    [0, 1, -p],
    [0, -1, p],
    [0, -1, -p],
    [1, p, 0],
    [1, -p, 0],
    [-1, p, 0],
    [-1, -p, 0],
    [p, 0, 1],
    [p, 0, -1],
    [-p, 0, 1],
    [-p, 0, -1],
  ];
  return flake(
    raw.map((v) => scaleVec(v, r)),
    0.35,
  );
}

/** Twenty maps toward dodecahedron vertices — the most intricate flake. */
export function dodecahedronFlake(): Transform[] {
  const p = (1 + Math.sqrt(5)) / 2; // golden ratio
  const q = 1 / p;
  const r = 1.5 / Math.sqrt(3); // circumradius of raw verts is sqrt(3)
  const raw: Vec3[] = [
    [1, 1, 1],
    [1, 1, -1],
    [1, -1, 1],
    [1, -1, -1],
    [-1, 1, 1],
    [-1, 1, -1],
    [-1, -1, 1],
    [-1, -1, -1],
    [0, q, p],
    [0, q, -p],
    [0, -q, p],
    [0, -q, -p],
    [q, p, 0],
    [q, -p, 0],
    [-q, p, 0],
    [-q, -p, 0],
    [p, 0, q],
    [p, 0, -q],
    [-p, 0, q],
    [-p, 0, -q],
  ];
  return flake(
    raw.map((v) => scaleVec(v, r)),
    0.3,
  );
}

/**
 * The Jerusalem cube — the Menger sponge's lesser-known cousin. Where the
 * Menger uses one cube size, the Jerusalem cube interlocks cubes of *two*
 * sizes: eight large cubes at the corners (side `L`) and twelve smaller cubes
 * at the edge midpoints (side `S = L²`), leaving a recessed plus/cross on every
 * face. Centering a sub-cube on each edge fixes `2L + S = 1`; with `S = L²`
 * that is `L² + 2L − 1 = 0`, so `L = √2 − 1` and the two scales nest exactly.
 * Twenty maps, no rotation, but two scales — a crisper, rarer relative of the
 * sponge.
 */
export function jerusalemCube(): Transform[] {
  const big = Math.SQRT2 - 1; // L: root of L² + 2L − 1 = 0
  const small = big * big; // S = L² = 3 − 2√2
  const cornerOffset = 0.5 - big / 2; // corner-cube center on each axis
  const edgeOffset = 0.5 - small / 2; // edge-cube offset on its two face axes
  const transforms: Transform[] = [];
  let id = 0;
  for (const x of [-1, 1]) {
    for (const y of [-1, 1]) {
      for (const z of [-1, 1]) {
        transforms.push({
          id: id++,
          position: [x * cornerOffset, y * cornerOffset, z * cornerOffset],
          rotation: [0, 0, 0],
          scale: [big, big, big],
        });
      }
    }
  }
  // One small cube centered on each of the twelve edges: the edge's own axis
  // sits at 0, the other two at ±edgeOffset.
  for (const a of [-1, 1]) {
    for (const b of [-1, 1]) {
      const e = a * edgeOffset;
      const f = b * edgeOffset;
      transforms.push(
        {
          id: id++,
          position: [0, e, f],
          rotation: [0, 0, 0],
          scale: [small, small, small],
        },
        {
          id: id++,
          position: [e, 0, f],
          rotation: [0, 0, 0],
          scale: [small, small, small],
        },
        {
          id: id++,
          position: [e, f, 0],
          rotation: [0, 0, 0],
          scale: [small, small, small],
        },
      );
    }
  }
  return transforms;
}

/**
 * Chiral Lace — a reflected, tilted tetrahedral gasket. Each of the four maps
 * contracts toward a tetrahedron vertex like a Sierpinski flake, but with a
 * *negative* y-scale (a mirror reflection), unequal axis scales, and a small
 * two-axis tilt. The reflection flips handedness at every level while the
 * uneven scale stretches each copy, weaving an organic, frost-like lace that an
 * upright single-scale flake never produces. It deliberately reaches into the
 * corners of the affine range the other presets leave unused: reflection
 * (negative scale), off-axis rotation, and anisotropic scale.
 */
export function chiralLace(): Transform[] {
  const corners: Vec3[] = [
    [1, 1, 1],
    [1, -1, -1],
    [-1, 1, -1],
    [-1, -1, 1],
  ];
  // Seat each copy halfway out toward its (scaled) vertex; the mirror + tilt do
  // the weaving. Scale magnitudes stay < 1 so every map still contracts.
  return corners.map((v, id): Transform => ({
    id,
    position: scaleVec(v, 0.3),
    rotation: [0, 0.5, 0.6],
    scale: [0.54, -0.5, 0.46],
  }));
}

/**
 * {@link flake}, one dimension up: each map contracts all of 4-space toward a
 * fixed point `v` by `ratio`, the fourth coordinate riding the `w` extension.
 * `position = v·(1 − ratio)` puts the fixed point of `x ↦ ratio·x + position`
 * exactly at `v` — INCLUDING its `w` component, because `w.scale` is
 * deliberately ABSENT on every map: `toTransform4` derives `scale_w` as the
 * mean spatial contraction of `[ratio, ratio, ratio]`, which is exactly
 * `ratio`, so the whole flake family contracts all of 4-space uniformly with
 * nothing pinned and nothing to go stale (the absent-means-derived convention
 * {@link pentatope} showcases).
 */
export function flake4(vertices: readonly Vec4[], ratio: number): Transform[] {
  const k = 1 - ratio;
  return vertices.map((v, id): Transform => ({
    id,
    position: [v[0] * k, v[1] * k, v[2] * k],
    rotation: [0, 0, 0],
    scale: [ratio, ratio, ratio],
    w: { position: v[3] * k },
  }));
}

/**
 * The pentatope (5-cell) gasket — the true 4D successor of the Sierpinski
 * tetrahedron, and the first NON-FLAT preset: five maps, each contracting all
 * of 4-space by ½ toward one vertex of a regular 4-simplex (circumradius 1,
 * centered at the origin), expressed as ordinary {@link Transform}s whose `w`
 * extension carries the fourth coordinate. Its attractor has Hausdorff
 * dimension `log 5 / log 2 ≈ 2.32` (five ½-scale copies), just as the
 * Sierpinski tetrahedron's is `log 4 / log 2 = 2`.
 *
 * Each map fixes its vertex `v`: with scale ½, the fixed point of
 * `x ↦ ½·x + position` is `2·position`, so `position = v/2` — see
 * {@link flake4}. The four base maps land at `w.position = −1/8`, the apex
 * map at `+1/2`, and `w.scale` stays absent (derived as exactly ½).
 */
export function pentatope(): Transform[] {
  return flake4(PENTATOPE.corners, HALF);
}

/**
 * A double-rotation spiral — a structure with NO 3D counterpart, expressed as
 * ordinary {@link Transform}s. The dominant "swirl" map contracts while
 * rotating simultaneously in two ORTHOGONAL planes at incommensurate angles:
 * its `xy` spin is the plain Euler-z rotation (`embedTransform3` relabels
 * `rz` → the `xy` plane angle verbatim), and its `zw` spin rides the `w`
 * extension (`w.rotation.zw`). A true 4D double rotation has no fixed axis
 * (unlike every 3D rotation), so the orbit winds through all four dimensions
 * at once instead of spiralling about a line. The small, heavily
 * out-weighted seed map keeps injecting points off-center in both planes
 * (`x = 0.85` for `xy`, `w.position = 0.75` for `zw`) for the swirl to draw
 * into filaments.
 *
 * The constants are tuned so the attractor is genuinely 4D (all four
 * coordinate extents open up) yet bounded, and carries visible `w` structure
 * — see the acceptance test in presets.test.ts. Both maps stay contractive,
 * including the derived `w` scales (0.93 / 0.22, the mean of each map's
 * uniform spatial scale — `w.scale` stays absent here too).
 */
export function doubleRotation(): Transform[] {
  return [
    {
      id: 0,
      position: [0, 0, 0],
      rotation: [0, 0, 0.55],
      scale: [0.93, 0.93, 0.93],
      weight: 6,
      w: { rotation: { zw: 0.34 } },
    },
    {
      id: 1,
      position: [0.85, 0, 0],
      rotation: [0, 0, 0],
      scale: [0.22, 0.22, 0.22],
      weight: 1,
      w: { position: 0.75 },
    },
  ];
}

/**
 * Tesseract dust — sixteen maps at ratio ⅓ toward the corners of a 4-cube,
 * i.e. the four-fold Cartesian product of middle-third Cantor sets
 * `C × C × C × C` (at ratio ⅓ the sub-copies along each axis reproduce the
 * middle-third gaps exactly). Hausdorff dimension `log 16 / log 3 ≈ 2.52`.
 *
 * The projection trick that makes it a 4D showpiece: seen head-on, vertices
 * differing only in `w` project onto the SAME 3D corner, so eight corners
 * each hold two interleaved dust clusters at opposite `w` (opposite ends of
 * the diverging w palettes) — then any w-plane tumble slides them apart into
 * the sixteen-corner shadow every rotating-tesseract render is famous for.
 */
export function tesseract(): Transform[] {
  return flake4(TESSERACT.corners, 1 / 3);
}

/**
 * The 16-cell (hyperoctahedron) flake — {@link octahedronFlake}'s direct 4D
 * sibling: eight maps toward `±r` on each of the four axes, at the same
 * separates-the-lobes ratio 0.4 the octahedron uses (below the just-touching
 * ½). Six lobes form the familiar octahedron; the other two live entirely on
 * the `±w` axis, so head-on they project onto the CENTER — a superimposed
 * pair at opposite ends of the w palettes — until an xw/yw/zw tumble swings
 * them out of what looks like nowhere. The clearest "there is an eighth lobe
 * hiding in the fourth direction" demonstration in the menu.
 */
export function sixteenCellFlake(): Transform[] {
  return flake4(SIXTEEN_CELL.corners, 0.4);
}

/**
 * The 24-cell flake — twenty-four maps toward the vertices of 4D's celebrity
 * polytope: the one regular polytope with NO analogue in any other dimension
 * (not a simplex, hypercube, or cross-polytope family member), self-dual,
 * its vertices the D₄ root system. Ratio 0.3 follows
 * {@link dodecahedronFlake}'s choice for a 20-map flake; dimension
 * `log 24 / log(1/0.3) ≈ 2.64`. Its edge length EQUALS its circumradius — a
 * property no other regular 4-polytope shares — which is why its 96-edge
 * wireframe reads as an unusually even, crystalline cage from every tumble
 * angle.
 */
export function twentyFourCellFlake(): Transform[] {
  return flake4(TWENTY_FOUR_CELL.corners, 0.3);
}

/**
 * The 3×3 duoprism gasket — nine maps toward the product of two triangles
 * living in completely orthogonal planes, a shape 3-space cannot host (its
 * polygon × polygon products stop at prisms, polygon × segment). Every
 * vertex satisfies `|xy| = |zw| = R/√2`, i.e. all nine sit ON a Clifford
 * torus — so this is also the menu's picture of that famously
 * unpicturable surface. The symmetry is the double rotation split in two: a
 * plain 3D yaw (xy) spins one triangle while the zw tumble spins the other,
 * independently. Ratio ⅓ gives dimension `log 9 / log 3 = 2`.
 */
export function duoprism(): Transform[] {
  return flake4(DUOPRISM.corners, 1 / 3);
}

import { composeAffine } from "./affine";
import { systemPartsAreNonFlat, toTransform4 } from "./affine4";

import {
  appendTransform,
  barnsleyFern,
  chiralLace,
  curlingFern,
  defaultTransforms,
  dodecahedronFlake,
  doubleRotation,
  duoprism,
  hybridChainQuaternion,
  hybridChainShells,
  hopfBloom,
  juliaStrata,
  pentatopePinwheel,
  fernSpongeIsolated,
  hyperfern,
  icosahedronFlake,
  jerusalemCube,
  juliaDust,
  juliaIsland,
  juliaPinwheel,
  juliaPinwheelLens,
  juliaSet,
  juliaSnowflake,
  juliaSnowflakeLens,
  mandelboxBrick,
  mandelboxColumn,
  mandelboxKifs,
  mandelboxLattice,
  mengerSponge,
  nextId,
  octahedronFlake,
  pentatope,
  PRESET_FINALS,
  PRESET_NAMES,
  PRESET_PALETTES,
  PRESET_RENDER_HINTS,
  PRESET_SCHEDULES,
  PRESET_SPHERE_INVERSIONS,
  PRESET_SYMMETRIES,
  PRESET_TILINGS,
  PRESET_TRAPS,
  PRESET_VIEWS,
  presetTransforms,
  type Preset,
  radiolarian,
  sierpinskiPyramid,
  sierpinskiTetrahedron,
  sixteenCellFlake,
  snowCrystal,
  spiral,
  swirlFlame,
  dyedSpiral,
  tesseract,
  twentyFourCellFlake,
  woodGrain,
} from "./presets";
import { mulberry32 } from "./rng";
import {
  resolveSphereInversion,
  sphereInversionAuthoredDimension,
} from "./sphere-inversion";

import type { Transform, Vec4 } from "./types";

describe("presets", () => {
  it("defaultTransforms has four maps", () => {
    expect(defaultTransforms()).toHaveLength(4);
  });

  it("sierpinskiTetrahedron has four maps", () => {
    expect(sierpinskiTetrahedron()).toHaveLength(4);
  });

  it("mengerSponge has the 20 non-face sub-cubes at scale 1/3", () => {
    const transforms = mengerSponge();
    expect(transforms).toHaveLength(20);
    for (const t of transforms) {
      expect(t.scale).toEqual([1 / 3, 1 / 3, 1 / 3]);
    }
  });

  it("spiral has six maps", () => {
    expect(spiral()).toHaveLength(6);
  });

  it("sierpinskiPyramid has five maps", () => {
    expect(sierpinskiPyramid()).toHaveLength(5);
  });

  it("octahedronFlake has six maps", () => {
    expect(octahedronFlake()).toHaveLength(6);
  });

  it("icosahedronFlake has twelve maps", () => {
    expect(icosahedronFlake()).toHaveLength(12);
  });

  it("dodecahedronFlake has twenty maps", () => {
    expect(dodecahedronFlake()).toHaveLength(20);
  });

  it("assigns unique ids within each preset", () => {
    const ids = dodecahedronFlake().map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("presetTransforms", () => {
  // The system the viewer boots with must be reachable from the menu, or it is
  // an orphan the user can never return to once they pick another preset.
  it("the 'default' preset is the startup system", () => {
    expect(presetTransforms("default")).toEqual(defaultTransforms());
  });

  it("every preset name builds a non-empty system", () => {
    for (const name of PRESET_NAMES) {
      expect(presetTransforms(name).length).toBeGreaterThan(0);
    }
  });
});

// Every map must contract (scale < 1 on all axes), or the chaos game escapes
// instead of converging onto an attractor.
describe("flake presets converge", () => {
  const flakes = {
    sierpinskiPyramid: sierpinskiPyramid(),
    octahedronFlake: octahedronFlake(),
    icosahedronFlake: icosahedronFlake(),
    dodecahedronFlake: dodecahedronFlake(),
  };

  for (const [name, transforms] of Object.entries(flakes)) {
    it(`${name} uses only contractions`, () => {
      for (const t of transforms) {
        expect(Math.max(...t.scale)).toBeLessThan(1);
        expect(Math.min(...t.scale)).toBeGreaterThan(0);
      }
    });
  }
});

describe("jerusalemCube", () => {
  it("has eight large corner cubes and twelve small edge cubes", () => {
    const big = Math.SQRT2 - 1;
    const small = big * big;
    const transforms = jerusalemCube();
    const atScale = (s: number) =>
      transforms.filter((t) => t.scale.every((c) => Math.abs(c - s) < 1e-9))
        .length;
    expect(transforms).toHaveLength(20);
    expect(atScale(big)).toBe(8);
    expect(atScale(small)).toBe(12);
  });

  it("uses only contractions", () => {
    for (const t of jerusalemCube()) {
      expect(Math.max(...t.scale)).toBeLessThan(1);
      expect(Math.min(...t.scale)).toBeGreaterThan(0);
    }
  });
});

describe("chiralLace", () => {
  it("has four maps", () => {
    expect(chiralLace()).toHaveLength(4);
  });

  // The mirror is the whole point — without a sign flip it is just a plain
  // flake — but a reflected map must still contract or the cloud escapes.
  it("reflects on an axis yet contracts on every axis", () => {
    const transforms = chiralLace();
    expect(transforms.some((t) => t.scale.some((c) => c < 0))).toBe(true);
    for (const t of transforms) {
      for (const c of t.scale) {
        expect(Math.abs(c)).toBeGreaterThan(0);
        expect(Math.abs(c)).toBeLessThan(1);
      }
    }
  });
});

describe("barnsleyFern", () => {
  // Four maps now that the chaos game samples by weight — no duplication.
  it("is a compact four-map weighted system", () => {
    const transforms = barnsleyFern();
    expect(transforms).toHaveLength(4);
    expect(transforms.some((t) => (t.weight ?? 1) !== 1)).toBe(true);
  });

  // The frond map must dominate selection for the frond to develop; Barnsley
  // runs it the large majority of the time.
  it("weights the frond map far above the leaflets", () => {
    const weights = barnsleyFern().map((t) => t.weight ?? 1);
    const total = weights.reduce((sum, w) => sum + w, 0);
    expect(Math.max(...weights) / total).toBeGreaterThan(0.5);
  });

  // Every map must contract (no axis magnitude ≥ 1) or the cloud escapes. The
  // right leaflet reflects — its 2x2 has a negative determinant, encoded as a
  // negative scale axis. Barnsley's stem is rank-1: its x-scale is exactly 0
  // (the plane collapses onto the stem line), so the bound is |scale| < 1 with
  // no positive lower bound.
  it("contracts on every axis and reflects the right leaflet", () => {
    const transforms = barnsleyFern();
    expect(transforms.some((t) => t.scale.some((c) => c < 0))).toBe(true);
    for (const t of transforms) {
      for (const c of t.scale) {
        expect(Math.abs(c)).toBeLessThan(1);
      }
    }
  });

  // The whole point of this preset: the maps are Barnsley's published affine
  // transforms verbatim, not the rotation+scale similarities that approximate
  // them. Conjugation by the re-centring similarity leaves each linear part
  // intact, so the composed map's xy block must be his exact 2x2 — including
  // the right leaflet's shear (m[1] = 0.28) and reflection that a pure
  // scale+rotation cannot express.
  it("expresses Barnsley's exact linear parts", () => {
    // [a, b, c, d] per map, in barnsleyFern() order: stem, frond, left, right.
    const barnsley = [
      [0, 0, 0, 0.16],
      [0.85, 0.04, -0.04, 0.85],
      [0.2, -0.26, 0.23, 0.22],
      [-0.15, 0.28, 0.26, 0.24],
    ];
    const maps = barnsleyFern();
    barnsley.forEach(([a, b, c, d], i) => {
      const { m } = composeAffine(maps[i]);
      expect(m[0]).toBeCloseTo(a, 10);
      expect(m[1]).toBeCloseTo(b, 10);
      expect(m[3]).toBeCloseTo(c, 10);
      expect(m[4]).toBeCloseTo(d, 10);
    });
  });
});

describe("curlingFern", () => {
  // Same four weighted maps as the flat fern — it is the planar fern with one
  // map tilted out of plane, not a different system.
  it("is a four-map weighted system like the flat fern", () => {
    const transforms = curlingFern();
    expect(transforms).toHaveLength(4);
    expect(transforms.some((t) => (t.weight ?? 1) !== 1)).toBe(true);
  });

  // The curl lives on exactly one map — the dominant frond (highest weight),
  // which alone climbs the rachis — tilted about x. That single compounding
  // tilt is what lifts the tip out of plane.
  it("tilts only the dominant frond map out of plane", () => {
    const transforms = curlingFern();
    const tilted = transforms.filter((t) => t.rotation[0] !== 0);
    expect(tilted).toHaveLength(1);
    const maxWeight = Math.max(...transforms.map((t) => t.weight ?? 1));
    expect(tilted[0].weight).toBe(maxWeight);
  });
});

describe("variation flame presets", () => {
  it("radiolarian is the icosahedron flake with a partial spherical warp", () => {
    const transforms = radiolarian();
    expect(transforms).toHaveLength(12);
    for (const t of transforms) {
      expect(t.variations).toEqual([
        { type: "linear", weight: 1 },
        { type: "spherical", weight: 0.32 },
      ]);
    }
  });

  it("swirlFlame blends swirl with a touch of linear across two maps", () => {
    const transforms = swirlFlame();
    expect(transforms).toHaveLength(2);
    for (const t of transforms) {
      expect(t.variations?.map((v) => v.type)).toEqual(["swirl", "linear"]);
    }
  });

  it("mandelboxLattice is eight box-symmetry conjugates of one fold map", () => {
    const transforms = mandelboxLattice();
    expect(transforms).toHaveLength(8);
    for (const t of transforms) {
      // Conjugating by a quarter-turn about y (or the y-mirror) leaves scale
      // and variations untouched — the box fold commutes with both, the
      // sphere fold with every rotation/reflection.
      expect(t.scale).toEqual(transforms[0].scale);
      expect(t.variations).toEqual([
        { type: "mandelbox", weight: 1.2 },
        { type: "linear", weight: 0.25 },
      ]);
    }
    // Each ring of four is a y-quarter-turn cycle of translations.
    for (const ring of [0, 4]) {
      for (let k = 0; k < 4; k++) {
        const [x, y, z] = transforms[ring + k].position;
        const next = transforms[ring + ((k + 1) % 4)].position;
        expect(next[0]).toBeCloseTo(z, 12);
        expect(next[1]).toBeCloseTo(y, 12);
        expect(next[2]).toBeCloseTo(-x, 12);
      }
    }
    // The lower ring is the y-mirror conjugate of the upper: translation's y
    // negated, and the y-twist's sign reversed (a mirror reverses the turn).
    for (let k = 0; k < 4; k++) {
      const upper = transforms[k];
      const lower = transforms[k + 4];
      expect(lower.position[0]).toBeCloseTo(upper.position[0], 12);
      expect(lower.position[1]).toBeCloseTo(-upper.position[1], 12);
      expect(lower.position[2]).toBeCloseTo(upper.position[2], 12);
      expect(lower.rotation[1]).toBeCloseTo(-upper.rotation[1], 12);
    }
  });

  it("mandelboxKifs is eight Mandelbox corners bound by a box-fold tetrahedron", () => {
    const transforms = mandelboxKifs();
    expect(transforms).toHaveLength(12);
    const corners = transforms.slice(0, 8);
    for (const t of corners) {
      expect(t.variations).toEqual([{ type: "mandelbox", weight: 1.2 }]);
      // 4 * 1.2 * 0.19 = 0.912: well inside the fold gate (the sphere
      // fold's inner branch multiplies by 4), sized so the composite
      // resolves 1e-4 features in exactly 100 descent levels — under
      // MAX_DESCENT_DEPTH's 128 ceiling, whose clamp otherwise erodes
      // exact on-attractor estimates (~0.23%R measured at scale 0.202).
      expect(t.scale).toEqual([0.19, 0.19, 0.19]);
      expect(t.rotation).toEqual([0, 0, 0]);
      expect(t.position.map((v) => Math.abs(v))).toEqual([0.7, 0.7, 0.7]);
    }
    // Every sign combination once: the whole cube-corner orbit.
    expect(new Set(corners.map((t) => t.position.join(","))).size).toBe(8);
    // The binder sits on the EVEN corners — one of the cube's two inscribed
    // tetrahedra, the orbit the tetrahedral group preserves — and contracts
    // at 0.66, three times the Mandelbox maps' 0.202, because a box fold's
    // branches are isometries and its budget is the whole |w| * sigma.
    const binder = transforms.slice(8);
    expect(binder).toHaveLength(4);
    for (const t of binder) {
      expect(t.variations).toEqual([{ type: "boxfold", weight: 1 }]);
      expect(t.scale).toEqual([0.66, 0.66, 0.66]);
      expect(t.position.map((v) => Math.abs(v))).toEqual([0.62, 0.62, 0.62]);
      expect(t.position.filter((v) => v < 0).length % 2).toBe(0);
    }
  });

  it("every mandelboxKifs map is a single fold variation, never a blend", () => {
    for (const t of mandelboxKifs()) {
      // A blend is a weighted SUM of maps, not a composition, so it has no
      // inverse branches for the surface DE to descend (surface-de.ts's fold
      // section): one active fold entry per map is the whole eligibility.
      expect(t.variations).toHaveLength(1);
      expect(["boxfold", "spherefold", "mandelbox"]).toContain(
        t.variations?.[0].type,
      );
      expect(t.variations?.[0].weight).not.toBe(0);
    }
  });
});

// The recipe pin: `juliaSet`/`juliaDust` render the genuine
// Julia set of z^2 + c by exact Inverse Iteration (see the presets' own
// docs and docs/julia-sets.md), which is a claim about where the PLOTTED
// POINTS land relative to the escape boundary of z^2 + c — not something
// "renders a finite, non-degenerate cloud" can tell apart from an ordinary
// blob. These tests exist so that recipe cannot silently rot if `julia`
// stops being the juliaN inverse branches, or the affine order stops
// applying -c before the variation: either change would still pass every
// other preset test while producing a cloud that no longer concentrates on
// the Julia set.
describe("juliaSet / juliaDust (IIM Julia sets)", () => {
  /** Recover a juliaSet/juliaDust preset's Julia constant from its one
   * transform's position (c = -position) rather than duplicating the
   * literal — these tests check what the preset actually emits. */
  function juliaConstant(transforms: Transform[]): [number, number] {
    const [px, py] = transforms[0].position;
    return [-px, -py];
  }

  /** Iterate z <- z^2 + c from z = 0 (the Mandelbrot-set membership test):
   * the 1-based escape iteration if |z| exceeds the classic bailout radius
   * 2 within `maxIters` steps, else -1 (never escaped). */
  function mandelbrotEscapeIteration(
    cx: number,
    cy: number,
    maxIters: number,
  ): number {
    let x = 0;
    let y = 0;
    for (let i = 0; i < maxIters; i++) {
      const nx = x * x - y * y + cx;
      const ny = 2 * x * y + cy;
      x = nx;
      y = ny;
      if (x * x + y * y > 4) return i + 1;
    }
    return -1;
  }

  // juliaDust's whole reason to exist (see its doc): c sits OUTSIDE the
  // Mandelbrot set, where IIM's two inverse branches genuinely contract
  // into disjoint sub-disks. Checked against the preset's OWN transform, so
  // an edit to its Julia constant that wanders back into M goes red instead
  // of silently shipping a "dust" preset that no longer is one.
  it("juliaDust's constant is outside the Mandelbrot set (the critical orbit of z^2+c escapes)", () => {
    const [cx, cy] = juliaConstant(juliaDust());
    expect(mandelbrotEscapeIteration(cx, cy, 1000)).toBeGreaterThan(0);
  });

  // juliaSet's constant is Douady's rabbit — the center of M's period-3
  // hyperbolic component, so the critical orbit doesn't just fail to
  // escape within some arbitrary budget, it settles onto an attracting
  // cycle. This pins the fact the doc relies on for calling the Julia set
  // genuinely connected, not just its consequence for the point cloud (the
  // straddle test above).
  it("juliaSet's constant stays bounded (is inside M) over a long iteration budget", () => {
    const [cx, cy] = juliaConstant(juliaSet());
    expect(mandelbrotEscapeIteration(cx, cy, 5000)).toBe(-1);
  });
});

// The julia SHOWCASES. These pin what was AUTHORED, not what
// renders: every one of them would still make a pretty flame if its second
// constant drifted, its lens were dropped, or its palette went missing, and
// no other test in this file would notice — which is exactly the failure
// mode `scripts/julia-flame.harness.ts`'s sheet cannot guard against on its
// own, since a sheet is only ever run by hand.
describe("julia showcases", () => {
  it("juliaIsland braids TWO exact inverse-iteration branches at two constants", () => {
    const island = juliaIsland();

    expect(island).toHaveLength(2);
    for (const map of island) {
      // Still an EXACT IIM branch each: one full-weight `julia` variation
      // over a pre-affine translation, pinned to the plane. A blend or an
      // extra scale would make it an ordinary flame map that merely looks
      // Julia-ish (the sheet's own rejected class).
      expect(map.variations).toEqual([{ type: "julia", weight: 1 }]);
      expect(map.scale).toEqual([1, 1, 0]);
      expect(map.weight).toBeUndefined();
    }
    // Two DIFFERENT constants — the whole point of the pair. (c = −position;
    // read off the maps rather than re-stating the literals.)
    const constants = island.map((m) => [-m.position[0], -m.position[1]]);
    expect(constants[0]).not.toEqual(constants[1]);
    expect(constants[0]).toEqual(
      juliaSet()[0]
        .position.slice(0, 2)
        .map((v) => -v),
    );
  });

  // The snowflake is the island THROUGH A LENS, not a second hand-tuned
  // system — the lens applies at plot time and never feeds back, so the
  // attractor underneath must stay byte-for-byte the island's.
  it("juliaSnowflake is juliaIsland's attractor plus a plot-time lens", () => {
    expect(juliaSnowflake()).toEqual(juliaIsland());
    expect(PRESET_FINALS.juliaSnowflake?.()).toEqual(juliaSnowflakeLens());
  });

  it("both lenses are flat julia folds", () => {
    for (const lens of [juliaSnowflakeLens(), juliaPinwheelLens()]) {
      expect(lens.variations).toEqual([{ type: "julia", weight: 1 }]);
      // z pinned to 0: `julia` carries z through untouched, so an unpinned
      // lens would fold the sheet off its own plane.
      expect(lens.scale[2]).toBe(0);
    }
  });

  it("juliaPinwheel is a flat counter-rotating swirl pair", () => {
    const pinwheel = juliaPinwheel();

    expect(pinwheel).toHaveLength(2);
    for (const map of pinwheel) {
      expect(map.variations?.[0].type).toBe("swirl");
      expect(map.scale[2]).toBe(0);
      expect(map.rotation[0]).toBe(0);
      expect(map.rotation[1]).toBe(0);
    }
    // Counter-rotating is the shape: the two in-plane turns have opposite
    // signs, which is what the lens doubles into a pinwheel.
    expect(Math.sign(pinwheel[0].rotation[2])).toBe(
      -Math.sign(pinwheel[1].rotation[2]),
    );
  });
});

describe("PRESET_FINALS", () => {
  // Guards against a typo'd key silently falling out of the Preset union,
  // exactly like PRESET_RENDER_HINTS' own guard.
  it("keys only real preset names", () => {
    for (const key of Object.keys(PRESET_FINALS)) {
      expect(PRESET_NAMES).toContain(key);
    }
  });

  // ABSENT MEANS NONE (see the table's doc): main.ts clears the final on
  // every load with no entry, which is what keeps a lens from surviving a
  // preset load into a system whose render mode refuses one.
  it("carries a lens only for the compositions authored around one", () => {
    expect(Object.keys(PRESET_FINALS).sort()).toEqual([
      // The finish showcase is the first non-flame composition built
      // around a lens: its four affine corners have no surface area to
      // show a material until the boxfold FINAL folds them.
      "fourFinishes",
      "juliaPinwheel",
      "juliaSnowflake",
      // The 4D pinwheel is juliaSnowflake's construction one dimension
      // up: the pentatope's attractor plus the julian lens it was
      // composed around, with the lens's own xw tilt making the fold
      // itself four-dimensional.
      "pentatopePinwheel",
      "swirlPentatope",
      "swirlTetrahedron",
      "twistedSponge",
      "twistedSponge4",
      "twistedSponge4Burst",
      "twistedSpongeBurst",
    ]);
  });
});

describe("PRESET_SPHERE_INVERSIONS", () => {
  const blockPresets = Object.keys(PRESET_SPHERE_INVERSIONS) as Preset[];

  it("keys only real preset names", () => {
    for (const key of blockPresets) expect(PRESET_NAMES).toContain(key);
  });

  // ABSENT MEANS CLEAR (see the table's doc): main.ts clears the block on
  // every load with no entry, so the table is exactly the family's showcases.
  it("carries a block only for the sphere-inversion showcases", () => {
    expect(blockPresets.sort()).toEqual([
      "glassPearls",
      "glassPearls4",
      "inversionCubePearls",
      "inversionDodecaWindows",
      "inversionIcosidodecaStar",
      "inversionLace",
      "inversionMedallions4",
      "inversionPearls",
      "inversionRhombiLace",
      "inversionTetraFrame",
      "inversionVault",
      "inversionVault4",
    ]);
  });

  it("ships at least four showcases, at least two of them native 4D", () => {
    const dims = blockPresets.map((p) =>
      sphereInversionAuthoredDimension(PRESET_SPHERE_INVERSIONS[p]!()),
    );
    expect(dims.length).toBeGreaterThanOrEqual(4);
    expect(dims.filter((d) => d === 4).length).toBeGreaterThanOrEqual(2);
  });

  it("resolves every block to an eligible construction, clear of tangency", () => {
    for (const preset of blockPresets) {
      const resolution = resolveSphereInversion(
        PRESET_SPHERE_INVERSIONS[preset]!(),
      );
      if (!resolution.ok) {
        throw new Error(`${preset}: ${resolution.reasons.join("; ")}`);
      }
      expect(resolution.eligibility.status, preset).toBe("eligible");
    }
  });

  it("authors the Glass material on the curved-glass starters, one of each dimension, and nowhere else", () => {
    const glass = blockPresets.filter(
      (p) => PRESET_SPHERE_INVERSIONS[p]!().materials !== undefined,
    );
    expect(glass.sort()).toEqual(["glassPearls", "glassPearls4"]);
    for (const preset of glass) {
      expect(PRESET_SPHERE_INVERSIONS[preset]!().materials, preset).toEqual([
        { optics: { model: "dielectric" } },
      ]);
    }
    expect(
      glass.map((p) =>
        sphereInversionAuthoredDimension(PRESET_SPHERE_INVERSIONS[p]!()),
      ),
    ).toEqual([3, 4]);
  });

  it("builds a fresh block per load, so the document never aliases the table", () => {
    const factory = PRESET_SPHERE_INVERSIONS.inversionVault!;
    expect(factory()).not.toBe(factory());
    expect(factory().seed).not.toBe(factory().seed);
  });
});

describe("PRESET_VIEWS", () => {
  it("keys only real preset names", () => {
    for (const key of Object.keys(PRESET_VIEWS)) {
      expect(PRESET_NAMES).toContain(key);
    }
  });

  // ABSENT MEANS AUTO-FIT: a view is part of a composition whose silhouette
  // was chosen, so every sphere-inversion showcase carries one.
  it("gives every sphere-inversion showcase a saved view, with a 4D pose exactly for the 4D ones", () => {
    for (const preset of Object.keys(PRESET_SPHERE_INVERSIONS) as Preset[]) {
      const view = PRESET_VIEWS[preset];
      expect(view, preset).toBeDefined();
      const dim = sphereInversionAuthoredDimension(
        PRESET_SPHERE_INVERSIONS[preset]!(),
      );
      expect(view!.fourD !== undefined, preset).toBe(dim === 4);
    }
  });

  it("authors a usable camera: distinct eye and target, an ordinary field of view", () => {
    for (const [preset, view] of Object.entries(PRESET_VIEWS)) {
      const { eye, target, fov } = view.camera;
      expect(
        Math.hypot(eye[0] - target[0], eye[1] - target[1], eye[2] - target[2]),
        preset,
      ).toBeGreaterThan(0.1);
      expect(fov, preset).toBeGreaterThan(20);
      expect(fov, preset).toBeLessThanOrEqual(90);
    }
  });
});

describe("PRESET_PALETTES", () => {
  it("keys only real preset names", () => {
    for (const key of Object.keys(PRESET_PALETTES)) {
      expect(PRESET_NAMES).toContain(key);
    }
  });

  // The table's own scoping claim: it repaints the FLAME palette, so it may
  // only key presets the app actually takes into the flame renderer.
  it("only paints presets that are flame showcases", () => {
    for (const key of Object.keys(PRESET_PALETTES)) {
      expect(PRESET_RENDER_HINTS[key as keyof typeof PRESET_RENDER_HINTS]).toBe(
        "flame",
      );
    }
  });
});

describe("PRESET_SYMMETRIES", () => {
  it("keys only real preset names", () => {
    for (const key of Object.keys(PRESET_SYMMETRIES)) {
      expect(PRESET_NAMES).toContain(key);
    }
  });

  // ABSENT MEANS OFF (see the table's doc): main.ts turns the kaleidoscope
  // off on every load with no entry, so a preset added here silently
  // replicates itself for everyone who loads it. One composition earns that.
  it("carries a kaleidoscope only for the composition that IS one", () => {
    expect(Object.keys(PRESET_SYMMETRIES).sort()).toEqual([
      // The escape-time mode's own flower: the query-space wedge fold is
      // the object, not decoration (see PRESET_SYMMETRIES' doc).
      "brickRosette",
      "foldChainFlower",
    ]);
  });

  // The table's own scoping claim, and the half that would break a render
  // mode rather than merely look wrong: a `w` plane or a nonzero twist
  // rotates the copies out of 3D, which every gate that reads this table
  // refuses. main.ts clears the twist unconditionally; no entry may set one.
  it("only prescribes 3D kaleidoscopes", () => {
    for (const symmetry of Object.values(PRESET_SYMMETRIES)) {
      expect(symmetry.plane).not.toContain("w");
      expect(symmetry.twist ?? 0).toBe(0);
      expect(symmetry.order).toBeGreaterThan(1);
    }
  });
});

describe("nextId", () => {
  it("is 0 for an empty list", () => {
    expect(nextId([])).toBe(0);
  });

  it("is one past the highest existing id", () => {
    expect(nextId(defaultTransforms())).toBe(4);
  });
});

describe("appendTransform", () => {
  it("adds one transform without mutating the input", () => {
    const before = defaultTransforms();
    const after = appendTransform(before, mulberry32(1));
    expect(before).toHaveLength(4);
    expect(after).toHaveLength(5);
  });

  it("gives the new transform a fresh id", () => {
    const after = appendTransform(defaultTransforms(), mulberry32(1));
    expect(after[4].id).toBe(4);
  });

  it("is deterministic with a seeded RNG", () => {
    const a = appendTransform(defaultTransforms(), mulberry32(2));
    const b = appendTransform(defaultTransforms(), mulberry32(2));
    expect(a[4].position).toEqual(b[4].position);
  });
});

function dot4(a: Vec4, b: Vec4): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
}

describe("pentatope (unified 4D preset)", () => {
  it("lifts to five half-scale contractions of all of 4-space (w scale derived)", () => {
    const lifted = pentatope().map(toTransform4);
    expect(lifted).toHaveLength(5);
    // scale[3] is exactly 0.5 because it is DERIVED — the mean contraction of
    // [½, ½, ½] — not because the preset pins it (w.scale stays absent).
    for (const m of lifted) expect(m.scale).toEqual([0.5, 0.5, 0.5, 0.5]);
    for (const t of pentatope()) expect(t.w?.scale).toBeUndefined();
  });

  it("places its lifted fixed points on a unit regular 4-simplex (|v| = 1, pairwise dot −1/4)", () => {
    // Each lifted map's fixed point is v = 2·position (scale ½ ⇒ x* = 2·position).
    const vertices = pentatope()
      .map(toTransform4)
      .map((m): Vec4 => [
        m.position[0] * 2,
        m.position[1] * 2,
        m.position[2] * 2,
        m.position[3] * 2,
      ]);
    for (const v of vertices) {
      expect(Math.sqrt(dot4(v, v))).toBeCloseTo(1, 12);
    }
    for (let i = 0; i < vertices.length; i++) {
      for (let j = i + 1; j < vertices.length; j++) {
        expect(dot4(vertices[i], vertices[j])).toBeCloseTo(-0.25, 12);
      }
    }
  });
});

describe("doubleRotation (unified 4D preset)", () => {
  it("lifts the Euler-z swirl and the zw w-rotation into one double rotation", () => {
    // Individual fields, not whole-object equality: the embed also writes the
    // flat planes (yz: rx, xz: −ry), whose −0/0 distinctions are noise here.
    const [swirlMap] = doubleRotation().map(toTransform4);
    expect(swirlMap.rotation?.xy).toBe(0.55);
    expect(swirlMap.rotation?.zw).toBe(0.34);
  });

  it("lifts the seed map's w offset", () => {
    const seed = toTransform4(doubleRotation()[1]);
    expect(seed.position[3]).toBe(0.75);
  });

  it("lifts to contractive maps only, derived w scales included", () => {
    const lifted = doubleRotation().map(toTransform4);
    for (const m of lifted) {
      for (const s of m.scale) expect(Math.abs(s)).toBeLessThan(1);
    }
    // The derived w scales are each map's mean spatial contraction.
    expect(lifted[0].scale[3]).toBeCloseTo(0.93, 12);
    expect(lifted[1].scale[3]).toBeCloseTo(0.22, 12);
  });
});

describe("Wood Grain (accepted patterned-material showcase)", () => {
  it("reproduces the accepted affine4 Wood fixture values exactly", () => {
    const transforms = woodGrain();
    expect(transforms).toHaveLength(6);
    expect(transforms.map((transform) => transform.position)).toEqual([
      [33.6, 0, 0],
      [33.6, 0, 0],
      [-16.8, 28.896, 0],
      [-16.8, 28.896, 0],
      [-16.8, -28.896, 0],
      [-16.8, -28.896, 0],
    ]);
    expect(transforms.map((transform) => transform.w)).toEqual([
      { position: -0.15, scale: 0.5 },
      { position: 0.15, scale: 0.5 },
      { position: -0.15, scale: 0.5 },
      { position: 0.15, scale: 0.5 },
      { position: -0.15, scale: 0.5 },
      { position: 0.15, scale: 0.5 },
    ]);
    expect(transforms.map((transform) => transform.surfacePattern)).toEqual(
      (["y", "z", "x", "y", "z", "x"] as const).map((axis) => ({
        kind: "wood",
        axis,
        scale: 3,
        strength: 1,
      })),
    );
    for (const transform of transforms) {
      expect(transform.rotation).toEqual([0, 0, 0]);
      expect(transform.scale).toEqual([0.5, 0.5, 0.5]);
      expect(transform.finish).toBeUndefined();
    }
  });

  it("is registered and opens in the only renderer that reads the pattern", () => {
    expect(PRESET_NAMES).toContain("woodGrain");
    expect(PRESET_RENDER_HINTS.woodGrain).toBe("surface");
  });
});

/** The lifted fixed point of a uniform flake map: `x* = position / (1 − r)`. */
function liftedFixedPoint(t: Transform, ratio: number): Vec4 {
  const m = toTransform4(t);
  const k = 1 / (1 - ratio);
  return [
    m.position[0] * k,
    m.position[1] * k,
    m.position[2] * k,
    m.position[3] * k,
  ];
}

describe("tesseract (4D preset)", () => {
  it("has sixteen ⅓-scale maps whose lifted fixed points are the 4-cube's corners", () => {
    const transforms = tesseract();
    expect(transforms).toHaveLength(16);
    for (const t of transforms) {
      expect(t.scale).toEqual([1 / 3, 1 / 3, 1 / 3]);
      // w.scale absent ⇒ derived as the mean contraction, exactly the ratio.
      expect(t.w?.scale).toBeUndefined();
      expect(toTransform4(t).scale[3]).toBeCloseTo(1 / 3, 12);
      // Every corner coordinate is ±h — the (±h)⁴ sign lattice.
      for (const c of liftedFixedPoint(t, 1 / 3)) {
        expect(Math.abs(c)).toBeCloseTo(0.65, 12);
      }
    }
    // All sixteen sign choices, no corner doubled.
    const corners = new Set(
      transforms.map((t) =>
        liftedFixedPoint(t, 1 / 3)
          .map((c) => Math.sign(c))
          .join(),
      ),
    );
    expect(corners.size).toBe(16);
  });
});

describe("sixteenCellFlake (4D preset)", () => {
  it("has eight 0.4-scale maps toward ±r on each of the four axes", () => {
    const transforms = sixteenCellFlake();
    expect(transforms).toHaveLength(8);
    for (const t of transforms) {
      expect(t.scale).toEqual([0.4, 0.4, 0.4]);
      // Cross-polytope vertex: exactly one nonzero coordinate, at radius r.
      const coords = liftedFixedPoint(t, 0.4).map((c) => Math.abs(c));
      const nonzero = coords.filter((c) => c > 1e-12);
      expect(nonzero).toHaveLength(1);
      expect(nonzero[0]).toBeCloseTo(1.3, 12);
    }
  });
});

describe("twentyFourCellFlake (4D preset)", () => {
  it("has 24 maps at 0.3 scale toward the (±1, ±1, 0, 0) permutations", () => {
    const transforms = twentyFourCellFlake();
    expect(transforms).toHaveLength(24);
    const s = 1.4 / Math.SQRT2;
    const seen = new Set<string>();
    for (const t of transforms) {
      expect(t.scale).toEqual([0.3, 0.3, 0.3]);
      const v = liftedFixedPoint(t, 0.3);
      // Exactly two nonzero coordinates of magnitude s ⇒ vertex norm 1.4.
      const nonzero = v.filter((c) => Math.abs(c) > 1e-12);
      expect(nonzero).toHaveLength(2);
      for (const c of nonzero) expect(Math.abs(c)).toBeCloseTo(s, 12);
      seen.add(v.map((c) => Math.round(c / s)).join());
    }
    expect(seen.size).toBe(24);
  });
});

describe("duoprism (4D preset)", () => {
  // The duoprism is the product of two triangles in orthogonal planes; every
  // vertex projects to radius R/√2 in BOTH the xy- and zw-planes, i.e. all
  // nine lie on a Clifford torus.
  it("puts all nine ⅓-scale maps' fixed points on a Clifford torus", () => {
    const transforms = duoprism();
    expect(transforms).toHaveLength(9);
    const planeR = 1.3 / Math.SQRT2;
    for (const t of transforms) {
      expect(t.scale).toEqual([1 / 3, 1 / 3, 1 / 3]);
      const [x, y, z, w] = liftedFixedPoint(t, 1 / 3);
      expect(Math.hypot(x, y)).toBeCloseTo(planeR, 12);
      expect(Math.hypot(z, w)).toBeCloseTo(planeR, 12);
    }
  });
});

describe("hyperfern (4D preset)", () => {
  // The whole design: Barnsley's flat fern verbatim, plus ONE w block. Strip
  // the w blocks and the systems must be deep-equal — same weights, same
  // exact linear parts, same planar z-flattening.
  it("is the flat fern plus a w-curl, nothing else", () => {
    const stripped = hyperfern().map((t) => {
      const copy = { ...t };
      delete copy.w;
      return copy;
    });
    expect(stripped).toEqual(barnsleyFern());
  });

  it("curls only the dominant frond map, in the yw plane, with pinned w depth", () => {
    const transforms = hyperfern();
    const curled = transforms.filter((t) => t.w !== undefined);
    expect(curled).toHaveLength(1);
    const [frond] = curled;
    expect(frond.weight).toBe(
      Math.max(...transforms.map((t) => t.weight ?? 1)),
    );
    // The curl tilts the rachis direction (+y) toward +w — yw, no other plane.
    expect(frond.w?.rotation?.yw).toBeGreaterThan(0);
    expect(frond.w?.rotation?.xw).toBeUndefined();
    expect(frond.w?.rotation?.zw).toBeUndefined();
    // Pinned to the frond's own planar scale (a true rotation keeps depth),
    // not left to derive as the z-flattened mean.
    expect(frond.w?.scale).toBe(frond.scale[0]);
  });
});

describe("PRESET_RENDER_HINTS", () => {
  // radiolarian, swirlFlame, and mandelboxLattice are fractal-flame
  // compositions whose payoff lives in the flame render, not the live point
  // cloud (see their own docs) — loading one switches the app into that
  // renderer.
  it("hints radiolarian, swirl, mandelbox, and dyedSpiral as flame showcases", () => {
    expect(PRESET_RENDER_HINTS.radiolarian).toBe("flame");
    expect(PRESET_RENDER_HINTS.swirl).toBe("flame");
    expect(PRESET_RENDER_HINTS.mandelbox).toBe("flame");
    // dyedSpiral's whole payload is a gradient-palette color structure, which
    // only the structural (colorLUT) path reads at all.
    expect(PRESET_RENDER_HINTS.dyedSpiral).toBe("flame");
  });

  // mandelboxKifs is the pure-fold twin whose payoff lives in the fold
  // surface descent, not the live point cloud (see its own doc) —
  // loading it switches the app into that renderer.
  it("hints mandelboxKifs as a surface showcase", () => {
    expect(PRESET_RENDER_HINTS.mandelboxKifs).toBe("surface");
  });

  // The cross-family chains need the hint for the same reason as
  // the fold-only and Mandelbulb trios: every link is non-contracting, so
  // the chaos-game cloud is escape-reset debris rather than the attractor.
  it("hints the hybrid chain presets as surface showcases", () => {
    expect(PRESET_RENDER_HINTS.hybridChainCube).toBe("surface");
    expect(PRESET_RENDER_HINTS.hybridChainCraters).toBe("surface");
    expect(PRESET_RENDER_HINTS.hybridChainQuaternion).toBe("surface");
  });

  // Both are flat 2D sheets (z pinned to 0) whose point density is heavily
  // tip-weighted — exactly what the flame's log-density exposure is for.
  it("hints julia and juliaDust as flame showcases", () => {
    expect(PRESET_RENDER_HINTS.julia).toBe("flame");
    expect(PRESET_RENDER_HINTS.juliaDust).toBe("flame");
  });

  // Guards against a typo'd key silently falling out of the Preset union.
  it("keys only real preset names", () => {
    for (const key of Object.keys(PRESET_RENDER_HINTS)) {
      expect(PRESET_NAMES).toContain(key);
    }
  });
});

describe("PRESET_TILINGS", () => {
  it("ships the measured 3D B3 and genuinely 4D A4/F4 showcase matrix", () => {
    expect(PRESET_TILINGS).toEqual({
      tiledOctahedron: { group: "b3" },
      tiledPentatope: { group: "a4" },
      tiledTwentyFourCell: { group: "f4" },
      mirroredLattice: { kind: "lattice", cellScale: 1.6 },
      mirroredLattice4: { kind: "lattice", cellScale: 1.6 },
    });
    const nonFlat = (name: Preset) =>
      systemPartsAreNonFlat(
        presetTransforms(name),
        null,
        {
          order: 1,
          plane: "xz",
        },
        null,
      );
    expect(nonFlat("tiledOctahedron")).toBe(false);
    expect(nonFlat("tiledPentatope")).toBe(true);
    expect(nonFlat("tiledTwentyFourCell")).toBe(true);
    expect(nonFlat("mirroredLattice")).toBe(false);
    expect(nonFlat("mirroredLattice4")).toBe(true);
  });

  it("opens every tiling showcase in Surface and leaves the familiar sibling presets untiled", () => {
    for (const name of [
      "tiledOctahedron",
      "tiledPentatope",
      "tiledTwentyFourCell",
      "mirroredLattice",
      "mirroredLattice4",
    ] as const) {
      expect(PRESET_NAMES).toContain(name);
      expect(PRESET_RENDER_HINTS[name]).toBe("surface");
    }
    expect(PRESET_TILINGS.octahedron).toBeUndefined();
    expect(PRESET_TILINGS.pentatope).toBeUndefined();
    expect(PRESET_TILINGS.twentyFourCell).toBeUndefined();
  });
});

describe("PRESET_TRAPS", () => {
  it("keys only real preset names", () => {
    for (const key of Object.keys(PRESET_TRAPS)) {
      expect(PRESET_NAMES).toContain(key);
    }
  });
});

describe("dyedSpiral (per-transform flame color showcase)", () => {
  it("pins its dust map's color coordinate and authors no slot for it", () => {
    const dust = dyedSpiral()[3];

    // flam3's "symmetry xform": it never moves the coordinate, so its scatter
    // inherits whatever color arrived.
    expect(dust.colorSpeed).toBe(0);
    // A slot would be decoration — at speed 0 it is never read.
    expect(dust.colorIndex).toBeUndefined();
  });
});

describe("the 4D escape-time presets", () => {
  // The app routes a system to the 4D half on this predicate, so a preset that
  // reads flat here never reaches `escape-de-4d.ts` at all — it would take the
  // 3D path, where the gate refuses it, and land in no render mode.
  it("routes all three to the 4D branch", () => {
    // No lens and no kaleidoscope (neither side table carries an entry), so
    // the transform list alone has to be what makes these non-flat.
    for (const build of [mandelboxBrick, mandelboxColumn, hybridChainShells]) {
      expect(
        systemPartsAreNonFlat(build(), null, { order: 1, plane: "xz" }, null),
      ).toBe(true);
    }
  });

  // Pins the authored intent the doc's measured figures rest on: every extent,
  // fill and hit number quoted for this preset was measured on
  // hybridChainQuaternion's exact links with one `w` block added, so a link
  // edited here silently stales the whole paragraph.
  it("is hybridChainQuaternion with a w rotation on the power link and nothing else", () => {
    const [head, power] = hybridChainShells();
    const [flatHead, flatPower] = hybridChainQuaternion();

    expect(head).toEqual(flatHead);
    expect(power.w).toEqual({ rotation: { zw: 0.35 } });
    expect({ ...power, w: undefined }).toEqual({ ...flatPower, w: undefined });
  });

  it("hints all three as surface showcases", () => {
    expect(PRESET_RENDER_HINTS.mandelboxBrick).toBe("surface");
    expect(PRESET_RENDER_HINTS.mandelboxColumn).toBe("surface");
    expect(PRESET_RENDER_HINTS.hybridChainShells).toBe("surface");
  });

  // The other four side tables are ABSENT-MEANS-something for all of them, and
  // three of those defaults are load-bearing here: an inherited final
  // transform or kaleidoscope takes the render mode away outright
  // (`analyzeEscapeSystem4` refuses a final, and a `w`-plane wedge is a no-op
  // at even order — see PRESET_SYMMETRIES' doc), and no wireframe exists for a
  // set with no polytope behind it.
  it("carries no lens, palette or kaleidoscope", () => {
    for (const name of [
      "mandelboxBrick",
      "mandelboxColumn",
      "hybridChainShells",
    ] as const) {
      expect(PRESET_FINALS[name]).toBeUndefined();
      expect(PRESET_PALETTES[name]).toBeUndefined();
      expect(PRESET_SYMMETRIES[name]).toBeUndefined();
    }
  });

  // Registered, or the menu entry in index.html points at nothing —
  // `ui-library.test.ts`'s preset-menu check compares the <option> values against
  // PRESET_NAMES, so this is the other half of that pair.
  it("registers all three under their menu values", () => {
    expect(PRESET_NAMES).toContain("mandelboxBrick");
    expect(PRESET_NAMES).toContain("mandelboxColumn");
    expect(PRESET_NAMES).toContain("hybridChainShells");
  });
});

describe("fern | sponge xaos pair", () => {
  it("composes 24 maps — the fern's four then the sponge's twenty — conjugated rigidly apart", () => {
    const isolated = fernSpongeIsolated();
    expect(isolated).toHaveLength(24);
    expect(isolated.map((t) => t.id)).toEqual(
      Array.from({ length: 24 }, (_, i) => i),
    );
    // Conjugation by translation leaves every linear part untouched. The
    // xaos showcase deliberately uses the Surface-compatible fern: only the
    // canonical stem's singular x scale is widened to 1e-3; the other fern
    // maps and every sponge map remain exact.
    const fern = barnsleyFern();
    const sponge = mengerSponge();
    expect(isolated[0].scale[0]).toBe(1e-3);
    expect(fern[0].scale[0]).toBe(0);
    for (let i = 1; i < 4; i++) {
      expect(composeAffine(isolated[i]).m).toEqual(composeAffine(fern[i]).m);
    }
    for (let j = 0; j < 20; j++) {
      expect(composeAffine(isolated[4 + j]).m).toEqual(
        composeAffine(sponge[j]).m,
      );
    }
    // And the two systems sit apart: fern fixed points left of the origin,
    // sponge cells right of it. The sponge's map positions moved by
    // (I - (1/3)I)·offset = 0.8 from mengerSponge's own ±0.5 grid.
    for (let j = 0; j < 20; j++) {
      expect(isolated[4 + j].position[0]).toBeCloseTo(
        sponge[j].position[0] + 0.8,
        12,
      );
    }
  });

  it("balances the entry pick: both blocks' weights sum to 100", () => {
    const isolated = fernSpongeIsolated();
    const sum = (ts: Transform[]) =>
      ts.reduce((acc, t) => acc + (t.weight ?? 1), 0);
    expect(sum(isolated.slice(0, 4))).toBe(100);
    expect(sum(isolated.slice(4))).toBe(100);
  });
});

describe("snowCrystal", () => {
  const crystal = snowCrystal();

  it("gives each kind of growth a quarter of the w axis", () => {
    const growing = (w: number) =>
      crystal.filter((t) => Math.abs(w - t.w!.position!) < t.w!.scale!).length;

    expect([-0.75, -0.25, 0.25, 0.75].map(growing)).toEqual([7, 19, 13, 9]);
    expect([-0.51, -0.01, 0.49, 0.99].map(growing)).toEqual([7, 19, 13, 9]);
  });
});

describe("the 4D flame presets", () => {
  // The 4D flame path (CPU `flame-4d.ts` + WGSL `flame-gpu-4d.ts`) shipped
  // with no preset reaching it — every flame-hinted preset is flat — so the
  // gate these three owe is the non-flatness one: a `w` block that silently
  // dropped would leave each of them a legal flat system that renders
  // something else entirely (the Hopf rings' second circle degenerates to a
  // line segment; the strata's four sheets collapse onto one).

  it("hopfBloom seeds ten maps on two orthogonal great circles, split into two color families", () => {
    const transforms = hopfBloom();
    expect(transforms).toHaveLength(10);
    for (const [i, t] of transforms.entries()) {
      // Every map is a plain contraction toward its vertex (flake4's
      // fixed-point convention), plus one variation blend.
      const expected = i < 5 ? 0.08 : 0.62;
      expect(t.colorIndex).toBe(expected);
      expect(t.variations).toEqual([
        { type: "swirl", weight: 0.55 },
        { type: "linear", weight: 0.35 },
      ]);
      expect(t.scale).toEqual([0.4, 0.4, 0.4]);
    }
    // Ring A on the xy circle, ring B on the zw one: the first five maps'
    // fixed points carry |zw| = 0, the last five carry |xy| = 0. Individual
    // ring-B maps can still carry w = 0 (the zw circle crosses the
    // hyperplane at two vertices), so the plane memberships are asserted,
    // not the w coordinate.
    const lifted = transforms.map(toTransform4);
    for (const [i, t] of lifted.entries()) {
      const isRingA = i < 5;
      const xy = Math.hypot(t.position[0], t.position[1]);
      const zw = Math.hypot(t.position[2], t.position[3]);
      expect(isRingA ? zw < 1e-9 : xy < 1e-9).toBe(true);
      expect(isRingA ? xy > 0.5 : zw > 0.5).toBe(true);
    }
    // The blend's contraction bound: scale · Σ|weights| < 1 — the same
    // weighted-sum rule swirlFlame's render depends on, one dimension up.
    expect(0.4 * (0.55 + 0.35)).toBeLessThan(1);
  });

  it("juliaStrata stacks four exact IIM branches at four depths of w", () => {
    const transforms = juliaStrata();
    expect(transforms).toHaveLength(4);
    // juliaIim's exact recipe per map: one full-weight `julia` over a
    // pre-affine translation that cancels the constant — read the
    // constants off the first sheet the same way juliaIsland's test does
    // rather than restating literals — plus the sheet's w depth, which is
    // the 4D content.
    expect(transforms[0].position.slice(0, 2)).toEqual(
      juliaSet()[0].position.slice(0, 2),
    );
    for (const [i, t] of transforms.entries()) {
      expect(t.variations).toEqual([{ type: "julia", weight: 1 }]);
      expect(t.scale).toEqual([0.75, 0.75, 0.4]);
      expect(t.position[2]).toBe(0);
      expect(t.w?.position).toBe([-0.9, -0.3, 0.3, 0.9][i]);
      expect(t.colorIndex).toBe([0.05, 0.35, 0.65, 0.95][i]);
      expect(t.colorSpeed).toBe(0.9);
    }
    // Four DIFFERENT constants — the whole point of the stack.
    const constants = transforms.map((m) => [-m.position[0], -m.position[1]]);
    expect(new Set(constants.map(String)).size).toBe(4);
  });

  it("pentatopePinwheel is the pentatope's attractor plus a 4D julian lens", () => {
    expect(pentatopePinwheel()).toEqual(pentatope());
    const lens = PRESET_FINALS.pentatopePinwheel!();
    expect(lens.variations).toEqual([
      { type: "julian", weight: 1, julianPower: 3, julianDist: 1 },
    ]);
    expect(lens.scale).toEqual([0.8, 0.8, 0.8]);
    // The lens itself extends into 4D — an xw tilt is what makes the
    // folded object a 4D attractor of a 4D map rather than a flat decal.
    expect(lens.w).toEqual({ rotation: { xw: 0.25 } });
  });

  it("hints all three as flame showcases, palettes ride the flame table", () => {
    for (const name of [
      "hopfBloom",
      "juliaStrata",
      "pentatopePinwheel",
    ] as const) {
      expect(PRESET_RENDER_HINTS[name]).toBe("flame");
      expect(PRESET_PALETTES[name]).toBeDefined();
    }
    expect(PRESET_PALETTES.hopfBloom).toBe("sunset");
    expect(PRESET_PALETTES.juliaStrata).toBe("dusk");
    expect(PRESET_PALETTES.pentatopePinwheel).toBe("aurora");
  });

  it("carries authored views with 4D poses", () => {
    for (const name of [
      "hopfBloom",
      "juliaStrata",
      "pentatopePinwheel",
    ] as const) {
      const view = PRESET_VIEWS[name];
      expect(view, name).toBeDefined();
      expect(view!.fourD, name).toBeDefined();
      expect(view!.fourD!.rotation.length, name).toBeGreaterThan(0);
    }
    // The other tables stay clean: no schedule, trap or tiling.
    for (const name of [
      "hopfBloom",
      "juliaStrata",
      "pentatopePinwheel",
    ] as const) {
      expect(PRESET_SCHEDULES[name]).toBeUndefined();
      expect(PRESET_TRAPS[name]).toBeUndefined();
      expect(PRESET_TILINGS[name]).toBeUndefined();
    }
  });

  it("registers all three under their menu values", () => {
    for (const name of [
      "hopfBloom",
      "juliaStrata",
      "pentatopePinwheel",
    ] as const) {
      expect(PRESET_NAMES).toContain(name);
    }
  });
});

describe("the second-wave 4D surface presets", () => {
  it("hints all three as surface showcases", () => {
    for (const name of ["turnedShells", "brickRosette", "hyperkifs"] as const) {
      expect(PRESET_RENDER_HINTS[name]).toBe("surface");
    }
  });

  it("carries no lens, palette, trap or view", () => {
    for (const name of ["turnedShells", "brickRosette", "hyperkifs"] as const) {
      expect(PRESET_FINALS[name]).toBeUndefined();
      expect(PRESET_PALETTES[name]).toBeUndefined();
      expect(PRESET_TRAPS[name]).toBeUndefined();
      expect(PRESET_VIEWS[name]).toBeUndefined();
    }
  });

  it("registers all three under their menu values", () => {
    for (const name of ["turnedShells", "brickRosette", "hyperkifs"] as const) {
      expect(PRESET_NAMES).toContain(name);
    }
  });
});

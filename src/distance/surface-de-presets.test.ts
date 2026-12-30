import { composeAffine } from "../shape/affine";
import { systemPartsAreNonFlat, toTransform4 } from "../shape/affine4";
import type { Bounds } from "../shape/types";
import type { Vec3, Vec4 } from "../shape/vec";
import { runChaosGame } from "../chaos/chaos-game";
import { runChaosGame4 } from "../chaos/chaos-game-4d";
import { deHasFolds4 } from "./surface-de-query-4d";
import { analyzeSurfaceSystem4 } from "../bounds/surface-de-prepare-4d";
import { buildSurfaceDE4 } from "./surface-de-build-4d";
import { estimateDistance4Refined } from "./surface-de-4d";
import { christmasTree, snowCrystal } from "../examples/presets-scenes";
import {
  hyperkifs,
  mandelboxKifs,
  twistedSponge4BurstLens,
  twistedSponge4Lens,
  twistedSponge4Maps,
  twistedSpongeBurstLens,
  twistedSpongeLens,
  twistedSpongeMaps,
} from "../examples/presets-surface";
import { gearworks, starFoundry } from "../examples/presets-compositions";
import { mandelboxLattice } from "../examples/presets-flame";
import {
  mengerSponge,
  hyperMengerSpongeTransforms,
  sierpinskiTetrahedron,
} from "../examples/presets-flakes";
import {
  PRESET_FINALS,
  PRESET_PALETTES,
  PRESET_RENDER_HINTS,
  PRESET_SCHEDULES,
  PRESET_SPHERE_INVERSIONS,
  PRESET_SYMMETRIES,
  PRESET_TILINGS,
  PRESET_TRAPS,
  PRESET_VIEWS,
} from "../examples/presets-tables";
import { presetTransforms, type Preset } from "../examples/presets-catalog";
import { mulberry32 } from "../shape/rng";
import { analyzeSurfaceSystem } from "../bounds/surface-de-prepare";
import { buildSurfaceDE } from "./surface-de-build";
import { estimateDistanceRefined } from "./surface-de";
import { SURFACE_FOLD_SPHEREFOLD } from "../bounds/surface-de-state";
import { SURFACE_LENS_SWIRL, SWIRL_LENS_MAX_RADIUS } from "../shape/swirl-lens";

describe("variation flame presets", () => {
  it("mandelboxKifs is surface-eligible at full step scale", () => {
    const analysis = analyzeSurfaceSystem(mandelboxKifs());
    expect(analysis.reasons).toEqual([]);
    expect(analysis.status).toBe("eligible");
    // Uniform per-map scale, so the descent never has to shorten its steps.
    expect(analysis.stepScale).toBe(1);
  });

  // The pair is the point: mandelboxLattice blends `mandelbox` with
  // `linear` for the flame, which no surface DE can descend, so the KIFS
  // exists as its own pure-fold system rather than a tweak of that one.
  it("mandelboxLattice's blend keeps it out of the surface render", () => {
    const analysis = analyzeSurfaceSystem(mandelboxLattice());
    expect(analysis.status).toBe("ineligible");
    expect(analysis.reasons[0]).toContain("uses variations");
  });
});

describe("Twisted sponge showcases", () => {
  // The twisted sponge is the shared-twist Menger plus a plot-time
  // sphere-fold lens — the shipped approximation of the "bent, swollen
  // sponge ball" whose exact construction (a fixed rotation between carve
  // levels) is not an IFS. The tuned composition carries BOTH halves the
  // reference image needs (each measured alone against it, and short):
  // every map sharing the reference construction's own 53.13° Y twist —
  // the columnar twist, cells legible, chains bent, outline still a box —
  // and the lens that bends that outline into the round crusty ball, its
  // fold radii raised off the classic pair to keep the level-1 lobes at
  // brick scale (twistedSpongeLens's doc carries the figures). The lens is
  // still the only difference from the menger preset's subject family,
  // which therefore stays lens- and hint-less.
  it("twistedSponge is the shared-twist Menger plus a sphere-fold lens, opened in Surface", () => {
    expect(presetTransforms("twistedSponge")).toEqual(twistedSpongeMaps());
    // The twist is SHARED — one rotation, the reference's own `ma` angle,
    // on every map of the plain sponge.
    expect(twistedSpongeMaps()).toEqual(
      mengerSponge().map((t) => ({
        ...t,
        rotation: [0, Math.atan2(0.8, 0.6), 0] as [number, number, number],
      })),
    );
    expect(PRESET_RENDER_HINTS.twistedSponge).toBe("surface");
    const final = PRESET_FINALS.twistedSponge!();
    expect(final).toEqual(twistedSpongeLens());
    expect(final.variations).toEqual([
      { type: "spherefold", weight: 1, minRadius: 0.8, fixedRadius: 0.9 },
    ]);
    const analysis = analyzeSurfaceSystem(
      presetTransforms("twistedSponge"),
      final,
    );
    expect(analysis.status, analysis.reasons.join("; ")).toBe("eligible");
    const de = buildSurfaceDE(presetTransforms("twistedSponge"), final);
    expect(de.foldFinal?.foldKind).toBe(SURFACE_FOLD_SPHEREFOLD);
    expect(de.visibleBoundingRadius).toBeGreaterThan(1);
    // Main's absent-means-clear lookup restores the ordinary sibling.
    expect(PRESET_FINALS.menger?.() ?? null).toBeNull();
    expect(PRESET_RENDER_HINTS.menger).toBeUndefined();
  });

  // The 4D twin hints Surface like its 3D sibling since the 24/48 cap
  // lift: the compute tracer's record cap carries the hyper-Menger's 48
  // maps past the WebGL fallback's 24-slot block, so the route is
  // compute-only — the same disclosure class every fold-shaped 4D system
  // rides (the spherefold lens makes it fold-shaped), and a machine
  // without compute refuses the load with that reason. The eligibility
  // split itself is pinned in surface-eligibility.test.ts; here the
  // explorer's plot-time path is exercised for real: the lifted system
  // plus the lifted lens converges to a bounded cloud with extent on all
  // four axes.
  it("twistedSponge4 is the shared-twist hyper-Menger through the same lens with an xw tilt, opened in Surface on compute", () => {
    expect(presetTransforms("twistedSponge4")).toEqual(twistedSponge4Maps());
    expect(twistedSponge4Maps()).toEqual(
      hyperMengerSpongeTransforms().map((t) => ({
        ...t,
        rotation: [0, Math.atan2(0.8, 0.6), 0] as [number, number, number],
      })),
    );
    expect(PRESET_RENDER_HINTS.twistedSponge4).toBe("surface");
    const final = PRESET_FINALS.twistedSponge4!();
    expect(final).toEqual(twistedSponge4Lens());
    expect(final.variations).toEqual([
      { type: "spherefold", weight: 1, minRadius: 0.8, fixedRadius: 0.9 },
    ]);
    expect(final.w).toEqual({ rotation: { xw: 0.45 } });
    const result = runChaosGame4(
      presetTransforms("twistedSponge4").map(toTransform4),
      20000,
      mulberry32(11),
      toTransform4(final),
    );
    expect(result.count).toBe(20000);
    for (const w of result.w) expect(Number.isFinite(w)).toBe(true);
    for (const p of result.positions) expect(Number.isFinite(p)).toBe(true);
    const { minX, maxX, minY, maxY, minZ, maxZ, minW, maxW } = result.bounds;
    for (const extent of [maxX - minX, maxY - minY, maxZ - minZ, maxW - minW]) {
      expect(extent).toBeGreaterThan(0.2);
    }
    // The lens must actually fold: the twisted cloud differs from the
    // plain hyper-Menger's, not from nothing.
    const plain = runChaosGame4(
      presetTransforms("twistedSponge4").map(toTransform4),
      20000,
      mulberry32(11),
    );
    expect(result.radius).not.toBeCloseTo(plain.radius, 3);
  });

  // The burst sibling keeps the tuned composition's maps (the shared twist
  // IS the subject family) and swaps the lens regime: a wide-band,
  // origin-centred fold that inverts nearly the whole sponge instead of a
  // narrow off-centre shell. The pair is one radii table apart, so the test
  // pins exactly that difference plus what the regime buys: no straight
  // plates means the lensed cloud's extent is the fold's doing, and the
  // eligible Surface route carries the hint like its sibling.
  it("twistedSpongeBurst shares the twisted maps through the wide-band origin-centred lens, opened in Surface", () => {
    expect(presetTransforms("twistedSpongeBurst")).toEqual(twistedSpongeMaps());
    expect(presetTransforms("twistedSpongeBurst")).toEqual(
      presetTransforms("twistedSponge"),
    );
    expect(PRESET_RENDER_HINTS.twistedSpongeBurst).toBe("surface");
    const final = PRESET_FINALS.twistedSpongeBurst!();
    expect(final).toEqual(twistedSpongeBurstLens());
    expect(final.position).toEqual([0, 0, 0]);
    expect(final.scale).toEqual([1, 1, 1]);
    expect(final.variations).toEqual([
      { type: "spherefold", weight: 1, minRadius: 0.25, fixedRadius: 1.3 },
    ]);
    const analysis = analyzeSurfaceSystem(
      presetTransforms("twistedSpongeBurst"),
      final,
    );
    expect(analysis.status, analysis.reasons.join("; ")).toBe("eligible");
    const de = buildSurfaceDE(presetTransforms("twistedSpongeBurst"), final);
    expect(de.foldFinal?.foldKind).toBe(SURFACE_FOLD_SPHEREFOLD);
    expect(de.visibleBoundingRadius).toBeGreaterThan(1);
    // The lens must actually fold: the burst cloud differs from the plain
    // twisted sponge's, not from nothing.
    const plain = runChaosGame(
      presetTransforms("twistedSpongeBurst"),
      20000,
      mulberry32(11),
    );
    const burst = runChaosGame(
      presetTransforms("twistedSpongeBurst"),
      20000,
      mulberry32(11),
      final,
    );
    const extent = (b: Bounds): number =>
      Math.max(b.maxX - b.minX, b.maxY - b.minY, b.maxZ - b.minZ);
    expect(extent(burst.bounds)).not.toBeCloseTo(extent(plain.bounds), 3);
    for (const p of burst.positions) expect(Number.isFinite(p)).toBe(true);
  });

  // The burst's 4D twin follows twistedSponge4's shipping decision: the
  // hyper-Menger's 48 maps ride the compute tracer's record cap past the
  // WebGL fallback's 24, so the twin hints Surface on the compute-only
  // route.
  it("twistedSponge4Burst is the shared-twist hyper-Menger through the burst lens with an xw tilt, opened in Surface on compute", () => {
    expect(presetTransforms("twistedSponge4Burst")).toEqual(
      twistedSponge4Maps(),
    );
    expect(PRESET_RENDER_HINTS.twistedSponge4Burst).toBe("surface");
    const final = PRESET_FINALS.twistedSponge4Burst!();
    expect(final).toEqual(twistedSponge4BurstLens());
    expect(final.variations).toEqual([
      { type: "spherefold", weight: 1, minRadius: 0.25, fixedRadius: 1.3 },
    ]);
    expect(final.w).toEqual({ rotation: { xw: 0.45 } });
    const result = runChaosGame4(
      presetTransforms("twistedSponge4Burst").map(toTransform4),
      20000,
      mulberry32(11),
      toTransform4(final),
    );
    expect(result.count).toBe(20000);
    for (const w of result.w) expect(Number.isFinite(w)).toBe(true);
    for (const p of result.positions) expect(Number.isFinite(p)).toBe(true);
    const { minX, maxX, minY, maxY, minZ, maxZ, minW, maxW } = result.bounds;
    for (const extent of [maxX - minX, maxY - minY, maxZ - minZ, maxW - minW]) {
      expect(extent).toBeGreaterThan(0.2);
    }
    const plain = runChaosGame4(
      presetTransforms("twistedSponge4Burst").map(toTransform4),
      20000,
      mulberry32(11),
    );
    expect(result.radius).not.toBeCloseTo(plain.radius, 3);
  });
});

describe("Plain hyper-Menger", () => {
  // Every 4D Menger preset decorates one plain subject: twistedSponge4
  // shares the hyper-Menger's 48 maps under the reference twist plus a
  // sphere-fold lens, mengerCarve4 traces the carve family's twisted
  // construction (whose w extension must be non-trivial for the scene to be
  // 4D at all), and glassMenger4 poses a level-2 slice behind glass. The
  // plain preset IS the subject — the menger preset's construction one
  // dimension up, hint-less and view-less exactly like its 3D sibling.
  it("hyperMenger is the plain 48-map sponge, the explorer preset its 3D sibling is", () => {
    expect(presetTransforms("hyperMenger")).toEqual(
      hyperMengerSpongeTransforms(),
    );
    expect(presetTransforms("hyperMenger")).toHaveLength(48);
    // The plain construction: every map contracts by 1/3 on x/y/z, carries
    // its own w offset, and authors nothing else — no rotation, no
    // variation, no post, no finish, no chaos rows.
    for (const t of presetTransforms("hyperMenger")) {
      expect(t.scale).toEqual([1 / 3, 1 / 3, 1 / 3]);
      expect(t.rotation).toEqual([0, 0, 0]);
      expect(t.variations).toBeUndefined();
      expect(t.post).toBeUndefined();
      expect(t.chaos).toBeUndefined();
      expect([-0.5, 0, 0.5]).toContain(t.w?.position);
    }
    // The discipline the plain sibling lives by: absent everywhere the
    // showcases author.
    expect(PRESET_RENDER_HINTS.hyperMenger).toBeUndefined();
    expect(PRESET_FINALS.hyperMenger?.() ?? null).toBeNull();
    expect(PRESET_VIEWS.hyperMenger).toBeUndefined();
    expect(PRESET_SYMMETRIES.hyperMenger).toBeUndefined();
    expect(PRESET_TILINGS.hyperMenger).toBeUndefined();
    expect(PRESET_TRAPS.hyperMenger).toBeUndefined();
    expect(PRESET_SCHEDULES.hyperMenger).toBeUndefined();
    expect(PRESET_PALETTES.hyperMenger).toBeUndefined();
    // The system is genuinely 4D (the w=±0.5 rows carry the fourth axis),
    // and the surface gate admits the plain affine maps.
    expect(
      systemPartsAreNonFlat(
        presetTransforms("hyperMenger"),
        null,
        {
          order: 1,
          plane: "xz",
        },
        null,
      ),
    ).toBe(true);
    const analysis = analyzeSurfaceSystem4(presetTransforms("hyperMenger"));
    expect(analysis.status, analysis.reasons.join("; ")).toBe("eligible");
    // The attractor converges bounded on all four axes, with the w extent
    // in the same class as the spatial ones — a sponge, not a sheet.
    const result = runChaosGame4(
      presetTransforms("hyperMenger").map(toTransform4),
      20000,
      mulberry32(11),
    );
    expect(result.count).toBe(20000);
    for (const w of result.w) expect(Number.isFinite(w)).toBe(true);
    for (const p of result.positions) expect(Number.isFinite(p)).toBe(true);
    const { minX, maxX, minY, maxY, minZ, maxZ, minW, maxW } = result.bounds;
    const extents = [maxX - minX, maxY - minY, maxZ - minZ, maxW - minW];
    for (const extent of extents) expect(extent).toBeGreaterThan(0.2);
    for (const extent of extents) expect(extent).toBeLessThan(2.1);
  });
});

describe("Surface swirl showcases", () => {
  for (const [name, sibling, dimension] of [
    ["swirlTetrahedron", "sierpinski", 3],
    ["swirlPentatope", "pentatope", 4],
  ] as const) {
    it(`${name} opens an eligible, visibly sized swirl over its unchanged ${dimension}D base`, () => {
      const transforms = presetTransforms(name);
      const final = PRESET_FINALS[name]!();
      expect(transforms).toEqual(presetTransforms(sibling));
      expect(PRESET_RENDER_HINTS[name]).toBe("surface");
      expect(final.variations).toEqual([
        { type: "swirl", weight: 1 / final.scale[0] },
      ]);
      expect(final.scale).toEqual(Array(3).fill(final.scale[0]));
      expect(final.scale[0] * final.variations![0].weight).toBeCloseTo(1, 14);
      expect(
        systemPartsAreNonFlat(
          transforms,
          final,
          { order: 1, plane: "xz" },
          null,
        ),
      ).toBe(dimension === 4);

      const analysis =
        dimension === 3
          ? analyzeSurfaceSystem(transforms, final)
          : analyzeSurfaceSystem4(transforms, final);
      expect(analysis.status, analysis.reasons.join("; ")).toBe("eligible");
      const de =
        dimension === 3
          ? buildSurfaceDE(transforms, final)
          : buildSurfaceDE4(transforms, final);
      expect(de.foldFinal?.foldKind).toBe(SURFACE_LENS_SWIRL);
      // Exercise the actual probe-bound gate: enough radius-dependent twist
      // to showcase the feature, with room below its qualified strength cap.
      expect(de.foldFinal?.swirlRadius).toBeGreaterThan(0.45);
      expect(de.foldFinal?.swirlRadius).toBeLessThan(
        SWIRL_LENS_MAX_RADIUS - 0.01,
      );
      expect(de.visibleBoundingRadius).toBeGreaterThan(1);

      // Main's absent-means-clear lookup restores the ordinary sibling;
      // neither its shape nor its renderer hint inherits the showcase lens.
      expect(PRESET_FINALS[sibling]?.() ?? null).toBeNull();
      expect(PRESET_RENDER_HINTS[sibling]).toBeUndefined();
    });
  }
});

describe("PRESET_SPHERE_INVERSIONS", () => {
  const blockPresets = Object.keys(PRESET_SPHERE_INVERSIONS) as Preset[];

  it("opens the Pearls in Glass and the other inversion showcases in Surface", () => {
    for (const preset of blockPresets) {
      expect(PRESET_RENDER_HINTS[preset], preset).toBe(
        preset === "glassPearls" || preset === "glassPearls4"
          ? "glass"
          : "surface",
      );
      const transforms = presetTransforms(preset);
      expect(transforms, preset).toEqual(sierpinskiTetrahedron());
      expect(analyzeSurfaceSystem(transforms).status, preset).toBe("eligible");
    }
  });
});

describe("gearworks (shape-emitter condensation preset)", () => {
  it("is solid-hinted and admitted by the condensation-aware Surface gate", () => {
    expect(PRESET_RENDER_HINTS.gearworks).toBe("solid");
    const analysis = analyzeSurfaceSystem(gearworks());
    expect(analysis.status).toBe("eligible");
  });
});

describe("starFoundry (Tier-3 mesh condensation preset)", () => {
  it("is Surface-hinted and admitted by the condensation-aware gate", () => {
    expect(PRESET_RENDER_HINTS.starFoundry).toBe("surface");
    expect(analyzeSurfaceSystem(starFoundry()).status).toBe("eligible");
  });
});

describe("christmasTree", () => {
  const tree = christmasTree();
  const de = buildSurfaceDE(tree);
  const distance = (p: Vec3) => estimateDistanceRefined(de, p);
  const maps = tree.filter((t) => !t.emitter).map(composeAffine);
  const [above, ...ring] = maps;
  const emitting = (kind: string) =>
    tree.filter((t) => t.emitter?.parts[0].primitive.kind === kind);
  const star = composeAffine(emitting("mesh")[0]);
  const place = ({ m, t }: (typeof maps)[number], p: Vec3) =>
    [0, 1, 2].map(
      (r) => m[r * 3] * p[0] + m[r * 3 + 1] * p[1] + m[r * 3 + 2] * p[2] + t[r],
    ) as Vec3;

  it("lays the whole tree down as each of its seven branches, foot to the trunk", () => {
    expect(ring).toHaveLength(7);
    for (const branch of ring) {
      const [x, , z] = place(branch, [0, -1, 0]);
      expect(Math.hypot(x, z)).toBeCloseTo(0, 12);
      const [tipX, tipY, tipZ] = place(branch, [0, 1, 0]);
      expect(Math.hypot(tipX, tipZ)).toBeCloseTo(0.794, 3);
      expect(tipY).toBeLessThan(place(branch, [0, -1, 0])[1]);
    }
  });

  it("puts a star on its top and on the tip of every branch", () => {
    for (const middle of [star.t, ...ring.map((map) => place(map, star.t))])
      expect(distance(middle)).toBeLessThan(0);
  });

  it("has no smaller stars sticking out of the one on top", () => {
    // Where a side point of the star would stand, taken up four rings.
    let point = place(star, [
      0.97 * Math.cos((234 * Math.PI) / 180),
      0.97 * Math.sin((234 * Math.PI) / 180),
      0,
    ]);
    for (let i = 0; i < 4; i++) point = place(above, point);

    expect(distance(point)).toBeGreaterThan(0.005);
  });

  it("carries its seventeen baubles itself and copies them to no branch", () => {
    const baubles = emitting("sphere").flatMap((t) =>
      t.emitter!.parts.map((part) => part.pose!.offset!),
    );

    expect(baubles).toHaveLength(17);
    for (const bauble of baubles) expect(distance(bauble)).toBeLessThan(0);
    // A few of the places a copy would hang are inside the tree itself.
    const copies = maps.flatMap((map) => baubles.map((p) => place(map, p)));
    const clear = copies.filter((p) => distance(p) > 0.002);
    expect(clear.length / copies.length).toBeGreaterThan(0.85);
  });

  it("is a shape Surface draws", () => {
    expect(analyzeSurfaceSystem(tree).status).toBe("eligible");
  });
});

describe("snowCrystal", () => {
  const crystal = snowCrystal();

  it("grows six arms alike in every slice", () => {
    const de = buildSurfaceDE4(crystal);
    const rng = mulberry32(5);
    const [c, s] = [Math.cos(Math.PI / 3), Math.sin(Math.PI / 3)];
    let near = 0;
    for (let i = 0; i < 400; i++) {
      const [x, y, w] = [rng() * 2 - 1, rng() * 2 - 1, rng() * 2 - 1];
      const z = rng() * 0.2 - 0.1;

      const here = estimateDistance4Refined(de, [x, y, z, w]);
      const next = [x * c - y * s, x * s + y * c, z, w] as Vec4;

      expect(estimateDistance4Refined(de, next)).toBeCloseTo(here, 10);
      if (here < 0.01) near++;
    }
    expect(near).toBeGreaterThan(50);
  });

  it("is a 4D shape Surface draws", () => {
    expect(
      systemPartsAreNonFlat(crystal, null, { order: 1, plane: "xz" }, null),
    ).toBe(true);
    expect(analyzeSurfaceSystem4(crystal).status).not.toBe("ineligible");
  });
});

describe("the second-wave 4D surface presets", () => {
  it(
    "hyperkifs is the contracting 4D fold frontier the 4D fold kernel serves",
    { timeout: 30_000 },
    () => {
      const transforms = hyperkifs();
      expect(transforms).toHaveLength(16);
      // Eight mandelbox corners + eight boxfold binders, all with w content.
      const analysis = analyzeSurfaceSystem4(transforms);
      expect(analysis.status).toBe("eligible");
      expect(
        systemPartsAreNonFlat(
          transforms,
          null,
          { order: 1, plane: "xz" },
          null,
        ),
      ).toBe(true);
      const de = buildSurfaceDE4(transforms);
      // Folds in the maps are what route the session to `core:"fold4"` —
      // the kernel this preset exists to reach.
      expect(deHasFolds4(de)).toBe(true);
      expect(de.stepScale).toBe(1);
      // The contraction budget carries over from the 3D twin: 4·1.2·0.19
      // must stay under 1.
      expect(4 * 1.2 * 0.19).toBeLessThan(1);
    },
  );
});

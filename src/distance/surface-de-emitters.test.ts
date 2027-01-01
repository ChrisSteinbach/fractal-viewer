import type { Transform, SymmetryParams } from "../shape/types";
import type { Vec3 } from "../shape/vec";
import { mulberry32 } from "../shape/rng";
import { composeAffine } from "../shape/affine";
import { foldVariationFn, resolveFoldRadii } from "../shape/variation-folds";
import { type SurfaceDE, MAX_DESCENT_DEPTH } from "../bounds/surface-de-state";
import { condensationTerm3 } from "../shape/condensation-de";
import { sierpinskiTetrahedron } from "../examples/presets-flakes";
import { analyzeSurfaceSystem } from "../bounds/surface-de-prepare";
import { buildSurfaceDE } from "./surface-de-build";
import { estimateDistance, estimateDistanceRefined } from "./surface-de";
import { map, nearestDistance, pureBoxfoldPair } from "./surface-de.fixture";
import { gearworks } from "../examples/presets-compositions";
import { runChaosGame } from "../chaos/chaos-game";
import { SHAPE_MARCH_SAFETY } from "../shape/shapes";
import { presetTransforms } from "../examples/presets-catalog";
import { PRESET_SCHEDULES } from "../examples/presets-tables";

/** Sample points on the band union, in the condensation placement order the
 * descent inverts: the emitter's affine places the C0 shape (level 0), and
 * each recursive map's forward word `w · boxfold(M·q + t)` carries it one
 * level up — the exact inverse of the branch enumeration the descent walks.
 * `minDepth`/`maxDepth` are the band the caller displays (capped at 2
 * levels here, the fixtures' shape). Nearest-distance to these samples is
 * an UPPER bound of the true band distance, the direction the no-miss pin
 * needs. */
function bandUnionSamples3(
  transforms: Transform[],
  minDepth: number,
  maxDepth: number,
  perMap: number,
): Vec3[] {
  const foldRng = mulberry32(0x50a9);
  const emitterT = transforms.find((t) => t.emitter);
  if (!emitterT) return [];
  const em = composeAffine(emitterT);
  const golden = Math.PI * (3 - Math.sqrt(5));
  const placed: Vec3[] = [];
  for (let k = 0; k < perMap; k++) {
    const y = 1 - (2 * (k + 0.5)) / perMap;
    const rad = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = golden * k;
    const s: Vec3 = [
      0.35 * Math.cos(theta) * rad,
      0.35 * y,
      0.35 * Math.sin(theta) * rad,
    ];
    placed.push([
      em.m[0] * s[0] + em.m[1] * s[1] + em.m[2] * s[2] + em.t[0],
      em.m[3] * s[0] + em.m[4] * s[1] + em.m[5] * s[2] + em.t[1],
      em.m[6] * s[0] + em.m[7] * s[1] + em.m[8] * s[2] + em.t[2],
    ]);
  }
  const points: Vec3[] = [];
  let current = placed;
  for (let level = 0; level <= Math.min(maxDepth, 2); level++) {
    if (level >= minDepth) points.push(...current);
    if (level === Math.min(maxDepth, 2)) break;
    const next: Vec3[] = [];
    for (const t of transforms) {
      if (t.emitter || !t.variations?.length) continue;
      const affine = composeAffine(t);
      const variation = t.variations[0];
      const fold = foldVariationFn(
        variation.type as "boxfold",
        resolveFoldRadii(variation),
      );
      const weight = variation.weight;
      for (const q0 of current) {
        const q1: Vec3 = [
          affine.m[0] * q0[0] +
            affine.m[1] * q0[1] +
            affine.m[2] * q0[2] +
            affine.t[0],
          affine.m[3] * q0[0] +
            affine.m[4] * q0[1] +
            affine.m[5] * q0[2] +
            affine.t[1],
          affine.m[6] * q0[0] +
            affine.m[7] * q0[1] +
            affine.m[8] * q0[2] +
            affine.t[2],
        ];
        const v = fold(q1[0], q1[1], q1[2], foldRng);
        next.push([weight * v[0], weight * v[1], weight * v[2]]);
      }
    }
    current = next;
  }
  return points;
}

/** Nearest distance from `p` to a point set. */
function nearestToPoint3(points: Vec3[], p: Vec3): number {
  let best = Infinity;
  for (const s of points) {
    const d2 =
      (s[0] - p[0]) * (s[0] - p[0]) +
      (s[1] - p[1]) * (s[1] - p[1]) +
      (s[2] - p[2]) * (s[2] - p[2]);
    if (d2 < best) best = d2;
  }
  return Math.sqrt(best);
}

/** Brute-force LOWER bound of the distance to a finite condensation band's
 * union: an exhaustive DFS over every (map, fold-branch) INVERSE path — no
 * beam, no floors, no prunes, no last-level gating — folding ONLY the
 * band's own C0 terms at every node whose depth the band enables (the same
 * `condensationTerm3` data the descent folds, over the same emitter
 * records). The inverse sequence is the descent's own: divide by the fold
 * weight, decode the branch preimage, ONE base-affine inverse, then the
 * emitter inverse inside the C0 term. The branch enumeration is a SUPERSET
 * of the true preimage tree (invalid preimages included), so the result
 * never exceeds the true band distance: the direction the no-phantom pin
 * needs (brute > margin proves the band empty to that margin). Boxfold maps
 * only: 27 preimage branches per level, the axis fold's isometry makes each
 * branch's sigma the map's own `foldSigma`. */
function bruteBandDistance3(de: SurfaceDE, p: Vec3): number {
  const condensation = de.condensation!;
  const band = condensation.depthBand;
  let best = Infinity;
  const walk = (q: Vec3, scale: number, depth: number): void => {
    const term = condensationTerm3(
      condensation,
      depth,
      scale,
      q[0],
      q[1],
      q[2],
    );
    if (term < best) best = term;
    if (depth >= band.maxDepth) return;
    for (const map of de.maps) {
      const wall2 = 2 * map.foldRadii.wall;
      const ux = q[0] * map.foldInvW;
      const uy = q[1] * map.foldInvW;
      const uz = q[2] * map.foldInvW;
      for (let sx = 0; sx < 3; sx++) {
        for (let sy = 0; sy < 3; sy++) {
          for (let sz = 0; sz < 3; sz++) {
            const cx = sx === 0 ? ux : sx === 1 ? wall2 - ux : -wall2 - ux;
            const cy = sy === 0 ? uy : sy === 1 ? wall2 - uy : -wall2 - uy;
            const cz = sz === 0 ? uz : sz === 1 ? wall2 - uz : -wall2 - uz;
            const img: Vec3 = [
              map.invM[0] * cx +
                map.invM[1] * cy +
                map.invM[2] * cz +
                map.invT[0],
              map.invM[3] * cx +
                map.invM[4] * cy +
                map.invM[5] * cz +
                map.invT[1],
              map.invM[6] * cx +
                map.invM[7] * cy +
                map.invM[8] * cz +
                map.invT[2],
            ];
            walk(img, scale * map.foldSigma, depth + 1);
          }
        }
      }
    }
  };
  walk(p, 1, 0);
  return best;
}

describe("analyzeSurfaceSystem shape emitters", () => {
  it("admits samplable emitters, removes reset events from recursive maps, and keeps their shape descriptors", () => {
    const transforms = sierpinskiTetrahedron().map((t, i) =>
      i === 2
        ? {
            ...t,
            emitter: {
              parts: [
                {
                  primitive: { kind: "sphere" as const, radius: 0.5 },
                  combine: "union" as const,
                },
              ],
            },
          }
        : t,
    );
    expect(analyzeSurfaceSystem(sierpinskiTetrahedron()).status).toBe(
      "eligible",
    );
    const analysis = analyzeSurfaceSystem(transforms);
    expect(analysis.status).toBe("eligible");
    const de = buildSurfaceDE(transforms);
    expect(de.maps.map((m) => m.baseIndex)).toEqual([0, 1, 3]);
    expect(de.condensation?.emitters).toHaveLength(1);
    expect(de.condensation?.emitters[0]).toMatchObject({
      baseIndex: 2,
      shadeIndex: 3,
    });
    expect(de.boundingRadius).toBeGreaterThanOrEqual(
      Math.hypot(...transforms[2].position) + 0.25,
    );
    expect(estimateDistance(de, transforms[2].position)).toBeLessThanOrEqual(0);
    const symmetric = buildSurfaceDE(transforms, null, {
      order: 3,
      plane: "xy",
    });
    expect(symmetric.condensation?.emitters).toHaveLength(3);
    expect(
      symmetric.condensation?.emitters.map((e) => [e.baseIndex, e.shadeIndex]),
    ).toEqual([
      [2, 3],
      [2, 3],
      [2, 3],
    ]);
    // An empty-parts spec is PRESENCE-false (transformHasEmitter) and
    // refuses nothing.
    const empty = sierpinskiTetrahedron().map((t, i) =>
      i === 2 ? { ...t, emitter: { parts: [] } } : t,
    );
    expect(analyzeSurfaceSystem(empty).status).toBe("eligible");
  });

  it("admits pure-emitter systems and SDF-only intersections as condensation", () => {
    const sphere = {
      parts: [
        {
          primitive: { kind: "sphere" as const, radius: 0.5 },
          combine: "union" as const,
        },
      ],
    };
    const pure = analyzeSurfaceSystem([map({ emitter: sphere })]);
    expect(pure.status).toBe("eligible");
    expect(buildSurfaceDE([map({ emitter: sphere })]).maps).toHaveLength(0);

    const intersectionSystem = [
      map(),
      map({
        id: 1,
        emitter: {
          parts: [
            sphere.parts[0],
            {
              primitive: { kind: "sphere", radius: 0.25 },
              combine: "intersect",
            },
          ],
        },
      }),
    ];
    expect(analyzeSurfaceSystem(intersectionSystem).status).toBe("eligible");
    const intersectionDE = buildSurfaceDE(intersectionSystem);
    expect(intersectionDE.maps.map((entry) => entry.baseIndex)).toEqual([0]);
    expect(intersectionDE.condensation?.emitters).toHaveLength(1);
    expect(intersectionDE.condensation?.emitters[0].shape).toBe(
      intersectionSystem[1].emitter,
    );

    const inactiveFallback = [
      map(),
      map({
        id: 2,
        weight: 0,
        emitter: {
          parts: [
            sphere.parts[0],
            {
              primitive: { kind: "sphere", radius: 0.25 },
              combine: "intersect",
            },
          ],
        },
      }),
    ];
    expect(analyzeSurfaceSystem(inactiveFallback).status).toBe("eligible");
    expect(buildSurfaceDE(inactiveFallback).condensation).toBeUndefined();

    const finalEmitter = analyzeSurfaceSystem(
      [map()],
      map({ id: 3, emitter: sphere }),
    );
    expect(finalEmitter.status).toBe("ineligible");
    expect(finalEmitter.reasons).toContain(
      "final transform has a shape emitter",
    );
  });

  it("uses an invariant closure sphere even when a remote recursive map is vanishingly rare", () => {
    const emitter = {
      parts: [
        {
          primitive: { kind: "sphere" as const, radius: 1 },
          combine: "union" as const,
        },
      ],
    };
    const transforms = [
      map({
        position: [100, 0, 0],
        scale: [0.5, 0.5, 0.5],
        weight: 1e-12,
      }),
      map({
        id: 1,
        position: [0, 0, 0],
        scale: [0.5, 0.5, 0.5],
        weight: 1,
        emitter,
      }),
    ];
    const de = buildSurfaceDE(transforms);
    let x = 0;
    for (let i = 0; i < 48; i++) x = 0.5 * x + 100;
    expect(
      Math.hypot(x - de.boundCenter[0], de.boundCenter[1], de.boundCenter[2]),
    ).toBeLessThanOrEqual(de.boundingRadius);
    expect(de.boundingRadius).toBeGreaterThan(199);
    for (const estimate of [estimateDistance, estimateDistanceRefined]) {
      expect(estimate(de, [100, 0, 0])).toBeLessThanOrEqual(0);
    }

    const affineFinal = map({
      id: 2,
      position: [3, 0, 0],
      scale: [1.5, 1.5, 1.5],
    });
    const affineDE = buildSurfaceDE(transforms, affineFinal);
    const affinePoint: Vec3 = [1.5 * x + 3, 0, 0];
    expect(Math.hypot(...affinePoint)).toBeLessThanOrEqual(
      affineDE.visibleBoundingRadius,
    );
    expect(estimateDistance(affineDE, affinePoint)).toBeLessThanOrEqual(0);

    const foldFinal = map({
      id: 3,
      position: [0, 0, 0],
      scale: [1, 1, 1],
      variations: [{ type: "boxfold", weight: 1 }],
    });
    const foldDE = buildSurfaceDE(transforms, foldFinal);
    const foldedPoint: Vec3 = [2 * Math.min(1, x) - x, 0, 0];
    expect(Math.hypot(...foldedPoint)).toBeLessThanOrEqual(
      foldDE.visibleBoundingRadius,
    );
    expect(estimateDistance(foldDE, foldedPoint)).toBeLessThanOrEqual(0);
  });

  it("evaluates every child C0 before beam pruning and covers evicted future bands", () => {
    const emitter = {
      parts: [
        {
          primitive: { kind: "sphere" as const, radius: 0.1 },
          combine: "union" as const,
        },
      ],
    };
    const duplicateMaps = Array.from({ length: 4 }, (_, id) =>
      map({
        id,
        position: [0, 0, 0],
        scale: [0.5, 0.5, 0.5],
      }),
    );
    const buildAdversary = (translation: number, depth: number) =>
      buildSurfaceDE(
        [
          ...duplicateMaps,
          map({
            id: 4,
            position: [translation, 0, 0],
            scale: [0.5, 0.5, 0.5],
          }),
          map({
            id: 5,
            position: [10, 0, 0],
            scale: [1, 1, 1],
            emitter,
          }),
        ],
        null,
        { order: 1, plane: "xz" },
        { condensationDepthBand: { minDepth: depth, maxDepth: depth } },
      );
    const immediate = buildAdversary(-5, 1);
    const future = buildAdversary(-2.49, 2);
    expect(immediate.beamWidth).toBe(4);
    expect(future.beamWidth).toBe(4);
    for (const de of [immediate, future]) {
      expect(estimateDistance(de, [0.01, 0, 0])).toBeLessThanOrEqual(0);
      expect(estimateDistanceRefined(de, [0.01, 0, 0])).toBeLessThanOrEqual(0);
    }
  });

  it("never folds an evicted in-ball subtree's enclosing ball as a hit once the band is open", () => {
    // A remote contraction inflates the analytic invariant ball — the
    // enclosure an evicted subtree's terminal carries — until it spans the
    // void between the two clusters. With the band open at the candidate's
    // own level its C0 term has already been folded, so that enclosure's
    // distance must not double as a hit: before the gate it read the whole
    // ball as surface (old plain/refined -0.221 at the probe below, whose
    // sampled-cloud clearance is 0.159).
    const transforms: Transform[] = [
      ...gearworks(),
      map({ id: 5, position: [5, 0, 0], scale: [0.5, 0.5, 0.5] }),
    ];
    const de = buildSurfaceDE(transforms);
    const voidPoint: Vec3 = [2, 1, 0];
    expect(estimateDistance(de, voidPoint)).toBeGreaterThan(0);
    expect(estimateDistanceRefined(de, voidPoint)).toBeGreaterThan(0);
  });

  it("expands an evicted pre-band subtree to the band's first stamps instead of folding its enclosure ball", () => {
    // A two-cluster system — ten recursive maps against the width-4 beam,
    // one sphere emitter per cluster — puts more than four in-ball children
    // under a void probe between the clusters, so the pre-band evicted
    // terminal used to fold its enclosure ball across the whole void
    // (measured -0.131 plain/refined at the probe below, whose sampled
    // clearance is 0.208; the reported document's own figures were -0.828
    // against +0.176). The band's first enabled stamps sit one level below
    // the evicted candidates, so the expansion folds their real terms
    // instead. The probe is fixed rather than scanned: the fixture and its
    // seed are deterministic.
    const emitter = {
      parts: [
        {
          primitive: { kind: "sphere" as const, radius: 0.1 },
          combine: "union" as const,
        },
      ],
    };
    const symmetry = { order: 1, plane: "xz" as const };
    const clusterB = sierpinskiTetrahedron().map((t, i): Transform => ({
      ...t,
      id: 4 + i,
      position: [t.position[0] + 3.2, t.position[1], t.position[2]],
    }));
    const transforms: Transform[] = [
      ...sierpinskiTetrahedron(),
      ...clusterB,
      map({ id: 8, position: [3.2, 0, 0], scale: [0.4, 0.4, 0.4] }),
      map({
        id: 9,
        position: [3.2, 0, 0],
        scale: [0.35, 0.35, 0.35],
        rotation: [0.3, 0, 0],
      }),
      map({ id: 10, position: [0, 0.4, 0], scale: [0.7, 0.7, 0.7], emitter }),
      map({
        id: 11,
        position: [3.2, 0.4, 0],
        scale: [0.7, 0.7, 0.7],
        emitter,
      }),
    ];
    const probe: Vec3 = [
      2.19588296678287, -0.9541268807709805, 0.139208383806294,
    ];
    const cloud = runChaosGame(transforms, 20000, mulberry32(0xbead5));
    expect(nearestDistance(cloud, probe)).toBeGreaterThan(0.15);
    const de2 = buildSurfaceDE(transforms, null, symmetry, {
      condensationDepthBand: { minDepth: 2, maxDepth: 24 },
    });
    expect(estimateDistance(de2, probe)).toBeGreaterThan(0);
    expect(estimateDistanceRefined(de2, probe)).toBeGreaterThan(0);
    // The evicted-subtree terminal gate's neighbor is untouched: first
    // level 1 stays positive.
    const de1 = buildSurfaceDE(transforms, null, symmetry, {
      condensationDepthBand: { minDepth: 1, maxDepth: 24 },
    });
    expect(estimateDistance(de1, probe)).toBeGreaterThan(0);
    expect(estimateDistanceRefined(de1, probe)).toBeGreaterThan(0);
  });

  it("refuses bands whose uncovered pre-band levels can evict past the beam", () => {
    // The expansion covers exactly one level: the pre-band level whose next
    // level opens the band. A band opening three or more levels below a
    // pre-band candidate keeps the bare ball terminal at the shallower
    // pre-band levels, which folds negative across a loose ball wherever
    // that level evicts — measured -0.131/-0.408 at first levels 3 and 4 on
    // the two-cluster fixture above. Depth 0 is where that eviction fires
    // at full accumulated scale (one chain times the sector order times the
    // recursive maps), so the gate refuses exactly that class and keeps
    // beam-wider bands that open at 2 (expansion-covered) and every
    // map count the first pre-band level cannot evict.
    const symmetry = { order: 1, plane: "xz" as const };
    const clusterB = sierpinskiTetrahedron().map((t, i): Transform => ({
      ...t,
      id: 4 + i,
      position: [t.position[0] + 3.2, t.position[1], t.position[2]],
    }));
    const wide: Transform[] = [
      ...sierpinskiTetrahedron(),
      ...clusterB,
      map({ id: 8, position: [3.2, 0, 0], scale: [0.4, 0.4, 0.4] }),
      map({
        id: 9,
        position: [3.2, 0, 0],
        scale: [0.35, 0.35, 0.35],
        rotation: [0.3, 0, 0],
      }),
      map({
        id: 10,
        position: [0, 0.4, 0],
        scale: [0.7, 0.7, 0.7],
        emitter: {
          parts: [
            {
              primitive: { kind: "sphere" as const, radius: 0.1 },
              combine: "union" as const,
            },
          ],
        },
      }),
      map({
        id: 11,
        position: [3.2, 0.4, 0],
        scale: [0.7, 0.7, 0.7],
        emitter: {
          parts: [
            {
              primitive: { kind: "sphere" as const, radius: 0.1 },
              combine: "union" as const,
            },
          ],
        },
      }),
    ];
    const refusal = analyzeSurfaceSystem(wide, null, null, symmetry, {
      minDepth: 3,
      maxDepth: 24,
    });
    expect(refusal.status).toBe("ineligible");
    // First level 2 is expansion-covered at any map count.
    expect(
      analyzeSurfaceSystem(wide, null, null, symmetry, {
        minDepth: 2,
        maxDepth: 24,
      }).status,
    ).not.toBe("ineligible");
    // Gearworks' three recursive maps never evict at depth 0, so its
    // working first-level-3 band stays admitted.
    expect(
      analyzeSurfaceSystem(gearworks(), null, null, symmetry, {
        minDepth: 3,
        maxDepth: 24,
      }).status,
    ).not.toBe("ineligible");
    // Unbounded bands and All levels never refuse on this gate.
    expect(
      analyzeSurfaceSystem(wide, null, null, symmetry, {
        minDepth: 2,
      }).status,
    ).not.toBe("ineligible");
  });

  it("does not turn Gearworks' empty rank-3/4 sentinels into a future-band sphere", () => {
    const symmetry = { order: 1, plane: "xz" as const };
    const root = buildSurfaceDE(gearworks(), null, symmetry, {
      condensationDepthBand: { maxDepth: 0 },
    });
    const all = buildSurfaceDE(gearworks(), null, symmetry);
    const finite = buildSurfaceDE(gearworks(), null, symmetry, {
      condensationDepthBand: { minDepth: 1, maxDepth: 2 },
    });
    const p: Vec3 = [0, 0, 0];

    for (const estimate of [estimateDistance, estimateDistanceRefined]) {
      const rootValue = estimate(root, p);
      const allValue = estimate(all, p);
      const finiteValue = estimate(finite, p);
      expect(rootValue).toBeGreaterThan(0);
      expect(allValue).toBeGreaterThan(0);
      expect(finiteValue).toBeGreaterThan(0);
    }
  });

  it("keeps both estimators certified against an independent condensation cloud, including affine and fold final lenses", () => {
    const emitter = {
      parts: [
        {
          primitive: { kind: "sphere" as const, radius: 0.35 },
          combine: "union" as const,
        },
      ],
    };
    const transforms = sierpinskiTetrahedron().map((t, i) =>
      i === 2 ? { ...t, emitter } : t,
    );
    const finals: (Transform | null)[] = [
      null,
      map({
        position: [0.2, -0.1, 0.15],
        scale: [1.1, 0.9, 1],
      }),
      map({
        position: [0.1, 0, -0.1],
        scale: [0.7, 0.7, 0.7],
        variations: [{ type: "boxfold", weight: 1 }],
      }),
    ];
    for (let lensIndex = 0; lensIndex < finals.length; lensIndex++) {
      const final = finals[lensIndex];
      expect(analyzeSurfaceSystem(transforms, final).status).not.toBe(
        "ineligible",
      );
      const de = buildSurfaceDE(transforms, final);
      const cloud = runChaosGame(
        transforms,
        12000,
        mulberry32(0xc010 + lensIndex),
        final,
      );
      const rng = mulberry32(0xd010 + lensIndex);
      for (let i = 0; i < 12; i++) {
        const p: Vec3 = [
          (rng() - 0.5) * 3,
          (rng() - 0.5) * 3,
          (rng() - 0.5) * 3,
        ];
        const nearest = nearestDistance(cloud, p) + 1e-6;
        expect(estimateDistance(de, p)).toBeLessThanOrEqual(nearest);
        expect(estimateDistanceRefined(de, p)).toBeLessThanOrEqual(nearest);
      }
    }
  });

  it("leaves emitter-free builds and values exact when a condensation band option is supplied", () => {
    const transforms = sierpinskiTetrahedron();
    const classic = buildSurfaceDE(transforms);
    const option = buildSurfaceDE(
      transforms,
      null,
      { order: 1, plane: "xz" },
      {
        condensationDepthBand: { minDepth: 1, maxDepth: 1 },
      },
    );
    expect(option).toEqual(classic);
    const p: Vec3 = [0.37, -0.21, 0.83];
    expect(estimateDistance(option, p)).toBe(estimateDistance(classic, p));
    expect(estimateDistanceRefined(option, p)).toBe(
      estimateDistanceRefined(classic, p),
    );
  });

  it("folds condensation terms through the fold frontier", () => {
    const transforms = [
      ...pureBoxfoldPair(),
      map({
        id: 7,
        position: [0.7, 0, 0],
        scale: [0.35, 0.35, 0.35],
        emitter: {
          parts: [
            {
              primitive: { kind: "sphere", radius: 0.4 },
              combine: "union",
            },
          ],
        },
      }),
    ];
    const de = buildSurfaceDE(transforms);
    expect(de.maps).toHaveLength(2);
    expect(de.condensation?.emitters).toHaveLength(1);
    const cloud = runChaosGame(transforms, 10000, mulberry32(0xf01d));
    for (const p of [
      [0.9, 0.2, -0.1],
      [-0.8, 0.4, 0.5],
      [1.4, -0.5, 0.3],
    ] as Vec3[]) {
      const nearest = nearestDistance(cloud, p) + 1e-6;
      expect(estimateDistance(de, p)).toBeLessThanOrEqual(nearest);
      expect(estimateDistanceRefined(de, p)).toBeLessThanOrEqual(nearest);
    }

    // The valid x-up boxfold inverse lands at C0 center x=10, behind more
    // than the fixed frontier's worth of smaller invalid branch radii.
    const pruned = buildSurfaceDE(
      [
        map({
          position: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          variations: [{ type: "boxfold", weight: 0.5 }],
        }),
        map({
          id: 1,
          position: [10, 0, 0],
          scale: [1, 1, 1],
          emitter: {
            parts: [
              {
                primitive: { kind: "sphere", radius: 0.1 },
                combine: "union",
              },
            ],
          },
        }),
      ],
      null,
      { order: 1, plane: "xz" },
      { condensationDepthBand: { minDepth: 1, maxDepth: 1 } },
    );
    expect(estimateDistance(pruned, [-1.5, 0, 0])).toBeLessThanOrEqual(0);
    expect(estimateDistanceRefined(pruned, [-1.5, 0, 0])).toBeLessThanOrEqual(
      0,
    );
  });

  it("stops the fold frontier at a finite band's last level: certified against the band union, no phantom past it", () => {
    // The fold frontier's port of the affine last-level rule: with a finite
    // band the descent must end at the last level whose children carry an
    // enabled C0 — every term past it (ball certificates, the shell bound,
    // drop floors, the depth-cap terminal) speaks for the PLAIN attractor,
    // which read as phantom surface in the band's voids. Pins, both against
    // independent oracles: the forward-sampled band union (an upper bound of
    // the true distance — the display must never exceed it, no misses) and
    // the exhaustive lower-bound walk (bruteBandDistance3 — where it clears
    // a margin the band is provably empty, so the display must stay
    // positive; the pre-fix descent read the plain attractor there).
    const emitter = {
      parts: [
        {
          primitive: { kind: "sphere" as const, radius: 0.35 },
          combine: "union" as const,
        },
      ],
    };
    const transforms: Transform[] = [
      ...pureBoxfoldPair(),
      map({
        id: 7,
        position: [0.9, -0.2, 0.1],
        scale: [0.6, 0.6, 0.6],
        emitter,
      }),
    ];
    const symmetry = { order: 1, plane: "xz" as const };
    const de = buildSurfaceDE(transforms, null, symmetry, {
      condensationDepthBand: { minDepth: 1, maxDepth: 1 },
    });
    expect(de.maps).toHaveLength(2);
    expect(de.condensation?.emitters).toHaveLength(1);
    const samples = bandUnionSamples3(transforms, 1, 1, 900);
    expect(samples.length).toBeGreaterThan(1000);

    const rng = mulberry32(0xba11);
    const probes: Vec3[] = [];
    for (let i = 0; i < 40; i++) {
      probes.push([
        (rng() - 0.5) * 2.4,
        (rng() - 0.5) * 2.4,
        (rng() - 0.5) * 2.4,
      ]);
    }
    // Jittered points near the union: the tightest no-miss probes.
    for (let i = 0; i < 12; i++) {
      const s = samples[Math.floor(rng() * samples.length)];
      probes.push([
        s[0] + (rng() - 0.5) * 0.04,
        s[1] + (rng() - 0.5) * 0.04,
        s[2] + (rng() - 0.5) * 0.04,
      ]);
    }
    // Exact sample points, ON the placed surface: the hit signal's own
    // probes (the surface reads at zero).
    for (let i = 0; i < 6; i++) {
      probes.push([...samples[Math.floor(rng() * samples.length)]]);
    }
    // Points on the PLAIN attractor's deep structure, far from the band's
    // two level-1 pieces: the phantom's home. The pre-fix descent followed
    // these pieces past the band's last level and folded their ball
    // certificates — negative in every ball the descent entered — while the
    // band displays nothing there.
    let probesNearAttractor = 0;
    const attractor = runChaosGame(
      transforms.filter((t) => !t.emitter),
      12000,
      mulberry32(0xaffec7),
    );
    for (let i = 0; i < 400 && probesNearAttractor < 24; i++) {
      const idx = Math.floor(rng() * attractor.count);
      const p: Vec3 = [
        attractor.positions[idx * 3],
        attractor.positions[idx * 3 + 1],
        attractor.positions[idx * 3 + 2],
      ];
      if (nearestToPoint3(samples, p) > 0.15) {
        probes.push(p);
        probesNearAttractor++;
      }
    }

    let voidChecks = 0;
    let hitChecks = 0;
    for (const p of probes) {
      const upper = nearestToPoint3(samples, p);
      const lower = bruteBandDistance3(de, p);
      // No miss: the display is a lower bound on the band union.
      expect(estimateDistance(de, p)).toBeLessThanOrEqual(upper + 1e-9);
      expect(estimateDistanceRefined(de, p)).toBeLessThanOrEqual(upper + 1e-9);
      if (lower > 0.08) {
        // No phantom: away from the band the display must stay positive.
        expect(estimateDistance(de, p)).toBeGreaterThan(0);
        expect(estimateDistanceRefined(de, p)).toBeGreaterThan(0);
        voidChecks++;
      }
      if (upper < 0.02) {
        // The band's own hit signal survives the gate (exact surface probes
        // read at zero; near-surface probes stay within their own offset).
        expect(estimateDistance(de, p)).toBeLessThanOrEqual(
          upper * 1.05 + 1e-6,
        );
        expect(estimateDistanceRefined(de, p)).toBeLessThanOrEqual(
          upper * 1.05 + 1e-6,
        );
        hitChecks++;
      }
    }
    expect(voidChecks).toBeGreaterThanOrEqual(8);
    expect(hitChecks).toBeGreaterThanOrEqual(1);
  });

  it("applies the inclusive band at root, depth 1, or every live depth", () => {
    const emitter = {
      parts: [
        {
          primitive: { kind: "sphere" as const, radius: 0.3 },
          combine: "union" as const,
        },
      ],
    };
    const transforms = [
      map({ position: [0, 0, 0], scale: [0.5, 0.5, 0.5] }),
      map({
        id: 1,
        position: [1, 0, 0],
        scale: [0.4, 0.4, 0.4],
        emitter,
      }),
    ];
    const symmetry = { order: 1, plane: "xz" as const };
    const root = buildSurfaceDE(transforms, null, symmetry, {
      condensationDepthBand: { maxDepth: 0 },
    });
    const depth1 = buildSurfaceDE(transforms, null, symmetry, {
      condensationDepthBand: { minDepth: 1, maxDepth: 1 },
    });
    const all = buildSurfaceDE(transforms);
    const p: Vec3 = [0.5, 0, 0];
    expect(estimateDistance(root, p)).toBeGreaterThan(0.2);
    expect(estimateDistance(depth1, p)).toBeCloseTo(-0.054, 12);
    expect(estimateDistance(all, p)).toBe(estimateDistance(depth1, p));
  });
});

describe("emitter-only finite unions", () => {
  it("agrees with independently posed box/sphere distances and keeps emitter slots", () => {
    const transforms: Transform[] = [
      map({ id: 0, weight: 0 }),
      map({
        id: 1,
        position: [-0.7, 0.2, -0.1],
        rotation: [0, 0, Math.PI / 2],
        scale: [1.4, 1.4, 1.4],
        // Emission skips this transform's variation/post warp.
        variations: [{ type: "swirl", weight: 1 }],
        post: { m: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [20, 30, 40] },
        emitter: {
          parts: [
            {
              primitive: { kind: "box", half: [0.3, 0.2, 0.15] },
              combine: "union",
              pose: {
                offset: [0.15, -0.1, 0.05],
                rotate: [0, 0, Math.PI / 2],
                scale: 0.8,
              },
            },
          ],
        },
      }),
      map({
        id: 2,
        position: [0.8, -0.3, 0.15],
        scale: [0.7, 0.7, 0.7],
        emitter: {
          parts: [
            {
              primitive: { kind: "sphere", radius: 0.3 },
              combine: "union",
              pose: { offset: [0.1, 0, 0], scale: 0.9 },
            },
          ],
        },
      }),
    ];
    const de = buildSurfaceDE(transforms);
    expect(de.maps).toHaveLength(0);
    expect(
      de.condensation!.emitters.map((e) => [e.baseIndex, e.shadeIndex]),
    ).toEqual([
      [1, 0],
      [2, 1],
    ]);
    // Two quarter turns make the box axis-aligned. This oracle uses world
    // centres/half-sizes only: no shapeSdf, packed inverse, or sampled cloud.
    const oracle = ([x, y, z]: Vec3) => {
      const q = [
        Math.abs(x + 0.56) - 0.336,
        Math.abs(y - 0.41) - 0.224,
        Math.abs(z + 0.03) - 0.168,
      ];
      const box =
        Math.hypot(...q.map((v) => Math.max(0, v))) +
        Math.min(0, Math.max(...q));
      const sphere = Math.hypot(x - 0.87, y + 0.3, z - 0.15) - 0.189;
      return Math.min(box, sphere);
    };
    const rng = mulberry32(0x524f4f54);
    const probes: Vec3[] = [
      [-0.56, 0.41, -0.03],
      [0.87, -0.3, 0.15],
      [-0.896, 0.41, -0.03],
      [1.059, -0.3, 0.15],
      [0, 0, 0],
      [10, 0, 0],
    ];
    for (let i = 0; i < 100; i++)
      probes.push([rng() * 3 - 1.5, rng() * 3 - 1.5, rng() * 3 - 1.5]);
    for (const p of probes) {
      const exact = oracle(p);
      const ball =
        Math.hypot(...p.map((v, i) => v - de.boundCenter[i])) -
        de.boundingRadius;
      const expected = Math.max(SHAPE_MARCH_SAFETY * exact, ball);
      for (const maxDepth of [0, 1, 8, MAX_DESCENT_DEPTH]) {
        const capped = { ...de, maxDepth };
        expect(estimateDistance(capped, p)).toBeCloseTo(expected, 11);
        expect(estimateDistanceRefined(capped, p)).toBeCloseTo(expected, 11);
        expect(estimateDistanceRefined(capped, p, 1e-4, 100)).toBeCloseTo(
          expected,
          11,
        );
      }
      if (exact >= 0) expect(expected).toBeLessThanOrEqual(exact + 1e-12);
    }
  });

  it("refuses root-excluding bands and keeps a directly excluded root empty", () => {
    const emitter = map({
      emitter: {
        parts: [
          {
            primitive: { kind: "sphere", radius: 0.5 },
            combine: "union",
          },
        ],
      },
    });
    const symmetry = { order: 1, plane: "xy" as const };
    const band = { minDepth: 1, maxDepth: 3 };
    const transforms = [emitter, map({ id: 1, weight: 0 })];
    for (const schedule of [null, { depth: 2, transforms: [map()] }]) {
      expect(
        analyzeSurfaceSystem(transforms, null, schedule, symmetry, band)
          .reasons,
      ).toContain(
        "shape emitter depth band excludes the only root (depth 0); choose All levels or Root only",
      );
      expect(() =>
        buildSurfaceDE(transforms, null, symmetry, {
          schedule,
          condensationDepthBand: band,
        }),
      ).toThrow(/excludes the only root/);
    }
    const de = buildSurfaceDE(transforms);
    const empty = {
      ...de,
      maxDepth: 0,
      condensation: {
        ...de.condensation!,
        depthBand: band,
      },
    };
    for (const p of [[0, 0, 0], emitter.position, [20, 0, 0]] as Vec3[]) {
      expect(estimateDistance(empty, p)).toBe(Infinity);
      expect(estimateDistanceRefined(empty, p, 0.01)).toBe(Infinity);
    }
    const reversedRoot = buildSurfaceDE(transforms, null, symmetry, {
      condensationDepthBand: { minDepth: 2, maxDepth: 0 },
    });
    expect(estimateDistance(reversedRoot, emitter.position)).toBeLessThan(0);
  });

  it("preserves the finite root through xaos support and symmetry copies", () => {
    const shape = {
      parts: [
        {
          primitive: { kind: "sphere" as const, radius: 0.2 },
          combine: "union" as const,
        },
      ],
    };
    const transforms = [
      map({
        position: [1, 0, 0],
        scale: [1, 1, 1],
        emitter: shape,
        chaos: [1, 0],
      }),
      map({
        id: 1,
        position: [0, 0, 0.5],
        scale: [1, 1, 1],
        emitter: shape,
        chaos: [0, 0],
      }), // Degenerate row uses the picker's global fallback.
    ];
    const de = buildSurfaceDE(transforms, null, { order: 4, plane: "xy" });
    expect(de.chaos?.activeStateCount).toBe(2);
    expect(de.condensation!.emitters.map((e) => e.shadeIndex)).toEqual([
      0, 1, 0, 1, 0, 1, 0, 1,
    ]);
    const centres: Vec3[] = [
      [1, 0, 0],
      [0, 1, 0],
      [-1, 0, 0],
      [0, -1, 0],
      [0, 0, 0.5],
    ];
    for (const p of [[0, 0, 0], [0.6, 0.4, 0.3], ...centres] as Vec3[]) {
      const exact = Math.min(
        ...centres.map((c) => Math.hypot(...p.map((v, i) => v - c[i])) - 0.2),
      );
      expect(estimateDistance(de, p)).toBeCloseTo(
        SHAPE_MARCH_SAFETY * exact,
        12,
      );
      expect(estimateDistanceRefined(de, p)).toBeCloseTo(
        SHAPE_MARCH_SAFETY * exact,
        12,
      );
    }
  });

  it("evaluates the full finite B word before root-only C0 at every requested budget", () => {
    const emitter = map({
      position: [0, 0, 0],
      scale: [1, 1, 1],
      emitter: {
        parts: [
          { primitive: { kind: "sphere", radius: 0.2 }, combine: "union" },
        ],
      },
    });
    for (const depth of [1, 2, 5]) {
      const b = map({
        position: [0.6, 0, 0],
        scale: [1.2, 1.2, 1.2],
        post: { m: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [30, 0, 0] },
      });
      const de = buildSurfaceDE(
        [emitter],
        null,
        { order: 1, plane: "xy" },
        {
          schedule: { depth, transforms: [b] },
          condensationDepthBand: { maxDepth: 0 },
        },
      );
      const center = (0.6 * (1.2 ** depth - 1)) / 0.2;
      const radius = 0.2 * 1.2 ** depth;
      for (const dx of [0, 0.1, radius, radius + 0.03]) {
        const p: Vec3 = [center + dx, 0, 0];
        const expected = SHAPE_MARCH_SAFETY * (dx - radius);
        for (const maxDepth of [0, depth, depth + 1, de.maxDepth]) {
          const capped = { ...de, maxDepth };
          expect(estimateDistance(capped, p)).toBeCloseTo(expected, 11);
          expect(estimateDistanceRefined(capped, p)).toBeCloseTo(expected, 11);
        }
      }
    }
  });
  it("does not invent descendants after a five-way B prefix reaches pure C0", () => {
    const emitter = map({
      position: [0, 0, 0],
      scale: [1, 1, 1],
      emitter: {
        parts: [-0.4, 0.4].map((x) => ({
          primitive: { kind: "sphere" as const, radius: 0.1 },
          combine: "union" as const,
          pose: { offset: [x, 0, 0] as [number, number, number] },
        })),
      },
    });
    const schedule = {
      depth: 1,
      transforms: Array.from({ length: 5 }, (_, id) =>
        map({ id, position: [0, 0, 0], scale: [1, 1, 1] }),
      ),
    };
    // Every finite B map is identity, so the exact gap to the union is 0.3.
    // The fifth in-ball child spills beyond the four-lane frontier; there
    // is no future A level whose bounding sphere it must certify.
    for (const band of [undefined, { maxDepth: 0 }]) {
      const de = buildSurfaceDE(
        [emitter],
        null,
        { order: 1, plane: "xy" },
        {
          schedule,
          condensationDepthBand: band,
        },
      );
      expect(estimateDistance(de, [0, 0, 0])).toBeCloseTo(0.27, 12);
      expect(estimateDistanceRefined(de, [0, 0, 0])).toBeCloseTo(0.27, 12);
    }
  });

  it("refuses emitter-only schedules that can drop an unfinished finite word", () => {
    const emitter = map({
      position: [0, 0, 0],
      scale: [1, 1, 1],
      emitter: {
        parts: [-0.4, 0.4].map((x) => ({
          primitive: { kind: "sphere" as const, radius: 0.1 },
          combine: "union" as const,
          pose: { offset: [x, 0, 0] as [number, number, number] },
        })),
      },
    });
    const symmetry = { order: 1, plane: "xy" as const };
    const schedule = {
      depth: 2,
      transforms: Array.from({ length: 5 }, (_, id) =>
        map({
          id,
          // Distinct B maps: five genuinely different words per level, past
          // what the four-lane frontier retains before C0 is evaluated.
          position: [(id - 2) * 0.02, 0, 0],
          scale: [1, 1, 1],
        }),
      ),
    };
    // This finite union's nearest-word displacement beats an exact reading
    // only when every unfinished word is retained; the beam cannot.
    for (const band of [undefined, { maxDepth: 0 }]) {
      const result = analyzeSurfaceSystem(
        [emitter],
        null,
        schedule,
        symmetry,
        band,
      );
      expect(result.status).toBe("ineligible");
      expect(result.reasons).toContain(
        "emitter-only Surface needs at most 4 unfinished schedule branches; reduce schedule depth or the number of active B maps",
      );
      expect(() =>
        buildSurfaceDE([emitter], null, symmetry, {
          schedule,
          condensationDepthBand: band,
        }),
      ).toThrow(/unfinished schedule branches/);
    }
    // The restriction belongs only to this newly admitted finite geometry.
    expect(
      analyzeSurfaceSystem([emitter, map({ id: 1 })], null, schedule).status,
    ).not.toBe("ineligible");
  });

  it("compacts duplicate B maps to their one word set at every supported depth", () => {
    const emitter = map({
      position: [0, 0, 0],
      scale: [1, 1, 1],
      emitter: {
        parts: [-0.4, 0.4].map((x) => ({
          primitive: { kind: "sphere" as const, radius: 0.1 },
          combine: "union" as const,
          pose: { offset: [x, 0, 0] as [number, number, number] },
        })),
      },
    });
    // The former frontier-overflow adversary: five author-identical B maps.
    // Their words compact to the identity word, the descent never holds
    // more than one unfinished branch per level, and the two-sphere gap is
    // exact at every depth — including depth 3, where the uncompacted
    // descent's dropped duplicate used to fold a negative ball certificate
    // over the true +0.3 clearance.
    for (const depth of [2, 3]) {
      const schedule = {
        depth,
        transforms: Array.from({ length: 5 }, (_, id) =>
          map({ id, position: [0, 0, 0], scale: [1, 1, 1] }),
        ),
      };
      const single = {
        depth,
        transforms: [map({ id: 0, position: [0, 0, 0], scale: [1, 1, 1] })],
      };
      for (const band of [undefined, { maxDepth: 0 }]) {
        const de = buildSurfaceDE(
          [emitter],
          null,
          { order: 1, plane: "xy" },
          { schedule, condensationDepthBand: band },
        );
        const deduped = buildSurfaceDE(
          [emitter],
          null,
          { order: 1, plane: "xy" },
          { schedule: single, condensationDepthBand: band },
        );
        expect(estimateDistance(de, [0, 0, 0])).toBeCloseTo(0.27, 12);
        expect(estimateDistanceRefined(de, [0, 0, 0])).toBeCloseTo(0.27, 12);
        for (const [x, y, z] of [
          [0.25, 0.05, 0],
          [-0.25, 0, 0.05],
          [0.39, 0, 0],
          [0.41, 0, 0],
          [0, 0, 0.2],
          [0.1, 0.1, 0.1],
        ] as const) {
          expect(estimateDistance(de, [x, y, z])).toBeCloseTo(
            estimateDistance(deduped, [x, y, z]),
            10,
          );
          expect(estimateDistanceRefined(de, [x, y, z])).toBeCloseTo(
            estimateDistanceRefined(deduped, [x, y, z]),
            10,
          );
        }
      }
    }
  });

  it("admits multiplicity beyond the frontier when the word set stays small", () => {
    const emitter = map({
      position: [0, 0, 0],
      scale: [1, 1, 1],
      emitter: {
        parts: [-0.4, 0.4].map((x) => ({
          primitive: { kind: "sphere" as const, radius: 0.1 },
          combine: "union" as const,
          pose: { offset: [x, 0, 0] as [number, number, number] },
        })),
      },
    });
    // Four authored maps alternating two positions: the authored count
    // would price 4^2 = 16 unfinished words at depth 3, but the word set is
    // {X, Y}^3 over two distinct translations — two distinct words per
    // level, inside the frontier. The two-map schedule spans the same set,
    // so the gap matches it exactly.
    const alternating = {
      depth: 3,
      transforms: [0, 1, 2, 3].map((id) =>
        map({
          id,
          position: [id % 2 === 0 ? 0.005 : 0, 0, 0],
          scale: [1, 1, 1],
        }),
      ),
    };
    const two = {
      depth: 3,
      transforms: [
        map({ id: 0, position: [0.005, 0, 0], scale: [1, 1, 1] }),
        map({ id: 1, position: [0, 0, 0], scale: [1, 1, 1] }),
      ],
    };
    expect(analyzeSurfaceSystem([emitter], null, alternating).status).not.toBe(
      "ineligible",
    );
    const de = buildSurfaceDE(
      [emitter],
      null,
      { order: 1, plane: "xy" },
      { schedule: alternating },
    );
    const twoDe = buildSurfaceDE(
      [emitter],
      null,
      { order: 1, plane: "xy" },
      { schedule: two },
    );
    // The word taking the +0.005 letter every step displaces the nearer
    // sphere 0.015 inward.
    const exact = SHAPE_MARCH_SAFETY * (0.3 - 0.015);
    expect(estimateDistance(de, [0, 0, 0])).toBeCloseTo(exact, 12);
    expect(estimateDistanceRefined(de, [0, 0, 0])).toBeCloseTo(exact, 12);
    expect(estimateDistance(de, [0, 0, 0])).toBeCloseTo(
      estimateDistance(twoDe, [0, 0, 0]),
      10,
    );
  });

  it("keeps exact finite gaps at each supported schedule-frontier boundary", () => {
    const emitter = map({
      position: [0, 0, 0],
      scale: [1, 1, 1],
      emitter: {
        parts: [-0.4, 0.4].map((x) => ({
          primitive: { kind: "sphere" as const, radius: 0.1 },
          combine: "union" as const,
          pose: { offset: [x, 0, 0] as [number, number, number] },
        })),
      },
    });
    for (const [count, depth] of [
      [1, 5],
      [5, 1],
      [2, 3],
      [4, 2],
    ]) {
      const schedule = {
        depth,
        transforms: Array.from({ length: count }, (_, id) =>
          map({
            id,
            position: [(id - (count - 1) / 2) * 0.01, 0, 0],
            scale: [1, 1, 1],
          }),
        ),
      };
      // B words only translate along x. The nearest sphere takes the
      // innermost displacement at every letter, yielding this exact gap.
      const exact = 0.3 - 0.005 * (count - 1) * depth;
      for (const band of [undefined, { maxDepth: 0 }]) {
        const de = buildSurfaceDE(
          [emitter],
          null,
          { order: 1, plane: "xy" },
          {
            schedule,
            condensationDepthBand: band,
          },
        );
        expect(estimateDistance(de, [0, 0, 0])).toBeCloseTo(
          SHAPE_MARCH_SAFETY * exact,
          12,
        );
        expect(estimateDistanceRefined(de, [0, 0, 0])).toBeCloseTo(
          SHAPE_MARCH_SAFETY * exact,
          12,
        );
      }
    }
  });

  it("counts scheduled support with the weighted and all-zero fallback rules", () => {
    const emitter = map({
      emitter: {
        parts: [
          {
            primitive: { kind: "sphere", radius: 0.1 },
            combine: "union",
          },
        ],
      },
    });
    const maps = Array.from({ length: 6 }, (_, id) =>
      map({ id, weight: id === 0 ? 1 : 0 }),
    );
    expect(
      analyzeSurfaceSystem([emitter], null, { depth: 5, transforms: maps })
        .status,
    ).not.toBe("ineligible");
    // The all-zero fallback selects every entry, so six genuinely distinct
    // B maps overflow the frontier at depth 2.
    const fallback = maps.map((t, id) => ({
      ...t,
      weight: 0,
      position: [(id - 2.5) * 0.01, 0, 0] as [number, number, number],
    }));
    expect(
      analyzeSurfaceSystem([emitter], null, { depth: 2, transforms: fallback })
        .reasons,
    ).toContain(
      "emitter-only Surface needs at most 4 unfinished schedule branches; reduce schedule depth or the number of active B maps",
    );
    // Six compounding duplicates under the all-zero fallback are one word
    // per level; compaction makes them a single supported map, and the
    // schedule with that one map authored agrees on the distance.
    const duplicated = maps.map((t) => ({
      ...t,
      weight: 0,
      position: [0.02, 0, 0] as [number, number, number],
    }));
    const singleEquivalent = {
      depth: 3,
      transforms: [map({ id: 0, position: [0.02, 0, 0] })],
    };
    expect(
      analyzeSurfaceSystem([emitter], null, {
        depth: 3,
        transforms: duplicated,
      }).status,
    ).not.toBe("ineligible");
    const dupDe = buildSurfaceDE(
      [emitter],
      null,
      { order: 1, plane: "xy" },
      { schedule: { depth: 3, transforms: duplicated } },
    );
    const singleDe = buildSurfaceDE(
      [emitter],
      null,
      { order: 1, plane: "xy" },
      { schedule: singleEquivalent },
    );
    expect(estimateDistance(dupDe, [0, 0, 0])).toBeCloseTo(
      estimateDistance(singleDe, [0, 0, 0]),
      10,
    );
    expect(estimateDistanceRefined(dupDe, [0, 0, 0])).toBeCloseTo(
      estimateDistanceRefined(singleDe, [0, 0, 0]),
      10,
    );
  });

  it("carries a finite emitter through affine and single-region boxfold final lenses", () => {
    const emitter = map({
      position: [1.25, 0, 0],
      scale: [1, 1, 1],
      emitter: {
        parts: [
          { primitive: { kind: "sphere", radius: 0.1 }, combine: "union" },
        ],
      },
    });
    const affineFinal = map({
      position: [0.4, -0.2, 0.1],
      rotation: [0, 0, Math.PI / 2],
      scale: [1.5, 1.5, 1.5],
    });
    const foldFinal = map({
      position: [0, 0, 0],
      scale: [1, 1, 1],
      variations: [{ type: "boxfold", weight: 1 }],
    });
    for (const [final, center, radius] of [
      [affineFinal, [0.4, 1.675, 0.1], 0.15],
      [foldFinal, [0.75, 0, 0], 0.1],
    ] as [Transform, Vec3, number][]) {
      const de = buildSurfaceDE([emitter], final);
      for (const offset of [
        [0, 0, 0],
        [radius, 0, 0],
        [radius + 0.04, 0, 0],
        [0, 0.3, 0.2],
      ] as Vec3[]) {
        const p = center.map((v, i) => v + offset[i]) as Vec3;
        const exact = Math.hypot(...offset) - radius;
        const plain = estimateDistance({ ...de, maxDepth: 0 }, p);
        const refined = estimateDistanceRefined({ ...de, maxDepth: 0 }, p);
        expect(plain).toBeCloseTo(refined, 11);
        if (exact >= 0) expect(plain).toBeLessThanOrEqual(exact + 1e-12);
        if (exact > 0.01) expect(plain).toBeGreaterThan(0.01);
        if (Math.abs(exact) < 1e-12) expect(plain).toBeCloseTo(0, 11);
      }
    }
  });
});

describe("estimateDistanceRefined on the scheduled hybrid (level-bound fallback)", () => {
  // The xaos state-ball sites' no-state fallback must be each site's OWN
  // level radius. A single shared fallback captured the descent's
  // function-scope R — the global ball — so inside a schedule's B levels
  // (where the per-depth R is the schedule level's bound) the oracle's
  // escape/in-ball tests silently widened, the scheduled systems' refined
  // estimates shifted, and the bench's two gating schedule-agreement rows
  // failed against their byte-identical WGSL (the kernel never moved).
  // These literals pin the level-bound behavior the pre-state-ball
  // oracle had; the state-ball path itself is unchanged (a state ball
  // wins whenever the map carries one).
  const NO_SYMMETRY: SymmetryParams = { order: 1, plane: "xz" };
  const transforms = presetTransforms("spongeOfFerns");
  const schedule = PRESET_SCHEDULES.spongeOfFerns;
  if (!schedule) throw new Error("the spongeOfFerns schedule is missing");
  const de = buildSurfaceDE(transforms, null, NO_SYMMETRY, {
    schedule: schedule(),
  });
  // A schedule-aware chaos-game cloud, jittered off the attractor the way
  // the bench's query mix is: the widened thresholds bite exactly where
  // chains descend the B block near the sponge's structure.
  const cloud = runChaosGame(
    transforms,
    96,
    mulberry32(0x5eed0001),
    null,
    NO_SYMMETRY,
    undefined,
    schedule(),
  );
  const jr = mulberry32(0x5eed0002);
  const queries: Vec3[] = [];
  for (let i = 0; i < 48; i++) {
    queries.push([
      cloud.positions[i * 3] + (jr() - 0.5) * 2e-3,
      cloud.positions[i * 3 + 1] + (jr() - 0.5) * 2e-3,
      cloud.positions[i * 3 + 2] + (jr() - 0.5) * 2e-3,
    ]);
  }

  it("descends the schedule's level bounds bit for bit", () => {
    const estimates = queries.map((q) => estimateDistanceRefined(de, q, 0));
    expect(estimates).toEqual([
      1.8312874900922709e-5, 4.76208387473467582e-4, 1.37969336818596553e-4,
      1.34616369644799307e-4, 4.32370784290914882e-4, 3.89843052177955954e-5,
      4.55455501065815422e-4, 3.97149105221309112e-5, 1.41211168101258174e-4,
      1.46139340335165233e-4, 1.37290811702772063e-4, 4.69105941713382596e-5,
      1.6365204748783075e-4, 1.50866292656131471e-5, 1.76671182122728753e-4,
      1.48891710894718111e-5, 4.96775607168742014e-4, 6.08051754705531518e-5,
      4.24207166923742541e-5, 8.60923370450413601e-5, 6.50523947478517971e-5,
      1.65239802770542527e-4, 4.15847650371915646e-6, 4.55188180129298406e-5,
      4.0812230270992518e-4, 1.23329119022931496e-4, 9.79072175363785552e-5,
      1.41300856385985962e-4, 3.29103491152436975e-6, 1.14418538586082458e-4,
      3.09424963214133058e-5, 2.62521940702516178e-5, 1.05748519087709328e-5,
      1.70596443799565685e-6, 1.19182117439332122e-5, 4.1423112481796043e-6,
      4.77436895063666414e-5, 6.25337668013946168e-5, 2.06410309635227049e-5,
      2.34863981837946812e-5, 2.63811171425178068e-5, 8.04629834555265488e-6,
      1.34753036153405264e-4, 1.43049426376745697e-4, 1.54299528188223052e-4,
      1.61772587337049434e-4, 1.67907533360385551e-4, 4.46510870239036979e-4,
    ]);
  });
});

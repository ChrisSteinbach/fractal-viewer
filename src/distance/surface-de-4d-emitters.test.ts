import { pentatope, sierpinskiTetrahedron } from "../examples/presets-flakes";
import { analyzeSurfaceSystem4 } from "../bounds/surface-de-prepare-4d";
import { buildSurfaceDE4 } from "./surface-de-build-4d";
import {
  slabExact4,
  estimateDistance4,
  estimateDistance4Refined,
} from "./surface-de-4d";
import {
  map4,
  nearestDistance4,
  pureBoxfoldPair4,
} from "./surface-de-4d.fixture";
import { type Vec4, clamp, type Vec3 } from "../shape/vec";
import { applyAffine4, composeAffine4, toTransform4 } from "../shape/affine4";
import { runChaosGame4 } from "../chaos/chaos-game-4d";
import { mulberry32 } from "../shape/rng";
import type { Transform, SymmetryParams } from "../shape/types";
import { SHAPE_MARCH_SAFETY } from "../shape/shapes";
import { MAX_DESCENT_DEPTH } from "../bounds/surface-de-state";
import { presetTransforms } from "../examples/presets-catalog";
import { PRESET_SCHEDULES } from "../examples/presets-tables";
import { runChaosGame } from "../chaos/chaos-game";

describe("analyzeSurfaceSystem4 shape emitters", () => {
  it("admits a shape emitter, splits it from recursive maps, and refuses slabs", () => {
    const emitter = {
      parts: [
        {
          primitive: { kind: "sphere" as const, radius: 0.5 },
          combine: "union" as const,
        },
      ],
    };
    const base = pentatope();
    expect(analyzeSurfaceSystem4(base).status).toBe("eligible");
    const withEmitter = base.map((t, i) => (i === 1 ? { ...t, emitter } : t));
    const analysis = analyzeSurfaceSystem4(withEmitter);
    expect(analysis.status).toBe("eligible");
    const de = buildSurfaceDE4(withEmitter);
    expect(de.maps.map((m) => m.baseIndex)).toEqual([0, 2, 3, 4]);
    expect(de.condensation?.emitters[0]).toMatchObject({
      baseIndex: 1,
      shadeIndex: 4,
    });
    expect(slabExact4(de)).toBe(false);
    expect(() => estimateDistance4(de, [0, 0, 0, 0], [0, 0, 0, 0.1])).toThrow(
      /condensation shape/,
    );
    expect(() =>
      estimateDistance4Refined(de, [0, 0, 0, 0], 0, [0, 0, 0, 0.1]),
    ).toThrow(/condensation shape/);
  });

  it("admits a pure-emitter 4D system and an SDF-only intersection beside recursion", () => {
    const emitter = {
      parts: [
        {
          primitive: { kind: "sphere" as const, radius: 0.5 },
          combine: "union" as const,
        },
      ],
    };
    const analysis = analyzeSurfaceSystem4([map4({ emitter })]);
    expect(analysis.status).toBe("eligible");
    expect(buildSurfaceDE4([map4({ emitter })]).maps).toHaveLength(0);

    const intersectionSystem = [
      map4(),
      map4({
        id: 1,
        emitter: {
          parts: [
            emitter.parts[0],
            {
              primitive: { kind: "sphere" as const, radius: 0.25 },
              combine: "intersect" as const,
            },
          ],
        },
      }),
    ];
    expect(analyzeSurfaceSystem4(intersectionSystem).status).toBe("eligible");
    const intersectionDE = buildSurfaceDE4(intersectionSystem);
    expect(intersectionDE.maps.map((entry) => entry.baseIndex)).toEqual([0]);
    expect(intersectionDE.condensation?.emitters).toHaveLength(1);
    expect(intersectionDE.condensation?.emitters[0].shape).toBe(
      intersectionSystem[1].emitter,
    );

    const inactiveUnsamplable = [
      map4(),
      map4({
        id: 2,
        weight: 0,
        emitter: {
          parts: [
            emitter.parts[0],
            {
              primitive: { kind: "sphere", radius: 0.25 },
              combine: "intersect",
            },
          ],
        },
      }),
    ];
    expect(analyzeSurfaceSystem4(inactiveUnsamplable).status).toBe("eligible");
    expect(buildSurfaceDE4(inactiveUnsamplable).condensation).toBeUndefined();

    const finalEmitter = analyzeSurfaceSystem4(
      [map4()],
      map4({ id: 3, emitter }),
    );
    expect(finalEmitter.status).toBe("ineligible");
    expect(finalEmitter.reasons).toContain(
      "final transform has a shape emitter",
    );
  });

  it("proves a 4D invariant closure sphere for a rare translated recursive map", () => {
    const emitter = {
      parts: [
        {
          primitive: { kind: "sphere" as const, radius: 1 },
          combine: "union" as const,
        },
      ],
    };
    const transforms = [
      map4({
        position: [100, 0, 0],
        scale: [0.5, 0.5, 0.5],
        w: { position: 20, scale: 0.5 },
        weight: 1e-12,
      }),
      map4({
        id: 1,
        position: [0, 0, 0],
        scale: [0.5, 0.5, 0.5],
        w: { position: 0, scale: 0.5 },
        weight: 1,
        emitter,
      }),
    ];
    const de = buildSurfaceDE4(transforms);
    let x = 0;
    let w = 0;
    for (let i = 0; i < 48; i++) {
      x = 0.5 * x + 100;
      w = 0.5 * w + 20;
    }
    expect(Math.hypot(x, w)).toBeLessThanOrEqual(de.boundingRadius);
    expect(de.boundingRadius).toBeGreaterThan(203);
    const first: Vec4 = [100, 0, 0, 20];
    expect(estimateDistance4(de, first)).toBeLessThanOrEqual(0);
    expect(estimateDistance4Refined(de, first)).toBeLessThanOrEqual(0);

    const affineFinal = map4({
      id: 2,
      position: [3, 0, 0],
      scale: [1.5, 1.5, 1.5],
      w: { position: 2, scale: 1.25 },
    });
    const affineDE = buildSurfaceDE4(transforms, affineFinal);
    const affinePoint = applyAffine4(
      composeAffine4(toTransform4(affineFinal)),
      x,
      0,
      0,
      w,
    );
    expect(Math.hypot(...affinePoint)).toBeLessThanOrEqual(
      affineDE.visibleBoundingRadius,
    );
    expect(estimateDistance4(affineDE, affinePoint)).toBeLessThanOrEqual(0);

    const foldFinal = map4({
      id: 3,
      position: [0, 0, 0],
      scale: [1, 1, 1],
      w: { position: 0, scale: 1 },
      variations: [{ type: "boxfold", weight: 1 }],
    });
    const foldDE = buildSurfaceDE4(transforms, foldFinal);
    const axis = (value: number) => 2 * clamp(value, -1, 1) - value;
    const foldedPoint: Vec4 = [axis(x), 0, 0, axis(w)];
    expect(Math.hypot(...foldedPoint)).toBeLessThanOrEqual(
      foldDE.visibleBoundingRadius,
    );
    expect(estimateDistance4(foldDE, foldedPoint)).toBeLessThanOrEqual(0);
  });

  it("evaluates pruned 4D child shapes and bounds evicted future-band subtrees", () => {
    const emitter = {
      parts: [
        {
          primitive: { kind: "sphere" as const, radius: 0.1 },
          combine: "union" as const,
        },
      ],
    };
    const duplicateMaps = Array.from({ length: 4 }, (_, id) =>
      map4({
        id,
        position: [0, 0, 0],
        scale: [0.5, 0.5, 0.5],
        w: { scale: 0.5 },
      }),
    );
    const buildAdversary = (translation: number, depth: number) =>
      buildSurfaceDE4(
        [
          ...duplicateMaps,
          map4({
            id: 4,
            position: [translation, 0, 0],
            scale: [0.5, 0.5, 0.5],
            w: { scale: 0.5 },
          }),
          map4({
            id: 5,
            position: [10, 0, 0],
            scale: [1, 1, 1],
            w: { scale: 1 },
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
    for (const candidate of [immediate, future]) {
      const query: Vec4 = [0.01, 0, 0, 0];
      expect(estimateDistance4(candidate, query)).toBeLessThanOrEqual(0);
      expect(estimateDistance4Refined(candidate, query)).toBeLessThanOrEqual(0);
    }
  });

  it("keeps plain and refined 4D estimates below an independent condensation cloud", () => {
    const emitter = {
      parts: [
        {
          primitive: { kind: "sphere" as const, radius: 0.3 },
          combine: "union" as const,
        },
      ],
    };
    const transforms = pentatope().map((t, i) =>
      i === 1 ? { ...t, emitter } : t,
    );
    const de = buildSurfaceDE4(transforms);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      12000,
      mulberry32(0x4c01),
    );
    const rng = mulberry32(0x4d01);
    for (let i = 0; i < 10; i++) {
      const p: Vec4 = [
        (rng() - 0.5) * 3,
        (rng() - 0.5) * 3,
        (rng() - 0.5) * 3,
        (rng() - 0.5) * 2,
      ];
      const nearest = nearestDistance4(cloud, p) + 1e-6;
      expect(estimateDistance4(de, p)).toBeLessThanOrEqual(nearest);
      expect(estimateDistance4Refined(de, p)).toBeLessThanOrEqual(nearest);
    }

    const affineFinal = map4({
      position: [0.2, -0.1, 0.1],
      scale: [1.1, 0.9, 1],
      w: { position: 0.25, scale: 1.05 },
    });
    const foldFinal = map4({
      scale: [0.7, 0.7, 0.7],
      w: { scale: 0.7 },
      variations: [{ type: "boxfold", weight: 1 }],
    });
    expect(buildSurfaceDE4(transforms, affineFinal).final).not.toBeNull();
    expect(buildSurfaceDE4(transforms, foldFinal).foldFinal).not.toBeNull();
  });

  it("folds condensation through the 4D fold frontier and keeps emitter-free builds exact", () => {
    const transforms = [
      ...pureBoxfoldPair4(),
      map4({
        id: 8,
        position: [0.6, 0, 0],
        scale: [0.3, 0.3, 0.3],
        w: { position: 0.2, scale: 0.4 },
        emitter: {
          parts: [
            {
              primitive: { kind: "sphere", radius: 0.35 },
              combine: "union",
            },
          ],
        },
      }),
    ];
    const de = buildSurfaceDE4(transforms);
    expect(de.maps).toHaveLength(2);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      8000,
      mulberry32(0x4f01),
    );
    const p: Vec4 = [1.1, -0.3, 0.4, 0.2];
    const nearest = nearestDistance4(cloud, p) + 1e-6;
    expect(estimateDistance4(de, p)).toBeLessThanOrEqual(nearest);
    expect(estimateDistance4Refined(de, p)).toBeLessThanOrEqual(nearest);

    const base = pentatope();
    const classic = buildSurfaceDE4(base);
    const option = buildSurfaceDE4(
      base,
      null,
      { order: 1, plane: "xz" },
      {
        condensationDepthBand: { minDepth: 1, maxDepth: 1 },
      },
    );
    expect(option).toEqual(classic);
    const q: Vec4 = [0.2, -0.4, 0.7, 0.1];
    expect(estimateDistance4(option, q)).toBe(estimateDistance4(classic, q));
    expect(estimateDistance4Refined(option, q)).toBe(
      estimateDistance4Refined(classic, q),
    );

    const pruned = buildSurfaceDE4(
      [
        map4({
          position: [0, 0, 0],
          scale: [0.5, 0.5, 0.5],
          w: { scale: 0.5 },
          variations: [{ type: "boxfold", weight: 0.5 }],
        }),
        map4({
          id: 1,
          position: [10, 0, 0],
          scale: [1, 1, 1],
          w: { scale: 1 },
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
    const foldQuery: Vec4 = [-1.5, 0, 0, 0];
    expect(estimateDistance4(pruned, foldQuery)).toBeLessThanOrEqual(0);
    expect(estimateDistance4Refined(pruned, foldQuery)).toBeLessThanOrEqual(0);
  });

  it("applies root/depth-1/all bands in the 4D affine descent", () => {
    const emitter = {
      parts: [
        {
          primitive: { kind: "sphere" as const, radius: 0.3 },
          combine: "union" as const,
        },
      ],
    };
    const transforms = [
      map4({
        position: [0, 0, 0],
        scale: [0.5, 0.5, 0.5],
        w: { scale: 0.5 },
      }),
      map4({
        id: 1,
        position: [1, 0, 0],
        scale: [0.4, 0.4, 0.4],
        w: { scale: 0.4 },
        emitter,
      }),
    ];
    const symmetry = { order: 1, plane: "xz" as const };
    const root = buildSurfaceDE4(transforms, null, symmetry, {
      condensationDepthBand: { maxDepth: 0 },
    });
    const depth1 = buildSurfaceDE4(transforms, null, symmetry, {
      condensationDepthBand: { minDepth: 1, maxDepth: 1 },
    });
    const all = buildSurfaceDE4(transforms);
    const p: Vec4 = [0.5, 0, 0, 0];
    expect(estimateDistance4(root, p)).toBeCloseTo(0.342, 12);
    expect(estimateDistance4(depth1, p)).toBe(0);
    expect(estimateDistance4(all, p)).toBe(estimateDistance4(depth1, p));
  });
});

describe("emitter-only finite unions in 4D", () => {
  it("agrees with independently posed embedded box/sphere distances and keeps emitter slots", () => {
    const transforms: Transform[] = [
      map4({ id: 0, weight: 0 }),
      map4({
        id: 1,
        position: [-0.7, 0.2, -0.1],
        scale: [1.4, 1.4, 1.4],
        w: { position: 0.3, scale: 1.4, rotation: { xw: Math.PI / 2 } },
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
      map4({
        id: 2,
        position: [0.8, -0.3, 0.15],
        scale: [0.7, 0.7, 0.7],
        w: { position: -0.25, scale: 0.7, rotation: { yw: Math.PI / 2 } },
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
    const de = buildSurfaceDE4(transforms);
    expect(de.maps).toHaveLength(0);
    expect(
      de.condensation!.emitters.map((e) => [e.baseIndex, e.shadeIndex]),
    ).toEqual([
      [1, 0],
      [2, 1],
    ]);
    expect(slabExact4(de)).toBe(false);
    expect(() => estimateDistance4(de, [0, 0, 0, 0], [0, 0, 0, 0.1])).toThrow(
      /condensation shape/,
    );
    // The xw-tilted box lies at x=-0.7 and the yw-tilted solid sphere at
    // y=-0.3. Direct distances to those finite 3D solids include the
    // perpendicular coordinate; neither is a 4D extrusion.
    const oracle = ([x, y, z, w]: Vec4) => {
      const q = [
        Math.abs(y - 0.06) - 0.336,
        Math.abs(z + 0.03) - 0.168,
        Math.abs(w - 0.51) - 0.224,
      ];
      const boxOutside = Math.hypot(...q.map((v) => Math.max(0, v)));
      const sphereOutside = Math.max(
        0,
        Math.hypot(x - 0.87, z - 0.15, w + 0.25) - 0.189,
      );
      return Math.min(
        Math.hypot(boxOutside, x + 0.7),
        Math.hypot(sphereOutside, y + 0.3),
      );
    };
    const rng = mulberry32(0x524f4f54);
    const probes: Vec4[] = [
      [-0.7, 0.06, -0.03, 0.51],
      [0.87, -0.3, 0.15, -0.25],
      [-0.7, 0.396, -0.03, 0.51],
      [-0.6, 0.06, -0.03, 0.51],
      [0, 0, 0, 0],
      [10, 0, 0, 0],
    ];
    for (let i = 0; i < 100; i++)
      probes.push([
        rng() * 3 - 1.5,
        rng() * 3 - 1.5,
        rng() * 3 - 1.5,
        rng() * 3 - 1.5,
      ]);
    for (const p of probes) {
      const exact = oracle(p);
      const expected = Math.max(
        SHAPE_MARCH_SAFETY * exact,
        Math.hypot(...p) - de.boundingRadius,
      );
      for (const maxDepth of [0, 1, 8, MAX_DESCENT_DEPTH]) {
        const capped = { ...de, maxDepth };
        expect(estimateDistance4(capped, p)).toBeCloseTo(expected, 11);
        expect(estimateDistance4Refined(capped, p)).toBeCloseTo(expected, 11);
        expect(estimateDistance4Refined(capped, p, 1e-4)).toBeCloseTo(
          expected,
          11,
        );
      }
      expect(expected).toBeLessThanOrEqual(exact + 1e-12);
    }
  });

  it("refuses root-excluding bands and keeps a directly excluded root empty", () => {
    const emitter = map4({
      w: { position: 0.3 },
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
    const transforms = [emitter, map4({ id: 1, weight: 0 })];
    for (const schedule of [null, { depth: 2, transforms: [map4()] }]) {
      expect(
        analyzeSurfaceSystem4(transforms, null, schedule, symmetry, band)
          .reasons,
      ).toContain(
        "shape emitter depth band excludes the only root (depth 0); choose All levels or Root only",
      );
      expect(() =>
        buildSurfaceDE4(transforms, null, symmetry, {
          schedule,
          condensationDepthBand: band,
        }),
      ).toThrow(/excludes the only root/);
    }
    const de = buildSurfaceDE4(transforms);
    const empty = {
      ...de,
      maxDepth: 0,
      condensation: {
        ...de.condensation!,
        depthBand: band,
      },
    };
    for (const p of [
      [0, 0, 0, 0],
      [...emitter.position, 0.3],
      [20, 0, 0, 0],
    ] as Vec4[]) {
      expect(estimateDistance4(empty, p)).toBe(Infinity);
      expect(estimateDistance4Refined(empty, p, 0.01)).toBe(Infinity);
    }
    const reversedRoot = buildSurfaceDE4(transforms, null, symmetry, {
      condensationDepthBand: { minDepth: 2, maxDepth: 0 },
    });
    expect(estimateDistance4(reversedRoot, [...emitter.position, 0.3])).toBe(0);
  });

  it("refuses bands opening three levels past the schedule prefix when the first pre-band level evicts", () => {
    // The 4D half of the deep-band admission bound: the stamp expansion
    // covers one level, so a band opening 3+ deep keeps bare ball terminals
    // at its shallower pre-band levels, which fold negative across a loose
    // ball wherever the level evicts past the width-4 beam.
    const emitter = {
      parts: [
        {
          primitive: { kind: "sphere" as const, radius: 0.1 },
          combine: "union" as const,
        },
      ],
    };
    const symmetry = { order: 1, plane: "xy" as const };
    const wide: Transform[] = [
      ...Array.from({ length: 10 }, (_, i) => map4({ id: i })),
      map4({ id: 10, emitter }),
      map4({ id: 11, emitter }),
    ];
    expect(
      analyzeSurfaceSystem4(wide, null, null, symmetry, {
        minDepth: 3,
        maxDepth: 24,
      }).status,
    ).toBe("ineligible");
    // Beam-wider bands opening at 2 are expansion-covered at any map count.
    expect(
      analyzeSurfaceSystem4(wide, null, null, symmetry, {
        minDepth: 2,
        maxDepth: 24,
      }).status,
    ).not.toBe("ineligible");
    // A few-map system at the same opening never evicts at depth 0.
    expect(
      analyzeSurfaceSystem4(
        [map4({ id: 0 }), map4({ id: 1 }), map4({ id: 2, emitter })],
        null,
        null,
        symmetry,
        { minDepth: 3, maxDepth: 24 },
      ).status,
    ).not.toBe("ineligible");
  });

  it("expands an evicted pre-band subtree in 4D instead of folding its enclosure ball", () => {
    // The 4D half of the two-cluster fixture: ten w-lifted recursive maps
    // against the width-4 beam, one sphere emitter per cluster, clusters
    // symmetric about the origin (the 4D ball is origin-anchored) so a void
    // probe at the origin has in-ball inverse children under BOTH clusters'
    // maps. Before the expansion the pre-band evicted terminal folded the
    // enclosure ball over the whole void.
    const emitter = {
      parts: [
        {
          primitive: { kind: "sphere" as const, radius: 0.1 },
          combine: "union" as const,
        },
      ],
    };
    const symmetry = { order: 1, plane: "xz" as const };
    const cluster = (xOff: number, idBase: number): Transform[] =>
      sierpinskiTetrahedron().map((t, i): Transform => ({
        ...t,
        id: idBase + i,
        position: [t.position[0] + xOff, t.position[1], t.position[2]],
        w: { position: 0.25 },
      }));
    const transforms: Transform[] = [
      ...cluster(-1.6, 0),
      ...cluster(1.6, 4),
      map4({
        id: 8,
        position: [1.6, 0, 0],
        scale: [0.4, 0.4, 0.4],
        w: { position: 0.25 },
      }),
      map4({
        id: 9,
        position: [-1.6, 0, 0],
        scale: [0.4, 0.4, 0.4],
        w: { position: 0.25 },
      }),
      map4({
        id: 10,
        position: [-1.6, 0.4, 0],
        scale: [0.7, 0.7, 0.7],
        w: { position: 0.25 },
        emitter,
      }),
      map4({
        id: 11,
        position: [1.6, 0.4, 0],
        scale: [0.7, 0.7, 0.7],
        w: { position: 0.25 },
        emitter,
      }),
    ];
    const de2 = buildSurfaceDE4(transforms, null, symmetry, {
      condensationDepthBand: { minDepth: 2, maxDepth: 24 },
    });
    expect(de2.condensation).toBeDefined();
    // The origin sits between the clusters; verify real clearance against a
    // sampled 4D cloud before trusting the positivity assertion.
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      20000,
      mulberry32(0xbead5),
    );
    let cleared = Infinity;
    const probe: Vec4 = [0, -0.2, 0.1, 0.25];
    for (let i = 0; i < cloud.count; i++) {
      const d = Math.hypot(
        cloud.positions[i * 3] - probe[0],
        cloud.positions[i * 3 + 1] - probe[1],
        cloud.positions[i * 3 + 2] - probe[2],
      );
      void 0;
      const dw = cloud.w[i] - probe[3];
      const dist = Math.hypot(d, dw);
      if (dist < cleared) cleared = dist;
    }
    expect(cleared).toBeGreaterThan(0.15);
    expect(estimateDistance4(de2, probe)).toBeGreaterThan(0);
    expect(estimateDistance4Refined(de2, probe)).toBeGreaterThan(0);
  });

  it("never reads past the attractor when a 4D fold piece is evicted inside an open band", () => {
    // The evicted piece's own region floor is all that is left to bound it
    // once the band is open. Dropped, this query reads 0.071 and a marcher
    // steps over a point of the set 0.061 away.
    const maps = Array.from({ length: 8 }, (_, i): Transform => ({
      id: i,
      position: [0.5 * Math.cos(2.4 * i), 0.5 * Math.sin(2.4 * i), 0.05 * i],
      rotation: [0.2, 0.1 * i, 0],
      scale: [0.5, 0.5, 0.5],
      variations: [{ type: "spherefold", weight: 0.8, minRadius: 0.8 }],
      w: {
        position: [0.2, -0.25, 0.15, -0.1][i % 4],
        rotation: { xw: 0.2 },
      },
    }));
    const de = buildSurfaceDE4(
      [
        ...maps,
        map4({
          id: 60,
          position: [1.6, 1.2, 0],
          emitter: {
            parts: [
              { primitive: { kind: "sphere", radius: 0.5 }, combine: "union" },
            ],
          },
        }),
      ],
      null,
      { order: 1, plane: "xz" },
      { condensationDepthBand: { minDepth: 1 } },
    );
    // Every recursive map's attractor is inside the drawn set, so its nearest
    // sample bounds the true distance from above.
    const cloud = runChaosGame4(maps.map(toTransform4), 60000, mulberry32(7));
    const query: Vec4 = [0.403, -0.487, 0.828, -0.172];
    let nearest = Infinity;
    for (let i = 0; i < cloud.count; i++) {
      nearest = Math.min(
        nearest,
        Math.hypot(
          cloud.positions[i * 3] - query[0],
          cloud.positions[i * 3 + 1] - query[1],
          cloud.positions[i * 3 + 2] - query[2],
          cloud.w[i] - query[3],
        ),
      );
    }
    expect(estimateDistance4(de, query)).toBeGreaterThan(0);
    expect(estimateDistance4(de, query)).toBeLessThanOrEqual(nearest);
  });

  it("preserves the finite root through xaos support and w-plane symmetry copies", () => {
    const shape = {
      parts: [
        {
          primitive: { kind: "sphere" as const, radius: 0.2 },
          combine: "union" as const,
        },
      ],
    };
    const transforms = [
      map4({
        position: [1, 0, 0],
        scale: [1, 1, 1],
        w: { position: 0.2, scale: 1 },
        emitter: shape,
        chaos: [1, 0],
      }),
      map4({
        id: 1,
        position: [0, 0, 0.5],
        scale: [1, 1, 1],
        w: { scale: 1 },
        emitter: shape,
        chaos: [0, 0],
      }),
    ];
    const de = buildSurfaceDE4(transforms, null, { order: 4, plane: "xw" });
    expect(de.chaos?.activeStateCount).toBe(2);
    expect(de.condensation!.emitters.map((e) => e.shadeIndex)).toEqual([
      0, 1, 0, 1, 0, 1, 0, 1,
    ]);
    const oracle = ([x, y, z, w]: Vec4) =>
      Math.min(
        ...[
          [x, w],
          [w, -x],
          [-x, -w],
          [-w, x],
        ].flatMap(([qx, qw]) => [
          Math.hypot(Math.max(0, Math.hypot(qx - 1, y, z) - 0.2), qw - 0.2),
          Math.hypot(Math.max(0, Math.hypot(qx, y, z - 0.5) - 0.2), qw),
        ]),
      );
    for (const p of [
      [0, 0, 0, 0],
      [0.6, 0.4, 0.3, 0.2],
      [1, 0, 0, 0.2],
      [-0.2, 0, 0, 1],
      [-1, 0, 0, -0.2],
      [0.2, 0, 0, -1],
      [0, 0, 0.5, 0],
    ] as Vec4[]) {
      expect(estimateDistance4(de, p)).toBeCloseTo(
        SHAPE_MARCH_SAFETY * oracle(p),
        12,
      );
      expect(estimateDistance4Refined(de, p)).toBeCloseTo(
        SHAPE_MARCH_SAFETY * oracle(p),
        12,
      );
    }
  });

  it("evaluates the full finite B word before root-only C0 at every requested budget", () => {
    const emitter = map4({
      position: [0, 0, 0],
      scale: [1, 1, 1],
      w: { scale: 1 },
      emitter: {
        parts: [
          { primitive: { kind: "sphere", radius: 0.2 }, combine: "union" },
        ],
      },
    });
    for (const depth of [1, 2, 5]) {
      const b = map4({
        position: [0.6, 0, 0],
        scale: [1.2, 1.2, 1.2],
        w: { position: 0.3, scale: 1.2 },
        post: { m: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [30, 0, 0] },
      });
      const de = buildSurfaceDE4(
        [emitter],
        null,
        { order: 1, plane: "xy" },
        {
          schedule: { depth, transforms: [b] },
          condensationDepthBand: { maxDepth: 0 },
        },
      );
      const center = (0.6 * (1.2 ** depth - 1)) / 0.2;
      const centerW = (0.3 * (1.2 ** depth - 1)) / 0.2;
      const radius = 0.2 * 1.2 ** depth;
      for (const dx of [0, 0.1, radius, radius + 0.03]) {
        const p: Vec4 = [center + dx, 0, 0, centerW + 0.02];
        const expected =
          SHAPE_MARCH_SAFETY * Math.hypot(Math.max(0, dx - radius), 0.02);
        for (const maxDepth of [0, depth, depth + 1, de.maxDepth]) {
          const capped = { ...de, maxDepth };
          expect(estimateDistance4(capped, p)).toBeCloseTo(expected, 11);
          expect(estimateDistance4Refined(capped, p)).toBeCloseTo(expected, 11);
        }
      }
    }
  });
  it("does not invent descendants after a five-way B prefix reaches pure C0", () => {
    const emitter = map4({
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
        map4({ id, position: [0, 0, 0], scale: [1, 1, 1] }),
      ),
    };
    // Every finite B map is identity, so the exact gap to the union is 0.3.
    // The fifth in-ball child spills beyond the four-lane frontier; there
    // is no future A level whose bounding sphere it must certify.
    for (const band of [undefined, { maxDepth: 0 }]) {
      const de = buildSurfaceDE4(
        [emitter],
        null,
        { order: 1, plane: "xy" },
        {
          schedule,
          condensationDepthBand: band,
        },
      );
      expect(estimateDistance4(de, [0, 0, 0, 0])).toBeCloseTo(0.27, 12);
      expect(estimateDistance4Refined(de, [0, 0, 0, 0])).toBeCloseTo(0.27, 12);
    }
  });

  it("refuses emitter-only schedules that can drop an unfinished finite word", () => {
    const emitter = map4({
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
        map4({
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
      const result = analyzeSurfaceSystem4(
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
        buildSurfaceDE4([emitter], null, symmetry, {
          schedule,
          condensationDepthBand: band,
        }),
      ).toThrow(/unfinished schedule branches/);
    }
    // The restriction belongs only to this newly admitted finite geometry.
    expect(
      analyzeSurfaceSystem4([emitter, map4({ id: 1 })], null, schedule).status,
    ).not.toBe("ineligible");
  });

  it("compacts duplicate B maps to their one word set at every supported depth", () => {
    const emitter = map4({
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
    // The former frontier-overflow adversary lifted to 4D: five
    // author-identical B maps compact to the identity word, the descent
    // never holds more than one unfinished branch per level, and the
    // two-sphere gap is exact at every depth — including depth 3, where the
    // uncompacted descent's dropped duplicate used to fold a negative ball
    // certificate over the true +0.3 clearance.
    for (const depth of [2, 3]) {
      const schedule = {
        depth,
        transforms: Array.from({ length: 5 }, (_, id) =>
          map4({ id, position: [0, 0, 0], scale: [1, 1, 1] }),
        ),
      };
      const single = {
        depth,
        transforms: [map4({ id: 0, position: [0, 0, 0], scale: [1, 1, 1] })],
      };
      for (const band of [undefined, { maxDepth: 0 }]) {
        const de = buildSurfaceDE4(
          [emitter],
          null,
          { order: 1, plane: "xy" },
          { schedule, condensationDepthBand: band },
        );
        const deduped = buildSurfaceDE4(
          [emitter],
          null,
          { order: 1, plane: "xy" },
          { schedule: single, condensationDepthBand: band },
        );
        expect(estimateDistance4(de, [0, 0, 0, 0])).toBeCloseTo(0.27, 12);
        expect(estimateDistance4Refined(de, [0, 0, 0, 0])).toBeCloseTo(
          0.27,
          12,
        );
        for (const [x, y, z, w] of [
          [0.25, 0.05, 0, 0],
          [-0.25, 0, 0.05, 0],
          [0.39, 0, 0, 0.03],
          [0.41, 0, 0, 0],
          [0, 0, 0.2, -0.02],
          [0.1, 0.1, 0.1, 0],
        ]) {
          expect(estimateDistance4(de, [x, y, z, w])).toBeCloseTo(
            estimateDistance4(deduped, [x, y, z, w]),
            10,
          );
          expect(estimateDistance4Refined(de, [x, y, z, w])).toBeCloseTo(
            estimateDistance4Refined(deduped, [x, y, z, w]),
            10,
          );
        }
      }
    }
  });

  it("admits multiplicity beyond the frontier when the word set stays small", () => {
    const emitter = map4({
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
        map4({
          id,
          position: [id % 2 === 0 ? 0.005 : 0, 0, 0],
          scale: [1, 1, 1],
        }),
      ),
    };
    const two = {
      depth: 3,
      transforms: [
        map4({ id: 0, position: [0.005, 0, 0], scale: [1, 1, 1] }),
        map4({ id: 1, position: [0, 0, 0], scale: [1, 1, 1] }),
      ],
    };
    expect(analyzeSurfaceSystem4([emitter], null, alternating).status).not.toBe(
      "ineligible",
    );
    const de = buildSurfaceDE4(
      [emitter],
      null,
      { order: 1, plane: "xy" },
      { schedule: alternating },
    );
    const twoDe = buildSurfaceDE4(
      [emitter],
      null,
      { order: 1, plane: "xy" },
      { schedule: two },
    );
    // The word taking the +0.005 letter every step displaces the nearer
    // sphere 0.015 inward.
    const exact = SHAPE_MARCH_SAFETY * (0.3 - 0.015);
    expect(estimateDistance4(de, [0, 0, 0, 0])).toBeCloseTo(exact, 12);
    expect(estimateDistance4Refined(de, [0, 0, 0, 0])).toBeCloseTo(exact, 12);
    expect(estimateDistance4(de, [0, 0, 0, 0])).toBeCloseTo(
      estimateDistance4(twoDe, [0, 0, 0, 0]),
      10,
    );
  });

  it("keeps exact finite gaps at each supported schedule-frontier boundary", () => {
    const emitter = map4({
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
          map4({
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
        const de = buildSurfaceDE4(
          [emitter],
          null,
          { order: 1, plane: "xy" },
          {
            schedule,
            condensationDepthBand: band,
          },
        );
        expect(estimateDistance4(de, [0, 0, 0, 0])).toBeCloseTo(
          SHAPE_MARCH_SAFETY * exact,
          12,
        );
        expect(estimateDistance4Refined(de, [0, 0, 0, 0])).toBeCloseTo(
          SHAPE_MARCH_SAFETY * exact,
          12,
        );
      }
    }
  });

  it("counts scheduled support with the weighted and all-zero fallback rules", () => {
    const emitter = map4({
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
      map4({ id, weight: id === 0 ? 1 : 0 }),
    );
    expect(
      analyzeSurfaceSystem4([emitter], null, { depth: 5, transforms: maps })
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
      analyzeSurfaceSystem4([emitter], null, { depth: 2, transforms: fallback })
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
      transforms: [map4({ id: 0, position: [0.02, 0, 0] })],
    };
    expect(
      analyzeSurfaceSystem4([emitter], null, {
        depth: 3,
        transforms: duplicated,
      }).status,
    ).not.toBe("ineligible");
    const dupDe = buildSurfaceDE4(
      [emitter],
      null,
      { order: 1, plane: "xy" },
      { schedule: { depth: 3, transforms: duplicated } },
    );
    const singleDe = buildSurfaceDE4(
      [emitter],
      null,
      { order: 1, plane: "xy" },
      { schedule: singleEquivalent },
    );
    expect(estimateDistance4(dupDe, [0, 0, 0, 0])).toBeCloseTo(
      estimateDistance4(singleDe, [0, 0, 0, 0]),
      10,
    );
    expect(estimateDistance4Refined(dupDe, [0, 0, 0, 0])).toBeCloseTo(
      estimateDistance4Refined(singleDe, [0, 0, 0, 0]),
      10,
    );
  });

  it("carries a finite emitter through affine and single-region boxfold final lenses", () => {
    const emitter = map4({
      position: [1.25, 0, 0],
      scale: [1, 1, 1],
      w: { position: 0.3, scale: 1 },
      emitter: {
        parts: [
          { primitive: { kind: "sphere", radius: 0.1 }, combine: "union" },
        ],
      },
    });
    const affineFinal = map4({
      position: [0.4, -0.2, 0.1],
      rotation: [0, 0, Math.PI / 2],
      scale: [1.5, 1.5, 1.5],
      w: { position: 0.2, scale: 1.5 },
    });
    const foldFinal = map4({
      position: [0, 0, 0],
      scale: [1, 1, 1],
      w: { scale: 1 },
      variations: [{ type: "boxfold", weight: 1 }],
    });
    for (const [final, center, radius] of [
      [affineFinal, [0.4, 1.675, 0.1, 0.65], 0.15],
      [foldFinal, [0.75, 0, 0, 0.3], 0.1],
    ] as [Transform, Vec4, number][]) {
      const de = buildSurfaceDE4([emitter], final);
      for (const offset of [
        [0, 0, 0, 0],
        [radius, 0, 0, 0],
        [radius + 0.04, 0, 0, 0],
        [0, 0.3, 0.2, 0.1],
      ] as Vec4[]) {
        const p = center.map((v, i) => v + offset[i]) as Vec4;
        const exact = Math.hypot(
          Math.max(0, Math.hypot(...offset.slice(0, 3)) - radius),
          offset[3],
        );
        const plain = estimateDistance4({ ...de, maxDepth: 0 }, p);
        const refined = estimateDistance4Refined({ ...de, maxDepth: 0 }, p);
        expect(plain).toBeCloseTo(refined, 11);
        expect(plain).toBeLessThanOrEqual(exact + 1e-12);
        if (exact > 0.01) expect(plain).toBeGreaterThan(0.01);
        if (exact < 1e-12) expect(plain).toBeCloseTo(0, 11);
      }
    }
  });
});

describe("estimateDistance4Refined on the scheduled hybrid (level-bound fallback)", () => {
  // The 4D twin of the 3D level-bound pin: the state-ball sites' no-state
  // fallback must be each site's OWN level radius, and the flat-4D
  // scheduled build descends exactly the 3D fixture's schedule (the bench
  // reuses the 3D row's queries for the same reason). The literals pin
  // the pre-state-ball behavior the level-bound fallback restores.
  const NO_SYMMETRY: SymmetryParams = { order: 1, plane: "xz" };
  const transforms = presetTransforms("spongeOfFerns");
  const schedule = PRESET_SCHEDULES.spongeOfFerns;
  if (!schedule) throw new Error("the spongeOfFerns schedule is missing");
  const de = buildSurfaceDE4(transforms, null, NO_SYMMETRY, {
    schedule: schedule(),
  });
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
    const estimates = queries.map((q) =>
      estimateDistance4Refined(de, [q[0], q[1], q[2], 0], 0),
    );
    expect(estimates).toEqual([
      1.83270975049590146e-5, 4.75573636638382442e-4, 1.38018843810998212e-4,
      1.34665883189303496e-4, 4.32535927647448879e-4, 3.89991623050378489e-5,
      1.38115017702287622e-4, 3.97297738598131699e-5, 1.41260710370897101e-4,
      1.46188894456112723e-4, 4.34306005861595022e-5, 4.69254571441329209e-5,
      1.63701597331732346e-4, 1.50910879431015332e-5, 1.76720730679321195e-4,
      1.48936310799039372e-5, 4.82644195247815863e-4, 5.81956773600852048e-5,
      1.65347291736602725e-5, 8.59739517734393026e-5, 6.49341762313341848e-5,
      1.65289249018551652e-4, 4.14785327982560741e-6, 4.55336611495151599e-5,
      4.08287416965253411e-4, 1.23376490497232883e-4, 9.79545977820937814e-5,
      1.41348240648127283e-4, 2.59605929674696041e-6, 1.14005403330699748e-4,
      3.08186093887833468e-5, 2.5256889748569794e-5, 1.04544054131595576e-5,
      1.66227670250200756e-6, 1.19665583369310311e-5, 4.1565868885684523e-6,
      4.77932634490800643e-5, 6.2583334855205176e-5, 2.06559027171411651e-5,
      2.35012711553779133e-5, 2.63959947035040542e-5, 8.05076046298242863e-6,
      1.34802598664676427e-4, 1.43098990092528123e-4, 1.54349087284827609e-4,
      1.61822140919516097e-4, 1.67957082829076027e-4, 1.74325327406818097e-4,
    ]);
  });
});

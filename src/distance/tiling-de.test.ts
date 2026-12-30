import { rotationMatrix4 } from "../shape/affine4";
import {
  estimateBalloonDistance,
  estimateBalloonDistance4,
  estimateBalloonDistanceSample,
  estimateBalloonDistance4Sample,
} from "./balloon-de";
import { balloonBall } from "../bounds/balloon-ball";
import { buildBalloonFromBall, invertBalloon } from "../shape/balloon";
import { mulberry32 } from "../shape/rng";
import { shapeSdf } from "../shape/shapes";
import type { ShapeSpec, Transform } from "../shape/types";
import {
  estimateBulbDistanceTiled,
  estimateDistance4RefinedTiled,
  estimateDistance4Tiled,
  estimateDistanceRefinedTiled,
  estimateDistanceTiled,
  estimateDistanceSampleTiled,
  estimateDistanceRefinedSampleTiled,
  estimateDistance4SampleTiled,
  estimateDistance4RefinedSampleTiled,
  estimateEscapeDistance4Tiled,
  estimateEscapeDistanceTiled,
} from "./tiling-de";
import {
  TILING_GROUP_INFO,
  enumerateOrbit,
  foldLattice3,
  foldLattice4,
  foldToChamber,
  isInChamber,
  resolveTiling,
  tilingSlabPieces,
} from "../shape/tiling";
import type { TilingGroup, TilingGroupInfo } from "../shape/tiling";
import { estimateDistance, estimateDistanceRefined } from "./surface-de";
import { surfaceOriginVisibleRadius } from "../bounds/surface-de-state";
import { estimateDistance4, estimateDistance4Refined } from "./surface-de-4d";
import { estimateEscapeDistance, buildEscapeDE } from "./escape-de";
import { estimateBulbDistance, buildBulbDE } from "./bulb-de";
import { estimateEscapeDistance4, buildEscapeDE4 } from "./escape-de-4d";
import { buildSurfaceDE } from "./surface-de-build";
import { buildSurfaceDE4 } from "./surface-de-build-4d";
import { mandelbulbClassic } from "../examples/presets-escape";
import { mandelboxKifs } from "../examples/presets-surface";
import { pentatope, sierpinskiTetrahedron } from "../examples/presets-flakes";
import type { Vec3, Vec4 } from "../shape/vec";

/** The 3D groups — the fold's dimension must match the query's. */
const GROUPS3: TilingGroup[] = ["a3", "b3", "h3"];
/** The 4D groups. */
const GROUPS4: TilingGroup[] = ["a4", "b4", "f4"];

/** A signed-distance clip for the tests: one posed unit sphere. */
function sphereClip(offset: Vec3, radius: number): ShapeSpec {
  return {
    parts: [
      {
        primitive: { kind: "sphere", radius },
        combine: "union",
        pose: { offset },
      },
    ],
  };
}

/** Root `i` of a group's table, as a fresh array. */
function root(info: TilingGroupInfo, i: number): number[] {
  const dim = info.dim;
  return info.roots.slice(i * dim, i * dim + dim);
}

function dot(a: number[], b: number[]): number {
  let s = 0;
  for (let j = 0; j < a.length; j++) s += a[j] * b[j];
  return s;
}

function norm2(a: number[]): number {
  return dot(a, a);
}

function cross3(a: number[], b: number[]): number[] {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function det3(m: number[][]): number {
  return (
    m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) -
    m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) +
    m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0])
  );
}

/** The generalized cross of three 4-vectors (`tiling.test.ts`'s oracle
 * helper): `w_a = (−1)^(1+a)` times the 3x3 minor omitting column `a`. */
function cross4(a: number[], b: number[], c: number[]): number[] {
  const w: number[] = [];
  for (let col = 0; col < 4; col++) {
    const m = [0, 1, 2, 3]
      .filter((k) => k !== col)
      .map((k) => [a[k], b[k], c[k]]);
    w.push((col % 2 === 0 ? 1 : -1) * det3(m));
  }
  return w;
}

/** The chamber's extreme rays: vertex `k` is the unit direction
 * perpendicular to every wall but `k`, oriented into the chamber. Any
 * positive-weight combination lies in the chamber's INTERIOR. */
function chamberVertices(info: TilingGroupInfo): number[][] {
  const dim = info.dim;
  const vertices: number[][] = [];
  for (let k = 0; k < dim; k++) {
    const others: number[][] = [];
    for (let i = 0; i < dim; i++) if (i !== k) others.push(root(info, i));
    const raw =
      dim === 3
        ? cross3(others[0], others[1])
        : cross4(others[0], others[1], others[2]);
    if (dot(raw, root(info, k)) < 0) {
      for (let j = 0; j < dim; j++) raw[j] = -raw[j];
    }
    const len = Math.sqrt(norm2(raw));
    vertices.push(raw.map((v) => v / len));
  }
  return vertices;
}

/** A random INTERIOR chamber point (all weights positive — a generic
 * point, so the fold of it is itself and its group orbit is full). */
function chamberPoint(info: TilingGroupInfo, rng: () => number): number[] {
  const vertices = chamberVertices(info);
  const p = new Array<number>(info.dim).fill(0);
  for (let i = 0; i < vertices.length; i++) {
    const w = 0.2 + rng();
    for (let j = 0; j < info.dim; j++) p[j] += vertices[i][j] * w;
  }
  return p;
}

/** The fold into a fresh local scratch, returned as a copy — the test side
 * of the composition, independent of the module's scratch. */
function foldInto3(info: TilingGroupInfo, p: Vec3): Vec3 | null {
  const scratch: Vec3 = [0, 0, 0];
  const r = foldToChamber(info, p, scratch);
  return r === null ? null : [r[0], r[1], r[2]];
}

function foldInto4(info: TilingGroupInfo, p: Vec4): Vec4 | null {
  const scratch: Vec4 = [0, 0, 0, 0];
  const r = foldToChamber(info, p, scratch);
  return r === null ? null : [...(r as Vec4)];
}

function distToSet(q: number[], set: number[][]): number {
  let best = Infinity;
  for (const s of set) {
    let d2 = 0;
    for (let j = 0; j < q.length; j++) d2 += (q[j] - s[j]) ** 2;
    best = Math.min(best, Math.sqrt(d2));
  }
  return best;
}

/** The canonical single-map Mandelbox shape — `escape-de.test.ts`'s own
 * fixture, duplicated (test files stay DAMP-isolated in this codebase). */
function canonicalMandelbox(overrides: Partial<Transform> = {}): Transform {
  return {
    id: 0,
    position: [0.4, 0.3, 0.2],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    variations: [{ type: "mandelbox", weight: 2 }],
    ...overrides,
  };
}

/** A two-map pure-mandelbox 4D system — the cover's widest fold class as a
 * BASE (surface-de-4d.test.ts's `pureMandelboxPair4`, DAMP-duplicated). */
function mandelboxPair4(): Transform[] {
  return [
    {
      id: 0,
      position: [0.3, -0.15, 0.1],
      rotation: [0.2, 0.4, 0],
      scale: [0.12, 0.12, 0.12],
      w: { position: 0.15, rotation: { xw: 0.25 } },
      variations: [{ type: "mandelbox", weight: 1.3 }],
    },
    {
      id: 1,
      position: [-0.25, 0.2, -0.2],
      rotation: [0.1, 0, 0.3],
      scale: [0.13, 0.13, 0.13],
      w: { position: -0.15, rotation: { xw: 0.25 } },
      variations: [{ type: "mandelbox", weight: 1.2 }],
    },
  ];
}

/** A mandelbox FINAL lens over an affine 4D base (surface-de-4d.test.ts's
 * `mandelboxFinal4`, DAMP-duplicated) — the composition the epic's
 * acceptance case names. */
function mandelboxFinal4(): Transform {
  return {
    id: 99,
    position: [0.05, 0.1, 0],
    rotation: [0.3, 0, 0.2],
    scale: [0.85, 0.85, 0.85],
    variations: [{ type: "mandelbox", weight: 0.6 }],
  };
}

/** A swirl FINAL lens — the core-wide refusal that survives under tiling.
 * Small enough to pass the lens's own pre-swirl radius admission. */
function swirlFinal4(): Transform {
  return {
    id: 99,
    position: [0.02, -0.03, 0.01],
    rotation: [0.2, 0.1, 0.3],
    scale: [0.3, 0.3, 0.3],
    w: { position: 0.02, rotation: { yw: 0.1 } },
    variations: [{ type: "swirl", weight: 0.7 }],
  };
}

/** A single pure triplex-power map — `bulb-de.test.ts`'s fixture. */
function bulbSystem(overrides: Partial<Transform> = {}): Transform {
  return {
    id: 1,
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    variations: [{ type: "bulb", weight: 1 }],
    ...overrides,
  };
}

/** A single contractive affine map whose fixed point — the whole
 * attractor — is exactly `fixed` (solve p = 0.1p + t for t = 0.9·fixed). */
function pointAttractor(fixed: Vec3): Transform[] {
  return [
    {
      id: 0,
      position: [0.9 * fixed[0], 0.9 * fixed[1], 0.9 * fixed[2]],
      rotation: [0, 0, 0],
      scale: [0.1, 0.1, 0.1],
    },
  ];
}

describe("decomposition identity — the wrappers' definition", () => {
  const rng3 = mulberry32(101);
  const rng4 = mulberry32(102);
  const clip = sphereClip([0.4, -0.2, 0.3], 0.7);

  it("estimateDistanceTiled: wrapper === max(core, clipTerm) at the folded point (affine family)", () => {
    const de = buildSurfaceDE(sierpinskiTetrahedron());
    for (let i = 0; i < 60; i++) {
      const group = GROUPS3[Math.floor(rng3() * GROUPS3.length)];
      for (const withClip of [false, true]) {
        const t = resolveTiling({ group, clip: withClip ? clip : undefined })!;
        const p: Vec3 = [
          (rng3() * 2 - 1) * 3,
          (rng3() * 2 - 1) * 3,
          (rng3() * 2 - 1) * 3,
        ];
        const cutoff = rng3() < 0.5 ? 0 : 0.03;
        const footprint = rng3() < 0.5 ? 0 : 0.5;
        const q = foldInto3(t.info, p);
        if (q === null) continue;
        const inner = estimateDistance(de, q, cutoff, footprint);
        const clipTerm = withClip ? shapeSdf(clip, q[0], q[1], q[2]) : 0;
        expect(estimateDistanceTiled(t, de, p, cutoff, footprint)).toBe(
          Math.max(inner, clipTerm),
        );
      }
    }
  });

  it("estimateDistanceTiled: wrapper === max(core, clipTerm) at the folded point (fold family)", () => {
    const de = buildSurfaceDE(mandelboxKifs());
    for (let i = 0; i < 40; i++) {
      const group = GROUPS3[Math.floor(rng3() * GROUPS3.length)];
      for (const withClip of [false, true]) {
        const t = resolveTiling({ group, clip: withClip ? clip : undefined })!;
        const p: Vec3 = [
          (rng3() * 2 - 1) * 3,
          (rng3() * 2 - 1) * 3,
          (rng3() * 2 - 1) * 3,
        ];
        const cutoff = rng3() < 0.5 ? 0 : 0.03;
        const footprint = rng3() < 0.5 ? 0 : 0.5;
        const q = foldInto3(t.info, p);
        if (q === null) continue;
        const inner = estimateDistance(de, q, cutoff, footprint);
        const clipTerm = withClip ? shapeSdf(clip, q[0], q[1], q[2]) : 0;
        expect(estimateDistanceTiled(t, de, p, cutoff, footprint)).toBe(
          Math.max(inner, clipTerm),
        );
      }
    }
  });

  it("estimateDistanceRefinedTiled: wrapper === max(core, clipTerm) at the folded point (affine and fold families)", () => {
    for (const de of [
      buildSurfaceDE(sierpinskiTetrahedron()),
      buildSurfaceDE(mandelboxKifs()),
    ]) {
      for (let i = 0; i < 40; i++) {
        const group = GROUPS3[Math.floor(rng3() * GROUPS3.length)];
        for (const withClip of [false, true]) {
          const t = resolveTiling({
            group,
            clip: withClip ? clip : undefined,
          })!;
          const p: Vec3 = [
            (rng3() * 2 - 1) * 3,
            (rng3() * 2 - 1) * 3,
            (rng3() * 2 - 1) * 3,
          ];
          const cutoff = rng3() < 0.5 ? 0 : 0.03;
          const footprint = rng3() < 0.5 ? 0 : 0.5;
          const q = foldInto3(t.info, p);
          if (q === null) continue;
          const inner = estimateDistanceRefined(de, q, cutoff, footprint);
          const clipTerm = withClip ? shapeSdf(clip, q[0], q[1], q[2]) : 0;
          expect(
            estimateDistanceRefinedTiled(t, de, p, cutoff, footprint),
          ).toBe(Math.max(inner, clipTerm));
        }
      }
    }
  });

  it("estimateDistance4Tiled: wrapper === max(core, clipTerm) at the folded point, clip read on the folded xyz", () => {
    const de = buildSurfaceDE4(pentatope());
    for (let i = 0; i < 60; i++) {
      const group = GROUPS4[Math.floor(rng4() * GROUPS4.length)];
      for (const withClip of [false, true]) {
        const t = resolveTiling({ group, clip: withClip ? clip : undefined })!;
        const p: Vec4 = [
          (rng4() * 2 - 1) * 2.5,
          (rng4() * 2 - 1) * 2.5,
          (rng4() * 2 - 1) * 2.5,
          (rng4() * 2 - 1) * 2.5,
        ];
        const q = foldInto4(t.info, p);
        if (q === null) continue;
        const inner = estimateDistance4(de, q, null);
        const clipTerm = withClip ? shapeSdf(clip, q[0], q[1], q[2]) : 0;
        expect(estimateDistance4Tiled(t, de, p, null)).toBe(
          Math.max(inner, clipTerm),
        );
      }
    }
  });

  it("estimateDistance4RefinedTiled: wrapper === max(core, clipTerm) at the folded point, cutoff threaded", () => {
    const de = buildSurfaceDE4(pentatope());
    for (let i = 0; i < 60; i++) {
      const group = GROUPS4[Math.floor(rng4() * GROUPS4.length)];
      for (const withClip of [false, true]) {
        const t = resolveTiling({ group, clip: withClip ? clip : undefined })!;
        const p: Vec4 = [
          (rng4() * 2 - 1) * 2.5,
          (rng4() * 2 - 1) * 2.5,
          (rng4() * 2 - 1) * 2.5,
          (rng4() * 2 - 1) * 2.5,
        ];
        const cutoff = rng4() < 0.5 ? 0 : 0.03;
        const q = foldInto4(t.info, p);
        if (q === null) continue;
        const inner = estimateDistance4Refined(de, q, cutoff, null);
        const clipTerm = withClip ? shapeSdf(clip, q[0], q[1], q[2]) : 0;
        expect(estimateDistance4RefinedTiled(t, de, p, cutoff, null)).toBe(
          Math.max(inner, clipTerm),
        );
      }
    }
  });

  it("estimateEscapeDistanceTiled: wrapper === max(core, clipTerm) at the folded point", () => {
    const de = buildEscapeDE([canonicalMandelbox()]);
    for (let i = 0; i < 60; i++) {
      const group = GROUPS3[Math.floor(rng3() * GROUPS3.length)];
      for (const withClip of [false, true]) {
        const t = resolveTiling({ group, clip: withClip ? clip : undefined })!;
        const p: Vec3 = [
          (rng3() * 2 - 1) * 2.5,
          (rng3() * 2 - 1) * 2.5,
          (rng3() * 2 - 1) * 2.5,
        ];
        const maxIterations = rng3() < 0.5 ? 30 : 12;
        const q = foldInto3(t.info, p);
        if (q === null) continue;
        const inner = estimateEscapeDistance(de, q, maxIterations, null);
        const clipTerm = withClip ? shapeSdf(clip, q[0], q[1], q[2]) : 0;
        expect(estimateEscapeDistanceTiled(t, de, p, maxIterations, null)).toBe(
          Math.max(inner, clipTerm),
        );
      }
    }
  });

  it("estimateBulbDistanceTiled: wrapper === max(core, clipTerm) at the folded point", () => {
    const de = buildBulbDE([bulbSystem()]);
    for (let i = 0; i < 60; i++) {
      const group = GROUPS3[Math.floor(rng3() * GROUPS3.length)];
      for (const withClip of [false, true]) {
        const t = resolveTiling({ group, clip: withClip ? clip : undefined })!;
        const p: Vec3 = [
          (rng3() * 2 - 1) * 2.5,
          (rng3() * 2 - 1) * 2.5,
          (rng3() * 2 - 1) * 2.5,
        ];
        const maxIterations = rng3() < 0.5 ? 16 : 8;
        const q = foldInto3(t.info, p);
        if (q === null) continue;
        const inner = estimateBulbDistance(de, q, maxIterations);
        const clipTerm = withClip ? shapeSdf(clip, q[0], q[1], q[2]) : 0;
        expect(estimateBulbDistanceTiled(t, de, p, maxIterations)).toBe(
          Math.max(inner, clipTerm),
        );
      }
    }
  });

  it("estimateEscapeDistance4Tiled: wrapper === max(core, clipTerm) at the folded point", () => {
    const de = buildEscapeDE4([
      canonicalMandelbox(),
      canonicalMandelbox({ id: 1, w: { rotation: { xw: 0.3 } } }),
    ]);
    for (let i = 0; i < 60; i++) {
      const group = GROUPS4[Math.floor(rng4() * GROUPS4.length)];
      for (const withClip of [false, true]) {
        const t = resolveTiling({ group, clip: withClip ? clip : undefined })!;
        const p: Vec4 = [
          (rng4() * 2 - 1) * 2.5,
          (rng4() * 2 - 1) * 2.5,
          (rng4() * 2 - 1) * 2.5,
          (rng4() * 2 - 1) * 2.5,
        ];
        const maxIterations = rng4() < 0.5 ? 30 : 12;
        const q = foldInto4(t.info, p);
        if (q === null) continue;
        const inner = estimateEscapeDistance4(de, q, maxIterations, null);
        const clipTerm = withClip ? shapeSdf(clip, q[0], q[1], q[2]) : 0;
        expect(
          estimateEscapeDistance4Tiled(t, de, p, maxIterations, null),
        ).toBe(Math.max(inner, clipTerm));
      }
    }
  });
});

describe("absent clip — the term vanishes", () => {
  it("wrapper === the underlying estimator at the folded point when the tiling carries no clip", () => {
    const rng = mulberry32(201);
    const de = buildSurfaceDE(sierpinskiTetrahedron());
    for (let i = 0; i < 30; i++) {
      const group = GROUPS3[Math.floor(rng() * GROUPS3.length)];
      // A TilingSpec with NO clip key at all — the absent-field path.
      const t = resolveTiling({ group })!;
      expect(t.clip).toBeUndefined();
      const p: Vec3 = [
        (rng() * 2 - 1) * 3,
        (rng() * 2 - 1) * 3,
        (rng() * 2 - 1) * 3,
      ];
      const q = foldInto3(t.info, p);
      if (q === null) continue;
      expect(estimateDistanceTiled(t, de, p)).toBe(estimateDistance(de, q));
      expect(estimateDistanceRefinedTiled(t, de, p)).toBe(
        estimateDistanceRefined(de, q),
      );
    }
  });
});

describe("single-map nearest copy — no overshoot, membership (test 4)", () => {
  for (const group of GROUPS3) {
    describe(`group ${group}`, () => {
      it("the wrapper never exceeds d(q, orbit) and hits at orbit members", () => {
        const info = TILING_GROUP_INFO[group];
        const rng = mulberry32(300 + info.order);
        // A generic chamber point scaled to |c| ~ 1.5 — the single map's
        // fixed point, IN the chamber, so S = A ∩ C = A and the rendered
        // set is exactly the orbit of c (the nearest-copy theorem).
        const raw = chamberPoint(info, rng);
        const len = Math.sqrt(norm2(raw));
        const c = raw.map((v) => (v / len) * 1.5) as Vec3;
        const de = buildSurfaceDE(pointAttractor(c));
        const t = resolveTiling({ group })!;
        const orbit: number[][] = [];
        enumerateOrbit(info, c, orbit);
        // A generic point has the full orbit — guards against a
        // seed-degenerate c (a wall point would silently shrink the set).
        expect(orbit.length).toBe(info.order);

        for (let i = 0; i < 40; i++) {
          const q: Vec3 = [
            (rng() * 2 - 1) * 3,
            (rng() * 2 - 1) * 3,
            (rng() * 2 - 1) * 3,
          ];
          const bound = distToSet(q, orbit) + 1e-9;
          expect(estimateDistanceTiled(t, de, q)).toBeLessThanOrEqual(bound);
          expect(estimateDistanceRefinedTiled(t, de, q)).toBeLessThanOrEqual(
            bound,
          );
        }

        // At an orbit member the estimate is a HIT (<= 0): the marcher
        // stops there. Clip absent.
        for (const o of orbit) {
          const op: Vec3 = [o[0], o[1], o[2]];
          expect(estimateDistanceTiled(t, de, op)).toBeLessThanOrEqual(0);
          expect(estimateDistanceRefinedTiled(t, de, op)).toBeLessThanOrEqual(
            0,
          );
        }

        // Near an orbit member the value is small (<= 1e-6 at 1e-8 away).
        for (const o of orbit.slice(0, 6)) {
          for (let k = 0; k < 2; k++) {
            const q: Vec3 = [
              o[0] + (rng() * 2 - 1) * 1e-8,
              o[1] + (rng() * 2 - 1) * 1e-8,
              o[2] + (rng() * 2 - 1) * 1e-8,
            ];
            expect(estimateDistanceTiled(t, de, q)).toBeLessThanOrEqual(1e-6);
          }
        }
      });

      it("with a clip, an orbit member's estimate is bounded by max(0, sdf) at the FOLDED point", () => {
        const info = TILING_GROUP_INFO[group];
        const rng = mulberry32(400 + info.order);
        const raw = chamberPoint(info, rng);
        const len = Math.sqrt(norm2(raw));
        const c = raw.map((v) => (v / len) * 1.5) as Vec3;
        const de = buildSurfaceDE(pointAttractor(c));
        const clip = sphereClip([2, 0, 0], 0.5);
        const t = resolveTiling({ group, clip })!;
        const orbit: number[][] = [];
        enumerateOrbit(info, c, orbit);
        for (const o of orbit) {
          const op: Vec3 = [o[0], o[1], o[2]];
          // The clip term is read at the FOLDED point, not at o — the clip
          // is not group-symmetric, so sdf(o) and sdf(F(o)) are unrelated
          // (the wrapper's term is sdf(F(o)); the decomposition identity
          // pins it exactly). The inner is a hit up to the fold's own f64
          // noise (F(o) = c + ~1e-14), so max(0, sdf(F(o))) + 1e-9 bounds it.
          const f = foldInto3(t.info, op)!;
          expect(estimateDistanceTiled(t, de, op)).toBeLessThanOrEqual(
            Math.max(0, shapeSdf(clip, f[0], f[1], f[2])) + 1e-9,
          );
        }
      });
    });
  }
});

describe("the clip term directs the estimate (test 5)", () => {
  for (const group of GROUPS3) {
    it(`group ${group}: inside the attractor but outside the clip, the estimate IS the clip term`, () => {
      const info = TILING_GROUP_INFO[group];
      const rng = mulberry32(500 + info.order);
      const raw = chamberPoint(info, rng);
      const len = Math.sqrt(norm2(raw));
      const c = raw.map((v) => (v / len) * 1.5) as Vec3;
      const de = buildSurfaceDE(pointAttractor(c));
      // A clip that does NOT contain c: at c, sdf = |c - (c+1.5x)| - 0.5
      // = 1.0 > 0, so the clip term dominates the inner (a hit, ~0).
      const clip = sphereClip([c[0] + 1.5, c[1], c[2]], 0.5);
      const t = resolveTiling({ group, clip })!;
      const orbit: number[][] = [];
      enumerateOrbit(info, c, orbit);

      // At the attractor point itself: inner <= 0, so the estimate is
      // exactly the clip's signed value — the marcher must not stop at an
      // attractor point the authored clip excludes.
      expect(estimateDistanceTiled(t, de, c)).toBe(
        shapeSdf(clip, c[0], c[1], c[2]),
      );
      expect(shapeSdf(clip, c[0], c[1], c[2])).toBeGreaterThan(0);

      // Same at every orbit member: the estimate is >= the clip term at
      // the FOLDED point — the wrapper's guarantee (the clip is not
      // group-symmetric, so the term at o itself is unrelated; only the
      // folded-point term enters the composition). At an orbit member the
      // folded clip term is still 1.0 > 0, so the estimate stays positive:
      // the marcher does NOT stop at an attractor member the clip excludes.
      for (const o of orbit) {
        const op: Vec3 = [o[0], o[1], o[2]];
        const f = foldInto3(t.info, op)!;
        expect(estimateDistanceTiled(t, de, op)).toBeGreaterThanOrEqual(
          shapeSdf(clip, f[0], f[1], f[2]),
        );
        expect(estimateDistanceTiled(t, de, op)).toBeGreaterThan(0);
      }
    });
  }
});

describe("the cutoff contract composes with the max (test 6)", () => {
  const CUTOFFS = [0.02, 0.05, 0.1];

  it("estimateDistanceTiled: >= cutoff is exact, < cutoff means the full value is < cutoff", () => {
    const rng = mulberry32(601);
    const de = buildSurfaceDE(sierpinskiTetrahedron());
    const clip = sphereClip([2, 0, 0], 0.5);
    for (let i = 0; i < 80; i++) {
      const group = GROUPS3[Math.floor(rng() * GROUPS3.length)];
      for (const withClip of [false, true]) {
        const t = resolveTiling({ group, clip: withClip ? clip : undefined })!;
        // Near-hit points (distance < cutoff — the early-out regime) and
        // far points (exact regime) alike.
        const scale = rng() < 0.5 ? 0.4 : 8;
        const p: Vec3 = [
          (rng() * 2 - 1) * scale,
          (rng() * 2 - 1) * scale,
          (rng() * 2 - 1) * scale,
        ];
        const cutoff = CUTOFFS[Math.floor(rng() * CUTOFFS.length)];
        const short = estimateDistanceTiled(t, de, p, cutoff);
        const full = estimateDistanceTiled(t, de, p);
        if (short >= cutoff) {
          expect(short).toBe(full);
        } else {
          expect(full).toBeLessThan(cutoff);
        }
      }
    }
  });

  it("estimateDistanceRefinedTiled: the same contract, on the fold family too", () => {
    const rng = mulberry32(602);
    for (const de of [
      buildSurfaceDE(sierpinskiTetrahedron()),
      buildSurfaceDE(mandelboxKifs()),
    ]) {
      for (let i = 0; i < 60; i++) {
        const group = GROUPS3[Math.floor(rng() * GROUPS3.length)];
        const t = resolveTiling({ group })!;
        const scale = rng() < 0.5 ? 0.4 : 8;
        const p: Vec3 = [
          (rng() * 2 - 1) * scale,
          (rng() * 2 - 1) * scale,
          (rng() * 2 - 1) * scale,
        ];
        const cutoff = CUTOFFS[Math.floor(rng() * CUTOFFS.length)];
        const short = estimateDistanceRefinedTiled(t, de, p, cutoff);
        const full = estimateDistanceRefinedTiled(t, de, p);
        if (short >= cutoff) {
          expect(short).toBe(full);
        } else {
          expect(full).toBeLessThan(cutoff);
        }
      }
    }
  });
});

describe("4D slab routing (test 7)", () => {
  const de = buildSurfaceDE4(pentatope());
  const t = resolveTiling({ group: "a4" })!;
  const p: Vec4 = [0.3, 0.2, 0.1, 0.4];
  const lattice = resolveTiling(
    { kind: "lattice", cellScale: 1 },
    de.visibleBoundingRadius,
  );
  // A nonlinear fold set: the recursive spherefold pair the cover exists
  // for — its split+cover composition is the separate nonlinear slab work,
  // so the finite arm refuses it rather than admitting an unsound pair.
  const nonlinear: Transform[] = [
    {
      id: 0,
      position: [0.3, 0.1, 0],
      rotation: [0.3, 0.2, 0],
      scale: [0.12, 0.12, 0.12],
      w: { rotation: { xw: 0.45 } },
      variations: [{ type: "spherefold", weight: 0.9 }],
    },
    {
      id: 1,
      position: [-0.25, -0.2, 0.2],
      rotation: [0, 0.5, 0.1],
      scale: [0.11, 0.11, 0.11],
      w: { rotation: { yw: 0.4 } },
      variations: [{ type: "spherefold", weight: 1.1 }],
    },
  ];

  it("lattice tiling refuses any real slab, in every component", () => {
    const segments: Vec4[] = [
      [0.1, 0, 0, 0],
      [0, -0.2, 0, 0],
      [0, 0, 0.05, 0],
      [0, 0, 0, 0.3],
      [0.1, 0.1, 0.1, 0.1],
    ];
    for (const halfExtent of segments) {
      expect(() => estimateDistance4Tiled(lattice, de, p, halfExtent)).toThrow(
        /lattice/,
      );
      expect(() =>
        estimateDistance4RefinedTiled(lattice, de, p, 0.05, halfExtent),
      ).toThrow(/lattice/);
      expect(() =>
        estimateDistance4SampleTiled(lattice, de, p, halfExtent),
      ).toThrow(/lattice/);
    }
  });

  it("a nonlinear fold set answers the slab through the split-plus-cover composition", () => {
    const nonlinearDe = buildSurfaceDE4(nonlinear);
    const segments: Vec4[] = [
      [0.1, 0, 0, 0],
      [0, -0.2, 0, 0],
      [0, 0, 0.05, 0],
      [0, 0, 0, 0.3],
      [0.1, 0.1, 0.1, 0.1],
    ];
    for (const halfExtent of segments) {
      const value = estimateDistance4Tiled(t, nonlinearDe, p, halfExtent);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(value)).toBe(true);
      // Soundness bracket: the slab bound may not exceed the point bound at
      // any segment point. The cover's per-piece certificate is min_i
      // (DE(mid_i) - halfPiece), each mid_i the folded image of an original
      // segment point whose fold-once point estimate reads the same chamber
      // DE, so the slab estimate sits at or under every sampled point
      // estimate up to the fold's own wall allowance.
      for (const s of [-1, -0.5, 0, 0.5, 1]) {
        const at: Vec4 = [
          p[0] + s * halfExtent[0],
          p[1] + s * halfExtent[1],
          p[2] + s * halfExtent[2],
          p[3] + s * halfExtent[3],
        ];
        const atPoint = estimateDistance4Tiled(t, nonlinearDe, at, null);
        expect(value).toBeLessThanOrEqual(atPoint + 1e-5);
      }
      // The refined lane brackets the same way.
      const refinedValue = estimateDistance4RefinedTiled(
        t,
        nonlinearDe,
        p,
        0,
        halfExtent,
      );
      expect(refinedValue).toBeGreaterThanOrEqual(0);
      for (const s of [-1, 0, 1]) {
        const at: Vec4 = [
          p[0] + s * halfExtent[0],
          p[1] + s * halfExtent[1],
          p[2] + s * halfExtent[2],
          p[3] + s * halfExtent[3],
        ];
        const atPoint = estimateDistance4RefinedTiled(t, nonlinearDe, at, 0);
        expect(refinedValue).toBeLessThanOrEqual(atPoint + 1e-5);
      }
    }
  });

  it("the composed answer is the split's pieces each covered, evaluated independently", () => {
    // The composition identity: the tiled entry's answer is
    // min_j max(coverCert_j, clipSdf(mid_j) - halfLen_j) over the split's
    // pieces, where coverCert_j is the UNTILED public entry's own answer at
    // the piece (the cover routes inside it). Evaluated here with the
    // independent piece records — the plumbing the wrapper must not drift
    // from.
    const nonlinearDe = buildSurfaceDE4(nonlinear);
    const mandelDe = buildSurfaceDE4(mandelboxPair4());
    const lensBase = pentatope().map((t, id) => ({ ...t, id }));
    const lensedDe = buildSurfaceDE4(lensBase, mandelboxFinal4());
    const rng = mulberry32(711);
    for (let i = 0; i < 12; i++) {
      const de = [nonlinearDe, mandelDe, lensedDe][i % 3];
      const refined = i % 3 === 2;
      const group = GROUPS4[Math.floor(rng() * GROUPS4.length)];
      const tiling = resolveTiling({ group })!;
      const q: Vec4 = [
        (rng() * 2 - 1) * 2,
        (rng() * 2 - 1) * 2,
        (rng() * 2 - 1) * 2,
        (rng() * 2 - 1) * 2,
      ];
      const ext: Vec4 = [rng() * 0.3, rng() * 0.3, rng() * 0.3, rng() * 0.3];
      const pieces = tilingSlabPieces(tiling.info, q, ext);
      expect(pieces).not.toBeNull();
      let bound = Infinity;
      for (const piece of pieces!) {
        const inner = refined
          ? estimateDistance4Refined(de, piece.center, 0, piece.extent)
          : estimateDistance4(de, piece.center, piece.extent);
        if (inner < bound) bound = inner;
      }
      const expected = bound > 0 ? bound : 0;
      const actual = refined
        ? estimateDistance4RefinedTiled(tiling, de, q, 0, ext)
        : estimateDistance4Tiled(tiling, de, q, ext);
      expect(actual).toBeCloseTo(expected, 10);
    }
  });

  it("zero thickness is the fold-once point path, value for value, on the nonlinear systems", () => {
    const nonlinearDe = buildSurfaceDE4(nonlinear);
    const lensedDe = buildSurfaceDE4(
      pentatope().map((t, id) => ({ ...t, id })),
      mandelboxFinal4(),
    );
    for (const de of [nonlinearDe, lensedDe]) {
      expect(estimateDistance4Tiled(t, de, p, [0, 0, 0, 0])).toBe(
        estimateDistance4Tiled(t, de, p, null),
      );
      expect(estimateDistance4RefinedTiled(t, de, p, 0, [0, 0, 0, 0])).toBe(
        estimateDistance4RefinedTiled(t, de, p, 0, null),
      );
      const sample = estimateDistance4SampleTiled(t, de, p, null);
      const zeroSample = estimateDistance4SampleTiled(t, de, p, [0, 0, 0, 0]);
      expect(zeroSample.d).toBe(sample.d);
      expect(zeroSample.stride).toBe(sample.stride);
    }
  });

  it("the cutoff contract composes with the cover pieces", () => {
    const nonlinearDe = buildSurfaceDE4(nonlinear);
    const rng = mulberry32(712);
    for (let i = 0; i < 30; i++) {
      const group = GROUPS4[Math.floor(rng() * GROUPS4.length)];
      const tiling = resolveTiling({ group })!;
      const q: Vec4 = [
        (rng() * 2 - 1) * 2,
        (rng() * 2 - 1) * 2,
        (rng() * 2 - 1) * 2,
        (rng() * 2 - 1) * 2,
      ];
      const ext: Vec4 = [rng() * 0.3, rng() * 0.3, rng() * 0.3, rng() * 0.3];
      const cutoff = [0.02, 0.05, 0.1][Math.floor(rng() * 3)];
      const short = estimateDistance4RefinedTiled(
        tiling,
        nonlinearDe,
        q,
        cutoff,
        ext,
      );
      const full = estimateDistance4RefinedTiled(
        tiling,
        nonlinearDe,
        q,
        0,
        ext,
      );
      if (short >= cutoff) {
        expect(short).toBe(full);
      } else {
        expect(full).toBeLessThan(cutoff);
      }
    }
  });

  it("the clip narrows the composed cover per piece and never widens the answer", () => {
    const rng = mulberry32(713);
    const clip = sphereClip([0.4, -0.2, 0.3], 0.7);
    const nonlinearDe = buildSurfaceDE4(nonlinear);
    for (let i = 0; i < 30; i++) {
      const group = GROUPS4[Math.floor(rng() * GROUPS4.length)];
      const plain = resolveTiling({ group })!;
      const clipped = resolveTiling({ group, clip })!;
      const q: Vec4 = [
        (rng() * 2 - 1) * 2,
        (rng() * 2 - 1) * 2,
        (rng() * 2 - 1) * 2,
        (rng() * 2 - 1) * 2,
      ];
      const ext: Vec4 = [rng() * 0.3, rng() * 0.3, rng() * 0.3, rng() * 0.3];
      const without = estimateDistance4RefinedTiled(
        plain,
        nonlinearDe,
        q,
        0,
        ext,
      );
      const withClip = estimateDistance4RefinedTiled(
        clipped,
        nonlinearDe,
        q,
        0,
        ext,
      );
      expect(withClip).toBeGreaterThanOrEqual(without - 1e-12);
      const sample = estimateDistance4RefinedSampleTiled(
        clipped,
        nonlinearDe,
        q,
        0,
        ext,
      );
      expect(sample.d).toBeCloseTo(withClip, 12);
      expect(sample.stride).toBeGreaterThanOrEqual(0);
      expect(sample.stride).toBeLessThanOrEqual(sample.d + 1e-12);
    }
  });

  it("the core-wide refusals still hold under a finite group", () => {
    // A swirl final lens: the core has no slab certificate in this
    // coordinate frame, and tiling composes none for it.
    const swirlFinalDe = buildSurfaceDE4(
      pentatope().map((t, id) => ({ ...t, id })),
      swirlFinal4(),
    );
    const halfExtent: Vec4 = [0.1, 0, 0, 0];
    expect(() =>
      estimateDistance4Tiled(t, swirlFinalDe, p, halfExtent),
    ).toThrow(/slabSupported4/);
    expect(() =>
      estimateDistance4RefinedTiled(t, swirlFinalDe, p, 0.05, halfExtent),
    ).toThrow(/slabSupported4/);
    // A condensation shape: the carried solid's set distance needs its own
    // segment evaluator, tiled or not.
    const condensationDe = buildSurfaceDE4([
      {
        id: 0,
        position: [0.3, 0.1, 0],
        rotation: [0.3, 0.2, 0],
        scale: [0.3, 0.3, 0.3],
        w: { position: 0.2 },
        emitter: sphereClip([0, 0, 0], 0.4),
      },
    ]);
    expect(() =>
      estimateDistance4Tiled(t, condensationDe, p, halfExtent),
    ).toThrow(/slabSupported4/);
    expect(() =>
      estimateDistance4RefinedTiled(t, condensationDe, p, 0.05, halfExtent),
    ).toThrow(/slabSupported4/);
  });

  it("finite tiling with a segment-exact fold set answers the split", () => {
    const segments: Vec4[] = [
      [0.1, 0, 0, 0],
      [0, -0.2, 0, 0],
      [0, 0, 0.05, 0],
      [0, 0, 0, 0.3],
      [0.1, 0.1, 0.1, 0.1],
    ];
    for (const halfExtent of segments) {
      const value = estimateDistance4Tiled(t, de, p, halfExtent);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(value)).toBe(true);
      // Soundness bracket: the segment's distance is at most the distance
      // from any of its points, and the affine descent is near-exact on
      // both sides of that inequality, so the slab estimate cannot exceed
      // the point estimate along the segment by more than the fold's own
      // wall allowance.
      const point: Vec4 = [
        p[0] + halfExtent[0],
        p[1] + halfExtent[1],
        p[2] + halfExtent[2],
        p[3] + halfExtent[3],
      ];
      const atEndpoint = estimateDistance4Tiled(t, de, point, null);
      expect(value).toBeLessThanOrEqual(atEndpoint + 1e-5);
    }
  });

  it("the cutoff contract composes with the split", () => {
    const rng = mulberry32(702);
    for (let i = 0; i < 40; i++) {
      const group = GROUPS4[Math.floor(rng() * GROUPS4.length)];
      const tiling = resolveTiling({ group })!;
      const q: Vec4 = [
        (rng() * 2 - 1) * 2,
        (rng() * 2 - 1) * 2,
        (rng() * 2 - 1) * 2,
        (rng() * 2 - 1) * 2,
      ];
      const ext: Vec4 = [rng() * 0.3, rng() * 0.3, rng() * 0.3, rng() * 0.3];
      const cutoff = [0.02, 0.05, 0.1][Math.floor(rng() * 3)];
      const short = estimateDistance4RefinedTiled(tiling, de, q, cutoff, ext);
      const full = estimateDistance4RefinedTiled(tiling, de, q, 0, ext);
      if (short >= cutoff) {
        expect(short).toBe(full);
      } else {
        expect(full).toBeLessThan(cutoff);
      }
    }
  });

  it("the clip narrows per piece and never widens the answer", () => {
    const rng = mulberry32(703);
    const clip = sphereClip([0.4, -0.2, 0.3], 0.7);
    for (let i = 0; i < 40; i++) {
      const group = GROUPS4[Math.floor(rng() * GROUPS4.length)];
      const plain = resolveTiling({ group })!;
      const clipped = resolveTiling({ group, clip })!;
      const q: Vec4 = [
        (rng() * 2 - 1) * 2,
        (rng() * 2 - 1) * 2,
        (rng() * 2 - 1) * 2,
        (rng() * 2 - 1) * 2,
      ];
      const ext: Vec4 = [rng() * 0.3, rng() * 0.3, rng() * 0.3, rng() * 0.3];
      const without = estimateDistance4RefinedTiled(plain, de, q, 0, ext);
      const withClip = estimateDistance4RefinedTiled(clipped, de, q, 0, ext);
      expect(withClip).toBeGreaterThanOrEqual(without - 1e-12);
      // And the sample twin carries the same narrowing into both lanes.
      const sample = estimateDistance4RefinedSampleTiled(
        clipped,
        de,
        q,
        0,
        ext,
      );
      expect(sample.d).toBeCloseTo(withClip, 12);
      expect(sample.stride).toBeGreaterThanOrEqual(0);
      expect(sample.stride).toBeLessThanOrEqual(sample.d + 1e-12);
    }
  });

  it("null and zero are the point query, value for value", () => {
    expect(estimateDistance4Tiled(t, de, p, [0, 0, 0, 0])).toBe(
      estimateDistance4Tiled(t, de, p, null),
    );
    expect(estimateDistance4RefinedTiled(t, de, p, 0, [0, 0, 0, 0])).toBe(
      estimateDistance4RefinedTiled(t, de, p, 0, null),
    );
  });
});

describe("4D clip embedding — extruded through w (test 8)", () => {
  it("the clip term reads the folded point's xyz and drops w", () => {
    const rng = mulberry32(701);
    const de = buildSurfaceDE4(pentatope());
    const clip = sphereClip([0.4, -0.2, 0.3], 0.7);
    for (let i = 0; i < 60; i++) {
      const group = GROUPS4[Math.floor(rng() * GROUPS4.length)];
      const t = resolveTiling({ group, clip })!;
      const p: Vec4 = [
        (rng() * 2 - 1) * 2.5,
        (rng() * 2 - 1) * 2.5,
        (rng() * 2 - 1) * 2.5,
        (rng() * 2 - 1) * 2.5,
      ];
      const q = foldInto4(t.info, p);
      if (q === null) continue;
      const inner = estimateDistance4(de, q, null);
      expect(estimateDistance4Tiled(t, de, p)).toBe(
        Math.max(inner, shapeSdf(clip, q[0], q[1], q[2])),
      );
      expect(estimateDistance4RefinedTiled(t, de, p)).toBe(
        Math.max(
          estimateDistance4Refined(de, q),
          shapeSdf(clip, q[0], q[1], q[2]),
        ),
      );
    }
  });

  it("two in-chamber queries with equal xyz and different w read the same clip term", () => {
    // F4's roots genuinely carry w — the strongest case for the embedding.
    const info = TILING_GROUP_INFO.f4;
    const rng = mulberry32(702);
    const c = chamberPoint(info, rng);
    expect(isInChamber(info, c as Vec4)).toBe(true);
    const cShifted: Vec4 = [c[0], c[1], c[2], c[3] + 0.1];
    expect(isInChamber(info, cShifted)).toBe(true);
    // Both fold to themselves (in-chamber by construction).
    expect(foldInto4(info, c as Vec4)).toEqual(c);
    expect(foldInto4(info, cShifted)).toEqual(cShifted);

    // A clip placed 100 units off the xyz part: its term (~99) dominates
    // any inner distance, so the wrapper's value IS the clip term — and
    // the clip term depends only on xyz, so the two queries agree.
    const clip = sphereClip([c[0] + 100, c[1], c[2]], 1);
    const de = buildSurfaceDE4(pentatope());
    const t = resolveTiling({ group: "f4", clip })!;
    const want = shapeSdf(clip, c[0], c[1], c[2]);
    expect(estimateDistance4Tiled(t, de, c as Vec4)).toBe(want);
    expect(estimateDistance4Tiled(t, de, cShifted)).toBe(want);
    expect(estimateDistance4RefinedTiled(t, de, c as Vec4)).toBe(want);
    expect(estimateDistance4RefinedTiled(t, de, cShifted)).toBe(want);
  });
});

describe("forward family — decomposition identity only (test 9)", () => {
  const rng = mulberry32(801);
  const clip = sphereClip([0.4, -0.2, 0.3], 0.7);

  it("estimateEscapeDistanceTiled on the canonical mandelbox", () => {
    const de = buildEscapeDE([canonicalMandelbox()]);
    for (let i = 0; i < 40; i++) {
      const group = GROUPS3[Math.floor(rng() * GROUPS3.length)];
      for (const withClip of [false, true]) {
        const t = resolveTiling({ group, clip: withClip ? clip : undefined })!;
        const p: Vec3 = [
          (rng() * 2 - 1) * 2.5,
          (rng() * 2 - 1) * 2.5,
          (rng() * 2 - 1) * 2.5,
        ];
        const maxIterations = rng() < 0.5 ? 30 : 12;
        const q = foldInto3(t.info, p);
        if (q === null) continue;
        const inner = estimateEscapeDistance(de, q, maxIterations, null);
        const clipTerm = withClip ? shapeSdf(clip, q[0], q[1], q[2]) : 0;
        expect(estimateEscapeDistanceTiled(t, de, p, maxIterations, null)).toBe(
          Math.max(inner, clipTerm),
        );
      }
    }
  });

  it("estimateBulbDistanceTiled on a shipped mandelbulb preset", () => {
    const de = buildBulbDE(mandelbulbClassic());
    for (let i = 0; i < 40; i++) {
      const group = GROUPS3[Math.floor(rng() * GROUPS3.length)];
      for (const withClip of [false, true]) {
        const t = resolveTiling({ group, clip: withClip ? clip : undefined })!;
        const p: Vec3 = [
          (rng() * 2 - 1) * 2.5,
          (rng() * 2 - 1) * 2.5,
          (rng() * 2 - 1) * 2.5,
        ];
        const maxIterations = rng() < 0.5 ? 16 : 8;
        const q = foldInto3(t.info, p);
        if (q === null) continue;
        const inner = estimateBulbDistance(de, q, maxIterations);
        const clipTerm = withClip ? shapeSdf(clip, q[0], q[1], q[2]) : 0;
        expect(estimateBulbDistanceTiled(t, de, p, maxIterations)).toBe(
          Math.max(inner, clipTerm),
        );
      }
    }
  });

  it("estimateEscapeDistance4Tiled on a w-mixing chain", () => {
    const de = buildEscapeDE4([
      canonicalMandelbox(),
      canonicalMandelbox({ id: 1, w: { rotation: { xw: 0.3 } } }),
    ]);
    for (let i = 0; i < 40; i++) {
      const group = GROUPS4[Math.floor(rng() * GROUPS4.length)];
      for (const withClip of [false, true]) {
        const t = resolveTiling({ group, clip: withClip ? clip : undefined })!;
        const p: Vec4 = [
          (rng() * 2 - 1) * 2.5,
          (rng() * 2 - 1) * 2.5,
          (rng() * 2 - 1) * 2.5,
          (rng() * 2 - 1) * 2.5,
        ];
        const maxIterations = rng() < 0.5 ? 30 : 12;
        const q = foldInto4(t.info, p);
        if (q === null) continue;
        const inner = estimateEscapeDistance4(de, q, maxIterations, null);
        const clipTerm = withClip ? shapeSdf(clip, q[0], q[1], q[2]) : 0;
        expect(
          estimateEscapeDistance4Tiled(t, de, p, maxIterations, null),
        ).toBe(Math.max(inner, clipTerm));
      }
    }
  });
});

describe("mirrored lattice estimator composition", () => {
  const clip = sphereClip([0.25, -0.1, 0.2], 0.8);

  it("applies x/z mirror, certified ball, and clip to inverse 3D plain/refined cores", () => {
    const de = buildSurfaceDE(sierpinskiTetrahedron());
    const t = resolveTiling(
      { kind: "lattice", cellScale: 1.75, clip },
      de.visibleBoundingRadius,
    );
    const rng = mulberry32(0x1a13);
    for (let i = 0; i < 100; i++) {
      const p: Vec3 = [
        (rng() - 0.5) * 30,
        (rng() - 0.5) * 6,
        (rng() - 0.5) * 30,
      ];
      const q = foldLattice3(p, t.h, [0, 0, 0]);
      const ball = Math.hypot(q[0], q[1], q[2]) - t.radius;
      const clipTerm = shapeSdf(clip, q[0], q[1], q[2]);
      expect(estimateDistanceTiled(t, de, p)).toBe(
        Math.max(estimateDistance(de, q), ball, clipTerm),
      );
      expect(estimateDistanceRefinedTiled(t, de, p)).toBe(
        Math.max(estimateDistanceRefined(de, q), ball, clipTerm),
      );
    }
  });

  it("has no seam status or false zero: exact and adjacent walls evaluate ordinary content", () => {
    const fixed: Vec3 = [0.34, 0.06, 0.21];
    const de = buildSurfaceDE(pointAttractor(fixed));
    const t = resolveTiling(
      { kind: "lattice", cellScale: 1.5 },
      de.visibleBoundingRadius,
    );
    for (const axis of [0, 2] as const) {
      for (const wall of [-t.h, t.h]) {
        const at: Vec3 = [0, fixed[1], 0];
        at[axis] = wall;
        at[axis === 0 ? 2 : 0] = fixed[axis === 0 ? 2 : 0];
        const value = estimateDistanceTiled(t, de, at);
        expect(value).toBeGreaterThan(1e-3);
        for (const delta of [-1e-9, 1e-9]) {
          const adjacent: Vec3 = [...at];
          adjacent[axis] += delta;
          expect(estimateDistanceTiled(t, de, adjacent)).toBeCloseTo(value, 7);
        }
      }
    }
  });

  it("applies x/z/w mirror and the full visible 4D ball to both inverse entries", () => {
    const de = buildSurfaceDE4(pentatope());
    const t = resolveTiling(
      { kind: "lattice", cellScale: 2, clip },
      de.visibleBoundingRadius,
    );
    const rng = mulberry32(0x1a14);
    for (let i = 0; i < 80; i++) {
      const p: Vec4 = [
        (rng() - 0.5) * 20,
        (rng() - 0.5) * 5,
        (rng() - 0.5) * 20,
        (rng() - 0.5) * 20,
      ];
      const q = foldLattice4(p, t.h, [0, 0, 0, 0]);
      const ball = Math.hypot(q[0], q[1], q[2], q[3]) - t.radius;
      const clipTerm = shapeSdf(clip, q[0], q[1], q[2]);
      expect(estimateDistance4Tiled(t, de, p)).toBe(
        Math.max(estimateDistance4(de, q), ball, clipTerm),
      );
      expect(estimateDistance4RefinedTiled(t, de, p)).toBe(
        Math.max(estimateDistance4Refined(de, q), ball, clipTerm),
      );
    }
  });

  it("keeps inverse/forward families on the same lattice wrapper", () => {
    const inverse = buildSurfaceDE(mandelboxKifs());
    const escape = buildEscapeDE([canonicalMandelbox()]);
    const bulb = buildBulbDE(mandelbulbClassic());
    const escape4 = buildEscapeDE4([
      canonicalMandelbox(),
      canonicalMandelbox({ id: 1, w: { rotation: { xw: 0.3 } } }),
    ]);
    const rows = [
      {
        de: inverse,
        radius: inverse.visibleBoundingRadius,
        core: (q: Vec3) => estimateDistance(inverse, q),
        wrapped: (t: ReturnType<typeof resolveTiling>, p: Vec3) =>
          estimateDistanceTiled(t!, inverse, p),
      },
      {
        de: escape,
        radius: escape.boundingRadius,
        core: (q: Vec3) => estimateEscapeDistance(escape, q),
        wrapped: (t: ReturnType<typeof resolveTiling>, p: Vec3) =>
          estimateEscapeDistanceTiled(t!, escape, p),
      },
      {
        de: bulb,
        radius: bulb.boundingRadius,
        core: (q: Vec3) => estimateBulbDistance(bulb, q),
        wrapped: (t: ReturnType<typeof resolveTiling>, p: Vec3) =>
          estimateBulbDistanceTiled(t!, bulb, p),
      },
    ];
    const p: Vec3 = [-7.3, 0.2, 8.4];
    for (const row of rows) {
      const t = resolveTiling({ kind: "lattice", cellScale: 1.4 }, row.radius);
      const q = foldLattice3(p, t.h, [0, 0, 0]);
      expect(row.wrapped(t, p)).toBe(
        Math.max(row.core(q), Math.hypot(q[0], q[1], q[2]) - t.radius),
      );
    }

    const t4 = resolveTiling(
      { kind: "lattice", cellScale: 1.4 },
      escape4.boundingRadius,
    );
    const p4: Vec4 = [-7.3, 0.2, 8.4, -4.8];
    const q4 = foldLattice4(p4, t4.h, [0, 0, 0, 0]);
    expect(estimateEscapeDistance4Tiled(t4, escape4, p4)).toBe(
      Math.max(
        estimateEscapeDistance4(escape4, q4),
        Math.hypot(q4[0], q4[1], q4[2], q4[3]) - t4.radius,
      ),
    );
  });

  it("folds a genuine inverse-rotated xw slice query before evaluating w", () => {
    const de = buildSurfaceDE4(pentatope());
    const t = resolveTiling(
      { kind: "lattice", cellScale: 1.3 },
      de.visibleBoundingRadius,
    );
    const angle = 0.63;
    const w0 = 0.37;
    const p: Vec3 = [4.2, -0.15, -3.1];
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const attractorQuery: Vec4 = [
      c * p[0] + s * w0,
      p[1],
      p[2],
      -s * p[0] + c * w0,
    ];
    const folded = foldLattice4(attractorQuery, t.h, [0, 0, 0, 0]);
    expect(estimateDistance4Tiled(t, de, attractorQuery)).toBe(
      Math.max(
        estimateDistance4(de, folded),
        Math.hypot(folded[0], folded[1], folded[2], folded[3]) - t.radius,
      ),
    );
    // Omitting w repetition produces a different query for this pose.
    expect(folded[3]).not.toBeCloseTo(attractorQuery[3], 10);
  });

  it("keeps the existing 4D slab refusal for the lattice arm", () => {
    const de = buildSurfaceDE4(pentatope());
    const t = resolveTiling(
      { kind: "lattice", cellScale: 1 },
      de.visibleBoundingRadius,
    );
    expect(() =>
      estimateDistance4Tiled(t, de, [0.1, 0.2, 0.3, 0.4], [0, 0, 0, 0.1]),
    ).toThrow(/segment|slab|polyline/);
  });
});

describe("finite tiling beneath Balloon", () => {
  it("bounds every explicit 3D reflection image and its echo using the origin ball", () => {
    for (const group of GROUPS3) {
      const tiling = resolveTiling({ group })!;
      const rng = mulberry32(731 + tiling.info.order);
      const raw = chamberPoint(tiling.info, rng);
      const fixed = raw.map((v) => (1.5 * v) / Math.hypot(...raw)) as Vec3;
      const de = buildSurfaceDE(pointAttractor(fixed));
      const radius = surfaceOriginVisibleRadius(de);
      // A fitted ball around the single canonical point cannot enclose its
      // reflected images. This fixture would expose that integration error.
      expect(radius).toBeGreaterThan(balloonBall(de).radius * 100);
      const orbit: number[][] = [];
      enumerateOrbit(tiling.info, fixed, orbit);
      for (const rMult of [0.35, 0.9, 1.6]) {
        const b = buildBalloonFromBall({ center: [0, 0, 0], radius }, rMult);
        const echo = orbit.map((q) => invertBalloon(b, q as Vec3));
        const union = [...orbit, ...echo];
        let shellWins = 0;
        let sourceWins = 0;
        for (const point of union) {
          const q = point as Vec3;
          const sample = estimateBalloonDistance(
            (d, p, cutoff) =>
              estimateDistanceRefinedTiled(tiling, d, p, cutoff),
            de,
            b,
            q,
          );
          expect(sample.d).toBeLessThan(1e-7);
          if (sample.shell) shellWins++;
          else sourceWins++;
        }
        expect(shellWins).toBeGreaterThan(0);
        expect(sourceWins).toBeGreaterThan(0);
        for (let i = 0; i < 25; i++) {
          const q = [0, 1, 2].map(() => (2 * rng() - 1) * 4) as Vec3;
          const sample = estimateBalloonDistance(
            (d, p, cutoff) =>
              estimateDistanceRefinedTiled(tiling, d, p, cutoff),
            de,
            b,
            q,
          );
          expect(sample.d).toBeLessThanOrEqual(distToSet(q, union) + 1e-8);
        }
      }
    }
  });

  it("slices the rotated 4D reflected set before inversion, and rejects invert-in-4D as the same object", () => {
    const rotor = rotationMatrix4({ xw: 0.47, yz: 0.21 });
    const apply = (q: Vec4): Vec4 =>
      [0, 1, 2, 3].map(
        (i) =>
          rotor[4 * i] * q[0] +
          rotor[4 * i + 1] * q[1] +
          rotor[4 * i + 2] * q[2] +
          rotor[4 * i + 3] * q[3],
      ) as Vec4;
    const lift = (q: Vec4): Vec4 =>
      [0, 1, 2, 3].map(
        (i) =>
          rotor[i] * q[0] +
          rotor[4 + i] * q[1] +
          rotor[8 + i] * q[2] +
          rotor[12 + i] * q[3],
      ) as Vec4;
    for (const group of GROUPS4) {
      const tiling = resolveTiling({ group })!;
      const rng = mulberry32(927 + tiling.info.order);
      const raw = chamberPoint(tiling.info, rng);
      const fixed = raw.map((v) => (1.5 * v) / Math.hypot(...raw)) as Vec4;
      const de = buildSurfaceDE4(
        pointAttractor(fixed.slice(0, 3) as Vec3).map((t) => ({
          ...t,
          w: { position: 0.9 * fixed[3], scale: 0.1 },
        })),
      );
      const orbit: number[][] = [];
      enumerateOrbit(tiling.info, fixed, orbit);
      const posed = orbit.map((q) => apply(q as Vec4));
      const w0 = posed[0][3];
      expect(Math.abs(w0)).toBeGreaterThan(0.1);
      const slice = posed
        .filter((q) => Math.abs(q[3] - w0) < 1e-9)
        .map((q) => q.slice(0, 3) as Vec3);
      const b = buildBalloonFromBall(
        { center: [0, 0, 0], radius: surfaceOriginVisibleRadius(de) },
        1.6,
      );
      const echo = slice.map((q) => invertBalloon(b, q));
      const union = [...slice, ...echo];
      const estimate = (p: Vec3) =>
        estimateBalloonDistance4(
          (d, q, cutoff) =>
            estimateDistance4RefinedTiled(tiling, d, lift(q), cutoff),
          de,
          b,
          p,
          w0,
        );
      for (const q of union) expect(estimate(q).d).toBeLessThan(1e-7);
      let wrongOrderDifferences = 0;
      for (let i = 0; i < 30; i++) {
        const p = [0, 1, 2].map(() => (2 * rng() - 1) * 4) as Vec3;
        const correct = estimate(p).d;
        expect(correct).toBeLessThanOrEqual(distToSet(p, union) + 1e-8);
        const q = lift([...p, w0]);
        const scale = Math.hypot(...q) / b.rho;
        const qInverted = q.map((v) => (v * b.R * b.R) / norm2(q)) as Vec4;
        const wrong = Math.min(
          estimateDistance4RefinedTiled(tiling, de, q),
          scale * estimateDistance4RefinedTiled(tiling, de, qInverted),
        );
        if (Math.abs(wrong - correct) > 1e-3) wrongOrderDifferences++;
      }
      expect(wrongOrderDifferences).toBeGreaterThan(10);
    }
  });

  it("preserves cutoff and strict attribution through clipped 3D/4D paired samples", () => {
    for (const dimension of [3, 4]) {
      const tiling = resolveTiling({
        group: dimension === 3 ? "a3" : "a4",
        clip: sphereClip([0.4, -0.1, 0.3], 0.65),
      })!;
      const de3 = buildSurfaceDE(sierpinskiTetrahedron());
      const de4 = buildSurfaceDE4(pentatope());
      const b = buildBalloonFromBall(
        {
          center: [0, 0, 0],
          radius: surfaceOriginVisibleRadius(dimension === 3 ? de3 : de4),
        },
        0.9,
      );
      const rng = mulberry32(1900 + dimension);
      for (let i = 0; i < 40; i++) {
        const p = [0, 1, 2].map(() => (2 * rng() - 1) * 3) as Vec3;
        const scalar = (cutoff: number) =>
          dimension === 3
            ? estimateBalloonDistance(
                (d, q, c) => estimateDistanceRefinedTiled(tiling, d, q, c),
                de3,
                b,
                p,
                cutoff,
              )
            : estimateBalloonDistance4(
                (d, q, c) => estimateDistance4RefinedTiled(tiling, d, q, c),
                de4,
                b,
                p,
                0.31,
                cutoff,
              );
        const full = scalar(0);
        for (const cutoff of [0, 0.01, 0.3]) {
          const actual = scalar(cutoff);
          if (actual.d >= cutoff) expect(actual.d).toBe(full.d);
          else expect(full.d).toBeLessThan(cutoff + 1e-12);
          const paired =
            dimension === 3
              ? estimateBalloonDistanceSample(
                  (d, q, c) =>
                    estimateDistanceRefinedSampleTiled(tiling, d, q, c),
                  de3,
                  b,
                  p,
                  cutoff,
                )
              : estimateBalloonDistance4Sample(
                  (d, q, c) =>
                    estimateDistance4RefinedSampleTiled(tiling, d, q, c),
                  de4,
                  b,
                  p,
                  0.31,
                  cutoff,
                );
          expect(paired.d).toBe(actual.d);
          expect(paired.shell).toBe(actual.shell);
          expect(paired.stride).toBe(actual.d);
        }
        if (dimension === 3) {
          expect(estimateDistanceSampleTiled(tiling, de3, p).d).toBe(
            estimateDistanceTiled(tiling, de3, p),
          );
        } else {
          const q: Vec4 = [...p, 0.31];
          expect(estimateDistance4SampleTiled(tiling, de4, q).d).toBe(
            estimateDistance4Tiled(tiling, de4, q),
          );
        }
      }
      if (dimension === 4) {
        // The finite arm's slab now routes through the split for a
        // segment-exact fold set (pentatope is affine), so the sample
        // twins answer and agree with the scalar entry; the refusals are
        // the lattice arm's and the nonlinear fold set's, tested in the
        // 4D slab routing suite.
        const q: Vec4 = [0.3, -0.2, 0.5, 0.31];
        const ext: Vec4 = [0, 0, 0, 0.1];
        expect(estimateDistance4SampleTiled(tiling, de4, q, ext).d).toBe(
          estimateDistance4Tiled(tiling, de4, q, ext),
        );
        expect(
          estimateDistance4RefinedSampleTiled(tiling, de4, q, 0, ext).d,
        ).toBe(estimateDistance4RefinedTiled(tiling, de4, q, 0, ext));
      }
    }
  });
});

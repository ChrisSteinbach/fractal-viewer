import { type Vec4, clamp } from "../shape/vec";
import type { SurfaceDE4 } from "../bounds/surface-de-state-4d";
import { condensationTerm4 } from "../shape/condensation-de";
import {
  pureBoxfoldPair4,
  nearestDistance4,
  map4,
  pureMandelboxPair4,
  pureSpherefoldPair4,
  boxfoldFinal4,
  jitteredQueries,
  nearestSegmentDistance4,
  validityQueries,
  spherefoldFinal4,
  mandelboxFinal4,
} from "./surface-de-4d.fixture";
import { buildSurfaceDE4 } from "./surface-de-build-4d";
import {
  SURFACE_FOLD_BOXFOLD,
  SURFACE_FOLD_SPHEREFOLD,
  SURFACE_FOLD_BEAM_WIDTH,
} from "../bounds/surface-de-state";
import { runChaosGame4 } from "../chaos/chaos-game-4d";
import { toTransform4 } from "../shape/affine4";
import { mulberry32 } from "../shape/rng";
import {
  estimateDistance4,
  estimateDistance4Refined,
  slabExact4,
  slabSupported4,
  SLAB_COVER_PIECES,
} from "./surface-de-4d";
import type { Transform, SymmetryParams } from "../shape/types";
import {
  type FoldFrontierCandidate4,
  setFoldFrontierTap4,
} from "./surface-de-fold-4d";
import { pentatope } from "../examples/presets-flakes";
import {
  SPHERE_FOLD_MIN_RADIUS,
  SPHERE_FOLD_FIXED_RADIUS,
  BOX_FOLD_LIMIT,
} from "../shape/variation-folds";

/** Gauss-Jordan inverse of a row-major 4x4 — the forward affine the sampler
 * needs, derived from the DE map's own `invM` (the DE stores inverses). */
function inverse4x4(m: number[]): number[] {
  const a = m.map((_v, r) =>
    Array.from({ length: 4 }, (_c, i) => m[r * 4 + i]).concat(
      r === 0 ? 1 : 0,
      r === 1 ? 1 : 0,
      r === 2 ? 1 : 0,
      r === 3 ? 1 : 0,
    ),
  );
  for (let col = 0; col < 4; col++) {
    let pivot = col;
    for (let r = col + 1; r < 4; r++) {
      if (Math.abs(a[r][col]) > Math.abs(a[pivot][col])) pivot = r;
    }
    [a[col], a[pivot]] = [a[pivot], a[col]];
    const d = a[col][col];
    for (let c = 0; c < 8; c++) a[col][c] /= d;
    for (let r = 0; r < 4; r++) {
      if (r === col) continue;
      const f = a[r][col];
      for (let c = 0; c < 8; c++) a[r][c] -= f * a[col][c];
    }
  }
  const out = new Array<number>(16);
  for (let r = 0; r < 4; r++)
    for (let c = 0; c < 4; c++) out[r * 4 + c] = a[r][c + 4];
  return out;
}

/** The forward affine of a DE map, from its stored inverse: M = invM⁻¹,
 * t = −M·invT. */
function forwardAffine4(map: { invM: number[]; invT: Vec4 }): {
  m: number[];
  t: Vec4;
} {
  const m = inverse4x4(map.invM);
  const t: Vec4 = [0, 0, 0, 0];
  for (let r = 0; r < 4; r++) {
    t[r] = -(
      m[r * 4] * map.invT[0] +
      m[r * 4 + 1] * map.invT[1] +
      m[r * 4 + 2] * map.invT[2] +
      m[r * 4 + 3] * map.invT[3]
    );
  }
  return { m, t };
}

/** Sample points on the band union, in the condensation placement order the
 * descent inverts: the emitter's 4D affine places the flat C0 shape (level
 * 0), and each recursive map's forward word `w · boxfold4(M·q + t)` carries
 * it one level up (the 4D boxfold folds w like x/y/z). Nearest 4D distance
 * to these samples is an UPPER bound of the true band distance. */
function bandUnionSamples4(
  de: SurfaceDE4,
  minDepth: number,
  maxDepth: number,
  perMap: number,
): Vec4[] {
  const golden = Math.PI * (3 - Math.sqrt(5));
  const shapeAtW0: Vec4[] = [];
  for (let k = 0; k < perMap; k++) {
    const y = 1 - (2 * (k + 0.5)) / perMap;
    const rad = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = golden * k;
    shapeAtW0.push([
      0.35 * Math.cos(theta) * rad,
      0.35 * y,
      0.35 * Math.sin(theta) * rad,
      0,
    ]);
  }
  const emitter = de.condensation!.emitters[0];
  // The emitter's forward affine from its stored inverse (same dance as the
  // maps'): M = inv(invM), t = −M·invT.
  const emM = inverse4x4(emitter.invM);
  const emT: Vec4 = [0, 0, 0, 0];
  for (let r = 0; r < 4; r++) {
    emT[r] = -(
      emM[r * 4] * emitter.invT[0] +
      emM[r * 4 + 1] * emitter.invT[1] +
      emM[r * 4 + 2] * emitter.invT[2] +
      emM[r * 4 + 3] * emitter.invT[3]
    );
  }
  const apply = (m: number[], t: Vec4, p: Vec4): Vec4 => [
    m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + m[3] * p[3] + t[0],
    m[4] * p[0] + m[5] * p[1] + m[6] * p[2] + m[7] * p[3] + t[1],
    m[8] * p[0] + m[9] * p[1] + m[10] * p[2] + m[11] * p[3] + t[2],
    m[12] * p[0] + m[13] * p[1] + m[14] * p[2] + m[15] * p[3] + t[3],
  ];
  const points: Vec4[] = [];
  let current = shapeAtW0.map((s) => apply(emM, emT, s));
  const cap = Math.min(maxDepth, 2);
  const fold = (v: number, wall: number): number =>
    2 * clamp(v, -wall, wall) - v;
  for (let level = 0; level <= cap; level++) {
    if (level >= minDepth) points.push(...current);
    if (level === cap) break;
    const next: Vec4[] = [];
    for (const map of de.maps) {
      const fwd = forwardAffine4(map);
      const wall = map.foldRadii.wall;
      for (const q0 of current) {
        const q1 = apply(fwd.m, fwd.t, q0);
        const wgt = map.foldSigma / map.sigmaMin;
        next.push([
          wgt * fold(q1[0], wall),
          wgt * fold(q1[1], wall),
          wgt * fold(q1[2], wall),
          wgt * fold(q1[3], wall),
        ]);
      }
    }
    current = next;
  }
  return points;
}

/** Nearest distance from `p` to a 4D point set. */
function nearestToPoints4(points: Vec4[], p: Vec4): number {
  let best = Infinity;
  for (const s of points) {
    const d2 =
      (s[0] - p[0]) * (s[0] - p[0]) +
      (s[1] - p[1]) * (s[1] - p[1]) +
      (s[2] - p[2]) * (s[2] - p[2]) +
      (s[3] - p[3]) * (s[3] - p[3]);
    if (d2 < best) best = d2;
  }
  return Math.sqrt(best);
}

/** Brute-force LOWER bound of the distance to a finite condensation band's
 * union, one dimension up ({@link surface-de.test.ts} `bruteBandDistance3`):
 * an exhaustive DFS over every (map, fold-branch) INVERSE path — no beam,
 * no floors, no prunes, no last-level gating — folding ONLY the band's own
 * C0 terms at every node whose depth the band enables (the same
 * `condensationTerm4` data the descent folds). The 4D boxfold's 81 exact
 * preimage branches per level, each branch's sigma the map's own
 * `foldSigma` (the axis fold is an isometry). The branch enumeration is a
 * SUPERSET of the true preimage tree, so the result never exceeds the true
 * band distance: the direction the no-phantom pin needs. */
function bruteBandDistance4(de: SurfaceDE4, p: Vec4): number {
  const condensation = de.condensation!;
  const band = condensation.depthBand;
  let best = Infinity;
  const walk = (q: Vec4, scale: number, depth: number): void => {
    const term = condensationTerm4(
      condensation,
      depth,
      scale,
      q[0],
      q[1],
      q[2],
      q[3],
    );
    if (term < best) best = term;
    if (depth >= band.maxDepth) return;
    for (const map of de.maps) {
      const wall2 = 2 * map.foldRadii.wall;
      const u: Vec4 = [
        q[0] * map.foldInvW,
        q[1] * map.foldInvW,
        q[2] * map.foldInvW,
        q[3] * map.foldInvW,
      ];
      const per = (v: number, s: number): number =>
        s === 0 ? v : s === 1 ? wall2 - v : -wall2 - v;
      for (let sx = 0; sx < 3; sx++) {
        for (let sy = 0; sy < 3; sy++) {
          for (let sz = 0; sz < 3; sz++) {
            for (let sw = 0; sw < 3; sw++) {
              const cx = per(u[0], sx);
              const cy = per(u[1], sy);
              const cz = per(u[2], sz);
              const cw = per(u[3], sw);
              const im = map.invM;
              const it = map.invT;
              const img: Vec4 = [
                im[0] * cx + im[1] * cy + im[2] * cz + im[3] * cw + it[0],
                im[4] * cx + im[5] * cy + im[6] * cz + im[7] * cw + it[1],
                im[8] * cx + im[9] * cy + im[10] * cz + im[11] * cw + it[2],
                im[12] * cx + im[13] * cy + im[14] * cz + im[15] * cw + it[3],
              ];
              walk(img, scale * map.foldSigma, depth + 1);
            }
          }
        }
      }
    }
  };
  walk(p, 1, 0);
  return best;
}

describe("estimateDistance4 / estimateDistance4Refined validity on a pure-boxfold-4D system", () => {
  it("keeps both estimators below the brute-force nearest cloud distance, jittered and uniform probes alike", () => {
    const transforms = pureBoxfoldPair4();
    const de = buildSurfaceDE4(transforms);
    expect(de.maps[0].foldKind).toBe(SURFACE_FOLD_BOXFOLD);
    expect(de.maps[1].foldKind).toBe(SURFACE_FOLD_BOXFOLD);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      20000,
      mulberry32(101),
    );
    const R = de.boundingRadius;
    const rng = mulberry32(202);
    const probes: Vec4[] = [];
    for (let i = 0; i < 150; i++) {
      const idx = Math.floor(rng() * cloud.count);
      probes.push([
        cloud.positions[idx * 3] + (rng() - 0.5) * 0.3,
        cloud.positions[idx * 3 + 1] + (rng() - 0.5) * 0.3,
        cloud.positions[idx * 3 + 2] + (rng() - 0.5) * 0.3,
        cloud.w[idx] + (rng() - 0.5) * 0.3,
      ]);
    }
    for (let i = 0; i < 100; i++) {
      probes.push([
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
      ]);
    }
    for (const p of probes) {
      const nearest = nearestDistance4(cloud, p);
      expect(estimateDistance4(de, p)).toBeLessThanOrEqual(nearest + 1e-9);
      expect(estimateDistance4Refined(de, p)).toBeLessThanOrEqual(
        nearest + 1e-9,
      );
    }
  });

  it("stays within 0.02R of the attractor for points sampled exactly on it (no erosion)", () => {
    const transforms = pureBoxfoldPair4();
    const de = buildSurfaceDE4(transforms);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      20000,
      mulberry32(101),
    );
    const R = de.boundingRadius;
    for (let i = 0; i < 50; i++) {
      const idx = (i * 337) % cloud.count;
      const p: Vec4 = [
        cloud.positions[idx * 3],
        cloud.positions[idx * 3 + 1],
        cloud.positions[idx * 3 + 2],
        cloud.w[idx],
      ];
      expect(estimateDistance4Refined(de, p)).toBeLessThanOrEqual(0.02 * R);
    }
  });

  it("has zero void false hits: the refined estimate never dips below 0.01R once the true distance clears 0.15R", () => {
    const transforms = pureBoxfoldPair4();
    const de = buildSurfaceDE4(transforms);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      20000,
      mulberry32(101),
    );
    const R = de.boundingRadius;
    const rng = mulberry32(303);
    let voidProbes = 0;
    for (let i = 0; i < 150; i++) {
      const p: Vec4 = [
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
      ];
      const nearest = nearestDistance4(cloud, p);
      if (nearest <= 0.15 * R) continue;
      voidProbes++;
      expect(estimateDistance4Refined(de, p)).toBeGreaterThanOrEqual(0.01 * R);
    }
    expect(voidProbes).toBeGreaterThan(0);
  });

  it("stops the fold frontier at a finite band's last level: certified against the band union, no phantom past it", () => {
    // The 4D fold frontier's port of the affine last-level rule, one
    // dimension up of the 3D pin: with a finite band the descent must end
    // at the last level whose children carry an enabled C0 — every term
    // past it speaks for the plain attractor, which read as phantom surface
    // in the band's voids. The forward-sampled band union (an upper bound
    // of the true distance — the display must never exceed it) and the
    // exhaustive lower-bound walk (bruteBandDistance4 — where it clears a
    // margin the band is provably empty, so the display must stay positive)
    // are the independent oracles, both dimensions sharing the contract.
    const emitter = {
      parts: [
        {
          primitive: { kind: "sphere" as const, radius: 0.35 },
          combine: "union" as const,
        },
      ],
    };
    const transforms: Transform[] = [
      ...pureBoxfoldPair4(),
      map4({
        id: 7,
        position: [0.9, -0.2, 0.1],
        scale: [0.6, 0.6, 0.6],
        w: { position: 0.2 },
        emitter,
      }),
    ];
    const de = buildSurfaceDE4(
      transforms,
      null,
      { order: 1, plane: "xz" },
      {
        condensationDepthBand: { minDepth: 1, maxDepth: 1 },
      },
    );
    expect(de.maps).toHaveLength(2);
    expect(de.condensation?.emitters).toHaveLength(1);
    const samples = bandUnionSamples4(de, 1, 1, 700);
    expect(samples.length).toBeGreaterThan(1000);

    const rng = mulberry32(0xba14);
    const probes: Vec4[] = [];
    for (let i = 0; i < 30; i++) {
      probes.push([
        (rng() - 0.5) * 2.4,
        (rng() - 0.5) * 2.4,
        (rng() - 0.5) * 2.4,
        (rng() - 0.5) * 2.4,
      ]);
    }
    // Jittered points near the union: the tightest no-miss probes.
    for (let i = 0; i < 10; i++) {
      const s = samples[Math.floor(rng() * samples.length)];
      probes.push([
        s[0] + (rng() - 0.5) * 0.04,
        s[1] + (rng() - 0.5) * 0.04,
        s[2] + (rng() - 0.5) * 0.04,
        s[3] + (rng() - 0.5) * 0.04,
      ]);
    }
    // Exact sample points, ON the placed surface: the hit signal's probes.
    for (let i = 0; i < 5; i++) {
      probes.push([...samples[Math.floor(rng() * samples.length)]] as Vec4);
    }
    // Points on the plain attractor's deep structure, far from the band's
    // level-1 pieces: the phantom's home (the pre-fix descent followed
    // these past the band's last level and read their ball certificates).
    const attractor = runChaosGame4(
      transforms.filter((t) => !t.emitter).map(toTransform4),
      12000,
      mulberry32(0xaffec7),
    );
    let nearAttractor = 0;
    for (let i = 0; i < 400 && nearAttractor < 20; i++) {
      const idx = Math.floor(rng() * attractor.count);
      const p: Vec4 = [
        attractor.positions[idx * 3],
        attractor.positions[idx * 3 + 1],
        attractor.positions[idx * 3 + 2],
        attractor.w[idx],
      ];
      if (nearestToPoints4(samples, p) > 0.15) {
        probes.push(p);
        nearAttractor++;
      }
    }

    let voidChecks = 0;
    let hitChecks = 0;
    for (const p of probes) {
      const upper = nearestToPoints4(samples, p);
      const lower = bruteBandDistance4(de, p);
      // No miss: the display is a lower bound on the band union.
      if (estimateDistance4(de, p) > upper + 1e-9) {
        console.log(
          "MISS4:",
          p.map((v) => v.toFixed(4)).join(","),
          "est:",
          estimateDistance4(de, p).toFixed(4),
          "ref:",
          estimateDistance4Refined(de, p).toFixed(4),
          "upper:",
          upper.toFixed(4),
          "lower:",
          lower.toFixed(4),
        );
      }
      expect(estimateDistance4(de, p)).toBeLessThanOrEqual(upper + 1e-9);
      expect(estimateDistance4Refined(de, p)).toBeLessThanOrEqual(upper + 1e-9);
      if (lower > 0.08) {
        // No phantom: away from the band the display must stay positive.
        expect(estimateDistance4(de, p)).toBeGreaterThan(0);
        expect(estimateDistance4Refined(de, p)).toBeGreaterThan(0);
        voidChecks++;
      }
      if (upper < 0.02) {
        // The band's own hit signal survives the gate.
        expect(estimateDistance4(de, p)).toBeLessThanOrEqual(
          upper * 1.05 + 1e-6,
        );
        expect(estimateDistance4Refined(de, p)).toBeLessThanOrEqual(
          upper * 1.05 + 1e-6,
        );
        hitChecks++;
      }
    }
    expect(voidChecks).toBeGreaterThanOrEqual(6);
    expect(hitChecks).toBeGreaterThanOrEqual(1);
  });

  it("never has the refined estimate fall below the base estimate", () => {
    const transforms = pureBoxfoldPair4();
    const de = buildSurfaceDE4(transforms);
    const R = de.boundingRadius;
    const rng = mulberry32(404);
    for (let i = 0; i < 100; i++) {
      const p: Vec4 = [
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
      ];
      expect(estimateDistance4Refined(de, p)).toBeGreaterThanOrEqual(
        estimateDistance4(de, p) - 1e-12,
      );
    }
  });
});

describe("estimateDistance4Refined on a pure-mandelbox-4D system", () => {
  it("never falls below the base estimate", () => {
    const transforms = pureMandelboxPair4();
    const de = buildSurfaceDE4(transforms);
    const R = de.boundingRadius;
    const rng = mulberry32(404);
    for (let i = 0; i < 60; i++) {
      const p: Vec4 = [
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
      ];
      expect(estimateDistance4Refined(de, p)).toBeGreaterThanOrEqual(
        estimateDistance4(de, p) - 1e-12,
      );
    }
  }, 20000);

  it("honors the early-out cutoff contract on a fold system: clearing the cutoff matches the full descent bit-for-bit, dipping under it implies the full descent does too", () => {
    const transforms = pureMandelboxPair4();
    const de = buildSurfaceDE4(transforms);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      20000,
      mulberry32(101),
    );
    const R = de.boundingRadius;
    const cutoff = 0.02 * R;
    const rng = mulberry32(505);
    const probes: Vec4[] = [];
    for (let i = 0; i < 40; i++) {
      const idx = Math.floor(rng() * cloud.count);
      const jitter = [0.004, 0.05, 0.3][i % 3];
      probes.push([
        cloud.positions[idx * 3] + (rng() - 0.5) * jitter,
        cloud.positions[idx * 3 + 1] + (rng() - 0.5) * jitter,
        cloud.positions[idx * 3 + 2] + (rng() - 0.5) * jitter,
        cloud.w[idx] + (rng() - 0.5) * jitter,
      ]);
    }
    for (let i = 0; i < 20; i++) {
      probes.push([
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
      ]);
    }
    let cleared = 0;
    let dipped = 0;
    for (const q of probes) {
      const full = estimateDistance4Refined(de, q);
      const cut = estimateDistance4Refined(de, q, cutoff);
      if (cut >= cutoff) {
        cleared++;
        expect(cut).toBe(full);
      } else {
        dipped++;
        expect(full).toBeLessThan(cutoff);
      }
    }
    expect(cleared).toBeGreaterThan(0);
    expect(dipped).toBeGreaterThan(0);
  }, 20000);

  it("keeps both estimators below the brute-force nearest cloud distance (validity spot check)", () => {
    const transforms = pureMandelboxPair4();
    const de = buildSurfaceDE4(transforms);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      20000,
      mulberry32(101),
    );
    const R = de.boundingRadius;
    const rng = mulberry32(606);
    for (let i = 0; i < 60; i++) {
      const p: Vec4 = [
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
      ];
      const nearest = nearestDistance4(cloud, p);
      expect(estimateDistance4(de, p)).toBeLessThanOrEqual(nearest + 1e-9);
      expect(estimateDistance4Refined(de, p)).toBeLessThanOrEqual(
        nearest + 1e-9,
      );
    }
  }, 20000);
});

describe("spherefold mid-branch guard", () => {
  it("returns a finite estimate at and near the sector origin, where the mid branch's inversion would otherwise overflow", () => {
    const de = buildSurfaceDE4(pureSpherefoldPair4());
    expect(de.maps[0].foldKind).toBe(SURFACE_FOLD_SPHEREFOLD);
    expect(de.maps[1].foldKind).toBe(SURFACE_FOLD_SPHEREFOLD);
    const points: Vec4[] = [
      [0, 0, 0, 0],
      [1e-9, 0, 0, 0],
    ];
    for (const p of points) {
      expect(Number.isFinite(estimateDistance4Refined(de, p))).toBe(true);
    }
  });
});

describe("fold-branch sweep interactions: kaleidoscope and beamWidth", () => {
  it("stays a sound bound under a kaleidoscope sweep combined with pure-fold maps", () => {
    const transforms = pureBoxfoldPair4();
    const symmetry: SymmetryParams = { order: 3, plane: "zw", twist: 1 };
    const de = buildSurfaceDE4(transforms, null, symmetry);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      20000,
      mulberry32(101),
      null,
      symmetry,
    );
    const R = de.boundingRadius;
    const rng = mulberry32(606);
    for (let i = 0; i < 60; i++) {
      const p: Vec4 = [
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
      ];
      const nearest = nearestDistance4(cloud, p);
      expect(estimateDistance4(de, p)).toBeLessThanOrEqual(nearest + 1e-9);
      expect(estimateDistance4Refined(de, p)).toBeLessThanOrEqual(
        nearest + 1e-9,
      );
    }
  });

  it("returns identical estimates whether the DE reports beamWidth 4 or is forced to 1 — the fold frontier ignores it", () => {
    const transforms = pureBoxfoldPair4();
    const de = buildSurfaceDE4(transforms);
    expect(de.beamWidth).toBe(4);
    const narrow = { ...de, beamWidth: 1 as const };
    const R = de.boundingRadius;
    const rng = mulberry32(707);
    for (let i = 0; i < 20; i++) {
      const p: Vec4 = [
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
      ];
      expect(estimateDistance4(narrow, p)).toBe(estimateDistance4(de, p));
    }
  });
});

// -----------------------------------------------------------------------
// The 4D mirror of `surface-de.test.ts`'s "descendFold frontier kept
// set": a direct pin on the KEPT SET itself, not just estimator
// validity — a dropped candidate always folds a VALID (if looser) bound, so
// the validity suites above would stay green through a kept-set regression.
// -----------------------------------------------------------------------
describe("descendFold4 frontier kept set", () => {
  // The tap reports every candidate that reaches frontier insertion
  // (arrival order) and each completed level's kept slots (slot order);
  // replayFrontier4 below is a brute-force model of the CONTRACT — fill in
  // arrival order; once full, replace the FIRST-scanned worst slot (strict
  // `>` scan from index 0) only when a STRICTLY smaller key arrives; ties
  // evict the newcomer — and the tests below demand slot-exact agreement.

  function replayFrontier4(candidates: FoldFrontierCandidate4[]): {
    slots: FoldFrontierCandidate4[];
    replacements: number;
  } {
    const slots: FoldFrontierCandidate4[] = [];
    let replacements = 0;
    for (const c of candidates) {
      if (slots.length < SURFACE_FOLD_BEAM_WIDTH) {
        slots.push(c);
        continue;
      }
      let worst = 0;
      for (let i = 1; i < slots.length; i++) {
        if (slots[i].key > slots[worst].key) worst = i;
      }
      if (c.key < slots[worst].key) {
        slots[worst] = c;
        replacements++;
      }
    }
    return { slots, replacements };
  }

  /** Installs the tap for one `estimateDistance4` call and hands back every
   * candidate seen (by depth) alongside every completed level's kept slots. */
  function tapDescent4(
    de: SurfaceDE4,
    p: Vec4,
  ): {
    candidates: Map<number, FoldFrontierCandidate4[]>;
    levels: Map<number, FoldFrontierCandidate4[]>;
  } {
    const candidates = new Map<number, FoldFrontierCandidate4[]>();
    const levels = new Map<number, FoldFrontierCandidate4[]>();
    setFoldFrontierTap4({
      candidate(depth, c) {
        let list = candidates.get(depth);
        if (!list) {
          list = [];
          candidates.set(depth, list);
        }
        list.push(c);
      },
      level(depth, kept) {
        levels.set(depth, kept);
      },
    });
    try {
      estimateDistance4(de, p);
    } finally {
      setFoldFrontierTap4(null);
    }
    return { candidates, levels };
  }

  it("agrees slot-for-slot with the replay on a pure-boxfold pair (81-branch isometries)", () => {
    const transforms = pureBoxfoldPair4();
    const de = buildSurfaceDE4(transforms);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      20000,
      mulberry32(2101),
    );
    const R = de.boundingRadius;
    const probes: Vec4[] = [];
    for (let i = 0; i < 8; i++) {
      const idx = (i * 337) % cloud.count;
      probes.push([
        cloud.positions[idx * 3],
        cloud.positions[idx * 3 + 1],
        cloud.positions[idx * 3 + 2],
        cloud.w[idx],
      ]);
    }
    const rng = mulberry32(2102);
    for (let i = 0; i < 16; i++) {
      probes.push([
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
      ]);
    }

    let levelsChecked = 0;
    for (const p of probes) {
      const { candidates, levels } = tapDescent4(de, p);
      for (const [depth, kept] of levels) {
        const atDepth = candidates.get(depth) ?? [];
        const replay = replayFrontier4(atDepth);
        expect(kept).toEqual(replay.slots);
        levelsChecked++;
      }
    }
    expect(levelsChecked).toBeGreaterThan(0);
  });

  it("agrees slot-for-slot with the replay on a pure-mandelbox pair (243-branch worst case, saturation guaranteed)", () => {
    const transforms = pureMandelboxPair4();
    const de = buildSurfaceDE4(transforms);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      20000,
      mulberry32(2201),
    );
    const R = de.boundingRadius;
    const probes: Vec4[] = [];
    for (let i = 0; i < 8; i++) {
      const idx = (i * 337) % cloud.count;
      probes.push([
        cloud.positions[idx * 3],
        cloud.positions[idx * 3 + 1],
        cloud.positions[idx * 3 + 2],
        cloud.w[idx],
      ]);
    }
    const rng = mulberry32(2202);
    for (let i = 0; i < 16; i++) {
      probes.push([
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
      ]);
    }

    let levelsChecked = 0;
    let saturated = false;
    let replacements = 0;
    for (const p of probes) {
      const { candidates, levels } = tapDescent4(de, p);
      for (const [depth, kept] of levels) {
        const atDepth = candidates.get(depth) ?? [];
        const replay = replayFrontier4(atDepth);
        expect(kept).toEqual(replay.slots);
        levelsChecked++;
        replacements += replay.replacements;
        if (atDepth.length > SURFACE_FOLD_BEAM_WIDTH) saturated = true;
      }
    }
    expect(levelsChecked).toBeGreaterThan(0);
    expect(saturated).toBe(true);
    expect(replacements).toBeGreaterThan(0);
  }, 20000);

  it("agrees slot-for-slot with the replay under a kaleidoscope sweep over a pure-boxfold pair", () => {
    const transforms = pureBoxfoldPair4();
    const symmetry: SymmetryParams = { order: 3, plane: "zw", twist: 1 };
    const de = buildSurfaceDE4(transforms, null, symmetry);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      20000,
      mulberry32(2301),
      null,
      symmetry,
    );
    const R = de.boundingRadius;
    const probes: Vec4[] = [];
    for (let i = 0; i < 8; i++) {
      const idx = (i * 337) % cloud.count;
      probes.push([
        cloud.positions[idx * 3],
        cloud.positions[idx * 3 + 1],
        cloud.positions[idx * 3 + 2],
        cloud.w[idx],
      ]);
    }
    const rng = mulberry32(2302);
    for (let i = 0; i < 16; i++) {
      probes.push([
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
      ]);
    }

    let levelsChecked = 0;
    let saturated = false;
    let replacements = 0;
    for (const p of probes) {
      const { candidates, levels } = tapDescent4(de, p);
      for (const [depth, kept] of levels) {
        const atDepth = candidates.get(depth) ?? [];
        const replay = replayFrontier4(atDepth);
        expect(kept).toEqual(replay.slots);
        levelsChecked++;
        replacements += replay.replacements;
        if (atDepth.length > SURFACE_FOLD_BEAM_WIDTH) saturated = true;
      }
    }
    expect(levelsChecked).toBeGreaterThan(0);
    expect(saturated).toBe(true);
    expect(replacements).toBeGreaterThan(0);
  });

  it("agrees slot-for-slot with the replay on a mixed boxfold + plain-affine pair (a single-candidate arm competing in the same stream)", () => {
    const transforms: Transform[] = [
      map4({ variations: [{ type: "boxfold", weight: 1 }] }),
      map4({ id: 1, position: [0.1001, 0.2, 0.3] }),
    ];
    const de = buildSurfaceDE4(transforms);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      20000,
      mulberry32(2401),
    );
    const R = de.boundingRadius;
    const probes: Vec4[] = [];
    for (let i = 0; i < 8; i++) {
      const idx = (i * 337) % cloud.count;
      probes.push([
        cloud.positions[idx * 3],
        cloud.positions[idx * 3 + 1],
        cloud.positions[idx * 3 + 2],
        cloud.w[idx],
      ]);
    }
    const rng = mulberry32(2402);
    for (let i = 0; i < 16; i++) {
      probes.push([
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
      ]);
    }

    let levelsChecked = 0;
    let saturated = false;
    let replacements = 0;
    for (const p of probes) {
      const { candidates, levels } = tapDescent4(de, p);
      for (const [depth, kept] of levels) {
        const atDepth = candidates.get(depth) ?? [];
        const replay = replayFrontier4(atDepth);
        expect(kept).toEqual(replay.slots);
        levelsChecked++;
        replacements += replay.replacements;
        if (atDepth.length > SURFACE_FOLD_BEAM_WIDTH) saturated = true;
      }
    }
    expect(levelsChecked).toBeGreaterThan(0);
    expect(saturated).toBe(true);
    expect(replacements).toBeGreaterThan(0);
  });
});

describe("estimateDistance4 / estimateDistance4Refined with a fold final lens", () => {
  it("keeps both estimators below the brute-force nearest distance to the LENSED cloud, jittered and uniform probes alike", () => {
    const transforms = pentatope();
    const final = boxfoldFinal4();
    const de = buildSurfaceDE4(transforms, final);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      60000,
      mulberry32(101),
      toTransform4(final),
    );
    const R = de.visibleBoundingRadius;
    const rng = mulberry32(202);
    const probes: Vec4[] = [];
    for (let i = 0; i < 60; i++) {
      const idx = Math.floor(rng() * cloud.count);
      probes.push([
        cloud.positions[idx * 3] + (rng() - 0.5) * 0.3,
        cloud.positions[idx * 3 + 1] + (rng() - 0.5) * 0.3,
        cloud.positions[idx * 3 + 2] + (rng() - 0.5) * 0.3,
        cloud.w[idx] + (rng() - 0.5) * 0.3,
      ]);
    }
    for (let i = 0; i < 30; i++) {
      probes.push([
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
      ]);
    }
    for (const p of probes) {
      const nearest = nearestDistance4(cloud, p);
      expect(estimateDistance4(de, p)).toBeLessThanOrEqual(nearest + 1e-9);
      expect(estimateDistance4Refined(de, p)).toBeLessThanOrEqual(
        nearest + 1e-9,
      );
    }
  });

  it("absorbs a negative lens weight through |w| — both estimators stay sound", () => {
    const transforms = pentatope();
    const final = map4({
      id: 99,
      position: [0.1, 0, -0.1],
      rotation: [0, 0.4, 0.2],
      scale: [0.8, 0.8, 0.8],
      variations: [{ type: "boxfold", weight: -0.6 }],
    });
    const de = buildSurfaceDE4(transforms, final);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      40000,
      mulberry32(31),
      toTransform4(final),
    );
    const R = de.visibleBoundingRadius;
    const rng = mulberry32(32);
    for (let i = 0; i < 60; i++) {
      const p: Vec4 = [
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
      ];
      const nearest = nearestDistance4(cloud, p);
      expect(estimateDistance4(de, p)).toBeLessThanOrEqual(nearest + 1e-9);
      expect(estimateDistance4Refined(de, p)).toBeLessThanOrEqual(
        nearest + 1e-9,
      );
    }
  });

  it("stays sound with a boxfold lens OVER a pure-fold base — lens branches seeding fold-frontier root descents", () => {
    const transforms = pureBoxfoldPair4();
    const final = map4({
      id: 99,
      position: [0.1, -0.05, 0.1],
      rotation: [0.15, 0.25, 0],
      scale: [0.9, 0.9, 0.9],
      variations: [{ type: "boxfold", weight: 0.6 }],
    });
    const de = buildSurfaceDE4(transforms, final);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      40000,
      mulberry32(51),
      toTransform4(final),
    );
    const R = de.visibleBoundingRadius;
    const rng = mulberry32(52);
    for (let i = 0; i < 40; i++) {
      const p: Vec4 = [
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
      ];
      const nearest = nearestDistance4(cloud, p);
      expect(estimateDistance4(de, p)).toBeLessThanOrEqual(nearest + 1e-9);
      expect(estimateDistance4Refined(de, p)).toBeLessThanOrEqual(
        nearest + 1e-9,
      );
    }
  }, 20000);

  it("stays sound under a kaleidoscope sweep beneath the lens", () => {
    const transforms = pentatope();
    const symmetry: SymmetryParams = { order: 3, plane: "xw" };
    const final = boxfoldFinal4();
    const de = buildSurfaceDE4(transforms, final, symmetry);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      40000,
      mulberry32(61),
      toTransform4(final),
      symmetry,
    );
    const R = de.visibleBoundingRadius;
    const rng = mulberry32(62);
    for (let i = 0; i < 40; i++) {
      const p: Vec4 = [
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
        (rng() - 0.5) * 2.4 * R,
      ];
      const nearest = nearestDistance4(cloud, p);
      expect(estimateDistance4(de, p)).toBeLessThanOrEqual(nearest + 1e-9);
      expect(estimateDistance4Refined(de, p)).toBeLessThanOrEqual(
        nearest + 1e-9,
      );
    }
  });

  it("honors the cutoff contract: values at or above the cutoff equal the full result, values below imply the full result is below too", () => {
    const transforms = pentatope();
    const final = boxfoldFinal4();
    const de = buildSurfaceDE4(transforms, final);
    const R = de.visibleBoundingRadius;
    const rng = mulberry32(72);
    for (let i = 0; i < 100; i++) {
      const p: Vec4 = [
        (rng() - 0.5) * 2.6 * R,
        (rng() - 0.5) * 2.6 * R,
        (rng() - 0.5) * 2.6 * R,
        (rng() - 0.5) * 2.6 * R,
      ];
      const cutoff = rng() * 0.2 * R;
      const full = estimateDistance4Refined(de, p);
      const cut = estimateDistance4Refined(de, p, cutoff);
      if (cut >= cutoff) {
        expect(cut).toBe(full);
      } else {
        expect(full).toBeLessThan(cutoff);
      }
    }
  });

  it("reports positive distance across deep voids of the lensed set — the region floors close vacuous branch terms", () => {
    const transforms = pentatope();
    const final = boxfoldFinal4();
    const de = buildSurfaceDE4(transforms, final);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      80000,
      mulberry32(81),
      toTransform4(final),
    );
    const R = de.visibleBoundingRadius;
    const rng = mulberry32(82);
    let deepVoidProbes = 0;
    for (let i = 0; i < 150; i++) {
      const p: Vec4 = [
        (rng() - 0.5) * 2.2 * R,
        (rng() - 0.5) * 2.2 * R,
        (rng() - 0.5) * 2.2 * R,
        (rng() - 0.5) * 2.2 * R,
      ];
      const nearest = nearestDistance4(cloud, p);
      if (nearest <= 0.15 * R) continue;
      deepVoidProbes++;
      expect(estimateDistance4Refined(de, p)).toBeGreaterThanOrEqual(0.01 * R);
    }
    expect(deepVoidProbes).toBeGreaterThan(10);
  });
});

// -----------------------------------------------------------------------
// The slab query (`halfExtent`) crossed with the fold
// port. No 3D template exists — `halfExtent` is a 4D-only concept (it
// thickens a `w = w0` SLICE, and 3D never slices a hyperplane) — so these
// tests are new, exercising exactly the interaction `slabExact4`'s doc
// describes: boxfold branch inverses are per-axis reflections (affine, so
// segment-exact), while spherefold/mandelbox's inversion branch takes a
// segment to an ARC and is refused outright.
// -----------------------------------------------------------------------
describe("slab queries through the fold frontier", () => {
  it("keeps both estimators sound against the segment-sampled nearest on a pure-boxfold pair", () => {
    const transforms = pureBoxfoldPair4();
    const de = buildSurfaceDE4(transforms);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      20000,
      mulberry32(101),
    );
    const R = de.boundingRadius;
    const halfExtent: Vec4 = [0, 0, 0, 0.1 * R];
    for (const q of jitteredQueries(cloud, 40)) {
      const truth = nearestSegmentDistance4(
        cloud.positions,
        cloud.w,
        cloud.count,
        q,
        halfExtent,
      );
      expect(estimateDistance4(de, q, halfExtent)).toBeLessThanOrEqual(
        truth + 1e-9,
      );
      expect(
        estimateDistance4Refined(de, q, 0, halfExtent),
      ).toBeLessThanOrEqual(truth + 1e-9);
    }
  });

  // Full-suite V8 coverage runs this 20k-cloud/property probe alongside the
  // other heavy estimator files; the same 10s allowance used below keeps
  // shared-runner contention from masquerading as a math failure.
  it("never returns a slab value greater than the point-query value at the same center — enlarging the query set can only shrink the infimum", () => {
    const transforms = pureBoxfoldPair4();
    const de = buildSurfaceDE4(transforms);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      20000,
      mulberry32(101),
    );
    const R = de.boundingRadius;
    const halfExtent: Vec4 = [0, 0, 0, 0.1 * R];
    for (const q of validityQueries(cloud)) {
      const pointBase = estimateDistance4(de, q);
      const pointRefined = estimateDistance4Refined(de, q);
      expect(estimateDistance4(de, q, halfExtent)).toBeLessThanOrEqual(
        pointBase + 1e-9,
      );
      expect(
        estimateDistance4Refined(de, q, 0, halfExtent),
      ).toBeLessThanOrEqual(pointRefined + 1e-9);
    }
  }, 10_000);

  it("matches the point-query path bit-for-bit at a null or all-zero half-extent, through the fold frontier", () => {
    const transforms = pureBoxfoldPair4();
    const de = buildSurfaceDE4(transforms);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      20000,
      mulberry32(101),
    );
    for (const q of jitteredQueries(cloud, 30)) {
      const base = estimateDistance4(de, q);
      expect(estimateDistance4(de, q, null)).toBe(base);
      expect(estimateDistance4(de, q, [0, 0, 0, 0])).toBe(base);

      const refined = estimateDistance4Refined(de, q);
      expect(estimateDistance4Refined(de, q, 0, null)).toBe(refined);
      expect(estimateDistance4Refined(de, q, 0, [0, 0, 0, 0])).toBe(refined);
    }
  });

  it("keeps both estimators sound against the segment-sampled nearest through a spherefold pair", () => {
    const transforms = pureSpherefoldPair4();
    const de = buildSurfaceDE4(transforms);
    expect(slabExact4(de)).toBe(false);
    expect(slabSupported4(de)).toBe(true);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      20000,
      mulberry32(101),
    );
    const R = de.boundingRadius;
    const halfExtent: Vec4 = [0, 0, 0, 0.1 * R];
    for (const q of jitteredQueries(cloud, 40)) {
      const truth = nearestSegmentDistance4(
        cloud.positions,
        cloud.w,
        cloud.count,
        q,
        halfExtent,
      );
      expect(estimateDistance4(de, q, halfExtent)).toBeLessThanOrEqual(
        truth + 1e-9,
      );
      expect(
        estimateDistance4Refined(de, q, 0, halfExtent),
      ).toBeLessThanOrEqual(truth + 1e-9);
    }
  }, 30000);

  it("keeps both estimators sound against the segment-sampled nearest through a mandelbox pair", () => {
    const transforms = pureMandelboxPair4();
    const de = buildSurfaceDE4(transforms);
    expect(slabExact4(de)).toBe(false);
    expect(slabSupported4(de)).toBe(true);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      20000,
      mulberry32(101),
    );
    const R = de.boundingRadius;
    const halfExtent: Vec4 = [0, 0, 0, 0.1 * R];
    for (const q of jitteredQueries(cloud, 40)) {
      const truth = nearestSegmentDistance4(
        cloud.positions,
        cloud.w,
        cloud.count,
        q,
        halfExtent,
      );
      expect(estimateDistance4(de, q, halfExtent)).toBeLessThanOrEqual(
        truth + 1e-9,
      );
      expect(
        estimateDistance4Refined(de, q, 0, halfExtent),
      ).toBeLessThanOrEqual(truth + 1e-9);
    }
  }, 30000);

  it("answers a nonlinear slab with the complete midpoint cover, piece for piece", () => {
    const de = buildSurfaceDE4(pureSpherefoldPair4());
    const R = de.boundingRadius;
    const halfExtent: Vec4 = [0, 0, 0, 0.1 * R];
    const halfPiece =
      Math.hypot(halfExtent[0], halfExtent[1], halfExtent[2], halfExtent[3]) /
      SLAB_COVER_PIECES;
    const rng = mulberry32(0x5f61);
    for (let i = 0; i < 20; i++) {
      const p: Vec4 = [
        (rng() - 0.5) * 2 * R,
        (rng() - 0.5) * 2 * R,
        (rng() - 0.5) * 2 * R,
        (rng() - 0.5) * 2 * R,
      ];
      // The cover's own definition, recomputed here from the public point
      // estimator: every piece's certificate, then the minimum.
      let expected = Infinity;
      for (let piece = 0; piece < SLAB_COVER_PIECES; piece++) {
        const s = -1 + (2 * piece + 1) / SLAB_COVER_PIECES;
        const q: Vec4 = [
          p[0] + s * halfExtent[0],
          p[1] + s * halfExtent[1],
          p[2] + s * halfExtent[2],
          p[3] + s * halfExtent[3],
        ];
        const d = estimateDistance4Refined(de, q);
        if (d - halfPiece < expected) expected = d - halfPiece;
      }
      if (expected < 0) expected = 0;
      expect(estimateDistance4Refined(de, p, 0, halfExtent)).toBeCloseTo(
        expected,
        12,
      );
      // The base estimator runs the same cover with the base point core.
      let expectedBase = Infinity;
      for (let piece = 0; piece < SLAB_COVER_PIECES; piece++) {
        const s = -1 + (2 * piece + 1) / SLAB_COVER_PIECES;
        const q: Vec4 = [
          p[0] + s * halfExtent[0],
          p[1] + s * halfExtent[1],
          p[2] + s * halfExtent[2],
          p[3] + s * halfExtent[3],
        ];
        const d = estimateDistance4(de, q);
        if (d - halfPiece < expectedBase) expectedBase = d - halfPiece;
      }
      if (expectedBase < 0) expectedBase = 0;
      expect(estimateDistance4(de, p, halfExtent)).toBeCloseTo(
        expectedBase,
        12,
      );
    }
  });

  it("honors the cutoff contract through the cover: clearing it matches the full cover, dipping under it implies the full cover does too", () => {
    const de = buildSurfaceDE4(pureSpherefoldPair4());
    const R = de.boundingRadius;
    const halfExtent: Vec4 = [0, 0, 0, 0.1 * R];
    const cutoff = 0.05 * R;
    const rng = mulberry32(0x5f62);
    let cleared = 0;
    let dipped = 0;
    for (let i = 0; i < 40; i++) {
      const p: Vec4 = [
        (rng() - 0.5) * 2 * R,
        (rng() - 0.5) * 2 * R,
        (rng() - 0.5) * 2 * R,
        (rng() - 0.5) * 2 * R,
      ];
      const full = estimateDistance4Refined(de, p, 0, halfExtent);
      const cut = estimateDistance4Refined(de, p, cutoff, halfExtent);
      if (cut >= cutoff) {
        cleared++;
        expect(cut).toBe(full);
      } else {
        dipped++;
        expect(full).toBeLessThan(cutoff);
      }
    }
    expect(cleared).toBeGreaterThan(0);
    expect(dipped).toBeGreaterThan(0);
  }, 20000);

  it("keeps both estimators sound through spherefold and mandelbox FINAL lenses", () => {
    for (const [final, seed] of [
      [spherefoldFinal4(), 0x5f51],
      [mandelboxFinal4(), 0x5f52],
    ] as [Transform, number][]) {
      const transforms = pentatope();
      const de = buildSurfaceDE4(transforms, final);
      expect(slabExact4(de)).toBe(false);
      expect(slabSupported4(de)).toBe(true);
      const cloud = runChaosGame4(
        transforms.map(toTransform4),
        40000,
        mulberry32(seed),
        toTransform4(final),
      );
      const rng = mulberry32(seed + 1);
      const halfExtent: Vec4 = [0, 0, 0, 0.08];
      for (let i = 0; i < 30; i++) {
        const idx = Math.floor(rng() * cloud.count);
        const q: Vec4 = [
          cloud.positions[idx * 3] + (rng() - 0.5) * 0.3,
          cloud.positions[idx * 3 + 1] + (rng() - 0.5) * 0.3,
          cloud.positions[idx * 3 + 2] + (rng() - 0.5) * 0.3,
          cloud.w[idx] + (rng() - 0.5) * 0.3,
        ];
        const truth = nearestSegmentDistance4(
          cloud.positions,
          cloud.w,
          cloud.count,
          q,
          halfExtent,
        );
        expect(estimateDistance4(de, q, halfExtent)).toBeLessThanOrEqual(
          truth + 1e-9,
        );
        expect(
          estimateDistance4Refined(de, q, 0, halfExtent),
        ).toBeLessThanOrEqual(truth + 1e-9);
      }
    }
  }, 30000);

  it("keeps both estimators sound against the segment-sampled nearest through a boxfold FINAL lens", () => {
    const transforms = pentatope();
    const final = boxfoldFinal4();
    const de = buildSurfaceDE4(transforms, final);
    expect(slabExact4(de)).toBe(true);
    const cloud = runChaosGame4(
      transforms.map(toTransform4),
      40000,
      mulberry32(17),
      toTransform4(final),
    );
    const rng = mulberry32(18);
    const halfExtent: Vec4 = [0, 0, 0, 0.08];
    for (let i = 0; i < 30; i++) {
      const idx = Math.floor(rng() * cloud.count);
      const q: Vec4 = [
        cloud.positions[idx * 3] + (rng() - 0.5) * 0.3,
        cloud.positions[idx * 3 + 1] + (rng() - 0.5) * 0.3,
        cloud.positions[idx * 3 + 2] + (rng() - 0.5) * 0.3,
        cloud.w[idx] + (rng() - 0.5) * 0.3,
      ];
      const truth = nearestSegmentDistance4(
        cloud.positions,
        cloud.w,
        cloud.count,
        q,
        halfExtent,
      );
      expect(estimateDistance4(de, q, halfExtent)).toBeLessThanOrEqual(
        truth + 1e-9,
      );
      expect(
        estimateDistance4Refined(de, q, 0, halfExtent),
      ).toBeLessThanOrEqual(truth + 1e-9);
    }
  });
});

describe("fold-radius rescale equivariance in 4D", () => {
  // 3D's equivariance check one dimension up, and it is here for the same
  // reason: conjugating a system by `p = k·q` divides every translation and
  // every fold LENGTH by k and leaves the attractor at `A/k`, so `DE'(q)`
  // must equal `DE(k q)/k`. It is an EQUALITY, so it fails in both
  // directions where a conservatism bound only catches overshoot — and in
  // 4D it also covers the fourth box axis, which has no 3D counterpart to
  // have been checked against.
  //
  // The magnification `fR²/mR²` is held at the classic 4 in every fixture
  // below: it is invariant under the rescale (a ratio), so varying it would
  // add nothing here, and holding it keeps these systems inside the
  // contraction gate that the pairs were tuned for.
  //
  // DISCLOSED LIMIT, measured by mutating each substituted constant and
  // re-running: every length is pinned EXCEPT the fourth box axis's
  // fold-from-above preimage `pw1` and its `dwUp` region distance — the
  // `selW === 1` branch never wins the min on these fixtures, and widening
  // the query span to cover w = ±4 did not change that. Its three siblings
  // `px1`/`py1`/`pz1` and the fourth axis's own `pw2`/`dwDn` are pinned, and
  // all four axes are the same three lines of code repeated, so this is a
  // fixture gap rather than an unchecked expression. The magnification
  // `fR²/mR²` is likewise invisible HERE by construction (a ratio survives
  // conjugation), and is pinned by 3D's conservatism rows instead, off the
  // same shared `SurfaceFoldRadii` field.
  const K = 2.5;
  /** Same relative tolerance and same reason as 3D's: `buildSurfaceDE4`
   * fits its ball from a seeded probe whose first point is not rescaled,
   * so the two balls agree to ~1e-3 rather than exactly. */
  const RELATIVE_TOLERANCE = 0.01;

  /** Non-classic lengths at the CLASSIC magnification — every radius the
   * branch algebra reads has moved, the one ratio it cannot see has not. */
  const WIDE = { minRadius: 0.7, fixedRadius: 1.4, boxLimit: 0.75 };

  function withRadii(t: Transform): Transform {
    return { ...t, variations: t.variations?.map((v) => ({ ...v, ...WIDE })) };
  }

  function rescale(t: Transform, k: number): Transform {
    return {
      ...t,
      position: [t.position[0] / k, t.position[1] / k, t.position[2] / k],
      w: t.w ? { ...t.w, position: (t.w.position ?? 0) / k } : t.w,
      variations: t.variations?.map((v) => ({
        ...v,
        // The transform's OWN lengths divided by k — reading WIDE here
        // instead would silently give the rescaled system different base
        // maps than the original whenever a fixture mixes authored and
        // default radii, which is exactly what the lens case does.
        minRadius: (v.minRadius ?? SPHERE_FOLD_MIN_RADIUS) / k,
        fixedRadius: (v.fixedRadius ?? SPHERE_FOLD_FIXED_RADIUS) / k,
        boxLimit: (v.boxLimit ?? BOX_FOLD_LIMIT) / k,
      })),
    };
  }

  function expectEquivariant4(
    transforms: Transform[],
    lens: Transform | null,
    seed: number,
    span: number,
  ): void {
    const de = buildSurfaceDE4(transforms, lens);
    const deK = buildSurfaceDE4(
      transforms.map((t) => rescale(t, K)),
      lens ? rescale(lens, K) : null,
    );
    const rng = mulberry32(seed);
    let compared = 0;
    for (let i = 0; i < 150; i++) {
      const q: Vec4 = [
        (rng() - 0.5) * span,
        (rng() - 0.5) * span,
        (rng() - 0.5) * span,
        (rng() - 0.5) * span,
      ];
      const scaled: Vec4 = [q[0] * K, q[1] * K, q[2] * K, q[3] * K];
      const pairs: [number, number][] = [
        [estimateDistance4(deK, q), estimateDistance4(de, scaled) / K],
        [
          estimateDistance4Refined(deK, q),
          estimateDistance4Refined(de, scaled) / K,
        ],
      ];
      for (const [small, large] of pairs) {
        if (Math.abs(large) <= 1e-3) continue;
        expect(
          Math.abs(small - large) / Math.abs(large),
          `q=[${q.join(", ")}] ${small} vs ${large}`,
        ).toBeLessThan(RELATIVE_TOLERANCE);
        compared++;
      }
    }
    // Not vacuous: the queries must actually reach the descent.
    expect(compared).toBeGreaterThan(80);
  }

  // Native calibration now runs during both builds. Coverage runners are
  // much slower than an interactive session but the mathematical oracle is
  // unchanged, so give this existing exhaustive check deterministic room.
  it("holds for the mandelbox pair, whose 243 branches read every length at once", () => {
    expectEquivariant4(pureMandelboxPair4().map(withRadii), null, 0x5f31, 3);
  }, 10_000);

  it("holds for the spherefold pair, where only the radial lengths are in play", () => {
    expectEquivariant4(pureSpherefoldPair4().map(withRadii), null, 0x5f32, 3);
  });

  it("holds for the boxfold pair, where only the wall is in play — including the fourth axis", () => {
    expectEquivariant4(pureBoxfoldPair4().map(withRadii), null, 0x5f33, 3);
  });

  it("holds through a 4D fold LENS, whose branches are swept at the query rather than iterated", () => {
    expectEquivariant4(
      pureBoxfoldPair4(),
      withRadii(mandelboxFinal4()),
      0x5f34,
      3,
    );
  });
});

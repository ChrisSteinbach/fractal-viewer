import {
  resolveSphairahedron,
  type SphairahedronAuthored,
} from "../shape/sphairahedron";
import {
  buildSphairahedronDE,
  estimateSphairahedronDistance,
} from "./sphairahedron-de";
import {
  buildSphairahedronDE4,
  estimateSphairahedronDistance4,
} from "./sphairahedron-de-4d";
import {
  sampleSphairahedronCloud,
  sphairahedronObjectBall,
} from "../chaos/sphairahedron-sample";
import { PRESET_SPHAIRAHEDRONS } from "../examples/presets-tables";
import { mulberry32 } from "../shape/rng";
import type { Vec3, Vec4 } from "../shape/vec";

function constructionOf(block: SphairahedronAuthored) {
  const resolution = resolveSphairahedron(block);
  if (!resolution.ok) throw new Error(resolution.reasons.join("; "));
  return resolution.construction;
}

/** The study's finite points-sheet construction: cube type 1 at (0.5, 1.0)
 * under the picker's first-candidate sphere. */
const FINITE_CUBE: SphairahedronAuthored = {
  family: "cube1",
  za: 0.5,
  zb: 1.0,
  inversion: { cx: 1 / 6, cy: -1, cz: -Math.sqrt(3) / 6, r: 2 / 3 },
};

describe("sphairahedron-sample (the walk and the sweep)", () => {
  it("scatters onto the estimator's zero set — the study's Points-stance measurement", () => {
    const construction = constructionOf(FINITE_CUBE);
    const de = buildSphairahedronDE(construction);
    const cloud = sampleSphairahedronCloud(construction, 5000, mulberry32(11));
    expect(cloud.count).toBeGreaterThan(4000);
    let sum = 0;
    for (let i = 0; i < cloud.count; i++) {
      const p: Vec3 = [
        cloud.positions[i * 3],
        cloud.positions[i * 3 + 1],
        cloud.positions[i * 3 + 2],
      ];
      sum += Math.abs(estimateSphairahedronDistance(de, p));
    }
    // f64 sampler: the study measured mean |de| 1.2e-17 on this subject;
    // the bound here holds four orders of headroom for the f32 wire.
    expect(sum / cloud.count).toBeLessThan(1e-5);
  }, 60_000);

  it("walks the finite 4D construction the same way and keeps w", () => {
    const construction = constructionOf({
      family: "tetra4",
      inversion: { cx: 0, cy: -1.4, cz: 0, cw: 0.3, r: 1.4 },
    });
    const de = buildSphairahedronDE4(construction);
    const cloud = sampleSphairahedronCloud(construction, 2000, mulberry32(5));
    expect(cloud.count).toBeGreaterThan(1000);
    if (!("w" in cloud)) throw new Error("4D cloud must carry w");
    let sum = 0;
    for (let i = 0; i < cloud.count; i++) {
      const p: Vec4 = [
        cloud.positions[i * 3],
        cloud.positions[i * 3 + 1],
        cloud.positions[i * 3 + 2],
        cloud.w[i],
      ];
      sum += Math.abs(estimateSphairahedronDistance4(de, p));
    }
    expect(sum / cloud.count).toBeLessThan(1e-5);
  }, 60_000);

  it("sweeps the INFINITE tetra onto its divide plane — the walk's replacement arm", () => {
    // The tetra333's limit set IS the plane y = 0 (the analytic anchor:
    // every generator leaves the plane fixed, and the tiles fill the side
    // below it), and the sweep's columns bisect the estimate's sign flip
    // onto that plane. The walk kept NOTHING here (measured: greedy fold
    // depths 0-4 on either RNG stream).
    const construction = constructionOf({ family: "tetra333" });
    const de = buildSphairahedronDE(construction);
    const cloud = sampleSphairahedronCloud(construction, 2000, mulberry32(11));
    expect(cloud.count).toBe(2000);
    const abs: number[] = [];
    for (let i = 0; i < cloud.count; i++) {
      // The plane identity: the kept points' y is the bisection's fp limit.
      expect(Math.abs(cloud.positions[i * 3 + 1])).toBeLessThan(1e-6);
      const p: Vec3 = [
        cloud.positions[i * 3],
        cloud.positions[i * 3 + 1],
        cloud.positions[i * 3 + 2],
      ];
      abs.push(Math.abs(estimateSphairahedronDistance(de, p)));
    }
    abs.sort((a, b) => a - b);
    // On the estimator's zero set (the capped-band recomputes are weak but
    // still small; the y check above is the honest one).
    expect(abs[Math.floor(abs.length * 0.95)]).toBeLessThan(1e-6);
    expect(abs[abs.length - 1]).toBeLessThan(1e-2);
  }, 60_000);

  it("sweeps the 4D tetra onto its hyperplane and keeps w", () => {
    const construction = constructionOf({ family: "tetra4" });
    const de = buildSphairahedronDE4(construction);
    const cloud = sampleSphairahedronCloud(construction, 2000, mulberry32(5));
    expect(cloud.count).toBe(2000);
    if (!("w" in cloud)) throw new Error("4D cloud must carry w");
    let sum = 0;
    for (let i = 0; i < cloud.count; i++) {
      expect(Math.abs(cloud.positions[i * 3 + 1])).toBeLessThan(1e-6);
      const p: Vec4 = [
        cloud.positions[i * 3],
        cloud.positions[i * 3 + 1],
        cloud.positions[i * 3 + 2],
        cloud.w[i],
      ];
      sum += Math.abs(estimateSphairahedronDistance4(de, p));
    }
    expect(sum / cloud.count).toBeLessThan(1e-5);
  }, 60_000);

  it("sweeps the prism terrain with relief, not the flat divide", () => {
    // The prism's limit set is the snowball terrain: the sweep's kept
    // points undulate across the divide plane's tilt (measured |y| p50 1.6,
    // max 2.0 at the default z2 = 2) — a flat cloud would mean the sweep
    // found the divide's own neighborhood, not the set.
    const construction = constructionOf({ family: "prism2", z2: 2 });
    const de = buildSphairahedronDE(construction);
    const cloud = sampleSphairahedronCloud(construction, 2000, mulberry32(3));
    // Columns whose top fold caps or that find no flip keep nothing —
    // measured ~99.5% of columns keep on this family.
    expect(cloud.count).toBeGreaterThan(1900);
    let sum = 0;
    let maxAbs = 0;
    for (let i = 0; i < cloud.count; i++) {
      const p: Vec3 = [
        cloud.positions[i * 3],
        cloud.positions[i * 3 + 1],
        cloud.positions[i * 3 + 2],
      ];
      const a = Math.abs(estimateSphairahedronDistance(de, p));
      sum += a;
      maxAbs = Math.max(maxAbs, a);
    }
    expect(sum / cloud.count).toBeLessThan(1e-4);
    expect(maxAbs).toBeLessThan(1e-2);
    const ys = Array.from({ length: cloud.count }, (_, i) =>
      Math.abs(cloud.positions[i * 3 + 1]),
    );
    expect(Math.max(...ys)).toBeGreaterThan(0.2);
  }, 60_000);

  it("sweeps the sphere-less cube's height field wide, where the walk drew a speck", () => {
    // Measured on the shipped walk: the sphere-less cube1 kept 97% of a
    // 40k budget with every point inside a ~0.1 box — an absorbing
    // deep-fold region (a single limit-set speck), not a sample. The sweep
    // covers the set's extent instead.
    const construction = constructionOf({ family: "cube1" });
    const de = buildSphairahedronDE(construction);
    const cloud = sampleSphairahedronCloud(construction, 2000, mulberry32(7));
    expect(cloud.count).toBeGreaterThan(1900);
    let lo = Infinity;
    let hi = -Infinity;
    let sum = 0;
    for (let i = 0; i < cloud.count; i++) {
      lo = Math.min(lo, cloud.positions[i * 3]);
      hi = Math.max(hi, cloud.positions[i * 3]);
      const p: Vec3 = [
        cloud.positions[i * 3],
        cloud.positions[i * 3 + 1],
        cloud.positions[i * 3 + 2],
      ];
      sum += Math.abs(estimateSphairahedronDistance(de, p));
    }
    expect(hi - lo).toBeGreaterThan(1);
    expect(sum / cloud.count).toBeLessThan(1e-4);
  }, 60_000);
});

describe("sphairahedronObjectBall", () => {
  const presets = Object.entries(PRESET_SPHAIRAHEDRONS).map(
    ([name, block]) => [name, block()] as const,
  );

  it.each(presets)("holds all of %s", (_, block) => {
    const construction = constructionOf(block);
    const { dim, bound } = construction;
    const ball = sphairahedronObjectBall(construction);
    const de = dim === 3 ? buildSphairahedronDE(construction) : null;
    const de4 = dim === 4 ? buildSphairahedronDE4(construction) : null;
    const rng = mulberry32(77);
    let outside = 0;
    for (let i = 0; i < 20_000; i++) {
      // Uniform radius, so most probes land near the object.
      const n = bound.center.map(() => rng() * 2 - 1);
      const r = ball.radius * (1 + 2 * rng());
      const p = n.map((v, k) => ball.center[k] + (v / Math.hypot(...n)) * r);
      const d = de
        ? estimateSphairahedronDistance(de, p as Vec3)
        : estimateSphairahedronDistance4(de4!, p as Vec4);
      if (d < 0) outside++;
    }
    expect(outside).toBe(0);
  });
});

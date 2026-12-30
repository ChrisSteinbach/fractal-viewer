import { mulberry32 } from "../shape/rng";
import { resolveSphereInversion } from "../shape/sphere-inversion";
import type { SphereInversionAuthored } from "../shape/sphere-inversion";

import {
  prepareSphereInversionSampler,
  sampleSphereInversionCloud,
  sampleSphereInversionPoint,
} from "./sphere-inversion-sample";
import type {
  SphereInversionSampleDetail,
  SphereInversionSampler,
} from "./sphere-inversion-sample";

/**
 * The sampler is pinned against the OBJECT: the independent explicit-orbit
 * oracle (true distance, attained nearest points) and the estimators'
 * membership, never against its own patch bookkeeping.
 */

function construction(authored: SphereInversionAuthored) {
  const r = resolveSphereInversion(authored);
  if (!r.ok) throw new Error(r.reasons.join("; "));
  return r.construction;
}

interface Sample {
  point: number[];
  generation: number;
  detail: SphereInversionSampleDetail;
}

function samples(
  sampler: SphereInversionSampler,
  count: number,
  seed: number,
): Sample[] {
  const rng = mulberry32(seed);
  const out: Sample[] = [];
  const point = new Float64Array(sampler.dim);
  for (let i = 0; i < count; i++) {
    const detail: SphereInversionSampleDetail = {
      patch: -1,
      seedPoint: [],
      seedNormal: [],
      word: [],
    };
    const generation = sampleSphereInversionPoint(sampler, rng, point, detail);
    if (generation < 0) throw new Error("sample budget exhausted");
    out.push({ point: Array.from(point), generation, detail });
  }
  return out;
}

describe("sampled generations", () => {
  it("a sample's generation is its word's length, within the depth", () => {
    const c = construction({ arrangement: "oct6", depth: 3 });
    for (const s of samples(prepareSphereInversionSampler(c), 400, 0x6e)) {
      expect(s.generation).toBe(s.detail.word.length);
      expect(s.generation).toBeLessThanOrEqual(3);
    }
  });

  it("every generation from 0 to the depth is drawn", () => {
    const c = construction({ arrangement: "oct6", depth: 3 });
    const cloud = sampleSphereInversionCloud(
      prepareSphereInversionSampler(c),
      4000,
      mulberry32(0x6f),
    );
    expect(new Set(cloud.generations)).toEqual(new Set([0, 1, 2, 3]));
  });
});

describe("native 4D samples", () => {
  it("cell600 vault: samples spread across w rather than sitting on one hyperplane", () => {
    const c = construction({
      arrangement: "cell600",
      seed: { kind: "cutShell", size: 0.9, thickness: 0.04 },
      depth: 5,
    });
    const cloud = sampleSphereInversionCloud(
      prepareSphereInversionSampler(c),
      2000,
      mulberry32(0x4d),
    );
    const w = Array.from(cloud.w ?? []);
    expect(w).toHaveLength(cloud.count);
    expect(Math.max(...w) - Math.min(...w)).toBeGreaterThan(1);
    expect(w.filter((v) => Math.abs(v) > 0.3).length).toBeGreaterThan(200);
  });

  it("a 3D cloud carries no w", () => {
    const c = construction({ arrangement: "oct6", depth: 2 });
    const cloud = sampleSphereInversionCloud(
      prepareSphereInversionSampler(c),
      10,
      mulberry32(1),
    );
    expect(cloud.w).toBeNull();
  });
});

describe("sampler determinism", () => {
  it("the same caller seed reproduces the cloud exactly", () => {
    const c = construction({
      arrangement: "ico12",
      seed: { kind: "cutShell" },
      depth: 4,
    });
    const a = sampleSphereInversionCloud(
      prepareSphereInversionSampler(c),
      500,
      mulberry32(77),
    );
    const b = sampleSphereInversionCloud(
      prepareSphereInversionSampler(c),
      500,
      mulberry32(77),
    );
    expect(b.positions).toEqual(a.positions);
    expect(b.generations).toEqual(a.generations);
  });

  it("the patch weights do not depend on anything but the construction", () => {
    const c = construction({
      arrangement: "cell24",
      radiusFraction: 0.98,
      seed: { kind: "shell" },
      depth: 3,
    });
    const first = prepareSphereInversionSampler(c);
    sampleSphereInversionCloud(first, 200, mulberry32(3));
    const second = prepareSphereInversionSampler(c);
    expect(second.patches.map((p) => p.weight)).toEqual(
      first.patches.map((p) => p.weight),
    );
  });

  it("a different caller seed draws a different cloud", () => {
    const c = construction({ arrangement: "oct6", depth: 3 });
    const sampler = prepareSphereInversionSampler(c);
    const a = sampleSphereInversionCloud(sampler, 50, mulberry32(1));
    const b = sampleSphereInversionCloud(sampler, 50, mulberry32(2));
    expect(b.positions).not.toEqual(a.positions);
  });
});

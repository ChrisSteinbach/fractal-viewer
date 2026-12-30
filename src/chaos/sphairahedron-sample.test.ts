import {
  resolveSphairahedron,
  type SphairahedronAuthored,
} from "../shape/sphairahedron";

import {
  sampleSphairahedronCloud,
  sphairahedronObjectBall,
  SPHAIRAHEDRON_POINTS_MAX,
  SPHAIRAHEDRON_POINTS_MIN_FOLDS,
  SPHAIRAHEDRON_SWEEP_BISECT_STEPS,
  SPHAIRAHEDRON_SWEEP_SCAN_STEPS,
} from "./sphairahedron-sample";
import { PRESET_SPHAIRAHEDRONS } from "../examples/presets-tables";
import { mulberry32 } from "../shape/rng";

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
  it("is deterministic in (construction, count, rng)", () => {
    const construction = constructionOf(FINITE_CUBE);
    const a = sampleSphairahedronCloud(construction, 2000, mulberry32(7));
    const b = sampleSphairahedronCloud(construction, 2000, mulberry32(7));
    expect(a.count).toBe(b.count);
    expect(a.positions).toEqual(b.positions);
    expect(a.faces).toEqual(b.faces);
    // A different seed moves the sample.
    const c = sampleSphairahedronCloud(construction, 2000, mulberry32(8));
    expect(Array.from(c.positions)).not.toEqual(Array.from(a.positions));
  });

  it("colors by the walk's last-applied face, one slot per fold face", () => {
    const construction = constructionOf(FINITE_CUBE);
    const faceCount = construction.foldFaces.length;
    const cloud = sampleSphairahedronCloud(construction, 3000, mulberry32(3));
    expect(cloud.count).toBeGreaterThan(1000);
    const seen = new Set<number>();
    for (let i = 0; i < cloud.count; i++) {
      const face = cloud.faces[i];
      expect(face).toBeLessThan(faceCount);
      seen.add(face);
    }
    // Every face that can produce points does (the walk is uniform over
    // faces; a face that never appeared would mean a broken pick).
    expect(seen.size).toBeGreaterThanOrEqual(2);
  }, 60_000);

  it("caps the draw at SPHAIRAHEDRON_POINTS_MAX", () => {
    const construction = constructionOf(FINITE_CUBE);
    // Far past the cap: the draw stops at SPHAIRAHEDRON_POINTS_MAX.
    const cloud = sampleSphairahedronCloud(
      construction,
      4_000_000,
      mulberry32(1),
    );
    expect(cloud.count).toBe(SPHAIRAHEDRON_POINTS_MAX);
  }, 120_000);

  it("sweep is deterministic in (construction, count, rng), and slots name real faces", () => {
    const construction = constructionOf({ family: "prism2", z2: 1.5 });
    const a = sampleSphairahedronCloud(construction, 500, mulberry32(13));
    const b = sampleSphairahedronCloud(construction, 500, mulberry32(13));
    expect(a.count).toBe(b.count);
    expect(Array.from(a.positions)).toEqual(Array.from(b.positions));
    const c = sampleSphairahedronCloud(construction, 500, mulberry32(14));
    const shared = Math.min(a.count, c.count);
    expect(shared).toBeGreaterThan(0);
    expect(Array.from(c.positions.slice(0, shared * 3))).not.toEqual(
      Array.from(a.positions.slice(0, shared * 3)),
    );
    const faceCount = construction.foldFaces.length;
    for (let i = 0; i < a.count; i++) {
      expect(a.faces[i]).toBeLessThan(faceCount);
    }
  }, 60_000);

  it("pins the sweep's scan and bisection constants", () => {
    // The sweep's coverage and kept-point placement figures are measured
    // at these values (the sampler module doc); a silent change would
    // invalidate them.
    expect(SPHAIRAHEDRON_SWEEP_SCAN_STEPS).toBe(24);
    expect(SPHAIRAHEDRON_SWEEP_BISECT_STEPS).toBe(30);
  });

  it("keeps only deep folds (the acceptance threshold is the study's 24)", () => {
    // The threshold constant is the contract between the walk and the
    // study's measurement; pin it so a silent change cannot invalidate the
    // zero-set figures above.
    expect(SPHAIRAHEDRON_POINTS_MIN_FOLDS).toBe(24);
  });
});

const POCKET: SphairahedronAuthored = {
  family: "tetra333",
  inversion: { cx: 0, cy: -0.4, cz: 0, r: 0.6 },
};

describe("sphairahedronObjectBall", () => {
  const presets = Object.entries(PRESET_SPHAIRAHEDRONS).map(
    ([name, block]) => [name, block()] as const,
  );

  it.each(presets)("fits %s closely, unlike the march ball", (_, block) => {
    const construction = constructionOf(block);
    const ball = sphairahedronObjectBall(construction);
    const cloud = sampleSphairahedronCloud(construction, 5000, mulberry32(8));
    let reach = 0;
    for (let i = 0; i < cloud.count; i++) {
      const w = "w" in cloud ? cloud.w[i] - ball.center[3] : 0;
      const [x, y, z] = [0, 1, 2].map(
        (k) => cloud.positions[i * 3 + k] - ball.center[k],
      );
      reach = Math.max(reach, Math.hypot(x, y, z, w));
    }
    expect(reach).toBeGreaterThan(0.85 * ball.radius);
    expect(construction.bound.radius).toBeGreaterThan(2 * ball.radius);
  });

  it("keeps the construction's bound for an infinite terrain", () => {
    const construction = constructionOf({ family: "prism2", z2: 1.5 });
    expect(sphairahedronObjectBall(construction)).toBe(construction.bound);
  });

  it("keeps the construction's bound for a pocket in an unbounded solid", () => {
    // The sphere sits inside the tiled side, which turns the union inside out.
    const construction = constructionOf(POCKET);
    expect(sphairahedronObjectBall(construction)).toBe(construction.bound);
  });
});

function resolved(authored: SphairahedronAuthored) {
  const r = resolveSphairahedron(authored);
  if (!r.ok) throw new Error(`refused: ${r.reasons.join("; ")}`);
  return r;
}

describe("sphairahedron authored-form refusals", () => {
  it("shows the finite form at every radius of its sphere", () => {
    // The radius only scales the picture. With the deciding point on a wall,
    // rounding took types 4 and 9 away at 0.58, 0.61 and 0.71.
    for (const make of Object.values(PRESET_SPHAIRAHEDRONS)) {
      const block = make();
      const empty = Array.from({ length: 60 }, (_, i) => 0.4 + i / 100).filter(
        (r) =>
          sampleSphairahedronCloud(
            resolved({ ...block, inversion: { ...block.inversion, r } })
              .construction,
            50,
            mulberry32(1),
          ).count === 0,
      );
      expect({ family: block.family, empty }).toEqual({
        family: block.family,
        empty: [],
      });
    }
  });
});

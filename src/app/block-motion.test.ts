import {
  AUTO_ORBIT_RATE,
  blockSegments,
  motionDistance,
  orbitThetaOffset,
} from "./block-motion";

describe("blockSegments", () => {
  it("is empty when the first step is not flagged", () => {
    expect(blockSegments([{ morphMs: 1, holdMs: 1 }], 0)).toEqual([]);
  });

  it("covers the first hold, then each inside morph and hold", () => {
    const steps = [
      { morphMs: 100, holdMs: 1000, motionSpeed: 1 },
      { morphMs: 2000, holdMs: 500, motionSpeed: 3 },
    ];

    expect(blockSegments(steps, 0)).toEqual([
      { ms: 1000, fromSpeed: 1, toSpeed: 1 },
      { ms: 2000, fromSpeed: 1, toSpeed: 3 },
      { ms: 500, fromSpeed: 3, toSpeed: 3 },
    ]);
  });

  it("stops at the first unflagged step", () => {
    const steps = [
      { morphMs: 0, holdMs: 1000, motionSpeed: 1 },
      { morphMs: 1000, holdMs: 1000 },
      { morphMs: 1000, holdMs: 1000, motionSpeed: 1 },
    ];

    expect(blockSegments(steps, 0)).toHaveLength(1);
  });

  it("stops at the first flagged step of another render mode", () => {
    const steps = [
      { mode: "surface" as const, morphMs: 0, holdMs: 1000, motionSpeed: 1 },
      { mode: "surface" as const, morphMs: 500, holdMs: 500, motionSpeed: 2 },
      { mode: "flame" as const, morphMs: 1000, holdMs: 1000, motionSpeed: 2 },
    ];

    expect(blockSegments(steps, 0)).toEqual([
      { ms: 1000, fromSpeed: 1, toSpeed: 1 },
      { ms: 500, fromSpeed: 1, toSpeed: 2 },
      { ms: 500, fromSpeed: 2, toSpeed: 2 },
    ]);
  });
});

describe("motionDistance", () => {
  it("is speed times seconds during a hold", () => {
    const segments = [{ ms: 4000, fromSpeed: 2, toSpeed: 2 }];

    expect(motionDistance(segments, 1500)).toBeCloseTo(3);
  });

  it("integrates a linearly changing speed across a morph", () => {
    const segments = [{ ms: 2000, fromSpeed: 1, toSpeed: 3 }];

    // Average speed 2 over 2 s.
    expect(motionDistance(segments, 2000)).toBeCloseTo(4);
    // First half: speed 1 -> 2, average 1.5 over 1 s.
    expect(motionDistance(segments, 1000)).toBeCloseTo(1.5);
  });

  it("chains segments", () => {
    const segments = [
      { ms: 1000, fromSpeed: 1, toSpeed: 1 },
      { ms: 2000, fromSpeed: 1, toSpeed: 3 },
      { ms: 1000, fromSpeed: 3, toSpeed: 3 },
    ];

    expect(motionDistance(segments, 3500)).toBeCloseTo(1 + 4 + 1.5);
  });

  it("holds the total once the block's time is used up", () => {
    const segments = [{ ms: 1000, fromSpeed: 1, toSpeed: 1 }];

    expect(motionDistance(segments, 60_000)).toBeCloseTo(1);
  });

  it("is zero before the block starts", () => {
    const segments = [{ ms: 1000, fromSpeed: 1, toSpeed: 1 }];

    expect(motionDistance(segments, -500)).toBe(0);
  });

  it("does not depend on how the elapsed time is sampled", () => {
    const segments = [
      { ms: 700, fromSpeed: 0.5, toSpeed: 0.5 },
      { ms: 1300, fromSpeed: 0.5, toSpeed: 2.5 },
    ];
    let stepped = 0;
    for (let t = 0; t < 2000; t += 10) {
      stepped += motionDistance(segments, t + 10) - motionDistance(segments, t);
    }

    expect(stepped).toBeCloseTo(motionDistance(segments, 2000), 10);
  });
});

describe("orbitThetaOffset", () => {
  it("turns the orbit in the negative-theta direction at the base rate", () => {
    expect(orbitThetaOffset(2)).toBeCloseTo(-2 * AUTO_ORBIT_RATE);
  });
});

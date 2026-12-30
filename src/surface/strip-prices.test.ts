import {
  StripCostEvidence,
  STRIP_WORST_EVIDENCE_SAFETY,
} from "./strip-evidence";
import { stripPrices, type StripWork } from "./strip-prices";

const PLAIN: StripWork = {
  foldClass: false,
  fourD: false,
  measuredMsPerPx: null,
};
const LAMPS = { lights: 3, surfaceSamples: 2, shadowSteps: 48 };
const evidence = () => new StripCostEvidence();

describe("before anything has been measured", () => {
  it("a cheap system has no price for its first strip", () => {
    const prices = stripPrices(PLAIN, evidence());

    expect(prices.priorMsPerPx).toBeNull();
    expect(prices.maxStripPixels).toBeUndefined();
  });

  it("a fold system bounds its first strip, one strip harder than the queue", () => {
    const cheap = stripPrices(PLAIN, evidence());
    const fold = stripPrices({ ...PLAIN, foldClass: true }, evidence());

    expect(fold.priorMsPerPx).toBeGreaterThan(cheap.worstMsPerPx);
    expect(fold.worstMsPerPx).toBeGreaterThan(fold.queueWorstMsPerPx);
    expect(fold.queueWorstMsPerPx).toBe(fold.priorMsPerPx);
  });
});

describe("a lit picture", () => {
  it.each([false, true])(
    "costs more with every light, folded: %s",
    (foldClass) => {
      const lit = (lights: number) =>
        stripPrices(
          { ...PLAIN, foldClass, lighting: { ...LAMPS, lights } },
          evidence(),
        );

      const [three, six] = [lit(3), lit(6)];

      expect(three.priorMsPerPx).not.toBeNull();
      expect(six.priorMsPerPx).toBeCloseTo(2 * three.priorMsPerPx!, 9);
      expect(six.worstMsPerPx).toBeCloseTo(2 * three.worstMsPerPx, 9);
      expect(six.queueWorstMsPerPx).toBeCloseTo(2 * three.queueWorstMsPerPx, 9);
    },
  );

  it("is never priced below the same picture in the ordinary light", () => {
    const dim = { lights: 1, surfaceSamples: 1, shadowSteps: 1 };

    const { worstMsPerPx } = stripPrices(
      { ...PLAIN, lighting: dim },
      evidence(),
    );

    expect(worstMsPerPx).toBe(stripPrices(PLAIN, evidence()).worstMsPerPx);
  });

  it.each([
    { foldClass: false, fourD: false, cap: 512 },
    { foldClass: true, fourD: false, cap: 64 },
    { foldClass: false, fourD: true, cap: 64 },
    { foldClass: true, fourD: true, cap: 64 },
  ])(
    "takes at most $cap px a strip, folded: $foldClass, 4D: $fourD",
    ({ cap, ...kind }) => {
      const work = { ...PLAIN, ...kind, lighting: LAMPS };

      expect(stripPrices(work, evidence()).maxStripPixels).toBe(cap);
    },
  );
});

describe("once something has been measured", () => {
  it("the last preview sizes the first strip, whatever the class says", () => {
    const work = { ...PLAIN, foldClass: true, lighting: LAMPS };

    const prices = stripPrices({ ...work, measuredMsPerPx: 0.02 }, evidence());

    expect(prices.priorMsPerPx).toBe(0.02);
  });

  it("the dearest pixel of a finished picture replaces both bounds of the class", () => {
    const seen = evidence();
    seen.retire("completed", 0.5);

    const prices = stripPrices({ ...PLAIN, foldClass: true }, seen);

    expect(prices.worstMsPerPx).toBe(0.5 * STRIP_WORST_EVIDENCE_SAFETY);
    expect(prices.queueWorstMsPerPx).toBe(0.5 * STRIP_WORST_EVIDENCE_SAFETY);
  });
});

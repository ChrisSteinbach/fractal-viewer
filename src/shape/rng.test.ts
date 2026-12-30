import { iterationRng, mulberry32, uniform } from "./rng";

describe("mulberry32", () => {
  it("is deterministic for a given seed", () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    const seqA = [a(), a(), a(), a()];
    const seqB = [b(), b(), b(), b()];
    expect(seqA).toEqual(seqB);
  });

  // A saved seed must give the same picture in every version, so the numbers
  // themselves are fixed. Worked out in Python from the published algorithm.
  it.each([
    [0, [0.26642920868471265, 0.0003297457005828619, 0.2232720274478197]],
    [1, [0.6270739405881613, 0.002735721180215478, 0.5274470399599522]],
    [42, [0.6011037519201636, 0.44829055899754167, 0.8524657934904099]],
  ])("gives the numbers of the published generator for seed %i", (seed, is) => {
    const rng = mulberry32(seed);
    expect([rng(), rng(), rng()]).toEqual(is);
  });

  it("produces different sequences for different seeds", () => {
    const a = mulberry32(1);
    const b = mulberry32(2);
    expect(a()).not.toBe(b());
  });

  it("stays within [0, 1)", () => {
    const rng = mulberry32(12345);
    for (let i = 0; i < 1000; i++) {
      const v = rng();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});

describe("iterationRng", () => {
  it("gives each iteration the numbers of a seed of its own", () => {
    const { begin, draw } = iterationRng(42);
    for (const [iteration, seed] of [
      [0, 42],
      [1, 42 + 0x9e3779b9],
      [1000, 42 + 1000 * 0x9e3779b9],
    ]) {
      const own = mulberry32(seed);
      begin(iteration);
      expect([draw(), draw(), draw()]).toEqual([own(), own(), own()]);
    }
  });

  it("gives an iteration the same numbers whatever was drawn before it", () => {
    const { begin, draw } = iterationRng(7);
    begin(5);
    const first = draw();
    begin(4);
    draw();
    draw();
    begin(5);
    expect(draw()).toBe(first);
  });
});

describe("uniform", () => {
  it.each([
    [0, 3],
    [0.25, 4],
    [0.5, 5],
  ])("puts a draw of %f between 3 and 7 at %f", (drawn, at) => {
    expect(uniform(() => drawn, 3, 7)).toBe(at);
  });
});

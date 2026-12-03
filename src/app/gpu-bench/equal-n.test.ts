import {
  DEFAULT_EQUAL_N_CALLS,
  resolveEqualNCalls,
  resolveSeed,
} from "./equal-n";

describe("resolveEqualNCalls", () => {
  it("runs the calibrated default budget when the scenario sets none", () => {
    expect(resolveEqualNCalls(undefined, null)).toBe(DEFAULT_EQUAL_N_CALLS);
  });

  it("runs a scenario's own reduced budget", () => {
    expect(resolveEqualNCalls(1, null)).toBe(1);
  });

  it("lets the measurement override force one budget on every scenario", () => {
    expect(resolveEqualNCalls(1, "3")).toBe(3);
  });

  it.each([0, 4, 1.5])("refuses a scenario budget of %s calls", (calls) => {
    expect(() => resolveEqualNCalls(calls, null)).toThrow();
  });

  it.each(["0", "-1", "1.5", "two", ""])(
    "refuses the malformed override %o",
    (override) => {
      expect(() => resolveEqualNCalls(undefined, override)).toThrow();
    },
  );
});

describe("resolveSeed", () => {
  it("keeps the fixed seed when none is given", () => {
    expect(resolveSeed(null, 0xc0ffee)).toBe(0xc0ffee);
  });

  it("uses a given seed", () => {
    expect(resolveSeed("7", 0xc0ffee)).toBe(7);
  });

  it.each(["-1", "0x10", "4294967296", "seed", ""])(
    "refuses the malformed seed %o",
    (param) => {
      expect(() => resolveSeed(param, 0xc0ffee)).toThrow();
    },
  );
});

import {
  authorDepthLift,
  depthLiftIsActive,
  depthLiftIsNonFlat,
  resolveDepthLift,
} from "./depth-lift";

describe("resolveDepthLift", () => {
  it("resolves an absent block to off", () => {
    expect(resolveDepthLift(undefined)).toEqual({
      z: 0,
      w: 0,
      inflateZ: 0,
      inflateW: 0,
    });
  });

  it("reads non-finite amounts as zero", () => {
    expect(resolveDepthLift({ z: Number.NaN, w: Infinity })).toEqual({
      z: 0,
      w: 0,
      inflateZ: 0,
      inflateW: 0,
    });
  });

  it("is active only with a nonzero amount", () => {
    expect(depthLiftIsActive({ z: 0, w: 0 })).toBe(false);
    expect(depthLiftIsActive({ z: 0.4 })).toBe(true);
  });

  it("is non-flat only with a nonzero w", () => {
    expect(depthLiftIsNonFlat({ z: 1 })).toBe(false);
    expect(depthLiftIsNonFlat({ w: 1 })).toBe(true);
  });
});

describe("authorDepthLift", () => {
  it("removes the block when both amounts return to zero", () => {
    expect(authorDepthLift({ z: 0, w: 0 })).toBeUndefined();
  });

  it("writes only the nonzero keys", () => {
    expect(authorDepthLift({ z: 0.5, w: 0 })).toEqual({ z: 0.5 });
  });
});

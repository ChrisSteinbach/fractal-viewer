import { singularValues3, transformSigmas } from "./surface-de-transforms";

describe("singularValues3", () => {
  it("returns equal min/max for an identity matrix (the uniform-scale fast path)", () => {
    const sigmas = singularValues3([1, 0, 0, 0, 1, 0, 0, 0, 1]);
    expect(sigmas).toEqual({ min: 1, max: 1 });
  });
});

describe("transformSigmas", () => {
  it("returns exact scale extremes when there is no shear, ignoring rotation", () => {
    const sigmas = transformSigmas({
      id: 0,
      position: [0, 0, 0],
      rotation: [0.3, -0.7, 1.1],
      scale: [0.3, 0.7, 0.5],
    });
    expect(sigmas).toEqual({ min: 0.3, max: 0.7 });
  });

  it("takes the absolute value of a negative scale component", () => {
    const sigmas = transformSigmas({
      id: 0,
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [-0.6, 0.5, 0.5],
    });
    expect(sigmas.max).toBe(0.6);
  });
});

describe("transformSigmas with shear", () => {
  it("matches the closed-form golden-ratio singular values for a unit xy shear", () => {
    const phi = (1 + Math.sqrt(5)) / 2;
    const sigmas = transformSigmas({
      id: 0,
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [0.5, 0.5, 0.5],
      shear: [1, 0, 0],
    });
    expect(sigmas.max).toBeCloseTo(0.5 * phi, 10);
    expect(sigmas.min).toBeCloseTo(0.5 / phi, 10);
  });

  it("keeps the same singular values when a rotation is composed on top (rotation-invariance)", () => {
    const phi = (1 + Math.sqrt(5)) / 2;
    const sigmas = transformSigmas({
      id: 0,
      position: [0, 0, 0],
      rotation: [0.4, 0.2, -0.3],
      scale: [0.5, 0.5, 0.5],
      shear: [1, 0, 0],
    });
    expect(sigmas.max).toBeCloseTo(0.5 * phi, 10);
    expect(sigmas.min).toBeCloseTo(0.5 / phi, 10);
  });
});

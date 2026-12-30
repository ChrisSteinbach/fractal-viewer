import { balloonEcho, fogBand, pointsFogColor } from "./points-look";

describe("the fog of Points", () => {
  it("begins before the cloud and ends behind it", () => {
    const { near, far } = fogBand(10, 2);
    expect(near).toBeLessThan(8);
    expect(far).toBeGreaterThan(12);
  });

  it("closes in as it gets denser and leaves as it gets thinner", () => {
    const usual = fogBand(10, 2);
    const dense = fogBand(10, 2, 3);
    const thin = fogBand(10, 2, 0.5);
    expect(dense.near).toBeGreaterThan(usual.near);
    expect(dense.far).toBeLessThan(usual.far);
    // A near end that went back as well would only clear room behind the camera.
    expect(thin.near).toBe(usual.near);
    expect(thin.far).toBeGreaterThan(usual.far);
    expect(fogBand(10, 2, 0).far).toBeGreaterThan(1e6);
  });

  it("has a depth however small the cloud is", () => {
    const { near, far } = fogBand(10, 0.001);
    expect(far - near).toBeCloseTo(1);
  });

  it("takes the backdrop's colour, and the tint by its strength", () => {
    expect(pointsFogColor([0.2, 0.4, 0.6], [1, 0, 0], 0)).toEqual([
      0.2, 0.4, 0.6,
    ]);
    expect(pointsFogColor([0.2, 0.4, 0.6], [1, 0, 0], 1)).toEqual([1, 0, 0]);
  });
});

describe("the balloon echo of Points", () => {
  const ball = { center: [1, 2, 3], radius: 2 } as const;
  const echo = (radius: number, fog: number) =>
    balloonEcho({ center: [...ball.center], radius: ball.radius }, radius, fog);

  it("lies around the ball, so many times as large", () => {
    expect(echo(1.5, 1).center).toEqual([1, 2, 3]);
    expect(echo(1.5, 1).R).toBe(3);
  });

  it("fades out farther away in thin fog, but not endlessly far", () => {
    expect(echo(1.5, 0.5).fadeEnd).toBeCloseTo(echo(1.5, 1).fadeEnd * 2);
    expect(echo(1.5, 0).fadeEnd).toBeLessThan(echo(1.5, 1).fadeEnd * 7);
  });
});

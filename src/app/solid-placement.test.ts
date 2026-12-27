import { solidEchoBall, solidFloorBall } from "./solid-placement";
import type { SurfaceBall } from "../fractal/surface-de";

const cloud: SurfaceBall = { center: [1, 2, 3], radius: 4 };

describe("Solid placement", () => {
  it("uses the landed sphere for an ordinary 3D floor", () => {
    expect(solidFloorBall(cloud)).toEqual(cloud);
  });
  it("a finite carrier overrides floor placement but needs visible points", () => {
    expect(solidFloorBall(cloud, 6)).toEqual({ center: [0, 0, 0], radius: 6 });
    expect(solidFloorBall(null, 6)).toBeNull();
  });
  it("the installed grid owns the 4D origin while the cloud supplies its radius", () => {
    expect(solidEchoBall(null, () => cloud, [5, 6, 7])).toEqual({
      center: [5, 6, 7],
      radius: 4,
    });
  });
  it("a finite echo can survive an empty Points sample", () => {
    expect(solidEchoBall(7, () => null, [1, 1, 1])).toEqual({
      center: [0, 0, 0],
      radius: 7,
    });
  });
});

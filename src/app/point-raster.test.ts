import type { Vec3 } from "../fractal/types";
import { PointRaster, softDot, type Spot } from "./point-raster";

const SIZE = 9;
const RED: Vec3 = [1, 0, 0];
const GREEN: Vec3 = [0, 1, 0];
const BLACK: Vec3 = [0, 0, 0];

/** A pixel of the picture, counted from the left and from the top. */
const pixel = (raster: PointRaster, x: number, y: number, bloom = 0) =>
  [...raster.picture(bloom)].slice((y * SIZE + x) * 4, (y * SIZE + x) * 4 + 3);

/** A spot in the middle, so many pixels of the picture across. */
const middle = (raster: PointRaster, across: number, distance = 1): Spot => ({
  x: raster.edge / 2,
  y: raster.edge / 2,
  pixels: (across * raster.edge) / SIZE,
  distance,
});

function empty(): PointRaster {
  const raster = new PointRaster(SIZE);
  raster.paintBackdrop(() => BLACK);
  return raster;
}

describe("a picture made of points", () => {
  it("has its backdrop the right way up and the right way round", () => {
    const raster = new PointRaster(SIZE);
    raster.paintBackdrop((x, y) => [x / (SIZE - 1), y / (SIZE - 1), 0]);
    expect(pixel(raster, 0, SIZE - 1)).toEqual([0, 0, 0]);
    expect(pixel(raster, SIZE - 1, SIZE - 1)).toEqual([255, 0, 0]);
    expect(pixel(raster, 0, 0)).toEqual([0, 255, 0]);
  });

  it("shows the nearer of two solid points, whichever comes first", () => {
    const order = [
      [RED, GREEN],
      [GREEN, RED],
    ];
    for (const colors of order) {
      const raster = empty();
      for (const color of colors) {
        const spot = middle(raster, 3, color === RED ? 1 : 2);
        raster.solid(spot, spot.pixels, color, false);
      }
      expect(pixel(raster, 4, 4)).toEqual([255, 0, 0]);
    }
  });

  it("shows a solid point that is smaller than a pixel", () => {
    const raster = empty();
    raster.solid(middle(raster, 0.001), 0.001, RED, true);
    expect(pixel(raster, 4, 4)[0]).toBeGreaterThan(0);
  });

  it("adds up the light of points that shine through each other", () => {
    const paint = { profile: null, opacity: 0.25, times: 1 };
    const one = empty();
    one.translucent(middle(one, 3), RED, paint);
    const two = empty();
    two.translucent(middle(two, 3, 1), RED, paint);
    two.translucent(middle(two, 3, 2), RED, paint);
    const many = empty();
    many.translucent(middle(many, 3), RED, { ...paint, times: 2 });
    expect(pixel(one, 4, 4)[0]).toBe(64);
    expect(pixel(two, 4, 4)).toEqual([128, 0, 0]);
    expect(pixel(many, 4, 4)).toEqual([128, 0, 0]);
  });

  it("covers what is there with a point that is out of focus", () => {
    const raster = empty();
    raster.paintBackdrop(() => GREEN);
    const paint = { profile: null, opacity: 0.5, times: 1, over: true };
    raster.translucent(middle(raster, 3), RED, paint);
    expect(pixel(raster, 4, 4)).toEqual([128, 128, 0]);
  });

  it("hides what shines behind a solid point", () => {
    const raster = empty();
    const solid = middle(raster, 3, 1);
    raster.solid(solid, solid.pixels, RED, false);
    const paint = { profile: null, opacity: 1, times: 1 };
    raster.translucent(middle(raster, 3, 2), GREEN, paint);
    expect(pixel(raster, 4, 4)).toEqual([255, 0, 0]);
  });

  it("fades a soft point toward its rim and leaves its corners out", () => {
    const raster = empty();
    const paint = { profile: softDot, opacity: 1, times: 1 };
    raster.translucent(middle(raster, 7), RED, paint);
    const [center] = pixel(raster, 4, 4);
    const [toward] = pixel(raster, 6, 4);
    expect(center).toBe(255);
    expect(toward).toBeGreaterThan(0);
    expect(toward).toBeLessThan(center);
    expect(pixel(raster, 1, 1)).toEqual([0, 0, 0]);
  });

  it("darkens what lies right behind an edge", () => {
    const raster = new PointRaster(SIZE);
    raster.paintBackdrop(() => [1, 1, 1]);
    const spot = middle(raster, 3);
    raster.solid(spot, spot.pixels, RED, false);
    raster.shadeCreases(1, 1000);
    expect(pixel(raster, 4, 4)).toEqual([255, 0, 0]);
    expect(pixel(raster, 2, 4)[0]).toBeLessThan(255);
    expect(pixel(raster, 0, 0)).toEqual([255, 255, 255]);
  });

  it("lets only bright points bleed into their surroundings", () => {
    const paint = { profile: null, opacity: 1, times: 1 };
    const bright = empty();
    bright.translucent(middle(bright, 3), [1, 1, 1], paint);
    const dim = empty();
    dim.translucent(middle(dim, 3), [0.3, 0.3, 0.3], paint);
    expect(pixel(bright, 0, 4)).toEqual([0, 0, 0]);
    expect(pixel(bright, 0, 4, 1)[0]).toBeGreaterThan(0);
    expect(pixel(dim, 0, 4, 1)).toEqual([0, 0, 0]);
  });
});

import { glassGrid } from "./glass";
import {
  GLASS_LIGHT,
  GLASS_STUDIO,
  glassAdvance,
  glassCamera,
  glassCameraRay,
  glassFogged,
  glassLighting,
  glassPlace,
  glassRear,
  glassShadowMap,
  type GlassRoom,
} from "./glass-optics";
import type { Vec3 } from "../shape/vec";
import { lightFrom } from "../shape/vec";

const studio: GlassRoom = {
  center: [0, 0, 0],
  radius: 1,
  background: { top: [0.2, 0.4, 0.8], bottom: [0.9, 0.8, 0.7] },
  ...GLASS_STUDIO,
};
const clearAir = { density: 0, tint: [0, 0, 0] as Vec3, strength: 0 };

describe("the room around rounded glass", () => {
  it("lights the studio from where Surface's light stands by default", () => {
    lightFrom(135, 50).forEach((v, k) =>
      expect(GLASS_LIGHT[k]).toBeCloseTo(v, 12),
    );
    expect(glassLighting(studio).direction).toBe(GLASS_LIGHT);
  });

  it("lets the backdrop color the light by the environment's strength", () => {
    const lit = (environment: number) =>
      glassLighting({
        ...studio,
        light: { direction: GLASS_LIGHT, ambient: 0.25, environment },
      }).floorTint;
    expect(lit(0)).toEqual([1, 1, 1]);
    expect(lit(1)).toEqual([0.25, 0.5, 1]);
    expect(lit(0.5)[0]).toBeCloseTo(0.625, 12);
  });

  it("leaves a shadowed floor the ambient share of the light", () => {
    const room: GlassRoom = {
      ...studio,
      emission: 0,
      fog: clearAir,
      light: { direction: lightFrom(20, 30), ambient: 0.4, environment: 0 },
    };
    const floor = (shadow: number) =>
      glassRear(
        room,
        [0, 3, 0],
        [0, -1, 0],
        [0.1, 0.1, 0.1],
        () => [shadow, shadow, shadow],
        0,
      )[0];
    // The light stands at 30 degrees, so half of its share lands.
    expect(floor(0) / floor(1)).toBeCloseTo(0.4 / (0.4 + 0.6 * 0.5), 8);
  });

  it("keeps the whole shadow on its map at every height of the light", () => {
    const grid = glassGrid(
      { center: [0.3, 0, -0.2, 0], radius: 1, extent: 1.4 },
      null,
    );
    for (const azimuth of [-150, -45, 0, 100])
      for (const height of [5, 12, 30, 50, 85]) {
        const direction = lightFrom(azimuth, height);
        const map = glassShadowMap(
          grid,
          {
            ...studio,
            center: grid.center,
            light: { direction, ambient: 0.25, environment: 0 },
          },
          256,
        );
        const wide = map.h * 256;
        for (let i = 0; i < 200; i++) {
          // Points all over the ball that holds the glass.
          const y = 1 - (2 * (i + 0.5)) / 200;
          const out = Math.sqrt(1 - y * y);
          const p = glassAdvance(
            grid.center,
            [out * Math.cos(2.4 * i), y, out * Math.sin(2.4 * i)],
            grid.bound,
          );
          const down = (map.y - p[1]) / direction[1];
          const [x, , z] = glassAdvance(p, direction, down);
          const [c, s] = map.axis;
          const across = [
            (x * c + z * s - map.lo[0]) / (wide * map.stretch),
            (z * c - x * s - map.lo[1]) / wide,
          ];
          for (const at of across) {
            expect(at).toBeGreaterThan(0);
            expect(at).toBeLessThan(1);
          }
        }
      }
  });

  it("puts fog on the glass of a scene, and none on the studio's", () => {
    const light: Vec3 = [0.5, 0.5, 0.5];
    const sky: Vec3 = [0.2, 0.4, 0.8];
    const seen = (fog: GlassRoom["fog"], depth: number) =>
      glassFogged({ ...studio, fog }, light, depth, sky);
    expect(seen(undefined, 50)).toBe(light);
    seen(clearAir, 50).forEach((c) => expect(c).toBeCloseTo(0.5, 12));
    seen({ ...clearAir, density: 1 }, 50).forEach((c, k) =>
      expect(c).toBeCloseTo(sky[k] ** 2.2, 12),
    );
    seen({ density: 1, tint: [1, 0, 0], strength: 1 }, 50).forEach((c, k) =>
      expect(c).toBeCloseTo(k ? 0 : 1, 12),
    );
  });

  it("tells what a click on the picture shows: the glass, the floor or the sky", () => {
    // A ball of glass, 0.8 in radius.
    const grid = glassGrid(
      { center: [0, 0, 0, 0], radius: 1, extent: 1 },
      null,
      {},
      40,
    );
    const volume = new Float32Array(grid.size ** 3 * 4);
    for (let i = 0; i < grid.size ** 3; i++) {
      const at = [
        i % grid.size,
        Math.floor(i / grid.size) % grid.size,
        Math.floor(i / grid.size ** 2),
      ].map((n, k) => grid.lo[k] + n * grid.h);
      volume[4 * i + 3] = (Math.hypot(...at) - 0.8) / grid.radius;
    }
    const place = (
      eye: Vec3,
      dir: Vec3,
      room = studio,
      core?: (o: Vec3, r: Vec3, limit: number) => { t: number; color: Vec3 },
    ) =>
      glassPlace(
        {
          grid,
          volume,
          tint: 0,
          random: () => 0.5,
          rear: () => [0, 0, 0],
          core,
        },
        room,
        eye,
        dir,
      );
    const near = (at: Vec3 | null, to: Vec3) =>
      to.forEach((v, k) => expect(at![k]).toBeCloseTo(v, 2));

    near(place([0, 0, 5], [0, 0, -1]), [0, 0, 0.8]);
    near(place([3, 1, 0], [0, -1, 0]), [3, -1.02, 0]);
    expect(place([3, 1, 0], [0, 1, 0])).toBeNull();
    expect(place([3, 1, 0], [0, -1, 0], { ...studio, pattern: -1 })).toBeNull();
    // Out where the floor has faded into the sky.
    expect(place([30, 1, 0], [0, -1, 0])).toBeNull();
    // From inside the glass: its far side, or what it holds on the way there.
    near(place([0, 0, 0.5], [0, 0, -1]), [0, 0, -0.8]);
    near(
      place([0, 0, 0.5], [0, 0, -1], studio, () => ({
        t: 0.3,
        color: [1, 1, 1],
      })),
      [0, 0, 0.2],
    );
  });

  it("sees the plane that is sharp from the whole lens at once", () => {
    const camera = {
      ...glassCamera([1, 2, 4], [0, 0, 0], [0, 1, 0], 50),
      lens: { radius: 0.3, focus: 3 },
    };
    const at = [0.6, -0.3] as const;
    const pinhole = glassCameraRay({ ...camera, lens: undefined }, at, 1.5);
    const along = (v: Vec3) =>
      v.reduce((sum, c, k) => sum + c * camera.forward[k], 0);
    const sharp = glassAdvance(pinhole.o, pinhole.r, 3 / along(pinhole.r));
    for (const place of [
      [0, 0],
      [1, 0],
      [-0.5, 0.7],
    ] as const) {
      const { o, r } = glassCameraRay(camera, at, 1.5, place);
      expect(Math.hypot(...glassAdvance(o, camera.eye, -1))).toBeCloseTo(
        0.3 * Math.hypot(...place),
        12,
      );
      const reached = glassAdvance(
        o,
        r,
        along(glassAdvance(sharp, o, -1)) / along(r),
      );
      reached.forEach((v, k) => expect(v).toBeCloseTo(sharp[k], 12));
    }
  });
});

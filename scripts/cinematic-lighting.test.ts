import {
  createCinematicLighting,
  traceLightVisibility,
  type CinematicDiskLight,
} from "./cinematic-lighting";
import {
  renderPreview,
  type PreviewLinearHit,
  type PreviewScene,
} from "./de-preview";

const hit: PreviewLinearHit = {
  px: 3,
  py: 5,
  imageWidth: 40,
  imageHeight: 40,
  epsilon: 0.001,
  p: [0, 0, 0],
  n: [0, 1, 0],
  rd: [0, -1, 0],
  t: 2,
  light: [0, 1, 0],
  shadow: 1,
  ao: 1,
  steps: 1,
  bg: [0, 0, 0],
};

describe("finite DE light visibility", () => {
  const options = { epsilon: 1e-4, maxSteps: 256, stepScale: 1 };

  it("ignores an obstacle beyond the emitter", () => {
    const result = traceLightVisibility(
      (p) => Math.hypot(p[0], p[1], p[2] - 3) - 0.2,
      [0, 0, 0],
      [0, 0, 2],
      0.4,
      options,
    );
    expect(result.status).toBe("visible");
    expect(result.fraction).toBe(1);
  });

  it("keeps a light mounted just in front of a wall at full strength", () => {
    // The wall sits 0.1 behind the emitter, inside its 0.4 radius: a DE
    // cannot tell behind from in front, so only the scored part of the
    // segment may shadow. Half-stride damping walks the ray up to the
    // emitter in small steps, where an unscored tail would read ~0.79.
    const result = traceLightVisibility(
      (p) => 2.1 - p[2],
      [0, 0, 0],
      [0, 0, 2],
      0.4,
      { ...options, stepScale: 0.5 },
    );
    expect(result.status).toBe("visible");
    expect(result.fraction).toBe(1);
  });

  it("opens visibility through a geometric aperture in the same wall", () => {
    const wall = (p: [number, number, number]) => Math.abs(p[2] - 1) - 0.05;
    const closed = traceLightVisibility(
      wall,
      [0, 0, 0],
      [0, 0, 2],
      0.4,
      options,
    );
    const open = traceLightVisibility(
      (p) => Math.max(wall(p), 0.3 - Math.hypot(p[0], p[1])),
      [0, 0, 0],
      [0, 0, 2],
      0.4,
      options,
    );
    expect(closed.status).toBe("occluded");
    expect(closed.fraction).toBe(0);
    expect(open.status).toBe("visible");
    expect(open.fraction).toBe(1);
  });

  it("keeps a clear ray lit across a jump in the distance bound", () => {
    const result = traceLightVisibility(
      (p) => (p[2] < 0.05 ? 0.1 : 0.4),
      [0, 0, 0],
      [0, 0, 2],
      0.4,
      options,
    );
    expect(result.status).toBe("visible");
    expect(result.fraction).toBe(1);
  });

  it("does not invent visibility when its work budget runs out", () => {
    const result = traceLightVisibility(
      () => 0.002,
      [0, 0, 0],
      [0, 0, 2],
      0.4,
      { ...options, maxSteps: 2 },
    );
    expect(result.status).toBe("exhausted");
    expect(result.fraction).toBe(0);
    expect(result.evaluations).toBe(2);
  });

  it("distinguishes an invalid distance query from visible space", () => {
    const result = traceLightVisibility(
      () => NaN,
      [0, 0, 0],
      [0, 0, 2],
      0.4,
      options,
    );
    expect(result.status).toBe("invalid");
  });
});

/** A thin plate at height 1 covering x <= 0: its edge runs along z above
 * the origin, so a receiver on the floor crosses the shadow edge at x = 0. */
const halfPlate = (p: [number, number, number]): number => {
  const qx = p[0];
  const qy = Math.abs(p[1] - 1) - 0.02;
  return (
    Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0)
  );
};

const plateVisibility = (x: number, radius: number): number =>
  traceLightVisibility(halfPlate, [x, 0.001, 0], [0, 2, 0], radius, {
    epsilon: 1e-4,
    maxSteps: 256,
    stepScale: 1,
  }).fraction;

describe("smooth disk shadows", () => {
  it("crosses a shadow edge through a continuous penumbra", () => {
    const xs = Array.from({ length: 41 }, (_, i) => -0.2 + i * 0.02);
    const fractions = xs.map((x) => plateVisibility(x, 0.4));
    for (let i = 1; i < fractions.length; i++)
      expect(fractions[i]).toBeGreaterThanOrEqual(fractions[i - 1]);
    expect(fractions[0]).toBe(0);
    expect(fractions[fractions.length - 1]).toBe(1);
    const partial = fractions.filter((v) => v > 0.02 && v < 0.98);
    expect(partial.length).toBeGreaterThanOrEqual(5);
  });

  it("widens the penumbra for a larger disk at the same distance", () => {
    expect(plateVisibility(0.1, 0.6)).toBeLessThan(plateVisibility(0.1, 0.2));
  });

  it("gives the same answer every time for the same point", () => {
    expect(plateVisibility(0.07, 0.4)).toBe(plateVisibility(0.07, 0.4));
  });
});

describe("the complete reference lighting model", () => {
  const light: CinematicDiskLight = {
    position: [0, 2, 0],
    normal: [0, -1, 0],
    radius: 0.8,
    color: [1, 1, 1],
    intensity: 6,
  };
  it("matches the exact on-axis disk irradiance at any disk size", () => {
    for (const radius of [0.2, 0.8]) {
      const expected = 6 / (Math.PI * Math.PI * (4 + radius * radius));
      const lighting = createCinematicLighting({
        de: () => 10,
        stepScale: 1,
        lights: [{ ...light, radius }],
        material: { albedo: [1, 1, 1], ambient: [0, 0, 0], specular: 0 },
      });
      const actual = lighting.shadeLinear(hit);
      expect(Math.abs(actual[0] / expected - 1)).toBeLessThan(1e-12);
      expect(actual[1]).toBe(actual[0]);
      expect(actual[2]).toBe(actual[0]);
    }
  });

  it("darkens the ambient fill in a crevice and leaves it open on a plane", () => {
    const ambientOnly = (de: (p: [number, number, number]) => number) =>
      createCinematicLighting({
        de,
        stepScale: 1,
        lights: [{ ...light, intensity: 0 }],
        material: { albedo: [1, 1, 1], ambient: [0.2, 0.2, 0.2], specular: 0 },
        occlusion: { boundingRadius: 1 },
      }).shadeLinear(hit);
    const plane = (p: [number, number, number]) => p[1];
    const crevice = (p: [number, number, number]) =>
      Math.min(p[1], Math.abs(p[0] - 0.03));
    expect(ambientOnly(plane)[0]).toBeCloseTo(0.2, 12);
    expect(ambientOnly(crevice)[0]).toBeLessThan(0.19);
  });

  it("changes surface illumination when a light moves behind an occluder", () => {
    const poses: CinematicDiskLight[] = [
      { ...light, radius: 0.05 },
      { ...light, position: [2, 0.2, 0], normal: [-2, -0.2, 0], radius: 0.05 },
    ];
    const surfaces = poses.map((moved) =>
      createCinematicLighting({
        de: (p) => Math.abs(p[1] - 1) - 0.05,
        stepScale: 1,
        lights: [moved],
        material: { ambient: [0, 0, 0], specular: 0 },
      }).shadeLinear(hit),
    );
    expect(surfaces[0]).toEqual([0, 0, 0]);
    expect(surfaces[1][0]).toBeGreaterThan(0.001);
  });

  it("opens surface illumination through a geometric gap in the occluder", () => {
    const wall = (p: [number, number, number]) => Math.abs(p[1] - 1) - 0.05;
    const aperture = (p: [number, number, number]) =>
      Math.max(wall(p), 0.3 - Math.hypot(p[0], p[2]));
    const colors = [wall, aperture].map((de) => {
      const lighting = createCinematicLighting({
        de,
        stepScale: 1,
        lights: [{ ...light, radius: 0.05 }],
        material: { ambient: [0, 0, 0], specular: 0 },
      });
      return { surface: lighting.shadeLinear(hit), stats: lighting.stats };
    });
    expect(colors[0].surface).toEqual([0, 0, 0]);
    expect(colors[1].surface[0]).toBeGreaterThan(0.01);
    expect(colors[1].stats.surfaceVisibility.exhausted).toBe(0);
  });

  it("reassembles independently rendered bands byte for byte", () => {
    const makeScene = (): PreviewScene => {
      const de = (p: [number, number, number]) => Math.hypot(...p) - 0.65;
      const lighting = createCinematicLighting({
        de,
        stepScale: 1,
        lights: [light],
        occlusion: { boundingRadius: 1 },
      });
      return {
        de,
        boundingRadius: 1,
        stepScale: 1,
        fog: false,
        ao: false,
        shadow: false,
        ...lighting,
      };
    };
    const size = 24;
    const full = renderPreview(makeScene(), size);
    const assembled = new Uint8Array(full.rgb.length);
    for (const [y, height] of [
      [0, 5],
      [5, 11],
      [16, 8],
    ]) {
      const band = renderPreview(makeScene(), size, {
        x: 0,
        y,
        width: size,
        height,
      });
      assembled.set(band.rgb, y * size * 3);
    }
    expect(assembled).toEqual(full.rgb);
  });
});

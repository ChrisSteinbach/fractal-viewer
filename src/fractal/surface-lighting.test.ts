import {
  DEFAULT_SURFACE_LIGHTING,
  cloneSurfaceLighting,
  resolveSurfaceLighting,
  surfaceLightingEqual,
  surfaceLightingRuntime,
} from "./surface-lighting";

describe("authored Surface lighting", () => {
  it("clones authoring without changing finite values or sharing mutable vectors", () => {
    const authored = cloneSurfaceLighting(DEFAULT_SURFACE_LIGHTING);
    authored.roughness = 0;
    authored.lights[0].normal = [2, -3, 4];
    const copy = cloneSurfaceLighting(authored);
    expect(copy).toEqual(authored);
    copy.lights[0].position[0] = 999;
    copy.lights[0].color[0] = 0.9;
    expect(authored.lights[0].position[0]).not.toBe(999);
    expect(authored.lights[0].color[0]).not.toBe(0.9);
  });

  it("calls two rigs equal exactly when they trace the same light", () => {
    const rig = cloneSurfaceLighting(DEFAULT_SURFACE_LIGHTING);
    expect(surfaceLightingEqual(rig, { ...rig, exposure: 2 })).toBe(true);
    const dimmer = cloneSurfaceLighting(rig);
    dimmer.lights[1].intensity /= 2;
    expect(surfaceLightingEqual(rig, dimmer)).toBe(false);
    expect(surfaceLightingEqual(rig, { ...rig, lights: [] })).toBe(false);
  });

  it("resolves render domains while preserving explicit zero flux", () => {
    const authored = cloneSurfaceLighting(DEFAULT_SURFACE_LIGHTING);
    authored.lights.push(authored.lights[0]);
    authored.lights[0].normal = [0, 0, 0];
    authored.lights[0].intensity = 0;
    authored.roughness = 0;
    const resolved = resolveSurfaceLighting(authored);
    expect(resolved.lights).toHaveLength(2);
    expect(resolved.lights[0].normal).toEqual([0, -1, 0]);
    expect(resolved.lights[0].intensity).toBe(0);
    expect(resolved.roughness).toBeGreaterThan(0);
  });

  it("keeps sample quality separate from authored look in both dimensions", () => {
    const three = surfaceLightingRuntime({
      dimension: 3,
      boundingRadius: 2,
      sampleIndex: 5,
    });
    const four = surfaceLightingRuntime({
      dimension: 4,
      boundingRadius: 2,
      sampleIndex: 5,
    });
    expect(three).toEqual({
      surfaceSamples: 1,
      shadowSteps: 128,
      epsilon: 0.0004,
      sampleIndex: 5,
    });
    expect(four).toEqual({
      surfaceSamples: 1,
      shadowSteps: 256,
      epsilon: 0.0004,
      sampleIndex: 5,
    });
  });
});

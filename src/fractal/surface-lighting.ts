/** Authored displayed-space disk lights. Colors are linear; intensity is
 * total emitted flux, independent of disk radius. A posed 4D
 * slice uses this same 3D vocabulary. Absent lighting selects the legacy
 * shader rather than a resolved rig.
 *
 * There is deliberately no participating medium in this light. One shipped and
 * was REMOVED on its measured cost: a full-pane cathedral settle put 95% of GPU
 * time in the mist and did not reach 10% of its first antialiasing pass in five
 * minutes on an RX 7900 XTX, where the same scene without it settles all
 * eight passes in 130 s. The record is in docs/cinematic-surface-lighting.md.
 * Mist is REAL LIGHT's (real-light-mist.ts), whose rays go through a coarse copy
 * of the shape: there it adds a twentieth to a picture's time. */
import type { Vec3 } from "./types";

export interface SurfaceDiskLight {
  position: Vec3;
  normal: Vec3;
  radius: number;
  color: Vec3;
  intensity: number;
}

export interface SurfaceLighting {
  lights: SurfaceDiskLight[];
  ambient: Vec3;
  /** Defaults for classic finish slots; authored finishes retain their lobe. */
  specular: number;
  roughness: number;
  /** Camera exposure in stops, or absent for the classic picture. It belongs
   * to the last step from averaged light to screen color
   * (surface-exposure.ts), so the transport below never reads it and the
   * frozen lanes do not carry it. */
  exposure?: number;
}

export const SURFACE_LIGHTING_MAX_LIGHTS = 2;
export const SURFACE_LIGHTING_MAX_SHADOW_STEPS = 256;
export const SURFACE_LIGHTING_LANE_COUNT = 9;
export const SURFACE_LIGHTING_RUNTIME_LANE = 8;

/** The rig a new Surface lighting starts from. Its exposure is set against
 * default lighting, which it replaces on entry: the key lights a face
 * turned toward it near the classic directional light's full level, and
 * the ambient fill matches the classic 0.25 shadow floor. The key stands
 * far enough out that inverse-square falloff stays within about three
 * times across a unit-scale object, and its disk is wide enough to give
 * the classic penumbra's softness (distance / radius near 8). */
export const DEFAULT_SURFACE_LIGHTING: SurfaceLighting = {
  lights: [
    {
      position: [-3, 4.5, 3],
      normal: [3, -4.5, -3],
      radius: 0.7,
      color: [1, 0.9, 0.78],
      intensity: 320,
    },
    {
      position: [3, 1.5, -3],
      normal: [-3, -1.5, 3],
      radius: 0.6,
      color: [0.62, 0.76, 1],
      intensity: 60,
    },
  ],
  ambient: [0.16, 0.17, 0.2],
  specular: 0.18,
  roughness: 0.32,
};

const finite = (x: number, fallback: number): number =>
  Number.isFinite(x) ? x : fallback;
const bounded = (x: number, lo: number, hi: number, fallback: number): number =>
  Math.min(hi, Math.max(lo, finite(x, fallback)));
const vector = (v: Vec3, fallback: Vec3, lo: number, hi: number): Vec3 =>
  v.map((x, i) => bounded(x, lo, hi, fallback[i])) as Vec3;

/** Clone authored values without resolving: persistence retains finite input. */
export function cloneSurfaceLighting(value: SurfaceLighting): SurfaceLighting {
  return {
    ...value,
    ambient: [...value.ambient],
    lights: value.lights.map((light) => ({
      ...light,
      position: [...light.position],
      normal: [...light.normal],
      color: [...light.color],
    })),
  };
}

/** The renderer alone owns domains; scene/link codecs preserve finite values.
 * Finite bounds also keep squared distances and HDR products inside f32. */
export function resolveSurfaceLighting(
  value: SurfaceLighting,
): SurfaceLighting {
  const lights = value.lights
    .slice(0, SURFACE_LIGHTING_MAX_LIGHTS)
    .map((light) => {
      const raw = vector(light.normal, [0, -1, 0], -1e6, 1e6);
      const length = Math.hypot(...raw);
      const normal: Vec3 =
        length > 1e-10
          ? [raw[0] / length, raw[1] / length, raw[2] / length]
          : [0, -1, 0];
      return {
        position: vector(light.position, [0, 0, 0], -1e6, 1e6),
        normal,
        radius: bounded(light.radius, 1e-5, 1e6, 0.1),
        color: vector(light.color, [1, 1, 1], 0, 1e4),
        intensity: bounded(light.intensity, 0, 1e8, 0),
      };
    });
  return {
    lights,
    ambient: vector(value.ambient, [0.025, 0.03, 0.045], 0, 1e4),
    specular: bounded(value.specular, 0, 1, 0.18),
    roughness: bounded(value.roughness, 0.03, 1, 0.32),
  };
}

/** Whether two rigs send the tracers the same light. Their exposures may
 * differ: that is the last step's, and changing it retraces nothing. */
export function surfaceLightingEqual(
  a: SurfaceLighting,
  b: SurfaceLighting,
): boolean {
  const lanes = surfaceLightingLanes(b);
  return surfaceLightingLanes(a).every((value, i) => value === lanes[i]);
}

/** The fill an ambient-occlusion probe darkens under an authored rig: the
 * resolved ambient's brightest channel. It takes the classic scalar
 * ambient's place in the renderers' AO-taps gate, so crevices darken
 * whenever the rig has any fill, whatever the classic slider reads. */
export function surfaceLightingAmbientLevel(value: SurfaceLighting): number {
  return Math.max(...resolveSurfaceLighting(value).ambient);
}

/** One progressive sample's bounded work, independent of authored look.
 * `surfaceSamples` and `sampleIndex` are RETIRED: the transport became
 * deterministic (surface-lighting-shader.ts) and reads neither, but both
 * keep their frozen lane words so no offset moves. */
export interface SurfaceLightingRuntime {
  surfaceSamples: number;
  shadowSteps: number;
  sampleIndex: number;
  epsilon: number;
}

export function surfaceLightingRuntime(options: {
  dimension: 3 | 4;
  boundingRadius: number;
  sampleIndex?: number;
}): SurfaceLightingRuntime {
  return {
    surfaceSamples: 1,
    shadowSteps: options.dimension === 4 ? 256 : 128,
    sampleIndex: options.sampleIndex ?? 0,
    epsilon: Math.max(1e-7, options.boundingRadius * 2e-4),
  };
}

/** Frozen vec4 lane order shared by both GLSL tracers and ShadeParams' tail.
 * 0..5: two(position/radius, normal/flux, color/unused); 6 ambient/specular;
 * 7 roughness/count/world epsilon; 8 retired sample count/shadow budget/
 * retired pass index. */
export function surfaceLightingLanes(
  authored: SurfaceLighting,
  runtime: SurfaceLightingRuntime = surfaceLightingRuntime({
    dimension: 3,
    boundingRadius: 1,
  }),
): Float32Array {
  const lighting = resolveSurfaceLighting(authored);
  const lanes = new Float32Array(SURFACE_LIGHTING_LANE_COUNT * 4);
  lighting.lights.forEach((light, i) => {
    lanes.set([...light.position, light.radius], i * 12);
    lanes.set([...light.normal, light.intensity], i * 12 + 4);
    lanes.set([...light.color, 0], i * 12 + 8);
  });
  lanes.set([...lighting.ambient, lighting.specular], 24);
  lanes.set(
    [
      lighting.roughness,
      lighting.lights.length,
      bounded(runtime.epsilon, 1e-8, 1e4, 0.0002),
      0,
    ],
    28,
  );
  lanes.set(
    [
      Math.floor(bounded(runtime.surfaceSamples, 1, 8, 1)),
      Math.floor(bounded(runtime.shadowSteps, 1, 256, 128)),
      Math.floor(bounded(runtime.sampleIndex, 0, 0xffffff, 0)),
      0,
    ],
    32,
  );
  return lanes;
}

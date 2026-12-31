/**
 * CPU reference for finite disk lights: the oracle of the production
 * transport in `src/distance/surface-lighting-shader.ts`, term for term.
 * Geometry, including a rotor-posed 4D slice, arrives as ONE displayed-space
 * DE. This does not upgrade a heuristic DE to a certificate.
 *
 * Light intensity is total emitted flux. A disk is shaded from its centre
 * with its size entering analytically: irradiance flux / (PI * (d^2 + r^2)),
 * the disk's exact on-axis value; a DE penumbra measured in units of the
 * disk's angular radius; and a highlight lobe widened by that same extent.
 * Nothing is sampled, so a frame is deterministic and capture bands
 * reproduce the whole frame exactly. The model this replaced sampled one
 * random disk point per light per pass and read as grain in every penumbra
 * (docs/cinematic-surface-lighting.md, "Smooth authored lights"). The
 * emitter itself is not camera-visible geometry. Ambient fill is authored
 * irradiance, darkened by the production five-probe occlusion when the
 * caller supplies the geometry's bounding radius.
 *
 * THE BOUNDED HOMOGENEOUS MEDIUM THIS REFERENCE ALSO CARRIED IS GONE. It
 * was single scattering with scalar extinction and an RGB scattering albedo,
 * and it was correct; it was removed because it could not be rendered — 95%
 * of a full-pane cathedral's GPU time, and no judgeable frame in ten
 * minutes. What it would take to bring one back is recorded in
 * docs/cinematic-surface-lighting.md, not here.
 */
import {
  type DistanceEstimator,
  type PreviewLinearHit,
  type PreviewRay,
  type Vec3,
} from "./de-preview.ts";

export interface CinematicDiskLight {
  position: Vec3;
  /** Outward emitting normal; one-sided disk, normalized on construction. */
  normal: Vec3;
  radius: number;
  /** Linear RGB. */
  color: Vec3;
  /** Total flux, independent of disk size. */
  intensity: number;
}

export interface CinematicMaterial {
  albedo?: Vec3 | ((hit: PreviewLinearHit) => Vec3);
  /** Linear ambient irradiance (already divided by PI). */
  ambient?: Vec3;
  /** Diffuse/specular mixture in [0,1]. */
  specular?: number;
  roughness?: number;
}

export interface LightVisibilityOptions {
  /** Fixed displayed-world tolerance, independent of image/sample size. */
  epsilon: number;
  maxSteps: number;
  /** Same damping as the primary DE; no minimum stride can skip a blocker. */
  stepScale: number;
}

export type LightVisibilityStatus =
  "visible" | "occluded" | "exhausted" | "invalid";

export interface LightVisibility {
  status: LightVisibilityStatus;
  /** Visible fraction of the disk in [0, 1]; nonzero only when visible. */
  fraction: number;
  steps: number;
  evaluations: number;
}

export interface VisibilityStats {
  rays: number;
  evaluations: number;
  steps: number;
  visible: number;
  /** Visible rays whose disk was partly covered: penumbra. */
  penumbra: number;
  occluded: number;
  exhausted: number;
  invalid: number;
}

export interface CinematicLightingStats {
  /** One centre-ray visibility query per lit light per shaded point. */
  lightQueries: number;
  surfaceVisibility: VisibilityStats;
  occlusionQueries: number;
}

export interface CinematicLightingOptions {
  de: DistanceEstimator;
  stepScale: number;
  /** The proof's small rig: up to two authored emitters. */
  lights: readonly CinematicDiskLight[];
  material?: CinematicMaterial;
  visibility?: { epsilon?: number; maxSteps?: number };
  /** The production ambient-occlusion probe; absent leaves ambient open. */
  occlusion?: { boundingRadius: number; taps?: number };
}

const dot = (a: Vec3, b: Vec3): number =>
  a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const addScaled = (p: Vec3, d: Vec3, t: number): Vec3 => [
  p[0] + d[0] * t,
  p[1] + d[1] * t,
  p[2] + d[2] * t,
];
const normalized = (v: Vec3): Vec3 => {
  const length = Math.hypot(...v);
  return [v[0] / length, v[1] / length, v[2] / length];
};
const vectorFinite = (v: Vec3): boolean => v.every(Number.isFinite);
const colorValid = (v: Vec3): boolean =>
  vectorFinite(v) && v.every((x) => x >= 0);

/** The visible fraction of a disk of `radius` centred at `to`, seen from
 * `from`: the narrowest angular clearance any surface leaves the centre
 * ray, in units of the disk's angular radius, mapped through smoothstep.
 * Triangulate the closest approach while the bound falls. A rising bound
 * scores its own angular clearance. Reaching the emitter is tested before
 * contact, and the segment's last radius is never scored, so geometry behind the
 * emitter cannot shadow it. Contact within `epsilon` is a full shadow;
 * exhaustion and nonfinite estimates refuse and never leak light. The
 * caller lifts a surface origin off the surface. */
export function traceLightVisibility(
  de: DistanceEstimator,
  from: Vec3,
  to: Vec3,
  radius: number,
  options: LightVisibilityOptions,
): LightVisibility {
  const { epsilon, maxSteps, stepScale } = options;
  const delta = sub(to, from);
  const length = Math.hypot(...delta);
  let steps = 0;
  let evaluations = 0;
  const result = (
    status: LightVisibilityStatus,
    fraction = 0,
  ): LightVisibility => ({ status, fraction, steps, evaluations });
  if (
    !Number.isFinite(length) ||
    !(radius > 0 && Number.isFinite(radius)) ||
    !(epsilon > 0 && Number.isFinite(epsilon)) ||
    !(stepScale > 0 && stepScale <= 1) ||
    !Number.isInteger(maxSteps) ||
    maxSteps < 1
  ) {
    return result("invalid");
  }
  if (length === 0) return result("visible", 1);
  const direction: Vec3 = [
    delta[0] / length,
    delta[1] / length,
    delta[2] / length,
  ];
  const softness = length / radius;
  let clearance = 1;
  let previous = 1e20;
  let t = 0;
  while (steps < maxSteps) {
    const d = de(addScaled(from, direction, t));
    evaluations++;
    if (!Number.isFinite(d)) return result("invalid");
    if (d < 0) return result("occluded");
    const stride = d * stepScale;
    if (stride >= length - t) {
      const v = Math.min(1, Math.max(0, clearance));
      return result("visible", v * v * (3 - 2 * v));
    }
    if (d <= epsilon) return result("occluded");
    if (length - t > radius) {
      const y = d < previous ? (d * d) / (2 * previous) : 0;
      const closest = Math.sqrt(Math.max(d * d - y * y, 0));
      clearance = Math.min(
        clearance,
        (softness * closest) / Math.max(t - y, epsilon),
      );
      if (clearance <= 0.001) return result("occluded");
    }
    if (!(t + stride > t)) return result("invalid");
    previous = d;
    t += stride;
    steps++;
  }
  return result("exhausted");
}

/** The production tracers' ambient occlusion: `taps` DE probes along the
 * normal at 0.02 R spacing, each scoring how far the free space falls short
 * of its height, weighted 0.6 per step, at 0.85 strength. */
export function classicOcclusion(
  de: DistanceEstimator,
  p: Vec3,
  n: Vec3,
  boundingRadius: number,
  taps = 5,
): number {
  let occ = 0;
  let weight = 1;
  let norm = 0;
  for (let i = 1; i <= taps; i++) {
    const hh = boundingRadius * 0.02 * i;
    occ +=
      weight * Math.min(1, Math.max(0, (hh - de(addScaled(p, n, hh))) / hh));
    norm += weight;
    weight *= 0.6;
  }
  return norm > 0 ? Math.min(1, Math.max(0, 1 - (0.85 * occ) / norm)) : 1;
}

function visibilityStats(): VisibilityStats {
  return {
    rays: 0,
    evaluations: 0,
    steps: 0,
    visible: 0,
    penumbra: 0,
    occluded: 0,
    exhausted: 0,
    invalid: 0,
  };
}

function count(value: number, name: string, max: number): number {
  if (!Number.isInteger(value) || value < 1 || value > max) {
    throw new Error(`${name} must be an integer in [1, ${max}]`);
  }
  return value;
}

/** Spread the two hooks into a PreviewScene with fog/shadow/AO off. Stats
 * accumulate across calls/regions; create a new rig for a fresh measurement. */
export function createCinematicLighting(options: CinematicLightingOptions): {
  shadeLinear: (hit: PreviewLinearHit) => Vec3;
  rayLinear: (ray: PreviewRay) => Vec3;
  stats: CinematicLightingStats;
} {
  const visibility: LightVisibilityOptions = {
    epsilon: options.visibility?.epsilon ?? 0.0002,
    maxSteps: count(options.visibility?.maxSteps ?? 96, "shadow steps", 4096),
    stepScale: options.stepScale,
  };
  if (
    !(visibility.epsilon > 0 && Number.isFinite(visibility.epsilon)) ||
    !(options.stepScale > 0 && options.stepScale <= 1) ||
    options.lights.length > 2
  ) {
    throw new Error("Invalid visibility tolerance, damping, or light count");
  }
  const occlusion = options.occlusion;
  if (
    occlusion &&
    (!(occlusion.boundingRadius > 0) ||
      !Number.isFinite(occlusion.boundingRadius))
  ) {
    throw new Error("Invalid occlusion bounding radius");
  }
  const occlusionTaps =
    occlusion === undefined
      ? 0
      : count(occlusion.taps ?? 5, "occlusion taps", 16);
  const lights: CinematicDiskLight[] = options.lights.map((light) => {
    if (
      !vectorFinite(light.position) ||
      !vectorFinite(light.normal) ||
      !(Math.hypot(...light.normal) > 0) ||
      !(light.radius > 0 && Number.isFinite(light.radius)) ||
      !(light.intensity >= 0 && Number.isFinite(light.intensity)) ||
      !colorValid(light.color)
    ) {
      throw new Error("Invalid finite disk light");
    }
    return { ...light, normal: normalized(light.normal) };
  });
  const material = options.material ?? {};
  const albedo = material.albedo ?? [0.62, 0.57, 0.49];
  const ambient = material.ambient ?? [0.025, 0.03, 0.045];
  const specular = material.specular ?? 0.18;
  const roughness = material.roughness ?? 0.32;
  if (
    !(specular >= 0 && specular <= 1) ||
    !(roughness > 0 && roughness <= 1) ||
    !colorValid(ambient) ||
    (typeof albedo !== "function" && !colorValid(albedo))
  ) {
    throw new Error("Invalid cinematic material");
  }
  const exponent = 2 / (roughness * roughness) - 2;
  const stats: CinematicLightingStats = {
    lightQueries: 0,
    surfaceVisibility: visibilityStats(),
    occlusionQueries: 0,
  };
  const shadeLinear = (hit: PreviewLinearHit): Vec3 => {
    const base = typeof albedo === "function" ? albedo(hit) : albedo;
    let open = 1;
    if (occlusion) {
      open = classicOcclusion(
        options.de,
        hit.p,
        hit.n,
        occlusion.boundingRadius,
        occlusionTaps,
      );
      stats.occlusionQueries += occlusionTaps;
    }
    const color: Vec3 = [
      base[0] * ambient[0] * open,
      base[1] * ambient[1] * open,
      base[2] * ambient[2] * open,
    ];
    // Fixed world bias, independent of the primary pixel tolerance.
    const origin = addScaled(hit.p, hit.n, visibility.epsilon * 4);
    for (const light of lights) {
      if (light.intensity === 0) continue;
      const delta = sub(light.position, hit.p);
      const distance2 = dot(delta, delta);
      if (!(distance2 > 1e-20)) continue;
      const wi = normalized(delta);
      const cosine = Math.max(0, dot(hit.n, wi));
      const emitterCosine = Math.max(0, -dot(light.normal, wi));
      if (cosine === 0 || emitterCosine === 0) continue;
      stats.lightQueries++;
      const seen = traceLightVisibility(
        options.de,
        origin,
        light.position,
        light.radius,
        visibility,
      );
      const counter = stats.surfaceVisibility;
      counter.rays++;
      counter.evaluations += seen.evaluations;
      counter.steps += seen.steps;
      counter[seen.status]++;
      if (seen.status === "visible" && seen.fraction < 1) counter.penumbra++;
      if (seen.fraction === 0) continue;
      const radius2 = light.radius * light.radius;
      // The disk's angular extent widens the highlight lobe: variances add.
      const lobe =
        exponent / (1 + 0.25 * exponent * (radius2 / (distance2 + radius2)));
      const reflected = sub(addScaled([0, 0, 0], hit.n, 2 * cosine), wi);
      const highlight =
        (specular *
          (lobe + 2) *
          Math.pow(Math.max(0, -dot(reflected, hit.rd)), lobe)) /
        (2 * Math.PI);
      const weight =
        (light.intensity * emitterCosine * cosine * seen.fraction) /
        (Math.PI * (distance2 + radius2));
      for (let channel = 0; channel < 3; channel++) {
        color[channel] +=
          light.color[channel] *
          weight *
          ((base[channel] * (1 - specular)) / Math.PI + highlight);
      }
    }
    return color;
  };

  // Nothing lights the air between the camera and its terminal, so an
  // unshaded ray is its own linear value. The hook is kept so the two
  // PreviewScene spread sites do not have to know that.
  const rayLinear = (ray: PreviewRay): Vec3 => ray.linear;

  return { shadeLinear, rayLinear, stats };
}

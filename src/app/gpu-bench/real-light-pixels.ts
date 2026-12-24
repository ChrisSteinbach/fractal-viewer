/**
 * Pixels of a finished picture in real light, one by one: what the camera saw
 * there and the light on it, both worked out again by the CPU reference.
 */
import { realLightGloss } from "../../fractal/real-light";
import {
  realLightFloorCoverage,
  realLightPass,
  realLightSky,
  type RealLightScene,
  type RealLightSolid,
} from "../../fractal/real-light-reference";
import type { Vec3 } from "../../fractal/types";
import {
  BLOCK,
  FLOOR_COLOR,
  normalOf,
  SHINE,
  TOLERANCE,
} from "./real-light-shape";

/** Every so many pixels the reference draws one as well. */
const STRIDE = 5;
/** World units along a camera ray: further off than that is something else. */
export const SAME = 0.02;

const KIND = { open: 0, shape: 1, floor: 2 } as const;
interface Seen {
  kind: number;
  t: number;
}
/** Where a camera ray starts, and the way back to there. */
export interface PixelRay {
  ro: Vec3;
  v: Vec3;
}
type Pass = Parameters<typeof realLightPass>[3];
type Light = ReturnType<typeof realLightPass>;

/** The first thing a camera ray meets, by the exact shape alone. */
function firstSeen(solid: RealLightSolid, { ro, v }: PixelRay): Seen {
  const floor = v[1] > 0 ? (ro[1] + BLOCK[1]) / v[1] : Infinity;
  for (let t = 0; t < Math.min(floor, 20);) {
    const d = solid.distance(ro.map((o, a) => o - v[a] * t) as Vec3);
    if (d < TOLERANCE * t) return { kind: KIND.shape, t };
    t += d;
  }
  return floor < Infinity
    ? { kind: KIND.floor, t: floor }
    : { kind: KIND.open, t: 0 };
}

/** What a pixel is held against: the scene, and how far outside the shape a
 * place is. */
interface Known {
  scene: RealLightScene;
  depth: (p: Vec3) => number;
}

/** What the reference makes of a pixel in one pass, with colors kept in 8 bits
 * a channel as the GPU keeps them. */
export function lightSeen(
  { scene, depth }: Known,
  seen: Seen,
  { ro, v }: PixelRay,
  pixel: number,
  pass: Pass,
): Light {
  const { solid, floor, rig } = scene;
  if (seen.kind === KIND.open)
    return { light: realLightSky(rig, v.map((x) => -x) as Vec3), grain: 0 };
  const p = ro.map((o, a) => o - v[a] * seen.t) as Vec3;
  const kept = (c: number): number => (Math.round(c * 255) / 255) ** 2.2;
  if (seen.kind === KIND.floor) {
    const color = FLOOR_COLOR.map((c) => kept(c ** (1 / 2.2))) as Vec3;
    const coverage = realLightFloorCoverage(floor!, p);
    const { light, grain } = realLightPass(
      scene,
      {
        p,
        n: [0, 1, 0],
        v,
        material: { color, f0: [0, 0, 0], a: 1, metal: 0 },
        lift: 1e-3 * scene.radius,
      },
      pixel,
      pass,
    );
    return {
      light: light.map(
        (l, a) =>
          rig.horizon[a] * (1 - coverage) +
          (l + color[a] * floor!.glow) * coverage,
      ) as Vec3,
      grain,
    };
  }
  const look = solid.look(p);
  const color = [0, 1, 2].map((c) => Math.min(kept(look[c]), 0.9)) as Vec3;
  const metal = look[3];
  return realLightPass(
    scene,
    {
      p,
      n: normalOf(depth, p),
      v,
      material: {
        color,
        f0: color.map((c) => 0.04 * (1 - metal) + c * metal) as Vec3,
        a: realLightGloss(metal ? SHINE.metal : SHINE.matt, metal),
        metal,
      },
    },
    pixel,
    pass,
  );
}

/** What the GPU's camera saw of a scene, in 4 words a pixel. */
interface Seeing {
  scene: RealLightScene;
  pixels: Uint32Array;
  ray: (i: number) => PixelRay;
}
/** The pixels to look at: where they see what the reference sees, as far off,
 * that and how far the GPU went. */
function* looked({ scene, pixels, ray }: Seeing): Generator<{
  i: number;
  seen: Seen | null;
}> {
  const ts = new Float32Array(pixels.buffer, pixels.byteOffset);
  for (let i = 0; i < pixels.length / 4; i += STRIDE) {
    const { ro, v } = ray(i);
    const { kind, t } = firstSeen(scene.solid, { ro, v });
    const theirs = pixels[i * 4 + 3] >>> 30;
    // Past its fade the floor is there no more, but still hides the sky. How far
    // off it would be shows nowhere.
    const gone =
      kind === KIND.floor &&
      realLightFloorCoverage(
        scene.floor!,
        ro.map((o, a) => o - v[a] * t) as Vec3,
      ) === 0;
    const same = gone
      ? theirs === KIND.open
      : theirs === kind && Math.abs(t - ts[i * 4]) <= SAME;
    yield { i, seen: same ? { kind, t: gone ? t : ts[i * 4] } : null };
  }
}
/** The share of pixels that see something else, or further off. */
export function raysApart(seeing: Seeing): number {
  const all = [...looked(seeing)];
  return all.filter(({ seen }) => !seen).length / all.length;
}

/** One picture of the GPU's, its light in 4 floats a pixel. */
export interface DrawnPixels extends Known, Seeing {
  light: Float32Array;
  /** The passes that pixel i got its light in. */
  passes: (i: number) => readonly Pass[];
}

/** How far it is from the reference. */
export interface PixelsApart {
  /** {@link raysApart}. */
  apart: number;
  /** The mean light, as a share of it, and a pixel's. */
  mean: number;
  pixels: number;
  /** The mean light itself, and how many pixels show the shape. */
  light: number;
  shapes: number;
}

export function comparePixels(drawn: DrawnPixels): PixelsApart {
  const { light, ray, passes } = drawn;
  let [theirs, mine, off, shapes, count, apart] = [0, 0, 0, 0, 0, 0];
  for (const { i, seen } of looked(drawn)) {
    count++;
    if (!seen) {
      apart++;
      continue;
    }
    if (seen.kind === KIND.shape) shapes++;
    // The light of the GPU's own point. The two marches stop up to a hundredth
    // of a unit apart on a leaping estimate, and light that sets out from the
    // surface itself would show that instead of its own faults.
    const all = passes(i).map(
      (pass) => lightSeen(drawn, seen, ray(i), i, pass).light,
    );
    for (let c = 0; c < 3; c++) {
      const one = all.reduce((sum, l) => sum + l[c], 0) / all.length;
      mine += one;
      theirs += light[i * 4 + c];
      off += Math.abs(one - light[i * 4 + c]);
    }
  }
  return {
    apart: apart / count,
    mean: Math.abs(theirs / mine - 1),
    pixels: off / mine,
    light: mine / count / 3,
    shapes,
  };
}

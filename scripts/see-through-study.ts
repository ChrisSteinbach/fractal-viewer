/**
 * Scenes and composition behind `see-through.harness.ts`: what a FRACTIONAL
 * per-map opacity could look like in Surface. Research, not production.
 *
 * The rule under test sends the ray straight on (no bending) and never
 * counts layers along it. Trace the whole fractal. A first hit on a solid
 * map is the pixel. A first hit on a faded map blends that map's shaded
 * surface over the same ray traced again with THAT map hidden at the root
 * (`surface-de-query.ts`'s `surfaceRootHides`, the shipped opacity-0 scene), and
 * so on once per distinct faded map the ray meets. Masking the one map just
 * passed, rather than every faded map at once, is what keeps the picture
 * continuous as any single opacity reaches 0.
 *
 * A hit that a solid map also covers is solid: the mask's own estimate at
 * the hit point decides it. Shadows fade with the piece, as a blend of the
 * frame lit with it and the frame lit without it.
 */
import { transformColors } from "../src/fractal/color";
import {
  hyperMengerSpongeTransforms,
  mengerSponge,
} from "../src/fractal/presets-flakes";
import { buildSurfaceDE } from "../src/fractal/surface-de-build";
import { estimateDistanceRefined } from "../src/fractal/surface-de";
import { buildSurfaceDE4 } from "../src/fractal/surface-de-build-4d";
import { estimateDistance4Refined } from "../src/fractal/surface-de-4d";
import type { SymmetryParams, Transform } from "../src/fractal/types";
import type { Vec4 } from "../src/fractal/vec";
import {
  identityRotorPair,
  rotateInPlane,
  rotorMatrix,
} from "../src/app/rotor4";
import type { DistanceEstimator, PreviewScene, Vec3 } from "./de-preview";

const FLAT: SymmetryParams = { order: 1, plane: "xz" };

export interface SeeThroughScene {
  label: string;
  dimension: 3 | 4;
  transforms: Transform[];
  /** The maps a panel fades. */
  faded: number[];
  eyeOffset: Vec3;
  zoom: number;
  /** 4D only: radians turned in each plane, and the slice as a fraction of
   * the bounding radius. */
  turn?: { xw: number; yw: number; xz: number };
  slice?: number;
}

export function seeThroughScenes(): SeeThroughScene[] {
  return [
    {
      label: "3D MENGER",
      dimension: 3,
      transforms: mengerSponge(),
      // The near corner cube.
      faded: [19],
      eyeOffset: [1.5, 1.0, 1.7],
      zoom: 0.42,
    },
    {
      label: "4D MENGER SLICE",
      dimension: 4,
      transforms: hyperMengerSpongeTransforms(),
      // The piece this pose slices into the near bar.
      faded: [45],
      eyeOffset: [1.5, 1.0, 1.7],
      zoom: 0.4,
      turn: { xw: 0.5, yw: 0.3, xz: 0.2 },
      slice: 0.1,
    },
  ];
}

/** The scene's estimator with every map in `hidden` gone from the root. */
function estimator(
  scene: SeeThroughScene,
  hidden: readonly number[],
): { de: DistanceEstimator; radius: number } {
  const transforms = scene.transforms.map((t, i) => ({
    ...t,
    opacity: hidden.includes(i) ? 0 : 1,
  }));
  if (scene.dimension === 3) {
    const de = buildSurfaceDE(transforms, null, FLAT);
    return {
      de: (p) => estimateDistanceRefined(de, p),
      radius: de.boundingRadius,
    };
  }
  const de = buildSurfaceDE4(transforms, null, FLAT);
  const turn = scene.turn ?? { xw: 0, yw: 0, xz: 0 };
  let pair = identityRotorPair();
  for (const plane of ["xw", "yw", "xz"] as const)
    pair = rotateInPlane(pair, plane, turn[plane]);
  const m = rotorMatrix(pair);
  const w0 = (scene.slice ?? 0) * de.boundingRadius;
  return {
    radius: de.boundingRadius,
    de: (p) => {
      const q = [p[0], p[1], p[2], w0];
      const world = [0, 1, 2, 3].map(
        (c) =>
          m[c] * q[0] + m[4 + c] * q[1] + m[8 + c] * q[2] + m[12 + c] * q[3],
      ) as Vec4;
      return estimateDistance4Refined(de, world);
    },
  };
}

/** The distance field with `hidden` masked, for the harness's own probes. */
export function seeThroughField(
  scene: SeeThroughScene,
  hidden: readonly number[],
): DistanceEstimator {
  return estimator(scene, hidden).de;
}

/**
 * One panel ingredient: geometry with `hidden` masked, shadowed by the scene
 * with `unlit` masked. Colors are the app's Transform colors, the top-level
 * map at each hit being the one whose own piece is nearest.
 */
export function seeThroughPreview(
  index: number,
  hidden: number[],
  unlit: number[],
): PreviewScene {
  const scene = seeThroughScenes()[index];
  const shown = estimator(scene, hidden);
  const casting = estimator(scene, unlit);
  const all = scene.transforms.map((_, i) => i);
  const pieces = all.map(
    (k) =>
      estimator(
        scene,
        all.filter((i) => i !== k),
      ).de,
  );
  const palette = transformColors(all.length);
  return {
    de: casting.de,
    march: (p) => {
      const d = shown.de(p);
      return { d, stride: d };
    },
    normal: (p, h) => {
      const taps: Vec3[] = [
        [1, -1, -1],
        [-1, -1, 1],
        [-1, 1, -1],
        [1, 1, 1],
      ];
      const n: Vec3 = [0, 0, 0];
      for (const s of taps) {
        const d = shown.de([p[0] + s[0] * h, p[1] + s[1] * h, p[2] + s[2] * h]);
        for (let c = 0; c < 3; c++) n[c] += s[c] * d;
      }
      const length = Math.hypot(...n) || 1;
      return [n[0] / length, n[1] / length, n[2] / length];
    },
    boundingRadius: shown.radius,
    eyeOffset: scene.eyeOffset,
    zoom: scene.zoom,
    stepScale: 1,
    // Step counts differ between the traces a pixel blends, so a term read
    // off them would jump where the geometry does not.
    ao: false,
    fog: false,
    collect: true,
    shadeLinear: (hit) => {
      let owner = -1;
      let best = Infinity;
      for (const k of all) {
        if (hidden.includes(k)) continue;
        const d = pieces[k](hit.p);
        if (d < best) {
          best = d;
          owner = k;
        }
      }
      const base = palette[owner];
      const diffuse = Math.max(
        0,
        hit.n[0] * hit.light[0] +
          hit.n[1] * hit.light[1] +
          hit.n[2] * hit.light[2],
      );
      const fill = 0.16 + 0.12 * (0.5 + 0.5 * hit.n[1]);
      const lit = fill + 0.8 * diffuse * hit.shadow;
      return [0, 1, 2].map((c) => Math.pow(base[c], 2.2) * lit) as Vec3;
    },
  };
}

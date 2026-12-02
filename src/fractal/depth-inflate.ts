/**
 * The depth lift's INFLATE terms (`types.ts`'s {@link DepthLift}
 * `inflateZ`/`inflateW`): tilt each map's output out of the plane so a
 * planar (imported flam3) genome gets genuinely 3D — or 4D — dynamics. The
 * ONE definition every preparer and GPU packer applies to the document's maps
 * before composing them, so the CPU engines, both WGSL kernels and both
 * dimensions draw one object. Nothing downstream knows inflation exists: it
 * is realized as ordinary map fields the engines already carry (a per-map
 * post-affine and an axis scale), so no kernel or wire changed.
 *
 * Unlike the lift's `z`/`w` offsets this is NOT exact: it changes the orbit,
 * so the head-on image changes too. 0 is the classic genome, byte for byte.
 *
 * Per map i (of the document's base list):
 *   - TILT. Its whole output — after the variation sum and its own post —
 *     is rotated about the in-plane axis `u = (cos φᵢ, sin φᵢ, 0)` by
 *     `±inflateZ` radians (sign alternating with i, `φᵢ = i·golden angle`),
 *     so each map's 2D image becomes a tilted 3D piece and the attractor
 *     assembles out of the plane. Composed into the map's post-affine
 *     (`R · post`), ahead of the kaleidoscope rotation like any post.
 *     `inflateW` rotates the same maps' output in the `(u, w)` plane — the
 *     other in-plane direction — by `±inflateW`.
 *   - CONTRACTION. A flat map (zero z scale) gets
 *     `s = sqrt|sx·sy| · min(1, 1/Σ|vᵢ|)`: the map's own areal contraction,
 *     divided by its variation weight sum because the planar warps carry z
 *     scaled by that sum each step (Electric Sheep's Σ|v| has a 90th
 *     percentile of 2.68 — without the divisor z diverges). A map that
 *     already has a z scale keeps it. `inflateW` gives a w-flat 4D map the
 *     same `s` as its w scale (`toTransform4`'s derived mean contraction can
 *     exceed 1 on imported maps).
 *
 * Why the output and not the affine input (the other placement measured):
 * both escape alike, but tilting the output keeps each map's image rigid,
 * so the result reads as an assembly of the genome's own pieces.
 * Measurements: `scripts/flame-inflate.harness.ts`.
 */
import { composeAffine4, liftPostToPost4, multiply4x4 } from "./affine4";
import type { Affine4 } from "./affine4";
import type { Affine } from "./affine";
import { affine4IsWFlat, resolveDepthLift } from "./depth-lift";
import type { DepthLift, Transform, Transform4, Variation } from "./types";

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

/** Map i's tilt axis angle φᵢ and signed tilt for amount `t`. */
export function inflateTilt(
  index: number,
  amount: number,
): { phi: number; angle: number } {
  return {
    phi: index * GOLDEN_ANGLE,
    angle: index % 2 === 0 ? amount : -amount,
  };
}

/** A map's variation weight sum Σ|v| — the factor the planar warps carry
 * z by. An absent or empty list is the plain linear map: 1. */
function weightSum(variations: readonly Variation[] | undefined): number {
  if (variations === undefined || variations.length === 0) return 1;
  let sum = 0;
  for (const v of variations) sum += Math.abs(v.weight);
  return sum;
}

/** The z (or w) scale inflation gives a flat MAP:
 * `min(1, sqrt|sx·sy|) · min(1, 1/Σ|v|)` — its areal contraction, capped at
 * 1 (an expanding affine ahead of an inverting warp, e.g. a scale-10
 * `spherical`, must not expand the carried axis), over the weight sum. */
export function inflateContraction(
  scaleX: number,
  scaleY: number,
  variations: readonly Variation[] | undefined,
): number {
  const sum = weightSum(variations);
  return (
    Math.min(1, Math.sqrt(Math.abs(scaleX * scaleY))) *
    Math.min(1, sum > 0 ? 1 / sum : 1)
  );
}

/** The z (or w) scale inflation gives a flat final LENS: `1/Σ|v|`, so the
 * lens's one application carries the orbit's depth through unchanged
 * (a flat lens — `.flame` import pins its z scale to 0 — would otherwise
 * flatten every plotted point back onto the plane). */
export function inflateLensPassThrough(
  variations: readonly Variation[] | undefined,
): number {
  const sum = weightSum(variations);
  return sum > 0 ? 1 / sum : 1;
}

/** Row-major 3x3 rotation by `angle` about the unit in-plane axis
 * `(cos phi, sin phi, 0)` (Rodrigues). */
export function inflateRotation3(phi: number, angle: number): number[] {
  const ux = Math.cos(phi);
  const uy = Math.sin(phi);
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const k = 1 - c;
  // prettier-ignore
  return [
    c + ux * ux * k, ux * uy * k,     uy * s,
    ux * uy * k,     c + uy * uy * k, -ux * s,
    -uy * s,         ux * s,          c,
  ];
}

/** Row-major 4x4 rotation by `angle` in the plane spanned by the in-plane
 * unit vector `(cos phi, sin phi, 0, 0)` and the w axis. */
export function inflateRotationW(phi: number, angle: number): number[] {
  const ax = Math.cos(phi);
  const ay = Math.sin(phi);
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const k = c - 1;
  // R = I + (c−1)(aaᵀ + wwᵀ) + s(w aᵀ − a wᵀ)
  // prettier-ignore
  return [
    1 + k * ax * ax, k * ax * ay,     0, -s * ax,
    k * ax * ay,     1 + k * ay * ay, 0, -s * ay,
    0,               0,               1, 0,
    s * ax,          s * ay,          0, c,
  ];
}

function rotatePost3(r: number[], post: Affine | undefined): Affine {
  if (post === undefined) return { m: r, t: [0, 0, 0] };
  const m = new Array<number>(9);
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      m[i * 3 + j] =
        r[i * 3] * post.m[j] +
        r[i * 3 + 1] * post.m[3 + j] +
        r[i * 3 + 2] * post.m[6 + j];
    }
  }
  const [tx, ty, tz] = post.t;
  return {
    m,
    t: [
      r[0] * tx + r[1] * ty + r[2] * tz,
      r[3] * tx + r[4] * ty + r[5] * tz,
      r[6] * tx + r[7] * ty + r[8] * tz,
    ],
  };
}

function rotatePost4(r: number[], post: Affine4 | undefined): Affine4 {
  if (post === undefined) return { m: r, t: [0, 0, 0, 0] };
  const t = post.t;
  return {
    m: multiply4x4(r, post.m),
    t: [0, 1, 2, 3].map(
      (i) =>
        r[i * 4] * t[0] +
        r[i * 4 + 1] * t[1] +
        r[i * 4 + 2] * t[2] +
        r[i * 4 + 3] * t[3],
    ) as Affine4["t"],
  };
}

/** The document's 3D maps with the lift's `inflateZ` applied — the input
 * every 3D preparer and packer composes. The SAME array when `inflateZ` is
 * 0, so an uninflated document takes exactly its classic path. */
export function inflateTransforms(
  transforms: Transform[],
  lift: DepthLift | null | undefined,
): Transform[] {
  const amount = resolveDepthLift(lift).inflateZ;
  if (amount === 0) return transforms;
  return transforms.map((t, i) => {
    const { phi, angle } = inflateTilt(i, amount);
    const [sx, sy, sz] = t.scale;
    return {
      ...t,
      scale: [sx, sy, sz === 0 ? inflateContraction(sx, sy, t.variations) : sz],
      post: rotatePost3(inflateRotation3(phi, angle), t.post),
    };
  });
}

/** The final lens under `inflateZ`: no tilt, but a flat lens passes depth
 * through ({@link inflateLensPassThrough}). The SAME object when off. */
export function inflateFinal(
  final: Transform | null,
  lift: DepthLift | null | undefined,
): Transform | null {
  if (final === null || resolveDepthLift(lift).inflateZ === 0) return final;
  const [sx, sy, sz] = final.scale;
  if (sz !== 0) return final;
  return {
    ...final,
    scale: [sx, sy, inflateLensPassThrough(final.variations)],
  };
}

/** The 4D twin of {@link inflateFinal}: z under `inflateZ`, and under
 * `inflateW` a w-flat lens's w scale. The SAME object when off. */
export function inflateFinal4(
  final: Transform4 | null,
  lift: DepthLift | null | undefined,
): Transform4 | null {
  const { inflateZ, inflateW } = resolveDepthLift(lift);
  if (final === null || (inflateZ === 0 && inflateW === 0)) return final;
  const pass = inflateLensPassThrough(final.variations);
  const scale = [...final.scale] as Transform4["scale"];
  if (inflateZ !== 0 && scale[2] === 0) scale[2] = pass;
  if (inflateW !== 0 && affine4IsWFlat(composeAffine4(final))) scale[3] = pass;
  return { ...final, scale };
}

/** The 4D twin: the document's maps (already lifted by `toTransform4`) with
 * `inflateZ` — the same tilt and contraction as {@link inflateTransforms},
 * so with `inflateW` 0 the xyz maps equal the 3D inflation's lift — and
 * then `inflateW`. The SAME array when both are 0. */
export function inflateTransforms4(
  transforms: Transform4[],
  lift: DepthLift | null | undefined,
): Transform4[] {
  const { inflateZ, inflateW } = resolveDepthLift(lift);
  if (inflateZ === 0 && inflateW === 0) return transforms;
  return transforms.map((t, i) => {
    const scale = [...t.scale] as Transform4["scale"];
    let post4 = t.post4;
    const contraction = inflateContraction(scale[0], scale[1], t.variations);
    if (inflateZ !== 0) {
      const { phi, angle } = inflateTilt(i, inflateZ);
      if (scale[2] === 0) scale[2] = contraction;
      const r3 = inflateRotation3(phi, angle);
      post4 = rotatePost4(liftPostToPost4({ m: r3, t: [0, 0, 0] }).m, post4);
    }
    if (inflateW !== 0) {
      const { phi, angle } = inflateTilt(i, inflateW);
      if (affine4IsWFlat(composeAffine4(t))) scale[3] = contraction;
      post4 = rotatePost4(inflateRotationW(phi, angle), post4);
    }
    return { ...t, scale, post4 };
  });
}

/**
 * The depth lift's ONE definition (`types.ts`'s {@link DepthLift}): the
 * consumption domain of the authored block and the plot-time offsets every
 * renderer adds. Imported by both dimensions' chaos games, flame and voxel
 * accumulators and both WGSL packers — never restated.
 *
 * Why plot time, not a map's z row: the lift must not feed back into the
 * orbit. A z row would ride the variation sum, where the 3D-radius warps
 * (`spherical`, `bubble`, `swirl`) couple it into xy and the carried-z warps
 * scale it by the weight sum each step (Electric Sheep's per-xform Σ|w| has
 * a 90th percentile of 2.68, so z would diverge). Added to the PLOTTED point
 * instead, the xy shadow is the unlifted render exactly.
 *
 * The z offset reads the flam3 color coordinate `c` (which starts and
 * escape-resets at ½, so a fresh or reseeded orbit plots at zero offset).
 * The w offset reads the producing BASE map's even spread — stateless, so
 * the 4D kernel needed no chain state (its 32-byte Chain4 has no spare
 * word) — and explodes `A = ∪ fᵢ(A)` into one sheet per map.
 */
import type { DepthLift } from "./types";

/** A depth lift resolved to its consumption values: both amounts finite,
 * absent/non-finite read as 0 (off). */
export interface ResolvedDepthLift {
  z: number;
  w: number;
  /** Inflate tilt out of the plane into z, radians (`depth-inflate.ts`). */
  inflateZ: number;
  /** Inflate tilt into w, radians (`depth-inflate.ts`). */
  inflateW: number;
}

/** The classic (off) lift — what an absent block resolves to. */
export const NO_DEPTH_LIFT: ResolvedDepthLift = Object.freeze({
  z: 0,
  w: 0,
  inflateZ: 0,
  inflateW: 0,
});

function amount(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

/** Resolve an authored (possibly absent or malformed) block. */
export function resolveDepthLift(
  lift: DepthLift | null | undefined,
): ResolvedDepthLift {
  if (typeof lift !== "object" || lift === null) return NO_DEPTH_LIFT;
  const z = amount(lift.z);
  const w = amount(lift.w);
  const inflateZ = amount(lift.inflateZ);
  const inflateW = amount(lift.inflateW);
  return z === 0 && w === 0 && inflateZ === 0 && inflateW === 0
    ? NO_DEPTH_LIFT
    : { z, w, inflateZ, inflateW };
}

/** Whether the block lifts anything at all. */
export function depthLiftIsActive(lift: DepthLift | null | undefined): boolean {
  return resolveDepthLift(lift) !== NO_DEPTH_LIFT;
}

/** Whether the block gives the scene 4D content (a nonzero `w` lift or `w`
 * inflate) — the depth lift's term in the scene's flatness. */
export function depthLiftIsNonFlat(
  lift: DepthLift | null | undefined,
): boolean {
  const r = resolveDepthLift(lift);
  return r.w !== 0 || r.inflateW !== 0;
}

/** The z offset for color coordinate `c`. */
export function depthOffsetZ(amountZ: number, c: number): number {
  return amountZ * (c - 0.5);
}

/** Per-BASE-map w offsets (`amountW · (spread − ½)`), indexed like
 * `PreparedChaosGame.colorIndex`. All zero when `amountW` is 0. `spread` is
 * `chaos-game-prepare.ts`'s `derivedColorIndex`, passed in by the preparers (which
 * import this module, so importing it back here would be a cycle). */
export function depthOffsetsW(
  amountW: number,
  baseTransformCount: number,
  spread: (index: number, count: number) => number,
): Float64Array {
  const out = new Float64Array(baseTransformCount);
  if (amountW === 0) return out;
  for (let i = 0; i < baseTransformCount; i++) {
    out[i] = amountW * (spread(i, baseTransformCount) - 0.5);
  }
  return out;
}

/** The block the editor should store for these amounts: `undefined`
 * (absent — classic) when all are 0, else only the nonzero keys. */
export function authorDepthLift(
  amounts: Partial<ResolvedDepthLift>,
): DepthLift | undefined {
  const out: DepthLift = {};
  for (const key of ["z", "w", "inflateZ", "inflateW"] as const) {
    const v = amount(amounts[key]);
    if (v !== 0) out[key] = v;
  }
  return Object.keys(out).length === 0 ? undefined : out;
}

/** The affine shape both 4D engines compose (`types.ts`'s Affine4):
 * row-major 4x4 `m`, translation `t`. Structural, so this module imports
 * no runtime code from the 4D twin. */
interface AffineW {
  m: readonly number[];
  t: readonly number[];
}

/** Whether a 4D affine leaves w uncoupled from xyz: no w column into xyz,
 * no xyz into the w row, no w translation (what `toTransform4` makes of a
 * flat document map). */
export function affine4IsWFlat(a: AffineW): boolean {
  const { m, t } = a;
  return (
    m[3] === 0 &&
    m[7] === 0 &&
    m[11] === 0 &&
    m[12] === 0 &&
    m[13] === 0 &&
    m[14] === 0 &&
    t[3] === 0
  );
}

/**
 * Whether the w lift should PIN the orbit's w to zero: the lift's w amount
 * is nonzero and nothing in the system couples w with xyz (every map, post
 * and the lens are w-flat, and the kaleidoscope turns in a w-free plane —
 * the caller passes that verdict). Such a system is on the 4D path ONLY
 * because of the lift, and its w row is `toTransform4`'s identity: left
 * alone, the orbit's w would keep its random seed, scale by each step's
 * variation weight sum, and feed the 4D-radius variations — so the xyz the
 * 3D renderers draw would differ, and the sheets would sit on noise
 * (measured: `scripts/flame-depth-lift.harness.ts`'s x–w column smeared
 * into streaks before the pin). Pinned, every step lands at w = 0 and the
 * plotted w is the sheet alone.
 */
export function depthLiftPinsW(
  amountW: number,
  affines: readonly AffineW[],
  final: AffineW | null,
  posts: readonly (AffineW | null)[],
  symmetryNonFlat: boolean,
): boolean {
  return (
    amountW !== 0 &&
    !symmetryNonFlat &&
    affines.every(affine4IsWFlat) &&
    (final === null || affine4IsWFlat(final)) &&
    posts.every((p) => p === null || affine4IsWFlat(p))
  );
}

/** A copy of a w-flat 4D affine whose w row is zero — the pin: w' = 0. */
export function pinAffine4W<A extends AffineW>(a: A): A {
  const m = a.m.slice();
  m[12] = 0;
  m[13] = 0;
  m[14] = 0;
  m[15] = 0;
  const t = a.t.slice();
  t[3] = 0;
  return { ...a, m, t };
}

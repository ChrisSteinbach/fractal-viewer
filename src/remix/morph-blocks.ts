import {
  resolveMengerTwist,
  MENGER_TWIST_DEFAULTS,
} from "../shape/menger-twist";
import type { MengerTwistAuthored } from "../shape/menger-twist";
import {
  lerpOptionalVec3,
  lerpRotation,
  ZERO_VEC3,
  lerpOptional,
  nearestAngle,
} from "./morph-lerp";
import { lerp } from "../shape/vec";
import { DEFAULT_SHAPE_TRAP_THRESHOLD } from "../shape/shape-trap";
import type { SphairahedronAuthored } from "../shape/sphairahedron";
import { isLatticeTilingSpec } from "../shape/tiling";
import type { TilingSpec } from "../shape/tiling";
import { resolveTwist } from "../shape/twist";
import type { TwistAuthored } from "../shape/twist";
import type { ShapeTrap } from "../shape/types";
import type { Vec3 } from "../shape/vec";

/**
 * The scene's subject and look blocks in a morph: which glide, which pop to
 * the target's.
 */

/**
 * The sphairahedron block's interpolation ({@link MorphSystem.sphairahedron}'s
 * rule, the family doc's decided stance): two same-family endpoints with
 * the SAME finiteness lerp the moduli the family reads (za/zb for the
 * cubes, z2 for the prism) — and, between two finite constructions, the
 * inversion sphere's centre components and radius; every other pair
 * (cross-family, infinite↔finite, one-sided) pops the TARGET's whole
 * block, the scheduled-hybrid placement. Intermediates resolve through
 * `buildSphairahedron` (the construction-existence path) at the consumer —
 * the region is not convex, so a region gate on midpoints would break a
 * legal morph (module doc). The endpoints are exact by {@link
 * lerpSystem}'s by-reference returns. Exported for the pinning tests; app
 * callers go through {@link lerpSystem}.
 */
export function lerpSphairahedron(
  a: SphairahedronAuthored | null,
  b: SphairahedronAuthored | null,
  t: number,
): SphairahedronAuthored | null {
  if (t <= 0) return a;
  if (t >= 1) return b;
  if (!a || !b) return b;
  if (a.family !== b.family) return b;
  const aFinite = a.inversion !== undefined;
  const bFinite = b.inversion !== undefined;
  if (aFinite !== bFinite) return b;
  const out: SphairahedronAuthored = { ...b, family: b.family };
  // The moduli: lerp every field either side authors (an absent field on
  // one side reads that side's own value as the constant it renders —
  // the absent-means-default rule evaluated at the endpoint).
  for (const key of ["za", "zb", "z2"] as const) {
    const av = a[key];
    const bv = b[key];
    if (av === undefined && bv === undefined) continue;
    const l = lerp(av ?? bv ?? 0, bv ?? av ?? 0, t);
    out[key] = l;
  }
  if (aFinite && bFinite) {
    const ai = a.inversion as Record<string, unknown>;
    const bi = b.inversion as Record<string, unknown>;
    const inv: Record<string, number> = {};
    for (const key of ["cx", "cy", "cz", "cw", "r"] as const) {
      const av = ai[key];
      const bv = bi[key];
      if (av === undefined && bv === undefined) continue;
      inv[key] = lerp(
        typeof av === "number" ? av : (bv as number),
        typeof bv === "number" ? bv : (av as number),
        t,
      );
    }
    out.inversion = inv;
  }
  return out;
}

/**
 * Key-order-insensitive JSON text for the block comparisons below: an
 * object's own keys sort, so two structurally equal blocks built by
 * different paths — a hand-authored preset literal vs a persist-decoded
 * document — compare equal whatever order their keys were inserted in.
 * Per-value text is `JSON.stringify`'s own (undefined-valued keys drop,
 * non-finite numbers and array holes become null), so a pair the
 * same-order comparison called equal still is. Exported as the one
 * "are these two document blocks the same" text (a Surface block leg's
 * fixed fields compare through it too).
 */
export function canonicalJson(value: unknown): string {
  if (value === undefined) return "null";
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${Array.from(value, canonicalJson).join(",")}]`;
  }
  const entries: string[] = [];
  for (const key of Object.keys(value).sort()) {
    const v = (value as Record<string, unknown>)[key];
    if (v !== undefined) {
      entries.push(`${JSON.stringify(key)}:${canonicalJson(v)}`);
    }
  }
  return `{${entries.join(",")}}`;
}

/**
 * The shape-trap block's interpolation ({@link MorphSystem.shapeTrap}'s
 * rule): a pose glide when both sides trap the SAME object — deeply-equal
 * specs, same mode — through the block's own absent-means-classic
 * fallbacks ({@link lerpOptional} idioms: position/rotation toward zero,
 * scale toward 1, threshold toward the classic default, fade toward 0,
 * absent-on-both-sides stays absent), while geometry and its inclusive band
 * POP discretely to the target from the first intermediate; a POP to the
 * target's whole block for
 * every other pair, the scheduled-hybrid placement. Exported for the
 * pinning tests; app callers go through {@link lerpSystem}.
 */
export function lerpShapeTrap(
  a: ShapeTrap | null,
  b: ShapeTrap | null,
  t: number,
): ShapeTrap | null {
  if (t <= 0) return a;
  if (t >= 1) return b;
  if (!a || !b) return b;
  if (canonicalJson(a.shape) !== canonicalJson(b.shape)) return b;
  const aMode = a.mode === "threshold" ? "threshold" : "min";
  const bMode = b.mode === "threshold" ? "threshold" : "min";
  if (aMode !== bMode) return b;
  const out: ShapeTrap = { shape: b.shape };
  const position = lerpOptionalVec3(a.position, b.position, t);
  if (position !== undefined) out.position = position;
  // Euler angles take the nearest-turn treatment the transforms' own
  // rotation gets, through the optional-Vec3 shape (absent reads zero).
  if (a.rotation !== undefined || b.rotation !== undefined) {
    out.rotation = lerpRotation(
      a.rotation ?? ZERO_VEC3,
      b.rotation ?? ZERO_VEC3,
      t,
    );
  }
  const scale = lerpOptional(a.scale, b.scale, 1, t);
  if (scale !== undefined) out.scale = scale;
  if (bMode === "threshold") {
    out.mode = "threshold";
    // The absent side reads the resolver's own classic bar — imported, so
    // the fallback cannot drift from what an absent field renders as.
    const threshold = lerpOptional(
      a.threshold,
      b.threshold,
      DEFAULT_SHAPE_TRAP_THRESHOLD,
      t,
    );
    if (threshold !== undefined) out.threshold = threshold;
  }
  const fade = lerpOptional(a.fade, b.fade, 0, t);
  if (fade !== undefined) out.fade = fade;
  // Changing the union itself or its stamped depths changes topology; there
  // is no meaningful fractional boolean/level interval. Target-pop keeps the
  // endpoint's intent intact while the independent color/pose values above
  // continue their same-shape glide.
  if (b.geometry === true) {
    out.geometry = true;
    if (b.geometryLevelMin !== undefined) {
      out.geometryLevelMin = b.geometryLevelMin;
    }
    if (b.geometryLevelMax !== undefined) {
      out.geometryLevelMax = b.geometryLevelMax;
    }
  }
  return out;
}

/** The six planes a twist's `w.rotation` may author (`affine4.ts`'s). */
const TWIST_PLANES = ["xy", "xz", "yz", "xw", "yw", "zw"] as const;

/**
 * The chain-twist block's interpolation ({@link MorphSystem.chainTwist}'s
 * rule). Every part of a twist is continuous, so it glides: the Euler
 * angles and each `w` plane angle through the nearest turn, the offsets
 * linearly. An absent field reads as the neutral twist `twist.ts` resolves
 * it to, so a one-sided block grows from, or fades to, the untwisted chain.
 * A field absent on both sides stays absent, and a deeply-equal pair rides
 * verbatim. A block the resolver REFUSES has no readable midpoint: the
 * target's block pops at the first intermediate, unchanged, so it stays
 * refused. The endpoints come back by reference. Exported for the pinning
 * tests; app callers go through {@link lerpSystem}.
 */
export function lerpTwist(
  a: TwistAuthored | null,
  b: TwistAuthored | null,
  t: number,
): TwistAuthored | null {
  if (t <= 0) return a;
  if (t >= 1) return b;
  if (canonicalJson(a) === canonicalJson(b)) return b;
  if ((a && !resolveTwist(a).ok) || (b && !resolveTwist(b).ok)) return b;
  const out: TwistAuthored = {};
  if (a?.rotation !== undefined || b?.rotation !== undefined) {
    out.rotation = lerpRotation(
      a?.rotation ?? ZERO_VEC3,
      b?.rotation ?? ZERO_VEC3,
      t,
    );
  }
  const offset = lerpOptionalVec3(a?.offset, b?.offset, t);
  if (offset !== undefined) out.offset = offset;
  if (a?.w !== undefined || b?.w !== undefined) {
    const w: NonNullable<TwistAuthored["w"]> = {};
    const from = a?.w?.rotation;
    const to = b?.w?.rotation;
    if (from !== undefined || to !== undefined) {
      const rotation: NonNullable<typeof w.rotation> = {};
      for (const plane of TWIST_PLANES) {
        if (from?.[plane] === undefined && to?.[plane] === undefined) continue;
        const angle = from?.[plane] ?? 0;
        rotation[plane] = lerp(angle, nearestAngle(angle, to?.[plane] ?? 0), t);
      }
      w.rotation = rotation;
    }
    const offsetW = lerpOptional(a?.w?.offset, b?.w?.offset, 0, t);
    if (offsetW !== undefined) w.offset = offsetW;
    out.w = w;
  }
  return out;
}

/**
 * The Menger-carve block's interpolation ({@link MorphSystem.mengerTwist}'s
 * rule): its twist glides exactly as the chain twist does
 * ({@link lerpTwist}), except that an absent rotation reads as the FAMILY's
 * default, the reference construction's turn, and not as the neutral twist
 * (`menger-twist.ts`'s `MENGER_TWIST_DEFAULTS`). The carve depth is a whole
 * number of levels with nothing between two of them, so the target's
 * applies from the first intermediate. The block is the scene's subject: a
 * one-sided pair, or one the family's resolver refuses, has no midpoint and
 * pops to the target's. The endpoints come back by reference. Exported for
 * the pinning tests; app callers go through {@link lerpSystem}.
 */
export function lerpMengerTwist(
  a: MengerTwistAuthored | null,
  b: MengerTwistAuthored | null,
  t: number,
): MengerTwistAuthored | null {
  if (t <= 0) return a;
  if (t >= 1) return b;
  if (!a || !b) return b;
  if (canonicalJson(a) === canonicalJson(b)) return b;
  if (!resolveMengerTwist(a).ok || !resolveMengerTwist(b).ok) return b;
  const turned = a.rotation !== undefined || b.rotation !== undefined;
  const twistOf = (block: MengerTwistAuthored): TwistAuthored => {
    const { levels: _levels, ...twist } = block;
    if (!turned || twist.rotation !== undefined) return twist;
    return { ...twist, rotation: [...MENGER_TWIST_DEFAULTS.rotation] as Vec3 };
  };
  const out: MengerTwistAuthored = { ...lerpTwist(twistOf(a), twistOf(b), t) };
  if (b.levels !== undefined) out.levels = b.levels;
  return out;
}

/**
 * The tiling block's interpolation ({@link MorphSystem.tiling}'s rule), the
 * scheduled-hybrid placement combined with the shape-trap one. Finite GROUPS
 * and finite↔lattice KIND changes are discrete, so the target's block pops at
 * the leg's first push. Two lattice endpoints with the same clip interpolate
 * their authored `cellScale`: it is continuous geometry and both accepted
 * endpoints are >=1, so the interpolation remains in-domain without a
 * synthesized default. The optional CLIP follows the shape-trap
 * precedent for its shape: both sides carrying deeply-equal clips rides the
 * TARGET's clip verbatim (the trap carries the target's shape while its own
 * pose fields glide — a clip has no trap-level pose counterpart, so there
 * is nothing here to glide), and every other pair — one-sided, or clips
 * that differ — pops the target's WHOLE block. Absent on both sides stays
 * absent (never a synthesized block), and the endpoints are exact by
 * {@link lerpSystem}'s by-reference returns. Exported for the pinning
 * tests; app callers go through {@link lerpSystem}.
 */
export function lerpTiling(
  a: TilingSpec | null,
  b: TilingSpec | null,
  t: number,
): TilingSpec | null {
  if (t <= 0) return a;
  if (t >= 1) return b;
  if (!a || !b) return b;
  const aLattice = isLatticeTilingSpec(a);
  const bLattice = isLatticeTilingSpec(b);
  // A source-program kind change is discrete. The complete target block
  // arrives together; no finite group/cellScale hybrid is synthesized.
  if (aLattice !== bLattice) return b;
  // A different clip is a different composition — no meaningful midpoint
  // between two shapes, the trap's own pop. Deeply-equal clips glide by
  // riding the target's verbatim (the trap carries the target's shape the
  // same way while its pose fields glide).
  if (canonicalJson(a.clip) !== canonicalJson(b.clip)) return b;
  if (aLattice && bLattice) {
    const out: TilingSpec = {
      kind: "lattice",
      cellScale: lerp(a.cellScale, b.cellScale, t),
    };
    if (b.clip !== undefined) out.clip = b.clip;
    return out;
  }
  // Both guards are false, so both arms are finite. TS does not correlate two
  // independent predicate results, hence the local narrowed casts.
  const finiteB = b as Exclude<TilingSpec, { kind: "lattice" }>;
  const out: TilingSpec = { group: finiteB.group };
  if (b.clip !== undefined) out.clip = b.clip;
  return out;
}

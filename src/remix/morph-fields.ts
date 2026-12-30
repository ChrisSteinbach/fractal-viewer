import { isFlatTransform, meanContraction } from "../shape/affine4";
import {
  lerpOptionalVec3,
  lerpRotation,
  ZERO_VEC3,
  lerpOptional,
  lerpVec3,
  lerpWPlanes,
} from "./morph-lerp";
import { lerp } from "../shape/vec";
import type {
  ShapeSpec,
  ShapePose,
  ShapePart,
  Transform,
  WExtension,
  WPostExtension,
  SurfaceFinish,
  SurfacePattern,
  Affine,
} from "../shape/types";
import { CLASSIC_SURFACE_FINISH } from "../look/surface-finish";
import {
  resolveSurfacePattern,
  PATTERN_DEFAULT_SCALE,
} from "../look/surface-pattern";

/**
 * The per-map fields of a morph that have their own rule: xaos rows, the
 * condensation emitter, the w block, the surface finish and pattern, and the
 * post-affine.
 */

/** The identity post the one-sided `lerpPost` falls back to — a fresh
 * row-major identity and zero translation, matching `isIdentityAffine`'s
 * exact shape. */
const IDENTITY_POST_M = [1, 0, 0, 0, 1, 0, 0, 0, 1];

/**
 * `Transform.chaos` for a pair: entrywise lerp, the absent side reading
 * ALL-1s at the other side's length (1 is the field's absent-means default —
 * see `types.ts`'s {@link Transform.chaos} — so a row fades toward "no
 * constraint", never toward a synthesized 0 that would starve maps out of
 * selection mid-morph; the fold lengths' classic-fallback rule applied to
 * selection). Two present rows of different lengths pad the shorter with 1s
 * the same way. An all-1s RESULT is ABSENT — `lerp(1, 1, t)` is exactly 1
 * (the `a + (b - a) * t` form), so a trivial-vs-absent pair emits nothing at
 * every `t` and an unauthored morph stays byte-identical to before the field
 * existed; the endpoints themselves are exact by {@link lerpSystem}'s
 * by-reference returns.
 */
export function lerpChaos(
  a: number[] | undefined,
  b: number[] | undefined,
  t: number,
): number[] | undefined {
  if (a === undefined && b === undefined) return undefined;
  const length = Math.max(a?.length ?? 0, b?.length ?? 0);
  const result = new Array<number>(length);
  let trivial = true;
  for (let j = 0; j < length; j++) {
    const value = lerp(a?.[j] ?? 1, b?.[j] ?? 1, t);
    result[j] = value;
    if (value !== 1) trivial = false;
  }
  return trivial ? undefined : result;
}

/**
 * Whether two emitter specs are the SAME SHAPE, structurally — the identity
 * {@link lerpEmitter} keys its numeric-lerp arm on: equal part counts, and
 * per part an equal primitive `kind`, an equal `combine` op, and equal
 * discrete primitive identity: a gear's `teeth` count and a mesh's catalog
 * id. Neither can interpolate, exactly like `symmetry.order` (a fractional
 * tooth count would round through `resolveGearTeeth` into mid-morph pops,
 * and there is no midpoint asset between two mesh ids). Pose
 * PRESENCE deliberately does not join the identity: an absent pose field
 * is the identity value, so it lerps numerically through its fallback like
 * any optional field.
 */
function emitterStructurallyEqual(a: ShapeSpec, b: ShapeSpec): boolean {
  if (a.parts.length !== b.parts.length) return false;
  for (let i = 0; i < a.parts.length; i++) {
    const pa = a.parts[i];
    const pb = b.parts[i];
    if (pa.combine !== pb.combine) return false;
    if (pa.primitive.kind !== pb.primitive.kind) return false;
    if (
      pa.primitive.kind === "gear" &&
      pb.primitive.kind === "gear" &&
      pa.primitive.teeth !== pb.primitive.teeth
    ) {
      return false;
    }
    if (
      pa.primitive.kind === "mesh" &&
      pb.primitive.kind === "mesh" &&
      pa.primitive.meshId !== pb.primitive.meshId
    ) {
      return false;
    }
  }
  return true;
}

/** A shape part's pose for a structurally-equal pair: `offset` through the
 * zero fallback ({@link lerpOptionalVec3}), `rotate` through the
 * nearest-turn Euler lerp with the zero fallback (emitted when either side
 * has one), `scale` through the identity fallback 1 ({@link lerpOptional});
 * absent-on-both fields stay absent, and an all-absent pose stays absent. */
function lerpShapePose(
  a: ShapePose | undefined,
  b: ShapePose | undefined,
  t: number,
): ShapePose | undefined {
  if (a === undefined && b === undefined) return undefined;
  const result: ShapePose = {};
  const offset = lerpOptionalVec3(a?.offset, b?.offset, t);
  if (offset !== undefined) result.offset = offset;
  if (a?.rotate !== undefined || b?.rotate !== undefined) {
    result.rotate = lerpRotation(
      a?.rotate ?? ZERO_VEC3,
      b?.rotate ?? ZERO_VEC3,
      t,
    );
  }
  const scale = lerpOptional(a?.scale, b?.scale, 1, t);
  if (scale !== undefined) result.scale = scale;
  return Object.keys(result).length === 0 ? undefined : result;
}

/** One structurally-equal part pair: every numeric shape param lerps
 * ({@link lerp} — same-kind established by
 * {@link emitterStructurallyEqual}, which is what makes the casts below
 * sound), the pose through {@link lerpShapePose}. */
function lerpEmitterPart(a: ShapePart, b: ShapePart, t: number): ShapePart {
  const pa = a.primitive;
  const pb = b.primitive;
  let primitive: ShapePart["primitive"];
  switch (pa.kind) {
    case "sphere": {
      const q = pb as Extract<ShapePart["primitive"], { kind: "sphere" }>;
      primitive = { kind: "sphere", radius: lerp(pa.radius, q.radius, t) };
      break;
    }
    case "box": {
      const q = pb as Extract<ShapePart["primitive"], { kind: "box" }>;
      primitive = { kind: "box", half: lerpVec3(pa.half, q.half, t) };
      break;
    }
    case "torus": {
      const q = pb as Extract<ShapePart["primitive"], { kind: "torus" }>;
      primitive = {
        kind: "torus",
        major: lerp(pa.major, q.major, t),
        minor: lerp(pa.minor, q.minor, t),
      };
      break;
    }
    case "capsule": {
      const q = pb as Extract<ShapePart["primitive"], { kind: "capsule" }>;
      primitive = {
        kind: "capsule",
        a: lerpVec3(pa.a, q.a, t),
        b: lerpVec3(pa.b, q.b, t),
        radius: lerp(pa.radius, q.radius, t),
      };
      break;
    }
    case "gear": {
      const q = pb as Extract<ShapePart["primitive"], { kind: "gear" }>;
      primitive = {
        kind: "gear",
        // Equal by the structural identity — carried, never lerped.
        teeth: pa.teeth,
        radius: lerp(pa.radius, q.radius, t),
        tooth: [
          lerp(pa.tooth[0], q.tooth[0], t),
          lerp(pa.tooth[1], q.tooth[1], t),
        ],
        // `hole` 0 means NO bore (shapes.ts) — still a plain numeric lerp:
        // the term fades in continuously as the value leaves 0.
        hole: lerp(pa.hole, q.hole, t),
        halfHeight: lerp(pa.halfHeight, q.halfHeight, t),
      };
      break;
    }
    case "mesh": {
      // Equal by structural identity — a catalog asset is discrete, while
      // the part pose around it remains free to glide below.
      primitive = { kind: "mesh", meshId: pa.meshId };
      break;
    }
  }
  const part: ShapePart = { primitive, combine: a.combine };
  const pose = lerpShapePose(a.pose, b.pose, t);
  if (pose !== undefined) part.pose = pose;
  return part;
}

/**
 * `Transform.emitter` for a pair (see `morph.ts`'s header bullet): both
 * absent stays absent; both present AND structurally equal
 * ({@link emitterStructurallyEqual}) lerps every numeric shape param and
 * pose field ({@link lerpEmitterPart} — the transform's own TRS, the
 * shape's pose, already lerps as ordinary affine fields); ANY other pair —
 * one-sided or structurally mismatched — POPS to the TARGET side `b`'s
 * spec (or absence) from the first intermediate, the scheduled-hybrid
 * block's placement (there is no meaningful midpoint between two different
 * shapes, and the slot pairing has no room to split one slot in two). The
 * popped spec rides BY REFERENCE — intermediates are consumed, never
 * mutated, and the endpoints are exact via {@link lerpSystem}'s
 * by-reference returns regardless.
 */
export function lerpEmitter(
  a: ShapeSpec | undefined,
  b: ShapeSpec | undefined,
  t: number,
): ShapeSpec | undefined {
  if (a === undefined && b === undefined) return undefined;
  if (a === undefined || b === undefined || !emitterStructurallyEqual(a, b)) {
    return b;
  }
  return {
    parts: a.parts.map((part, i) => lerpEmitterPart(part, b.parts[i], t)),
  };
}

/**
 * `Transform.w` for a pair: `undefined` unless {@link isFlatTransform} calls
 * at least one side genuinely non-flat (a flat-flat pair would otherwise
 * flip `systemIsFlat` mid-morph for no visual gain — see the module
 * header). Otherwise every field lerps with its documented absent-default
 * EXCEPT `scale`, which is always emitted, resolving an absent side to that
 * side's OWN mean spatial contraction ({@link meanContraction} of its
 * unlerped 3D `scale`) rather than `1` — the same derivation `toTransform4`
 * itself uses, so a w-less side morphs exactly as if it had been lifted all
 * along.
 */
export function lerpW(
  a: Transform,
  b: Transform,
  t: number,
): WExtension | undefined {
  if (isFlatTransform(a) && isFlatTransform(b)) return undefined;

  const result: WExtension = {
    scale: lerp(
      a.w?.scale ?? meanContraction(a.scale),
      b.w?.scale ?? meanContraction(b.scale),
      t,
    ),
  };

  const position = lerpOptional(a.w?.position, b.w?.position, 0, t);
  if (position !== undefined) result.position = position;

  const rotation = lerpWPlanes(a.w?.rotation, b.w?.rotation, t);
  if (rotation !== undefined) result.rotation = rotation;

  const shear = lerpWPlanes(a.w?.shear, b.w?.shear, t);
  if (shear !== undefined) result.shear = shear;

  const post = lerpWPost(a.w?.post, b.w?.post, t);
  if (post !== undefined) result.post = post;

  return result;
}

/**
 * `WExtension.post` (the post's w-plane block) for a pair: each field
 * lerps against its IDENTITY when one side lacks it — position 0, scale 1
 * (not the pre-affine's derived mean; see `WPostExtension`), planes 0 —
 * so a one-sided block fades from and to what absence renders. Both sides
 * absent stays absent, and the block is omitted when nothing is emitted.
 */
function lerpWPost(
  a: WPostExtension | undefined,
  b: WPostExtension | undefined,
  t: number,
): WPostExtension | undefined {
  if (a === undefined && b === undefined) return undefined;
  const result: WPostExtension = {};
  const position = lerpOptional(a?.position, b?.position, 0, t);
  if (position !== undefined) result.position = position;
  const scale = lerpOptional(a?.scale, b?.scale, 1, t);
  if (scale !== undefined) result.scale = scale;
  const rotation = lerpWPlanes(a?.rotation, b?.rotation, t);
  if (rotation !== undefined) result.rotation = rotation;
  const shear = lerpWPlanes(a?.shear, b?.shear, t);
  if (shear !== undefined) result.shear = shear;
  return Object.keys(result).length === 0 ? undefined : result;
}

/**
 * `Transform.finish` for a pair: each of the six fields lerps
 * INDEPENDENTLY through {@link lerpOptional}, with that field's OWN
 * `CLASSIC_SURFACE_FINISH` value (`surface-finish.ts`) as the absent side's
 * fallback — `metalness: 1` against a side that omits `finish` entirely, or
 * that carries a `finish` but omits `metalness`, morphs 1 -> 0 either way,
 * never toward a synthesized hole. Same "build then drop if empty" shape as
 * {@link lerpWPlanes} rather than {@link lerpW}'s flatness-gated shape (a
 * finish has no cross-field identity predicate to key an early return on):
 * `undefined` whenever nothing in the built object survives, which is
 * exactly when every field was absent on BOTH sides — including when both
 * `a`/`b` themselves have no `finish` at all.
 */
export function lerpFinish(
  a: SurfaceFinish | undefined,
  b: SurfaceFinish | undefined,
  t: number,
): SurfaceFinish | undefined {
  const result: SurfaceFinish = {};
  const specular = lerpOptional(
    a?.specular,
    b?.specular,
    CLASSIC_SURFACE_FINISH.specular,
    t,
  );
  if (specular !== undefined) result.specular = specular;
  const shininess = lerpOptional(
    a?.shininess,
    b?.shininess,
    CLASSIC_SURFACE_FINISH.shininess,
    t,
  );
  if (shininess !== undefined) result.shininess = shininess;
  const metalness = lerpOptional(
    a?.metalness,
    b?.metalness,
    CLASSIC_SURFACE_FINISH.metalness,
    t,
  );
  if (metalness !== undefined) result.metalness = metalness;
  const reflect = lerpOptional(
    a?.reflect,
    b?.reflect,
    CLASSIC_SURFACE_FINISH.reflect,
    t,
  );
  if (reflect !== undefined) result.reflect = reflect;
  const transmit = lerpOptional(
    a?.transmit,
    b?.transmit,
    CLASSIC_SURFACE_FINISH.transmit,
    t,
  );
  if (transmit !== undefined) result.transmit = transmit;
  const reflectionTint = lerpOptional(
    a?.reflectionTint,
    b?.reflectionTint,
    CLASSIC_SURFACE_FINISH.reflectionTint,
    t,
  );
  if (reflectionTint !== undefined) result.reflectionTint = reflectionTint;
  return Object.keys(result).length === 0 ? undefined : result;
}

/**
 * Pattern morphing keeps discrete family/orientation changes invisible by
 * crossing strength through zero. Absence is the sole `none` state. Numeric
 * leaves interpolate through their core defaults and stay sparse when both
 * sides omit them; the outer endpoint fast paths still return authored
 * systems by reference.
 */
export function lerpSurfacePattern(
  a: SurfacePattern | undefined,
  b: SurfacePattern | undefined,
  t: number,
): SurfacePattern | undefined {
  if (a === b) return a;
  if (a === undefined && b === undefined) return undefined;
  if (a === undefined) {
    const resolved = resolveSurfacePattern(b);
    return { ...b!, strength: resolved.strength * t };
  }
  if (b === undefined) {
    const resolved = resolveSurfacePattern(a);
    return { ...a, strength: resolved.strength * (1 - t) };
  }

  const ra = resolveSurfacePattern(a);
  const rb = resolveSurfacePattern(b);
  const sameIdentity = a.kind === b.kind && ra.axis === rb.axis;
  if (sameIdentity) {
    const result: SurfacePattern = { kind: a.kind, axis: a.axis };
    const scale = lerpOptional(
      a.scale,
      b.scale,
      PATTERN_DEFAULT_SCALE[a.kind],
      t,
    );
    if (scale !== undefined) result.scale = scale;
    const strength = lerpOptional(a.strength, b.strength, 1, t);
    if (strength !== undefined) result.strength = strength;
    return result;
  }

  const selected = t < 0.5 ? a : b;
  const strength =
    t < 0.5 ? ra.strength * (1 - 2 * t) : rb.strength * (2 * t - 1);
  return {
    ...selected,
    scale: lerp(ra.scale, rb.scale, t),
    strength,
  };
}

/**
 * The per-transform POST-AFFINE's morph: each of the nine matrix entries
 * and three translation components lerps with the IDENTITY as the absent
 * side's fallback — the fold lengths' rule (the classic value, never a
 * synthesized zero), because absence renders the identity map and that is
 * what a one-sided post must fade from and to. Both sides absent stays
 * absent; the result is written sparse-but-complete (a present pair always
 * lerps to a full post object). Endpoint-exact by construction: at t = 0
 * every entry equals `a`'s (or the identity), at t = 1 `b`'s.
 */
export function lerpPost(
  a: Affine | undefined,
  b: Affine | undefined,
  t: number,
): Affine | undefined {
  if (a === undefined && b === undefined) return undefined;
  const ma = a?.m ?? IDENTITY_POST_M;
  const mb = b?.m ?? IDENTITY_POST_M;
  const ta = a?.t ?? [0, 0, 0];
  const tb = b?.t ?? [0, 0, 0];
  const m = ma.map((v, i) => lerp(v, mb[i], t));
  const post: Affine = {
    m,
    t: [lerp(ta[0], tb[0], t), lerp(ta[1], tb[1], t), lerp(ta[2], tb[2], t)],
  };
  return post;
}

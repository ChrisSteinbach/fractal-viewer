/** Wire form of one map: affine, W channels, post, finish, pattern, emitter
 * and chaos row, encoded and decoded side by side. */

import { isIdentityAffine } from "../fractal/affine";
import { wPostIsIdentity } from "../fractal/affine4";
import { SURFACE_PATTERN_AXES, SURFACE_PATTERN_KINDS } from "../fractal/types";
import type {
  SurfaceFinish,
  SurfacePattern,
  Transform,
  WExtension,
  WPostExtension,
} from "../fractal/types";
import {
  MAX_W_ANGLE,
  MAX_W_SCALE,
  MAX_W_SHEAR,
  MIN_W_ANGLE,
  MIN_W_SHEAR,
} from "./state-params";
import {
  DEFAULT_COLOR_SPEED,
  MAX_TRANSFORMS,
  chaosRowIsNonTrivial,
} from "../fractal/chaos-game-prepare";
import { clamp } from "../fractal/vec";
import type { EncodedVariation } from "./persist-variations";
import { decodeVariations, encodeVariations } from "./persist-variations";

import { isVec3, round4 } from "./persist-wire";
import type { EncodedShapeSpec } from "./persist-emitters";
import { decodeEmitter, encodeEmitter } from "./persist-emitters";

/**
 * Decode one transform's optional chaos row (`types.ts`'s
 * {@link Transform.chaos}). QUIET fallback like {@link decodeFoldRadius}: a
 * malformed row never rejects the whole scene, it just leaves the field
 * absent — and the row is kept ONLY WHOLE: it must be an array, no longer
 * than {@link MAX_TRANSFORMS} (a row can never mean more — the Uint8 cap
 * bounds the base count — and an unbounded untrusted array must not be
 * carried verbatim), with EVERY entry a genuine, finite `number`; anything
 * else drops the entire row rather than salvaging entries, because a row is
 * one distribution, not a bag of independent leaves (a partially-dropped row
 * would silently re-weight the survivors through the pad-with-1s rule).
 * The fold lengths' two deliberate deviations apply here too, documented
 * there: NO `Number(x)` coercion (a numeric string or boolean drops the row
 * rather than becoming a probability scale) and NO clamp — the domain
 * (entries `>= 0`, absent-tail-means-1) belongs to `chaos-game-prepare.ts`'s
 * `resolveChaosEntry`; persist's job at this leaf is fidelity.
 */
export function decodeChaosRow(raw: unknown): number[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  if (raw.length > MAX_TRANSFORMS) return undefined;
  const row: number[] = [];
  for (const entry of raw) {
    if (typeof entry !== "number" || !Number.isFinite(entry)) return undefined;
    row.push(entry);
  }
  return row;
}

/**
 * Decode one optional finish leaf on an untrusted transform — `specular`,
 * `shininess`, `metalness`, `reflect`, or `transmit` (see `types.ts`'s
 * {@link SurfaceFinish}). QUIET fallback like {@link decodeFoldRadius}: a
 * malformed value never rejects the whole scene, it just leaves the field
 * absent, exactly as if it had never been supplied. Same two deliberate
 * deviations from every other optional-number decoder in this file: NO
 * `Number(x)` coercion (a numeric string or boolean drops rather than
 * becoming a finish value) and NO clamp — this field's domain belongs
 * entirely to `surface-finish.ts`'s `resolveSurfaceFinish`; persist's job
 * here is fidelity, not validation, so an out-of-domain but genuinely
 * finite value (e.g. a negative `specular`) survives the decode untouched
 * and is resolved at read time exactly as an authored one would be.
 */
function decodeFinishField(raw: unknown): number | undefined {
  return typeof raw === "number" && Number.isFinite(raw) ? raw : undefined;
}

/**
 * Decode one transform's untrusted `finish` field (see `types.ts`'s
 * {@link SurfaceFinish}). QUIET fallback like {@link decodeCustomPalette}:
 * a non-object, an array, or `null` drops the WHOLE field to `undefined`
 * rather than rejecting the scene — a finish is cosmetic shading data,
 * never worth losing an otherwise-valid shared link over, the same spirit
 * {@link decodeTransform} already applies per-field to `colorIndex`/
 * `colorSpeed`. Each of the six fields decodes independently via
 * {@link decodeFinishField}; an entry with nothing that survives
 * (`finish: {}`, or every field malformed) decodes to `undefined`, matching
 * how an all-zero-weight `variations` array decodes to `undefined` above.
 */
function decodeFinish(raw: unknown): SurfaceFinish | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return undefined;
  }
  const f = raw as Record<string, unknown>;
  const finish: SurfaceFinish = {};
  const specular = decodeFinishField(f.specular);
  if (specular !== undefined) finish.specular = specular;
  const shininess = decodeFinishField(f.shininess);
  if (shininess !== undefined) finish.shininess = shininess;
  const metalness = decodeFinishField(f.metalness);
  if (metalness !== undefined) finish.metalness = metalness;
  const reflect = decodeFinishField(f.reflect);
  if (reflect !== undefined) finish.reflect = reflect;
  const transmit = decodeFinishField(f.transmit);
  if (transmit !== undefined) finish.transmit = transmit;
  const reflectionTint = decodeFinishField(f.reflectionTint);
  if (reflectionTint !== undefined) finish.reflectionTint = reflectionTint;
  return Object.keys(finish).length > 0 ? finish : undefined;
}

/**
 * Decode cosmetic patterned-albedo state without coercion or clamping.
 * `kind` and `axis` are required stable discriminators; malformed structure
 * quietly drops this block, while malformed optional numeric leaves alone are
 * omitted. Runtime domains belong to `surface-pattern.ts`, not persistence.
 */
function decodeSurfacePattern(raw: unknown): SurfacePattern | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return undefined;
  }
  const p = raw as Record<string, unknown>;
  if (
    typeof p.kind !== "string" ||
    !SURFACE_PATTERN_KINDS.includes(
      p.kind as (typeof SURFACE_PATTERN_KINDS)[number],
    ) ||
    typeof p.axis !== "string" ||
    !SURFACE_PATTERN_AXES.includes(
      p.axis as (typeof SURFACE_PATTERN_AXES)[number],
    )
  ) {
    return undefined;
  }
  const pattern: SurfacePattern = {
    kind: p.kind as SurfacePattern["kind"],
    axis: p.axis as SurfacePattern["axis"],
  };
  const scale = decodeFinishField(p.scale);
  if (scale !== undefined) pattern.scale = scale;
  const strength = decodeFinishField(p.strength);
  if (strength !== undefined) pattern.strength = strength;
  return pattern;
}

/**
 * Decode one optional numeric leaf inside an untrusted `w` block — a
 * position, a scale, or a single rotation/shear w-plane angle. All four kinds
 * share the identical "coerce, reject non-finite, clamp into `[min, max]`"
 * contract (just with different bounds), so {@link decodeTransform}'s `w`
 * handling and {@link decodeWPlanes} both funnel through here.
 *
 * `null` is special-cased to reject rather than falling into the generic
 * finite check: `Number(null)` is `0`, a deceptively finite value that would
 * otherwise silently accept a field a hand-crafted payload explicitly set to
 * `null` instead of omitting. Returns the clamped value, or `null` to tell
 * the caller to reject the whole scene — unambiguous, since a successfully
 * decoded value is always a `number`.
 */
function decodeWField(raw: unknown, min: number, max: number): number | null {
  if (raw === null) return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  return clamp(n, min, max);
}

/**
 * Decode the one SIGNED `w` leaf: `w.scale`, whose sign is a 4D reflection
 * (the editor expresses it as a magnitude slider plus a Mirror W
 * toggle, the 4D counterpart of the 3D scale channel's own treatment).
 * Same coerce/reject contract as {@link decodeWField}, but the clamp applies
 * to the MAGNITUDE with the sign preserved, so a hand-authored negative
 * w.scale survives decode. It has a ceiling ({@link MAX_W_SCALE}) and no
 * floor: 0 is a flat axis the editor can author, as the 3D scales are.
 */
function decodeWScale(raw: unknown): number | null {
  if (raw === null) return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  const magnitude = Math.min(Math.abs(n), MAX_W_SCALE);
  return n < 0 ? -magnitude : magnitude;
}

/**
 * Decode one optional w-plane sub-object — `w.rotation` or `w.shear`, which
 * share the exact `{ xw?, yw?, zw? }` shape (see {@link WExtension}). Must be
 * a non-null object; each of `xw`/`yw`/`zw` is decoded independently via
 * {@link decodeWField} when present (clamped to `[min, max]`), and absent
 * entries stay absent. Returns `null` to reject the whole scene, or the
 * sparse object of whatever entries validated — possibly empty, which
 * {@link decodeTransform} treats as "omit the sub-object", no different from
 * it never having been present at all.
 */
function decodeWPlanes(
  raw: unknown,
  min: number,
  max: number,
): NonNullable<WExtension["rotation"]> | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const planes: NonNullable<WExtension["rotation"]> = {};
  for (const key of ["xw", "yw", "zw"] as const) {
    if (r[key] === undefined) continue;
    const value = decodeWField(r[key], min, max);
    if (value === null) return null;
    planes[key] = value;
  }
  return planes;
}

/**
 * Encode the four channels a `w` block and its post's w-plane block share,
 * dropping zero entries (an explicit scale is always kept: its absence
 * means something different from any value).
 */
function encodeWChannels(
  tw: WPostExtension,
  geometryNumber: (value: number) => number,
): WExtension {
  const w: WExtension = {};
  if (tw.position !== undefined && tw.position !== 0) {
    w.position = geometryNumber(tw.position);
  }
  if (tw.scale !== undefined) w.scale = geometryNumber(tw.scale);
  if (tw.rotation) {
    const { xw, yw, zw } = tw.rotation;
    const rotation: NonNullable<WExtension["rotation"]> = {};
    if (xw !== undefined && xw !== 0) rotation.xw = geometryNumber(xw);
    if (yw !== undefined && yw !== 0) rotation.yw = geometryNumber(yw);
    if (zw !== undefined && zw !== 0) rotation.zw = geometryNumber(zw);
    if (Object.keys(rotation).length > 0) w.rotation = rotation;
  }
  if (tw.shear) {
    const { xw, yw, zw } = tw.shear;
    const shear: NonNullable<WExtension["shear"]> = {};
    if (xw !== undefined && xw !== 0) shear.xw = geometryNumber(xw);
    if (yw !== undefined && yw !== 0) shear.yw = geometryNumber(yw);
    if (zw !== undefined && zw !== 0) shear.zw = geometryNumber(zw);
    if (Object.keys(shear).length > 0) w.shear = shear;
  }
  return w;
}

/**
 * Decode the four channels a `w` block and its post's w-plane block share
 * (position, scale, rotation, shear — see {@link WExtension} and
 * {@link WPostExtension}). `null` rejects the whole scene; absent entries
 * stay absent.
 */
function decodeWChannels(raw: Record<string, unknown>): WExtension | null {
  const wExt: WExtension = {};
  if (raw.position !== undefined) {
    // Unclamped like the 3D position: the slider's ±1.5 is not the domain.
    const position = decodeWField(raw.position, -Infinity, Infinity);
    if (position === null) return null;
    wExt.position = position;
  }
  // scale: absent means DERIVED on the map's own block (see
  // WExtension.scale's doc) and 1 on the post's, so this only
  // fires when the field actually arrived — an explicit value (even one
  // that happens to equal what would have been derived) is preserved. This
  // field is signed (a negative scale is a 4D reflection) and clamped by
  // magnitude, not by range — see decodeWScale.
  if (raw.scale !== undefined) {
    const scale = decodeWScale(raw.scale);
    if (scale === null) return null;
    wExt.scale = scale;
  }
  if (raw.rotation !== undefined) {
    const rotation = decodeWPlanes(raw.rotation, MIN_W_ANGLE, MAX_W_ANGLE);
    if (rotation === null) return null;
    if (Object.keys(rotation).length > 0) wExt.rotation = rotation;
  }
  if (raw.shear !== undefined) {
    const shear = decodeWPlanes(raw.shear, MIN_W_SHEAR, MAX_W_SHEAR);
    if (shear === null) return null;
    if (Object.keys(shear).length > 0) wExt.shear = shear;
  }
  return wExt;
}

/**
 * Decode one untrusted transform's optional `post` (the per-transform
 * POST-AFFINE, `Transform.post`). The wire is the flat 12-number array
 * `[m0..m8, tx, ty, tz]` the encoder writes — `isVec3`'s strict
 * genuine-finite-number rule over all twelve (NO `Number()` coercion, the
 * fold lengths' deviation: a numeric string or boolean is malformed, not a
 * radius a coercion could salvage), so a present-but-invalid post returns
 * `null` and the caller rejects the whole transform. `undefined` in,
 * `undefined` out — absent stays absent.
 */
function decodePostAffine(
  raw: unknown,
): { m: number[]; t: [number, number, number] } | null | undefined {
  if (raw === undefined) return undefined;
  if (
    !Array.isArray(raw) ||
    raw.length !== 12 ||
    !raw.every(
      (n: unknown): n is number => typeof n === "number" && Number.isFinite(n),
    )
  ) {
    return null;
  }
  const m = raw.slice(0, 9);
  const t: [number, number, number] = [raw[9], raw[10], raw[11]];
  return { m, t };
}

/**
 * Validate one untrusted transform into a {@link Transform} with the given `id`,
 * or `null` when anything is malformed so the caller rejects the whole scene.
 * Requires three valid Vec3 fields; `weight` / `shear` / `variations` / `w` are
 * optional and validated exactly as they encode (`w`'s own presence/clamp
 * contract is spelled out inline below, in {@link WExtension}'s terms).
 * `colorIndex` / `colorSpeed` / `finish` are optional too, but — unlike
 * every other field here — a malformed value never rejects the whole scene;
 * see their own block below for why (`finish`'s is {@link decodeFinish}).
 * Shared by the transform list (id = array index) and the final transform
 * (id = 0) so neither can drift — including the `w` (4D lens) support this
 * adds.
 */
export function decodeTransform(raw: unknown, id: number): Transform | null {
  if (typeof raw !== "object" || raw === null) return null;
  const tf = raw as Record<string, unknown>;
  if (!isVec3(tf.position) || !isVec3(tf.rotation) || !isVec3(tf.scale))
    return null;
  // Safe: isVec3 verified these are valid Vec3 tuples.
  const decoded: Transform = {
    id,
    position: tf.position,
    rotation: tf.rotation,
    scale: tf.scale,
  };
  // weight: optional. Reject non-finite (malformed), clamp to a positive range
  // otherwise; absent stays undefined ⇒ uniform.
  if (tf.weight !== undefined) {
    const w = Number(tf.weight);
    if (!Number.isFinite(w)) return null;
    decoded.weight = clamp(w, 0.0001, 10000);
  }
  // colorIndex / colorSpeed: optional, [0, 1]. Unlike every other
  // field in this function, a malformed value does NOT reject the whole
  // scene — it just leaves the field absent, exactly as if it had never been
  // supplied. Both are narrowly cosmetic (flame structural coloring only,
  // and only under a gradient palette — see their Transform doc comments in
  // types.ts), the same "never worth losing an otherwise-valid shared link
  // over" spirit as colorGamma/glowBrightness/customPalette elsewhere in
  // this file, just applied per-field here instead of per-block. `null` is
  // special-cased like decodeWField's own guard above: `Number(null)` is
  // `0`, a deceptively finite value that would otherwise silently turn an
  // explicit `null` into a real color slot instead of leaving it absent.
  if (tf.colorIndex !== undefined && tf.colorIndex !== null) {
    const ci = Number(tf.colorIndex);
    if (Number.isFinite(ci)) decoded.colorIndex = clamp(ci, 0, 1);
  }
  if (tf.colorSpeed !== undefined && tf.colorSpeed !== null) {
    const cs = Number(tf.colorSpeed);
    if (Number.isFinite(cs)) decoded.colorSpeed = clamp(cs, 0, 1);
  }
  // opacity: optional, [0, 1], the same quiet per-field fallback — it only
  // weighs the density renders' deposits, never worth losing a link over.
  // An explicit 1 is the absent answer and stays absent.
  if (tf.opacity !== undefined && tf.opacity !== null) {
    const op = Number(tf.opacity);
    if (Number.isFinite(op) && op < 1) decoded.opacity = clamp(op, 0, 1);
  }
  // shear: optional. Present ⇒ must be a valid Vec3; absent stays undefined.
  if (tf.shear !== undefined) {
    if (!isVec3(tf.shear)) return null;
    decoded.shear = tf.shear;
  }
  // variations: optional. Present ⇒ an array (capped) of { type, weight } with a
  // known type and finite weight; weight is clamped, absent stays undefined. Any
  // malformed entry rejects the whole scene.
  if (tf.variations !== undefined) {
    const variations = decodeVariations(tf.variations);
    if (variations === null) return null;
    if (variations.length > 0) decoded.variations = variations;
  }
  // post: optional per-transform POST-AFFINE. Present ⇒ must be the exact
  // 12-number wire shape (see decodePostAffine); a present-but-invalid post
  // REJECTS the whole transform — shear's contract, not colorIndex's quiet
  // fallback: a wrong-shaped post is geometry, and silently rendering a
  // different shape than the authoring document is the one failure this
  // decoder must never cause.
  if (tf.post !== undefined) {
    const post = decodePostAffine(tf.post);
    if (post === null) return null;
    if (post !== undefined) decoded.post = post;
  }
  // chaos: optional graph-directed selection row — quiet whole-row fallback,
  // no coercion, no clamp; see decodeChaosRow.
  if (tf.chaos !== undefined) {
    const chaos = decodeChaosRow(tf.chaos);
    if (chaos !== undefined) decoded.chaos = chaos;
  }
  // emitter: optional condensation shape — quiet whole-field fallback, no
  // coercion, no clamp; see decodeEmitter. Kept wherever it arrives (this
  // decoder is shared with the final transform, where the field is inert —
  // nothing ever builds a sampler for the lens); fidelity over policing.
  if (tf.emitter !== undefined) {
    const emitter = decodeEmitter(tf.emitter);
    if (emitter !== undefined) decoded.emitter = emitter;
  }
  // w: optional 4D extension (see WExtension). Absent ⇒ the decoded transform
  // has no `w` key at all — flat, exactly like a pre-4D link (isFlatTransform
  // agrees: an absent block is always flat). Present ⇒ must be a non-null
  // plain object — beware `typeof null === "object"`, the same explicit check
  // this function's own head uses above — else the whole scene rejects.
  //
  // Each field is validated/clamped independently against the shared
  // MIN_W_*/MAX_W_* range (state-params.ts — the same constants the upcoming
  // single-editor UI will use for its sliders) and ONLY set when it actually
  // arrived: sparseness is preserved faithfully, so a present-but-exactly-0
  // value is kept rather than treated as absent. It is `encodeTransform`'s
  // isFlatTransform-driven canonicalization that collapses an all-zero block
  // back to fully absent on the NEXT encode — not this decode step, which
  // stays a faithful mirror of whatever arrived. If nothing in the block
  // survives validation (`w: {}`, or every sub-object validates to empty),
  // `w` is omitted from the decoded transform entirely, matching how an
  // all-zero-weight `variations` array decodes to undefined above. Unknown
  // extra keys inside `w` are ignored, exactly like this function already
  // ignores unknown keys on the transform itself.
  if (tf.w !== undefined) {
    if (typeof tf.w !== "object" || tf.w === null) return null;
    const rawW = tf.w as Record<string, unknown>;
    // Named `wExt`, not `w` — this function already uses `w` as the local for
    // the coerced `weight` value a few lines up (a different block scope, so
    // it wouldn't collide, but a distinct name keeps the two unmistakable).
    const wExt = decodeWChannels(rawW);
    if (wExt === null) return null;
    // The post's w-plane block (WExtension.post): the same four channels
    // and domains, one stage later. An empty block is omitted.
    if (rawW.post !== undefined) {
      if (typeof rawW.post !== "object" || rawW.post === null) return null;
      const post = decodeWChannels(rawW.post as Record<string, unknown>);
      if (post === null) return null;
      if (Object.keys(post).length > 0) wExt.post = post;
    }

    if (Object.keys(wExt).length > 0) decoded.w = wExt;
  }
  // finish: optional per-transform surface shading (see SurfaceFinish).
  // QUIET fallback exactly like colorIndex/colorSpeed above — a malformed
  // value never rejects the whole scene, it just leaves the field absent
  // (see decodeFinish).
  if (tf.finish !== undefined) {
    const finish = decodeFinish(tf.finish);
    if (finish !== undefined) decoded.finish = finish;
  }
  if (tf.surfacePattern !== undefined) {
    const pattern = decodeSurfacePattern(tf.surfacePattern);
    if (pattern !== undefined) decoded.surfacePattern = pattern;
  }
  return decoded;
}

/**
 * The compact wire form of one transform: `id` dropped, floats rounded. `w`
 * mirrors {@link WExtension} field-for-field (same optional sub-object
 * shape) — see `encodeTransform`'s canonicalization rule for when it's
 * present at all. `finish` mirrors {@link SurfaceFinish} field-for-field the
 * identical way, but on the fold-length rule instead — see
 * `encodeTransform`'s `encodeFinish`: present only when at least one field
 * survives.
 */
export interface EncodedTransform {
  position: number[];
  rotation: number[];
  scale: number[];
  weight?: number;
  colorIndex?: number;
  colorSpeed?: number;
  /** `Transform.opacity`, written only below its absent-default of 1. */
  opacity?: number;
  shear?: number[];
  variations?: EncodedVariation[];
  /** The per-transform POST-AFFINE (`Transform.post`), as one flat
   * 12-number array `[m0..m8, tx, ty, tz]` — the `Affine` shape flattened,
   * matrix entries first, translation last. Written only when present and
   * NOT structurally identity (see {@link isIdentityAffine}), so an
   * unauthored document encodes byte-identically to one predating the
   * field. */
  post?: number[];
  chaos?: number[];
  w?: WExtension;
  finish?: SurfaceFinish;
  surfacePattern?: SurfacePattern;
  emitter?: EncodedShapeSpec;
}

/**
 * Round one of a finish's six fields for the wire IFF it's present and
 * finite — `encodeFinish`'s counterpart to {@link decodeFinishField}, the
 * identical shape as {@link encodeFoldRadius}: `undefined` in, `undefined`
 * out, so an absent `specular`/`shininess`/`metalness`/`reflect`/`transmit`/
 * `reflectionTint` writes nothing.
 */
function encodeFinishField(n: number | undefined): number | undefined {
  return n !== undefined && Number.isFinite(n) ? round4(n) : undefined;
}

/**
 * Encode a transform's optional `finish` (see `types.ts`'s
 * {@link SurfaceFinish}): each of the six fields written only when present
 * and finite, mirroring {@link encodeFoldRadius}'s per-field omission on
 * `Variation`'s own optional lengths rather than `w`'s single shared
 * predicate — there is no `isFlatTransform`-style test for a finish, so
 * each field stands on its own. Returns `undefined` when nothing survives,
 * so a `finish` whose every field is absent or non-finite encodes with NO
 * `finish` key at all — a document that never meaningfully authored one
 * stays byte-identical to a document that predates the field, exactly like
 * `encodeTransform`'s own `variations` omission just below.
 */
function encodeFinish(
  finish: SurfaceFinish | undefined,
): SurfaceFinish | undefined {
  if (finish === undefined) return undefined;
  const e: SurfaceFinish = {};
  const specular = encodeFinishField(finish.specular);
  if (specular !== undefined) e.specular = specular;
  const shininess = encodeFinishField(finish.shininess);
  if (shininess !== undefined) e.shininess = shininess;
  const metalness = encodeFinishField(finish.metalness);
  if (metalness !== undefined) e.metalness = metalness;
  const reflect = encodeFinishField(finish.reflect);
  if (reflect !== undefined) e.reflect = reflect;
  const transmit = encodeFinishField(finish.transmit);
  if (transmit !== undefined) e.transmit = transmit;
  const reflectionTint = encodeFinishField(finish.reflectionTint);
  if (reflectionTint !== undefined) e.reflectionTint = reflectionTint;
  return Object.keys(e).length > 0 ? e : undefined;
}

/** Sparse, fidelity-only patterned-albedo encoder. */
function encodeSurfacePattern(
  pattern: SurfacePattern | undefined,
): SurfacePattern | undefined {
  if (
    pattern === undefined ||
    !SURFACE_PATTERN_KINDS.includes(pattern.kind) ||
    !SURFACE_PATTERN_AXES.includes(pattern.axis)
  ) {
    return undefined;
  }
  const encoded: SurfacePattern = {
    kind: pattern.kind,
    axis: pattern.axis,
  };
  const scale = encodeFinishField(pattern.scale);
  if (scale !== undefined) encoded.scale = scale;
  const strength = encodeFinishField(pattern.strength);
  if (strength !== undefined) encoded.strength = strength;
  return encoded;
}

/**
 * Encode one transform's persistent fields, dropping inert data so URLs stay
 * short: `id` (reassigned on decode), a weight of 1, a colorSpeed of
 * {@link DEFAULT_COLOR_SPEED}, an all-zero shear, and zero-weight variations
 * are all omitted. Shared by the transform list and the final transform so
 * their wire forms can't drift.
 *
 * `colorIndex` is the one deliberate exception to the
 * omit-the-default rule: it is written whenever present, regardless of
 * value. Every other optional field here has one fixed default it can
 * compare against (1 for weight, {@link DEFAULT_COLOR_SPEED} for colorSpeed,
 * all-zero for shear); `colorIndex`'s absent-default is not a fixed value
 * but `derivedColorIndex(i, n)` (`chaos-game.ts`) — a function of this map's
 * index `i` AND the system's transform count `n`, neither of which this
 * per-transform function has in hand (it runs once per transform, and is
 * shared with the final transform, which has no index or transform count to
 * speak of at all). With nothing to compare against, there is no default
 * value to omit — an authored `colorIndex` is recorded verbatim, and it is
 * `derivedColorIndex` at the READING end (`prepareChaosGame`) that supplies
 * the fallback for a transform that never set one.
 *
 * `w` (the optional 4D extension — see {@link WExtension}) follows the same
 * "drop the identity" spirit, but keyed on ONE shared predicate rather than a
 * per-field check: {@link isFlatTransform}, the exact test the runtime itself
 * uses to decide whether a system needs the 4D path at all. Omitting `w`
 * whenever the transform is flat means "all-identity ⇒ absent" can never
 * drift from what the app considers flat — a flat system's encoded bytes stay
 * byte-identical to a pre-4D link, canonical down to the byte.
 *
 * For a NON-flat transform, `position` and each rotation/shear w-plane are
 * included only when defined && non-zero — the same omit-the-identity-value
 * convention `weight`/`shear` use above — but `scale` is included whenever
 * DEFINED, regardless of value: its presence is semantic (absent means
 * "derive from the 3D scale at lift time", see `WExtension.scale`'s doc), so
 * an explicitly authored value that happens to equal the derived mean must
 * still survive the round trip rather than silently reverting to "derived".
 *
 * `finish` (see {@link SurfaceFinish}) follows the fold length's PER-FIELD
 * omission instead — see {@link encodeFinish} — because unlike `w` it has no
 * single shared "is this the identity" predicate to key on: each of its five
 * fields is independently classic-or-not, so each is dropped independently.
 *
 * `chaos` is written only when present AND non-trivial at
 * `chaosBaseCount` — `chaos-game-prepare.ts`'s `chaosRowIsNonTrivial`, the runtime's
 * own "does this row select any differently than no row" predicate, the
 * exact `isFlatTransform` move applied to selection — so an all-1s (or
 * effectively-all-1s) row encodes as nothing and an unauthored document
 * stays byte-identical to one predating the field. `chaosBaseCount` is the
 * SYSTEM's transform count, which this per-transform function cannot know
 * (the `colorIndex` paragraph's situation, resolved the other way: the
 * caller passes it). The final transform's call site omits it, so a final
 * transform NEVER encodes a row — it sits outside selection entirely
 * (flam3's rule; see `Transform.chaos`).
 */
export function encodeTransform(
  t: Transform,
  chaosBaseCount?: number,
  geometryNumber: (value: number) => number = round4,
  colorSpeedDefault: number = DEFAULT_COLOR_SPEED,
): EncodedTransform {
  const e: EncodedTransform = {
    position: t.position.map(geometryNumber),
    rotation: t.rotation.map(geometryNumber),
    scale: t.scale.map(geometryNumber),
  };
  if (t.weight !== undefined && t.weight !== 1)
    e.weight = geometryNumber(t.weight);
  // colorIndex: always written when present — see this function's doc
  // comment for why there is no default value to omit it against.
  if (t.colorIndex !== undefined) e.colorIndex = round4(t.colorIndex);
  // colorSpeed: omitted at its absent-default, mirroring weight's
  // omit-the-default rule above — unlike colorIndex, colorSpeed's
  // absent-default IS one fixed constant, so there IS something to compare
  // against. That constant is DEFAULT_COLOR_SPEED for a base map but 0 for
  // the final lens (`resolveFinalColor`: an absent lens speed is no
  // recolor), so the lens's call passes its own; omitting a lens's 0.5
  // would decode as 0 and silently drop its recolor.
  if (t.colorSpeed !== undefined && t.colorSpeed !== colorSpeedDefault) {
    e.colorSpeed = round4(t.colorSpeed);
  }
  // opacity: omitted at its absent-default of 1 (resolvePlotWeight), so an
  // unauthored document encodes byte-identically to one predating the field.
  if (t.opacity !== undefined && t.opacity !== 1) {
    e.opacity = round4(t.opacity);
  }
  if (t.shear && t.shear.some((v) => v !== 0))
    e.shear = t.shear.map(geometryNumber);
  // The post-affine: written only when present and NOT structurally
  // identity — shear's exact-zero pattern one matrix up (see
  // isIdentityAffine), so an unauthored document encodes byte-identically
  // to one predating the field and an identity post is indistinguishable
  // from an absent one on the wire. Flattened to [m0..m8, tx, ty, tz], with
  // the same precision as the pre-affine geometry.
  if (t.post && !isIdentityAffine(t.post)) {
    e.post = [...t.post.m, ...t.post.t].map(geometryNumber);
  }
  const variations = encodeVariations(t.variations, geometryNumber);
  if (variations) e.variations = variations;
  // The chaos row: whole-row presence keyed on non-triviality (see this
  // function's doc); entries round4'd like every other float on the wire.
  if (
    chaosBaseCount !== undefined &&
    chaosRowIsNonTrivial(t.chaos, chaosBaseCount)
  ) {
    // Non-trivial implies present — chaosRowIsNonTrivial is false for an
    // absent row — so t.chaos is an array here.
    e.chaos = (t.chaos as number[]).map(geometryNumber);
  }
  if (t.w) {
    const w = encodeWChannels(t.w, geometryNumber);
    // The post's w-plane block: written only while it is not the identity
    // (wPostIsIdentity), so an untouched block encodes as nothing at all.
    if (t.w.post && !wPostIsIdentity(t.w.post))
      w.post = encodeWChannels(t.w.post, geometryNumber);
    // Written whenever anything survives, NOT only for a non-flat map: an
    // explicit `scale: 0` is flat on its own, yet beside a 4D map it means
    // "collapse w", where an absent scale is derived from the 3D three.
    if (Object.keys(w).length > 0) e.w = w;
  }
  const finish = encodeFinish(t.finish);
  if (finish !== undefined) e.finish = finish;
  const surfacePattern = encodeSurfacePattern(t.surfacePattern);
  if (surfacePattern !== undefined) e.surfacePattern = surfacePattern;
  const emitter = encodeEmitter(t.emitter, geometryNumber);
  if (emitter !== undefined) e.emitter = emitter;
  return e;
}

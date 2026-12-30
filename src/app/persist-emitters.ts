/** Wire form of a shape spec, shared by emitters, tiling clips and shape
 * traps: the compact single-part form beside the plain JSON one. */

import type { Vec3 } from "../fractal/vec";
import { MAX_SHAPE_PARTS } from "../fractal/shapes";
import type { ShapePart, ShapePose, ShapeSpec } from "../fractal/types";
import { isMeshAssetId } from "../fractal/mesh-asset";

import { encodeGeometryVec3, isVec3, round4 } from "./persist-wire";

/** One genuine, finite number or `undefined` — the fold lengths'
 * no-coercion/no-clamp leaf rule ({@link decodeFoldRadius}'s own body),
 * shared by every numeric leaf inside an emitter spec. */
export function decodeEmitterNumber(raw: unknown): number | undefined {
  return typeof raw === "number" && Number.isFinite(raw) ? raw : undefined;
}

/** The compact single-part wire's optional pose. One-letter keys keep the
 * URL payload small; the decoded document still receives the ordinary
 * descriptive {@link ShapePose} fields. */
interface EncodedShapePose {
  o?: Vec3;
  r?: Vec3;
  s?: number;
}

/**
 * Additive compact v1 representation for the single analytic union part the
 * parameter editor authors. The legacy `{ parts: [...] }` object remains the
 * representation for meshes and compound/intersection shapes, and remains a
 * supported decode form forever.
 */
type EncodedSinglePartShape =
  | ["s", number, EncodedShapePose?]
  | ["b", number, number, number, EncodedShapePose?]
  | ["t", number, number, EncodedShapePose?]
  | [
      "c",
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      EncodedShapePose?,
    ]
  | ["g", number, number, number, number, number, number, EncodedShapePose?];

export type EncodedShapeSpec = ShapeSpec | EncodedSinglePartShape;

/** Decode a present compact-pose object, rebuilding only admitted fields.
 * `null` means malformed; an empty object is valid and canonicalizes away. */
function decodeCompactShapePose(raw: unknown): ShapePose | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw))
    return null;
  const encoded = raw as Record<string, unknown>;
  const pose: ShapePose = {};
  if (encoded.o !== undefined) {
    if (!isVec3(encoded.o)) return null;
    pose.offset = encoded.o;
  }
  if (encoded.r !== undefined) {
    if (!isVec3(encoded.r)) return null;
    pose.rotate = encoded.r;
  }
  if (encoded.s !== undefined) {
    const scale = decodeEmitterNumber(encoded.s);
    if (scale === undefined) return null;
    pose.scale = scale;
  }
  return pose;
}

/** Decode the compact single-analytic-part form. Exact arity is part of the
 * discriminator: a trailing value is either the one pose object or invalid,
 * never a silently ignored future leaf. */
function decodeCompactShape(raw: unknown[]): ShapeSpec | undefined {
  const tag = raw[0];
  let primitive: ShapePart["primitive"];
  let primitiveLength: number;

  switch (tag) {
    case "s": {
      primitiveLength = 2;
      const radius = decodeEmitterNumber(raw[1]);
      if (radius === undefined) return undefined;
      primitive = { kind: "sphere", radius };
      break;
    }
    case "b": {
      primitiveLength = 4;
      const x = decodeEmitterNumber(raw[1]);
      const y = decodeEmitterNumber(raw[2]);
      const z = decodeEmitterNumber(raw[3]);
      if (x === undefined || y === undefined || z === undefined)
        return undefined;
      primitive = { kind: "box", half: [x, y, z] };
      break;
    }
    case "t": {
      primitiveLength = 3;
      const major = decodeEmitterNumber(raw[1]);
      const minor = decodeEmitterNumber(raw[2]);
      if (major === undefined || minor === undefined) return undefined;
      primitive = { kind: "torus", major, minor };
      break;
    }
    case "c": {
      primitiveLength = 8;
      const values = raw.slice(1, primitiveLength).map(decodeEmitterNumber);
      if (values.some((value) => value === undefined)) return undefined;
      const [ax, ay, az, bx, by, bz, radius] = values as number[];
      primitive = {
        kind: "capsule",
        a: [ax, ay, az],
        b: [bx, by, bz],
        radius,
      };
      break;
    }
    case "g": {
      primitiveLength = 7;
      const values = raw.slice(1, primitiveLength).map(decodeEmitterNumber);
      if (values.some((value) => value === undefined)) return undefined;
      const [teeth, radius, tooth0, tooth1, hole, halfHeight] =
        values as number[];
      primitive = {
        kind: "gear",
        teeth,
        radius,
        tooth: [tooth0, tooth1],
        hole,
        halfHeight,
      };
      break;
    }
    default:
      return undefined;
  }

  if (raw.length !== primitiveLength && raw.length !== primitiveLength + 1) {
    return undefined;
  }
  const part: ShapePart = { primitive, combine: "union" };
  if (raw.length === primitiveLength + 1) {
    const pose = decodeCompactShapePose(raw[primitiveLength]);
    if (pose === null) return undefined;
    if (Object.keys(pose).length > 0) part.pose = pose;
  }
  return { parts: [part] };
}

/**
 * Decode one transform's optional shape-emitter spec (`types.ts`'s
 * {@link Transform.emitter}). QUIET WHOLE-FIELD fallback,
 * {@link decodeChaosRow}'s discipline at spec scale: a spec is one shape,
 * not a bag of leaves — ANY malformation (a non-object, a bad part list, an
 * unknown primitive kind or combine op, any non-finite numeric leaf) drops
 * the ENTIRE field rather than salvaging parts, and never rejects the
 * scene. Parts are REBUILT from exactly the admitted fields
 * ({@link decodeSchedule}'s discipline), so foreign fields on a
 * hand-crafted payload never reach the document. The fold lengths' two
 * deliberate deviations apply to every numeric leaf: NO `Number(x)`
 * coercion and NO domain clamp — a pose scale's `<= 0`-resolves-to-1 rule
 * and a gear's teeth rounding belong to `shapes.ts` (`resolvePoseScale`/
 * `resolveGearTeeth`); persist's job at this leaf is fidelity. Structural
 * SANITY (the part-count band, known kinds) is checked because the wire
 * must not carry unbounded untrusted arrays — but part 0's combine op is
 * deliberately NOT enforced here: that domain lives in `shapes.ts`'s
 * `validateShapeSpec`, and the engine's prepare-time fallback
 * (`chaos-game-emitters.ts`'s `prepareEmitters`) already degrades an unsamplable
 * spec to the plain transform.
 */
export function decodeEmitter(raw: unknown): ShapeSpec | undefined {
  if (Array.isArray(raw)) return decodeCompactShape(raw);
  if (typeof raw !== "object" || raw === null) {
    return undefined;
  }
  const spec = raw as Record<string, unknown>;
  if (!Array.isArray(spec.parts)) return undefined;
  if (spec.parts.length < 1 || spec.parts.length > MAX_SHAPE_PARTS) {
    return undefined;
  }
  const parts: ShapePart[] = [];
  for (const entry of spec.parts as unknown[]) {
    if (typeof entry !== "object" || entry === null) return undefined;
    const part = entry as Record<string, unknown>;
    if (part.combine !== "union" && part.combine !== "intersect") {
      return undefined;
    }
    if (typeof part.primitive !== "object" || part.primitive === null) {
      return undefined;
    }
    const prim = part.primitive as Record<string, unknown>;
    let primitive: ShapePart["primitive"];
    switch (prim.kind) {
      case "sphere": {
        const radius = decodeEmitterNumber(prim.radius);
        if (radius === undefined) return undefined;
        primitive = { kind: "sphere", radius };
        break;
      }
      case "box": {
        if (!isVec3(prim.half)) return undefined;
        primitive = { kind: "box", half: prim.half };
        break;
      }
      case "torus": {
        const major = decodeEmitterNumber(prim.major);
        const minor = decodeEmitterNumber(prim.minor);
        if (major === undefined || minor === undefined) return undefined;
        primitive = { kind: "torus", major, minor };
        break;
      }
      case "capsule": {
        const radius = decodeEmitterNumber(prim.radius);
        if (!isVec3(prim.a) || !isVec3(prim.b) || radius === undefined) {
          return undefined;
        }
        primitive = { kind: "capsule", a: prim.a, b: prim.b, radius };
        break;
      }
      case "gear": {
        const teeth = decodeEmitterNumber(prim.teeth);
        const radius = decodeEmitterNumber(prim.radius);
        const hole = decodeEmitterNumber(prim.hole);
        const halfHeight = decodeEmitterNumber(prim.halfHeight);
        const rawTooth: unknown = prim.tooth;
        if (
          teeth === undefined ||
          radius === undefined ||
          hole === undefined ||
          halfHeight === undefined ||
          !Array.isArray(rawTooth) ||
          rawTooth.length !== 2
        ) {
          return undefined;
        }
        const t0 = decodeEmitterNumber(rawTooth[0]);
        const t1 = decodeEmitterNumber(rawTooth[1]);
        if (t0 === undefined || t1 === undefined) return undefined;
        primitive = {
          kind: "gear",
          teeth,
          radius,
          tooth: [t0, t1],
          hole,
          halfHeight,
        };
        break;
      }
      case "mesh": {
        if (typeof prim.meshId !== "string" || !isMeshAssetId(prim.meshId)) {
          return undefined;
        }
        primitive = { kind: "mesh", meshId: prim.meshId };
        break;
      }
      default:
        return undefined;
    }
    const decoded: ShapePart = { primitive, combine: part.combine };
    if (part.pose !== undefined) {
      if (
        typeof part.pose !== "object" ||
        part.pose === null ||
        Array.isArray(part.pose)
      ) {
        return undefined;
      }
      const rawPose = part.pose as Record<string, unknown>;
      const pose: ShapePose = {};
      if (rawPose.offset !== undefined) {
        if (!isVec3(rawPose.offset)) return undefined;
        pose.offset = rawPose.offset;
      }
      if (rawPose.rotate !== undefined) {
        if (!isVec3(rawPose.rotate)) return undefined;
        pose.rotate = rawPose.rotate;
      }
      if (rawPose.scale !== undefined) {
        const scale = decodeEmitterNumber(rawPose.scale);
        if (scale === undefined) return undefined;
        pose.scale = scale;
      }
      if (Object.keys(pose).length > 0) decoded.pose = pose;
    }
    parts.push(decoded);
  }
  return { parts };
}

/** {@link encodeEmitter}'s pose leg: each field written only when present,
 * with the caller's geometry precision (round4 by default; an all-absent
 * pose writes nothing), rebuilt so nothing foreign rides. */
function encodeEmitterPose(
  pose: ShapePose | undefined,
  geometryNumber: (value: number) => number = round4,
): ShapePose | undefined {
  if (pose === undefined) return undefined;
  const encoded: ShapePose = {};
  if (pose.offset !== undefined)
    encoded.offset = encodeGeometryVec3(pose.offset, geometryNumber);
  if (pose.rotate !== undefined)
    encoded.rotate = encodeGeometryVec3(pose.rotate, geometryNumber);
  if (pose.scale !== undefined && Number.isFinite(pose.scale)) {
    encoded.scale = geometryNumber(pose.scale);
  }
  return Object.keys(encoded).length > 0 ? encoded : undefined;
}

/** Compact counterpart to {@link encodeEmitterPose}; pose identity remains
 * absent rather than occupying a trailing tuple slot. */
function encodeCompactShapePose(
  pose: ShapePose | undefined,
  geometryNumber: (value: number) => number = round4,
): EncodedShapePose | undefined {
  const encoded = encodeEmitterPose(pose, geometryNumber);
  if (encoded === undefined) return undefined;
  const compact: EncodedShapePose = {};
  if (encoded.offset !== undefined) compact.o = encoded.offset;
  if (encoded.rotate !== undefined) compact.r = encoded.rotate;
  if (encoded.scale !== undefined) compact.s = encoded.scale;
  return compact;
}

type GearPrimitive = Extract<ShapePart["primitive"], { kind: "gear" }>;

/** Is a gear's sector coupling inside the parameter editor's supported
 * domain before wire quantization? Keep this deliberately narrower than the
 * core resolver: imported out-of-domain numbers are fidelity data and must
 * retain ordinary round4 behavior rather than being repaired by persist. */
function authoredGearFitsSector(gear: GearPrimitive): boolean {
  return (
    Number.isInteger(gear.teeth) &&
    gear.teeth >= 3 &&
    gear.teeth <= 64 &&
    Number.isFinite(gear.radius) &&
    gear.radius > 0 &&
    Number.isFinite(gear.tooth[1]) &&
    gear.tooth[1] > 0 &&
    gear.tooth[1] <= gear.radius * Math.sin(Math.PI / gear.teeth)
  );
}

/** Preserve the gear sector invariant across compact-wire round4. Rounding
 * the body radius down while rounding a boundary tangential half-size up can
 * otherwise turn a valid authored gear into one whose sector fold may
 * overestimate. Only pre-round editor-domain gears receive this conservative
 * floor; already-invalid imported specs keep the codec's no-domain-clamp
 * fidelity rule. */
function compactGearTangential(
  source: GearPrimitive,
  encodedTeeth: number,
  encodedRadius: number,
  encodedTangential: number,
): number {
  if (!authoredGearFitsSector(source)) return encodedTangential;
  const limit = encodedRadius * Math.sin(Math.PI / encodedTeeth);
  if (encodedTangential <= limit) return encodedTangential;
  let safe = Math.floor(limit * 10000) / 10000;
  // Guard the quotient's last binary rounding: the decoded decimal must pass
  // the same direct `<= radius * sin(pi / teeth)` predicate as the editor.
  if (safe > limit) safe = (Math.floor(limit * 10000) - 1) / 10000;
  return safe;
}

/**
 * Encode a transform's optional shape emitter (`types.ts`'s
 * {@link Transform.emitter}): written ONLY when present — an absent field
 * writes nothing, so a document that never authored one encodes
 * byte-identically to one predating the field ({@link encodeFoldRadius}'s
 * rule at spec scale). Parts are REBUILT from exactly the admitted fields
 * (the decoder's own discipline mirrored, so a stray field on a live
 * document object never reaches the wire) with the caller's geometry
 * precision; a spec whose parts are gone (the empty list
 * `transformHasEmitter` already calls absent) writes nothing.
 */
export function encodeEmitter(
  spec: ShapeSpec | undefined,
  geometryNumber: (value: number) => number = round4,
): EncodedShapeSpec | undefined {
  if (spec === undefined || spec.parts.length === 0) return undefined;
  // Mesh bytes never ride the v1 wire: the primitive carries only a stable,
  // built-in catalog id. Keep the encoder a trust boundary too (a live
  // object can still arrive through an `as ShapeSpec` cast or foreign app
  // integration) and omit the WHOLE optional shape rather than throw on a
  // future primitive tag or write a link this build cannot resolve.
  if (
    spec.parts.some((part) => {
      const primitive: unknown = part?.primitive;
      if (typeof primitive !== "object" || primitive === null) return true;
      const candidate = primitive as Record<string, unknown>;
      switch (candidate.kind) {
        case "sphere":
        case "box":
        case "torus":
        case "capsule":
        case "gear":
          return false;
        case "mesh":
          return !isMeshAssetId(candidate.meshId);
        default:
          return true;
      }
    })
  ) {
    return undefined;
  }
  const parts = spec.parts.map((part): ShapePart => {
    const prim = part.primitive;
    let primitive: ShapePart["primitive"];
    switch (prim.kind) {
      case "sphere":
        primitive = { kind: "sphere", radius: geometryNumber(prim.radius) };
        break;
      case "box":
        primitive = {
          kind: "box",
          half: encodeGeometryVec3(prim.half, geometryNumber),
        };
        break;
      case "torus":
        primitive = {
          kind: "torus",
          major: geometryNumber(prim.major),
          minor: geometryNumber(prim.minor),
        };
        break;
      case "capsule":
        primitive = {
          kind: "capsule",
          a: encodeGeometryVec3(prim.a, geometryNumber),
          b: encodeGeometryVec3(prim.b, geometryNumber),
          radius: geometryNumber(prim.radius),
        };
        break;
      case "gear":
        primitive = {
          kind: "gear",
          teeth: geometryNumber(prim.teeth),
          radius: geometryNumber(prim.radius),
          tooth: [geometryNumber(prim.tooth[0]), geometryNumber(prim.tooth[1])],
          hole: geometryNumber(prim.hole),
          halfHeight: geometryNumber(prim.halfHeight),
        };
        break;
      case "mesh":
        primitive = { kind: "mesh", meshId: prim.meshId };
        break;
    }
    const encoded: ShapePart = { primitive, combine: part.combine };
    const pose = encodeEmitterPose(part.pose, geometryNumber);
    if (pose !== undefined) encoded.pose = pose;
    return encoded;
  });

  // The custom editor's exact domain gets a compact additive v1 form. Keep
  // meshes and every compound/intersection shape on the legacy object wire so
  // their established representation and full vocabulary remain untouched.
  if (
    parts.length === 1 &&
    parts[0].combine === "union" &&
    parts[0].primitive.kind !== "mesh"
  ) {
    const part = parts[0];
    const pose = encodeCompactShapePose(part.pose, geometryNumber);
    const prim = part.primitive;
    let compact: EncodedSinglePartShape;
    switch (prim.kind) {
      case "sphere":
        compact = ["s", prim.radius];
        break;
      case "box":
        compact = ["b", prim.half[0], prim.half[1], prim.half[2]];
        break;
      case "torus":
        compact = ["t", prim.major, prim.minor];
        break;
      case "capsule":
        compact = [
          "c",
          prim.a[0],
          prim.a[1],
          prim.a[2],
          prim.b[0],
          prim.b[1],
          prim.b[2],
          prim.radius,
        ];
        break;
      case "gear": {
        const source = spec.parts[0].primitive;
        const tangential =
          source.kind === "gear"
            ? compactGearTangential(
                source,
                prim.teeth,
                prim.radius,
                prim.tooth[1],
              )
            : prim.tooth[1];
        compact = [
          "g",
          prim.teeth,
          prim.radius,
          prim.tooth[0],
          tangential,
          prim.hole,
          prim.halfHeight,
        ];
        break;
      }
      case "mesh":
        return { parts };
    }
    if (pose !== undefined) compact.push(pose);
    return compact;
  }
  return { parts };
}

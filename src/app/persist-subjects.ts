/** Wire form of the scene's optional composition blocks: schedule, depth
 * band and lift, shape trap, tiling and the subject families. */

import { authorDepthLift, resolveDepthLift } from "../fractal/depth-lift";
import {
  SHAPE_TRAP_GEOMETRY_LEVEL_MAX,
  resolveShapeTrap,
} from "../fractal/shape-trap";
import type {
  DepthLift,
  HybridSchedule,
  ShapeTrap,
  Transform,
} from "../fractal/types";
import {
  MAX_SCHEDULE_DEPTH,
  MAX_TRANSFORMS,
} from "../fractal/chaos-game-prepare";
import { TILING_GROUPS, isLatticeTilingSpec } from "../fractal/tiling";
import type { SphereInversionAuthored } from "../fractal/sphere-inversion";
import type { TwistAuthored } from "../fractal/twist";
import type { MengerTwistAuthored } from "../fractal/menger-twist";
import type { SphairahedronAuthored } from "../fractal/sphairahedron";
import type { TilingGroup, TilingSpec } from "../fractal/tiling";
import { resolveCondensationDepthBand } from "../fractal/condensation-de";
import type { CondensationDepthBand } from "../fractal/condensation-de";
import { clamp } from "../fractal/vec";
import { encodeGeometryVec3, isVec3, round4 } from "./persist-wire";

import type { EncodedShapeSpec } from "./persist-emitters";
import {
  decodeEmitter,
  decodeEmitterNumber,
  encodeEmitter,
} from "./persist-emitters";

/**
 * Decode the scene's optional scheduled-hybrid block (`types.ts`'s
 * {@link HybridSchedule}). QUIET WHOLE-BLOCK fallback, {@link decodeChaosRow}'s
 * discipline scaled up: a malformed block — or any malformed entry in it —
 * drops the ENTIRE block to `undefined` rather than rejecting the scene or
 * salvaging entries (B is one system, not a bag of leaves; a
 * partially-dropped list would silently re-weight the survivors), and never
 * throws. NO `Number(x)` coercion anywhere in it: `depth`, `weight` and
 * every vector component must be genuine finite numbers.
 *
 * THE LEG IS AFFINE-ONLY BY CONSTRUCTION, not by stripping after the fact:
 * each entry is REBUILT from exactly the affine fields the document rule
 * admits (position/rotation/scale as strict Vec3s, optional shear as a
 * strict Vec3, optional weight clamped through the main transform list's
 * own [0.0001, 10000] band), so variations/`w`/chaos/finish fields on a
 * hand-crafted payload simply never reach the decoded document. `depth`
 * floors to an integer and clamps into 1..{@link MAX_SCHEDULE_DEPTH} — the
 * `symmetry.order` treatment, since the reducer (`state-composition.ts`'s
 * `setSchedule`) holds "a present block has depth in 1..max" as an
 * invariant the decode must not be the one door around; a depth below 1
 * (the classic-removal value) drops the block whole, absent-means-absent.
 */
export function decodeSchedule(raw: unknown): HybridSchedule | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return undefined;
  }
  const o = raw as Record<string, unknown>;
  if (typeof o.depth !== "number" || !Number.isFinite(o.depth)) {
    return undefined;
  }
  const depth = Math.floor(o.depth);
  if (depth < 1) return undefined;
  if (!Array.isArray(o.transforms)) return undefined;
  if (o.transforms.length < 1 || o.transforms.length > MAX_TRANSFORMS) {
    return undefined;
  }
  const transforms: Transform[] = [];
  for (let i = 0; i < o.transforms.length; i++) {
    const entry: unknown = o.transforms[i];
    if (typeof entry !== "object" || entry === null) return undefined;
    const t = entry as Record<string, unknown>;
    if (!isVec3(t.position) || !isVec3(t.rotation) || !isVec3(t.scale)) {
      return undefined;
    }
    const decoded: Transform = {
      id: i,
      position: t.position,
      rotation: t.rotation,
      scale: t.scale,
    };
    if (t.shear !== undefined) {
      if (!isVec3(t.shear)) return undefined;
      decoded.shear = t.shear;
    }
    if (t.weight !== undefined) {
      if (typeof t.weight !== "number" || !Number.isFinite(t.weight)) {
        return undefined;
      }
      decoded.weight = clamp(t.weight, 0.0001, 10000);
    }
    transforms.push(decoded);
  }
  return { transforms, depth: Math.min(depth, MAX_SCHEDULE_DEPTH) };
}

/** Decode the optional inclusive condensation level band. Like the schedule,
 * this is a quiet whole-block fallback with genuine finite-number leaves.
 * Endpoints are normalized by the estimator's one resolver; the classic full
 * range returns absence so a hand-authored redundant block cannot become
 * sticky state. */
export function decodeCondensationDepthBand(
  raw: unknown,
): CondensationDepthBand | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return undefined;
  }
  const o = raw as Record<string, unknown>;
  for (const key of ["minDepth", "maxDepth"] as const) {
    if (
      o[key] !== undefined &&
      (typeof o[key] !== "number" || !Number.isFinite(o[key]))
    ) {
      return undefined;
    }
  }
  const resolved = resolveCondensationDepthBand({
    ...(o.minDepth !== undefined ? { minDepth: o.minDepth as number } : {}),
    ...(o.maxDepth !== undefined ? { maxDepth: o.maxDepth as number } : {}),
  });
  const band: CondensationDepthBand = {};
  if (resolved.minDepth > 0) band.minDepth = resolved.minDepth;
  if (resolved.maxDepth < Number.MAX_SAFE_INTEGER) {
    band.maxDepth = resolved.maxDepth;
  }
  return band.minDepth === undefined && band.maxDepth === undefined
    ? undefined
    : band;
}

/** Decode the optional depth lift. QUIET WHOLE-BLOCK fallback: a non-object,
 * or any present amount that is not a finite number, drops the block; an
 * all-zero block decodes to absence (classic), so a redundant hand-authored
 * block cannot become sticky state. */
export function decodeDepthLift(raw: unknown): DepthLift | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return undefined;
  }
  const o = raw as Record<string, unknown>;
  const amounts: Record<string, number> = {};
  for (const key of ["z", "w", "inflateZ", "inflateW"] as const) {
    const v = o[key];
    if (v === undefined) continue;
    if (typeof v !== "number" || !Number.isFinite(v)) return undefined;
    amounts[key] = v;
  }
  return authorDepthLift(amounts);
}

/**
 * Decode the scene's optional shape-trap color/geometry block (`types.ts`'s
 * {@link ShapeTrap}). QUIET WHOLE-BLOCK fallback, {@link decodeSchedule}'s
 * discipline: a malformed block — a bad shape, a non-Vec3 pose vector, a
 * non-finite scalar/band endpoint, an unknown mode string, a non-boolean
 * geometry flag — drops the ENTIRE block to
 * `undefined` rather than rejecting the scene or salvaging fields (a trap
 * is one channel, not a bag of leaves), and never throws. The block is
 * REBUILT from exactly the admitted fields, its shape through
 * {@link decodeEmitter}'s spec codec (one spec vocabulary, one codec). The
 * fold lengths' first deliberate deviation applies to every numeric leaf:
 * NO `Number(x)` coercion. Scale/threshold/fade retain wire fidelity and
 * resolve only when used; geometry's integer band is the exception, rebuilt
 * through `shape-trap.ts`'s {@link resolveShapeTrap} so state, wire and the
 * estimator share one sorted nonnegative interval.
 */
export function decodeShapeTrap(raw: unknown): ShapeTrap | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return undefined;
  }
  const o = raw as Record<string, unknown>;
  const shape = decodeEmitter(o.shape);
  if (shape === undefined) return undefined;
  const trap: ShapeTrap = { shape };
  if (o.position !== undefined) {
    if (!isVec3(o.position)) return undefined;
    trap.position = o.position;
  }
  if (o.rotation !== undefined) {
    if (!isVec3(o.rotation)) return undefined;
    trap.rotation = o.rotation;
  }
  if (o.scale !== undefined) {
    const scale = decodeEmitterNumber(o.scale);
    if (scale === undefined) return undefined;
    trap.scale = scale;
  }
  if (o.mode !== undefined) {
    if (o.mode !== "min" && o.mode !== "threshold") return undefined;
    if (o.mode === "threshold") trap.mode = o.mode;
  }
  if (o.threshold !== undefined) {
    const threshold = decodeEmitterNumber(o.threshold);
    if (threshold === undefined) return undefined;
    trap.threshold = threshold;
  }
  if (o.fade !== undefined) {
    const fade = decodeEmitterNumber(o.fade);
    if (fade === undefined) return undefined;
    trap.fade = fade;
  }
  if (o.geometry !== undefined) {
    if (typeof o.geometry !== "boolean") return undefined;
    if (o.geometry) trap.geometry = true;
  }
  if (o.geometryLevelMin !== undefined) {
    const level = decodeEmitterNumber(o.geometryLevelMin);
    if (level === undefined) return undefined;
    trap.geometryLevelMin = level;
  }
  if (o.geometryLevelMax !== undefined) {
    const level = decodeEmitterNumber(o.geometryLevelMax);
    if (level === undefined) return undefined;
    trap.geometryLevelMax = level;
  }
  // Off is the classic wire shape: explicitly-false geometry and dormant
  // endpoints normalize away. When live, use the CPU oracle's one domain so
  // crafted/reversed links enter AppState with the same sorted, nonnegative
  // inclusive band as the writer and estimator.
  if (trap.geometry === true) {
    const resolved = resolveShapeTrap(trap);
    if (resolved.geometryLevelMin === 0) {
      delete trap.geometryLevelMin;
    } else {
      trap.geometryLevelMin = resolved.geometryLevelMin;
    }
    if (resolved.geometryLevelMax === SHAPE_TRAP_GEOMETRY_LEVEL_MAX) {
      delete trap.geometryLevelMax;
    } else {
      trap.geometryLevelMax = resolved.geometryLevelMax;
    }
  } else {
    delete trap.geometryLevelMin;
    delete trap.geometryLevelMax;
  }
  return trap;
}

/**
 * Decode the scene's optional space-tiling block (`fractal/tiling.ts`'s
 * {@link TilingSpec}). QUIET WHOLE-BLOCK fallback, {@link decodeShapeTrap}'s
 * discipline: a malformed block — an unknown group string, a non-object
 * block, a clip that fails {@link decodeEmitter}'s spec codec — drops the
 * ENTIRE block to `undefined` rather than rejecting the scene or salvaging
 * fields (tiling is one composition, not a bag of leaves), and never throws.
 * The legacy finite arm keeps its exact `{group,clip?}` wire. The lattice arm
 * is `{kind:"lattice",cellScale,clip?}` and requires an explicit finite
 * `cellScale >= 1`: no provisional default or narrower UI range is frozen in
 * persistence. Cross-arm leaves (group on a lattice, kind/cellScale on a
 * finite block), unknown kinds, and malformed clips drop the whole block.
 */
export function decodeTiling(raw: unknown): TilingSpec | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return undefined;
  }
  const o = raw as Record<string, unknown>;
  if (o.kind !== undefined) {
    if (
      o.kind !== "lattice" ||
      o.group !== undefined ||
      typeof o.cellScale !== "number" ||
      !Number.isFinite(o.cellScale) ||
      o.cellScale < 1
    ) {
      return undefined;
    }
    const tiling: TilingSpec = {
      kind: "lattice",
      cellScale: o.cellScale,
    };
    if (o.clip !== undefined) {
      const clip = decodeEmitter(o.clip);
      if (clip === undefined) return undefined;
      tiling.clip = clip;
    }
    return tiling;
  }
  if (
    o.cellScale !== undefined ||
    typeof o.group !== "string" ||
    !TILING_GROUPS.some((g) => g === o.group)
  ) {
    return undefined;
  }
  const tiling: TilingSpec = { group: o.group as TilingGroup };
  if (o.clip !== undefined) {
    const clip = decodeEmitter(o.clip);
    if (clip === undefined) return undefined;
    tiling.clip = clip;
  }
  return tiling;
}

/**
 * Decode the scene's optional sphere-inversion block (`fractal/
 * sphere-inversion.ts`'s authored form). NOT the whole-block-or-nothing
 * fallback the other scene blocks use, by decision: a block this version
 * cannot render — an unknown arrangement, an out-of-domain value, a field a
 * newer version wrote — is PRESERVED so the document stays the one its
 * author wrote and the Surface gate can name the refusal
 * (`resolveSphereInversion` collects the reasons). So the decoder validates
 * only that the value can be a block at all: a plain object (not an array,
 * not null, not a scalar), which drops to absent otherwise — a non-object
 * names no block to preserve. The parsed JSON object is returned as-is:
 * `JSON.parse` output holds only JSON values, key order included, so
 * `encodeScene` re-emits it byte for byte. The resolver is written for such
 * untrusted values (wrong types refuse, never coerce), so nothing here needs
 * to pre-validate a field. Never throws.
 */
export function decodeSphereInversion(
  raw: unknown,
): SphereInversionAuthored | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return undefined;
  }
  return raw;
}

/**
 * Keep one untrusted `chainTwist` wire value as-is when it can be a block
 * at all: a plain JSON object (not an array, not null, not a scalar), which
 * drops to absent otherwise — a non-object names no block to preserve.
 * `twist.ts`'s `resolveTwist` is written for such untrusted values (wrong
 * types refuse, never coerce), so nothing here pre-validates a field.
 * Never throws.
 */
export function decodeChainTwist(raw: unknown): TwistAuthored | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return undefined;
  }
  return raw;
}

/**
 * Keep one untrusted `mengerTwist` wire value as-is when it can be a block
 * at all — {@link decodeChainTwist}'s contract verbatim: a plain JSON
 * object survives (refused blocks included), everything else drops to
 * absent. `menger-twist.ts`'s `resolveMengerTwist` is written for such
 * untrusted values (wrong types refuse, never coerce), so nothing here
 * pre-validates a field. Never throws.
 */
export function decodeMengerTwist(
  raw: unknown,
): MengerTwistAuthored | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return undefined;
  }
  return raw;
}

/**
 * Keep one untrusted `sphairahedron` wire value as-is when it can be a block
 * at all — {@link decodeChainTwist}'s contract verbatim: a plain JSON
 * object survives (refused blocks included), everything else drops to
 * absent. `sphairahedron.ts`'s `resolveSphairahedron` is written for such
 * untrusted values (wrong types refuse, never coerce), so nothing here
 * pre-validates a field. Never throws.
 */
export function decodeSphairahedron(
  raw: unknown,
): SphairahedronAuthored | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return undefined;
  }
  return raw;
}

export type EncodedShapeTrap = Omit<ShapeTrap, "shape"> & {
  shape: EncodedShapeSpec;
};

export function encodeCondensationDepthBand(
  authored: CondensationDepthBand | undefined,
): CondensationDepthBand | undefined {
  if (!authored) return undefined;
  const band = resolveCondensationDepthBand(authored);
  const encoded: CondensationDepthBand = {
    ...(band.minDepth > 0 ? { minDepth: band.minDepth } : {}),
    ...(band.maxDepth < Number.MAX_SAFE_INTEGER
      ? { maxDepth: band.maxDepth }
      : {}),
  };
  return encoded.minDepth !== undefined || encoded.maxDepth !== undefined
    ? encoded
    : undefined;
}

// The depth lift: written only when it lifts anything, each amount only
// when nonzero (depth-lift.ts's authorDepthLift — the editor's own rule).
export function encodeDepthLift(
  authored: DepthLift | undefined,
  geometryNumber: (value: number) => number,
): DepthLift | undefined {
  if (!authored) return undefined;
  const lift = resolveDepthLift(authored);
  return authorDepthLift({
    z: geometryNumber(lift.z),
    w: geometryNumber(lift.w),
    inflateZ: geometryNumber(lift.inflateZ),
    inflateW: geometryNumber(lift.inflateW),
  });
}

// The scheduled-hybrid block: written only when LIVE (depth >= 1, B
// non-empty — state-composition.ts's setSchedule invariant, re-checked here so a
// hand-built snapshot cannot smuggle a dead block onto the wire), through
// a dedicated AFFINE-ONLY leg rather than encodeTransform: the document
// rule says B carries nothing else, and a leg that cannot express a
// variation cannot leak one. Floats round4 like the main list; shear
// omitted when all-zero and weight when 1, encodeTransform's own
// omit-the-identity conventions.
export function encodeSchedule(
  schedule: HybridSchedule | undefined,
  geometryNumber: (value: number) => number,
) {
  if (
    schedule &&
    schedule.transforms.length > 0 &&
    Math.floor(schedule.depth) >= 1
  ) {
    return {
      transforms: schedule.transforms.map((t) => {
        const e: {
          position: number[];
          rotation: number[];
          scale: number[];
          shear?: number[];
          weight?: number;
        } = {
          position: t.position.map(geometryNumber),
          rotation: t.rotation.map(geometryNumber),
          scale: t.scale.map(geometryNumber),
        };
        if (t.shear && t.shear.some((v) => v !== 0))
          e.shear = t.shear.map(geometryNumber);
        if (t.weight !== undefined && t.weight !== 1)
          e.weight = geometryNumber(t.weight);
        return e;
      }),
      depth: Math.floor(schedule.depth),
    };
  }
  return undefined;
}

// The shape-trap color block, written only when its shape survives the
// spec encoder — the schedule's own discipline one block down: rebuilt
// from exactly the admitted fields, the shape through the emitter spec's
// encoder (one spec vocabulary, one codec), every float round4'd, each
// optional field written only when present.
export function encodeShapeTrap(
  shapeTrap: ShapeTrap | undefined,
): EncodedShapeTrap | undefined {
  if (shapeTrap) {
    const shape = encodeEmitter(shapeTrap.shape);
    if (shape !== undefined) {
      const trap: EncodedShapeTrap = { shape };
      if (shapeTrap.position !== undefined) {
        trap.position = encodeGeometryVec3(shapeTrap.position);
      }
      if (shapeTrap.rotation !== undefined) {
        trap.rotation = encodeGeometryVec3(shapeTrap.rotation);
      }
      if (shapeTrap.scale !== undefined && Number.isFinite(shapeTrap.scale)) {
        trap.scale = round4(shapeTrap.scale);
      }
      if (shapeTrap.mode === "threshold") trap.mode = "threshold";
      if (
        shapeTrap.threshold !== undefined &&
        Number.isFinite(shapeTrap.threshold)
      ) {
        trap.threshold = round4(shapeTrap.threshold);
      }
      if (shapeTrap.fade !== undefined && Number.isFinite(shapeTrap.fade)) {
        trap.fade = round4(shapeTrap.fade);
      }
      if (shapeTrap.geometry === true) {
        const resolved = resolveShapeTrap(shapeTrap);
        trap.geometry = true;
        if (resolved.geometryLevelMin !== 0) {
          trap.geometryLevelMin = resolved.geometryLevelMin;
        }
        if (resolved.geometryLevelMax !== SHAPE_TRAP_GEOMETRY_LEVEL_MAX) {
          trap.geometryLevelMax = resolved.geometryLevelMax;
        }
      }
      return trap;
    }
  }
  return undefined;
}

// The one space-tiling block, written only when present. The finite arm
// retains its historical `{group,clip?}` bytes. The lattice arm writes its
// discriminator plus REQUIRED authored cellScale — no implicit default.
// Both arms share the emitter spec encoder for their optional clip.
export function encodeTiling(tiling: TilingSpec | undefined) {
  if (tiling) {
    const clip =
      tiling.clip === undefined ? undefined : encodeEmitter(tiling.clip);
    const encoded:
      | { group: TilingGroup; clip?: EncodedShapeSpec }
      | { kind: "lattice"; cellScale: number; clip?: EncodedShapeSpec } =
      isLatticeTilingSpec(tiling)
        ? { kind: "lattice", cellScale: tiling.cellScale }
        : { group: tiling.group };
    if (clip !== undefined) encoded.clip = clip;
    return encoded;
  }
  return undefined;
}

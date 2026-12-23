/**
 * CONTINUOUS-MOTION SURFACE BLOCK LEG ADMISSION: whether one live Surface
 * session can draw an inside leg's whole morph path IN PLACE, through the
 * engines' in-place system swaps (the compute renderer's `setSystem`, the
 * WebGL scene's `retargetSurfaceSystem` family), or whether the leg must
 * play classically and re-enter the render at its arrival. Pure: two
 * documents in, one verdict out, and every rule it applies is imported from
 * that rule's owner rather than restated — `lerpSystem` draws the path,
 * `deriveSurfaceEligibility` routes each sample exactly as the session door
 * routes a document, `surfaceDescentRecordCount` counts what the tracers'
 * caps price, and `canonicalJson` decides whether two blocks are the same.
 *
 * The path is sampled where the block will draw it, through
 * {@link surfaceBlockLegSystem} at k / n for k = 0..n
 * ({@link SURFACE_BLOCK_LEG_SAMPLES}): the keyframes themselves at the
 * endpoints, and between them `lerpSystem` along the classic path or the SET
 * PATH ({@link surfaceBlockLegPath}), which the union routes take when a map
 * arrives, retires or folds at one end only. A leg is admitted only when:
 *
 *   1. NO BAKED SUBJECT BLOCK is on either side. Sphere inversion, finite
 *      solids and the sphairahedron bake their construction when the session
 *      is created, and neither engine swaps one in place. The Menger carve
 *      is a subject block that bakes nothing: its twist is per-frame
 *      numbers on both engines (a params block, uniforms), so it is a swap
 *      kind like the rest. What is left routes to exactly the swap kinds:
 *      ifs, ifs4, escape, escape4, bulb, menger and menger4.
 *   2. The Surface fields `lerpSystem` does NOT carry are EQUAL at both
 *      ends: the hybrid schedule, the balloon, the floor and the lighting
 *      rig's shape. Each one either compiles into the
 *      program or decides the route, and a leg has no midpoint to give it
 *      (the look morph blends a same-shape rig's numbers and nothing else).
 *      The fields `lerpSystem` does carry — the shape trap, the tiling, the
 *      condensation band, the chain twist, the Menger carve — need no such
 *      rule: a twist and a same-shape trap's pose glide, and a discrete
 *      change pops to the target at the first intermediate sample, where
 *      rules 3 and 4 judge it. One discrete change they cannot see is held
 *      fixed here too: the CARVE'S LEVELS, a number in the same params
 *      block as its twist, whose change would open or close every hole of a
 *      level between two frames. Under a carve the hybrid schedule is
 *      dormant (the block replaces the transform system), so it may differ.
 *   3. EVERY SAMPLE is Surface-eligible on ONE route kind with ONE descent
 *      record count. The count is what catches `lerpSystem`'s weight-0 pop:
 *      the side with fewer maps is padded with surplus maps at weight 0,
 *      which turn active at the first intermediate sample (or stop being
 *      active at the arrival), a whole map's image appearing or vanishing
 *      between two frames. On a set path only the samples BETWEEN the
 *      endpoints must share it: there the changed map is a duplicate at one
 *      end, which adds a record and nothing to the set, and the engines'
 *      swaps take a map-count change (compute reallocates its map storage;
 *      WebGL's count is a uniform). A carve descends no maps, so its
 *      dormant transforms are not counted.
 *
 *      On the DESCENT kinds (ifs, ifs4) one part of rule 3 is decided
 *      exactly rather than by sampling: NO MAP GOES FLAT inside the leg
 *      ({@link surfaceBlockLegFlatCrossings}). The descent inverts every
 *      map and divides by a pure fold's weight, so the analyzers refuse a
 *      map whose linear part is singular (`NEAR_SINGULAR_SIGMA`) or whose
 *      fold weight is zero (`NEAR_ZERO_FOLD_WEIGHT`), and a scale or weight
 *      whose sign differs between the path's ends (a mirror flip) passes
 *      through zero somewhere inside the leg. The k / n samples catch that
 *      zero only when one lands within the threshold of it: Y scale
 *      0.5 -> -0.5 refused, 0.5 -> -0.6 was admitted, and the player then
 *      drew the near-flat frames between two samples. Any continuous path
 *      from a mirrored map to an unmirrored one goes singular (the
 *      determinant changes sign), so this is no artifact of the lerp.
 *      Holding a flipping scale at a small floor and jumping across it in
 *      one frame was tried and refused on the owner's look: the march cost
 *      held, but the shape went to plain smooth discs (4D: smooth domes)
 *      mid-leg, and the dip looked better in 3D and 4D
 *      (`docs/modules/app-surface-compute.md`).
 *      Forward kinds (escape, bulb) never invert a map and keep the sampled
 *      rule alone.
 *   4. ONE COMPILED PROGRAM holds along the path, when the caller supplies
 *      the session engine's check ({@link SurfaceBlockLegProgram}). What a
 *      program IS belongs to its engine — the compute session's plan shape
 *      and `surfaceComputeSessionShapeMismatch`, the WebGL tracers' variant
 *      predicates — and pricing it means building each sample's DE, which
 *      dominates the whole pre-flight (`scripts/surface-morph-path.harness.ts`
 *      measures it). So the check is injected, and it runs only after every
 *      cheap rule has passed for every sample: a caller can pre-flight
 *      cheaply when a leg launches and run the program check where it can
 *      afford one, at play start or in a worker.
 *
 * Each sample is compared with the DEPARTURE's, never with the block's
 * entry: an admitted leg leaves the session on its arrival's program, and a
 * refused one re-enters the render there, so either way the next leg's
 * departure is what the live session holds.
 */

import { resolveMengerTwist } from "../fractal/menger-twist";
import type { MengerTwistAuthored } from "../fractal/menger-twist";
import { canonicalJson, lerpSystem, setAdmissibleEnds } from "../fractal/morph";
import type {
  MorphSystem,
  SetAdmissibleEnds,
  SetPathBounds,
} from "../fractal/morph";
import type { SphereInversionAuthored } from "../fractal/sphere-inversion";
import { transformHasEmitter } from "../fractal/chaos-game";
import {
  NEAR_SINGULAR_SIGMA,
  pureFoldVariation,
  singularValues3,
} from "../fractal/surface-de";
import { pureSwirlFinal } from "../fractal/swirl-lens";
import type { SurfaceBall } from "../fractal/surface-de";
import type { SurfaceLighting } from "../fractal/surface-lighting";
import type { HybridSchedule, Vec3 } from "../fractal/types";
import {
  deriveSurfaceEligibility,
  MENGER_BALLOON_REFUSAL,
  surfaceDescentRecordCount,
} from "./surface-eligibility";
import type { SurfaceRouteKind } from "./surface-eligibility";

/** The sample count a leg is judged at: `lerpSystem` at k / 32, k = 0..32. */
export const SURFACE_BLOCK_LEG_SAMPLES = 32;

/**
 * One end of a block leg: the keyframe document's morphable system plus the
 * Surface fields `lerpSystem` does not carry. A projection of the app
 * state, field for field.
 */
export interface SurfaceBlockLegEnd extends MorphSystem {
  schedule?: HybridSchedule | null;
  sphereInversion?: SphereInversionAuthored | null;
  balloonEcho: boolean;
  groundPlane: boolean;
  /** Only its presence and its shape (the light count) are read here. */
  lighting?: SurfaceLighting | null;
  /** Absent reads as off. */
  realLight?: boolean;
}

/**
 * The session engine's compiled-program check (rule 4). `of` prices a
 * sample's program on the route `kind` every sample shares; `mismatch`
 * names why two programs cannot share one live session, or returns null.
 */
export interface SurfaceBlockLegProgram<P> {
  of(sample: SurfaceBlockLegEnd, kind: SurfaceRouteKind): P;
  mismatch(live: P, next: P): string | null;
}

export interface SurfaceBlockLegOptions<P> {
  /** The one machine fact routing reads (`SurfaceEligibilityOptions`). */
  computeAvailable: boolean;
  /** The set-admissible path the leg takes ({@link surfaceBlockLegPath}),
   * or null/absent for the classic one. */
  path?: SetAdmissibleEnds | null;
  /** How many steps the path is cut into; defaults to
   * {@link SURFACE_BLOCK_LEG_SAMPLES}. */
  samples?: number;
  program?: SurfaceBlockLegProgram<P>;
}

/** A subject block rule 1 refuses, as the console names it. */
export type SurfaceBlockLegSubject = "sphere-inversion" | "sphairahedron";

/** A field rule 2 holds fixed. */
export type SurfaceBlockLegFixedField =
  "schedule" | "balloon" | "floor" | "lighting" | "realLight" | "carveLevels";

/** Which rule refused a leg, with what a reader needs to act on it. The
 * `reason` beside it is the console's sentence; this is the panel's. */
export type SurfaceBlockLegRule =
  | { code: "subject"; subject: SurfaceBlockLegSubject }
  | { code: "fixed"; field: SurfaceBlockLegFixedField }
  | { code: "flat"; flat: SurfaceBlockLegFlatCrossing[] }
  /** A sample has no Surface route: an end itself, or the path between. */
  | { code: "route"; at: "departure" | "arrival" | "path"; note: string }
  | { code: "kind"; from: SurfaceRouteKind; to: SurfaceRouteKind }
  | { code: "records"; from: number; to: number }
  | { code: "program" };

export type SurfaceBlockLegRefusal = SurfaceBlockLegRule & {
  admitted: false;
  reason: string;
  /** The first refusing sample's k (of n), absent when the endpoints
   * alone refuse (rules 1 and 2) or a map goes flat between samples
   * (rule 3's exact half, which is no sample's verdict). */
  sample?: number;
};

export type SurfaceBlockLegAdmission =
  { admitted: true; kind: SurfaceRouteKind } | SurfaceBlockLegRefusal;

/**
 * Where one map goes flat inside a leg: the factor of its linear part that
 * reaches zero, and the leg parameter it reaches zero at.
 */
export interface SurfaceBlockLegFlatCrossing {
  /** The map's 0-based index in the path's systems, or `"final"`. */
  map: number | "final";
  /** Which factor reaches zero: one of the map's own scale axes (`w` is a
   * 4D map's W scale), the determinant of its 3D post-affine (`post`), its
   * post's W scale (`postW`), or the weight of the one fold (on a lens, or
   * swirl) its descent divides by (`fold`). A scale or post factor at zero
   * makes the map singular: `M = R · diag(scale) · U` with `U` unit
   * triangular (`affine.ts`'s `composeAffine`, `affine4.ts`'s
   * `composeAffine4`), and a 4D post is `W · lift(post)` with `W`'s
   * determinant its scale (`WPostExtension`). */
  part: "x" | "y" | "z" | "w" | "post" | "postW" | "fold";
  /** The leg parameter where it is flat, strictly inside (0, 1). */
  t: number;
}

/** Where the flat-crossing probe reads the path: two interior parameters,
 * so the endpoints' by-reference keyframes and their padding never enter. */
const FLAT_PROBE_A = 0.25;
const FLAT_PROBE_B = 0.75;
/** A zero closer than this to an end is that END's flatness, which the
 * endpoint samples judge (a keyframe the analyzer itself refuses). */
const FLAT_END_MARGIN = 1e-9;

const isActiveMap = (t: MorphSystem["transforms"][number]): boolean =>
  (t.weight ?? 1) > 0;

/** The zero inside (0, 1) of the line through `(A, qa)` and `(B, qb)`, or
 * null: every factor below is a `lerp` of the two ends, so two interior
 * readings fix it exactly. A constant factor never crosses here; one that
 * is zero throughout is flat at every sample, which rule 3 refuses. */
function linearZero(qa: number, qb: number): number | null {
  if (qa === qb) return null;
  const t = FLAT_PROBE_A + ((FLAT_PROBE_B - FLAT_PROBE_A) * qa) / (qa - qb);
  return t > FLAT_END_MARGIN && t < 1 - FLAT_END_MARGIN ? t : null;
}

function det3(m: readonly number[]): number {
  return (
    m[0] * (m[4] * m[8] - m[5] * m[7]) -
    m[1] * (m[3] * m[8] - m[5] * m[6]) +
    m[2] * (m[3] * m[7] - m[4] * m[6])
  );
}

/**
 * The first parameter inside (0, 1) where a post-affine whose nine entries
 * each `lerp` between the probe readings `ma` and `mb` goes flat, or null.
 * The determinant of an entrywise-linear matrix is a cubic in t, so its
 * critical points cut (0, 1) into monotone pieces: a piece holds a zero
 * exactly when its ends differ in sign (or one is zero). A zero that only
 * TOUCHES (identity -> a half turn: det = (1 - 2t)², which never changes
 * sign) sits on a critical point, so each interior critical point is also
 * judged as the analyzer judges a stage, by its smallest singular value
 * against `NEAR_SINGULAR_SIGMA`.
 */
function postZero(ma: readonly number[], mb: readonly number[]): number | null {
  const matrixAt = (t: number): number[] => {
    const s = (t - FLAT_PROBE_A) / (FLAT_PROBE_B - FLAT_PROBE_A);
    return ma.map((v, i) => v + (mb[i] - v) * s);
  };
  const at = (t: number): number => det3(matrixAt(t));
  // The cubic's coefficients from four exact readings (Newton forward
  // differences at h = 1/3, in u = 3t).
  const y0 = at(0);
  const y1 = at(1 / 3);
  const y2 = at(2 / 3);
  const y3 = at(1);
  const d1 = y1 - y0;
  const d2 = y2 - 2 * y1 + y0;
  const d3 = y3 - 3 * y2 + 3 * y1 - y0;
  // p'(u) = d1 + d2 (2u - 1) / 2 + d3 (3u² - 6u + 2) / 6, as a quadratic.
  const qa = d3 / 2;
  const qb = d2 - d3;
  const qc = d1 - d2 / 2 + d3 / 3;
  const cuts: number[] = [0, 1];
  if (qa !== 0) {
    const disc = qb * qb - 4 * qa * qc;
    if (disc >= 0) {
      const r = Math.sqrt(disc);
      for (const u of [(-qb - r) / (2 * qa), (-qb + r) / (2 * qa)]) {
        if (u > 0 && u < 3) cuts.push(u / 3);
      }
    }
  } else if (qb !== 0) {
    const u = -qc / qb;
    if (u > 0 && u < 3) cuts.push(u / 3);
  }
  cuts.sort((p, q) => p - q);
  const zeros: number[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const zero = monotoneZero(at, cuts[i], cuts[i + 1]);
    if (zero !== null) zeros.push(zero);
  }
  for (const c of cuts) {
    if (
      c > 0 &&
      c < 1 &&
      singularValues3(matrixAt(c)).min < NEAR_SINGULAR_SIGMA
    ) {
      zeros.push(c);
    }
  }
  const inside = zeros.filter(
    (t) => t > FLAT_END_MARGIN && t < 1 - FLAT_END_MARGIN,
  );
  return inside.length > 0 ? Math.min(...inside) : null;
}

/** The zero of `f` on `[lo, hi]`, where `f` is monotone, or null when its
 * ends share a sign: bisected to float resolution. */
function monotoneZero(
  f: (t: number) => number,
  start: number,
  end: number,
): number | null {
  let lo = start;
  let hi = end;
  let flo = f(lo);
  const fhi = f(hi);
  if (flo === 0) return lo;
  if (fhi === 0) return hi;
  if (Math.sign(flo) === Math.sign(fhi)) return null;
  for (let k = 0; k < 60; k++) {
    const mid = (lo + hi) / 2;
    const fmid = f(mid);
    if (fmid === 0) return mid;
    if (Math.sign(fmid) === Math.sign(flo)) {
      lo = mid;
      flo = fmid;
    } else {
      hi = mid;
    }
  }
  return (lo + hi) / 2;
}

/** The single fold (or, on a lens, swirl) a map's descent divides by, or
 * null: the analyzers' own carve-outs, `pureFoldVariation` and
 * `pureSwirlFinal`. */
function nonlinearOf(
  t: MorphSystem["transforms"][number],
  map: number | "final",
): { type: string; weight: number } | null {
  return pureFoldVariation(t) ?? (map === "final" ? pureSwirlFinal(t) : null);
}

/** One map's earliest flat crossing between its two probe readings. The
 * factors are the ones the analyzers judge a map flat by
 * (`NEAR_SINGULAR_SIGMA`, `NEAR_ZERO_FOLD_WEIGHT`): the scale axes, the
 * post-affine (which a shape emitter's step skips, so its pose is priced
 * without one) and the weight of the one fold the descent divides by. */
function mapFlatCrossing(
  a: MorphSystem["transforms"][number],
  b: MorphSystem["transforms"][number],
  map: number | "final",
): SurfaceBlockLegFlatCrossing | null {
  const zeros: [SurfaceBlockLegFlatCrossing["part"], number | null][] = [
    ["x", linearZero(a.scale[0], b.scale[0])],
    ["y", linearZero(a.scale[1], b.scale[1])],
    ["z", linearZero(a.scale[2], b.scale[2])],
  ];
  // A non-flat pair's W scale is always emitted (morph.ts's lerpW); a
  // flat pair's lifts as its mean contraction, zero only with all three.
  if (a.w?.scale !== undefined && b.w?.scale !== undefined) {
    zeros.push(["w", linearZero(a.w.scale, b.w.scale)]);
  }
  const emitter = transformHasEmitter(a) && transformHasEmitter(b);
  if (!emitter && a.post !== undefined && b.post !== undefined) {
    zeros.push(["post", postZero(a.post.m, b.post.m)]);
  }
  const postWa = a.w?.post?.scale;
  const postWb = b.w?.post?.scale;
  if (!emitter && postWa !== undefined && postWb !== undefined) {
    zeros.push(["postW", linearZero(postWa, postWb)]);
  }
  // One fold of one type at both readings lerps its weight linearly
  // (morph.ts's lerpVariations); a type change blends two variations
  // between them, which no descent takes and rule 3 refuses.
  const fa = emitter ? null : nonlinearOf(a, map);
  const fb = emitter ? null : nonlinearOf(b, map);
  if (fa !== null && fb !== null && fa.type === fb.type) {
    zeros.push(["fold", linearZero(fa.weight, fb.weight)]);
  }
  let first: SurfaceBlockLegFlatCrossing | null = null;
  for (const [part, t] of zeros) {
    if (t !== null && (first === null || t < first.t)) first = { map, part, t };
  }
  return first;
}

/**
 * Every map that goes FLAT strictly inside the leg from `from` to `to`
 * (the path's own ends: a set path's, else the keyframes), one entry per
 * map at its earliest crossing, base maps in index order and then the
 * final transform. Read off the path `lerpSystem` itself draws, at two
 * interior parameters: each factor is a `lerp` of the ends, so the two
 * readings fix its line, and a post's determinant its cubic, exactly. A map
 * inactive at both ends never draws and is skipped; one active at either
 * end draws strictly inside the leg, where its weight is positive.
 */
export function surfaceBlockLegFlatCrossings(
  from: MorphSystem,
  to: MorphSystem,
): SurfaceBlockLegFlatCrossing[] {
  const a = lerpSystem(from, to, FLAT_PROBE_A);
  const b = lerpSystem(from, to, FLAT_PROBE_B);
  const crossings: SurfaceBlockLegFlatCrossing[] = [];
  a.transforms.forEach((ta, i) => {
    const tb = b.transforms[i];
    if (tb === undefined || !(isActiveMap(ta) || isActiveMap(tb))) return;
    const crossing = mapFlatCrossing(ta, tb, i);
    if (crossing !== null) crossings.push(crossing);
  });
  const fa = a.finalTransform ?? null;
  const fb = b.finalTransform ?? null;
  if (fa !== null && fb !== null) {
    const crossing = mapFlatCrossing(fa, fb, "final");
    if (crossing !== null) crossings.push(crossing);
  }
  return crossings;
}

/** The console's account of `crossings`: which map, which factor, where. */
function flatCrossingReason(
  crossings: readonly SurfaceBlockLegFlatCrossing[],
): string {
  const parts = crossings.map((c) => {
    const owner =
      c.map === "final" ? "the final transform" : `map ${c.map + 1}`;
    const factor =
      c.part === "post"
        ? "post-affine"
        : c.part === "postW"
          ? "post's W scale"
          : c.part === "fold"
            ? "fold weight"
            : `${c.part.toUpperCase()} scale`;
    return `${owner}'s ${factor} at t = ${c.t.toFixed(2)}`;
  });
  return `a map goes flat inside the leg (${parts.join("; ")})`;
}

/**
 * The system a leg draws at `t`: the keyframes themselves at and past the
 * ends (by reference), and between them `lerpSystem` along the path's ends,
 * which are the keyframes' own on the classic path. The block player and
 * the admission both sample through this, so the path admitted is the path
 * drawn.
 */
export function surfaceBlockLegSystem(
  from: MorphSystem,
  to: MorphSystem,
  path: SetAdmissibleEnds | null,
  t: number,
): MorphSystem {
  if (t <= 0) return from;
  if (t >= 1) return to;
  return lerpSystem(path?.from ?? from, path?.to ?? to, t);
}

/**
 * The end a set-path leg ENTERS its session on when the live session's
 * program cannot draw the path but the path's own program can: a fold
 * appearing at its neutral lengths changes the descent's program (the
 * compute kernel's source, the WebGL tracers' fold defines), and no
 * in-place retarget relinks one. It is the departure with the path's
 * departure system, so it draws exactly the departure's SET, by the
 * program every between-sample shares. Taken as a leg's `from`,
 * {@link surfaceBlockLegSystem} and {@link surfaceBlockLegSamples} give
 * the entered leg: this system at the start and the same path between.
 */
export function surfaceBlockLegEntryEnd<E extends MorphSystem>(
  from: E,
  path: SetAdmissibleEnds,
): E {
  return {
    ...from,
    transforms: path.from.transforms,
    finalTransform: path.from.finalTransform,
  };
}

/**
 * The leg's samples: `from` and `to` themselves at k = 0 and k = n, and in
 * between {@link surfaceBlockLegSystem}'s fresh system at k / n carrying
 * the departure's fixed fields (rule 2 makes them the arrival's too).
 */
export function surfaceBlockLegSamples(
  from: SurfaceBlockLegEnd,
  to: SurfaceBlockLegEnd,
  n: number = SURFACE_BLOCK_LEG_SAMPLES,
  path: SetAdmissibleEnds | null = null,
): SurfaceBlockLegEnd[] {
  const steps = Math.max(1, Math.floor(n));
  const samples: SurfaceBlockLegEnd[] = [];
  for (let k = 0; k <= steps; k++) {
    if (k === 0) samples.push(from);
    else if (k === steps) samples.push(to);
    else {
      samples.push({
        ...fixedFieldsOf(from),
        ...surfaceBlockLegSystem(from, to, path, k / steps),
      });
    }
  }
  return samples;
}

/**
 * The SET-ADMISSIBLE path a leg takes, or null for the classic one: the
 * owner's accepted look for a Surface leg, `morph.ts`'s
 * `setAdmissibleEnds`. Only the union routes take it. An IFS surface is
 * the union of its maps' images, so a map duplicated from another adds
 * nothing to it, and a fold at its neutral lengths moves no point of it:
 * the path's ends draw exactly the keyframes' sets, and an arriving map
 * grows out of its nearest departing one where the classic path pops it in
 * whole. An escape-time chain composes its maps rather than uniting them,
 * and a bulb has none, so their legs stay classic. `bounds` prices the
 * neutral fold walls from the ends' estimators; it is called only when a
 * fold needs one, and a null there keeps the classic path.
 */
export function surfaceBlockLegPath(
  from: SurfaceBlockLegEnd,
  to: SurfaceBlockLegEnd,
  computeAvailable: boolean,
  bounds: () => SetPathBounds | null,
): SetAdmissibleEnds | null {
  const kind = surfaceBlockLegKindOf(from, computeAvailable);
  if (kind !== "ifs" && kind !== "ifs4") return null;
  if (surfaceBlockLegKindOf(to, computeAvailable) !== kind) return null;
  return setAdmissibleEnds(from, to, bounds);
}

/** How the session door routes one sample, or why it cannot. The balloon
 * over a Menger carve is the one refusal here the document gate leaves to
 * the door itself (main.ts's carve entry), so it is restated from its
 * wording's owner: such a keyframe never enters Surface. */
function routeSample(
  sample: SurfaceBlockLegEnd,
  computeAvailable: boolean,
): ReturnType<typeof deriveSurfaceEligibility> {
  if (sample.mengerTwist && sample.balloonEcho) {
    return { status: "ineligible", note: MENGER_BALLOON_REFUSAL, kind: null };
  }
  return deriveSurfaceEligibility(
    sample.transforms,
    sample.finalTransform,
    sample.symmetry,
    { computeAvailable },
    sample.schedule ?? null,
    sample.shapeTrap ?? null,
    sample.tiling ?? null,
    sample.condensationDepthBand ?? undefined,
    null,
    sample.chainTwist ?? null,
    sample.mengerTwist ?? null,
    null,
  );
}

/** The route kind `end` enters on, or null when it has none: the session
 * a block entered on `end` would run. */
export function surfaceBlockLegKindOf(
  end: SurfaceBlockLegEnd,
  computeAvailable: boolean,
): SurfaceRouteKind | null {
  const route = routeSample(end, computeAvailable);
  return route.status === "ineligible" ? null : route.kind;
}

/** Whether the leg from `from` to `to` can be drawn in place, or the first
 * reason it cannot (module doc). */
export function admitSurfaceBlockLeg<P>(
  from: SurfaceBlockLegEnd,
  to: SurfaceBlockLegEnd,
  options: SurfaceBlockLegOptions<P>,
): SurfaceBlockLegAdmission {
  const subject = subjectBlockOf(from) ?? subjectBlockOf(to);
  if (subject !== null) {
    return {
      admitted: false,
      code: "subject",
      subject,
      reason: `a ${subject} block bakes its construction when the session is created`,
    };
  }
  const fixed = fixedFieldChange(from, to);
  if (fixed !== null) {
    return {
      admitted: false,
      code: "fixed",
      field: fixed.field,
      reason: fixed.reason,
    };
  }

  const path = options.path ?? null;
  const samples = surfaceBlockLegSamples(from, to, options.samples, path);
  let kind: SurfaceRouteKind | null = null;
  let records: number | null = null;
  for (const [k, sample] of samples.entries()) {
    const route = routeSample(sample, options.computeAvailable);
    if (route.status === "ineligible" || route.kind === null) {
      const note = route.note ?? "no estimator routes it";
      const at =
        k === 0 ? "departure" : k === samples.length - 1 ? "arrival" : "path";
      return {
        admitted: false,
        code: "route",
        at,
        note,
        reason:
          at === "departure"
            ? `the departing keyframe has no Surface route (${note})`
            : at === "arrival"
              ? `the arriving keyframe has no Surface route (${note})`
              : `the path leaves Surface (${note})`,
        sample: k,
      };
    }
    const count = sample.mengerTwist
      ? 0
      : surfaceDescentRecordCount(
          sample.transforms,
          sample.symmetry,
          sample.schedule ?? null,
        );
    if (kind === null) {
      kind = route.kind;
      // Rule 3's exact half (module doc), on the path the samples below
      // read: a descent refuses a flat map wherever it falls, not only
      // where a sample happens to land on it.
      if (kind === "ifs" || kind === "ifs4") {
        const flat = surfaceBlockLegFlatCrossings(
          path?.from ?? from,
          path?.to ?? to,
        );
        if (flat.length > 0) {
          return {
            admitted: false,
            code: "flat",
            flat,
            reason: flatCrossingReason(flat),
          };
        }
      }
    } else if (route.kind !== kind) {
      return {
        admitted: false,
        code: "kind",
        from: kind,
        to: route.kind,
        reason: `the route kind changes (${kind} to ${route.kind})`,
        sample: k,
      };
    }
    // On the set path the keyframes' own counts may differ from the
    // path's: a duplicate map adds a record and nothing to the set. So
    // only the samples between them must agree.
    const between = k > 0 && k < samples.length - 1;
    if (path !== null && !between) continue;
    if (records === null) {
      records = count;
    } else if (count !== records) {
      return {
        admitted: false,
        code: "records",
        from: records,
        to: count,
        reason: `the descent record count changes (${String(records)} to ${String(count)})`,
        sample: k,
      };
    }
  }
  if (kind === null) {
    // Unreachable: there are always at least two samples, and the first
    // either refused or set the kind.
    return {
      admitted: false,
      code: "route",
      at: "departure",
      note: "the leg has no samples",
      reason: "the leg has no samples",
    };
  }

  const program = options.program;
  if (program !== undefined) {
    const live = program.of(samples[0], kind);
    for (let k = 1; k < samples.length; k++) {
      const why = program.mismatch(live, program.of(samples[k], kind));
      if (why !== null) {
        return { admitted: false, code: "program", reason: why, sample: k };
      }
    }
  }
  return { admitted: true, kind };
}

/**
 * The centre an admitted leg places its floor, balloon and focus about at
 * `t`: the endpoint balls' centres, lerped. A frame's DE build certifies
 * its enclosure about this centre (`SurfaceDEBuildOptions.enclosureCenter`)
 * before {@link surfaceLegPlacementBall} reads it. The endpoint centres
 * come back by reference.
 */
export function surfaceLegPlacementCenter(
  from: SurfaceBall,
  to: SurfaceBall,
  t: number,
): Vec3 {
  if (t <= 0) return from.center;
  if (t >= 1) return to.center;
  return [
    from.center[0] + (to.center[0] - from.center[0]) * t,
    from.center[1] + (to.center[1] - from.center[1]) * t,
    from.center[2] + (to.center[2] - from.center[2]) * t,
  ];
}

/**
 * The ball an admitted leg places a Surface session's floor, balloon or
 * focus under at `t`, between the departure's ball `from` and the
 * arrival's `to`. The centre lerps ({@link surfaceLegPlacementCenter}). The
 * radius lerps too, then grows just enough to enclose `frame`, a ball the
 * frame's own DE certified: `balloonEnclosure` of a frame built with its
 * `enclosureCenter` at this centre, or a kind's origin-centred ball. A
 * frame ball centred elsewhere still encloses, by the triangle inequality,
 * only more loosely. So VALIDITY is the frame's own, and the GLIDE is the
 * endpoints': a frame that fits inside the lerped ball changes nothing.
 * Placing each frame's own bound instead jumps wherever adjacent frames'
 * bounds choose differently; `scripts/surface-morph-path.harness.ts`
 * measures both. Endpoints come back by reference (`lerpSystem`'s contract).
 */
export function surfaceLegPlacementBall(
  from: SurfaceBall,
  to: SurfaceBall,
  frame: SurfaceBall,
  t: number,
): SurfaceBall {
  if (t <= 0) return from;
  if (t >= 1) return to;
  const center = surfaceLegPlacementCenter(from, to, t);
  const need =
    Math.hypot(
      frame.center[0] - center[0],
      frame.center[1] - center[1],
      frame.center[2] - center[2],
    ) + frame.radius;
  return {
    center,
    radius: Math.max(from.radius + (to.radius - from.radius) * t, need),
  };
}

/** The baked subject block `end` carries, by its user-facing name, or
 * null. The Menger carve is not one (module doc, rule 1). */
function subjectBlockOf(
  end: SurfaceBlockLegEnd,
): SurfaceBlockLegSubject | null {
  if (end.sphereInversion) return "sphere-inversion";
  if (end.sphairahedron) return "sphairahedron";
  return null;
}

/** The fields rule 2 holds fixed, as one end carries them. */
function fixedFieldsOf(
  end: SurfaceBlockLegEnd,
): Omit<SurfaceBlockLegEnd, keyof MorphSystem> {
  return {
    schedule: end.schedule ?? null,
    balloonEcho: end.balloonEcho,
    groundPlane: end.groundPlane,
    lighting: end.lighting ?? null,
    realLight: end.realLight ?? false,
  };
}

/** Why rule 2 refuses the pair, or null. */
function fixedFieldChange(
  from: SurfaceBlockLegEnd,
  to: SurfaceBlockLegEnd,
): { field: SurfaceBlockLegFixedField; reason: string } | null {
  const carved = !!from.mengerTwist && !!to.mengerTwist;
  if (
    !carved &&
    canonicalJson(from.schedule ?? null) !== canonicalJson(to.schedule ?? null)
  ) {
    return {
      field: "schedule",
      reason: "the hybrid schedule differs between the keyframes",
    };
  }
  if (from.balloonEcho !== to.balloonEcho) {
    return {
      field: "balloon",
      reason: "the balloon is on at one keyframe only",
    };
  }
  if (from.groundPlane !== to.groundPlane) {
    return { field: "floor", reason: "the floor is on at one keyframe only" };
  }
  const rig = (end: SurfaceBlockLegEnd): number | null =>
    end.lighting ? end.lighting.lights.length : null;
  if (rig(from) !== rig(to)) {
    return {
      field: "lighting",
      reason: "the lighting rig differs in shape between the keyframes",
    };
  }
  if ((from.realLight ?? false) !== (to.realLight ?? false)) {
    return {
      field: "realLight",
      reason: "real light is on at one keyframe only",
    };
  }
  if (from.mengerTwist && to.mengerTwist) {
    const a = carveLevels(from.mengerTwist);
    const b = carveLevels(to.mengerTwist);
    if (a !== null && b !== null && a !== b) {
      return {
        field: "carveLevels",
        reason: `the Menger carve's levels differ (${String(a)} to ${String(b)})`,
      };
    }
  }
  return null;
}

/** The levels a carve block resolves to, or null for one the resolver
 * refuses, which its keyframe's own route answers for. */
function carveLevels(block: MengerTwistAuthored): number | null {
  const resolution = resolveMengerTwist(block);
  return resolution.ok ? resolution.construction.levels : null;
}

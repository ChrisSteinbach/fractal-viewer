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
 *   1. NO SUBJECT BLOCK is on either side. Sphere inversion, finite solids,
 *      the Menger carve and the sphairahedron bake their construction when
 *      the session is created, and neither engine swaps one in place. What
 *      is left routes to exactly the swap kinds: ifs, ifs4, escape,
 *      escape4 and bulb.
 *   2. The Surface fields `lerpSystem` does NOT carry are EQUAL at both
 *      ends: the hybrid schedule, the chain twist, the balloon, the floor
 *      and the lighting rig's shape. Each one either compiles into the
 *      program or decides the route, and a leg has no midpoint to give it
 *      (the look morph blends a same-shape rig's numbers and nothing else).
 *      The fields `lerpSystem` does carry — the shape trap, the tiling, the
 *      condensation band — need no such rule: a same-shape trap's pose
 *      glides, and a discrete change pops to the target at the first
 *      intermediate sample, where rules 3 and 4 judge it.
 *   3. EVERY SAMPLE is Surface-eligible on ONE route kind with ONE descent
 *      record count. The count is what catches `lerpSystem`'s weight-0 pop:
 *      the side with fewer maps is padded with surplus maps at weight 0,
 *      which turn active at the first intermediate sample (or stop being
 *      active at the arrival), a whole map's image appearing or vanishing
 *      between two frames. On a set path only the samples BETWEEN the
 *      endpoints must share it: there the changed map is a duplicate at one
 *      end, which adds a record and nothing to the set, and the engines'
 *      swaps take a map-count change (compute reallocates its map storage;
 *      WebGL's count is a uniform).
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

import type { FiniteSolidAuthored } from "../fractal/finite-solid";
import type { MengerTwistAuthored } from "../fractal/menger-twist";
import { canonicalJson, lerpSystem, setAdmissibleEnds } from "../fractal/morph";
import type {
  MorphSystem,
  SetAdmissibleEnds,
  SetPathBounds,
} from "../fractal/morph";
import type { SphereInversionAuthored } from "../fractal/sphere-inversion";
import type { SurfaceBall } from "../fractal/surface-de";
import type { SurfaceLighting } from "../fractal/surface-lighting";
import type { TwistAuthored } from "../fractal/twist";
import type { HybridSchedule, Vec3 } from "../fractal/types";
import {
  deriveSurfaceEligibility,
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
  chainTwist?: TwistAuthored | null;
  sphereInversion?: SphereInversionAuthored | null;
  finiteSolid?: FiniteSolidAuthored | null;
  mengerTwist?: MengerTwistAuthored | null;
  balloonEcho: boolean;
  groundPlane: boolean;
  /** Only its presence and its shape (the light count) are read here. */
  lighting?: SurfaceLighting | null;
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

export type SurfaceBlockLegAdmission =
  | { admitted: true; kind: SurfaceRouteKind }
  | {
      admitted: false;
      reason: string;
      /** The first refusing sample's k (of n), absent when the endpoints
       * alone refuse (rules 1 and 2). */
      sample?: number;
    };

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
  const kind = routeKindOf(from, computeAvailable);
  if (kind !== "ifs" && kind !== "ifs4") return null;
  if (routeKindOf(to, computeAvailable) !== kind) return null;
  return setAdmissibleEnds(from, to, bounds);
}

/** How the session door routes one sample, or why it cannot. */
function routeSample(
  sample: SurfaceBlockLegEnd,
  computeAvailable: boolean,
): ReturnType<typeof deriveSurfaceEligibility> {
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
    null,
    sample.chainTwist ?? null,
    null,
    null,
  );
}

/** The route kind `end` enters on, or null when it has none. */
function routeKindOf(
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
      reason: `a ${subject} block bakes its construction when the session is created`,
    };
  }
  const fixed = fixedFieldChange(from, to);
  if (fixed !== null) return { admitted: false, reason: fixed };

  const path = options.path ?? null;
  const samples = surfaceBlockLegSamples(from, to, options.samples, path);
  let kind: SurfaceRouteKind | null = null;
  let records: number | null = null;
  for (const [k, sample] of samples.entries()) {
    const route = routeSample(sample, options.computeAvailable);
    if (route.status === "ineligible" || route.kind === null) {
      const note = route.note ?? "no estimator routes it";
      return {
        admitted: false,
        reason:
          k === 0
            ? `the departing keyframe has no Surface route (${note})`
            : k === samples.length - 1
              ? `the arriving keyframe has no Surface route (${note})`
              : `the path leaves Surface (${note})`,
        sample: k,
      };
    }
    const count = surfaceDescentRecordCount(
      sample.transforms,
      sample.symmetry,
      sample.schedule ?? null,
    );
    if (kind === null) {
      kind = route.kind;
    } else if (route.kind !== kind) {
      return {
        admitted: false,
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
        reason: `the descent record count changes (${String(records)} to ${String(count)})`,
        sample: k,
      };
    }
  }
  if (kind === null) {
    // Unreachable: there are always at least two samples, and the first
    // either refused or set the kind.
    return { admitted: false, reason: "the leg has no samples" };
  }

  const program = options.program;
  if (program !== undefined) {
    const live = program.of(samples[0], kind);
    for (let k = 1; k < samples.length; k++) {
      const why = program.mismatch(live, program.of(samples[k], kind));
      if (why !== null) return { admitted: false, reason: why, sample: k };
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

/** The subject block `end` carries, by its user-facing name, or null. */
function subjectBlockOf(end: SurfaceBlockLegEnd): string | null {
  if (end.sphereInversion) return "sphere-inversion";
  if (end.finiteSolid) return "finite solid";
  if (end.mengerTwist) return "Menger carve";
  if (end.sphairahedron) return "sphairahedron";
  return null;
}

/** The fields rule 2 holds fixed, as one end carries them. */
function fixedFieldsOf(
  end: SurfaceBlockLegEnd,
): Omit<SurfaceBlockLegEnd, keyof MorphSystem> {
  return {
    schedule: end.schedule ?? null,
    chainTwist: end.chainTwist ?? null,
    balloonEcho: end.balloonEcho,
    groundPlane: end.groundPlane,
    lighting: end.lighting ?? null,
  };
}

/** Why rule 2 refuses the pair, or null. */
function fixedFieldChange(
  from: SurfaceBlockLegEnd,
  to: SurfaceBlockLegEnd,
): string | null {
  if (
    canonicalJson(from.schedule ?? null) !== canonicalJson(to.schedule ?? null)
  ) {
    return "the hybrid schedule differs between the keyframes";
  }
  if (
    canonicalJson(from.chainTwist ?? null) !==
    canonicalJson(to.chainTwist ?? null)
  ) {
    return "the chain twist differs between the keyframes";
  }
  if (from.balloonEcho !== to.balloonEcho) {
    return "the balloon is on at one keyframe only";
  }
  if (from.groundPlane !== to.groundPlane) {
    return "the floor is on at one keyframe only";
  }
  const rig = (end: SurfaceBlockLegEnd): number | null =>
    end.lighting ? end.lighting.lights.length : null;
  if (rig(from) !== rig(to)) {
    return "the lighting rig differs in shape between the keyframes";
  }
  return null;
}

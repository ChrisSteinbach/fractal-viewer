/**
 * CONTINUOUS-MOTION SURFACE LEG VERDICT: what an inside Surface leg of a
 * timeline block does when it plays, decided by ONE launch admission for
 * the block player (`surface-motion-block.ts`) and the Timeline panel alike,
 * so the panel cannot promise a morph the player then refuses.
 *
 * {@link surfaceLegLaunch} is the player's launch admission over two
 * documents: no tiling (the lattice camera is session-entry choreography),
 * one shape trap (the forward kernels bake it at create),
 * `surface-block-leg.ts`'s rules on the leg's path (the set path where it
 * applies), a session that swaps in place on the path's route kind, both
 * end frames built (an estimator refusal re-enters), one
 * material wire's gates, and on a set path the engine's program check: a
 * change ENTERS the path's program, except that a fold appearing on WebGL
 * dips instead (WebGL's fold tracer is too slow at the path's neutral
 * walls). A leg into real light ENTERS too when WebGL draws its departure:
 * only WebGPU has that light. A refused leg DIPS THROUGH THE BACKDROP
 * (`leg-dip.ts`). What only a
 * live session knows is INJECTED: the player passes its session, its
 * installed material wire and its engine's own check; the panel passes the
 * same three made from the departure keyframe's own frame.
 *
 * {@link surfaceLegForecast} is the panel's whole answer: the launch, then
 * what the player meets after it, judged by each engine's own program
 * comparison ({@link surfaceLegProgramMismatch}: the compute session's plan
 * shape, the tracers' system wants). A leg whose first frame already needs
 * another program re-enters on its arrival without morphing (`jumps`); one
 * whose arrival alone does morphs and then re-renders there (`lands`). The
 * departure keyframe's program is the live session's in steady state: an
 * in-place leg keeps the program to its landing, which therefore has the
 * landing keyframe's program, and every other outcome re-enters the
 * session on its arrival, which the next leg departs from.
 *
 * {@link surfaceLegForecastCopy} is the forecast in the panel's words,
 * within the panel's note budget (`ui-copy-budget.test.ts`): what happens,
 * and for a refusal the change that lets the leg morph in place.
 */

import { canonicalJson } from "../remix/morph-blocks";
import type { MorphSystem } from "../remix/morph";
import type { SetAdmissibleEnds } from "../remix/morph-set-path";
import type { SurfaceMaterialSlots } from "../distance/surface-material-wire";
import {
  admitSurfaceBlockLeg,
  surfaceBlockLegEntryEnd,
  surfaceBlockLegKindOf,
  surfaceBlockLegPath,
  surfaceBlockLegSystem,
} from "./surface-block-leg";
import type {
  SurfaceBlockLegEnd,
  SurfaceBlockLegFlatCrossing,
  SurfaceBlockLegRule,
} from "./surface-block-leg";
import {
  buildSurfaceBlockFrame,
  surfaceBlockComputeSystem,
  surfaceBlockMaterialGates,
  surfaceBlockOriginBound,
  surfaceBlockSessionOf,
} from "./surface-block-frame";
import type {
  SurfaceBlockFrame,
  SurfaceBlockKind,
  SurfaceBlockSession,
} from "./surface-block-frame";
import {
  surfaceComputeSessionPlan,
  surfaceComputeSessionShape,
  surfaceComputeSessionShapeMismatch,
} from "../surface/surface-compute-plan";
import type { SurfaceComputeSessionSettings } from "../surface/surface-compute-plan";
import { surfaceComputePreferred } from "./surface-eligibility-engine";
import type { SurfaceRouteKind } from "./surface-eligibility-types";
import {
  escapeSystemWantPost,
  surfaceSystemProgramMismatch,
  surfaceSystemWants,
} from "../surface/surface-system-program";
import {
  surface4SystemProgramMismatch,
  surface4SystemWants,
} from "../surface/surface-system-program-4d";
import { morphSystemOf } from "./state-composition";
import type { AppState } from "./state-model";

/** The document fields a leg reads. */
export type SurfaceLegDocument = Pick<
  AppState,
  | "transforms"
  | "finalTransform"
  | "symmetry"
  | "shapeTrap"
  | "condensationDepthBand"
  | "tiling"
  | "sphairahedron"
  | "schedule"
  | "chainTwist"
  | "sphereInversion"
  | "mengerTwist"
  | "balloonEcho"
  | "groundPlane"
  | "surface"
>;

/** A document's leg end: its morphable system plus the fields the
 * admission holds fixed or refuses (`surface-block-leg.ts`). */
export function surfaceLegEndOf(s: SurfaceLegDocument): SurfaceBlockLegEnd {
  return {
    ...morphSystemOf(s),
    schedule: s.schedule ?? null,
    sphereInversion: s.sphereInversion ?? null,
    balloonEcho: s.balloonEcho,
    groundPlane: s.groundPlane,
    lighting: s.surface.lighting ?? null,
  };
}

/** Why a frame cannot serve a leg. */
export type SurfaceLegFrameRefusal = { code: "estimator"; detail: string };

export type SurfaceLegFrameResult = SurfaceBlockFrame | SurfaceLegFrameRefusal;

/** Whether `frame` was built rather than refused. */
export function isSurfaceLegFrame(
  frame: SurfaceLegFrameResult,
): frame is SurfaceBlockFrame {
  return "built" in frame;
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** A keyframe’s frame on this session, or why the leg cannot use it. */
export function surfaceLegEndFrame(
  session: SurfaceBlockSession,
  system: MorphSystem,
): SurfaceLegFrameResult {
  let frame: SurfaceBlockFrame;
  try {
    frame = buildSurfaceBlockFrame(session, system);
  } catch (error) {
    return { code: "estimator", detail: errorText(error) };
  }
  return frame;
}

/** A between-sample's frame on `session`'s own wire, as the player's swap
 * builds it but for the leg's placement centre and palette blend, which no
 * program reads. */
export function surfaceLegBetweenFrame(
  session: SurfaceBlockSession,
  system: MorphSystem,
): SurfaceLegFrameResult {
  try {
    return buildSurfaceBlockFrame(session, system);
  } catch (error) {
    return { code: "estimator", detail: errorText(error) };
  }
}

/**
 * The frames a caller builds, by role, session and system, so an
 * unchanged keyframe is built once: the player's next departure is its
 * last arrival, and the panel re-forecasts every leg on each edit.
 * Least-recently-used past `capacity`.
 */
export class SurfaceLegFrames {
  private readonly cache = new Map<string, SurfaceLegFrameResult>();

  constructor(private readonly capacity: number) {}

  /** {@link surfaceLegEndFrame}, memoized. */
  end(
    session: SurfaceBlockSession,
    system: MorphSystem,
  ): SurfaceLegFrameResult {
    const keyed = session;
    return this.memo("end", keyed, system, () =>
      surfaceLegEndFrame(session, system),
    );
  }

  /** {@link surfaceLegBetweenFrame}, memoized. */
  between(
    session: SurfaceBlockSession,
    system: MorphSystem,
  ): SurfaceLegFrameResult {
    return this.memo("between", session, system, () =>
      surfaceLegBetweenFrame(session, system),
    );
  }

  private memo(
    role: "end" | "between",
    session: SurfaceBlockSession,
    system: MorphSystem,
    build: () => SurfaceLegFrameResult,
  ): SurfaceLegFrameResult {
    const key = canonicalJson({ role, session, system });
    const hit = this.cache.get(key);
    if (hit !== undefined) {
      // Re-insert: the map's order is its recency.
      this.cache.delete(key);
      this.cache.set(key, hit);
      return hit;
    }
    const frame = build();
    this.cache.set(key, frame);
    if (this.cache.size > this.capacity) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }
    return frame;
  }
}

/** Why a leg plays classically: one of the admission's rules, or one of
 * the launch's own. `reason` is the console's sentence. */
export type SurfaceLegRefusal = { reason: string } & (
  | SurfaceBlockLegRule
  | { code: "tiling" }
  | { code: "trap" }
  /** The session cannot swap its system in place. */
  | { code: "session" }
  | { code: "sessionKind"; from: SurfaceBlockKind; to: SurfaceRouteKind }
  | {
      code: "estimator";
      at: "departure" | "arrival" | "path";
      detail: string;
    }
  | { code: "materials"; from: string; to: string }
  /** A set path's program change on WebGL, which no session enters on. */
  | { code: "webglEntry"; program: string }
);

/** An engine's word on a set path's between-samples against the live
 * program: nothing, an estimator refusal, or a program change. */
export type SurfaceLegPathProgram =
  { estimator: string } | { program: string } | null;

export interface SurfaceLegLaunchOptions {
  computeAvailable: boolean;
  /** The engine that draws the departure, whose frame is given. */
  engine(
    session: SurfaceBlockSession,
    frame: SurfaceBlockFrame,
  ): SurfaceLegEngine;
  /** The session the leg morphs, or null when it cannot swap in place:
   * the live one for the player, the departure's own for the panel. */
  session: SurfaceBlockSession | null;
  /** A keyframe's frame on `session` ({@link surfaceLegEndFrame}), asked
   * at most once per end. */
  endFrame(
    session: SurfaceBlockSession,
    end: "departure" | "arrival",
  ): SurfaceLegFrameResult;
  /** The material wire the live session holds, the departure built. */
  liveMaterials(departure: SurfaceBlockFrame): SurfaceMaterialSlots | null;
  /** The engine's check of a set path's between-samples, which share one
   * map structure, so one frame answers for them all. */
  pathProgram(
    session: SurfaceBlockSession,
    departure: SurfaceBlockFrame,
    path: SetAdmissibleEnds,
  ): SurfaceLegPathProgram;
}

export type SurfaceLegLaunch =
  | {
      admitted: true;
      session: SurfaceBlockSession;
      path: SetAdmissibleEnds | null;
      /** The program change a leg ENTERS on, a set path's or real light's,
       * or null when it morphs on the live program. WebGL enters on any but a
       * fold that appears. */
      enter: string | null;
      departure: SurfaceBlockFrame;
      arrival: SurfaceBlockFrame;
    }
  | { admitted: false; refusal: SurfaceLegRefusal };

function frameRefusal(
  at: "departure" | "arrival",
  frame: SurfaceLegFrameRefusal,
): SurfaceLegRefusal {
  return {
    code: "estimator",
    at,
    detail: frame.detail,
    reason: `a keyframe's estimator refused it (${frame.detail})`,
  };
}

/** Whether the set path gives a fold to a departing map or final lens that
 * has none (`morph-set-path.ts`'s `setAdmissibleEnds`). A duplicated map brings its
 * source's own. */
function pathFoldsTheDeparture(
  from: MorphSystem,
  path: SetAdmissibleEnds,
): boolean {
  return (
    path.from.transforms.some(
      (t, i) =>
        t.variations !== from.transforms[path.fromSource[i]]?.variations,
    ) ||
    path.from.finalTransform?.variations !== from.finalTransform?.variations
  );
}

/** Whether the leg from `from` to `to` launches in place, or why it plays
 * classically (module doc). */
export function surfaceLegLaunch(
  from: SurfaceLegDocument,
  to: SurfaceLegDocument,
  options: SurfaceLegLaunchOptions,
): SurfaceLegLaunch {
  const refuse = (refusal: SurfaceLegRefusal): SurfaceLegLaunch => ({
    admitted: false,
    refusal,
  });
  if (from.tiling || to.tiling) {
    return refuse({ code: "tiling", reason: "a keyframe tiles space" });
  }
  if (
    canonicalJson(from.shapeTrap ?? null) !==
    canonicalJson(to.shapeTrap ?? null)
  ) {
    return refuse({
      code: "trap",
      reason: "the shape trap differs between the keyframes",
    });
  }
  const { computeAvailable, session } = options;
  const fromEnd = surfaceLegEndOf(from);
  const toEnd = surfaceLegEndOf(to);
  let departure: SurfaceLegFrameResult | undefined;
  let arrival: SurfaceLegFrameResult | undefined;
  const departureOn = (s: SurfaceBlockSession) =>
    (departure ??= options.endFrame(s, "departure"));
  const arrivalOn = (s: SurfaceBlockSession) =>
    (arrival ??= options.endFrame(s, "arrival"));
  // A leg that adds or retires a map, or folds at one end only, draws the
  // set-admissible path, its neutral walls priced from the two end
  // frames' attractor bounds when it needs them.
  const path = surfaceBlockLegPath(fromEnd, toEnd, computeAvailable, () => {
    if (session === null) return null;
    const a = departureOn(session);
    const b = arrivalOn(session);
    if (!isSurfaceLegFrame(a) || !isSurfaceLegFrame(b)) return null;
    return {
      from: surfaceBlockOriginBound(a.built),
      to: surfaceBlockOriginBound(b.built),
    };
  });
  const admission = admitSurfaceBlockLeg(fromEnd, toEnd, {
    computeAvailable,
    path,
  });
  if (!admission.admitted) {
    const { admitted: _admitted, sample: _sample, ...rule } = admission;
    return refuse(rule);
  }
  if (session === null) {
    return refuse({
      code: "session",
      reason: "the live session cannot swap its system in place",
    });
  }
  if (admission.kind !== session.kind) {
    return refuse({
      code: "sessionKind",
      from: session.kind,
      to: admission.kind,
      reason: `the route kind changes (${session.kind} to ${admission.kind})`,
    });
  }
  const departed = departureOn(session);
  if (!isSurfaceLegFrame(departed)) {
    return refuse(frameRefusal("departure", departed));
  }
  const arrived = arrivalOn(session);
  if (!isSurfaceLegFrame(arrived)) {
    return refuse(frameRefusal("arrival", arrived));
  }
  const live = surfaceBlockMaterialGates(options.liveMaterials(departed));
  const next = surfaceBlockMaterialGates(arrived.materials);
  if (live !== next) {
    return refuse({
      code: "materials",
      from: live,
      to: next,
      reason: `the material gates change (${live} to ${next})`,
    });
  }
  let enter: string | null = null;
  if (path !== null) {
    const program = options.pathProgram(session, departed, path);
    if (program !== null && "estimator" in program) {
      return refuse({
        code: "estimator",
        at: "path",
        detail: program.estimator,
        reason: `the estimator refused the set path (${program.estimator})`,
      });
    }
    if (program !== null) {
      // The entered session traces the path's own program, which is the
      // fold's: on compute when it is available. The WebGL fold tracer
      // draws the neutral end's walls far too slowly to enter on: one
      // settle 51.5 s against the folded arrival's 2.5 s, past the
      // export's capture ceiling (docs/modules/app-surface.md). So a fold
      // appearing mid-morph needs WebGPU, an accepted limit. A map that only
      // starts to fade has no such wall, and WebGL enters on it.
      if (!computeAvailable && pathFoldsTheDeparture(fromEnd, path)) {
        return refuse({
          code: "webglEntry",
          program: program.program,
          reason: `${program.program}, and the WebGL fold tracer is too slow at the path's neutral walls to enter on`,
        });
      }
      enter = program.program;
    }
  }
  if (
    computeAvailable &&
    to.surface.realLight !== undefined &&
    options.engine(session, departed) === "webgl"
  )
    enter ??= "real light needs WebGPU";
  return {
    admitted: true,
    session,
    path,
    enter,
    departure: departed,
    arrival: arrived,
  };
}

/** Which engine draws a session. */
export type SurfaceLegEngine = "compute" | "webgl";

/** The device limit a compute plan reads: the WebGPU default every
 * adapter grants. Both shapes compared are planned under it, so only the
 * systems differ (the morph-path sheet plans under the same). */
const PLAN_LIMITS = { maxComputeWorkgroupStorageSize: 16384 };

/** Session settings for an in-place Surface swap, with diagnostics off. */
export function surfaceLegComputeSettings(
  doc: Pick<SurfaceLegDocument, "surface">,
): SurfaceComputeSessionSettings {
  return {
    shadeDeWidth: undefined,
    lighting: doc.surface.lighting !== undefined,
    opticsBackend: undefined,
    transportMaxPaths: undefined,
    sphereInversionTransportChunkPaths: undefined,
    sphereInversionExactNormal: false,
    transportLogOff: false,
  };
}

/**
 * Why `engine`'s program for `live` cannot draw `next` in place, or null:
 * each engine's own comparison, made between two frames no session holds.
 * Compute plans both under one session's settings and compares the shapes
 * (`surfaceComputeSessionShapeMismatch`, what `setSystem` applies); WebGL
 * compares the tracers' system wants (`surfaceSystemProgramMismatch` and
 * its 4D twin, which the tracers' own variants call; the escape arm's
 * post block; a bulb's and a Menger carve's programs read nothing of their
 * system). The material
 * gates are judged apart, as the launch judges them.
 */
export function surfaceLegProgramMismatch(
  engine: SurfaceLegEngine,
  session: SurfaceBlockSession,
  live: SurfaceBlockFrame,
  next: SurfaceBlockFrame,
  settings: SurfaceComputeSessionSettings,
  { holdBoxSearch = false }: { holdBoxSearch?: boolean } = {},
): string | null {
  if (engine === "compute") {
    const shape = (frame: SurfaceBlockFrame, boxSearch?: boolean) =>
      surfaceComputeSessionShape(
        surfaceComputeSessionPlan(
          surfaceBlockComputeSystem(session, frame),
          settings,
          PLAN_LIMITS,
          boxSearch,
        ),
      );
    let a: ReturnType<typeof shape>;
    let b: ReturnType<typeof shape>;
    try {
      a = shape(live);
      b = shape(next, holdBoxSearch ? a.boxSearch : undefined);
    } catch (error) {
      return `the system cannot be planned: ${errorText(error)}`;
    }
    return surfaceComputeSessionShapeMismatch(a, b);
  }
  const x = live.built;
  const y = next.built;
  if (x.kind === "ifs" && y.kind === "ifs") {
    return surfaceSystemProgramMismatch(
      surfaceSystemWants(x.de),
      surfaceSystemWants(y.de),
    );
  }
  if (x.kind === "ifs4" && y.kind === "ifs4") {
    return surface4SystemProgramMismatch(
      surface4SystemWants(x.de),
      surface4SystemWants(y.de),
    );
  }
  if (x.kind === "escape" && y.kind === "escape") {
    return escapeSystemWantPost(x.de) === escapeSystemWantPost(y.de)
      ? null
      : "a post-affine appears or goes";
  }
  if (x.kind === "bulb" && y.kind === "bulb") return null;
  if (x.kind === "menger" && y.kind === "menger") return null;
  return x.kind === y.kind
    ? `the ${x.kind} session has no WebGL tracer`
    : `the route kind changes (${x.kind} to ${y.kind})`;
}

/** What an inside Surface leg does when it plays (module doc). */
export type SurfaceLegForecast =
  | { outcome: "in-place" }
  /** Re-renders once on the path's program, then morphs in place; and
   * re-renders again on its arrival when `landing` is set. */
  | { outcome: "enters"; program: string; landing: string | null }
  /** Morphs in place, then re-renders on its arrival. */
  | { outcome: "lands"; program: string }
  /** Launches in place, but its first frame needs another program: it
   * re-renders on its arrival without morphing. */
  | { outcome: "jumps"; program: string }
  /** Dips through the backdrop (leg-dip.ts): the departure fades out, and
   * the arrival fades in once its Surface render has entered. */
  | { outcome: "dips"; refusal: SurfaceLegRefusal };

const SWAP_KINDS: ReadonlySet<SurfaceRouteKind> = new Set<SurfaceBlockKind>([
  "ifs",
  "ifs4",
  "escape",
  "escape4",
  "bulb",
  "menger",
  "menger4",
]);

function isSurfaceBlockKind(kind: SurfaceRouteKind): kind is SurfaceBlockKind {
  return SWAP_KINDS.has(kind);
}

/** The session a block entered on `doc` runs, or null when its kind never
 * swaps in place: the departure's own session, for the panel. */
export function surfaceLegSessionOf(
  doc: SurfaceLegDocument,
  computeAvailable: boolean,
): SurfaceBlockSession | null {
  const kind = surfaceBlockLegKindOf(surfaceLegEndOf(doc), computeAvailable);
  return kind !== null && isSurfaceBlockKind(kind)
    ? surfaceBlockSessionOf(kind, doc)
    : null;
}

/** The engine a session entered on `doc`, whose frame is `frame`, runs:
 * the session door's own choice (`surfaceComputePreferred`, which
 * `surface-plan.ts` routes the live session by) for one not yet entered. Every
 * kind but a 3D IFS is compute-shaped. */
export function surfaceLegEngineOf(
  frame: SurfaceBlockFrame,
  doc: SurfaceLegDocument,
  computeAvailable: boolean,
  computeForced: boolean,
): SurfaceLegEngine {
  if (!computeAvailable) return "webgl";
  return frame.built.kind !== "ifs" ||
    surfaceComputePreferred(
      frame.built.de,
      doc,
      computeAvailable,
      computeForced,
    )
    ? "compute"
    : "webgl";
}

export interface SurfaceLegForecastOptions {
  computeAvailable: boolean;
  frames: SurfaceLegFrames;
  /** The engine a session entered on `doc`, whose frame is `frame`, runs:
   * the session's own choice (`surface-plan.ts`). */
  engineOf(
    session: SurfaceBlockSession,
    frame: SurfaceBlockFrame,
    doc: SurfaceLegDocument,
  ): SurfaceLegEngine;
}

function frameRefusalText(frame: SurfaceLegFrameRefusal): string {
  return frame.detail;
}

/** What the leg from `from` to `to` does when the block player meets it
 * (module doc). */
export function surfaceLegForecast(
  from: SurfaceLegDocument,
  to: SurfaceLegDocument,
  options: SurfaceLegForecastOptions,
): SurfaceLegForecast {
  const { computeAvailable, frames } = options;
  const fromEnd = surfaceLegEndOf(from);
  const toEnd = surfaceLegEndOf(to);
  const departureSystem = morphSystemOf(from);
  const arrivalSystem = morphSystemOf(to);
  // A leg holds all of these fixed.
  const settings = surfaceLegComputeSettings(from);
  const launch = surfaceLegLaunch(from, to, {
    computeAvailable,
    engine: (session, frame) => options.engineOf(session, frame, from),
    session: surfaceLegSessionOf(from, computeAvailable),
    endFrame: (session, end) =>
      frames.end(
        session,
        end === "departure" ? departureSystem : arrivalSystem,
      ),
    liveMaterials: (departure) => departure.materials,
    pathProgram: (session, departure, path) => {
      const mid = frames.between(
        session,
        surfaceBlockLegSystem(fromEnd, toEnd, path, 0.5),
      );
      if (!isSurfaceLegFrame(mid)) return { estimator: frameRefusalText(mid) };
      const why = surfaceLegProgramMismatch(
        options.engineOf(session, departure, from),
        session,
        departure,
        mid,
        settings,
        { holdBoxSearch: true },
      );
      return why === null ? null : { program: why };
    },
  });
  if (!launch.admitted) return { outcome: "dips", refusal: launch.refusal };
  const { session, path, departure, arrival, enter } = launch;
  if (enter !== null && path !== null) {
    // The session re-enters on the path's departure end, under the
    // arrival's document, and morphs on that program to the landing.
    const entry = frames.between(
      session,
      surfaceBlockLegEntryEnd(departureSystem, path),
    );
    const landing = isSurfaceLegFrame(entry)
      ? surfaceLegProgramMismatch(
          options.engineOf(session, entry, to),
          session,
          entry,
          arrival,
          surfaceLegComputeSettings(to),
        )
      : `the estimator refused the entry (${frameRefusalText(entry)})`;
    return { outcome: "enters", program: enter, landing };
  }
  // The swaps between share one structure, so the midpoint answers for
  // the first one; the landing is the arrival's own frame. Without a set path
  // a leg only enters to change the engine.
  const engine = options.engineOf(
    session,
    departure,
    enter === null ? from : to,
  );
  const mid = frames.between(
    session,
    surfaceBlockLegSystem(fromEnd, toEnd, path, 0.5),
  );
  if (!isSurfaceLegFrame(mid)) {
    return {
      outcome: "jumps",
      program: `the estimator refused a frame (${frameRefusalText(mid)})`,
    };
  }
  const live = surfaceBlockMaterialGates(departure.materials);
  const gates = surfaceBlockMaterialGates(mid.materials);
  if (gates !== live) {
    return {
      outcome: "jumps",
      program: `the material gates change (${live} to ${gates})`,
    };
  }
  const first = surfaceLegProgramMismatch(
    engine,
    session,
    departure,
    mid,
    settings,
    { holdBoxSearch: true },
  );
  if (first !== null) return { outcome: "jumps", program: first };
  const landing = surfaceLegProgramMismatch(
    engine,
    session,
    departure,
    arrival,
    settings,
  );
  if (enter !== null) return { outcome: "enters", program: enter, landing };
  if (landing !== null) return { outcome: "lands", program: landing };
  return { outcome: "in-place" };
}

/** A forecast in the panel's words: `ok` when the leg stays in Surface,
 * `warn` when it does not. */
export interface SurfaceLegForecastCopy {
  tone: "ok" | "warn";
  text: string;
}

/** A route kind in the panel's vocabulary. */
const KIND_WORDS: Record<SurfaceRouteKind, string> = {
  ifs: "IFS",
  ifs4: "4D IFS",
  escape: "escape-time",
  escape4: "4D escape-time",
  bulb: "Mandelbulb",
  sphereInversion: "sphere inversion",
  sphereInversion4: "sphere inversion",
  menger: "Menger carve",
  menger4: "4D Menger carve",
  sphairahedron: "sphairahedron",
  sphairahedron4: "sphairahedron",
};

type Subject = Extract<SurfaceBlockLegRule, { code: "subject" }>["subject"];
type FixedField = Extract<SurfaceBlockLegRule, { code: "fixed" }>["field"];

const SUBJECT_WORDS: Record<Subject, string> = {
  "sphere-inversion": "sphere inversion scenes never morph in Surface",
  sphairahedron: "sphairahedra never morph in Surface",
};

const FIXED_WORDS: Record<FixedField, string> = {
  schedule: "the hybrid schedule differs. Use one schedule at both keyframes",
  balloon: "the balloon is on at one keyframe only. Match it",
  floor: "the floor is on at one keyframe only. Match it",
  lighting: "the number of lights differs. Use as many at both keyframes",
  carveLevels:
    "the Menger carve's levels differ. Use the same number at both keyframes",
};

/** "1", "1 and 2", "1, 2 and 3". */
function listWords(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** The first flat crossing, with every other of its part, in a few words:
 * whose factor crosses zero, and how to keep it from doing so. */
function flatWords(flat: readonly SurfaceBlockLegFlatCrossing[]): string {
  const part = flat[0].part;
  const same = flat.filter((crossing) => crossing.part === part);
  const maps = same.flatMap((c) => (c.map === "final" ? [] : [c.map + 1]));
  const final = same.some((c) => c.map === "final");
  const named =
    maps.length === 0
      ? ""
      : maps.length > (final ? 1 : 2)
        ? `${maps.length} maps`
        : `map${maps.length > 1 ? "s" : ""} ${listWords(maps.map(String))}`;
  const who = [named, final ? "the final transform" : ""]
    .filter(Boolean)
    .join(" and ");
  const plural = maps.length + (final ? 1 : 0) > 1;
  const its = plural ? "their" : "its";
  if (part === "fold") {
    return `${who} ${plural ? "lose" : "loses"} ${its} fold mid-morph as the weight changes sign. Keep each sign`;
  }
  const flattens = plural ? "flatten" : "flattens";
  if (part === "post") {
    return `${who} ${flattens} mid-morph as ${its} ${plural ? "post-affines mirror or half-turn" : "post-affine mirrors or half-turns"}. Keep the post-affines alike`;
  }
  const factor =
    part === "postW" ? "post W scale" : `${part.toUpperCase()} scale`;
  return `${who} ${flattens} mid-morph as ${its} ${factor}${plural ? "s change" : " changes"} sign. Keep each sign`;
}

/** Why a leg cannot morph and dips instead, and the change that lets it
 * morph. */
function refusalWords(refusal: SurfaceLegRefusal): string {
  switch (refusal.code) {
    case "subject":
      return SUBJECT_WORDS[refusal.subject];
    case "fixed":
      return FIXED_WORDS[refusal.field];
    case "flat":
      return flatWords(refusal.flat);
    case "route":
      return refusal.at === "path"
        ? "partway, the blend leaves what Surface can draw. Try the same variations at both keyframes"
        : `the ${refusal.at === "departure" ? "previous" : "next"} keyframe has no Surface render`;
    case "kind":
    case "sessionKind":
      return `the Surface kind changes (${KIND_WORDS[refusal.from]} to ${KIND_WORDS[refusal.to]}). Keep one kind`;
    case "records":
      return "the map count or symmetry differs. Match them at both keyframes";
    case "program":
      return "the render program changes mid-morph";
    case "tiling":
      return "tiled scenes never morph in Surface. Turn tiling off at both keyframes";
    case "trap":
      return "the shape trap differs. Use the same trap at both keyframes";
    case "session":
      return "this Surface scene can't morph in place";
    case "estimator":
      return refusal.at === "path"
        ? "Surface can't draw the morph's midpoint"
        : `Surface can't draw the ${refusal.at === "departure" ? "previous" : "next"} keyframe`;
    case "materials":
      return "a finish or pattern is on at one keyframe only. Use it at both, or neither";
    case "webglEntry":
      return "a fold appears mid-morph, and only WebGPU can draw that; this browser has none";
  }
}

/**
 * The forecast's line. A timeline row speaks of the leg arriving at it;
 * the live line under Add keyframe (`next`) speaks of the leg a keyframe
 * of the scene being edited would add.
 */
export function surfaceLegForecastCopy(
  forecast: SurfaceLegForecast,
  where: "row" | "next",
): SurfaceLegForecastCopy {
  const say = (verb: string): string =>
    where === "row"
      ? `${verb.charAt(0).toUpperCase()}${verb.slice(1)}`
      : `Next leg ${verb}`;
  switch (forecast.outcome) {
    case "in-place":
      return { tone: "ok", text: `${say("morphs")} in Surface.` };
    case "enters":
      return {
        tone: "ok",
        text:
          forecast.landing === null
            ? `${say("morphs")} in Surface after a brief re-render.`
            : `${say("morphs")} in Surface, re-rendering briefly at both ends.`,
      };
    case "lands":
      return {
        tone: "ok",
        text: `${say("morphs")} in Surface, then re-renders on arrival.`,
      };
    case "jumps":
      return {
        tone: "warn",
        text: `${say("jumps")} without a morph: the render setup changes between the keyframes.`,
      };
    case "dips":
      return {
        tone: "warn",
        text: `${say("fades")} out and in: ${refusalWords(forecast.refusal)}.`,
      };
  }
}

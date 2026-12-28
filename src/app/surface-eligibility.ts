/**
 * The Surface mode gate as a pure derivation: document in,
 * `{status, note, kind, recovery?}` out — `legend-spec.ts`'s pattern applied to the
 * app's most consequential branch, so the routing across five analyzers is
 * TESTABLE instead of living as an untestable closure inside `main()`.
 * The app's refresh is one call into this plus one
 * `ui.setSurfaceEligibility(...)`, and every decision leaf — which gate wins,
 * which cap applies, which sentence the user reads — is pinned by
 * `surface-eligibility.test.ts` over the shipped presets.
 *
 * THE ONE DOOR: the button, the session and the timeline ask here, and this
 * module holds the order the gates win in. What each gate says is in its
 * part: `surface-eligibility-subjects.ts` (the blocks that replace the
 * transforms), `-forward.ts` (escape-time and Mandelbulb), `-capacity.ts`
 * (source and record ceilings), `-engine.ts` (which engine an accepted route
 * runs on), `-twist.ts` and `-types.ts`. Outside the parts, import from here.
 *
 * This is the first slice of unifying the gate with `surfaceSession.start`'s
 * OWN re-derivation of the same routing (which still infers the escape4 and
 * bulb arms by elimination rather than by gate); the `kind` field exists so
 * that second slice can consume the one shared answer instead of
 * re-classifying.
 */

import { systemPartsAreNonFlat } from "../fractal/affine4";
import type { MengerTwistAuthored } from "../fractal/menger-twist";
import type { SphairahedronAuthored } from "../fractal/sphairahedron";
import type { TwistAuthored } from "../fractal/twist";
import {
  analyzeSurfaceSystem,
  emitterOnlySurfaceBandRefusal,
  surfaceAllHiddenRefusal,
} from "../fractal/surface-de";
import type { CondensationDepthBand } from "../fractal/condensation-de";
import {
  analyzeSurfaceSystem4,
  systemFoldShaped4,
} from "../fractal/surface-de-4d";
import { systemHasChaos } from "../fractal/chaos-game";
import { shapeMeshIds } from "../fractal/shapes";
import type { SphereInversionAuthored } from "../fractal/sphere-inversion";
import { TILING_GROUP_INFO, isLatticeTilingSpec } from "../fractal/tiling";
import type { TilingSpec } from "../fractal/tiling";
import type {
  HybridSchedule,
  ShapeTrap,
  SymmetryParams,
  Transform,
} from "../fractal/types";
import type { AppState } from "./state";
import type {
  SurfaceEligibilityResult,
  SurfaceEligibilityDocument,
  SurfaceEligibilityOptions,
} from "./surface-eligibility-types";
import { chainTwistGate } from "./surface-eligibility-twist";
import {
  deriveSphereInversionEligibility,
  deriveMengerEligibility,
  deriveSphairahedronEligibility,
} from "./surface-eligibility-subjects";
import {
  activeEmitterShapes,
  withSurfaceShapeSourceBudget,
  descentRecordRefusal,
  scheduleRecordCount,
} from "./surface-eligibility-capacity";
import {
  deriveForwardEligibility,
  deriveForwardEligibility4,
} from "./surface-eligibility-forward";

export type {
  SurfaceEligibilityDocument,
  SurfaceEligibilityOptions,
  SurfaceEligibilityRecovery,
  SurfaceEligibilityResult,
  SurfaceRouteKind,
} from "./surface-eligibility-types";
export {
  MENGER_BALLOON_REFUSAL,
  MENGER_SLAB_REFUSAL,
  SPHAIRAHEDRON_SLAB_REFUSAL,
  SPHERE_INVERSION_DORMANT_FINISHES,
  SPHERE_INVERSION_DORMANT_KALEIDOSCOPE,
  SPHERE_INVERSION_DORMANT_LENS,
  SPHERE_INVERSION_SLAB_REFUSAL,
  sphairahedronRenderModeRefusal,
  sphairahedronSessionRefusal,
  sphereInversionComputeOnlySubject,
  sphereInversionDormantDisclosures,
  sphereInversionRenderModeRefusal,
  sphereInversionSessionRefusal,
  subjectRenderModeRefusal,
} from "./surface-eligibility-subjects";
export {
  surfaceComputePreferred,
  surfaceTakesMinutesOnWebgl,
} from "./surface-eligibility-engine";
export {
  SURFACE_SHAPE_SOURCE_BUDGET_BYTES,
  surfaceDescentRecordCount,
} from "./surface-eligibility-capacity";
export {
  SURFACE_OPACITY_UNREAD,
  surfaceTrapGeometryRestriction,
} from "./surface-eligibility-forward";
export { chainTwistGate } from "./surface-eligibility-twist";

/**
 * The complete backend set shipped by the product, independent of which
 * backend happens to be available on this device right now. A value of
 * `true` here does NOT claim that the current browser has WebGPU; it asks the
 * shared derivation whether the document has a correct Surface route on any
 * supported product backend. The ordinary mode button and render-session
 * door continue to pass their live machine capability instead.
 */
const COMPLETE_SURFACE_PRODUCT_CAPABILITIES = {
  computeAvailable: true,
} as const;

/** Eligible and degraded routes are both renderable; only ineligible means
 * that Surface has no truthful route for this document. */
export function surfaceEligibilityHasRoute(
  result: SurfaceEligibilityResult,
): boolean {
  return result.status !== "ineligible";
}

function inverseDescentTrapGeometryRefusal(
  shapeTrap: ShapeTrap | null,
): string | null {
  return shapeTrap?.geometry === true
    ? "Shape-trap geometry is available only on conformal fold-only escape chains; this document routes to the inverse-descent attractor tracer. Turn Geometry off to keep the trap as authored color state."
    : null;
}

/** {@link deriveSurfaceEligibility} for a whole document, every part by its
 * name. A chain twist and a Menger carve have the same fields, so in a list of
 * twelve arguments the compiler takes one for the other. */
export function surfaceEligibilityOf(
  document: SurfaceEligibilityDocument,
  opts: SurfaceEligibilityOptions,
): SurfaceEligibilityResult {
  return deriveSurfaceEligibility(
    document.transforms,
    document.finalTransform ?? null,
    document.symmetry,
    opts,
    document.schedule ?? null,
    document.shapeTrap ?? null,
    document.tiling ?? null,
    document.condensationDepthBand,
    document.sphereInversion ?? null,
    document.chainTwist ?? null,
    document.mengerTwist ?? null,
    document.sphairahedron ?? null,
  );
}

/** Glass reuses the forward formula classifier without Surface's
 * engine or tiling restrictions. The subject blocks route independently. */
function glassForwardRoute(document: SurfaceEligibilityDocument) {
  const { kind, note } = surfaceEligibilityOf(
    {
      ...document,
      tiling: null,
      sphereInversion: null,
      mengerTwist: null,
      sphairahedron: null,
    },
    COMPLETE_SURFACE_PRODUCT_CAPABILITIES,
  );
  const forward = kind === "escape" || kind === "escape4" || kind === "bulb";
  return { core: forward ? kind : null, note };
}

export function glassForwardCore(
  state: AppState,
): "escape" | "escape4" | "bulb" | null {
  return glassForwardRoute(state).core;
}

/** Why a forward formula cannot be drawn with the chain twist or the shape
 * trap that the scene gives it, or null. Glass says so as Surface does: grown
 * on the points of its maps, the scene would be another object. */
export function glassForwardRefusal(state: AppState): string | null {
  if (!state.chainTwist && !state.shapeTrap) return null;
  const { core, note } = glassForwardRoute(state);
  if (core !== null) return null;
  const plain = { ...state, chainTwist: null, shapeTrap: null };
  return glassForwardRoute(plain).core === null ? null : note;
}

/**
 * Classify the document for the Surface gate: the pure marchability analyses
 * (cheap — no bounding probe) plus the tracers' uniform-array caps, routed on
 * the DOCUMENT's flatness — the same predicate `cloudParams` stamps on
 * generation requests, never an async-cached view flag, so the answer tracks
 * edits synchronously. `computeAvailable` is the one machine fact the
 * document cannot answer (no adapter, a latched device loss, or the
 * deliberate `?surfacegl` flag), injected so this stays pure and testable.
 */
export function deriveSurfaceEligibility(
  transforms: Transform[],
  finalTransform: Transform | null,
  symmetry: SymmetryParams,
  opts: SurfaceEligibilityOptions,
  schedule: HybridSchedule | null = null,
  shapeTrap: ShapeTrap | null = null,
  tiling: TilingSpec | null = null,
  condensationDepthBand?: CondensationDepthBand,
  sphereInversion: SphereInversionAuthored | null = null,
  chainTwist: TwistAuthored | null = null,
  mengerTwist: MengerTwistAuthored | null = null,
  sphairahedron: SphairahedronAuthored | null = null,
): SurfaceEligibilityResult {
  // A sphere-inversion block replaces the transform system as the subject:
  // it takes precedence over, and is disjoint from, every gate below. A
  // co-present Menger-carve block — the other subject block — rides along
  // disclosed but dormant (the panel-ia contract: never silently ignored).
  if (sphereInversion) {
    return deriveSphereInversionEligibility(
      sphereInversion,
      transforms,
      finalTransform,
      symmetry,
      shapeTrap,
      tiling,
      opts,
      mengerTwist,
      sphairahedron,
    );
  }
  // A Menger-carve block is the second subject-replacing block: it takes
  // precedence over every gate below (the transforms render nothing under
  // it), sitting after the sphere-inversion branch — the derivation's
  // shipped subject order, not a new policy.
  if (mengerTwist) {
    return deriveMengerEligibility(
      mengerTwist,
      transforms,
      finalTransform,
      symmetry,
      tiling,
      shapeTrap,
      opts,
      chainTwist,
      sphairahedron,
    );
  }
  // A sphairahedron block is the third subject-replacing block, checked
  // after the sphere-inversion and Menger-carve ones (the derivation's
  // shipped subject order, pure addition — see the route's own doc).
  if (sphairahedron) {
    return deriveSphairahedronEligibility(
      sphairahedron,
      transforms,
      finalTransform,
      symmetry,
      shapeTrap,
      tiling,
      opts,
    );
  }
  // Schedules and graph-directed chi are defined only for inverse descent.
  // Falling through to a forward escape renderer would silently drop B or the
  // transition graph and render a different object, so the attractor tracer's
  // refusal is terminal whenever either is live.
  const descentOnly =
    scheduleRecordCount(schedule) > 0 || systemHasChaos(transforms);
  // Surface never draws the depth lift's plotted-point offsets
  // (scene-dimension.ts), so the lift is not a dimension input here.
  const fourD = systemPartsAreNonFlat(
    transforms,
    finalTransform,
    symmetry,
    null,
  );
  if (
    tiling &&
    !isLatticeTilingSpec(tiling) &&
    TILING_GROUP_INFO[tiling.group].dim !== (fourD ? 4 : 3)
  ) {
    return {
      status: "ineligible",
      note: `The ${tiling.group.toUpperCase()} tiling group is ${TILING_GROUP_INFO[tiling.group].dim}D, but this document is ${fourD ? "4D" : "3D"}; choose a group with the same dimension as the fractal.`,
      kind: null,
    };
  }
  // Phase 1 deliberately bakes analytic clips into both shader dialects.
  // Mesh clips need an atlas binding and stable dispatch index in every
  // tiling wrapper; neither renderer carries that delivery yet, so refuse at
  // the shared document gate instead of letting one backend ignore the clip.
  if (tiling?.clip && shapeMeshIds(tiling.clip).length > 0) {
    return {
      status: "ineligible",
      note: "A tiling clip must use analytic shapes; mesh/catalog clips are preserved in the document but are not yet available to Space tiling.",
      kind: null,
    };
  }
  // Tiling takes the already-symmetrized set as canonical content. The
  // nearest-copy theorem accepts any core set, so its kaleidoscope stays
  // inside the untouched estimator; the two operations need not commute.
  // Each family below still enforces its own symmetry/dimension limits.
  // The lattice arm resolves through the SAME estimator authority rule the
  // wrappers use (docs/tiling-contract.md's "Resolve lattice only after the
  // relevant DE exists"): the derivation below can't know the radius — the
  // DE does — so the lattice arm is admitted here and resolved in the
  // routing arms, exactly like the finite group's dimension check above.
  // Balloon and the 4D slab remain session-level refusals (module doc).
  // A 4D document routes to the 4D analysis — what used to be this gate's
  // blanket "extends into 4D" disqualifier is now the 4D tracer's
  // admission ticket.
  const rootRefusal = emitterOnlySurfaceBandRefusal(
    transforms,
    condensationDepthBand,
  );
  if (rootRefusal !== null) {
    // Shape copies is contextual to an entered Surface session. Offer a
    // document-level way back when a saved band excludes the only shapes,
    // but only if including the root actually restores a supported route.
    const rootRoute = deriveSurfaceEligibility(
      transforms,
      finalTransform,
      symmetry,
      opts,
      schedule,
      shapeTrap,
      tiling,
      { maxDepth: 0 },
      null,
    );
    return {
      status: "ineligible",
      note:
        rootRoute.status === "ineligible"
          ? `${rootRefusal}; ${rootRoute.note}`
          : rootRefusal,
      kind: null,
      ...(rootRoute.status !== "ineligible"
        ? { recovery: "includeCondensationRoot" as const }
        : {}),
    };
  }
  const analysis = fourD
    ? analyzeSurfaceSystem4(
        transforms,
        finalTransform,
        schedule,
        symmetry,
        condensationDepthBand,
      )
    : analyzeSurfaceSystem(
        transforms,
        finalTransform,
        schedule,
        symmetry,
        condensationDepthBand,
      );
  if (analysis.status === "ineligible") {
    if (descentOnly) {
      return {
        status: "ineligible",
        note: analysis.reasons.join("; "),
        kind: null,
      };
    }
    // The attractor tracer's FORWARD-ORBIT complement: a document with no
    // IFS attractor may still have an escape-time set to march.
    return (fourD ? deriveForwardEligibility4 : deriveForwardEligibility)({
      transforms,
      finalTransform,
      symmetry,
      shapeTrap,
      tiling,
      chainTwist,
      computeAvailable: opts.computeAvailable,
      attractorReasons: analysis.reasons,
    });
  }
  const allHidden = surfaceAllHiddenRefusal(transforms, condensationDepthBand);
  if (allHidden !== null) {
    return { status: "ineligible", note: allHidden, kind: null };
  }
  // Fold-shaped 4D systems render ONLY on the WebGPU compute path — the
  // fragment 4D tracer carries no fold GLSL (the 3D fold GLSL already sits
  // at Mesa's link cliff; a 243-branch 4D body there would be
  // unshippable), so with compute unavailable the mode refuses with the
  // reason rather than letting a fold-blind tracer render the wrong
  // object.
  if (
    fourD &&
    systemFoldShaped4(transforms, finalTransform) &&
    !opts.computeAvailable
  ) {
    return {
      status: "ineligible",
      note: "4D folds render on WebGPU compute, which is unavailable here",
      kind: null,
    };
  }
  const geometryRouteRefusal = inverseDescentTrapGeometryRefusal(shapeTrap);
  if (geometryRouteRefusal) {
    return {
      status: "ineligible",
      note: geometryRouteRefusal,
      kind: null,
      recovery: "disableShapeTrapGeometry",
    };
  }
  const recordRefusal = descentRecordRefusal(
    transforms,
    symmetry,
    schedule,
    fourD,
    opts.computeAvailable,
  );
  if (recordRefusal !== null) {
    return { status: "ineligible", note: recordRefusal, kind: null };
  }
  const kind = fourD ? "ifs4" : "ifs";
  if (analysis.status === "degraded") {
    return withSurfaceShapeSourceBudget(
      {
        status: "degraded",
        note: `Anisotropic maps (ratio ${analysis.anisotropy.toFixed(2)}): marched conservatively.`,
        kind,
      },
      activeEmitterShapes(transforms),
      tiling,
    );
  }
  // A chain twist is DORMANT on an IFS route — the attractor render has
  // no escape chain for the per-link wrap to join — and the note says so
  // (the panel-ia contract: a dormant capability discloses, never
  // silently ignores). The transforms are still the subject and render
  // untouched.
  const twistDormant = chainTwistGate(chainTwist);
  if (twistDormant.verdict === "refused") {
    return {
      status: "ineligible",
      note: `chain twist refused: ${twistDormant.reasons.join("; ")}`,
      kind: null,
    };
  }
  const ifsNote =
    twistDormant.verdict === "live"
      ? "the chain twist composes with an escape-time chain, which this document is not — it renders as the IFS attractor, untwisted"
      : null;
  return withSurfaceShapeSourceBudget(
    {
      status: twistDormant.verdict === "live" ? "degraded" : "eligible",
      note: ifsNote,
      kind,
    },
    activeEmitterShapes(transforms),
    tiling,
  );
}

/**
 * Capability-neutral Surface compatibility for retained mutation/crossover
 * candidates. This deliberately delegates to the exact machine-sensitive
 * derivation with the product's complete backend set instead of copying or
 * reordering any analyzer, cap, source-budget or trap rule. In particular,
 * compute-only 4D routes remain compatible during a transient adapter loss,
 * while every document-level refusal and its shared note remain unchanged.
 */
export function deriveSurfaceDocumentEligibility(
  document: SurfaceEligibilityDocument,
): SurfaceEligibilityResult {
  // chainTwist is deliberately left out (the derivation's escape-lift clause
  // would change evolution admission — its own decision to make); mengerTwist
  // and sphairahedron are not: the subject-block precedence is a
  // document-level routing fact, the same one sphereInversion already rides.
  return surfaceEligibilityOf(
    { ...document, chainTwist: null },
    COMPLETE_SURFACE_PRODUCT_CAPABILITIES,
  );
}

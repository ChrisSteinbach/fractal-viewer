/**
 * The forward-orbit routes: escape-time chains in both dimensions and the
 * Mandelbulb, tried when the attractor tracer refuses a document.
 */
import { toTransform4 } from "../fractal/affine4";
import { analyzeBulbSystem } from "../fractal/bulb-system";
import { analyzeEscapeSystem, systemHasPowerLink } from "../fractal/escape-de";
import { analyzeEscapeSystem4 } from "../fractal/escape-de-4d";
import { twistWIsNonTrivial } from "../fractal/twist";
import type { TwistAuthored } from "../fractal/twist";
import { systemHasActiveQSquare } from "../fractal/qjulia-de";
import { transformStageSigmas } from "../fractal/surface-de-transforms";
import { transformStageSigmas4 } from "../fractal/surface-de-transforms-4d";
import { resolvePlotWeight } from "../fractal/chaos-game-prepare";
import type { TilingSpec } from "../fractal/tiling";
import type { ShapeTrap, SymmetryParams, Transform } from "../fractal/types";
import type { SurfaceEligibilityResult } from "./surface-eligibility-types";
import {
  chainTwistGate,
  chainTwistRefusals,
  CHAIN_TWIST_DISCLOSURE,
} from "./surface-eligibility-twist";
import {
  withSurfaceShapeSourceBudget,
  activeMapCount,
  chainLinkRefusal,
  chainLinkRefusal4,
} from "./surface-eligibility-capacity";

/** An escape orbit visits every link. A map has no separate piece to hide. */
export const SURFACE_OPACITY_UNREAD =
  "Transform Opacity is not read here: every transform shapes one object.";

/** `note` plus {@link SURFACE_OPACITY_UNREAD} where an active transform
 * authors an opacity below 1. */
function withOpacityDisclosure(
  note: string,
  transforms: readonly Transform[],
): string {
  return transforms.some(
    (t) => (t.weight ?? 1) > 0 && resolvePlotWeight(t.opacity) < 1,
  )
    ? `${note} ${SURFACE_OPACITY_UNREAD}`
    : note;
}

/**
 * qsquare's complement, the ONE copy: a quaternion square renders as a LINK
 * in an escape-time chain, so both the 3D and 4D refusal arms append this
 * clause to name the way out — and a copy-edit that reached only one of the
 * two was exactly the drift the old duplicated literals invited (they were
 * the only duplicated prose in all of main.ts).
 */
const QSQUARE_CHAIN_HINT =
  "a quaternion square renders only as a link in an escape-time chain — give it a map of its own beside a fold";

/** Trap geometry's deliberately narrower admission inside an otherwise
 * marchable escape-time route. Color trapping is defined for every forward
 * orbit, but pulling a shape SDF back into distance geometry relies on the
 * fold-only chain's conformal derivative scale. Return the exact UI refusal,
 * or null when geometry is off / the active word satisfies that contract. */
export function surfaceTrapGeometryRestriction(
  transforms: Transform[],
  fourD: boolean,
): string | null {
  if (systemHasPowerLink(transforms)) {
    return (
      "Shape-trap geometry requires a fold-only conformal escape chain; " +
      "power maps are unsupported. Turn Geometry off to keep this trap as a color source."
    );
  }
  for (let i = 0; i < transforms.length; i++) {
    const transform = transforms[i];
    if ((transform.weight ?? 1) <= 0) continue;
    const stages = fourD
      ? transformStageSigmas4(toTransform4(transform))
      : transformStageSigmas(transform);
    const ratioOf = (sigmas: { min: number; max: number } | null): number =>
      sigmas === null ? 1 : sigmas.min > 0 ? sigmas.max / sigmas.min : Infinity;
    const ratios = [ratioOf(stages.base), ratioOf(stages.post)];
    const ratio = Math.max(...ratios);
    // Geometry needs a scalar derivative scale, not the inverse-descent
    // gate's looser "conformal-enough" performance class. Rotation and
    // uniform scale resolve to exact equal singular values in both helpers;
    // a tiny numerical allowance covers the eigen solve used only by an
    // authored shear (which remains refused at any meaningful magnitude).
    if (ratio > 1 + 1e-9) {
      return (
        `Shape-trap geometry requires conformal fold links; map ${i + 1} ` +
        `is anisotropic (ratio ${ratio.toFixed(2)}). Turn Geometry off to ` +
        "keep this trap as a color source."
      );
    }
  }
  return null;
}

function trapGeometryRefusal(
  transforms: Transform[],
  shapeTrap: ShapeTrap | null,
  fourD: boolean,
): string | null {
  return shapeTrap?.geometry === true
    ? surfaceTrapGeometryRestriction(transforms, fourD)
    : null;
}

/** A document the attractor tracer refused, for the forward routes to try. */
export interface ForwardInput {
  transforms: Transform[];
  finalTransform: Transform | null;
  symmetry: SymmetryParams;
  shapeTrap: ShapeTrap | null;
  tiling: TilingSpec | null;
  chainTwist: TwistAuthored | null;
  computeAvailable: boolean;
  /** Why the attractor tracer refused it. */
  attractorReasons: readonly string[];
}

/** No forward route either: the attractor's own reasons, with the way out
 * named for a quaternion square. */
function refusedForward(input: ForwardInput): SurfaceEligibilityResult {
  const reasons = input.attractorReasons.slice();
  if (systemHasActiveQSquare(input.transforms, input.finalTransform)) {
    reasons.push(QSQUARE_CHAIN_HINT);
  }
  return { status: "ineligible", note: reasons.join("; "), kind: null };
}

/** The 3D forward routes: an escape-time chain, then the lone triplex power. */
export function deriveForwardEligibility(
  input: ForwardInput,
): SurfaceEligibilityResult {
  const {
    transforms,
    finalTransform,
    symmetry,
    shapeTrap,
    tiling,
    chainTwist,
    computeAvailable,
  } = input;
  // The escape-time complement: a single non-contracting pure-fold map —
  // the canonical Mandelbox parameterization — has no IFS attractor, but
  // Surface can march its escape-time set instead. Reported through the
  // "degraded" channel so the mode's note names the different object being
  // rendered.
  const escape = analyzeEscapeSystem(transforms, finalTransform, symmetry);
  if (escape.status === "eligible") {
    const links = activeMapCount(transforms);
    const linkRefusal = chainLinkRefusal(links, computeAvailable);
    if (linkRefusal !== null) {
      return { status: "ineligible", note: linkRefusal, kind: null };
    }
    const geometryRefusal = trapGeometryRefusal(transforms, shapeTrap, false);
    if (geometryRefusal) {
      return {
        status: "ineligible",
        note: geometryRefusal,
        kind: null,
        recovery: "disableShapeTrapGeometry",
      };
    }
    // The chain twist: the resolver's refusals surface; a non-trivial `w`
    // extension is the SET'S dimension — the 4D estimator owns it, so the
    // route lifts to escape4 (and refuses without compute), unless the
    // 4D gate refuses the chain itself (a triplex power link, which the
    // 3D chain carries and the 4D one refuses — then the document has no
    // route and the note names both halves).
    const twist3 = chainTwistGate(chainTwist);
    if (twist3.verdict === "refused") {
      return {
        status: "ineligible",
        note: `chain twist refused: ${twist3.reasons.join("; ")}`,
        kind: null,
      };
    }
    if (twist3.verdict === "live" && twistWIsNonTrivial(chainTwist!)) {
      const escape4Lift = analyzeEscapeSystem4(
        transforms,
        finalTransform,
        symmetry,
      );
      if (escape4Lift.status === "ineligible") {
        return {
          status: "ineligible",
          note: `the twist's w extension needs the 4D chain, which refuses this system: ${escape4Lift.reasons.join("; ")}`,
          kind: null,
        };
      }
      if (!computeAvailable) {
        return {
          status: "ineligible",
          note: "a 4D chain twist renders on WebGPU compute, which is unavailable here",
          kind: null,
        };
      }
      const liftRefusals = chainTwistRefusals(tiling, shapeTrap);
      if (liftRefusals.length > 0) {
        return {
          status: "ineligible",
          note: `Escape-time chain twist refused: ${liftRefusals.join("; ")}`,
          kind: null,
        };
      }
      return {
        status: "degraded",
        note: withOpacityDisclosure(
          `Escape-time render: the twist's w extension makes the chain 4D, so Surface marches the w-slice of the twisted escape-time set. ${CHAIN_TWIST_DISCLOSURE}.`,
          transforms,
        ),
        kind: "escape4",
      };
    }
    const twist3Refusals =
      twist3.verdict === "live" ? chainTwistRefusals(tiling, shapeTrap) : [];
    if (twist3Refusals.length > 0) {
      return {
        status: "ineligible",
        note: `Escape-time chain twist refused: ${twist3Refusals.join("; ")}`,
        kind: null,
      };
    }
    const baseNote =
      links > 1
        ? // The hybrid chain: the transform list IS the formula
          // sequence, so name the object as a chain rather than as
          // "the canonical Mandelbox". Cross-family power links split
          // the sentence again, because a chain may hold a POWER link
          // and "these N folds" is then simply false.
          systemHasPowerLink(transforms)
          ? `Escape-time render: these ${links} maps form a hybrid formula chain, so Surface marches one link per orbit step rather than an IFS attractor.`
          : `Escape-time render: these ${links} folds do not all contract, so Surface marches their escape-time chain, one link per orbit step, not an IFS attractor.`
        : "Escape-time render: this fold does not contract, so Surface marches its escape-time set — the canonical Mandelbox object — rather than an IFS attractor.";
    return withSurfaceShapeSourceBudget(
      {
        status: "degraded",
        note: withOpacityDisclosure(
          twist3.verdict === "live"
            ? `${baseNote} ${CHAIN_TWIST_DISCLOSURE}.`
            : baseNote,
          transforms,
        ),
        kind: "escape",
      },
      twist3.verdict === "live" ? [] : shapeTrap ? [shapeTrap.shape] : [],
      twist3.verdict === "live" ? null : tiling,
    );
  }
  // The escape family's second complement: a single pure triplex-power
  // map. Same channel and same reason as the fold arm above — the note
  // names the different object being rendered, because a user who authored
  // a `bulb` map and pressed Surface has no other way to learn that what
  // they get is an escape-time set rather than an attractor.
  if (
    analyzeBulbSystem(transforms, finalTransform, symmetry).status ===
    "eligible"
  ) {
    // The twist on a LONE power map: the bulb core now applies the same
    // per-step wrap (bulb-de.ts's CHAIN TWIST paragraph — the y-space
    // factoring of the chain's v-space placement), so a live twist
    // DISCLOSES instead of refusing, under the same combination policy
    // as the chain arms. A `w` extension still refuses outright: the
    // bulb route is 3D-only (triplex numbers have no fourth axis), and
    // there is no 4D estimator to lift to.
    const bulbTwist = chainTwistGate(chainTwist);
    if (bulbTwist.verdict === "refused") {
      return {
        status: "ineligible",
        note: `chain twist refused: ${bulbTwist.reasons.join("; ")}`,
        kind: null,
      };
    }
    if (bulbTwist.verdict === "live") {
      if (twistWIsNonTrivial(chainTwist!)) {
        return {
          status: "ineligible",
          note: "the twist's w extension has no fourth axis to act on in the Mandelbulb render (triplex numbers are R³) — clear the twist's w rows to render it",
          kind: null,
        };
      }
      const twistRefusals = chainTwistRefusals(tiling, shapeTrap);
      if (twistRefusals.length > 0) {
        return {
          status: "ineligible",
          note: `Mandelbulb twist refused: ${twistRefusals.join("; ")}`,
          kind: null,
        };
      }
      return withSurfaceShapeSourceBudget(
        {
          status: "degraded",
          note: withOpacityDisclosure(
            "Mandelbulb render: Surface marches the escape-time set of this triplex power — the classic Mandelbulb — rather than an IFS attractor. The chain twist rotates the orbit point between steps.",
            transforms,
          ),
          kind: "bulb",
        },
        [],
        null,
      );
    }
    if (shapeTrap?.geometry === true) {
      return {
        status: "ineligible",
        note:
          "Shape-trap geometry requires a fold-only conformal escape chain; " +
          "the Mandelbulb is a power map. Turn Geometry off to keep this trap as a color source.",
        kind: null,
        recovery: "disableShapeTrapGeometry",
      };
    }
    return withSurfaceShapeSourceBudget(
      {
        status: "degraded",
        note: withOpacityDisclosure(
          "Mandelbulb render: Surface marches the escape-time set of this triplex power — the classic Mandelbulb — rather than an IFS attractor.",
          transforms,
        ),
        kind: "bulb",
      },
      shapeTrap ? [shapeTrap.shape] : [],
      tiling,
    );
  }
  // qsquare's complement: unlike the fold and bulb arms above, there is
  // no third renderer to route to — a dedicated quaternion-Julia tracer
  // is a measured won't-do (`scripts/qjulia-beauty.harness.ts`: smooth at
  // every zoom level, no fractal detail), so the honest fix is the
  // refusal with the way out named. Appended rather than substituted — a
  // system can be ineligible for several reasons at once, and this clause
  // must stay true regardless of what else is wrong with the document.
  return refusedForward(input);
}

/** The 4D forward route: the w-slice of an escape-time chain. */
export function deriveForwardEligibility4(
  input: ForwardInput,
): SurfaceEligibilityResult {
  const {
    transforms,
    finalTransform,
    symmetry,
    shapeTrap,
    tiling,
    chainTwist,
    computeAvailable,
  } = input;
  // The 4D IFS gate's FORWARD-ORBIT complement, the 3D arm's escape
  // clause one dimension up. Reported through the "degraded" channel
  // for the same reason: the note has to name the different object
  // about to be rendered.
  const escape4 = analyzeEscapeSystem4(transforms, finalTransform, symmetry);
  if (escape4.status === "eligible") {
    const links = activeMapCount(transforms);
    const linkRefusal = chainLinkRefusal4(links);
    if (linkRefusal !== null) {
      return { status: "ineligible", note: linkRefusal, kind: null };
    }
    const geometryRefusal = trapGeometryRefusal(transforms, shapeTrap, true);
    if (geometryRefusal) {
      return {
        status: "ineligible",
        note: geometryRefusal,
        kind: null,
        recovery: "disableShapeTrapGeometry",
      };
    }
    // Compute-only, exactly as fold-shaped 4D systems are — an escape
    // chain IS fold-shaped, and the fragment 4D tracer carries no
    // forward-orbit GLSL.
    if (!computeAvailable) {
      return {
        status: "ineligible",
        note: "4D escape-time chains render on WebGPU compute, which is unavailable here",
        kind: null,
      };
    }
    // The chain twist, one dimension up: the SO(4) extension is
    // exactly what the 4D estimator carries, so it needs no w-refusal
    // here — only the shared resolver's refusal, the combination
    // policy, and the disclosure.
    const twist4 = chainTwistGate(chainTwist);
    if (twist4.verdict === "refused") {
      return {
        status: "ineligible",
        note: `chain twist refused: ${twist4.reasons.join("; ")}`,
        kind: null,
      };
    }
    const twist4Refusals =
      twist4.verdict === "live" ? chainTwistRefusals(tiling, shapeTrap) : [];
    if (twist4Refusals.length > 0) {
      return {
        status: "ineligible",
        note: `Escape-time chain twist refused: ${twist4Refusals.join("; ")}`,
        kind: null,
      };
    }
    // A live twist is disclosed on the degraded note (panel-ia: the
    // route names what it renders differently), joined to the
    // source-budget guard that the twist refusals just bypassed for
    // tiling/trap — the budget only prices what the route would bake.
    const base4Note =
      links > 1
        ? `Escape-time render: these ${links} maps reach out of the w = 0 hyperplane and do not all contract, so Surface marches the w-slice of the escape-time set of the chain they form — one link per orbit step — rather than an IFS attractor.`
        : "Escape-time render: this 4D fold does not contract, so Surface marches the w-slice of its escape-time set rather than an IFS attractor.";
    return withSurfaceShapeSourceBudget(
      {
        status: "degraded",
        note: withOpacityDisclosure(
          twist4.verdict === "live"
            ? `${base4Note} ${CHAIN_TWIST_DISCLOSURE}.`
            : base4Note,
          transforms,
        ),
        kind: "escape4",
      },
      twist4.verdict === "live" ? [] : shapeTrap ? [shapeTrap.shape] : [],
      twist4.verdict === "live" ? null : tiling,
    );
  }
  // qsquare's complement, one dimension up — see the 3D arm below for
  // the full reasoning. A 4D quaternion square DOES render, as a link
  // in an escape chain, so this clause survives only for the shapes
  // that gate refuses (a LONE one, or one chained with a triplex
  // power).
  return refusedForward(input);
}

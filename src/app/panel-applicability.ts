import type { GLASS_SURROUNDINGS } from "../fractal/glass-settings";
import type { GlassSubject } from "./glass-source";
import type { RenderMode } from "./state-model";

/** The system axis used by panel applicability. This is deliberately not a
 * render mode: flat and non-flat documents can be inspected by every mode. */
export type PanelDimension = "flat" | "nonFlat";

/** Which object an active Surface session is actually marching. Keep this
 * separate from SurfaceRouteKind: active-session applicability and predicted
 * next-entry routing are different facts. The sphairahedron family reports
 * ONE kind for both dimensions (the sphereInversion convention). */
export type SurfaceSessionKind =
  "ifs" | "escape" | "bulb" | "sphereInversion" | "menger" | "sphairahedron";

export type GlassSurroundings = (typeof GLASS_SURROUNDINGS)[number];

/** What Glass is drawing, and what stands around it. */
export interface GlassContext {
  /** `null` while Glass refuses the document. */
  subject: GlassSubject | null;
  /** Exact glass always stands in the scene's own surroundings. */
  surroundings: GlassSurroundings;
}

export interface PanelContext {
  renderMode: RenderMode;
  dimension: PanelDimension;
  /** `null` means that Surface has not routed an active session. */
  surfaceKind: SurfaceSessionKind | null;
  /** `null` in every other renderer. */
  glass: GlassContext | null;
}

export interface ConsumerClause {
  renderModes?: readonly RenderMode[];
  dimensions?: readonly PanelDimension[];
  surfaceKinds?: readonly (SurfaceSessionKind | null)[];
  glassSubjects?: readonly GlassSubject[];
  glassSurroundings?: readonly GlassSurroundings[];
}

/** Clauses are OR alternatives; fields inside one clause are AND constraints.
 * An omitted field is a wildcard, while an explicit `null` Surface kind means
 * pre-routing and never acts as a wildcard. A Glass field matches only while
 * Glass is drawing. */
export type ConsumerSpec = readonly ConsumerClause[];

export type PanelApplicability =
  | { kind: "enabled" }
  | { kind: "hidden" }
  | { kind: "disabled"; reason: string };

type InapplicableResult = Exclude<PanelApplicability, { kind: "enabled" }>;

interface PanelApplicabilitySpec {
  consumers: ConsumerSpec;
  /** Where a control stays in place, dormant, beside a reason of its own. The
   * first that matches answers; `otherwise` answers for the rest. */
  refusals?: readonly { when: ConsumerClause; reason: string }[];
  otherwise: InapplicableResult;
}

function matchesClause(
  { renderMode, dimension, surfaceKind, glass }: PanelContext,
  clause: ConsumerClause,
): boolean {
  const { renderModes, dimensions, surfaceKinds } = clause;
  const { glassSubjects, glassSurroundings } = clause;
  const subject = glass?.subject ?? null;
  return (
    (renderModes === undefined || renderModes.includes(renderMode)) &&
    (dimensions === undefined || dimensions.includes(dimension)) &&
    (surfaceKinds === undefined || surfaceKinds.includes(surfaceKind)) &&
    (glassSubjects === undefined ||
      (subject !== null && glassSubjects.includes(subject))) &&
    (glassSurroundings === undefined ||
      (glass !== null && glassSurroundings.includes(glass.surroundings)))
  );
}

export function matchesPanelConsumers(
  context: PanelContext,
  consumers: ConsumerSpec,
): boolean {
  return consumers.some((clause) => matchesClause(context, clause));
}

/** One refusal, one explanation in Solid and Surface: both reject the
 * sphere-inverted echo precisely when the rendered solid reaches the ball
 * centre. See docs/panel-ia.md's disable-with-adjacent-reason contract. */
export const BALLOON_CENTRE_REFUSAL_REASON =
  "Balloon unavailable — this solid fills its enclosing-ball centre.";

/** The formula families of Glass: the skin is filled from the estimator, not
 * grown on points. */
const GLASS_FORMULAS = [
  "escape",
  "escape4",
  "bulb",
  "menger",
  "menger4",
  "sphaira",
  "sphaira4",
  "sphereInv",
  "sphereInv4",
] as const satisfies readonly GlassSubject[];

/** Forward orbits, 3D and 4D: they take a chain twist and a shape trap. */
const FORWARD_FORMULAS = [
  { renderModes: ["surface"], surfaceKinds: ["escape", "bulb"] },
  { glassSubjects: ["escape", "escape4", "bulb"] },
] as const satisfies ConsumerSpec;

/** The studio keeps the scene's sky and fog out for one reason, said once. */
const STUDIO_SKY_REASON =
  "The studio has its own sky and no fog. Choose This scene’s own in Glass to use these.";

/** Semantic applicability by renderer, dimension, Surface session and Glass
 * scene. Document and runtime predicates (emitter weight, authored traps,
 * conformal folds) remain with their feature owner and compose with this
 * answer in the panel. */
export const PANEL_APPLICABILITY_SPECS = {
  glassInspector: {
    consumers: [{ renderModes: ["glass"] }],
    otherwise: { kind: "hidden" },
  },
  // Scene color in Glass: a section of its own where the skin grows on points.
  glassColor: {
    consumers: [{ glassSubjects: ["points"] }],
    otherwise: { kind: "hidden" },
  },
  // Surface's Scene color, which a formula's skin samples too. Exact glass
  // has no color, but Surface still draws the same scene with these.
  surfaceColor: {
    consumers: [
      { renderModes: ["surface"] },
      { glassSubjects: ["exact", ...GLASS_FORMULAS] },
    ],
    otherwise: { kind: "hidden" },
  },
  // The backdrop behind the scene. Exact glass and every other renderer draw
  // it, and so does rounded Glass once it leaves the studio.
  background: {
    consumers: [
      { renderModes: ["points", "flame", "solid", "surface"] },
      { glassSurroundings: ["scene"] },
    ],
    otherwise: { kind: "disabled", reason: STUDIO_SKY_REASON },
  },
  // Fog and its tint. In Points the depth style and Balloon decide too, and in
  // Surface Real light does (ui.ts's syncFogRows).
  fog: {
    consumers: [
      { renderModes: ["points", "solid", "surface"] },
      { glassSurroundings: ["scene"] },
    ],
    refusals: [
      { when: { glassSurroundings: ["studio"] }, reason: STUDIO_SKY_REASON },
    ],
    otherwise: {
      kind: "disabled",
      reason: "Fog and Tint are kept; Flame has no depth-fog pass.",
    },
  },
  // Points has a depth style of its own, and Solid none.
  depthOfField: {
    consumers: [{ renderModes: ["surface", "glass"] }],
    otherwise: { kind: "hidden" },
  },
  // Quality. Exact glass is drawn by a Surface session, so it has its samples.
  // One of the rounded skin's is a whole path of light, and needs more of them.
  surfaceSamples: {
    consumers: [{ renderModes: ["surface"] }, { glassSubjects: ["exact"] }],
    otherwise: { kind: "hidden" },
  },
  glassSamples: {
    consumers: [{ glassSubjects: ["points", ...GLASS_FORMULAS] }],
    otherwise: { kind: "hidden" },
  },
  // The one light above the scene: Light Angle, Light Height, Ambient and
  // Environment. Solid has rows of its own, and Flame is unlit.
  sceneLight: {
    consumers: [
      { renderModes: ["points", "surface"] },
      { glassSurroundings: ["scene"] },
    ],
    refusals: [
      {
        when: { glassSurroundings: ["studio"] },
        reason:
          "The studio has its own light. Choose This scene’s own in Glass to use this one.",
      },
    ],
    otherwise: { kind: "hidden" },
  },
  // Real light, and the lights placed in a scene.
  placedLight: {
    consumers: [{ renderModes: ["points", "surface"] }],
    refusals: [
      {
        when: { renderModes: ["glass"] },
        reason: "Real light and placed lights are for Surface.",
      },
    ],
    otherwise: {
      kind: "disabled",
      reason: "Switch to Points to place lights or Surface to edit live.",
    },
  },
  spaceTiling: {
    consumers: [{ renderModes: ["points", "flame", "solid", "surface"] }],
    otherwise: {
      kind: "disabled",
      reason: "Glass draws one copy of the attractor.",
    },
  },
  // The scene's one floor (state-floor.ts's SceneFloor): its section shows among
  // the settings of each view that draws it. Points and Flame draw none.
  floor: {
    consumers: [
      { renderModes: ["solid", "surface"] },
      { glassSurroundings: ["scene"] },
    ],
    refusals: [
      {
        when: { glassSurroundings: ["studio"] },
        reason:
          "Studio surroundings bring their own floor. Choose This scene’s own in Glass to show this one.",
      },
    ],
    otherwise: { kind: "hidden" },
  },
  balloon: {
    consumers: [
      { renderModes: ["points", "flame", "solid"] },
      { renderModes: ["surface"], surfaceKinds: [null, "ifs"] },
    ],
    refusals: [
      {
        when: { renderModes: ["glass"] },
        reason: "Balloon is unavailable in Glass.",
      },
    ],
    otherwise: {
      kind: "disabled",
      reason: BALLOON_CENTRE_REFUSAL_REASON,
    },
  },
  // Relief, sheets and inflation move plotted points, so a renderer that
  // follows a formula has nothing to move.
  depthLift: {
    consumers: [
      { renderModes: ["points", "flame", "solid"] },
      { glassSubjects: ["points"] },
    ],
    refusals: [
      {
        when: { renderModes: ["glass"] },
        reason:
          "This glass is drawn from a formula, not from plotted points, so it ignores the depth lift.",
      },
    ],
    otherwise: {
      kind: "disabled",
      reason:
        "Surface traces the estimator, not plotted points, so it ignores the depth lift.",
    },
  },
  surfaceTrap: {
    consumers: FORWARD_FORMULAS,
    otherwise: { kind: "hidden" },
  },
  chainTwist: {
    // The twist composes with the escape-time chain AND, since the bulb
    // core's lift, with the lone Mandelbulb render — so its section shows
    // while either is what Surface or Glass draws (Surface's escape4 sessions
    // report kind "escape" — one kind covers both dimensions' chain). The IFS
    // routes disclose the dormancy on the eligibility note, and this section
    // stays hidden beside a subject it cannot touch.
    consumers: FORWARD_FORMULAS,
    otherwise: { kind: "hidden" },
  },
  surfaceCondensation: {
    consumers: [{ renderModes: ["surface"], surfaceKinds: ["ifs"] }],
    otherwise: { kind: "hidden" },
  },
  // A trap as part of the object, on a chain of conformal folds
  // (surface-eligibility-forward.ts's surfaceTrapGeometryRestriction).
  surfaceTrapGeometry: {
    consumers: [
      { renderModes: ["surface"], surfaceKinds: ["escape"] },
      { glassSubjects: ["escape", "escape4"] },
    ],
    otherwise: { kind: "hidden" },
  },
} as const satisfies Record<string, PanelApplicabilitySpec>;

export type PanelApplicabilityId = keyof typeof PANEL_APPLICABILITY_SPECS;

export function resolvePanelApplicability(
  id: PanelApplicabilityId,
  context: PanelContext,
): PanelApplicability {
  const spec: PanelApplicabilitySpec = PANEL_APPLICABILITY_SPECS[id];
  if (matchesPanelConsumers(context, spec.consumers)) {
    return { kind: "enabled" };
  }
  const refusal = spec.refusals?.find(({ when }) =>
    matchesClause(context, when),
  );
  return refusal
    ? { kind: "disabled", reason: refusal.reason }
    : spec.otherwise;
}

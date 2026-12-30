/** Sphere inversion and sphairahedron subjects. Sliders and discrete choices settle differently. */
import { SPHERE_INVERSION_SEED_KINDS } from "../fractal/sphere-inversion";
import {
  defaultSphairahedronBlock,
  sphairahedronFamilyValue,
  sphairahedronFieldRange,
  sphairahedronFieldValue,
  sphairahedronIsFinite,
  withSphairahedronFamily,
  withSphairahedronField,
  withSphairahedronFinite,
  type SphairahedronNumericField,
} from "./sphairahedron-controls";
import type { SphairahedronAuthored } from "../fractal/sphairahedron";
import {
  defaultSphereInversionBlock,
  sphereInversionArrangementValue,
  sphereInversionFieldRange,
  sphereInversionFieldValue,
  sphereInversionSeedKindValue,
  withSphereInversionArrangement,
  withSphereInversionField,
  withSphereInversionSeedKind,
  type SphereInversionNumericField,
} from "./sphere-inversion-controls";
import { setSphereInversion, setSphairahedron } from "./state-subjects";
import { systemIsNonFlat } from "./state-view";
import type { AppState } from "./state-model";
import {
  type ControlEffect,
  type RangeControlSpec,
  type ScalarControlSpec,
  numericControl,
} from "./control-spec-core";

/** A discrete sphere-inversion edit (the enable gesture, the arrangement,
 * the seed kind): the block replaces the cloud's subject wholesale, so
 * Points follows Auto-update AND arms the landing fit — the object is
 * somewhere else (the sphairahedron discrete edits' rule, one family over;
 * the family's own seeds sit near the origin where the placeholder framing
 * already pointed, so the visible defect there is mild, but the fit is
 * owed for correctness with an off-centre seed). The Surface gate
 * re-derives, and syncSphereInversion settles the rest — including the
 * live Surface session's restart. docs/panel-ia.md's record is in
 * sphere-inversion-controls.ts's module doc. */
const sphereInversionEffect: ControlEffect = (_state, fx) => {
  fx.regenerateSubjectFitIfAutoUpdate();
  fx.refreshSurfaceEligibility();
  fx.syncSphereInversion();
};

/** A sphere-inversion slider tick: Points follows Auto-update and the gate
 * re-derives, but Surface waits for the release ({@link
 * sphereInversionCommit}) — a session restart per tick would rebuild the
 * construction's tables (472 KiB for the 600-cell) dozens of times a drag. */
const sphereInversionLiveEffect: ControlEffect = (_state, fx) => {
  fx.regenerateIfAutoUpdate();
  fx.refreshSurfaceEligibility();
};

const sphereInversionCommit: ControlEffect = (_state, fx) => {
  fx.syncSphereInversion();
};

/** The readout text every sphere-inversion slider shares: the number as
 * authored to three decimals (a depth prints as the integer it is). */
function sphereInversionReadout(value: number): string {
  return String(Number(value.toFixed(3)));
}

/** One table-driven sphere-inversion slider. Reads the block through
 * sphere-inversion-controls.ts (a non-number shows the default beside its
 * refusal note) and writes through its absent-means-default rule; with no
 * block present it reads the default and writes nothing. */
function sphereInversionRange(
  id: string,
  labelId: string,
  accessibleLabel: string,
  field: SphereInversionNumericField,
): RangeControlSpec {
  const probe = { arrangement: "oct6" };
  const range = sphereInversionFieldRange(probe, field);
  const value = (s: AppState): number =>
    sphereInversionFieldValue(s.sphereInversion ?? probe, field);
  const write = (s: AppState, next: number): AppState =>
    s.sphereInversion && Number.isFinite(next)
      ? setSphereInversion(
          s,
          withSphereInversionField(s.sphereInversion, field, next),
        )
      : s;
  return {
    kind: "range",
    id,
    label: { id: labelId, text: (s) => sphereInversionReadout(value(s)) },
    numeric: numericControl(
      accessibleLabel,
      range.min,
      range.max,
      range.step,
      value,
      write,
      {
        precision: range.precision,
        ...(field === "depth" ? { enforceStep: true } : {}),
        // The measured public ranges are affordance spans narrower than
        // the resolver's own domains (radius fraction to 1, depth to 32,
        // any positive length), and a shared link or an authored
        // construction can carry values past them — so typed entry widens
        // the span instead of refusing, the sphairahedron J rows' rule one
        // subject over. The widening does not bypass the step grid: depth
        // still enforces whole numbers, now across its full 0..32 domain.
        widenToDraft: true,
        bounds: (s) =>
          sphereInversionFieldRange(s.sphereInversion ?? probe, field),
      },
    ),
    read: (s) => String(value(s)),
    apply: (s, raw) => write(s, Number(raw)),
    effect: sphereInversionLiveEffect,
    commit: sphereInversionCommit,
  };
}

/**
 * A discrete sphairahedron edit (the enable gesture, the family, the
 * finite stance, the Pick action): Points follows Auto-update (the block
 * replaces the cloud's subject and decides the scene's dimension); the
 * Surface gate re-derives; a live Surface session restarts on the slider's
 * RELEASE — the construction is fixed at create (the kernel tables pack
 * from it once), the sphere-inversion timing; syncSphairahedron settles
 * the mode refusals and the dormancy pass.
 */
const sphairahedronEffect: ControlEffect = (_s, fx) => {
  // The discrete edits (enable, family, finite stance) replace the subject
  // wholesale — the landing fit frames the new object (the enable gesture
  // seeds a FINITE cube1 whose sphere sits far from the placeholder
  // transforms' cloud; without the fit both Points and Surface inherit a
  // camera that frames nothing).
  fx.regenerateSubjectFitIfAutoUpdate();
  fx.refreshSurfaceEligibility();
  fx.syncSphairahedron();
};

/** A sphairahedron slider tick: Points follows Auto-update and the gate
 * re-derives, but Surface waits for the release — a session restart per
 * tick would rebuild the construction's tables dozens of times a drag. */
const sphairahedronLiveEffect: ControlEffect = (_s, fx) => {
  fx.regenerateIfAutoUpdate();
  fx.refreshSurfaceEligibility();
};

const sphairahedronCommit: ControlEffect = (_s, fx) => {
  fx.syncSphairahedron();
};

/** One table-driven sphairahedron slider — `sphereInversionRange`'s shape,
 * with the region-scoped DYNAMIC span (bounds re-read per state, so a
 * drag of one modulus re-scopes the other's). */
function sphairahedronRange(
  id: string,
  labelId: string,
  accessibleLabel: string,
  field: SphairahedronNumericField,
): RangeControlSpec {
  const probe: SphairahedronAuthored = { family: "cube1", za: 0.5, zb: 1.0 };
  const blockOf = (s: AppState): SphairahedronAuthored =>
    s.sphairahedron ?? probe;
  const value = (s: AppState): number =>
    sphairahedronFieldValue(blockOf(s), field);
  const write = (s: AppState, next: number): AppState =>
    s.sphairahedron && Number.isFinite(next)
      ? setSphairahedron(
          s,
          withSphairahedronField(s.sphairahedron, field, next),
        )
      : s;
  return {
    kind: "range",
    id,
    label: { id: labelId, text: (s) => sphereInversionReadout(value(s)) },
    numeric: numericControl(
      accessibleLabel,
      // The STATIC span is the probe's own range (the
      // sphereInversionRange discipline): it must admit the DOM
      // attributes' initial value at construction time; the DYNAMIC
      // region-scoped span rides `bounds` and takes over at every sync.
      sphairahedronFieldRange(probe, field).min,
      sphairahedronFieldRange(probe, field).max,
      0.005,
      value,
      write,
      {
        precision: 3,
        bounds: (s) => sphairahedronFieldRange(blockOf(s), field),
        // The J rows' spans are convenience spans around the constructions'
        // everyday scale (sphairahedron-controls.ts); the sphere itself is
        // a FREE parameter of the family — any finite centre and positive
        // radius resolve — so typed entry widens the span instead of
        // refusing (the picker's ladder is scale-relative, so the app's
        // own Choose-sphere button authors values past ±2 routinely). The
        // moduli rows above do NOT widen: their span IS the resolver's
        // valid region, and refusal at entry is honest there.
        ...(field.startsWith("inversion.") ? { widenToDraft: true } : {}),
      },
    ),
    read: (s) => String(value(s)),
    apply: (s, raw) => write(s, Number(raw)),
    effect: sphairahedronLiveEffect,
    commit: sphairahedronCommit,
  };
}

export const SPHERE_INVERSION_CONTROLS: readonly ScalarControlSpec[] = [
  // ——— Sphere inversion: the optional authored subject that replaces the
  // transform system (sphere-inversion-controls.ts carries the panel-IA
  // record and the public ranges). The checkbox adds a showcase's form in
  // the scene's current dimension and removes the block; the selects and
  // sliders write one field each, absent-means-default. ———
  {
    kind: "checkbox",
    id: "sphereInversionEnabledCheckbox",
    read: (s) => s.sphereInversion !== undefined,
    apply: (s, checked) =>
      checked
        ? s.sphereInversion
          ? s
          : setSphereInversion(
              s,
              defaultSphereInversionBlock(systemIsNonFlat(s)),
            )
        : s.sphereInversion
          ? setSphereInversion(s, null)
          : s,
    effect: sphereInversionEffect,
  },
  {
    kind: "select",
    id: "sphereInversionArrangement",
    read: (s) =>
      s.sphereInversion
        ? sphereInversionArrangementValue(s.sphereInversion)
        : "oct6",
    apply: (s, raw) => {
      if (!s.sphereInversion) return s;
      const next = withSphereInversionArrangement(s.sphereInversion, raw);
      return next === s.sphereInversion ? s : setSphereInversion(s, next);
    },
    effect: sphereInversionEffect,
  },
  sphereInversionRange(
    "sphereInversionRadiusSlider",
    "sphereInversionRadiusLabel",
    "Sphere radius",
    "radiusFraction",
  ),
  {
    kind: "select",
    id: "sphereInversionSeedKind",
    read: (s) =>
      s.sphereInversion
        ? sphereInversionSeedKindValue(s.sphereInversion)
        : "ball",
    apply: (s, raw) => {
      if (!s.sphereInversion) return s;
      const kind = SPHERE_INVERSION_SEED_KINDS.find((k) => k === raw);
      if (!kind) return s;
      const next = withSphereInversionSeedKind(s.sphereInversion, kind);
      return next === s.sphereInversion ? s : setSphereInversion(s, next);
    },
    effect: sphereInversionEffect,
  },
  sphereInversionRange(
    "sphereInversionSizeSlider",
    "sphereInversionSizeLabel",
    "Seed radius",
    "size",
  ),
  sphereInversionRange(
    "sphereInversionThicknessSlider",
    "sphereInversionThicknessLabel",
    "Shell half-thickness",
    "thickness",
  ),
  sphereInversionRange(
    "sphereInversionCutRadiusSlider",
    "sphereInversionCutRadiusLabel",
    "Cut radius",
    "cutRadius",
  ),
  sphereInversionRange(
    "sphereInversionCutOffsetSlider",
    "sphereInversionCutOffsetLabel",
    "Cut offset",
    "cutOffset",
  ),
  sphereInversionRange(
    "sphereInversionDepthSlider",
    "sphereInversionDepthLabel",
    "Depth",
    "depth",
  ),
];

export const SPHAIRAHEDRON_CONTROLS: readonly ScalarControlSpec[] = [
  // ——— Sphairahedron: the third subject block — the sphereInversion
  // checkbox's shape (the enable gesture authors the canonical cube made
  // finite by the J picker; presence/absence is the checkbox's alone).
  // The selects and sliders write one field each through the pure controls
  // module, whose moduli spans are the family's valid region scoped
  // dynamically to the other modulus (sphairahedron-controls.ts carries
  // the panel-IA record and the region math). ———
  {
    kind: "checkbox",
    id: "sphairahedronEnabledCheckbox",
    read: (s) => s.sphairahedron !== undefined,
    apply: (s, checked) =>
      checked
        ? s.sphairahedron
          ? s
          : setSphairahedron(s, defaultSphairahedronBlock())
        : s.sphairahedron
          ? setSphairahedron(s, null)
          : s,
    effect: sphairahedronEffect,
  },
  {
    kind: "select",
    id: "sphairahedronFamily",
    read: (s) =>
      s.sphairahedron ? sphairahedronFamilyValue(s.sphairahedron) : "cube1",
    apply: (s, raw) => {
      if (!s.sphairahedron) return s;
      const next = withSphairahedronFamily(s.sphairahedron, raw);
      return next === s.sphairahedron ? s : setSphairahedron(s, next);
    },
    effect: sphairahedronEffect,
  },
  sphairahedronRange(
    "sphairahedronZaSlider",
    "sphairahedronZaLabel",
    "Sphairahedron height zA",
    "za",
  ),
  sphairahedronRange(
    "sphairahedronZbSlider",
    "sphairahedronZbLabel",
    "Sphairahedron height zB",
    "zb",
  ),
  sphairahedronRange(
    "sphairahedronZ2Slider",
    "sphairahedronZ2Label",
    "Sphairahedron prism ball height",
    "z2",
  ),
  {
    kind: "checkbox",
    id: "sphairahedronFiniteCheckbox",
    read: (s) =>
      s.sphairahedron ? sphairahedronIsFinite(s.sphairahedron) : true,
    apply: (s, checked) => {
      if (!s.sphairahedron) return s;
      const next = withSphairahedronFinite(s.sphairahedron, checked);
      return next === s.sphairahedron ? s : setSphairahedron(s, next);
    },
    effect: sphairahedronEffect,
  },
  sphairahedronRange(
    "sphairahedronCxSlider",
    "sphairahedronCxLabel",
    "Inversion sphere centre x",
    "inversion.cx",
  ),
  sphairahedronRange(
    "sphairahedronCySlider",
    "sphairahedronCyLabel",
    "Inversion sphere centre y",
    "inversion.cy",
  ),
  sphairahedronRange(
    "sphairahedronCzSlider",
    "sphairahedronCzLabel",
    "Inversion sphere centre z",
    "inversion.cz",
  ),
  sphairahedronRange(
    "sphairahedronCwSlider",
    "sphairahedronCwLabel",
    "Inversion sphere centre w",
    "inversion.cw",
  ),
  sphairahedronRange(
    "sphairahedronRSlider",
    "sphairahedronRLabel",
    "Inversion sphere radius",
    "inversion.r",
  ),
];

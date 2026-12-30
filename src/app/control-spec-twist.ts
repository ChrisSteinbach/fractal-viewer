/** Rotations and offsets for the escape chain and Menger carve. */
import {
  MENGER_TWIST_DEFAULTS,
  MENGER_TWIST_MAX_LEVELS,
} from "../fractal/menger-twist";
import {
  setChainTwistField,
  setMengerTwist,
  setMengerTwistField,
} from "./state-subjects";
import type { AppState } from "./state-model";
import {
  type ControlEffects,
  type RangeControlSpec,
  type ScalarControlSpec,
  numericControl,
} from "./control-spec-core";

/**
 * The chain twist's edit behavior: document state read at Surface entry,
 * so an edit re-derives the route (a twist can lift a flat document to the
 * 4D chain or refuse a combination) and restarts the session — the
 * symmetry section's restart discipline.
 */
function chainTwistEffect(_s: AppState, fx: ControlEffects): void {
  fx.refreshSurfaceEligibility();
  fx.restartSurfaceRender();
}

/**
 * A Menger-carve slider tick's edit behavior: document state read at every
 * render's entry. Points regenerates (following Auto-update — the tick
 * deforms the carve in place, so the plain form: the subject fit would
 * fight the authoring hand); Surface restarts, its construction fixed at
 * create; Flame/Solid refuse outright, so only their refusal note moves —
 * that is refreshUi's job through syncMengerTwist, which this effect calls
 * for the block-authoring edits (one slider per field).
 */
function mengerTwistEffect(_s: AppState, fx: ControlEffects): void {
  fx.regenerateIfAutoUpdate();
  fx.refreshSurfaceEligibility();
  fx.restartSurfaceRender();
  fx.syncMengerTwist();
}

/** The enable gesture: the checkbox replaces the cloud's subject wholesale
 * (from no subject to the reference carve, or back) — the object is
 * somewhere else, so the landing fit frames it. The sphairahedron discrete
 * edits' rule, one family over; {@link mengerTwistEffect}'s other arms are
 * unchanged. */
function mengerTwistEnabledEffect(_s: AppState, fx: ControlEffects): void {
  fx.regenerateSubjectFitIfAutoUpdate();
  fx.refreshSurfaceEligibility();
  fx.restartSurfaceRender();
  fx.syncMengerTwist();
}

/** Both subjects expose the same ten coordinates. Their defaults, edit
 * effects and removal rules differ. The chain disappears at the identity.
 * Menger keeps its block until unchecked, even for an untwisted sponge.
 * The W rows can promote a flat chain to 4D when the recurrence allows it. */
function twistRanges(
  subject: "chainTwist" | "mengerTwist",
): RangeControlSpec[] {
  const chain = subject === "chainTwist";
  const caption = chain ? "Chain twist" : "Menger carve";
  const setField = chain ? setChainTwistField : setMengerTwistField;
  const effect = chain ? chainTwistEffect : mengerTwistEffect;
  function range(
    suffix: string,
    label: string,
    field: string,
    limit: number,
    read: (s: AppState) => number,
  ): RangeControlSpec {
    const id = subject + suffix;
    const apply = (s: AppState, value: number) => setField(s, field, value);
    return {
      kind: "range",
      id: id + "Slider",
      label: { id: id + "Label", text: (s) => read(s).toFixed(2) },
      numeric: numericControl(
        caption + " " + label,
        -limit,
        limit,
        0.01,
        read,
        apply,
      ),
      read: (s) => String(read(s)),
      apply: (s, raw) => apply(s, Number(raw)),
      effect,
    };
  }

  const axes = ["x", "y", "z"] as const;
  const planes = ["xw", "yw", "zw"] as const;
  return [
    ...axes.map((axis, i) =>
      range(
        "Rotation" + axis.toUpperCase(),
        "rotation " + axis.toUpperCase(),
        "rotation." + axis,
        Math.PI,
        (s) =>
          s[subject]?.rotation?.[i] ??
          (chain ? 0 : MENGER_TWIST_DEFAULTS.rotation[i]),
      ),
    ),
    ...axes.map((axis, i) =>
      range(
        "Offset" + axis.toUpperCase(),
        "offset " + axis.toUpperCase(),
        "offset." + axis,
        2,
        (s) =>
          s[subject]?.offset?.[i] ??
          (chain ? 0 : MENGER_TWIST_DEFAULTS.offset[i]),
      ),
    ),
    ...planes.map((plane) =>
      range(
        plane.toUpperCase(),
        plane.toUpperCase() + " turn",
        "w.rotation." + plane,
        Math.PI,
        (s) => s[subject]?.w?.rotation?.[plane] ?? 0,
      ),
    ),
    range(
      "WOffset",
      "W offset",
      "w.offset",
      2,
      (s) => s[subject]?.w?.offset ?? 0,
    ),
  ];
}

export const TWIST_CONTROLS: readonly ScalarControlSpec[] = [
  ...twistRanges("chainTwist"),
  // ——— Menger carve: the second subject block — the sphereInversion
  // checkbox's shape. Checked authors the DEFAULT block ({} — the family
  // resolver's reference construction: 4 levels, the ~53° Y rotation),
  // unchecked clears it; the sliders merge one field each through
  // setMengerTwistField, whose absent-means-DEFAULT fills keep a displayed
  // family default stable while one axis moves. NO collapse-on-trivial
  // (the chain twist's rule): a trivial twist is the classic sponge — a
  // real object — so presence/absence is the checkbox's alone. ———
  {
    kind: "checkbox",
    id: "mengerTwistEnabledCheckbox",
    read: (s) => s.mengerTwist !== undefined,
    apply: (s, checked) =>
      checked
        ? s.mengerTwist
          ? s
          : setMengerTwist(s, {})
        : s.mengerTwist
          ? setMengerTwist(s, null)
          : s,
    effect: mengerTwistEnabledEffect,
  },
  {
    kind: "range",
    id: "mengerLevelsSlider",
    label: {
      id: "mengerLevelsLabel",
      text: (s) =>
        String(s.mengerTwist?.levels ?? MENGER_TWIST_DEFAULTS.levels),
    },
    numeric: numericControl(
      "Menger carve levels",
      1,
      MENGER_TWIST_MAX_LEVELS,
      1,
      (s) => s.mengerTwist?.levels ?? MENGER_TWIST_DEFAULTS.levels,
      (s, value) => setMengerTwistField(s, "levels", Math.round(value)),
      { enforceStep: true },
    ),
    read: (s) => String(s.mengerTwist?.levels ?? MENGER_TWIST_DEFAULTS.levels),
    apply: (s, raw) =>
      setMengerTwistField(s, "levels", Math.round(Number(raw))),
    effect: mengerTwistEffect,
  },
  ...twistRanges("mengerTwist"),
];

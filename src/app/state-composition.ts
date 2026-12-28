/** Transform, lens, schedule, depth and symmetry edits and the morph input. */
import type { AppState } from "./state-model";
import type { Rng } from "../fractal/rng";
import { appendTransform } from "../fractal/presets";
import { MIN_TRANSFORMS, clampToSpec, PARAM } from "./state-params";
import type {
  Transform,
  SymmetryParams,
  SymmetryPlane,
} from "../fractal/types";
import type { ShapeSpec } from "../fractal/shapes";
import { MAX_SCHEDULE_DEPTH } from "../fractal/chaos-game";
import {
  type CondensationDepthBand,
  resolveCondensationDepthBand,
} from "../fractal/condensation-de";
import { type ResolvedDepthLift, authorDepthLift } from "../fractal/depth-lift";
import type { MorphSystem } from "../fractal/morph";

export function addTransform(
  state: AppState,
  rng: Rng = Math.random,
): AppState {
  return { ...state, transforms: appendTransform(state.transforms, rng) };
}

export function removeTransform(state: AppState): AppState {
  if (state.transforms.length <= MIN_TRANSFORMS) return state;
  const transforms = state.transforms.slice(0, -1);
  // Drop the selection if it pointed at the transform we just removed.
  const selectedTransform =
    state.selectedTransform === state.transforms.length - 1
      ? null
      : state.selectedTransform;
  return { ...state, transforms, selectedTransform };
}

/** Replace the whole system (presets) and return to camera mode. */
export function setTransforms(
  state: AppState,
  transforms: Transform[],
): AppState {
  return { ...state, transforms, selectedTransform: null };
}

/**
 * Update a single transform's geometry, preserving its id. A plain object
 * spread over the patch: every field genuinely PRESENT on `geometry`
 * replaces the transform's own, including `w` (the optional 4D extension,
 * see `WExtension`'s docs). The single editor (`ui.ts`) always
 * emits every other field but includes `w` only when its own working copy is
 * non-empty, so an ordinary edit that never touched the 4D group carries no
 * `w` key at all — this spread then leaves an existing `w` block untouched.
 * Full replacement, never a field-by-field merge, happens only when the
 * caller actually supplies a `w`.
 *
 * The two optional structural-color fields ride the same discipline: the
 * editor emits `colorIndex`/`colorSpeed` only once their sliders have actually
 * been moved, so this spread preserves absence — which is what keeps an
 * unauthored map on its derived palette slot through any other edit.
 * Finish and surfacePattern use the same whole-field replacement: the editor
 * supplies a cloned authored block, or explicit `undefined` when returning to
 * Classic/None so the old optional block is actually cleared by the spread.
 */
export function updateTransform(
  state: AppState,
  index: number,
  geometry: Pick<
    Transform,
    | "position"
    | "rotation"
    | "scale"
    | "weight"
    | "shear"
    | "variations"
    | "w"
    | "colorIndex"
    | "colorSpeed"
    | "opacity"
    | "finish"
    | "surfacePattern"
    | "post"
  >,
): AppState {
  const transforms = state.transforms.map((t, i) =>
    i === index ? { ...t, ...geometry } : t,
  );
  return { ...state, transforms };
}

/** Set or clear one map's condensation-shape emitter. Clearing deletes the
 * optional field outright (rather than storing `undefined`), preserving the
 * document model's absent-means-classic contract for subsequent edits and
 * persistence. */
export function setTransformEmitter(
  state: AppState,
  index: number,
  emitter: ShapeSpec | null,
): AppState {
  const transforms = state.transforms.map((transform, i): Transform => {
    if (i !== index) return transform;
    if (emitter) return { ...transform, emitter };
    const next = { ...transform };
    delete next.emitter;
    return next;
  });
  return { ...state, transforms };
}

/**
 * Enable/replace the final transform, or clear it with `null`. Stored as
 * `undefined` when cleared so it drops out of the persisted snapshot entirely.
 */
export function setFinalTransform(
  state: AppState,
  finalTransform: Transform | null,
): AppState {
  return { ...state, finalTransform: finalTransform ?? undefined };
}

/**
 * Strip one system-B entry to the affine-only shape the schedule stores
 * (`types.ts`'s {@link HybridSchedule}: position/rotation/scale, shear when
 * non-zero, weight when non-1 — no variations, no `w`, no chaos, no
 * color/finish fields). The one strip definition every B producer funnels
 * through ({@link setSchedule} applies it to whatever source the picker
 * chose), so a preset, a saved scene and a current-system snapshot all
 * store the identical vocabulary and `persist.ts`'s affine-only codec leg
 * never meets a field it would drop.
 */
export function stripScheduleTransform(t: Transform, id: number): Transform {
  const stripped: Transform = {
    id,
    position: [...t.position],
    rotation: [...t.rotation],
    scale: [...t.scale],
  };
  if (t.shear && t.shear.some((v) => v !== 0)) stripped.shear = [...t.shear];
  if (t.weight !== undefined && t.weight !== 1) stripped.weight = t.weight;
  return stripped;
}

/**
 * Install/replace the scheduled-hybrid post-word block, or clear it with
 * `null`. THE DOCUMENT RULE LIVES HERE: entries are stripped to affine-only
 * ({@link stripScheduleTransform}), depth floors to an integer and clamps
 * into 1..{@link MAX_SCHEDULE_DEPTH}, and a depth of 0 or below — or an
 * empty B list — stores ABSENT (`undefined`, the classic-removal rule), so
 * the persisted snapshot of an unauthored scene stays byte-identical and
 * `chaos-game.ts`'s `resolveScheduleDepth` can never see a half-formed
 * block from this app's own state.
 */
export function setSchedule(
  state: AppState,
  schedule: { transforms: Transform[]; depth: number } | null,
): AppState {
  if (!schedule || schedule.transforms.length === 0) {
    return { ...state, schedule: undefined };
  }
  const depth = Math.min(
    Math.floor(Number.isFinite(schedule.depth) ? schedule.depth : 0),
    MAX_SCHEDULE_DEPTH,
  );
  if (depth <= 0) return { ...state, schedule: undefined };
  return {
    ...state,
    schedule: {
      transforms: schedule.transforms.map(stripScheduleTransform),
      depth,
    },
  };
}

/**
 * Move the schedule's depth slider: re-installs the current block at the
 * new depth through {@link setSchedule}'s one domain (so 0 removes the
 * block — the classic-removal rule — and out-of-range clamps). A no-op
 * without a block: depth is a property OF the post-word, and there is
 * nothing for a bare depth to mean before a B system is chosen.
 */
export function setScheduleDepth(state: AppState, depth: number): AppState {
  if (!state.schedule) return state;
  return setSchedule(state, { ...state.schedule, depth });
}

/**
 * Set Surface condensation's inclusive word-depth band. Finite endpoints are
 * floored, clamped nonnegative, and sorted by the shared resolver. The full
 * range (0..unbounded) is stored as absence so documents predating the field
 * and documents whose user never narrowed the levels encode identically.
 */
export function setCondensationDepthBand(
  state: AppState,
  band: CondensationDepthBand | null,
): AppState {
  if (!band) return { ...state, condensationDepthBand: undefined };
  const resolved = resolveCondensationDepthBand(band);
  const normalized: CondensationDepthBand = {};
  if (resolved.minDepth > 0) normalized.minDepth = resolved.minDepth;
  if (resolved.maxDepth < Number.MAX_SAFE_INTEGER) {
    normalized.maxDepth = resolved.maxDepth;
  }
  return {
    ...state,
    condensationDepthBand:
      normalized.minDepth === undefined && normalized.maxDepth === undefined
        ? undefined
        : normalized,
  };
}

/**
 * Set the depth lift's amounts: the `z`/`w` offsets (world units) and the
 * `inflateZ`/`inflateW` tilts (radians); an omitted amount is 0. All 0
 * removes the block (`depth-lift.ts`'s authorDepthLift — the classic-removal
 * rule), so a document whose user never moved the controls encodes
 * identically to one predating the field.
 */
export function setDepthLift(
  state: AppState,
  amounts: Partial<ResolvedDepthLift>,
): AppState {
  return { ...state, depthLift: authorDepthLift(amounts) };
}

/**
 * The twist rule — clamp to the spec, cap at the symmetry block's OWN order's
 * last distinct value (`order` twists is a full turn), and store `0` as an
 * ABSENT field — applied to `symmetry`. ONE definition, shared by both setters
 * that can move it: {@link setSymmetryTwist} sets it, and
 * {@link setSymmetryOrder} re-applies it to the twist already stored, since a
 * cap written against the order at the time of the edit stops holding the
 * moment the order moves.
 */
function withSymmetryTwist(
  symmetry: SymmetryParams,
  twist: number,
): SymmetryParams {
  const clamped = Math.min(
    clampToSpec(PARAM.symmetryTwist, twist),
    symmetry.order - 1,
  );
  const { twist: _dropped, ...rest } = symmetry;
  return clamped === 0 ? rest : { ...rest, twist: clamped };
}

/**
 * Set the kaleidoscope's replica count, rounded to the nearest integer and
 * clamped to a sane range, exactly like `setFlameSupersample`. Persists
 * and reshapes the live explorer's point cloud as well as the flame/solid
 * renders — see `AppState.symmetry`.
 *
 * LOWERING THE ORDER RE-CAPS THE TWIST it is already carrying, by
 * the same {@link withSymmetryTwist} rule {@link setSymmetryTwist} applies —
 * absent stays absent, and a twist that caps to `0` DROPS to absent exactly as
 * that setter would leave it. Without this, `{order: 12, twist: 7}` lowered to
 * order 3 kept a twist no twist edit could have produced (the slider's own max
 * is a static `MAX_SYMMETRY_ORDER - 1`, so nothing else recomputes it), which
 * the live chaos game rendered while `persist.ts`'s decoder capped it back to
 * `order - 1` on the way in: the scene on screen and the scene that was
 * saved/shared/reloaded/undone were different attractors.
 */
export function setSymmetryOrder(state: AppState, order: number): AppState {
  const symmetry = {
    ...state.symmetry,
    order: clampToSpec(PARAM.symmetryOrder, order),
  };
  return {
    ...state,
    symmetry: withSymmetryTwist(symmetry, symmetry.twist ?? 0),
  };
}

/**
 * Set the plane the kaleidoscope's copies rotate in. Not clamped — it is
 * an enum (see `fractal/types.ts`'s `SymmetryPlane`), and the UI only offers
 * valid values (persistence validates untrusted input in `decodeScene`), like
 * `setFlamePaletteId`.
 *
 * A `w`-plane makes the system 4D (`affine4.ts`'s `symmetryIsNonFlat`), so
 * this is one of the few settings that can flip `systemIsNonFlat`
 * without touching a transform.
 */
export function setSymmetryPlane(
  state: AppState,
  plane: SymmetryPlane,
): AppState {
  return { ...state, symmetry: { ...state.symmetry, plane } };
}

/**
 * Set the kaleidoscope's twist — the second angle of a 4D double rotation, in
 * sectors (see `SymmetryParams.twist`). Rounded and clamped like
 * {@link setSymmetryOrder}, then additionally capped at the CURRENT order's
 * last distinct value (`order - 1`): `order` twists is a full turn, so higher
 * values only restate lower ones. `0` — a simple rotation — is stored as an
 * ABSENT field, so a system that never twists keeps the exact object shape it
 * had before the field existed.
 *
 * Like {@link setSymmetryPlane}, a nonzero twist makes the system 4D.
 */
export function setSymmetryTwist(state: AppState, twist: number): AppState {
  return { ...state, symmetry: withSymmetryTwist(state.symmetry, twist) };
}

/** A document's morphable system: what `lerpSystem` interpolates, for
 * every morph of a document (a Points morph, a continuous-motion Surface
 * leg and the Timeline panel's verdict on one alike). */
export function morphSystemOf(
  s: Pick<
    AppState,
    | "transforms"
    | "finalTransform"
    | "symmetry"
    | "shapeTrap"
    | "condensationDepthBand"
    | "tiling"
    | "sphairahedron"
    | "chainTwist"
    | "mengerTwist"
  >,
): MorphSystem {
  return {
    transforms: s.transforms,
    finalTransform: s.finalTransform ?? null,
    symmetry: s.symmetry,
    shapeTrap: s.shapeTrap ?? null,
    condensationDepthBand: s.condensationDepthBand ?? null,
    tiling: s.tiling ?? null,
    sphairahedron: s.sphairahedron ?? null,
    chainTwist: s.chainTwist ?? null,
    mengerTwist: s.mengerTwist ?? null,
  };
}

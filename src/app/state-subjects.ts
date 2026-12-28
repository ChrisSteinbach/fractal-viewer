/** Trap, tiling and authored subject blocks, including the 4D twist extensions. */
import type { AppState } from "./state-model";
import type { ShapeTrap, ShapeTrapMode } from "../fractal/types";
import {
  resolveShapeTrap,
  SHAPE_TRAP_GEOMETRY_LEVEL_MAX,
} from "../fractal/shape-trap";
import type { TilingSpec } from "../fractal/tiling";
import type { SphereInversionAuthored } from "../fractal/sphere-inversion";
import {
  type TwistAuthored,
  resolveTwist,
  twistIsTrivial,
} from "../fractal/twist";
import {
  type MengerTwistAuthored,
  MENGER_TWIST_DEFAULTS,
} from "../fractal/menger-twist";
import {
  type SphairahedronAuthored,
  SPHAIRAHEDRON_INVERSION_FIELDS,
} from "../fractal/sphairahedron";

/**
 * Install/replace the shape-trap color/geometry block, or clear it with `null` —
 * `setSchedule`'s shape for the trap. THE NORMALIZATION RULE LIVES
 * HERE (the fold lengths' "dragging back to classic REMOVES the field"
 * rule at block scope): every optional field is stored only away from its
 * classic value — position/rotation away from zero, scale away from 1,
 * mode away from `"min"`, fade away from 0, geometry away from false — and
 * `threshold` is stored only under `"threshold"` mode (it is that mode's
 * own knob). Geometry's inclusive level endpoints are stored only while the
 * mode is on, sorted and resolved through {@link resolveShapeTrap}; the
 * classic all-level band (0..unbounded) stays absent. A trap whose shape has
 * no parts stores ABSENT. Other numeric values are stored without domain
 * clamps: their resolution domain is `shape-trap.ts`'s
 * {@link resolveShapeTrap}, and this writer's job is the
 * absent-means-classic byte-identity of an unauthored field.
 */
export function setShapeTrap(
  state: AppState,
  trap: ShapeTrap | null,
): AppState {
  if (!trap || trap.shape.parts.length === 0) {
    return { ...state, shapeTrap: undefined };
  }
  const normalized: ShapeTrap = { shape: trap.shape };
  const p = trap.position;
  if (p && (p[0] !== 0 || p[1] !== 0 || p[2] !== 0)) {
    normalized.position = [...p];
  }
  const r = trap.rotation;
  if (r && (r[0] !== 0 || r[1] !== 0 || r[2] !== 0)) {
    normalized.rotation = [...r];
  }
  if (
    trap.scale !== undefined &&
    Number.isFinite(trap.scale) &&
    trap.scale !== 1
  ) {
    normalized.scale = trap.scale;
  }
  if (trap.mode === "threshold") {
    normalized.mode = "threshold";
    if (trap.threshold !== undefined && Number.isFinite(trap.threshold)) {
      normalized.threshold = trap.threshold;
    }
  }
  if (
    trap.fade !== undefined &&
    Number.isFinite(trap.fade) &&
    trap.fade !== 0
  ) {
    normalized.fade = trap.fade;
  }
  if (trap.geometry === true) {
    const resolved = resolveShapeTrap(trap);
    normalized.geometry = true;
    if (resolved.geometryLevelMin !== 0) {
      normalized.geometryLevelMin = resolved.geometryLevelMin;
    }
    if (resolved.geometryLevelMax !== SHAPE_TRAP_GEOMETRY_LEVEL_MAX) {
      normalized.geometryLevelMax = resolved.geometryLevelMax;
    }
  }
  return { ...state, shapeTrap: normalized };
}

/** Move one trap pose/mode field: re-installs the current block through
 * {@link setShapeTrap}'s one normalization domain. No-ops without a block
 * — each field is a property OF the trap, meaningless before a shape is
 * chosen (`setScheduleDepth`'s reasoning). */
export function updateShapeTrap(
  state: AppState,
  patch: Partial<Omit<ShapeTrap, "shape">> & { mode?: ShapeTrapMode },
): AppState {
  if (!state.shapeTrap) return state;
  return setShapeTrap(state, { ...state.shapeTrap, ...patch });
}

/**
 * Install/replace the space-tiling block, or clear it with `null` —
 * `setSchedule`'s shape for the tiling block. There is NO
 * normalization domain to own here, unlike {@link setShapeTrap}: finite
 * groups are discrete, lattice cellScale is required rather than defaulted,
 * and a clip's validation lives in `shapes.ts`. A present spec is therefore
 * stored exactly as authored and clearing stores absent.
 */
export function setTiling(
  state: AppState,
  tiling: TilingSpec | null,
): AppState {
  if (!tiling) return { ...state, tiling: undefined };
  return { ...state, tiling };
}

/**
 * Install/replace the sphere-inversion block, or clear it with `null` —
 * {@link setTiling}'s shape. The block is stored AS AUTHORED, with no
 * normalization: the resolver refuses rather than clamps, so a stored block
 * must stay the exact document the refusal note describes.
 */
export function setSphereInversion(
  state: AppState,
  sphereInversion: SphereInversionAuthored | null,
): AppState {
  if (!sphereInversion) return { ...state, sphereInversion: undefined };
  return { ...state, sphereInversion };
}

/**
 * Install/replace the chain-twist block, or clear it with `null` —
 * {@link setSphereInversion}'s shape: stored AS AUTHORED with no
 * normalization, because the resolver refuses rather than clamps and the
 * Surface gate must describe the block the document actually carries. The
 * PANEL's sliders go through `setChainTwistField`, which merges one field
 * into the authored block and collapses the block to absent when the
 * resolved twist is trivial — dragging every value back to neutral is the
 * same edit as clearing, so no document keeps a block that renders
 * nothing.
 */
export function setChainTwist(
  state: AppState,
  chainTwist: TwistAuthored | null,
): AppState {
  if (!chainTwist) return { ...state, chainTwist: undefined };
  return { ...state, chainTwist };
}

/** One twist field's merge-and-collapse edit — the fold-length rows' rule
 * (a length is written once its slider moves; dragging it back to classic
 * removes it) one level up: the field is merged into the authored block
 * (absent fields fill from the shared neutral defaults), and a block whose
 * RESOLVED twist is trivial leaves the document outright. `field` is the
 * dotted path ("rotation.x", "offset.z", "w.rotation.xw",
 * "w.offset"). Refused drafts are kept for the panel to show — the merge
 * never resolves, so a NaN slider value can only keep the block away from
 * the renderer. */
export function setChainTwistField(
  state: AppState,
  field: string,
  value: number,
): AppState {
  if (!Number.isFinite(value)) return state;
  const base: TwistAuthored = { ...(state.chainTwist ?? {}) };
  const [head, mid, leaf] = field.split(".");
  if (head === "w" && mid && leaf === undefined) {
    // w.offset — the fourth offset component.
    const w = { ...base.w, [mid]: value };
    return finishChainTwist(state, { ...base, w });
  }
  if (head === "w" && mid === "rotation" && leaf !== undefined) {
    const rotation = { ...base.w?.rotation, [leaf]: value };
    return finishChainTwist(state, { ...base, w: { ...base.w, rotation } });
  }
  if ((head === "rotation" || head === "offset") && mid !== undefined) {
    const axis = mid;
    const idx = axis === "x" ? 0 : axis === "y" ? 1 : 2;
    const vec = [...(base[head] ?? [0, 0, 0])];
    vec[idx] = value;
    return finishChainTwist(state, { ...base, [head]: vec });
  }
  return state;
}

/** Collapse a trivially-valued block to absent (the shared resolver's own
 * triviality verdict, so the panel's collapse rule and the renderer's
 * absence rule are ONE definition). A refused block stays as authored —
 * the Surface gate discloses the refusal beside it. */
function finishChainTwist(state: AppState, block: TwistAuthored): AppState {
  const resolution = resolveTwist(block);
  if (!resolution.ok) return { ...state, chainTwist: block };
  return twistIsTrivial(resolution.construction)
    ? { ...state, chainTwist: undefined }
    : { ...state, chainTwist: block };
}

/**
 * Install/replace the Menger-carve block, or clear it with `null` —
 * {@link setSphereInversion}'s shape: stored AS AUTHORED with no
 * normalization, because the resolver refuses rather than clamps and the
 * Surface gate must describe the block the document actually carries.
 * DELIBERATELY NO collapse-on-trivial (the chain twist's rule): the block
 * REPLACES the scene's subject, so a trivial twist is the CLASSIC sponge —
 * a real object — and never "renders nothing"; presence/absence belongs
 * to the panel's enabled checkbox alone.
 */
export function setMengerTwist(
  state: AppState,
  mengerTwist: MengerTwistAuthored | null,
): AppState {
  if (!mengerTwist) return { ...state, mengerTwist: undefined };
  return { ...state, mengerTwist };
}

/**
 * Install/replace the sphairahedron block, or clear it with `null` —
 * {@link setMengerTwist}'s shape: stored AS AUTHORED with no normalization,
 * because the resolver refuses rather than clamps and the Surface gate must
 * describe the block the document actually carries. DELIBERATELY NO
 * collapse-on-trivial: the block REPLACES the scene's subject and every
 * present block renders a limit set (an infinite construction is the
 * terrains' presentation, a real object), so presence/absence belongs to
 * the panel's enabled checkbox alone.
 */
export function setSphairahedron(
  state: AppState,
  sphairahedron: SphairahedronAuthored | null,
): AppState {
  if (!sphairahedron) return { ...state, sphairahedron: undefined };
  return { ...state, sphairahedron };
}

/** One sphairahedron field's merge edit — {@link setMengerTwistField}'s
 * dotted-path merge shape. The moduli are SCALARS, so a merge is a plain
 * write: an absent modulus stays absent (still the family default) while
 * another moves, exactly the absent-means-default stability the menger
 * vector fills deliver there. An inversion-sphere component merges into
 * the authored sphere object the block carries, creating it when absent —
 * the sphere is authored explicitly (module doc), so the first component
 * moved authors the object mid-drag; the panel's picker action remains the
 * way a sphere is CHOSEN. Sliders write only when the block is present
 * (the enabled checkbox authors it), so a missing block is a no-op. No
 * collapse: presence is the checkbox's (see {@link setSphairahedron}).
 * `field` is the dotted path ("za", "zb", "z2", "inversion.cx",
 * "inversion.r"). Refused drafts are kept for the panel to show — the
 * merge never resolves, so an out-of-region modulus is still exactly what
 * the gate's note describes. */
export function setSphairahedronField(
  state: AppState,
  field: string,
  value: number,
): AppState {
  if (!Number.isFinite(value)) return state;
  if (!state.sphairahedron) return state;
  const base: SphairahedronAuthored = { ...state.sphairahedron };
  const [head, leaf] = field.split(".");
  if (leaf === undefined) {
    if (head === "za" || head === "zb" || head === "z2") {
      return { ...state, sphairahedron: { ...base, [head]: value } };
    }
    return state;
  }
  if (head === "inversion" && SPHAIRAHEDRON_INVERSION_FIELDS.includes(leaf)) {
    // Copy the sphere object: the reducer contract is immutability, and the
    // block is stored AS AUTHORED — mutating the previous state's inversion
    // in place would corrupt an undo checkpoint's document.
    const raw: unknown = base.inversion;
    const inv: Record<string, unknown> =
      typeof raw === "object" && raw !== null && !Array.isArray(raw)
        ? { ...(raw as Record<string, unknown>) }
        : {};
    inv[leaf] = value;
    return { ...state, sphairahedron: { ...base, inversion: inv } };
  }
  return state;
}

/** One Menger-carve field's merge edit — {@link setChainTwistField}'s
 * dotted-path merge with the family's own absent-means-DEFAULT fills:
 * an absent vector field merges into the family's reference-construction
 * default (the ~53° Y rotation, zero offset), so dragging one axis of a
 * block that displays the family default does not silently zero the axes
 * it did not touch. Sliders write only when the block is present (the
 * enabled checkbox authors it), so a missing block is a no-op. No
 * collapse: presence is the checkbox's (see {@link setMengerTwist}). */
export function setMengerTwistField(
  state: AppState,
  field: string,
  value: number,
): AppState {
  if (!Number.isFinite(value)) return state;
  if (!state.mengerTwist) return state;
  const base: MengerTwistAuthored = { ...state.mengerTwist };
  const [head, mid, leaf] = field.split(".");
  if (head === "levels" && mid === undefined && leaf === undefined) {
    return { ...state, mengerTwist: { ...base, levels: value } };
  }
  if (head === "w" && mid && leaf === undefined) {
    // w.offset — the fourth offset component.
    const w = { ...base.w, [mid]: value };
    return { ...state, mengerTwist: { ...base, w } };
  }
  if (head === "w" && mid === "rotation" && leaf !== undefined) {
    const rotation = { ...base.w?.rotation, [leaf]: value };
    return { ...state, mengerTwist: { ...base, w: { ...base.w, rotation } } };
  }
  if ((head === "rotation" || head === "offset") && mid !== undefined) {
    const axis = mid;
    const idx = axis === "x" ? 0 : axis === "y" ? 1 : 2;
    const vec = [...(base[head] ?? [...MENGER_TWIST_DEFAULTS[head]])];
    vec[idx] = value;
    return { ...state, mengerTwist: { ...base, [head]: vec } };
  }
  return state;
}

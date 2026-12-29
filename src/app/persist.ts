import { CUSTOM_PALETTE_ID, hexToRgb } from "../fractal/palette";
import type { PaletteSelection } from "../fractal/palette";
import { COLOR_MODES, FOUR_D_COLOR_MODES } from "../fractal/types";
import type {
  ColorMode,
  DepthLift,
  FourDColorMode,
  Transform,
} from "../fractal/types";
import {
  BALLOON_PALETTE_IDS,
  BALLOON_PALETTE_INHERIT,
  DEFAULT_BALLOON_PALETTE,
  DEFAULT_BALLOON_RADIUS,
  DEFAULT_BALLOON_TINT,
  DEFAULT_BALLOON_TINT_STRENGTH,
  DEFAULT_FOG_DENSITY,
  DEFAULT_FOG_TINT,
  DEFAULT_FOG_TINT_STRENGTH,
  DEFAULT_FOUR_D_COLOR,
  DEFAULT_RAMP_PALETTE,
  PARAM,
  clampToSpec,
} from "./state";
import { RENDER_STYLES } from "./points-style";
import type { BalloonPaletteSelection, RenderMode } from "./state";
import type { RenderStyle } from "./points-style";
import { sanitizedMode } from "./collection";
import { MAX_TRANSFORMS, resolveFinalColor } from "../fractal/chaos-game";
import type { SphereInversionAuthored } from "../fractal/sphere-inversion";
import { compactGlass, type GlassSettings } from "../fractal/glass-settings";
import type { TwistAuthored } from "../fractal/twist";
import type { MengerTwistAuthored } from "../fractal/menger-twist";
import type { SphairahedronAuthored } from "../fractal/sphairahedron";
import type { CondensationDepthBand } from "../fractal/condensation-de";
import { pureSwirlFinal } from "../fractal/swirl-lens";
import { sceneHasCustomMeshes } from "./scene-mesh-assets";
import type { SceneSnapshot } from "./scene-snapshot";
import { round4 } from "./persist-wire";
import type { EncodedTransform } from "./persist-transforms";
import { decodeTransform, encodeTransform } from "./persist-transforms";
import type { EncodedShapeTrap } from "./persist-subjects";
import {
  decodeChainTwist,
  decodeCondensationDepthBand,
  decodeDepthLift,
  decodeMengerTwist,
  decodeSchedule,
  decodeShapeTrap,
  decodeSphairahedron,
  decodeSphereInversion,
  decodeTiling,
  encodeCondensationDepthBand,
  encodeDepthLift,
  encodeSchedule,
  encodeShapeTrap,
  encodeTiling,
} from "./persist-subjects";
import {
  decodeFlameParams,
  decodeSolidParams,
  decodeSurfaceParams,
  encodeFlameParams,
  encodeSolidParams,
  encodeSurfaceParams,
} from "./persist-renderers";
import type { EncodedPaletteWire } from "./persist-look";
import {
  VALID_PALETTE_IDS,
  decodeBackground,
  decodeCustomPalette,
  decodePositionAxisColors,
  decodeSymmetry,
  encodeBackground,
  encodePaletteWire,
  encodePositionAxisColors,
  encodeSymmetry,
} from "./persist-look";
import {
  decodeCameraPose,
  decodeFourDPose,
  encodeCameraPose,
  encodeFourDPose,
} from "./persist-view";

export { type SceneSnapshot, fromSnapshot, toSnapshot } from "./scene-snapshot";
export { MAX_VARIATION_WEIGHT } from "./persist-variations";
export { CAMERA_TARGET_LIMIT } from "./persist-view";

/**
 * A scene and the renderer to open it in, as a link carries them. The renderer
 * is the sender's request, not part of the scene: {@link encodeScene} never
 * writes it, so no gallery entry, scene file or undo step carries one.
 */
export interface SceneLink {
  scene: SceneSnapshot;
  /** Points when the link does not ask. */
  renderMode: RenderMode;
}

/** The scene a page starts with. */
export interface OpenedScene extends SceneLink {
  /** Whether the address named it: a link, or this page loaded again. False
   * for the last session's, which the browser kept. */
  fromAddress: boolean;
}

/** Injectable browser dependencies; each defaults to its real-global counterpart. */
export interface PersistDeps {
  location?: { hash: string; pathname?: string; search?: string };
  storage?: Pick<Storage, "getItem" | "setItem">;
  history?: Pick<History, "replaceState">;
}

const STORAGE_KEY = "fractal-viewer:scene";

// Built FROM the const-array unions so the runtime guard can never drift from
// the type: adding a value to COLOR_MODES / RENDER_STYLES grows these sets too,
// while a removed value stops compiling everywhere it is referenced. The sets
// still match exactly — unknown values are rejected just as before.

/** Exact set of valid ColorMode values for strict validation of untrusted input. */
const VALID_COLOR_MODES = new Set<string>(COLOR_MODES);

/** Exact set of valid FourDColorMode values. */
const VALID_FOUR_D_COLOR_MODES = new Set<string>(FOUR_D_COLOR_MODES);

/** Exact set of valid RenderStyle values. */
const VALID_RENDER_STYLES = new Set<string>(RENDER_STYLES);

/** Exact balloon vocabulary, including Inherit/Custom but excluding legacy. */
const VALID_BALLOON_PALETTE_IDS = new Set<string>(BALLOON_PALETTE_IDS);

function toBase64url(s: string): string {
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
}

function fromBase64url(s: string): string {
  // Restore the stripped `=` padding before handing to atob.
  const padded = s + "=".repeat((4 - (s.length % 4)) % 4);
  return atob(padded.replace(/-/g, "+").replace(/_/g, "/"));
}

/**
 * Produce a compact, URL-safe `v1=<base64url>` string for `s`. Floats are
 * rounded to 4 decimal places, except geometry in a scene with a pure swirl
 * final (its radius admission must survive reload) and the camera and 4D
 * view framing, which is written at full precision so a reloaded frame
 * reproduces the sender's. Transform ids are omitted
 * and reassigned from the array index on decode.
 */
export function encodeScene(s: SceneSnapshot): string {
  return encodePayload(scenePayload(s));
}

/**
 * {@link encodeScene}'s string for a link. The renderer rides in the same
 * payload as one more key, `openIn`, which every version without it skips: a
 * visitor whose browser still runs one gets the scene in Points. A link that
 * asks for Points, where every link opens, is the plain scene byte for byte.
 */
export function encodeLink({ scene, renderMode }: SceneLink): string {
  const payload = scenePayload(scene);
  return encodePayload(
    renderMode === "points" ? payload : { ...payload, openIn: renderMode },
  );
}

function encodePayload(payload: object): string {
  return "v1=" + toBase64url(JSON.stringify(payload));
}

function scenePayload(s: SceneSnapshot): object {
  // A swirl lens's admitted radius depends on the final affine AND on the
  // raw ball derived from base maps, fold lengths, emitters and scheduled B.
  // Decimal rounding can push a valid endpoint over the cap after reload.
  const geometryNumber =
    s.finalTransform && pureSwirlFinal(s.finalTransform)
      ? (value: number): number => value
      : round4;
  const payload: {
    transforms: EncodedTransform[];
    finalTransform?: EncodedTransform;
    schedule?: ReturnType<typeof encodeSchedule>;
    condensationDepthBand?: CondensationDepthBand;
    depthLift?: DepthLift;
    shapeTrap?: EncodedShapeTrap;
    tiling?: ReturnType<typeof encodeTiling>;
    sphereInversion?: SphereInversionAuthored;
    glass?: GlassSettings;
    chainTwist?: TwistAuthored;
    mengerTwist?: MengerTwistAuthored;
    sphairahedron?: SphairahedronAuthored;
    numPoints: number;
    pointSize: number;
    colorMode: ColorMode;
    colorGamma: number;
    rampPaletteId: PaletteSelection;
    fourDColor: FourDColorMode;
    fourDDepthFade: boolean;
    renderStyle: RenderStyle;
    showGuides: boolean;
    flame: ReturnType<typeof encodeFlameParams>;
    solid: ReturnType<typeof encodeSolidParams>;
    surface: ReturnType<typeof encodeSurfaceParams>;
    symmetry: ReturnType<typeof encodeSymmetry>;
    glowBrightness: number;
    balloonEcho: boolean;
    balloonRadius: number;
    balloonPaletteId?: BalloonPaletteSelection;
    balloonCustomPalette?: EncodedPaletteWire;
    balloonTint: string;
    balloonTintStrength: number;
    fogDensity: number;
    fogTint: string;
    fogTintStrength: number;
    groundPlane: boolean;
    composedLook?: true;
    background?: ReturnType<typeof encodeBackground>;
    customPalette?: EncodedPaletteWire;
    positionAxisColors?: ReturnType<typeof encodePositionAxisColors>;
    camera?: ReturnType<typeof encodeCameraPose>;
    fourD?: ReturnType<typeof encodeFourDPose>;
  } = {
    // The base count rides along for the chaos row's non-triviality test —
    // see encodeTransform's chaos paragraph. The finalTransform call below
    // deliberately omits it (a lens never carries a row).
    transforms: s.transforms.map((t) =>
      encodeTransform(t, s.transforms.length, geometryNumber),
    ),
    numPoints: s.numPoints,
    pointSize: round4(s.pointSize),
    colorMode: s.colorMode,
    // Always written, like glowBrightness — a small, always-present setting,
    // not a per-transform optional feature like finalTransform/weight/shear.
    colorGamma: round4(s.colorGamma),
    // Always written, like colorGamma above — even while a color
    // mode it doesn't affect is active, where it is inert exactly the way
    // colorGamma is.
    rampPaletteId: s.rampPaletteId,
    // Always written for the same reason — even for a flat system, where it
    // is inert exactly the way colorMode is inert for a non-flat one.
    fourDColor: s.fourDColor,
    // Always written, exactly like fourDColor above.
    fourDDepthFade: s.fourDDepthFade,
    renderStyle: s.renderStyle,
    showGuides: s.showGuides,
    // Always written, like numPoints/pointSize (not conditionally omitted
    // like finalTransform/weight/shear): it is a small, always-present
    // settings block, not a per-transform optional feature.
    flame: encodeFlameParams(s.flame),
    solid: encodeSolidParams(s.solid),
    surface: encodeSurfaceParams(s.surface),
    symmetry: encodeSymmetry(s.symmetry),
    // Always written, like symmetry — a small, always-present setting, not a
    // per-transform optional feature like finalTransform/weight/shear.
    glowBrightness: round4(s.glowBrightness),
    // Always written, like glowBrightness just above — NOT
    // conditionally omitted at the pristine default the way `background`
    // is below: there is no document predating the pair whose meaning depends
    // on this field's absence (unlike background's aerial-coupling
    // legacy), so the simpler always-written rule applies and a
    // false/DEFAULT_BALLOON_RADIUS pair costs nothing to carry. The `??`
    // fallbacks only matter for a hand-built SceneSnapshot that skipped
    // toSnapshot (which always supplies both) — see toSnapshot's own note.
    balloonEcho: s.balloonEcho ?? false,
    balloonRadius: round4(s.balloonRadius ?? DEFAULT_BALLOON_RADIUS),
    // Always written, the identical balloonRadius shape just
    // above — the `??` fallbacks only matter for a hand-built SceneSnapshot
    // that skipped toSnapshot. balloonTint is a hex string already (no
    // rounding); balloonTintStrength rounds like every other float in this
    // payload.
    balloonTint: s.balloonTint ?? DEFAULT_BALLOON_TINT,
    balloonTintStrength: round4(
      s.balloonTintStrength ?? DEFAULT_BALLOON_TINT_STRENGTH,
    ),
    // Always written, like balloonRadius just above — the `??`
    // fallback only matters for a hand-built SceneSnapshot that skipped
    // toSnapshot (which always supplies it).
    fogDensity: round4(s.fogDensity ?? DEFAULT_FOG_DENSITY),
    // Always written, the identical fogDensity shape just above —
    // the `??` fallbacks only matter for a hand-built SceneSnapshot that
    // skipped toSnapshot. fogTint is a hex string already (no rounding);
    // fogTintStrength rounds like every other float in this payload.
    fogTint: s.fogTint ?? DEFAULT_FOG_TINT,
    fogTintStrength: round4(s.fogTintStrength ?? DEFAULT_FOG_TINT_STRENGTH),
    // Always written, like fogTintStrength just above — the `??`
    // fallback only matters for a hand-built SceneSnapshot that skipped
    // toSnapshot (which always supplies it). A boolean, so no rounding.
    groundPlane: s.groundPlane ?? false,
    ...(s.composedLook ? { composedLook: true as const } : {}),
  };
  const background = encodeBackground(s.background, s.renderStyle);
  if (background) payload.background = background;
  const condensationDepthBand = encodeCondensationDepthBand(
    s.condensationDepthBand,
  );
  if (condensationDepthBand) {
    payload.condensationDepthBand = condensationDepthBand;
  }
  const depthLift = encodeDepthLift(s.depthLift, geometryNumber);
  if (depthLift) payload.depthLift = depthLift;
  // Written only when present, so lens-free systems keep their short URLs.
  if (s.finalTransform)
    payload.finalTransform = encodeTransform(
      s.finalTransform,
      undefined,
      geometryNumber,
      resolveFinalColor(null).speed,
    );
  const schedule = encodeSchedule(s.schedule, geometryNumber);
  if (schedule) payload.schedule = schedule;
  const shapeTrap = encodeShapeTrap(s.shapeTrap);
  if (shapeTrap) payload.shapeTrap = shapeTrap;
  const tiling = encodeTiling(s.tiling);
  if (tiling) payload.tiling = tiling;
  // The sphere-inversion block, written only when present and VERBATIM:
  // its lengths are never round4'd (a rounded radius fraction or seed size
  // can move a document across a resolver refusal) and a refused block's
  // unknown keys ride along untouched (decodeSphereInversion's contract).
  if (s.sphereInversion !== undefined && s.sphereInversion !== null) {
    payload.sphereInversion = s.sphereInversion;
  }
  const glass = compactGlass(s.glass);
  if (glass) payload.glass = glass;
  // The chain-twist block, written only when present and VERBATIM — the
  // sphere-inversion reasoning again: no rounding, refused blocks' unknown
  // keys ride along untouched (decodeChainTwist's contract).
  if (s.chainTwist !== undefined && s.chainTwist !== null) {
    payload.chainTwist = s.chainTwist;
  }
  // The Menger-carve block, written only when present and VERBATIM — the
  // chain-twist reasoning again (decodeMengerTwist's contract).
  if (s.mengerTwist !== undefined && s.mengerTwist !== null) {
    payload.mengerTwist = s.mengerTwist;
  }
  // The sphairahedron block, written only when present and VERBATIM — the
  // chain-twist reasoning again (decodeSphairahedron's contract).
  if (s.sphairahedron !== undefined && s.sphairahedron !== null) {
    payload.sphairahedron = s.sphairahedron;
  }
  // Written only when present, like finalTransform above — never-authored
  // scenes keep their short URLs. Encoded as hex (per-stop strings for an
  // authored gradient, one concatenated ramp string for an imported one) for
  // URL compactness — see encodePaletteWire for the two forms' rationale.
  if (s.customPalette)
    payload.customPalette = encodePaletteWire(s.customPalette);
  // Inherit is the compact, legacy-preserving default. The independently
  // authored payload is still written whenever valid, even while dormant.
  if (
    (s.balloonPaletteId ?? DEFAULT_BALLOON_PALETTE) !== DEFAULT_BALLOON_PALETTE
  ) {
    payload.balloonPaletteId = s.balloonPaletteId;
  }
  if (s.balloonCustomPalette) {
    payload.balloonCustomPalette = encodePaletteWire(s.balloonCustomPalette);
  }
  // Written only when present, like customPalette above — the legacy
  // identity is expressed by absence (see AppState.positionAxisColors),
  // so never-customized scenes stay byte-identical.
  if (s.positionAxisColors) {
    payload.positionAxisColors = encodePositionAxisColors(s.positionAxisColors);
  }
  if (s.camera) payload.camera = encodeCameraPose(s.camera);
  if (s.fourD) payload.fourD = encodeFourDPose(s.fourD);
  return payload;
}

/**
 * Decode a link: its scene, and the renderer it asks for. A request this
 * version does not know opens in Points like none at all. `null` for anything
 * {@link decodeScene} rejects; like it, never throws.
 */
export function decodeLink(raw: string): SceneLink | null {
  const scene = decodeScene(raw);
  if (!scene) return null;
  // decodeScene has read this same payload, so reading it again cannot fail.
  const { openIn } = JSON.parse(fromBase64url(raw.slice(3))) as {
    openIn?: unknown;
  };
  return { scene, renderMode: sanitizedMode(openIn) ?? "points" };
}

/**
 * Decode a raw `v1=<base64url>` string into a SceneSnapshot, or `null` for
 * anything malformed. This is the robustness boundary for untrusted input —
 * it must never throw.
 *
 * Validates strictly: requires the `v1=` prefix; 1..MAX_TRANSFORMS transforms
 * each with valid Vec3 fields; an optional finalTransform validated the same
 * way; exact colorMode / renderStyle matches. Clamps numPoints to
 * [0, {@link MAX_NUM_POINTS}] (the 0 floor is the deliberate data floor,
 * wider than the UI slider — see PARAM.numPoints in state.ts), pointSize to
 * [{@link MIN_POINT_SIZE}, {@link MAX_POINT_SIZE}], flame.exposure to
 * [{@link MIN_FLAME_EXPOSURE},
 * {@link MAX_FLAME_EXPOSURE}], flame.iterations to
 * [{@link MIN_FLAME_ITERATIONS}, {@link MAX_FLAME_ITERATIONS}], flame.gamma to
 * [{@link MIN_FLAME_GAMMA}, {@link MAX_FLAME_GAMMA}], flame.vibrancy to
 * [{@link MIN_FLAME_VIBRANCY}, {@link MAX_FLAME_VIBRANCY}], flame.supersample
 * to [{@link MIN_FLAME_SUPERSAMPLE}, {@link MAX_FLAME_SUPERSAMPLE}],
 * flame.estimatorRadius to [{@link MIN_ESTIMATOR_RADIUS},
 * {@link MAX_ESTIMATOR_RADIUS}], flame.estimatorMinimumRadius to
 * [{@link MIN_ESTIMATOR_MINIMUM_RADIUS}, {@link MAX_ESTIMATOR_MINIMUM_RADIUS}],
 * and flame.estimatorCurve to [{@link MIN_ESTIMATOR_CURVE},
 * {@link MAX_ESTIMATOR_CURVE}]. An unknown/missing flame.paletteId falls back
 * to {@link DEFAULT_FLAME_PALETTE} (see {@link decodeFlameParams});
 * rampPaletteId follows the identical quiet-fallback shape at the
 * top level, falling back to {@link DEFAULT_RAMP_PALETTE} instead. Likewise,
 * symmetry.order clamps to [{@link MIN_SYMMETRY_ORDER},
 * {@link MAX_SYMMETRY_ORDER}] and an
 * unrecognized/missing symmetry.plane falls back to `"xz"` (the plane the
 * legacy default axis `"y"` named), and symmetry.twist clamps into
 * `[0, order)` — none of these ever
 * rejects the scene on malformed input (see {@link decodeSymmetry}). Same
 * spirit for glowBrightness: it clamps to [{@link MIN_GLOW_BRIGHTNESS},
 * {@link MAX_GLOW_BRIGHTNESS}], falling back to
 * {@link DEFAULT_GLOW_BRIGHTNESS} when absent or non-finite rather than
 * rejecting the scene. colorGamma follows the identical contract:
 * clamps to [{@link MIN_COLOR_GAMMA}, {@link MAX_COLOR_GAMMA}], falling back
 * to {@link DEFAULT_COLOR_GAMMA} when absent or non-finite rather than
 * rejecting the scene. fourDColor is enum-shaped like symmetry.plane
 * and shares its quiet fallback: absent or unrecognized values become
 * {@link DEFAULT_FOUR_D_COLOR}, never a rejection. fourDDepthFade
 * follows showGuides's boolean-coercion contract: any truthy value is on,
 * and absent coerces to off — the default.
 *
 * customPalette is the one user-authored gradient slot: optional
 * like finalTransform rather than always-present like flame/solid/symmetry,
 * and never rejects the scene — absent, malformed, or an out-of-range stop
 * count all quietly decode to `undefined` (see {@link decodeCustomPalette}),
 * the same cosmetic-field spirit as glowBrightness/colorGamma. Consequently,
 * all five primary palette selections accept the `"custom"` id only when a
 * valid customPalette payload actually decoded alongside it; a `"custom"`
 * selection with nothing to back it falls back to that consumer's default
 * exactly like any other unrecognized id (see {@link decodeFlameParams},
 * {@link decodeSurfaceParams}, and {@link decodeBackground}).
 *
 * positionAxisColors follows the identical quiet-fallback contract:
 * absent or malformed decodes to `undefined` — the legacy axis mapping —
 * never a rejection.
 *
 * camera is the optional orbit-camera pose (see {@link CameraPose}).
 * Its policy is stricter than customPalette's in one way (no `Number(x)`
 * string coercion — see {@link decodeCameraPose}) but the same in spirit:
 * absent or malformed NEVER rejects the scene, it just decodes to
 * `undefined`, same as customPalette above.
 *
 * fourD is the optional 4D view pose — the tumble rotor plus the
 * soft w-slice window (see {@link FourDPose}), the 4D sibling of `camera`
 * just above. Same policy as `camera`, including its stricter no-coercion
 * stance on the numeric fields (see {@link decodeFourDPose}): absent or
 * malformed never rejects the scene, it just decodes to `undefined`. Its
 * one tolerant field is `sliceThickness`, which defaults to 0
 * rather than dropping the pose — every document written before that
 * slider existed lacks the key entirely.
 *
 * balloonEcho / balloonRadius follow camera/fourD's exact
 * quiet-drop contract — a malformed value (balloonEcho not literally a
 * boolean, balloonRadius not finite) decodes to `undefined` rather than
 * rejecting the scene — with one difference: unlike camera/fourD, both
 * fields DO have a real `AppState` counterpart, so `undefined` here is not
 * the final answer. balloonRadius additionally clamps into
 * {@link PARAM}.balloonRadius's range like any other PARAM-backed numeric
 * field. `fromSnapshot` (not this function) supplies the true defaults —
 * `false` / {@link DEFAULT_BALLOON_RADIUS} — for whichever comes back
 * `undefined`, so a link predating the pair decodes here with both fields
 * absent and still boots with the balloon off, exactly as it always did.
 *
 * balloonTint/balloonTintStrength are `balloonRadius`'s tint-pair
 * siblings, same never-rejects contract: `balloonTintStrength` coerces/
 * clamps into {@link PARAM}.balloonTintStrength's range exactly like
 * `fogTintStrength` clamps into `PARAM.fogTintStrength`; `balloonTint` must
 * be a string matching the `#rrggbb` hex pattern ({@link hexToRgb} is the
 * validator, reused from `fogTint`'s own field below) or it decodes to
 * `undefined`. `fromSnapshot` supplies {@link DEFAULT_BALLOON_TINT} /
 * {@link DEFAULT_BALLOON_TINT_STRENGTH}, so a link predating the tint pair
 * decodes with the pair absent and still boots with the shell untinted,
 * reproducing today's balloon rendering exactly.
 *
 * fogDensity follows the identical quiet-drop/clamp contract as
 * balloonRadius just above: coerce, reject non-finite to `undefined`, clamp
 * a finite value into {@link PARAM}.fogDensity's range, never rejecting the
 * scene. `fromSnapshot` supplies the true default, {@link
 * DEFAULT_FOG_DENSITY}, so a link predating the fog controls decodes here
 * with the field absent and still boots at density 1, reproducing the fixed
 * fog exactly.
 *
 * fogTint/fogTintStrength are `fogDensity`'s atmosphere-pair
 * siblings, same never-rejects contract: `fogTintStrength` coerces/clamps
 * into {@link PARAM}.fogTintStrength's range exactly like `fogDensity`;
 * `fogTint` must be a string matching the `#rrggbb` hex pattern ({@link
 * hexToRgb} is the validator, reused from `background`'s custom stops) or
 * it decodes to `undefined`. `fromSnapshot` supplies {@link DEFAULT_FOG_TINT}
 * / {@link DEFAULT_FOG_TINT_STRENGTH}, so a link predating the fog controls
 * decodes with the pair absent and still boots untinted, reproducing today's
 * fog exactly.
 *
 * groundPlane follows `balloonEcho`'s exact quiet-drop contract:
 * it requires a REAL boolean (no `Boolean(x)` coercion — a stray truthy
 * value must not silently turn the floor on), and a malformed or absent
 * value decodes to `undefined` rather than rejecting the scene.
 * `fromSnapshot` supplies the true default, `false`, so a link predating
 * the ground plane decodes here with the field absent and still boots with
 * the floor off, exactly as it always rendered.
 *
 * composedLook is kept only as a literal `true`; anything else is absent.
 */
export function decodeScene(raw: string): SceneSnapshot | null {
  if (!raw.startsWith("v1=")) return null;

  try {
    const parsed: unknown = JSON.parse(fromBase64url(raw.slice(3)));
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
      return null;

    const o = parsed as Record<string, unknown>;

    // Transforms: 1..MAX_TRANSFORMS entries, each with three Vec3 fields. ----
    const rawTransforms: unknown = o.transforms;
    if (!Array.isArray(rawTransforms)) return null;
    if (rawTransforms.length < 1 || rawTransforms.length > MAX_TRANSFORMS)
      return null;

    const transforms: Transform[] = [];
    for (let i = 0; i < rawTransforms.length; i++) {
      const decoded = decodeTransform(rawTransforms[i], i);
      if (decoded === null) return null;
      transforms.push(decoded);
    }

    // finalTransform: optional. Present ⇒ must validate like any transform (its
    // id is irrelevant, so 0); a malformed lens rejects the whole scene, exactly
    // as a malformed transform does. Absent/null stays undefined ⇒ no lens.
    let finalTransform: Transform | undefined;
    if (o.finalTransform !== undefined && o.finalTransform !== null) {
      const decoded = decodeTransform(o.finalTransform, 0);
      if (decoded === null) return null;
      finalTransform = decoded;
    }

    // schedule: optional scheduled-hybrid block — quiet whole-block
    // fallback through its dedicated affine-only leg, never rejecting the
    // scene; see decodeSchedule.
    const schedule = decodeSchedule(o.schedule);

    const condensationDepthBand = decodeCondensationDepthBand(
      o.condensationDepthBand,
    );

    // depthLift: optional — quiet whole-block fallback; see decodeDepthLift.
    const depthLift = decodeDepthLift(o.depthLift);

    // shapeTrap: optional shape-trap color block — quiet whole-block
    // fallback, never rejecting the scene; see decodeShapeTrap.
    const shapeTrap = decodeShapeTrap(o.shapeTrap);

    // tiling: optional space-tiling block — quiet whole-block fallback,
    // never rejecting the scene; see decodeTiling.
    const tiling = decodeTiling(o.tiling);

    // sphereInversion: optional block — any plain JSON object is kept
    // verbatim, refused or not; see decodeSphereInversion.
    const sphereInversion = decodeSphereInversion(o.sphereInversion);

    const glass = compactGlass(o.glass);

    // chainTwist: optional block — same verbatim discipline; see
    // decodeChainTwist.
    const chainTwist = decodeChainTwist(o.chainTwist);

    // mengerTwist: optional block — same verbatim discipline; see
    // decodeMengerTwist.
    const mengerTwist = decodeMengerTwist(o.mengerTwist);

    // sphairahedron: optional block — same verbatim discipline; see
    // decodeSphairahedron.
    const sphairahedron = decodeSphairahedron(o.sphairahedron);

    // colorMode / renderStyle: exact known-string matches only. ---------------
    const { colorMode, renderStyle } = o;
    if (typeof colorMode !== "string" || !VALID_COLOR_MODES.has(colorMode))
      return null;
    if (
      typeof renderStyle !== "string" ||
      !VALID_RENDER_STYLES.has(renderStyle)
    )
      return null;

    // numPoints: coerce, reject non-finite, clamp into PARAM.numPoints —
    // whose floor is 0 (a shared link may carry an empty-to-huge cloud),
    // deliberately BELOW the UI slider's own MIN_NUM_POINTS (1000) floor, so a
    // crafted sub-1000 count survives decode the way an off-detent iteration
    // count does. See PARAM.numPoints's doc in state.ts. -----------------------
    const rawNumPoints = Number(o.numPoints);
    if (!Number.isFinite(rawNumPoints)) return null;
    const numPoints = clampToSpec(PARAM.numPoints, rawNumPoints);

    // pointSize: coerce, reject non-finite, clamp into PARAM.pointSize
    // ([MIN_POINT_SIZE, MAX_POINT_SIZE]). ------------------------------------
    const rawPointSize = Number(o.pointSize);
    if (!Number.isFinite(rawPointSize)) return null;
    const pointSize = clampToSpec(PARAM.pointSize, rawPointSize);

    // customPalette: decoded BEFORE every primary palette selection so each
    // one's logic can tell whether a "custom" selection actually has a
    // payload to back it. Never rejects the scene — see decodeCustomPalette.
    const customPalette = decodeCustomPalette(o.customPalette);

    // Balloon Custom is an independent authored slot. Decode it regardless of
    // the active selection so valid dormant stops survive a compact round trip.
    const balloonCustomPalette = decodeCustomPalette(o.balloonCustomPalette);
    const balloonPaletteId: BalloonPaletteSelection =
      typeof o.balloonPaletteId === "string" &&
      VALID_BALLOON_PALETTE_IDS.has(o.balloonPaletteId) &&
      (o.balloonPaletteId !== CUSTOM_PALETTE_ID ||
        balloonCustomPalette !== undefined)
        ? (o.balloonPaletteId as BalloonPaletteSelection)
        : BALLOON_PALETTE_INHERIT;

    // positionAxisColors: the position color mode's custom axis
    // colors. Never rejects the scene — see decodePositionAxisColors.
    const positionAxisColors = decodePositionAxisColors(o.positionAxisColors);

    // flame/solid/surface: an absent block defaults quietly;
    // present-but-malformed rejects the whole scene. A "custom" paletteId is
    // honored only when customPalette (above) actually decoded.
    const flame = decodeFlameParams(o.flame, customPalette !== undefined);
    if (flame === null) return null;
    const solid = decodeSolidParams(o.solid, customPalette !== undefined);
    if (solid === null) return null;
    const surface = decodeSurfaceParams(o.surface, customPalette !== undefined);
    if (surface === null) return null;

    // symmetry: never rejects — a missing block or malformed field quietly
    // falls back to its default. See decodeSymmetry.
    const symmetry = decodeSymmetry(o.symmetry);

    // glowBrightness: manual override on top of the glow render's
    // density-adaptive auto-exposure (see exposure.ts's glowExposure). Like
    // symmetry.order, an absent or non-finite value falls back to the
    // neutral default (1) rather than rejecting the scene — a brightness
    // override is a cosmetic tweak, not structural data worth losing an
    // otherwise-valid shared link over. A finite-but-out-of-range value
    // clamps instead.
    let glowBrightness = PARAM.glowBrightness.default;
    const rawGlowBrightness = Number(o.glowBrightness);
    if (Number.isFinite(rawGlowBrightness)) glowBrightness = rawGlowBrightness;
    glowBrightness = clampToSpec(PARAM.glowBrightness, glowBrightness);

    // colorGamma: color-contrast exponent for the height/radius/
    // position color modes (see color.ts's colorModeUsesGamma). Same
    // never-rejects contract as glowBrightness just above — a contrast tweak
    // is cosmetic, not worth losing a shared link over.
    let colorGamma = PARAM.colorGamma.default;
    const rawColorGamma = Number(o.colorGamma);
    if (Number.isFinite(rawColorGamma)) colorGamma = rawColorGamma;
    colorGamma = clampToSpec(PARAM.colorGamma, colorGamma);

    // fourDColor: how the 4D projection colors points. Same quiet-
    // fallback contract as symmetry.plane / flame.paletteId, NOT colorMode's
    // strict reject: an absent or unrecognized value falls back to the
    // default blue/orange ramp — a 4D palette choice is cosmetic, not worth
    // losing an otherwise-valid shared link over.
    const fourDColor: FourDColorMode =
      typeof o.fourDColor === "string" &&
      VALID_FOUR_D_COLOR_MODES.has(o.fourDColor)
        ? (o.fourDColor as FourDColorMode)
        : DEFAULT_FOUR_D_COLOR;

    // rampPaletteId: the height/radius ramps' gradient palette. The
    // same quiet-fallback shape as flame.paletteId / solid.paletteId (see
    // decodeFlameParams): absent or unknown falls back to "legacy" — the
    // built-in ramps — and "custom" is honored only alongside the valid
    // decoded customPalette payload above.
    const rampPaletteId: PaletteSelection =
      typeof o.rampPaletteId === "string" &&
      (VALID_PALETTE_IDS.has(o.rampPaletteId) ||
        (o.rampPaletteId === CUSTOM_PALETTE_ID && customPalette !== undefined))
        ? (o.rampPaletteId as PaletteSelection)
        : DEFAULT_RAMP_PALETTE;

    // background: never rejects — absent, malformed, or unknown
    // falls back to the LEGACY resolution (haze under the aerial style, dark
    // otherwise), which is also the legacy migration. Safe to key on
    // renderStyle here: it was strictly validated above. See
    // decodeBackground.
    const background = decodeBackground(
      o.background,
      renderStyle === "aerial",
      customPalette !== undefined,
    );

    // camera: the optional orbit-camera pose. Never rejects the
    // scene — a malformed or absent value quietly decodes to undefined,
    // exactly like customPalette above. See decodeCameraPose.
    const camera = decodeCameraPose(o.camera);

    // fourD: the optional 4D view pose (tumble rotor + soft
    // w-slice). Never rejects the scene — a malformed or absent value
    // quietly decodes to undefined, exactly like camera above. See
    // decodeFourDPose.
    const fourD = decodeFourDPose(o.fourD);

    // balloonEcho / balloonRadius: the balloon pair, persisted
    // by the balloon's own "mode persists" rule. Same quiet-fallback
    // policy as camera/fourD just above — malformed or absent drops ONLY
    // the field to undefined, never the whole scene — but no sub-object to
    // open, so no dedicated decodeX helper: balloonEcho requires a REAL
    // boolean (camera/fourD's no-coercion stance, not showGuides-style
    // Boolean(x) truthiness — a stray truthy value must not silently turn
    // the balloon on), and balloonRadius coerces and clamps like every
    // other PARAM-backed numeric field (numPoints/pointSize above), never
    // rejecting the scene the way a transform field would. Neither
    // supplies its own true default here — false / DEFAULT_BALLOON_RADIUS
    // is fromSnapshot's job (see its own doc) — so both stay undefined
    // when absent or malformed, exactly like camera/fourD.
    const balloonEcho: boolean | undefined =
      typeof o.balloonEcho === "boolean" ? o.balloonEcho : undefined;
    const rawBalloonRadius = Number(o.balloonRadius);
    const balloonRadius: number | undefined = Number.isFinite(rawBalloonRadius)
      ? clampToSpec(PARAM.balloonRadius, rawBalloonRadius)
      : undefined;

    // balloonTint: a #rrggbb string. Validated with hexToRgb, the
    // same strict validator fogTint uses below — but only its "did this
    // parse" verdict matters here: like fogTint, AppState stores the hex
    // STRING itself (not an RgbStop), so the parsed triple is discarded and
    // the original string survives. Absent or malformed decodes to
    // undefined, never rejecting the scene; fromSnapshot supplies
    // DEFAULT_BALLOON_TINT.
    const balloonTint: string | undefined =
      typeof o.balloonTint === "string" && hexToRgb(o.balloonTint) !== null
        ? o.balloonTint
        : undefined;

    // balloonTintStrength: same coerce/clamp/never-reject
    // contract as balloonRadius just above. fromSnapshot supplies
    // DEFAULT_BALLOON_TINT_STRENGTH when this comes back undefined.
    const rawBalloonTintStrength = Number(o.balloonTintStrength);
    const balloonTintStrength: number | undefined = Number.isFinite(
      rawBalloonTintStrength,
    )
      ? clampToSpec(PARAM.balloonTintStrength, rawBalloonTintStrength)
      : undefined;

    // fogDensity: same coerce/clamp/never-reject contract as
    // balloonRadius just above. fromSnapshot supplies DEFAULT_FOG_DENSITY
    // when this comes back undefined.
    const rawFogDensity = Number(o.fogDensity);
    const fogDensity: number | undefined = Number.isFinite(rawFogDensity)
      ? clampToSpec(PARAM.fogDensity, rawFogDensity)
      : undefined;

    // fogTint: a #rrggbb string. Validated with hexToRgb, the
    // same strict validator background's custom stops use — but only its
    // "did this parse" verdict matters here: unlike background/
    // customPalette/positionAxisColors, AppState stores the hex STRING
    // itself (not an RgbStop), so the parsed triple is discarded and the
    // original string survives. Absent or malformed decodes to undefined,
    // never rejecting the scene; fromSnapshot supplies DEFAULT_FOG_TINT.
    const fogTint: string | undefined =
      typeof o.fogTint === "string" && hexToRgb(o.fogTint) !== null
        ? o.fogTint
        : undefined;

    // fogTintStrength: same coerce/clamp/never-reject contract as
    // fogDensity just above. fromSnapshot supplies
    // DEFAULT_FOG_TINT_STRENGTH when this comes back undefined.
    const rawFogTintStrength = Number(o.fogTintStrength);
    const fogTintStrength: number | undefined = Number.isFinite(
      rawFogTintStrength,
    )
      ? clampToSpec(PARAM.fogTintStrength, rawFogTintStrength)
      : undefined;

    // groundPlane: same quiet-drop contract as balloonEcho above
    // — a real boolean or undefined, never a rejected scene. fromSnapshot
    // supplies `false` when this comes back undefined.
    const groundPlane: boolean | undefined =
      typeof o.groundPlane === "boolean" ? o.groundPlane : undefined;

    return {
      transforms,
      finalTransform,
      schedule,
      condensationDepthBand,
      ...(depthLift ? { depthLift } : {}),
      shapeTrap,
      tiling,
      sphereInversion,
      ...(glass ? { glass } : {}),
      chainTwist,
      mengerTwist,
      sphairahedron,
      numPoints,
      pointSize,
      colorMode: colorMode as ColorMode,
      colorGamma,
      rampPaletteId,
      fourDColor,
      fourDDepthFade: Boolean(o.fourDDepthFade),
      renderStyle: renderStyle as RenderStyle,
      showGuides: Boolean(o.showGuides),
      flame,
      solid,
      surface,
      symmetry,
      glowBrightness,
      background,
      customPalette,
      positionAxisColors,
      camera,
      fourD,
      balloonEcho,
      balloonRadius,
      balloonPaletteId,
      balloonCustomPalette,
      balloonTint,
      balloonTintStrength,
      fogDensity,
      fogTint,
      fogTintStrength,
      groundPlane,
      ...(o.composedLook === true ? { composedLook: true as const } : {}),
    };
  } catch {
    return null;
  }
}

/**
 * Return the scene to start with, or `null` if there is none. The URL hash
 * takes priority over localStorage — a pasted shared link beats the last local
 * session. If the hash is absent or invalid, falls back to localStorage.
 */
export function loadScene(deps?: PersistDeps): OpenedScene | null {
  const loc =
    deps?.location ??
    (typeof window !== "undefined" ? window.location : undefined);
  const storage =
    deps?.storage ??
    (typeof window !== "undefined" ? safeLocalStorage() : undefined);

  if (loc?.hash) {
    const raw = loc.hash.startsWith("#") ? loc.hash.slice(1) : loc.hash;
    const link = decodeLink(raw);
    if (link !== null) return { ...link, fromAddress: true };
  }

  const scene = decodeScene(storage?.getItem(STORAGE_KEY) ?? "");
  return scene && { scene, renderMode: "points", fromAddress: false };
}

/**
 * Persist the scene to localStorage and, only when it has no local asset
 * dependency, to the URL hash (silent `replaceState`, no new history entry).
 * A content-addressed local mesh is intentionally non-portable in this
 * release, so retaining an older portable hash would be actively misleading.
 *
 * Only the address asks for `renderMode`, the renderer an opened link is still
 * to be opened in. The browser's own copy is the scene alone: a later visit
 * without a link starts in Points.
 */
export function saveScene(link: SceneLink, deps?: PersistDeps): void {
  const { scene } = link;

  // Keep the address bar share-ready without cluttering the back-button stack.
  const hist =
    deps?.history ?? (typeof history !== "undefined" ? history : undefined);
  if (hist) {
    try {
      if (sceneHasCustomMeshes(scene)) {
        const loc =
          deps?.location ??
          (typeof window !== "undefined" ? window.location : undefined);
        hist.replaceState(
          null,
          "",
          `${loc?.pathname ?? ""}${loc?.search ?? ""}` || "/",
        );
      } else {
        hist.replaceState(null, "", "#" + encodeLink(link));
      }
    } catch {
      // SecurityError in sandboxed / cross-origin iframes — ignore silently.
    }
  }

  const storage =
    deps?.storage ??
    (typeof window !== "undefined" ? safeLocalStorage() : undefined);
  try {
    storage?.setItem(STORAGE_KEY, encodeScene(scene));
  } catch {
    // QuotaExceededError / private-mode SecurityError — ignore silently,
    // matching viewer-prefs.ts's saveViewerPrefs.
  }
}

/** localStorage access throws in some private-browsing / sandboxed contexts. */
function safeLocalStorage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

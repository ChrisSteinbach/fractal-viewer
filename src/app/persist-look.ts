/** Wire form of palettes, position colors, background and symmetry. */

import { DEFAULT_FLAME_PALETTE } from "../flame/flame-params";
import type { PositionAxisColors } from "../look/color";
import {
  CUSTOM_PALETTE_ID,
  MAX_CUSTOM_PALETTE_STOPS,
  MAX_RAMP_ENTRIES,
  MIN_CUSTOM_PALETTE_STOPS,
  hexToRgb,
  rgbToHex,
  FLAME_PALETTE_IDS,
} from "../look/palette";
import type {
  CustomPalette,
  PaletteSelection,
  RampPalette,
  RgbStop,
} from "../look/palette";
import { SYMMETRY_PLANES } from "../shape/types";
import type { SymmetryParams, SymmetryPlane } from "../shape/types";
import { DEFAULT_SYMMETRY_PLANE, PARAM, clampToSpec } from "./state-params";
import type { RenderStyle } from "../points/points-style";
import { BACKGROUND_MODES } from "../look/background";
import type {
  BackgroundGradient,
  BackgroundMode,
  BackgroundParams,
} from "../look/background";
import type { BackgroundShape } from "../look/background-shape";
import {
  BACKGROUND_SHAPES,
  DEFAULT_BACKGROUND_SHAPE,
} from "../look/background-shape";

/**
 * Exact set of valid BUILT-IN palette ids (see `palette.ts`'s
 * `FLAME_PALETTES`), shared by all five primary palette validators.
 * Deliberately excludes {@link CUSTOM_PALETTE_ID}: `"custom"` is only ever
 * valid alongside an actually-decoded `customPalette` payload, a condition
 * this fixed set can't express — the consumer decoders check for that
 * separately via their `hasCustomPalette` parameter.
 */
export const VALID_PALETTE_IDS = new Set<string>(FLAME_PALETTE_IDS);

/** Exact set of valid SymmetryPlane values. */
const VALID_SYMMETRY_PLANES = new Set<string>(SYMMETRY_PLANES);

/**
 * The legacy `symmetry.axis` vocabulary, as the plane each axis named
 * from the other side (a simple rotation ABOUT an axis is a rotation IN the
 * orthogonal plane). Every mapping is the SAME matrix, same sign — see
 * `affine.ts`'s `symmetryRotation` — so a legacy document decoded through
 * this table renders bit-identically to what it always rendered.
 */
const LEGACY_AXIS_PLANE: Readonly<Record<string, SymmetryPlane>> = {
  x: "yz",
  y: "xz",
  z: "xy",
};

/**
 * Exact set of valid BackgroundMode values. Unlike
 * {@link VALID_PALETTE_IDS}, `"custom"` IS a member — the "only alongside a
 * payload" condition is checked separately in {@link decodeBackground},
 * where the payload lives inside the same block rather than in a sibling
 * field.
 */
const VALID_BACKGROUND_MODES = new Set<string>(BACKGROUND_MODES);

/** Exact set of valid BackgroundShape values, the same
 * quiet-fallback discipline as {@link VALID_BACKGROUND_MODES}. */
const VALID_BACKGROUND_SHAPES = new Set<string>(BACKGROUND_SHAPES);

/**
 * Validate the untrusted `customPalette` scene field: the one
 * user-authored gradient slot (see `state-model.ts`'s `AppState.customPalette`).
 * QUIET fallback semantics, like `symmetry`/`glowBrightness` rather than
 * `transforms`'s reject-the-scene rule — a custom gradient is cosmetic, never
 * worth losing an otherwise-valid shared link over. Returns `undefined` for
 * anything malformed (rather than `null`): "absent" and "invalid" collapse to
 * the exact same quiet fallback here, unlike `decodeTransform`, whose `null`
 * distinguishes "reject the scene" from a genuinely absent optional field.
 *
 * The wire form is a discriminated union (see {@link EncodedPaletteWire}):
 * `{ stops: string[] }` for an authored {@link CustomPalette},
 * `{ ramp: string }` for a full-resolution imported {@link RampPalette}.
 * The shapes are tried in that order and an unknown shape drops the whole
 * field; the encoder never writes both keys, and a payload that does is
 * read as the stops form it predates.
 *
 * A hand-crafted stop
 * count outside [{@link MIN_CUSTOM_PALETTE_STOPS}, {@link MAX_CUSTOM_PALETTE_STOPS}]
 * here drops the WHOLE payload — the quiet-fallback contract for a malformed
 * enum-ish field is "drop the field", not "repair it" (see `decodeSymmetry`'s
 * axis or `decodeFlameParams`'s paletteId for the same rule applied to a
 * single value rather than an array). The ramp form validates the same way
 * (see {@link decodeRampPalette}): any failure drops the whole palette, never
 * a truncated version of it.
 *
 * Called before every primary palette selection is decoded in `decodeScene`,
 * so Flame, Solid, Surface, the Points ramp, and the generated Flame background
 * can each tell whether a `"custom"` selection has a payload to back it.
 */
export function decodeCustomPalette(
  raw: unknown,
): CustomPalette | RampPalette | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const p = raw as Record<string, unknown>;
  if (Array.isArray(p.stops)) {
    if (
      p.stops.length < MIN_CUSTOM_PALETTE_STOPS ||
      p.stops.length > MAX_CUSTOM_PALETTE_STOPS
    )
      return undefined;

    const stops: RgbStop[] = [];
    for (const entry of p.stops) {
      if (typeof entry !== "string") return undefined;
      const stop = hexToRgb(entry);
      if (stop === null) return undefined;
      stops.push(stop);
    }
    return { stops };
  }
  return decodeRampPalette(p.ramp, p.blend);
}

/**
 * Validate the `{ ramp: string }` wire form (see {@link decodeCustomPalette}
 * for the quiet-fallback contract): ONE concatenated lowercase-hex string,
 * 6 characters per entry in entry order (see {@link encodePaletteWire}'s
 * encoding decision paragraph). STRICT like the stops form's
 * {@link hexToRgb} entries — the string must be present, its length a
 * multiple of 6, the entry count within
 * [2, {@link MAX_RAMP_ENTRIES}] (the shared `.flame` parse cap), and every
 * 6-char chunk must parse as a color — and ANY failure drops the whole
 * palette field rather than keeping a truncated ramp, because a half-decoded
 * gradient is a silently different object, exactly the thing this feature
 * exists to stop rendering.
 */
function decodeRampPalette(
  raw: unknown,
  blend: unknown,
): RampPalette | undefined {
  if (typeof raw !== "string") return undefined;
  // The blend key is absent (classic nearest-entry) or exactly "linear";
  // anything else drops the palette like any other malformed part, rather
  // than rendering the entries under a lookup the author did not choose.
  if (blend !== undefined && blend !== "linear") return undefined;
  if (raw.length === 0 || raw.length % 6 !== 0) return undefined;
  const count = raw.length / 6;
  if (count < MIN_CUSTOM_PALETTE_STOPS || count > MAX_RAMP_ENTRIES)
    return undefined;
  const entries: RgbStop[] = [];
  for (let o = 0; o < raw.length; o += 6) {
    const entry = hexToRgb(`#${raw.slice(o, o + 6)}`);
    if (entry === null) return undefined;
    entries.push(entry);
  }
  return blend === "linear"
    ? { kind: "ramp", entries, blend }
    : { kind: "ramp", entries };
}

/**
 * Validate the untrusted `positionAxisColors` scene field: the
 * position color mode's three axis colors (see `state-model.ts`'s
 * `AppState.positionAxisColors`). QUIET fallback semantics exactly
 * like {@link decodeCustomPalette} — absent, malformed, or any
 * unparseable axis hex collapses the whole field to `undefined` (the
 * legacy XYZ→RGB mapping) rather than rejecting the scene: axis colors
 * are cosmetic, never worth losing an otherwise-valid shared link over.
 */
export function decodePositionAxisColors(
  raw: unknown,
): PositionAxisColors | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const p = raw as Record<string, unknown>;
  if (
    typeof p.x !== "string" ||
    typeof p.y !== "string" ||
    typeof p.z !== "string"
  )
    return undefined;
  const x = hexToRgb(p.x);
  const y = hexToRgb(p.y);
  const z = hexToRgb(p.z);
  if (x === null || y === null || z === null) return undefined;
  return { x, y, z };
}

/**
 * Validate the untrusted `background` scene field: which backdrop
 * the scene renders (see `background.ts`). QUIET fallback semantics
 * throughout, like {@link decodeSymmetry} — a backdrop is cosmetic, never
 * worth losing an otherwise-valid shared link over — and this function is
 * also the LEGACY MIGRATION: every document written before the field existed
 * carries no `background` at all, and those documents rendered the haze
 * backdrop exactly when their render style was `"aerial"` (the style used to
 * force it — see scene.ts before the backdrop was persisted). So the
 * fallback for an absent or malformed block is keyed on `legacyAerial` (the
 * already-validated render style), and an aerial link predating the field
 * keeps rendering the haze it always rendered. The same fallback covers an
 * unrecognized mode, so a link from a future build's curated presets
 * degrades to the legacy resolution rather than costing the scene — exactly
 * how builds predating the auto backdrop degrade the now-valid `"auto"`.
 * `"auto"` itself round-trips as the bare mode: the derived colors are never
 * written, so the backdrop keeps tracking palette edits after a link
 * round-trip. `"flame"` follows the same document shape: the generated image,
 * seed, blur and render budget are transient and never enter the scene wire.
 * Its authored flamePaletteId does: absent/unknown quietly means Spectrum,
 * and Custom is honored only when the sibling customPalette decoded, using
 * the same validation rule as the full Flame/Solid palette selects.
 *
 * The custom gradient (`top`/`bottom` hex strings, {@link hexToRgb}-strict
 * like {@link decodePositionAxisColors}) decodes independently of the mode
 * and survives alongside a built-in selection — the authored slot outlives
 * being unselected, exactly like `customPalette`. Both stops must parse or
 * the payload drops whole. A `"custom"` mode with no surviving payload
 * can't be honored and takes the legacy fallback, mirroring the `"custom"`
 * paletteId rule in {@link decodeFlameParams}.
 *
 * `shape` decodes independently of `mode`/`custom` too — it is ORTHOGONAL to
 * the gradient modes and remains a dormant authored slot while Flame is
 * selected, not a fourth thing that can fail alongside them — and falls back
 * QUIETLY to `DEFAULT_BACKGROUND_SHAPE` ("linear") on anything not in
 * {@link VALID_BACKGROUND_SHAPES}: absent (every document predating the shape
 * field), malformed, or a shape id from a future build. Never written when it
 * resolves to the default (see the encoder), so this fallback is also what
 * keeps a linear-only document decoding to exactly the shape it always had.
 */
export function decodeBackground(
  raw: unknown,
  legacyAerial: boolean,
  hasCustomPalette: boolean,
): BackgroundParams {
  const fallback: BackgroundMode = legacyAerial ? "haze" : "dark";
  if (typeof raw !== "object" || raw === null) return { mode: fallback };
  const b = raw as Record<string, unknown>;

  let custom: BackgroundGradient | undefined;
  if (typeof b.top === "string" && typeof b.bottom === "string") {
    const top = hexToRgb(b.top);
    const bottom = hexToRgb(b.bottom);
    if (top !== null && bottom !== null) custom = { top, bottom };
  }

  let mode: BackgroundMode =
    typeof b.mode === "string" && VALID_BACKGROUND_MODES.has(b.mode)
      ? (b.mode as BackgroundMode)
      : fallback;
  if (mode === "custom" && custom === undefined) mode = fallback;

  const shape: BackgroundShape =
    typeof b.shape === "string" && VALID_BACKGROUND_SHAPES.has(b.shape)
      ? (b.shape as BackgroundShape)
      : DEFAULT_BACKGROUND_SHAPE;

  const flamePaletteId: PaletteSelection =
    typeof b.flamePaletteId === "string" &&
    (VALID_PALETTE_IDS.has(b.flamePaletteId) ||
      (b.flamePaletteId === CUSTOM_PALETTE_ID && hasCustomPalette))
      ? (b.flamePaletteId as PaletteSelection)
      : DEFAULT_FLAME_PALETTE;

  return {
    mode,
    ...(custom === undefined ? {} : { custom }),
    ...(shape === DEFAULT_BACKGROUND_SHAPE ? {} : { shape }),
    ...(flamePaletteId === DEFAULT_FLAME_PALETTE ? {} : { flamePaletteId }),
  };
}

/**
 * Validate the untrusted `symmetry` block. Unlike `flame`/`solid`, a
 * malformed field never rejects the whole scene: `order` coerces and clamps
 * (an out-of-range or non-finite request quietly becomes the nearest valid
 * value, the same spirit as `weight`'s clamp) and an unrecognized/missing
 * `plane` quietly becomes `"xz"` (the same quiet-fallback `flame.paletteId`
 * uses for an unknown enum, generalized to this field too) — a kaleidoscope
 * order/plane is cosmetic geometry, not a value worth losing an otherwise-
 * valid shared link over. An absent block, or a block missing a field,
 * defaults quietly to `{ order: 1, plane: "xz" }`; order 1 is the
 * unreplicated system.
 *
 * ## Reading a legacy document
 *
 * The field was `axis: "x" | "y" | "z"` before the 4D kaleidoscope replaced
 * it with `plane`. This decoder is the migration, and it is the ONLY one —
 * nothing downstream ever sees an `axis` again:
 *
 * - a modern `plane` wins whenever it is present and recognized;
 * - otherwise a legacy `axis` maps through {@link LEGACY_AXIS_PLANE}
 *   (`x → yz`, `y → xz`, `z → xy` — the same rotation named the other way,
 *   matrix for matrix, so nothing a legacy document renders moves);
 * - anything else — an unknown plane, an unknown axis, neither field at all
 *   — falls back to `"xz"`, which is exactly what the legacy default axis
 *   `"y"` meant, so the fallback did not change meaning either.
 *
 * `twist` (the second angle of a 4D double rotation) coerces to an
 * integer and clamps into `[0, order)` against the ALREADY-clamped order,
 * defaulting to `0` — a simple rotation, which is what every document
 * written before this field existed decodes to.
 */
export function decodeSymmetry(raw: unknown): SymmetryParams {
  if (typeof raw !== "object" || raw === null) {
    return {
      order: PARAM.symmetryOrder.default,
      plane: DEFAULT_SYMMETRY_PLANE,
    };
  }
  const s = raw as Record<string, unknown>;

  let order = PARAM.symmetryOrder.default;
  const rawOrder = Number(s.order);
  if (Number.isFinite(rawOrder)) order = rawOrder;
  order = clampToSpec(PARAM.symmetryOrder, order);

  const plane: SymmetryPlane =
    typeof s.plane === "string" && VALID_SYMMETRY_PLANES.has(s.plane)
      ? (s.plane as SymmetryPlane)
      : typeof s.axis === "string" && s.axis in LEGACY_AXIS_PLANE
        ? LEGACY_AXIS_PLANE[s.axis]
        : DEFAULT_SYMMETRY_PLANE;

  // Copy k's second angle is 2*pi*k*twist/order, so `order` twists is a full
  // turn and the value is only ever meaningful below it; clamped (not
  // reduced) for the same reason `order` is — a nonsense request becomes the
  // nearest sane value rather than costing the scene.
  let twist = PARAM.symmetryTwist.default;
  const rawTwist = Number(s.twist);
  if (Number.isFinite(rawTwist)) twist = rawTwist;
  twist = Math.min(clampToSpec(PARAM.symmetryTwist, twist), order - 1);

  return twist === 0 ? { order, plane } : { order, plane, twist };
}

/**
 * The wire form of a palette payload slot ({@link SceneSnapshot.customPalette}
 * and {@link SceneSnapshot.balloonCustomPalette}) — a discriminated union on
 * the payload's own shape: an authored {@link CustomPalette} rides as
 * `{ stops: string[] }` (one `#rrggbb` hex string per stop, the file's
 * per-color convention since the slot shipped), an imported
 * {@link RampPalette} rides as `{ ramp: string }` (ONE concatenated
 * lowercase-hex string, 6 characters per entry in entry order), plus
 * `blend: "linear"` only when the ramp carries flam3's linear blend (absent
 * is the classic nearest-entry lookup). The
 * discriminator is the payload shape itself rather than an added `kind` tag,
 * so every existing `{ stops: ... }` document decodes byte-identically.
 */
export type EncodedPaletteWire =
  { stops: string[] } | { ramp: string; blend?: "linear" };

/**
 * Encode a palette payload slot for the wire (see {@link EncodedPaletteWire}).
 *
 * WHY ONE CONCATENATED HEX STRING for a ramp, rather than base64-of-bytes:
 * it reuses the file's existing per-color convention — `rgbToHex`'s
 * `Math.round(clamp01(v)·255)` byte rounding and its lowercase 2-digit
 * digits — and validates inline with the existing hex machinery
 * ({@link hexToRgb} on each 6-char chunk), so the decoder needs no second
 * decode path. Base64 would shave ~25% off the wire (a 256-entry ramp is
 * ~1.5KB hex vs ~1KB base64 — noise in a `#v1=` hash that already carries a
 * whole scene) at the cost of a second encoding and a bytes-vs-channels
 * mismatch to keep straight. Byte quantization is LOSSLESS for real flam3
 * palettes: both parse forms (`<palette>` hex and `<color index rgb>`)
 * produce channel/255 values, so nothing rounds on the way out — and an
 * in-memory ramp with non-byte-aligned channels quantizes on encode exactly
 * like every other color in the document (CustomPalette stops are hex
 * strings on this wire today too).
 */
export function encodePaletteWire(
  palette: CustomPalette | RampPalette,
): EncodedPaletteWire {
  if ("kind" in palette) {
    const ramp = palette.entries
      .map((stop) => rgbToHex(stop).slice(1))
      .join("");
    // Absent means classic: the blend key is written only for "linear".
    return palette.blend === "linear" ? { ramp, blend: "linear" } : { ramp };
  }
  return { stops: palette.stops.map(rgbToHex) };
}

export function encodeSymmetry(symmetry: SymmetryParams) {
  return {
    order: Math.round(symmetry.order),
    plane: symmetry.plane,
    // Written only when nonzero, so an ordinary simple-rotation
    // document's encoded form gains nothing but the renamed field — the
    // same absent-means-identity discipline as finalTransform/weight/shear.
    ...(symmetry.twist ? { twist: Math.round(symmetry.twist) } : {}),
  };
}

// background: omitted while pristine (`dark`, nothing authored,
// shape linear, Flame palette Spectrum) so never-touched scenes keep their
// short URLs AND
// documents predating the field keep identical encoded bytes — EXCEPT
// under the aerial render style, where even the pristine default is
// written out: an absent field is what a legacy document looks like, and
// the decoder reads legacy-aerial as haze (the backdrop the style used to
// force), so an aerial scene that means "dark" must say so. The custom
// gradient is written whenever authored, selected or not — the slot
// survives like customPalette — as hex strings for URL compactness (see
// rgbToHex). `shape` is written only when it is NOT the default "linear" —
// a linear-only document, radial-authored or not, encodes byte-identical
// to one predating the shape field, the same absent-means-identity
// discipline as finalTransform/weight/shear. The generated Flame palette
// follows that same rule: Spectrum is absent, while every non-default
// authored choice survives even when another background mode is selected.
export function encodeBackground(
  background: BackgroundParams,
  renderStyle: RenderStyle,
) {
  if (
    background.mode !== "dark" ||
    background.custom !== undefined ||
    renderStyle === "aerial" ||
    (background.shape ?? DEFAULT_BACKGROUND_SHAPE) !==
      DEFAULT_BACKGROUND_SHAPE ||
    (background.flamePaletteId ?? DEFAULT_FLAME_PALETTE) !==
      DEFAULT_FLAME_PALETTE
  ) {
    return {
      mode: background.mode,
      ...(background.custom
        ? {
            top: rgbToHex(background.custom.top),
            bottom: rgbToHex(background.custom.bottom),
          }
        : {}),
      ...(background.shape && background.shape !== DEFAULT_BACKGROUND_SHAPE
        ? { shape: background.shape }
        : {}),
      ...(background.flamePaletteId &&
      background.flamePaletteId !== DEFAULT_FLAME_PALETTE
        ? { flamePaletteId: background.flamePaletteId }
        : {}),
    };
  }
  return undefined;
}

export function encodePositionAxisColors(colors: PositionAxisColors) {
  return {
    x: rgbToHex(colors.x),
    y: rgbToHex(colors.y),
    z: rgbToHex(colors.z),
  };
}

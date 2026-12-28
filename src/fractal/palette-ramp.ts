/**
 * Authoring a {@link RampPalette} by OPERATIONS — the palette editor's whole
 * vocabulary. The ramp is the stored, authored form of the shared Custom
 * gradient (and of the Balloon's own): a full-resolution list of entries
 * that every renderer reads through the one 256-wide LUT
 * (`palette.ts`'s `buildPaletteLUT`). Nothing here produces the legacy
 * 2–8-stop {@link CustomPalette}; a document that still carries one decodes
 * and renders unchanged, and {@link editableRamp} converts it only when an
 * edit actually lands.
 *
 * Why operations rather than stops: an Electric Sheep palette is 256
 * entries with dozens of hard jumps (electricsheep.247.26977 has 65), so
 * hand-placed stops would need about one per jump, and the image- and
 * library-sampled palettes behind the flam3 look are produced by sampling
 * and shifting, never by placing stops. Every operation is a pure function
 * from a ramp to a new ramp, byte-quantized on the way out so the result
 * survives the `#rrggbb` wire (`persist.ts`) exactly.
 *
 * Creation paths: {@link seedRamp} (any named palette),
 * {@link parsePaletteText} (a pasted Apophysis hex block or flam3
 * `<color index rgb>` list — the SAME entry parsers `.flame` import uses,
 * {@link rampEntriesFromHex} / {@link rampEntriesFromIndexed}), and
 * {@link sampleRampFromPixels} (a strip or path across an image).
 *
 * Pure and dependency-free like the rest of `src/fractal/`.
 */

import {
  buildPaletteLUT,
  CUSTOM_PALETTE_ID,
  FLAME_PALETTES,
  MAX_RAMP_ENTRIES,
  quantizeByte,
  type CustomPalette,
  type FlamePaletteId,
  type PaletteSelection,
  type RampBlend,
  type RampPalette,
  type RgbStop,
} from "./palette";

/** Entries in an authored ramp — flam3's `CMAP_SIZE`, and the LUT width, so
 * an authored ramp reads through the LUT entry for entry. */
export const RAMP_AUTHOR_ENTRIES = 256;

/** Fewest entries a pasted or sampled ramp may have (a single color is not a
 * gradient) — the same floor the persistence validator applies. */
export const MIN_RAMP_ENTRIES = 2;

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

function quantizeStop(r: number, g: number, b: number): RgbStop {
  return [
    quantizeByte(clamp01(r)),
    quantizeByte(clamp01(g)),
    quantizeByte(clamp01(b)),
  ];
}

/** Rebuild a ramp around new entries, carrying its blend flag — and leaving
 * the field ABSENT when it was absent (absent means classic). */
function withEntries(ramp: RampPalette, entries: RgbStop[]): RampPalette {
  return ramp.blend === undefined
    ? { kind: "ramp", entries }
    : { kind: "ramp", entries, blend: ramp.blend };
}

/**
 * A 256-entry ramp sampled from any palette's LUT: entry `i` is LUT entry
 * `i`, byte-quantized. `"legacy"` (no LUT) and the bare Custom sentinel seed
 * from `"spectrum"`, the same fallback the old stop seeding used. This is
 * what selecting Custom seeds, and what the editor's "start from" control
 * writes.
 */
export function seedRamp(from: PaletteSelection): RampPalette {
  const id: FlamePaletteId =
    from === CUSTOM_PALETTE_ID || FLAME_PALETTES[from] === null
      ? "spectrum"
      : from;
  return rampFromLUT(buildPaletteLUT(id)!);
}

function rampFromLUT(lut: Float32Array): RampPalette {
  const entries: RgbStop[] = [];
  for (let i = 0; i < RAMP_AUTHOR_ENTRIES; i++) {
    entries.push(quantizeStop(lut[i * 3], lut[i * 3 + 1], lut[i * 3 + 2]));
  }
  return { kind: "ramp", entries };
}

/**
 * The ramp an edit operates on. A ramp payload passes through untouched —
 * an imported ramp survives every edit at its own entry count and blend.
 * A legacy stops payload converts to the 256-entry ramp of its own LUT
 * (byte-quantized), which renders as the stops did to within a byte; the
 * conversion happens only when an edit lands, never on decode or render.
 */
export function editableRamp(
  palette: CustomPalette | RampPalette,
): RampPalette {
  if ("kind" in palette) return palette;
  return rampFromLUT(buildPaletteLUT(palette)!);
}

/** The editor's blend control: `"linear"` sets flam3's linear blend; `null`
 * returns the ramp to the classic nearest-entry lookup by REMOVING the field. */
export function setRampBlend(
  ramp: RampPalette,
  blend: RampBlend | null,
): RampPalette {
  return blend === null
    ? { kind: "ramp", entries: ramp.entries }
    : { kind: "ramp", entries: ramp.entries, blend };
}

/** Reverse the entry order: `t` runs the other way. */
export function reverseRamp(ramp: RampPalette): RampPalette {
  return withEntries(ramp, [...ramp.entries].reverse());
}

/**
 * Rotate the ramp by `offset` entries (wrapping): entry `i` of the result
 * is entry `i − offset` of the source, so a positive offset slides the
 * colors toward higher `t`. Non-integer offsets round.
 */
export function rotateRamp(ramp: RampPalette, offset: number): RampPalette {
  const n = ramp.entries.length;
  const k = ((Math.round(offset) % n) + n) % n;
  if (k === 0) return ramp;
  return withEntries(
    ramp,
    ramp.entries.map((_, i) => ramp.entries[(i - k + n) % n]),
  );
}

/** sRGB → HSV, each in `[0, 1]` (hue as a fraction of a turn). */
export function rgbToHsv(rgb: RgbStop): [number, number, number] {
  const [r, g, b] = rgb;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
    if (h < 0) h += 1;
  }
  return [h, max === 0 ? 0 : d / max, max];
}

/** HSV → sRGB, the inverse of {@link rgbToHsv}; hue wraps. */
export function hsvToRgb(h: number, s: number, v: number): RgbStop {
  const hh = (((h % 1) + 1) % 1) * 6;
  const c = v * s;
  const x = c * (1 - Math.abs((hh % 2) - 1));
  const m = v - c;
  const [r, g, b] =
    hh < 1
      ? [c, x, 0]
      : hh < 2
        ? [x, c, 0]
        : hh < 3
          ? [0, c, x]
          : hh < 4
            ? [0, x, c]
            : hh < 5
              ? [x, 0, c]
              : [c, 0, x];
  return [r + m, g + m, b + m];
}

/** The editor's Adjust group: a hue turn, saturation and brightness offsets,
 * and a rotation, applied together to one captured base ramp. */
export interface RampAdjust {
  /** Hue shift in degrees; wraps. */
  readonly hue: number;
  /** Added to each entry's HSV saturation, clamped to `[0, 1]`. */
  readonly saturation: number;
  /** Added to each entry's HSV value (brightness), clamped to `[0, 1]`. */
  readonly brightness: number;
  /** {@link rotateRamp}'s offset, in entries. */
  readonly offset: number;
}

/** The identity {@link RampAdjust}. */
export const NO_RAMP_ADJUST: RampAdjust = {
  hue: 0,
  saturation: 0,
  brightness: 0,
  offset: 0,
};

/**
 * Apply a {@link RampAdjust} to `base`. The editor applies it to the ramp
 * captured when a drag began, never cumulatively to its own output, so a
 * slider dragged out and back returns the exact base. An identity adjust
 * returns `base` itself. A hue/saturation/brightness change re-quantizes
 * every entry; a pure rotation only moves them.
 */
export function adjustRamp(base: RampPalette, adjust: RampAdjust): RampPalette {
  const { hue, saturation, brightness, offset } = adjust;
  let out = base;
  if (hue !== 0 || saturation !== 0 || brightness !== 0) {
    const turn = hue / 360;
    out = withEntries(
      base,
      base.entries.map((stop) => {
        const [h, s, v] = rgbToHsv(stop);
        const [r, g, b] = hsvToRgb(
          h + turn,
          clamp01(s + saturation),
          clamp01(v + brightness),
        );
        return quantizeStop(r, g, b);
      }),
    );
  }
  return rotateRamp(out, offset);
}

/**
 * Edit one entry or a range: entries `from..to` (inclusive, either order,
 * clamped to the ramp) become a linear blend from `a` (at the lower index)
 * to `b` (at the upper); a single entry takes `a`. The ramp keeps its entry
 * count and blend.
 */
export function fillRampRange(
  ramp: RampPalette,
  from: number,
  to: number,
  a: RgbStop,
  b: RgbStop,
): RampPalette {
  const n = ramp.entries.length;
  const lo = Math.max(0, Math.min(n - 1, Math.round(Math.min(from, to))));
  const hi = Math.max(0, Math.min(n - 1, Math.round(Math.max(from, to))));
  const entries = [...ramp.entries];
  const span = hi - lo;
  for (let i = lo; i <= hi; i++) {
    const f = span === 0 ? 0 : (i - lo) / span;
    const g = 1 - f;
    entries[i] = quantizeStop(
      a[0] * g + b[0] * f,
      a[1] * g + b[1] * f,
      a[2] * g + b[2] * f,
    );
  }
  return withEntries(ramp, entries);
}

/**
 * Entries from one concatenated hex string, 6 digits per entry (an
 * Apophysis `<palette format="RGB">` block, whitespace already stripped).
 * Trailing digits short of a whole entry are ignored; past
 * {@link MAX_RAMP_ENTRIES} truncates. `null` when the string holds anything
 * but hex digits. Shared with `.flame` import (`flame-file-import.ts`).
 */
export function rampEntriesFromHex(hex: string): RgbStop[] | null {
  if (!/^[0-9a-fA-F]*$/.test(hex)) return null;
  const entries: RgbStop[] = [];
  for (
    let o = 0;
    o + 6 <= hex.length && entries.length < MAX_RAMP_ENTRIES;
    o += 6
  ) {
    entries.push([
      Number.parseInt(hex.slice(o, o + 2), 16) / 255,
      Number.parseInt(hex.slice(o + 2, o + 4), 16) / 255,
      Number.parseInt(hex.slice(o + 4, o + 6), 16) / 255,
    ]);
  }
  return entries;
}

/**
 * Entries from flam3 `<color index="i" rgb="r g b"/>` pairs (channels on a
 * 0–255 scale, clamped), placed by index and compacted in index order — a
 * gap is skipped, not filled. Invalid indices (negative, non-integer, past
 * 4096) and malformed triples are dropped; past {@link MAX_RAMP_ENTRIES}
 * truncates. Shared with `.flame` import (`flame-file-import.ts`).
 */
export function rampEntriesFromIndexed(
  pairs: readonly { readonly index: number; readonly rgb: readonly number[] }[],
): RgbStop[] {
  const byIndex: RgbStop[] = [];
  const channel = (v: number) => Math.min(1, Math.max(0, v / 255));
  for (const { index, rgb } of pairs) {
    if (
      !Number.isInteger(index) ||
      index < 0 ||
      index > 4096 ||
      rgb.length < 3 ||
      rgb.slice(0, 3).some((n) => !Number.isFinite(n))
    ) {
      continue;
    }
    byIndex[index] = [channel(rgb[0]), channel(rgb[1]), channel(rgb[2])];
  }
  const entries: RgbStop[] = [];
  for (const stop of byIndex) {
    if (stop === undefined) continue;
    if (entries.length >= MAX_RAMP_ENTRIES) break;
    entries.push(stop);
  }
  return entries;
}

/**
 * Parse pasted palette text into a ramp: a flam3 `<color index rgb>` list
 * when the text holds any `<color` element, otherwise an Apophysis hex
 * block — with or without its `<palette …>` wrapper, whitespace anywhere.
 * The ramp keeps the source's own entry count. `null` when nothing yields
 * at least {@link MIN_RAMP_ENTRIES} entries. Blend is left absent; the
 * editor carries the current ramp's blend across a paste.
 */
export function parsePaletteText(text: string): RampPalette | null {
  let entries: RgbStop[] | null;
  if (/<color\b/i.test(text)) {
    const pairs: { index: number; rgb: number[] }[] = [];
    for (const m of text.matchAll(/<color\b[^>]*>/gi)) {
      const index = /\bindex\s*=\s*["']([^"']*)["']/i.exec(m[0]);
      const rgb = /\brgb\s*=\s*["']([^"']*)["']/i.exec(m[0]);
      if (!index || !rgb) continue;
      pairs.push({
        index: Number(index[1].trim()),
        rgb: rgb[1].trim().split(/\s+/).map(Number.parseFloat),
      });
    }
    entries = rampEntriesFromIndexed(pairs);
  } else {
    const body = text.replace(/<\/?palette\b[^>]*>/gi, "").replace(/\s+/g, "");
    entries = rampEntriesFromHex(body);
  }
  if (entries === null || entries.length < MIN_RAMP_ENTRIES) return null;
  return { kind: "ramp", entries };
}

/** An RGBA pixel buffer in the `ImageData` layout (row-major, 4 bytes per
 * pixel), so the sampler stays DOM-free. */
export interface PixelBuffer {
  readonly width: number;
  readonly height: number;
  readonly data: ArrayLike<number>;
}

/**
 * Sample a ramp along a path across an image: `path` is a polyline in
 * normalized image coordinates (`[0, 1]²`, `(0, 0)` the top-left), and the
 * result has `count` entries spaced evenly by ARC LENGTH (measured in
 * pixels, so a diagonal is not stretched by the aspect ratio), each the
 * bilinear blend of the four nearest pixel centers, byte-quantized. A
 * one-point (or zero-length) path samples that single spot throughout.
 * `null` for an empty path or image.
 */
export function sampleRampFromPixels(
  image: PixelBuffer,
  path: readonly (readonly [number, number])[],
  count = RAMP_AUTHOR_ENTRIES,
): RampPalette | null {
  const { width, height, data } = image;
  if (path.length === 0 || width < 1 || height < 1) return null;
  const pts = path.map(
    ([x, y]) => [clamp01(x) * (width - 1), clamp01(y) * (height - 1)] as const,
  );
  const lengths = [0];
  for (let i = 1; i < pts.length; i++) {
    lengths.push(
      lengths[i - 1] +
        Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]),
    );
  }
  const total = lengths[lengths.length - 1];
  const pixel = (x: number, y: number, ch: number) =>
    data[(y * width + x) * 4 + ch] / 255;
  const sample = (x: number, y: number): RgbStop => {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const x1 = Math.min(width - 1, x0 + 1);
    const y1 = Math.min(height - 1, y0 + 1);
    const fx = x - x0;
    const fy = y - y0;
    const ch = (c: number) =>
      (pixel(x0, y0, c) * (1 - fx) + pixel(x1, y0, c) * fx) * (1 - fy) +
      (pixel(x0, y1, c) * (1 - fx) + pixel(x1, y1, c) * fx) * fy;
    return quantizeStop(ch(0), ch(1), ch(2));
  };
  const entries: RgbStop[] = [];
  let seg = 1;
  for (let i = 0; i < count; i++) {
    if (total === 0) {
      entries.push(sample(pts[0][0], pts[0][1]));
      continue;
    }
    const s = (i / (count - 1)) * total;
    while (seg < pts.length - 1 && lengths[seg] < s) seg++;
    const a = pts[Math.min(seg - 1, pts.length - 1)];
    const b = pts[Math.min(seg, pts.length - 1)];
    const segLen = lengths[seg] - lengths[seg - 1];
    const f = segLen > 0 ? (s - lengths[seg - 1]) / segLen : 0;
    entries.push(sample(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f));
  }
  return { kind: "ramp", entries };
}

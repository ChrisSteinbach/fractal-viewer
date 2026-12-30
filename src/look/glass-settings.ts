/**
 * What a scene says about its glass: the look, the skin's thickness and
 * smoothness, the tint, where the color comes from, the surroundings and the
 * samples. The editor and the saved scene share it, in 3D and 4D. It knows
 * nothing of how the glass is made; that is `glass.ts`.
 */
import { clamp } from "../shape/vec";

export const GLASS_LOOKS = ["clear", "colored", "sealed"] as const;
export type GlassLook = (typeof GLASS_LOOKS)[number];
export const GLASS_SURROUNDINGS = ["studio", "scene"] as const;
/** What a point-backed skin is colored by. Formula subjects use Surface's
 * color source instead, so this setting never reaches them. The orbit
 * sources keep Surface's names: palette is its orbit trap. */
export const GLASS_COLOR_SOURCES = [
  "transform",
  "height",
  "radius",
  "palette",
  "rings",
  "sheets",
] as const;
export type GlassColorSource = (typeof GLASS_COLOR_SOURCES)[number];
export type GlassOrbitSource = "palette" | "rings" | "sheets";
export function isGlassOrbitSource(
  source: GlassColorSource,
): source is GlassOrbitSource {
  return source === "palette" || source === "rings" || source === "sheets";
}
export const GLASS_RANGES = {
  thickness: [2, 20],
  smoothness: [0, 100],
  colorStrength: [0, 100],
} as const;

/** Samples a pixel of the finished picture. Each is one path of light through
 * the glass, so four times as many leave half the grain. */
export const GLASS_SAMPLE_CHOICES = [16, 32, 64, 128, 256] as const;
export const GLASS_SAMPLES = 64;

/** What the skin and its tint are made from, in percent. Thickness is a share
 * of the radius, smoothness 100% is a blur of a tenth of it, and the default
 * color strength is the approved recipe's 2.2. Absent means the default. */
export interface GlassSettings {
  look?: GlassLook;
  thickness?: number;
  smoothness?: number;
  colorStrength?: number;
  surroundings?: (typeof GLASS_SURROUNDINGS)[number];
  /** Point-backed subjects only. Absent is By Transform. */
  colorSource?: GlassColorSource;
  /** One of {@link GLASS_SAMPLE_CHOICES}. */
  samples?: number;
}

export function resolveGlass(
  settings?: GlassSettings,
): Required<GlassSettings> {
  return {
    look: settings?.look ?? "clear",
    thickness: settings?.thickness ?? (settings?.look === "sealed" ? 9 : 8),
    smoothness: settings?.smoothness ?? 45,
    colorStrength: settings?.colorStrength ?? 70,
    surroundings: settings?.surroundings ?? "studio",
    colorSource: settings?.colorSource ?? "transform",
    samples: settings?.samples ?? GLASS_SAMPLES,
  };
}

/** The choice nearest to a number of samples, by how many times more it is. */
export function glassSampleChoice(samples: number): number {
  const off = (choice: number) =>
    Math.abs(Math.log2(choice / Math.max(samples, 1)));
  return GLASS_SAMPLE_CHOICES.reduce((best, choice) =>
    off(choice) < off(best) ? choice : best,
  );
}

/** Canonical optional document block, shared by the editor and v1 codec. */
export function compactGlass(input: unknown): GlassSettings | undefined {
  if (!input || typeof input !== "object" || Array.isArray(input)) return;
  const raw = input as Record<string, unknown>;
  const settings: GlassSettings = {};
  if (raw.look === "colored" || raw.look === "sealed") settings.look = raw.look;
  if (raw.surroundings === "scene") settings.surroundings = raw.surroundings;
  const source = GLASS_COLOR_SOURCES.find((s) => s === raw.colorSource);
  if (source && source !== "transform") settings.colorSource = source;
  const defaults = resolveGlass(settings);
  for (const key of ["thickness", "smoothness", "colorStrength"] as const) {
    const candidate = raw[key];
    if (typeof candidate !== "number" || !Number.isFinite(candidate)) continue;
    const [min, max] = GLASS_RANGES[key];
    const value = clamp(candidate, min, max);
    if (value !== defaults[key]) settings[key] = value;
  }
  if (typeof raw.samples === "number" && Number.isFinite(raw.samples)) {
    const samples = glassSampleChoice(raw.samples);
    if (samples !== GLASS_SAMPLES) settings.samples = samples;
  }
  return Object.keys(settings).length ? settings : undefined;
}

/** How strongly the glass is tinted: 0 for a look without color. */
export function glassTint(settings: GlassSettings): number {
  const { look, colorStrength } = resolveGlass(settings);
  return look === "colored" ? (colorStrength / 70) * 2.2 : 0;
}

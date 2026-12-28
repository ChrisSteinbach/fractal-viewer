/**
 * How much accumulation histogram a device may be asked for. The main thread
 * computes it (only it can read the two device signals) and sends it in the
 * Flame worker's `start` command; the worker falls back to the floor.
 */

/** Bytes per accumulation bucket: one Float64 `hits` + three Float64 `sumRGB`. */
const BYTES_PER_ACCUM_BUCKET = 32;
const MIB = 1024 * 1024;
/**
 * Phone-safe floor (and no-better-information default) for one accumulation
 * histogram's `hits` + `sumRGB` combined. 300 MiB is chosen to comfortably
 * survive on a memory-constrained phone (this app is explicitly served to
 * phones), where over-committing doesn't fail politely: mobile OSes kill the
 * whole tab before an allocation ever throws, so `FlameWorkerSession.runChunk`'s
 * reactive accumulate try/catch never gets a say. Desktops, whose failure mode is a
 * catchable allocation error (or, worst case, swap), get a larger budget via
 * {@link flameAccumBudgetBuckets}.
 */
const FLAME_ACCUM_FLOOR_BYTES = 300 * MIB;
export const FLAME_ACCUM_FLOOR_BUCKETS = Math.floor(
  FLAME_ACCUM_FLOOR_BYTES / BYTES_PER_ACCUM_BUCKET,
);
/** Desktop budget scale: accumulation bytes allowed per GiB of *reported*
 * device memory. 320 MiB/GiB lands an 8-GiB report exactly on the ceiling. */
const FLAME_ACCUM_BYTES_PER_GIB = 320 * MIB;
/**
 * Desktop budget ceiling. 2.5 GiB covers the worst realistic ask — 3×
 * supersample of a 4K drawing buffer is ~2.23 GiB — while staying a modest
 * slice of any machine `navigator.deviceMemory` reports as 8 GiB (its cap,
 * meaning "8 or more"). Well under every engine's per-TypedArray limit.
 */
const FLAME_ACCUM_MAX_BYTES = 2560 * MIB;

/**
 * The accumulation-memory budget (in buckets — see
 * {@link BYTES_PER_ACCUM_BUCKET}) for the device we're actually running on,
 * from the two signals only the MAIN thread can read; it computes this and
 * ships the result in the `start` command. Before this, the budget
 * was a flat 300 MiB sized for phones, which on any display larger than
 * ~1920×1280 device pixels clamped supersampling to 1× no matter how much
 * RAM the machine had — a 64 GB desktop with a 1440p/4K monitor was capped
 * *harder* than a 1080p laptop.
 *
 * - `coarsePointer` (from `matchMedia("(pointer: coarse)")`) marks
 *   phone/tablet-class devices: they keep the flat floor, and their
 *   `deviceMemory` is deliberately IGNORED — flagship phones report the
 *   capped maximum of 8 despite being exactly the devices the conservative
 *   floor exists for (see {@link FLAME_ACCUM_FLOOR_BYTES}).
 * - `deviceMemoryGiB` (`navigator.deviceMemory`: Chromium-only, quantized,
 *   capped at 8) scales the desktop budget. Where it's unavailable
 *   (Firefox/Safari) a fine-pointer device is assumed desktop-class (8):
 *   optimistic, but desktops fail catchably, and a genuinely weaker machine
 *   is still protected by `runChunk`'s reactive OOM fallback plus the
 *   session's learned `maxSafeSupersample` ceiling.
 */
export function flameAccumBudgetBuckets(
  deviceMemoryGiB: number | undefined,
  coarsePointer: boolean,
): number {
  if (coarsePointer) return FLAME_ACCUM_FLOOR_BUCKETS;
  const bytes = (deviceMemoryGiB ?? 8) * FLAME_ACCUM_BYTES_PER_GIB;
  const clamped = Math.min(
    FLAME_ACCUM_MAX_BYTES,
    Math.max(FLAME_ACCUM_FLOOR_BYTES, bytes),
  );
  return Math.floor(clamped / BYTES_PER_ACCUM_BUCKET);
}

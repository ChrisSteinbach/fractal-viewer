/** Shared parameter domains, defaults, detents and clamping for editors and codecs. */
import type { FlamePaletteId } from "../fractal/palette";
import type { PresentationFloorPattern } from "../fractal/presentation-floor";
import type { SymmetryPlane, FourDColorMode } from "../fractal/types";
import { clamp } from "../fractal/vec";
import { VOXEL_RESOLUTION_STEP } from "../fractal/voxel";
import {
  REAL_LIGHT_LENS_MOST_BLUR,
  REAL_LIGHT_LENS_BLUR,
} from "../fractal/real-light";

export {
  DEFAULT_SURFACE_ANTIALIAS_SAMPLES,
  SURFACE_ANTIALIAS_DETENTS,
} from "./surface-sampling";

/** An IFS needs at least one map. */
export const MIN_TRANSFORMS = 1;

export const DEFAULT_NUM_POINTS = 100_000;

export const MAX_NUM_POINTS = 5_000_000;

export const MIN_NUM_POINTS = 1_000;

/** Preferred-number detents for the renderer Quality slider. */
export const POINT_COUNT_DETENTS = [
  1_000, 2_000, 5_000, 10_000, 20_000, 50_000, 100_000, 200_000, 500_000,
  1_000_000, 2_000_000, 5_000_000,
] as const;

/** Point-size multiplier; 1 renders each style at its authored size. */
export const DEFAULT_POINT_SIZE = 1;

/**
 * Point-size multiplier bounds. `pointSize` scales each render style's
 * authored base size; below the floor points all but vanish, above the
 * ceiling they bloat into a featureless blob. Matches `index.html`'s
 * `pointSizeSlider` range (pinned by ui.test.ts) — the magic 0.25/4 that used
 * to live inline in `persist.ts`'s decoder.
 */
export const MIN_POINT_SIZE = 0.25;

export const MAX_POINT_SIZE = 4;

/** Neutral brightness multiplier for a freshly started flame render. */
export const DEFAULT_FLAME_EXPOSURE = 1;

/**
 * Default iteration budget for a full flame render: enough for a
 * reasonably converged image within a few seconds on typical hardware
 * (chunked across animation frames — see `main.ts`), without the tab
 * stalling on an unbounded accumulation.
 */
export const DEFAULT_FLAME_ITERATIONS = 20_000_000;

export const MIN_FLAME_EXPOSURE = 0.2;

export const MAX_FLAME_EXPOSURE = 4;

export const MIN_FLAME_ITERATIONS = 1_000_000;

/**
 * GPU accumulation measures ~10G iterations/sec on discrete GPUs (the
 * accumulation spike's addendum), so billion-iteration budgets stay
 * interactive. 2B stays under 2^31, so the value is int32-safe everywhere
 * (worker messages, GPU dispatch counts, etc.) without needing a separate
 * "GPU mode" ceiling.
 */
export const MAX_FLAME_ITERATIONS = 2_000_000_000;

/**
 * Detents for the flame Quality slider (`index.html`'s
 * `flameIterationsSlider`), which carries a detent INDEX rather than a raw
 * iteration count — see {@link nearestFlameIterationDetentIndex}. A linear,
 * 1M-step slider spanning [{@link MIN_FLAME_ITERATIONS},
 * {@link MAX_FLAME_ITERATIONS}] would squeeze the entire CPU-practical range
 * (1-100M) into the first ~5% of the slider's travel, since the GPU-practical
 * range now reaches all the way to 2B. A 1-2-5 preferred-number series (the
 * same progression multimeter dials and camera apertures use) instead keeps
 * every decade reachable in the same handful of detents, so both a CPU user
 * dialing in ~20M and a GPU user dialing in ~2B get comparably fine control.
 *
 * First entry equals {@link MIN_FLAME_ITERATIONS}, last equals
 * {@link MAX_FLAME_ITERATIONS}; {@link DEFAULT_FLAME_ITERATIONS} (20M) is
 * `FLAME_ITERATION_DETENTS[4]` — `index.html`'s slider hardcodes that index as
 * its default `value`, guarded by a state.test.ts assertion so the two can
 * never silently drift apart.
 */
export const FLAME_ITERATION_DETENTS = [
  1_000_000, 2_000_000, 5_000_000, 10_000_000, 20_000_000, 50_000_000,
  100_000_000, 200_000_000, 500_000_000, 1_000_000_000, 2_000_000_000,
] as const;

/** Preferred-number detents for the Solid iteration budget. */
export const SOLID_ITERATION_DETENTS = [
  1_000_000, 2_000_000, 5_000_000, 10_000_000, 20_000_000, 50_000_000,
  100_000_000,
] as const;

/**
 * Index of the {@link FLAME_ITERATION_DETENTS} entry closest to `iterations`
 * in LOG space (comparing `|log(iterations) - log(detent)|`, not the raw
 * difference) — log space is what makes a 1-2-5 series feel evenly spaced
 * along the slider, so "nearest" has to be measured the same way an equal
 * step of slider travel is: multiplicatively. Out-of-range input falls out
 * naturally to the first/last index (the nearest detent in log-distance to
 * anything below {@link MIN_FLAME_ITERATIONS} is always the smallest detent,
 * and symmetrically for anything above {@link MAX_FLAME_ITERATIONS}), so
 * there's no separate clamp step.
 *
 * A persisted or shared scene can carry a non-detent value (e.g. an old
 * scene's 37M, from before this slider existed) — `state.flame.iterations`
 * keeps that exact value; only the slider's displayed thumb position snaps to
 * the nearest detent (see `ui.ts`'s `updateLabels`), and the exact value
 * survives until the user actually moves the slider.
 *
 * Non-finite or non-positive input cannot reach this function in practice:
 * every caller clamps through `setFlameIterations` first, which pins to
 * [{@link MIN_FLAME_ITERATIONS}, {@link MAX_FLAME_ITERATIONS}] before this
 * ever runs — so, unlike the reducer setters, this does not defend against
 * `NaN`/`Infinity`/`<= 0`.
 */
export function nearestLogDetentIndex(
  value: number,
  detents: readonly number[],
): number {
  const target = Math.log(value);
  let bestIndex = 0;
  let bestDistance = Infinity;
  for (let i = 0; i < detents.length; i++) {
    const distance = Math.abs(target - Math.log(detents[i]));
    if (distance < bestDistance) {
      bestDistance = distance;
      bestIndex = i;
    }
  }
  return bestIndex;
}

export function nearestFlameIterationDetentIndex(iterations: number): number {
  return nearestLogDetentIndex(iterations, FLAME_ITERATION_DETENTS);
}

/**
 * A moderately "punchy" default — MIN_FLAME_GAMMA (1) is the neutral point
 * that leaves the original log-density curve unreshaped; 2.4 pushes
 * faint/sparse detail brighter, the classic flame look (see TonemapParams.gamma).
 */
export const DEFAULT_FLAME_GAMMA = 2.4;

export const MIN_FLAME_GAMMA = 1;

export const MAX_FLAME_GAMMA = 6;

/** Fully density-scaled color — today's look, before vibrancy existed. */
export const DEFAULT_FLAME_VIBRANCY = 1;

export const MIN_FLAME_VIBRANCY = 0;

export const MAX_FLAME_VIBRANCY = 1;

/**
 * The Highlight power slider's span (`FlameParams.highlightPower`). 1 is
 * what switching the hue-keeping highlight on starts at: the value Electric
 * Sheep genomes commonly carry. 0 keeps a clipping bucket fully saturated;
 * by 4 nearly every clipping bucket reads white, so the slider stops there.
 * An imported value past 4 is kept exactly (flam3 has no cap) — only a
 * slider edit clamps.
 */
export const DEFAULT_FLAME_HIGHLIGHT_POWER = 1;

export const MIN_FLAME_HIGHLIGHT_POWER = 0;

export const MAX_FLAME_HIGHLIGHT_POWER = 4;

/** A modest 2x2 antialiasing oversample — MIN_FLAME_SUPERSAMPLE (1) is what
 * "no supersampling, accumulate straight at display resolution" means. */
export const DEFAULT_FLAME_SUPERSAMPLE = 2;

export const MIN_FLAME_SUPERSAMPLE = 1;

/**
 * Memory is O(supersample^2): a Float64 hits + Float64x3 sumRGB bucket is 32
 * bytes, so 3x at a 1920x1080 accumulation target is already ~597 MB — and
 * that target can be considerably larger than the CSS window size, since
 * `flameRenderSize()` returns the devicePixelRatio-scaled drawing buffer
 * (scene.ts caps the ratio at 2x, so a "1080p" *window* can already mean a
 * ~2160p buffer *before* supersample multiplies it again). This cap alone
 * does not prevent an OOM on a hi-DPI display; the flame worker's
 * device-aware byte-budget guard does that (see `flame-accum-budget.ts`'s
 * `flameAccumBudgetBuckets` + `clampSupersampleToBudget`).
 */
export const MAX_FLAME_SUPERSAMPLE = 3;

/**
 * Defaults for the adaptive density-estimation blur (see
 * `flame-adaptive.ts`'s `DensityEstimatorParams`). estimatorCurve's range and default
 * follow that type's doc ("flam3-ish values sit around 0.3-0.6"); the MIN is
 * a small positive floor, not 0 — `count ** 0` is 1 regardless of count,
 * which would pin every cell at the widest radius and make the whole
 * "adaptive" part of the pass inert.
 */
export const DEFAULT_ESTIMATOR_RADIUS = 6;

export const MIN_ESTIMATOR_RADIUS = 1;

export const MAX_ESTIMATOR_RADIUS = 15;

/** 0 = pin-sharp where well-sampled, flam3's usual choice and this app's default. */
export const DEFAULT_ESTIMATOR_MINIMUM_RADIUS = 0;

export const MIN_ESTIMATOR_MINIMUM_RADIUS = 0;

export const MAX_ESTIMATOR_MINIMUM_RADIUS = 15;

export const DEFAULT_ESTIMATOR_CURVE = 0.4;

export const MIN_ESTIMATOR_CURVE = 0.1;

export const MAX_ESTIMATOR_CURVE = 3;

/**
 * Default flame palette: the classic full-spectrum cosine gradient,
 * so the first flame a user ever renders shows the iridescent structural
 * coloring the feature exists for rather than the flat per-transform hues of
 * `"legacy"`. Both the fresh-session default AND `persist.ts`'s decode
 * fallback for an absent or unrecognized `paletteId`.
 */
export const DEFAULT_FLAME_PALETTE: FlamePaletteId = "spectrum";

/**
 * Solid render defaults and ranges. 192^3 is the detail/memory
 * sweet spot (a 256^3 grid is ~2.4x the memory and allocation risk for a
 * modest sharpness gain); the worker's own byte budget may still clamp the
 * top of this range on constrained devices (see `voxel-worker-core.ts`).
 *
 * The ceiling (512) matches the desktop budget ceiling: the exact peak for
 * retained density/RGB, packed RGBA8, and its conservative max hierarchy
 * (`voxelResolutionMemoryByteLength(512)`, about 2.52 GiB). Thus a desktop
 * reporting (or assumed to have) 8+ GiB can run the slider's full range
 * untouched. Weaker devices asking for more than their own budget are
 * proactively clamped by exact byte accounting and shown the "Reduced to
 * N³" note (`resolutionNote`).
 */
export const DEFAULT_SOLID_RESOLUTION = 192;

export const MIN_SOLID_RESOLUTION = 64;

export const MAX_SOLID_RESOLUTION = 512;

/** Same iteration economics as the flame: the grid has a comparable bucket
 * count to a 2D histogram, so the same default converges similarly fast. */
export const DEFAULT_SOLID_ITERATIONS = 20_000_000;

export const MIN_SOLID_ITERATIONS = 1_000_000;

export const MAX_SOLID_ITERATIONS = 100_000_000;

/** Low enough that mid-density structure survives, high enough that a lone
 * stray hit doesn't read as a solid floating speck. */
export const DEFAULT_SOLID_THRESHOLD = 0.3;

export const MIN_SOLID_THRESHOLD = 0.02;

export const MAX_SOLID_THRESHOLD = 0.95;

export const DEFAULT_SOLID_LIGHT_AZIMUTH = 135;

export const MIN_SOLID_LIGHT_AZIMUTH = -180;

export const MAX_SOLID_LIGHT_AZIMUTH = 180;

/** Elevation floors at 5° (not 0°): a perfectly horizontal light makes the
 * shadow ray graze the whole volume and everything reads as shadowed. */
export const DEFAULT_SOLID_LIGHT_ELEVATION = 50;

export const MIN_SOLID_LIGHT_ELEVATION = 5;

export const MAX_SOLID_LIGHT_ELEVATION = 85;

/** Capped at 0.8, not 1: full ambient would erase the diffuse term (and with
 * it every cue this mode exists to provide). */
export const DEFAULT_SOLID_AMBIENT = 0.25;

export const MIN_SOLID_AMBIENT = 0;

export const MAX_SOLID_AMBIENT = 0.8;

/** Solid's presentation additions are compatibility-off by default. Their
 * numeric spans deliberately reuse Surface's ranges below. */
export const DEFAULT_SOLID_ENV_LIGHT = 0;

export const DEFAULT_SOLID_FLOOR_ENABLED = false;

export const DEFAULT_SOLID_FLOOR_PATTERN: PresentationFloorPattern = "solid";

export const DEFAULT_SOLID_FLOOR_TILE_SCALE = 0.64;

export const DEFAULT_SOLID_FLOOR_EMISSION = 0;

/** Per-level decay of the surface render's orbit-trap color blend —
 * flam3's "color speed", one render over. 0.5 is the classic
 * halving the blend shipped with; 0 paints each top-level copy a
 * single pure color; 1 weighs every descent level equally (maximum
 * blending). */
export const DEFAULT_SURFACE_COLOR_SPEED = 0.5;

export const MIN_SURFACE_COLOR_SPEED = 0;

export const MAX_SURFACE_COLOR_SPEED = 1;

/** Surface depth-of-field is opt-in; false preserves the legacy image. */
export const DEFAULT_SURFACE_DEPTH_OF_FIELD = false;

/** Environment-light strength: how far the surface render's light
 * is tinted toward the backdrop sampled along the shading normal. 0 is a
 * bit-exact identity — the neutral light it replaced. The default is
 * deliberately NON-zero, so this is a look change for scenes encoded before
 * the control existed: an existing shared link renders slightly differently
 * now, and that is intended — the feature ships on.
 *
 * 0.35 IS A MEASURED VALUE, not a guess. The first cut tinted the AMBIENT
 * term alone and was measured INVISIBLE at strength 1 — the maximum — on
 * both built-in backdrops (headless SwiftShader A/B on mandelboxKifs;
 * docs/surface-glsl-tracers.md carries the numbers). Ambient is a quarter
 * of the light and the dark/haze stop pairs are near the same hue, so
 * restricting the tint to it left nothing to see. Tinting the whole lit
 * term reads at this strength without swamping the albedo. */
export const DEFAULT_SURFACE_ENV_LIGHT = 0.35;

export const MIN_SURFACE_ENV_LIGHT = 0;

export const MAX_SURFACE_ENV_LIGHT = 1;

export const DEFAULT_SURFACE_FLOOR_TILE_SCALE = 0.64;

export const MIN_SURFACE_FLOOR_TILE_SCALE = 0.1;

export const MAX_SURFACE_FLOOR_TILE_SCALE = 2;

export const DEFAULT_SURFACE_FLOOR_EMISSION = 0;

export const MIN_SURFACE_FLOOR_EMISSION = 0;

export const MAX_SURFACE_FLOOR_EMISSION = 4;

/**
 * Default solid-render palette: the same spectrum gradient as
 * {@link DEFAULT_FLAME_PALETTE}, for one coherent default look across both
 * converging renders. Like the flame default, this is both the
 * fresh-session default AND `persist.ts`'s decode fallback for an absent or
 * unrecognized `paletteId`.
 */
export const DEFAULT_SOLID_PALETTE: FlamePaletteId = "spectrum";

/**
 * Default ramp palette for the explorer's height/radius color modes
 * — `"legacy"`, the built-in blue→green→red / warm→cool ramps. Deliberately
 * NOT a gradient, unlike {@link DEFAULT_FLAME_PALETTE} /
 * {@link DEFAULT_SOLID_PALETTE}: the built-in coordinate ramps are a
 * designed default look in their own right, so the gradient override stays
 * opt-in. Both the fresh-session default AND `persist.ts`'s decode fallback
 * for an absent or unrecognized `rampPaletteId`.
 */
export const DEFAULT_RAMP_PALETTE: FlamePaletteId = "legacy";

/** 1 = off: today's unreplicated system, unchanged until symmetry is turned on. */
export const DEFAULT_SYMMETRY_ORDER = 1;

export const MIN_SYMMETRY_ORDER = 1;

/**
 * 12 is the ceiling because `effectiveSymmetryOrder` in `chaos-game.ts`
 * already clamps the actually-used order down to fit `MAX_TRANSFORMS` (256),
 * and 12 is exactly enough for e.g. a 20-map preset's 12-fold symmetry
 * (20*12=240<=256) without silently losing a value a shared URL might carry.
 * The UI slider spans this same range — it used to cap at 9,
 * so a shared link at 10-12 was silently rewritten the moment the slider
 * was touched.
 */
export const MAX_SYMMETRY_ORDER = 12;

/**
 * The plane the kaleidoscope turns in by default. `"xz"` is the
 * legacy default axis `"y"` under the new vocabulary — the SAME rotation
 * (see `affine.ts`'s `symmetryRotation`), so this default did not move
 * when the field was renamed. Both the fresh-session default AND
 * `persist.ts`'s decode fallback for an absent/unrecognized `plane` (and for
 * an unrecognized legacy `axis`).
 */
export const DEFAULT_SYMMETRY_PLANE: SymmetryPlane = "xz";

/**
 * The kaleidoscope's default TWIST: `0`, a simple rotation — what
 * every document written before the field existed means, and the only value
 * the 3D paths ever see. Ranges `[0, MAX_SYMMETRY_ORDER - 1]` because copy
 * `k`'s second angle is `2π·k·twist / order`, so `order` twists is a full
 * turn and only values below the order are distinct; `persist.ts` tightens
 * the ceiling to the DOCUMENT's own order on decode.
 */
export const DEFAULT_SYMMETRY_TWIST = 0;

export const MIN_SYMMETRY_TWIST = 0;

export const MAX_SYMMETRY_TWIST = MAX_SYMMETRY_ORDER - 1;

/**
 * Manual brightness multiplier for the glow render style, applied on
 * top of the density-adaptive auto-exposure computed every frame in
 * `main.ts` (see `exposure.ts`'s `glowExposure`). Local density can vary by
 * orders of magnitude in ways that the coarse, average-density estimate can't
 * see, so this is the user's manual override; 1 = neutral (auto-exposure
 * alone, unchanged).
 */
export const DEFAULT_GLOW_BRIGHTNESS = 1;

export const MIN_GLOW_BRIGHTNESS = 0.1;

export const MAX_GLOW_BRIGHTNESS = 3;

/**
 * Color-contrast exponent defaults and range — see
 * `AppState.colorGamma`. `1` is neutral (today's linear mapping).
 * Log-symmetric around 1 (`MIN_COLOR_GAMMA === 1 / MAX_COLOR_GAMMA`) so the
 * UI's log-scale slider puts neutral exactly at its center; 5 is generous
 * enough to sharply favor either end of a coordinate's range without ever
 * fully collapsing the other end to a single color.
 */
export const DEFAULT_COLOR_GAMMA = 1;

export const MIN_COLOR_GAMMA = 0.2;

export const MAX_COLOR_GAMMA = 5;

/**
 * Default 4D color mode: the original diverging blue/orange w
 * ramp, so pre-existing scenes (whose links never carried the field) render
 * exactly as before this option existed.
 */
export const DEFAULT_FOUR_D_COLOR: FourDColorMode = "wBlueOrange";

/**
 * 4D per-map extension ranges — see `fractal/types.ts`'s
 * `WExtension`. The editor's sliders span these, and `persist.ts` clamps the
 * angles, shears and the scale CEILING to them on decode.
 *
 * POSITION AND THE SCALE FLOOR ARE SLIDER SPANS, NOT THE DOMAIN. The exact
 * box widens past `MIN`/`MAX_W_POSITION` and below `MIN_W_SCALE` (down to 0,
 * a flat axis), as the 3D rows do, so the wire accepts any finite position
 * and any magnitude up to `MAX_W_SCALE`.
 *
 * `MIN`/`MAX_W_POSITION`, `_SCALE`, and `_ANGLE` are the retired 4D per-map
 * editor's slider ranges (`index.html`'s `fourDPosWSlider`/`fourDScaleWSlider`
 * /`fourDRotXWSlider` (`YW`/`ZW`)): position ±1.5, scale 0.05-1.5, and the
 * three w-mixing plane angles ±180° — stored here in radians (±π), matching
 * how every other angle in this codebase is represented once off a slider.
 * `MIN`/`MAX_W_SHEAR` has no retired slider to inherit from, so it instead
 * matches the 3D shear channel's own range (`ui.ts`'s `CHANNELS.shear`, ±2).
 * `w.scale`'s bounds apply to its MAGNITUDE only: the sign is
 * a 4D reflection, expressed in the editor as a magnitude slider plus a
 * Mirror W toggle (the 3D scale channel's pattern one dimension up) and
 * preserved by `persist.ts`'s sign-preserving clamp (`decodeWScale`).
 */
export const MIN_W_POSITION = -1.5;

export const MAX_W_POSITION = 1.5;

export const MIN_W_SCALE = 0.05;

export const MAX_W_SCALE = 1.5;

export const MIN_W_ANGLE = -Math.PI;

export const MAX_W_ANGLE = Math.PI;

export const MIN_W_SHEAR = -2;

export const MAX_W_SHEAR = 2;

/**
 * Balloon echo radius range/default — see
 * `AppState.balloonRadius`. Persisted scene content: `persist.ts`
 * clamps a decoded value into this exact range via {@link PARAM}, the same
 * clamp `setBalloonRadius` applies to a live edit. The numbers
 * themselves predate persistence and need no revisiting:
 * {@link DEFAULT_BALLOON_RADIUS} (1.6) sits past the attractor's own
 * extent (`rMult = 1` touches it) — the "rest" pose the Inflate replay
 * (`main.ts`) sweeps toward. The floor (0.05) is a visibly crumpled
 * near-center ball; the ceiling (2.5) keeps the echo's shell comfortably
 * inside `BALLOON_FAR_CAP_RHO`'s march cap (`fractal/balloon.ts`) at
 * every slider position.
 */
export const DEFAULT_BALLOON_RADIUS = 1.6;

export const MIN_BALLOON_RADIUS = 0.05;

export const MAX_BALLOON_RADIUS = 2.5;

/**
 * Balloon tint default — see `AppState.balloonTint`. At
 * {@link DEFAULT_BALLOON_TINT_STRENGTH} (0) the colour is inert whatever it
 * is, exactly as {@link DEFAULT_FOG_TINT}'s own doc says of white, so this
 * value is chosen for what it does at NONZERO strength rather than for the
 * identity: `mix(base, black, s)` is `base * (1 - s)`, so the strength
 * slider ALONE reads as a DIMMER until the user picks a colour. That is the
 * "dimmer" half of the balloon-tint ask, bought from the tint pair instead
 * of a third slider — and it is why promoting `scene.ts`'s
 * `BALLOON_ECHO_DIM` was refused: one shared brightness field would have
 * had to carry two different "today" values (0.5 in the additive-points
 * echo, 1.0 in the lit-surface shell), so no single default could be
 * byte-identical in both arms, where strength 0 is.
 */
export const DEFAULT_BALLOON_TINT = "#000000";

/**
 * Balloon tint blend strength range/default — see
 * `AppState.balloonTintStrength`. `0` is the untinted identity:
 * `mix(base, balloonTint, 0)` is exactly `base` in every arm, matching
 * today's balloon rendering bit-exactly regardless of what
 * {@link DEFAULT_BALLOON_TINT} decodes to — the same shape as
 * {@link DEFAULT_FOG_TINT_STRENGTH}. `1` fully replaces the shell's base
 * colour with `AppState.balloonTint`.
 */
export const DEFAULT_BALLOON_TINT_STRENGTH = 0;

export const MIN_BALLOON_TINT_STRENGTH = 0;

export const MAX_BALLOON_TINT_STRENGTH = 1;

/**
 * Depth-fog density range/default — see
 * `AppState.fogDensity`. `1` is the neutral default: it reproduces the
 * fixed fog band every renderer used before this control existed — the
 * points explorer's `updateFog` arithmetic is unchanged at `d = 1`, and the
 * GLSL/WGSL fog terms multiply the traveled distance by density INSIDE the
 * term, so `1` is an identity multiply there too. `0` disables depth fog
 * outright (see `scene.ts`'s `updateFog` for how the fog-bearing styles
 * honor that without touching `setRenderStyle`'s own fog on/off switching).
 * `2.5` thickens the atmosphere to a still-legible haze rather than a total
 * whiteout.
 */
export const DEFAULT_FOG_DENSITY = 1;

export const MIN_FOG_DENSITY = 0;

export const MAX_FOG_DENSITY = 2.5;

/**
 * Fog tint default — see `AppState.fogTint`. White is the
 * identity color: paired with {@link DEFAULT_FOG_TINT_STRENGTH} (0), the
 * `mix` every fog-bearing renderer applies collapses to its own derived
 * target regardless of `fogTint`'s exact value, so this is what an
 * absent document — or one predating these controls — decodes to.
 */
export const DEFAULT_FOG_TINT = "#ffffff";

/**
 * Fog tint strength range/default — see
 * `AppState.fogTintStrength`. `0` is the untinted identity: every
 * fog-bearing renderer's blend collapses to its own derived target
 * unchanged, matching the pre-control fog rendering bit-exactly. `1` fully
 * replaces the derived target with `AppState.fogTint`.
 */
export const DEFAULT_FOG_TINT_STRENGTH = 0;

export const MIN_FOG_TINT_STRENGTH = 0;

export const MAX_FOG_TINT_STRENGTH = 1;

/**
 * The range knowledge for one tunable numeric parameter, single-sourced so the
 * clamping reducer setters and `persist.ts`'s strict decode boundary share ONE
 * declaration of each field's bounds (and rounding/snapping behavior) instead
 * of re-inlining `Math.max(MIN, Math.min(MAX, v))` at every site. This extends
 * the codebase's enum single-source discipline (`COLOR_MODES` → type +
 * validator) from strings to numbers: {@link PARAM} is the table, and
 * {@link clampToSpec} is the shared consumer both sides call.
 *
 * The individual `MIN_/MAX_/DEFAULT_` constants above remain the documented,
 * importable home for each literal value (and every existing call site and
 * test keeps using them); {@link PARAM} merely gathers them into the
 * `{ min, max, default, round?, snap? }` shape `clampToSpec` needs, adding the
 * per-field `round`/`snap` behavior that the spec centralizes instead of each
 * setter hard-coding it. No range literal is written twice.
 */
export interface ParamSpec {
  readonly min: number;
  readonly max: number;
  readonly default: number;
  /**
   * Round the clamped result to the nearest integer — for parameters whose
   * state must be whole (iteration budgets, the supersample factor, the
   * symmetry order), matching what those setters did with an outer
   * `Math.round`.
   */
  readonly round?: boolean;
  /**
   * Snap to the nearest multiple of this step BEFORE clamping — the solid
   * grid's voxel step, where memory is O(n³) so only stepped resolutions are
   * offered. Applied first (exactly as `setSolidResolution` did) so the clamp
   * still guarantees the final value lands within `[min, max]`.
   */
  readonly snap?: number;
}

/**
 * Snap (if the spec asks), clamp into `[min, max]`, then round (if the spec
 * asks) — the one clamp implementation every numeric setter and the persist
 * decoders share. Ordering matches the hand-written chains it replaces:
 * `setSolidResolution` snapped to the voxel step and THEN clamped, and the
 * integer setters clamped and THEN rounded.
 */
export function clampToSpec(spec: ParamSpec, value: number): number {
  const snapped =
    spec.snap !== undefined ? Math.round(value / spec.snap) * spec.snap : value;
  const clamped = clamp(snapped, spec.min, spec.max);
  return spec.round ? Math.round(clamped) : clamped;
}

/**
 * Single source of range knowledge for every tunable numeric parameter (see
 * {@link ParamSpec}). Keyed by the parameter name; `state.ts`'s setters and
 * `persist.ts`'s decoders both consume these via {@link clampToSpec}, and
 * `index.html`'s slider `min`/`max` attributes are pinned against the matching
 * entries by a test (see ui.test.ts).
 *
 * `numPoints.min` is `0` — the DATA floor, deliberately below the UI slider's
 * own {@link MIN_NUM_POINTS} (1000) floor: `persist.ts` has always accepted an
 * empty-to-huge cloud from a shared link (pinned by persist.test.ts), and a
 * crafted sub-1000 count survives decode exactly the way an off-detent flame
 * iteration count does — the slider just snaps its thumb for display until the
 * user next drags it. The log-scaled slider needs a positive floor (log 0 is
 * −∞), which is why `MIN_NUM_POINTS` exists as a separate, higher bound.
 */
/**
 * Identity helper that pins each entry's type to {@link ParamSpec} while
 * INFERRING the key set. Typing the values as `ParamSpec` widens `min`/`max`/
 * `default` to plain `number` (the source constants are `const` literals like
 * `2.4`, whose narrow types would otherwise leak through property access and
 * fight ordinary numeric reassignment in the decoders); inferring `K` keeps
 * `PARAM.<name>` typo-checked, unlike a bare `Record<string, ParamSpec>`.
 */
function defineParams<K extends string>(
  specs: Record<K, ParamSpec>,
): Record<K, ParamSpec> {
  return specs;
}

export const PARAM = defineParams({
  numPoints: { min: 0, max: MAX_NUM_POINTS, default: DEFAULT_NUM_POINTS },
  pointSize: {
    min: MIN_POINT_SIZE,
    max: MAX_POINT_SIZE,
    default: DEFAULT_POINT_SIZE,
  },
  colorGamma: {
    min: MIN_COLOR_GAMMA,
    max: MAX_COLOR_GAMMA,
    default: DEFAULT_COLOR_GAMMA,
  },
  flameExposure: {
    min: MIN_FLAME_EXPOSURE,
    max: MAX_FLAME_EXPOSURE,
    default: DEFAULT_FLAME_EXPOSURE,
  },
  flameIterations: {
    min: MIN_FLAME_ITERATIONS,
    max: MAX_FLAME_ITERATIONS,
    default: DEFAULT_FLAME_ITERATIONS,
    round: true,
  },
  flameGamma: {
    min: MIN_FLAME_GAMMA,
    max: MAX_FLAME_GAMMA,
    default: DEFAULT_FLAME_GAMMA,
  },
  flameVibrancy: {
    min: MIN_FLAME_VIBRANCY,
    max: MAX_FLAME_VIBRANCY,
    default: DEFAULT_FLAME_VIBRANCY,
  },
  flameHighlightPower: {
    min: MIN_FLAME_HIGHLIGHT_POWER,
    max: MAX_FLAME_HIGHLIGHT_POWER,
    default: DEFAULT_FLAME_HIGHLIGHT_POWER,
  },
  flameSupersample: {
    min: MIN_FLAME_SUPERSAMPLE,
    max: MAX_FLAME_SUPERSAMPLE,
    default: DEFAULT_FLAME_SUPERSAMPLE,
    round: true,
  },
  estimatorRadius: {
    min: MIN_ESTIMATOR_RADIUS,
    max: MAX_ESTIMATOR_RADIUS,
    default: DEFAULT_ESTIMATOR_RADIUS,
  },
  estimatorMinimumRadius: {
    min: MIN_ESTIMATOR_MINIMUM_RADIUS,
    max: MAX_ESTIMATOR_MINIMUM_RADIUS,
    default: DEFAULT_ESTIMATOR_MINIMUM_RADIUS,
  },
  estimatorCurve: {
    min: MIN_ESTIMATOR_CURVE,
    max: MAX_ESTIMATOR_CURVE,
    default: DEFAULT_ESTIMATOR_CURVE,
  },
  solidResolution: {
    min: MIN_SOLID_RESOLUTION,
    max: MAX_SOLID_RESOLUTION,
    default: DEFAULT_SOLID_RESOLUTION,
    snap: VOXEL_RESOLUTION_STEP,
  },
  solidIterations: {
    min: MIN_SOLID_ITERATIONS,
    max: MAX_SOLID_ITERATIONS,
    default: DEFAULT_SOLID_ITERATIONS,
    round: true,
  },
  solidThreshold: {
    min: MIN_SOLID_THRESHOLD,
    max: MAX_SOLID_THRESHOLD,
    default: DEFAULT_SOLID_THRESHOLD,
  },
  solidLightAzimuth: {
    min: MIN_SOLID_LIGHT_AZIMUTH,
    max: MAX_SOLID_LIGHT_AZIMUTH,
    default: DEFAULT_SOLID_LIGHT_AZIMUTH,
  },
  solidLightElevation: {
    min: MIN_SOLID_LIGHT_ELEVATION,
    max: MAX_SOLID_LIGHT_ELEVATION,
    default: DEFAULT_SOLID_LIGHT_ELEVATION,
  },
  solidAmbient: {
    min: MIN_SOLID_AMBIENT,
    max: MAX_SOLID_AMBIENT,
    default: DEFAULT_SOLID_AMBIENT,
  },
  solidEnvLight: {
    min: MIN_SURFACE_ENV_LIGHT,
    max: MAX_SURFACE_ENV_LIGHT,
    default: DEFAULT_SOLID_ENV_LIGHT,
  },
  solidFloorTileScale: {
    min: MIN_SURFACE_FLOOR_TILE_SCALE,
    max: MAX_SURFACE_FLOOR_TILE_SCALE,
    default: DEFAULT_SOLID_FLOOR_TILE_SCALE,
  },
  solidFloorEmission: {
    min: MIN_SURFACE_FLOOR_EMISSION,
    max: MAX_SURFACE_FLOOR_EMISSION,
    default: DEFAULT_SOLID_FLOOR_EMISSION,
  },
  // Surface render lighting is the SAME physical quantity as the
  // solid render's lighting just above (a horizontal light angle, a height
  // above the horizon, a fill-light floor) — these three reuse the solid
  // MIN_/MAX_/DEFAULT_ constants directly rather than redeclaring identical
  // ranges under a new name.
  surfaceLightAzimuth: {
    min: MIN_SOLID_LIGHT_AZIMUTH,
    max: MAX_SOLID_LIGHT_AZIMUTH,
    default: DEFAULT_SOLID_LIGHT_AZIMUTH,
  },
  surfaceLightElevation: {
    min: MIN_SOLID_LIGHT_ELEVATION,
    max: MAX_SOLID_LIGHT_ELEVATION,
    default: DEFAULT_SOLID_LIGHT_ELEVATION,
  },
  surfaceAmbient: {
    min: MIN_SOLID_AMBIENT,
    max: MAX_SOLID_AMBIENT,
    default: DEFAULT_SOLID_AMBIENT,
  },
  surfaceColorSpeed: {
    min: MIN_SURFACE_COLOR_SPEED,
    max: MAX_SURFACE_COLOR_SPEED,
    default: DEFAULT_SURFACE_COLOR_SPEED,
  },
  surfaceEnvLight: {
    min: MIN_SURFACE_ENV_LIGHT,
    max: MAX_SURFACE_ENV_LIGHT,
    default: DEFAULT_SURFACE_ENV_LIGHT,
  },
  surfaceLensBlur: {
    min: 0,
    max: REAL_LIGHT_LENS_MOST_BLUR,
    default: REAL_LIGHT_LENS_BLUR,
  },
  surfaceFloorTileScale: {
    min: MIN_SURFACE_FLOOR_TILE_SCALE,
    max: MAX_SURFACE_FLOOR_TILE_SCALE,
    default: DEFAULT_SURFACE_FLOOR_TILE_SCALE,
  },
  surfaceFloorEmission: {
    min: MIN_SURFACE_FLOOR_EMISSION,
    max: MAX_SURFACE_FLOOR_EMISSION,
    default: DEFAULT_SURFACE_FLOOR_EMISSION,
  },
  symmetryOrder: {
    min: MIN_SYMMETRY_ORDER,
    max: MAX_SYMMETRY_ORDER,
    default: DEFAULT_SYMMETRY_ORDER,
    round: true,
  },
  symmetryTwist: {
    min: MIN_SYMMETRY_TWIST,
    max: MAX_SYMMETRY_TWIST,
    default: DEFAULT_SYMMETRY_TWIST,
    round: true,
  },
  glowBrightness: {
    min: MIN_GLOW_BRIGHTNESS,
    max: MAX_GLOW_BRIGHTNESS,
    default: DEFAULT_GLOW_BRIGHTNESS,
  },
  balloonRadius: {
    min: MIN_BALLOON_RADIUS,
    max: MAX_BALLOON_RADIUS,
    default: DEFAULT_BALLOON_RADIUS,
  },
  balloonTintStrength: {
    min: MIN_BALLOON_TINT_STRENGTH,
    max: MAX_BALLOON_TINT_STRENGTH,
    default: DEFAULT_BALLOON_TINT_STRENGTH,
  },
  fogDensity: {
    min: MIN_FOG_DENSITY,
    max: MAX_FOG_DENSITY,
    default: DEFAULT_FOG_DENSITY,
  },
  fogTintStrength: {
    min: MIN_FOG_TINT_STRENGTH,
    max: MAX_FOG_TINT_STRENGTH,
    default: DEFAULT_FOG_TINT_STRENGTH,
  },
});

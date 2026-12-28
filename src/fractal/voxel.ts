/**
 * The solid render's pure core: accumulate chaos-game iterations
 * into a 3D density voxel grid and pack that grid into RGBA8 3D-texture data
 * for a GPU raymarcher. No Three.js, no DOM — the app layer uploads the
 * packed bytes as a `Data3DTexture` and marches an isosurface through it
 * (gradient normals, shadow ray, ambient occlusion — see
 * `src/app/voxel-shader-base.ts`).
 *
 * This exists because the affine IFS has no analytic distance estimator to
 * raymarch (the reason a distance-estimator renderer was rejected here):
 * the only way to give the user's actual attractor lit, shadowed surfaces is
 * to march *measured density* — the chaos game's own hit counts — instead of
 * a distance function. The grid
 * is world-space and camera-independent, so once accumulated the lit fractal
 * can be re-rendered from any angle in realtime; convergence cost is paid
 * once, not per view.
 *
 * `accumulateVoxels` drives the exact same stepping logic as the point-cloud
 * and flame paths (`stepOrbit` / `plotPoint` from `chaos-game.ts`) but
 * hand-inlines their bodies into one allocation-free loop, for the same
 * reason `accumulateFlame` does: at tens of millions of iterations the
 * per-call allocations become real GC pressure. The inlined loop is checked
 * against the real `stepOrbit`/`plotPoint` by an oracle test in
 * `voxel.test.ts` so the two paths can never silently drift apart.
 */
import {
  CHAOS_SUB_ORBIT_POINTS,
  ESCAPE_LIMIT,
  WARMUP_ITERATIONS,
  createEmitterStream,
  emitterSeed,
  pickIndex,
  pickScheduleIndex,
  stepOrbit,
  plotPoint,
} from "./chaos-game";
import type { PreparedChaosGame } from "./chaos-game";
import {
  POSITION_COLOR_OFFSET,
  POSITION_COLOR_SCALE,
  UNIFORM_POINT_COLOR,
  buildColorModeLUT,
  writePositionColor,
} from "./color";
import type { PositionAxisColors } from "./color";
import type { PaletteSpec } from "./palette";
import type { PointTilingCursorState } from "./point-tiling";
import type { Rng } from "./rng";
import { depthOffsetZ } from "./depth-lift";
import type { Bounds, ColorMode, Vec3 } from "./types";

/** World-space cube the voxel grid covers (equal extent per axis, so voxels
 * are isotropic and the raymarcher's gradient normals aren't skewed). */
export interface VoxelBounds {
  min: Vec3;
  max: Vec3;
  /**
   * The attractor's own trimmed extents (per-axis plus radial), BEFORE the
   * cube-ification and margin that shape `min`/`max`. Color modes normalize
   * against these — the same way `buildColors` normalizes against the point
   * cloud's `ChaosGameResult.bounds` — so a flat attractor's height ramp
   * spans its real y-range, not the (much taller) cube the grid needs.
   */
  color: Bounds;
}

/**
 * Sample count for {@link computeVoxelBounds}' pilot run — enough that the
 * trimmed quantiles are stable for every preset, cheap enough (a fraction of
 * one accumulation chunk) that the bounds pass is unnoticeable.
 */
export const VOXEL_BOUNDS_SAMPLES = 30_000;

/** Fraction of samples trimmed from EACH tail before taking the extent. A
 * nonlinear variation can fling isolated points far off the attractor (see
 * `stepOrbit`'s escape guard); untrimmed, one such outlier would stretch the
 * grid until the actual structure occupies a handful of voxels. Exported so
 * `voxel-4d.ts`'s `computeVoxelBounds4` trims by the exact same fraction —
 * one tuning value, not two that could silently drift apart. */
export const BOUNDS_QUANTILE = 0.005;

/** Padding applied to the trimmed half-extent so the isosurface (and its
 * gradient-sampling neighborhood) never sits exactly on the grid boundary.
 * Exported for the same no-drift reason as {@link BOUNDS_QUANTILE}. */
export const BOUNDS_MARGIN = 0.05;

/**
 * Estimate the world-space cube enclosing the attractor by running a short
 * pilot orbit (warmed up exactly like `runChaosGame`) and taking per-axis
 * trimmed quantiles of the plotted points — robust to the isolated outliers
 * a nonlinear variation can produce, unlike a plain min/max. The extents are
 * then cubed (largest axis wins, centered per axis) so voxels are isotropic,
 * and padded by a small margin.
 *
 * Consumes `rng` (the pilot is a real orbit); callers wanting the subsequent
 * accumulation to be reproducible should treat the bounds pass as part of
 * the same seeded run, exactly as the worker does.
 */
export function computeVoxelBounds(
  prepared: PreparedChaosGame,
  rng: Rng,
  samples: number = VOXEL_BOUNDS_SAMPLES,
): VoxelBounds {
  const xs = new Float64Array(samples);
  const ys = new Float64Array(samples);
  const zs = new Float64Array(samples);
  const rs = new Float64Array(samples);

  // Graph-directed selection state — with block-diagonal chi one pilot
  // orbit never leaves its block, and a grid sized to ONE block would crop
  // every other system out of the solid render, so the pilot re-fuses on
  // the same sub-orbit cadence the accumulation uses (a 30k-sample pilot
  // visits every block several times over). Inert without chi rows.
  const chaosOn = prepared.chaosRows !== null;
  let prevBase = -1;
  // Depth lift: the pilot walks the color coordinate exactly as
  // accumulateVoxels does, so the grid encloses the LIFTED cloud.
  const depthZ = prepared.depthZ;
  let c = 0.5;

  let x = rng() - 0.5;
  let y = rng() - 0.5;
  let z = rng() - 0.5;
  for (let i = 0; i < WARMUP_ITERATIONS; i++) {
    const s = stepOrbit(prepared, x, y, z, rng, rng, prevBase);
    x = s.x;
    y = s.y;
    z = s.z;
    prevBase = s.escaped ? -1 : s.index;
  }
  for (let i = 0; i < samples; i++) {
    if (chaosOn && i > 0 && i % CHAOS_SUB_ORBIT_POINTS === 0) {
      x = rng() - 0.5;
      y = rng() - 0.5;
      z = rng() - 0.5;
      prevBase = -1;
      for (let k = 0; k < WARMUP_ITERATIONS; k++) {
        const s = stepOrbit(prepared, x, y, z, rng, rng, prevBase);
        x = s.x;
        y = s.y;
        z = s.z;
        prevBase = s.escaped ? -1 : s.index;
      }
      c = 0.5;
    }
    const s = stepOrbit(prepared, x, y, z, rng, rng, prevBase);
    x = s.x;
    y = s.y;
    z = s.z;
    prevBase = s.escaped ? -1 : s.index;
    if (depthZ !== 0) {
      if (s.escaped) {
        c = 0.5;
      } else {
        const speed = prepared.colorSpeed[s.index];
        c = c * (1 - speed) + prepared.colorIndex[s.index] * speed;
      }
    }
    const [px, py, lz] = plotPoint(prepared, x, y, z, rng);
    const pz = depthZ !== 0 ? lz + depthOffsetZ(depthZ, c) : lz;
    xs[i] = px;
    ys[i] = py;
    zs[i] = pz;
    rs[i] = Math.sqrt(px * px + py * py + pz * pz);
  }

  xs.sort();
  ys.sort();
  zs.sort();
  rs.sort();
  const lo = Math.floor(BOUNDS_QUANTILE * samples);
  const hi = Math.max(lo, samples - 1 - lo);

  const cx = (xs[lo] + xs[hi]) / 2;
  const cy = (ys[lo] + ys[hi]) / 2;
  const cz = (zs[lo] + zs[hi]) / 2;
  // Largest trimmed half-extent across the axes, padded, floored away from
  // zero so a degenerate system (e.g. a single fixed point) still yields a
  // valid, invertible world-to-voxel mapping.
  const half = Math.max(
    ((xs[hi] - xs[lo]) / 2) * (1 + BOUNDS_MARGIN),
    ((ys[hi] - ys[lo]) / 2) * (1 + BOUNDS_MARGIN),
    ((zs[hi] - zs[lo]) / 2) * (1 + BOUNDS_MARGIN),
    1e-6,
  );

  return {
    min: [cx - half, cy - half, cz - half],
    max: [cx + half, cy + half, cz + half],
    // The un-cubed, un-padded trimmed extents — what color normalization
    // wants (see the VoxelBounds.color doc).
    color: {
      minX: xs[lo],
      maxX: xs[hi],
      minY: ys[lo],
      maxY: ys[hi],
      minZ: zs[lo],
      maxZ: zs[hi],
      minR: rs[lo],
      maxR: rs[hi],
    },
  };
}

/**
 * A 3D density accumulation: `size ** 3` voxels covering `bounds`, each
 * tracking how many iterations landed in it plus the running-mean color of
 * those hits.
 *
 * `density` is `Float32Array`, not `Float64Array` like the flame's `hits`:
 * a Float32 counts exactly up to 2^24 (~16.7M) hits per voxel, after which
 * `++` silently stalls. Reaching that takes 16.7M hits in ONE voxel — only a
 * near-degenerate system at the maximum budget gets close — and the failure
 * mode is merely a capped brightness input to a *log*-normalized texture
 * channel, not the systematic color skew that forced the flame to Float64
 * (see `FlameHistogram`). Halving the memory of the largest allocation in
 * the app is worth that corner.
 *
 * `avgRGB` is a per-voxel RUNNING MEAN (`avg += (c - avg) / n`), not a sum:
 * an incremental mean stays accurate in Float32 (its update shrinks as 1/n,
 * so once the mean has converged, dropped updates no longer matter), whereas
 * a Float32 *sum* divided by a growing count systematically undershoots — the
 * exact flame bug its Float64 `sumRGB` exists to prevent, avoided here for a
 * third of the memory.
 */
export interface VoxelGrid {
  /** Voxels per axis; the grid is always cubic. */
  size: number;
  bounds: VoxelBounds;
  /** Hit count per voxel, x-fastest (`x + y*size + z*size*size` — WebGL 3D
   * texture layout), length `size ** 3`. */
  density: Float32Array;
  /** Running-mean color per voxel, interleaved RGB, length `size ** 3 * 3`. */
  avgRGB: Float32Array;
  /** Highest per-voxel count so far — anchors {@link voxelTextureData}'s
   * log-density normalization. */
  maxDensity: number;
  /**
   * Orbit continuation point, or `null` before the first accumulation —
   * {@link accumulateVoxels} seeds and warms up a fresh orbit exactly like
   * `runChaosGame` when this is `null`, and resumes it otherwise, so a
   * chunked render matches a single long call given the same `rng` instance.
   */
  orbit: Vec3 | null;
  /**
   * The orbit's color coordinate (flam3 semantics) — the voxel
   * counterpart of `flame-histogram.ts`'s `FlameHistogram.orbitColor`: a value in
   * `[0, 1]` that blends toward the picked transform's slot each step,
   * indexing a smooth gradient palette when {@link accumulateVoxels} is given
   * a `colorLUT`. Kept on the grid — alongside {@link orbit} — so a chunked
   * render resumes the exact same color walk; only read/written on the
   * `colorLUT` path (it stays at its `0.5` default in every other color mode).
   * NOT folded into `orbit` because it is not a spatial coordinate.
   */
  orbitColor: number;
  /**
   * The 4D orbit's fourth-coordinate continuation — the `voxel-4d.ts`
   * counterpart of {@link orbit}'s `x, y, z`, letting a chunked 4D render
   * resume its `w` coordinate exactly like the 3D one resumes `x, y, z`.
   * Only read/written by `voxel-4d.ts`'s `accumulateVoxels4`; stays at its
   * `0` default on the 3D path (`accumulateVoxels` never touches it).
   */
  orbitW: number;
  /**
   * Graph-directed selection continuation — `flame.ts`'s
   * `FlameHistogram.orbitPrevBase`, same meaning (`-1` = entry pick), same
   * chi-only relevance, kept on the grid so a chunked render resumes the
   * exact same selection walk.
   */
  orbitPrevBase: number;
  /**
   * Plotted points remaining in the current chaos sub-orbit —
   * `FlameHistogram.orbitChaosLeft`'s twin, persisted here so the re-fuse
   * cadence is independent of worker chunk boundaries. Chi-only, like
   * {@link orbitPrevBase}.
   */
  orbitChaosLeft: number;
  /**
   * Plot-time tiling selection continuation for the 4D worker-baked Solid
   * arm. Lazily attached by `accumulateVoxels4` only when a plan is active,
   * so the ordinary 3D/4D grid object and all of its arrays stay literal.
   */
  pointTiling?: PointTilingCursorState;
}

/** A fresh, empty grid over `bounds`: every voxel at zero, orbit not started,
 * color coordinate at its mid-gradient default. */
export function createVoxelGrid(size: number, bounds: VoxelBounds): VoxelGrid {
  return {
    size,
    bounds,
    density: new Float32Array(size * size * size),
    avgRGB: new Float32Array(size * size * size * 3),
    maxDensity: 0,
    orbit: null,
    orbitColor: 0.5,
    orbitW: 0,
    orbitPrevBase: -1,
    orbitChaosLeft: CHAOS_SUB_ORBIT_POINTS,
  };
}

/** Grid resolutions are multiples of this, so the UI slider, the budget
 * clamp, and the OOM fallback all step through the same sizes. */
export const VOXEL_RESOLUTION_STEP = 32;

/**
 * Largest multiple-of-{@link VOXEL_RESOLUTION_STEP} resolution `<= requested`
 * (and always `>= VOXEL_RESOLUTION_STEP`) whose voxel count fits within
 * `maxVoxels` — the proactive memory guard, mirroring the flame's
 * `clampSupersampleToBudget`: grid memory is O(resolution^3), so an
 * unclamped slider value can demand hundreds of MB in one allocation on a
 * memory-constrained phone.
 */
export function clampVoxelResolution(
  requested: number,
  maxVoxels: number,
): number {
  const start = Math.max(
    VOXEL_RESOLUTION_STEP,
    Math.floor(requested / VOXEL_RESOLUTION_STEP) * VOXEL_RESOLUTION_STEP,
  );
  for (
    let size = start;
    size > VOXEL_RESOLUTION_STEP;
    size -= VOXEL_RESOLUTION_STEP
  ) {
    if (size * size * size <= maxVoxels) return size;
  }
  return VOXEL_RESOLUTION_STEP;
}

/** Color for a transform index outside `palette` — shouldn't happen; mirrors
 * `accumulateFlame`'s fallback. */
const FALLBACK_R = 1;
const FALLBACK_G = 1;
const FALLBACK_B = 1;

// Integer codes for the color-mode dispatch inside accumulateVoxels' hot
// loop — a couple of compares per iteration instead of string equality.
const MODE_TRANSFORM = 0;
const MODE_HEIGHT = 1;
const MODE_RADIUS = 2;
const MODE_POSITION = 3;
const MODE_UNIFORM = 4;

function colorModeCode(mode: ColorMode): number {
  switch (mode) {
    case "height":
      return MODE_HEIGHT;
    case "radius":
      return MODE_RADIUS;
    case "position":
      return MODE_POSITION;
    case "uniform":
      return MODE_UNIFORM;
    default:
      return MODE_TRANSFORM;
  }
}

/**
 * Accumulate `iterations` more chaos-game steps into a voxel grid. Each
 * plotted point (`stepOrbit` + `plotPoint`, exactly as the point-cloud and
 * flame paths compute them) that lands inside `grid.bounds` increments its
 * voxel's hit count and folds the point's color into that voxel's
 * running-mean color; points outside the bounds are skipped, exactly like a
 * flame point outside the frame.
 *
 * **Coloring** has two modes (mirroring `flame.ts`'s `accumulateFlame`).
 * By default (`colorLUT` omitted) it follows the explorer's `colorMode`,
 * using the exact hue formulas `buildColors` uses (shared via
 * `color.ts`, so the two can't drift): `"transform"` (the default) is
 * `palette[transformIndex]`; `"height"`/`"radius"` index the shared ramp at
 * the point's normalized coordinate; `"position"` maps normalized xyz to rgb;
 * `"uniform"` is the flat cyan. Normalization uses {@link VoxelBounds.color} —
 * the attractor's own trimmed extents, the voxel counterpart of
 * `buildColors`' cloud bounds.
 *
 * Pass a `colorLUT` (a `256 * 3` interleaved RGB table from `palette.ts`'s
 * `buildPaletteLUT`) to switch to flam3-style structural coloring instead,
 * taking over from `colorMode`/`palette` entirely: a color coordinate `c` in
 * `[0, 1]` rides along the orbit — initialised to `0.5` and, each step,
 * blended toward the picked transform's palette slot at that transform's own
 * color speed (`c ← c·(1 - speed) + slot·speed`, both resolved per base map
 * by `prepareChaosGame` from the optional `colorIndex`/`colorSpeed` — absent
 * ⇒ the even spread `i / (n - 1)` and speed `0.5`, i.e. the halfway blend
 * this had hard-coded before those fields existed) — and the LUT color at
 * `c` is painted into the voxel's running mean, so color flows continuously
 * along the structure instead of in flat per-mode regions. Updating `c`
 * consumes NO
 * `rng`, so a given seed produces the byte-identical orbit (and thus
 * identical `density`) whether or not a `colorLUT` is supplied, and in every
 * `colorMode`. An escape-reseed resets `c` to `0.5` alongside the point.
 *
 * **Progressive**: pass the same grid back in to keep converging it — the
 * orbit (and its color coordinate) resumes from where it left off (see
 * {@link VoxelGrid.orbit} / {@link VoxelGrid.orbitColor}), so a chunked render
 * (one call per worker chunk) produces the identical grid to one long call,
 * given the same `rng` *instance* threaded through every call. A fresh grid
 * (orbit `null`) draws a new random seed point and warms it up for
 * {@link WARMUP_ITERATIONS} steps first (unrecorded), exactly like
 * `runChaosGame`.
 *
 * **Symmetry**: when `prepared` was built with rotated copies (see
 * `chaos-game.ts`'s `prepareChaosGame`), this hand-inlined loop mirrors
 * `stepOrbit`'s handling exactly — the picked slot's rotation bends the
 * orbit-feedback point, and the `"transform"` coloring / colorLUT's color
 * slot both key on the BASE map a slot is a copy of, never the expanded slot
 * — so a converged solid shows the same kaleidoscope as the live point cloud
 * and a flame render of it.
 *
 * Pass a seeded {@link Rng} for reproducible output (tests); the worker
 * passes a `mulberry32` seeded by the start command.
 *
 * `colorGamma` is the color-contrast exponent from `color.ts`,
 * reshaping the same normalized coordinates `colorMode`'s height/radius/
 * position branches use (ignored by `"transform"`/`"uniform"` and by the
 * `colorLUT` path, none of which have a coordinate to reshape). For height
 * and radius it is baked once into `lut` via `buildColorModeLUT` — zero
 * per-iteration cost — so it MUST be the same value the caller's
 * `buildColors` uses, or the solid render's voxels and the explorer's points
 * would drift apart (see `color.ts`'s `colorModeUsesGamma`). `1` (the
 * default) is neutral and never calls `**`.
 *
 * `rampPalette` swaps the height/radius ramps' built-in colors for a
 * gradient palette via the same shared `buildColorModeLUT`; like `colorGamma`
 * it MUST be the same value the caller's `buildColors` uses, so the solid
 * render's voxels and the explorer's points can't drift apart. `"legacy"`
 * (the default) is the built-in ramps, unchanged. It is unrelated to
 * `colorLUT` (the structural orbit gradient), which overrides `colorMode`
 * entirely and so makes `rampPalette` inert.
 *
 * `positionAxisColors` swaps the `"position"` mode's hardcoded
 * axis→channel identity for the coordinate-weighted blend of three
 * user-picked axis colors, via the shared `writePositionColor` (`color.ts`)
 * — the ONE custom-position definition `buildColors` also calls, so the
 * solid render's voxels and the explorer's points can't drift apart. Like
 * `colorGamma`/`rampPalette` it MUST be the same value the caller's
 * `buildColors` uses. Absent (the default) is the legacy XYZ→RGB path,
 * unchanged.
 */
export function accumulateVoxels(
  prepared: PreparedChaosGame,
  grid: VoxelGrid,
  iterations: number,
  rng: Rng,
  palette: Vec3[],
  colorMode: ColorMode = "transform",
  colorLUT?: Float32Array,
  colorGamma = 1,
  rampPalette: PaletteSpec = "legacy",
  positionAxisColors?: PositionAxisColors,
): VoxelGrid {
  const {
    affines,
    variations,
    postRotations,
    posts,
    finalAffine,
    finalWarp,
    finalPost,
  } = prepared;
  const { baseTransformCount, schedule, emitters } = prepared;
  const { size, density, avgRGB } = grid;
  let maxDensity = grid.maxDensity;
  // Emitter-sample stream — accumulateFlame's per-run reseedable object, one
  // primary seed draw per emitter step (chaos-game.ts's emitterSeed). Inert
  // without emitters.
  const emitterStream = createEmitterStream();
  const emitterDraw = emitterStream.draw;

  // Color-mode dispatch, hoisted like buildColors': an integer code, a
  // prebuilt ramp LUT for height/radius (256 entries once per call, not
  // per iteration), and precomputed normalization factors. The `|| 1`
  // degenerate-range guard mirrors buildColors'.
  const mode = colorModeCode(colorMode);
  const lut =
    mode === MODE_HEIGHT || mode === MODE_RADIUS
      ? buildColorModeLUT(
          mode === MODE_HEIGHT ? "height" : "radius",
          colorGamma,
          rampPalette,
        )
      : null;
  // Custom axis colors: a 3-slot scratch writePositionColor writes
  // into, allocated once per call and only when the position mode is
  // actually using them — bundled with `axes` in one object so the loop
  // below narrows both together from a single null check, no assertions.
  const axisColors: { axes: PositionAxisColors; scratch: Float32Array } | null =
    mode === MODE_POSITION && positionAxisColors !== undefined
      ? { axes: positionAxisColors, scratch: new Float32Array(3) }
      : null;
  const cb = grid.bounds.color;
  const cMinX = cb.minX;
  const cMinY = cb.minY;
  const cMinZ = cb.minZ;
  const cMinR = cb.minR;
  const invRangeX = 1 / (cb.maxX - cb.minX || 1);
  const invRangeY = 1 / (cb.maxY - cb.minY || 1);
  const invRangeZ = 1 / (cb.maxZ - cb.minZ || 1);
  const invRangeR = 1 / (cb.maxR - cb.minR || 1);
  const [uniR, uniG, uniB] = UNIFORM_POINT_COLOR;

  // Structural coloring (mirroring accumulateFlame's own colorLUT path):
  // when colorLUT is supplied, `c` rides the orbit and indexes
  // the gradient; otherwise every `colorLUT !== undefined` branch below is
  // skipped and the colorMode dispatch above runs unchanged. The per-map slot
  // and blend speed were resolved once by `prepareChaosGame` — a
  // transform's authored `colorIndex`/`colorSpeed` or the derived even spread
  // and 0.5 halfway blend hard-coded here before those fields existed — so a
  // system authored for the flame colors IDENTICALLY in the solid render
  // rather than reverting to the derived spread. Both are keyed on
  // `baseTransformCount`, not the expanded transform count:
  // with symmetry, every rotated copy of a base map shares that map's slot,
  // so the gradient repeats around the kaleidoscope instead of smearing
  // continuously across copies that are geometrically the same map.
  const colorSlots = prepared.colorIndex;
  // The final lens's plot-time recolor (`chaos-game.ts`'s
  // resolveFinalColor): it moves only the PLOTTED coordinate `pc` below,
  // never the orbit's `c`. Speed 0 — every lens that authors none — skips
  // it, so the absent path is the pre-feature loop exactly.
  const finalColorSlot = prepared.finalColorIndex;
  const finalColorSpeed = prepared.finalColorSpeed;
  const colorSpeeds = prepared.colorSpeed;
  // Per-map plot opacity (`chaos-game.ts`'s preparePlotWeights): null is
  // weight 1 everywhere, and the weighted update below is then the old
  // `+ 1` / `1 / d` update exactly.
  const plotWeights = prepared.plotWeight;
  let c = grid.orbitColor;
  // Depth lift (depth-lift.ts) — accumulateFlame's gate and offset exactly.
  const depthZ = prepared.depthZ;
  const walkColor = colorLUT !== undefined || depthZ !== 0;

  // Graph-directed selection state, resumed from the grid so a chunked
  // render's re-fuse cadence is independent of chunk boundaries (see
  // VoxelGrid.orbitPrevBase/orbitChaosLeft; inert without chi rows).
  const chaosOn = prepared.chaosRows !== null;
  let prevBase = grid.orbitPrevBase;
  let chaosLeft = grid.orbitChaosLeft;

  const minX = grid.bounds.min[0];
  const minY = grid.bounds.min[1];
  const minZ = grid.bounds.min[2];
  // Bounds are always a non-degenerate cube (computeVoxelBounds floors the
  // half-extent away from zero), so these are finite and positive.
  const invCellX = size / (grid.bounds.max[0] - minX);
  const invCellY = size / (grid.bounds.max[1] - minY);
  const invCellZ = size / (grid.bounds.max[2] - minZ);
  const sizeSq = size * size;

  let x: number;
  let y: number;
  let z: number;
  if (grid.orbit === null) {
    x = rng() - 0.5;
    y = rng() - 0.5;
    z = rng() - 0.5;
    for (let i = 0; i < WARMUP_ITERATIONS; i++) {
      const s = stepOrbit(prepared, x, y, z, rng, rng, prevBase);
      x = s.x;
      y = s.y;
      z = s.z;
      prevBase = s.escaped ? -1 : s.index;
    }
  } else {
    [x, y, z] = grid.orbit;
  }

  for (let n = 0; n < iterations; n++) {
    // Sub-orbit re-fuse — accumulateFlame's chi block (see chaos-game.ts's
    // CHAOS_SUB_ORBIT_POINTS): reseed from `rng` (the one stream here),
    // reset to the entry pick, warm up unrecorded through the real
    // stepOrbit, reset the structural color walk like an escape-reseed's.
    if (chaosOn) {
      if (chaosLeft <= 0) {
        x = rng() - 0.5;
        y = rng() - 0.5;
        z = rng() - 0.5;
        prevBase = -1;
        for (let k = 0; k < WARMUP_ITERATIONS; k++) {
          const s = stepOrbit(prepared, x, y, z, rng, rng, prevBase);
          x = s.x;
          y = s.y;
          z = s.z;
          prevBase = s.escaped ? -1 : s.index;
        }
        if (walkColor) c = 0.5;
        chaosLeft = CHAOS_SUB_ORBIT_POINTS;
      }
      chaosLeft--;
    }
    // --- inlined stepOrbit(prepared, x, y, z, rng) ------------------------
    const idx = pickIndex(prepared, rng, prevBase);
    // The BASE map this slot is a (possibly rotated) copy of — see
    // PreparedChaosGame.baseTransformCount. Equal to `idx` at symmetry order
    // 1. The "By Transform" coloring below keys on this, never the raw
    // expanded `idx`, so it keeps meaning "logical map" (and stays in range
    // for `palette`, which is sized to the base count).
    const baseIdx = idx % baseTransformCount;
    // Blend the color coordinate toward this transform's slot at this
    // transform's speed — `accumulateFlame`'s walk term for term,
    // including its bit-for-bit reproduction of the old halfway blend at the
    // default speed 0.5. No rng is consumed, so the orbit (and `density`)
    // stays identical to the no-colorLUT path.
    if (walkColor) {
      const speed = colorSpeeds[baseIdx];
      c = c * (1 - speed) + colorSlots[baseIdx] * speed;
    }
    const emitter = emitters !== null ? emitters[baseIdx] : null;
    let nx: number;
    let ny: number;
    let nz: number;
    if (emitter !== null) {
      // Condensation step — stepOrbit's emitter branch exactly: one primary
      // seed draw, the sampler on the derived stream, the slot's affine as
      // the shape's pose, incoming point and variations ignored.
      emitterStream.reseed(emitterSeed(rng));
      const sample = emitter(emitterDraw);
      const aff = affines[idx];
      const m = aff.m;
      const t = aff.t;
      nx = m[0] * sample[0] + m[1] * sample[1] + m[2] * sample[2] + t[0];
      ny = m[3] * sample[0] + m[4] * sample[1] + m[5] * sample[2] + t[1];
      nz = m[6] * sample[0] + m[7] * sample[1] + m[8] * sample[2] + t[2];
    } else {
      const aff = affines[idx];
      const m = aff.m;
      const t = aff.t;
      const ax = m[0] * x + m[1] * y + m[2] * z + t[0];
      const ay = m[3] * x + m[4] * y + m[5] * z + t[1];
      const az = m[6] * x + m[7] * y + m[8] * z + t[2];

      const warp = variations[idx];
      if (warp === null) {
        nx = ax;
        ny = ay;
        nz = az;
      } else {
        const q = warp(ax, ay, az, rng);
        nx = q[0];
        ny = q[1];
        nz = q[2];
      }
      // The slot's POST-AFFINE — stepOrbit's insertion exactly (this loop is
      // its hand-inlined mirror, pinned by the oracle test). Emitter steps
      // skip it.
      const slotPost = posts[idx];
      if (slotPost !== null) {
        const sm = slotPost.m;
        const st = slotPost.t;
        const sx = sm[0] * nx + sm[1] * ny + sm[2] * nz + st[0];
        const sy = sm[3] * nx + sm[4] * ny + sm[5] * nz + st[1];
        const sz = sm[6] * nx + sm[7] * ny + sm[8] * nz + st[2];
        nx = sx;
        ny = sy;
        nz = sz;
      }
    }

    // Symmetry: rotate this slot's FULL affine + variation output —
    // see `chaos-game.ts`'s `stepOrbit`, which this mirrors exactly. `null`
    // (order 1, and every unrotated copy-0 slot at any order) skips this, so
    // the orbit stays byte-identical to the pre-symmetry loop exactly where
    // there is nothing to rotate.
    const post = postRotations[idx];
    if (post !== null) {
      const rx = post[0] * nx + post[1] * ny + post[2] * nz;
      const ry = post[3] * nx + post[4] * ny + post[5] * nz;
      const rz = post[6] * nx + post[7] * ny + post[8] * nz;
      nx = rx;
      ny = ry;
      nz = rz;
    }

    let escaped = false;
    if (
      !Number.isFinite(nx) ||
      !Number.isFinite(ny) ||
      !Number.isFinite(nz) ||
      Math.abs(nx) > ESCAPE_LIMIT ||
      Math.abs(ny) > ESCAPE_LIMIT ||
      Math.abs(nz) > ESCAPE_LIMIT
    ) {
      nx = rng() - 0.5;
      ny = rng() - 0.5;
      nz = rng() - 0.5;
      // The orbit restarts, so its color coordinate does too.
      if (walkColor) c = 0.5;
      escaped = true;
    }
    x = nx;
    y = ny;
    z = nz;
    // Selection state for the next pick — stepOrbit's escaped/index contract
    // exactly. Inert without chi rows.
    prevBase = escaped ? -1 : baseIdx;

    // --- inlined plotPoint(prepared, x, y, z, rng) -------------------------
    // Post-word first, then the lens — chaos-game.ts's plotPoint stage for
    // stage (single-stream consumer, so the B-picks draw from `rng`).
    let px = x;
    let py = y;
    let pz = z;
    if (schedule !== null) {
      let sx = px;
      let sy = py;
      let sz = pz;
      for (let d = 0; d < schedule.depth; d++) {
        const bAff = schedule.affines[pickScheduleIndex(schedule, rng)];
        const bm = bAff.m;
        const bt = bAff.t;
        const nx = bm[0] * sx + bm[1] * sy + bm[2] * sz + bt[0];
        const ny = bm[3] * sx + bm[4] * sy + bm[5] * sz + bt[1];
        const nz = bm[6] * sx + bm[7] * sy + bm[8] * sz + bt[2];
        sx = nx;
        sy = ny;
        sz = nz;
      }
      if (Number.isFinite(sx) && Number.isFinite(sy) && Number.isFinite(sz)) {
        px = sx;
        py = sy;
        pz = sz;
      }
    }
    // The palette coordinate this point PLOTS with: the orbit's own `c`
    // unless the lens below recolors it.
    let pc = c;
    if (finalAffine !== null) {
      const fm = finalAffine.m;
      const ft = finalAffine.t;
      let fx = fm[0] * px + fm[1] * py + fm[2] * pz + ft[0];
      let fy = fm[3] * px + fm[4] * py + fm[5] * pz + ft[1];
      let fz = fm[6] * px + fm[7] * py + fm[8] * pz + ft[2];
      if (finalWarp !== null) {
        const q = finalWarp(fx, fy, fz, rng);
        fx = q[0];
        fy = q[1];
        fz = q[2];
      }
      // The lens's own post-affine, after its variation blend — plotPoint's
      // lens order exactly.
      if (finalPost !== null) {
        const pm = finalPost.m;
        const pt = finalPost.t;
        const gx = pm[0] * fx + pm[1] * fy + pm[2] * fz + pt[0];
        const gy = pm[3] * fx + pm[4] * fy + pm[5] * fz + pt[1];
        const gz = pm[6] * fx + pm[7] * fy + pm[8] * fz + pt[2];
        fx = gx;
        fy = gy;
        fz = gz;
      }
      if (Number.isFinite(fx) && Number.isFinite(fy) && Number.isFinite(fz)) {
        px = fx;
        py = fy;
        pz = fz;
        if (finalColorSpeed !== 0) {
          pc = c * (1 - finalColorSpeed) + finalColorSlot * finalColorSpeed;
        }
      }
    }

    if (depthZ !== 0) pz += depthOffsetZ(depthZ, c);

    // This map's deposit weight; a hidden map (weight 0) deposits nothing
    // (and would otherwise divide 0 by an empty voxel's 0 below).
    const vis = plotWeights === null ? 1 : plotWeights[baseIdx];
    if (vis === 0) continue;

    // --- bucket into the voxel grid ----------------------------------------
    const vx = Math.floor((px - minX) * invCellX);
    if (vx < 0 || vx >= size) continue;
    const vy = Math.floor((py - minY) * invCellY);
    if (vy < 0 || vy >= size) continue;
    const vz = Math.floor((pz - minZ) * invCellZ);
    if (vz < 0 || vz >= size) continue;

    const bucket = vz * sizeSq + vy * size + vx;
    const d = density[bucket] + vis;
    density[bucket] = d;
    if (d > maxDensity) maxDensity = d;

    let r: number;
    let g: number;
    let b: number;
    if (colorLUT !== undefined) {
      // c is in [0, 1]; the min guards the c === 1 edge (256 -> 255).
      const li = Math.min(255, (pc * 256) | 0) * 3;
      r = colorLUT[li];
      g = colorLUT[li + 1];
      b = colorLUT[li + 2];
    } else if (mode === MODE_TRANSFORM) {
      const rgb = palette[baseIdx];
      r = rgb === undefined ? FALLBACK_R : rgb[0];
      g = rgb === undefined ? FALLBACK_G : rgb[1];
      b = rgb === undefined ? FALLBACK_B : rgb[2];
    } else if (lut !== null) {
      // height or radius: the shared ramp at the normalized coordinate.
      // Unlike buildColors' exact point-cloud bounds, the trimmed pilot
      // extents CAN be (slightly) exceeded by a live point, so clamp t.
      const t =
        mode === MODE_HEIGHT
          ? (py - cMinY) * invRangeY
          : (Math.sqrt(px * px + py * py + pz * pz) - cMinR) * invRangeR;
      const li = (t <= 0 ? 0 : t >= 1 ? 255 : (t * 255 + 0.5) | 0) * 3;
      r = lut[li];
      g = lut[li + 1];
      b = lut[li + 2];
    } else if (mode === MODE_POSITION) {
      const tx = (px - cMinX) * invRangeX;
      const ty = (py - cMinY) * invRangeY;
      const tz = (pz - cMinZ) * invRangeZ;
      // Clamp to [0, 1] BEFORE applying gamma (unlike buildColors' exact
      // point-cloud bounds, the trimmed pilot extents CAN be exceeded by a
      // live point) — a negative base raised to colorGamma's fractional
      // exponent is NaN, whereas clamping first is a no-op at colorGamma 1
      // (matches the pre-gamma clamp-then-scale below exactly).
      const cx = tx <= 0 ? 0 : tx >= 1 ? 1 : tx;
      const cy = ty <= 0 ? 0 : ty >= 1 ? 1 : ty;
      const cz = tz <= 0 ? 0 : tz >= 1 ? 1 : tz;
      if (axisColors === null) {
        r =
          (colorGamma === 1 ? cx : cx ** colorGamma) * POSITION_COLOR_SCALE +
          POSITION_COLOR_OFFSET;
        g =
          (colorGamma === 1 ? cy : cy ** colorGamma) * POSITION_COLOR_SCALE +
          POSITION_COLOR_OFFSET;
        b =
          (colorGamma === 1 ? cz : cz ** colorGamma) * POSITION_COLOR_SCALE +
          POSITION_COLOR_OFFSET;
      } else {
        const gx = colorGamma === 1 ? cx : cx ** colorGamma;
        const gy = colorGamma === 1 ? cy : cy ** colorGamma;
        const gz = colorGamma === 1 ? cz : cz ** colorGamma;
        const { axes, scratch } = axisColors;
        writePositionColor(scratch, 0, gx, gy, gz, axes);
        r = scratch[0];
        g = scratch[1];
        b = scratch[2];
      }
    } else {
      r = uniR;
      g = uniG;
      b = uniB;
    }
    const o = bucket * 3;
    // Weighted running mean: `vis / d` is `1 / d` exactly at weight 1.
    const inv = vis / d;
    avgRGB[o] += (r - avgRGB[o]) * inv;
    avgRGB[o + 1] += (g - avgRGB[o + 1]) * inv;
    avgRGB[o + 2] += (b - avgRGB[o + 2]) * inv;
  }

  grid.orbit = [x, y, z];
  grid.orbitColor = c;
  grid.orbitPrevBase = prevBase;
  grid.orbitChaosLeft = chaosLeft;
  grid.maxDensity = maxDensity;
  return grid;
}

/**
 * Pack a {@link VoxelGrid} into RGBA8 3D-texture bytes (x-fastest, matching
 * the grid's own layout): RGB is the voxel's running-mean color, A is its
 * log-normalized density — `log1p(count) / log1p(maxDensity)`, anchored on
 * the grid's own hottest voxel. The flame's tone-map no longer shares this
 * curve: `tonemapFlame` anchors its density on the MEAN deposited density
 * (see `FlameHistogram.hitMass`), which a solid's isosurface threshold has
 * no use for — the alpha here is a per-voxel solidity measure against the
 * densest voxel, and that is the quantity "crosses the isosurface" keys on.
 * The curves are therefore SIBLINGS (same `log1p` family, different
 * normalizer), not one definition.
 * Empty voxels are fully transparent black; a grid with nothing accumulated
 * yet packs to all zeros (the raymarcher then hits nothing and shows only
 * the backdrop).
 *
 * Allocates the output (the worker transfers it to the main thread per
 * update, so the buffer must be fresh each call).
 */
export function voxelTextureData(grid: VoxelGrid): Uint8Array<ArrayBuffer> {
  const { density, avgRGB, maxDensity } = grid;
  const out = new Uint8Array(density.length * 4);
  if (maxDensity <= 0) return out;

  const invLogMax = 1 / Math.log1p(maxDensity);
  for (let i = 0; i < density.length; i++) {
    const d = density[i];
    if (d <= 0) continue;
    const o = i * 4;
    const s = i * 3;
    // Math.round + the [0,1] inputs keep every channel in byte range without
    // an explicit clamp: avgRGB is a mean of sRGB palette channels in [0,1],
    // and log1p(d) <= log1p(maxDensity) by construction.
    out[o] = Math.round(avgRGB[s] * 255);
    out[o + 1] = Math.round(avgRGB[s + 1] * 255);
    out[o + 2] = Math.round(avgRGB[s + 2] * 255);
    out[o + 3] = Math.round(Math.log1p(d) * invLogMax * 255);
  }
  return out;
}

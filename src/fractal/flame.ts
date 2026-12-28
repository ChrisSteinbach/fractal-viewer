/**
 * The fractal-flame renderer's pure core: accumulate chaos-game iterations
 * into a 2D histogram (hit count + summed color per pixel bucket) and
 * tone-map that histogram to a displayable image. No Three.js, no DOM — the
 * app layer (`src/app/scene.ts`) supplies a frozen camera's projection
 * matrix as plain numbers and uploads the tone-mapped image to a texture.
 *
 * `accumulateFlame` drives the exact same stepping logic as the point-cloud
 * path (`stepOrbit` / `plotPoint` from `chaos-game.ts`) but hand-inlines
 * their bodies into one allocation-free loop: at the hundreds of millions of
 * iterations a converged flame needs, the objects and arrays those functions
 * allocate per call (an `OrbitStep`, `applyAffine`'s returned `Vec3`,
 * `plotPoint`'s returned `Vec3`) become real GC pressure inside a
 * `requestAnimationFrame` budget. The inlined loop is checked against the
 * real `stepOrbit`/`plotPoint` by an oracle test in `flame.test.ts` — see
 * "matches stepOrbit/plotPoint exactly" — so the two paths can never
 * silently drift apart.
 *
 * **Balloon echo.** An optional {@link FlameBalloonEcho} deposits each
 * plotted point's sphere inversion into this SAME histogram, immediately
 * after the source point. The echo is not a second image composited later:
 * its weighted hits and tint-mixed color sums participate in the one shared
 * density field and the one shared tone map. Unlike the live Points arm, a
 * histogram deliberately carries NO conformal-magnification term. Density is
 * already the measure: inversion spreads or concentrates samples by where
 * they land, so scaling a point sprite and compensating its brightness would
 * count that Jacobian twice.
 *
 * There is deliberately NO radial fade either. The flame camera/framing is
 * frozen before accumulation begins, and inverted points outside that
 * frustum are simply not deposited, so arbitrarily distant near-centre
 * images cannot drag any bounds. The executable sheet measured the Points
 * arm's fade on/off over three systems: at the 0.9x comparison radius it
 * touched no visible deposits; at the persisted 1.6x rest pose its visible
 * mass ratio was 0.987449 / 0.115876 / 1.000000, erasing 88.4% of the fern's
 * still-on-screen cave wall. With no later bounds fit to protect, that is lost
 * feature rather than safety. CPU inversion goes through
 * `balloon-de.ts`'s {@link invertBalloon}, retaining its float64
 * `BALLOON_CENTER_FLOOR` rather than restating the algebra or borrowing the
 * GPU's coarser float32 floor.
 *
 * This file is the accumulator and the public door. The histogram's layout is
 * `flame-histogram.ts`; the display stages the 3D and 4D renders share are
 * `flame-downsample.ts`, `flame-adaptive.ts` and `flame-tonemap.ts`, whose
 * header records the tone-map anchor.
 */
import {
  ESCAPE_LIMIT,
  WARMUP_ITERATIONS,
  CHAOS_SUB_ORBIT_POINTS,
  createEmitterStream,
  emitterSeed,
  pickIndex,
  pickScheduleIndex,
  stepOrbit,
} from "./chaos-game";
import type { PreparedChaosGame } from "./chaos-game";
import { depthOffsetZ } from "./depth-lift";
import { balloonPaletteCoordinate, invertBalloon } from "./balloon-de";
import type { Balloon } from "./balloon-de";
import {
  POINT_TILING_ACCUMULATION_FANOUT_CAP,
  createPointTilingCursorState,
  visitPointTilingAttemptBounded,
} from "./point-tiling";
import type { PointTilingImageVisitor, PointTilingPlan } from "./point-tiling";
import type { Rng } from "./rng";
import type { Vec3 } from "./types";
import { createFlameHistogram } from "./flame-histogram";
import type { FlameHistogram } from "./flame-histogram";

export {
  clampSupersampleToBudget,
  createFlameHistogram,
  viewFlameHistogram,
  type FlameHistogram,
} from "./flame-histogram";
export { downsampleFlame } from "./flame-downsample";
export {
  ADAPTIVE_CELL_BASE_WORK,
  OCCUPANCY_TILE,
  adaptiveClassMap,
  adaptiveDownsampleFlame,
  adaptiveGatherWork,
  createAdaptiveDownsampleJob,
  type AdaptiveClassMap,
  type AdaptiveDownsampleJob,
  type AdaptiveRadiusClass,
  type DensityEstimatorParams,
} from "./flame-adaptive";
export {
  DEFAULT_GAMMA_THRESHOLD,
  FLAME_DENSITY_SATURATION,
  resolveHighlightPower,
  tonemapFlame,
  type TonemapParams,
} from "./flame-tonemap";

/**
 * A 4x4 matrix, row-major and flattened: `m[0..3]` is row 0, `m[4..7]` row 1,
 * `m[8..11]` row 2, `m[12..15]` row 3 (`m[r * 4 + c]` is row `r`, column `c`).
 * Applying it to a point computes clip-space `(cx, cy, cz, cw) = m · (x, y,
 * z, 1)`. `accumulateFlame` expects the camera's combined `projection *
 * view` matrix, so `cw` is positive exactly when the point is in front of
 * the camera (standard OpenGL/Three.js clip space).
 *
 * Plain `number[]`, not Three.js's `Matrix4` (which stores column-major, the
 * transpose of this) — `src/fractal/` stays dependency-free, so the app
 * layer is responsible for extracting and transposing the camera matrix
 * (`Matrix4.clone().transpose().elements` does exactly that).
 */
export type Mat4 = number[];

/**
 * The production histogram weight of one balloon-echo splat relative to its
 * source splat. Kept independent from the live Points arm's additive-blend
 * dim constant: under the flame's logarithmic density tone map, a half-weight
 * echo remains substantially brighter than half intensity in established
 * buckets, so copying `0.5` does not buy the additive arm's highlight safety.
 * `scripts/flame-balloon.harness.ts` measured 0.25 / 0.5 / 1.0 across three
 * structurally different flames: full weight gave the closest echo/source
 * luminance balance with zero near-white pixels and essentially unchanged
 * source luminance. One plotted point therefore deposits one real echo splat.
 * The field on {@link FlameBalloonEcho} stays overridable so the executable
 * measurement and CPU/GPU agreement tests can exercise alternatives.
 */
export const DEFAULT_FLAME_BALLOON_ECHO_WEIGHT = 1;

/**
 * Optional sphere-inverted echo deposited by {@link accumulateFlame} and
 * `flame-4d.ts`'s `accumulateFlame4` into the SAME histogram as the primary
 * flame. `balloon.R` follows `buildBalloon`'s convention (`rMult` times the
 * source ball's raw radius); the caller derives that ball once from the exact
 * explorer cloud it is rendering. `tintStrength` is the authored `[0, 1]`
 * mix amount, applied to the echo color only and before `weight` is deposited.
 * Omit this whole object when the echo is off: that preserves the pre-balloon
 * accumulation path byte for byte.
 */
export interface FlameBalloonEcho {
  balloon: Balloon;
  tint: Vec3;
  tintStrength: number;
  weight: number;
}

/** Color for a transform index outside `palette` — shouldn't happen; mirrors `buildColors`' fallback. */
const FALLBACK_COLOR: Vec3 = [1, 1, 1];

/**
 * Accumulate `iterations` more chaos-game steps into a 2D histogram, seen
 * through a frozen camera. Each plotted point (`stepOrbit` + `plotPoint`,
 * exactly as the point-cloud path computes them) is projected by `projection`
 * (clip space, perspective-divided to NDC) and, if it lands in front of the
 * camera and inside the `width` x `height` frame, increments that pixel's
 * hit count and adds a color to its color sum.
 *
 * **Coloring** has two modes. By default the added color is
 * `palette[transformIndex]` — the flat per-transform hue ("legacy"). Pass a
 * `colorLUT` (a `256 * 3` interleaved RGB table from `palette.ts`'s
 * `buildPaletteLUT`) to switch to flam3-style structural coloring instead: a
 * color coordinate `c` in `[0, 1]` rides along the orbit — initialised to
 * `0.5` and, each step, blended toward the picked transform's palette slot
 * (`c ← c·(1 - speed) + slot·speed`, both resolved per base map by
 * `prepareChaosGame` from the transform's optional `colorIndex`/`colorSpeed`
 * — absent ⇒ the even spread `i / (n - 1)` and speed `0.5`, i.e. the halfway
 * blend this had hard-coded before those fields existed) — and the LUT
 * color at `c` is accumulated, so color flows continuously along the
 * structure. Updating `c` consumes NO `rng`, so a given seed produces the
 * byte-identical *orbit* (and thus identical `hits`) whether or not a
 * `colorLUT` is supplied; only the color sums differ. An escape-reseed resets
 * `c` to `0.5` alongside the point. `palette` is still required (and used when
 * `colorLUT` is omitted).
 *
 * **Balloon coloring** is independent. With `echo` present, omit
 * `echoColorLUT` to inherit the primary splat's color exactly. Supplying a
 * 256-entry RGB LUT samples it at the pre-inversion source coordinate
 * `clamp(length(source - echo.balloon.center) / echo.balloon.rho, 0, 1)`;
 * that sampled color is tinted and then multiplied by `echo.weight` during
 * accumulation. The primary splat never reads this LUT.
 *
 * **Progressive**: pass the histogram returned by a previous call back in as
 * `histogram` to keep converging the same image — the orbit (and its color
 * coordinate) resumes from exactly where it left off (see
 * {@link FlameHistogram.orbit} / {@link FlameHistogram.orbitColor}), so
 * splitting a run into chunks (e.g. one per animation frame) produces the
 * identical result as running all the iterations at once, given the same `rng`
 * *instance* threaded through every call. Omit `histogram` to start a fresh
 * one: a new random seed point is drawn from `rng` and warmed up for
 * {@link WARMUP_ITERATIONS} steps first (unrecorded), exactly like
 * `runChaosGame`, so the orbit is already on the attractor before anything
 * is plotted.
 *
 * **Symmetry**: when `prepared` was built with rotated copies (see
 * `chaos-game.ts`'s `prepareChaosGame`), this hand-inlined loop mirrors
 * `stepOrbit`'s handling exactly — the picked slot's rotation bends the
 * orbit-feedback point, and `palette`/the colorLUT slot both key on the
 * BASE map a slot is a copy of, never the expanded slot — so a converged
 * flame render shows the same kaleidoscope as the live point cloud.
 *
 * Pass a seeded {@link Rng} for reproducible output (tests); the app passes
 * `Math.random`.
 *
 * Pass `tilingPlan` to filter each already-plotted canonical point and
 * deposit its bounded weighted finite/lattice images. Images never feed back
 * into the orbit and consume no chaos RNG. The plan is deliberately the last
 * optional argument, and its state is attached lazily to the histogram, so
 * omitting it preserves the original accumulation path and histogram shape.
 */
export function accumulateFlame(
  prepared: PreparedChaosGame,
  projection: Mat4,
  width: number,
  height: number,
  iterations: number,
  rng: Rng,
  palette: Vec3[],
  histogram?: FlameHistogram,
  colorLUT?: Float32Array,
  echo?: FlameBalloonEcho,
  echoColorLUT?: Float32Array,
  tilingPlan?: PointTilingPlan,
): FlameHistogram {
  if (projection.length !== 16) {
    throw new RangeError(
      `accumulateFlame: projection must have 16 entries (row-major 4x4), got ${projection.length}`,
    );
  }
  const hist = histogram ?? createFlameHistogram(width, height);
  if (hist.width !== width || hist.height !== height) {
    throw new RangeError(
      `accumulateFlame: histogram is ${hist.width}x${hist.height}, but ${width}x${height} was requested`,
    );
  }
  if (tilingPlan !== undefined && tilingPlan.dimension !== 3) {
    throw new RangeError("3D flame requires a 3D point-tiling plan");
  }
  if (tilingPlan?.kind === "lattice" && echo !== undefined) {
    throw new RangeError("Flame lattice tiling is unavailable with Balloon");
  }
  const pointTiling =
    tilingPlan === undefined
      ? undefined
      : (hist.pointTiling ??= createPointTilingCursorState());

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
  const { hits, sumRGB } = hist;
  let maxHits = hist.maxHits;
  // The tone-map normalizer's input: every deposit below adds its weight
  // here, exactly alongside the maxHits update it sits beside.
  let hitMass = hist.hitMass;
  // Emitter-sample stream — runChaosGame's per-run reseedable object, one
  // primary seed draw per emitter step (chaos-game.ts's emitterSeed). Inert
  // without emitters.
  const emitterStream = createEmitterStream();
  const emitterDraw = emitterStream.draw;

  // Structural coloring: when a colorLUT is supplied, `c` rides the
  // orbit and indexes the gradient; otherwise every `colorLUT !== undefined`
  // branch below is skipped and the per-transform `palette` path runs
  // unchanged. The per-map slot and blend speed were resolved once by
  // `prepareChaosGame` — a transform's authored `colorIndex`/
  // `colorSpeed`, or the derived even spread and 0.5 halfway blend that were
  // hard-coded here before those fields existed. Both are keyed on
  // `baseTransformCount`, not `transformCount`: with symmetry, every
  // rotated copy of a base map shares that map's slot, so the gradient repeats
  // around the kaleidoscope instead of smearing continuously across copies
  // that are geometrically the same map.
  const colorSlots = prepared.colorIndex;
  // The final lens's plot-time recolor (`chaos-game.ts`'s
  // resolveFinalColor): it moves only the PLOTTED coordinate `pc` below,
  // never the orbit's `c`. Speed 0 — every lens that authors none — skips
  // it, so the absent path is the pre-feature loop exactly.
  const finalColorSlot = prepared.finalColorIndex;
  const finalColorSpeed = prepared.finalColorSpeed;
  const colorSpeeds = prepared.colorSpeed;
  // Per-map plot opacity (`chaos-game.ts`'s preparePlotWeights): null when
  // no map authors one, and then every deposit below is weight 1 exactly as
  // before the field existed. Never touches the orbit or the color walk.
  const plotWeights = prepared.plotWeight;
  let c = hist.orbitColor;
  // Depth lift (depth-lift.ts): a nonzero z amount walks `c` even without a
  // LUT, and lifts every plotted point by depthOffsetZ(depthZ, c). Zero
  // leaves `walkColor` exactly the old `colorLUT !== undefined` gate.
  const depthZ = prepared.depthZ;
  const walkColor = colorLUT !== undefined || depthZ !== 0;
  // Reused only on the echo path. `invertBalloon` accepts the caller-owned
  // output specifically so enabling balloon does not reintroduce two Vec3
  // allocations per iteration into this otherwise allocation-free hot loop.
  const echoSource: Vec3 = [0, 0, 0];
  const echoInverted: Vec3 = [0, 0, 0];

  // Graph-directed selection state, resumed from the histogram so a chunked
  // render's re-fuse cadence is independent of chunk boundaries (see
  // FlameHistogram.orbitPrevBase/orbitChaosLeft). Threaded unconditionally —
  // with chaosRows null, pickIndex ignores prevBase, the countdown is never
  // consulted, and the loop below is byte-identical to before chi existed.
  const chaosOn = prepared.chaosRows !== null;
  let prevBase = hist.orbitPrevBase;
  let chaosLeft = hist.orbitChaosLeft;

  let x: number;
  let y: number;
  let z: number;
  if (histogram === undefined) {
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
    [x, y, z] = hist.orbit;
  }

  // Row-major projection rows: X and Y (the NDC x/y numerators) and W (the
  // clip-space homogeneous coordinate, whose sign is "in front of the
  // camera" — see the Mat4 doc comment). Row 2 (clip Z) is never read: the
  // histogram accumulates density, it doesn't depth-sort.
  const rx0 = projection[0];
  const rx1 = projection[1];
  const rx2 = projection[2];
  const rx3 = projection[3];
  const ry0 = projection[4];
  const ry1 = projection[5];
  const ry2 = projection[6];
  const ry3 = projection[7];
  const rw0 = projection[12];
  const rw1 = projection[13];
  const rw2 = projection[14];
  const rw3 = projection[15];

  // One callback per accumulation call, not per source attempt. Its mutable
  // color lanes are loaded from the canonical source immediately before the
  // visitor runs; every selected image therefore copies that source's color
  // attribution while applying only the visitor's density weight.
  let tiledR = 0;
  let tiledG = 0;
  let tiledB = 0;
  // The source map's plot weight, loaded beside the color lanes.
  let tiledVis = 1;
  let tiledImageVisitor: PointTilingImageVisitor | undefined;
  if (tilingPlan !== undefined) {
    const depositTiled = (
      imageX: number,
      imageY: number,
      imageZ: number,
      weight: number,
      r: number,
      g: number,
      b: number,
    ): void => {
      const cw = rw0 * imageX + rw1 * imageY + rw2 * imageZ + rw3;
      if (cw <= 0) return;
      const cx = rx0 * imageX + rx1 * imageY + rx2 * imageZ + rx3;
      const cy = ry0 * imageX + ry1 * imageY + ry2 * imageZ + ry3;
      const col = Math.floor((cx / cw + 1) * 0.5 * width);
      const row = Math.floor((1 - cy / cw) * 0.5 * height);
      if (col < 0 || col >= width || row < 0 || row >= height) return;

      const bucket = row * width + col;
      const hit = (hits[bucket] += weight);
      if (hit > maxHits) maxHits = hit;
      hitMass += weight;
      const o = bucket * 3;
      sumRGB[o] += r * weight;
      sumRGB[o + 1] += g * weight;
      sumRGB[o + 2] += b * weight;
    };
    tiledImageVisitor = (imageX, imageY, imageZ, _w, imageWeight) => {
      const weight = imageWeight * tiledVis;
      depositTiled(imageX, imageY, imageZ, weight, tiledR, tiledG, tiledB);
      if (echo === undefined) return;

      // Echo each selected finite image, including an off-frame primary.
      // Reflections preserve the certified origin ball. Its source colour
      // provenance stays canonical; the independent echo LUT reads the image.
      echoSource[0] = imageX;
      echoSource[1] = imageY;
      echoSource[2] = imageZ;
      let r = tiledR;
      let g = tiledG;
      let b = tiledB;
      if (echoColorLUT !== undefined) {
        const u = balloonPaletteCoordinate(echo.balloon, echoSource);
        const li = Math.min(255, (u * 256) | 0) * 3;
        r = echoColorLUT[li];
        g = echoColorLUT[li + 1];
        b = echoColorLUT[li + 2];
      }
      const inv = invertBalloon(echo.balloon, echoSource, echoInverted);
      depositTiled(
        inv[0],
        inv[1],
        inv[2],
        weight * echo.weight,
        r + (echo.tint[0] - r) * echo.tintStrength,
        g + (echo.tint[1] - g) * echo.tintStrength,
        b + (echo.tint[2] - b) * echo.tintStrength,
      );
    };
  }

  for (let n = 0; n < iterations; n++) {
    // Sub-orbit re-fuse (chaos-game.ts's CHAOS_SUB_ORBIT_POINTS): every K
    // plotted points under chi, reseed, reset to the entry pick, and warm
    // the fresh orbit up unrecorded through the real (non-inlined — this
    // block isn't hot) stepOrbit. Single-stream consumer, so the seed's
    // three draws come from `rng` itself (it IS the aux stream here). The
    // color coordinate resets like an escape-reseed's: the orbit restarts,
    // so its color walk does too.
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
    // 1. Anything keyed to "which logical map" (the color slot below, and the
    // legacy `palette` lookup at the bottom of the loop) uses this, never the
    // raw expanded `idx`.
    const baseIdx = idx % baseTransformCount;
    // Blend the color coordinate toward this transform's slot, at this
    // transform's speed. At the default speed 0.5 this reproduces the
    // halfway `(c + slot) / 2` blend it replaces BIT FOR BIT for every normal
    // `c` — halving is exact in binary floating point, so `c/2 + slot/2` and
    // `(c + slot)/2` round identically (verified over 5e6 random pairs in both
    // f64 and f32, the latter being what the WGSL kernels compute in). The two
    // forms can only diverge once `c` has decayed into the SUBNORMAL range,
    // which needs ~1075 consecutive picks of a slot-0 map, and even then both
    // forms index LUT entry 0 — so the rendered image is identical regardless.
    // No rng is consumed, so the orbit (and `hits`) stays identical to the
    // legacy path.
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
      // The slot's POST-AFFINE, between the variation sum and the
      // post-rotation — stepOrbit's insertion exactly (this loop is its
      // hand-inlined mirror, pinned by the oracle test). Emitter steps skip
      // it (their branch replaced the pipeline it belongs to).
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
    // stage (single-stream consumer, so the B-picks draw from `rng`, which
    // IS the primary stream here).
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

    // This map's deposit weight. A hidden map (weight 0) plots nothing, so
    // its point is dropped here — after the lens and post-word have drawn
    // their rng, so the stream every later point sees is unchanged.
    const vis = plotWeights === null ? 1 : plotWeights[baseIdx];
    if (vis === 0) continue;

    if (tilingPlan !== undefined) {
      if (colorLUT !== undefined) {
        const li = Math.min(255, (pc * 256) | 0) * 3;
        tiledR = colorLUT[li];
        tiledG = colorLUT[li + 1];
        tiledB = colorLUT[li + 2];
      } else {
        const rgb = palette[baseIdx] ?? FALLBACK_COLOR;
        tiledR = rgb[0];
        tiledG = rgb[1];
        tiledB = rgb[2];
      }
      tiledVis = vis;
      visitPointTilingAttemptBounded(
        tilingPlan,
        px,
        py,
        pz,
        0,
        POINT_TILING_ACCUMULATION_FANOUT_CAP,
        pointTiling!,
        tiledImageVisitor!,
      );
      continue;
    }

    // Keep the original no-echo projection/deposit path textually intact.
    // Besides making the absent/off byte-identity contract auditable, this
    // lets its early `continue`s stay the cheapest path when balloon is off.
    if (echo === undefined) {
      // --- project through the frozen camera and bucket ---------------------
      const cw = rw0 * px + rw1 * py + rw2 * pz + rw3;
      if (cw <= 0) continue; // behind (or exactly at) the camera.
      const cx = rx0 * px + rx1 * py + rx2 * pz + rx3;
      const cy = ry0 * px + ry1 * py + ry2 * pz + ry3;
      const ndcX = cx / cw;
      const ndcY = cy / cw;
      const col = Math.floor((ndcX + 1) * 0.5 * width);
      // NDC Y points up; pixel row 0 is the top of the image, so flip.
      const row = Math.floor((1 - ndcY) * 0.5 * height);
      if (col < 0 || col >= width || row < 0 || row >= height) continue;

      const bucket = row * width + col;
      // `vis` is 1 for every map without an opacity, and `+= 1`/`* 1` are
      // exact, so the opacity-free deposit is the old `++` bit for bit.
      const hit = (hits[bucket] += vis);
      if (hit > maxHits) maxHits = hit;
      hitMass += vis;
      const o = bucket * 3;
      if (colorLUT !== undefined) {
        // c is in [0, 1]; the min guards the c === 1 edge (256 -> 255).
        const li = Math.min(255, (pc * 256) | 0) * 3;
        sumRGB[o] += colorLUT[li] * vis;
        sumRGB[o + 1] += colorLUT[li + 1] * vis;
        sumRGB[o + 2] += colorLUT[li + 2] * vis;
      } else {
        const rgb = palette[baseIdx] ?? FALLBACK_COLOR;
        sumRGB[o] += rgb[0] * vis;
        sumRGB[o + 1] += rgb[1] * vis;
        sumRGB[o + 2] += rgb[2] * vis;
      }
      continue;
    }

    // Resolve the plotted point's base color once for both deposits. Tint is
    // applied ONLY to the echo below; the primary splat remains untouched.
    let r: number;
    let g: number;
    let b: number;
    if (colorLUT !== undefined) {
      const li = Math.min(255, (pc * 256) | 0) * 3;
      r = colorLUT[li];
      g = colorLUT[li + 1];
      b = colorLUT[li + 2];
    } else {
      const rgb = palette[baseIdx] ?? FALLBACK_COLOR;
      r = rgb[0];
      g = rgb[1];
      b = rgb[2];
    }

    // Primary splat. It cannot early-continue in balloon mode: a source
    // outside (or behind) the camera can invert back into the visible frame.
    const cw = rw0 * px + rw1 * py + rw2 * pz + rw3;
    if (cw > 0) {
      const cx = rx0 * px + rx1 * py + rx2 * pz + rx3;
      const cy = ry0 * px + ry1 * py + ry2 * pz + ry3;
      const col = Math.floor((cx / cw + 1) * 0.5 * width);
      const row = Math.floor((1 - cy / cw) * 0.5 * height);
      if (col >= 0 && col < width && row >= 0 && row < height) {
        const bucket = row * width + col;
        const hit = (hits[bucket] += vis);
        if (hit > maxHits) maxHits = hit;
        hitMass += vis;
        const o = bucket * 3;
        sumRGB[o] += r * vis;
        sumRGB[o + 1] += g * vis;
        sumRGB[o + 2] += b * vis;
      }
    }

    // Echo splat: the shared CPU helper owns the inversion floor/algebra.
    // No fade and no conformal magnification term — see the module doc.
    echoSource[0] = px;
    echoSource[1] = py;
    echoSource[2] = pz;
    let er = r;
    let eg = g;
    let eb = b;
    if (echoColorLUT !== undefined) {
      const u = balloonPaletteCoordinate(echo.balloon, echoSource);
      const li = Math.min(255, (u * 256) | 0) * 3;
      er = echoColorLUT[li];
      eg = echoColorLUT[li + 1];
      eb = echoColorLUT[li + 2];
    }
    const inv = invertBalloon(echo.balloon, echoSource, echoInverted);
    const ecw = rw0 * inv[0] + rw1 * inv[1] + rw2 * inv[2] + rw3;
    if (ecw > 0) {
      const ecx = rx0 * inv[0] + rx1 * inv[1] + rx2 * inv[2] + rx3;
      const ecy = ry0 * inv[0] + ry1 * inv[1] + ry2 * inv[2] + ry3;
      const col = Math.floor((ecx / ecw + 1) * 0.5 * width);
      const row = Math.floor((1 - ecy / ecw) * 0.5 * height);
      if (col >= 0 && col < width && row >= 0 && row < height) {
        const bucket = row * width + col;
        const ew = echo.weight * vis;
        const hit = (hits[bucket] += ew);
        if (hit > maxHits) maxHits = hit;
        hitMass += ew;
        const o = bucket * 3;
        const t = echo.tintStrength;
        sumRGB[o] += (er + (echo.tint[0] - er) * t) * ew;
        sumRGB[o + 1] += (eg + (echo.tint[1] - eg) * t) * ew;
        sumRGB[o + 2] += (eb + (echo.tint[2] - eb) * t) * ew;
      }
    }
  }

  hist.orbit = [x, y, z];
  hist.orbitColor = c;
  hist.orbitPrevBase = prevBase;
  hist.orbitChaosLeft = chaosLeft;
  hist.maxHits = maxHits;
  hist.hitMass = hitMass;
  return hist;
}

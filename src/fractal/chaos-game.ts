/**
 * The IFS chaos game: `runChaosGame` records one orbit into a point cloud.
 * This module is the one import path for the 3D game.
 *
 * WHERE IT LIVES: `chaos-game-prepare.ts` (what a run works out once, and the
 * plot policy), `chaos-game-orbit.ts` (the reference step and plot seam),
 * `chaos-game-emitters.ts` (shape emitters) and `chaos-game-tiled.ts` (the
 * bounded tiled Points recorder, which differs by its output accounting and
 * resume state). The 4D twins carry a `-4d` suffix; emitters have none.
 */

import { createEmitterStream, emitterSeed } from "./chaos-game-emitters";
import {
  CHAOS_SUB_ORBIT_POINTS,
  ESCAPE_LIMIT,
  WARMUP_ITERATIONS,
  chaosPointIteration,
  chaosRefuseIteration,
  pickIndex,
  pickScheduleIndex,
  stepOrbit,
} from "./chaos-game-orbit";
import {
  NO_SYMMETRY,
  emptyBounds,
  prepareChaosGame,
} from "./chaos-game-prepare";
import { depthOffsetZ } from "./depth-lift";
import type { IterationRng, Rng } from "./rng";
import type {
  Bounds,
  DepthLift,
  HybridSchedule,
  SymmetryParams,
  Transform,
} from "./types";
export {
  transformHasEmitter,
  systemHasEmitters,
  emitterSamplerCapability,
  prepareEmitters,
  emitterSeed,
  createEmitterStream,
  type EmitterSampler,
  type EmitterSamplerUnsupportedReason,
  type EmitterSamplerCapability,
  type EmitterStream,
} from "./chaos-game-emitters";
export {
  MAX_TRANSFORMS,
  DEFAULT_COLOR_SPEED,
  resolveFinalColor,
  resolvePlotWeight,
  preparePlotWeights,
  pointKeepHash,
  visiblePointIndices,
  compactPoints,
  derivedColorIndex,
  resolveChaosEntry,
  chaosRowIsNonTrivial,
  systemHasChaos,
  buildChaosSelection,
  MAX_SCHEDULE_DEPTH,
  buildScheduleTable,
  resolveScheduleDepth,
  prepareSchedule,
  effectiveSymmetryOrder,
  expandedSlotWeights,
  symmetryRotation,
  prepareChaosGame,
  type ChaosSelection,
  type PreparedSchedule,
  type PreparedChaosGame,
} from "./chaos-game-prepare";
export {
  WARMUP_ITERATIONS,
  ESCAPE_LIMIT,
  CHAOS_SUB_ORBIT_POINTS,
  chaosPointIteration,
  chaosRefuseIteration,
  pickScheduleIndex,
  pickIndex,
  stepOrbit,
  plotPoint,
  type OrbitStep,
} from "./chaos-game-orbit";
export {
  runChaosGameTiledPoints,
  type TiledChaosGameResult,
} from "./chaos-game-tiled";

/** Result of running the chaos game: a flat point cloud plus metadata. */
export interface ChaosGameResult {
  /** Interleaved xyz positions, length `count * 3`. */
  positions: Float32Array;
  /** Index of the transform that produced each point, length `count`. */
  transformIndices: Uint8Array;
  /** Number of points generated. */
  count: number;
  /** Spatial extent of the cloud, used for normalized coloring. */
  bounds: Bounds;
}

/**
 * Render an iterated function system with the "chaos game": starting from a
 * random point, repeatedly pick a random transform and apply it, recording each
 * landing spot. The cloud converges on the system's attractor — the fractal.
 *
 * Pass a seeded {@link Rng} for reproducible output (tests); the app passes
 * `Math.random`. Returns an empty result when there are no transforms or no
 * points were requested.
 *
 * An optional `finalTransform` is applied to every point *as it is plotted*
 * (fractal-flame terminology) — a lens over the whole cloud that never feeds
 * back into the orbit. Omit it (or pass `null`) and the loop takes the exact
 * same path, and consumes the RNG identically, as before the feature existed.
 *
 * An optional `symmetry` (defaults to order 1, the identity) draws
 * from `effectiveSymmetryOrder(symmetry.order, transforms.length)` rotated
 * copies of the transform set instead of just the base maps — see
 * {@link prepareChaosGame}. `transformIndices` still records the BASE map
 * index regardless, so per-transform coloring is unaffected.
 *
 * An optional `iterationRng` moves every ITERATION-LOCAL draw — a
 * stochastic variation's coin flips, the escape-reseed coordinates — onto a
 * per-iteration stream rewound to `begin(i)` at each iteration, leaving
 * `rng` to serve exactly one draw per transform pick (plus the three seeding
 * the initial point). That rigidity is what keeps two ε-different runs under
 * the same seed point-for-point correspondent — see {@link stepOrbit}'s
 * `auxRng` doc for the failure mode, and `rng.ts`'s {@link IterationRng} for
 * why the local draws key on the iteration NUMBER (a differing escape then
 * cannot offset any other iteration's dice). Omitted, every draw shares
 * `rng` — the original behavior, byte-identical for every existing caller.
 *
 * An optional `schedule` is the scheduled-hybrid post-word block
 * ({@link import("./types").HybridSchedule}): `depth` random B-maps bend
 * every point as it is plotted, AFTER the orbit and BEFORE the lens — see
 * {@link plotPoint}. Each level draws exactly once from the PRIMARY pick
 * stream, so with an `iterationRng` the pick stream's consumption stays
 * rigid (1 + depth draws per recorded iteration) and morph correspondence
 * survives. Omitted/absent, the loop is byte-identical to before the
 * parameter existed — same stream, same output, zero extra draws.
 *
 * An optional `orbit` buffer, length `numPoints * 3`, receives each
 * recorded iteration's ORBIT point: the point the next map is applied to,
 * before the post-word and the lens bend its plotted copy. It consumes no
 * draws; Glass walks it back to color a point by its recent orbit.
 *
 * The per-run setup ({@link prepareChaosGame}) and per-iteration stepping
 * ({@link stepOrbit}, {@link plotPoint}) this function drives are exported so
 * another consumer — e.g. a histogram accumulator that needs the same
 * iteration logic but a different sink — can reuse them with its own loop.
 */
export function runChaosGame(
  transforms: Transform[],
  numPoints: number,
  rng: Rng = Math.random,
  finalTransform: Transform | null = null,
  symmetry: SymmetryParams = NO_SYMMETRY,
  iterationRng?: IterationRng,
  schedule: HybridSchedule | null = null,
  depthLift: DepthLift | null = null,
  orbit: Float32Array | null = null,
): ChaosGameResult {
  if (transforms.length === 0 || numPoints <= 0) {
    return {
      positions: new Float32Array(0),
      transformIndices: new Uint8Array(0),
      count: 0,
      bounds: emptyBounds(),
    };
  }

  const prepared = prepareChaosGame(
    transforms,
    finalTransform,
    symmetry,
    schedule,
    depthLift,
  );

  const positions = new Float32Array(numPoints * 3);
  const transformIndices = new Uint8Array(numPoints);

  let x = rng() - 0.5;
  let y = rng() - 0.5;
  let z = rng() - 0.5;

  // The iteration-local stream (see the doc above): `aux` is `rng` itself in
  // the default single-stream mode, so every draw below stays byte-identical
  // to the original code; with an `iterationRng`, each iteration — warmup
  // and recording alike, numbered consecutively — rewinds it first.
  const aux = iterationRng ? iterationRng.draw : rng;

  // Graph-directed selection state (see pickIndex/CHAOS_SUB_ORBIT_POINTS).
  // Threaded unconditionally — with chaosRows null, pickIndex ignores it and
  // the update below is inert, so the chi-free path stays byte-identical.
  const chaosOn = prepared.chaosRows !== null;
  let prevBase = -1;

  for (let i = 0; i < WARMUP_ITERATIONS; i++) {
    if (iterationRng) iterationRng.begin(i);
    const s = stepOrbit(prepared, x, y, z, rng, aux, prevBase);
    x = s.x;
    y = s.y;
    z = s.z;
    prevBase = s.escaped ? -1 : s.index;
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let minR = Infinity;
  let maxR = -Infinity;

  // Hand-inlined stepOrbit + plotPoint (mirrors flame.ts's accumulateFlame
  // and voxel.ts's accumulateVoxels): at hundreds of thousands to millions
  // of points, the OrbitStep object and the two Vec3 arrays those functions
  // allocate per call become real GC pressure. Checked against the real
  // stepOrbit/plotPoint by the oracle test in chaos-game.test.ts
  // ("allocation-free oracle"), so the two paths can never silently drift
  // apart.
  const {
    affines,
    variations,
    postRotations,
    posts,
    finalAffine,
    finalWarp,
    finalPost,
  } = prepared;
  const { baseTransformCount, schedule: preparedSchedule, emitters } = prepared;
  // Emitter-sample stream: one reseedable object per run (allocation-free
  // per step), reseeded from the primary stream by exactly one draw per
  // emitter step — see emitterSeed/createEmitterStream. Inert (never
  // reseeded, never drawn) without emitters.
  const emitterStream = createEmitterStream();
  const emitterDraw = emitterStream.draw;

  // Depth lift (depth-lift.ts): with a nonzero z amount the flam3 color
  // coordinate walks here exactly as accumulateFlame's does (½ at the first
  // plotted point, blended on each pick, reset on escape and re-fuse) and
  // lifts the plotted point. Zero: c is never touched — the classic loop.
  const depthZ = prepared.depthZ;
  const colorSlots = prepared.colorIndex;
  const colorSpeeds = prepared.colorSpeed;
  let c = 0.5;

  for (let i = 0; i < numPoints; i++) {
    // Sub-orbit re-fuse (see CHAOS_SUB_ORBIT_POINTS): every K plotted points
    // under chi, reseed from the aux stream, reset to the entry pick, and
    // warm the fresh orbit up unrecorded — otherwise a block-diagonal chi
    // renders only the block the run's first entry pick landed in. Iteration
    // numbers stay a pure function of the plotted-point index
    // (chaosRefuseIteration / chaosPointIteration), so two chi runs under
    // one pinned seed remain point-for-point correspondent for morphs.
    if (chaosOn && i > 0 && i % CHAOS_SUB_ORBIT_POINTS === 0) {
      const sub = i / CHAOS_SUB_ORBIT_POINTS;
      if (iterationRng) iterationRng.begin(chaosRefuseIteration(sub));
      x = aux() - 0.5;
      y = aux() - 0.5;
      z = aux() - 0.5;
      prevBase = -1;
      for (let k = 0; k < WARMUP_ITERATIONS; k++) {
        if (iterationRng) {
          iterationRng.begin(chaosRefuseIteration(sub) + 1 + k);
        }
        const s = stepOrbit(prepared, x, y, z, rng, aux, prevBase);
        x = s.x;
        y = s.y;
        z = s.z;
        prevBase = s.escaped ? -1 : s.index;
      }
      if (depthZ !== 0) c = 0.5;
    }
    // --- inlined stepOrbit(prepared, x, y, z, rng, aux) ---------------------
    if (iterationRng) {
      iterationRng.begin(
        chaosOn ? chaosPointIteration(i) : WARMUP_ITERATIONS + i,
      );
    }
    const idx = pickIndex(prepared, rng, prevBase);
    const baseIdx = idx % baseTransformCount;
    if (depthZ !== 0) {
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
        // Nonlinear maps can send a point to infinity — or, at a
        // singularity, to NaN. The reseed guard below catches both (NaN
        // fails Number.isFinite), stopping a bad landing from poisoning the
        // orbit.
        const q = warp(ax, ay, az, aux);
        nx = q[0];
        ny = q[1];
        nz = q[2];
      }
      // The slot's POST-AFFINE, between the variation sum and the
      // post-rotation — stepOrbit's insertion exactly (this loop is its
      // hand-inlined mirror, pinned by the oracle test). Emitter steps
      // skip it (their branch replaced the pipeline it belongs to).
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
    // see stepOrbit, which this mirrors exactly. `null` (order 1, and every
    // unrotated copy-0 slot at any order) skips this, so the orbit stays
    // byte-identical to the pre-symmetry loop exactly where there is nothing
    // to rotate.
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
      nx = aux() - 0.5;
      ny = aux() - 0.5;
      nz = aux() - 0.5;
      if (depthZ !== 0) c = 0.5;
      escaped = true;
    }
    x = nx;
    y = ny;
    z = nz;
    // Selection state for the next pick — mirrors stepOrbit's escaped/index
    // contract exactly (an escape-reseed re-fuses the entry pick). Inert
    // without chi rows.
    prevBase = escaped ? -1 : baseIdx;
    // The orbit point itself, before the post-word and lens below bend the
    // plotted copy: what a caller walking the orbit back needs.
    if (orbit !== null) {
      orbit[i * 3] = x;
      orbit[i * 3 + 1] = y;
      orbit[i * 3 + 2] = z;
    }

    // --- inlined plotPoint(prepared, x, y, z, rng, aux) ----------------------
    // The plotted point is the orbit point, optionally bent by the schedule's
    // post-word and then by the final transform. The orbit state x/y/z is
    // left untouched, so neither stage ever feeds back into the iteration.
    let px = x;
    let py = y;
    let pz = z;
    if (preparedSchedule !== null) {
      // The post-word: depth B-picks off the PRIMARY stream (one draw per
      // level, plotPoint's rigidity rule), adopted only while finite.
      let sx = px;
      let sy = py;
      let sz = pz;
      for (let d = 0; d < preparedSchedule.depth; d++) {
        const b =
          preparedSchedule.affines[pickScheduleIndex(preparedSchedule, rng)];
        const bm = b.m;
        const bt = b.t;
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
    if (finalAffine !== null) {
      const fm = finalAffine.m;
      const ft = finalAffine.t;
      let fx = fm[0] * px + fm[1] * py + fm[2] * pz + ft[0];
      let fy = fm[3] * px + fm[4] * py + fm[5] * pz + ft[1];
      let fz = fm[6] * px + fm[7] * py + fm[8] * pz + ft[2];
      if (finalWarp !== null) {
        const q = finalWarp(fx, fy, fz, aux);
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
      }
    }

    if (depthZ !== 0) pz += depthOffsetZ(depthZ, c);

    positions[i * 3] = px;
    positions[i * 3 + 1] = py;
    positions[i * 3 + 2] = pz;
    // The BASE map this slot is a (possibly rotated) copy of — see
    // PreparedChaosGame.baseTransformCount — matching stepOrbit's own
    // OrbitStep.index exactly, including the escape-reseed case (idx is the
    // TRIGGERING transform, fixed before the reseed branch above runs).
    transformIndices[i] = baseIdx;

    minX = Math.min(minX, px);
    maxX = Math.max(maxX, px);
    minY = Math.min(minY, py);
    maxY = Math.max(maxY, py);
    minZ = Math.min(minZ, pz);
    maxZ = Math.max(maxZ, pz);
    const r = Math.sqrt(px * px + py * py + pz * pz);
    minR = Math.min(minR, r);
    maxR = Math.max(maxR, r);
  }

  return {
    positions,
    transformIndices,
    count: numPoints,
    bounds: { minX, maxX, minY, maxY, minZ, maxZ, minR, maxR },
  };
}

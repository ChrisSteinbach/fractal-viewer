/**
 * # 4D chaos game (born as a points-mode spike; variations, shear and the
 * lens followed, then the prepared seams the 4D renders needed)
 *
 * A dedicated, self-contained 4D path that mirrors the SHAPE of
 * `chaos-game.ts`'s {@link import("./chaos-game").runChaosGame} but does not try
 * to share its code. The house style deliberately prefers a hand-unrolled path
 * per dimension over an `n`-generic abstraction: the inner loop is the hottest
 * code in the app, and an unrolled 4-coordinate step (no arrays, no dimension
 * loop) stays branch-predictable and lets V8 keep the orbit in registers — the
 * same reason `chaos-game.ts` unrolls its 3-coordinate step. So this path
 * intentionally duplicates the escape/reseed and weighted-pick logic rather than
 * generalising `chaos-game.ts`. The few genuinely-shared *constants*
 * (`WARMUP_ITERATIONS`, `ESCAPE_LIMIT`, `MAX_TRANSFORMS`) ARE imported from
 * there, so the two paths can never drift on those.
 *
 * The path carries the same nonlinear apparatus the 3D path has: per-transform
 * {@link composeVariations4} blends (applied after each map's affine, before the
 * escape check) and an optional plot-time final-transform lens — so an embedded
 * 3D system reproduces its warps and lens faithfully. A system with no
 * variations and no lens takes the exact same code path, and consumes the RNG
 * identically, as before those were added (the blend/lens are `null`).
 *
 * It carries the kaleidoscope too (`symmetry`, defaulting to the order-1
 * identity): a 4D simple rotation fixes a PLANE where a 3D one fixes an
 * axis, and 4D additionally admits the DOUBLE rotation a
 * {@link SymmetryParams.twist} asks for — two orthogonal planes turning at
 * once, which has no 3D counterpart. `affine4.ts`'s {@link symmetryRotation4}
 * generates both, and reproduces the 3D `symmetryRotation` entry for entry on
 * the three w-free planes at twist 0, so a flat system's kaleidoscope survives
 * being routed through this path unchanged.
 *
 * For the 4D flame/solid renders, the per-run setup and per-iteration
 * stepping are hoisted into their own exported seams —
 * {@link prepareChaosGame4}, {@link pickIndex4},
 * {@link stepOrbit4}, {@link plotPoint4} — the 4D twins of `chaos-game.ts`'s
 * `prepareChaosGame`/`pickIndex`/`stepOrbit`/`plotPoint`. This is what lets a
 * future 4D histogram accumulator (a `flame-gpu.ts`-style hand-inlined hot loop)
 * drive the exact same tested stepping logic {@link runChaosGame4} does, rather
 * than duplicating it a third time. `runChaosGame4` itself is refactored to call
 * these seams, but its RNG consumption order is unchanged bit-for-bit — see the
 * golden-pin regression test in `chaos-game-4d.test.ts`.
 *
 * WHERE IT LIVES: this module records the ordinary cloud and is the one import
 * path for the 4D game. `chaos-game-prepare-4d.ts` (what a run works out once),
 * `chaos-game-orbit-4d.ts` (the reference step and plot seam) and
 * `chaos-game-tiled-4d.ts` (the bounded tiled Points recorder) are its siblings.
 * Selection, weights, color policy and emitters are imported from the 3D twin's
 * `chaos-game-prepare.ts`, `chaos-game-orbit.ts` and `chaos-game-emitters.ts`.
 */

import { createEmitterStream, emitterSeed } from "./chaos-game-emitters";
import {
  CHAOS_SUB_ORBIT_POINTS,
  ESCAPE_LIMIT,
  WARMUP_ITERATIONS,
  chaosPointIteration,
  chaosRefuseIteration,
  pickScheduleIndex,
} from "./chaos-game-orbit";
import { pickIndex4, stepOrbit4 } from "./chaos-game-orbit-4d";
import {
  NO_SYMMETRY4,
  emptyBounds4,
  prepareChaosGame4,
} from "./chaos-game-prepare-4d";
import { depthOffsetZ } from "./depth-lift";
import type { IterationRng, Rng } from "./rng";
import type {
  Bounds4,
  DepthLift,
  HybridSchedule,
  SymmetryParams,
  Transform4,
  Vec4,
} from "./types";
export {
  prepareSchedule4,
  prepareChaosGame4,
  type PreparedSchedule4,
  type PreparedChaosGame4,
} from "./chaos-game-prepare-4d";
export {
  pickIndex4,
  stepOrbit4,
  plotPoint4,
  type OrbitStep4,
} from "./chaos-game-orbit-4d";
export {
  runChaosGame4TiledPoints,
  type TiledChaosGame4Result,
} from "./chaos-game-tiled-4d";

/**
 * Result of running the 4D chaos game: the cloud split into a shader-ready
 * interleaved `xyz` buffer and a separate `w` buffer, plus bounds and a framing
 * sphere.
 */
export interface ChaosGame4Result {
  /** Interleaved xyz positions, length `count * 3` (shader-ready as-is). */
  positions: Float32Array;
  /**
   * The fourth coordinate per point, length `count`. Kept SEPARATE from
   * `positions` so the scene can upload it as its own vertex attribute with
   * zero repacking — the renderer colours by `w` while positioning by `xyz`.
   */
  w: Float32Array;
  /** Index of the transform that produced each point, length `count`. */
  transformIndices: Uint8Array;
  /** Number of points generated. */
  count: number;
  /**
   * Axis-aligned extent of the cloud (all four coordinates). The box's
   * half-extents also drive the shader's rotation-covariant w-colour
   * amplitude.
   */
  bounds: Bounds4;
  /** Center of the bounds box: where the view's signed-w signal reads zero.
   * NOT the point the view tumbles about, because one stray point moves it
   * (`framing-bounds.ts`'s `framingPivot4`). */
  center: Vec4;
  /**
   * EXACT maximum Euclidean 4D distance from {@link center} over every emitted
   * point (not the box half-diagonal bound). Rotation-invariant, so the
   * frustum-culling sphere `setPoints4` builds from it stays valid at every
   * tumble angle without re-running as the view turns.
   */
  radius: number;
  /** Exact maximum distance from the 4D ORIGIN over every emitted point.
   * Unlike {@link radius}, this is the origin-centred full-cloud ball Solid's
   * floor drops under, and the balloon sphere of a system with no surface
   * estimator (`balloon-ball.ts`): slice-independent, so neither can pulse
   * or resize with the frozen slice snapshot. Computed in
   * the same second pass as `radius`, with no extra worker traversal. */
  originRadius: number;
}

function emptyResult(): ChaosGame4Result {
  return {
    positions: new Float32Array(0),
    w: new Float32Array(0),
    transformIndices: new Uint8Array(0),
    count: 0,
    bounds: emptyBounds4(),
    center: [0, 0, 0, 0],
    radius: 0,
    originRadius: 0,
  };
}

/**
 * Run a 4D iterated function system with the chaos game — the 4D sibling of
 * {@link import("./chaos-game").runChaosGame}. Starting from a random seed
 * point, repeatedly pick a random transform (weighted by
 * {@link Transform4.weight}), apply its composed affine and then its nonlinear
 * {@link composeVariations4} blend, and record each landing spot; the cloud
 * converges on the system's 4D attractor.
 *
 * An optional `finalTransform` is applied to every point *as it is plotted*
 * (fractal-flame terminology) — a lens over the whole cloud that never feeds
 * back into the orbit, exactly like the 3D path's final transform. Omit it (or
 * pass `null`) and the recording loop takes the same path, and consumes the RNG
 * identically, as without it.
 *
 * Pass a seeded {@link Rng} for reproducible output (tests); the app passes
 * `Math.random`. Returns an empty result (zero-length arrays, zero bounds,
 * origin center, radius 0) when there are no transforms or no points requested,
 * mirroring the 3D path — this early return happens BEFORE
 * {@link prepareChaosGame4} is called, so an empty system never pays for (or
 * risks) the `MAX_TRANSFORMS` check on an empty array. Throws `RangeError`
 * past {@link MAX_TRANSFORMS} (the Uint8 transform-index cap) via
 * {@link prepareChaosGame4}.
 *
 * An optional `symmetry` (defaults to order 1, the identity) draws
 * from `effectiveSymmetryOrder(symmetry.order, transforms.length)` rotated
 * copies of the transform set instead of just the base maps — see
 * {@link prepareChaosGame4}. `transformIndices` still records the BASE map
 * index regardless, so per-transform coloring is unaffected. It sits in the
 * same positional slot `runChaosGame` gives it, so the two signatures stay
 * readable side by side.
 *
 * An optional `iterationRng` moves every iteration-local draw — a
 * stochastic variation's coin flips, the escape-reseed coordinates — onto a
 * per-iteration stream, mirroring `runChaosGame`'s parameter of the same
 * name; see that doc (and `rng.ts`'s `IterationRng`) for the
 * morph-correspondence rationale. Omitted, every draw shares `rng` — the
 * original behavior, byte-identical for every existing caller.
 *
 * An optional `orbit` buffer, length `numPoints * 4`, receives each
 * recorded iteration's 4D orbit point, before the post-word and lens —
 * `runChaosGame`'s parameter of the same name.
 *
 * The per-run setup ({@link prepareChaosGame4}) and per-iteration stepping
 * ({@link stepOrbit4}, {@link plotPoint4}) this function drives are exported so
 * another consumer — e.g. a future 4D histogram accumulator that needs the
 * same iteration logic but a different sink — can reuse them with its own
 * loop.
 */
export function runChaosGame4(
  transforms: Transform4[],
  numPoints: number,
  rng: Rng = Math.random,
  finalTransform: Transform4 | null = null,
  symmetry: SymmetryParams = NO_SYMMETRY4,
  iterationRng?: IterationRng,
  schedule: HybridSchedule | null = null,
  depthLift: DepthLift | null = null,
  orbit: Float32Array | null = null,
): ChaosGame4Result {
  if (transforms.length === 0 || numPoints <= 0) {
    return emptyResult();
  }

  const prepared = prepareChaosGame4(
    transforms,
    finalTransform,
    symmetry,
    schedule,
    depthLift,
  );

  const positions = new Float32Array(numPoints * 3);
  const wBuffer = new Float32Array(numPoints);
  const transformIndices = new Uint8Array(numPoints);

  let x = rng() - 0.5;
  let y = rng() - 0.5;
  let z = rng() - 0.5;
  let w = rng() - 0.5;

  // The iteration-local stream (see the doc above): `aux` is `rng` itself in
  // the default single-stream mode, so every draw below stays byte-identical
  // to the original code; with an `iterationRng`, each iteration — warmup
  // and recording alike, numbered consecutively — rewinds it first.
  const aux = iterationRng ? iterationRng.draw : rng;

  // Graph-directed selection state — see runChaosGame's identical threading
  // (inert without chi rows, byte-identical stream either way).
  const chaosOn = prepared.chaosRows !== null;
  let prevBase = -1;

  // Warm up so the orbit settles onto the attractor before we start recording.
  for (let i = 0; i < WARMUP_ITERATIONS; i++) {
    if (iterationRng) iterationRng.begin(i);
    const s = stepOrbit4(prepared, x, y, z, w, rng, aux, prevBase);
    x = s.x;
    y = s.y;
    z = s.z;
    w = s.w;
    prevBase = s.escaped ? -1 : s.index;
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let minW = Infinity;
  let maxW = -Infinity;

  // Hand-inlined stepOrbit4 + plotPoint4 (mirrors flame-4d.ts's
  // accumulateFlame4 and voxel-4d.ts's accumulateVoxels4): at hundreds of
  // thousands to millions of points, the OrbitStep4 object and the two Vec4
  // arrays those functions allocate per call become real GC pressure.
  // Checked against the real stepOrbit4/plotPoint4 by the oracle test in
  // chaos-game-4d.test.ts ("allocation-free oracle"), so the two paths can
  // never silently drift apart.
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
  // Emitter-sample stream — runChaosGame's per-run reseedable object, one
  // primary seed draw per emitter step (see chaos-game.ts's emitterSeed).
  const emitterStream = createEmitterStream();
  const emitterDraw = emitterStream.draw;
  // Depth lift (depth-lift.ts) — runChaosGame's walk and z offset, plus
  // the producing base map's w sheet. Both off: the classic loop.
  const depthZ = prepared.depthZ;
  const depthW = prepared.depthW;
  const colorSlots = prepared.colorIndex;
  const colorSpeeds = prepared.colorSpeed;
  let c = 0.5;

  for (let i = 0; i < numPoints; i++) {
    // Sub-orbit re-fuse — runChaosGame's chi block, four coordinates (see
    // chaos-game.ts's CHAOS_SUB_ORBIT_POINTS): reseed from the aux stream,
    // reset to the entry pick, warm up unrecorded, iteration numbers a pure
    // function of the plotted-point index.
    if (chaosOn && i > 0 && i % CHAOS_SUB_ORBIT_POINTS === 0) {
      const sub = i / CHAOS_SUB_ORBIT_POINTS;
      if (iterationRng) iterationRng.begin(chaosRefuseIteration(sub));
      x = aux() - 0.5;
      y = aux() - 0.5;
      z = aux() - 0.5;
      w = aux() - 0.5;
      prevBase = -1;
      for (let k = 0; k < WARMUP_ITERATIONS; k++) {
        if (iterationRng) {
          iterationRng.begin(chaosRefuseIteration(sub) + 1 + k);
        }
        const s = stepOrbit4(prepared, x, y, z, w, rng, aux, prevBase);
        x = s.x;
        y = s.y;
        z = s.z;
        w = s.w;
        prevBase = s.escaped ? -1 : s.index;
      }
      if (depthZ !== 0) c = 0.5;
    }
    // --- inlined stepOrbit4(prepared, x, y, z, w, rng, aux) -----------------
    if (iterationRng) {
      iterationRng.begin(
        chaosOn ? chaosPointIteration(i) : WARMUP_ITERATIONS + i,
      );
    }
    const idx = pickIndex4(prepared, rng, prevBase);
    const baseIdx = idx % baseTransformCount;
    if (depthZ !== 0) {
      const speed = colorSpeeds[baseIdx];
      c = c * (1 - speed) + colorSlots[baseIdx] * speed;
    }
    const emitter = emitters !== null ? emitters[baseIdx] : null;
    let nx: number;
    let ny: number;
    let nz: number;
    let nw: number;
    if (emitter !== null) {
      // Condensation step — stepOrbit4's emitter branch exactly: one
      // primary seed draw, the 3D sample embedded at w = 0 (the m[3]/m[7]/
      // m[11]/m[15] column drops out), the slot's 4D affine as the pose.
      emitterStream.reseed(emitterSeed(rng));
      const sample = emitter(emitterDraw);
      const aff = affines[idx];
      const m = aff.m;
      const t = aff.t;
      nx = m[0] * sample[0] + m[1] * sample[1] + m[2] * sample[2] + t[0];
      ny = m[4] * sample[0] + m[5] * sample[1] + m[6] * sample[2] + t[1];
      nz = m[8] * sample[0] + m[9] * sample[1] + m[10] * sample[2] + t[2];
      nw = m[12] * sample[0] + m[13] * sample[1] + m[14] * sample[2] + t[3];
    } else {
      const aff = affines[idx];
      const m = aff.m;
      const t = aff.t;
      const ax = m[0] * x + m[1] * y + m[2] * z + m[3] * w + t[0];
      const ay = m[4] * x + m[5] * y + m[6] * z + m[7] * w + t[1];
      const az = m[8] * x + m[9] * y + m[10] * z + m[11] * w + t[2];
      const aw = m[12] * x + m[13] * y + m[14] * z + m[15] * w + t[3];

      const warp = variations[idx];
      if (warp === null) {
        nx = ax;
        ny = ay;
        nz = az;
        nw = aw;
      } else {
        // Nonlinear maps can send a point to infinity — or, at a
        // singularity, to NaN. The reseed guard below catches both (NaN
        // fails Number.isFinite), stopping a bad landing from poisoning the
        // orbit.
        const q = warp(ax, ay, az, aw, aux);
        nx = q[0];
        ny = q[1];
        nz = q[2];
        nw = q[3];
      }
      // The slot's POST-AFFINE — stepOrbit4's insertion exactly (this loop
      // is its hand-inlined mirror). Emitter steps skip it.
      const slotPost = posts[idx];
      if (slotPost !== null) {
        const sm = slotPost.m;
        const st = slotPost.t;
        const sx = sm[0] * nx + sm[1] * ny + sm[2] * nz + sm[3] * nw + st[0];
        const sy = sm[4] * nx + sm[5] * ny + sm[6] * nz + sm[7] * nw + st[1];
        const sz = sm[8] * nx + sm[9] * ny + sm[10] * nz + sm[11] * nw + st[2];
        const sw =
          sm[12] * nx + sm[13] * ny + sm[14] * nz + sm[15] * nw + st[3];
        nx = sx;
        ny = sy;
        nz = sz;
        nw = sw;
      }
    }

    // Symmetry: rotate this slot's FULL affine + variation output —
    // see stepOrbit4, which this mirrors exactly. `null` (order 1, and every
    // unrotated copy-0 slot at any order) skips this, so the orbit stays
    // byte-identical to the pre-symmetry loop exactly where there is nothing
    // to rotate.
    const post = postRotations[idx];
    if (post !== null) {
      const rx = post[0] * nx + post[1] * ny + post[2] * nz + post[3] * nw;
      const ry = post[4] * nx + post[5] * ny + post[6] * nz + post[7] * nw;
      const rz = post[8] * nx + post[9] * ny + post[10] * nz + post[11] * nw;
      const rw = post[12] * nx + post[13] * ny + post[14] * nz + post[15] * nw;
      nx = rx;
      ny = ry;
      nz = rz;
      nw = rw;
    }

    let escaped = false;
    if (
      !Number.isFinite(nx) ||
      !Number.isFinite(ny) ||
      !Number.isFinite(nz) ||
      !Number.isFinite(nw) ||
      Math.abs(nx) > ESCAPE_LIMIT ||
      Math.abs(ny) > ESCAPE_LIMIT ||
      Math.abs(nz) > ESCAPE_LIMIT ||
      Math.abs(nw) > ESCAPE_LIMIT
    ) {
      nx = aux() - 0.5;
      ny = aux() - 0.5;
      nz = aux() - 0.5;
      nw = aux() - 0.5;
      if (depthZ !== 0) c = 0.5;
      escaped = true;
    }
    x = nx;
    y = ny;
    z = nz;
    w = nw;
    // Selection state for the next pick — stepOrbit4's escaped/index
    // contract exactly. Inert without chi rows.
    prevBase = escaped ? -1 : baseIdx;
    // The orbit point itself, before the post-word and lens bend the
    // plotted copy: what a caller walking the orbit back needs.
    if (orbit !== null) {
      orbit[i * 4] = x;
      orbit[i * 4 + 1] = y;
      orbit[i * 4 + 2] = z;
      orbit[i * 4 + 3] = w;
    }

    // --- inlined plotPoint4(prepared, x, y, z, w, rng, aux) -----------------
    // The plotted point is the orbit point, optionally bent by the schedule's
    // post-word and then through the lens (final transform's affine + warp).
    // The orbit state x/y/z/w is left untouched, so neither stage ever feeds
    // back into the iteration.
    let px = x;
    let py = y;
    let pz = z;
    let pw = w;
    if (preparedSchedule !== null) {
      // The post-word: depth B-picks off the PRIMARY stream (one draw per
      // level, plotPoint4's rigidity rule), adopted only while finite.
      let sx = px;
      let sy = py;
      let sz = pz;
      let sw = pw;
      for (let d = 0; d < preparedSchedule.depth; d++) {
        const b =
          preparedSchedule.affines[pickScheduleIndex(preparedSchedule, rng)];
        const bm = b.m;
        const bt = b.t;
        const nx = bm[0] * sx + bm[1] * sy + bm[2] * sz + bm[3] * sw + bt[0];
        const ny = bm[4] * sx + bm[5] * sy + bm[6] * sz + bm[7] * sw + bt[1];
        const nz = bm[8] * sx + bm[9] * sy + bm[10] * sz + bm[11] * sw + bt[2];
        const nw =
          bm[12] * sx + bm[13] * sy + bm[14] * sz + bm[15] * sw + bt[3];
        sx = nx;
        sy = ny;
        sz = nz;
        sw = nw;
      }
      if (
        Number.isFinite(sx) &&
        Number.isFinite(sy) &&
        Number.isFinite(sz) &&
        Number.isFinite(sw)
      ) {
        px = sx;
        py = sy;
        pz = sz;
        pw = sw;
      }
    }
    if (finalAffine !== null) {
      const fm = finalAffine.m;
      const ft = finalAffine.t;
      let fx = fm[0] * px + fm[1] * py + fm[2] * pz + fm[3] * pw + ft[0];
      let fy = fm[4] * px + fm[5] * py + fm[6] * pz + fm[7] * pw + ft[1];
      let fz = fm[8] * px + fm[9] * py + fm[10] * pz + fm[11] * pw + ft[2];
      let fw = fm[12] * px + fm[13] * py + fm[14] * pz + fm[15] * pw + ft[3];
      if (finalWarp !== null) {
        const q = finalWarp(fx, fy, fz, fw, aux);
        fx = q[0];
        fy = q[1];
        fz = q[2];
        fw = q[3];
      }
      // The lens's own post-affine, after its variation blend — plotPoint4's
      // lens order exactly.
      if (finalPost !== null) {
        const pm = finalPost.m;
        const pt = finalPost.t;
        const gx = pm[0] * fx + pm[1] * fy + pm[2] * fz + pm[3] * fw + pt[0];
        const gy = pm[4] * fx + pm[5] * fy + pm[6] * fz + pm[7] * fw + pt[1];
        const gz = pm[8] * fx + pm[9] * fy + pm[10] * fz + pm[11] * fw + pt[2];
        const gw =
          pm[12] * fx + pm[13] * fy + pm[14] * fz + pm[15] * fw + pt[3];
        fx = gx;
        fy = gy;
        fz = gz;
        fw = gw;
      }
      if (
        Number.isFinite(fx) &&
        Number.isFinite(fy) &&
        Number.isFinite(fz) &&
        Number.isFinite(fw)
      ) {
        px = fx;
        py = fy;
        pz = fz;
        pw = fw;
      }
    }

    if (depthZ !== 0) pz += depthOffsetZ(depthZ, c);
    if (depthW !== null) pw += depthW[baseIdx];

    positions[i * 3] = px;
    positions[i * 3 + 1] = py;
    positions[i * 3 + 2] = pz;
    wBuffer[i] = pw;
    // The BASE map this slot is a (possibly rotated) copy of — see
    // PreparedChaosGame4.baseTransformCount — matching stepOrbit4's own
    // OrbitStep4.index exactly, including the escape-reseed case (idx is the
    // TRIGGERING transform, fixed before the reseed branch above runs).
    transformIndices[i] = baseIdx;

    if (px < minX) minX = px;
    if (px > maxX) maxX = px;
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
    if (pz < minZ) minZ = pz;
    if (pz > maxZ) maxZ = pz;
    if (pw < minW) minW = pw;
    if (pw > maxW) maxW = pw;
  }

  const center: Vec4 = [
    (minX + maxX) / 2,
    (minY + maxY) / 2,
    (minZ + maxZ) / 2,
    (minW + maxW) / 2,
  ];

  // Second pass: the EXACT max Euclidean distance from center (see `radius`
  // doc). Reads the Float32-rounded values we actually emitted, so the radius
  // genuinely bounds the stored cloud rather than the pre-rounding orbit.
  let radiusSq = 0;
  let originRadiusSq = 0;
  for (let i = 0; i < numPoints; i++) {
    const px = positions[i * 3];
    const py = positions[i * 3 + 1];
    const pz = positions[i * 3 + 2];
    const pw = wBuffer[i];
    const dx = px - center[0];
    const dy = py - center[1];
    const dz = pz - center[2];
    const dw = pw - center[3];
    const d2 = dx * dx + dy * dy + dz * dz + dw * dw;
    if (d2 > radiusSq) radiusSq = d2;
    const originD2 = px * px + py * py + pz * pz + pw * pw;
    if (originD2 > originRadiusSq) originRadiusSq = originD2;
  }
  const radius = Math.sqrt(radiusSq);
  const originRadius = Math.sqrt(originRadiusSq);

  return {
    positions,
    w: wBuffer,
    transformIndices,
    count: numPoints,
    bounds: { minX, maxX, minY, maxY, minZ, maxZ, minW, maxW },
    center,
    radius,
    originRadius,
  };
}

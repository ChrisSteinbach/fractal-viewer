import { composeAffine4, toTransform4 } from "../shape/affine4";
import { resolveChaosEntry } from "../chaos/chaos-game-prepare";
import { transformHasEmitter } from "../chaos/chaos-game-emitters";
import type { prepareSchedule } from "../chaos/chaos-game-prepare";
import { runChaosGame4 } from "../chaos/chaos-game-4d";
import type { ChaosGame4Result } from "../chaos/chaos-game-4d";
import { condensationBoundingRadius4 } from "../shape/condensation-de";
import type { CondensationDE4 } from "../shape/condensation-de";
import { mulberry32 } from "../shape/rng";
import { chaosComponentIds, coverageProbeWindows } from "./surface-de-bounds";
import {
  ESCAPE_FACTOR,
  PROBE_POINTS,
  PROBE_SEED,
  RADIUS_PAD,
} from "./surface-de-state";
import type { SurfaceChaosDE } from "./surface-de-state";
import type {
  SurfaceDE4,
  SurfaceDE4Map,
  SurfaceLevelBound4,
  SurfaceScheduleDE4,
} from "./surface-de-state-4d";
import {
  pureFoldVariation,
  foldLipschitz,
  isActive,
} from "./surface-de-transforms";
import type { MapSigmas } from "./surface-de-transforms";
import {
  applyPureFold4,
  isIdentityAffine4,
  singularValues4,
  transformSigmas4,
} from "./surface-de-transforms-4d";
import type {
  HybridSchedule,
  SymmetryParams,
  SymmetryPlane,
  Transform,
  Transform4,
} from "../shape/types";
import type { Vec4 } from "../shape/vec";

/**
 * The origin-anchored balls a 4D Surface build certifies, and the radius
 * band its colour ramp normalises by. The 3D twin is
 * `surface-de-bounds.ts`, whose probe coverage and component rules this
 * imports.
 */

/** The xyz/w/indices/count slice of {@link ChaosGame4Result} the bounds
 * build and the native calibration read, plus the bounds-box center the
 * radius band normalizes against; a merged coverage cloud carries no
 * box/radius fields beyond that, and nothing downstream reads them. */
export interface SurfaceProbeCloud4 {
  positions: Float32Array;
  w: Float32Array;
  transformIndices: Uint8Array;
  count: number;
  center: Vec4;
}

/** Concatenate 4D probe windows — {@link mergeChaosProbes}' twin, with the
 * separate w lane and the recomputed bounds-box center. */
function mergeProbeWindows4(
  windows: readonly ChaosGame4Result[],
): SurfaceProbeCloud4 {
  let total = 0;
  for (const window of windows) total += window.count;
  const positions = new Float32Array(total * 3);
  const w = new Float32Array(total);
  const transformIndices = new Uint8Array(total);
  let offset = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let minW = Infinity;
  let maxW = -Infinity;
  for (const window of windows) {
    positions.set(window.positions.subarray(0, window.count * 3), offset * 3);
    w.set(window.w.subarray(0, window.count), offset);
    transformIndices.set(
      window.transformIndices.subarray(0, window.count),
      offset,
    );
    for (let i = 0; i < window.count; i++) {
      const x = window.positions[i * 3];
      const y = window.positions[i * 3 + 1];
      const z = window.positions[i * 3 + 2];
      const ww = window.w[i];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
      if (ww < minW) minW = ww;
      if (ww > maxW) maxW = ww;
    }
    offset += window.count;
  }
  return {
    positions,
    w,
    transformIndices,
    count: total,
    center: [
      (minX + maxX) / 2,
      (minY + maxY) / 2,
      (minZ + maxZ) / 2,
      (minW + maxW) / 2,
    ],
  };
}

/**
 * The certified origin-centred invariant radius for a transform SUBSET in
 * 4D — the 3D `invariantClosureRadius`'s twin about the anchored origin
 * (symmetry rotations are isometries about it, so no sector loop). `indices`
 * are GLOBAL transform indices into `transforms`/`lifted`; `sigmas` is the
 * caller's full-list analysis.
 */
function invariantClosureRadius4(
  transforms: readonly Transform[],
  lifted: readonly Transform4[],
  indices: readonly number[],
  sigmas: readonly MapSigmas[],
  emitters: readonly { center: Vec4; radius: number }[],
  center: Vec4 = [0, 0, 0, 0],
): number {
  let radius = 0;
  for (const emitter of emitters) {
    radius = Math.max(
      radius,
      Math.hypot(
        emitter.center[0] - center[0],
        emitter.center[1] - center[1],
        emitter.center[2] - center[2],
        emitter.center[3] - center[3],
      ) + emitter.radius,
    );
  }
  for (const i of indices) {
    const affine = composeAffine4(lifted[i]);
    let image: Vec4 = [
      affine.m[0] * center[0] +
        affine.m[1] * center[1] +
        affine.m[2] * center[2] +
        affine.m[3] * center[3] +
        affine.t[0],
      affine.m[4] * center[0] +
        affine.m[5] * center[1] +
        affine.m[6] * center[2] +
        affine.m[7] * center[3] +
        affine.t[1],
      affine.m[8] * center[0] +
        affine.m[9] * center[1] +
        affine.m[10] * center[2] +
        affine.m[11] * center[3] +
        affine.t[2],
      affine.m[12] * center[0] +
        affine.m[13] * center[1] +
        affine.m[14] * center[2] +
        affine.m[15] * center[3] +
        affine.t[3],
    ];
    const fold = pureFoldVariation(transforms[i]);
    const postLive =
      lifted[i].post4 !== undefined && !isIdentityAffine4(lifted[i].post4);
    let lipschitz = postLive
      ? singularValues4(lifted[i].post4!.m).max * singularValues4(affine.m).max
      : sigmas[i].max;
    if (fold) {
      image = applyPureFold4(fold, image[0], image[1], image[2], image[3]);
      lipschitz *= foldLipschitz(fold);
    }
    if (postLive) {
      const pm = lifted[i].post4!.m;
      const pt = lifted[i].post4!.t;
      image = [
        pm[0] * image[0] +
          pm[1] * image[1] +
          pm[2] * image[2] +
          pm[3] * image[3] +
          pt[0],
        pm[4] * image[0] +
          pm[5] * image[1] +
          pm[6] * image[2] +
          pm[7] * image[3] +
          pt[1],
        pm[8] * image[0] +
          pm[9] * image[1] +
          pm[10] * image[2] +
          pm[11] * image[3] +
          pt[2],
        pm[12] * image[0] +
          pm[13] * image[1] +
          pm[14] * image[2] +
          pm[15] * image[3] +
          pt[3],
      ];
    }
    radius = Math.max(
      radius,
      Math.hypot(
        image[0] - center[0],
        image[1] - center[1],
        image[2] - center[2],
        image[3] - center[3],
      ) /
        (1 - lipschitz),
    );
  }
  return radius * RADIUS_PAD + 1e-3;
}

/** Near-smallest enclosing ball of an interleaved-xyzw point cloud — the
 * 3D `fitEnclosingBall` mirrored in four coordinates (same deterministic
 * Ritter construction). A flat cloud keeps `w = 0` and the same distances
 * as its 3D twin, so the flat 3D/4D alignment pin holds. */
function fitEnclosingBall4(points: Float64Array): {
  center: Vec4;
  radius: number;
} {
  const n = points.length / 4;
  if (n === 0) return { center: [0, 0, 0, 0], radius: 0 };
  const farthestFrom = (x: number, y: number, z: number, w: number): number => {
    let bestD = -1;
    let bestI = 0;
    for (let i = 0; i < n; i++) {
      const dx = points[i * 4] - x;
      const dy = points[i * 4 + 1] - y;
      const dz = points[i * 4 + 2] - z;
      const dw = points[i * 4 + 3] - w;
      const d = dx * dx + dy * dy + dz * dz + dw * dw;
      if (d > bestD) {
        bestD = d;
        bestI = i;
      }
    }
    return bestI;
  };
  const a = farthestFrom(points[0], points[1], points[2], points[3]);
  const b = farthestFrom(
    points[a * 4],
    points[a * 4 + 1],
    points[a * 4 + 2],
    points[a * 4 + 3],
  );
  let cx = (points[a * 4] + points[b * 4]) / 2;
  let cy = (points[a * 4 + 1] + points[b * 4 + 1]) / 2;
  let cz = (points[a * 4 + 2] + points[b * 4 + 2]) / 2;
  let cw = (points[a * 4 + 3] + points[b * 4 + 3]) / 2;
  let r =
    Math.hypot(
      points[a * 4] - points[b * 4],
      points[a * 4 + 1] - points[b * 4 + 1],
      points[a * 4 + 2] - points[b * 4 + 2],
      points[a * 4 + 3] - points[b * 4 + 3],
    ) / 2;
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < n; i++) {
      const dx = points[i * 4] - cx;
      const dy = points[i * 4 + 1] - cy;
      const dz = points[i * 4 + 2] - cz;
      const dw = points[i * 4 + 3] - cw;
      const d = Math.hypot(dx, dy, dz, dw);
      if (d > r) {
        const grown = (r + d) / 2;
        const t = (d - grown) / d;
        cx += dx * t;
        cy += dy * t;
        cz += dz * t;
        cw += dw * t;
        r = grown;
      }
    }
  }
  return { center: [cx, cy, cz, cw], radius: r };
}

/**
 * Project a fitted per-component centre onto the kaleidoscope generator's
 * FIXED subspace — the 4D rules the build's origin-anchor note records:
 * order 1 keeps the fit; a nonzero twist keeps only the origin (neither
 * generator block fixes a direction); twist 0 zeroes the rotation plane's
 * two in-plane coordinates and keeps the pair the rotation never touches.
 */
function projectCenter4(
  center: Vec4,
  order: number,
  plane: SymmetryPlane,
  twist: number,
): Vec4 {
  if (order <= 1) return center;
  if (twist !== 0) return [0, 0, 0, 0];
  const inPlane: Record<SymmetryPlane, [number, number]> = {
    xy: [0, 1],
    yz: [1, 2],
    xz: [0, 2],
    xw: [0, 3],
    yw: [1, 3],
    zw: [2, 3],
  };
  const [a, b] = inPlane[plane];
  const out: Vec4 = [...center];
  out[a] = 0;
  out[b] = 0;
  return out;
}

/**
 * The origin-anchored bounding balls of the RAW attractor: the seeded probe's
 * (raised to the analytic closure where one applies), each selection
 * component's own ball written onto its maps
 * (`stateBoundCenter`/`stateBoundRadius`), and a hybrid schedule's ball per
 * global depth.
 */
export function boundSurfaceSystem4({
  transforms,
  lifted,
  symmetry,
  order,
  sigmas,
  condensation,
  chaos,
  maps,
  schedule,
  preparedSchedule,
  scheduleMaps,
  scheduleTransforms,
}: {
  transforms: Transform[];
  lifted: Transform4[];
  symmetry: SymmetryParams;
  order: number;
  sigmas: readonly MapSigmas[];
  condensation: CondensationDE4 | undefined;
  chaos: SurfaceChaosDE | undefined;
  maps: SurfaceDE4Map[];
  schedule: HybridSchedule | null | undefined;
  preparedSchedule: ReturnType<typeof prepareSchedule>;
  scheduleMaps: SurfaceDE4Map[] | null;
  scheduleTransforms: Transform[] | null;
}) {
  // Condensation makes the attractor the recursive closure
  // A = C0 union_j F_j(A), so a finite weighted probe is not a bound: it can
  // miss an arbitrarily rare translated branch.  About the 4D origin, C0 is
  // inside radius R0 and an admitted recursive map is globally L-Lipschitz,
  // hence F(B(0, R)) is inside radius |F(0)| + L R.  Therefore
  // R >= max(R0, |F(0)| / (1 - L)) is an invariant ball.  The fold L values
  // are exactly the eligibility certificates; symmetry post-rotations are
  // isometries and do not change |F(0)|.  Final lenses remain outside this
  // raw fixed point and use the existing one-shot visible-radius bound.
  let condensationInvariantRadius = 0;
  if (condensation || chaos) {
    condensationInvariantRadius = condensation
      ? condensationBoundingRadius4(condensation)
      : 0;
    for (let i = 0; i < transforms.length; i++) {
      if (!isActive(transforms[i]) || transformHasEmitter(transforms[i])) {
        continue;
      }
      const affine = composeAffine4(lifted[i]);
      let image: Vec4 = [affine.t[0], affine.t[1], affine.t[2], affine.t[3]];
      const fold = pureFoldVariation(transforms[i]);
      // The certified Lipschitz INCLUDING the map's own post (the certified
      // product form — sigma_max(post)·sigma_max(M) — since the fold's local
      // Jacobian sits between them); without a post this is exactly
      // `sigmas[i].max`, bit for bit.
      const postLive =
        lifted[i].post4 !== undefined && !isIdentityAffine4(lifted[i].post4!);
      let lipschitz = postLive
        ? singularValues4(lifted[i].post4!.m).max *
          singularValues4(affine.m).max
        : sigmas[i].max;
      if (fold) {
        image = applyPureFold4(fold, image[0], image[1], image[2], image[3]);
        lipschitz *= foldLipschitz(fold);
      }
      // The map's own post-affine, applied before the origin-distance read
      // (its translation moves the image; the SYMMETRY rotation stays
      // inert here — an isometry about the anchored origin).
      if (postLive) {
        const pm = lifted[i].post4!.m;
        const pt = lifted[i].post4!.t;
        image = [
          pm[0] * image[0] +
            pm[1] * image[1] +
            pm[2] * image[2] +
            pm[3] * image[3] +
            pt[0],
          pm[4] * image[0] +
            pm[5] * image[1] +
            pm[6] * image[2] +
            pm[7] * image[3] +
            pt[1],
          pm[8] * image[0] +
            pm[9] * image[1] +
            pm[10] * image[2] +
            pm[11] * image[3] +
            pt[2],
          pm[12] * image[0] +
            pm[13] * image[1] +
            pm[14] * image[2] +
            pm[15] * image[3] +
            pt[3],
        ];
      }
      condensationInvariantRadius = Math.max(
        condensationInvariantRadius,
        Math.hypot(...image) / (1 - lipschitz),
      );
    }
    condensationInvariantRadius =
      condensationInvariantRadius * RADIUS_PAD + 1e-3;
  }

  // Bounding radius: a seeded probe of the exact plotted set (the full
  // lifted list + kaleidoscope — weight-0 slots are simply never drawn).
  // Unlike 3D's
  // `probe.bounds.maxR` (already origin-based), `runChaosGame4`'s `radius`
  // is measured from the cloud's CENTER, not the origin (see its doc) — the
  // wrong quantity for a DE's "the attractor sits inside a sphere AROUND THE
  // ORIGIN" base case — so this re-derives the max ORIGIN distance directly
  // from the emitted points instead of reusing that field.
  //
  // The ball is ORIGIN-anchored (this module never adopted 3D's
  // probe-fit centred ball), and the origin is fixed by EVERY sector
  // generator, twist included — so the ball is invariant under the whole
  // kaleidoscope group and the sweep needs no centre projection. Recorded
  // for the port that would add a centred fit, because this is the ONE
  // place the 3D code must NOT be mirrored blindly: the subspace to project
  // a fitted centre onto is the GENERATOR's fixed subspace — at twist 0 the
  // COMPLEMENT plane of the rotation plane (zero the two in-plane
  // coordinates, keep the pair the rotation never touches), and at
  // twist != 0 the ORIGIN alone (both angles are nonzero multiples of
  // 2π/order strictly inside (0, 2π), so neither block of the generator
  // fixes a direction). Projecting a twisted fit to the origin re-measures
  // to exactly the origin ball, so 3D's "keep the fit only where its padded
  // radius beats the origin ball's" comparison retires the twisted case
  // naturally rather than through a special case; copying 3D's in-plane
  // zeroing instead would leave a twisted kaleidoscope a NON-invariant
  // centre — an unsound certificate, not merely a loose one.
  // A graph-directed selection can leave a whole component unvisited in one
  // PROBE_POINTS window (see `coverageProbeWindows`); the 4D ball is
  // origin-anchored, so a missed block shows up as an under-read maxR that
  // only the analytic closure covers — the coverage windows keep the probe
  // on the plotted set exactly as 3D's fit does. Connected graphs and
  // no-chaos systems keep the single historical window.
  const probeWindows = coverageProbeWindows(transforms, (seed) =>
    runChaosGame4(lifted, PROBE_POINTS, mulberry32(seed), null, symmetry),
  );
  const aProbe =
    probeWindows.length === 1
      ? probeWindows[0]
      : mergeProbeWindows4(probeWindows);
  let maxR = 0;
  for (let i = 0; i < aProbe.count; i++) {
    const x = aProbe.positions[i * 3];
    const y = aProbe.positions[i * 3 + 1];
    const z = aProbe.positions[i * 3 + 2];
    const w = aProbe.w[i];
    const r = Math.sqrt(x * x + y * y + z * z + w * w);
    if (r > maxR) maxR = r;
  }
  const aBoundingRadius = Math.max(
    maxR * RADIUS_PAD + 1e-3,
    condensationInvariantRadius,
  );
  // PER-COMPONENT LOCAL FRAMES: the 3D build's note one dimension up. A
  // chain never leaves its component, so each map carries its component's
  // own fitted ball (projected onto the generator's fixed subspace — see
  // `projectCenter4`) and the descent measures that chain there. The
  // origin ball stays the marcher's gate and the fallback.
  const componentIds = chaosComponentIds(transforms);
  const componentCount = componentIds
    ? componentIds.reduce((max, id) => Math.max(max, id + 1), 0)
    : 0;
  if (componentCount > 1 && !preparedSchedule) {
    const recursiveByComponent: number[][] = Array.from(
      { length: componentCount },
      () => [],
    );
    for (let i = 0; i < transforms.length; i++) {
      if (!isActive(transforms[i]) || transformHasEmitter(transforms[i])) {
        continue;
      }
      const c = componentIds![i];
      if (c >= 0) recursiveByComponent[c].push(i);
    }
    const emitterCopies = new Map<number, { center: Vec4; radius: number }[]>();
    for (const emitter of condensation?.emitters ?? []) {
      const list = emitterCopies.get(emitter.baseIndex) ?? [];
      list.push({ center: emitter.center, radius: emitter.radius });
      emitterCopies.set(emitter.baseIndex, list);
    }
    const componentCenters: Vec4[] = [];
    const componentRadii: number[] = [];
    for (let c = 0; c < componentCount; c++) {
      let count = 0;
      for (let i = 0; i < aProbe.count; i++) {
        if (componentIds![aProbe.transformIndices[i]] === c) count++;
      }
      const componentEmitters: { center: Vec4; radius: number }[] = [];
      for (let e = 0; e < transforms.length; e++) {
        if (!isActive(transforms[e]) || !transformHasEmitter(transforms[e])) {
          continue;
        }
        const reachable = recursiveByComponent[c].some((from) => {
          const row = transforms[from].chaos;
          let supported = false;
          for (const j of recursiveByComponent[c]) {
            if (resolveChaosEntry(row?.[j]) > 0) supported = true;
          }
          return !supported || resolveChaosEntry(row?.[e]) > 0;
        });
        if (reachable) componentEmitters.push(...(emitterCopies.get(e) ?? []));
      }
      const closure = (center: Vec4): number =>
        invariantClosureRadius4(
          transforms,
          lifted,
          recursiveByComponent[c],
          sigmas,
          componentEmitters,
          center,
        );
      if (count === 0) {
        componentCenters.push([0, 0, 0, 0]);
        componentRadii.push(
          Math.max(
            aBoundingRadius,
            invariantClosureRadius4(
              transforms,
              lifted,
              recursiveByComponent[c],
              sigmas,
              componentEmitters,
            ),
          ),
        );
        continue;
      }
      const pts = new Float64Array(count * 4);
      let at = 0;
      let maxR = 0;
      for (let i = 0; i < aProbe.count; i++) {
        if (componentIds![aProbe.transformIndices[i]] !== c) continue;
        const x = aProbe.positions[i * 3];
        const y = aProbe.positions[i * 3 + 1];
        const z = aProbe.positions[i * 3 + 2];
        const w = aProbe.w[i];
        pts[at * 4] = x;
        pts[at * 4 + 1] = y;
        pts[at * 4 + 2] = z;
        pts[at * 4 + 3] = w;
        at++;
        maxR = Math.max(maxR, Math.hypot(x, y, z, w));
      }
      const cFit = fitEnclosingBall4(pts);
      const projected = projectCenter4(
        cFit.center,
        order,
        symmetry.plane,
        symmetry.twist ?? 0,
      );
      let fitRadius = 0;
      for (let i = 0; i < count; i++) {
        fitRadius = Math.max(
          fitRadius,
          Math.hypot(
            pts[i * 4] - projected[0],
            pts[i * 4 + 1] - projected[1],
            pts[i * 4 + 2] - projected[2],
            pts[i * 4 + 3] - projected[3],
          ),
        );
      }
      const originR = Math.max(maxR * RADIUS_PAD + 1e-3, closure([0, 0, 0, 0]));
      const fitR = Math.max(fitRadius * RADIUS_PAD + 1e-3, closure(projected));
      const useFit = fitR < originR;
      componentCenters.push(useFit ? projected : [0, 0, 0, 0]);
      componentRadii.push(useFit ? fitR : originR);
    }
    for (const map of maps) {
      const c = componentIds![map.baseIndex];
      if (c < 0) continue;
      map.stateBoundCenter = componentCenters[c];
      map.stateBoundRadius = componentRadii[c];
    }
  }
  let probe = aProbe;
  let boundingRadius = aBoundingRadius;
  let scheduleDE: SurfaceScheduleDE4 | undefined;
  if (preparedSchedule && schedule && scheduleMaps && scheduleTransforms) {
    const depth = preparedSchedule.depth;
    const bounds = new Array<SurfaceLevelBound4>(depth + 1);
    bounds[depth] = {
      radius: aBoundingRadius,
      escapeRadius: ESCAPE_FACTOR * aBoundingRadius,
    };
    for (let d = depth - 1; d >= 0; d--) {
      const levelProbe = runChaosGame4(
        lifted,
        PROBE_POINTS,
        mulberry32(PROBE_SEED),
        null,
        symmetry,
        undefined,
        { transforms: schedule.transforms, depth: depth - d },
      );
      let levelMaxR = 0;
      for (let i = 0; i < levelProbe.count; i++) {
        const x = levelProbe.positions[i * 3];
        const y = levelProbe.positions[i * 3 + 1];
        const z = levelProbe.positions[i * 3 + 2];
        const w = levelProbe.w[i];
        levelMaxR = Math.max(levelMaxR, Math.hypot(x, y, z, w));
      }
      let certifiedRadius = 0;
      for (const t of scheduleTransforms) {
        // Scheduled B is affine-only and prepareSchedule strips its post.
        const liftedB = { ...toTransform4(t), post4: undefined };
        const affine = composeAffine4(liftedB);
        certifiedRadius = Math.max(
          certifiedRadius,
          Math.hypot(...affine.t) +
            transformSigmas4(liftedB).max * bounds[d + 1].radius,
        );
      }
      const radius = Math.max(levelMaxR * RADIUS_PAD + 1e-3, certifiedRadius);
      bounds[d] = { radius, escapeRadius: ESCAPE_FACTOR * radius };
      if (d === 0) probe = levelProbe;
    }
    scheduleDE = { maps: scheduleMaps, depth, bounds };
    boundingRadius = bounds[0].radius;
  }
  return { probe, boundingRadius, scheduleDE };
}

/** The radius colour source's normaliser: the VISIBLE set's 4D centre and
 * [minD, maxD] distance band. */
export function visibleRadiusBand4(
  lifted: Transform4[],
  finalTransform: Transform | null,
  symmetry: SymmetryParams,
  schedule: HybridSchedule | null | undefined,
  probe: SurfaceProbeCloud4,
): SurfaceDE4["radiusBand"] {
  // Radial color band of the VISIBLE set: re-probe WITH the
  // final transform when one exists — runChaosGame4's own final
  // application (composed affine + variations) is the plotted set's
  // ground truth, better than re-deriving F here — else reuse the raw
  // probe (they are the same seeded orbit). `center` is the result's 4D
  // bounds-center and the [minD, maxD] loop mirrors buildColors4's
  // radius branch, so the surface ramp and the cloud ramp normalize the
  // same way.
  const probeVis = finalTransform
    ? runChaosGame4(
        lifted,
        PROBE_POINTS,
        mulberry32(PROBE_SEED),
        toTransform4(finalTransform),
        symmetry,
        undefined,
        schedule ?? null,
      )
    : probe;
  const bandCenter = probeVis.center;
  let minD = Infinity;
  let maxD = 0;
  for (let i = 0; i < probeVis.count; i++) {
    const dx = probeVis.positions[i * 3] - bandCenter[0];
    const dy = probeVis.positions[i * 3 + 1] - bandCenter[1];
    const dz = probeVis.positions[i * 3 + 2] - bandCenter[2];
    const dw = probeVis.w[i] - bandCenter[3];
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz + dw * dw);
    if (d < minD) minD = d;
    if (d > maxD) maxD = d;
  }
  if (minD > maxD) minD = 0; // empty probe — the maxR loop's same degenerate
  return {
    center: [bandCenter[0], bandCenter[1], bandCenter[2], bandCenter[3]],
    minD,
    maxD,
  };
}

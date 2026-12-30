import {
  composeAffine,
  isIdentityAffine,
  symmetryRotation,
} from "../shape/affine";
import {
  resolveChaosEntry,
  systemHasChaos,
  visiblePointIndices,
} from "../chaos/chaos-game-prepare";
import { runChaosGame } from "../chaos/chaos-game";
import { transformHasEmitter } from "../chaos/chaos-game-emitters";
import type { ChaosGameResult } from "../chaos/chaos-game";
import type { prepareSchedule } from "../chaos/chaos-game-prepare";
import type { CondensationDE3 } from "../shape/condensation-de";
import { mulberry32 } from "../shape/rng";
import {
  ESCAPE_FACTOR,
  PROBE_POINTS,
  PROBE_SEED,
  RADIUS_PAD,
} from "./surface-de-state";
import type {
  SurfaceChaosDE,
  SurfaceDEMap,
  SurfaceLevelBound,
  SurfaceScheduleDE,
} from "./surface-de-state";

import {
  foldLipschitz,
  isActive,
  pureFoldVariation,
  singularValues3,
  transformSigmas,
} from "./surface-de-transforms";
import type { MapSigmas } from "./surface-de-transforms";
import { transformHidesAtRoot } from "../look/surface-opacity";
import type {
  Ball,
  Bounds,
  HybridSchedule,
  SymmetryParams,
  SymmetryPlane,
  Transform,
} from "../shape/types";
import type { Vec3 } from "../shape/vec";
import { foldVariationFn, resolveFoldRadii } from "../shape/variation-folds";

/**
 * The enclosing balls a 3D Surface build certifies: the seeded probe's
 * fitted or origin ball, the analytic closure under emitters and xaos,
 * each selection component's local ball, a schedule's ball per depth and
 * the optional enclosure. The 4D twin is `surface-de-bounds-4d.ts`.
 */

/**
 * Near-smallest enclosing ball of an interleaved-xyz point cloud —
 * Ritter's construction (pick a point, walk to its farthest, walk to
 * THAT one's farthest, seed the ball on that diameter, then grow through
 * every outlier). Each growth step moves the center by exactly the
 * radius gain, so previously-enclosed points stay enclosed
 * (`|p − c'| <= r + |c − c'| = r'`) and ONE pass already encloses the
 * whole sample; the two extra passes only mop up float rounding at the
 * boundary. Deterministic: fixed iteration order over the seeded probe,
 * no randomness. Padding the result outward keeps the same
 * sample-vs-attractor safety convention as the origin ball.
 */
export function fitEnclosingBall(positions: Float32Array): Ball {
  const n = positions.length / 3;
  if (n === 0) return { center: [0, 0, 0], radius: 0 };
  const farthestFrom = (x: number, y: number, z: number): number => {
    let bestD = -1;
    let bestI = 0;
    for (let i = 0; i < n; i++) {
      const dx = positions[i * 3] - x;
      const dy = positions[i * 3 + 1] - y;
      const dz = positions[i * 3 + 2] - z;
      const d = dx * dx + dy * dy + dz * dz;
      if (d > bestD) {
        bestD = d;
        bestI = i;
      }
    }
    return bestI;
  };
  const a = farthestFrom(positions[0], positions[1], positions[2]);
  const b = farthestFrom(
    positions[a * 3],
    positions[a * 3 + 1],
    positions[a * 3 + 2],
  );
  let cx = (positions[a * 3] + positions[b * 3]) / 2;
  let cy = (positions[a * 3 + 1] + positions[b * 3 + 1]) / 2;
  let cz = (positions[a * 3 + 2] + positions[b * 3 + 2]) / 2;
  let r =
    Math.hypot(
      positions[a * 3] - positions[b * 3],
      positions[a * 3 + 1] - positions[b * 3 + 1],
      positions[a * 3 + 2] - positions[b * 3 + 2],
    ) / 2;
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < n; i++) {
      const dx = positions[i * 3] - cx;
      const dy = positions[i * 3 + 1] - cy;
      const dz = positions[i * 3 + 2] - cz;
      const d = Math.hypot(dx, dy, dz);
      if (d > r) {
        const grown = (r + d) / 2;
        const t = (d - grown) / d;
        cx += dx * t;
        cy += dy * t;
        cz += dz * t;
        r = grown;
      }
    }
  }
  return { center: [cx, cy, cz], radius: r };
}

/** Probe windows a bounds build may spend covering every selection-graph
 * component; the first window is the historical probe, so a covered system
 * (or one with no chaos) never allocates another. */
const MAX_PROBE_ATTEMPTS = 8;

/**
 * The certified invariant-ball radius about `center` for a transform
 * SUBSET: `R >= |F(c) − c| / (1 − L)` over every (sector, map) copy in
 * `indices`, plus the C0 enclosure of `emitters`. The global build passes
 * every active recursive map and the full condensation set; the
 * per-component pass passes one selection component's maps and the
 * emitters that component can select. Same algebra as the historical
 * inline block — fold maps use their certified global Lipschitz, sector
 * rotations are isometries — with `sigmas` the caller's per-transform
 * analysis (indexed by the GLOBAL transform index, so a subset reuses it).
 */
function invariantClosureRadius(
  transforms: readonly Transform[],
  indices: readonly number[],
  sigmas: readonly MapSigmas[],
  emitters: readonly {
    center: Vec3;
    radius: number;
  }[],
  center: Vec3,
  order: number,
  step: number,
  symmetry: SymmetryParams,
): number {
  let radius = 0;
  for (const emitter of emitters) {
    radius = Math.max(
      radius,
      Math.hypot(
        emitter.center[0] - center[0],
        emitter.center[1] - center[1],
        emitter.center[2] - center[2],
      ) + emitter.radius,
    );
  }
  for (let k = 0; k < order; k++) {
    const post = k === 0 ? null : symmetryRotation(symmetry.plane, step * k);
    for (const i of indices) {
      const transform = transforms[i];
      const affine = composeAffine(transform);
      const postLive =
        transform.post !== undefined && !isIdentityAffine(transform.post);
      const postA = transform.post;
      let fx =
        affine.m[0] * center[0] +
        affine.m[1] * center[1] +
        affine.m[2] * center[2] +
        affine.t[0];
      let fy =
        affine.m[3] * center[0] +
        affine.m[4] * center[1] +
        affine.m[5] * center[2] +
        affine.t[1];
      let fz =
        affine.m[6] * center[0] +
        affine.m[7] * center[1] +
        affine.m[8] * center[2] +
        affine.t[2];
      const fold = pureFoldVariation(transform);
      // The certified Lipschitz of the recursive map INCLUDING its post:
      // the post's sigma multiplies the map's own (the fold's local
      // Jacobian sits BETWEEN post and map, so the certified product form —
      // sigma_max(post)·sigma_max(M) — is the bound the invariant ball
      // needs; the composite alone can under-read it). Without a post this
      // is exactly `sigmas[i].max`, bit for bit.
      let lipschitz = postLive
        ? singularValues3(postA!.m).max * singularValues3(affine.m).max
        : sigmas[i].max;
      if (fold) {
        const q = foldVariationFn(
          fold.type as "boxfold" | "spherefold" | "mandelbox",
          resolveFoldRadii(fold),
        )(fx, fy, fz, mulberry32(0));
        fx = fold.weight * q[0];
        fy = fold.weight * q[1];
        fz = fold.weight * q[2];
        lipschitz *= foldLipschitz(fold);
      }
      // The map's own post-affine, before the symmetry rotation — the
      // engine ordering this certified image mirrors.
      if (postLive) {
        const pm = postA!.m;
        const pt = postA!.t;
        const px = pm[0] * fx + pm[1] * fy + pm[2] * fz + pt[0];
        const py = pm[3] * fx + pm[4] * fy + pm[5] * fz + pt[1];
        const pz = pm[6] * fx + pm[7] * fy + pm[8] * fz + pt[2];
        fx = px;
        fy = py;
        fz = pz;
      }
      if (post !== null) {
        const rx = post[0] * fx + post[1] * fy + post[2] * fz;
        const ry = post[3] * fx + post[4] * fy + post[5] * fz;
        const rz = post[6] * fx + post[7] * fy + post[8] * fz;
        fx = rx;
        fy = ry;
        fz = rz;
      }
      radius = Math.max(
        radius,
        Math.hypot(fx - center[0], fy - center[1], fz - center[2]) /
          (1 - lipschitz),
      );
    }
  }
  // Preserve a small numerical margin around the analytic fixed point.
  return radius * RADIUS_PAD + 1e-3;
}

/**
 * A kaleidoscope attractor is exactly n-fold symmetric about the FIXED AXIS
 * of its rotation plane — the one coordinate the plane leaves alone (plane
 * `yz` fixes x, `xz` fixes y, `xy` fixes z) — so its true smallest
 * enclosing ball is CENTERED ON that axis. But the raw fit of a finite
 * sample lands epsilon off it, and that epsilon breaks the descent's exact
 * on-axis sector ties (the sweep tests pin that tie behavior). Project the
 * center onto the axis and re-measure the enclosing radius with one exact
 * pass over the cloud. `null`/order 1 leaves the fit untouched.
 */
function projectFitOntoAxis(
  fit: { center: Vec3; radius: number },
  positions: Float32Array,
  order: number,
  plane: SymmetryPlane,
): void {
  if (order <= 1) return;
  if (plane === "yz") {
    fit.center[1] = 0;
    fit.center[2] = 0;
  } else if (plane === "xz") {
    fit.center[0] = 0;
    fit.center[2] = 0;
  } else {
    fit.center[0] = 0;
    fit.center[1] = 0;
  }
  let maxSq = 0;
  for (let i = 0; i < positions.length; i += 3) {
    const dx = positions[i] - fit.center[0];
    const dy = positions[i + 1] - fit.center[1];
    const dz = positions[i + 2] - fit.center[2];
    const d = dx * dx + dy * dy + dz * dz;
    if (d > maxSq) maxSq = d;
  }
  fit.radius = Math.sqrt(maxSq);
}

/**
 * A bound's own certification about an arbitrary centre: the probe's
 * farthest point from `center`, padded by the convention both bound
 * candidates use (`RADIUS_PAD`, then 1e-3), raised to the analytic
 * `closure` there when one applies. It is exact about `center`, not a
 * triangle inequality off a chosen ball, so it moves continuously with
 * the cloud and the centre.
 */
function certifiedRadiusAbout(
  probe: ChaosGameResult,
  closure: ((center: Vec3) => number) | null,
  center: Vec3,
): number {
  const p = probe.positions;
  let far = 0;
  for (let i = 0; i < probe.count; i++) {
    far = Math.max(
      far,
      Math.hypot(
        p[i * 3] - center[0],
        p[i * 3 + 1] - center[1],
        p[i * 3 + 2] - center[2],
      ),
    );
  }
  return Math.max(far * RADIUS_PAD + 1e-3, closure ? closure(center) : 0);
}

/** Concatenate probe windows into the single cloud the fit, the origin ball
 * and the native-carrier calibration all read. */
function mergeChaosProbes(probes: readonly ChaosGameResult[]): ChaosGameResult {
  let total = 0;
  for (const p of probes) total += p.count;
  const positions = new Float32Array(total * 3);
  const transformIndices = new Uint8Array(total);
  const bounds: Bounds = {
    minX: Infinity,
    maxX: -Infinity,
    minY: Infinity,
    maxY: -Infinity,
    minZ: Infinity,
    maxZ: -Infinity,
    minR: Infinity,
    maxR: -Infinity,
  };
  let offset = 0;
  for (const p of probes) {
    positions.set(p.positions.subarray(0, p.count * 3), offset * 3);
    transformIndices.set(p.transformIndices.subarray(0, p.count), offset);
    offset += p.count;
    bounds.minX = Math.min(bounds.minX, p.bounds.minX);
    bounds.maxX = Math.max(bounds.maxX, p.bounds.maxX);
    bounds.minY = Math.min(bounds.minY, p.bounds.minY);
    bounds.maxY = Math.max(bounds.maxY, p.bounds.maxY);
    bounds.minZ = Math.min(bounds.minZ, p.bounds.minZ);
    bounds.maxZ = Math.max(bounds.maxZ, p.bounds.maxZ);
    bounds.minR = Math.min(bounds.minR, p.bounds.minR);
    bounds.maxR = Math.max(bounds.maxR, p.bounds.maxR);
  }
  return { positions, transformIndices, count: total, bounds };
}

/**
 * Connected components of an xaos document's selection graph, as one
 * component id per transform index (-1 for inactive and emitter records).
 * Edges are the positive-support transitions the picker can take, plus the
 * degenerate-row fallback's edge to every active map — the same support rule
 * {@link buildChaosSelection} applies.
 *
 * THE BUILD PROBE NEEDS THIS. Its re-fused sub-orbits enter a block by
 * chance ({@link PROBE_POINTS} is two `CHAOS_SUB_ORBIT_POINTS` windows), so
 * a fixed probe can leave a whole block unvisited. The probe-fit ball then
 * anchors on the visited block and the analytic closure covers the rest
 * around that center, which measures as a visibly coarser render for the
 * missed block — the reported "second system is always poorer". Probing
 * until every component is covered is what keeps the fit on the plotted
 * set. `null` means no chaos: one implicit component, the classic path.
 */
export function chaosComponentIds(
  transforms: readonly Transform[],
): Int8Array | null {
  if (!systemHasChaos(transforms)) return null;
  const ids = new Int8Array(transforms.length).fill(-1);
  const active: number[] = [];
  for (let i = 0; i < transforms.length; i++) {
    if (isActive(transforms[i]) && !transformHasEmitter(transforms[i])) {
      active.push(i);
    }
  }
  if (active.length === 0) return ids;
  const parent = new Map<number, number>();
  const find = (node: number): number => {
    let root = node;
    while (parent.get(root)! !== root) root = parent.get(root)!;
    let x = node;
    while (parent.get(x)! !== root) {
      const next = parent.get(x)!;
      parent.set(x, root);
      x = next;
    }
    return root;
  };
  const union = (a: number, b: number): void => {
    parent.set(find(a), find(b));
  };
  for (const i of active) parent.set(i, i);
  for (const i of active) {
    const row = transforms[i].chaos;
    let supported = false;
    for (const j of active) {
      if (resolveChaosEntry(row?.[j]) > 0) {
        union(i, j);
        supported = true;
      }
    }
    if (!supported) for (const j of active) union(i, j);
  }
  const remap = new Map<number, number>();
  for (const i of active) {
    const root = find(i);
    let id = remap.get(root);
    if (id === undefined) {
      id = remap.size;
      remap.set(root, id);
    }
    ids[i] = id;
  }
  return ids;
}

/**
 * Probe windows covering every selection-graph component. The historical
 * first window (PROBE_SEED) is always the first, so a system whose graph is
 * connected — or which has no chaos at all — returns exactly that one and
 * nothing downstream changes. A graph-directed system repeats with derived
 * seeds until every component has been visited (or {@link
 * MAX_PROBE_ATTEMPTS} is spent, leaving the analytic closure to cover what a
 * vanishingly-rare component still misses, as today). Shared by the 3D and
 * 4D builders so the coverage rule cannot drift between them.
 */
export function coverageProbeWindows<
  T extends { count: number; transformIndices: Uint8Array },
>(transforms: readonly Transform[], runWindow: (seed: number) => T): T[] {
  const windows = [runWindow(PROBE_SEED)];
  const componentIds = chaosComponentIds(transforms);
  if (!componentIds) return windows;
  const componentCount = componentIds.reduce(
    (max, id) => Math.max(max, id + 1),
    0,
  );
  if (componentCount <= 1) return windows;
  const seen = new Uint8Array(componentCount);
  const mark = (window: T): void => {
    for (let i = 0; i < window.count; i++) {
      const id = componentIds[window.transformIndices[i]];
      if (id >= 0) seen[id] = 1;
    }
  };
  mark(windows[0]);
  for (
    let attempt = 1;
    attempt < MAX_PROBE_ATTEMPTS && seen.some((value) => value === 0);
    attempt++
  ) {
    const window = runWindow(PROBE_SEED + attempt * 0x9e3779b1);
    windows.push(window);
    mark(window);
  }
  return windows;
}

/** The probe points a hidden map did not plot, or `null` when that is all of
 * them. The native-carrier calibration reads the carriers of DRAWN points: a
 * hidden piece's own points descend under the visible maps' inverses, far from
 * any surface, and would stretch the p03/p97 band. The bounds keep reading the
 * whole probe. */
export function rootVisibleProbeIndices(
  transforms: readonly Transform[],
  transformIndices: Uint8Array,
  count: number,
): Uint32Array | null {
  if (!transforms.some(transformHidesAtRoot)) return null;
  const kept = visiblePointIndices(
    transformIndices,
    count,
    Float64Array.from(transforms, (t) => (transformHidesAtRoot(t) ? 0 : 1)),
  );
  return kept === null || kept.length === 0 ? null : kept;
}

/**
 * The bounding balls of the RAW attractor: the global ball of the seeded
 * probe (fitted where that is tighter), each selection component's own ball
 * written onto its maps (`stateBoundCenter`/`stateBoundRadius`), a hybrid
 * schedule's ball per global depth, and the optional enclosure about a
 * requested centre. `aBoundCenter` is A's own centre, which the maps'
 * branch-and-bound slots are priced against under a schedule too.
 */
export function boundSurfaceSystem({
  transforms,
  symmetry,
  order,
  step,
  sigmas,
  condensation,
  chaos,
  maps,
  schedule,
  preparedSchedule,
  scheduleMaps,
  scheduleTransforms,
  enclosureCenter,
}: {
  transforms: Transform[];
  symmetry: SymmetryParams;
  order: number;
  step: number;
  sigmas: readonly MapSigmas[];
  condensation: CondensationDE3 | undefined;
  chaos: SurfaceChaosDE | undefined;
  maps: SurfaceDEMap[];
  schedule: HybridSchedule | null | undefined;
  preparedSchedule: ReturnType<typeof prepareSchedule>;
  scheduleMaps: SurfaceDEMap[] | null;
  scheduleTransforms: Transform[] | null;
  enclosureCenter: Vec3 | undefined;
}) {
  // A sampled cloud cannot certify a bounding ball: an arbitrarily small
  // positive map weight can hide a geometrically remote branch.  When C0 is
  // present, close that hole analytically.  If B(c, R) contains C0 and an
  // admitted recursive map F is globally L-Lipschitz, then
  //
  //   F(B(c, R)) is inside B(F(c), L R),
  //
  // hence B(c, R) is invariant whenever
  // R >= |F(c) - c| / (1 - L).  Taking the maximum over C0 and every
  // (sector, map) copy proves B contains the least fixed set
  // A = C0 union_j F_j(A).  Fold maps use the same certified global
  // Lipschitz constants as eligibility; sector rotations are isometries.
  const activeRecursiveIndices: number[] = [];
  for (let i = 0; i < transforms.length; i++) {
    if (isActive(transforms[i]) && !transformHasEmitter(transforms[i])) {
      activeRecursiveIndices.push(i);
    }
  }
  const globalEmitterBounds = condensation
    ? condensation.emitters.map((emitter) => ({
        center: emitter.center,
        radius: emitter.radius,
      }))
    : [];
  const condensationInvariantRadius =
    condensation || chaos
      ? (center: Vec3): number =>
          invariantClosureRadius(
            transforms,
            activeRecursiveIndices,
            sigmas,
            globalEmitterBounds,
            center,
            order,
            step,
            symmetry,
          )
      : null;

  // Bounding radius of the RAW attractor: seeded probe of the exact plotted
  // set (full transform list + symmetry, but NO final transform — the DE
  // descends the raw attractor and applies the lens to the query instead).
  // Under a graph-directed selection one PROBE_POINTS window can leave a
  // whole selection-graph component unvisited (its re-fused sub-orbits enter
  // blocks by chance), so {@link coverageProbeWindows} repeats with derived
  // seeds until every component is represented. Without chaos the first
  // window is the only one, and its cloud is byte-identical to the
  // pre-coverage build.
  const probeWindows = coverageProbeWindows(transforms, (seed) =>
    runChaosGame(transforms, PROBE_POINTS, mulberry32(seed), null, symmetry),
  );
  const aProbe =
    probeWindows.length === 1
      ? probeWindows[0]
      : mergeChaosProbes(probeWindows);
  const originRadius = Math.max(
    aProbe.bounds.maxR * RADIUS_PAD + 1e-3,
    condensationInvariantRadius ? condensationInvariantRadius([0, 0, 0]) : 0,
  );
  // Fit a near-smallest enclosing ball to the same probe cloud
  // (Ritter's deterministic two-pass construction + growth repasses) and
  // adopt it only when its PADDED radius strictly beats the origin
  // ball's — both candidates are enclosing balls of the sample, padded by
  // the same convention, so the choice is a pure tightness win and no
  // system can regress to a looser bound than it shipped with.
  const fit = fitEnclosingBall(aProbe.positions);
  // Kaleidoscope projection: see `projectFitOntoAxis`.
  projectFitOntoAxis(fit, aProbe.positions, order, symmetry.plane);
  const fitRadius = Math.max(
    fit.radius * RADIUS_PAD + 1e-3,
    condensationInvariantRadius ? condensationInvariantRadius(fit.center) : 0,
  );
  const centered = fitRadius < originRadius;
  const aBoundingRadius = centered ? fitRadius : originRadius;
  const aBoundCenter: Vec3 = centered ? fit.center : [0, 0, 0];

  // PER-COMPONENT LOCAL FRAMES. One shared ball must enclose every
  // selection component, so on a two-block document every chain's keys,
  // escape test, validity-slot holding and certificates are measured
  // against a centre between the blocks and a radius larger than either
  // block's own — measured: a union chain's refined estimate averaged
  // 0.064/0.073 near blocks A/B against the 0.088/0.094 the same systems
  // reach when built alone (truth 0.105/0.112), which shows as wasted
  // detail against the march budget. A chaos chain never leaves its
  // component, so each map can carry its component's own fitted ball and
  // the descent measures that chain in its solo frame. Built from the
  // same coverage windows, partitioned by `chaosComponentIds`; the global
  // ball stays the marcher's ray gate and the fallback everywhere.
  const componentIds = chaosComponentIds(transforms);
  const componentCount = componentIds
    ? componentIds.reduce((max, id) => Math.max(max, id + 1), 0)
    : 0;
  if (componentCount > 1 && !preparedSchedule) {
    const recursiveByComponent: number[][] = Array.from(
      { length: componentCount },
      () => [],
    );
    const emitterCopies = new Map<number, { center: Vec3; radius: number }[]>();
    for (const emitter of condensation?.emitters ?? []) {
      const list = emitterCopies.get(emitter.baseIndex) ?? [];
      list.push({ center: emitter.center, radius: emitter.radius });
      emitterCopies.set(emitter.baseIndex, list);
    }
    for (const i of activeRecursiveIndices) {
      const c = componentIds![i];
      if (c >= 0) recursiveByComponent[c].push(i);
    }
    const emittersByComponent: number[][] = Array.from(
      { length: componentCount },
      () => [],
    );
    for (let e = 0; e < transforms.length; e++) {
      if (!isActive(transforms[e]) || !transformHasEmitter(transforms[e])) {
        continue;
      }
      for (let c = 0; c < componentCount; c++) {
        const reachable = recursiveByComponent[c].some((from) => {
          const row = transforms[from].chaos;
          let supported = false;
          for (const j of activeRecursiveIndices) {
            if (resolveChaosEntry(row?.[j]) > 0) supported = true;
          }
          // A degenerate row falls back to global support; multi-component
          // graphs have none, but keep the predicate total.
          return !supported || resolveChaosEntry(row?.[e]) > 0;
        });
        if (reachable) emittersByComponent[c].push(e);
      }
    }
    const componentCenters: Vec3[] = [];
    const componentRadii: number[] = [];
    for (let c = 0; c < componentCount; c++) {
      let count = 0;
      for (let i = 0; i < aProbe.count; i++) {
        if (componentIds![aProbe.transformIndices[i]] === c) count++;
      }
      const closure = (center: Vec3): number =>
        invariantClosureRadius(
          transforms,
          recursiveByComponent[c],
          sigmas,
          emittersByComponent[c].flatMap((e) => emitterCopies.get(e) ?? []),
          center,
          order,
          step,
          symmetry,
        );
      if (count === 0) {
        const radius = Math.max(aBoundingRadius, closure([0, 0, 0]));
        componentCenters.push([0, 0, 0]);
        componentRadii.push(radius);
        continue;
      }
      const pts = new Float32Array(count * 3);
      let at = 0;
      for (let i = 0; i < aProbe.count; i++) {
        if (componentIds![aProbe.transformIndices[i]] !== c) continue;
        pts[at * 3] = aProbe.positions[i * 3];
        pts[at * 3 + 1] = aProbe.positions[i * 3 + 1];
        pts[at * 3 + 2] = aProbe.positions[i * 3 + 2];
        at++;
      }
      const cFit = fitEnclosingBall(pts);
      projectFitOntoAxis(cFit, pts, order, symmetry.plane);
      let maxR = 0;
      for (let i = 0; i < pts.length; i += 3) {
        maxR = Math.max(maxR, Math.hypot(pts[i], pts[i + 1], pts[i + 2]));
      }
      const originR = Math.max(maxR * RADIUS_PAD + 1e-3, closure([0, 0, 0]));
      const fitR = Math.max(
        cFit.radius * RADIUS_PAD + 1e-3,
        closure(cFit.center),
      );
      const useFit = fitR < originR;
      componentCenters.push(useFit ? cFit.center : [0, 0, 0]);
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
  let boundCenter = aBoundCenter;
  // The closure the bound's certification is raised to: level 0's under a
  // schedule, beside its probe. SurfaceDE.enclosure certifies with both.
  let probeClosure = condensationInvariantRadius;
  let scheduleDE: SurfaceScheduleDE | undefined;
  if (preparedSchedule && schedule && scheduleMaps && scheduleTransforms) {
    const depth = preparedSchedule.depth;
    const bounds = new Array<SurfaceLevelBound>(depth + 1);
    bounds[depth] = {
      center: aBoundCenter,
      radius: aBoundingRadius,
      escapeRadius: ESCAPE_FACTOR * aBoundingRadius,
    };
    for (let d = depth - 1; d >= 0; d--) {
      const remaining = depth - d;
      const levelProbe = runChaosGame(
        transforms,
        PROBE_POINTS,
        mulberry32(PROBE_SEED),
        null,
        symmetry,
        undefined,
        { transforms: schedule.transforms, depth: remaining },
      );
      const previous = bounds[d + 1];
      const certifiedRadius = (center: Vec3): number => {
        let radius = 0;
        for (const t of scheduleTransforms) {
          const affine = composeAffine(t);
          const image = [
            affine.m[0] * previous.center[0] +
              affine.m[1] * previous.center[1] +
              affine.m[2] * previous.center[2] +
              affine.t[0],
            affine.m[3] * previous.center[0] +
              affine.m[4] * previous.center[1] +
              affine.m[5] * previous.center[2] +
              affine.t[1],
            affine.m[6] * previous.center[0] +
              affine.m[7] * previous.center[1] +
              affine.m[8] * previous.center[2] +
              affine.t[2],
          ] as Vec3;
          radius = Math.max(
            radius,
            Math.hypot(
              image[0] - center[0],
              image[1] - center[1],
              image[2] - center[2],
            ) +
              // Scheduled B is affine-only and prepareSchedule strips its
              // authored post. Certify the map the orbit actually applies.
              transformSigmas({ ...t, post: undefined }).max * previous.radius,
          );
        }
        return radius;
      };
      const levelOriginRadius = Math.max(
        levelProbe.bounds.maxR * RADIUS_PAD + 1e-3,
        certifiedRadius([0, 0, 0]),
      );
      const levelFit = fitEnclosingBall(levelProbe.positions);
      const levelFitRadius = Math.max(
        levelFit.radius * RADIUS_PAD + 1e-3,
        certifiedRadius(levelFit.center),
      );
      const useFit = levelFitRadius < levelOriginRadius;
      const radius = useFit ? levelFitRadius : levelOriginRadius;
      bounds[d] = {
        center: useFit ? levelFit.center : [0, 0, 0],
        radius,
        escapeRadius: ESCAPE_FACTOR * radius,
      };
      if (d === 0) {
        probe = levelProbe;
        probeClosure = certifiedRadius;
      }
    }
    scheduleDE = { maps: scheduleMaps, depth, bounds };
    boundingRadius = bounds[0].radius;
    boundCenter = bounds[0].center;
  }
  const enclosure: Ball | undefined = enclosureCenter
    ? {
        center: [enclosureCenter[0], enclosureCenter[1], enclosureCenter[2]],
        radius: certifiedRadiusAbout(probe, probeClosure, enclosureCenter),
      }
    : undefined;
  return {
    probe,
    boundingRadius,
    boundCenter,
    aBoundCenter,
    scheduleDE,
    enclosure,
  };
}

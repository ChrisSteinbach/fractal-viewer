/**
 * The shape families that do not have a representative point cloud. A
 * conservative estimate locates a narrow band of seeds. Only the subsequent
 * Euclidean transform measures the coating. Sealed rays, in contrast, march
 * the native estimator all the way down to a pixel-sized tolerance.
 */
import { GLASS_EMPTY, GLASS_LABEL_BITS, type GlassGrid } from "./glass";
import { GLASS_CORE_SHADE } from "./glass-core";
import { GLASS_PARAMS } from "./glass-gpu";
import { glassAdvance, glassUnit } from "./glass-optics";
import { SPHAIRAHEDRON_FUDGE } from "./sphairahedron";
import {
  surfaceDeKernelWgsl,
  type SurfaceGpuKernelOptions,
} from "./surface-de-gpu";
import type { ResolvedShapeTrap } from "./shape-trap";
import type { Vec3 } from "./types";

export type GlassFamily =
  | "escape"
  | "escape4"
  | "bulb"
  | "menger"
  | "menger4"
  | "sphaira"
  | "sphaira4"
  | "sphereInv"
  | "sphereInv4";

export interface GlassEstimator {
  family: GlassFamily;
  stepScale: number;
  distance: (p: Vec3) => number;
}

const BLOCK_REACH = Math.sqrt(3) * 3.5 + 2;

function seedScale(family: GlassFamily): number {
  // Undo the sphairahedra's internal safety factor ONLY when seeding.
  // Ray steps and empty-space rejection need the conservative estimate.
  return family === "sphaira" || family === "sphaira4"
    ? 1 / SPHAIRAHEDRON_FUDGE
    : 1;
}

/** In cell units. At zero this has the same slope as a point's offer in
 * the normal direction. It rises through the entire representable distance
 * band before the two-cell cutoff, so crossing it cannot pop a seed. */
export function glassFormulaCost(
  grid: GlassGrid,
  family: GlassFamily,
  d: number,
): number {
  const x = Math.max(0, (d * seedScale(family)) / grid.h);
  if (!(x < 2)) return GLASS_EMPTY;
  const r = x / (1 - 0.25 * x * x);
  const cost = r * (r + (2 * grid.coat) / grid.h);
  return cost < grid.reach ** 2
    ? Math.floor(cost * grid.costScale)
    : GLASS_EMPTY;
}

/** Set skip to false to check the block bound against exhaustive evaluation. */
export function glassFormulaSeeds(
  grid: GlassGrid,
  de: GlassEstimator,
  label: (p: Vec3) => number = () => 0,
  skip = true,
): Uint32Array {
  const { size: n, h, lo } = grid;
  const seeds = new Uint32Array(n ** 3).fill(GLASS_EMPTY);
  const at = (x: number, y: number, z: number): Vec3 => [
    lo[0] + x * h,
    lo[1] + y * h,
    lo[2] + z * h,
  ];
  for (let k = 0; k < n; k += 8)
    for (let j = 0; j < n; j += 8)
      for (let i = 0; i < n; i += 8) {
        if (
          skip &&
          de.distance(at(i + 3.5, j + 3.5, k + 3.5)) * de.stepScale >
            BLOCK_REACH * h
        )
          continue;
        for (let z = k; z < Math.min(n, k + 8); z++)
          for (let y = j; y < Math.min(n, j + 8); y++)
            for (let x = i; x < Math.min(n, i + 8); x++) {
              const p = at(x, y, z);
              const cost = glassFormulaCost(grid, de.family, de.distance(p));
              if (cost !== GLASS_EMPTY)
                seeds[(z * n + y) * n + x] =
                  (cost << GLASS_LABEL_BITS) | label(p);
            }
      }
  return seeds;
}

export function glassFormulaHit(
  de: GlassEstimator,
  o: Vec3,
  r: Vec3,
  limit: number,
  epsilon: number,
): { t: number; normal: Vec3 } | null {
  let t = 0;
  for (let i = 0; i < 384 && t < limit; i++) {
    const p = glassAdvance(o, r, t);
    const d = de.distance(p);
    if (d <= epsilon) {
      const n: Vec3 = [0, 0, 0];
      for (const q of [
        [1, -1, -1],
        [-1, -1, 1],
        [-1, 1, -1],
        [1, 1, 1],
      ] as Vec3[]) {
        const v = de.distance(glassAdvance(p, q, epsilon * 0.57735));
        for (let a = 0; a < 3; a++) n[a] += q[a] * v;
      }
      return {
        t,
        normal: Math.hypot(...n) > 1e-10 ? glassUnit(n) : [-r[0], -r[1], -r[2]],
      };
    }
    t += d * de.stepScale;
  }
  return null;
}

type GlassAttribute =
  | "transform"
  | "palette"
  | "height"
  | "radius"
  | "rings"
  | "sheets"
  | "shapeTrap";
const attribute: Record<GlassAttribute, string> = {
  transform: "f32(surfaceDEHitInfo(p,0u).firstChoice)",
  palette: "surfaceDEHitInfo(p,0u).trap",
  rings: "surfaceDEHitInfo(p,0u).rings",
  sheets: "surfaceDEHitInfo(p,0u).sheets",
  shapeTrap: "surfaceDEHitInfo(p,0u).shapeTrap",
  height: "glassSurfaceHeight(p)",
  radius: "glassSurfaceRadius(p)",
};

export function glassFormulaKernels(
  family: GlassFamily,
  color: GlassAttribute,
  trap: ResolvedShapeTrap | null,
  sphereInversionShape?: SurfaceGpuKernelOptions["sphereInversionShape"],
) {
  const options: SurfaceGpuKernelOptions = {
    core: family,
    mode: "eval",
    width: 4,
    workgroupSize: 64,
    sharedFrontier: false,
    bnbStage2: false,
    glassField: true,
    shapeTrap: trap?.spec,
    shapeTrapGeometry: trap,
    sphereInversionShape,
  };
  const library = () => surfaceDeKernelWgsl(options);
  return {
    program: JSON.stringify([
      family,
      color,
      trap?.spec,
      trap?.geometry,
      trap?.geometryLevelMin,
      trap?.geometryLevelMax,
      sphereInversionShape,
    ]),
    fill: () =>
      GLASS_PARAMS +
      library() +
      /* wgsl */ `
@group(0) @binding(0) var<uniform> P0: GlassParams;
@group(0) @binding(1) var<storage, read_write> cells: array<u32>;
var<workgroup> blockDistance: f32;

fn formulaSeed(p: vec3f) -> u32 {
  let x = max(0.0, surfaceDE(p,0.0,0u) * ${seedScale(family).toFixed(6)} / P0.h);
  if (!(x < 2.0)) { return 0xffffffffu; }
  let r = x / (1.0 - 0.25*x*x);
  let cost = r * (r + 2.0*P0.coat/P0.h);
  if (!(cost < f32(P0.W * P0.W))) { return 0xffffffffu; }
  let coord = ${attribute[color]};
  let label = ${color === "transform" ? "u32(max(0.0, coord))" : "min(u32(clamp(coord,0.0,1.0)*256.0), 255u)"};
  return (u32(cost*f32(P0.costScale)) << ${GLASS_LABEL_BITS}u) | label;
}

// One 256-thread group covers a cube of eight, two z planes per lane.
// The furthest centre is sqrt(3)*3.5 cells away. Allow two more for offers.
@compute @workgroup_size(8,8,4) fn main(
  @builtin(workgroup_id) block: vec3u,
  @builtin(local_invocation_id) lane: vec3u,
  @builtin(local_invocation_index) li: u32,
) {
  let side = (P0.N + 7u) / 8u;
  let index = block.x + P0.dispatchOffset.x;
  let base = vec3u(index % side, (index / side) % side, index / (side * side)) * 8u;
  if (li == 0u) {
    let c = P0.lo + (vec3f(base)+3.5)*P0.h;
    blockDistance = 0.0;
    if (P0.dispatchOffset.y == 0u) {
      blockDistance = surfaceDE(c,0.0,0u)*params.stepScale;
    }
  }
  workgroupBarrier();
  for (var z=0u; z<8u; z+=4u) {
    let q = base+lane+vec3u(0,0,z);
    if (all(q < vec3u(P0.N))) {
      var key = 0xffffffffu;
      if (!(blockDistance > ${BLOCK_REACH.toFixed(6)}*P0.h)) { key = formulaSeed(P0.lo+vec3f(q)*P0.h); }
      cells[(q.z*P0.N + q.y)*P0.N + q.x] = key;
    }
  }
}
`,
    core: () =>
      library() +
      GLASS_CORE_SHADE +
      /* wgsl */ `
fn coreRadiance(o: vec3f, r: vec3f, limit: f32) -> vec4f {
  // Restrict the native march to the uncoated estimator's presentation
  // ball, including its 4D slice radius. The glass ball also covers the skin.
  let rel = o - P0.bC;
  let along = dot(rel, r);
  let disc = along * along - dot(rel, rel) +
    P0.extent * P0.extent - (P0.w0 - P0.centerW) * (P0.w0 - P0.centerW);
  if (disc < 0.0) { return vec4f(-1.0); }
  let far = min(limit, -along + sqrt(disc));
  let eps = clamp(length(o-P0.eye)*P0.tn*0.45/f32(P0.height),2e-6*P0.R0,0.00035*P0.R0);
  var t = max(0.0, -along - sqrt(disc));
  for (var i = 0; i < 384 && t < far; i++) {
    let p = o + r*t;
    let d = surfaceDE(p,0.0,0u);
    if (d <= eps) {
      let e = vec2f(1.0,-1.0);
      let h = eps*0.57735;
      let g = e.xyy*surfaceDE(p+e.xyy*h,0.0,0u) + e.yyx*surfaceDE(p+e.yyx*h,0.0,0u)
            + e.yxy*surfaceDE(p+e.yxy*h,0.0,0u) + e.xxx*surfaceDE(p+e.xxx*h,0.0,0u);
      return vec4f(coreShade(p,select(-r,normalize(g),length(g)>1e-10)),t);
    }
    t += d * params.stepScale;
  }
  return vec4f(-1.0);
}
`,
  };
}

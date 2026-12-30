/**
 * The shape families that do not have a representative point cloud. A
 * conservative estimate locates a narrow band of seeds. Only the subsequent
 * Euclidean transform measures the coating. Moving escape slices project
 * a fixed 4D lattice so a small turn doesn't resample every orbit. Sealed rays march
 * the native estimator all the way down to a pixel-sized tolerance.
 */
import {
  depositGlass,
  glassProjection,
  projectGlassPoint,
  GLASS_EMPTY,
  GLASS_LABEL_BITS,
  type GlassGrid,
  type GlassBall,
  type GlassPose,
} from "./glass";
import { type GlassLook } from "../look/glass-settings";
import { GLASS_CORE_SHADE } from "./glass-core";
import { GLASS_PARAMS, GLASS_OFFER } from "./glass-gpu";
import { glassAdvance, glassUnit } from "./glass-optics";
import { SPHAIRAHEDRON_FUDGE } from "../shape/sphairahedron";
import { surfaceDeKernelWgsl } from "../distance/surface-de-gpu";
import type { SurfaceGpuKernelOptions } from "../distance/surface-de-gpu-options";
import type { MeshSdfAtlas } from "../shape/mesh-bake";
import type { ResolvedShapeTrap } from "../shape/shape-trap";
import type { Vec3, Vec4 } from "../shape/vec";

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
  lattice?: { pose: GlassPose; distance: (q: Vec4) => number };
  /** The palette coordinate of a shape trap that colors the skin. */
  trap?: (p: Vec3) => number;
}

/** A formula ready to be drawn: its kernels, and what they need for a frame. */
export interface GlassFormula extends ReturnType<typeof glassFormulaKernels> {
  key: string;
  /** Baked distances for the mesh shapes of a trap, and whether they are part
   * of the object or only color it. */
  meshes?: { atlas: MeshSdfAtlas; geometry: boolean };
  ball: GlassBall;
  fourD: boolean;
  palette: Vec3[];
  maps?: Float32Array;
  params: (pose: GlassPose | null) => ArrayBuffer;
  oracle: (pose: GlassPose | null) => GlassEstimator;
}

const BLOCK_REACH = Math.sqrt(3) * 3.5 + 2;

/** Subcell width for the second and later bends. The smooth Orb needs
 * much less filtering than escape creases. Its native Sealed trace was
 * steadier with the exact normal (see docs/rounded-glass.md). */
export function glassNormalFootprint(
  family: GlassFamily | undefined,
  look: GlassLook | undefined,
): number {
  if (family === "escape4") return 0.75;
  if (family === "sphaira4" && look !== "sealed") return 0.1875;
  return 0;
}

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
  const cost = seedCost(grid, family, d);
  return cost < grid.reach ** 2
    ? Math.floor(cost * grid.costScale)
    : GLASS_EMPTY;
}

function seedCost(grid: GlassGrid, family: GlassFamily, d: number): number {
  const x = Math.max(0, (d * seedScale(family)) / grid.h);
  if (!(x < 2)) return Infinity;
  const r = x / (1 - 0.25 * x * x);
  return r * (r + (2 * grid.coat) / grid.h);
}

// Pitch near one default coating cell, fixed in the escape ball even as
// the slice shrinks. Limit the work to five cells either side of the cut.
const LATTICE_DIAMETER = 2.4;
const SLICE_BAND = 5;

/** Project a ball of sites without storing a 4D grid. The exhaustive
 * reference walks every column end to end on the small agreement grid. */
function escapeSeeds(
  grid: GlassGrid,
  lattice: NonNullable<GlassEstimator["lattice"]>,
  label: (p: Vec3) => number,
  skip: boolean,
  seeds: Uint32Array,
) {
  const { size, h, radius, slice } = grid;
  const pitch = (LATTICE_DIAMETER * radius) / (size - 7);
  const mid = (size - 1) / 2;
  const rows = glassProjection(lattice.pose);
  const normal = lattice.pose.rotor.slice(12);
  const magnitudes = normal.map(Math.abs);
  const axis = magnitudes.indexOf(Math.max(...magnitudes));
  const span = (SLICE_BAND * h) / (pitch * Math.abs(normal[axis]));
  for (let z = 0; z < size; z++)
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const q: Vec4 = [
          (x - mid) * pitch,
          (y - mid) * pitch,
          (z - mid) * pitch,
          0,
        ];
        q[3] = q[axis];
        q[axis] = 0;
        const w = projectGlassPoint(rows, ...q)[3];
        const center = mid + (slice - w) / (pitch * normal[axis]);
        const first = skip ? Math.max(0, Math.ceil(center - span)) : 0;
        const end = skip ? Math.min(size - 1, center + span) : size - 1;
        for (let i = first; i <= end; i++) {
          q[axis] = (i - mid) * pitch;
          const point = projectGlassPoint(rows, ...q);
          const dw = (point[3] - slice) / h;
          const u = dw / SLICE_BAND;
          if (Math.abs(u) >= 1 || Math.hypot(...q) > radius) continue;
          const cost = seedCost(grid, "escape4", lattice.distance(q));
          // depositGlass adds dw². Together these give dw²/(1-u²),
          // smoothly retiring the site before it leaves the band.
          const bias = cost + (dw * dw * u * u) / (1 - u * u);
          if (bias < grid.reach ** 2)
            depositGlass(
              grid,
              seeds,
              ...point,
              label([point[0], point[1], point[2]]),
              bias,
            );
        }
      }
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
  if (de.lattice) {
    escapeSeeds(grid, de.lattice, label, skip, seeds);
    return seeds;
  }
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

/** Each group scans 256 columns. Only columns within the escape ball
 * can contribute. Round the covering cube up to whole groups of eight. */
export function glassLatticeSide(size: number): number {
  return Math.ceil(((2 * (size - 7)) / LATTICE_DIAMETER + 1) / 8);
}

const ESCAPE_LATTICE = /* wgsl */ `
@group(0) @binding(1) var<storage, read_write> cells: array<atomic<u32>>;
${GLASS_OFFER}

@compute @workgroup_size(8,8,4) fn main(
  @builtin(workgroup_id) block: vec3u,
  @builtin(local_invocation_id) lane: vec3u,
) {
  // The last rotor row is the normal of the live slice. Scan along
  // its largest component, so one step moves at least half a pitch in W.
  let rotor = mat4x4f(params.rotorInvR0, params.rotorInvR1, params.rotorInvR2, params.rotorInvR3);
  let normal = transpose(rotor)[3];
  var axis = 0u;
  for (var a = 1u; a < 4u; a++) {
    if (abs(normal[a]) > abs(normal[axis])) { axis = a; }
  }

  let side = P0.dispatchOffset.y;
  let index = block.x + P0.dispatchOffset.x;
  let base = vec3u(index % side, (index / side) % side, index / (side * side));
  let ijk = base * vec3u(8,8,4) + lane;
  let mid = f32(P0.N - 1u) * 0.5;
  let start = floor(mid) + 1.0 - f32(side * 4u);
  var site = vec4f(vec3f(ijk) + (start - mid), 0.0);
  site.w = site[axis];
  site[axis] = 0.0;
  let pitch = ${LATTICE_DIAMETER} * P0.R0 / f32(P0.N - 7u);
  let radius2 = P0.R0 * P0.R0;
  if (dot(site,site)*pitch*pitch > radius2) { return; }
  let center = mid + (P0.w0 / pitch - dot(normal,site)) / normal[axis];
  let span = ${SLICE_BAND}.0 * P0.h / (abs(normal[axis]) * pitch);
  let first = u32(max(0.0, ceil(center - span)));
  let end = min(f32(P0.N - 1u), center + span);
  for (var i = first; f32(i) <= end; i++) {
    site[axis] = f32(i) - mid;
    let q = site * pitch;
    if (dot(q,q) > radius2) { continue; }
    let point = rotor * q;
    let dw = (point.w - P0.w0) / P0.h;
    let u = dw / ${SLICE_BAND}.0;
    if (abs(u) >= 1.0) { continue; }
    let bias = seedCost(escapeEstimate4(q)) + dw*dw*u*u/(1.0-u*u);
    if (bias < f32(P0.W * P0.W)) {
      offerGlass(point, seedLabel(point.xyz), bias);
    }
  }
}
`;

const SLICE_SEEDS = /* wgsl */ `
@group(0) @binding(1) var<storage, read_write> cells: array<u32>;
var<workgroup> blockDistance: f32;

fn formulaSeed(p: vec3f) -> u32 {
  let cost = seedCost(surfaceDE(p,0.0,0u));
  if (!(cost < f32(P0.W * P0.W))) { return 0xffffffffu; }
  return (u32(cost*f32(P0.costScale)) << ${GLASS_LABEL_BITS}u) | seedLabel(p);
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
`;

export function glassFormulaKernels(
  family: GlassFamily,
  color: GlassAttribute,
  trap: ResolvedShapeTrap | null,
  sphereInversionShape?: SurfaceGpuKernelOptions["sphereInversionShape"],
) {
  const library = (used: ResolvedShapeTrap | null) =>
    surfaceDeKernelWgsl({
      core: family,
      mode: "eval",
      width: 4,
      workgroupSize: 64,
      sharedFrontier: false,
      bnbStage2: false,
      glassField: true,
      shapeTrap: used?.spec,
      shapeTrapGeometry: used,
      sphereInversionShape,
    });
  return {
    family,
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
      library(trap) +
      /* wgsl */ `
@group(0) @binding(0) var<uniform> P0: GlassParams;

fn seedCost(d: f32) -> f32 {
  let x = max(0.0, d * ${seedScale(family).toFixed(6)} / P0.h);
  if (!(x < 2.0)) { return f32(P0.W * P0.W); }
  let r = x / (1.0 - 0.25*x*x);
  return r * (r + 2.0*P0.coat/P0.h);
}

fn seedLabel(p: vec3f) -> u32 {
  let coord = ${attribute[color]};
  return ${color === "transform" ? "u32(max(0.0, coord))" : "min(u32(clamp(coord,0.0,1.0)*256.0), 255u)"};
}
` +
      (family === "escape4" ? ESCAPE_LATTICE : SLICE_SEEDS),
    // The inclusion takes its colors from the skin's volume, so a trap that is
    // only a color stays out of it.
    core: () =>
      library(trap?.geometry ? trap : null) +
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

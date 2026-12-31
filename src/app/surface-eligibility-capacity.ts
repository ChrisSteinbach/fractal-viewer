/**
 * What a document costs a tracer: authored shape source, records and chain
 * links against each engine's ceilings.
 */
import {
  dedupeScheduleTransforms,
  isActive,
} from "../bounds/surface-de-transforms";
import { MAX_SURFACE_CHAOS_STATES } from "../bounds/surface-de-inverses";
import {
  buildScheduleTable,
  effectiveSymmetryOrder,
  resolveScheduleDepth,
  systemHasChaos,
} from "../chaos/chaos-game-prepare";
import { transformHasEmitter } from "../chaos/chaos-game-emitters";
import { shapeSdfSource } from "../shape/shapes";
import type {
  ShapeSpec,
  HybridSchedule,
  SymmetryParams,
  Transform,
} from "../shape/types";
import type { TilingSpec } from "../shape/tiling";
import { MAX_AUTHORED_SHAPE_SOURCE_BYTES } from "./authored-shape";
import {
  SURFACE_MAX_MAPS,
  SURFACE_MAX_RECORDS,
} from "../surface/surface-system-program";
import { SURFACE4_MAX_MAPS } from "../surface/surface-system-program-4d";
import { SURFACE_COMPUTE_MAX_MAPS } from "../distance/surface-de-gpu-layout";
import type { SurfaceEligibilityResult } from "./surface-eligibility-types";

/**
 * Maximum aggregate UTF-8 payload contributed by active authored shape-SDF
 * functions to either Surface shader dialect. This is deliberately below a
 * driver's whole-program cliff: the fixed tracer still needs its own source
 * headroom, and both GLSL and WGSL must pass the same document gate.
 */
export const SURFACE_SHAPE_SOURCE_BUDGET_BYTES =
  MAX_AUTHORED_SHAPE_SOURCE_BYTES;

interface ShapeSourceBytes {
  bytes: number;
  error: string | null;
}

const shapeSourceEncoder = new TextEncoder();
interface CachedShapeSourceBytes {
  fingerprint: string;
  entries: Map<string, ShapeSourceBytes>;
}
const shapeSourceBytesCache = new WeakMap<ShapeSpec, CachedShapeSourceBytes>();

function sourceShapeFingerprint(shape: ShapeSpec): string | null {
  try {
    return JSON.stringify(shape);
  } catch {
    return null;
  }
}

/** Measure the exact production identifier: shapeSdfSource repeats it in
 * helper names and call sites, so a short placeholder materially underprices
 * a large eight-part function. Cache entries carry a content fingerprint so
 * a mutated public ShapeSpec cannot retain stale eligibility. */
function shapeSourceBytes(
  shape: ShapeSpec,
  dialect: "glsl" | "wgsl",
  name: string,
): ShapeSourceBytes {
  const fingerprint = sourceShapeFingerprint(shape);
  const cacheKey = `${dialect}:${name}`;
  let cached = shapeSourceBytesCache.get(shape);
  if (fingerprint !== null && cached?.fingerprint === fingerprint) {
    const entry = cached.entries.get(cacheKey);
    if (entry) return entry;
  } else {
    cached = undefined;
  }
  let result: ShapeSourceBytes;
  try {
    result = {
      bytes: shapeSourceEncoder.encode(
        shapeSdfSource(shape, dialect, name, { meshIndex: () => 23 }),
      ).byteLength,
      error: null,
    };
  } catch (error) {
    result = {
      bytes: 0,
      error: error instanceof Error ? error.message : String(error),
    };
  }
  if (fingerprint !== null) {
    const entries = cached?.entries ?? new Map<string, ShapeSourceBytes>();
    entries.set(cacheKey, result);
    shapeSourceBytesCache.set(shape, { fingerprint, entries });
  }
  return result;
}

export function activeEmitterShapes(transforms: Transform[]): ShapeSpec[] {
  const shapes: ShapeSpec[] = [];
  for (const transform of transforms) {
    if ((transform.weight ?? 1) <= 0 || !transformHasEmitter(transform)) {
      continue;
    }
    // Surface consumes the shape's distance function, not its point sampler:
    // an imported intersection emitter still contributes active shader
    // source even though point/flame/solid modes use the ordinary-map
    // fallback disclosed by emitterSamplerCapability.
    shapes.push(transform.emitter!);
  }
  return shapes;
}

function surfaceShapeSourceRefusal(
  result: SurfaceEligibilityResult,
  shapes: readonly ShapeSpec[],
  tiling: TilingSpec | null = null,
): string | null {
  let glsl = 0;
  let wgsl = 0;
  const add = (
    shape: ShapeSpec,
    dialect: "glsl" | "wgsl",
    name: string,
  ): string | null => {
    const measured = shapeSourceBytes(shape, dialect, name);
    if (measured.error !== null) {
      return `Surface cannot generate authored custom-shape ${dialect.toUpperCase()} source: ${measured.error}`;
    }
    if (dialect === "glsl") glsl += measured.bytes;
    else wgsl += measured.bytes;
    return null;
  };

  if (result.kind === "ifs" || result.kind === "ifs4") {
    // GLSL structurally deduplicates functions; WGSL emits once per base
    // emitter shade slot. Symmetry copies add records but no source bodies.
    const uniqueGlsl: ShapeSpec[] = [];
    const seen = new Set<string>();
    shapes.forEach((shape, index) => {
      const fingerprint = sourceShapeFingerprint(shape);
      const key = fingerprint ?? `uncacheable:${index}`;
      if (!seen.has(key)) {
        seen.add(key);
        uniqueGlsl.push(shape);
      }
    });
    const glslPrefix =
      result.kind === "ifs4" ? "condensation4Sdf" : "condensationSdf";
    for (let index = 0; index < uniqueGlsl.length; index += 1) {
      const error = add(uniqueGlsl[index], "glsl", `${glslPrefix}${index}`);
      if (error) return error;
    }
    for (let index = 0; index < shapes.length; index += 1) {
      const error = add(shapes[index], "wgsl", `condensationShape${index}`);
      if (error) return error;
    }
  } else {
    for (const shape of shapes) {
      const glslError = add(shape, "glsl", "surfaceTrapSdf");
      if (glslError) return glslError;
      const wgslError = add(shape, "wgsl", "trapShapeSdf");
      if (wgslError) return wgslError;
    }
  }
  // The tiling wrapper owns a distinct function in both dialects. Price it
  // under its production identifier rather than folding it into the
  // emitter/trap list above: identical authored specs still emit two bodies
  // because they live in independent compile-gated consumers.
  if (tiling?.clip) {
    const glslError = add(tiling.clip, "glsl", "tilingClipSdf");
    if (glslError) return glslError;
    const wgslError = add(tiling.clip, "wgsl", "tilingClipSdf");
    if (wgslError) return wgslError;
  }
  if (
    glsl <= SURFACE_SHAPE_SOURCE_BUDGET_BYTES &&
    wgsl <= SURFACE_SHAPE_SOURCE_BUDGET_BYTES
  ) {
    return null;
  }
  return (
    `Authored custom-shape source needs ${glsl} GLSL bytes and ${wgsl} WGSL bytes; ` +
    `Surface allows at most ${SURFACE_SHAPE_SOURCE_BUDGET_BYTES} bytes in each dialect`
  );
}

export function withSurfaceShapeSourceBudget(
  result: SurfaceEligibilityResult,
  shapes: readonly ShapeSpec[],
  tiling: TilingSpec | null = null,
): SurfaceEligibilityResult {
  // The tiling clip is a baked SDF on BOTH renderer paths, beside an IFS
  // session's condensation shapes or a forward session's color trap. Price
  // the aggregate program rather than admitting two individually legal
  // authored blocks whose combined source crosses the shared ceiling.
  const refusal = surfaceShapeSourceRefusal(result, shapes, tiling);
  return refusal === null
    ? result
    : { status: "ineligible", note: refusal, kind: null };
}

/** The tracers' slot unit: active maps, on the BARE count in both views
 * (both tracers sweep kaleidoscope sectors instead of expanding them into
 * slots, so order costs nothing). */
export function activeMapCount(transforms: Transform[]): number {
  return transforms.filter(isActive).length;
}

/** Storage records used by a condensation descent: recursive maps occupy one
 * each, while every active emitter SDF occupies one inverse record per
 * effective symmetry copy (Surface does not need the point sampler). The
 * shade/material side stays one slot per base transform, but the shared
 * GLSL/WGSL record ceiling must price the expanded C0 union explicitly. */
function condensationRecordCount(
  transforms: Transform[],
  symmetry: SymmetryParams,
): number {
  let recursive = 0;
  let emitters = 0;
  transforms.forEach((transform) => {
    if ((transform.weight ?? 1) <= 0) return;
    if (transformHasEmitter(transform)) emitters++;
    else recursive++;
  });
  return (
    recursive +
    emitters * effectiveSymmetryOrder(symmetry.order, transforms.length)
  );
}

function hasActiveEmitter(transforms: Transform[]): boolean {
  return transforms.some(
    (transform) =>
      (transform.weight ?? 1) > 0 && transformHasEmitter(transform),
  );
}

/**
 * Number of B inverse records the scheduled descent must carry. This reads
 * the point engine's prepared-table convention rather than treating
 * `weight > 0` as a second selection definition: when B's weighted table is
 * disabled (unit weights, or the all-zero fallback) every entry is selected
 * uniformly; otherwise only a positive-width cumulative interval contributes
 * support geometry. Duplicate compositions compact exactly as the
 * estimator's own B list does — {@link dedupeScheduleTransforms} — so this
 * count and the wire's record count cannot disagree about a duplicated B.
 */
export function scheduleRecordCount(schedule: HybridSchedule | null): number {
  if (resolveScheduleDepth(schedule) === 0 || schedule === null) return 0;
  const table = buildScheduleTable(schedule.transforms);
  const supported: Transform[] = [];
  if (!table.weighted) {
    supported.push(...schedule.transforms);
  } else {
    let previous = 0;
    schedule.transforms.forEach((t, i) => {
      const cumulative = table.cumulative[i];
      if (cumulative > previous) supported.push(t);
      previous = cumulative;
    });
  }
  return dedupeScheduleTransforms(supported).length;
}

/**
 * The descent record count the tracers' caps price, in both dimensions:
 * active recursive maps plus symmetry-expanded emitter records plus the
 * schedule's B-table records. This is the ONE definition — the records
 * gates below price it, and `surfaceComputePreferred` reads the
 * same function, so the gate that admits a 25..48-record system and the
 * routing that sends it to the only tracer that carries it can never
 * disagree about the count.
 */
export function surfaceDescentRecordCount(
  transforms: Transform[],
  symmetry: SymmetryParams,
  schedule: HybridSchedule | null,
): number {
  return (
    condensationRecordCount(transforms, symmetry) +
    scheduleRecordCount(schedule)
  );
}

/**
 * The chain's link cap, SPLIT BY ENGINE — the escape4 gate's honesty
 * one dimension down: the WebGL fallback arm carries one
 * uEscM/uEscT/uEscParams slot per LINK (SURFACE_MAX_MAPS), while the
 * compute arm's storage list carries SURFACE_COMPUTE_MAX_MAPS — so a
 * chain past the WebGL count is COMPUTE-ONLY (admitted with compute,
 * refused without it, the note naming the boundary), and past the
 * compute count no tracer carries the chain at all.
 */
export function chainLinkRefusal(
  links: number,
  computeAvailable: boolean,
): string | null {
  if (links <= SURFACE_MAX_MAPS) return null;
  if (links > SURFACE_COMPUTE_MAX_MAPS) {
    return `${links} chain links (the escape-time compute tracer carries at most ${SURFACE_COMPUTE_MAX_MAPS})`;
  }
  return computeAvailable
    ? null
    : `${links} chain links render on WebGPU compute only (the WebGL tracer carries at most ${SURFACE_MAX_MAPS}), which is unavailable here`;
}

/**
 * The chain's cap is the COMPUTE side's record cap — escape4 has no
 * fragment mirror at all (the reason this route refuses without
 * compute one gate below), so the GLSL fallback's uniform-block
 * bound does not apply here; the compute tracer carries
 * SURFACE_COMPUTE_MAX_MAPS `GpuMap4` records on its runtime-sized
 * maps binding, and eligibility is one answer whatever engine runs
 * it.
 */
export function chainLinkRefusal4(links: number): string | null {
  return links > SURFACE_COMPUTE_MAX_MAPS
    ? `${links} chain links (the 4D escape-time compute tracer carries at most ${SURFACE_COMPUTE_MAX_MAPS})`
    : null;
}

/**
 * Why no tracer on this machine carries the attractor's records, or null. The
 * ceilings are SPLIT BY ENGINE, in both dimensions: the WebGL tracer's fixed
 * uniform arrays against the compute route's runtime-sized storage maps wire.
 * A system past the WebGL count is COMPUTE-ONLY (admitted with compute,
 * refused without it, the note naming the boundary), and past the compute
 * count no tracer carries it at all. Slots are the BARE count: the descent
 * sweeps kaleidoscope sectors around the base maps, so order costs none.
 */
export function descentRecordRefusal(
  transforms: Transform[],
  symmetry: SymmetryParams,
  schedule: HybridSchedule | null,
  fourD: boolean,
  computeAvailable: boolean,
): string | null {
  if (systemHasChaos(transforms)) {
    const active = activeMapCount(transforms);
    if (active > MAX_SURFACE_CHAOS_STATES) {
      return `${active} active maps with xaos exceed Surface's limit of ${MAX_SURFACE_CHAOS_STATES}. Disable some maps or remove xaos.`;
    }
  }
  const records = surfaceDescentRecordCount(transforms, symmetry, schedule);
  const webglCap = fourD ? SURFACE4_MAX_MAPS : SURFACE_MAX_RECORDS;
  if (records <= webglCap) return null;
  const emitters = hasActiveEmitter(transforms);
  const countLabel =
    scheduleRecordCount(schedule) > 0
      ? emitters
        ? "map/emitter/schedule records"
        : "map/schedule records"
      : emitters
        ? "map/emitter records"
        : "maps";
  if (records > SURFACE_COMPUTE_MAX_MAPS) {
    return `${records} ${countLabel} (the ${fourD ? "4D " : ""}compute tracer carries at most ${SURFACE_COMPUTE_MAX_MAPS})`;
  }
  return computeAvailable
    ? null
    : `${records} ${countLabel} render on WebGPU compute only (the WebGL tracer carries at most ${webglCap}), which is unavailable here`;
}

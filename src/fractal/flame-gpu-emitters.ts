/**
 * Shape-emitter (condensation) packing that has no dimension: the binding-7
 * triangle tables, each part's pick weight and its `EmitterPart` block. The
 * shape vocabulary is 3D always (`shapes.ts`), so the 3D and 4D packers call
 * these directly and write only their own slot header around them.
 */
import { rotationMatrixXYZ } from "./affine";
import { meshAsset } from "./mesh-shapes";
import type { ShapePart, ShapePose, ShapePrimitive } from "./shapes";
import type { Vec3 } from "./types";

/** One `EmitterPart`'s element offsets within its own 24-element block
 * (see {@link EMITTER_PART_STRIDE_BYTES}'s WGSL `EmitterPart` doc): two
 * kind-tagged param vec4s, the pose offset+scale vec4, then the baked 3x3
 * forward rotation across three vec4 rows — row 0's spare `.w` doubles as
 * this part's cumulative pick weight ({@link EP_ROT0} `+ 3`). */
const EP_KIND_PARAMS0 = 0;
const EP_PARAMS1 = 4;
const EP_POSE_OFFSET_SCALE = 8;
const EP_ROT0 = 12;
const EP_ROT1 = 16;
const EP_ROT2 = 20;

// ------------------------------------------------------- shape emitters
//
// Everything below is DIMENSION-FREE (the shape vocabulary is 3D always —
// shapes.ts's own parity statement): flame-gpu-4d.ts's writeSlot4Emitter
// calls these directly rather than restating them, exactly like
// packChaosRowsTable/packVariations/writeColorEntry above.

/** One triangulated `EmitterPart`'s region within the shared binding-7
 * buffer: `offset`
 * is where its `triCount` cumulative areas start (its `triCount` vertex
 * triples follow immediately after — `emitterDrawGear`'s own layout).
 * `totalArea` is the region's own measured total — `buildGearTriangleTable`'s
 * last cumulative entry, carried out so {@link emitterPartWeight} and the
 * device table's own total can never disagree about what this part's area
 * is. */
export interface GearTableRegion {
  offset: number;
  triCount: number;
  totalArea: number;
}

/** Accumulates every triangulated `EmitterPart` region (gear or mesh) into
 * ONE flat buffer for a whole packed system — {@link packGpuSystem}/
 * `packGpuSystem4` each own one instance for their own kernel's binding 7.
 * The historical public name stays for backend/API compatibility. */
export interface GearTableBuilder {
  floats: number[];
  /** One binding-7 region per resolved mesh content id. Repeated authored
   * parts and symmetry-expanded slots reuse it instead of multiplying the
   * device upload by occurrence count. */
  meshRegionsByContentId: Map<string, GearTableRegion>;
  /** The same sharing for gears, keyed by the 2D profile's five numbers. */
  gearRegionsByProfile: Map<string, GearTableRegion>;
}

export function createGearTableBuilder(): GearTableBuilder {
  return {
    floats: [],
    meshRegionsByContentId: new Map(),
    gearRegionsByProfile: new Map(),
  };
}

/** Aggregate binding-7 budget for one packed system. Eight MiB admits all
 * four maximum-size custom meshes with bounded headroom for other regions;
 * occurrence copies are content-deduplicated and consume it only once. */
export const MAX_EMITTER_TRIANGLE_TABLE_BYTES = 8 * 1024 * 1024;
export const MAX_EMITTER_TRIANGLE_TABLE_FLOATS =
  MAX_EMITTER_TRIANGLE_TABLE_BYTES / Float32Array.BYTES_PER_ELEMENT;

function reserveEmitterTriangleTableFloats(
  builder: GearTableBuilder,
  appendCount: number,
): void {
  const nextLength = builder.floats.length + appendCount;
  if (
    !Number.isSafeInteger(appendCount) ||
    appendCount < 0 ||
    !Number.isSafeInteger(nextLength) ||
    nextLength > MAX_EMITTER_TRIANGLE_TABLE_FLOATS
  ) {
    throw new RangeError(
      `shape-emitter triangle table exceeds the aggregate ${MAX_EMITTER_TRIANGLE_TABLE_FLOATS}-float (${MAX_EMITTER_TRIANGLE_TABLE_BYTES}-byte) limit`,
    );
  }
}

/** `null` when nothing was accumulated (no gear or mesh emitter part
 * anywhere in the system) — {@link PackedGpuSystem.gearTable}'s value, the
 * `chaosRows`/echo-colors null-means-alias-an-existing-binding idiom one
 * binding further (binding 7's own doc). */
export function finishGearTableBuilder(
  builder: GearTableBuilder,
): ArrayBuffer | null {
  if (builder.floats.length === 0) return null;
  reserveEmitterTriangleTableFloats(builder, 0);
  return new Float32Array(builder.floats).buffer;
}

function emitterTriangleArea(
  a: readonly [number, number],
  b: readonly [number, number],
  c: readonly [number, number],
): number {
  return (
    Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2
  );
}

/** How finely {@link buildGearTriangleTable} cuts a gear's circles into
 * chords — scales with tooth count inside a floor/ceiling. The ceiling also
 * bounds the table: a gear with more teeth than this (no editor makes one,
 * but a document can ask for it) gets evenly spaced rays instead of a ray
 * at every corner. */
const GEAR_TABLE_MIN_STEPS = 64;
const GEAR_TABLE_MAX_STEPS = 512;
const GEAR_TABLE_STEPS_PER_TOOTH = 16;

/** Where the ray from the axis at `angle` (0 is the tooth's own centre line)
 * enters and leaves the tooth box, as radii. `near > far` means it misses. */
function gearToothSpan(
  radius: number,
  tooth: readonly [number, number],
  angle: number,
): [number, number] {
  const alongX = Math.cos(angle);
  const alongY = Math.sin(angle);
  const x0 = (radius - tooth[0]) / alongX;
  const x1 = (radius + tooth[0]) / alongX;
  const y0 = -tooth[1] / alongY;
  const y1 = tooth[1] / alongY;
  return [
    Math.max(0, Math.min(x0, x1), Math.min(y0, y1)),
    Math.min(Math.max(x0, x1), Math.max(y0, y1)),
  ];
}

/** Every angle in `[0, halfSector]` at which one half of a tooth's outline
 * changes edge: the box corners, and the points where the box sides cross
 * the circle of radius `rim`. Between two neighbours each side of the
 * profile is a single straight line or a single arc. */
function gearToothBreaks(
  radius: number,
  tooth: readonly [number, number],
  rim: number,
  halfSector: number,
): number[] {
  const sideCrossing = Math.asin(tooth[1] / rim);
  return [
    0,
    halfSector,
    Math.atan2(tooth[1], radius + tooth[0]),
    Math.atan2(tooth[1], radius - tooth[0]),
    Math.acos((radius + tooth[0]) / rim),
    Math.acos((radius - tooth[0]) / rim),
    sideCrossing,
    Math.PI - sideCrossing,
  ]
    .filter((angle) => angle >= 0 && angle <= halfSector) // also drops NaN.
    .sort((p, q) => p - q);
}

/**
 * Triangulate a gear primitive's solid 2D profile (byte-layout doc's
 * binding-7 entry) into an area CDF, APPENDED to `builder` as [cumulative
 * areas ascending, then that many vertex triples] — `emitterDrawGear`'s own
 * layout. Two parts with the same profile share one region.
 *
 * The profile is `shapes.ts`'s `gearProfileSdf <= 0`, built here from its
 * closed form: a ray from the axis is inside from the hole to the body
 * circle, and inside the tooth box along one more stretch. THE TWO
 * STRETCHES NEED NOT TOUCH. A shallow, wide tooth's corners stand clear of
 * the body, with an empty sliver under them, so the table must not assume
 * one boundary point per ray. Cutting the turn at every angle where the
 * outline changes edge ({@link gearToothBreaks}) makes each slice's tooth
 * stretch an exact quad; only the body circle and the hole are approximated,
 * by chords. The tests pin the result to `shapeSdf`.
 *
 * Deterministic (no RNG, unlike `shapes.ts`'s seeded-Monte-Carlo area
 * measure, which is private to it): two calls on the same primitive always
 * agree bit for bit.
 */
export function buildGearTriangleTable(
  prim: Extract<ShapePrimitive, { kind: "gear" }>,
  builder: GearTableBuilder,
): GearTableRegion {
  const teeth = Number.isFinite(prim.teeth)
    ? Math.max(1, Math.round(prim.teeth))
    : 1;
  const { radius, tooth } = prim;
  const hole = prim.hole > 0 ? prim.hole : 0;
  const profileKey = [teeth, radius, tooth[0], tooth[1], hole].join("|");
  const cached = builder.gearRegionsByProfile.get(profileKey);
  if (cached !== undefined) return cached;

  const steps = Math.max(
    GEAR_TABLE_MIN_STEPS,
    Math.min(GEAR_TABLE_MAX_STEPS, teeth * GEAR_TABLE_STEPS_PER_TOOTH),
  );
  const step = (2 * Math.PI) / steps;
  const sector = (2 * Math.PI) / teeth;
  const hasBody = radius > hole;
  const hasTeeth = tooth[0] > 0 && tooth[1] > 0;
  // Teeth add area only beyond this circle: the body owns everything inside
  // it, or the hole has removed it.
  const rim = Math.max(radius, hole);

  // One turn of rays, from one gap between teeth round to the same gap.
  const rays: number[] = [];
  if (teeth > GEAR_TABLE_MAX_STEPS) {
    for (let i = 0; i <= steps; i++) rays.push(i * step - sector / 2);
  } else {
    const half: number[] = [0];
    const breaks = gearToothBreaks(radius, tooth, rim, sector / 2);
    for (let i = 1; i < breaks.length; i++) {
      const from = breaks[i - 1];
      const width = breaks[i] - from;
      if (width < 1e-12) continue;
      const cuts = Math.ceil(width / step - 1e-9);
      for (let cut = 1; cut <= cuts; cut++) {
        half.push(from + (width * cut) / cuts);
      }
    }
    for (let k = 0; k < teeth; k++) {
      // Neighbouring teeth share the ray in the gap between them.
      for (let i = half.length - 1; i > 0; i--) {
        if (k === 0 || i < half.length - 1) rays.push(k * sector - half[i]);
      }
      for (const angle of half) rays.push(k * sector + angle);
    }
  }

  const cumAreas: number[] = [];
  const verts: number[] = [];
  let running = 0;
  type Point = [number, number];
  const at = (r: number, theta: number): Point => [
    r * Math.cos(theta),
    r * Math.sin(theta),
  ];
  const triangle = (a: Point, b: Point, c: Point): void => {
    const area = emitterTriangleArea(a, b, c);
    if (!(area > 0)) return;
    running += area;
    cumAreas.push(running);
    verts.push(...a, ...b, ...c);
  };
  for (let i = 1; i < rays.length; i++) {
    const from = rays[i - 1];
    const to = rays[i];
    const slice = (
      innerFrom: number,
      innerTo: number,
      outerFrom: number,
      outerTo: number,
    ): void => {
      const a = at(innerFrom, from);
      const d = at(outerFrom, from);
      const b = at(innerTo, to);
      triangle(a, b, d);
      triangle(b, at(outerTo, to), d);
    };
    const span = (theta: number): [number, number] =>
      gearToothSpan(radius, tooth, theta - sector * Math.round(theta / sector));
    const [midNear, midFar] = span((from + to) / 2);
    if (!hasTeeth || midNear >= midFar || midFar <= rim) {
      if (hasBody) slice(hole, hole, radius, radius);
      continue;
    }
    // The end rays can pass exactly through a corner, where rounding may
    // order the two radii either way: meet in the middle.
    const beyondRim = (theta: number): [number, number] => {
      const [near, far] = span(theta);
      const meet = near > far ? (near + far) / 2 : null;
      const inner = Math.max(rim, meet ?? near);
      return [
        inner <= rim * (1 + 1e-12) ? rim : inner,
        Math.max(rim, meet ?? far),
      ];
    };
    const [nearFrom, farFrom] = beyondRim(from);
    const [nearTo, farTo] = beyondRim(to);
    if (nearFrom === rim && nearTo === rim) {
      // The tooth rises straight off the body: one slice covers both.
      slice(hole, hole, farFrom, farTo);
    } else {
      if (hasBody) slice(hole, hole, radius, radius);
      slice(nearFrom, nearTo, farFrom, farTo);
    }
  }
  if (cumAreas.length === 0) {
    // A gear with no area is never picked, but its part still needs an
    // addressable region.
    cumAreas.push(0);
    verts.push(0, 0, 0, 0, 0, 0);
  }

  const triCount = cumAreas.length;
  const offset = builder.floats.length;
  assertEmitterTableAddressable(offset, triCount);
  reserveEmitterTriangleTableFloats(builder, triCount * 7);
  for (const area of cumAreas) builder.floats.push(area);
  for (const coordinate of verts) builder.floats.push(coordinate);
  const region = { offset, triCount, totalArea: running };
  builder.gearRegionsByProfile.set(profileKey, region);
  return region;
}

/** Binding-7 offsets/counts ride f32 lanes in `EmitterPart`. Integers are
 * exact only through 2^24, so fail loudly before a rounded address could
 * make the shader read a neighbouring region. Curated assets sit many
 * orders of magnitude below this ceiling. */
const MAX_EXACT_F32_TABLE_INDEX = 2 ** 24;

function assertEmitterTableAddressable(offset: number, triCount: number): void {
  if (
    !Number.isInteger(offset) ||
    !Number.isInteger(triCount) ||
    offset < 0 ||
    triCount < 1 ||
    offset >= MAX_EXACT_F32_TABLE_INDEX ||
    triCount >= MAX_EXACT_F32_TABLE_INDEX
  ) {
    throw new RangeError(
      `shape-emitter triangle table is not exactly f32-addressable (offset ${offset}, triangles ${triCount})`,
    );
  }
}

/** Resolve one catalog or custom mesh through `meshAsset`, then append its
 * prepared area CDF plus indexed 3D triangle vertices to binding 7. The
 * resolved content id owns both products and keys the builder cache, so the
 * point sampler cannot ingest different geometry and repeated occurrences
 * reuse the same table region. The table intentionally expands indexed
 * vertices: the kernel needs one bounded lookup after its CDF search, and a
 * second index buffer would grow the frozen binding layout. */
export function buildMeshTriangleTable(
  prim: Extract<ShapePrimitive, { kind: "mesh" }>,
  builder: GearTableBuilder,
): GearTableRegion {
  const asset = meshAsset(prim.meshId);
  const cached = builder.meshRegionsByContentId.get(asset.id);
  if (cached !== undefined) return cached;
  const triCount = asset.triangles.length;
  if (
    asset.triangleCumulativeAreas.length !== triCount ||
    !(asset.totalArea > 0)
  ) {
    throw new RangeError(
      `mesh ${String(prim.meshId)} has an invalid prepared triangle measure`,
    );
  }
  const offset = builder.floats.length;
  assertEmitterTableAddressable(offset, triCount);
  reserveEmitterTriangleTableFloats(builder, triCount * 10);
  for (const area of asset.triangleCumulativeAreas) builder.floats.push(area);
  for (const triangle of asset.triangles) {
    for (const vertexIndex of triangle) {
      const vertex = asset.vertices[vertexIndex];
      if (!vertex) {
        throw new RangeError(
          `mesh ${String(prim.meshId)} triangle references missing vertex ${vertexIndex}`,
        );
      }
      builder.floats.push(vertex[0], vertex[1], vertex[2]);
    }
  }
  const region = { offset, triCount, totalArea: asset.totalArea };
  builder.meshRegionsByContentId.set(asset.id, region);
  return region;
}

/** Restates `shapes.ts`'s private `resolvePoseScale`: non-finite or
 * non-positive resolves to the identity (that module's pose-domain rule). */
function resolveEmitterPoseScale(pose: ShapePose | undefined): number {
  const s = pose?.scale;
  return typeof s === "number" && Number.isFinite(s) && s > 0 ? s : 1;
}

/** Restates `shapes.ts`'s private `poseOffset`'s VALUE (not its skip
 * optimization, which only matters for codegen): absent is the identity
 * offset. */
function resolveEmitterOffset(pose: ShapePose | undefined): Vec3 {
  return pose?.offset ?? [0, 0, 0];
}

/** Restates `shapes.ts`'s private `poseRotation`, baked as an explicit
 * row-major 3x3 (the identity when absent/zero, `rotationMatrixXYZ`'s own
 * output otherwise) rather than returning `null`: the device applies this
 * matrix unconditionally (byte-layout doc's `EmitterPart` entry), so an
 * identity must be a real matrix, not a skipped step. */
function resolveEmitterRotation(pose: ShapePose | undefined): number[] {
  const r = pose?.rotate;
  if (!r || (r[0] === 0 && r[1] === 0 && r[2] === 0)) {
    return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  }
  return rotationMatrixXYZ(r[0], r[1], r[2]);
}

/**
 * Restates `shapes.ts`'s private `primitiveVolume(prim) * scale ** 3` —
 * the SAME weight `prepareShapeSampler` gives each part in its
 * volume-proportional pick, so this packer's multi-part search agrees
 * with the CPU oracle's about which part is "big". `triangleArea` is a
 * triangulated kind's OWN measured total (for gear, not `shapes.ts`'s
 * private seeded-Monte-Carlo `gearProfileMeasures`, which this module
 * cannot reach), so a gear part's weight here and its device table's own
 * total can never disagree about what "this part's area" means; ignored
 * for every other kind.
 */
export function emitterPartWeight(
  part: ShapePart,
  triangleArea: number,
): number {
  const prim = part.primitive;
  const scale = resolveEmitterPoseScale(part.pose);
  let volume: number;
  switch (prim.kind) {
    case "sphere":
      volume = Math.max(0, (4 / 3) * Math.PI * prim.radius ** 3);
      break;
    case "box":
      volume = Math.max(0, 8 * prim.half[0] * prim.half[1] * prim.half[2]);
      break;
    case "torus":
      volume = Math.max(
        0,
        2 * Math.PI * Math.PI * prim.major * prim.minor ** 2,
      );
      break;
    case "capsule": {
      const len = Math.hypot(
        prim.b[0] - prim.a[0],
        prim.b[1] - prim.a[1],
        prim.b[2] - prim.a[2],
      );
      const r = Math.max(0, prim.radius);
      volume = Math.PI * r * r * len + (4 / 3) * Math.PI * r ** 3;
      break;
    }
    case "gear":
      volume = Math.max(0, triangleArea * 2 * prim.halfHeight);
      break;
    case "mesh":
      // A mesh emitter samples its authored triangle SURFACE, not a solid
      // volume. Area scales quadratically under the part's uniform pose.
      return Math.max(0, triangleArea) * scale ** 2;
  }
  return volume * scale ** 3;
}

/**
 * Write one `EmitterPart` block (byte-layout doc's `EmitterPart` entry) at
 * `base`: the kind tag plus kind-dependent fields (gear's are a
 * {@link buildGearTriangleTable} region's `offset`/`triCount` plus
 * `halfHeight`, while params1 carries radius/tooth/hole and rot1.w the
 * resolved sector angle for the overlap-containment SDF; the device sampler
 * never re-triangulates, `triangleRegion` non-null exactly for gear/mesh),
 * the baked similarity
 * pose (scale, `rotationMatrixXYZ`'s
 * row-major 3x3 applied FORWARD — `shapes.ts`'s `toWorld` convention, not
 * `partSdf`'s transpose — then offset), and this part's cumulative pick
 * weight in `rot0`'s spare `.w` lane.
 */
export function writeEmitterPart(
  f32: Float32Array,
  base: number,
  part: ShapePart,
  cumWeight: number,
  triangleRegion: GearTableRegion | null,
): void {
  const prim = part.primitive;
  const kp = base + EP_KIND_PARAMS0;
  const p1 = base + EP_PARAMS1;
  let gearSegment = 0;
  switch (prim.kind) {
    case "sphere":
      f32[kp] = 0;
      f32[kp + 1] = prim.radius;
      break;
    case "box":
      f32[kp] = 1;
      f32[kp + 1] = prim.half[0];
      f32[kp + 2] = prim.half[1];
      f32[kp + 3] = prim.half[2];
      break;
    case "torus":
      f32[kp] = 2;
      f32[kp + 1] = prim.major;
      f32[kp + 2] = prim.minor;
      break;
    case "capsule":
      f32[kp] = 3;
      f32[kp + 1] = prim.a[0];
      f32[kp + 2] = prim.a[1];
      f32[kp + 3] = prim.a[2];
      f32[p1] = prim.b[0];
      f32[p1 + 1] = prim.b[1];
      f32[p1 + 2] = prim.b[2];
      f32[p1 + 3] = prim.radius;
      break;
    case "gear": {
      // The region is built once by the caller's own first pass over
      // parts (writeSlotEmitter/writeSlot4Emitter) — never rebuilt here,
      // since buildGearTriangleTable is not free and its weight is needed
      // ahead of any part's write (cumWeight, above).
      const region = triangleRegion as GearTableRegion;
      f32[kp] = 4;
      f32[kp + 1] = region.offset;
      f32[kp + 2] = region.triCount;
      f32[kp + 3] = prim.halfHeight;
      f32[p1] = prim.radius;
      f32[p1 + 1] = prim.tooth[0];
      f32[p1 + 2] = prim.tooth[1];
      f32[p1 + 3] = prim.hole;
      const teeth = Number.isFinite(prim.teeth)
        ? Math.max(1, Math.round(prim.teeth))
        : 1;
      gearSegment = (2 * Math.PI) / teeth;
      break;
    }
    case "mesh": {
      const region = triangleRegion as GearTableRegion;
      f32[kp] = 5;
      f32[kp + 1] = region.offset;
      f32[kp + 2] = region.triCount;
      break;
    }
  }
  const offset = resolveEmitterOffset(part.pose);
  const scale = resolveEmitterPoseScale(part.pose);
  const po = base + EP_POSE_OFFSET_SCALE;
  f32[po] = offset[0];
  f32[po + 1] = offset[1];
  f32[po + 2] = offset[2];
  f32[po + 3] = scale;
  const rot = resolveEmitterRotation(part.pose);
  const r0 = base + EP_ROT0;
  f32[r0] = rot[0];
  f32[r0 + 1] = rot[1];
  f32[r0 + 2] = rot[2];
  f32[r0 + 3] = cumWeight;
  const r1 = base + EP_ROT1;
  f32[r1] = rot[3];
  f32[r1 + 1] = rot[4];
  f32[r1 + 2] = rot[5];
  if (prim.kind === "gear") f32[r1 + 3] = gearSegment;
  const r2 = base + EP_ROT2;
  f32[r2] = rot[6];
  f32[r2 + 1] = rot[7];
  f32[r2 + 2] = rot[8];
}

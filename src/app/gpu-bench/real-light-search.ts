/**
 * Real light's distance searches against the CPU estimators.
 *
 * They are not the searches the rest of Surface uses, which `npm run
 * bench:surface` checks. The caller says how far to look, what lies further is
 * left out, the pieces of a box fold are skipped axis by axis, and a thick 4D
 * slice is searched piece by piece. A shape made of blocks is searched by its
 * boxes (`block-de.ts`). None of that may change a distance under
 * the limit, so every point is searched with a limit just over the answer,
 * with one well over it, with one under it, and with none.
 *
 * The color lookups skip pieces the same way. They have no CPU version, so
 * they are held to today's, from the same generator.
 */
import { estimateBalloonDistance } from "../../distance/balloon-de";
import { buildBalloon } from "../../bounds/balloon-ball";
import {
  blockTree,
  estimateBlockDistance,
  packBlocks,
} from "../../distance/block-de";
import { PRESET_FINALS } from "../../examples/presets-tables";
import { presetTransforms } from "../../examples/presets-catalog";
import { mulberry32 } from "../../shape/rng";
import { buildSurfaceDE } from "../../distance/surface-de-build";
import { deHasFolds } from "../../distance/surface-de-query";
import {
  estimateDistance,
  estimateDistanceRefined,
} from "../../distance/surface-de";
import type { SurfaceDE } from "../../bounds/surface-de-state";
import { buildSurfaceDE4 } from "../../distance/surface-de-build-4d";
import { deHasFolds4 } from "../../distance/surface-de-query-4d";
import {
  estimateDistance4,
  estimateDistance4Refined,
} from "../../distance/surface-de-4d";
import type { SurfaceDE4 } from "../../bounds/surface-de-state-4d";
import { packSurface4GpuParams } from "../../distance/surface-de-gpu-pack4";
import { packSurfaceGpuParams } from "../../distance/surface-de-gpu-pack";
import { SURFACE_GPU_BLOCKS_BINDING } from "../../distance/surface-de-gpu-layout";
import type { SymmetryParams, Transform } from "../../shape/types";
import type { Vec3, Vec4 } from "../../shape/vec";
import {
  surfaceComputeSessionPlan,
  type SurfaceComputeSessionPlan,
} from "../../surface/surface-compute-plan";
import type { SurfaceComputeTarget } from "../../surface/surface-compute-target";

/** One job per shape. */
const POINTS = 64;
/** How far each search may look, as multiples of the distance. */
const REACHES = [1.001, 3, 0.5, 1e6];
/** Distances, slice position, color at the query, and color at the origin. */
const LANES = 4;
const COLOR_LANES = 2;

const KERNEL = /* wgsl */ `
@group(1) @binding(0) var<storage, read> points: array<vec4f>;
@group(1) @binding(1) var<storage, read_write> found: array<vec4f>;
fn colorAt(p: vec3f, li: u32) -> vec4f {
  let hi = surfaceDEHitInfo(p, li);
  return vec4f(f32(hi.firstChoice), hi.trap, hi.rings, hi.sheets);
}
`;
const REAL_ENTRY = /* wgsl */ `
@compute @workgroup_size(${String(POINTS)}) fn search(
  @builtin(global_invocation_id) id: vec3u,
  @builtin(local_invocation_index) li: u32,
) {
  let p = points[id.x].xyz;
  let reaches = points[id.x].w * vec4f(${REACHES.map((r) => r.toFixed(4)).join(", ")});
  let at = id.x * ${String(LANES)}u;
  for (var i = 0u; i < 4u; i++) {
    // As the engine does: each piece looks no further than the last found.
    var least = reaches[i];
    for (var piece = 0u; piece < realLightPieces(); piece++) {
      least = min(least, realLightPiece(p, 0.0, least, piece, li));
    }
    found[at][i] = least;
  }
  found[at + 1u].x = realLightFound();
  found[at + 2u] = colorAt(p, li);
  found[at + 3u] = colorAt(vec3f(0.0), li);
}
`;
/** Today's color, at the same place in a thick slice: there the march finds it
 * and hands it to the shading kernel. */
const todayEntry = (thick: boolean): string => /* wgsl */ `
@compute @workgroup_size(${String(POINTS)}) fn search(
  @builtin(global_invocation_id) id: vec3u,
  @builtin(local_invocation_index) li: u32,
) {
  let point = points[id.x];
  ${thick ? "slabWinS = point.w;" : ""}
  let at = id.x * ${String(COLOR_LANES)}u;
  found[at] = colorAt(point.xyz, li);
  found[at + 1u] = colorAt(vec3f(0.0), li);
}
`;

interface Subject {
  name: string;
  target: Extract<SurfaceComputeTarget, { kind: "ifs" | "ifs4" }>;
  params: ArrayBuffer;
  radius: number;
  /** Half the side of the box to draw points from. */
  reach: number;
  /** A 4D slice with some thickness. */
  thick: boolean;
  /** Its color lookups are told how far to look as well. */
  colors: boolean;
  distance: (p: Vec3) => number;
  /** The distance to one piece of a thick slice, by the place of its middle,
   * from -1 to 1. */
  pieceAt?: (p: Vec3, place: number, pieces: number) => number;
}

const RUN = { itemCount: 1, marchSteps: 1, cutoff: 0 };

const FINAL_FOLD: Transform = {
  id: 9,
  position: [0.1, 0.05, -0.1],
  rotation: [0, 0, 0],
  scale: [0.85, 0.85, 0.85],
  variations: [{ type: "mandelbox", weight: 1.1 }],
};

/** A final map that shrinks, turns and moves the whole shape. */
const FINAL_AFFINE: Transform = {
  id: 9,
  position: [0.2, -0.1, 0.15],
  rotation: [25, -40, 15],
  scale: [0.8, 0.7, 0.9],
};

/** Uneven blocks in the corners of a box off the center, every other one
 * mirrored. A sponge in the middle would look the same with either forgotten. */
const BLOCK_MAPS: Transform[] = Array.from({ length: 8 }, (_, id) => {
  const [x, y, z] = [id & 4, id & 2, id & 1].map((bit) => (bit ? 1 : -1));
  const scale: Vec3 = [x > 0 ? 0.45 : 0.3, 0.4 * x * y, z > 0 ? 0.25 : -0.5];
  const middle: Vec3 = [0.3, -0.2, 0.1];
  return {
    id,
    position: [x, y, z].map(
      (side, r) =>
        middle[r] * (1 - scale[r]) + 0.6 * side * (1 - Math.abs(scale[r])),
    ) as Vec3,
    rotation: [0, 0, 0],
    scale,
  };
});

/** One map of each fold, small enough that no search runs out of room for the
 * branches it follows: the CPU's would then fall short, and real light's less
 * so, as it does not follow the ones that lie too far. */
const FOLD_MAPS: Transform[] = (
  ["boxfold", "spherefold", "mandelbox"] as const
).map((type, id) => ({
  id,
  position: [
    [0.5, 0.15, -0.1],
    [-0.4, 0.3, 0.25],
    [0, -0.45, -0.2],
  ][id] as Vec3,
  rotation: [20 + 25 * id, 35 - 30 * id, 10 * id],
  scale: [0.2, 0.2, 0.2],
  variations: [{ type, weight: 1 }],
}));
/** The same maps, reaching into the fourth axis. */
const FOLD_MAPS_4D: Transform[] = FOLD_MAPS.map((map, id) => ({
  ...map,
  w: { position: 0.2 - 0.2 * id, rotation: { xw: 15 + 10 * id } },
}));

function subject3(
  name: string,
  maps: Transform[],
  final: Transform | null = null,
  withBalloon = false,
  symmetry?: SymmetryParams,
): Subject {
  const de = buildSurfaceDE(maps, final, symmetry);
  const tree = blockTree(de, true);
  const shape = deHasFolds(de)
    ? estimateDistance
    : tree
      ? (of: SurfaceDE, p: Vec3) => estimateBlockDistance(of, tree, p)
      : estimateDistanceRefined;
  const balloon = withBalloon ? buildBalloon(de, 1.2) : null;
  return {
    name,
    target: { kind: "ifs", de, balloon: withBalloon },
    params: packSurfaceGpuParams(
      de,
      RUN,
      balloon && { ...balloon, far: 10 * balloon.rho },
    ),
    radius: de.visibleBoundingRadius,
    // Out to where the mirror image is the nearest thing.
    reach: (withBalloon ? 1.5 : 0.7) * de.visibleBoundingRadius,
    thick: false,
    colors: tree !== null || withBalloon || final !== null || deHasFolds(de),
    distance: balloon
      ? (p) => estimateBalloonDistance(shape, de, balloon, p).d
      : (p) => shape(de, p),
  };
}

/** `thickness` is half the slice's, as a share of the shape's radius. */
function subject4(
  name: string,
  maps: Transform[],
  thickness: number,
  final: Transform | null = null,
  symmetry?: SymmetryParams,
): Subject {
  const de = buildSurfaceDE4(maps, final, symmetry);
  const tree = blockTree(de, true);
  const shape = deHasFolds4(de)
    ? estimateDistance4
    : (of: SurfaceDE4, p: Vec4, half: Vec4 | null) =>
        // A thick slice asks for a segment, which has no search by boxes.
        tree && !half
          ? estimateBlockDistance(of, tree, p)
          : estimateDistance4Refined(of, p, 0, half);
  // Turned in the planes of x and w, and of y and z.
  const [c, s] = [Math.cos(0.5), Math.sin(0.5)];
  const rotor = [c, 0, 0, s, 0, c, s, 0, 0, -s, c, 0, -s, 0, 0, c];
  const w0 = 0.05 * de.boundingRadius;
  const sliceHalfW = thickness * de.boundingRadius;
  const half = rotor.slice(12).map((r) => r * sliceHalfW) as Vec4;
  const at = (q: Vec3, w: number): Vec4 =>
    [0, 1, 2, 3].map(
      (i) =>
        rotor[i] * q[0] +
        rotor[4 + i] * q[1] +
        rotor[8 + i] * q[2] +
        rotor[12 + i] * w,
    ) as Vec4;
  return {
    name,
    target: { kind: "ifs4", de },
    params: packSurface4GpuParams(de, { rotor, w0, sliceHalfW }, RUN),
    radius: de.visibleBoundingRadius,
    reach: 0.7 * de.visibleBoundingRadius,
    thick: sliceHalfW > 0,
    colors: tree !== null || final !== null || deHasFolds4(de),
    distance: (p) => shape(de, at(p, w0), sliceHalfW > 0 ? half : null),
    pieceAt: (p, place, pieces) =>
      shape(de, at(p, w0 + place * sliceHalfW), null) - sliceHalfW / pieces,
  };
}

/** Points in and around the shape, half of them led close to it, with their
 * distance. */
function pointsAbout({ distance, radius, reach }: Subject, seed: number) {
  const random = mulberry32(seed);
  const anywhere = (): Vec3 =>
    [0, 1, 2].map(() => (2 * random() - 1) * reach) as Vec3;
  const out = new Float32Array(POINTS * 4);
  for (let i = 0; i < POINTS;) {
    let p = anywhere();
    let d = distance(p);
    for (let step = i % 2 ? 3 : 0; step > 0 && d > 0; step--) {
      const to = anywhere();
      const away = Math.hypot(...to.map((x, a) => x - p[a]));
      p = p.map((x, a) => x + (0.95 * d * (to[a] - x)) / away) as Vec3;
      d = distance(p);
    }
    p = p.map(Math.fround) as Vec3;
    d = distance(p);
    // Limits are multiples of the distance, so it must not be next to none.
    if (d < 2e-3 * radius) continue;
    out.set([...p, d], i * 4);
    i++;
  }
  return out;
}

const library = (code: string): string => {
  const entry = code.lastIndexOf("@compute @workgroup_size(");
  return entry < 0 ? code : code.slice(0, entry);
};

async function search(
  device: GPUDevice,
  pipeline: GPUComputePipeline,
  plan: SurfaceComputeSessionPlan,
  params: ArrayBuffer,
  points: Float32Array,
  lanes: number,
  blocks: ArrayBuffer | null,
): Promise<Float32Array> {
  const made: GPUBuffer[] = [];
  const buffer = (size: number, usage: number, data?: ArrayBufferView) => {
    const b = device.createBuffer({ size, usage });
    if (data) device.queue.writeBuffer(b, 0, data as Float32Array<ArrayBuffer>);
    made.push(b);
    return b;
  };
  const { STORAGE, UNIFORM, COPY_DST, COPY_SRC, MAP_READ } = GPUBufferUsage;
  try {
    const bytes = POINTS * lanes * 16;
    const found = buffer(bytes, STORAGE | COPY_SRC);
    const back = buffer(bytes, MAP_READ | COPY_DST);
    const input = (data: ArrayBufferView): GPUBuffer =>
      buffer(data.byteLength, STORAGE | COPY_DST, data);
    const group = (
      index: number,
      buffers: Record<number, GPUBuffer>,
    ): GPUBindGroup =>
      device.createBindGroup({
        layout: pipeline.getBindGroupLayout(index),
        entries: Object.entries(buffers).map(([binding, b]) => ({
          binding: Number(binding),
          resource: { buffer: b },
        })),
      });
    const uniform = (data: ArrayBuffer): GPUBuffer =>
      buffer(data.byteLength, UNIFORM | COPY_DST, new Uint8Array(data));
    const inputs: Record<number, GPUBuffer> = {
      0: uniform(params),
      1: input(plan.mapsData),
      4: buffer(plan.shadeBufferSize, UNIFORM),
      5: input(plan.shadeMapsData),
    };
    if (blocks) inputs[SURFACE_GPU_BLOCKS_BINDING] = uniform(blocks);
    const own = group(0, inputs);
    const mine = group(1, { 0: input(points), 1: found });
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, own);
    pass.setBindGroup(1, mine);
    pass.dispatchWorkgroups(1);
    pass.end();
    encoder.copyBufferToBuffer(found, 0, back, 0, bytes);
    device.queue.submit([encoder.finish()]);
    await back.mapAsync(GPUMapMode.READ);
    return new Float32Array(back.getMappedRange()).slice();
  } finally {
    for (const b of made) b.destroy();
  }
}

/** Every kind of search real light makes, on this browser's GPU. */
export async function checkRealLightSearches(
  device: GPUDevice,
): Promise<Record<string, Record<string, number>>> {
  const subjects = [
    subject3("maps, balloon", presetTransforms("sierpinski"), null, true),
    subject3("blocks", BLOCK_MAPS, FINAL_AFFINE),
    subject3("blocks of two sizes", presetTransforms("jerusalem")),
    subject3("folds", FOLD_MAPS),
    subject3("final fold", presetTransforms("sierpinski"), FINAL_FOLD),
    subject3(
      "final swirl",
      presetTransforms("swirlTetrahedron"),
      PRESET_FINALS.swirlTetrahedron?.(),
    ),
    subject4("4D maps, thick slice", presetTransforms("pentatope"), 0.1),
    subject4("4D blocks", presetTransforms("hyperMenger"), 0),
    subject4("4D blocks, thick slice", presetTransforms("hyperMenger"), 0.1),
    subject4("4D folds", FOLD_MAPS_4D, 0),
    subject4("4D folds, thick slice", FOLD_MAPS_4D, 0.1),
    subject4(
      "4D final fold, thick slice",
      presetTransforms("pentatope"),
      0.1,
      FINAL_FOLD,
    ),
    subject3("3D sponge", presetTransforms("menger")),
    subject3(
      "3D sponge, quarter-turn sectors",
      presetTransforms("menger"),
      null,
      false,
      {
        order: 4,
        plane: "xz",
      },
    ),
    subject4(
      "4D sponge, quarter-turn sectors",
      presetTransforms("hyperMenger"),
      0,
      null,
      {
        order: 4,
        plane: "xw",
      },
    ),
  ];
  // Some shapes differ in their numbers alone.
  const pipelines = new Map<string, GPUComputePipeline>();
  const pipelineOf = async (code: string): Promise<GPUComputePipeline> => {
    const pipeline =
      pipelines.get(code) ??
      (await device.createComputePipelineAsync({
        layout: "auto",
        compute: {
          module: device.createShaderModule({ code }),
          entryPoint: "search",
        },
      }));
    pipelines.set(code, pipeline);
    return pipeline;
  };
  const out: Record<string, Record<string, number>> = {};
  for (const [i, subject] of subjects.entries()) {
    const start = performance.now();
    const points = pointsAbout(subject, 7 + i);
    const cpuMs = performance.now() - start;
    const plan = surfaceComputeSessionPlan(
      {
        target: subject.target,
        colors: subject.target.de.maps.map(() => [1, 1, 1] as Vec3),
        trapIndices: subject.target.de.maps.map((_, map) => map),
        materials: null,
      },
      {
        shadeDeWidth: undefined,
        lighting: false,
        opticsBackend: undefined,
        transportMaxPaths: undefined,
        sphereInversionTransportChunkPaths: undefined,
        sphereInversionExactNormal: false,
        transportLogOff: false,
      },
      device.limits,
    );
    const run = async (
      code: string,
      entry: string,
      input: Float32Array,
      lanes: number,
      blocks: ArrayBuffer | null,
    ) =>
      search(
        device,
        await pipelineOf(library(code) + KERNEL + entry),
        plan,
        subject.params,
        input,
        lanes,
        blocks,
      );
    const { code, pieces } = plan.realLightSource(subject.thick);
    const blocks = code.includes("var<uniform> blockTree")
      ? packBlocks(blockTree(subject.target.de, true))
      : null;
    const real = await run(code, REAL_ENTRY, points, LANES, blocks);
    const today =
      subject.colors &&
      (await run(
        plan.sources.shade,
        todayEntry(pieces > 1),
        points.map((x, k) =>
          k % 4 === 3 ? real[(k >> 2) * LANES * 4 + 4] : x,
        ),
        COLOR_LANES,
        null,
      ));
    let worst = 0;
    let placeOff = 0;
    let colorsOff = 0;
    for (let k = 0; k < POINTS; k++) {
      const d = points[k * 4 + 3];
      const at = k * LANES * 4;
      for (const [r, reach] of REACHES.entries())
        worst = Math.max(
          worst,
          Math.abs(real[at + r] / d - Math.min(reach, 1)),
        );
      if (pieces > 1 && subject.pieceAt) {
        const p = [...points.subarray(k * 4, k * 4 + 3)] as Vec3;
        const there = subject.pieceAt(p, real[at + 4], pieces);
        placeOff = Math.max(placeOff, Math.abs(there / d - 1));
      }
      if (
        today &&
        today
          .subarray(k * COLOR_LANES * 4, (k + 1) * COLOR_LANES * 4)
          .some((value, a) => Math.abs(real[at + 8 + a] - value) > 1e-3)
      )
        colorsOff++;
    }
    out[subject.name] = {
      worst,
      placeOff,
      colorsOff,
      cpuMs,
      ms: performance.now() - start,
    };
  }
  return out;
}

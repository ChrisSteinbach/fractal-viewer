/** The classic affine point searches against the CPU box oracle, in both dimensions. */
import {
  blockTree,
  estimateBlockDistance,
  packBlocks,
} from "../../distance/block-de";
import { buildSurfaceDE } from "../../distance/surface-de-build";
import { buildSurfaceDE4 } from "../../distance/surface-de-build-4d";
import { surfaceDeKernelWgsl } from "../../distance/surface-de-gpu";
import { SURFACE_GPU_BLOCKS_BINDING } from "../../distance/surface-de-gpu-layout";
import {
  packSurfaceGpuMaps,
  packSurfaceGpuMaps4,
} from "../../distance/surface-de-gpu-maps";
import { packSurfaceGpuParams } from "../../distance/surface-de-gpu-pack";
import { packSurface4GpuParams } from "../../distance/surface-de-gpu-pack4";
import { presetTransforms } from "../../examples/presets-catalog";
import { compareSurfaceAgreement } from "./surface-compare";
import {
  buildSurfacePipeline,
  createSurfaceBuffer,
  destroySurfaceForwardEvalBuffers,
  ensureSurfaceForwardEvalBuffers,
  runSurfaceEvalDispatch,
  SURFACE_AFFINE_LADDER_WIDTH,
  type SurfaceSystemState,
} from "./surface-device";
import {
  affine4Queries,
  surface4ComposedQuery,
  surfaceQueries,
} from "./surface-queries";
import type { SurfaceAgreementRow, SurfaceKernelConfig } from "./surface-rows";

export async function runSurfaceBlockAgreement(
  device: GPUDevice,
  report: (row: SurfaceAgreementRow) => void,
): Promise<void> {
  const fixtures = [
    { preset: "menger", dimension: 3 },
    { preset: "jerusalem", dimension: 3 },
    { preset: "hyperMenger", dimension: 4 },
    { preset: "tesseract", dimension: 4 },
  ] as const;
  const [cos, sin] = [Math.cos(0.5), Math.sin(0.5)];
  for (const { preset, dimension } of fixtures) {
    const maps = presetTransforms(preset);
    const de = dimension === 3 ? buildSurfaceDE(maps) : buildSurfaceDE4(maps);
    const tree = blockTree(de);
    if (!tree) throw new Error(preset + " fixture has no box tree");

    const point = {
      rotor: [cos, 0, 0, sin, 0, 1, 0, 0, 0, 0, 1, 0, -sin, 0, 0, cos],
      w0: 0.05 * de.boundingRadius,
      sliceHalfW: 0,
    };
    const queries =
      "boundCenter" in de
        ? surfaceQueries(maps, de.boundingRadius)
        : affine4Queries(de, point, 0x912, true, (p) =>
            estimateBlockDistance(de, tree, surface4ComposedQuery(point, p).p),
          );
    const name = preset + " boxes";
    const sys: Pick<
      SurfaceSystemState,
      "name" | "queries" | "cpu" | "buffers"
    > = {
      name,
      queries,
      cpu: queries.map((p) =>
        estimateBlockDistance(
          de,
          tree,
          dimension === 3 ? p : surface4ComposedQuery(point, p).p,
        ),
      ),
    };
    const run = { itemCount: queries.length, cutoff: 0, footprint: 0 };
    const packed =
      "boundCenter" in de
        ? {
            params: packSurfaceGpuParams(de, run),
            maps: packSurfaceGpuMaps(de),
          }
        : {
            params: packSurface4GpuParams(de, point, run),
            maps: packSurfaceGpuMaps4(de),
          };
    const cfg: SurfaceKernelConfig = {
      core: dimension === 3 ? "affine" : "affine4",
      variant: "private",
      width: SURFACE_AFFINE_LADDER_WIDTH,
      stage2: false,
      wg: 64,
    };
    const code = surfaceDeKernelWgsl({
      mode: "eval",
      core: cfg.core,
      width: cfg.width,
      workgroupSize: cfg.wg,
      sharedFrontier: false,
      bnbStage2: false,
      blocks: true,
      slabExt: false,
    });
    const { pipeline, compileMs } = await buildSurfacePipeline(
      device,
      "auto",
      code,
      "evalQueries",
      name,
    );
    const blockData = packBlocks(tree);
    const blocks = await createSurfaceBuffer(
      device,
      name,
      blockData.byteLength,
      GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    );
    try {
      device.queue.writeBuffer(blocks, 0, blockData);
      await ensureSurfaceForwardEvalBuffers(
        device,
        pipeline.getBindGroupLayout(0),
        sys,
        packed.params,
        packed.maps,
        [{ binding: SURFACE_GPU_BLOCKS_BINDING, resource: { buffer: blocks } }],
      );
      const gpu = await runSurfaceEvalDispatch(device, pipeline, sys, cfg.wg);
      if (gpu.some((value) => !Number.isFinite(value))) {
        throw new Error(name + " returned a nonfinite distance");
      }
      const row = compareSurfaceAgreement({ ...sys, de }, cfg, gpu);
      report({ ...row, gating: true, compileMs });
    } finally {
      destroySurfaceForwardEvalBuffers(sys);
      blocks.destroy();
    }
  }
}

/**
 * The bind group layouts of a compute session's march, shade and frame-seed
 * kernels, from the gates that decide which bindings each one declares. The
 * binding numbers are the WGSL's: a binding exists here exactly when the
 * session's kernel text declares it.
 */

import { SURFACE_GPU_BLOCKS_BINDING } from "../distance/surface-de-gpu-layout";

/** What of a session plan decides which bindings the kernels declare. */
export interface SurfaceComputeLayoutGates {
  mesh: boolean;
  blocks?: boolean;
  balloon: boolean;
  lighting: boolean;
  optics: boolean;
  /** The optical transport runs in chunks (sphere-inversion glass). */
  chunkedTransport: boolean;
  /** The pending chain's replay log is compiled in. */
  transportLog: boolean;
}

const bufferEntry = (
  binding: number,
  type: GPUBufferBindingType,
): GPUBindGroupLayoutEntry => ({
  binding,
  visibility: GPUShaderStage.COMPUTE,
  buffer: { type },
});

const meshTextureLayoutEntry = (): GPUBindGroupLayoutEntry => ({
  binding: 11,
  visibility: GPUShaderStage.COMPUTE,
  texture: { sampleType: "unfilterable-float", viewDimension: "3d" },
});

const colorTextureEntry = (binding: number): GPUBindGroupLayoutEntry => ({
  binding,
  visibility: GPUShaderStage.COMPUTE,
  texture: { sampleType: "float" },
});

const filteringSamplerEntry = (binding: number): GPUBindGroupLayoutEntry => ({
  binding,
  visibility: GPUShaderStage.COMPUTE,
  sampler: { type: "filtering" },
});

function blockTreeLayoutEntries(
  gates: Pick<SurfaceComputeLayoutGates, "blocks">,
): GPUBindGroupLayoutEntry[] {
  return gates.blocks
    ? [bufferEntry(SURFACE_GPU_BLOCKS_BINDING, "uniform")]
    : [];
}

/** March (rays:"unproject") binds params/maps/active/states + the shade
 * uniform (invProjView + dither knobs only) + the status side-channel
 * at 5. */
export function surfaceComputeMarchLayoutEntries(
  gates: Pick<SurfaceComputeLayoutGates, "mesh" | "blocks">,
): GPUBindGroupLayoutEntry[] {
  return [
    bufferEntry(0, "uniform"),
    bufferEntry(1, "read-only-storage"),
    bufferEntry(2, "read-only-storage"),
    bufferEntry(3, "storage"),
    bufferEntry(4, "uniform"),
    bufferEntry(5, "storage"),
    ...blockTreeLayoutEntries(gates),
    ...(gates.mesh ? [meshTextureLayoutEntry()] : []),
  ];
}

export function surfaceComputeShadeLayoutEntries(
  gates: SurfaceComputeLayoutGates,
): GPUBindGroupLayoutEntry[] {
  return [
    bufferEntry(0, "uniform"),
    bufferEntry(1, "read-only-storage"),
    bufferEntry(2, "read-only-storage"),
    bufferEntry(3, "storage"),
    bufferEntry(4, "uniform"),
    bufferEntry(5, "read-only-storage"),
    bufferEntry(6, "storage"),
    colorTextureEntry(7),
    filteringSamplerEntry(8),
    bufferEntry(9, "storage"),
    ...(gates.lighting ? [colorTextureEntry(12)] : []),
    ...(gates.balloon ? [colorTextureEntry(10)] : []),
    ...blockTreeLayoutEntries(gates),
    ...(gates.optics
      ? [
          bufferEntry(13, "read-only-storage"),
          bufferEntry(14, "storage"),
          bufferEntry(15, "storage"),
          // The sphere-inversion continuation's own slot: binding 1 is
          // its table. The tenth storage buffer, within the adapter
          // ceiling requested for optics sessions.
          ...(gates.chunkedTransport ? [bufferEntry(16, "storage")] : []),
          // The pending chain's replay log: index words + the log
          // slots' regions, si-glass shade sessions with the log on.
          ...(gates.chunkedTransport && gates.transportLog
            ? [bufferEntry(19, "storage"), bufferEntry(20, "storage")]
            : []),
        ]
      : []),
    ...(gates.mesh ? [meshTextureLayoutEntry()] : []),
  ];
}

/** The frame seed writes color/layer/states on the device, so no frame
 * stages them through the queue (surfaceComputeSeedWgsl's doc). Its
 * bindings reuse the shade kernel's numbers; the lit variant adds the
 * backdrop image and the sampler that reads it. */
export function surfaceComputeSeedLayoutEntries(
  gates: Pick<SurfaceComputeLayoutGates, "lighting" | "optics">,
): GPUBindGroupLayoutEntry[] {
  return [
    bufferEntry(0, "uniform"),
    bufferEntry(3, "storage"),
    bufferEntry(4, "uniform"),
    bufferEntry(6, "storage"),
    bufferEntry(9, "storage"),
    ...(gates.optics ? [bufferEntry(14, "storage")] : []),
    ...(gates.lighting
      ? [filteringSamplerEntry(8), colorTextureEntry(12)]
      : []),
  ];
}

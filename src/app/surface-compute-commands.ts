/**
 * The command encoders of a frame: what each submission records. No state and
 * no submission here; the caller submits, and owns what that costs.
 */

import { FINITE_TRANSPORT_RUNNING_OFFSET } from "../fractal/finite-transport-work";
import { SURFACE_COMPUTE_WORKGROUP_SIZE } from "./surface-compute-batches";
import type { SurfaceComputeTimestampInstrument } from "./surface-compute-timing";

/** Seed one tile of the frame's buffers on the device. */
export function surfaceComputeSeedCommands(
  device: GPUDevice,
  pipeline: GPUComputePipeline,
  bindGroup: GPUBindGroup,
  tile: { groupsX: number; groupsY: number },
): GPUCommandEncoder {
  const encoder = device.createCommandEncoder();
  const pass = encoder.beginComputePass();
  pass.setPipeline(pipeline);
  pass.setBindGroup(0, bindGroup);
  pass.dispatchWorkgroups(tile.groupsX, tile.groupsY);
  pass.end();
  return encoder;
}

/** A device-local copy appended to a dispatch's own submission — the march
 * slice's `count` statuses, staged at the slice's own offset in the sweep's
 * readback. Riding the dispatch costs no extra submission and no extra fence;
 * it lands in the measured pass time, which is the honest place for it (a
 * `count`-word copy against a `count`×`stepsThisPass` DE march). */
export interface SurfaceComputeCopyAfter {
  src: GPUBuffer;
  dst: GPUBuffer;
  dstOffset: number;
  /** Finite-only continuation counter, copied beside the statuses. */
  running?: { src: GPUBuffer; dst: GPUBuffer };
}

/** One compute pass over `count` items, stamped at `timestamps`' slot pair
 * when given, with its copies behind it. */
export function surfaceComputeDispatchCommands(
  device: GPUDevice,
  pipeline: GPUComputePipeline,
  bindGroup: GPUBindGroup,
  count: number,
  timestamps: { querySet: GPUQuerySet; slot: number } | null,
  copyAfter?: SurfaceComputeCopyAfter,
): GPUCommandEncoder {
  const encoder = device.createCommandEncoder();
  const pass = encoder.beginComputePass(
    timestamps
      ? {
          timestampWrites: {
            querySet: timestamps.querySet,
            beginningOfPassWriteIndex: timestamps.slot,
            endOfPassWriteIndex: timestamps.slot + 1,
          },
        }
      : undefined,
  );
  pass.setPipeline(pipeline);
  pass.setBindGroup(0, bindGroup);
  pass.dispatchWorkgroups(Math.ceil(count / SURFACE_COMPUTE_WORKGROUP_SIZE));
  pass.end();
  if (copyAfter) {
    encoder.copyBufferToBuffer(
      copyAfter.src,
      0,
      copyAfter.dst,
      copyAfter.dstOffset,
      count * 4,
    );
    if (copyAfter.running)
      encoder.copyBufferToBuffer(
        copyAfter.running.src,
        FINITE_TRANSPORT_RUNNING_OFFSET,
        copyAfter.running.dst,
        0,
        4,
      );
  }
  return encoder;
}

/** Resolve `pairs` begin/end pairs from query slot `from` into the read
 * staging. */
export function surfaceComputeResolveCommands(
  device: GPUDevice,
  timestamps: SurfaceComputeTimestampInstrument,
  from: number,
  pairs: number,
): GPUCommandEncoder {
  const encoder = device.createCommandEncoder();
  encoder.resolveQuerySet(
    timestamps.querySet,
    from,
    pairs * 2,
    timestamps.resolveBuf,
    0,
  );
  encoder.copyBufferToBuffer(
    timestamps.resolveBuf,
    0,
    timestamps.readBuf,
    0,
    pairs * 2 * 8,
  );
  return encoder;
}

/** Copy buffers, each `[source, sourceOffset, destination, bytes]` to the
 * destination's start, in one submission. */
export function surfaceComputeCopyCommands(
  device: GPUDevice,
  copies: readonly (readonly [GPUBuffer, number, GPUBuffer, number])[],
): GPUCommandEncoder {
  const encoder = device.createCommandEncoder();
  for (const [source, offset, destination, bytes] of copies) {
    encoder.copyBufferToBuffer(source, offset, destination, 0, bytes);
  }
  return encoder;
}

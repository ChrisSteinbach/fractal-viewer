/**
 * Bytes back from the device. Every read submits its copy and then maps, so
 * the map queues behind everything already submitted. A read says nothing
 * about whether its frame is still wanted: the caller checks after it.
 */

import { gpuDone } from "../browser/gpu-wait";
import {
  surfaceComputeCopyCommands,
  surfaceComputeResolveCommands,
} from "./surface-compute-commands";
import {
  surfaceComputePassDurationsMs,
  type SurfaceComputeTimestampInstrument,
} from "./surface-compute-timing";

export class SurfaceComputeReadback {
  constructor(
    private readonly device: GPUDevice,
    /** Color is vec4f radiance rather than RGBA8. */
    private readonly lighting: boolean,
  ) {}

  /** Copy the immutable reference and its layer sidecar in one submission,
   * then map both staging buffers together. Their row/ray order is identical
   * by construction, so callers always receive an aligned pair. */
  async frame(
    color: GPUBuffer,
    stagingColor: GPUBuffer,
    layer: GPUBuffer,
    stagingLayer: GPUBuffer,
    bytes: number,
    colorBytes = bytes,
    /** The first ray read: a joint frame's sample arena offset. */
    fromRay = 0,
  ): Promise<[ArrayBuffer, ArrayBuffer]> {
    const encoder = surfaceComputeCopyCommands(this.device, [
      [color, fromRay * (this.lighting ? 16 : 4), stagingColor, colorBytes],
      [layer, fromRay * 4, stagingLayer, bytes],
    ]);
    this.device.queue.submit([encoder.finish()]);
    return Promise.all([
      this.staging(stagingColor, colorBytes),
      this.staging(stagingLayer, bytes),
    ]);
  }

  /** Map, copy out and unmap a staging buffer whose bytes are ALREADY on
   * the queue — the march statuses arrive that way, one copy per slice
   * riding the slice's own submission, and the resolved timestamp pairs
   * the same way, one resolve+copy per group riding
   * {@link passDurations}'s own submission — so the caller pays
   * one `mapAsync` round trip rather than one per piece. `mapAsync` queues
   * behind everything already submitted, which is the same ordering
   * guarantee {@link frame} leans on. */
  async staging(
    staging: GPUBuffer,
    bytes: number,
    offset = 0,
  ): Promise<ArrayBuffer> {
    await gpuDone(
      this.device.queue,
      staging.mapAsync(GPUMapMode.READ, offset, bytes),
    );
    // Copy out BEFORE unmap(): unmap() detaches the range getMappedRange()
    // views, and a throw between map and unmap would leave the buffer
    // wedged mapped for every later mapAsync.
    try {
      return staging.getMappedRange(offset, bytes).slice(0);
    } finally {
      staging.unmap();
    }
  }

  /** Resolve one fence group's recorded begin/end pairs — `pairs` passes
   * starting at query slot `tsFrom` — and read them off the MAP_READ
   * staging. The resolve+copy is its OWN submission, submitted here AFTER
   * the group's fence has resolved: MEASURED on Chrome/Dawn (see
   * `surface-compute-submissions.ts`), a resolve riding the pass's own
   * submission zeroes every later pass's readings, while this shape reads
   * every pair. The `mapAsync` is requested right after the resolve
   * submission, so the group pays the fence it already waited on plus one
   * tiny submission; on a polled backend both deliver on the next poll —
   * which is what {@link SURFACE_COMPUTE_TS_FENCE_COST_MS} gates. Returns the
   * passes' device durations in ms, in submission order. */
  async passDurations(
    timestamps: SurfaceComputeTimestampInstrument,
    tsFrom: number,
    pairs: number,
  ): Promise<number[]> {
    if (pairs <= 0) return [];
    const bytes = pairs * 2 * 8;
    const encoder = surfaceComputeResolveCommands(
      this.device,
      timestamps,
      tsFrom,
      pairs,
    );
    this.device.queue.submit([encoder.finish()]);
    const raw = new BigUint64Array(
      await this.staging(timestamps.readBuf, bytes),
    );
    return surfaceComputePassDurationsMs(raw, pairs);
  }

  /** Read a buffer that has no staging of its own, through one made for this
   * read and destroyed after it, however it ends. */
  async once(
    source: GPUBuffer,
    bytes: number,
    label: string,
  ): Promise<ArrayBuffer> {
    const staging = this.device.createBuffer({
      label,
      size: bytes,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });
    try {
      const encoder = surfaceComputeCopyCommands(this.device, [
        [source, 0, staging, bytes],
      ]);
      this.device.queue.submit([encoder.finish()]);
      return await this.staging(staging, bytes);
    } finally {
      staging.destroy();
    }
  }
}

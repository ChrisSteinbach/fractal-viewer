/**
 * One finished-frame adaptive density-estimate gather on the GPU, and the
 * buffers it allocates on first use: the occupancy prepass, the measured row
 * bands, their supersession check and the readback. It counts no operations
 * and destroys nothing — `GpuFlameBackend.adaptiveDisplay` serializes the
 * passes and counts each one, and the device reclaims these buffers.
 */
import { gpuDone } from "../browser/gpu-wait";
import {
  ADAPTIVE_PARAMS_BAND_OFFSET_BYTES,
  ADAPTIVE_PARAMS_BYTES,
  ADAPTIVE_SCAN_WORKGROUP_SIZE,
  ADAPTIVE_WORKGROUP_SIZE,
  packGpuAdaptive,
} from "./flame-gpu-adaptive";
import type { PackedGpuAdaptive } from "./flame-gpu-adaptive";
import type { DensityEstimatorParams } from "./flame-adaptive";
import type { FlameHistogram } from "./flame-histogram";
import { FlameGpuAdaptiveAbortError } from "./flame-accum-backend";
import { ceilDiv } from "./flame-gpu-resources";
import type { AdaptiveStage } from "./flame-gpu-resources";
import type { DisplayConverter } from "./flame-gpu-program";

/** Target wall time per adaptive-gather band — the retargeting aim for the
 * band after the pilot, so progress reports and supersession checks (one GPU
 * fence + one callback per band) stay a small fraction of each band's work
 * without flooding the session's schedule. */
const ADAPTIVE_BAND_TARGET_MS = 100;

/** Rows in the FIRST gather band, before any measured band exists — the
 * strip planner's pilot: deliberately small, and retargeted from its own
 * measurement. */
const ADAPTIVE_BAND_PILOT_ROWS = 16;

/** Bounds on the retargeted band size: never so small that fence/callback
 * overhead dominates, never so large that a pass is slow to abort. */
const ADAPTIVE_BAND_MIN_ROWS = 4;
const ADAPTIVE_BAND_MAX_ROWS = 512;

/** The lazily allocated resources of {@link FlameGpuAdaptivePass}: the
 * per-call upload buffers, the occupancy tables, the phase-specific staging
 * buffer, plus the bind group that references them and the sizes needed to
 * grow the two class-dependent buffers in place. */
interface AdaptiveResources {
  params: GPUBuffer;
  classOf: GPUBuffer;
  classTable: GPUBuffer;
  kernels: GPUBuffer;
  occBits: GPUBuffer;
  tileOcc: GPUBuffer;
  /** Dedicated to this pass, NOT the progressive display's staging buffer:
   * the two can legitimately overlap (an estimator pass still winding down
   * when a budget raise resumes accumulation), and a second `mapAsync` on
   * the same buffer rejects — which the session would read as a device
   * failure. The WRITE target reuses `displayBuffer`, which is safe: no
   * progressive tick can be submitted while an adaptive pass will still
   * read back (see `GpuFlameBackend.adaptiveDisplay`). */
  staging: GPUBuffer;
  bindGroup: GPUBindGroup;
  classTableBytes: number;
  kernelsBytes: number;
}

/** What a pass reads and writes that the backend also holds. */
export interface AdaptivePassInit extends AdaptiveStage {
  device: GPUDevice;
  /** The resident accumulation histogram, the gather's source. */
  histBuffer: GPUBuffer;
  /** The display-resolution write target, the progressive downsample's own. */
  displayBuffer: GPUBuffer;
  displayWidth: number;
  displayHeight: number;
  displayBytes: number;
  convertDisplay: DisplayConverter;
}

export class FlameGpuAdaptivePass {
  /** Lazily created adaptive buffers/bind group — see
   * {@link ensureResources}. */
  private resources: AdaptiveResources | null = null;

  constructor(private readonly init: AdaptivePassInit) {}

  /** See {@link FlameAccumBackend.adaptiveDisplay} for `onBand`. The caller
   * serializes: no two runs of one pass may overlap. */
  async run(
    hist: FlameHistogram,
    params: DensityEstimatorParams,
    out: FlameHistogram,
    onBand?: (done: number, total: number) => boolean,
  ): Promise<FlameHistogram> {
    const {
      device,
      displayBuffer,
      displayWidth,
      displayHeight,
      displayBytes,
      convertDisplay,
      adaptiveMarkTilesPipeline,
      adaptiveScanTilesXPipeline,
      adaptiveScanTilesYPipeline,
      adaptiveGatherPipeline,
    } = this.init;
    const packed = packGpuAdaptive(hist, displayWidth, displayHeight, params);
    const resources = this.ensureResources(packed);
    const queue = device.queue;
    queue.writeBuffer(resources.params, 0, packed.params);
    queue.writeBuffer(resources.classOf, 0, packed.classOf);
    queue.writeBuffer(resources.occBits, 0, packed.occBits);
    queue.writeBuffer(resources.classTable, 0, packed.classTable);
    queue.writeBuffer(resources.kernels, 0, packed.kernels);

    // Occupancy prepass: mark tiles from the bitmap, then the two serial
    // scans into the SAT — three dispatches in ONE pass, issued in order,
    // so each sees the previous one's writes (the display downsample's
    // X/Y pair relies on the same guarantee).
    const occupancy = device.createCommandEncoder({
      label: "flame-gpu adaptive occupancy",
    });
    const occupancyPass = occupancy.beginComputePass({
      label: "flame-gpu adaptive occupancy pass",
    });
    occupancyPass.setBindGroup(0, resources.bindGroup);
    occupancyPass.setPipeline(adaptiveMarkTilesPipeline);
    occupancyPass.dispatchWorkgroups(
      ceilDiv(packed.tilesX, ADAPTIVE_WORKGROUP_SIZE),
      ceilDiv(packed.tilesY, ADAPTIVE_WORKGROUP_SIZE),
    );
    occupancyPass.setPipeline(adaptiveScanTilesXPipeline);
    occupancyPass.dispatchWorkgroups(
      ceilDiv(packed.tilesY, ADAPTIVE_SCAN_WORKGROUP_SIZE),
    );
    occupancyPass.setPipeline(adaptiveScanTilesYPipeline);
    occupancyPass.dispatchWorkgroups(
      ceilDiv(packed.tilesX, ADAPTIVE_SCAN_WORKGROUP_SIZE),
    );
    occupancyPass.end();
    queue.submit([occupancy.finish()]);
    await gpuDone(queue, queue.onSubmittedWorkDone());

    // The banded gather: one compute pass per band, with the band's row
    // range rewritten into the params uniform and the work charged from
    // the packer's per-cell units. A band ends with an
    // `onSubmittedWorkDone` fence so `onBand` can run against completed
    // work and a supersession can be caught before the next band is
    // submitted.
    const outWidth = displayWidth;
    const outHeight = displayHeight;
    const bandParams = new Uint32Array(2);
    let rowStart = 0;
    let bandRows = Math.min(outHeight, ADAPTIVE_BAND_PILOT_ROWS);
    let done = 0;
    while (rowStart < outHeight) {
      const rows = Math.min(bandRows, outHeight - rowStart);
      bandParams[0] = rowStart;
      bandParams[1] = rows;
      queue.writeBuffer(
        resources.params,
        ADAPTIVE_PARAMS_BAND_OFFSET_BYTES,
        bandParams,
      );
      const bandStart = performance.now();
      const encoder = device.createCommandEncoder({
        label: "flame-gpu adaptive gather",
      });
      const pass = encoder.beginComputePass({
        label: "flame-gpu adaptive gather pass",
      });
      pass.setBindGroup(0, resources.bindGroup);
      pass.setPipeline(adaptiveGatherPipeline);
      pass.dispatchWorkgroups(
        ceilDiv(outWidth, ADAPTIVE_WORKGROUP_SIZE),
        ceilDiv(rows, ADAPTIVE_WORKGROUP_SIZE),
      );
      pass.end();
      queue.submit([encoder.finish()]);
      await gpuDone(queue, queue.onSubmittedWorkDone());
      const elapsed = performance.now() - bandStart;

      let bandWork = 0;
      const bandStartCell = rowStart * outWidth;
      const bandEndCell = bandStartCell + rows * outWidth;
      for (let i = bandStartCell; i < bandEndCell; i++) {
        bandWork += packed.cellWork[i];
      }
      done += bandWork;
      if (onBand !== undefined && !onBand(done, packed.totalWork)) {
        throw new FlameGpuAdaptiveAbortError(
          "Flame GPU: adaptive display superseded",
        );
      }
      if (elapsed > 0) {
        const scaled = Math.round((rows * ADAPTIVE_BAND_TARGET_MS) / elapsed);
        bandRows = Math.max(
          ADAPTIVE_BAND_MIN_ROWS,
          Math.min(ADAPTIVE_BAND_MAX_ROWS, scaled),
        );
      }
      rowStart += rows;
    }

    // Read back only the display-resolution histogram, through this
    // pass's own staging buffer (see AdaptiveResources.staging).
    const readback = device.createCommandEncoder({
      label: "flame-gpu adaptive readback",
    });
    readback.copyBufferToBuffer(
      displayBuffer,
      0,
      resources.staging,
      0,
      displayBytes,
    );
    queue.submit([readback.finish()]);
    await gpuDone(queue, resources.staging.mapAsync(GPUMapMode.READ));
    // Convert BEFORE unmap() — same reason as snapshot()'s own readback.
    try {
      const data = new Float32Array(resources.staging.getMappedRange());
      convertDisplay(data, displayWidth, displayHeight, out);
    } finally {
      resources.staging.unmap();
    }
    return out;
  }

  /**
   * Allocate (once) or grow the adaptive pass's buffers. Dimensions are
   * fixed for the backend's lifetime, so classOf/occBits/tileOcc/params are
   * created once; only the class table and kernel table depend on the live
   * estimator params and can grow when a later pass has more classes or
   * wider kernels. Grown buffers are replaced, not explicitly destroyed —
   * the device reclaims them at teardown, and the backend serializes
   * passes, so no in-flight pass can still reference one.
   */
  private ensureResources(packed: PackedGpuAdaptive): AdaptiveResources {
    const existing = this.resources;
    const params =
      existing?.params ??
      this.init.device.createBuffer({
        label: "flame-gpu adaptive params",
        size: ADAPTIVE_PARAMS_BYTES,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      });
    const classOf =
      existing?.classOf ??
      this.init.device.createBuffer({
        label: "flame-gpu adaptive class map",
        size: packed.classOf.byteLength,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
    const occBits =
      existing?.occBits ??
      this.init.device.createBuffer({
        label: "flame-gpu adaptive occupancy bitmap",
        size: packed.occBits.byteLength,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
    const tileOcc =
      existing?.tileOcc ??
      this.init.device.createBuffer({
        label: "flame-gpu adaptive tile SAT",
        size: (packed.tilesX + 1) * (packed.tilesY + 1) * 4,
        usage: GPUBufferUsage.STORAGE,
      });
    const staging =
      existing?.staging ??
      this.init.device.createBuffer({
        label: "flame-gpu adaptive display staging",
        size: this.init.displayBytes,
        usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
      });
    let classTable = existing?.classTable;
    let classTableBytes = existing?.classTableBytes ?? 0;
    if (!classTable || classTableBytes < packed.classTable.byteLength) {
      classTable = this.init.device.createBuffer({
        label: "flame-gpu adaptive class table",
        size: packed.classTable.byteLength,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
      classTableBytes = packed.classTable.byteLength;
    }
    let kernels = existing?.kernels;
    let kernelsBytes = existing?.kernelsBytes ?? 0;
    if (!kernels || kernelsBytes < packed.kernels.byteLength) {
      kernels = this.init.device.createBuffer({
        label: "flame-gpu adaptive kernels",
        size: packed.kernels.byteLength,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
      kernelsBytes = packed.kernels.byteLength;
    }
    const bindGroup = this.init.device.createBindGroup({
      label: "flame-gpu adaptive bind group",
      layout: this.init.adaptiveBindGroupLayout,
      entries: [
        { binding: 0, resource: { buffer: params } },
        { binding: 1, resource: { buffer: this.init.histBuffer } },
        { binding: 2, resource: { buffer: classOf } },
        { binding: 3, resource: { buffer: classTable } },
        { binding: 4, resource: { buffer: kernels } },
        { binding: 5, resource: { buffer: occBits } },
        { binding: 6, resource: { buffer: tileOcc } },
        { binding: 7, resource: { buffer: this.init.displayBuffer } },
      ],
    });
    const resources: AdaptiveResources = {
      params,
      classOf,
      classTable,
      kernels,
      occBits,
      tileOcc,
      staging,
      bindGroup,
      classTableBytes,
      kernelsBytes,
    };
    this.resources = resources;
    return resources;
  }
}

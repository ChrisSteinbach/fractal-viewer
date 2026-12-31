/**
 * The per-frame GPU resources of a compute session: the buffers a frame of one
 * raster uses, how many samples their arenas hold, and their bind groups.
 * What to allocate is {@link surfaceComputeFrameLayout}'s; this module owns
 * the handles.
 */

import {
  surfaceComputeAllocationFailure,
  type SurfaceComputeFrameBufferName,
  type SurfaceComputeFrameGates,
  surfaceComputeFrameLayout,
  SurfaceComputeFrameSizeError,
  surfaceComputeFrameSizeRefusal,
} from "./surface-compute-raster";

export interface SurfaceComputeSampleBindGroups {
  marchBindGroup: GPUBindGroup;
  shadeBindGroup: GPUBindGroup;
  /** The frame seed's bind group: rebuilt with the shade one, since both
   * bind the lighting background texture. */
  seedBindGroup: GPUBindGroup;
}

export interface SurfaceComputeFrameBindGroups extends SurfaceComputeSampleBindGroups {
  /** A joint frame's per-sample groups (index = sample); empty for one
   * sample slot, whose groups are the frame's own. */
  sampleGroups: SurfaceComputeSampleBindGroups[];
  /** A joint frame's transport group over the WHOLE arenas. */
  jointShadeBindGroup?: GPUBindGroup;
}

export type SurfaceComputeFrameBufferSet = Omit<
  SurfaceComputeFrameBuffers,
  keyof SurfaceComputeFrameBindGroups
>;

export interface SurfaceComputeFrameBuffers extends SurfaceComputeFrameBindGroups {
  rays: number;
  /** Supersamples the per-ray arenas hold (the joint pool's; 1 = one). */
  sampleSlots: number;
  /** Rays per sample in the arenas: `rays` for one slot, else rounded up
   * to the joint stride alignment. */
  sampleStride: number;
  states: GPUBuffer;
  active: GPUBuffer;
  color: GPUBuffer;
  /** Packed RGBA8 presentation sidecar: coverage/fog/beta/signed-CoC. */
  layer: GPUBuffer;
  /** The march status side-channel: one `u32` per ACTIVE-LIST SLOT,
   * written by every march dispatch and read back once per sweep. */
  status: GPUBuffer;
  stagingStatus: GPUBuffer;
  stagingColor: GPUBuffer;
  stagingLayer: GPUBuffer;
  /** The optical transport's per-ray records (two vec4f each) — present
   * only when the session's optics gate is live; the seed zeroes them per
   * frame and the transport lane reads the status side-channel beside it,
   * never these 32 B/ray records. */
  transportState?: GPUBuffer;
  /** The transport's status side-channel: one `u32` per RAY, written at
   * every transport pass exit (SKIPPED for classic slots). */
  transportStatus?: GPUBuffer;
  stagingTransportStatus?: GPUBuffer;
  /** One reusable finite continuation batch, never a full-image stack. */
  transportWork?: GPUBuffer;
  stagingTransportRunning?: GPUBuffer;
  /** The pending chain's replay log (transportLogOn gate only): binding 19
   * is one index word per pool slot (host-written between dispatches),
   * binding 20 the log slots' two regions each (kernel-written only). */
  transportLogIndex?: GPUBuffer;
  transportLogData?: GPUBuffer;
}

/**
 * A session's one set of per-frame buffers and the bind groups over them.
 * Replaced whole when a larger raster or more sample slots are asked for,
 * released exactly once.
 */
export class SurfaceComputeFrameResources {
  private frame: SurfaceComputeFrameBuffers | null = null;

  constructor(
    private readonly device: GPUDevice,
    private readonly gates: SurfaceComputeFrameGates,
    /** Every bind group over a set of buffers, as the session stands now. */
    private readonly bind: (
      set: SurfaceComputeFrameBufferSet,
    ) => SurfaceComputeFrameBindGroups,
  ) {}

  /** The buffers held now, or null. */
  get current(): SurfaceComputeFrameBuffers | null {
    return this.frame;
  }

  /** The held buffers, if they already take `rays` at `sampleSlots`. */
  private holding(
    rays: number,
    sampleSlots: number,
  ): SurfaceComputeFrameBuffers | null {
    return this.frame &&
      this.frame.rays >= rays &&
      this.frame.sampleSlots >= sampleSlots
      ? this.frame
      : null;
  }

  /**
   * {@link ensure} with the device's own verdict attached. A
   * frame's eight per-ray buffers are the only allocation that scales with
   * the caller's raster, and WebGPU reports both ways it can fail WITHOUT
   * throwing: an over-limit size is a validation error returning an
   * invalid buffer, an exhausted allocator an out-of-memory one. Either
   * way the first REJECTION comes from a staging `mapAsync` several
   * awaits later ("Invalid buffer" — the field report), so the size that
   * caused it is checked up front and the scopes convert what is left
   * into an error that names it.
   *
   * Only the allocating call pays for this: a reused frame (every frame
   * at a steady raster) returns before the scopes are pushed, so the
   * `popErrorScope` round-trip never lands in the per-frame path.
   */
  async allocate(
    rays: number,
    sampleSlots = 1,
  ): Promise<SurfaceComputeFrameBuffers> {
    const held = this.holding(rays, sampleSlots);
    if (held) return held;
    const refusal = surfaceComputeFrameSizeRefusal(rays, this.device.limits);
    if (refusal !== null) throw new SurfaceComputeFrameSizeError(refusal);
    this.device.pushErrorScope("validation");
    this.device.pushErrorScope("out-of-memory");
    let buffers: SurfaceComputeFrameBuffers | undefined;
    let error: GPUError | null;
    try {
      buffers = this.ensure(rays, sampleSlots);
    } finally {
      // Pop in stack order before yielding to any other work on the device.
      const [oom, validation] = await Promise.all([
        this.device.popErrorScope(),
        this.device.popErrorScope(),
      ]).catch((cause: unknown) => {
        // A failed ensure already disposed of its buffers and throws its cause.
        if (!buffers) return [null, null];
        this.release();
        throw cause;
      });
      error = oom ?? validation;
    }
    if (error) {
      // The buffers behind an error scope are invalid but still cached,
      // and a later (smaller) frame would happily reuse them — drop them
      // so the next raster allocates fresh.
      this.release();
      throw new SurfaceComputeFrameSizeError(
        surfaceComputeAllocationFailure(
          rays,
          this.gates.lighting,
          error.message,
        ),
      );
    }
    return buffers;
  }

  /** The buffers for `rays` at `sampleSlots`, made if the held ones are too
   * small. No error scope: {@link allocate} is the checked path. */
  ensure(rays: number, sampleSlots = 1): SurfaceComputeFrameBuffers {
    const held = this.holding(rays, sampleSlots);
    if (held) return held;
    this.release();
    const layout = surfaceComputeFrameLayout(rays, sampleSlots, this.gates);
    const buffers: Partial<Record<SurfaceComputeFrameBufferName, GPUBuffer>> =
      {};
    try {
      for (const [name, spec] of layout.buffers) {
        buffers[name] = this.device.createBuffer(spec);
      }
      const set: SurfaceComputeFrameBufferSet = {
        rays,
        sampleSlots,
        sampleStride: layout.sampleStride,
        ...(buffers as Pick<
          SurfaceComputeFrameBufferSet,
          SurfaceComputeFrameBufferName
        >),
      };
      this.frame = { ...set, ...this.bind(set) };
    } catch (error) {
      // Nothing holds a half-made set yet, so this is its only disposal.
      for (const buffer of Object.values(buffers)) buffer.destroy();
      throw error;
    }
    return this.frame;
  }

  release(): void {
    if (!this.frame) return;
    for (const b of [
      this.frame.states,
      this.frame.active,
      this.frame.color,
      this.frame.layer,
      this.frame.status,
      this.frame.stagingStatus,
      this.frame.stagingColor,
      this.frame.stagingLayer,
      this.frame.transportState,
      this.frame.transportStatus,
      this.frame.stagingTransportStatus,
      this.frame.transportWork,
      this.frame.stagingTransportRunning,
      this.frame.transportLogIndex,
      this.frame.transportLogData,
    ]) {
      b?.destroy();
    }
    this.frame = null;
  }

  /** Make the held set's bind groups again, over the same buffers, after
   * something they bind was replaced. In place: a frame already holding the
   * object reads the new groups. */
  rebind(): void {
    if (this.frame) Object.assign(this.frame, this.bind(this.frame));
  }
}

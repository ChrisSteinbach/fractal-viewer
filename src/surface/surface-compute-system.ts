/**
 * THE LIVE SYSTEM of a compute session: the target it traces, the per-system
 * storage buffers sized to its map count, and what else follows the target.
 * {@link SurfaceComputeSystem.install} is the one in-place replacement; the
 * caller has admitted the plan and cancelled the frames first.
 */

import { latticePresentationPolicyOf } from "../shape/lattice-march";
import { writeSurfaceGpuRootHidden } from "../distance/surface-de-gpu-maps";
import type { SurfaceOpacityState } from "../look/surface-opacity";
import { isResolvedLatticeTiling, resolveTiling } from "../shape/tiling";
import {
  surfaceComputeMapsKey,
  surfaceComputeOpacityStates,
  type SurfaceComputeSessionPlan,
  surfaceComputeSessionShape,
  type SurfaceComputeSessionShape,
  type SurfaceComputeSessionSystem,
} from "./surface-compute-plan";
import {
  isDescentTarget,
  type SurfaceComputeAnyTarget,
} from "./surface-compute-target";

/** The per-system storage buffers of a session. */
export interface SurfaceComputeSystemBuffers {
  mapsBuf: GPUBuffer;
  shadeMapsBuf: GPUBuffer;
  /** The frozen `opticsMaps` lane buffer; null when no slot resolves
   * optics. */
  opticsMapsBuf: GPUBuffer | null;
  blockTreeBuf?: GPUBuffer | null;
}

const storageBuffer = (device: GPUDevice, size: number): GPUBuffer =>
  device.createBuffer({
    size,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });

/** Create and fill a new session's per-system buffers. */
export function createSurfaceComputeSystemBuffers(
  device: GPUDevice,
  plan: Pick<
    SurfaceComputeSessionPlan,
    "mapsData" | "shadeMapsData" | "opticsMapsData" | "blockTreeData"
  >,
): SurfaceComputeSystemBuffers {
  const filled = (data: Float32Array<ArrayBuffer>): GPUBuffer => {
    const buffer = storageBuffer(device, data.byteLength);
    device.queue.writeBuffer(buffer, 0, data);
    return buffer;
  };
  const blockTreeBuf = plan.blockTreeData
    ? device.createBuffer({
        size: plan.blockTreeData.byteLength,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      })
    : null;
  if (blockTreeBuf && plan.blockTreeData) {
    device.queue.writeBuffer(blockTreeBuf, 0, plan.blockTreeData);
  }
  return {
    blockTreeBuf,
    mapsBuf: filled(plan.mapsData),
    shadeMapsBuf: filled(plan.shadeMapsData),
    opticsMapsBuf: plan.opticsMapsData ? filled(plan.opticsMapsData) : null,
  };
}

/** The last {@link SurfaceComputeSystem.revision} handed out. One counter for
 * the whole page, so no session ever repeats a revision an earlier session
 * used. */
let lastSurfaceComputeTargetRevision = 0;

export class SurfaceComputeSystem {
  /** The system's target — replaced in place only by {@link install}, whose
   * admission keeps every pipeline and buffer of the session valid for it. */
  target: SurfaceComputeAnyTarget;
  /** Which geometry is traced: fresh for every session, bumped by each
   * in-place change to the target. */
  revision = ++lastSurfaceComputeTargetRevision;
  /** Sized to the live system's map count, as are the two below. */
  mapsBuf: GPUBuffer;
  shadeMapsBuf: GPUBuffer;
  /** Its presence is frozen at create; a swap may size it anew. */
  opticsMapsBuf: GPUBuffer | null;
  /** Fixed-size per-system uniform, present for the box kernel pair. */
  readonly blockTreeBuf: GPUBuffer | null;
  /** What {@link mapsBuf} was filled with, for the opacity states to flip
   * their flags in. Null draws every faded map solid. */
  mapsData: Float32Array<ArrayBuffer> | null;
  /** Follows the target. A Timeline leg that only changes the light repeats
   * it at every step, so real light keeps its copy of the shape. */
  mapsKey: string;
  /** Follows the target, like the maps. */
  realLightSource: SurfaceComputeSessionPlan["realLightSource"] | null;
  /** The frames whose mean draws the target's faded maps
   * (`surface-opacity.ts`): one state when nothing is faded. A frame with a
   * wall budget is a drag's preview and takes the shorter list. */
  opacityStates: ReturnType<typeof surfaceComputeOpacityStates>;
  /** The live system's shape: the create's, then each installed plan's, whose
   * map buffers may be sized anew. Null on a session built without a plan,
   * which refuses every swap. */
  shape: SurfaceComputeSessionShape | null;

  constructor(
    private readonly device: GPUDevice,
    init: SurfaceComputeSystemBuffers & {
      target: SurfaceComputeAnyTarget;
      shape?: SurfaceComputeSessionShape | null;
      mapsData?: Float32Array<ArrayBuffer>;
      mapsKey?: string;
      realLightSource?: SurfaceComputeSessionPlan["realLightSource"];
    },
  ) {
    this.target = init.target;
    this.shape = init.shape ?? null;
    this.mapsBuf = init.mapsBuf;
    this.shadeMapsBuf = init.shadeMapsBuf;
    this.opticsMapsBuf = init.opticsMapsBuf;
    this.blockTreeBuf = init.blockTreeBuf ?? null;
    this.mapsData = init.mapsData ?? null;
    this.mapsKey = init.mapsKey ?? "";
    this.realLightSource = init.realLightSource ?? null;
    this.opacityStates = surfaceComputeOpacityStates(
      init.target,
      this.mapsData,
    );
  }

  /** Retarget at an admitted plan of `system`. `rebind` runs when a buffer
   * was replaced, before any new content is written. */
  install(
    system: SurfaceComputeSessionSystem,
    plan: SurfaceComputeSessionPlan,
    rebind: () => void,
  ): void {
    this.resize(plan, rebind);
    const queue = this.device.queue;
    queue.writeBuffer(this.mapsBuf, 0, plan.mapsData);
    queue.writeBuffer(this.shadeMapsBuf, 0, plan.shadeMapsData);
    if (this.opticsMapsBuf !== null && plan.opticsMapsData !== null) {
      queue.writeBuffer(this.opticsMapsBuf, 0, plan.opticsMapsData);
    }
    if (this.blockTreeBuf && plan.blockTreeData) {
      queue.writeBuffer(this.blockTreeBuf, 0, plan.blockTreeData);
    }
    this.target = system.target;
    this.mapsData = plan.mapsData;
    this.mapsKey = surfaceComputeMapsKey(plan);
    this.realLightSource = plan.realLightSource;
    this.opacityStates = surfaceComputeOpacityStates(
      system.target,
      plan.mapsData,
    );
    this.revision = ++lastSurfaceComputeTargetRevision;
  }

  /**
   * Reallocate each per-system storage buffer `plan` sizes differently from
   * the live one, at EXACTLY the plan's size, as create() sizes them: the
   * opticsMaps kernels find their jitter table at the buffer's
   * `arrayLength`, so a buffer larger than its data would be misread. The
   * replaced buffers are destroyed (WebGPU keeps one alive for work already
   * submitted), and `rebind` rebuilds every bind group over them.
   */
  private resize(plan: SurfaceComputeSessionPlan, rebind: () => void): void {
    const shape = surfaceComputeSessionShape(plan);
    const live = this.shape;
    this.shape = shape;
    if (live === null) return;
    const storage = (size: number): GPUBuffer =>
      storageBuffer(this.device, size);
    let rebound = false;
    if (shape.mapsBytes !== live.mapsBytes) {
      this.mapsBuf.destroy();
      this.mapsBuf = storage(shape.mapsBytes);
      rebound = true;
    }
    if (shape.shadeMapsBytes !== live.shadeMapsBytes) {
      this.shadeMapsBuf.destroy();
      this.shadeMapsBuf = storage(shape.shadeMapsBytes);
      rebound = true;
    }
    if (
      this.opticsMapsBuf !== null &&
      shape.opticsMapsBytes !== null &&
      shape.opticsMapsBytes !== live.opticsMapsBytes
    ) {
      this.opticsMapsBuf.destroy();
      this.opticsMapsBuf = storage(shape.opticsMapsBytes);
      rebound = true;
    }
    if (rebound) rebind();
  }

  /** Point the live maps at one opacity state's root visibility. */
  writeOpacityState(state: SurfaceOpacityState): void {
    const maps = this.mapsData;
    if (maps === null || !isDescentTarget(this.target)) return;
    writeSurfaceGpuRootHidden(
      maps,
      state.hidden,
      this.target.kind === "ifs4" ? 4 : 3,
    );
    this.device.queue.writeBuffer(this.mapsBuf, 0, maps);
  }

  /**
   * Give an existing lattice target a new cell scale. Pipelines and buffer
   * sizes are unchanged because kind and clip stay frozen; the next frame's
   * params pack reads the new canonical `h`. `cancel` runs before the change,
   * so an in-flight multi-pass frame cannot mix two cell sizes.
   */
  setLatticeScale(cellScale: number, cancel: () => void): void {
    const current = this.target.tiling;
    if (!current || !isResolvedLatticeTiling(current)) return;
    const next = resolveTiling(
      {
        kind: "lattice",
        cellScale,
        ...(current.clip ? { clip: current.clip } : {}),
      },
      current.radius,
      latticePresentationPolicyOf(current.presentation),
    );
    if (!next || !isResolvedLatticeTiling(next)) {
      throw new Error("Surface compute: failed to resolve live lattice scale");
    }
    if (next.h === current.h) return;
    cancel();
    this.target.tiling = next;
    this.revision = ++lastSurfaceComputeTargetRevision;
  }
}

import {
  surfaceComputeFrameBindGroups,
  type SurfaceComputeBindSources,
} from "./surface-compute-bindings";
import type { SurfaceComputeFrameBufferSet } from "./surface-compute-frame-buffers";
import {
  SURFACE_COMPUTE_RAY_STATE_BYTES,
  SURFACE_COMPUTE_TRANSPORT_RECORD_BYTES,
} from "./surface-compute-raster";

const handle = (name: string) =>
  ({ name, createView: () => name }) as unknown as GPUBuffer & GPUTexture;

const sources = (
  extra: Partial<SurfaceComputeBindSources> = {},
): SurfaceComputeBindSources => ({
  marchLayout: handle("marchLayout"),
  shadeLayout: handle("shadeLayout"),
  seedLayout: handle("seedLayout"),
  paramsBuf: handle("params"),
  shadeBuf: handle("shade"),
  seedBuf: handle("seed"),
  mapsBuf: handle("maps"),
  shadeMapsBuf: handle("shadeMaps"),
  opticsMapsBuf: null,
  lutTex: handle("lut"),
  balloonLutTex: null,
  meshSdfTex: null,
  lightingBackgroundTex: null,
  lutSamp: handle("sampler"),
  lighting: false,
  sphereInversionWork: false,
  ...extra,
});

const device = {
  createBindGroup: (descriptor: GPUBindGroupDescriptor) => descriptor,
} as unknown as GPUDevice;

const set = (
  extra: Partial<SurfaceComputeFrameBufferSet> = {},
): SurfaceComputeFrameBufferSet => ({
  rays: 100,
  sampleSlots: 1,
  sampleStride: 100,
  states: handle("states"),
  active: handle("active"),
  color: handle("color"),
  layer: handle("layer"),
  status: handle("status"),
  stagingStatus: handle("stagingStatus"),
  stagingColor: handle("stagingColor"),
  stagingLayer: handle("stagingLayer"),
  ...extra,
});

const entries = (group: GPUBindGroup): GPUBindGroupEntry[] =>
  Array.from((group as unknown as GPUBindGroupDescriptor).entries);
const bindings = (group: GPUBindGroup): number[] =>
  entries(group)
    .map((e) => e.binding)
    .sort((a, b) => a - b);
const range = (group: GPUBindGroup, binding: number): unknown =>
  entries(group).find((e) => e.binding === binding)?.resource;

describe("surfaceComputeFrameBindGroups", () => {
  it("binds the whole buffers for one sample slot", () => {
    const frame = set();
    const groups = surfaceComputeFrameBindGroups(device, sources(), frame);
    expect(groups.sampleGroups).toEqual([]);
    expect(groups.jointShadeBindGroup).toBeUndefined();
    expect(range(groups.marchBindGroup, 3)).toEqual({ buffer: frame.states });
  });

  it("binds the box uniform in march and shade, leaving seed free of it", () => {
    const blocks = handle("blockTree");
    const groups = surfaceComputeFrameBindGroups(
      device,
      sources({ blockTreeBuf: blocks }),
      set(),
    );

    expect(range(groups.marchBindGroup, 13)).toEqual({ buffer: blocks });
    expect(range(groups.shadeBindGroup, 13)).toEqual({ buffer: blocks });
    expect(range(groups.seedBindGroup, 13)).toBeUndefined();
  });

  it("gives each joint sample its own stride of the arenas", () => {
    const frame = set({
      sampleSlots: 2,
      sampleStride: 128,
      transportState: handle("transportState"),
      transportStatus: handle("transportStatus"),
    });
    const groups = surfaceComputeFrameBindGroups(
      device,
      sources({ opticsMapsBuf: handle("optics") }),
      frame,
    );
    expect(groups.sampleGroups).toHaveLength(2);
    expect(groups.marchBindGroup).toBe(groups.sampleGroups[0].marchBindGroup);
    expect(range(groups.sampleGroups[1].marchBindGroup, 3)).toEqual({
      buffer: frame.states,
      offset: 128 * SURFACE_COMPUTE_RAY_STATE_BYTES,
      size: 128 * SURFACE_COMPUTE_RAY_STATE_BYTES,
    });
    expect(range(groups.sampleGroups[1].shadeBindGroup, 14)).toEqual({
      buffer: frame.transportState,
      offset: 128 * SURFACE_COMPUTE_TRANSPORT_RECORD_BYTES,
      size: 128 * SURFACE_COMPUTE_TRANSPORT_RECORD_BYTES,
    });
    expect(range(groups.jointShadeBindGroup!, 3)).toEqual({
      buffer: frame.states,
    });
  });

  it("adds a shade entry only for what the session has", () => {
    const plain = surfaceComputeFrameBindGroups(device, sources(), set());
    const full = surfaceComputeFrameBindGroups(
      device,
      sources({
        lighting: true,
        lightingBackgroundTex: handle("backdrop"),
        balloonLutTex: handle("balloon"),
        meshSdfTex: handle("mesh"),
        opticsMapsBuf: handle("optics"),
      }),
      // The optics entries need the frame's transport records too.
      set({
        transportState: handle("transportState"),
        transportStatus: handle("transportStatus"),
      }),
    );
    const added = bindings(full.shadeBindGroup).filter(
      (b) => !bindings(plain.shadeBindGroup).includes(b),
    );
    expect(added).toEqual([10, 11, 12, 13, 14, 15]);
    expect(range(full.marchBindGroup, 11)).toBe("mesh");
  });

  it("reads the sources as they stand at each call", () => {
    const from = sources();
    const before = surfaceComputeFrameBindGroups(device, from, set());
    from.mapsBuf = handle("new maps");
    const after = surfaceComputeFrameBindGroups(device, from, set());
    expect(range(before.marchBindGroup, 1)).not.toEqual(
      range(after.marchBindGroup, 1),
    );
  });
});

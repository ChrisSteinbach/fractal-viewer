import { defaultTransforms } from "../fractal/presets-flakes";
import { buildSurfaceDE } from "../fractal/surface-de-build";
import { resolveTiling } from "../fractal/tiling";
import {
  surfaceComputeMapsKey,
  surfaceComputeSessionPlan,
  surfaceComputeSessionShape,
  type SurfaceComputeSessionSettings,
  type SurfaceComputeSessionSystem,
} from "./surface-compute-plan";
import {
  createSurfaceComputeSystemBuffers,
  SurfaceComputeSystem,
} from "./surface-compute-system";
import type { SurfaceComputeAnyTarget } from "./surface-compute-target";

globalThis.GPUBufferUsage = {
  MAP_READ: 0x0001,
  MAP_WRITE: 0x0002,
  COPY_SRC: 0x0004,
  COPY_DST: 0x0008,
  INDEX: 0x0010,
  VERTEX: 0x0020,
  UNIFORM: 0x0040,
  STORAGE: 0x0080,
  INDIRECT: 0x0100,
  QUERY_RESOLVE: 0x0200,
};

const settings: SurfaceComputeSessionSettings = {
  shadeDeWidth: undefined,
  lighting: false,
  opticsBackend: undefined,
  transportMaxPaths: undefined,
  sphereInversionTransportChunkPaths: undefined,
  sphereInversionExactNormal: false,
  transportLogOff: false,
};
const limits = { maxComputeWorkgroupStorageSize: 16384 };

interface FakeBuffer {
  size: number;
  destroy: ReturnType<typeof vi.fn>;
}

function fakeDevice() {
  const log: string[] = [];
  const buffers: FakeBuffer[] = [];
  const device = {
    queue: {
      writeBuffer: (buffer: FakeBuffer) => {
        log.push(`write ${String(buffers.indexOf(buffer))}`);
      },
    },
    createBuffer: (descriptor: GPUBufferDescriptor) => {
      const buffer = { size: descriptor.size, destroy: vi.fn() };
      buffers.push(buffer);
      return buffer;
    },
  };
  return { device: device as unknown as GPUDevice, buffers, log };
}

const ifs = (maps: number): SurfaceComputeAnyTarget => {
  const four = defaultTransforms();
  return {
    kind: "ifs",
    de: buildSurfaceDE(
      maps <= four.length
        ? four.slice(0, maps)
        : [...four, { ...four[0], id: 99, position: [0.1, 0, 0] }],
    ),
  };
};

/** A descent shades each of its maps. */
const slots = (target: SurfaceComputeAnyTarget): number =>
  target.kind === "ifs" ? target.de.maps.length : 1;

const system = (
  target: SurfaceComputeAnyTarget,
): SurfaceComputeSessionSystem => ({
  target,
  colors: Array.from({ length: slots(target) }, () => [1, 1, 1]),
  trapIndices: Array.from({ length: slots(target) }, (_, i) => i / 8),
  materials: null,
});

/** A live system over `target`, as setup makes it. */
function live(target: SurfaceComputeAnyTarget) {
  const fake = fakeDevice();
  const plan = surfaceComputeSessionPlan(system(target), settings, limits);
  const owner = new SurfaceComputeSystem(fake.device, {
    target,
    shape: surfaceComputeSessionShape(plan),
    mapsData: plan.mapsData,
    mapsKey: surfaceComputeMapsKey(plan),
    ...createSurfaceComputeSystemBuffers(fake.device, plan),
  });
  fake.log.length = 0;
  return { ...fake, owner };
}

describe("SurfaceComputeSystem.install", () => {
  it("writes over the live buffers when the sizes hold, and moves the revision", () => {
    const { owner, buffers, log } = live(ifs(4));
    const before = owner.revision;
    const next = ifs(4);
    const rebind = vi.fn();
    owner.install(
      system(next),
      surfaceComputeSessionPlan(system(next), settings, limits),
      rebind,
    );
    expect(owner.target).toBe(next);
    expect(owner.revision).toBeGreaterThan(before);
    expect(buffers).toHaveLength(2);
    expect(buffers.map((b) => b.destroy.mock.calls.length)).toEqual([0, 0]);
    expect(rebind).not.toHaveBeenCalled();
    expect(log).toEqual(["write 0", "write 1"]);
  });

  it("replaces a buffer of a new size, and rebinds before writing", () => {
    const { owner, buffers, log } = live(ifs(4));
    const next = ifs(5);
    const plan = surfaceComputeSessionPlan(system(next), settings, limits);
    owner.install(system(next), plan, () => log.push("rebind"));
    expect(buffers).toHaveLength(4);
    expect(buffers.map((b) => b.destroy.mock.calls.length)).toEqual([
      1, 1, 0, 0,
    ]);
    expect(buffers[2].size).toBe(plan.mapsData.byteLength);
    expect(owner.mapsBuf).toBe(buffers[2]);
    expect(log).toEqual(["rebind", "write 2", "write 3"]);
    expect(owner.mapsKey).toBe(surfaceComputeMapsKey(plan));
  });
});

describe("SurfaceComputeSystem.setLatticeScale", () => {
  const lattice = (): SurfaceComputeAnyTarget => ({
    kind: "ifs",
    de: buildSurfaceDE(defaultTransforms()),
    tiling: resolveTiling({ kind: "lattice", cellScale: 2 }, 1),
  });

  it("cancels the frames before changing the cell, and moves the revision", () => {
    const { owner } = live(lattice());
    const before = owner.revision;
    const old = owner.target.tiling;
    const cancel = vi.fn(() => expect(owner.target.tiling).toBe(old));
    owner.setLatticeScale(3, cancel);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(owner.target.tiling).not.toBe(old);
    expect(owner.revision).toBeGreaterThan(before);
  });

  it("changes nothing for the scale it already has", () => {
    const { owner } = live(lattice());
    const before = owner.revision;
    const cancel = vi.fn();
    owner.setLatticeScale(2, cancel);
    expect(cancel).not.toHaveBeenCalled();
    expect(owner.revision).toBe(before);
  });

  it("is inert for a target that is not tiled by a lattice", () => {
    const { owner } = live(ifs(4));
    const cancel = vi.fn();
    owner.setLatticeScale(3, cancel);
    expect(cancel).not.toHaveBeenCalled();
  });
});

describe("a new session's revision", () => {
  it("is never one an earlier session used", () => {
    const first = live(ifs(4)).owner.revision;
    expect(live(ifs(4)).owner.revision).toBeGreaterThan(first);
  });
});

import { SPHERE_INVERSION_POOL_RAY_MASK } from "../fractal/finite-transport-work";
import {
  queueSurfaceComputeJointRays,
  runSurfaceComputeTransport,
  surfaceComputeTransportGates,
  SurfaceComputeTransportHistory,
  traceSurfaceComputeTransport,
  type SurfaceComputeTransportLane,
} from "./surface-compute-frame-transport";
import type { SurfaceComputeAnyTarget } from "./surface-compute-target";
import { newTransportTally } from "./surface-compute-transport";
import type { JointTransportJob } from "./surface-compute-types";

const affine = { kind: "ifs", de: {} } as unknown as SurfaceComputeAnyTarget;
const inversion = {
  kind: "sphereInversion",
  de: {},
} as unknown as SurfaceComputeAnyTarget;
const pipeline = {} as GPUComputePipeline;

describe("surfaceComputeTransportGates", () => {
  it("is off for a session without a transport pipeline", () => {
    expect(
      surfaceComputeTransportGates({
        target: affine,
        transportPipeline: null,
      }),
    ).toMatchObject({ optics: false, chunkPaths: 0, chunkBackend: null });
  });

  it("never continues a trace outside sphere inversion", () => {
    expect(
      surfaceComputeTransportGates({
        target: affine,
        transportPipeline: pipeline,
        sphereInversionTransportChunkPaths: 16,
        sphereInversionAdaptiveSchedule: true,
        transportLogOn: true,
      }),
    ).toMatchObject({
      optics: true,
      chunkPaths: 0,
      adaptiveSchedule: false,
      logOn: false,
    });
  });

  it("continues, schedules and logs a sphere-inversion session that asks", () => {
    expect(
      surfaceComputeTransportGates({
        target: inversion,
        transportPipeline: pipeline,
        sphereInversionAdaptiveSchedule: true,
        transportLogOn: true,
      }),
    ).toMatchObject({
      adaptiveSchedule: true,
      logOn: true,
      chunkBackend: "sphereInversion",
    });
  });

  it("drops the schedule and the log of an uninterrupted session", () => {
    expect(
      surfaceComputeTransportGates({
        target: inversion,
        transportPipeline: pipeline,
        sphereInversionTransportChunkPaths: 0,
        sphereInversionAdaptiveSchedule: true,
        transportLogOn: true,
      }),
    ).toMatchObject({ adaptiveSchedule: false, logOn: false });
  });
});

describe("SurfaceComputeTransportHistory", () => {
  it("never reuses a continuation generation", () => {
    const history = new SurfaceComputeTransportHistory();
    expect([history.nextGeneration(), history.nextGeneration()]).toEqual([
      1, 2,
    ]);
  });

  it("stops before the generation word wraps", () => {
    const history = new SurfaceComputeTransportHistory();
    Reflect.set(history, "generation", 0xffffffff);
    expect(() => history.nextGeneration()).toThrow("generation exhausted");
  });
});

it("queues a joint sample's glass rays at their place in the arenas", () => {
  const joint = { words: [] as number[] } as JointTransportJob;
  queueSurfaceComputeJointRays(joint, [1, 5], 2, 100);
  expect(joint.words.map((w) => w & SPHERE_INVERSION_POOL_RAY_MASK)).toEqual([
    201, 205,
  ]);
});

it("runs no lane for a frame that owes no glass", async () => {
  const submit = vi.fn();
  await expect(
    runSurfaceComputeTransport({
      transportQueue: [],
      joint: undefined,
      buffers: { transportStatus: {}, stagingTransportStatus: {} },
      submissions: { submit },
    } as unknown as SurfaceComputeTransportLane),
  ).resolves.toEqual({ truncated: false });
  expect(submit).not.toHaveBeenCalled();
});

describe("traceSurfaceComputeTransport", () => {
  const lines = (...args: Parameters<typeof traceSurfaceComputeTransport>) => {
    const out: string[] = [];
    const [, ...rest] = args;
    traceSurfaceComputeTransport((line) => out.push(line), ...rest);
    return out;
  };

  it("says nothing for a frame without a lane", () => {
    expect(lines(() => {}, newTransportTally(), false, undefined, 0)).toEqual(
      [],
    );
  });

  it("closes a lane with its tally and its failures", () => {
    const tally = newTransportTally();
    tally.resolved = 4;
    tally.failures.set("nan", 2);
    const out = lines(() => {}, tally, true, undefined, 0);
    expect(out[0]).toContain("transport done final resolved=4");
    expect(out[1]).toBe("transport failures nan=2");
  });

  it("files each earlier sample of a joint pool under its own number", () => {
    const sample = () => ({
      resolved: 1,
      unresolved: 0,
      invalid: 0,
      passes: 1,
      failures: new Map<string, number>(),
    });
    const joint = {
      slots: 3,
      tallies: [sample(), sample(), sample()],
    } as unknown as JointTransportJob;
    const out = lines(() => {}, newTransportTally(), true, joint, 2);
    expect(out.slice(1).map((l) => l.split(" resolved=")[0])).toEqual([
      "transport done final sample=0",
      "transport done final sample=1",
    ]);
  });
});

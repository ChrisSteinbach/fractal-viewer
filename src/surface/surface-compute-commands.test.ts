import {
  surfaceComputeCopyCommands,
  surfaceComputeDispatchCommands,
  surfaceComputeResolveCommands,
  surfaceComputeSeedCommands,
} from "./surface-compute-commands";

/** An encoder that writes down what it is told. */
function recorder() {
  const log: unknown[][] = [];
  const pass = {
    setPipeline: (p: unknown) => log.push(["pipeline", p]),
    setBindGroup: (i: number, g: unknown) => log.push(["group", i, g]),
    dispatchWorkgroups: (...n: number[]) => log.push(["dispatch", ...n]),
    end: () => log.push(["end"]),
  };
  const encoder = {
    beginComputePass: (descriptor?: unknown) => {
      log.push(["pass", descriptor]);
      return pass;
    },
    copyBufferToBuffer: (...args: unknown[]) => log.push(["copy", ...args]),
    resolveQuerySet: (...args: unknown[]) => log.push(["resolve", ...args]),
  };
  const device = {
    createCommandEncoder: () => encoder,
  } as unknown as GPUDevice;
  return { device, encoder, log };
}

const pipeline = "pipeline" as unknown as GPUComputePipeline;
const group = "group" as unknown as GPUBindGroup;
const buffer = (name: string) => name as unknown as GPUBuffer;

it("seeds one tile with its two workgroup counts", () => {
  const { device, encoder, log } = recorder();
  const out = surfaceComputeSeedCommands(device, pipeline, group, {
    groupsX: 3,
    groupsY: 2,
  });
  expect(out).toBe(encoder);
  expect(log).toContainEqual(["dispatch", 3, 2]);
  expect(log.at(-1)).toEqual(["end"]);
});

it("stamps an instrumented pass at its pair of slots", () => {
  const { device, log } = recorder();
  const querySet = "queries" as unknown as GPUQuerySet;
  surfaceComputeDispatchCommands(device, pipeline, group, 1, {
    querySet,
    slot: 4,
  });
  expect(log[0]).toEqual([
    "pass",
    {
      timestampWrites: {
        querySet,
        beginningOfPassWriteIndex: 4,
        endOfPassWriteIndex: 5,
      },
    },
  ]);
});

it("rounds a dispatch up to whole workgroups", () => {
  const { device, log } = recorder();
  surfaceComputeDispatchCommands(device, pipeline, group, 65, null);
  expect(log).toContainEqual(["dispatch", 2]);
});

it("copies a slice's statuses behind its own pass", () => {
  const { device, log } = recorder();
  surfaceComputeDispatchCommands(device, pipeline, group, 10, null, {
    src: buffer("status"),
    dst: buffer("staging"),
    dstOffset: 80,
  });
  expect(log.at(-1)).toEqual(["copy", "status", 0, "staging", 80, 40]);
});

it("resolves a group's pairs and copies them to the read staging", () => {
  const { device, log } = recorder();
  surfaceComputeResolveCommands(
    device,
    {
      querySet: "queries" as unknown as GPUQuerySet,
      resolveBuf: buffer("resolve"),
      readBuf: buffer("read"),
    },
    2,
    3,
  );
  expect(log).toEqual([
    ["resolve", "queries", 2, 6, "resolve", 0],
    ["copy", "resolve", 0, "read", 0, 48],
  ]);
});

it("copies every range to the start of its destination", () => {
  const { device, log } = recorder();
  surfaceComputeCopyCommands(device, [
    [buffer("a"), 16, buffer("sa"), 4],
    [buffer("b"), 0, buffer("sb"), 8],
  ]);
  expect(log).toEqual([
    ["copy", "a", 16, "sa", 0, 4],
    ["copy", "b", 0, "sb", 0, 8],
  ]);
});

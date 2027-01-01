import {
  shadeHitBatchSize,
  SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH,
  SURFACE_COMPUTE_TRANSPORT_DISPATCH_CEILING_MS,
  SURFACE_COMPUTE_SHADE_HIT_CAP_START,
  SURFACE_COMPUTE_WORKGROUP_SIZE,
} from "./surface-compute-batches";
import {
  transportBatchSize,
  SURFACE_COMPUTE_TRANSPORT_QUANTUM_TARGET_MS,
  nextTransportQuantum,
  transportQuantumCap,
  newTransportTally,
  runTransportBatches,
  runTransportPool,
} from "./surface-compute-transport";
import {
  SURFACE_GPU_TRANSPORT_COMPLETE as COMPLETE,
  SURFACE_GPU_TRANSPORT_PENDING as PENDING,
} from "../distance/surface-de-gpu-layout";

it("resumes a paused chunk in place and replays only the pending ray at the next threshold", async () => {
  const tally = newTransportTally();
  const passes: number[] = [];
  const batches: number[][] = [];
  const chunks: number[] = [];
  const replies = [Uint32Array.of(COMPLETE, PENDING), Uint32Array.of(COMPLETE)];
  const result = await runTransportBatches(
    {
      rays: 2,
      transportQueue: [0, 1],
      maxDispatchRays: 128,
      maxProcessed: 128,
      chunkPaths: 32,
      fenceMs: 1,
      tr: () => {},
      tally,
      sphereInversion: false,
      continuation: true,
    },
    {
      frameCancelled: () => false,
      expired: () => false,
      present: async () => true,
      beginPass: (pass) => passes.push(pass),
      beginBatch: async (list) => {
        batches.push([...list]);
        return true;
      },
      dispatch: async ({ chunk }) => {
        chunks.push(chunk);
        return { wallMs: 3, running: chunks.length === 1 ? 1 : 0 };
      },
      statuses: async () => replies.shift()!,
    },
  );
  expect(result).toEqual({ truncated: false });
  expect(passes).toEqual([0, 1]);
  expect(chunks).toEqual([0, 1, 0]);
  expect(batches).toEqual([[0, 1], [1]]);
  expect(tally).toMatchObject({
    resolved: 2,
    passes: 2,
    continuationChunks: 1,
    batchMs: [3, 3, 3],
  });
});
it("a superseded pool map neither reports its terminal word nor replaces the next prediction", async () => {
  const tally = newTransportTally();
  let retired = false;
  const present = vi.fn(async () => true);
  const result = await runTransportPool(
    {
      width: 1,
      height: 1,
      rays: 1,
      transportQueue: [0],
      maxDispatchRays: 64,
      maxProcessed: 128,
      chunkPaths: 32,
      fenceMs: 1,
      tr: () => {},
      tally,
      logSlots: 0,
      jointStride: 0,
      sampleIndex: 0,
      speculate: false,
      previous: null,
    },
    {
      frameCancelled: () => retired,
      expired: () => false,
      present,
      writeLog: vi.fn(),
      dispatch: async () => {
        retired = true;
        return { statusCopy: Uint32Array.of(COMPLETE), wallMs: 3 };
      },
    },
  );
  expect(result).toBeNull();
  expect(tally.resolved).toBe(0);
  expect(present).not.toHaveBeenCalled();
});

describe("transportBatchSize", () => {
  it("holds a transport dispatch's predicted total under its own ceiling, far below the shade lane's", () => {
    // A heavy transport shape: 400 ms fixed, 400 us a ray. The shade
    // ceiling lets the batch grow until the prediction reaches 2 s — the
    // AMD box's measured job cut, which a heavy-tailed transport batch
    // overshoots (tess16 glass landed 1.85 s, the 600-cell lost the
    // device). The transport lane stops at its own 500 ms.
    const cost = { interceptUs: 400_000, marginalUs: 400 };
    expect(shadeHitBatchSize(cost, SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH)).toBe(
      4000,
    );
    const batch = transportBatchSize(cost, SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH);
    expect(batch).toBe(250);
    expect(cost.interceptUs + batch * cost.marginalUs).toBeLessThanOrEqual(
      SURFACE_COMPUTE_TRANSPORT_DISPATCH_CEILING_MS * 1000,
    );
  });

  it("never asks for more than the shade sizer would, so a light lane is unchanged", () => {
    const light = { interceptUs: 2_000, marginalUs: 5 };
    expect(transportBatchSize(light, SURFACE_COMPUTE_SHADE_HIT_CAP_START)).toBe(
      shadeHitBatchSize(light, SURFACE_COMPUTE_SHADE_HIT_CAP_START),
    );
  });

  it("floors at one workgroup even when the fixed cost alone passes the ceiling", () => {
    // Below a workgroup buys no watchdog safety (shadeHitBatchSize's doc);
    // a single workgroup that outruns the watchdog needs a resumable trace.
    expect(
      transportBatchSize(
        { interceptUs: 900_000, marginalUs: 500 },
        SURFACE_COMPUTE_MAX_HIT_SHADE_BATCH,
      ),
    ).toBe(SURFACE_COMPUTE_WORKGROUP_SIZE);
  });
});

describe("nextTransportQuantum", () => {
  const T = SURFACE_COMPUTE_TRANSPORT_QUANTUM_TARGET_MS;

  it("doubles only after a chunk under half the target", () => {
    expect(nextTransportQuantum(32, 32, T / 2 - 1, 2048)).toBe(64);
    expect(nextTransportQuantum(32, 32, T / 2, 2048)).toBe(32);
  });

  it("holds between half the target and the target", () => {
    expect(nextTransportQuantum(256, 32, T, 2048)).toBe(256);
  });

  it("halves over the target and returns to the base past twice it", () => {
    expect(nextTransportQuantum(256, 32, T + 1, 2048)).toBe(128);
    expect(nextTransportQuantum(256, 32, 2 * T + 1, 2048)).toBe(32);
    expect(nextTransportQuantum(256, 32, Number.NaN, 2048)).toBe(32);
  });

  it("stays inside [base, max]", () => {
    expect(nextTransportQuantum(2048, 32, 0, 2048)).toBe(2048);
    expect(nextTransportQuantum(32, 32, T + 1, 2048)).toBe(32);
  });

  it("is capped by a full-width base chunk's per-path price", () => {
    // Pearls-like: a 46 ms full-width chunk may grow five-fold at most.
    expect(transportQuantumCap(32, 46, 2048)).toBe(160);
    // 600-cell-like: a heavy full-width chunk pins the base.
    expect(transportQuantumCap(32, 560, 2048)).toBe(32);
    expect(transportQuantumCap(32, Number.NaN, 2048)).toBe(32);
    // Never past the processed-path guard.
    expect(transportQuantumCap(32, 0, 2048)).toBe(2048);
    // At the cap, that chunk's per-path price stays under half the
    // transport ceiling.
    const cap = transportQuantumCap(32, 46, 2048);
    expect((cap / 32) * 46).toBeLessThanOrEqual(
      SURFACE_COMPUTE_TRANSPORT_DISPATCH_CEILING_MS / 2,
    );
  });

  it("targets far inside the transport ceiling", () => {
    expect(4 * T).toBeLessThan(SURFACE_COMPUTE_TRANSPORT_DISPATCH_CEILING_MS);
  });
});

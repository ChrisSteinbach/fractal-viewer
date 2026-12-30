import {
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

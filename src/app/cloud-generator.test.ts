import { CloudGenerator } from "./cloud-generator";
import type { CloudParams } from "./cloud-generator";
import type {
  CloudRequest,
  CloudResult,
  CloudResult3D,
} from "./cloud-worker-core";
import type { SerializedPreparedMeshAsset } from "../fractal/mesh-registry";

function meshSource(hex: string): SerializedPreparedMeshAsset {
  return {
    id: `mesh-sha256-${hex.repeat(64)}`,
    name: "Generator mesh",
    vertices: new Float64Array(),
    triangles: new Uint32Array(),
  };
}

/**
 * A minimal, fully-specified `CloudParams`, overridable per test so each
 * test states only what it actually varies. `transforms: []` keeps every
 * request cheap — this suite tests the request/response POLICY, never the
 * chaos-game compute itself (see cloud-worker-core.test.ts for that).
 */
function params(overrides: Partial<CloudParams> = {}): CloudParams {
  return {
    transforms: [],
    finalTransform: null,
    numPoints: 10,
    seed: 1,
    symmetry: { order: 1, plane: "xz" },
    fourD: false,
    colorMode: "transform",
    colorGamma: 1,
    rampPalette: "legacy",
    schedule: null,
    replaced: false,
    fit: false,
    ...overrides,
  };
}

/** A minimal `CloudResult3D` tagged with `id`, standing in for whatever a
 * real worker (or the main-thread fallback) would eventually deliver. */
function fakeResult(id: number): CloudResult3D {
  return {
    id,
    fourD: false,
    positions: new Float32Array(3),
    transformIndices: new Uint8Array(1),
    colors: new Float32Array(3),
    count: 1,
    bounds: {
      minX: 0,
      maxX: 0,
      minY: 0,
      maxY: 0,
      minZ: 0,
      maxZ: 0,
      minR: 0,
      maxR: 0,
    },
    frameBounds: {
      minX: 0,
      maxX: 0,
      minY: 0,
      maxY: 0,
      minZ: 0,
      maxZ: 0,
      minR: 0,
      maxR: 0,
    },
  };
}

/**
 * A fresh `CloudGenerator` wired to a fake worker: `createWorker` captures
 * the `onResult`/`onError` callbacks (so a test can fire them via
 * `deliverResult`/`triggerError`) and records every posted request in
 * `posted`; `computeSync` records its calls in `computeSyncCalls` and
 * answers with `fakeResult(request.id)`; `onResult` records every delivery
 * in `delivered`. Passing `"returns-null"` or `"throws"` makes
 * `createWorker` fail the way a missing worker script or a construction-time
 * throw would, for the main-thread tests; `"post-throws"` keeps the worker
 * healthy but makes the host's `post` throw synchronously on every call, the
 * way a structured-clone failure would. `runDeferred` runs the tasks the
 * main-thread fallback asked for.
 */
function harness(
  brokenWorker?: "returns-null" | "throws" | "post-throws",
  now?: () => number,
): {
  generator: CloudGenerator;
  posted: CloudRequest[];
  delivered: {
    result: CloudResult;
    request: CloudRequest;
    elapsedMs: number;
  }[];
  computeSyncCalls: CloudRequest[];
  terminatedCount: () => number;
  deliverResult: (result: CloudResult) => void;
  triggerError: () => void;
  runDeferred: () => void;
} {
  const posted: CloudRequest[] = [];
  const delivered: {
    result: CloudResult;
    request: CloudRequest;
    elapsedMs: number;
  }[] = [];
  const computeSyncCalls: CloudRequest[] = [];
  const deferred: (() => void)[] = [];
  let terminated = 0;
  let deliver: ((result: CloudResult) => void) | null = null;
  let fail: (() => void) | null = null;

  const generator = new CloudGenerator({
    createWorker: (onResult, onError) => {
      if (brokenWorker === "returns-null") return null;
      if (brokenWorker === "throws") {
        throw new Error("worker script failed to load");
      }
      if (brokenWorker === "post-throws") {
        deliver = onResult;
        fail = onError;
        return {
          post: () => {
            throw new Error("postMessage: object could not be cloned");
          },
          terminate: () => {
            terminated++;
          },
        };
      }
      deliver = onResult;
      fail = onError;
      return {
        post: (request: CloudRequest) => posted.push(request),
        terminate: () => {
          terminated++;
        },
      };
    },
    computeSync: (request: CloudRequest) => {
      computeSyncCalls.push(request);
      return fakeResult(request.id);
    },
    onResult: (result, request, elapsedMs) => {
      delivered.push({ result, request, elapsedMs });
    },
    now,
    defer: (task) => deferred.push(task),
  });

  return {
    generator,
    posted,
    delivered,
    computeSyncCalls,
    terminatedCount: () => terminated,
    deliverResult: (result: CloudResult) => deliver?.(result),
    triggerError: () => fail?.(),
    runDeferred: () => {
      for (const task of deferred.splice(0)) task();
    },
  };
}

describe("CloudGenerator request()", () => {
  it("posts each custom mesh source only once per persistent worker", () => {
    const h = harness();
    const first = meshSource("a");
    const second = meshSource("b");

    h.generator.request(params({ meshAssets: [first] }));
    expect(h.posted[0].meshAssets).toEqual([first]);
    expect(h.posted[0].meshAssetIds).toEqual([first.id]);
    h.deliverResult(fakeResult(1));

    h.generator.request(params({ meshAssets: [first, second] }));
    expect(h.posted[1].meshAssets).toEqual([second]);
    expect(h.posted[1].meshAssetIds).toEqual([first.id, second.id]);
    h.deliverResult(fakeResult(2));

    h.generator.request(params({ meshAssets: [first, second] }));
    expect(h.posted[2].meshAssets).toBeUndefined();
    expect(h.posted[2].meshAssetIds).toEqual([first.id, second.id]);
  });

  it("re-sends a source after the bounded worker residency LRU evicts it", () => {
    const h = harness();
    const sources = Array.from({ length: 9 }, (_, index) =>
      meshSource(index.toString(16)),
    );
    for (const [index, source] of sources.entries()) {
      h.generator.request(params({ meshAssets: [source] }));
      expect(h.posted[index].meshAssets).toEqual([source]);
      h.deliverResult(fakeResult(index + 1));
    }

    h.generator.request(params({ meshAssets: [sources[0]] }));
    expect(h.posted[9].meshAssets).toEqual([sources[0]]);
  });

  it("posts the first request immediately with a stamped id when idle", () => {
    const h = harness();

    h.generator.request(params());

    expect(h.posted).toHaveLength(1);
    expect(h.posted[0].id).toBe(1);
    expect(h.delivered).toHaveLength(0);
  });

  it("posts the raw tiling wire as structured-clone-safe request state", () => {
    const h = harness();
    const tiling = {
      kind: "lattice" as const,
      cellScale: 1.25,
      clip: {
        parts: [
          {
            primitive: { kind: "sphere" as const, radius: 0.75 },
            combine: "union" as const,
          },
        ],
      },
    };

    h.generator.request(params({ tiling, balloonEcho: false }));

    const cloned = structuredClone(h.posted[0]);
    expect(cloned.tiling).toEqual(tiling);
    expect(cloned.tiling).not.toBe(tiling);
    expect(cloned.balloonEcho).toBe(false);
  });

  it("parks a request made while one is in flight; the in-flight result dispatches it, then delivers", () => {
    const h = harness();

    h.generator.request(params({ seed: 1 })); // A
    expect(h.posted).toHaveLength(1);

    h.generator.request(params({ seed: 2 })); // B, parks while A is in flight
    expect(h.posted).toHaveLength(1); // B not posted yet

    h.deliverResult(fakeResult(1)); // A's result, matching id 1

    expect(h.posted).toHaveLength(2); // B now posted
    expect(h.posted[1].seed).toBe(2);
    expect(h.delivered).toHaveLength(1);
    expect(h.delivered[0].result.id).toBe(1);
    expect(h.delivered[0].request).toBe(h.posted[0]); // A's own request object

    h.deliverResult(fakeResult(2)); // B's result

    expect(h.delivered).toHaveLength(2);
    expect(h.delivered[1].result.id).toBe(2);
    expect(h.delivered[1].request).toBe(h.posted[1]);
    expect(h.posted).toHaveLength(2); // nothing further posted
  });

  it("collapses multiple requests parked while one is in flight to just the latest", () => {
    const h = harness();

    h.generator.request(params({ seed: 1 })); // A, posted
    h.generator.request(params({ seed: 2, numPoints: 20 })); // B, parked
    h.generator.request(params({ seed: 3, numPoints: 30 })); // C, parked, replaces B
    expect(h.posted).toHaveLength(1);

    h.deliverResult(fakeResult(1)); // A's result

    expect(h.posted).toHaveLength(2); // exactly one more post
    expect(h.posted[1].seed).toBe(3);
    expect(h.posted[1].numPoints).toBe(30);
  });

  it("OR-merges replaced/fit flags when a pending request is superseded before it posts", () => {
    const h = harness();

    h.generator.request(params({ seed: 1 })); // A, posted
    h.generator.request(params({ seed: 2, replaced: true, fit: true })); // B, parked
    h.generator.request(params({ seed: 3, replaced: false, fit: false })); // C, replaces B

    h.deliverResult(fakeResult(1)); // dispatches the coalesced pending request

    expect(h.posted).toHaveLength(2);
    expect(h.posted[1].seed).toBe(3); // C's params otherwise...
    expect(h.posted[1].replaced).toBe(true); // ...but the flags OR together
    expect(h.posted[1].fit).toBe(true);
  });

  it("drops a result whose id does not match the in-flight request, without unblocking the pump", () => {
    const h = harness();

    h.generator.request(params({ seed: 1 })); // A, id 1, posted

    h.deliverResult(fakeResult(999)); // unknown/stale id

    expect(h.delivered).toHaveLength(0);
    expect(h.posted).toHaveLength(1); // still nothing new posted

    h.deliverResult(fakeResult(1)); // the real A result

    expect(h.delivered).toHaveLength(1);
    expect(h.delivered[0].result.id).toBe(1);
  });
});

describe("CloudGenerator worker error recovery", () => {
  it("retains full mesh wires for recovery on the main thread after worker failure", () => {
    const h = harness();
    const source = meshSource("c");
    h.generator.request(params({ meshAssets: [source] }));

    h.triggerError();
    h.runDeferred();

    expect(h.computeSyncCalls).toHaveLength(1);
    expect(h.computeSyncCalls[0].meshAssets).toEqual([source]);
  });

  it("a worker error mid-flight computes the freshest pending request on the main thread, terminates the worker, and stays there", () => {
    const h = harness();

    h.generator.request(params({ seed: 1 })); // A, in flight
    h.generator.request(params({ seed: 2 })); // B, parked

    h.triggerError();
    h.runDeferred();

    expect(h.computeSyncCalls).toHaveLength(1);
    expect(h.computeSyncCalls[0].seed).toBe(2); // B, the freshest outstanding request
    expect(h.delivered).toHaveLength(1);
    expect(h.delivered[0].request.seed).toBe(2);
    expect(h.terminatedCount()).toBe(1);
    expect(h.posted).toHaveLength(1); // B was parked, never actually posted to the worker

    h.generator.request(params({ seed: 3 })); // now for good without a worker
    h.runDeferred();

    expect(h.computeSyncCalls).toHaveLength(2);
    expect(h.delivered).toHaveLength(2);
    expect(h.delivered[1].request.seed).toBe(3);
    expect(h.posted).toHaveLength(1); // nothing posted to the (dead) worker
  });

  it("a worker error does not lose that the request in flight replaced the scene", () => {
    const h = harness();

    h.generator.request(params({ seed: 1, replaced: true, fit: true })); // a load, in flight
    h.generator.request(params({ seed: 2 })); // an edit on top of it, parked

    h.triggerError();
    h.runDeferred();

    expect(h.delivered.map((d) => d.request)).toMatchObject([
      { seed: 2, replaced: true, fit: true },
    ]);
  });

  it("a worker error with nothing pending re-runs the in-flight request on the main thread", () => {
    const h = harness();

    h.generator.request(params({ seed: 5 })); // A, in flight, nothing parked

    h.triggerError();
    h.runDeferred();

    expect(h.computeSyncCalls).toHaveLength(1);
    expect(h.computeSyncCalls[0].seed).toBe(5);
    expect(h.delivered).toHaveLength(1);
    expect(h.delivered[0].request.seed).toBe(5);
    expect(h.terminatedCount()).toBe(1);
  });

  it("a second error event after the first is a no-op", () => {
    const h = harness();

    h.generator.request(params({ seed: 1 })); // A, in flight
    h.triggerError();
    h.runDeferred();
    expect(h.computeSyncCalls).toHaveLength(1);
    expect(h.terminatedCount()).toBe(1);

    h.triggerError(); // fires again
    h.runDeferred();

    expect(h.computeSyncCalls).toHaveLength(1); // unchanged
    expect(h.terminatedCount()).toBe(1); // unchanged
    expect(h.delivered).toHaveLength(1); // unchanged
  });

  it("a synchronous post throw re-runs the request on the main thread instead of stranding the in-flight slot", async () => {
    const h = harness("post-throws");

    h.generator.request(params({ seed: 1 })); // the post throws synchronously
    h.runDeferred();

    // The fallback computed and delivered the request; the generator is fully
    // drained, not stranded.
    expect(h.posted).toHaveLength(0);
    expect(h.computeSyncCalls).toHaveLength(1);
    expect(h.computeSyncCalls[0].seed).toBe(1);
    expect(h.delivered).toHaveLength(1);
    expect(h.delivered[0].request.seed).toBe(1);
    expect(h.terminatedCount()).toBe(1); // worker torn down like a crash
    await expect(h.generator.settle()).resolves.toBeUndefined();

    // A late error event for the same request is a no-op — the fallback
    // latched.
    h.triggerError();
    expect(h.computeSyncCalls).toHaveLength(1);
    expect(h.delivered).toHaveLength(1);
    expect(h.terminatedCount()).toBe(1);

    // Subsequent requests still resolve.
    h.generator.request(params({ seed: 2 }));
    h.runDeferred();
    expect(h.computeSyncCalls).toHaveLength(2);
    expect(h.delivered).toHaveLength(2);
    expect(h.delivered[1].request.seed).toBe(2);
    await expect(h.generator.settle()).resolves.toBeUndefined();
  });

  it("a successor whose post throws is computed on the main thread, after the result that dispatched it", () => {
    // A bespoke host: the FIRST post succeeds so a successor can be parked,
    // the SECOND (posted from handleResult when the in-flight result
    // dispatches it) throws — the throw lands mid-handleResult.
    const posted: CloudRequest[] = [];
    const deliveredIds: number[] = [];
    const deferred: (() => void)[] = [];
    let syncCalls = 0;
    let deliver: ((result: CloudResult) => void) | null = null;
    // Routed through an arrow (the harness's deliverResult idiom) — at this
    // scope TS narrows `deliver` to its `null` initializer, since the
    // assignment happens inside createWorker's callback.
    const deliverResult = (result: CloudResult): void => deliver?.(result);
    const generator = new CloudGenerator({
      createWorker: (onResult) => {
        deliver = onResult;
        return {
          post: (request: CloudRequest) => {
            posted.push(request);
            if (posted.length === 2) {
              throw new Error("postMessage: object could not be cloned");
            }
          },
          terminate: () => {},
        };
      },
      computeSync: () => fakeResult(100 + ++syncCalls),
      onResult: (result) => {
        deliveredIds.push(result.id);
      },
      defer: (task) => deferred.push(task),
    });

    generator.request(params({ seed: 1 })); // A posts fine
    generator.request(params({ seed: 2 })); // B parks
    deliverResult(fakeResult(1)); // A's result arrives; posting B throws
    expect(deliveredIds).toEqual([1]);

    deferred.shift()?.();
    expect(syncCalls).toBe(1);
    expect(deliveredIds).toEqual([1, 101]);

    // Subsequent requests still resolve.
    generator.request(params({ seed: 3 }));
    deferred.shift()?.();
    expect(syncCalls).toBe(2);
    expect(deliveredIds).toEqual([1, 101, 102]);
  });
});

describe("CloudGenerator broken worker at construction", () => {
  it.each(["returns-null", "throws"] as const)(
    "computes every request on the main thread when createWorker %s",
    (broken) => {
      const h = harness(broken);

      h.generator.request(params({ seed: 1 }));
      h.runDeferred();
      h.generator.request(params({ seed: 2 }));
      h.runDeferred();

      expect(h.posted).toHaveLength(0);
      expect(h.computeSyncCalls).toHaveLength(2);
      expect(h.delivered.map((d) => d.request.seed)).toEqual([1, 2]);
    },
  );

  it("never delivers inside the request itself, so what a load arms after it is there in time", () => {
    const h = harness("returns-null");

    h.generator.request(params());

    expect(h.delivered).toHaveLength(0);
    h.runDeferred();
    expect(h.delivered).toHaveLength(1);
  });

  it("computes only the latest of several requests made in one go, with the delivery flags of all", () => {
    const h = harness("returns-null");

    h.generator.request(params({ seed: 1, replaced: true }));
    h.generator.request(params({ seed: 2 }));
    h.runDeferred();

    expect(h.delivered.map((d) => d.request)).toMatchObject([
      { seed: 2, replaced: true },
    ]);
  });
});

describe("document changes while a Points request is pending", () => {
  it("a load discards the parked replacement and drains a late reply without delivering it", () => {
    const h = harness();
    h.generator.request(params({ seed: 1 }));
    h.generator.request(params({ seed: 2, replaced: true, fit: true }));
    h.generator.beginDocument();
    h.generator.request(params({ seed: 3 }));
    h.deliverResult(fakeResult(1));
    expect(h.delivered).toHaveLength(0);
    expect(h.posted[1]).toMatchObject({ seed: 3, fit: false, replaced: false });
    h.deliverResult(fakeResult(3));
    expect(h.delivered.map((d) => d.request.seed)).toEqual([3]);
  });
  it("a worker crash after a load cannot restore the retired fit in fallback", () => {
    const h = harness();
    h.generator.request(params({ fit: true, replaced: true }));
    h.generator.beginDocument();
    h.generator.request(params({ seed: 2 }));
    h.triggerError();
    h.runDeferred();
    expect(h.delivered).toHaveLength(1);
    expect(h.delivered[0].request).toMatchObject({
      seed: 2,
      fit: false,
      replaced: false,
    });
  });
  it("settles an abandoned deferred fallback even before a new morph posts", async () => {
    const h = harness("returns-null");
    h.generator.request(params());
    const settled = h.generator.settle();
    h.generator.beginDocument();
    await settled;
    h.runDeferred();
    expect(h.delivered).toHaveLength(0);
  });
});
describe("CloudGenerator generateSync", () => {
  it("delivers immediately and supersedes an older in-flight worker result", () => {
    const h = harness();

    h.generator.request(params({ seed: 1 })); // A, in flight
    expect(h.posted).toHaveLength(1);

    h.generator.generateSync(params({ seed: 99 })); // delivered immediately

    expect(h.delivered).toHaveLength(1);
    expect(h.delivered[0].request.seed).toBe(99);
    expect(h.computeSyncCalls).toHaveLength(1);

    h.deliverResult(fakeResult(1)); // A's now-stale result arrives late

    expect(h.delivered).toHaveLength(1); // still just the sync delivery
  });

  it("drops a request parked before it ran — the sync generation snapshots newer state, superseding it whole", () => {
    const h = harness();

    h.generator.request(params({ seed: 1 })); // A, in flight, id 1
    h.generator.request(params({ seed: 2 })); // B, parked, id 2 (stamped, unsent)
    expect(h.posted).toHaveLength(1);

    h.generator.generateSync(params({ seed: 99 })); // stamped id 3, delivered inline
    expect(h.delivered).toHaveLength(1);
    expect(h.delivered[0].request.seed).toBe(99);

    h.deliverResult(fakeResult(1)); // A's now-stale result arrives

    // B was built from OLDER state than the sync generation, so it is
    // superseded whole: never dispatched to the worker (no wasted compute
    // whose result the staleness threshold would only swallow anyway), and
    // A's own result is suppressed (its id is below the sync request's id).
    expect(h.posted).toHaveLength(1);
    expect(h.delivered).toHaveLength(1);

    // The pump is idle again: a fresh request posts immediately.
    h.generator.request(params({ seed: 3 }));
    expect(h.posted).toHaveLength(2);
    expect(h.posted[1].seed).toBe(3);
  });
});

describe("CloudGenerator latency reporting", () => {
  it("reports the post-to-reply latency of a worker generation to onResult", () => {
    let clock = 1000;
    const h = harness(undefined, () => clock);

    h.generator.request(params());
    clock += 42;
    h.deliverResult(fakeResult(1));

    expect(h.delivered).toHaveLength(1);
    expect(h.delivered[0].elapsedMs).toBe(42);
  });

  it("times each request from its own post, not the burst's first", () => {
    let clock = 0;
    const h = harness(undefined, () => clock);

    h.generator.request(params()); // id 1 posted at t=0
    clock = 10;
    h.generator.request(params()); // id 2 parked
    clock = 30;
    h.deliverResult(fakeResult(1)); // id 1 done (30ms); id 2 posted at t=30
    clock = 45;
    h.deliverResult(fakeResult(2)); // id 2 done (15ms)

    expect(h.delivered.map((d) => d.elapsedMs)).toEqual([30, 15]);
  });

  it("times the main thread's runs around the compute itself", () => {
    let clock = 0;
    const delivered: number[] = [];
    const generator = new CloudGenerator({
      createWorker: () => null,
      computeSync: (request) => {
        clock += 7; // the compute is what advances the clock
        return fakeResult(request.id);
      },
      onResult: (_result, _request, elapsedMs) => {
        delivered.push(elapsedMs);
      },
      now: () => clock,
      defer: (task) => {
        clock += 100; // waiting for its turn is not computing
        task();
      },
    });

    generator.request(params());
    generator.generateSync(params());

    expect(delivered).toEqual([7, 7]);
  });
});

describe("CloudGenerator settle()", () => {
  it("resolves immediately when the generator is idle", async () => {
    const h = harness();

    await expect(h.generator.settle()).resolves.toBeUndefined();
  });

  it("called while a request is in flight resolves only after the result is delivered", async () => {
    const h = harness();
    const events: string[] = [];

    h.generator.request(params()); // A, in flight
    const waiter = h.generator.settle().then(() => events.push("settled"));

    h.deliverResult(fakeResult(1)); // delivers synchronously via onResult
    events.push("result");

    await waiter;

    expect(events).toEqual(["result", "settled"]);
  });

  it("does not resolve when the in-flight result arrives if a parked request posts as its successor", async () => {
    const h = harness();

    h.generator.request(params({ seed: 1 })); // A, in flight
    h.generator.request(params({ seed: 2 })); // B, parked

    let settled = false;
    h.generator.settle().then(() => {
      settled = true;
    });

    h.deliverResult(fakeResult(1)); // A's result; B posts as successor, not yet delivered
    await Promise.resolve();
    expect(settled).toBe(false);

    h.deliverResult(fakeResult(2)); // B's result; generator now fully idle
    await Promise.resolve();
    expect(settled).toBe(true);
  });

  it("without a worker, resolves only once the request has been computed and delivered", async () => {
    const h = harness("returns-null");
    let settled = false;

    h.generator.request(params());
    h.generator.settle().then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);

    h.runDeferred();
    await Promise.resolve();
    expect(settled).toBe(true);
  });

  it("resolves after the re-run delivery triggered by a worker error", async () => {
    const h = harness();

    h.generator.request(params({ seed: 1 })); // A, in flight

    let settled = false;
    h.generator.settle().then(() => {
      settled = true;
    });

    h.triggerError();
    h.runDeferred(); // re-runs A on the main thread and delivers it

    await Promise.resolve();
    expect(settled).toBe(true);
  });

  it("resolves all concurrent waiters", async () => {
    const h = harness();

    h.generator.request(params()); // in flight

    const settleA = h.generator.settle();
    const settleB = h.generator.settle();

    h.deliverResult(fakeResult(1));

    await expect(settleA).resolves.toBeUndefined();
    await expect(settleB).resolves.toBeUndefined();
  });
});

describe("CloudGenerator peekNextId", () => {
  it("names the id the next request will be stamped with", () => {
    const h = harness();

    const peeked = h.generator.peekNextId();
    h.generator.request(params());

    expect(h.posted[0].id).toBe(peeked);
  });

  it("every request posted after a peek satisfies id >= peeked — across request(), generateSync(), and parked successors", () => {
    const h = harness();

    const peeked = h.generator.peekNextId();
    h.generator.request(params()); // in flight
    h.generator.request(params()); // parks in pending
    h.generator.generateSync(params()); // sync path stamps too

    h.deliverResult(fakeResult(1)); // arrival would post the parked successor

    for (const request of [...h.posted, ...h.computeSyncCalls]) {
      expect(request.id).toBeGreaterThanOrEqual(peeked);
    }
    expect(h.generator.peekNextId()).toBeGreaterThan(peeked);
  });

  it("peeking never consumes an id", () => {
    const h = harness();

    h.generator.peekNextId();
    h.generator.peekNextId();
    h.generator.request(params());
    h.generator.request(params());
    h.deliverResult(fakeResult(1));

    // Ids stay dense: two requests take two consecutive ids despite the
    // peeks in front of them.
    expect(h.posted.map((r) => r.id)).toEqual([1, 2]);
  });
});

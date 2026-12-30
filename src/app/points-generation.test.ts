import {
  generateCloud,
  type CloudRequest,
  type CloudResult,
} from "../points/cloud-worker-core";
import { createPointsGeneration } from "./points-generation";
import { createPointsCloud } from "./points-cloud";
import { initialState } from "./state-initial";
import { presetLoadState } from "./preset-load";

function setup() {
  let state = {
    ...presetLoadState(initialState(false), "sierpinski"),
    numPoints: 64,
  };
  const posted: CloudRequest[] = [];
  let reply: (result: CloudResult) => void;
  let frame: (() => void) | undefined;
  const scene = { setColors: vi.fn(), setFourDColorSource: vi.fn() };
  const ui = { updateLabels: vi.fn(), setPointCount: vi.fn() };
  const cloud = createPointsCloud({
    state: () => state,
    ui,
    scene,
    byTransform: () => false,
  });
  const arrived = vi.fn((result: CloudResult, request: CloudRequest) => {
    cloud.land(request, result);
    if (result.fourD) cloud.applyFourDColor();
    else cloud.refreshStaleColors(request);
  });
  const generation = createPointsGeneration({
    state: () => state,
    markStale: cloud.markLandedPointCloudStale,
    customMeshWires: () => [],
    nowMs: () => 0,
    offline: () => false,
    prefersReducedMotion: () => false,
    raf: (cb) => {
      frame = cb;
      return 1;
    },
    caf: () => {
      frame = undefined;
    },
    createWorker: (onResult) => {
      reply = onResult;
      return { post: (r) => posted.push(r), terminate: vi.fn() };
    },
    computeSync: generateCloud,
    onResult: arrived,
  });
  return {
    cloud,
    generation,
    ui,
    scene,
    posted,
    arrived,
    frame: () => frame?.(),
    deliver: (i: number) => reply(generateCloud(posted[i])),
    author: (patch: Partial<typeof state>) => {
      state = { ...state, ...patch };
    },
  };
}
describe("the requested and displayed Points clouds", () => {
  it("holds the flat cloud until a lifted sample arrives, then replaces its support and bounds together", () => {
    const { generation: g, cloud, author, deliver, posted, scene } = setup();
    g.regenerate();
    deliver(0);
    const flat = cloud.flat;
    expect(flat).not.toBeNull();
    expect(cloud.attractorFramingBounds()).toBe(flat?.frameBounds);
    author({ depthLift: { w: 1 } });
    g.regenerate();
    expect(cloud.flat).toBe(flat);
    expect(cloud.fourD).toBe(false);
    expect(cloud.matchesAuthored).toBe(false);
    deliver(1);
    expect(cloud.flat).toBeNull();
    expect(cloud.fourD).toBe(true);
    expect(cloud.projected?.count).toBe(64);
    expect(cloud.support?.depthLift).toEqual({ w: 1 });
    expect(cloud.matchesAuthored).toBe(true);
    expect(scene.setFourDColorSource).toHaveBeenCalledOnce();
    expect(posted[1].fourD).toBe(true);
  });
  it("a late reply cannot mark the authored Depth lift current", () => {
    const { generation: g, cloud, author, deliver } = setup();
    g.regenerate();
    author({ depthLift: { z: 1 } });
    deliver(0);
    expect(cloud.matchesAuthored).toBe(false);
  });
  it("a color change in flight repaints the same flat sample without starting a new run", () => {
    const { generation: g, cloud, author, deliver, posted, scene } = setup();
    g.regenerate();
    author({ colorGamma: 2.75 });
    deliver(0);
    expect(cloud.matchesAuthored).toBe(true);
    expect(scene.setColors).toHaveBeenCalledOnce();
    expect(posted).toHaveLength(1);
  });
  it("a preset replacement retires the previous landing before its own first sample is posted", () => {
    const { generation: g, cloud, author, deliver, arrived, posted } = setup();
    g.regenerate(true, true);
    const previous = g.currentMorphSystem();
    author({ depthLift: { w: 1 } });
    g.regenerateReplaced(previous, false, 100, 123);
    deliver(0);
    expect(arrived).not.toHaveBeenCalled();
    expect(cloud.support).toBeNull();
    g.advance(50);
    deliver(1);
    expect(posted[1]).toMatchObject({ replaced: false, fit: false, seed: 123 });
    g.advance(100);
    deliver(2);
    expect(posted[2]).toMatchObject({
      replaced: true,
      fit: false,
      seed: 123,
      fourD: true,
    });
  });
  it("Undo in place discards a pending subject fit and cancels its scheduled edit", () => {
    const { generation: g, posted, frame } = setup();
    g.schedule(true);
    g.restore(false, false);
    frame();
    expect(posted).toHaveLength(1);
    expect(posted[0]).toMatchObject({ replaced: false, fit: false });
  });
  it("coalesced edits within the same document keep a subject fit exactly once", () => {
    const { generation: g, posted, frame, deliver } = setup();
    g.schedule(true);
    g.schedule();
    frame();
    deliver(0);
    g.regenerate();
    expect(posted.map((r) => r.fit)).toEqual([true, false]);
  });
});

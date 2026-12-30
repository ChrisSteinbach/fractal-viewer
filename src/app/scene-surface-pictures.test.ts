import { newStripJob, SETTLE_PACE } from "../surface/strip-job";
import { CardStandIn } from "../surface/strip-queue.fixture";
import { sceneWithSurface } from "./scene-surface.fixture";

it("restores the settled sequence once without retaining export arrays or advancing the live pass", () => {
  const scene = sceneWithSurface()["surface"];
  const live = scene.samples;
  live.start(8, true, 2, 2);
  live.folded(1, false);
  live.advance();
  live.presented();
  live.recordCensus({
    rays: 4,
    covered: 4,
    miss: 0,
    exhausted: 0,
    exhaustedIndices: [],
  });
  const mean = live.texture;
  const restore = scene.liftSettledSurface()!;
  expect(scene.samples).not.toBe(live);
  expect(scene.samples.census).toBeNull();
  expect(live.accum).toBeNull();
  scene.samples.start(3, false, 4, 4);
  const dispose = vi.fn();
  scene.samples.target.addEventListener("dispose", dispose);
  restore();
  restore();
  expect(dispose).toHaveBeenCalledOnce();
  expect(scene.samples).toBe(live);
  expect(scene.samples.texture).toBe(mean);
  expect(scene.samples.meanReady).toBe(true);
  expect(scene.samples.index).toBe(1);
  expect(scene.samples.taken).toBe(1);
  expect(scene.samples.total).toBe(8);
  expect(scene.samples.width).toBe(2);
  expect(scene.samples.jittered).toBe(true);
});

it("a second cleanup cannot dispose the restored live compute texture", () => {
  const scene = sceneWithSurface()["surface"];
  const live = scene.computePicture.upload(new Uint8Array(4), 1, 1, {
    background: null,
    metadataInSourceAlpha: true,
    blurOwed: 0.25,
  });
  const dispose = vi.fn();
  live.addEventListener("dispose", dispose);
  Reflect.set(scene, "representSurfaceComputeFrame", vi.fn());
  const restore = scene.liftSurfaceComputeFrame()!;
  restore();
  restore();
  expect(scene.computePicture.texture).toBe(live);
  expect(scene.computePicture.metadataInSourceAlpha).toBe(true);
  expect(scene.computePicture.blurOwed).toBe(0.25);
  expect(dispose).not.toHaveBeenCalled();
});

/** A picture of one pixel, on a card that dies while it draws it. */
function loseContextDuringLastStrip() {
  const scene = sceneWithSurface();
  const size = { width: 1, height: 1 };
  const card = new CardStandIn(size, () => 1);
  card.onDraw = () => {
    card.lost = true;
  };
  const owner = scene["surface"];
  Reflect.set(owner, "strips", card.queue);
  const unpriced = {
    priorMsPerPx: null,
    worstMsPerPx: 1,
    queueWorstMsPerPx: 1,
    maxStripPixels: undefined,
  };
  const job = newStripJob(size, unpriced, SETTLE_PACE);
  return { scene, owner, job };
}

it("discards a preview lost during its final strip without publishing a cost", () => {
  const { owner, job } = loseContextDuringLastStrip();
  owner.surfacePreviewJob = job;
  const before = owner.costs.previewMs;
  expect(owner.stepSurfacePreviewPass()).toBe("done");
  expect(owner.surfacePreviewJob).toBeNull();
  expect(owner.costs.previewMs).toBe(before);
});

it("retires a settle if the context dies between its last strip and presentation", () => {
  const { scene, owner, job } = loseContextDuringLastStrip();
  owner.surfaceStripJob = job;
  const retire = vi.fn();
  Reflect.set(owner, "retireStripJob", retire);
  const fold = vi.fn();
  Reflect.set(owner, "foldSurfaceSample", fold);
  expect(scene.surface.stepSurfaceSettle()).toBe(true);
  expect(scene.surface.surfaceSettleActive).toBe(false);
  expect(scene.surface.takeSurfaceSettleContextLost()).toBe(true);
  expect(scene.surface.takeSurfaceSettleContextLost()).toBe(false);
  expect(retire).toHaveBeenCalledOnce();
  expect(fold).not.toHaveBeenCalled();
  expect(scene.surface.surfaceRayCensus).toBeNull();
});

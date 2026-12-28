import {
  SurfaceComputePicture,
  SurfaceSamples,
} from "./surface-scene-pictures";
import { createStripPlanner } from "./strip-planner";
import { sceneWithSurface } from "./scene-surface.fixture";

it("publishes retained light only for a complete opacity round", () => {
  const samples = new SurfaceSamples();
  samples.start(4, true, 1, 1);
  samples.accum!.set([0.25, 0.5, 0.75]);
  expect(samples.folded(2, true)).toBe(false);
  expect(samples.light).toBeNull();
  expect(samples.advance()).toBe(false);
  expect(samples.folded(2, true)).toBe(true);
  expect(samples.light).not.toBeNull();
  expect(samples.taken).toBe(2);
});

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

it("replaces a compute texture on aspect change even when its byte count stays constant", () => {
  const picture = new SurfaceComputePicture();
  const options = {
    background: null,
    metadataInSourceAlpha: false,
    blurOwed: 1,
  };
  const image = new Uint8Array(8);
  const first = picture.upload(image, 1, 2, options);
  const dispose = vi.fn();
  first.addEventListener("dispose", dispose);
  expect(picture.upload(image, 1, 2, options)).toBe(first);
  expect(picture.upload(image, 2, 1, options)).not.toBe(first);
  expect(dispose).toHaveBeenCalledOnce();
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

function loseContextDuringLastStrip() {
  const scene = sceneWithSurface();
  const owner = scene["surface"];
  let lost = false;
  Reflect.set(scene, "renderer", {
    getContext: () => ({ isContextLost: () => lost }),
  });
  Reflect.set(owner, "collapseStripsSync", () => {
    lost = true;
    return false;
  });
  const job = owner.newStripJob(createStripPlanner(1, 1), null, Infinity);
  return { scene, owner, job };
}

it("refuses a Save PNG if the context dies during the final strip", async () => {
  const { owner, job } = loseContextDuringLastStrip();
  expect(await owner.drainStripsAsync(job, owner.samples.target, {})).toBe(
    "context-lost",
  );
});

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

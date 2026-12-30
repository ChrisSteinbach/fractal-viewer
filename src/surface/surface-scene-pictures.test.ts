import {
  SurfaceComputePicture,
  SurfaceSamples,
} from "./surface-scene-pictures";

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

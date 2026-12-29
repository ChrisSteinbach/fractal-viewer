import type { MeshSdfAtlas } from "../fractal/mesh-shapes";

/** The baked distances of mesh shapes, as every kernel of
 * `surfaceMeshSdfWgslSource` reads them. */
export function meshSdfTexture(
  device: GPUDevice,
  { width, height, depth, values }: MeshSdfAtlas,
): GPUTexture {
  const size = { width, height, depthOrArrayLayers: depth };
  const texture = device.createTexture({
    size,
    dimension: "3d",
    format: "r32float",
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  device.queue.writeTexture(
    { texture },
    values,
    {
      bytesPerRow: width * Float32Array.BYTES_PER_ELEMENT,
      rowsPerImage: height,
    },
    size,
  );
  return texture;
}

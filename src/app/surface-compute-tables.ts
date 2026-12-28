/**
 * The textures a compute session's kernels sample — the color ramps, the mesh
 * distances, the lit backdrop and their sampler — and what of them each frame
 * uploads. A ramp is uploaded when its version moves, the backdrop when its
 * image does.
 */

import { activeMeshSdfAtlas } from "../fractal/mesh-sdf-atlas-cache";
import type { MeshAssetId, MeshSdfAtlas } from "../fractal/mesh-shapes";
import {
  sampleTraceBackgroundImage,
  type TraceBackgroundImage,
} from "../fractal/surface-background-layer";
import { SurfaceComputeFrameSizeError } from "./surface-compute-raster";
import type { SurfaceComputeFrameSpec } from "./surface-compute-types";

const WHITE_LUT = new Uint8Array(256 * 4).fill(255);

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

/** The textures and sampler a session's kernels read, as create() makes
 * them. */
export interface SurfaceComputeTableTextures {
  lutTex: GPUTexture;
  /** Balloon-only LUT, allocated only for a target compiled with balloon. */
  balloonLutTex: GPUTexture | null;
  /** Mesh-only conservative R32F atlas at frozen binding 11. */
  meshSdfTex: GPUTexture | null;
  lutSamp: GPUSampler;
  /** Lighting-only full-image backdrop texture, initially a valid 1x1. */
  lightingBackgroundTex: GPUTexture | null;
}

/** Make a session's tables, every ramp white until a frame uploads its own. */
export function createSurfaceComputeTables(
  device: GPUDevice,
  gates: {
    balloon: boolean;
    /** The meshes the session's shapes read, or null for none. */
    meshIds: readonly MeshAssetId[] | null;
    lighting: boolean;
  },
): SurfaceComputeTableTextures {
  const ramp = (): GPUTexture => {
    const texture = device.createTexture({
      size: { width: 256, height: 1 },
      format: "rgba8unorm",
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    device.queue.writeTexture(
      { texture },
      WHITE_LUT,
      { bytesPerRow: 256 * 4 },
      { width: 256, height: 1 },
    );
    return texture;
  };
  const lutTex = ramp();
  const balloonLutTex = gates.balloon ? ramp() : null;
  const meshAtlas = gates.meshIds ? activeMeshSdfAtlas(gates.meshIds) : null;
  const meshSdfTex = meshAtlas ? meshSdfTexture(device, meshAtlas) : null;
  const lutSamp = device.createSampler({
    magFilter: "linear",
    minFilter: "linear",
    addressModeU: "clamp-to-edge",
    addressModeV: "clamp-to-edge",
  });
  const lightingBackgroundTex = gates.lighting
    ? device.createTexture({
        size: { width: 1, height: 1 },
        format: "rgba8unorm",
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
      })
    : null;
  if (lightingBackgroundTex) {
    device.queue.writeTexture(
      { texture: lightingBackgroundTex },
      new Uint8Array([0, 0, 0, 255]),
      { bytesPerRow: 4 },
      { width: 1, height: 1 },
    );
  }
  return {
    lutTex,
    balloonLutTex,
    meshSdfTex,
    lutSamp,
    lightingBackgroundTex,
  };
}

/** A live session's tables and what of them has been uploaded. */
export class SurfaceComputeTables {
  readonly lutTex: GPUTexture;
  readonly balloonLutTex: GPUTexture | null;
  readonly meshSdfTex: GPUTexture | null;
  readonly lutSamp: GPUSampler;
  private backgroundTex: GPUTexture | null;
  private backgroundSize: [number, number] = [1, 1];
  private uploadedBackground: TraceBackgroundImage | null = null;
  private uploadedLutVersion: number | null = null;
  private uploadedBalloonLutVersion: number | null = null;

  constructor(
    private readonly device: GPUDevice,
    textures: SurfaceComputeTableTextures,
    /** Authored lighting is compiled in: only then is a backdrop uploaded. */
    private readonly lighting: boolean,
  ) {
    this.lutTex = textures.lutTex;
    this.balloonLutTex = textures.balloonLutTex;
    this.meshSdfTex = textures.meshSdfTex;
    this.lutSamp = textures.lutSamp;
    this.backgroundTex = textures.lightingBackgroundTex;
  }

  /** The backdrop texture as it stands: replaced when its size changes. */
  get lightingBackgroundTex(): GPUTexture | null {
    return this.backgroundTex;
  }

  /** Bring the color ramps up to date. Returns the bytes it staged. */
  uploadRamps(spec: SurfaceComputeFrameSpec): number {
    let staged = 0;
    if (spec.lutVersion !== this.uploadedLutVersion) {
      this.device.queue.writeTexture(
        { texture: this.lutTex },
        // Re-wrapped: the spec's bytes are scene.ts's live texture data
        // (ArrayBufferLike-typed); 1KB per ramp change.
        spec.lut ? new Uint8Array(spec.lut) : WHITE_LUT,
        { bytesPerRow: 256 * 4 },
        { width: 256, height: 1 },
      );
      this.uploadedLutVersion = spec.lutVersion;
      staged += 256 * 4;
    }
    if (
      this.balloonLutTex &&
      spec.balloonLut &&
      (spec.balloonLutVersion ?? 0) !== this.uploadedBalloonLutVersion
    ) {
      this.device.queue.writeTexture(
        { texture: this.balloonLutTex },
        new Uint8Array(spec.balloonLut),
        { bytesPerRow: 256 * 4 },
        { width: 256, height: 1 },
      );
      this.uploadedBalloonLutVersion = spec.balloonLutVersion ?? 0;
      staged += 256 * 4;
    }
    return staged;
  }

  /** Called only inside the serialized frame span, after all earlier GPU
   * work unwound. Replacing a texture rebuilds the two bind groups that bind
   * it — the shade group and the frame seed's. Returns the bytes it staged
   * through `writeTexture` (0 when nothing changed), which count toward the
   * first fence group's staged-bytes bound. */
  uploadLightingBackground(
    image: TraceBackgroundImage | undefined,
    rebind: () => void,
  ): number {
    if (!image || !this.lighting) return 0;
    const previous = this.uploadedBackground;
    if (
      previous &&
      previous.width === image.width &&
      previous.height === image.height &&
      previous.revision === image.revision &&
      previous.rgba === image.rgba
    )
      return 0;
    // Reuse the shared image validator before allocation/upload.
    sampleTraceBackgroundImage(image, 0.5, 0.5);
    if (
      image.width > this.device.limits.maxTextureDimension2D ||
      image.height > this.device.limits.maxTextureDimension2D
    ) {
      throw new SurfaceComputeFrameSizeError(
        "Surface compute: lighting background exceeds the device texture limit",
      );
    }
    if (
      this.backgroundSize[0] !== image.width ||
      this.backgroundSize[1] !== image.height
    ) {
      this.backgroundTex?.destroy();
      this.backgroundTex = this.device.createTexture({
        size: { width: image.width, height: image.height },
        format: "rgba8unorm",
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
      });
      this.backgroundSize = [image.width, image.height];
      // Every group binding the texture is rebuilt over the same buffers.
      rebind();
    }
    if (!this.backgroundTex)
      throw new Error(
        "Surface compute: lighting background texture is missing",
      );
    this.device.queue.writeTexture(
      { texture: this.backgroundTex },
      new Uint8Array(image.rgba),
      { bytesPerRow: image.width * 4 },
      { width: image.width, height: image.height },
    );
    this.uploadedBackground = image;
    return image.rgba.byteLength;
  }
}

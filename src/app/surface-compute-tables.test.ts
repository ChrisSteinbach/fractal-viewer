import { SurfaceComputeFrameSizeError } from "./surface-compute-raster";
import {
  createSurfaceComputeTables,
  SurfaceComputeTables,
} from "./surface-compute-tables";
import type { SurfaceComputeFrameSpec } from "./surface-compute-types";

globalThis.GPUTextureUsage = {
  COPY_SRC: 0x01,
  COPY_DST: 0x02,
  TEXTURE_BINDING: 0x04,
  STORAGE_BINDING: 0x08,
  RENDER_ATTACHMENT: 0x10,
  TRANSIENT_ATTACHMENT: 0x20,
};

interface FakeTexture {
  size: GPUExtent3D;
  destroy: ReturnType<typeof vi.fn>;
}

function session(gates: { balloon: boolean; lighting: boolean }) {
  const textures: FakeTexture[] = [];
  const writes: FakeTexture[] = [];
  const device = {
    limits: { maxTextureDimension2D: 64 },
    queue: {
      writeTexture: (to: { texture: FakeTexture }) => writes.push(to.texture),
    },
    createTexture: (descriptor: GPUTextureDescriptor) => {
      const texture = { size: descriptor.size, destroy: vi.fn() };
      textures.push(texture);
      return texture;
    },
    createSampler: () => ({}),
  } as unknown as GPUDevice;
  const made = createSurfaceComputeTables(device, {
    balloon: gates.balloon,
    meshIds: null,
    lighting: gates.lighting,
  });
  const tables = new SurfaceComputeTables(device, made, gates.lighting);
  writes.length = 0;
  return { tables, textures, writes };
}

const spec = (
  extra: Partial<SurfaceComputeFrameSpec>,
): SurfaceComputeFrameSpec =>
  ({ lutVersion: 1, ...extra }) as SurfaceComputeFrameSpec;

const image = (width: number, revision = 1) => ({
  width,
  height: 2,
  revision,
  rgba: new Uint8Array(width * 2 * 4),
});

describe("createSurfaceComputeTables", () => {
  it("makes only the textures the session reads", () => {
    expect(session({ balloon: false, lighting: false }).textures).toHaveLength(
      1,
    );
    expect(session({ balloon: true, lighting: true }).textures).toHaveLength(3);
  });
});

describe("SurfaceComputeTables.uploadRamps", () => {
  it("uploads a ramp only when its version moves, and says what it staged", () => {
    const { tables, writes, textures } = session({
      balloon: true,
      lighting: false,
    });
    const balloonLut = new Uint8Array(256 * 4);
    expect(tables.uploadRamps(spec({ balloonLut }))).toBe(2048);
    expect(tables.uploadRamps(spec({ balloonLut }))).toBe(0);
    expect(tables.uploadRamps(spec({ lutVersion: 2, balloonLut }))).toBe(1024);
    expect(
      tables.uploadRamps(
        spec({ lutVersion: 2, balloonLut, balloonLutVersion: 3 }),
      ),
    ).toBe(1024);
    expect(writes).toEqual([
      textures[0],
      textures[1],
      textures[0],
      textures[1],
    ]);
  });
});

describe("SurfaceComputeTables.uploadLightingBackground", () => {
  it("replaces the texture only for a new size, and rebinds after", () => {
    const { tables, textures } = session({ balloon: false, lighting: true });
    const rebind = vi.fn();
    const first = tables.lightingBackgroundTex;
    expect(tables.uploadLightingBackground(image(4), rebind)).toBe(32);
    expect(tables.lightingBackgroundTex).not.toBe(first);
    expect(textures[1].destroy).toHaveBeenCalledTimes(1);
    expect(rebind).toHaveBeenCalledTimes(1);

    const second = tables.lightingBackgroundTex;
    const same = image(4, 2);
    expect(tables.uploadLightingBackground(same, rebind)).toBe(32);
    expect(tables.uploadLightingBackground(same, rebind)).toBe(0);
    expect(tables.lightingBackgroundTex).toBe(second);
    expect(rebind).toHaveBeenCalledTimes(1);
  });

  it("refuses an image past the texture limit, keeping the live texture", () => {
    const { tables, textures, writes } = session({
      balloon: false,
      lighting: true,
    });
    const live = tables.lightingBackgroundTex;
    expect(() => tables.uploadLightingBackground(image(65), () => {})).toThrow(
      SurfaceComputeFrameSizeError,
    );
    expect(tables.lightingBackgroundTex).toBe(live);
    expect(textures.every((t) => t.destroy.mock.calls.length === 0)).toBe(true);
    expect(writes).toEqual([]);
  });

  it("uploads nothing on a session without authored lighting", () => {
    const { tables, writes } = session({ balloon: false, lighting: false });
    expect(tables.uploadLightingBackground(image(4), () => {})).toBe(0);
    expect(writes).toEqual([]);
  });
});

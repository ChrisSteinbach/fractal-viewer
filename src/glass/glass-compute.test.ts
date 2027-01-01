import { vi } from "vitest";
import { glassQuality, glassShapeKey, glassStripRows } from "./glass-compute";
import { GlassDevice } from "./glass-device";
import type { GlassPicture } from "./glass-compute";
import { presetTransforms } from "../examples/presets-catalog";
import { rotationMatrix4 } from "../shape/affine4";

function fixture(fourD = false): GlassPicture {
  return {
    system: {
      fourD,
      transforms: presetTransforms(fourD ? "tesseract" : "menger"),
      finalTransform: null,
      symmetry: { order: 1, plane: "xy" },
    },
    ball: { center: [0, 0, 0, 0], radius: 1, extent: 1 },
    settings: { look: "colored" },
    pose: fourD ? { rotor: rotationMatrix4({ xw: 0.2 }), slice: 0 } : null,
    frame: {
      camera: {
        eye: [0, 0, 2],
        forward: [0, 0, -1],
        right: [1, 0, 0],
        up: [0, 1, 0],
        tanHalfFov: 0.5,
      },
      room: {
        center: [0, 0, 0],
        radius: 1,
        pattern: 1,
        background: { top: [1, 1, 1], bottom: [0, 0, 0] },
        shape: "linear",
        emission: 1,
        tileScale: 0.64,
      },
      width: 160,
      height: 140,
      tint: 2.2,
    },
    quality: glassQuality(fourD, false),
  };
}

describe("Glass frames", () => {
  it("retains a skin on camera, tint and surroundings edits", () => {
    const p = fixture();
    const before = glassShapeKey(p);
    p.frame.camera.eye = [1, 2, 3];
    p.frame.tint = 1;
    p.frame.room.pattern = -1;
    p.settings.colorStrength = 30;
    expect(glassShapeKey(p)).toEqual(before);
  });
  it("rebuilds for edits to a map, a plot lens, an orbit or a coating", () => {
    const before = glassShapeKey(fixture());
    for (const edit of [
      (p: GlassPicture) => {
        p.system.transforms[0].position[0] += 0.01;
      },
      (p: GlassPicture) => {
        p.system.finalTransform = p.system.transforms[0];
      },
      (p: GlassPicture) => {
        p.system.symmetry.order = 3;
      },
      (p: GlassPicture) => {
        p.settings.thickness = 9;
      },
      (p: GlassPicture) => {
        p.settings.smoothness = 30;
      },
      (p: GlassPicture) => {
        p.quality.points /= 2;
      },
    ]) {
      const p = fixture();
      edit(p);
      expect(glassShapeKey(p)).not.toBe(before);
    }
  });
  it("always rebuilds on a changed rotor or slice", () => {
    const p = fixture(true);
    const first = glassShapeKey(p);
    p.pose!.slice = 0.1;
    expect(glassShapeKey(p)).not.toBe(first);
    p.pose = { slice: 0, rotor: rotationMatrix4({ xw: 0.25 }) };
    expect(glassShapeKey(p)).not.toBe(first);
  });
  it("submits few rows until the card has shown its pace, then whole frames if it is fast", () => {
    const unknown = glassStripRows(1920, 0, false);
    expect(unknown).toBeLessThan(150);
    expect(glassStripRows(1920, 0, true)).toBe(8);
    // Ten thousand pixels a millisecond is a thirtieth of the desktop card.
    expect(glassStripRows(1920, 10000, false)).toBeLessThan(270);
    expect(glassStripRows(1920, 140000, false)).toBeGreaterThan(1080);
  });
  it("never submits much more than a full-HD frame at once, however easy the last view was", () => {
    const rows = glassStripRows(3840, 1e9, false);
    expect(rows * 3840).toBeLessThanOrEqual(2 ** 21);
    expect(glassStripRows(1920, 1e9, false)).toBeGreaterThanOrEqual(1080);
  });
  it("cuts strips at whole workgroups, so no row is drawn twice", () => {
    for (const pace of [0, 0.01, 7, 333, 98765])
      expect(glassStripRows(801, pace, false) % 8).toBe(0);
  });
});

function fakeDevice() {
  const destroy = vi.fn();
  let done!: () => void;
  const drained = {
    promise: new Promise<void>((resolve) => {
      done = resolve;
    }),
    resolve: () => done(),
  };
  const gpu = new GlassDevice(
    {
      lost: new Promise(() => undefined),
      addEventListener: vi.fn(),
      pushErrorScope: vi.fn(),
      popErrorScope: () => Promise.resolve(null),
      queue: { onSubmittedWorkDone: () => drained.promise, submit: vi.fn() },
      destroy,
    } as unknown as GPUDevice,
    false,
  );
  return { gpu, destroy, drained };
}
describe("Glass device lifecycle", () => {
  it("destroys an idle device immediately and only once", () => {
    const { gpu, destroy } = fakeDevice();
    gpu.destroy();
    gpu.destroy();
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it("waits for the final queue fence after interrupted work", async () => {
    const { gpu, destroy, drained } = fakeDevice();
    const running = gpu.job(() => Promise.resolve(1));
    gpu.destroy();
    await Promise.resolve();
    expect(destroy).not.toHaveBeenCalled();
    drained.resolve();
    await expect(running).rejects.toMatchObject({ name: "AbortError" });
    gpu.destroy();
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it("rejects overlapping readbacks instead of overwriting active uniforms", async () => {
    const { gpu, drained } = fakeDevice();
    const running = gpu.job(() => Promise.resolve(2));
    await expect(gpu.job(() => Promise.resolve(3))).rejects.toThrow(
      "Overlapping",
    );
    drained.resolve();
    await expect(running).resolves.toBe(2);
  });
});

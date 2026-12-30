import { buildSurfaceDE } from "../distance/surface-de-build";
import { defaultTransforms } from "../examples/presets-flakes";
import {
  realLightCopyDepth,
  realLightPasses,
  SurfaceComputeRealLight,
  surfaceComputeLensRows,
  type SurfaceComputeRealLightSession,
} from "./surface-compute-real-light";
import type { SurfaceComputeFrameSpec } from "./surface-compute-types";

const engines = vi.hoisted(
  () =>
    [] as {
      options: { balloon: boolean; mesh: boolean };
      prepare: ReturnType<typeof vi.fn>;
      release: ReturnType<typeof vi.fn>;
      destroy: ReturnType<typeof vi.fn>;
    }[],
);
vi.mock("./real-light-compute", () => ({
  REAL_LIGHT_CLIP_VIEWS: 8,
  RealLightCompute: class {
    readonly prepare = vi.fn(async () => {});
    readonly release = vi.fn();
    readonly destroy = vi.fn();
    constructor(
      _device: GPUDevice,
      readonly options: { balloon: boolean; mesh: boolean },
    ) {
      engines.push(this);
    }
  },
}));

describe("the light paths of a finished picture in real light", () => {
  const paths = (views: number, least: number, lens: boolean): number => {
    const { passesPerView, paths } = realLightPasses(views, least, lens);
    return views * passesPerView * paths;
  };

  it("are no more with a lens, but start from more places on it", () => {
    for (const samples of [4, 16])
      expect(paths(2 * samples, 16, true)).toBe(paths(samples, 16, false));
  });

  it("are as many as ever where a lens takes more places than samples ask for", () => {
    expect(paths(8, 16, true)).toBeGreaterThanOrEqual(paths(1, 16, false));
  });
});

describe("how deep real light's copy of a shape goes", () => {
  const de = buildSurfaceDE(defaultTransforms());

  it("stops a plain descent at pieces half a cell wide", () => {
    const coarse = realLightCopyDepth({ kind: "ifs", de }, 40, 0.5);
    const fine = realLightCopyDepth({ kind: "ifs", de }, 40, 0.001);
    expect(coarse).toBeLessThan(fine);
    expect(fine).toBeLessThan(40);
  });

  it("keeps the full depth of a shape whose levels are not all alike", () => {
    const scheduled = { ...de, schedule: {} } as unknown as typeof de;
    expect(realLightCopyDepth({ kind: "ifs", de: scheduled }, 40, 0.5)).toBe(
      40,
    );
  });
});

describe("surfaceComputeLensRows", () => {
  const spec = {
    camForward: [0, 0, -1],
    focusDepth: 2,
    height: 100,
    tracePixelEps: 1e-3,
  } as unknown as SurfaceComputeFrameSpec;

  it("needs no rows beyond the band's own without a lens", () => {
    expect(surfaceComputeLensRows(spec)).toBe(0);
  });

  it("needs rows on either side for a lens that blurs", () => {
    expect(surfaceComputeLensRows({ ...spec, lensBlur: 0.05 })).toBeGreaterThan(
      0,
    );
  });
});

describe("SurfaceComputeRealLight's engine", () => {
  const owner = (
    realLightSource: unknown,
  ): { real: SurfaceComputeRealLight } => {
    engines.length = 0;
    const session = {
      device: {},
      system: { realLightSource, target: { kind: "ifs" } },
      tables: { balloonLutTex: {}, meshSdfTex: null },
    } as unknown as SurfaceComputeRealLightSession;
    return { real: new SurfaceComputeRealLight(session) };
  };
  const source = vi.fn(() => ({ code: "shape", pieces: false }));

  it("is made once, by the first ask, and told what the session binds", () => {
    const { real } = owner(source);
    real.prepare(false);
    real.prepare(true);
    expect(engines).toHaveLength(1);
    expect(engines[0].options).toEqual({ balloon: true, mesh: false });
    expect(engines[0].prepare).toHaveBeenCalledTimes(2);
  });

  it("is never made for a shape with no real-light source", () => {
    const { real } = owner(null);
    real.prepare(false);
    real.release();
    real.destroy();
    expect(engines).toHaveLength(0);
  });

  it("is left alone by a release or a destroy before any ask", () => {
    const { real } = owner(source);
    real.release();
    real.destroy();
    expect(engines).toHaveLength(0);
  });

  it("is destroyed once when it failed, and replaced at the next ask", () => {
    const { real } = owner(source);
    real.prepare(false);
    real.discard();
    real.destroy();
    expect(engines[0].destroy).toHaveBeenCalledTimes(1);
    real.prepare(false);
    expect(engines).toHaveLength(2);
  });

  it("draws nothing and makes no engine for a superseded frame", async () => {
    engines.length = 0;
    const touched = vi.fn();
    const real = new SurfaceComputeRealLight({
      device: {},
      system: {
        realLightSource: source,
        opacityStates: { full: [{}], preview: [{}] },
        target: { kind: "ifs" },
      },
      tables: { uploadRamps: touched, uploadLightingBackground: touched },
    } as unknown as SurfaceComputeRealLightSession);
    const spec = { width: 4, height: 4 } as SurfaceComputeFrameSpec;
    await expect(real.picture(spec, {}, () => false)).resolves.toBeNull();
    expect(engines).toHaveLength(0);
    expect(touched).not.toHaveBeenCalled();
  });
});

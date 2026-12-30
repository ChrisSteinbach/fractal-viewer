import {
  surfaceComputeShadeParams,
  surfaceComputeRunParams,
  type SurfaceComputeShadeSession,
} from "./surface-compute-uniforms";
import type { SurfaceComputeFrameSpec } from "./surface-compute-types";

const spec = {
  width: 640,
  height: 360,
  camPos: [0, 0, 3],
  camForward: [0, 0, -1],
  invProjView: new Float32Array(16),
  tracePixelEps: 1e-3,
  maxDepth: 12,
  marchSteps: 200,
  acceptPixelEps: 0.001,
  contactRefineSteps: 0,
  fogDistance: 30,
  focusDepth: 3,
  lightDir: [0, 1, 0],
  colorSource: 0,
  colorSpeed: 0.5,
  lutVersion: 1,
  lut: null,
  lighting: { exposure: 1 },
} as unknown as SurfaceComputeFrameSpec;

const session = (
  extra: Partial<SurfaceComputeShadeSession> = {},
): SurfaceComputeShadeSession => ({
  lighting: false,
  balloonPalette: false,
  floorPattern: false,
  ...extra,
});

describe("surfaceComputeRunParams", () => {
  it("carries the dispatch's own item count and steps beside the frame's", () => {
    const run = surfaceComputeRunParams(spec, 128, 7);
    expect(run.itemCount).toBe(128);
    expect(run.stepsThisPass).toBe(7);
  });

  it("is the same for every dispatch of a frame but for those two", () => {
    const {
      itemCount: _a,
      stepsThisPass: _b,
      ...one
    } = surfaceComputeRunParams(spec, 128, 7);
    const {
      itemCount: _c,
      stepsThisPass: _d,
      ...other
    } = surfaceComputeRunParams(spec, 64, 1);
    expect(other).toEqual(one);
  });
});

describe("surfaceComputeShadeParams", () => {
  const shade = (gates: Partial<SurfaceComputeShadeSession>) =>
    surfaceComputeShadeParams(
      session(gates),
      spec,
      [0.25, 0.75],
      undefined,
      undefined,
    );

  it("aims the sample it is given", () => {
    expect(shade({}).pixelJitter).toEqual([0.25, 0.75]);
  });

  it("carries the balloon palette flag only when the ramp is allocated and the frame asks", () => {
    const asked = {
      ...spec,
      balloon: {},
      balloonLut: new Uint8Array(1024),
    } as unknown as SurfaceComputeFrameSpec;
    const flag = (balloonPalette: boolean): boolean | undefined =>
      surfaceComputeShadeParams(
        session({ balloonPalette }),
        asked,
        [0.5, 0.5],
        undefined,
        undefined,
      ).balloonPalette;
    expect(flag(false)).toBeFalsy();
    expect(flag(true)).toBe(true);
    expect(shade({ balloonPalette: true }).balloonPalette).toBeFalsy();
  });
});

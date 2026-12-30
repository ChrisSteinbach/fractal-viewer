import {
  DEFAULT_SURFACE_LIGHTING,
  surfaceLightingLanes,
  surfaceLightingRuntime,
} from "../look/surface-lighting";
import {
  packSurfaceGpuShade,
  type SurfaceGpuShadeParams,
} from "./surface-de-gpu-shade";
import { surfaceDeKernelWgsl } from "./surface-de-gpu";
import { SURFACE_GPU_SHADE_LIGHTING_BYTES } from "./surface-de-gpu-layout";

const shade: SurfaceGpuShadeParams = {
  invProjView: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
  lightDir: [0, 1, 0],
  ambient: 0.2,
  bgTop: [0.1, 0.2, 0.3],
  bgBottom: [0.01, 0.02, 0.03],
  colorSpeed: 0.5,
  tracePixelEps: 0.001,
  colorSource: 0,
  shadowSteps: 32,
  aoTaps: 5,
  dither: false,
  bgOffset: [0, 0],
  bgExtent: [80, 60],
  bgCenter: [0.5, 0.5],
  bgScale: [1, 1],
  bgShape: 0,
};

describe("Surface lighting append-only wire and compile gate", () => {
  it("preserves the full legacy and pattern prefixes before appending lighting", () => {
    for (const patternCalibration of [
      undefined,
      [0.1, 2, 0.3, 4] as [number, number, number, number],
    ]) {
      const legacy = packSurfaceGpuShade({ ...shade, patternCalibration });
      const next = packSurfaceGpuShade({
        ...shade,
        patternCalibration,
        lighting: DEFAULT_SURFACE_LIGHTING,
      });
      expect(next.byteLength).toBe(384);
      expect(SURFACE_GPU_SHADE_LIGHTING_BYTES).toBe(384);
      expect(new Uint8Array(next, 0, legacy.byteLength)).toEqual(
        new Uint8Array(legacy),
      );
      expect(new Float32Array(next, 240)).toEqual(
        surfaceLightingLanes(DEFAULT_SURFACE_LIGHTING),
      );
    }
  });

  it("packs the runtime budget lane without moving an authored one", () => {
    const packed = packSurfaceGpuShade({
      ...shade,
      lighting: DEFAULT_SURFACE_LIGHTING,
      lightingRuntime: surfaceLightingRuntime({
        dimension: 4,
        boundingRadius: 1,
        sampleIndex: 7,
      }),
    });
    // Lane 8 is the last one: one surface sample, 4D's 256 shadow steps,
    // the pass index the per-pixel seed reads, and a spare word.
    expect(Array.from(new Float32Array(packed, 240 + 8 * 16, 4))).toEqual([
      1, 256, 7, 0,
    ]);
    // Lane 6's authored ambient/specular is where it always was (f32).
    expect(Array.from(new Float32Array(packed, 240 + 6 * 16, 4))).toEqual(
      Array.from(
        new Float32Array([
          ...DEFAULT_SURFACE_LIGHTING.ambient,
          DEFAULT_SURFACE_LIGHTING.specular,
        ]),
      ),
    );
  });

  it.each([
    "affine",
    "fold",
    "affine4",
    "fold4",
    "escape",
    "escape4",
    "bulb",
  ] as const)(
    "keeps %s legacy shaders literal and adds transport only to shade",
    (core) => {
      for (const mode of ["eval", "march", "shade"] as const) {
        const base = {
          mode,
          core,
          width: 4,
          workgroupSize: 32,
          sharedFrontier: false,
          bnbStage2: false,
        };
        const absent = surfaceDeKernelWgsl(base);
        expect(surfaceDeKernelWgsl({ ...base, lighting: false })).toBe(absent);
        const lit = surfaceDeKernelWgsl({ ...base, lighting: true });
        if (mode !== "shade") expect(lit).toBe(absent);
        else {
          expect(lit).toContain("colorOut: array<vec4f>");
          expect(lit).toContain("cinematic: array<vec4f, 9>");
          expect(lit).toContain("@binding(12) var cinematicBackgroundTex");
          expect(lit).toContain("return surfaceDE(p, 0.0, u32(workIndex))");
        }
      }
    },
  );

  it.each(["fold", "fold4"] as const)(
    "gives %s lit hits and the floor the classic occlusion and fog",
    (core) => {
      const lit = surfaceDeKernelWgsl({
        mode: "shade",
        core,
        width: 4,
        workgroupSize: 32,
        sharedFrontier: false,
        bnbStage2: false,
        lighting: true,
        groundPlane: true,
      });
      // The lit entry copies the classic hit AO probe and fog term and the
      // floor's contact occlusion and fog: two of each.
      const entry = lit.slice(lit.lastIndexOf("fn shadeRays("));
      expect(entry.match(/1\.0 - 0\.85 \* occ \/ norm/g)).toHaveLength(2);
      expect(entry.match(/\* params\.fogDensity \//g)).toHaveLength(2);
    },
  );
});

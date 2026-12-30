import { defaultTransforms } from "../examples/presets-flakes";
import { buildSurfaceDE } from "../distance/surface-de-build";
import { buildSurfaceDE4 } from "../distance/surface-de-build-4d";
import type { Transform } from "../shape/types";
import {
  SURFACE_COMPUTE_COVER_HIT_CEILING_MS,
  SURFACE_COMPUTE_INITIAL_RAY_STEP_US,
  SURFACE_COMPUTE_SHADE_DISPATCH_CEILING_MS,
} from "./surface-compute-batches";
import {
  surfaceComputeFrameChoices,
  surfaceComputeFrameLighting,
  surfaceComputeSlabPipeline,
} from "./surface-compute-frame-choices";
import type { SurfaceComputeAnyTarget } from "./surface-compute-target";
import type { SurfaceComputeFrameSpec } from "./surface-compute-types";

const affine: SurfaceComputeAnyTarget = {
  kind: "ifs",
  de: buildSurfaceDE(defaultTransforms()),
};

const folds = (type: "spherefold" | "mandelbox"): Transform[] =>
  Array.from({ length: 4 }, (_, id) => ({
    id,
    position: [0.1 * id, 0, 0],
    rotation: [0, 0, 0],
    scale: [0.1, 0.1, 0.1],
    variations: [{ type, weight: 1 }],
  }));

const spec = (extra: Partial<SurfaceComputeFrameSpec> = {}) =>
  ({ ...extra }) as SurfaceComputeFrameSpec;

const rig = {
  lights: [],
  ambient: [0, 0, 0],
  specular: 0,
  roughness: 0.5,
} as SurfaceComputeFrameSpec["lighting"];

const thick = {
  view4: { sliceHalfW: 0.1 },
} as unknown as Partial<SurfaceComputeFrameSpec>;

describe("surfaceComputeFrameLighting", () => {
  it("refuses a lit frame on a session compiled without lighting", () => {
    expect(() =>
      surfaceComputeFrameLighting(affine, spec({ lighting: rig }), false, 0),
    ).toThrow("lighting presence must match");
  });

  it("refuses an unlit frame on a lit session", () => {
    expect(() => surfaceComputeFrameLighting(affine, spec(), true, 0)).toThrow(
      "lighting presence must match",
    );
  });

  it("gives an unlit frame neither lighting nor a runtime", () => {
    expect(surfaceComputeFrameLighting(affine, spec(), false, 3)).toEqual({
      lighting: undefined,
      runtime: undefined,
    });
  });

  it("advances the runtime's sample index by the pass of the job", () => {
    const { runtime } = surfaceComputeFrameLighting(
      affine,
      spec({
        lighting: rig,
        lightingRuntime: {
          sampleIndex: 5,
        } as SurfaceComputeFrameSpec["lightingRuntime"],
      }),
      true,
      2,
    );
    expect(runtime?.sampleIndex).toBe(7);
  });
});

describe("surfaceComputeFrameChoices", () => {
  it("asks for the slab kernels only for a slice with thickness", () => {
    expect(surfaceComputeFrameChoices(affine, spec()).slabFrame).toBe(false);
    expect(surfaceComputeFrameChoices(affine, spec(thick)).slabFrame).toBe(
      true,
    );
  });

  it("aims a thick frame of a fold set at the cover ceiling", () => {
    const fold4: SurfaceComputeAnyTarget = {
      kind: "ifs4",
      de: buildSurfaceDE4(folds("spherefold")),
    };
    expect(surfaceComputeFrameChoices(fold4, spec(thick)).hitCeilingMs).toBe(
      SURFACE_COMPUTE_COVER_HIT_CEILING_MS,
    );
    expect(surfaceComputeFrameChoices(fold4, spec()).hitCeilingMs).toBe(
      SURFACE_COMPUTE_SHADE_DISPATCH_CEILING_MS,
    );
  });

  it("starts an affine system's first march slice from the base prior", () => {
    expect(surfaceComputeFrameChoices(affine, spec()).initialRayStepUs).toBe(
      SURFACE_COMPUTE_INITIAL_RAY_STEP_US,
    );
  });

  it("starts a balloon frame from twice the prior", () => {
    const balloon = { ...affine, balloon: true } as SurfaceComputeAnyTarget;
    expect(surfaceComputeFrameChoices(balloon, spec()).initialRayStepUs).toBe(
      2 * SURFACE_COMPUTE_INITIAL_RAY_STEP_US,
    );
  });

  it("scales a 4D mandelbox system's prior by its wider branch fan", () => {
    const box4: SurfaceComputeAnyTarget = {
      kind: "ifs4",
      de: buildSurfaceDE4(folds("mandelbox")),
    };
    expect(surfaceComputeFrameChoices(box4, spec()).initialRayStepUs).toBe(
      (SURFACE_COMPUTE_INITIAL_RAY_STEP_US * 243) / 27,
    );
  });
});

describe("surfaceComputeSlabPipeline", () => {
  it("takes the slab-free twin for a frame without thickness", () => {
    expect(surfaceComputeSlabPipeline(false, "full", "free")).toBe("free");
  });

  it("takes the full kernel for a thick frame", () => {
    expect(surfaceComputeSlabPipeline(true, "full", "free")).toBe("full");
  });

  it("takes the full kernel where a session has no twin", () => {
    expect(surfaceComputeSlabPipeline(false, "full", null)).toBe("full");
  });
});

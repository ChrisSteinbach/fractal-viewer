import { SURFACE_FOLD_BEAM_WIDTH } from "../../bounds/surface-de-state";
import { analyzeSurfaceSystem } from "../../bounds/surface-de-prepare";
import { buildSurfaceDE } from "../../distance/surface-de-build";
import { deHasFolds } from "../../distance/surface-de-query";
import { surfaceDeKernelWgsl } from "../../distance/surface-de-gpu";
import { analyzeSurfaceSystem4 } from "../../bounds/surface-de-prepare-4d";
import { buildSurfaceDE4 } from "../../distance/surface-de-build-4d";
import { deHasFolds4 } from "../../distance/surface-de-query-4d";
import {
  surfaceRootHiddenEdgeFree,
  surfaceRootHiddenFixtures,
  surfaceRootHiddenKernelSpec,
  surfaceRootHiddenLift,
  surfaceRootHiddenTeeth,
  surfaceRootVisibleTwin,
} from "./root-hidden";

const FLAT = { order: 1, plane: "xz" } as const;

describe("root-visibility bench fixtures", () => {
  it.each(surfaceRootHiddenFixtures())(
    "$name is marchable and hides something in both dimensions",
    ({ transforms, symmetry = FLAT, options = {} }) => {
      const lifted = surfaceRootHiddenLift(transforms);
      const band = options.condensationDepthBand;
      const schedule = options.schedule ?? null;
      expect(
        analyzeSurfaceSystem(transforms, null, schedule, symmetry, band).status,
      ).not.toBe("ineligible");
      expect(
        analyzeSurfaceSystem4(lifted, null, schedule, symmetry, band).status,
      ).not.toBe("ineligible");
      for (const de of [
        buildSurfaceDE(transforms, null, symmetry, options),
        buildSurfaceDE4(lifted, null, symmetry, options),
      ])
        expect(surfaceRootHiddenKernelSpec(de).rootHidden).toBe(true);
    },
  );

  it("covers both cores, a schedule, a band, a graph and an emitter", () => {
    const des = surfaceRootHiddenFixtures().map((f) =>
      buildSurfaceDE(f.transforms, null, f.symmetry ?? FLAT, f.options ?? {}),
    );
    const des4 = surfaceRootHiddenFixtures().map((f) =>
      buildSurfaceDE4(
        surfaceRootHiddenLift(f.transforms),
        null,
        f.symmetry ?? FLAT,
        f.options ?? {},
      ),
    );
    expect(des.some(deHasFolds)).toBe(true);
    expect(des4.some(deHasFolds4)).toBe(true);
    expect(des.some((de) => de.schedule && de.condensation)).toBe(true);
    expect(des.some((de) => de.chaos)).toBe(true);
    expect(
      des.some((de) => de.condensation?.emitters.some((e) => e.rootHidden)),
    ).toBe(true);
  });

  it("crowds a closed band on both fold cores, with and without a schedule", () => {
    const banded = surfaceRootHiddenFixtures().filter(({ name }) =>
      name.startsWith("rootHiddenFoldBand"),
    );
    expect(banded.map((f) => (f.options?.schedule ? 1 : 0))).toEqual([0, 1]);
    for (const { transforms, symmetry = FLAT, options = {} } of banded) {
      for (const [core, de] of [
        ["fold", buildSurfaceDE(transforms, null, symmetry, options)],
        [
          "fold4",
          buildSurfaceDE4(
            surfaceRootHiddenLift(transforms),
            null,
            symmetry,
            options,
          ),
        ],
      ] as const) {
        // One level short of the band at the root: the expansion's own case.
        expect(
          de.condensation!.depthBand.minDepth + (de.schedule?.depth ?? 0),
        ).toBe(2);
        expect(
          surfaceDeKernelWgsl({
            mode: "eval",
            core,
            width: SURFACE_FOLD_BEAM_WIDTH,
            workgroupSize: 64,
            sharedFrontier: false,
            bnbStage2: false,
            ...surfaceRootHiddenKernelSpec(de),
          }),
        ).toContain("best = condensationExpandStamps(evQ");
      }
    }
  });

  it("crowds a plain kaleidoscope past two sectors, band closed and open", () => {
    const banded = surfaceRootHiddenFixtures().filter(({ name }) =>
      /^rootHiddenKaleido.*Band$/.test(name),
    );
    expect(
      banded.map((f) => f.options?.condensationDepthBand?.maxDepth),
    ).toEqual([2, undefined]);
    for (const { transforms, symmetry = FLAT, options = {} } of banded) {
      for (const [core, de] of [
        ["affine", buildSurfaceDE(transforms, null, symmetry, options)],
        [
          "affine4",
          buildSurfaceDE4(
            surfaceRootHiddenLift(transforms),
            null,
            symmetry,
            options,
          ),
        ],
      ] as const) {
        expect(de.symmetry.order).toBeGreaterThan(2);
        expect(de.condensation!.depthBand.minDepth).toBe(2);
        expect(
          surfaceDeKernelWgsl({
            mode: "eval",
            core,
            width: 4,
            workgroupSize: 64,
            sharedFrontier: false,
            bnbStage2: false,
            ...surfaceRootHiddenKernelSpec(de),
          }),
        ).toContain("best = condensationExpandStamps(eQ");
      }
    }
  });

  it("refuses to spec a kernel for a system with nothing hidden", () => {
    const [{ transforms }] = surfaceRootHiddenFixtures();
    const de = buildSurfaceDE(
      surfaceRootVisibleTwin(transforms),
      null,
      FLAT,
      {},
    );
    expect(() => surfaceRootHiddenKernelSpec(de)).toThrow(/hides nothing/);
  });

  it("counts only the queries the gate moves past the tolerance", () => {
    expect(surfaceRootHiddenTeeth([1, 1, 1], [1, 1.05, 2], () => 0.02)).toBe(1);
  });

  it("excludes a query one lifted rounding step from a jump, and no other", () => {
    const jump = (p: readonly number[]): number =>
      p[0] + p[1] > 1.05 + 2e-8 ? 1 : 0;
    const at = (x: number): boolean =>
      surfaceRootHiddenEdgeFree([x, 0.05, 0], 0, 0.01, jump);
    expect(at(1)).toBe(false);
    expect(at(0.9)).toBe(true);
  });
});

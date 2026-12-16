import {
  analyzeSurfaceSystem,
  buildSurfaceDE,
  deHasFolds,
} from "../../fractal/surface-de";
import {
  analyzeSurfaceSystem4,
  buildSurfaceDE4,
  deHasFolds4,
} from "../../fractal/surface-de-4d";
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

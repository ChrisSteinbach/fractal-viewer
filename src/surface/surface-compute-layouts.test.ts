import {
  surfaceComputeMarchLayoutEntries,
  surfaceComputeSeedLayoutEntries,
  surfaceComputeShadeLayoutEntries,
  type SurfaceComputeLayoutGates,
} from "./surface-compute-layouts";

vi.stubGlobal("GPUShaderStage", { COMPUTE: 4 });

const none: SurfaceComputeLayoutGates = {
  mesh: false,
  balloon: false,
  lighting: false,
  optics: false,
  chunkedTransport: false,
  transportLog: false,
};
const bindings = (entries: GPUBindGroupLayoutEntry[]): number[] =>
  entries.map((entry) => entry.binding);

describe("the march kernel's bindings", () => {
  it("are the six of a classic session", () => {
    expect(bindings(surfaceComputeMarchLayoutEntries(none))).toEqual([
      0, 1, 2, 3, 4, 5,
    ]);
  });

  it("add the mesh distances at 11", () => {
    expect(bindings(surfaceComputeMarchLayoutEntries({ mesh: true }))).toEqual([
      0, 1, 2, 3, 4, 5, 11,
    ]);
  });
});

describe("the shade kernel's bindings", () => {
  const shade = (gates: Partial<SurfaceComputeLayoutGates>): number[] =>
    bindings(surfaceComputeShadeLayoutEntries({ ...none, ...gates }));

  it("are the ten of a classic session", () => {
    expect(shade({})).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it("add the backdrop at 12, the balloon ramp at 10 and the mesh at 11", () => {
    expect(shade({ lighting: true, balloon: true, mesh: true })).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 12, 10, 11,
    ]);
  });

  it("add the optics three, then the continuation's slot and log", () => {
    expect(shade({ optics: true }).slice(10)).toEqual([13, 14, 15]);
    expect(shade({ optics: true, chunkedTransport: true }).slice(10)).toEqual([
      13, 14, 15, 16,
    ]);
    expect(
      shade({
        optics: true,
        chunkedTransport: true,
        transportLog: true,
      }).slice(10),
    ).toEqual([13, 14, 15, 16, 19, 20]);
  });

  it("compile no continuation binding without the optics gate", () => {
    expect(shade({ chunkedTransport: true, transportLog: true })).toEqual(
      shade({}),
    );
  });
});

describe("the frame seed's bindings", () => {
  it("add the transport records with optics and the backdrop when lit", () => {
    expect(bindings(surfaceComputeSeedLayoutEntries(none))).toEqual([
      0, 3, 4, 6, 9,
    ]);
    expect(
      bindings(
        surfaceComputeSeedLayoutEntries({ lighting: true, optics: true }),
      ),
    ).toEqual([0, 3, 4, 6, 9, 14, 8, 12]);
  });
});

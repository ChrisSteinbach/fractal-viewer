import { buildSurfaceDE } from "./surface-de-build";
import { surfaceHasRootOpacity } from "../look/surface-opacity";
import { buildSurfaceDE4 } from "./surface-de-build-4d";
import {
  packSurfaceGpuMaps,
  packSurfaceGpuMaps4,
  writeSurfaceGpuRootHidden,
} from "./surface-de-gpu-maps";
import {
  SURFACE_GPU_MAP4_VEC4,
  SURFACE_GPU_MAP_VEC4,
} from "./surface-de-gpu-layout";
import { surfaceDeKernelWgsl } from "./surface-de-gpu";
import type { SurfaceGpuKernelOptions } from "./surface-de-gpu-options";
import type { SymmetryParams, Transform } from "../shape/types";

// The GPU half of root visibility (surface-de-root-hidden.test.ts pins the
// CPU oracle): the flag's lane on the frozen map records, and the kernel arm
// that reads it. `bench:surface` pins the values the arm computes.

const SYMMETRY: SymmetryParams = { order: 1, plane: "xy" };

function map(id: number, patch: Partial<Transform> = {}): Transform {
  return {
    id,
    position: [0.4 * id - 0.4, 0.2 * id, 0.1],
    rotation: [0.1 * id, 0.2, 0.3],
    scale: [0.4, 0.4, 0.4],
    ...patch,
  };
}

const SPHERE = {
  parts: [
    {
      primitive: { kind: "sphere" as const, radius: 0.5 },
      combine: "union" as const,
    },
  ],
};

/** Two maps and one emitter; `opacity` lands on map 1 and the emitter. */
function system(opacity?: number): Transform[] {
  const patch = opacity === undefined ? {} : { opacity };
  return [map(0), map(1, patch), map(2, { emitter: SPHERE, ...patch })];
}

/** The kernel options every case shares. */
const KERNEL = {
  width: 4,
  workgroupSize: 64,
  sharedFrontier: false,
  bnbStage2: false,
} as const;

const DIMENSIONS = [
  {
    name: "3D",
    pack: (t: Transform[]) =>
      new Float32Array(
        packSurfaceGpuMaps(buildSurfaceDE(t, null, SYMMETRY, {})),
      ),
    stride: SURFACE_GPU_MAP_VEC4 * 4,
    lane: 21,
    core: "affine" as const,
    foldCore: "fold" as const,
    read: "p1.y",
  },
  {
    name: "4D",
    pack: (t: Transform[]) =>
      new Float32Array(
        packSurfaceGpuMaps4(buildSurfaceDE4(t, null, SYMMETRY, {})),
      ),
    stride: SURFACE_GPU_MAP4_VEC4 * 4,
    lane: 30,
    core: "affine4" as const,
    foldCore: "fold4" as const,
    read: "p1.z",
  },
];

describe.each(DIMENSIONS)("root visibility on the $name map wire", (dim) => {
  it("flags the hidden map and the hidden emitter, and no other record", () => {
    const wire = dim.pack(system(0));
    const flags = [0, 1, 2].map((r) => wire[r * dim.stride + dim.lane]);
    expect(flags).toEqual([0, 1, 1]);
  });

  it("changes no other float of the buffer", () => {
    const hidden = dim.pack(system(0));
    const shown = dim.pack(system());
    const changed = [...hidden.keys()].filter((i) => hidden[i] !== shown[i]);
    expect(hidden.length).toBe(shown.length);
    expect(changed).toEqual([dim.stride + dim.lane, 2 * dim.stride + dim.lane]);
  });

  it("switches an already packed buffer between the two pictures", () => {
    const wire = dim.pack(system());
    const dimension = dim.name === "3D" ? 3 : 4;
    writeSurfaceGpuRootHidden(wire, [false, true, true], dimension);
    expect(wire).toEqual(dim.pack(system(0)));
    writeSurfaceGpuRootHidden(wire, [false, false, false], dimension);
    expect(wire).toEqual(dim.pack(system()));
  });

  it("packs a fractional opacity as the opaque bytes", () => {
    expect(dim.pack(system(0.4))).toEqual(dim.pack(system()));
  });
});

describe.each(DIMENSIONS)("root visibility in the $name kernels", (dim) => {
  const emitters = buildSurfaceDE(system(0), null, SYMMETRY, {}).condensation!
    .emitters;
  const variants: [string, Partial<SurfaceGpuKernelOptions>][] = [
    ["affine", {}],
    ["fold", { core: dim.foldCore }],
    ["schedule", { schedule: { mapCount: 2, scheduleMapCount: 1 } }],
    ["chaos", { chaos: { activeStateCount: 2, predecessorMasks: [3, 1] } }],
  ];

  it.each(variants)(
    "leaves the %s source byte-identical when the option is off",
    (_name, options) => {
      const base = {
        ...KERNEL,
        mode: "shade",
        core: dim.core,
        ...options,
      } as const;
      expect(surfaceDeKernelWgsl({ ...base, rootHidden: false })).toBe(
        surfaceDeKernelWgsl(base),
      );
    },
  );

  it.each(variants)(
    "gates every map loop of the %s descents when the option is on",
    (_name, options) => {
      const base = {
        ...KERNEL,
        mode: "shade",
        core: dim.core,
        rootHidden: true,
        ...options,
      } as const;
      const source = surfaceDeKernelWgsl(base);
      // One loop outside the gate is admitted: a certificate's, which reads
      // the level below its candidate and so cannot reach the root without
      // a schedule prefix.
      const loops = source.split(/for \(var j = /).slice(1);
      const ungated = loops.filter(
        (body) => !body.slice(0, 220).includes("if (rootHides(j, depth"),
      );
      expect(loops.length).toBeGreaterThan(1);
      expect(ungated.length).toBe(
        options.schedule !== undefined || options.core !== undefined ? 0 : 1,
      );
      expect(source).toContain(`maps[j].${dim.read} != 0.0`);
    },
  );

  it("reads the schedule's last B level as the root of A", () => {
    const base = {
      ...KERNEL,
      mode: "march",
      core: dim.core,
      rootHidden: true,
    } as const;
    expect(surfaceDeKernelWgsl(base)).toContain("return depth == 0u && maps");
    expect(
      surfaceDeKernelWgsl({
        ...base,
        schedule: { mapCount: 2, scheduleMapCount: 1 },
      }),
    ).toContain("return depth == params.scheduleDepth && maps");
  });

  it("skips a hidden emitter only in the root condensation term", () => {
    const source = surfaceDeKernelWgsl({
      ...KERNEL,
      mode: "march",
      core: dim.core,
      rootHidden: true,
      condensation: { mapCount: 2, emitters },
    });
    expect(source).toContain(`if (atRoot && m.${dim.read} != 0.0)`);
    expect(source).toContain("depth == 0u)");
  });
});

describe("root visibility refusals", () => {
  it.each(["escape", "bulb", "escape4"] as const)(
    "refuses the %s core, which descends no maps",
    (core) => {
      expect(() =>
        surfaceDeKernelWgsl({
          ...KERNEL,
          mode: "march",
          core,
          rootHidden: true,
        }),
      ).toThrow(/root visibility/);
    },
  );

  it("reads the flag off plain data, as a posted estimator carries it", () => {
    const hidden = buildSurfaceDE(system(0), null, SYMMETRY, {});
    const shown = buildSurfaceDE(system(undefined), null, SYMMETRY, {});
    expect(surfaceHasRootOpacity(structuredClone(hidden))).toBe(true);
    expect(surfaceHasRootOpacity(shown)).toBe(false);
  });
});

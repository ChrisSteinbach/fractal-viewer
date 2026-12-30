import { buildEscapeDE } from "../distance/escape-de";
import { buildSurfaceDE } from "../distance/surface-de-build";
import { buildSurfaceDE4 } from "../distance/surface-de-build-4d";
import type { ShapeSpec, SymmetryParams, Transform } from "../shape/types";
import { resolveTiling } from "../shape/tiling";
import type { Vec3 } from "../shape/vec";
import { createSurfaceMaterial } from "./surface-material";
import {
  retargetSurfaceSystem,
  setSurfaceSystem,
} from "./surface-material-ifs-system";
import { setEscapeSystem } from "./surface-material-escape-system";
import { setSurfaceBalloon } from "./surface-material-scene";
import {
  setSurfaceRootHidden,
  surfaceOpacityStatesOf,
} from "./surface-material-present";
import { surfaceFragmentFor } from "./surface-material-assembler";
import { createSurfaceMaterial4 } from "./surface-material-4d";
import {
  retargetSurfaceSystem4,
  setSurfaceRootHidden4,
  setSurfaceSystem4,
} from "./surface-material-4d-system";
import { surface4FragmentFor } from "./surface-material-4d-assembler";

// The GLSL half of root visibility: the SURFACE_HIDDEN arm, its flags on the
// per-slot wire, and which edits regenerate the program. The CPU oracle is
// src/distance/surface-de-root-hidden.test.ts.

const SYMMETRY: SymmetryParams = { order: 1, plane: "xy" };
const SPHERE: ShapeSpec = {
  parts: [{ primitive: { kind: "sphere", radius: 0.5 }, combine: "union" }],
};
const COLORS: Vec3[] = Array.from({ length: 8 }, () => [1, 1, 1]);

function map(id: number, patch: Partial<Transform> = {}): Transform {
  return {
    id,
    position: [0.4 * id - 0.4, 0.2 * id, 0.1],
    rotation: [0.1 * id, 0.2, 0.3],
    scale: [0.4, 0.4, 0.4],
    ...patch,
  };
}

/** Three maps and an emitter, with Opacity 0 on the records in `hidden`. */
function system(hidden: readonly number[]): Transform[] {
  return [0, 1, 2, 3].map((id) =>
    map(id, {
      ...(id === 3 ? { emitter: SPHERE } : {}),
      ...(hidden.includes(id) ? { opacity: 0 } : {}),
    }),
  );
}

const DIMENSIONS = [
  {
    name: "3D",
    define: "SURFACE_HIDDEN",
    material: createSurfaceMaterial,
    install: (m: ReturnType<typeof createSurfaceMaterial>, t: Transform[]) =>
      setSurfaceSystem(m, buildSurfaceDE(t, null, SYMMETRY, {}), COLORS),
    retarget: (m: ReturnType<typeof createSurfaceMaterial>, t: Transform[]) =>
      retargetSurfaceSystem(m, buildSurfaceDE(t, null, SYMMETRY, {}), COLORS),
    flags: (m: ReturnType<typeof createSurfaceMaterial>) =>
      (m.uniforms.uRootHidden.value as { toArray(): number[] }[])
        .flatMap((lanes) => lanes.toArray())
        .slice(0, 4),
    hide: setSurfaceRootHidden,
    source: (hidden: number, schedule = 0, chaos = 0) =>
      surfaceFragmentFor(
        0,
        1,
        1,
        0,
        0,
        1,
        1,
        undefined,
        null,
        [SPHERE],
        false,
        0,
        schedule,
        chaos,
        null,
        1,
        0,
        0,
        false,
        0,
        0,
        hidden,
      ),
    gate: "surfaceRootHides(",
  },
  {
    name: "4D",
    define: "SURFACE4_HIDDEN",
    material: createSurfaceMaterial4,
    install: (m: ReturnType<typeof createSurfaceMaterial>, t: Transform[]) =>
      setSurfaceSystem4(m, buildSurfaceDE4(t, null, SYMMETRY, {}), COLORS),
    retarget: (m: ReturnType<typeof createSurfaceMaterial>, t: Transform[]) =>
      retargetSurfaceSystem4(m, buildSurfaceDE4(t, null, SYMMETRY, {}), COLORS),
    flags: (m: ReturnType<typeof createSurfaceMaterial>) => {
      const trap = m.uniformsGroups[0].uniforms[3] as unknown as {
        value: Float32Array;
      };
      return [0, 1, 2, 3].map((slot) => trap.value[slot * 4 + 1]);
    },
    hide: setSurfaceRootHidden4,
    source: (hidden: number, schedule = 0, chaos = 0) =>
      surface4FragmentFor(
        1,
        0,
        1,
        1,
        [SPHERE],
        schedule,
        chaos,
        null,
        0,
        0,
        false,
        hidden,
      ),
    gate: "surfaceRootHides4(",
  },
];

describe.each(DIMENSIONS)("root visibility in the $name tracer", (dim) => {
  it("compiles no arm for a system with nothing hidden", () => {
    const material = dim.material();
    dim.install(material, system([]));
    expect(material.defines[dim.define]).toBeUndefined();
    expect(material.fragmentShader).not.toContain(dim.gate);
    expect(dim.flags(material)).toEqual([0, 0, 0, 0]);
  });

  it("flags the hidden map and the hidden emitter by physical slot", () => {
    const material = dim.material();
    dim.install(material, system([1, 3]));
    expect(material.defines[dim.define]).toBe(1);
    expect(material.fragmentShader).toContain(dim.gate);
    expect(dim.flags(material)).toEqual([0, 1, 0, 1]);
  });

  it("clears the flags and the arm when the maps come back", () => {
    const material = dim.material();
    dim.install(material, system([1, 3]));
    dim.install(material, system([]));
    expect(material.defines[dim.define]).toBeUndefined();
    expect(material.fragmentShader).not.toContain(dim.gate);
    expect(dim.flags(material)).toEqual([0, 0, 0, 0]);
  });

  it("swaps which map is hidden in place", () => {
    const material = dim.material();
    dim.install(material, system([1]));
    expect(dim.retarget(material, system([2]))).toBeNull();
    expect(dim.flags(material)).toEqual([0, 0, 1, 0]);
  });

  it("refuses an in-place swap that hides the first map", () => {
    const material = dim.material();
    dim.install(material, system([]));
    expect(dim.retarget(material, system([2]))).toBe(
      "a transform hidden at opacity 0 appears or goes",
    );
  });

  it("holds one program while an authored opacity fades a map from solid to gone", () => {
    const at = (opacity: number): Transform[] =>
      system([]).map((t) => (t.id === 1 ? { ...t, opacity } : t));
    const material = dim.material();
    dim.install(material, at(1));
    const source = material.fragmentShader;
    expect(material.defines[dim.define]).toBe(1);
    expect(surfaceOpacityStatesOf(material)).toHaveLength(1);

    expect(dim.retarget(material, at(0.25))).toBeNull();
    const states = surfaceOpacityStatesOf(material);
    expect(states.map((s) => [s.weight, s.hidden])).toEqual([
      [0.25, [false, false, false, false]],
      [0.75, [false, true, false, false]],
    ]);
    expect(dim.flags(material)).toEqual([0, 0, 0, 0]);
    dim.hide(material, states[1].hidden);
    expect(dim.flags(material)).toEqual([0, 1, 0, 0]);

    expect(dim.retarget(material, at(0))).toBeNull();
    expect(surfaceOpacityStatesOf(material)).toHaveLength(1);
    expect(dim.flags(material)).toEqual([0, 1, 0, 0]);
    expect(material.fragmentShader).toBe(source);
  });

  it("stays below the linker ceiling in its largest untiled program", () => {
    expect(dim.source(1, 1, 1).length).toBeLessThan(65_536);
  });
});

describe("root visibility across 3D program rebuilds", () => {
  it("keeps the arm when an unrelated toggle reassembles the source", () => {
    const material = createSurfaceMaterial();
    DIMENSIONS[0].install(material, system([1]));
    setSurfaceBalloon(material, {
      center: [0, 0, 0],
      rho: 1,
      R: 1.5,
      far: 10,
    } as never);
    expect(material.fragmentShader).toContain("surfaceRootHides(");
  });

  it("drops the arm when an escape-time system takes the material", () => {
    const material = createSurfaceMaterial();
    DIMENSIONS[0].install(material, system([1]));
    const fold = map(0, {
      scale: [-1.5, -1.5, -1.5],
      variations: [{ type: "mandelbox", weight: 1 }],
    });
    setEscapeSystem(material, buildEscapeDE([fold]), [1, 1, 1]);
    expect(material.defines.SURFACE_HIDDEN).toBeUndefined();
    expect(material.fragmentShader).not.toContain("surfaceRootHides(");
  });

  it("refuses to compile beside an arm that descends no maps", () => {
    expect(() =>
      surfaceFragmentFor(
        1,
        0,
        0,
        0,
        0,
        0,
        0,
        undefined,
        null,
        null,
        false,
        0,
        0,
        0,
        null,
        0,
        0,
        0,
        false,
        0,
        0,
        1,
      ),
    ).toThrow(/SURFACE_HIDDEN cannot compile with SURFACE_ESCAPE/);
  });
});

describe("root visibility in the largest tiled program", () => {
  it("stays well under the ~80 KB source that crashes the Mesa linker", () => {
    const tiling = resolveTiling({ group: "h3", clip: SPHERE });
    const source = surfaceFragmentFor(
      0,
      1, // lens
      0,
      1, // ground plane
      0,
      1, // finish
      1, // pattern
      undefined,
      null,
      [SPHERE],
      false,
      0,
      1, // schedule
      1, // xaos
      tiling,
      1, // posts
      1, // cinematic lighting
      0,
      false,
      0,
      0,
      1, // hidden
    );
    expect(source).toContain("surfaceRootHides(");
    expect(source.length).toBeLessThan(76_000);
  });
});

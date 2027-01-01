import {
  surfaceFragmentResolvedFor,
  surfaceFragmentFor,
} from "./surface-material-assembler";
import {
  MESH_SHAPE,
  countOccurrences,
  black,
  sha256,
} from "./surface-material.fixture";
import { buildEscapeDE } from "../distance/escape-de";
import { buildBulbDE } from "../distance/bulb-de";
import { createSurfaceMaterial } from "./surface-material";
import {
  setEscapeSystem,
  setBulbSystem,
} from "./surface-material-escape-system";
import type { Data3DTexture } from "three";
import { PEACE_SIGN_SHAPE, SHAPE_MARCH_SAFETY } from "../shape/shapes";
import { shapeTrapInvNorm } from "../shape/shape-trap";
import { SURFACE_GLSL_STRIP_BYTES } from "./surface-material-preprocess";
import type { ShapeTrap } from "../shape/types";
import { buildSurfaceDE } from "../distance/surface-de-build";
import { setSurfaceSystem } from "./surface-material-ifs-system";

describe("SURFACE_SHAPE_TRAP variant (the escape family's shape-trap channel)", () => {
  it("shares the one mesh helper across trap parts and switches both forward material installers to the cached atlas", () => {
    const source = surfaceFragmentResolvedFor(
      1,
      0,
      0,
      0,
      0,
      0,
      0,
      undefined,
      MESH_SHAPE,
    );
    expect(
      countOccurrences(source, "uniform highp sampler3D uShapeMeshSdf;"),
    ).toBe(1);
    expect(countOccurrences(source, "texelFetch(uShapeMeshSdf")).toBe(8);
    expect(source).toContain("shapeMeshSdf(0, vec3(");

    const escape = buildEscapeDE([
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        variations: [{ type: "mandelbox", weight: 2 }],
      },
    ]);
    const bulb = buildBulbDE([
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        variations: [{ type: "bulb", weight: 1 }],
      },
    ]);
    const material = createSurfaceMaterial();
    setEscapeSystem(material, escape, black, { shape: MESH_SHAPE });
    const atlas = material.uniforms.uShapeMeshSdf.value as Data3DTexture;
    expect(atlas.image).toMatchObject({ width: 64, height: 64, depth: 64 });
    setEscapeSystem(material, escape, black, null);
    const placeholder = material.uniforms.uShapeMeshSdf.value;
    expect(material.uniforms.uShapeMeshSdf.value.image.depth).toBe(1);
    setBulbSystem(material, bulb, black, { shape: MESH_SHAPE });
    expect(material.uniforms.uShapeMeshSdf.value).toBe(atlas);
    setBulbSystem(material, bulb, black, null);
    expect(material.uniforms.uShapeMeshSdf.value).toBe(placeholder);
    expect(material.uniforms.uShapeMeshSdf.value.image.depth).toBe(1);
  });

  it("pins the shipped trap-absent and color-only bytes while geometry is omitted or false", () => {
    const cases = [
      {
        source: surfaceFragmentResolvedFor(1, 0),
        hash: "86f0c307bb5e92ad7114011b122735979b329bb13ab3fb004ec19e21581dc20f",
      },
      {
        source: surfaceFragmentResolvedFor(
          1,
          0,
          0,
          0,
          0,
          0,
          0,
          undefined,
          PEACE_SIGN_SHAPE,
        ),
        hash: "ffba364784383cd357a15877de500a7c0971f73da5625b1338951ea58a2cf9b9",
      },
      {
        source: surfaceFragmentResolvedFor(
          1,
          0,
          0,
          0,
          0,
          1,
          0,
          undefined,
          PEACE_SIGN_SHAPE,
        ),
        // Re-recorded for the pentagrid floor's arrival: the finish arm's
        // reflection branch rides every finish-on program (the acceptEps
        // parameter and its call-site argument), the branch itself
        // plane-resolved away here — bytes moved, no value did.
        hash: "8b94726252b2ecadc6b4c749caf7cafe1e5f1eea01be420a8e2f5c11c5a0ddc3",
      },
    ];
    for (const { source, hash } of cases) {
      expect(sha256(source)).toBe(hash);
      expect(source).not.toContain("uTrapGeometryLevels");
      expect(source).not.toContain("trapDistance");
    }
    expect(
      surfaceFragmentResolvedFor(
        1,
        0,
        0,
        0,
        0,
        0,
        0,
        undefined,
        PEACE_SIGN_SHAPE,
        null,
        false,
        0,
      ),
    ).toBe(cases[1].source);
  });

  it("omitted and explicit trap:null produce identical source for every legal pairing — the byte-identical off state", () => {
    const cases: [number, number, number, number, number, number, number][] = [
      [0, 0, 0, 0, 0, 0, 0],
      [0, 1, 0, 0, 0, 0, 0],
      [0, 0, 1, 0, 0, 0, 0],
      [1, 0, 0, 0, 0, 0, 0],
      [1, 0, 0, 1, 0, 0, 0],
      [1, 0, 0, 0, 0, 1, 0],
      [0, 0, 0, 0, 1, 0, 0],
      [0, 0, 0, 1, 1, 0, 0],
    ];
    for (const [e, l, b, p, bu, f, pa] of cases) {
      const omitted = surfaceFragmentResolvedFor(e, l, b, p, bu, f, pa);
      const explicit = surfaceFragmentResolvedFor(
        e,
        l,
        b,
        p,
        bu,
        f,
        pa,
        undefined,
        null,
      );
      expect(explicit).toBe(omitted);
      expect(omitted).not.toContain("surfaceTrapSdf");
      expect(omitted).not.toContain("uTrapInvRot");
      expect(omitted).not.toContain("__SURFACE_TRAP");
    }
  });

  it("refuses the trap outside the escape/bulb arms, and refuses it under the balloon", () => {
    expect(() =>
      surfaceFragmentResolvedFor(
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        undefined,
        PEACE_SIGN_SHAPE,
      ),
    ).toThrow(/escape\/bulb/);
    expect(() =>
      surfaceFragmentResolvedFor(
        0,
        1,
        0,
        0,
        0,
        0,
        0,
        undefined,
        PEACE_SIGN_SHAPE,
      ),
    ).toThrow(/escape\/bulb/);
    expect(() =>
      surfaceFragmentResolvedFor(
        1,
        0,
        1,
        0,
        0,
        0,
        0,
        undefined,
        PEACE_SIGN_SHAPE,
      ),
    ).toThrow(/balloon/);
  });

  it("compiles the baked SDF, the live uniforms, the accumulator, the six-out overload and the source-6 dispatch into each forward arm — with no placeholder left behind", () => {
    for (const arm of ["escape", "bulb"] as const) {
      const resolved = surfaceFragmentResolvedFor(
        arm === "escape" ? 1 : 0,
        0,
        0,
        0,
        arm === "bulb" ? 1 : 0,
        0,
        0,
        undefined,
        PEACE_SIGN_SHAPE,
      );
      expect(resolved).toContain("float surfaceTrapSdf(vec3 p)");
      expect(resolved).toContain("uniform mat3 uTrapInvRot;");
      expect(resolved).toContain("uniform vec4 uTrapPose;");
      expect(resolved).toContain("uniform vec4 uTrapParams;");
      expect(resolved).toContain("trapBest = min(trapBest, tCand);");
      expect(resolved).toContain("shapeTrap = trapValue(trapBest, trapCross);");
      expect(resolved).toContain("out float shapeTrap");
      expect(resolved).toContain(
        "surfaceDE(pos, firstChoice, trap, rings, sheets, shapeTrap);",
      );
      expect(resolved).toContain("u = shapeTrap;");
      expect(resolved).not.toContain("__SURFACE_TRAP");
      // The normalizer bakes from the ONE shared definition.
      expect(resolved).toContain(
        `surfaceTrapSdf(tl) * ${String(shapeTrapInvNorm(PEACE_SIGN_SHAPE))}`,
      );
    }
  });

  it("compiles escape geometry as an inclusive post-link min-union and shares the hit-info local SDF with color", () => {
    const resolved = surfaceFragmentResolvedFor(
      1,
      0,
      0,
      0,
      0,
      0,
      0,
      undefined,
      PEACE_SIGN_SHAPE,
      null,
      false,
      1,
    );
    expect(resolved).toContain("uniform ivec2 uTrapGeometryLevels;");
    expect(resolved).toContain(
      "if (i >= uTrapGeometryLevels.x && i <= uTrapGeometryLevels.y)",
    );
    expect(countOccurrences(resolved, "float tLocal = trapLocalSdf(v);")).toBe(
      2,
    );
    expect(resolved).toContain("trapCandidateFromLocal(tLocal, i)");
    expect(countOccurrences(resolved, "surfaceTrapSdf(tl)")).toBe(1);
    expect(countOccurrences(resolved, `${SHAPE_MARCH_SAFETY} * tLocal`)).toBe(
      2,
    );
    expect(countOccurrences(resolved, "uTrapPose.w * dr")).toBe(2);
    expect(
      countOccurrences(resolved, "return min(escapeDistance, trapDistance);"),
    ).toBe(2);
    // The logarithmic form is selected only for the classic escape term;
    // the trap distance joins after that selection.
    expect(
      countOccurrences(resolved, "float escapeDistance = uEscLogForm"),
    ).toBe(2);
    expect(resolved).not.toContain("float trapCandidate(vec3 pOrbit");
    expect(resolved).not.toContain("SURFACE_TRAP_GEOMETRY");
  });

  it("keeps bulb traps color-only even if a direct caller requests geometry", () => {
    const colorOnly = surfaceFragmentResolvedFor(
      0,
      0,
      0,
      0,
      1,
      0,
      0,
      undefined,
      PEACE_SIGN_SHAPE,
    );
    const requested = surfaceFragmentResolvedFor(
      0,
      0,
      0,
      0,
      1,
      0,
      0,
      undefined,
      PEACE_SIGN_SHAPE,
      null,
      false,
      1,
    );
    expect(requested).toBe(colorOnly);
    expect(requested).not.toContain("uTrapGeometryLevels");
    expect(requested).not.toContain("trapDistance");
  });

  it("emits the two arms' trap helper text character for character — the bulbPow8 duplication discipline", () => {
    const grab = (src: string): string => {
      // The resolved source carries no #if scaffolding, so the slice runs
      // from the candidate helper's opening to trapValue's closing line —
      // the whole shared helper text.
      const start = src.indexOf("float trapCandidate(");
      const endMarker = "return clamp(cross / uTrapParams.y, 0.0, 1.0);\n  }";
      const end = src.indexOf(endMarker, start);
      expect(start).toBeGreaterThan(-1);
      expect(end).toBeGreaterThan(start);
      return src.slice(start, end + endMarker.length);
    };
    const escape = surfaceFragmentResolvedFor(
      1,
      0,
      0,
      0,
      0,
      0,
      0,
      undefined,
      PEACE_SIGN_SHAPE,
    );
    const bulb = surfaceFragmentResolvedFor(
      0,
      0,
      0,
      0,
      1,
      0,
      0,
      undefined,
      PEACE_SIGN_SHAPE,
    );
    expect(grab(escape)).toBe(grab(bulb));
  });

  it("records the forward arms' strip statuses with the trap on — the reference peace-sign spec included", () => {
    // Measured at the change: escape+trap 60412 B (5124 B under), bulb+trap
    // 43752 B (21784 B under); with the finish arm too, escape+finish+trap
    // 62811 B (2725 B under) — THE pairing to watch next, and the reason
    // this assertion exists. Crossing is BENIGN (stripping brings the
    // emitted source to a third, far under Mesa's cliff); what this
    // protects is the arms' commentary surviving into a driver log.
    //
    // The chain twist crossed it for the FINISH rows (its uniforms + the
    // bodies' wrap/anchor push escape+finish+trap to 66570 B and
    // escape+geometry+finish+trap to 66617 B — both now STRIP, emitted
    // 14959/15585 B, far under the cliff; the trap-free rows stay under:
    // escape 60494, escape+trap 64171, escape+geometry+trap 64218). The
    // finish rows therefore assert the strip FIRED, exactly the benign
    // event the doc predicted, with the emitted source under the cliff.
    for (const finish of [0, 1]) {
      const escapeResolved = surfaceFragmentResolvedFor(
        1,
        0,
        0,
        0,
        0,
        finish,
        0,
        undefined,
        PEACE_SIGN_SHAPE,
      ).length;
      const escapeEmitted = surfaceFragmentFor(
        1,
        0,
        0,
        0,
        0,
        finish,
        0,
        undefined,
        PEACE_SIGN_SHAPE,
      ).length;
      if (finish === 0) {
        expect(escapeResolved).toBeLessThan(SURFACE_GLSL_STRIP_BYTES);
        expect(escapeEmitted).toBe(escapeResolved);
      } else {
        expect(escapeResolved).toBeGreaterThan(SURFACE_GLSL_STRIP_BYTES);
        expect(escapeEmitted).toBeLessThan(SURFACE_GLSL_STRIP_BYTES);
      }
      expect(
        surfaceFragmentResolvedFor(
          0,
          0,
          0,
          0,
          1,
          finish,
          0,
          undefined,
          PEACE_SIGN_SHAPE,
        ).length,
      ).toBeLessThan(SURFACE_GLSL_STRIP_BYTES);
    }
  });

  it("records escape trap geometry's strip statuses, including finish", () => {
    // The chain twist crossed the finish row (66570 -> 66617 B resolved,
    // 15585 B emitted — stripped, far under the cliff); the finish-free
    // rows stay under (64218 B). Same benign event the forward-arms test
    // records.
    for (const finish of [0, 1]) {
      const resolved = surfaceFragmentResolvedFor(
        1,
        0,
        0,
        0,
        0,
        finish,
        0,
        undefined,
        PEACE_SIGN_SHAPE,
        null,
        false,
        1,
      ).length;
      const emitted = surfaceFragmentFor(
        1,
        0,
        0,
        0,
        0,
        finish,
        0,
        undefined,
        PEACE_SIGN_SHAPE,
        null,
        false,
        1,
      ).length;
      if (finish === 0) {
        expect(resolved).toBeLessThan(SURFACE_GLSL_STRIP_BYTES);
        expect(emitted).toBe(resolved);
      } else {
        expect(resolved).toBeGreaterThan(SURFACE_GLSL_STRIP_BYTES);
        expect(emitted).toBeLessThan(SURFACE_GLSL_STRIP_BYTES);
      }
    }
  });

  it("setEscapeSystem with a trap flips SURFACE_SHAPE_TRAP, bakes the shape, pushes the live uniforms, and a shape swap alone rebuilds", () => {
    const material = createSurfaceMaterial();
    const de = buildEscapeDE([
      {
        id: 0,
        position: [0.4, 0.3, 0.2],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        variations: [{ type: "mandelbox", weight: 2 }],
      },
    ]);
    const trap: ShapeTrap = {
      shape: PEACE_SIGN_SHAPE,
      position: [0.3, -0.2, 0.5],
      scale: 0.5,
      mode: "threshold",
      threshold: 0.3,
      fade: 0.1,
    };
    setEscapeSystem(material, de, [1, 0, 0], trap);
    expect(material.defines.SURFACE_SHAPE_TRAP).toBe(1);
    expect(material.fragmentShader).toContain("surfaceTrapSdf");
    const pose = material.uniforms.uTrapPose.value as {
      x: number;
      y: number;
      z: number;
      w: number;
    };
    expect(pose.x).toBeCloseTo(0.3, 6);
    expect(pose.w).toBeCloseTo(2, 6); // invScale of 0.5
    const params = material.uniforms.uTrapParams.value as {
      x: number;
      y: number;
      z: number;
    };
    expect(params.x).toBe(1);
    expect(params.y).toBeCloseTo(0.3, 6);
    expect(params.z).toBeCloseTo(0.1, 6);
    // A shape swap at unchanged defines still re-bakes the program.
    const before = material.fragmentShader;
    setEscapeSystem(material, de, [1, 0, 0], {
      ...trap,
      shape: {
        parts: [{ primitive: { kind: "sphere", radius: 1 }, combine: "union" }],
      },
    });
    expect(material.fragmentShader).not.toBe(before);
    // And a later DESCENT install clears the channel entirely.
    const ifs = buildSurfaceDE([
      {
        id: 0,
        position: [0.4, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0.5],
      },
      {
        id: 1,
        position: [-0.4, 0, 0],
        rotation: [0, 0, 0],
        scale: [0.5, 0.5, 0.5],
      },
    ]);
    setSurfaceSystem(material, ifs, [
      [1, 0, 0],
      [0, 1, 0],
    ]);
    expect(material.defines.SURFACE_SHAPE_TRAP).toBe(0);
    expect(material.fragmentShader).not.toContain("surfaceTrapSdf");
  });

  it("packs the normalized geometry band, clamps its unbounded maximum, and rebuilds only the escape geometry arm", () => {
    const material = createSurfaceMaterial();
    const de = buildEscapeDE([
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        variations: [{ type: "mandelbox", weight: 2 }],
      },
    ]);
    const colorOnly: ShapeTrap = { shape: PEACE_SIGN_SHAPE };
    setEscapeSystem(material, de, [1, 0, 0], colorOnly);
    const shippedColorSource = material.fragmentShader;
    expect(material.defines.SURFACE_TRAP_GEOMETRY).toBeUndefined();

    setEscapeSystem(material, de, [1, 0, 0], {
      ...colorOnly,
      geometry: true,
      geometryLevelMin: Number.MAX_SAFE_INTEGER,
      geometryLevelMax: 7,
    });
    expect(material.defines.SURFACE_TRAP_GEOMETRY).toBe(1);
    expect(material.fragmentShader).toContain("uTrapGeometryLevels");
    const levels = material.uniforms.uTrapGeometryLevels.value as {
      x: number;
      y: number;
    };
    expect(levels.x).toBe(7);
    expect(levels.y).toBe(0x7fffffff);

    setEscapeSystem(material, de, [1, 0, 0], colorOnly);
    expect(material.defines.SURFACE_TRAP_GEOMETRY).toBeUndefined();
    expect(material.fragmentShader).toBe(shippedColorSource);
  });

  it("setBulbSystem takes the same trap wire", () => {
    const material = createSurfaceMaterial();
    const de = buildBulbDE([
      {
        id: 0,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        variations: [{ type: "bulb", weight: 1 }],
      },
    ]);
    setBulbSystem(material, de, [1, 0, 0], { shape: PEACE_SIGN_SHAPE });
    expect(material.defines.SURFACE_SHAPE_TRAP).toBe(1);
    expect(material.defines.SURFACE_BULB).toBe(1);
    expect(material.fragmentShader).toContain("surfaceTrapSdf");
    const colorOnlySource = material.fragmentShader;
    setBulbSystem(material, de, [1, 0, 0], {
      shape: PEACE_SIGN_SHAPE,
      geometry: true,
      geometryLevelMin: 2,
      geometryLevelMax: 5,
    });
    expect(material.defines.SURFACE_TRAP_GEOMETRY).toBeUndefined();
    expect(material.fragmentShader).toBe(colorOnlySource);
    expect(material.fragmentShader).not.toContain("uTrapGeometryLevels");
    setBulbSystem(material, de, [1, 0, 0], null);
    expect(material.defines.SURFACE_SHAPE_TRAP).toBe(0);
    expect(material.fragmentShader).not.toContain("surfaceTrapSdf");
  });
});

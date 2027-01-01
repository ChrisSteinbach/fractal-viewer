import { resolveSurfaceFinish } from "../look/surface-finish";
import {
  type SurfaceMaterialSlots,
  CLASSIC_SURFACE_MATERIAL,
  resolveSurfaceMaterial,
  surfaceMaterialLanes,
} from "../distance/surface-material-wire";
import {
  surfaceFragmentResolvedFor,
  surfaceFragmentFor,
} from "./surface-material-assembler";
import {
  countOccurrences,
  de3,
  map3,
  black,
  sha256,
} from "./surface-material.fixture";
import { SURFACE_GLSL_STRIP_BYTES } from "./surface-material-preprocess";
import { createSurfaceMaterial } from "./surface-material";
import type * as THREE from "three";
import { SURFACE_MAX_MAPS } from "./surface-system-program";
import {
  setSurfaceMaterials,
  setSurfaceBalloon,
  setSurfaceGroundPlane,
} from "./surface-material-scene";
import { setSurfaceSystem } from "./surface-material-ifs-system";
import { CLASSIC_SURFACE_FOLD_RADII } from "../bounds/surface-de-state";
import {
  setEscapeSystem,
  setBulbSystem,
} from "./surface-material-escape-system";
import { buildEscapeDE } from "../distance/escape-de";
import { buildBulbDE } from "../distance/bulb-de";
import { balloonBall } from "../bounds/balloon-ball";
import { BALLOON_RHO_MARGIN, BALLOON_FAR_CAP_RHO } from "../shape/balloon";
import { buildSurfaceFragment } from "./surface-material-fragment";
import { PRE_PATTERN_SOURCE_HASHES } from "./surface-pattern-baseline";

/** Intentional pattern-off source advance for the balloon palette arm. Kept
 * local to this feature test so the pre-pattern fixture remains the baseline
 * for every unaffected variant. */
const BALLOON_PALETTE_SOURCE_HASHES: Record<
  string,
  { resolved: string; emitted: string }
> = {
  "3D balloon finish0": {
    resolved: "9e0bb35ffd947d21",
    emitted: "8a3ca649ed45d7c2",
  },
  "3D balloon finish1": {
    resolved: "2f4f9b3d0505f8be",
    emitted: "42cb004286b5631f",
  },
  "3D lens+balloon finish0": {
    resolved: "55641a810d77d4cb",
    emitted: "e6302065ea497beb",
  },
  "3D lens+balloon finish1": {
    resolved: "488f710242f47469",
    emitted: "238e58d13f0b7045",
  },
  "3D escape+balloon finish0": {
    resolved: "a90b36c91af7e94f",
    emitted: "22a13206008bddc5",
  },
  "3D escape+balloon finish1": {
    resolved: "5fda6672df87d33a",
    emitted: "92a9414f41dbbccd",
  },
  "3D bulb+balloon finish0": {
    resolved: "f154b9993153245f",
    emitted: "f154b9993153245f",
  },
  "3D bulb+balloon finish1": {
    resolved: "909cd1e086a6613f",
    emitted: "909cd1e086a6613f",
  },
};

/** Lens variants gain separate certified strides and global-G acceptance;
 * all other source baselines
 * remain unchanged, including the 3D forward arms and every 4D classic arm. */
const SWIRL_LENS_SOURCE_HASHES: Record<
  string,
  { resolved: string; emitted: string }
> = {
  "3D lens finish0": {
    resolved: "9d831d4770d4ba2c",
    emitted: "b8b80b22b2b010aa",
  },
  "3D lens+balloon finish0": {
    resolved: "55641a810d77d4cb",
    emitted: "e6302065ea497beb",
  },
  "3D lens+plane finish0": {
    resolved: "603258830f65d186",
    emitted: "1d800fd704bf8b22",
  },
  "3D lens finish1": {
    resolved: "cbdb20952c331989",
    emitted: "5fb19947acab728d",
  },
  "3D lens+balloon finish1": {
    resolved: "488f710242f47469",
    emitted: "238e58d13f0b7045",
  },
  "3D lens+plane finish1": {
    resolved: "5b81ef9c414bee8c",
    emitted: "043cba2ce5f38daa",
  },
};

/** Intentional whole-tracer source advance for signed-CoC metadata. */
const DEPTH_OF_FIELD_SOURCE_HASHES: Record<
  string,
  { resolved: string; emitted: string }
> = {
  // resolved re-recorded for the alternatives chain's closing comment
  // naming the sphairahedron fold (the PRE_PATTERN copy carries the same
  // note) — one comment paragraph, no code motion.
  "3D affine finish0": {
    resolved: "1f98436899cf5d88",
    emitted: "91d566a8234dee47",
  },
  "3D lens finish0": {
    resolved: "9d831d4770d4ba2c",
    emitted: "b8b80b22b2b010aa",
  },
  "3D balloon finish0": {
    resolved: "9e0bb35ffd947d21",
    emitted: "8a3ca649ed45d7c2",
  },
  "3D plane finish0": {
    resolved: "03a0199b9d273363",
    emitted: "2a11802c26c88f88",
  },
  "3D lens+balloon finish0": {
    resolved: "55641a810d77d4cb",
    emitted: "e6302065ea497beb",
  },
  "3D lens+plane finish0": {
    resolved: "603258830f65d186",
    emitted: "1d800fd704bf8b22",
  },
  "3D escape finish0": {
    resolved: "86f0c307bb5e92ad",
    emitted: "86f0c307bb5e92ad",
  },
  "3D escape+balloon finish0": {
    resolved: "a90b36c91af7e94f",
    emitted: "22a13206008bddc5",
  },
  "3D escape+plane finish0": {
    resolved: "441f4b02c35daa0c",
    emitted: "6309d7e5c8b2ecc6",
  },
  "3D bulb finish0": {
    resolved: "934401b39b9527d3",
    emitted: "934401b39b9527d3",
  },
  "3D bulb+balloon finish0": {
    resolved: "f154b9993153245f",
    emitted: "f154b9993153245f",
  },
  "3D bulb+plane finish0": {
    resolved: "af2c211091e4bb9b",
    emitted: "fa7af5d1b727b460",
  },
  "3D affine finish1": {
    resolved: "0a7caa7f3494c958",
    emitted: "1b1db9eb3b2085cb",
  },
  "3D lens finish1": {
    resolved: "cbdb20952c331989",
    emitted: "5fb19947acab728d",
  },
  "3D balloon finish1": {
    resolved: "2f4f9b3d0505f8be",
    emitted: "42cb004286b5631f",
  },
  "3D plane finish1": {
    resolved: "c1335096aa03bbf6",
    emitted: "ec489c54da48f3c5",
  },
  "3D lens+balloon finish1": {
    resolved: "488f710242f47469",
    emitted: "238e58d13f0b7045",
  },
  "3D lens+plane finish1": {
    resolved: "5b81ef9c414bee8c",
    emitted: "043cba2ce5f38daa",
  },
  "3D escape finish1": {
    resolved: "72322288f75e62e8",
    emitted: "72322288f75e62e8",
  },
  "3D escape+balloon finish1": {
    resolved: "5fda6672df87d33a",
    emitted: "92a9414f41dbbccd",
  },
  "3D escape+plane finish1": {
    resolved: "22d526a8068501d9",
    emitted: "b3dd2680b40f523d",
  },
  "3D bulb finish1": {
    resolved: "1f3ae76aed3c0ae9",
    emitted: "1f3ae76aed3c0ae9",
  },
  "3D bulb+balloon finish1": {
    resolved: "909cd1e086a6613f",
    emitted: "909cd1e086a6613f",
  },
  "3D bulb+plane finish1": {
    resolved: "a52f251f39fb8585",
    emitted: "7de6f32668250747",
  },
};

describe("SURFACE_FINISH variant", () => {
  /** Every legal variant pairing — the twelve the strip-rule test above
   * enumerates — as (escape, lens, balloon, plane, bulb) tuples, so the
   * finish arm is checked against ALL of them rather than a sample. */
  const pairings: [string, [number, number, number, number, number]][] = [
    ["affine", [0, 0, 0, 0, 0]],
    ["fold lens", [0, 1, 0, 0, 0]],
    ["balloon", [0, 0, 1, 0, 0]],
    ["ground plane", [0, 0, 0, 1, 0]],
    ["lens + balloon", [0, 1, 1, 0, 0]],
    ["lens + plane", [0, 1, 0, 1, 0]],
    ["escape", [1, 0, 0, 0, 0]],
    ["escape + balloon", [1, 0, 1, 0, 0]],
    ["escape + plane", [1, 0, 0, 1, 0]],
    ["bulb", [0, 0, 0, 0, 1]],
    ["bulb + balloon", [0, 0, 1, 0, 1]],
    ["bulb + plane", [0, 0, 0, 1, 1]],
  ];

  const fetchLine =
    "vec3 col = finishShade(base, pos, n, rd, shadow, ao, background, uMapFinishA[fSlot], uMapFinishB[fSlot], uAcceptPixelEps);";

  /** A finish with every field away from classic and every field a
   * different number, so a lane landing one component off is visible. */
  const authored = resolveSurfaceFinish({
    specular: 0.9,
    shininess: 64,
    metalness: 0.3,
    reflect: 0.5,
    transmit: 0.2,
  });
  const finishMaterials = (
    finishes: readonly (typeof authored)[],
  ): SurfaceMaterialSlots => ({
    slots: finishes.map((finish) => ({
      finish,
      pattern: CLASSIC_SURFACE_MATERIAL.pattern,
    })),
    finish: true,
    pattern: false,
    optics: false,
  });
  const calibration = {
    ringsLow: 0.1,
    ringsInvSpan: 2,
    sheetsLow: 0.2,
    sheetsInvSpan: 3,
  };
  const patterned = resolveSurfaceMaterial(undefined, {
    kind: "wood",
    axis: "z",
    scale: 4,
    strength: 0.75,
  });
  const patternMaterials = (finish = false): SurfaceMaterialSlots => ({
    slots: [finish ? { ...patterned, finish: authored } : patterned],
    finish,
    pattern: true,
    patternCalibration: calibration,
    optics: false,
  });

  it("strips every finish token from every variant while the flag is off — the byte-identity mechanism", () => {
    // With finish 0 the resolved source must be byte-identical to the
    // pre-finish build: every added line lives in a resolver-owned
    // SURFACE_FINISH arm, so no finishShade/uMapFinish token may survive,
    // and the omitted argument must mean exactly the explicit 0.
    for (const [name, [escape, lens, balloon, plane, bulb]] of pairings) {
      const explicit = surfaceFragmentResolvedFor(
        escape,
        lens,
        balloon,
        plane,
        bulb,
        0,
      );
      expect(explicit, name).not.toContain("finishShade");
      expect(explicit, name).not.toContain("uMapFinish");
      expect(explicit, name).not.toContain("SURFACE_FINISH");
      expect(
        surfaceFragmentResolvedFor(escape, lens, balloon, plane, bulb),
        name,
      ).toBe(explicit);
      expect(surfaceFragmentFor(escape, lens, balloon, plane, bulb), name).toBe(
        surfaceFragmentFor(escape, lens, balloon, plane, bulb, 0),
      );
    }
  });

  it("compiles exactly one finishShade and the per-map fetch into EVERY variant with the flag on — the forward arms included, with no refusal of its own", () => {
    for (const [name, [escape, lens, balloon, plane, bulb]] of pairings) {
      const resolved = surfaceFragmentResolvedFor(
        escape,
        lens,
        balloon,
        plane,
        bulb,
        1,
      );
      // The arrays are declared in the SHARED uniform section, so the
      // escape and bulb arms — which replace the descent bodies
      // wholesale — read them exactly as the descents do.
      expect(resolved, name).toContain("uniform vec4 uMapFinishA[MAX_MAPS];");
      expect(resolved, name).toContain("uniform vec4 uMapFinishB[MAX_MAPS];");
      expect(
        countOccurrences(
          resolved,
          "vec3 finishShade(vec3 base, vec3 pos, vec3 n, vec3 rd, float shadow, float ao, vec3 bg, vec4 fa, vec4 fb, float acceptEps) {",
        ),
        name,
      ).toBe(1);
      expect(resolved, name).toContain(
        "int fSlot = clamp(firstChoice, 0, uMapCount - 1);",
      );
      expect(countOccurrences(resolved, fetchLine), name).toBe(1);
      // The JS-resolved directive is gone; only SURFACE_FOLDS may remain.
      expect(resolved, name).not.toContain("#if SURFACE_FINISH");
      // The #else branch — today's fixed formula — was resolved away: its
      // literal highlight is the one line no other arm shares.
      expect(resolved, name).not.toContain("32.0) * 0.4;");
      expect(resolved, name).not.toContain(
        "vec3 col = pow(linBase * lit + vec3(specular * shadow), vec3(1.0 / 2.2));",
      );
    }
    // The two existing refusals hold with the finish on; the finish adds
    // none.
    expect(() => surfaceFragmentFor(0, 0, 1, 1, 0, 1)).toThrow(RangeError);
    expect(() => surfaceFragmentFor(1, 0, 0, 0, 1, 1)).toThrow(RangeError);
  });

  it("leaves the fixed formula in place with the flag off, so the unfinished program is today's program", () => {
    for (const [name, [escape, lens, balloon, plane, bulb]] of pairings) {
      const resolved = surfaceFragmentResolvedFor(
        escape,
        lens,
        balloon,
        plane,
        bulb,
        0,
      );
      expect(resolved, name).toContain(
        "float specular = pow(max(dot(n, halfVec), 0.0), 32.0) * 0.4;",
      );
    }
  });

  it("keeps escape+balloon safely over the strip threshold in both finish states", () => {
    // The palette source intentionally pushed the already-tight finish-off
    // pairing over the threshold too. Both states therefore emit the same
    // compact token stream policy; semantic assertions use the resolved
    // source elsewhere in this suite when whitespace matters.
    for (const finish of [0, 1]) {
      const resolved = surfaceFragmentResolvedFor(1, 0, 1, 0, 0, finish);
      expect(resolved.length).toBeGreaterThan(SURFACE_GLSL_STRIP_BYTES);
      const emitted = surfaceFragmentFor(1, 0, 1, 0, 0, finish);
      expect(emitted).not.toContain("//");
      expect(emitted).not.toContain("/*");
      expect(emitted.length).toBeLessThan(SURFACE_GLSL_STRIP_BYTES / 4);
    }
  });

  it("keeps the two shipped forward arms under the strip threshold with the finish on, so a finished escape or bulb session still reads as source in a driver log", () => {
    // The same readability property the flag-off test above gates, one
    // arm over: measured 57878 B (escape) and 41390 B (bulb) at landing.
    expect(surfaceFragmentResolvedFor(1, 0, 0, 0, 0, 1).length).toBeLessThan(
      SURFACE_GLSL_STRIP_BYTES,
    );
    expect(surfaceFragmentResolvedFor(0, 0, 0, 0, 1, 1).length).toBeLessThan(
      SURFACE_GLSL_STRIP_BYTES,
    );
  });

  it("defaults every finish slot to the CLASSIC lanes, never zero, so a stray enabled read renders the fixed highlight rather than matte black", () => {
    const material = createSurfaceMaterial();
    expect(material.defines.SURFACE_FINISH).toBe(0);
    const laneA = material.uniforms.uMapFinishA.value as THREE.Vector4[];
    const laneB = material.uniforms.uMapFinishB.value as THREE.Vector4[];
    expect(laneA).toHaveLength(SURFACE_MAX_MAPS);
    expect(laneB).toHaveLength(SURFACE_MAX_MAPS);
    const classic = surfaceMaterialLanes(CLASSIC_SURFACE_MATERIAL);
    expect(classic.a).toEqual([0.4, 32, 0, 0]);
    for (let j = 0; j < SURFACE_MAX_MAPS; j++) {
      expect(laneA[j].toArray()).toEqual(classic.a);
      expect(laneB[j].toArray()).toEqual(classic.b);
    }
  });

  it("setSurfaceMaterials packs finish-only slots in the shared lane order, resets the rest, flips the finish gate and recompiles", () => {
    const material = createSurfaceMaterial();
    const versionBefore = material.version;
    const second = resolveSurfaceFinish({ specular: 0.1, shininess: 8 });
    setSurfaceMaterials(material, finishMaterials([authored, second]));

    const laneA = material.uniforms.uMapFinishA.value as THREE.Vector4[];
    const laneB = material.uniforms.uMapFinishB.value as THREE.Vector4[];
    expect(laneA[0].toArray()).toEqual([0.9, 64, 0.3, 0.5]);
    expect(laneB[0].toArray()).toEqual([0.2, 1, 0, 0]);
    expect(laneA[1].toArray()).toEqual([0.1, 8, 0, 0]);
    expect(laneB[1].toArray()).toEqual([0, 1, 0, 0]);
    // Slot 2 onward: the classic lanes, not a leftover and not zero.
    expect(laneA[2].toArray()).toEqual([0.4, 32, 0, 0]);
    expect(laneA[SURFACE_MAX_MAPS - 1].toArray()).toEqual([0.4, 32, 0, 0]);

    expect(material.defines.SURFACE_FINISH).toBe(1);
    expect(material.fragmentShader).toContain("vec3 finishShade(");
    expect(material.fragmentShader).toContain(
      "uniform vec4 uMapFinishA[MAX_MAPS];",
    );
    expect(material.fragmentShader).not.toContain("32.0) * 0.4;");
    expect(material.version).toBeGreaterThan(versionBefore);
  });

  it("rewrites the lanes without touching the shader on a value-only change, and null hands the fixed formula back with every slot classic", () => {
    const material = createSurfaceMaterial();
    setSurfaceMaterials(material, finishMaterials([authored]));
    const version = material.version;
    const shader = material.fragmentShader;

    // A finish slider's per-drag tick: lanes move, the program does not.
    setSurfaceMaterials(
      material,
      finishMaterials([{ ...authored, reflect: 1 }]),
    );
    const laneA = material.uniforms.uMapFinishA.value as THREE.Vector4[];
    expect(laneA[0].toArray()).toEqual([0.9, 64, 0.3, 1]);
    expect(material.version).toBe(version);
    expect(material.fragmentShader).toBe(shader);

    // null: the caller's gate says the document is classic.
    setSurfaceMaterials(material, null);
    expect(material.defines.SURFACE_FINISH).toBe(0);
    expect(laneA[0].toArray()).toEqual([0.4, 32, 0, 0]);
    expect(material.fragmentShader).not.toContain("finishShade");
    expect(material.fragmentShader).toContain("32.0) * 0.4;");
    expect(material.fragmentShader).toBe(surfaceFragmentFor(0, 0));
    expect(material.version).toBeGreaterThan(version);
    // A second null is a no-op on the program.
    const settled = material.version;
    setSurfaceMaterials(material, null);
    expect(material.version).toBe(settled);
  });

  it("keeps pattern-only stride data independent from finish lighting and routes the per-DE calibration", () => {
    const material = createSurfaceMaterial();
    setSurfaceMaterials(material, patternMaterials());
    expect(material.defines.SURFACE_FINISH).toBe(0);
    expect(material.defines.SURFACE_PATTERN).toBe(1);
    expect(material.fragmentShader).toContain(
      "uniform vec4 uMapFinishA[MAX_MAPS];",
    );
    expect(material.fragmentShader).toContain(
      "uniform vec4 uPatternCalibration;",
    );
    expect(material.fragmentShader).not.toContain("finishShade");
    expect(material.fragmentShader).toContain("32.0) * 0.4;");
    const laneB = material.uniforms.uMapFinishB.value as THREE.Vector4[];
    expect(laneB[0].w).toBe(4);
    expect(laneB[0].z).not.toBe(0);
    expect(
      (material.uniforms.uPatternCalibration.value as THREE.Vector4).toArray(),
    ).toEqual([0.1, 2, 0.2, 3]);

    setSurfaceMaterials(material, null);
    expect("SURFACE_PATTERN" in material.defines).toBe(false);
    expect(material.fragmentShader).toBe(surfaceFragmentFor(0, 0));
    expect(laneB[0].toArray()).toEqual([0, 1, 0, 0]);
  });

  it("survives every recompose site: a system swap, the lens, the forward arms, the balloon and the floor all preserve the finish define and its text", () => {
    const material = createSurfaceMaterial();
    setSurfaceMaterials(material, patternMaterials(true));
    const finished = (what: string) => {
      expect(material.defines.SURFACE_FINISH, what).toBe(1);
      expect(material.defines.SURFACE_PATTERN, what).toBe(1);
      expect(material.fragmentShader, what).toContain(fetchLine);
      expect(material.fragmentShader, what).toContain("uPatternCalibration");
      expect(material.fragmentShader, what).not.toContain("32.0) * 0.4;");
    };

    // setSurfaceSystem, affine then lens (a variant rebuild).
    setSurfaceSystem(material, de3([map3()]), [black]);
    finished("affine system");
    const withLens = de3([map3()]);
    withLens.foldFinal = {
      invM: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      invT: [0, 0, 0],
      sigmaMin: 1,
      foldKind: 1,
      invW: 1,
      absW: 1,
      postInvM: null,
      postInvT: null,
      postSigmaMin: 1,
      foldRadii: CLASSIC_SURFACE_FOLD_RADII,
    };
    setSurfaceSystem(material, withLens, [black]);
    expect(material.fragmentShader).toContain("surfaceDECore");
    finished("lens system");

    // The forward arms: escape, then bulb (each replaces the descent
    // bodies wholesale, so each is a full rebuild).
    setEscapeSystem(
      material,
      buildEscapeDE([
        {
          id: 0,
          position: [0.4, 0.3, 0.2],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          variations: [{ type: "mandelbox", weight: 2 }],
        },
      ]),
      black,
    );
    expect(material.defines.SURFACE_ESCAPE).toBe(1);
    finished("escape system");
    setBulbSystem(
      material,
      buildBulbDE([
        {
          id: 0,
          position: [0.05, -0.1, 0.02],
          rotation: [0, 0, 0],
          scale: [1.3, 1.3, 1.3],
          variations: [{ type: "bulb", weight: 1 }],
        },
      ]),
      black,
    );
    expect(material.defines.SURFACE_BULB).toBe(1);
    finished("bulb system");

    // Back to a descent, then the two scene arms on and off.
    const de = de3([map3()]);
    setSurfaceSystem(material, de, [black]);
    const ball = balloonBall(de);
    setSurfaceBalloon(material, {
      center: ball.center,
      rho: ball.radius * BALLOON_RHO_MARGIN,
      R: 1.6 * ball.radius,
      far: BALLOON_FAR_CAP_RHO * ball.radius,
    });
    expect(material.defines.SURFACE_BALLOON).toBe(1);
    finished("balloon on");
    setSurfaceBalloon(material, null);
    finished("balloon off");
    setSurfaceGroundPlane(material, {
      y: -1.2,
      fadeStart: 4,
      fadeEnd: 10,
      ballCenter: [0, 0, 0],
      ballRadius: 1,
      albedo: [0.62, 0.62, 0.62],
    });
    expect(material.defines.SURFACE_GROUND_PLANE).toBe(1);
    finished("plane on");
    setSurfaceGroundPlane(material, null);
    finished("plane off");

    // And the finish setter reads the CURRENT arms back: clearing it over
    // a live floor keeps the floor.
    setSurfaceGroundPlane(material, {
      y: -1.2,
      fadeStart: 4,
      fadeEnd: 10,
      ballCenter: [0, 0, 0],
      ballRadius: 1,
      albedo: [0.62, 0.62, 0.62],
    });
    setSurfaceMaterials(material, null);
    expect(material.defines.SURFACE_GROUND_PLANE).toBe(1);
    expect(material.fragmentShader).toContain("shadeGroundPlane");
    expect(material.fragmentShader).not.toContain("finishShade");
  });

  it("refuses more material slots than the per-map arrays carry", () => {
    const material = createSurfaceMaterial();
    expect(() =>
      setSurfaceMaterials(
        material,
        finishMaterials(
          Array.from({ length: SURFACE_MAX_MAPS + 1 }, () => authored),
        ),
      ),
    ).toThrow(RangeError);
    expect(() =>
      setSurfaceMaterials(
        material,
        finishMaterials(
          Array.from({ length: SURFACE_MAX_MAPS }, () => authored),
        ),
      ),
    ).not.toThrow();
  });
});

describe("SURFACE_PATTERN variant", () => {
  /** Every legal variant pairing — the same twelve the finish arm sweeps,
   * with the pattern flag appended. */
  const pairings: [string, [number, number, number, number, number]][] = [
    ["affine", [0, 0, 0, 0, 0]],
    ["fold lens", [0, 1, 0, 0, 0]],
    ["balloon", [0, 0, 1, 0, 0]],
    ["ground plane", [0, 0, 0, 1, 0]],
    ["lens + balloon", [0, 1, 1, 0, 0]],
    ["lens + plane", [0, 1, 0, 1, 0]],
    ["escape", [1, 0, 0, 0, 0]],
    ["escape + balloon", [1, 0, 1, 0, 0]],
    ["escape + plane", [1, 0, 0, 1, 0]],
    ["bulb", [0, 0, 0, 0, 1]],
    ["bulb + balloon", [0, 0, 1, 0, 1]],
    ["bulb + plane", [0, 0, 0, 1, 1]],
  ];

  const calibration = {
    ringsLow: 0.1,
    ringsInvSpan: 2,
    sheetsLow: 0.2,
    sheetsInvSpan: 3,
  };
  const patterned = resolveSurfaceMaterial(undefined, {
    kind: "wood",
    axis: "z",
    scale: 4,
    strength: 0.75,
  });
  const patternMaterials = (finish = false): SurfaceMaterialSlots => ({
    slots: [finish ? { ...patterned, finish: authoredFinish() } : patterned],
    finish,
    pattern: true,
    patternCalibration: calibration,
    optics: false,
  });

  /** A finish with every field away from classic, shared with the finish
   * suite's own authored value so the two arms' tests cannot disagree. */
  const authoredFinish = (): ReturnType<typeof resolveSurfaceFinish> =>
    resolveSurfaceFinish({
      specular: 0.9,
      shininess: 64,
      metalness: 0.3,
      reflect: 0.5,
      transmit: 0.2,
    });

  // Every hash in this block moved once, together, when the per-map
  // POST-AFFINE stage landed in the GLSL (uInvPostM/uInvPostT + the un-post
  // lines at each descent site — the value-exact identity apply, so only
  // the BYTES moved, never any pre-post value). Later source edits move
  // them again.
  it("matches the pinned pattern-off byte identity for every variant", () => {
    const variants: [string, number[]][] = [
      ["3D affine", [0, 0, 0, 0, 0]],
      ["3D lens", [0, 1, 0, 0, 0]],
      ["3D balloon", [0, 0, 1, 0, 0]],
      ["3D plane", [0, 0, 0, 1, 0]],
      ["3D lens+balloon", [0, 1, 1, 0, 0]],
      ["3D lens+plane", [0, 1, 0, 1, 0]],
      ["3D escape", [1, 0, 0, 0, 0]],
      ["3D escape+balloon", [1, 0, 1, 0, 0]],
      ["3D escape+plane", [1, 0, 0, 1, 0]],
      ["3D bulb", [0, 0, 0, 0, 1]],
      ["3D bulb+balloon", [0, 0, 1, 0, 1]],
      ["3D bulb+plane", [0, 0, 0, 1, 1]],
    ];
    // The pins hold the width-1 build; the shipped one differs only in
    // the width token (the shade-probe tests).
    const source = buildSurfaceFragment(1);
    for (const finish of [0, 1]) {
      for (const [name, [escape, lens, balloon, plane, bulb]] of variants) {
        const key = `${name} finish${finish}`;
        const expected =
          SWIRL_LENS_SOURCE_HASHES[key] ??
          DEPTH_OF_FIELD_SOURCE_HASHES[key] ??
          BALLOON_PALETTE_SOURCE_HASHES[key] ??
          PRE_PATTERN_SOURCE_HASHES[key];
        expect(expected, key).toBeDefined();
        const resolved = surfaceFragmentResolvedFor(
          escape,
          lens,
          balloon,
          plane,
          bulb,
          finish,
          0,
          source,
        );
        const emitted = surfaceFragmentFor(
          escape,
          lens,
          balloon,
          plane,
          bulb,
          finish,
          0,
          source,
        );
        expect(sha256(resolved).slice(0, 16), `${key} resolved`).toBe(
          expected.resolved,
        );
        expect(sha256(emitted).slice(0, 16), `${key} emitted`).toBe(
          expected.emitted,
        );
        // The arm adds no token even to the raw composition.
        expect(resolved, key).not.toContain("patternShade");
        expect(resolved, key).not.toContain("patternHash3");
        expect(resolved, key).not.toContain("SURFACE_PATTERN");
      }
    }
  });

  it("compiles exactly one patternShade body and the routing splice into EVERY variant with the flag on", () => {
    for (const [name, [escape, lens, balloon, plane, bulb]] of pairings) {
      const resolved = surfaceFragmentResolvedFor(
        escape,
        lens,
        balloon,
        plane,
        bulb,
        0,
        1,
      );
      expect(
        countOccurrences(
          resolved,
          "vec3 patternShade(vec3 base, vec3 objectP, vec4 fb, vec4 calibration, float sheets, float pixelFootprint) {",
        ),
        name,
      ).toBe(1);
      expect(resolved, name).toContain("uniform vec4 uPatternCalibration;");
      // The pattern slot fetch and the shading call, once each.
      expect(
        countOccurrences(
          resolved,
          "int patternSlot = clamp(firstChoice, 0, uMapCount - 1);",
        ),
        name,
      ).toBe(1);
      expect(countOccurrences(resolved, "base = patternShade("), name).toBe(1);
      expect(resolved, name).toContain("uMapFinishB[patternSlot]");
      // The shared A/B gate exposes both arrays under pattern-only too.
      expect(resolved, name).toContain("uniform vec4 uMapFinishA[MAX_MAPS];");
      expect(resolved, name).toContain("uniform vec4 uMapFinishB[MAX_MAPS];");
    }
    // The two existing refusals hold with the pattern on; it adds none.
    expect(() => surfaceFragmentFor(0, 0, 1, 1, 0, 0, 1)).toThrow(RangeError);
    expect(() => surfaceFragmentFor(1, 0, 0, 0, 1, 0, 1)).toThrow(RangeError);
  });

  it("keeps the fixed classic lighting formula under pattern-only, and no pattern tokens under finish-only", () => {
    for (const [name, [escape, lens, balloon, plane, bulb]] of pairings) {
      // Pattern-only: the fixed formula stays literal.
      const patternedOnly = surfaceFragmentResolvedFor(
        escape,
        lens,
        balloon,
        plane,
        bulb,
        0,
        1,
      );
      expect(patternedOnly, name).toContain(
        "float specular = pow(max(dot(n, halfVec), 0.0), 32.0) * 0.4;",
      );
      expect(patternedOnly, name).not.toContain("finishShade");
      // Finish-only: no pattern helper, no calibration read.
      const finishOnly = surfaceFragmentResolvedFor(
        escape,
        lens,
        balloon,
        plane,
        bulb,
        1,
        0,
      );
      expect(finishOnly, name).not.toContain("patternShade");
      expect(finishOnly, name).not.toContain("uPatternCalibration");
      expect(finishOnly, name).not.toContain("patternHash3");
      // Both: the fixed formula is gone and both arms are present.
      const both = surfaceFragmentResolvedFor(
        escape,
        lens,
        balloon,
        plane,
        bulb,
        1,
        1,
      );
      expect(both, name).toContain("patternShade");
      expect(both, name).toContain("finishShade");
      expect(both, name).not.toContain("32.0) * 0.4;");
    }
  });

  it("orders pattern albedo after the balloon palette and tint and before the shadow/AO lighting, leaving the floor untouched", () => {
    const resolved = surfaceFragmentResolvedFor(0, 0, 1, 0, 0, 1, 1);
    const balloonPalette = resolved.indexOf(
      "base = texture(\n        uBalloonColorLUT,",
    );
    const balloonTint = resolved.indexOf(
      "base = mix(base, uBalloonTint, uBalloonTintStrength * shell);",
    );
    const patternCall = resolved.indexOf("base = patternShade(");
    const shadowLoop = resolved.indexOf("// Soft shadow: classic DE penumbra");
    expect(balloonPalette).toBeGreaterThan(0);
    expect(balloonTint).toBeGreaterThan(balloonPalette);
    expect(patternCall).toBeGreaterThan(balloonTint);
    expect(shadowLoop).toBeGreaterThan(patternCall);
    // The ground-plane shader never calls the transform pattern helper.
    const plane = surfaceFragmentResolvedFor(0, 0, 0, 1, 0, 0, 1);
    const groundMatch = plane.match(/vec3 shadeGroundPlane\([\s\S]*?\n\s*\}/);
    expect(groundMatch).not.toBeNull();
    expect(groundMatch![0]).not.toContain("patternShade");
    expect(groundMatch![0]).not.toContain("uPatternCalibration");
  });

  it("routes the source hit through balloon cpos and the final inverse, and through the fold-lens winner", () => {
    // Balloon + affine final: shell winners use the pre-inversion cpos,
    // then the existing final inverse applies.
    const balloon = surfaceFragmentResolvedFor(0, 0, 1, 0, 0, 0, 1);
    expect(balloon).toContain("if (shell > 0.5) {");
    expect(balloon).toContain("patternSource = cpos;");
    expect(balloon).toContain(
      "patternSource = uFinalInvM * patternSource + uFinalInvT;",
    );
    expect(balloon).toContain(
      "vec3 objectP = (patternSource - uBoundCenter) / uBoundingRadius;",
    );
    // Non-balloon: pos straight into the final inverse.
    const plain = surfaceFragmentResolvedFor(0, 0, 0, 0, 0, 0, 1);
    expect(plain).toContain("patternSource = pos;");
    expect(plain).not.toContain("patternSource = cpos;");
    // The fold lens: the winning branch's core query, never a matrix.
    const lens = surfaceFragmentResolvedFor(0, 1, 0, 0, 0, 0, 1);
    expect(lens).toContain("patternSource = patternFoldLensSource;");
    expect(lens).not.toContain(
      "patternSource = uFinalInvM * patternSource + uFinalInvT;",
    );
    expect(lens).toContain("patternFoldLensSource = bestQ;");
    // The footprint is the tier-independent acceptance epsilon at the hit,
    // normalized by the RAW bounding radius.
    expect(plain).toContain(
      "float patternFootprint = uAcceptPixelEps * t / uBoundingRadius;",
    );
  });

  it("keeps the pattern arm on through every recompose site and hands the calibration to the shader", () => {
    const material = createSurfaceMaterial();
    setSurfaceMaterials(material, patternMaterials(true));
    const fetchLine =
      "vec3 col = finishShade(base, pos, n, rd, shadow, ao, background, uMapFinishA[fSlot], uMapFinishB[fSlot], uAcceptPixelEps);";
    const finished = (what: string) => {
      expect(material.defines.SURFACE_PATTERN, what).toBe(1);
      expect(material.defines.SURFACE_FINISH, what).toBe(1);
      expect(material.fragmentShader, what).toContain("vec3 patternShade(");
      expect(material.fragmentShader, what).toContain(fetchLine);
      expect(material.fragmentShader, what).toContain("uPatternCalibration");
    };
    setSurfaceSystem(material, de3([map3()]), [black]);
    finished("affine system");
    const withLens = de3([map3()]);
    withLens.foldFinal = {
      invM: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      invT: [0, 0, 0],
      sigmaMin: 1,
      foldKind: 1,
      invW: 1,
      absW: 1,
      postInvM: null,
      postInvT: null,
      postSigmaMin: 1,
      foldRadii: CLASSIC_SURFACE_FOLD_RADII,
    };
    setSurfaceSystem(material, withLens, [black]);
    expect(material.fragmentShader).toContain("patternFoldLensSource");
    finished("lens system");
    setEscapeSystem(
      material,
      buildEscapeDE([
        {
          id: 0,
          position: [0.4, 0.3, 0.2],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          variations: [{ type: "mandelbox", weight: 2 }],
        },
      ]),
      black,
    );
    finished("escape system");
    setBulbSystem(
      material,
      buildBulbDE([
        {
          id: 0,
          position: [0.05, -0.1, 0.02],
          rotation: [0, 0, 0],
          scale: [1.3, 1.3, 1.3],
          variations: [{ type: "bulb", weight: 1 }],
        },
      ]),
      black,
    );
    finished("bulb system");
    const de = de3([map3()]);
    setSurfaceSystem(material, de, [black]);
    const ball = balloonBall(de);
    setSurfaceBalloon(material, {
      center: ball.center,
      rho: ball.radius * BALLOON_RHO_MARGIN,
      R: 1.6 * ball.radius,
      far: BALLOON_FAR_CAP_RHO * ball.radius,
    });
    finished("balloon on");
    setSurfaceBalloon(material, null);
    finished("balloon off");
    setSurfaceGroundPlane(material, {
      y: -1.2,
      fadeStart: 4,
      fadeEnd: 10,
      ballCenter: [0, 0, 0],
      ballRadius: 1,
      albedo: [0.62, 0.62, 0.62],
    });
    finished("plane on");
    setSurfaceMaterials(material, null);
    expect(material.fragmentShader).not.toContain("patternShade");
  });
});

import { surfaceFragmentResolvedFor } from "./surface-material-assembler";
import { createSurfaceMaterial } from "./surface-material";
import { resolveSphairahedron } from "../shape/sphairahedron";
import { buildSphairahedronDE } from "../distance/sphairahedron-de";
import {
  setSphairahedronSystem,
  sphairahedronFragmentArmLimit,
} from "./surface-material-subject-system";
import {
  SURFACE_SPHAIRA_MAX_TERMS,
  SURFACE_SPHAIRA_MAX_PIECES,
  SURFACE_SPHAIRA_MAX_FACES,
} from "./surface-material-limits";
import {
  type SurfaceMaterialSlots,
  CLASSIC_SURFACE_MATERIAL,
} from "../distance/surface-material-wire";
import { resolveSurfaceFinish } from "../look/surface-finish";
import { setSurfaceMaterials } from "./surface-material-scene";

describe("SURFACE_SPHAIRA GLSL arm", () => {
  const resolved = surfaceFragmentResolvedFor(
    0,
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
    1,
  );

  it("replaces the descent bodies wholesale with the scan fold's own three surfaceDE overloads", () => {
    expect(resolved).toContain("uniform vec4 uSphFaces[12];");
    expect(resolved).toContain("uniform vec4 uSphTerms[16];");
    expect(resolved).toContain("uniform vec4 uSphPieces[2];");
    expect(resolved).toContain("uniform vec4 uSphParams;");
    expect(resolved).toContain("void sphairaFold(");
    expect(resolved).toContain("float sphairaTileSDF(");
    // Exactly the arm's three overloads, and none of the descent
    // machinery.
    expect((resolved.match(/float surfaceDE\(/g) ?? []).length).toBe(3);
    expect(resolved).not.toContain("fcQ[FOLD_W]");
    expect(resolved).not.toContain("uEscM");
    // The estimate's damping is the arm's own constant, and the pass cap
    // is baked — no uMaxDepth read in the fold.
    expect(resolved).toContain("SPHAIRA_FUDGE = 0.2");
    expect(resolved).toContain("SPHAIRA_CAP = 50");
    // The hit overload's attribution: last-move face + move count trap.
    expect(resolved).toContain("firstChoice = max(lastFace, 0)");
    expect(resolved).toContain("clamp(float(moves) / 16.0, 0.0, 1.0)");
  });

  it("refuses every alternative-arm and transform-system clash, naming the define", () => {
    // Every clash call carries the sphaira flag itself — the arm's own
    // refusal, not a plain variant's. Full positional lists, the
    // resolver's own signature shape.
    const withSphaira = (
      escape: number,
      lens = 0,
      balloon = 0,
      plane = 0,
      bulb = 0,
      menger = 0,
    ): Parameters<typeof surfaceFragmentResolvedFor> => [
      escape,
      lens,
      balloon,
      plane,
      bulb,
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
      menger,
      1,
    ];
    expect(() => surfaceFragmentResolvedFor(...withSphaira(1))).toThrow(
      /SURFACE_ESCAPE/,
    );
    expect(() =>
      surfaceFragmentResolvedFor(...withSphaira(0, 0, 0, 0, 1)),
    ).toThrow(/SURFACE_BULB/);
    expect(() =>
      surfaceFragmentResolvedFor(...withSphaira(0, 0, 0, 0, 0, 1)),
    ).toThrow(/SURFACE_MENGER/);
    expect(() => surfaceFragmentResolvedFor(...withSphaira(0, 1))).toThrow(
      /SURFACE_FOLD_LENS/,
    );
    expect(() => surfaceFragmentResolvedFor(...withSphaira(0, 0, 1))).toThrow(
      /SURFACE_BALLOON/,
    );
  });

  it("setSphairahedronSystem packs the kernel's table wire and flips the material onto the arm", () => {
    const material = createSurfaceMaterial();
    const r = resolveSphairahedron({ family: "tetra333" });
    if (!r.ok) throw new Error(r.reasons.join("; "));
    const de = buildSphairahedronDE(r.construction);
    setSphairahedronSystem(material, de, [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
      [1, 1, 0],
    ]);
    const u = material.uniforms;
    expect((u.uSphParams.value as { x: number; y: number; z: number }).x).toBe(
      de.faceCount,
    );
    expect((u.uSphParams.value as { y: number; z: number }).y).toBe(
      de.termCount,
    );
    expect(u.uMapCount.value).toBe(de.faceCount);
    // Face 0's A/B lanes carry the DE's own table values (the kernel's
    // binding-1 wire, read through the same packer).
    const face0 = (u.uSphFaces.value as { toArray: () => number[] }[])[0];
    expect(face0.toArray()[0]).toBeCloseTo(de.faceData[0], 12);
    expect(face0.toArray()[1]).toBeCloseTo(de.faceData[1], 12);
    expect(face0.toArray()[2]).toBeCloseTo(de.faceData[2], 12);
    expect(face0.toArray()[3]).toBe(0);
    const face1 = (u.uSphFaces.value as { toArray: () => number[] }[])[1];
    expect(face1.toArray()[0]).toBe(de.faceData[3]);
    expect(face1.toArray()[1]).toBe(0);
    expect(face1.toArray()[2]).toBe(0);
    // The slot wire: one colour per face, the trap coordinate its face
    // index over faceCount − 1.
    expect(
      (u.uMapColor.value as { toArray: () => number[] }[])[0].toArray(),
    ).toEqual([1, 0, 0]);
    expect((u.uTrapIndex.value as number[])[3]).toBe(1);
    // The march sphere: the construction's framing ball, step scale 1.
    expect(u.uBoundingRadius.value).toBe(de.boundingRadius);
    expect(u.uStepScale.value).toBe(1);
    expect(material.defines.SURFACE_SPHAIRA).toBe(1);
    expect(material.defines.SURFACE_FOLDS).toBe(0);
    expect(material.fragmentShader).toContain("void sphairaFold(");
    // The colour-count contract refuses a mismatched wire.
    expect(() => setSphairahedronSystem(material, de, [[1, 0, 0]])).toThrow(
      /4 face colours/,
    );
    material.dispose();
  });

  it("fits every shipped construction inside the per-table caps", () => {
    const families: Array<
      [Parameters<typeof resolveSphairahedron>[0], number]
    > = [
      [{ family: "tetra333" }, 4],
      [{ family: "prism2", z2: 2 }, 5],
      [{ family: "cube1", za: 0.5, zb: 1.0 }, 6],
      [{ family: "cube4", za: 0.4, zb: 0.3 }, 6],
      [{ family: "cube9", za: 0.3, zb: 0.2 }, 6],
      [
        {
          family: "tetra333",
          inversion: { cx: 0.5, cy: 3, cz: 0, r: 1.3 },
        },
        4,
      ],
    ];
    for (const [block, faces] of families) {
      const r = resolveSphairahedron(block);
      if (!r.ok) throw new Error(r.reasons.join("; "));
      const de = buildSphairahedronDE(r.construction);
      expect(de.faceCount).toBe(faces);
      expect(sphairahedronFragmentArmLimit(de)).toBeNull();
      // The setter's own contract: the counts ride the wire it packs.
      expect(de.termCount).toBeLessThanOrEqual(SURFACE_SPHAIRA_MAX_TERMS);
      expect(de.pieceCount).toBeLessThanOrEqual(SURFACE_SPHAIRA_MAX_PIECES);
    }
    // A hypothetical over-cap construction refuses with the cap named.
    expect(
      sphairahedronFragmentArmLimit({
        faceCount: 7,
        termCount: 5,
        pieceCount: 1,
      }),
    ).toBe("faces");
    expect(
      sphairahedronFragmentArmLimit({
        faceCount: 6,
        termCount: 9,
        pieceCount: 1,
      }),
    ).toBe("terms");
  });

  it("a finish-gate flip inside the arm re-resolves WITH the sphaira core", () => {
    // The latent defect the per-face finishes surface: setSurfaceMaterials'
    // re-resolve passed no menger/sphaira args, so the flip compiled a
    // program with no sphaira core under tables the material still packs.
    const material = createSurfaceMaterial();
    const r = resolveSphairahedron({ family: "tetra333" });
    if (!r.ok) throw new Error(r.reasons.join("; "));
    const de = buildSphairahedronDE(r.construction);
    setSphairahedronSystem(material, de, [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
      [1, 1, 0],
    ]);
    const finishSlots: SurfaceMaterialSlots = {
      slots: [
        {
          finish: resolveSurfaceFinish({ metalness: 1 }),
          pattern: CLASSIC_SURFACE_MATERIAL.pattern,
        },
        {
          finish: resolveSurfaceFinish({ metalness: 1 }),
          pattern: CLASSIC_SURFACE_MATERIAL.pattern,
        },
        {
          finish: resolveSurfaceFinish({ metalness: 1 }),
          pattern: CLASSIC_SURFACE_MATERIAL.pattern,
        },
        {
          finish: resolveSurfaceFinish({ metalness: 1 }),
          pattern: CLASSIC_SURFACE_MATERIAL.pattern,
        },
      ],
      finish: true,
      pattern: false,
      optics: false,
    };
    setSurfaceMaterials(material, finishSlots);
    expect(material.defines.SURFACE_SPHAIRA).toBe(1);
    expect(material.defines.SURFACE_FINISH).toBe(1);
    expect(material.fragmentShader).toContain("void sphairaFold(");
    expect(material.fragmentShader).toContain("finishShade");
    // The reverse flip (classic-from-finished) keeps the core too.
    setSurfaceMaterials(material, null);
    expect(material.defines.SURFACE_SPHAIRA).toBe(1);
    expect(material.defines.SURFACE_FINISH).toBe(0);
    expect(material.fragmentShader).toContain("void sphairaFold(");
    expect(material.fragmentShader).not.toContain("finishShade");
    material.dispose();
  });
});

describe("the sphaira arm's table-uniform sizing", () => {
  it("declares and allocates the WIRE's two vec4s per face/term, not the caps", () => {
    // The arm's fold indexes uSphFaces[fi * 2 + 1] over faceCount faces:
    // at the caps that is 2*6 and 2*8 vec4s. Declared 6/8 — sized by the
    // caps, not the wire — every construction over three faces read
    // out-of-bounds uniforms (inert zeros), the scan folded nothing, and
    // the arm rendered empty for every shipped subject while the gate's
    // surfacegl leg settled vacuously. Pin both halves of the contract:
    // the emitted declaration and the allocated value arrays.
    const src = surfaceFragmentResolvedFor(
      0,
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
      1,
    );
    expect(src).toContain("uniform vec4 uSphFaces[12]");
    expect(src).toContain("uniform vec4 uSphTerms[16]");
    expect(src).toContain("uniform vec4 uSphPieces[2]");
    const material = createSurfaceMaterial();
    expect((material.uniforms.uSphFaces.value as unknown[]).length).toBe(
      SURFACE_SPHAIRA_MAX_FACES * 2,
    );
    expect((material.uniforms.uSphTerms.value as unknown[]).length).toBe(
      SURFACE_SPHAIRA_MAX_TERMS * 2,
    );
  });
});

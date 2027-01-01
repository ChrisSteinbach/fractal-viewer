import type { Vec3 } from "./surface-compute.fixture";
import { SURFACE_GPU_HIT_FLOOR } from "../distance/surface-de-gpu-layout";
import { SURFACE_FULL_HIT_FLOOR } from "./surface-material-limits";
import { rotorMatrix, identityRotorPair, rotateInPlane } from "../view/rotor4";
import { surface4FragmentFor } from "./surface-material-4d-assembler";
import { surfaceDeKernelWgsl } from "../distance/surface-de-gpu";

type Vec4 = [number, number, number, number];

/** Read the position operand from the generated WGSL radius lift. Keeping
 * this extraction deliberately narrow makes the numeric parity cases below
 * exercise the generated shader's choice, rather than restating which choice
 * the test expects. */
function wgslBalloonRadiusSource(wgsl: string): "pos" | "colorPos" {
  const matches = [
    ...wgsl.matchAll(
      /let q4c = rotorInvApply4\(vec4f\((hi\.colorPos|pos), hitW\)\);/g,
    ),
  ];
  expect(matches).toHaveLength(1);
  return matches[0][1] === "hi.colorPos" ? "colorPos" : "pos";
}

/** GLSL twin of {@link wgslBalloonRadiusSource}. The fragment shader names
 * the balloon hit-info source `cpos`; both spellings map to the same semantic
 * source below. */
function glslBalloonRadiusSource(glsl: string): "pos" | "colorPos" {
  const matches = [
    ...glsl.matchAll(
      /vec4 q4 = uInvRotor \* vec4\((cpos|pos), uW0 \+ sStar \* uSliceHalfW\);/g,
    ),
  ];
  expect(matches).toHaveLength(1);
  return matches[0][1] === "cpos" ? "colorPos" : "pos";
}

/** Read the position operand from the generated WGSL height ramp. */
function wgslBalloonHeightSource(wgsl: string): "pos" | "colorPos" {
  const matches = [
    ...wgsl.matchAll(
      /u = clamp\((hi\.colorPos|pos)\.y \/ params\.visRadius4 \* 0\.5 \+ 0\.5, 0\.0, 1\.0\);/g,
    ),
  ];
  expect(matches).toHaveLength(1);
  return matches[0][1] === "hi.colorPos" ? "colorPos" : "pos";
}

/** GLSL twin of {@link wgslBalloonHeightSource}. */
function glslBalloonHeightSource(glsl: string): "pos" | "colorPos" {
  const matches = [
    ...glsl.matchAll(
      /u = clamp\((cpos|pos)\.y \/ uVisibleRadius \* 0\.5 \+ 0\.5, 0\.0, 1\.0\);/g,
    ),
  ];
  expect(matches).toHaveLength(1);
  return matches[0][1] === "cpos" ? "colorPos" : "pos";
}

/** Apply the inverse of a row-major SO(4) rotor. Both shader packers upload
 * this transpose, but spelling the multiply here lets a non-identity rotor
 * expose a source-coordinate error that the identity case alone could hide. */
function inverseRotorApply4(rotor: number[], q: Vec4): Vec4 {
  return [0, 1, 2, 3].map((row) =>
    q.reduce((sum, value, column) => sum + rotor[column * 4 + row] * value, 0),
  ) as Vec4;
}

function shaderRadiusU(
  source: "pos" | "colorPos",
  rotor: number[],
  pos: Vec3,
  colorPos: Vec3,
  w0: number,
  sliceHalfW: number,
  sStar: number,
): number {
  const p = source === "colorPos" ? colorPos : pos;
  const q = inverseRotorApply4(rotor, [
    p[0],
    p[1],
    p[2],
    w0 + sStar * sliceHalfW,
  ]);
  const center: Vec4 = [0.13, -0.21, 0.34, -0.08];
  const radius = Math.hypot(
    q[0] - center[0],
    q[1] - center[1],
    q[2] - center[2],
    q[3] - center[3],
  );
  return Math.min(Math.max((radius - 0.17) * 0.73, 0), 1);
}

function shaderHeightU(
  source: "pos" | "colorPos",
  pos: Vec3,
  colorPos: Vec3,
  visibleRadius: number,
): number {
  const p = source === "colorPos" ? colorPos : pos;
  return Math.min(Math.max((p[1] / visibleRadius) * 0.5 + 0.5, 0), 1);
}

describe("the two engines' full-tier hit floor (mirror pin)", () => {
  it("is ONE number: surface-de-gpu.ts's SURFACE_GPU_HIT_FLOOR is surface-material.ts's SURFACE_FULL_HIT_FLOOR", () => {
    // `SURFACE_GPU_HIT_FLOOR`'s own doc calls itself a "Mirror of
    // surface-material-limits.ts's SURFACE_FULL_HIT_FLOOR", and this renderer's
    // `hitFloor` spec field names both — but until this test the two were
    // only ever pinned to their own literals in their own files, so
    // retuning the GLSL side left the suite green and the two engines
    // accepting hits at different distances on the same scene. The
    // equality is the claim; the literal is the second line, so a
    // deliberate retune has to move BOTH constants and this test with them.
    // Asserted here rather than beside the kernel, whose part uses no
    // renderer.
    expect(SURFACE_GPU_HIT_FLOOR).toBe(SURFACE_FULL_HIT_FLOOR);
    expect(SURFACE_FULL_HIT_FLOOR).toBe(1.0e-5);
  });
});

describe("the two engines' 4D balloon radius source (mirror pin)", () => {
  const identityRotor = rotorMatrix(identityRotorPair());
  const rotatedRotor = rotorMatrix(
    rotateInPlane(identityRotorPair(), "xw", Math.PI / 5),
  );
  const views = [
    {
      name: "identity rotor, off-center thick slice",
      rotor: identityRotor,
      w0: 0.31,
      sliceHalfW: 0.19,
      sStar: -0.65,
    },
    {
      name: "xw rotor, off-center thick slice",
      rotor: rotatedRotor,
      w0: -0.27,
      sliceHalfW: 0.22,
      sStar: 0.7,
    },
  ];
  const marchedPos: Vec3 = [0.24, -0.18, 0.41];
  const invertedSource: Vec3 = [1.17, 0.36, -0.72];
  const glsl = surface4FragmentFor(1, 0);

  it.each(["affine4", "fold4"] as const)(
    "%s lifts the balloon argmin's inverted source, matching WebGL's cpos contract",
    (core) => {
      const wgsl = surfaceDeKernelWgsl({
        mode: "shade",
        core,
        width: 4,
        workgroupSize: 32,
        sharedFrontier: false,
        bnbStage2: false,
        balloon: true,
      });
      expect(wgsl).toContain(
        "let q4c = rotorInvApply4(vec4f(hi.colorPos, hitW));",
      );
      expect(wgsl).not.toContain("let q4c = rotorInvApply4(vec4f(pos, hitW));");
      expect(wgslBalloonRadiusSource(wgsl)).toBe(glslBalloonRadiusSource(glsl));
    },
  );

  it.each(
    (["affine4", "fold4"] as const).flatMap((core) =>
      views.map((view) => ({ core, ...view })),
    ),
  )(
    "$core agrees with WebGL for $name at nonzero w0/sliceHalfW/sStar",
    ({ core, rotor, w0, sliceHalfW, sStar }) => {
      const wgsl = surfaceDeKernelWgsl({
        mode: "shade",
        core,
        width: 4,
        workgroupSize: 32,
        sharedFrontier: false,
        bnbStage2: false,
        balloon: true,
      });
      const compute = shaderRadiusU(
        wgslBalloonRadiusSource(wgsl),
        rotor,
        marchedPos,
        invertedSource,
        w0,
        sliceHalfW,
        sStar,
      );
      const webgl = shaderRadiusU(
        glslBalloonRadiusSource(glsl),
        rotor,
        marchedPos,
        invertedSource,
        w0,
        sliceHalfW,
        sStar,
      );
      const staleMarchedPositionResult = shaderRadiusU(
        "pos",
        rotor,
        marchedPos,
        invertedSource,
        w0,
        sliceHalfW,
        sStar,
      );

      expect(compute).toBeCloseTo(webgl, 12);
      expect(Math.abs(webgl - staleMarchedPositionResult)).toBeGreaterThan(0.1);
    },
  );
});

describe("the two engines' 4D balloon height source (mirror pin)", () => {
  const marchedPos: Vec3 = [0.24, -0.18, 0.41];
  const invertedSource: Vec3 = [1.17, 0.36, -0.72];
  const visibleRadius = 1.6;
  const glsl = surface4FragmentFor(1, 0);

  it.each(["affine4", "fold4"] as const)(
    "%s reads the balloon argmin's inverted source, matching WebGL's cpos contract",
    (core) => {
      const wgsl = surfaceDeKernelWgsl({
        mode: "shade",
        core,
        width: 4,
        workgroupSize: 32,
        sharedFrontier: false,
        bnbStage2: false,
        balloon: true,
      });
      expect(wgsl).toContain(
        "u = clamp(hi.colorPos.y / params.visRadius4 * 0.5 + 0.5, 0.0, 1.0);",
      );
      expect(wgsl).not.toContain(
        "u = clamp(pos.y / params.visRadius4 * 0.5 + 0.5, 0.0, 1.0);",
      );
      expect(wgslBalloonHeightSource(wgsl)).toBe(glslBalloonHeightSource(glsl));
    },
  );

  it.each(["affine4", "fold4"] as const)(
    "%s agrees with WebGL for a shell winner away from the marched hit",
    (core) => {
      const wgsl = surfaceDeKernelWgsl({
        mode: "shade",
        core,
        width: 4,
        workgroupSize: 32,
        sharedFrontier: false,
        bnbStage2: false,
        balloon: true,
      });
      const compute = shaderHeightU(
        wgslBalloonHeightSource(wgsl),
        marchedPos,
        invertedSource,
        visibleRadius,
      );
      const webgl = shaderHeightU(
        glslBalloonHeightSource(glsl),
        marchedPos,
        invertedSource,
        visibleRadius,
      );
      const staleMarchedPositionResult = shaderHeightU(
        "pos",
        marchedPos,
        invertedSource,
        visibleRadius,
      );

      expect(compute).toBeCloseTo(webgl, 12);
      expect(Math.abs(webgl - staleMarchedPositionResult)).toBeGreaterThan(0.1);
    },
  );
});

import type { Transform } from "../shape/types";
import {
  SURFACE_GPU_PARAMS_BYTES,
  SURFACE_GPU_HIT_FLOOR,
  SURFACE_GPU_LENS_POST_BYTES,
  SURFACE_GPU_PARAMS_BALLOON_BYTES,
  SURFACE_GPU_MAP_VEC4,
  SURFACE_GPU_MAP4_VEC4,
} from "./surface-de-gpu-layout";
import { buildSurfaceDE } from "./surface-de-build";
import {
  foldSystemTransforms,
  spherefoldFinalTransform,
  normalizeSignedZero,
  POST_WIRE_FORWARD_3,
  POST_WIRE_AFFINE,
  POST_WIRE_INVERSE_3,
  POST_WIRE_INVERSE_4,
  POST_WIRE_FORWARD_4,
  POST_WIRE_SCALED,
  fourDFoldSystemTransforms,
  view4,
  kernelOpts,
} from "./surface-de-gpu.fixture";
import { packSurfaceGpuParams, packEscapeGpuMaps } from "./surface-de-gpu-pack";
import {
  type SurfaceDE,
  CLASSIC_SURFACE_FOLD_RADII,
  SURFACE_FOLD_BOXFOLD,
} from "../bounds/surface-de-state";
import { balloonBall, buildBalloon } from "../bounds/balloon-ball";
import { BALLOON_FAR_CAP_RHO, BALLOON_RHO_MARGIN } from "../shape/balloon";
import type { SurfaceGpuPose } from "./surface-de-gpu-options";
import { packSurfaceGpuMaps, packSurfaceGpuMaps4 } from "./surface-de-gpu-maps";
import { buildSurfaceDE4 } from "./surface-de-build-4d";
import { buildEscapeDE } from "./escape-de";
import { packSurface4GpuParams } from "./surface-de-gpu-pack4";
import { surfaceDeKernelWgsl } from "./surface-de-gpu";

const POST_WIRE_SCALED_INVERSE_3 = [
  2, 0, 0, -0.5, 0, 1, 0, 0.5, 0, 0, 0.5, -0.375,
];

/** Plain affine final transform (no variations) — gives `SurfaceDE.final` a
 * real, non-identity lens to round-trip against the packer's finalM/finalT
 * offsets, as a counterpart to the no-final-transform identity case. */
function affineFinalTransform(): Transform {
  return {
    id: 99,
    position: [0.3, -0.2, 0.1],
    rotation: [0.4, 0.2, -0.3],
    scale: [0.8, 0.8, 0.8],
  };
}

describe("packSurfaceGpuParams byte length", () => {
  it("returns an ArrayBuffer of exactly SURFACE_GPU_PARAMS_BYTES (288 bytes since the lens fold's authored lengths were appended to the lens block, per the module doc)", () => {
    expect(SURFACE_GPU_PARAMS_BYTES).toBe(288);
    const de = buildSurfaceDE(foldSystemTransforms());
    const buf = packSurfaceGpuParams(de, { itemCount: 5 });
    expect(buf).toBeInstanceOf(ArrayBuffer);
    expect(buf.byteLength).toBe(SURFACE_GPU_PARAMS_BYTES);
  });
});

describe("packSurfaceGpuParams field round-trip (doc offsets)", () => {
  it("round-trips boundCenter/boundingRadius/escapeRadius/stepScale/visibleBoundingRadius/slowestSigma/stepCos/stepSin/mapCount/maxDepth at their documented offsets", () => {
    const de = buildSurfaceDE(foldSystemTransforms());
    const view = new DataView(packSurfaceGpuParams(de, { itemCount: 1 }));

    expect(view.getFloat32(0, true)).toBe(Math.fround(de.boundCenter[0]));
    expect(view.getFloat32(4, true)).toBe(Math.fround(de.boundCenter[1]));
    expect(view.getFloat32(8, true)).toBe(Math.fround(de.boundCenter[2]));
    expect(view.getFloat32(12, true)).toBe(Math.fround(de.boundingRadius));
    expect(view.getFloat32(16, true)).toBe(Math.fround(de.escapeRadius));
    expect(view.getFloat32(20, true)).toBe(Math.fround(de.stepScale));
    expect(view.getFloat32(24, true)).toBe(
      Math.fround(de.visibleBoundingRadius),
    );
    expect(view.getFloat32(28, true)).toBe(Math.fround(de.slowestSigma));
    expect(view.getFloat32(32, true)).toBe(Math.fround(de.symmetry.stepCos));
    expect(view.getFloat32(36, true)).toBe(Math.fround(de.symmetry.stepSin));
    expect(view.getUint32(40, true)).toBe(de.symmetry.order);
    expect(view.getUint32(48, true)).toBe(de.maps.length);
    expect(view.getUint32(52, true)).toBe(de.maxDepth);
  });

  it("maps symmetry plane yz/xz/xy to symPlane 0/1/2 at offset 44 — the frozen axis codes", () => {
    for (const [plane, expected] of [
      ["yz", 0],
      ["xz", 1],
      ["xy", 2],
    ] as const) {
      const de = buildSurfaceDE(foldSystemTransforms(), null, {
        order: 1,
        plane,
      });
      const view = new DataView(packSurfaceGpuParams(de, { itemCount: 1 }));
      expect(view.getUint32(44, true)).toBe(expected);
    }
  });

  it("round-trips the run params' itemCount/stepsThisPass/cutoff/footprint/marchSteps at their documented offsets", () => {
    const de = buildSurfaceDE(foldSystemTransforms());
    const view = new DataView(
      packSurfaceGpuParams(de, {
        itemCount: 777,
        stepsThisPass: 12,
        cutoff: 0.025,
        footprint: 0.125,
        marchSteps: 160,
      }),
    );
    expect(view.getUint32(56, true)).toBe(777);
    expect(view.getUint32(60, true)).toBe(12);
    expect(view.getFloat32(64, true)).toBe(Math.fround(0.025));
    expect(view.getFloat32(68, true)).toBe(Math.fround(0.125));
    expect(view.getUint32(72, true)).toBe(160);
  });

  it("defaults stepsThisPass/cutoff/footprint/marchSteps to the documented zero when the run params omit them", () => {
    const de = buildSurfaceDE(foldSystemTransforms());
    const view = new DataView(packSurfaceGpuParams(de, { itemCount: 3 }));
    expect(view.getUint32(60, true)).toBe(0);
    expect(view.getFloat32(64, true)).toBe(0);
    expect(view.getFloat32(68, true)).toBe(0);
    expect(view.getUint32(72, true)).toBe(0);
  });

  it("packs hitFloorEps at offset 80 as fround(boundingRadius * SURFACE_GPU_HIT_FLOOR)", () => {
    // The literal alone is NOT the mirror claim this constant's doc makes
    // ("Mirror of surface-material-limits.ts's SURFACE_FULL_HIT_FLOOR"): the two
    // are asserted EQUAL in surface-compute.test.ts, which is app-side and
    // may therefore import the Three.js-bound GLSL module this
    // shared part must not.
    expect(SURFACE_GPU_HIT_FLOOR).toBe(1.0e-5);
    const de = buildSurfaceDE(foldSystemTransforms());
    const view = new DataView(packSurfaceGpuParams(de, { itemCount: 1 }));
    expect(view.getFloat32(80, true)).toBe(
      Math.fround(de.boundingRadius * SURFACE_GPU_HIT_FLOOR),
    );
  });
});

describe("packSurfaceGpuParams final-transform lens", () => {
  it("packs an absent final transform's lens as the identity matrix, zero translation, and sigmaMin 1", () => {
    const de = buildSurfaceDE(foldSystemTransforms());
    expect(de.final).toBeNull();
    const view = new DataView(packSurfaceGpuParams(de, { itemCount: 1 }));

    // finalM row0 = [1, 0, 0], finalT.x = 0.
    expect(view.getFloat32(96, true)).toBe(1);
    expect(view.getFloat32(100, true)).toBe(0);
    expect(view.getFloat32(104, true)).toBe(0);
    expect(view.getFloat32(108, true)).toBe(0);
    // finalM row1 = [0, 1, 0], finalT.y = 0.
    expect(view.getFloat32(112, true)).toBe(0);
    expect(view.getFloat32(116, true)).toBe(1);
    expect(view.getFloat32(120, true)).toBe(0);
    expect(view.getFloat32(124, true)).toBe(0);
    // finalM row2 = [0, 0, 1], finalT.z = 0.
    expect(view.getFloat32(128, true)).toBe(0);
    expect(view.getFloat32(132, true)).toBe(0);
    expect(view.getFloat32(136, true)).toBe(1);
    expect(view.getFloat32(140, true)).toBe(0);
    expect(view.getFloat32(156, true)).toBe(1); // finalSigmaMin
  });

  it("round-trips a real affine final transform's invM rows / invT / sigmaMin at their documented offsets", () => {
    const de = buildSurfaceDE(foldSystemTransforms(), affineFinalTransform());
    if (!de.final) throw new Error("expected an affine final lens");
    const f = de.final;
    const view = new DataView(packSurfaceGpuParams(de, { itemCount: 1 }));

    expect(view.getFloat32(96, true)).toBe(Math.fround(f.invM[0]));
    expect(view.getFloat32(100, true)).toBe(Math.fround(f.invM[1]));
    expect(view.getFloat32(104, true)).toBe(Math.fround(f.invM[2]));
    expect(view.getFloat32(108, true)).toBe(Math.fround(f.invT[0]));
    expect(view.getFloat32(112, true)).toBe(Math.fround(f.invM[3]));
    expect(view.getFloat32(116, true)).toBe(Math.fround(f.invM[4]));
    expect(view.getFloat32(120, true)).toBe(Math.fround(f.invM[5]));
    expect(view.getFloat32(124, true)).toBe(Math.fround(f.invT[1]));
    expect(view.getFloat32(128, true)).toBe(Math.fround(f.invM[6]));
    expect(view.getFloat32(132, true)).toBe(Math.fround(f.invM[7]));
    expect(view.getFloat32(136, true)).toBe(Math.fround(f.invM[8]));
    expect(view.getFloat32(140, true)).toBe(Math.fround(f.invT[2]));
    expect(view.getFloat32(156, true)).toBe(Math.fround(f.sigmaMin));
  });

  it("round-trips a foldFinal lens's invM rows / invT / lensParams at the documented 208..271 offsets", () => {
    const de = buildSurfaceDE(foldSystemTransforms());
    // Synthetic, distinctive lens values — this pins the byte LAYOUT, not
    // eligibility (the throw-free packing of a real lens system is the
    // bench's job).
    const withFoldFinal: SurfaceDE = {
      ...de,
      final: null,
      foldFinal: {
        invM: [1.5, 0.25, -0.5, 0.125, 2.5, 0.75, -0.25, 0.375, 3.5],
        invT: [0.1, -0.2, 0.3],
        sigmaMin: 0.7,
        foldKind: 3,
        invW: 2.5,
        absW: 0.4,
        postInvM: null,
        postInvT: null,
        postSigmaMin: 1,
        foldRadii: CLASSIC_SURFACE_FOLD_RADII,
      },
    };
    const view = new DataView(
      packSurfaceGpuParams(withFoldFinal, { itemCount: 1 }),
    );
    expect(view.getFloat32(208, true)).toBeCloseTo(1.5, 6);
    expect(view.getFloat32(212, true)).toBeCloseTo(0.25, 6);
    expect(view.getFloat32(216, true)).toBeCloseTo(-0.5, 6);
    expect(view.getFloat32(220, true)).toBeCloseTo(0.1, 6);
    expect(view.getFloat32(224, true)).toBeCloseTo(0.125, 6);
    expect(view.getFloat32(228, true)).toBeCloseTo(2.5, 6);
    expect(view.getFloat32(232, true)).toBeCloseTo(0.75, 6);
    expect(view.getFloat32(236, true)).toBeCloseTo(-0.2, 6);
    expect(view.getFloat32(240, true)).toBeCloseTo(-0.25, 6);
    expect(view.getFloat32(244, true)).toBeCloseTo(0.375, 6);
    expect(view.getFloat32(248, true)).toBeCloseTo(3.5, 6);
    expect(view.getFloat32(252, true)).toBeCloseTo(0.3, 6);
    expect(view.getFloat32(256, true)).toBe(3);
    expect(view.getFloat32(260, true)).toBeCloseTo(2.5, 6);
    expect(view.getFloat32(264, true)).toBeCloseTo(0.4, 6);
    expect(view.getFloat32(268, true)).toBeCloseTo(0.7, 6);
  });

  it("zero-fills the whole 208..271 lens block when the DE has no foldFinal", () => {
    const de = buildSurfaceDE(foldSystemTransforms(), affineFinalTransform());
    const view = new DataView(packSurfaceGpuParams(de, { itemCount: 1 }));
    for (let off = 208; off < 272; off += 4) {
      expect(view.getFloat32(off, true)).toBe(0);
    }
  });

  it("packs a BUILT foldFinal system's core final as identity/1 and round-trips the built lens block (the wrapper alone applies the lens)", () => {
    const de = buildSurfaceDE(
      foldSystemTransforms(),
      spherefoldFinalTransform(),
    );
    // buildSurfaceDE's invariant, load-bearing for the cores: under a
    // foldFinal the affine `final` slot is null, so the packer's fallback
    // hands the descent cores the identity lens and sigmaMin 1 — they run
    // their no-lens arithmetic verbatim, exactly like the CPU cores under
    // descendLens.
    expect(de.final).toBeNull();
    const lens = de.foldFinal;
    if (!lens) throw new Error("expected a foldFinal lens");
    const view = new DataView(packSurfaceGpuParams(de, { itemCount: 1 }));

    expect(view.getFloat32(96, true)).toBe(1);
    expect(view.getFloat32(100, true)).toBe(0);
    expect(view.getFloat32(104, true)).toBe(0);
    expect(view.getFloat32(108, true)).toBe(0);
    expect(view.getFloat32(112, true)).toBe(0);
    expect(view.getFloat32(116, true)).toBe(1);
    expect(view.getFloat32(120, true)).toBe(0);
    expect(view.getFloat32(124, true)).toBe(0);
    expect(view.getFloat32(128, true)).toBe(0);
    expect(view.getFloat32(132, true)).toBe(0);
    expect(view.getFloat32(136, true)).toBe(1);
    expect(view.getFloat32(140, true)).toBe(0);
    expect(view.getFloat32(156, true)).toBe(1); // finalSigmaMin

    expect(view.getFloat32(208, true)).toBe(Math.fround(lens.invM[0]));
    expect(view.getFloat32(212, true)).toBe(Math.fround(lens.invM[1]));
    expect(view.getFloat32(216, true)).toBe(Math.fround(lens.invM[2]));
    expect(view.getFloat32(220, true)).toBe(Math.fround(lens.invT[0]));
    expect(view.getFloat32(224, true)).toBe(Math.fround(lens.invM[3]));
    expect(view.getFloat32(228, true)).toBe(Math.fround(lens.invM[4]));
    expect(view.getFloat32(232, true)).toBe(Math.fround(lens.invM[5]));
    expect(view.getFloat32(236, true)).toBe(Math.fround(lens.invT[1]));
    expect(view.getFloat32(240, true)).toBe(Math.fround(lens.invM[6]));
    expect(view.getFloat32(244, true)).toBe(Math.fround(lens.invM[7]));
    expect(view.getFloat32(248, true)).toBe(Math.fround(lens.invM[8]));
    expect(view.getFloat32(252, true)).toBe(Math.fround(lens.invT[2]));
    // lensParams — (foldKind, invW, absW, sigmaMin), the GLSL uLensParams
    // order (module doc table).
    expect(view.getFloat32(256, true)).toBe(lens.foldKind);
    expect(view.getFloat32(260, true)).toBe(Math.fround(lens.invW));
    expect(view.getFloat32(264, true)).toBe(Math.fround(lens.absW));
    expect(view.getFloat32(268, true)).toBe(Math.fround(lens.sigmaMin));
  });

  it("appends a live foldFinal post inverse after the frozen 288-byte prefix", () => {
    const de = buildSurfaceDE(
      foldSystemTransforms(),
      spherefoldFinalTransform(true),
    );
    const lens = de.foldFinal;
    if (!lens?.postInvM || !lens.postInvT) {
      throw new Error("expected a post-bearing foldFinal lens");
    }
    const packed = packSurfaceGpuParams(de, { itemCount: 1 });
    expect(packed.byteLength).toBe(
      SURFACE_GPU_PARAMS_BYTES + SURFACE_GPU_LENS_POST_BYTES,
    );
    expect(normalizeSignedZero(new Float32Array(packed, 288, 12))).toEqual(
      POST_WIRE_SCALED_INVERSE_3,
    );
    expect(new Float32Array(packed, 288, 12)).not.toEqual(
      new Float32Array(POST_WIRE_FORWARD_3),
    );
    expect(new DataView(packed).getFloat32(284, true)).toBe(
      Math.fround(lens.postSigmaMin),
    );
    expect(lens.postSigmaMin).toBeCloseTo(0.5, 12);
  });

  it("normalizes undefined foldFinal post fields before pair validation", () => {
    const de = buildSurfaceDE(
      foldSystemTransforms(),
      spherefoldFinalTransform(true),
    );
    if (!de.foldFinal) throw new Error("expected a foldFinal lens");
    const malformed: SurfaceDE = {
      ...de,
      foldFinal: {
        ...de.foldFinal,
        postInvT: undefined,
      } as unknown as NonNullable<SurfaceDE["foldFinal"]>,
    };
    expect(() => packSurfaceGpuParams(malformed, { itemCount: 1 })).toThrow(
      /both matrix and translation/,
    );
  });

  it("throws when a footprint is combined with a foldFinal lens (the fold-lens cut boundary)", () => {
    const de = buildSurfaceDE(foldSystemTransforms());
    const withFoldFinal: SurfaceDE = {
      ...de,
      final: null,
      foldFinal: {
        invM: [1, 0, 0, 0, 1, 0, 0, 0, 1],
        invT: [0, 0, 0],
        sigmaMin: 1,
        foldKind: SURFACE_FOLD_BOXFOLD,
        invW: 1,
        absW: 1,
        postInvM: null,
        postInvT: null,
        postSigmaMin: 1,
        foldRadii: CLASSIC_SURFACE_FOLD_RADII,
      },
    };
    expect(() =>
      packSurfaceGpuParams(withFoldFinal, { itemCount: 1, footprint: 0.01 }),
    ).toThrow(/footprint/);
    expect(() =>
      packSurfaceGpuParams(withFoldFinal, { itemCount: 1, footprint: 0 }),
    ).not.toThrow();
  });

  it("throws when foldFinal and final are both set — buildSurfaceDE's exclusivity invariant", () => {
    const de = buildSurfaceDE(foldSystemTransforms(), affineFinalTransform());
    expect(de.final).not.toBeNull();
    const violating: SurfaceDE = {
      ...de,
      foldFinal: {
        invM: [1, 0, 0, 0, 1, 0, 0, 0, 1],
        invT: [0, 0, 0],
        sigmaMin: 1,
        foldKind: SURFACE_FOLD_BOXFOLD,
        invW: 1,
        absW: 1,
        postInvM: null,
        postInvT: null,
        postSigmaMin: 1,
        foldRadii: CLASSIC_SURFACE_FOLD_RADII,
      },
    };
    expect(() => packSurfaceGpuParams(violating, { itemCount: 1 })).toThrow(
      /exclusive/,
    );
  });

  it("balloon third-arg null (and omitted) returns today's base-size buffer byte for byte", () => {
    const de = buildSurfaceDE(foldSystemTransforms(), affineFinalTransform());
    const omitted = new Uint8Array(packSurfaceGpuParams(de, { itemCount: 3 }));
    const explicit = new Uint8Array(
      packSurfaceGpuParams(de, { itemCount: 3 }, null),
    );
    expect(omitted.byteLength).toBe(SURFACE_GPU_PARAMS_BYTES);
    expect(explicit).toEqual(omitted);
  });

  it("packs the balloon block at the frozen 288..319 offsets from buildBalloon's numbers, growing the buffer to 320 without touching 0..287 (the lensFold quartet moved the shared block up from 272)", () => {
    expect(SURFACE_GPU_PARAMS_BALLOON_BYTES).toBe(320);
    const de = buildSurfaceDE(foldSystemTransforms());
    // The oracle link: the packed block is buildBalloon's convention —
    // MARGINED rho as the divisor, R in world units, the far cap in raw
    // ball radii — so the kernel and estimateBalloonDistance certify
    // against the same ball.
    const ball = balloonBall(de);
    const b = buildBalloon(de, 1.6);
    const balloon = {
      center: b.center,
      rho: b.rho,
      R: b.R,
      far: BALLOON_FAR_CAP_RHO * ball.radius,
    };
    const plain = new Uint8Array(packSurfaceGpuParams(de, { itemCount: 7 }));
    const buf = packSurfaceGpuParams(de, { itemCount: 7 }, balloon);
    expect(buf.byteLength).toBe(SURFACE_GPU_PARAMS_BALLOON_BYTES);
    expect(new Uint8Array(buf, 0, SURFACE_GPU_PARAMS_BYTES)).toEqual(plain);
    const view = new DataView(buf);
    expect(view.getFloat32(288, true)).toBe(Math.fround(b.center[0]));
    expect(view.getFloat32(292, true)).toBe(Math.fround(b.center[1]));
    expect(view.getFloat32(296, true)).toBe(Math.fround(b.center[2]));
    expect(view.getFloat32(300, true)).toBe(
      Math.fround(ball.radius * BALLOON_RHO_MARGIN),
    );
    expect(view.getFloat32(304, true)).toBe(Math.fround(1.6 * ball.radius));
    expect(view.getFloat32(308, true)).toBe(
      Math.fround(BALLOON_FAR_CAP_RHO * ball.radius),
    );
    expect(view.getFloat32(312, true)).toBe(0);
    expect(view.getFloat32(316, true)).toBe(0);
  });

  it("throws when a footprint is combined with the balloon (the balloon cut boundary)", () => {
    const de = buildSurfaceDE(foldSystemTransforms());
    const b = buildBalloon(de, 0.9);
    const balloon = { center: b.center, rho: b.rho, R: b.R, far: 10 };
    expect(() =>
      packSurfaceGpuParams(de, { itemCount: 1, footprint: 0.01 }, balloon),
    ).toThrow(/footprint/);
    expect(() =>
      packSurfaceGpuParams(de, { itemCount: 1, footprint: 0 }, balloon),
    ).not.toThrow();
  });
});

describe("packSurfaceGpuParams pose", () => {
  it("packs pose ro/right/up/fwd/tanHalf/aspect/pixelEps/rasterWidth/rasterHeight at their documented offsets when a pose is given", () => {
    const de = buildSurfaceDE(foldSystemTransforms());
    const pose: SurfaceGpuPose = {
      ro: [1.1, 2.2, 3.3],
      right: [1, 0, 0],
      up: [0, 1, 0],
      fwd: [0, 0, -1],
      tanHalf: 0.5773,
      aspect: 1.7778,
      rasterWidth: 640,
      rasterHeight: 360,
      pixelEps: 0.0007,
    };
    const view = new DataView(packSurfaceGpuParams(de, { itemCount: 1, pose }));

    expect(view.getFloat32(76, true)).toBe(Math.fround(pose.pixelEps));
    expect(view.getUint32(84, true)).toBe(pose.rasterWidth);
    expect(view.getUint32(88, true)).toBe(pose.rasterHeight);
    expect(view.getFloat32(144, true)).toBe(Math.fround(pose.ro[0]));
    expect(view.getFloat32(148, true)).toBe(Math.fround(pose.ro[1]));
    expect(view.getFloat32(152, true)).toBe(Math.fround(pose.ro[2]));
    expect(view.getFloat32(160, true)).toBe(Math.fround(pose.right[0]));
    expect(view.getFloat32(164, true)).toBe(Math.fround(pose.right[1]));
    expect(view.getFloat32(168, true)).toBe(Math.fround(pose.right[2]));
    expect(view.getFloat32(172, true)).toBe(Math.fround(pose.tanHalf));
    expect(view.getFloat32(176, true)).toBe(Math.fround(pose.up[0]));
    expect(view.getFloat32(180, true)).toBe(Math.fround(pose.up[1]));
    expect(view.getFloat32(184, true)).toBe(Math.fround(pose.up[2]));
    expect(view.getFloat32(188, true)).toBe(Math.fround(pose.aspect));
    expect(view.getFloat32(192, true)).toBe(Math.fround(pose.fwd[0]));
    expect(view.getFloat32(196, true)).toBe(Math.fround(pose.fwd[1]));
    expect(view.getFloat32(200, true)).toBe(Math.fround(pose.fwd[2]));
  });

  it("packs the documented pose defaults (ro=0, right=+x, up=+y, fwd=+z, tanHalf=0, aspect=1, pixelEps=0, raster=0) when no pose is given", () => {
    const de = buildSurfaceDE(foldSystemTransforms());
    const view = new DataView(packSurfaceGpuParams(de, { itemCount: 1 }));

    expect(view.getFloat32(76, true)).toBe(0); // pixelEps
    expect(view.getUint32(84, true)).toBe(0); // rasterWidth
    expect(view.getUint32(88, true)).toBe(0); // rasterHeight
    expect(view.getFloat32(144, true)).toBe(0); // ro
    expect(view.getFloat32(148, true)).toBe(0);
    expect(view.getFloat32(152, true)).toBe(0);
    expect(view.getFloat32(160, true)).toBe(1); // right = +x
    expect(view.getFloat32(164, true)).toBe(0);
    expect(view.getFloat32(168, true)).toBe(0);
    expect(view.getFloat32(172, true)).toBe(0); // tanHalf
    expect(view.getFloat32(176, true)).toBe(0); // up = +y
    expect(view.getFloat32(180, true)).toBe(1);
    expect(view.getFloat32(184, true)).toBe(0);
    expect(view.getFloat32(188, true)).toBe(1); // aspect
    expect(view.getFloat32(192, true)).toBe(0); // fwd = +z
    expect(view.getFloat32(196, true)).toBe(0);
    expect(view.getFloat32(200, true)).toBe(1);
  });
});

describe("packSurfaceGpuParams run overrides", () => {
  it("packs focusDepth into the former offset-92 padding word", () => {
    const de = buildSurfaceDE(foldSystemTransforms());
    const view = new DataView(
      packSurfaceGpuParams(de, { itemCount: 1, focusDepth: 4.25 }),
    );
    expect(view.getFloat32(92, true)).toBe(Math.fround(4.25));
    expect(
      new DataView(packSurfaceGpuParams(de, { itemCount: 1 })).getFloat32(
        92,
        true,
      ),
    ).toBe(0);
  });

  it("packs run.maxDepth at offset 52 in place of de.maxDepth", () => {
    const de = buildSurfaceDE(foldSystemTransforms());
    const view = new DataView(
      packSurfaceGpuParams(de, { itemCount: 1, maxDepth: de.maxDepth + 3 }),
    );
    expect(view.getUint32(52, true)).toBe(de.maxDepth + 3);
  });

  it("derives offset 80 from run.hitFloor when given (fround(R * hitFloor))", () => {
    const de = buildSurfaceDE(foldSystemTransforms());
    const view = new DataView(
      packSurfaceGpuParams(de, { itemCount: 1, hitFloor: 0.02 }),
    );
    expect(view.getFloat32(80, true)).toBe(
      Math.fround(de.boundingRadius * 0.02),
    );
  });

  it("keeps the documented defaults (de.maxDepth, SURFACE_GPU_HIT_FLOOR) when both overrides are omitted", () => {
    const de = buildSurfaceDE(foldSystemTransforms());
    const view = new DataView(packSurfaceGpuParams(de, { itemCount: 1 }));
    expect(view.getUint32(52, true)).toBe(de.maxDepth);
    expect(view.getFloat32(80, true)).toBe(
      Math.fround(de.boundingRadius * SURFACE_GPU_HIT_FLOOR),
    );
  });

  // Offset 204 is the former pad1 slot, claimed for the fog
  // density multiplier every core's shared shade entry reads.
  it("defaults offset 204 (fogDensity, former pad1) to 1 when run.fogDensity is omitted", () => {
    const de = buildSurfaceDE(foldSystemTransforms());
    const view = new DataView(packSurfaceGpuParams(de, { itemCount: 1 }));
    expect(view.getFloat32(204, true)).toBe(1);
  });

  it("round-trips a non-default run.fogDensity at offset 204", () => {
    const de = buildSurfaceDE(foldSystemTransforms());
    const view = new DataView(
      packSurfaceGpuParams(de, { itemCount: 1, fogDensity: 0.35 }),
    );
    expect(view.getFloat32(204, true)).toBe(Math.fround(0.35));
  });
});

describe("packSurfaceGpuMaps", () => {
  it("packs each map's invM/invT/sigmaMin/foldInvW/foldSigma/foldKind/bnbDir/invTNorm/invMSigmaMin at the documented word offsets", () => {
    // Grown 6 -> 7 by the `fold` lane carrying the map's three
    // AUTHORED fold lengths, pinned by its own test below. Then 7 -> 10 by
    // the per-map POST-AFFINE-inverse tail (postI0..2, the un-post stage),
    // appended at the struct's end — every pre-post word offset unchanged.
    expect(SURFACE_GPU_MAP_VEC4).toBe(10);
    const de = buildSurfaceDE(foldSystemTransforms());
    const out = packSurfaceGpuMaps(de);
    const stride = SURFACE_GPU_MAP_VEC4 * 4;
    expect(out).toBeInstanceOf(Float32Array);
    expect(out.length).toBe(de.maps.length * stride);

    de.maps.forEach((m, j) => {
      const base = j * stride;
      // r0 = invM row0 xyz, invT.x; r1 = invM row1 xyz, invT.y;
      // r2 = invM row2 xyz, invT.z.
      expect(out[base + 0]).toBe(Math.fround(m.invM[0]));
      expect(out[base + 1]).toBe(Math.fround(m.invM[1]));
      expect(out[base + 2]).toBe(Math.fround(m.invM[2]));
      expect(out[base + 3]).toBe(Math.fround(m.invT[0]));
      expect(out[base + 4]).toBe(Math.fround(m.invM[3]));
      expect(out[base + 5]).toBe(Math.fround(m.invM[4]));
      expect(out[base + 6]).toBe(Math.fround(m.invM[5]));
      expect(out[base + 7]).toBe(Math.fround(m.invT[1]));
      expect(out[base + 8]).toBe(Math.fround(m.invM[6]));
      expect(out[base + 9]).toBe(Math.fround(m.invM[7]));
      expect(out[base + 10]).toBe(Math.fround(m.invM[8]));
      expect(out[base + 11]).toBe(Math.fround(m.invT[2]));
      // p0 = sigmaMin, foldInvW, foldSigma, foldKind.
      expect(out[base + 12]).toBe(Math.fround(m.sigmaMin));
      expect(out[base + 13]).toBe(Math.fround(m.foldInvW));
      expect(out[base + 14]).toBe(Math.fround(m.foldSigma));
      expect(out[base + 15]).toBe(m.foldKind);
      // bnb = bnbDir xyz, invTNorm.
      expect(out[base + 16]).toBe(Math.fround(m.bnbDir[0]));
      expect(out[base + 17]).toBe(Math.fround(m.bnbDir[1]));
      expect(out[base + 18]).toBe(Math.fround(m.bnbDir[2]));
      expect(out[base + 19]).toBe(Math.fround(m.invTNorm));
      // p1 = invMSigmaMin, 0, 0, 0.
      expect(out[base + 20]).toBe(Math.fround(m.invMSigmaMin));
      expect(out[base + 21]).toBe(0);
      expect(out[base + 22]).toBe(0);
      expect(out[base + 23]).toBe(0);
    });
  });

  it("returns one stride worth of zeros when the DE has no active maps", () => {
    const zeroMapDe: SurfaceDE = {
      ...buildSurfaceDE(foldSystemTransforms()),
      maps: [],
    };
    const out = packSurfaceGpuMaps(zeroMapDe);
    const stride = SURFACE_GPU_MAP_VEC4 * 4;
    expect(out.length).toBe(stride);
    expect(Array.from(out)).toEqual(new Array(stride).fill(0));
  });

  it("packs a live 3D post inverse row-major with translation in each row's w lane", () => {
    const de = buildSurfaceDE([
      {
        id: 0,
        position: [0.1, -0.2, 0.3],
        rotation: [0.2, -0.1, 0.3],
        scale: [0.25, 0.25, 0.25],
        post: POST_WIRE_AFFINE,
      },
    ]);
    const out = packSurfaceGpuMaps(de);
    expect(SURFACE_GPU_MAP_VEC4 * 4).toBe(40);
    expect(out.length).toBe(SURFACE_GPU_MAP_VEC4 * 4);
    expect(normalizeSignedZero(out.slice(28, 40))).toEqual(POST_WIRE_INVERSE_3);
    expect(Array.from(out.slice(28, 40))).not.toEqual(POST_WIRE_FORWARD_3);
  });

  it("packs the lifted 4D post inverse at the appended GpuMap4 tail", () => {
    const de = buildSurfaceDE4([
      {
        id: 0,
        position: [0.1, -0.2, 0.3],
        rotation: [0.2, -0.1, 0.3],
        scale: [0.25, 0.25, 0.25],
        w: { position: 0.1, scale: 0.25, rotation: { xw: 0.2 } },
        post: POST_WIRE_AFFINE,
      },
    ]);
    const out = packSurfaceGpuMaps4(de);
    expect(SURFACE_GPU_MAP4_VEC4 * 4).toBe(56);
    expect(out.length).toBe(SURFACE_GPU_MAP4_VEC4 * 4);
    expect(normalizeSignedZero(out.slice(36, 56))).toEqual(POST_WIRE_INVERSE_4);
    expect(Array.from(out.slice(36, 56))).not.toEqual(POST_WIRE_FORWARD_4);
  });

  it("packs a fold map's post sigma into fold.w in both dimensions", () => {
    const transform: Transform = {
      id: 0,
      position: [0.1, -0.2, 0.3],
      rotation: [0.2, -0.1, 0.3],
      scale: [0.25, 0.25, 0.25],
      variations: [{ type: "boxfold", weight: 1 }],
      post: POST_WIRE_SCALED,
    };
    const de3 = buildSurfaceDE([transform]);
    const de4 = buildSurfaceDE4([transform]);
    expect(de3.maps[0].postSigmaMin).toBeCloseTo(0.5, 12);
    expect(de4.maps[0].postSigmaMin).toBeCloseTo(0.5, 12);
    expect(packSurfaceGpuMaps(de3)[27]).toBe(0.5);
    expect(packSurfaceGpuMaps4(de4)[35]).toBe(0.5);
  });
});

describe("the fold's authored lengths on the wire", () => {
  it("carries each 3D map's OWN authored lengths in the fold lane, not the classic set", () => {
    // Two folds with different apparatus, every length exactly
    // representable in f32 and no two equal — a lane swap shows up as the
    // wrong number rather than a coincidental match. Both stay inside the
    // contraction gate: |w|·(fR²/mR²)·sigma_max is 0.8 and 0.72.
    const de = buildSurfaceDE([
      {
        id: 0,
        position: [0.4, 0.1, 0],
        rotation: [0.3, 0.2, 0],
        scale: [0.45, 0.45, 0.45],
        variations: [
          {
            type: "mandelbox",
            weight: 1,
            minRadius: 0.375,
            fixedRadius: 0.5,
            boxLimit: 0.75,
          },
        ],
      },
      {
        id: 1,
        position: [-0.35, -0.2, 0.3],
        rotation: [0, 0.5, 0.1],
        scale: [0.2, 0.2, 0.2],
        variations: [
          {
            type: "spherefold",
            weight: 0.9,
            minRadius: 0.25,
            fixedRadius: 0.5,
            boxLimit: 2,
          },
        ],
      },
    ]);
    const stride = SURFACE_GPU_MAP_VEC4 * 4;
    const out = packSurfaceGpuMaps(de);
    expect(Array.from(out.slice(24, 28))).toEqual([0.375, 0.5, 0.75, 1]);
    expect(Array.from(out.slice(stride + 24, stride + 28))).toEqual([
      0.25, 0.5, 2, 1,
    ]);
  });

  it("carries the classic (0.5, 1, 1) for a fold that authored none of them — the wire's own 'absent means classic'", () => {
    const de = buildSurfaceDE(foldSystemTransforms());
    const stride = SURFACE_GPU_MAP_VEC4 * 4;
    const out = packSurfaceGpuMaps(de);
    de.maps.forEach((_, j) => {
      expect(Array.from(out.slice(j * stride + 24, j * stride + 28))).toEqual([
        0.5, 1, 1, 1,
      ]);
    });
  });

  it("carries the same three lengths one dimension up, so a 3D system and its 4D lift cannot disagree", () => {
    const transforms: Transform[] = [
      {
        id: 0,
        position: [0.4, 0.1, 0],
        rotation: [0.3, 0.2, 0],
        scale: [0.45, 0.45, 0.45],
        variations: [
          {
            type: "boxfold",
            weight: 1.25,
            minRadius: 0.375,
            fixedRadius: 0.5,
            boxLimit: 0.75,
          },
        ],
      },
    ];
    const out3 = packSurfaceGpuMaps(buildSurfaceDE(transforms));
    const out4 = packSurfaceGpuMaps4(buildSurfaceDE4(transforms));
    expect(Array.from(out3.slice(24, 28))).toEqual([0.375, 0.5, 0.75, 1]);
    expect(Array.from(out4.slice(32, 36))).toEqual([0.375, 0.5, 0.75, 1]);
  });

  it("carries each escape LINK's lengths SQUARED, which is the form its forward orbit reads", () => {
    // A chain whose two links hold DIFFERENT apparatus — the head
    // parameterized, the tail leaving the sphere pair absent — so the
    // per-link wire and the absent-means-classic rule are pinned together.
    const de = buildEscapeDE([
      {
        id: 0,
        position: [0.4, 0.3, 0.2],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        variations: [
          {
            type: "mandelbox",
            weight: 2,
            minRadius: 0.375,
            fixedRadius: 0.5,
            boxLimit: 0.75,
          },
        ],
      },
      {
        id: 1,
        position: [-0.1, 0.2, 0],
        rotation: [0.2, 0, 0.1],
        scale: [1, 1, 1],
        variations: [{ type: "boxfold", weight: 1.5, boxLimit: 3 }],
      },
    ]);
    const stride = SURFACE_GPU_MAP_VEC4 * 4;
    const maps = packEscapeGpuMaps(de);
    expect(Array.from(maps.slice(24, 28))).toEqual([0.140625, 0.25, 0.75, 0]);
    expect(Array.from(maps.slice(stride + 24, stride + 28))).toEqual([
      0.25, 1, 3, 0,
    ]);
  });

  it("packs the fold LENS's own lengths into the params block, and zeros the slot when there is no lens", () => {
    const lensed = buildSurfaceDE(foldSystemTransforms(), {
      id: 98,
      position: [0.12, -0.05, 0.08],
      rotation: [0.3, 0.1, -0.2],
      scale: [0.9, 0.9, 0.9],
      variations: [
        {
          type: "spherefold",
          weight: 0.9,
          minRadius: 0.375,
          fixedRadius: 1.5,
          boxLimit: 0.75,
        },
      ],
    });
    const view = new DataView(packSurfaceGpuParams(lensed, { itemCount: 1 }));
    expect(view.getFloat32(272, true)).toBe(0.375);
    expect(view.getFloat32(276, true)).toBe(1.5);
    expect(view.getFloat32(280, true)).toBe(0.75);
    expect(view.getFloat32(284, true)).toBe(1);

    const plain = buildSurfaceDE(foldSystemTransforms());
    expect(plain.foldFinal).toBeNull();
    const plainView = new DataView(
      packSurfaceGpuParams(plain, { itemCount: 1 }),
    );
    expect(plainView.getFloat32(272, true)).toBe(0);
    expect(plainView.getFloat32(276, true)).toBe(0);
    expect(plainView.getFloat32(280, true)).toBe(0);
  });

  it("packs the 4D fold lens's lengths past the lens4 block", () => {
    const de = buildSurfaceDE4(fourDFoldSystemTransforms(), {
      id: 98,
      position: [0.12, -0.05, 0.08],
      rotation: [0.3, 0.1, -0.2],
      scale: [0.9, 0.9, 0.9],
      variations: [
        {
          type: "spherefold",
          weight: 0.9,
          minRadius: 0.375,
          fixedRadius: 1.5,
          boxLimit: 0.75,
        },
      ],
    });
    expect(de.foldFinal).not.toBeNull();
    const view = new DataView(
      packSurface4GpuParams(de, view4(), { itemCount: 1 }),
    );
    expect(view.getFloat32(560, true)).toBe(0.375);
    expect(view.getFloat32(564, true)).toBe(1.5);
    expect(view.getFloat32(568, true)).toBe(0.75);
    expect(view.getFloat32(572, true)).toBe(1);
  });

  it("derives the branch algebra from the wire in every kernel that enumerates fold branches, and in no other", () => {
    for (const opts of [
      kernelOpts({ core: "fold" }),
      kernelOpts({ core: "fold4" }),
      kernelOpts({ core: "affine", lens: true }),
      kernelOpts({ core: "affine4", lens: true }),
    ]) {
      expect(surfaceDeKernelWgsl(opts)).toContain("fn foldRadiiOf(");
    }
    for (const opts of [
      kernelOpts({ core: "affine" }),
      kernelOpts({ core: "affine4" }),
      kernelOpts({ core: "escape" }),
      kernelOpts({ core: "bulb" }),
    ]) {
      expect(surfaceDeKernelWgsl(opts)).not.toContain("foldRadiiOf");
    }
  });

  it("leaves no classic fold length baked into a fold body — the CPU/GPU divergence this closed", () => {
    for (const core of ["fold", "fold4"] as const) {
      const src = surfaceDeKernelWgsl(kernelOpts({ core }));
      expect(src).not.toContain("= 2.0 - u;");
      expect(src).not.toContain("= -2.0 - u;");
      expect(src).not.toContain("v = 0.25 * u;");
      expect(src).not.toContain("sfSigma = 4.0;");
      expect(src).not.toContain("max(ru - 2.0, 0.0)");
      expect(src).not.toContain("max(1.0 - ru, 0.0)");
    }
    // The forward orbit reads its links' lengths straight off the wire
    // instead, so the escape core's own two constants are gone as well.
    const escape = surfaceDeKernelWgsl(kernelOpts({ core: "escape" }));
    expect(escape).not.toContain("clamp(dot(y, y), 0.25, 1.0)");
    expect(escape).not.toContain("clamp(y, vec3f(-1.0), vec3f(1.0))");
  });
});

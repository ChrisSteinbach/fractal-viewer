import type { Transform } from "../shape/types";
import { buildSurfaceDE4 } from "./surface-de-build-4d";
import {
  fourDSystemTransforms,
  view4,
  fourDBoxfoldFinalTransform,
  normalizeSignedZero,
  fourDSpherefoldSystemTransforms,
  fourDFoldSystemTransforms,
} from "./surface-de-gpu.fixture";
import { packSurface4GpuParams } from "./surface-de-gpu-pack4";
import {
  SURFACE_GPU_PARAMS4_BYTES,
  SURFACE_GPU_HIT_FLOOR,
  SURFACE_GPU_PARAMS4_LENS_BYTES,
  SURFACE_GPU_LENS4_POST_BYTES,
  SURFACE_GPU_MAP4_VEC4,
} from "./surface-de-gpu-layout";
import type { SurfaceGpuPose } from "./surface-de-gpu-options";
import { SURFACE_FOLD_BOXFOLD } from "../bounds/surface-de-state";
import type { SurfaceDE4 } from "../bounds/surface-de-state-4d";
import { radiusBandInvRange } from "./surface-de-4d";
import { packSurfaceGpuMaps4 } from "./surface-de-gpu-maps";

const POST_WIRE_SCALED_INVERSE_4 = [
  2, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0.5, 0, 0, 0, 0, 1, -0.5, 0.5, -0.375, 0,
];

/** Plain affine 4D final transform (no variations, w block included) —
 * gives SurfaceDE4.final a real, non-identity lens to round-trip the
 * packer's final4M/final4T/final4SigmaMin offsets against, the 4D
 * counterpart of affineFinalTransform() above. */
function fourDFinalTransform(): Transform {
  return {
    id: 99,
    position: [0.2, -0.1, 0.15],
    rotation: [0.3, -0.2, 0.1],
    scale: [0.7, 0.7, 0.7],
    w: { position: -0.2, rotation: { yw: 0.2 } },
  };
}

describe("packSurface4GpuParams", () => {
  it("packs focusDepth at offset 92 without growing the base 4D ABI", () => {
    const de = buildSurfaceDE4(fourDSystemTransforms());
    const view = new DataView(
      packSurface4GpuParams(de, view4(), {
        itemCount: 1,
        focusDepth: 6.75,
      }),
    );
    expect(view.getFloat32(92, true)).toBe(Math.fround(6.75));
    expect(view.byteLength).toBe(SURFACE_GPU_PARAMS4_BYTES);
  });

  it("returns an ArrayBuffer of exactly SURFACE_GPU_PARAMS4_BYTES — the frozen 0..207 block plus the 4D variant tail (464 bytes, per the module doc)", () => {
    expect(SURFACE_GPU_PARAMS4_BYTES).toBe(464);
    const de = buildSurfaceDE4(fourDSystemTransforms());
    const buf = packSurface4GpuParams(de, view4(), { itemCount: 5 });
    expect(buf).toBeInstanceOf(ArrayBuffer);
    expect(buf.byteLength).toBe(SURFACE_GPU_PARAMS4_BYTES);
  });

  it("packs the origin as boundCenter, and boundingRadius/escapeRadius/stepScale/mapCount/maxDepth straight from the built DE", () => {
    const de = buildSurfaceDE4(fourDSystemTransforms());
    const view = new DataView(
      packSurface4GpuParams(de, view4(), { itemCount: 1 }),
    );
    // boundCenter packs the origin — the 4D oracle is origin-anchored by
    // construction (surface-de-4d.ts carries no boundCenter field of its
    // own to round-trip here, unlike 3D's SurfaceDE).
    expect(view.getFloat32(0, true)).toBe(0);
    expect(view.getFloat32(4, true)).toBe(0);
    expect(view.getFloat32(8, true)).toBe(0);
    expect(view.getFloat32(12, true)).toBe(Math.fround(de.boundingRadius));
    expect(view.getFloat32(16, true)).toBe(Math.fround(de.escapeRadius));
    expect(view.getFloat32(20, true)).toBe(Math.fround(de.stepScale));
    expect(view.getUint32(48, true)).toBe(de.maps.length);
    expect(view.getUint32(52, true)).toBe(de.maxDepth);
  });

  it("packs slowestSigma/stepCos/stepSin/symPlane as the benign never-read constants 1/1/0/1 — this core has no footprint cap or (cos, sin) sector step", () => {
    const de = buildSurfaceDE4(fourDSystemTransforms());
    const view = new DataView(
      packSurface4GpuParams(de, view4(), { itemCount: 1 }),
    );
    expect(view.getFloat32(28, true)).toBe(1); // slowestSigma
    expect(view.getFloat32(32, true)).toBe(1); // stepCos
    expect(view.getFloat32(36, true)).toBe(0); // stepSin
    expect(view.getUint32(44, true)).toBe(1); // symPlane
  });

  it("packs symOrder at offset 40 from de.symmetry.order", () => {
    const de = buildSurfaceDE4(fourDSystemTransforms(), null, {
      order: 3,
      plane: "xz",
      twist: 1,
    });
    expect(de.symmetry.order).toBe(3);
    const view = new DataView(
      packSurface4GpuParams(de, view4(), { itemCount: 1 }),
    );
    expect(view.getUint32(40, true)).toBe(3);
  });

  it("packs maxDepth at offset 52 as de.maxDepth by default, overridden by run.maxDepth (the preview clamp door)", () => {
    const de = buildSurfaceDE4(fourDSystemTransforms());
    const def = new DataView(
      packSurface4GpuParams(de, view4(), { itemCount: 1 }),
    );
    expect(def.getUint32(52, true)).toBe(de.maxDepth);

    const clamped = new DataView(
      packSurface4GpuParams(de, view4(), {
        itemCount: 1,
        maxDepth: de.maxDepth + 5,
      }),
    );
    expect(clamped.getUint32(52, true)).toBe(de.maxDepth + 5);
  });

  it("round-trips the run params' itemCount/stepsThisPass/cutoff/marchSteps at their documented offsets, leaving footprint (68) at its unwritten 0", () => {
    const de = buildSurfaceDE4(fourDSystemTransforms());
    const view = new DataView(
      packSurface4GpuParams(de, view4(), {
        itemCount: 321,
        stepsThisPass: 9,
        cutoff: 0.04,
        marchSteps: 96,
      }),
    );
    expect(view.getUint32(56, true)).toBe(321);
    expect(view.getUint32(60, true)).toBe(9);
    expect(view.getFloat32(64, true)).toBe(Math.fround(0.04));
    expect(view.getUint32(72, true)).toBe(96);
    expect(view.getFloat32(68, true)).toBe(0);
  });

  // The 4D cores share the frozen block's offset-204 fogDensity
  // slot (former pad1) — packSurface4GpuParams never wrote it before
  // this, leaving it at the ArrayBuffer's zero default.
  it("defaults offset 204 (fogDensity, former pad1) to 1 when run.fogDensity is omitted", () => {
    const de = buildSurfaceDE4(fourDSystemTransforms());
    const view = new DataView(
      packSurface4GpuParams(de, view4(), { itemCount: 1 }),
    );
    expect(view.getFloat32(204, true)).toBe(1);
  });

  it("round-trips a non-default run.fogDensity at offset 204", () => {
    const de = buildSurfaceDE4(fourDSystemTransforms());
    const view = new DataView(
      packSurface4GpuParams(de, view4(), { itemCount: 1, fogDensity: 0.35 }),
    );
    expect(view.getFloat32(204, true)).toBe(Math.fround(0.35));
  });

  it("packs hitFloorEps at offset 80 as fround(boundingRadius * SURFACE_GPU_HIT_FLOOR) by default, and fround(boundingRadius * run.hitFloor) when given", () => {
    const de = buildSurfaceDE4(fourDSystemTransforms());
    const def = new DataView(
      packSurface4GpuParams(de, view4(), { itemCount: 1 }),
    );
    expect(def.getFloat32(80, true)).toBe(
      Math.fround(de.boundingRadius * SURFACE_GPU_HIT_FLOOR),
    );
    const overridden = new DataView(
      packSurface4GpuParams(de, view4(), { itemCount: 1, hitFloor: 0.02 }),
    );
    expect(overridden.getFloat32(80, true)).toBe(
      Math.fround(de.boundingRadius * 0.02),
    );
  });

  it("packs the 3D-frozen finalM rows as identity, finalT as zero and finalSigmaMin as 1 — the 4D lens rides the variant tail alone", () => {
    const de = buildSurfaceDE4(fourDSystemTransforms());
    const view = new DataView(
      packSurface4GpuParams(de, view4(), { itemCount: 1 }),
    );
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
  });

  it("packs pose ro/right/up/fwd/tanHalf/aspect/pixelEps/raster at their documented offsets, and the documented defaults when no pose is given", () => {
    const de = buildSurfaceDE4(fourDSystemTransforms());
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
    const view = new DataView(
      packSurface4GpuParams(de, view4(), { itemCount: 1, pose }),
    );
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

    const noPose = new DataView(
      packSurface4GpuParams(de, view4(), { itemCount: 1 }),
    );
    expect(noPose.getFloat32(76, true)).toBe(0);
    expect(noPose.getUint32(84, true)).toBe(0);
    expect(noPose.getUint32(88, true)).toBe(0);
    expect(noPose.getFloat32(144, true)).toBe(0);
    expect(noPose.getFloat32(148, true)).toBe(0);
    expect(noPose.getFloat32(152, true)).toBe(0);
    expect(noPose.getFloat32(160, true)).toBe(1);
    expect(noPose.getFloat32(164, true)).toBe(0);
    expect(noPose.getFloat32(168, true)).toBe(0);
    expect(noPose.getFloat32(172, true)).toBe(0);
    expect(noPose.getFloat32(176, true)).toBe(0);
    expect(noPose.getFloat32(180, true)).toBe(1);
    expect(noPose.getFloat32(184, true)).toBe(0);
    expect(noPose.getFloat32(188, true)).toBe(1);
    expect(noPose.getFloat32(192, true)).toBe(0);
    expect(noPose.getFloat32(196, true)).toBe(0);
    expect(noPose.getFloat32(200, true)).toBe(1);
  });

  it("packs visibleRadius at offset 24 as the slice-adjusted sliceVisR: sqrt(visR² − minW²) with minW = max(|w0| − sliceHalfW, 0), clamped to 0", () => {
    const de = buildSurfaceDE4(fourDSystemTransforms());
    const visR = de.visibleBoundingRadius;
    const cases: [number, number][] = [
      [0, 0], // zero-thickness point query at w0 0: minW 0, full visR.
      [visR * 0.5, 0], // w0 partway out, zero thickness.
      [visR * 0.3, visR * 0.5], // sliceHalfW re-covers a w0 outside it.
      [visR * 1.5, 0], // w0 beyond the visible ball entirely: 0.
    ];
    for (const [w0, sliceHalfW] of cases) {
      const minW = Math.max(Math.abs(w0) - sliceHalfW, 0);
      const expected = Math.fround(
        Math.sqrt(Math.max(visR * visR - minW * minW, 0)),
      );
      const view = new DataView(
        packSurface4GpuParams(de, view4({ w0, sliceHalfW }), {
          itemCount: 1,
        }),
      );
      expect(view.getFloat32(24, true)).toBe(expected);
    }
  });

  it("packs the rotorInv tail as the TRANSPOSE of the input rotor: row i holds column i of the packed 4x4", () => {
    const de = buildSurfaceDE4(fourDSystemTransforms());
    // Sixteen distinct values so a row/column mixup cannot hide behind a
    // repeated entry.
    const rotor = Array.from({ length: 16 }, (_, i) => i + 1);
    const view = new DataView(
      packSurface4GpuParams(de, view4({ rotor }), { itemCount: 1 }),
    );
    for (let i = 0; i < 4; i++) {
      const at = 208 + i * 16;
      expect(view.getFloat32(at, true)).toBe(rotor[i]);
      expect(view.getFloat32(at + 4, true)).toBe(rotor[4 + i]);
      expect(view.getFloat32(at + 8, true)).toBe(rotor[8 + i]);
      expect(view.getFloat32(at + 12, true)).toBe(rotor[12 + i]);
    }
  });

  it("packs stepBack4 sequentially from de.symmetry.stepBack under a real kaleidoscope (order 3, plane xz, twist 1)", () => {
    const de = buildSurfaceDE4(fourDSystemTransforms(), null, {
      order: 3,
      plane: "xz",
      twist: 1,
    });
    // A twisted kaleidoscope's backward step has no repeated axis block
    // (order 1's stepBack is ~identity), so a transposed or reordered
    // write cannot hide behind a symmetric matrix here.
    expect(de.symmetry.order).toBe(3);
    const view = new DataView(
      packSurface4GpuParams(de, view4(), { itemCount: 1 }),
    );
    for (let i = 0; i < 16; i++) {
      expect(view.getFloat32(272 + i * 4, true)).toBe(
        Math.fround(de.symmetry.stepBack[i]),
      );
    }
  });

  it("packs final4M as the identity, final4T as zero and final4SigmaMin as 1 when the DE has no final transform", () => {
    const de = buildSurfaceDE4(fourDSystemTransforms());
    expect(de.final).toBeNull();
    const view = new DataView(
      packSurface4GpuParams(de, view4(), { itemCount: 1 }),
    );
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        expect(view.getFloat32(336 + (r * 4 + c) * 4, true)).toBe(
          r === c ? 1 : 0,
        );
      }
    }
    expect(view.getFloat32(400, true)).toBe(0);
    expect(view.getFloat32(404, true)).toBe(0);
    expect(view.getFloat32(408, true)).toBe(0);
    expect(view.getFloat32(412, true)).toBe(0);
    expect(view.getFloat32(424, true)).toBe(1); // final4SigmaMin
  });

  it("round-trips a real final transform's invM rows / invT / sigmaMin at the documented 336..431 offsets", () => {
    const de = buildSurfaceDE4(fourDSystemTransforms(), fourDFinalTransform());
    if (!de.final) throw new Error("expected a 4D final lens");
    const f = de.final;
    const view = new DataView(
      packSurface4GpuParams(de, view4(), { itemCount: 1 }),
    );
    for (let i = 0; i < 16; i++) {
      expect(view.getFloat32(336 + i * 4, true)).toBe(Math.fround(f.invM[i]));
    }
    expect(view.getFloat32(400, true)).toBe(Math.fround(f.invT[0]));
    expect(view.getFloat32(404, true)).toBe(Math.fround(f.invT[1]));
    expect(view.getFloat32(408, true)).toBe(Math.fround(f.invT[2]));
    expect(view.getFloat32(412, true)).toBe(Math.fround(f.invT[3]));
    expect(view.getFloat32(424, true)).toBe(Math.fround(f.sigmaMin));
  });

  it("packs w0 and sliceHalfW verbatim at offsets 416 and 420", () => {
    const de = buildSurfaceDE4(fourDSystemTransforms());
    const view = new DataView(
      packSurface4GpuParams(de, view4({ w0: 0.37, sliceHalfW: 0.08 }), {
        itemCount: 1,
      }),
    );
    expect(view.getFloat32(416, true)).toBe(Math.fround(0.37));
    expect(view.getFloat32(420, true)).toBe(Math.fround(0.08));
  });

  it("packs the FULL 4D visible radius at offset 428 (visRadius4) even while the frozen visibleRadius slot carries the slice-adjusted gate", () => {
    const de = buildSurfaceDE4(fourDSystemTransforms());
    const view = new DataView(
      packSurface4GpuParams(de, view4({ w0: 0.3 * de.boundingRadius }), {
        itemCount: 1,
      }),
    );
    // The two radii deliberately diverge whenever |w0| > 0: 24 holds the
    // slice's shadow (the march gate), 428 the slice-INVARIANT color
    // normalizer.
    expect(view.getFloat32(428, true)).toBe(
      Math.fround(de.visibleBoundingRadius),
    );
    expect(view.getFloat32(24, true)).toBeLessThan(de.visibleBoundingRadius);
  });

  it("throws when a footprint is requested — the 4D oracle takes no cone-footprint depth cap", () => {
    const de = buildSurfaceDE4(fourDSystemTransforms());
    expect(() =>
      packSurface4GpuParams(de, view4(), { itemCount: 1, footprint: 0.1 }),
    ).toThrow(/footprint/);
    expect(() =>
      packSurface4GpuParams(de, view4(), { itemCount: 1, footprint: 0 }),
    ).not.toThrow();
  });
});

describe("packSurface4GpuParams fold-final lens block", () => {
  it("keeps the 464-byte buffer without a foldFinal and grows to SURFACE_GPU_PARAMS4_LENS_BYTES with one", () => {
    expect(SURFACE_GPU_PARAMS4_LENS_BYTES).toBe(576);
    const plain = buildSurfaceDE4(fourDSystemTransforms());
    expect(plain.foldFinal).toBeNull();
    expect(
      packSurface4GpuParams(plain, view4(), { itemCount: 1 }).byteLength,
    ).toBe(SURFACE_GPU_PARAMS4_BYTES);

    const lensed = buildSurfaceDE4(
      fourDSystemTransforms(),
      fourDBoxfoldFinalTransform(),
    );
    expect(lensed.foldFinal).not.toBeNull();
    expect(
      packSurface4GpuParams(lensed, view4(), { itemCount: 1 }).byteLength,
    ).toBe(SURFACE_GPU_PARAMS4_LENS_BYTES);
  });

  it("leaves the frozen 0..463 block byte-identical to the no-lens packing of the same base system", () => {
    // The lens block is APPENDED: a 4D kernel without the lens declares a
    // struct that ends at 464 and never reads past it, so nothing before
    // that offset may move.
    const base = fourDSystemTransforms();
    const plain = packSurface4GpuParams(buildSurfaceDE4(base), view4(), {
      itemCount: 7,
    });
    const lensed = packSurface4GpuParams(
      buildSurfaceDE4(base, fourDBoxfoldFinalTransform()),
      view4(),
      { itemCount: 7 },
    );
    const a = new DataView(plain);
    const b = new DataView(lensed);
    for (let off = 0; off < SURFACE_GPU_PARAMS4_BYTES; off += 4) {
      // Only the two radii and the radius-ramp band (432..455)
      // legitimately differ (a fold final changes the VISIBLE set), so
      // compare the layout everywhere else.
      if (off === 24 || off === 428 || (off >= 432 && off < 456)) continue;
      expect(b.getUint32(off, true)).toBe(a.getUint32(off, true));
    }
  });

  it("round-trips the built lens's invM rows / invT / lens4Params at the documented 464..559 offsets", () => {
    const de = buildSurfaceDE4(
      fourDSystemTransforms(),
      fourDBoxfoldFinalTransform(),
    );
    const lens = de.foldFinal;
    if (!lens) throw new Error("expected a 4D foldFinal lens");
    const view = new DataView(
      packSurface4GpuParams(de, view4(), { itemCount: 1 }),
    );
    // Row-major bytes of the matrix the body applies (dot(rowN, v)) —
    // the file's standing 4D convention, same as final4M/stepBack4.
    for (let i = 0; i < 16; i++) {
      expect(view.getFloat32(464 + i * 4, true)).toBe(
        Math.fround(lens.invM[i]),
      );
    }
    expect(view.getFloat32(528, true)).toBe(Math.fround(lens.invT[0]));
    expect(view.getFloat32(532, true)).toBe(Math.fround(lens.invT[1]));
    expect(view.getFloat32(536, true)).toBe(Math.fround(lens.invT[2]));
    expect(view.getFloat32(540, true)).toBe(Math.fround(lens.invT[3]));
    // lens4Params — (foldKind, invW, absW, sigmaMin), the GLSL
    // uLensParams order the wrapper reads.
    expect(view.getFloat32(544, true)).toBe(SURFACE_FOLD_BOXFOLD);
    expect(view.getFloat32(548, true)).toBe(Math.fround(lens.invW));
    expect(view.getFloat32(552, true)).toBe(Math.fround(lens.absW));
    expect(view.getFloat32(556, true)).toBe(Math.fround(lens.sigmaMin));
    // A real lens, not a degenerate one: weight 0.55 gives invW ~1.82.
    expect(lens.absW).toBeCloseTo(0.55, 12);
  });

  it("appends a live 4D foldFinal post inverse after the frozen 576-byte lens prefix", () => {
    const de = buildSurfaceDE4(
      fourDSystemTransforms(),
      fourDBoxfoldFinalTransform(true),
    );
    const lens = de.foldFinal;
    if (!lens?.postInvM || !lens.postInvT) {
      throw new Error("expected a post-bearing 4D foldFinal lens");
    }
    const packed = packSurface4GpuParams(de, view4(), { itemCount: 1 });
    expect(packed.byteLength).toBe(
      SURFACE_GPU_PARAMS4_LENS_BYTES + SURFACE_GPU_LENS4_POST_BYTES,
    );
    expect(normalizeSignedZero(new Float32Array(packed, 576, 20))).toEqual(
      POST_WIRE_SCALED_INVERSE_4,
    );
    expect(new DataView(packed).getFloat32(572, true)).toBe(
      Math.fround(lens.postSigmaMin),
    );
    expect(lens.postSigmaMin).toBeCloseTo(0.5, 12);
  });

  it("normalizes undefined 4D foldFinal post fields before pair validation", () => {
    const de = buildSurfaceDE4(
      fourDSystemTransforms(),
      fourDBoxfoldFinalTransform(true),
    );
    if (!de.foldFinal) throw new Error("expected a 4D foldFinal lens");
    const malformed: SurfaceDE4 = {
      ...de,
      foldFinal: {
        ...de.foldFinal,
        postInvT: undefined,
      } as unknown as NonNullable<SurfaceDE4["foldFinal"]>,
    };
    expect(() =>
      packSurface4GpuParams(malformed, view4(), { itemCount: 1 }),
    ).toThrow(/both matrix and translation/);
  });

  it("round-trips SurfaceDE4.radiusBand at 432..455 — center, minD, the shared radiusBandInvRange, zero spares", () => {
    const de = buildSurfaceDE4(fourDSystemTransforms());
    const view = new DataView(
      packSurface4GpuParams(de, view4(), { itemCount: 1 }),
    );
    const band = de.radiusBand;
    expect(view.getFloat32(432, true)).toBe(Math.fround(band.center[0]));
    expect(view.getFloat32(436, true)).toBe(Math.fround(band.center[1]));
    expect(view.getFloat32(440, true)).toBe(Math.fround(band.center[2]));
    expect(view.getFloat32(444, true)).toBe(Math.fround(band.center[3]));
    expect(view.getFloat32(448, true)).toBe(Math.fround(band.minD));
    expect(view.getFloat32(452, true)).toBe(
      Math.fround(radiusBandInvRange(band)),
    );
    expect(view.getFloat32(456, true)).toBe(0);
    expect(view.getFloat32(460, true)).toBe(0);
    // A real band, not a degenerate one: the probe spans a genuine
    // radial range around a finite center.
    expect(band.minD).toBeGreaterThanOrEqual(0);
    expect(band.maxD).toBeGreaterThan(band.minD);
  });

  it("packs the cores' OWN final rows as identity/zero/1 under a foldFinal — the wrapper alone applies the lens", () => {
    const de = buildSurfaceDE4(
      fourDSystemTransforms(),
      fourDBoxfoldFinalTransform(),
    );
    // buildSurfaceDE4 keeps the two exclusive, which is what lets the
    // cores run their no-lens arithmetic verbatim under the wrapper.
    expect(de.final).toBeNull();
    const view = new DataView(
      packSurface4GpuParams(de, view4(), { itemCount: 1 }),
    );
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        expect(view.getFloat32(336 + (r * 4 + c) * 4, true)).toBe(
          r === c ? 1 : 0,
        );
      }
    }
    expect(view.getFloat32(400, true)).toBe(0);
    expect(view.getFloat32(404, true)).toBe(0);
    expect(view.getFloat32(408, true)).toBe(0);
    expect(view.getFloat32(412, true)).toBe(0);
    expect(view.getFloat32(424, true)).toBe(1);
  });

  it("packs a slab query for every slabSupported4 system — spherefold/mandelbox are the cover's, boxfold-only the exact segment's — and refuses only swirl/condensation", () => {
    // A spherefold branch takes a segment to an ARC, so the exact segment
    // certificate is unsound (not merely loose); those systems are
    // answered by the bounded midpoint cover and pack freely (the kernel
    // for them is generated with `slabCover: true`). Only a swirl final
    // lens (its inverse bends the segment with no point cover in this
    // frame) and condensation refuse, exactly as the CPU entries do.
    const spherefold = buildSurfaceDE4(fourDSpherefoldSystemTransforms());
    expect(() =>
      packSurface4GpuParams(spherefold, view4({ sliceHalfW: 0.05 }), {
        itemCount: 1,
      }),
    ).not.toThrow();
    // Zero thickness is the point query, admissible for any system.
    expect(() =>
      packSurface4GpuParams(spherefold, view4({ sliceHalfW: 0 }), {
        itemCount: 1,
      }),
    ).not.toThrow();

    const boxfoldBase = buildSurfaceDE4(fourDFoldSystemTransforms());
    expect(() =>
      packSurface4GpuParams(boxfoldBase, view4({ sliceHalfW: 0.05 }), {
        itemCount: 1,
      }),
    ).not.toThrow();
    const boxfoldLens = buildSurfaceDE4(
      fourDSystemTransforms(),
      fourDBoxfoldFinalTransform(),
    );
    expect(() =>
      packSurface4GpuParams(boxfoldLens, view4({ sliceHalfW: 0.05 }), {
        itemCount: 1,
      }),
    ).not.toThrow();

    const swirlFinal: Transform = {
      id: 99,
      position: [0.02, -0.03, 0.01],
      rotation: [0.1, -0.2, 0.3],
      scale: [0.1, 0.1, 0.1],
      variations: [{ type: "swirl", weight: -2 }],
      w: { position: 0.025, scale: 0.1, rotation: { xw: 0.2 } },
    };
    const swirlLens = buildSurfaceDE4(fourDSystemTransforms(), swirlFinal);
    expect(() =>
      packSurface4GpuParams(swirlLens, view4({ sliceHalfW: 0.05 }), {
        itemCount: 1,
      }),
    ).toThrow(/slabSupported4/);
    expect(() =>
      packSurface4GpuParams(swirlLens, view4({ sliceHalfW: 0 }), {
        itemCount: 1,
      }),
    ).not.toThrow();
  });
});

describe("packSurfaceGpuMaps4", () => {
  it("packs each map's invM rows / invT / p0 fold lanes / bnb / p1 at the documented word offsets, per SURFACE_GPU_MAP4_VEC4 stride", () => {
    // Grown 6 -> 8 by the 4D fold-branch sweep: ONE layout for both 4D cores,
    // exactly as the 3D GpuMap carries fold lanes the affine core never
    // reads. Then 8 -> 9 by the authored-lengths `fold` lane, the 3D one verbatim.
    expect(SURFACE_GPU_MAP4_VEC4).toBe(14);
    const de = buildSurfaceDE4(fourDFoldSystemTransforms());
    const out = packSurfaceGpuMaps4(de);
    const stride = SURFACE_GPU_MAP4_VEC4 * 4;
    expect(out).toBeInstanceOf(Float32Array);
    expect(out.length).toBe(de.maps.length * stride);
    // The fixture is a real FOLD system, so the p0 lanes carry live
    // values rather than the affine defaults pinned below.
    expect(de.maps.some((m) => m.foldKind === SURFACE_FOLD_BOXFOLD)).toBe(true);

    de.maps.forEach((m, j) => {
      const base = j * stride;
      // r0..r3 = invM rows 0..3, row-major, 16 floats sequential.
      for (let i = 0; i < 16; i++) {
        expect(out[base + i]).toBe(Math.fround(m.invM[i]));
      }
      // t = invT.
      expect(out[base + 16]).toBe(Math.fround(m.invT[0]));
      expect(out[base + 17]).toBe(Math.fround(m.invT[1]));
      expect(out[base + 18]).toBe(Math.fround(m.invT[2]));
      expect(out[base + 19]).toBe(Math.fround(m.invT[3]));
      // p0 = sigmaMin, foldInvW, foldSigma, foldKind — the 3D lane order.
      expect(out[base + 20]).toBe(Math.fround(m.sigmaMin));
      expect(out[base + 21]).toBe(Math.fround(m.foldInvW));
      expect(out[base + 22]).toBe(Math.fround(m.foldSigma));
      expect(out[base + 23]).toBe(m.foldKind);
      // bnb = the whole bnbDir (4D fills the lane 3D squeezes invTNorm
      // into).
      expect(out[base + 24]).toBe(Math.fround(m.bnbDir[0]));
      expect(out[base + 25]).toBe(Math.fround(m.bnbDir[1]));
      expect(out[base + 26]).toBe(Math.fround(m.bnbDir[2]));
      expect(out[base + 27]).toBe(Math.fround(m.bnbDir[3]));
      // p1 = invTNorm, invMSigmaMin, 0, 0.
      expect(out[base + 28]).toBe(Math.fround(m.invTNorm));
      expect(out[base + 29]).toBe(Math.fround(m.invMSigmaMin));
      expect(out[base + 30]).toBe(0);
      expect(out[base + 31]).toBe(0);
    });
  });

  it("packs an AFFINE 4D system's fold lanes as the inert defaults the affine4 core never reads: kind 0, invW 1, foldSigma = sigmaMin", () => {
    const de = buildSurfaceDE4(fourDSystemTransforms());
    const out = packSurfaceGpuMaps4(de);
    const stride = SURFACE_GPU_MAP4_VEC4 * 4;
    de.maps.forEach((m, j) => {
      const base = j * stride;
      expect(out[base + 21]).toBe(1);
      expect(out[base + 22]).toBe(Math.fround(m.sigmaMin));
      expect(out[base + 23]).toBe(0);
    });
  });

  it("returns one stride worth of zeros when the DE has no active maps", () => {
    const zeroMapDe: SurfaceDE4 = {
      ...buildSurfaceDE4(fourDSystemTransforms()),
      maps: [],
    };
    const out = packSurfaceGpuMaps4(zeroMapDe);
    const stride = SURFACE_GPU_MAP4_VEC4 * 4;
    expect(out.length).toBe(stride);
    expect(Array.from(out)).toEqual(new Array(stride).fill(0));
  });
});

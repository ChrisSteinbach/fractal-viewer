import {
  SURFACE_GPU_SHADE_BYTES,
  SURFACE_GPU_SHADE_PATTERN_BYTES,
  SURFACE_GPU_SHADE_FLOOR_TAIL_BYTES,
  SURFACE_GPU_SHADE_LIGHTING_BYTES,
} from "./surface-de-gpu-layout";
import {
  packSurfaceGpuShade,
  packSurfaceGpuShadeMaps,
  packSurfaceGpuOpticsMaps,
} from "./surface-de-gpu-shade";
import { shadeParams } from "./surface-de-gpu.fixture";
import {
  resolveFloorPentagrid,
  packFloorPentagridUniforms,
  pentagridDerived,
} from "../look/pentagrid-floor";
import { DEFAULT_SURFACE_LIGHTING } from "../look/surface-lighting";
import {
  type ResolvedSurfaceFinish,
  CLASSIC_SURFACE_FINISH,
} from "../look/surface-finish";
import {
  type ResolvedSurfaceMaterial,
  CLASSIC_SURFACE_MATERIAL,
  resolveSurfaceMaterial,
  encodeSurfacePatternConfig,
} from "./surface-material-wire";

describe("packSurfaceGpuShade", () => {
  it("returns an ArrayBuffer of exactly SURFACE_GPU_SHADE_BYTES (224 bytes, per the module doc)", () => {
    // 144 through the fog tint pair; 160 since pixelJitter
    // at 144 (a WGSL uniform struct rounds to its largest member's 16-byte
    // alignment, so the trailing vec2f costs a full stride); 176 since
    // the bgOffset/bgExtent vec2f pair at 160/168; 208 since
    // the bgCenter/bgScale vec2f pair at 176/184 plus bgShape u32 at
    // 192, rounded up to the next 16-byte multiple; and 224 since
    // balloonTint's vec3f at 208 plus balloonTintStrength f32 at
    // 220 — bgShape's 196..207 tail is 12 bytes a vec3f cannot use
    // (AlignOf 16, 196 % 16 != 0), so the pair lands at the next
    // 16-aligned offset and closes the struct with no pad at all.
    expect(SURFACE_GPU_SHADE_BYTES).toBe(224);
    const buf = packSurfaceGpuShade(shadeParams());
    expect(buf).toBeInstanceOf(ArrayBuffer);
    expect(buf.byteLength).toBe(SURFACE_GPU_SHADE_BYTES);
  });

  it("defaults pixelJitter to the pixel centre, so an unset jitter is the pre-supersampling kernel input", () => {
    const view = new DataView(packSurfaceGpuShade(shadeParams()));
    expect(view.getFloat32(144, true)).toBe(0.5);
    expect(view.getFloat32(148, true)).toBe(0.5);
  });

  it("round-trips an explicit pixelJitter at offset 144", () => {
    const view = new DataView(
      packSurfaceGpuShade(shadeParams({ pixelJitter: [0.25, 0.8125] })),
    );
    expect(view.getFloat32(144, true)).toBe(0.25);
    expect(view.getFloat32(148, true)).toBe(0.8125);
  });

  it("round-trips the invProjView matrix column-major: element k at byte k*4", () => {
    const shade = shadeParams();
    const view = new DataView(packSurfaceGpuShade(shade));
    for (let k = 0; k < 16; k++) {
      expect(view.getFloat32(k * 4, true)).toBe(
        Math.fround(shade.invProjView[k]),
      );
    }
  });

  it("round-trips lightDir/ambient/bgTop/colorSpeed/bgBottom/tracePixelEps/colorSource/shadowSteps/aoTaps at their documented offsets", () => {
    const shade = shadeParams();
    const view = new DataView(packSurfaceGpuShade(shade));
    expect(view.getFloat32(64, true)).toBe(Math.fround(shade.lightDir[0]));
    expect(view.getFloat32(68, true)).toBe(Math.fround(shade.lightDir[1]));
    expect(view.getFloat32(72, true)).toBe(Math.fround(shade.lightDir[2]));
    expect(view.getFloat32(76, true)).toBe(Math.fround(shade.ambient));
    expect(view.getFloat32(80, true)).toBe(Math.fround(shade.bgTop[0]));
    expect(view.getFloat32(84, true)).toBe(Math.fround(shade.bgTop[1]));
    expect(view.getFloat32(88, true)).toBe(Math.fround(shade.bgTop[2]));
    expect(view.getFloat32(92, true)).toBe(Math.fround(shade.colorSpeed));
    expect(view.getFloat32(96, true)).toBe(Math.fround(shade.bgBottom[0]));
    expect(view.getFloat32(100, true)).toBe(Math.fround(shade.bgBottom[1]));
    expect(view.getFloat32(104, true)).toBe(Math.fround(shade.bgBottom[2]));
    expect(view.getFloat32(108, true)).toBe(Math.fround(shade.tracePixelEps));
    expect(view.getUint32(112, true)).toBe(shade.colorSource);
    expect(view.getUint32(116, true)).toBe(shade.shadowSteps);
    expect(view.getUint32(120, true)).toBe(shade.aoTaps);
  });

  it("sets flags bit0 at offset 124 when dither is true and clears it when false", () => {
    const on = new DataView(packSurfaceGpuShade(shadeParams({ dither: true })));
    expect(on.getUint32(124, true)).toBe(1);
    const off = new DataView(
      packSurfaceGpuShade(shadeParams({ dither: false })),
    );
    expect(off.getUint32(124, true)).toBe(0);
  });

  it("packs the independent balloon-palette gate in flags bit1 without disturbing dither bit0", () => {
    const inherit = new DataView(
      packSurfaceGpuShade(
        shadeParams({ dither: false, balloonPalette: false }),
      ),
    );
    const palette = new DataView(
      packSurfaceGpuShade(shadeParams({ dither: false, balloonPalette: true })),
    );
    const both = new DataView(
      packSurfaceGpuShade(shadeParams({ dither: true, balloonPalette: true })),
    );
    expect(inherit.getUint32(124, true)).toBe(0);
    expect(palette.getUint32(124, true)).toBe(2);
    expect(both.getUint32(124, true)).toBe(3);
    expect(both.getUint32(124, true) & 1).toBe(1);
    expect(both.getUint32(124, true) & 2).toBe(2);
  });

  it("defaults fogTint to [1, 1, 1] at offset 128 and fogTintStrength to 0 at offset 140 when omitted (the fog-tint identity)", () => {
    const view = new DataView(packSurfaceGpuShade(shadeParams()));
    expect(view.getFloat32(128, true)).toBe(1);
    expect(view.getFloat32(132, true)).toBe(1);
    expect(view.getFloat32(136, true)).toBe(1);
    expect(view.getFloat32(140, true)).toBe(0);
  });

  it("round-trips explicit fogTint/fogTintStrength at their documented offsets", () => {
    const shade = shadeParams({
      fogTint: [0.375, 0.625, 0.875],
      fogTintStrength: 0.4,
    });
    const view = new DataView(packSurfaceGpuShade(shade));
    expect(view.getFloat32(128, true)).toBe(0.375);
    expect(view.getFloat32(132, true)).toBe(0.625);
    expect(view.getFloat32(136, true)).toBe(0.875);
    expect(view.getFloat32(140, true)).toBe(Math.fround(0.4));
  });

  it("defaults envStrength to 0 at offset 152 when omitted (the pre-feature identity)", () => {
    const view = new DataView(packSurfaceGpuShade(shadeParams()));
    expect(view.getFloat32(152, true)).toBe(0);
  });

  it("round-trips an explicit envStrength at offset 152", () => {
    const view = new DataView(
      packSurfaceGpuShade(shadeParams({ envStrength: 0.4 })),
    );
    expect(view.getFloat32(152, true)).toBe(Math.fround(0.4));
  });

  it("writes an omitted envStrength byte-identically to the pre-environment-light buffer at every other offset", () => {
    const withField = new Uint8Array(
      packSurfaceGpuShade(shadeParams({ envStrength: 0 })),
    );
    const without = new Uint8Array(packSurfaceGpuShade(shadeParams()));
    expect(withField).toEqual(without);
  });

  it("round-trips bgOffset/bgExtent at offsets 160/168", () => {
    const view = new DataView(
      packSurfaceGpuShade(
        shadeParams({ bgOffset: [7, 1057], bgExtent: [1920, 3169] }),
      ),
    );
    expect(view.getFloat32(160, true)).toBe(7);
    expect(view.getFloat32(164, true)).toBe(1057);
    expect(view.getFloat32(168, true)).toBe(1920);
    expect(view.getFloat32(172, true)).toBe(3169);
  });

  it("round-trips bgCenter/bgScale/bgShape at offsets 176/184/192", () => {
    const view = new DataView(
      packSurfaceGpuShade(
        shadeParams({
          bgCenter: [0.5, 0.4375],
          bgScale: [1.5, 0.75],
          bgShape: 1,
        }),
      ),
    );
    expect(view.getFloat32(176, true)).toBe(0.5);
    expect(view.getFloat32(180, true)).toBe(0.4375);
    expect(view.getFloat32(184, true)).toBe(1.5);
    expect(view.getFloat32(188, true)).toBe(0.75);
    expect(view.getUint32(192, true)).toBe(1);
  });

  it("round-trips balloonTint at offset 208 and balloonTintStrength at 220", () => {
    const view = new DataView(
      packSurfaceGpuShade(
        shadeParams({
          balloonTint: [0.125, 0.5, 0.9375],
          balloonTintStrength: 0.75,
        }),
      ),
    );
    expect(view.getFloat32(208, true)).toBe(0.125);
    expect(view.getFloat32(212, true)).toBe(0.5);
    expect(view.getFloat32(216, true)).toBe(0.9375);
    expect(view.getFloat32(220, true)).toBe(0.75);
  });

  it("zero-fills the whole balloon tint pair when the caller omits it — mix(base, black, 0) is the pre-tint identity", () => {
    const view = new DataView(packSurfaceGpuShade(shadeParams()));
    expect(view.getFloat32(208, true)).toBe(0);
    expect(view.getFloat32(212, true)).toBe(0);
    expect(view.getFloat32(216, true)).toBe(0);
    expect(view.getFloat32(220, true)).toBe(0);
  });

  it("leaves the 196..207 alignment pad untouched, so bgShape's tail is not what the tint's vec3f landed in", () => {
    // The tint could NOT sit at 196 (vec3f AlignOf 16, 196 % 16 != 0),
    // which is the whole reason the struct grew rather than filling a pad
    // the way envStrength did at 152.
    const bytes = new Uint8Array(
      packSurfaceGpuShade(
        shadeParams({
          balloonTint: [1, 1, 1],
          balloonTintStrength: 1,
        }),
      ),
    );
    expect(Array.from(bytes.slice(196, 208))).toEqual(Array(12).fill(0));
  });

  it("packs the pattern calibration quartet at 224, growing the buffer to 240 — absent keeps the 224-byte buffer byte for byte", () => {
    expect(SURFACE_GPU_SHADE_PATTERN_BYTES).toBe(240);
    const calibration: [number, number, number, number] = [
      0.03,
      1 / 0.94,
      0.2,
      1 / 0.6,
    ];
    const buf = packSurfaceGpuShade(
      shadeParams({ patternCalibration: calibration }),
    );
    expect(buf.byteLength).toBe(SURFACE_GPU_SHADE_PATTERN_BYTES);
    const view = new DataView(buf);
    expect(view.getFloat32(224, true)).toBe(Math.fround(calibration[0]));
    expect(view.getFloat32(228, true)).toBe(Math.fround(calibration[1]));
    expect(view.getFloat32(232, true)).toBe(Math.fround(calibration[2]));
    expect(view.getFloat32(236, true)).toBe(Math.fround(calibration[3]));
    // Every pre-calibration byte is the 224-byte buffer's own.
    const without = new Uint8Array(packSurfaceGpuShade(shadeParams()));
    expect(without.byteLength).toBe(SURFACE_GPU_SHADE_BYTES);
    expect(new Uint8Array(buf, 0, SURFACE_GPU_SHADE_BYTES)).toEqual(without);
    // An explicit zero quartet is still a 240-byte buffer (the member's
    // presence is the wire signal, not its values).
    expect(
      packSurfaceGpuShade(shadeParams({ patternCalibration: [0, 0, 0, 0] }))
        .byteLength,
    ).toBe(SURFACE_GPU_SHADE_PATTERN_BYTES);
  });

  it("packs the pentagrid floor tail LAST — past whatever conditional members precede it — absent keeps the buffer byte for byte", () => {
    expect(SURFACE_GPU_SHADE_FLOOR_TAIL_BYTES).toBe(128);
    const block = resolveFloorPentagrid({ colorRule: "pair", grout: 2 });
    const wire = packFloorPentagridUniforms(
      pentagridDerived(block, 1.25, 0.64),
      block,
    );
    // No other member: the tail lands at 224, the struct closes at 352.
    const plain = packSurfaceGpuShade(shadeParams({ floorPentagrid: wire }));
    expect(plain.byteLength).toBe(SURFACE_GPU_SHADE_BYTES + 128);
    const plainView = new DataView(plain);
    for (let k = 0; k < 32; k++) {
      expect(plainView.getFloat32(224 + k * 4, true)).toBe(wire[k]);
    }
    // Pre-tail bytes are the 224-byte buffer's own.
    const without = new Uint8Array(packSurfaceGpuShade(shadeParams()));
    expect(without.byteLength).toBe(SURFACE_GPU_SHADE_BYTES);
    expect(new Uint8Array(plain, 0, SURFACE_GPU_SHADE_BYTES)).toEqual(without);
    // With the calibration quartet live the tail moves past it (the
    // transport word's own conditional order) — no earlier offset moves.
    const withBoth = packSurfaceGpuShade(
      shadeParams({
        patternCalibration: [1, 2, 3, 4],
        floorPentagrid: wire,
      }),
    );
    expect(withBoth.byteLength).toBe(240 + 128);
    const bothView = new DataView(withBoth);
    for (let k = 0; k < 32; k++) {
      expect(bothView.getFloat32(240 + k * 4, true)).toBe(wire[k]);
    }
    // With the lighting tail live the tail rides past it.
    const withLighting = packSurfaceGpuShade(
      shadeParams({
        lighting: DEFAULT_SURFACE_LIGHTING,
        floorPentagrid: wire,
      }),
    );
    expect(withLighting.byteLength).toBe(
      SURFACE_GPU_SHADE_LIGHTING_BYTES + 128,
    );
    const lightView = new DataView(withLighting);
    for (let k = 0; k < 32; k++) {
      expect(
        lightView.getFloat32(SURFACE_GPU_SHADE_LIGHTING_BYTES + k * 4, true),
      ).toBe(wire[k]);
    }
    // A wrong-length wire refuses at pack.
    expect(() =>
      packSurfaceGpuShade(shadeParams({ floorPentagrid: new Float32Array(4) })),
    ).toThrow(RangeError);
  });
});

describe("packSurfaceGpuShadeMaps", () => {
  it("packs (color.r, color.g, color.b, trapIndex) per map slot", () => {
    const out = packSurfaceGpuShadeMaps(
      [
        [0.125, 0.25, 0.375],
        [0.5, 0.625, 0.75],
      ],
      [0.25, 0.75],
    );
    expect(out).toBeInstanceOf(Float32Array);
    expect(out.length).toBe(8);
    expect(Array.from(out)).toEqual([
      0.125, 0.25, 0.375, 0.25, 0.5, 0.625, 0.75, 0.75,
    ]);
  });

  it("zero-fills trapIndex for slots beyond a shorter trapIndices array", () => {
    const out = packSurfaceGpuShadeMaps(
      [
        [1, 0, 0],
        [0, 1, 0],
      ],
      [0.5],
    );
    expect(out[3]).toBe(0.5);
    expect(out[7]).toBe(0);
  });

  it("returns one zero stride when there are no colors", () => {
    const out = packSurfaceGpuShadeMaps([], []);
    expect(out.length).toBe(4);
    expect(Array.from(out)).toEqual([0, 0, 0, 0]);
  });

  it("absent materials return the 1-vec4-stride buffer byte for byte — every earlier caller is unmoved", () => {
    const colors: [number, number, number][] = [
      [0.125, 0.25, 0.375],
      [0.5, 0.625, 0.75],
    ];
    const traps = [0.25, 0.75];
    // The pre-finish packer's exact output, constructed here as the
    // expectation: stride 4, (rgb, trapIndex) per slot, nothing else.
    const expected = new Float32Array(colors.length * 4);
    colors.forEach((c, j) => {
      expected[j * 4 + 0] = c[0];
      expected[j * 4 + 1] = c[1];
      expected[j * 4 + 2] = c[2];
      expected[j * 4 + 3] = traps[j];
    });
    expect(packSurfaceGpuShadeMaps(colors, traps)).toEqual(expected);
    expect(packSurfaceGpuShadeMaps(colors, traps, undefined)).toEqual(expected);
  });

  it("packs finish-only stride 3 — [0] the (rgb, trap) vec4 unchanged, then shared lanes A/B at exact indices", () => {
    const finishes: ResolvedSurfaceFinish[] = [
      {
        specular: 0.75,
        shininess: 96,
        metalness: 0.25,
        reflect: 0.5,
        transmit: 0.125,
        reflectionTint: 0.75,
      },
      CLASSIC_SURFACE_FINISH,
    ];
    const materials: ResolvedSurfaceMaterial[] = finishes.map((finish) => ({
      finish,
      pattern: CLASSIC_SURFACE_MATERIAL.pattern,
    }));
    const out = packSurfaceGpuShadeMaps(
      [
        [0.125, 0.25, 0.375],
        [0.5, 0.625, 0.75],
      ],
      [0.25, 0.75],
      materials,
    );
    expect(out.length).toBe(24);
    // Slot 0: today's vec4, then a = (specular, shininess, metalness,
    // reflect), then b = (transmit, reflectionTint, 0, 0).
    expect(Array.from(out.subarray(0, 12))).toEqual([
      0.125, 0.25, 0.375, 0.25, 0.75, 96, 0.25, 0.5, 0.125, 0.75, 0, 0,
    ]);
    // Slot 1: the classic lanes (0.4 is f32-exact only after fround, so
    // compare the rounded value).
    expect(Array.from(out.subarray(12, 24))).toEqual([
      0.5,
      0.625,
      0.75,
      0.75,
      Math.fround(0.4),
      32,
      0,
      0,
      0,
      1,
      0,
      0,
    ]);
  });

  it("throws RangeError when materials do not cover every color slot — a caller bug, like the module's other pack throws", () => {
    expect(() =>
      packSurfaceGpuShadeMaps(
        [
          [1, 0, 0],
          [0, 1, 0],
        ],
        [0, 0],
        [CLASSIC_SURFACE_MATERIAL],
      ),
    ).toThrow(RangeError);
  });

  it("packs pattern-only materials at stride 3 while retaining classic finish lanes", () => {
    const material = resolveSurfaceMaterial(undefined, {
      kind: "strata",
      axis: "x",
      scale: 3.1256,
      strength: 0.625,
    });
    const out = packSurfaceGpuShadeMaps([[0.25, 0.5, 0.75]], [0.4], [material]);
    expect(out.length).toBe(12);
    expect(Array.from(out.subarray(4, 12))).toEqual([
      Math.fround(0.4),
      32,
      0,
      0,
      0,
      1,
      encodeSurfacePatternConfig(material.pattern),
      Math.fround(3.1256),
    ]);
  });

  it("pads one zero stride of 12 floats for empty colors under materials — the slot clamp keeps reads inside real slots, so zeros are safe", () => {
    const out = packSurfaceGpuShadeMaps([], [], []);
    expect(out.length).toBe(12);
    expect(Array.from(out)).toEqual(Array<number>(12).fill(0));
  });
});

describe("packSurfaceGpuOpticsMaps", () => {
  it("packs the frozen two-vec4 lane pair per slot at exact indices, mixed wires included", () => {
    const optics = resolveSurfaceMaterial(
      undefined,
      undefined,
      { model: "dielectric", scale: 2 },
      1.5,
    );
    const classic = resolveSurfaceMaterial(undefined, undefined);
    // MIXED WIRES PACK: a classic slot pads the zero lanes — ior 0 is the
    // kernel's per-hit route-around, so per-transform mixed
    // opaque/transmissive materials are the supported shape, not a caller
    // bug.
    const mixed = packSurfaceGpuOpticsMaps([optics, classic]);
    expect(mixed.length).toBe(16);
    expect(Array.from(mixed.subarray(0, 4))).toEqual([
      Math.fround(1.45),
      3,
      Math.fround(0.17),
      Math.fround(0.055),
    ]);
    expect(Array.from(mixed.subarray(4, 8))).toEqual([
      Math.fround(0.025),
      0,
      0,
      0,
    ]);
    expect(Array.from(mixed.subarray(8, 16))).toEqual(Array<number>(8).fill(0));
    const two = packSurfaceGpuOpticsMaps([optics, optics]);
    expect(two.length).toBe(16);
    // Slot 0: (ior, radius, absorption.r, absorption.g) at [0..4), then
    // (absorption.b, distortion, reserved, reserved) at [4..8). Slot 1 the
    // same shape at +8 — the appends never move an earlier offset.
    expect(Array.from(two.subarray(0, 4))).toEqual([
      Math.fround(1.45),
      3,
      Math.fround(0.17),
      Math.fround(0.055),
    ]);
    expect(Array.from(two.subarray(4, 8))).toEqual([
      Math.fround(0.025),
      0,
      0,
      0,
    ]);
    expect(Array.from(two.subarray(8, 12))).toEqual([
      Math.fround(1.45),
      3,
      Math.fround(0.17),
      Math.fround(0.055),
    ]);
    expect(Array.from(two.subarray(12, 16))).toEqual([
      Math.fround(0.025),
      0,
      0,
      0,
    ]);
  });

  it("pads one zero stride of 8 floats when no slot resolves optics — the classic route's exact bytes", () => {
    const classic = resolveSurfaceMaterial(undefined, undefined);
    expect(Array.from(packSurfaceGpuOpticsMaps([classic]))).toEqual(
      Array<number>(8).fill(0),
    );
    expect(packSurfaceGpuOpticsMaps([]).length).toBe(8);
  });
});

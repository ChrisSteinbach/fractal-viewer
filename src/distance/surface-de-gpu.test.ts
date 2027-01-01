import {
  surfaceComputeSeedWgsl,
  SURFACE_GPU_SEED_WORKGROUP_SIZE,
  packSurfaceGpuSeed,
  SURFACE_GPU_SEED_PARAMS_BYTES,
} from "./surface-de-gpu-helpers";
import { surfaceDeKernelWgsl } from "./surface-de-gpu";
import { kernelOpts } from "./surface-de-gpu.fixture";
import {
  SURFACE_GPU_RAY_ACTIVE,
  SURFACE_GPU_RAY_HIT,
  SURFACE_GPU_RAY_MISS,
  SURFACE_GPU_RAY_EXHAUSTED,
} from "./surface-de-gpu-layout";
import {
  backgroundShapeSource,
  BACKGROUND_SHAPE_WGSL,
} from "../look/background-shape";
import { surfaceGpuWorkgroupBytes } from "./surface-de-gpu-options";

describe("surfaceComputeSeedWgsl (the device-side frame seed)", () => {
  /** A top-level WGSL struct or fn, from its header through its closing
   * brace at column 0. */
  const wgslBlock = (source: string, header: string): string => {
    const start = source.indexOf(header);
    expect(start, header).toBeGreaterThanOrEqual(0);
    return source.slice(start, source.indexOf("\n}", start) + 2);
  };

  it("binds the same ShadeParams struct text the march and shade kernels declare", () => {
    const seed = surfaceComputeSeedWgsl({ lighting: false });
    const march = surfaceDeKernelWgsl(
      kernelOpts({ mode: "march", rays: "unproject" }),
    );
    expect(wgslBlock(seed, "struct ShadeParams {")).toBe(
      wgslBlock(march, "struct ShadeParams {"),
    );
    expect(seed).toContain(
      "@group(0) @binding(4) var<uniform> shade: ShadeParams;",
    );
  });

  it("seeds every ray ACTIVE with an unstarted march", () => {
    expect(surfaceComputeSeedWgsl({ lighting: false })).toContain(
      `states[ray] = vec4f(-1.0, ${SURFACE_GPU_RAY_ACTIVE}.0, 0.0, 0.0);`,
    );
  });

  it("seeds the layer sidecar with the shade entry's own uncovered-miss packing", () => {
    const seed = surfaceComputeSeedWgsl({ lighting: false });
    const shade = surfaceDeKernelWgsl(kernelOpts({ mode: "shade" }));
    const missLayer = "layerOut[ray] = packSurfaceLayer(0.0, 0.0, 1.0);";
    expect(seed).toContain(missLayer);
    expect(shade).toContain(missLayer);
    expect(wgslBlock(seed, "fn packSurfaceLayer(")).toBe(
      wgslBlock(shade, "fn packSurfaceLayer("),
    );
  });

  it("writes an unlit ray the shade entry's MISS colour at the same full-image pixel", () => {
    const seed = surfaceComputeSeedWgsl({ lighting: false });
    const shade = surfaceDeKernelWgsl(kernelOpts({ mode: "shade" }));
    for (const line of [
      "  let full = vec2f(f32(px), f32(py)) + shade.bgOffset;",
      "  let imageUv = (full + vec2f(0.5)) / shade.bgExtent;",
      "  let bg = mix(shade.bgBottom, shade.bgTop, backgroundShapeT(imageUv));",
      "  colorOut[ray] = pack4x8unorm(vec4f(bg, 1.0));",
    ]) {
      expect(seed, line).toContain(line);
      expect(shade, line).toContain(line);
    }
    expect(seed).toContain(backgroundShapeSource(BACKGROUND_SHAPE_WGSL));
  });

  it("samples a lit ray's authored image with the lit shade entry's own override, as linear radiance with a zero diagnostic lane", () => {
    const seed = surfaceComputeSeedWgsl({ lighting: true });
    const shade = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", lighting: true }),
    );
    const override = [
      "  if ((shade.flags & 4u) != 0u) {",
      "    bg = textureSampleLevel(cinematicBackgroundTex, lutSamp,",
      "      vec2f(imageUv.x, 1.0 - imageUv.y), 0.0).rgb;",
      "  }",
    ].join("\n");
    expect(shade).toContain(override);
    expect(seed).toContain(override);
    expect(seed).toContain(
      "colorOut[ray] = vec4f(pow(clamp(bg, vec3f(0.0), vec3f(1.0)), vec3f(2.2)), 0.0);",
    );
  });

  it("declares the lighting image, its sampler and the vec4f colour buffer only for a lit session", () => {
    const unlit = surfaceComputeSeedWgsl({ lighting: false });
    const lit = surfaceComputeSeedWgsl({ lighting: true });
    expect(unlit).not.toContain("cinematicBackgroundTex");
    expect(unlit).not.toContain("lutSamp");
    expect(unlit).toContain(
      "@group(0) @binding(6) var<storage, read_write> colorOut: array<u32>;",
    );
    expect(lit).toContain(
      "@group(0) @binding(12) var cinematicBackgroundTex: texture_2d<f32>;",
    );
    expect(lit).toContain("@group(0) @binding(8) var lutSamp: sampler;");
    expect(lit).toContain(
      "@group(0) @binding(6) var<storage, read_write> colorOut: array<vec4f>;",
    );
  });

  it("dispatches in spec-minimum 2D workgroups from a tile origin, bounded by the whole raster", () => {
    const seed = surfaceComputeSeedWgsl({ lighting: false });
    expect(SURFACE_GPU_SEED_WORKGROUP_SIZE ** 2).toBeLessThanOrEqual(256);
    expect(seed).toContain(
      `@compute @workgroup_size(${SURFACE_GPU_SEED_WORKGROUP_SIZE}, ${SURFACE_GPU_SEED_WORKGROUP_SIZE})`,
    );
    expect(seed).toContain("let px = gid.x + seed.originX;");
    expect(seed).toContain("let py = gid.y + seed.originY;");
    expect(seed).toContain("if (px >= seed.width || py >= seed.height) {");
    expect(seed).toContain("let ray = py * seed.width + px;");
  });

  it("packs the raster and the tile origin as four u32 words", () => {
    const words = new Uint32Array(packSurfaceGpuSeed(1280, 720, 16, 32));
    expect(words.byteLength).toBe(SURFACE_GPU_SEED_PARAMS_BYTES);
    expect(Array.from(words)).toEqual([1280, 720, 16, 32]);
  });
});

describe("surfaceGpuWorkgroupBytes core", () => {
  it("returns 0 for core 'affine' even under sharedFrontier — its ladder declares no frontier arrays", () => {
    expect(
      surfaceGpuWorkgroupBytes({
        core: "affine",
        width: 12,
        workgroupSize: 32,
        sharedFrontier: true,
      }),
    ).toBe(0);
  });

  it("treats an omitted core as 'fold' — same bytes as an explicit fold core", () => {
    const omitted = surfaceGpuWorkgroupBytes({
      width: 12,
      workgroupSize: 32,
      sharedFrontier: true,
    });
    expect(omitted).toBe(14 * 12 * 32 * 4);
    expect(
      surfaceGpuWorkgroupBytes({
        core: "fold",
        width: 12,
        workgroupSize: 32,
        sharedFrontier: true,
      }),
    ).toBe(omitted);
  });
});

describe("surfaceGpuWorkgroupBytes", () => {
  it("computes 14 * width * workgroupSize * 4 bytes when sharedFrontier is true", () => {
    expect(
      surfaceGpuWorkgroupBytes({
        width: 12,
        workgroupSize: 32,
        sharedFrontier: true,
      }),
    ).toBe(14 * 12 * 32 * 4);
    expect(
      surfaceGpuWorkgroupBytes({
        width: 6,
        workgroupSize: 64,
        sharedFrontier: true,
      }),
    ).toBe(14 * 6 * 64 * 4);
  });

  it("returns 0 when sharedFrontier is false, regardless of width/workgroupSize", () => {
    expect(
      surfaceGpuWorkgroupBytes({
        width: 12,
        workgroupSize: 32,
        sharedFrontier: false,
      }),
    ).toBe(0);
  });
});

describe("surfaceDeKernelWgsl validation", () => {
  it("throws on a zero frontier width", () => {
    expect(() => surfaceDeKernelWgsl(kernelOpts({ width: 0 }))).toThrow();
  });

  it("throws on a non-integer frontier width", () => {
    expect(() => surfaceDeKernelWgsl(kernelOpts({ width: 3.5 }))).toThrow();
  });

  it("throws on a zero workgroup size", () => {
    expect(() =>
      surfaceDeKernelWgsl(kernelOpts({ workgroupSize: 0 })),
    ).toThrow();
  });
});

describe("surfaceDeKernelWgsl mode selection", () => {
  it("mode 'eval' generates fn evalQueries with query/result bindings and no activeList", () => {
    const wgsl = surfaceDeKernelWgsl(kernelOpts({ mode: "eval" }));
    expect(wgsl).toContain("fn evalQueries");
    expect(wgsl).toContain("var<storage, read> queries: array<vec4f>;");
    expect(wgsl).toContain("var<storage, read_write> results: array<f32>;");
    expect(wgsl).not.toContain("activeList");
  });

  it("mode 'march' generates fn marchRays with activeList/states bindings and no evalQueries", () => {
    const wgsl = surfaceDeKernelWgsl(kernelOpts({ mode: "march" }));
    expect(wgsl).toContain("fn marchRays");
    expect(wgsl).toContain("var<storage, read> activeList: array<u32>;");
    expect(wgsl).toContain("var<storage, read_write> states: array<vec4f>;");
    expect(wgsl).not.toContain("fn evalQueries");
  });

  it("persists the terminal HIT distance in the march state's lastD lane", () => {
    const wgsl = surfaceDeKernelWgsl(kernelOpts({ mode: "march" }));
    const evalAt = wgsl.indexOf("let d = surfaceDE(ro + rd * t, eps, li);");
    const storeAt = wgsl.indexOf("st.w = d;", evalAt);
    const hitAt = wgsl.indexOf("if (d < eps) {", evalAt);
    expect(evalAt).toBeGreaterThan(0);
    expect(storeAt).toBeGreaterThan(evalAt);
    expect(storeAt).toBeLessThan(hitAt);
    expect(wgsl.indexOf("st.w = d;", storeAt + 1)).toBe(-1);
  });

  it("mode 'shade' generates fn shadeRays over the ray-state bindings, with no march or eval entry", () => {
    const wgsl = surfaceDeKernelWgsl(kernelOpts({ mode: "shade" }));
    expect(wgsl).toContain("fn shadeRays");
    expect(wgsl).toContain("var<storage, read> activeList: array<u32>;");
    expect(wgsl).toContain("var<storage, read_write> states: array<vec4f>;");
    expect(wgsl).not.toContain("fn marchRays");
    expect(wgsl).not.toContain("fn evalQueries");
  });

  it("mode 'shade' declares the shading interface at bindings 4-9 (shade/shadeMaps/colorOut/lutTex/lutSamp/layerOut)", () => {
    const wgsl = surfaceDeKernelWgsl(kernelOpts({ mode: "shade" }));
    expect(wgsl).toContain(
      "@group(0) @binding(4) var<uniform> shade: ShadeParams;",
    );
    expect(wgsl).toContain(
      "@group(0) @binding(5) var<storage, read> shadeMaps: array<vec4f>;",
    );
    expect(wgsl).toContain(
      "@group(0) @binding(6) var<storage, read_write> colorOut: array<u32>;",
    );
    expect(wgsl).toContain(
      "@group(0) @binding(7) var lutTex: texture_2d<f32>;",
    );
    expect(wgsl).toContain("@group(0) @binding(8) var lutSamp: sampler;");
    expect(wgsl).toContain(
      "@group(0) @binding(9) var<storage, read_write> layerOut: array<u32>;",
    );
  });

  it("packs the presentation sidecar as coverage/fog/beta/signed-CoC and writes every ordinary terminal path without changing colorOut", () => {
    const wgsl = surfaceDeKernelWgsl(kernelOpts({ mode: "shade" }));
    expect(wgsl).toContain(
      "fn packSurfaceLayer(coverage: f32, fog: f32, coc: f32) -> u32",
    );
    expect(wgsl).toContain("(cameraDepth - params.focusDepth)");
    expect(wgsl).toContain("max(params.visibleRadius, 1.0e-6)");
    expect(wgsl).toContain("return (128.0 + 127.0 * signedCoc) / 255.0;");
    expect(wgsl).toContain("coverage * fog * (1.0 - shade.fogTintStrength)");
    expect(wgsl).toContain(
      "return pack4x8unorm(vec4f(coverage, fog, beta, coc));",
    );
    // Defensive gate miss, terminal miss/exhausted, terminal hit.
    expect(wgsl.split("layerOut[ray] = packSurfaceLayer(").length - 1).toBe(3);
    expect(wgsl).toContain("layerOut[ray] = packSurfaceLayer(0.0, 0.0, 1.0);");
    expect(wgsl).toContain("let coc = surfaceCoc(dot(pos - ro, params.fwd));");
    expect(wgsl).toContain(
      "layerOut[ray] = packSurfaceLayer(1.0, clamp(fog, 0.0, 1.0), coc);",
    );
    expect(wgsl).toContain("colorOut[ray] = pack4x8unorm(vec4f(col, 1.0));");
  });

  it.each([
    { core: "fold" as const },
    { core: "affine" as const },
    { core: "escape" as const },
    { core: "bulb" as const },
    { core: "fold4" as const },
    { core: "affine4" as const },
    { core: "escape4" as const },
    { core: "fold" as const, balloon: true },
  ])("initializes signed CoC metadata in the $core shade kernel", (opts) => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", width: 4, ...opts }),
    );
    expect(wgsl).toContain("focusDepth: f32,");
    expect(wgsl).toContain("fn surfaceCoc(cameraDepth: f32) -> f32");
    expect(wgsl).toContain("layerOut[ray] = packSurfaceLayer(0.0, 0.0, 1.0);");
    expect(wgsl).toContain("let coc = surfaceCoc(dot(pos - ro, params.fwd));");
    expect(wgsl).toContain(
      "layerOut[ray] = packSurfaceLayer(1.0, clamp(fog, 0.0, 1.0), coc);",
    );
  });

  it("mode 'shade' emits the greedy hit-info descent and packs pixels with pack4x8unorm", () => {
    const wgsl = surfaceDeKernelWgsl(kernelOpts({ mode: "shade" }));
    expect(wgsl).toContain("fn surfaceDEHitInfo");
    expect(wgsl).toContain("pack4x8unorm");
  });

  it("mode 'shade' has no march loop and no dither — a shade batch only reads terminal states", () => {
    const wgsl = surfaceDeKernelWgsl(kernelOpts({ mode: "shade" }));
    expect(wgsl).not.toContain("hash2");
    expect(wgsl).not.toContain("shade.flags");
    expect(wgsl).not.toContain("params.stepsThisPass");
  });
});

describe("surfaceDeKernelWgsl march ray derivation (rays option)", () => {
  it("rays 'unproject' keeps fn marchRays and derives rays through shade.invProjView with ShadeParams at binding 4", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ mode: "march", rays: "unproject" }),
    );
    expect(wgsl).toContain("fn marchRays");
    expect(wgsl).toContain("struct ShadeParams");
    expect(wgsl).toContain(
      "@group(0) @binding(4) var<uniform> shade: ShadeParams;",
    );
    expect(wgsl).toContain("shade.invProjView * vec4f(ndcX, ndcY, -1.0, 1.0)");
  });

  it("rays 'unproject' gates the march-start hash dither behind the flags bit", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ mode: "march", rays: "unproject" }),
    );
    expect(wgsl).toContain("(shade.flags & 1u) != 0u");
    expect(wgsl).toContain("hash2(");
  });

  it("rays 'unproject' writes states only — no shade-mode pixel interface, no hit-info descent", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ mode: "march", rays: "unproject" }),
    );
    expect(wgsl).not.toContain("shadeMaps");
    expect(wgsl).not.toContain("colorOut");
    expect(wgsl).not.toContain("layerOut");
    expect(wgsl).not.toContain("lutTex");
    expect(wgsl).not.toContain("lutSamp");
    expect(wgsl).not.toContain("binding(5)");
    expect(wgsl).not.toContain("surfaceDEHitInfo");
    expect(wgsl).not.toContain("pack4x8unorm");
  });

  it("rays defaults to 'pose': explicit and omitted produce identical source", () => {
    const omitted = surfaceDeKernelWgsl(kernelOpts({ mode: "march" }));
    const explicit = surfaceDeKernelWgsl(
      kernelOpts({ mode: "march", rays: "pose" }),
    );
    expect(explicit).toBe(omitted);
  });
});

describe("full-image pixel coordinates (capture bands)", () => {
  // A capture band traces a sub-rectangle of the image and must return the
  // image's own bytes for it. That holds only while nothing per-pixel is
  // derived from the band's own raster height: the band-local row reaches
  // the ray's NDC, the march-start dither and the transport's pixel seed
  // through shade.bgOffset/bgExtent, or those three disagree with the
  // untiled frame. The pose ray arm is the bench baseline and is never
  // banded, so it keeps params.rasterHeight.
  it("the unprojected march derives NDC and the dither from the full-image pixel", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ mode: "march", rays: "unproject" }),
    );
    expect(wgsl).toContain(
      "let full = vec2f(f32(px), f32(py)) + shade.bgOffset;",
    );
    expect(wgsl).toContain("((full.x + sub.x) / shade.bgExtent.x)");
    expect(wgsl).toContain("((full.y + sub.y) / shade.bgExtent.y)");
    expect(wgsl).toContain("hash2(full + sub)");
    expect(wgsl).not.toContain("params.rasterHeight");
  });

  it("the pose march keeps its own-raster NDC — it is the bench baseline, never banded", () => {
    const wgsl = surfaceDeKernelWgsl(kernelOpts({ mode: "march" }));
    expect(wgsl).toContain("f32(params.rasterHeight)");
    expect(wgsl).not.toContain("shade.bgExtent");
  });

  it("the shade entry derives NDC from the full-image pixel, in every core", () => {
    for (const core of ["affine", "fold", "escape", "affine4"] as const) {
      const wgsl = surfaceDeKernelWgsl(kernelOpts({ mode: "shade", core }));
      expect(wgsl).toContain("+ sub.x) / shade.bgExtent.x");
      expect(wgsl).toContain("+ sub.y) / shade.bgExtent.y");
      expect(wgsl, core).not.toContain("params.rasterHeight");
    }
  });
});

describe("surfaceDeKernelWgsl march status side-channel (statusOut)", () => {
  it("statusOut:true declares @group(0) @binding(5) var<storage, read_write> statusOut: array<u32>;, and the flag absent has no occurrence of statusOut at all", () => {
    const on = surfaceDeKernelWgsl(
      kernelOpts({ mode: "march", core: "fold", width: 12, statusOut: true }),
    );
    expect(on).toContain(
      "@group(0) @binding(5) var<storage, read_write> statusOut: array<u32>;",
    );
    const off = surfaceDeKernelWgsl(
      kernelOpts({ mode: "march", core: "fold", width: 12 }),
    );
    expect(off).not.toContain("statusOut");
  });

  it("statusOut:false reproduces the absent-field source byte for byte, and stripping every statusOut-mentioning line out of the true source recovers it exactly — the 'pure side channel' claim", () => {
    const off = surfaceDeKernelWgsl(
      kernelOpts({ mode: "march", core: "fold", width: 12 }),
    );
    const explicitFalse = surfaceDeKernelWgsl(
      kernelOpts({ mode: "march", core: "fold", width: 12, statusOut: false }),
    );
    expect(explicitFalse).toBe(off);

    const on = surfaceDeKernelWgsl(
      kernelOpts({ mode: "march", core: "fold", width: 12, statusOut: true }),
    );
    const stripped = on
      .split("\n")
      .filter((line) => !line.includes("statusOut"))
      .join("\n");
    expect(stripped).toBe(off);
  });

  it("writes the status at every marchRays exit except the out-of-range guard — a future early return added without a write must fail this test", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ mode: "march", core: "fold", width: 12, statusOut: true }),
    );
    const body = wgsl.slice(wgsl.indexOf("fn marchRays"));
    const lines = body.split("\n");
    const writeLine = "statusOut[slotI] = u32(st.y);";
    const returnLineIndices = lines
      .map((line, i) => (line.trim() === "return;" ? i : -1))
      .filter((i) => i !== -1);
    // Module doc: every exit writes it — both sphere-gate early-outs, the
    // defensive non-ACTIVE guard and the fall-through — except the
    // slotI >= params.itemCount guard, whose slot sits outside the
    // dispatch's item range. That is exactly 4 literal `return;` sites.
    expect(returnLineIndices.length).toBe(4);
    for (let n = 0; n < returnLineIndices.length; n++) {
      const lineIx = returnLineIndices[n];
      let p = lineIx - 1;
      while (p >= 0 && lines[p].trim() === "") p--;
      const precededByWrite = p >= 0 && lines[p].trim() === writeLine;
      if (n === 0) {
        expect(precededByWrite).toBe(false);
      } else {
        expect(precededByWrite).toBe(true);
      }
    }
    // The fall-through — the loop's shared exit, not a `return;` at all —
    // writes the status right after its states[ray] = st; write.
    const stateWriteIndices = lines
      .map((line, i) => (line.trim() === "states[ray] = st;" ? i : -1))
      .filter((i) => i !== -1);
    const fallThroughIx = stateWriteIndices[stateWriteIndices.length - 1];
    expect(lines[fallThroughIx + 1].trim()).toBe(writeLine);
  });

  it("balloon drops the two sphere-gate early-outs entirely, so its march body writes the status at exactly 2 sites against the non-balloon fold config's 4 (the balloon gate composes with the side channel)", () => {
    const writeLine = "statusOut[slotI] = u32(st.y);";
    const plain = surfaceDeKernelWgsl(
      kernelOpts({ mode: "march", core: "fold", width: 12, statusOut: true }),
    );
    const balloon = surfaceDeKernelWgsl(
      kernelOpts({
        mode: "march",
        core: "fold",
        width: 12,
        balloon: true,
        statusOut: true,
      }),
    );
    expect(plain.split(writeLine).length - 1).toBe(4);
    expect(balloon.split(writeLine).length - 1).toBe(2);
  });

  it("groundPlane's classifier assignment lands before the write at both sphere-gate exits (the plane composes with the side channel)", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({
        mode: "march",
        core: "fold",
        width: 12,
        groundPlane: true,
        statusOut: true,
      }),
    );
    const gateBlock =
      "    st.y = groundPlaneStatus(ro, rd);\n" +
      "    states[ray] = st;\n" +
      "    statusOut[slotI] = u32(st.y);\n" +
      "    return;";
    expect(wgsl.split(gateBlock).length - 1).toBe(2);
  });

  it("throws for mode 'eval' and mode 'shade' — statusOut is a march-mode output", () => {
    expect(() =>
      surfaceDeKernelWgsl(kernelOpts({ mode: "eval", statusOut: true })),
    ).toThrow(/march-mode/);
    expect(() =>
      surfaceDeKernelWgsl(kernelOpts({ mode: "shade", statusOut: true })),
    ).toThrow(/march-mode/);
  });

  it("composes with the 4D descent cores — the march entry text is shared across cores, so affine4 and fold4 declare the binding and write at every exit exactly like the 3D fold core", () => {
    const writeLine = "statusOut[slotI] = u32(st.y);";
    for (const core of ["affine4", "fold4"] as const) {
      const wgsl = surfaceDeKernelWgsl(
        kernelOpts({ mode: "march", core, width: 12, statusOut: true }),
      );
      expect(wgsl).toContain(
        "@group(0) @binding(5) var<storage, read_write> statusOut: array<u32>;",
      );
      const lines = wgsl.slice(wgsl.indexOf("fn marchRays")).split("\n");
      const returnLineIndices = lines
        .map((line, i) => (line.trim() === "return;" ? i : -1))
        .filter((i) => i !== -1);
      expect(returnLineIndices.length).toBe(4);
      for (let n = 0; n < returnLineIndices.length; n++) {
        const lineIx = returnLineIndices[n];
        let p = lineIx - 1;
        while (p >= 0 && lines[p].trim() === "") p--;
        const precededByWrite = p >= 0 && lines[p].trim() === writeLine;
        if (n === 0) {
          expect(precededByWrite).toBe(false);
        } else {
          expect(precededByWrite).toBe(true);
        }
      }
      const stateWriteIndices = lines
        .map((line, i) => (line.trim() === "states[ray] = st;" ? i : -1))
        .filter((i) => i !== -1);
      const fallThroughIx = stateWriteIndices[stateWriteIndices.length - 1];
      expect(lines[fallThroughIx + 1].trim()).toBe(writeLine);
    }
  });
});

describe("surfaceDeKernelWgsl shade-split isolation (eval/march-pose output unchanged)", () => {
  it("mode 'eval' output contains none of the shade markers", () => {
    const wgsl = surfaceDeKernelWgsl(kernelOpts({ mode: "eval" }));
    expect(wgsl).not.toContain("ShadeParams");
    expect(wgsl).not.toContain("binding(4)");
    expect(wgsl).not.toContain("shadeRays");
    expect(wgsl).not.toContain("shade");
  });

  it("mode 'march' with default pose rays contains none of the shade markers — not even the 'shade' substring", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ mode: "march", sharedFrontier: true, bnbStage2: true }),
    );
    expect(wgsl).not.toContain("ShadeParams");
    expect(wgsl).not.toContain("binding(4)");
    expect(wgsl).not.toContain("shadeRays");
    expect(wgsl).not.toContain("shade");
  });
});

describe("surfaceDeKernelWgsl frontier storage class", () => {
  it("declares all 14 frontier arrays as workgroup-shared, each sized width*workgroupSize, when sharedFrontier is true", () => {
    const width = 12;
    const workgroupSize = 32;
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ width, workgroupSize, sharedFrontier: true }),
    );
    const matches = [
      ...wgsl.matchAll(/var<workgroup> \w+: array<f32, (\d+)>;/g),
    ];
    expect(matches.length).toBe(14);
    for (const m of matches) {
      expect(Number(m[1])).toBe(width * workgroupSize);
    }
  });

  it("declares no workgroup-shared memory and sizes the function-scope frontier arrays to width when sharedFrontier is false", () => {
    const width = 7;
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ width, workgroupSize: 32, sharedFrontier: false }),
    );
    expect(wgsl).not.toContain("var<workgroup>");
    const matches = [...wgsl.matchAll(/var \w+: array<f32, (\d+)>;/g)];
    expect(matches.length).toBe(14);
    for (const m of matches) {
      expect(Number(m[1])).toBe(width);
    }
  });
});

describe("surfaceDeKernelWgsl shade probe width (shadeDeWidth)", () => {
  it("throws on a zero or non-integer shade probe width", () => {
    expect(() =>
      surfaceDeKernelWgsl(kernelOpts({ mode: "shade", shadeDeWidth: 0 })),
    ).toThrow();
    expect(() =>
      surfaceDeKernelWgsl(kernelOpts({ mode: "shade", shadeDeWidth: 2.5 })),
    ).toThrow();
  });

  it("omitted and equal-to-width produce identical shade source — the byte-identical off state", () => {
    const omitted = surfaceDeKernelWgsl(kernelOpts({ mode: "shade" }));
    const equal = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", shadeDeWidth: 4 }),
    );
    expect(equal).toBe(omitted);
    expect(omitted).not.toContain("surfaceDEProbe");
  });

  it("emits fn surfaceDEProbe at the probe width and routes the normal/shadow/AO taps to it, leaving the main descent at full width", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", width: 12, shadeDeWidth: 1 }),
    );
    expect(wgsl).toContain("fn surfaceDEProbe(pIn: vec3f");
    expect(wgsl).toContain("fn probeIx(");
    // The probe's 14 frontier arrays are its own p-named privates at the
    // probe width; the main descent keeps its full-width f-named arrays.
    const probeArrays = [...wgsl.matchAll(/var p\w+: array<f32, (\d+)>;/g)];
    expect(probeArrays.length).toBe(14);
    for (const m of probeArrays) expect(Number(m[1])).toBe(1);
    const mainArrays = [...wgsl.matchAll(/var f\w+: array<f32, (\d+)>;/g)];
    expect(mainArrays.length).toBe(14);
    for (const m of mainArrays) expect(Number(m[1])).toBe(12);
    // Every probe tap goes through the cheap descent…
    expect(wgsl).toContain("surfaceDEProbe(pos + e.xyy * h, 0.0, li)");
    expect(wgsl).toContain("surfaceDEProbe(sp, 0.0, li)");
    expect(wgsl).toContain("surfaceDEProbe(pos + n * hh, 0.0, li)");
    // …and none stays on the full-width descent.
    expect(wgsl).not.toContain("surfaceDE(pos + e.xyy * h, 0.0, li)");
    expect(wgsl).not.toContain("surfaceDE(sp, 0.0, li)");
    expect(wgsl).not.toContain("surfaceDE(pos + n * hh, 0.0, li)");
  });

  it("keeps the probe frontier in function-scope private arrays under a workgroup-shared main frontier", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({
        mode: "shade",
        width: 12,
        workgroupSize: 32,
        sharedFrontier: true,
        shadeDeWidth: 1,
      }),
    );
    // Main frontier: 14 workgroup arrays, none of them probe-named.
    const shared = [...wgsl.matchAll(/var<workgroup> (\w+):/g)];
    expect(shared.length).toBe(14);
    for (const m of shared) expect(m[1].startsWith("p")).toBe(false);
    // Probe frontier: private, probe-sized.
    const probeArrays = [...wgsl.matchAll(/var p\w+: array<f32, (\d+)>;/g)];
    expect(probeArrays.length).toBe(14);
    for (const m of probeArrays) expect(Number(m[1])).toBe(1);
  });

  it("is ignored outside shade mode: march and eval source are unchanged by shadeDeWidth", () => {
    expect(
      surfaceDeKernelWgsl(
        kernelOpts({ mode: "march", rays: "unproject", shadeDeWidth: 1 }),
      ),
    ).toBe(
      surfaceDeKernelWgsl(kernelOpts({ mode: "march", rays: "unproject" })),
    );
    expect(
      surfaceDeKernelWgsl(kernelOpts({ mode: "eval", shadeDeWidth: 1 })),
    ).toBe(surfaceDeKernelWgsl(kernelOpts({ mode: "eval" })));
  });
});

describe("surfaceDeKernelWgsl workgroup size", () => {
  it("emits @workgroup_size(N) matching the requested workgroupSize", () => {
    const wgsl = surfaceDeKernelWgsl(kernelOpts({ workgroupSize: 96 }));
    expect(wgsl).toContain("@workgroup_size(96)");
  });
});

describe("ray-state status constants", () => {
  it("pins SURFACE_GPU_RAY_ACTIVE/HIT/MISS/EXHAUSTED to 0/1/2/3, the march-state contract other code relies on", () => {
    expect(SURFACE_GPU_RAY_ACTIVE).toBe(0);
    expect(SURFACE_GPU_RAY_HIT).toBe(1);
    expect(SURFACE_GPU_RAY_MISS).toBe(2);
    expect(SURFACE_GPU_RAY_EXHAUSTED).toBe(3);
  });
});

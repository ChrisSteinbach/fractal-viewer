import {
  type SurfaceGpuKernelOptions,
  surfaceGpuWorkgroupBytes,
} from "./surface-de-gpu-options";
import { surfaceDeKernelWgsl } from "./surface-de-gpu";
import { kernelOpts } from "./surface-de-gpu.fixture";
import { SURFACE_GPU_UNIFORM_MAP_SLOTS } from "./surface-de-gpu-layout";

describe("surfaceDeKernelWgsl descent core (core)", () => {
  it("omitted and explicit 'fold' produce identical source across every mode/variant — the byte-identical off state", () => {
    const cases: Partial<SurfaceGpuKernelOptions>[] = [
      { mode: "eval", width: 12, sharedFrontier: true, bnbStage2: true },
      { mode: "eval", width: 4 },
      { mode: "march", width: 12 },
      { mode: "march", rays: "unproject", width: 12 },
      { mode: "shade", width: 12 },
      { mode: "shade", width: 12, shadeDeWidth: 1 },
    ];
    for (const overrides of cases) {
      const omitted = surfaceDeKernelWgsl(kernelOpts(overrides));
      const explicit = surfaceDeKernelWgsl(
        kernelOpts({ ...overrides, core: "fold" }),
      );
      expect(explicit).toBe(omitted);
    }
  });

  it("keeps the fold descent's distinctive body under the default core, with no affine-ladder marker in sight", () => {
    const wgsl = surfaceDeKernelWgsl(kernelOpts({ mode: "eval", width: 12 }));
    // The fold frontier's identity: the unsorted worst-slot rescan and the
    // region-floor prune, plus the frontier index helper.
    expect(wgsl).toContain("fn frontierIx(");
    expect(wgsl).toContain("fnWorstKey = -1e30;");
    expect(wgsl).toContain("pScale * absW * m.fold.w * branchRd");
    // …and none of the affine ladder's.
    expect(wgsl).not.toContain("fn refinedCert(");
    expect(wgsl).not.toContain("v1Live");
  });

  it("core 'affine' emits the width-4 refined ladder — refinedCert, A/B chains, rank-3/4 validity slots — and no fold frontier", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ mode: "eval", core: "affine" }),
    );
    expect(wgsl).toContain(
      "fn refinedCert(img: vec3f, r: f32, childScale: f32) -> f32",
    );
    expect(wgsl).toContain(
      "fn surfaceDE(pIn: vec3f, cutoff: f32, li: u32) -> f32",
    );
    expect(wgsl).toContain("for (var c = 0u; c < 4u; c++)");
    for (const slot of ["aLive", "bLive", "v1Live", "v2Live"]) {
      expect(wgsl).toContain(slot);
    }
    // No frontier: no arrays, no index helper, no workgroup storage.
    expect(wgsl).not.toContain("frontierIx");
    expect(wgsl).not.toContain("var<workgroup>");
    expect(wgsl).not.toContain("array<f32,");
    expect(wgsl).not.toContain("chainCount");
  });

  it("core 'affine' keeps the eval entry point and its bindings textually unchanged", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ mode: "eval", core: "affine" }),
    );
    expect(wgsl).toContain("fn evalQueries");
    expect(wgsl).toContain(
      "results[i] = surfaceDE(queries[i].xyz, params.cutoff, li);",
    );
    expect(wgsl).toContain("var<storage, read> queries: array<vec4f>;");
  });

  it("core 'affine' ignores width, sharedFrontier and bnbStage2 — all four produce identical source", () => {
    const base = surfaceDeKernelWgsl(
      kernelOpts({ mode: "eval", core: "affine", width: 4 }),
    );
    expect(
      surfaceDeKernelWgsl(
        kernelOpts({ mode: "eval", core: "affine", width: 12 }),
      ),
    ).toBe(base);
    expect(
      surfaceDeKernelWgsl(
        kernelOpts({ mode: "eval", core: "affine", sharedFrontier: true }),
      ),
    ).toBe(base);
    expect(
      surfaceDeKernelWgsl(
        kernelOpts({ mode: "eval", core: "affine", bnbStage2: true }),
      ),
    ).toBe(base);
  });

  it("core 'affine' march mode swaps only the descent body — same marchRays entry, same ray/gate code", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ mode: "march", rays: "unproject", core: "affine" }),
    );
    expect(wgsl).toContain("fn marchRays");
    expect(wgsl).toContain("let d = surfaceDE(ro + rd * t, eps, li);");
    expect(wgsl).toContain("fn refinedCert(");
    expect(wgsl).not.toContain("frontierIx");
  });

  it("core 'affine' still validates width, so a bad value is caught wherever it came from", () => {
    expect(() =>
      surfaceDeKernelWgsl(kernelOpts({ core: "affine", width: 0 })),
    ).toThrow();
  });

  it("core 'affine' with mode 'shade' emits the affine hit-info descent — the ladder's trajectory feeding colors only (stage C)", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", core: "affine" }),
    );
    expect(wgsl).toContain("fn surfaceDEHitInfo(");
    // The affine hit-info is the four-chain ladder, not the fold twin's
    // greedy chain…
    expect(wgsl).toContain("var c3Key = 1e30;");
    expect(wgsl).not.toContain("var lbKey = 1e30;");
    // …and the value side is trimmed: no certificates in the shading
    // descent (refinedCert exists in the VALUE body alongside it).
    expect(wgsl).toContain("fn refinedCert(");
    expect(wgsl).toContain("fn shadeRays(");
  });

  it("core 'affine' ignores shadeDeWidth — no probe descent, taps ride the full ladder (its GLSL arm carries no probe)", () => {
    const plain = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", core: "affine" }),
    );
    const withWidth = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", core: "affine", shadeDeWidth: 1 }),
    );
    expect(withWidth).toBe(plain);
    expect(withWidth).not.toContain("surfaceDEProbe");
  });
});

describe("surfaceDeKernelWgsl fold-lens wrapper (lens)", () => {
  it("omitted and explicit lens:false produce identical source across every mode/variant/core — the byte-identical off state", () => {
    const cases: Partial<SurfaceGpuKernelOptions>[] = [
      { mode: "eval", width: 12, sharedFrontier: true, bnbStage2: true },
      { mode: "eval", width: 4 },
      { mode: "eval", core: "affine", width: 4 },
      { mode: "march", width: 12 },
      { mode: "march", rays: "unproject", width: 12 },
      { mode: "march", core: "affine", width: 4 },
      { mode: "shade", width: 12 },
      { mode: "shade", width: 12, shadeDeWidth: 1 },
    ];
    for (const overrides of cases) {
      const omitted = surfaceDeKernelWgsl(kernelOpts(overrides));
      const explicit = surfaceDeKernelWgsl(
        kernelOpts({ ...overrides, lens: false }),
      );
      expect(explicit).toBe(omitted);
      expect(omitted).not.toContain("surfaceDECore");
      expect(omitted).not.toContain("lensParams");
    }
  });

  it("compile-gates the appended 3D lens post and un-applies it before every value/probe/hit sweep", () => {
    const absent = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", core: "fold", lens: true }),
    );
    expect(
      surfaceDeKernelWgsl(
        kernelOpts({
          mode: "shade",
          core: "fold",
          lens: true,
          lensPost: false,
        }),
      ),
    ).toBe(absent);
    expect(absent).not.toContain("lensPostI0");

    const live = surfaceDeKernelWgsl(
      kernelOpts({
        mode: "shade",
        core: "fold",
        lens: true,
        lensPost: true,
        shadeDeWidth: 1,
      }),
    );
    expect(live).toContain("lensPostI0: vec3f");
    expect(live).toContain("fn lensUnpost(v: vec3f)");
    expect(live).toContain("let p = lensUnpost(pIn);");
    expect(live).toContain("let pq = lensUnpost(p);");
    expect(live).toContain("let u = p * params.lensParams.y;");
    expect(live).toContain("let u = pq * params.lensParams.y;");
    expect(live).toContain("absW * params.lensFold.w * branchRd");
    expect(() => surfaceDeKernelWgsl(kernelOpts({ lensPost: true }))).toThrow(
      /lensPost requires/,
    );
  });

  it("lens:true renames the descent body to surfaceDECore and emits the sweep wrapper as the one public surfaceDE, for BOTH cores", () => {
    for (const core of ["fold", "affine"] as const) {
      const wgsl = surfaceDeKernelWgsl(
        kernelOpts({ lens: true, core, width: core === "fold" ? 12 : 4 }),
      );
      // Exactly one renamed core, exactly one wrapper owning the public
      // name — the mode entries' call sites resolve to the wrapper. The
      // wrapper is emitted AFTER the core, declaration before use.
      expect(wgsl.split("fn surfaceDECore(").length).toBe(2);
      expect(wgsl.split("fn surfaceDE(").length).toBe(2);
      expect(wgsl.indexOf("fn surfaceDECore(")).toBeLessThan(
        wgsl.indexOf("fn surfaceDE("),
      );
      expect(wgsl).toContain("surfaceDECore(q, innerCutoff, li)");
      // The lens params struct fields exist only under the lens.
      expect(wgsl).toContain("lensParams: vec4f");
      // The wrapper's sweep carries the oracle's prunes.
      expect(wgsl).toContain("b += 26u");
      expect(wgsl).toContain("factor * (rq - params.boundingRadius) >= best");
    }
    // Each core keeps its own body under the rename.
    const fold = surfaceDeKernelWgsl(kernelOpts({ lens: true, width: 12 }));
    expect(fold).toContain("fn frontierIx(");
    expect(fold).not.toContain("fn refinedCert(");
    const affine = surfaceDeKernelWgsl(
      kernelOpts({ lens: true, core: "affine", width: 4 }),
    );
    expect(affine).toContain("fn refinedCert(");
    expect(affine).not.toContain("fn frontierIx(");
  });

  it("keeps the wrapper out of the entry text — eval and march entries call surfaceDE exactly as without the lens", () => {
    for (const mode of ["eval", "march"] as const) {
      const plain = surfaceDeKernelWgsl(kernelOpts({ mode, width: 12 }));
      const lensed = surfaceDeKernelWgsl(
        kernelOpts({ mode, width: 12, lens: true }),
      );
      const entryCall =
        mode === "eval"
          ? "surfaceDE(queries[i].xyz, params.cutoff, li)"
          : "surfaceDE(ro + rd * t, eps, li)";
      expect(plain).toContain(entryCall);
      expect(lensed).toContain(entryCall);
    }
  });

  it("lens shade renames the hit-info to surfaceDEHitInfoCore behind the argmin-sweep wrapper, for BOTH cores (stage C)", () => {
    for (const core of ["fold", "affine"] as const) {
      const wgsl = surfaceDeKernelWgsl(
        kernelOpts({
          mode: "shade",
          lens: true,
          core,
          width: core === "fold" ? 12 : 4,
        }),
      );
      expect(wgsl.split("fn surfaceDEHitInfoCore(").length).toBe(2);
      expect(wgsl.split("fn surfaceDEHitInfo(").length).toBe(2);
      // The wrapper's argmin sweep: zero-cutoff full-width core calls,
      // identity-branch fallback, one core hit call on the winner.
      expect(wgsl).toContain("surfaceDECore(q, 0.0, li)");
      expect(wgsl).toContain("return surfaceDEHitInfoCore(bestQ, li);");
    }
  });

  it("lens shade with a probe width renames the probe body too and hands the taps a probe lens sweep — one text, three names", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", lens: true, width: 12, shadeDeWidth: 1 }),
    );
    expect(wgsl.split("fn surfaceDEProbeCore(").length).toBe(2);
    expect(wgsl.split("fn surfaceDEProbe(").length).toBe(2);
    expect(wgsl).toContain("surfaceDEProbeCore(q, innerCutoff, li)");
    // Without a probe width the probe sweep is absent entirely.
    const noProbe = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", lens: true, width: 12 }),
    );
    expect(noProbe).not.toContain("surfaceDEProbe");
  });

  it("lens composes with march rays 'unproject' — the app ray derivation needs nothing lens-specific beyond the wrapper", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ mode: "march", rays: "unproject", lens: true, width: 12 }),
    );
    expect(wgsl).toContain("fn marchRays");
    expect(wgsl).toContain("struct ShadeParams");
    expect(wgsl).toContain("let d = surfaceDE(ro + rd * t, eps, li);");
    expect(wgsl).toContain("fn surfaceDECore(");
  });
});

describe("surfaceDeKernelWgsl stage-2 branch-and-bound flag", () => {
  it("includes the bnbSigmaSq marker when bnbStage2 is true", () => {
    const wgsl = surfaceDeKernelWgsl(kernelOpts({ bnbStage2: true }));
    expect(wgsl).toContain("bnbSigmaSq");
  });

  it("omits the bnbSigmaSq marker when bnbStage2 is false", () => {
    const wgsl = surfaceDeKernelWgsl(kernelOpts({ bnbStage2: false }));
    expect(wgsl).not.toContain("bnbSigmaSq");
  });
});

describe("surfaceDeKernelWgsl affine4 core (core)", () => {
  it("accepts a fold-final lens — descendLens4's sweep around the REFINED ladder", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ core: "affine4", lens: true }),
    );
    expect(wgsl).toContain("fn surfaceDECore(qIn: vec4f, qExt: vec4f,");
    expect(wgsl).toContain("fn surfaceDE(pIn: vec3f, cutoff: f32, li: u32)");
  });

  it("still validates width and workgroupSize, even though the fixed-width ladder ignores both", () => {
    expect(() =>
      surfaceDeKernelWgsl(kernelOpts({ core: "affine4", width: 0 })),
    ).toThrow();
    expect(() =>
      surfaceDeKernelWgsl(kernelOpts({ core: "affine4", workgroupSize: 0 })),
    ).toThrow();
  });

  it("mode 'eval' emits the affine4 ladder body once, declares the 4D variant uniform fields, and carries none of the fold/affine/escape/lens descent markers", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ mode: "eval", core: "affine4" }),
    );
    expect(wgsl).toContain("fn evalQueries");
    expect(
      wgsl.split("fn surfaceDE(pIn: vec3f, cutoff: f32, li: u32)").length,
    ).toBe(2);
    for (const marker of [
      "fn refinedCert(img: vec4f",
      "rotorInvApply4",
      "segmentRadius4",
      "stepSector4",
      "struct GpuMap4",
      "array<GpuMap4>",
      "rotorInvR0",
      "stepBack4R0",
      "final4MR0",
      "final4T",
      "w0",
      "sliceHalfW",
      "final4SigmaMin",
    ]) {
      expect(wgsl).toContain(marker);
    }
    // Every other core's identity, and the 3D-only surface it replaces.
    // The Params struct still DECLARES boundCenter/footprint/finalSigmaMin
    // for every core (module doc: "a struct never reads past its own
    // size"), so the absence check is on the READ site ("params."-
    // prefixed), never the bare field name.
    for (const marker of [
      "frontierIx",
      "fcX",
      "escParams",
      "escM0",
      "lensParams",
      "surfaceDECore",
      "struct GpuMap {",
      "fn mapApply(m: GpuMap,",
      "fn stepSector(v: vec3f)",
      "params.footprint",
      "params.finalSigmaMin",
      "params.boundCenter",
    ]) {
      expect(wgsl).not.toContain(marker);
    }
  });

  it("mode 'march' keeps the same absence set under pose rays, and rays 'unproject' composes normally with ShadeParams at binding 4", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ mode: "march", core: "affine4" }),
    );
    expect(wgsl).toContain("fn marchRays");
    for (const marker of [
      "frontierIx",
      "fcX",
      "escParams",
      "escM0",
      "lensParams",
      "surfaceDECore",
    ]) {
      expect(wgsl).not.toContain(marker);
    }

    const unprojected = surfaceDeKernelWgsl(
      kernelOpts({ mode: "march", core: "affine4", rays: "unproject" }),
    );
    expect(unprojected).toContain("fn marchRays");
    expect(unprojected).toContain("shade.invProjView");
    expect(unprojected).toContain(
      "@group(0) @binding(4) var<uniform> shade: ShadeParams;",
    );
  });

  it("mode 'shade' emits the 4D hit-info descent once, with its own segment-aware markers, over the full shading interface", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", core: "affine4" }),
    );
    expect(wgsl).toContain("fn shadeRays");
    expect(wgsl.split("fn surfaceDEHitInfo(").length).toBe(2);
    expect(wgsl).toContain("c1Map");
    expect(wgsl).toContain("c1Ext");
    expect(wgsl).toContain("shade.colorSpeed");
    expect(wgsl).toContain("rotorInvApply4");
    // The dimension-specific color normalizers (module doc): height over
    // the FULL 4D visible radius, radius as the rotor-lifted TRUE 4D
    // radius — the slice-invariant 4D GLSL forms, not the 3D entries'
    // straight visibleRadius reads. Radius lifts through the slab hit's
    // OWN w: hit-info's sStar places it along the slab
    // segment, and stays 0 at h = 0 (w0 exactly).
    expect(wgsl).toContain("params.visRadius4");
    expect(wgsl).toContain(
      "let hitW = params.w0 + hi.sStar * params.sliceHalfW;",
    );
    expect(wgsl).toContain("rotorInvApply4(vec4f(pos, hitW))");
    expect(wgsl).toContain("info.sStar = segmentS4(c1Q, c1Ext);");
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
    expect(wgsl).not.toContain("fn surfaceDEProbe");
  });

  it("ignores width, sharedFrontier and bnbStage2 — all producing identical eval source", () => {
    const base = surfaceDeKernelWgsl(
      kernelOpts({ mode: "eval", core: "affine4", width: 4 }),
    );
    expect(
      surfaceDeKernelWgsl(
        kernelOpts({ mode: "eval", core: "affine4", width: 12 }),
      ),
    ).toBe(base);
    expect(
      surfaceDeKernelWgsl(
        kernelOpts({ mode: "eval", core: "affine4", sharedFrontier: true }),
      ),
    ).toBe(base);
    expect(
      surfaceDeKernelWgsl(
        kernelOpts({ mode: "eval", core: "affine4", bnbStage2: true }),
      ),
    ).toBe(base);
  });

  it("ignores shadeDeWidth in shade mode too — no probe descent for a fixed-width ladder with nothing to narrow", () => {
    const shadeBase = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", core: "affine4" }),
    );
    expect(
      surfaceDeKernelWgsl(
        kernelOpts({ mode: "shade", core: "affine4", shadeDeWidth: 1 }),
      ),
    ).toBe(shadeBase);
    expect(
      surfaceDeKernelWgsl(
        kernelOpts({ mode: "shade", core: "affine4", shadeDeWidth: 12 }),
      ),
    ).toBe(shadeBase);
    expect(shadeBase).not.toContain("surfaceDEProbe");
  });

  it("surfaceGpuWorkgroupBytes returns 0 for core 'affine4' even under sharedFrontier — the fixed-width ladder declares no frontier arrays", () => {
    expect(
      surfaceGpuWorkgroupBytes({
        core: "affine4",
        width: 12,
        workgroupSize: 32,
        sharedFrontier: true,
      }),
    ).toBe(0);
  });

  it("carries no affine4 markers into any fold/affine/escape config — the byte-identity guard for the fourth core", () => {
    const affine4Markers = [
      "GpuMap4",
      "rotorInvR0",
      "segmentRadius4",
      "final4SigmaMin",
      "visRadius4",
    ];
    const cases: Partial<SurfaceGpuKernelOptions>[] = [
      { core: "fold", mode: "eval", width: 12 },
      { core: "fold", mode: "march", width: 12 },
      { core: "fold", mode: "march", rays: "unproject", width: 12 },
      { core: "fold", mode: "shade", width: 12 },
      { core: "fold", mode: "eval", width: 12, lens: true },
      { core: "fold", mode: "shade", width: 12, lens: true },
      { core: "affine", mode: "eval", width: 4 },
      { core: "affine", mode: "march", width: 4 },
      { core: "affine", mode: "shade", width: 4 },
      { core: "affine", mode: "eval", width: 4, lens: true },
      { core: "affine", mode: "shade", width: 4, lens: true },
      { core: "escape", mode: "eval" },
      { core: "escape", mode: "march" },
      { core: "escape", mode: "march", rays: "unproject" },
      { core: "escape", mode: "shade" },
    ];
    for (const overrides of cases) {
      const wgsl = surfaceDeKernelWgsl(kernelOpts(overrides));
      for (const marker of affine4Markers) {
        expect(wgsl).not.toContain(marker);
      }
    }
  });
});

describe("surfaceDeKernelWgsl affine4 slab half-extent (slabExt, the register-pressure probe)", () => {
  it("defaults to true: explicit and omitted produce identical eval-mode source", () => {
    const omitted = surfaceDeKernelWgsl(kernelOpts({ core: "affine4" }));
    const explicit = surfaceDeKernelWgsl(
      kernelOpts({ core: "affine4", slabExt: true }),
    );
    expect(explicit).toBe(omitted);
  });

  it("un-posts every slab extent with the linear helper only", () => {
    for (const core of ["affine4", "fold4"] as const) {
      for (const mode of ["eval", "march", "shade"] as const) {
        const source = surfaceDeKernelWgsl(kernelOpts({ core, mode }));
        expect(source).toContain("mapUnpostLinear4(m, sExt)");
        expect(source).not.toContain("mapUnpost4(m, sExt)");
      }
    }
  });

  it("false strips the half-extent machinery from the eval-mode descent (fn refinedCert / fn surfaceDE), leaving the shared segmentRadius4 helper declared but uncalled", () => {
    const withExt = surfaceDeKernelWgsl(kernelOpts({ core: "affine4" }));
    const withoutExt = surfaceDeKernelWgsl(
      kernelOpts({ core: "affine4", slabExt: false }),
    );
    expect(withoutExt).not.toBe(withExt);
    expect(withoutExt).not.toContain("let segment");
    expect(withoutExt).not.toContain("aExt");
    expect(withoutExt).not.toContain("imgExt");
    // The helper FUNCTION DEFINITION survives (dead code Tint DCEs it);
    // every CALL site in refinedCert/surfaceDE is gone, so the sole
    // surviving occurrence of the substring is that definition line.
    expect([...withoutExt.matchAll(/segmentRadius4\(/g)].length).toBe(1);
    expect(withoutExt).toContain("fn segmentRadius4(");
    expect(withoutExt).toContain("length(q)");
    expect(withoutExt).toContain("length(img)");

    for (const wgsl of [withExt, withoutExt]) {
      const opens = [...wgsl.matchAll(/\{/g)].length;
      const closes = [...wgsl.matchAll(/\}/g)].length;
      expect(closes).toBe(opens);
    }
  });

  it("carries the same absences into mode 'shade', which additionally exercises the affine4 hit-info descent", () => {
    const withExt = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", core: "affine4" }),
    );
    const withoutExt = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", core: "affine4", slabExt: false }),
    );
    expect(withoutExt).not.toBe(withExt);
    expect(withoutExt).not.toContain("let segment");
    expect(withoutExt).not.toContain("aExt");
    expect(withoutExt).not.toContain("imgExt");
    expect([...withoutExt.matchAll(/segmentRadius4\(/g)].length).toBe(1);
    expect(withoutExt).toContain("fn segmentRadius4(");
    expect(withoutExt).toContain("length(q)");
    expect(withoutExt).toContain("length(img)");

    for (const wgsl of [withExt, withoutExt]) {
      const opens = [...wgsl.matchAll(/\{/g)].length;
      const closes = [...wgsl.matchAll(/\}/g)].length;
      expect(closes).toBe(opens);
    }
  });

  it("threads the slab hit's own w into the radius color: slab shade updates info.sStar per level, noslab keeps the constructor's 0", () => {
    const withExt = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", core: "affine4" }),
    );
    expect(withExt).toContain("info.sStar = segmentS4(c1Q, c1Ext);");
    const withoutExt = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", core: "affine4", slabExt: false }),
    );
    // The helper declaration survives (Tint DCEs it); no call site
    // remains, so sStar keeps the constructor's 0 and the shade entry's
    // hitW collapses to w0 — the slice plane, today's value exactly.
    expect([...withoutExt.matchAll(/segmentS4\(/g)].length).toBe(1);
    expect(withoutExt).toContain(
      "let hitW = params.w0 + hi.sStar * params.sliceHalfW;",
    );
  });

  it("is inert outside core 'affine4' — fold/affine/escape generate byte-identical source with slabExt false or absent", () => {
    for (const core of ["fold", "affine", "escape"] as const) {
      const base = surfaceDeKernelWgsl(kernelOpts({ core }));
      const withFalse = surfaceDeKernelWgsl(
        kernelOpts({ core, slabExt: false }),
      );
      expect(withFalse).toBe(base);
    }
  });
});

describe("surfaceDeKernelWgsl 4D maps address space (mapsUniform, the maps-load probe)", () => {
  const STORAGE_LINE =
    "@group(0) @binding(1) var<storage, read> maps: array<GpuMap4>;";
  const UNIFORM_LINE = `@group(0) @binding(1) var<uniform> maps: array<GpuMap4, ${SURFACE_GPU_UNIFORM_MAP_SLOTS}>;`;

  it("defaults to false: explicit and omitted produce identical source for both 4D cores", () => {
    for (const core of ["affine4", "fold4"] as const) {
      const omitted = surfaceDeKernelWgsl(kernelOpts({ core }));
      const explicit = surfaceDeKernelWgsl(
        kernelOpts({ core, mapsUniform: false }),
      );
      expect(explicit).toBe(omitted);
      expect(omitted).toContain(STORAGE_LINE);
      expect(omitted).not.toContain(UNIFORM_LINE);
    }
  });

  it("true swaps EXACTLY the binding declaration — substituting the storage line back reproduces the default text byte for byte, in every 4D (core, mode) pair", () => {
    for (const core of ["affine4", "fold4"] as const) {
      for (const mode of ["eval", "march", "shade"] as const) {
        const storage = surfaceDeKernelWgsl(kernelOpts({ core, mode }));
        const uniform = surfaceDeKernelWgsl(
          kernelOpts({ core, mode, mapsUniform: true }),
        );
        expect(uniform).toContain(UNIFORM_LINE);
        expect(uniform).not.toContain(STORAGE_LINE);
        expect(uniform.replace(UNIFORM_LINE, STORAGE_LINE)).toBe(storage);
      }
    }
  });

  it("declares SURFACE_GPU_UNIFORM_MAP_SLOTS slots — the app's 4D eligibility cap, so no eligible system overflows the fixed array", () => {
    expect(SURFACE_GPU_UNIFORM_MAP_SLOTS).toBe(24);
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ core: "affine4", mapsUniform: true }),
    );
    expect(wgsl).toContain("array<GpuMap4, 24>");
  });

  it("composes with slabExt:false and with the lens wrapper as the same one-line swap", () => {
    const cases = [
      { core: "affine4", slabExt: false },
      { core: "affine4", lens: true },
      { core: "fold4", slabExt: false, lens: true },
    ] as const;
    for (const overrides of cases) {
      const storage = surfaceDeKernelWgsl(kernelOpts({ ...overrides }));
      const uniform = surfaceDeKernelWgsl(
        kernelOpts({ ...overrides, mapsUniform: true }),
      );
      expect(uniform.replace(UNIFORM_LINE, STORAGE_LINE)).toBe(storage);
      const opens = [...uniform.matchAll(/\{/g)].length;
      const closes = [...uniform.matchAll(/\}/g)].length;
      expect(closes).toBe(opens);
    }
  });

  it("is inert outside the 4D cores — fold/affine/escape generate byte-identical source with mapsUniform true or absent", () => {
    for (const core of ["fold", "affine", "escape"] as const) {
      const base = surfaceDeKernelWgsl(kernelOpts({ core }));
      const withTrue = surfaceDeKernelWgsl(
        kernelOpts({ core, mapsUniform: true }),
      );
      expect(withTrue).toBe(base);
    }
  });
});

describe("surfaceDeKernelWgsl fold4 core (core)", () => {
  it("accepts a fold-final lens since phase 2B — descendLens4's sweep around the PLAIN frontier", () => {
    const wgsl = surfaceDeKernelWgsl(kernelOpts({ core: "fold4", lens: true }));
    expect(wgsl).toContain("fn surfaceDECore(qIn: vec4f, qExt: vec4f,");
    expect(wgsl).toContain("fn surfaceDE(pIn: vec3f, cutoff: f32, li: u32)");
  });

  it("validates width and workgroup size, which this core actually uses", () => {
    expect(() =>
      surfaceDeKernelWgsl(kernelOpts({ core: "fold4", width: 0 })),
    ).toThrow();
    expect(() =>
      surfaceDeKernelWgsl(kernelOpts({ core: "fold4", width: 2.5 })),
    ).toThrow();
    expect(() =>
      surfaceDeKernelWgsl(kernelOpts({ core: "fold4", workgroupSize: 0 })),
    ).toThrow();
  });

  it("mode 'eval' emits the fold4 frontier body once over the 4D uniform/maps interface, carrying none of the other cores' markers", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ mode: "eval", core: "fold4" }),
    );
    expect(wgsl).toContain("fn evalQueries");
    expect(
      wgsl.split("fn surfaceDE(pIn: vec3f, cutoff: f32, li: u32)").length,
    ).toBe(2);
    for (const marker of [
      "var fcQ: array<vec4f, 4>;",
      "var fnCert: array<f32, 4>;",
      "fnWorstIdx",
      "rotorInvApply4",
      "segmentRadius4",
      "stepSector4",
      "struct GpuMap4",
      "array<GpuMap4>",
      "final4SigmaMin",
    ]) {
      expect(wgsl).toContain(marker);
    }
    // The 3D fold core's frontier plumbing, the affine ladders' refined
    // certificate, and every other core's variant block.
    for (const marker of [
      "frontierIx",
      "var fcX",
      "fn refinedCert",
      "fn mapApply(m: GpuMap,",
      "fn stepSector(v: vec3f)",
      "params.footprint",
      "params.finalSigmaMin",
      "params.boundCenter",
      "escParams",
      "lensParams",
      "surfaceDECore",
    ]) {
      expect(wgsl).not.toContain(marker);
    }
  });

  it("enumerates the 4D branch fans — 81 boxfold / 3 spherefold / 243 mandelbox — and skips the mandelbox box expansion 80 wide, never 3D's 27/26", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ mode: "eval", core: "fold4" }),
    );
    expect(wgsl).toContain("branchCount = 81u;");
    expect(wgsl).toContain("branchCount = 3u;");
    expect(wgsl).toContain("branchCount = 243u;");
    // Mandelbox decode: b = boxIndex + 81 * sphereIndex, and the shell
    // guard skips the whole 81-wide expansion.
    expect(wgsl).toContain("(b % 81u) == 0u");
    expect(wgsl).toContain("s = b / 81u;");
    expect(wgsl).toContain("bb = b % 81u;");
    expect(wgsl).toContain("b += 80u;");
    // The FOUR-digit box code: selW is the 27s digit (3D stops at selZ).
    expect(wgsl).toContain("let selW = bb / 27u;");
    expect(wgsl).not.toContain("branchCount = 27u;");
    expect(wgsl).not.toContain("b += 26u;");
  });

  it("mode 'march' keeps the shared march entry and the same absence set, and rays 'unproject' composes normally", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ mode: "march", core: "fold4" }),
    );
    expect(wgsl).toContain("fn marchRays");
    expect(wgsl).toContain("let d = surfaceDE(ro + rd * t, eps, li);");
    for (const marker of ["frontierIx", "var fcX", "escParams", "lensParams"]) {
      expect(wgsl).not.toContain(marker);
    }

    const unprojected = surfaceDeKernelWgsl(
      kernelOpts({ mode: "march", core: "fold4", rays: "unproject" }),
    );
    expect(unprojected).toContain("shade.invProjView");
    expect(unprojected).toContain(
      "@group(0) @binding(4) var<uniform> shade: ShadeParams;",
    );
  });

  it("mode 'shade' emits the greedy fold4 hit-info once, with the 4D color normalizers, over the full shading interface", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", core: "fold4" }),
    );
    expect(wgsl).toContain("fn shadeRays");
    expect(wgsl.split("fn surfaceDEHitInfo(").length).toBe(2);
    // The greedy width-1 chain's argmin state (the 3D fold hit-info's
    // vocabulary) over the 4D branch fan.
    expect(wgsl).toContain("var lbKey = 1e30;");
    expect(wgsl).toContain("lbMap = j;");
    expect(wgsl).toContain("trapAcc += trapW * shadeMaps[lbMap].w;");
    expect(wgsl).toContain("branchCount = 243u;");
    expect(wgsl).toContain("rotorInvApply4");
    // Slice-invariant height/radius normalizers, like the affine4 core —
    // radius through the slab hit's own w, the greedy chain's
    // level winner placing it.
    expect(wgsl).toContain("params.visRadius4");
    expect(wgsl).toContain(
      "let hitW = params.w0 + hi.sStar * params.sliceHalfW;",
    );
    expect(wgsl).toContain("rotorInvApply4(vec4f(pos, hitW))");
    expect(wgsl).toContain("info.sStar = segmentS4(lbQ, lbExt);");
    expect(wgsl).toContain(
      "@group(0) @binding(6) var<storage, read_write> colorOut: array<u32>;",
    );
    expect(wgsl).not.toContain("fn surfaceDEProbe");
  });

  it("honors width — the frontier arrays and the full-slot comparisons scale with it", () => {
    const w4 = surfaceDeKernelWgsl(kernelOpts({ mode: "eval", core: "fold4" }));
    const w12 = surfaceDeKernelWgsl(
      kernelOpts({ mode: "eval", core: "fold4", width: 12 }),
    );
    expect(w12).not.toBe(w4);
    expect(w12).toContain("var fcQ: array<vec4f, 12>;");
    expect(w12).toContain("if (keptCount == 12u && key >= fnWorstKey) {");
    expect(w12).toContain("for (var s2 = 0u; s2 < 12u; s2++) {");
    expect(w4).toContain("if (keptCount == 4u && key >= fnWorstKey) {");
  });

  it("ignores sharedFrontier and bnbStage2 — the frontier is private by measured verdict and stage 2 is never emitted", () => {
    const base = surfaceDeKernelWgsl(
      kernelOpts({ mode: "eval", core: "fold4", width: 12 }),
    );
    expect(
      surfaceDeKernelWgsl(
        kernelOpts({
          mode: "eval",
          core: "fold4",
          width: 12,
          sharedFrontier: true,
        }),
      ),
    ).toBe(base);
    expect(
      surfaceDeKernelWgsl(
        kernelOpts({ mode: "eval", core: "fold4", width: 12, bnbStage2: true }),
      ),
    ).toBe(base);
    expect(base).not.toContain("var<workgroup>");
    expect(base).not.toContain("bnbSigmaSq");
    expect(base).not.toContain("m.bnb");
    expect(base).not.toContain("m.p1");
  });

  it("emits the narrow shading probe from the same body at the probe width, with no index helper to rename (both frontiers are function-scope)", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", core: "fold4", width: 12, shadeDeWidth: 1 }),
    );
    expect(wgsl).toContain("fn surfaceDEProbe(pIn: vec3f");
    expect(wgsl).not.toContain("probeIx");
    const sizes = (text: string): number[] =>
      [...text.matchAll(/array<(?:vec4f|f32), (\d+)>/g)].map((m) =>
        Number(m[1]),
      );
    const probeAt = wgsl.indexOf("fn surfaceDEProbe(");
    const mainAt = wgsl.indexOf("fn surfaceDE(pIn: vec3f");
    const mainSizes = sizes(wgsl.slice(mainAt, probeAt));
    const probeSizes = sizes(wgsl.slice(probeAt));
    expect(mainSizes.length).toBe(12);
    expect(new Set(mainSizes)).toEqual(new Set([12]));
    expect(probeSizes.length).toBe(12);
    expect(new Set(probeSizes)).toEqual(new Set([1]));
    // Every shading tap rides the cheap descent, none the full frontier.
    expect(wgsl).toContain("surfaceDEProbe(pos + e.xyy * h, 0.0, li)");
    expect(wgsl).toContain("surfaceDEProbe(sp, 0.0, li)");
    expect(wgsl).toContain("surfaceDEProbe(pos + n * hh, 0.0, li)");
    expect(wgsl).not.toContain("surfaceDE(sp, 0.0, li)");
  });

  it("keeps shadeDeWidth's off state byte-identical (omitted or equal to width) and inert outside shade mode", () => {
    const shadeBase = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", core: "fold4", width: 12 }),
    );
    expect(
      surfaceDeKernelWgsl(
        kernelOpts({
          mode: "shade",
          core: "fold4",
          width: 12,
          shadeDeWidth: 12,
        }),
      ),
    ).toBe(shadeBase);
    expect(shadeBase).not.toContain("surfaceDEProbe");
    expect(
      surfaceDeKernelWgsl(
        kernelOpts({ mode: "eval", core: "fold4", shadeDeWidth: 1 }),
      ),
    ).toBe(surfaceDeKernelWgsl(kernelOpts({ mode: "eval", core: "fold4" })));
  });

  it("surfaceGpuWorkgroupBytes returns 0 for core 'fold4' even under sharedFrontier — its frontier is function-scope by construction", () => {
    expect(
      surfaceGpuWorkgroupBytes({
        core: "fold4",
        width: 12,
        workgroupSize: 32,
        sharedFrontier: true,
      }),
    ).toBe(0);
  });

  it("carries no fold4 markers into the affine4 core, which shares its uniform/maps interface", () => {
    for (const mode of ["eval", "march", "shade"] as const) {
      const wgsl = surfaceDeKernelWgsl(kernelOpts({ mode, core: "affine4" }));
      for (const marker of [
        "var fcQ",
        "branchCount = 81u;",
        "branchCount = 243u;",
        "b += 80u;",
        "let selW",
      ]) {
        expect(wgsl).not.toContain(marker);
      }
    }
  });
});

describe("surfaceDeKernelWgsl fold4 slab half-extent (slabExt)", () => {
  it("defaults to true: explicit and omitted produce identical eval-mode source", () => {
    const omitted = surfaceDeKernelWgsl(kernelOpts({ core: "fold4" }));
    const explicit = surfaceDeKernelWgsl(
      kernelOpts({ core: "fold4", slabExt: true }),
    );
    expect(explicit).toBe(omitted);
  });

  it("false strips the half-extent machinery from the eval-mode descent, leaving the shared segmentRadius4 helper declared but uncalled", () => {
    const withExt = surfaceDeKernelWgsl(
      kernelOpts({ core: "fold4", width: 12 }),
    );
    const withoutExt = surfaceDeKernelWgsl(
      kernelOpts({ core: "fold4", width: 12, slabExt: false }),
    );
    expect(withoutExt).not.toBe(withExt);
    expect(withoutExt).not.toContain("let segment");
    // Every extent register the frontier, the u-space hoist and the
    // branch decode carry under a slab query.
    for (const marker of [
      "fcExt",
      "fnExt",
      "sExt",
      "imgExt",
      "preExt",
      "var eu",
    ]) {
      expect(withExt).toContain(marker);
      expect(withoutExt).not.toContain(marker);
    }
    // The helper FUNCTION DEFINITION survives (Tint DCEs it); every call
    // site is gone, so the sole surviving occurrence is that line.
    expect([...withoutExt.matchAll(/segmentRadius4\(/g)].length).toBe(1);
    expect(withoutExt).toContain("fn segmentRadius4(");
    expect(withoutExt).toContain("let startR = length(q);");
    expect(withoutExt).toContain("let r = length(img);");
    // The frontier itself narrows by the two extent arrays.
    expect([...withExt.matchAll(/array<(?:vec4f|f32), 12>/g)].length).toBe(12);
    expect([...withoutExt.matchAll(/array<(?:vec4f|f32), 12>/g)].length).toBe(
      10,
    );

    for (const wgsl of [withExt, withoutExt]) {
      const opens = [...wgsl.matchAll(/\{/g)].length;
      const closes = [...wgsl.matchAll(/\}/g)].length;
      expect(closes).toBe(opens);
    }
  });

  it("carries the same absences into mode 'shade', which additionally exercises the fold4 hit-info and its probe", () => {
    const withoutExt = surfaceDeKernelWgsl(
      kernelOpts({
        mode: "shade",
        core: "fold4",
        width: 12,
        shadeDeWidth: 1,
        slabExt: false,
      }),
    );
    expect(withoutExt).toContain("fn surfaceDEHitInfo(");
    expect(withoutExt).toContain("fn surfaceDEProbe(");
    expect(withoutExt).not.toContain("let segment");
    for (const marker of [
      "fcExt",
      "fnExt",
      "sExt",
      "imgExt",
      "chExt",
      "lbExt",
    ]) {
      expect(withoutExt).not.toContain(marker);
    }
    expect([...withoutExt.matchAll(/segmentRadius4\(/g)].length).toBe(1);
    const opens = [...withoutExt.matchAll(/\{/g)].length;
    const closes = [...withoutExt.matchAll(/\}/g)].length;
    expect(closes).toBe(opens);
  });

  it("threads the slab hit's own w into the radius color: slab shade updates info.sStar per level, noslab keeps the constructor's 0", () => {
    const withExt = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", core: "fold4", width: 12 }),
    );
    expect(withExt).toContain("info.sStar = segmentS4(lbQ, lbExt);");
    const withoutExt = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", core: "fold4", width: 12, slabExt: false }),
    );
    // The helper declaration survives (Tint DCEs it); no call site
    // remains, so sStar keeps the constructor's 0 and the shade entry's
    // hitW collapses to w0 — the slice plane, today's value exactly.
    expect([...withoutExt.matchAll(/segmentS4\(/g)].length).toBe(1);
    expect(withoutExt).toContain(
      "let hitW = params.w0 + hi.sStar * params.sliceHalfW;",
    );
  });
});

describe("surfaceDeKernelWgsl 4D fold-lens wrapper (lens)", () => {
  it("omitted and explicit lens:false stay byte-identical for both 4D cores, at either slabExt", () => {
    const cases: Partial<SurfaceGpuKernelOptions>[] = [
      { mode: "eval", core: "affine4" },
      { mode: "eval", core: "affine4", slabExt: false },
      { mode: "march", core: "fold4", width: 12 },
      { mode: "shade", core: "fold4", width: 12, shadeDeWidth: 1 },
      { mode: "shade", core: "fold4", width: 12, slabExt: false },
    ];
    for (const overrides of cases) {
      const omitted = surfaceDeKernelWgsl(kernelOpts(overrides));
      const explicit = surfaceDeKernelWgsl(
        kernelOpts({ ...overrides, lens: false }),
      );
      expect(explicit).toBe(omitted);
      expect(omitted).not.toContain("surfaceDECore");
      expect(omitted).not.toContain("lens4Params");
    }
  });

  it("compile-gates the appended 4D lens post and transports the slab extent through its linear inverse", () => {
    const absent = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", core: "fold4", lens: true }),
    );
    expect(
      surfaceDeKernelWgsl(
        kernelOpts({
          mode: "shade",
          core: "fold4",
          lens: true,
          lensPost: false,
        }),
      ),
    ).toBe(absent);
    expect(absent).not.toContain("lens4PostI0");

    const live = surfaceDeKernelWgsl(
      kernelOpts({
        mode: "shade",
        core: "fold4",
        lens: true,
        lensPost: true,
      }),
    );
    expect(live).toContain("lens4PostI0: vec4f");
    expect(live).toContain("fn lensUnpost4(v: vec4f)");
    expect(live).toContain("fn lensUnpostLinear4(v: vec4f)");
    expect(live).toContain("let pUnpost = lensUnpost4(p);");
    expect(live).toContain("let pUnpost = lensUnpost4(pq);");
    expect(live).toContain(
      "eu = lensUnpostLinear4(pExt) * params.lens4Params.y;",
    );
    expect(live).toContain("absW * params.lens4Fold.w * branchRd");
  });

  it("renames the core, hoists the VIEW LIFT into the wrapper, and declares the lens4 params block — for both 4D cores", () => {
    for (const core of ["affine4", "fold4"] as const) {
      const wgsl = surfaceDeKernelWgsl(kernelOpts({ core, lens: true }));
      // Exactly one renamed core and one public wrapper, wrapper last.
      expect(wgsl.split("fn surfaceDECore(").length).toBe(2);
      expect(wgsl.split("fn surfaceDE(").length).toBe(2);
      expect(wgsl.indexOf("fn surfaceDECore(")).toBeLessThan(
        wgsl.indexOf("fn surfaceDE("),
      );
      // The 4D deviation: the core takes the LIFTED 4D query (plus its
      // half-extent under a slab), and the wrapper does the one rotor
      // apply — so exactly one rotorInvApply4 of the incoming vec3f is
      // left in the value path, in the wrapper.
      expect(wgsl).toContain(
        "fn surfaceDECore(qIn: vec4f, qExt: vec4f, cutoff: f32, li: u32) -> f32 {",
      );
      expect(wgsl).toContain("fn surfaceDE(pIn: vec3f, cutoff: f32, li: u32)");
      expect(wgsl).toContain("let p = rotorInvApply4(vec4f(pIn, params.w0));");
      // …and that wrapper line is the ONLY lift left: the core reads its
      // query straight off the parameter.
      expect([...wgsl.matchAll(/rotorInvApply4\(vec4f\(pIn/g)].length).toBe(1);
      expect(wgsl).toContain("  var q = qIn;");
      // The appended params block, and NOT the 3D lens block.
      expect(wgsl).toContain("lens4Params: vec4f");
      expect(wgsl).toContain("lens4MR3: vec4f");
      expect(wgsl).not.toContain("lensParams: vec4f");
      // The 4D tail is still declared — a lensed 4D kernel needs both.
      expect(wgsl).toContain("rotorInvR0: vec4f");
      expect(wgsl).toContain("visRadius4: f32");
    }
  });

  it("sweeps the 4D branch fans (81/3/243, four-digit box code, b += 80u) — never 3D's 27/26", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ core: "affine4", lens: true }),
    );
    expect(wgsl).toContain("branchCount = 81u;");
    expect(wgsl).toContain("branchCount = 3u;");
    expect(wgsl).toContain("var branchCount = 243u;");
    expect(wgsl).toContain("(b % 81u) == 0u");
    expect(wgsl).toContain("s = b / 81u;");
    expect(wgsl).toContain("bb = b % 81u;");
    expect(wgsl).toContain("b += 80u;");
    expect(wgsl).toContain("let selW = bb / 27u;");
    expect(wgsl).not.toContain("branchCount = 27u;");
    expect(wgsl).not.toContain("b += 26u;");
  });

  it("floors the sweep on the FULL 4D visible radius, not the slice-adjusted march gate", () => {
    // params.visibleRadius carries the slice's shadow for this core
    // (packing contract); descendLens4's visible ball is the full 4D one,
    // so a wrapper reading the frozen slot would shrink its pin as w0
    // slides.
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ core: "affine4", lens: true }),
    );
    expect(wgsl).toContain(
      "let visBound = segmentRadius4(p, pExt) - params.visRadius4;",
    );
    expect(wgsl).not.toContain("- params.visibleRadius;");
    const noslab = surfaceDeKernelWgsl(
      kernelOpts({ core: "affine4", lens: true, slabExt: false }),
    );
    expect(noslab).toContain("let visBound = length(p) - params.visRadius4;");
  });

  it("hands the REFINED core the march-epsilon inner cutoff and the PLAIN core cutoff 0 — descendLens4's `refine ? innerCutoff : 0` seam", () => {
    const affine4 = surfaceDeKernelWgsl(
      kernelOpts({ core: "affine4", lens: true }),
    );
    expect(affine4).toContain("innerCutoff = min(best, cutoff) / factor;");
    expect(affine4).toContain("surfaceDECore(q, qExt, innerCutoff, li)");

    const fold4 = surfaceDeKernelWgsl(
      kernelOpts({ core: "fold4", lens: true, width: 12 }),
    );
    expect(fold4).toContain("surfaceDECore(q, qExt, 0.0, li)");
    expect(fold4).not.toContain("innerCutoff = min(best, cutoff) / factor;");
  });

  it("threads the slab segment through the branch transport under slabExt, and drops it entirely without", () => {
    const withExt = surfaceDeKernelWgsl(
      kernelOpts({ core: "fold4", lens: true, width: 12 }),
    );
    // u-space scaling, the boxfold branch's diag(+-1) transport, the
    // lens's linear part on the branch extent, and the segment radius in
    // place of every length.
    expect(withExt).toContain("eu = pExt * params.lens4Params.y;");
    expect(withExt).toContain("select(-eu.w, eu.w, selW == 0u),");
    expect(withExt).toContain("qExt = vec4f(");
    expect(withExt).toContain("let rq = segmentRadius4(q, qExt);");

    const withoutExt = surfaceDeKernelWgsl(
      kernelOpts({ core: "fold4", lens: true, width: 12, slabExt: false }),
    );
    expect(withoutExt).toContain("let rq = length(q);");
    expect(withoutExt).toContain("surfaceDECore(q, 0.0, li)");
    for (const marker of ["let segment", "pExt", "qExt", "preExt", "var eu"]) {
      expect(withoutExt).not.toContain(marker);
    }
  });

  it("keeps the wrapper out of the entry text — the 4D entries call surfaceDE exactly as without the lens", () => {
    for (const mode of ["eval", "march"] as const) {
      const plain = surfaceDeKernelWgsl(kernelOpts({ mode, core: "fold4" }));
      const lensed = surfaceDeKernelWgsl(
        kernelOpts({ mode, core: "fold4", lens: true }),
      );
      const entryCall =
        mode === "eval"
          ? "surfaceDE(queries[i].xyz, params.cutoff, li)"
          : "surfaceDE(ro + rd * t, eps, li)";
      expect(plain).toContain(entryCall);
      expect(lensed).toContain(entryCall);
    }
  });

  it("mode 'shade' renames the 4D hit-info behind its own argmin sweep, which hands the core the winning branch's lifted query", () => {
    for (const core of ["affine4", "fold4"] as const) {
      const wgsl = surfaceDeKernelWgsl(
        kernelOpts({ mode: "shade", core, lens: true }),
      );
      expect(wgsl.split("fn surfaceDEHitInfoCore(").length).toBe(2);
      expect(wgsl.split("fn surfaceDEHitInfo(").length).toBe(2);
      expect(wgsl).toContain(
        "fn surfaceDEHitInfoCore(qIn: vec4f, qExt: vec4f, li: u32)",
      );
      expect(wgsl).toContain("fn surfaceDEHitInfo(p: vec3f, li: u32)");
      // Shading conventions: zero-cutoff full-width core calls, one core
      // hit call on the argmin branch — the 3D wrapper's shape.
      expect(wgsl).toContain("surfaceDECore(q, qExt, 0.0, li)");
      expect(wgsl).toContain(
        "return surfaceDEHitInfoCore(bestQ, bestExt, li);",
      );
    }
    const noslab = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", core: "fold4", lens: true, slabExt: false }),
    );
    expect(noslab).toContain("return surfaceDEHitInfoCore(bestQ, li);");
  });

  it("fold4 shade with a probe width renames the probe body and gives the taps their own 4D lens sweep", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({
        mode: "shade",
        core: "fold4",
        lens: true,
        width: 12,
        shadeDeWidth: 1,
      }),
    );
    expect(wgsl.split("fn surfaceDEProbeCore(").length).toBe(2);
    expect(wgsl.split("fn surfaceDEProbe(").length).toBe(2);
    expect(wgsl).toContain(
      "fn surfaceDEProbeCore(qIn: vec4f, qExt: vec4f, cutoff: f32, li: u32)",
    );
    expect(wgsl).toContain("surfaceDEProbeCore(q, qExt, 0.0, li)");
    // The probe's own frontier narrows to the probe width, the main
    // descent keeps its own — one text, three names.
    expect(wgsl).toContain("var fcQ: array<vec4f, 1>;");
    expect(wgsl).toContain("var fcQ: array<vec4f, 12>;");

    const noProbe = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", core: "fold4", lens: true, width: 12 }),
    );
    expect(noProbe).not.toContain("surfaceDEProbe");
  });

  it("balances every brace across the lens matrix — the generated wrapper is one text per (core, mode, slabExt)", () => {
    for (const core of ["affine4", "fold4"] as const) {
      for (const mode of ["eval", "march", "shade"] as const) {
        for (const slabExt of [true, false]) {
          const wgsl = surfaceDeKernelWgsl(
            kernelOpts({ core, mode, slabExt, lens: true, width: 4 }),
          );
          expect([...wgsl.matchAll(/\}/g)].length).toBe(
            [...wgsl.matchAll(/\{/g)].length,
          );
          expect([...wgsl.matchAll(/\)/g)].length).toBe(
            [...wgsl.matchAll(/\(/g)].length,
          );
        }
      }
    }
  });

  it("still refuses a lensed ESCAPE kernel — that gate is unchanged by the 4D lift", () => {
    expect(() =>
      surfaceDeKernelWgsl(kernelOpts({ core: "escape", lens: true })),
    ).toThrow(/escape core cannot take a fold-final lens/);
  });
});

/** Every BOX-BRANCH DECODE the generated kernel carries, in emission
 * order. That block is the ~25 lines that turn a fold branch index `b`
 * into its per-axis preimage selectors (`selX`/`selY`/`selZ`, plus
 * `selW` one dimension up) and from them the `pre` preimage and the `dd`
 * distance fan the branch floor is built out of — the fold DE's own
 * correctness core, hand-copied once per arm because each sits inside a
 * different descent's loop body and WGSL has no way to share a fragment
 * of one.
 *
 * Anchored `var bb = b;` (the decode's first line) through
 * `let boxRd = length(dd);` (its last) — both appear exactly once per
 * copy and nowhere else in the module, so the extraction cannot slide.
 * Each block is then dedented by its own common indent: the copies sit
 * at four different nesting depths and are otherwise the same text, so a
 * UNIFORM per-line strip is the only normalization applied and any
 * difference in the code itself survives it. */
function boxBranchDecodes(wgsl: string): string[] {
  const START = "var bb = b;";
  const END = "let boxRd = length(dd);";
  const out: string[] = [];
  let at = 0;
  for (;;) {
    const hit = wgsl.indexOf(START, at);
    if (hit === -1) return out;
    const from = wgsl.lastIndexOf("\n", hit) + 1;
    const endHit = wgsl.indexOf(END, hit);
    if (endHit === -1) {
      throw new Error(`box-branch decode at ${hit} has no "${END}" after it`);
    }
    const to = wgsl.indexOf("\n", endHit);
    const lines = wgsl.slice(from, to).split("\n");
    const indent = Math.min(
      ...lines
        .filter((line) => line.trim().length > 0)
        .map((line) => line.length - line.trimStart().length),
    );
    out.push(lines.map((line) => line.slice(indent)).join("\n"));
    at = to;
  }
}

/** Drop whole-line `//` comments, leaving the code. Used ONLY on the 4D
 * copies, whose slab sub-block carries a prose paragraph in two
 * of the four arms and none in the other two — see the pair of tests
 * below, the second of which shows the code underneath is identical. */
function withoutCommentLines(block: string): string {
  return block
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("//"))
    .join("\n");
}

describe("box-branch decode duplication", () => {
  it("emits the 3D box-branch decode character for character in all eight places a fold or lens kernel carries one, so a branch fix landing in one arm and not the others cannot ship", () => {
    // Six from the fold shade kernel — the width-`width` descent, its
    // narrow shading probe, the hit-info descent, and the three lens
    // sweeps wrapped around them — plus two from the affine lens kernel,
    // whose ladder core folds nothing but whose lens wrappers decode the
    // final transform's own branches.
    const copies = [
      ...boxBranchDecodes(
        surfaceDeKernelWgsl(
          kernelOpts({
            mode: "shade",
            core: "fold",
            lens: true,
            shadeDeWidth: 1,
          }),
        ),
      ),
      ...boxBranchDecodes(
        surfaceDeKernelWgsl(
          kernelOpts({ mode: "shade", core: "affine", lens: true }),
        ),
      ),
    ];
    expect(copies).toHaveLength(8);
    for (const [i, copy] of copies.entries()) {
      expect(copy, `copy ${String(i)}`).toBe(copies[0]);
    }
    // The extracted text is the whole decode, not a prefix that any two
    // blocks opening `var bb = b;` would match.
    expect(copies[0]).toContain("bb = b % 27u;");
    expect(copies[0]).toContain("let selZ = bb / 9u;");
    expect(copies[0]).toContain(
      "select(select(pre2.x, pre1.x, selX == 1u), pre0.x, selX == 0u),",
    );
    expect(copies[0]).toContain("max(dUp.z, dDn.z),");
    expect(copies[0].split("\n")).toHaveLength(30);
  });

  it("emits the 4D box-branch decode character for character in all eight places, once the slab sub-block's commentary is set aside", () => {
    // The 4D twins of the same eight arms. Only the slab's
    // `preExt` sign fan differs between them in the shipped text, and
    // only in its COMMENT — the next test is the proof of that.
    const copies = [
      ...boxBranchDecodes(
        surfaceDeKernelWgsl(
          kernelOpts({
            mode: "shade",
            core: "fold4",
            lens: true,
            shadeDeWidth: 1,
          }),
        ),
      ),
      ...boxBranchDecodes(
        surfaceDeKernelWgsl(
          kernelOpts({ mode: "shade", core: "affine4", lens: true }),
        ),
      ),
    ].map(withoutCommentLines);
    expect(copies).toHaveLength(8);
    for (const [i, copy] of copies.entries()) {
      expect(copy, `copy ${String(i)}`).toBe(copies[0]);
    }
    expect(copies[0]).toContain("bb = b % 81u;");
    expect(copies[0]).toContain("let selW = bb / 27u;");
    expect(copies[0]).toContain(
      "select(select(pre2.w, pre1.w, selW == 1u), pre0.w, selW == 0u),",
    );
    // The slab's own reflection fan rides inside the decode and is
    // pinned with it.
    expect(copies[0]).toContain("select(-eu.w, eu.w, selW == 0u),");
  });

  it("emits the 4D decode character for character WITH its comments once the slab is off, which is what makes the strip above a comment strip and not a code one", () => {
    // slabExt: false drops the `preExt` sub-block wholesale (the
    // register-pressure probe's leg), and with it the only text the four
    // 4D arms disagree
    // about. Nothing is normalized here beyond the shared dedent.
    const copies = [
      ...boxBranchDecodes(
        surfaceDeKernelWgsl(
          kernelOpts({
            mode: "shade",
            core: "fold4",
            lens: true,
            shadeDeWidth: 1,
            slabExt: false,
          }),
        ),
      ),
      ...boxBranchDecodes(
        surfaceDeKernelWgsl(
          kernelOpts({
            mode: "shade",
            core: "affine4",
            lens: true,
            slabExt: false,
          }),
        ),
      ),
    ];
    expect(copies).toHaveLength(8);
    for (const [i, copy] of copies.entries()) {
      expect(copy, `copy ${String(i)}`).toBe(copies[0]);
    }
    expect(copies[0]).not.toContain("preExt");
  });

  it("counts the box-branch decode in every kernel arm that can carry one, so a new copy has to be pinned here deliberately rather than shipping unwatched", () => {
    // The census the two identity tests are read against: which arm
    // emits how many. A copy added to an arm (or a refactor that shares
    // one away) moves a row here and forces the author to say so.
    const census: [Partial<SurfaceGpuKernelOptions>, number][] = [
      // 3D: the fold frontier alone, then each thing that wraps it.
      [{ mode: "eval", core: "fold" }, 1],
      [{ mode: "march", core: "fold" }, 1],
      [{ mode: "shade", core: "fold" }, 2],
      [{ mode: "shade", core: "fold", shadeDeWidth: 1 }, 3],
      [{ mode: "shade", core: "fold", lens: true, shadeDeWidth: 1 }, 6],
      [{ mode: "shade", core: "affine", lens: true }, 2],
      // Cores with no fold branch enumeration decode nothing — the
      // affine ladder, and both forward orbits.
      [{ mode: "shade", core: "affine" }, 0],
      [{ mode: "shade", core: "escape" }, 0],
      [{ mode: "shade", core: "bulb" }, 0],
      // 4D: the same shape one dimension up.
      [{ mode: "eval", core: "fold4" }, 1],
      [{ mode: "march", core: "fold4" }, 1],
      [{ mode: "shade", core: "fold4" }, 2],
      [{ mode: "shade", core: "fold4", shadeDeWidth: 1 }, 3],
      [{ mode: "shade", core: "fold4", lens: true, shadeDeWidth: 1 }, 6],
      [{ mode: "shade", core: "affine4", lens: true }, 2],
      [{ mode: "shade", core: "affine4" }, 0],
      [{ mode: "shade", core: "escape4" }, 0],
    ];
    for (const [overrides, expected] of census) {
      const wgsl = surfaceDeKernelWgsl(kernelOpts(overrides));
      expect(boxBranchDecodes(wgsl).length, JSON.stringify(overrides)).toBe(
        expected,
      );
    }
  });
});

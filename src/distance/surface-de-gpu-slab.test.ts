import { surfaceDeKernelWgsl } from "./surface-de-gpu";
import { kernelOpts } from "./surface-de-gpu.fixture";
import { resolveTiling } from "../shape/tiling";
import { SLAB_COVER_PIECES } from "./surface-de-4d";
import type { SurfaceGpuKernelOptions } from "./surface-de-gpu-options";
import { GEAR_SHAPE } from "../shape/shapes";

describe("surfaceDeKernelWgsl nonlinear slab cover (slabCover)", () => {
  it("defaults off: omitted and explicit false produce identical source for every core and mode", () => {
    for (const core of [
      "fold",
      "affine",
      "escape",
      "affine4",
      "fold4",
      "bulb",
      "escape4",
    ] as const) {
      for (const mode of ["eval", "march", "shade"] as const) {
        const omitted = surfaceDeKernelWgsl(kernelOpts({ core, mode }));
        const explicit = surfaceDeKernelWgsl(
          kernelOpts({ core, mode, slabCover: false }),
        );
        expect(explicit).toBe(omitted);
      }
    }
  });

  it("is structurally inert outside the 4D descent cores, but changes both of them", () => {
    for (const core of [
      "fold",
      "affine",
      "escape",
      "bulb",
      "escape4",
    ] as const) {
      const base = surfaceDeKernelWgsl(kernelOpts({ core }));
      const withCover = surfaceDeKernelWgsl(
        kernelOpts({ core, slabCover: true }),
      );
      expect(withCover).toBe(base);
    }
    for (const core of ["affine4", "fold4"] as const) {
      const base = surfaceDeKernelWgsl(kernelOpts({ core }));
      const withCover = surfaceDeKernelWgsl(
        kernelOpts({ core, slabCover: true }),
      );
      expect(withCover).not.toBe(base);
    }
  });

  it("requires slabExt — a cover kernel with the ext machinery off is a contradiction, not a configuration", () => {
    for (const core of ["affine4", "fold4"] as const) {
      expect(() =>
        surfaceDeKernelWgsl(
          kernelOpts({ core, slabExt: false, slabCover: true }),
        ),
      ).toThrow(/slabCover requires slabExt/);
    }
  });

  it("refuses the lattice composition loudly — its walls need their own crossing enumeration, and the finite groups' root table is not that", () => {
    expect(() =>
      surfaceDeKernelWgsl(
        kernelOpts({
          core: "affine4",
          slabCover: true,
          tiling: resolveTiling(
            {
              kind: "lattice",
              cellScale: 1,
            },
            1,
          ),
        }),
      ),
    ).toThrow(/slabCover\+lattice/);
  });

  it("renames the composed body and owns the public name with a complete midpoint cover", () => {
    expect(SLAB_COVER_PIECES).toBe(16);
    for (const core of ["affine4", "fold4"] as const) {
      for (const mode of ["eval", "march", "shade"] as const) {
        const source = surfaceDeKernelWgsl(
          kernelOpts({ mode, core, slabCover: true }),
        );
        // The composed body is the POINT estimator, behind an external
        // lift the wrapper owns.
        expect(source).toContain(
          "fn surfaceDECovered(qIn: vec4f, cutoff: f32, li: u32) -> f32 {",
        );
        expect(source).toContain(
          "fn surfaceDE(pIn: vec3f, cutoff: f32, li: u32) -> f32 {",
        );
        expect(source).toContain(
          "let q0 = rotorInvApply4(vec4f(pIn, params.w0));",
        );
        expect(source).toContain("return surfaceDECovered(q0, cutoff, li);");
        expect(source).toContain(
          "let e = rotorInvWCol4() * params.sliceHalfW;",
        );
        expect(source).toContain("let halfPiece = length(e) * 0.0625;");
        expect(source).toContain(
          "let innerCutoff = select(0.0, cutoff + halfPiece, cutoff > 0.0);",
        );
        expect(source).toContain("for (var i = 0u; i < 16u; i++) {");
        // The march also keeps WHICH sample won, so it spells the min out.
        expect(source).toContain(
          mode === "march"
            ? "let d = surfaceDECovered(q0 + s * e, innerCutoff, li) - halfPiece;\n    if (d < bound) {\n      bound = d;\n      slabWinS = s;\n    }"
            : "bound = min(bound, surfaceDECovered(q0 + s * e, innerCutoff, li) - halfPiece);",
        );
        expect(source).toContain("return max(bound, 0.0);");
      }
    }
  });

  it("keeps the covered descent free of the half-extent registers — every sample is a point query", () => {
    const covered = surfaceDeKernelWgsl(
      kernelOpts({ core: "affine4", slabCover: true }),
    );
    const noslab = surfaceDeKernelWgsl(
      kernelOpts({ core: "affine4", slabExt: false }),
    );
    expect(covered).not.toContain("aExt");
    expect(covered).not.toContain("imgExt");
    expect(covered).not.toContain("qExt");
    // The covered body IS the noslab body behind a renamed declaration
    // plus the external lift, so the slab helpers survive declared-only.
    expect(covered).toContain("fn segmentRadius4(");
    expect(noslab).toContain("fn segmentRadius4(");
  });

  it("hands the winning sample from the march to shade through the hit's free state lane", () => {
    for (const core of ["affine4", "fold4"] as const) {
      const march = surfaceDeKernelWgsl(
        kernelOpts({ mode: "march", core, slabCover: true }),
      );
      // After the diagnostic distance, so the hit's lane holds the sample.
      const stored = march.indexOf("st.w = slabWinS;");
      expect(stored).toBeGreaterThan(march.indexOf("st.w = d;"));
      expect(stored).toBeLessThan(march.indexOf("states[ray] = st;", stored));
      for (const lighting of [false, true]) {
        const shade = surfaceDeKernelWgsl(
          kernelOpts({ mode: "shade", core, slabCover: true, lighting }),
        );
        // Seeded before the first reader, the hit-info call.
        expect(shade).toContain(
          "slabWinS = st.w;\n  slabWinPad = length(rotorInvWCol4()) * params.sliceHalfW * 0.0625;\n  let hi = surfaceDEHitInfo(pos, li);",
        );
        // Shade only ever reads the sample: its own full-cover queries
        // (authored-light visibility) must not move it under the taps.
        expect(shade.split("slabWinS = ").length).toBe(2);
      }
    }
  });

  it("keeps the last distance in that lane for every kernel without the cover", () => {
    for (const core of ["affine4", "fold4"] as const) {
      const march = surfaceDeKernelWgsl(kernelOpts({ mode: "march", core }));
      expect(march).toContain("st.w = d;");
      expect(march).not.toContain("slabWinS");
    }
  });

  it("attributes the hit at the winning sample in ONE descent: sStar becomes s_i, and the no-lens pattern source is recomputed there", () => {
    for (const core of ["affine4", "fold4"] as const) {
      const source = surfaceDeKernelWgsl(
        kernelOpts({ mode: "shade", core, slabCover: true, pattern: true }),
      );
      expect(source).toContain(
        "fn surfaceDEHitInfoCovered(qIn: vec4f, li: u32) -> SurfaceHitInfo {",
      );
      const start = source.indexOf("fn surfaceDEHitInfo(pIn: vec3f");
      const body = source.slice(start, source.indexOf("\n}", start));
      expect(body).toContain(
        "let qWin = q0 + slabWinS * e;\n  slabWinPad = length(e) * 0.0625;\n  var hi = surfaceDEHitInfoCovered(qWin, li);",
      );
      expect(body).toContain("hi.sStar = slabWinS;");
      expect(body).toContain(
        "hi.source4 = finalApply4(rotorInvApply4(vec4f(pIn, params.w0 + slabWinS * params.sliceHalfW)));",
      );
      // No sample loop: the march already paid for the search.
      expect(body).not.toContain("for (");
    }
  });

  it("overwrites sStar with the piece parameter under a fold-final lens too, keeping the covered lens's own branch source", () => {
    const source = surfaceDeKernelWgsl(
      kernelOpts({
        mode: "shade",
        core: "fold4",
        width: 12,
        slabCover: true,
        lens: true,
        pattern: true,
      }),
    );
    expect(source).toContain(
      "fn surfaceDECovered(qIn: vec4f, cutoff: f32, li: u32) -> f32 {",
    );
    expect(source).toContain("let p = qIn;");
    expect(source).not.toContain("pExt");
    expect(source).toContain("hi.sStar = slabWinS;");
    // The covered lens hit wrapper resolved the winning branch tuple into
    // source4; the cover wrapper must NOT clobber it with a world point.
    expect(source).not.toContain(
      "hi.source4 = finalApply4(rotorInvApply4(vec4f(pIn,",
    );
    expect(source).toContain("hi.source4 = bestQ;");
  });

  it("lights a fold4 cover hit from the winning sample's own level set, over the width-1 point body", () => {
    const source = surfaceDeKernelWgsl(
      kernelOpts({
        mode: "shade",
        core: "fold4",
        width: 12,
        shadeDeWidth: 1,
        slabCover: true,
      }),
    );
    expect(source).toContain("fn surfaceDEProbeCovered(");
    const start = source.indexOf(
      "fn surfaceDEProbe(pIn: vec3f, cutoff: f32, li: u32) -> f32 {",
    );
    expect(start).toBeGreaterThan(0);
    const body = source.slice(start, source.indexOf("\n}", start));
    // The marched surface is `DE(mid_i) = halfPiece` at the winning sample,
    // so this is ~0 at the hit with the surface's slope there. Subtracting
    // the WHOLE half-extent instead reads 0 at every tap and loses the
    // normal; clamping at 0 loses the taps that land inside.
    expect(body).toContain(
      "return surfaceDEProbeCovered(q0 + slabWinS * e, innerCutoff, li) - slabWinPad;",
    );
    // The width-1 body can read less than the piece radius where the full
    // one stopped the march: the pad never exceeds its own reading there,
    // or a shadow ray starts below zero and the pixel goes black.
    expect(source).toContain(
      "slabWinPad = min(length(e) * 0.0625, surfaceDEProbeCovered(qWin, 0.0, li));",
    );
    expect(body).not.toContain("max(");
    expect(body).not.toContain("for (");
    expect(source).toContain("return surfaceDEProbeCovered(q0, cutoff, li);");
    // The taps actually route there.
    expect(source).toContain("surfaceDEProbe(sp, 0.0, li)");
  });

  it("covers the whole slab for the FLOOR's taps, which have no hit to take a sample from", () => {
    for (const tiling of [null, resolveTiling({ group: "a4" })!]) {
      const source = surfaceDeKernelWgsl(
        kernelOpts({
          mode: "shade",
          core: "fold4",
          width: 12,
          shadeDeWidth: 1,
          slabCover: true,
          groundPlane: true,
          ...(tiling ? { tiling } : {}),
        }),
      );
      const floor = source.slice(
        source.indexOf("fn shadeGroundPlane("),
        source.indexOf("\n}", source.indexOf("fn shadeGroundPlane(")),
      );
      expect(floor).toContain("surfaceDEFloorProbe(sp, 0.0, li)");
      expect(floor).not.toContain("surfaceDEProbe(");
      const start = source.indexOf("fn surfaceDEFloorProbe(");
      const body = source.slice(start, source.indexOf("\n}", start));
      expect(body).toContain("for (var i = 0u; i < 4u; i++) {");
      expect(body).toContain("let halfPiece = length(e) * 0.25;");
      // The hit's winning sample means nothing here.
      expect(body).not.toContain("slabWin");
    }
  });

  it("keeps the winning sample with the winning TERM of a balloon union", () => {
    const march = surfaceDeKernelWgsl(
      kernelOpts({
        mode: "march",
        core: "fold4",
        slabCover: true,
        balloon: true,
      }),
    );
    // Both terms run the cover and each leaves its own sample behind; the
    // shell runs last, so the fractal's is restored when the fractal won.
    expect(march).toContain("let winF = slabWinS;");
    expect(march).toContain("if (dF <= dS) {\n    slabWinS = winF;\n  }");
    const shade = surfaceDeKernelWgsl(
      kernelOpts({
        mode: "shade",
        core: "affine4",
        slabCover: true,
        balloon: true,
      }),
    );
    // Which term the hit is on is one probe each, not a whole cover each.
    expect(shade).toContain("let dF = surfaceDEProbeFractal(p, 0.0, li);");
  });

  it("lights an affine4 cover hit the same way — the ladder has no width-1 body, so it probes the refined one once", () => {
    const source = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", core: "affine4", slabCover: true }),
    );
    expect(source).toContain(
      "fn surfaceDEProbe(pIn: vec3f, cutoff: f32, li: u32) -> f32 {",
    );
    expect(source).toContain(
      "return surfaceDECovered(q0 + slabWinS * e, innerCutoff, li) - slabWinPad;",
    );
    // Its taps run the body that marched, so the piece radius is exact.
    expect(source).toContain("slabWinPad = length(e) * 0.0625;");
    expect(source).toContain("surfaceDEProbe(sp, 0.0, li)");
  });

  it("emits no covered probe outside shade mode — eval/march taps never exist", () => {
    for (const mode of ["eval", "march"] as const) {
      const source = surfaceDeKernelWgsl(
        kernelOpts({ mode, core: "affine4", slabCover: true }),
      );
      expect(source).not.toContain("fn surfaceDEProbe(");
    }
  });

  it("skips decided fold runs for point queries and preserves exact segment traversal", () => {
    const skip = "skipRun";
    for (const mode of ["eval", "march", "shade"] as const) {
      for (const lens of [false, true]) {
        const emit = (overrides: Partial<SurfaceGpuKernelOptions>) =>
          surfaceDeKernelWgsl(kernelOpts({ mode, lens, ...overrides }));
        expect(emit({ core: "fold4", slabCover: true })).toContain(skip);
        expect(emit({ core: "fold4", slabExt: false })).toContain(skip);
        const segment = emit({ core: "fold4" });
        expect(segment).toContain(
          "if (kind != 2u && !fanSquare && !segment) {",
        );
        expect(segment).toContain(
          "if ((kind == 1u || kind == 3u) && !segment) {",
        );
        expect(emit({ core: "affine4", slabCover: true })).not.toContain(skip);
        expect(emit({ core: "fold" })).toContain(skip);
      }
    }
  });

  it("prices a scheduled cover's branch runs against each level's own ball, like the loop they skip", () => {
    const source = surfaceDeKernelWgsl(
      kernelOpts({
        core: "fold4",
        slabCover: true,
        schedule: { mapCount: 2, scheduleMapCount: 1 },
      }),
    );
    expect(source).toContain("let levelR = scheduleBound(depth + 1u).w;");
    expect(source).toContain(
      "let levelEscape = scheduleEscapeRadius(depth + 1u);",
    );
  });

  it("balances every brace under every cover composition, lens included", () => {
    for (const core of ["affine4", "fold4"] as const) {
      for (const mode of ["eval", "march", "shade"] as const) {
        for (const lens of [false, true]) {
          for (const pattern of [false, true]) {
            const source = surfaceDeKernelWgsl(
              kernelOpts({ mode, core, slabCover: true, lens, pattern }),
            );
            const opens = [...source.matchAll(/\{/g)].length;
            const closes = [...source.matchAll(/\}/g)].length;
            expect(closes).toBe(opens);
          }
        }
      }
    }
  });
});

describe("surfaceDeKernelWgsl finite tiling wall split (tiling × slabExt)", () => {
  const f4 = resolveTiling({ group: "f4" })!;
  const a4 = resolveTiling({ group: "a4" })!;
  const f4Clipped = resolveTiling({ group: "f4", clip: GEAR_SHAPE })!;

  it("keeps the point wrapper wherever the split cannot fire", () => {
    // slabExt off: the register-pressure probe's tiling wrapper stays the
    // point composition, and no walls or cut enumerator exist.
    const noslab = surfaceDeKernelWgsl(
      kernelOpts({ core: "affine4", tiling: f4, slabExt: false }),
    );
    expect(noslab).toContain(
      "let folded = tilingFold(rotorInvApply4(vec4f(pIn, params.w0)));",
    );
    expect(noslab).not.toContain("var<private> tilingWalls");
    expect(noslab).not.toContain("fn tilingSlabCuts(");
    expect(noslab).not.toContain("tilingSlabCuts(q0, e, &cuts)");
    // 3D cores have no slab concept at all: the point wrapper only.
    for (const core of ["affine", "fold", "escape", "bulb"] as const) {
      const source = surfaceDeKernelWgsl(
        kernelOpts({ core, tiling: resolveTiling({ group: "b3" })! }),
      );
      expect(source).toContain("let folded = tilingFold(pIn);");
      expect(source).not.toContain("var<private> tilingWalls");
    }
    // escape4 is 4D but forward: no ext register, point wrapper only.
    const escape4 = surfaceDeKernelWgsl(
      kernelOpts({ core: "escape4", tiling: f4 }),
    );
    expect(escape4).toContain("let folded = tilingFold(liftEscape4(pIn));");
    expect(escape4).not.toContain("var<private> tilingWalls");
  });

  it("bakes the group's wall table and cut enumerator beside the composed wrapper only", () => {
    const f4Source = surfaceDeKernelWgsl(
      kernelOpts({ core: "affine4", tiling: f4 }),
    );
    expect(f4Source).toContain(
      "var<private> tilingWalls: array<vec4f, 24> = array<vec4f, 24>(",
    );
    expect(f4Source).toContain(
      "fn tilingSlabCuts(q0: vec4f, e: vec4f, cuts: ptr<function, array<f32, 26>>) -> u32 {",
    );
    const a4Source = surfaceDeKernelWgsl(
      kernelOpts({ core: "fold4", tiling: a4 }),
    );
    expect(a4Source).toContain(
      "var<private> tilingWalls: array<vec4f, 10> = array<vec4f, 10>(",
    );
    expect(a4Source).toContain(
      "fn tilingSlabCuts(q0: vec4f, e: vec4f, cuts: ptr<function, array<f32, 12>>) -> u32 {",
    );
    // Absent tiling emits neither.
    expect(surfaceDeKernelWgsl(kernelOpts({ core: "affine4" }))).not.toContain(
      "tilingWalls",
    );
  });

  it("composes the split around the untouched point wrapper: zero thickness stays the point call, live slabs run the piece loop", () => {
    for (const core of ["affine4", "fold4"] as const) {
      const source = surfaceDeKernelWgsl(
        kernelOpts({ core, mode: "shade", tiling: f4Clipped }),
      );
      // The point path is the pre-split wrapper's own body.
      expect(source).toContain(
        "let q0 = rotorInvApply4(vec4f(pIn, params.w0));",
      );
      expect(source).toContain(
        "if (params.sliceHalfW <= 0.0) {\n    let folded = tilingFold(q0);",
      );
      expect(source).toContain(
        "let inner = surfaceDETilingCore(folded.point, vec4f(0.0), cutoff, li);",
      );
      expect(source).toContain(
        "return max(inner, tilingClipSdf(folded.point.xyz));",
      );
      // The live-slab path: cut list, piece loop, per-piece core call at
      // the lifted cutoff, and the per-piece clip intersection.
      expect(source).toContain(
        "var cuts: array<f32, 26>;\n  let cutCount = tilingSlabCuts(q0, e, &cuts);",
      );
      expect(source).toContain("let e = rotorInvWCol4() * params.sliceHalfW;");
      expect(source).toContain("let fa = tilingFold(q0 + s0 * e);");
      expect(source).toContain("let fb = tilingFold(q0 + s1 * e);");
      expect(source).toContain("let ext = 0.5 * (fb.point - fa.point);");
      expect(source).toContain("let mid = 0.5 * (fa.point + fb.point);");
      expect(source).toContain("let halfLen = length(ext);");
      expect(source).toContain(
        "let inner = surfaceDETilingCore(mid, ext, cutoff, li);",
      );
      expect(source).toContain(
        "let pieceBound = max(inner, tilingClipSdf(mid.xyz) - halfLen);",
      );
      expect(source).toContain("return max(bound, 0.0);");
    }
    // No clip: the per-piece term is the bare inner value.
    const plain = surfaceDeKernelWgsl(
      kernelOpts({ core: "affine4", tiling: f4 }),
    );
    expect(plain).toContain("let pieceBound = inner;");
    expect(plain).not.toContain("tilingClipSdf(mid.xyz)");
  });

  it("attributes the hit at the VALUE-argmin piece and remaps its sStar into the original slab coordinate", () => {
    for (const core of ["affine4", "fold4"] as const) {
      const source = surfaceDeKernelWgsl(
        kernelOpts({ mode: "shade", core, tiling: f4Clipped }),
      );
      expect(source).toContain(
        "var pieceBound = surfaceDETilingCore(mid, ext, 0.0, li);",
      );
      expect(source).toContain(
        "pieceBound = max(pieceBound, tilingClipSdf(mid.xyz) - halfLen);",
      );
      expect(source).toContain("if (pieceBound < bestD) {");
      expect(source).toContain(
        "var info = surfaceDEHitInfoTilingCore(bestMid, bestExt, li);",
      );
      expect(source).toContain("let sLocal = info.sStar;");
      expect(source).toContain(
        "info.tilingPoint = bestMid + sLocal * bestExt;",
      );
      expect(source).toContain(
        "info.sStar = bestStart + (sLocal + 1.0) * 0.5 * (bestEnd - bestStart);",
      );
      // The zero-thickness point path is the shipped attribution.
      expect(source).toContain(
        "var info = surfaceDEHitInfoTilingCore(folded.point, vec4f(0.0), li);",
      );
      expect(source).toContain("info.tilingPoint = folded.point;");
    }
  });

  it("gives the shade probe the identical split, renamed one level out", () => {
    const source = surfaceDeKernelWgsl(
      kernelOpts({
        mode: "shade",
        core: "fold4",
        tiling: f4,
        shadeDeWidth: 1,
      }),
    );
    expect(source).toContain(
      "fn surfaceDEProbe(pIn: vec3f, cutoff: f32, li: u32) -> f32 {",
    );
    const probeStart = source.indexOf("fn surfaceDEProbe(pIn: vec3f");
    const probeBody = source.slice(probeStart, probeStart + 2400);
    expect(probeBody).toContain("tilingSlabCuts(q0, e, &cuts)");
    expect(probeBody).toContain(
      "surfaceDEProbeTilingCore(mid, ext, cutoff, li)",
    );
    expect(probeBody).toContain("let fa = tilingFold(q0 + s0 * e);");
  });

  it("balances every brace under every split composition, lens and clip included", () => {
    for (const core of ["affine4", "fold4"] as const) {
      for (const mode of ["eval", "march", "shade"] as const) {
        for (const lens of [false, true]) {
          for (const tiling of [f4, f4Clipped]) {
            const source = surfaceDeKernelWgsl(
              kernelOpts({ mode, core, lens, tiling }),
            );
            const opens = [...source.matchAll(/\{/g)].length;
            const closes = [...source.matchAll(/\}/g)].length;
            expect(closes).toBe(opens);
          }
        }
      }
    }
  });
});

describe("surfaceDeKernelWgsl split-plus-cover (tiling × slabCover)", () => {
  const a4 = resolveTiling({ group: "a4" })!;
  const a4Clipped = resolveTiling({ group: "a4", clip: GEAR_SHAPE })!;

  it("composes the split's piece loop around the COVERED point body: no segment machinery, no surfaceDETilingCore", () => {
    for (const core of ["affine4", "fold4"] as const) {
      const source = surfaceDeKernelWgsl(
        kernelOpts({ core, mode: "shade", tiling: a4, slabCover: true }),
      );
      // The body is the POINT estimator renamed by the cover flow — no
      // half-extent registers anywhere.
      expect(source).toContain(
        "fn surfaceDECovered(qIn: vec4f, cutoff: f32, li: u32) -> f32 {",
      );
      expect(source).not.toContain("qExt");
      expect(source).not.toContain("aExt");
      // The piece loop mirrors the exact-split wrapper's cut/fold/piece
      // arithmetic term for term, then covers the piece.
      expect(source).toContain(
        "var cuts: array<f32, 12>;\n  let cutCount = tilingSlabCuts(q0, e, &cuts);",
      );
      expect(source).toContain("let fa = tilingFold(q0 + s0 * e);");
      expect(source).toContain("let fb = tilingFold(q0 + s1 * e);");
      expect(source).toContain("let ext = 0.5 * (fb.point - fa.point);");
      expect(source).toContain("let halfPiece = halfLen * 0.0625;");
      expect(source).toContain(
        "let innerCutoff = select(0.0, cutoff + halfPiece, cutoff > 0.0);",
      );
      expect(source).toContain(
        "coverBound = min(coverBound, surfaceDECovered(mid + s * ext, innerCutoff, li) - halfPiece);",
      );
      expect(source).toContain("let pieceBound = coverBound;");
      expect(source).toContain("return max(bound, 0.0);");
      // The zero-thickness branch is the tiled POINT kernel's own
      // composition — fold once, point body, raw value (no clamp).
      expect(source).toContain(
        "let inner = surfaceDECovered(folded.point, cutoff, li);\n    return inner;",
      );
      // No segment-machinery wrapper may exist beside it.
      expect(source).not.toContain("fn surfaceDETilingCore(");
    }
  });

  it("intersects the clip PER PIECE, at one segment parameter", () => {
    const source = surfaceDeKernelWgsl(
      kernelOpts({
        core: "affine4",
        mode: "shade",
        tiling: a4Clipped,
        slabCover: true,
      }),
    );
    expect(source).toContain(
      "let pieceBound = max(coverBound, tilingClipSdf(mid.xyz) - halfLen);",
    );
    expect(source).toContain(
      "let inner = surfaceDECovered(folded.point, cutoff, li);\n    return max(inner, tilingClipSdf(folded.point.xyz));",
    );
  });

  it("marches with the winning sample in the ORIGINAL slab coordinate, remapped through its wall piece", () => {
    const source = surfaceDeKernelWgsl(
      kernelOpts({
        mode: "march",
        core: "affine4",
        tiling: a4Clipped,
        slabCover: true,
      }),
    );
    expect(source).toContain(
      "if (pieceBound < bound) {\n      bound = pieceBound;\n      slabWinS = s0 + (coverS + 1.0) * 0.5 * (s1 - s0);\n    }",
    );
    expect(source).toContain("st.w = slabWinS;");
  });

  it("attributes the hit at the folded winning sample in one descent, and latches its wall piece", () => {
    for (const core of ["affine4", "fold4"] as const) {
      const source = surfaceDeKernelWgsl(
        kernelOpts({
          mode: "shade",
          core,
          tiling: a4Clipped,
          slabCover: true,
          pattern: true,
        }),
      );
      expect(source).toContain(
        "fn surfaceDEHitInfoCovered(qIn: vec4f, li: u32) -> SurfaceHitInfo {",
      );
      const start = source.indexOf("fn surfaceDEHitInfo(p: vec3f");
      const body = source.slice(start, source.indexOf("\n}", start));
      expect(body).toContain(
        "let folded = tilingFold(rawTilingPoint + slabWinS * e);",
      );
      expect(body).toContain(
        "var info = surfaceDEHitInfoCovered(folded.point, li);",
      );
      // The wall piece is latched before the pad that is cut from it.
      expect(body.indexOf("slabWinHalf = ")).toBeLessThan(
        body.lastIndexOf("slabWinPad = "),
      );
      expect(body).toContain("info.tilingPoint = folded.point;");
      expect(body).toContain("info.sStar = slabWinS;");
      expect(body).toContain(
        "slabWinMid = 0.5 * (cuts[k] + cuts[k + 1u]);\n      slabWinHalf = 0.5 * (cuts[k + 1u] - cuts[k]) * length(e);",
      );
      // The march already paid for the search over samples.
      expect(body).not.toContain("surfaceDECovered(");
      // Tiled sessions read tilingPoint for the pattern frame — source4
      // stays the covered body's own resolution (no clobber).
      expect(source).not.toContain(
        "hi.source4 = finalApply4(rotorInvApply4(vec4f(pIn,",
      );
    }
  });

  it("lights a tiled cover hit from the folded winning sample, less ITS wall piece's radius", () => {
    for (const core of ["affine4", "fold4"] as const) {
      const source = surfaceDeKernelWgsl(
        kernelOpts({
          mode: "shade",
          core,
          tiling: a4,
          slabCover: true,
          ...(core === "fold4" ? { width: 12, shadeDeWidth: 1 } : {}),
        }),
      );
      // The taps route there.
      expect(source).toContain("surfaceDEProbe(sp, 0.0, li)");
      const start = source.indexOf(
        "fn surfaceDEProbe(pIn: vec3f, cutoff: f32, li: u32) -> f32 {",
      );
      const probeBody = source.slice(start, source.indexOf("\n}", start));
      // One sample: no cut list, no loop.
      expect(probeBody).not.toContain("tilingSlabCuts(");
      expect(probeBody).not.toContain("loop {");
      expect(probeBody).toContain(
        "let folded = tilingFold(q0 + slabWinS * e);",
      );
      // The probe body is the covered point body (width-1 where the fold
      // frontier has one).
      const point =
        core === "fold4" ? "surfaceDEProbeCovered" : "surfaceDECovered";
      expect(probeBody).toContain(
        `let inner = ${point}(folded.point, innerCutoff, li) - slabWinPad;\n  return inner;`,
      );
      expect(source).toContain(
        core === "fold4"
          ? "slabWinPad = min(slabWinHalf * 0.0625, surfaceDEProbeCovered(folded.point, 0.0, li));"
          : "slabWinPad = slabWinHalf * 0.0625;",
      );
      // Zero thickness: the plain tiled point probe, raw value.
      expect(probeBody).toContain(
        `let inner = ${point}(folded.point, cutoff, li);\n    return inner;`,
      );
    }
  });

  it("gives the tiled probe the clip where the value wrapper intersects it: the wall piece's own midpoint", () => {
    const source = surfaceDeKernelWgsl(
      kernelOpts({
        mode: "shade",
        core: "affine4",
        tiling: a4Clipped,
        slabCover: true,
      }),
    );
    expect(source).toContain("let wallMid = tilingFold(q0 + slabWinMid * e);");
    expect(source).toContain(
      "return max(inner, tilingClipSdf(wallMid.point.xyz) - slabWinHalf);",
    );
  });

  it("emits no probe outside shade mode, and no covered probe text in march", () => {
    for (const mode of ["eval", "march"] as const) {
      const source = surfaceDeKernelWgsl(
        kernelOpts({ mode, core: "affine4", tiling: a4, slabCover: true }),
      );
      expect(source).not.toContain("fn surfaceDEProbe(");
    }
  });

  it("keeps the march entry on the composed value estimator — the march-sample twin stays off under the cover", () => {
    const source = surfaceDeKernelWgsl(
      kernelOpts({
        mode: "march",
        core: "affine4",
        tiling: a4,
        slabCover: true,
      }),
    );
    expect(source).toContain("surfaceDE(ro + rd * t, eps, li)");
    expect(source).not.toContain("fn surfaceDEMarch(");
  });

  it("wraps the composed estimator in the balloon union when asked, keeping the taps on the probe", () => {
    const source = surfaceDeKernelWgsl(
      kernelOpts({
        mode: "shade",
        core: "affine4",
        tiling: a4,
        slabCover: true,
        balloon: true,
      }),
    );
    // The union owns the public name; the composed wrapper is the renamed
    // fractal term; the composed probe is renamed too and the balloon
    // probe twin owns the tap name (the shadow taps ride the FRACTAL
    // probe — the balloon receives shadows, never casts them).
    expect(source.split("fn surfaceDEFractal(").length).toBe(2);
    expect(source.split("fn surfaceDEProbeFractal(").length).toBe(2);
    expect(source.split("fn surfaceDE(").length).toBe(2);
    expect(source.split("fn surfaceDEProbe(").length).toBe(2);
    expect(source).toContain("return min(dS, dF);");
    // Shadow taps test the FRACTAL probe alone (the balloon receives
    // shadows, never casts them); normal/AO stay on the public union
    // probe.
    expect(source).toContain("surfaceDEProbeFractal(sp, 0.0, li)");
    expect(source).toContain("surfaceDEProbe(pos + n * hh, 0.0, li)");
  });

  it("balances every brace under every split-plus-cover composition", () => {
    for (const core of ["affine4", "fold4"] as const) {
      for (const mode of ["eval", "march", "shade"] as const) {
        for (const lens of [false, true]) {
          for (const pattern of [false, true]) {
            for (const tiling of [a4, a4Clipped]) {
              const source = surfaceDeKernelWgsl(
                kernelOpts({
                  mode,
                  core,
                  lens,
                  pattern,
                  tiling,
                  slabCover: true,
                }),
              );
              const opens = [...source.matchAll(/\{/g)].length;
              const closes = [...source.matchAll(/\}/g)].length;
              expect(closes).toBe(opens);
            }
          }
        }
      }
    }
  });
});

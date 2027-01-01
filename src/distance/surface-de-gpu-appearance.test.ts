import type { SurfaceGpuKernelOptions } from "./surface-de-gpu-options";
import { surfaceDeKernelWgsl } from "./surface-de-gpu";
import {
  kernelOpts,
  foldSystemTransforms,
  canonicalMandelbox,
  shadeParams,
  fourDSystemTransforms,
  fourDBoxfoldFinalTransform,
  view4,
} from "./surface-de-gpu.fixture";
import {
  SURFACE_GPU_RAY_PLANE,
  SURFACE_GPU_PARAMS_PLANE_BYTES,
  SURFACE_GPU_PARAMS_BYTES,
  SURFACE_GPU_SHADE_BYTES,
  SURFACE_GPU_SHADE_PATTERN_BYTES,
  SURFACE_GPU_RAY_HIT,
  SURFACE_GPU_SHADE_OPTICS_BYTES,
  SURFACE_GPU_PARAMS4_BYTES,
  SURFACE_GPU_PARAMS4_LENS_BYTES,
  SURFACE_GPU_PARAMS4_BALLOON_BYTES,
  SURFACE_GPU_PARAMS4_PLANE_BYTES,
} from "./surface-de-gpu-layout";
import { buildSurfaceDE } from "./surface-de-build";
import {
  type SurfaceGpuGroundPlane,
  packSurfaceGpuParams,
  packEscapeGpuParams,
} from "./surface-de-gpu-pack";
import {
  buildBalloon,
  balloonBall4,
  buildBalloon4,
} from "../bounds/balloon-ball";
import { buildEscapeDE } from "./escape-de";
import { dielectricOpticsSource } from "../look/surface-dielectric";
import {
  packSurfaceGpuShade,
  type SurfaceGpuShadeParams,
} from "./surface-de-gpu-shade";
import { surfaceComputeSeedWgsl } from "./surface-de-gpu-helpers";
import type { SurfaceDE4 } from "../bounds/surface-de-state-4d";
import { buildSurfaceDE4 } from "./surface-de-build-4d";
import { packSurface4GpuParams } from "./surface-de-gpu-pack4";
import { BALLOON_FAR_CAP_RHO } from "../shape/balloon";
import { SURFACE_FOLD_BOXFOLD } from "../bounds/surface-de-state";

describe("surfaceDeKernelWgsl balloon wrapper (balloon)", () => {
  it("omitted and explicit balloon:false produce identical source across every 3D mode/variant — the byte-identical off state", () => {
    const cases: Partial<SurfaceGpuKernelOptions>[] = [
      { mode: "eval", core: "affine", width: 4 },
      { mode: "eval", width: 12, sharedFrontier: true, bnbStage2: true },
      { mode: "march", width: 12 },
      { mode: "march", rays: "unproject", width: 12 },
      { mode: "shade", width: 12, shadeDeWidth: 1 },
      { mode: "shade", lens: true, width: 12, shadeDeWidth: 1 },
      { mode: "eval", core: "escape", width: 4 },
    ];
    for (const overrides of cases) {
      const omitted = surfaceDeKernelWgsl(kernelOpts(overrides));
      const explicit = surfaceDeKernelWgsl(
        kernelOpts({ ...overrides, balloon: false }),
      );
      expect(explicit).toBe(omitted);
      expect(omitted).not.toContain("balloonInvert");
      expect(omitted).not.toContain("balloonCenter");
      expect(omitted).not.toContain("colorPos");
    }
  });

  it("balloon:true renames the public DE one level out and emits the union wrapper as the one public surfaceDE — fold, affine and lens variants", () => {
    const cases: Partial<SurfaceGpuKernelOptions>[] = [
      { mode: "eval", core: "affine", width: 4 },
      { mode: "march", width: 12 },
      { mode: "shade", lens: true, width: 12 },
    ];
    for (const overrides of cases) {
      const wgsl = surfaceDeKernelWgsl(
        kernelOpts({ ...overrides, balloon: true }),
      );
      // Exactly one renamed public, exactly one union wrapper owning the
      // public name, emitted after it — the lens idiom one level out.
      expect(wgsl.split("fn surfaceDEFractal(").length).toBe(2);
      expect(wgsl.split("fn surfaceDE(").length).toBe(2);
      expect(wgsl.indexOf("fn surfaceDEFractal(")).toBeLessThan(
        wgsl.indexOf("fn surfaceDE("),
      );
      expect(wgsl.split("fn balloonInvert(").length).toBe(2);
      // The union: min of the fractal term and the scaled shell term,
      // with the march-epsilon inner cutoff scaled by the value factor.
      expect(wgsl).toContain("return min(dS, dF);");
      expect(wgsl).toContain("select(0.0, cutoff / inv.w, cutoff > 0.0)");
      // The balloon params struct fields exist only under balloon.
      expect(wgsl).toContain("balloonCenter: vec3f");
      expect(wgsl).toContain("balloonFar: f32");
    }
    // Under a lens the balloon wraps the LENS wrapper, not the core: the
    // core keeps its Core name and the lens sweep is the renamed public.
    const lensed = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", lens: true, width: 12, balloon: true }),
    );
    expect(lensed.split("fn surfaceDECore(").length).toBe(2);
    expect(lensed).toContain("surfaceDECore(q, innerCutoff, li)");
  });

  it("balloon keeps the mode entries' call sites untouched — surfaceDE resolves to the union wrapper", () => {
    for (const mode of ["eval", "march"] as const) {
      const wgsl = surfaceDeKernelWgsl(
        kernelOpts({ mode, width: 12, balloon: true }),
      );
      const entryCall =
        mode === "eval"
          ? "surfaceDE(queries[i].xyz, params.cutoff, li)"
          : "surfaceDE(ro + rd * t, eps, li)";
      expect(wgsl).toContain(entryCall);
    }
  });

  it("balloon march drops the visible-sphere gate for the oracle's far cap, dither surviving at the t = 0 start", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({
        mode: "march",
        rays: "unproject",
        width: 12,
        balloon: true,
      }),
    );
    expect(wgsl).toContain(
      "let tFar = length(ro - params.balloonCenter) + params.balloonFar;",
    );
    expect(wgsl).not.toContain("let tFar = -bq + sq;");
    expect(wgsl).toContain("t = 0.0;");
    expect(wgsl).toContain("(shade.flags & 1u) != 0u");
    const plain = surfaceDeKernelWgsl(
      kernelOpts({ mode: "march", rays: "unproject", width: 12 }),
    );
    expect(plain).toContain("let tFar = -bq + sq;");
  });

  it("balloon shade adds colorPos to SurfaceHitInfo and argmin-routes the hit-info to the winning term's own query point", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", width: 12, shadeDeWidth: 1, balloon: true }),
    );
    expect(wgsl).toContain("colorPos: vec3f");
    expect(wgsl.split("fn surfaceDEHitInfoFractal(").length).toBe(2);
    expect(wgsl.split("fn surfaceDEHitInfo(").length).toBe(2);
    // The core's full-member constructor gained the zeroed colorPos —
    // WGSL value constructors are all-or-none — and the echo tint added
    // the zeroed `shell` beside it.
    expect(wgsl).toContain(
      "SurfaceHitInfo(0, 0.0, 1.0, 1.0, 0.0, vec3f(0.0), 0.0)",
    );
    // Ties go to the fractal term (strict <, the oracle's attribution
    // convention), and colorPos carries the winner's query point.
    expect(wgsl).toContain("if (dS < dF) {");
    expect(wgsl).toContain("hi.colorPos = inv.xyz;");
    // Height/radius color sources read the winner's SOURCE point.
    expect(wgsl).toContain("hi.colorPos.y / visR");
    expect(wgsl).toContain("length(hi.colorPos) / visR");
    // The argmin's value form is the probe under a fold probe config,
    // the full descent otherwise (GLSL parity).
    expect(wgsl).toContain("let dF = surfaceDEProbeFractal(p, 0.0, li);");
    const noProbe = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", core: "affine", width: 4, balloon: true }),
    );
    expect(noProbe).toContain("let dF = surfaceDEFractal(p, 0.0, li);");
    expect(noProbe).not.toContain("surfaceDEProbe");
  });

  it("balloon shade emits the probe union exactly when the probe is, and routes the shadow tap fractal-only (receives, never casts)", () => {
    const probed = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", width: 12, shadeDeWidth: 1, balloon: true }),
    );
    expect(probed.split("fn surfaceDEProbeFractal(").length).toBe(2);
    expect(probed.split("fn surfaceDEProbe(").length).toBe(2);
    // The shadow ray tests the FRACTAL alone; normal + AO stay on the
    // public union names.
    expect(probed).toContain("let d = surfaceDEProbeFractal(sp, 0.0, li);");
    expect(probed).toContain("surfaceDEProbe(pos + e.xyy * h, 0.0, li)");
    expect(probed).toContain("(hh - surfaceDEProbe(pos + n * hh, 0.0, li))");
    const noProbe = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", core: "affine", width: 4, balloon: true }),
    );
    expect(noProbe).toContain("let d = surfaceDEFractal(sp, 0.0, li);");
    expect(noProbe).toContain("surfaceDE(pos + e.xyy * h, 0.0, li)");
  });

  it("balloon shade drops the defensive no-intersection miss and keeps the fog origin continuous across the sphere silhouette", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", width: 12, balloon: true }),
    );
    // The continuous form: sq is sqrt(max(disc, 0)), so a ray missing the
    // sphere reads the closest-approach depth max(-bq, 0) rather than 0 —
    // both forms meet at the silhouette (a discontinuous camera-seeded
    // origin painted the sphere's silhouette as a lighter disc over the
    // shell, user-reported at the R=0.99 mid-flip from a far camera). The
    // min(..., t) clamp is the fog pow's negative-base guard.
    expect(wgsl).toContain("let tEnter = min(max(-bq - sq, 0.0), t);");
    expect(wgsl).toContain("let sq = sqrt(max(disc, 0.0));");
    expect(wgsl).not.toContain("Defensive — a HIT ray always intersected");
    const plain = surfaceDeKernelWgsl(kernelOpts({ mode: "shade", width: 12 }));
    expect(plain).toContain("Defensive — a HIT ray always intersected");
  });

  it("throws on every FORWARD core — the swallowed-camera exclusion, in both dimensions", () => {
    expect(() =>
      surfaceDeKernelWgsl(kernelOpts({ core: "escape", balloon: true })),
    ).toThrow(/escape/);
    expect(() =>
      surfaceDeKernelWgsl(kernelOpts({ core: "bulb", balloon: true })),
    ).toThrow(/bulb/);
    expect(() =>
      surfaceDeKernelWgsl(kernelOpts({ core: "escape4", balloon: true })),
    ).toThrow(/escape4/);
  });

  it("composes with the 4D DESCENT cores, landing the balloon block past the unconditionally-declared lens4 block", () => {
    for (const core of ["affine4", "fold4"] as const) {
      const wgsl = surfaceDeKernelWgsl(
        kernelOpts({ mode: "shade", core, width: 12, balloon: true }),
      );
      // The lens4 block is declared even without a lens, so balloonCenter
      // lands at the frozen 576 either way.
      expect(wgsl.indexOf("lens4Fold: vec4f")).toBeGreaterThan(0);
      expect(wgsl.indexOf("balloonCenter: vec3f")).toBeGreaterThan(
        wgsl.indexOf("lens4Fold: vec4f"),
      );
      // The wrapper text is the 3D one, unchanged — that is what makes the
      // semantics slice-then-invert.
      expect(wgsl).toContain("fn balloonInvert(p: vec3f) -> vec4f {");
      expect(wgsl).toContain("fn surfaceDEFractal(");
    }
  });
});

describe("balloon echo tint", () => {
  it("carries the oracle's shell attribution on SurfaceHitInfo, written 1.0 by the echo branch and 0.0 by the fractal fall-through", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", width: 12, shadeDeWidth: 1, balloon: true }),
    );
    expect(wgsl).toContain("shell: f32,");
    // Ties go to the FRACTAL term — the strict `dS < dF` the CPU oracle's
    // BalloonDistance.shell uses — so the echo branch is the 1.0 side.
    expect(wgsl).toContain(`  if (dS < dF) {
    var hi = surfaceDEHitInfoFractal(inv.xyz, li);
    hi.colorPos = inv.xyz;
    hi.shell = 1.0;
    return hi;
  }
  var hi = surfaceDEHitInfoFractal(p, li);
  hi.colorPos = p;
  hi.shell = 0.0;
  return hi;`);
    // WGSL value constructors are all-or-none, so the cores' full-member
    // constructor zeroes the new member too — and a zeroed shell reads as
    // the fractal term, the untinted direction.
    expect(wgsl).toContain(
      "SurfaceHitInfo(0, 0.0, 1.0, 1.0, 0.0, vec3f(0.0), 0.0)",
    );
  });

  it("mixes the tint into the BASE albedo, gated on hi.shell, before the sRGB decode the lighting rides", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", width: 12, shadeDeWidth: 1, balloon: true }),
    );
    const mix =
      "base = mix(base, shade.balloonTint, shade.balloonTintStrength * hi.shell);";
    expect(wgsl).toContain(mix);
    // Before lighting: the specular stays untinted and the shell still
    // shades as geometry (the envTint rule, one feature over).
    expect(wgsl.indexOf(mix)).toBeGreaterThan(
      wgsl.indexOf("base = textureSampleLevel(lutTex, lutSamp,"),
    );
    expect(wgsl.indexOf(mix)).toBeLessThan(
      wgsl.indexOf("let linBase = pow(base, vec3f(2.2));"),
    );
  });

  it("binds and samples the balloon LUT only for shell hits with flags bit1, using the exact source/rho coordinate before tint", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", width: 12, shadeDeWidth: 1, balloon: true }),
    );
    const binding =
      "@group(0) @binding(10) var balloonLutTex: texture_2d<f32>;";
    const guard = "if ((shade.flags & 2u) != 0u && hi.shell > 0.5) {";
    const radial = `let balloonU = clamp(
      length(hi.colorPos - params.balloonCenter) / params.balloonRho,
      0.0,
      1.0,
    );`;
    const bucket = "let balloonIndex = min(floor(balloonU * 256.0), 255.0);";
    const lookup = `base = textureSampleLevel(
      balloonLutTex,
      lutSamp,
      vec2f((balloonIndex + 0.5) / 256.0, 0.5),
      0.0,
    ).rgb;`;
    const tint =
      "base = mix(base, shade.balloonTint, shade.balloonTintStrength * hi.shell);";
    expect(wgsl).toContain(binding);
    expect(wgsl).toContain(guard);
    expect(wgsl).toContain(radial);
    expect(wgsl).toContain(bucket);
    expect(wgsl).toContain(lookup);
    expect(wgsl.indexOf(lookup)).toBeLessThan(wgsl.indexOf(tint));
    expect(wgsl.split("balloonLutTex")).toHaveLength(3);
  });

  it("emits the same palette lookup for 3D and 4D balloon shade cores", () => {
    const paletteBlock = (src: string): string => {
      const match = src.match(
        /if \(\(shade\.flags & 2u\) != 0u && hi\.shell > 0\.5\) \{[\s\S]*?\n\s*\}/,
      );
      expect(match).not.toBeNull();
      return match![0];
    };
    const three = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", core: "fold", width: 12, balloon: true }),
    );
    for (const core of ["affine4", "fold4"] as const) {
      const four = surfaceDeKernelWgsl(
        kernelOpts({ mode: "shade", core, width: 12, balloon: true }),
      );
      expect(paletteBlock(four)).toBe(paletteBlock(three));
    }
  });

  it("emits the mix once per shade kernel and nowhere in the eval/march kernels, which have no base albedo", () => {
    const shade = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", width: 12, balloon: true }),
    );
    expect(
      shade.split(
        "base = mix(base, shade.balloonTint, shade.balloonTintStrength * hi.shell);",
      ).length,
    ).toBe(2);
    for (const mode of ["eval", "march"] as const) {
      const wgsl = surfaceDeKernelWgsl(
        kernelOpts({ mode, width: 12, balloon: true }),
      );
      expect(wgsl).not.toContain("shade.balloonTint");
      // Neither mode emits SurfaceHitInfo at all — the attribution bit
      // exists to be read by shading, so it costs the marcher nothing.
      expect(wgsl).not.toContain("shell: f32,");
      expect(wgsl).not.toContain("hi.shell");
      expect(wgsl).not.toContain("@binding(10)");
      expect(wgsl).not.toContain("balloonLutTex");
      expect(wgsl).not.toContain("shade.flags & 2u");
      expect(wgsl).not.toContain("balloonIndex");
    }
  });

  it("reaches BOTH dimensions from ONE emission — the shade entry text is shared across cores", () => {
    for (const core of ["fold", "affine", "affine4", "fold4"] as const) {
      const wgsl = surfaceDeKernelWgsl(
        kernelOpts({ mode: "shade", core, width: 12, balloon: true }),
      );
      expect(wgsl).toContain("shell: f32,");
      expect(wgsl).toContain("hi.shell = 1.0;");
      expect(wgsl).toContain("hi.shell = 0.0;");
      expect(wgsl).toContain(
        "base = mix(base, shade.balloonTint, shade.balloonTintStrength * hi.shell);",
      );
    }
  });

  it("keeps balloon tint unread outside balloon and ground shade kernels", () => {
    const cases: Partial<SurfaceGpuKernelOptions>[] = [
      { mode: "shade", core: "fold", width: 12, shadeDeWidth: 1 },
      { mode: "shade", core: "affine", width: 4 },
      { mode: "shade", core: "escape", width: 4 },
      { mode: "shade", core: "bulb", width: 4 },
      { mode: "shade", core: "affine4", width: 4 },
      { mode: "shade", core: "fold4", width: 12 },
      { mode: "shade", core: "escape4", width: 4 },
      { mode: "shade", core: "fold", width: 12, lens: true },
      { mode: "shade", core: "fold", width: 12, groundPlane: true },
      { mode: "march", rays: "unproject", width: 12 },
      { mode: "eval", width: 12 },
    ];
    for (const overrides of cases) {
      const wgsl = surfaceDeKernelWgsl(kernelOpts(overrides));
      // No attribution member and no reader of one.
      expect(wgsl).not.toContain("shell: f32,");
      expect(wgsl).not.toContain("hi.shell");
      expect(wgsl).not.toContain("@binding(10)");
      expect(wgsl).not.toContain("balloonLutTex");
      expect(wgsl).not.toContain("shade.flags & 2u");
      expect(wgsl).not.toContain("balloonIndex");
      if (overrides.groundPlane) {
        expect(wgsl).toContain("shade.balloonTint.z");
      } else {
        expect(wgsl).not.toContain("shade.balloonTint");
      }
      // `balloonTint` occurs ONLY as the ShadeParams declaration — a
      // uniform struct is one layout across every kernel, which is the
      // single deliberate exception to "balloon:false adds no text".
      const declared = wgsl.split("balloonTint").length - 1;
      if (!overrides.groundPlane) {
        expect(declared).toBe(wgsl.includes("struct ShadeParams") ? 2 : 0);
      }
    }
  });

  it("keeps every generated balloon kernel's braces and parens balanced across the core/mode matrix", () => {
    for (const core of ["fold", "affine", "affine4", "fold4"] as const) {
      for (const mode of ["eval", "march", "shade"] as const) {
        const wgsl = surfaceDeKernelWgsl(
          kernelOpts({ core, mode, width: 4, balloon: true }),
        );
        expect([...wgsl.matchAll(/\}/g)].length).toBe(
          [...wgsl.matchAll(/\{/g)].length,
        );
        expect([...wgsl.matchAll(/\)/g)].length).toBe(
          [...wgsl.matchAll(/\(/g)].length,
        );
      }
    }
  });
});

describe("groundPlane wrapper", () => {
  it("pins SURFACE_GPU_RAY_PLANE to 4, sitting beside the ACTIVE/HIT/MISS/EXHAUSTED march-state contract", () => {
    expect(SURFACE_GPU_RAY_PLANE).toBe(4);
  });

  it("omitted and explicit groundPlane:false produce identical source across every composing mode/core — the byte-identical off state", () => {
    const cases: Partial<SurfaceGpuKernelOptions>[] = [
      { mode: "march", core: "fold", rays: "unproject" },
      { mode: "shade", core: "fold", width: 12, shadeDeWidth: 1 },
      { mode: "eval", core: "fold" },
      { mode: "march", core: "affine" },
      { mode: "shade", core: "escape" },
      { mode: "shade", core: "fold", lens: true },
    ];
    for (const overrides of cases) {
      const omitted = surfaceDeKernelWgsl(kernelOpts(overrides));
      const explicit = surfaceDeKernelWgsl(
        kernelOpts({ ...overrides, groundPlane: false }),
      );
      expect(explicit).toBe(omitted);
      // Never assert on the bare token "ground" — "background" contains it.
      expect(omitted).not.toContain("groundPlaneStatus");
      expect(omitted).not.toContain("shadeGroundPlane");
      expect(omitted).not.toContain("groundY");
    }
  });

  it("march classifies every sphere-gate/sphere-exit MISS through groundPlaneStatus, with the unconditionally-declared lens block ahead of the plane fields for a non-lens descent core", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({
        mode: "march",
        core: "fold",
        rays: "unproject",
        groundPlane: true,
      }),
    );
    expect(wgsl).toContain("fn groundPlaneStatus");
    // Both sphere-gate early-outs plus the step loop's sphere exit: three
    // MISS terminations, all reclassified against the floor.
    expect(wgsl.split("st.y = groundPlaneStatus(ro, rd);").length).toBe(4);
    // The lens block (the balloon's frozen-offset move) is what puts the
    // plane block at the frozen offset 272 here.
    expect(wgsl).toContain("lensM0: vec3f,");
    expect(wgsl).toContain("groundY: f32,");
    expect(wgsl).toContain("groundAlbedo: vec3f,");
  });

  it("shade lights the PLANE status (4.0) through shadeGroundPlane, whose taps ride the width-1 probe exactly like the fractal's own shading taps", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({
        mode: "shade",
        core: "fold",
        width: 12,
        shadeDeWidth: 1,
        groundPlane: true,
      }),
    );
    expect(wgsl).toContain("fn shadeGroundPlane");
    expect(wgsl).toContain("if (st.y == 4.0) {");
    expect(wgsl).toContain("surfaceDEProbe(");
    expect(wgsl).toContain("let coc = surfaceCoc(dot(hp - ro, params.fwd));");
    expect(wgsl).toContain(
      "layerOut[ray] = packSurfaceLayer(ground.coverage, ground.fog, ground.coc);",
    );
  });

  it("escape shade composes with the ground plane — the classic Mandelbox floor — appending the plane block after the escape variant block, taps riding the plain surfaceDE (escape has no probe)", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", core: "escape", groundPlane: true }),
    );
    expect(wgsl).toContain("fn shadeGroundPlane");
    expect(wgsl).toContain("escParams: vec4f,");
    expect(wgsl).toContain("groundY: f32,");
    expect(wgsl).toContain("surfaceDE(");
  });

  it("is inert in eval mode — no rays ever terminate PLANE, so only the struct fields appear", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ mode: "eval", core: "fold", groundPlane: true }),
    );
    expect(wgsl).not.toContain("groundPlaneStatus");
    expect(wgsl).not.toContain("shadeGroundPlane");
    expect(wgsl).toContain("groundY: f32,");
  });

  it("throws groundPlane+balloon (no horizon inside the shell), in both dimensions", () => {
    expect(() =>
      surfaceDeKernelWgsl(kernelOpts({ groundPlane: true, balloon: true })),
    ).toThrow(/groundPlane\+balloon/);
    expect(() =>
      surfaceDeKernelWgsl(
        kernelOpts({ core: "affine4", groundPlane: true, balloon: true }),
      ),
    ).toThrow(/groundPlane\+balloon/);
  });

  it("composes with every 4D core, landing the plane block past the unconditionally-declared lens4 block", () => {
    for (const core of ["affine4", "fold4", "escape4"] as const) {
      const wgsl = surfaceDeKernelWgsl(
        kernelOpts({ mode: "shade", core, width: 12, groundPlane: true }),
      );
      const tail =
        core === "escape4" ? "esc4TwistB: vec4f," : "lens4Fold: vec4f";
      expect(wgsl.indexOf(tail)).toBeGreaterThan(0);
      expect(wgsl.indexOf("groundY: f32,")).toBeGreaterThan(wgsl.indexOf(tail));
      expect(wgsl).toContain("fn shadeGroundPlane(");
      const march = surfaceDeKernelWgsl(
        kernelOpts({ mode: "march", core, width: 12, groundPlane: true }),
      );
      expect(march).toContain("fn groundPlaneStatus(");
      expect(march).toContain("groundPlaneStatus(ro, rd)");
    }
  });

  it("packs the ground-plane block at the frozen 288..335 offsets, growing the buffer to SURFACE_GPU_PARAMS_PLANE_BYTES (336) without touching 0..287", () => {
    expect(SURFACE_GPU_PARAMS_PLANE_BYTES).toBe(336);
    const de = buildSurfaceDE(foldSystemTransforms());
    const gp: SurfaceGpuGroundPlane = {
      y: 0.125,
      fadeStart: 1.5,
      fadeEnd: 4.5,
      ballCenter: [0.25, -0.5, 0.75],
      ballRadius: 1.25,
      albedo: [0.375, 0.625, 0.875],
    };
    const plain = new Uint8Array(packSurfaceGpuParams(de, { itemCount: 4 }));
    const buf = packSurfaceGpuParams(de, { itemCount: 4 }, null, gp);
    expect(buf.byteLength).toBe(SURFACE_GPU_PARAMS_PLANE_BYTES);
    expect(new Uint8Array(buf, 0, SURFACE_GPU_PARAMS_BYTES)).toEqual(plain);
    const view = new DataView(buf);
    expect(view.getFloat32(288, true)).toBe(Math.fround(gp.y));
    expect(view.getFloat32(292, true)).toBe(Math.fround(gp.fadeStart));
    expect(view.getFloat32(296, true)).toBe(Math.fround(gp.fadeEnd));
    expect(view.getFloat32(300, true)).toBe(Math.fround(gp.ballRadius));
    expect(view.getFloat32(304, true)).toBe(Math.fround(gp.ballCenter[0]));
    expect(view.getFloat32(308, true)).toBe(Math.fround(gp.ballCenter[1]));
    expect(view.getFloat32(312, true)).toBe(Math.fround(gp.ballCenter[2]));
    expect(view.getFloat32(320, true)).toBe(Math.fround(gp.albedo[0]));
    expect(view.getFloat32(324, true)).toBe(Math.fround(gp.albedo[1]));
    expect(view.getFloat32(328, true)).toBe(Math.fround(gp.albedo[2]));
  });

  it("omits the ground-plane 4th arg back to today's base-size packSurfaceGpuParams buffer, byte for byte", () => {
    const de = buildSurfaceDE(foldSystemTransforms());
    const omitted = new Uint8Array(packSurfaceGpuParams(de, { itemCount: 3 }));
    const explicit = new Uint8Array(
      packSurfaceGpuParams(de, { itemCount: 3 }, null),
    );
    expect(omitted.byteLength).toBe(SURFACE_GPU_PARAMS_BYTES);
    expect(explicit).toEqual(omitted);
  });

  it("throws when both a balloon and a ground plane are passed to packSurfaceGpuParams — the two blocks share the frozen offset 272", () => {
    const de = buildSurfaceDE(foldSystemTransforms());
    const b = buildBalloon(de, 0.9);
    const balloon = { center: b.center, rho: b.rho, R: b.R, far: 10 };
    const gp: SurfaceGpuGroundPlane = {
      y: 0,
      fadeStart: 1,
      fadeEnd: 2,
      ballCenter: [0, 0, 0],
      ballRadius: 1,
      albedo: [1, 1, 1],
    };
    expect(() =>
      packSurfaceGpuParams(de, { itemCount: 1 }, balloon, gp),
    ).toThrow(/groundPlane\+balloon/);
  });

  it("packs the same ground-plane block onto packEscapeGpuParams, leaving the escape variant block (foldKind/w at 256/260) untouched", () => {
    const de = buildEscapeDE([canonicalMandelbox()]);
    const gp: SurfaceGpuGroundPlane = {
      y: 0.125,
      fadeStart: 1.5,
      fadeEnd: 4.5,
      ballCenter: [0.25, -0.5, 0.75],
      ballRadius: 1.25,
      albedo: [0.375, 0.625, 0.875],
    };
    const plain = new Uint8Array(packEscapeGpuParams(de, { itemCount: 2 }));
    const buf = packEscapeGpuParams(de, { itemCount: 2 }, gp);
    expect(buf.byteLength).toBe(SURFACE_GPU_PARAMS_PLANE_BYTES);
    expect(new Uint8Array(buf, 0, SURFACE_GPU_PARAMS_BYTES)).toEqual(plain);
    const view = new DataView(buf);
    // The kernel reads escParams.x as the chain twist's on-flag now, so
    // the untwisted packer zeroes that lane (the head link's kind was
    // ballast there — never zero — and would have flag-twisted every
    // untwisted session; the packer doc names the catch).
    expect(view.getFloat32(256, true)).toBe(0);
    expect(view.getFloat32(260, true)).toBe(Math.fround(de.w));
    expect(view.getFloat32(288, true)).toBe(Math.fround(gp.y));
    expect(view.getFloat32(292, true)).toBe(Math.fround(gp.fadeStart));
    expect(view.getFloat32(296, true)).toBe(Math.fround(gp.fadeEnd));
    expect(view.getFloat32(300, true)).toBe(Math.fround(gp.ballRadius));
    expect(view.getFloat32(304, true)).toBe(Math.fround(gp.ballCenter[0]));
    expect(view.getFloat32(308, true)).toBe(Math.fround(gp.ballCenter[1]));
    expect(view.getFloat32(312, true)).toBe(Math.fround(gp.ballCenter[2]));
    expect(view.getFloat32(320, true)).toBe(Math.fround(gp.albedo[0]));
    expect(view.getFloat32(324, true)).toBe(Math.fround(gp.albedo[1]));
    expect(view.getFloat32(328, true)).toBe(Math.fround(gp.albedo[2]));
  });

  it("omits gp on packEscapeGpuParams back to today's base-size buffer, byte for byte", () => {
    const de = buildEscapeDE([canonicalMandelbox()]);
    const omitted = new Uint8Array(packEscapeGpuParams(de, { itemCount: 2 }));
    const explicit = new Uint8Array(
      packEscapeGpuParams(de, { itemCount: 2 }, null),
    );
    expect(omitted.byteLength).toBe(SURFACE_GPU_PARAMS_BYTES);
    expect(explicit).toEqual(omitted);
  });
});

describe("surfaceDeKernelWgsl per-slot finishes (finish)", () => {
  it("omitted and explicit finish:false produce identical source across every mode/core/variant — the byte-identical off state", () => {
    const cases: Partial<SurfaceGpuKernelOptions>[] = [
      // The lens/balloon/plane sweeps' own config lists, unioned…
      { mode: "eval", width: 12, sharedFrontier: true, bnbStage2: true },
      { mode: "eval", core: "affine", width: 4 },
      { mode: "eval", core: "escape", width: 4 },
      { mode: "march", width: 12 },
      { mode: "march", rays: "unproject", width: 12 },
      { mode: "march", rays: "unproject", width: 12, statusOut: true },
      { mode: "march", core: "affine" },
      { mode: "shade", width: 12 },
      { mode: "shade", width: 12, shadeDeWidth: 1 },
      { mode: "shade", core: "fold", lens: true },
      { mode: "shade", lens: true, width: 12, shadeDeWidth: 1, balloon: true },
      { mode: "shade", core: "escape" },
      { mode: "shade", core: "escape", groundPlane: true },
      { mode: "shade", core: "bulb" },
      // …and the 4D half, scoped up front (Dimensional Parity).
      { mode: "shade", core: "affine4" },
      { mode: "shade", core: "fold4", width: 12, shadeDeWidth: 1 },
      { mode: "shade", core: "escape4" },
      { mode: "shade", core: "affine4", balloon: true },
      { mode: "shade", core: "fold4", lens: true },
    ];
    for (const overrides of cases) {
      const omitted = surfaceDeKernelWgsl(kernelOpts(overrides));
      const explicit = surfaceDeKernelWgsl(
        kernelOpts({ ...overrides, finish: false }),
      );
      expect(explicit).toBe(omitted);
      expect(omitted).not.toContain("finishShade");
      expect(omitted).not.toContain("fSlot");
    }
  });

  it("is inert in march and eval modes — finish:true emits byte-identical source for every core (those kernels never read shadeMaps), so one options object builds a session's march and shade kernels", () => {
    const cores = [
      "fold",
      "affine",
      "escape",
      "bulb",
      "affine4",
      "fold4",
      "escape4",
    ] as const;
    for (const core of cores) {
      for (const mode of ["eval", "march"] as const) {
        const off = surfaceDeKernelWgsl(kernelOpts({ mode, core, width: 4 }));
        const on = surfaceDeKernelWgsl(
          kernelOpts({ mode, core, width: 4, finish: true }),
        );
        expect(on).toBe(off);
      }
    }
  });

  it("shade + finish emits exactly one finishShade with the fa/fb lane fetches, replacing the fixed lighting lines ahead of the fog", () => {
    const wgsl = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", width: 12, finish: true }),
    );
    expect(wgsl.split("fn finishShade(").length).toBe(2);
    expect(wgsl.indexOf("fn finishShade(")).toBeLessThan(
      wgsl.indexOf("fn shadeRays("),
    );
    expect(wgsl).toContain(
      "let fSlot = clamp(hi.firstChoice, 0, i32(params.mapCount) - 1);",
    );
    expect(wgsl).toContain("let fa = shadeMaps[fSlot * 3 + 1];");
    expect(wgsl).toContain("let fb = shadeMaps[fSlot * 3 + 2];");
    expect(wgsl).toContain(
      "var col = finishShade(base, n, rd, shadow, ao, bg, fa, fb);",
    );
    expect(wgsl).toContain("base = shadeMaps[fSlot * 3].rgb;");
    // REPLACED, not kept beside the call: the fixed specular literal and
    // the shade entry's own envTint block are gone (shadeGroundPlane keeps
    // its separate envTint — the floor's own matte formula).
    expect(wgsl).not.toContain("pow(max(dot(n, halfVec), 0.0), 32.0) * 0.4");
    // The fog lines after the call still read col/t/tEnter/bg.
    expect(wgsl).toContain(
      "let fog = 1.0 - exp(-0.12 * pow((t - tEnter) * params.fogDensity / max(visR, 1.0e-6), 2.0));",
    );
  });

  it("leaves NO stride-1 shadeMaps read behind under finish — every read site's index carries * 3, across cores and wrappers", () => {
    const cases: Partial<SurfaceGpuKernelOptions>[] = [
      { mode: "shade", width: 12, shadeDeWidth: 1 },
      { mode: "shade", core: "affine" },
      { mode: "shade", core: "escape" },
      { mode: "shade", core: "bulb" },
      { mode: "shade", core: "affine4" },
      { mode: "shade", core: "fold4", width: 12 },
      { mode: "shade", core: "escape4" },
      { mode: "shade", lens: true, width: 12 },
      { mode: "shade", core: "affine4", lens: true },
      { mode: "shade", balloon: true, width: 12 },
      { mode: "shade", groundPlane: true, width: 12 },
    ];
    for (const overrides of cases) {
      const wgsl = surfaceDeKernelWgsl(
        kernelOpts({ ...overrides, finish: true }),
      );
      const reads = [...wgsl.matchAll(/shadeMaps\[([^\]]*)\]/g)];
      // Every shade kernel reads at least the two lanes + the map-color
      // base; the descent cores add their hit-info trap read.
      expect(reads.length).toBeGreaterThanOrEqual(3);
      for (const read of reads) {
        expect(read[1]).toContain("* 3");
      }
    }
  });

  it("composes with every core — no new throws, one finishShade each, braces balanced", () => {
    const cores = [
      "fold",
      "affine",
      "escape",
      "bulb",
      "affine4",
      "fold4",
      "escape4",
    ] as const;
    for (const core of cores) {
      const wgsl = surfaceDeKernelWgsl(
        kernelOpts({ mode: "shade", core, width: 4, finish: true }),
      );
      expect(wgsl.split("fn finishShade(").length).toBe(2);
      expect([...wgsl.matchAll(/\}/g)].length).toBe(
        [...wgsl.matchAll(/\{/g)].length,
      );
    }
  });

  it("composes with lens, balloon and groundPlane; the floor stays matte and the echo tint keeps its albedo-side ordering", () => {
    for (const extra of [
      { lens: true },
      { balloon: true },
      { groundPlane: true },
    ] as const) {
      const wgsl = surfaceDeKernelWgsl(
        kernelOpts({ mode: "shade", width: 12, finish: true, ...extra }),
      );
      expect(wgsl).toContain("fn finishShade(");
      expect([...wgsl.matchAll(/\}/g)].length).toBe(
        [...wgsl.matchAll(/\{/g)].length,
      );
    }
    // Ground plane stays MATTE: the whole source holds the finishShade
    // definition plus exactly ONE call — the hit path's — so
    // shadeGroundPlane's "lighting minus specular" body never reaches it.
    const plane = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", width: 12, groundPlane: true, finish: true }),
    );
    expect(plane.split("finishShade(").length).toBe(3);
    // Balloon: the echo tint mixes into `base` BEFORE finishShade reads
    // it, so a shell hit inherits its source map's finish over the tinted
    // albedo — balloonTint's ordering unchanged.
    const balloon = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", width: 12, balloon: true, finish: true }),
    );
    const tintAt = balloon.indexOf("base = mix(base, shade.balloonTint");
    expect(tintAt).toBeGreaterThan(0);
    expect(tintAt).toBeLessThan(balloon.indexOf("finishShade(base, n, rd"));
  });

  it("keeps ShadeParams untouched — SURFACE_GPU_SHADE_BYTES stays 224 and the struct gains no member: the wire is the per-slot shadeMaps lane alone", () => {
    expect(SURFACE_GPU_SHADE_BYTES).toBe(224);
    const on = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", width: 12, finish: true }),
    );
    const off = surfaceDeKernelWgsl(kernelOpts({ mode: "shade", width: 12 }));
    const struct = (src: string): string =>
      src.slice(
        src.indexOf("struct ShadeParams"),
        src.indexOf("}", src.indexOf("struct ShadeParams")) + 1,
      );
    expect(struct(on)).toBe(struct(off));
  });
});

describe("surfaceDeKernelWgsl pentagrid floor gate", () => {
  const cores = [
    "fold",
    "affine",
    "escape",
    "bulb",
    "affine4",
    "fold4",
    "escape4",
  ] as const;

  it("keeps omitted and explicit floorPattern:false byte-identical across every core and mode", () => {
    for (const core of cores) {
      for (const mode of ["eval", "march", "shade"] as const) {
        const omitted = surfaceDeKernelWgsl(
          kernelOpts({ mode, core, width: 4 }),
        );
        const explicit = surfaceDeKernelWgsl(
          kernelOpts({ mode, core, width: 4, floorPattern: false }),
        );
        expect(explicit).toBe(omitted);
      }
    }
  });

  it("is structurally inert in march/eval even with the flag on — one flag serves the session's kernel pair", () => {
    for (const core of cores) {
      for (const mode of ["eval", "march"] as const) {
        const off = surfaceDeKernelWgsl(
          kernelOpts({ mode, core, width: 4, groundPlane: true }),
        );
        const on = surfaceDeKernelWgsl(
          kernelOpts({
            mode,
            core,
            width: 4,
            groundPlane: true,
            floorPattern: true,
          }),
        );
        expect(on).toBe(off);
      }
    }
  });

  it("refuses the flag without the ground plane — there is no floor to paint", () => {
    expect(() =>
      surfaceDeKernelWgsl(
        kernelOpts({ mode: "shade", width: 4, floorPattern: true }),
      ),
    ).toThrow(/floor to paint/);
    // Ground plane alone stays legal, flag on or off.
    expect(() =>
      surfaceDeKernelWgsl(
        kernelOpts({ mode: "shade", width: 4, groundPlane: true }),
      ),
    ).not.toThrow();
  });

  it("splices the floor body once, declares the shade tail, and widens the dispatch at both floor sites", () => {
    const shade = surfaceDeKernelWgsl(
      kernelOpts({
        mode: "shade",
        core: "fold",
        width: 4,
        groundPlane: true,
        floorPattern: true,
      }),
    );
    // The ONE body emission — the shade entry's floor branch, the finish
    // room branch and the cinematic floor all CALL it.
    expect(shade.split("fn floorPentagridAlbedo(")).toHaveLength(2);
    // The shade struct's tail member, appended LAST.
    expect(shade).toContain("floorPentagrid: array<vec4f, 8>,");
    const structEnd = shade.indexOf("}", shade.indexOf("struct ShadeParams"));
    expect(shade.slice(structEnd - 120, structEnd)).toContain(
      "floorPentagrid: array<vec4f, 8>,",
    );
    // Both floor sites dispatch pentagrid FIRST and the checker beside
    // them (the checker text inline and unchanged). The plain shade kernel
    // carries the shade entry's own site; the cinematic lighting entry's
    // floor rides the lighting gate's emission.
    expect(shade.split("if (shade.balloonTint.z >= 1.5)")).toHaveLength(2);
    expect(shade.split("else if (shade.balloonTint.z >= 0.5) {")).toHaveLength(
      2,
    );
    // The checker's plain dispatch is the flag-off kernel's own line; the
    // flag-on count counts the else-if's substring too.
    const flagOff = surfaceDeKernelWgsl(
      kernelOpts({
        mode: "shade",
        core: "fold",
        width: 4,
        groundPlane: true,
      }),
    );
    expect(flagOff.split("if (shade.balloonTint.z >= 0.5) {")).toHaveLength(2);
    // Flag on, the checker's plain dispatch becomes the else-if's own
    // substring — one occurrence again.
    expect(shade.split("if (shade.balloonTint.z >= 0.5) {")).toHaveLength(2);
    expect(shade).toContain(
      "floorAlbedo = floorPentagridAlbedo(rel, params.pixelEps * tp);",
    );
    const cinematic = surfaceDeKernelWgsl(
      kernelOpts({
        mode: "shade",
        core: "fold",
        width: 4,
        groundPlane: true,
        floorPattern: true,
        lighting: true,
      }),
    );
    expect(cinematic).toContain("if (shade.balloonTint.z >= 1.5) {");
    expect(cinematic).toContain("else if (shade.balloonTint.z >= 0.5) {");
    expect(cinematic).toContain(
      "floorAlbedo = floorPentagridAlbedo(pos.xz - params.groundBallC.xz, params.pixelEps * t);",
    );
  });

  it("threads the finish room branch and its acceptEps parameter only when both gates compile", () => {
    const both = surfaceDeKernelWgsl(
      kernelOpts({
        mode: "shade",
        core: "fold",
        width: 4,
        groundPlane: true,
        floorPattern: true,
        finish: true,
      }),
    );
    expect(both).toContain(
      "floorBase = floorPentagridAlbedo(floorP.xz - params.groundBallC.xz, acceptEps * floorT);",
    );
    expect(both).toContain(
      "finishShade(base, pos, n, rd, shadow, ao, bg, fa, fb, params.pixelEps);",
    );
    // Flag off: the finish body and its call keep their pre-pentagrid text.
    const off = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", core: "fold", width: 4, finish: true }),
    );
    expect(off).not.toContain("floorPentagridAlbedo");
    expect(off).not.toContain("acceptEps");
    expect(off).toContain("finishShade(base, n, rd, shadow, ao, bg, fa, fb);");
  });
});

describe("surfaceDeKernelWgsl independent pattern material gate", () => {
  const cores = [
    "fold",
    "affine",
    "escape",
    "bulb",
    "affine4",
    "fold4",
    "escape4",
  ] as const;

  it("keeps omitted and explicit pattern:false byte-identical across every core and mode", () => {
    for (const core of cores) {
      for (const mode of ["eval", "march", "shade"] as const) {
        const omitted = surfaceDeKernelWgsl(
          kernelOpts({ mode, core, width: 4 }),
        );
        const explicit = surfaceDeKernelWgsl(
          kernelOpts({ mode, core, width: 4, pattern: false }),
        );
        expect(explicit).toBe(omitted);
      }
    }
  });

  it("is structurally inert in march/eval while pattern-only shade uses stride 3 with fixed classic lighting", () => {
    for (const core of cores) {
      for (const mode of ["eval", "march"] as const) {
        const off = surfaceDeKernelWgsl(kernelOpts({ mode, core, width: 4 }));
        const on = surfaceDeKernelWgsl(
          kernelOpts({ mode, core, width: 4, pattern: true }),
        );
        expect(on).toBe(off);
      }

      const shade = surfaceDeKernelWgsl(
        kernelOpts({ mode: "shade", core, width: 4, pattern: true }),
      );
      expect(shade).toContain(
        "let fSlot = clamp(hi.firstChoice, 0, i32(params.mapCount) - 1);",
      );
      expect(shade).toContain("let fa = shadeMaps[fSlot * 3 + 1];");
      expect(shade).toContain("let fb = shadeMaps[fSlot * 3 + 2];");
      expect(shade).toContain("base = shadeMaps[fSlot * 3].rgb;");
      expect(shade).not.toContain("fn finishShade(");
      expect(shade).toContain(
        "let specular = pow(max(dot(n, halfVec), 0.0), 32.0) * 0.4;",
      );
      for (const read of shade.matchAll(/shadeMaps\[([^\]]*)\]/g)) {
        expect(read[1]).toContain("* 3");
      }
    }
  });

  it("composes both gates without changing finish-only source when pattern is false", () => {
    const finishOnly = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", width: 12, finish: true }),
    );
    expect(
      surfaceDeKernelWgsl(
        kernelOpts({
          mode: "shade",
          width: 12,
          finish: true,
          pattern: false,
        }),
      ),
    ).toBe(finishOnly);
    // With both gates on, the pattern arm joins the finish arm — one
    // finishShade call and one patternShade call, braces balanced.
    const combined = surfaceDeKernelWgsl(
      kernelOpts({
        mode: "shade",
        width: 12,
        finish: true,
        pattern: true,
      }),
    );
    expect(combined).not.toBe(finishOnly);
    expect(combined.split("fn finishShade(")).toHaveLength(2);
    expect(combined.split("fn patternShade(")).toHaveLength(2);
    expect([...combined.matchAll(/\}/g)].length).toBe(
      [...combined.matchAll(/\{/g)].length,
    );
    // The document's order: colour source -> balloon tint -> pattern ->
    // lighting -> fog. The pattern call lands before the finishShade call.
    expect(combined.indexOf("base = patternShade(")).toBeLessThan(
      combined.indexOf("finishShade(base,"),
    );
  });

  it("grows ShadeParams to 240 only under shade + pattern — the frozen 224-byte layout otherwise", () => {
    expect(SURFACE_GPU_SHADE_BYTES).toBe(224);
    expect(SURFACE_GPU_SHADE_PATTERN_BYTES).toBe(240);
    const struct = (source: string): string =>
      source.slice(
        source.indexOf("struct ShadeParams"),
        source.indexOf("}", source.indexOf("struct ShadeParams")) + 1,
      );
    // Absent and pattern:false keep the 224-byte struct byte for byte.
    const off = surfaceDeKernelWgsl(kernelOpts({ mode: "shade", width: 12 }));
    const offExplicit = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", width: 12, pattern: false }),
    );
    expect(struct(offExplicit)).toBe(struct(off));
    expect(off).not.toContain("patternCalibration");
    // Shade + pattern declares the calibration quartet at 224.
    const on = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", width: 12, pattern: true }),
    );
    const onStruct = struct(on);
    expect(onStruct).toContain("patternCalibration: vec4f,");
    expect(onStruct.endsWith("patternCalibration: vec4f,\n}")).toBe(true);
    // Finish alone does not grow it.
    const finish = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", width: 12, finish: true }),
    );
    expect(struct(finish)).toBe(struct(off));
    // A pattern-enabled MARCH kernel keeps the 224-byte struct: its text
    // must stay byte-identical under the flag, so the member is a
    // shade-only declaration.
    const march = surfaceDeKernelWgsl(
      kernelOpts({ mode: "march", rays: "unproject", width: 12 }),
    );
    const marchOn = surfaceDeKernelWgsl(
      kernelOpts({
        mode: "march",
        rays: "unproject",
        width: 12,
        pattern: true,
      }),
    );
    expect(struct(marchOn)).toBe(struct(march));
  });

  it("splices ONE pattern body (the shared WGSL twin) into every shade kernel, pattern-only retaining the fixed classic lighting lines", () => {
    for (const core of cores) {
      const wgsl = surfaceDeKernelWgsl(
        kernelOpts({ mode: "shade", core, width: 4, pattern: true }),
      );
      expect(wgsl.split("fn patternShade(")).toHaveLength(2);
      // The shared body's marker functions, each exactly once.
      expect(wgsl.split("fn patternHash3(")).toHaveLength(2);
      expect(wgsl.split("fn patternFbm(")).toHaveLength(2);
      expect(wgsl.split("fn patternAlbedo(")).toHaveLength(2);
      // The pattern call reads the hit's material lane, the calibration
      // quartet, the sheets carrier and the tier-independent footprint.
      expect(wgsl).toContain(
        "base = patternShade(base, objectP, fb, shade.patternCalibration, hi.sheets, patternFootprint);",
      );
      // The classic lighting lines survive pattern-only.
      expect(wgsl).toContain(
        "let specular = pow(max(dot(n, halfVec), 0.0), 32.0) * 0.4;",
      );
      // Pattern-only never emits the parametric finish.
      expect(wgsl).not.toContain("fn finishShade(");
    }
  });

  it("routes the pattern source through the hit-info's source4 member with the frame-oracle reconstruction per core", () => {
    // The struct carries the raw attractor-frame source4 under the gate.
    const fold = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", core: "fold", width: 4, pattern: true }),
    );
    expect(fold).toContain("source4: vec4f,");
    // 3D descent cores fill the final-applied query q — the GLSL
    // patternSource (balloon cpos / plain pos, then the affine final
    // inverse; identity under a fold final).
    expect(fold).toContain("info.source4 = vec4f(q, 0.0);");
    const affine = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", core: "affine", width: 4, pattern: true }),
    );
    expect(affine).toContain("info.source4 = vec4f(q, 0.0);");
    // The FORWARD cores fill the plain hit (no final transform exists).
    const escape = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", core: "escape", width: 4, pattern: true }),
    );
    expect(escape).toContain("info.source4 = vec4f(p, 0.0);");
    const bulb = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", core: "bulb", width: 4, pattern: true }),
    );
    expect(bulb).toContain("info.source4 = vec4f(p, 0.0);");
    // The 4D descent cores re-lift the hit at its OWN w before the inverse
    // rotor and the affine final inverse — the oracle's lift-with-hitW
    // order (the sStar member places the hit along the segment).
    const affine4 = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", core: "affine4", width: 4, pattern: true }),
    );
    expect(affine4).toContain(
      "info.source4 = finalApply4(rotorInvApply4(vec4f(p, params.w0 + info.sStar * params.sliceHalfW)));",
    );
    const fold4 = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", core: "fold4", width: 4, pattern: true }),
    );
    expect(fold4).toContain(
      "info.source4 = finalApply4(rotorInvApply4(vec4f(p, params.w0 + info.sStar * params.sliceHalfW)));",
    );
    // escape4 lifts through the rotor alone (its slab is pinned 0 and no
    // final lens can exist on a forward chain; finalApply4 is not even
    // emitted for forward cores).
    const escape4 = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", core: "escape4", width: 4, pattern: true }),
    );
    expect(escape4).toContain("info.source4 = liftEscape4(p);");
  });

  it("routes the 4D fold-final source as the winning branch tuple bestQ + sStar * bestExt — and the 3D balloon source through the core's own fill", () => {
    const fold4Lens = surfaceDeKernelWgsl(
      kernelOpts({
        mode: "shade",
        core: "fold4",
        width: 4,
        lens: true,
        pattern: true,
      }),
    );
    expect(fold4Lens).toContain(
      "var hi = surfaceDEHitInfoCore(bestQ, bestExt, li);",
    );
    expect(fold4Lens).toContain("hi.source4 = bestQ + hi.sStar * bestExt;");
    // Without a slab the tuple collapses to the branch centre.
    const fold4LensNoSlab = surfaceDeKernelWgsl(
      kernelOpts({
        mode: "shade",
        core: "fold4",
        width: 4,
        lens: true,
        slabExt: false,
        pattern: true,
      }),
    );
    expect(fold4LensNoSlab).toContain("hi.source4 = bestQ;");
    expect(fold4LensNoSlab).not.toContain("bestQ + hi.sStar");
    // The 3D lens core fills its own query (the winning branch bestQ with
    // the identity final), so the wrapper needs no pattern handoff — the
    // GLSL patternFoldLensSource value, produced in the core.
    const foldLens = surfaceDeKernelWgsl(
      kernelOpts({
        mode: "shade",
        core: "fold",
        width: 4,
        lens: true,
        pattern: true,
      }),
    );
    expect(foldLens).toContain("info.source4 = vec4f(q, 0.0);");
    // The balloon wrapper needs no source4 edit either: the core call at
    // the winning term's own query fills it — colorPos after the final
    // inverse, exactly the GLSL `if (shell > 0.5) patternSource = cpos`.
    const balloon = surfaceDeKernelWgsl(
      kernelOpts({
        mode: "shade",
        core: "fold",
        width: 4,
        balloon: true,
        pattern: true,
      }),
    );
    expect(balloon).toContain("info.source4 = vec4f(q, 0.0);");
    expect(balloon).toContain("source4: vec4f,");
  });

  it("normalizes the pattern source per dimension and pins the tier-independent footprint expression", () => {
    const fold = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", core: "fold", width: 4, pattern: true }),
    );
    // 3D reuses the shared bound centre; 4D the implicit zero centre.
    expect(fold).toContain(
      "let objectP = (hi.source4.xyz - params.boundCenter) / params.boundingRadius;",
    );
    const escape4 = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", core: "escape4", width: 4, pattern: true }),
    );
    expect(escape4).toContain(
      "let objectP = hi.source4.xyz / params.boundingRadius;",
    );
    // The footprint is the ACCEPTANCE epsilon at the hit depth — the
    // march's own params.pixelEps, which the host packs from the
    // native-height acceptPixelEps — normalized by the raw bounding
    // radius: the GLSL uAcceptPixelEps * t / uBoundingRadius twin, so
    // preview/settle tiers cannot change the material detail.
    for (const core of cores) {
      const wgsl = surfaceDeKernelWgsl(
        kernelOpts({ mode: "shade", core, width: 4, pattern: true }),
      );
      expect(wgsl).toContain(
        "let patternFootprint = params.pixelEps * t / params.boundingRadius;",
      );
    }
  });

  it("keeps the ground plane and the balloon echo tint outside the pattern arm, preserving the document's ordering", () => {
    const plane = surfaceDeKernelWgsl(
      kernelOpts({
        mode: "shade",
        width: 12,
        groundPlane: true,
        pattern: true,
      }),
    );
    // The floor stays unpatterned: shadeGroundPlane never calls the
    // pattern helper (the hit path's call is the only one).
    expect(plane.split("base = patternShade(")).toHaveLength(2);
    expect(plane.indexOf("fn shadeGroundPlane")).toBeLessThan(
      plane.indexOf("fn patternShade("),
    );
    expect(
      plane.slice(
        plane.indexOf("fn shadeGroundPlane("),
        plane.indexOf("fn patternShade("),
      ),
    ).not.toContain("patternShade(");
    // Ordering: color source -> balloon palette -> tint -> pattern ->
    // lighting -> fog.
    const balloon = surfaceDeKernelWgsl(
      kernelOpts({ mode: "shade", width: 12, balloon: true, pattern: true }),
    );
    expect(balloon.indexOf("balloonLutTex,")).toBeLessThan(
      balloon.indexOf("base = mix(base, shade.balloonTint"),
    );
    expect(balloon.indexOf("base = mix(base, shade.balloonTint")).toBeLessThan(
      balloon.indexOf("base = patternShade("),
    );
    expect(balloon.indexOf("base = patternShade(")).toBeLessThan(
      balloon.indexOf("let diffuse = max(dot(n, shade.lightDir), 0.0);"),
    );
    expect(
      balloon.indexOf("let diffuse = max(dot(n, shade.lightDir), 0.0);"),
    ).toBeLessThan(
      balloon.indexOf("let fog = 1.0 - exp(-0.12 * pow((t - tEnter)"),
    );
  });

  it("emits no source4 member, no pattern functions, and no calibration member when pattern is false", () => {
    for (const core of cores) {
      const wgsl = surfaceDeKernelWgsl(
        kernelOpts({ mode: "shade", core, width: 4 }),
      );
      expect(wgsl).not.toContain("source4");
      expect(wgsl).not.toContain("fn patternShade(");
      expect(wgsl).not.toContain("patternCalibration");
    }
  });
});

describe("surfaceDeKernelWgsl optical transport gate (optics)", () => {
  const cores = [
    "fold",
    "affine",
    "escape",
    "bulb",
    "affine4",
    "fold4",
    "escape4",
  ] as const;

  it("keeps omitted and explicit optics:false byte-identical across every core and mode", () => {
    for (const core of cores) {
      for (const mode of ["eval", "march", "shade"] as const) {
        const omitted = surfaceDeKernelWgsl(
          kernelOpts({ mode, core, width: 4 }),
        );
        const explicit = surfaceDeKernelWgsl(
          kernelOpts({ mode, core, width: 4, optics: false }),
        );
        expect(explicit).toBe(omitted);
      }
    }
  });

  it("is structurally inert in march/eval — the flag changes shade-mode emission alone", () => {
    for (const core of cores) {
      for (const mode of ["eval", "march"] as const) {
        const off = surfaceDeKernelWgsl(kernelOpts({ mode, core, width: 4 }));
        const on = surfaceDeKernelWgsl(
          kernelOpts({ mode, core, width: 4, optics: true }),
        );
        expect(on).toBe(off);
      }
    }
  });

  it("splices the shared optics body VERBATIM and the production machinery under shade", () => {
    const shade = surfaceDeKernelWgsl(
      kernelOpts({
        mode: "shade",
        core: "sphereInv",
        width: 4,
        optics: true,
        opticsBackend: "sphereInversion",
      }),
    );
    expect(shade).toContain(dielectricOpticsSource("wgsl"));
    expect(shade).toContain("fn transportRays(");
    expect(shade).toContain("fn transportNextBoundary(");
    expect(shade).toContain("fn transportTrace(");
    expect(shade).toContain("fn transportRearRadiance(");
    expect(shade).toContain("fn transportDomainExit(");
    expect(shade).toContain(
      "@group(0) @binding(13) var<storage, read> opticsMaps: array<vec4f>;",
    );
    expect(shade).toContain(
      "@group(0) @binding(14) var<storage, read_write> transportState: array<vec4f>;",
    );
    expect(shade).toContain("transport: vec4f,");
    // The replay schedule and acceptance constants come from the shared
    // module — no restated constants anywhere in the emitted text; the
    // pass word rides the ShadeParams member the packer writes.
    expect(shade).toContain(
      "dielectricReplayTheta(f32(replayPass), TRANSPORT_INITIAL_THETA)",
    );
    expect(shade).toContain("let replayPass = u32(shade.transport[0]);");
  });

  it("routes per ray: shadeRays skips optics slots after the hit-info, transportRays skips classic slots and non-HIT rays", () => {
    const shade = surfaceDeKernelWgsl(
      kernelOpts({
        mode: "shade",
        core: "sphereInv",
        width: 4,
        optics: true,
        opticsBackend: "sphereInversion",
      }),
    );
    expect(shade).toContain(
      "if (opticsMaps[u32(clamp(hi.firstChoice, 0, i32(params.mapCount) - 1)) * 2u][0] > 0.0) {",
    );
    expect(shade).toContain("if (lane0[0] <= 0.0) {");
    expect(shade).toContain(`if (st.y != ${SURFACE_GPU_RAY_HIT}.0) {`);
  });

  it("refuses optical transport off sphere inversion", () => {
    for (const core of cores)
      expect(() =>
        surfaceDeKernelWgsl(
          kernelOpts({ mode: "shade", core, width: 4, optics: true }),
        ),
      ).toThrow();
  });

  it("refuses the cinematic lighting pair — both entries own the hit path's output", () => {
    expect(() =>
      surfaceDeKernelWgsl(
        kernelOpts({
          mode: "shade",
          width: 4,
          optics: true,
          lighting: true,
        }),
      ),
    ).toThrow(/cinematic lighting/);
  });

  it("packSurfaceGpuShade: absent keeps 224 bytes byte for byte; the transport word lands at 224 (optics alone) or 240 (with pattern)", () => {
    const base = packSurfaceGpuShade(shadeParams());
    expect(base.byteLength).toBe(SURFACE_GPU_SHADE_BYTES);
    const withTransport = packSurfaceGpuShade(
      shadeParams({ transport: [2, 6] }),
    );
    expect(withTransport.byteLength).toBe(SURFACE_GPU_SHADE_PATTERN_BYTES);
    const view = new DataView(withTransport);
    expect(view.getFloat32(224, true)).toBe(2);
    expect(view.getFloat32(228, true)).toBe(6);
    expect(view.getFloat32(232, true)).toBe(0);
    expect(view.getFloat32(236, true)).toBe(0);
    const withBoth = packSurfaceGpuShade(
      shadeParams({ patternCalibration: [1, 2, 3, 4], transport: [3, 6] }),
    );
    expect(withBoth.byteLength).toBe(SURFACE_GPU_SHADE_OPTICS_BYTES);
    const both = new DataView(withBoth);
    expect(both.getFloat32(224, true)).toBe(1);
    expect(both.getFloat32(240, true)).toBe(3);
    expect(both.getFloat32(244, true)).toBe(6);
    expect(both.getFloat32(248, true)).toBe(0);
    expect(both.getFloat32(252, true)).toBe(0);
    expect(() =>
      packSurfaceGpuShade(
        shadeParams({
          lighting: {},
          transport: [0, 6],
        } as unknown as SurfaceGpuShadeParams),
      ),
    ).toThrow();
  });

  it("surfaceComputeSeedWgsl: optics zeroes both record words per ray; absent stays byte-identical", () => {
    const off = surfaceComputeSeedWgsl({ lighting: false });
    const on = surfaceComputeSeedWgsl({ lighting: false, optics: true });
    expect(off).not.toContain("transportState");
    expect(on).toContain(
      "@group(0) @binding(14) var<storage, read_write> transportState: array<vec4f>;",
    );
    expect(on).toContain("transportState[ray * 2u] = vec4f(0.0);");
    expect(on).toContain("transportState[ray * 2u + 1u] = vec4f(0.0);");
  });
});

// -----------------------------------------------------------------------
// packSurface4GpuParams's balloon/groundPlane blocks --
// the 3D packer's frozen-288 pair (packSurfaceGpuParams's balloon/
// groundPlane describes above) one dimension up, appended at the frozen
// 576.
// -----------------------------------------------------------------------
describe("packSurface4GpuParams balloon/groundPlane blocks", () => {
  it("passing neither balloon nor groundPlane reproduces today's buffer byte for byte, no-lens and lensed alike", () => {
    const cases: [SurfaceDE4, number][] = [
      [buildSurfaceDE4(fourDSystemTransforms()), SURFACE_GPU_PARAMS4_BYTES],
      [
        buildSurfaceDE4(fourDSystemTransforms(), fourDBoxfoldFinalTransform()),
        SURFACE_GPU_PARAMS4_LENS_BYTES,
      ],
    ];
    for (const [de, expectedSize] of cases) {
      const omitted = new Uint8Array(
        packSurface4GpuParams(de, view4(), { itemCount: 5 }),
      );
      const explicit = new Uint8Array(
        packSurface4GpuParams(de, view4(), { itemCount: 5 }, null, null),
      );
      expect(omitted.byteLength).toBe(expectedSize);
      expect(explicit).toEqual(omitted);
    }
  });

  it("packs the balloon block at the frozen 576..607 offsets, growing the buffer to SURFACE_GPU_PARAMS4_BALLOON_BYTES (608), with the no-lens lens4 region (464..575) zero-filled and 0..463 otherwise untouched", () => {
    expect(SURFACE_GPU_PARAMS4_BALLOON_BYTES).toBe(608);
    const de = buildSurfaceDE4(fourDSystemTransforms());
    expect(de.foldFinal).toBeNull();
    const ball = balloonBall4(de);
    const b = buildBalloon4(de, 1.6);
    const balloon = {
      center: b.center,
      rho: b.rho,
      R: b.R,
      far: BALLOON_FAR_CAP_RHO * ball.radius,
    };
    const plain = new Uint8Array(
      packSurface4GpuParams(de, view4(), { itemCount: 7 }),
    );
    const buf = packSurface4GpuParams(de, view4(), { itemCount: 7 }, balloon);
    expect(buf.byteLength).toBe(SURFACE_GPU_PARAMS4_BALLOON_BYTES);
    expect(new Uint8Array(buf, 0, SURFACE_GPU_PARAMS4_BYTES)).toEqual(plain);
    // The lens4 region (464..575) is zero-filled for a no-lens DE -- what
    // keeps the balloon block's offset frozen at 576 whether or not a lens
    // is present (pinned directly, not just implied by the byte length).
    const lens4Region = new Uint8Array(
      buf,
      SURFACE_GPU_PARAMS4_BYTES,
      SURFACE_GPU_PARAMS4_LENS_BYTES - SURFACE_GPU_PARAMS4_BYTES,
    );
    expect(lens4Region).toEqual(new Uint8Array(lens4Region.length));
    const view = new DataView(buf);
    expect(view.getFloat32(576, true)).toBe(Math.fround(b.center[0]));
    expect(view.getFloat32(580, true)).toBe(Math.fround(b.center[1]));
    expect(view.getFloat32(584, true)).toBe(Math.fround(b.center[2]));
    expect(view.getFloat32(588, true)).toBe(Math.fround(b.rho));
    expect(view.getFloat32(592, true)).toBe(Math.fround(b.R));
    expect(view.getFloat32(596, true)).toBe(Math.fround(balloon.far));
  });

  it("keeps its lens4 block AND lands the balloon block at 576 for a LENSED 4D DE -- the two coexist", () => {
    const de = buildSurfaceDE4(
      fourDSystemTransforms(),
      fourDBoxfoldFinalTransform(),
    );
    const lens = de.foldFinal;
    if (!lens) throw new Error("expected a 4D foldFinal lens");
    const ball = balloonBall4(de);
    const b = buildBalloon4(de, 1.6);
    const balloon = {
      center: b.center,
      rho: b.rho,
      R: b.R,
      far: BALLOON_FAR_CAP_RHO * ball.radius,
    };
    const lensedPlain = new Uint8Array(
      packSurface4GpuParams(de, view4(), { itemCount: 3 }),
    );
    const buf = packSurface4GpuParams(de, view4(), { itemCount: 3 }, balloon);
    expect(buf.byteLength).toBe(SURFACE_GPU_PARAMS4_BALLOON_BYTES);
    // The lens4 block is now REAL content, not zero-fill, and it survives
    // byte for byte alongside the appended balloon block.
    expect(new Uint8Array(buf, 0, SURFACE_GPU_PARAMS4_LENS_BYTES)).toEqual(
      lensedPlain,
    );
    const view = new DataView(buf);
    for (let i = 0; i < 16; i++) {
      expect(view.getFloat32(464 + i * 4, true)).toBe(
        Math.fround(lens.invM[i]),
      );
    }
    expect(view.getFloat32(544, true)).toBe(SURFACE_FOLD_BOXFOLD);
    expect(view.getFloat32(576, true)).toBe(Math.fround(b.center[0]));
    expect(view.getFloat32(592, true)).toBe(Math.fround(b.R));
  });

  it("packs the ground-plane block at the frozen 576..623 offsets, growing the buffer to SURFACE_GPU_PARAMS4_PLANE_BYTES (624), leaving 0..575 untouched", () => {
    expect(SURFACE_GPU_PARAMS4_PLANE_BYTES).toBe(624);
    const de = buildSurfaceDE4(fourDSystemTransforms());
    const gp: SurfaceGpuGroundPlane = {
      y: 0.125,
      fadeStart: 1.5,
      fadeEnd: 4.5,
      ballCenter: [0.25, -0.5, 0.75],
      ballRadius: 1.25,
      albedo: [0.375, 0.625, 0.875],
    };
    const plain = new Uint8Array(
      packSurface4GpuParams(de, view4(), { itemCount: 4 }),
    );
    const buf = packSurface4GpuParams(de, view4(), { itemCount: 4 }, null, gp);
    expect(buf.byteLength).toBe(SURFACE_GPU_PARAMS4_PLANE_BYTES);
    expect(new Uint8Array(buf, 0, SURFACE_GPU_PARAMS4_BYTES)).toEqual(plain);
    const view = new DataView(buf);
    expect(view.getFloat32(576, true)).toBe(Math.fround(gp.y));
    expect(view.getFloat32(580, true)).toBe(Math.fround(gp.fadeStart));
    expect(view.getFloat32(584, true)).toBe(Math.fround(gp.fadeEnd));
    expect(view.getFloat32(588, true)).toBe(Math.fround(gp.ballRadius));
    expect(view.getFloat32(592, true)).toBe(Math.fround(gp.ballCenter[0]));
    expect(view.getFloat32(596, true)).toBe(Math.fround(gp.ballCenter[1]));
    expect(view.getFloat32(600, true)).toBe(Math.fround(gp.ballCenter[2]));
    expect(view.getFloat32(608, true)).toBe(Math.fround(gp.albedo[0]));
    expect(view.getFloat32(612, true)).toBe(Math.fround(gp.albedo[1]));
    expect(view.getFloat32(616, true)).toBe(Math.fround(gp.albedo[2]));
  });

  it("throws when both a balloon and a ground plane are passed -- the two blocks share the frozen offset 576", () => {
    const de = buildSurfaceDE4(fourDSystemTransforms());
    const b = buildBalloon4(de, 0.9);
    const balloon = { center: b.center, rho: b.rho, R: b.R, far: 10 };
    const gp: SurfaceGpuGroundPlane = {
      y: 0,
      fadeStart: 1,
      fadeEnd: 2,
      ballCenter: [0, 0, 0],
      ballRadius: 1,
      albedo: [1, 1, 1],
    };
    expect(() =>
      packSurface4GpuParams(de, view4(), { itemCount: 1 }, balloon, gp),
    ).toThrow(/groundPlane\+balloon/);
  });
});

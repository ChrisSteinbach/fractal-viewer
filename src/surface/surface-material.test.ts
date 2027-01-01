import {
  surfaceFragmentResolvedFor,
  surfaceFragmentFor,
} from "./surface-material-assembler";
import type { MengerDE } from "../shape/menger-de";
import { createSurfaceMaterial } from "./surface-material";
import { resolveSphairahedron } from "../shape/sphairahedron";
import { buildSphairahedronDE } from "../distance/sphairahedron-de";
import {
  setSphairahedronSystem,
  setMengerSystem,
} from "./surface-material-subject-system";
import { black, de3, map3, countOccurrences } from "./surface-material.fixture";
import { setSurfaceSystem } from "./surface-material-ifs-system";
import type * as THREE from "three";
import { Texture } from "three";
import { buildSurfaceFragment } from "./surface-material-fragment";
import { SURFACE_FOLD_BEAM_WIDTH } from "../bounds/surface-de-state";
import { buildSurfaceDE } from "../distance/surface-de-build";
import { createSurfaceBlitMaterial } from "./surface-material-present";

describe("the resolved GLSL's comment balance", () => {
  // A `*/` inside a comment's TEXT closes it early and the rest of the
  // comment compiles as source — the sphaira arm shipped exactly this
  // ("the uMen*/uBulb* precedent") and only the ?surfacegl gate leg
  // could see it: the WGSL cores and every presence pin stayed green.
  // GLSL has no `*/` token outside a comment, so openers must equal
  // closers in every resolved arm; the same holds for a text `/*`.
  const balance = (source: string): { open: number; close: number } => ({
    open: (source.match(/\/\*/g) ?? []).length,
    close: (source.match(/\*\//g) ?? []).length,
  });
  const arms: Array<[string, Parameters<typeof surfaceFragmentResolvedFor>]> = [
    ["plain", [0, 0]],
    ["escape", [1, 0]],
    ["bulb", [0, 0, 0, 0, 1]],
    [
      "menger",
      [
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
        1,
        0,
      ],
    ],
    [
      "sphaira",
      [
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
      ],
    ],
    [
      "sphereInversion",
      [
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
        1,
      ],
    ],
    ["plane+finish", [0, 0, 0, 1, 0, 1]],
  ];
  for (const [name, args] of arms) {
    it(`balances in the ${name} arm`, () => {
      const { open, close } = balance(surfaceFragmentResolvedFor(...args));
      expect(close, `unbalanced GLSL comments in ${name}`).toBe(open);
    });
  }
});

describe("the subject-family defines are handed back by every other system setter", () => {
  const mengerDE = (): MengerDE => ({
    twistM: [1, 0, 0, 0, 1, 0, 0, 0, 1],
    twistB: [0, 0, 0],
    levels: 4,
    boundingRadius: Math.sqrt(3),
    visibleBoundingRadius: Math.sqrt(3),
    maxDepth: 4,
    stepScale: 1,
  });

  it("setMengerSystem after a sphaira session zeroes SURFACE_SPHAIRA", () => {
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
    setMengerSystem(material, mengerDE(), black);
    expect(material.defines.SURFACE_MENGER).toBe(1);
    expect(material.defines.SURFACE_SPHAIRA).toBe(0);
    expect(material.fragmentShader).toContain("mengerBoxDistance");
    expect(material.fragmentShader).not.toContain("void sphairaFold(");
    material.dispose();
  });

  it("setSurfaceSystem after a subject session rebuilds the descent arm and zeroes both defines", () => {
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
    // A plain affine IFS with folds off wants the exact define set the
    // sphaira arm left behind — the stale-fragment state the old condition
    // could not see. The subject defines in the condition force the
    // rebuild.
    setSurfaceSystem(material, de3([map3()]), [black]);
    expect(material.defines.SURFACE_SPHAIRA).toBe(0);
    expect(material.defines.SURFACE_MENGER).toBe(0);
    expect(material.fragmentShader).not.toContain("void sphairaFold(");
    expect(material.fragmentShader).toContain("surfaceDE");
    material.dispose();
  });
});

describe("the supersampling jitter uniform", () => {
  const variants: [string, string][] = [
    ["affine", surfaceFragmentFor(0, 0)],
    ["fold lens", surfaceFragmentFor(0, 1)],
    ["balloon", surfaceFragmentFor(0, 0, 1)],
    ["ground plane", surfaceFragmentFor(0, 0, 0, 1)],
    ["lens + plane", surfaceFragmentFor(0, 1, 0, 1)],
    ["escape", surfaceFragmentFor(1, 0)],
    ["bulb", surfaceFragmentFor(0, 0, 0, 0, 1)],
  ];

  it("defaults to the pixel CENTRE, which is what makes a single-pass trace the pre-supersampling one", () => {
    // The whole byte-identity argument rests here: at (0,0,0,0) the two
    // reads below add exactly 0.0, and IEEE addition of +0.0 is exact. A
    // preview, a thumbnail, an offline force frame and pass 0 of a
    // supersampled settle all trace with this value.
    const material = createSurfaceMaterial();
    const jitter = material.uniforms.uPixelJitter.value as THREE.Vector4;
    expect([jitter.x, jitter.y, jitter.z, jitter.w]).toEqual([0, 0, 0, 0]);
  });

  it("enters every variant in exactly two places — the ray and the dither, never the backdrop", () => {
    // The count is the contract, not a style rule. The background gradient
    // is a smooth ramp with nothing to alias AND has to agree with the
    // seed the untraced strips still show, so a third read appearing here
    // would be a bug the passes would average into a soft-edged backdrop.
    for (const [name, src] of variants) {
      expect(countOccurrences(src, "uniform vec4 uPixelJitter;"), name).toBe(1);
      expect(countOccurrences(src, "uPixelJitter"), name).toBe(3);
      expect(src, name).toContain("(vUv + uPixelJitter.xy) * 2.0 - 1.0");
      expect(src, name).toContain("hash(gl_FragCoord.xy + uPixelJitter.zw)");
    }
  });

  it("leaves the background gradient on the UNJITTERED pixel", () => {
    for (const [name, src] of variants) {
      expect(src, name).toContain(
        "mix(uBgBottom, uBgTop, backgroundShapeT(vUv))",
      );
      expect(src, name).toContain("float backgroundShapeT(vec2 p)");
    }
  });
});

describe("buildSurfaceFragment shade probe", () => {
  it("keeps every variant free of the probe when built at the beam width (A/A)", () => {
    const source = buildSurfaceFragment(SURFACE_FOLD_BEAM_WIDTH);
    expect(surfaceFragmentFor(0, 0, 0, 0, 0, 0, 0, source)).not.toContain(
      "surfaceDEProbe",
    );
    expect(surfaceFragmentFor(0, 1, 0, 0, 0, 0, 0, source)).not.toContain(
      "surfaceDEProbe",
    );
    expect(surfaceFragmentFor(1, 0, 0, 0, 0, 0, 0, source)).not.toContain(
      "surfaceDEProbe",
    );
  });

  it("compiles exactly one width-1 probe, routed as the shading taps' value form", () => {
    const resolved = surfaceFragmentFor(
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      buildSurfaceFragment(1),
    );
    expect(
      countOccurrences(resolved, "float surfaceDEProbe(vec3 p, float cutoff)"),
    ).toBe(1);
    expect(resolved).toContain("return surfaceDEProbe(p, 0.0);");
  });

  it("strips the probe body's comments and indentation, unlike the public descent body", () => {
    const resolved = surfaceFragmentFor(
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      buildSurfaceFragment(1),
    );
    expect(resolved).toContain("\nvec3 fcQ[1];");
    expect(resolved).toContain("vec3 fcQ[FOLD_W];");
  });

  it("never changes the escape variant's source across probe widths", () => {
    const atWidth1 = surfaceFragmentFor(
      1,
      0,
      0,
      0,
      0,
      0,
      0,
      buildSurfaceFragment(1),
    );
    const atBeamWidth = surfaceFragmentFor(
      1,
      0,
      0,
      0,
      0,
      0,
      0,
      buildSurfaceFragment(SURFACE_FOLD_BEAM_WIDTH),
    );
    expect(atWidth1).toBe(atBeamWidth);
  });

  it("carries no probe under the fold lens, which keeps its surfaceDECore rename", () => {
    const resolved = surfaceFragmentFor(
      0,
      1,
      0,
      0,
      0,
      0,
      0,
      buildSurfaceFragment(1),
    );
    expect(resolved).not.toContain("surfaceDEProbe");
    expect(resolved).toContain("surfaceDECore");
  });

  it("adds the probe as a new name rather than another surfaceDE overload", () => {
    const needle = "float surfaceDE(vec3 p, float cutoff) {";
    const atWidth1 = surfaceFragmentFor(
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      buildSurfaceFragment(1),
    );
    const atBeamWidth = surfaceFragmentFor(
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      buildSurfaceFragment(SURFACE_FOLD_BEAM_WIDTH),
    );
    expect(countOccurrences(atWidth1, needle)).toBe(
      countOccurrences(atBeamWidth, needle),
    );
  });

  it("ships the probe sized by the system's define, not by a literal", () => {
    const material = createSurfaceMaterial();
    expect(material.fragmentShader).toContain("vec3 fcQ[SURFACE_SHADE_W];");
  });

  it("differs from the width-1 build in the width token alone", () => {
    expect(buildSurfaceFragment(null).replaceAll("SURFACE_SHADE_W", "1")).toBe(
      buildSurfaceFragment(1),
    );
  });

  it("sizes the shading taps by the system: wide on a sparse fold pair, narrow on a dense fold set", () => {
    const material = createSurfaceMaterial();
    const fold = (type: "spherefold" | "mandelbox", count: number) =>
      buildSurfaceDE(
        Array.from({ length: count }, (_, id) => ({
          id,
          position: [0.1 * id - 0.2, 0.1, 0],
          rotation: [0, 0.2 * id, 0],
          scale: [0.12, 0.12, 0.12],
          variations: [{ type, weight: 1 }],
        })),
      );
    setSurfaceSystem(material, fold("spherefold", 2), [
      [1, 0, 0],
      [0, 1, 0],
    ]);
    expect(material.defines.SURFACE_SHADE_W).toBe(4);
    setSurfaceSystem(
      material,
      fold("mandelbox", 4),
      Array.from({ length: 4 }, () => [1, 0, 0]),
    );
    expect(material.defines.SURFACE_SHADE_W).toBe(1);
  });
});

describe("surface trace alpha statuses", () => {
  it("keeps miss, exhausted, and covered distinct without changing RGB", () => {
    const shader = surfaceFragmentResolvedFor(0, 0, 0, 0, 0, 0, 0);
    const terminal = shader.slice(shader.indexOf("if (!hit)"));
    expect(terminal).toContain("if (t > tFar) {");
    expect(terminal).toContain("outColor = vec4(background, 0.0);");
    expect(terminal).toContain("outColor = vec4(background, 0.5);");
    expect(shader).toContain("outColor = vec4(col, 1.0);");
  });

  it("keeps exhausted distinct when a sphere-exit miss can become a plane", () => {
    const shader = surfaceFragmentResolvedFor(0, 0, 0, 1, 0, 0, 0);
    expect(shader).toMatch(
      /shadeGroundPlane\(\s*ro,\s*rd,\s*background,\s*planeCovMiss,\s*planeLayerCoverageMiss,\s*planeLayerFogMiss,\s*planeLayerDepthMiss\s*\)/,
    );
    expect(shader).toContain("outColor = vec4(background, 0.5);");
  });

  it("emits coverage, fog, backdrop weight, and signed CoC without repurposing status alpha", () => {
    const shader = surfaceFragmentResolvedFor(0, 0, 0, 1, 0, 0, 0);
    const focus = createSurfaceMaterial().uniforms.uFocusPlane.value;
    expect(focus.toArray()).toEqual([0, 0, -1, 1]);
    expect(shader).toContain("layout(location = 0) out vec4 outColor;");
    expect(shader).toContain("layout(location = 1) out vec4 outTraceLayer;");
    expect(shader).toContain(
      [
        "float beta = 1.0 - coverage +",
        "      coverage * fog * (1.0 - uFogTintStrength);",
        "    float coc = coverage > 0.0",
        "      ? clamp(",
        "          (cameraDepth - uFocusPlane.w) / max(uVisibleRadius, 1.0e-6),",
        "          -1.0,",
        "          1.0",
        "        )",
        "      : 1.0;",
        "    float cocCode = (128.0 + 127.0 * coc) / 255.0;",
        "    return vec4(coverage, fog, beta, cocCode);",
      ].join("\n"),
    );
    expect(shader).toContain("layerCoverage = 0.0;");
    expect(shader).toContain("layerFog = 0.0;");
    expect(shader).toContain("layerDepth = 0.0;");
    expect(shader).toContain("cov = 1.0;\n    layerCoverage = fade;");
    expect(shader).toContain("layerDepth = dot(hp - ro, uFocusPlane.xyz);");
    expect(shader).toContain("layerFog = clamp(fog, 0.0, 1.0);");
    expect(shader).toMatch(
      /outTraceLayer = traceLayer\(\s*planeLayerCoverageMiss,\s*planeLayerFogMiss,\s*planeLayerDepthMiss\s*\);/,
    );
    expect(shader).toContain("outTraceLayer = traceLayer(0.0, 0.0, 0.0);");
    expect(shader).toMatch(
      /outTraceLayer = traceLayer\(\s*1\.0,\s*clamp\(fog, 0\.0, 1\.0\),\s*dot\(pos - ro, uFocusPlane\.xyz\)\s*\);/,
    );
    for (const [name, source] of [
      ["plain", surfaceFragmentResolvedFor(0, 0, 0, 0, 0, 0, 0)],
      ["balloon", surfaceFragmentResolvedFor(0, 0, 1, 0, 0, 0, 0)],
      ["ground", shader],
    ] as const) {
      expect(countOccurrences(source, "outTraceLayer ="), name).toBe(
        countOccurrences(source, "outColor ="),
      );
    }
  });
});

describe("the present blit strips trace-status alpha", () => {
  // The tracers write terminal status into alpha, a private
  // side-channel of the trace targets. three r163+ creates the canvas
  // WebGL context alpha:true regardless of the renderer's `alpha` param,
  // so a coverage-0 pixel that reaches the canvas makes the
  // premultiplied compositor ADD the page background to the pane —
  // measured as exactly +#0f1018 on every miss pixel of a WebGL surface
  // settle, the whole of the two 4D arms' IoU 0.24/0.35 divergence. The
  // blit is every surface present's last hop (settle, preview, compute
  // DataTexture, capture's present-then-toBlob), so alpha must die here.
  it("forces alpha to 1 so trace status never reaches the always-alpha:true canvas", () => {
    const material = createSurfaceBlitMaterial(new Texture());
    expect(material.fragmentShader).toContain(
      "outColor = vec4(centerRgb, 1.0);",
    );
    expect(material.fragmentShader).toContain(
      "blitEncodeLight(sum / max(sumWeight, 1.0e-6))",
    );
    expect(material.fragmentShader).toContain("outColor = vec4(liveBg, 1.0);");
    expect(material.fragmentShader).not.toContain(
      "outColor = texture(uSrc, vUv);",
    );
  });

  it("supports image color sources without moving the default gradient/copy path", () => {
    const fallback = new Texture();
    const material = createSurfaceBlitMaterial(fallback);
    const u = material.uniforms;
    expect(u.uTraceBgImage.value).toBe(fallback);
    expect(u.uLiveBgImage.value).toBe(fallback);
    expect(u.uTraceBgKind.value).toBe(0);
    expect(u.uLiveBgKind.value).toBe(0);
    expect(u.uComposite.value).toBe(0);
    expect(material.fragmentShader).toContain(
      "uniform sampler2D uTraceBgImage;",
    );
    expect(material.fragmentShader).toContain(
      "uniform sampler2D uLiveBgImage;",
    );
    expect(material.fragmentShader).toContain(
      "if (kind == 1) {\n      return texture(image, p).rgb;",
    );
    expect(material.fragmentShader).toContain(
      "rgb += layer.b * (liveBg - traceBg);",
    );
  });

  it("keeps DoF runtime-bounded, recomposes each tap, and supports packed capture metadata", () => {
    const material = createSurfaceBlitMaterial(new Texture());
    const shader = material.fragmentShader;
    expect(material.uniforms.uDepthOfField.value).toBe(0);
    expect(material.uniforms.uDofMetadataInSourceAlpha.value).toBe(0);
    expect(shader).toContain("if (uDepthOfField == 0) {");
    expect(shader).toContain("const vec2 DOF_TAPS[8] = vec2[8](");
    expect(shader).toContain("for (int i = 0; i < 8; i++) {");
    expect(shader).toContain(
      "vec3 tapRgb = blitCompositeSample(tapUv, tapSource, tapLayer);",
    );
    expect(shader).toContain("uLiveBgScale,\n        p");
    expect(shader).toContain("uTraceBgScale,\n        p");
    expect(shader).toContain("if (uDofMetadataInSourceAlpha == 1) {");
    expect(shader).toContain("source.a = texelFetch(uSrc, sourcePixel, 0).a;");
    expect(shader).toContain(
      "vec4 nearestLayer = texelFetch(uLayer, layerPixel, 0);",
    );
    expect(shader).toContain("encoded = source.a;");
    expect(shader).toContain(
      "coverage = encoded < (254.5 / 255.0) ? 1.0 : 0.0;",
    );
    expect(shader).toContain("encoded = layer.a;");
    expect(shader).toContain("coverage = layer.r;");
    expect(shader).toContain(
      "float depthWeight = 1.0 - coveredCenter * farther;",
    );
    expect(shader).toContain("sum += blitDecodeLight(tapRgb) * weight;");
    expect(shader).toContain("blitEncodeLight(sum / max(sumWeight, 1.0e-6))");
  });
});

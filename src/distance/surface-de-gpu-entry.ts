import { SURFACE_LENS_SWIRL } from "../shape/swirl-lens";
import { CHROME_COLOR } from "../look/surface-finish";
import { SLAB_COVER_PIECES } from "./surface-de-4d";
import { surfaceLightingShaderSource } from "./surface-lighting-shader";

import {
  SURFACE_GPU_RAY_ACTIVE,
  SURFACE_GPU_RAY_HIT,
  SURFACE_GPU_RAY_EXHAUSTED,
  SURFACE_GPU_RAY_PLANE,
} from "./surface-de-gpu-layout";
import {
  backdropImageUvWgsl,
  BACKDROP_GRADIENT_WGSL,
  BACKDROP_IMAGE_WGSL,
} from "./surface-de-gpu-helpers";
import type { SettingsSource } from "./surface-de-gpu-settings";
import type { VariantsSource } from "./surface-de-gpu-variants";
import type { CoverSource } from "./surface-de-gpu-cover";
import type { ClassicSource } from "./surface-de-gpu-classic";

export type EntrySource = ReturnType<typeof buildEntry>;

export function buildEntry({
  settings,
  variants,
  cover,
  classic,
}: {
  settings: SettingsSource;
  variants: VariantsSource;
  cover: CoverSource;
  classic: ClassicSource;
}) {
  const {
    workgroupSize,
    opts,
    lens,
    core4,
    siCore,
    latticeTiling,
    balloon,
    groundPlane,
    finish,
    lighting,
    realLight,
    floorPattern,
    material,
  } = settings;
  const {
    slabCover,
    coveredProbe,
    normalDe,
    latticeRadiusExpr,
    latticeFadeStartMultText,
    latticeCarrierArgs,
    latticeContainsCall,
  } = variants;
  const { coverFraction, coverWinnerSeed } = cover;
  const { classicEntry } = classic;
  let entry = classicEntry;

  if (lighting) {
    // Reuse the existing material and normal blocks verbatim. The new
    // lighting gate replaces only transport/output, never source attribution,
    // palette, Balloon tint, pattern attachment, or the normal estimator.
    const baseStart = entry.indexOf("  let hi = surfaceDEHitInfo(pos, li);");
    const normalEnd = entry.indexOf("  // Soft shadow: DE penumbra", baseStart);
    const materialAndNormal = entry.slice(baseStart, normalEnd);
    const entryStart = entry.lastIndexOf("@compute @workgroup_size(");
    if (baseStart < 0 || normalEnd < 0 || entryStart < 0) {
      throw new Error(
        "Cinematic shade splice lost the shared material/normal block",
      );
    }
    // The classic entry's OWN ambient-occlusion probe and depth-fog term
    // (and the floor's contact occlusion and fog), copied verbatim rather
    // than restated, so authored lights shade crevices and take Fog/Tint
    // exactly as default lighting does on every core.
    const classicBlock = (
      start: string,
      end: string,
      from: number,
      inclusive: boolean,
    ): string => {
      const a = entry.indexOf(start, from);
      const z = a < 0 ? -1 : entry.indexOf(end, a + start.length);
      if (a < 0 || z < 0) {
        throw new Error(`Cinematic shade splice lost: ${start.trim()}`);
      }
      return entry.slice(a, inclusive ? z + end.length : z);
    };
    const hitOcclusion = classicBlock(
      "  // Ambient occlusion:",
      "    ao = clamp(1.0 - 0.85 * occ / norm, 0.0, 1.0);\n  }\n",
      normalEnd,
      true,
    );
    const hitFog = classicBlock(
      "  let fog = 1.0 - exp(-0.12 * pow((t - tEnter)",
      ";\n",
      normalEnd,
      true,
    );
    const planeStart = groundPlane ? entry.indexOf("fn shadeGroundPlane(") : -1;
    const floorOcclusion = groundPlane
      ? classicBlock(
          "  // Contact occlusion:",
          "  // The hit path's lighting minus specular",
          planeStart,
          false,
        )
      : "";
    const floorFog = groundPlane
      ? classicBlock("  let dist = tp - clamp(", "2.0));\n", planeStart, true)
      : "";
    // The classic gate's fog origin (its tEnter), per arm: the visible
    // sphere's entry, clamped to the hit, or the lattice carrier's entry.
    const fogOrigin = latticeTiling
      ? `  let fogCarrier = latticePresentationInterval(${latticeCarrierArgs});
    let tEnter = select(t, min(max(fogCarrier.tEnter, 0.0), t), fogCarrier.ok);`
      : `  let fogRadius = params.visibleRadius * 1.02;
    let fogB = dot(ro, rd);
    let fogDisc = fogB * fogB - (dot(ro, ro) - fogRadius * fogRadius);
    let tEnter = ${
      balloon
        ? "min(max(-fogB - sqrt(max(fogDisc, 0.0)), 0.0), t)"
        : "select(t, min(max(-fogB - sqrt(max(fogDisc, 0.0)), 0.0), t), fogDisc >= 0.0)"
    };`;
    const farExpression = balloon
      ? "length(ro - params.balloonCenter) + params.balloonFar"
      : "1.0e30";
    const planeHelpers = groundPlane
      ? `
fn cinematicPlaneBlocked(a: vec3f, b: vec3f) -> bool {
  let da = a.y - params.groundY;
  let db = b.y - params.groundY;
  if (da * db >= 0.0) { return false; }
  let p = mix(a, b, da / (da - db));
  let rel = p.xz - params.groundBallC.xz;
  return dot(rel, rel) < params.groundFadeEnd * params.groundFadeEnd;
}`
      : "fn cinematicPlaneBlocked(a: vec3f, b: vec3f) -> bool { return false; }";
    const visibilityInterval = latticeTiling
      ? `
  let length = distance(a, b);
  if (length == 0.0) { return vec2f(0.0); }
  let carrier = latticePresentationInterval(a, (b - a) / length${
    core4 ? ", params.w0, params.rotorInvR1" : ""
  }, ${latticeRadiusExpr}, params.tilingPresentationR);
  if (!carrier.ok) { return vec2f(0.0); }
  return vec2f(max(0.0, carrier.tEnter), min(length, carrier.tFar));`
      : "return vec2f(0.0, distance(a, b));";
    const source = `
fn cinematicStepScale() -> f32 { return params.stepScale; }
fn cinematicDE(p: vec3f, workIndex: i32) -> f32 {
  return surfaceDE(p, 0.0, u32(workIndex));
}
${planeHelpers}
fn cinematicVisibilityInterval(a: vec3f, b: vec3f) -> vec2f {
  ${visibilityInterval}
}
fn cinematicEnvironment(pos: vec3f, n: vec3f, rd: vec3f,
  baseEncoded: vec3f, fa: vec4f, fb: vec4f) -> vec3f {
  ${
    finish
      ? `return pow(max(finishShade(baseEncoded, ${groundPlane ? "pos, " : ""}n, rd,
    0.0, 0.0, vec3f(0.0), fa, vec4f(0.0, fb.y, 0.0, 0.0)${groundPlane && floorPattern ? ", params.pixelEps" : ""}), vec3f(0.0)), vec3f(2.2));`
      : "return vec3f(0.0);"
  }
}
${surfaceLightingShaderSource({ language: "wgsl", field: (index) => `shade.cinematic[${index}]` })}
fn cinematicFinite(color: vec3f) -> vec3f {
  return select(vec3f(0.0), min(color, vec3f(1.0e20)), color >= vec3f(0.0));
}
@compute @workgroup_size(${workgroupSize})
fn shadeRays(
  @builtin(global_invocation_id) gid: vec3u,
  @builtin(local_invocation_index) li: u32,
) {${siCore && opts.sphereInversionWorkgroupTable ? "\n  siLoadTable(li);" : ""}
  let slotI = gid.x;
  if (slotI >= params.itemCount) { return; }
  let ray = activeList[slotI];
  let st = states[ray];
  if (st.y == ${SURFACE_GPU_RAY_ACTIVE}.0) { return; }
  cinematicVisibilityExhausted = 0.0;
  cinematicVisibilityInvalid = 0.0;
  let px = ray % params.rasterWidth;
  let py = ray / params.rasterWidth;
  // The FULL-IMAGE coordinate: the transport's per-pixel seed, the
  // backdrop shape AND the ray derivation below all read it, so a capture
  // BAND reproduces the image's pixel exactly rather than its own raster's.
${backdropImageUvWgsl("pixel")}
  var bg = ${BACKDROP_GRADIENT_WGSL};
${BACKDROP_IMAGE_WGSL}
  let bgLinear = pow(max(bg, vec3f(0.0)), vec3f(2.2));
  let sub = shade.pixelJitter;
  let ndcX = ((pixel.x + sub.x) / shade.bgExtent.x) * 2.0 - 1.0;
  let ndcY = ((pixel.y + sub.y) / shade.bgExtent.y) * 2.0 - 1.0;
  let nearP = shade.invProjView * vec4f(ndcX, ndcY, -1.0, 1.0);
  let farP = shade.invProjView * vec4f(ndcX, ndcY, 1.0, 1.0);
  let rd = normalize(farP.xyz / farP.w - nearP.xyz / nearP.w);
  let ro = params.ro;
  let fullFar = ${farExpression};
  var t = fullFar;
  var coverage = 0.0;
  var fades = false;
  if (st.y == ${SURFACE_GPU_RAY_HIT}.0 || st.y == ${SURFACE_GPU_RAY_EXHAUSTED}.0) {
    t = max(0.0, st.x);
    coverage = select(0.0, 1.0, st.y == ${SURFACE_GPU_RAY_HIT}.0);
  }
${
  groundPlane
    ? `
  if (st.y == ${SURFACE_GPU_RAY_PLANE}.0) {
    t = max(0.0, (params.groundY - ro.y) / rd.y);
    let hp = ro + rd * t;
    coverage = 1.0 - smoothstep(params.groundFadeStart, params.groundFadeEnd,
      length(hp.xz - params.groundBallC.xz));
    fades = true;
  }`
    : ""
}
  let pos = ro + rd * t;
${
  latticeTiling
    ? `
  if (st.y == ${SURFACE_GPU_RAY_HIT}.0) {
    coverage = latticePresentationVisibility(pos,
      ${latticeRadiusExpr} * ${latticeFadeStartMultText}, params.tilingPresentationR);
    fades = true;
  }`
    : ""
}
  var terminal = bgLinear;
  if (st.y == ${SURFACE_GPU_RAY_EXHAUSTED}.0) { terminal = vec3f(0.0); }
  let R = params.boundingRadius;
  let visR = params.visibleRadius;
  let fogTarget = pow(max(mix(bg, shade.fogTint, shade.fogTintStrength), vec3f(0.0)),
    vec3f(2.2));
  if (st.y == ${SURFACE_GPU_RAY_HIT}.0) {
${coverWinnerSeed}${materialAndNormal}
${hitOcclusion}
    terminal = cinematicSurface(pos, n, rd, base,
      ${material ? "fa, fb" : "vec4f(0.4, 32.0, 0.0, 0.0), vec4f(0.0, 1.0, 0.0, 0.0)"},
      bgLinear, ao, i32(li));
  ${fogOrigin}
${hitFog}
    terminal = mix(terminal, fogTarget, clamp(fog, 0.0, 1.0));
  }
${
  groundPlane
    ? `
  if (st.y == ${SURFACE_GPU_RAY_PLANE}.0) {
    var floorAlbedo = params.groundAlbedo;
    ${
      floorPattern
        ? `if (shade.balloonTint.z >= 1.5) {
      // The pentagrid floor at the plane crossing: the acceptance slope
      // (uAcceptPixelEps semantics) at the plane distance — the direct
      // path's tier-independent convention.
      floorAlbedo = floorPentagridAlbedo(pos.xz - params.groundBallC.xz, params.pixelEps * t);
    } else if (shade.balloonTint.z >= 0.5) {`
        : `if (shade.balloonTint.z >= 0.5) {`
    }
      let cell = max(params.groundBallR * shade.balloonTint.x, 1.0e-4);
      let tile = floor((pos.xz - params.groundBallC.xz) / cell);
      let checker = ((i32(tile.x) + i32(tile.y)) % 2 + 2) % 2;
      floorAlbedo *= mix(0.035, 1.0, f32(checker));
    }
    let hp = pos;
    let gR = params.groundBallR;
    let tp = t;
${floorOcclusion}
    terminal = cinematicSurface(pos, vec3f(0.0, 1.0, 0.0), rd, floorAlbedo,
      vec4f(0.0, 32.0, 0.0, 0.0), vec4f(0.0, 1.0, 0.0, 0.0), bgLinear, ao, i32(li)) +
      pow(max(floorAlbedo, vec3f(0.0)), vec3f(2.2)) * shade.balloonTint.y;
${floorFog}
    terminal = mix(terminal, fogTarget, clamp(fog, 0.0, 1.0));
  }`
    : ""
}
  var linear = terminal;
  if (fades && coverage < 1.0) {
    linear = mix(bgLinear, linear, coverage);
  }
  let diagnostics = cinematicVisibilityExhausted + 65536.0 * cinematicVisibilityInvalid;
  colorOut[ray] = vec4f(cinematicFinite(linear), diagnostics);
  let coc = select(1.0, surfaceCoc(dot(pos - ro, params.fwd)), coverage > 0.0);
  layerOut[ray] = packSurfaceLayer(coverage, 0.0, coc);
}
`;
    entry = entry.slice(0, entryStart) + source;
  }

  if (realLight) {
    // The classic entry's own text between two of its lines, so a color, a
    // normal or a floor tile has one definition under both lights.
    const classicText = (start: string, end: string, from = 0): string => {
      const a = entry.indexOf(start, from);
      const z = a < 0 ? -1 : entry.indexOf(end, a + start.length);
      if (a < 0 || z < 0) {
        throw new Error(`Real light lost the classic block: ${start.trim()}`);
      }
      return entry.slice(a, z);
    };
    const entryStart = entry.lastIndexOf("@compute @workgroup_size(");
    const normalStart =
      "  // Normal from the DE gradient (tetrahedron taps), probed at the hit's";
    const baseText = classicText(
      "  let hi = surfaceDEHitInfo(pos, li);",
      normalStart,
      entryStart,
    );
    const normalText = classicText(
      normalStart,
      "  // Soft shadow: DE penumbra",
      entryStart,
    ).replaceAll(`${normalDe}(`, "realLightTap(");
    const floorText = groundPlane
      ? classicText(
          "  var floorAlbedo = params.groundAlbedo;",
          "  let floorLinear = pow(floorAlbedo, vec3f(2.2));",
          entry.indexOf("fn shadeGroundPlane("),
        )
      : "";
    const source = `
struct RealLightBase {
  // Encoded color of the body or, for a metal, of its reflections; and the
  // finish lanes (surface-finish.ts's fa and fb).
  color: vec3f,
  fa: vec4f,
  fb: vec4f,
}

// Per-invocation setup some cores need before their first distance.
fn realLightBegin(li: u32) {${
      siCore && opts.sphereInversionWorkgroupTable ? "\n  siLoadTable(li);" : ""
    }
}

// A ball that holds everything this scene can show: center, radius.
fn realLightRegion() -> vec4f {
  return ${
    balloon
      ? "vec4f(params.balloonCenter, params.balloonFar)"
      : latticeTiling
        ? "vec4f(vec3f(0.0), params.tilingPresentationR)"
        : "vec4f(vec3f(0.0), params.visibleRadius * 1.02)"
  };
}

// False where the estimator answers for a neighbor it does not know: a
// lattice reads "open space" outside its presentation carrier, which says
// nothing about the content just inside.
fn realLightKnown(p: vec3f) -> bool {
  return ${latticeTiling ? latticeContainsCall("p") : "true"};
}

// How far a search looks. Set before every call of one, in its own units.
var<private> realLightReach: f32 = 1.0e30;
${
  slabCover
    ? `// The pieces of a thick 4D slice the next search answers for.
var<private> realLightPieceFrom: u32 = 0u;
var<private> realLightPieceTo: u32 = ${SLAB_COVER_PIECES}u;
`
    : ""
}
// The estimate at p as far as it lies under \`reach\`; anything else means no
// nearer than that. Under \`cutoff\` it may be rough.
fn realLightDistance(p: vec3f, cutoff: f32, reach: f32, li: u32) -> f32 {${
      slabCover
        ? `
  realLightPieceFrom = 0u;
  realLightPieceTo = ${SLAB_COVER_PIECES}u;`
        : ""
    }
  realLightReach = reach;
  return surfaceDE(p, cutoff, li);
}

// A thick 4D slice through folds is searched piece by piece, and its distance
// is the least of them. Every other shape is one piece.
fn realLightPieces() -> u32 {
  return ${
    slabCover
      ? `select(1u, ${SLAB_COVER_PIECES}u, params.sliceHalfW > 0.0)`
      : "1u"
  };
}
fn realLightPiece(p: vec3f, cutoff: f32, reach: f32, piece: u32, li: u32) -> f32 {${
      slabCover
        ? `
  realLightPieceFrom = piece;
  realLightPieceTo = piece + 1u;`
        : ""
    }
  realLightReach = reach;
  return surfaceDE(p, cutoff, li);
}
// Where in the slice the last search found its nearest point, and back: the
// color and the normal are then taken there.
fn realLightFound() -> f32 {
  return ${coveredProbe ? "slabWinS" : "0.0"};
}
fn realLightLookAt(place: f32) {${
      coveredProbe
        ? `
  slabWinS = place;
  slabWinPad = length(rotorInvWCol4()) * params.sliceHalfW * ${coverFraction};`
        : ""
    }
}

// Stands in for the estimate in today's text for a normal, which asks for four
// probes. It answers with those that are known already, and notes where one of
// them would be.
var<private> realLightProbes: vec4f;
var<private> realLightProbeNext: u32;
var<private> realLightProbeWanted: u32;
var<private> realLightProbePoint: vec3f;
fn realLightTap(p: vec3f, cutoff: f32, li: u32) -> f32 {
  let i = realLightProbeNext;
  realLightProbeNext++;
  if (i == realLightProbeWanted) {
    realLightProbePoint = p;
  }
  return realLightProbes[i];
}

// The acceptance distance's extra factor: a swirl lens certifies hits wider
// than the pixel (the march entry's own lensEpsScale).
fn realLightEpsScale() -> f32 {
  return ${
    lens
      ? `select(1.0, 1.0 / params.${core4 ? "lens4Fold" : "lensFold"}.y,
    params.${core4 ? "lens4Params" : "lensParams"}.x == ${SURFACE_LENS_SWIRL}.0)`
      : "1.0"
  };
}

// Today's color at a surface point. t is the distance the pattern's filter
// width is taken at.
fn realLightBase(pos: vec3f, t: f32, rd: vec3f, li: u32) -> RealLightBase {
  let R = params.boundingRadius;
  let visR = params.visibleRadius;
${baseText}${
      material
        ? `  // A metal's color is the color of what it reflects: chrome's, or the
  // surface's own as far as its reflection tint says (finishShade's rule).
  let chrome = vec3f(${CHROME_COLOR.join(", ")});
  let tinted = pow(mix(chrome, pow(max(base, vec3f(0.0)), vec3f(2.2)), fb.y), vec3f(1.0 / 2.2));
  return RealLightBase(mix(base, tinted, clamp(fa.z, 0.0, 1.0)), fa, fb);`
        : `  return RealLightBase(base, vec4f(0.4, 32.0, 0.0, 0.0), vec4f(0.0, 1.0, 0.0, 0.0));`
    }
}

// Today's normal at a surface point, from the estimates at its four probes.
fn realLightNormalOf(probes: vec4f, pos: vec3f, t: f32, rd: vec3f, li: u32) -> vec3f {
  realLightProbes = probes;
  realLightProbeNext = 0u;
  let R = params.boundingRadius;
${normalText}  return n;
}

// The estimate at one of them. It looks all the way: near a thin edge the
// estimate jumps, and a normal cut short there would not be today's. A moving
// view's is, a few times its distance from the surface and at a tenth of it: a
// probe that ends up inside a sponge can rule out next to nothing.
fn realLightProbe(i: u32, pos: vec3f, t: f32, rd: vec3f, moving: bool, li: u32) -> f32 {
  realLightProbeWanted = i;
  _ = realLightNormalOf(vec4f(0.0), pos, t, rd, li);
  let apart = max(shade.tracePixelEps * t, params.boundingRadius * 2.0e-4);
  realLightReach = select(1.0e30, 8.0 * apart, moving);
  return ${normalDe}(realLightProbePoint, select(0.0, 0.1 * apart, moving), li);
}
fn realLightNormal(pos: vec3f, t: f32, rd: vec3f, li: u32) -> vec3f {
  var probes: vec4f;
  for (var i = 0u; i < 4u; i++) {
    probes[i] = realLightProbe(i, pos, t, rd, false, li);
  }
  return realLightNormalOf(probes, pos, t, rd, li);
}

// How much of a tiled scene is still drawn here, 1 everywhere else.
fn realLightCoverage(pos: vec3f) -> f32 {
  return ${
    latticeTiling
      ? `latticePresentationVisibility(pos,
    ${latticeRadiusExpr} * ${latticeFadeStartMultText}, params.tilingPresentationR)`
      : "1.0"
  };
}

// The floor's color as linear light, pattern included.
fn realLightFloorColor(hp: vec3f, tp: f32) -> vec3f {${
      groundPlane
        ? `
  let rel = hp.xz - params.groundBallC.xz;
${floorText}  return pow(max(floorAlbedo, vec3f(0.0)), vec3f(2.2));`
        : `
  return vec3f(0.0);`
    }
}

@group(0) @binding(12) var realLightBackdropTex: texture_2d<f32>;

// The scene's Backdrop at a raster pixel, as linear light: its generated
// image (top row first), or its gradient.
fn realLightBackdrop(px: u32, py: u32, image: bool) -> vec3f {
${backdropImageUvWgsl("full")}
  var bg = ${BACKDROP_GRADIENT_WGSL};
  if (image) {
    bg = textureSampleLevel(realLightBackdropTex, lutSamp,
      vec2f(imageUv.x, 1.0 - imageUv.y), 0.0).rgb;
  }
  return pow(max(bg, vec3f(0.0)), vec3f(2.2));
}
`;
    entry = entry.slice(0, entryStart) + source;
  }
  return { entry };
}

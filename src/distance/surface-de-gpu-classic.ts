import {
  BACKGROUND_SHAPE_WGSL,
  backgroundShapeSource,
} from "../look/background-shape";
import {
  PENTAGRID_FLOOR_WGSL,
  pentagridFloorAlbedoSource,
} from "../look/pentagrid-floor";

import {
  SURFACE_GPU_RAY_ACTIVE,
  SURFACE_GPU_RAY_HIT,
  SURFACE_GPU_RAY_MISS,
  SURFACE_GPU_RAY_PLANE,
} from "./surface-de-gpu-layout";
import {
  PACK_SURFACE_LAYER_WGSL,
  backdropImageUvWgsl,
  BACKDROP_GRADIENT_WGSL,
} from "./surface-de-gpu-helpers";
import type { SettingsSource } from "./surface-de-gpu-settings";
import type { VariantsSource } from "./surface-de-gpu-variants";
import type { CoverSource } from "./surface-de-gpu-cover";
import type { ShadingSource } from "./surface-de-gpu-shading";
import type { VisibilitySource } from "./surface-de-gpu-visibility";
import type { MarchSource } from "./surface-de-gpu-march";

export type ClassicSource = ReturnType<typeof buildClassic>;

export function buildClassic({
  settings,
  variants,
  cover,
  shading,
  visibility,
  march,
}: {
  settings: SettingsSource;
  variants: VariantsSource;
  cover: CoverSource;
  shading: ShadingSource;
  visibility: VisibilitySource;
  march: MarchSource;
}) {
  const {
    mode,
    workgroupSize,
    opts,
    core4,
    siCore,
    latticeTiling,
    groundPlane,
    shapeTrap,
    optics,
    floorPattern,
  } = settings;
  const {
    marchSample,
    probeDe,
    normalDe,
    floorDe,
    marchRd,
    latticeRadiusExpr,
    latticeFadeStartMultText,
  } = variants;
  const { coverWinnerSeed } = cover;
  const {
    shadeHeightU,
    shadeRadiusU,
    shadeBalloonPalette,
    shadeBalloonTint,
    shadePattern,
    statusStore,
    shadeGate,
    shadowDe,
    finishFnText,
    patternFnText,
    shadeSlotCount,
    finishLanesFetch,
    shadeBaseRead,
    shadeLighting,
  } = shading;
  const { solidShadowEarly } = visibility;
  const { marchBody, hitLibrary } = march;

  const classicEntry =
    mode === "eval"
      ? `
@compute @workgroup_size(${workgroupSize})
fn evalQueries(
  @builtin(global_invocation_id) gid: vec3u,
  @builtin(local_invocation_index) li: u32,
) {${siCore && opts.sphereInversionWorkgroupTable ? "\n  siLoadTable(li);" : ""}
  let i = gid.x;
  if (i >= params.itemCount) {
    return;
  }
  results[i] = ${marchSample ? "surfaceDEMarch(queries[i].xyz, params.cutoff, li).x" : "surfaceDE(queries[i].xyz, params.cutoff, li)"};
}`
      : mode === "march"
        ? `
${
  groundPlane
    ? `fn groundPlaneStatus(ro: vec3f, rd: vec3f) -> f32 {
  // Classify a sphere MISS against the floor — PLANE only for
  // downward rays crossing y = groundY inside the fade band (past the
  // band the fade is 1 and the pixel is pure background, so it keeps
  // the one-write MISS path). One-sided: below the floor, background.
  if (ro.y <= params.groundY || rd.y >= -1.0e-6) {
    return ${SURFACE_GPU_RAY_MISS}.0;
  }
  let tp = (params.groundY - ro.y) / rd.y;
  let rel = (ro + rd * tp).xz - params.groundBallC.xz;
  if (dot(rel, rel) >= params.groundFadeEnd * params.groundFadeEnd) {
    return ${SURFACE_GPU_RAY_MISS}.0;
  }
  return ${SURFACE_GPU_RAY_PLANE}.0;
}

`
    : ""
}@compute @workgroup_size(${workgroupSize})
fn marchRays(
  @builtin(global_invocation_id) gid: vec3u,
  @builtin(local_invocation_index) li: u32,
) {${siCore && opts.sphereInversionWorkgroupTable ? "\n  siLoadTable(li);" : ""}
  let slotI = gid.x;
  if (slotI >= params.itemCount) {
    return;
  }
  let ray = activeList[slotI];
  var st = states[ray];
  if (st.y != ${SURFACE_GPU_RAY_ACTIVE}.0) {${statusStore("    ")}
    return;
  }
  let px = ray % params.rasterWidth;
  let py = ray / params.rasterWidth;
${marchRd}
${marchBody}
}`
        : `${hitLibrary}
${backgroundShapeSource(BACKGROUND_SHAPE_WGSL)}
fn surfaceCoc(cameraDepth: f32) -> f32 {
  let signedCoc = clamp(
    (cameraDepth - params.focusDepth) / max(params.visibleRadius, 1.0e-6),
    -1.0,
    1.0
  );
  // UNORM midpoint is byte 128: the exact focal-plane sentinel the
  // presentation filter treats as zero circle of confusion.
  return (128.0 + 127.0 * signedCoc) / 255.0;
}

${PACK_SURFACE_LAYER_WGSL}
${solidShadowEarly}${
            groundPlane
              ? `
struct GroundPlaneShade {
  color: vec3f,
  coverage: f32,
  fog: f32,
  coc: f32,
}

fn shadeGroundPlane(ro: vec3f, rd: vec3f, bg: vec3f, li: u32) -> GroundPlaneShade {
  // Ground plane — the SURFACE_GROUND_PLANE GLSL arm's
  // shadeGroundPlane, term for term. The march only queues PLANE rays,
  // but the geometry re-derives from scratch so the guards keep this
  // total on any input.
  if (ro.y <= params.groundY || rd.y >= -1.0e-6) {
    return GroundPlaneShade(bg, 0.0, 0.0, 1.0);
  }
  let tp = (params.groundY - ro.y) / rd.y;
  let hp = ro + rd * tp;
  let rel = hp.xz - params.groundBallC.xz;
  // Scene-anchored radial fade to the pixel's own backdrop color.
  let fade =
    1.0 - smoothstep(params.groundFadeStart, params.groundFadeEnd, length(rel));
  if (fade <= 0.0) {
    return GroundPlaneShade(bg, 0.0, 0.0, 1.0);
  }
  let gR = params.groundBallR;
  let visR = params.visibleRadius;
  // Penumbra shadow toward the light: the hit path's DE loop, adapted
  // for a start OUTSIDE the certified ball. Two analytic gates make the
  // infinite floor affordable — cost proportional to the shadow
  // CORRIDOR, not the floor area (certificates in the GLSL arm's doc):
  // ball-behind (along <= 0, exact once the floor sits >= 1.02 R below
  // the center) and a closest approach clearing 1.05 R + 0.3 * along.
  // Inside the corridor the loop's exit is outside-AND-receding — the
  // hit path's |sp| > 1.05 R alone would fire immediately down here.
  var shadow = 1.0;${
    optics
      ? `  // Closed-solid: the shadow ray's visibility is the STRAIGHT
  // transmittance through the optical solid (the emitted
  // transportShadowVisibility — per-channel, Beer-tinted; the corridor's
  // analytic gates ride inside it). There is no opaque occluder to
  // penumbra-march — the displayed object IS the glass — so the scalar
  // penumbra below is compiled out with the backend.
  var shadowV = transportShadowVisibility(
    hp,
    shade.lightDir,
    params.groundBallC,
    gR,
    visR
  );`
      : latticeTiling
        ? `  // Lattice: the single-ball corridor certificate is invalid
  // (content repeats beyond the ball — the contract's ground paragraph),
  // so the shadow ray marches through its own presentation carrier
  // instead; out-of-carrier probes read open space through the guarded
  // probe DE, and past the carrier's tFar the ray is fully lit.
  let gShadowCarrier = latticePresentationInterval(hp, shade.lightDir${
    core4 ? ", params.w0, params.rotorInvR1" : ""
  }, ${latticeRadiusExpr}, params.tilingPresentationR);
  if (gShadowCarrier.ok) {`
        : `  let toC = params.groundBallC - hp;
  let along = dot(toC, shade.lightDir);
  let perp2 = dot(toC, toC) - along * along;
  let corridor = gR * 1.05 + 0.3 * along;
  if (along > 0.0 && perp2 < corridor * corridor) {`
  }${
    optics
      ? ``
      : `
    var ts = gR * 4.0e-4;
    for (var i = 0u; i < shade.shadowSteps; i++) {
      let sp = hp + shade.lightDir * ts;
      let d = ${floorDe}(sp, 0.0, li);
      shadow = min(shadow, 8.0 * d / ts);
      ts += clamp(d, gR * 2.0e-4, visR * 0.1);
      if (shadow < 0.02${
        latticeTiling
          ? " || ts > gShadowCarrier.tFar"
          : ` ||
          (dot(sp - params.groundBallC, shade.lightDir) > 0.0 &&
            length(sp - params.groundBallC) > gR * 1.05)`
      }) {
        break;
      }
    }
    shadow = clamp(shadow, 0.0, 1.0);
  }`
  }
  // Contact occlusion: the hit path's AO taps straight up from the
  // floor, skipped once the floor point is provably beyond every tap's
  // reach of the ball (each tap needs DE < tap height, and DE is at
  // least |hp - C| - hh - R — so |hp - C| >= R + 2 hh_max certifies
  // occlusion 0; 0.02 R of margin on top).
  var ao = 1.0;${
    latticeTiling
      ? `  // Lattice: the ball-reach AO certificate is invalid for an
  // infinite lattice — the taps run unconditionally and the guarded
  // probe DE reads any out-of-carrier tap as open space.
  {`
      : `  let reach = gR * (1.02 + 0.04 * f32(shade.aoTaps));
  let relC = hp - params.groundBallC;
  if (dot(relC, relC) < reach * reach) {`
  }
    var occ = 0.0;
    var wgt = 1.0;
    var norm = 0.0;
    for (var i = 1u; i <= shade.aoTaps; i++) {
      let hh = gR * 0.02 * f32(i);
      occ += wgt *
        clamp((hh - ${floorDe}(hp + vec3f(0.0, hh, 0.0), 0.0, li)) / hh, 0.0, 1.0);
      norm += wgt;
      wgt *= 0.6;
    }
    ao = clamp(1.0 - 0.85 * occ / norm, 0.0, 1.0);
  }
  // The hit path's lighting minus specular (a matte floor), in the same
  // linear space (gamma-correct lighting): n is +y, so diffuse is just
  // lightDir.y.
  let diffuse = max(shade.lightDir.y, 0.0);
  // Environment tint: the whole light, toward the backdrop
  // sampled along the floor's +y normal, hue-normalized so strength
  // moves color and never brightness; strength 0 is vec3f(1.0), the
  // bit-exact identity (surface-material.ts's envTint, inlined here
  // rather than as a helper).
  let envE = mix(shade.bgBottom, shade.bgTop, vec3f(0.0, 1.0, 0.0).y * 0.5 + 0.5);
  let envTint =
    mix(vec3f(1.0), envE / max(max(envE.r, max(envE.g, envE.b)), 1.0e-4), shade.envStrength);
  ${
    optics
      ? `// The shadow term is the straight per-channel transmittance, so the
  // floor's lighting carries the glass's Beer tint instead of a black
  // occluder silhouette.
  `
      : ""
  }let lit = (shade.ambient * ao + (1.0 - shade.ambient) * diffuse * ${
    optics ? "shadowV" : "shadow"
  }) * envTint;
  var floorAlbedo = params.groundAlbedo;
  ${
    floorPattern
      ? `if (shade.balloonTint.z >= 1.5) {
    // The pentagrid floor: rel is this point relative to the ball center
    // and tp the plane distance, so the footprint is the acceptance
    // slope (uAcceptPixelEps semantics) at that distance — the direct
    // path's tier-independent convention.
    floorAlbedo = floorPentagridAlbedo(rel, params.pixelEps * tp);
  } else if (shade.balloonTint.z >= 0.5) {`
      : `if (shade.balloonTint.z >= 0.5) {`
  }
    let cell = max(params.groundBallR * shade.balloonTint.x, 1.0e-4);
    let tile = floor((hp.xz - params.groundBallC.xz) / cell);
    let checker = ((i32(tile.x) + i32(tile.y)) % 2 + 2) % 2;
    floorAlbedo *= mix(0.035, 1.0, f32(checker));
  }
  let floorLinear = pow(floorAlbedo, vec3f(2.2));
  var col = pow(
    floorLinear * (lit + vec3f(shade.balloonTint.y)),
    vec3f(1.0 / 2.2)
  );
  // Depth fog, the hit path's formula at the plane distance; the fog
  // origin is the ray's closest approach to the ball center (clamped to
  // the segment), so the floor under the fractal stays as crisp as the
  // fractal and the fade band fogs like the far wall it is.
  let dist = tp - clamp(dot(params.groundBallC - ro, rd), 0.0, tp);
  let fog = 1.0 - exp(-0.12 * pow(dist * params.fogDensity / max(visR, 1.0e-6), 2.0));
  col = mix(col, mix(bg, shade.fogTint, shade.fogTintStrength), clamp(fog, 0.0, 1.0));
  let coc = surfaceCoc(dot(hp - ro, params.fwd));
  return GroundPlaneShade(
    mix(bg, col, fade),
    fade,
    clamp(fog, 0.0, 1.0),
    coc
  );
}
`
              : ""
          }${mode === "shade" && groundPlane && floorPattern ? `${pentagridFloorAlbedoSource(PENTAGRID_FLOOR_WGSL)}\n` : ""}${finishFnText}${patternFnText}
@compute @workgroup_size(${workgroupSize})
fn shadeRays(
  @builtin(global_invocation_id) gid: vec3u,
  @builtin(local_invocation_index) li: u32,
) {${siCore && opts.sphereInversionWorkgroupTable ? "\n  siLoadTable(li);" : ""}
  let slotI = gid.x;
  if (slotI >= params.itemCount) {
    return;
  }
  let ray = activeList[slotI];
  let st = states[ray];
  if (st.y == ${SURFACE_GPU_RAY_ACTIVE}.0) {
    // The host queues TERMINAL rays only (HIT/MISS/EXHAUSTED), sized so
    // every shading submission stays bounded; an ACTIVE ray is never in
    // a batch — guard anyway, leaving its prefilled pixel alone.
    return;
  }
  let px = ray % params.rasterWidth;
  let py = ray / params.rasterWidth;
  // This pass's sub-pixel sample position, the march entry's own
  // (default (0.5, 0.5), the pixel centre these lines used to spell out).
  let sub = shade.pixelJitter;
  // This pixel's FULL-IMAGE coordinate — the one thing a capture BAND
  // must not read out of its own raster. The shared background shape
  // below AND both ray derivations further down are evaluated against it,
  // so a band composes the image's pixel rather than a look-alike of it.
  // For an ordinary frame bgOffset is (0,0) and bgExtent is (rasterWidth,
  // rasterHeight), so every one of them is the shipping expression value
  // for value — adding an exact 0.0 changes nothing.
  // The shape is deliberately NOT jittered: the backdrop has nothing to
  // alias, it must agree with the device frame seed's colour, and
  // holding it fixed keeps supersampling a no-op wherever the object is
  // absent.
${backdropImageUvWgsl("full")}
  let bg = ${BACKDROP_GRADIENT_WGSL};
${
  groundPlane
    ? `  if (st.y == ${SURFACE_GPU_RAY_PLANE}.0) {
    // Ground plane: the march classified this miss as
    // crossing the floor inside the fade band — unproject the ray (the
    // hit path's exact lines below) and light the analytic crossing.
    let ndcX = ((full.x + sub.x) / shade.bgExtent.x) * 2.0 - 1.0;
    let ndcY = ((full.y + sub.y) / shade.bgExtent.y) * 2.0 - 1.0;
    let nearP = shade.invProjView * vec4f(ndcX, ndcY, -1.0, 1.0);
    let farP = shade.invProjView * vec4f(ndcX, ndcY, 1.0, 1.0);
    let rd = normalize(farP.xyz / farP.w - nearP.xyz / nearP.w);
    let ground = shadeGroundPlane(params.ro, rd, bg, li);
    colorOut[ray] = pack4x8unorm(vec4f(ground.color, 1.0));
    layerOut[ray] = packSurfaceLayer(ground.coverage, ground.fog, ground.coc);
    return;
  }
`
    : ""
}  if (st.y != ${SURFACE_GPU_RAY_HIT}.0) {
    colorOut[ray] = pack4x8unorm(vec4f(bg, 1.0));
    layerOut[ray] = packSurfaceLayer(0.0, 0.0, 1.0);
    return;
  }
  let ndcX = ((full.x + sub.x) / shade.bgExtent.x) * 2.0 - 1.0;
  let ndcY = ((full.y + sub.y) / shade.bgExtent.y) * 2.0 - 1.0;
  // The GLSL tracer's unproject (main(): near/far clip points through
  // uInvProjView); params.ro doubles as uCamPos, and the pose basis
  // right/up/fwd/tanHalf/aspect fields are ignored in this mode.
  let nearP = shade.invProjView * vec4f(ndcX, ndcY, -1.0, 1.0);
  let farP = shade.invProjView * vec4f(ndcX, ndcY, 1.0, 1.0);
  let rd = normalize(farP.xyz / farP.w - nearP.xyz / nearP.w);
  let ro = params.ro;
${shadeGate}
  let R = params.boundingRadius;
  let visR = params.visibleRadius;
${coverWinnerSeed}  let hi = surfaceDEHitInfo(pos, li);${finishLanesFetch}${
            optics
              ? `
  // The optical transport owns this pixel: the hit slot resolves optics,
  // so the classic shading below must not run (the transport entry
  // overwrites the seed's pixel when its sample accepts). The hit-info
  // above already paid the slot attribution; the skip is one lane read.
  if (opticsMaps[u32(clamp(hi.firstChoice, 0, i32(${shadeSlotCount}) - 1)) * 2u][0] > 0.0) {
    return;
  }`
              : ""
          }
  // Base color by source; sources 1-5 sample the CPU-built LUT.
  var base: vec3f;
  if (shade.colorSource == 0u) {
    ${shadeBaseRead}
  } else {
    var u: f32;
    if (shade.colorSource == 1u) {
      u = hi.trap;
    } else if (shade.colorSource == 2u) {
      ${shadeHeightU}
    } else if (shade.colorSource == 3u) {
      ${shadeRadiusU}
    } else if (shade.colorSource == 4u) {
      u = hi.rings;
    } else ${
      shapeTrap
        ? /* wgsl */ `if (shade.colorSource == 5u) {
      u = hi.sheets;
    } else {
      u = hi.shapeTrap;
    }`
        : /* wgsl */ `{
      u = hi.sheets;
    }`
    }
    base = textureSampleLevel(lutTex, lutSamp, vec2f(u, 0.5), 0.0).rgb;
  }${shadeBalloonPalette}${shadeBalloonTint}${shadePattern}
  // Normal from the DE gradient (tetrahedron taps), probed at the hit's
  // own resolution scale; a vanishing gradient faces the camera instead
  // of dividing by ~zero.
  let h = max(shade.tracePixelEps * t, R * 2.0e-4);
  let e = vec2f(1.0, -1.0) * 0.5773;
  let grad = e.xyy * ${normalDe}(pos + e.xyy * h, 0.0, li) +
    e.yyx * ${normalDe}(pos + e.yyx * h, 0.0, li) +
    e.yxy * ${normalDe}(pos + e.yxy * h, 0.0, li) +
    e.xxx * ${normalDe}(pos + e.xxx * h, 0.0, li);
  let n = select(-rd, normalize(grad), dot(grad, grad) > 1e-12);
  // Soft shadow: DE penumbra toward the light, started just off the
  // surface; near-black penumbras and leaving the sphere end early.${
    latticeTiling
      ? `
  // The lattice shadow ray computes its OWN presentation carrier:
  // content exists only inside it, so past its own tFar the ray is fully
  // lit (the contract's shadow rule), and a ray that never enters it
  // stays lit.`
      : ""
  }
  var shadow = 1.0;
  var ts = h * 2.0;${
    latticeTiling
      ? `
  let shadowCarrier = latticePresentationInterval(pos + n * h * 2.0, shade.lightDir${
    core4 ? ", params.w0, params.rotorInvR1" : ""
  }, ${latticeRadiusExpr}, params.tilingPresentationR);`
      : ""
  }
  for (var i = 0u; i < shade.shadowSteps; i++) {
    let sp = pos + n * h * 2.0 + shade.lightDir * ts;
    let d = ${shadowDe}(sp, 0.0, li);
    shadow = min(shadow, 8.0 * d / ts);
    ts += clamp(d, R * 2.0e-4, visR * 0.1);
    if (shadow < 0.02${
      latticeTiling
        ? " || !shadowCarrier.ok || ts > shadowCarrier.tFar"
        : " || length(sp) > visR * 1.05"
    }) {
      break;
    }
  }
  shadow = clamp(shadow, 0.0, 1.0);
  // Ambient occlusion: short DE probes along the normal, geometrically
  // down-weighted (1-based inclusive taps, the GLSL loop verbatim).
  var occ = 0.0;
  var wgt = 1.0;
  var norm = 0.0;
  for (var i = 1u; i <= shade.aoTaps; i++) {
    let hh = R * 0.02 * f32(i);
    occ += wgt * clamp((hh - ${probeDe}(pos + n * hh, 0.0, li)) / hh, 0.0, 1.0);
    norm += wgt;
    wgt *= 0.6;
  }
  var ao = 1.0;
  if (norm > 0.0) {
    ao = clamp(1.0 - 0.85 * occ / norm, 0.0, 1.0);
  }
${shadeLighting}
  // Depth fog toward the backdrop: squared-exponential in the distance
  // traveled inside the bounding sphere. params.fogDensity scales the
  // traveled distance, mirroring the GLSL tracers' uFogDensity
  // line for line. shade.fogTint/fogTintStrength retarget the
  // blend to mix(bg, fogTint, strength) — strength 0 is the identity.${
    latticeTiling && core4
      ? `
  // A lattice 4D hit normalizes by the FULL certified radius
  // (params.visRadius4), never the slice-adjusted visibleRadius slot —
  // the contract's "normalized by R" rule, and the GLSL arm's own split.`
      : ""
  }
  let fog = 1.0 - exp(-0.12 * pow((t - tEnter) * params.fogDensity / max(${
    latticeTiling && core4 ? "params.visRadius4" : "visR"
  }, 1.0e-6), 2.0));
  col = mix(col, mix(bg, shade.fogTint, shade.fogTintStrength), clamp(fog, 0.0, 1.0));${
    latticeTiling
      ? `
  // Renderer-only radial presentation coverage. This is evaluated in the
  // displayed 3D world after the 4D rotor/slice reduction, so both dimensions
  // fade the object actually on screen. It changes no DE or ray status.
  let latticeVisibility = latticePresentationVisibility(
    pos, ${latticeRadiusExpr} * ${latticeFadeStartMultText}, params.tilingPresentationR
  );
  col = mix(bg, col, latticeVisibility);`
      : ""
  }
  colorOut[ray] = pack4x8unorm(vec4f(col, 1.0));
  let coc = ${
    latticeTiling
      ? "select(1.0, surfaceCoc(dot(pos - ro, params.fwd)), latticeVisibility > 0.0)"
      : "surfaceCoc(dot(pos - ro, params.fwd))"
  };
  layerOut[ray] = packSurfaceLayer(${latticeTiling ? "latticeVisibility" : "1.0"}, clamp(fog, 0.0, 1.0), coc);
}`;
  return { classicEntry };
}

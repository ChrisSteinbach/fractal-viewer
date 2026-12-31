import {
  SPHERE_INVERSION_SIGNED_VALUE_WGSL,
  sphereInversionWgslSource,
} from "./surface-sphere-inversion-gpu";

import type { KernelContext, KernelCore } from "./surface-de-gpu-context";

export function buildSphereInv(context: KernelContext): KernelCore {
  return sphereInvSource(context, "");
}

/** The estimator and hit attribution are shared. Only 4D has a view lift. */
export function sphereInvSource(
  { settings }: KernelContext,
  lift: string,
): KernelCore {
  const {
    workgroupSize,
    opts,
    mode,
    core,
    core4,
    siCore,
    optics,
    siExactNormal,
  } = settings;
  const shadeNormals = mode === "shade" && !optics;
  const unsignedArg = shadeNormals ? ", false" : "";

  // The SPHERE-INVERSION hit-info (decision 6): one siEstimate, whose
  // bookkeeping already names the winning term. "By Transform" colours by
  // GENERATION — firstChoice is the word length, so a host packs one slot per
  // generation 0..D+2 with identical finish lanes (one material) and the
  // shared entry's slot clamp covers any shorter table; trap = generation
  // over D + 2, rings = the fold's closest normalized radial approach,
  // sheets = the binding seed member (0 for a wall, gap ball or pole).
  const siHitInfoText = /* wgsl */ `fn surfaceDEHitInfo(p: vec3f, li: u32) -> SurfaceHitInfo {
  var info = SurfaceHitInfo(0, 0.0, 1.0, 1.0, 0.0);
  let res = siEstimate(${core === "sphereInv4" ? "liftSphereInv4(p)" : "p"}${unsignedArg});
  let generation = siGeneration(res);
  let member = siSeedMember(res);
  info.firstChoice = i32(generation);
  info.trap = clamp(f32(generation) / f32(params.siCounts.z + 2u), 0.0, 1.0);
  info.rings = clamp(res.ring, 0.0, 1.0);
  info.sheets = select(
    f32(member + 1) / f32(params.siCounts.y + 1u),
    0.0,
    member < 0,
  );
  return info;
}`;
  const siDescentText = siCore
    ? /* wgsl */ `${sphereInversionWgslSource(core4 ? 4 : 3, shadeNormals ? "normal" : optics, siExactNormal, opts.sphereInversionShape, opts.sphereInversionWorkgroupTable ? { vec4s: opts.sphereInversionWorkgroupTable, stride: workgroupSize } : undefined)}
${lift}
fn surfaceDE(pIn: vec3f, cutoff: f32, li: u32) -> f32 {
  return siEstimate(${core === "sphereInv4" ? "liftSphereInv4(pIn)" : "pIn"}${unsignedArg}).d;
}${
        shadeNormals
          ? `
fn surfaceNormalDE(p: vec3f, cutoff: f32, li: u32) -> f32 {
  let res = siEstimate(${core4 ? "liftSphereInv4(p)" : "p"}, true);
  return ${SPHERE_INVERSION_SIGNED_VALUE_WGSL};
}`
          : ""
      }`
    : "";
  return {
    rawCoreHitInfoText: siHitInfoText,
    rawDescentBlock: `// The sphere-inversion seed-orbit estimator (surface-sphere-inversion-gpu.ts),
// ${core === "sphereInv4" ? "native 4D behind the view lift" : "3D"}.
${siDescentText}`,
  };
}

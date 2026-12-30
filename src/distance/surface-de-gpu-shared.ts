import {
  ESCAPE_FACTOR,
  FOOTPRINT_DEPTH_FLOOR,
} from "../bounds/surface-de-state";

import type { SettingsSource } from "./surface-de-gpu-settings";
import type { VariantsSource } from "./surface-de-gpu-variants";

export type SharedSource = ReturnType<typeof buildShared>;

export function buildShared({
  settings,
  variants,
}: {
  settings: SettingsSource;
  variants: VariantsSource;
}) {
  const { lens, core4, schedule, chaos, stateBounds, bnbStage2 } = settings;
  const { slabCover, searchStart } = variants;

  // THE 4D CORES' PROLOGUE — one text, four bodies (the affine4 ladder,
  // the fold4 frontier and both hit-info twins), for renameToProbe's
  // reason: view -> attractor frame (the 4D GLSL's uInvRotor line), the
  // slice-thickness slab seed, then the affine final lens.
  //
  // Under the LENS the wrapper owns that lift instead
  // (module doc, THE FOLD-LENS WRAPPER): the sweep lifts ONCE and hands
  // each branch's transported query straight in, so the core's signature
  // takes the 4D point (and, under a slab, its half-extent) rather than
  // the view-frame vec3f. The final-lens lines STAY — `buildSurfaceDE4`
  // keeps `final` null whenever `foldFinal` is set, so the packer packs
  // final4M/final4T IDENTITY/0 and these dot-products reproduce their
  // arguments bit for bit — which keeps the rest of every body the
  // no-lens body's own text.
  const core4Params = (arg: string, slabExt: boolean, lens: boolean): string =>
    !lens
      ? `${arg}: vec3f`
      : slabExt
        ? "qIn: vec4f, qExt: vec4f"
        : "qIn: vec4f";
  const lift4Text = (
    arg: string,
    comment: string,
    slabExt: boolean,
    externalLift: boolean,
  ): string =>
    externalLift
      ? `${
          slabCover && !lens
            ? `  // The cover wrapper owns the view lift and hands this point body
  // already-lifted attractor-frame samples (THE SLAB COVER): every call is
  // a POINT query, so no half-extent is threaded here.`
            : `  // The lens wrapper lifted this query into the attractor frame and
  // transported it through ONE inverse fold branch (its half-extent too,
  // under a slab), so the core opens on the 4D point it would
  // otherwise derive.`
        } The affine final lens below is the packer's
  // IDENTITY under a foldFinal, left in place so the rest of this body
  // stays the no-lens body's own text.
  var q = qIn;
${
  slabExt
    ? `  let segment = params.sliceHalfW > 0.0;
  var ext = qExt;
`
    : ``
}  q = finalApply4(q);
${
  slabExt
    ? `  if (segment) {
    ext = finalApplyLinear4(ext);
  }
`
    : ``
}`
      : `${comment}  var q = rotorInvApply4(vec4f(${arg}, params.w0));
${
  slabExt
    ? `  let segment = params.sliceHalfW > 0.0;
  var ext = vec4f(0.0);
  if (segment) {
    ext = rotorInvWCol4() * params.sliceHalfW;
  }
`
    : ``
}  q = finalApply4(q);
${
  slabExt
    ? `  if (segment) {
    ext = finalApplyLinear4(ext);
  }
`
    : ``
}`;

  // Stage-2 branch-and-bound (surface-de.ts descendFold, the
  // in-loop case analysis): value no-ops, generated only on request.
  const stage2ChainHoist = bnbStage2
    ? `
      let invPScale = 1.0 / pScale;`
    : "";
  const stage2MapHoist = bnbStage2
    ? `
          let bnbSigma = m.p1.x;
          let bnbSigmaSq = bnbSigma * bnbSigma;
          let bnbT = m.bnb.w;
          let needE = params.escapeRadius + bnbT;
          let needESq = needE * needE;
          let bnbG = m.bnb.xyz;
          var invChildScale = 1.0 / (pScale * mapSigma);
          if (kind != 0u) {
            invChildScale = 1.0 / (pScale * m.p0.z);
          }`
    : "";
  const stage2AffineSkipFor = (Wstr: string): string =>
    bnbStage2
      ? `
            let rDir = dot(bnbG, preQ) + bnbT;
            let rEsc = R + best * invChildScale;
            if (rDir > params.escapeRadius && rDir >= rEsc) {
              continue;
            }
            let sTerm = dot(preQ, preQ) * bnbSigmaSq;
            if (sTerm > needESq) {
              let needC = rEsc + bnbT;
              if (needC <= 0.0 || sTerm >= needC * needC) {
                continue;
              }
            }
            if (keptCount == ${Wstr}) {
              let qReq =
                R + max(0.0, max(best * invChildScale, fnWorstKey * invPScale));
              if (rDir >= qReq) {
                continue;
              }
              let need = qReq + bnbT;
              if (sTerm >= need * need) {
                continue;
              }
            }`
      : "";
  const stage2SphereRescale = bnbStage2
    ? `
                invChildScale = 1.0 / (pScale * m.p0.z * sfSigma);`
    : "";
  const stage2FoldSkipFor = (Wstr: string): string =>
    bnbStage2
      ? `
              let rDir = dot(bnbG, pre) + bnbT;
              let rEsc = R + best * invChildScale;
              if (rDir > params.escapeRadius && rDir >= rEsc) {
                continue;
              }
              let sTerm = dot(pre, pre) * bnbSigmaSq;
              if (sTerm > needESq) {
                let needC = rEsc + bnbT;
                if (needC <= 0.0 || sTerm >= needC * needC) {
                  continue;
                }
              }
              if (keptCount == ${Wstr}) {
                let qReq =
                  R +
                  max(0.0, max(best * invChildScale, fnWorstKey * invPScale));
                if (rDir >= qReq) {
                  continue;
                }
                let need = qReq + bnbT;
                if (sTerm >= need * need) {
                  continue;
                }
              }`
      : "";

  const scheduleHelperText = schedule
    ? /* wgsl */ `
// Hybrid schedule helpers. The lens wrappers remain outside these cores,
// so their inverse is applied before global depth zero reaches this switch.
fn scheduleBound(depth: u32) -> vec4f {
  if (depth == 0u) {
    return vec4f(params.boundCenter, params.boundingRadius);
  }
  switch min(depth, params.scheduleDepth) {
    case 1u: { return params.scheduleBound1; }
    case 2u: { return params.scheduleBound2; }
    case 3u: { return params.scheduleBound3; }
    case 4u: { return params.scheduleBound4; }
    default: { return params.scheduleBound5; }
  }
}

fn scheduleEscapeRadius(depth: u32) -> f32 {
  return ${ESCAPE_FACTOR}.0 * scheduleBound(depth).w;
}

fn scheduleMapStart(depth: u32) -> u32 {
  return select(0u, params.mapCount, depth < params.scheduleDepth);
}

fn scheduleMapEnd(depth: u32) -> u32 {
  return select(params.mapCount, params.mapCount + params.scheduleMapCount,
    depth < params.scheduleDepth);
}

fn scheduleSymOrder(depth: u32) -> u32 {
  return select(params.symOrder, 1u, depth < params.scheduleDepth);
}
`
    : "";

  const chaosHelperText = chaos
    ? /* wgsl */ `
const CHAOS_WILDCARD: u32 = 0xffffffffu;

fn chaosPredecessorMask(current: u32) -> u32 {
  let lane = current & 3u;
  switch current >> 2u {
    case 0u: { return params.chaosMask0[lane]; }
    case 1u: { return params.chaosMask1[lane]; }
    case 2u: { return params.chaosMask2[lane]; }
    case 3u: { return params.chaosMask3[lane]; }
    case 4u: { return params.chaosMask4[lane]; }
    default: { return params.chaosMask5[lane]; }
  }
}

// Reverse-chain convention: predecessorMasks[current] carries source bits
// for the effective forward edges source -> current. Root and scheduled B
// levels carry the wildcard, so the first A inverse is unconstrained.
fn chaosAllows(source: u32, current: u32) -> bool {
  return current == CHAOS_WILDCARD ||
    (source < ${chaos.activeStateCount}u &&
      (chaosPredecessorMask(current) & (1u << source)) != 0u);
}

fn chaosChildState(depth: u32, source: u32) -> u32 {
  return ${schedule ? "select(source, CHAOS_WILDCARD, depth < params.scheduleDepth)" : "source"};
}
`
    : "";

  // The per-map STATE BOUND accessors (the affine ladders' per-component
  // descent frame, gated by `stateBounds`): a zero lane means "no
  // per-component fit", so the fallback is the global ball value for
  // value. The CHAIN accessors take a state index: states index the
  // recursive map records, while emitter states past them and the idle
  // wildcard take the fallback (the CPU's `state >= 0 &&
  // de.maps[state] !== undefined` guard).
  const stateBoundHelperText = stateBounds
    ? core4
      ? /* wgsl */ `
fn stateCenterOf4(state: u32, fallback: vec4f) -> vec4f {
  if (state >= params.mapCount) {
    return fallback;
  }
  let bound = maps[state];
  return select(fallback, bound.stateBound, bound.stateRadius.x > 0.0);
}

fn stateRadiusOf4(state: u32, fallback: f32) -> f32 {
  if (state >= params.mapCount) {
    return fallback;
  }
  let bound = maps[state].stateRadius.x;
  return select(fallback, bound, bound > 0.0);
}
`
      : /* wgsl */ `
fn stateCenterOf(state: u32, fallback: vec3f) -> vec3f {
  if (state >= params.mapCount) {
    return fallback;
  }
  let bound = maps[state];
  return select(fallback, bound.stateBound.xyz, bound.stateBound.w > 0.0);
}

fn stateRadiusOf(state: u32, fallback: f32) -> f32 {
  if (state >= params.mapCount) {
    return fallback;
  }
  let bound = maps[state].stateBound.w;
  return select(fallback, bound, bound > 0.0);
}
`
    : "";

  // The descent PROLOGUE both cores open with: the affine
  // final lens, the depth-0 sphere bound, the march-epsilon bail
  // threshold and the cone-footprint depth cap are the same arithmetic on either
  // estimator — one text, interpolated twice, for renameToProbe's
  // reason: a body that is literally the same text cannot drift from
  // itself. (The GLSL affine arm omits the depth cap; that was a Mesa
  // link concession, not a semantic one — the CPU oracle caps both
  // descents identically, and at the GLSL-parity footprint 0 the block
  // is inert either way.)
  const descentPrologue = /* wgsl */ `  let q = vec3f(
    dot(params.finalM0, pIn) + params.finalT0,
    dot(params.finalM1, pIn) + params.finalT1,
    dot(params.finalM2, pIn) + params.finalT2,
  );
  let R = params.boundingRadius;
  let startR = length(q - params.boundCenter);
  let sphereBound = startR - R;
  var best = ${searchStart("finalSigmaMin")};
  var bailBelow = -1e30;
  if (cutoff > 0.0 && sphereBound * params.finalSigmaMin < cutoff) {
    bailBelow = cutoff;
  }
  // Cone-footprint depth cap; footprint <= 0 disables (the
  // GLSL-parity default).
  var maxDepth = params.maxDepth;
${
  schedule
    ? ""
    : `  if (params.footprint > 0.0) {
    let capF = ceil(
      log(params.footprint / (2.0 * R)) / log(params.slowestSigma),
    );
    let floored = max(capF, ${FOOTPRINT_DEPTH_FLOOR}.0);
    maxDepth = min(params.maxDepth, u32(floored));
  }`
}
`;
  return {
    core4Params,
    lift4Text,
    stage2ChainHoist,
    stage2MapHoist,
    stage2AffineSkipFor,
    stage2SphereRescale,
    stage2FoldSkipFor,
    scheduleHelperText,
    chaosHelperText,
    stateBoundHelperText,
    descentPrologue,
  };
}

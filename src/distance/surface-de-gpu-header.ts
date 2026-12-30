import { SPHEREFOLD_MID_MIN_R } from "../bounds/surface-de-state";

import { SURFACE_GPU_UNIFORM_MAP_SLOTS } from "./surface-de-gpu-layout";
import type { SettingsSource } from "./surface-de-gpu-settings";
import type { VariantsSource } from "./surface-de-gpu-variants";

export type HeaderSource = ReturnType<typeof buildHeader>;

export function buildHeader({
  settings,
  variants,
}: {
  settings: SettingsSource;
  variants: VariantsSource;
}) {
  const {
    opts,
    core,
    lens,
    lensPost,
    core4,
    forward,
    siCore,
    mengerCore,
    sphairaCore,
    tiling,
    latticeTiling,
    schedule,
    chaos,
    stateBounds,
    condensationShapes,
    mapsBinding,
    foldRadii,
    balloon,
    groundPlane,
    shapeTrap,
  } = settings;
  const { tail4Block, mapsUniform, frontierBlock, io } = variants;

  // The ground-plane params block at the frozen offset 288 (576
  // under a 4D core) — SHARED with the balloon block (they
  // are mutually exclusive by the throw above, the escape/lens 208..271
  // precedent). Appended after the escape variant block for the escape
  // cores, and after the unconditionally-declared lens block (the
  // balloon's frozen-offset move) for the descent cores. ONE text for
  // both dimensions: the offsets follow from where it is spliced, and
  // the block's own layout is dimension-free.
  const planeStructFields = /* wgsl */ `
  groundY: f32,
  groundFadeStart: f32,
  groundFadeEnd: f32,
  groundBallR: f32,
  groundBallC: vec3f,
  padG0: f32,
  groundAlbedo: vec3f,
  padG1: f32,`;
  // The balloon block, at that same shared offset — extracted
  // beside the plane's when the 4D cores grew a second splice
  // site, for the reason the plane's was extracted first.
  const balloonStructFields = /* wgsl */ `
  balloonCenter: vec3f,
  balloonRho: f32,
  balloonR: f32,
  balloonFar: f32,
  padB0: f32,
  padB1: f32,`;
  // The shape trap's LIVE pose/mode block, appended past the plane block —
  // which is declared UNCONDITIONALLY under the trap (zero-filled when no
  // floor) so this lands at ONE offset per dimension: 336 for the 3D
  // forward cores, 624 for escape4 (module doc's layout row). ONE text for
  // both dimensions, exactly like the plane's.
  const trapStructFields = /* wgsl */ `
  trapR0: vec4f,
  trapR1: vec4f,
  trapR2: vec4f,
  trapP: vec4f,`;
  const condensationStructFields = /* wgsl */ `
  condEmitterCount: u32,
  condDepthMin: u32,
  condDepthMax: u32,
  condShadeCount: u32,`;
  const scheduleStructFields = /* wgsl */ `
  scheduleMapCount: u32,
  scheduleDepth: u32,
  schedulePad0: u32,
  schedulePad1: u32,
  scheduleBound1: vec4f,
  scheduleBound2: vec4f,
  scheduleBound3: vec4f,
  scheduleBound4: vec4f,
  scheduleBound5: vec4f,`;
  const chaosStructFields = /* wgsl */ `
  chaosMask0: vec4u,
  chaosMask1: vec4u,
  chaosMask2: vec4u,
  chaosMask3: vec4u,
  chaosMask4: vec4u,
  chaosMask5: vec4u,`;
  // The sphere-inversion header — the SAME three members at 208 (3D) and 464
  // (4D); packSphereInversionGpuParams / packSphereInversion4GpuParams.
  const siStructFields = /* wgsl */ `
  // (generatorCount n, seedCount s, depth D, termStride s + n - 1)
  siCounts: vec4u,
  // (r, r^2, relative pole floor^2, absolute f32 slack)
  siRadii: vec4f,
  // (uniformUnit, 0, 0, 0) — the radial-reject / nearest-centre search
  siFlags: vec4u,`;
  const headerText = /* wgsl */ `
struct Params {
  boundCenter: vec3f,
  boundingRadius: f32,
  escapeRadius: f32,
  stepScale: f32,
  visibleRadius: f32,
  slowestSigma: f32,
  stepCos: f32,
  stepSin: f32,
  symOrder: u32,
  symPlane: u32,
  mapCount: u32,
  maxDepth: u32,
  itemCount: u32,
  stepsThisPass: u32,
  cutoff: f32,
  footprint: f32,
  marchSteps: u32,
  pixelEps: f32,
  hitFloorEps: f32,
  rasterWidth: u32,
  rasterHeight: u32,
  // Camera-space focal-plane depth for the presentation sidecar's signed
  // circle of confusion. This claims the frozen offset-92 padding word, so
  // every Params ABI size and every following field remain unchanged.
  focusDepth: f32,
  finalM0: vec3f,
  finalT0: f32,
  finalM1: vec3f,
  finalT1: f32,
  finalM2: vec3f,
  finalT2: f32,
  ro: vec3f,
  finalSigmaMin: f32,
  right: vec3f,
  tanHalf: f32,
  up: vec3f,
  aspect: f32,
  fwd: vec3f,
  // The frozen block's former pad1 slot, claimed for the fog
  // density multiplier — packed by every params packer
  // (packSurfaceGpuParams / packEscapeGpuParams / packSurface4GpuParams)
  // from run.fogDensity ?? 1, module doc's offset-204 row. Read only by
  // the shading pass's fog term below (the pure-eval/march bodies never
  // touch it, keeping their generated source textually unchanged).
  fogDensity: f32,${
    // The 4D tail comes FIRST in this chain: a lensed
    // 4D kernel needs both the tail AND its own appended lens4 block, so
    // core4 owns the variant block and the 3D lens fields stay the 3D
    // cores' alone. Every no-lens branch below is textually what it was.
    // The balloon members land at the FROZEN offset 288 (576
    // under a 4D core) by declaring the variant block UNCONDITIONALLY
    // under balloon — zero-filled by the packer when no lens, the
    // module-doc contract, and that rule runs in
    // both dimensions off `tail4Block`.
    core4
      ? /* wgsl */ `
  rotorInvR0: vec4f,
  rotorInvR1: vec4f,
  rotorInvR2: vec4f,
  rotorInvR3: vec4f,
  stepBack4R0: vec4f,
  stepBack4R1: vec4f,
  stepBack4R2: vec4f,
  stepBack4R3: vec4f,
  final4MR0: vec4f,
  final4MR1: vec4f,
  final4MR2: vec4f,
  final4MR3: vec4f,
  final4T: vec4f,
  w0: f32,
  sliceHalfW: f32,
  final4SigmaMin: f32,
  visRadius4: f32,
  radiusCenter4: vec4f,
  radiusMinD: f32,
  radiusInvRange: f32,
  pad4a: f32,
  pad4b: f32,${
    // The escape4 core's own occupant of the 464..575 VARIANT
    // block. One live word — the chain's estimate form — and then the
    // pad that keeps the shared plane block at 576 for every 4D core,
    // which is the 3D cores' `padF` argument one dimension up.
    core === "sphereInv4"
      ? `${siStructFields}${
          tail4Block
            ? /* wgsl */ `
  // 512..575, PAD — the lens4 block's remaining region, so the shared
  // plane block lands at 576 for every 4D core.
  siPad4: array<vec4f, 4>,`
            : ""
        }`
      : core === "escape4"
        ? /* wgsl */ `
  // (logEstimate, twist, 0, 0) — the CHAIN-LEVEL word: .x is the
  // chain's estimate form, 0 linear and 1 Bottcher; .y is the chain
  // twist's on-flag. Both are one number per CHAIN, read once after the
  // orbit (the flag) or once per step (the twist), which is why they
  // ride here and not the maps binding. Nothing else: this block was
  // written after the chain reached the shader mirrors, so it carries no
  // frozen head-link ballast the way the 3D escape core's does.
  esc4Params: vec4f,
  // The chain twist's SO(4) rows + offset, riding the lens4 block's
  // region behind the chain word (480..559 — the twist needs exactly
  // five vec4s of it, and 560..575 stays pad). UNCONDITIONAL members —
  // the body reads them whether or not the shared 4D tail block is
  // declared, and a smaller struct reading the larger buffer is valid
  // WebGPU. Untwisted sessions pack flag 0 and these lanes zero; the
  // kernel then runs the untwisted line verbatim.
  esc4TwistR0: vec4f,
  esc4TwistR1: vec4f,
  esc4TwistR2: vec4f,
  esc4TwistR3: vec4f,
  esc4TwistB: vec4f,${
    tail4Block
      ? /* wgsl */ `
  // 560..575, PAD — the lens4 block's remaining region, which this core
  // can never use (escape4+lens throws) and which exists so the shared
  // plane block below lands at ONE offset across every 4D core.
  padE4: array<vec4f, 1>,`
      : ""
  }`
        : core === "menger4"
          ? /* wgsl */ `
  // (levels, twist, 0, 0) — the CONSTRUCTION word: .x is the FULL carve
  // level count the hit-info's trap normalizes the winning level by (the
  // loop budget is the preview-clamped maxDepth, a different number under
  // the preview tier — which is why this word exists), .y the twist's
  // on-flag, 0 exactly when the resolved twist is trivial (the classic
  // sponge): the flag-lane lesson's own rule, and the body's skip branch.
  men4Params: vec4f,
  // The carve twist's SO(4) rows + offset, riding the lens4 block's
  // region behind the construction word (480..559 — the twist needs
  // exactly five vec4s of it). UNCONDITIONAL members — the body reads
  // them whether or not the shared 4D tail block is declared, and a
  // smaller struct reading the larger buffer is valid WebGPU. The rows
  // are the ROW-MAJOR bytes of the matrix the body applies (the DE's own
  // twistM), applied per level as q <- R q + b.
  men4TwistR0: vec4f,
  men4TwistR1: vec4f,
  men4TwistR2: vec4f,
  men4TwistR3: vec4f,
  men4TwistB: vec4f,${
    tail4Block
      ? /* wgsl */ `
  // 560..575, PAD — the lens4 block's remaining region, which this core
  // can never use (menger4+lens throws) and which exists so the shared
  // plane block below lands at ONE offset across every 4D core.
  padMen4: array<vec4f, 1>,`
      : ""
  }`
          : core === "sphaira4"
            ? /* wgsl */ `
  // (faceCount, termCount, pieceCount, 0) — the TABLE COUNTS: the
  // face/term/piece tables ride binding 1 sphTable, and these three
  // words bound the kernel's scan loops. Everything else this block's
  // region carries is PAD — the counts are the whole construction wire
  // in the params — so the shared plane block lands at 576 for every
  // 4D core (the sphereInv4/escape4/menger4 shape).
  sph4Counts: vec4u,
  // 480..575, PAD.
  sph4Pad: array<vec4f, 6>,`
            : lens || tail4Block
              ? /* wgsl */ `
  lens4MR0: vec4f,
  lens4MR1: vec4f,
  lens4MR2: vec4f,
  lens4MR3: vec4f,
  lens4T: vec4f,
  lens4Params: vec4f,
  // The lens's AUTHORED lengths, the 3D lensFold one dimension up — the fold's
  // radii are dimension-free (SurfaceFoldRadii is SHARED by the two
  // oracles), so this is the same quartet at the 4D block's own offset.
  lens4Fold: vec4f,`
              : ""
  }${balloon ? balloonStructFields : ""}${
    groundPlane || shapeTrap ? planeStructFields : ""
  }${shapeTrap ? trapStructFields : ""}${
    condensationShapes ? condensationStructFields : ""
  }${schedule ? scheduleStructFields : ""}${chaos ? chaosStructFields : ""}`
      : core === "sphereInv"
        ? /* wgsl */ `${siStructFields}
  // 256..271 pad, then the escape/bulb cores' 272..287 pad, so the shared
  // plane block lands at ONE offset (288) across every 3D core.
  siPad: vec4f,
  padF: vec4f,${groundPlane ? planeStructFields : ""}`
        : core === "escape"
          ? /* wgsl */ `
  escM0: vec3f,
  escT0: f32,
  escM1: vec3f,
  escT1: f32,
  escM2: vec3f,
  escT2: f32,
  // (twist, w, derivGrowth, logEstimate) — the CHAIN-LEVEL word, frozen
  // ballast the bodies read no link from EXCEPT its two live lanes: .x
  // is the chain twist's on-flag (the rows above are the twist's matrix
  // rows, .w lanes its offset — the head-link ballast repurposed, since
  // the bodies read every link from the maps binding), and .w is the
  // chain-level estimate form, 0 linear and 1 Bottcher. Both are one
  // number per CHAIN, which is why they ride here and not the maps
  // binding. Flag 0 runs the untwisted lines verbatim, and the packer
  // keeps the head-link bytes in the rows then — absence renders
  // byte-identically.
  escParams: vec4f,
  // The fold-lens lengths' 272..287 slot, PAD here. This core has
  // no lens (escape+lens throws) and its links carry their own lengths on
  // the maps binding — the slot exists so the shared plane/balloon block
  // lands at ONE offset (288) across every 3D core, the same layout-parity
  // argument the 4D map struct's unread lanes already ride.
  padF: vec4f,${groundPlane || shapeTrap ? planeStructFields : ""}${
    shapeTrap ? trapStructFields : ""
  }`
          : core === "bulb"
            ? /* wgsl */ `
  bulbM0: vec3f,
  bulbT0: f32,
  bulbM1: vec3f,
  bulbT1: f32,
  bulbM2: vec3f,
  bulbT2: f32,
  bulbParams: vec4f,
  // The 272..287 fold-lens slot again, PAD: the bulb has no fold at all.
  padF: vec4f,${groundPlane || shapeTrap ? planeStructFields : ""}${
    shapeTrap ? trapStructFields : ""
  }`
            : core === "menger"
              ? /* wgsl */ `
  // The carve's variant block: the twist's rows in the escape head-link
  // lanes' interleave — 208 vec3f row0 + 220 twistB.x, 224 row1 +
  // 236 twistB.y, 240 row2 + 252 twistB.z — and the (levels, twist, 0, 0)
  // word at 256. .x is the FULL carve level count the hit-info's trap
  // normalizes the winning level by (the loop budget is the
  // preview-clamped maxDepth, a different number under the preview tier —
  // which is why this word exists); .y the twist's on-flag, 0 exactly
  // when the resolved twist is trivial (the classic sponge): the
  // flag-lane lesson's own rule, and the body's skip branch. The rows
  // ALWAYS pack (they are the construction — unlike the escape core's,
  // which repurpose ballast the twist only sometimes occupies).
  menM0: vec3f,
  menT0: f32,
  menM1: vec3f,
  menT1: f32,
  menM2: vec3f,
  menT2: f32,
  menParams: vec4f,
  // The fold-lens lengths' 272..287 slot, PAD here. This core has no
  // lens (menger+lens throws) and no fold at all — the slot exists so
  // the shared plane/balloon block lands at ONE offset (288) across
  // every 3D core.
  padF: vec4f,${groundPlane ? planeStructFields : ""}`
              : core === "sphaira"
                ? /* wgsl */ `
  // (faceCount, termCount, pieceCount, 0) — the TABLE COUNTS: the
  // face/term/piece tables ride binding 1 sphTable, and these three
  // words bound the kernel's scan loops. Everything else the variant
  // region carries is PAD — the counts are the whole construction wire
  // in the params — so the shared plane/balloon block lands at ONE
  // offset (288) across every 3D core.
  sphCounts: vec4u,
  // 224..287, PAD.
  sphPad: array<vec4f, 4>,${groundPlane ? planeStructFields : ""}`
                : lens ||
                    balloon ||
                    groundPlane ||
                    condensationShapes ||
                    schedule ||
                    chaos ||
                    tiling
                  ? /* wgsl */ `
  lensM0: vec3f,
  lensT0: f32,
  lensM1: vec3f,
  lensT1: f32,
  lensM2: vec3f,
  lensT2: f32,
  lensParams: vec4f,
  // The lens fold's three AUTHORED lengths — (minRadius,
  // fixedRadius, boxLimit, 0), surfaceFoldRadii's own inputs. The
  // wrapper re-derives the branch algebra from them through foldRadiiOf,
  // exactly as the per-map lanes do; packed zero when there is no lens,
  // which the wrapper never reads.
  lensFold: vec4f,${balloon ? balloonStructFields : ""}${
    groundPlane ? planeStructFields : ""
  }${condensationShapes ? condensationStructFields : ""}${
    schedule ? scheduleStructFields : ""
  }${chaos ? chaosStructFields : ""}`
                  : ""
  }
${
  tiling
    ? latticeTiling
      ? "  tilingGroup: u32,\n  tilingH: f32,\n  tilingPresentationR: f32,\n"
      : "  tilingGroup: u32,\n"
    : ""
}
${
  lensPost
    ? core4
      ? /* wgsl */ `  // APPENDED fold-final post inverse: every older field and optional
  // tail keeps its frozen offset. Translation is separate because vec4
  // rows have no spare lane.
  lens4PostI0: vec4f,
  lens4PostI1: vec4f,
  lens4PostI2: vec4f,
  lens4PostI3: vec4f,
  lens4PostT: vec4f,
`
      : /* wgsl */ `  // APPENDED fold-final post inverse: mat3 rows with inverse
  // translation in each row's aligned spare lane.
  lensPostI0: vec3f,
  lensPostT0: f32,
  lensPostI1: vec3f,
  lensPostT1: f32,
  lensPostI2: vec3f,
  lensPostT2: f32,
`
    : ""
}
}${
    !mapsBinding || siCore || sphairaCore
      ? ""
      : core4
        ? /* wgsl */ `

struct GpuMap4 {
  r0: vec4f,
  r1: vec4f,
  r2: vec4f,
  r3: vec4f,
  t: vec4f,
  p0: vec4f,
  bnb: vec4f,
  p1: vec4f,
  fold: vec4f,
  // The map's own POST-AFFINE inverse (the un-post stage): four rows plus
  // the inverse translation. IDENTITY/zero packed when absent.
  postI0: vec4f,
  postI1: vec4f,
  postI2: vec4f,
  postI3: vec4f,
  postT: vec4f,${
    stateBounds
      ? `
  // The per-map STATE BOUND one dimension up (the affine4 ladder's
  // per-component descent frame): the fit centre (xyzw) and its radius in
  // the next lane's .x; a zero radius means the global ball.
  stateBound: vec4f,
  stateRadius: vec4f,`
      : ""
  }
}`
        : /* wgsl */ `

struct GpuMap {
  r0: vec4f,
  r1: vec4f,
  r2: vec4f,
  p0: vec4f,
  bnb: vec4f,
  p1: vec4f,
  fold: vec4f,
  // The map's own POST-AFFINE inverse (the un-post stage): three rows with
  // the translation in the .w lanes. IDENTITY/zero packed when absent —
  // the unconditional apply is value-exact.
  postI0: vec4f,
  postI1: vec4f,
  postI2: vec4f,${
    stateBounds
      ? `
  // The per-map STATE BOUND (the affine ladder's per-component descent
  // frame): xyz center, w radius; a zero lane means the global ball.
  stateBound: vec4f,`
      : ""
  }
}`
  }

@group(0) @binding(0) var<uniform> params: Params;${
    // The BULB core reads its one map from the params variant block and
    // never touches per-map storage; a declared-but-unused binding would
    // drop out of the auto layout anyway (module doc), so it is not
    // declared and hosts skip buffer 1. The ESCAPE core does declare it
    // (its formula chain is a LIST of forward maps in the same
    // GpuMap layout). Both 4D cores' maps are the 4D layout (GpuMap4) —
    // one binding text for the pair, in the address space `mapsUniform`
    // picks (the maps-load probe, option doc): the bodies index `maps[j]`
    // identically either way, so the variant is exactly this one line.
    !mapsBinding
      ? ""
      : siCore
        ? `
@group(0) @binding(1) var<storage, read> siTable: array<vec4f>;`
        : sphairaCore
          ? `
// The face/term/piece tables — one vec4 pair per face and per term
// (coords in A; [r_or_h, kind, sense] in B), then one [start, length]
// vec4 per tile piece. Layout contract in the sphaira packer's doc.
@group(0) @binding(1) var<storage, read> sphTable: array<vec4f>;`
          : core4
            ? mapsUniform
              ? `
@group(0) @binding(1) var<uniform> maps: array<GpuMap4, ${SURFACE_GPU_UNIFORM_MAP_SLOTS}>;`
              : `
@group(0) @binding(1) var<storage, read> maps: array<GpuMap4>;`
            : `
@group(0) @binding(1) var<storage, read> maps: array<GpuMap>;`
  }
${opts.glassField ? "" : io}
${frontierBlock}${
    forward || siCore || mengerCore || sphairaCore
      ? ""
      : core4
        ? /* wgsl */ `
// Row-major 4×4 apply — every matrix in this core's wire format stores
// the ROW-MAJOR bytes of the matrix the body applies (module doc), so
// application is always dot(row, v); translations ride separately and
// never touch a half-extent (extents transform by the LINEAR
// part alone).
fn mapApply4(m: GpuMap4, x: vec4f) -> vec4f {
  return vec4f(dot(m.r0, x), dot(m.r1, x), dot(m.r2, x), dot(m.r3, x)) + m.t;
}

// The UN-POST stage one dimension up (see mapUnpost): identity/zero rows
// make the absent case a value-exact skip.
fn mapUnpost4(m: GpuMap4, x: vec4f) -> vec4f {
  return vec4f(
    dot(m.postI0, x),
    dot(m.postI1, x),
    dot(m.postI2, x),
    dot(m.postI3, x),
  ) + m.postT;
}

fn mapApplyLinear4(m: GpuMap4, x: vec4f) -> vec4f {
  return vec4f(dot(m.r0, x), dot(m.r1, x), dot(m.r2, x), dot(m.r3, x));
}

// The un-post's LINEAR part — a slab half-extent rides the post-inverse
// rows only (a translation slides a segment's centre, never its extent),
// the CPU's applyLinear4(postInvM, ext) mirrored. Identity rows make it
// the value-exact identity for every map that authors no post.
fn mapUnpostLinear4(m: GpuMap4, x: vec4f) -> vec4f {
  return vec4f(
    dot(m.postI0, x),
    dot(m.postI1, x),
    dot(m.postI2, x),
    dot(m.postI3, x),
  );
}

fn stepSector4(v: vec4f) -> vec4f {
  return vec4f(
    dot(params.stepBack4R0, v),
    dot(params.stepBack4R1, v),
    dot(params.stepBack4R2, v),
    dot(params.stepBack4R3, v),
  );
}

// The view lift's rotor half — the 4D GLSL's uInvRotor * v: world ->
// attractor frame through the transposed pose rotor (the packer stores
// the transpose's ROWS, so this dot-of-rows IS that product).
fn rotorInvApply4(v: vec4f) -> vec4f {
  return vec4f(
    dot(params.rotorInvR0, v),
    dot(params.rotorInvR1, v),
    dot(params.rotorInvR2, v),
    dot(params.rotorInvR3, v),
  );
}

// The rotor matrix's w COLUMN — the GLSL's uInvRotor[3], i.e. the pose
// rotor's w ROW read out of the packed transpose rows: what a
// view-frame w displacement of 1 lifts to, the slab half-extent's
// direction.
fn rotorInvWCol4() -> vec4f {
  return vec4f(
    params.rotorInvR0.w,
    params.rotorInvR1.w,
    params.rotorInvR2.w,
    params.rotorInvR3.w,
  );
}

// The affine final lens (identity/zero when none — the packer's
// contract, like the 3D finalM rows), and its LINEAR part alone for the
// half-extent — a translation slides a segment's centre, never its
// extent.
fn finalApply4(v: vec4f) -> vec4f {
  return vec4f(
    dot(params.final4MR0, v),
    dot(params.final4MR1, v),
    dot(params.final4MR2, v),
    dot(params.final4MR3, v),
  ) + params.final4T;
}

fn finalApplyLinear4(v: vec4f) -> vec4f {
  return vec4f(
    dot(params.final4MR0, v),
    dot(params.final4MR1, v),
    dot(params.final4MR2, v),
    dot(params.final4MR3, v),
  );
}

// Distance from the origin to the segment q + s*e, s in [-1, 1] — the
// slab query's stand-in for length(q) at every radius, escape test and
// ball certificate (the oracle's segmentRadius in the 4D
// GLSL's f32 formulation). At e = 0 the guarded s = 0 branch returns
// length(q) bit for bit, which is what keeps the shipped sliceHalfW 0
// the point query value for value.
fn segmentRadius4(q: vec4f, e: vec4f) -> f32 {
  let ee = dot(e, e);
  var s = 0.0;
  if (ee > 0.0) {
    s = clamp(-dot(q, e) / ee, -1.0, 1.0);
  }
  return length(q + s * e);
}

// The segment parameter s in [-1, 1] at that same closest approach — the
// argmin of the helper above, shared guard and all. Inverse
// maps preserve the segment parameterization, so a chain tuple's s lives
// on the ORIGINAL query segment at any depth; the shade entry lifts the
// radius color through w0 + sStar * sliceHalfW. 0 at e = 0.
fn segmentS4(q: vec4f, e: vec4f) -> f32 {
  let ee = dot(e, e);
  var s = 0.0;
  if (ee > 0.0) {
    s = clamp(-dot(q, e) / ee, -1.0, 1.0);
  }
  return s;
}`
        : /* wgsl */ `
fn mapApply(m: GpuMap, x: vec3f) -> vec3f {
  return vec3f(
    dot(m.r0.xyz, x) + m.r0.w,
    dot(m.r1.xyz, x) + m.r1.w,
    dot(m.r2.xyz, x) + m.r2.w,
  );
}

// The UN-POST stage: the map's own post-affine inverse, applied to the
// swept chain point between the sector sweep and the branch/base-inverse
// machinery (the forward map is Rot_k o P o V o A, so P^-1 sits exactly
// there). IDENTITY/zero rows make the absent case a value-exact skip —
// no branch.
fn mapUnpost(m: GpuMap, x: vec3f) -> vec3f {
  return vec3f(
    dot(m.postI0.xyz, x) + m.postI0.w,
    dot(m.postI1.xyz, x) + m.postI1.w,
    dot(m.postI2.xyz, x) + m.postI2.w,
  );
}

fn stepSector(v: vec3f) -> vec3f {
  let c = params.stepCos;
  let s = params.stepSin;
  if (params.symPlane == 0u) {
    return vec3f(v.x, c * v.y + s * v.z, -s * v.y + c * v.z);
  }
  if (params.symPlane == 1u) {
    return vec3f(c * v.x - s * v.z, v.y, s * v.x + c * v.z);
  }
  return vec3f(c * v.x + s * v.y, -s * v.x + c * v.y, v.z);
}`
  }${
    // The WGSL mirror of surface-de-state.ts's `surfaceFoldRadii`, field
    // for field. The wire carries the three AUTHORED lengths (the packers'
    // own `resolveFoldRadii` output) and the branch algebra is re-derived
    // here rather than packed: three numbers a reader can check against the
    // document beat eight derived ones, which would be eight chances to
    // disagree with the oracle. Cost is a handful of divides ONCE per map
    // per descent level, outside a branch loop that runs up to 81 times.
    // At the classic (0.5, 1, 1) every expression is exactly the literal
    // that shipped — `wall`/`wall2` 1/2, `fixedR`/`invFixedR`/`fixedR2` 1,
    // `innerScale` 0.25, `innerSigma` 4, `outputR` 2 — so an unparameterized
    // document traces bit-identically. Emitted only where a fold branch
    // reads it (the fold cores, or ANY core under the fold-lens wrapper),
    // which keeps every affine kernel's source textually unchanged.
    foldRadii
      ? /* wgsl */ `

struct FoldRadii {
  wall: f32,
  wall2: f32,
  fixedR: f32,
  invFixedR: f32,
  fixedR2: f32,
  innerScale: f32,
  innerSigma: f32,
  outputR: f32,
  midMinR: f32,
}

fn foldRadiiOf(f: vec4f) -> FoldRadii {
  let mR = f.x;
  let fR = f.y;
  let fR2 = fR * fR;
  let mR2 = mR * mR;
  return FoldRadii(
    f.z,
    2.0 * f.z,
    fR,
    1.0 / fR,
    fR2,
    mR2 / fR2,
    fR2 / mR2,
    fR2 / mR,
    ${SPHEREFOLD_MID_MIN_R} * fR,
  );
}`
      : ""
  }`;
  return { headerText };
}

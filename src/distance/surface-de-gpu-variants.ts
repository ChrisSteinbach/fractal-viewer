import { blockSearchWgsl } from "./block-de";
import { SURFACE_LIGHTING_LANE_COUNT } from "../look/surface-lighting";
import {
  tilingReflectionWalls,
  tilingSlabSource,
  type ResolvedFiniteTiling,
} from "../shape/tiling";

import { SURFACE_GPU_BLOCKS_BINDING } from "./surface-de-gpu-layout";
import { shadeParamsWgsl } from "./surface-de-gpu-helpers";
import type { SettingsSource } from "./surface-de-gpu-settings";

export type VariantsSource = ReturnType<typeof buildVariants>;

export function buildVariants({ settings }: { settings: SettingsSource }) {
  const {
    mode,
    width,
    workgroupSize,
    sharedFrontier,
    opts,
    core,
    lens,
    core4,
    forward,
    siCore,
    mengerCore,
    sphairaCore,
    tilingInfo,
    tiling,
    latticeTiling,
    schedule,
    chaos,
    rootHiddenGate,
    stateBounds,
    condensationShapes,
    balloon,
    statusOut,
    groundPlane,
    shapeTrap,
    pattern,
    lighting,
    realLight,
    optics,
    floorPattern,
    material,
  } = settings;

  // The shadeMaps stride token: under either material feature the buffer is 3
  // vec4f per slot ([0] rgb+trap unchanged, [1]/[2] the shared lanes), so EVERY
  // shadeMaps read site's index gains " * 3" through this one string —
  // the four hit-info trap reads and the shade entry's base-color read.
  // Empty when off, keeping the stride-1 text character-identical; a new
  // read site spelled without the token silently reads a finish lane as
  // a trap index, which is what the emitted-source stride test scans for.
  const shadeStride = material ? " * 3" : "";
  // With no recursive A orbit, Palette belongs to the winning root emitter.
  // A finite B prefix contributes no authored color slots of its own.
  const emitterOnlyTrap = condensationShapes
    ? `  if (params.mapCount == 0u) {
    let emitterSlot = clamp(info.firstChoice, 0, i32(params.condShadeCount) - 1);
    info.trap = shadeMaps[emitterSlot${shadeStride}].w;
  }
`
    : "";
  // The 4D tail's VARIANT block (464..575) is declared whenever
  // anything is appended past it, so the shared
  // plane/balloon block lands at ONE offset (576) across every 4D core —
  // the 3D `lens || balloon || groundPlane` rule one dimension up. The
  // packer zero-fills it when there is no lens, exactly as 3D's does.
  // The shape trap appends past THAT (escape4's own 624), so it forces the
  // chain too.
  const tail4Block =
    core4 &&
    (lens ||
      balloon ||
      groundPlane ||
      shapeTrap !== null ||
      condensationShapes !== null ||
      schedule !== null ||
      chaos !== null ||
      (tiling !== null && core === "escape4")); // The slab's register-pressure probe (option doc).
  // Meaningful only under the 4D DESCENT cores — every other core reads
  // `true` unconditionally, so `opts.slabExt` is never even consulted for
  // them and the inertness is structural, not just documented. The
  // escape4 core is 4D and takes no slab at all (a forward orbit cannot
  // thread a segment), so it sits with the 3D cores here.
  const slabExt =
    core4 && !forward && !siCore && !mengerCore && !sphairaCore
      ? (opts.slabExt ?? true)
      : true;
  // The nonlinear slab cover (option doc). Structurally inert outside the
  // 4D descent cores, exactly like slabExt — but a 4D request must be
  // coherent: the cover IS the slab answer, so it requires slabExt on.
  // Under a FINITE tiling it COMPOSES (the split-plus-cover arm below);
  // under the LATTICE arm it still refuses — the lattice walls need their
  // own crossing enumeration and bounded work, which no finite-root
  // table supplies.
  const slabCover =
    core4 && !forward && !siCore && !mengerCore && !sphairaCore
      ? (opts.slabCover ?? false)
      : false;
  if (slabCover && !slabExt) {
    throw new Error(
      "surface-de-gpu: slabCover requires slabExt — the cover is the slab " +
        "answer under the 4D descent cores",
    );
  }
  if (slabCover && latticeTiling) {
    throw new Error(
      "surface-de-gpu: slabCover+lattice tiling is excluded — the " +
        "affine-A1 product's walls need their own crossing enumeration " +
        "and bounded work (the finite groups' root table is not that " +
        "enumeration); tiled lattice 4D sessions run slice 0",
    );
  }
  // The covered descent/lens/hit-info bodies are generated as the POINT
  // estimator (the slabExt:false text) behind an external lift the cover
  // wrapper owns, so every sample is one point query on the lifted
  // segment. The public wrapper keeps the slab-facing machinery.
  const bodySlabExt = slabExt && !slabCover;
  // The tiling composition's own slab answer, for the 4D DESCENT cores
  // under a FINITE group: the wall split (tiling.ts's tilingSlabPieces,
  // baked walls and cut enumerator emitted beside the fold). The core
  // body already takes an external (qIn, qExt) pair under tiling, so the
  // split's folded pieces feed it unchanged; the packer admits
  // sliceHalfW wherever the CPU entries do (slabSupported4), which is
  // what keeps this emission reachable only for systems some slab answer
  // exists for. Every other tiling shape keeps the point wrapper.
  const tiledSlab =
    tiling !== null &&
    !latticeTiling &&
    core4 &&
    !forward &&
    slabExt &&
    !slabCover;
  // The split-plus-COVER composition (the slabCover option doc): a
  // nonlinear fold set under a FINITE group. The split enumerates the
  // folded pieces exactly as the segment-exact arm above does; each
  // piece is then answered by the BOUNDED MIDPOINT COVER over its
  // folded straight segment — the point body sampled at the piece's
  // equally spaced midpoints, `min_i max(0, DE(mid_i) - halfPiece)` —
  // sound per piece by the cover's own triangle-inequality argument, so
  // the composition adds no soundness surface: `min_j
  // max(coverCert_j, clipSdf(mid_j) - halfLen_j)`. The body is the
  // POINT estimator (bodySlabExt false), renamed `surfaceDECovered` by
  // the cover flow, and the composed wrapper's piece loop inlines the
  // cover's sample loop over it — `pieces x SLAB_COVER_PIECES` point
  // descents per query, bounded.
  const tiledSlabCover =
    tiling !== null && !latticeTiling && core4 && !forward && slabCover;
  // A 4D fold/lens wrapper must run before the core's affine-final prologue.
  // Both the lens and finite tiling therefore hoist the view lift and hand an
  // already-lifted vec4 into the otherwise shared core body; the cover does
  // the same (its wrapper seeds the lifted query and its half-extent once,
  // then samples).
  const core4ExternalLift = core4 && (lens || tiling !== null || slabCover);
  // The split's baked walls and cut enumerator — emitted only beside the
  // composed wrappers, keeping every other program's text byte-identical.
  const tilingSlabText =
    tiledSlab || tiledSlabCover
      ? `${tilingSlabSource((tiling as ResolvedFiniteTiling).info, "wgsl", {
          walls: "tilingWalls",
          cuts: "tilingSlabCuts",
        })}\n`
      : "";
  const tilingSlabCutsCap =
    tiledSlab || tiledSlabCover
      ? 2 + tilingReflectionWalls((tiling as ResolvedFiniteTiling).info).length
      : 0;
  // The march-sample path (the balloon's certified stride pair) is
  // DISABLED under the cover: the sample twin is derived from the lens
  // wrapper's own text, and the covered lens wrapper takes an
  // already-lifted point — while the only stride/d-value divergence the
  // pair exists for is the SWIRL lens, which the cover refuses
  // (`slabSupported4`). A non-swirl lens's pair is `vec2f(surfaceDE(...))`
  // in both lanes, so the cover loses nothing by marching its value.
  const marchSample =
    lens &&
    !slabCover &&
    ((mode === "march" && !!opts.balloon) ||
      (mode === "eval" && !!opts.evalStride));
  // The maps-load probe (option doc). Same structural inertness
  // as slabExt — only the 4D descent cores ever consult it.
  const mapsUniform =
    core4 && !forward && !siCore && !mengerCore && !sphairaCore
      ? (opts.mapsUniform ?? false)
      : false;
  if (!Number.isInteger(width) || width < 1) {
    throw new Error(`surface-de-gpu: bad frontier width ${width}`);
  }
  if (
    opts.shadeDeWidth !== undefined &&
    (!Number.isInteger(opts.shadeDeWidth) || opts.shadeDeWidth < 1)
  ) {
    throw new Error(
      `surface-de-gpu: bad shade probe width ${opts.shadeDeWidth}`,
    );
  }
  if (!Number.isInteger(workgroupSize) || workgroupSize < 1) {
    throw new Error(`surface-de-gpu: bad workgroup size ${workgroupSize}`);
  }
  // An active probe width means shade mode's normal/shadow/AO
  // taps call a second, narrower descent (module doc). Equal widths stay
  // a single descent so the "off" state is byte-identical source. The
  // AFFINE cores ignore it: their ladders have one width and no branch
  // fan to cheapen — the GLSL affine arms carry no probe either — so the
  // taps ride the full descent there. Both FRONTIER cores honor it
  // ("fold4" included).
  const probeWidth =
    (core === "fold" || core === "fold4") &&
    mode === "shade" &&
    opts.shadeDeWidth !== undefined &&
    opts.shadeDeWidth !== width
      ? opts.shadeDeWidth
      : null;
  // THE WINNING PIECE: a cover hit lies on ONE sample's level set,
  // `DE(mid_i) = halfPiece`, and everything that lights the hit asks that
  // sample alone. The march knows which one accepted the ray: its value
  // wrapper leaves the argmin sample's segment parameter in the private
  // `slabWinS`, the march stores it in the hit's free state lane (`st.w`,
  // the last distance for every other kernel), and the shade entry seeds
  // `slabWinS` back from there. The hit-info then needs no sixteen-sample
  // search, and the normal/shadow/AO probe (`surfaceDEProbe`) is one point
  // descent with the surface's own slope at the hit.
  //
  // A probe that covers the WHOLE segment with one piece,
  // `max(0, DE(mid) - |e|)`, is a sound bound and useless to light by: at a
  // hit the midpoint is usually nearer the set than |e|, every tap reads 0,
  // the normal vanishes and the first shadow step blacks the pixel out.
  // Measured record, and what the taps cost with all sixteen samples:
  // docs/surface-slice-thickness.md.
  const coverWinnerMarch = slabCover && (mode === "march" || realLight);
  const coveredProbe = slabCover && mode === "shade";
  const probeDe =
    coveredProbe || probeWidth !== null ? "surfaceDEProbe" : "surfaceDE";
  const normalDe = siCore && !optics ? "surfaceNormalDE" : probeDe;
  const floorDe = coveredProbe ? "surfaceDEFloorProbe" : probeDe;
  const W = `${width}u`;
  const arrays = [
    "fcX",
    "fcY",
    "fcZ",
    "fcScale",
    "fcFloor",
    "fcR",
    "fnKey",
    "fnX",
    "fnY",
    "fnZ",
    "fnScale",
    "fnFloor",
    "fnR",
    "fnCert",
    ...(chaos ? ["fcState", "fnState"] : []),
  ];
  const frontierArrayType = (name: string): "f32" | "u32" =>
    name.endsWith("State") ? "u32" : "f32";
  const frontierDecls = sharedFrontier
    ? arrays
        .map(
          (a) =>
            `var<workgroup> ${a}: array<${frontierArrayType(a)}, ${width * workgroupSize}>;`,
        )
        .join("\n")
    : "";
  const privateDecls = sharedFrontier
    ? ""
    : arrays
        .map((a) => `  var ${a}: array<${frontierArrayType(a)}, ${width}>;`)
        .join("\n");
  // Transposed banking: slot-major stride keeps consecutive threads on
  // consecutive shared words. The private variant ignores `li`.
  const ixBody = sharedFrontier
    ? `return slot * ${workgroupSize}u + li;`
    : `return slot;`;
  // The 3D fold frontier's MODULE-SCOPE storage and its index helper.
  // No other core declares either — the affine ladders' four chains live
  // in scalars, the two forward loops have no frontier concept, and
  // fold4's frontier is function-scope private by construction, declared
  // inside its own body — which is also why none of them needs a
  // workgroup budget at any `sharedFrontier` ({@link
  // surfaceGpuWorkgroupBytes}).
  const frontierBlock =
    core !== "fold"
      ? ""
      : `
${frontierDecls}

fn frontierIx(slot: u32, li: u32) -> u32 {
  ${ixBody}
}`;

  // "pose" (the default) keeps the march arm's bench-baseline bytes;
  // "unproject" swaps only the ray derivation + dither (module doc).
  const unproject = mode === "march" && opts.rays === "unproject";
  // march and shade share the ray-state I/O. march "unproject" adds the
  // ShadeParams block (binding 4) it reads rays and dither from — nothing
  // else — plus the hash2 helper; mode "shade" adds the full shading
  // interface on top (bindings 4-9, module doc), no hash2 (no dither).
  const rayIo = `
@group(0) @binding(2) var<storage, read> activeList: array<u32>;
@group(0) @binding(3) var<storage, read_write> states: array<vec4f>;`;
  // The march's status side-channel, one u32 per ACTIVE-LIST
  // SLOT. Binding 5 whether or not the "unproject" arm claimed 4 for
  // ShadeParams, so one host layout serves both march arms.
  const statusIo = statusOut
    ? `
@group(0) @binding(5) var<storage, read_write> statusOut: array<u32>;`
    : "";
  // The ShadeParams struct, shared by march "unproject" and shade. Its
  // calibration member exists ONLY under shade mode + the pattern gate
  // (module doc): a pattern-enabled MARCH kernel's text must stay
  // byte-identical, and the march never reads the member — the host binds
  // one 240-byte buffer to both pipelines of a patterned session, and a
  // struct never reads past its own size.
  const shadePatternCalibrationMember =
    mode === "shade" && pattern
      ? `
  // The pattern calibration quartet (ringsLow, ringsInvSpan, sheetsLow,
  // sheetsInvSpan), at 224 — the pattern arm's native-carrier clamp
  // (GLSL uPatternCalibration order). Declared ONLY under shade + the
  // pattern gate: it closes the struct at 240 there
  // (SURFACE_GPU_SHADE_PATTERN_BYTES), while every other kernel's struct
  // still ends at 224, byte for byte.
  patternCalibration: vec4f,`
      : "";
  const shadeLightingMember = lighting
    ? `${pattern ? "" : "\n  cinematicPatternPad: vec4f,"}
  cinematic: array<vec4f, ${SURFACE_LIGHTING_LANE_COUNT}>,`
    : "";
  // The optical transport's per-pass word. Sits at 240 when the pattern
  // quartet is also declared, at 224 when it is not — the packer mirrors
  // the same conditional offset (SURFACE_GPU_SHADE_OPTICS_BYTES doc).
  // Never co-exists with the lighting tail (the codegen throw above).
  const shadeOpticsMember = optics
    ? `
  // The optical transport's replay-pass word (pass, 0, 0, 0) — one vec4f
  // at the offset the calibration quartet would take (240 under pattern,
  // 224 without it). The host re-packs per replay dispatch.
  transport: vec4f,`
    : "";
  // The pentagrid floor's wire, the shade struct's conditional chain's
  // LAST member — the finish pair's append discipline: no earlier member's
  // offset ever moves, whatever gates close before it.
  const shadeFloorMember = floorPattern
    ? `
  // The pentagrid floor's 32-float wire (fractal/pentagrid-floor.ts's
  // packFloorPentagridUniforms): seed offset xy, rhombus scale, five
  // family normals xy, five phason shifts, the color-rule id, the
  // palette's a/b/c/d, grout — eight vec4f at the offset the conditional
  // members before it close at (the packer mirrors the arithmetic). Read
  // by the pattern-2 floor dispatch below and by the finish room body's
  // reflection branch.
  floorPentagrid: array<vec4f, 8>,`
    : "";
  const balloonLutIo =
    mode === "shade" && balloon
      ? `
@group(0) @binding(10) var balloonLutTex: texture_2d<f32>;`
      : "";
  const hash2Io = `

// Per-pixel march-start dither — surface-material.ts's hash(), fed
// gl_FragCoord.xy parity inputs (pixel centers).
fn hash2(p: vec2f) -> f32 {
  return fract(sin(dot(p, vec2f(12.9898, 78.233))) * 43758.5453);
}`;
  const io =
    mode === "eval"
      ? `
@group(0) @binding(2) var<storage, read> queries: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> results: array<f32>;`
      : mode === "march"
        ? unproject
          ? `${rayIo}${shadeParamsWgsl("")}${statusIo}${hash2Io}`
          : `${rayIo}${statusIo}`
        : `${rayIo}${shadeParamsWgsl(shadePatternCalibrationMember + shadeLightingMember + shadeOpticsMember + shadeFloorMember)}${balloonLutIo}${lighting ? "\n@group(0) @binding(12) var cinematicBackgroundTex: texture_2d<f32>;" : ""}
@group(0) @binding(5) var<storage, read> shadeMaps: array<vec4f>;
@group(0) @binding(6) var<storage, read_write> colorOut: array<${lighting ? "vec4f" : "u32"}>;
@group(0) @binding(7) var lutTex: texture_2d<f32>;
@group(0) @binding(8) var lutSamp: sampler;
@group(0) @binding(9) var<storage, read_write> layerOut: array<u32>;${
            optics
              ? `
@group(0) @binding(13) var<storage, read> opticsMaps: array<vec4f>;
@group(0) @binding(14) var<storage, read_write> transportState: array<vec4f>;
// The transport's status side-channel, ONE u32 per RAY (not per slot —
// the host's replay lists are ray ids): the exit status this pass left,
// or SKIPPED for a classic slot. 4 B per hit ray replaces any readback of
// the 32 B records, exactly the march's own statusOut discipline.
@group(0) @binding(15) var<storage, read_write> transportStatusOut: array<u32>;`
              : ""
          }`;

  // March-arm interpolation points, so the "pose" bench baseline stays
  // byte-identical while "unproject" swaps in the GLSL tracer's ray.
  const marchRd = unproject
    ? `  // The sub-pixel sample position, shade.pixelJitter, in place
  // of the pixel centre this line used to spell as 0.5 — its default.
  let sub = shade.pixelJitter;
  // FULL-IMAGE NDC. A capture BAND is a sub-rectangle of the image, and
  // its ray is the image's ray for the same full-image pixel — derived
  // HERE, from bgOffset/bgExtent against the whole image's invProjView,
  // rather than from a sub-frustum against the band's own raster. The two
  // are the same ray in exact arithmetic and NOT in f32, and the
  // difference is a march start, which a chaotic DE amplifies. On an
  // ordinary frame bgOffset is (0, 0) and bgExtent IS
  // (rasterWidth, rasterHeight), so these are the shipped expressions
  // value for value.
  let full = vec2f(f32(px), f32(py)) + shade.bgOffset;
  let ndcX = ((full.x + sub.x) / shade.bgExtent.x) * 2.0 - 1.0;
  let ndcY = ((full.y + sub.y) / shade.bgExtent.y) * 2.0 - 1.0;
  // The GLSL tracer's unproject (main(): near/far clip points through
  // uInvProjView); params.ro doubles as uCamPos, and the pose basis
  // right/up/fwd/tanHalf/aspect fields are ignored in this mode.
  let nearP = shade.invProjView * vec4f(ndcX, ndcY, -1.0, 1.0);
  let farP = shade.invProjView * vec4f(ndcX, ndcY, 1.0, 1.0);
  let rd = normalize(farP.xyz / farP.w - nearP.xyz / nearP.w);
  let ro = params.ro;`
    : `  // poseRays mirror (scripts/fold-cost-split.harness.ts): NDC pixel
  // centers against the vertical-fov tangent.
  let ndcX = ((f32(px) + 0.5) / f32(params.rasterWidth)) * 2.0 - 1.0;
  let ndcY = ((f32(py) + 0.5) / f32(params.rasterHeight)) * 2.0 - 1.0;
  let rd = normalize(
    params.fwd +
      params.right * (ndcX * params.tanHalf * params.aspect) +
      params.up * (ndcY * params.tanHalf),
  );
  let ro = params.ro;`;
  const marchDither = unproject
    ? `
    // Tiny dithered start (main()'s hash line), flag-gated so agreement
    // runs stay deterministic against the CPU emulator. Fed the JITTERED
    // coordinate so supersampling's passes do not all share one
    // start offset — at the default centre this is the shipped input.
    // AT FULL-IMAGE COORDINATES, the same contract the shade entry's
    // pixel seed and background UV already keep: a capture BAND's own
    // raster row is not the image's row, so hashing the band-local row
    // alone gave every band a different dither phase, and the tiled export
    // a different march start per pixel from the untiled one. bgOffset is
    // (0, 0) on an ordinary frame, where adding it is exact and this is
    // the shipped input value for value.
    if ((shade.flags & 1u) != 0u) {
      t += hash2(full + sub) * shade.tracePixelEps * max(t, 1.0);
    }`
    : "";

  // The lattice carrier's content radius — the SAME estimator authority
  // expression the mandatory ball max reads (the module doc's
  // guard rule): inverse cores use the full visible radius, forward cores
  // the bailout marching ball. The carrier's outer radius is the frozen
  // presentation multiplier times that same authority.
  const latticeRadiusExpr = core4
    ? forward
      ? "params.boundingRadius"
      : "params.visRadius4"
    : forward
      ? "params.boundingRadius"
      : "params.visibleRadius";
  const latticeFadeStartMult =
    tilingInfo?.kind === "lattice"
      ? tilingInfo.tiling.presentation.fadeStartRadius /
        tilingInfo.tiling.radius
      : 0;
  const latticeFadeStartMultText = Number.isInteger(latticeFadeStartMult)
    ? `${latticeFadeStartMult}.0`
    : String(latticeFadeStartMult);
  // The 4D slab coordinate needs the inverse rotor's y row. The packed
  // rotorInv rows ARE the inverse rotor's rows (rotorInvApply4 applies
  // them), so the y row is rotorInvR1 itself — never an assembled column:
  // the GLSL arm assembles across columns because its mat4 is
  // column-indexed; here the row fields already are rows.
  const latticeCarrierArgs = core4
    ? `ro, rd, params.w0, params.rotorInvR1, ${latticeRadiusExpr}, params.tilingPresentationR`
    : `ro, rd, ${latticeRadiusExpr}, params.tilingPresentationR`;
  const latticeContainsCall = (p: string): string =>
    core4
      ? `latticePresentationContains(${p}, params.w0, params.rotorInvR1, ${latticeRadiusExpr}, params.tilingPresentationR)`
      : `latticePresentationContains(${p}, ${latticeRadiusExpr}, params.tilingPresentationR)`;

  // REAL LIGHT'S SEARCHES START FROM A REACH, not from infinity. Its callers
  // know how near a surface has to be to matter to them (the few cells a copy
  // can hold, the step a camera ray may take), so whatever lies further is
  // dropped on sight and a search is over in a fraction of the time. An answer
  // under the reach is the one a search from infinity gives; any other says
  // only "no nearer than that". The reach is an argument handed over in a
  // variable: whoever calls a search sets it first, every time, in the units
  // of the search it calls, and the call may change it.
  //
  // A search handing one on converts the least distance it has so far, and
  // makes it a hair shorter. A flat face of a box fold is the nearest point of
  // many branches, and of many pieces of a thick slice, at once: with a hair
  // more, each of them would take the longest way down to find it again (2.4
  // times the work on a slice of Hyperbox KIFS). So an answer within a hair of
  // the limit also says "no nearer", and `nearer` reads it that way, rounding
  // included.
  const searchStart = (sigma?: string): string =>
    !realLight ? "1e30" : `realLightReach${sigma ? ` / params.${sigma}` : ""}`;
  const handReach = (reach: string, indent: string): string =>
    realLight ? `${indent}realLightReach = 0.999998 * (${reach});\n` : "";
  const nearer = (found: string, best: string): string =>
    `${realLight ? "1.000004 * " : ""}${found} < ${best}`;

  // THE FOLD FAN BY ITS AXES. A box fold offers three preimages per axis, 27
  // or 81 branches a map, and nearly all of them land far outside the level's
  // ball, where a branch changes nothing. Where the columns of the map's
  // inverse are square to each other, r squared is a sum of one term per axis,
  // so an axis whose own term is already out of reach rules out every branch
  // with that preimage. What is left, about one branch in thirty on Mandelbox
  // KIFS, is walked in the usual order.
  //
  // The DISTANCE search drops every branch whose certificate or floor does not
  // come under `best`: it could not lower it. The COLOR search follows the
  // smallest key alone, so it first asks what key the branch nearest on every
  // axis has, then looks only at those that could match it.
  //
  // A condensation band folds its shapes at every branch and a schedule
  // changes the ball by level, so both keep the full loop. A covered thick
  // slice skips whole runs by itself; it goes on doing so where the columns
  // are not square.
  const ordinaryFoldFan =
    (core === "fold" || core === "fold4") &&
    !realLight &&
    !optics &&
    !slabCover;
  const fanByAxes =
    (realLight || ordinaryFoldFan) && !condensationShapes && !schedule;

  // The box search serves point queries in both dimensions. The classic
  // program selects it for a recognized tree during planning. Real light's
  // library also supports its existing all-zero uniform fallback, so a
  // step on the Timeline may change the shape. Optics uses binding 13.
  const byBlocks =
    (realLight || (opts.blocks === true && !opts.glassField && !optics)) &&
    (core === "affine" || core === "affine4") &&
    !condensationShapes &&
    !schedule &&
    !chaos &&
    !stateBounds;
  const blockSearchText = byBlocks
    ? blockSearchWgsl(SURFACE_GPU_BLOCKS_BINDING, rootHiddenGate)
    : "";
  const blockBranch = (
    q: string,
    levels: string,
    sigma: string,
    when = "",
  ): string =>
    byBlocks
      ? `  if (blockTree.half.x > 0.0${when}) {
    let enough = cutoff / params.${sigma};
    return blockDistance(${q}, ${levels}, best, enough) * params.${sigma};
  }
`
      : "";
  const fanAxesVars = (d: 3 | 4, slabExt = false): string => {
    const boxKind =
      ordinaryFoldFan && slabExt
        ? "(kind == 1u || kind == 3u) && !segment"
        : "kind == 1u || kind == 3u";
    const at = ["x", "y", "z", "w"].slice(0, d);
    const rows = at.map((_, r) => `r${r}`);
    const least = (terms: string[], of: string): string =>
      terms.reduce((a, b) => `${of}(${a}, ${b})`);
    const pairs = at.flatMap((_, i) =>
      at.slice(i + 1).map((_, k) => [i, i + 1 + k]),
    );
    return /* wgsl */ `          var fanBoxes = 0u;
          var fanLast = 0u;
          var fanAim = vec${d}f(0.0);
          var fanSide = vec${d}f(0.0);
          var fanSlack = 0.0;
          var fanSquare = false;
          if (${boxKind}) {
${at.map((a, i) => `            let fan${i} = vec${d}f(${rows.map((r) => `m.${r}.${a}`).join(", ")});\n`).join("")}            let fanSq = vec${d}f(${at.map((_, i) => `dot(fan${i}, fan${i})`).join(", ")});
            let fanSkew = ${least(
              pairs.map(([i, k]) => `abs(dot(fan${i}, fan${k}))`),
              "max",
            )};
            fanSquare = fanSkew <= 1.0e-5 * ${least(
              at.map((a) => `fanSq.${a}`),
              "min",
            )};
            let fanTo = ${d === 3 ? "params.boundCenter - vec3f(m.r0.w, m.r1.w, m.r2.w)" : "-m.t"};
            fanAim = vec${d}f(${at.map((_, i) => `dot(fan${i}, fanTo)`).join(", ")}) / fanSq;
            fanSide = sqrt(fanSq);
            fanSlack = 1.0e-4 * length(fanTo);
          }
`;
  };
  // Walk the boxes `open` leaves, given as the text that fills open0, open1
  // and open2: per axis, which of its three preimages can matter.
  const fanWalkText = (d: 3 | 4, open: string, never: string): string => {
    const V = `vec${d}`;
    return /* wgsl */ `              if (kind != 2u && fanSquare) {
                let box = b % ${d === 3 ? "27u" : "81u"};
                if (box == 0u) {
${open}                  let open = ${V}u(open0) + 2u * ${V}u(open1) + 4u * ${V}u(open2);
                  // One bit for each of the 27 boxes of three axes, in order.
                  fanBoxes = open.x *
                    ((open.y & 1u) | ((open.y & 2u) << 2u) | ((open.y & 4u) << 4u)) *
                    ((open.z & 1u) | ((open.z & 2u) << 8u) | ((open.z & 4u) << 16u));
                  fanLast = ${d === 3 ? "1u" : "open.w"};
                  if (${never}) {
                    fanBoxes = 0u;
                  }
                }
                // On to the next box that can matter.
                let rest = select(0u, fanBoxes >> (box % 27u), ((fanLast >> (box / 27u)) & 1u) == 1u);
                if (rest == 0u) {
                  b += 26u - box % 27u;
                  continue;
                }
                b += firstTrailingBit(rest);
              }
`;
  };
  const fanDistanceText = (
    d: 3 | 4,
    extent: boolean,
    width: string,
  ): string => {
    const V = `vec${d}f`;
    // A classic branch may still fill the frontier even when its certificate
    // cannot lower best. The axis bound must settle both decisions.
    const distanceReach = realLight
      ? "let reach = R + min(best / (pScale * m.p0.z * sfSigma), 1.0e30);"
      : `let frontierReach = select(
                    params.escapeRadius,
                    min(params.escapeRadius, R + max(0.0, fnWorstKey / pScale)),
                    keptCount == ${width},
                  );
                  let certReach = R + min(best / (pScale * m.p0.z * sfSigma), 1.0e30);
                  let reach = max(frontierReach, certReach);`;
    return fanWalkText(
      d,
      /* wgsl */ `                  // A ball further out than this cannot lower \`best\`. A little
                  // more than the tests themselves allow, for the rounding
                  // between these sums and theirs. A floor rules nothing out
                  // once \`best\` is inside the shape.
                  ${distanceReach}
                  let far = ${V}(reach * 1.001 + fanSlack)${extent ? " + fanSide * abs(eu)" : ""};
                  let high = ${V}(select(1.0e30, best * 1.0001, best > 0.0));
                  let edge = pScale * absW * m.fold.w;
                  let open0 = (fanSide * abs(pre0 - fanAim) <= far) &
                    (edge * sfSigma * max(dUp, dDn) < high);
                  let open1 = (fanSide * abs(pre1 - fanAim) <= far) &
                    (edge * sfSigma * dUp < high);
                  let open2 = (fanSide * abs(pre2 - fanAim) <= far) &
                    (edge * sfSigma * dDn < high);
`,
      "max(edge * sfRd, pFloor) >= high.x",
    );
  };
  const fanColorText = (d: 3 | 4, extent: boolean): string => {
    const V = `vec${d}f`;
    const one = `${V}(1.0)`;
    // A thick slice's radius is that of the nearest point of its segment.
    const share = (pre: string): string =>
      extent
        ? `max(fanSide * (abs(${pre} - fanAim) - abs(eu)), ${V}(0.0))`
        : `fanSide * abs(${pre} - fanAim)`;
    return fanWalkText(
      d,
      /* wgsl */ `                  // What each axis adds to r squared, for its three preimages.
                  let share0 = ${share("pre0")};
                  let share1 = ${share("pre1")};
                  let share2 = ${share("pre2")};
                  let least = min(share0, min(share1, share2));
                  // The key of the branch nearest on every axis.
                  let edge = pScale * absW * m.fold.w;
                  let side = select(
                    select(dDn, dUp, share1 == least),
                    max(dUp, dDn),
                    share0 == least,
                  );${
                    extent
                      ? `
                  let centre = fanSide * (select(
                    select(pre2, pre1, share1 == least),
                    pre0,
                    share0 == least,
                  ) - fanAim);
                  var top = pScale * (length(centre) - R);`
                      : `
                  var top = pScale * (length(least) - R);`
                  }
                  let floor0 = max(pFloor, edge * max(sfRd, sfSigma * length(side)));
                  if (floor0 > 0.0) {
                    top = max(top, floor0);
                  }
                  top = min(top, lbKey);
                  // As far as a branch may be and still match that, and a
                  // little more for the rounding.
                  let reach = (top / pScale + R) * 1.001 + fanSlack;
                  let far = ${V}(reach * reach - dot(least * least, ${one})) + least * least;
                  let high = ${V}(max(top, 0.0) * 1.0001);
                  let open0 = (share0 * share0 <= far) &
                    (edge * sfSigma * max(dUp, dDn) <= high);
                  let open1 = (share1 * share1 <= far) &
                    (edge * sfSigma * dUp <= high);
                  let open2 = (share2 * share2 <= far) &
                    (edge * sfSigma * dDn <= high);
`,
      "edge * sfRd > high.x",
    );
  };
  // The certificate test the distance search's filter stands in for.
  const dropFarText =
    realLight && fanByAxes
      ? `            // Nothing past \`best\` can lower it.
            if (cert >= best) {
              continue;
            }
`
      : "";
  return {
    shadeStride,
    emitterOnlyTrap,
    tail4Block,
    slabExt,
    slabCover,
    bodySlabExt,
    tiledSlab,
    tiledSlabCover,
    core4ExternalLift,
    tilingSlabText,
    tilingSlabCutsCap,
    marchSample,
    mapsUniform,
    probeWidth,
    coverWinnerMarch,
    coveredProbe,
    probeDe,
    normalDe,
    floorDe,
    W,
    arrays,
    frontierArrayType,
    privateDecls,
    frontierBlock,
    io,
    marchRd,
    marchDither,
    latticeRadiusExpr,
    latticeFadeStartMultText,
    latticeCarrierArgs,
    latticeContainsCall,
    searchStart,
    handReach,
    nearer,
    fanByAxes,
    blockSearchText,
    blockBranch,
    fanAxesVars,
    fanDistanceText,
    fanColorText,
    dropFarText,
  };
}

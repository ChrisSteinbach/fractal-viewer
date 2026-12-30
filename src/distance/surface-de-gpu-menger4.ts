import type { KernelContext, KernelCore } from "./surface-de-gpu-context";

export function buildMenger4({ settings }: KernelContext): KernelCore {
  const { pattern, source4CtorArg, tilingCtorArg, balloonCtorArg } = settings;

  // The menger4 hit-info: the 3D one behind the view lift — the same
  // winning-level trap (the FULL level count in men4Params.x), rings and
  // sheets off the twisted orbit's closest approaches. `sheets` still
  // reads q.y: the carve runs in the ATTRACTOR frame, exactly as the 4D
  // escape orbit's own does.
  const menger4HitInfoText = /* wgsl */ `fn surfaceDEHitInfo(p: vec3f, li: u32) -> SurfaceHitInfo {
  var info = SurfaceHitInfo(0, 0.0, 1.0, 1.0, 0.0${source4CtorArg}${tilingCtorArg}${balloonCtorArg});
  let p4 = liftMenger4(p);
  var d = mengerBoxDistance4(p4);
  var qx = p4.x;
  var qy = p4.y;
  var qz = p4.z;
  var qw = p4.w;
  var s = 1.0;
  var level = 0u;
  let twist = params.men4Params.y != 0.0;
  for (var i = 0u; i < params.maxDepth; i++) {
    if (twist) {
      let t = vec4f(qx, qy, qz, qw);
      qx = dot(params.men4TwistR0, t) + params.men4TwistB.x;
      qy = dot(params.men4TwistR1, t) + params.men4TwistB.y;
      qz = dot(params.men4TwistR2, t) + params.men4TwistB.z;
      qw = dot(params.men4TwistR3, t) + params.men4TwistB.w;
    }
    info.rings = min(info.rings, length(vec4f(qx, qy, qz, qw)) / params.boundingRadius);
    info.sheets = min(info.sheets, abs(qy) / params.boundingRadius);
    let ax = mengerSawtooth4(qx * s) - 1.0;
    let ay = mengerSawtooth4(qy * s) - 1.0;
    let az = mengerSawtooth4(qz * s) - 1.0;
    let aw = mengerSawtooth4(qw * s) - 1.0;
    s *= 3.0;
    let rx = abs(1.0 - 3.0 * abs(ax));
    let ry = abs(1.0 - 3.0 * abs(ay));
    let rz = abs(1.0 - 3.0 * abs(az));
    let rw = abs(1.0 - 3.0 * abs(aw));
    let c =
      (max(
        min(rx, ry),
        max(
          min(rx, rz),
          max(
            min(rx, rw),
            max(min(ry, rz), max(min(ry, rw), min(rz, rw))),
          ),
        ),
      ) -
        1.0) /
      s;
    if (c > d) {
      d = c;
      level = i;
    }
  }
  info.trap = select(
    0.0,
    clamp(f32(level) / (params.men4Params.x - 1.0), 0.0, 1.0),
    params.men4Params.x > 1.5,
  );
  info.rings = clamp(info.rings, 0.0, 1.0);
  info.sheets = clamp(info.sheets, 0.0, 1.0);
${pattern ? `  info.source4 = vec4f(p, 0.0);` : ""}
  return info;
}`;

  // The MENGER4 core: the carve chain one dimension up
  // (menger-de-4d.ts's runMengerChain4) behind the 4D cores' view lift —
  // the estimator the (absent, by decision) 4D GLSL fallback would
  // march. The one genuinely new part is the FOURTH carve axis, whose
  // term is the max over the six coordinate pairs of the pair's MIN —
  // "at least two of four coordinates in middle thirds", the 3D
  // median's mirror image (there three axes make both forms the
  // median; here only max-of-mins reads the right order statistic).
  const menger4DescentText = /* wgsl */ `
// The view lift, INLINED rather than reaching for rotorInvApply4: that
// helper is emitted for the 4D DESCENT cores only (liftEscape4's own
// reasoning). A rotation is an isometry, so the estimate survives the
// lift untouched. No half-extent register — the packer pins sliceHalfW
// to 0 for this core (the carve estimator has no segment cover).
fn liftMenger4(pIn: vec3f) -> vec4f {
  let pv = vec4f(pIn, params.w0);
  return vec4f(
    dot(params.rotorInvR0, pv),
    dot(params.rotorInvR1, pv),
    dot(params.rotorInvR2, pv),
    dot(params.rotorInvR3, pv),
  );
}

// GLSL mod(x, 2) — the 3D menger core's sawtooth, one dimension up
// (the twin-file convention: the vector arithmetic is duplicated, the
// constants are not).
fn mengerSawtooth4(x: f32) -> f32 {
  return x - 2.0 * floor(x / 2.0);
}

// sdBox(p, 1) in R4 — the construction's own box.
fn mengerBoxDistance4(p: vec4f) -> f32 {
  let q4 = abs(p) - vec4f(1.0);
  let m = max(q4, vec4f(0.0));
  return length(m) + min(max(max(q4.x, q4.y), max(q4.z, q4.w)), 0.0);
}

// menger-de-4d.ts's runMengerChain4, statement for statement — the 3D
// body's loop with the fourth axis carried through the twist, the
// sawtooth and the indicators, and the 4D carve term's max-of-mins.
// The twist flag skips the identity mat-vec value-exactly (the packer's
// trivialTwist lane).
fn surfaceDE(pIn: vec3f, cutoff: f32, li: u32) -> f32 {
  let p4 = liftMenger4(pIn);
  var d = mengerBoxDistance4(p4);
  var qx = p4.x;
  var qy = p4.y;
  var qz = p4.z;
  var qw = p4.w;
  var s = 1.0;
  let twist = params.men4Params.y != 0.0;
  for (var i = 0u; i < params.maxDepth; i++) {
    if (twist) {
      let t = vec4f(qx, qy, qz, qw);
      qx = dot(params.men4TwistR0, t) + params.men4TwistB.x;
      qy = dot(params.men4TwistR1, t) + params.men4TwistB.y;
      qz = dot(params.men4TwistR2, t) + params.men4TwistB.z;
      qw = dot(params.men4TwistR3, t) + params.men4TwistB.w;
    }
    let ax = mengerSawtooth4(qx * s) - 1.0;
    let ay = mengerSawtooth4(qy * s) - 1.0;
    let az = mengerSawtooth4(qz * s) - 1.0;
    let aw = mengerSawtooth4(qw * s) - 1.0;
    s *= 3.0;
    let rx = abs(1.0 - 3.0 * abs(ax));
    let ry = abs(1.0 - 3.0 * abs(ay));
    let rz = abs(1.0 - 3.0 * abs(az));
    let rw = abs(1.0 - 3.0 * abs(aw));
    // The level's carve term in R4: (second-largest(r) - 1)/s — the
    // max over the six coordinate pairs of the pair's MIN, the pair of
    // the two largest values' min being the second-largest.
    let c =
      (max(
        min(rx, ry),
        max(
          min(rx, rz),
          max(
            min(rx, rw),
            max(min(ry, rz), max(min(ry, rw), min(rz, rw))),
          ),
        ),
      ) -
        1.0) /
      s;
    if (c > d) {
      d = c;
    }
  }
  return d;
}`;
  return {
    rawCoreHitInfoText: menger4HitInfoText,
    rawDescentBlock: `// estimateMengerDistance4 (menger-de-4d.ts) behind the 4D cores'
// view lift — the carve chain one dimension up. No fragment mirror:
// the 4D carve is compute-only (the escape4 verdict).
${menger4DescentText}`,
  };
}

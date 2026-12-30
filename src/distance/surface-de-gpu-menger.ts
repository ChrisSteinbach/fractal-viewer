import type { KernelContext, KernelCore } from "./surface-de-gpu-context";

export function buildMenger({ settings }: KernelContext): KernelCore {
  const { pattern, source4CtorArg } = settings;

  // The menger hit-info: the carve chain's colors-only twin — the
  // winning level's fraction (mengerTrap, normalized by the FULL level
  // count in menParams.x, not the clamped maxDepth), plus the
  // escape/bulb bodies' rings/sheets vocabulary on the carve's twisted
  // orbit: the closest radial and y-plane approaches of the twisted
  // coordinate, measured AFTER the twist and BEFORE the fold at every
  // level, normalized by the box ball. firstChoice stays 0 — the carve
  // chooses no map (the chain applies no per-map selection). The
  // liftMenger4/mengerBoxDistance4/mengerSawtooth4 helpers are emitted
  // inside the menger4 descent block only; WGSL allows the module-scope
  // forward reference (the escape4 hit-info's own liftEscape4 call).
  const mengerHitInfoText = /* wgsl */ `fn surfaceDEHitInfo(p: vec3f, li: u32) -> SurfaceHitInfo {
  var info = SurfaceHitInfo(0, 0.0, 1.0, 1.0, 0.0${source4CtorArg});
  var d = mengerBoxDistance(p);
  var qx = p.x;
  var qy = p.y;
  var qz = p.z;
  var s = 1.0;
  var level = 0u;
  let twist = params.menParams.y != 0.0;
  for (var i = 0u; i < params.maxDepth; i++) {
    if (twist) {
      let t = vec3f(qx, qy, qz);
      qx = dot(params.menM0, t) + params.menT0;
      qy = dot(params.menM1, t) + params.menT1;
      qz = dot(params.menM2, t) + params.menT2;
    }
    info.rings = min(info.rings, length(vec3f(qx, qy, qz)) / params.boundingRadius);
    info.sheets = min(info.sheets, abs(qy) / params.boundingRadius);
    let ax = mengerSawtooth(qx * s) - 1.0;
    let ay = mengerSawtooth(qy * s) - 1.0;
    let az = mengerSawtooth(qz * s) - 1.0;
    s *= 3.0;
    let rx = abs(1.0 - 3.0 * abs(ax));
    let ry = abs(1.0 - 3.0 * abs(ay));
    let rz = abs(1.0 - 3.0 * abs(az));
    let da = max(rx, ry);
    let db = max(ry, rz);
    let dc = max(rz, rx);
    let c = (min(da, min(db, dc)) - 1.0) / s;
    if (c > d) {
      d = c;
      level = i;
    }
  }
  // The winning level's fraction — the CPU oracle's mengerTrap, which
  // normalizes by the FULL level count (de.levels) while the loop above
  // runs the preview-clamped maxDepth. 0 for a single-level carve, both
  // here and there.
  info.trap = select(
    0.0,
    clamp(f32(level) / (params.menParams.x - 1.0), 0.0, 1.0),
    params.menParams.x > 1.5,
  );
  info.rings = clamp(info.rings, 0.0, 1.0);
  info.sheets = clamp(info.sheets, 0.0, 1.0);
${pattern ? `  info.source4 = vec4f(p, 0.0);` : ""}
  return info;
}`;

  // The MENGER cores: menger-de.ts / menger-de-4d.ts's carve chain —
  // the twisted mod-Menger sponge's single-chain estimator, the
  // SURFACE_MENGER GLSL arm's f32 formulation (surface-material-glsl-menger.ts, the
  // fallback this core replaces on the compute route). Structurally the
  // bulb core: no descent, no frontier, no orbit, so cutoff is accepted
  // for signature parity and ignored (every return IS the cutoff-0
  // result, trivially the cutoff contract) and li never indexes
  // anything. Plain params.maxDepth — the LEVEL budget; no footprint
  // cap, like the GLSL arm. NOT a forward orbit and NOT chaotic: the
  // carve is an isometry per level over a bounded chain, so no
  // ensemble/ring/flip classifier exists for its leg — the descent
  // legs' fail=0 gate pins it (the bench's M9/M10).
  const mengerDescentText = /* wgsl */ `
// GLSL mod(x, 2): x - 2*floor(x/2) — the sawtooth cell fold's
// coordinate, duplicated from menger-de.ts under the twin-file
// convention (the estimator is the text the mirrors are written
// against).
fn mengerSawtooth(x: f32) -> f32 {
  return x - 2.0 * floor(x / 2.0);
}

// sdBox(p, 1) — the construction's own box, read UNTWISTED: the twist
// applies between levels, exactly as KentaYoshii/Raymarcher's loop does
// (menger-de.ts's THE ESTIMATE paragraph).
fn mengerBoxDistance(p: vec3f) -> f32 {
  let q3 = abs(p) - vec3f(1.0);
  let m = max(q3, vec3f(0.0));
  return length(m) + min(max(q3.x, max(q3.y, q3.z)), 0.0);
}

// menger-de.ts's runMengerChain, statement for statement: the box, then
// per level q <- R q + b (the twist, an isometry of R3 — which is what
// makes the running max a true lower bound at every twist), the
// sawtooth cell fold, s *= 3, the middle-third indicators, and
// (median(r) - 1)/s — the level's carve. The twist flag skips the
// identity mat-vec value-exactly (the packer's trivialTwist lane —
// 1.0*q + 0.0*other + 0.0 is q exactly, so both arms of the branch
// agree with the CPU's unconditional application).
fn surfaceDE(pIn: vec3f, cutoff: f32, li: u32) -> f32 {
  var d = mengerBoxDistance(pIn);
  var qx = pIn.x;
  var qy = pIn.y;
  var qz = pIn.z;
  var s = 1.0;
  let twist = params.menParams.y != 0.0;
  for (var i = 0u; i < params.maxDepth; i++) {
    if (twist) {
      let t = vec3f(qx, qy, qz);
      qx = dot(params.menM0, t) + params.menT0;
      qy = dot(params.menM1, t) + params.menT1;
      qz = dot(params.menM2, t) + params.menT2;
    }
    let ax = mengerSawtooth(qx * s) - 1.0;
    let ay = mengerSawtooth(qy * s) - 1.0;
    let az = mengerSawtooth(qz * s) - 1.0;
    s *= 3.0;
    let rx = abs(1.0 - 3.0 * abs(ax));
    let ry = abs(1.0 - 3.0 * abs(ay));
    let rz = abs(1.0 - 3.0 * abs(az));
    // The level's carve term: (median(r) - 1)/s — the min of the three
    // pair-maxima, the field's form, kept rather than a sort because
    // the CPU oracle writes exactly this expression.
    let da = max(rx, ry);
    let db = max(ry, rz);
    let dc = max(rz, rx);
    let c = (min(da, min(db, dc)) - 1.0) / s;
    if (c > d) {
      d = c;
    }
  }
  return d;
}`;
  return {
    rawCoreHitInfoText: mengerHitInfoText,
    rawDescentBlock: `// estimateMengerDistance (menger-de.ts) — the twisted mod-Menger
// carve's single-chain estimator, the SURFACE_MENGER GLSL arm's twin.
${mengerDescentText}`,
  };
}

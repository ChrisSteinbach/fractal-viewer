import { BULB_POWER } from "./bulb-de";

import { bulbPow8Text } from "./surface-de-gpu-helpers";
import type { KernelContext, KernelCore } from "./surface-de-gpu-context";

export function buildEscape({ settings }: KernelContext): KernelCore {
  const {
    shapeTrapGeometry,
    pattern,
    source4CtorArg,
    trapCtorArg,
    tilingCtorArg,
    balloonCtorArg,
    trapDecl,
    trapStep,
    trapFinal,
    trapGeometryDecl,
    trapGeometryStep,
  } = settings;

  // Escape hit-info (the GLSL SURFACE_ESCAPE shading overload, term for
  // term): the same forward orbit with the classic escape-time
  // extras — trap is the CONTINUOUS ESCAPE FRACTION (the
  // canonical Mandelbox palette coordinate), rings/sheets the orbit's
  // closest radial / y-plane approaches — the same trap vocabulary the
  // descent variants feed the shared color sources. firstChoice is
  // always 0 (one map). Colors-only convention (the fold twin's): the
  // GLSL overload also returns the DE, so its dr accumulator is the one
  // value-side term trimmed here.
  const escapeHitInfoText = /* wgsl */ `
// linkPostForward is DEFINED ONCE, in escapeDescentText below — every
// escape kernel (eval, march, shade) includes that text, so re-declaring
// the helper here would collide in the shade kernel (march hit-info walks
// the same links). See the descent's own comment.
fn surfaceDEHitInfo(p: vec3f, li: u32) -> SurfaceHitInfo {
  var info = SurfaceHitInfo(0, 0.0, 1.0, 1.0, 0.0${source4CtorArg}${trapCtorArg}${tilingCtorArg}${balloonCtorArg});
  let q = foldQuerySector(p);
  var v = q;
  var r = length(v);
  let n = params.mapCount;
  let steps = params.maxDepth * n;
  var link = 0u;
  var escapedAt = steps;
  // The growth factor of the link whose application produced the current
  // r — the head link's until a step has run, so a one-link document
  // reads maps[0].p0.z at every step exactly as it did before the chain.
  var growth = maps[0].p0.z;
  // And its DEGREE, 0 until a step has run — which is also what a
  // FOLD leaves here, so a fold-only chain reads the constant-factor arm
  // below at every step exactly as it did before.
  var lastPower = 0.0;${trapDecl}
  // The CHAIN TWIST's per-eval anchor — the value body's hoist, so the
  // hit-info colors exactly the geometry the value body drew.
  var twistAnchor = vec3f(0.0);
  if (params.escParams.x != 0.0) {
    twistAnchor = vec3f(
      dot(params.escM0, q) + params.escT0,
      dot(params.escM1, q) + params.escT1,
      dot(params.escM2, q) + params.escT2,
    );
  }
  for (var i = 0u; i < steps; i++) {
    if (r > params.boundingRadius) {
      escapedAt = i;
      break;
    }
    let L = maps[link];
    let kind = u32(L.p0.x);
    var y = vec3f(
      dot(L.r0.xyz, v) + L.r0.w,
      dot(L.r1.xyz, v) + L.r1.w,
      dot(L.r2.xyz, v) + L.r2.w,
    );
    // The FOLD family, GUARDED. The two tests below are
    // exhaustive by NEGATION over {1, 2, 3} alone, so a power kind has to
    // be kept out of them rather than added beside them — kind 4u
    // satisfies both \`!= 2u\` and \`!= 1u\` and would silently run both
    // folds. That hazard is this module's own doc's reason for making the
    // Mandelbulb a sixth CORE rather than a fourth kind; the guard is what
    // makes a fourth and fifth kind safe on the chain core.
    if (kind < 4u) {
      if (kind != 2u) {
        // The link's own AUTHORED box wall — escape-de.ts's foldAxis(t, wall).
        y = clamp(y, vec3f(-L.fold.z), vec3f(L.fold.z)) * 2.0 - y;
      }
      if (kind != 1u) {
        // ...and its own sphere shell, SQUARED on the wire exactly as
        // EscapeLink keeps it: fR2 / clamp(r2, mR2, fR2).
        let f = L.fold.y / clamp(dot(y, y), L.fold.x, L.fold.y);
        y *= f;
      }
    } else if (kind == 4u) {
      // The triplex 8th power — the value body's branch minus its localL,
      // which this colors-only body does not track.
      y = bulbPow8(y, dot(y, y));
    } else {
      // The quaternion square on span{1, i, j}, closed there because the
      // \`v x v\` term drops.
      y = vec3f(y.x * y.x - y.y * y.y - y.z * y.z, 2.0 * y.x * y.y, 2.0 * y.x * y.z);
    }
    // The link's own POST-AFFINE, forward, before the +q offset (the
    // escape packer stores the forward post on the lanes). The CHAIN
    // TWIST wraps the whole sum, exactly as the value body applies it —
    // the hit-info colors what the value body's geometry drew.
    // The link's own POST-AFFINE, forward, before the +q offset (the
    // escape packer stores the forward post on the lanes). The CHAIN
    // TWIST wraps the whole sum — R·f + the hoisted anchor — exactly as
    // the value body applies it (the hit-info colors what the value
    // body's geometry drew).
    let f = linkPostForward(L, L.p0.y * y);
    if (params.escParams.x != 0.0) {
      v = vec3f(
        dot(params.escM0, f),
        dot(params.escM1, f),
        dot(params.escM2, f),
      ) + twistAnchor;
    } else {
      v = f + q;
    }
    r = length(v);
    growth = L.p0.z;
    // The DEGREE of the link that produced this r — 0 for a
    // fold, which is asymptotically affine and has no exponent to
    // multiply.
    lastPower = select(select(0.0, 2.0, kind == 5u), ${BULB_POWER}.0, kind == 4u);
    info.rings = min(info.rings, r / params.boundingRadius);
    info.sheets = min(info.sheets, abs(v.y) / params.boundingRadius);${trapStep(
      "v",
      "i",
    )}
    link++;
    if (link == n) {
      link = 0u;
    }
  }
  // The CONTINUOUS escape count — the GLSL arm's escFrac term for
  // term (see surface-material.ts for why the raw integer reads as confetti).
  // Normalized by params.maxDepth, NOT by the chain's maxDepth * n step
  // budget, which would confine a long chain to the bottom of its palette
  // ramp; the GLSL arm carries the argument.
  //
  // Which interpolant reads the terminal radius depends on the
  // link that produced it. A fold grows by a constant factor, so the
  // ratio of logs linearises it; a power map multiplies the exponent,
  // so the count is \`log(log r / log R) / log d\` — the bulb core's own
  // expression, with the link's degree in place of its 8.
  var escFrac = 0.0;
  if (escapedAt < steps) {
    if (lastPower > 1.0) {
      escFrac = clamp(log(log(r) / log(params.boundingRadius)) / log(lastPower), 0.0, 1.0);
    } else if (growth > 1.0) {
      escFrac = clamp(log(r / params.boundingRadius) / log(growth), 0.0, 1.0);
    }
  }
  info.trap =
    clamp((f32(escapedAt) - escFrac) / f32(params.maxDepth), 0.0, 1.0);
  info.rings = clamp(info.rings, 0.0, 1.0);
  info.sheets = clamp(info.sheets, 0.0, 1.0);${trapFinal}
${pattern ? `  info.source4 = vec4f(p, 0.0);` : ""}
  return info;
}`;

  // The ESCAPE core: escape-de.ts's estimateEscapeDistance —
  // the forward fold orbit with the Buddhi/Rrrola scalar derivative,
  // DE = |v| / dr — in the SURFACE_ESCAPE GLSL arm's f32 formulation
  // (surface-material-glsl-escape.ts, the variant this core replaces on the compute
  // route). No descent, no frontier, no prunes: the loop is fixed-cost,
  // so `cutoff` is accepted for signature parity and ignored (every
  // return IS the cutoff-0 result, trivially the cutoff contract) and
  // `li` never indexes anything (the affine ladder's precedent). Plain
  // params.maxDepth — the orbit's iteration budget; no footprint cap,
  // like the GLSL arm.
  //
  // THE CHAIN: the orbit CYCLES through `params.mapCount` links
  // read from the maps storage binding — slot `i mod n`, Mandelbulber2's
  // `seq->GetSequence(i)`, with `+ q` and the bailout test after EACH link
  // (chaining them fattens the set to 37.1% of the bailout ball at six
  // links against cycling's 0.2%, which is the Mandelbrot form's "the
  // object WAS its own bounding sphere" returning). A PASS is one full
  // cycle, so the loop runs `maxDepth * n` single-link steps and `maxDepth`
  // keeps meaning "how many times is each link applied" — the preview
  // clamp's contract at any chain length. Every link contributes its own
  // factor to the ONE shared `dr`, whose `+ 1` (the per-link offset's own
  // derivative) floors it once per link.
  const escapeDescentText = /* wgsl */ `${bulbPow8Text}
// The link's own POST-AFFINE, read FORWARD off the post lanes (the escape
// packer stores the FORWARD post rows + translation there — each packer
// transfers its own oracle's numbers). Identity/zero when absent.
fn linkPostForward(L: GpuMap, x: vec3f) -> vec3f {
  return vec3f(
    dot(L.postI0.xyz, x) + L.postI0.w,
    dot(L.postI1.xyz, x) + L.postI1.w,
    dot(L.postI2.xyz, x) + L.postI2.w,
  );
}

// escape-de.ts's foldQueryIntoSector — the kaleidoscope as a
// QUERY-SPACE wedge fold applied ONCE before the orbit, never as an orbit
// operation (the escape set of v <- F(v) + p inherits a rotation only
// where F commutes with it). DIHEDRAL, and forced rather than chosen: the
// chaos game's cyclic fold jumps across sector seams, and a discontinuous
// map has no Lipschitz bound, so the estimate would certify empty balls
// through the seam. g is 1-Lipschitz and an isometry per sector, so the
// marching ball does not move and dr needs no new term. symOrder <= 1
// returns the point untouched — what keeps an unsymmetrised document
// bit-identical to the pre-chain kernel's. Plane codes are SYM_PLANE_CODE's
// (0 = yz, 1 = xz, 2 = xy), axes the oracle's own ia/ib.
fn foldQuerySector(p: vec3f) -> vec3f {
  if (params.symOrder <= 1u) {
    return p;
  }
  let a = select(p.x, p.y, params.symPlane == 0u);
  let b = select(p.z, p.y, params.symPlane == 2u);
  let sector = 6.283185307179586 / f32(params.symOrder);
  // Rotate BACK by the nearest whole sector, then mirror across the first
  // axis: the reflection group's fundamental-domain retraction. A tie
  // exactly on a boundary is consistent either way it rounds (the two
  // roundings differ by a reflection the mirror undoes).
  let turn = round(atan2(b, a) / sector) * sector;
  let c = cos(turn);
  let s = sin(turn);
  let fa = a * c + b * s;
  let fb = abs(b * c - a * s);
  if (params.symPlane == 0u) {
    return vec3f(p.x, fa, fb);
  }
  if (params.symPlane == 1u) {
    return vec3f(fa, p.y, fb);
  }
  return vec3f(fa, fb, p.z);
}

fn surfaceDE(pIn: vec3f, cutoff: f32, li: u32) -> f32 {
  let q = foldQuerySector(pIn);
  var v = q;
  var dr = 1.0;
  var r = length(v);
  let n = params.mapCount;
  let steps = params.maxDepth * n;
  var link = 0u;${trapGeometryDecl}
  // The CHAIN TWIST's per-eval anchor — R·q + twistB — hoisted out of the
  // loop so a step pays one mat-vec and one add, the CPU oracle's own
  // factoring (escape-de.ts's CHAIN TWIST paragraph; the bench twin
  // mirrors this hoist). Flag 0 keeps it zero and the step untwisted.
  var twistAnchor = vec3f(0.0);
  if (params.escParams.x != 0.0) {
    twistAnchor = vec3f(
      dot(params.escM0, q) + params.escT0,
      dot(params.escM1, q) + params.escT1,
      dot(params.escM2, q) + params.escT2,
    );
  }
  for (var i = 0u; i < steps; i++) {
    // The ORBIT BAILOUT, not the marching ball: the set is defined by the
    // orbit staying inside ESCAPE_TIME_RADIUS, while boundingRadius is
    // the QUERY-space ball the tracer enters/exits against — grown by the
    // chain twist's offset length, so it cannot double as this test.
    // escape-de.ts's MARCHING BALL paragraph carries the argument.
    if (r > params.escapeRadius) {
      break;
    }
    // The chain's cycle: link i mod n, which is the single map itself at
    // n = 1. GpuMap rows carry the FORWARD affine here (M row j in
    // r{j}.xyz, t.{xyz} in the .w lanes) and p0 is the GLSL uEscParams
    // quartet (foldKind, w, derivGrowth, 0).
    let L = maps[link];
    let kind = u32(L.p0.x);
    var y = vec3f(
      dot(L.r0.xyz, v) + L.r0.w,
      dot(L.r1.xyz, v) + L.r1.w,
      dot(L.r2.xyz, v) + L.r2.w,
    );
    var localL = 1.0;
    // The FOLD family, GUARDED. The two tests below are
    // exhaustive by NEGATION over {1, 2, 3} alone, so a power kind has to
    // be kept out of them rather than added beside them — kind 4u
    // satisfies both \`!= 2u\` and \`!= 1u\` and would silently run both
    // folds. That hazard is this module's own doc's reason for making the
    // Mandelbulb a sixth CORE rather than a fourth kind; the guard is what
    // makes a fourth and fifth kind safe on the chain core.
    if (kind < 4u) {
      if (kind != 2u) {
        // The box fold (boxfold + mandelbox): per-axis reflections,
        // local factor 1.
        // The link's own AUTHORED box wall — escape-de.ts's foldAxis(t, wall).
        y = clamp(y, vec3f(-L.fold.z), vec3f(L.fold.z)) * 2.0 - y;
      }
      if (kind != 1u) {
        // The sphere fold (spherefold + mandelbox): variations.ts's
        // sphereFoldFactor, which IS the local conformal factor.
        // ...and its own sphere shell, SQUARED on the wire exactly as
        // EscapeLink keeps it: fR2 / clamp(r2, mR2, fR2).
        let f = L.fold.y / clamp(dot(y, y), L.fold.x, L.fold.y);
        y *= f;
        localL = f;
      }
    } else if (kind == 4u) {
      // The triplex 8th power. 8*r^7 is its radial/polar stretch —
      // bulb-de.ts's HEURISTIC factor, under-reading the azimuthal
      // stretch by up to 8x at the poles, the same class of slack the
      // folds contribute.
      let r2y = dot(y, y);
      localL = ${BULB_POWER}.0 * (r2y * r2y * r2y * sqrt(r2y));
      y = bulbPow8(y, r2y);
    } else {
      // The quaternion square on span{1, i, j}, closed there because the
      // \`v x v\` term drops. Its 2*|y| is EXACT rather than a bound
      // (quaternion norms multiply) — qjulia-de.ts's certified factor,
      // and the one certified term in the chain's product.
      localL = 2.0 * length(y);
      y = vec3f(y.x * y.x - y.y * y.y - y.z * y.z, 2.0 * y.x * y.y, 2.0 * y.x * y.z);
    }
    // The Mandelbrot form's offset — the QUERY POINT (folded before the
    // orbit), not the document's t (which stays the pre-fold offset
    // inside y above). The link's own POST-AFFINE, forward, before it.
    // The CHAIN TWIST wraps the whole sum — v <- R(f(v) + q + off) — as
    // R·f + (R·q + twistB): one mat-vec on the link's own output plus the
    // hoisted anchor, the CPU oracle's factoring. Untwisted sessions pack
    // flag 0 and run the original line verbatim.
    let f = linkPostForward(L, L.p0.y * y);
    if (params.escParams.x != 0.0) {
      v = vec3f(
        dot(params.escM0, f),
        dot(params.escM1, f),
        dot(params.escM2, f),
      ) + twistAnchor;
    } else {
      v = f + q;
    }
    dr = L.p0.z * localL * dr + 1.0;
    r = length(v);${trapGeometryStep("v", "i")}
    link++;
    if (link == n) {
      link = 0u;
    }
  }
  // The Bottcher/Green's form for a chain that escapes
  // super-exponentially (escape-de.ts's ESTIMATE FORM paragraph),
  // selected by the chain-level flag on escParams.w. \`ln r\` goes
  // NEGATIVE below r = 1, which a converging orbit reaches, and a
  // negative estimate would march the tracer BACKWARDS — returning 0
  // there is the inside signal and is safe in the direction a sphere
  // tracer needs. The bulb core takes the identical exit.
${
  shapeTrapGeometry
    ? `  var escapeDistance = r / dr;
  if (params.escParams.w != 0.0) {
    if (r <= 1.0) {
      escapeDistance = 0.0;
    } else {
      escapeDistance = 0.5 * r * log(r) / dr;
    }
  }
  return min(escapeDistance, trapDistance);`
    : `  if (params.escParams.w == 0.0) {
    return r / dr;
  }
  if (r <= 1.0) {
    return 0.0;
  }
  return 0.5 * r * log(r) / dr;`
}
}`;
  return {
    rawCoreHitInfoText: escapeHitInfoText,
    rawDescentBlock: `// estimateEscapeDistance (escape-de.ts) — the forward-orbit
// escape-time estimator, the SURFACE_ESCAPE GLSL arm's twin.
${escapeDescentText}`,
  };
}

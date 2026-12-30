import type { KernelContext, KernelCore } from "./surface-de-gpu-context";

export function buildEscape4({ settings }: KernelContext): KernelCore {
  const {
    opts,
    tiling,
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

  // Escape4 hit-info: the escape hit-info over vec4f, behind
  // the same lift its value body uses. Every shading quantity is the 3D
  // one's — the continuous escape fraction with its two interpolants,
  // rings and sheets off the orbit's closest radial / y-plane approaches
  // — with the bulb branch gone (the gate refuses a triplex power) and
  // the quaternion square in its FULL form. `sheets` still reads `v.y`:
  // the orbit runs in the ATTRACTOR frame, exactly as the 4D descents'
  // colour sources do.
  const escape4HitInfoText = /* wgsl */ `
// linkPostForward4 is DEFINED ONCE, in escape4DescentText below — the
// 3D escape hit-info's rule (redeclaring it here would collide in the
// shade kernel, whose march hit-info walks the same links).
fn surfaceDEHitInfo(${tiling ? "qIn: vec4f" : "p: vec3f"}, li: u32) -> SurfaceHitInfo {
  var info = SurfaceHitInfo(0, 0.0, 1.0, 1.0, 0.0${source4CtorArg}${trapCtorArg}${tilingCtorArg}${balloonCtorArg});
  let q = foldQuerySector4(${tiling ? "qIn" : "liftEscape4(p)"});
  var v = q;
  var r = length(v);
  let n = params.mapCount;
  let steps = params.maxDepth * n;
  var link = 0u;
  var escapedAt = steps;
  var growth = maps[0].p0.z;
  var lastPower = 0.0;${trapDecl}
  // The CHAIN TWIST's per-eval anchor — the 4D value body's hoist.
  var twistAnchor4 = vec4f(0.0);
  if (params.esc4Params.y != 0.0) {
    twistAnchor4 = vec4f(
      dot(params.esc4TwistR0, q) + params.esc4TwistB.x,
      dot(params.esc4TwistR1, q) + params.esc4TwistB.y,
      dot(params.esc4TwistR2, q) + params.esc4TwistB.z,
      dot(params.esc4TwistR3, q) + params.esc4TwistB.w,
    );
  }
  for (var i = 0u; i < steps; i++) {
    if (r > params.boundingRadius) {
      escapedAt = i;
      break;
    }
    let L = maps[link];
    let kind = u32(L.p0.x);
    var y = vec4f(dot(L.r0, v), dot(L.r1, v), dot(L.r2, v), dot(L.r3, v)) + L.t;
    if (kind < 4u) {
      if (kind != 2u) {
        y = clamp(y, vec4f(-L.fold.z), vec4f(L.fold.z)) * 2.0 - y;
      }
      if (kind != 1u) {
        let f = L.fold.y / clamp(dot(y, y), L.fold.x, L.fold.y);
        y *= f;
      }
    } else {
      y = vec4f(
        y.x * y.x - y.y * y.y - y.z * y.z - y.w * y.w,
        2.0 * y.x * y.y,
        2.0 * y.x * y.z,
        2.0 * y.x * y.w,
      );
    }
    // The link's own POST-AFFINE, forward, before the +q offset (the
    // escape packer stores the forward post on the lanes). The CHAIN
    // TWIST wraps the whole sum — R·f + the hoisted anchor — exactly as
    // the value body applies it (the hit-info colors what the value
    // body's geometry drew).
    let f = linkPostForward4(L, L.p0.y * y);
    if (params.esc4Params.y != 0.0) {
      v = vec4f(
        dot(params.esc4TwistR0, f),
        dot(params.esc4TwistR1, f),
        dot(params.esc4TwistR2, f),
        dot(params.esc4TwistR3, f),
      ) + twistAnchor4;
    } else {
      v = f + q;
    }
    r = length(v);
    growth = L.p0.z;
    lastPower = select(0.0, 2.0, kind == 5u);
    info.rings = min(info.rings, r / params.boundingRadius);
    info.sheets = min(info.sheets, abs(v.y) / params.boundingRadius);${trapStep(
      "v.xyz",
      "i",
    )}
    link++;
    if (link == n) {
      link = 0u;
    }
  }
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
${pattern ? `  info.source4 = ${tiling ? "q" : "liftEscape4(p)"};` : ""}
  return info;
}`;

  // The ESCAPE4 core: escape-de-4d.ts's
  // estimateEscapeDistance4 — the 3D escape body's orbit over vec4f,
  // behind the 4D cores' rotor lift. Three things fall away with the
  // dimension and nothing is added: no bulbPow8 (analyzeEscapeSystem4
  // refuses a triplex power — it has no fourth component), no slab (a
  // forward orbit cannot thread a segment, and the packer pins
  // sliceHalfW to 0), and no lens (an escape chain has no final
  // transform). The two axis helpers exist because this core's
  // kaleidoscope picks its plane by NAME out of all six, where the
  // descents sweep a matrix and never need the axes.
  const escape4DescentText = /* wgsl */ `fn axisAt4(p: vec4f, i: u32) -> f32 {
  if (i == 0u) {
    return p.x;
  }
  if (i == 1u) {
    return p.y;
  }
  if (i == 2u) {
    return p.z;
  }
  return p.w;
}

fn setAxis4(p: vec4f, i: u32, v: f32) -> vec4f {
  var q = p;
  if (i == 0u) {
    q.x = v;
  } else if (i == 1u) {
    q.y = v;
  } else if (i == 2u) {
    q.z = v;
  } else {
    q.w = v;
  }
  return q;
}

// escape-de-4d.ts's foldQueryIntoSector4 — the 3D wedge fold generalised
// to all six coordinate planes, the two coordinates outside the plane
// riding through untouched. Still a composition of half-space folds,
// hence 1-Lipschitz and an isometry per sector, so the marching ball does
// not move. Plane codes are SYM_PLANE_CODE4's (the index into
// SYMMETRY_PLANES) and NOT the descents' SYM_PLANE_CODE, which
// deliberately collapses the w-planes onto their w-free twins.
fn foldQuerySector4(p: vec4f) -> vec4f {
  if (params.symOrder <= 1u) {
    return p;
  }
  let code = params.symPlane;
  var ia = 0u;
  var ib = 1u;
  if (code == 1u) {
    ia = 0u;
    ib = 2u;
  } else if (code == 2u) {
    ia = 1u;
    ib = 2u;
  } else if (code == 3u) {
    ia = 0u;
    ib = 3u;
  } else if (code == 4u) {
    ia = 1u;
    ib = 3u;
  } else if (code == 5u) {
    ia = 2u;
    ib = 3u;
  }
  let a = axisAt4(p, ia);
  let b = axisAt4(p, ib);
  let sector = 6.283185307179586 / f32(params.symOrder);
  // Rotate BACK by the nearest whole sector, then mirror across the
  // plane's first axis: the reflection group's fundamental-domain
  // retraction, the 3D body's own two steps.
  let turn = round(atan2(b, a) / sector) * sector;
  let c = cos(turn);
  let s = sin(turn);
  var q = setAxis4(p, ia, a * c + b * s);
  return setAxis4(q, ib, abs(b * c - a * s));
}

// The view lift, INLINED rather than reaching for rotorInvApply4: that
// helper is emitted for the 4D DESCENT cores only, and this core is the
// first that is both 4D and forward. A rotation is an isometry, so the
// estimate survives the lift untouched. No half-extent register — the
// packer pins sliceHalfW to 0 for this core.
fn liftEscape4(pIn: vec3f) -> vec4f {
  let pv = vec4f(pIn, params.w0);
  return vec4f(
    dot(params.rotorInvR0, pv),
    dot(params.rotorInvR1, pv),
    dot(params.rotorInvR2, pv),
    dot(params.rotorInvR3, pv),
  );
}

// The link's own POST-AFFINE, read FORWARD off the post lanes (the escape
// packer stores the FORWARD post rows + translation there). Identity/zero
// when absent.
fn linkPostForward4(L: GpuMap4, x: vec4f) -> vec4f {
  return vec4f(
    dot(L.postI0, x),
    dot(L.postI1, x),
    dot(L.postI2, x),
    dot(L.postI3, x),
  ) + L.postT;
}

fn surfaceDE(${tiling ? "qIn: vec4f" : "pIn: vec3f"}, cutoff: f32, li: u32) -> f32 {
${
  opts.glassField
    ? `  return escapeEstimate4(liftEscape4(pIn));
}

fn escapeEstimate4(qIn: vec4f) -> f32 {
`
    : ""
}  let q = foldQuerySector4(${tiling || opts.glassField ? "qIn" : "liftEscape4(pIn)"});
  var v = q;
  var dr = 1.0;
  var r = length(v);
  let n = params.mapCount;
  let steps = params.maxDepth * n;
  var link = 0u;${trapGeometryDecl}
  // The CHAIN TWIST's per-eval anchor — R·q + twistB over the SO(4) rows —
  // hoisted out of the loop, the 3D core's factoring (the bench twin
  // mirrors this hoist). Flag 0 keeps it zero and the step untwisted.
  var twistAnchor4 = vec4f(0.0);
  if (params.esc4Params.y != 0.0) {
    twistAnchor4 = vec4f(
      dot(params.esc4TwistR0, q) + params.esc4TwistB.x,
      dot(params.esc4TwistR1, q) + params.esc4TwistB.y,
      dot(params.esc4TwistR2, q) + params.esc4TwistB.z,
      dot(params.esc4TwistR3, q) + params.esc4TwistB.w,
    );
  }
  for (var i = 0u; i < steps; i++) {
    // The ORBIT BAILOUT, not the marching ball — the 3D core's rule
    // (escape-de.ts's MARCHING BALL paragraph): boundingRadius is the
    // query-space ball, grown by the chain twist's offset, and the set
    // is defined against ESCAPE_TIME_RADIUS.
    if (r > params.escapeRadius) {
      break;
    }
    // The chain's cycle: link i mod n. GpuMap4 rows carry the FORWARD
    // 4x4 here (row j in r{j}, the translation in t) and p0 is the
    // (kind, w, derivGrowth, 0) quartet — each divergence from the
    // descent lanes being its 3D twin's.
    let L = maps[link];
    let kind = u32(L.p0.x);
    var y = vec4f(dot(L.r0, v), dot(L.r1, v), dot(L.r2, v), dot(L.r3, v)) + L.t;
    var localL = 1.0;
    // The FOLD family, GUARDED exactly as in 3D: the two tests below are
    // exhaustive by NEGATION over {1, 2, 3} alone, so the quaternion
    // square has to be kept out of them rather than added beside them.
    // The guard reads \`kind < 4u\` and not \`kind != 5u\` on purpose —
    // it is the 3D body's line, and kind 4 (the triplex power) is
    // refused by the gate rather than unreachable by accident.
    if (kind < 4u) {
      if (kind != 2u) {
        // The box fold, now reflecting the fourth axis too — the link's
        // own AUTHORED box wall.
        y = clamp(y, vec4f(-L.fold.z), vec4f(L.fold.z)) * 2.0 - y;
      }
      if (kind != 1u) {
        // The sphere fold through the FULL 4-radius, its own sphere
        // shell SQUARED on the wire exactly as EscapeLink4 keeps it.
        let f = L.fold.y / clamp(dot(y, y), L.fold.x, L.fold.y);
        y *= f;
        localL = f;
      }
    } else {
      // The FULL quaternion square — variations4.ts's qsquare, whose 4D
      // form is the DEFINITION and whose 3D form is the restriction. Its
      // 2*|y| stays EXACT rather than a bound: quaternion norms multiply
      // on the whole algebra, not merely on span{1, i, j}.
      localL = 2.0 * length(y);
      y = vec4f(
        y.x * y.x - y.y * y.y - y.z * y.z - y.w * y.w,
        2.0 * y.x * y.y,
        2.0 * y.x * y.z,
        2.0 * y.x * y.w,
      );
    }
    // The Mandelbrot form's offset — the QUERY POINT, folded and lifted.
    // The link's own POST-AFFINE, forward, before the +q offset. The
    // CHAIN TWIST wraps the whole sum — v <- R(f(v) + q + off) — as
    // R·f + (R·q + twistB), the 3D core's factoring. Flag 0 runs the
    // original line verbatim.
    let f = linkPostForward4(L, L.p0.y * y);
    if (params.esc4Params.y != 0.0) {
      v = vec4f(
        dot(params.esc4TwistR0, f),
        dot(params.esc4TwistR1, f),
        dot(params.esc4TwistR2, f),
        dot(params.esc4TwistR3, f),
      ) + twistAnchor4;
    } else {
      v = f + q;
    }
    dr = L.p0.z * localL * dr + 1.0;
    r = length(v);${trapGeometryStep("v.xyz", "i")}
    link++;
    if (link == n) {
      link = 0u;
    }
  }
  // The chain-level estimate form, on this core's own variant
  // slot: 0 linear, 1 the Bottcher/Green's form. \`ln r\` goes NEGATIVE
  // below r = 1, which a converging orbit reaches, and a negative
  // estimate would march the tracer BACKWARDS — 0 there is the inside
  // signal and is safe in the direction a sphere tracer needs.
${
  shapeTrapGeometry
    ? `  var escapeDistance = r / dr;
  if (params.esc4Params.x != 0.0) {
    if (r <= 1.0) {
      escapeDistance = 0.0;
    } else {
      escapeDistance = 0.5 * r * log(r) / dr;
    }
  }
  return min(escapeDistance, trapDistance);`
    : `  if (params.esc4Params.x == 0.0) {
    return r / dr;
  }
  if (r <= 1.0) {
    return 0.0;
  }
  return 0.5 * r * log(r) / dr;`
}
}`;
  return {
    rawCoreHitInfoText: escape4HitInfoText,
    rawDescentBlock: `// estimateEscapeDistance4 (escape-de-4d.ts) behind the 4D cores'
// view lift — the forward escape-time orbit one dimension up. No
// fragment mirror: an escape-shaped 4D session is compute-only, the
// standing verdict for fold-shaped ones.
${escape4DescentText}`,
  };
}

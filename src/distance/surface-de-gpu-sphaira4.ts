import {
  SPHAIRAHEDRON_FOLD_CAP,
  SPHAIRAHEDRON_POLE_FLOOR,
} from "../shape/sphairahedron-fold";
import {
  SPHAIRAHEDRON_FUDGE,
  SPHAIRAHEDRON_TRAP_NORM,
} from "../shape/sphairahedron";

import type { KernelContext, KernelCore } from "./surface-de-gpu-context";

export function buildSphaira4({ settings }: KernelContext): KernelCore {
  const { pattern, source4CtorArg } = settings;

  // The sphaira4 hit-info: the 3D one behind the view lift — the same
  // attribution, trap and closest-approach sources off the 4D fold
  // (which runs in the ATTRACTOR frame, exactly as the 4D carve's own
  // does).
  const sphaira4HitInfoText = /* wgsl */ `fn surfaceDEHitInfo(p: vec3f, li: u32) -> SurfaceHitInfo {
  var info = SurfaceHitInfo(0, 0.0, 1.0, 1.0, 0.0${source4CtorArg});
  let f = sphairaFold4(liftSphaira4(p));
  info.firstChoice = max(f.lastFace, 0);
  info.trap = clamp(f32(f.moves) / ${SPHAIRAHEDRON_TRAP_NORM}.0, 0.0, 1.0);
  info.rings = clamp(f.minR / params.boundingRadius, 0.0, 1.0);
  info.sheets = clamp(f.minY / params.boundingRadius, 0.0, 1.0);
${pattern ? `  info.source4 = vec4f(p, 0.0);` : ""}
  return info;
}`;

  // The SPHAIRA4 core: the fold one dimension up
  // (sphairahedron-de-4d.ts's fold4) behind the 4D cores' view lift —
  // the estimator the (absent, by decision) 4D GLSL fallback would
  // march. The walls leave w untouched and adding the zero w term is
  // exact, which is what keeps the CPU w = 0 slice bit-identical; the
  // kernel's vec4 arithmetic inherits that shape (the packer zero-pads
  // the 3D families' w lanes).
  const sphaira4DescentText = /* wgsl */ `
// The view lift, INLINED rather than reaching for rotorInvApply4: that
// helper is emitted for the 4D DESCENT cores only (liftMenger4's own
// reasoning). No half-extent register — the packer pins sliceHalfW to 0
// for this core (a segment through an inversion bends; no certificate).
fn liftSphaira4(pIn: vec3f) -> vec4f {
  let pv = vec4f(pIn, params.w0);
  return vec4f(
    dot(params.rotorInvR0, pv),
    dot(params.rotorInvR1, pv),
    dot(params.rotorInvR2, pv),
    dot(params.rotorInvR3, pv),
  );
}

// The fold result one dimension up — the 3D struct with the folded
// point a vec4 (the counters and flags are dimension-free).
struct SphairaFold4 {
  x: vec4f,
  lambda: f32,
  moves: u32,
  inversions: u32,
  reflections: u32,
  passes: u32,
  capped: bool,
  pole: bool,
  lastFace: i32,
  minR: f32,
  minY: f32,
}

// sphairahedron-de-4d.ts's fold4, statement for statement — the 3D
// body's scan with the fourth coordinate carried through the inversions
// and the reflections (the walls' normals carry no w: the packer
// zero-pads, and 0·w − h is the exact 3D wall value).
fn sphairaFold4(p: vec4f) -> SphairaFold4 {
  var x = p;
  var lambda = 1.0;
  var moves = 0u;
  var inversions = 0u;
  var reflections = 0u;
  var passes = 0u;
  var capped = false;
  var pole = false;
  var lastFace = -1;
  var minR = length(p);
  var minY = abs(p.y);
  let fc = params.sph4Counts.x;
  let poleFloor2 = ${SPHAIRAHEDRON_POLE_FLOOR * SPHAIRAHEDRON_POLE_FLOOR};
  loop {
    var moved = false;
    for (var fi = 0u; fi < fc; fi++) {
      let a = sphTable[fi * 2u];
      let b = sphTable[fi * 2u + 1u];
      if (b.y < 0.5) {
        let d = x - a;
        let d2 = dot(d, d);
        let r = b.x;
        let r2 = r * r;
        let removed = select((d2 < r2), (d2 > r2), b.z > 0.5);
        if (removed) {
          if (d2 < poleFloor2 * r2) {
            pole = true;
          } else {
            let k = r2 / d2;
            x = a + k * d;
            lambda = lambda * k;
            inversions = inversions + 1u;
            moves = moves + 1u;
            moved = true;
            lastFace = i32(fi);
          }
        }
      } else {
        let dd = dot(a, x) - b.x;
        if (dd > 0.0) {
          x = x - 2.0 * dd * a;
          reflections = reflections + 1u;
          moves = moves + 1u;
          moved = true;
          lastFace = i32(fi);
        }
      }
    }
    passes = passes + 1u;
    minR = min(minR, length(x));
    minY = min(minY, abs(x.y));
    if (!moved) {
      break;
    }
    if (passes >= ${SPHAIRAHEDRON_FOLD_CAP}u) {
      capped = true;
      break;
    }
  }
  return SphairaFold4(
    x,
    lambda,
    moves,
    inversions,
    reflections,
    passes,
    capped,
    pole,
    lastFace,
    minR,
    minY,
  );
}

// sphairahedron-de-4d.ts's tileSDF4 — the 3D tile walk one dimension up.
fn sphairaTileSDF4(x: vec4f) -> f32 {
  let fc = params.sph4Counts.x;
  let tc = params.sph4Counts.y;
  let pc = params.sph4Counts.z;
  let termBase = fc * 2u;
  let pieceBase = termBase + tc * 2u;
  var best = 1e30;
  for (var pi = 0u; pi < pc; pi++) {
    let seg = sphTable[pieceBase + pi];
    var piece = -1e30;
    for (var t = u32(seg.x); t < u32(seg.x + seg.y); t++) {
      let a = sphTable[termBase + t * 2u];
      let b = sphTable[termBase + t * 2u + 1u];
      var v: f32;
      if (b.y < 0.5) {
        v = length(x - a) - b.x;
        if (b.z < 0.5) {
          v = -v;
        }
      } else {
        v = dot(a, x) - b.x;
        if (b.z > 0.5) {
          v = -v;
        }
      }
      piece = max(piece, v);
    }
    best = min(best, piece);
  }
  return best;
}

// The author-form estimate one dimension up (the 3D twin's semantics).
fn sphairaEstimate4(p: vec4f) -> f32 {
  let f = sphairaFold4(p);
  if (f.pole) {
    return 0.0;
  }
  return sphairaTileSDF4(f.x) / abs(f.lambda) * ${SPHAIRAHEDRON_FUDGE};
}

fn surfaceDE(pIn: vec3f, cutoff: f32, li: u32) -> f32 {
  return sphairaEstimate4(liftSphaira4(pIn));
}`;
  return {
    rawCoreHitInfoText: sphaira4HitInfoText,
    rawDescentBlock: `// estimateSphairahedronDistance4 (sphairahedron-de-4d.ts) behind
// the 4D cores' view lift — the fold one dimension up. No fragment
// mirror: the 4D sphairahedron is compute-only (the escape4 verdict,
// three families running).
${sphaira4DescentText}`,
  };
}

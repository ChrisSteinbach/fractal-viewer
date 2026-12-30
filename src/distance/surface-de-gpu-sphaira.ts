import {
  SPHAIRAHEDRON_FOLD_CAP,
  SPHAIRAHEDRON_POLE_FLOOR,
} from "../shape/sphairahedron-fold";
import {
  SPHAIRAHEDRON_FUDGE,
  SPHAIRAHEDRON_TRAP_NORM,
} from "../shape/sphairahedron";

import type { KernelContext, KernelCore } from "./surface-de-gpu-context";

export function buildSphaira({ settings }: KernelContext): KernelCore {
  const { pattern, source4CtorArg } = settings;

  // The sphaira hit-info: the scan fold's colors-only twin — firstChoice
  // is the fold's LAST-MOVE FACE (the per-face color source; the
  // kernel-side clamp puts a never-moved fold in slot 0, a measure-zero
  // attribution — the CPU hit carries −1), trap the move count over
  // SPHAIRAHEDRON_TRAP_NORM (the study's depth-color arm on the app
  // ramp), rings/sheets the fold's closest radial / y-plane approaches
  // over the pass ends, normalized by the bounding radius (the menger
  // vocabulary on the scan). The fold helper is SHARED with the value
  // body, so the attribution cannot drift between the two callers.
  const sphairaHitInfoText = /* wgsl */ `fn surfaceDEHitInfo(p: vec3f, li: u32) -> SurfaceHitInfo {
  var info = SurfaceHitInfo(0, 0.0, 1.0, 1.0, 0.0${source4CtorArg});
  let f = sphairaFold3(p);
  info.firstChoice = max(f.lastFace, 0);
  info.trap = clamp(f32(f.moves) / ${SPHAIRAHEDRON_TRAP_NORM}.0, 0.0, 1.0);
  info.rings = clamp(f.minR / params.boundingRadius, 0.0, 1.0);
  info.sheets = clamp(f.minY / params.boundingRadius, 0.0, 1.0);
${pattern ? `  info.source4 = vec4f(p, 0.0);` : ""}
  return info;
}`;

  // The SPHAIRA cores: sphairahedron-de.ts / -4d.ts's IIS fold +
  // accumulated-Jacobian estimate — the pass-restart face scan over the
  // construction's tables (binding 1, `sphTable`), the SURFACE_SPHAIRA
  // GLSL arm's f32 formulation (surface-material-glsl-sphaira.ts, the fallback this
  // core replaces on the compute route). Structurally the menger core:
  // no descent, no frontier, no orbit — cutoff is accepted for signature
  // parity and ignored (every return IS the cutoff-0 result, trivially
  // the cutoff contract; the CPU states NO cutoff deliberately — λ is
  // not monotone — and the mirrors honor that), and `li` never indexes
  // anything. The pass cap and the fudge are MODULE CONSTANTS, baked —
  // the cap is a numerical guard never an object parameter (clamping
  // passes would make far queries decision-unreliable), the fudge the
  // measured damping (the step scale packs 1; the fudge IS the
  // damping). NOT a chaotic orbit and bounded work by the cap: no
  // ensemble/ring/flip classifier runs on the legs — they gate fail=0
  // like the carve's, per the bench's S-legs.
  const sphairaDescentText = /* wgsl */ `
// The fold result: the folded point, the accumulated conformal Jacobian,
// the move counters, the two outcome flags, the last-move face
// attribution and the per-pass closest-approach pair the hit-info reads
// (the rings/sheets sources). The CPU oracle's module-scope fold
// results, made a value — the hit-info re-folds with the SAME helper,
// so the attribution cannot drift between the two callers.
struct SphairaFold {
  x: vec3f,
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

// sphairahedron-de.ts's fold3, statement for statement: per pass, scan
// the faces in the construction's order (scan order is PART of the
// algorithm once faces intersect); a face sphere holding the point on
// its REMOVED side inverts it (λ ×= R²/|p−c|²), a violated wall
// reflects it (λ unchanged); the scan CONTINUES within the pass and
// passes repeat until a clean one or the cap. A query AT a face
// sphere's centre (within the baked relative pole floor) skips the
// inversion but keeps scanning — the pole contract: the estimator
// returns 0, not a member. minR/minY track the closest radial and
// y-plane approaches over the pass ends (the hit-info's rings/sheets,
// measured from the initial point on).
fn sphairaFold3(p: vec3f) -> SphairaFold {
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
  let fc = params.sphCounts.x;
  let poleFloor2 = ${SPHAIRAHEDRON_POLE_FLOOR * SPHAIRAHEDRON_POLE_FLOOR};
  loop {
    var moved = false;
    for (var fi = 0u; fi < fc; fi++) {
      let a = sphTable[fi * 2u];
      let b = sphTable[fi * 2u + 1u];
      if (b.y < 0.5) {
        // A sphere face: sense 1 = the solid is the INTERIOR, so the
        // removed side is OUTSIDE (d² > r²); sense 0 the other way
        // round — the CPU's onRemovedSide ternary.
        let d = x - a.xyz;
        let d2 = dot(d, d);
        let r = b.x;
        let r2 = r * r;
        let removed = select((d2 < r2), (d2 > r2), b.z > 0.5);
        if (removed) {
          if (d2 < poleFloor2 * r2) {
            pole = true;
          } else {
            let k = r2 / d2;
            x = a.xyz + k * d;
            lambda = lambda * k;
            inversions = inversions + 1u;
            moves = moves + 1u;
            moved = true;
            lastFace = i32(fi);
          }
        }
      } else {
        // A wall: reflect when violated (solid side n·p < h, so the
        // removed side is d > 0); λ unchanged.
        let dd = dot(a.xyz, x) - b.x;
        if (dd > 0.0) {
          x = x - 2.0 * dd * a.xyz;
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
  return SphairaFold(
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

// sphairahedron-de.ts's tileSDF3: min over pieces of the max-form
// intersections. Negative inside the union of tiles, positive outside —
// the reference's exact convention.
fn sphairaTileSDF3(x: vec3f) -> f32 {
  let fc = params.sphCounts.x;
  let tc = params.sphCounts.y;
  let pc = params.sphCounts.z;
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
        v = length(x - a.xyz) - b.x;
        if (b.z < 0.5) {
          v = -v;
        }
      } else {
        v = dot(a.xyz, x) - b.x;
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

// The author-form estimate: tileSDF(folded)/|λ| · fudge — positive
// outside the union of tiles, negative inside, zero on the limit set.
// The POLE case returns 0, not a member (the sphere-inversion family's
// pole contract); a CAPPED fold's value is a decision-unreliable
// reading the CPU returns anyway — the legs classify, never the
// kernel.
fn sphairaEstimate3(p: vec3f) -> f32 {
  let f = sphairaFold3(p);
  if (f.pole) {
    return 0.0;
  }
  return sphairaTileSDF3(f.x) / abs(f.lambda) * ${SPHAIRAHEDRON_FUDGE};
}

fn surfaceDE(pIn: vec3f, cutoff: f32, li: u32) -> f32 {
  return sphairaEstimate3(pIn);
}`;
  return {
    rawCoreHitInfoText: sphairaHitInfoText,
    rawDescentBlock: `// estimateSphairahedronDistance (sphairahedron-de.ts) — the IIS
// fold + accumulated-Jacobian estimate over the face/term tables on
// binding 1, the SURFACE_SPHAIRA GLSL arm's twin.
${sphairaDescentText}`,
  };
}

import {
  FINITE_TRANSPORT_RUNNING,
  SPHERE_INVERSION_TRANSPORT_LOG_CAP,
  SPHERE_INVERSION_TRANSPORT_LOG_ENTRY_WORDS,
  SPHERE_INVERSION_TRANSPORT_LOG_HEADER_WORDS,
  SPHERE_INVERSION_TRANSPORT_LOG_REGION_WORDS,
  SPHERE_INVERSION_TRANSPORT_LOG_SLOTS,
} from "../look/finite-transport-work";
import { LATTICE_TILING_CODE } from "../shape/tiling";
import {
  DIELECTRIC_ANCHOR_ENVELOPE_REL,
  DIELECTRIC_CROSSING_EPS_REL,
  DIELECTRIC_ENVIRONMENT_BOUND,
  DIELECTRIC_ERROR_BUDGET,
  DIELECTRIC_INITIAL_BRANCH_THETA,
  DIELECTRIC_MAX_STACK,
  DIELECTRIC_QUERY_MAX_STEPS,
  DIELECTRIC_REPLAY_PASSES,
} from "../look/surface-dielectric";

import {
  SURFACE_GPU_TRANSPORT_PENDING,
  SURFACE_GPU_TRANSPORT_COMPLETE,
  SURFACE_GPU_TRANSPORT_RESIDUAL,
  SURFACE_GPU_TRANSPORT_UNRESOLVED,
  SURFACE_GPU_TRANSPORT_INVALID,
  SURFACE_GPU_TRANSPORT_MEMBERSHIP_BISECT_STEPS,
  SURFACE_GPU_TRANSPORT_FAILURE_PROCESSED,
  SURFACE_GPU_TRANSPORT_FAILURE_INTERFACES,
  SURFACE_GPU_TRANSPORT_FAILURE_STACK,
  SURFACE_GPU_TRANSPORT_FAILURE_TRAVERSAL,
  SURFACE_GPU_TRANSPORT_FAILURE_INSIDE_MISS,
  SURFACE_GPU_TRANSPORT_REASON_VISIT_CAP,
  SURFACE_GPU_TRANSPORT_REASON_INVALID_INPUT,
  SURFACE_GPU_TRANSPORT_REASON_STATE_MISMATCH,
} from "./surface-de-gpu-layout";
import type { SettingsSource } from "./surface-de-gpu-settings";
import type { VariantsSource } from "./surface-de-gpu-variants";
import type { VisibilitySource } from "./surface-de-gpu-visibility";

export type TransportSource = ReturnType<typeof buildTransport>;

export function buildTransport({
  settings,
  variants,
  visibility,
}: {
  settings: SettingsSource;
  variants: VariantsSource;
  visibility: VisibilitySource;
}) {
  const {
    core4,
    latticeTiling,
    balloon,
    groundPlane,
    optics,
    transportMaxPaths,
    transportChunk,
    transportLog,
    siExactNormal,
  } = settings;
  const { latticeRadiusExpr } = variants;
  const { solidMeshStrideLineWgsl, finiteTransportWorkSource } = visibility;

  const transportHelpers = optics
    ? `
// ---- dielectric optical transport (docs/surface-dielectric-transport.md)
// ---- the shared WGSL optics body is spliced AHEAD of the shade entry
// (the closed-solid floor corridor's straight shadow visibility reads
// it); the transport machinery below reuses those definitions.
struct TransportPath {${`
  origin: vec3f,
  dir: vec3f,
  energy: vec3f,
  inside: u32,
  interfaces: u32,
  bound: f32,
  anchorPresent: u32,
  // The extra anchored-restart skip beyond the 2·eps baseline, in world
  // units. Zero for every child (their anchors are the query's own
  anchorPoint: vec3f,
  anchorPad2: u32,
  // The transmitted child of an exit crossing — the only path whose
  // terminal reads the rear scene through the glass, and the only one
  // the optical distortion displaces (its origin at a terminal IS that
  // exit point: the ray origin moves only at events). Every other child
  // resets the flag, so a mirror view at a later entry never displaces.
  exitPresent: u32,`}
}${finiteTransportWorkSource}

struct TransportBoundary {
  // 1 boundary, 2 miss, 3 refused
  kind: u32,
  reason: u32,
  t: f32,
  normal: vec3f,
}

struct TransportTrace {
  radiance: vec3f,
  residual: f32,
  status: u32,
  failure: u32,
  reason: u32,
}

const TRANSPORT_STATUS_PENDING = ${SURFACE_GPU_TRANSPORT_PENDING}u;
const TRANSPORT_STATUS_COMPLETE = ${SURFACE_GPU_TRANSPORT_COMPLETE}u;
const TRANSPORT_STATUS_RESIDUAL = ${SURFACE_GPU_TRANSPORT_RESIDUAL}u;
const TRANSPORT_STATUS_UNRESOLVED = ${SURFACE_GPU_TRANSPORT_UNRESOLVED}u;
const TRANSPORT_STATUS_INVALID = ${SURFACE_GPU_TRANSPORT_INVALID}u;
const TRANSPORT_FAILURE_PROCESSED = ${SURFACE_GPU_TRANSPORT_FAILURE_PROCESSED}u;
const TRANSPORT_FAILURE_INTERFACES = ${SURFACE_GPU_TRANSPORT_FAILURE_INTERFACES}u;
const TRANSPORT_FAILURE_STACK = ${SURFACE_GPU_TRANSPORT_FAILURE_STACK}u;
const TRANSPORT_FAILURE_TRAVERSAL = ${SURFACE_GPU_TRANSPORT_FAILURE_TRAVERSAL}u;
const TRANSPORT_FAILURE_INSIDE_MISS = ${SURFACE_GPU_TRANSPORT_FAILURE_INSIDE_MISS}u;
const TRANSPORT_REASON_VISIT_CAP = ${SURFACE_GPU_TRANSPORT_REASON_VISIT_CAP}u;
const TRANSPORT_REASON_INVALID_INPUT = ${SURFACE_GPU_TRANSPORT_REASON_INVALID_INPUT}u;
const TRANSPORT_RADIANCE_BOUND = ${DIELECTRIC_ENVIRONMENT_BOUND}.0;
const TRANSPORT_ERROR_BUDGET = ${DIELECTRIC_ERROR_BUDGET};
const TRANSPORT_INITIAL_THETA = ${DIELECTRIC_INITIAL_BRANCH_THETA};
const TRANSPORT_REPLAY_PASSES = ${DIELECTRIC_REPLAY_PASSES}u;
const TRANSPORT_MAX_STACK = ${DIELECTRIC_MAX_STACK}u;
const TRANSPORT_MAX_PROCESSED = ${transportMaxPaths}u;
const TRANSPORT_MAX_INTERFACES = ${transportMaxPaths}u;${
        transportChunk
          ? `
const TRANSPORT_STATUS_RUNNING = ${FINITE_TRANSPORT_RUNNING}u;`
          : ""
      }
const TRANSPORT_CROSSING_EPS_REL = ${DIELECTRIC_CROSSING_EPS_REL};
const TRANSPORT_ANCHOR_ENVELOPE_REL = ${DIELECTRIC_ANCHOR_ENVELOPE_REL}.0;
const TRANSPORT_QUERY_MAX_STEPS = ${DIELECTRIC_QUERY_MAX_STEPS}u;${`
const TRANSPORT_REASON_STATE_MISMATCH = ${SURFACE_GPU_TRANSPORT_REASON_STATE_MISMATCH}u;`}${
        transportLog
          ? `
// The pending chain's replay log, word for word the fixture's replay arm's
// rule: a pop whose bound exceeds the recorded pass's theta was processed
// by that pass and consumes its log entry (its cursor advances either way,
// so an exhausted or absent log just recomputes); every other pop answers
// its own query. The writer appends each processed pop's answer
// positionally from the base ordinal latched in its region's header —
// arming mid-trace latches the processed count then, and a consumer
// cursor below the base recomputes the pre-arm pops.
const TRANSPORT_LOG_CAP = ${SPHERE_INVERSION_TRANSPORT_LOG_CAP}u;
const TRANSPORT_LOG_HEADER_WORDS = ${SPHERE_INVERSION_TRANSPORT_LOG_HEADER_WORDS}u;
const TRANSPORT_LOG_ENTRY_WORDS = ${SPHERE_INVERSION_TRANSPORT_LOG_ENTRY_WORDS}u;
const TRANSPORT_LOG_REGION_WORDS = ${SPHERE_INVERSION_TRANSPORT_LOG_REGION_WORDS}u;
const TRANSPORT_LOG_SLOTS = ${SPHERE_INVERSION_TRANSPORT_LOG_SLOTS}u;
const TRANSPORT_LOG_UNARMED = 0xffffffffu;`
          : ""
      }

// The query's declared domain: exactly the primary march's own gates,
// evaluated from the query's own origin/direction. -1.0 means "no
// domain ahead" — an immediate miss.
fn transportDomainExit(origin: vec3f, dir: vec3f) -> f32 {
${
  balloon
    ? `  return length(origin - params.balloonCenter) + params.balloonFar;`
    : latticeTiling
      ? `  let carrier = latticePresentationInterval(origin, dir${
          core4 ? ", params.w0, params.rotorInvR1" : ""
        }, ${latticeRadiusExpr}, params.tilingPresentationR);
  if (!carrier.ok || params.tilingGroup != ${LATTICE_TILING_CODE}u${
    core4 ? " || params.sliceHalfW > 0.0" : ""
  }) {
    return -1.0;
  }
  return carrier.tFar;`
      : `  let radius = params.visibleRadius * 1.02;
  let bq = dot(origin, dir);
  let cq = dot(origin, origin) - radius * radius;
  let disc = bq * bq - cq;
  if (disc < 0.0) {
    return -1.0;
  }
  return -bq + sqrt(disc);`
}
}

// The optical normal: the DE gradient's tetrahedron taps at the optical
// crossing scale — the same estimator the crossing marched, tapped at the
// scale that defines the optical surface (never a display tolerance).
// A vanishing gradient faces the incident ray, the shade entry's own
// fallback discipline; the transport's refraction/reflection math is
// sign-agnostic in the normal (the reflector mirrors across the tangent
// plane, the refractor self-corrects its facing), so no outward-sign
// inference is needed or made.
fn transportOpticalNormal(p: vec3f, dir: vec3f, eps: f32, li: u32) -> vec3f {
  let e = vec2f(1.0, -1.0) * 0.5773;
  let grad = e.xyy * surfaceDE(p + e.xyy * eps, 0.0, li) +
    e.yyx * surfaceDE(p + e.yyx * eps, 0.0, li) +
    e.yxy * surfaceDE(p + e.yxy * eps, 0.0, li) +
    e.xxx * surfaceDE(p + e.xxx * eps, 0.0, li);
  return select(-dir, normalize(grad), dot(grad, grad) > 1.0e-12);
}

// The optical distortion's SMOOTHED normal: the SAME tetrahedron-tap
// discipline, at the coherent world-defined radius
// (DIELECTRIC_DISTORTION_NORMAL_REL of the material's radius — ~20x the
// declared crossing scale), independently of the fine visible surface
// normal. Read over the SAME field the boundary query marches (the signed
// closed-solid field when the backend is the closed-solid one, the
// composed public estimator otherwise). A vanishing gradient returns the
// zero vector — the displacement's applied flag turns that into the
// deterministic straight terminal, never a guessed direction.
fn transportSmoothedNormal(p: vec3f, tapR: f32, li: u32) -> vec3f {
  let e = vec2f(1.0, -1.0) * 0.5773;
  let grad = e.xyy * transportSolidField(p + e.xyy * tapR) +
    e.yyx * transportSolidField(p + e.yyx * tapR) +
    e.yxy * transportSolidField(p + e.yxy * tapR) +
    e.xxx * transportSolidField(p + e.xxx * tapR);
  let m = length(grad);
  return select(vec3f(0.0), grad / m, m > 1.0e-12);
}

${`// The closed-solid normal: the SAME tetrahedron-tap discipline as the
// estimator normal, on the signed field — a smooth closed solid has no
// tied-plane corners to resolve, and a vanishing gradient still faces
// the incident ray. (The signed field itself is spliced ahead of the
// shade entry, where the floor corridor's straight shadow visibility
// shares it.)
fn transportSolidNormal(p: vec3f, dir: vec3f, eps: f32) -> vec3f {${
  siExactNormal
    ? `
  // The exact Möbius normal (the opt-in arm), the taps where it has none.
  let exact = transportSolidExactNormal(p);
  if (dot(exact, exact) > 1.0e-24) {
    return normalize(exact);
  }`
    : ""
}
  let e = vec2f(1.0, -1.0) * 0.5773;
  let grad = e.xyy * transportSolidField(p + e.xyy * eps) +
    e.yyx * transportSolidField(p + e.yyx * eps) +
    e.yxy * transportSolidField(p + e.yxy * eps) +
    e.xxx * transportSolidField(p + e.xxx * eps);
  return select(-dir, normalize(grad), dot(grad, grad) > 1.0e-12);
}

// The closed-solid boundary query (option doc): the estimator query's
// march structure over the SIGNED union field. The sign unlocks the
// inside traversal a refracted child needs: outside, the field
// understates the distance and the march steps it forward; inside, |f|
// is the deepest containing part's certified depth — a lower bound on
// the distance to the union's complement, because the merged interval
// along the ray ends at the LAST containing part's exit — so a step
// cannot cross the boundary without sampling its band. The medium
// state is the caller's and is now CHECKED: at the anchored restart,
// beyond the anchor envelope, a field whose membership contradicts the
// caller's medium refuses state-mismatch (the qualified fixture's
// exact-occupancy discipline, made real by the sign). The crossing
// band is two-sided (|f| < eps); an inside crossing is reported at the
// query point, an outside one advanced to the band's edge. The anchor
// envelope, crossing scale, step budget and domain gate are the
// estimator query's own definitions.
fn transportNextBoundary(
  origin: vec3f,
  dir: vec3f,
  anchorPresent: u32,
  anchorPoint: vec3f,
  inside: u32,
  eps: f32,
  li: u32,
) -> TransportBoundary {
  var result: TransportBoundary;
  result.kind = 3u;
  result.reason = TRANSPORT_REASON_VISIT_CAP;
  result.t = 0.0;
  result.normal = vec3f(0.0);
  var p = origin;
  var t = 0.0;${`
  // The membership gate re-anchors at a phantom landing, so the anchor is
  // the march's own state here rather than the caller's argument.
  var anchorOn = anchorPresent;
  var anchorAt = anchorPoint;`}
  if (anchorPresent == 1u) {
    // Same-boundary suppression, part 1 (the estimator query's rule).
    let skip = 2.0 * eps;
    p = p + dir * skip;
    t = t + skip;
    // The medium cross-check: just past the anchored boundary the
    // field's membership must agree with the caller's medium beyond
    // the anchor envelope — within it, the boundary's own band is
    // consistent with either medium (a grazing child rides it).
    let f0 = transportSolidField(p);
    if (f0 > -1.0e30 &&
        ((inside == 1u && f0 > TRANSPORT_ANCHOR_ENVELOPE_REL * eps) ||
         (inside == 0u && f0 < -TRANSPORT_ANCHOR_ENVELOPE_REL * eps))${` &&
        // With an exact predicate the cross-check asks IT rather than the
        // sign of a bound, which reads the wrong side often enough outside
        // the anchor envelope to refuse honest children.
        transportSolidContains(p) != (inside == 1u)`}) {
      result.reason = TRANSPORT_REASON_STATE_MISMATCH;
      return result;
    }
  }
  let tFar = transportDomainExit(origin, dir);${`
  // The last sample's t, for the membership-crossed branch's bisection.
  var tPrev = t;`}
  for (var i = 0u; i < TRANSPORT_QUERY_MAX_STEPS; i++) {
    if (tFar < 0.0 || t >= tFar) {
      result.kind = 2u;
      result.reason = 0u;
      result.t = t;
      return result;
    }
    let f = transportSolidField(p);
    if (!(f > -1.0e30)) {
      result.kind = 3u;
      result.reason = TRANSPORT_REASON_INVALID_INPUT;
      return result;
    }${`
    if (select((f < 0.0), (f > 0.0), inside == 1u) &&
        (anchorOn == 0u ||
          distance(p, anchorAt) > TRANSPORT_ANCHOR_ENVELOPE_REL * eps) &&
        transportSolidContains(p) != (inside == 1u)) {
      // THE MEMBERSHIP-CROSSED BRANCH (the twin's): the march has LEFT the
      // claimed medium without a band landing — the field's sign and
      // exact membership both contradict the claim. A transported bound's
      // gradient degenerates near a tangency cusp, so the landing's "is
      // the zero ahead" test can read backwards and step past a real exit;
      // unrecovered, the path fails its trace inside-miss. Bisect exact
      // membership between the previous sample and this one and report
      // the crossing at the bracket's claimed-medium end.
      var lo = tPrev;
      var hi = t;
      for (var k = 0u; k < ${SURFACE_GPU_TRANSPORT_MEMBERSHIP_BISECT_STEPS}u; k++) {
        let mid = 0.5 * (lo + hi);
        if (transportSolidContains(origin + dir * mid) == (inside == 1u)) {
          lo = mid;
        } else {
          hi = mid;
        }
      }
      result.kind = 1u;
      result.reason = 0u;
      result.t = lo;
      result.normal = transportSolidNormal(origin + dir * lo, dir, eps);
      return result;
    }
    tPrev = t;`}
    if (abs(f) < eps) {
      // Land the crossing ON the surface: one secant step along the ray
      // with the field's unit-normalized gradient at the query point.
      // The old band-edge advance (max(f, 0) along the ray) left the
      // hit short of the surface by f·(1−cos) for oblique approaches —
      // the grazing TIR crawl's children drifted across the wall, whose
      // phantom events stalled into caps or escaped the solid entirely.
      // The landing is short by at most (1−|∇f|)·eps and always on the
      // approach side. A touch whose zero is not ahead of the query
      // point within the band's own scale (heading deeper, or a
      // tangency) is not a crossing: step past the band and keep
      // marching, the anchor suppression's own hop.
      let n0 = transportSolidNormal(p, dir, eps);
      let dN = dot(dir, n0);
      let run = select(-1.0, -f / dN, abs(dN) > 1.0e-4);
      if (run >= 0.0 && run <= 32.0 * eps) {
        let dd = run;
        let hitP = p + dir * dd;
        let tc = t + dd;
        // Same-boundary suppression, part 2 (the estimator query's
        // rule), MEDIUM-AWARE: suppress only while the claimed medium
        // continues beyond the landing. A union's corner region puts a
        // DIFFERENT face within the anchor envelope — the distance
        // test alone ate an honest exit crossing there, hopped the
        // child outside with a stale medium, and stranded it (the
        // multi-cell inside-miss mass).
        var suppress = false;${`
        if (transportSolidContains(hitP + dir * (2.0 * eps)) == (inside == 1u)) {
          // THE MEMBERSHIP GATE (option doc): the band fired where the
          // certified bound is loose, not at a surface — membership does
          // not flip across this landing, so there is no interface here.
          // Step past it on the SAME budget; a phantom costs steps, never
          // a crossing.
          p = hitP + dir * (2.0 * eps);
          t = tc + 2.0 * eps;
          anchorOn = 1u;
          anchorAt = hitP;
          continue;
        }`}
        if (anchorOn == 1u &&
            distance(hitP, anchorAt) <= TRANSPORT_ANCHOR_ENVELOPE_REL * eps) {
          let fBeyond = transportSolidField(hitP + dir * (2.0 * eps));
          suppress = (inside == 1u && fBeyond < 0.0) ||
            (inside == 0u && fBeyond > 0.0);
        }
        if (suppress) {
          let skip = 2.0 * eps;
          p = hitP + dir * skip;
          t = tc + skip;
          continue;
        }
        result.kind = 1u;
        result.reason = 0u;
        result.t = tc;
        result.normal = transportSolidNormal(hitP, dir, eps);
        return result;
      }
      p = p + dir * (2.0 * eps);
      t = t + 2.0 * eps;
      continue;
    }
    let stride = ${solidMeshStrideLineWgsl};
    p = p + dir * stride;
    t = t + stride;
  }
  return result;
}`}


// The rear scene's radiance behind an escaped ray, in LINEAR light —
// resolved in PHYSICAL RAY ORDER (docs/surface-dielectric-transport.md,
// the rear-scene contract): an escaped path's boundary query has
// already proven the finite scene interval (the domain this function's
// callers leave) free of the displayed object — every later fractal
// hit is the transport's own boundary event, not a rear scene — so the
// interval is empty by certificate, not by omission, and the terminal
// order is the analytic plane (within its fade band — "the plane beats
// the environment where it intersects") and then the procedural
// background. The plane terminal is the shade entry's own floor shade,
// linearized by the file's 2.2 convention, and its shadow corridor now
// attenuates STRAIGHT through the optical solid under the closed-solid
// backend (transportShadowVisibility) instead of reading the glass as
// an opaque occluder. A backend whose boundary query is not
// co-extensive with the displayed object owes this ONE seam a rear
// march (later fractal hits as shaded terminals, own-slot material);
// both shipped backends' misses certify the interval, so none is
// emitted. Exhaustion is never relabelled: the transport's own
// unresolved statuses stay dark, and the corridor's bounded admission
// keeps its partial result.
fn transportRearRadiance(origin: vec3f, dir: vec3f, bg: vec3f, li: u32) -> vec3f {
${
  groundPlane
    ? `  if (origin.y > params.groundY && dir.y < -1.0e-6) {
    return pow(max(shadeGroundPlane(origin, dir, bg, li).color, vec3f(0.0)), vec3f(2.2));
  }
`
    : ""
}  return pow(max(bg, vec3f(0.0)), vec3f(2.2));
}

fn transportPushCut(child: TransportPath, theta: f32) -> bool {
  return child.bound <= theta;
}

fn transportChildBound(energy: vec3f) -> f32 {
  return dielectricBranchBound(energy[0], energy[1], energy[2], TRANSPORT_RADIANCE_BOUND);
}

`
    : "";
  return { transportHelpers };
}

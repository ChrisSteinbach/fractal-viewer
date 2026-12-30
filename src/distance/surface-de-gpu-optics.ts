import {
  SPHERE_INVERSION_JOINT_SAMPLES_MAX,
  SPHERE_INVERSION_POOL_PASS_MASK,
  SPHERE_INVERSION_POOL_RAY_BITS,
  SPHERE_INVERSION_POOL_RAY_MASK,
  SPHERE_INVERSION_POOL_SPEC_BIT,
  SPHERE_INVERSION_SPEC_STORED,
} from "../look/finite-transport-work";
import { DIELECTRIC_DISTORTION_NORMAL_REL } from "../look/surface-dielectric";

import {
  SURFACE_GPU_TRANSPORT_SKIPPED,
  SURFACE_GPU_RAY_HIT,
} from "./surface-de-gpu-layout";
import {
  backdropImageUvWgsl,
  BACKDROP_GRADIENT_WGSL,
} from "./surface-de-gpu-helpers";
import type { SettingsSource } from "./surface-de-gpu-settings";
import type { CoverSource } from "./surface-de-gpu-cover";
import type { ShadingSource } from "./surface-de-gpu-shading";
import type { TransportSource } from "./surface-de-gpu-transport";

export type OpticsSource = ReturnType<typeof buildOptics>;

export function buildOptics({
  settings,
  cover,
  shading,
  transport,
}: {
  settings: SettingsSource;
  cover: CoverSource;
  shading: ShadingSource;
  transport: TransportSource;
}) {
  const {
    workgroupSize,
    opts,
    siCore,
    optics,
    transportChunk,
    siGlassChunk,
    transportLog,
  } = settings;
  const { coverWinnerSeed } = cover;
  const { shadeSlotCount } = shading;
  const { transportHelpers } = transport;
  const opticsBlock = optics
    ? transportHelpers +
      `// The replay-pass trace (the contract's GPU resumption shape): one
// sample, re-traced FROM SCRATCH each pass at the halved theta. The
// primary boundary is the march's own hit — split exactly as the oracle
// splits a boundary event (entering a denser medium cannot TIR) — then
// the oracle's work-list loop, term for term, over the emitted optics
// body. Guards, cuts and compositing are the oracle's own lines; the
// caps are the runtime's (SURFACE_GPU_TRANSPORT_*).
fn transportTrace(
  origin: vec3f,
  dir: vec3f,
  theta: f32,
  ior: f32,
  radius: f32,
  absorb: vec3f,
  bg: vec3f,
  li: u32,
  distortion: f32,${transportChunk ? "\n  workSlot: u32," : ""}
) -> TransportTrace {
  var out: TransportTrace;
  out.radiance = vec3f(0.0);
  out.residual = 0.0;
  out.status = TRANSPORT_STATUS_PENDING;
  out.failure = 0u;
  out.reason = 0u;
  var stack: array<TransportPath, TRANSPORT_MAX_STACK>;
  var sp = 0u;
  var processed = 0u;
  var radiance = vec3f(0.0);
  var residual = 0.0;${
    transportLog
      ? `
  // THE REPLAY LOG'S SLOT STATE: armed = the host gave this pool slot a
  // log slot; logRegion = this slot's first region's word offset. The
  // consumer's cursor rides the slot header's spare word (pad.y): reset
  // with everything else at a pass start, written per shared pop, and
  // restored here on a chunk resume. The identity and pass the log
  // header checks come from the same header — the kernel set both at
  // reset, so a resumed chunk and a fresh one read the same words.
  var logArmed = false;
  var logRegion = 0u;
  var logCursor = 0u;
  let logRay = finiteWork.slots[workSlot].pixel;
  let logPass = finiteWork.slots[workSlot].replayPass;`
      : ""
  }
  let eps = TRANSPORT_CROSSING_EPS_REL * radius;${
    transportChunk
      ? `
  if (${siGlassChunk ? "finiteWork.slots[workSlot].processed != 0u" : "finiteWork.initialize == 0u"}) {
    // Identity and bounds were checked by transportRays before this load.${
      siGlassChunk
        ? `
    // A pool slot starts fresh by its own word, not the header, and a
    // reset slot is the only one with no processed path.`
        : ""
    }
    sp = finiteWork.slots[workSlot].sp;
    processed = finiteWork.slots[workSlot].processed;
    radiance = finiteWork.slots[workSlot].radiance;
    residual = finiteWork.slots[workSlot].residual;
    for (var i = 0u; i < sp; i++) {
      stack[i] = finiteWork.slots[workSlot].stack[i];
    }${
      transportLog
        ? `
    logCursor = finiteWork.slots[workSlot].pad.y;`
        : ""
    }
  } else {`
      : ""
  }${
    transportLog
      ? `
  logArmed = transportLogIndex[workSlot] != TRANSPORT_LOG_UNARMED &&
    transportLogIndex[workSlot] < TRANSPORT_LOG_SLOTS;
  logRegion = transportLogIndex[workSlot] * TRANSPORT_LOG_REGION_WORDS * 2u;`
      : ""
  }
${`  // THE QUERY OWNS THE PRIMARY INTERFACE (every signed-field backend:
  // the general curved solid, the emitter-only closed solid, and the
  // sphere-inversion glass — the same rule the curved solid's fix
  // measured, applied to its two siblings). The display march accepts a
  // hit anywhere within its pixel cone, so a silhouette ray can be
  // accepted beside a bead it never enters; a split forced there
  // refracts a chord that starts outside the sphere, meets the wall
  // past the critical angle and circles by total internal reflection
  // until the path caps. All three fields are SIGNED with an exact
  // membership (the curved solid's and C0's is the field's own sign; the
  // sphere-inversion set's is its exact membership predicate), so the
  // query can say whether the ray really enters: one unanchored outside
  // path from the march's hit, whose miss is the rear scene (the
  // near-miss reads as background, as the oracle's trace reads it) and
  // whose boundary is split by the loop like any other.
  var primary: TransportPath;
  primary.origin = origin;
  primary.dir = dir;
  primary.energy = vec3f(1.0);
  primary.inside = 0u;
  primary.interfaces = 0u;
  primary.bound = transportChildBound(primary.energy);
  primary.anchorPresent = 0u;
  primary.anchorPoint = origin;
  primary.anchorPad2 = 0u;
  primary.exitPresent = 0u;
  stack[0] = primary;
  sp = 1u;
`}${
        transportChunk
          ? `  }
  let chunkStartProcessed = processed;
`
          : ""
      }  // --- the oracle's work-list loop ---
  loop {
    if (sp == 0u) {
      out.status = select(TRANSPORT_STATUS_COMPLETE, TRANSPORT_STATUS_RESIDUAL, residual > 0.0);
      break;
    }
${
  transportChunk
    ? `    // Pause BEFORE popping: no path, residual term, or arithmetic order
    // changes at a scheduling boundary, so the quantum the host picks per
    // submission moves no pixel. The cumulative guards below remain.
    if (processed - chunkStartProcessed >= finiteWork.quantum) {
      finiteWork.slots[workSlot].sp = sp;
      finiteWork.slots[workSlot].processed = processed;
      finiteWork.slots[workSlot].radiance = radiance;
      finiteWork.slots[workSlot].residual = residual;
      for (var i = 0u; i < sp; i++) {
        finiteWork.slots[workSlot].stack[i] = stack[i];
      }
      atomicAdd(&finiteWork.running, 1u);
      out.status = TRANSPORT_STATUS_RUNNING;
      return out;
    }
`
    : ""
}    // A var, not a let: the corner-class retry adopts the sweep's own
    // medium onto the popped path (WGSL forbids member writes through a
    // let-bound struct).
    var path = stack[sp - 1u];
    sp = sp - 1u;
    if (transportPushCut(path, theta)) {
      residual = residual + path.bound;
      continue;
    }
    if (processed >= TRANSPORT_MAX_PROCESSED) {
      residual = residual + path.bound;
      out.status = TRANSPORT_STATUS_UNRESOLVED;
      out.failure = TRANSPORT_FAILURE_PROCESSED;
      break;
    }
    if (path.interfaces >= TRANSPORT_MAX_INTERFACES) {
      residual = residual + path.bound;
      out.status = TRANSPORT_STATUS_UNRESOLVED;
      out.failure = TRANSPORT_FAILURE_INTERFACES;
      break;
    }
    processed = processed + 1u;
    ${
      transportLog
        ? `var hit = TransportBoundary();
    var hitFromLog = false;
    if (logArmed && logPass > 0u) {
      // THE REPLAY LOG'S CONSUMPTION (the fixture's replay arm's rule,
      // which verified it on every glass hit): this pop's bound exceeds
      // the recorded pass's theta, so that pass processed it — same
      // inputs, same world, same answer, in the same relative order.
      // Adopt the recorded result without paying for the march. The
      // cursor advances either way, so an exhausted or absent log just
      // recomputes; the header's ray+pass is the identity an INHERITED
      // slot (a promoted speculative trace) fails, recomputing whole.
      // The cursor's ordinal IS the recorded pass's processed ordinal:
      // its pops all carry bound > its theta, so the two sequences are
      // one-to-one, and the base ordinal latched in the header covers
      // mid-trace arming.
      let prevTheta = theta * 2.0;
      if (path.bound > prevTheta) {
        let inReg = logRegion +
          ((logPass + 1u) % 2u) * TRANSPORT_LOG_REGION_WORDS;
        if (transportLogData[inReg] == logRay &&
            (transportLogData[inReg + 1u] & 7u) == logPass - 1u) {
          let base = transportLogData[inReg + 1u] >> 3u;
          let count = transportLogData[inReg + 2u];
          let idx = logCursor - base;
          if (logCursor >= base && idx < count) {
            let e = inReg + TRANSPORT_LOG_HEADER_WORDS +
              idx * TRANSPORT_LOG_ENTRY_WORDS;
            let kr = transportLogData[e];
            hit.kind = kr & 255u;
            hit.reason = (kr >> 8u) & 255u;
            hit.t = bitcast<f32>(transportLogData[e + 1u]);
            hit.normal = vec3f(
              bitcast<f32>(transportLogData[e + 2u]),
              bitcast<f32>(transportLogData[e + 3u]),
              bitcast<f32>(transportLogData[e + 4u]),
            );
            hitFromLog = true;
          }
        }
        logCursor = logCursor + 1u;
        finiteWork.slots[workSlot].pad.y = logCursor;
      }
    }
    if (!hitFromLog) {
      hit = ${`transportNextBoundary(path.origin, path.dir, path.anchorPresent, path.anchorPoint, path.inside, eps, li)`};
    }
    if (logArmed) {
      // THE REPLAY LOG'S WRITE: this pass's own region (the parity
      // ping-pong), its header latched at the first armed pop — the
      // writing ray and pass, the base ordinal this pop starts the log
      // at, the count — then every processed pop's answer, positionally
      // from the base, with the count kept current so the next pass's
      // consumer reads exactly what this pass answered. A refusal rides
      // the log like any other answer: the consuming pass fails at it
      // bit for bit, as the oracle's failure-is-final rule says it must.
      let outReg = logRegion + (logPass % 2u) * TRANSPORT_LOG_REGION_WORDS;
      let wOrd = processed - 1u;
      if (transportLogData[outReg] != logRay ||
          (transportLogData[outReg + 1u] & 7u) != logPass) {
        transportLogData[outReg] = logRay;
        transportLogData[outReg + 1u] = logPass | (wOrd << 3u);
        transportLogData[outReg + 2u] = 0u;
      }
      let wBase = transportLogData[outReg + 1u] >> 3u;
      let wIdx = wOrd - wBase;
      if (wOrd >= wBase && wIdx < TRANSPORT_LOG_CAP) {
        let e = outReg + TRANSPORT_LOG_HEADER_WORDS +
          wIdx * TRANSPORT_LOG_ENTRY_WORDS;
        transportLogData[e] = (hit.reason << 8u) | hit.kind;
        transportLogData[e + 1u] = bitcast<u32>(hit.t);
        transportLogData[e + 2u] = bitcast<u32>(hit.normal[0]);
        transportLogData[e + 3u] = bitcast<u32>(hit.normal[1]);
        transportLogData[e + 4u] = bitcast<u32>(hit.normal[2]);
        transportLogData[outReg + 2u] = wIdx + 1u;
      }
    }`
        : `var hit = ${`transportNextBoundary(path.origin, path.dir, path.anchorPresent, path.anchorPoint, path.inside, eps, li)`};`
    }
    if (hit.kind == 3u) {
      residual = residual + path.bound;
      out.status = TRANSPORT_STATUS_UNRESOLVED;
      out.failure = TRANSPORT_FAILURE_TRAVERSAL;
      out.reason = hit.reason;
      break;
    }
    if (hit.kind == 2u) {
      if (path.inside == 1u && path.interfaces != 1u) {
        // An inside miss is unresolved, never a background hit — a path
        // that entered through a real crossing cannot miss a closed
        // solid, so this is an anomaly the frame discloses.
        residual = residual + path.bound;
        out.status = TRANSPORT_STATUS_UNRESOLVED;
        out.failure = TRANSPORT_FAILURE_INSIDE_MISS;
        break;
      }
      // The rear seam, displaced by the optical distortion when this path
      // read the rear scene THROUGH the glass (exitPresent — the
      // transmitted child of an exit crossing, whose origin here IS that
      // exit point). The origin-only displacement is the parallel slab's
      // exact ray-space reading: the direction is unchanged, so the
      // direction-only background is shift-invariant and the structured
      // plane terminal carries the bend. The front Fresnel split rides the
      // energy and is never touched; the geometry queries never saw the
      // displacement. Every fallback is the deterministic straight
      // terminal: zero distortion, a vanishing smoothed normal, a
      // degenerate tangent (the emitted fn's applied flag).
      var rearOrigin = path.origin;
      if (${`path.exitPresent == 1u && distortion > 0.0`}) {
        let nS = transportSmoothedNormal(
          path.origin,
          ${DIELECTRIC_DISTORTION_NORMAL_REL} * radius,
          li,
        );
        let disp = dielectricSlabDisplacement(
          path.dir[0],
          path.dir[1],
          path.dir[2],
          nS[0],
          nS[1],
          nS[2],
          ior,
          distortion * radius,
          distortion * radius,
        );
        if (disp[3] > 0.5) {
          rearOrigin = vec3f(
            path.origin[0] + disp[0],
            path.origin[1] + disp[1],
            path.origin[2] + disp[2],
          );
        }
      }
      let rear = transportRearRadiance(rearOrigin, path.dir, bg, li);
      radiance = radiance + rear * path.energy;
      if (any(radiance != radiance) || any(abs(radiance) > vec3f(3.0e38))) {
        out.status = TRANSPORT_STATUS_INVALID;
        break;
      }
      continue;
    }
    // Boundary event: Beer over the traversed interior segment, then the
    // Fresnel split — the oracle's lines, the emitted optics body's fns.
    // The interface's media derive from the SEGMENT GEOMETRY — which side
    // of the surface the segment started on — not the inherited medium
    // flag: on every honest event the two agree exactly, and on a stale
    // one (the grazing TIR crawl's phantom band crossings, whose child
    // used to escape the solid and miss) the geometry re-anchors the
    // split. The path's inside flag stays the claimed medium the boundary
    // query cross-checks.
    let n = hit.normal;
    let dotDN = dot(path.dir, n);
    let childOrigin = path.origin + path.dir * hit.t;
    let incidentInGlass = dot(path.origin - childOrigin, n) < 0.0;
    var energy = path.energy;
    if (incidentInGlass) {
      energy = vec3f(
        path.energy[0] * dielectricBeerThroughput(absorb[0], hit.t, radius),
        path.energy[1] * dielectricBeerThroughput(absorb[1], hit.t, radius),
        path.energy[2] * dielectricBeerThroughput(absorb[2], hit.t, radius),
      );
    }${`
    let fromIor = select(1.0, ior, incidentInGlass);
    let toIor = select(ior, 1.0, incidentInGlass);`}
    let bend = dielectricRefract(path.dir[0], path.dir[1], path.dir[2], n[0], n[1], n[2], fromIor, toIor);
    var abort = false;
    if (bend[3] > 0.5) {
      // Total internal reflection: one child, full (Beer-damped) energy,
      // the reflected direction, the incident medium.
      var child: TransportPath;
      child.origin = childOrigin;
      child.dir = bend.xyz;
      child.energy = energy;
      child.inside = select(0u, 1u, incidentInGlass);
      child.interfaces = path.interfaces + 1u;
      child.anchorPresent = 1u;${`
      child.anchorPoint = childOrigin;
      child.anchorPad2 = 0u;`}
      child.exitPresent = 0u;
      child.bound = transportChildBound(energy);
      if (transportPushCut(child, theta)) {
        residual = residual + child.bound;
      } else if (sp >= TRANSPORT_MAX_STACK) {
        residual = residual + child.bound;
        out.status = TRANSPORT_STATUS_UNRESOLVED;
        out.failure = TRANSPORT_FAILURE_STACK;
        abort = true;
      } else {
        stack[sp] = child;
        sp = sp + 1u;
      }
    } else {
      let f = dielectricFresnel(abs(dotDN), fromIor, toIor);
      var trans: TransportPath;
      trans.origin = childOrigin;
      trans.dir = bend.xyz;
      trans.energy = energy * (1.0 - f);
      trans.inside = select(1u, 0u, incidentInGlass);
      trans.interfaces = path.interfaces + 1u;
      trans.anchorPresent = 1u;${`
      trans.anchorPoint = childOrigin;
      trans.anchorPad2 = 0u;`}
      // Only the transmitted child of an EXIT crossing reads the rear
      // scene through the glass; every other child resets the flag, so a
      // mirror view at a later entry never displaces.
      trans.exitPresent = select(0u, 1u, incidentInGlass);
      trans.bound = transportChildBound(trans.energy);
      var refl: TransportPath;
      refl.origin = childOrigin;
      refl.dir = path.dir - 2.0 * dotDN * n;
      refl.energy = energy * f;
      refl.inside = select(0u, 1u, incidentInGlass);
      refl.interfaces = path.interfaces + 1u;
      refl.anchorPresent = 1u;${`
      refl.anchorPoint = childOrigin;
      refl.anchorPad2 = 0u;`}
      refl.exitPresent = 0u;
      refl.bound = transportChildBound(refl.energy);
      // Push the stronger child first, so the weaker actual-throughput
      // child is processed first; Fresnel is not assumed below 0.5.
      var first: TransportPath;
      var second: TransportPath;
      if (refl.bound >= trans.bound) {
        first = refl;
        second = trans;
      } else {
        first = trans;
        second = refl;
      }
      if (transportPushCut(first, theta)) {
        residual = residual + first.bound;
      } else if (sp >= TRANSPORT_MAX_STACK) {
        residual = residual + first.bound;
        out.status = TRANSPORT_STATUS_UNRESOLVED;
        out.failure = TRANSPORT_FAILURE_STACK;
        abort = true;
      } else {
        stack[sp] = first;
        sp = sp + 1u;
      }
      if (!abort) {
        if (transportPushCut(second, theta)) {
          residual = residual + second.bound;
        } else if (sp >= TRANSPORT_MAX_STACK) {
          residual = residual + second.bound;
          out.status = TRANSPORT_STATUS_UNRESOLVED;
          out.failure = TRANSPORT_FAILURE_STACK;
          abort = true;
        } else {
          stack[sp] = second;
          sp = sp + 1u;
        }
      }
    }
    if (abort) {
      break;
    }
  }
${
  transportChunk
    ? `  finiteWork.slots[workSlot].sp = 0u;
  finiteWork.slots[workSlot].processed = processed;
`
    : ""
}  out.radiance = radiance;
  out.residual = residual;
  return out;
}

// The transport pass: one ray per invocation, replay-pass resumable. The
// pixel's record (binding 14) carries pending identity across passes;
// accepted samples overwrite the seed's pixel with the composed linear
// radiance (encoded and fogged by the hit path's own output lines);
// invalid and schedule-exhausted samples go black — never background —
// with the frame's counts disclosing them.
@compute @workgroup_size(${workgroupSize})
fn transportRays(
  @builtin(global_invocation_id) gid: vec3u,
  @builtin(local_invocation_index) li: u32,
) {${siCore && opts.sphereInversionWorkgroupTable ? "\n  siLoadTable(li);" : ""}
  let slotI = gid.x;
  if (slotI >= params.itemCount) {
    return;
  }${
    transportChunk
      ? `
  // The host keeps this batch's ray list and replay threshold fixed until
  // every slot is done. Reject malformed lengths before addressing a slot.
  if (slotI >= arrayLength(&transportStatusOut)) {
    return;
  }${
    siGlassChunk
      ? `
  if (slotI >= arrayLength(&activeList)) {
    finiteWorkReject(slotI, 0xffffffffu, 0u);
    return;
  }
  // THE POOL'S SLOT WORD (the host's transport pool): the ray in the low
  // ${SPHERE_INVERSION_POOL_RAY_BITS} bits, its replay pass above them, a speculative trace in bit
  // 30 and a fresh start in the top bit. A finished slot takes the next
  // queued ray — a later pass's included — so each slot carries its own
  // theta. A SPECULATIVE slot (finite-transport-work.ts) never writes the
  // ray's outputs: it stores its result, and a finished one re-dispatched
  // with the bit clear commits it.
  let slotWord = activeList[slotI];
  let ray = slotWord & ${SPHERE_INVERSION_POOL_RAY_MASK}u;
  let replayPass = (slotWord >> ${SPHERE_INVERSION_POOL_RAY_BITS}u) & ${SPHERE_INVERSION_POOL_PASS_MASK}u;
  let slotStart = finiteWork.initialize == 1u || (slotWord >> 31u) == 1u;
  let specSlot = (slotWord & ${SPHERE_INVERSION_POOL_SPEC_BIT}u) != 0u;
  var commitStored = false;
  // THE JOINT POOL (finite-transport-work.ts): with a nonzero stride the
  // ray is GLOBAL over every supersample's arena, and the pixel and the
  // sample's own sub-pixel offset derive from it. Buffers index by the
  // global ray; only the camera ray reads the pixel.
  let sampleStride = finiteWork.sampleStride;
  var pixelRay = ray;
  var sub = shade.pixelJitter;
  if (sampleStride > 0u) {
    let jitterCount = ${SPHERE_INVERSION_JOINT_SAMPLES_MAX}u;
    let sampleI = ray / sampleStride;
    if (sampleI >= jitterCount || arrayLength(&opticsMaps) < jitterCount) {
      finiteWorkReject(slotI, 0xffffffffu, 0u);
      return;
    }
    pixelRay = ray % sampleStride;
    sub = opticsMaps[arrayLength(&opticsMaps) - jitterCount + sampleI].xy;
  }`
      : `
  let replayPass = u32(shade.transport[0]);
  if (slotI >= arrayLength(&activeList)) {
    finiteWorkReject(slotI, 0xffffffffu, replayPass);
    return;
  }
  let ray = activeList[slotI];`
  }`
      : `
  let ray = activeList[slotI];`
  }${
    transportChunk
      ? `
  if (slotI >= arrayLength(&finiteWork.slots) ||
      finiteWork.rayCount != params.itemCount ||
      finiteWork.rayCount > arrayLength(&finiteWork.slots) ||
      finiteWork.initialize > 1u || finiteWork.generation == 0u ||
      finiteWork.quantum == 0u ||
      replayPass >= TRANSPORT_REPLAY_PASSES ||${
        siGlassChunk
          ? ""
          : `
      shade.transport[0] != f32(replayPass) ||`
      }
      ray >= arrayLength(&states) ||
      ray >= arrayLength(&transportState) / 2u ||
      ray >= arrayLength(&colorOut) || ray >= arrayLength(&layerOut)) {
    finiteWorkReject(slotI, ray, replayPass);
    return;
  }
  if (${siGlassChunk ? "slotStart" : "finiteWork.initialize == 1u"}) {
    finiteWorkReset(slotI, ray, replayPass);
  } else {
    if (finiteWork.slots[slotI].pixel != ray ||
        finiteWork.slots[slotI].replayPass != replayPass ||
        finiteWork.slots[slotI].generation != finiteWork.generation ||
        finiteWork.slots[slotI].done > 1u ||
        finiteWork.slots[slotI].sp > TRANSPORT_MAX_STACK ||
        finiteWork.slots[slotI].processed > TRANSPORT_MAX_PROCESSED ||
        !all(abs(finiteWork.slots[slotI].radiance) <= vec3f(3.0e38)) ||
        !(finiteWork.slots[slotI].residual >= 0.0 &&
          finiteWork.slots[slotI].residual <= 3.0e38)) {
      finiteWorkReject(slotI, ray, replayPass);
      return;
    }
    if (finiteWork.slots[slotI].done == 1u) {
      // Preserve this slot's final status while other rays keep running.
      if (finiteWork.slots[slotI].sp != 0u ||
          (transportStatusOut[slotI] & 255u) > ${SURFACE_GPU_TRANSPORT_SKIPPED}u) {
        finiteWorkReject(slotI, ray, replayPass);
        return;
      }${
        siGlassChunk
          ? `
      // THE COMMIT: a finished speculative trace, re-dispatched with the
      // speculative bit clear, writes its stored result once, through the
      // same output lines a trace finishing here would.
      if (specSlot ||
          (finiteWork.slots[slotI].pad.x & ${SPHERE_INVERSION_SPEC_STORED}u) == 0u) {
        return;
      }
      commitStored = true;`
          : `
      return;`
      }
    }
    if (${siGlassChunk ? "!commitStored && (" : ""}finiteWork.slots[slotI].sp == 0u ||
        finiteWork.slots[slotI].processed == 0u ||
        transportStatusOut[slotI] != TRANSPORT_STATUS_RUNNING${siGlassChunk ? ")" : ""}) {
      finiteWorkReject(slotI, ray, replayPass);
      return;
    }
  }`
      : ""
  }
  let prevStatus = u32(transportState[ray * 2u + 1u][0]);
  if (prevStatus == TRANSPORT_STATUS_COMPLETE ||
      prevStatus == TRANSPORT_STATUS_RESIDUAL ||
      prevStatus == TRANSPORT_STATUS_INVALID) {${
        transportChunk
          ? `
    if (${siGlassChunk ? "!slotStart && !specSlot" : "finiteWork.initialize == 0u"}) {
      finiteWorkReject(slotI, ray, replayPass);
      return;
    }
    // A speculative trace whose ray went final under it (possibly within
    // this very dispatch) stops here without writing: the host drops it.
    finiteWork.slots[slotI].done = 1u;
    transportStatusOut[slotI] = prevStatus;`
          : ""
      }
    return;
  }
  let st = states[ray];
  if (st.y != ${SURFACE_GPU_RAY_HIT}.0) {${
    transportChunk
      ? `
    if (${siGlassChunk ? "!slotStart" : "finiteWork.initialize == 0u"}) {
      finiteWorkReject(slotI, ray, replayPass);
      return;
    }
    finiteWork.slots[slotI].done = 1u;
    transportStatusOut[slotI] = ${SURFACE_GPU_TRANSPORT_SKIPPED}u;`
      : ""
  }
    return;
  }
  ${
    siGlassChunk
      ? `let px = pixelRay % params.rasterWidth;
  let py = pixelRay / params.rasterWidth;`
      : `let px = ray % params.rasterWidth;
  let py = ray / params.rasterWidth;
  let sub = shade.pixelJitter;`
  }
  ${backdropImageUvWgsl("full")}
  let bg = ${BACKDROP_GRADIENT_WGSL};
  let ndcX = ((full.x + sub.x) / shade.bgExtent.x) * 2.0 - 1.0;
  let ndcY = ((full.y + sub.y) / shade.bgExtent.y) * 2.0 - 1.0;
  let nearP = shade.invProjView * vec4f(ndcX, ndcY, -1.0, 1.0);
  let farP = shade.invProjView * vec4f(ndcX, ndcY, 1.0, 1.0);
  let rd = normalize(farP.xyz / farP.w - nearP.xyz / nearP.w);
  let ro = params.ro;
  let t = st.x;
  let pos = ro + rd * t;
${coverWinnerSeed}  let hi = surfaceDEHitInfo(pos, li);
  let fSlot = clamp(hi.firstChoice, 0, i32(${shadeSlotCount}) - 1);
  let lane0 = opticsMaps[u32(fSlot) * 2u];
  let lane1 = opticsMaps[u32(fSlot) * 2u + 1u];
  if (lane0[0] <= 0.0) {
    // A classic slot: shadeRays owns this pixel exactly as before.${
      transportChunk
        ? `
    if (${siGlassChunk ? "!slotStart" : "finiteWork.initialize == 0u"}) {
      finiteWorkReject(slotI, ray, replayPass);
      return;
    }
    finiteWork.slots[slotI].done = 1u;`
        : ""
    }
    transportStatusOut[slotI] = ${SURFACE_GPU_TRANSPORT_SKIPPED}u;
    return;
  }
  let ior = lane0[0];
  let radius = lane0[1];
  let absorb = vec3f(lane0[2], lane0[3], lane1[0]);
  let distortion = lane1[1];${transportChunk ? "" : "\n  let replayPass = u32(shade.transport[0]);"}
  let theta = dielectricReplayTheta(f32(replayPass), TRANSPORT_INITIAL_THETA);${
    siGlassChunk
      ? `
  var traced: TransportTrace;
  if (commitStored) {
    // The stored result, exactly as the speculative trace produced it.
    let packed = finiteWork.slots[slotI].pad.x;
    traced.radiance = finiteWork.slots[slotI].radiance;
    traced.residual = finiteWork.slots[slotI].residual;
    traced.status = packed & 255u;
    traced.failure = (packed >> 8u) & 255u;
    traced.reason = (packed >> 16u) & 255u;
    finiteWork.slots[slotI].pad.x = 0u;
  } else {
    traced = transportTrace(pos, rd, theta, ior, radius, absorb, bg, li, distortion, slotI);
  }`
      : `
  let traced = transportTrace(pos, rd, theta, ior, radius, absorb, bg, li, distortion${transportChunk ? ", slotI" : ""});`
  }${
    transportChunk
      ? `
  if (traced.status == TRANSPORT_STATUS_RUNNING) {
    // Partial radiance remains private to the work buffer. Neither the
    // pixel nor its outer replay record is finalized at a scheduling pause.
    transportStatusOut[slotI] = TRANSPORT_STATUS_RUNNING;
    return;
  }
  finiteWork.slots[slotI].done = 1u;${
    siGlassChunk
      ? `
  if (specSlot) {
    // Finished speculatively: keep the result in the slot, write nothing.
    // The stored radiance and residual must pass the resume validity check
    // a commit runs through, so a non-finite value (only an INVALID trace
    // makes one, whose output lines write black) is stored as zero.
    let radianceOk = all(abs(traced.radiance) <= vec3f(3.0e38));
    let residualOk = traced.residual >= 0.0 && traced.residual <= 3.0e38;
    finiteWork.slots[slotI].radiance = select(vec3f(0.0), traced.radiance, radianceOk);
    finiteWork.slots[slotI].residual = select(0.0, traced.residual, residualOk);
    finiteWork.slots[slotI].pad.x = ${SPHERE_INVERSION_SPEC_STORED}u | traced.status |
      (traced.failure << 8u) | (traced.reason << 16u);
    transportStatusOut[slotI] = traced.status;
    return;
  }`
      : ""
  }`
      : ""
  }
  if (traced.status == TRANSPORT_STATUS_INVALID) {
    // Never retried, never presented as background: black, disclosed by
    // the frame's invalid count.
    transportState[ray * 2u] = vec4f(0.0, 0.0, 0.0, traced.residual);
    transportState[ray * 2u + 1u] = vec4f(
      f32(TRANSPORT_STATUS_INVALID), f32(traced.failure), f32(traced.reason), f32(replayPass));
    colorOut[ray] = pack4x8unorm(vec4f(0.0, 0.0, 0.0, 1.0));
    layerOut[ray] = packSurfaceLayer(1.0, 0.0, surfaceCoc(dot(pos - ro, params.fwd)));
    transportStatusOut[slotI] = TRANSPORT_STATUS_INVALID;
    return;
  }
  let accepted = (traced.status == TRANSPORT_STATUS_COMPLETE ||
      traced.status == TRANSPORT_STATUS_RESIDUAL) &&
    traced.residual <= TRANSPORT_ERROR_BUDGET;
  if (accepted) {
    transportState[ray * 2u] = vec4f(traced.radiance, traced.residual);
    transportState[ray * 2u + 1u] = vec4f(
      f32(traced.status), 0.0, 0.0, f32(replayPass));
    // The hit path's own output lines: linear radiance encoded by the
    // file's 2.2 convention, then the depth fog at the primary hit.
    let display = pow(max(traced.radiance, vec3f(0.0)), vec3f(1.0 / 2.2));
    let radiusG = params.visibleRadius * 1.02;
    let bq = dot(ro, rd);
    let cq = dot(ro, ro) - radiusG * radiusG;
    let sq = sqrt(max(bq * bq - cq, 0.0));
    let visR = params.visibleRadius;
    let tEnter = min(max(-bq - sq, 0.0), t);
    let fog = 1.0 - exp(-0.12 * pow((t - tEnter) * params.fogDensity / max(visR, 1.0e-6), 2.0));
    let col = mix(display, mix(bg, shade.fogTint, shade.fogTintStrength), clamp(fog, 0.0, 1.0));
    colorOut[ray] = pack4x8unorm(vec4f(col, 1.0));
    layerOut[ray] = packSurfaceLayer(1.0, clamp(fog, 0.0, 1.0), surfaceCoc(dot(pos - ro, params.fwd)));
    transportStatusOut[slotI] = traced.status;
    return;
  }
  // A FAILED trace is final at its first failure, not re-traced (the
  // replay contract's failure-is-final rule, surface-dielectric.ts's
  // DIELECTRIC_REPLAY_PASSES): a path's bound never exceeds its parent's,
  // so the paths a halved theta keeps are an ancestor-closed SUPERSET
  // visited in the same relative order, the failing path is re-created
  // bit for bit, and every later pass fails again at it or earlier. Only
  // the census's failure detail could differ, and it now names the first.
  if (traced.status == TRANSPORT_STATUS_UNRESOLVED ||
      replayPass + 1u >= TRANSPORT_REPLAY_PASSES) {
    // The replay schedule is exhausted (or the trace failed): final
    // unresolved work. Never background — black, disclosed by the frame's
    // unresolved count.
    transportState[ray * 2u] = vec4f(traced.radiance, traced.residual);
    transportState[ray * 2u + 1u] = vec4f(
      f32(TRANSPORT_STATUS_UNRESOLVED), f32(traced.failure), f32(traced.reason), f32(replayPass));
    colorOut[ray] = pack4x8unorm(vec4f(0.0, 0.0, 0.0, 1.0));
    layerOut[ray] = packSurfaceLayer(1.0, 0.0, surfaceCoc(dot(pos - ro, params.fwd)));
    // The failure kind and refusal reason ride the status word's upper
    // bytes on EVERY backend, so the frame's census names what failed.
    transportStatusOut[slotI] = TRANSPORT_STATUS_UNRESOLVED | (traced.failure << 8u) | (traced.reason << 16u);
    return;
  }
  // Still pending: keep the pending identity; the next pass re-traces
  // this sample from scratch at the halved theta.
  transportState[ray * 2u + 1u] = vec4f(
    f32(TRANSPORT_STATUS_PENDING), f32(traced.failure), f32(traced.reason), f32(replayPass));
  transportStatusOut[slotI] = TRANSPORT_STATUS_PENDING;
}
`
    : "";
  return { opticsBlock };
}

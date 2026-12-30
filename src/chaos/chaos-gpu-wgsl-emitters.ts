/**
 * Shape-emitter (condensation) sampling in WGSL, for both kernels: the
 * derived RNG stream, the bounded primitive, gear and mesh samplers, the
 * part test and the slot's min-index acceptance. The shape vocabulary is 3D
 * always, so the code is one text; only the comments differ, and both sets
 * sit here. `chaos-gpu-emitters.ts` packs what this reads.
 */

/** The comment blocks one dimension writes over the shared code, in order. */
export interface EmitterWgslNotes {
  section: string;
  next: string;
  ball: string;
  torus: string;
  capsule: string;
  gear: string;
  mesh: string;
  part: string;
  slot: string;
}

export const EMITTER_WGSL_NOTES_3D: EmitterWgslNotes = {
  section: `\
//
// chaos-game.ts's contract: an emitter step draws EXACTLY ONE value from
// the PRIMARY stream (emitterSeed) to seed a DERIVED stream, and the
// sampler spends UNBOUNDEDLY from that derived stream alone — so the
// primary stream's cost per emitter step stays constant regardless of what
// the sampler does. Below that seed draw, this kernel does NOT mirror the
// CPU's own draw pattern (which includes unbounded rejection loops for the
// torus and gear primitives, and for multi-part overlap correction — see the
// Slot layout doc's EmitterPart entry): UNBOUNDED REJECTION LOOPS ARE
// FORBIDDEN ON DEVICE (a device-hang hazard this codebase treats as a hard
// failure class elsewhere — see strip-planner.ts's i915 preemption notes).
// Primitive sampling below is rejection-free; the union-overlap correction
// uses a hard 64-proposal cap plus one known-positive-measure fallback draw.
// Thus every sampler spends a bounded number of derived draws while matching
// the CPU's target measure up to the documented fallback bias. The device
// sampler's individual POINTS therefore do not match the CPU's draw for
// draw — exactly the module doc's standing "statistically indistinguishable
// render, not a byte-identical one" contract one layer further in.
`,
  next: `\
// chaos-game-emitters.ts's createEmitterStream (mulberry32), restated for a single
// u32 state — the DERIVED stream, kept separate from the primary PCG
// stream (pcgNext/rand01) above. Output normalization mirrors rand01's own
// top-24-bit convention (guaranteeing strictly < 1) rather than
// mulberry32's raw /2^32 division — not required to be bit-exact with the
// CPU's derived stream (see this section's own doc).
`,
  ball: `\
// constant-draw (3), no rejection; WGSL has no cbrt, but the argument is
// always >= 0 (emitterNext's range), so pow(x, 1/3) is exact for it.
`,
  torus: `\
// shapes.ts's torus sampler draws (theta, rho-quantile) exactly as below,
// then ACCEPT-REJECTS phi against the (major + rho*cos(phi)) volume
// weight — forbidden on device (this section's doc). The conditional
// density of phi given rho is (1 + e*cos(phi)) / (2*PI), e = rho/major;
// its CDF phi + e*sin(phi) = 2*PI*u is Kepler's equation, inverted here
// by a FIXED six-step Newton iteration from the mean-anomaly guess
// (standard practice for this exact equation, and reliable over this
// domain's e in [0, 1]) instead of rho's rejection loop — constant draws
// (3), zero rejection, matching the sampler's MEASURE rather than its
// algorithm.
`,
  capsule: `\
// shapes.ts's capsule sampler: one draw picks the cylinder body vs. the
// two end caps (weighted by volume — the caps are one full ball split by
// the axial plane, exactly like the CPU closure), each branch constant-draw
// and rejection-free already, so this needs no restatement beyond the
// orthonormal basis (wz, u, v) — cheap to re-derive on device from (a, b)
// rather than a third host-precomputed field.
`,
  gear: `\
// (buildGearTriangleTable, module doc's binding-7 entry): draw picks a
// triangle by cumulative area (bounded binary search, pickSlot's own
// idiom), then an exact uniform point within it via the standard
// sqrt-barycentric construction — constant draws (4), zero rejection.
`,
  mesh: `\
// A catalog mesh's area-CDF followed by three 3D vertices per triangle.
// The sqrt-barycentric draw is uniform on the selected triangle; selecting
// through cumulative area therefore samples the whole mesh by surface area.
`,
  part: `\
// Dispatch one EmitterPart's own primitive sampler (its LOCAL-frame draw),
// then pose it exactly as shapes.ts's toWorld: scale, then rotate
// (part.rot0..2's baked row-major 3x3 — toWorld's FORWARD application, not
// partSdf's transpose), then offset.
`,
  slot: `\
// One slot's whole emitter sample. The single-part fast path preserves its
// old derived-stream draw sequence exactly. A multi-part slot mirrors the CPU
// sampler's min-index acceptance for at most EMITTER_OVERLAP_ATTEMPTS weighted
// proposals, then terminates with one fresh sample from the host-packed first
// positive-measure part rather than risking an unbounded device loop.
`,
};

export const EMITTER_WGSL_NOTES_4D: EmitterWgslNotes = {
  section: `\
// The 3D kernel's whole emitter section VERBATIM: the shape vocabulary is
// 3D always (shapes.ts's own parity statement), so this dimension's
// sampling is byte-for-byte the 3D kernel's — see that module's copy of
// this comment block for the RNG-parity/no-rejection-loops contract this
// section follows. applySlot below is the one place that differs,
// embedding the vec3f sample at w = 0 before this slot's 4D affine poses
// it (stepOrbit4's own emitter branch).
`,
  next: `\
// chaos-game-emitters.ts's createEmitterStream (mulberry32), restated for the
// DERIVED stream — kept separate from the primary PCG stream (pcgNext/
// rand01) above; see this section's own doc for the output-normalization
// note (rand01's top-24-bit convention, not mulberry32's raw division).
`,
  ball: `\
// constant-draw (3), no rejection.
`,
  torus: `\
// shapes.ts's torus sampler's rho/theta exactly, phi's conditional density
// (1 + e*cos(phi)) / (2*PI) inverted by a fixed six-step Newton iteration
// on its Kepler-shaped CDF instead of the CPU's accept-reject on phi — see
// the 3D kernel's own emitterDrawTorus doc for the full derivation.
`,
  capsule: `\
// shapes.ts's capsule sampler: cylinder-vs-cap pick, then each branch's
// own constant-draw closed form; the orthonormal basis (wz, u, v)
// re-derived on device from (a, b).
`,
  gear: `\
// (chaos-gpu-emitters.ts's buildGearTriangleTable, this module's binding-7 entry).
`,
  mesh: "",
  part: `\
// Dispatch one EmitterPart's own primitive sampler, then pose it exactly
// as shapes.ts's toWorld: scale, rotate (row-major forward 3x3), offset.
`,
  slot: `\
// The 3D kernel's bounded min-index acceptance verbatim. The single-part
// path preserves the old derived-stream sequence; a multi-part slot gets at
// most 64 weighted proposals and then one fresh positive-measure fallback.
`,
};

export const emitterSamplingWgsl = (
  notes: EmitterWgslNotes,
): string => /* wgsl */ `\
// --- shape emitter (condensation) sampling ----------------------------
${notes.section}
${notes.next}fn emitterNext(state: ptr<function, u32>) -> f32 {
  *state = (*state) + 0x6d2b79f5u;
  let seed = *state;
  var t: u32 = (seed ^ (seed >> 15u)) * (1u | seed);
  t = (t + ((t ^ (t >> 7u)) * (61u | t))) ^ t;
  return f32((t ^ (t >> 14u)) >> 8u) * (1.0 / 16777216.0);
}

// shapes.ts's drawBall: cbrt-radius, cosine-uniform direction — exact,
${notes.ball}fn emitterDrawBall(state: ptr<function, u32>) -> vec3f {
  let r = pow(emitterNext(state), 1.0 / 3.0);
  let ct = 2.0 * emitterNext(state) - 1.0;
  let st = sqrt(max(0.0, 1.0 - ct * ct));
  let ph = 2.0 * PI * emitterNext(state);
  return vec3f(r * st * cos(ph), r * st * sin(ph), r * ct);
}

fn emitterDrawSphere(state: ptr<function, u32>, radius: f32) -> vec3f {
  return emitterDrawBall(state) * radius;
}

fn emitterDrawBox(state: ptr<function, u32>, half: vec3f) -> vec3f {
  return vec3f(
    (2.0 * emitterNext(state) - 1.0) * half.x,
    (2.0 * emitterNext(state) - 1.0) * half.y,
    (2.0 * emitterNext(state) - 1.0) * half.z,
  );
}

${notes.torus}fn emitterDrawTorus(state: ptr<function, u32>, major: f32, minor: f32) -> vec3f {
  let th = 2.0 * PI * emitterNext(state);
  let rho = minor * sqrt(emitterNext(state));
  let e = clamp(rho / max(major, 1e-9), 0.0, 1.0);
  let m = 2.0 * PI * emitterNext(state);
  var phi = m;
  for (var i = 0u; i < 6u; i++) {
    let f = phi + e * sin(phi) - m;
    let fp = 1.0 + e * cos(phi);
    phi = phi - f / max(fp, 1e-6);
  }
  let rad = major + rho * cos(phi);
  return vec3f(rad * cos(th), rad * sin(th), rho * sin(phi));
}

${notes.capsule}fn emitterDrawCapsule(state: ptr<function, u32>, a: vec3f, b: vec3f, r: f32) -> vec3f {
  let ba = b - a;
  let len = length(ba);
  var wz = vec3f(0.0, 0.0, 1.0);
  if (len > 0.0) {
    wz = ba / len;
  }
  var pick = vec3f(1.0, 0.0, 0.0);
  if (abs(wz.x) >= 0.9) {
    pick = vec3f(0.0, 1.0, 0.0);
  }
  var u = cross(wz, pick);
  u = u / length(u);
  let v = cross(wz, u);
  let vCyl = PI * r * r * len;
  let vCaps = (4.0 / 3.0) * PI * r * r * r;
  if (emitterNext(state) * (vCyl + vCaps) < vCyl) {
    let t = emitterNext(state) * len;
    let rho = r * sqrt(emitterNext(state));
    let phi = 2.0 * PI * emitterNext(state);
    return a + wz * t + u * (rho * cos(phi)) + v * (rho * sin(phi));
  }
  let bp = emitterDrawBall(state) * r;
  var end = a;
  if (dot(bp, wz) >= 0.0) {
    end = b;
  }
  return end + bp;
}

// The gear profile's host-built triangle-area CDF
${notes.gear}fn emitterDrawGear(state: ptr<function, u32>, tableOffset: u32, triCount: u32, halfHeight: f32) -> vec3f {
  let total = emitterTriangleTable[tableOffset + triCount - 1u];
  let needle = emitterNext(state) * total;
  var lo = 0u;
  var hi = triCount - 1u;
  loop {
    if (lo >= hi) {
      break;
    }
    let mid = (lo + hi) >> 1u;
    if (needle < emitterTriangleTable[tableOffset + mid]) {
      hi = mid;
    } else {
      lo = mid + 1u;
    }
  }
  let vBase = tableOffset + triCount + lo * 6u;
  let v0 = vec2f(emitterTriangleTable[vBase], emitterTriangleTable[vBase + 1u]);
  let v1 = vec2f(emitterTriangleTable[vBase + 2u], emitterTriangleTable[vBase + 3u]);
  let v2 = vec2f(emitterTriangleTable[vBase + 4u], emitterTriangleTable[vBase + 5u]);
  let su = sqrt(emitterNext(state));
  let u2 = emitterNext(state);
  let aw = 1.0 - su;
  let bw = (1.0 - u2) * su;
  let cw = u2 * su;
  let xy = v0 * aw + v1 * bw + v2 * cw;
  let z = (2.0 * emitterNext(state) - 1.0) * halfHeight;
  return vec3f(xy.x, xy.y, z);
}

${notes.mesh}fn emitterDrawMesh(state: ptr<function, u32>, tableOffset: u32, triCount: u32) -> vec3f {
  let total = emitterTriangleTable[tableOffset + triCount - 1u];
  let needle = emitterNext(state) * total;
  var lo = 0u;
  var hi = triCount - 1u;
  loop {
    if (lo >= hi) {
      break;
    }
    let mid = (lo + hi) >> 1u;
    if (needle < emitterTriangleTable[tableOffset + mid]) {
      hi = mid;
    } else {
      lo = mid + 1u;
    }
  }
  let vBase = tableOffset + triCount + lo * 9u;
  let v0 = vec3f(
    emitterTriangleTable[vBase],
    emitterTriangleTable[vBase + 1u],
    emitterTriangleTable[vBase + 2u],
  );
  let v1 = vec3f(
    emitterTriangleTable[vBase + 3u],
    emitterTriangleTable[vBase + 4u],
    emitterTriangleTable[vBase + 5u],
  );
  let v2 = vec3f(
    emitterTriangleTable[vBase + 6u],
    emitterTriangleTable[vBase + 7u],
    emitterTriangleTable[vBase + 8u],
  );
  let su = sqrt(emitterNext(state));
  let u2 = emitterNext(state);
  return v0 * (1.0 - su) + v1 * ((1.0 - u2) * su) + v2 * (u2 * su);
}

${notes.part}fn emitterSamplePart(state: ptr<function, u32>, part: EmitterPart) -> vec3f {
  let kind = u32(part.kindParams0.x);
  var local: vec3f;
  switch kind {
    case 0u: { // sphere: kindParams0.y = radius.
      local = emitterDrawSphere(state, part.kindParams0.y);
    }
    case 1u: { // box: kindParams0.yzw = half extents.
      local = emitterDrawBox(state, part.kindParams0.yzw);
    }
    case 2u: { // torus: kindParams0.y = major, .z = minor.
      local = emitterDrawTorus(state, part.kindParams0.y, part.kindParams0.z);
    }
    case 3u: { // capsule: kindParams0.yzw = a, params1.xyz = b, .w = radius.
      local = emitterDrawCapsule(state, part.kindParams0.yzw, part.params1.xyz, part.params1.w);
    }
    case 4u: { // gear: kindParams0.y = tableOffset, .z = triCount, .w = halfHeight.
      local = emitterDrawGear(state, u32(part.kindParams0.y), u32(part.kindParams0.z), part.kindParams0.w);
    }
    case 5u: { // mesh: kindParams0.y = tableOffset, .z = triCount.
      local = emitterDrawMesh(state, u32(part.kindParams0.y), u32(part.kindParams0.z));
    }
    default: {
      local = vec3f(0.0);
    }
  }
  let scaled = local * part.poseOffsetScale.w;
  let rotated = vec3f(
    dot(part.rot0.xyz, scaled),
    dot(part.rot1.xyz, scaled),
    dot(part.rot2.xyz, scaled),
  );
  return rotated + part.poseOffsetScale.xyz;
}

fn emitterSdBox2(p: vec2f, b: vec2f) -> f32 {
  let d = abs(p) - b;
  return length(max(d, vec2f(0.0))) + min(max(d.x, d.y), 0.0);
}

fn emitterSdBox3(p: vec3f, b: vec3f) -> f32 {
  let d = abs(p) - b;
  return length(max(d, vec3f(0.0))) + min(max(d.x, max(d.y, d.z)), 0.0);
}

// shapes.ts's partSdf containment predicate over the generic packed part.
// Sampling uses the FORWARD rotation rows above; containment deliberately
// multiplies by their TRANSPOSE, the inverse of the orthonormal pose.
fn emitterPartContains(part: EmitterPart, world: vec3f) -> bool {
  let kind = u32(part.kindParams0.x);
  if (kind == 5u) { // Meshes carry surface measure and contain no candidate.
    return false;
  }
  let shifted = world - part.poseOffsetScale.xyz;
  let local = vec3f(
    part.rot0.x * shifted.x + part.rot1.x * shifted.y + part.rot2.x * shifted.z,
    part.rot0.y * shifted.x + part.rot1.y * shifted.y + part.rot2.y * shifted.z,
    part.rot0.z * shifted.x + part.rot1.z * shifted.y + part.rot2.z * shifted.z,
  ) / part.poseOffsetScale.w;
  var d = 1.0;
  switch kind {
    case 0u: { // sphere
      d = length(local) - part.kindParams0.y;
    }
    case 1u: { // box
      d = emitterSdBox3(local, part.kindParams0.yzw);
    }
    case 2u: { // torus
      let q = vec2f(length(local.xy) - part.kindParams0.y, local.z);
      d = length(q) - part.kindParams0.z;
    }
    case 3u: { // capsule
      let pa = local - part.kindParams0.yzw;
      let ba = part.params1.xyz - part.kindParams0.yzw;
      let h = clamp(dot(pa, ba) / max(dot(ba, ba), EPS), 0.0, 1.0);
      d = length(pa - ba * h) - part.params1.w;
    }
    case 4u: { // gear: params1 = radius, tooth.xy, hole; rot1.w = sector.
      let lp = length(local.xy);
      let seg = part.rot1.w;
      let a0 = atan2(local.y, local.x) + seg * 0.5;
      let a1 = a0 - seg * floor(a0 / seg) - seg * 0.5;
      let gp = vec2f(cos(a1) * lp - part.params1.x, sin(a1) * lp);
      var g = min(lp - part.params1.x, emitterSdBox2(gp, part.params1.yz));
      if (part.params1.w > 0.0) {
        g = max(g, part.params1.w - lp);
      }
      let wz = abs(local.z) - part.kindParams0.w;
      let outside = max(vec2f(g, wz), vec2f(0.0));
      d = min(max(g, wz), 0.0) + length(outside);
    }
    default: {
      d = 1.0;
    }
  }
  return d <= 0.0;
}

fn emitterPickPart(state: ptr<function, u32>, slotIdx: u32, partCount: u32) -> u32 {
  let needle = emitterNext(state) * slots[slotIdx].emitterTotalWeight;
  var lo = 0u;
  var hi = partCount - 1u;
  loop {
    if (lo >= hi) {
      break;
    }
    let mid = (lo + hi) >> 1u;
    if (needle < slots[slotIdx].emitterParts[mid].rot0.w) {
      hi = mid;
    } else {
      lo = mid + 1u;
    }
  }
  return lo;
}

${notes.slot}fn emitterSampleSlot(state: ptr<function, u32>, slotIdx: u32) -> vec3f {
  let partCount = slots[slotIdx].emitterPartCount;
  if (!MULTI_PART_EMITTERS || partCount <= 1u) {
    return emitterSamplePart(state, slots[slotIdx].emitterParts[0]);
  }
  // Hoist the host-packed 64 into a function-local countdown. Unlike a WGSL
  // const loop bound, this runtime uniform cannot invite a compiler to unroll
  // the large sampler/containment body 64 times.
  var attemptsLeft = params.emitterOverlapAttempts;
  loop {
    if (attemptsLeft == 0u) {
      break;
    }
    attemptsLeft -= 1u;
    let pick = emitterPickPart(state, slotIdx, partCount);
    let candidate = emitterSamplePart(state, slots[slotIdx].emitterParts[pick]);
    // Surface-measure meshes neither shadow nor are shadowed. Their selected
    // candidate is accepted directly, matching prepareShapeSampler.
    if (u32(slots[slotIdx].emitterParts[pick].kindParams0.x) == 5u) {
      return candidate;
    }
    var shadowed = false;
    for (var earlier = 0u; earlier < pick; earlier++) {
      if (emitterPartContains(slots[slotIdx].emitterParts[earlier], candidate)) {
        shadowed = true;
        break;
      }
    }
    if (!shadowed) {
      return candidate;
    }
  }
  return emitterSamplePart(
    state,
    slots[slotIdx].emitterParts[slots[slotIdx].emitterFallbackPart],
  );
}

`;

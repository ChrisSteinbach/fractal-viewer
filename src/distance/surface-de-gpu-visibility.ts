import {
  FINITE_TRANSPORT_BUFFER_HEADER_BYTES,
  FINITE_TRANSPORT_WORK_HEADER_BYTES,
} from "../look/finite-transport-work";
import {
  DIELECTRIC_CROSSING_EPS_REL,
  DIELECTRIC_MAX_STACK,
  dielectricOpticsSource,
} from "../look/surface-dielectric";

import { SURFACE_GPU_TRANSPORT_SHADOW_STEPS } from "./surface-de-gpu-layout";
import {
  SHADOW_TAP_NORMAL_WGSL,
  replaceExactly,
  siExactNormalWgsl,
} from "./surface-de-gpu-helpers";
import type { SettingsSource } from "./surface-de-gpu-settings";
import { SPHERE_INVERSION_SIGNED_VALUE_WGSL } from "./surface-sphere-inversion-gpu";

export type VisibilitySource = ReturnType<typeof buildVisibility>;

export function buildVisibility({ settings }: { settings: SettingsSource }) {
  const { core, core4, optics, transportChunk, transportLog, siExactNormal } =
    settings;

  const solidMeshStrideLineWgsl = "abs(f) * params.stepScale";
  // Evaluate the signed field and membership at the same lifted point.
  const siLift = core === "sphereInv4" ? "liftSphereInv4(p)" : "p";
  const transportSolidFieldWgsl = `// The sphere-inversion SIGNED field (opticsBackend "sphereInversion") —
// sphere-inversion-de${core4 ? "-4d" : ""}.ts's sphereInversionSignedDistance${core4 ? "4" : ""} in f32
// (surface-sphere-inversion-gpu.ts's sphereInversionSignedF32): the
// shipped unsigned estimator outside, the member's transported certified
// clearance inside, the untransported folded value at a negative
// non-DOMAIN status exactly as on the CPU (unreachable by the fold
// argument).${
    core4
      ? ` The displayed point lifts through the live rotor/slice: a
// slice's clearance is at least the 4D clearance, so the 4D field is a
// certified in-slice field with no slice-aware correction.`
      : ""
  }
fn transportSolidField(p: vec3f) -> f32 {
  let res = siEstimate(${siLift});
  return ${SPHERE_INVERSION_SIGNED_VALUE_WGSL};
}

// EXACT membership in the displayed set (sphereInversionContains${core4 ? "4" : ""}):
// the fold reaches the domain and the folded point lies in the seed. Never
// a threshold on the field. The crossing gate below asks this, not the sign
// of a certified BOUND that also reaches ~0 at every near-kissing tangency.
fn transportSolidContains(p: vec3f) -> bool {
  return siEstimate(${siLift}).clear >= 0.0;
}${siExactNormal ? siExactNormalWgsl(core4) : ""}`;
  // The closed-solid straight shadow visibility (the rear-scene task):
  // the floor corridor's shadow ray through the session's optical
  // solid. A bounded march of the SIGNED field along an UNREFRACTED ray,
  // pairing the solid's crossings — each entry pays (1 - Fresnel) into a
  // per-channel transmittance, Beer attenuates over the traversed
  // interior, each exit pays (1 - Fresnel), and a
  // total-internal-reflection exit contributes nothing straight through
  // (the light exits elsewhere — a caustic this model does not promise).
  // This is the selected thin-layer visibility model for
  // direct-light/shadow rays: the solid attenuates instead of
  // occluding, and geometry outside it shades exactly as the corridor's
  // penumbra always did (there is none in a closed-solid session — the
  // displayed object IS the solid, so the penumbra's opaque-occluder
  // test would read the glass itself and black out the floor beneath
  // it). Bounded work: the strides step the certified field's |f| on
  // both sides — a signed union field understates the distance on both
  // of them, so no stride can overshoot the boundary and the band above
  // is always sampled — and the runtime's own shadow budget paces the
  // march
  // (SURFACE_GPU_TRANSPORT_SHADOW_STEPS — the caps are the runtime's,
  // not the document's), and an exhausted march returns the
  // transmittance accumulated so far — an over-report, disclosed here,
  // never a fabricated occluder. The material is slot 0's resolved
  // optics lanes (per-slot scales exist; the corridor reads the
  // session's first slot — the recorded attribution approximation).
  //
  // Emitted AHEAD of the shade entry (beside the field the transport
  // block also reads) so shadeGroundPlane's corridor can call it; the
  // optics body moves up beside it for the same reason — the ONE shared
  // math text, still spliced once, now ahead of every consumer.
  const solidShadowVisibilityWgslTaps = /* wgsl */ `fn transportShadowVisibility(
  origin: vec3f,
  dir: vec3f,
  ballC: vec3f,
  ballR: f32,
  visR: f32,
) -> vec3f {
  // The corridor's analytic gates, evaluated here so the corridor's
  // call is one line: ball-behind (along <= 0) and a closest approach
  // clearing 1.05 R + 0.3 * along certify the ray misses the certified
  // ball entirely — nothing attenuates it, transmittance 1, zero field
  // evals (the GLSL arm's corridor certificates, verbatim).
  let toC = ballC - origin;
  let along = dot(toC, dir);
  let perp2 = dot(toC, toC) - along * along;
  let corridor = ballR * 1.05 + 0.3 * along;
  if (along <= 0.0 || perp2 >= corridor * corridor) {
    return vec3f(1.0);
  }
  let lane0 = opticsMaps[0u];
  let lane1 = opticsMaps[1u];
  let ior = lane0[0];
  let radius = lane0[1];
  let absorb = vec3f(lane0[2], lane0[3], lane1[0]);
  let eps = ${DIELECTRIC_CROSSING_EPS_REL} * radius;
  var trans = vec3f(1.0);
  var inside = transportSolidField(origin) < 0.0;
  var cosEnter = 1.0;
  var segStart = 0.0;
  var ts = ballR * 4.0e-4;
  for (var i = 0u; i < ${SURFACE_GPU_TRANSPORT_SHADOW_STEPS}u; i++) {
    let sp = origin + dir * ts;
    let f = transportSolidField(sp);
    if (!(f > -1.0e30)) {
      break;
    }
    if (abs(f) < eps${` &&
        // The membership gate (the backend's option doc): a band fire is
        // an interface only where exact membership flips across it.
        transportSolidContains(sp + dir * (2.0 * eps)) != inside`}) {
      // The declared crossing band: the boundary is here, within the
      // declared resolution. Fire the state's crossing (entry when the
      // march is outside, exit when inside), then leave the band — it
      // is ±eps in FIELD value and the SAFETY-scaled field's gradient
      // at a face is below 1, so the band can be wider in SPACE than
      // one fixed skip; a bounded advance until the sample reads
      // |f| >= eps keeps one crossing per band (a re-fire would pay
      // the interface's Fresnel pair a second time).
      if (inside) {
        let e = vec2f(1.0, -1.0) * 0.5773;
        let grad = e.xyy * transportSolidField(sp + e.xyy * eps) +
          e.yyx * transportSolidField(sp + e.yyx * eps) +
          e.yxy * transportSolidField(sp + e.yxy * eps) +
          e.xxx * transportSolidField(sp + e.xxx * eps);
        let n = select(-dir, normalize(grad), dot(grad, grad) > 1.0e-12);
        let segLen = ts - segStart;
        let beer = vec3f(
          exp(-absorb[0] * segLen / radius),
          exp(-absorb[1] * segLen / radius),
          exp(-absorb[2] * segLen / radius),
        );
        let entryPass = 1.0 - dielectricFresnel(cosEnter, 1.0, ior);
        let exitPass = 1.0 - dielectricFresnel(abs(dot(dir, n)), ior, 1.0);
        trans = trans * beer * (entryPass * exitPass);
        cosEnter = 1.0;
        inside = false;
        if (max(max(trans.r, trans.g), trans.b) <= 0.0) {
          // Total internal reflection at the exit — the straight ray
          // keeps its energy inside; nothing transmits here.
          break;
        }
      } else {
        inside = true;
        segStart = ts;
        let e = vec2f(1.0, -1.0) * 0.5773;
        let grad = e.xyy * transportSolidField(sp + e.xyy * eps) +
          e.yyx * transportSolidField(sp + e.yyx * eps) +
          e.yxy * transportSolidField(sp + e.yxy * eps) +
          e.xxx * transportSolidField(sp + e.xxx * eps);
        let n = select(-dir, normalize(grad), dot(grad, grad) > 1.0e-12);
        cosEnter = abs(dot(dir, n));
      }
      ts = ts + 2.0 * eps;
      var bandGuard = 0u;
      loop {
        let fq = transportSolidField(origin + dir * ts);
        if (!(fq > -1.0e30) || abs(fq) >= eps) {
          break;
        }${`
        // The exact predicate ends the advance once the sample agrees with
        // the medium the crossing established: a transported BOUND's band
        // is many times wider in space than the interface (the measured
        // band width is in docs/sphere-inversion-family.md).
        if (transportSolidContains(origin + dir * ts) == inside) {
          break;
        }`}
        ts = ts + 2.0 * eps;
        bandGuard = bandGuard + 1u;
        if (bandGuard >= 4u) {
          break;
        }
      }
      continue;
    }
    if ((f < 0.0) != inside && transportSolidContains(sp) != inside) {
      // A stride jumped clean across the band: the crossing happened
      // between the samples; report it here (within one stride — the
      // strides step the field itself, so no far overshoot exists).
      if (inside) {
        let e = vec2f(1.0, -1.0) * 0.5773;
        let grad = e.xyy * transportSolidField(sp + e.xyy * eps) +
          e.yyx * transportSolidField(sp + e.yyx * eps) +
          e.yxy * transportSolidField(sp + e.yxy * eps) +
          e.xxx * transportSolidField(sp + e.xxx * eps);
        let n = select(-dir, normalize(grad), dot(grad, grad) > 1.0e-12);
        let segLen = ts - segStart;
        let beer = vec3f(
          exp(-absorb[0] * segLen / radius),
          exp(-absorb[1] * segLen / radius),
          exp(-absorb[2] * segLen / radius),
        );
        let entryPass = 1.0 - dielectricFresnel(cosEnter, 1.0, ior);
        let exitPass = 1.0 - dielectricFresnel(abs(dot(dir, n)), ior, 1.0);
        trans = trans * beer * (entryPass * exitPass);
        if (max(max(trans.r, trans.g), trans.b) <= 0.0) {
          break;
        }
      } else {
        segStart = ts;
        let e = vec2f(1.0, -1.0) * 0.5773;
        let grad = e.xyy * transportSolidField(sp + e.xyy * eps) +
          e.yyx * transportSolidField(sp + e.yyx * eps) +
          e.yxy * transportSolidField(sp + e.yxy * eps) +
          e.xxx * transportSolidField(sp + e.xxx * eps);
        let n = select(-dir, normalize(grad), dot(grad, grad) > 1.0e-12);
        cosEnter = abs(dot(dir, n));
      }
      inside = f < 0.0;
    }
    ts = ts + clamp(${solidMeshStrideLineWgsl}, ballR * 2.0e-4, visR);
    if (dot(sp - ballC, dir) > 0.0 && length(sp - ballC) > ballR * 1.05) {
      break;
    }
  }
  if (inside) {
    // Budget end inside the solid: the traversed interior attenuates
    // what accumulated so far; the unclosed exit's Fresnel stays
    // optimistic (the over-report disclosed above).
    let segLen = ts - segStart;
    let beer = vec3f(
      exp(-absorb[0] * segLen / radius),
      exp(-absorb[1] * segLen / radius),
      exp(-absorb[2] * segLen / radius),
    );
    trans = trans * beer * (1.0 - dielectricFresnel(cosEnter, 1.0, ior));
  }
  return clamp(trans, vec3f(0.0), vec3f(1.0));
}
`;
  // The exact-normal arm routes the shadow march's four crossing normals
  // through transportSolidNormal (exact, the taps as its fallback — the same
  // tap text as these inline blocks, so the fallback is unchanged).
  const solidShadowVisibilityWgsl = siExactNormal
    ? replaceExactly(
        solidShadowVisibilityWgslTaps,
        SHADOW_TAP_NORMAL_WGSL,
        "        let n = transportSolidNormal(sp, dir, eps);\n",
        4,
      )
    : solidShadowVisibilityWgslTaps;
  const solidShadowEarly = optics
    ? `// ---- dielectric optical transport (docs/surface-dielectric-transport.md)
// ---- surface-dielectric.ts's emitted WGSL optics body, verbatim — the
// ONE shared math text the backends splice; no restated constants.
// Emitted AHEAD of the shade entry so the closed-solid floor corridor's
// straight shadow visibility shares it; the transport block below
// reuses the same definitions.
${dielectricOpticsSource("wgsl")}${`\n${transportSolidFieldWgsl}\n${solidShadowVisibilityWgsl}`}`
    : "";
  const finiteTransportWorkSource = transportChunk
    ? `

// Same-trace scheduling storage: ${FINITE_TRANSPORT_BUFFER_HEADER_BYTES}-byte batch
// header, then ${FINITE_TRANSPORT_WORK_HEADER_BYTES}-byte slot headers and the
// unchanged generic paths. Only live stack entries are read or written.
struct FiniteTransportWork {
  radiance: vec3f,
  residual: f32,
  sp: u32,
  processed: u32,
  done: u32,
  pixel: u32,
  replayPass: u32,
  generation: u32,
  pad: vec2u,
  stack: array<TransportPath, ${DIELECTRIC_MAX_STACK}>,
}

struct FiniteTransportBatch {
  initialize: u32,
  running: atomic<u32>,
  generation: u32,
  rayCount: u32,
  // This submission's scheduling quantum (processed paths before a pause):
  // the host's per-chunk choice, never a path or energy limit.
  quantum: u32,${`
  // The joint pool's per-sample arena stride in rays; 0 is one sample.
  sampleStride: u32,`}
  pad1: u32,
  pad2: u32,
  slots: array<FiniteTransportWork>,
}

${`// The sphere-inversion cores read their table from binding 1, so the
// continuation takes its own binding: the transport entry's tenth storage
// buffer (the adapter's per-stage ceiling is requested for optics sessions).
@group(0) @binding(16) var<storage, read_write> finiteWork: FiniteTransportBatch;${
  transportLog
    ? `
// THE PENDING CHAIN'S REPLAY LOG: binding 19 is one index word per pool
// slot (0xffffffff = this slot traces without a log), binding 20 the log
// slots' two regions each. Both are written by the host's pool only
// between dispatches and by the trace's own lane — one invocation per
// slot — so no two lanes race a region.
@group(0) @binding(19) var<storage, read_write> transportLogIndex: array<u32>;
@group(0) @binding(20) var<storage, read_write> transportLogData: array<u32>;`
    : ""
}`}

fn finiteWorkReset(slotI: u32, ray: u32, replayPass: u32) {
  finiteWork.slots[slotI].radiance = vec3f(0.0);
  finiteWork.slots[slotI].residual = 0.0;
  finiteWork.slots[slotI].sp = 0u;
  finiteWork.slots[slotI].processed = 0u;
  finiteWork.slots[slotI].done = 0u;
  finiteWork.slots[slotI].pixel = ray;
  finiteWork.slots[slotI].replayPass = replayPass;
  finiteWork.slots[slotI].generation = finiteWork.generation;
  finiteWork.slots[slotI].pad = vec2u(0u);
}

// A stale batch or corrupt continuation is a disclosed invalid sample.
// Never resume another pixel's paths, count it as RUNNING, or emit its light.
fn finiteWorkReject(slotI: u32, ray: u32, replayPass: u32) {
  if (slotI < arrayLength(&finiteWork.slots)) {
    finiteWorkReset(slotI, ray, replayPass);
    finiteWork.slots[slotI].done = 1u;
  }
  if (ray < arrayLength(&transportState) / 2u &&
      ray < arrayLength(&colorOut) && ray < arrayLength(&layerOut)) {
    transportState[ray * 2u] = vec4f(0.0);
    transportState[ray * 2u + 1u] = vec4f(
      f32(TRANSPORT_STATUS_INVALID), 0.0, f32(TRANSPORT_REASON_INVALID_INPUT), f32(replayPass));
    colorOut[ray] = pack4x8unorm(vec4f(0.0, 0.0, 0.0, 1.0));
    layerOut[ray] = packSurfaceLayer(1.0, 0.0, 0.0);
  }
  transportStatusOut[slotI] = TRANSPORT_STATUS_INVALID;
}`
    : "";
  return {
    solidMeshStrideLineWgsl,
    solidShadowEarly,
    finiteTransportWorkSource,
  };
}

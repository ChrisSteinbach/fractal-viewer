/**
 * The 4D kernel's slot stage: one map's step, the pick of the next map and
 * the rotated-w color ramp.
 */
import {
  W_RAMP_BRIGHTNESS_FLOOR,
  W_RAMP_EXPONENT,
  W_RAMP_GRAY,
} from "../look/color";
import { pickSlotWgsl } from "./chaos-gpu-wgsl-shared";

export const CHAOS_GPU_SLOT_4D_WGSL = /* wgsl */ `\
// One slot's full map: 4x4 affine + translation, then the weighted variation
// blend (left to right, so stochastic variations consume the RNG in list
// order), then the kaleidoscope post-rotation. Mirrors accumulateFlame4's
// inlined stepOrbit4 body — including its emitter (condensation) branch: a
// fresh 3D shape sample embeds AT w = 0 (stepOrbit4's own dimensional
// decision — the shape vocabulary is 3D, so the w column of this slot's
// affine drops out of the emitted point's algebra) and this slot's OWN
// 4x4+t affine poses THAT instead of p, with the incoming point and the
// variation blend ignored; post-rotation is unconditional either way.
fn applySlot(slotIdx: u32, p: vec4f, rng: ptr<function, vec2u>) -> vec4f {
  let s = slots[slotIdx];
  var q: vec4f;
  if (s.emitterFlag == 1u) {
    // pcgNext, not rand01 — the 3D kernel's own note: the seed wants the
    // primary stream's full 32-bit spread, not rand01's top-24-bit slice.
    var derived = pcgNext(rng);
    let sample = vec4f(emitterSampleSlot(&derived, slotIdx), 0.0);
    q = vec4f(
      dot(s.rowX, sample),
      dot(s.rowY, sample),
      dot(s.rowZ, sample),
      dot(s.rowW, sample),
    ) + s.trans;
  } else {
    let a0 = vec4f(
      dot(s.rowX, p),
      dot(s.rowY, p),
      dot(s.rowZ, p),
      dot(s.rowW, p),
    ) + s.trans;
    q = a0;
    // The sparse lanes (the appended lane block): laneCount active
    // entries in list order, each a (type | paramOffset << 16) code and a
    // weight, its parameters in the slot's pool at that offset. Lane reads
    // go through the STORAGE REFERENCE (slots[slotIdx]), not the value copy
    // in "s": dynamically indexing an array inside a let-bound composite
    // VALUE is a spot where WGSL implementations disagree (Tint accepts it;
    // Naga/Firefox is stricter) — indexing through a reference is
    // unambiguously valid everywhere.
    let laneCount = s.laneCount;
    let preBlur = s.preBlurWeight;
    if (laneCount > 0u || preBlur != 0.0) {
      // flam3's pre_blur stage: five draws jitter the affine output before
      // any lane reads it; with no lanes the sum is empty (the origin).
      var a = a0;
      if (preBlur != 0.0) {
        let g = preBlur * (rand01(rng) + rand01(rng) + rand01(rng) + rand01(rng) - 2.0);
        let ang = rand01(rng) * 2.0 * PI;
        a = vec4f(a.x + g * cos(ang), a.y + g * sin(ang), a.z, a.w);
      }
      // rings' coefficient is the slot's own affine x-translation, read once.
      let ringsDx = slots[slotIdx].trans.x * slots[slotIdx].trans.x + FLAM3_EPS;
      var acc = vec4f(0.0);
      for (var v = 0u; v < laneCount; v++) {
        let w = slots[slotIdx].laneWeights[v >> 2u][v & 3u];
        let code = slots[slotIdx].laneTypes[v >> 2u][v & 3u];
        acc += w * applyVariation(code & 0xFFFFu, a, rng, slotIdx, code >> 16u, ringsDx, w);
      }
      q = acc;
    }
  }
  if (s.hasPost == 1u) {
    // The slot's POST stage — the copy rotation composed with the base
    // map's own post-affine when it authors one (the 3D kernel's note),
    // applied in one block where the CPU applies P then Rot_k. The
    // translation rides the appended postTrans lane; zero for a
    // rotation-only stage.
    q = vec4f(
      dot(s.postX, q),
      dot(s.postY, q),
      dot(s.postZ, q),
      dot(s.postW, q),
    ) + s.postTrans;
  }
  return q;
}

// --- pickIndex4 (chaos-game-4d.ts) — the 3D kernel's pickSlot VERBATIM
// (the pick has no dimension): the chi row draw when rows are present and
// the chain has a previous base, else uniform draw or weighted lower bound.
// EXACTLY ONE rand01 draw on every path, the same lower-bound search
// convention over each cumulative table, and pickIndex4's degenerate-row
// tolerance (a stored total of 0 — the oracle's own chaosFallbackRows
// decision, transferred — falls through to the global table, one draw
// either way). prevBasePlus1 is the +1 encoding: 0 = no previous map, the
// entry pick. Row i's total sits at chaosRows[i]; its cumulative row over
// the EXPANDED slots starts at baseTransformCount + i * transformCount.
${pickSlotWgsl("")}

// The diverging rotated-w ramp — color.ts's wRampColor, with the shape
// constants (exponent, gray notch, brightness floor) interpolated from its
// W_RAMP_* exports so this kernel's copy can't drift from the CPU
// twin. "s" arrives already clamped to [-1, 1].
fn wRampColor(s: f32) -> vec3f {
  let m = pow(abs(s), ${W_RAMP_EXPONENT});
  let side = select(params.posColor.xyz, params.negColor.xyz, s < 0.0);
  let brightness = ${W_RAMP_BRIGHTNESS_FLOOR} + ${1 - W_RAMP_BRIGHTNESS_FLOOR} * m;
  return (vec3f(${W_RAMP_GRAY} * (1.0 - m)) + side * m) * brightness;
}

`;

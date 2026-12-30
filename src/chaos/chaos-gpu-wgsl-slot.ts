/**
 * The 3D kernel's slot stage: one map's step (affine or emitter sample, the
 * variation blend, the post) and the pick of the next map.
 */
import { pickSlotWgsl } from "./chaos-gpu-wgsl-shared";

const NEEDLE_NOTE = `\
    // "needle", not "target": target is a WGSL reserved identifier.
`;

export const CHAOS_GPU_SLOT_WGSL = /* wgsl */ `\
// One slot's full map: affine, then the weighted variation blend (left to
// right, so stochastic variations consume the RNG in list order), then the
// symmetry post-rotation. Mirrors accumulateFlame's inlined stepOrbit body —
// including its emitter (condensation) branch: when this slot's BASE
// transform carries a prepared emitter, the incoming point p and the
// variation blend are IGNORED and the new point is a fresh shape sample
// posed by this slot's OWN affine rows (stepOrbit's applyAffine(prepared.
// affines[idx], sample)), consuming exactly one primary rng draw beyond
// the transform pick regardless of what the sampler spends (emitterNext's
// own doc). Post-rotation is unconditional either way — a kaleidoscope
// copy's post-rotation bends an emitted point exactly as it bends a
// warped one.
fn applySlot(slotIdx: u32, p: vec3f, rng: ptr<function, vec2u>) -> vec3f {
  let s = slots[slotIdx];
  var q: vec3f;
  if (s.emitterFlag == 1u) {
    // pcgNext, not rand01: the seed wants the PRIMARY stream's full 32-bit
    // spread (emitterSeed's own CPU-side draw is full-width), where rand01's
    // f32 conversion only carries the top 24 bits.
    var derived = pcgNext(rng);
    let sample = emitterSampleSlot(&derived, slotIdx);
    q = vec3f(
      dot(s.rowX.xyz, sample) + s.rowX.w,
      dot(s.rowY.xyz, sample) + s.rowY.w,
      dot(s.rowZ.xyz, sample) + s.rowZ.w,
    );
  } else {
    let a0 = vec3f(
      dot(s.rowX.xyz, p) + s.rowX.w,
      dot(s.rowY.xyz, p) + s.rowY.w,
      dot(s.rowZ.xyz, p) + s.rowZ.w,
    );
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
        a = vec3f(a.x + g * cos(ang), a.y + g * sin(ang), a.z);
      }
      // rings' coefficient is the slot's own affine x-translation, read once.
      let ringsDx = slots[slotIdx].rowX.w * slots[slotIdx].rowX.w + FLAM3_EPS;
      var acc = vec3f(0.0);
      for (var v = 0u; v < laneCount; v++) {
        let w = slots[slotIdx].laneWeights[v >> 2u][v & 3u];
        let code = slots[slotIdx].laneTypes[v >> 2u][v & 3u];
        acc += w * applyVariation(code & 0xFFFFu, a, rng, slotIdx, code >> 16u, ringsDx, w);
      }
      q = acc;
    }
  }
  if (s.hasPost == 1u) {
    // The slot's POST stage — the kaleidoscope copy rotation composed with
    // the base map's own post-affine (flam3's post=) when it authors one,
    // the rotation alone otherwise. The translation rides the rows' free
    // .w lanes (the wire's one post block — see the Slot layout doc); for
    // a rotation-only stage those lanes are zero and the added term is
    // exactly the linear-only apply this block was before posts existed.
    q = vec3f(
      dot(s.postX.xyz, q) + s.postX.w,
      dot(s.postY.xyz, q) + s.postY.w,
      dot(s.postZ.xyz, q) + s.postZ.w,
    );
  }
  return q;
}

// --- pickIndex (chaos-game.ts): the chi row draw when rows are present and
// the chain has a previous base, else uniform draw or weighted lower bound —
// the whole selection in ONE function so the main loop and the re-fuse
// warm-up cannot drift. EXACTLY ONE rand01 draw on every path (pickIndex's
// stream discipline), the same lower-bound search convention over each
// cumulative table, and pickIndex's degenerate-row tolerance: a row whose
// stored total is 0 — the packer transfers the oracle's own
// chaosFallbackRows decision as exactly that — falls through to the global
// table, one draw either way. prevBasePlus1 is the chi selection state's +1
// encoding (0 = no previous map, the entry pick, which uses the global
// table exactly as before chi existed). Row i's total sits at chaosRows[i];
// its cumulative row over the EXPANDED slots starts at
// baseTransformCount + i * transformCount (see the chaosRows layout doc).
${pickSlotWgsl(NEEDLE_NOTE)}

`;

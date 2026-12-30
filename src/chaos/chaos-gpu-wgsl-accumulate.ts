/**
 * The 3D kernel's accumulation entry: a chain's walk, re-fuse, color
 * coordinate, lens, balloon echo and deposit. Glass and point tiling derive
 * their kernels by cutting at markers in this text.
 */
import { CHAOS_SUB_ORBIT_POINTS, WARMUP_ITERATIONS } from "./chaos-game-orbit";
import {
  COLOR_FIXED_POINT_SCALE,
  WEIGHT_FIXED_POINT_SCALE,
  WORKGROUP_SIZE,
} from "./chaos-gpu-wire";

export const CHAOS_GPU_ACCUMULATE_WGSL = /* wgsl */ `\
@compute @workgroup_size(${WORKGROUP_SIZE})
fn accumulate(@builtin(global_invocation_id) gid: vec3u) {
  let chainIdx = gid.x;
  if (chainIdx >= params.numChains) {
    return;
  }
  var pos = chains[chainIdx].pos.xyz;
  var colorCoord = chains[chainIdx].pos.w;
  var rng = chains[chainIdx].aux.xy;
  // Graph-directed selection state (aux.z — see the Chain layout doc): low
  // half prevBase + 1 (0 = the entry pick), high half the current chaos
  // sub-orbit's plotted-point count. A packed chain's zeroed word is
  // exactly a fresh histogram's state. Dead registers without chi rows.
  var chiPrev = chains[chainIdx].aux.z & 0xFFFFu;
  var chiSub = chains[chainIdx].aux.z >> 16u;

  for (var n = 0u; n < params.itersPerInvocation; n++) {
    // Sub-orbit re-fuse (chaos-game-orbit.ts's CHAOS_SUB_ORBIT_POINTS) —
    // accumulateFlame's chi block, per chain: every K PLOTTED points,
    // reseed the orbit from the one stream, reset to the entry pick, and
    // warm the fresh orbit up unrecorded, or a block-diagonal chi would
    // render only each chain's first block. The count-up twin of the CPU's
    // countdown, gated on PLOT exactly as the CPU counts recorded
    // iterations only — the backend's warmup dispatches never advance it.
    // The warm-up steps are EXTRA work beyond itersPerInvocation, mirroring
    // the CPU's own unrecorded loop; the color walk stays untouched during
    // them (stepOrbit never blends c) and resets to 0.5 after, exactly the
    // CPU order.
    if (PLOT && params.chaosEnabled == 1u) {
      if (chiSub >= ${CHAOS_SUB_ORBIT_POINTS}u) {
        pos = vec3f(rand01(&rng) - 0.5, rand01(&rng) - 0.5, rand01(&rng) - 0.5);
        chiPrev = 0u;
        for (var k = 0u; k < ${WARMUP_ITERATIONS}u; k++) {
          let wIdx = pickSlot(&rng, chiPrev);
          var wp = applySlot(wIdx, pos, &rng);
          if (!(abs(wp.x) <= ESCAPE_LIMIT && abs(wp.y) <= ESCAPE_LIMIT && abs(wp.z) <= ESCAPE_LIMIT)) {
            wp = vec3f(rand01(&rng) - 0.5, rand01(&rng) - 0.5, rand01(&rng) - 0.5);
            chiPrev = 0u;
          } else {
            chiPrev = wIdx % params.baseTransformCount + 1u;
          }
          pos = wp;
        }
        if (params.colorMode == 1u || params.depthZ != 0.0) {
          colorCoord = 0.5;
        }
        chiSub = 0u;
      }
      chiSub = chiSub + 1u;
    }

    // --- pickIndex (chaos-game.ts): uniform draw, or weighted lower bound —
    // and, since the chi lift, the prevBase row draw ahead of both; see
    // pickSlot above.
    let idx = pickSlot(&rng, chiPrev);
    // The BASE map this slot is a (possibly rotated) copy of — accumulateFlame's
    // own idx % baseTransformCount, kept here as the legacy per-transform
    // palette's lookup key at the bottom of the loop. The structural walk just
    // below needs no such fold: packGpuSystem already wrote base map i's color
    // pair into EVERY copy's slot (see the byte-layout doc).
    let baseIdx = idx % params.baseTransformCount;

    // Structural coloring: blend the color coordinate toward this transform's
    // palette slot, at this transform's own speed, BEFORE stepping — exactly
    // accumulateFlame's c = c * (1 - speed) + slot * speed, term for
    // term, and consuming no RNG so the orbit stays identical either way. At
    // the default speed 0.5 this is bit-identical to the halfway blend it
    // replaces: halving is exact in binary FP, so both forms round exactly
    // once, on the same sum.
    if (params.colorMode == 1u || params.depthZ != 0.0) {
      let speed = slots[idx].colorSpeed;
      colorCoord = colorCoord * (1.0 - speed) + slots[idx].colorIndex * speed;
    }

    var np = applySlot(idx, pos, &rng);

    // Escape-reseed, NaN-robust (see the module doc). An escape re-fuses
    // the chi selection state to the entry pick; otherwise the map that
    // produced this step becomes the next pick's prevBase — stepOrbit's
    // escaped/index contract exactly. chiPrev is dead state without chi
    // rows (pickSlot never reads it), so the unguarded update costs a
    // register write and changes nothing.
    if (!(abs(np.x) <= ESCAPE_LIMIT && abs(np.y) <= ESCAPE_LIMIT && abs(np.z) <= ESCAPE_LIMIT)) {
      np = vec3f(rand01(&rng) - 0.5, rand01(&rng) - 0.5, rand01(&rng) - 0.5);
      if (params.colorMode == 1u || params.depthZ != 0.0) {
        colorCoord = 0.5;
      }
      chiPrev = 0u;
    } else {
      chiPrev = baseIdx + 1u;
    }
    pos = np;

    if (PLOT) {
      var pp = pos;
      // Scheduled-hybrid post-word (chaos-game-orbit.ts's plotPoint, post-word
      // THEN lens): scheduleDepth B-picks — each ONE rand01 draw, exactly
      // the CPU's primary-stream rigidity — bending the plotted point
      // through the B slots appended after the lens slot. applySlot on a B
      // slot is the plain affine (varCount 0, hasPost 0 — see the Slot
      // layout doc), so no extra RNG is consumed beyond the picks. Adopted
      // only while finite (the lens's own < 1e30 f32 stand-in); on
      // overflow the word falls back to the pre-word point, exactly the
      // CPU rule. Zero draws and byte-identical behavior at depth 0.
      if (params.scheduleDepth > 0u) {
        let schedBase = params.transformCount + 1u;
        var sp = pp;
        for (var d = 0u; d < params.scheduleDepth; d++) {
          let sr = rand01(&rng);
          var si: u32;
          if (params.scheduleWeighted == 1u) {
            let sNeedle = sr * params.scheduleTotalWeight;
            var sLo = 0u;
            var sHi = params.scheduleCount - 1u;
            loop {
              if (sLo >= sHi) {
                break;
              }
              let sMid = (sLo + sHi) >> 1u;
              if (sNeedle < slots[schedBase + sMid].cumWeight) {
                sHi = sMid;
              } else {
                sLo = sMid + 1u;
              }
            }
            si = sLo;
          } else {
            si = min(u32(sr * f32(params.scheduleCount)), params.scheduleCount - 1u);
          }
          sp = applySlot(schedBase + si, sp, &rng);
        }
        if (abs(sp.x) < 1e30 && abs(sp.y) < 1e30 && abs(sp.z) < 1e30) {
          pp = sp;
        }
      }
      // The palette coordinate this point PLOTS with: the orbit's own
      // colorCoord unless the lens recolors it below (never fed back).
      var plotColor = colorCoord;
      if (params.hasFinal == 1u) {
        // The lens bends the (possibly post-word-bent) plotted point — pp,
        // which IS pos when no schedule is present.
        let f = applySlot(params.transformCount, pp, &rng);
        // CPU adopts the lensed point only when all coordinates are finite;
        // < 1e30 is the f32 stand-in (inf and NaN both fail it).
        if (abs(f.x) < 1e30 && abs(f.y) < 1e30 && abs(f.z) < 1e30) {
          pp = f;
          // The lens's own color pair (packed into its slot's colorIndex/
          // colorSpeed): accumulateFlame's plot-time pc blend, term for
          // term. Speed 0 — every lens that authors none — skips it.
          let finalSpeed = slots[params.transformCount].colorSpeed;
          if (finalSpeed != 0.0) {
            plotColor = colorCoord * (1.0 - finalSpeed)
              + slots[params.transformCount].colorIndex * finalSpeed;
          }
        }
      }
      // Depth lift (depth-lift.ts's depthOffsetZ): the PLOTTED point, after
      // post-word and lens, rises (c - 1/2) * depthZ — never fed back.
      if (params.depthZ != 0.0) {
        pp.z = pp.z + params.depthZ * (colorCoord - 0.5);
      }
      // The map's plot opacity (accumulateFlame's vis): 1 - plotHide,
      // which is exactly 1.0 for every slot that authors none, so the
      // fixed-point weight below is the old constant there.
      let plotVis = 1.0 - slots[idx].plotHide;
      var ci = baseIdx;
      if (params.colorMode == 1u) {
        ci = min(u32(plotColor * 256.0), 255u);
      }
      let rgb = colors[ci].xyz;
      depositPoint(pp, rgb, u32(round(plotVis * ${WEIGHT_FIXED_POINT_SCALE}.0)));

      if (params.echoWeight > 0.0) {
        let d = pp - params.echoCenterR2.xyz;
        // The explorer shader's f32 centre floor, deliberately NOT the CPU
        // oracle's 1e-12*rho: f32 rounding around c is much larger.
        let centerFloor = 1e-6 * params.echoRho;
        let r2 = max(dot(d, d), centerFloor * centerFloor);
        let inv = params.echoCenterR2.xyz + (params.echoCenterR2.w / r2) * d;
        var echoBase = rgb;
        if (params.echoPaletteEnabled == 1u) {
          let u = clamp(length(d) / params.echoRho, 0.0, 1.0);
          let li = min(u32(u * 256.0), 255u);
          echoBase = echoColors[li].xyz;
        }
        let echoRgb = vec3u(round(mix(
          vec3f(echoBase),
          params.echoTintStrength.xyz * ${COLOR_FIXED_POINT_SCALE}.0,
          params.echoTintStrength.w,
        )));
        let echoWeightFix = u32(round(params.echoWeight * plotVis * ${WEIGHT_FIXED_POINT_SCALE}.0));
        depositPoint(inv, echoRgb, echoWeightFix);
      }
    }
  }

  chains[chainIdx].pos = vec4f(pos, colorCoord);
  chains[chainIdx].aux.x = rng.x;
  // Chi selection state rides the chain across dispatches exactly as the
  // CPU's rides the histogram (orbitPrevBase/orbitChaosLeft), so the
  // re-fuse cadence is independent of dispatch boundaries. Guarded so a
  // chi-free document's chains buffer stays byte-identical in VRAM too.
  if (params.chaosEnabled == 1u) {
    chains[chainIdx].aux.z = (chiSub << 16u) | chiPrev;
  }
}
`;

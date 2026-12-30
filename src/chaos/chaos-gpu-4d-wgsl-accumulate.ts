/**
 * The 4D kernel's accumulation entry: a chain's walk, the rotor and camera
 * projection, the w-slice weight and color, balloon echo and deposit. Glass
 * and point tiling derive their kernels by cutting at markers in this text.
 */
import { CHAOS_SUB_ORBIT_POINTS, WARMUP_ITERATIONS } from "./chaos-game-orbit";
import { POSITION_COLOR_OFFSET, POSITION_COLOR_SCALE } from "../look/color";
import {
  COLOR_FIXED_POINT_SCALE,
  WEIGHT_FIXED_POINT_SCALE,
  WORKGROUP_SIZE,
} from "./chaos-gpu-wire";

export const CHAOS_GPU_ACCUMULATE_4D_WGSL = /* wgsl */ `\
@compute @workgroup_size(${WORKGROUP_SIZE})
fn accumulate(@builtin(global_invocation_id) gid: vec3u) {
  let chainIdx = gid.x;
  if (chainIdx >= params.numChains) {
    return;
  }
  var pos = chains[chainIdx].pos;
  var rng = chains[chainIdx].aux.xz;
  var colorCoord = bitcast<f32>(chains[chainIdx].aux.y);
  // Graph-directed selection state (aux.w — see the Chain4 layout doc, the
  // 3D kernel's aux.z encoding verbatim): low half prevBase + 1 (0 = the
  // entry pick), high half the current chaos sub-orbit's plotted-point
  // count. A packed chain's zeroed word is exactly a fresh histogram's
  // state. Dead registers without chi rows.
  var chiPrev = chains[chainIdx].aux.w & 0xFFFFu;
  var chiSub = chains[chainIdx].aux.w >> 16u;

  for (var n = 0u; n < params.itersPerInvocation; n++) {
    // Sub-orbit re-fuse (chaos-game-orbit.ts's CHAOS_SUB_ORBIT_POINTS) —
    // accumulateFlame4's chi block, per chain, four coordinates: every K
    // PLOTTED points, reseed the orbit from the one stream, reset to the
    // entry pick, and warm the fresh orbit up unrecorded, or a
    // block-diagonal chi would render only each chain's first block. The
    // count-up twin of the CPU's countdown, gated on PLOT exactly as the
    // CPU counts recorded iterations only — the backend's warmup dispatches
    // never advance it. The warm-up steps are EXTRA work beyond
    // itersPerInvocation, mirroring the CPU's own unrecorded loop; the
    // color walk stays untouched during them (stepOrbit4 never blends c)
    // and resets to 0.5 after, exactly the CPU order.
    if (PLOT && params.chaosEnabled == 1u) {
      if (chiSub >= ${CHAOS_SUB_ORBIT_POINTS}u) {
        pos = vec4f(
          rand01(&rng) - 0.5,
          rand01(&rng) - 0.5,
          rand01(&rng) - 0.5,
          rand01(&rng) - 0.5,
        );
        chiPrev = 0u;
        for (var k = 0u; k < ${WARMUP_ITERATIONS}u; k++) {
          let wIdx = pickSlot(&rng, chiPrev);
          var wp = applySlot(wIdx, pos, &rng);
          if (!(all(abs(wp) <= vec4f(ESCAPE_LIMIT)))) {
            wp = vec4f(
              rand01(&rng) - 0.5,
              rand01(&rng) - 0.5,
              rand01(&rng) - 0.5,
              rand01(&rng) - 0.5,
            );
            chiPrev = 0u;
          } else {
            chiPrev = wIdx % params.baseTransformCount + 1u;
          }
          pos = wp;
        }
        if (params.colorKind == 0u || params.depthZ != 0.0) {
          colorCoord = 0.5;
        }
        chiSub = 0u;
      }
      chiSub = chiSub + 1u;
    }

    // --- pickIndex4 (chaos-game-4d.ts): uniform draw, or weighted lower
    // bound over cumulative weights — and, since the chi lift, the prevBase
    // row draw ahead of both; see pickSlot above (identical to the 3D
    // kernel's — the pick has no dimension), over the symmetry-EXPANDED
    // slots.
    let idx = pickSlot(&rng, chiPrev);

    // Structural coloring: blend the color coordinate toward this transform's
    // palette slot, at this transform's own speed, BEFORE stepping — exactly
    // accumulateFlame4's c = c * (1 - speed) + slot * speed, term for
    // term, and consuming no RNG so the orbit stays identical either way.
    // The pair is read straight off the picked slot with no base-map fold —
    // packGpuSystem4 writes each BASE map's pair into every kaleidoscope copy
    // of it, exactly as the 3D packer does.
    if (params.colorKind == 0u || params.depthZ != 0.0) {
      let speed = slots[idx].colorSpeed;
      colorCoord = colorCoord * (1.0 - speed) + slots[idx].colorIndex * speed;
    }

    var np = applySlot(idx, pos, &rng);

    // Escape-reseed over all four coordinates, NaN-robust: any NaN lane
    // makes its <= comparison false, so all() fails and the ! reseeds —
    // the vec4 restatement of the 3D kernel's chained-&& form. An escape
    // re-fuses the chi selection state to the entry pick; otherwise the
    // BASE map that produced this step becomes the next pick's prevBase —
    // stepOrbit4's escaped/index contract exactly. chiPrev is dead state
    // without chi rows (pickSlot never reads it).
    if (!(all(abs(np) <= vec4f(ESCAPE_LIMIT)))) {
      np = vec4f(
        rand01(&rng) - 0.5,
        rand01(&rng) - 0.5,
        rand01(&rng) - 0.5,
        rand01(&rng) - 0.5,
      );
      if (params.colorKind == 0u || params.depthZ != 0.0) {
        colorCoord = 0.5;
      }
      chiPrev = 0u;
    } else {
      chiPrev = idx % params.baseTransformCount + 1u;
    }
    pos = np;

    if (PLOT) {
      var pp = pos;
      // Scheduled-hybrid post-word — the 3D kernel's plot-time schedule
      // stage verbatim, one dimension up (chaos-game-orbit-4d.ts's plotPoint4:
      // post-word THEN lens, one rand01 draw per level, applySlot on a B
      // slot is the plain 4D affine, adopt-only-if-finite with fallback to
      // the pre-word point). Zero draws and byte-identical at depth 0.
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
        if (all(abs(sp) < vec4f(1e30))) {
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
        // CPU adopts the lensed point only when all four coordinates are
        // finite; < 1e30 is the f32 stand-in (inf and NaN both fail it).
        if (all(abs(f) < vec4f(1e30))) {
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
      // Depth lift (depth-lift.ts): the PLOTTED point, after post-word and
      // lens, rises (c - 1/2) * depthZ in z and moves to its producing BASE
      // map's sheet in w — depthOffsetsW's amount * (spread - 1/2), the
      // spread chaos-game-prepare.ts's derivedColorIndex (i / (n - 1), 1/2 alone).
      if (params.depthZ != 0.0) {
        pp.z = pp.z + params.depthZ * (colorCoord - 0.5);
      }
      if (params.colorMin.w != 0.0) {
        let liftBase = idx % params.baseTransformCount;
        var spread = 0.5;
        if (params.baseTransformCount > 1u) {
          spread = f32(liftBase) / f32(params.baseTransformCount - 1u);
        }
        pp.w = pp.w + params.colorMin.w * (spread - 0.5);
      }
      // The map's plot opacity (accumulateFlame4's vis): 1 - plotHide,
      // exactly 1.0 for every slot that authors none, so each weight it
      // multiplies below is unchanged there.
      let plotVis = 1.0 - slots[idx].plotHide;
      // Color and slice weight belong to the PLOTTED source point, not to
      // whichever of its two projected splats happens to be in-frame. Compute
      // them once, then feed primary and echo into the same histogram.
      let sRaw = dot(params.projS, pp) + params.projC.w;
      let s = clamp(sRaw * params.invWAmp, -1.0, 1.0);
      var weight = plotVis;
      if (params.sliceOn == 1u) {
        let d = (s - params.sliceCenter) / params.sliceWidth;
        weight = (SLICE_FLOOR + (1.0 - SLICE_FLOOR) * exp(-0.5 * d * d)) * plotVis;
      }

      var rgb: vec3u;
      switch params.colorKind {
        case 0u: { // structural: the flam3 color-coordinate LUT walk.
          let ci = min(u32(plotColor * 256.0), 255u);
          rgb = colors[ci].xyz;
        }
        case 1u: { // wRamp: in-shader diverging ramp on s.
          let sc = clamp(
            (s - params.sliceColorShift) * params.sliceColorInvScale,
            -1.0,
            1.0,
          );
          rgb = vec3u(round(wRampColor(sc) * ${COLOR_FIXED_POINT_SCALE}.0));
        }
        case 2u: { // transform: picked slot's BASE-map palette entry.
          rgb = colors[idx % params.baseTransformCount].xyz;
        }
        case 3u: { // radius: source point's raw 4D distance.
          let d4 = distance(pp, params.center4);
          let t = clamp((d4 - params.minD) * params.invRadiusRange, 0.0, 1.0);
          let li = u32(t * 255.0 + 0.5);
          rgb = colors[li].xyz;
        }
        case 4u: { // height: raw authored Y, independent of the view rotor.
          let t = clamp(
            (pp.y - params.colorMin.y) * params.colorInvRangeGamma.y,
            0.0,
            1.0,
          );
          rgb = colors[u32(t * 255.0 + 0.5)].xyz;
        }
        case 5u: { // position: raw authored XYZ and shared axis-color blend.
          var t = clamp(
            (pp.xyz - params.colorMin.xyz) * params.colorInvRangeGamma.xyz,
            vec3f(0.0),
            vec3f(1.0),
          );
          if (params.colorInvRangeGamma.w != 1.0) {
            t = pow(t, vec3f(params.colorInvRangeGamma.w));
          }
          let c = min(
            vec3f(1.0),
            vec3f(${POSITION_COLOR_OFFSET}) + ${POSITION_COLOR_SCALE} *
              (t.x * params.axisX.xyz + t.y * params.axisY.xyz + t.z * params.axisZ.xyz),
          );
          rgb = vec3u(round(c * ${COLOR_FIXED_POINT_SCALE}.0));
        }
        default: { // 6u, uniform cyan.
          rgb = vec3u(round(params.uniformColor.xyz * ${COLOR_FIXED_POINT_SCALE}.0));
        }
      }

      let wFix = u32(round(weight * ${WEIGHT_FIXED_POINT_SCALE}.0));
      depositPrimary(pp, rgb, wFix);

      if (params.echoWeight > 0.0) {
        // PROJECT THEN INVERT: these three rows produce the exact visible-3D
        // point the main 4D view draws before its camera is applied.
        let source = vec3f(
          dot(params.echoProjX, pp) + params.echoProjC.x,
          dot(params.echoProjY, pp) + params.echoProjC.y,
          dot(params.echoProjZ, pp) + params.echoProjC.z,
        );
        let d = source - params.echoCenterR2.xyz;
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
        let echoWeightFix = u32(round(
          weight * params.echoWeight * ${WEIGHT_FIXED_POINT_SCALE}.0,
        ));
        depositEcho(inv, echoRgb, echoWeightFix);
      }
    }
  }

  chains[chainIdx].pos = pos;
  chains[chainIdx].aux.x = rng.x;
  chains[chainIdx].aux.y = bitcast<u32>(colorCoord);
  // Chi selection state rides the chain across dispatches exactly as the
  // CPU's rides the histogram (orbitPrevBase/orbitChaosLeft), so the
  // re-fuse cadence is independent of dispatch boundaries. Guarded so a
  // chi-free document's chains buffer stays byte-identical in VRAM too.
  if (params.chaosEnabled == 1u) {
    chains[chainIdx].aux.w = (chiSub << 16u) | chiPrev;
  }
}
`;

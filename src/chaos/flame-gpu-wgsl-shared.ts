/**
 * The WGSL both Flame kernels emit identically: the `EmitterPart` struct, the
 * emulated-u64 add, the PCG stream, the lane helpers and the map pick. None of
 * it depends on the dimension of a point, so it has one text; each dimension
 * writes its own comment above the items it introduces differently.
 */

/** The layout `writeEmitterPart` fills, the same for both kernels. */
export const EMITTER_PART_STRUCT_WGSL = /* wgsl */ `\
struct EmitterPart {
  kindParams0: vec4f,
  params1: vec4f,
  poseOffsetScale: vec4f,
  rot0: vec4f,
  rot1: vec4f,
  rot2: vec4f,
}`;

export const ADD_U64_WGSL = /* wgsl */ `\
fn addU64(base: u32, v: u32) {
  let old = atomicAdd(&hist[base], v);
  if (old > 0xFFFFFFFFu - v) {
    atomicAdd(&hist[base + 1u], 1u);
  }
}`;

export const PCG_NEXT_WGSL = /* wgsl */ `\
fn pcgNext(rng: ptr<function, vec2u>) -> u32 {
  let s = (*rng).x * 747796405u + (*rng).y;
  (*rng).x = s;
  let word = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (word >> 22u) ^ word;
}`;

export const RAND01_WGSL = /* wgsl */ `\
fn rand01(rng: ptr<function, vec2u>) -> f32 {
  return f32(pcgNext(rng) >> 8u) * (1.0 / 16777216.0);
}`;

/** What `applyVariation` reads its parameters and powers through. */
export const LANE_HELPERS_WGSL = /* wgsl */ `\
// One float of a slot's parameter pool — lane-relative index po + k,
// through the storage reference (applySlot's portability note), the
// flattened vec4 arithmetic every lane array here uses.
fn slotParam(slotIdx: u32, i: u32) -> f32 {
  return slots[slotIdx].paramPool[i >> 2u][i & 3u];
}

// C's pow for x >= 0 (the |cos|/|sin| and radius bases of super_shape and
// power). WGSL leaves pow(0, y <= 0) undefined and computes pow as
// exp2(y·log2 x), so pow(1, ±inf) would be NaN; C's answers are spelled out.
// C's pow(0, y < 0) is +inf, which WGSL cannot write (an inf constant is a
// compile error and a runtime non-finite is indeterminate), so it is the
// largest finite f32 — every consumer escapes or divides it away the same.
fn flam3Pow(x: f32, y: f32) -> f32 {
  if (x == 1.0 || y == 0.0) {
    return 1.0;
  }
  if (x > 0.0) {
    return pow(x, y);
  }
  if (y > 0.0) {
    return 0.0;
  }
  return 0x1.fffffep+127f;
}

`;

/** `pickSlot`. The 3D kernel notes a reserved word at its weighted pick;
 * `needleNote` is that comment line, or empty. */
export const pickSlotWgsl = (needleNote: string): string => /* wgsl */ `\
fn pickSlot(rng: ptr<function, vec2u>, prevBasePlus1: u32) -> u32 {
  if (params.chaosEnabled == 1u && prevBasePlus1 != 0u) {
    let rowIdx = prevBasePlus1 - 1u;
    let rowTotal = chaosRows[rowIdx];
    if (rowTotal > 0.0) {
      let needle = rand01(rng) * rowTotal;
      let rowBase = params.baseTransformCount + rowIdx * params.transformCount;
      var lo = 0u;
      var hi = params.transformCount - 1u;
      loop {
        if (lo >= hi) {
          break;
        }
        let mid = (lo + hi) >> 1u;
        if (needle < chaosRows[rowBase + mid]) {
          hi = mid;
        } else {
          lo = mid + 1u;
        }
      }
      return lo;
    }
  }
  let r = rand01(rng);
  if (params.weighted == 1u) {
${needleNote}    let needle = r * params.totalWeight;
    var lo = 0u;
    var hi = params.transformCount - 1u;
    loop {
      if (lo >= hi) {
        break;
      }
      let mid = (lo + hi) >> 1u;
      if (needle < slots[mid].cumWeight) {
        hi = mid;
      } else {
        lo = mid + 1u;
      }
    }
    return lo;
  }
  return min(u32(r * f32(params.transformCount)), params.transformCount - 1u);
}`;

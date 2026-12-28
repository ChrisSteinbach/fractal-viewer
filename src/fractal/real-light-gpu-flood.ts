/** Real light's flood and packing of the copy: nothing of the scene, compiled
 * once for every shape in both dimensions. */
import { REAL_LIGHT_OVER_CELLS, REAL_LIGHT_UNDER_CELLS } from "./real-light";
import {
  REAL_LIGHT_BINDING,
  REAL_LIGHT_BLOCK,
  LEVEL_WGSL,
  MAKE_WGSL,
} from "./real-light-gpu";

/** The flood and the packing, the same for every shape. */
export const REAL_LIGHT_FLOOD_WGSL = /* wgsl */ `${LEVEL_WGSL}${MAKE_WGSL}
@group(1) @binding(${REAL_LIGHT_BINDING.cells}) var<storage, read_write> rlCells: array<u32>;
@group(1) @binding(${REAL_LIGHT_BINDING.seedsIn}) var<storage, read> rlSeedsIn: array<u32>;
@group(1) @binding(${REAL_LIGHT_BINDING.seedsOut}) var<storage, read_write> rlSeedsOut: array<u32>;
@group(1) @binding(${REAL_LIGHT_BINDING.packed}) var<storage, read_write> rlPacked: array<u32>;
@group(1) @binding(${REAL_LIGHT_BINDING.colorOut}) var rlColorOut: texture_storage_3d<rgba8unorm, write>;

fn rlCellIndex(c: vec3u) -> u32 {
  return (c.z * make.dim.y + c.y) * make.dim.x + c.x;
}
fn rlSeedCell(s: u32) -> vec3i {
  return vec3i(i32(s & 1023u), i32((s >> 10u) & 1023u), i32((s >> 20u) & 1023u));
}

// Jump flooding, one round: take over the nearest seed any of the 26
// neighbors job.steps cells away knows. All in whole numbers, so every device
// and the CPU agree exactly.
@compute @workgroup_size(${REAL_LIGHT_BLOCK}, ${REAL_LIGHT_BLOCK}, ${REAL_LIGHT_BLOCK})
fn realLightFlood(@builtin(global_invocation_id) gid: vec3u) {
  let c = gid + vec3u(0u, 0u, job.first * ${REAL_LIGHT_BLOCK}u);
  if (any(c >= make.dim)) {
    return;
  }
  let here = vec3i(c);
  var best = rlSeedsIn[rlCellIndex(c)];
  var nearest = 0x7fffffff;
  if (best != 0xffffffffu) {
    let v = rlSeedCell(best) - here;
    nearest = dot(v, v);
  }
  let dim = vec3i(make.dim);
  for (var z = -1; z <= 1; z++) {
    for (var y = -1; y <= 1; y++) {
      for (var x = -1; x <= 1; x++) {
        let q = here + vec3i(x, y, z) * i32(job.steps);
        if (any(q < vec3i(0)) || any(q >= dim)) {
          continue;
        }
        let s = rlSeedsIn[rlCellIndex(vec3u(q))];
        if (s == 0xffffffffu) {
          continue;
        }
        let v = rlSeedCell(s) - here;
        let d = dot(v, v);
        if (d < nearest) {
          nearest = d;
          best = s;
        }
      }
    }
  }
  rlSeedsOut[rlCellIndex(c)] = best;
}

// A cell's final distance in cells: its own estimate, which is sharper than a
// cell, as far as the flood's distance bears it out.
fn rlMerged(c: vec3u) -> f32 {
  let s = rlSeedsIn[rlCellIndex(c)];
  let own = unpack4x8unorm(rlCells[rlCellIndex(c)]).w * RL_CELL_HOLDS;
  if (s == 0xffffffffu) {
    return 1000.0;
  }
  let away = length(vec3f(rlSeedCell(s) - vec3i(c)));
  return clamp(own, max(away - ${REAL_LIGHT_UNDER_CELLS}, 0.0), away + ${REAL_LIGHT_OVER_CELLS});
}

// Two cells per invocation, because the copy packs two half floats a word.
@compute @workgroup_size(${REAL_LIGHT_BLOCK}, ${REAL_LIGHT_BLOCK}, ${REAL_LIGHT_BLOCK})
fn realLightPack(@builtin(global_invocation_id) gid: vec3u) {
  let c = vec3u(gid.x * 2u, gid.y, gid.z + job.first * ${REAL_LIGHT_BLOCK}u);
  if (any(c >= make.dim)) {
    return;
  }
  var pair = vec2f(0.0);
  for (var i = 0u; i < 2u; i++) {
    let q = vec3u(c.x + i, c.y, c.z);
    if (q.x >= make.dim.x) {
      break;
    }
    pair[i] = rlMerged(q);
    let s = rlSeedsIn[rlCellIndex(q)];
    var color = vec4f(0.0);
    if (s != 0xffffffffu) {
      let source = vec3u(rlSeedCell(s));
      color = vec4f(unpack4x8unorm(rlCells[rlCellIndex(source)]).xyz, f32(s >> 30u) / 3.0);
    }
    textureStore(rlColorOut, vec3u(q.x, q.y, q.z + make.z0), color);
  }
  rlPacked[(c.z * make.dim.y + c.y) * make.rowWords + gid.x] = pack2x16float(pair);
}

`;
